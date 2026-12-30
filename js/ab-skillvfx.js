/* Ashbound v94b (TTPC-268): 5-class skill & projectile combat VFX polish. Pure draw-only; never touches damage, stats, cooldowns or positions.
   Hooks (index.html):
     ground pass, right after ABImpactFx.ground        -> ABSkillVfx.ground(ctx, g, s, state)   transient elemental ground scars
     right before the legacy projectile loop            -> ABSkillVfx.under(ctx, g, s, state)    dark under-outline + tapered ribbon trail + legacy projectile heads
     right after ABSkillFx.air                          -> ABSkillVfx.air(ctx, g, s, state, lift) skill projectile outlines/trails/heads, cast flashes, slash highlights, impact bursts
   Elemental palette language: fire (molten gold -> cinder orange -> charcoal smoke), cold (ice white -> glacial steel blue -> shard flecks),
   lightning (white-violet arc -> slate cyan crackle + micro-forks), poison (chartreuse -> bog emerald -> spore mist), physical (forged-iron crescent -> tempered steel + forging sparks).
   Performance: every stamp (heads, glows, outlines, bursts, scars, flashes, crescents) is baked once into an offscreen canvas and cached;
   steady-state frames only drawImage / path strokes. Fixed pooled effect arrays (bursts, scars, flashes) with hard caps.
   LOW_FX / Low graphics / prefers-reduced-motion: short trails, no flecks, no drifting mist, minimal crisp flashes, fewer scars. */
(function (root) {
  "use strict";
  var TAU = Math.PI * 2;
  var PAL = {
    fire: { core: "#ffe9a0", main: "#e8641c", edge: "#2a1c16", glow: "#d8541a", trail: "#b8431a", spark: "#ffd27a", smoke: "#2a2320", scar: "#120a06", scarRim: "#c9541c" },
    cold: { core: "#f4fbff", main: "#7fa6c4", edge: "#16222e", glow: "#6f9fc4", trail: "#5d87a8", spark: "#e8f6ff", smoke: "#9fb8c8", scar: "#b9d6ea", scarRim: "#e6f4ff" },
    lightning: { core: "#f6f0ff", main: "#8fb6c8", edge: "#1c1a2c", glow: "#8a86d8", trail: "#6f86b8", spark: "#e6e0ff", smoke: "#7f8fb0", scar: "#14121e", scarRim: "#a8a4e0" },
    poison: { core: "#d8e86a", main: "#2f6a2a", edge: "#0e1c0c", glow: "#5a8a2a", trail: "#3c6a24", spark: "#c8dc60", smoke: "#4a6a30", scar: "#14200c", scarRim: "#7aa030" },
    phys: { core: "#f2f4f6", main: "#8a929c", edge: "#14161a", glow: "#a0a8b4", trail: "#4a505a", spark: "#ffc070", smoke: "#3a3a3a", scar: "#0c0806", scarRim: "#c8b898" },
    /* r347: Reed Caller arcane / summon look: lantern-gold core, luminous violet mid, deep violet halo */
    arcane: { core: "#fff0c8", main: "#a874ff", edge: "#22103e", glow: "#9a66ff", trail: "#7a4ee0", spark: "#ffd98a", smoke: "#b8a0e8", scar: "#1a1030", scarRim: "#c8a0ff" }
  };
  var ARCANE_PAL = { tide: 1, glass: 1, wisp: 1, lantern: 1, brine: 1 };
  var SKPAL = { fire: "fire", kiln: "fire", slag: "fire", anvil: "fire", vigil: "fire", lantern: "fire",
    frost: "cold", glass: "cold", tide: "cold", brine: "cold", salt: "cold", wisp: "cold",
    storm: "lightning", hymn: "lightning", bell: "lightning", silence: "lightning", hush: "lightning", kilnblue: "lightning",
    venom: "poison", spit: "poison", briar: "poison", miasma: "poison", seed: "poison", herb: "poison", wire: "poison",
    steel: "phys", ironbell: "phys", ash: "phys", blood: "phys", bulwark: "phys", shade: "phys", pace: "phys", still: "phys" };
  var HEAD = { fire: "ember", cold: "lance", lightning: "orb", poison: "glob", phys: "dart", arcane: "wisp" };

  var stats = { bakes: 0, frames: 0, projDrawn: 0, legacyDrawn: 0, trails: 0, outlines: 0, casts: 0, flashes: 0, slashes: 0, hits: 0, bursts: 0, scars: 0, scarsDrawn: 0,
    byPal: { fire: 0, cold: 0, lightning: 0, poison: 0, phys: 0 }, castByPal: { fire: 0, cold: 0, lightning: 0, poison: 0, phys: 0 }, hitByPal: { fire: 0, cold: 0, lightning: 0, poison: 0, phys: 0 },
    errors: 0, lastMs: 0 };
  var CACHE = {};
  var TR = typeof WeakMap === "function" ? new WeakMap() : null;
  var SEEN_FX = typeof WeakSet === "function" ? new WeakSet() : null;
  var BURST = [], SCAR = [], FLASH = [], bHead = 0, sHead = 0, fHead = 0;
  var CAP = { burst: 28, scar: 22, flash: 12, burstLow: 10, scarLow: 8, flashLow: 6 };
  var lastT = 0, clockT = 0, GT = null, lastWorld = null, lastCasts = -1, slashFlip = 1;
  var RM = null;

  function now() { return GT != null ? GT : performance.now() / 1000; }
  function useClock(st) { if (st && typeof st.time === "number") GT = st.time; }
  function lowFx() {
    var C = root.ASHBOUND_CONFIG || {}; if (C.LOW_FX) return true;
    var st = root.ASHBOUND && root.ASHBOUND.state, s = st && st.settings;
    if (s && (s.gfx === "low" || s.particles === "low" || s.particles === "off")) return true;
    try { if (/(?:^|[?&])lowfx=1(?:&|$)/.test(location.search || "") || localStorage.getItem("ashbound.lowfx") === "1") return true; } catch (e) {}
    if (RM == null) { try { RM = !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { RM = false; } }
    return RM;
  }
  function enabled() { return root.AB_SKILLVFX_OFF !== true; }

  /* ---------- cached stamps ---------- */
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); stats.bakes++; return c; }
  function rgba(hex, a) {
    var h = hex.replace("#", ""); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16); return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + a + ")";
  }
  function cached(key, fn) { var c = CACHE[key]; if (!c) { c = CACHE[key] = fn(); } return c; }

  function glowStamp(pal) {
    return cached("glow:" + pal, function () {
      var P = PAL[pal], S = 96, c = mk(S, S), x = c.getContext("2d"), g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      g.addColorStop(0, rgba(P.core, 0.7)); g.addColorStop(0.2, rgba(P.glow, 0.55)); g.addColorStop(0.5, rgba(P.glow, 0.26)); g.addColorStop(0.8, rgba(P.main, 0.08)); g.addColorStop(1, rgba(P.glow, 0));
      x.fillStyle = g; x.fillRect(0, 0, S, S); return c;
    });
  }
  /* head stamps point +x; outline baked in (dark charcoal rim) so heads read over braziers and ash alike */
  function headStamp(pal, kind) {
    return cached("head:" + pal + ":" + kind, function () {
      var P = PAL[pal], W = 96, H = 56, c = mk(W, H), x = c.getContext("2d");
      x.translate(W * 0.5, H * 0.5);
      var R = 13, OUT = "#0b0807";
      function outlineStroke(w) { x.lineJoin = "round"; x.lineCap = "round"; x.strokeStyle = OUT; x.lineWidth = w; x.stroke(); }
      if (kind === "ember") { /* ember bolt: teardrop flame, gold core */
        x.beginPath(); x.moveTo(R * 2.3, 0); x.quadraticCurveTo(R * 0.6, -R * 1.05, -R * 0.9, -R * 0.8); x.quadraticCurveTo(-R * 2.4, -R * 0.45, -R * 2.6, 0);
        x.quadraticCurveTo(-R * 2.4, R * 0.45, -R * 0.9, R * 0.8); x.quadraticCurveTo(R * 0.6, R * 1.05, R * 2.3, 0); x.closePath();
        x.fillStyle = P.smoke; x.fill(); outlineStroke(5);
        var g = x.createLinearGradient(-R * 2.4, 0, R * 2.2, 0); g.addColorStop(0, "#3a2218"); g.addColorStop(0.45, P.main); g.addColorStop(1, "#f29a3a");
        x.fillStyle = g; x.fill();
        x.beginPath(); x.moveTo(R * 1.5, 0); x.quadraticCurveTo(R * 0.2, -R * 0.45, -R * 0.9, 0); x.quadraticCurveTo(R * 0.2, R * 0.45, R * 1.5, 0); x.closePath();
        x.fillStyle = P.core; x.fill();
      } else if (kind === "lance") { /* frost lance: long crystalline shard with facet lines */
        x.beginPath(); x.moveTo(R * 3.0, 0); x.lineTo(R * 0.4, -R * 0.72); x.lineTo(-R * 1.9, -R * 0.5); x.lineTo(-R * 2.3, 0); x.lineTo(-R * 1.9, R * 0.5); x.lineTo(R * 0.4, R * 0.72); x.closePath();
        x.fillStyle = P.main; x.fill(); outlineStroke(5); x.fillStyle = P.main; x.fill();
        x.beginPath(); x.moveTo(R * 3.0, 0); x.lineTo(R * 0.4, -R * 0.72); x.lineTo(-R * 2.3, 0); x.closePath(); x.fillStyle = rgba(P.core, 0.85); x.fill();
        x.beginPath(); x.moveTo(R * 2.6, 0); x.lineTo(-R * 1.6, 0); x.strokeStyle = "#ffffff"; x.lineWidth = 1.6; x.stroke();
        x.fillStyle = rgba(P.core, 0.9); x.beginPath(); x.moveTo(-R * 1.2, -R * 1.15); x.lineTo(-R * 0.7, -R * 0.75); x.lineTo(-R * 1.5, -R * 0.6); x.closePath(); x.fill();
        x.beginPath(); x.moveTo(-R * 0.4, R * 1.2); x.lineTo(R * 0.1, R * 0.75); x.lineTo(-R * 0.8, R * 0.7); x.closePath(); x.fill();
      } else if (kind === "orb") { /* lightning orb: white-violet core in a slate shell with crackle ticks */
        x.beginPath(); x.arc(0, 0, R * 1.05, 0, TAU); x.fillStyle = "#2a2c44"; x.fill(); outlineStroke(5);
        var g2 = x.createRadialGradient(-R * 0.25, -R * 0.25, R * 0.1, 0, 0, R * 1.05); g2.addColorStop(0, P.core); g2.addColorStop(0.45, "#b9b0ee"); g2.addColorStop(1, "#4b5484");
        x.fillStyle = g2; x.fill();
        x.strokeStyle = rgba(P.main, 0.95); x.lineWidth = 1.8; x.beginPath();
        x.moveTo(R * 1.0, -R * 0.2); x.lineTo(R * 1.7, -R * 0.55); x.lineTo(R * 1.9, -R * 0.1);
        x.moveTo(-R * 0.9, R * 0.5); x.lineTo(-R * 1.5, R * 0.9); x.lineTo(-R * 2.1, R * 0.55);
        x.moveTo(-R * 0.2, -R * 1.0); x.lineTo(-R * 0.45, -R * 1.6); x.stroke();
      } else if (kind === "glob") { /* blight glob: lumpy droplet, chartreuse core, bog-emerald body */
        x.beginPath(); x.moveTo(R * 1.7, 0); x.quadraticCurveTo(R * 0.9, -R * 1.15, -R * 0.3, -R * 1.0); x.quadraticCurveTo(-R * 1.9, -R * 0.9, -R * 1.6, R * 0.1);
        x.quadraticCurveTo(-R * 1.5, R * 1.05, -R * 0.2, R * 0.95); x.quadraticCurveTo(R * 1.0, R * 1.1, R * 1.7, 0); x.closePath();
        x.fillStyle = P.main; x.fill(); outlineStroke(5); x.fillStyle = P.main; x.fill();
        x.beginPath(); x.ellipse(R * 0.35, -R * 0.25, R * 0.62, R * 0.42, -0.3, 0, TAU); x.fillStyle = P.core; x.fill();
        x.fillStyle = rgba("#1a3a12", 0.8); x.beginPath(); x.arc(-R * 0.8, R * 0.35, R * 0.22, 0, TAU); x.fill();
      } else if (kind === "wisp") { /* r347 arcane wisp: soft violet bloom with a lantern-gold heart and trailing wisps */
        var gw = x.createRadialGradient(0, 0, 0, 0, 0, R * 2.2); gw.addColorStop(0, rgba(P.main, 0.55)); gw.addColorStop(0.55, rgba(P.glow, 0.28)); gw.addColorStop(1, rgba(P.edge, 0));
        x.fillStyle = gw; x.beginPath(); x.arc(0, 0, R * 2.2, 0, TAU); x.fill();
        x.beginPath(); x.moveTo(-R * 0.6, -R * 0.55); x.quadraticCurveTo(-R * 2.0, -R * 0.9, -R * 3.0, -R * 0.25); x.quadraticCurveTo(-R * 1.9, -R * 0.1, -R * 0.6, R * 0.1); x.closePath();
        var tw = x.createLinearGradient(-R * 3.0, 0, -R * 0.4, 0); tw.addColorStop(0, rgba(P.main, 0)); tw.addColorStop(1, rgba(P.main, 0.7)); x.fillStyle = tw; x.fill();
        x.beginPath(); x.moveTo(-R * 0.6, R * 0.2); x.quadraticCurveTo(-R * 1.8, R * 0.9, -R * 2.6, R * 0.55); x.quadraticCurveTo(-R * 1.6, R * 0.35, -R * 0.5, R * 0.45); x.closePath(); x.fill();
        var gb = x.createRadialGradient(-R * 0.1, -R * 0.1, R * 0.05, 0, 0, R * 1.05); gb.addColorStop(0, "#fffdf2"); gb.addColorStop(0.35, P.core); gb.addColorStop(0.75, P.main); gb.addColorStop(1, rgba(P.edge, 0.85));
        x.fillStyle = gb; x.beginPath(); x.arc(0, 0, R * 1.05, 0, TAU); x.fill();
      } else { /* steel dart / blade: forged iron head with bright edge */
        x.beginPath(); x.moveTo(R * 2.8, 0); x.lineTo(R * 0.2, -R * 0.62); x.lineTo(-R * 1.9, -R * 0.34); x.lineTo(-R * 1.5, 0); x.lineTo(-R * 1.9, R * 0.34); x.lineTo(R * 0.2, R * 0.62); x.closePath();
        x.fillStyle = "#5a616b"; x.fill(); outlineStroke(5); x.fillStyle = "#6a727c"; x.fill();
        x.beginPath(); x.moveTo(R * 2.8, 0); x.lineTo(R * 0.2, -R * 0.62); x.lineTo(-R * 1.9, -R * 0.34); x.closePath(); x.fillStyle = "#c9d0d8"; x.fill();
        x.beginPath(); x.moveTo(R * 2.5, 0); x.lineTo(-R * 1.4, 0); x.strokeStyle = P.core; x.lineWidth = 1.4; x.stroke();
      }
      c.__ax = W * 0.5; c.__ay = H * 0.5; c.__unit = R; return c;
    });
  }
  function burstStamp(pal) {
    return cached("burst:" + pal, function () {
      var P = PAL[pal], S = 128, c = mk(S, S), x = c.getContext("2d"); x.translate(S / 2, S / 2);
      var gh = x.createRadialGradient(0, 0, 0, 0, 0, 60); gh.addColorStop(0, rgba(P.glow, 0.35)); gh.addColorStop(0.5, rgba(P.main, 0.14)); gh.addColorStop(1, rgba(P.glow, 0));
      x.fillStyle = gh; x.beginPath(); x.arc(0, 0, 60, 0, TAU); x.fill();
      var g = x.createRadialGradient(0, 0, 0, 0, 0, 26); g.addColorStop(0, rgba(P.core, 0.95)); g.addColorStop(0.5, rgba(P.main, 0.55)); g.addColorStop(1, rgba(P.main, 0));
      x.fillStyle = g; x.beginPath(); x.arc(0, 0, 26, 0, TAU); x.fill();
      var n = pal === "cold" ? 7 : pal === "phys" ? 9 : 8;
      for (var i = 0; i < n; i++) {
        var a = i / n * TAU + (i % 2) * 0.17, L = 34 + (i * 37 % 5) * 5, w = pal === "cold" ? 3.2 : 4.2;
        x.save(); x.rotate(a);
        x.beginPath();
        if (pal === "lightning") { x.moveTo(8, 0); x.lineTo(L * 0.45, -3.5); x.lineTo(L * 0.55, 2.5); x.lineTo(L, -1); x.lineTo(L * 0.6, 4.5); x.lineTo(L * 0.45, 1.5); }
        else { x.moveTo(6, -w); x.lineTo(L, 0); x.lineTo(6, w); }
        x.closePath();
        x.fillStyle = "#0b0807"; x.strokeStyle = "#0b0807"; x.lineWidth = 3; x.lineJoin = "round"; x.stroke();
        x.fillStyle = i % 2 ? P.main : P.spark; if (pal === "phys") x.fillStyle = i % 3 ? "#c9d0d8" : P.spark; x.fill();
        x.restore();
      }
      return c;
    });
  }
  function flashStamp(pal) {
    return cached("flash:" + pal, function () {
      var P = PAL[pal], W = 96, H = 64, c = mk(W, H), x = c.getContext("2d"); x.translate(W * 0.3, H * 0.5);
      var g = x.createRadialGradient(0, 0, 0, 0, 0, 30); g.addColorStop(0, rgba(P.core, 0.9)); g.addColorStop(0.4, rgba(P.main, 0.45)); g.addColorStop(1, rgba(P.main, 0));
      x.fillStyle = g; x.beginPath(); x.arc(0, 0, 30, 0, TAU); x.fill();
      x.beginPath(); x.moveTo(-6, -9); x.quadraticCurveTo(30, -6, 58, 0); x.quadraticCurveTo(30, 6, -6, 9); x.closePath();
      x.strokeStyle = "#0b0807"; x.lineWidth = 3; x.lineJoin = "round"; x.stroke();
      var lg = x.createLinearGradient(0, 0, 58, 0); lg.addColorStop(0, P.core); lg.addColorStop(1, rgba(P.main, 0.2)); x.fillStyle = lg; x.fill();
      return c;
    });
  }
  function crescentStamp(pal) {
    return cached("cres:" + pal, function () {
      var P = PAL[pal], S = 160, c = mk(S, S), x = c.getContext("2d"); x.translate(S / 2, S / 2);
      var R = 62, a0 = -0.95, a1 = 0.95;
      function crescent(r0, r1) {
        x.beginPath(); x.arc(0, 0, r1, a0, a1);
        x.quadraticCurveTo(Math.cos(a1) * (r0 + r1) * 0.5 + 6, Math.sin(a1) * (r0 + r1) * 0.5, Math.cos(a1 - 0.12) * r0, Math.sin(a1 - 0.12) * r0);
        x.arc(0, 0, r0, a1 - 0.12, a0 + 0.12, true);
        x.quadraticCurveTo(Math.cos(a0) * (r0 + r1) * 0.5 + 6, Math.sin(a0) * (r0 + r1) * 0.5, Math.cos(a0) * r1, Math.sin(a0) * r1);
        x.closePath();
      }
      crescent(40, 64); x.fillStyle = "#0b0807"; x.strokeStyle = "#0b0807"; x.lineWidth = 4; x.lineJoin = "round"; x.stroke();
      var g = x.createRadialGradient(0, 0, 38, 0, 0, 66);
      if (pal === "phys") { g.addColorStop(0, rgba("#3a4048", 0.55)); g.addColorStop(0.7, rgba("#9aa2ac", 0.8)); g.addColorStop(1, rgba("#e8ecf0", 0.95)); }
      else { g.addColorStop(0, rgba(P.edge, 0.35)); g.addColorStop(0.65, rgba(P.main, 0.75)); g.addColorStop(1, rgba(P.core, 0.95)); }
      x.fillStyle = g; x.fill();
      x.beginPath(); x.arc(0, 0, 62, a0 + 0.05, a1 - 0.05); x.strokeStyle = pal === "phys" ? "#ffffff" : P.core; x.lineWidth = 2.2; x.stroke();
      return c;
    });
  }
  function scarStamp(pal) {
    return cached("scar:" + pal, function () {
      var P = PAL[pal], S = 96, c = mk(S, S), x = c.getContext("2d"); x.translate(S / 2, S / 2); x.scale(1, 0.5);
      var i, a;
      if (pal === "fire") { /* scorch: charcoal blot with ember cracks */
        var g = x.createRadialGradient(0, 0, 2, 0, 0, 40); g.addColorStop(0, rgba("#050302", 0.85)); g.addColorStop(0.7, rgba(P.scar, 0.6)); g.addColorStop(1, rgba(P.scar, 0));
        x.fillStyle = g; x.beginPath(); x.arc(0, 0, 40, 0, TAU); x.fill();
        x.strokeStyle = rgba(P.scarRim, 0.85); x.lineWidth = 2.2; x.beginPath();
        for (i = 0; i < 5; i++) { a = i * 1.27 + 0.3; x.moveTo(Math.cos(a) * 6, Math.sin(a) * 6); x.lineTo(Math.cos(a + 0.15) * 22, Math.sin(a + 0.15) * 22); x.lineTo(Math.cos(a - 0.1) * 33, Math.sin(a - 0.1) * 33); }
        x.stroke();
      } else if (pal === "cold") { /* frost rim: pale rime disc with crystal spikes */
        var g2 = x.createRadialGradient(0, 0, 4, 0, 0, 38); g2.addColorStop(0, rgba(P.scar, 0.25)); g2.addColorStop(0.75, rgba(P.scar, 0.45)); g2.addColorStop(1, rgba(P.scar, 0));
        x.fillStyle = g2; x.beginPath(); x.arc(0, 0, 38, 0, TAU); x.fill();
        x.strokeStyle = rgba(P.scarRim, 0.9); x.lineWidth = 2.4; x.beginPath(); x.arc(0, 0, 31, 0, TAU); x.stroke();
        x.fillStyle = rgba("#f4fbff", 0.85);
        for (i = 0; i < 7; i++) { a = i * 0.9 + 0.2; var rr = 14 + (i * 7 % 4) * 4; x.save(); x.translate(Math.cos(a) * rr, Math.sin(a) * rr); x.rotate(a); x.beginPath(); x.moveTo(6, 0); x.lineTo(0, 2.4); x.lineTo(-5, 0); x.lineTo(0, -2.4); x.closePath(); x.fill(); x.restore(); }
      } else if (pal === "poison") { /* blight splatter: bog stain with droplets */
        x.fillStyle = rgba(P.scar, 0.75); x.beginPath();
        for (i = 0; i <= 24; i++) { a = i / 24 * TAU; var r3 = 24 + 7 * Math.sin(a * 3 + 1) + 4 * Math.sin(a * 5); x[i ? "lineTo" : "moveTo"](Math.cos(a) * r3, Math.sin(a) * r3); }
        x.closePath(); x.fill();
        x.fillStyle = rgba(P.scarRim, 0.7);
        for (i = 0; i < 6; i++) { a = i * 1.05 + 0.5; x.beginPath(); x.arc(Math.cos(a) * 36, Math.sin(a) * 36, 2.5 + (i % 3), 0, TAU); x.fill(); }
        x.fillStyle = rgba(P.core, 0.35); x.beginPath(); x.ellipse(-4, -3, 10, 6, 0.4, 0, TAU); x.fill();
      } else if (pal === "lightning") { /* scorched fork: dark burn with violet-slate Lichtenberg lines */
        var g4 = x.createRadialGradient(0, 0, 2, 0, 0, 36); g4.addColorStop(0, rgba(P.scar, 0.8)); g4.addColorStop(1, rgba(P.scar, 0));
        x.fillStyle = g4; x.beginPath(); x.arc(0, 0, 36, 0, TAU); x.fill();
        x.strokeStyle = rgba(P.scarRim, 0.85); x.lineWidth = 1.8; x.beginPath();
        for (i = 0; i < 4; i++) { a = i * 1.57 + 0.4; x.moveTo(0, 0); x.lineTo(Math.cos(a) * 14 - 3, Math.sin(a) * 14 + 3); x.lineTo(Math.cos(a) * 22 + 3, Math.sin(a) * 22 - 2); x.lineTo(Math.cos(a) * 34, Math.sin(a) * 34); x.moveTo(Math.cos(a) * 22 + 3, Math.sin(a) * 22 - 2); x.lineTo(Math.cos(a + 0.5) * 28, Math.sin(a + 0.5) * 28); }
        x.stroke();
      } else { /* physical: chipped cracks */
        var g5 = x.createRadialGradient(0, 0, 2, 0, 0, 30); g5.addColorStop(0, rgba(P.scar, 0.6)); g5.addColorStop(1, rgba(P.scar, 0));
        x.fillStyle = g5; x.beginPath(); x.arc(0, 0, 30, 0, TAU); x.fill();
        x.strokeStyle = rgba("#050403", 0.8); x.lineWidth = 2; x.beginPath();
        for (i = 0; i < 4; i++) { a = i * 1.57 + 0.7; x.moveTo(Math.cos(a) * 4, Math.sin(a) * 4); x.lineTo(Math.cos(a + 0.2) * 16, Math.sin(a + 0.2) * 16); x.lineTo(Math.cos(a - 0.05) * 27, Math.sin(a - 0.05) * 27); }
        x.stroke();
      }
      return c;
    });
  }
  function fleckStamp(pal) {
    return cached("fleck:" + pal, function () {
      var P = PAL[pal], c = mk(12, 12), x = c.getContext("2d"); x.translate(6, 6);
      if (pal === "cold" || pal === "arcane") { var cg = x.createLinearGradient(-5, 0, 5, 0); cg.addColorStop(0, rgba(P.main, 0.1)); cg.addColorStop(0.5, P.core); cg.addColorStop(1, rgba(P.main, 0.3));
        x.fillStyle = cg; x.beginPath(); x.moveTo(5.5, 0); x.lineTo(0, 2); x.lineTo(-5.5, 0); x.lineTo(0, -2); x.closePath(); x.fill(); }
      else if (pal === "poison") { var pg = x.createRadialGradient(-0.8, -0.8, 0, 0, 0, 4); pg.addColorStop(0, P.core); pg.addColorStop(0.45, P.main); pg.addColorStop(1, rgba(P.edge, 0));
        x.fillStyle = pg; x.beginPath(); x.arc(0, 0, 4, 0, TAU); x.fill(); }
      else { var fc = pal === "phys" ? P.spark : pal === "lightning" ? P.core : P.spark;
        var fg = x.createRadialGradient(0, 0, 0, 0, 0, 5.5); fg.addColorStop(0, "#ffffff"); fg.addColorStop(0.3, fc); fg.addColorStop(1, rgba(pal === "lightning" ? P.glow : fc, 0));
        x.fillStyle = fg; x.beginPath(); x.arc(0, 0, 5.5, 0, TAU); x.fill(); }
      return c;
    });
  }

  /* ---------- palette choice (read-only) ---------- */
  function palOfSkill(id) {
    var S = root.__abSkillVfxPal || (root.__abSkillVfxPal = {});
    if (S[id]) return S[id];
    var p = null;
    try {
      var d = SKILLFX_DATA && SKILLFX_DATA.skills && SKILLFX_DATA.skills[id];
      if (d && d.pal) p = SKPAL[d.pal] || null;
    } catch (e) {}
    return p;
  }
  var SKILLFX_DATA = null;
  try { fetch("data/skill-fx.json").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { SKILLFX_DATA = d; try { var VP = d && d.skillVfxPalettes; if (VP) { for (var vk in VP) if (PAL[vk] && VP[vk] && typeof VP[vk] === "object") for (var kk in VP[vk]) if (typeof VP[vk][kk] === "string" && VP[vk][kk][0] === "#") PAL[vk][kk] = VP[vk][kk]; CACHE = {}; } } catch (e2) {} }) /* v94b TTPC-289 vibrant palettes from data */.catch(function () {}); } catch (e) {}
  function dmgPal(dm) {
    if (!dm) return null;
    var f = +dm.fire || 0, c = +dm.cold || 0, p = +dm.poison || 0, l = +dm.light || +dm.lightning || 0, ph = +dm.phys || 0;
    var m = Math.max(f, c, p, l);
    if (m <= 0) return ph > 0 ? "phys" : null;
    if (f >= m && f >= ph) return "fire";
    if (c >= m && c >= ph) return "cold";
    if (l >= m && l >= ph) return "lightning";
    if (p >= m && p >= ph) return "poison";
    return "phys";
  }
  function colorPal(col) {
    if (!col || col[0] !== "#") return null;
    var h = col.slice(1); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
    if (g > r && g > b * 0.9 && g > 120 && r > 90) return "poison";
    if (b > r + 30 && g > r) return b > 200 && r > 170 ? "lightning" : "cold";
    if (r > g + 40 && r > b + 40) return "fire";
    if (Math.abs(r - g) < 30 && Math.abs(g - b) < 30) return "phys";
    return "fire";
  }
  /* r347: Reed Caller skills (except frost / ice) read as arcane violet-gold instead of borrowing the cold palette */
  function arcaneSkill(id) {
    try { var d = SKILLFX_DATA && SKILLFX_DATA.skills && SKILLFX_DATA.skills[id]; return !!(d && d.cls === "reed_caller" && ARCANE_PAL[d.pal]); } catch (e) { return false; }
  }
  function lookPal(b, pal) { return pal === "cold" && b && b.fx && arcaneSkill(b.fx) ? "arcane" : pal; }
  function projPal(b) {
    var p = null;
    if (b.fx) p = palOfSkill(b.fx);
    if (!p && b.damage && typeof b.damage === "object") p = dmgPal(b.damage);
    if (!p && b.element) p = b.element === "holy" || b.element === "lightning" ? "lightning" : PAL[b.element] ? b.element : null;
    if (!p) p = colorPal(b.color);
    return p || "phys";
  }
  function hitPal(ev) {
    var e = ev && ev.element;
    if (e === "holy" || e === "lightning" || e === "light") return "lightning";
    if (e && PAL[e]) return e;
    return "phys";
  }

  /* ---------- projection helpers ---------- */
  function liftFor(s, lift) {
    if (lift != null) return lift;
    return 0;
  }
  function screenAng(g, b) {
    var a = g(b.x, b.y), c = g(b.x + (b.vx || 0) * 0.1, b.y + (b.vy || 0) * 0.1);
    if (Math.abs(c.x - a.x) + Math.abs(c.y - a.y) < 1e-4) return 0;
    return Math.atan2(c.y - a.y, c.x - a.x);
  }

  /* ---------- pools ---------- */
  function pool(arr, headName, cap) {
    var head = headName === "b" ? bHead : headName === "s" ? sHead : fHead, m;
    if (arr.length < cap) { m = {}; arr.push(m); }
    else { if (arr.length > cap) arr.length = cap; m = arr[head % arr.length]; }
    head = (head + 1) % Math.max(1, arr.length);
    if (headName === "b") bHead = head; else if (headName === "s") sHead = head; else fHead = head;
    return m;
  }
  function addBurst(x, y, pal, ang, k, t) {
    var low = lowFx(), m = pool(BURST, "b", low ? CAP.burstLow : CAP.burst);
    m.x = x; m.y = y; m.pal = pal; m.ang = ang; m.k = k; m.t0 = t; m.dur = low ? 0.2 : 0.34; m.seed = Math.random() * TAU; m.on = true; m.body = null; stats.bursts++; return m;
  }
  function addScar(x, y, pal, k, t, world) {
    var low = lowFx(), m = pool(SCAR, "s", low ? CAP.scarLow : CAP.scar);
    m.x = x; m.y = y; m.pal = pal; m.k = k; m.t0 = t; m.dur = low ? 0.9 : 1.6; m.rot = Math.random() * TAU; m.world = world; m.on = true; stats.scars++;
  }
  function addFlash(x, y, pal, ang, k, t, kind) {
    var low = lowFx(), m = pool(FLASH, "f", low ? CAP.flashLow : CAP.flash);
    m.x = x; m.y = y; m.pal = pal; m.ang = ang; m.k = k; m.t0 = t; m.dur = low ? 0.22 : kind === "slash" ? 0.42 : 0.34; m.kind = kind; m.on = true;
    if (kind === "slash") stats.slashes++; else stats.flashes++;
  }

  /* ---------- events ---------- */
  function onHit(ev) {
    try {
      if (!enabled() || !ev || !ev.target || ev.kind === "dot" || !(ev.amount > 0)) return;
      if (ev.source !== "player") return;
      var t = ev.target; if (t.friendly || t.ally) return;
      var st = ev.state || (root.ASHBOUND && root.ASHBOUND.state); if (!st) return;
      // These Snare skills use their own painted effects instead of the generic impact starburst.
      if (ev.skill === "tripwire" || ev.skill === "bramble_bed" || ev.skill === "seed_scatter") return;
      useClock(st); var pal = hitPal(ev); stats.hits++; stats.hitByPal[pal]++;
      var pl = st.player, ang = pl ? Math.atan2(t.y - pl.y, t.x - pl.x) : 0;
      var tt = clockT || now();
      var burst = addBurst(t.x, t.y, pal, ang, ev.crit ? 1.35 : 1, tt); if (burst) { burst.body = t; burst.r418Skill = ev.skill || null; }
      addScar(t.x, t.y + 0.1, pal, ev.crit ? 1.25 : 1, tt, st.world);
    } catch (e) { stats.errors++; }
  }
  if (root.ABBus && root.ABBus.on) root.ABBus.on("combat:hit", onHit);

  /* ---------- per-frame scan: new projectiles, casts, melee arcs ---------- */
  function heroPal(st) {
    var pl = st.player, sh = st.sheet || {};
    var f = sh.fireMax || 0, c = sh.coldMax || 0, l = sh.lightMax || 0, p = sh.poisonMax || 0, m = Math.max(f, c, l, p);
    if (m > 0) { if (f >= m) return "fire"; if (c >= m) return "cold"; if (l >= m) return "lightning"; return "poison"; }
    return "phys";
  }
  function scan(st) {
    useClock(st); var t = now(); clockT = t;
    if (st.world !== lastWorld) { lastWorld = st.world; for (var q = 0; q < BURST.length; q++) BURST[q].on = false; for (q = 0; q < SCAR.length; q++) SCAR[q].on = false; for (q = 0; q < FLASH.length; q++) FLASH[q].on = false; }
    var pl = st.player; if (!pl) return;
    var ps = st.projectiles || [];
    for (var i = 0; i < ps.length; i++) {
      var b = ps[i]; if (!b || !TR) continue;
      var rec = TR.get(b);
      if (!rec) {
        rec = { pts: [], pal: projPal(b), born: t }; rec.look = lookPal(b, rec.pal); TR.set(b, rec);
        if (b.owner === "player" && Math.hypot(b.x - pl.x, b.y - pl.y) < 1.8) {
          var face = Math.atan2(b.vy || 0, b.vx || 1);
          addFlash(pl.x + Math.cos(face) * 0.55, pl.y + Math.sin(face) * 0.55, rec.look || rec.pal, face, 1, t, "cast"); stats.casts++; stats.castByPal[rec.pal]++;
        }
      }
      var P = rec.pts, n = P.length;
      if (!n || Math.abs(P[n - 2] - b.x) + Math.abs(P[n - 1] - b.y) > 0.01) { P.push(b.x, b.y); var mx = lowFx() ? 8 : 18; if (P.length > mx) P.splice(0, 2); }
    }
    /* skill casts that are not projectiles (novas, wards, buffs, melee skills) */
    try {
      if (root.ABSkillFx && ABSkillFx.stats) {
        var cs = ABSkillFx.stats().casts || 0;
        if (lastCasts >= 0 && cs > lastCasts) {
          var hp = heroPal(st), fx = pl.facing || 0;
          var r418id = root.ABSkillFx.r418CastId ? root.ABSkillFx.r418CastId(cs) : null;
          var r419id = root.ABSkillFx.r419CastId ? root.ABSkillFx.r419CastId(cs) : null;
          if (!(r418id && root.ABSkillFx.r418ArtOn && root.ABSkillFx.r418ArtOn()) && !(r419id && root.ABSkillFx.r419Hides(r419id))) {
            addFlash(pl.x + Math.cos(fx) * 0.6, pl.y + Math.sin(fx) * 0.6, hp, fx, 1.1, t, "cast"); stats.casts++; stats.castByPal[hp]++;
          }
        }
        lastCasts = cs;
      }
    } catch (e) {}
    /* melee swing arcs */
    var ef = st.effects || [];
    if (SEEN_FX) for (var j = 0; j < ef.length; j++) {
      var e = ef[j]; if (!e || e.type !== "arc" || SEEN_FX.has(e)) continue;
      if (e.r418Fx && root.ABSkillFx && ABSkillFx.r418ArtOn && ABSkillFx.r418ArtOn()) continue;
      if (e.r419Fx && root.ABSkillFx && ABSkillFx.r419Hides && ABSkillFx.r419Hides(e.r419Fx)) continue; /* r419: painted Pyre Arc replaces the generic slash flash */
      SEEN_FX.add(e);
      if (Math.hypot((e.x || 0) - pl.x, (e.y || 0) - pl.y) > 0.6) continue;
      var pal = colorPal(e.color) || "phys"; if (pal === "fire" && e.color === "#fff6e0") pal = "phys";
      slashFlip = -slashFlip;
      addFlash(e.x, e.y, pal, e.angle || 0, (e.radius || 1.3) / 1.3, t, "slash"); stats.castByPal[pal]++;
      e.__svArc = e.arc || 1.2; e.__svFlip = slashFlip;
    }
  }

  /* ---------- drawing ---------- */
  function drawTrailAndOutline(ctx, g, s, b, rec, L, headToo, stampKind) {
    var P = rec.pts, n = P.length / 2, pal = rec.look || rec.pal, PP = PAL[pal] || PAL[rec.pal], low = lowFx();
    var hp = g(b.x, b.y), hx = hp.x, hy = hp.y - L;
    var R = Math.max(3.5, s * (b.radius ? Math.min(0.2, b.radius * 0.75) : 0.12));
    if (n >= 2) {
      /* tapered multi-point ribbon: wide at the head, pinched to nothing at the tail */
      var xs = [], ys = [], k;
      for (k = 0; k < n; k++) { var q = g(P[k * 2], P[k * 2 + 1]); xs.push(q.x); ys.push(q.y - L); }
      xs[n - 1] = hx; ys[n - 1] = hy;
      /* young projectiles: extend the tail straight back along velocity so the ribbon reads from the first frames */
      var want = low ? 0.7 : 1.5, sp = Math.hypot(b.vx || 0, b.vy || 0);
      if (sp > 0.01) {
        var tx = P[0], ty = P[1], have = Math.hypot(b.x - tx, b.y - ty);
        if (have < want) { var ex = tx - (b.vx / sp) * (want - have), ey = ty - (b.vy / sp) * (want - have), qe = g(ex, ey); xs.unshift(qe.x); ys.unshift(qe.y - L); n++; }
      }
      var wMax = R * (low ? 0.7 : 1.05);
      function ribbon(scale, style, alpha) {
        ctx.beginPath();
        var j, nx, ny, dx, dy, d, w;
        for (j = 0; j < n; j++) {
          var j0 = Math.max(0, j - 1), j1 = Math.min(n - 1, j + 1); dx = xs[j1] - xs[j0]; dy = ys[j1] - ys[j0]; d = Math.hypot(dx, dy) || 1; nx = -dy / d; ny = dx / d;
          w = wMax * scale * Math.pow(j / (n - 1), 1.3);
          if (j === 0) ctx.moveTo(xs[j] + nx * w, ys[j] + ny * w); else ctx.lineTo(xs[j] + nx * w, ys[j] + ny * w);
        }
        for (j = n - 1; j >= 0; j--) {
          var k0 = Math.max(0, j - 1), k1 = Math.min(n - 1, j + 1); dx = xs[k1] - xs[k0]; dy = ys[k1] - ys[k0]; d = Math.hypot(dx, dy) || 1; nx = -dy / d; ny = dx / d;
          w = wMax * scale * Math.pow(j / (n - 1), 1.3);
          ctx.lineTo(xs[j] - nx * w, ys[j] - ny * w);
        }
        ctx.closePath(); ctx.globalAlpha = alpha; ctx.fillStyle = style; ctx.fill();
      }
      ctx.save();
      ribbon(1.45, "#0b0807", 0.55);
      var grd = ctx.createLinearGradient(xs[0], ys[0], hx, hy);
      grd.addColorStop(0, rgba(PP.edge, 0.15)); grd.addColorStop(0.6, rgba(PP.trail, 0.7)); grd.addColorStop(1, rgba(PP.main, 0.9));
      ribbon(1.0, grd, 0.95);
      ribbon(0.38, PP.core, low ? 0.5 : 0.75);
      if (!low && pal === "lightning" && n >= 3) { /* jagged micro-forks off the ribbon */
        ctx.globalAlpha = 0.8; ctx.strokeStyle = PP.core; ctx.lineWidth = Math.max(1, s * 0.018); ctx.beginPath();
        for (k = 1; k < n - 1; k += 2) { var sg = (k % 4 === 1 ? 1 : -1); ctx.moveTo(xs[k], ys[k]); ctx.lineTo(xs[k] + sg * R * 0.9 + (xs[k] - xs[k - 1]) * 0.2, ys[k] - R * 0.7 * sg); ctx.lineTo(xs[k] + sg * R * 1.3, ys[k] - R * 1.3 * sg + R * 0.3); }
        ctx.stroke();
      }
      ctx.restore(); stats.trails++;
    }
    if (!headToo) { /* dark under-outline for heads drawn by ABSkillFx / legacy replacement below */
      if (stampKind !== "skip") {
        ctx.save(); ctx.globalAlpha = 0.7; ctx.fillStyle = "#0b0807"; ctx.beginPath(); ctx.ellipse(hx, hy, R * 2.1, R * 1.45, screenAng(g, b), 0, TAU); ctx.fill(); ctx.restore(); stats.outlines++;
      }
    }
    return { hx: hx, hy: hy, R: R };
  }
  function drawHead(ctx, g, s, b, rec, pos) {
    var pal = rec.look || rec.pal, kind = HEAD[pal] || HEAD[rec.pal], st = headStamp(pal, kind), ang = screenAng(g, b);
    var R = pos.R * 1.15, sc = R / st.__unit, low = lowFx();
    if (!low) { var gl = glowStamp(pal); ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.55; ctx.drawImage(gl, pos.hx - R * 3, pos.hy - R * 3, R * 6, R * 6); ctx.restore(); }
    ctx.save(); ctx.translate(pos.hx, pos.hy); ctx.rotate(ang); ctx.scale(sc, sc);
    if (kind === "orb") ctx.rotate(now() * 3 % TAU);
    ctx.drawImage(st, -st.__ax, -st.__ay); ctx.restore();
    stats.legacyDrawn++; stats.byPal[pal]++;
  }
  function isArt(b) { return b.fx === "cinder_spark" || b.fx === "bell_note"; }
  function skillFxOwns(b) { try { return !!(b.fx && root.ABSkillFx && ABSkillFx.on && ABSkillFx.on()); } catch (e) { return false; } }

  function under(ctx, g, s, st) {
    if (!enabled() || !st || !st.player || !g) return;
    var t0 = performance.now();
    try {
      scan(st); stats.frames++;
      var L = 0; try { if (root.ASHBOUND_DATA && ASHBOUND_DATA.camera && (ASHBOUND_DATA.camera.mode || "iso") === "iso" && !/[?&]flat=/.test(location.search || "")) { var I = ASHBOUND_DATA.camera.iso || {}, pd = (I.pitchDeg != null ? I.pitchDeg : 35) * Math.PI / 180; L = s * (I.projectileLift != null ? I.projectileLift : 0.4) * Math.cos(pd); } } catch (e) {}
      under.L = L;
      var ps = st.projectiles || [];
      for (var i = 0; i < ps.length; i++) {
        var b = ps[i]; if (!b) continue;
        var rec = TR && TR.get(b); if (!rec) continue;
        var owned = skillFxOwns(b);
        var pos = drawTrailAndOutline(ctx, g, s, b, rec, L, !owned, isArt(b) ? "skip" : null);
        if (!owned) drawHead(ctx, g, s, b, rec, pos);
      }
    } catch (e) { stats.errors++; if (stats.errors < 4 && root.console) console.warn("skillvfx under", e); try { ctx.restore(); } catch (_) {} }
    stats.lastMs = performance.now() - t0;
  }
  function handles(b) { return enabled() && !!b && !skillFxOwns(b); }

  function air(ctx, g, s, st, lift) {
    if (!enabled() || !st || !st.player || !g) return;
    useClock(st); var t0 = performance.now(), t = now(), low = lowFx();
    try {
      var L = lift || 0, ps = st.projectiles || [], i, b;
      for (i = 0; i < ps.length; i++) {
        b = ps[i]; if (!b || !skillFxOwns(b)) continue;
        var rec = TR && TR.get(b); if (!rec) continue;
        rec.pal = rec.pal || projPal(b); rec.look = lookPal(b, rec.pal);
        if (b.fx === "bell_note") { stats.projDrawn++; stats.byPal[rec.pal]++; continue; }
        var pos = drawTrailAndOutline(ctx, g, s, b, rec, L, false, isArt(b) ? "skip" : null);
        if (!isArt(b)) {
          var pal = rec.look || rec.pal, stp = headStamp(pal, HEAD[pal] || HEAD[rec.pal]), ang = screenAng(g, b), R = pos.R * 1.05, sc = R / stp.__unit;
          ctx.save(); ctx.translate(pos.hx, pos.hy); ctx.rotate(ang); ctx.scale(sc, sc); ctx.globalAlpha = 0.92; ctx.drawImage(stp, -stp.__ax, -stp.__ay); ctx.restore();
        }
        stats.projDrawn++; stats.byPal[rec.pal]++;
      }
      /* cast flashes + melee crescent highlights */
      for (i = 0; i < FLASH.length; i++) {
        var f = FLASH[i]; if (!f.on) continue;
        var u = (t - f.t0) / f.dur; if (u < 0 || u >= 1) { f.on = false; continue; }
        var P = g(f.x, f.y), a = 1 - u;
        if (f.kind === "slash") {
          var cs = crescentStamp(f.pal), px = g(f.x + Math.cos(f.ang), f.y + Math.sin(f.ang)), sa = Math.atan2(px.y - P.y, px.x - P.x);
          var size = s * 1.55 * f.k * (0.9 + 0.15 * u);
          ctx.save(); ctx.translate(P.x, P.y - s * 0.45); ctx.rotate(sa); ctx.globalAlpha = a * (low ? 0.55 : 0.85);
          ctx.drawImage(cs, -size / 2, -size / 2, size, size); ctx.restore();
        } else {
          var fs = flashStamp(f.pal), pa = g(f.x + Math.cos(f.ang), f.y + Math.sin(f.ang)), fa = Math.atan2(pa.y - P.y, pa.x - P.x);
          var fw = s * 1.1 * f.k * (0.8 + 0.4 * u);
          ctx.save(); ctx.translate(P.x, P.y - L - s * 0.35); ctx.rotate(fa); ctx.globalAlpha = a * 0.9;
          ctx.drawImage(fs, -fw * 0.3, -fw / 3, fw, fw * 2 / 3); ctx.restore();
        }
      }
      /* impact bursts */
      for (i = 0; i < BURST.length; i++) {
        var m = BURST[i]; if (!m.on) continue;
        var v = (t - m.t0) / m.dur; if (v < 0 || v >= 1) { m.on = false; continue; }
        if ((m.r418Skill === "salt_cut" || m.r418Skill === "miasma") && root.ABSkillFx && ABSkillFx.r418ArtOn && ABSkillFx.r418ArtOn()) continue; /* r418: Salt Cut and Miasma painted art replaces their impact starbursts */
        if (m.r418Skill && root.ABSkillFx && ABSkillFx.r419Hides && ABSkillFx.r419Hides(m.r418Skill)) continue;
        if ((m.r418Skill === "kiln_hook" || m.r418Skill === "coal_lance") && root.ABR422Fx && ABR422Fx.on && ABR422Fx.on()) continue; /* r422: painted chain and lance replace their impact starbursts */
        var Q = g(m.x, m.y), bs = burstStamp(m.pal), sz = s * (low ? 1.1 : 1.7) * m.k * (0.6 + 0.55 * v);
        var qa = g(m.x + Math.cos(m.ang), m.y + Math.sin(m.ang)), ba = Math.atan2(qa.y - Q.y, qa.x - Q.x);
        if (m.body && root.abEnemyLift) Q = { x: Q.x, y: Q.y - root.abEnemyLift(m.body, s) };
        ctx.save(); ctx.translate(Q.x, Q.y - s * 0.4); ctx.rotate(ba + Math.PI); ctx.globalAlpha = (1 - v) * 0.95;
        /* directional: stretch along the hit direction */
        ctx.scale(1.15, 0.85);
        ctx.drawImage(bs, -sz / 2, -sz / 2, sz, sz); ctx.restore();
        if (!low) {
          var fl = fleckStamp(m.pal), nf = 3;
          for (var k = 0; k < nf; k++) {
            var aa = m.seed + k * 2.1 + ba + Math.PI, dd = s * (0.25 + 0.55 * v) * m.k;
            ctx.save(); ctx.globalAlpha = (1 - v) * 0.8;
            ctx.drawImage(fl, Q.x + Math.cos(aa) * dd - 3, Q.y - s * 0.4 + Math.sin(aa) * dd * 0.6 - (m.pal === "poison" ? v * s * 0.3 : 0) - 3, 6, 6); ctx.restore();
          }
        }
      }
    } catch (e) { stats.errors++; if (stats.errors < 4 && root.console) console.warn("skillvfx air", e); try { ctx.restore(); } catch (_) {} }
    stats.lastMs += performance.now() - t0;
    /* r418: draw painted swings with the melee highlights, above the generic impact flashes. */
    if (root.ABSkillFx && ABSkillFx.r418Late) ABSkillFx.r418Late(ctx, g, s, st);
    /* r422: painted Kiln Hook chain and Coal Lance, in the later pass above characters. */
    if (root.ABR422Fx && ABR422Fx.late) { try { ABR422Fx.late(ctx, g, s, st); } catch (e422) { stats.errors++; } }
  }

  function ground(ctx, g, s, st) {
    if (!enabled() || !st || !g || !SCAR.length) return;
    useClock(st); var t = now(), a0 = ctx.globalAlpha, op0 = ctx.globalCompositeOperation;
    try {
      for (var i = 0; i < SCAR.length; i++) {
        var m = SCAR[i]; if (!m.on || m.world !== st.world) continue;
        var u = (t - m.t0) / m.dur; if (u < 0 || u >= 1) { m.on = false; continue; }
        var P = g(m.x, m.y), st2 = scarStamp(m.pal), sz = s * 1.15 * m.k;
        ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = a0 * (1 - u * u) * 0.9;
        ctx.drawImage(st2, P.x - sz / 2, P.y - sz / 2, sz, sz); stats.scarsDrawn++;
      }
    } catch (e) { stats.errors++; }
    ctx.globalAlpha = a0; ctx.globalCompositeOperation = op0;
  }

  function live(arr) { var n = 0; for (var i = 0; i < arr.length; i++) if (arr[i].on) n++; return n; }
  root.ABSkillVfx = {
    under: under, air: air, ground: ground, handles: handles, onHit: onHit,
    palettes: function () { return JSON.parse(JSON.stringify(PAL)); },
    projPal: projPal, lowFx: lowFx,
    stats: function () {
      var o = {}, k; for (k in stats) o[k] = stats[k];
      o.byPal = Object.assign({}, stats.byPal); o.castByPal = Object.assign({}, stats.castByPal); o.hitByPal = Object.assign({}, stats.hitByPal);
      o.cached = Object.keys(CACHE).length; o.liveBursts = live(BURST); o.liveScars = live(SCAR); o.liveFlashes = live(FLASH);
      o.poolBursts = BURST.length; o.poolScars = SCAR.length; o.poolFlashes = FLASH.length; o.low = lowFx();
      o.caps = lowFx() ? { burst: CAP.burstLow, scar: CAP.scarLow, flash: CAP.flashLow } : { burst: CAP.burst, scar: CAP.scar, flash: CAP.flash };
      return o;
    },
    resetStats: function () { for (var k in stats) if (typeof stats[k] === "number") stats[k] = 0; stats.byPal = { fire: 0, cold: 0, lightning: 0, poison: 0, phys: 0 }; stats.castByPal = { fire: 0, cold: 0, lightning: 0, poison: 0, phys: 0 }; stats.hitByPal = { fire: 0, cold: 0, lightning: 0, poison: 0, phys: 0 }; }
  };
  /* prewarm stamps while idle so the first cast never bakes mid-fight */
  var warm = function () { try { for (var p in PAL) { glowStamp(p); headStamp(p, HEAD[p]); burstStamp(p); flashStamp(p); crescentStamp(p); scarStamp(p); fleckStamp(p); } } catch (e) {} };
  if (root.requestIdleCallback) root.requestIdleCallback(warm, { timeout: 3000 }); else setTimeout(warm, 1500);
})(typeof window !== "undefined" ? window : self);
