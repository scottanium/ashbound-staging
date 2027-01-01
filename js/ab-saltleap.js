/* r383b N-SaltSprayLeapGlassStepDash (Scott Dec 28 2026 t2374u):
   "Let's make salt spray more of a targets nearest enemy and jumps on them to attack type skill and leave glass step as a dash for movement purposes."
   Salt Spray (salt_spray, behavior stays "dash" so The Unstill, Afterblow, DASH in js/ab-ttpc.js and dash gear keep counting it):
   - press: nearest reachable living foe within params.leap.tiles (a drag-locked foe in range wins). None: nothing happens, no Focus / cooldown,
     a small "No target" float.
   - leap: the hero travels to a spot right beside the foe over params.leap.sec with a visible arc (heroLift), tracking a moving foe.
     Foe dies mid-leap: nearest reachable foe within retargetTiles of it, else land where it was.
   - landing: the original dash strike (same area around the landing, same damage, same Salted stacks) runs through the captured raw dash
     with its distance set to 0, so nothing moves again.
   Glass Step is untouched (v94l directed dash). Knobs: data/skilltrees-reaver.json salt_spray params.leap. */
(function (root) {
  "use strict";
  var ID = "salt_spray";
  var DEF = { tiles: 5, sec: 0.3, hopSec: 0.1, arcTiles: 0.75, hopArcTiles: 0.22, pointBlankTiles: 1.3, gapTiles: 0.06, iframeSec: 0.1, iframeCdSec: 0.34, retargetTiles: 2.5, noTargetText: "No target" };
  var lastIfrAt = -99;
  var L = null;            /* active leap */
  var stats = { leaps: 0, hops: 0, noTarget: 0, retargets: 0, landedOnDead: 0, blockedLands: 0, strikes: 0, hits: 0 };
  var log = [];

  function S() { return root.ASHBOUND && root.ASHBOUND.state; }
  function skillDef(id) {
    try { if (root.ABTree && ABTree.tools && ABTree.tools.skillDef) { var d = ABTree.tools.skillDef(id); if (d) return d; } } catch (e) {}
    var D = root.ASHBOUND_DATA || {};
    var lists = [D.skills];
    var tr = D["skilltrees-reaver"]; if (tr && tr.trees) tr.trees.forEach(function (t) { lists.push(t.nodes || t.skills); });
    for (var i = 0; i < lists.length; i++) { var l = lists[i]; if (!Array.isArray(l)) continue; for (var j = 0; j < l.length; j++) if (l[j] && l[j].id === id) return l[j]; }
    return null;
  }
  function cfg() {
    var d = skillDef(ID), c = Object.assign({}, DEF, (d && d.params && d.params.leap) || {});
    return c;
  }
  function alive(m) { return !!(m && !m.dead && !m.friendly && (m.hp == null || m.hp > 0)); }
  function blocked(w, x, y, r) { try { return !!(root.ASHBOUND && ASHBOUND.colBlocked && ASHBOUND.colBlocked(x, y, r)); } catch (e) { return false; } }
  function clearLine(w, ax, ay, bx, by, r) {
    var d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d / 0.12));
    for (var i = 1; i <= n; i++) { var k = i / n; if (blocked(w, ax + (bx - ax) * k, ay + (by - ay) * k, r)) return false; }
    return true;
  }
  /* landing spot beside foe m, on the side the hero comes from; tries other sides if that spot is blocked */
  function landSpot(p, m, from) {
    var w = S().world, C = cfg(), r = p.radius || 0.32;
    var want = r + (m.radius || 0.35) + (+C.gapTiles || 0);
    var base = Math.atan2(from.y - m.y, from.x - m.x);
    if (Math.hypot(from.x - m.x, from.y - m.y) < 0.05) base = (p.facing || 0) + Math.PI;
    var offs = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0, Math.PI];
    for (var i = 0; i < offs.length; i++) {
      var a = base + offs[i], x = m.x + Math.cos(a) * want, y = m.y + Math.sin(a) * want;
      if (blocked(w, x, y, r)) continue;
      return { x: x, y: y };
    }
    return null;
  }
  function reachable(p, m) {
    var w = S().world, r = p.radius || 0.32;
    var spot = landSpot(p, m, p);
    if (!spot) return null;
    if (!clearLine(w, p.x, p.y, spot.x, spot.y, r * 0.85)) return null;
    return spot;
  }
  function locked() { try { return root.ABTarget && ABTarget.lockedFoe ? ABTarget.lockedFoe(S()) : null; } catch (e) { return null; } }
  function pick(p, near, lim, exclude) {
    var s = S(), ms = (s.world && s.world.monsters) || [], best = null, bd = 1e9, spot = null;
    var LK = near ? null : locked();
    if (LK && alive(LK)) {
      var dl = Math.hypot(LK.x - p.x, LK.y - p.y);
      if (dl <= lim + (LK.radius || 0)) { var ls = reachable(p, LK); if (ls) return { m: LK, spot: ls, locked: true }; }
    }
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i]; if (!alive(m) || m === exclude) continue;
      var d = near ? Math.hypot(m.x - near.x, m.y - near.y) : Math.hypot(m.x - p.x, m.y - p.y);
      if (d > lim + (near ? 0 : (m.radius || 0)) || d >= bd) continue;
      var sp = reachable(p, m); if (!sp) continue;
      best = m; bd = d; spot = sp;
    }
    return best ? { m: best, spot: spot } : null;
  }
  function rankOf(id) { var s = S(); return (s.sheet && s.sheet.ranks && s.sheet.ranks[id]) || (s.player.skills && s.player.skills[id]) || 1; }

  /* ---------- press gate: before Focus / cooldown are spent ---------- */
  function gate(e, id) {
    if (id !== ID || !e || !e.player || !e.world) return null;
    var p = e.player, s = e;
    if (s.mode !== "play" || p.hp <= 0) return null;
    var d = skillDef(ID); if (!d || d.leapOff) return null;
    if (rankOf(ID) <= 0) return null;
    if ((p.cooldowns && p.cooldowns[ID] > 0)) return null;
    if (L) {
      if (root.ABFeel && ABFeel.tryBufferSkill) { var bf = ABFeel.tryBufferSkill(e, id); if (bf) return bf; }
      return { ok: false, reason: "leaping" };
    }
    var C = cfg();
    var t = pick(p, null, +C.tiles || 5);
    if (t) { p._saltLeapPick = t; return null; }
    stats.noTarget++;
    try { s.floats.push({ x: p.x, y: p.y - (p.radius || 0.34) - 1.15, text: C.noTargetText || "No target", color: "#d8d0c0", t: 0.8, max: 0.8 }); } catch (x) {}
    return { ok: false, reason: "no target" };
  }

  /* ---------- cast: wrapCast hands us the scaled def and the raw dash ---------- */
  function startLeap(e, d2, rank, raw) {
    var p = e.player, C = cfg();
    var t = p._saltLeapPick; p._saltLeapPick = null;
    if (!t || !alive(t.m)) t = pick(p, null, +C.tiles || 5);
    if (!t) return false;
    var m = t.m, dist = Math.hypot(m.x - p.x, m.y - p.y);
    var pb = dist <= (+C.pointBlankTiles || 1.3) + (m.radius || 0);
    L = { e: e, p: p, world: e.world, uid: m.uid, m: m, d2: d2, rank: rank, raw: raw, t: 0,
      dur: pb ? (+C.hopSec || 0.26) : (+C.sec || 0.3), arc: pb ? (+C.hopArcTiles || 0.4) : (+C.arcTiles || 0.75),
      x0: p.x, y0: p.y, lx: t.spot.x, ly: t.spot.y, lastX: m.x, lastY: m.y, pb: pb, dead: false };
    if (pb) stats.hops++; else stats.leaps++;
    p.facing = Math.atan2(m.y - p.y, m.x - p.x);
    p.targetId = m.uid;
    var now = (e && e.time) || 0;
    if (now < lastIfrAt) lastIfrAt = -99;
    var ifr = +C.iframeSec || 0.1, ifrCd = C.iframeCdSec != null ? +C.iframeCdSec : 0.34;
    if (ifr > 0 && now - lastIfrAt >= ifrCd - 1e-6) { p.iframes = Math.max(p.iframes || 0, ifr); lastIfrAt = now; }
    log.push({ ev: "start", uid: m.uid, dist: +dist.toFixed(2), pb: pb }); if (log.length > 40) log.shift();
    return true;
  }

  function reaverKit(e) { try { return root.ABTree && ABTree.kitOf ? ABTree.kitOf(e.player) : null; } catch (x) { return null; } }

  function findUid(w, uid) { var ms = (w && w.monsters) || []; for (var i = 0; i < ms.length; i++) if (ms[i].uid === uid) return ms[i]; return null; }

  function advance(dt) {
    if (!L) return;
    var s = S(), p = L.p, C = cfg();
    if (!s || s.player !== p || s.world !== L.world || p.hp <= 0 || s.mode !== "play") { L = null; return; }
    var w = s.world, r = p.radius || 0.32;
    L.t += dt || 0;
    var m = findUid(w, L.uid);
    if (alive(m)) { L.lastX = m.x; L.lastY = m.y; var sp = landSpot(p, m, { x: L.x0, y: L.y0 }); if (sp) { L.lx = sp.x; L.ly = sp.y; } }
    else if (!L.dead) {
      L.dead = true;
      var alt = pick(p, { x: L.lastX, y: L.lastY }, +C.retargetTiles || 2.5, m);
      if (alt) { L.uid = alt.m.uid; L.dead = false; L.lastX = alt.m.x; L.lastY = alt.m.y; L.lx = alt.spot.x; L.ly = alt.spot.y; stats.retargets++; log.push({ ev: "retarget", uid: alt.m.uid }); }
      else {
        stats.landedOnDead++;
        /* land where it was: the spot beside its last position, if standable */
        if (!blocked(w, L.lx, L.ly, r)) {} else { L.lx = p.x; L.ly = p.y; }
      }
    }
    var k = Math.min(1, L.t / Math.max(0.05, L.dur));
    var nx = L.x0 + (L.lx - L.x0) * k, ny = L.y0 + (L.ly - L.y0) * k;
    /* never pass into a wall: if the foe moved behind one, stop at the last clear point on the way */
    if (!clearLine(w, p.x, p.y, nx, ny, r * 0.85) || blocked(w, nx, ny, r * 0.85)) {
      var okx = p.x, oky = p.y, n = 8;
      for (var i = 1; i <= n; i++) { var q = i / n, tx = p.x + (nx - p.x) * q, ty = p.y + (ny - p.y) * q; if (blocked(w, tx, ty, r * 0.85)) break; okx = tx; oky = ty; }
      nx = okx; ny = oky; L.stuck = true;
    }
    if (Math.hypot(nx - p.x, ny - p.y) > 0.01) p.facing = Math.atan2(L.lastY - p.y, L.lastX - p.x);
    p.x = nx; p.y = ny; p.walkTo = null;
    L.k = k;
    if (k >= 1) land();
  }

  function land() {
    var Lp = L; L = null;
    var s = S(), p = Lp.p, C = cfg(), r = p.radius || 0.32;
    if (blocked(s.world, p.x, p.y, r)) {
      stats.blockedLands++;
      var placed = false;
      for (var rr = 0.15; rr <= 1.2 && !placed; rr += 0.15) for (var a = 0; a < 12 && !placed; a++) {
        var x = p.x + Math.cos(a / 12 * Math.PI * 2) * rr, y = p.y + Math.sin(a / 12 * Math.PI * 2) * rr;
        if (!blocked(s.world, x, y, r)) { p.x = x; p.y = y; placed = true; }
      }
    }
    var m = findUid(s.world, Lp.uid);
    if (alive(m)) p.facing = Math.atan2(m.y - p.y, m.x - p.x);
    var landIfr0 = p.iframes || 0;
    /* the original dash strike at the landing spot, distance 0 so it does not move again */
    var d2 = Lp.d2, pr = d2.params || {}, d0 = pr.distance;
    pr.distance = 0;
    var before = {};
    try { (s.world.monsters || []).forEach(function (q) { before[q.uid] = q.hp; }); } catch (e) {}
    var kit = reaverKit(Lp.e), swapped = false;
    if (kit && kit.setWakeState && Lp.wakePre && Lp.wakeArmed) {
      var cur = kit.wakeState();
      if (cur && cur[0] === Lp.wakeArmed[0]) { kit.setWakeState(Lp.wakePre); swapped = true; }
    }
    try {
      var T = root.ABTree && ABTree.tools;
      if (T && T.withSkill) T.withSkill(ID, function () { Lp.raw(Lp.e, d2, Lp.rank); }); else Lp.raw(Lp.e, d2, Lp.rank);
      stats.strikes++;
    } catch (err) { console.warn("salt leap strike", err); } finally { p.iframes = landIfr0; }
    pr.distance = d0;
    if (swapped) {
      var armed = Lp.wakeArmed, pre = Lp.wakePre, after = kit.wakeState();
      if (!(armed[0] > pre[0] || armed[1] > pre[1] + 1e-6)) kit.setWakeState(after);
      else kit.setWakeState(armed);
    }
    try { (s.world.monsters || []).forEach(function (q) { if (before[q.uid] != null && q.hp < before[q.uid]) stats.hits++; }); } catch (e) {}
    landFx(Lp, s);
    log.push({ ev: "land", x: +p.x.toFixed(2), y: +p.y.toFixed(2), stuck: !!Lp.stuck }); if (log.length > 40) log.shift();
  }

  /* reuse the skill's own cast FX: the salt streak from take-off to landing and the landing flash */
  function landFx(Lp, s) {
    try {
      var F = root.ABSkillFx; if (!F || !F.post) return;
      var d = skillDef(ID);
      F.post(s, d, Lp.rank, { n: (s.projectiles || []).length, x: Lp.x0, y: Lp.y0, face: Lp.p.facing || 0, traps: [] });
    } catch (e) {}
  }

  function lift() {
    if (!L) return 0;
    var k = L.k || 0;
    return Math.sin(Math.PI * Math.min(1, k)) * L.arc;
  }

  /* ---------- installs ---------- */
  function install() {
    if (root.ABTarget && ABTarget.preCast && !ABTarget.__saltLeap) {
      ABTarget.__saltLeap = true;
      var pc = ABTarget.preCast;
      ABTarget.preCast = function (e, id) { var r = pc.apply(this, arguments); if (r) return r; try { return gate(e, id); } catch (x) { console.warn("salt leap gate", x); return null; } };
      var tk = ABTarget.tick;
      ABTarget.tick = function (s, dt) { var r = tk.apply(this, arguments); try { advance(dt); } catch (x) { console.warn("salt leap tick", x); L = null; } return r; };
    }
    if (root.ABTree && ABTree.wrapCast && !ABTree.__saltLeap) {
      ABTree.__saltLeap = true;
      var wc = ABTree.wrapCast;
      ABTree.wrapCast = function (e, def, rank, raw) {
        var d = skillDef(ID);
        if (!def || def.id !== ID || !d || d.leapOff || typeof raw !== "function") return wc.apply(this, arguments);
        var started = false;
        var raw2 = function (e2, d2, rk) {
          /* called inside wrapCast: tree multipliers and skill id are active here */
          var pr = d2.params || {}, dist0 = pr.distance, rng0 = pr.range;
          pr.distance = 0; pr.range = -1;          /* take-off: i-frames + swing only, no move, no hit yet */
          var tkIfr0 = (e2.player && e2.player.iframes) || 0;
          try { raw(e2, d2, rk); } finally { pr.distance = dist0; pr.range = rng0; if (e2.player) e2.player.iframes = tkIfr0; }
          try { started = startLeap(e2, d2, rk, raw); } catch (x) { console.warn("salt leap start", x); }
        };
        var kit = reaverKit(e), pre = kit && kit.wakeState ? kit.wakeState() : null;
        var out = wc.call(this, e, def, rank, raw2);
        if (L && started) { L.wakePre = pre; L.wakeArmed = kit && kit.wakeState ? kit.wakeState() : null; }
        if (!started && out === false) { /* tree inactive: raw path */ }
        return out;
      };
    }
    if (root.ABSkillFx && ABSkillFx.heroLift && !ABSkillFx.__saltLeap) {
      ABSkillFx.__saltLeap = true;
      var hl = ABSkillFx.heroLift;
      ABSkillFx.heroLift = function (scale) { var v = hl.apply(this, arguments) || 0; try { var l = lift(); if (l > 0) v -= l * (scale || 32); } catch (x) {} return v; };
    }
  }
  install();
  var tries = 0, timer = setInterval(function () { install(); if (++tries > 60) clearInterval(timer); }, 250);

  root.ABSaltLeap = { cfg: cfg, active: function () { return L ? { uid: L.uid, k: L.k || 0, pb: L.pb, dur: L.dur } : null; }, lift: lift,
    pick: function () { var s = S(); var t = s && pick(s.player, null, +cfg().tiles || 5); return t ? { uid: t.m.uid, spot: t.spot, locked: !!t.locked } : null; },
    stats: function () { return JSON.parse(JSON.stringify(stats)); }, log: function () { return log.slice(); } };
})(typeof window !== "undefined" ? window : globalThis);
