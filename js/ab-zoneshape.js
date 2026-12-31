/* v93q (Scott: zones felt like a straight line + a small side area + a big dead wall area; the campaign was over too fast).
   Bigger branching campaign zones. Data: data/zoneshape.json (loaded by js/ab-data.js as ASHBOUND_DATA.zoneshape).
   index.html Ds (wild zones) and bi (dungeons) ask ABZoneShape.on(zone) and, when on, build the floor here instead of the old
   one-road field / room chain:
   - a jittered grid of nodes (wild: round clearings; dungeon: rooms), joined by a random spanning tree (every node reachable)
     plus extra loop edges, carved as meandering corridors (wild) or 3-wide L corridors (dungeon);
   - leaf nodes (dead ends that are not the entry or the far arch) become bigger elite camps; small side pockets bulge off
     the branch corridors;
   - wild: the blocked mass is a 1-tile tree / rock rim along every open edge and deep wall behind it (drawn as the set's
     backdrop by js/ab-walls.js, so no wall of trees to draw); dungeon: wall.
   - the road the zone keeps for spawns, set pieces and the quest path (world.roadSpine / world.road) is the corridor chain
     from the entry to the far arch through the graph.
   finish(world) runs at the very end of Ds / bi: every 1-tile gap (a walkable tile with blockers on both sides, the v93o
   ab-riftfloor chokeFix rule) loses a blocker (never the outer wall, the exit or a building), so lanes are at least 2 wide.
   Monster count follows the open area (ABZoneShape.mobMul, read by js/ab-spawns.js); the zone's XP total does not (ab-spawns
   keepZoneXp), so the level curve stays where data/progress.json puts it. enabled:false = the v93p zones. */
(function (root) {
  "use strict";
  function C() { var d = root.ASHBOUND_DATA || {}; return d.zoneshape || null; }
  function rng(seed) { var t = seed >>> 0; return function () { t = (t + 0x6D2B79F5) >>> 0; var x = t; x = Math.imul(x ^ x >>> 15, x | 1); x ^= x + Math.imul(x ^ x >>> 7, x | 61); return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }
  function ri(r, a, b) { return a + Math.floor(r() * (b - a + 1)); }
  function rf(r, a, b) { return a + r() * (b - a); }
  function kindCfg(z) {
    var c = C(); if (!c || c.enabled === false || !z) return null;
    if (z.kind !== "wild" && z.kind !== "dungeon") return null;
    var k = c[z.kind]; if (!k || k.enabled === false) return null;
    var per = (c.zones || {})[z.id] || {};
    if (per.enabled === false) return null;
    var o = {}, key;
    for (key in k) o[key] = k[key];
    for (key in per) o[key] = per[key];
    return o;
  }
  function on(z) { return !!kindCfg(z); }
  /* new map size: the zone's own width/height x sideMul, rounded, within [minSide, maxSide] */
  function size(z) {
    var k = kindCfg(z); if (!k) return null;
    var f = function (n) { return Math.max(k.minSide || 20, Math.min(k.maxSide || 72, Math.round((n || 34) * (k.sideMul || 1)))); };
    return { w: f(z.width), h: f(z.height) };
  }
  /* ---------- graph ---------- */
  function graph(W, H, k, r, corner) {
    var cell = k.cell || 12, cols = Math.max(3, Math.round((W - 2) / cell)), rows = Math.max(3, Math.round((H - 2) / cell));
    var cw = (W - 2) / cols, ch = (H - 2) / rows, jit = k.jitter == null ? 0.22 : k.jitter, nodes = [];
    for (var gy = 0; gy < rows; gy++) for (var gx = 0; gx < cols; gx++) {
      var cx = 1 + cw * (gx + 0.5) + rf(r, -jit, jit) * cw, cy = 1 + ch * (gy + 0.5) + rf(r, -jit, jit) * ch;
      nodes.push({ i: nodes.length, gx: gx, gy: gy, x: Math.max(4, Math.min(W - 5, Math.round(cx))), y: Math.max(4, Math.min(H - 5, Math.round(cy))), deg: 0 });
    }
    var id = function (gx, gy) { return gy * cols + gx; };
    /* entry / far-arch nodes pinned to the zone's usual corners */
    var sN = nodes[id(corner.s[0] ? cols - 1 : 0, corner.s[1] ? rows - 1 : 0)], eN = nodes[id(corner.e[0] ? cols - 1 : 0, corner.e[1] ? rows - 1 : 0)];
    sN.x = corner.sx; sN.y = corner.sy; eN.x = corner.ex; eN.y = corner.ey; sN.entry = true; eN.exit = true;
    var cand = [];
    for (var y = 0; y < rows; y++) for (var x = 0; x < cols; x++) {
      if (x + 1 < cols) cand.push([id(x, y), id(x + 1, y)]);
      if (y + 1 < rows) cand.push([id(x, y), id(x, y + 1)]);
    }
    for (var i = cand.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), t = cand[i]; cand[i] = cand[j]; cand[j] = t; }
    var par = nodes.map(function (n) { return n.i; });
    var find = function (a) { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    var edges = [], rest = [];
    for (var e = 0; e < cand.length; e++) {
      var a = find(cand[e][0]), b = find(cand[e][1]);
      if (a !== b) { par[a] = b; edges.push({ a: cand[e][0], b: cand[e][1] }); } else rest.push(cand[e]);
    }
    var loops = Math.round((k.loopShare == null ? 0.3 : k.loopShare) * nodes.length);
    for (var l = 0; l < loops && l < rest.length; l++) edges.push({ a: rest[l][0], b: rest[l][1], loop: true });
    edges.forEach(function (ed) { nodes[ed.a].deg++; nodes[ed.b].deg++; });
    /* shortest node route entry -> far arch (BFS over edges) */
    var adj = nodes.map(function () { return []; });
    edges.forEach(function (ed, k2) { adj[ed.a].push([ed.b, k2]); adj[ed.b].push([ed.a, k2]); });
    var prev = nodes.map(function () { return null; }), q = [sN.i], seen = {}; seen[sN.i] = 1;
    for (var h = 0; h < q.length; h++) { var c = q[h]; adj[c].forEach(function (p) { if (!seen[p[0]]) { seen[p[0]] = 1; prev[p[0]] = [c, p[1]]; q.push(p[0]); } }); }
    var route = [], cur = eN.i;
    while (prev[cur]) { route.unshift({ from: prev[cur][0], to: cur, edge: prev[cur][1] }); cur = prev[cur][0]; }
    route.forEach(function (st) { edges[st.edge].main = true; nodes[st.from].main = true; nodes[st.to].main = true; });
    return { nodes: nodes, edges: edges, route: route, cols: cols, rows: rows, sN: sN, eN: eN };
  }
  /* ---------- carving ---------- */
  function carveDisk(G, W, H, x, y, rad, mark) {
    var R = Math.ceil(rad);
    for (var yy = y - R; yy <= y + R; yy++) for (var xx = x - R; xx <= x + R; xx++) {
      if (xx < 2 || yy < 2 || xx > W - 3 || yy > H - 3) continue;
      var dx = xx - x, dy = yy - y; if (dx * dx + dy * dy > rad * rad + 0.35) continue;
      G[yy * W + xx] = 1; if (mark) mark[yy * W + xx] = 1;
    }
  }
  function blob(G, W, H, x, y, R, r, amp) {
    var ph = [rf(r, 0, 6.28), rf(r, 0, 6.28), rf(r, 0, 6.28)], a = [rf(r, 0.4, 1) * amp, rf(r, 0.2, 0.7) * amp, rf(r, 0.1, 0.4) * amp], M = Math.ceil(R + amp + 1);
    for (var yy = y - M; yy <= y + M; yy++) for (var xx = x - M; xx <= x + M; xx++) {
      if (xx < 2 || yy < 2 || xx > W - 3 || yy > H - 3) continue;
      var dx = xx - x, dy = yy - y, d = Math.sqrt(dx * dx + dy * dy), t = Math.atan2(dy, dx);
      var rr = R + a[0] * Math.sin(t * 2 + ph[0]) + a[1] * Math.sin(t * 3 + ph[1]) + a[2] * Math.sin(t * 5 + ph[2]);
      if (d <= Math.max(1.6, rr)) G[yy * W + xx] = 1;
    }
  }
  function rect(G, W, H, x0, y0, w, h) {
    for (var yy = y0; yy < y0 + h; yy++) for (var xx = x0; xx < x0 + w; xx++) if (xx >= 2 && yy >= 2 && xx <= W - 3 && yy <= H - 3) G[yy * W + xx] = 1;
  }
  /* meandering tile walk a -> b through a bent midpoint; returns tile points (every step 4-connected) */
  function walk(ax, ay, bx, by, bend, r, W, H) {
    var mx = (ax + bx) / 2, my = (ay + by) / 2, L = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / L, ny = (bx - ax) / L, off = rf(r, -bend, bend) * L;
    var way = [[ax, ay], [Math.round(Math.max(3, Math.min(W - 4, mx + nx * off))), Math.round(Math.max(3, Math.min(H - 4, my + ny * off)))], [bx, by]], pts = [], x = ax, y = ay;
    pts.push({ x: x, y: y });
    for (var w = 1; w < way.length; w++) {
      var tx = way[w][0], ty = way[w][1], guard = 0;
      while ((x !== tx || y !== ty) && guard++ < 400) {
        var dx = tx - x, dy = ty - y;
        if (dx && (!dy || r() < Math.abs(dx) / (Math.abs(dx) + Math.abs(dy)))) x += Math.sign(dx); else y += Math.sign(dy);
        pts.push({ x: x, y: y });
      }
    }
    return pts;
  }
  function lshape(ax, ay, bx, by, r) {
    var pts = [], x = ax, y = ay, hFirst = r() < 0.5;
    pts.push({ x: x, y: y });
    if (hFirst) { while (x !== bx) { x += Math.sign(bx - x); pts.push({ x: x, y: y }); } while (y !== by) { y += Math.sign(by - y); pts.push({ x: x, y: y }); } }
    else { while (y !== by) { y += Math.sign(by - y); pts.push({ x: x, y: y }); } while (x !== bx) { x += Math.sign(bx - x); pts.push({ x: x, y: y }); } }
    return pts;
  }
  /* ---------- build ---------- */
  function build(w, z, r0, V) {
    var k = kindCfg(z); if (!k) return null;
    var W = w.w, H = w.h, T = w.tiles, r = rng(((r0() * 4294967296) >>> 0) ^ ((C().seedSalt || 0) >>> 0)), wild = z.kind === "wild";
    var corner = wild ? { s: [0, 1], e: [1, 0], sx: 3, sy: H - 4, ex: W - 4, ey: 3 } : { s: [0, 0], e: [1, 1], sx: 4, sy: 4, ex: W - 5, ey: H - 5 };
    var g = graph(W, H, k, r, corner), G = new Uint8Array(W * H), road = new Uint8Array(W * H), branch = new Uint8Array(W * H), camps = [], pockets = [];
    var nodeR = k.nodeR || [3, 4.5], campR = k.campR || [4.5, 5.5], corR = k.corridorR || [1.2, 1.8];
    g.nodes.forEach(function (n) {
      var leaf = n.deg <= 1 && !n.entry && !n.exit;
      n.camp = leaf && r() < (k.campShare == null ? 1 : k.campShare);
      if (wild) {
        var R = n.camp ? rf(r, campR[0], campR[1]) : (n.entry || n.exit) ? 2.6 : rf(r, nodeR[0], nodeR[1]);
        blob(G, W, H, n.x, n.y, R, r, n.entry || n.exit ? 0.3 : (k.blobAmp == null ? 0.9 : k.blobAmp)); n.r = R;
      } else {
        var rw = n.camp ? ri(r, k.campRoom[0], k.campRoom[1]) : ri(r, k.room[0], k.room[1]), rh = n.camp ? ri(r, k.campRoom[0] - 1, k.campRoom[1] - 1) : ri(r, k.room[0] - 1, k.room[1] - 1);
        if (n.entry || n.exit) { rw = 5; rh = 5; }
        rect(G, W, H, n.x - (rw >> 1), n.y - (rh >> 1), rw, rh); n.r = Math.min(rw, rh) / 2;
      }
      if (n.camp) camps.push({ x: n.x + 0.5, y: n.y + 0.5, r: n.r });
    });
    /* every branching zone gets at least one elite camp: when the tree has no spare dead end, the quietest node (fewest links, far from the entry) becomes one */
    if (!camps.length && k.campShare !== 0) {
      var en = g.nodes.filter(function (n) { return n.entry; })[0] || g.nodes[0];
      var cand = g.nodes.filter(function (n) { return !n.entry && !n.exit; }).sort(function (a, b) { return (a.deg - b.deg) || (Math.hypot(b.x - en.x, b.y - en.y) - Math.hypot(a.x - en.x, a.y - en.y)); })[0];
      if (cand) {
        cand.camp = true;
        if (wild) { var CR = rf(r, campR[0], campR[1]); blob(G, W, H, cand.x, cand.y, CR, r, k.blobAmp == null ? 0.9 : k.blobAmp); cand.r = Math.max(cand.r || 0, CR); }
        else { var cw = ri(r, k.campRoom[0], k.campRoom[1]), ch = ri(r, k.campRoom[0] - 1, k.campRoom[1] - 1); rect(G, W, H, cand.x - (cw >> 1), cand.y - (ch >> 1), cw, ch); cand.r = Math.max(cand.r || 0, Math.min(cw, ch) / 2); }
        camps.push({ x: cand.x + 0.5, y: cand.y + 0.5, r: cand.r });
      }
    }
    var spine = [];
    g.edges.forEach(function (ed) {
      var A = g.nodes[ed.a], B = g.nodes[ed.b];
      var pts = wild ? walk(A.x, A.y, B.x, B.y, k.bend == null ? 0.22 : k.bend, r, W, H) : lshape(A.x, A.y, B.x, B.y, r);
      var rad = wild ? rf(r, corR[0], corR[1]) : (k.corridorR ? k.corridorR[0] : 1.2);
      if (ed.main) rad = Math.max(rad, k.mainR || rad);
      for (var p = 0; p < pts.length; p++) carveDisk(G, W, H, pts[p].x, pts[p].y, rad, ed.main ? road : branch);
      ed.pts = pts;
      if (!ed.main && pts.length > 8 && r() < (k.pocketShare == null ? 0.5 : k.pocketShare)) {
        var q = pts[ri(r, 3, pts.length - 4)], ang = rf(r, 0, 6.28), d = rf(r, 2.6, 3.6), px = Math.round(q.x + Math.cos(ang) * d), py = Math.round(q.y + Math.sin(ang) * d);
        if (px > 3 && py > 3 && px < W - 4 && py < H - 4) {
          if (wild) blob(G, W, H, px, py, rf(r, 1.8, 2.4), r, 0.3); else rect(G, W, H, px - 1, py - 1, 3, 3);
          var bridge = lshape(q.x, q.y, px, py, function () { return ((Math.round(px) * 7 + Math.round(py) * 13) & 1) === 0; }); /* r324: L order from pocket coords, no RNG draw, so the zone RNG stream (later bridge/ravine placement) stays as before r319 */
          for (var bp = 0; bp < bridge.length; bp++) carveDisk(G, W, H, bridge[bp].x, bridge[bp].y, 1.2, branch);
          pockets.push({ x: px + 0.5, y: py + 0.5 });
        }
      }
    });
    /* the spine: corridor chain entry -> far arch, tile by tile */
    g.route.forEach(function (st) {
      var ed = g.edges[st.edge], pts = ed.a === st.from ? ed.pts : ed.pts.slice().reverse();
      for (var p = spine.length ? 1 : 0; p < pts.length; p++) spine.push({ x: pts[p].x + 0.5, y: pts[p].y + 0.5 });
    });
    /* tiles: open = FLOOR; blocked: wild = TREE / ROCK rim (8-neighbour of open) + deep WALL; dungeon = WALL */
    var treeShare = k.treeShare == null ? 0.7 : k.treeShare;
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var i = y * W + x;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { T[i] = V.WALL; continue; }
      if (G[i]) { T[i] = V.FLOOR; continue; }
      if (!wild) { T[i] = V.WALL; continue; }
      var rim = false;
      for (var dy = -1; dy <= 1 && !rim; dy++) for (var dx = -1; dx <= 1; dx++) { var xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && G[yy * W + xx]) { rim = true; break; } }
      T[i] = rim ? (((x * 7 + y * 13) % 10) / 10 < treeShare ? V.TREE : V.ROCK) : V.WALL;
    }
    /* islands: small pools in big clearings, two open tiles all round, never on the road */
    if (wild && z.layout === "islands") {
      g.nodes.forEach(function (n) {
        if (n.entry || n.exit || n.r < 4 || r() > 0.7) return;
        for (var yy = n.y - 3; yy <= n.y + 3; yy++) for (var xx = n.x - 3; xx <= n.x + 3; xx++) if (!G[yy * W + xx] || road[yy * W + xx]) return;
        for (var y2 = n.y - 1; y2 <= n.y + 1; y2++) for (var x2 = n.x - 1; x2 <= n.x + 1; x2++) T[y2 * W + x2] = V.LAVA;
      });
    }
    var roadOut = new Uint8Array(W * H).fill(V.WALL);
    for (var m = 0; m < W * H; m++) if (road[m]) roadOut[m] = V.FLOOR;
    var spawn = { x: corner.sx, y: corner.sy }, exit = { x: corner.ex, y: corner.ey };
    Object.defineProperty(w, "_branchWalk", { value: branch, writable: true, configurable: true, enumerable: false });
    w.camps = camps; w.pockets = pockets; w.shape = { nodes: g.nodes.length, edges: g.edges.length, loops: g.edges.filter(function (e) { return e.loop; }).length, camps: camps.length, pockets: pockets.length, cols: g.cols, rows: g.rows };
    return { spawn: spawn, exit: exit, spine: spine, road: roadOut, rooms: g.nodes.map(function (n) { return { x: n.x - 1, y: n.y - 1, w: 3, h: 3, cx: n.x, cy: n.y, camp: n.camp }; }) };
  }
  /* last step of Ds / bi: no 1-tile gaps. Clears blockers (tree / rock first, then inner wall), never the outer wall, exit, buildings. */
  function finish(w, V) {
    var c = C(); if (!c || c.enabled === false || !w || !w.tiles || !w.shape) return 0;
    var W = w.w, H = w.h, T = w.tiles, n = 0, r = rng(((w.seed >>> 0) ^ 0x9E3779B9) >>> 0);
    var blk = function (t) { return t === V.WALL || t === V.TREE || t === V.ROCK || t === V.LAVA || t === V.BUILDING; };
    var at = function (x, y) { return (x < 0 || y < 0 || x >= W || y >= H) ? V.WALL : T[y * W + x]; };
    var clearable = function (x, y) { if (x < 1 || y < 1 || x > W - 2 || y > H - 2) return false; var t = T[y * W + x]; return t === V.TREE || t === V.ROCK || t === V.WALL || t === V.LAVA; };
    for (var pass = 0; pass < (c.chokePasses || 4); pass++) {
      var hit = 0;
      for (var y = 1; y < H - 1; y++) for (var x = 1; x < W - 1; x++) {
        if (blk(T[y * W + x])) continue;
        var pairs = [[[x - 1, y], [x + 1, y]], [[x, y - 1], [x, y + 1]]];
        for (var k = 0; k < 2; k++) {
          var A = pairs[k][0], B = pairs[k][1];
          if (!(blk(at(A[0], A[1])) && blk(at(B[0], B[1])))) continue;
          var opts = [A, B].filter(function (q) { return clearable(q[0], q[1]); });
          if (!opts.length) continue;
          opts.sort(function (p, q) { var sp = T[p[1] * W + p[0]] === V.WALL ? 1 : 0, sq = T[q[1] * W + q[0]] === V.WALL ? 1 : 0; return sp - sq || (r() - 0.5); });
          var o = opts[0], was = T[o[1] * W + o[0]]; T[o[1] * W + o[0]] = V.FLOOR; hit++; n++;
          /* a wall tile that becomes open ground gets a tree / rock rim in wild zones so deep wall never touches the floor */
          if (was === V.WALL && w.kind === "wild") for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var xx = o[0] + dx, yy = o[1] + dy; if (xx > 0 && yy > 0 && xx < W - 1 && yy < H - 1 && T[yy * W + xx] === V.WALL) T[yy * W + xx] = V.ROCK; }
        }
      }
      if (!hit) break;
    }
    w.shape.chokes = n;
    w.shape.reconnected = ensureConnected(w, V);
    return n;
  }
  /* TTPC-319 N-DrownedArchiveUnreachableRoom: BFS flood-fill from spawn guarantees 0 sealed/disconnected rooms.
     Any disconnected room (>= 4 tiles) is linked to the main component via a 3-wide L-corridor; tiny 1-3 tile slivers are sealed. */
  function ensureConnected(w, V) {
    if (!w || !w.tiles || !w.spawn) return 0;
    var W = w.w, H = w.h, T = w.tiles, N = W * H;
    var isWalk = function (t) { return t === V.FLOOR || t === V.PATH || t === V.EXIT; };
    var sx = Math.max(1, Math.min(W - 2, Math.floor(w.spawn.x)));
    var sy = Math.max(1, Math.min(H - 2, Math.floor(w.spawn.y)));
    var reconnected = 0;
    for (var iter = 0; iter < 16; iter++) {
      var vis = new Uint8Array(N);
      var q = [sy * W + sx];
      vis[q[0]] = 1;
      for (var h = 0; h < q.length; h++) {
        var c = q[h], cx = c % W, cy = (c / W) | 0;
        var nb = [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]];
        for (var d = 0; d < 4; d++) {
          var nx = nb[d][0], ny = nb[d][1];
          if (nx <= 0 || ny <= 0 || nx >= W - 1 || ny >= H - 1) continue;
          var ni = ny * W + nx;
          if (!vis[ni] && isWalk(T[ni])) { vis[ni] = 1; q.push(ni); }
        }
      }
      var unvis = [];
      for (var y = 1; y < H - 1; y++) for (var x = 1; x < W - 1; x++) {
        var idx = y * W + x;
        if (isWalk(T[idx]) && !vis[idx]) unvis.push(idx);
      }
      if (!unvis.length) break;
      // Extract first disconnected component
      var seenC = new Uint8Array(N), comp = [unvis[0]];
      seenC[unvis[0]] = 1;
      for (var ch = 0; ch < comp.length; ch++) {
        var cc = comp[ch], ccx = cc % W, ccy = (cc / W) | 0;
        var cnb = [[ccx + 1, ccy], [ccx - 1, ccy], [ccx, ccy + 1], [ccx, ccy - 1]];
        for (var cd = 0; cd < 4; cd++) {
          var cnx = cnb[cd][0], cny = cnb[cd][1];
          if (cnx <= 0 || cny <= 0 || cnx >= W - 1 || cny >= H - 1) continue;
          var cni = cny * W + cnx;
          if (!seenC[cni] && !vis[cni] && isWalk(T[cni])) { seenC[cni] = 1; comp.push(cni); }
        }
      }
      if (comp.length < 4) {
        var fill = w.kind === "wild" ? V.ROCK : V.WALL;
        for (var f = 0; f < comp.length; f++) T[comp[f]] = fill;
        continue;
      }
      // Link component to closest visited tile via 3-wide L-corridor
      var bestA = comp[0], bestB = q[0], bestD = 1e9;
      for (var ai = 0; ai < comp.length; ai += Math.max(1, (comp.length / 16) | 0)) {
        var ax = comp[ai] % W, ay = (comp[ai] / W) | 0;
        for (var bi = 0; bi < q.length; bi += Math.max(1, (q.length / 64) | 0)) {
          var bx = q[bi] % W, by = (q[bi] / W) | 0;
          var dd = Math.abs(ax - bx) + Math.abs(ay - by);
          if (dd < bestD) { bestD = dd; bestA = comp[ai]; bestB = q[bi]; }
        }
      }
      var x0 = bestA % W, y0 = (bestA / W) | 0, x1 = bestB % W, y1 = (bestB / W) | 0;
      var carve3 = function (tx, ty) {
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          var xx = tx + dx, yy = ty + dy;
          if (xx > 1 && yy > 1 && xx < W - 2 && yy < H - 2 && T[yy * W + xx] !== V.EXIT && T[yy * W + xx] !== V.BUILDING) T[yy * W + xx] = V.FLOOR;
        }
      };
      var cx2 = x0, cy2 = y0;
      while (cx2 !== x1) { carve3(cx2, cy2); cx2 += Math.sign(x1 - cx2); }
      while (cy2 !== y1) { carve3(cx2, cy2); cy2 += Math.sign(y1 - cy2); }
      carve3(x1, y1);
      reconnected++;
    }
    return reconnected;
  }
  /* monster budget multiplier for js/ab-spawns.js: open tiles / the v93p open tiles of this zone kind, x density, capped */
  function mobMul(w, z) {
    var k = kindCfg(z); if (!k || !w || !w.shape) return 1;
    var open = 0; for (var y = 1; y < w.h - 1; y++) for (var x = 1; x < w.w - 1; x++) { var t = w.tiles[y * w.w + x]; if (t === 0 || t === 5 || t === 6) open++; }
    var ratio = open / (k.oldOpen || 700), act = ((C().densityByAct || {})[String(z.act)]) || 1;
    return Math.max(1, Math.min(k.mobMulMax || 3, ratio * (k.density || 1)) * act);
  }
  function xpMul(z) { var c = C(); if (!c || c.enabled === false || !kindCfg(z)) return 1; var v = (c.xpByAct || {})[String(z.act)]; return typeof v === "number" ? v : 1; }
  function maxMobs(z) { var k = kindCfg(z); return k && k.maxMobs || 0; }
  /* spawn overrides for js/ab-spawns.js on branching zones (e.g. more packs off the road, out in the branches) */
  function spawnCfg(z) { var k = kindCfg(z); return k && k.spawns || null; }
  function campRank(z) { var k = kindCfg(z); return k && k.campRank || null; }
  root.ABZoneShape = { on: on, size: size, build: build, finish: finish, ensureConnected: ensureConnected, mobMul: mobMul, maxMobs: maxMobs, campRank: campRank, spawnCfg: spawnCfg, xpMul: xpMul, cfg: C };
})(typeof window !== "undefined" ? window : self);
