/* v92a (Scott, Dec 13 8:07 PM): the generator (basic attack) button auto-moves to the nearest foe and attacks. All knobs: data/automove.json.
   Flow, once per frame BEFORE the hero moves (index.html hooks tick() ahead of the movement step):
   - Press = the generator went down (held or latched tap). That clears any earlier cancel.
   - If a foe is already inside weapon reach, nothing walks (the normal attack hits it).
   - Otherwise the nearest living foe within rangeTiles is chosen and kept (no flipping to a different foe) until it dies, is ignored
     after stalling, or leaves rangeTiles + keepMarginTiles. The hero gets a player.walkTo on that foe, so the existing pathing around walls
     and props (ABMove.follow, ABCollide) and the stop distance (82% of weapon reach; a ranged generator stops inside its own range) apply.
   - Stick input (or a dodge) cancels the auto-move until the next generator press; the hold keeps swinging in place while the button is down.
   - No target or walk while a commitSec root is active (the root already zeroes speed).
   - Setting off (Options: Auto-move to target) = tick() does nothing and index.html falls back to the old chase (attack walks to a visible non-dummy foe within 7.5 tiles).
   Walks it did not start (tap a foe, loot, ground) are never touched. */
(function (root) {
  "use strict";
  var CFG = { defaultOn: true, rangeTiles: 5, keepMarginTiles: 1.5, requireLos: false, includeDummies: true, cancelOnStick: true, cancelOnDodge: true, blockWhileRooted: true, arriveInsideTiles: 0.25,
              stall: { sec: 0.9, minGainTiles: 0.08, ignoreSec: 3 }, labels: { button: "Auto-move to target", on: "on", off: "off", toastOn: "Attack walks you to the nearest foe.", toastOff: "Attack swings where you stand." } };
  var host = { reach: null, los: null };
  var A = { uid: null, walk: null, cancelled: false, prevGen: false, best: 0, bestT: 0, ignore: {}, clock: 0, ownFocus: false, lastDodge: 0 };
  var stats = { chases: 0, retargets: 0, stickCancels: 0, dodgeCancels: 0, stalls: 0, rootedSkips: 0 };

  function state() { return root.ASHBOUND && root.ASHBOUND.state; }
  function on(s) {
    s = s || state();
    var v = s && s.settings ? s.settings.autoMove : null;
    return v == null ? CFG.defaultOn !== false : !!v;
  }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  /* "in range" = the reach of the generator the button casts next (melee swing, dash, nova radius, projectile range); with no generator learned, the weapon's reach */
  function reachInfo(s) {
    var g = root.ABGen && ABGen.reachNow ? ABGen.reachNow(s) : null;
    if (g && g.reach > 0) return { reach: g.reach, los: true, melee: !!g.melee, id: g.id };
    var w = s.sheet && s.sheet.weapon, r = host.reach ? host.reach() : ((w && w.range) || 1.15) + 0.05;
    return { reach: r, los: !(w && w.ranged), melee: !(w && w.ranged), id: null };
  }
  function los(s, a, b) {
    if (host.los) return !!host.los(s.world, a, b);
    return true;
  }
  function inReach(s, m) {
    var p = s.player, R = reachInfo(s);
    if (dist(p, m) > R.reach + (m.radius || 0)) return false;
    return !R.los || los(s, p, m);
  }
  function alive(m) { return m && !m.dead && (m.hp == null || m.hp > 0); }
  function release(s, why) {
    var p = s && s.player;
    if (p && A.walk && p.walkTo === A.walk) p.walkTo = null;
    if (p && A.ownFocus && A.uid != null && p.targetId === A.uid) { p.focusAttack = false; }
    A.walk = null; A.uid = null; A.ownFocus = false; A.best = 0; A.bestT = 0;
    if (why) A.why = why;
  }
  function cancel(s, why) {
    if (A.uid != null || A.walk) release(s, why);
    A.cancelled = true;
  }
  function stickMag(s) {
    var i = s.input || {}; return Math.hypot(i.x || 0, i.y || 0);
  }
  function deadzone() {
    var m = root.ABFeel && ABFeel.move ? ABFeel.move() : null; return (m && m.deadzone) || 0.18;
  }
  function rooted(s) { return !!(root.ABAnim && ABAnim.rooted && ABAnim.rooted(s.player)); }
  function pick(s, keepUid) {
    var p = s.player, mons = (s.world && s.world.monsters) || [], best = null, bd = 1e9, lim = CFG.rangeTiles;
    var keep = null;
    for (var i = 0; i < mons.length; i++) {
      var m = mons[i];
      if (!alive(m)) continue;
      if (m.dummy && CFG.includeDummies === false) continue;
      if (A.ignore[m.uid] && A.ignore[m.uid] > A.clock) continue;
      var d = dist(p, m);
      if (keepUid != null && m.uid === keepUid && d <= lim + (CFG.keepMarginTiles || 0)) { keep = m; }
      if (d > lim) continue;
      if (CFG.requireLos && !los(s, p, m)) continue;
      if (d < bd || (d === bd && best && String(m.uid) < String(best.uid))) { bd = d; best = m; }
    }
    return keep || best;
  }
  function nearestInReach(s) {
    var mons = (s.world && s.world.monsters) || [], p = s.player, best = null, bd = 1e9;
    for (var i = 0; i < mons.length; i++) {
      var m = mons[i];
      if (!alive(m) || (m.dummy && CFG.includeDummies === false)) continue;
      if (!inReach(s, m)) continue;
      var d = dist(p, m); if (d < bd) { bd = d; best = m; }
    }
    return best;
  }
  function find(s, uid) {
    var ms = (s.world && s.world.monsters) || [];
    for (var i = 0; i < ms.length; i++) if (ms[i].uid === uid) return ms[i];
    return null;
  }
  function tick(s, dt) {
    if (!s || !s.player || !s.world) return;
    A.clock += dt || 0;
    var p = s.player, gen = !!(s.input && (s.input.attack || s.input.attackLatch));
    var edge = gen && !A.prevGen; A.prevGen = gen;
    if (!on(s) || s.mode !== "play" || (s.ui && (s.ui.panel || s.ui.talk)) || p.hp <= 0) {
      if (A.uid != null || A.walk) release(s, "off");
      A.cancelled = false; return;
    }
    if (edge) A.cancelled = false;
    /* stick or dodge cancels until the next generator press */
    if (CFG.cancelOnStick !== false && stickMag(s) > deadzone()) {
      if (A.uid != null || A.walk) { stats.stickCancels++; cancel(s, "stick"); } else if (gen) A.cancelled = true;
      return;
    }
    if (CFG.cancelOnDodge !== false && root.ABCombat && ABCombat.dodgeState) {
      var ds = ABCombat.dodgeState();
      if (ds && ds.active) { if (A.uid != null || A.walk) { stats.dodgeCancels++; cancel(s, "dodge"); } else if (gen) A.cancelled = true; return; }
    }
    if (A.walk && p.walkTo !== A.walk) {                           /* the walk ended or was replaced (arrival, tap a foe, loot, stun) */
      A.walk = null;
      if (A.uid != null && p.targetId !== A.uid) { A.uid = null; A.ownFocus = false; }
    }
    if (p.walkTo && !p.walkTo._auto) return;                       /* a walk the player started by tapping: leave it alone */
    if (CFG.blockWhileRooted !== false && rooted(s)) { stats.rootedSkips++; return; }
    if (A.cancelled) return;
    var cur = A.uid != null ? find(s, A.uid) : null;
    var LK = root.ABTarget && ABTarget.lockedFoe ? ABTarget.lockedFoe(s) : null;   /* v93h: a drag-locked foe beats the nearest one (js/ab-target.js) */
    if (A.uid != null && (!alive(cur) || (dist(p, cur) > CFG.rangeTiles + (CFG.keepMarginTiles || 0) && !(LK && LK.uid === A.uid)))) { release(s, cur ? "left" : "dead"); cur = null; }
    if (!gen && !A.ownFocus) return;                               /* nothing asked for an attack */
    if (LK && (!cur || cur.uid !== LK.uid)) { A.uid = LK.uid; cur = LK; A.best = dist(p, LK); A.bestT = A.clock; A.walk = null; stats.locks = (stats.locks || 0) + 1; }
    if (!cur && !gen) return;                                      /* a tap chase is over; only a fresh press or a held button picks again */
    var near = nearestInReach(s);
    if (cur && !inReach(s, cur) && near && !(LK && LK.uid === cur.uid)) { A.uid = near.uid; cur = near; A.best = 0; stats.retargets++; }   /* a foe walked into reach on the way: fight it */
    if (!cur) {
      if (near) return;                                            /* something is already in reach: the normal attack hits it */
      cur = pick(s, null);
      if (!cur) return;
      A.uid = cur.uid; A.best = dist(p, cur); A.bestT = A.clock; stats.chases++;
    }
    var inside = CFG.arriveInsideTiles || 0, walking = !!(A.walk && p.walkTo === A.walk);
    /* walking: stop a little INSIDE the reach so the attack lands with room to spare; already standing in reach: stay (no start/stop flicker at the edge) */
    if (inReach(s, cur) && (!walking || dist(p, cur) <= reachInfo(s).reach + (cur.radius || 0) - inside)) {
      if (walking) p.walkTo = null;
      A.walk = null; p.targetId = cur.uid; p.focusAttack = true; A.ownFocus = true; root.ABGen && ABGen.markChase && ABGen.markChase(p); A.best = 0; return;
    }
    /* stall guard: no progress toward the foe for stall.sec (wall, prop, packed crowd) -> ignore it a while, try another */
    var d = dist(p, cur), S = CFG.stall || {};
    if (!A.best || d < A.best - (S.minGainTiles || 0.08)) { A.best = d; A.bestT = A.clock; }
    else if (A.clock - A.bestT > (S.sec || 0.9)) {
      stats.stalls++; A.ignore[cur.uid] = A.clock + (S.ignoreSec || 3); release(s, "stall"); return;
    }
    if (!A.walk || A.walk.monsterUid !== cur.uid) { A.walk = { x: cur.x, y: cur.y, monsterUid: cur.uid, _auto: true }; p.walkTo = A.walk; }
    p.targetId = cur.uid; p.focusAttack = true; A.ownFocus = true; root.ABGen && ABGen.markChase && ABGen.markChase(p);
  }
  /* index.html's attack step calls this instead of the old "chase a visible foe within 7.5 tiles": returns the foe being auto-walked to
     (so the step does not also swing at thin air), or null (attack in place). Only used when the setting is on. */
  function chasing(s) {
    s = s || state(); if (!s || !s.player || !A.uid || !A.walk || s.player.walkTo !== A.walk) return null;
    var ms = (s.world && s.world.monsters) || [];
    for (var i = 0; i < ms.length; i++) if (ms[i].uid === A.uid && alive(ms[i])) return ms[i];
    return null;
  }
  function reset() { var s = state(); release(s, "reset"); A.cancelled = false; A.prevGen = false; A.ignore = {}; }
  function toggle(s) {
    s = s || state(); var nv = !on(s); s.settings.autoMove = nv;
    if (!nv) { release(s, "off"); }
    return nv;
  }
  function label(s) { var L = CFG.labels || {}; return (L.button || "Auto-move to target") + ": " + (on(s) ? (L.on || "on") : (L.off || "off")); }
  function toast(s) { var L = CFG.labels || {}; return on(s) ? (L.toastOn || "") : (L.toastOff || ""); }
  function attach(h) { if (h) { if (typeof h.reach === "function") host.reach = h.reach; if (typeof h.los === "function") host.los = h.los; } }
  function boot(d) {
    var c = d && d.automove; if (!c) return;
    for (var k in c) { if (k === "stall" || k === "labels") CFG[k] = Object.assign({}, CFG[k], c[k]); else if (k !== "about") CFG[k] = c[k]; }
  }
  if (root.ASHBOUND_DATA) boot(root.ASHBOUND_DATA);
  else if (root.ASHBOUND_DATA_READY && root.ASHBOUND_DATA_READY.then) root.ASHBOUND_DATA_READY.then(function () { boot(root.ASHBOUND_DATA); }, function () {});
  root.ABAutoMove = { cfg: function () { return CFG; }, on: on, tick: tick, chasing: chasing, reset: reset, reachInfo: reachInfo, toggle: toggle, label: label, toast: toast, attach: attach,
    stats: function () { return Object.assign({ uid: A.uid, cancelled: A.cancelled, why: A.why || null }, stats); }, target: function () { return A.uid; } };
})(typeof window !== "undefined" ? window : globalThis);
