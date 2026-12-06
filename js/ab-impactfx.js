/* Ashbound v90a: ground marks where your hits land (scorch for fire, frost for cold, a stain for poison, cracks for physical).
   Draw-only; numbers in data/impactfx.json. index.html hook (guarded): world ground pass, right before ABSkillFx.ground:
     ABImpactFx.ground(ctx, g, s, state)   g(x, y) -> screen point, s = tile px
   Fixed ring buffer of marks, no per-frame allocation. LOW_FX / Low graphics: fewer marks, no glowing rim. */
(function (root) {
  "use strict";
  var DEF = { enabled: true, minGap: 0.3, max: 28, lowMax: 10, life: 2.2, rimLife: 0.35, critMul: 1.35, elements: { phys: { base: "#0c0806", baseAlpha: 0.3, rim: "#e8d2b0", rimAlpha: 0.35, r: 0.32, cracks: 4 } } };
  var RING = [], head = 0, stats = { added: 0, drawn: 0 };
  function cfg() { var d = root.ASHBOUND_DATA && root.ASHBOUND_DATA.impactfx; return d || DEF; }
  function lowFx() {
    var C = root.ASHBOUND_CONFIG || {}; if (C.LOW_FX) return true;
    var s = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.settings;
    return !!(s && (s.gfx === "low" || s.particles === "low" || s.particles === "off"));
  }
  function add(ev) {
    var C = cfg(); if (!C || C.enabled === false || !ev || ev.source !== "player" || ev.kind === "dot") return;
    var t = ev.target, st = ev.state; if (!t || !st || !(ev.amount > 0) || t.friendly || t.ally) return;
    var now = st.time || 0; if (t.__imp != null && now - t.__imp < (C.minGap || 0.3)) return; t.__imp = now;
    var E = (C.elements || {})[ev.element] || (C.elements || {}).phys || DEF.elements.phys;
    var cap = Math.max(1, lowFx() ? (C.lowMax || 10) : (C.max || 28));
    if (RING.length < cap) RING.push({}); else if (RING.length > cap) RING.length = cap;
    var m = RING[head % RING.length]; head = (head + 1) % RING.length;
    m.x = t.x + (Math.random() - 0.5) * 0.15; m.y = t.y + (Math.random() - 0.5) * 0.15; m.t0 = now; m.E = E; m.k = ev.crit ? (C.critMul || 1.3) : 1;
    m.seed = Math.random() * 6.283; m.world = st.world; stats.added++;
  }
  function ground(ctx, g, s, st) {
    var C = cfg(); if (!C || C.enabled === false || !st || !RING.length) return;
    var now = st.time || 0, life = C.life || 2.2, low = lowFx(), a0 = ctx.globalAlpha, op0 = ctx.globalCompositeOperation;
    for (var i = 0; i < RING.length; i++) {
      var m = RING[i]; if (!m.E || m.world !== st.world) continue;
      var u = (now - m.t0) / life; if (u < 0 || u >= 1) continue;
      var E = m.E, P = g(m.x, m.y), r = (E.r || 0.35) * s * m.k * (0.75 + 0.25 * Math.min(1, u * 6)), fade = 1 - u * u;
      ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = a0 * (E.baseAlpha || 0.3) * fade; ctx.fillStyle = E.base;
      ctx.beginPath(); ctx.ellipse(P.x, P.y, r, r * 0.5, 0, 0, 6.2832); ctx.fill();
      var nc = E.cracks || 0; if (nc) {
        ctx.strokeStyle = E.base; ctx.lineWidth = Math.max(1, s * 0.025); ctx.globalAlpha = a0 * Math.min(1, (E.baseAlpha || 0.3) * 1.6) * fade; ctx.beginPath();
        for (var c = 0; c < nc; c++) { var an = m.seed + c * 6.2832 / nc, L = r * (1.05 + 0.35 * Math.sin(m.seed * 3 + c)); ctx.moveTo(P.x + Math.cos(an) * r * 0.3, P.y + Math.sin(an) * r * 0.15); ctx.lineTo(P.x + Math.cos(an + 0.2) * L, P.y + Math.sin(an + 0.2) * L * 0.5); }
        ctx.stroke();
      }
      var rl = C.rimLife || 0.35; if (!low && u < rl && E.rim) {
        ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = a0 * (E.rimAlpha || 0.5) * (1 - u / rl); ctx.strokeStyle = E.rim; ctx.lineWidth = Math.max(1.5, s * 0.05);
        ctx.beginPath(); ctx.ellipse(P.x, P.y, r * 0.92, r * 0.46, 0, 0, 6.2832); ctx.stroke();
      }
      stats.drawn++;
    }
    ctx.globalAlpha = a0; ctx.globalCompositeOperation = op0;
  }
  if (root.ABBus && root.ABBus.on) root.ABBus.on("combat:hit", add);
  root.ABImpactFx = { ground: ground, add: add, cfg: cfg, stats: function () { stats.live = RING.length; return stats; } };
})(typeof window !== "undefined" ? window : self);
