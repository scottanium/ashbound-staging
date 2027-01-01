/* v91j: mini map and Journal map, redrawn as smooth vector art (Scott, Dec 10 2026: hard to read, still the old pixel art).
   Replaces the per-tile fillRect blocks of the old On() in index.html. Everything it draws (colours, sizes, marker shapes) reads from
   data/minimap.json (ASHBOUND_DATA.minimap). No secrets. If the data is missing or "enabled" is false, ABMinimap.on() is false and the
   old drawing runs unchanged.
   How it works:
   1. Terrain is painted once into an offscreen layer (floor, walls with a bright rim line, trees, rocks, lava, buildings) at the final
      on-screen scale, so it stays crisp, and is rebuilt only when new ground is explored (checked about 5 times a second).
   2. Each frame: dark hatched void, the layer drawn with the camera turn (up on the map = up on the screen), a soft vignette,
      then vector markers drawn upright on top (monsters by rank, exits, stash, vendors, shrines, rift, quest target, you with a facing arrow).
   3. The canvas backing store is css size x devicePixelRatio, so lines are sharp on a phone.
   Public: on(), draw(canvas, env), sizeFull(canvas, world, parentW), debug(). */
(function (root) {
  "use strict";
  var TAU = Math.PI * 2;
  var lastEnv = null;
  var miniLayer = { world: null, res: 0, sig: -1, t: -1e9, canvas: null, pad: 1, builds: 0 },
      overlayLayer = { world: null, res: 0, sig: -1, t: -1e9, canvas: null, pad: 1, builds: 0 }, layer = miniLayer;
  var frameCache = {};
  var stat = { draws: 0, builds: 0, lastMs: 0, avgMs: 0, mode: "", markers: {}, s: 0, dpr: 1, w: 0, h: 0, focus: null, errors: 0 };

  function cfg() { var d = root.ASHBOUND_DATA; return (d && d.minimap) || null; }
  function on() { var c = cfg(); return !!(c && c.enabled !== false && c.terrain && c.markers); }
  function now() { return (root.performance && performance.now) ? performance.now() : Date.now(); }

  // ---- colour helpers (hex only is tinted; anything else is used as is) ----
  function hex(c) {
    var rr = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(c || ""); if (rr) return [+rr[1], +rr[2], +rr[3]];
    var m = /^#([0-9a-f]{6})$/i.exec(c || ""); if (!m) return null;
    var n = parseInt(m[1], 16); return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  function mix(a, b, k) {
    var x = hex(a), y = hex(b); if (!x || !y || !k) return a;
    return "rgb(" + Math.round(x[0] + (y[0] - x[0]) * k) + "," + Math.round(x[1] + (y[1] - x[1]) * k) + "," + Math.round(x[2] + (y[2] - x[2]) * k) + ")";
  }
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; }

  // ---- sizing: phone landscape gets the (slightly bigger) box from data/minimap.json ----
  var styleEl = null;
  function injectCss() {
    var c = cfg(); if (!c || styleEl || !c.phoneSize || typeof document === "undefined") return;
    styleEl = document.createElement("style"); styleEl.id = "ab-minimap-css";
    styleEl.textContent = "@media (max-height: 430px) and (min-aspect-ratio: 1/1) { body #minimap { width: " + c.phoneSize.w + "px; height: " + c.phoneSize.h + "px; } }";
    var F = c.painted && c.painted.frame;
    if (painted(c) && F && F.enabled !== false && F.src) {
      // v93d: painted gold/bronze frame (assets/minimap/frame.webp) replaces the thin iron hud_frame on the mini map only; same border/outset, so size and place stay
      styleEl.textContent += "\nhtml.ua-ready.rk body #minimap, html body #minimap { border-style: solid !important; border-color: transparent !important; border-image: url('" + F.src + "') " + (F.slice || 26) + " / " + (F.border || 11) + "px / " + (F.outset == null ? 4 : F.outset) + "px stretch !important; border-radius: 3px !important; }";
    }
    (document.head || document.documentElement).appendChild(styleEl);
  }


  // ---- v93d painted terrain ----
  var paintImgs = {}, maskCv = null, tmpCv = null, iconCache = {};
  function img(src) {
    if (!src) return null;
    var e = paintImgs[src];
    if (e) return e.ok ? e.im : null;
    e = paintImgs[src] = { im: new Image(), ok: false };
    e.im.onload = function () { e.ok = true; miniLayer.world = null; overlayLayer.world = null; frameCache = {}; iconCache = {}; };
    e.im.onerror = function () { e.bad = true; };
    e.im.src = src; return null;
  }
  function painted(C) { return !!(C.painted && C.painted.enabled !== false); }
  // colours: zone palette (Qa[palette]) blended into the painted base colours from data
  function paintColours(pal, C, palName) {
    var P = C.painted, base = (P.palettes && (P.palettes[palName || ""] || P.palettes["default"])) || {}, K = C.terrain, mx = P.paletteMix || {};
    var o = {}, k;
    for (k in K) o[k] = K[k];
    for (k in base) o[k] = base[k];
    if (pal) {
      var pf = pal.floor && (pal.floor[1] || pal.floor[0]);
      if (pf) { o.floor = mix(o.floor, pf, mx.floor || 0); o.floorLight = mix(o.floorLight, pf, mx.floor || 0); }
      if (pal.path) o.path = mix(o.path, pal.path, mx.path || 0);
      if (pal.wall) o.wallFill = mix(o.wall, pal.wall, mx.wall || 0);
      if (pal.tree) o.tree = mix(o.tree, pal.tree, mx.tree || 0);
      if (pal.tree2) o.treeCanopy = mix(o.treeCanopy, pal.tree2, mx.tree || 0);
      if (pal.rock) { o.rock = mix(o.rock, pal.rock, mx.rock || 0); o.rockLight = mix(o.rockLight, pal.rock, (mx.rock || 0) * 0.6); }
    }
    return o;
  }
  function blurMask(src, W, H, r) {
    // separable box blur, 2 passes ~ gaussian; src Float32 0..1. Running sums (cheap enough to rebuild while walking).
    if (r < 1) return src;
    var b = blurTmp && blurTmp.length >= W * H ? blurTmp : (blurTmp = new Float32Array(W * H)), x, y, sum, n = 2 * r + 1, pass, row, inv = 1 / n;
    for (pass = 0; pass < 2; pass++) {
      for (y = 0; y < H; y++) {
        row = y * W; sum = src[row] * (r + 1);
        for (x = 1; x <= r; x++) sum += src[row + (x < W ? x : W - 1)];
        for (x = 0; x < W; x++) { b[row + x] = sum * inv; var xa = x + r + 1, xs = x - r; sum += src[row + (xa < W ? xa : W - 1)] - src[row + (xs > 0 ? xs : 0)]; }
      }
      for (x = 0; x < W; x++) {
        sum = b[x] * (r + 1);
        for (y = 1; y <= r; y++) sum += b[(y < H ? y : H - 1) * W + x];
        for (y = 0; y < H; y++) {
          src[y * W + x] = sum * inv;
          var ya = y + r + 1, ys = y - r; sum += b[(ya < H ? ya : H - 1) * W + x] - b[(ys > 0 ? ys : 0) * W + x];
        }
      }
    }
    return src;
  }
  var blurTmp = null;
  function smoothstep(e0, e1, v) { var t = (v - e0) / (e1 - e0); if (t <= 0) return 0; if (t >= 1) return 1; return t * t * (3 - 2 * t); }
  // raw tile mask (1 inside tiles matching fn), optionally dilated by "close" px
  function rawMask(w, h, pad, S, fn, close) {
    var W = (w + 2 * pad) * S, H = (h + 2 * pad) * S, m = new Float32Array(W * H), x, y, i, j;
    close = close || 0;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      if (!fn(x, y)) continue;
      var x0 = Math.max(0, (x + pad) * S - close), y0 = Math.max(0, (y + pad) * S - close);
      var x1 = Math.min(W, (x + pad + 1) * S + close), y1 = Math.min(H, (y + pad + 1) * S + close);
      for (j = y0; j < y1; j++) { var o = j * W; for (i = x0; i < x1; i++) m[o + i] = 1; }
    }
    return m;
  }
  function tileMask(w, h, pad, S, fn, blurR) {
    var m = rawMask(w, h, pad, S, fn, 0), any = false;
    for (var i = 0; i < m.length; i++) if (m[i]) { any = true; break; }
    if (!any) { m.empty = true; return m; }
    return blurMask(m, (w + 2 * pad) * S, (h + 2 * pad) * S, blurR);
  }
  // trees are often planted on a checkerboard (T.T.T): close the gaps first (dilate by closeTiles), blur, then pull the edge back
  function treeMask(w, h, pad, S, fn, blurR, TR) {
    var W = (w + 2 * pad) * S, H = (h + 2 * pad) * S, i;
    var m = rawMask(w, h, pad, S, fn, Math.round((TR.closeTiles == null ? 0.8 : TR.closeTiles) * S / 2)), has = false;
    for (var k = 0; k < m.length; k++) if (m[k]) { has = true; break; }
    if (!has) { m.empty = true; return m; }
    blurMask(m, W, H, Math.max(1, blurR));
    var grow = TR.grow == null ? 0.1 : TR.grow, thr = 0.5 - grow * 0.5;
    for (i = 0; i < m.length; i++) m[i] = smoothstep(thr - 0.18, thr + 0.18, m[i]);
    return m;
  }
  // ---- compositor: all terrain layers are blended into one pixel buffer, then one putImageData ----
  var comp = { cv: null, img: null, buf: null };
  function compStart(W, H) {
    if (!comp.cv || comp.cv.width !== W || comp.cv.height !== H) { comp.cv = mk(W, H); comp.img = comp.cv.getContext("2d").createImageData(W, H); comp.buf = new Float32Array(W * H * 4); }
    comp.buf.fill(0); comp.W = W; comp.H = H;
  }
  function rgb(c) { return hex(c) || [255, 0, 255]; }
  function rgba(c) { var h = hex(c); if (h) return [h[0], h[1], h[2], 1]; var m = /rgba?\([^)]*,\s*([\d.]+)\s*\)/.exec(c || ""); var r = rgb(c); return [r[0], r[1], r[2], m ? +m[1] : 1]; }
  function blend(buf, j, c, a) {
    var da = buf[j + 3], oa = a + da * (1 - a); if (oa <= 0) return;
    var k = da * (1 - a);
    buf[j] = (c[0] * a + buf[j] * k) / oa; buf[j + 1] = (c[1] * a + buf[j + 1] * k) / oa; buf[j + 2] = (c[2] * a + buf[j + 2] * k) / oa; buf[j + 3] = oa;
  }
  // paint mask m in colour (alpha = smoothstep around 0.5), times fog, times kAlpha
  function compMask(m, colour, soft, fog, kAlpha, e0, e1) {
    var c = rgba(colour), buf = comp.buf, lo = e0 == null ? 0.5 - soft : e0, hi = e1 == null ? 0.5 + soft : e1, ka = (kAlpha == null ? 1 : kAlpha) * c[3];
    if (ka <= 0) return;
    for (var i = 0, j = 0; i < m.length; i++, j += 4) {
      var a = smoothstep(lo, hi, m[i]) * ka; if (fog) a *= fog[i];
      if (a <= 0.003) continue;
      blend(buf, j, c, a);
    }
  }
  // same, but the mask is shifted by (dx, dy) mask px and clipped to "clip" (canopy shading / lit crowns)
  function compShift(m, colour, soft, fog, kAlpha, dx, dy, clip) {
    var c = rgba(colour), buf = comp.buf, W = comp.W, H = comp.H, ka = (kAlpha == null ? 1 : kAlpha) * c[3];
    if (ka <= 0) return;
    for (var y = 0; y < H; y++) {
      var sy = y - dy; if (sy < 0 || sy >= H) continue;
      for (var x = 0; x < W; x++) {
        var sx = x - dx; if (sx < 0 || sx >= W) continue;
        var i = y * W + x, si = sy * W + sx;
        var a = smoothstep(0.5 - soft, 0.5 + soft, m[si]) * ka * smoothstep(0.5 - soft, 0.5 + soft, clip[i]); if (fog) a *= fog[i];
        if (a <= 0.003) continue;
        blend(buf, i * 4, c, a);
      }
    }
  }
  function compEnd(g, pad, R, w, h) {
    var d = comp.img.data, buf = comp.buf;
    for (var j = 0; j < buf.length; j += 4) { d[j] = buf[j]; d[j + 1] = buf[j + 1]; d[j + 2] = buf[j + 2]; d[j + 3] = buf[j + 3] * 255; }
    comp.cv.getContext("2d").putImageData(comp.img, 0, 0);
    g.drawImage(comp.cv, -pad * R, -pad * R, (w + 2 * pad) * R, (h + 2 * pad) * R);
  }

  function buildPainted(g, cv, world, R, T, pal, C) {
    var P = C.painted, K = paintColours(pal, C, world.palette), pad = layer.pad, w = world.w, h = world.h;
    var S = Math.max(3, Math.min(12, P.maskPx || 8)), W = (w + 2 * pad) * S, H = (h + 2 * pad) * S;
    var blurR = Math.max(1, Math.round((P.smoothTiles == null ? 0.55 : P.smoothTiles) * S)), soft = P.edgeSoft == null ? 0.12 : P.edgeSoft;
    var all = revealAll(world), ex = world.explored, tiles = world.tiles;
    function seen(x, y) { if (x < 0 || y < 0 || x >= w || y >= h) return false; return all || !!(ex && ex[y * w + x]); }
    function tt(x, y) { return tiles[y * w + x]; }
    function isFloor(t) { return t === T.FLOOR || t === T.PATH || t === T.EXIT; }
    // fog of war: explored coverage, blurred so the edge fades out softly
    var fog = null, q;
    if (!all) {
      fog = tileMask(w, h, pad, S, function (x, y) { return !!(ex && ex[y * w + x]); }, Math.max(1, Math.round((P.fogTiles || 1.6) * S / 2)));
      var inner = P.fogInner == null ? 0.55 : P.fogInner;
      for (q = 0; q < fog.length; q++) fog[q] = smoothstep(0.02, inner, fog[q]);
    }
    var M = {
      seen: tileMask(w, h, pad, S, function (x, y) { return seen(x, y); }, blurR),
      floor: tileMask(w, h, pad, S, function (x, y) { return seen(x, y) && (isFloor(tt(x, y)) || tt(x, y) === T.LAVA); }, blurR),
      floorAlt: tileMask(w, h, pad, S, function (x, y) { return seen(x, y) && isFloor(tt(x, y)) && (x * 7 + y * 13) % 5 === 0; }, blurR + Math.round(S * 0.6)),
      path: tileMask(w, h, pad, S, function (x, y) { return seen(x, y) && tt(x, y) === T.PATH; }, blurR),
      exit: tileMask(w, h, pad, S, function (x, y) { return seen(x, y) && tt(x, y) === T.EXIT; }, blurR),
      lava: tileMask(w, h, pad, S, function (x, y) { return seen(x, y) && tt(x, y) === T.LAVA; }, blurR),
      tree: treeMask(w, h, pad, S, function (x, y) { return seen(x, y) && tt(x, y) === T.TREE; }, blurR, P.trees || {}),
      rock: tileMask(w, h, pad, S, function (x, y) { return seen(x, y) && tt(x, y) === T.ROCK; }, blurR),
      bld: tileMask(w, h, pad, S, function (x, y) { return seen(x, y) && tt(x, y) === T.BUILDING; }, Math.max(1, Math.round(blurR * 0.6)))
    };
    function any(m) { for (var i = 0; i < m.length; i++) if (m[i] > 0.5) return true; return false; }
    compStart(W, H);
    // explored ground mass (walls, trees, rocks, buildings sit in it as darker earth), then the walkable floor
    compMask(M.seen, K.wallFill, soft, fog);
    compMask(M.floor, K.floor, soft, fog);
    if (!M.floorAlt.empty) compMask(M.floorAlt, K.floorLight, soft, fog, 0.55);
    if (!M.path.empty) compMask(M.path, K.path, soft, fog);
    if (!M.exit.empty && any(M.exit)) compMask(M.exit, K.exitFill, soft, fog, 0.85);
    if (!M.lava.empty && any(M.lava)) { compMask(M.lava, K.lava, soft, fog); compMask(M.lava, K.lavaCore, soft, fog, 0.35); }
    // soft dark edge where walkable ground meets walls / the outside, so paths read at a glance
    var FE = P.floorEdge;
    if (FE && FE.alpha !== 0) {
      var em = new Float32Array(M.floor.length);
      for (q = 0; q < em.length; q++) { var f0 = M.floor[q]; em[q] = 4 * f0 * (1 - f0); }
      compMask(em, FE.colour || "rgba(20,12,6,0.55)", soft, fog, FE.alpha == null ? 0.7 : FE.alpha, 0.25, 0.9);
    }
    // trees: painted canopy clumps; a darker copy shifted down-right shows as shading, a lighter crown up-left
    var TR = P.trees || {}, RK = P.rocks || {}, BD = P.buildings || {};
    var sd = Math.round((TR.shadeShift == null ? 0.22 : TR.shadeShift) * S), cd = Math.round((TR.crownShift == null ? -0.18 : TR.crownShift) * S);
    if (!M.tree.empty) {
      compMask(M.tree, TR.base === "canopy" ? K.treeCanopy : K.tree, soft, fog);
      compShift(M.tree, K.tree, soft, fog, TR.shadeAlpha == null ? 0.55 : TR.shadeAlpha, sd, sd, M.tree);
      compShift(M.tree, mix(K.treeCanopy, "#ffffff", 0.22), soft, fog, TR.crownAlpha == null ? 0.5 : TR.crownAlpha, cd, cd, M.tree);
    }
    // rocks: grey boulders, shaded lower-right, lit upper-left
    var rs = Math.round((RK.shadeShift == null ? 0.2 : RK.shadeShift) * S), rl = Math.round((RK.lightShift == null ? -0.2 : RK.lightShift) * S);
    if (!M.rock.empty) {
      compMask(M.rock, K.rock, soft, fog);
      compShift(M.rock, mix(K.rock, "#000000", 0.45), soft, fog, RK.shadeAlpha == null ? 0.45 : RK.shadeAlpha, rs, rs, M.rock);
      compShift(M.rock, K.rockLight, soft, fog, RK.lightAlpha == null ? 0.55 : RK.lightAlpha, rl, rl, M.rock);
    }
    // buildings: dark roof edge (eave) with a terracotta roof inside
    if (!M.bld.empty) {
      var bs = Math.round((BD.shadowShift == null ? 0.25 : BD.shadowShift) * S);
      compShift(M.bld, BD.shadow || "#000000", soft, fog, BD.shadowAlpha == null ? 0.35 : BD.shadowAlpha, bs, bs, M.seen);
      compMask(M.bld, K.buildingRoof, soft, fog);
      var innerB = BD.inner || [0.74, 0.9];
      compMask(M.bld, K.building, soft, fog, 1, innerB[0], innerB[1]);
    }
    compEnd(g, pad, R, w, h);
    layer.paintMasks = null;
  }

  // ---- terrain layer ----
  function blocked(T, t) { return t === T.WALL || t === T.TREE || t === T.ROCK || t === T.LAVA || t === T.BUILDING; }
  function revealAll(w) { return w.kind === "town" || w.kind === "boss" || w.kind === "rift"; }
  function exploredSig(w) {
    if (revealAll(w) || !w.explored) return 0;
    var n = 0, e = w.explored; for (var i = 0; i < e.length; i++) if (e[i]) n++;
    return n;
  }

  // r358 (Scott Dec 28 t2297u): elevation cliff edges block movement but were invisible on the minimap,
  // so a corridor looked open. Draw blocking plateau/cave edges like wall rims; ramp mouths and cave
  // entrances stay open because those gaps are not in the blocking segment list.
  function drawElevationEdges(g, world, R) {
    var AE = root.ABElevation;
    if (!AE || !AE.mapEdges) return;
    var segs = AE.mapEdges(world);
    if (!segs || !segs.length) return;
    var all = revealAll(world), ex = world.explored, w = world.w;
    function seenAt(x, y) {
      var tx = Math.floor(x), ty = Math.floor(y);
      if (tx < 0 || ty < 0 || tx >= world.w || ty >= world.h) return false;
      return all || !!(ex && ex[ty * w + tx]);
    }
    g.save();
    g.lineCap = "round";
    g.lineJoin = "round";
    for (var pass = 0; pass < 2; pass++) {
      g.beginPath();
      var any = false;
      for (var i = 0; i < segs.length; i++) {
        var sg = segs[i];
        var mx = (sg[0] + sg[2]) * 0.5, my = (sg[1] + sg[3]) * 0.5;
        if (!seenAt(mx, my) && !seenAt(sg[0], sg[1]) && !seenAt(sg[2], sg[3])) continue;
        g.moveTo(sg[0] * R, sg[1] * R);
        g.lineTo(sg[2] * R, sg[3] * R);
        any = true;
      }
      if (!any) continue;
      if (pass === 0) {
        g.strokeStyle = "rgba(12,8,6,0.85)";
        g.lineWidth = Math.max(2.2, R * 0.42);
      } else {
        g.strokeStyle = "rgba(236,214,168,0.95)";
        g.lineWidth = Math.max(1.2, R * 0.20);
      }
      g.stroke();
    }
    g.restore();
  }

  function buildLayer(world, R, T, pal, C) {
    var K = C.terrain, pad = layer.pad, w = world.w, h = world.h;
    var cv = (layer.canvas && layer.canvas.width === (w + 2 * pad) * R && layer.canvas.height === (h + 2 * pad) * R) ? layer.canvas : mk((w + 2 * pad) * R, (h + 2 * pad) * R);
    var g = cv.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    g.translate(pad * R, pad * R);
    if (painted(C)) { buildPainted(g, cv, world, R, T, pal, C); drawElevationEdges(g, world, R); layer.canvas = cv; layer.world = world; layer.res = R; layer.builds++; stat.builds++; return; }
    var all = revealAll(world), ex = world.explored, tiles = world.tiles;
    function seen(x, y) { if (x < 0 || y < 0 || x >= w || y >= h) return false; return all || !!(ex && ex[y * w + x]); }
    function tile(x, y) { if (x < 0 || y < 0 || x >= w || y >= h) return T.WALL; return tiles[y * w + x]; }
    var tint = K.paletteTint || 0, pf = pal && pal.floor && (pal.floor[1] || pal.floor[0]);
    var floorC = mix(K.floor, pf, tint), floorL = mix(K.floorLight, pf, tint), pathC = K.path;
    var wall = [], floor = [], floorAlt = [], path = [], exit = [], lava = [], tree = [], rock = [], bld = [];
    var x, y, t, i;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      if (!seen(x, y)) continue;
      t = tiles[y * w + x];
      if (t === T.WALL) wall.push(x, y);
      else if (t === T.TREE) tree.push(x, y);
      else if (t === T.ROCK) rock.push(x, y);
      else if (t === T.LAVA) lava.push(x, y);
      else if (t === T.BUILDING) bld.push(x, y);
      else if (t === T.EXIT) exit.push(x, y);
      else if (t === T.PATH) path.push(x, y);
      else ((x * 7 + y * 13) % 5 === 0 ? floorAlt : floor).push(x, y);
    }
    function rects(list, color, grow) {
      if (!list.length) return; g.fillStyle = color; g.beginPath();
      var e = grow || 0;
      for (var j = 0; j < list.length; j += 2) g.rect(list[j] * R - e, list[j + 1] * R - e, R + 2 * e, R + 2 * e);
      g.fill();
    }
    // wall mass first, floor over it with a hair of overlap so no seams show when turned
    rects(wall, K.wallFill, 0.5);
    rects(tree, mix(K.tree, K.wallFill, 0.25), 0.5); rects(rock, mix(K.wallFill, K.rock, 0.35), 0.5);
    rects(floor, floorC, 0.5); rects(floorAlt, floorL, 0.5); rects(path, pathC, 0.5);
    rects(bld, K.buildingRoof, 0.5);
    // lava: glowing red-orange with a hot core
    if (lava.length) {
      rects(lava, K.lava, 0.5); g.fillStyle = K.lavaCore; g.globalAlpha = 0.55; g.beginPath();
      for (i = 0; i < lava.length; i += 2) g.arc((lava[i] + 0.5) * R, (lava[i + 1] + 0.5) * R, R * 0.28, 0, TAU);
      g.fill(); g.globalAlpha = 1;
    }
    // exit tile: gold pad
    if (exit.length) {
      rects(exit, K.exitFill, 0.5);
    }
    // trees: round canopies, rocks: rounded boulders
    if (tree.length) {
      g.fillStyle = K.treeCanopy; g.beginPath();
      for (i = 0; i < tree.length; i += 2) { g.moveTo((tree[i] + 0.5) * R + R * 0.42, (tree[i + 1] + 0.5) * R); g.arc((tree[i] + 0.5) * R, (tree[i + 1] + 0.5) * R, R * 0.42, 0, TAU); }
      g.fill();
      g.fillStyle = K.tree; g.beginPath();
      for (i = 0; i < tree.length; i += 2) { g.moveTo((tree[i] + 0.5) * R + R * 0.24, (tree[i + 1] + 0.46) * R); g.arc((tree[i] + 0.5) * R, (tree[i + 1] + 0.46) * R, R * 0.24, 0, TAU); }
      g.fill();
    }
    if (rock.length) {
      g.fillStyle = K.rock; g.beginPath();
      for (i = 0; i < rock.length; i += 2) {
        var cx = (rock[i] + 0.5) * R, cy = (rock[i + 1] + 0.5) * R, r = R * 0.4;
        g.moveTo(cx - r, cy + r * 0.7); g.lineTo(cx - r * 0.8, cy - r * 0.3); g.lineTo(cx - r * 0.1, cy - r); g.lineTo(cx + r * 0.7, cy - r * 0.55); g.lineTo(cx + r, cy + r * 0.7); g.closePath();
      }
      g.fill();
      g.fillStyle = K.rockLight; g.globalAlpha = 0.5; g.beginPath();
      for (i = 0; i < rock.length; i += 2) {
        var cx2 = (rock[i] + 0.5) * R, cy2 = (rock[i + 1] + 0.5) * R, r2 = R * 0.4;
        g.moveTo(cx2 - r2 * 0.8, cy2 - r2 * 0.3); g.lineTo(cx2 - r2 * 0.1, cy2 - r2); g.lineTo(cx2 + r2 * 0.7, cy2 - r2 * 0.55); g.lineTo(cx2 + r2 * 0.1, cy2 - r2 * 0.05); g.closePath();
      }
      g.fill(); g.globalAlpha = 1;
    }
    // building roofs: a lighter ridge so houses read as houses
    if (bld.length) {
      g.fillStyle = K.building; g.beginPath();
      for (i = 0; i < bld.length; i += 2) g.rect(bld[i] * R + R * 0.14, bld[i + 1] * R + R * 0.14, R * 0.72, R * 0.72);
      g.fill();
    }
    // rim lines: bright where ground meets a wall / building, softer at trees and rocks, faint dashes at the unexplored edge
    var strong = [], soft = [], front = [];
    function edge(list, x0, y0, x1, y1) { list.push(x0 * R, y0 * R, x1 * R, y1 * R); }
    var D = [[0, -1, 0, 0, 1, 0], [1, 0, 1, 0, 1, 1], [0, 1, 0, 1, 1, 1], [-1, 0, 0, 0, 0, 1]];
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      if (!seen(x, y)) continue;
      t = tiles[y * w + x];
      if (blocked(T, t) && t !== T.LAVA) continue;
      for (var k = 0; k < 4; k++) {
        var d = D[k], nx = x + d[0], ny = y + d[1], nt;
        if (!seen(nx, ny)) { if (nx >= 0 && ny >= 0 && nx < w && ny < h) edge(front, x + d[2], y + d[3], x + d[4], y + d[5]); continue; }
        nt = tile(nx, ny);
        if (t === T.LAVA) continue;
        if (nt === T.WALL || nt === T.BUILDING) edge(strong, x + d[2], y + d[3], x + d[4], y + d[5]);
        else if (nt === T.TREE || nt === T.ROCK) edge(soft, x + d[2], y + d[3], x + d[4], y + d[5]);
      }
    }
    function strokeList(list, color, width, alpha, dash) {
      if (!list.length) return; g.save(); g.strokeStyle = color; g.lineWidth = Math.max(1, width * R); g.lineCap = "round"; g.lineJoin = "round"; g.globalAlpha = alpha == null ? 1 : alpha;
      if (dash) g.setLineDash([dash * R, dash * R * 0.9]);
      g.beginPath(); for (var j = 0; j < list.length; j += 4) { g.moveTo(list[j], list[j + 1]); g.lineTo(list[j + 2], list[j + 3]); } g.stroke(); g.restore();
    }
    strokeList(soft, K.rimProp, K.rimPropWidth, 1);
    strokeList(front, K.frontier, K.frontierWidth, 1, K.frontierDash);
    strokeList(strong, "rgba(0,0,0,0.55)", K.rimWidth * 1.9, 1);       // dark halo so the rim pops on both sides
    strokeList(strong, K.rim, K.rimWidth, K.rimAlpha);
    drawElevationEdges(g, world, R);
    layer.canvas = cv; layer.world = world; layer.res = R; layer.builds++; stat.builds++;
  }

  // ---- static pieces cached per canvas size ----
  function frames(W, H, dpr, C, full) {
    var key = W + "x" + H + ":" + dpr + (full ? "f" : "m");
    var fc = frameCache[key]; if (fc) return fc;
    var K = C.terrain, V = full ? C.full : C.mini;
    var bg = mk(W, H), g = bg.getContext("2d");
    g.fillStyle = K.void; g.fillRect(0, 0, W, H);
    var gap = (K.voidHatchGap || 5) * dpr; g.strokeStyle = K.voidHatch; g.lineWidth = Math.max(1, dpr * 0.6); g.beginPath();
    for (var i = -H; i < W; i += gap) { g.moveTo(i, H); g.lineTo(i + H, 0); }
    g.stroke();
    var vg = mk(W, H), v = vg.getContext("2d");
    var rr = Math.max(W, H) * 0.62, gr = v.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.28, W / 2, H / 2, rr);
    gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, K.vignette);
    v.fillStyle = gr; v.fillRect(0, 0, W, H);
    var r = (V.radius || 3) * dpr;
    v.lineWidth = 2 * dpr; v.strokeStyle = K.bezelDark; rrect(v, 1 * dpr, 1 * dpr, W - 2 * dpr, H - 2 * dpr, r); v.stroke();
    v.lineWidth = Math.max(1, dpr * 0.8); v.strokeStyle = K.bezelLight; rrect(v, 2.4 * dpr, 2.4 * dpr, W - 4.8 * dpr, H - 4.8 * dpr, r); v.stroke();
    var n = 0; for (var k in frameCache) n++; if (n > 8) frameCache = {};
    return (frameCache[key] = { bg: bg, vig: vg });
  }
  function rrect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  function sidePointerCfg() { return (((root.ASHBOUND_DATA || {}).questUi || {}).sidePointer) || {}; }
  function sidePointerOn() { return sidePointerCfg().enabled !== false; }
  // ---- marker shapes: unit radius 1 around (0,0); fill + dark outline, all vector ----
  function shapePath(g, shape, t) {
    g.beginPath();
    switch (shape) {
      case "diamond": g.moveTo(0, -1.15); g.lineTo(0.85, 0); g.lineTo(0, 1.15); g.lineTo(-0.85, 0); g.closePath(); break;
      case "arch":
        g.moveTo(-0.8, 1); g.lineTo(-0.8, -0.1); g.arc(0, -0.1, 0.8, Math.PI, 0); g.lineTo(0.8, 1); g.lineTo(0.38, 1); g.lineTo(0.38, 0); g.arc(0, 0, 0.38, 0, Math.PI, true); g.lineTo(-0.38, 1); g.closePath(); break;
      case "chest":
        g.moveTo(-1, 0.85); g.lineTo(-1, -0.2); g.arc(0, -0.2, 1, Math.PI, 0); g.lineTo(1, 0.85); g.closePath(); break;
      case "coin": g.arc(0, 0, 1, 0, TAU); g.moveTo(0.52, 0); g.arc(0, 0, 0.52, 0, TAU, true); break;
      case "flame":
        g.moveTo(0, -1.25); g.bezierCurveTo(0.9, -0.45, 1, 0.1, 0.8, 0.55); g.bezierCurveTo(0.6, 1, -0.6, 1, -0.8, 0.55); g.bezierCurveTo(-1, 0.1, -0.7, -0.4, -0.25, -0.55); g.bezierCurveTo(-0.3, -0.9, -0.1, -1.05, 0, -1.25); g.closePath(); break;
      case "drop":
        g.moveTo(0, -1.2); g.bezierCurveTo(0.9, -0.2, 1, 0.3, 0.75, 0.65); g.bezierCurveTo(0.45, 1.05, -0.45, 1.05, -0.75, 0.65); g.bezierCurveTo(-1, 0.3, -0.9, -0.2, 0, -1.2); g.closePath(); break;
      case "bang": g.moveTo(-0.34, -1); g.lineTo(0.34, -1); g.lineTo(0.2, 0.3); g.lineTo(-0.2, 0.3); g.closePath(); g.moveTo(0.3, 0.72); g.arc(0, 0.72, 0.3, 0, TAU); break;
      case "star": {
        for (var i = 0; i < 8; i++) { var a = -Math.PI / 2 + i * Math.PI / 4, r = i % 2 ? 0.34 : 1.2; g[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); break; }
      case "crown": {
        for (var j = 0; j < 12; j++) { var b = -Math.PI / 2 + j * Math.PI / 6, q = j % 2 ? 0.66 : 1.25; g[j ? "lineTo" : "moveTo"](Math.cos(b) * q, Math.sin(b) * q); } g.closePath(); break; }
      case "swirl": g.arc(0, 0, 1, 0, TAU); g.moveTo(0.62, 0); g.arc(0, 0, 0.62, 0, TAU, true); g.moveTo(0.24, 0); g.arc(0, 0, 0.24, 0, TAU); break;
      case "wayp": g.moveTo(0, -1.15); g.lineTo(0.95, 0); g.lineTo(0, 1.15); g.lineTo(-0.95, 0); g.closePath(); g.moveTo(0, -0.5); g.lineTo(-0.42, 0); g.lineTo(0, 0.5); g.lineTo(0.42, 0); g.closePath(); break;
      case "ring": g.arc(0, 0, 1, 0, TAU); g.moveTo(0.6, 0); g.arc(0, 0, 0.6, 0, TAU, true); break;
      default: g.arc(0, 0, 1, 0, TAU);
    }
  }
  function glow(g, x, y, r, color) {
    var gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, color); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  var iconCtx = null; // {atlas, C, name} set while drawing markers in painted mode
  function marker(g, m, x, y, px, scale, pulse, fillOverride, iconName) {
    var sz = (m.size || 4) * px * scale * (1 + (m.pulse ? m.pulse * pulse : 0));
    if (iconCtx && iconName && !(fillOverride && iconName === "shrine")) {
      var rc = iconRect(iconCtx.C, iconName);
      if (rc) {
        var I = iconCtx.C.painted.icons, isz = sz * (I.scale || 2.4) / 2 * 1.0;
        if (m.glow) glow(g, x, y, sz * 2.1, m.glow);
        drawIcon(g, iconCtx.atlas, rc, x, y, sz * (I.scale || 2.4) * 0.5, 0);
        return;
      }
    } else if (iconCtx && iconName === "shrine" && fillOverride) {
      var rc2 = iconRect(iconCtx.C, "shrineUsed");
      if (rc2) { drawIcon(g, iconCtx.atlas, rc2, x, y, sz * (iconCtx.C.painted.icons.scale || 2.4) * 0.5, 0); return; }
    }
    if (m.glow) glow(g, x, y, sz * 2.1, m.glow);
    g.save(); g.translate(x, y); g.scale(sz, sz);
    shapePath(g, m.shape, 0);
    g.lineJoin = "round"; g.lineWidth = 2.2 * px / sz; g.strokeStyle = m.stroke || "#000";
    g.stroke(); g.fillStyle = fillOverride || m.fill; g.fill("evenodd");
    g.restore();
  }


  // ---- v93d painted marker sprites ----
  function iconAtlas(C) {
    var I = C.painted && C.painted.icons; if (!painted(C) || !I || I.enabled === false || !I.src) return null;
    return img(I.src);
  }
  function iconRect(C, name) {
    var I = C.painted.icons, key = (I.map && I.map[name]) || name;
    return I.rects && I.rects[key];
  }
  // draws the sprite centred at x,y; size = marker radius in device px; rot in radians
  function drawIcon(g, atlas, rc, x, y, size, rot, alpha) {
    var h = size * 2, w = h * rc[2] / rc[3];
    g.save(); g.translate(x, y); if (rot) g.rotate(rot);
    if (alpha != null) g.globalAlpha = alpha;
    g.drawImage(atlas, rc[0], rc[1], rc[2], rc[3], -w / 2, -h / 2, w, h);
    g.restore();
  }

  // ---- geometry ----
  function matrix(iso, squash) {
    if (!iso || !iso.on) return { a: 1, b: 0, c: 0, d: 1 };
    var sq = squash > 0 ? squash : (iso.p || 1);
    return { a: iso.c, b: iso.sn * sq, c: -iso.sn, d: iso.c * sq };
  }
  function fitScale(M, w, h, W, H, pad) {
    var ex = 0, ey = 0, pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    for (var i = 0; i < 4; i++) { ex = Math.max(ex, Math.abs(M.a * pts[i][0] + M.c * pts[i][1])); ey = Math.max(ey, Math.abs(M.b * pts[i][0] + M.d * pts[i][1])); }
    return Math.min((W / 2 - pad) / (ex || 1), (H / 2 - pad) / (ey || 1));
  }

  function propKey(u, C) {
    var k = u.kind, M = C.markers;
    if (k === "npc") return u.role === "vendor" ? "vendor" : "npc";
    if (k === "shrine") return "shrine";
    if (k === "marker" || k === "relic" || k === "cursed" || k === "escort" || k === "peddler") return u.warn ? "eventWarn" : "event";
    if (u.role && !M[k]) return "npc";
    /* TTPC-317 N-RemoveHoodedLampMinimapIcon (Scott t2237u): prop kinds listed in data/minimap.json hideProps get no minimap icon
       ("kiln" = the town kilns: Public Kiln, Stilts Kiln, Vesper Orchard's Hooded Lamp, Ashgate's gated Rift Kiln decor). */
    if (k && (C.hideProps || []).indexOf(k) >= 0) return null;
    return M[k] ? k : null;
  }

  var overlaySideRedraw = null;
  function draw(canvas, env) {
    var C = cfg(); if (!C || !env || !env.world) return false;
    if (!env.overlay) lastEnv = env;
    var t0 = now();
    if (env.overlay) overlaySideRedraw = null;
    try { drawInner(canvas, env, C); } catch (err) { stat.errors++; stat.lastError = String(err && err.message || err); return false; }
    var ms = now() - t0; stat.draws++; stat.lastMs = ms; stat.avgMs += (ms - stat.avgMs) * 0.05;
    return true;
  }

  function drawInner(canvas, env, C) {
    layer = env.overlay ? overlayLayer : miniLayer; /* v94b N-Map: the full-zone overlay keeps its own terrain layer so the HUD minimap is not rebuilt */
    injectCss();
    var world = env.world, pl = env.player, T = env.T, full = !!env.full, V = full ? C.full : C.mini;
    var dpr = Math.max(1, Math.min(C.maxDpr || 3, root.devicePixelRatio || 1));
    var W, H;
    if (full) { W = canvas.width; H = canvas.height; }
    else {
      var rs = canvas._abmmSize; if (!rs) { rs = { w: canvas.clientWidth || 92, h: canvas.clientHeight || 72 }; }
      if (!canvas._abmmRO && root.ResizeObserver) {
        canvas._abmmRO = new ResizeObserver(function () { canvas._abmmSize = { w: canvas.clientWidth || 92, h: canvas.clientHeight || 72 }; });
        canvas._abmmRO.observe(canvas); canvas._abmmSize = rs;
      }
      W = Math.round(rs.w * dpr); H = Math.round(rs.h * dpr);
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    }
    var g = canvas.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    var mapW = W, legendW = 0;
    if (full && !env.overlay && C.full.legendWidth && W / dpr >= (C.full.legendMinCanvasWidth || 460)) { legendW = Math.round(C.full.legendWidth * dpr); mapW = W - legendW; }
    var fc = frames(mapW, H, dpr, C, full);
    g.drawImage(fc.bg, 0, 0);
    var M = matrix(env.iso, V.squash), w = world.w, h = world.h;
    var fit = full || (w <= V.fitMaxTiles && h <= V.fitMaxTiles);
    var s, fx, fy;
    if (fit) { s = fitScale(M, w, h, mapW, H, (V.padding || 4) * dpr); fx = w / 2; fy = h / 2; }
    else { s = mapW / ((V.viewTilesByKind && V.viewTilesByKind[world.kind]) || V.viewTiles); fx = pl.x; fy = pl.y; }
    var cx = mapW / 2, cy = H / 2;
    // terrain layer: rebuild at the final scale when ground is explored or the scale changes
    var R = Math.max(4, Math.min(32, Math.round(s))); while ((Math.max(w, h) + 2) * R > 2400 && R > 4) R--;
    var tnow = now(), sig = layer.sig;
    if (layer.world !== world || layer.res !== R || !layer.canvas) { sig = exploredSig(world); layer.sig = sig; buildLayer(world, R, T, env.pal, C); }
    else if (tnow - layer.t > 200) {
      layer.t = tnow; var ns = exploredSig(world);
      if (ns !== layer.sig) { layer.sig = ns; buildLayer(world, R, T, env.pal, C); }
    }
    if (layer.t < 0) layer.t = tnow;
    g.save();
    g.beginPath(); g.rect(0, 0, mapW, H); g.clip();
    g.translate(cx, cy); g.transform(M.a * s, M.b * s, M.c * s, M.d * s, 0, 0); g.translate(-fx, -fy);
    g.fillStyle = C.terrain.unknownFill; g.fillRect(0, 0, w, h);
    g.save(); g.strokeStyle = C.terrain.unknownEdge; g.lineWidth = (C.terrain.unknownEdgeWidth || 0.07); g.setLineDash([0.5, 0.4]); g.strokeRect(0, 0, w, h); g.restore();
    g.drawImage(layer.canvas, -layer.pad, -layer.pad, w + 2 * layer.pad, h + 2 * layer.pad);
    g.restore();
    g.drawImage(fc.vig, 0, 0);

    // ---- markers (upright, screen sized) ----
    var px = dpr, scale = V.markerScale || 1, tt = tnow / 1000, pulse = Math.sin(tt * 4.2);
    function toScreen(x, y) { var dx = x - fx, dy = y - fy; return [cx + (M.a * dx + M.c * dy) * s, cy + (M.b * dx + M.d * dy) * s]; }
    var inset = 3 * px;
    function vis(p, m) { return p[0] > inset && p[0] < mapW - inset && p[1] > inset && p[1] < H - inset; }
    var used = {}, atlas = iconAtlas(C);
    iconCtx = atlas ? { atlas: atlas, C: C } : null;
    var rev = revealAll(world), ex = world.explored, vs = world.visible;
    g.save(); g.beginPath(); g.rect(0, 0, mapW, H); g.clip();
    // props
    var props = world.props || [], order = C.order || [], buckets = {}, i, u, key, p;
    for (i = 0; i < props.length; i++) {
      u = props[i]; key = propKey(u, C); if (!key) continue;
      if (!rev) { var ti = Math.floor(u.y) * w + Math.floor(u.x); if (!(ex && ex[ti])) continue; }
      (buckets[key] || (buckets[key] = [])).push(u);
    }
    var keys = order.slice(); for (key in buckets) if (keys.indexOf(key) < 0) keys.push(key);
    for (var ki = 0; ki < keys.length; ki++) {
      key = keys[ki]; var list = buckets[key]; if (!list) continue;
      var m = C.markers[key];
      for (i = 0; i < list.length; i++) {
        u = list[i]; p = toScreen(u.x, u.y); if (!vis(p)) continue;
        marker(g, m, p[0], p[1], px, scale, pulse, key === "shrine" && u.used ? m.usedFill : null, key);
        used[key] = (used[key] || 0) + 1;
      }
    }
    // monsters: small to big, so elites and the boss sit on top
    var mons = world.monsters || [], rank = { normal: [], champion: [], elite: [], boss: [] };
    for (i = 0; i < mons.length; i++) {
      u = mons[i]; if (u.dead) continue;
      if (!rev && vs && !vs[Math.floor(u.y) * w + Math.floor(u.x)]) continue;
      var rk = u.boss || u.rank === "boss" ? "boss" : (u.rank === "elite" ? "elite" : u.rank === "champion" ? "champion" : "normal");
      rank[rk].push(u);
    }
    ["normal", "champion", "elite", "boss"].forEach(function (rk) {
      var mm = C.monsters[rk], L = rank[rk];
      for (var j = 0; j < L.length; j++) { var pp = toScreen(L[j].x, L[j].y); if (!vis(pp)) continue; marker(g, mm, pp[0], pp[1], px, scale, pulse, null, rk); used[rk] = (used[rk] || 0) + 1; }
    });
    // quest target: star on the map, or an arrow on the rim pointing at it
    var qt = root.ABQuestUi && ABQuestUi.minimapTarget && ABQuestUi.minimapTarget();
    if (qt && isFinite(qt.x) && isFinite(qt.y)) {
      var Q = C.quest, qp = toScreen(qt.x, qt.y), ins = (Q.edgeInset || 7) * px;
      if (qp[0] > ins && qp[0] < mapW - ins && qp[1] > ins && qp[1] < H - ins) { marker(g, Q, qp[0], qp[1], px, scale, pulse, null, "quest"); used.quest = 1; }
      else {
        var ang = Math.atan2(qp[1] - cy, qp[0] - cx), ex2 = Math.cos(ang), ey2 = Math.sin(ang);
        var kx = ex2 ? (ex2 > 0 ? mapW - ins - cx : ins - cx) / ex2 : 1e9, ky = ey2 ? (ey2 > 0 ? H - ins - cy : ins - cy) / ey2 : 1e9, kk = Math.min(kx, ky);
        g.save(); g.translate(cx + ex2 * kk, cy + ey2 * kk); g.rotate(ang + Math.PI / 2); g.scale(Q.size * px * 0.8, Q.size * px * 0.8);
        g.beginPath(); g.moveTo(0, -1); g.lineTo(0.9, 0.8); g.lineTo(0, 0.35); g.lineTo(-0.9, 0.8); g.closePath();
        g.lineJoin = "round"; g.lineWidth = 1.5 * px / (Q.size * px * 0.8); g.strokeStyle = Q.stroke; g.stroke(); g.fillStyle = Q.fill; g.fill(); g.restore(); used.quest = 1;
      }
    }
    // TTPC-318: side quest target in teal (diamond on the map, or a rim arrow), separate from the gold main quest star
    var sqt = root.ABQuestUi && ABQuestUi.sideTarget && sidePointerOn() ? ABQuestUi.sideTarget() : null;
    var drawnSide = null, drawnMain = qt && isFinite(qt.x) && isFinite(qt.y) ? { x: qt.x, y: qt.y, kind: qt.kind } : null;
    if (sqt && isFinite(sqt.x) && isFinite(sqt.y)) {
      var SC = sidePointerCfg(), sxp = toScreen(sqt.x, sqt.y), sins = ((C.quest && C.quest.edgeInset) || 7) * px, ssz = ((C.quest && C.quest.size) || 5) * px * 0.8;
      if (drawnMain) {
        var mp = toScreen(qt.x, qt.y);
        if (Math.abs(mp[0] - sxp[0]) < 10 * px && Math.abs(mp[1] - sxp[1]) < 10 * px) {
          sxp[0] += sxp[0] + 12 * px < mapW - sins ? 12 * px : -12 * px;
          if (sxp[0] <= sins) sxp[0] = Math.min(mapW - sins - 1, mp[0] + 12 * px);
        }
      }
      g.save(); g.lineJoin = "round"; g.lineWidth = 1.5 * px; g.strokeStyle = SC.stroke || "#0b2f33"; g.fillStyle = SC.color || "#6fe3e0";
      if (sxp[0] > sins && sxp[0] < mapW - sins && sxp[1] > sins && sxp[1] < H - sins) {
        g.translate(sxp[0], sxp[1]); g.beginPath(); g.moveTo(0, -ssz); g.lineTo(ssz * 0.8, 0); g.lineTo(0, ssz); g.lineTo(-ssz * 0.8, 0); g.closePath();
      } else {
        var sang = Math.atan2(sxp[1] - cy, sxp[0] - cx), sex = Math.cos(sang), sey = Math.sin(sang);
        var skx = sex ? (sex > 0 ? mapW - sins - cx : sins - cx) / sex : 1e9, sky = sey ? (sey > 0 ? H - sins - cy : sins - cy) / sey : 1e9, skk = Math.min(skx, sky);
        g.translate(cx + sex * skk, cy + sey * skk); g.rotate(sang + Math.PI / 2); g.scale(ssz, ssz);
        g.beginPath(); g.moveTo(0, -1); g.lineTo(0.9, 0.8); g.lineTo(0, 0.35); g.lineTo(-0.9, 0.8); g.closePath(); g.lineWidth = 1.5 * px / ssz;
      }
      g.stroke(); g.fill(); g.restore(); used.sideQuest = 1;
      if (env.overlay) {
        /* r457: the full map paints its exit icons last; redraw the same teal marker above them */
        var savedX = sxp[0], savedY = sxp[1];
        overlaySideRedraw = function () {
          var inside = savedX > sins && savedX < mapW - sins && savedY > sins && savedY < H - sins;
          var x = savedX, y = savedY, angle = 0;
          if (!inside) {
            angle = Math.atan2(savedY - cy, savedX - cx);
            var dx = Math.cos(angle), dy = Math.sin(angle);
            var kx = dx ? (dx > 0 ? mapW - sins - cx : sins - cx) / dx : 1e9;
            var ky = dy ? (dy > 0 ? H - sins - cy : sins - cy) / dy : 1e9;
            var kk = Math.min(kx, ky); x = cx + dx * kk; y = cy + dy * kk;
          } else {
            var exit = exitsOnFull(savedX, savedY);
            if (exit) y += y - 22 * px > sins + ssz ? -22 * px : 36 * px;
          }
          g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.translate(x, y);
          g.lineJoin = "round"; g.strokeStyle = SC.stroke || "#0b2f33"; g.fillStyle = SC.color || "#6fe3e0";
          g.beginPath();
          if (inside) {
            g.lineWidth = 1.5 * px;
            g.moveTo(0, -ssz); g.lineTo(ssz * .8, 0); g.lineTo(0, ssz); g.lineTo(-ssz * .8, 0);
          } else {
            g.rotate(angle + Math.PI / 2); g.scale(ssz, ssz); g.lineWidth = 1.5 * px / ssz;
            g.moveTo(0, -1); g.lineTo(.9, .8); g.lineTo(0, .35); g.lineTo(-.9, .8);
          }
          g.closePath(); g.stroke(); g.fill(); g.restore();
        };
        function exitsOnFull(x0, y0) {
          return (world.props || []).some(function (e) {
            if (!e || !(e.kind === "exit" || e.kind === "gate")) return false;
            var ep = toScreen(e.x, e.y);
            return Math.abs(ep[0] - x0) < 14 * px && Math.abs(ep[1] - y0) < 24 * px;
          });
        }
      }
      drawnSide = { x: sqt.x, y: sqt.y, kind: sqt.kind, questId: sqt.questId, destination: sqt.destination, ready: !!sqt.ready };
    }
    pendingSide = drawnSide; pendingMain = drawnMain;
    // you: soft light, ring, and an arrowhead that points where you face
    var P = C.player, pp0 = toScreen(pl.x, pl.y);
    var fa = pl.facing || 0, fdx = Math.cos(fa), fdy = Math.sin(fa);
    var sx = M.a * fdx + M.c * fdy, sy = M.b * fdx + M.d * fdy, sa = Math.atan2(sy, sx);
    glow(g, pp0[0], pp0[1], P.size * px * P.glowRadius, P.glow);
    if (P.ring) { g.lineWidth = 1.2 * px; g.strokeStyle = P.ring; g.beginPath(); g.arc(pp0[0], pp0[1], P.size * px * P.ringRadius * (1 + 0.05 * pulse), 0, TAU); g.stroke(); }
    var prc = iconCtx && iconRect(C, "player");
    if (prc) {
      var psz = P.size * px * (C.painted.icons.playerScale || 1.25);
      drawIcon(g, iconCtx.atlas, prc, pp0[0], pp0[1], psz, sa + Math.PI / 2);
      g.restore(); iconCtx = null;
      if (legendW) drawLegend(g, mapW, W, H, dpr, C, used);
      finishStats(full, fit, used, s, dpr, W, H, fx, fy, pp0, legendW);
      return;
    }
    g.save(); g.translate(pp0[0], pp0[1]); g.rotate(sa + Math.PI / 2); var ps = P.size * px; g.scale(ps, ps);
    g.beginPath(); g.moveTo(0, -1.1); g.lineTo(0.78, 0.85); g.lineTo(0, 0.42); g.lineTo(-0.78, 0.85); g.closePath();
    g.lineJoin = "round"; g.lineWidth = P.strokeWidth * px / ps; g.strokeStyle = P.stroke; g.stroke(); g.fillStyle = P.fill; g.fill();
    g.restore();
    g.restore();

    if (legendW) drawLegend(g, mapW, W, H, dpr, C, used);
    iconCtx = null;
    finishStats(full, fit, used, s, dpr, W, H, fx, fy, pp0, legendW);
  }
  var pendingSide = null, pendingMain = null;
  function finishStats(full, fit, used, s, dpr, W, H, fx, fy, pp0, legendW) {
    var rec = full ? (stat.full = stat.full || {}) : stat;
    rec.mode = full ? "full" : (fit ? "fit" : "follow"); rec.markers = used; rec.s = s / dpr; rec.dpr = dpr; rec.w = W; rec.h = H; rec.focus = [fx, fy];
    rec.player = pp0.map(function (v) { return v / dpr; }); rec.legend = !!legendW;
    rec.sideTarget = pendingSide || null; rec.mainTarget = pendingMain || null;
  }

  function drawLegend(g, x0, W, H, dpr, C, used) {
    var K = C.terrain, L = C.legend || [], T = C.text || {}, px = dpr, fs = (C.full.legendFont || 11.5) * px;
    var atlasL = iconAtlas(C); iconCtx = atlasL ? { atlas: atlasL, C: C } : null;
    var rows = []; L.forEach(function (k) {
      if (k === "player") rows.push(["player", T.player || "You"]);
      else if (k === "unexplored") rows.push(["unexplored", T.unexplored || "Unexplored"]);
      else if (k === "quest") { if (used.quest) rows.push(["quest", C.quest.label || "Quest"]); }
      else if (used[k]) rows.push([k, (C.monsters[k] || C.markers[k] || {}).label || k]);
    });
    var lw = W - x0, pad = 10 * px, rowH = Math.min(21 * px, (H - 2 * pad) / Math.max(1, rows.length));
    var cols = rowH < 17 * px && rows.length > 6 ? 2 : 1, perCol = Math.ceil(rows.length / cols), colW = (lw - pad) / cols;
    g.save();
    g.fillStyle = "rgba(14,9,6,0.55)"; g.fillRect(x0, 0, lw, H); g.strokeStyle = "rgba(214,170,98,0.35)"; g.lineWidth = px; g.beginPath(); g.moveTo(x0 + 0.5, 4 * px); g.lineTo(x0 + 0.5, H - 4 * px); g.stroke();
    g.font = "600 " + fs + "px system-ui, -apple-system, 'Segoe UI', sans-serif"; g.textBaseline = "middle"; g.fillStyle = "#e9dcc3";
    rowH = Math.min(21 * px, (H - 2 * pad) / perCol);
    for (var i = 0; i < rows.length; i++) {
      var col = Math.floor(i / perCol), row = i % perCol, x = x0 + pad + col * colW, y = pad + rowH * (row + 0.5), k = rows[i][0], ix = x + 9 * px;
      var lrc = iconCtx && k !== "unexplored" && iconRect(C, k);
      if (lrc) { drawIcon(g, iconCtx.atlas, lrc, ix, y, 8 * px, 0); }
      else if (k === "player") { g.save(); g.translate(ix, y); g.scale(7.5 * px, 7.5 * px); g.beginPath(); g.moveTo(0, -1.1); g.lineTo(0.78, 0.85); g.lineTo(0, 0.42); g.lineTo(-0.78, 0.85); g.closePath(); g.lineJoin = "round"; g.lineWidth = 1.5 / 7.5; g.strokeStyle = C.player.stroke; g.stroke(); g.fillStyle = C.player.fill; g.fill(); g.restore(); }
      else if (k === "unexplored") { g.fillStyle = K.void; g.fillRect(ix - 8 * px, y - 6 * px, 16 * px, 12 * px); g.strokeStyle = K.frontier; g.lineWidth = px; g.strokeRect(ix - 8 * px, y - 6 * px, 16 * px, 12 * px); g.fillStyle = "#e9dcc3"; }
      else { var m = k === "quest" ? C.quest : (C.monsters[k] || C.markers[k]); marker(g, m, ix, y, px, C.full.legendMarkerScale || 1.6, 0, null, k); }
      g.fillStyle = "#e9dcc3"; g.fillText(rows[i][1], ix + 14 * px, y + 0.5 * px);
    }
    g.restore();
  }

  // Journal > Map: size the canvas to the free space so the whole zone shows with no scrolling
  function sizeFull(canvas, world, parentW) {
    var C = cfg(); if (!C) return false;
    var dpr = Math.max(1, Math.min(C.maxDpr || 3, root.devicePixelRatio || 1)), F = C.full;
    var top = 0; try { top = canvas.getBoundingClientRect().top; } catch (e) { }
    var avail = (root.innerHeight || 390) - top - (F.captionReserve || 52);
    var cssH = Math.max(F.minHeight || 110, Math.min(F.maxHeight || 300, avail));
    var cssW = Math.max(160, Math.round(parentW));
    canvas.style.width = cssW + "px"; canvas.style.height = cssH + "px";
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    return true;
  }

  root.ABMinimap = { redrawSideOverlay: function () { if (overlaySideRedraw) overlaySideRedraw(); }, on: on, draw: draw, sizeFull: sizeFull, debug: function () { return stat; }, cfg: cfg, reset: function () { miniLayer.world = null; overlayLayer.world = null; frameCache = {}; }, matrix: matrix, fitScale: fitScale, revealAll: revealAll, env: function () { return lastEnv ? { world: lastEnv.world, player: lastEnv.player, T: lastEnv.T, pal: lastEnv.pal, iso: lastEnv.iso } : null; } };
})(typeof window !== "undefined" ? window : this);
