/* TTPC-322 N-HiredMercPaintedArtAnimationsAndRemovePixelCircles (Scott t2232u)
   Vibrant painted dark-fantasy raster art and real walk/attack animations for hired mercenaries (Quill),
   replacing the flat 3D mannequin/low-res sprite and removing all stray pixel circles.
   Hooks abEnemyFrame() so Quill always renders immediately with painted raster art. */
(function (root) {
  "use strict";
  var TAU = Math.PI * 2;
  var PATH = "assets/mercart/";
  var PRELOAD = ["quill-idle", "quill-walk1", "quill-walk2", "quill-attack"];
  var SPEC = { h: 2.02, footX: 0.48, lanternX: 0.47, lanternY: 0.48 };
  var imgs = {}, loads = {}, failed = {};
  var STATS = { drawn: 0, fallback: 0, byState: { idle: 0, walk: 0, attack: 0, hit: 0, death: 0 } };
  var entState = new WeakMap();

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

  function facesLeft(face) {
    var a = face || 0;
    try { if (typeof isoAng === "function") a = isoAng(a); } catch (e) {}
    return Math.cos(a) < 0;
  }

  function getTrack(ent, t) {
    var tr = entState.get(ent);
    if (!tr) {
      tr = { lx: ent.x || 0, ly: ent.y || 0, lt: t, moveT: 0, walkPhase: 0, atkUntil: 0, atkT0: 0, lastCd: ent.attackCd || 0, anim: "idle" };
      entState.set(ent, tr);
    }
    var dt = Math.max(0, Math.min(0.15, t - tr.lt));
    var dx = (ent.x || 0) - tr.lx, dy = (ent.y || 0) - tr.ly;
    var dist = Math.hypot(dx, dy);
    if (dist > 0.004) {
      tr.moveT = Math.min(0.25, tr.moveT + dt * 3.8 + 0.07);
      tr.walkPhase += Math.max(dist * 4.2, dt * 7.2);
    } else {
      tr.moveT = Math.max(0, tr.moveT - dt);
    }
    // Detect ranged bow shot (attackCd jumps upward when firing)
    var curCd = ent.attackCd || 0;
    if (curCd > tr.lastCd + 0.12) {
      tr.atkT0 = t;
      tr.atkUntil = t + 0.42;
    }
    tr.lastCd = curCd;
    tr.lx = ent.x || 0; tr.ly = ent.y || 0; tr.lt = t;
    return tr;
  }

  function resolveAnim(ent, pose, t) {
    var tr = getTrack(ent, t);
    var mode = (pose && pose.mode) || "idle";
    if (ent.dead || mode === "death") { tr.anim = "death"; return tr; }
    if (mode === "strike" || (ent.swing && ent.swing > 0) || t < tr.atkUntil) {
      if (tr.anim !== "attack") { tr.atkT0 = t; if (t >= tr.atkUntil) tr.atkUntil = t + 0.38; }
      tr.anim = "attack";
      return tr;
    }
    if (mode === "walk" || mode === "run" || ent.state === "chase" || tr.moveT > 0.02) {
      if (tr.moveT <= 0.02) tr.walkPhase += 0.16;
      tr.anim = "walk";
      return tr;
    }
    if (mode === "hit") { tr.anim = "hit"; return tr; }
    tr.anim = "idle";
    return tr;
  }

  function mercFrame(ent, pose, face, r) {
    var idleIm = img("quill-idle");
    if (!idleIm) { STATS.fallback++; return null; }
    var D = bakeDpr();
    var tile = r || 53;
    var t = ((root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.time) || performance.now() / 1000);
    var tr = resolveAnim(ent, pose, t);
    var anim = tr.anim;

    var imA = idleIm, imB = null, blendB = 0;
    var bob = 0, lean = 0, lungeX = 0, scaleX = 1, scaleY = 1, alpha = 1, sink = 0, atkFrac = 0;

    if (anim === "walk") {
      var w1 = img("quill-walk1"), w2 = img("quill-walk2");
      var cyc = Math.sin(tr.walkPhase);
      var stepAbs = Math.abs(cyc);
      bob = stepAbs * 0.062;
      lean = 0.055 + Math.cos(tr.walkPhase) * 0.045;
      scaleY = 1 - stepAbs * 0.025;
      scaleX = 1 + stepAbs * 0.015;
      if (w1 && w2) {
        var mbeat = ((Math.floor(tr.walkPhase / (Math.PI * 0.5)) % 4) + 4) % 4;
        imA = mbeat === 0 ? w1 : mbeat === 2 ? w2 : idleIm;
        imB = null; blendB = 0;
      } else if (w1) { imA = w1; }
    } else if (anim === "attack") {
      var aIm = img("quill-attack");
      if (aIm) imA = aIm;
      atkFrac = Math.max(0, Math.min(1, (t - (tr.atkT0 || t)) / 0.38));
      var recoil = Math.sin(atkFrac * Math.PI);
      lean = 0.08 - recoil * 0.05;
      lungeX = 0.06 * recoil;
      scaleX = 1 + 0.03 * recoil;
      scaleY = 1 - 0.02 * recoil;
    } else if (anim === "hit") {
      lean = -0.08; lungeX = -0.05; scaleY = 0.96;
    } else if (anim === "death") {
      var df = Math.min(1, (ent.deathT || 0) * 1.6);
      alpha = 1 - df * 0.85; sink = df * 0.25; lean = df * 0.85;
    } else {
      var br = Math.sin(t * 2.6);
      bob = (br * 0.5 + 0.5) * 0.016;
      scaleY = 1 + br * 0.012;
      lean = Math.sin(t * 1.3) * 0.012;
    }

    var figH = SPEC.h * tile;
    var figW = figH * (idleIm.width / idleIm.height);
    var pad = Math.ceil(figH * 0.24) + 6;
    var cw = Math.ceil((figW + pad * 2) * D), ch = Math.ceil((figH * 1.12 + pad * 2) * D);
    var c = document.createElement("canvas"); c.width = cw; c.height = ch;
    var g = c.getContext("2d");
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";

    var mir = facesLeft(face) ? 1 : 0;
    var footY = pad + figH;
    var footXc = pad + figW * (mir ? 1 - SPEC.footX : SPEC.footX);

    g.save();
    g.scale(D, D);
    g.translate(footXc, footY + sink * figH);
    if (mir) g.scale(-1, 1);

    // Soft painterly contact shadow directly under boots (NO flat orange pixel circle)
    g.save();
    var sg = g.createRadialGradient(0, 2, figW * 0.06, 0, 2, figW * 0.42);
    sg.addColorStop(0, "rgba(6,4,3," + (0.56 * alpha).toFixed(3) + ")");
    sg.addColorStop(0.6, "rgba(6,4,3," + (0.28 * alpha).toFixed(3) + ")");
    sg.addColorStop(1, "rgba(6,4,3,0)");
    g.fillStyle = sg;
    g.beginPath(); g.ellipse(0, 2, figW * 0.42, figH * 0.065, 0, 0, TAU); g.fill();
    g.restore();

    // Subtle footstep dust puffs while walking
    if (anim === "walk") {
      g.save();
      var p1 = ((tr.walkPhase / Math.PI) % 1 + 1) % 1;
      for (var di = 0; di < 3; di++) {
        var dp = (p1 + di * 0.33) % 1;
        var dxp = -figW * (0.10 + dp * 0.32);
        var dyp = -dp * figH * 0.09;
        var dr = 2.2 + dp * 4.5;
        g.globalAlpha = Math.sin(dp * Math.PI) * 0.32 * alpha;
        var dg = g.createRadialGradient(dxp, dyp, 0, dxp, dyp, dr);
        dg.addColorStop(0, "rgba(218,196,162,0.75)");
        dg.addColorStop(1, "rgba(160,138,110,0)");
        g.fillStyle = dg;
        g.beginPath(); g.arc(dxp, dyp, dr, 0, TAU); g.fill();
      }
      g.restore();
    }

    g.translate(lungeX * figW, -bob * figH);
    g.rotate(lean);
    g.scale(scaleX, scaleY);
    g.globalAlpha = alpha;

    // Subtle warm coal-lantern ambient glow behind/around his hip lantern
    var lampPulse = 0.85 + 0.15 * Math.sin(t * 7.5);
    g.save(); g.globalCompositeOperation = "lighter";
    var lx = -figW * 0.04, ly = -figH * 0.46;
    var lg = g.createRadialGradient(lx, ly, 1, lx, ly, figH * 0.34);
    lg.addColorStop(0, "rgba(255,212,118," + (0.28 * lampPulse * alpha).toFixed(3) + ")");
    lg.addColorStop(0.55, "rgba(255,148,52," + (0.12 * lampPulse * alpha).toFixed(3) + ")");
    lg.addColorStop(1, "rgba(255,120,30,0)");
    g.fillStyle = lg;
    g.beginPath(); g.arc(lx, ly, figH * 0.34, 0, TAU); g.fill();
    g.restore();

    function drawPoseIm(im, a) {
      if (!im || a <= 0.01) return;
      var w = figH * (im.width / im.height);
      var ox = -w * SPEC.footX;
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

    // Ember arrow bow-tip flash when firing
    if (anim === "attack" && atkFrac < 0.85) {
      g.save();
      g.globalCompositeOperation = "lighter";
      var fa = Math.sin(Math.min(1, atkFrac / 0.85) * Math.PI);
      var ax = figW * 0.50, ay = -figH * 0.67;
      var ar = figH * (0.14 + 0.12 * fa);
      var ag = g.createRadialGradient(ax, ay, 0, ax, ay, ar);
      ag.addColorStop(0, "rgba(255,250,210," + (0.85 * fa).toFixed(3) + ")");
      ag.addColorStop(0.45, "rgba(255,156,48," + (0.55 * fa).toFixed(3) + ")");
      ag.addColorStop(1, "rgba(255,90,20,0)");
      g.fillStyle = ag;
      g.beginPath(); g.arc(ax, ay, ar, 0, TAU); g.fill();
      g.restore();
    }

    // Clean hit flash directly on the painted sprite (no white pixel circle)
    if (ent.flash > 0 && !ent.dead) {
      g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = Math.min(0.42, ent.flash * 2.6);
      drawPoseIm(imA, 1);
      g.restore();
    }

    g.restore();
    STATS.drawn++;
    STATS.byState[anim] = (STATS.byState[anim] || 0) + 1;
    return { F: { c: c, cx: footXc * D, cy: footY * D, k: 1 }, mir: 0, fn: 0 };
  }

  function install() {
    PRELOAD.forEach(img);
    if (!root.abEnemyFrame || root.abEnemyFrame.__mercArt) return !!root.abEnemyFrame;
    var orig = root.abEnemyFrame;
    var wrapped = function (ent, shape, pose, face, r, quiet) {
      if (ent && (ent.hireling || ent.defId === "quill")) {
        var f = mercFrame(ent, pose, face, r);
        if (f) return f;
      }
      return orig.apply(this, arguments);
    };
    wrapped.__mercArt = true;
    root.abEnemyFrame = wrapped;
    return true;
  }
  if (!install() && typeof document !== "undefined") {
    var tries = 0, iv = setInterval(function () { if (install() || ++tries > 40) clearInterval(iv); }, 120);
  }

  root.ABMercArt = {
    ready: function () { return !!imgs["quill-idle"]; },
    loaded: function () { return PRELOAD.filter(function (n) { return !!imgs[n]; }); },
    stats: function () { return JSON.parse(JSON.stringify(STATS)); },
    animState: function (ent) {
      if (!ent) return null;
      var tr = entState.get(ent);
      return tr ? { anim: tr.anim, walkPhase: tr.walkPhase } : null;
    }
  };
})(typeof window !== "undefined" ? window : this);
