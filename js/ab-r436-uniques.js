/* r436 (Scott Dec 28 t2353u): distinct unique effects for the leftover gloves, rings and belts that still shared
   base-effect templates (hit_chill, nth, elem_conv) or capstone templates (stacks, hurt, kill, elem_conv_cap), plus
   Row Walkers, Herd Treads, Rowwalker Greaves and Kiln Tyrant's Collar.
   Same approach as r435 (js/ab-r435-uniques.js): a separate module hooked onto ABRework, effects resolved live by uniqueId
   (legacy saves included), fixed printed numbers, no internal cooldowns, no attack-speed penalties, item damage never
   triggers item damage. Ashen versions keep and deepen their base item's mechanic. Elemental conversion items keep their
   conversion (js/ab-elemconv.js, keyed by item id) and gain a distinct rider. Hearthbrand and the r427 amulets and boots
   are untouched. SAVE_VERSION 9. */
(function (root) {
  "use strict";
  var stats = {};
  function bump(k) { stats[k] = (stats[k] || 0) + 1; }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function DX() { return root.ABDistinct; }
  function H() { return DX() && DX()._h; }
  function RW() { return root.ABRework; }
  function now(s) { s = s || S(); return (s && (s.time != null ? s.time : s.t)) || 0; }
  function mem(p) {
    if (!p._rw) Object.defineProperty(p, "_rw", { value: {}, writable: true, configurable: true, enumerable: false });
    return p._rw;
  }
  var PROC = { effect: 1, thorns: 1, dot: 1, lava: 1, explode: 1 };
  function alive(t) { return !!(t && !t.dead && t.hp > 0 && !t.friendly && !t.npc); }
  function isBoss(t) { return !!(t && (t.rank === "boss" || t.boss)); }
  function isElite(t) { return !!(t && (t.rank === "elite" || t.rank === "champion" || t.elite || isBoss(t))); }
  function mons(s) { return ((s.world && s.world.monsters) || []).filter(alive); }
  function dist(a, b) { return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0)); }
  function inTown(s) { return !!(s.world && s.world.kind === "town" && s.world.id !== "test_grounds"); }
  function near(s, x, y, r, skip) { return mons(s).filter(function (q) { return q !== skip && Math.hypot(q.x - x, q.y - y) <= r + (q.radius || 0.3); }); }
  function nearest(s, x, y, r, skip) { var best = null, bd = 1e9; near(s, x, y, r, skip).forEach(function (q) { var d = Math.hypot(q.x - x, q.y - y); if (d < bd) { bd = d; best = q; } }); return best; }
  function chilled(t) { return !!(t && t.slowT > 0); }
  function isMyth(it) { if (!it) return false; if (it.tier === "mythical") return true; try { return !!(root.ABCraft && ABCraft.displayId && ABCraft.displayId(it) === "mythical"); } catch (e) { return false; } }
  function flash(s, x, y, color, r) { var h = H(); if (h && h.flash) h.flash(s, x, y, color, r); }
  function exact(s, t, el, amt, tag) { var h = H(); if (!h || !alive(t) || !(amt > 0)) return 0; bump("dmg"); return h.deal(s, t, el, amt, tag, true); }
  function directPoison(s, t, amt, tag) {
    if (!alive(t) || !(amt > 0) || !root.ABEffects || !ABEffects.applyHit) return 0;
    var em = 0; try { em = (s.sheet && s.sheet.poisonMult) || 0; } catch (e) { em = 0; }
    ABEffects.applyHit(s, t, { kind: "effect", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: tag || "distinct", _rwExact: true, _rwOwn: true, _directPoison: true, poison: amt / (1 + em) });
    bump("dmg"); return amt;
  }
  function dmg(s, t, el, amt, tag) { return el === "poison" ? directPoison(s, t, amt, tag) : exact(s, t, el, amt, tag); }
  function refHit(s) {
    var T = root.ABTree, ref = null;
    try { ref = T && T.procRefHit && s && s.player ? T.procRefHit(s) : null; } catch (e) { ref = null; }
    if (ref && ref.avg > 0) return ref.avg;
    var h = H(); return Math.max(1, h ? h.weaponHit(s) : 1);
  }
  function maxLife(s) { var h = H(); return h ? h.maxLife(s) : (s.sheet && s.sheet.life) || 1; }
  function maxMana(s) { var h = H(); return h ? h.maxMana(s) : (s.sheet && s.sheet.mana) || 1; }
  function heal(s, amt) { var h = H(); if (h && amt > 0) h.heal(s, amt); }
  function mana(s, amt) { var h = H(); if (h && amt > 0) h.mana(s, amt); }
  function ward(s, id, name, amt, dur, cap) { var h = H(); if (h && amt > 0) return h.ward(s, id, name, amt, dur, cap); return 0; }
  function chill(t, dur) { var h = H(); if (h && t && dur > 0) h.chill(t, dur); }
  function buff(s, id, name, dur, mods) { var h = H(); if (h) h.buff(s, id, name, dur, mods); }
  function isSkill(ev) { return !!((ev && (ev.skill || ev.kind === "spell")) || (root.ABTree && ABTree.curSkill)); }
  function cfg() { var d = root.ASHBOUND_DATA; return (d && d.distinctEffects) || {}; }
  function isR436(m) { return typeof m === "string" && m.indexOf("r436_") === 0; }

  function worn(p) {
    var out = { fx: {}, cap: {}, any: false }, dx = DX(); if (!dx || !p) return out;
    var eq = p.equipment || {}, C = cfg();
    for (var k in eq) {
      var it = eq[k]; if (!it || !it.uniqueId || it.identified === false) continue;
      if (root.ABWear && ABWear.active && !ABWear.active(it)) continue;
      var id = it.uniqueId, d = dx.effDef ? dx.effDef(id) : (C.effects || {})[id];
      var ashen = id.indexOf("ashen_") === 0;
      if (d && isR436(d.mech) && !out.fx[d.mech]) { out.fx[d.mech] = { id: id, n: d, ashen: ashen, item: it }; out.any = true; }
      if (isMyth(it)) {
        var c = dx.capDef ? dx.capDef(id) : (C.capstones || {})[id];
        if (c && isR436(c.mech) && !out.cap[c.mech]) { out.cap[c.mech] = { id: id, n: c, ashen: ashen, item: it }; out.any = true; }
      }
    }
    return out;
  }
  function st(s) {
    var p = s.player, m = mem(p);
    if (!m.r436 || m.r436.world !== s.world) {
      m.r436 = { world: s.world, lastT: null, lx: null, ly: null, step: 0, moving: false, wasMoving: false, lastHit: null, lastTarget: null,
        binds: 0, blooms: [], rows: [], rowDist: 0, herd: 0, stride: 0, shards: 0, shardAmt: 0, chorusPrev: null, pealSkill: null, pealCast: null,
        tether: null, tide: [], turn: false, marks: {}, slagged: {}, firsts: {}, refundT: -1 };
    }
    return m.r436;
  }
  function direct(s, ev) {
    var t = ev.target;
    return !!(t && t !== s.player && !t.friendly && ev.source === "player" && !ev.minion && ev.amount > 0 && !ev._dot && !PROC[ev.kind]);
  }
  function basis(s, ev) { return ev && ev.amount > 0 ? ev.amount : refHit(s); }
  function recent(s) { var x = st(s), t = now(s); return x.lastHit && t - x.lastHit.t <= 5 ? x.lastHit.amt : refHit(s); }
  function splash(s, x, y, r, el, amt, tag, skip) { near(s, x, y, r, skip).forEach(function (q) { dmg(s, q, el, amt, tag); }); }
  function attacker(ev) {
    var a = ev && (ev.sourceRef || ev.attacker || ev.from || ev.enemy); if (a && alive(a)) return a;
    var s = S(); return s ? nearest(s, s.player.x, s.player.y, 3.5, null) : null;
  }
  function refund(s, sec) { var c = s.player.cooldowns || {}; for (var k in c) if (c[k] > 0) c[k] = Math.max(0, c[k] - sec); }

  var HIT = {}, KILL = {}, HURT = {}, TICK = {}, DODGE = {};
  var CAP = {}, CAPTICK = {};

  /* ---------- base effects ---------- */
  /* Rimebound Grip: hits on chilled foes bind rime, up to max; dodging releases the binds as cold around you. */
  HIT.r436_rime_bind = function (s, w, ev) {
    var x = st(s); if (!chilled(ev.target)) return;
    x.binds = Math.min(w.n.max || 4, x.binds + 1); bump("rime:bind");
  };
  DODGE.r436_rime_bind = function (s, w) {
    var x = st(s), n = w.n, p = s.player; if (!(x.binds > 0)) return;
    var amt = recent(s) * (n.dmgPct || 18) / 100 * x.binds;
    near(s, p.x, p.y, n.radius || 2.6, null).forEach(function (q) { dmg(s, q, "cold", amt, n.name); chill(q, n.chill || 1.5); });
    if (w.ashen) mana(s, maxMana(s) * (n.manaPct || 2) / 100 * x.binds);
    flash(s, p.x, p.y, "#bff4ff", n.radius || 2.6); bump("rime:release"); x.binds = 0;
  };
  /* Tidewrack Band: hits leave tidewrack and chill; hitting a foe already marked by tidewrack bursts it. */
  HIT.r436_tidewrack = function (s, w, ev) {
    var n = w.n, t = ev.target;
    if (t._r436Wrack) { dmg(s, t, "cold", basis(s, ev) * (n.dmgPct || 24) / 100, n.name); bump("wrack:burst"); }
    t._r436Wrack = true; chill(t, n.chill || 1.5);
  };
  /* Blightbloom Band: kills plant a bloom; walking over it bursts poison and heals. */
  KILL.r436_blight_bloom = function (s, w, ev) {
    var x = st(s), t = ev.target, n = w.n; if (!t) return;
    x.blooms.push({ x: t.x, y: t.y, end: now(s) + (n.dur || 6) });
    while (x.blooms.length > (n.max || 5)) x.blooms.shift();
    bump("bloom:plant");
  };
  TICK.r436_blight_bloom = function (s, w) {
    var x = st(s), n = w.n, p = s.player, t = now(s);
    x.blooms = x.blooms.filter(function (f) {
      if (!(f.end > t)) return false;
      if (Math.hypot(f.x - p.x, f.y - p.y) <= (n.pick || 1)) {
        splash(s, f.x, f.y, n.radius || 2.2, "poison", recent(s) * (n.dmgPct || 40) / 100, n.name);
        heal(s, maxLife(s) * (n.healPct || 2) / 100);
        flash(s, f.x, f.y, "#9be06a", n.radius || 2.2); bump("bloom:burst"); return false;
      }
      return true;
    });
  };
  /* Chorus Band: hitting a different foe makes the chorus answer on the foe you hit before. */
  HIT.r436_chorus_answer = function (s, w, ev) {
    var x = st(s), n = w.n, t = ev.target;
    if (x.chorusPrev && x.chorusPrev !== t && alive(x.chorusPrev)) {
      dmg(s, x.chorusPrev, "cold", basis(s, ev) * (n.dmgPct || 28) / 100, n.name);
      if (w.ashen) heal(s, maxLife(s) * (n.healPct || 1) / 100);
      bump("chorus");
    }
    x.chorusPrev = t;
  };
  /* Stormglass Loop: skill hits store a glass shard; a basic attack releases every shard as lightning. */
  HIT.r436_glass_shards = function (s, w, ev) {
    var x = st(s), n = w.n;
    if (isSkill(ev)) { x.shards = Math.min(n.max || 4, x.shards + 1); x.shardAmt = basis(s, ev); bump("shard:store"); return; }
    if (x.shards > 0) {
      dmg(s, ev.target, "lightning", (x.shardAmt || basis(s, ev)) * (n.dmgPct || 22) / 100 * x.shards, n.name);
      flash(s, ev.target.x, ev.target.y, "#c8b6ff", 1.3); bump("shard:release"); x.shards = 0;
    }
  };
  /* Peal Signet: dodging rings the signet at the nearest foe. */
  DODGE.r436_signet_peal = function (s, w) {
    var n = w.n, p = s.player, q = nearest(s, p.x, p.y, n.radius || 5, null); if (!q) return;
    dmg(s, q, "lightning", recent(s) * (n.dmgPct || 35) / 100, n.name);
    if (w.ashen) mana(s, maxMana(s) * (n.manaPct || 2) / 100);
    flash(s, q.x, q.y, "#ffe08a", 1.3); bump("signet");
  };
  /* Pealbound Grip: a skill hit with a different skill than your previous skill hit peals around the target. */
  HIT.r436_pealbound = function (s, w, ev) {
    var x = st(s), n = w.n;
    if (!isSkill(ev)) { x.pealBasic = true; return; }
    var sk = ev.skill || (root.ABTree && ABTree.curSkill) || "skill";
    if (ev.rwAction && x.pealCast === ev.rwAction) return;
    if ((x.pealSkill && x.pealSkill !== sk) || (!x.pealSkill && x.pealBasic)) {
      splash(s, ev.target.x, ev.target.y, n.radius || 2.4, "lightning", basis(s, ev) * (n.dmgPct || 30) / 100, n.name);
      ward(s, "r436-pealbound", n.name, maxLife(s) * (n.wardPct || 2) / 100, 3);
      flash(s, ev.target.x, ev.target.y, "#ffe08a", n.radius || 2.4); bump("pealbound");
    }
    x.pealSkill = sk; x.pealCast = ev.rwAction; x.pealBasic = false;
  };
  /* Tether Sash: hits tether the foe; when it gets farther than the tether length, the tether snaps. */
  HIT.r436_tether_snap = function (s, w, ev) {
    var x = st(s);
    x.tether = { t: ev.target, amt: basis(s, ev) };
    if (w.n.cdCut > 0) { refund(s, w.n.cdCut); bump("tether:refund"); }
    bump("tether:tie");
  };
  TICK.r436_tether_snap = function (s, w) {
    var x = st(s), n = w.n, p = s.player; if (!x.tether) return;
    var t = x.tether.t;
    if (!alive(t)) { x.tether = null; return; }
    if (dist(p, t) > (n.tiles || 3)) {
      dmg(s, t, "lightning", x.tether.amt * (n.dmgPct || 32) / 100, n.name);
      flash(s, t.x, t.y, "#d7c8ff", 1.2); bump("tether:snap"); x.tether = null;
    }
  };
  /* Prismstitch Grips: keeps its conversion; hits also split a prism shard to one other nearby foe. */
  HIT.r436_prism_split = function (s, w, ev) {
    var n = w.n, t = ev.target, q = nearest(s, t.x, t.y, n.radius || 3, t); if (!q) return;
    dmg(s, q, "lightning", basis(s, ev) * (n.dmgPct || 15) / 100, n.name); bump("prism");
  };
  /* Temper Sash: keeps its conversion; hits temper a small ward. */
  HIT.r436_temper_ward = function (s, w, ev) {
    var n = w.n;
    ward(s, "r436-temper", n.name, maxLife(s) * (n.wardPct || 1.5) / 100, n.dur || 3, maxLife(s) * (n.maxPct || 12) / 100); bump("temper");
  };
  /* Row Walkers: moving lays snare rows behind you; foes standing in a row are chilled and take poison. */
  TICK.r436_snare_rows = function (s, w, dt) {
    var x = st(s), n = w.n, p = s.player, t = now(s);
    if (p.moving || x.step > 0.01) {
      x.rowDist += x.step || 0;
      if (x.rowDist >= (n.step || 1)) {
        x.rowDist = 0;
        x.rows.push({ x: p.x, y: p.y, end: t + (n.dur || 3), hit: [] });
        while (x.rows.length > (n.max || 6)) x.rows.shift();
        bump("row:lay");
      }
    }
    x.rows = x.rows.filter(function (r) {
      if (!(r.end > t)) return false;
      near(s, r.x, r.y, n.radius || 0.9, null).forEach(function (q) {
        if (r.hit.indexOf(q) >= 0) return;
        r.hit.push(q);
        dmg(s, q, "poison", recent(s) * (n.dmgPct || 18) / 100, n.name); chill(q, n.chill || 1.5); bump("row:snare");
      });
      return true;
    });
  };
  /* Herd Treads: moving gathers the herd; stopping sends it at the nearest foe. */
  TICK.r436_herd_gather = function (s, w, dt) {
    var x = st(s), n = w.n, p = s.player;
    var moving = !!p.moving || x.step > 0.01;
    if (moving) { x.herd = Math.min(n.max || 4, x.herd + (dt || 0) * 2); return; }
    if (x.wasMoving && x.herd >= 1) {
      var q = nearest(s, p.x, p.y, n.radius || 5, null), steps = Math.floor(x.herd);
      if (q) {
        dmg(s, q, "cold", recent(s) * (n.dmgPct || 20) / 100 * steps, n.name);
        if (w.ashen) splash(s, q.x, q.y, 2, "cold", recent(s) * (n.dmgPct || 20) / 100 * steps * 0.5, n.name, q);
        flash(s, q.x, q.y, "#bfefff", 1.4); bump("herd");
      }
      x.herd = 0;
    }
  };
  /* Rowwalker Greaves: moving builds stride; the first hit after you stop spends it as cold. */
  TICK.r436_stride_spend = function (s, w, dt) {
    var x = st(s), n = w.n, p = s.player;
    if (p.moving || x.step > 0.01) x.stride = Math.min(n.max || 4, x.stride + (dt || 0) * 2);
  };
  HIT.r436_stride_spend = function (s, w, ev) {
    var x = st(s), n = w.n, p = s.player;
    if ((p.moving || x.step > 0.01) || x.stride < 1) return;
    var steps = Math.floor(x.stride);
    dmg(s, ev.target, "cold", basis(s, ev) * (n.dmgPct || 15) / 100 * steps, n.name);
    bump("stride"); x.stride = 0;
  };
  /* Kiln Tyrant's Collar: hits mark elites and bosses; when a marked foe strikes you, the collar answers. */
  HIT.r436_tyrant_mark = function (s, w, ev) { if (isElite(ev.target)) { st(s).marks[ev.target.uid] = ev.target; bump("tyrant:mark"); } };
  HURT.r436_tyrant_mark = function (s, w, ev) {
    var x = st(s), n = w.n, a = attacker(ev); if (!a || !x.marks[a.uid]) return;
    dmg(s, a, "lightning", recent(s) * (n.dmgPct || 40) / 100, n.name);
    flash(s, a.x, a.y, "#d7c8ff", 1.2); bump("tyrant:answer");
  };

  /* ---------- capstones ---------- */
  CAP.r436_cap_longwater = function (s, w, kind, ev) {
    if (kind !== "hit") return;
    var p = s.player, best = null, bd = -1;
    near(s, p.x, p.y, w.n.radius || 6, ev.target).forEach(function (q) { var dd = dist(p, q); if (dd > bd) { bd = dd; best = q; } });
    if (!best) return;
    dmg(s, best, "cold", basis(s, ev) * (w.n.dmgPct || 25) / 100, w.n.name); bump("cap:longwater");
  };
  CAP.r436_cap_plain = function (s, w, kind, ev) {
    if (kind !== "hit" || isSkill(ev)) return;
    dmg(s, ev.target, "phys", basis(s, ev) * (w.n.dmgPct || 18) / 100, w.n.name); bump("cap:plain");
  };
  CAP.r436_cap_root = function (s, w, kind, ev) {
    if (kind !== "kill" || !ev.target) return;
    var n = w.n;
    near(s, ev.target.x, ev.target.y, n.radius || 2.4, null).forEach(function (q) { chill(q, n.chill || 1.5); });
    ward(s, "r436-cap-root", n.name, maxLife(s) * (n.wardPct || 5) / 100, n.dur || 3); bump("cap:root");
  };
  CAP.r436_cap_turnabout = function (s, w, kind, ev) {
    var x = st(s);
    if (kind === "hurt") { x.turn = true; bump("cap:turnabout:arm"); return; }
    if (kind === "hit" && x.turn) { dmg(s, ev.target, "phys", basis(s, ev) * (w.n.dmgPct || 30) / 100, w.n.name); x.turn = false; bump("cap:turnabout"); }
  };
  CAP.r436_cap_tidewrack = function (s, w, kind, ev) {
    if (kind !== "hurt") return;
    var n = w.n, a = attacker(ev); if (!a) return;
    dmg(s, a, "cold", (ev.amount || 0) * (n.dmgPct || 25) / 100, n.name); chill(a, n.chill || 1.5); bump("cap:tidewrack");
  };
  CAP.r436_cap_tithe = function (s, w, kind, ev) {
    if (kind !== "hurt") return;
    var n = w.n, p = s.player;
    splash(s, p.x, p.y, n.radius || 2.6, "fire", (ev.amount || 0) * (n.dmgPct || 35) / 100, n.name); bump("cap:tithe");
  };
  CAP.r436_cap_fearbind = function (s, w, kind, ev) {
    if (kind !== "hurt") return;
    var n = w.n, p = s.player;
    ward(s, "r436-cap-fearbind", n.name, maxLife(s) * (n.wardPct || 8) / 100, n.dur || 4);
    near(s, p.x, p.y, n.radius || 2.6, null).forEach(function (q) { chill(q, n.chill || 1.5); });
    bump("cap:fearbind");
  };
  CAP.r436_cap_blight = function (s, w, kind, ev) {
    if (kind !== "kill" || !ev.target) return;
    var n = w.n, t = ev.target;
    splash(s, t.x, t.y, n.radius || 2.4, "poison", recent(s) * (n.dmgPct || 40) / 100, n.name);
    if (n.cdCut > 0) refund(s, n.cdCut);
    bump("cap:blight");
  };
  CAP.r436_cap_braided = function (s, w, kind) {
    if (kind !== "kill") return;
    ward(s, "r436-cap-braided", w.n.name, maxLife(s) * (w.n.wardPct || 4) / 100, w.n.dur || 3); bump("cap:braided");
  };
  CAP.r436_cap_coalcheek = function (s, w, kind, ev) {
    if (kind !== "kill" || !ev.target) return;
    if (dist(s.player, ev.target) <= (w.n.tiles || 2)) { heal(s, maxLife(s) * (w.n.healPct || 3) / 100); bump("cap:coalcheek"); }
  };
  CAP.r436_cap_stormglass = function (s, w, kind, ev) {
    if (kind !== "kill" || !ev.target) return;
    var n = w.n, t = ev.target;
    splash(s, t.x, t.y, n.radius || 2.2, "lightning", recent(s) * (n.dmgPct || 35) / 100, n.name);
    mana(s, maxMana(s) * (n.manaPct || 3) / 100);
    if (n.cdCut > 0) refund(s, n.cdCut);
    bump("cap:stormglass");
  };
  CAP.r436_cap_flask = function (s, w, kind) {
    if (kind !== "kill") return;
    heal(s, maxLife(s) * (w.n.healPct || 3) / 100); mana(s, maxMana(s) * (w.n.manaPct || 3) / 100); bump("cap:flask");
  };
  CAP.r436_cap_quicksilver = function (s, w, kind) {
    if (kind !== "kill") return;
    buff(s, "r436-cap-quicksilver", w.n.name, w.n.buffSec || 3, { frw: w.n.move || 12 }); bump("cap:quicksilver");
  };
  CAP.r436_cap_clinker = function (s, w, kind, ev) {
    if (kind !== "hit" || !ev.crit) return;
    dmg(s, ev.target, "phys", basis(s, ev) * (w.n.dmgPct || 30) / 100, w.n.name); bump("cap:clinker");
  };
  CAP.r436_cap_mirecoil = function (s, w, kind, ev) {
    if (kind !== "hit" || !ev.target || ev.target._r436Mire) return;
    ev.target._r436Mire = true;
    splash(s, ev.target.x, ev.target.y, w.n.radius || 2, "poison", basis(s, ev) * (w.n.dmgPct || 25) / 100, w.n.name);
    bump("cap:mirecoil");
  };
  CAP.r436_cap_tether = function (s, w, kind, ev) {
    if (kind !== "hit") return;
    var x = st(s); if (!x.tether) return;
    mana(s, maxMana(s) * (w.n.manaPct || 1) / 100); bump("cap:tether");
  };
  CAP.r436_cap_herd = function (s, w, kind) {
    if (kind !== "kill") return;
    buff(s, "r436-cap-herd", w.n.name, w.n.buffSec || 3, { ias: w.n.ias || 10 }); bump("cap:herd");
  };
  CAP.r436_cap_rows = function (s, w, kind, ev) {
    if (kind !== "kill" || !ev.target) return;
    var n = w.n;
    st(s).rows.push({ x: ev.target.x, y: ev.target.y, end: now(s) + (n.dur || 4), hit: [] });
    bump("cap:rows");
  };


  /* Kilnglass Orb (Ashen): the hum still grants its ward on its timer, and now also rings lightning at nearby foes. */
  TICK.r436_kilnglass_hum = function (s, w, dt) {
    var x = st(s), n = w.n;
    x.hum = (x.hum || 0) + (dt || 0);
    if (x.hum < (n.every || 6)) return;
    x.hum = 0;
    ward(s, "r436-hum", n.name, maxLife(s) * (n.wardPct || 6) / 100, n.dur || 5, maxLife(s) * (n.maxPct || 15) / 100);
    var p = s.player;
    splash(s, p.x, p.y, n.radius || 3, "lightning", refHit(s) * (n.dmgPct || 20) / 100, n.name);
    bump("hum");
  };
  /* Kilnstep Slippers capstone: kills while moving leave a warm step that bursts. */
  CAP.r436_cap_kilnstep = function (s, w, kind) {
    if (kind !== "kill") return;
    var p = s.player; if (!(p.moving)) return;
    splash(s, p.x, p.y, w.n.radius || 2.2, "lightning", recent(s) * (w.n.dmgPct || 35) / 100, w.n.name); bump("cap:kilnstep");
  };
  /* Gale-Woven Treads capstone: kills while moving gather wind; the wind quickens you. */
  CAP.r436_cap_gale = function (s, w, kind) {
    if (kind !== "kill") return;
    var n = w.n;
    heal(s, maxLife(s) * (n.healPct || 4.5) / 100);
    if (n.cdCut > 0) refund(s, n.cdCut);
    if (s.player.moving) buff(s, "r436-cap-gale", n.name, n.buffSec || 3, { frw: n.move || 12 });
    bump("cap:gale");
  };

  /* ---------- dispatch ---------- */
  function onEvent(kind, ev, s) {
    if (!s || !s.player || !ev) return;
    var W = worn(s.player); if (!W.any) return;
    var x = st(s), t = now(s);
    if (kind === "hit") {
      if (!direct(s, ev)) return;
      x.lastHit = { amt: ev.amount, t: t };
      for (var k in W.fx) if (HIT[k]) HIT[k](s, W.fx[k], ev);
      for (var c in W.cap) if (CAP[c]) CAP[c](s, W.cap[c], "hit", ev);
      x.lastTarget = ev.target;
    } else if (kind === "kill") {
      if (!ev.target || ev.target === s.player || ev.target.friendly) return;
      for (var k2 in W.fx) if (KILL[k2]) KILL[k2](s, W.fx[k2], ev);
      for (var c2 in W.cap) if (CAP[c2]) CAP[c2](s, W.cap[c2], "kill", ev);
    } else if (kind === "hurt") {
      if (!(ev.amount > 0)) return;
      for (var k3 in W.fx) if (HURT[k3]) HURT[k3](s, W.fx[k3], ev);
      for (var c3 in W.cap) if (CAP[c3]) CAP[c3](s, W.cap[c3], "hurt", ev);
    }
  }
  function onDodge(s) {
    if (!s || !s.player) return;
    var W = worn(s.player); if (!W.any) return;
    for (var k in W.fx) if (DODGE[k]) DODGE[k](s, W.fx[k]);
  }
  function tick(s) {
    if (!s || !s.player) return;
    var p = s.player, m = mem(p), W = worn(p);
    if (!W.any && !m.r436) return;
    var x = st(s), t = now(s);
    var dt = x.lastT == null ? 0 : Math.max(0, Math.min(0.5, t - x.lastT));
    x.lastT = t;
    var step = 0;
    if (x.lx != null) step = Math.hypot(p.x - x.lx, p.y - x.ly);
    if (step > 3) step = 0;
    x.step = step; x.lx = p.x; x.ly = p.y;
    x.wasMoving = x.moving;
    x.moving = !!p.moving || step > 0.01;
    if (!(p.hp > 0) || s.mode === "dead" || inTown(s)) { m.r436 = null; return; }
    if (!W.any) return;
    for (var k in W.fx) if (TICK[k]) TICK[k](s, W.fx[k], dt);
  }
  function fillTokens(o, n, s) {
    if (!n || !isR436(n.mech)) return;
    var ref = refHit(s), ml = maxLife(s), mm = maxMana(s);
    if (n.dmgPct != null && o.damage == null) o.damage = Math.round(ref * n.dmgPct / 100);
    if (n.healPct != null && o.healAmt == null) o.healAmt = Math.round(ml * n.healPct / 100);
    if (n.wardPct != null && o.wardAmt == null) o.wardAmt = Math.round(ml * n.wardPct / 100);
    if (n.maxPct != null && o.maxAmt == null) o.maxAmt = Math.round(ml * n.maxPct / 100);
    if (n.manaPct != null && o.manaAmt == null) o.manaAmt = Math.round(mm * n.manaPct / 100);
  }
  var installed = false;
  function install() {
    var R = RW(); if (!R || installed) return;
    installed = true;
    ["onEvent", "tick", "onDodge", "fillTokens"].forEach(function (k) {
      var orig = R[k];
      R[k] = function () {
        var r = typeof orig === "function" ? orig.apply(this, arguments) : undefined;
        try {
          if (k === "onEvent") onEvent(arguments[0], arguments[1], arguments[2]);
          else if (k === "tick") tick(arguments[0]);
          else if (k === "onDodge") { if (arguments[0] && arguments[0].player) onDodge(arguments[0]); }
          else if (k === "fillTokens") fillTokens(arguments[0], arguments[1], arguments[2]);
        } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
        return r;
      };
    });
  }
  install();
  if (root.document) {
    document.addEventListener("DOMContentLoaded", install);
    var tries = 0, iv = setInterval(function () { install(); if (installed || ++tries > 40) clearInterval(iv); }, 250);
  }
  root.ABR436 = { stats: stats, state: function () { var s = S(); return s && s.player ? st(s) : null; }, worn: function () { var s = S(); return s && s.player ? worn(s.player) : null; }, install: install };
})(typeof window !== "undefined" ? window : globalThis);
