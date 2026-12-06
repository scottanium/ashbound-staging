/* Ashbound v90a: monster death look (Scott t1275u: graphics, textures, better animations). Numbers in data/deathfx.json.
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
      var py = -sink - h2 * E.height * n * sz * 0.6 - rise;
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
})(typeof window !== "undefined" ? window : self);
