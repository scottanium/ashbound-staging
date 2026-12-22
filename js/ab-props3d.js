// Extruded 3D props for the isometric view, drawn from data/props3d.json (trees, clutter, fences, decor, arches, rift stone, set pieces).
// Each prop is a short list of solids (box cyl cone pyr sphere poly line disc glow). It is drawn once per scale into a small cached
// canvas and then copied like a sprite, so a frame costs one drawImage per prop. Glow pulses ("live" ops) are drawn every frame.
// If the data is missing, ready() is false and the game keeps its old flat sprites.
(function (root) {
  "use strict";
  var cache = new Map(), fenceSpecs = {}, st = { baked: 0, hits: 0, drawn: 0, bakeMs: 0 };
  function D() { return (root.ASHBOUND_DATA || {}).props3d || null; }
  function ready() { var d = D(); return !!(d && d.sprites); }
  function rgb(h) { h = String(h); if (h[0] !== "#") return [128, 128, 128]; return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)]; }
  function mix(h, f) { var c = rgb(h); return "rgb(" + Math.max(0, Math.min(255, Math.round(c[0] * f))) + "," + Math.max(0, Math.min(255, Math.round(c[1] * f))) + "," + Math.max(0, Math.min(255, Math.round(c[2] * f))) + ")"; }
  function rgba(h, a) { var c = rgb(h); return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")"; }
  function fillFace(x, pts, color, alpha) {
    x.globalAlpha = alpha == null ? 1 : alpha; x.fillStyle = color; x.strokeStyle = color; x.beginPath(); x.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) x.lineTo(pts[i].x, pts[i].y); x.closePath(); x.fill(); x.lineWidth = 0.8; x.stroke(); x.globalAlpha = 1;
  }
  function run(x, ops, X, k, p, vx, vz, hz) {
    for (var i = 0; i < ops.length; i++) {
      var o = ops[i], t = o[0];
      if (t === "box") {
        var cx = o[1], cy = o[2], w = o[3], d = o[4], z0 = o[5], z1 = o[6];
        var A = [cx - w / 2, cy - d / 2], B = [cx + w / 2, cy - d / 2], C = [cx + w / 2, cy + d / 2], Dd = [cx - w / 2, cy + d / 2];
        fillFace(x, [X(Dd[0], Dd[1], z0), X(C[0], C[1], z0), X(C[0], C[1], z1), X(Dd[0], Dd[1], z1)], o[8]);
        fillFace(x, [X(C[0], C[1], z0), X(B[0], B[1], z0), X(B[0], B[1], z1), X(C[0], C[1], z1)], o[9]);
        fillFace(x, [X(A[0], A[1], z1), X(B[0], B[1], z1), X(C[0], C[1], z1), X(Dd[0], Dd[1], z1)], o[7]);
      } else if (t === "pyr") {
        var cx2 = o[1], cy2 = o[2], w2 = o[3], d2 = o[4], zb = o[5], za = o[6], Ap = X(cx2, cy2, za);
        var D2 = X(cx2 - w2 / 2, cy2 + d2 / 2, zb), C2 = X(cx2 + w2 / 2, cy2 + d2 / 2, zb), B2 = X(cx2 + w2 / 2, cy2 - d2 / 2, zb);
        fillFace(x, [D2, C2, Ap], o[7]); fillFace(x, [C2, B2, Ap], o[8]);
      } else if (t === "cyl") {
        var r = o[3] * vx * k, e0 = X(o[1], o[2], o[4]), e1 = X(o[1], o[2], o[5]), ry = r * p;
        var g = x.createLinearGradient(e0.x - r, 0, e0.x + r, 0); g.addColorStop(0, o[7]); g.addColorStop(.45, o[7]); g.addColorStop(1, o[8]);
        x.fillStyle = g; x.beginPath(); x.ellipse(e0.x, e0.y, r, ry, 0, 0, Math.PI); x.lineTo(e1.x - r, e1.y); x.ellipse(e1.x, e1.y, r, ry, 0, Math.PI, 0, true); x.lineTo(e0.x + r, e0.y); x.fill();
        x.fillStyle = o[6]; x.beginPath(); x.ellipse(e1.x, e1.y, r, ry, 0, 0, Math.PI * 2); x.fill();
      } else if (t === "cone") {
        var r2 = o[3] * vx * k, b0 = X(o[1], o[2], o[4]), ap = X(o[1], o[2], o[5]), ry2 = r2 * p;
        x.fillStyle = o[6]; x.beginPath(); x.moveTo(ap.x, ap.y); x.lineTo(b0.x - r2, b0.y); x.ellipse(b0.x, b0.y, r2, ry2, 0, Math.PI, Math.PI / 2, true); x.closePath(); x.fill();
        x.fillStyle = o[7]; x.beginPath(); x.moveTo(ap.x, ap.y); x.lineTo(b0.x + r2, b0.y); x.ellipse(b0.x, b0.y, r2, ry2, 0, 0, Math.PI / 2); x.closePath(); x.fill();
      } else if (t === "sphere") {
        var c0 = X(o[1], o[2], o[3]), rr = o[4] * vx * k, gr = x.createRadialGradient(c0.x - rr * .35, c0.y - rr * .4, rr * .1, c0.x, c0.y, rr);
        gr.addColorStop(0, mix(o[5], 1.35)); gr.addColorStop(.55, mix(o[5], 1)); gr.addColorStop(1, mix(o[5], .55));
        x.fillStyle = gr; x.beginPath(); x.arc(c0.x, c0.y, rr, 0, Math.PI * 2); x.fill();
      } else if (t === "poly") {
        fillFace(x, o[2].map(function (q) { return X(q[0], q[1], q[2]); }), o[1], o[3]);
      } else if (t === "line") {
        x.globalAlpha = o[4] == null ? 1 : o[4]; x.strokeStyle = o[1]; x.lineWidth = Math.max(1, o[2] * vx * k); x.lineCap = "round"; x.lineJoin = "round"; x.beginPath();
        for (var j = 0; j < o[3].length; j++) { var q = X(o[3][j][0], o[3][j][1], o[3][j][2]); j ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y); } x.stroke(); x.globalAlpha = 1;
      } else if (t === "disc") {
        var dc = X(o[1], o[2], o[3]), dr = o[4] * vx * k; x.globalAlpha = o[6]; x.fillStyle = o[5]; x.beginPath(); x.ellipse(dc.x, dc.y, dr, dr * p, 0, 0, Math.PI * 2); x.fill(); x.globalAlpha = 1;
      } else if (t === "glow") {
        var gc = X(o[1], o[2], o[3]), gR = o[4] * vx * k, gg = x.createRadialGradient(gc.x, gc.y, 0, gc.x, gc.y, gR); gg.addColorStop(0, rgba(o[5], o[6])); gg.addColorStop(1, rgba(o[5], 0));
        x.fillStyle = gg; x.beginPath(); x.arc(gc.x, gc.y, gR, 0, Math.PI * 2); x.fill();
      } else if (t === "shadow") {
        if (!o[3]) continue; var sc = X(0, 0, 0), sr = (o[1] + o[2]) / 2 * vx * k, sg = x.createRadialGradient(sc.x, sc.y, 0, sc.x, sc.y, sr);
        sg.addColorStop(0, "rgba(0,0,0," + o[3] + ")"); sg.addColorStop(1, "rgba(0,0,0,0)"); x.save(); x.translate(sc.x, sc.y); x.scale(1, p); x.translate(-sc.x, -sc.y); x.fillStyle = sg; x.beginPath(); x.arc(sc.x, sc.y, sr, 0, Math.PI * 2); x.fill(); x.restore();
      }
    }
  }
  function bbox(cv) {
    var w = cv.width, h = cv.height, d = cv.getContext("2d").getImageData(0, 0, w, h).data, x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < x0) return { x: 0, y: 0, w: 1, h: 1 };
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(w - 1, x1 + 1); y1 = Math.min(h - 1, y1 + 1);
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  function bake(spec, cam, s, n, vi) {
    var t0 = performance.now(), d = D(), v = (d.variants || [[1, 1]])[vi] || [1, 1], vx = v[0], vz = v[1];
    var c = cam.c, sn = cam.sn, p = cam.p, hz = cam.hs * cam.cp, k = s * n, ext = spec.ext || [1, 2.4, .5];
    var W = Math.ceil(ext[0] * 2 * k) + 6, H = Math.ceil((ext[1] + ext[2]) * k) + 6, ox = W / 2, oy = ext[1] * k + 3;
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H; var x = cv.getContext("2d"); x.lineJoin = "round";
    function X(a, b, z) { a *= vx; b *= vx; z = (z || 0) * vz; return { x: ox + (a * c - b * sn) * k, y: oy + ((a * sn + b * c) * p - z * hz) * k }; }
    run(x, spec.ops, X, k, p, vx, vz, hz);
    var bb = bbox(cv), out = document.createElement("canvas"); out.width = bb.w; out.height = bb.h; out.getContext("2d").drawImage(cv, bb.x, bb.y, bb.w, bb.h, 0, 0, bb.w, bb.h);
    st.baked++; st.bakeMs += performance.now() - t0;
    return { c: out, ox: (bb.x - ox) / n, oy: (bb.y - oy) / n, w: bb.w / n, h: bb.h / n };
  }
  function getBaked(key, spec, cam, s, n, vi) {
    var full = key + "|" + vi + "|" + s.toFixed(2) + "|" + n + "|" + cam.c.toFixed(3) + "|" + cam.p.toFixed(3), b = cache.get(full);
    if (b) { st.hits++; return b; }
    var mx = (D().cacheMax) || 160; if (cache.size >= mx) cache.clear();
    b = bake(spec, cam, s, n, vi); cache.set(full, b); return b;
  }
  function live(e, spec, P, s, time, cam, vi, alpha) {
    if (!spec.live) return;
    var d = D(), v = (d.variants || [[1, 1]])[vi] || [1, 1], vx = v[0], vz = v[1], c = cam.c, sn = cam.sn, p = cam.p, hz = cam.hs * cam.cp;
    for (var i = 0; i < spec.live.length; i++) {
      var o = spec.live[i]; if (o[0] !== "pulse") continue;
      var a = (o[6] + (o[7] - o[6]) * (.5 + .5 * Math.sin(time * o[8]))) * alpha, X = o[1] * vx, Y = o[2] * vx, Z = (o[3] || 0) * vz;
      var px = P.x + (X * c - Y * sn) * s, py = P.y + ((X * sn + Y * c) * p - Z * hz) * s, R = o[4] * vx * s, g = e.createRadialGradient(px, py, 0, px, py, R);
      g.addColorStop(0, rgba(o[5], a)); g.addColorStop(1, rgba(o[5], 0)); e.fillStyle = g; e.beginPath(); e.arc(px, py, R, 0, Math.PI * 2); e.fill();
    }
  }
  function blit(e, b, P, alpha) { e.globalAlpha = alpha; e.drawImage(b.c, P.x + b.ox, P.y + b.oy, b.w, b.h); e.globalAlpha = 1; st.drawn++; }
  function spriteName(name, h) {
    var d = D(), S = d.sprites; if (S[name]) return name;
    var a = (d.alias || {})[name]; if (a && S[a]) return a;
    if (name === "tree" || name === "tree2" || name === "tree3") return ["tree", "tree2", "tree3"][Math.floor(h * 3 % 3)];
    return null;
  }
  function has(name) { return ready() && !!spriteName(name, 0); }
  // grid props (trees, rocks, clutter): P = tile centre on screen
  function sprite(e, name, P, s, n, h, alpha, cam, time) {
    if (root.ABZoneGfx && root.ABZoneGfx.sprite(e, name, P, s, n, h, alpha, time)) return true; // zonegfx (r17): painted set art
    if (!ready()) return false; var nm = spriteName(name, h); if (!nm) return false;
    var spec = D().sprites[nm], vi = Math.floor(h * 3) % 3, b = getBaked("s:" + nm, spec, cam, s, n, vi);
    blit(e, b, P, alpha); if (spec.live && time != null) live(e, spec, P, s, time, cam, vi, alpha); return true;
  }
  function fenceSpec(sprite, len) {
    var key = sprite + "|" + len, f = fenceSpecs[key]; if (f) return f;
    var F = (D().fences || {})[sprite]; if (!F) return null;
    function sh(c, m) { return mix(c, m); }
    function box(cx, cy, w, d, z0, z1, c) { return ["box", cx, cy, w, d, z0, z1, sh(c, 1.08), sh(c, .8), sh(c, .56)]; }
    var ops = [["shadow", len * .5, .22, .22]];
    if (F.kind === "wall") { ops.push(box(0, 0, len, .24, 0, F.h, F.rail)); ops.push(box(0, 0, len + .04, .3, F.h, F.h + .07, F.post)); }
    else {
      var cnt = Math.max(2, Math.round(len / F.gap) + 1);
      ops.push(box(0, 0, len, .06, F.h * .42, F.h * .54, F.rail)); ops.push(box(0, 0, len, .06, F.h * .78, F.h * .9, F.rail));
      for (var i = 0; i < cnt; i++) { var px = -len / 2 + len * i / (cnt - 1); ops.push(box(px, 0, .1, .1, 0, F.h, F.post)); }
      if (F.vine) ops.push(["line", F.vine, .035, [[-len / 2, .05, F.h * .6], [-len * .2, .06, F.h * .85], [len * .1, .05, F.h * .55], [len / 2, .05, F.h * .8]], .9]);
    }
    f = fenceSpecs[key] = { ext: [len / 2 * 1.02 + .5, F.h + 1.1, .6], ops: ops }; return f;
  }

  // v94b N-BridgeTexture: painted dark-fantasy micro-textured bridge + carved river/ember-ravine channel (100% cached, 0 per-frame re-bakes)
  function hashBr(a, b) { var h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function applyPaintedGrain(cv, strength) {
    try {
      var w = cv.width, h = cv.height, ctx = cv.getContext("2d");
      var img = ctx.getImageData(0, 0, w, h), d = img.data;
      for (var y = 0; y < h; y++) {
        var cy = y >> 1;
        for (var x = 0; x < w; x++) {
          var i = (y * w + x) * 4;
          if (d[i + 3] < 16) continue;
          // Combine fine per-pixel tooth + 2x2 painterly brush mottling
          var n1 = (hashBr(x, y) - 0.5) * 2;
          var n2 = (hashBr(x >> 1, cy) - 0.5) * 2;
          var delta = (n1 * 0.58 + n2 * 0.42) * strength;
          var r = d[i] + delta, g = d[i + 1] + delta * 0.94, b = d[i + 2] + delta * 0.88;
          d[i] = r < 0 ? 0 : r > 255 ? 255 : r;
          d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
          d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
        }
      }
      ctx.putImageData(img, 0, 0);
    } catch (_) {}
  }

  function bakeRavine(cam, s, n, pal) {
    var kKey = "rav:" + (pal || "ash") + "|" + Math.round(s * n);
    var hit = cache.get(kKey);
    if (hit) { st.hits++; return hit; }
    var t0 = performance.now();
    var c = cam.c, sn = cam.sn, p = cam.p, hz = cam.hs * cam.cp, k = s * n;
    // Ravine runs perpendicular to bridge along world Y (-9.5..+9.5), width ~5.2 along X (-2.6..+2.6)
    var W = Math.ceil(16.5 * k) + 16, H = Math.ceil(13.5 * k) + 16, ox = W / 2, oy = H / 2;
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var x = cv.getContext("2d"); x.lineJoin = "round"; x.lineCap = "round";
    function X(wx, wy, wz) { return { x: ox + (wx * c - wy * sn) * k, y: oy + ((wx * sn + wy * c) * p - (wz || 0) * hz) * k }; }
    function poly(pts, fill, stroke, lw, alpha) {
      x.save(); if (alpha != null) x.globalAlpha = alpha;
      x.beginPath(); x.moveTo(pts[0].x, pts[0].y);
      for (var i = 1; i < pts.length; i++) x.lineTo(pts[i].x, pts[i].y);
      x.closePath();
      if (fill) { x.fillStyle = fill; x.fill(); }
      if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw || 1; x.stroke(); }
      x.restore();
    }
    var ember = (pal === "wood" || pal === "ash" || pal === "cinderwood" || pal === "kiln" || pal === "slag" || !pal);
    var water = (pal === "mere" || pal === "salt");

    // Generate irregular jagged west & east cliff rims along Y (-9.2..+9.2)
    var ys = [], westX = [], eastX = [];
    for (var yi = 0; yi <= 28; yi++) {
      var wy = -9.2 + yi * (18.4 / 28);
      var pinch = Math.abs(wy) > 7.8 ? Math.max(0.25, 1 - (Math.abs(wy) - 7.8) / 1.7) : 1;
      var bridgeNear = Math.abs(wy) < 1.35 ? 0.35 : 1;
      var wOff = (hashBr(yi, 71) - 0.5) * 0.72 * bridgeNear;
      var eOff = (hashBr(yi, 89) - 0.5) * 0.72 * bridgeNear;
      ys.push(wy);
      westX.push((-2.55 + wOff) * pinch);
      eastX.push((2.55 + eOff) * pinch);
    }

    // 1) Outer bank ambient occlusion & scorched/wet earth lip blending into terrain
    for (var rim = 2; rim >= 0; rim--) {
      var pad = 0.25 + rim * 0.34;
      var rimPts = [];
      for (var i = 0; i < ys.length; i++) rimPts.push(X(westX[i] - pad, ys[i], 0));
      for (var j = ys.length - 1; j >= 0; j--) rimPts.push(X(eastX[j] + pad, ys[j], 0));
      poly(rimPts, water ? "rgba(10,22,26," + (0.14 + (2 - rim) * 0.12).toFixed(2) + ")" : "rgba(12,8,6," + (0.16 + (2 - rim) * 0.13).toFixed(2) + ")");
    }

    // 2) Main chasm silhouette fill (deep recessed gorge/river bed)
    var rimLoop = [];
    for (var i2 = 0; i2 < ys.length; i2++) rimLoop.push(X(westX[i2], ys[i2], 0));
    for (var j2 = ys.length - 1; j2 >= 0; j2--) rimLoop.push(X(eastX[j2], ys[j2], 0));
    poly(rimLoop, water ? "#08171e" : "#0b0706", "#050403", Math.max(1.2, k * 0.035));

    // Clip inner ravine details cleanly to the jagged chasm mouth
    x.save();
    x.beginPath(); x.moveTo(rimLoop[0].x, rimLoop[0].y);
    for (var cl = 1; cl < rimLoop.length; cl++) x.lineTo(rimLoop[cl].x, rimLoop[cl].y);
    x.closePath(); x.clip();

    // 3) Steep rocky cliff walls descending into the gorge on both sides
    for (var sIdx = 0; sIdx < ys.length - 1; sIdx++) {
      var y0 = ys[sIdx], y1 = ys[sIdx + 1];
      var toneW = 0.85 + hashBr(sIdx, 101) * 0.3;
      var toneE = 0.72 + hashBr(sIdx, 113) * 0.28;
      // West cliff face (catches slight upper-left rim light)
      var wWallC = water
        ? "rgb(" + Math.round(34 * toneW) + "," + Math.round(46 * toneW) + "," + Math.round(52 * toneW) + ")"
        : "rgb(" + Math.round(48 * toneW) + "," + Math.round(38 * toneW) + "," + Math.round(32 * toneW) + ")";
      poly([X(westX[sIdx], y0, 0), X(westX[sIdx + 1], y1, 0), X(westX[sIdx + 1] + 0.55, y1, -0.78), X(westX[sIdx] + 0.55, y0, -0.78)],
        wWallC, wWallC, 0.8);
      // East cliff face (deeper shadow)
      var eWallC = water
        ? "rgb(" + Math.round(22 * toneE) + "," + Math.round(32 * toneE) + "," + Math.round(38 * toneE) + ")"
        : "rgb(" + Math.round(30 * toneE) + "," + Math.round(24 * toneE) + "," + Math.round(21 * toneE) + ")";
      poly([X(eastX[sIdx], y0, 0), X(eastX[sIdx + 1], y1, 0), X(eastX[sIdx + 1] - 0.55, y1, -0.78), X(eastX[sIdx] - 0.55, y0, -0.78)],
        eWallC, eWallC, 0.8);
    }

    // 4) Recessed gorge floor / dark river channel
    var floorPts = [];
    for (var fi = 0; fi < ys.length; fi++) floorPts.push(X(westX[fi] + 0.55, ys[fi], -0.78));
    for (var fj = ys.length - 1; fj >= 0; fj--) floorPts.push(X(eastX[fj] - 0.55, ys[fj], -0.78));
    var fg0 = X(-1.8, -6, -0.78), fg1 = X(1.8, 6, -0.78);
    var fGrd = x.createLinearGradient(fg0.x, fg0.y, fg1.x, fg1.y);
    if (ember) {
      fGrd.addColorStop(0, "#120907");
      fGrd.addColorStop(0.32, "#240f08");
      fGrd.addColorStop(0.5, "#331409");
      fGrd.addColorStop(0.68, "#220e08");
      fGrd.addColorStop(1, "#100806");
    } else if (water) {
      fGrd.addColorStop(0, "#0a1c24");
      fGrd.addColorStop(0.35, "#11303b");
      fGrd.addColorStop(0.55, "#173d4a");
      fGrd.addColorStop(1, "#091820");
    } else {
      fGrd.addColorStop(0, "#0e0c0b");
      fGrd.addColorStop(0.5, "#1c1714");
      fGrd.addColorStop(1, "#0d0b0a");
    }
    poly(floorPts, fGrd);

    // 5) Gorge floor details: smoldering ember-magma veins OR rippling dark river currents
    if (ember) {
      // Winding main ember-magma stream & branching fissures down the ravine
      for (var pass = 0; pass < 3; pass++) {
        x.strokeStyle = pass === 0 ? "rgba(180,44,10,0.42)" : pass === 1 ? "rgba(236,104,28,0.58)" : "rgba(255,196,96,0.68)";
        x.lineWidth = Math.max(1, k * (pass === 0 ? 0.34 : pass === 1 ? 0.14 : 0.045));
        x.beginPath();
        for (var vi = 0; vi <= 24; vi++) {
          var vy = -8.6 + vi * (17.2 / 24);
          var vx = Math.sin(vi * 0.65) * 0.65 + (hashBr(vi, 131) - 0.5) * 0.35;
          var Vp = X(vx, vy, -0.76);
          vi ? x.lineTo(Vp.x, Vp.y) : x.moveTo(Vp.x, Vp.y);
        }
        x.stroke();
      }
      // Secondary glowing lava cracks branching off the main fissure
      for (var bc = 0; bc < 10; bc++) {
        var by0 = -7.5 + bc * 1.65 + (hashBr(bc, 141) - 0.5) * 0.6;
        var bx0 = (hashBr(bc, 149) - 0.5) * 1.0;
        var dir = bc % 2 ? 1 : -1;
        var bA = X(bx0, by0, -0.76), bM = X(bx0 + dir * 0.55, by0 + 0.35, -0.76), bB = X(bx0 + dir * 1.05, by0 - 0.15, -0.76);
        x.strokeStyle = "rgba(210,74,20,0.45)"; x.lineWidth = Math.max(1.4, k * 0.08);
        x.beginPath(); x.moveTo(bA.x, bA.y); x.lineTo(bM.x, bM.y); x.lineTo(bB.x, bB.y); x.stroke();
        x.strokeStyle = "rgba(255,172,78,0.52)"; x.lineWidth = Math.max(0.7, k * 0.025);
        x.beginPath(); x.moveTo(bA.x, bA.y); x.lineTo(bM.x, bM.y); x.lineTo(bB.x, bB.y); x.stroke();
      }
    } else if (water) {
      // Dark river current streaks & pale foam lines
      for (var rc = 0; rc < 16; rc++) {
        var ry0 = -8.2 + rc * 1.08 + (hashBr(rc, 163) - 0.5) * 0.4;
        var rx0 = (hashBr(rc, 173) - 0.5) * 1.8;
        var rA = X(rx0, ry0 - 0.55, -0.75), rM = X(rx0 + 0.12, ry0, -0.75), rB = X(rx0 - 0.08, ry0 + 0.65, -0.75);
        x.strokeStyle = rc % 3 === 0 ? "rgba(176,232,238,0.28)" : "rgba(104,178,192,0.22)";
        x.lineWidth = Math.max(1, k * 0.045);
        x.beginPath(); x.moveTo(rA.x, rA.y); x.lineTo(rM.x, rM.y); x.lineTo(rB.x, rB.y); x.stroke();
      }
    }
    x.restore(); // end inner clip

    // 6) Cracked cliff-edge rim highlights & scattered rocky boulders along both banks (clear of bridge abutments)
    x.save();
    x.strokeStyle = water ? "rgba(148,188,196,0.28)" : "rgba(168,140,116,0.26)";
    x.lineWidth = Math.max(1.1, k * 0.028);
    x.beginPath();
    for (var rw = 0; rw < ys.length; rw++) { var P = X(westX[rw], ys[rw], 0.01); rw ? x.lineTo(P.x, P.y) : x.moveTo(P.x, P.y); }
    x.stroke();
    x.restore();

    for (var bi = 0; bi < 16; bi++) {
      var byB = -8.4 + bi * 1.12 + (hashBr(bi, 191) - 0.5) * 0.4;
      if (Math.abs(byB) < 1.55) continue; // keep bridge abutments & deck clear
      var side = bi % 2 === 0 ? -1 : 1;
      var bxB = side * (2.68 + hashBr(bi, 197) * 0.45);
      var brR = 0.24 + hashBr(bi, 211) * 0.22;
      var Psh = X(bxB + 0.05, byB + 0.05, 0);
      x.fillStyle = "rgba(0,0,0,0.42)";
      x.beginPath(); x.ellipse(Psh.x, Psh.y, brR * k * 1.15, brR * k * 0.55, 0, 0, Math.PI * 2); x.fill();
      var Ptop = X(bxB, byB, brR * 0.55);
      var P1 = X(bxB - brR, byB, 0), P2 = X(bxB, byB - brR * 0.7, 0), P3 = X(bxB + brR, byB, 0), P4 = X(bxB, byB + brR * 0.7, 0);
      poly([P1, P4, Ptop], water ? "#2d3c44" : "#3a312b", "#14100d", 0.9);
      poly([P4, P3, Ptop], water ? "#1e2a30" : "#251f1b", "#14100d", 0.9);
      poly([P1, P2, P3, Ptop], water ? "#435660" : "#51453d", "#14100d", 0.9);
    }

    // Apply deterministic painted stone/earth micro-texture grain once into cached canvas
    applyPaintedGrain(cv, 10);

    var bb = bbox(cv), out = document.createElement("canvas"); out.width = bb.w; out.height = bb.h;
    out.getContext("2d").drawImage(cv, bb.x, bb.y, bb.w, bb.h, 0, 0, bb.w, bb.h);
    var res = { c: out, ox: (bb.x - ox) / n, oy: (bb.y - oy) / n, w: bb.w / n, h: bb.h / n };
    cache.set(kKey, res); st.baked++; st.bakeMs += performance.now() - t0;
    return res;
  }

  function drawRavines(e, world, g, s, n, cam) {
    if (!world || !world.props || !cam) return;
    var pal = world.palette || "ash";
    for (var i = 0; i < world.props.length; i++) {
      var b = world.props[i];
      if (!b || b.kind !== "setpiece" || b.piece !== "bridge") continue;
      var P = g(b.x, b.y);
      var bk = bakeRavine(cam, s, n, pal);
      blit(e, bk, P, 1);
    }
  }

  function bakeBridge(down, cam, s, n, pal) {
    var kKey = "br2:" + (down ? 1 : 0) + ":" + (pal || "ash") + "|" + Math.round(s * n);
    var hit = cache.get(kKey);
    if (hit) { st.hits++; return hit; }
    var t0 = performance.now();
    var c = cam.c, sn = cam.sn, p = cam.p, hz = cam.hs * cam.cp, k = s * n;
    var W = Math.ceil(8.6 * k) + 12, H = Math.ceil(4.8 * k) + 12, ox = W / 2, oy = H * 0.56;
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var x = cv.getContext("2d"); x.lineJoin = "round"; x.lineCap = "round";
    function X(wx, wy, wz) { return { x: ox + (wx * c - wy * sn) * k, y: oy + ((wx * sn + wy * c) * p - wz * hz) * k }; }
    function poly(pts, fill, stroke, lw, alpha) {
      x.save(); if (alpha != null) x.globalAlpha = alpha;
      x.beginPath(); x.moveTo(pts[0].x, pts[0].y);
      for (var i = 1; i < pts.length; i++) x.lineTo(pts[i].x, pts[i].y);
      x.closePath();
      if (fill) { x.fillStyle = fill; x.fill(); }
      if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw || 1; x.stroke(); }
      x.restore();
    }
    function box3(cx, cy, w, dp, z0, z1, topC, leftC, rightC, edgeC) {
      var A = [cx - w / 2, cy - dp / 2], B = [cx + w / 2, cy - dp / 2], C = [cx + w / 2, cy + dp / 2], Dd = [cx - w / 2, cy + dp / 2];
      var f1 = [X(Dd[0], Dd[1], z0), X(C[0], C[1], z0), X(C[0], C[1], z1), X(Dd[0], Dd[1], z1)];
      var f2 = [X(C[0], C[1], z0), X(B[0], B[1], z0), X(B[0], B[1], z1), X(C[0], C[1], z1)];
      var ft = [X(A[0], A[1], z1), X(B[0], B[1], z1), X(C[0], C[1], z1), X(Dd[0], Dd[1], z1)];
      poly(f1, leftC, edgeC || leftC, Math.max(0.7, k * 0.012));
      poly(f2, rightC, edgeC || rightC, Math.max(0.7, k * 0.012));
      poly(ft, topC, edgeC || topC, Math.max(0.7, k * 0.012));
      return { ft: ft, f1: f1, f2: f2 };
    }
    var ember = (pal === "wood" || pal === "ash" || pal === "cinderwood" || pal === "kiln" || pal === "slag" || !pal);
    var water = (pal === "mere" || pal === "salt");

    // 1) Cast bridge shadow onto the carved ravine below (no opaque box covering the gorge!)
    poly([X(-3.35, -0.82, -0.18), X(3.35, -0.82, -0.18), X(3.35, 1.05, -0.18), X(-3.35, 1.05, -0.18)], "rgba(0,0,0,0.44)");

    // 2) Heavy charred timber support stringers & diagonal timber braces spanning the gorge
    for (var sy = -1; sy <= 1; sy += 2) {
      var by = sy * 0.62;
      if (!down) {
        box3(0, by, 6.55, 0.24, 0.04, 0.31, "#2a1f18", "#1c140f", "#110c09", "#0a0705");
      } else {
        box3(-2.15, by, 2.3, 0.24, 0.04, 0.31, "#2a1f18", "#1c140f", "#110c09", "#0a0705");
        box3(2.45, by, 1.7, 0.24, 0.04, 0.31, "#2a1f18", "#1c140f", "#110c09", "#0a0705");
      }
    }

    // 3) Cracked weathered ash-stone masonry abutments at both ends (x = -3.48 and +3.48)
    function drawAbutment(ax) {
      poly([X(ax - 0.50, -1.10, -0.06), X(ax + 0.50, -1.10, -0.06), X(ax + 0.50, 1.10, -0.06), X(ax - 0.50, 1.10, -0.06)], "rgba(0,0,0,0.56)");
      // Lower dressed masonry footing with mortar seams
      box3(ax, 0, 0.72, 1.94, -0.08, 0.24, "#3a332d", "#28231f", "#1a1613", "#0f0c0a");
      // Upper 4-course weathered stone cap blocks
      var stones = [-0.66, -0.22, 0.22, 0.66], sws = [0.43, 0.42, 0.42, 0.43];
      for (var si = 0; si < 4; si++) {
        var hS = hashBr(si + (ax > 0 ? 50 : 10), 7);
        var tone = 0.84 + hS * 0.30;
        var stTop = "rgb(" + Math.round(74 * tone) + "," + Math.round(64 * tone) + "," + Math.round(56 * tone) + ")";
        var stL = "rgb(" + Math.round(50 * tone) + "," + Math.round(43 * tone) + "," + Math.round(37 * tone) + ")";
        var stR = "rgb(" + Math.round(34 * tone) + "," + Math.round(29 * tone) + "," + Math.round(25 * tone) + ")";
        var zTop = 0.455 + (hS - 0.5) * 0.025;
        box3(ax, stones[si], 0.60, sws[si] - 0.035, 0.24, zTop, stTop, stL, stR, "#120e0b");
        // Chiseled top-left bevel catchlight
        var cA = X(ax - 0.28, stones[si] - sws[si] * 0.44, zTop + 0.004), cB = X(ax + 0.28, stones[si] - sws[si] * 0.44, zTop + 0.004);
        x.save(); x.strokeStyle = "rgba(222,202,176,0.26)"; x.lineWidth = Math.max(0.8, k * 0.018);
        x.beginPath(); x.moveTo(cA.x, cA.y); x.lineTo(cB.x, cB.y); x.stroke();
        // Hairline weathered rock crack across stone face
        var kA = X(ax - 0.16 + hS * 0.2, stones[si] - 0.12, zTop + 0.005);
        var kM = X(ax + (hS - 0.5) * 0.15, stones[si] + 0.02, zTop + 0.005);
        var kB = X(ax + 0.18 - hS * 0.12, stones[si] + 0.13, zTop + 0.005);
        x.strokeStyle = "rgba(12,9,7,0.58)"; x.lineWidth = Math.max(0.7, k * 0.014);
        x.beginPath(); x.moveTo(kA.x, kA.y); x.lineTo(kM.x, kM.y); x.lineTo(kB.x, kB.y); x.stroke();
        x.restore();
      }
      // Damp moss / soot weathering patches on abutment edges
      for (var mp = 0; mp < 6; mp++) {
        var mx = ax + (hashBr(mp + (ax > 0 ? 90 : 20), 11) - 0.5) * 0.46;
        var my = (hashBr(mp + (ax > 0 ? 90 : 20), 13) - 0.5) * 1.6;
        var Pm = X(mx, my, 0.475);
        x.fillStyle = mp % 2 === 0 ? "rgba(44,58,34,0.34)" : "rgba(16,12,10,0.42)";
        x.beginPath(); x.ellipse(Pm.x, Pm.y, k * 0.08, k * 0.04, 0.3, 0, Math.PI * 2); x.fill();
      }
    }
    drawAbutment(-3.48);

    // 4) Richly textured dark-fantasy hand-hewn charred-oak deck planks
    var plankXs = [];
    for (var pi = 0; pi < 16; pi++) plankXs.push(-3.0 + pi * 0.4);
    for (var idx = 0; idx < plankXs.length; idx++) {
      var px = plankXs[idx];
      if (down && idx >= 6 && idx <= 11) continue;
      var hv = hashBr(idx, 17), hv2 = hashBr(idx, 37);
      var pw = 0.338 + (hv - 0.5) * 0.032; // hand-hewn plank width variance + dark gaps
      var pd = 1.56 + (hashBr(idx, 23) - 0.5) * 0.06;
      var z0 = 0.31, z1 = 0.425 + (hashBr(idx, 29) - 0.5) * 0.018;
      // Deeper charred-oak + weathered ash timber tones
      var baseR = Math.round(58 + (hv - 0.5) * 24);
      var baseG = Math.round(45 + (hv - 0.5) * 18);
      var baseB = Math.round(35 + (hv - 0.5) * 14);
      if (water) { baseR -= 10; baseG -= 3; baseB += 6; }
      var topCol = "rgb(" + baseR + "," + baseG + "," + baseB + ")";
      var leftCol = "rgb(" + Math.round(baseR * 0.56) + "," + Math.round(baseG * 0.54) + "," + Math.round(baseB * 0.52) + ")";
      var rightCol = "rgb(" + Math.round(baseR * 0.38) + "," + Math.round(baseG * 0.36) + "," + Math.round(baseB * 0.36) + ")";
      box3(px, 0, pw, pd, z0, z1, topCol, leftCol, rightCol, "#100a07");

      // Worn lighter ash-dusted foot-traffic path down center + soot/scorch darkening near edges
      poly([X(px - pw * 0.42, -0.44, z1 + 0.002), X(px + pw * 0.42, -0.44, z1 + 0.002), X(px + pw * 0.42, 0.44, z1 + 0.002), X(px - pw * 0.42, 0.44, z1 + 0.002)],
        "rgba(186,158,128," + (0.09 + hashBr(idx, 41) * 0.09).toFixed(2) + ")");
      poly([X(px - pw * 0.46, -0.76, z1 + 0.002), X(px + pw * 0.46, -0.76, z1 + 0.002), X(px + pw * 0.46, -0.48, z1 + 0.002), X(px - pw * 0.46, -0.48, z1 + 0.002)], "rgba(12,8,6,0.28)");
      poly([X(px - pw * 0.46, 0.48, z1 + 0.002), X(px + pw * 0.46, 0.48, z1 + 0.002), X(px + pw * 0.46, 0.76, z1 + 0.002), X(px - pw * 0.46, 0.76, z1 + 0.002)], "rgba(12,8,6,0.28)");

      // Multi-pass fine wood-fiber grain lines, knots, and splintered micro-cracks
      x.save();
      for (var gr = -2; gr <= 2; gr++) {
        var gx = px + gr * pw * 0.19 + (hashBr(idx * 7 + gr, 53) - 0.5) * 0.02;
        var ga = X(gx, -pd * 0.47, z1 + 0.003), gm = X(gx + (hashBr(idx, gr + 60) - 0.5) * 0.025, 0, z1 + 0.003), gb = X(gx, pd * 0.47, z1 + 0.003);
        x.strokeStyle = gr % 2 === 0 ? "rgba(14,9,6,0.44)" : "rgba(218,186,150,0.13)";
        x.lineWidth = Math.max(0.6, k * 0.013);
        x.beginPath(); x.moveTo(ga.x, ga.y); x.lineTo(gm.x, gm.y); x.lineTo(gb.x, gb.y); x.stroke();
      }
      // Organic timber knot on alternate planks
      if (hv2 > 0.45) {
        var ky = (hv2 - 0.72) * 1.1;
        var Pk = X(px + (hv - 0.5) * 0.08, ky, z1 + 0.004);
        x.fillStyle = "rgba(18,11,7,0.55)";
        x.beginPath(); x.ellipse(Pk.x, Pk.y, k * 0.042, k * 0.022, 0.4, 0, Math.PI * 2); x.fill();
        x.strokeStyle = "rgba(176,144,110,0.22)"; x.lineWidth = 0.7; x.stroke();
      }
      // Splintered edge catchlight along upper-left plank bevel
      var bA = X(px - pw * 0.46, -pd * 0.48, z1 + 0.004), bB = X(px - pw * 0.46, pd * 0.48, z1 + 0.004);
      x.strokeStyle = "rgba(224,196,162,0.22)"; x.lineWidth = Math.max(0.6, k * 0.013);
      x.beginPath(); x.moveTo(bA.x, bA.y); x.lineTo(bB.x, bB.y); x.stroke();

      // Rusted forged iron bolt heads pinning each plank
      for (var ni = -1; ni <= 1; ni += 2) {
        var nP = X(px, ni * 0.62, z1 + 0.005), nr = Math.max(1.1, k * 0.024);
        x.fillStyle = "#181312"; x.beginPath(); x.arc(nP.x, nP.y, nr, 0, Math.PI * 2); x.fill();
        x.fillStyle = "rgba(148,74,36,0.45)"; x.beginPath(); x.arc(nP.x + nr * 0.25, nP.y + nr * 0.2, nr * 0.65, 0, Math.PI * 2); x.fill();
        x.fillStyle = "rgba(210,196,182,0.38)"; x.fillRect(nP.x - nr * 0.45, nP.y - nr * 0.45, nr * 0.5, nr * 0.5);
      }
      x.restore();

      // Forged rusted iron clamp bands anchoring outermost planks to abutments
      if (idx === 0 || idx === 15) {
        poly([X(px - pw * 0.48, -0.75, z1 + 0.006), X(px + pw * 0.48, -0.75, z1 + 0.006), X(px + pw * 0.48, -0.51, z1 + 0.006), X(px - pw * 0.48, -0.51, z1 + 0.006)], "#2e2827", "#110e0d", 0.9);
        poly([X(px - pw * 0.48, 0.51, z1 + 0.006), X(px + pw * 0.48, 0.51, z1 + 0.006), X(px + pw * 0.48, 0.75, z1 + 0.006), X(px - pw * 0.48, 0.75, z1 + 0.006)], "#2e2827", "#110e0d", 0.9);
      }
    }

    // 5) Weathered timber side curbs & sturdy iron-capped corner/mid posts
    for (var cySide = -1; cySide <= 1; cySide += 2) {
      var cyc = cySide * 0.79;
      if (!down) {
        box3(0, cyc, 6.25, 0.12, 0.41, 0.50, "#3b2f25", "#261d17", "#17110d", "#0e0a07");
      } else {
        box3(-2.05, cyc, 2.2, 0.12, 0.41, 0.50, "#3b2f25", "#261d17", "#17110d", "#0e0a07");
        box3(2.4, cyc, 1.5, 0.12, 0.41, 0.50, "#3b2f25", "#261d17", "#17110d", "#0e0a07");
      }
    }
    var postXs = down ? [-3.05, -1.05, 1.85, 3.05] : [-3.05, 0.0, 3.05];
    for (var po = 0; po < postXs.length; po++) {
      for (var pySide = -1; pySide <= 1; pySide += 2) {
        var pox = postXs[po], poy = pySide * 0.81;
        box3(pox, poy, 0.22, 0.22, 0.31, 0.96, "#3a2d24", "#271e17", "#18120e", "#0e0a07");
        // Rusted forged iron post cap
        box3(pox, poy, 0.25, 0.25, 0.95, 1.03, "#3b3533", "#262120", "#171414", "#0c0a0a");
      }
    }
    // 6) Right-side stone abutment drawn last in isometric depth order
    drawAbutment(3.48);

    // Apply pixel-level painted grain pass ONCE onto the cached bridge canvas
    applyPaintedGrain(cv, 12);

    var bb = bbox(cv), out = document.createElement("canvas"); out.width = bb.w; out.height = bb.h;
    out.getContext("2d").drawImage(cv, bb.x, bb.y, bb.w, bb.h, 0, 0, bb.w, bb.h);
    var res = { c: out, ox: (bb.x - ox) / n, oy: (bb.y - oy) / n, w: bb.w / n, h: bb.h / n };
    cache.set(kKey, res); st.baked++; st.bakeMs += performance.now() - t0;
    return res;
  }

  // other prop kinds: decor, fence, exit, rift, setpiece. Returns true when drawn.
  function prop(e, b, P, s, n, time, alpha, cam) {
    if (root.ABZoneGfx && root.ABZoneGfx.prop3(e, b, P, s, time, alpha)) return true; // zonegfx (r17): painted set art
    if (!ready()) return false; var d = D(), k = b.kind, spec = null, key = null, vi = 0;
    if (k === "decor") { spec = (d.decor || {})[b.sprite]; key = "d:" + b.sprite; }
    else if (k === "fence") { spec = fenceSpec(b.sprite || "fence_ash", b.tilesW || 2); key = "f:" + (b.sprite || "") + ":" + (b.tilesW || 2); }
    else if (k === "exit" || k === "entry") { spec = d.props.exit; key = "p:exit"; }
    else if (k === "waypoint" && d.props.waypoint) { spec = d.props.waypoint; key = "p:waypoint"; }
    else if (k === "rift") { spec = d.props.rift; key = "p:rift"; }
    else if (k === "setpiece") {
      var pc = b.piece;
      if (pc === "bridge") { var wPal = (root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.world && root.ASHBOUND.state.world.palette) || "ash"; var bkBr = bakeBridge(!!b.down, cam, s, n, wPal); blit(e, bkBr, P, alpha); return true; }
      else if (pc === "glass") { spec = d.props.glass; key = "p:glass"; }
      else if (pc === "trees") {
        var sw = (b.sway || 0) * s * .35, c = cam.c, sn = cam.sn, p = cam.p;
        for (var i = -1; i <= 1; i++) { var dx = i * .95, Q = { x: P.x + (dx * c) * s + sw * (i + 1), y: P.y + (dx * sn) * p * s }, nm = i === 0 ? "rowtree_m" : "rowtree_s", sp = d.props[nm]; blit(e, getBaked("p:" + nm, sp, cam, s, n, 0), Q, alpha); }
        return true;
      } else if (pc === "wind") {
        e.save(); e.globalAlpha = alpha * (b.gust ? .95 : .45); e.strokeStyle = b.gust ? "rgba(244,236,220,1)" : "rgba(210,200,180,1)"; e.lineWidth = Math.max(2, s * .04); e.lineCap = "round";
        for (var r = 0; r < 8; r++) {
          var oy = (r - 3.5) * .3, gx = (b.gust ? .35 : .08) * Math.sin(time * 5 + r), z = .35 + (r % 3) * .1;
          var A = { x: P.x + ((-.2 + gx) * cam.c - oy * cam.sn) * s, y: P.y + (((-.2 + gx) * cam.sn + oy * cam.c) * cam.p - z * cam.hs * cam.cp) * s };
          var B = { x: P.x + ((1.7 + gx) * cam.c - oy * cam.sn) * s, y: P.y + (((1.7 + gx) * cam.sn + oy * cam.c) * cam.p - z * cam.hs * cam.cp) * s };
          e.beginPath(); e.moveTo(A.x, A.y); e.lineTo(B.x, B.y); e.stroke();
        }
        e.restore(); return true;
      }
    }
    if (!spec) return false;
    var bk = getBaked(key, spec, cam, s, n, vi); blit(e, bk, P, alpha); live(e, spec, P, s, time, cam, vi, alpha); return true;
  }
  root.ABProps3D = {
    ready: ready, has: has, sprite: sprite, prop: prop, drawRavines: drawRavines,
    stats: function () { return { baked: st.baked, hits: st.hits, drawn: st.drawn, bakeMs: +st.bakeMs.toFixed(1), cached: cache.size }; },
    resetStats: function () { st = { baked: 0, hits: 0, drawn: 0, bakeMs: 0 }; },
    clear: function () { cache.clear(); fenceSpecs = {}; },
    names: function () { var d = D(); return d ? { sprites: Object.keys(d.sprites), decor: Object.keys(d.decor), props: Object.keys(d.props), fences: Object.keys(d.fences) } : null; }
  };
})(typeof window !== "undefined" ? window : self);
