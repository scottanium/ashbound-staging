/* r435 (Scott Dec 28 t2353u, Dec 24 restated): distinct unique effects for the remaining helm, body armor,
   offhand and weapon uniques that still shared an effect template (hurt, nth, bonus, stacks, kill, delay, hit_chill,
   chance_burst, guard, every_target, periodic), plus item-specific Mythical capstones and Awaken ladders for the
   helm, armor, offhand and weapon uniques whose capstones/Awakens were generic templates.
   Same approach as r427 (js/ab-r427-uniques.js): a separate module hooked onto ABRework, effects resolved live by uniqueId
   (legacy saves included), fixed printed numbers (dmgPct/wardPct/... are not in ABDistinct PCT_KEYS), no internal cooldowns,
   no attack-speed penalties, item damage never triggers item damage. Ashen versions keep and deepen their base item's mechanic.
   Visuals reuse the existing ring flash. SAVE_VERSION 9. */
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
  var SLOTS = { helm: 1, helmet: 1, armor: 1, chest: 1, body: 1, offhand: 1, weapon: 1 };

  function alive(t) { return !!(t && !t.dead && t.hp > 0 && !t.friendly && !t.npc); }
  function isBoss(t) { return !!(t && (t.rank === "boss" || t.boss)); }
  function isElite(t) { return !!(t && (t.rank === "elite" || t.rank === "champion" || t.elite || isBoss(t))); }
  function mons(s) { return ((s.world && s.world.monsters) || []).filter(alive); }
  function dist(a, b) { return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0)); }
  function inTown(s) { return !!(s.world && s.world.kind === "town" && s.world.id !== "test_grounds"); }
  function near(s, x, y, r, skip) { return mons(s).filter(function (q) { return q !== skip && Math.hypot(q.x - x, q.y - y) <= r + (q.radius || 0.3); }); }
  function nearest(s, x, y, r, skip) { var best = null, bd = 1e9; near(s, x, y, r, skip).forEach(function (q) { var d = Math.hypot(q.x - x, q.y - y); if (d < bd) { bd = d; best = q; } }); return best; }
  function lifeFrac(t) { return t && t.maxHp > 0 ? t.hp / t.maxHp : 1; }
  function heroFrac(s) { var p = s.player, ml = maxLife(s); return ml > 0 ? (p.hp || 0) / ml : 1; }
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
  function wardTotal(p) { var n = 0; (p.buffs || []).forEach(function (b) { if (b && b.remaining > 0) n += b.absorb || 0; }); return n; }
  function isSkill(ev) { return !!((ev && (ev.skill || ev.kind === "spell")) || (root.ABTree && ABTree.curSkill)); }
  function behind(p, t) {
    if (!t || t.facing == null) return false;
    var a = Math.atan2(p.y - t.y, p.x - t.x) - t.facing;
    while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI;
    return Math.abs(a) > Math.PI * 0.6;
  }
  function cfg() { var d = root.ASHBOUND_DATA; return (d && d.distinctEffects) || {}; }

  /* ---------- worn items ---------- */
  function slotOf(it) { return it && (it.slot || ""); }
  function worn(p) {
    var out = { fx: {}, cap: {}, aw: {}, any: false }, dx = DX(); if (!dx || !p) return out;
    var eq = p.equipment || {}, C = cfg();
    for (var k in eq) {
      var it = eq[k]; if (!it || !it.uniqueId || it.identified === false) continue;
      if (root.ABWear && ABWear.active && !ABWear.active(it)) continue;
      var id = it.uniqueId, d = dx.effDef(id);
      var ashen = id.indexOf("ashen_") === 0;
      if (d && typeof d.mech === "string" && d.mech.indexOf("r435_") === 0 && !out.fx[d.mech]) {
        out.fx[d.mech] = { id: id, n: d, ashen: ashen, myth: isMyth(it), item: it }; out.any = true;
      }
      if (isMyth(it)) {
        var c = dx.capDef ? dx.capDef(id) : (C.capstones || {})[id];
        if (c && typeof c.mech === "string" && c.mech.indexOf("r435_") === 0 && !out.cap[c.mech]) { out.cap[c.mech] = { id: id, n: c, ashen: ashen, item: it }; out.any = true; }
      }
      var a = (C.awaken || {})[id];
      if (a) {
        var st = 0; try { st = root.ABAwaken && ABAwaken.active ? ABAwaken.active(it) : (it.awaken && it.awaken.stage) || 0; } catch (e) { st = 0; }
        if (st >= 1 && (!root.ABAwaken || !ABAwaken.eligible || ABAwaken.eligible(it))) {
          [["s1", 1], ["s2", 2], ["s3", 3], ["s5", 5]].forEach(function (pr) {
            var sd = a[pr[0]]; if (!sd || st < pr[1]) return;
            if (pr[1] === 5 && it.awaken && it.awaken.soul && it.awaken.soul.id && !(it.awaken.soul.id === id && root.ABSoulSteal && ABSoulSteal.selfDevourOn && ABSoulSteal.selfDevourOn())) return;
            if (typeof sd.mech === "string" && sd.mech.indexOf("r435_") === 0) {
              if (!out.aw[sd.mech]) { out.aw[sd.mech] = { id: id, n: sd, ashen: ashen, item: it, stage: pr[1], stages: {} }; out.any = true; }
              out.aw[sd.mech].stages[pr[1]] = sd;
            }
          });
        }
      }
    }
    return out;
  }

  function st(s) {
    var p = s.player, m = mem(p);
    if (!m.r435 || m.r435.world !== s.world) {
      m.r435 = { world: s.world, lastT: null, lx: null, ly: null, still: 0, moved: 0, lastHit: null, lastTarget: null, lastSkill: null,
        marks: [], zones: [], echoes: [], shards: [], brands: {}, fruit: [], teeth: {}, glyphs: [], wind: 0, quiet: 0, bellows: 0, press: 0,
        pressNear: 0, ripen: 0, crown: 0, heat: 0, voice: 0, stored: 0, reflect: 0, answer: null, vigil: null, moth: 0, mothUntil: 0,
        oath: 0, pact: 0, pactT: 0, pactHit: {}, tide: 0, prayer: 0, door: null, coal: null, coalArmed: false, coalHits: 0, ember: 0,
        emberT: 0, brine: 0, brinePool: 0, vigilHits: 0, lastDodge: -99, lastSkillCast: null, skillSeq: 0, castSkills: {}, fight: false,
        fightT: -99, nave: true, naveT: -99, choir: 0, choirT: 0, shadow: null, drowned: {}, widow: 0, thread: 0, spire: 0, tolls: {},
        hymn: 0, hymnT: 0, aegis: 0, buckler: 0, codex: null, lens: 0, wake: 0, wakeT: 0, kept: 0, keptT: 0, sap: 0, dusk: 0, duskT: -99,
        spindle: 0, reed: 0, reedT: 0, pyre: [], bell: 0, bellT: 0, stylus: 0, peal: 0, crook: 0, tine: 0, maul: 0, promise: 0, promiseT: 0,
        apron: 0, saltkiln: 0, beetle: 0, silt: 0, siltT: 0, glass: 0, glassT: 0, sallow: {}, shade: {}, orchard: 0, kindler: 0, kindlerT: 0,
        lastKillT: -99, lastHurtT: -99, moving: false, wasMoving: false, moveStart: -99, stopT: 0, lastBasic: -99, lastSkillHit: -99 };
    }
    return m.r435;
  }
  function direct(s, ev) {
    var t = ev.target;
    return !!(t && t !== s.player && !t.friendly && ev.source === "player" && !ev.minion && ev.amount > 0 && !ev._dot && !PROC[ev.kind]);
  }
  function basis(s, ev) { return ev && ev.amount > 0 ? ev.amount : refHit(s); }
  function recent(s) { var x = st(s), t = now(s); return x.lastHit && t - x.lastHit.t <= 5 ? x.lastHit.amt : refHit(s); }

  /* ---------- event handlers: one function per distinct mechanic ---------- */
  var HIT = {}, KILL = {}, HURT = {}, TICK = {}, DODGE = {}, REDUCE = {}, OUT = {};

  function splash(s, c, x, y, r, el, amt, tag, skip) { near(s, x, y, r, skip).forEach(function (q) { dmg(s, q, el, amt, tag); }); }

  /* WEAPONS */
  /* Kiln Oath: cracks spread from the foe you hit to the next foe you hit (switching targets). */
  HIT.r435_crack_jump = function (s, w, ev) {
    var x = st(s), t = ev.target, n = w.n;
    if (x.crackFrom && x.crackFrom !== t && alive(x.crackFrom)) {
      dmg(s, x.crackFrom, "fire", basis(s, ev) * (n.dmgPct || 45) / 100, n.name);
      if (w.ashen) splash(s, w, x.crackFrom.x, x.crackFrom.y, n.radius || 2, "fire", basis(s, ev) * (n.splashPct || 25) / 100, n.name, x.crackFrom);
      flash(s, x.crackFrom.x, x.crackFrom.y, "#ffb347", 1.2); bump("crack"); hook(s, "crack", x.crackFrom, ev);
    }
    x.crackFrom = t;
  };
  /* Reed String: each hit plucks a cold note that rings on the foe 1 s later. */
  HIT.r435_plucked_note = function (s, w, ev) {
    var x = st(s), n = w.n;
    var awR = awOf(s, "r435_aw_reed"), sooner = awR && stageN(awR, 2) ? (stageN(awR, 2).delay || 0.3) : 0; x.echoes.push({ t: ev.target, at: now(s) + Math.max(0.2, (n.delay || 1) - sooner), amt: basis(s, ev) * (n.dmgPct || 30) / 100, kind: "reed", ashen: w.ashen, n: n, name: n.name });
    bump("reed:pluck");
  };
  /* Hush Staff: standing still gathers quiet; moving releases it as lightning around you. */
  HIT.r435_held_quiet = function (s, w, ev) {
    var x = st(s), n = w.n;
    if (!s.player.moving) { x.quiet = Math.min(n.max || 5, x.quiet + 1); bump("quiet:gain"); }
  };
  TICK.r435_held_quiet = function (s, w, dt) {
    var x = st(s), n = w.n, p = s.player;
    if (p.moving && x.quiet > 0) {
      var amt = recent(s) * (n.dmgPct || 25) / 100 * x.quiet;
      splash(s, w, p.x, p.y, n.radius || 3, "lightning", amt, n.name);
      if (w.ashen) mana(s, maxMana(s) * (n.manaPct || 3) / 100 * x.quiet / (n.max || 5));
      flash(s, p.x, p.y, "#b9a6ff", n.radius || 3); bump("quiet:release"); hook(s, "quiet", x.quiet);
      x.quiet = 0;
    }
  };
  /* Orchard Knife: kills drop fruit; walking over it restores life. */
  KILL.r435_fallen_fruit = function (s, w, ev) {
    var x = st(s), t = ev.target, n = w.n; if (!t) return;
    x.fruit.push({ x: t.x, y: t.y, end: now(s) + (n.dur || 8) });
    while (x.fruit.length > (n.max || 6)) x.fruit.shift();
    bump("fruit:drop");
  };
  TICK.r435_fallen_fruit = function (s, w) {
    var x = st(s), n = w.n, p = s.player, t = now(s);
    x.fruit = x.fruit.filter(function (f) {
      if (!(f.end > t)) return false;
      if (Math.hypot(f.x - p.x, f.y - p.y) <= (n.pick || 1)) {
        heal(s, maxLife(s) * (n.healPct || 3) / 100);
        if (w.ashen) buff(s, "r435-fruit", n.name, n.buffSec || 3, { frw: n.move || 12 });
        bump("fruit:eat"); hook(s, "fruit", f); return false;
      }
      return true;
    });
  };
  /* Branded Saber: brands pass to the nearest foe when the branded foe dies, and burst if it was already branded. */
  HIT.r435_passing_brand = function (s, w, ev) { var x = st(s); x.brands[ev.target.uid] = (x.brands[ev.target.uid] || 0) + 1; };
  KILL.r435_passing_brand = function (s, w, ev) {
    var x = st(s), t = ev.target, n = w.n; if (!t || !x.brands[t.uid]) return;
    delete x.brands[t.uid];
    var q = nearest(s, t.x, t.y, n.radius || 4, t); if (!q) return;
    if (x.brands[q.uid]) {
      dmg(s, q, "fire", recent(s) * (n.dmgPct || 60) / 100, n.name);
      if (w.ashen) splash(s, w, q.x, q.y, 2, "fire", recent(s) * (n.splashPct || 30) / 100, n.name, q);
      flash(s, q.x, q.y, "#ff7a3a", 1.6); bump("brand:burst");
    } else { x.brands[q.uid] = 1; bump("brand:pass"); }
  };
  /* Pale Note: hits send a note out; it returns to strike the foe again only if you moved away meanwhile. */
  HIT.r435_returning_note = function (s, w, ev) {
    var x = st(s), n = w.n, p = s.player;
    x.echoes.push({ t: ev.target, at: now(s) + (n.delay || 1.2), amt: basis(s, ev) * (n.dmgPct || 35) / 100, kind: "pale", px: p.x, py: p.y, born: now(s), ashen: w.ashen, n: n, name: n.name });
  };
  /* Kilntooth: critical hits lodge a tooth; it bites when that foe strikes you. */
  HIT.r435_lodged_tooth = function (s, w, ev) { if (ev.crit) { st(s).teeth[ev.target.uid] = { t: ev.target, amt: basis(s, ev) * (w.n.dmgPct || 50) / 100 }; bump("tooth:lodge"); } };
  /* Rime Spindle: hits wind the spindle; dodging unwinds it as cold around you. */
  HIT.r435_wound_spindle = function (s, w, ev) { var x = st(s), aw = awOf(s, "r435_aw_spindle"), extra = aw && stageN(aw, 1) ? 1 : 0; x.wind = Math.min((w.n.max || 6) + extra, x.wind + 1 + extra); };
  DODGE.r435_wound_spindle = function (s, w) {
    var x = st(s), n = w.n, p = s.player; if (!(x.wind > 0)) return;
    var amt = recent(s) * (n.dmgPct || 20) / 100 * x.wind;
    near(s, p.x, p.y, n.radius || 3, null).forEach(function (q) { dmg(s, q, "cold", amt, n.name); chill(q, n.chill || 2); });
    if (w.ashen) ward(s, "r435-spindle", n.name, maxLife(s) * (n.wardPct || 4) / 100, 3);
    flash(s, p.x, p.y, "#9fe8ff", n.radius || 3); bump("spindle:unwind"); hook(s, "spindle", x.wind); x.wind = 0;
  };
  /* Storm Stylus: hits write a glyph where the foe stands; hitting a different foe discharges every glyph. */
  HIT.r435_written_glyph = function (s, w, ev) {
    var x = st(s), n = w.n, t = ev.target;
    if (x.glyphTarget && x.glyphTarget !== t && x.glyphs.length) {
      x.glyphs.forEach(function (g) { near(s, g.x, g.y, n.radius || 1.6, null).forEach(function (q) { dmg(s, q, "lightning", g.amt, n.name); }); flash(s, g.x, g.y, "#8fd3ff", n.radius || 1.6); });
      if (w.ashen) mana(s, maxMana(s) * (n.manaPct || 2) / 100 * x.glyphs.length);
      bump("glyph:discharge"); x.glyphs = [];
    }
    x.glyphTarget = t;
    x.glyphs.push({ x: t.x, y: t.y, amt: basis(s, ev) * (n.dmgPct || 30) / 100 });
    while (x.glyphs.length > (n.max || 4)) x.glyphs.shift();
  };
  /* Peal Baton: switching to a different skill rings the gallery. */
  HIT.r435_changing_peal = function (s, w, ev) {
    var x = st(s), n = w.n; if (!isSkill(ev)) return;
    var sk = ev.skill || (root.ABTree && ABTree.curSkill) || "skill";
    if (x.pealSkill && x.pealSkill !== sk) {
      var p = s.player;
      splash(s, w, p.x, p.y, n.radius || 3.5, "lightning", basis(s, ev) * (n.dmgPct || 40) / 100, n.name);
      if (w.ashen) mana(s, maxMana(s) * (n.manaPct || 3) / 100);
      flash(s, p.x, p.y, "#ffe08a", n.radius || 3.5); bump("peal"); hook(s, "peal", ev.target, basis(s, ev));
    }
    x.pealSkill = sk;
  };
  /* Ashglass Spire: skill hits store a spark; a basic attack releases all stored sparks. */
  HIT.r435_stored_spark = function (s, w, ev) {
    var x = st(s), n = w.n;
    if (isSkill(ev)) { x.sparks = Math.min(n.max || 5, (x.sparks || 0) + 1); x.sparkAmt = basis(s, ev); bump("spark:store"); }
    else if (x.sparks > 0) {
      var amt = (x.sparkAmt || basis(s, ev)) * (n.dmgPct || 30) / 100 * x.sparks;
      dmg(s, ev.target, "lightning", amt, n.name);
      if (w.ashen) splash(s, w, ev.target.x, ev.target.y, n.radius || 2.2, "lightning", amt * (n.splashPct || 50) / 100, n.name, ev.target);
      flash(s, ev.target.x, ev.target.y, "#c8b6ff", 1.4); bump("spark:release"); x.sparks = 0;
    }
  };
  /* Ember Tine: after a hit, your movement scatters cinders behind you. */
  HIT.r435_cinder_trail = function (s, w) { st(s).trailUntil = now(s) + (w.n.dur || 2); st(s).trailAmt = null; };
  TICK.r435_cinder_trail = function (s, w, dt) {
    var x = st(s), n = w.n, p = s.player, t = now(s);
    if (!(x.trailUntil > t) || !p.moving) return;
    x.trailDist = (x.trailDist || 0) + (x.step || 0);
    if (x.trailDist >= (n.step || 1)) {
      x.trailDist = 0;
      x.zones.push({ x: p.x, y: p.y, r: n.radius || 1.2, end: t + 1.5, el: "fire", amt: recent(s) * (n.dmgPct || 20) / 100, name: n.name, hit: [], kind: "trail" });
      bump("trail");
    }
  };
  /* Marsh Thorn: hits plant a thorn; when the foe walks off it, the thorn tears for poison damage. */
  HIT.r435_thorn_snare = function (s, w, ev) {
    var x = st(s), n = w.n, t = ev.target;
    x.zones.push({ x: t.x, y: t.y, r: n.radius || 0.9, end: now(s) + (n.dur || 4), el: "poison", amt: basis(s, ev) * (n.dmgPct || 35) / 100, name: n.name, owner: t, inside: true, kind: "thorn", ashen: w.ashen });
    while (x.zones.filter(function (z) { return z.kind === "thorn"; }).length > (n.max || 6)) { var i = x.zones.findIndex(function (z) { return z.kind === "thorn"; }); x.zones.splice(i, 1); }
  };
  /* Brine Crook: hits raise the tide; every third hit washes cold over foes farther from you than the target. */
  HIT.r435_rising_tide = function (s, w, ev) {
    var x = st(s), n = w.n, p = s.player, t = ev.target;
    x.tide = (x.tide || 0) + 1;
    chill(t, n.chill || 1.5);
    if (x.tide >= (n.every || 3)) {
      x.tide = 0;
      var d0 = dist(p, t);
      mons(s).forEach(function (q) { if (q !== t && dist(p, q) > d0 && dist(t, q) <= (n.radius || 4)) { dmg(s, q, "cold", basis(s, ev) * (n.dmgPct || 40) / 100, n.name); chill(q, n.chill || 1.5); } });
      dmg(s, t, "cold", basis(s, ev) * (n.dmgPct || 40) / 100, n.name);
      flash(s, t.x, t.y, "#7fd8ff", n.radius || 4); bump("tide");
    }
  };
  /* Bellows Maul: hits while standing still fill the bellows; the first hit after you move releases the blast. */
  HIT.r435_bellows_blast = function (s, w, ev) {
    var x = st(s), n = w.n, p = s.player;
    if (!p.moving) { x.bellows = Math.min(n.max || 4, x.bellows + 1); bump("bellows:fill"); return; }
    if (x.bellows > 0) {
      var amt = basis(s, ev) * (n.dmgPct || 25) / 100 * x.bellows;
      dmg(s, ev.target, "fire", amt, n.name);
      splash(s, w, ev.target.x, ev.target.y, n.radius || 2, "fire", amt * (n.splashPct || 50) / 100, n.name, ev.target);
      flash(s, ev.target.x, ev.target.y, "#ff9a3c", n.radius || 2); bump("bellows"); x.bellows = 0;
    }
  };
  /* Dusk Knife: hits from behind slip into dusk; the foe bleeds cold when it next turns to strike. */
  HIT.r435_dusk_slip = function (s, w, ev) {
    var n = w.n;
    if (true) { ev.target._r435Dusk = { amt: basis(s, ev) * (n.dmgPct || 45) / 100, name: n.name, ashen: w.ashen }; bump("dusk:slip"); }
  };
  /* Short Promise: basic attacks build a promise; a skill hit keeps it, healing you. */
  HIT.r435_kept_promise = function (s, w, ev) {
    var x = st(s), n = w.n;
    if (!isSkill(ev)) { x.promise = Math.min(n.max || 4, x.promise + 1); return; }
    if (x.promise > 0) { heal(s, maxLife(s) * (n.healPct || 1.5) / 100 * x.promise); if (w.ashen) ward(s, "r435-promise", n.name, maxLife(s) * (n.wardPct || 1.5) / 100 * x.promise, 4); bump("promise"); x.promise = 0; }
  };
  /* Kept Bell: the bell rings when you stop moving, striking foes around you with lightning. */
  TICK.r435_stopped_bell = function (s, w) {
    var x = st(s), n = w.n, p = s.player;
    if (x.wasMoving && !p.moving && x.movedBefore > 0.5) {
      splash(s, w, p.x, p.y, n.radius || 3, "lightning", recent(s) * (n.dmgPct || 45) / 100, n.name);
      if (w.ashen) mana(s, maxMana(s) * (n.manaPct || 3) / 100);
      flash(s, p.x, p.y, "#ffe9a8", n.radius || 3); bump("bell");
    }
  };
  /* Glass Oath: cold builds on a foe with each hit; a critical hit shatters all of it. */
  HIT.r435_oath_shatter = function (s, w, ev) {
    var n = w.n, t = ev.target;
    t._r435Oath = Math.min(n.max || 5, (t._r435Oath || 0) + 1);
    chill(t, n.chill || 1.5);
    if (ev.crit && t._r435Oath > 0) {
      var amt = basis(s, ev) * (n.dmgPct || 18) / 100 * t._r435Oath;
      dmg(s, t, "cold", amt, n.name);
      if (w.ashen) splash(s, w, t.x, t.y, n.radius || 2, "cold", amt * (n.splashPct || 50) / 100, n.name, t);
      flash(s, t.x, t.y, "#bff4ff", 1.4); bump("oath"); t._r435Oath = 0;
    }
  };
  /* Briar Tooth: poison sap builds on the foe; dodging draws the sap out as direct poison damage. */
  HIT.r435_drawn_sap = function (s, w, ev) { var t = ev.target; t._r435Sap = Math.min(w.n.max || 5, (t._r435Sap || 0) + 1); };
  DODGE.r435_drawn_sap = function (s, w) {
    var n = w.n, any = false;
    mons(s).forEach(function (q) { if (q._r435Sap > 0) { directPoison(s, q, recent(s) * (n.dmgPct || 15) / 100 * q._r435Sap, n.name); if (w.ashen) splash(s, w, q.x, q.y, 1.8, "poison", recent(s) * (n.dmgPct || 15) / 100 * q._r435Sap * 0.5, n.name, q); q._r435Sap = 0; any = true; } });
    if (any) { bump("sap"); hook(s, "sap"); }
  };
  /* Spire Vow: foes you hit are vowed; when a vowed foe falls below the threshold it is judged. */
  HIT.r435_spire_judgment = function (s, w, ev) {
    var n = w.n, t = ev.target;
    if (alive(t) && lifeFrac(t) < (n.below || 30) / 100 && !t._r435Vow) {
      t._r435Vow = true;
      dmg(s, t, "lightning", basis(s, ev) * (n.dmgPct || 70) / 100, n.name);
      if (w.ashen) splash(s, w, t.x, t.y, n.radius || 2.2, "lightning", basis(s, ev) * (n.splashPct || 35) / 100, n.name, t);
      flash(s, t.x, t.y, "#d7c8ff", 1.5); bump("vow");
    }
  };
  /* Heart Nail: kills drive a nail into the ground; the nail bursts in cold when you walk over it. */
  KILL.r435_driven_nail = function (s, w, ev) { var t = ev.target; if (!t) return; st(s).nails = st(s).nails || []; var awN = awOf(s, "r435_aw_nail"), extraDur = awN && stageN(awN, 3) ? (stageN(awN, 3).dur || 2) : 0; st(s).nails.push({ x: t.x, y: t.y, end: now(s) + (w.n.dur || 8) + extraDur }); bump("nail:drive"); };
  TICK.r435_driven_nail = function (s, w) {
    var x = st(s), n = w.n, p = s.player, t = now(s); if (!x.nails) return;
    x.nails = x.nails.filter(function (f) {
      if (!(f.end > t)) return false;
      if (Math.hypot(f.x - p.x, f.y - p.y) <= (n.pick || 1.1)) {
        near(s, f.x, f.y, n.radius || 2.4, null).forEach(function (q) { dmg(s, q, "cold", recent(s) * (n.dmgPct || 55) / 100, n.name); chill(q, n.chill || 2); });
        flash(s, f.x, f.y, "#a8ecff", n.radius || 2.4); bump("nail:burst"); hook(s, "nail", f.x, f.y); return false;
      }
      return true;
    });
  };
  /* Hearthbrand: the brand heats while you keep hitting; it flares when you dodge. */
  HIT.r435_brand_heat = function (s, w) { var x = st(s); x.brandHeat = Math.min(w.n.max || 6, (x.brandHeat || 0) + 1); };
  DODGE.r435_brand_heat = function (s, w) {
    var x = st(s), n = w.n, p = s.player; if (!(x.brandHeat > 0)) return;
    splash(s, w, p.x, p.y, n.radius || 2.6, "fire", recent(s) * (n.dmgPct || 15) / 100 * x.brandHeat, n.name);
    flash(s, p.x, p.y, "#ff8a3a", n.radius || 2.6); bump("hearth"); x.brandHeat = 0;
  };
  /* Coalcaller Staff: hits drop coals; your next skill ignites them. */
  HIT.r435_called_coals = function (s, w, ev) {
    var x = st(s), n = w.n, t = ev.target;
    x.coals = x.coals || [];
    if (isSkill(ev) && x.coals.length) {
      x.coals.forEach(function (c) { near(s, c.x, c.y, n.radius || 1.8, null).forEach(function (q) { dmg(s, q, "fire", c.amt, n.name); }); flash(s, c.x, c.y, "#ff7a3a", n.radius || 1.8); });
      bump("coal:ignite"); hook(s, "coal", x.coals.length, ev.target); x.coals = [];
    } else if (!isSkill(ev)) {
      x.coals.push({ x: t.x, y: t.y, amt: basis(s, ev) * (n.dmgPct || 30) / 100 });
      while (x.coals.length > (n.max || 4)) x.coals.shift();
    }
  };
  /* Chorus Twig: hits on a foe your servants are fighting ring a chord. */
  HIT.r435_chorus_chord = function (s, w, ev) {
    var n = w.n, t = ev.target, fr = (s.world && s.world.friends) || [];
    var sv = fr.filter(function (f) { return f && !f.dead && f.minionId && dist(f, t) <= (n.radius || 3); }).length;
    if (sv > 0) { dmg(s, t, "lightning", basis(s, ev) * (n.dmgPct || 20) / 100 * Math.min(sv, n.max || 3), n.name); bump("chord"); }
  };
  /* Pyre-Reed: kills raise a pyre that burns foes walking through it. */
  KILL.r435_pyre_ground = function (s, w, ev) {
    var t = ev.target, n = w.n; if (!t) return;
    st(s).zones.push({ x: t.x, y: t.y, r: n.radius || 1.8, end: now(s) + (n.dur || 4), el: "fire", amt: recent(s) * (n.dmgPct || 20) / 100, name: n.name, hit: [], kind: "pyre", tickEvery: 0.5 });
    bump("pyre");
  };

  /* HELMS */
  /* Glass Cap: when struck, a salt ring forms around you and slows and cuts foes that cross it. */
  HURT.r435_salt_ring = function (s, w, ev) {
    var n = w.n, p = s.player;
    st(s).zones.push({ x: p.x, y: p.y, r: n.radius || 2.4, end: now(s) + (n.dur || 3), el: "cold", amt: recent(s) * (n.dmgPct || 30) / 100, name: n.name, hit: [], kind: "ring", ring: true, chill: n.chill || 2 });
    flash(s, p.x, p.y, "#e8fbff", n.radius || 2.4); bump("saltring");
  };
  /* Sallow's Crown: the first foe you strike in a fight is crowned; killing it crowns the next foe you hit. */
  HIT.r435_sallow_crown = function (s, w, ev) {
    var x = st(s), n = w.n, t = ev.target;
    if (!x.crownUid || !alive(x.crownFoe)) { x.crownUid = t.uid; x.crownFoe = t; bump("crown:set"); }
    if (x.crownUid === t.uid) { dmg(s, t, w.ashen ? "poison" : "poison", basis(s, ev) * (n.dmgPct || 25) / 100, n.name); bump("crown:hit"); }
  };
  KILL.r435_sallow_crown = function (s, w, ev) { var x = st(s); if (ev.target && x.crownUid === ev.target.uid) { x.crownUid = null; x.crownFoe = null; if (w.ashen) heal(s, maxLife(s) * (w.n.healPct || 2) / 100); bump("crown:kill"); hook(s, "sallow"); } };
  /* Shadechord: dodging leaves your shadow behind; it strikes the nearest foe with cold. */
  DODGE.r435_left_shadow = function (s, w) {
    var n = w.n, p = s.player, ox = st(s).dodgeX == null ? p.x : st(s).dodgeX, oy = st(s).dodgeY == null ? p.y : st(s).dodgeY;
    var q = nearest(s, ox, oy, n.radius || 3.5, null);
    if (q) { dmg(s, q, "cold", recent(s) * (n.dmgPct || 50) / 100, n.name); if (w.ashen) chill(q, n.chill || 2); flash(s, ox, oy, "#8fa8ff", 1.2); bump("shadow"); }
  };
  /* Drowned Visor: foes that strike you from afar are marked; the mark bursts when they come close. */
  HURT.r435_drowned_mark = function (s, w, ev) {
    var n = w.n, a = attacker(ev); if (!a || !alive(a)) return;
    if (dist(s.player, a) >= (n.tiles || 3.5)) { a._r435Drowned = { until: now(s) + (n.dur || 6), amt: recent(s) * (n.dmgPct || 60) / 100, name: n.name }; bump("drowned:mark"); }
  };
  TICK.r435_drowned_mark = function (s, w) {
    var n = w.n, p = s.player, t = now(s);
    mons(s).forEach(function (q) { var d = q._r435Drowned; if (d && d.until > t && dist(p, q) <= (n.close || 2)) { q._r435Drowned = null; dmg(s, q, "cold", d.amt, d.name); chill(q, n.chill || 2); if (w.ashen) heal(s, maxLife(s) * (n.healPct || 2) / 100); flash(s, q.x, q.y, "#6fd0ff", 1.2); bump("drowned:burst"); } });
  };
  /* Orchard Crown: kills ripen the crown; at full ripeness your next hit harvests. */
  KILL.r435_ripening_crown = function (s, w) { var x = st(s); x.ripen = Math.min(w.n.max || 3, x.ripen + 1); };
  HIT.r435_ripening_crown = function (s, w, ev) {
    var x = st(s), n = w.n;
    if (x.ripen >= (n.max || 3)) { splash(s, w, ev.target.x, ev.target.y, n.radius || 2.5, "poison", basis(s, ev) * (n.dmgPct || 60) / 100, n.name); flash(s, ev.target.x, ev.target.y, "#c8e07a", n.radius || 2.5); x.ripen = 0; bump("harvest"); }
  };
  /* Kiln-Echo Crown: every skill you cast echoes the previous skill's element as a burst. */
  HIT.r435_kiln_echo = function (s, w, ev) {
    var x = st(s), n = w.n; if (!isSkill(ev)) return;
    var sk = ev.skill || "skill";
    if (x.echoSkill && x.echoSkill !== sk && x.echoCast !== ev.rwAction) {
      splash(s, w, ev.target.x, ev.target.y, n.radius || 2.2, "lightning", basis(s, ev) * (n.dmgPct || 35) / 100, n.name);
      flash(s, ev.target.x, ev.target.y, "#ffd27a", n.radius || 2.2); bump("kilnecho");
    }
    if (x.echoCast !== ev.rwAction) { x.echoSkill = sk; x.echoCast = ev.rwAction; }
  };
  /* Last Vigil: damage taken is kept as a vigil; your next kill turns it into a ward. */
  HURT.r435_kept_vigil = function (s, w, ev) { var x = st(s), n = w.n; x.vigil = Math.min(maxLife(s) * (n.maxPct || 20) / 100, (x.vigil || 0) + (ev.amount || 0) * (n.keepPct || 30) / 100); };
  KILL.r435_kept_vigil = function (s, w) { var x = st(s), n = w.n; if (x.vigil > 0) { ward(s, "r435-vigil", n.name, x.vigil, n.dur || 4); if (w.ashen) near(s, s.player.x, s.player.y, 3, null).forEach(function (q) { chill(q, 2); }); bump("vigil"); hook(s, "vigil", x.vigil); x.vigil = 0; } };
  /* Moth Lamp: kills gather moths; when you are struck the moths scatter and burst in lightning. */
  KILL.r435_gathered_moths = function (s, w) { var x = st(s); x.moth = Math.min(w.n.max || 4, x.moth + 1); };
  HURT.r435_gathered_moths = function (s, w) {
    var x = st(s), n = w.n, p = s.player; if (!(x.moth > 0)) return;
    splash(s, w, p.x, p.y, n.radius || 3, "lightning", recent(s) * (n.dmgPct || 25) / 100 * x.moth, n.name);
    if (w.ashen) mana(s, maxMana(s) * (n.manaPct || 2) / 100 * x.moth);
    flash(s, p.x, p.y, "#fff1a8", n.radius || 3); bump("moths"); hook(s, "moth", x.moth, p); x.moth = 0;
  };
  /* Kindler's Hood: each new skill you cast kindles Focus. */
  HIT.r435_kindled_skill = function (s, w, ev) {
    var x = st(s), n = w.n; if (!isSkill(ev)) return;
    var sk = ev.skill || "skill";
    if (x.kindlerCast === ev.rwAction) return;
    x.kindlerCast = ev.rwAction;
    if (!x.kindled || !x.kindled[sk] || now(s) > x.kindled[sk]) { x.kindled = x.kindled || {}; x.kindled[sk] = now(s) + (n.window || 6); mana(s, maxMana(s) * (n.manaPct || 4) / 100); bump("kindle"); hook(s, "kindle", ev.target, ev); }
  };

  /* ARMOR */
  /* Last Watch Plate: the plate remembers the last blow you took; dodging returns it to the attacker. */
  HURT.r435_remembered_blow = function (s, w, ev) { var x = st(s); x.blow = { amt: ev.amount || 0, a: attacker(ev) }; };
  DODGE.r435_remembered_blow = function (s, w) {
    var x = st(s), n = w.n; if (!x.blow || !(x.blow.amt > 0)) return;
    var a = x.blow.a && alive(x.blow.a) ? x.blow.a : nearest(s, s.player.x, s.player.y, 4, null);
    if (a) { dmg(s, a, "cold", x.blow.amt * (n.dmgPct || 60) / 100, n.name); if (w.ashen) splash(s, w, a.x, a.y, n.radius || 2.2, "cold", x.blow.amt * (n.splashPct || 30) / 100, n.name, a); flash(s, a.x, a.y, "#bfefff", 1.3); bump("lastwatch"); hook(s, "watch", a, x.blow.amt); }
    x.blow = null;
  };
  /* Beetle Mail: standing still closes the shell (less damage taken); moving opens it. */
  REDUCE.r435_closed_shell = function (s, w, ev) {
    var n = w.n, p = s.player;
    if (!p.moving) { p.hp = Math.min(maxLife(s), (p.hp || 0) + (ev.amount || 0) * (n.reducePct || 15) / 100 * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)); bump("shell"); }
  };
  /* Silt Shroud: moving stirs silt; while silt hangs, your hits deal extra cold damage. */
  TICK.r435_stirred_silt = function (s, w, dt) { var x = st(s); if (s.player.moving) x.siltT = now(s) + (w.n.dur || 2); };
  HIT.r435_stirred_silt = function (s, w, ev) { var x = st(s), n = w.n; if (x.siltT > now(s)) { dmg(s, ev.target, "cold", basis(s, ev) * (n.dmgPct || 22) / 100, n.name); if (w.ashen) chill(ev.target, 1); bump("silt"); } };
  /* Second Thread: kills thread a second voice; your next skill hit is joined by it. */
  KILL.r435_second_voice = function (s, w) {
    var x = st(s), p = s.player, n = w.n;
    x.voice = Math.min(n.max || 3, x.voice + 1);
    if (n.cdCut > 0) { var c = p.cooldowns || {}; for (var k in c) if (c[k] > 0) c[k] = Math.max(0, c[k] - n.cdCut); bump("voice:refund"); }
  };
  HIT.r435_second_voice = function (s, w, ev) {
    var x = st(s), n = w.n;
    if (x.voice > 0 && isSkill(ev)) { dmg(s, ev.target, "lightning", basis(s, ev) * (n.dmgPct || 30) / 100 * x.voice, n.name); if (w.ashen) mana(s, maxMana(s) * (n.manaPct || 2) / 100 * x.voice); bump("voice"); x.voice = 0; }
  };
  /* Saltkiln Bulwark: damage taken fills a brine cistern; a dodge pours it out as a ward. */
  HURT.r435_brine_cistern = function (s, w, ev) { var x = st(s), n = w.n; x.brinePool = Math.min(maxLife(s) * (n.maxPct || 18) / 100, x.brinePool + (ev.amount || 0) * (n.keepPct || 25) / 100); };
  DODGE.r435_brine_cistern = function (s, w) { var x = st(s), n = w.n; if (x.brinePool > 0) { ward(s, "r435-brine", n.name, x.brinePool, n.dur || 4); if (w.ashen) near(s, s.player.x, s.player.y, 2.5, null).forEach(function (q) { chill(q, 2); }); bump("cistern"); x.brinePool = 0; } };
  /* Press Mail: the press tightens while foes surround you; breaking out of the crowd releases it. */
  TICK.r435_press_release = function (s, w) {
    var x = st(s), n = w.n, p = s.player, c = near(s, p.x, p.y, n.foeRadius || 3, null).length;
    if (c >= (n.needFoes || 3)) x.press = Math.min(n.max || 5, x.press + 1 / 20);
    else if (x.pressNear >= (n.needFoes || 3) && x.press >= 1) {
      splash(s, w, p.x, p.y, n.radius || 3, "phys", recent(s) * (n.dmgPct || 15) / 100 * Math.floor(x.press), n.name);
      flash(s, p.x, p.y, "#d8c8a0", n.radius || 3); bump("press"); x.press = 0;
    }
    x.pressNear = c;
  };
  /* Kiln Apron: when struck, the apron catches the blow's heat and throws it back at the attacker. */
  HURT.r435_apron_throw = function (s, w, ev) {
    var n = w.n, a = attacker(ev); if (!a || !alive(a)) return;
    dmg(s, a, "fire", (ev.amount || 0) * (n.dmgPct || 50) / 100, n.name);
    ward(s, "r435-apron", n.name, maxLife(s) * (n.wardPct || 3) / 100, n.dur || 3);
    bump("apron");
  };
  /* Spire Widow: hits spin a thread; when you are struck the web snaps on foes around you. */
  HIT.r435_spun_web = function (s, w) { var x = st(s), aw = awOf(s, "r435_aw_widow"), extra = aw && stageN(aw, 3) ? 1 : 0; x.widow = Math.min((w.n.max || 5) + extra, x.widow + 1); };
  HURT.r435_spun_web = function (s, w) {
    var x = st(s), n = w.n, p = s.player; if (!(x.widow > 0)) return;
    splash(s, w, p.x, p.y, n.radius || 2.6, "phys", recent(s) * (n.dmgPct || 14) / 100 * x.widow, n.name);
    flash(s, p.x, p.y, "#e0d8ff", n.radius || 2.6); bump("web"); hook(s, "web", x.widow, p); x.widow = 0;
  };

  /* OFFHANDS */
  /* Kiln Door: when struck, the door swings shut on the attacker, pinning it with heavy damage. */
  HURT.r435_slammed_door = function (s, w, ev) {
    var n = w.n, a = attacker(ev); if (!a || !alive(a)) return;
    dmg(s, a, "phys", recent(s) * (n.dmgPct || 70) / 100, n.name);
    if (!isBoss(a)) a.slowT = Math.max(a.slowT || 0, n.root || 1);
    if (w.ashen) ward(s, "r435-door", n.name, maxLife(s) * (n.wardPct || 4) / 100, 3);
    bump("door"); hook(s, "door", a);
  };
  /* Emberglass Buckler: hits store a reflection; when struck, the reflection is thrown at the attacker. */
  HIT.r435_stored_reflection = function (s, w, ev) { var x = st(s); x.reflect = Math.min(recent(s) * (w.n.maxPct || 120) / 100, x.reflect + basis(s, ev) * (w.n.storePct || 12) / 100); };
  HURT.r435_stored_reflection = function (s, w, ev) {
    var x = st(s), n = w.n, a = attacker(ev); if (!(x.reflect > 0) || !a || !alive(a)) return;
    dmg(s, a, "lightning", x.reflect, n.name); flash(s, a.x, a.y, "#bfe6ff", 1.2); bump("reflect"); hook(s, "reflect", x.reflect, a); x.reflect = 0;
  };
  /* Chorus Aegis: when struck, the aegis marks the attacker; your next hit on another foe answers on the marked one. */
  HURT.r435_answered_mark = function (s, w, ev) { var a = attacker(ev); if (a && alive(a)) { st(s).answer = a; bump("aegis:mark"); } };
  HIT.r435_answered_mark = function (s, w, ev) {
    var x = st(s), n = w.n;
    if (x.answer && alive(x.answer) && x.answer !== ev.target) { dmg(s, x.answer, "cold", basis(s, ev) * (n.dmgPct || 45) / 100, n.name); chill(x.answer, n.chill || 1.5); bump("aegis:answer"); hook(s, "chorus", x.answer); x.answer = null; }
  };
  /* Cantor's Codex: alternating between two skills reads the next verse (cold). */
  HIT.r435_alternating_verse = function (s, w, ev) {
    var x = st(s), n = w.n; if (!isSkill(ev)) return;
    var sk = ev.skill || "skill";
    if (x.codexCast === ev.rwAction) return;
    if (x.codexPrev && x.codexPrev !== sk && x.codexPrev2 === sk) {
      dmg(s, ev.target, "cold", basis(s, ev) * (n.dmgPct || 45) / 100, n.name);
      if (w.ashen) ward(s, "r435-codex", n.name, maxLife(s) * (n.wardPct || 3) / 100, 3);
      bump("verse");
    }
    x.codexPrev2 = x.codexPrev; x.codexPrev = sk; x.codexCast = ev.rwAction;
  };
  /* Tollkeeper Board: each foe pays a toll the first time it comes within reach. */
  TICK.r435_paid_toll = function (s, w) {
    var x = st(s), n = w.n, p = s.player;
    near(s, p.x, p.y, n.radius || 1.8, null).forEach(function (q) {
      if (q._r435Toll) return; q._r435Toll = true;
      dmg(s, q, "cold", recent(s) * (n.dmgPct || 40) / 100, n.name); chill(q, n.chill || 1.5);
      ward(s, "r435-toll", n.name, maxLife(s) * (n.wardPct || 1.5) / 100, 3, maxLife(s) * (n.maxPct || 12) / 100);
      bump("toll");
    });
  };
  /* Hymn Board: while you have a ward, every hit sings a cold hymn on the target. */
  HIT.r435_warded_hymn = function (s, w, ev) { var n = w.n; if (wardTotal(s.player) > 0) { dmg(s, ev.target, "cold", basis(s, ev) * (n.dmgPct || 25) / 100, n.name); bump("hymn"); } };
  /* Wicker Prayer: hits weave prayer into a ward that grows with each hit. */
  HIT.r435_woven_prayer = function (s, w, ev) { var n = w.n; ward(s, "r435-prayer", n.name, maxLife(s) * (n.wardPct || 0.8) / 100, n.dur || 4, maxLife(s) * (n.maxPct || 15) / 100); bump("prayer"); };
  /* Brine Board: when struck, brine pools at your feet and chills and cuts foes standing in it. */
  HURT.r435_brine_pool = function (s, w, ev) {
    var n = w.n, p = s.player;
    st(s).zones.push({ x: p.x, y: p.y, r: n.radius || 2.2, end: now(s) + (n.dur || 3), el: "cold", amt: recent(s) * (n.dmgPct || 18) / 100, name: n.name, hit: [], kind: "brine", chill: n.chill || 1.5, tickEvery: 0.5 });
    bump("brinepool");
  };

  HURT.r435_lodged_tooth = function (s, w, ev) {
    var x = st(s), a = attacker(ev), n = w.n; if (!a) return;
    var th = x.teeth[a.uid]; if (!th) return;
    delete x.teeth[a.uid];
    dmg(s, a, "fire", th.amt, n.name);
    if (w.ashen) splash(s, w, a.x, a.y, n.radius || 2, "fire", th.amt * (n.splashPct || 50) / 100, n.name, a);
    flash(s, a.x, a.y, "#ff9a3c", 1.3); bump("tooth:bite");
  };
  HURT.r435_dusk_slip = function (s, w, ev) {
    var a = attacker(ev); if (!a || !a._r435Dusk) return;
    var dk = a._r435Dusk; a._r435Dusk = null;
    dmg(s, a, "cold", dk.amt, dk.name); bump("dusk:cut");
  };

  /* Ashen Cinder Folio: skill hits turn a page; hitting with a different skill scatters the pages. */
  HIT.r435_folio_pages = function (s, w, ev) {
    var x = st(s), n = w.n; if (!isSkill(ev)) return;
    var sk = ev.skill || "skill";
    if (x.folioSkill && x.folioSkill !== sk) { var awF = awOf(s, "r435_aw_folio"), fRad = (n.radius || 2.4) + (awF && stageN(awF, 3) ? (stageN(awF, 3).radius || 0.6) : 0); splash(s, w, ev.target.x, ev.target.y, fRad, "fire", basis(s, ev) * (n.dmgPct || 40) / 100, n.name); flash(s, ev.target.x, ev.target.y, "#ff9a3c", n.radius || 2.4); bump("folio"); hook(s, "folio", ev.target, basis(s, ev)); }
    x.folioSkill = sk;
  };
  /* Ashen Flock Crown: kills gather the flock; dodging sends it at the nearest foe. */
  KILL.r435_flock_crown = function (s, w) { var x = st(s); x.flock = Math.min(w.n.max || 4, (x.flock || 0) + 1); };
  DODGE.r435_flock_crown = function (s, w) {
    var x = st(s), n = w.n, p = s.player; if (!(x.flock > 0)) return;
    var q = nearest(s, p.x, p.y, n.radius || 5, null);
    if (q) { dmg(s, q, "lightning", recent(s) * (n.dmgPct || 25) / 100 * x.flock, n.name); flash(s, q.x, q.y, "#ffe08a", 1.3); bump("flock"); }
    x.flock = 0;
  };
  /* Ashen Bellglass Circlet: a skill cast while Focus is high rings lightning and spends a little Focus. */
  HIT.r435_bellglass_word = function (s, w, ev) {
    var n = w.n, p = s.player, mm = maxMana(s); if (!isSkill(ev)) return;
    if (mm > 0 && (p.mana || 0) / mm > (n.above || 70) / 100) {
      splash(s, w, ev.target.x, ev.target.y, n.radius || 2.6, "lightning", basis(s, ev) * (n.dmgPct || 35) / 100, n.name);
      p.mana = Math.max(0, (p.mana || 0) - mm * (n.manaPct || 2) / 100);
      flash(s, ev.target.x, ev.target.y, "#bfe6ff", n.radius || 2.6); bump("bellglass");
    }
  };
  /* Ashen Kiln Conductor: hits keep the beat; dodging cuts it off as lightning. */
  HIT.r435_conductor_beat = function (s, w) { var x = st(s); x.beat = Math.min(w.n.max || 5, (x.beat || 0) + 1); };
  DODGE.r435_conductor_beat = function (s, w) {
    var x = st(s), n = w.n, p = s.player; if (!(x.beat > 0)) return;
    splash(s, w, p.x, p.y, n.radius || 2.8, "lightning", recent(s) * (n.dmgPct || 18) / 100 * x.beat, n.name);
    flash(s, p.x, p.y, "#ffd27a", n.radius || 2.8); bump("beat"); hook(s, "beat", x.beat); x.beat = 0;
  };
  /* Ashen Cinder Notch: a notched foe burns when it drops below the threshold. */
  HIT.r435_notched_cinder = function (s, w, ev) {
    var n = w.n, t = ev.target; t._r435Notch = true;
    if (alive(t) && lifeFrac(t) < (n.below || 35) / 100 && !t._r435NotchBurn) { t._r435NotchBurn = true; dmg(s, t, "fire", basis(s, ev) * (n.dmgPct || 55) / 100, n.name); bump("notch"); }
  };
  /* Ashen Slag Needle: killing a slagged foe draws the slag out as life. */
  HIT.r435_slag_needle = function (s, w, ev) { ev.target._r435Slag = true; };
  KILL.r435_slag_needle = function (s, w, ev) { if (ev.target && ev.target._r435Slag) { heal(s, maxLife(s) * (w.n.healPct || 3) / 100); bump("slag"); hook(s, "slag", ev.target); } };
  /* Ashen Kiln Crozier: kills leave ash; the next skill hit stirs it. */
  KILL.r435_crozier_ash = function (s, w) { var x = st(s); x.ash = (x.ash || 0) + 1; };
  HIT.r435_crozier_ash = function (s, w, ev) {
    var x = st(s), n = w.n; if (!(x.ash > 0)) return;
    var awC = awOf(s, "r435_aw_crozier"), cRad = (n.radius || 2.4) + (awC && stageN(awC, 3) ? (stageN(awC, 3).radius || 0.6) : 0); splash(s, w, ev.target.x, ev.target.y, cRad, "fire", basis(s, ev) * (n.dmgPct || 45) / 100, n.name);
    flash(s, ev.target.x, ev.target.y, "#ff9a3c", n.radius || 2.4); bump("ash"); hook(s, "crozier", ev.target, basis(s, ev)); x.ash = 0;
  };
  /* Ashen Ember Edge: skill hits heat the edge; a basic attack spends the heat as life. */
  HIT.r435_ember_edge = function (s, w, ev) {
    var x = st(s), n = w.n;
    if (isSkill(ev)) { x.edge = Math.min(n.max || 4, (x.edge || 0) + 1); return; }
    if (x.edge > 0) { heal(s, maxLife(s) * (n.healPct || 1.2) / 100 * x.edge); bump("edge"); x.edge = 0; }
  };

  function attacker(ev) {
    var a = ev && (ev.sourceRef || ev.attacker || (ev.source && typeof ev.source === "object" ? ev.source : null) || ev.from);
    return a && a !== S().player ? a : null;
  }

  /* ---------- shared delayed echoes / zones ---------- */
  function echoesTick(s) {
    var x = st(s), t = now(s), p = s.player;
    x.echoes = x.echoes.filter(function (e) {
      if (e.at > t) return true;
      if (!alive(e.t)) return false;
      if (e.kind === "reed") {
        dmg(s, e.t, "cold", e.amt, e.name); chill(e.t, e.n.chill || 1.5);
        if (e.ashen) splash(s, null, e.t.x, e.t.y, e.n.radius || 2, "cold", e.amt * (e.n.splashPct || 50) / 100, e.name, e.t);
        bump("reed:ring"); hook(s, "reed", e.t, e.amt);
      } else if (e.kind === "pealcap") {
        dmg(s, e.t, "lightning", e.amt, e.name); bump("cap:peal:echo");
      } else if (e.kind === "pale") {
        if (Math.hypot(p.x - e.px, p.y - e.py) >= (e.n.tiles || 1.5) || x.lastDodge >= e.born) {
          dmg(s, e.t, "lightning", e.amt, e.name);
          if (e.ashen) mana(s, maxMana(s) * (e.n.manaPct || 2) / 100);
          bump("pale:return"); hook(s, "pale", e.t);
        }
      }
      return false;
    });
  }
  function zonesTick(s, dt) {
    var x = st(s), t = now(s);
    x.zones = x.zones.filter(function (z) {
      if (!(z.end > t) && z.kind !== "thorn") return false;
      if (z.kind === "thorn") {
        var o = z.owner;
        if (o && alive(o) && (Math.hypot(o.x - z.x, o.y - z.y) > z.r + 0.3 || !(z.end > t))) {
          directPoison(s, o, z.amt, z.name);
          if (z.ashen) splash(s, null, z.x, z.y, 1.8, "poison", z.amt * 0.5, z.name, o);
          bump("thorn:tear"); return false;
        }
        if (!(z.end > t)) { bump("thorn:wither"); return false; }
        return true;
      }
      var due = !z.tickEvery || !z.next || t >= z.next;
      if (z.tickEvery && due) z.next = t + z.tickEvery;
      mons(s).forEach(function (q) {
        var d = Math.hypot(q.x - z.x, q.y - z.y);
        if (z.ring) { if (Math.abs(d - z.r) > 0.6) return; } else if (d > z.r + (q.radius || 0.3)) return;
        if (z.tickEvery) { if (!due) return; }
        else if (z.hit.indexOf(q) >= 0) return;
        z.hit.push(q);
        dmg(s, q, z.el, z.amt, z.name); if (z.chill) chill(q, z.chill);
        if (z.ring) hook(s, "ring", q);
      });
      return true;
    });
  }

  /* Once-per-attack flat cooldown refund carried over from the replaced effect (r432 values). */
  function refundOnce(s, w, ev) {
    var p = s.player, a = ev.rwAction || null, key = w.id;
    if (a) { var seen = a._r435Cdr || (a._r435Cdr = {}); if (seen[key]) return; seen[key] = 1; }
    else { var t = now(s); if (w.item._r435CdrT === t) return; w.item._r435CdrT = t; }
    var c = p.cooldowns || {}; for (var k in c) if (c[k] > 0) c[k] = Math.max(0, c[k] - w.n.cdCut);
    bump("refund:attack");
  }

  /* ---------- dispatch ---------- */
  function onEvent(kind, ev, s) {
    if (!s || !s.player || !ev) return;
    var p = s.player, W = worn(p); if (!W.any) return;
    var x = st(s), t = now(s);
    if (kind === "hit") {
      if (!direct(s, ev)) return;
      x.lastHit = { amt: ev.amount, t: t };
      for (var k in W.fx) {
        if (HIT[k]) HIT[k](s, W.fx[k], ev);
        if (W.fx[k].n.cdCut > 0 && W.fx[k].n.cdrOnce) refundOnce(s, W.fx[k], ev);
      }
      for (var c in W.cap) if (CAP[c]) CAP[c](s, W.cap[c], "hit", ev);
      for (var a in W.aw) if (AW[a]) AW[a](s, W.aw[a], "hit", ev);
      x.lastTarget = ev.target;
    } else if (kind === "kill") {
      if (!ev.target || ev.target === p || ev.target.friendly) return;
      for (var k2 in W.fx) if (KILL[k2]) KILL[k2](s, W.fx[k2], ev);
      for (var c2 in W.cap) if (CAP[c2]) CAP[c2](s, W.cap[c2], "kill", ev);
      for (var a2 in W.aw) if (AW[a2]) AW[a2](s, W.aw[a2], "kill", ev);
    } else if (kind === "hurt") {
      if (!(ev.amount > 0)) return;
      x.lastHurtT = t;
      for (var k3 in W.fx) if (HURT[k3]) HURT[k3](s, W.fx[k3], ev);
      for (var c3 in W.cap) if (CAP[c3]) CAP[c3](s, W.cap[c3], "hurt", ev);
      for (var a3 in W.aw) if (AW[a3]) AW[a3](s, W.aw[a3], "hurt", ev);
    }
  }
  function onHurtReduce(ev) {
    var s = ev && ev.state; if (!s || !s.player || !(ev.amount > 0)) return;
    var W = worn(s.player); if (!W.any) return;
    for (var k in W.fx) if (REDUCE[k]) REDUCE[k](s, W.fx[k], ev);
    for (var c in W.cap) if (CAPREDUCE[c]) CAPREDUCE[c](s, W.cap[c], ev);
    for (var a in W.aw) if (AWREDUCE[a]) AWREDUCE[a](s, W.aw[a], ev);
  }
  function onDodge(s) {
    if (!s || !s.player) return;
    var W = worn(s.player); if (!W.any) return;
    var x = st(s); x.lastDodge = now(s);
    for (var k in W.fx) if (DODGE[k]) DODGE[k](s, W.fx[k]);
    for (var c in W.cap) if (CAPDODGE[c]) CAPDODGE[c](s, W.cap[c]);
    for (var a in W.aw) if (AWDODGE[a]) AWDODGE[a](s, W.aw[a]);
  }
  function tick(s) {
    if (!s || !s.player) return;
    var p = s.player, m = mem(p), W = worn(p);
    if (!W.any && !m.r435) return;
    var x = st(s), t = now(s);
    var dt = x.lastT == null ? 0 : Math.max(0, Math.min(0.5, t - x.lastT));
    x.lastT = t;
    var step = 0;
    if (x.lx != null) step = Math.hypot(p.x - x.lx, p.y - x.ly);
    if (step > 3) step = 0;
    x.step = step; x.lx = p.x; x.ly = p.y;
    var moving = !!p.moving || step > 0.01;
    x.wasMoving = x.moving; if (x.moving) x.movedBefore = (x.movedBefore || 0) + (x.prevStep || 0); if (!x.moving) x.movedBefore = 0;
    if (moving && !x.moving) x.movedBefore = 0;
    x.prevStep = step;
    if (moving) x.movedBefore = (x.movedBefore || 0) + step;
    x.moving = moving;
    if (!(p.hp > 0) || s.mode === "dead" || inTown(s)) { m.r435 = null; return; }
    if (!W.any) { x.zones = []; x.echoes = []; return; }
    echoesTick(s);
    zonesTick(s, dt);
    for (var k in W.fx) if (TICK[k]) TICK[k](s, W.fx[k], dt);
    for (var c in W.cap) if (CAPTICK[c]) CAPTICK[c](s, W.cap[c], dt);
    for (var a in W.aw) if (AWTICK[a]) AWTICK[a](s, W.aw[a], dt);
    if (!moving) x.movedBefore = 0;
  }

  var CAP = {}, CAPDODGE = {}, CAPTICK = {}, AW = {}, AWDODGE = {}, AWTICK = {}, AWREDUCE = {};

  /* ---------- r435 capstones and awakens ---------- */
  var CAPREDUCE = {};
  function capOf(s, mech) { var W = worn(s.player); return W.cap[mech] || null; }
  function awOf(s, mech) { var W = worn(s.player); return W.aw[mech] || null; }
  function stageN(w, stg) { return w && w.stages ? w.stages[stg] : null; }
  function hook(s, name, a, b, c) {
    if (!s || !s.player) return;
    var W = worn(s.player), k, fn;
    for (k in W.cap) { fn = CAPHOOK[k]; if (fn) fn(s, W.cap[k], name, a, b, c); }
    for (k in W.aw) { fn = AWHOOK[k]; if (fn) fn(s, W.aw[k], name, a, b, c); }
  }
  var CAPHOOK = {}, AWHOOK = {};
  function lessFor(s, pct, dur) { var x = st(s); x.lessPct = pct; x.lessUntil = now(s) + dur; }

  /* Capstones */
  CAP.r435_cap_silt = function (s, w, kind) {
    if (kind !== "hurt") return;
    var x = st(s), n = w.n, p = s.player;
    if (!(x.siltT > now(s))) return;
    splash(s, w, p.x, p.y, n.radius || 2.6, "cold", recent(s) * (n.dmgPct || 40) / 100, n.name);
    if (w.ashen) near(s, p.x, p.y, n.radius || 2.6, null).forEach(function (q) { chill(q, n.chill || 1.5); });
    flash(s, p.x, p.y, "#9fe8ff", n.radius || 2.6); bump("cap:silt");
  };
  CAP.r435_cap_codex = function (s, w, kind, ev) {
    if (kind !== "hurt") return;
    var x = st(s), n = w.n, a = attacker(ev);
    if (!x.codexPrev || !x.codexPrev2 || x.codexPrev === x.codexPrev2) return;
    if (!a || !alive(a)) a = nearest(s, s.player.x, s.player.y, 4, null);
    if (!a) return;
    dmg(s, a, "cold", recent(s) * (n.dmgPct || 50) / 100, n.name);
    if (w.ashen) mana(s, maxMana(s) * (n.manaPct || 3) / 100);
    bump("cap:codex");
  };
  CAPHOOK.r435_cap_emberglass = function (s, w, name, amt, a) {
    if (name !== "reflect" || !(amt > 0)) return;
    var n = w.n;
    near(s, a.x, a.y, n.radius || 2.4, a).forEach(function (q) { dmg(s, q, "lightning", amt * (n.dmgPct || 40) / 100, n.name); });
    if (w.ashen) ward(s, "r435-cap-glass", n.name, maxLife(s) * (n.wardPct || 4) / 100, 3);
    bump("cap:emberglass");
  };
  CAPHOOK.r435_cap_vigil = function (s, w, name, kept) {
    if (name !== "vigil" || !(kept > 0)) return;
    var n = w.n, p = s.player;
    splash(s, w, p.x, p.y, n.radius || 2.5, "cold", kept * (n.dmgPct || 30) / 100, n.name);
    bump("cap:vigil");
  };
  CAPHOOK.r435_cap_widow = function (s, w, name) {
    if (name !== "web") return;
    var n = w.n, x = st(s);
    x.clingUntil = now(s) + (n.dur || 4); x.clingPct = (n.dmgPct || 12) + (w.ashen ? 4 : 0);
    bump("cap:widow");
  };
  CAP.r435_cap_widow = function (s, w, kind, ev) {
    if (kind !== "hit") return;
    var x = st(s);
    if (x.clingUntil > now(s)) { dmg(s, ev.target, "phys", basis(s, ev) * (x.clingPct || 12) / 100, w.n.name); bump("cap:widow:hit"); }
  };
  CAPHOOK.r435_cap_moth = function (s, w, name) {
    if (name !== "moth") return;
    var x = st(s), n = w.n;
    x.mothLitUntil = now(s) + (n.dur || 4); x.mothLitPct = (n.dmgPct || 18) + (w.ashen ? 4 : 0);
    bump("cap:moth");
  };
  CAP.r435_cap_moth = function (s, w, kind, ev) {
    if (kind !== "hit") return;
    var x = st(s);
    if (x.mothLitUntil > now(s)) { dmg(s, ev.target, "lightning", basis(s, ev) * (x.mothLitPct || 18) / 100, w.n.name); bump("cap:moth:hit"); }
  };
  CAPHOOK.r435_cap_watch = function (s, w, name) {
    if (name !== "watch") return;
    var n = w.n;
    lessFor(s, n.reducePct || 12, n.dur || 3);
    if (w.ashen) ward(s, "r435-cap-watch", n.name, maxLife(s) * (n.wardPct || 4) / 100, n.dur || 3);
    bump("cap:watch");
  };
  CAPREDUCE.r435_cap_watch = function (s, w, ev) {
    var x = st(s);
    if (x.lessUntil > now(s)) { s.player.hp = Math.min(maxLife(s), (s.player.hp || 0) + (ev.amount || 0) * (x.lessPct || 12) / 100 * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)); bump("cap:watch:less"); }
  };
  CAP.r435_cap_wicker = function (s, w, kind) {
    if (kind !== "hurt") return;
    var n = w.n, p = s.player, full = false;
    (p.buffs || []).forEach(function (b) { if (b && b.id === "r435-prayer" && b.remaining > 0 && b.absorb > 0) full = true; });
    if (!full) return;
    splash(s, w, p.x, p.y, n.radius || 2.8, "phys", recent(s) * (n.dmgPct || 40) / 100, n.name);
    if (w.ashen) heal(s, maxLife(s) * (n.healPct || 2) / 100);
    bump("cap:wicker");
  };
  CAPHOOK.r435_cap_door = function (s, w, name) {
    if (name !== "door") return;
    var n = w.n;
    lessFor(s, n.reducePct || 10, n.dur || 3);
    bump("cap:door");
  };
  CAPREDUCE.r435_cap_door = function (s, w, ev) {
    var x = st(s);
    if (x.lessUntil > now(s) && x.doorLess !== false) { s.player.hp = Math.min(maxLife(s), (s.player.hp || 0) + (ev.amount || 0) * (x.lessPct || 10) / 100 * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)); bump("cap:door:less"); }
  };
  CAP.r435_cap_beetle = function (s, w, kind, ev) {
    if (kind !== "hurt" || s.player.moving) return;
    var n = w.n, a = attacker(ev);
    if (!a || !alive(a)) return;
    dmg(s, a, "phys", (ev.amount || 0) * (n.dmgPct || 45) / 100, n.name);
    if (w.ashen) ward(s, "r435-cap-beetle", n.name, maxLife(s) * (n.wardPct || 4) / 100, 3);
    bump("cap:beetle");
  };
  CAPHOOK.r435_cap_kindler = function (s, w, name, t, ev) {
    if (name !== "kindle" || !t) return;
    var n = w.n;
    splash(s, w, t.x, t.y, n.radius || 2.2, "lightning", basis(s, ev) * (n.dmgPct || 22) / 100, n.name);
    bump("cap:kindler");
  };
  CAP.r435_cap_unbroken = function (s, w, kind) {
    if (kind !== "hurt") return;
    mana(s, maxMana(s) * (w.n.manaPct || 5) / 100); bump("cap:unbroken");
  };
  CAP.r435_cap_cup = function (s, w, kind) {
    if (kind !== "hurt") return;
    var n = w.n, p = s.player, mm = maxMana(s);
    if (!(mm > 0) || (p.mana || 0) / mm < (n.above || 60) / 100) return;
    splash(s, w, p.x, p.y, n.radius || 2.5, "lightning", recent(s) * (n.dmgPct || 35) / 100, n.name);
    bump("cap:cup");
  };
  CAPHOOK.r435_cap_conductor = function (s, w, name, beats) {
    if (name !== "beat" || !(beats > 0)) return;
    ward(s, "r435-cap-conductor", w.n.name, maxLife(s) * (w.n.wardPct || 2) / 100 * beats, w.n.dur || 3);
    bump("cap:conductor");
  };
  CAPHOOK.r435_cap_slag = function (s, w, name, t) {
    if (name !== "slag" || !t) return;
    var n = w.n;
    splash(s, w, t.x, t.y, n.radius || 2.2, "poison", recent(s) * (n.dmgPct || 30) / 100, n.name, t);
    bump("cap:slag");
  };
  CAPHOOK.r435_cap_briar = function (s, w, name) {
    if (name !== "sap") return;
    var n = w.n;
    mons(s).forEach(function (q) { if (dist(q, s.player) <= (n.radius || 4)) chill(q, n.chill || 2); });
    bump("cap:briar");
  };
  CAPHOOK.r435_cap_sallow = function (s, w, name) {
    if (name !== "sallow") return;
    var x = st(s); x.sallowDue = true; x.sallowPct = (w.n.dmgPct || 50) + (w.ashen ? 10 : 0);
    bump("cap:sallow");
  };
  CAP.r435_cap_sallow = function (s, w, kind, ev) {
    if (kind !== "hit") return;
    var x = st(s);
    if (x.sallowDue) { dmg(s, ev.target, "poison", basis(s, ev) * (x.sallowPct || 50) / 100, w.n.name); x.sallowDue = false; bump("cap:sallow:hit"); }
  };
  CAPHOOK.r435_cap_oath = function (s, w, name, prev, ev) {
    if (name !== "crack" || !prev) return;
    var n = w.n;
    splash(s, w, prev.x, prev.y, n.radius || 2, "fire", basis(s, ev) * (n.dmgPct || 25) / 100, n.name, prev);
    bump("cap:oath");
  };
  CAP.r435_cap_brine = function (s, w, kind, ev) {
    if (kind !== "kill" || !ev.target) return;
    var n = w.n, t = ev.target, inside = false;
    st(s).zones.forEach(function (z) { if (z.kind === "brine" && Math.hypot(t.x - z.x, t.y - z.y) <= z.r + 0.4) inside = true; });
    if (!inside) return;
    ward(s, "r435-cap-brine", n.name, maxLife(s) * (n.wardPct || 7) / 100, n.dur || 4);
    bump("cap:brine");
  };
  CAP.r435_cap_opening = function (s, w, kind, ev) {
    if (kind !== "hit" || !ev.target || ev.target._r435Open) return;
    ev.target._r435Open = true;
    dmg(s, ev.target, "lightning", basis(s, ev) * (w.n.dmgPct || 40) / 100, w.n.name);
    bump("cap:opening");
  };
  CAPHOOK.r435_cap_hush = function (s, w, name) {
    if (name !== "quiet") return;
    var x = st(s); x.hushLeft = w.n.hits || 2; x.hushPct = (w.n.dmgPct || 22) + (w.ashen ? 6 : 0);
    bump("cap:hush");
  };
  CAP.r435_cap_hush = function (s, w, kind, ev) {
    if (kind !== "hit") return;
    var x = st(s);
    if (x.hushLeft > 0) { dmg(s, ev.target, "lightning", basis(s, ev) * (x.hushPct || 22) / 100, w.n.name); x.hushLeft--; bump("cap:hush:hit"); }
  };
  CAPHOOK.r435_cap_pale = function (s, w, name) {
    if (name !== "pale") return;
    mana(s, maxMana(s) * (w.n.manaPct || 3) / 100); bump("cap:pale");
  };
  CAPHOOK.r435_cap_peal = function (s, w, name, t, amt) {
    if (name !== "peal" || !t) return;
    var n = w.n;
    st(s).echoes.push({ t: t, at: now(s) + (n.delay || 0.8), amt: amt * (n.dmgPct || 28) / 100, kind: "pealcap", name: n.name, n: n });
    bump("cap:peal");
  };
  CAPHOOK.r435_cap_nail = function (s, w, name, x0, y0) {
    if (name !== "nail") return;
    near(s, x0, y0, w.n.radius || 2.4, null).forEach(function (q) { chill(q, w.n.chill || 2); });
    bump("cap:nail");
  };
  CAPHOOK.r435_cap_glass = function (s, w, name, q) {
    if (name !== "ring" || !q) return;
    q._r435Crust = (w.n.dmgPct || 28) + (w.ashen ? 6 : 0);
    bump("cap:glass");
  };
  CAP.r435_cap_glass = function (s, w, kind, ev) {
    if (kind !== "hit" || !ev.target || !(ev.target._r435Crust > 0)) return;
    dmg(s, ev.target, "cold", basis(s, ev) * ev.target._r435Crust / 100, w.n.name);
    ev.target._r435Crust = 0; bump("cap:glass:hit");
  };
  CAPHOOK.r435_cap_chorus = function (s, w, name) {
    if (name !== "chorus") return;
    ward(s, "r435-cap-chorus", w.n.name, maxLife(s) * (w.n.wardPct || 5) / 100, w.n.dur || 3);
    bump("cap:chorus");
  };
  CAPHOOK.r435_cap_coal = function (s, w, name, count) {
    if (name !== "coal" || !(count > 0)) return;
    mana(s, maxMana(s) * (w.n.manaPct || 3) / 100 * count);
    bump("cap:coal");
  };
  CAP.r435_cap_choir = function (s, w, kind, ev) {
    if (kind !== "hit" || !isSkill(ev)) return;
    var n = w.n, t = ev.target, left = n.chains || 2;
    near(s, t.x, t.y, n.radius || 3, t).slice(0, left).forEach(function (q) { dmg(s, q, "lightning", basis(s, ev) * (n.dmgPct || 16) / 100, n.name); });
    bump("cap:choir");
  };
  CAP.r435_cap_hands = function (s, w, kind, ev) {
    if (kind !== "hit") return;
    dmg(s, ev.target, "phys", basis(s, ev) * (w.n.dmgPct || 14) / 100, w.n.name);
    bump("cap:hands");
  };

  /* Awaken ladders: each stage extends the item's own mechanic. */
  AWHOOK.r435_aw_widow = function (s, w, name, count) {
    if (name !== "web" || !(count > 0)) return;
    var s1 = stageN(w, 1), s2 = stageN(w, 2), s3 = stageN(w, 3), s5 = stageN(w, 5), p = s.player;
    if (s1) heal(s, maxLife(s) * (s1.healPct || 1) / 100 * count);
    if (s2) near(s, p.x, p.y, 2.6, null).forEach(function (q) { chill(q, s2.chill || 1.5); });
    if (s5) ward(s, "r435-aw-widow", s5.name || w.n.name, maxLife(s) * (s5.wardPct || 6) / 100, s5.dur || 3);
    if (s1 || s2 || s5) bump("aw:widow");
  };
  AWHOOK.r435_aw_watch = function (s, w, name, a, amt) {
    if (name !== "watch") return;
    var s1 = stageN(w, 1), s2 = stageN(w, 2), s3 = stageN(w, 3), s5 = stageN(w, 5);
    if (s1 && a) chill(a, s1.chill || 1);
    if (s2 && a && alive(a)) dmg(s, a, "cold", (amt || 0) * (s2.dmgPct || 15) / 100, s2.name);
    if (s3) ward(s, "r435-aw-watch", s3.name, maxLife(s) * (s3.wardPct || 5) / 100, s3.dur || 3);
    if (s5 && a) splash(s, w, a.x, a.y, s5.radius || 2.2, "cold", (amt || 0) * (s5.dmgPct || 40) / 100, s5.name, a);
    bump("aw:watch");
  };
  AWHOOK.r435_aw_door = function (s, w, name, a) {
    if (name !== "door") return;
    var s1 = stageN(w, 1), s2 = stageN(w, 2), s3 = stageN(w, 3), s5 = stageN(w, 5);
    if (s1 && a) splash(s, w, a.x, a.y, s1.radius || 1.8, "phys", recent(s) * (s1.dmgPct || 30) / 100, s1.name, a);
    if (s2 && a && !isBoss(a)) a.slowT = Math.max(a.slowT || 0, (a.slowT || 0) + (s2.chill || 0.5));
    if (s3) ward(s, "r435-aw-door", s3.name, maxLife(s) * (s3.wardPct || 4) / 100, 3);
    if (s5 && a && alive(a)) dmg(s, a, "phys", recent(s) * (s5.dmgPct || 25) / 100, s5.name);
    bump("aw:door");
  };
  AWHOOK.r435_aw_spindle = function (s, w, name) {
    if (name !== "spindle") return;
    var s2 = stageN(w, 2), s3 = stageN(w, 3), s5 = stageN(w, 5), p = s.player;
    if (s2) near(s, p.x, p.y, 3, null).forEach(function (q) { chill(q, s2.chill || 1); });
    if (s3) ward(s, "r435-aw-spindle", s3.name, maxLife(s) * (s3.wardPct || 4) / 100, 3);
    if (s5) mana(s, maxMana(s) * (s5.manaPct || 4) / 100);
    bump("aw:spindle");
  };
  AWHOOK.r435_aw_reed = function (s, w, name, t, amt) {
    if (name !== "reed" || !t) return;
    var s1 = stageN(w, 1), s3 = stageN(w, 3), s5 = stageN(w, 5);
    if (s1) { var q = nearest(s, t.x, t.y, s1.radius || 2.5, t); if (q) dmg(s, q, "cold", (amt || 0) * (s1.dmgPct || 40) / 100, s1.name); }
    if (s3) mana(s, maxMana(s) * (s3.manaPct || 2) / 100);
    if (s5) { dmg(s, t, "cold", (amt || 0) * (s5.dmgPct || 20) / 100, s5.name); chill(t, s5.chill || 1); }
    bump("aw:reed");
  };
  AWHOOK.r435_aw_nail = function (s, w, name, x0, y0) {
    if (name !== "nail") return;
    var s1 = stageN(w, 1), s2 = stageN(w, 2), s5 = stageN(w, 5);
    if (s1) mana(s, maxMana(s) * (s1.manaPct || 2) / 100);
    if (s2) near(s, x0, y0, 2.4, null).forEach(function (q) { chill(q, s2.chill || 1.5); });
    if (s5) near(s, x0, y0, 2.4, null).forEach(function (q) { dmg(s, q, "cold", recent(s) * (s5.dmgPct || 25) / 100, s5.name); });
    bump("aw:nail");
  };
  AWHOOK.r435_aw_crozier = function (s, w, name, t, amt) {
    if (name !== "crozier" || !t) return;
    var s1 = stageN(w, 1), s2 = stageN(w, 2), s5 = stageN(w, 5);
    if (s1) mana(s, maxMana(s) * (s1.manaPct || 2) / 100);
    if (s2) near(s, t.x, t.y, 2.4, null).forEach(function (q) { chill(q, s2.chill || 1.5); });
    if (s5) splash(s, w, t.x, t.y, 2.4, "fire", (amt || recent(s)) * (s5.dmgPct || 20) / 100, s5.name);
    bump("aw:crozier");
  };
  AWHOOK.r435_aw_orchard = function (s, w, name) {
    if (name !== "fruit") return;
    var s1 = stageN(w, 1), s2 = stageN(w, 2), s3 = stageN(w, 3), s5 = stageN(w, 5), p = s.player;
    if (s1) mana(s, maxMana(s) * (s1.manaPct || 2) / 100);
    if (s2) ward(s, "r435-aw-orchard", s2.name, maxLife(s) * (s2.wardPct || 3) / 100, 3);
    if (s3) buff(s, "r435-aw-orchard-spd", s3.name, s3.buffSec || 3, { frw: s3.move || 10 });
    if (s5) splash(s, w, p.x, p.y, s5.radius || 2.2, "poison", recent(s) * (s5.dmgPct || 35) / 100, s5.name);
    bump("aw:orchard");
  };
  AWHOOK.r435_aw_folio = function (s, w, name, t, amt) {
    if (name !== "folio" || !t) return;
    var s1 = stageN(w, 1), s3 = stageN(w, 3), s5 = stageN(w, 5);
    if (s1) mana(s, maxMana(s) * (s1.manaPct || 2) / 100);
    if (s5) splash(s, w, t.x, t.y, 2.4, "fire", (amt || recent(s)) * (s5.dmgPct || 20) / 100, s5.name);
    bump("aw:folio");
  };
  AW.r435_aw_folio = function (s, w, kind, ev) {
    if (kind !== "kill") return;
    var s2 = stageN(w, 2); if (!s2) return;
    heal(s, maxLife(s) * (s2.healPct || 1.5) / 100); bump("aw:folio:kill");
  };



  /* ---------- tooltips ---------- */
  function fillTokens(o, n, s) {
    if (!n || typeof n.mech !== "string" || n.mech.indexOf("r435") !== 0) return;
    var ref = refHit(s), ml = maxLife(s), mm = maxMana(s);
    if (n.dmgPct != null && o.damage == null) o.damage = Math.round(ref * n.dmgPct / 100);
    if (n.splashPct != null && n.dmgPct != null) o.splashAmt = Math.round(ref * n.dmgPct / 100 * n.splashPct / 100);
    if (n.storePct != null) o.storeAmt = Math.round(ref * n.storePct / 100);
    if (n.maxHitPct != null) o.maxDamage = Math.round(ref * n.maxHitPct / 100);
    if (n.healPct != null && o.healAmt == null) o.healAmt = Math.round(ml * n.healPct / 100);
    if (n.wardPct != null && o.wardAmt == null) o.wardAmt = Math.round(ml * n.wardPct / 100);
    if (n.maxPct != null && o.maxAmt == null) o.maxAmt = Math.round(ml * n.maxPct / 100);
    if (n.manaPct != null && o.manaAmt == null) o.manaAmt = Math.round(mm * n.manaPct / 100);
    if (n.keepPct != null && o.keepAmt == null) o.keepAmt = n.keepPct;
  }

  var installed = false;
  function install() {
    var R = RW(); if (!R || installed) return;
    installed = true;
    ["onEvent", "tick", "onDodge", "onHurtReduce", "fillTokens"].forEach(function (k) {
      var orig = R[k];
      R[k] = function () {
        var r = typeof orig === "function" ? orig.apply(this, arguments) : undefined;
        try {
          if (k === "onEvent") onEvent(arguments[0], arguments[1], arguments[2]);
          else if (k === "tick") tick(arguments[0]);
          else if (k === "onDodge") { if (arguments[0] && arguments[0].player) onDodge(arguments[0]); }
          else if (k === "onHurtReduce") onHurtReduce(arguments[0]);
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
  root.ABR435 = { stats: stats, state: function () { var s = S(); return s && s.player ? st(s) : null; }, worn: function () { var s = S(); return s && s.player ? worn(s.player) : null; }, install: install,
    tables: { HIT: HIT, KILL: KILL, HURT: HURT, TICK: TICK, DODGE: DODGE, REDUCE: REDUCE, CAP: CAP, AW: AW } };
})(typeof window !== "undefined" ? window : globalThis);
