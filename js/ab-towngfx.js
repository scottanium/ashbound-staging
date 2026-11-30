// v84v town reskin: painted art for the town houses and the standing town NPCs (data/towngfx.json, assets/towngfx/).
// Hooks in index.html: isoHouseC() calls ABTownGfx.house(...) first (iso view only); bd() calls ABTownGfx.npc(...) first.
// Only the look changes: footprints (BUILDING tiles), collision, doors, names, talking and positions stay the game's.
// ?tgfx=0 = old look. Low graphics (settings.gfx==="low" / LOW_FX / ?zgfx=low) uses data.low (no glows, no breathing).
(function (root) {
  "use strict";
  var Q = null; try { Q = new URLSearchParams(location.search).get("tgfx"); } catch (e) {}
  var ZQ = null; try { ZQ = new URLSearchParams(location.search).get("zgfx"); } catch (e) {}
  var BQ = null; try { BQ = new URLSearchParams(location.search).get("tbound"); } catch (e) {}
  var CFG = null, IMG = {}, left = 0, total = 0, miss = [], stats = { houses: 0, npcs: 0, ghosts: 0, props: 0, ms: 0 };
  function off() { return Q === "0" || !CFG || CFG.enabled === false; }
  function lowFx() {
    if (ZQ === "low" || Q === "low") return true; if (root.ASHBOUND_CONFIG && root.ASHBOUND_CONFIG.LOW_FX) return true;
    var s = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.settings; return !!(s && s.gfx === "low");
  }
  function opt(k, dflt) { var L = lowFx() && CFG.low || {}; return L[k] !== undefined ? L[k] : dflt; }
  function load(name) {
    if (IMG[name] !== undefined) return; IMG[name] = null; left++; total++;
    var im = new Image(); im.decoding = "async";
    im.onload = function () { IMG[name] = im; left--; }; im.onerror = function () { miss.push(name); left--; };
    im.src = "assets/towngfx/" + name + ".webp";
  }
  fetch("data/towngfx.json").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    CFG = j; if (off()) return;
    Object.keys(j.towns || {}).forEach(function (z) { var H = j.towns[z].houses || {}; Object.keys(H).forEach(function (p) { load(H[p].img); }); });
    Object.keys(j.npcs || {}).forEach(function (u) { load(j.npcs[u].img); });
    var need = {}; Object.keys(j.towns || {}).forEach(function (z) { var T = j.towns[z]; (T.dress || []).forEach(function (q) { if (q.art) need[q.art] = 1; }); if (T.fountain) need[T.fountain] = 1;
      Object.keys(T.propArt || {}).forEach(function (k) { need[T.propArt[k]] = 1; }); });
    Object.keys(need).forEach(function (a) { var A = ((j.dress || {}).art || {})[a]; if (A) load(A.img); });
    if (j.bound && BQ !== "0") { var BB = j.bound; Object.keys(BB.tex || {}).forEach(function (k) { load(BB.tex[k].img); }); Object.keys(BB.art || {}).forEach(function (k) { load(BB.art[k].img); }); hookGfx(); }
    hookZones(); try { var W = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.world; if (W) addDress(W); } catch (e) {}
  }).catch(function () { CFG = null; });

  // pre-scaled copies near the on-screen device size (6% buckets), like ab-zonegfx fit()
  var FIT = new Map();
  function fit(im, Hd) {
    if (Hd >= im.height * .8) return im;
    var b = Math.ceil(Math.log(Math.max(2, Hd)) / Math.log(1.06)), Hq = Math.min(im.height, Math.ceil(Math.pow(1.06, b)));
    var m = FIT.get(im); if (!m) { m = {}; FIT.set(im, m); } if (m[b]) return m[b];
    var Wq = Math.max(1, Math.round(Hq * im.width / im.height)), c = document.createElement("canvas"); c.width = Wq; c.height = Hq;
    var x = c.getContext("2d"), src = im;
    if (im.height > Hq * 2.2) { var c2 = document.createElement("canvas"); c2.height = Hq * 2; c2.width = Math.round(c2.height * im.width / im.height); var x2 = c2.getContext("2d"); x2.imageSmoothingQuality = "high"; x2.drawImage(im, 0, 0, c2.width, c2.height); src = c2; }
    x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, Wq, Hq); return m[b] = c;
  }
  // east-facing buildings (footprint taller than wide): the art is mirrored so the door lands on the visible east face
  var FLIPC = new Map();
  function mirror(im) {
    var c = FLIPC.get(im); if (c) return c; c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
    var x = c.getContext("2d"); x.translate(im.width, 0); x.scale(-1, 1); x.drawImage(im, 0, 0); FLIPC.set(im, c); return c;
  }
  var STAMP = {};
  function rgb(h) { h = String(h || "#000"); return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)]; }
  function stamp(col) {
    if (STAMP[col]) return STAMP[col]; var c = document.createElement("canvas"); c.width = c.height = 64; var x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32), k = rgb(col);
    g.addColorStop(0, "rgba(" + k + ",1)"); g.addColorStop(.45, "rgba(" + k + ",.5)"); g.addColorStop(1, "rgba(" + k + ",0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return STAMP[col] = c;
  }
  function dpr(e) { return Math.abs(e.getTransform().a) || 3; }
  function time() { return (root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.time) || 0; }
  function glows(e, G, x0, y0, wd, hgt, s, al, seed) {
    if (!G || !opt("glow", true)) return;
    var t = time(); e.save(); e.globalCompositeOperation = "lighter";
    for (var i = 0; i < G.length; i++) {
      var q = G[i], fl = 1 + Math.sin(t * 6.3 + seed + i * 1.7) * (q[4] || 0) * .6 + Math.sin(t * 13.1 + i) * (q[4] || 0) * .4, r = q[2] * s * fl;
      var gx = x0 + q[0] * wd, gy = y0 + q[1] * hgt; e.globalAlpha = al * (q[5] || .5); e.drawImage(stamp(q[3]), gx - r, gy - r, r * 2, r * 2);
    }
    e.restore();
  }
  function houseDef(d, t) {
    if (off() || !d || d.kind !== "town") return null; var T = (CFG.towns || {})[d.id]; if (!T) return null;
    var place = String(t.sprite || "").split("_")[0], H = (T.houses || {})[place]; if (!H) return null;
    var im = IMG[H.img]; return im ? { H: H, im: im } : null;
  }
  // index.html isoHouseC(): F = isoFoot footprint, hits(x0,y0,x1,y1) = hero-behind test, fadeA = the game's occluder alpha.
  // returns 0 (not drawn: the game draws its old house), 1 drawn, 2 drawn faded (hero behind it)
  function house(e, d, t, s, g, F, hits, fadeA) {
    var R = houseDef(d, t); if (!R) return 0; var t0 = performance.now(), H = R.H, im = R.im, D0 = CFG.house || {};
    var mir = (F.y1 - F.y0) > (F.x1 - F.x0) + .5; if (mir) im = mirror(im);
    var B = g(F.x1, F.y0), C = g(F.x1, F.y1), Dp = g(F.x0, F.y1), span = B.x - Dp.x, ov = H.ov != null ? H.ov : D0.ov || 0;
    var sc = H.scale != null ? H.scale : (D0.scale != null ? D0.scale : 1);
    var wd = span * (1 + 2 * ov) * sc, hgt = wd * im.height / im.width, ay = H.ay != null ? H.ay : D0.ay != null ? D0.ay : .98;
    var x0 = Dp.x + span / 2 - wd / 2 + (mir ? -1 : 1) * (H.dx != null ? H.dx : D0.dx || 0) * s, y0 = C.y - hgt * ay + (H.dy != null ? H.dy : D0.dy || 0) * s;
    var fa = hits(x0 + s * .7, y0 + s * .7, x0 + wd - s * .7, C.y), al = fa ? fadeA : 1;
    e.save(); e.globalAlpha = al; e.imageSmoothingEnabled = true; e.drawImage(fit(im, hgt * dpr(e)), x0, y0, wd, hgt); e.restore();
    glows(e, mir && H.glow ? H.glow.map(function (q) { return [1 - q[0]].concat(q.slice(1)); }) : H.glow, x0, y0, wd, hgt, s, al, (t.x || 0) * 3.1);
    if (!fa) ghosts(e, x0 + wd * .06, y0, x0 + wd * .94, C.y - s * .15, s);
    stats.houses++; stats.ms += performance.now() - t0; return fa ? 2 : 1;
  }
  // NPCs drawn earlier this frame (they sort behind any house drawn after them): {t,P,s,rect,label}
  var DRAWN = [], DKEY = -1;
  function frameList() { var k = time(); if (k !== DKEY) { DKEY = k; DRAWN.length = 0; } return DRAWN; }
  function ghosts(e, x0, y0, x1, y1, s) {
    var G = (CFG.house || {}).npcGhost; if (!G) return; var L = frameList();
    for (var i = 0; i < L.length; i++) { var q = L[i], r = q.rect; if (r[2] < x0 || r[0] > x1 || r[3] < y0 || r[1] > y1) continue;
      e.save(); e.globalAlpha = G; drawNpc(e, q.R, q.t, q.P, q.s, true); e.restore(); if (q.label) q.label(); stats.ghosts++; }
  }
  function npcDef(t) {
    if (off() || !t || !t.uid) return null; var N = (CFG.npcs || {})[t.uid]; if (!N) return null; var im = IMG[N.img]; return im ? { N: N, im: im } : null;
  }
  // index.html bd(): draws the NPC at screen point P (feet), s = tile px. Returns the nameplate lift in px, or 0 if not drawn (old figure).
  function drawNpc(e, R, t, P, s, ghost) {
    var N = R.N, im = R.im, D0 = CFG.npc || {};
    var hgt = s * (N.h || D0.h || 1.3), wd = hgt * im.width / im.height, ay = N.ay != null ? N.ay : D0.ay != null ? D0.ay : .98;
    var br = opt("breathe", N.breathe != null ? N.breathe : D0.breathe || 0), tt = time(), ph = ((t.x || 0) * 7.3 + (t.y || 0) * 3.1) % 6.28;
    var sy = 1 + br * Math.sin(tt * 1.9 + ph), sx = 1 - br * .5 * Math.sin(tt * 1.9 + ph);
    var flip = false, pl = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.player;
    if ((N.faceHero != null ? N.faceHero : D0.faceHero) && pl) { var dx = (pl.x - t.x) - (pl.y - t.y); flip = dx > .35; } // screen-x of the hero relative to the NPC (yaw 45)
    if (N.flip) flip = !flip;
    var SH = N.shadow || D0.shadow;
    e.save();
    if (SH) { e.fillStyle = "rgba(0,0,0," + SH[2] + ")"; e.beginPath(); e.ellipse(P.x, P.y, s * SH[0], s * SH[1], 0, 0, Math.PI * 2); e.fill(); }
    e.translate(P.x, P.y); if (flip) e.scale(-1, 1); e.scale(sx, sy); e.imageSmoothingEnabled = true;
    e.drawImage(fit(im, hgt * dpr(e)), -wd / 2, -hgt * ay, wd, hgt); e.restore();
    if (N.glow && !ghost) { var G = N.glow.map(function (q) { return flip ? [1 - q[0]].concat(q.slice(1)) : q; }); glows(e, G, P.x - wd / 2, P.y - hgt * ay, wd, hgt, s, 1, ph); }
    return { lift: hgt * (N.labelAt != null ? N.labelAt : D0.labelAt || 1) + s * .08, rect: [P.x - wd / 2, P.y - hgt * ay, P.x + wd / 2, P.y] };
  }
  // index.html bd(): draws the NPC at screen point P (feet), s = tile px; label() = the game's nameplate (redrawn on top if a house later covers the NPC).
  // Returns the nameplate lift in px, or 0 if not drawn (the game draws its old figure).
  function npc(e, t, P, s, label) {
    var R = npcDef(t); if (!R) return 0; var t0 = performance.now(), r = drawNpc(e, R, t, P, s, false);
    frameList().push({ R: R, t: t, P: { x: P.x, y: P.y }, s: s, rect: r.rect, label: label ? function () { label(r.lift); } : null });
    stats.npcs++; stats.ms += performance.now() - t0; return r.lift;
  }
  // ---- dressing: carts, trees, lamps, the fountain ... (kind "decor" + tdress, or the town's fountain prop) ----
  function art(id) { var A = ((CFG && CFG.dress) || {}).art; return A && A[id] || null; }
  function dressArt(d, b) {
    if (off() || !d || d.kind !== "town") return null;
    var T = (CFG.towns || {})[d.id] || {}, id = b.tdress ? b.art : (b.kind === "fountain" ? T.fountain : (T.propArt || {})[b.kind]); if (!id) return null;
    var A = art(id) || bart(id), im = A && IMG[A.img]; return im ? { A: A, im: im } : null;
  }
  // index.html isoProp3 wrapper: returns true when drawn. hits = hero-behind test (the game's occluder), fadeA = its alpha.
  function prop(e, d, b, s, g, hits, fadeA) {
    if (b.kind === "gate" && bdef(d)) return true; // the boundary draws the gateway (pillars + open leaves); the old door slab belonged to the tall rim
    var R = dressArt(d, b); if (!R) return false; return paint(e, R, b, s, g, hits, fadeA, 1);
  }
  function paint(e, R, b, s, g, hits, fadeA, alpha) {
    var t0 = performance.now(), A = R.A, im = R.im, P = g(b.x, b.y), k = (b.s || 1) * s;
    var wd = A.drawW ? A.drawW * k : A.drawH * k * im.width / im.height, hgt = wd * im.height / im.width, ax = A.ax != null ? A.ax : .5, ay = A.ay != null ? A.ay : .9, fl = !!b.flip;
    var x0 = P.x - wd * (fl ? 1 - ax : ax), y0 = P.y - hgt * ay;
    if (x0 > root.innerWidth + 40 || x0 + wd < -40 || y0 > root.innerHeight + 40 || P.y < -40) return true;
    var tall = hgt > wd * .8, fa = hits && hits(x0 + wd * (tall ? .3 : .15), y0 + hgt * .1, x0 + wd * (tall ? .7 : .85), P.y), al = (fa ? fadeA : 1) * alpha;
    e.save(); e.globalAlpha = al; e.imageSmoothingEnabled = true; e.translate(P.x, P.y); if (fl) e.scale(-1, 1);
    e.drawImage(fit(im, hgt * dpr(e)), -wd * ax, -hgt * ay, wd, hgt); e.restore();
    if (A.glow) glows(e, fl ? A.glow.map(function (q) { return [1 - q[0]].concat(q.slice(1)); }) : A.glow, x0, y0, wd, hgt, s, al, (b.x || 0) * 2.3 + (b.y || 0));
    stats.props++; stats.ms += performance.now() - t0; return true;
  }
  // props are (re)built on every town load: idempotent, runs BEFORE the zone hooks so waypoint / portal / arrival see the solid tiles
  function addDress(w) {
    if (off() || !w || w.kind !== "town" || !w.props || !w.tiles) return; var T = (CFG.towns || {})[w.id]; if (!T) return;
    w.props = w.props.filter(function (p) { return !p.tdress; });
    (T.paths || []).forEach(function (r) { for (var j = r[1]; j <= r[3]; j++) for (var i = r[0]; i <= r[2]; i++) if (i > 0 && j > 0 && i < w.w - 1 && j < w.h - 1 && w.tiles[j * w.w + i] === 0) w.tiles[j * w.w + i] = 6; });
    (T.dress || []).forEach(function (q, n) {
      if (q.art && art(q.art)) w.props.push({ uid: "tdress" + n, kind: "decor", sprite: "tdress_" + q.art, tdress: true, art: q.art, x: q.x, y: q.y, flip: !!q.flip, s: q.s || 1 });
      (q.solid || []).forEach(function (c) { var i = c[0], j = c[1]; if (i > 0 && j > 0 && i < w.w - 1 && j < w.h - 1 && w.tiles[j * w.w + i] === 0) w.tiles[j * w.w + i] = 7; });
    });
  }
  var HOOKED = false;
  function hookZones() {
    if (HOOKED) return; var Z = root.ABZones; if (!Z || !Z.onWorld) { setTimeout(hookZones, 50); return; } HOOKED = true;
    var ow = Z.onWorld; Z.onWorld = function (w) { try { addDress(w); } catch (e) {} return ow.apply(Z, arguments); };
  }
  // ---- v84v town boundary: low painted wall on the walkable edge + painted backdrop beyond it (data/towngfx.json bound, towns.<id>.bound) ----
  function bart(id) { var A = ((CFG && CFG.bound) || {}).art; return A && A[id] || null; }
  function bdef(d) { if (off() || BQ === "0" || !d || d.kind !== "town" || !CFG.bound) return null; var T = (CFG.towns || {})[d.id]; return T && T.bound || null; }
  function texOk() { var X = CFG.bound.tex; for (var k in X) if (!IMG[X[k].img]) return false; return true; }
  function cv(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  function pat(x, name, rep, rot, ox, oy) { // pattern in tile units: one texture repeat = rep tiles
    var im = IMG[CFG.bound.tex[name].img], p = x.createPattern(im, "repeat"), m = new DOMMatrix();
    m.translateSelf(ox || 0, oy || 0); if (rot) m.rotateSelf(rot); m.scaleSelf(rep / im.width, rep / im.width); p.setTransform(m); return p;
  }
  function sstep(a, b, v) { var q = Math.max(0, Math.min(1, (v - a) / (b - a))); return q * q * (3 - 2 * q); }
  function dIn(I, x, y) { var dx = Math.max(I[0] - x, 0, x - I[2]), dy = Math.max(I[1] - y, 0, y - I[3]); return Math.hypot(dx, dy); }
  var BK = { key: "", c: null };
  function bakeBack(d, Bd) {
    var BD = CFG.bound.backdrop, P = lowFx() ? BD.pxLow || 14 : BD.px || 26, B = BD.band || 12, key = d.id + "|" + P + "|" + d.w + "x" + d.h;
    if (BK.key === key) return BK; if (!texOk()) return null; var t0 = performance.now();
    var W = d.w + 2 * B, H = d.h + 2 * B, c = cv(W * P, H * P), x = c.getContext("2d"), I = Bd.inside;
    x.setTransform(P, 0, 0, P, B * P, B * P); x.imageSmoothingEnabled = true;
    x.fillStyle = pat(x, "meadow", 5); x.fillRect(-B, -B, W, H);
    (Bd.fields || []).forEach(function (f) { var r = f.r; x.save(); x.beginPath(); x.rect(r[0], r[1], r[2] - r[0], r[3] - r[1]); x.clip();
      x.fillStyle = pat(x, f.tex, f.rep || 4, f.rot || 0, r[0], r[1]); x.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); x.restore();
      if (f.hedge !== false) { x.lineJoin = "round"; x.strokeStyle = BD.hedge || "#2c3a1c"; x.globalAlpha = .85; x.lineWidth = .38; x.strokeRect(r[0], r[1], r[2] - r[0], r[3] - r[1]);
        x.strokeStyle = "rgba(70,84,40,.22)"; x.lineWidth = .12; x.strokeRect(r[0] - .06, r[1] - .06, r[2] - r[0], r[3] - r[1]); x.globalAlpha = 1; } });
    (Bd.roads || []).forEach(function (r) { var q = r.r, v = (q[3] - q[1]) >= (q[2] - q[0]); x.save(); x.beginPath(); x.rect(q[0], q[1], q[2] - q[0], q[3] - q[1]); x.clip();
      x.fillStyle = v ? pat(x, "road", q[2] - q[0], 0, q[0], 0) : pat(x, "road", q[3] - q[1], 90, 0, q[1]); x.fillRect(q[0], q[1], q[2] - q[0], q[3] - q[1]); x.restore(); });
    x.strokeStyle = "rgba(0,0,0,.32)"; x.lineWidth = .7; x.strokeRect(I[0] - .35, I[1] - .35, I[2] - I[0] + .7, I[3] - I[1] + .7); // ground shade at the wall foot
    x.setTransform(1, 0, 0, 1, 0, 0);
    // fade into darkness: alpha + colour toward fog with distance from the inside edge
    var id = x.getImageData(0, 0, c.width, c.height), px = id.data, F = BD.fade || [2.2, 11.5], fog = rgb(BD.fog || "#0b0907");
    for (var j = 0; j < c.height; j++) { var ty = j / P - B; for (var i = 0; i < c.width; i++) { var tx = i / P - B, o = (j * c.width + i) * 4;
      if (tx > I[0] && tx < I[2] && ty > I[1] && ty < I[3]) { px[o + 3] = 0; continue; }
      var k = sstep(F[0], F[1], dIn(I, tx, ty)); if (k <= 0) continue; var m = Math.min(1, k * 1.15);
      px[o] += (fog[0] - px[o]) * m; px[o + 1] += (fog[1] - px[o + 1]) * m; px[o + 2] += (fog[2] - px[o + 2]) * m; px[o + 3] = 255 * (1 - k * k); } }
    x.putImageData(id, 0, 0);
    BK = { key: key, c: c, P: P, B: B }; stats.bakeMs = +(performance.now() - t0).toFixed(1); return BK;
  }
  // wall face strips: lit (south-facing) + shaded (east-facing), with foot AO and a top highlight, baked once
  var WF = null;
  function faces() {
    if (WF) return WF; var F = IMG[CFG.bound.tex.wallface.img], C = IMG[CFG.bound.tex.wallcap.img]; if (!F || !C) return null; var W0 = CFG.bound.wall;
    function mkF(sh) { var c = cv(F.width, F.height), x = c.getContext("2d"); x.drawImage(F, 0, 0);
      var g = x.createLinearGradient(0, 0, 0, F.height); g.addColorStop(0, "rgba(255,230,190,.18)"); g.addColorStop(.12, "rgba(0,0,0,0)"); g.addColorStop(.72, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.55)");
      x.fillStyle = g; x.fillRect(0, 0, F.width, F.height); if (sh < 1) { x.fillStyle = "rgba(10,6,4," + (1 - sh) + ")"; x.fillRect(0, 0, F.width, F.height); } return c; }
    WF = { s: mkF(1), e: mkF(W0.eastShade || .72), cap: C }; return WF;
  }
  // segments: {o:"x"|"y", a,b (along), c0,c1 (body across, tile coords), f (visible face line)}
  function segs(Bd) {
    if (Bd._segs) return Bd._segs; var I = Bd.inside, t = CFG.bound.wall.t || .34, G = Bd.gate || [], out = [], k;
    for (k = Math.floor(I[0] - t); k < I[2] + t; k++) { var a = Math.max(k, I[0] - t), b = Math.min(k + 1, I[2] + t); if (b - a < .01) continue;
      var cx = (a + b) / 2; if (!(G.length && cx > G[0] && cx < G[1])) out.push({ o: "x", a: a, b: b, c0: I[1] - t, c1: I[1], n: k }); // north: inner face visible
      out.push({ o: "x", a: a, b: b, c0: I[3], c1: I[3] + t, n: k }); } // south: outer face visible
    for (k = Math.floor(I[1]); k < I[3]; k++) { var a2 = Math.max(k, I[1]), b2 = Math.min(k + 1, I[3]);
      out.push({ o: "y", a: a2, b: b2, c0: I[0] - t, c1: I[0], n: k }); out.push({ o: "y", a: a2, b: b2, c0: I[2], c1: I[2] + t, n: k }); }
    Bd._segs = out; return out;
  }
  function wallSeg(e, q, s, g, hpx, WFc, rep) {
    var tex = q.o === "x" ? WFc.s : WFc.e, cap = WFc.cap, ov = .025, a = q.a - ov, b = q.b + ov;
    var A = q.o === "x" ? g(a, q.c1) : g(q.c1, a), B = q.o === "x" ? g(b, q.c1) : g(q.c1, b);
    var u0 = ((q.n % rep) + rep) % rep / rep, uw = (b - a) / rep, sx = u0 * tex.width, sw = Math.min(tex.width - sx, uw * tex.width);
    e.save(); e.transform(B.x - A.x, B.y - A.y, 0, hpx, A.x, A.y - hpx); e.drawImage(tex, sx, 0, Math.max(1, sw), tex.height, 0, 0, 1, 1); e.restore();
    var C0 = q.o === "x" ? g(a, q.c0) : g(q.c0, a); // cap: u along the wall, v across (c0 -> c1)
    e.save(); e.transform(B.x - A.x, B.y - A.y, A.x - C0.x, A.y - C0.y, C0.x, C0.y - hpx); e.drawImage(cap, u0 * cap.width, 0, Math.max(1, Math.min(cap.width - u0 * cap.width, uw * cap.width)), cap.height, 0, 0, 1, 1); e.restore();
  }
  // index.html: ABZoneGfx.list(k, e, d, s, g, t, a, n, ISO, abL) is wrapped: adds the backdrop (first), wall segments, gate pillars, scenery sprites, depth-sorted with the town
  function boundList(k, e, d, s, g, ISO) {
    var Bd = bdef(d); if (!Bd) return; var t0 = performance.now(), BKc = bakeBack(d, Bd), WFc = faces(); if (!BKc || !WFc) return;
    var z = function (x, y) { return x * ISO.sn + y * ISO.c; }, H = ISO.H, W0 = CFG.bound.wall, hpx = (W0.h || .6) * s, rep = W0.tex || 2, F = CFG.bound.backdrop.fade || [2.2, 11.5];
    var hits = function (zz) { return function (a0, b0, c0, q0) { return !!(H && H.z < zz && isoHitsL(H, a0, b0, c0, q0)); }; };
    k.push({ y: -1e9, tag: "tbound:back", draw: function () {
      var O = g(0, 0), X = g(1, 0), Y = g(0, 1), P = BKc.P, B = BKc.B, ex = [X.x - O.x, X.y - O.y], ey = [Y.x - O.x, Y.y - O.y];
      e.save(); e.imageSmoothingEnabled = true; e.transform(ex[0] / P, ex[1] / P, ey[0] / P, ey[1] / P, O.x - B * (ex[0] + ey[0]), O.y - B * (ex[1] + ey[1])); e.drawImage(BKc.c, 0, 0); e.restore(); } });
    var vw = root.innerWidth, vh = root.innerHeight, n = 0;
    segs(Bd).forEach(function (q) {
      var m = q.o === "x" ? g((q.a + q.b) / 2, q.c1) : g(q.c1, (q.a + q.b) / 2); if (m.x < -s * 2 || m.x > vw + s * 2 || m.y < -s || m.y > vh + s * 2) return; n++;
      var zz = q.o === "x" ? z((q.a + q.b) / 2, (q.c0 + q.c1) / 2) : z((q.c0 + q.c1) / 2, (q.a + q.b) / 2);
      k.push({ y: zz, draw: function () { wallSeg(e, q, s, g, hpx, WFc, rep); } });
    });
    var Pa = bart(W0.pillar || "pillar"), Pim = Pa && IMG[Pa.img], G = Bd.gate, I = Bd.inside, tt = W0.t || .34;
    if (G && Pim) [G[0] - tt / 2, G[1] + tt / 2].forEach(function (x) { var b = { x: x, y: I[1] - tt / 2 }, zz = z(b.x, b.y) + .01;
      k.push({ y: zz, draw: function () { paint(e, { A: Pa, im: Pim }, b, s, g, null, 1, 1); } }); });
    var lowS = lowFx();
    (Bd.sprites || []).forEach(function (b, i) {
      if (lowS && b.lowSkip) return; var A = art(b.art) || bart(b.art), im = A && IMG[A.img]; if (!im) return;
      var al = 1 - sstep(F[0] + 1, F[1], dIn(I, b.x, b.y)); if (al < .04) return; var P0 = g(b.x, b.y); if (P0.x < -s * 4 || P0.x > vw + s * 4 || P0.y < -s || P0.y > vh + s * 6) return;
      var zz = z(b.x, b.y); k.push({ y: zz, draw: function () { paint(e, { A: A, im: im }, b, s, g, hits(zz), (ISO.fade || .35) + .12, al); } });
    });
    stats.bound = n; stats.ms += performance.now() - t0;
  }
  function isoHitsL(H, x0, y0, x1, y1) { return H.x1 > x0 && H.x0 < x1 && H.y1 > y0 && H.y0 < y1; }
  // the map's own border wall blocks are replaced by the low wall: drop them from the iso wall list (and from ab-walls, which reads the same list)
  function dropRim(d, ISO) {
    if (!bdef(d) || !ISO || !ISO.walls || ISO.walls._tb === d) return; var Wl = ISO.walls, o = [];
    for (var q = 0; q < Wl.length; q += 2) { var i = Wl[q], j = Wl[q + 1]; if (i <= 0 || j <= 0 || i >= d.w - 1 || j >= d.h - 1) continue; o.push(i, j); }
    o._tb = d; ISO.walls = o; stats.rimDropped = (Wl.length - o.length) / 2;
  }
  var GHOOK = false;
  function hookGfx() {
    if (GHOOK) return; var Z = root.ABZoneGfx; if (!Z || !Z.list || !Z.ground) { setTimeout(hookGfx, 50); return; } GHOOK = true;
    var og = Z.ground, ol = Z.list;
    Z.ground = function (e, d, s, g, t, a, n, ISO) { try { dropRim(d, ISO); } catch (er) {} return og.apply(Z, arguments); };
    Z.list = function (k, e, d, s, g, t, a, n, ISO) { var r = ol.apply(Z, arguments); try { boundList(k, e, d, s, g, ISO); } catch (er) { stats.err = String(er).slice(0, 160); } return r; };
  }
  root.ABTownGfx = {
    house: house, npc: npc, prop: prop, addDress: addDress,
    ready: function () { return off() || (CFG && left <= 0); },
    on: function () { return !off(); },
    bound: function () { return { on: !off() && BQ !== "0" && !!(CFG && CFG.bound), segs: stats.bound || 0, rimDropped: stats.rimDropped || 0, bakeMs: stats.bakeMs || 0, err: stats.err || null }; },
    stats: function () { return { on: !off(), low: !!(CFG && lowFx()), loaded: Object.keys(IMG).filter(function (k) { return IMG[k]; }).length, total: total, left: left, missing: miss.slice(), houses: stats.houses, npcs: stats.npcs, ghosts: stats.ghosts, props: stats.props, ms: +stats.ms.toFixed(2) }; },
    resetStats: function () { stats.houses = 0; stats.npcs = 0; stats.ghosts = 0; stats.props = 0; stats.ms = 0; },
    cfg: function () { return CFG; }
  };
})(window);
