/* v91n title screen art (Scott Dec 11: "the fire at the launch screen hasn't been updated").
   Replaces the old pixel kiln beside the ASHBOUND logo with the painted stone kiln (assets/title/kiln.webp)
   and a living fire: flickering flame tongues in the mouth, a breathing heat glow, glowing coals, rising embers
   and a little chimney smoke. All art paths, positions and tuning live in data/title.json.
   Looks only: the logo, the menu buttons and the layout are untouched. enabled:false or ?titleart=0 = the old pixel kiln.
   index.html calls ABTitleArt.drawKiln(ctx, x, baseY, time) from the title background painter; it returns false
   when the painted kiln is off or its picture has not loaded yet, and the old pixel kiln is drawn instead. */
(function (root) {
  "use strict";
  var img = null, imgState = 0;
  function cfg() { var d = root.ASHBOUND_DATA || {}; return d.title || null; }
  function off() {
    try { if (/(?:^|[?&])titleart=0(?:&|$)/.test(location.search || "")) return true; } catch (e) {}
    var c = cfg(); return !c || c.enabled === false;
  }
  function load(src) {
    if (imgState || !root.Image) return;
    imgState = 1; img = new root.Image();
    img.onload = function () { imgState = 2; };
    img.onerror = function () { imgState = 3; };
    img.src = src;
  }
  // smooth 0..1..0 noise from a few sines, no allocations
  function wob(t, ph) { return 0.5 + 0.5 * (0.6 * Math.sin(t + ph) + 0.3 * Math.sin(t * 2.17 + ph * 1.7) + 0.1 * Math.sin(t * 4.3 + ph * 0.6)); }
  function flick(t) { return 0.5 + 0.5 * (0.55 * Math.sin(t * 7.1) + 0.3 * Math.sin(t * 11.3 + 1.3) + 0.15 * Math.sin(t * 17.7 + 2.2)); }

  // one flame tongue: base at (x, y), width w, height h, tip leaning by lean
  function tongue(e, x, y, w, h, lean, stops) {
    var g = e.createLinearGradient(0, y, 0, y - h);
    g.addColorStop(0, stops[2]); g.addColorStop(0.45, stops[1]); g.addColorStop(1, stops[0]);
    e.fillStyle = g;
    e.beginPath();
    e.moveTo(x - w / 2, y);
    e.bezierCurveTo(x - w * 0.62, y - h * 0.38, x - w * 0.22 + lean * 0.5, y - h * 0.62, x + lean, y - h);
    e.bezierCurveTo(x + w * 0.30 + lean * 0.5, y - h * 0.66, x + w * 0.60, y - h * 0.36, x + w / 2, y);
    e.quadraticCurveTo(x, y + w * 0.22, x - w / 2, y);
    e.closePath();
    e.fill();
  }

  function drawKiln(e, cx, baseY, time) {
    if (off()) { preload(); return true; } // r375: the pixel kiln fallback is never drawn (painted art rule)
    var c = cfg(), K = c.kiln || {};
    load(K.src || "assets/title/kiln.webp");
    if (imgState !== 2) return true; // r375: never fall back to the old pixel kiln while the painted one loads or if it fails
    var sw = (K.spriteSize || [img.naturalWidth, img.naturalHeight])[0], sh = (K.spriteSize || [img.naturalWidth, img.naturalHeight])[1];
    var H = K.heightPx || 118, k = H / sh, W = sw * k;
    // index.html passes the old pixel kiln's spot (cx = 0.42 x width, baseY = 0.68 x height); the data anchors are fractions of the same screen
    if (K.anchorX != null) cx = cx / 0.42 * K.anchorX;
    if (K.anchorBottom != null) baseY = baseY / 0.68 * K.anchorBottom;
    var x0 = cx - W / 2, y0 = baseY - H;
    var t = time || 0, fl = flick(t);
    var G = c.glow || {}, F = c.fire || {}, EM = c.embers || {};
    var hx = x0 + (K.hearth || [sw / 2, sh])[0] * k, hy = y0 + (K.hearth || [sw / 2, sh])[1] * k;
    var chx = x0 + (K.chimney || [sw / 2, 0])[0] * k, chy = y0 + (K.chimney || [sw / 2, 0])[1] * k;

    e.save();
    e.imageSmoothingEnabled = true;

    // halo behind the kiln
    var hr = H * (G.haloRadiusMul || 0.95), ha = (G.haloAlpha == null ? 0.22 : G.haloAlpha) * (0.8 + 0.2 * fl);
    var g = e.createRadialGradient(hx, hy - H * 0.18, 0, hx, hy - H * 0.18, hr);
    g.addColorStop(0, "rgba(" + (G.haloColor || "255,120,40") + "," + ha.toFixed(3) + ")");
    g.addColorStop(0.55, "rgba(" + (G.haloColor || "255,120,40") + "," + (ha * 0.35).toFixed(3) + ")");
    g.addColorStop(1, "rgba(" + (G.haloColor || "255,120,40") + ",0)");
    e.fillStyle = g; e.fillRect(hx - hr, hy - H * 0.18 - hr, hr * 2, hr * 2);

    // the kiln itself
    e.drawImage(img, x0, y0, W, H);

    // mouth: lit interior, coals, flames (clipped to the arch opening)
    var M = K.mouth || [];
    if (M.length > 2) {
      e.save();
      e.beginPath();
      for (var i = 0; i < M.length; i++) { var mx = x0 + M[i][0] * k, my = y0 + M[i][1] * k; if (i) e.lineTo(mx, my); else e.moveTo(mx, my); }
      e.closePath(); e.clip();
      var ma = (G.mouthAlpha == null ? 0.85 : G.mouthAlpha) * (0.85 + 0.15 * fl);
      var mg = e.createRadialGradient(hx, hy, 0, hx, hy, H * 0.34);
      mg.addColorStop(0, "rgba(" + (G.mouthColor || "150,52,14") + "," + ma.toFixed(3) + ")");
      mg.addColorStop(1, "rgba(" + (G.mouthColor || "150,52,14") + ",0)");
      e.fillStyle = mg; e.fillRect(x0, y0, W, H);

      var C = F.coals || {}, n = C.count || 0, mw = (M.length ? (M[M.length - 1][0] - M[0][0]) : sw * 0.3) * k;
      for (var q = 0; q < n; q++) {
        var cxs = hx + (q / Math.max(1, n - 1) - 0.5) * mw * 0.86, cys = hy + (q % 2 ? 1.5 : -0.5) * k * 6;
        var pulse = wob(t * 1.7, q * 1.9), cr = mw * (0.07 + 0.02 * (q % 3));
        var cg = e.createRadialGradient(cxs, cys, 0, cxs, cys, cr * 1.8);
        cg.addColorStop(0, "rgba(" + (C.hotColor || "255,196,110") + "," + (0.55 + 0.4 * pulse).toFixed(3) + ")");
        cg.addColorStop(0.45, "rgba(" + (C.color || "255,110,30") + "," + (0.45 + 0.3 * pulse).toFixed(3) + ")");
        cg.addColorStop(1, "rgba(" + (C.color || "255,110,30") + ",0)");
        e.fillStyle = cg; e.fillRect(cxs - cr * 1.8, cys - cr * 1.8, cr * 3.6, cr * 3.6);
      }

      var T = F.tongues || [], cols = F.colors || {}, fk = F.flicker == null ? 0.16 : F.flicker;
      e.globalCompositeOperation = "lighter";
      for (var j = 0; j < T.length; j++) {
        var tg = T[j], st = cols[tg.layer || "mid"] || ["rgba(255,120,30,0)", "rgba(255,138,36,0.9)", "rgba(236,92,18,1)"];
        var br = 1 + fk * (wob(t * (tg.speed || 2.4) * 1.3, tg.phase || 0) * 2 - 1);
        var lean = (wob(t * (tg.speed || 2.4), (tg.phase || 0) + 0.8) * 2 - 1) * tg.w * 0.45 * k;
        tongue(e, hx + tg.x * k, hy + 4 * k, tg.w * k, tg.h * k * br, lean, st);
      }
      e.globalCompositeOperation = "source-over";
      e.restore();
    }

    // light spilling out of the mouth onto the hearth slab and the ground
    var sr = H * (G.spillRadiusMul || 0.62), sa = (G.spillAlpha == null ? 0.34 : G.spillAlpha) * (0.78 + 0.22 * fl);
    e.save(); e.globalCompositeOperation = "lighter";
    var sg = e.createRadialGradient(hx, hy + H * 0.06, 0, hx, hy + H * 0.06, sr);
    sg.addColorStop(0, "rgba(" + (G.spillColor || "255,140,55") + "," + sa.toFixed(3) + ")");
    sg.addColorStop(1, "rgba(" + (G.spillColor || "255,140,55") + ",0)");
    e.fillStyle = sg; e.save(); e.translate(hx, hy + H * 0.06); e.scale(1.25, 0.55); e.translate(-hx, -(hy + H * 0.06));
    e.fillRect(hx - sr, hy + H * 0.06 - sr, sr * 2, sr * 2); e.restore();

    // rising embers from the mouth
    var en = EM.count || 0, ecol = EM.colors || ["255,176,103"];
    for (var m = 0; m < en; m++) {
      var sp = (EM.speedMin || 0.18) + ((m * 0.618) % 1) * ((EM.speedMax || 0.42) - (EM.speedMin || 0.18));
      var p = (t * sp + m * 0.371) % 1;
      var rise = (EM.riseMinPx || 70) + ((m * 0.414) % 1) * ((EM.riseMaxPx || 150) - (EM.riseMinPx || 70));
      var ex = hx + (((m * 0.7549) % 1) - 0.5) * W * 0.34 + Math.sin(t * 1.6 + m * 2.3) * W * 0.06 * p + p * W * 0.08 * (m % 2 ? 1 : -1);
      var ey = hy - p * rise;
      var a = Math.sin(Math.PI * Math.min(1, p * 1.15)) * (0.55 + 0.45 * wob(t * 9, m));
      var r = (EM.sizePx || 1.6) * (1 - 0.55 * p) * (m % 3 === 0 ? 1.35 : 1);
      var eg = e.createRadialGradient(ex, ey, 0, ex, ey, r * 3);
      eg.addColorStop(0, "rgba(" + ecol[m % ecol.length] + "," + a.toFixed(3) + ")");
      eg.addColorStop(0.35, "rgba(" + ecol[m % ecol.length] + "," + (a * 0.45).toFixed(3) + ")");
      eg.addColorStop(1, "rgba(" + ecol[m % ecol.length] + ",0)");
      e.fillStyle = eg; e.fillRect(ex - r * 3, ey - r * 3, r * 6, r * 6);
    }
    e.restore();

    // chimney smoke
    var S = EM.smoke || {}, sn = S.count || 0;
    for (var s = 0; s < sn; s++) {
      var sp2 = (t * 0.16 + s / Math.max(1, sn)) % 1;
      var sx = chx + Math.sin(t * 0.9 + s * 1.7 + sp2 * 3) * W * 0.05 + sp2 * W * 0.06;
      var sy = chy - sp2 * (S.risePx || 46);
      var rr = (S.sizePx || 9) * (0.5 + sp2);
      var al = (S.alpha == null ? 0.16 : S.alpha) * Math.sin(Math.PI * sp2);
      var smg = e.createRadialGradient(sx, sy, 0, sx, sy, rr);
      smg.addColorStop(0, "rgba(" + (S.color || "150,138,126") + "," + al.toFixed(3) + ")");
      smg.addColorStop(1, "rgba(" + (S.color || "150,138,126") + ",0)");
      e.fillStyle = smg; e.fillRect(sx - rr, sy - rr, rr * 2, rr * 2);
    }
    e.restore();
    return true;
  }

  // r375: start fetching the painted kiln as soon as data/title.json is in, and tell the boot splash when it is settled.
  function settled() {
    try { if (/(?:^|[?&])titleart=0(?:&|$)/.test(location.search || "")) return true; } catch (e) {}
    if (!dataDone) return false;
    var c = cfg(); if (!c || c.enabled === false) return true;
    return imgState === 2 || imgState === 3;
  }
  var dataDone = !(root.ASHBOUND_DATA_READY && root.ASHBOUND_DATA_READY.then);
  function preload() { var c = cfg(); if (!c || off()) return; load((c.kiln && c.kiln.src) || "assets/title/kiln.webp"); }
  if (!dataDone) root.ASHBOUND_DATA_READY.then(function () { dataDone = true; preload(); }, function () { dataDone = true; }); else preload();
  root.ABTitleArt = { drawKiln: drawKiln, ready: function () { return imgState === 2; }, settled: settled, off: off };
})(typeof window !== "undefined" ? window : this);
