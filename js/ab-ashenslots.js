/* v88x-ashen (Scott pt1158u): behaviour of the 14 new Ashen-only slot uniques (data/uniques-ashen.json slotUniques).
   Each has one conditional signature; its strength is the v88v percent (powerBudget.signatureEffects.percent.types, filled from
   slotEffectPct), read through ABEffects.activeEffects so the number matches the tooltip and the v88u duplicate rule (best copy only).
   Outgoing bonuses multiply the player's own hit in ABTree.preDamage (called by the damage function only for hits on foes).
   Incoming changes (Borrowed Cup, Many Hands) refund life right after combat:playerHurt, before the death check that follows it.
   Proc damage (kind effect / thorns / dot / lava / explode) is never boosted and never triggers these. No proc damage is dealt. */
(function (root) {
  "use strict";
  var DMG_KEYS = ["phys", "fire", "cold", "light", "poison", "holy", "magic"];
  var PROC = { effect: 1, thorns: 1, dot: 1, lava: 1, explode: 1 };
  var TYPES = ["long_reach", "close_quarters", "turn_about", "answered_rim", "mana_tithe", "many_hands", "spoken_grip",
    "plain_hand", "road_warm", "unstruck_hour", "flask_oath", "borrowed_second", "packed_kiln", "low_cup",
    /* weapon kinds (Scott 9:40 AM ET) */
    "drawn_breath", "lone_quarry", "untouched_prey", "opening_shot", "kilns_measure", "unbroken_kiln", "empty_row",
    "closing_ring", "traded_cut", "back_cut", "full_cup"];
  var stats = {};
  function bump(k) { stats[k] = (stats[k] || 0) + 1; }

  function stateOf(e) { return e && e.player ? e : (root.ASHBOUND && root.ASHBOUND.state) || null; }
  function now(e) { var s = stateOf(e); return (s && s.time) || 0; }
  function mem(p) { return p._ashenSlots || (p._ashenSlots = {}); }

  /* active worn slot effects: type -> { pct, maxPct, spec, item } */
  function worn(p) {
    var out = {};
    if (!p || !root.ABEffects || !ABEffects.activeEffects) return out;
    var list = ABEffects.activeEffects(p);
    for (var i = 0; i < list.length; i++) {
      var fx = list[i].fx, id = fx && fx.type && fx.type.id;
      if (!id || TYPES.indexOf(id) < 0) continue;
      var n = fx.nums || {}, spec = fx.spec || {};
      out[id] = { pct: typeof n.pct === "number" ? n.pct : 0, maxPct: typeof n.maxPct === "number" ? n.maxPct : null, spec: spec, item: list[i].item };
    }
    return out;
  }
  function specNum(w, k, d) { var v = w && w.spec && w.spec[k]; return typeof v === "number" ? v : d; }
  function dist(a, b) { if (!a || !b) return Infinity; return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0)); }
  function isSkillHit(a) { return !!(a && (a.skill || (root.ABTree && ABTree.curSkill))); }

  function outgoingPct(e, target, a) {
    var p = e.player, W = worn(p), m = mem(p), t = now(e), pct = 0, w, d;
    var skill = isSkillHit(a);
    if ((w = W.long_reach)) { d = dist(p, target); if (d >= specNum(w, "farTiles", 5)) { pct += w.pct; bump("long_reach"); } }
    if ((w = W.close_quarters)) { d = dist(p, target); if (d <= specNum(w, "nearTiles", 1.8)) { pct += w.pct; bump("close_quarters"); } }
    if ((w = W.turn_about)) { if (m.lastTarget && target && m.lastTarget !== target.uid) { pct += w.pct; bump("turn_about"); } }
    if ((w = W.answered_rim)) { if (m.rimUntil > t) { pct += w.pct; m.rimUntil = 0; bump("answered_rim"); } }
    if ((w = W.spoken_grip) && skill) { pct += w.pct; bump("spoken_grip"); }
    if ((w = W.plain_hand) && !skill && a.kind === "attack") { pct += w.pct; bump("plain_hand"); }
    if ((w = W.road_warm) && p.moving) { pct += w.pct; bump("road_warm"); }
    if ((w = W.unstruck_hour)) {
      var step = specNum(w, "stepSec", 1), full = specNum(w, "fullSec", 5);
      var since = m.lastHurt != null ? Math.max(0, t - m.lastHurt) : full;
      var steps = Math.floor(Math.min(since, full) / step + 1e-9), all = Math.max(1, Math.floor(full / step + 1e-9));
      var cap = w.maxPct != null ? w.maxPct : w.pct * all;
      var add = Math.min(cap, w.pct * steps);
      if (add > 0) { pct += add; bump("unstruck_hour"); }
    }
    if ((w = W.flask_oath)) { if (m.flaskUntil > t) { pct += w.pct; bump("flask_oath"); } }
    if ((w = W.packed_kiln)) {
      var r = specNum(w, "radius", 3), n = 0, ms = (e.world && e.world.monsters) || [];
      for (var i = 0; i < ms.length; i++) { var o = ms[i]; if (!o || o === target || o.dead || o.friendly || o.dummy) continue; if (dist(o, target) <= r) n++; }
      var cap2 = w.maxPct != null ? w.maxPct : w.pct * 3;
      if (n > 0) { pct += Math.min(cap2, w.pct * n); bump("packed_kiln"); }
    }
    if ((w = W.low_cup) && skill) {
      var sh = e.sheet || {}, mm = sh.mana || 0;
      if (mm > 0) { var missing = Math.max(0, Math.min(1, 1 - (p.mana || 0) / mm)); if (missing > 0) { pct += w.pct * missing; bump("low_cup"); } }
    }
    /* ---- weapon-kind Ashen uniques (Scott 9:40 AM ET) ---- */
    var ms2, j, q;
    if ((w = W.drawn_breath) && target && target.uid) {
      var streak = (m.breathTarget === target.uid) ? (m.breathN || 0) + 1 : 0;
      m.breathTarget = target.uid; m.breathN = streak;
      var capB = w.maxPct != null ? w.maxPct : w.pct * 4;
      if (streak > 0) { pct += Math.min(capB, w.pct * streak); bump("drawn_breath"); }
    }
    if ((w = W.lone_quarry)) {
      var rl = specNum(w, "radius", 3), others = 0; ms2 = (e.world && e.world.monsters) || [];
      for (j = 0; j < ms2.length; j++) { q = ms2[j]; if (!q || q === target || q.dead || q.friendly || q.dummy) continue; if (dist(q, target) <= rl) { others++; break; } }
      if (!others) { pct += w.pct; bump("lone_quarry"); }
    }
    if ((w = W.untouched_prey) && target && target.maxHp > 0) {
      if (target.hp / target.maxHp > specNum(w, "hpPct", 80) / 100) { pct += w.pct; bump("untouched_prey"); }
    }
    if ((w = W.opening_shot) && target && target.uid) {
      var seen = m.opened || (m.opened = {});
      if (!seen[target.uid]) {
        seen[target.uid] = 1; m.openedN = (m.openedN || 0) + 1; pct += w.pct; bump("opening_shot");
        /* keep the list bounded without forgetting the foe just opened */
        if (m.openedN > 400) { m.opened = {}; m.opened[target.uid] = 1; m.openedN = 1; }
      }
    }
    if ((w = W.kilns_measure) && target && (target.boss || target.rank === "boss")) { pct += w.pct; bump("kilns_measure"); }
    if ((w = W.unbroken_kiln)) {
      var life = (e.sheet && e.sheet.life) || 0;
      if (life > 0 && p.hp / life > specNum(w, "hpPct", 80) / 100) { pct += w.pct; bump("unbroken_kiln"); }
    }
    if ((w = W.empty_row)) {
      var fr = (e.world && e.world.friends) || [], live = 0;
      for (j = 0; j < fr.length; j++) { q = fr[j]; if (q && !q.dead && !q.hireling && q.minionId) live++; }
      if (!live) { pct += w.pct; bump("empty_row"); }
    }
    if ((w = W.closing_ring)) {
      var rc = specNum(w, "radius", 3), near = 0; ms2 = (e.world && e.world.monsters) || [];
      for (j = 0; j < ms2.length; j++) { q = ms2[j]; if (!q || q.dead || q.friendly || q.dummy) continue; if (dist(q, p) <= rc) near++; }
      var capC = w.maxPct != null ? w.maxPct : w.pct * 3;
      if (near > 0) { pct += Math.min(capC, w.pct * near); bump("closing_ring"); }
    }
    if ((w = W.traded_cut)) {
      if (m.lastHurt != null && t - m.lastHurt <= specNum(w, "windowSec", 3)) { pct += w.pct; bump("traded_cut"); }
    }
    if ((w = W.back_cut) && target && typeof target.facing === "number") {
      var toPlayer = Math.atan2((p.y || 0) - (target.y || 0), (p.x || 0) - (target.x || 0));
      var diff = Math.abs(Math.atan2(Math.sin(toPlayer - target.facing), Math.cos(toPlayer - target.facing)));
      if (diff >= (180 - specNum(w, "arcDeg", 120) / 2) * Math.PI / 180) { pct += w.pct; bump("back_cut"); }
    }
    if ((w = W.full_cup) && skill) {
      var mmx = (e.sheet && e.sheet.mana) || 0;
      if (mmx > 0) { var frac = Math.max(0, Math.min(1, (p.mana || 0) / mmx)); if (frac > 0) { pct += w.pct * frac; bump("full_cup"); } }
    }
    if (target && target.uid) m.lastTarget = target.uid;
    return pct;
  }

  function wrapPreDamage() {
    var T = root.ABTree;
    if (!T || typeof T.preDamage !== "function" || T.__ashenSlots) return false;
    var orig = T.preDamage;
    T.preDamage = function (e, target, a) {
      var r = orig.apply(this, arguments);
      try {
        if (e && e.player && target && target !== e.player && !target.friendly && a && a.source === "player" && !a.minion && !PROC[a.kind]) {
          var pct = outgoingPct(e, target, a);
          if (pct > 0) { var k = 1 + pct / 100; if (T.bucket) T.bucket(a, "pool", k); else for (var i = 0; i < DMG_KEYS.length; i++) if (typeof a[DMG_KEYS[i]] === "number") a[DMG_KEYS[i]] *= k; a.ashenSlotPct = Math.round(pct * 10) / 10; }
        }
      } catch (err) { /* never break combat */ }
      return r;
    };
    T.__ashenSlots = true;
    return true;
  }

  /* refund life taken after combat:playerHurt (runs inside the emit, before the death check) */
  function onHurt(ev) {
    var e = stateOf(ev && ev.state), p = e && e.player; if (!p) return;
    var m = mem(p); m.lastHurt = now(e);
    var amt = ev.amount || 0; if (!(amt > 0) || PROC[ev.kind]) return;
    var W = worn(p), sh = e.sheet || {}, w, refund = 0;
    if ((w = W.mana_tithe)) {
      var life = sh.life || 0, mana = sh.mana || 0;
      if (life > 0 && mana > 0) {
        var want = amt * w.pct / 100;            // life to be paid from mana
        var ratio = mana / life;                  // mana per life, proportional to the pools
        var can = (p.mana || 0) / ratio;
        var pay = Math.min(want, can);
        if (pay > 0) { p.mana = Math.max(0, (p.mana || 0) - pay * ratio); refund += pay; bump("mana_tithe"); }
      }
    }
    if ((w = W.many_hands)) {
      var r = specNum(w, "radius", 5), n = 0, fr = (e.world && e.world.friends) || [];
      for (var i = 0; i < fr.length; i++) { var f = fr[i]; if (!f || f.dead || f.hireling || !f.minionId) continue; if (dist(f, p) <= r) n++; }
      var cap = w.maxPct != null ? w.maxPct : w.pct * 3;
      var red = Math.min(cap, w.pct * n);
      if (red > 0) { refund += amt * red / 100; bump("many_hands"); }
    }
    if (refund > 0) p.hp = Math.min(sh.life || Infinity, (p.hp || 0) + Math.min(refund, amt));
  }

  function onBlock(ev) {
    var e = stateOf(ev && ev.state), p = e && e.player; if (!p) return;
    if (ev.target && ev.target !== p) return;
    var w = worn(p).answered_rim; if (!w) return;
    mem(p).rimUntil = now(e) + specNum(w, "windowSec", 4);
  }

  function onKilled(ev) {
    var e = stateOf(ev && ev.state), p = e && e.player; if (!p) return;
    var t = ev.target; if (!t || t === p || t.friendly || t.hireling) return;
    var w = worn(p).borrowed_second; if (!w || !(w.pct > 0)) return;
    var cd = p.cooldowns || {}, any = false;
    for (var k in cd) if (cd[k] > 0) { cd[k] = cd[k] * (1 - Math.min(100, w.pct) / 100); any = true; }
    if (any) bump("borrowed_second");
  }

  function flaskDrunk(player) {
    var e = stateOf(null); if (!player || !e) return;
    var w = worn(player).flask_oath; if (!w) return;
    mem(player).flaskUntil = now(e) + specNum(w, "duration", 5);
    bump("flask_oath_drink");
  }
  function wrapFlasks() {
    var F = root.ABFlasks; if (!F || F.__ashenSlots) return false;
    ["use", "applyDrink"].forEach(function (fn) {
      var orig = F[fn]; if (typeof orig !== "function") return;
      F[fn] = function (player) { var r = orig.apply(this, arguments); try { if (r && r.ok) flaskDrunk(player); } catch (err) {} return r; };
    });
    F.__ashenSlots = true;
    return true;
  }

  var bound = false;
  function bind() {
    if (bound || !root.ABBus) return;
    bound = true;
    ABBus.on("combat:playerHurt", onHurt);
    ABBus.on("combat:block", onBlock);
    ABBus.on("combat:killed", onKilled);
  }
  function install() { bind(); wrapPreDamage(); wrapFlasks(); }
  install();
  if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", install);

  root.ABAshenSlots = { worn: worn, stats: stats, install: install, types: TYPES };
})(typeof window !== "undefined" ? window : globalThis);
