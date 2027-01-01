// v82s: Briar Stalker tree kit. Runs the Stalker's new tree skills (data/skilltrees-stalker.json); the tree math and UI
// are in js/ab-skilltree.js. Only active while a Stalker uses trees. The game keeps only the strongest poison on a foe;
// Thousandfold Venom keeps a list of doses per foe and writes their sum back. No secrets here.
(function (root) {
  "use strict";
  const T = root.ABTree; if (!T || !T.kit) return;
  const X = T.tools, CLS = "briar_stalker";
  let prevTraps = [];
  const H = () => X.hooks();
  const P = (id) => (X.skillDef(id) || { params: {} }).params;
  const ALL = ["phys", "fire", "cold", "light", "poison"];
  const mulAll = (a, k) => { for (const el of ALL) if (a[el]) a[el] *= k; };

  // Place a trap at (x, y) through the game's own trap code (so trap bonuses and limits apply), using def's id for the limit.
  function placeAt(e, def, rank, x, y) {
    const p = e.player, prev = p._abTrapAt;
    p._abTrapAt = { x, y }; // r337: exact spot (trap code used to add the 0.85 facing offset back)
    try { H().melee(e, def, rank); } finally { p._abTrapAt = prev; }
  }
  function snareAs(id, name, max, arm) {
    const t = X.skillDef("thorn_snare"); if (!t) return null;
    return Object.assign({}, t, { id, name, params: Object.assign({}, t.params, { max: [max, 0] }, arm ? { arm } : {}) });
  }
  function seedScatter(e, d2, rank) {
    const p = e.player, pr = d2.params, def = snareAs("seed_scatter", d2.name, pr.max || 6);
    if (!def) return;
    const g = p._abPoisonGround; // r337: centre the row on the locked / nearest foe (aim already faced it)
    const cx = g ? g.x : p.x + Math.cos(p.facing) * (pr.dist || 2.4), cy = g ? g.y : p.y + Math.sin(p.facing) * (pr.dist || 2.4);
    const base = g ? Math.atan2(g.y - p.y, g.x - p.x) : p.facing, rad = g ? Math.max(0.6, Math.hypot(g.x - p.x, g.y - p.y)) : (pr.dist || 2.4);
    for (let i = 0; i < (pr.count || 3); i++) {
      const off = (i - ((pr.count || 3) - 1) / 2) * (pr.spread || 0.55);
      if (!off) { placeAt(e, def, rank, cx, cy); continue; }
      const a = base + off;
      placeAt(e, def, rank, p.x + Math.cos(a) * rad, p.y + Math.sin(a) * rad);
    }
    T.seedsThrown = (T.seedsThrown || 0) + (pr.count || 3);
  }
  function garden(e, d2, rank) {
    const p = e.player, pr = d2.params, n = pr.count || 8, def = snareAs("garden_of_thorns", d2.name, n, pr.arm || 0.6);
    if (!def) return;
    for (let i = 0; i < n; i++) { const a = i * Math.PI * 2 / n; placeAt(e, def, rank, p.x + Math.cos(a) * (pr.ringRadius || 2.3), p.y + Math.sin(a) * (pr.ringRadius || 2.3)); }
    X.addBuff(p, { id: d2.id, name: d2.name, remaining: pr.duration || 8 });
    e.effects.push({ type: "ring", x: p.x, y: p.y, radius: (pr.ringRadius || 2.3) + 0.4, t: 0.6, max: 0.6, color: "#9dce6a", gardenFx: true }); /* r348 draw-only tag: js/ab-skillfx.js paints the Garden bloom instead of this thin ring */
    H().particles(e, p.x, p.y, "#9dce6a", 18, "poison");
    T.gardenCasts = (T.gardenCasts || 0) + 1;
  }
  function fangVolley(e, d2, rank) {
    const p = e.player, pr = d2.params, nd = X.skillDef("needle"), f0 = p.facing, n = pr.count || 3;
    if (!nd) return;
    for (let i = 0; i < n; i++) { p.facing = f0 + (i - (n - 1) / 2) * (pr.spread || 0.28); H().melee(e, nd, rank); }
    p.facing = f0;
    T.fangs = (T.fangs || 0) + n;
  }
  const hidePuddles = [], hideCauldrons = [];
  function hideVal(v, r) { return Array.isArray(v) ? (v[0] || 0) + Math.max(0, (r || 1) - 1) * (v[1] || 0) : (+v || 0); }
  function hideColor(e) {
    const el = root.ABPoison && ABPoison.barbedElem ? ABPoison.barbedElem(e) : "poison";
    return { poison: "#9dce6a", fire: "#f28c45", cold: "#7cc9f2", light: "#f2dc6d", phys: "#d9756c" }[el] || "#9dce6a";
  }
  function hideSlam(e, d2, rank) {
    const p = e.player, pr = d2.params || {}, r = rank || X.rankOf(e, "pounce") || 1;
    const rad = pr.radius || 4.5, stop = pr.stop || 1.1, col = hideColor(e);
    const Pz = root.ABPoison, foes = Pz && Pz.htFoes ? Pz.htFoes(e, rad) : [];
    const sh = e.sheet || {}, w = sh.weapon || {};
    const wAvg = ((w.min || 6) + (w.max || 10)) / 2;
    const hitDmg = wAvg * hideVal(pr.physMult, r) * (1 + (sh.edmg || 0) / 100) + (sh.life || 0) * hideVal(pr.lifeDmgPct, r) / 100;
    const stN = Math.max(1, Math.floor(hideVal(pr.poisonStacks, r)));
    for (const m of foes) {
      if (Pz && Pz.htTaunt) Pz.htTaunt(e, m, pr.tauntSec || 4);
      const dx = p.x - m.x, dy = p.y - m.y, dist = Math.hypot(dx, dy);
      if (!m.boss && m.rank !== "boss" && dist > stop && H().knock) {
        const step = dist - stop;
        H().knock(e.world, m, dx / dist * step, dy / dist * step);
      }
      if (H().apply && hitDmg > 0) H().apply(e, m, { phys: hitDmg, kind: "attack", skill: "pounce", source: "player", canMiss: false, canCrit: false, canLeech: false });
      if (pr.sigApply) X.markFoe(e, m, "hide", pr.sigApply);
      if (!m.dead && m.hp > 0 && Pz && Pz.htApply) Pz.htApply(e, m, stN, 0);
    }
    hidePuddles.push({ x: p.x, y: p.y, radius: pr.puddleRadius || 3.5, life: pr.puddleDur || 5, tick: pr.puddleTick || 1.0, acc: 0, stacks: Math.max(1, Math.floor(hideVal(pr.puddleStacks, r))) });
    if (hidePuddles.length > 6) hidePuddles.shift();
    e.effects.push({ type: "ring", x: p.x, y: p.y, radius: rad, t: 0.45, max: 0.45, color: col });
    H().particles(e, p.x, p.y, col, 16, "poison");
    T.slamCasts = (T.slamCasts || 0) + 1;
  }
  function hideDraught(e, d2, rank) {
    const p = e.player, col = hideColor(e);
    if (root.ABPoison && ABPoison.htCastDraught) ABPoison.htCastDraught(e, rank || X.rankOf(e, "vanish") || 1);
    H().particles(e, p.x, p.y, col, 14, "poison");
    T.draughtCasts = (T.draughtCasts || 0) + 1;
  }
  function hideBrew(e, d2, rank) {
    const p = e.player, col = hideColor(e);
    if (root.ABPoison && ABPoison.htQuaffBrew) ABPoison.htQuaffBrew(e, rank || X.rankOf(e, "from_the_dark") || 1);
    H().particles(e, p.x, p.y, col, 12, "poison");
    T.brewCasts = (T.brewCasts || 0) + 1;
  }
  function veil(e, d2, rank) {
    const p = e.player, pr = d2.params || {}, r = rank || X.rankOf(e, "twilight_veil") || 1, col = hideColor(e);
    const dur = pr.duration || 10, rad = pr.radius || 4.5, tick = pr.tick || 1.0;
    X.addBuff(p, { id: d2.id, name: d2.name, remaining: dur, mods: {} });
    hideCauldrons.length = 0;
    hideCauldrons.push({ x: p.x, y: p.y, radius: rad, stop: pr.stop || 0.9, life: dur, tick: tick, acc: tick, rank: r, healPct: hideVal(pr.healPct, r), thornsPct: hideVal(pr.thornsPct, r), stacks: Math.max(1, Math.floor(hideVal(pr.poisonStacks, r))), tauntSec: pr.tauntSec || 2.5 });
    H().particles(e, p.x, p.y, col, 20, "poison");
    e.effects.push({ type: "ring", x: p.x, y: p.y, radius: rad, t: 0.6, max: 0.6, color: col });
    T.veilCasts = (T.veilCasts || 0) + 1;
  }
  function hideTick(e, dt) {
    const Pz = root.ABPoison, p = e && e.player;
    if (!Pz || !p || p.dead || !(p.hp > 0)) return;
    const col = hideColor(e);
    for (let i = hidePuddles.length - 1; i >= 0; i--) {
      const pd = hidePuddles[i];
      pd.life -= dt;
      pd.acc += dt;
      if (pd.acc >= pd.tick - 1e-9) {
        pd.acc -= pd.tick;
        const foes = Pz.htFoes(e, pd.radius, pd.x, pd.y);
        for (const m of foes) Pz.htApply(e, m, pd.stacks, 0);
        e.effects.push({ type: "ring", x: pd.x, y: pd.y, radius: pd.radius, t: 0.3, max: 0.3, color: col });
      }
      if (pd.life <= 0) hidePuddles.splice(i, 1);
    }
    for (let i = hideCauldrons.length - 1; i >= 0; i--) {
      const c = hideCauldrons[i];
      c.life -= dt;
      c.acc += dt;
      if (c.acc >= c.tick - 1e-9) {
        c.acc -= c.tick;
        const life = (e.sheet && e.sheet.life) || 0;
        if (c.healPct > 0 && life > 0) Pz.htSoftHeal(e, life * c.healPct / 100);
        const foes = Pz.htFoes(e, c.radius, c.x, c.y);
        const thDmg = Pz.htThorns(e, 0) * c.thornsPct / 100;
        for (const m of foes) {
          Pz.htTaunt(e, m, c.tauntSec);
          const dx = c.x - m.x, dy = c.y - m.y, dist = Math.hypot(dx, dy);
          if (!m.boss && m.rank !== "boss" && dist > c.stop && H().knock) {
            const step = Math.min(dist - c.stop, 1.8);
            H().knock(e.world, m, dx / dist * step, dy / dist * step);
          }
          if (H().apply && thDmg > 0) H().apply(e, m, { phys: thDmg, kind: "thorns", source: "player", canMiss: false, canCrit: false, canLeech: false });
          if (!m.dead && m.hp > 0) Pz.htApply(e, m, c.stacks, 0);
        }
        e.effects.push({ type: "ring", x: c.x, y: c.y, radius: c.radius, t: 0.4, max: 0.4, color: col });
        H().particles(e, c.x, c.y, col, 10, "poison");
      }
      if (c.life <= 0) hideCauldrons.splice(i, 1);
    }
  }
  // Which armed trap is this hit from? Traps hit with exactly their stored phys/poison and no tag.
  function trapOf(e, a) {
    if (a.tag || a.kind !== "spell" || a.minion) return null;
    for (const q of (e.world && e.world.traps) || []) if (q.arm <= 0 && !q.force && q.phys === (a.phys || 0) && q.poison === (a.poison || 0)) return q;
    return null;
  }

    /* v91v: the engine sizes a poison dose as hit poison x (1 + poison bonus) x foe poison resist x 0.85 if hexed, / 3, AFTER every preDamage wrapper
       (core stat, pool, uniques ...) has multiplied the hit. The stack used to copy the hit's poison here, before those, so every stack was much weaker than a normal dose
       and Eightfold Rot ON did less than OFF. Now each stack reads the finished hit one step later. */
function venMax() { const d = P("thousandfold_venom").maxStacks || 8; return Math.max(1, Math.round(window.ABUltToggle ? ABUltToggle.val("thousandfold_venom", "maxStacks", d) : d)); }
  /* v91v: when more doses than slots are on a foe, the WEAKEST are dropped (it used to drop the OLDEST, so a fast filler hit pushed the big doses out and Eightfold Rot did less than a plain dose). */
  function keepBest(list, max) { if (list.length <= max) return list; return list.slice().sort((x, y) => (y.dps - x.dps) || (y.t - x.t)).slice(0, max); }
  function fixDose(e, s) {
      if (!s || !s.ref) return;
      const a = s.ref, m = s.mon; s.ref = null; s.mon = null;
      const pen = (e && e.sheet && e.sheet.elemPen) || 0;
      const res = Math.min(75, Math.max(-30, ((m && m.resist && m.resist.poison) || 0) - pen));
      const pm = a.source === "player" && a.kind !== "thorns" ? ((e.sheet && e.sheet.poisonMult) || 0) : 0;
      const d = (a.poison || 0) * (1 + pm) * (1 - res / 100) * ((e.player && e.player.hexT > 0) ? 0.85 : 1) / 3;
      if (d > 0) s.dps = d;
    }


  // ===================== r414 Snare creativity pass =====================
  let r414Seq = 0;
  const wires = [], beds = [], bursts = [];
  const hostile = (m) => !!(m && !m.dead && !m.friendly && !m.ally);
  function widerRank(e) { return (e.sheet && e.sheet.ranks && e.sheet.ranks.wider_net) || 0; }
  function widerAdd(e) { return widerRank(e) * 0.08; }
  function value(v, rank) { return Array.isArray(v) ? H().J(v, rank) : (+v || 0); }
  function limit(e, v, rank, fallback) { return Math.max(1, Math.floor(value(v, rank) || fallback)) + Math.floor(widerRank(e) / 4); }
  function radiusOf(e, v, rank) { return value(v, rank) + widerAdd(e); }

  // Take the stored hit from the engine's own trap code, without leaving a trap or disturbing existing ones.
  // This carries gear elements, native-element conversion data, radius and rank exactly as a trap does.
  function roll(e, d2, rank) {
    const w = e.world, p = e.player, prevTraps = w.traps, prevAt = p._abTrapAt, ne = e.effects.length, ns = e.sfx.length;
    let q;
    try {
      w.traps = [];
      p._abTrapAt = { x: p.x, y: p.y };
      const pr = Object.assign({}, d2.params, { max: [1, 0] });
      H().melee(e, Object.assign({}, d2, { behavior: "trap", params: pr }), rank);
      q = w.traps[0];
    } finally {
      w.traps = prevTraps;
      p._abTrapAt = prevAt;
      e.effects.length = ne; e.sfx.length = ns;
    }
    return { poison: q.poison || 0, phys: q.phys || 0, fire: q.fire || 0, cold: q.cold || 0, light: q.light || 0, _native: q._native || null,
      _rwAction: root.ABRework && root.ABRework.currentAction ? root.ABRework.currentAction() : null,
      _r389Cast: root.ABR389 && root.ABR389.currentCast ? root.ABR389.currentCast(d2.id) : 0 };
  }
  function deal(e, m, id, dmg, k, poisonK) {
    if (!hostile(m)) return;
    const pk = poisonK == null ? k : poisonK;
    const a = { skill: id, phys: (dmg.phys || 0) * k, fire: (dmg.fire || 0) * k, cold: (dmg.cold || 0) * k, light: (dmg.light || 0) * k,
      poison: (dmg.poison || 0) * pk, _poisonMul: pk > 1 ? pk : 1, _native: dmg._native || null, kind: "spell", source: "player", canMiss: false, canCrit: false, canLeech: true };
    if (dmg._rwAction) a._rwAction = dmg._rwAction;
    if (dmg._r389Cast) a._r389Cast = dmg._r389Cast;
    const run = () => H().apply(e, m, a);
    if (dmg._rwAction && root.ABRework && root.ABRework.runAction) root.ABRework.runAction(e, dmg._rwAction, run, null);
    else run();
  }

  function placeSpot(e, rng) {
    const p = e.player, g = p._abPoisonGround;
    if (g) return { x: g.x, y: g.y };
    const tgt = X.pickTarget(e, rng || 7);
    if (tgt) return { x: tgt.x, y: tgt.y };
    return { x: p.x + Math.cos(p.facing) * 0.85, y: p.y + Math.sin(p.facing) * 0.85 };
  }
  function segDist(px, py, w) {
    const dx = Math.cos(w.ang), dy = Math.sin(w.ang);
    let t = (px - w.x) * dx + (py - w.y) * dy; t = Math.max(-w.half, Math.min(w.half, t));
    return Math.hypot(px - (w.x + dx * t), py - (w.y + dy * t));
  }
  function crossed(m, prev, w) {
    if (!prev || !m) return false;
    const dx = Math.cos(w.ang), dy = Math.sin(w.ang);
    const side = (x, y) => -(x - w.x) * dy + (y - w.y) * dx;
    const a = side(prev.x, prev.y), b = side(m.x, m.y);
    if (a === b || a * b > 0) return false;
    const t = a / (a - b), x = prev.x + (m.x - prev.x) * t, y = prev.y + (m.y - prev.y) * t;
    return Math.abs((x - w.x) * dx + (y - w.y) * dy) <= w.half + (m.radius || 0.3);
  }
  function wireTouches(m, w) { return hostile(m) && segDist(m.x, m.y, w) <= w.thick + (m.radius || 0.3); }

  // ---- Tripwire: a taut line laid across the path at the target; snaps when a foe crosses it ----
  function tripwire(e, d2, rank) {
    const p = e.player, pr = d2.params, s = placeSpot(e, pr.range || 7);
    const mine = wires.filter((w) => w.world === e.world), max = limit(e, pr.max, rank, 3);
    while (mine.length >= max && mine.length > 0) { const old = mine.shift(); wires.splice(wires.indexOf(old), 1); } /* r450: never spin on an empty list */
    const d = roll(e, d2, rank);
    const dx = s.x - p.x, dy = s.y - p.y;
    if (Math.hypot(dx, dy) > 1e-6) p.facing = Math.atan2(dy, dx);
    const base = (X.skillDef("tripwire") || d2).params.radius;
    const initial = Array.isArray(base) ? base[0] : (+base || 1);
    const grow = (base != null ? Math.max(0, value(base, rank) - initial) : 0) + widerAdd(e);
    // Rank and Wider Net lengthen the wire by the same amount they add to a trap's reach.
    wires.push(Object.assign({}, d, { world: e.world, x: s.x, y: s.y, ang: p.facing + Math.PI / 2, half: ((pr.length || 4.4) + grow) / 2, thick: pr.thick || 0.55,
      arm: pr.arm == null ? 0.2 : pr.arm, life: pr.life || 14, rank, rearms: 0, sprung: 1, prev: new Map() }));
    e.sfx.push("trap");
    T.r414Wires = (T.r414Wires || 0) + 1;
  }
  function snapWire(e, w, k, crossedFoes, jaw) {
    let n = 0;
    for (const m of e.world.monsters.slice()) {
      if (!hostile(m)) continue;
      const crossedIt = crossedFoes && crossedFoes.has(m);
      if (!wireTouches(m, w) && !crossedIt) continue;
      const mul = k * (w.sprung || 1);
      deal(e, m, "tripwire", w, jaw ? (w.sprung || 1) : mul, mul);
      n++;
    }
    w.life = 0; w.snapped = true; w.snapAt = performance.now(); w.prev = null;
    e.sfx.push("trap");
    T.r414Snaps = (T.r414Snaps || 0) + 1; T.r414SnapHits = (T.r414SnapHits || 0) + n;
    return n;
  }

  // ---- Bramble Bed: a clinging patch that stays and lashes foes standing in it ----
  function brambleBed(e, d2, rank) {
    const p = e.player, pr = d2.params, s = placeSpot(e, pr.range || 7);
    const mine = beds.filter((b) => b.world === e.world), max = limit(e, pr.max, rank, 2);
    while (mine.length >= max && mine.length > 0) { const old = mine.shift(); beds.splice(beds.indexOf(old), 1); } /* r450: never spin on an empty list */
    const d = roll(e, d2, rank), r = radiusOf(e, pr.radius != null ? pr.radius : 1.8, rank);
    beds.push(Object.assign({}, d, { world: e.world, x: s.x, y: s.y, r, life: pr.duration || 6, dur: pr.duration || 6, next: pr.arm == null ? 0.45 : pr.arm, every: pr.every || 0.75,
      slow: pr.slowSec || 1.0, rearms: 0, sprung: 1, lashPct: pr.lashPct == null ? 30 : pr.lashPct, born: 0, ang: Math.atan2(s.y - p.y, s.x - p.x) }));
    e.sfx.push("trap");
    T.r414Beds = (T.r414Beds || 0) + 1;
  }
  function lashBed(e, b, k, jaw) {
    let n = 0;
    for (const m of X.near(e, b.x, b.y, b.r)) {
      if (!hostile(m)) continue;
      const base = (b.lashPct / 100) * (b.sprung || 1);
      deal(e, m, "bramble_bed", b, jaw ? base : k * base, k * base);
      m.slowT = Math.max(m.slowT || 0, b.slow);
      n++;
    }
    b.lashAt = performance.now();
    T.r414Lashes = (T.r414Lashes || 0) + 1; T.r414LashHits = (T.r414LashHits || 0) + n;
  }

  // ---- A Short Row: briars erupt from the ground in a row toward the target, right away ----
  function shortRow(e, d2, rank) {
    const p = e.player, pr = d2.params, n = pr.count || 3, g = p._abPoisonGround;
    const tgt = g ? ((e.world.monsters || []).find((m) => hostile(m) && m.uid === g.uid) || null) : X.pickTarget(e, pr.range || 7);
    const end = g ? { x: g.x, y: g.y } : tgt ? { x: tgt.x, y: tgt.y } :
      { x: p.x + Math.cos(p.facing) * (pr.noTargetDist || 4.3), y: p.y + Math.sin(p.facing) * (pr.noTargetDist || 4.3) };
    const dx = end.x - p.x, dy = end.y - p.y;
    if (Math.hypot(dx, dy) > 1e-6) p.facing = Math.atan2(dy, dx);
    const ox = p.x, oy = p.y, mySeq = r414Seq, w0 = e.world, seen = new Set();
    // Original A Short Row placed Thorn Snare traps: use that definition and the rank used here.
    const thorn = X.skillDef("thorn_snare");
    const source = thorn ? Object.assign({}, thorn, { id: d2.id, name: d2.name }) : d2;
    const d = roll(e, source, rank);
    // Thorn Snare supplies rank growth and Wider Net once; the tree applies area scaling once.
    const own = (X.skillDef(d2.id) || d2).params;
    let r = own.radius || 1.15;
    if (thorn) {
      const base = thorn.params.radius;
      r += Math.max(0, value(base, rank) - (Array.isArray(base) ? base[0] : base));
    }
    r = r * (X.skillMul(p, d2.id).area || 1) + widerAdd(e);
    for (let i = 0; i < n; i++) {
      const k = (i + 1) / n;
      const x = i === n - 1 ? end.x : ox + dx * k, y = i === n - 1 ? end.y : oy + dy * k;
      X.pending.push({ t: i * (pr.gap || 0.07), skill: "seed_scatter", fn: () => {
        if (mySeq !== r414Seq || e.world !== w0) return;
        let hit = 0;
        for (const m of X.near(e, x, y, r)) {
          if (!hostile(m) || seen.has(m)) continue;
          seen.add(m);
          deal(e, m, "seed_scatter", d, pr.eruptPct == null ? 1 : pr.eruptPct / 100);
          hit++;
        }
        bursts.push({ world: w0, x, y, r, i, t0: performance.now() }); if (bursts.length > 12) bursts.shift();
        T.r414EruptHits = (T.r414EruptHits || 0) + hit;
      } });
    }
    T.r414Rows = (T.r414Rows || 0) + 1;
  }

  // r460 (Scott t2491u): Spring Jaw yanks enemies within pullRadius (~3 tiles) into each snare,
  // roots them for rootSec (~1.5s), detonates with the poison multiplier, and re-arms sprung snares.
  function yankAndRoot(e, cx, cy, pullR, rootSec) {
    let pulled = 0;
    const w0 = e && e.world;
    if (!w0) return 0;
    const solid = H() && H().solid;
    for (const m of (w0.monsters || [])) {
      if (!hostile(m)) continue;
      const d = Math.hypot(m.x - cx, m.y - cy);
      if (d <= pullR + (m.radius || 0.3)) {
        const ang = Math.atan2(m.y - cy, m.x - cx);
        const keep = Math.min(d, 0.35);
        const nx = cx + Math.cos(ang) * keep, ny = cy + Math.sin(ang) * keep;
        if (!solid || !solid(w0, nx, ny, m.radius || 0.28)) { m.x = nx; m.y = ny; m.path = null; }
        m.rootT = Math.max(m.rootT || 0, rootSec);
        pulled++;
      }
    }
    if (e.effects) e.effects.push({ type: "ring", x: cx, y: cy, radius: pullR, t: 0.3, max: 0.3, color: "#9dce6a" });
    T.r414SpringYanks = (T.r414SpringYanks || 0) + pulled;
    return pulled;
  }
  function r414SpringJaw(e, d2, rank) {
    const pr = (d2 && d2.params) || {};
    const k = H().J(pr.poisonMul || [3, 0.2], rank) || 3;
    const pullR = pr.pullRadius || 3;
    const rootSec = pr.rootSec || 1.5;
    const rearmSec = pr.rearmSec || 0.45;
    for (const w of wires.slice()) {
      if (w.world === e.world && w.life > 0 && !w.snapped) {
        yankAndRoot(e, w.x, w.y, pullR, rootSec);
        w.arm = 0;
        snapWire(e, w, k, null, true);
        /* Re-arm sprung tripwire instead of consuming it */
        w.snapped = false;
        w.arm = rearmSec;
        w.life = Math.max(8, P("hair_trigger").minLife || 8);
        w.prev = new Map();
        T.r414Rearms = (T.r414Rearms || 0) + 1;
      }
    }
    for (const b of beds.slice()) {
      if (b.world === e.world && b.life > 0) {
        yankAndRoot(e, b.x, b.y, pullR, rootSec);
        lashBed(e, b, k, true);
        b.life = Math.max(b.life, (b.dur || 6) * 0.6);
        b.next = Math.max(b.next, rearmSec);
      }
    }
  }
  function activeCount(e) {
    if (!e || !e.world) return 0;
    return wires.filter((w) => w.world === e.world && w.life > 0 && !w.snapped).length + beds.filter((b) => b.world === e.world && b.life > 0).length;
  }
  function r414Tick(e, dt) {
    const w0 = e.world; if (!w0) return;
    const gardenOn = X.hasBuff(e.player, "garden_of_thorns"), hair = X.rankOf(e, "hair_trigger") > 0;
    const rearmOk = (o) => gardenOn || (hair && (o.rearms || 0) < (P("hair_trigger").rearm || 1));
    for (let i = wires.length - 1; i >= 0; i--) {
      const w = wires[i];
      if (w.world !== w0) { wires.splice(i, 1); continue; }
      if (w.snapped) {
        if (!rearmOk(w) && performance.now() - (w.snapAt || 0) < 1200) continue;
        if (rearmOk(w)) { w.snapped = false; w.rearms = (w.rearms || 0) + 1; w.arm = gardenOn ? (P("garden_of_thorns").arm || 0.6) : (P("hair_trigger").arm || 0.35); w.life = Math.max(4, P("hair_trigger").minLife || 4); w.prev = new Map(); T.r414Rearms = (T.r414Rearms || 0) + 1; }
        else wires.splice(i, 1);
        continue;
      }
      w.arm -= dt; w.life -= dt;
      if (w.life <= 0) { wires.splice(i, 1); continue; }
      const crossedFoes = new Set(), next = new Map();
      for (const m of w0.monsters) {
        if (!hostile(m)) continue;
        if (w.prev && crossed(m, w.prev.get(m), w)) crossedFoes.add(m);
        next.set(m, { x: m.x, y: m.y });
      }
      w.prev = next;
      if (w.arm > 0) continue;
      if (crossedFoes.size || w0.monsters.some((m) => wireTouches(m, w))) snapWire(e, w, 1, crossedFoes, false);
    }
    for (let i = beds.length - 1; i >= 0; i--) {
      const b = beds[i];
      if (b.world !== w0) { beds.splice(i, 1); continue; }
      b.life -= dt; b.next -= dt;
      if (b.life > -dt && b.next <= 0) { b.next += b.every; lashBed(e, b, 1); }
      if (b.life <= 0) {
        if (rearmOk(b)) { b.rearms = (b.rearms || 0) + 1; b.life = Math.max(3, b.dur * 0.6); b.next = 0.3; T.r414Rearms = (T.r414Rearms || 0) + 1; }
        else beds.splice(i, 1);
      }
    }
  }
  T.r414 = { wires, beds, bursts, activeCount, hidePuddles, hideCauldrons };

  T.kit(CLS, {
    buffs: ["twilight_veil", "garden_of_thorns", "vanish", "self_poison", "last_briar"],
    behaviors: { tree_seed_scatter: shortRow, tree_tripwire: tripwire, tree_bramble_bed: brambleBed, tree_garden: garden, tree_fang_volley: fangVolley, tree_veil: veil, tree_hide_slam: hideSlam, tree_hide_draught: hideDraught, tree_hide_brew: hideBrew },
    afterCast(e, def, d2, t, rank) {
      if (def.id === "antidote" && root.ABPoison && ABPoison.htCast) ABPoison.htCast(e, "antidote", rank);
      if (def.id === "spring_jaw") r414SpringJaw(e, d2 || def, rank || X.rankOf(e, "spring_jaw") || 1);
      if (def.id === "mark_quarry" && root.ABPoison && ABPoison.htClubHit) {
        const hits = e.player._htClubHits || 0;
        e.player._htClubHits = 0;
        if (hits > 0) ABPoison.htClubHit(e, hits, rank || X.rankOf(e, "mark_quarry") || 1);
      }
    },
    preDamage(e, m, a) {
      const p = e.player, trap = trapOf(e, a);
      if (trap) { trap._abFired = true; if (trap._abLife == null) trap._abLife = trap.life; T.trapHits = (T.trapHits || 0) + 1; }
      if (a.kind === "dot") return;
      if (a.skill === "mark_quarry" && a.source === "player" && m && !m.friendly) {
        p._htClubHits = (p._htClubHits || 0) + 1;
      }
      // Thousandfold Venom: every dose is its own stack (same math the game uses for one dose).
      if (!(window.ABPoison && ABPoison.on(e)) && X.rankOf(e, "thousandfold_venom") > 0 && a.poison > 0) {
        const pen = (e && e.sheet && e.sheet.elemPen) || 0;
        const res = Math.min(75, Math.max(-30, ((m.resist && m.resist.poison) || 0) - pen));
        const dps = a.poison * (1 - res / 100) * (m.hexT > 0 ? 0.85 : 1) / 3;
        if (dps > 1 / 3) {
          const t = 3 + ((e.sheet && e.sheet.ranks && e.sheet.ranks.long_bite) || 0) * 0.22;
          const st = m._abVen || (m._abVen = []);
          st.push({ dps, t, ref: a, mon: m }); // v91v: the dose is sized from the FINISHED hit (see fixDose), not from this early copy
          if (st.length > 64) { let k = 0; for (let q = 1; q < st.length; q++) if (st[q].t < st[k].t) k = q; st.splice(k, 1); } // the real cut (weakest out) happens in tick, once every dose is sized
          if (m.poison && m.poison.t > 0 && m._abKeepTick == null) m._abKeepTick = m.poison.tick;
          T.venomStacksMax = Math.max(T.venomStacksMax || 0, st.length);
        }
      }
    },
    onKilled(ev, e) {
      const t = ev.target;
      if (root.ABPoison && ABPoison.venomElem && ABPoison.venomElem(e) !== "poison") return;
      if (window.ABPoison && ABPoison.on(e) && X.rankOf(e, "virulence") > 0 && t && t._abPs && t._abPs.length) {
        const pr2 = P("virulence"); let n2 = 0;
        for (const m of X.near(e, t.x, t.y, pr2.radius || 2.5, t)) { ABPoison.copyStacks(e, t, m, pr2.extraSec || 2); n2++; }
        if (n2) { e.effects.push({ type: "ring", x: t.x, y: t.y, radius: pr2.radius || 2.5, t: 0.4, max: 0.4, color: "#9dce6a" }); T.spreads = (T.spreads || 0) + n2; }
        return;
      }
      if (X.rankOf(e, "virulence") <= 0 || !t || !t.poison || !(t.poison.t > 0) || !(t.poison.dps > 0)) return;
      const pr = P("virulence"); let n = 0;
      for (const m of X.near(e, t.x, t.y, pr.radius || 2.5, t)) {
        m.poison = { dps: Math.max((m.poison && m.poison.dps) || 0, t.poison.dps), t: Math.max((m.poison && m.poison.t) || 0, t.poison.t + (pr.extraSec || 2)), tick: (m.poison && m.poison.t > 0) ? m.poison.tick : 0.4 };
        if (t._abVen && t._abVen.length) { for (const s of t._abVen) fixDose(e, s); }
        if (t._abVen && t._abVen.length) m._abVen = keepBest((m._abVen || []).concat(t._abVen.map((s) => ({ dps: s.dps, t: s.t + (pr.extraSec || 2) }))), venMax());
        n++;
      }
      if (n) { e.effects.push({ type: "ring", x: t.x, y: t.y, radius: pr.radius || 2.5, t: 0.4, max: 0.4, color: "#9dce6a" }); T.spreads = (T.spreads || 0) + n; }
    },
    tick(e, dt) {
      const p = e.player, w = e.world; if (!w) return;
      r414Tick(e, dt);
      hideTick(e, dt);
      // Fired traps: Hair Trigger re-arms once; Garden of Thorns re-arms every time while it lasts.
      const now = w.traps || [], gardenOn = X.hasBuff(p, "garden_of_thorns"), hair = X.rankOf(e, "hair_trigger") > 0;
      for (const q of prevTraps) {
        if (now.includes(q) || !q._abFired || q.force) continue;
        const n = q._abRearms || 0;
        if (!gardenOn && !(hair && n < (P("hair_trigger").rearm || 1))) continue;
        const arm = gardenOn ? (P("garden_of_thorns").arm || 0.6) : (P("hair_trigger").arm || 0.35);
        w.traps = w.traps || [];
        w.traps.push({ skillId: q.skillId, x: q.x, y: q.y, arm, life: Math.max(q._abLife || 0, P("hair_trigger").minLife || 4), radius: q.radius, poison: q.poison, phys: q.phys, _abRearms: n + 1 });
        e.effects.push({ type: "ring", x: q.x, y: q.y, radius: q.radius * 0.6, t: 0.25, max: 0.25, color: "#c9e89a" });
        T.rearms = (T.rearms || 0) + 1;
      }
      prevTraps = (w.traps || []).slice();
      // Thousandfold Venom: all stacks tick at once.
      for (const m of w.monsters) {
        if (!m._abVen) continue;
        if (m.dead) { m._abVen = null; continue; }
        for (const s of m._abVen) { if (s.ref) fixDose(e, s); s.t -= dt; }
        m._abVen = keepBest(m._abVen.filter((s) => s.t > 0), venMax());
        if (!m._abVen.length) { m._abVen = null; m._abKeepTick = null; continue; }
        let sum = 0, tmax = 0; for (const s of m._abVen) { sum += s.dps; tmax = Math.max(tmax, s.t); }
        const tick = m.poison && m.poison.t > 0 ? m.poison.tick : 0.4;
        m.poison = { dps: sum, t: tmax, tick: m._abKeepTick != null ? Math.min(tick, m._abKeepTick) : tick }; // a new dose must not reset the tick clock
        m._abKeepTick = null;
        T.venomDps = sum;
      }
    },
    clear() { prevTraps = []; wires.length = 0; beds.length = 0; bursts.length = 0; hidePuddles.length = 0; hideCauldrons.length = 0; r414Seq++; }
  });
})(typeof window !== "undefined" ? window : self);
