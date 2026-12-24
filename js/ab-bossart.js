/* TTPC-299 N-BossReskinAndMaelColossalWallFight + TTPC-322 + TTPC-323
   Vibrant painterly dark-fantasy Act bosses with real multi-frame walk, attack windup, and cleave/swing
   animations across all four Act bosses (Veyra, Morra, Sallow, and Mael),
   plus Mael's wall-mounted colossal titan.
   Drawing only: wraps abEnemyFrame() for living Act bosses and replaces ABBossPhases.drawColossal. */
(function (root) {
  "use strict";
  var TAU = Math.PI * 2;
  var PATH = "assets/bossart/";
  // heightMul: painted figure height in tile units. footX: horizontal centre of the feet (0..1 of image width).
  // facesLeftArt: true when the source artwork canonically faces screen-left.
  var BOSSES = {
    veyra:  { h: 2.75, footX: 0.47, glow: "255,132,36", hot: "255,232,128", facesLeftArt: true,  windPos: [-0.08, 0.88], frames: { walk1: "veyra-walk1",  walk2: "veyra-walk2",  windup: "veyra-windup",  swing: "veyra-swing"  } },
    morra:  { h: 2.70, footX: 0.55, glow: "48,236,255", hot: "255,238,162", facesLeftArt: false, windPos: [ 0.24, 0.90], frames: { walk1: "morra-walk1",  walk2: "morra-walk2",  windup: "morra-windup",  swing: "morra-swing"  } },
    sallow: { h: 2.85, footX: 0.58, glow: "164,255,68", hot: "255,234,132", facesLeftArt: false, windPos: [-0.22, 0.84], frames: { walk1: "sallow-walk1", walk2: "sallow-walk2", windup: "sallow-windup", swing: "sallow-swing" } },
    mael:   { h: 2.80, footX: 0.50, glow: "255,88,44",  hot: "255,226,124", facesLeftArt: false, windPos: [-0.06, 0.92], frames: { walk1: "mael-walk1",   walk2: "mael-walk2",   windup: "mael-windup",   swing: "mael-swing"   } }
  };
  var PRELOAD = [
    "veyra",  "veyra-walk1",  "veyra-walk2",  "veyra-windup",  "veyra-swing",
    "morra",  "morra-walk1",  "morra-walk2",  "morra-windup",  "morra-swing",
    "sallow", "sallow-walk1", "sallow-walk2", "sallow-windup", "sallow-swing",
    "mael",   "mael-walk1",   "mael-walk2",   "mael-windup",   "mael-swing",
    "colossal-grip", "colossal-windup", "colossal-slam"
  ];
  var imgs = {}, loads = {}, failed = {};
  var STATS = { drawn: 0, fallback: 0, colossal: 0, byId: {}, byState: { idle: 0, walk: 0, windup: 0, swing: 0, hit: 0, death: 0 } };
  var entState = new WeakMap();
  var strikeAt = new WeakMap(), deathAt = new WeakMap();

  function img(name) {
    if (!name) return null;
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

  // Screen-space facing: returns true when the boss faces screen-left.
  function facesLeft(face) {
    var a = face || 0;
    try { if (typeof isoAng === "function") a = isoAng(a); } catch (e) {}
    return Math.cos(a) < 0;
  }

  function activeTelegraph(ent, id) {
    var st = root.ASHBOUND && root.ASHBOUND.state;
    var list = st && st.telegraphs;
    if (!list || !list.length) return null;
    var best = null, bestProg = -1;
    for (var i = 0; i < list.length; i++) {
      var tg = list[i];
      if (!tg) continue;
      if (tg.src === ent || (tg.boss && tg.bossId === id)) {
        var prog = tg.max ? Math.max(0, Math.min(1, 1 - (tg.t || 0) / tg.max)) : 0.5;
        if (prog > bestProg) { bestProg = prog; best = tg; }
      }
    }
    return best ? { tg: best, prog: bestProg } : null;
  }

  function getTrack(ent, t) {
    var tr = entState.get(ent);
    if (!tr) {
      tr = { lx: ent.x || 0, ly: ent.y || 0, lt: t, moveT: 0, walkPhase: 0, swingUntil: 0, swingT0: 0, hadTg: false, anim: "idle", windProg: 0 };
      entState.set(ent, tr);
    }
    var dt = Math.max(0, Math.min(0.15, t - tr.lt));
    var dx = (ent.x || 0) - tr.lx, dy = (ent.y || 0) - tr.ly;
    var dist = Math.hypot(dx, dy);
    if (dist > 0.004) {
      tr.moveT = Math.min(0.28, tr.moveT + dt * 3.5 + 0.08);
      tr.walkPhase += Math.max(dist * 3.1, dt * 5.8);
    } else {
      tr.moveT = Math.max(0, tr.moveT - dt);
    }
    tr.lx = ent.x || 0; tr.ly = ent.y || 0; tr.lt = t;
    return tr;
  }

  function resolveAnim(ent, id, pose, t) {
    var tr = getTrack(ent, t);
    var mode = (pose && pose.mode) || "idle";
    if (ent.dead || mode === "death") {
      tr.anim = "death"; tr.windProg = 0; tr.hadTg = false;
      return tr;
    }
    var tgInfo = activeTelegraph(ent, id);
    if (tgInfo) {
      tr.hadTg = true;
      if (tgInfo.prog >= 0.84) {
        if (tr.anim !== "swing") { tr.swingT0 = t; tr.swingUntil = t + 0.46; }
        tr.anim = "swing"; tr.windProg = 1;
        return tr;
      }
      tr.anim = "windup"; tr.windProg = tgInfo.prog;
      return tr;
    }
    // Just finished a telegraph -> trigger full cleave follow-through
    if (tr.hadTg) {
      tr.hadTg = false;
      tr.swingT0 = t;
      tr.swingUntil = t + 0.44;
    }
    if (mode === "strike" || (ent.swing && ent.swing > 0) || t < tr.swingUntil) {
      if (tr.anim !== "swing") { tr.swingT0 = t; if (t >= tr.swingUntil) tr.swingUntil = t + 0.42; }
      tr.anim = "swing"; tr.windProg = 0;
      return tr;
    }
    if (mode === "windup") {
      tr.anim = "windup"; tr.windProg = Math.min(1, (pose && pose.p) || 0.5);
      return tr;
    }
    if (mode === "hit" && tr.moveT <= 0.02) {
      tr.anim = "hit"; tr.windProg = 0;
      return tr;
    }
    if (mode === "walk" || mode === "run" || ent.state === "chase" || ent.state === "leap" || tr.moveT > 0.02) {
      if (tr.moveT <= 0.02) tr.walkPhase += 0.14;
      tr.anim = "walk"; tr.windProg = 0;
      return tr;
    }
    tr.anim = "idle"; tr.windProg = 0;
    return tr;
  }

  function bossFrame(ent, pose, face, r) {
    var id = ent.defId, spec = BOSSES[id];
    var baseIm = img(id);
    if (!baseIm) { STATS.fallback++; return null; }
    var D = bakeDpr();
    var tile = r || 53;
    var t = ((root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.time) || performance.now() / 1000);
    var u = (+String(ent.uid || 0).replace(/\D/g, "").slice(-4) || 0) * 0.37;
    var tr = resolveAnim(ent, id, pose, t);
    var anim = tr.anim;

    var frames = spec.frames || {};
    var imA = baseIm, imB = null, blendB = 0;
    var bob = 0, lean = 0, lungeX = 0, scaleX = 1, scaleY = 1, alpha = 1, sink = 0;
    var swingFrac = 0, windFrac = tr.windProg || 0;

    if (anim === "walk") {
      var w1 = img(frames.walk1), w2 = img(frames.walk2);
      var cyc = Math.sin(tr.walkPhase);
      var stepAbs = Math.abs(cyc);
      bob = stepAbs * 0.055;
      lean = 0.045 + Math.cos(tr.walkPhase) * 0.042;
      scaleY = 1 - stepAbs * 0.028;
      scaleX = 1 + stepAbs * 0.018;
      if (w1 && w2) {
        // Crisp 4-beat stride cycle (walk1 -> idle -> walk2 -> idle) with zero ghosting
        var beat = ((Math.floor(tr.walkPhase / (Math.PI * 0.5)) % 4) + 4) % 4;
        imA = beat === 0 ? w1 : beat === 2 ? w2 : baseIm;
        imB = null; blendB = 0;
      } else if (w1) {
        imA = w1;
      }
    } else if (anim === "windup") {
      var wIm = img(frames.windup);
      if (wIm) imA = wIm;
      var tremble = Math.sin(t * 42) * 0.016 * windFrac;
      lean = -(0.07 + 0.09 * windFrac) + tremble;
      lungeX = -(0.05 + 0.08 * windFrac);
      bob = 0.025 * windFrac;
      scaleY = 1 + 0.035 * windFrac;
      scaleX = 1 - 0.02 * windFrac;
    } else if (anim === "swing") {
      var sIm = img(frames.swing);
      if (sIm) imA = sIm;
      var s0 = tr.swingT0 || strikeAt.get(ent);
      if (s0 == null || t - s0 > 1.2) { s0 = t; strikeAt.set(ent, t); }
      swingFrac = Math.max(0, Math.min(1, (t - s0) / 0.42));
      var arc = Math.sin(swingFrac * Math.PI);
      lean = 0.11 + arc * 0.10;
      lungeX = 0.10 + arc * 0.14;
      bob = -0.015 * arc;
      scaleX = 1 + arc * 0.055;
      scaleY = 1 - arc * 0.035;
    } else if (anim === "hit") {
      lean = -0.07;
      lungeX = -0.04;
      scaleY = 0.96;
    } else if (anim === "death") {
      var d0 = deathAt.get(ent); if (d0 == null) { d0 = t; deathAt.set(ent, t); }
      var df = Math.min(1, Math.max((ent.deathT || 0) * 7 / 4, (t - d0) / 0.7));
      alpha = 1 - df * 0.85; sink = df * 0.25; lean = df * 0.9;
    } else {
      // Idle breathing
      var br = Math.sin(t * 2.4 + u);
      bob = (br * 0.5 + 0.5) * 0.018;
      scaleY = 1 + br * 0.012;
      lean = Math.sin(t * 1.2 + u) * 0.014;
    }
    if (anim !== "swing") strikeAt.delete(ent);
    if (anim !== "death") deathAt.delete(ent);

    var figH = spec.h * tile;
    var figW = figH * (baseIm.width / baseIm.height);
    var pad = Math.ceil(figH * 0.28) + 8;
    var cw = Math.ceil((figW + pad * 2) * D), ch = Math.ceil((figH * 1.14 + pad * 2) * D);
    var c = document.createElement("canvas"); c.width = cw; c.height = ch;
    var g = c.getContext("2d");
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";

    var wantLeft = facesLeft(face);
    // If source art faces left, mirror when facing right; if source art faces right, mirror when facing left.
    var mir = spec.facesLeftArt ? (wantLeft ? 0 : 1) : (wantLeft ? 1 : 0);
    // Canonical forward direction in local (post-mirror) coordinates: -1 if facesLeftArt else +1
    var fwd = spec.facesLeftArt ? -1 : 1;

    var footY = pad + figH;
    var footXc = pad + figW * (mir ? 1 - spec.footX : spec.footX);

    g.save();
    g.scale(D, D);
    g.translate(footXc, footY + sink * figH);
    if (mir) g.scale(-1, 1);

    // Contact shadow on ground (stays planted beneath feet)
    g.save(); g.globalAlpha = 0.42 * alpha; g.fillStyle = "#0a0605";
    g.beginPath(); g.ellipse(lungeX * fwd * figW * 0.4, 2, figW * 0.34, figH * 0.048, 0, 0, TAU); g.fill(); g.restore();

    // Footfall ember/ash puffs during walk cycle
    if (anim === "walk") {
      g.save();
      g.globalCompositeOperation = "lighter";
      var p1 = ((tr.walkPhase / Math.PI) % 1 + 1) % 1;
      for (var di = 0; di < 4; di++) {
        var dp = (p1 + di * 0.25) % 1;
        var dxp = -fwd * (figW * (0.08 + dp * 0.36)) + Math.sin(di * 3.1 + t * 5) * 4;
        var dyp = -dp * figH * 0.14;
        var dr = (2.5 + dp * 5.5) * (1 - dp * 0.5);
        g.globalAlpha = Math.sin(dp * Math.PI) * 0.42 * alpha;
        var dg = g.createRadialGradient(dxp, dyp, 0, dxp, dyp, dr);
        dg.addColorStop(0, "rgba(" + spec.hot + ",0.9)");
        dg.addColorStop(0.55, "rgba(" + spec.glow + ",0.45)");
        dg.addColorStop(1, "rgba(" + spec.glow + ",0)");
        g.fillStyle = dg;
        g.beginPath(); g.arc(dxp, dyp, dr, 0, TAU); g.fill();
      }
      g.restore();
    }

    g.translate(lungeX * fwd * figW, -bob * figH);
    g.rotate(lean * fwd);
    g.scale(scaleX, scaleY);
    g.globalAlpha = alpha;

    // Painted fiery rim glow behind the figure (intensifies during windup & swing!)
    var glowBoost = anim === "windup" ? (0.28 + 0.38 * windFrac) : anim === "swing" ? 0.52 : 0.22;
    g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = glowBoost * alpha;
    var rg = g.createRadialGradient(0, -figH * 0.55, figH * 0.08, 0, -figH * 0.55, figH * (0.64 + (anim === "windup" ? 0.16 * windFrac : 0)));
    rg.addColorStop(0, "rgba(" + spec.hot + ",0.70)");
    rg.addColorStop(0.5, "rgba(" + spec.glow + ",0.42)");
    rg.addColorStop(1, "rgba(" + spec.glow + ",0)");
    g.fillStyle = rg; g.beginPath(); g.arc(0, -figH * 0.55, figH * 0.80, 0, TAU); g.fill(); g.restore();

    // Draw primary painted frame (and crossfade partner if walking)
    function drawPoseIm(im, a) {
      if (!im || a <= 0.01) return;
      var w = figH * (im.width / im.height);
      var ox = -w * spec.footX;
      g.save();
      g.globalAlpha = alpha * a;
      g.drawImage(im, ox, -figH, w, figH);
      g.restore();
    }
    if (imB && blendB > 0.02 && blendB < 0.98) {
      drawPoseIm(imA, 1 - blendB);
      drawPoseIm(imB, blendB);
    } else {
      drawPoseIm(blendB >= 0.98 && imB ? imB : imA, 1);
    }

    // Windup blade charge flare & gathering embers around raised weapon
    if (anim === "windup") {
      g.save();
      g.globalCompositeOperation = "lighter";
      var wp = spec.windPos || [-0.08, 0.88];
      var wx = fwd * figW * wp[0], wy = -figH * wp[1];
      var wr = figH * (0.18 + 0.24 * windFrac);
      var wg = g.createRadialGradient(wx, wy, 0, wx, wy, wr);
      wg.addColorStop(0, "rgba(255,252,220," + (0.55 + 0.40 * windFrac).toFixed(3) + ")");
      wg.addColorStop(0.42, "rgba(" + spec.hot + "," + (0.45 + 0.35 * windFrac).toFixed(3) + ")");
      wg.addColorStop(0.78, "rgba(" + spec.glow + "," + (0.25 + 0.25 * windFrac).toFixed(3) + ")");
      wg.addColorStop(1, "rgba(" + spec.glow + ",0)");
      g.fillStyle = wg;
      g.beginPath(); g.arc(wx, wy, wr, 0, TAU); g.fill();

      // Inward-spiraling forge sparks
      for (var si = 0; si < 7; si++) {
        var sp = ((t * 2.4 + si * 0.143) % 1);
        var sa = si * 0.92 + t * 4.5;
        var sr = (1 - sp) * figH * 0.36;
        var sx = wx + Math.cos(sa) * sr, sy = wy + Math.sin(sa) * sr * 0.7;
        g.fillStyle = (si % 2 === 0) ? ("rgba(" + spec.hot + "," + (sp * 0.9).toFixed(2) + ")") : ("rgba(" + spec.glow + "," + (sp * 0.85).toFixed(2) + ")");
        g.beginPath(); g.arc(sx, sy, 1.8 + (1 - sp) * 2.0, 0, TAU); g.fill();
      }
      g.restore();
    }

    // Sword-swing vibrant molten crescent slash arc + impact sparks
    if (anim === "swing" && swingFrac < 0.96) {
      g.save();
      g.globalCompositeOperation = "lighter";
      var fade = Math.sin(Math.min(1, swingFrac) * Math.PI);
      var slashR = figH * (0.56 + 0.16 * swingFrac);
      var cx = fwd * figW * 0.18, cy = -figH * 0.44;
      // Outer molten flame crescent
      var aStart = fwd < 0 ? Math.PI * 0.58 : -Math.PI * 0.42;
      var aEnd   = fwd < 0 ? Math.PI * 1.48 :  Math.PI * 0.48;
      var sweepStart = aStart + (aEnd - aStart) * Math.max(0, swingFrac - 0.38);
      var sweepEnd   = aStart + (aEnd - aStart) * Math.min(1, swingFrac * 1.35 + 0.18);

      g.lineCap = "round";
      g.strokeStyle = "rgba(" + spec.glow + "," + (0.68 * fade).toFixed(3) + ")";
      g.lineWidth = Math.max(7, figH * 0.11 * fade);
      g.beginPath(); g.arc(cx, cy, slashR, sweepStart, sweepEnd); g.stroke();

      g.strokeStyle = "rgba(" + spec.hot + "," + (0.92 * fade).toFixed(3) + ")";
      g.lineWidth = Math.max(3, figH * 0.048 * fade);
      g.beginPath(); g.arc(cx, cy, slashR * 0.97, sweepStart + 0.08, sweepEnd); g.stroke();

      g.strokeStyle = "rgba(255,255,240," + (0.95 * fade).toFixed(3) + ")";
      g.lineWidth = Math.max(1.5, figH * 0.018 * fade);
      g.beginPath(); g.arc(cx, cy, slashR * 0.95, sweepStart + 0.15, sweepEnd); g.stroke();

      // Flying blade-tip ember sparks along the slash arc
      for (var ki = 0; ki < 8; ki++) {
        var ka = sweepStart + (sweepEnd - sweepStart) * (ki / 7);
        var kr = slashR * (0.88 + 0.24 * ((ki * 37) % 10) / 10);
        var kx = cx + Math.cos(ka) * kr, ky = cy + Math.sin(ka) * kr;
        g.fillStyle = ki % 2 === 0 ? "rgba(255,248,200," + (0.9 * fade).toFixed(2) + ")" : "rgba(" + spec.glow + "," + (0.85 * fade).toFixed(2) + ")";
        g.beginPath(); g.arc(kx, ky, 1.6 + (ki % 3) * 1.1, 0, TAU); g.fill();
      }
      g.restore();
    }

    // Hit flash tint directly on the painted figure
    if (ent.flash > 0 && !ent.dead) {
      g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = Math.min(0.45, ent.flash * 2.8);
      drawPoseIm(imA, 1);
      g.restore();
    }

    g.restore();
    STATS.drawn++;
    STATS.byId[id] = (STATS.byId[id] || 0) + 1;
    STATS.byState[anim] = (STATS.byState[anim] || 0) + 1;
    return { F: { c: c, cx: footXc * D, cy: footY * D, k: 1 }, mir: 0, fn: 0 };
  }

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
    var bs = root.ABBossPhases && root.ABBossPhases.stateOf ? root.ABBossPhases.stateOf(ent) : null;
    var p = (bs && bs.pose) || { kind: "idle", t: 0, dur: 0 };
    var o = { wind: 0, slam: 0, side: "both", rise: 1, breath: 0, kind: p.kind };
    if (p.kind === "rise") { o.rise = Math.min(1, p.t / Math.max(0.1, p.dur || 1)); return o; }
    var frac = p.dur > 0 ? Math.min(1, p.t / p.dur) : 0;
    var slamKind = p.kind === "leftSlam" || p.kind === "rightSlam" || p.kind === "doubleSlam" || p.kind === "meteor";
    if (p.kind === "leftSlam") o.side = "left"; else if (p.kind === "rightSlam") o.side = "right";
    if (slamKind) {
      if (frac < 0.62) o.wind = frac / 0.62;
      else if (frac < 0.74) { o.wind = 1 - (frac - 0.62) / 0.12; o.slam = (frac - 0.62) / 0.12; }
      else if (frac < 0.86) o.slam = 1;
      else { o.slam = 1 - (frac - 0.86) / 0.14; }
    } else if (p.kind === "breath") {
      o.breath = frac < 0.35 ? frac / 0.35 : 1;
      o.wind = 0.35 * o.breath;
    }
    return o;
  }

  var ART = { wallTop: 0.625, wallBase: 0.955, cx: 0.50 };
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

    var back = scr(B, COL.fwdTiles + COL.fwdOffsetTiles, COL.fwdTiles - COL.fwdOffsetTiles);
    back.y += COL.dropPx;
    var dprT = 1; try { dprT = ctx.getTransform().a || 1; } catch (e) {}
    var viewH = ctx.canvas ? ctx.canvas.height / dprT : 402;
    var W = COL.widthTiles * Math.hypot(B.xx, B.xy);
    var H = W * grip.height / grip.width;
    var capH = Math.min(COL.heightPx, viewH * 0.46);
    if (H > capH) { H = capH; W = H * grip.width / grip.height; }
    var left = back.x - W * ART.cx;
    var top = back.y - H * ART.wallBase;

    ctx.save();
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

    var riseOff = (1 - ease) * H * 0.85;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-W * 2, -H * 3, W * 4, back.y + H * 3 + H * 0.02);
    ctx.clip();
    ctx.translate(0, riseOff);
    ctx.globalAlpha = Math.min(1, 0.25 + ease);
    var breathe = Math.sin(time * 1.9) * H * 0.006;
    ctx.drawImage(grip, left, top + breathe, W, H);
    var halves = m.side === "both" ? [[0, 1]] : (m.side === "left" ? [[0, 0.5]] : [[0.5, 1]]);
    function blendPose(im, amt) {
      if (!im || amt <= 0.01) return;
      ctx.save();
      ctx.globalAlpha *= Math.min(1, amt);
      halves.forEach(function (hf) {
        ctx.save();
        if (hf[1] - hf[0] < 0.99) {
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
    PRELOAD.forEach(img);
    return a && b;
  }
  if (!install() && typeof document !== "undefined") {
    var tries = 0, iv = setInterval(function () { if (install() || ++tries > 40) clearInterval(iv); }, 150);
  }

  root.ABBossArt = {
    stats: function () { return JSON.parse(JSON.stringify(STATS)); },
    loaded: function () { return PRELOAD.filter(function (n) { return !!imgs[n]; }); },
    bosses: BOSSES,
    colossalLayout: COL,
    poseMix: poseMix,
    animState: function (ent) {
      if (!ent) return null;
      var tr = entState.get(ent);
      return tr ? { anim: tr.anim, windProg: tr.windProg, walkPhase: tr.walkPhase } : null;
    }
  };
})(typeof window !== "undefined" ? window : this);
