/* v93o (Scott: rifts had too much dead space): open up rift floors. Data: data/riftfloor.json (loaded by js/ab-data.js).
   index.html Hs (the rift builder) calls ABRiftFloor.open(world, tileKinds, seed) right after the floor is built and before the
   boss is placed. Only trees and rocks inside the outer wall are cleared (never walls, lava, the exit). Own dice, so monster
   rolls and the boss spot are unchanged. Returns {before, after, cleared, chokes} and keeps it on world.floorOpen. */
(function (root) {
  "use strict";
  function C() { var d = root.ASHBOUND_DATA || {}; return d.riftfloor || null; }
  function rng(seed) { var t = seed >>> 0; return function () { t = (t + 0x6D2B79F5) >>> 0; var x = t; x = Math.imul(x ^ x >>> 15, x | 1); x ^= x + Math.imul(x ^ x >>> 7, x | 61); return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }
  function shuffle(a, r) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function stats(w, V) {
    var W = w.w, H = w.h, T = w.tiles, n = 0, b = 0;
    for (var y = 1; y < H - 1; y++) for (var x = 1; x < W - 1; x++) { n++; var t = T[y * W + x]; if (t === V.WALL || t === V.TREE || t === V.ROCK || t === V.LAVA || t === V.BUILDING) b++; }
    return { n: n, b: b };
  }
  function open(w, V, seed) {
    var c = C();
    if (!c || c.enabled === false || !w || !w.tiles || !V) return null;
    var W = w.w, H = w.h, T = w.tiles, r = rng(((seed >>> 0) ^ (c.seedSalt >>> 0)) >>> 0);
    var soft = function (t) { return t === V.TREE || t === V.ROCK; };
    var blk = function (t) { return t === V.WALL || t === V.TREE || t === V.ROCK || t === V.LAVA || t === V.BUILDING; };
    var inside = function (x, y) { return x >= 1 && y >= 1 && x < W - 1 && y < H - 1; };
    var at = function (x, y) { return (x < 0 || y < 0 || x >= W || y >= H) ? V.WALL : T[y * W + x]; };
    var s0 = stats(w, V), b = s0.b, n = s0.n, cleared = 0, chokes = 0;
    var target = Math.round((c.target == null ? 0.2 : c.target) * n);
    function clear(x, y) { if (!inside(x, y) || !soft(T[y * W + x])) return false; T[y * W + x] = V.FLOOR; b--; cleared++; return true; }
    /* (1) 1-tile gaps: a walkable tile with blockers on both sides loses one soft blocker */
    if (c.chokeFix !== false) {
      for (var pass = 0; pass < (c.chokePasses || 3); pass++) {
        var hit = 0, cells = [];
        for (var y = 1; y < H - 1; y++) for (var x = 1; x < W - 1; x++) if (!blk(T[y * W + x])) cells.push(y * W + x);
        shuffle(cells, r);
        for (var i = 0; i < cells.length; i++) {
          var cx = cells[i] % W, cy = (cells[i] / W) | 0;
          if (blk(T[cy * W + cx])) continue;
          var pairs = [[[cx - 1, cy], [cx + 1, cy]], [[cx, cy - 1], [cx, cy + 1]]];
          for (var k = 0; k < 2; k++) {
            var A = pairs[k][0], B = pairs[k][1];
            if (!(blk(at(A[0], A[1])) && blk(at(B[0], B[1])))) continue;
            var opts = [A, B].filter(function (q) { return inside(q[0], q[1]) && soft(T[q[1] * W + q[0]]); });
            if (!opts.length) continue;
            var q = opts[Math.floor(r() * opts.length)];
            if (clear(q[0], q[1])) { hit++; chokes++; }
          }
        }
        if (!hit) break;
      }
    }
    var act = Math.round((c.actAbove == null ? 0.22 : c.actAbove) * n);
    if (s0.b > act || b > act) {
      /* (2) thin the tree / rock rim along the road, keep rimKeep of it */
      var road = w.road, rim = [];
      if (road) for (var y2 = 1; y2 < H - 1; y2++) for (var x2 = 1; x2 < W - 1; x2++) {
        if (!soft(T[y2 * W + x2]) || road[y2 * W + x2] === V.FLOOR) continue;
        var near = false;
        for (var dy = -1; dy <= 1 && !near; dy++) for (var dx = -1; dx <= 1; dx++) { var xx = x2 + dx, yy = y2 + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && road[yy * W + xx] === V.FLOOR) { near = true; break; } }
        if (near) rim.push(y2 * W + x2);
      }
      shuffle(rim, r);
      var keep = c.rimKeep == null ? 0.3 : c.rimKeep;
      for (var j = 0; j < rim.length && b > target; j++) { if (r() < keep) continue; clear(rim[j] % W, (rim[j] / W) | 0); }
      /* (3) erode clump edges, most exposed first */
      for (var round = 0; round < 12 && b > target; round++) {
        var cand = [];
        for (var y3 = 1; y3 < H - 1; y3++) for (var x3 = 1; x3 < W - 1; x3++) {
          if (!soft(T[y3 * W + x3])) continue;
          var open8 = 0;
          for (var ey = -1; ey <= 1; ey++) for (var ex = -1; ex <= 1; ex++) if ((ex || ey) && !blk(at(x3 + ex, y3 + ey))) open8++;
          if (open8 >= 3) cand.push({ k: y3 * W + x3, o: open8 + r() });
        }
        if (!cand.length) break;
        cand.sort(function (a, z) { return z.o - a.o; });
        var lim = Math.max(1, Math.ceil(cand.length * 0.5));
        for (var m = 0; m < lim && b > target; m++) clear(cand[m].k % W, (cand[m].k / W) | 0);
      }
    }
    var out = { before: s0.b / n, after: b / n, cleared: cleared, chokes: chokes };
    w.floorOpen = out;
    return out;
  }
  root.ABRiftFloor = { open: open, stats: stats };
})(typeof window !== "undefined" ? window : self);
