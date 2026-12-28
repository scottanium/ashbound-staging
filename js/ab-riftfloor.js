/* v93o (Scott: rifts had too much dead space): open up rift floors. Data: data/riftfloor.json (loaded by js/ab-data.js).
   index.html Hs (the rift builder) calls ABRiftFloor.open(world, tileKinds, seed) right after the floor is built and before the
   boss is placed. r345: plus (4) lane widening to minLane and (5) thinning of 1-2 tile clutter. Only trees and rocks inside the outer wall are cleared (never walls, lava, the exit). Own dice, so monster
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
    /* r345 (4) widen lanes: a walkable tile whose open run across one axis is 2 tiles or less (a 2-wide lane, or a lane
       squeezed between a clump and the outer wall) gets the soft blocker just past one end of that run cleared, until the
       lane is minLane tiles wide. Only trees / rocks go; walls, lava and the exit stay. Runs after the target pass. */
    var widened = 0, minLane = c.minLane == null ? 3 : c.minLane | 0;
    if (minLane >= 3) {
      for (var lp = 0; lp < (c.lanePasses || 4); lp++) {
        var lhit = 0, open2 = [];
        for (var y4 = 1; y4 < H - 1; y4++) for (var x4 = 1; x4 < W - 1; x4++) if (!blk(T[y4 * W + x4])) open2.push(y4 * W + x4);
        shuffle(open2, r);
        for (var li = 0; li < open2.length; li++) {
          var lx = open2[li] % W, ly = (open2[li] / W) | 0;
          if (blk(T[ly * W + lx])) continue;
          var axes = [[1, 0], [0, 1]];
          for (var ax = 0; ax < 2; ax++) {
            var dx = axes[ax][0], dy = axes[ax][1];
            var a1 = 0; while (!blk(at(lx - dx * (a1 + 1), ly - dy * (a1 + 1))) && a1 < minLane + 1) a1++;
            var a2 = 0; while (!blk(at(lx + dx * (a2 + 1), ly + dy * (a2 + 1))) && a2 < minLane + 1) a2++;
            var run = a1 + a2 + 1;
            if (run >= minLane || run < 2) continue;
            /* skip open rooms: the lane must run along the other axis */
            var o1 = 0; while (!blk(at(lx - dy * (o1 + 1), ly - dx * (o1 + 1))) && o1 < 3) o1++;
            var o2 = 0; while (!blk(at(lx + dy * (o2 + 1), ly + dx * (o2 + 1))) && o2 < 3) o2++;
            if (o1 + o2 + 1 < 3) continue;
            var ends = [[lx - dx * (a1 + 1), ly - dy * (a1 + 1)], [lx + dx * (a2 + 1), ly + dy * (a2 + 1)]];
            if (r() < 0.5) ends.reverse();
            for (var ei = 0; ei < 2; ei++) {
              var ex = ends[ei][0], ey = ends[ei][1];
              if (inside(ex, ey) && soft(T[ey * W + ex]) && clear(ex, ey)) { lhit++; widened++; break; }
            }
          }
        }
        if (!lhit) break;
      }
    }
    /* r345 (5) thin leftover clumps: isolated single trees / rocks and 2-tile pairs in open floor are clutter that snags
       movement; clumps of 3+ painted obstacles stay for looks. */
    var thinned = 0;
    if (c.thinSmall) {
      var seenS = new Uint8Array(W * H), maxSmall = c.thinSmallMax == null ? 2 : c.thinSmallMax | 0;
      for (var y5 = 1; y5 < H - 1; y5++) for (var x5 = 1; x5 < W - 1; x5++) {
        var k5 = y5 * W + x5;
        if (seenS[k5] || !soft(T[k5])) continue;
        var comp = [k5], st5 = [k5]; seenS[k5] = 1;
        while (st5.length) {
          var q5 = st5.pop(), qx = q5 % W, qy = (q5 / W) | 0;
          for (var ny = -1; ny <= 1; ny++) for (var nx = -1; nx <= 1; nx++) {
            if (!nx && !ny) continue;
            var ax5 = qx + nx, ay5 = qy + ny;
            if (!inside(ax5, ay5)) continue;
            var kk = ay5 * W + ax5;
            if (!seenS[kk] && soft(T[kk])) { seenS[kk] = 1; comp.push(kk); st5.push(kk); }
          }
        }
        if (comp.length <= maxSmall) for (var ci = 0; ci < comp.length; ci++) if (clear(comp[ci] % W, (comp[ci] / W) | 0)) thinned++;
      }
    }
    var out = { before: s0.b / n, after: b / n, cleared: cleared, chokes: chokes, widened: widened, thinned: thinned };
    w.floorOpen = out;
    return out;
  }
  root.ABRiftFloor = { open: open, stats: stats };
})(typeof window !== "undefined" ? window : self);
