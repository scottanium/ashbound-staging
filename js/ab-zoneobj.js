/* r411 N-LongerEarlyActs (Scott Dec 29: "the acts are so short early on that it feels like I shouldn't even be done
   with act 1 before I'm suddenly starting act 3"). Data: data/zoneobj.json (ASHBOUND_DATA.zoneobj).
   The four non-boss zones of Acts 1 and 2 each get one required objective placed off the direct route, in the v93q dead-end
   elite camps / side pockets (world.camps, world.pockets from js/ab-zoneshape.js). Until it is done the forward exit is shut
   (ABZones.interact / ABZones.label are wrapped, the same door path the boss-arena seal uses). The gold quest pointer, HUD
   tracker, minimap and full map follow the objective (ABQuestUi.target / minimapTarget / line wrapped), then the exit.
   Progress is kept per difficulty in player.progress.zoneObj (optional field, SAVE_VERSION 9 unchanged; ABDiffCamp swaps
   progress per difficulty). Fail open: if an objective cannot be placed or goes missing, the exit opens. */
(function (root) {
  "use strict";
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return D().zoneobj || null; }
  function on() { var c = cfg(); return !!(c && c.enabled !== false && c.zones); }
  function S() { return root.ASHBOUND && root.ASHBOUND.state; }
  function txt(k, vars) {
    var s = ((cfg() || {}).text || {})[k] || k;
    return String(s).replace(/\{(\w+)\}/g, function (_, n) { return vars && vars[n] != null ? vars[n] : ""; });
  }
  function zoneDef(id) { var zs = D().zones || []; for (var i = 0; i < zs.length; i++) if (zs[i] && zs[i].id === id) return zs[i]; return null; }
  function zcfg(id) { var c = cfg(); return on() && c.zones[id] ? c.zones[id] : null; }
  function diffOf(pl) { return (pl && pl.progress && pl.progress.difficulty) || "normal"; }
  function solid(x, y) { try { return !!(root.ASHBOUND && ASHBOUND.colBlocked && ASHBOUND.colBlocked(x, y, 0.25)); } catch (e) { return false; } }

  // ---- saved progress ----
  function rec(pl, create) {
    if (!pl) return null;
    pl.progress = pl.progress || {};
    var z = pl.progress.zoneObj;
    if (!z || typeof z !== "object") { if (!create) return null; z = pl.progress.zoneObj = {}; }
    return z;
  }
  function key(pl, id) { return diffOf(pl) + ":" + id; }
  function nextOf(id) { var z = zoneDef(id); return z && z.unlocks; }
  function passed(pl, id) {
    var wp = (pl && pl.progress && pl.progress.waypoints) || {}, nx = nextOf(id);
    return !!(nx && wp[nx]);
  }
  function savedDone(pl, id) { var z = rec(pl, false); return !!(z && z[key(pl, id)] && z[key(pl, id)].done); }
  function markDone(pl, id) {
    var z = rec(pl, true); if (!z) return;
    var k = key(pl, id); z[k] = z[k] || {}; z[k].done = true;
  }

  // ---- reachability ----
  function bfs(w) {
    var W = w.w, H = w.h, dist = new Int32Array(W * H).fill(-1);
    var sx = Math.floor(w.spawn.x), sy = Math.floor(w.spawn.y);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return dist;
    var q = [sy * W + sx]; dist[sy * W + sx] = 0;
    for (var h = 0; h < q.length; h++) {
      var c = q[h], cx = c % W, cy = (c - cx) / W;
      var nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var i = 0; i < 4; i++) {
        var nx = cx + nb[i][0], ny = cy + nb[i][1];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        var ni = ny * W + nx; if (dist[ni] !== -1) continue;
        if (solid(nx + 0.5, ny + 0.5)) continue;
        dist[ni] = dist[c] + 1; q.push(ni);
      }
    }
    return dist;
  }
  function bfsFrom(w, sx0, sy0) {
    var W = w.w, H = w.h, dist = new Int32Array(W * H).fill(-1);
    var sx = Math.floor(sx0), sy = Math.floor(sy0), best = -1;
    for (var r = 0; r <= 3 && best < 0; r++) for (var dy = -r; dy <= r; dy++) for (var dx = -r; dx <= r; dx++) {
      var x = sx + dx, y = sy + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if (!solid(x + 0.5, y + 0.5)) { best = y * W + x; break; }
    }
    if (best < 0) return dist;
    var q = [best]; dist[best] = 0;
    for (var h = 0; h < q.length; h++) {
      var c = q[h], cx = c % W, cy = (c - cx) / W, nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var i = 0; i < 4; i++) {
        var nx = cx + nb[i][0], ny = cy + nb[i][1];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        var ni = ny * W + nx; if (dist[ni] !== -1 || solid(nx + 0.5, ny + 0.5)) continue;
        dist[ni] = dist[c] + 1; q.push(ni);
      }
    }
    return dist;
  }
  function reachAt(w, dist, x, y) {
    var tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= w.w || ty >= w.h) return -1;
    var d = dist[ty * w.w + tx];
    if (d >= 0) return d;
    for (var r = 1; r <= 2; r++) for (var dy = -r; dy <= r; dy++) for (var dx = -r; dx <= r; dx++) {
      var nx = tx + dx, ny = ty + dy;
      if (nx < 0 || ny < 0 || nx >= w.w || ny >= w.h) continue;
      if (dist[ny * w.w + nx] >= 0) return dist[ny * w.w + nx];
    }
    return -1;
  }
  function spineDist(w, x, y) {
    var sp = w.roadSpine;
    if (!Array.isArray(sp) || !sp.length) return 99;
    var best = 1e9;
    for (var i = 0; i < sp.length; i++) { var d = Math.hypot(sp[i].x - x, sp[i].y - y); if (d < best) best = d; }
    return best;
  }
  /* candidate off-route spots: dead-end elite camps first, then side pockets, then any reachable tile far from the road */
  function spots(w, dist) {
    var minOff = (cfg() || {}).offRouteMin || 6, out = [], seen = {};
    function add(x, y, kind) {
      var k = Math.floor(x) + "," + Math.floor(y); if (seen[k]) return;
      if (reachAt(w, dist, x, y) < 0) return;
      if (w.spawn && Math.hypot(x - w.spawn.x, y - w.spawn.y) < 9) return;
      if (w.exit && Math.hypot(x - w.exit.x, y - w.exit.y) < 5) return;
      var off = spineDist(w, x, y);
      seen[k] = 1; out.push({ x: x, y: y, kind: kind, off: off, path: reachAt(w, dist, x, y) });
    }
    (w.camps || []).forEach(function (c) { add(c.x, c.y, "camp"); });
    (w.pockets || []).forEach(function (c) { add(c.x, c.y, "pocket"); });
    var far = out.filter(function (s) { return s.off >= minOff; });
    if (far.length < 3) {
      for (var y = 2; y < w.h - 2; y += 2) for (var x = 2; x < w.w - 2; x += 2) {
        if (dist[y * w.w + x] < 0) continue;
        if (spineDist(w, x + 0.5, y + 0.5) >= minOff + 2) add(x + 0.5, y + 0.5, "far");
      }
      far = out.filter(function (s) { return s.off >= minOff; });
    }
    var pool = far.length ? far : out;
    /* prefer spots that add the most travel: detour = spawn->spot + spot->exit - spawn->exit (path tiles) */
    if (w.exit && dist) {
      var dE = bfsFrom(w, w.exit.x, w.exit.y), dX = reachAt(w, dist, w.exit.x, w.exit.y);
      pool.forEach(function (s) {
        var a = reachAt(w, dist, s.x, s.y), b = reachAt(w, dE, s.x, s.y);
        s.detour = (a >= 0 && b >= 0 && dX >= 0) ? a + b - dX : 0;
      });
    }
    // spread: camps before pockets before fallback tiles, then farthest from the road
    var rank = { camp: 0, pocket: 1, far: 2 };
    pool.sort(function (a, b) { return (b.detour || 0) - (a.detour || 0) || rank[a.kind] - rank[b.kind] || b.off - a.off; });
    return pool;
  }
  function pickSpread(pool, n) {
    var picked = [];
    for (var i = 0; i < pool.length && picked.length < n; i++) {
      var s = pool[i], ok = true;
      for (var j = 0; j < picked.length; j++) if (Math.hypot(picked[j].x - s.x, picked[j].y - s.y) < 12) ok = false;
      if (ok) picked.push(s);
    }
    for (var k = 0; k < pool.length && picked.length < n; k++) if (picked.indexOf(pool[k]) < 0) picked.push(pool[k]);
    return picked;
  }
  function freeSpot(w, x, y) {
    if (!solid(x, y)) return { x: x, y: y };
    for (var r = 0.8; r <= 3; r += 0.6) for (var a = 0; a < 12; a++) {
      var nx = x + Math.cos(a / 12 * 6.283) * r, ny = y + Math.sin(a / 12 * 6.283) * r;
      if (!solid(nx, ny)) return { x: nx, y: ny };
    }
    return null;
  }


  // ---- visits: XP is reduced only during the visit in which the first clear takes place ----
  var seenWorld = null;
  function leaveWorld(w) { if (w && w.r411) w.r411.left = true; }
  function syncVisit() {
    var st = S(), w = st && st.world;
    if (!w || w === seenWorld) return;
    leaveWorld(seenWorld);
    seenWorld = w;
    if (w.r411 && w.r411.left) {
      var pl = st.player, o = w.r411;
      o.left = false;
      o.firstClear = !(o.done || o.open || (pl && (savedDone(pl, w.id) || passed(pl, w.id))));
    }
  }
  function firstClear(w) {
    syncVisit();
    if (!on() || !w || !zcfg(w.id) || (w.kind !== "wild" && w.kind !== "dungeon")) return false;
    if (!w.r411) setup(w);
    return !!(w.r411 && w.r411.firstClear);
  }
  function objectiveChamp(w, m) {
    if (!m) return false;
    if (m.r411Champion || m.r411Obj) return true;
    var zc = zcfg(w.id);
    return !!(zc && zc.kind === "champion" && zc.name && m.name === zc.name && m.rank === "champion");
  }
  function standable(w, dist, x, y) {
    var tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= w.w || ty >= w.h || dist[ty * w.w + tx] < 0) return false;
    try { return !(root.ASHBOUND && ASHBOUND.colBlocked && ASHBOUND.colBlocked(tx + 0.5, ty + 0.5, 0.34)); } catch (e) { return true; }
  }
  function propUsable(w, dist, p) {
    var crowded = (w.props || []).some(function (q) {
      return q && q !== p && q.kind !== "crate" && q.kind !== "fence" && q.kind !== "decor" && Math.hypot(q.x - p.x, q.y - p.y) < 1.6;
    });
    if (crowded) return false;
    for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
      var x = Math.floor(p.x) + dx + 0.5, y = Math.floor(p.y) + dy + 0.5;
      if (Math.hypot(x - p.x, y - p.y) <= 1.5 && standable(w, dist, x, y)) return true;
    }
    return false;
  }
  function repairProp(w, ob, dist) {
    var p = ob.prop;
    if (!p || p.used || propUsable(w, dist, p)) return true;
    var oldX = p.x, oldY = p.y, best = -1, bd = 1e9;
    for (var i = 0; i < dist.length; i++) {
      if (dist[i] < 0) continue;
      var x = i % w.w + 0.5, y = Math.floor(i / w.w) + 0.5, d = Math.hypot(x - oldX, y - oldY);
      if (d >= bd) continue;
      if (w.exit && Math.hypot(x - w.exit.x, y - w.exit.y) < 4) continue;
      if (w.spawn && Math.hypot(x - w.spawn.x, y - w.spawn.y) < 4) continue;
      p.x = x; p.y = y;
      if (standable(w, dist, x, y) && propUsable(w, dist, p)) { best = i; bd = d; }
    }
    p.x = oldX; p.y = oldY;
    if (best < 0) return false;
    p.x = best % w.w + 0.5; p.y = Math.floor(best / w.w) + 0.5;
    ob.x = p.x; ob.y = p.y;
    return true;
  }
  function heldElsewhere(w, m) {
    for (var k in w) {
      if (k === "monsters" || k === "r411" || k === "props" || k === "tiles") continue;
      var v = w[k];
      if (!v || typeof v !== "object" || ArrayBuffer.isView(v)) continue;
      if (Array.isArray(v)) { if (v.indexOf(m) >= 0) return true; }
      else if (v instanceof Set) { if (v.has(m)) return true; }
      else if (v instanceof Map) { for (var it of v.values()) if (it === m) return true; }
    }
    return false;
  }
  function recoverChampion(w, ob, pl) {
    var m = ob.mon;
    if (!m || m.dead || (w.monsters || []).indexOf(m) >= 0 || heldElsewhere(w, m)) return;
    var x = Number.isFinite(m.x) ? m.x : ob.x, y = Number.isFinite(m.y) ? m.y : ob.y;
    if (Math.hypot(pl.x - ob.x, pl.y - ob.y) > 12) return;
    if (Math.hypot(x - ob.x, y - ob.y) > 6) { x = ob.x; y = ob.y; }
    m.x = x; m.y = y;
    w.monsters = w.monsters || [];
    w.monsters.push(m);
  }

  // ---- setup ----
  function setup(w) {
    var st = S(), pl = st && st.player;
    if (!w || !pl || st.world !== w) return;
    var zc = zcfg(w.id);
    if (!zc || (w.kind !== "wild" && w.kind !== "dungeon")) return;
    syncVisit();
    if (w.r411) { check(w); return; }
    var o = w.r411 = { kind: zc.kind, objs: [], need: 1, done: false, open: false, why: "" };
    try {
      // A loaded world can contain objectives from the previous session. Rebuild them once, keeping their progress.
      var restoredChamp = (w.monsters || []).filter(function (m) { return objectiveChamp(w, m) && !m.dead; })[0] || null;
      var restoredProps = (w.props || []).filter(function (q) { return q && q.r411; });
      if (w.monsters) w.monsters = w.monsters.filter(function (m) { return !objectiveChamp(w, m); });
      if (w.props) w.props = w.props.filter(function (q) { return !(q && q.r411); });
      if (savedDone(pl, w.id) || passed(pl, w.id)) { o.done = true; o.open = true; o.why = "cleared"; return; }
      o.firstClear = true;
      var saved = Object.assign({}, (rec(pl, false) || {})[key(pl, w.id)] || {});
      saved.idx = Object.assign({}, saved.idx || {});
      restoredProps.forEach(function (q) { if (q.used && q.r411i) saved.idx[q.r411i] = true; });
      var dist = bfs(w), pool = spots(w, dist);
      if (zc.kind === "champion") {
        o.need = 1;
        var spot = null;
        if (pool.length) {
          var s = pool[0], f = freeSpot(w, s.x, s.y);
          if (f && root.ASHBOUND && ASHBOUND.spawnMonster) {
            var zd = zoneDef(w.id) || {};
            var mid = (zd.named && zd.named.monster) || (zd.monsters && zd.monsters[0]);
            var mlv = (w.monsters || []).filter(function (m) { return m && m.packId === "named"; }).map(function (m) { return m.mlvl; })[0] || (zd.mlvl && zd.mlvl[1]) || pl.level;
            var m = mid && ASHBOUND.spawnMonster(mid, f.x, f.y, "champion", { mlvl: mlv });
            if (m) {
              m.r411Champion = true; m.r411Obj = true; m.homeX = f.x; m.homeY = f.y;
              m.name = zc.name || m.name;
              if (saved.champ) { m.dead = true; m.hp = 0; }
                else if (restoredChamp && restoredChamp.defId === m.defId && restoredChamp.hp > 0 && restoredChamp.maxHp > 0) {
                  m.hp = Math.max(1, Math.round(m.maxHp * Math.min(1, restoredChamp.hp / restoredChamp.maxHp)));
                }
              spot = { x: f.x, y: f.y, mon: m };
            }
          }
        }
        if (!spot) { o.open = true; o.why = "nospot"; return; }
        spot.mon.r411Obj = true;
        o.name = spot.mon.name || zc.name || "the champion";
        o.objs.push({ type: "champion", mon: spot.mon, x: spot.mon.x, y: spot.mon.y });
        var extraKind = zc.shrines ? "shrines" : (zc.keys ? "keys" : null), extraN = zc.shrines || zc.keys || 0;
        if (extraKind && extraN > 0) {
          var ep = pickSpread(pool.filter(function (q) { return Math.hypot(q.x - spot.x, q.y - spot.y) >= 10; }), extraN);
          if (ep.length < extraN) ep = pickSpread(pool.slice(1), extraN);
          o.extra = ep.length >= extraN ? extraKind : null;
          if (o.extra) ep.forEach(function (q, i) { addProp(w, o, extraKind, q, i, (saved.idx || {})); });
          o.need = 1 + (o.extra ? extraN : 0);
        }
      } else {
        var n = Math.max(1, zc.count || 2);
        var picks = pickSpread(pool, n);
        if (picks.length < n) { o.open = true; o.why = "nospot"; return; }
        o.need = n;
        var doneIdx = saved.idx || {};
        picks.forEach(function (s, i) { addProp(w, o, zc.kind, s, i, doneIdx); });
      }
      var unusable = false;
      o.objs.forEach(function (ob) { if (ob.type !== "champion" && !repairProp(w, ob, dist)) unusable = true; });
      if (unusable) { o.open = true; o.why = "unreachable"; return; }
      check(w);
    } catch (e) { o.open = true; o.why = "error"; try { console.warn("r411 setup", e); } catch (e2) {} }
  }
  function addProp(w, o, kind, s, i, doneIdx) {
          var f = freeSpot(w, s.x, s.y) || s;
          var prop;
          if (kind === "shrines") prop = { uid: "r411-sh-" + w.id + "-" + i, kind: "shrine", shrineId: "warden_shrine", name: txt("shrineName"), x: f.x, y: f.y, used: !!doneIdx[kind + i], r411: true, r411i: kind + i };
          else prop = { uid: "r411-key-" + w.id + "-" + i, kind: "relic", name: txt("keyName"), line: "", gold: 0, x: f.x, y: f.y, used: !!doneIdx[kind + i], r411: true, r411i: kind + i, r411key: true };
          w.props.push(prop);
          o.objs.push({ type: kind, prop: prop, i: kind + i, x: f.x, y: f.y });
  }

  function objDone(w, ob) {
    if (ob.type === "champion") {
      if (!ob.mon) return true;
      if (ob.mon.dead) return true;
      return false; /* living champion, possibly dormant: still required */
    }
    return !ob.prop || !!ob.prop.used || (w.props || []).indexOf(ob.prop) < 0;
  }
  function progressOf(w) {
    var o = w && w.r411; if (!o) return null;
    var d = 0; o.objs.forEach(function (ob) { if (objDone(w, ob)) d++; });
    return { done: d, need: o.need };
  }
  function check(w) {
    var o = w && w.r411, st = S(), pl = st && st.player;
    if (!o || !pl) return;
    if (o.open) return;
    if (savedDone(pl, w.id) || passed(pl, w.id)) { o.done = true; o.open = true; return; }
    o.objs.forEach(function (ob) { if (ob.type === "champion") recoverChampion(w, ob, pl); });
    var p = progressOf(w);
    if (o.objs.length < o.need) { o.open = true; o.why = "lost"; return; }
    if (p.done >= o.need) {
      o.done = true; o.open = true;
      markDone(pl, w.id);
      try {
        if (st.ui) st.ui.qNote = { text: txt("opened"), until: (st.time || 0) + 3.2, r411: true };
        else st.toasts.push({ text: txt("opened"), t: 3.2, kind: "good" });
      } catch (e) {}
      return;
    }
    // remember partial progress (shrines / keys) per difficulty
    if (o.kind === "champion" && o.objs.some(function (ob) { return ob.type === "champion" && ob.mon && ob.mon.dead; })) {
      var zc2 = rec(pl, true), kc = key(pl, w.id); zc2[kc] = zc2[kc] || {}; zc2[kc].champ = true;
    }
    {
      var z = rec(pl, true), k = key(pl, w.id); z[k] = z[k] || {}; z[k].idx = z[k].idx || {};
      o.objs.forEach(function (ob) { if (ob.type !== "champion" && objDone(w, ob)) z[k].idx[ob.i] = true; });
    }
  }
  function blocked(w) {
    if (!on() || !w || !zcfg(w.id)) return false;
    var st = S(), pl = st && st.player;
    if (!w.r411) { try { setup(w); } catch (e) { return false; } }
    var o = w.r411; if (!o) return false;
    if (!o.open) check(w);
    if (o.open) return false;
    if (pl && (savedDone(pl, w.id) || passed(pl, w.id))) { o.open = true; return false; }
    return true;
  }
  function missingText(w, kind) {
    var o = w.r411, p = progressOf(w) || { done: 0, need: o.need };
    var vars = { name: o.name || "the champion", done: p.done, need: p.need };
    if (o.kind === "champion" && o.extra) {
      var champDead = o.objs.some(function (ob) { return ob.type === "champion" && objDone(w, ob); });
      var left = o.objs.filter(function (ob) { return ob.type === o.extra && !objDone(w, ob); }).length;
      var ex = txt(o.extra + "Short", { left: left });
      if (kind === "Todo") return champDead ? txt(o.extra + "Todo", { done: p.done - 1, need: p.need - 1 }) : txt("champMixTodo", { name: vars.name, extra: ex });
      if (kind === "Shut") return champDead ? txt(o.extra + "Shut", { done: p.done - 1, need: p.need - 1 }) : txt("champMixShut", { name: vars.name, extra: ex });
      return champDead ? txt(o.extra + "Label", { done: p.done - 1, need: p.need - 1 }) : txt("champMixLabel", { name: vars.name });
    }
    return txt(o.kind + kind, vars);
  }
  function nextTarget(w) {
    var o = w && w.r411; if (!o || o.open) return null;
    var st = S(), pl = st.player, best = null, bd = 1e9;
    o.objs.forEach(function (ob) {
      if (objDone(w, ob)) return;
      var x = ob.type === "champion" ? ob.mon.x : ob.prop.x, y = ob.type === "champion" ? ob.mon.y : ob.prop.y;
      var d = Math.hypot(x - pl.x, y - pl.y);
      if (d < bd) { bd = d; best = { x: x, y: y, name: ob.type === "champion" ? (o.name || "Champion") : ob.type === "shrines" ? txt("shrineName") : txt("keyName"), kind: ob.type === "champion" ? "monster" : "prop" }; }
    });
    return best;
  }
  function active(w) { return !!(on() && w && zcfg(w.id) && w.r411 && blocked(w)); }

  // ---- hooks ----

  function isForward(e, w) {
    if (!e || !w || e.town || e.secret || e.back || e.sideArea || e.side === "back" || e.uid === "return") return false;
    if (e.kind !== "gate" && e.kind !== "exit") return false;
    var next = root.ABZones && root.ABZones.nextOf ? root.ABZones.nextOf(w.id) : nextOf(w.id);
    if (!next || (e.to && e.to !== next)) return false;
    if (w.exit) return Math.hypot(e.x - w.exit.x, e.y - w.exit.y) < 1.2;
    return e.uid === "zfwd";
  }
  function guards(w, ob) {
    if (!ob || ob.type !== "shrines" || !ob.prop || ob.prop.used || (ob.wait || 0) >= 3) return false;
    var p = ob.prop;
    return (w.monsters || []).some(function (m) {
      return m && !m.dead && !m.friendly && !m.ally && Math.hypot(m.x - p.x, m.y - p.y) < 3;
    });
  }
  function objectFor(w, e) {
    if (!w || !w.r411 || !e || !e.r411) return null;
    return w.r411.objs.filter(function (ob) { return ob.prop === e; })[0] || null;
  }
  function useObjective(e) {
    var st = S(), w = st && st.world, pl = st && st.player;
    if (!w || !pl || !e || !e.r411) return false;
    syncVisit();
    if (e.used) return true;
    var ob = objectFor(w, e);
    if (!ob) return true;
    if (Math.hypot(pl.x - e.x, pl.y - e.y) > 1.9) { pl.walkTo = { x: e.x, y: e.y }; return true; }
    if (guards(w, ob)) {
      st.ui.qNote = { text: txt("shrineGuarded"), until: (st.time || 0) + 3, r411: true };
      return true;
    }
    e.used = true; pl.walkTo = null;
    var group = w.r411.objs.filter(function (q) { return q.type === ob.type; });
    var count = group.filter(function (q) { return q.prop && q.prop.used; }).length;
    var text = txt(ob.type === "keys" ? "keyFound" : "shrineLit", { done: count, need: group.length });
    if (ob.type === "shrines") {
      var list = (D().content && D().content.shrines) || D().shrines || [];
      var def = list.filter(function (q) { return q && q.id === e.shrineId; })[0];
      if (def) {
        pl.buffs = (pl.buffs || []).filter(function (b) { return !(b && b.id === def.id && b.r411); });
        var normal = pl.buffs.some(function (b) { return b && b.id === def.id && b.remaining > 0; });
        if (!normal) pl.buffs.push({ id: def.id, name: txt("shrineName"), remaining: def.duration, mods: Object.assign({}, def.mods), r411: true });
        try {
          var lines = typeof root.abModLines === "function" ? root.abModLines(def.mods) : [];
          if (Array.isArray(lines)) lines = lines.map(function (l) { return typeof l === "string" ? l : (l && (l.text || l.label)) || ""; }).filter(Boolean).join(", ");
          if (typeof lines === "string" && lines) text += " " + lines.replace(/<[^>]*>/g, "") + " (" + def.duration + " s).";
        } catch (er) {}
      }
    }
    st.ui.qNote = { text: text, until: (st.time || 0) + 3.2, r411: true };
    if (Array.isArray(st.sfx)) st.sfx.push("shrine");
    check(w);
    return true;
  }

  var tries = 0;
  function hook() {
    var Z = root.ABZones;
    if (Z && !Z.__r411) {
      Z.__r411 = true;
      var ow = Z.onWorld, oi = Z.interact, ol = Z.label, otk = Z.tick;
      Z.onWorld = function (w) {
        var r = ow ? ow.apply(Z, arguments) : undefined;
        try { syncVisit(); setup(w || (S() && S().world)); } catch (e) {}
        return r;
      };
      if (otk) Z.tick = function (dt) {
        var r = otk.apply(Z, arguments);
        try {
          var st = S(), w = st && st.world;
          syncVisit();
          if (w && !w.r411 && on() && zcfg(w.id) && st.mode === "play") setup(w);
          if (w && w.r411 && !w.r411.open && zcfg(w.id)) {
            w.r411.objs.forEach(function (ob) {
              if (ob.type === "shrines" && ob.prop && !ob.prop.used) {
                if (Math.hypot(st.player.x - ob.prop.x, st.player.y - ob.prop.y) <= 2.2) ob.wait = (ob.wait || 0) + (dt || 0);
                else ob.wait = 0;
              }
            });
            w.r411T = (w.r411T || 0) + (dt || 0.016);
            if (w.r411T > 0.25) { w.r411T = 0; check(w); }
          }
        } catch (e) {}
        return r;
      };
      Z.interact = function (e) {
        try {
          var st = S(), w = st && st.world;
          if (e && e.r411) return useObjective(e);
          if (isForward(e, w) && blocked(w)) {
            var pl = st.player;
            if (Math.hypot(pl.x - e.x, pl.y - e.y) <= 2.6 || e.kind === "gate") {
              var msg = missingText(w, "Shut");
              if (st.ui) st.ui.qNote = { text: msg, until: (st.time || 0) + 3.5, r411: true };
              else st.toasts.push({ text: msg, t: 3.2, kind: "bad" });
            } else {
              pl.walkTo = { x: e.x, y: e.y }; /* far away: let the hero walk up to it as usual */
            }
            return true;
          }
        } catch (er) {}
        return oi.apply(Z, arguments);
      };
      Z.label = function (e) {
        var l = ol.apply(Z, arguments);
        try {
          var w = S() && S().world;
          if (e && e.r411) {
            if (e.used) return "";
            var ob = objectFor(w, e);
            if (!ob) return "";
            return (e.r411key ? "Take " : "Touch ") + e.name;
          }
          if (l && isForward(e, w) && blocked(w)) return missingText(w, "Label");
        } catch (er) {}
        return l;
      };
    }
    var Q = root.ABQuestUi;
    if (Q && !Q.__r411) {
      Q.__r411 = true;
      var ot = Q.target, om = Q.minimapTarget, oln = Q.line, oh = Q.held;
      function over(base) {
        try {
          var st = S(), w = st && st.world;
          if (w && active(w)) { var t = nextTarget(w); if (t) return t; }
        } catch (e) {}
        return base;
      }
      if (ot) Q.target = function () { return over(ot.apply(Q, arguments)); };
      if (om) Q.minimapTarget = function () { return over(om.apply(Q, arguments)); };
      if (oh) Q.held = function (world) {
        try { var w = world || (S() && S().world); if (w && on() && zcfg(w.id) && w.r411) return false; /* objective zones: the pointer always leads (to the objective, then the exit) */ } catch (e) {}
        return oh.apply(Q, arguments);
      };
      if (oln) Q.line = function (q) {
        var l = oln.apply(Q, arguments);
        try {
          var st = S(), w = st && st.world;
          if (w && active(w) && (!q || q.kind !== "side")) {
            var zd = zoneDef(w.id);
            var need = (q && (q.need || (q.quest && q.quest.need))) || {};
            if (!zd || !need.waypoint || need.waypoint === zd.unlocks) return missingText(w, "Todo");
          }
        } catch (e) {}
        return l;
      };
    }
    var P = root.ABProgress;
    if (P && P.killXp && !P.__r411) {
      P.__r411 = true;
      var ok = P.killXp;
      P.killXp = function (player, mon, kind) {
        var x = ok.apply(P, arguments);
        try {
          var w = S() && S().world, c = cfg();
          if (typeof x === "number" && x > 0 && firstClear(w) && kind !== "rift" && c.xpMul) {
            var zd = zoneDef(w.id), m = c.xpMul[String(zd && zd.act)];
            if (typeof m === "number" && m > 0 && m !== 1) return Math.max(1, Math.round(x * m));
          }
        } catch (e) {}
        return x;
      };
    }
    if (!(Z && Z.__r411 && Q && Q.__r411 && P && P.__r411) && tries++ < 200) setTimeout(hook, 50);
    try {
      var initial = S();
      if (Z && Z.__r411 && initial && initial.mode === "play" && initial.player && initial.world && !initial.world.r411) setup(initial.world);
    } catch (e) {}
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hook); else hook();
  }

  // leaving through the forward exit marks the zone cleared on this difficulty
  if (root.ABBus && root.ABBus.on) {
    try { /* optional */ } catch (e) {}
  }

  root.ABZoneObj = {
    setup: setup, blocked: blocked, check: check, nextTarget: nextTarget, progress: progressOf,
    state: function () { var w = S() && S().world; return w && w.r411 ? { kind: w.r411.kind, need: w.r411.need, open: w.r411.open, done: w.r411.done, why: w.r411.why, name: w.r411.name, objs: w.r411.objs.map(function (ob) { return { type: ob.type, x: ob.type === "champion" ? ob.mon.x : ob.prop.x, y: ob.type === "champion" ? ob.mon.y : ob.prop.y, done: objDone(w, ob), off: +spineDist(w, ob.type === "champion" ? ob.mon.x : ob.prop.x, ob.type === "champion" ? ob.mon.y : ob.prop.y).toFixed(1) }; }) } : null; },
    cfg: cfg, isForward: isForward, firstClear: firstClear
  };
})(typeof window !== "undefined" ? window : self);
