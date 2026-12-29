// spawnspread: spread monsters along each zone's walkable path in many small packs plus stragglers.
// Tuning lives in data/spawns.json (ASHBOUND_DATA.spawns). No secrets. index.html's pack builder (hn) asks
// ABSpawns.plan() for pack spots and sizes; a missing file or enabled:false keeps the old placement.
(function () {
  "use strict";
  function C() { var D = window.ASHBOUND_DATA || {}; return D.spawns || null; }
  function lerp(a, b, f) { return a + (b - a) * f; }
  function frac(id) {
    var zs = ((window.ASHBOUND_DATA || {}).campaignIntro || {}).zones || [], i = zs.indexOf(id);
    if (i < 0 || zs.length < 2) return 0;
    return i / (zs.length - 1);
  }
  function active(t) {
    var c = C();
    if (!c || c.enabled === false || !t || t.kind === "rift" || t.id === "rift") return null;
    if ((c.kinds || ["wild", "dungeon"]).indexOf(t.kind) < 0) return null;
    var z = (c.zones || {})[t.id];
    if (z && z.enabled === false) return null;
    return Object.assign({}, c, (c.byKind || {})[t.kind] || {}, z || {});
  }
  function ri(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }
  // grid helpers: BFS distance from the entry and the shortest walkable path entry -> exit
  function grid(e, solid) {
    var W = e.w, H = e.h, N = W * H, sx = Math.floor(e.spawn.x), sy = Math.floor(e.spawn.y);
    var ex = Math.floor(e.exit.x), ey = Math.floor(e.exit.y), dist = new Int32Array(N).fill(-1), prev = new Int32Array(N).fill(-1);
    var ok = new Uint8Array(N);
    for (var y = 1; y < H - 1; y++) for (var x = 1; x < W - 1; x++) ok[y * W + x] = solid(x + .5, y + .5) ? 0 : 1;
    ok[ey * W + ex] = 1; ok[sy * W + sx] = 1;
    var q = [sy * W + sx]; dist[q[0]] = 0;
    for (var h = 0; h < q.length; h++) {
      var c = q[h], cx = c % W, cy = (c / W) | 0, nb = [c + 1, c - 1, c + W, c - W];
      for (var k = 0; k < 4; k++) {
        var n = nb[k]; if (n < 0 || n >= N || dist[n] >= 0 || !ok[n]) continue;
        if ((k === 0 && cx >= W - 1) || (k === 1 && cx <= 0)) continue;
        dist[n] = dist[c] + 1; prev[n] = c; q.push(n);
      }
    }
    var path = [], p = ey * W + ex;
    if (dist[p] >= 0) { while (p >= 0) { path.push({ x: p % W + .5, y: ((p / W) | 0) + .5 }); p = prev[p]; } path.reverse(); }
    // wild zones: the road the player follows (roadSpine, tile by tile from the entry to the far arch) is the path
    var rs = e.roadSpine;
    if (rs && rs.length > 6) path = rs.map(function (q) { return { x: q.x, y: q.y }; });
    return { W: W, H: H, ok: ok, dist: dist, path: path, reach: q };
  }
  function wpGuess(e, t) {
    var Z = window.ABZones; if (!Z || !Z.isWpZone || !Z.isWpZone(t.id)) return null;
    var W = (Z.cfg && Z.cfg().waypoints) || {}, a = e.roadSpine, k = W.alongRoad || 6.5;
    if (a && a.length) { var s = 0, pv = a[0]; for (var i = 0; i < a.length; i++) { s += Math.hypot(a[i].x - pv.x, a[i].y - pv.y); pv = a[i]; if (s >= k) break; } return { x: pv.x, y: pv.y }; }
    return { x: e.spawn.x + 2.6, y: e.spawn.y - 2.6 };
  }
  function plan(e, t, rng, nPacks, o) {
    var c = active(t); if (!c || !e || !e.spawn || !e.exit) return null;
    var G = grid(e, o.solid); if (G.path.length < 6) return null;
    var f = frac(t.id), mul = typeof c.mobMul === "number" ? c.mobMul : lerp(c.mobMul.start, c.mobMul.end, f);
    var zps = t.packSize || [2, 4], psS = (c.packSize && c.packSize.start) || [2, 4], psE = (c.packSize && c.packSize.end) || psS;
    var ps0 = Math.max(1, Math.round(lerp(psS[0], psE[0], f))), ps1 = Math.min((zps[1] || 4) + 2, Math.round(lerp(psS[1], psE[1], f)));
    if (c.packSizeFixed) { ps0 = c.packSizeFixed[0]; ps1 = c.packSizeFixed[1]; }
    ps1 = Math.max(ps0, ps1);
    var baseMobs = nPacks * ((zps[0] || 2) + (zps[1] || 4)) / 2, target = Math.max(c.minMobs || 0, Math.round(baseMobs * mul));
    // v93q: bigger branching zones (js/ab-zoneshape.js) get more monsters for their open ground; the XP total stays baseMobs (sweep)
    var ZS = window.ABZoneShape;
    if (ZS && ZS.on(t) && e.shape) { target = Math.round(target * ZS.mobMul(e, t)); var mx = ZS.maxMobs(t); if (mx) target = Math.min(target, mx); var zo = ZS.spawnCfg(t); if (zo) for (var zk in zo) c[zk] = zo[zk]; }
    var nStr = Math.round(target * (c.stragglerShare || 0)), sizes = [], left = target;
    var ss = c.stragglerSize || [1, 1], strag = [];
    while (nStr > 0 && left > 0) { var s1 = Math.min(left, ri(rng, ss[0], ss[1])); strag.push(s1); left -= s1; nStr -= s1; }
    while (left > 0) { var s = ri(rng, ps0, ps1); if (left - s > 0 && left - s < ps0) s = left - s + s <= ps1 ? left : s; s = Math.min(s, left); sizes.push(s); left -= s; }
    var sp = e.spawn, safe = c.entrySafe || 8, safeIn = safe + 1.9, path = G.path;
    // circles kept clear: the entry, plus where the waypoint will stand (ABZones puts it alongRoad tiles up the road)
    var circles = [[sp.x, sp.y, safeIn]], wpAt = wpGuess(e, t);
    if (wpAt) circles.push([wpAt.x, wpAt.y, (c.propSafe || 9.5) + 1.2]);
    function inSafe(x, y) { for (var q = 0; q < circles.length; q++) if (Math.hypot(x - circles[q][0], y - circles[q][1]) < circles[q][2]) return true; return false; }
    // walkable arc starts once the path leaves the safe circles
    var s0 = 0; while (s0 < path.length - 1 && inSafe(path[s0].x, path[s0].y)) s0++;
    var arc = path.slice(s0); if (arc.length < 2) arc = path.slice(-2);
    var anchors = [], gap = c.minGap || 4.2, lat = c.lateral || 3.5;
    function free(x, y, g) {
      var tx = Math.floor(x), ty = Math.floor(y); if (tx < 1 || ty < 1 || tx >= G.W - 1 || ty >= G.H - 1) return false;
      var i = ty * G.W + tx; if (!G.ok[i] || G.dist[i] < 0) return false;
      if (inSafe(x, y)) return false;
      if (Math.abs(x - e.exit.x) < .8 && Math.abs(y - e.exit.y) < .8) return false;
      for (var k = 0; k < anchors.length; k++) if (Math.hypot(anchors[k].x - x, anchors[k].y - y) < g) return false;
      return true;
    }
    function nearPath(x, y) { var b = 1e9; for (var k = 0; k < path.length; k++) { var d = Math.hypot(path[k].x - x, path[k].y - y); if (d < b) b = d; } return b; }
    var nOff = sizes.length >= (c.offPathMinPacks || 6) ? Math.round(sizes.length * (c.offPathShare || 0)) : 0, nOn = sizes.length - nOff;
    // on-path packs: spaced along the arc by monster count (a big pack gets a longer stretch), small jitter,
    // nudged sideways up to `lateral`
    var placed = [], onMobs = 0, cum = 0;
    for (var k = 0; k < nOn; k++) onMobs += sizes[k];
    for (var i = 0; i < nOn; i++) {
      var slot = (cum + sizes[i] / 2) / Math.max(1, onMobs), jit = (rng() - .5) * .5 * sizes[i] / Math.max(1, onMobs); cum += sizes[i];
      var pos = Math.min(arc.length - 1, Math.max(0, Math.floor((slot + jit) * arc.length))), pt = arc[pos], got = null;
      for (var tr = 0; tr < 14 && !got; tr++) {
        var a = rng() * Math.PI * 2, r = tr === 13 ? 0 : rng() * lat, x = pt.x + Math.cos(a) * r, y = pt.y + Math.sin(a) * r;
        if (free(x, y, gap)) got = { x: x, y: y };
      }
      for (var sh = 1; sh < 8 && !got; sh++) for (var sg = -1; sg <= 1 && !got; sg += 2) {
        var q2 = arc[Math.min(arc.length - 1, Math.max(0, pos + sg * sh * 2))]; if (free(q2.x, q2.y, gap * .85)) got = { x: q2.x, y: q2.y };
      }
      if (got) { got.size = sizes[i]; anchors.push(got); placed.push(got); }
    }
    // off-path packs: side pockets, farthest from what is already placed
    var reach = G.reach;
    for (var j = 0; j < nOff; j++) {
      var best = null, bd = -1;
      for (var tt = 0; tt < 40; tt++) {
        var cell = reach[Math.floor(rng() * reach.length)], cx = cell % G.W + .5, cy = ((cell / G.W) | 0) + .5;
        if (nearPath(cx, cy) <= lat || !free(cx, cy, gap)) continue;
        var md = 99; for (var m = 0; m < anchors.length; m++) md = Math.min(md, Math.hypot(anchors[m].x - cx, anchors[m].y - cy));
        if (md > bd) { bd = md; best = { x: cx, y: cy }; }
      }
      if (!best) { // no side pocket: back on the path, farthest point
        for (var t2 = 0; t2 < 30; t2++) { var p3 = arc[Math.floor(rng() * arc.length)]; if (!free(p3.x, p3.y, gap)) continue;
          var md2 = 99; for (var m2 = 0; m2 < anchors.length; m2++) md2 = Math.min(md2, Math.hypot(anchors[m2].x - p3.x, anchors[m2].y - p3.y));
          if (md2 > bd) { bd = md2; best = { x: p3.x, y: p3.y }; } }
      }
      if (best) { best.size = sizes[nOn + j]; anchors.push(best); placed.push(best); }
    }
    // v93q: elite camps (dead-end clearings / rooms from js/ab-zoneshape.js): the off-path pack nearest each camp moves into it
    // and is marked camp (index.html hn makes a normal camp pack a champion pack, data/zoneshape.json campRank)
    if (e.camps && e.camps.length) {
      var offs = placed.slice(nOn);
      for (var cq = 0; cq < e.camps.length; cq++) {
        var cp = e.camps[cq], tx = Math.floor(cp.x), ty = Math.floor(cp.y), ci2 = ty * G.W + tx;
        if (!G.ok[ci2] || G.dist[ci2] < 0 || inSafe(cp.x, cp.y)) continue;
        var pick = null, pd = 1e9;
        for (var oq = 0; oq < offs.length; oq++) { if (offs[oq].camp) continue; var dd = Math.hypot(offs[oq].x - cp.x, offs[oq].y - cp.y); if (dd < pd) { pd = dd; pick = offs[oq]; } }
        if (!pick) continue;
        pick.x = cp.x; pick.y = cp.y; pick.camp = true; pick.size = Math.max(pick.size, ps1);
      }
    }
    // stragglers: in the gaps along the path
    for (var st = 0; st < strag.length; st++) {
      var bs = null, bsd = -1;
      for (var t3 = 0; t3 < 30; t3++) {
        var p4 = arc[Math.floor(rng() * arc.length)], a4 = rng() * Math.PI * 2, r4 = rng() * lat, x4 = p4.x + Math.cos(a4) * r4, y4 = p4.y + Math.sin(a4) * r4;
        if (!free(x4, y4, c.stragglerGap || 2.8)) continue;
        var md3 = 99; for (var m3 = 0; m3 < anchors.length; m3++) md3 = Math.min(md3, Math.hypot(anchors[m3].x - x4, anchors[m3].y - y4));
        if (md3 > bsd) { bsd = md3; bs = { x: x4, y: y4 }; }
      }
      if (bs) { bs.size = strag[st]; bs.solo = true; anchors.push(bs); placed.push(bs); }
    }
    placed.baseMobs = baseMobs; placed.target = target; placed.cfg = c; placed.path = path; placed.inSafe = inSafe;
    return placed;
  }
  // a spot for the zone's named monster: the far half of the path, off to the side
  function spot(e, rng, P) {
    if (!P || !P.path) return null; var path = P.path, sp = e.spawn, c = P.cfg, safeIn = (c.entrySafe || 8) + 1.9;
    for (var tr = 0; tr < 30; tr++) {
      var p = path[Math.floor(path.length * (.45 + rng() * .45))], a = rng() * Math.PI * 2, r = rng() * (c.lateral || 3.5);
      var x = Math.floor(p.x + Math.cos(a) * r) + .5, y = Math.floor(p.y + Math.sin(a) * r) + .5;
      if (Math.hypot(x - sp.x, y - sp.y) < safeIn || (P.inSafe && P.inSafe(x, y)) || P.solid && P.solid(x, y)) continue;
      return { x: x, y: y };
    }
    return { x: path[Math.floor(path.length * .7)].x, y: path[Math.floor(path.length * .7)].y };
  }
  // after placement: nothing inside the entry circle (walls can push a pack member back toward it),
  // and pack monsters' experience scaled so the zone's total stays near the old one
  function reachMask(w) {
    if (!w || !w.tiles || !w.spawn) return null;
    var W = w.w, H = w.h, N = W * H, T = w.tiles, vis = new Uint8Array(N);
    var sx = Math.max(1, Math.min(W - 2, Math.floor(w.spawn.x))), sy = Math.max(1, Math.min(H - 2, Math.floor(w.spawn.y)));
    var isW = function (t) { return t === 0 || t === 5 || t === 6; };
    var q = [sy * W + sx]; vis[q[0]] = 1;
    for (var h = 0; h < q.length; h++) {
      var c = q[h], cx = c % W, cy = (c / W) | 0;
      if (cx + 1 < W - 1) { var n1 = c + 1; if (!vis[n1] && isW(T[n1])) { vis[n1] = 1; q.push(n1); } }
      if (cx - 1 > 0) { var n2 = c - 1; if (!vis[n2] && isW(T[n2])) { vis[n2] = 1; q.push(n2); } }
      if (cy + 1 < H - 1) { var n3 = c + W; if (!vis[n3] && isW(T[n3])) { vis[n3] = 1; q.push(n3); } }
      if (cy - 1 > 0) { var n4 = c - W; if (!vis[n4] && isW(T[n4])) { vis[n4] = 1; q.push(n4); } }
    }
    return vis;
  }
  // Entry-clearing changes are intentional relocations, not movement through walls.
  function guardPlace(w, m) {
    if (window.ABMonGuard && w && w.tiles && w.spawn && m) window.ABMonGuard.place(w, m);
  }
  function sweep(e, list, P, solid) {
    if (!P || !list) return list;
    var rm = reachMask(e);
    var c = P.cfg, sp = e.spawn, safe = c.entrySafe || 8;
    for (var i = 0; i < list.length; i++) {
      var m = list[i]; if (m.boss) continue;
      var unreach = rm && !rm[Math.floor(m.y) * e.w + Math.floor(m.x)];
      if (unreach || Math.hypot(m.x - sp.x, m.y - sp.y) < safe) {
        var home = null;
        for (var k = 0; k < list.length && !home; k++) { var o = list[k]; if (o !== m && o.packId === m.packId && Math.hypot(o.x - sp.x, o.y - sp.y) >= safe) home = o; }
        if (!home) home = P.find(function (a) { return Math.hypot(a.x - sp.x, a.y - sp.y) >= safe; });
        if (home) { m.x = home.x + (Math.random() - .5) * .6; m.y = home.y + (Math.random() - .5) * .6; if (solid && solid(m.x, m.y)) { m.x = home.x; m.y = home.y; } guardPlace(e, m); }
      }
    }
    if (c.keepZoneXp !== false) {
      var pk = list.filter(function (m) { return m.packId && m.packId !== "named" && m.packId !== "mini" && !m.boss; });
      var ratio = pk.length ? Math.min(1, P.baseMobs / pk.length) : 1;
      if (window.ABZoneShape && e.shape) ratio *= ABZoneShape.xpMul({ kind: e.kind, act: e.act, id: e.id }); // v93q: data/zoneshape.json xpByAct
      for (var j = 0; j < pk.length; j++) pk[j].xp = Math.max(1, Math.round((pk[j].xp || 0) * ratio));
      e.spawnXpRatio = +ratio.toFixed(3);
    }
    e.spawnSpread = { target: P.target, base: P.baseMobs, packs: P.length };
    return list;
  }
  // keep a clear circle around a spot (entry door, waypoint, the town portal you came back through)
  function clearAround(w, x, y, r, solid, avoid) {
    if (!w || !w.monsters) return 0; var n = 0, rm = reachMask(w);
    for (var i = 0; i < w.monsters.length; i++) {
      var m = w.monsters[i]; if (m.dead || m.friendly || m.boss) continue;
      var dx = m.x - x, dy = m.y - y, d = Math.hypot(dx, dy); if (d >= r) continue;
      if (d < .05) { dx = 1; dy = -1; d = Math.SQRT2; }
      var moved = false;
      for (var k = r + 1; k <= r + 10 && !moved; k += .5) for (var a = 0; a < 12 && !moved; a++) {
        var ang = Math.atan2(dy, dx) + (a % 2 ? 1 : -1) * Math.ceil(a / 2) * .5, nx = x + Math.cos(ang) * k, ny = y + Math.sin(ang) * k;
        if (nx < 1 || ny < 1 || nx > w.w - 1 || ny > w.h - 1 || (solid && solid(nx, ny))) continue;
        if (rm && !rm[Math.floor(ny) * w.w + Math.floor(nx)]) continue;
        if (w.spawn && Math.hypot(nx - w.spawn.x, ny - w.spawn.y) < r) continue;
        if (avoid && avoid.some(function (o) { return Math.hypot(nx - o[0], ny - o[1]) < o[2] + .6; })) continue;
        if (w.monsters.some(function (o) { return o !== m && !o.dead && Math.hypot(nx - o.x, ny - o.y) < .8; })) continue;
        m.x = nx; m.y = ny; m.state = "idle"; guardPlace(w, m); moved = true; n++;
      }
    }
    return n;
  }
  // Ember Rift entry clear (data/spawns.json rift): monsters closer than entryClear to the landing spot move to the nearest
  // open ground past that radius, beside a packmate when possible. Only positions change; no stats, no deletes.
  function riftEntry(e, list, solid) {
    var c = C(), rc = c && c.enabled !== false && c.rift; if (!rc || rc.enabled === false || !e || !e.spawn || !list) return 0;
    var r = rc.entryClear || 7, pr = rc.packRadius || 2.2, gap = rc.minGap || .9, sp = e.spawn, n = 0;
    function far(o) { return Math.hypot(o.x - sp.x, o.y - sp.y) >= r; }
    function open(x, y, self) {
      if (x < 1.4 || y < 1.4 || x > e.w - 1.4 || y > e.h - 1.4) return false;
      if (solid(x, y) || solid(x + .3, y) || solid(x - .3, y) || solid(x, y + .3) || solid(x, y - .3)) return false;
      if (Math.hypot(x - sp.x, y - sp.y) < r) return false;
      if (e.exit && Math.hypot(x - e.exit.x, y - e.exit.y) < 1.2) return false;
      for (var k = 0; k < list.length; k++) { var o = list[k]; if (o !== self && !o.dead && Math.hypot(o.x - x, o.y - y) < gap) return false; }
      return true;
    }
    for (var i = 0; i < list.length; i++) {
      var m = list[i]; if (m.boss || m.dead || m.friendly || far(m)) continue;
      var mates = list.filter(function (o) { return o !== m && o.packId === m.packId && far(o); }), best = null, bs = 1e9;
      for (var y = 1.5; y < e.h - 1; y += .5) for (var x = 1.5; x < e.w - 1; x += .5) {
        var d0 = Math.hypot(x - m.x, y - m.y); if (d0 >= bs || !open(x, y, m)) continue;
        var pen = 0;
        if (mates.length) { var nearMate = false; for (var q = 0; q < mates.length; q++) if (Math.hypot(mates[q].x - x, mates[q].y - y) <= pr) { nearMate = true; break; } if (!nearMate) pen = 4; }
        if (d0 + pen < bs) { bs = d0 + pen; best = { x: x, y: y }; }
      }
      if (best) { m.x = best.x; m.y = best.y; m.homeX = best.x; m.homeY = best.y; m.state = "idle"; guardPlace(e, m); n++; }
    }
    e.riftEntryClear = { radius: r, moved: n };
    return n;
  }
  function safeProps(w, solid, withPortal) {
    var c = C(); if (!c || c.enabled === false || !w || w.kind === "town" || w.kind === "rift" || w.kind === "boss") return 0;
    var n = 0, spots = [];
    for (var i = 0; i < (w.props || []).length; i++) {
      var p = w.props[i];
      if (p.uid === "zentry" || p.uid === "zwp") spots.push([p.x, p.y, c.propSafe || 9.5]);
      else if (withPortal && p.uid === "ztp") spots.push([p.x, p.y, c.portalSafe || 9.5]);
    }
    // a monster pushed out of one circle can land in the next one: repeat until every circle is clear
    for (var pass = 0; pass < 4; pass++) {
      var moved = 0;
      for (var k = 0; k < spots.length; k++) moved += clearAround(w, spots[k][0], spots[k][1], spots[k][2], solid, spots);
      n += moved; if (!moved) break;
    }
    return n;
  }
  window.ABSpawns = { active: active, plan: plan, spot: spot, sweep: sweep, clearAround: clearAround, riftEntry: riftEntry, safeProps: safeProps, grid: grid };
})();

// r371 / TTPC-371: one placement rule for every hostile monster, in every zone.
// Runtime caches stay outside world objects so saved data and SAVE_VERSION are unchanged.
(function () {
  "use strict";
  var worlds = new WeakMap(), known = new WeakMap(), teleports = new WeakSet(), blockedFn = null;
  var stats = { spawned: 0, relocated: 0, clamped: 0, builds: 0 };

  function attach(fn) { blockedFn = fn; }
  function mark(m) { if (m && !known.has(m)) known.set(m, null); return m; }
  function enabled(w) { return !!(blockedFn && w && w.tiles && w.spawn && w.w > 0 && w.h > 0); }
  function exempt(m) { return !m || m.dead || m.dummy || m.friendly || m.hireling || (m.colossal && m.colossalAnchor); }
  function isMonster(w, m) {
    return !!(enabled(w) && m && known.has(m) && !exempt(m));
  }

  function build(w) {
    var W = w.w, H = w.h, N = W * H, ok = new Uint8Array(N), seen = new Uint8Array(N);
    if (window.ABElevation && window.ABElevation.ensure) window.ABElevation.ensure(w);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) ok[y * W + x] = blockedFn(w, x + .5, y + .5, .34) ? 0 : 1;
    var sx = Math.floor(w.spawn.x), sy = Math.floor(w.spawn.y);
    function inside(x, y) { return x >= 0 && y >= 0 && x < W && y < H; }
    if (!inside(sx, sy) || !ok[sy * W + sx]) {
      var found = false;
      for (var r = 1; r < Math.max(W, H) && !found; r++) {
        for (var dy = -r; dy <= r && !found; dy++) for (var dx = -r; dx <= r && !found; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          var nx = sx + dx, ny = sy + dy;
          if (inside(nx, ny) && ok[ny * W + nx]) { sx = nx; sy = ny; found = true; }
        }
      }
    }
    var q = new Int32Array(N), head = 0, tail = 0;
    if (inside(sx, sy)) { q[tail++] = sy * W + sx; seen[sy * W + sx] = 1; }
    while (head < tail) {
      var c = q[head++], cx = c % W, cy = (c - cx) / W;
      if (cx + 1 < W && !seen[c + 1] && ok[c + 1]) { seen[c + 1] = 1; q[tail++] = c + 1; }
      if (cx > 0 && !seen[c - 1] && ok[c - 1]) { seen[c - 1] = 1; q[tail++] = c - 1; }
      if (cy + 1 < H && !seen[c + W] && ok[c + W]) { seen[c + W] = 1; q[tail++] = c + W; }
      if (cy > 0 && !seen[c - W] && ok[c - W]) { seen[c - W] = 1; q[tail++] = c - W; }
    }
    var old = worlds.get(w);
    stats.builds++;
    var G = { w: W, h: H, seen: seen, tiles: w.tiles, copy: Array.from(w.tiles), ravines: w.ravines,
      ravineN: w.ravines ? w.ravines.length : 0, elev: w._elevData, sx: w.spawn.x, sy: w.spawn.y,
      version: (old ? old.version : 0) + 1, count: tail };
    worlds.set(w, G);
    return G;
  }

  function refresh(w, force) {
    if (!enabled(w)) return null;
    var G = worlds.get(w);
    if (!G || force) return build(w);
    if (window.ABElevation && window.ABElevation.ensure && w._elevData === undefined) window.ABElevation.ensure(w);
    var changed = G.w !== w.w || G.h !== w.h || G.ravines !== w.ravines || G.ravineN !== (w.ravines ? w.ravines.length : 0) ||
      G.elev !== w._elevData || G.sx !== w.spawn.x || G.sy !== w.spawn.y || G.copy.length !== w.tiles.length;
    if (!changed) {
      var T = w.tiles, C = G.copy;
      for (var i = 0; i < T.length; i++) if (T[i] !== C[i]) { changed = true; break; }
    }
    return changed ? build(w) : G;
  }
  function grid(w) { return worlds.get(w) || refresh(w); }

  function physical(w, x, y, rad) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    var tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= w.w || ty >= w.h) return false;
    var t = w.tiles[ty * w.w + tx];
    if (t === 1 || t === 4 || t === 7) return false;
    // The collision test widens the ravine bridge with the radius. Keep every monster
    // out of the ravine edges beside the bridge, including larger monsters.
    if (w.ravines) for (var i = 0; i < w.ravines.length; i++) {
      var rv = w.ravines[i], dy = Math.abs(y - rv.y);
      if (Math.abs(x - rv.x) < rv.halfW + .34 && dy > rv.deckHalf + .34 && dy < rv.halfL) return false;
    }
    return !blockedFn(w, x, y, rad);
  }

  // Trees, round rocks and ravine edges leave clear parts of tiles whose centres are blocked.
  // Allow those parts only when a continuous, collision-free path joins them to reachable ground.
  var PARTIAL_DIRS = [[1,0],[-1,0],[0,1],[0,-1],[.7071,.7071],[.7071,-.7071],[-.7071,.7071],[-.7071,-.7071]];
  function partialReachable(w, G, x, y, rad) {
    function reached(px, py) {
      return px >= 0 && py >= 0 && px < w.w && py < w.h && G.seen[Math.floor(py) * w.w + Math.floor(px)] === 1;
    }
    function segment(ax, ay, bx, by) {
      var n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / .05));
      for (var i = 1; i <= n; i++) {
        var px = ax + (bx - ax) * i / n, py = ay + (by - ay) * i / n;
        if (!physical(w, px, py, rad)) return 0;
        if (reached(px, py)) return 2;
      }
      return 1;
    }
    for (var d = 0; d < PARTIAL_DIRS.length; d++) {
      var dx = PARTIAL_DIRS[d][0], dy = PARTIAL_DIRS[d][1];
      var px = x, py = y;
      for (var k = 1; k <= 12; k++) {
        var nx = x + dx * .1 * k, ny = y + dy * .1 * k;
        var r = segment(px, py, nx, ny);
        if (r === 2) return true;
        if (!r) break;
        px = nx; py = ny;
      }
    }
    // A curved route around a rounded obstacle: search a small local area.
    var step = .15, q = [[0, 0]], seen = new Set(["0,0"]);
    for (var h = 0; h < q.length; h++) {
      var c = q[h];
      for (var j = 0; j < 4; j++) {
        var ix = c[0] + PARTIAL_DIRS[j][0], iy = c[1] + PARTIAL_DIRS[j][1];
        if (Math.abs(ix) > 8 || Math.abs(iy) > 8) continue;
        var key = ix + "," + iy;
        if (seen.has(key)) continue;
        seen.add(key);
        var rr = segment(x + c[0] * step, y + c[1] * step, x + ix * step, y + iy * step);
        if (rr === 2) return true;
        if (rr) q.push([ix, iy]);
      }
    }
    return false;
  }

  function valid(w, m, x, y) {
    if (x === undefined) { x = m.x; y = m.y; }
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    var tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= w.w || ty >= w.h) return false;
    var G = grid(w), rad = m.radius || .30;
    if (!G || !physical(w, x, y, rad)) return false;
    if (G.seen[ty * w.w + tx]) return true;
    return partialReachable(w, G, x, y, rad);
  }

  function clear(w, m, ax, ay, bx, by) {
    var d = Math.hypot(bx - ax, by - ay);
    if (!Number.isFinite(d)) return false;
    if (d > 3 && d > w.w + w.h) return false;
    var n = Math.max(1, Math.ceil(d / .2));
    for (var i = 1; i <= n; i++) {
      var f = i / n;
      if (!valid(w, m, ax + (bx - ax) * f, ay + (by - ay) * f)) return false;
    }
    return true;
  }

  function nearest(w, m, x, y, parent) {
    var G = grid(w), W = w.w, H = w.h;
    if (!Number.isFinite(x) || !Number.isFinite(y)) { x = w.spawn.x; y = w.spawn.y; }
    x = Math.max(0, Math.min(W - .001, x)); y = Math.max(0, Math.min(H - .001, y));
    var anchored = !!(parent && Number.isFinite(parent.x) && Number.isFinite(parent.y));
    function allowed(px, py) {
      if (!valid(w, m, px, py)) return false;
      if (!anchored) return true;
      // A summon or boss add must appear on the same side of a wall as its source.
      if (parent.colossal) {
        return true;
      }
      var d = Math.hypot(px - parent.x, py - parent.y), n = Math.max(1, Math.ceil(d / .2));
      for (var i = 1; i < n; i++) {
        var f = i / n;
        if (blockedFn(w, parent.x + (px - parent.x) * f, parent.y + (py - parent.y) * f, .05)) return false;
      }
      return true;
    }
    var best = null, bd = Infinity;
    // First look for a nearby position without moving all the way to a tile centre.
    for (var rr = .2; rr <= 1.21 && !best; rr += .2) {
      for (var a = 0; a < 16; a++) {
        var ang = a * Math.PI / 8, px = x + Math.cos(ang) * rr, py = y + Math.sin(ang) * rr;
        if (allowed(px, py)) { best = { x: px, y: py }; bd = rr * rr; break; }
      }
    }
    var cx = Math.floor(x), cy = Math.floor(y);
    function scan(i, j) {
      if (i < 0 || j < 0 || i >= W || j >= H || !G.seen[j * W + i]) return;
      var px = i + .5, py = j + .5, d = (px - x) * (px - x) + (py - y) * (py - y);
      if (d < bd && allowed(px, py)) { best = { x: px, y: py }; bd = d; }
    }
    var max = Math.max(W, H);
    for (var r = 0; r <= max; r++) {
      if (best && r > Math.sqrt(bd) + 1) break;
      if (r === 0) { scan(cx, cy); continue; }
      for (var k = -r; k <= r; k++) { scan(cx + k, cy - r); scan(cx + k, cy + r); }
      for (var k2 = -r + 1; k2 <= r - 1; k2++) { scan(cx - r, cy + k2); scan(cx + r, cy + k2); }
    }
    if (!best && anchored) return nearest(w, m, x, y, null);
    return best;
  }

  // The normal movement code can slide around a corner in two segments.
  // Keep that short slide instead of rejecting the straight line between its ends.
  function bentClear(w, m, ax, ay, bx, by) {
    var d = Math.hypot(bx - ax, by - ay);
    if (!(d > 0) || d > .75 || !valid(w, m, bx, by)) return false;
    return (clear(w, m, ax, ay, bx, ay) && clear(w, m, bx, ay, bx, by)) ||
           (clear(w, m, ax, ay, ax, by) && clear(w, m, ax, by, bx, by));
  }

  function remember(w, m) {
    var G = grid(w), p = known.get(m);
    if (!p) { p = { w: w, x: m.x, y: m.y, r: m.radius, v: G ? G.version : 0 }; known.set(m, p); }
    else { p.w = w; p.x = m.x; p.y = m.y; p.r = m.radius; p.v = G ? G.version : 0; }
  }

  function relocate(w, m, spawning, parent) {
    var p = nearest(w, m, m.x, m.y, parent);
    if (!p) return false;
    m.x = p.x; m.y = p.y;
    m.path = null;
    if (spawning || m.homeX != null && !valid(w, m, m.homeX, m.homeY)) {
      m.homeX = m.x; m.homeY = m.y;
    }
    if (m.kb) m.kb = null;
    if (m._evx != null) { m._evx = 0; m._evy = 0; }
    stats.relocated++;
    return true;
  }

  function spawn(w, m, parent) {
    if (!m) return m;
    mark(m);
    if (!enabled(w) || exempt(m)) return m;
    refresh(w);
    stats.spawned++;
    var good = valid(w, m);
    if (good && parent && !parent.colossal && Number.isFinite(parent.x) && Number.isFinite(parent.y)) {
      var d = Math.hypot(m.x - parent.x, m.y - parent.y), n = Math.max(1, Math.ceil(d / .2));
      for (var i = 1; i < n; i++) {
        var f = i / n;
        if (blockedFn(w, parent.x + (m.x - parent.x) * f, parent.y + (m.y - parent.y) * f, .05)) { good = false; break; }
      }
    }
    if (!good) relocate(w, m, true, parent);
    remember(w, m);
    return m;
  }

  function add(w, m, parent) { spawn(w, m, parent); w.monsters.push(m); return m; }

  function clamp(w, m, ax, ay, bx, by) {
    var d = Math.hypot(bx - ax, by - ay);
    var n = Number.isFinite(d) ? Math.min(2000, Math.max(1, Math.ceil(d / .15))) : 0;
    var lx = ax, ly = ay, stopped = !Number.isFinite(d);
    for (var i = 1; i <= n; i++) {
      var f = i / n, x = ax + (bx - ax) * f, y = ay + (by - ay) * f;
      if (valid(w, m, x, y)) { lx = x; ly = y; continue; }
      var lo = 0, hi = 1;
      for (var b = 0; b < 6; b++) {
        var mid = (lo + hi) / 2;
        if (valid(w, m, lx + (x - lx) * mid, ly + (y - ly) * mid)) lo = mid; else hi = mid;
      }
      lx += (x - lx) * lo; ly += (y - ly) * lo;
      stopped = true;
      break;
    }
    // Slide along the boundary when the direct move is blocked.
    if (stopped && Number.isFinite(d)) {
      var best = Math.hypot(lx - ax, ly - ay);
      var candidates = [[bx, ay], [ax, by], [bx, ly], [lx, by]];
      if (d <= 1.5) for (var c = 0; c < candidates.length; c++) {
        var q = candidates[c];
        if (Math.hypot(q[0] - ax, q[1] - ay) <= best + 1e-6) continue;
        if (clear(w, m, ax, ay, q[0], q[1])) {
          // Prefer a slide only when it makes forward progress.
          var forward = (q[0] - ax) * (bx - ax) + (q[1] - ay) * (by - ay);
          var current = (lx - ax) * (bx - ax) + (ly - ay) * (by - ay);
          if (forward > current) { lx = q[0]; ly = q[1]; best = Math.hypot(lx - ax, ly - ay); }
        }
      }
      stats.clamped++;
      if (m.kb) m.kb = null;
    }
    m.x = lx; m.y = ly;
    return !stopped;
  }

  function move(w, m, dx, dy, base) {
    if (!isMonster(w, m)) return base(w, m, dx, dy);
    if (!valid(w, m)) relocate(w, m, false, null);
    var d = Math.hypot(dx, dy);
    if (!(d > 0) || !Number.isFinite(d)) return;
    var n = Math.max(1, Math.ceil(d / .25));
    for (var i = 0; i < n; i++) {
      var ax = m.x, ay = m.y;
      base(w, m, dx / n, dy / n);
      if (m.x === ax && m.y === ay) continue;
      if (!clear(w, m, ax, ay, m.x, m.y) && !bentClear(w, m, ax, ay, m.x, m.y)) {
        var bx = m.x, by = m.y;
        m.x = ax; m.y = ay;
        clamp(w, m, ax, ay, bx, by);
        if (n > 1) break;
      }
    }
  }

  function sync(w) {
    if (!enabled(w) || !w.monsters) return 0;
    var G = refresh(w), moved = 0;
    for (var i = 0; i < w.monsters.length; i++) {
      var m = w.monsters[i];
      if (!m) continue;
      var p = known.get(m);
      if (!known.has(m)) { mark(m); p = null; }
      if (exempt(m)) { teleports.delete(m); continue; }
      if (p && p.w === w && p.x === m.x && p.y === m.y && p.r === m.radius && p.v === G.version) {
        teleports.delete(m); continue;
      }
      var wasValid = !!(p && p.w === w && valid(w, m, p.x, p.y));
      var teleport = teleports.has(m);
      teleports.delete(m);
      if (!p || p.w !== w) {
        if (!valid(w, m)) { if (relocate(w, m, true, null)) moved++; }
      } else if (wasValid) {
        if (teleport) {
          if (!valid(w, m)) { if (relocate(w, m, false, null)) moved++; }
        } else if (!clear(w, m, p.x, p.y, m.x, m.y) && !bentClear(w, m, p.x, p.y, m.x, m.y)) {
          clamp(w, m, p.x, p.y, m.x, m.y);
          moved++;
        }
      } else if (!valid(w, m)) {
        if (relocate(w, m, false, null)) moved++;
      }
      remember(w, m);
    }
    return moved;
  }

  function load(w) {
    if (!enabled(w) || !w.monsters) return 0;
    refresh(w, true);
    var moved = 0;
    for (var i = 0; i < w.monsters.length; i++) {
      var m = w.monsters[i]; if (!m) continue;
      mark(m);
      if (exempt(m)) continue;
      // Keep the previous zone-load clearance for small monsters.
      var extra = !valid(w, m, m.x, m.y);
      var r = m.radius;
      if (!extra && (r || .3) < .34) {
        m.radius = .34;
        if (!valid(w, m, m.x, m.y)) extra = true;
        m.radius = r;
      }
      if (extra) {
        var saved = m.radius;
        if ((m.radius || .3) < .34) m.radius = .34;
        var did = relocate(w, m, false, null);
        m.radius = saved;
        if (did) {
          if (m.homeX != null) { m.homeX = m.x; m.homeY = m.y; }
          moved++;
        }
      }
      remember(w, m);
    }
    return moved;
  }

  function teleport(w, m, x, y) {
    mark(m);
    m.x = x; m.y = y;
    if (!enabled(w) || exempt(m)) return m;
    refresh(w);
    if (!valid(w, m)) relocate(w, m, false, null);
    m.path = null;
    remember(w, m);
    return m;
  }

  function place(w, m) {
    mark(m);
    if (!enabled(w) || exempt(m)) return m;
    if (!valid(w, m)) relocate(w, m, true, null);
    teleports.delete(m);
    remember(w, m);
    return m;
  }

  window.ABMonGuard = { place: place, attach: attach, mark: mark, isMonster: isMonster, valid: valid, refresh: refresh,
    spawn: spawn, add: add, move: move, sync: sync, load: load, teleport: teleport, clear: clear,
    stats: function () { return Object.assign({}, stats); } };
})();
