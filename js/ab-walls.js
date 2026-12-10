/* v84v walls: organic, hand-built wall blocks and soft zone edges. Look and numbers: data/walls.json; face art: assets/walls/<id>/face.webp
   (tools/import_walls.py, from the same painted sources as the zonegfx bankside strips).
   Draw-only. Collision is untouched: every WALL tile still blocks as its full square (data/collision.json), and every wall tile that
   touches walkable ground (dist 1..voidDist-1) is drawn over its whole footprint, so what you see is what blocks. Decorations that
   stand out from a wall (coping lip, pillars) only rise ABOVE the block; rubble on the floor is flat and lies inside the strip the
   hero's body can never reach (< hero radius from the wall face).
   Hooks in index.html (guarded by window.ABWalls): isoBuild -> bake(x,d,T,h,ISO) after ABZoneGfx.bake;
   isoList -> on(d,e) / skip(i,j) / draw(e,d,i,j,P,s,n,fg,alpha) replace isoBlock for zonegfx worlds. ?walls=0 = old cube blocks. */
(function (root) {
  "use strict";
  var CFG = null, IMG = {}, W = null, stats = { bakeMs: 0, drawn: 0, skipped: 0, set: null };
  var Q = (function () { try { return new URLSearchParams(location.search).get("walls"); } catch (e) { return null; } })();
  var WALL = 1;
  fetch("data/walls.json").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    if (!j || Q === "0" || j.enabled === false) return; CFG = j;
    Object.keys(j.faceSrc || {}).forEach(function (k) {
      if (k.charAt(0) === "_") return; var im = new Image();
      im.onload = function () { IMG[k] = im; if (W === false && root.ABZoneGfx) { W = null; root.ABZoneGfx.rebuild(); } };
      im.src = "assets/walls/" + k + "/face.webp";
    });
  }).catch(function () { CFG = null; });

  function hash(i, j, s) { var h = (i * 374761393 + j * 668265263 + (s | 0) * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
  function rnd(seed) { var s = seed >>> 0 || 1; return function () { s = (s + 0x6D2B79F5) | 0; var t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function vnoise(x, y, s) { var xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    var a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; }
  function fbm(x, y, s) { return vnoise(x, y, s) * .62 + vnoise(x * 2.1, y * 2.1, s + 7) * .28 + vnoise(x * 4.3, y * 4.3, s + 13) * .1; }
  function sm(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  function hx(c) { c = c || "#000000"; return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)]; }
  function low() { try { return !!(root.ABZoneGfx && root.ABZoneGfx.lowDpr && root.ABZoneGfx.lowDpr()); } catch (e) { return false; } }
  function tile(d, i, j) { return i < 0 || j < 0 || i >= d.w || j >= d.h ? WALL : d.tiles[j * d.w + i]; }

  // ---------- face strips: painted face + shade + foot AO + per-tile tint + broken lip silhouette ----------
  function faceStrip(face, S, span, shade, pillar, sd) { var alcove = pillar === "alcove"; if (alcove) pillar = false;
    var fw = face.width / span, fh = face.height, lipPx = Math.round(fh * S.lip), Wd = face.width, Hd = fh + lipPx;
    var A = mk(Wd, Hd), x = A.getContext("2d"), r = rnd(sd);
    x.drawImage(face, 0, lipPx, Wd, fh); x.drawImage(face, 0, lipPx - fh, Wd, fh); // lip region shows the course above
    for (var k = 0; k < span * 3; k++) { // per-stretch tint: lighter / darker patches so neighbouring blocks differ
      var x0 = r() * Wd, w0 = fw * (.4 + r() * .9), dv = (r() - .5) * 2 * S.tint, g = x.createLinearGradient(x0, 0, x0 + w0, 0);
      var col = dv > 0 ? "255,236,210" : "0,0,0", al = Math.abs(dv); g.addColorStop(0, "rgba(" + col + ",0)"); g.addColorStop(.5, "rgba(" + col + "," + al.toFixed(3) + ")"); g.addColorStop(1, "rgba(" + col + ",0)");
      x.fillStyle = g; x.fillRect(x0, 0, w0, Hd); if (x0 + w0 > Wd) x.fillRect(x0 - Wd, 0, w0, Hd);
    }
    x.fillStyle = shade; x.fillRect(0, 0, Wd, Hd);
    var ao = x.createLinearGradient(0, lipPx + fh * .55, 0, Hd); ao.addColorStop(0, "rgba(0,0,0,0)"); ao.addColorStop(1, "rgba(0,0,0," + (S.aoBase + .1).toFixed(2) + ")");
    x.fillStyle = ao; x.fillRect(0, lipPx, Wd, fh);
    if (pillar) for (var p = 0; p < span; p++) { // buttress: lit left edge, shaded right edge, cap band
      var px = p * fw, gl = x.createLinearGradient(px, 0, px + fw, 0);
      gl.addColorStop(0, "rgba(255,236,210,.16)"); gl.addColorStop(.18, "rgba(255,236,210,0)"); gl.addColorStop(.8, "rgba(0,0,0,0)"); gl.addColorStop(1, "rgba(0,0,0,.32)");
      x.fillStyle = gl; x.fillRect(px, 0, fw, Hd);
      x.fillStyle = "rgba(255,236,210,.12)"; x.fillRect(px, lipPx, fw, fh * .1); x.fillStyle = "rgba(0,0,0,.35)"; x.fillRect(px, lipPx + fh * .1, fw, Math.max(1, fh * .025));
    }
    if (pillar) for (p = 0; p < span; p++) { // plinth at the foot + a dark joint line above it: a standing buttress, not a taller slab
      var qx = p * fw; x.fillStyle = "rgba(255,236,210,.1)"; x.fillRect(qx, Hd - fh * .15, fw, fh * .15); x.fillStyle = "rgba(0,0,0,.4)"; x.fillRect(qx, Hd - fh * .155, fw, Math.max(1, fh * .02));
      x.fillStyle = "rgba(0,0,0,.18)"; x.fillRect(qx + fw * .86, lipPx, fw * .14, fh); }
    if (alcove) for (p = 0; p < span; p++) niche(x, p * fw, fw, lipPx, fh, Hd);
    // lip: keep only a broken row of coping stones / rock lumps above the face line
    var L = mk(Wd, lipPx), lx = L.getContext("2d"); lx.drawImage(A, 0, 0); x.clearRect(0, 0, Wd, lipPx + 1);
    lx.globalCompositeOperation = "destination-in"; lx.beginPath();
    var cx = 0;
    while (cx < Wd - 1) {
      var bw = fw * (S.lipBlock[0] + r() * (S.lipBlock[1] - S.lipBlock[0])); if (Wd - cx - bw < fw * S.lipBlock[0] * .7) bw = Wd - cx;
      var keep = pillar || r() < S.lipKeep, bh = pillar ? lipPx * .55 : lipPx * (.3 + r() * .7);
      if (keep) {
        if (S.lipSquare || pillar) { bh = Math.round(bh / (lipPx * .25)) * lipPx * .25; lx.rect(cx + 1, lipPx - bh, bw - 2, bh + 1); }
        else { var n = 5, top = lipPx - bh; lx.moveTo(cx, lipPx); for (var q = 0; q <= n; q++) { var tq = q / n, yy = top + (1 - Math.sin(tq * Math.PI)) * bh * .8 + (r() - .5) * bh * .2; lx.lineTo(cx + tq * bw, Math.min(lipPx, yy)); } lx.lineTo(cx + bw, lipPx); lx.closePath(); }
      }
      cx += bw;
    }
    lx.fillStyle = "#fff"; lx.fill();
    lx.globalCompositeOperation = "source-atop"; var tg = lx.createLinearGradient(0, 0, 0, lipPx); tg.addColorStop(0, "rgba(255,236,210,.3)"); tg.addColorStop(1, "rgba(0,0,0,.18)"); lx.fillStyle = tg; lx.fillRect(0, 0, Wd, lipPx);
    x.drawImage(L, 0, 0);
    x.fillStyle = "rgba(255,236,210,.10)"; x.fillRect(0, lipPx, Wd, Math.max(1, fh * .02)); // worn top edge of the face
    return { c: A, fw: fw, lipF: lipPx / fh, h: Hd };
  }

  function niche(x, px, fw, lipPx, fh, Hd) { // an arched recess in the face with a lit brazier: warm glow baked in (draw-only, nothing moves)
    var nx0 = px + fw * .2, nx1 = px + fw * .8, ny0 = lipPx + fh * .15, ny1 = lipPx + fh * .8, nw = nx1 - nx0, ar = nw / 2, cx = px + fw * .5;
    function arch() { x.beginPath(); x.moveTo(nx0, ny1); x.lineTo(nx0, ny0 + ar); x.arc(nx0 + ar, ny0 + ar, ar, Math.PI, 0); x.lineTo(nx1, ny1); x.closePath(); }
    x.save(); arch(); var g = x.createLinearGradient(0, ny0, 0, ny1); g.addColorStop(0, "rgba(3,2,2,.94)"); g.addColorStop(1, "rgba(30,13,6,.9)"); x.fillStyle = g; x.fill();
    x.clip(); x.strokeStyle = "rgba(0,0,0,.75)"; x.lineWidth = fw * .09; arch(); x.stroke();
    var cy = ny1 - fh * .14, gl = x.createRadialGradient(cx, cy, 0, cx, cy, fw * .5); gl.addColorStop(0, "rgba(255,150,60,.6)"); gl.addColorStop(1, "rgba(255,90,20,0)"); x.fillStyle = gl; x.fillRect(nx0, ny0, nw, ny1 - ny0);
    var by = ny1 - fh * .2; x.fillStyle = "#17110e"; x.beginPath(); x.moveTo(cx - fw * .14, by); x.lineTo(cx + fw * .14, by); x.lineTo(cx + fw * .08, ny1 - fh * .06); x.lineTo(cx - fw * .08, ny1 - fh * .06); x.closePath(); x.fill();
    x.strokeStyle = "rgba(255,170,80,.5)"; x.lineWidth = Math.max(1, fw * .015); x.beginPath(); x.moveTo(cx - fw * .14, by); x.lineTo(cx + fw * .14, by); x.stroke();
    var fg = x.createLinearGradient(0, by - fh * .27, 0, by); fg.addColorStop(0, "rgba(255,236,150,.95)"); fg.addColorStop(.5, "rgba(255,150,40,.95)"); fg.addColorStop(1, "rgba(220,60,10,.85)"); x.fillStyle = fg;
    x.beginPath(); x.moveTo(cx + fw * .01, by - fh * .27); x.quadraticCurveTo(cx + fw * .15, by - fh * .09, cx + fw * .09, by); x.lineTo(cx - fw * .09, by); x.quadraticCurveTo(cx - fw * .15, by - fh * .1, cx + fw * .01, by - fh * .27); x.fill();
    x.restore();
    x.save(); arch(); x.strokeStyle = "rgba(255,236,210,.17)"; x.lineWidth = Math.max(1, fw * .035); x.stroke(); x.restore();
    x.save(); x.beginPath(); x.rect(px, lipPx, fw, Hd - lipPx); x.clip(); x.globalCompositeOperation = "lighter"; var sp = x.createRadialGradient(cx, cy, 0, cx, cy, fw * .85); sp.addColorStop(0, "rgba(255,140,50,.24)"); sp.addColorStop(1, "rgba(255,90,20,0)"); x.fillStyle = sp; x.fillRect(px, lipPx, fw, Hd - lipPx); x.restore();
  }

  // ---------- distance fields ----------
  function tileDist(d) { // 8-neighbour steps from the nearest non-wall tile (outside the map counts as wall)
    var n = d.w * d.h, D = new Uint8Array(n).fill(255), qu = new Int32Array(n), h0 = 0, h1 = 0;
    for (var k = 0; k < n; k++) if (d.tiles[k] !== WALL) { D[k] = 0; qu[h1++] = k; }
    while (h0 < h1) { var c = qu[h0++], ci = c % d.w, cj = (c / d.w) | 0;
      for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) { var ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= d.w || nj >= d.h) continue; var nk = nj * d.w + ni; if (D[nk] > D[c] + 1) { D[nk] = D[c] + 1; qu[h1++] = nk; } } }
    return D;
  }
  function fadeMask(d, E, col, seed) { // res px per tile: alpha = how far into the backdrop this point has faded (noisy distance from walkable ground + map border)
    var R = E.res || 8, w = d.w * R, h = d.h * R, F = new Float32Array(w * h), BIG = 1e9;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) F[y * w + x] = d.tiles[((y / R) | 0) * d.w + ((x / R) | 0)] === WALL ? BIG : 0;
    var a = 1, b = 1.4142; // two-pass chamfer distance (px)
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { var k = y * w + x, v = F[k]; if (!v) continue;
      if (x > 0) v = Math.min(v, F[k - 1] + a); if (y > 0) { v = Math.min(v, F[k - w] + a); if (x > 0) v = Math.min(v, F[k - w - 1] + b); if (x < w - 1) v = Math.min(v, F[k - w + 1] + b); } F[k] = v; }
    for (y = h - 1; y >= 0; y--) for (x = w - 1; x >= 0; x--) { k = y * w + x; v = F[k]; if (!v) continue;
      if (x < w - 1) v = Math.min(v, F[k + 1] + a); if (y < h - 1) { v = Math.min(v, F[k + w] + a); if (x < w - 1) v = Math.min(v, F[k + w + 1] + b); if (x > 0) v = Math.min(v, F[k + w - 1] + b); } F[k] = v; }
    var c = mk(w, h), cx = c.getContext("2d"), id = cx.createImageData(w, h), P = id.data, C = hx(col), ns = E.noiseScale || .5, nz = E.noise || .7, FA = new Float32Array(d.w * d.h), bi = E.borderIn != null ? E.borderIn : 1.1;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      k = y * w + x; var dist = F[k] / R; if (!dist) continue; var tx = (x + .5) / R, ty = (y + .5) / R;
      var nn = (fbm(tx * ns, ty * ns, seed) - .5) * 2 * nz, al = sm(E.fadeFrom, E.fadeTo, dist + nn);
      var bd = Math.min(tx, ty, d.w - tx, d.h - ty); al = Math.max(al, 1 - sm(0, bi, bd + nn * .6)); // map border: always fully faded at the edge
      P[k * 4] = C[0]; P[k * 4 + 1] = C[1]; P[k * 4 + 2] = C[2]; P[k * 4 + 3] = Math.round(al * 255); FA[((ty | 0) * d.w) + (tx | 0)] += al / (R * R);
    }
    cx.putImageData(id, 0, 0); return { c: c, fa: FA };
  }
  function paintVoid(x, T, d, M, bd, bdImg, bdTiles) { // backdrop colour + painted backdrop through the fade mask, T px per tile
    var c = mk(d.w * T, d.h * T), v = c.getContext("2d");
    v.fillStyle = bd.col || "#000"; v.fillRect(0, 0, c.width, c.height);
    if (bdImg) { var pt = v.createPattern(bdImg, "repeat"), kb = T * (bdTiles || 6) / bdImg.width; if (pt.setTransform) pt.setTransform(new DOMMatrix([kb, 0, 0, kb, 0, 0])); v.globalAlpha = bd.alpha || .6; v.fillStyle = pt; v.fillRect(0, 0, c.width, c.height); v.globalAlpha = 1; }
    v.globalCompositeOperation = "destination-in"; v.imageSmoothingEnabled = true; v.drawImage(M.c, 0, 0, c.width, c.height);
    x.drawImage(c, 0, 0);
  }


  // ---------- outcrops: painted boulders (rock) / fallen blocks (masonry) that sit on the rim tops and break the skyline ----------
  // Each sits ON a wall tile's top (inside its collision square), so nothing new blocks and nothing that blocks is hidden.
  function boulderSprite(face, shape, sd, R0, O_) { O_ = O_ || {}; // R0 px radius; anchor = base centre (ax, ay)
    var r = rnd(sd), SX = O_.sx || 1, SY = O_.sy || 1, Wd = R0 * 2.6 * Math.max(1, SX), Hd = R0 * 2.5 * Math.max(1, SY), c = mk(Wd, Hd), x = c.getContext("2d"), ax = Wd / 2, ay = Hd - R0 * .55;
    var pt = x.createPattern(face, "repeat"), kp = (R0 * (O_.texZoom || 2.2)) / (face.width / 4); if (pt.setTransform) pt.setTransform(new DOMMatrix([kp, 0, 0, kp, -r() * 400, -r() * 300]));
    var sh = x.createRadialGradient(ax + R0 * .1, ay, 0, ax + R0 * .1, ay, R0); sh.addColorStop(0, "rgba(0,0,0,.4)"); sh.addColorStop(1, "rgba(0,0,0,0)"); // soft contact shadow, hugging the base
    x.save(); x.translate(0, ay * .6); x.scale(1, .4); x.fillStyle = sh; x.fillRect(0, 0, Wd, Hd * 2.5); x.restore();
    var base = O_.base || "#5a544c", tone = O_.tone || 0;
    var pts = [];
    if (shape === "block") { // fallen ashlar: a squat, slightly turned box with chipped corners
      var bw = R0 * (.8 + r() * .35) * SX, bh = R0 * (.55 + r() * .45) * SY, sk = (r() - .5) * R0 * .5, top = ay - bh;
      pts = [[ax - bw, ay - R0 * .1], [ax - bw + R0 * .08, top + sk * .3], [ax - bw * .2, top - R0 * .22 + sk], [ax + bw - R0 * .1, top - R0 * .05 - sk * .4], [ax + bw, ay - R0 * .25], [ax + bw * .3, ay + R0 * .12]];
      x.beginPath(); pts.forEach(function (q, ii) { ii ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.closePath(); x.fillStyle = base; x.fill(); x.fillStyle = pt; x.fill();
      x.save(); x.clip(); if (tone) { x.fillStyle = "rgba(0,0,0," + tone + ")"; x.fillRect(0, 0, Wd, Hd); } // lit top band, shaded right face, chipped edges
      x.fillStyle = "rgba(255,236,210,.22)"; x.beginPath(); x.moveTo(pts[1][0], pts[1][1]); x.lineTo(pts[2][0], pts[2][1]); x.lineTo(pts[3][0], pts[3][1]); x.lineTo(pts[3][0] - R0 * .1, pts[3][1] + bh * .32); x.lineTo(pts[1][0] + R0 * .1, pts[1][1] + bh * .3); x.closePath(); x.fill();
      x.fillStyle = "rgba(0,0,0,.38)"; x.fillRect(ax + bw * .3, top - R0, bw, bh + R0 * 2);
      var g = x.createLinearGradient(0, top, 0, ay + R0 * .2); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.4)"); x.fillStyle = g; x.fillRect(0, 0, Wd, Hd);
      x.restore();
    } else { // rock: angular outline, lit top facet, shaded flank, a crack (painted-boulder look, not a pebble)
      var n = 7 + ((r() * 3) | 0), a0 = r() * 6.28, hgt = (.7 + r() * .55) * SY, cxr = ax, cyr = ay - R0 * hgt * .62;
      for (var q = 0; q < n; q++) { var an = a0 + (q + (r() - .5) * .5) / n * 6.283, rq = R0 * (.62 + r() * .42), yy = Math.sin(an); pts.push([cxr + Math.cos(an) * rq * SX, Math.min(ay - R0 * .02, cyr + yy * rq * (yy > 0 ? .55 : hgt * .95))]); }
      x.beginPath(); pts.forEach(function (P_, ii) { ii ? x.lineTo(P_[0], P_[1]) : x.moveTo(P_[0], P_[1]); }); x.closePath(); x.fillStyle = base; x.fill(); x.fillStyle = pt; x.fill();
      x.save(); x.clip(); if (tone) { x.fillStyle = "rgba(0,0,0," + tone + ")"; x.fillRect(0, 0, Wd, Hd); }
      var tx_ = cxr - R0 * (.1 + r() * .2), ty_ = cyr - R0 * hgt * (.25 + r() * .2); // top facet: the upper vertices pulled toward a ridge point
      x.beginPath(); var first = true; pts.forEach(function (P_) { if (P_[1] > cyr + R0 * .05) return; var px_ = P_[0], py_ = P_[1]; first ? x.moveTo(px_, py_) : x.lineTo(px_, py_); first = false; });
      x.lineTo(tx_ + R0 * .55, ty_ + R0 * .35); x.lineTo(tx_ - R0 * .45, ty_ + R0 * .3); x.closePath(); x.fillStyle = "rgba(255,236,210," + (.16 + r() * .12).toFixed(3) + ")"; x.fill();
      var lg = x.createLinearGradient(cxr - R0, cyr - R0, cxr + R0 * .9, ay); // light from the upper left
      lg.addColorStop(0, "rgba(255,236,210,.18)"); lg.addColorStop(.45, "rgba(0,0,0,0)"); lg.addColorStop(1, "rgba(0,0,0,.6)"); x.fillStyle = lg; x.fillRect(0, 0, Wd, Hd);
      var bg = x.createLinearGradient(0, cyr, 0, ay); bg.addColorStop(0, "rgba(0,0,0,0)"); bg.addColorStop(1, "rgba(0,0,0,.35)"); x.fillStyle = bg; x.fillRect(0, 0, Wd, Hd);
      x.strokeStyle = "rgba(0,0,0,.4)"; x.lineWidth = Math.max(1, R0 * .045); x.beginPath();
      var c0x = cxr + (r() - .3) * R0 * .6, c0y = ty_ + R0 * .2; x.moveTo(c0x, c0y); x.lineTo(c0x + (r() - .5) * R0 * .4, c0y + R0 * (.3 + r() * .2)); x.lineTo(c0x + (r() - .5) * R0 * .7, c0y + R0 * (.6 + r() * .3)); x.stroke();
      x.restore();
      x.strokeStyle = "rgba(0,0,0,.45)"; x.lineWidth = Math.max(1, R0 * .03); x.beginPath(); pts.forEach(function (P_, ii) { ii ? x.lineTo(P_[0], P_[1]) : x.moveTo(P_[0], P_[1]); }); x.closePath(); x.stroke(); // dark painted outline
    }
    tintSprite(c, O_.tint);
    return { c: c, ax: ax, ay: ay, R0: R0, top: Hd };
  }
  function avgCol(im) { try { var c = mk(8, 8), x = c.getContext("2d"); x.drawImage(im, 0, im.height * .25, im.width, im.height * .6, 0, 0, 8, 8); var D = x.getImageData(0, 0, 8, 8).data, r = 0, g = 0, b = 0, n = 0;
    for (var q = 0; q < D.length; q += 4) if (D[q + 3] > 200) { r += D[q]; g += D[q + 1]; b += D[q + 2]; n++; } if (!n) return "#5a544c"; return "rgb(" + (r / n | 0) + "," + (g / n | 0) + "," + (b / n | 0) + ")"; } catch (e) { return "#5a544c"; } }
  function tintSprite(c, TN) { // v91h walls2: theme tint for the outcrop boulders / rubble (data walls.json sets.<id>.rockTint {col, alpha, seam, seamAmt}); source-atop keeps the silhouette, then the theme's seam mask glows faintly on the stone
    if (!TN) return; var x = c.getContext("2d"); x.save(); x.globalCompositeOperation = "source-atop";
    if (TN.col) { x.globalAlpha = TN.alpha == null ? .5 : TN.alpha; x.fillStyle = TN.col; x.fillRect(0, 0, c.width, c.height); x.globalAlpha = 1; }
    if (TN.seamImg) { var p = x.createPattern(TN.seamImg, "repeat"), k = (TN.seamTiles || 1.5) * c.width / TN.seamImg.width; if (p && p.setTransform) p.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]));
      var t2 = mk(c.width, c.height), y2 = t2.getContext("2d"); y2.fillStyle = p; y2.fillRect(0, 0, c.width, c.height); y2.globalCompositeOperation = "destination-in"; y2.drawImage(c, 0, 0); // seam only inside the stone
      x.globalCompositeOperation = "lighter"; x.globalAlpha = TN.seam == null ? .35 : TN.seam; x.drawImage(t2, 0, 0); }
    x.restore(); }
  function capSprite(face, sd, R0, O_) { // capstone for a buttress: a squat diamond slab (iso top + two shaded sides) sitting on the pillar top
    var r = rnd(sd), Wd = R0 * 3.2, Hd = R0 * 2.4, c = mk(Wd, Hd), x = c.getContext("2d"), ax = Wd / 2, ay = Hd - R0 * .35, th = R0 * (.26 + r() * .08), hw = R0 * 1.25, hh = R0 * .62, cy = ay - th;
    var pt = x.createPattern(face, "repeat"), kp = R0 * 2.4 / (face.width / 4); if (pt.setTransform) pt.setTransform(new DOMMatrix([kp, 0, 0, kp, -r() * 300, -r() * 200]));
    var sh = x.createRadialGradient(ax, ay + hh * .2, 0, ax, ay + hh * .2, hw * 1.3); sh.addColorStop(0, "rgba(0,0,0,.4)"); sh.addColorStop(1, "rgba(0,0,0,0)"); x.save(); x.translate(0, ay * .45); x.scale(1, .5); x.fillStyle = sh; x.fillRect(0, 0, Wd, Hd * 2.2); x.restore();
    var base = O_.base || "#5a544c";
    function poly(P, fill, shade) { x.beginPath(); P.forEach(function (q, i) { i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.closePath(); x.fillStyle = base; x.fill(); x.fillStyle = pt; x.fill(); x.fillStyle = shade; x.fill(); }
    poly([[ax - hw, cy], [ax, cy + hh], [ax, ay + hh], [ax - hw, ay]], 0, "rgba(0,0,0,.34)"); poly([[ax + hw, cy], [ax, cy + hh], [ax, ay + hh], [ax + hw, ay]], 0, "rgba(0,0,0,.5)");
    poly([[ax, cy - hh], [ax + hw, cy], [ax, cy + hh], [ax - hw, cy]], 0, "rgba(255,236,210,.1)");
    x.strokeStyle = "rgba(255,236,210,.22)"; x.lineWidth = Math.max(1, R0 * .05); x.beginPath(); x.moveTo(ax - hw * .86, cy); x.lineTo(ax, cy - hh * .86); x.lineTo(ax + hw * .86, cy); x.stroke(); // chamfer light
    x.strokeStyle = "rgba(0,0,0,.5)"; x.lineWidth = Math.max(1, R0 * .035); x.beginPath(); x.moveTo(ax - hw, cy); x.lineTo(ax, cy + hh); x.lineTo(ax + hw, cy); x.moveTo(ax, cy + hh); x.lineTo(ax, ay + hh); x.stroke();
    return { c: c, ax: ax, ay: ay, R0: R0, top: Hd };
  }
  function bowlSprite(sd, R0) { // iron fire-bowl with a baked glow (finial on some buttresses)
    var r = rnd(sd), Wd = R0 * 4.6, Hd = R0 * 4.4, c = mk(Wd, Hd), x = c.getContext("2d"), ax = Wd / 2, ay = Hd - R0 * .7, bt = ay - R0 * 1.0;
    x.save(); x.globalCompositeOperation = "lighter"; var gl = x.createRadialGradient(ax, bt - R0 * .5, 0, ax, bt - R0 * .5, R0 * 2.2); gl.addColorStop(0, "rgba(255,150,60,.5)"); gl.addColorStop(1, "rgba(255,90,20,0)"); x.fillStyle = gl; x.fillRect(0, 0, Wd, Hd); x.restore();
    x.fillStyle = "#14100d"; x.beginPath(); x.moveTo(ax - R0 * .16, ay); x.lineTo(ax + R0 * .16, ay); x.lineTo(ax + R0 * .1, bt + R0 * .2); x.lineTo(ax - R0 * .1, bt + R0 * .2); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(ax - R0 * .72, bt - R0 * .05); x.quadraticCurveTo(ax - R0 * .55, bt + R0 * .5, ax, bt + R0 * .52); x.quadraticCurveTo(ax + R0 * .55, bt + R0 * .5, ax + R0 * .72, bt - R0 * .05); x.closePath(); x.fillStyle = "#1c1612"; x.fill(); x.strokeStyle = "rgba(255,170,80,.55)"; x.lineWidth = Math.max(1, R0 * .05); x.stroke();
    var fg = x.createLinearGradient(0, bt - R0 * 1.3, 0, bt); fg.addColorStop(0, "rgba(255,240,170,.95)"); fg.addColorStop(.5, "rgba(255,150,40,.95)"); fg.addColorStop(1, "rgba(220,60,10,.9)"); x.fillStyle = fg;
    x.beginPath(); x.moveTo(ax + R0 * .06, bt - R0 * 1.3); x.quadraticCurveTo(ax + R0 * .62, bt - R0 * .45, ax + R0 * .4, bt); x.lineTo(ax - R0 * .4, bt); x.quadraticCurveTo(ax - R0 * .6, bt - R0 * .5, ax + R0 * .06, bt - R0 * 1.3); x.fill();
    return { c: c, ax: ax, ay: ay, R0: R0, top: Hd };
  }
  function heapSprite(face, sd, R0, O_) { // a little pile of fallen stones: 4-6 small blocks / rocks, back to front
    var r = rnd(sd), Wd = R0 * 3, Hd = R0 * 2.6, c = mk(Wd, Hd), x = c.getContext("2d"), ax = Wd / 2, ay = Hd - R0 * .55, L = [];
    for (var q = 0; q < 4 + ((r() * 3) | 0); q++) L.push({ dx: (r() - .5) * R0 * 1.5, dy: -r() * R0 * .55, rr: R0 * (.38 + r() * .3), sd: sd + q * 13 });
    L.sort(function (A, B) { return A.dy - B.dy; });
    L.forEach(function (it) { var sp = boulderSprite(face, O_.heapShape || "round", it.sd, it.rr, O_); x.drawImage(sp.c, ax + it.dx - sp.ax, ay + it.dy - sp.ay); });
    return { c: c, ax: ax, ay: ay, R0: R0, top: Hd };
  }
  function kindSprite(face, kd, sd, px, O) { var o = { tint: O.tint || null, base: avgCol(face), tone: O.tone || 0, texZoom: kd.texZoom || O.texZoom, sx: kd.sx, sy: kd.sy, heapShape: kd.heapShape };
    if (kd.shape === "cap") return capSprite(face, sd, px, o); if (kd.shape === "bowl") return bowlSprite(sd, px); if (kd.shape === "heap") return heapSprite(face, sd, px, o); return boulderSprite(face, kd.shape || "round", sd, px, o); }
  // sprite table: O.kinds = [{id, shape, n, w (weight in random picks; 0 = feature only), sx, sy, texZoom}]; returns { list, ids: {id: [idx..]}, pick: [[cumW, id]..] }
  function buildSprites(face, S, seed, TN) { if (S.outcrops && TN !== undefined) S.outcrops = Object.assign({}, S.outcrops, { tint: TN }); var O = S.outcrops, T = { list: [], ids: {}, pick: [], tot: 0 }; if (!O || !O.on) return T;
    var K = O.kinds || [{ id: "main", shape: O.shape || "round", n: O.variants || 8, w: 1 }];
    K.forEach(function (kd, ki) { var ids = T.ids[kd.id] = []; for (var v = 0; v < (kd.n || 4); v++) { ids.push(T.list.length); T.list.push(kindSprite(face, kd, seed + 900 + ki * 131 + v * 17, kd.px || O.px || 48, O)); }
      if (kd.w > 0) { T.tot += kd.w; T.pick.push([T.tot, kd.id]); } });
    return T; }

  // straight exposed runs (a run = consecutive rim wall tiles whose same side is open ground). side: 0 N, 1 E, 2 S, 3 W of the wall tile that faces open ground
  var RUNDIRS = [[1, 0, 0, 1, 2], [1, 0, 0, -1, 0], [0, 1, 1, 0, 1], [0, 1, -1, 0, 3]];
  function straightRuns(d, D) { var out = [];
    function ex(a, b, ox, oy) { var nk = b * d.w + a; return a >= 0 && b >= 0 && a < d.w && b < d.h && tile(d, a, b) === WALL && D[nk] === 1 && tile(d, a + ox, b + oy) !== WALL; }
    for (var dd = 0; dd < 4; dd++) { var dx = RUNDIRS[dd][0], dy = RUNDIRS[dd][1], ox = RUNDIRS[dd][2], oy = RUNDIRS[dd][3], side = RUNDIRS[dd][4];
      for (var j = 0; j < d.h; j++) for (var i = 0; i < d.w; i++) { if (!ex(i, j, ox, oy) || ex(i - dx, j - dy, ox, oy)) continue;
        var a = i, b = j, ks = []; while (ex(a, b, ox, oy)) { ks.push(b * d.w + a); a += dx; b += dy; } out.push({ side: side, k: ks, dx: dx, dy: dy }); } }
    return out; }
  // irregular big breaks along long runs: buttress (taller, capped), alcove with a brazier, collapsed section. Writes KD (1 pillar, 3 alcove, 4 collapse) and HM.
  function placeFeatures(d, KD, HM, runs, S, seed) { var F = S.features, st = { pillars: 0, alcoves: 0, collapses: 0 }; if (!F || !F.on) return st; var r = rnd(seed + 133);
    runs.forEach(function (R) { var L = R.k.length; if (L < (F.minRun || 5)) return; var vis = R.side === 1 || R.side === 2, Wt = vis ? F.weights : (F.hidden || {}), tot = 0, id;
      for (id in Wt) tot += Wt[id]; if (tot <= 0) return;
      var t = 1 + Math.floor(r() * (F.gap[1] - 1));
      while (t < L - 1) { var u = r() * tot, ty = null; for (id in Wt) { if ((u -= Wt[id]) < 0) { ty = id; break; } }
        var ti = Math.floor(t), k = R.k[ti];
        if (ty === "collapse") { var len = F.collapseLen[0] + Math.floor(r() * (F.collapseLen[1] - F.collapseLen[0] + 1)); len = Math.min(len, L - 1 - ti); var ok = true; for (var q = 0; q < len; q++) if (KD[R.k[ti + q]]) ok = false;
          if (ok && len > 0) { for (q = 0; q < len; q++) { var kk = R.k[ti + q]; KD[kk] = 4; HM[kk] = F.collapseMul[0] + r() * (F.collapseMul[1] - F.collapseMul[0]); } st.collapses++; t += len; } }
        else if (ty === "pillar" && !KD[k]) { KD[k] = 1; HM[k] = 1 + F.pillarAdd[0] + r() * (F.pillarAdd[1] - F.pillarAdd[0]); st.pillars++; }
        else if (ty === "alcove" && !KD[k]) { KD[k] = 3; HM[k] = 1; st.alcoves++; }
        t += F.gap[0] + r() * (F.gap[1] - F.gap[0]); } });
    return st; }

  // outcrops: painted fallen blocks / boulders on the rim tops. Rhythm comes from runs (irregular gaps with a few long ones, clusters of 2-3 with
  // one big and the rest small, heavy-tailed sizes, a density that drifts along the wall) instead of a chance per tile. Each sits ON a wall tile's top.
  function placeOutcrops(d, D, KD, S, seed, runs, T) { // BL[k] = [{u,v,r,s,si}] in tile units on the top of rim tile k
    var O = S.outcrops; if (!O || !O.on || !T.list.length) return null; var BL = {}, r = rnd(seed + 77), cnt = 0, RH = O.rhythm || { gap: [.6, 2.6], gapPow: 1.8, cluster: .3, clusterN: [2, 3], spread: .7, sizePow: 2, big: .1, bigMul: 1.6, smallMul: .6, density: [.7, 1.5], densityScale: .22 };
    function pickKind() { var u = r() * T.tot; for (var q = 0; q < T.pick.length; q++) if (u < T.pick[q][0]) { var ids = T.ids[T.pick[q][1]]; return ids[(r() * ids.length) | 0]; } var a0 = T.ids[T.pick[0][1]]; return a0[0]; }
    function sz(small) { var v = O.r[0] + (O.r[1] - O.r[0]) * Math.pow(r(), RH.sizePow); if (!small && r() < RH.big) v *= RH.bigMul; if (small) v *= RH.smallMul; return Math.max(O.r[0] * .7, v); }
    function add(k, o) { (BL[k] || (BL[k] = [])).push(o); cnt++; }
    var cn = [[0, 1, 1, 0], [1, 2, 1, 1], [2, 3, 0, 1], [3, 0, 0, 0]], i, j, k;
    runs.forEach(function (R) { var Ln = R.k.length, side = R.side, k0 = R.k[0], x0 = k0 % d.w, y0 = (k0 / d.w) | 0;
      var dn = RH.density[0] + (RH.density[1] - RH.density[0]) * fbm(x0 * RH.densityScale, y0 * RH.densityScale, seed + 5); // slow drift: thick stretches and bare stretches
      var t = r() * RH.gap[1] * .6;
      while (t < Ln) { var nm = r() < RH.cluster ? RH.clusterN[0] + ((r() * (RH.clusterN[1] - RH.clusterN[0] + 1)) | 0) : 1;
        for (var m = 0; m < nm; m++) { var tt = t + (m ? m * RH.spread * (.35 + r() * .65) : 0); if (tt >= Ln) break; var ti = Math.floor(tt), fr = tt - ti, kk = R.k[ti]; if ((BL[kk] || []).length >= 3) continue;
          var bi = O.inset[0] + r() * (O.inset[1] - O.inset[0]), small = m > 0;
          add(kk, { u: [fr, 1 - bi, fr, bi][side], v: [bi, fr, 1 - bi, fr][side], r: sz(small), s: (r() * 1e6) | 0, si: pickKind() }); }
        t += (RH.gap[0] + (RH.gap[1] - RH.gap[0]) * Math.pow(r(), RH.gapPow)) / dn; } });
    for (j = 0; j < d.h; j++) for (i = 0; i < d.w; i++) {
      k = j * d.w + i; if (d.tiles[k] !== WALL || D[k] !== 1) continue;
      var sd = [tile(d, i, j - 1) !== WALL, tile(d, i + 1, j) !== WALL, tile(d, i, j + 1) !== WALL, tile(d, i - 1, j) !== WALL];
      for (var c = 0; c < 4; c++) if (sd[cn[c][0]] && sd[cn[c][1]] && r() < O.corner) { var ci = cn[c][2], cj = cn[c][3]; // convex corners (stair steps, run ends): one bigger outcrop over the corner
        add(k, { u: ci ? 1 - O.cornerIn : O.cornerIn, v: cj ? 1 - O.cornerIn : O.cornerIn, r: O.cornerR[0] + r() * (O.cornerR[1] - O.cornerR[0]), s: (r() * 1e6) | 0, si: pickKind() }); }
      if (!sd[0] && !sd[1] && !sd[2] && !sd[3] && r() < O.diag) add(k, { u: .5, v: .5, r: O.r[1], s: (r() * 1e6) | 0, si: pickKind() }); // touches ground only diagonally (inner corner of a step)
      if (KD[k] === 4 && O.collapseBlocks) { var nb = 1 + ((r() * 2) | 0); for (var q = 0; q < nb; q++) add(k, { u: .22 + r() * .56, v: .22 + r() * .56, r: O.cornerR[0] + r() * (O.cornerR[1] - O.cornerR[0]) * 1.1, s: (r() * 1e6) | 0, si: pickKind() }); } // tumbled blocks on a collapsed section
      if (KD[k] === 1 && T.ids.cap) { var cp = T.ids.cap; add(k, { u: .5, v: .5, r: O.capR || .42, s: 0, si: cp[(r() * cp.length) | 0], cap: 1 }); if (T.ids.bowl && r() < (O.bowlChance || 0)) add(k, { u: .5, v: .5, r: O.bowlR || .3, s: 0, si: T.ids.bowl[0], cap: 2 }); }
      if (BL[k]) BL[k].sort(function (A, B) { return (A.cap || 0) - (B.cap || 0) || ((A.u + A.v) - (B.u + B.v)); });
    }
    // safety net: never more than maxPlain undecorated cubes in a row along a straight exposed run
    var MP = O.maxPlain || 4;
    runs.forEach(function (R) { var plain = 0, lim = 2 + ((r() * (MP - 1)) | 0);
      for (var q = 0; q < R.k.length; q++) { var kk = R.k[q];
        if (BL[kk] || KD[kk]) { plain = 0; lim = 2 + ((r() * (MP - 1)) | 0); } else if (++plain > lim) { lim = 2 + ((r() * (MP - 1)) | 0); var tf = .25 + r() * .5, bi2 = O.inset[0] + r() * (O.inset[1] - O.inset[0]);
          add(kk, { u: [tf, 1 - bi2, tf, bi2][R.side], v: [bi2, tf, 1 - bi2, tf][R.side], r: sz(false), s: (r() * 1e6) | 0, si: pickKind() }); plain = 0; } } });
    var rM = Math.max(O.r[1] * (RH.bigMul || 1), O.cornerR[1] * 1.1, O.capR || 0, (O.bowlR || 0) * 3.2);
    return { L: BL, n: cnt, rMax: rM };
  }

  // ---------- bake (once per zone build) ----------
  function bake(x, d, T, h, ISO) {
    var t0 = performance.now(); if (W !== false) W = null; atlasReset(0, 0); if (!CFG || !root.ABZoneGfx) return;
    var ZW = root.ABZoneGfx.wall(d); if (!ZW) return; var SC = (CFG.sets || {})[ZW.id]; if (!SC || SC.off) return; // sets.<id>.off:true = this zone keeps the old wall blocks (towns: v84v-town can take over the border)
    var face = IMG[SC.face]; if (!face) { W = false; return; } // art still loading: re-bake when it lands
    var LO = low(), S = Object.assign({}, CFG.styles[SC.style] || CFG.styles.masonry), SO = SC.styleOver || {}; Object.keys(SO).forEach(function (k) { S[k] = SO[k] && typeof SO[k] === "object" && !Array.isArray(SO[k]) && S[k] && typeof S[k] === "object" ? Object.assign({}, S[k], SO[k]) : SO[k]; }); // v91h: per-set style tweaks (sets.<id>.styleOver, one level deep)
    var E = Object.assign({}, (CFG.edge || {})[d.kind] || (CFG.edge || {}).dungeon || {});
    if (LO && CFG.low) { if (CFG.low.rubble != null) S.rubble *= CFG.low.rubble; if (CFG.low.lip === false) S.lip = 0; }
    var ZC = root.ABZoneGfx.cfg(), ZS = ZC && ZC.sets && ZC.sets[ZW.id] || {}, BD = (ZS.live || {}).backdrop || { col: "#030304", alpha: .7 };
    var bdUrl = "assets/zonegfx/" + ((ZS.use || {})[BD.img || "backdrop"] || (ZW.id + "/" + (BD.img || "backdrop") + ".webp")), bdImg = IMG[bdUrl];
    if (bdImg === undefined) { IMG[bdUrl] = null; var bi = new Image(); bi.onload = bi.onerror = function () { IMG[bdUrl] = bi.naturalWidth ? bi : 0; if (W === false && root.ABZoneGfx) { W = null; root.ABZoneGfx.rebuild(); } }; bi.src = bdUrl; }
    if (bdImg === undefined || bdImg === null) { W = false; return; } // backdrop art loading: re-bake when it lands (0 = missing: plain colour)
    var seed = (d.seed || 1) * 31 + 7, span = CFG.span || 4, n = d.w * d.h, D = tileDist(d), HM = new Float32Array(n).fill(1), KD = new Uint8Array(n);
    // heights: rim courses vary along the run, pillars break long straight runs, the odd crumbled section
    for (var j = 0; j < d.h; j++) for (var i = 0; i < d.w; i++) {
      var k = j * d.w + i; if (d.tiles[k] !== WALL) continue;
      var hv = S.heightAmp ? (fbm(i / S.heightWave, j / S.heightWave, seed + 3) - .5) * 2 * S.heightAmp : 0; if (S.heightStep) hv = Math.round(hv / S.heightStep) * S.heightStep;
      if (D[k] !== 1) continue; HM[k] = 1 + hv; // interior mass stays level (it fades into the backdrop); only the rim varies
      if (hash(i, j, seed + 5) < S.crumble) { KD[k] = 2; HM[k] = S.crumbleMul + hash(i, j, seed + 6) * .08; }
    }
    var RUNS = straightRuns(d, D), FT = placeFeatures(d, KD, HM, RUNS, S, seed); // buttresses / alcoves / collapsed sections, irregularly spaced along the long runs
    // face strips (south / east shade, plain / pillar)
    var fS = faceStrip(face, S, span, ZW.shS || "rgba(0,0,0,.3)", false, seed + 11), fE = faceStrip(face, S, span, ZW.shE || "rgba(0,0,0,.45)", false, seed + 12);
    var FW = (S.features && S.features.on && S.features.weights) || {}, hasP = FW.pillar > 0, hasA = FW.alcove > 0;
    var pS = hasP ? faceStrip(face, S, span, ZW.shS || "rgba(0,0,0,.3)", true, seed + 13) : fS, pE = hasP ? faceStrip(face, S, span, ZW.shE || "rgba(0,0,0,.45)", true, seed + 14) : fE;
    var aS = hasA ? faceStrip(face, S, span, ZW.shS || "rgba(0,0,0,.3)", "alcove", seed + 15) : fS, aE = hasA ? faceStrip(face, S, span, ZW.shE || "rgba(0,0,0,.45)", "alcove", seed + 16) : fE;
    // roof (wall tops, world space, R px per tile)
    var R = LO && CFG.low && CFG.low.roofRes ? CFG.low.roofRes : (CFG.roofRes || 32), RC = mk(d.w * R, d.h * R), rx = RC.getContext("2d"), rr = rnd(seed + 21);
    // two layers of the painted top, rotated off the grid at different scales: no straight texture seams, no visible repeat
    var TL = CFG.topLayers || [[2.5, 17, 1], [1.7, -38, .5]];
    for (var tl = 0; tl < TL.length; tl++) { var tp = rx.createPattern(ZW.top, "repeat"), kt = R * TL[tl][0] / ZW.top.width, an = TL[tl][1] * Math.PI / 180;
      if (tp.setTransform) tp.setTransform(new DOMMatrix([kt * Math.cos(an), kt * Math.sin(an), -kt * Math.sin(an), kt * Math.cos(an), R * 7.3 * tl, R * 3.1 * tl]));
      rx.globalAlpha = TL[tl][2]; rx.fillStyle = tp; rx.fillRect(0, 0, RC.width, RC.height); }
    rx.globalAlpha = 1; rx.fillStyle = "rgba(255,232,200,0.06)"; rx.fillRect(0, 0, RC.width, RC.height);
    var TT = SC.topTint; if (TT) { rx.globalAlpha = TT.alpha == null ? .4 : TT.alpha; rx.fillStyle = TT.col || "#000000"; rx.fillRect(0, 0, RC.width, RC.height); rx.globalAlpha = 1; } // v91h: per-set wall-top tint (darker basalt, not grey)
    var TG = SC.topGlow; if (TG && ZW.glow && !LO) { var gp = rx.createPattern(ZW.glow, "repeat"), kq = R * (TG.tiles || 3) / ZW.glow.width; // v91h: the zone's seam glow baked onto the wall tops (static; not on Low)
      if (gp.setTransform) gp.setTransform(new DOMMatrix([kq, 0, 0, kq, R * 1.7, R * .9])); rx.globalCompositeOperation = "lighter"; rx.globalAlpha = TG.alpha == null ? .5 : TG.alpha; rx.fillStyle = gp; rx.fillRect(0, 0, RC.width, RC.height); rx.globalAlpha = 1; rx.globalCompositeOperation = "source-over"; }
    for (j = 0; j < d.h; j++) for (i = 0; i < d.w; i++) { // big soft light/dark patches so the tops don't read as tiles
      k = j * d.w + i; if (d.tiles[k] !== WALL || D[k] > 3 || rr() > .55) continue;
      var bx = (i + rr()) * R, by = (j + rr()) * R, br = R * (.6 + rr() * 1.1), dv = (rr() - .5) * 2 * S.tint * 1.4, gr = rx.createRadialGradient(bx, by, 0, bx, by, br), cc = dv > 0 ? "255,236,210" : "0,0,0";
      gr.addColorStop(0, "rgba(" + cc + "," + Math.abs(dv).toFixed(3) + ")"); gr.addColorStop(1, "rgba(" + cc + ",0)"); rx.fillStyle = gr; rx.fillRect(bx - br, by - br, br * 2, br * 2);
    }
    function copingRun(a0, a1, line, side) { // coping stones along one straight exposed top edge (side 0 N,1 E,2 S,3 W) from a0 to a1 (tiles); joints run free of the tile grid
      var bw = S.coping * R, t = a0 - rr() * S.copingLen[1];
      while (t < a1) {
        var L = S.copingLen[0] + rr() * (S.copingLen[1] - S.copingLen[0]), t0 = Math.max(a0, t), t1 = Math.min(a1, t + L); t += L; if (t1 - t0 < .04) continue;
        var miss = rr() < S.chip * 2.5, inset = rr() * bw * .25, X, Y, Wd, Hd;
        if (side === 0) { X = t0 * R; Y = line * R + inset; Wd = (t1 - t0) * R; Hd = bw; } else if (side === 2) { X = t0 * R; Y = line * R + R - bw - inset; Wd = (t1 - t0) * R; Hd = bw; }
        else if (side === 3) { X = line * R + inset; Y = t0 * R; Wd = bw; Hd = (t1 - t0) * R; } else { X = line * R + R - bw - inset; Y = t0 * R; Wd = bw; Hd = (t1 - t0) * R; }
        if (miss) { rx.fillStyle = "rgba(0,0,0,.28)"; rx.fillRect(X, Y, Wd, Hd); }
        else { rx.fillStyle = "rgba(255,236,210," + (S.copingLight * (.6 + rr() * .7)).toFixed(3) + ")"; rx.fillRect(X + .5, Y + .5, Wd - 1, Hd - 1);
          rx.strokeStyle = "rgba(0,0,0,.35)"; rx.lineWidth = Math.max(1, R * .03); rx.strokeRect(X + .5, Y + .5, Wd - 1, Hd - 1); }
      }
    }
    function exposed(i, j, side) { return tile(d, i, j) === WALL && D[j * d.w + i] === 1 && tile(d, i + [0, 1, 0, -1][side], j + [-1, 0, 1, 0][side]) !== WALL; }
    if (S.coping) for (var sdc = 0; sdc < 4; sdc++) {
      var hz = sdc === 0 || sdc === 2, LN = hz ? d.h : d.w, AL = hz ? d.w : d.h;
      for (var ln = 0; ln < LN; ln++) { var st0 = -1;
        for (var al = 0; al <= AL; al++) { var ex_ = al < AL && (hz ? exposed(al, ln, sdc) : exposed(ln, al, sdc));
          if (ex_ && st0 < 0) st0 = al; else if (!ex_ && st0 >= 0) { copingRun(st0, al, ln, sdc); st0 = -1; } } }
    }
    function rimRock(i, j, side) { // rock style: irregular lit rim along the exposed edge
      var x0 = i * R, y0 = j * R, n2 = 6; rx.beginPath();
      for (var q = 0; q <= n2; q++) { var tq = q / n2, dd = R * (.05 + fbm((i + tq) * 1.7, j * 1.7 + side, seed + 31) * .16), px, py;
        if (side === 0) { px = x0 + tq * R; py = y0 + dd; } else if (side === 2) { px = x0 + tq * R; py = y0 + R - dd; } else if (side === 3) { px = x0 + dd; py = y0 + tq * R; } else { px = x0 + R - dd; py = y0 + tq * R; }
        q ? rx.lineTo(px, py) : rx.moveTo(px, py); }
      rx.strokeStyle = "rgba(255,236,210," + (S.copingLight + .05).toFixed(3) + ")"; rx.lineWidth = Math.max(1, R * .05); rx.stroke();
    }
    var RT = SC.rockTint ? Object.assign({}, SC.rockTint, { seamImg: SC.rockTint.seam ? (ZW.glow || null) : null }) : null; // v91h walls2: themed outcrops / rubble
    function stone(cx_, x, y, r, pat) { // little painted stone: textured blob, shadow under, lit top-left
      cx_.save(); cx_.fillStyle = "rgba(0,0,0,.35)"; cx_.beginPath(); cx_.ellipse(x + r * .25, y + r * .3, r * 1.05, r * .8, 0, 0, 7); cx_.fill();
      cx_.beginPath(); var n3 = 7, a0 = rr() * 6.28; for (var q = 0; q < n3; q++) { var an = a0 + q / n3 * 6.283, rq = r * (.75 + rr() * .4); q ? cx_.lineTo(x + Math.cos(an) * rq, y + Math.sin(an) * rq * .8) : cx_.moveTo(x + Math.cos(an) * rq, y + Math.sin(an) * rq * .8); } cx_.closePath();
      cx_.fillStyle = pat; cx_.fill(); var g = cx_.createLinearGradient(x - r, y - r, x + r, y + r); g.addColorStop(0, "rgba(255,236,210,.28)"); g.addColorStop(.5, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.4)"); cx_.fillStyle = g; cx_.fill();
      if (RT && RT.col) { cx_.save(); cx_.clip(); cx_.globalAlpha = RT.alpha == null ? .5 : RT.alpha; cx_.fillStyle = RT.col; cx_.fillRect(x - r * 2, y - r * 2, r * 4, r * 4); cx_.restore(); } // v91h walls2: themed rubble
      cx_.restore();
    }
    var spR = rx.createPattern(fS.c, "repeat");
    for (j = 0; j < d.h; j++) for (i = 0; i < d.w; i++) {
      k = j * d.w + i; if (d.tiles[k] !== WALL || D[k] !== 1) continue;
      var sides = [tile(d, i, j - 1) !== WALL, tile(d, i + 1, j) !== WALL, tile(d, i, j + 1) !== WALL, tile(d, i - 1, j) !== WALL];
      if (!S.coping) for (var sd2 = 0; sd2 < 4; sd2++) if (sides[sd2]) rimRock(i, j, sd2);
      if (KD[k] === 1) { var pg = rx.createRadialGradient((i + .45) * R, (j + .45) * R, R * .1, (i + .5) * R, (j + .5) * R, R * .7); pg.addColorStop(0, "rgba(255,236,210,.12)"); pg.addColorStop(1, "rgba(0,0,0,.18)"); rx.fillStyle = pg; rx.fillRect(i * R, j * R, R, R); }
      if (KD[k] === 2 || KD[k] === 4) { var cg = rx.createRadialGradient((i + .5) * R, (j + .5) * R, 0, (i + .5) * R, (j + .5) * R, R * .75); cg.addColorStop(0, "rgba(0,0,0,.3)"); cg.addColorStop(1, "rgba(0,0,0,0)"); rx.fillStyle = cg; rx.fillRect((i - .25) * R, (j - .25) * R, R * 1.5, R * 1.5); for (var q2 = 0; q2 < (KD[k] === 4 ? 10 : 5); q2++) stone(rx, (i + .12 + rr() * .76) * R, (j + .12 + rr() * .76) * R, R * (.06 + rr() * (KD[k] === 4 ? .14 : .08)), spR); }
      // corner chips where two exposed edges meet (convex corner): knocked-off corner, so the outline isn't a hard square
      var cn = [[0, 1, 1, 0], [1, 2, 1, 1], [2, 3, 0, 1], [3, 0, 0, 0]];
      for (var c2 = 0; c2 < 4; c2++) if (sides[cn[c2][0]] && sides[cn[c2][1]]) { var ccx = (i + cn[c2][2]) * R, ccy = (j + cn[c2][3]) * R, cr = R * (.18 + rr() * .14);
        var gc = rx.createRadialGradient(ccx, ccy, 0, ccx, ccy, cr); gc.addColorStop(0, "rgba(0,0,0,.45)"); gc.addColorStop(1, "rgba(0,0,0,0)"); rx.fillStyle = gc; rx.fillRect(ccx - cr, ccy - cr, cr * 2, cr * 2); }
    }
    // edge fade into the backdrop (roof + ground under the wall mass) along a noisy distance field
    var M = fadeMask(d, E, BD.col || "#030304", seed + 41), bdT = BD.tiles || 6, MR = M;
    if (E.rimFadeMax != null && E.rimFadeMax < 1) { // zone-border rims stay solid (a rubble bank you can read), only what is behind them fades
      var mc = mk(M.c.width, M.c.height), mx = mc.getContext("2d"), Rm = M.c.width / d.w; mx.drawImage(M.c, 0, 0); mx.globalCompositeOperation = "destination-out";
      var st = (1 - E.rimFadeMax).toFixed(3), reach = E.rimSolidReach || 1.1; // solid next to the open ground, back to the noisy fade toward the outer edge
      for (k = 0; k < n; k++) if (d.tiles[k] === WALL && D[k] === 1) { var ti = k % d.w, tj = (k / d.w) | 0, X0 = ti * Rm, Y0 = tj * Rm;
        var sds = [[tile(d, ti, tj - 1) !== WALL, X0, Y0, X0, Y0 + Rm * reach], [tile(d, ti + 1, tj) !== WALL, X0 + Rm, Y0, X0 + Rm - Rm * reach, Y0], [tile(d, ti, tj + 1) !== WALL, X0, Y0 + Rm, X0, Y0 + Rm - Rm * reach], [tile(d, ti - 1, tj) !== WALL, X0, Y0, X0 + Rm * reach, Y0]], any = false;
        for (var q7 = 0; q7 < 4; q7++) { var S7 = sds[q7]; if (!S7[0]) continue; any = true; var g7 = mx.createLinearGradient(S7[1], S7[2], S7[3], S7[4]); g7.addColorStop(0, "rgba(0,0,0," + st + ")"); g7.addColorStop(.55, "rgba(0,0,0," + (st * .6).toFixed(3) + ")"); g7.addColorStop(1, "rgba(0,0,0,0)"); mx.fillStyle = g7; mx.fillRect(X0 - Rm * .2, Y0 - Rm * .2, Rm * 1.4, Rm * 1.4); }
        if (!any) { mx.fillStyle = "rgba(0,0,0," + (st * .5).toFixed(3) + ")"; mx.fillRect(X0, Y0, Rm, Rm); }
        if (M.fa[k] > E.rimFadeMax) M.fa[k] = E.rimFadeMax; }
      MR = { c: mc, fa: M.fa };
    }
    paintVoid(rx, R, d, MR, BD, bdImg, bdT);
    // ground: irregular AO and rubble along the foot of every wall, corner piles; backdrop under the faded wall mass
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0);
    paintVoid(x, T, d, M, BD, bdImg, bdT);
    var spG = x.createPattern(fS.c, "repeat"); if (spG.setTransform) { var kg = T * .9 / fS.fw; spG.setTransform(new DOMMatrix([kg, 0, 0, kg, 0, 0])); }
    var rg = rnd(seed + 51), oldR = rr; rr = rg;
    function ao(px, py, r, a) { var g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, "rgba(0,0,0," + a.toFixed(3) + ")"); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }
    var rub = 0, piles = 0;
    for (j = 0; j < d.h; j++) for (i = 0; i < d.w; i++) {
      k = j * d.w + i; if (d.tiles[k] === WALL) continue; var tt = d.tiles[k]; if (tt === 4) continue; // not on lava / water
      var wN = tile(d, i, j - 1) === WALL, wS = tile(d, i, j + 1) === WALL, wW = tile(d, i - 1, j) === WALL, wE = tile(d, i + 1, j) === WALL;
      var ed = [[wN, 0, -1], [wS, 0, 1], [wW, -1, 0], [wE, 1, 0]];
      for (var e2 = 0; e2 < 4; e2++) { if (!ed[e2][0]) continue; var ex = ed[e2][1], ey = ed[e2][2];
        for (var q3 = 0; q3 < 4; q3++) { var tq = (q3 + rg()) / 4, px = (i + .5 + ex * .5 + (ey ? 0 : 0)) * T, py = (j + .5 + ey * .5) * T; if (ex) py = (j + tq) * T; else px = (i + tq) * T;
          ao(px - ex * T * .05, py - ey * T * .05, T * (.28 + rg() * .3), S.aoBase * (1 - S.aoNoise * .5 + rg() * S.aoNoise)); }
        var nr = Math.floor(S.rubble * 3 * rg() + S.rubble), wkk = (j + ey) * d.w + i + ex; if (KD[wkk] === 4) nr = Math.round(nr * ((S.features && S.features.collapseRubble) || 2.5)); // spill from a collapsed section
        for (var q4 = 0; q4 < nr; q4++) { var tq2 = .1 + rg() * .8, off = .05 + rg() * .2, sx = ex ? (i + .5 + ex * (.5 - off)) : (i + tq2), sy = ey ? (j + .5 + ey * (.5 - off)) : (j + tq2);
          stone(x, sx * T, sy * T, T * (S.rubbleSize[0] + rg() * (S.rubbleSize[1] - S.rubbleSize[0])), spG); rub++; }
      }
      var cs = [[wN && wW, 0, 0], [wN && wE, 1, 0], [wS && wW, 0, 1], [wS && wE, 1, 1]]; // inside corners (incl. staircase steps): darker nook + rubble pile
      for (var c3 = 0; c3 < 4; c3++) { if (!cs[c3][0] || rg() > S.cornerPile) continue; var qx = (i + cs[c3][1]) * T, qy = (j + cs[c3][2]) * T, sx2 = cs[c3][1] ? -1 : 1, sy2 = cs[c3][2] ? -1 : 1;
        ao(qx, qy, T * .55, S.aoBase * .9); piles++;
        for (var q5 = 0; q5 < 5; q5++) { var rr2 = rg() * .26, an2 = rg() * 1.57; stone(x, qx + sx2 * Math.cos(an2) * rr2 * T + sx2 * T * .04, qy + sy2 * Math.sin(an2) * rr2 * T + sy2 * T * .04, T * (S.rubbleSize[0] + rg() * S.rubbleSize[1]), spG); rub++; } }
      // outside corners of the wall mass (floor tile touching a wall only diagonally): scree spilling round the corner
      var dg = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
      for (var c4 = 0; c4 < 4; c4++) { var di = dg[c4][0], dj = dg[c4][1]; if (tile(d, i + di, j + dj) !== WALL || tile(d, i + di, j) === WALL || tile(d, i, j + dj) === WALL || rg() > S.cornerPile * .7) continue;
        var ox = (i + (di > 0 ? 1 : 0)) * T, oy = (j + (dj > 0 ? 1 : 0)) * T; ao(ox, oy, T * .35, S.aoBase * .6);
        for (var q6 = 0; q6 < 3; q6++) { stone(x, ox - di * rg() * T * .22, oy - dj * rg() * T * .22, T * (S.rubbleSize[0] + rg() * (S.rubbleSize[1] - S.rubbleSize[0])), spG); rub++; } }
    }
    rr = oldR;
    var FGl = SC.footGlow, fgN = 0; // v91h: baked light leaking from the wall foot + thin glowing cracks onto the floor (data walls.json sets.<id>.footGlow; not on Low)
    if (FGl && !LO) { var rf = rnd(seed + 61), fc = hx(FGl.col || "#ff5a1e"), fcs = fc.join(","), fr = (FGl.r || .34) * T, fa = FGl.alpha == null ? .3 : FGl.alpha;
      x.globalCompositeOperation = "lighter"; x.lineCap = "round"; x.lineJoin = "round";
      for (j = 0; j < d.h; j++) for (i = 0; i < d.w; i++) { k = j * d.w + i; if (d.tiles[k] === WALL || d.tiles[k] === 4) continue;
        var fe = [[tile(d, i, j - 1) === WALL, 0, -1], [tile(d, i, j + 1) === WALL, 0, 1], [tile(d, i - 1, j) === WALL, -1, 0], [tile(d, i + 1, j) === WALL, 1, 0]];
        for (var f2 = 0; f2 < 4; f2++) { if (!fe[f2][0] || rf() > (FGl.chance == null ? .5 : FGl.chance)) continue; var fx = fe[f2][1], fy = fe[f2][2], tq3 = .15 + rf() * .7;
          var gx = (fx ? i + .5 + fx * .5 : i + tq3) * T, gy = (fy ? j + .5 + fy * .5 : j + tq3) * T, rad = fr * (.7 + rf() * .7), gg = x.createRadialGradient(gx, gy, 0, gx, gy, rad);
          gg.addColorStop(0, "rgba(" + fcs + "," + (fa * (.6 + rf() * .4)).toFixed(3) + ")"); gg.addColorStop(1, "rgba(" + fcs + ",0)"); x.fillStyle = gg; x.fillRect(gx - rad, gy - rad, rad * 2, rad * 2); fgN++;
          if (rf() < (FGl.cracks || 0)) { var CL = FGl.crackLen || [.25, .7], len = (CL[0] + rf() * (CL[1] - CL[0])) * T, an = Math.atan2(-fy, -fx) + (rf() - .5) * 1.1, cx0 = gx, cy0 = gy, seg = 4 + (rf() * 3 | 0);
            x.beginPath(); x.moveTo(cx0, cy0); for (var c5 = 0; c5 < seg; c5++) { an += (rf() - .5) * .9; cx0 += Math.cos(an) * len / seg; cy0 += Math.sin(an) * len / seg; x.lineTo(cx0, cy0); }
            x.strokeStyle = "rgba(" + fcs + "," + (fa * .9).toFixed(3) + ")"; x.lineWidth = Math.max(1, T * (FGl.crackW || .03) * 2.6); x.stroke();
            x.strokeStyle = "rgba(255,236,210," + (fa * .8).toFixed(3) + ")"; x.lineWidth = Math.max(.6, T * (FGl.crackW || .03)); x.stroke(); }
        } }
      x.globalCompositeOperation = "source-over"; }
    x.restore();
    var SPT = buildSprites(face, S, seed, RT), OC = placeOutcrops(d, D, KD, S, seed, RUNS, SPT), SPR = SPT.list;
    var hmax = 1; for (k = 0; k < n; k++) if (HM[k] > hmax) hmax = HM[k];
    atlasReset(0, 0);
    W = { d: d, gen: (ISO.gen || 0) + 1, D: D, HM: HM, KD: KD, fS: fS, fE: fE, pS: pS, pE: pE, aS: aS, aE: aE, roof: RC, R: R, span: span, fa: M.fa, voidDist: E.voidDist || 4,
          RUNS: RUNS, skirt: !!ZW.skirt, fog: "rgba(8,6,5,", col: BD.col || "#030304", hmax: hmax * (1 + S.lip) + .05 + (OC ? OC.rMax * 2.2 / ((ISO.wallH * ISO.hs * ISO.cp) || 1) : 0), base: null, id: ZW.id, OC: OC, SPR: SPR, ocA: S.outcrops && S.outcrops.fadeMax != null ? S.outcrops.fadeMax : .6 };
    stats.outcrops = OC ? OC.n : 0;
    stats.bakeMs = +(performance.now() - t0).toFixed(1); stats.set = ZW.id; stats.style = SC.style; stats.rubble = rub; stats.piles = piles; stats.footGlow = fgN;
    stats.pillars = FT.pillars; stats.alcoves = FT.alcoves; stats.collapses = FT.collapses; stats.crumbled = 0; for (k = 0; k < n; k++) if (KD[k] === 2) stats.crumbled++;
  }

  // ---------- per frame ----------
  var ISOv = null, EP = .012;
  function on(d, e, ISO) {
    if (!W || W.d !== d || (ISO && W.gen !== ISO.gen)) return false;
    ISOv = ISO; stats.drawn = 0; stats.skipped = 0; stats.built = 0; stats.cache = CACHE.size; return true;
  }
  function roofFog(fg) { // roof copies with the fog-of-war tint baked in (made on first use)
    var F = W.roofF || (W.roofF = []); if (F[fg]) return F[fg];
    var c = mk(W.roof.width, W.roof.height), x = c.getContext("2d"); x.drawImage(W.roof, 0, 0); x.fillStyle = W.fog + (fg === 2 ? ".38)" : ".28)"); x.fillRect(0, 0, c.width, c.height); return (F[fg] = c);
  }
  function skip(i, j) { var k = j * W.d.w + i; if (W.D[k] >= W.voidDist) { stats.skipped++; return true; } return false; }
  function hMax() { return W ? W.hmax : 1; }
  function paint(e, B, d, i, j, P, s, fg, alpha) { // one wall block onto e (base transform B, block corner (i,j) at P)
    var I = ISOv, k = j * d.w + i, hm = W.HM[k], H = I.wallH * I.hs * I.cp * s * hm, c = I.c, sn = I.sn, p = I.p;
    var ax = c * s, ay = sn * p * s, bx = -sn * s, by = c * p * s, R = W.R, ep = EP;
    function set(a, b, cc, dd, ee, ff) { e.setTransform(B.a * a + B.c * b, B.b * a + B.d * b, B.a * cc + B.c * dd, B.b * cc + B.d * dd, B.a * ee + B.c * ff + B.e, B.b * ee + B.d * ff + B.f); }
    var sm0 = e.imageSmoothingEnabled; e.imageSmoothingEnabled = true; if (alpha !== 1) e.globalAlpha = alpha;
    // top
    set(ax, ay, bx, by, P.x, P.y - H); e.drawImage(fg ? roofFog(fg) : W.roof, i * R - ep * R, j * R - ep * R, R * (1 + 2 * ep), R * (1 + 2 * ep), -ep, -ep, 1 + 2 * ep, 1 + 2 * ep);
    var pil = W.KD[k] === 1, fa = W.fa[k];
    // south face (+y) then east face (+x): drawn where the ground in front is open or the wall in front is lower
    var drewS = false, drewE = false, sk = j + 1, okS = !(W.skirt && j >= d.h - 1), nS = (j + 1) * d.w + i;
    if (okS && (sk >= d.h || tile(d, i, sk) !== WALL || (W.D[nS] < W.voidDist && W.HM[nS] < hm - .01))) {
      var F = pil ? W.pS : W.KD[k] === 3 ? W.aS : W.fS, u0 = ((i % W.span) + W.span) % W.span;
      set(ax, ay, 0, H, P.x + bx, P.y + by - H); e.drawImage(F.c, u0 * F.fw, 0, F.fw, F.h, -ep, -F.lipF, 1 + 2 * ep, 1 + F.lipF); drewS = true;
      var fS_ = sk < d.h && tile(d, i, sk) === WALL ? Math.min(fa, W.fa[nS]) : fa;
      if (fS_ > .04) { e.fillStyle = W.col; e.globalAlpha = alpha * Math.min(.85, fS_ * .7); e.fillRect(-ep, -F.lipF, 1 + 2 * ep, 1 + F.lipF); e.globalAlpha = alpha; }
    }
    var okE = !(W.skirt && i >= d.w - 1), nE = j * d.w + i + 1;
    if (okE && (i + 1 >= d.w || tile(d, i + 1, j) !== WALL || (W.D[nE] < W.voidDist && W.HM[nE] < hm - .01))) {
      var F2 = pil ? W.pE : W.KD[k] === 3 ? W.aE : W.fE, u1 = (((j + 2) % W.span) + W.span) % W.span;
      set(bx, by, 0, H, P.x + ax, P.y + ay - H); e.drawImage(F2.c, u1 * F2.fw, 0, F2.fw, F2.h, -ep, -F2.lipF, 1 + 2 * ep, 1 + F2.lipF); drewE = true;
      var fE_ = i + 1 < d.w && tile(d, i + 1, j) === WALL ? Math.min(fa, W.fa[nE]) : fa;
      if (fE_ > .04) { e.fillStyle = W.col; e.globalAlpha = alpha * Math.min(.85, fE_ * .7); e.fillRect(-ep, -F2.lipF, 1 + 2 * ep, 1 + F2.lipF); e.globalAlpha = alpha; }
    }
    e.setTransform(B);
    if (fg && (drewS || drewE)) { // fog of war over the faces (the top samples a pre-fogged roof, so neighbouring tops never seam)
      e.fillStyle = W.fog + (fg === 2 ? ".38)" : ".28)"); e.beginPath();
      if (drewS) { e.moveTo(P.x + bx, P.y + by - H); e.lineTo(P.x + bx + ax, P.y + by + ay - H); e.lineTo(P.x + bx + ax, P.y + by + ay); e.lineTo(P.x + bx, P.y + by); e.closePath(); }
      if (drewE) { e.moveTo(P.x + ax, P.y + ay - H); e.lineTo(P.x + ax + bx, P.y + ay + by - H); e.lineTo(P.x + ax + bx, P.y + ay + by); e.lineTo(P.x + ax, P.y + ay); e.closePath(); }
      e.fill();
    }
    var BLk = W.OC && W.OC.L[k];
    if (BLk && fa < W.ocA) { // outcrops on this top, back to front; fogged copies so they match the fogged faces
      var oa = alpha;
      for (var bq = 0; bq < BLk.length; bq++) { var bo = BLk[bq], SP = sprFog(bo.si, fg), f = bo.r * s / SP.R0;
        set(1, 0, 0, 1, P.x + bo.u * ax + bo.v * bx, P.y + bo.u * ay + bo.v * by - H); e.drawImage(SP.c, -SP.ax * f, -SP.ay * f, SP.c.width * f, SP.c.height * f); }
      e.setTransform(B); if (oa !== alpha) e.globalAlpha = alpha;
    }
    if (alpha !== 1) e.globalAlpha = 1; e.imageSmoothingEnabled = sm0;
    return (drewS ? 1 : 0) | (drewE ? 2 : 0);
  }
  function sprFog(v, fg) { var S0 = W.SPR[v]; if (!fg) return S0; var F = W.sprF || (W.sprF = {}), key = v * 4 + fg; if (F[key]) return F[key];
    var c = mk(S0.c.width, S0.c.height), x = c.getContext("2d"); x.drawImage(S0.c, 0, 0); x.globalCompositeOperation = "source-atop"; x.fillStyle = W.fog + (fg === 2 ? ".38)" : ".28)"); x.fillRect(0, 0, c.width, c.height);
    return (F[key] = { c: c, ax: S0.ax, ay: S0.ay, R0: S0.R0 }); }
  function bounds(k, s, H, lip) { // tight box of block + outcrops, css px relative to the tile corner P
    var I = ISOv, x0 = -I.sn * s, x1 = I.c * s, y0 = -H * (1 + lip), y1 = (I.sn + I.c) * I.p * s, L = W.OC && W.OC.L[k];
    if (L) { var ax = I.c * s, ay = I.sn * I.p * s, bx = -I.sn * s, by = I.c * I.p * s;
      for (var q = 0; q < L.length; q++) { var bo = L[q], SP = W.SPR[bo.si], f = bo.r * s / SP.R0, sx = bo.u * ax + bo.v * bx, sy = bo.u * ay + bo.v * by - H;
        x0 = Math.min(x0, sx - SP.ax * f); x1 = Math.max(x1, sx + (SP.c.width - SP.ax) * f); y0 = Math.min(y0, sy - SP.ay * f); y1 = Math.max(y1, sy + (SP.c.height - SP.ay) * f); } }
    return { x0: Math.floor(x0) - 2, y0: Math.floor(y0) - 2, x1: Math.ceil(x1) + 2, y1: Math.ceil(y1) + 2 };
  }
  // per-tile block pictures, cached: one picture per drawn rim tile, built once per zoom/DPR (unfogged; fog of war is laid over at draw
  // time with three cheap polygons, so tiles going in and out of sight never rebuild). Picture resolution is capped at picDprMax.
  // One small picture per tile (tried shelf-packed atlas pages: every rebuild dirtied a 2048px page and cost a full-page re-upload/readback,
  // 2x slower in the phone-viewport bench; walls-notes/PROGRESS.md).
  var CACHE = new Map(), NCAP = 0, ATL = { s: 0, n: 0 };
  function atlasReset(s, n) { CACHE.clear(); ATL.s = s; ATL.n = n; ATL.gen = (ATL.gen || 0) + 1; }
  // A canvas is re-sent to the GPU every frame it is drawn; a decoded <img> stays there. So each finished picture is swapped for an image
  // of itself (PNG via toBlob, off the main thread). Until it lands, the canvas is drawn. (phone-viewport bench: 70 tiles 15 ms -> 0.1 ms)
  function toImage(C, gen) {
    try { C.c.toBlob(function (b) { if (!b || gen !== ATL.gen) return; var u = URL.createObjectURL(b), im = new Image();
      im.onload = function () { URL.revokeObjectURL(u); if (gen === ATL.gen) { C.c = im; stats.imgs = (stats.imgs || 0) + 1; } }; im.onerror = function () { URL.revokeObjectURL(u); }; im.src = u; }); } catch (e) { }
  }
  function draw(e, d, i, j, P, s, n, fg, alpha) {
    var k = j * d.w + i, I = ISOv, n0 = n, cap = NCAP || CFG.picDprMax || 0; fg = fg | 0; if (cap && n > cap) n = cap;
    if (ATL.s !== s || ATL.n !== n) atlasReset(s, n);
    var C = CACHE.get(k);
    if (!C) {
      var hm = W.HM[k], H = I.wallH * I.hs * I.cp * s * hm, lip = Math.max(W.fS.lipF, W.pS.lipF), bb = bounds(k, s, H, lip), ox = -bb.x0, oy = -bb.y0,
          pw = Math.ceil((bb.x1 - bb.x0) * n), ph = Math.ceil((bb.y1 - bb.y0) * n), cv = mk(pw, ph);
      var fc = paint(cv.getContext("2d"), new DOMMatrix([n, 0, 0, n, ox * n, oy * n]), d, i, j, { x: 0, y: 0 }, s, 0, 1);
      C = { c: cv, sx: 0, sy: 0, sw: pw, sh: ph, ox: -ox, oy: -oy, w: pw / n, h: ph / n, H: H, fc: fc }; CACHE.set(k, C); stats.built++;
      if (CFG.picToImage !== false && cv.toBlob) toImage(C, ATL.gen);
    }
    if (alpha !== 1) e.globalAlpha = alpha; var sm0 = e.imageSmoothingEnabled; if (n !== n0) e.imageSmoothingEnabled = true;
    e.drawImage(C.c, P.x + C.ox, P.y + C.oy, C.w, C.h); e.imageSmoothingEnabled = sm0;
    if (fg) { // fog of war over top + drawn faces
      var c = I.c, sn = I.sn, p = I.p, ax = c * s, ay = sn * p * s, bx = -sn * s, by = c * p * s, H2 = C.H, X = P.x, Y = P.y;
      e.fillStyle = W.fog + (fg === 2 ? ".38)" : ".28)"); e.beginPath();
      e.moveTo(X, Y - H2); e.lineTo(X + ax, Y + ay - H2); e.lineTo(X + ax + bx, Y + ay + by - H2); e.lineTo(X + bx, Y + by - H2); e.closePath();
      if (C.fc & 1) { e.moveTo(X + bx, Y + by - H2); e.lineTo(X + bx + ax, Y + by + ay - H2); e.lineTo(X + bx + ax, Y + by + ay); e.lineTo(X + bx, Y + by); e.closePath(); }
      if (C.fc & 2) { e.moveTo(X + ax, Y + ay - H2); e.lineTo(X + ax + bx, Y + ay + by - H2); e.lineTo(X + ax + bx, Y + ay + by); e.lineTo(X + ax, Y + ay); e.closePath(); }
      e.fill();
    }
    if (alpha !== 1) e.globalAlpha = 1; stats.drawn++;
  }
  // test hooks (never per frame): the block footprint a wall tile is drawn over, in tiles, and whether it is drawn
  function footprint(d, i, j) { if (!W || W.d !== d || tile(d, i, j) !== WALL) return null; var k = j * d.w + i;
    return { x0: i, y0: j, x1: i + 1, y1: j + 1, drawn: W.D[k] < W.voidDist, dist: W.D[k], h: W.HM[k], kind: W.KD[k], fade: +W.fa[k].toFixed(3) }; }
  // test hook: draw tile (i,j) alone at the current zoom and report how much of its collision square's top, and of each face it shows
  // toward open ground, is covered by opaque art (1 = fully; collision must never be bigger than the art)
  function probe(i, j) { var d = W && W.d, I = ISOv, s = ATL.s || 40; if (!d || !I || tile(d, i, j) !== WALL) return null; var k = j * d.w + i; if (W.D[k] >= W.voidDist) return { drawn: false };
    var cv = mk(s * 6, s * 6), x = cv.getContext("2d"), P = { x: s * 3, y: s * 3.6 }, fc = paint(x, new DOMMatrix([1, 0, 0, 1, 0, 0]), d, i, j, P, s, 0, 1), D = x.getImageData(0, 0, cv.width, cv.height).data;
    var H = I.wallH * I.hs * I.cp * s * W.HM[k], ax = I.c * s, ay = I.sn * I.p * s, bx = -I.sn * s, by = I.c * I.p * s;
    function op(px, py) { px = Math.round(px); py = Math.round(py); return px >= 0 && py >= 0 && px < cv.width && py < cv.height && D[(py * cv.width + px) * 4 + 3] > 200 ? 1 : 0; }
    var top = 0, nt = 0, fs = 0, nfs = 0, fe = 0, nfe = 0, g = [.12, .3, .5, .7, .88];
    for (var a = 0; a < g.length; a++) for (var b = 0; b < g.length; b++) { top += op(P.x + g[a] * ax + g[b] * bx, P.y + g[a] * ay + g[b] * by - H); nt++; }
    for (a = 0; a < g.length; a++) for (b = 1; b < 4; b++) { var hh = H * (1 - g[b]);
      if (fc & 1) { fs += op(P.x + bx + g[a] * ax, P.y + by + g[a] * ay - hh); nfs++; }
      if (fc & 2) { fe += op(P.x + ax + g[a] * bx, P.y + ay + g[a] * by - hh); nfe++; } }
    return { drawn: true, faces: fc, top: top / nt, south: nfs ? fs / nfs : null, east: nfe ? fe / nfe : null };
  }
  root.ABWalls = { bake: bake, on: on, skip: skip, draw: draw, hMax: hMax, footprint: footprint, roof: function () { return W && W.roof; } /* v91h tests: the baked wall-top picture */, active: function () { return !!(W && root.ASHBOUND && W.d === root.ASHBOUND.state.world); },
    stats: function () { return Object.assign({ cfg: !!CFG, faces: Object.keys(IMG) }, stats); }, _w: function () { return W; }, _runs: function () { return W ? W.RUNS : []; }, _ep: function (v) { EP = v; }, _cache: function () { return CACHE; }, _probe: probe, _zoom: function () { return { s: ATL.s, n: ATL.n }; }, _ncap: function (v) { NCAP = v; atlasReset(0, 0); } };
})(window);
