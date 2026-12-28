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
  function veil(e, d2, rank) {
    const p = e.player, pr = d2.params;
    X.addBuff(p, { id: d2.id, name: d2.name, remaining: pr.duration || 5, mods: { frw: pr.frw || 40 } });
    if (!(window.ABTtpc && ABTtpc.noVanish && ABTtpc.noVanish(e))) p.iframes = Math.max(p.iframes || 0, pr.duration || 5); /* v88x: Rowmother blocks vanish-style untargetable */
    H().particles(e, p.x, p.y, "#6f7fa8", 16, "poison");
    e.effects.push({ type: "ring", x: p.x, y: p.y, radius: 1.2, t: 0.5, max: 0.5, color: "#6f7fa8" });
    T.veilCasts = (T.veilCasts || 0) + 1;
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

  T.kit(CLS, {
    buffs: ["twilight_veil", "garden_of_thorns"],
    behaviors: { tree_seed_scatter: seedScatter, tree_garden: garden, tree_fang_volley: fangVolley, tree_veil: veil },
    afterCast(e, def) {
      if (def.id === "vanish" && !(window.ABTtpc && ABTtpc.noVanish && ABTtpc.noVanish(e))) { e.player.iframes = Math.max(e.player.iframes || 0, P("vanish").iframes || 1.2); T.vanishes = (T.vanishes || 0) + 1; }
    },
    preDamage(e, m, a) {
      const p = e.player, trap = trapOf(e, a);
      if (trap) { trap._abFired = true; if (trap._abLife == null) trap._abLife = trap.life; T.trapHits = (T.trapHits || 0) + 1; }
      if (a.kind === "dot") return;
      if (X.rankOf(e, "ambusher") > 0 && m.hp >= (m.maxHp || 1) * (P("ambusher").fullAt || 0.98) && !(window.ABTtpc && ABTtpc.noHideStrike && ABTtpc.noHideStrike(e))) { /* v88x: Rowmother blocks first-strike-from-hide */
        mulAll(a, 1 + (P("ambusher").pct || 60) / 100); T.ambushes = (T.ambushes || 0) + 1;
      }
      if (!trap && a.kind !== "thorns" && X.hasBuff(p, "twilight_veil") && !(window.ABTtpc && ABTtpc.noHideStrike && ABTtpc.noHideStrike(e))) {
        const pr = P("twilight_veil"), r = X.rankOf(e, "twilight_veil") || 1;
        mulAll(a, pr.mult || 3);
        a.poison = (a.poison || 0) + H().poison(e, pr.poison, r);
        a.canMiss = false;
        p.buffs = p.buffs.filter((b) => b.id !== "twilight_veil");
        p.iframes = Math.min(p.iframes || 0, 0.3);
        e.effects.push({ type: "ring", x: m.x, y: m.y, radius: 1, t: 0.4, max: 0.4, color: "#6f7fa8" });
        T.veilBreaks = (T.veilBreaks || 0) + 1; T.veilPoison = a.poison; T.veilBrokeBy = (a.kind || "") + "/" + (a.tag || "");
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
    clear() { prevTraps = []; }
  });
})(typeof window !== "undefined" ? window : self);
