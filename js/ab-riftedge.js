/* r355 (Scott t2293u, Dec 28: "Let's go with the trees cliffs and rubble"): Ember Rift outer edges.
   Outside the curved r350 Rift perimeter walls the deep wall mass and the off-map margin showed the dark hex-stone rim
   (the kiln backdrop). This module repaints that outer region as painted natural ground (assets/zonegfx/riftedge/outer_ground.webp,
   composited from the painted Cinderwood litter / canopy / limestone art) with layered painted cliffs (pale limestone blocks,
   Cinderwood boulders), trees (charred Cinderwood trees, briar, pale snags) and rubble (spire rubble piles, slag heaps),
   following the organic curved perimeter, stepped corners, alcoves and nooks.
   Draw-only: tiles, collision, LOS, minimap and fullmap are untouched.
   - ground: painted once per ground bake, after ABAct4Art / ABVibrant, into the ground picture (wall tiles >= 2 steps behind the
     player-facing wall line, feathered with noise so the edge is ragged, never a straight line).
   - off-map margin: wraps ABZoneGfx.ground and lays the same painted ground outside the map, feathered from the map edge.
   - standing cliffs / trees / rubble: wraps ABZoneGfx.list and pushes depth-sorted upright painted sprites (cached tinted copies
     per Rift theme), so they cost one drawImage each and nothing is rebuilt per frame.
   ?riftedge=0 turns it off. */
(function (root) {
  "use strict";
  var OFF = (function () { try { return new URLSearchParams(location.search).get("riftedge") === "0"; } catch (e) { return false; } })();
  var WALL = 1;
  var ART = {
    ground: "assets/zonegfx/riftedge/outer_ground.webp",
    cliff: ["assets/zonegfx/wood/rock1.webp", "assets/zonegfx/mere/rock1.webp", "assets/zonegfx/wood/rock1.webp", "assets/zonegfx/salt/rock1.webp"],
    tree: ["assets/zonegfx/wood/tree1.webp", "assets/zonegfx/wood/tree2.webp", "assets/zonegfx/wood/tree3.webp", "assets/zonegfx/wood/tree1.webp", "assets/zonegfx/wood/tree3.webp", "assets/zonegfx/wood/tree2.webp"],
    rubble: ["assets/zonegfx/spire/rubblepile.webp", "assets/zonegfx/kiln/slagheap.webp", "assets/zonegfx/spire/rubblepile.webp", "assets/zonegfx/wood/rock1.webp"],
    // t2312u: painted cliff faces that replace the brick rim walls on outdoor Ember Rifts (earthy roots / rocky banks / layered stone)
    face: ["assets/walls/cave/face.webp", "assets/zonegfx/mere/bankside.webp", "assets/zonegfx/salt/bankside.webp"],
    rimrock: ["assets/zonegfx/wood/rock1.webp", "assets/zonegfx/mere/rock1.webp", "assets/zonegfx/salt/rock1.webp"]
  };
  var IMG = {}, ready = 0, total = 0;
  function load(u) { if (IMG[u]) return; total++; var im = new Image(); im.decoding = "async"; IMG[u] = im;
    im.onload = function () { ready++; var I = ISOREF; if (I) I.gw = null; };
    im.onerror = function () { ready++; }; im.src = u; }
  var ISOREF = null;
  function ok(im) { return im && im.complete && im.naturalWidth > 0; }
  function hash(i, j, s) { var h = (Math.round(i * 16) * 374761393 + Math.round(j * 16) * 668265263 + (s | 0) * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
  function vnoise(x, y, s) { var xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    var a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; }
  function fbm(x, y, s) { return vnoise(x, y, s) * .6 + vnoise(x * 2.3, y * 2.3, s + 7) * .3 + vnoise(x * 4.7, y * 4.7, s + 13) * .1; }
  function sm(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  function isRift(d) { return !!(d && d.kind === "rift" && d.tiles); }
  function theme(d) { try { return root.ABAct4Art && ABAct4Art.riftTheme ? ABAct4Art.riftTheme(d) : null; } catch (e) { return null; } }
  // t2312u theme split: dungeon / sanctum Rift themes (Ashen Crypt, Blood-Kiln Sanctum) keep their painted brick masonry rim,
  // like campaign dungeons; every other (outdoor / natural) Rift theme gets the painted cliff rim.
  var DUNGEON_THEMES = { crypt: 1, blood: 1 };
  function themeKey(d) { var th = theme(d); if (!th) return ""; var f = String(th.feature || th.id || ""); var m = f.match(/(?:^|_)(basalt|crypt|mire|frost|blood)$/); return m ? m[1] : f; }
  function outdoor(d) { return isRift(d) && !DUNGEON_THEMES[themeKey(d)]; }

  // distance (in tiles, 8-neighbour steps) from the nearest non-wall tile; outside the map counts as wall
  function tileDist(d) {
    var n = d.w * d.h, D = new Uint8Array(n).fill(255), q = new Int32Array(n), h1 = 0, h0 = 0;
    for (var k = 0; k < n; k++) if (d.tiles[k] !== WALL) { D[k] = 0; q[h1++] = k; }
    while (h0 < h1) { var c = q[h0++], ci = c % d.w, cj = (c / d.w) | 0;
      for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) { var ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= d.w || nj >= d.h) continue; var nk = nj * d.w + ni; if (D[nk] > D[c] + 1) { D[nk] = D[c] + 1; q[h1++] = nk; } } }
    return D;
  }
  // outer wall mass = wall tiles joined to the map border through wall tiles (interior wall clumps are not outer)
  function outerMask(d) {
    var W = d.w, H = d.h, M = new Uint8Array(W * H), q = [];
    function push(x, y) { var k = y * W + x; if (!M[k] && d.tiles[k] === WALL) { M[k] = 1; q.push(k); } }
    for (var x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
    for (var y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
    while (q.length) { var c = q.pop(), ci = c % W, cj = (c / W) | 0;
      for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) { var ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue; push(ni, nj); } }
    return M;
  }
  var cache = new WeakMap();
  function info(d) {
    var c = cache.get(d); if (c && c.tiles === d.tiles && c.sig === sig(d)) return c;
    c = { tiles: d.tiles, sig: sig(d), D: tileDist(d), M: outerMask(d), seed: ((d.seed || 1) * 17 + (d.riftTier || 0) * 7) | 0 };
    cache.set(d, c); return c;
  }
  function sig(d) { var s = 0, T = d.tiles; for (var k = 0; k < T.length; k += 7) s = (s * 31 + T[k]) | 0; return s; }

  // ---------- painted ground layer (world space) ----------
  function groundLayer(d, T, I) {
    var g = IMG[ART.ground]; if (!ok(g)) return null;
    var w = d.w * T, h = d.h * T, c = document.createElement("canvas"); c.width = w; c.height = h; var x = c.getContext("2d");
    var pt = x.createPattern(g, "repeat"), kb = T * 5.5 / g.width; if (pt.setTransform) pt.setTransform(new DOMMatrix([kb, 0, 0, kb, 0, 0]));
    x.fillStyle = pt; x.fillRect(0, 0, w, h);
    // alpha: outer wall mass behind the player-facing wall line, feathered + noisy
    var R = 6, mw = d.w * R, mh = d.h * R, m = document.createElement("canvas"); m.width = mw; m.height = mh; var mx = m.getContext("2d");
    var id = mx.createImageData(mw, mh), P = id.data, D = I.D, M = I.M, W = d.w;
    for (var y = 0; y < mh; y++) for (var xx = 0; xx < mw; xx++) {
      var tx = (xx + .5) / R, ty = (y + .5) / R, ti = Math.min(W - 1, tx | 0), tj = Math.min(d.h - 1, ty | 0), k = tj * W + ti, a = 0;
      if (M[k]) {
        // smooth distance estimate: tile distance blurred by sampling neighbours through noise
        // bilinear tile distance so the natural ground follows the curved wall line instead of tile steps
        var fx0 = tx - .5, fy0 = ty - .5, x0 = Math.floor(fx0), y0 = Math.floor(fy0), ax = fx0 - x0, ay = fy0 - y0;
        function Dv(ii, jj) { ii = Math.max(0, Math.min(W - 1, ii)); jj = Math.max(0, Math.min(d.h - 1, jj)); return D[jj * W + ii]; }
        var dd = (Dv(x0, y0) * (1 - ax) + Dv(x0 + 1, y0) * ax) * (1 - ay) + (Dv(x0, y0 + 1) * (1 - ax) + Dv(x0 + 1, y0 + 1) * ax) * ay;
        var nn = (fbm(tx * .55, ty * .55, I.seed) - .5) * .7;
        // the drawn rim tops (dist 1, the curved player-facing Rift wall) stay their painted stone: covering them with
        // natural ground turned the raised tops into blotchy diamond patches with dark seams between blocks.
        // Natural ground starts just behind the rim (dist >= 2, the deep wall mass) along a ragged noisy line.
        a = sm(1.02, 1.45, dd + nn * 0.5);
        if (dd >= 1.5) a = 1;
      }
      P[(y * mw + xx) * 4 + 3] = Math.round(a * 255); P[(y * mw + xx) * 4] = 255;
    }
    mx.putImageData(id, 0, 0);
    x.globalCompositeOperation = "destination-in"; x.imageSmoothingEnabled = true; x.drawImage(m, 0, 0, w, h); x.globalCompositeOperation = "source-over";
    tintGround(x, w, h, d);
    return c;
  }
  function tintGround(x, w, h, d) { // gentle theme wash so the natural ground sits in each Rift tier palette, keeping painted detail
    var th = theme(d); if (!th || !th.mid) return;
    x.save(); x.globalCompositeOperation = "source-atop"; x.globalAlpha = 0.16; x.fillStyle = "rgb(" + th.mid[0] + "," + th.mid[1] + "," + th.mid[2] + ")"; x.fillRect(0, 0, w, h); x.restore();
  }
  // wall tops: the deep outer wall mass is drawn as raised hex-stone roof blocks, which hid the ground picture painted underneath.
  // Repaint the roof picture (ABWalls roof, R px per tile) with the same natural ground, so the outer tops read as natural terrain.
  var RF = new WeakMap();
  function paintRoof(d) {
    if (OFF || !isRift(d)) return;
    var AW = root.ABWalls, W = AW && AW._w && AW._w(); if (!W || W.d !== d || !W.roof) return;
    var I = info(d), R = W.R, key = I.sig + "|" + R + "|" + ((theme(d) || {}).id || "");
    if (RF.get(W.roof) === key) return;
    var L = GL.get(d), c0;
    if (L && L.T === R) c0 = L.c; else { c0 = groundLayer(d, R, I); if (!c0) return; }
    var rx = W.roof.getContext("2d"); rx.save(); rx.setTransform(1, 0, 0, 1, 0, 0); rx.globalAlpha = 1; rx.globalCompositeOperation = "source-over";
    rx.imageSmoothingEnabled = true; rx.drawImage(c0, 0, 0, W.roof.width, W.roof.height); rx.restore();
    W.roofF = null; RF.set(W.roof, key); stats.roofBakes++;
    if (W.OC && W.OC.L) { var Dd = I.D, Mm = I.M; for (var kk in W.OC.L) { if (Mm[kk] && Dd[kk] >= 1) delete W.OC.L[kk]; } }
  }
  var GL = new WeakMap();
  function paintGround(x, d, T) {
    if (OFF || !isRift(d) || !x) return;
    var I = info(d), key = I.sig + "|" + T + "|" + ((theme(d) || {}).id || "");
    var L = GL.get(d); if (!L || L.key !== key) { var c = groundLayer(d, T, I); if (!c) return; L = { key: key, c: c, T: T }; GL.set(d, L); stats.groundBakes++; }
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; x.drawImage(L.c, 0, 0); x.restore();
    buildSprites(d, I);
  }

  // ---------- standing cliffs, trees, rubble ----------
  var SP = new WeakMap(), stats = { roofBakes: 0, groundBakes: 0, sprites: 0, cliffs: 0, trees: 0, rubble: 0, marginDraws: 0 };
  function buildSprites(d, I) {
    var key = I.sig + "|" + themeKey(d); var s = SP.get(d); if (s && s.key === key) return s;
    var W = d.w, H = d.h, D = I.D, M = I.M, out = [], seed = I.seed;
    function distAt(x, y) { // tile distance, outside map grows with distance past the edge
      var ox = x < 0 ? -x : x >= W ? x - W + 1 : 0, oy = y < 0 ? -y : y >= H ? y - H + 1 : 0;
      var cx = Math.max(0, Math.min(W - 1, Math.floor(x))), cy = Math.max(0, Math.min(H - 1, Math.floor(y)));
      var k = cy * W + cx; if (d.tiles[k] !== WALL && !(ox || oy)) return 0;
      return D[k] + Math.max(ox, oy) * 0.9;
    }
    function distT(ii, jj) { ii = Math.max(0, Math.min(W - 1, ii)); jj = Math.max(0, Math.min(H - 1, jj)); return D[jj * W + ii]; }
    function outerAt(x, y) { var cx = Math.max(0, Math.min(W - 1, Math.floor(x))), cy = Math.max(0, Math.min(H - 1, Math.floor(y))); return M[cy * W + cx] === 1; }
    var step = 0.5, MG = 5;
    for (var gy = -MG; gy < H + MG; gy += step) for (var gx = -MG; gx < W + MG; gx += step) {
      var px = gx + hash(gx, gy, seed + 1) * step, py = gy + hash(gx, gy, seed + 2) * step;
      if (!outerAt(px, py)) continue;
      var dd = distAt(px, py); if (dd < 1.05) continue;
      var dens = fbm(px * .23, py * .23, seed + 9); // clumps and clearings
      var r = hash(gx, gy, seed + 3);
      var kind = null, near = dd < 2.6;
      if (near) { if (r < 0.30 + dens * 0.25) kind = "cliff"; else if (r < 0.62) kind = "rubble"; else if (r < 0.74 + dens * 0.1) kind = "tree"; }
      else { if (r < 0.20 + dens * 0.42) kind = "tree"; else if (r < 0.50 + dens * 0.2) kind = "cliff"; else if (r < 0.72) kind = "rubble"; }
      if (!kind) continue;
      // keep sprites from stacking on the same spot
      var clash = false; for (var q = out.length - 1; q >= 0 && q > out.length - 14; q--) { var o = out[q]; if (Math.abs(o.x - px) < 0.55 && Math.abs(o.y - py) < 0.55) { clash = true; break; } }
      if (clash) continue;
      var arr = ART[kind], im = arr[Math.floor(hash(gx, gy, seed + 4) * arr.length) % arr.length];
      var sc = kind === "tree" ? 0.8 + hash(gx, gy, seed + 5) * 0.45 : kind === "cliff" ? 0.85 + hash(gx, gy, seed + 5) * 0.6 : 0.7 + hash(gx, gy, seed + 5) * 0.5;
      if (kind === "tree" && im.indexOf("briar") >= 0) { if (dd < 3.2) im = ART.tree[2]; else sc *= 1.25; }
      out.push({ x: px, y: py, kind: kind, img: im, s: sc, f: hash(gx, gy, seed + 6) < .5, d: dd });
    }
    // t2312u: painted boulders, rubble and a few trees standing on the cliff lip itself, so the stepped tile outline of the rim
    // reads as a broken rocky cliff edge with trees. Bases sit on the outer part of the rim tile (never on the playable floor).
    var step2 = 0.5, outdoorRim = outdoor(d);
    for (var ry = 0; outdoorRim && ry < H; ry += step2) for (var rx = 0; rx < W; rx += step2) {
      var qx = rx + hash(rx, ry, seed + 31) * step2, qy = ry + hash(rx, ry, seed + 32) * step2;
      var qi = Math.floor(qx), qj = Math.floor(qy); if (qi < 0 || qj < 0 || qi >= W || qj >= H) continue;
      var qk = qj * W + qi; if (d.tiles[qk] !== WALL || D[qk] !== 1 || M[qk] !== 1) continue;
      // outward direction = away from the floor (tile-distance gradient)
      var gx2 = distT(qi + 1, qj) - distT(qi - 1, qj), gy2 = distT(qi, qj + 1) - distT(qi, qj - 1), gl = Math.sqrt(gx2 * gx2 + gy2 * gy2) || 1;
      var rr = hash(rx, ry, seed + 33), dens2 = fbm(qx * .2, qy * .2, seed + 35);
      if (rr > 0.84 + dens2 * 0.16) continue;
      var kind2 = rr < 0.08 + dens2 * 0.08 ? "tree" : rr < 0.62 ? "rimrock" : "rubble";
      var arr2 = kind2 === "rimrock" ? ART.rimrock : ART[kind2];
      var im2 = arr2[Math.floor(hash(rx, ry, seed + 34) * arr2.length) % arr2.length];
      if (kind2 === "tree" && im2.indexOf("briar") >= 0) im2 = ART.tree[1];
      var sc2 = kind2 === "tree" ? 0.7 + hash(rx, ry, seed + 36) * 0.3 : kind2 === "rimrock" ? 0.85 + hash(rx, ry, seed + 36) * 0.45 : 0.75 + hash(rx, ry, seed + 36) * 0.35;
      // push the base toward the outer (back) part of the rim tile so the sprite and its contact shadow never reach the floor
      var off = 0.06;
      out.push({ x: qx + gx2 / gl * off, y: qy + gy2 / gl * off, kind: kind2, img: im2, s: sc2, f: hash(rx, ry, seed + 37) < .5, d: 1, rim: 1 });
    }
    out.sort(function (a, b) { return (a.x + a.y) - (b.x + b.y); });
    s = { key: key, list: out }; SP.set(d, s);
    stats.sprites = out.length; stats.cliffs = out.filter(function (o) { return o.kind === "cliff"; }).length; stats.trees = out.filter(function (o) { return o.kind === "tree"; }).length; stats.rubble = out.filter(function (o) { return o.kind === "rubble"; }).length;
    return s;
  }
  var TINT = new WeakMap();
  function tinted(im, th, kind) {
    if (!th || !th.mid) return im;
    var m = TINT.get(im); if (!m) { m = {}; TINT.set(im, m); }
    var key = th.id + "|" + kind; if (m[key]) return m[key];
    var c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight; var g = c.getContext("2d");
    g.drawImage(im, 0, 0); g.globalCompositeOperation = "source-atop"; g.globalAlpha = kind === "tree" ? 0.14 : 0.24;
    g.fillStyle = "rgb(" + th.mid[0] + "," + th.mid[1] + "," + th.mid[2] + ")"; g.fillRect(0, 0, c.width, c.height);
    m[key] = c; return c;
  }
  // standing sprites on the raised outer wall mass must stand on the wall top, not at ground level (where the block covers them)
  function wallLift(d, x, y, s, ISO) {
    if (x < 0 || y < 0 || x >= d.w || y >= d.h) return 0;
    var i = Math.floor(x), j = Math.floor(y); if (d.tiles[j * d.w + i] !== WALL) return 0;
    var AW = root.ABWalls, W = AW && AW._w && AW._w(), hm = 1;
    if (W && W.d === d && W.HM) hm = W.HM[j * d.w + i] || 1;
    return ISO.wallH * ISO.hs * ISO.cp * s * hm;
  }
  var HEIGHT = { tree: 2.9, cliff: 1.7, rubble: 0.62, rimrock: 1.25 };
  function addSprites(k, e, d, s, g, t, a, n, ISO) {
    if (OFF || !isRift(d)) return;
    var I = info(d), S = SP.get(d) || buildSprites(d, I), th = theme(d), sn = ISO.sn, c = ISO.c;
    for (var i = 0; i < S.list.length; i++) (function (o) {
      var im = IMG[o.img]; if (!ok(im)) return; var P = g(o.x, o.y);
      var lift = (o.rim ? 0 : wallLift(d, o.x, o.y, s, ISO)); P = { x: P.x, y: P.y - lift };
      var hgt = s * HEIGHT[o.kind] * o.s, wd = hgt * im.naturalWidth / im.naturalHeight;
      if (P.x < -wd || P.x > t + wd || P.y < -s || P.y > a + hgt + s) return;
      var z = o.x * sn + o.y * c + (o.rim ? 1.6 : 0);
      k.push({ y: z, draw: function () {
        var pic = tinted(im, th, o.kind);
        e.save(); e.translate(P.x, P.y + s * .06); if (o.f) e.scale(-1, 1); e.imageSmoothingEnabled = true;
        // contact shadow
        e.fillStyle = "rgba(0,0,0,.28)"; e.beginPath(); e.ellipse(0, 0, wd * .42, wd * .16, 0, 0, 6.2832); e.fill();
        e.drawImage(pic, -wd / 2, -hgt, wd, hgt); e.restore();
      } });
    })(S.list[i]);
  }


  // ---------- t2312u: outdoor Ember Rift rim = painted cliff faces, not brick masonry ----------
  // Scott (Dec 28, t2312u): "why would there be jagged brick walls on something like that instead of cliffs or trees, the brick
  // walls should be for dungeon layouts". Outdoor / natural Rift themes (Scorched Basalt, Verdant Mire, Frost-Bitten Glass) have
  // their rim redrawn as a natural cliff: painted rocky bank faces (zonegfx mere bankside strips) on the sides facing the floor,
  // a natural ground top, and painted boulders, rubble and trees standing along the lip to break the stepped tile outline.
  // Dungeon / sanctum Rift themes (Ashen Crypt, Blood-Kiln Sanctum) and campaign dungeon / ruin zones (kind !== "rift") are
  // untouched and keep their painted brick masonry rim.
  // Draw-only: the wall tiles, collision, LOS and maps are unchanged; the cliff covers the same tile footprint as the block.
  var FACE = {};
  function faceFor(d) {
    var th = theme(d), f = (th && (th.feature || th.id)) || "basalt";
    var u = ART.face[1]; // t2312u: painted mere bankside, reads as a rocky cliff face (wood = root palisade, salt = pale slabs)
    var fk = u + "|" + ((th && th.id) || ""); if (FACE[fk]) return FACE[fk];
    var im = IMG[u]; if (!ok(im)) return null;
    var c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight; var g = c.getContext("2d");
    g.filter = "brightness(1.75) contrast(1.06) saturate(1.2)"; g.drawImage(im, 0, 0); g.filter = "none";
    if (th && th.mid) { g.globalCompositeOperation = "source-atop"; g.globalAlpha = 0.2; g.fillStyle = "rgb(" + th.mid[0] + "," + th.mid[1] + "," + th.mid[2] + ")"; g.fillRect(0, 0, c.width, c.height); }
    FACE[fk] = c; return c;
  }
  function rimTile(d, I, i, j) { if (i < 0 || j < 0 || i >= d.w || j >= d.h) return false; var k = j * d.w + i; return d.tiles[k] === WALL && I.D[k] === 1 && I.M[k] === 1; }
  function wallTile(d, i, j) { if (i < 0 || j < 0 || i >= d.w || j >= d.h) return true; return d.tiles[j * d.w + i] === WALL; }
  function drawRim(od, e, d, i, j, P, s, n, fg, alpha) {
    var I = info(d), k = j * d.w + i;
    if (!outdoor(d) || !(I.M[k] === 1 && I.D[k] === 1)) return od.apply(null, [e, d, i, j, P, s, n, fg, alpha]);
    var ISO = ISOREF; if (!ISO) return od.apply(null, [e, d, i, j, P, s, n, fg, alpha]);
    var face = faceFor(d), top = IMG[ART.ground];
    if (!face || !ok(top)) return od.apply(null, [e, d, i, j, P, s, n, fg, alpha]);
    var AW = root.ABWalls, WW = AW && AW._w && AW._w(), hm = (WW && WW.d === d && WW.HM) ? (WW.HM[k] || 1) : 1;
    var H = ISO.wallH * ISO.hs * ISO.cp * s * hm * (0.92 + 0.22 * hash(i, j, I.seed + 21));
    var c = ISO.c, sn = ISO.sn, p = ISO.p, ax = c * s, ay = sn * p * s, bx = -sn * s, by = c * p * s;
    // a face is drawn where the neighbour in front is open floor (or off the drawn rim), like the block faces it replaces
    var southOpen = !wallTile(d, i, j + 1) || (!rimTile(d, I, i, j + 1) && !wallTile(d, i, j + 1));
    southOpen = !wallTile(d, i, j + 1);
    var eastOpen = !wallTile(d, i + 1, j);
    // inner corners: a rim neighbour diagonally in front can leave a face toward the floor too
    var base = e.getTransform(), a0 = e.globalAlpha;
    if (alpha !== 1 && alpha != null) e.globalAlpha = a0 * alpha;
    e.save(); e.imageSmoothingEnabled = true;
    var fw = face.width, fh = face.height;
    if (southOpen) {
      var ox = P.x + bx, oy = P.y + by;
      e.setTransform(base.a * ax + base.c * ay, base.b * ax + base.d * ay, base.c * H, base.d * H, base.a * ox + base.c * (oy - H) + base.e, base.b * ox + base.d * (oy - H) + base.f);
      var u = ((i % 3) + 3) % 3;
      e.drawImage(face, u * fw / 3, 0, fw / 3, fh, -0.012, -0.02, 1.024, 1.04);
      e.fillStyle = "rgba(8,5,3,0.06)"; e.fillRect(-0.012, -0.02, 1.024, 1.04);
      // soft shadow at the foot where the cliff meets the floor
      var gr = e.createLinearGradient(0, 0.55, 0, 1.02); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, "rgba(0,0,0,0.38)");
      e.fillStyle = gr; e.fillRect(-0.012, 0.55, 1.024, 0.47);
    }
    if (eastOpen) {
      var ox2 = P.x + ax, oy2 = P.y + ay;
      e.setTransform(base.a * bx + base.c * by, base.b * bx + base.d * by, base.c * H, base.d * H, base.a * ox2 + base.c * (oy2 - H) + base.e, base.b * ox2 + base.d * (oy2 - H) + base.f);
      var u2 = ((j % 3) + 3) % 3;
      e.drawImage(face, u2 * fw / 3, 0, fw / 3, fh, -0.012, -0.02, 1.024, 1.04);
      e.fillStyle = "rgba(4,3,2,0.24)"; e.fillRect(-0.012, -0.02, 1.024, 1.04);
      var gr2 = e.createLinearGradient(0, 0.55, 0, 1.02); gr2.addColorStop(0, "rgba(0,0,0,0)"); gr2.addColorStop(1, "rgba(0,0,0,0.38)");
      e.fillStyle = gr2; e.fillRect(-0.012, 0.55, 1.024, 0.47);
    }
    e.restore();
    // top: natural ground, continuous across neighbouring rim tiles
    e.save();
    e.beginPath();
    e.moveTo(P.x, P.y - H); e.lineTo(P.x + ax, P.y + ay - H); e.lineTo(P.x + ax + bx, P.y + ay + by - H); e.lineTo(P.x + bx, P.y + by - H); e.closePath();
    e.clip();
    e.setTransform(base.a * ax + base.c * ay, base.b * ax + base.d * ay, base.a * bx + base.c * by, base.b * bx + base.d * by, base.a * P.x + base.c * (P.y - H) + base.e, base.b * P.x + base.d * (P.y - H) + base.f);
    var pat = e.createPattern(top, "repeat"), kb = 5.5 / top.naturalWidth; if (pat.setTransform) pat.setTransform(new DOMMatrix([kb, 0, 0, kb, 0, 0]));
    e.fillStyle = pat; e.fillRect(i - 0.03, j - 0.03, 1.06, 1.06);
    var th = theme(d);
    if (th && th.mid) { e.globalAlpha = (alpha !== 1 && alpha != null ? alpha : 1) * a0 * 0.16; e.fillStyle = "rgb(" + th.mid[0] + "," + th.mid[1] + "," + th.mid[2] + ")"; e.fillRect(i - 0.03, j - 0.03, 1.06, 1.06); }
    e.restore();
    if (fg) {
      e.save(); e.fillStyle = "rgba(6,6,10," + (fg === 2 ? ".38)" : ".28)"); e.beginPath();
      e.moveTo(P.x, P.y - H); e.lineTo(P.x + ax, P.y + ay - H); e.lineTo(P.x + ax + bx, P.y + ay + by - H); e.lineTo(P.x + bx, P.y + by - H); e.closePath();
      if (southOpen) { e.moveTo(P.x + bx, P.y + by - H); e.lineTo(P.x + bx + ax, P.y + by + ay - H); e.lineTo(P.x + bx + ax, P.y + by + ay); e.lineTo(P.x + bx, P.y + by); e.closePath(); }
      if (eastOpen) { e.moveTo(P.x + ax, P.y + ay - H); e.lineTo(P.x + ax + bx, P.y + ay + by - H); e.lineTo(P.x + ax + bx, P.y + ay + by); e.lineTo(P.x + ax, P.y + ay); e.closePath(); }
      e.fill(); e.restore();
    }
    e.globalAlpha = a0; stats.rimDraws = (stats.rimDraws || 0) + 1;
  }

  // ---------- off-map margin ----------
  function paintMargin(e, d, s, g, n, ISO) {
    if (OFF || !isRift(d)) return;
    var gi = IMG[ART.ground]; if (!ok(gi)) return;
    var M = 40, W = d.w, H = d.h;
    e.save();
    var O = g(0, 0), c = ISO.c, sn = ISO.sn, p = ISO.p;
    e.setTransform(n * c * s, n * sn * p * s, -n * sn * s, n * c * p * s, n * O.x, n * O.y);
    // build margin picture in tile units at 12 px / tile, cached per world + theme
    var key = info(d).sig + "|" + ((theme(d) || {}).id || "");
    var mc = MARGIN.get(d);
    if (!mc || mc.key !== key) {
      var R = 12, cw = (W + 2 * M) * R, ch = (H + 2 * M) * R, cv = document.createElement("canvas"); cv.width = cw; cv.height = ch; var x = cv.getContext("2d");
      var pt = x.createPattern(gi, "repeat"), kb = R * 5.5 / gi.width; if (pt.setTransform) pt.setTransform(new DOMMatrix([kb, 0, 0, kb, 0, 0]));
      x.fillStyle = pt; x.fillRect(0, 0, cw, ch);
      tintGround(x, cw, ch, d);
      // alpha: 0 inside the map (the ground picture owns it), feathered in over ~1 tile outside, fading to dark far out
      var id = x.getImageData(0, 0, cw, ch), P = id.data, I = info(d);
      for (var y = 0; y < ch; y++) for (var xx = 0; xx < cw; xx++) {
        var tx = (xx + .5) / R - M, ty = (y + .5) / R - M;
        var outx = tx < 0 ? -tx : tx > W ? tx - W : 0, outy = ty < 0 ? -ty : ty > H ? ty - H : 0, od = Math.max(outx, outy);
        var i4 = (y * cw + xx) * 4;
        if (od <= 0) { P[i4 + 3] = 0; continue; }
        var nn = (fbm(tx * .5, ty * .5, I.seed + 3) - .5) * .8;
        var a = sm(0, 1.0, od + nn * Math.min(1, od));
        var far = sm(7, 16, od); // far margin sinks into the dark
        P[i4] = P[i4] * (1 - far * .75); P[i4 + 1] = P[i4 + 1] * (1 - far * .75); P[i4 + 2] = P[i4 + 2] * (1 - far * .75);
        P[i4 + 3] = Math.round(a * 255);
      }
      x.putImageData(id, 0, 0);
      mc = { key: key, c: cv }; MARGIN.set(d, mc);
    }
    e.imageSmoothingEnabled = true; e.drawImage(mc.c, -M, -M, W + 2 * M, H + 2 * M);
    e.restore(); stats.marginDraws++;
  }
  var MARGIN = new WeakMap();

  function hook() {
    var Z = root.ABZoneGfx, V = root.ABVibrant, A = root.ABAct4Art;
    if (!Z || Z.__riftedge) return !!(Z && Z.__riftedge);
    Object.keys(ART).forEach(function (k) { var v = ART[k]; if (typeof v === "string") load(v); else v.forEach(load); });
    // ground picture: after the last ground pass (vibrant if present, else act4 art)
    if (V && V.bake) { var vb = V.bake; V.bake = function (x, d, T) { var r = vb.apply(this, arguments); try { paintGround(x, d, T); paintRoof(d); } catch (err) { console.warn("riftedge", err); } return r; }; }
    var AW = root.ABWalls; if (AW && AW.bake) { var wb = AW.bake; AW.bake = function (x, d) { var r = wb.apply(this, arguments); try { paintRoof(d); } catch (err) { console.warn("riftedge roof", err); } return r; }; }
    else if (A && A.bakeGround) { var ab = A.bakeGround; A.bakeGround = function (x, d, T) { var r = ab.apply(this, arguments); try { paintGround(x, d, T); paintRoof(d); } catch (err) { console.warn("riftedge", err); } return r; }; }
    var og = Z.ground; Z.ground = function (e, d, s, g, t, a, n, ISO) { ISOREF = ISO; var r = og.apply(this, arguments); try { paintMargin(e, d, s, g, n, ISO); } catch (err) { console.warn("riftedge margin", err); } return r; };
    var AW2 = root.ABWalls;
    if (AW2 && AW2.draw && !AW2.__riftedgeRim) { var odw = AW2.draw; AW2.draw = function (e, d, i, j, P, s, n, fg, alpha) {
      if (OFF || !isRift(d)) return odw.apply(this, arguments);
      try { return drawRim(odw, e, d, i, j, P, s, n, fg, alpha); } catch (err) { console.warn("riftedge rim", err); return odw.apply(this, arguments); } }; AW2.__riftedgeRim = true; }
    var ol = Z.list; Z.list = function (k, e, d, s, g, t, a, n, ISO, abL) { var r = ol.apply(this, arguments); try { if (SP.get(d) || isRift(d)) addSprites(k, e, d, s, g, t, a, n, ISO); } catch (err) { console.warn("riftedge list", err); } return r; };
    Z.__riftedge = true; return true;
  }
  if (!hook()) { var tries = 0, iv = setInterval(function () { if (hook() || ++tries > 200) clearInterval(iv); }, 50); }
  root.ABRiftEdge = { _gl: function (d) { var L = GL.get(d); return L && L.c; }, stats: stats, off: OFF, sprites: function (d) { var s = SP.get(d); return s ? s.list : null; }, rebuild: function () { } };
})(typeof window !== "undefined" ? window : self);
