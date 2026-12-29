/* Ashbound v90a: monster death look. v93e: hero death burn-out (death card portrait) + rift entry ember wipe, see bottom. (Scott t1275u: graphics, textures, better animations). Numbers in data/deathfx.json.
   Draw-only. The body chars to black, flares with a quick ember rim on the killing blow, sheds rising embers and ash,
   and leaves a scorch mark while the game's own fade runs. Death timing, drops and removal are untouched.
   index.html hooks (guarded by window.ABDeathFx):
     Dn() after the sprite is drawn -> ABDeathFx.over(ctx, img, x, y, w, h, ent)   char + rim over a dead monster's sprite
     mo() dead branch              -> ABDeathFx.debris(ctx, ent, tilePx, alpha)     scorch + embers (replaces the 6 grey squares)
   No per-frame allocation: sparks are computed from a per-body seed each frame. LOW_FX / Settings > graphics Low: fewer sparks, no rim. */
(function (root) {
  "use strict";
  var DEF = {
    enabled: true, char: { color: "#160a07", alpha: 0.72, from: 0.06, full: 0.45 }, rim: { color: "#ff7a30", alpha: 0.7, dur: 0.28 },
    embers: { n: 16, lowN: 6, size: [1.4, 3.2], rise: [0.7, 1.6], spread: 0.55, height: 0.85, sway: 0.12, colors: ["#ff8a3c", "#ffb860", "#ff5a24", "#8a7a74", "#6a5c58"], glow: 0.55 },
    scorch: { color: "#0a0504", alpha: 0.34, w: 0.62, h: 0.26 }, boss: { embersMul: 2.2, sizeMul: 1.5 }
  };
  var stats = { over: 0, debris: 0, sparks: 0 };
  function cfg() {
    var s = root.ASHBOUND_DATA && root.ASHBOUND_DATA.deathfx; if (!s) return DEF;
    var o = {}, k; for (k in DEF) o[k] = DEF[k]; for (k in s) if (s[k] != null) o[k] = (typeof s[k] === "object" && !Array.isArray(s[k]) && DEF[k]) ? Object.assign({}, DEF[k], s[k]) : s[k];
    return o;
  }
  function lowFx() {
    var C = root.ASHBOUND_CONFIG || {}; if (C.LOW_FX) return true;
    var s = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.settings;
    return !!(s && (s.gfx === "low" || s.particles === "low" || s.particles === "off"));
  }
  function isPlayer(ent) { var g = root.ASHBOUND && root.ASHBOUND.state; return !!(g && ent === g.player); }
  function ok(ent) { return ent && ent.dead && !isPlayer(ent) && !ent.friendly && !ent.ally && !ent.hireling && cfg().enabled !== false; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function hash(n) { n = Math.imul(n | 0, 2654435761); n ^= n >>> 15; n = Math.imul(n, 2246822519); n ^= n >>> 13; return ((n >>> 0) % 100000) / 100000; }
  /* own silhouette cache: the game's qn() keeps one tint per image, and char + rim are two colours, so sharing it would
     rebuild a canvas twice per body per frame. WeakMap: frames that are dropped free their silhouettes too. */
  var SIL = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function silhouette(img, col) {
    if (!img || !img.width || typeof document === "undefined") return null;
    var m = SIL && SIL.get(img); if (m && m[col]) return m[col];
    var c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    var x = c.getContext("2d"); x.drawImage(img, 0, 0); x.globalCompositeOperation = "source-in"; x.fillStyle = col; x.fillRect(0, 0, c.width, c.height);
    if (SIL) { if (!m) { m = {}; SIL.set(img, m); } m[col] = c; }
    return c;
  }
  /* sprite overlay: char (source-over dark silhouette, ramps in) + ember rim (lighter, quick) */
  function over(ctx, img, x, y, w, h, ent) {
    if (heroOn(ent) && img) { worldHero(ctx, img, x, y, w, h); return true; }
    if (!ok(ent) || !img) return false;
    var C = cfg(), t = ent.deathT || 0, a0 = ctx.globalAlpha, op0 = ctx.globalCompositeOperation;
    var ch = C.char, ca = ch.alpha * clamp((t - ch.from) / Math.max(0.01, ch.full - ch.from), 0, 1);
    if (ca > 0.01) { var s1 = silhouette(img, ch.color); if (s1) { ctx.globalAlpha = a0 * ca; ctx.drawImage(s1, x, y, w, h); } }
    var R = C.rim; if (!lowFx() && t < R.dur) {
      var s2 = silhouette(img, R.color); if (s2) { ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = a0 * R.alpha * (1 - t / R.dur); ctx.drawImage(s2, x, y, w, h); }
    }
    ctx.globalAlpha = a0; ctx.globalCompositeOperation = op0; stats.over++;
    return true;
  }
  /* ground + sparks, in the monster's local frame (origin at its feet, already translated by the caller); n = tile px */
  function debris(ctx, ent, n, alpha) {
    if (!ok(ent)) return false;
    var C = cfg(), t = ent.deathT || 0, al = alpha == null ? 1 : alpha, a0 = ctx.globalAlpha, op0 = ctx.globalCompositeOperation;
    var big = ent.boss || ent.mini, sz = big ? (C.boss.sizeMul || 1) : 1, sink = Math.min(10, t * 16);
    var S = C.scorch; if (S && S.alpha > 0) {
      ctx.globalAlpha = a0 * S.alpha * clamp(t * 5, 0, 1) * Math.min(1, al * 1.4); ctx.fillStyle = S.color;
      ctx.beginPath(); ctx.ellipse(0, -sink, n * S.w * sz * 0.5 * (0.8 + 0.2 * clamp(t * 3, 0, 1)), n * S.h * sz * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    }
    var E = C.embers, N = Math.round((lowFx() ? E.lowN : E.n) * (big ? (C.boss.embersMul || 1) : 1)), seed = Math.round((ent.x || 0) * 977 + (ent.y || 0) * 131);
    ctx.globalCompositeOperation = "lighter";
    for (var i = 0; i < N; i++) {
      var h1 = hash(seed + i * 7), h2 = hash(seed + i * 7 + 1), h3 = hash(seed + i * 7 + 2), h4 = hash(seed + i * 7 + 3);
      var t0 = h4 * 0.25, u = t - t0; if (u <= 0) continue;
      var life = 0.55 + h3 * 0.35, f = u / life; if (f >= 1) continue;
      var rise = (E.rise[0] + (E.rise[1] - E.rise[0]) * h2) * n * u;
      var px = (h1 - 0.5) * E.spread * n * sz + Math.sin(u * 6 + h3 * 9) * E.sway * n;
      var py = -sink - h2 * E.height * n * sz * 0.6 - rise - (root.abEnemyLift ? root.abEnemyLift(ent, n) : 0);
      var r = (E.size[0] + (E.size[1] - E.size[0]) * h3) * (1 - f * 0.6) * (big ? 1.3 : 1);
      var ci = Math.floor(h1 * 997) % E.colors.length, col = E.colors[ci], ash = ci >= (E.hot || 3);
      ctx.globalCompositeOperation = ash ? "source-over" : "lighter";
      ctx.globalAlpha = a0 * (1 - f) * (ash ? 0.7 : 1) * Math.max(0.35, al); ctx.fillStyle = col;
      ctx.fillRect(px - r / 2, py - r / 2, r, r);
      if (!ash && E.glow > 0 && r > 2) { ctx.globalAlpha *= E.glow * 0.5; ctx.fillRect(px - r, py - r, r * 2, r * 2); }
      stats.sparks++;
    }
    ctx.globalAlpha = a0; ctx.globalCompositeOperation = op0; stats.debris++;
    return true;
  }
  root.ABDeathFx = { over: over, debris: debris, cfg: cfg, stats: function () { return stats; } };

  /* ===================== v93e: hero death burn-out + rift entry ember wipe (data/deathfx.json hero, riftEntry) ===================== */
  var now = function () { return (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000; };
  var st = function () { return root.ASHBOUND && root.ASHBOUND.state; };
  function sect(name, DEF2) {
    var s = root.ASHBOUND_DATA && root.ASHBOUND_DATA.deathfx, v = s && s[name]; if (!v) return DEF2;
    var o = {}, k; for (k in DEF2) o[k] = DEF2[k];
    for (k in v) if (v[k] != null) o[k] = (typeof v[k] === "object" && !Array.isArray(v[k]) && DEF2[k] && typeof DEF2[k] === "object") ? Object.assign({}, DEF2[k], v[k]) : v[k];
    return o;
  }
  var HDEF = { enabled: true, portrait: true, world: false, dur: 1.3, hold: true,
    char: { color: "#160a07", alpha: 0.8, from: 0.08, full: 0.75 }, rim: { color: "#ff7a30", alpha: 0.75, dur: 0.35 },
    embers: { n: 22, lowN: 8, size: [1.2, 2.6], rise: [14, 34], spread: 0.7, colors: ["#ff8a3c", "#ffb860", "#ff5a24", "#8a7a74", "#6a5c58"], hot: 3, glow: 0.5 },
    scorch: { color: "#0a0504", alpha: 0.45, w: 0.62, h: 0.12 } };
  var RDEF = { enabled: true, dur: 1.15, inFrac: 0.32, band: 0.2, edge: { color: "#1a0703", alpha: 0.55 }, glow: { color: "#ff6a24", alpha: 0.42 },
    embers: { n: 90, lowN: 32, size: [1.5, 3.6], colors: ["#ff8a3c", "#ffb860", "#ff5a24", "#ffd08a", "#8a7a74"], hot: 4, glow: 0.55, drift: 0.06 } };
  var hstats = { deaths: 0, portraitFrames: 0, worldFrames: 0, riftStarts: 0, riftFrames: 0, riftDone: 0, errors: 0, lastErr: null };

  /* ---- hero death clock: starts when the game switches to mode "dead"; ends when the hero is back in play ---- */
  var HD = { on: false, t0: 0, src: null, srcKey: null };
  function heroDead() { var g = st(); return !!(g && g.mode === "dead"); }
  function heroT() {
    var dead = heroDead();
    if (dead && !HD.on) { HD.on = true; HD.t0 = now(); HD.src = null; HD.srcKey = null; hstats.deaths++; }
    else if (!dead && HD.on) { HD.on = false; HD.src = null; }
    return HD.on ? now() - HD.t0 : -1;
  }
  function heroCfg() { return sect("hero", HDEF); }

  /* portrait: the 'You died' card shows the hero (index.html Bn draws it once per class). Copy that picture once, then
     repaint the card canvas each frame with the burn-out on top; restore the plain picture when the card closes. */
  function portraitTick() {
    var H = heroCfg(); if (H.enabled === false || H.portrait === false || typeof document === "undefined") return;
    var t = heroT(), cv = document.getElementById("death-portrait");
    if (t < 0) {
      if (HD.restore && cv && HD.restoreFor === cv) { try { var g0 = cv.getContext("2d"); g0.setTransform(1, 0, 0, 1, 0, 0); g0.globalCompositeOperation = "source-over"; g0.globalAlpha = 1; g0.clearRect(0, 0, cv.width, cv.height); g0.drawImage(HD.restore, 0, 0); } catch (e) {} }
      HD.restore = null; HD.restoreFor = null; return;
    }
    if (!cv || !cv.width) return;
    var g = st(); if (!g || !g.ui || g.ui.panel !== "dead") return;
    if (!HD.src) {
      var c = document.createElement("canvas"); c.width = cv.width; c.height = cv.height; var x = c.getContext("2d");
      x.drawImage(cv, 0, 0); HD.src = c; HD.restore = c; HD.restoreFor = cv;
    }
    var ctx = cv.getContext("2d"), W = cv.width, Hh = cv.height, a0 = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, W, Hh);
    /* figure box: alpha bounds of the source picture */
    var B = HD.box; if (!B || HD.boxFor !== HD.src) { B = alphaBox(HD.src); HD.box = B; HD.boxFor = HD.src; }
    var S = H.scorch; if (S && S.alpha > 0) {
      ctx.globalAlpha = S.alpha * clamp(t * 3, 0, 1); ctx.fillStyle = S.color; ctx.beginPath();
      ctx.ellipse((B.x0 + B.x1) / 2, Math.min(Hh - 2, B.y1 - 1), (B.x1 - B.x0) * S.w * 0.5 * (0.8 + 0.2 * clamp(t * 2, 0, 1)) + 4, Math.max(2, Hh * S.h * 0.5), 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.drawImage(HD.src, 0, 0);
    var ch = H.char, ca = ch.alpha * clamp((t - ch.from) / Math.max(0.01, ch.full - ch.from), 0, 1);
    if (ca > 0.01) { var s1 = silhouette(HD.src, ch.color); if (s1) { ctx.globalAlpha = ca; ctx.drawImage(s1, 0, 0); } }
    var R = H.rim;
    if (!lowFx() && t < R.dur) { var s2 = silhouette(HD.src, R.color); if (s2) { ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = R.alpha * (1 - t / R.dur); ctx.drawImage(s2, 0, 0); } }
    /* embers lift off the figure: a steady stream while the body burns (dur), thinning after */
    var E = H.embers, N = Math.round(lowFx() ? E.lowN : E.n), span = Math.max(0.3, H.dur || 1.6);
    var bw = B.x1 - B.x0, bh = B.y1 - B.y0;
    for (var i = 0; i < N; i++) {
      var h1 = hash(i * 7 + 11), h2 = hash(i * 7 + 12), h3 = hash(i * 7 + 13), h4 = hash(i * 7 + 14);
      var t0 = (i / N) * span * 0.95 + h4 * 0.08, u = t - t0; if (u <= 0) continue;
      var life = (E.life ? E.life[0] : 0.7) + ((E.life ? E.life[1] : 1.1) - (E.life ? E.life[0] : 0.7)) * h3, f = u / life; if (f >= 1) continue;
      var px = B.x0 + bw * (0.5 + (h1 - 0.5) * E.spread) + Math.sin(u * 6 + h3 * 9) * 2.5;
      var py = B.y1 - bh * (0.05 + 0.75 * h2) - (E.rise[0] + (E.rise[1] - E.rise[0]) * h2) * u;
      var r = (E.size[0] + (E.size[1] - E.size[0]) * h3) * (1 - f * 0.55);
      var ci = Math.floor(h1 * 997) % E.colors.length, ash = ci >= (E.hot || 3);
      ctx.globalCompositeOperation = ash ? "source-over" : "lighter";
      ctx.globalAlpha = (1 - f) * (ash ? 0.75 : 1); ctx.fillStyle = E.colors[ci];
      ctx.fillRect(px - r / 2, py - r / 2, r, r);
      if (!ash && E.glow > 0) { ctx.globalAlpha *= E.glow * 0.45; ctx.fillRect(px - r * 1.1, py - r * 1.1, r * 2.2, r * 2.2); }
    }
    ctx.globalAlpha = a0; ctx.globalCompositeOperation = "source-over"; hstats.portraitFrames++;
  }
  function alphaBox(c) {
    try {
      var d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
      for (var y = 0; y < c.height; y++) for (var x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 <= x0) return { x0: 0, y0: 0, x1: c.width, y1: c.height };
      return { x0: x0, y0: y0, x1: x1, y1: y1 };
    } catch (e) { return { x0: 0, y0: 0, x1: c.width, y1: c.height }; }
  }

  /* optional world hero burn-out (hero.world): char + rim over the hero sprite, scorch + embers at the feet */
  function heroOn(ent) { var H = heroCfg(); return !!(H.enabled !== false && H.world && ent && isPlayer(ent) && heroDead()); }
  function worldHero(ctx, img, x, y, w, h) {
    var t = heroT(); if (t < 0) return;
    var H = heroCfg(), a0 = ctx.globalAlpha, op0 = ctx.globalCompositeOperation;
    var ch = H.char, ca = ch.alpha * clamp((t - ch.from) / Math.max(0.01, ch.full - ch.from), 0, 1);
    if (ca > 0.01) { var s1 = silhouette(img, ch.color); if (s1) { ctx.globalAlpha = a0 * ca; ctx.drawImage(s1, x, y, w, h); } }
    var R = H.rim; if (!lowFx() && t < R.dur) { var s2 = silhouette(img, R.color); if (s2) { ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = a0 * R.alpha * (1 - t / R.dur); ctx.drawImage(s2, x, y, w, h); } }
    ctx.globalAlpha = a0; ctx.globalCompositeOperation = op0;
  }

  /* ---- rift entry: screen-edge ember wipe, once per arrival in a rift ---- */
  var RF = { world: null, kind: null, start: -1, active: false, seed: 1 };
  function riftCfg() { return sect("riftEntry", RDEF); }
  function riftWatch() {
    var g = st(), w = g && g.world; if (!w) return;
    if (w !== RF.world) {
      var prevKind = RF.kind, first = RF.world === null;
      RF.world = w; RF.kind = w.kind;
      if (w.kind === "rift" && !first && prevKind !== "rift" && g.mode === "play" && riftCfg().enabled !== false) {
        RF.start = -1; RF.active = true; /* clock starts on the first drawn rift frame (arrival can stall while the rift is built) */ RF.seed = Math.floor(Math.random() * 10000) + 1; hstats.riftStarts++;
      } else if (w.kind !== "rift") RF.active = false;
    }
  }
  function riftWipe(e, t, a, n) {
    riftWatch();
    if (!RF.active) return;
    if (RF.start < 0) RF.start = now();
    var C = riftCfg(), tt = now() - RF.start, dur = Math.max(0.2, C.dur || 1.15);
    if (tt >= dur || !heroPlayOk()) { RF.active = false; hstats.riftDone++; return; }
    var f = tt / dur, inF = clamp(C.inFrac || 0.32, 0.05, 0.9);
    /* strength: quick sweep in, slower burn-out */
    var k = f < inF ? f / inF : 1 - (f - inF) / (1 - inF); k = clamp(k, 0, 1); k = k * k * (3 - 2 * k);
    /* reach: how far the ember front sits in from each edge (fraction of the half-size) */
    var reach = (C.band || 0.2) * (0.55 + 0.45 * (f < inF ? k : 1)) * (f < inF ? 1 : 1 - 0.6 * (1 - k));
    e.save(); e.setTransform(n, 0, 0, n, 0, 0);
    var bw = t * reach, bh = a * reach * 1.15;
    function edgeGrad(x0, y0, x1, y1, col, al) { var gr = e.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, rgba(col, al * k)); gr.addColorStop(1, rgba(col, 0)); return gr; }
    e.globalCompositeOperation = "source-over";
    var EG = C.edge || {};
    e.fillStyle = edgeGrad(0, 0, bw, 0, EG.color || "#1a0703", EG.alpha == null ? 0.55 : EG.alpha); e.fillRect(0, 0, bw, a);
    e.fillStyle = edgeGrad(t, 0, t - bw, 0, EG.color || "#1a0703", EG.alpha == null ? 0.55 : EG.alpha); e.fillRect(t - bw, 0, bw, a);
    e.fillStyle = edgeGrad(0, 0, 0, bh, EG.color || "#1a0703", EG.alpha == null ? 0.55 : EG.alpha); e.fillRect(0, 0, t, bh);
    e.fillStyle = edgeGrad(0, a, 0, a - bh, EG.color || "#1a0703", EG.alpha == null ? 0.55 : EG.alpha); e.fillRect(0, a - bh, t, bh);
    var GL = C.glow || {};
    e.globalCompositeOperation = "lighter";
    e.fillStyle = edgeGrad(0, 0, bw * 0.8, 0, GL.color || "#ff6a24", GL.alpha == null ? 0.42 : GL.alpha); e.fillRect(0, 0, bw * 0.8, a);
    e.fillStyle = edgeGrad(t, 0, t - bw * 0.8, 0, GL.color || "#ff6a24", GL.alpha == null ? 0.42 : GL.alpha); e.fillRect(t - bw * 0.8, 0, bw * 0.8, a);
    e.fillStyle = edgeGrad(0, 0, 0, bh * 0.8, GL.color || "#ff6a24", GL.alpha == null ? 0.42 : GL.alpha); e.fillRect(0, 0, t, bh * 0.8);
    e.fillStyle = edgeGrad(0, a, 0, a - bh * 0.8, GL.color || "#ff6a24", GL.alpha == null ? 0.42 : GL.alpha); e.fillRect(0, a - bh * 0.8, t, bh * 0.8);
    /* embers: born near the edges, swept inward with the front, then drift back out and fade */
    var E = C.embers || RDEF.embers, N = Math.round(lowFx() ? E.lowN : E.n), per = t * 2 + a * 2;
    for (var i = 0; i < N; i++) {
      var h1 = hash(RF.seed + i * 5), h2 = hash(RF.seed + i * 5 + 1), h3 = hash(RF.seed + i * 5 + 2), h4 = hash(RF.seed + i * 5 + 3);
      var pos = h1 * per, side, along;
      if (pos < t) { side = 0; along = pos; } else if (pos < t + a) { side = 1; along = pos - t; } else if (pos < t * 2 + a) { side = 2; along = pos - t - a; } else { side = 3; along = pos - t * 2 - a; }
      var depthMax = (side % 2 === 0 ? bh : bw) * (0.5 + h2 * 1.1);
      var d = f < inF ? depthMax * (0.2 + 0.8 * (f / inF)) : depthMax * (1 - 0.7 * ((f - inF) / (1 - inF)));
      d += Math.sin(tt * 9 + h3 * 6.28) * 3;
      var drift = (E.drift || 0) * (side % 2 === 0 ? t : a) * (h4 - 0.5) * f * 4;
      var px, py;
      if (side === 0) { px = along + drift; py = d; } else if (side === 2) { px = along + drift; py = a - d; } else if (side === 1) { px = t - d; py = along + drift; } else { px = d; py = along + drift; }
      var flick = 0.65 + 0.35 * Math.sin(tt * 14 + h2 * 20);
      var r = (E.size[0] + (E.size[1] - E.size[0]) * h3) * (0.7 + 0.3 * k);
      var ci = Math.floor(h4 * 997) % E.colors.length, ash = ci >= (E.hot || 4);
      e.globalCompositeOperation = ash ? "source-over" : "lighter";
      e.globalAlpha = k * flick * (ash ? 0.6 : 0.95); e.fillStyle = E.colors[ci];
      e.fillRect(px - r / 2, py - r / 2, r, r);
      if (!ash && E.glow > 0) { e.globalAlpha *= E.glow * 0.45; e.fillRect(px - r * 1.2, py - r * 1.2, r * 2.4, r * 2.4); }
    }
    e.globalAlpha = 1; e.restore(); hstats.riftFrames++;
  }
  function heroPlayOk() { var g = st(); return !!(g && g.mode === "play"); }
  function rgba(hex, al) {
    var h = String(hex || "#000").replace("#", ""); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var v = parseInt(h, 16) || 0; return "rgba(" + (v >> 16 & 255) + "," + (v >> 8 & 255) + "," + (v & 255) + "," + clamp(al, 0, 1) + ")";
  }

  /* frame driver: portrait burn-out runs on animation frames while the death card is up (the world keeps drawing too) */
  function tick() {
    try { portraitTick(); riftWatch(); } catch (err) { hstats.errors++; hstats.lastErr = String(err && err.message || err); }
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(tick);
  }
  if (typeof document !== "undefined" && typeof requestAnimationFrame === "function") requestAnimationFrame(tick);

  /* screen hook: wrap ABZoneGfx.post (fo0 calls it after the vignette, screen transform) to paint the rift wipe on top */
  function hookPost() {
    var Z = root.ABZoneGfx; if (!Z || typeof Z.post !== "function" || Z.__v93e) return !!Z;
    var orig = Z.post;
    Z.post = function (e, d, s, g, t, a, n, ISO) {
      var r = orig.apply(this, arguments);
      try { riftWipe(e, t, a, n || 1); } catch (err) { hstats.errors++; hstats.lastErr = String(err && err.message || err); }
      return r;
    };
    Z.__v93e = true; return true;
  }
  if (!hookPost() && typeof document !== "undefined") {
    var tries = 0, iv = setInterval(function () { if (hookPost() || ++tries > 200) clearInterval(iv); }, 50);
  }

  root.ABDeathFx.heroOn = heroOn;
  root.ABDeathFx.heroWorld = worldHero;
  root.ABDeathFx.v93e = function () {
    var g = st();
    return { heroDead: heroDead(), heroT: HD.on ? +(now() - HD.t0).toFixed(3) : -1, riftActive: RF.active, riftT: RF.active && RF.start >= 0 ? +(now() - RF.start).toFixed(3) : -1,
      riftHooked: !!(root.ABZoneGfx && root.ABZoneGfx.__v93e), world: g && g.world && g.world.kind, mode: g && g.mode, stats: JSON.parse(JSON.stringify(hstats)) };
  };
})(typeof window !== "undefined" ? window : self);
