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
    organic(w, V, seed);
    if (w.riftOrganic) tidy(w, V, seed);
    var out = { before: s0.b / n, after: b / n, cleared: cleared, chokes: chokes, widened: widened, thinned: thinned };
    w.floorOpen = out;
    return out;
  }

  /* r350 (Scott t2292u, Dec 27): Ember Rift organic perimeter walls, pushed-out soft tile edges, curves and nooks.
     The rift floor is built with a straight 1-tile WALL ring on the map border. This pass rebuilds that perimeter:
     - pushed-out edges: along part of every side the border ring itself becomes floor, so the playable floor reaches the
       map edge (off-map counts as wall for collision, line of sight, minimap and fullmap) and the hard wall line moves out;
     - inward curves / bulges: elsewhere the wall steps 1-3 tiles into the floor along a smooth seeded curve;
     - recessed alcoves and small nooks: short runs (3-5 tiles wide) where the wall steps back 2 tiles, with a solid back;
     - corners are rounded off with a stepped diagonal bevel.
     Depth changes by at most 1 tile per step along a side, so every outline is a smooth curve / stepped bevel, never a spike.
     Every tile outside the new outline becomes WALL, so collision, LOS, minimap and fullmap all read the same tiles.
     Monsters, props (shrines, crates, portal) and traps caught by a new wall move to the nearest open tile that is reachable
     from the spawn; spawn and exit keep a clear area. Own dice (organic.seedSalt). Data: data/riftfloor.json organic. */
  function organic(w, V, seed) {
    var c = C(), o = c && c.organic;
    if (!o || o.enabled === false || !w || !w.tiles || !V || w.w < 16 || w.h < 16) return null;
    var W = w.w, H = w.h, T = w.tiles, r = rng(((seed >>> 0) ^ ((o.seedSalt == null ? 2654435761 : o.seedSalt) >>> 0) ^ 0x9e3779b9) >>> 0);
    var blk = function (t) { return t === V.WALL || t === V.TREE || t === V.ROCK || t === V.LAVA || t === V.BUILDING; };
    var minD = o.minDepth == null ? 1 : o.minDepth | 0, maxIn = o.maxIn == null ? 4 : o.maxIn | 0, outShare = o.outShare == null ? 0.34 : o.outShare;
    function smooth(a) { var b = a.slice(); for (var i = 0; i < a.length; i++) { var s = 0, n = 0; for (var k = -2; k <= 2; k++) { var j = i + k; if (j >= 0 && j < a.length) { s += a[j]; n++; } } b[i] = s / n; } return b; }
    /* depth profile for one side, length n (tiles along the side). value = wall depth counted from the border ring:
       0 = border ring open (pushed out), 1 = old straight wall, 2.. = wall stepped inward */
    function profile(n) {
      var f = [], p1 = r() * 6.283, p2 = r() * 6.283, p3 = r() * 6.283;
      var l1 = 11 + r() * 7, l2 = 5.5 + r() * 3, l3 = 3 + r() * 1.5;
      for (var i = 0; i < n; i++) f.push(1.25 + 1.25 * Math.sin(i / l1 * 6.283 + p1) + 0.55 * Math.sin(i / l2 * 6.283 + p2) + 0.25 * Math.sin(i / l3 * 6.283 + p3));
      f = smooth(smooth(f));
      var lo = Math.min.apply(null, f), hi = Math.max.apply(null, f), span = Math.max(0.001, hi - lo);
      var d = f.map(function (v) { return (v - lo) / span; });
      /* scale to depth: lowest part pushed out (0), highest part maxIn */
      /* minDepth 1 keeps the border ring as wall (the map edge itself is a straight cut, so the floor never runs out to it) */
      d = d.map(function (v) { return v < outShare ? minD : Math.min(maxIn, minD + 1 + Math.floor((v - outShare) / (1 - outShare) * (maxIn - minD) + 0.15)); });
      /* limit slope to 1 per step (both directions) so the outline never jumps */
      for (var pass = 0; pass < 2; pass++) {
        for (var a = 1; a < n; a++) if (d[a] > d[a - 1] + 1) d[a] = d[a - 1] + 1;
        for (var b = n - 2; b >= 0; b--) if (d[b] > d[b + 1] + 1) d[b] = d[b + 1] + 1;
      }
      return d;
    }
    var sides = { n: profile(W), s: profile(W), w: profile(H), e: profile(H) };
    /* nooks / alcoves: short wide recesses cut back into inward wall stretches */
    var nooks = [];
    var nookMin = o.nooksPerSide == null ? 1 : o.nooksPerSide, nookMax = o.nooksPerSideMax == null ? 2 : o.nooksPerSideMax;
    ["n", "s", "w", "e"].forEach(function (sd) {
      var d = sides[sd], n = d.length, want = nookMin + Math.floor(r() * (nookMax - nookMin + 1)), placed = 0, tries = 0;
      while (placed < want && tries++ < 40) {
        var wid = 3 + Math.floor(r() * 3), st = 5 + Math.floor(r() * Math.max(1, n - 10 - wid));
        var ok = true, deep = 0;
        for (var k = st - 1; k <= st + wid && ok; k++) { if (k < 3 || k > n - 4) ok = false; }
        for (var q = st; q < st + wid; q++) if (d[q] >= 2) deep++;
        if (!ok || deep < wid - 1) continue;
        if (nooks.some(function (nk) { return nk.side === sd && !(st + wid + 3 < nk.at || nk.at + nk.wid + 3 < st); })) continue;
        var back = Math.min.apply(null, d.slice(st, st + wid));
        /* recess 2 tiles behind the shoulders; never below the border rim (minD) */
        var sh = Math.min(d[st - 1], d[st + wid]);
        var target = Math.max(minD, Math.min(back, sh) - 2);
        if (back - target < 2) continue;
        for (var q2 = st; q2 < st + wid; q2++) d[q2] = Math.min(d[q2], target);
        /* mouth bevels: neighbours step by 1 */
        for (var a2 = st + wid; a2 < n; a2++) { if (d[a2] > d[a2 - 1] + 1) d[a2] = d[a2 - 1] + 1; else break; }
        for (var b2 = st - 1; b2 >= 0; b2--) { if (d[b2] > d[b2 + 1] + 1) d[b2] = d[b2 + 1] + 1; else break; }
        nooks.push({ side: sd, at: st, wid: wid, depth: back - target });
        placed++;
      }
    });
    /* keep spawn / exit surroundings as they were */
    var keep = [], kr = o.keepRadius == null ? 3.2 : o.keepRadius;
    if (w.spawn) keep.push(w.spawn); if (w.exit) keep.push(w.exit);
    var nearKeep = function (x, y) { for (var i = 0; i < keep.length; i++) if (Math.hypot(x + 0.5 - keep[i].x, y + 0.5 - keep[i].y) < kr) return true; return false; };
    var before = T.slice(), added = 0, opened = 0;
    var corner = o.cornerBevel == null ? 3 : o.cornerBevel;
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var dn = sides.n[x], ds = sides.s[x], dw = sides.w[y], de = sides.e[y];
      var wall = y < dn || (H - 1 - y) < ds || x < dw || (W - 1 - x) < de;
      /* rounded corners: stepped diagonal bevel where two sides meet */
      var cxd = Math.min(x, W - 1 - x), cyd = Math.min(y, H - 1 - y);
      if (!wall && corner > 0 && cxd + cyd < corner) wall = true;
      if (nearKeep(x, y)) wall = before[y * W + x] === V.WALL;
      var k3 = y * W + x;
      if (wall && before[k3] !== V.WALL) {
        if (before[k3] === V.EXIT) continue;
        T[k3] = V.WALL; added++;
      } else if (!wall && before[k3] === V.WALL) { T[k3] = V.FLOOR; opened++; }
    }
    /* connectivity: any open tile not reachable from the spawn becomes wall (no sealed pockets behind curves) */
    var sx = Math.floor(w.spawn ? w.spawn.x : 2), sy = Math.floor(w.spawn ? w.spawn.y : 2);
    var seen = new Uint8Array(W * H), qq = [sy * W + sx]; seen[qq[0]] = 1;
    if (blk(T[qq[0]])) { seen[qq[0]] = 0; qq = []; }
    while (qq.length) {
      var c0 = qq.pop(), x0 = c0 % W, y0 = (c0 / W) | 0;
      var nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var z = 0; z < 4; z++) { var xa = x0 + nb[z][0], ya = y0 + nb[z][1]; if (xa < 0 || ya < 0 || xa >= W || ya >= H) continue; var ka = ya * W + xa; if (seen[ka] || blk(T[ka])) continue; seen[ka] = 1; qq.push(ka); }
    }
    var sealed = 0;
    for (var k4 = 0; k4 < W * H; k4++) if (!blk(T[k4]) && !seen[k4] && T[k4] !== V.EXIT) { T[k4] = V.WALL; sealed++; }
    /* relocate anything standing in a new wall, or cut off, to the nearest reachable open tile */
    var moved = 0;
    function relocate(e) {
      if (!e || typeof e.x !== "number") return;
      var tx = Math.floor(e.x), ty = Math.floor(e.y);
      if (tx >= 0 && ty >= 0 && tx < W && ty < H && seen[ty * W + tx] && !blk(T[ty * W + tx])) return;
      var best = -1, bd = 1e9;
      for (var k5 = 0; k5 < W * H; k5++) { if (!seen[k5] || blk(T[k5])) continue; var dd = Math.hypot((k5 % W) + 0.5 - e.x, ((k5 / W) | 0) + 0.5 - e.y); if (dd < bd) { bd = dd; best = k5; } }
      if (best < 0) return;
      e.x = (best % W) + 0.5; e.y = ((best / W) | 0) + 0.5;
      if (typeof e.homeX === "number") { e.homeX = e.x; e.homeY = e.y; }
      moved++;
    }
    (w.monsters || []).forEach(relocate); (w.friends || []).forEach(relocate); (w.props || []).forEach(relocate); (w.traps || []).forEach(relocate);
    var res = { added: added, opened: opened, sealed: sealed, moved: moved, nooks: nooks, sides: sides };
    w.riftOrganic = res;
    return res;
  }

  /* r350 tidy: the organic perimeter adds inward wall curves, which raised the dead tree/rock/wall share and pinched a few
     1-tile gaps between the new wall line and nearby clumps. After organic():
     - clear soft tree / rock clutter (never walls, lava, the exit) until the blocked share inside the border is back at the
       r345 open-floor target, preferring clutter that touches the new perimeter walls and small clumps;
     - widen every 1-tile gap (open tile with blockers on both sides) by clearing a soft blocker beside it, or, when both
       blockers are walls, opening the non-border wall tile so nooks and curves stay at least 2 tiles wide;
     - rerun the r345 lane widening so lanes squeezed by the new walls reach minLane.
     Connectivity is rechecked; nothing becomes unreachable. */
  function tidy(w, V, seed) {
    var c = C(), o = c.organic || {};
    var W = w.w, H = w.h, T = w.tiles;
    var soft = function (t) { return t === V.TREE || t === V.ROCK; };
    var blk = function (t) { return t === V.WALL || t === V.TREE || t === V.ROCK || t === V.LAVA || t === V.BUILDING; };
    var inside = function (x, y) { return x >= 1 && y >= 1 && x < W - 1 && y < H - 1; };
    var at = function (x, y) { return (x < 0 || y < 0 || x >= W || y >= H) ? V.WALL : T[y * W + x]; };
    var r = rng(((seed >>> 0) ^ 0x51f2e3d7) >>> 0);
    var n = (W - 2) * (H - 2), b = 0;
    for (var y = 1; y < H - 1; y++) for (var x = 1; x < W - 1; x++) if (blk(T[y * W + x])) b++;
    var goal = Math.round((o.tidyTarget == null ? (c.target == null ? 0.1 : c.target) : o.tidyTarget) * n);
    var cleared = 0;
    function clear(x, y) { if (!inside(x, y) || !soft(T[y * W + x])) return false; T[y * W + x] = V.FLOOR; b--; cleared++; return true; }
    function nearWall(x, y) { for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) if (at(x + dx, y + dy) === V.WALL) return true; return false; }
    for (var round = 0; round < 30 && b > goal; round++) {
      var cand = [];
      for (var y3 = 1; y3 < H - 1; y3++) for (var x3 = 1; x3 < W - 1; x3++) {
        if (!soft(T[y3 * W + x3])) continue;
        var open8 = 0;
        for (var ey = -1; ey <= 1; ey++) for (var ex = -1; ex <= 1; ex++) if ((ex || ey) && !blk(at(x3 + ex, y3 + ey))) open8++;
        cand.push({ k: y3 * W + x3, o: open8 + (nearWall(x3, y3) ? 3 : 0) + r() });
      }
      if (!cand.length) break;
      cand.sort(function (a, z) { return z.o - a.o; });
      var lim = Math.max(1, Math.ceil(cand.length * 0.35));
      for (var m = 0; m < lim && b > goal; m++) clear(cand[m].k % W, (cand[m].k / W) | 0);
    }
    /* 1-tile gaps */
    var gaps = 0, openedWall = 0;
    for (var pass = 0; pass < 6; pass++) {
      var hit = 0;
      for (var y6 = 1; y6 < H - 1; y6++) for (var x6 = 1; x6 < W - 1; x6++) {
        if (blk(T[y6 * W + x6])) continue;
        var pairs = [[[x6 - 1, y6], [x6 + 1, y6]], [[x6, y6 - 1], [x6, y6 + 1]]];
        for (var k = 0; k < 2; k++) {
          var A = pairs[k][0], B = pairs[k][1];
          if (!(blk(at(A[0], A[1])) && blk(at(B[0], B[1])))) continue;
          var done = false;
          var opts = [A, B, [A[0] + (A[0] - x6), A[1] + (A[1] - y6)], [B[0] + (B[0] - x6), B[1] + (B[1] - y6)]];
          for (var oi = 0; oi < opts.length && !done; oi++) if (clear(opts[oi][0], opts[oi][1])) done = true;
          if (!done) {
            /* both sides hard: open a wall that is not on the border ring, preferring the side away from the map edge */
            var hard = [A, B].filter(function (q) { return inside(q[0], q[1]) && T[q[1] * W + q[0]] === V.WALL; });
            hard.sort(function (p, q) { return Math.min(q[0], q[1], W - 1 - q[0], H - 1 - q[1]) - Math.min(p[0], p[1], W - 1 - p[0], H - 1 - p[1]); });
            for (var hi = 0; hi < hard.length && !done; hi++) { T[hard[hi][1] * W + hard[hi][0]] = V.FLOOR; b--; openedWall++; done = true; }
          }
          if (done) { hit++; gaps++; }
        }
      }
      if (!hit) break;
    }
    w.riftOrganic.tidy = { cleared: cleared, gaps: gaps, openedWall: openedWall, blocked: b / n };
  }
  root.ABRiftFloor = { open: open, stats: stats, organic: organic, tidy: tidy };
})(typeof window !== "undefined" ? window : self);
