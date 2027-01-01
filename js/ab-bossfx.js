// v94b TTPC-237: Spectacular Act & Ember Rift Boss Visuals
// Cached offscreen painted boss aura rings, phase-shift escalation (60% / 30% HP),
// crisp painted boss ground telegraph decals, weighty impact shockwaves & floor scars,
// and memorable boss defeat bursts. 0 per-frame re-bakes; respects LOW_FX & reduced motion.
(function (root) {
  "use strict";

  var THEMES = {
    veyra: {
      name: "kiln",
      primary: "22,224,122",
      hot: "255,212,72",
      secondary: "255,168,38",
      deep: "12,92,56",
      rim: "#3dff9e",
      scar: "#0b281c",
      scarRim: "42,238,142",
      barA: "#0fa85c",
      barB: "#ffd24a",
      element: "fire"
    },
    morra: {
      name: "silt",
      primary: "0,229,204",
      hot: "204,255,255",
      secondary: "56,214,255",
      deep: "8,78,102",
      rim: "#3cf5ff",
      scar: "#062530",
      scarRim: "48,236,248",
      barA: "#0098b8",
      barB: "#4efce8",
      element: "cold"
    },
    sallow: {
      name: "blight",
      primary: "180,76,255",
      hot: "255,232,120",
      secondary: "255,212,68",
      deep: "64,20,112",
      rim: "#d67cff",
      scar: "#1e0d33",
      scarRim: "255,214,82",
      barA: "#8a2be2",
      barB: "#ffda4f",
      element: "poison"
    },
    mael: {
      name: "unbanked",
      primary: "255,42,75",
      hot: "255,214,88",
      secondary: "194,77,255",
      deep: "110,10,32",
      rim: "#ff4d6d",
      scar: "#260812",
      scarRim: "255,196,64",
      barA: "#d9163a",
      barB: "#ffd24a",
      element: "fire"
    },
    cinder_maw: {
      name: "maw",
      primary: "255,112,32",
      hot: "255,228,132",
      deep: "116,24,8",
      rim: "#ff8832",
      scar: "#1e0804",
      scarRim: "255,128,44",
      barA: "#d43612",
      barB: "#ff9e38",
      element: "fire"
    },
    bell_warden: {
      name: "bell",
      primary: "255,204,72",
      hot: "255,248,200",
      deep: "44,68,120",
      rim: "#ffd85c",
      scar: "#10182b",
      scarRim: "255,210,88",
      barA: "#3d68b8",
      barB: "#ffe066",
      element: "cold"
    },
    unbanked_shade: {
      name: "shade",
      primary: "196,120,255",
      hot: "242,222,255",
      deep: "56,22,110",
      rim: "#d69eff",
      scar: "#160a28",
      scarRim: "200,136,255",
      barA: "#6e32d4",
      barB: "#dcb8ff",
      element: "void"
    }
  };

  function syncThemeFromData(id) {
    var bp = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.bossPhases && root.ASHBOUND_DATA.bossPhases.bosses) && root.ASHBOUND_DATA.bossPhases.bosses[id];
    if (!bp || !bp.palette || !THEMES[id]) return;
    var p = bp.palette, t = THEMES[id];
    if (p.primary) t.primary = p.primary;
    if (p.hot) t.hot = p.hot;
    if (p.secondary) t.secondary = p.secondary;
    if (p.deep) t.deep = p.deep;
    if (p.rim) t.rim = p.rim;
    if (p.scar) t.scar = p.scar;
    if (p.scarRim) t.scarRim = p.scarRim;
    if (p.barA) t.barA = p.barA;
    if (p.barB) t.barB = p.barB;
  }

  var DEFAULT_THEME = THEMES.mael;

  var auraCache = new Map();       // key: themeName + "|p" + phase -> offscreen canvas
  var teleStampCache = new Map();  // key: themeName -> offscreen rune perimeter canvas
  var grainPatternTex = null;
  var grainPattern = null;

  var bossPhases = new WeakMap();  // ent -> { phase: 1|2|3, shiftAt: number }
  var scars = [];                  // { x, y, r, angle, cone, len, width, type, t0, life, theme, seed, world }
  var waves = [];                  // { x, y, rMax, t0, dur, theme, rings, pillar, world, seed }
  var sparks = [];                 // { x, y, vx, vy, vz, z, t0, dur, color, size, world }
  var edgePulse = { t0: -99, dur: 0.75, rgb: "255,150,64", peak: 0.28 };

  var S = {
    auraBakes: 0,
    telegraphStampBakes: 0,
    underDraws: 0,
    overDraws: 0,
    telegraphDraws: 0,
    groundScarDraws: 0,
    shockwaveDraws: 0,
    defeatBursts: 0,
    phaseShifts: 0,
    overlayDraws: 0,
    activePhases: {}
  };

  function hashN(a, b) {
    var h = (a * 374761393 + b * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function lowFx() {
    var C = root.ASHBOUND_CONFIG || {};
    if (C.LOW_FX) return true;
    var st = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.settings;
    if (st && (st.gfx === "low" || st.particles === "low" || st.particles === "off" || st.reducedMotion)) return true;
    try {
      if (root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
    } catch (_) {}
    return false;
  }

  function themeFor(entOrId) {
    if (!entOrId) return DEFAULT_THEME;
    if (typeof entOrId === "string") {
      if (THEMES[entOrId]) { syncThemeFromData(entOrId); return THEMES[entOrId]; }
      if (entOrId === "maw") return THEMES.cinder_maw;
      if (entOrId === "bell") return THEMES.bell_warden;
      if (entOrId === "shade") return THEMES.unbanked_shade;
      return DEFAULT_THEME;
    }
    var id = entOrId.defId || entOrId.bossId || "";
    if (THEMES[id]) { syncThemeFromData(id); return THEMES[id]; }
    var sig = entOrId.riftSig || "";
    if (sig === "maw") return THEMES.cinder_maw;
    if (sig === "bell") return THEMES.bell_warden;
    if (sig === "shade") return THEMES.unbanked_shade;
    if (entOrId.color) {
      var c = String(entOrId.color).toLowerCase();
      if (c.indexOf("186") >= 0 || c.indexOf("b794") >= 0 || c.indexOf("3a3050") >= 0) return THEMES.unbanked_shade;
      if (c.indexOf("240,196") >= 0 || c.indexOf("e0b15a") >= 0) return THEMES.bell_warden;
      if (c.indexOf("7fd1") >= 0 || c.indexOf("1d3a40") >= 0) return THEMES.morra;
      if (c.indexOf("c6e0") >= 0) return THEMES.sallow;
    }
    return DEFAULT_THEME;
  }

  function phaseOf(ent) {
    if (!ent || !ent.maxHp) return 1;
    var pct = Math.max(0, Math.min(1, (ent.hp || 0) / Math.max(1, ent.maxHp)));
    var id = ent.defId || ent.bossId || "";
    var bp = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.bossPhases && root.ASHBOUND_DATA.bossPhases.bosses) && root.ASHBOUND_DATA.bossPhases.bosses[id];
    if (bp && Array.isArray(bp.phases) && bp.phases.length) {
      if (bp.fullBarPhases) {
        return Math.max(1, Math.min(bp.phases.length, ent.bossPhase || 1));
      }
      // Phases ordered 1..N with descending minHpPct (e.g. [0.70, 0.40, 0.0] or [0.50, 0.0])
      for (var i = bp.phases.length - 1; i >= 0; i--) {
        if (i === 0) return bp.phases[0].phase || 1;
        var prevThresh = bp.phases[i - 1].minHpPct;
        if (pct <= prevThresh) return bp.phases[i].phase || (i + 1);
      }
      return 1;
    }
    if (id === "veyra" || id === "morra" || id === "sallow") {
      return pct <= 0.50 ? 2 : 1;
    }
    if (id === "mael") {
      if (pct <= 0.40) return 3;
      if (pct <= 0.70) return 2;
      return 1;
    }
    if (pct <= 0.30) return 3;
    if (pct <= 0.60) return 2;
    return 1;
  }

  // ---- Offscreen painted caches (baked ONCE per theme/phase, 0 per-frame re-bakes) ----
  function getAuraCanvas(theme, phase) {
    var key = theme.name + "|p" + phase;
    var cached = auraCache.get(key);
    if (cached) return cached;

    var sz = 256, cx = sz / 2, cy = sz / 2, R = 104;
    var cv = document.createElement("canvas");
    cv.width = sz;
    cv.height = sz;
    var x = cv.getContext("2d");

    // 1) Soft dark-fantasy ground wash so rune lines pop on bright OR dark tiles
    var bg = x.createRadialGradient(cx, cy, R * 0.18, cx, cy, R * 1.15);
    bg.addColorStop(0, "rgba(" + theme.deep + "," + (phase >= 3 ? 0.42 : phase === 2 ? 0.32 : 0.22) + ")");
    bg.addColorStop(0.68, "rgba(" + theme.primary + "," + (phase >= 3 ? 0.22 : phase === 2 ? 0.15 : 0.09) + ")");
    bg.addColorStop(1, "rgba(" + theme.primary + ",0)");
    x.fillStyle = bg;
    x.beginPath();
    x.arc(cx, cy, R * 1.15, 0, Math.PI * 2);
    x.fill();

    // 2) Outer soot underline for crisp contrast
    x.strokeStyle = "rgba(10,5,4,0.68)";
    x.lineWidth = phase >= 3 ? 7 : 5.5;
    x.beginPath();
    x.arc(cx, cy, R * 0.92, 0, Math.PI * 2);
    x.stroke();

    // 3) Outer glowing elemental ring
    x.strokeStyle = "rgba(" + theme.primary + "," + (phase >= 3 ? 0.92 : phase === 2 ? 0.78 : 0.56) + ")";
    x.lineWidth = phase >= 3 ? 3.4 : phase === 2 ? 2.6 : 2.0;
    x.beginPath();
    x.arc(cx, cy, R * 0.92, 0, Math.PI * 2);
    x.stroke();

    // 4) Inner rune ring + painted glyph ticks
    var innerR = R * 0.72;
    x.strokeStyle = "rgba(" + theme.hot + "," + (phase >= 3 ? 0.65 : phase === 2 ? 0.48 : 0.30) + ")";
    x.lineWidth = phase >= 3 ? 2.0 : 1.4;
    x.setLineDash(phase === 1 ? [10, 8] : phase === 2 ? [14, 6] : [18, 4]);
    x.beginPath();
    x.arc(cx, cy, innerR, 0, Math.PI * 2);
    x.stroke();
    x.setLineDash([]);

    // 5) Geometric rune ticks & arcane sigil nodes between inner and outer rings
    var ticks = phase >= 3 ? 16 : phase === 2 ? 12 : 8;
    for (var i = 0; i < ticks; i++) {
      var a = (i / ticks) * Math.PI * 2;
      var ca = Math.cos(a), sa = Math.sin(a);
      var major = (i % 2 === 0);
      x.strokeStyle = major
        ? "rgba(" + theme.hot + "," + (phase >= 3 ? 0.88 : phase === 2 ? 0.68 : 0.48) + ")"
        : "rgba(" + theme.primary + "," + (phase >= 3 ? 0.72 : 0.48) + ")";
      x.lineWidth = major ? 2.4 : 1.5;
      x.beginPath();
      x.moveTo(cx + ca * (innerR + 2), cy + sa * (innerR + 2));
      x.lineTo(cx + ca * (R * 0.90), cy + sa * (R * 0.90));
      x.stroke();

      // Small rune diamond at major cardinal/ordinal points
      if (major) {
        var rm = (innerR + R * 0.91) * 0.5;
        var dx = cx + ca * rm, dy = cy + sa * rm;
        x.fillStyle = "rgba(" + theme.hot + "," + (phase >= 3 ? 0.92 : 0.66) + ")";
        x.beginPath();
        x.arc(dx, dy, phase >= 3 ? 3.4 : 2.5, 0, Math.PI * 2);
        x.fill();
      }
    }

    // 6) Phase 2 & 3 inner sigil geometry (inscribed star/octagon)
    if (phase >= 2) {
      var pts = phase >= 3 ? 8 : 6;
      x.strokeStyle = "rgba(" + theme.primary + "," + (phase >= 3 ? 0.52 : 0.32) + ")";
      x.lineWidth = 1.6;
      x.beginPath();
      for (var p = 0; p <= pts; p++) {
        var pa = (p / pts) * Math.PI * 2;
        var pr = (p % 2 === 0) ? innerR * 0.94 : innerR * 0.58;
        var px = cx + Math.cos(pa) * pr, py = cy + Math.sin(pa) * pr;
        if (p === 0) x.moveTo(px, py); else x.lineTo(px, py);
      }
      x.closePath();
      x.stroke();
    }

    auraCache.set(key, cv);
    S.auraBakes++;
    return cv;
  }

  function getTelegraphStamp(theme) {
    var key = theme.name;
    var cached = teleStampCache.get(key);
    if (cached) return cached;

    var sz = 256, cx = sz / 2, cy = sz / 2, R = 112;
    var cv = document.createElement("canvas");
    cv.width = sz;
    cv.height = sz;
    var x = cv.getContext("2d");

    // Dark outer vignette rim for unmistakable contrast on any floor
    x.strokeStyle = "rgba(8,4,3,0.78)";
    x.lineWidth = 9;
    x.beginPath();
    x.arc(cx, cy, R, 0, Math.PI * 2);
    x.stroke();

    // Inner soft glow halo
    var g = x.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
    g.addColorStop(0, "rgba(" + theme.primary + ",0)");
    g.addColorStop(0.82, "rgba(" + theme.primary + ",0.16)");
    g.addColorStop(1, "rgba(" + theme.hot + ",0.46)");
    x.fillStyle = g;
    x.beginPath();
    x.arc(cx, cy, R, 0, Math.PI * 2);
    x.fill();

    // Crisp outer rune perimeter
    x.strokeStyle = "rgba(" + theme.primary + ",0.96)";
    x.lineWidth = 3.4;
    x.beginPath();
    x.arc(cx, cy, R, 0, Math.PI * 2);
    x.stroke();

    // Fine hot inner edge
    x.strokeStyle = "rgba(" + theme.hot + ",0.85)";
    x.lineWidth = 1.4;
    x.beginPath();
    x.arc(cx, cy, R - 3.5, 0, Math.PI * 2);
    x.stroke();

    // 24 sharp rune notches around the perimeter
    for (var i = 0; i < 24; i++) {
      var a = (i / 24) * Math.PI * 2;
      var maj = (i % 3 === 0);
      var r0 = maj ? R - 13 : R - 7;
      x.strokeStyle = maj ? "rgba(" + theme.hot + ",0.92)" : "rgba(" + theme.primary + ",0.72)";
      x.lineWidth = maj ? 2.2 : 1.3;
      x.beginPath();
      x.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      x.lineTo(cx + Math.cos(a) * (R - 1), cy + Math.sin(a) * (R - 1));
      x.stroke();
    }

    teleStampCache.set(key, cv);
    S.telegraphStampBakes++;
    return cv;
  }

  function getGrainPattern(ctx) {
    if (grainPattern) return grainPattern;
    if (!grainPatternTex) {
      var n = 96, cv = document.createElement("canvas");
      cv.width = cv.height = n;
      var x = cv.getContext("2d");
      for (var i = 0; i < 180; i++) {
        var gx = hashN(i, 1) * n, gy = hashN(i, 2) * n;
        var r = 0.8 + hashN(i, 3) * 3.4;
        var al = 0.06 + hashN(i, 4) * 0.14;
        x.fillStyle = (i % 3 === 0) ? "rgba(255,224,168," + al.toFixed(3) + ")" : "rgba(18,8,5," + al.toFixed(3) + ")";
        x.beginPath();
        x.arc(gx, gy, r, 0, Math.PI * 2);
        x.fill();
      }
      grainPatternTex = cv;
    }
    try { grainPattern = ctx.createPattern(grainPatternTex, "repeat"); } catch (_) { grainPattern = null; }
    return grainPattern;
  }

  // ---- Phase-shift tracking & triggers ----
  function checkPhase(ent, st) {
    if (!ent || ent.dead) return 1;
    var cur = phaseOf(ent);
    var rec = bossPhases.get(ent);
    var now = (st && st.time) || (performance.now() / 1000);
    if (!rec) {
      rec = { phase: cur, shiftAt: -99 };
      bossPhases.set(ent, rec);
      S.activePhases[ent.defId || ent.uid || "boss"] = cur;
      return cur;
    }
    if (cur > rec.phase) {
      rec.phase = cur;
      rec.shiftAt = now;
      S.phaseShifts++;
      S.activePhases[ent.defId || ent.uid || "boss"] = cur;
      var th = themeFor(ent);
      triggerShockwave(st, ent.x, ent.y, cur >= 3 ? 3.4 : 2.6, 0.72, th, cur >= 3 ? 3 : 2, false);
      spawnSparks(st, ent.x, ent.y, lowFx() ? 8 : (cur >= 3 ? 24 : 16), th, 1.4);
      if (!lowFx()) {
        edgePulse.t0 = now;
        edgePulse.dur = cur >= 3 ? 0.95 : 0.7;
        edgePulse.rgb = th.primary;
        edgePulse.peak = cur >= 3 ? 0.30 : 0.22;
      }
    } else if (cur < rec.phase) {
      // Boss healed / reset
      rec.phase = cur;
      S.activePhases[ent.defId || ent.uid || "boss"] = cur;
    }
    return rec.phase;
  }

  function triggerShockwave(st, x, y, rMax, dur, theme, rings, pillar) {
    var now = (st && st.time) || (performance.now() / 1000);
    waves.push({
      x: x, y: y, rMax: rMax || 2.6,
      t0: now, dur: dur || 0.65,
      theme: theme || DEFAULT_THEME,
      rings: rings || 2,
      pillar: !!pillar,
      world: st && st.world,
      seed: (x * 17.3 + y * 11.1) % 6.28
    });
    if (waves.length > 24) waves.shift();
  }

  function spawnSparks(st, x, y, count, theme, speedMul) {
    var now = (st && st.time) || (performance.now() / 1000);
    var sp = speedMul || 1;
    for (var i = 0; i < count; i++) {
      var a = (i / Math.max(1, count)) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      var v = (1.1 + Math.random() * 2.4) * sp;
      sparks.push({
        x: x + Math.cos(a) * 0.22,
        y: y + Math.sin(a) * 0.22,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        z: 0.15 + Math.random() * 0.35,
        vz: (1.4 + Math.random() * 2.2) * sp,
        t0: now,
        dur: 0.45 + Math.random() * 0.45,
        color: (i % 2 === 0) ? ("rgb(" + theme.hot + ")") : ("rgb(" + theme.primary + ")"),
        size: 1.8 + Math.random() * 2.2,
        world: st && st.world
      });
    }
    if (sparks.length > 96) sparks.splice(0, sparks.length - 96);
  }

  // ---- 1) Boss under-sprite: deep dual-layer contact shadow + cached rune aura + elemental back-halo ----
  function drawUnder(ctx, ent, tilePx, sizePx, st) {
    if (!ent || !ent.boss) return;
    var now = (st && st.time) || (performance.now() / 1000);
    var th = themeFor(ent);
    var phase = checkPhase(ent, st);
    var low = lowFx();

    // Heavy deep dual-layer contact shadow for towering boss grounding
    var sw = Math.max(sizePx * 0.52, tilePx * (ent.riftSig ? 1.15 : 0.96));
    var sh = sw * 0.35;
    ctx.save();
    var sg = ctx.createRadialGradient(0, 6, sw * 0.12, 0, 6, sw);
    sg.addColorStop(0, "rgba(0,0,0,0.68)");
    sg.addColorStop(0.55, "rgba(0,0,0,0.42)");
    sg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.ellipse(0, 6, sw * 1.18, sh * 1.18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(0,0,0,0.62)";
    ctx.beginPath();
    ctx.ellipse(0, 4, sw * 0.56, sh * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();

    if (!ent.dead) {
      // Cached offscreen painted rune aura ring (flattened to isometric ground plane, rotating smoothly)
      var auraCv = getAuraCanvas(th, phase);
      var pulse = low ? 1 : (1 + Math.sin(now * (2.2 + phase * 1.1)) * (0.03 + phase * 0.015));
      var auraW = tilePx * (ent.riftSig ? 2.85 : ent.defId === "mael" ? 2.75 : 2.45) * pulse;
      var auraH = auraW * 0.44;

      ctx.save();
      ctx.translate(0, 4);
      ctx.scale(1, auraH / auraW);
      ctx.rotate(now * (0.18 + phase * 0.12) * (ent.riftSig === "shade" ? -1 : 1));
      ctx.globalAlpha = (phase >= 3 ? 0.94 : phase === 2 ? 0.84 : 0.72);
      ctx.drawImage(auraCv, -auraW / 2, -auraW / 2, auraW, auraW);
      ctx.restore();

      // Layered elemental back-halo / rim-light behind the towering boss silhouette
      var haloR = sizePx * (0.64 + phase * 0.06);
      var haloY = -sizePx * 0.42;
      var hg = ctx.createRadialGradient(0, haloY, haloR * 0.15, 0, haloY, haloR);
      hg.addColorStop(0, "rgba(" + th.hot + "," + (phase >= 3 ? 0.30 : phase === 2 ? 0.22 : 0.14) + ")");
      hg.addColorStop(0.55, "rgba(" + th.primary + "," + (phase >= 3 ? 0.22 : phase === 2 ? 0.15 : 0.08) + ")");
      hg.addColorStop(1, "rgba(" + th.primary + ",0)");
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(0, haloY, haloR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    S.underDraws++;
  }

  // ---- 2) Boss over-sprite: rising phase motes & rim-light sparks ----
  function drawOver(ctx, ent, tilePx, sizePx, st) {
    if (!ent || !ent.boss || ent.dead) return;
    var low = lowFx();
    var now = (st && st.time) || (performance.now() / 1000);
    var th = themeFor(ent);
    var phase = phaseOf(ent);
    var count = low ? (phase >= 2 ? 3 : 0) : (phase >= 3 ? 12 : phase === 2 ? 8 : 4);
    if (count <= 0) { S.overDraws++; return; }

    ctx.save();
    var spread = tilePx * (ent.riftSig ? 0.95 : 0.82);
    var height = sizePx * 1.05;
    for (var i = 0; i < count; i++) {
      var seed = hashN(i + 17, ent.uid ? String(ent.uid).length : 3);
      var spd = 0.45 + phase * 0.18 + seed * 0.35;
      var ph = ((now * spd + i * 0.23 + seed * 2.1) % 1 + 1) % 1;
      var ang = now * (0.9 + phase * 0.35) + i * (Math.PI * 2 / count);
      var px = Math.cos(ang) * spread * (0.55 + 0.45 * (1 - ph * 0.5));
      var py = 4 - ph * height + Math.sin(ang * 1.6) * 6;
      var al = Math.sin(ph * Math.PI) * (phase >= 3 ? 0.92 : 0.75);
      var r = (1.5 + (i % 3) * 0.75) * (phase >= 3 ? 1.2 : 1.0);
      ctx.globalAlpha = al;
      ctx.fillStyle = (i % 2 === 0) ? ("rgb(" + th.hot + ")") : ("rgb(" + th.primary + ")");
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    S.overDraws++;
  }

  // ---- 3) Vibrant painterly boss ground telegraph VFX (circle / cone / line / ring / sweep) ----
  function traceLane(ctx, x0, x1, w2, capR) {
    var r = Math.min(capR, w2, Math.max(2, (x1 - x0) * 0.45));
    ctx.beginPath();
    ctx.moveTo(x0 + r, -w2);
    ctx.lineTo(x1 - r, -w2);
    ctx.quadraticCurveTo(x1, -w2, x1, -w2 + r);
    ctx.lineTo(x1, w2 - r);
    ctx.quadraticCurveTo(x1, w2, x1 - r, w2);
    ctx.lineTo(x0 + r, w2);
    ctx.quadraticCurveTo(x0, w2, x0, w2 - r);
    ctx.lineTo(x0, -w2 + r);
    ctx.quadraticCurveTo(x0, -w2, x0 + r, -w2);
    ctx.closePath();
  }

  function telegraph(ctx, t, G, s, time) {
    if (!t || (t.type !== "circle" && t.type !== "cone" && t.type !== "line" && t.type !== "ring" && t.type !== "sweep")) return false;
    var o = G(t.x, t.y);
    var prog = t.max ? Math.max(0, Math.min(1, 1 - t.t / t.max)) : 0.5;
    var baseTh = themeFor(t.bossId || t.src || t);
    var th = t.rgb ? Object.assign({}, baseTh, { primary: t.rgb, scarRim: t.rgb, hot: t.hotRgb || baseTh.hot }) : baseTh;
    var low = lowFx();
    var urgent = prog > 0.72 ? (0.5 + 0.5 * Math.sin(time * 26)) : 0;

    ctx.save();
    ctx.translate(o.x, o.y);

    if (t.type === "circle") {
      var R = (t.radius || 2.0) * s;

      // 1) Soft outer dark scorch halo so fiery glow pops on bright or dark floors
      var sh = ctx.createRadialGradient(0, 0, R * 0.72, 0, 0, R * 1.16);
      sh.addColorStop(0, "rgba(10,4,2,0)");
      sh.addColorStop(0.7, "rgba(10,4,2,0.44)");
      sh.addColorStop(1, "rgba(10,4,2,0)");
      ctx.fillStyle = sh;
      ctx.beginPath(); ctx.arc(0, 0, R * 1.16, 0, Math.PI * 2); ctx.fill();

      // 2) Rich vibrant molten-ember radial wash
      var bg = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
      bg.addColorStop(0, "rgba(" + th.deep + ",0.16)");
      bg.addColorStop(0.58, "rgba(" + th.primary + ",0.14)");
      bg.addColorStop(0.88, "rgba(" + th.primary + ",0.30)");
      bg.addColorStop(1, "rgba(" + th.hot + ",0.46)");
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();

      // 3) Painted grain texture inside circle
      var pat = getGrainPattern(ctx);
      if (pat) {
        ctx.save();
        ctx.globalAlpha = 0.26 * (0.6 + 0.4 * prog);
        ctx.fillStyle = pat;
        ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }

      // 4) Expanding fiery shockwave fill with bright molten leading edge
      var Ri = Math.max(R * 0.08, R * prog);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      var fg = ctx.createRadialGradient(0, 0, Math.max(0, Ri * 0.15), 0, 0, Ri);
      fg.addColorStop(0, "rgba(" + th.primary + "," + (0.06 + 0.08 * prog).toFixed(3) + ")");
      fg.addColorStop(0.68, "rgba(" + th.primary + "," + (0.18 + 0.18 * prog).toFixed(3) + ")");
      fg.addColorStop(0.92, "rgba(" + th.hot + "," + (0.42 + 0.28 * prog).toFixed(3) + ")");
      fg.addColorStop(1, "rgba(255,250,220," + (0.55 + 0.30 * prog).toFixed(3) + ")");
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.arc(0, 0, Ri, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = "rgba(255,248,216," + (0.78 + 0.22 * prog).toFixed(3) + ")";
      ctx.lineWidth = Math.max(2.0, s * 0.05);
      ctx.beginPath(); ctx.arc(0, 0, Ri, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();

      // 5) Cached rotating ornate rune seal perimeter stamp
      var stamp = getTelegraphStamp(th);
      ctx.save();
      ctx.rotate(time * 0.42);
      ctx.globalAlpha = Math.min(1, 0.88 + 0.12 * urgent);
      var drawR = R * (128 / 112);
      ctx.drawImage(stamp, -drawR, -drawR, drawR * 2, drawR * 2);
      ctx.restore();

      // 6) Orbiting vibrant ember sparks around the perimeter
      if (!low) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        for (var ei = 0; ei < 8; ei++) {
          var ea = time * (1.2 + prog * 1.4) + ei * (Math.PI / 4);
          var er = R * (0.94 + 0.05 * Math.sin(time * 8 + ei * 2));
          var ex = Math.cos(ea) * er, ey = Math.sin(ea) * er;
          ctx.fillStyle = (ei % 2 === 0) ? ("rgba(" + th.hot + ",0.92)") : ("rgba(" + th.primary + ",0.85)");
          ctx.beginPath(); ctx.arc(ex, ey, Math.max(1.8, s * 0.045), 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }

      if (urgent > 0 && !low) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = "rgba(" + th.hot + "," + (0.52 * urgent).toFixed(3) + ")";
        ctx.lineWidth = Math.max(2.6, s * 0.075);
        ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    } else if (t.type === "cone") {
      var Rc = (t.range || 4.6) * s;
      var half = (t.cone || 0.85) / 2;
      ctx.rotate(t.angle || 0);

      // 1) Rich radial flame cone wash
      var cg = ctx.createRadialGradient(0, 0, 0, 0, 0, Rc);
      cg.addColorStop(0, "rgba(" + th.deep + ",0.34)");
      cg.addColorStop(0.55, "rgba(" + th.primary + ",0.22)");
      cg.addColorStop(0.88, "rgba(" + th.primary + ",0.38)");
      cg.addColorStop(1, "rgba(" + th.hot + ",0.52)");
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, Rc, -half, half); ctx.closePath(); ctx.fill();

      // 2) Expanding fiery wavefront inside cone
      var Rci = Math.max(Rc * 0.08, Rc * prog);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      var cfg = ctx.createRadialGradient(0, 0, 0, 0, 0, Rci);
      cfg.addColorStop(0, "rgba(" + th.hot + ",0.16)");
      cfg.addColorStop(0.72, "rgba(" + th.primary + "," + (0.28 + 0.24 * prog).toFixed(3) + ")");
      cfg.addColorStop(1, "rgba(255,246,210," + (0.65 + 0.28 * prog).toFixed(3) + ")");
      ctx.fillStyle = cfg;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, Rci, -half, half); ctx.closePath(); ctx.fill();

      ctx.strokeStyle = "rgba(255,250,224,0.95)";
      ctx.lineWidth = Math.max(2.2, s * 0.055);
      ctx.beginPath(); ctx.arc(0, 0, Rci, -half, half); ctx.stroke();
      ctx.restore();

      // 3) Soft dark scorch underline + glowing ember border + rune ticks
      ctx.lineJoin = "round";
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, Rc, -half, half); ctx.closePath();
      ctx.strokeStyle = "rgba(12,5,3,0.68)"; ctx.lineWidth = 6; ctx.stroke();
      ctx.strokeStyle = "rgba(" + th.primary + "," + Math.min(1, 0.90 + 0.10 * urgent).toFixed(3) + ")";
      ctx.lineWidth = 2.4; ctx.stroke();

      for (var k = 0; k <= 8; k++) {
        var ka = -half + (k / 8) * (half * 2);
        ctx.strokeStyle = "rgba(" + th.hot + ",0.90)";
        ctx.lineWidth = (k % 2 === 0) ? 2.2 : 1.3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ka) * (Rc - 10), Math.sin(ka) * (Rc - 10));
        ctx.lineTo(Math.cos(ka) * Rc, Math.sin(ka) * Rc);
        ctx.stroke();
      }
    } else if (t.type === "line") {
      var L = (t.len || 5) * s;
      var W2 = ((t.width || 1.1) * s) / 2;
      var capR = Math.min(W2 * 0.65, s * 0.45);
      ctx.rotate(t.angle || 0);

      // 1) Soft dark scorch outer halo (replaces harsh boxy black strokeRect)
      ctx.save();
      traceLane(ctx, -4, L + 4, W2 + 4, capR + 3);
      ctx.fillStyle = "rgba(10,4,2,0.42)";
      ctx.fill();
      ctx.restore();

      // 2) Rich layered molten-ember lane wash (clipped to rounded capsule)
      ctx.save();
      traceLane(ctx, 0, L, W2, capR);
      ctx.clip();

      var lg = ctx.createLinearGradient(0, -W2, 0, W2);
      lg.addColorStop(0, "rgba(" + th.primary + ",0.40)");
      lg.addColorStop(0.22, "rgba(" + th.deep + ",0.22)");
      lg.addColorStop(0.50, "rgba(" + th.primary + ",0.16)");
      lg.addColorStop(0.78, "rgba(" + th.deep + ",0.22)");
      lg.addColorStop(1, "rgba(" + th.primary + ",0.40)");
      ctx.fillStyle = lg;
      ctx.fillRect(0, -W2, L, W2 * 2);

      // Painted grain inside lane
      var lpat = getGrainPattern(ctx);
      if (lpat) {
        ctx.save();
        ctx.globalAlpha = 0.25 * (0.6 + 0.4 * prog);
        ctx.fillStyle = lpat;
        ctx.fillRect(0, -W2, L, W2 * 2);
        ctx.restore();
      }

      // 3) Animated flowing ember streaks rushing down the lunge lane
      if (!low) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        for (var si = 0; si < 5; si++) {
          var sy = ((si - 2) / 2.6) * W2;
          var sp = ((time * (1.8 + si * 0.22) + si * 0.31) % 1);
          var sx0 = sp * L * 1.15 - L * 0.15;
          var slen = L * (0.22 + 0.10 * (si % 2));
          var sg2 = ctx.createLinearGradient(sx0, sy, sx0 + slen, sy);
          sg2.addColorStop(0, "rgba(" + th.primary + ",0)");
          sg2.addColorStop(0.5, "rgba(" + th.hot + ",0.42)");
          sg2.addColorStop(1, "rgba(" + th.primary + ",0)");
          ctx.strokeStyle = sg2;
          ctx.lineWidth = Math.max(1.8, W2 * 0.12);
          ctx.beginPath(); ctx.moveTo(sx0, sy); ctx.lineTo(sx0 + slen, sy); ctx.stroke();
        }
        ctx.restore();
      }

      // 4) Expanding fiery charge wave sweeping cleanly from 0 -> Li
      var Li = Math.max(L * 0.06, L * prog);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      var lfg = ctx.createLinearGradient(Math.max(0, Li - L * 0.48), 0, Li, 0);
      lfg.addColorStop(0, "rgba(" + th.primary + ",0.08)");
      lfg.addColorStop(0.65, "rgba(" + th.primary + "," + (0.34 + 0.24 * prog).toFixed(3) + ")");
      lfg.addColorStop(0.92, "rgba(" + th.hot + "," + (0.58 + 0.28 * prog).toFixed(3) + ")");
      lfg.addColorStop(1, "rgba(255,252,224," + (0.72 + 0.25 * prog).toFixed(3) + ")");
      ctx.fillStyle = lfg;
      ctx.fillRect(0, -W2, Li, W2 * 2);

      // Curved molten-blade leading wavefront (looks like an impending slash, not a flat bar)
      ctx.strokeStyle = "rgba(255,250,220,0.96)";
      ctx.lineWidth = Math.max(2.6, s * 0.065);
      ctx.beginPath();
      ctx.moveTo(Math.max(0, Li - W2 * 0.26), -W2);
      ctx.quadraticCurveTo(Li + W2 * 0.22, 0, Math.max(0, Li - W2 * 0.26), W2);
      ctx.stroke();
      ctx.restore();

      // 5) Pulsing directional ember chevrons showing cleave direction
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      var chevCount = Math.max(2, Math.floor(L / (s * 1.35)));
      for (var ci2 = 0; ci2 < chevCount; ci2++) {
        var cx2 = ((ci2 + 0.5) / chevCount) * L;
        var ca2 = 0.28 + 0.42 * (0.5 + 0.5 * Math.sin(time * 10 - ci2 * 1.1));
        ctx.strokeStyle = "rgba(" + th.hot + "," + ca2.toFixed(3) + ")";
        ctx.lineWidth = Math.max(1.8, s * 0.045);
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(cx2 - W2 * 0.30, -W2 * 0.48);
        ctx.lineTo(cx2 + W2 * 0.22, 0);
        ctx.lineTo(cx2 - W2 * 0.30, W2 * 0.48);
        ctx.stroke();
      }
      ctx.restore();
      ctx.restore(); // end lane clip

      // 6) Glowing rune-etched outer border (soft tapered capsule, no ugly hard box!)
      ctx.save();
      traceLane(ctx, 0, L, W2, capR);
      ctx.strokeStyle = "rgba(" + th.primary + "," + Math.min(1, 0.88 + 0.12 * urgent).toFixed(3) + ")";
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      traceLane(ctx, 1.5, L - 1.5, Math.max(2, W2 - 2), Math.max(2, capR - 1));
      ctx.strokeStyle = "rgba(" + th.hot + "," + (0.55 + 0.35 * urgent).toFixed(3) + ")";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Flickering ember rune nodes along both rails
      var nodes = Math.max(3, Math.floor(L / (s * 1.1)));
      for (var ni = 1; ni < nodes; ni++) {
        var nx = (ni / nodes) * L;
        var nr = Math.max(2.0, s * 0.048) * (0.85 + 0.25 * Math.sin(time * 9 + ni));
        ctx.fillStyle = "rgba(" + th.hot + ",0.90)";
        ctx.beginPath(); ctx.arc(nx, -W2, nr, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(nx, W2, nr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else if (t.type === "ring") {
      var Rout = (t.radius || 3.8) * s;
      var Rin = Math.max(0, (t.innerRadius || 1.4) * s);
      var hasGap = typeof t.gapWidth === "number" && t.gapWidth > 0.05;
      var gapA = t.gapAngle || 0;
      var halfGap = hasGap ? t.gapWidth / 2 : 0;
      var a0 = hasGap ? (gapA + halfGap) : 0;
      var a1 = hasGap ? (gapA - halfGap + Math.PI * 2) : (Math.PI * 2);

      // Safe inner sanctuary dome (Sallow Harmonic Dome)
      if (t.safeDome && Rin > 4) {
        var sg = ctx.createRadialGradient(0, 0, 0, 0, 0, Rin);
        sg.addColorStop(0, "rgba(76,255,190,0.22)");
        sg.addColorStop(0.75, "rgba(255,226,102,0.18)");
        sg.addColorStop(1, "rgba(255,232,120,0.42)");
        ctx.fillStyle = sg;
        ctx.beginPath(); ctx.arc(0, 0, Rin, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(120,255,204," + (0.78 + 0.2 * Math.sin(time * 8)).toFixed(3) + ")";
        ctx.lineWidth = Math.max(2.2, s * 0.055);
        ctx.beginPath(); ctx.arc(0, 0, Rin, 0, Math.PI * 2); ctx.stroke();
      }

      // Layered molten annulus danger wash
      var rg2 = ctx.createRadialGradient(0, 0, Rin, 0, 0, Rout);
      rg2.addColorStop(0, "rgba(" + th.deep + ",0.28)");
      rg2.addColorStop(0.5, "rgba(" + th.primary + "," + (0.20 + 0.14 * prog).toFixed(3) + ")");
      rg2.addColorStop(1, "rgba(" + th.hot + "," + (0.34 + 0.18 * prog).toFixed(3) + ")");
      ctx.beginPath();
      ctx.arc(0, 0, Rout, a0, a1, false);
      if (Rin > 0) ctx.arc(0, 0, Rin, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = rg2;
      ctx.fill();

      // Expanding fiery danger wave from inner to outer radius
      var Rcur = Rin + (Rout - Rin) * prog;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.beginPath();
      ctx.arc(0, 0, Rcur, a0, a1, false);
      if (Rin > 0) ctx.arc(0, 0, Rin, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = "rgba(" + th.hot + "," + (0.18 + 0.28 * prog).toFixed(3) + ")";
      ctx.fill();

      ctx.strokeStyle = "rgba(255,250,220," + (0.85 + 0.15 * urgent).toFixed(3) + ")";
      ctx.lineWidth = Math.max(2.4, s * 0.055);
      ctx.beginPath(); ctx.arc(0, 0, Rcur, a0, a1, false); ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = "rgba(" + th.primary + "," + Math.min(1, 0.92 + 0.08 * urgent).toFixed(3) + ")";
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(0, 0, Rout, a0, a1, false); ctx.stroke();
      if (Rin > 0) {
        ctx.beginPath(); ctx.arc(0, 0, Rin, a0, a1, false); ctx.stroke();
      }

      // Safe-gap glowing emerald/gold beacon guide when gap exists
      if (hasGap) {
        ctx.save();
        ctx.rotate(gapA);
        ctx.strokeStyle = "rgba(96,255,188,0.95)";
        ctx.lineWidth = 2.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(Rin, 0); ctx.lineTo(Rout, 0); ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    } else if (t.type === "sweep") {
      var Rs = (t.range || 10.5) * s;
      var Ws = ((t.width || 1.35) * s) / 2;
      var sa0 = t.angle0 || 0.55;
      var sa1 = t.angle1 || 2.60;
      var cw = sa1 >= sa0;

      var arcGrad = ctx.createRadialGradient(0, 0, s * 0.5, 0, 0, Rs);
      arcGrad.addColorStop(0, "rgba(" + th.hot + ",0.16)");
      arcGrad.addColorStop(0.65, "rgba(" + th.primary + ",0.12)");
      arcGrad.addColorStop(1, "rgba(" + (th.secondary || th.primary) + ",0.22)");
      ctx.fillStyle = arcGrad;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, Rs, sa0, sa1, !cw); ctx.closePath(); ctx.fill();

      for (var ci = 1; ci <= 5; ci++) {
        var frac = ci / 6;
        var ca = sa0 + (sa1 - sa0) * frac;
        var cr = Rs * 0.68;
        ctx.save();
        ctx.rotate(ca);
        ctx.strokeStyle = "rgba(" + th.hot + "," + (0.45 + 0.45 * Math.sin(time * 10 - ci)).toFixed(3) + ")";
        ctx.lineWidth = 2.4;
        var dir = cw ? 1 : -1;
        ctx.beginPath(); ctx.moveTo(cr - 7, -8 * dir); ctx.lineTo(cr, 4 * dir); ctx.lineTo(cr + 7, -8 * dir); ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.rotate(sa0);
      var bl = ctx.createLinearGradient(0, 0, Rs, 0);
      bl.addColorStop(0, "rgba(" + th.hot + "," + (0.55 + 0.35 * prog).toFixed(3) + ")");
      bl.addColorStop(0.5, "rgba(" + th.primary + "," + (0.45 + 0.35 * prog).toFixed(3) + ")");
      bl.addColorStop(1, "rgba(" + (th.secondary || th.hot) + ",0.25)");
      ctx.fillStyle = bl;
      ctx.fillRect(0, -Ws * (0.4 + 0.6 * prog), Rs, Ws * 2 * (0.4 + 0.6 * prog));
      ctx.strokeStyle = "rgba(" + th.hot + ",0.98)";
      ctx.lineWidth = Math.max(2.6, s * 0.065);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Rs, 0); ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
    S.telegraphDraws++;
    return true;
  }

  // ---- 4) Telegraph impact shockwave + floor scar ----
  function onTelegraphImpact(st, t) {
    if (!t || !st) return;
    var th = themeFor(t.bossId || t.src || t);
    var now = st.time || (performance.now() / 1000);
    var r = t.type === "circle" ? (t.radius || 2.0) : t.type === "cone" ? (t.range || 4.0) * 0.65 : (t.len || 4.0) * 0.5;
    scars.push({
      type: t.type || "circle",
      x: t.x, y: t.y,
      r: t.radius || 2.0,
      angle: t.angle || 0,
      cone: t.cone || 0.85,
      range: t.range || 4.5,
      len: t.len || 4.5,
      width: t.width || 1.1,
      t0: now,
      life: lowFx() ? 2.2 : 3.8,
      theme: th,
      seed: (t.x * 13.7 + t.y * 7.1) % 6.28,
      world: st.world
    });
    if (scars.length > 18) scars.shift();

    triggerShockwave(st, t.x, t.y, Math.max(1.8, r * 1.18), 0.55, th, 2, false);
    spawnSparks(st, t.x, t.y, lowFx() ? 6 : 16, th, 1.15);
    if (t.type === "line" && !lowFx()) {
      var ca = Math.cos(t.angle || 0), sa = Math.sin(t.angle || 0), ln = t.len || 5.0;
      spawnSparks(st, t.x + ca * ln * 0.45, t.y + sa * ln * 0.45, 8, th, 1.1);
      spawnSparks(st, t.x + ca * ln * 0.88, t.y + sa * ln * 0.88, 10, th, 1.25);
    }
  }

  // ---- 5) Memorable boss defeat burst ----
  function onBossKill(st, ent) {
    if (!ent || !ent.boss || !st) return;
    var th = themeFor(ent);
    var now = st.time || (performance.now() / 1000);
    S.defeatBursts++;

    // Brief hit-stop punch on kill
    st.hitStop = Math.max(st.hitStop || 0, 0.14);

    // Scorched victory crater decal
    scars.push({
      type: "circle",
      x: ent.x, y: ent.y,
      r: ent.riftSig ? 2.7 : 2.35,
      t0: now,
      life: lowFx() ? 4.0 : 6.5,
      theme: th,
      seed: (ent.x * 9.3 + ent.y * 5.7) % 6.28,
      world: st.world,
      victory: true
    });
    if (scars.length > 18) scars.shift();

    // Dramatic 3-ring shockwave + rising ember/soul pillar
    triggerShockwave(st, ent.x, ent.y, ent.riftSig ? 4.8 : 4.2, 1.25, th, 3, true);
    spawnSparks(st, ent.x, ent.y, lowFx() ? 14 : 36, th, 1.7);

    if (!lowFx()) {
      edgePulse.t0 = now;
      edgePulse.dur = 1.1;
      edgePulse.rgb = th.hot;
      edgePulse.peak = 0.28;
    }
  }

  // ---- 6) Ground pass: persistent scorch / frost / blight / void floor scars ----
  function drawGround(ctx, g, s, st) {
    if (!scars.length || !st) return;
    var now = st.time || (performance.now() / 1000);
    var w = st.world;
    var keep = [];
    ctx.save();
    for (var i = 0; i < scars.length; i++) {
      var sc = scars[i];
      if (sc.world && w && sc.world !== w) continue;
      var age = now - sc.t0;
      if (age < 0 || age > sc.life) continue;
      keep.push(sc);
      var fade = Math.max(0, 1 - age / sc.life);
      var rimFade = Math.max(0, 1 - age / Math.min(1.1, sc.life * 0.35));
      var p = g(sc.x, sc.y);
      var th = sc.theme;
      var rx = (sc.r || 2.0) * s;
      var ry = rx * 0.46;

      ctx.save();
      ctx.translate(p.x, p.y);
      // Darkened scorch / frost / blight crater
      var cg = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
      cg.addColorStop(0, "rgba(10,5,4," + (0.52 * fade).toFixed(3) + ")");
      cg.addColorStop(0.68, "rgba(" + th.deep + "," + (0.34 * fade).toFixed(3) + ")");
      cg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Radial floor cracks
      ctx.strokeStyle = "rgba(8,4,3," + (0.48 * fade).toFixed(3) + ")";
      ctx.lineWidth = 1.6;
      var cracks = sc.victory ? 9 : 6;
      for (var c = 0; c < cracks; c++) {
        var ca = sc.seed + (c / cracks) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ca) * rx * 0.14, Math.sin(ca) * ry * 0.14);
        ctx.lineTo(Math.cos(ca) * rx * 0.84, Math.sin(ca) * ry * 0.84);
        ctx.stroke();
      }

      // Glowing cooling rim
      if (rimFade > 0.02) {
        ctx.strokeStyle = "rgba(" + th.scarRim + "," + (0.55 * rimFade).toFixed(3) + ")";
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 0.88, ry * 0.88, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      S.groundScarDraws++;
    }
    ctx.restore();
    scars = keep;
  }

  // ---- 7) Overlay pass: multi-ring shockwaves, boss defeat soul pillar, sparks & screen-edge tension pulse ----
  function drawOverlay(ctx, viewW, viewH, g, s, st) {
    if (!st) return;
    var now = st.time || (performance.now() / 1000);
    var w = st.world;
    var low = lowFx();

    // Active shockwaves + boss defeat soul pillar
    if (waves.length) {
      var keepW = [];
      ctx.save();
      for (var i = 0; i < waves.length; i++) {
        var mv = waves[i];
        if (mv.world && w && mv.world !== w) continue;
        var age = now - mv.t0;
        if (age < 0 || age > mv.dur) continue;
        keepW.push(mv);
        var p = g(mv.x, mv.y);
        var th = mv.theme;

        // Rising ember/soul pillar on boss defeat
        if (mv.pillar) {
          var pf = age / mv.dur;
          var pa = Math.sin(Math.min(1, pf * 1.15) * Math.PI) * (1 - pf * 0.35);
          var pw = s * (0.55 + 0.45 * (1 - pf));
          var ph = s * (5.2 + pf * 2.4);
          var pg = ctx.createLinearGradient(p.x, p.y, p.x, p.y - ph);
          pg.addColorStop(0, "rgba(" + th.hot + "," + (0.72 * pa).toFixed(3) + ")");
          pg.addColorStop(0.35, "rgba(" + th.primary + "," + (0.46 * pa).toFixed(3) + ")");
          pg.addColorStop(1, "rgba(" + th.primary + ",0)");
          ctx.fillStyle = pg;
          ctx.fillRect(p.x - pw * 0.5, p.y - ph, pw, ph);

          // Bright core beam
          ctx.fillStyle = "rgba(255,250,235," + (0.65 * pa).toFixed(3) + ")";
          ctx.fillRect(p.x - pw * 0.16, p.y - ph * 0.85, pw * 0.32, ph * 0.85);
        }

        // Staggered expanding shockwave rings
        for (var r = 0; r < mv.rings; r++) {
          var lag = r * 0.14;
          var rf = (age - lag) / Math.max(0.15, mv.dur - lag);
          if (rf <= 0 || rf >= 1) continue;
          var ease = 1 - Math.pow(1 - rf, 2.2);
          var rad = mv.rMax * s * ease;
          var al = (1 - rf) * (r === 0 ? 0.88 : 0.62);
          ctx.strokeStyle = (r === 0)
            ? "rgba(" + th.hot + "," + al.toFixed(3) + ")"
            : "rgba(" + th.primary + "," + al.toFixed(3) + ")";
          ctx.lineWidth = Math.max(1.5, (5.5 - r * 1.4) * (1 - rf * 0.5));
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, rad, rad * 0.46, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        S.shockwaveDraws++;
      }
      ctx.restore();
      waves = keepW;
    }

    // Active impact & defeat sparks
    if (sparks.length) {
      var keepS = [];
      ctx.save();
      for (var j = 0; j < sparks.length; j++) {
        var sp = sparks[j];
        if (sp.world && w && sp.world !== w) continue;
        var sa = now - sp.t0;
        if (sa < 0 || sa > sp.dur) continue;
        keepS.push(sp);
        var sf = sa / sp.dur;
        var wx = sp.x + sp.vx * sa;
        var wy = sp.y + sp.vy * sa;
        var wz = Math.max(0, sp.z + sp.vz * sa - 2.6 * sa * sa);
        var pt = g(wx, wy);
        ctx.globalAlpha = Math.max(0, 1 - sf);
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y - wz * s * 0.65, sp.size * (1 - sf * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      sparks = keepS;
    }

    // Subtle screen-edge tension pulse on boss phase transition / defeat (skipped in LOW_FX)
    if (!low && edgePulse.t0 > -50) {
      var ea = now - edgePulse.t0;
      if (ea >= 0 && ea < edgePulse.dur) {
        var ef = ea / edgePulse.dur;
        var eal = Math.sin(ef * Math.PI) * edgePulse.peak;
        if (eal > 0.005) {
          ctx.save();
          var cx = viewW / 2, cy = viewH / 2;
          var rOut = Math.hypot(cx, cy);
          var eg = ctx.createRadialGradient(cx, cy, rOut * 0.56, cx, cy, rOut);
          eg.addColorStop(0, "rgba(" + edgePulse.rgb + ",0)");
          eg.addColorStop(1, "rgba(" + edgePulse.rgb + "," + eal.toFixed(3) + ")");
          ctx.fillStyle = eg;
          ctx.fillRect(0, 0, viewW, viewH);
          ctx.restore();
        }
      }
    }

    if (root.ABBossPhases && root.ABBossPhases.drawOverlay) root.ABBossPhases.drawOverlay(ctx, viewW, viewH, g, s, st);
    S.overlayDraws++;
  }

  // ---- 8) Top boss health bar styling helper ----
  function styleBossBar(barEl, fillEl, ent) {
    if (!barEl || !fillEl || !ent) return;
    var th = themeFor(ent);
    var ph = phaseOf(ent);
    var id = ent.defId || ent.bossId || "";
    var bp = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.bossPhases && root.ASHBOUND_DATA.bossPhases.bosses) && root.ASHBOUND_DATA.bossPhases.bosses[id];
    var totalPhases = (bp && bp.phases && bp.phases.length) ? bp.phases.length : (id === "veyra" || id === "morra" || id === "sallow" ? 2 : 3);
    var pObj = (bp && bp.phases) ? bp.phases.find(function (p) { return p.phase === ph; }) : null;
    var isTrans = !!(ent._phaseTrans && ent._pgT > 0);
    barEl.dataset.phase = String(ph);
    barEl.dataset.phases = String(totalPhases);
    barEl.dataset.theme = th.name;
    barEl.dataset.transforming = isTrans ? "1" : "0";
    barEl.style.borderColor = th.rim;
    fillEl.style.background = isTrans
      ? "linear-gradient(90deg, rgba(" + th.primary + ",0.65) 0%, rgba(" + th.hot + ",0.95) 100%)"
      : "linear-gradient(90deg, " + th.barA + " 0%, " + th.barB + " 100%)";

    // Update phase badge (#boss-phase) + phase pips (#boss-pips) cleanly without cluttering phone HUD
    var badge = barEl.querySelector("#boss-phase");
    if (badge) {
      var label = isTrans
        ? ("Transforming · Phase " + ent._phaseTrans.nextPhase + "/" + totalPhases)
        : (pObj ? (pObj.label + (pObj.sublabel ? " · " + pObj.sublabel : "")) : ("Phase " + ph + "/" + totalPhases));
      if (badge.textContent !== label) badge.textContent = label;
      badge.style.color = th.rim;
      badge.style.borderColor = "rgba(" + th.primary + ",0.55)";
    }
    var head = barEl.querySelector(".boss-head");
    if (head && totalPhases > 1) {
      var pipsEl = head.querySelector("#boss-pips");
      if (!pipsEl) {
        pipsEl = document.createElement("span");
        pipsEl.id = "boss-pips";
        if (badge) head.insertBefore(pipsEl, badge); else head.appendChild(pipsEl);
      }
      var pipKey = id + "|" + totalPhases + "|" + ph + "|" + (isTrans ? 1 : 0);
      if (pipsEl.dataset.pipKey !== pipKey) {
        pipsEl.dataset.pipKey = pipKey;
        pipsEl.innerHTML = "";
        var curShow = isTrans ? ent._phaseTrans.nextPhase : ph;
        for (var pi = 1; pi <= totalPhases; pi++) {
          var dot = document.createElement("i");
          dot.className = "boss-pip" + (pi >= curShow ? " live" : " spent") + (pi === curShow ? " cur" : "");
          if (pi >= curShow) {
            dot.style.background = pi === curShow ? th.barB : th.barA;
            dot.style.borderColor = th.rim;
          }
          pipsEl.appendChild(dot);
        }
      }
    }

    // Sync phase-tick markers on track when boss changes (none for fullBarPhases since each phase is a full bar)
    var track = barEl.querySelector(".track");
    if (track && track.dataset.bossId !== id) {
      track.dataset.bossId = id;
      var ticks = [];
      if (bp && bp.fullBarPhases) {
        ticks = [];
      } else if (bp && bp.phases && bp.phases.length > 1) {
        for (var i = 0; i < bp.phases.length - 1; i++) {
          ticks.push(Math.round((bp.phases[i].minHpPct || 0.5) * 100));
        }
      } else if (id === "veyra" || id === "morra" || id === "sallow") {
        ticks = [50];
      } else {
        ticks = [30, 60];
      }
      var existing = track.querySelectorAll("i.phase-tick");
      existing.forEach(function (el) { el.remove(); });
      for (var k = 0; k < ticks.length; k++) {
        var el = document.createElement("i");
        el.className = "phase-tick";
        el.style.left = ticks[k] + "%";
        track.appendChild(el);
      }
    }
  }

  root.ABBossFx = {
    drawUnder: drawUnder,
    drawOver: drawOver,
    telegraph: telegraph,
    onTelegraphImpact: onTelegraphImpact,
    onBossKill: onBossKill,
    drawGround: drawGround,
    drawOverlay: drawOverlay,
    styleBossBar: styleBossBar,
    themeFor: themeFor,
    phaseOf: phaseOf,
    checkPhase: checkPhase,
    triggerShockwave: triggerShockwave,
    spawnSparks: spawnSparks,
    stats: function () {
      return {
        auraBakes: S.auraBakes,
        telegraphStampBakes: S.telegraphStampBakes,
        underDraws: S.underDraws,
        overDraws: S.overDraws,
        telegraphDraws: S.telegraphDraws,
        groundScarDraws: S.groundScarDraws,
        shockwaveDraws: S.shockwaveDraws,
        defeatBursts: S.defeatBursts,
        phaseShifts: S.phaseShifts,
        overlayDraws: S.overlayDraws,
        activeScars: scars.length,
        activeWaves: waves.length,
        activeSparks: sparks.length,
        activePhases: Object.assign({}, S.activePhases)
      };
    },
    resetStats: function () {
      S.underDraws = 0; S.overDraws = 0; S.telegraphDraws = 0;
      S.groundScarDraws = 0; S.shockwaveDraws = 0; S.defeatBursts = 0;
      S.phaseShifts = 0; S.overlayDraws = 0;
    }
  };
})(typeof window !== "undefined" ? window : this);
