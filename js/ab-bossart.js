/* TTPC-299 N-BossReskinAndMaelColossalWallFight (Scott t2173u, t2082u, t2083u)
   Vibrant painterly dark-fantasy reskins for the four Act bosses, and Mael's colossal form rebuilt as a
   wall-mounted titan gripping the shattered north parapet of the First Kiln.
   Drawing only: wraps abEnemyFrame() for living Act bosses (returns a painted billboard frame) and replaces
   ABBossPhases.drawColossal. No HP, hitbox, phase-gate, cast-root or AI changes. */
(function (root) {
  "use strict";
  var TAU = Math.PI * 2;
  var PATH = "assets/bossart/";
  // heightMul: painted figure height in tile units. footX: horizontal centre of the feet (0..1 of image width).
  var BOSSES = {
    veyra:  { h: 2.75, footX: 0.47, glow: "255,140,40" },
    morra:  { h: 2.70, footX: 0.55, glow: "80,230,255" },
    sallow: { h: 2.85, footX: 0.58, glow: "170,255,70" },
    mael:   { h: 2.80, footX: 0.50, glow: "255,90,50" }
  };
  var imgs = {}, loads = {}, failed = {};
  var STATS = { drawn: 0, fallback: 0, colossal: 0, byId: {} };

  function img(name) {
    if (imgs[name]) return imgs[name];
    if (!loads[name] && !failed[name] && typeof Image !== "undefined") {
      var im = new Image();
      loads[name] = true;
      im.onload = function () { imgs[name] = im; };
      im.onerror = function () { failed[name] = true; };
      im.src = PATH + name + ".webp";
    }
    return null;
  }

  function bakeDpr() {
    try { if (typeof ab3BakeDpr === "function") return ab3BakeDpr(); } catch (e) {}
    return 1;
  }

  // Screen-space facing: returns true when the boss faces screen-left (billboard is mirrored).
  function facesLeft(face) {
    var a = face || 0;
    try { if (typeof isoAng === "function") a = isoAng(a); } catch (e) {}
    return Math.cos(a) < 0;
  }

  var frameCache = {};
  function bossFrame(ent, pose, face, r) {
    var id = ent.defId, spec = BOSSES[id];
    var im = img(id);
    if (!im) { STATS.fallback++; return null; }
    var D = bakeDpr();
    var tile = r || 53;
    var mode = (pose && pose.mode) || "idle";
    var t = ((root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.time) || performance.now() / 1000);
    var u = (+String(ent.uid || 0).replace(/\D/g, "").slice(-4) || 0) * 0.37;
    var bob = 0, lean = 0, squash = 1, alpha = 1, sink = 0;
    if (mode === "walk" || mode === "run") bob = Math.abs(Math.sin(t * 7 + u)) * 0.035;
    else if (mode === "strike") {
      var s0 = strikeAt.get(ent); if (s0 == null || t - s0 > 1.3) { s0 = t; strikeAt.set(ent, t); }
      var sf = Math.min(1, (t - s0) / 0.5);
      lean = Math.sin(sf * Math.PI) * 0.10; squash = 1 + Math.sin(sf * Math.PI) * 0.03;
    } else if (mode === "hit") lean = -0.04;
    else bob = (Math.sin(t * 2.2 + u) * 0.5 + 0.5) * 0.018;
    if (mode !== "strike") strikeAt.delete(ent);
    if (ent.dead || mode === "death") {
      var d0 = deathAt.get(ent); if (d0 == null) { d0 = t; deathAt.set(ent, t); }
      var df = Math.min(1, Math.max((ent.deathT || 0) * 7 / 4, (t - d0) / 0.7));
      alpha = 1 - df * 0.85; sink = df * 0.25; lean = df * 0.9 * (facesLeft(face) ? -1 : 1);
    } else deathAt.delete(ent);

    var figH = spec.h * tile;               // css px
    var figW = figH * im.width / im.height;
    var pad = Math.ceil(figH * 0.12) + 4;
    var cw = Math.ceil((figW + pad * 2) * D), ch = Math.ceil((figH * 1.06 + pad * 2) * D);
    var c = document.createElement("canvas"); c.width = cw; c.height = ch;
    var g = c.getContext("2d");
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    var mir = facesLeft(face) ? 1 : 0;
    var footY = pad + figH;                  // css y of the feet inside the canvas
    var footXc = pad + figW * (mir ? 1 - spec.footX : spec.footX);
    g.save();
    g.scale(D, D);
    g.translate(footXc, footY + sink * figH);
    if (mir) g.scale(-1, 1);
    g.rotate(mir ? -lean : lean);
    g.globalAlpha = alpha;
    // contact shadow
    g.save(); g.globalAlpha = 0.38 * alpha; g.fillStyle = "#0a0605";
    g.beginPath(); g.ellipse(0, 1, figW * 0.30, figH * 0.045, 0, 0, TAU); g.fill(); g.restore();
    g.translate(0, -bob * figH);
    g.scale(1, squash);
    // painted rim glow behind the figure (subtle, theme coloured)
    g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.22 * alpha;
    var rg = g.createRadialGradient(0, -figH * 0.55, figH * 0.1, 0, -figH * 0.55, figH * 0.62);
    rg.addColorStop(0, "rgba(" + spec.glow + ",0.55)"); rg.addColorStop(1, "rgba(" + spec.glow + ",0)");
    g.fillStyle = rg; g.beginPath(); g.arc(0, -figH * 0.55, figH * 0.62, 0, TAU); g.fill(); g.restore();
    g.drawImage(im, -figW * (mir ? 1 - spec.footX : spec.footX), -figH, figW, figH);
    g.restore();
    STATS.drawn++; STATS.byId[id] = (STATS.byId[id] || 0) + 1;
    return { F: { c: c, cx: footXc * D, cy: footY * D, k: 1 }, mir: 0, fn: 0 };
  }
  var strikeAt = new WeakMap(), deathAt = new WeakMap();

  function installEnemyHook() {
    if (!root.abEnemyFrame || root.abEnemyFrame.__bossArt) return !!root.abEnemyFrame;
    var orig = root.abEnemyFrame;
    var wrapped = function (ent, shape, pose, face, r, quiet) {
      if (ent && ent.boss && BOSSES[ent.defId] && !ent.colossal && !ent.riftSig) {
        var f = bossFrame(ent, pose, face, r);
        if (f) return f;
      }
      return orig.apply(this, arguments);
    };
    wrapped.__bossArt = true;
    root.abEnemyFrame = wrapped;
    return true;
  }

  /* ---------------- Colossal Mael: wall-mounted titan ---------------- */
  function isoBasis() {
    var A = root.ASHBOUND;
    if (A && A.isoScreen) {
      var o = A.isoScreen(0, 0), x = A.isoScreen(1, 0), y = A.isoScreen(0, 1);
      return { xx: x.x - o.x, xy: x.y - o.y, yx: y.x - o.x, yy: y.y - o.y };
    }
    return { xx: 32.8, xy: 15.4, yx: -32.8, yy: 15.4 };
  }
  function scr(B, dx, dy) { return { x: dx * B.xx + dy * B.yx, y: dx * B.xy + dy * B.yy }; }

  function poseMix(ent) {
    // returns { wind: 0..1, slam: 0..1, side: 'left'|'right'|'both', rise: 0..1, breath: 0..1 }
    var bs = root.ABBossPhases && root.ABBossPhases.stateOf ? root.ABBossPhases.stateOf(ent) : null;
    var p = (bs && bs.pose) || { kind: "idle", t: 0, dur: 0 };
    var o = { wind: 0, slam: 0, side: "both", rise: 1, breath: 0, kind: p.kind };
    if (p.kind === "rise") { o.rise = Math.min(1, p.t / Math.max(0.1, p.dur || 1)); return o; }
    var frac = p.dur > 0 ? Math.min(1, p.t / p.dur) : 0;
    var slamKind = p.kind === "leftSlam" || p.kind === "rightSlam" || p.kind === "doubleSlam" || p.kind === "meteor";
    if (p.kind === "leftSlam") o.side = "left"; else if (p.kind === "rightSlam") o.side = "right";
    if (slamKind) {
      if (frac < 0.62) o.wind = frac / 0.62;                 // raise claws high (telegraph)
      else if (frac < 0.74) { o.wind = 1 - (frac - 0.62) / 0.12; o.slam = (frac - 0.62) / 0.12; } // slam down
      else if (frac < 0.86) o.slam = 1;                      // hold impact
      else { o.slam = 1 - (frac - 0.86) / 0.14; }             // recover to grip
    } else if (p.kind === "breath") {
      o.breath = frac < 0.35 ? frac / 0.35 : 1;
      o.wind = 0.35 * o.breath;
    }
    return o;
  }

  // Painted colossal art layout (fractions of the 768x576 source frame)
  var ART = { wallTop: 0.625, wallBase: 0.955, cx: 0.50 };
  // fwdTiles: shift the painted wall base toward the camera along the iso diagonal (+x,+y moves straight down on
  // screen) so the whole titan fits under the boss bar while the player fights in front of the arena.
  // fwdOffsetTiles: sideways nudge along the other diagonal. heightPx: on-screen art height cap (css px).
  var COL = { fwdTiles: 1.75, fwdOffsetTiles: 0.0, widthTiles: 8.6, heightPx: 176, dropPx: 64 };

  function drawColossalWall(ctx, ent, tilePx, sizePx, st) {
    if (!ent || !ent.colossal) return false;
    var grip = img("colossal-grip");
    if (!grip) return false;
    var wind = img("colossal-windup"), slam = img("colossal-slam");
    var time = (st && st.time) || performance.now() / 1000;
    var B = isoBasis();
    var m = poseMix(ent);
    var ease = m.rise * m.rise * (3 - 2 * m.rise);

    // anchor point on screen is (0,0); body sits backTiles toward the north (-y) behind the parapet
    var back = scr(B, COL.fwdTiles + COL.fwdOffsetTiles, COL.fwdTiles - COL.fwdOffsetTiles);
    back.y += COL.dropPx;
    // size by tile scale but cap so the crown stays below the boss bar on phone landscape
    var dprT = 1; try { dprT = ctx.getTransform().a || 1; } catch (e) {}
    var viewH = ctx.canvas ? ctx.canvas.height / dprT : 402;
    var W = COL.widthTiles * Math.hypot(B.xx, B.xy);
    var H = W * grip.height / grip.width;
    var capH = Math.min(COL.heightPx, viewH * 0.46);
    if (H > capH) { H = capH; W = H * grip.width / grip.height; }
    var left = back.x - W * ART.cx;
    // wall base sits at the back point
    var top = back.y - H * ART.wallBase;
    var wallTopY = top + H * ART.wallTop;

    ctx.save();

    // --- ground: molten cracks radiating from the parapet + rising rim light (transition) ---
    var pulse = 0.5 + 0.5 * Math.sin(time * 3.1);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    var glowR = W * 0.62;
    var gg = ctx.createRadialGradient(back.x, back.y, W * 0.05, back.x, back.y + H * 0.08, glowR);
    var ga = (0.30 + 0.12 * pulse) * (0.4 + 0.6 * ease) + (1 - ease) * 0.35;
    gg.addColorStop(0, "rgba(255,170,60," + ga.toFixed(3) + ")");
    gg.addColorStop(0.45, "rgba(255,80,30," + (ga * 0.55).toFixed(3) + ")");
    gg.addColorStop(1, "rgba(200,40,20,0)");
    ctx.fillStyle = gg;
    ctx.beginPath(); ctx.ellipse(back.x, back.y + H * 0.06, glowR, glowR * 0.48, 0, 0, TAU); ctx.fill();
    ctx.restore();

    // cracks in ground in front of the wall
    ctx.save();
    ctx.lineCap = "round";
    for (var i = 0; i < 7; i++) {
      var sx = (i - 3) * 0.9 + Math.sin(i * 2.3) * 0.3;
      var fy = COL.fwdTiles, fo = COL.fwdOffsetTiles;
      var p0 = scr(B, sx * 0.8 + fy + fo, fy + 0.25 - fo);
      var len = (1.6 + (i % 3) * 0.7) * ease;
      var p1 = scr(B, sx * 1.25 + fy + fo, fy + 0.25 + len - fo);
      var pm = scr(B, sx * 1.0 + 0.25 * Math.sin(i * 1.7) + fy + fo, fy + 0.25 + len * 0.5 - fo);
      p0.y += COL.dropPx; p1.y += COL.dropPx; pm.y += COL.dropPx;
      ctx.strokeStyle = "rgba(30,12,8,0.75)"; ctx.lineWidth = Math.max(2, tilePx * 0.07);
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(pm.x, pm.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "rgba(255," + Math.round(120 + 60 * pulse) + ",40," + (0.55 * ease).toFixed(3) + ")"; ctx.lineWidth = Math.max(1, tilePx * 0.028);
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(pm.x, pm.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.restore();

    // --- the titan, rising from behind the parapet ---
    var riseOff = (1 - ease) * H * 0.85;
    ctx.save();
    // clip below the wall base so the rise comes out of the ground behind the wall
    ctx.beginPath();
    ctx.rect(-W * 2, -H * 3, W * 4, back.y + H * 3 + H * 0.02);
    ctx.clip();
    ctx.translate(0, riseOff);
    ctx.globalAlpha = Math.min(1, 0.25 + ease);
    var breathe = Math.sin(time * 1.9) * H * 0.006;
    ctx.drawImage(grip, left, top + breathe, W, H);
    // arm poses: crossfade painted wind-up / slam frames, per side for single-fist slams
    var halves = m.side === "both" ? [[0, 1]] : (m.side === "left" ? [[0, 0.5]] : [[0.5, 1]]);
    function blendPose(im, amt) {
      if (!im || amt <= 0.01) return;
      ctx.save();
      ctx.globalAlpha *= Math.min(1, amt);
      halves.forEach(function (hf) {
        ctx.save();
        if (hf[1] - hf[0] < 0.99) {
          // soft seam at the centre
          ctx.beginPath(); ctx.rect(left + W * hf[0], top - H, W * (hf[1] - hf[0]), H * 3); ctx.clip();
        }
        ctx.drawImage(im, left, top + breathe, W, H);
        ctx.restore();
      });
      ctx.restore();
    }
    blendPose(wind, m.wind);
    blendPose(slam, m.slam);
    if (ent.flash > 0) {
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = Math.min(0.45, ent.flash * 3);
      ctx.drawImage(grip, left, top + breathe, W, H);
      ctx.restore();
    }
    ctx.restore();

    // breath glow at the maw during the radiant sweep
    if (m.breath > 0) {
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      var mx = back.x, my = top + H * 0.40 + riseOff;
      var mg = ctx.createRadialGradient(mx, my, 0, mx, my, W * 0.12 * (0.8 + 0.2 * pulse));
      mg.addColorStop(0, "rgba(255,250,220," + (0.9 * m.breath).toFixed(3) + ")");
      mg.addColorStop(0.4, "rgba(255,150,40," + (0.6 * m.breath).toFixed(3) + ")");
      mg.addColorStop(1, "rgba(255,60,20,0)");
      ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, W * 0.12, 0, TAU); ctx.fill();
      ctx.restore();
    }

    // embers drifting up
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    for (var e = 0; e < 14; e++) {
      var ph = (time * (0.25 + (e % 5) * 0.05) + e * 0.37) % 1;
      var ex = back.x + Math.sin(e * 2.1 + time * 0.7) * W * 0.42;
      var ey = back.y - ph * H * 0.95;
      var ea = (1 - ph) * 0.75 * ease;
      ctx.fillStyle = "rgba(255," + (140 + (e % 3) * 30) + ",50," + ea.toFixed(3) + ")";
      ctx.beginPath(); ctx.arc(ex, ey, Math.max(1, tilePx * 0.025 * (1 + (e % 3) * 0.4)), 0, TAU); ctx.fill();
    }
    ctx.restore();

    ctx.restore();
    STATS.colossal++;
    return true;
  }

  function installColossal() {
    if (!root.ABBossPhases || !root.ABBossPhases.drawColossal || root.ABBossPhases.drawColossal.__bossArt) return !!(root.ABBossPhases && root.ABBossPhases.drawColossal);
    var orig = root.ABBossPhases.drawColossal;
    var fn = function (ctx, ent, tilePx, sizePx, st) {
      if (ent && ent.colossal && drawColossalWall(ctx, ent, tilePx, sizePx, st)) return true;
      return orig.apply(this, arguments);
    };
    fn.__bossArt = true;
    root.ABBossPhases.drawColossal = fn;
    return true;
  }

  function install() {
    var a = installEnemyHook(), b = installColossal();
    ["veyra", "morra", "sallow", "mael", "colossal-grip", "colossal-windup", "colossal-slam"].forEach(img);
    return a && b;
  }
  if (!install() && typeof document !== "undefined") {
    var tries = 0, iv = setInterval(function () { if (install() || ++tries > 40) clearInterval(iv); }, 150);
  }

  root.ABBossArt = {
    stats: function () { return JSON.parse(JSON.stringify(STATS)); },
    loaded: function () { return ["veyra", "morra", "sallow", "mael", "colossal-grip", "colossal-windup", "colossal-slam"].filter(function (n) { return !!imgs[n]; }); },
    bosses: BOSSES,
    colossalLayout: COL,
    poseMix: poseMix
  };
})(typeof window !== "undefined" ? window : this);
