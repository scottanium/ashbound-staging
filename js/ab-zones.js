/* Zone travel (zones branch, v84i): Diablo 2 style doors, waypoints and town portals.
   The main game closure hands its internals in with ABZones.attach({...}) right after window.ASHBOUND is built.
   Settings and every player-facing word are in data/zones.json (ASHBOUND_DATA.zonesCfg).
   Doors: entry door (kind "entry") by a field zone's spawn -> previous zone (you arrive by its far arch);
   far arch / town gate -> next zone only; boss arena: entry back + forward arch sealed until the boss falls. */
(function (root) {
  "use strict";
  var A = null, pendingArrive = null;
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return D().zonesCfg || {}; }
  function T(k, vars) {
    var s = (cfg().text || {})[k] || (k === "nextDifficulty" ? "Enter {difficulty}: {zone}" : k);
    return String(s).replace(/\{(\w+)\}/g, function (_, n) { return vars && vars[n] != null ? vars[n] : ""; });
  }
  function S() { return A && A.state(); }
  function kitOn() {
    var C = root.ASHBOUND_CONFIG || {}, f = (D().forge || {}).testKit || {};
    return C.STAGING === true && f.enabled === true;
  }
  function groundsId() { var g = D().testGrounds || {}; return g.id || "test_grounds"; }
  function groundsZone() { var g = D().testGrounds || {}; return g.zone || null; }
  function syncZoneList() {
    var L = (A && A.zones) || D().zones; if (!L || !L.slice) return L;
    var z = groundsZone(), id = groundsId(), i, idx = -1;
    for (i = 0; i < L.length; i++) if (L[i] && L[i].id === id) { idx = i; break; }
    if (kitOn() && z) { if (idx < 0) L.push(z); }
    else if (idx >= 0) L.splice(idx, 1);
    return L;
  }
  function list() { syncZoneList(); return (A && A.zones) || D().zones || []; }
  function zone(id) { return list().find(function (z) { return z.id === id; }) || null; }
  function zname(id) { var z = zone(id); return z ? z.name : String(id || ""); }
  function actTown(act) { var z = list().find(function (q) { return q.kind === "town" && q.act === act; }); return z ? z.id : "hearthveil"; }
  /* v88p: a rift entered from Test Grounds (or any town, when the kit is on) returns there. Saved on the player so a mid-rift reload still knows. */
  function rememberOrigin() {
    if (!kitOn()) return;
    var st = S(), w = st && st.world, pl = st && st.player;
    if (!pl || !w || w.kind !== "town") return;
    pl.riftOrigin = w.id;
    pl.progress = pl.progress || {};
    pl.progress.riftOrigin = w.id;
  }
  function originId(pl) {
    return (pl && (pl.riftOrigin || (pl.progress && pl.progress.riftOrigin))) || "";
  }
  function inRiftContext() {
    var st = S(); if (!st) return false;
    var w = st.world;
    if (w && w.kind === "rift") return true;
    if (st.mode === "dead" && ((st.ui && st.ui.deathRift) || (w && w.kind === "rift"))) return true;
    return false;
  }
  function riftReturn(fb, bag) {
    var st = S(), pl = (bag && bag.player) || (st && st.player);
    var w = (bag && bag.world) || (st && st.world);
    var fallback = fb == null ? actTown((w && w.act) || (st && st.world && st.world.act) || 4) : fb;
    var rift = (w && w.kind === "rift") || (bag && bag.rift) || inRiftContext();
    if (!kitOn() || !pl || !rift) return fallback;
    var id = originId(pl);
    if (id && zone(id) && zone(id).kind === "town") return id;
    return fallback;
  }

  // previous zone: the zone that unlocks this one, else the act's town (first field zone of an act)
  function prevOf(id) {
    var z = zone(id); if (!z || z.kind === "town") return null;
    var p = list().find(function (q) { return q.unlocks === id; });
    return p ? p.id : actTown(z.act);
  }
  // next zone: field -> unlocks; town -> first non-town zone of the act; boss -> next act's town (last act -> its own town)
  function nextOf(id) {
    var z = zone(id); if (!z) return null;
    if (z.kind === "town") {
      var L = list(), i = L.indexOf(z);
      for (var j = i + 1; j < L.length; j++) if (L[j].act === z.act && L[j].kind !== "town") return L[j].id;
      return null;
    }
    if (z.kind === "boss") {
      var t = list().find(function (q) { return q.kind === "town" && q.act === z.act + 1; });
      return t ? t.id : actTown(z.act);
    }
    return z.unlocks || null;
  }
  function aliveBoss(w) { return (w && w.monsters || []).find(function (m) { return m.boss && !m.dead; }) || null; }
  function walk(w, x, y) { return A.nearest(w, x, y); }

  // ---- world decoration (idempotent; runs on every zone build or save load) ----
  function hasUid(w, uid) { return (w.props || []).some(function (p) { return p.uid === uid; }); }
  /* v94b (Scott Dec 21): the Rift stone stands only in Ashgate on White Ash (the highest difficulty), plus the
     Testing Area (Test Grounds) so rifts can still be tested. On Banked Fire / Kindled, Ashgate's stone becomes the
     plain "Rift Kiln" decor (kind kiln, tap shows its line). Runs on every world entry, so kept towns and old
     snapshots follow the current difficulty. */
  function riftStoneAllowed(w) {
    if (!w) return false;
    if (w.id === groundsId()) return true;
    var pl = S() && S().player, d = (pl && pl.progress && pl.progress.difficulty) || "normal";
    return w.id === "ashgate" && d === "whiteash";
  }
  function gateRiftStone(w) {
    if (!w || !Array.isArray(w.props) || w.id === groundsId()) return;
    var allow = riftStoneAllowed(w);
    var layout = (D().townLayout || {})[w.id];
    w.props.forEach(function (q) {
      if (!q) return;
      /* r408: move the old kiln / Rift stone out from behind the southern stalls in kept and saved towns too. */
      if (layout && layout.kiln && (w.id === "ashgate" || w.id === "brinehollow" || w.id === "vesper_orchard") &&
          (q.uid === "rift" || q.uid === "kiln") && q.x === 12.8 && q.y === 13.9) {
        q.x = layout.kiln[0]; q.y = layout.kiln[1];
      }
      if (!allow && q.kind === "rift" && (q.uid === "rift" || q.riftStoneGated)) {
        q.kind = "kiln"; q.riftStoneGated = true;
        if (q.riftStoneName == null) q.riftStoneName = q.name;
        q.name = "Rift Kiln";
      } else if (allow && q.kind === "kiln" && q.riftStoneGated) {
        q.kind = "rift"; if (q.riftStoneName != null) q.name = q.riftStoneName;
      }
    });
  }
  /* v94b (Scott Dec 21): a Test Grounds saved with an older layout keeps its old prop spots; move the known stations / NPCs
     to the current data/test-grounds.json layout on every entry (idempotent). */
  function relayoutGrounds(w) {
    if (!w || w.id !== groundsId() || !Array.isArray(w.props)) return;
    var G = D().testGrounds || {}, L = G.layout || {}, folk = {};
    (((G.town || {}).people) || []).forEach(function (c) { if (c && c.uid) folk[c.uid] = c.folk || c.role; });
    if (!L.bench) w.props = w.props.filter(function (q) { return !(q && (q.uid === "bench" || q.kind === "bench")); });
    var put = function (q, xy) { if (q && xy && xy.length >= 2) { q.x = xy[0]; q.y = xy[1]; } };
    w.props.forEach(function (q) {
      if (!q) return;
      if (q.uid === "stash") put(q, L.stash);
      else if (q.uid === "bench" && L.bench) put(q, L.bench);
      else if (q.uid === "fountain") put(q, L.fountain);
      else if (q.uid === "rift") put(q, L.kiln);
      else if (q.uid === "zwp") put(q, G.townSpot);
      else if (q.kind === "npc" && L.npc) put(q, L.npc[q.uid] || L.npc[folk[q.uid]] || L.npc[q.role]);
    });
    if (L.spawn && L.spawn.length >= 2 && w.spawn) { w.spawn.x = L.spawn[0]; w.spawn.y = L.spawn[1]; }
  }
  /* v95h (Scott t2483u): caves and side entrances sit beside the walkways. Only placement changes. */
  var EP_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  function epSolid(w, x, y) {
    if (x < 0 || y < 0 || x >= w.w || y >= w.h) return true;
    var t = w.tiles[y * w.w + x];
    return t === 1 || t === 2 || t === 3 || t === 4 || t === 7;
  }
  function isSideEntrance(p) {
    return !!p && !p.town && (p.kind === "entry" || p.uid === "secret-door");
  }
  function entranceRect(p) {
    if (p.sideEntrance) return { x0: p.x - 1, y0: p.y - 1, x1: p.x + 1, y1: p.y + 1 };
    return { x0: p.x - 0.7, y0: p.y - 0.4, x1: p.x + 0.7, y1: p.y + 0.4 };
  }
  function epOverlap(a, b, pad) {
    pad = pad || 0;
    return a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad;
  }
  function epHits(w, mask, r) {
    if (r.x0 < 0 || r.y0 < 0 || r.x1 > w.w || r.y1 > w.h) return true;
    for (var y = Math.floor(r.y0); y < Math.ceil(r.y1); y++)
      for (var x = Math.floor(r.x0); x < Math.ceil(r.x1); x++)
        if (mask[y * w.w + x]) return true;
    return false;
  }
  function epReach(w) {
    var W0 = w.w, H0 = w.h, seen = new Uint8Array(W0 * H0);
    if (!w.spawn) return seen;
    var sx = Math.floor(w.spawn.x), sy = Math.floor(w.spawn.y);
    if (sx < 0 || sy < 0 || sx >= W0 || sy >= H0) return seen;
    var q = [sy * W0 + sx]; seen[q[0]] = 1;
    for (var h = 0; h < q.length; h++) {
      var c = q[h], x = c % W0, y = (c - x) / W0;
      for (var k = 0; k < 4; k++) {
        var nx = x + EP_DIRS[k][0], ny = y + EP_DIRS[k][1], n = ny * W0 + nx;
        if (epSolid(w, nx, ny) || seen[n]) continue;
        seen[n] = 1; q.push(n);
      }
    }
    return seen;
  }
  function walkMask(w) {
    var W0 = w.w, H0 = w.h, mask = new Uint8Array(W0 * H0);
    function put(x, y) {
      x = Math.floor(x); y = Math.floor(y);
      if (x >= 0 && y >= 0 && x < W0 && y < H0) mask[y * W0 + x] = 1;
    }
    function line(a, b) {
      var n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 4));
      for (var i = 0; i <= n; i++) put(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n);
    }
    for (var i = 0; i < W0 * H0; i++) {
      if ((w.road && w.road[i] === 0) || (w._branchWalk && w._branchWalk[i]) || w.tiles[i] === 6) mask[i] = 1;
    }
    var sp = w.roadSpine;
    if (sp && sp.length) {
      put(sp[0].x, sp[0].y);
      for (var j = 1; j < sp.length; j++) line(sp[j - 1], sp[j]);
      if (w.spawn) line(w.spawn, sp[0]);
      var terminal = (w.props || []).find(function (p) { return p && p.kind === "exit" && !p.town && !p.sideEntrance; });
      if (terminal) line(sp[sp.length - 1], terminal);
      else if (w.exit) line(sp[sp.length - 1], w.exit);
    } else if (w.spawn) {
      // Fixed arenas: protect the route from the back entrance through the start to the forward arch.
      var forward = (w.props || []).find(function (p) { return p && p.kind === "exit" && !p.town; });
      var end = forward || w.exit;
      if (end) line(w.spawn, end);
      if (w.kind === "boss") line({ x: w.w / 2, y: w.h - 3 }, w.spawn);
    }
    (w.ravines || []).forEach(function (rv) {
      for (var y = Math.max(0, Math.floor(rv.y - (rv.halfL || 9.2))); y < Math.min(H0, Math.ceil(rv.y + (rv.halfL || 9.2))); y++)
        for (var x = Math.max(0, Math.floor(rv.x - (rv.halfW || 2.1))); x < Math.min(W0, Math.ceil(rv.x + (rv.halfW || 2.1))); x++)
          put(x, y);
    });
    return mask;
  }
  function epCaveBoxes(w) {
    var ed = w._elevData, out = [];
    if (ed) {
      (ed.caves || []).forEach(function (c) { out.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 + 2 }); });
      (ed.plateaus || []).forEach(function (c) { out.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.ry1 != null ? c.ry1 + 1 : c.y1 }); });
    }
    return out;
  }
  function epApproach(w, seen, r, caves) {
    // Two clear tiles leading straight out of the doorway.
    var sides = [[0, 1], [1, 0], [-1, 0], [0, -1]];
    for (var k = 0; k < sides.length; k++) {
      var dx = sides[k][0], dy = sides[k][1];
      for (var lane = 0; lane < 2; lane++) {
        var x = dx > 0 ? r.x1 : dx < 0 ? r.x0 - 1 : r.x0 + lane;
        var y = dy > 0 ? r.y1 : dy < 0 ? r.y0 - 1 : r.y0 + lane;
        var x2 = x + dx, y2 = y + dy;
        if (epSolid(w, x, y) || epSolid(w, x2, y2)) continue;
        if (!seen[y * w.w + x] || !seen[y2 * w.w + x2]) continue;
        var apr = { x0: Math.min(x, x2), y0: Math.min(y, y2), x1: Math.max(x, x2) + 1, y1: Math.max(y, y2) + 1 };
        if (caves.some(function (c) { return epOverlap(apr, c); })) continue;
        return { x: x + .5, y: y + .5 };
      }
    }
    return null;
  }
  function epClear(w, r) {
    for (var y = r.y0; y < r.y1; y++) for (var x = r.x0; x < r.x1; x++) {
      if (epSolid(w, x, y)) w.tiles[y * w.w + x] = 0;
      if (w.kind === "wild") {
        for (var k = 0; k < 4; k++) {
          var nx = x + EP_DIRS[k][0], ny = y + EP_DIRS[k][1];
          if (nx > 0 && ny > 0 && nx < w.w - 1 && ny < w.h - 1 && w.tiles[ny * w.w + nx] === 1)
            w.tiles[ny * w.w + nx] = 3;
        }
      }
    }
  }
  function placeSideEntrances(w) {
    if (!w || !w.props || !w.tiles || !w.spawn) return;
    var z = zone(w.id);
    if (!z || w.kind === "town" || z.kind === "town" || w.kind === "rift" || w.riftRun || w.id === groundsId()) return;
    var doors = w.props.filter(isSideEntrance);
    if (!doors.length) return;
    if (root.ABElevation && root.ABElevation.ensure) root.ABElevation.ensure(w);
    var mask = walkMask(w), seen = epReach(w), caves = epCaveBoxes(w);

    doors.forEach(function (p) {
      if (p.sideEntrance) {
        var oldR = entranceRect(p);
        if (!epHits(w, mask, oldR) && !caves.some(function (c) { return epOverlap(oldR, c); }) && epApproach(w, seen, oldR, caves)) {
          var safe = true;
          for (var yy = oldR.y0; yy < oldR.y1; yy++) for (var xx = oldR.x0; xx < oldR.x1; xx++) {
            var tv = w.tiles[yy * w.w + xx];
            if (tv === 4 || tv === 5 || tv === 7 || (!epSolid(w, xx, yy) && !seen[yy * w.w + xx])) safe = false;
          }
          if (safe) { epClear(w, oldR); seen = epReach(w); return; }
        }
      }
      var origin = p.sideFrom ? { x: p.sideFrom[0], y: p.sideFrom[1] } : { x: p.x, y: p.y };
      var heart = p.uid === "secret-door" ? w.props.find(function (q) { return q && q.uid === "secret-heart"; }) : null;
      var best = null;
      // Search nearby first; expand only if the nearby terrain has no valid side area.
      var ranges = [10, Math.max(w.w, w.h)];
      for (var pass = 0; pass < ranges.length && !best; pass++) {
        var range = ranges[pass];
        var minX = Math.max(1, Math.floor(origin.x) - range), maxX = Math.min(w.w - 1, Math.ceil(origin.x) + range);
        var minY = Math.max(1, Math.floor(origin.y) - range), maxY = Math.min(w.h - 1, Math.ceil(origin.y) + range);
        for (var y = minY + 1; y < maxY; y++) {
          for (var x = minX + 1; x < maxX; x++) {
            var dist = Math.hypot(x - origin.x, y - origin.y);
            if (best && dist >= best.score) continue;
            var r = { x0: x - 1, y0: y - 1, x1: x + 1, y1: y + 1 };
            if (epHits(w, mask, r)) continue;
            if (caves.some(function (c) { return epOverlap(r, c, .5); })) continue;
            var cleared = 0, bad = false;
            for (var fy = r.y0; fy < r.y1 && !bad; fy++) for (var fx = r.x0; fx < r.x1; fx++) {
              var idx = fy * w.w + fx, t = w.tiles[idx];
              if (t === 4 || t === 5 || t === 7) { bad = true; break; }
              if (epSolid(w, fx, fy)) cleared++;
              else if (!seen[idx]) { bad = true; break; }
            }
            if (bad) continue;
            if (!epApproach(w, seen, r, caves)) continue;
            for (var pi = 0; pi < w.props.length; pi++) {
              var op = w.props[pi];
              if (!op || op === p || op.x == null || op.y == null) continue;
              if (op.sideEntrance) {
                if (epOverlap(r, entranceRect(op), 1)) { bad = true; break; }
              } else if (op.x > r.x0 - .65 && op.x < r.x1 + .65 && op.y > r.y0 - .65 && op.y < r.y1 + .65) {
                bad = true; break;
              }
            }
            if (bad) continue;
            // Keep the back door from sitting on the hero's starting tile.
            if (w.spawn.x >= r.x0 && w.spawn.x <= r.x1 && w.spawn.y >= r.y0 && w.spawn.y <= r.y1) continue;
            var edge = epSolid(w, x - 1, r.y0 - 1) || epSolid(w, x, r.y0 - 1) ||
                       epSolid(w, r.x0 - 1, y - 1) || epSolid(w, r.x1, y - 1);
            var score = dist + cleared * .45 + (edge ? 0 : 1.2);
            if (heart) score += Math.hypot(x - heart.x, y - heart.y) * .35;
            if (!best || score < best.score) best = { x: x, y: y, r: r, score: score };
          }
        }
      }
      if (!best) return;
      epClear(w, best.r);
      p.sideFrom = [origin.x, origin.y];
      p.sideEntrance = true;
      p.x = best.x; p.y = best.y;
      seen = epReach(w);
    });
  }

  function decorate(w) {
    decorateWorld(w);
    placeSideEntrances(w);
  }
  function decorateWorld(w) {
    if (!w || !w.props) return;
    try { gateRiftStone(w); } catch (e) {}
    try { relayoutGrounds(w); } catch (e) {}
    var z = zone(w.id);
    if (w.kind === "rift" || !z) return;
    if (z.kind !== "boss") addWaypoint(w, z);
    if (z.kind === "town") syncTownPortal(w);
    if (z.kind === "wild" || z.kind === "dungeon") {
      var pv = prevOf(z.id);
      if (pv && !hasUid(w, "zentry") && w.spawn) {
        var off = cfg().entryOffset || [-1.4, 1.2], q = walk(w, w.spawn.x + off[0], w.spawn.y + off[1]);
        w.props.push({ uid: "zentry", kind: "entry", to: pv, name: zname(pv), x: q.x, y: q.y });
      }
    } else if (z.kind === "boss") {
      var ret = w.props.find(function (p) { return p.uid === "return" && p.kind === "exit"; });
      if (ret) { ret.kind = "entry"; ret.uid = "zentry"; ret.town = false; ret.to = prevOf(z.id); ret.name = zname(ret.to); }
      if (!hasUid(w, "zfwd")) {
        var nx = nextOf(z.id), f = walk(w, w.w / 2, 3.4);
        w.props.push({ uid: "zfwd", kind: "exit", bossGate: true, to: nx, name: zname(nx), x: f.x, y: f.y });
      }
      var fwd = w.props.find(function (p) { return p.uid === "zfwd"; }), nd = nextDifficulty(w);
      if (fwd && nd) fwd.name = nd.name + " · " + zname("hearthveil");
    }
  }
  function arrive(w, side) {
    var st = S(), pl = st.player; if (!pl || !w) return;
    if (side && typeof side === "object") {
      var qa = walk(w, side.x, side.y); pl.x = qa.x; pl.y = qa.y;
      // spawnspread: back through a town portal, the landing spot is kept clear (data/spawns.json portalSafe)
      if (side.portal && window.ABSpawns) { var sc = (window.ASHBOUND_DATA || {}).spawns; if (sc && sc.enabled !== false) ABSpawns.clearAround(w, pl.x, pl.y, sc.portalSafe || 4.5, function (x, y) { return A.solid(w, x, y); }); }
      return;
    }
    if (side === "tp") {
      var tpp = (w.props || []).find(function (p) { return p.uid === "ztp"; });
      if (tpp) { var q1 = walk(w, tpp.x - .9, tpp.y + 1.1); pl.x = q1.x; pl.y = q1.y; spawnSafe(w, true); }
      return;
    }
    if (side === "wp") {
      var wp = (w.props || []).find(function (p) { return p.uid === "zwp"; });
      if (wp) { var q0 = walk(w, wp.x + .2, wp.y + 1.3); pl.x = q0.x; pl.y = q0.y; spawnSafe(w, false); }
      return;
    }
    if (side !== "back") return;
    var tgt = (w.props || []).find(function (p) { return p.kind === "gate" || (p.kind === "exit" && !p.town); }) || w.exit;
    if (!tgt || !w.spawn) return;
    var dx = w.spawn.x - tgt.x, dy = w.spawn.y - tgt.y, d = Math.hypot(dx, dy) || 1, k = cfg().arriveBackStep || 1.6;
    var q = walk(w, tgt.x + dx / d * k, tgt.y + dy / d * k);
    pl.x = q.x; pl.y = q.y;
  }
  function spawnSafe(w, portal) { // spawnspread: no fight on arrival at the entry, waypoint or a town portal
    if (window.ABSpawns && w) ABSpawns.safeProps(w, function (x, y) { return A.solid(w, x, y); }, portal);
  }

  // ---- TTPC-315: zone-load kickback guard + reachable monster spawns ----
  var ARRIVE_GRACE_S = 1.0, ARRIVE_CLEAR = 3.4, arriveDt = 0, arriveArmed = true, arriveWorld = null, arriveLeft = false, pendingReach = null;
  function doorsOf(w) { return (w && w.props || []).filter(function (q) { return q && (q.kind === "entry" || q.kind === "exit" || q.kind === "gate"); }); }
  function pBlocked(w, x, y, rad) {
    try { if (window.ASHBOUND && ASHBOUND.colBlocked && S() && S().world === w) return !!ASHBOUND.colBlocked(x, y, rad || 0.34); } catch (e) {}
    return A && A.solid ? !!A.solid(w, x, y) : false;
  }
  function doorDist(w, x, y) { var m = 1e9; doorsOf(w).forEach(function (q) { m = Math.min(m, Math.hypot(q.x - x, q.y - y)); }); return m; }
  function clearArrival(w) {
    var st = S(), pl = st && st.player; if (!pl || !w || !w.props) return;
    pl.walkTo = null; pl.vx = 0; pl.vy = 0;
    if (!doorsOf(w).length) return;
    if (doorDist(w, pl.x, pl.y) >= ARRIVE_CLEAR) return;
    var best = null, nd = doorsOf(w).slice().sort(function (a, b) { return Math.hypot(a.x - pl.x, a.y - pl.y) - Math.hypot(b.x - pl.x, b.y - pl.y); })[0];
    var baseAng = Math.atan2(pl.y - nd.y, pl.x - nd.x);
    for (var r = 0.4; r <= 9 && !best; r += 0.4) {
      for (var a = 0; a < 32; a++) {
        var off = (a % 2 ? 1 : -1) * Math.ceil(a / 2) * (Math.PI / 16);
        var ang = baseAng + off;
        var x = pl.x + Math.cos(ang) * r, y = pl.y + Math.sin(ang) * r;
        if (x < 1.5 || y < 1.5 || x > w.w - 1.5 || y > w.h - 1.5) continue;
        if (pBlocked(w, x, y) || pBlocked(w, x + 0.3, y) || pBlocked(w, x - 0.3, y) || pBlocked(w, x, y + 0.3) || pBlocked(w, x, y - 0.3)) continue;
        if (doorDist(w, x, y) < ARRIVE_CLEAR) continue;
        best = { x: x, y: y }; break;
      }
    }
    if (best) { pl.x = best.x; pl.y = best.y; pl.vx = 0; pl.vy = 0; }
  }
  function markArrival(w) { arriveDt = 0; arriveArmed = false; arriveWorld = w; arriveLeft = doorDist(w, S().player.x, S().player.y) > 2.3; }
  function doorLocked(w) {
    if (arriveArmed || arriveWorld !== w) return false;
    var pl = S().player;
    var outside = doorDist(w, pl.x, pl.y) > 2.3;
    if (outside) arriveLeft = true;
    if (arriveDt >= ARRIVE_GRACE_S && arriveLeft) { arriveArmed = true; return false; }
    return true;
  }
  function reachableFix(w) {
    if (window.ABMonGuard) {
      if (!(window.ASHBOUND && ASHBOUND.colBlocked) || !w || S().world !== w) return 0;
      var dummies = w.monsters || [];
      // Preserve the existing zone-load correction for training dummies and other exempt entities.
      if (w.kind !== "town" && !dummies.some(function (m) { return m && !m.dead && (m.dummy || m.friendly || m.hireling); })) return window.ABMonGuard.load(w);
      return window.ABMonGuard.load(w) + reachableFixLegacyExempt(w);
    }
    return reachableFixOriginal(w);
  }
  function reachableFixLegacyExempt(w) { return reachableFixOriginal(w, true); }
  function reachableFixOriginal(w, onlyExempt) {
    var ms = w && w.monsters; if (!ms || !ms.length || !w.spawn) return 0;
    if (!(window.ASHBOUND && ASHBOUND.colBlocked) || S().world !== w) return 0;
    var W = w.w, Hh = w.h, ok = new Uint8Array(W * Hh), seen = new Uint8Array(W * Hh);
    for (var y = 0; y < Hh; y++) for (var x = 0; x < W; x++) ok[y * W + x] = pBlocked(w, x + 0.5, y + 0.5) ? 0 : 1;
    var sx = Math.floor(w.spawn.x), sy = Math.floor(w.spawn.y);
    if (!ok[sy * W + sx]) {
      var f = false;
      for (var rr = 1; rr < 8 && !f; rr++) for (var dy = -rr; dy <= rr && !f; dy++) for (var dx = -rr; dx <= rr && !f; dx++) {
        var nx = sx + dx, ny = sy + dy; if (nx >= 0 && ny >= 0 && nx < W && ny < Hh && ok[ny * W + nx]) { sx = nx; sy = ny; f = true; }
      }
    }
    var q = [sy * W + sx]; seen[q[0]] = 1;
    for (var h = 0; h < q.length; h++) {
      var c = q[h], cx = c % W, cy = (c - cx) / W;
      var nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var k = 0; k < 4; k++) {
        var ax = cx + nb[k][0], ay = cy + nb[k][1];
        if (ax < 0 || ay < 0 || ax >= W || ay >= Hh) continue;
        var j = ay * W + ax; if (seen[j] || !ok[j]) continue; seen[j] = 1; q.push(j);
      }
    }
    var moved = 0;
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i]; if (!m) continue;
      if (onlyExempt && !(m.dummy || m.friendly || m.hireling)) continue;
      var mx = Math.floor(m.x), my = Math.floor(m.y);
      var mrad = Math.max(0.34, m.radius || 0.34);
      var good = mx >= 0 && my >= 0 && mx < W && my < Hh && seen[my * W + mx] && !pBlocked(w, m.x, m.y, mrad);
      if (good) continue;
      var spot = null;
      for (var r2 = 1; r2 < 18 && !spot; r2++) {
        for (var b = 0; b < 24 && !spot; b++) {
          var an = b / 24 * Math.PI * 2, tx = Math.floor(m.x + Math.cos(an) * r2), ty = Math.floor(m.y + Math.sin(an) * r2);
          if (tx < 1 || ty < 1 || tx >= W - 1 || ty >= Hh - 1) continue;
          if (seen[ty * W + tx] && !pBlocked(w, tx + 0.5, ty + 0.5, mrad)) spot = { x: tx + 0.5, y: ty + 0.5 };
        }
      }
      if (!spot && q.length) {
        var bestD = 1e9;
        for (var qi = 0; qi < q.length; qi++) {
          var qc = q[qi], qx = (qc % W) + 0.5, qy = Math.floor(qc / W) + 0.5;
          var qd = Math.hypot(qx - m.x, qy - m.y);
          if (qd < bestD) { bestD = qd; spot = { x: qx, y: qy }; }
        }
      }
      if (spot) { m.x = spot.x; m.y = spot.y; if (m.homeX != null) { m.homeX = m.x; m.homeY = m.y; } moved++; }
    }
    return moved;
  }
  function onWorld(w, fresh) {
    decorate(w);
    if (fresh) spawnSafe(w, false);
    var z = w && zone(w.id);
    if (z && z.kind === "town" && S().player && typeof pcfg().scrolls === "number") S().player.tpScrolls = Math.max(S().player.tpScrolls || 0, pcfg().scrolls);
    if (z && z.kind === "town" && isWpZone(z.id) && S().player) { ensure(S().player); if (!found(z.id)) discover(z.id, true); }
    if (pendingArrive) { arrive(w, pendingArrive); pendingArrive = null; }
    try { clearArrival(w); markArrival(w); } catch (eA) {}
    try { if (window.ASHBOUND && ASHBOUND.colBlocked && S().world === w) reachableFix(w); else pendingReach = w; } catch (eR) {}
  }


  // ---- waypoints ----
  function wcfg() { return cfg().waypoints || {}; }
  function isWpZone(id) {
    if (id === groundsId()) return kitOn();
    var W = wcfg(); if ((W.towns || []).indexOf(id) >= 0) return true;
    var Z = W.zones || {}; for (var k in Z) if ((Z[k] || []).indexOf(id) >= 0) return true; return false;
  }
  function wpZones() { return list().filter(function (z) { return isWpZone(z.id); }); }
  // fill-missing: a hero with no waypoint record gets every waypoint zone (and town) they have already reached
  function ensure(pl) {
    if (!pl || !pl.progress) return null;
    var pr = pl.progress;
    if (!pr.wps || typeof pr.wps !== "object") {
      pr.wps = {};
      var reached = pr.waypoints || {};
      for (var k in reached) if (reached[k] && isWpZone(k)) pr.wps[k] = true;
      pr.wps.hearthveil = true;
    }
    grantGrounds(pl);
    return pr.wps;
  }
  function grantGrounds(pl) {
    if (!pl) return false;
    pl.progress = pl.progress || {};
    if (!pl.progress.wps || typeof pl.progress.wps !== "object") {
      /* ensure() fills wps; avoid recursion by only filling if missing when called from ensure (wps exists) */
    }
    if (!kitOn()) return false;
    var id = groundsId();
    if (!pl.progress.wps || typeof pl.progress.wps !== "object") pl.progress.wps = {};
    pl.progress.waypoints = pl.progress.waypoints || {};
    if (pl.progress.wps[id] && pl.progress.waypoints[id]) return false;
    pl.progress.wps[id] = true;
    pl.progress.waypoints[id] = true;
    return true;
  }
  function migrateSave(dto) { if (dto && dto.player) { syncZoneList(); ensure(dto.player); } return dto; }
  function clearOf(w, x, y, r) {
    if (A.solid(w, x, y)) return false;
    for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) if (A.solid(w, x + dx * .6, y + dy * .6)) return false;
    return !(w.props || []).some(function (p) { return p.kind !== "fence" && Math.hypot(p.x - x, p.y - y) < r; });
  }
  function townSpot(w) {
    var g = D().testGrounds;
    if (w && g && w.id === groundsId() && g.townSpot) return walk(w, g.townSpot[0], g.townSpot[1]);
    var o = (wcfg().townSpot || {})[w.id]; if (o) return walk(w, o[0], o[1]);
    var sp = w.spawn || { x: w.w / 2, y: w.h / 2 }, best = null;
    for (var r = 2.4; r <= 6 && !best; r += .6) for (var a = 0; a < 16 && !best; a++) {
      var ang = -Math.PI / 2 + Math.PI * 2 * a / 16, x = sp.x + Math.cos(ang) * r * 1.2, y = sp.y + Math.sin(ang) * r;
      if (x > 1.5 && y > 1.5 && x < w.w - 1.5 && y < w.h - 1.5 && clearOf(w, x, y, 1.6)) best = { x: x, y: y };
    }
    return best || walk(w, sp.x + 2.4, sp.y);
  }
  function fieldSpot(w) {
    var a = w.roadSpine, k = wcfg().alongRoad || 6.5;
    if (a && a.length) {
      var s = 0, pv = a[0];
      for (var i = 0; i < a.length; i++) { s += Math.hypot(a[i].x - pv.x, a[i].y - pv.y); pv = a[i]; if (s >= k) break; }
      var c = [[1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4], [0, 0]];
      for (var j = 0; j < c.length; j++) if (clearOf(w, pv.x + c[j][0], pv.y + c[j][1], 1.2)) return { x: pv.x + c[j][0], y: pv.y + c[j][1] };
    }
    var sp = w.spawn; return walk(w, sp.x + 2.6, sp.y - 2.6);
  }
  function addWaypoint(w, z) {
    if (!isWpZone(z.id) || hasUid(w, "zwp")) return;
    var q = z.kind === "town" ? townSpot(w) : fieldSpot(w);
    w.props.push({ uid: "zwp", kind: "waypoint", zone: z.id, name: z.name, x: q.x, y: q.y, radius: .3, showName: z.id === groundsId() });
  }
  function found(id) { var st = S(); var m = ensure(st && st.player); return !!(m && m[id]); }
  function discover(id, quiet) {
    var st = S(), m = ensure(st.player); if (!m || m[id]) return false;
    m[id] = true; if (!quiet) { A.toast(T("wpFound", { zone: zname(id) }), "good"); A.sfx("shrine"); }
    A.save(); A.refresh(); return true;
  }
  var rxLastPlayer = null, rxLastWorld = null, rxLastMode = null;
  function tick(dt) {
    var st = S();
    if (st && window.ABRiftExit && ABRiftExit.worldEntered && (st.player !== rxLastPlayer || st.world !== rxLastWorld || st.mode !== rxLastMode)) {
      rxLastPlayer = st.player; rxLastWorld = st.world; rxLastMode = st.mode;
      ABRiftExit.worldEntered();
    } if (!A || !st || st.mode !== "play" || !st.world || !st.player) return;
    portalTick();
    try { if (pendingReach && S().world === pendingReach) { var pw = pendingReach; pendingReach = null; reachableFix(pw); } } catch (eP) {}
    try { if (!arriveArmed && S().world === arriveWorld && S().player) { arriveDt += Math.min(dt || 0.016, 0.05); if (doorDist(S().world, S().player.x, S().player.y) > 2.3) arriveLeft = true; if (arriveDt >= ARRIVE_GRACE_S && arriveLeft) arriveArmed = true; } } catch (eT) {}
    var w = st.world, wp = (w.props || []).find(function (p) { return p.uid === "zwp"; });
    if (wp && !found(wp.zone) && Math.hypot(st.player.x - wp.x, st.player.y - wp.y) < (wcfg().discoverRadius || 2.2)) discover(wp.zone);
  }
  function panelHtml() {
    var st = S(), pl = st.player, m = ensure(pl) || {}, here = st.world && st.world.id, E = A.esc;
    var diff = (pl.progress && pl.progress.difficulty) || "normal", out = [];
    out.push('<div class="abz-wp-panel">');
    out.push('<p class="small muted abz-intro">' + E(T("wpIntro")) + '</p>');
    out.push('<div class="row abz-diff"><span class="small muted">' + E(T("difficulty")) + '</span>' + (A.difficulties || []).map(function (d) {
      return '<button class="btn slim le-btn ' + (diff === d.id ? "primary" : "") + '" data-act="difficulty" data-tier="' + E(d.id) + '">' + E(d.name) + '</button>';
    }).join("") + '</div>');
    syncZoneList();
    var tes = wpZones().filter(function (z) { return z.testKitOnly || z.id === groundsId(); });
    var rest = wpZones().filter(function (z) { return tes.indexOf(z) < 0; });
    var tesFound = tes.filter(function (z) { return m[z.id]; });
    if (tesFound.length) {
      var label = ((D().testGrounds || {}).text || {}).wpGroup || "Test";
      out.push('<h3 class="abz-act">' + E(label) + '</h3><div class="abz-wp-grid">');
      tesFound.forEach(function (z) {
        var h = z.id === here;
        out.push('<button class="btn le-btn abz-wp' + (h ? " primary is-here" : "") + '" data-act="travel" data-zone="' + E(z.id) + '"' + (h ? " disabled" : "") + '>' +
          '<span class="abz-ico town"></span><span class="abz-name">' + E(z.name) + '</span>' +
          '<span class="abz-tag">' + E(h ? T("wpHere") : T("wpGo")) + '</span></button>');
      });
      out.push("</div>");
    }
    var acts = {}; rest.forEach(function (z) { (acts[z.act] = acts[z.act] || []).push(z); });
    Object.keys(acts).sort().forEach(function (n) {
      var zs = acts[n].filter(function (z) { return m[z.id]; });
      if (!zs.length) return;
      out.push('<h3 class="abz-act">' + E(T("act", { n: n })) + '</h3><div class="abz-wp-grid">');
      zs.forEach(function (z) {
        var h = z.id === here;
        out.push('<button class="btn le-btn abz-wp' + (h ? " primary is-here" : "") + '" data-act="travel" data-zone="' + E(z.id) + '"' + (h ? " disabled" : "") + '>' +
          '<span class="abz-ico' + (z.kind === "town" ? " town" : "") + '"></span><span class="abz-name">' + E(z.name) + (window.ABOverlevelXp && ABOverlevelXp.waypoint(pl,z) ? '<small class="abz-xp" style="display:block;font-size:11px;opacity:.8">' + E(ABOverlevelXp.waypoint(pl,z).replace(/^\s*\xB7\s*/, '')) + '</small>' : '') + '</span>' +
          '<span class="abz-tag">' + E(h ? T("wpHere") : T("wpGo")) + '</span></button>');
      });
      out.push('</div>');
    });
    out.push('</div>');
    return out.join("");
  }
  function wpTravel(id) {
    var st = S();
    if (!zone(id)) return { toast: T("wpShut"), kind: "bad" };
    if (!found(id)) return { toast: T("wpShut"), kind: "bad" };
    if (st.world && st.world.id === id) return { toast: T("wpAlready") };
    go(id, "wp");
    return { touch: false };
  }


  // ---- town portal ----
  function pcfg() { return cfg().townPortal || {}; }
  function zact(w) { var z = w && zone(w.id); return (z && z.act) || (w && w.act) || 1; }
  function ensureScrolls(pl) { var n = pcfg().scrolls; if (typeof n === "number" && typeof pl.tpScrolls !== "number") pl.tpScrolls = n; }
  function castPortal() {
    var st = S(), w = st.world, pl = st.player, c = pcfg();
    if (!w || !pl) return { save: false };
    if (w.kind === "town") return { toast: T("tpTown") };
    if (w.kind === "rift") {
      if (kitOn()) {
        var dest = riftReturn("hearthveil");
        A.closePanel();
        pl.channel = { name: "Returning to " + zname(dest), t: 2.3, max: 2.3, kind: "town", keepOnHit: false, x0: pl.x, y0: pl.y };
        return { toast: "Hold still. A hit will cancel the return to town.", touch: false };
      }
      return { toast: T("tpRift"), kind: "bad" };
    }
    if (!zone(w.id)) return { toast: T("tpRift"), kind: "bad" };
    if (c.cooldown && pl.tpReadyAt && st.time < pl.tpReadyAt) return { toast: T("tpCooldown"), kind: "bad" };
    ensureScrolls(pl);
    if (typeof c.scrolls === "number" && pl.tpScrolls <= 0) return { toast: T("tpNoScroll"), kind: "bad" };
    A.closePanel();
    var t = Math.max(.05, +c.castTime || .9);
    pl.channel = { name: T("tpCast"), t: t, max: t, kind: "tportal", keepOnHit: !c.interruptOnHit, x0: pl.x, y0: pl.y };
    w.props = w.props.filter(function (p) { return p.uid !== "ztpc"; });
    var off0 = c.fieldOffset || [1.2, -.6], q0 = walk(w, pl.x + off0[0], pl.y + off0[1]);
    w.props.push({ uid: "ztpc", kind: "tportal", side: "cast", x: q0.x, y: q0.y, born: st.time, castT: t, radius: .1 });
    A.sfx("story");
    return { touch: false };
  }
  function portalDone() {
    var st = S(), w = st.world, pl = st.player, c = pcfg(); if (!w || !pl || w.kind === "town") return;
    if (typeof c.scrolls === "number") { ensureScrolls(pl); pl.tpScrolls = Math.max(0, pl.tpScrolls - 1); }
    if (c.cooldown) pl.tpReadyAt = st.time + c.cooldown;
    var pre = w.props.find(function (p) { return p.uid === "ztpc"; });
    w.props = w.props.filter(function (p) { return p.uid !== "ztp" && p.uid !== "ztpc"; });
    var off = c.fieldOffset || [1.2, -.6], q = pre ? { x: pre.x, y: pre.y } : walk(w, pl.x + off[0], pl.y + off[1]);
    var town = actTown(zact(w));
    w.props.push({ uid: "ztp", kind: "tportal", side: "field", town: town, x: q.x, y: q.y, born: st.time, radius: .3 });
    pl.tp = { zone: w.id, town: town, x: pl.x, y: pl.y };
    A.toast(T("tpOpened", { town: zname(town) }), "good"); A.sfx("shrine"); A.save(); A.refresh();
  }
  function portalTick() {
    var st = S(), ch = st.player && st.player.channel;
    if (ch && ch.kind === "tportal" && pcfg().cancelOnMove && Math.hypot(st.player.x - ch.x0, st.player.y - ch.y0) > .35) st.player.channel = null;
    // a cancelled cast leaves no half-open portal
    if ((!st.player.channel || st.player.channel.kind !== "tportal") && st.world.props.some(function (p) { return p.uid === "ztpc"; }))
      st.world.props = st.world.props.filter(function (p) { return p.uid !== "ztpc"; });
  }
  function townPortalSpot(w) {
    var o = (pcfg().townSpot || {})[w.id]; if (o) return walk(w, o[0], o[1]);
    var sp = w.spawn || { x: w.w / 2, y: w.h / 2 }, off = pcfg().townOffset || [1.6, .4];
    var c0 = { x: sp.x + off[0], y: sp.y + off[1] };
    if (clearOf(w, c0.x, c0.y, 1.3)) return c0;
    for (var r = 1.8; r <= 6; r += .6) for (var a = 0; a < 16; a++) {
      var ang = Math.PI * 2 * a / 16, x = sp.x + Math.cos(ang) * r * 1.2, y = sp.y + Math.sin(ang) * r;
      if (x > 1.5 && y > 1.5 && x < w.w - 1.5 && y < w.h - 1.5 && clearOf(w, x, y, 1.3)) return { x: x, y: y };
    }
    return walk(w, c0.x, c0.y);
  }
  function syncTownPortal(w) {
    var pl = S().player; if (!w || w.kind !== "town" || !pl) return;
    var want = pl.tp && pl.tp.town === w.id, has = (w.props || []).find(function (p) { return p.uid === "ztp"; });
    if (!want && has) w.props = w.props.filter(function (p) { return p.uid !== "ztp"; });
    if (want && !has) { var q = townPortalSpot(w); w.props.push({ uid: "ztp", kind: "tportal", side: "town", zone: pl.tp.zone, x: q.x, y: q.y, born: S().time, radius: .3 }); }
    if (want && has) has.zone = pl.tp.zone;
  }
  function enterPortal(e) {
    var st = S(), pl = st.player, w = st.world;
    if (e.side === "field") {
      if (!pl.tp || pl.tp.zone !== w.id) pl.tp = { zone: w.id, town: e.town || actTown(zact(w)), x: e.x, y: e.y };
      pl.tp.x = pl.x; pl.tp.y = pl.y;
      var keep = w.props; w.props = keep.filter(function (p) { return p.uid !== "ztp"; });
      try { pl.tp.snap = root.ABSave && root.ABSave.snapshotWorld ? JSON.parse(JSON.stringify(root.ABSave.snapshotWorld(w))) : null; } catch (er) { pl.tp.snap = null; }
      w.props = keep;
      A.closePanel(); return go(pl.tp.town, "tp");
    }
    // town side: back to the same spot; both portals close
    var tp = pl.tp; if (!tp || !zone(tp.zone)) { pl.tp = null; syncTownPortal(w); A.toast(T("tpGone")); return true; }
    pl.tp = null; A.closePanel();
    pl.x = tp.x; pl.y = tp.y;
    pendingArrive = { x: tp.x, y: tp.y, portal: true };
    A.goSnap(tp.zone, tp.snap || null);
    return true;
  }


  // ---- visuals: baked stone pad from data/props3d.json + live glow drawn here every frame ----
  function vfxOn() { var st = S(); return !(st && st.settings && st.settings.particles === "off"); }
  function groundGlow(e, x, y, rx, ry, col, a) {
    var g = e.createRadialGradient(x, y, 0, x, y, rx);
    g.addColorStop(0, "rgba(" + col + "," + a + ")"); g.addColorStop(.6, "rgba(" + col + "," + (a * .45) + ")"); g.addColorStop(1, "rgba(" + col + ",0)");
    e.save(); e.translate(x, y); e.scale(1, ry / rx); e.translate(-x, -y); e.fillStyle = g; e.beginPath(); e.arc(x, y, rx, 0, Math.PI * 2); e.fill(); e.restore();
  }
  function drawWaypoint(e, b, P, s, cam, t, dpr) {
    var p = cam.p || .6, hz = (cam.hs || 1) * (cam.cp || 1) * s, on = found(b.zone), town = (zone(b.zone) || {}).kind === "town";
    var col = town ? "255,196,110" : "120,200,255", fx = vfxOn();
    if (root.ABProps3D && ABProps3D.ready()) ABProps3D.prop(e, b, P, s, dpr, t, 1, cam);
    var cy = P.y - .17 * hz, rx = .54 * s, ry = rx * p;
    e.save(); e.globalCompositeOperation = "lighter";
    groundGlow(e, P.x, cy, rx * (on ? 1.5 : 1.05), ry * (on ? 1.5 : 1.05), col, on ? .5 + .12 * Math.sin(t * 2.4) : .16);
    // rune ring: 12 ticks turning slowly round the inset
    e.strokeStyle = "rgba(" + col + "," + (on ? .9 : .35) + ")"; e.lineWidth = Math.max(1.2, s * .035); e.lineCap = "round";
    var rot = on ? t * .6 : 0;
    for (var i = 0; i < 12; i++) {
      var a0 = rot + i / 12 * Math.PI * 2, a1 = a0 + .28;
      e.beginPath(); e.ellipse(P.x, cy, rx * .8, ry * .8, 0, a0, a1); e.stroke();
    }
    if (on) {
      e.beginPath(); e.ellipse(P.x, cy, rx * .45, ry * .45, 0, -rot * 1.6, -rot * 1.6 + Math.PI * 1.3); e.stroke();
      // soft light column + rising motes
      var H = 1.7 * hz, cw = rx * .7, gc = e.createLinearGradient(0, cy, 0, cy - H);
      gc.addColorStop(0, "rgba(" + col + ",.32)"); gc.addColorStop(1, "rgba(" + col + ",0)");
      e.fillStyle = gc; e.beginPath(); e.ellipse(P.x, cy, cw, cw * p, 0, 0, Math.PI); e.lineTo(P.x - cw * .55, cy - H); e.lineTo(P.x + cw * .55, cy - H); e.closePath(); e.fill();
      if (fx) for (var m = 0; m < 7; m++) {
        var ph = (t * .45 + m / 7) % 1, ang = m * 2.4 + t * .8, mx = P.x + Math.cos(ang) * rx * .5 * (1 - ph * .4), my = cy + Math.sin(ang) * ry * .5 - ph * H * .9;
        e.fillStyle = "rgba(" + col + "," + (.9 * (1 - ph)) + ")"; e.beginPath(); e.arc(mx, my, Math.max(1, s * .035), 0, Math.PI * 2); e.fill();
      }
    }
    e.restore();
    return true;
  }
  function drawPortal(e, b, P, s, cam, t) {
    var p = cam.p || .6, hz = (cam.hs || 1) * (cam.cp || 1) * s, st = S(), age = Math.max(0, (st.time || 0) - (b.born || 0));
    var k = b.born == null ? 1 : Math.min(1, age / .35), fx = vfxOn();
    if (b.side === "cast") k = Math.min(1, age / Math.max(.05, b.castT || .9)) * .55;
    var ease = 1 - Math.pow(1 - k, 3);
    var cx = P.x, cz = P.y - .95 * hz, rx = .42 * s * ease, ry = .82 * hz * (.3 + .7 * ease);
    e.save();
    // shadow + ground light
    var sg = e.createRadialGradient(cx, P.y, 0, cx, P.y, .7 * s); sg.addColorStop(0, "rgba(0,0,0,.35)"); sg.addColorStop(1, "rgba(0,0,0,0)");
    e.save(); e.translate(cx, P.y); e.scale(1, p); e.fillStyle = sg; e.beginPath(); e.arc(0, 0, .7 * s, 0, Math.PI * 2); e.fill(); e.restore();
    e.globalCompositeOperation = "lighter";
    groundGlow(e, cx, P.y, .95 * s * ease, .95 * s * p * ease, "90,170,255", .45 + .1 * Math.sin(t * 3));
    if (rx > 1) {
      // outer halo
      var hg = e.createRadialGradient(cx, cz, 0, cx, cz, ry * 1.45); hg.addColorStop(0, "rgba(120,190,255,.35)"); hg.addColorStop(1, "rgba(60,120,255,0)");
      e.fillStyle = hg; e.beginPath(); e.arc(cx, cz, ry * 1.45, 0, Math.PI * 2); e.fill();
      e.globalCompositeOperation = "source-over";
      // body
      e.save(); e.translate(cx, cz); e.scale(1, ry / rx);
      var bg = e.createRadialGradient(0, 0, 0, 0, 0, rx);
      bg.addColorStop(0, "rgba(236,250,255,.98)"); bg.addColorStop(.35, "rgba(140,210,255,.95)"); bg.addColorStop(.8, "rgba(40,90,210,.92)"); bg.addColorStop(1, "rgba(20,40,120,.85)");
      e.fillStyle = bg; e.beginPath(); e.arc(0, 0, rx, 0, Math.PI * 2); e.fill();
      // swirl arms
      e.globalCompositeOperation = "lighter"; e.lineCap = "round";
      for (var a = 0; a < 3; a++) {
        var base = t * 2.2 + a * Math.PI * 2 / 3;
        e.strokeStyle = "rgba(220,245,255," + (.55 - a * .08) + ")"; e.lineWidth = Math.max(1.2, rx * .09);
        e.beginPath();
        for (var q = 0; q <= 16; q++) { var u = q / 16, rr = rx * (.15 + .78 * u), an = base + u * 3.2; var X = Math.cos(an) * rr, Y = Math.sin(an) * rr; q ? e.lineTo(X, Y) : e.moveTo(X, Y); }
        e.stroke();
      }
      e.restore();
      // rim
      e.globalCompositeOperation = "lighter";
      e.strokeStyle = "rgba(190,235,255,.9)"; e.lineWidth = Math.max(1.5, s * .05);
      e.beginPath(); e.ellipse(cx, cz, rx, ry, 0, 0, Math.PI * 2); e.stroke();
      e.strokeStyle = "rgba(120,190,255,.45)"; e.lineWidth = Math.max(3, s * .12);
      e.beginPath(); e.ellipse(cx, cz, rx * 1.04, ry * 1.03, 0, 0, Math.PI * 2); e.stroke();
      // orbiting sparks
      if (fx) for (var m = 0; m < 9; m++) {
        var an2 = t * (1.4 + (m % 3) * .3) + m * .7, sx = cx + Math.cos(an2) * rx * 1.12, sy = cz + Math.sin(an2) * ry * 1.06;
        e.fillStyle = "rgba(210,240,255," + (.5 + .5 * Math.sin(t * 6 + m)) + ")"; e.beginPath(); e.arc(sx, sy, Math.max(1, s * .03), 0, Math.PI * 2); e.fill();
      }
    }
    e.restore();
    return true;
  }
  function draw(e, b, P, s, cam, t, dpr) {
    try {
      if (b.kind === "waypoint") return drawWaypoint(e, b, P, s, cam || {}, t || 0, dpr || 1);
      if (b.kind === "tportal") return drawPortal(e, b, P, s, cam || {}, t || 0);
    } catch (er) { return false; }
    return false;
  }

  // ---- doors ----
  function go(id, side) {
    if (!id || !zone(id)) return false;
    pendingArrive = side || null;
    A.go(id);
    return true;
  }
  /* v95h (Scott t2482u): Mael's forward exit leads into the next difficulty's Act 1. White Ash keeps its old exit. */
  function nextDifficulty(w) {
    var st = S(), p = st && st.player;
    if (!w || !p || w.kind === "rift" || w.riftRun || w.id !== "first_kiln" || !root.ABDiffCamp) return null;
    var ds = root.ABDiffCamp.DIFFS, cur = root.ABDiffCamp.curOf(p), next = ds[ds.indexOf(cur) + 1];
    if (!next) return null;
    var def = ((A && A.difficulties) || []).find(function (d) { return d.id === next; });
    return { id: next, name: def ? def.name : (next === "kindled" ? "Kindled" : "White Ash") };
  }
  function doorTarget(e) {
    var st = S(), w = st.world; if (!w) return null;
    if (w.kind === "rift" && e.kind === "exit") return { to: riftReturn(actTown(w.act || 4)), side: "back", rift: true };
    if (e.kind === "entry") return { to: e.to || prevOf(w.id), side: "back" };
    if (e.kind === "gate") return { to: e.to || nextOf(w.id), side: "fwd" };
    if (e.kind === "exit" && e.bossGate) {
      var nd = nextDifficulty(w);
      if (nd) return { to: "hearthveil", side: "fwd", boss: true, difficulty: nd.id, diffName: nd.name };
      return { to: e.to || nextOf(w.id), side: "fwd", boss: true };
    }
    if (e.kind === "exit" && !e.town) return { to: nextOf(w.id), side: "fwd" };
    return null;
  }
  function interact(e) {
    if (!A || !e) return false;
    if (e.kind === "waypoint") { discover(e.zone); A.openPanel("travel"); return true; }
    if (e.kind === "tportal") return e.side === "cast" ? true : enterPortal(e);
    var d = doorTarget(e); if (!d) return false;
    try { if (doorLocked(S().world)) return true; } catch (eL) {}
    if (d.boss) {
      var b = aliveBoss(S().world);
      if (b) { A.toast(T("sealedToast", { boss: b.name }), "bad"); return true; }
    }
    if (d.difficulty) {
      var pl = S().player, pr = pl && pl.progress;
      if (!pr || !pr.bosses || !pr.bosses.mael) { A.toast(T("sealedToast", { boss: "Mael" }), "bad"); return true; }
    }
    if (!d.to) return false;
    // v84u: an unpicked item within reach holds the door once (data/pickup.json door)
    if (!(d.rift && window.ABRiftExit && ABRiftExit.replacesDoorGuard && ABRiftExit.replacesDoorGuard()) && window.ABPickup && ABPickup.guardDoor()) return true;
    A.closePanel();
    if (d.difficulty && A.nextDifficulty) {
      var hero = S().player;
      root.ABDiffCamp.refreshUnlocks(hero);
      hero.diffUnlocks[d.difficulty] = true;
      pendingArrive = null;
      hero.walkTo = null; hero.targetId = null;
      if (S().ui) { S().ui.panel = null; S().ui.talk = null; }
      return A.nextDifficulty(d.difficulty);
    }
    return go(d.to, d.side === "back" ? "back" : "fwd");
  }
  function label(e) {
    if (!A || !e) return "";
    if (e.kind === "waypoint") return T("wpUse");
    if (e.kind === "tportal" && e.side === "cast") return T("tpCast");
    if (e.kind === "tportal") { var pl = S().player; return e.side === "town" ? T("tpEnterTown", { zone: zname((pl.tp && pl.tp.zone) || e.zone) }) : T("tpEnterField", { town: zname(e.town) }); }
    var d = doorTarget(e); if (!d || !d.to) return "";
    try { if (doorLocked(S().world)) return ""; } catch (eL) {}
    if (d.boss) { var b = aliveBoss(S().world); if (b) return T("sealed", { boss: b.name }); if (d.difficulty) return T("nextDifficulty", { difficulty: d.diffName, zone: zname(d.to) }); return T("roadTo", { zone: zname(d.to) }); }
    if (d.rift) return T("riftOut", { zone: zname(d.to) });
    return T(d.side === "back" ? "backTo" : "goTo", { zone: zname(d.to) });
  }

  function css() {
    if (typeof document === "undefined" || document.getElementById("abz-css")) return;
    var st = document.createElement("style"); st.id = "abz-css";
    st.textContent = [
      "#panel:has(.abz-wp-panel) .panel-head h2{max-width:none !important;overflow:visible}",
      ".abz-wp-panel .abz-intro{margin:2px 0 6px}",
      ".abz-wp-panel .abz-diff{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:4px}",
      ".abz-wp-panel .abz-diff .btn{min-height:44px}",
      ".abz-wp-panel .abz-act{margin:8px 0 4px;font-family:var(--ua-title,serif);letter-spacing:.08em;color:#e6cfa6;font-size:13px;border-bottom:1px solid rgba(176,131,80,.35);padding-bottom:2px}",
      ".abz-wp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:6px}",
      ".abz-wp{display:flex;align-items:center;gap:8px;min-height:44px;padding:4px 10px;text-align:left;justify-content:flex-start}",
      ".abz-wp .abz-name{flex:1 1 auto;font-size:13px;line-height:1.15}",
      ".abz-wp .abz-tag{font-size:10.5px;opacity:.75;text-transform:uppercase;letter-spacing:.06em}",
      ".abz-wp-panel .abz-wp:has(.abz-xp){height:auto;min-height:44px;padding-top:5px;padding-bottom:5px;gap:5px;overflow:visible}",
      ".abz-wp-panel .abz-wp:has(.abz-xp) .abz-name{min-width:0;white-space:normal;overflow:visible}",
      ".abz-wp-panel .abz-wp:not(.is-here):has(.abz-xp) .abz-tag{display:none}",
      ".abz-wp-panel .abz-xp{text-transform:none;letter-spacing:0;white-space:normal;line-height:1.15;font-family:var(--ua-body,inherit)}",
      ".abz-wp-panel .abz-wp-grid:has(.abz-xp){grid-template-columns:repeat(auto-fill,minmax(200px,1fr))}",
      ".abz-wp.is-here{opacity:.85}",
      ".abz-ico{flex:0 0 22px;width:22px;height:22px;border-radius:50%;background:radial-gradient(circle at 50% 50%,#e8fbff 0 18%,#7fd3ff 30%,rgba(60,140,220,.55) 52%,rgba(30,60,120,0) 70%);box-shadow:0 0 0 2px #6d5a44,0 0 8px rgba(120,200,255,.6)}",
      ".abz-ico.town{background:radial-gradient(circle at 50% 50%,#fff3d6 0 18%,#ffc86a 32%,rgba(230,130,40,.55) 54%,rgba(120,50,10,0) 72%);box-shadow:0 0 0 2px #6d5a44,0 0 8px rgba(255,190,100,.6)}"
    ].join("\n");
    document.head.appendChild(st);
  }
  function hudButton() {
    if (typeof document === "undefined") return;
    var b = document.getElementById("btn-portal"); if (!b) return;
    b.title = T("tpButton"); b.setAttribute("aria-label", T("tpButton"));
  }
  function attach(api) { A = api; css(); hudButton(); }
  /* v94b (Scott Dec 21): Testing Area 1x1 tile grid. Drawn in the ground pass (ABZoneGfx.ground runs right after the floor,
     before props and actors) in world tile units, so every line sits exactly on an integer tile edge (tile i covers [i, i+1)).
     Faint checkerboard per tile + thin lines on every tile edge + slightly stronger lines every 5 tiles. Test Grounds only. */
  var gridStats = { drawn: 0, lastId: null };
  function gridCfg() { return ((D().testGrounds || {}).grid) || {}; }
  function drawGroundsGrid(e, d, s, g, n, ISO) {
    var G = gridCfg();
    if (!d || d.id !== groundsId() || G.enabled === false || !ISO || !g) return false;
    var W = d.w, H = d.h, i, j, M = G.majorEvery || 5;
    e.save();
    var O = g(0, 0), c = ISO.c, sn = ISO.sn, pp = ISO.p;
    e.setTransform(n * c * s, n * sn * pp * s, -n * sn * s, n * c * pp * s, n * O.x, n * O.y);
    e.globalCompositeOperation = "source-over";
    var ck = G.checker == null ? 0.07 : G.checker;
    if (ck > 0) {
      e.fillStyle = "rgba(0,0,0," + ck + ")";
      for (j = 0; j < H; j++) for (i = (j & 1); i < W; i += 2) e.fillRect(i, j, 1, 1);
      e.fillStyle = "rgba(255,240,215," + (ck * 0.6) + ")";
      for (j = 0; j < H; j++) for (i = ((j & 1) ^ 1); i < W; i += 2) e.fillRect(i, j, 1, 1);
    }
    var lw = G.lineWidth || 0.025, mw = G.majorWidth || 0.055;
    e.fillStyle = G.line || "rgba(255,236,205,0.30)";
    for (i = 0; i <= W; i++) if (i % M) e.fillRect(i - lw / 2, 0, lw, H);
    for (j = 0; j <= H; j++) if (j % M) e.fillRect(0, j - lw / 2, W, lw);
    e.fillStyle = G.major || "rgba(255,214,140,0.62)";
    for (i = 0; i <= W; i++) if (!(i % M)) e.fillRect(i - mw / 2, 0, mw, H);
    for (j = 0; j <= H; j++) if (!(j % M)) e.fillRect(0, j - mw / 2, W, mw);
    e.restore();
    gridStats.drawn++; gridStats.lastId = d.id;
    return true;
  }
  (function hookGround() {
    if (typeof window === "undefined") return;
    var Z = root.ABZoneGfx;
    if (!Z || !Z.ground) { setTimeout(hookGround, 50); return; }
    if (Z.__groundsGrid) return; Z.__groundsGrid = true;
    var og = Z.ground;
    Z.ground = function (e, d, s, g, t, a, n, ISO) {
      var r = og.apply(Z, arguments);
      try { drawGroundsGrid(e, d, s, g, n, ISO); } catch (er) {}
      return r;
    };
  })();

  // r457: shortest usable route from the current zone to every campaign zone.
  // Read-only: recomputed from live state so quest, zone, save and difficulty changes show immediately.
  var sideRouteCache = null, sideRouteKey = null, sideRouteWorld = null, sideRoutePlayer = null;
  function sideRoutesCached() {
    var st = S(), w = st && st.world, pl = st && st.player;
    if (!w || !pl) return {};
    var pr = pl.progress || {}, parts = [w.id, w.kind, pr.difficulty, !!pl.tp, list().length];
    var ws = pr.wps || pr.waypoints || {}, bs = pr.bosses || {};
    for (var k in ws) if (ws[k]) parts.push("w" + k);
    for (var b in bs) if (bs[b]) parts.push("b" + b);
    parts.push(!!pr.bossDefeated, !!aliveBoss(w), (w.monsters || []).some(function (m) { return m && m.boss && m.dead; }));
    if (pl.tp) parts.push(pl.tp.zone, pl.tp.town);
    if (w.exit) parts.push(w.exit.x, w.exit.y);
    (w.props || []).forEach(function (p) {
      if (p && (p.kind === "entry" || p.kind === "gate" || p.kind === "exit" || p.kind === "waypoint" || p.kind === "tportal"))
        parts.push(p.uid, p.kind, p.to, p.town, p.side, p.bossGate, p.x, p.y);
    });
    var key = JSON.stringify(parts);
    if (sideRouteCache && sideRouteKey === key && sideRouteWorld === w && sideRoutePlayer === pl) {
      for (var id in sideRouteCache) {
        var route = sideRouteCache[id], prop = route.prop;
        if (prop && prop.uid && (w.props || []).indexOf(prop) < 0) {
          var current = (w.props || []).find(function (q) { return q && q.uid === prop.uid && q.kind === prop.kind; });
          if (current) route.prop = current;
        }
      }
      return sideRouteCache;
    }
    sideRouteCache = sideRoutes();
    sideRouteKey = key; sideRouteWorld = w; sideRoutePlayer = pl;
    return sideRouteCache;
  }
  function sideRoutes() {
    var st = S(), w = st && st.world, pl = st && st.player;
    if (!w || !pl) return {};
    var pr = pl.progress || {}, known = pr.wps;
    if (!known || typeof known !== "object") {
      known = {}; var reached = pr.waypoints || {};
      for (var k in reached) if (reached[k] && isWpZone(k)) known[k] = true;
      known.hearthveil = true;
    }
    var L = list().filter(function (z) { return z && (z.id !== groundsId() || w.id === groundsId()); });
    var byId = {}; L.forEach(function (z) { byId[z.id] = z; });
    var ground = groundsId();

    function sealed(id) {
      var z = byId[id]; if (!z || z.kind !== "boss") return false;
      /* A previously defeated boss may respawn. Keep the same route as the previous zone showed;
         sideRoute() then points to the living boss if it blocks that exit. */
      if (w.id === id && w.kind !== "rift" && !aliveBoss(w) &&
          (w.monsters || []).some(function (m) { return m && m.boss && m.dead; })) return false;
      var bs = pr.bosses || {};
      return !(bs[z.boss] || (z.boss === "veyra" && pr.bossDefeated));
    }

    function usable(p) { return p && isFinite(p.x) && isFinite(p.y); }
    function run(allowSealed) {
      var dist = {}, done = {}, first = {}, queue;
      var start = w.kind === "rift" ? "__rift" : w.id;
      dist[start] = 0;
      function edges(id, initial) {
        var out = [];
        function add(to, cost, prop, type, blocked) {
          if (!to || to === id || !byId[to]) return;
          if (blocked && !allowSealed) return;
          if (initial && !usable(prop)) return;
          out.push({ to: to, cost: cost + (blocked ? 100 : 0), prop: prop, type: type || "door", blocked: !!blocked });
        }
        if (initial && w.kind === "rift") {
          var rx = (w.props || []).find(function (p) { return p && p.uid === "rift-out"; }) ||
                   (w.props || []).find(function (p) { return p && p.kind === "exit"; });
          if (rx) add(riftReturn(actTown(w.act || 4)), 10, rx, "door");
          return out;
        }
        var z = byId[id]; if (!z) return out;
        if (initial) {
          var props = w.props || [], hasForward = false;
          props.forEach(function (p) {
            if (!p) return;
            if (p.kind === "entry" || p.kind === "gate" || p.kind === "exit") {
              var d = doorTarget(p);
              if (d && !d.difficulty) {
                if (p.kind !== "entry") hasForward = true;
                add(d.to, 10, p, "door", p.kind !== "entry" && (d.boss || z.kind === "boss") && sealed(id));
              }
            }
          });
          if (!hasForward && usable(w.exit) && !nextDifficulty(w) && z.kind !== "town")
            add(nextOf(id), 10, { kind: "exit", name: "Far Arch", x: w.exit.x, y: w.exit.y }, "door", sealed(id));
          props.forEach(function (p) {
            if (!p || p.kind !== "tportal" || p.side === "cast") return;
            var tp = pl.tp;
            if (p.side === "field") add(tp && tp.zone === w.id ? tp.town : p.town, 11, p, "portal");
            else if (p.side === "town" && tp) add(tp.zone, 11, p, "portal");
          });
          var wp = props.find(function (p) { return p && p.kind === "waypoint"; });
          if (wp) L.forEach(function (q) { if (q.id !== ground && isWpZone(q.id) && known[q.id]) add(q.id, 15, wp, "waypoint"); });
          return out;
        }
        var nz = nextOf(id);
        var changesDifficulty = id === "first_kiln" && root.ABDiffCamp && root.ABDiffCamp.DIFFS.indexOf(root.ABDiffCamp.curOf(pl)) < root.ABDiffCamp.DIFFS.length - 1;
        if (id === ground) add("hearthveil", 10, null);
        else if (!changesDifficulty) add(nz, 10, null, "door", sealed(id));
        if (z.kind !== "town" && id !== ground) add(prevOf(id), 10, null);
        if (pl.tp) {
          if (pl.tp.zone === id) add(pl.tp.town, 11, null, "portal");
          if (pl.tp.town === id) add(pl.tp.zone, 11, null, "portal");
        }
        if (isWpZone(id)) L.forEach(function (q) { if (q.id !== ground && isWpZone(q.id) && known[q.id]) add(q.id, 15, null, "waypoint"); });
        return out;
      }
      while (true) {
        var cur = null;
        for (var id in dist) if (!done[id] && (cur === null || dist[id] < dist[cur])) cur = id;
        if (cur === null) break;
        done[cur] = true;
        var initial = cur === start;
        edges(cur, initial).forEach(function (e) {
          var nd = dist[cur] + e.cost;
          if (done[e.to] || (dist[e.to] != null && dist[e.to] <= nd)) return;
          dist[e.to] = nd;
          first[e.to] = initial ? e : first[cur];
        });
      }
      var res = {};
      for (var key in first) {
        var f = first[key];
        if (f) res[key] = { prop: f.prop, next: f.to, destination: key, cost: dist[key], type: f.type, blocked: f.blocked };
      }
      return res;
    }
    var result = run(false);
    var missing = L.some(function (z) { return z.id !== w.id && !result[z.id] && z.id !== ground; });
    if (missing && !(w.kind === "rift" && !Object.keys(result).length)) {
      var fallback = run(true);
      for (var id2 in fallback) if (!result[id2]) result[id2] = fallback[id2];
    }
    return result;
  }

  root.ABZones = {
    sideRoutes: sideRoutesCached,
    attach: attach, onWorld: onWorld, interact: interact, label: label,
    prevOf: prevOf, nextOf: nextOf, text: T, cfg: cfg,
    tick: tick, draw: draw, castPortal: castPortal, portalDone: portalDone, ensure: ensure, decorate: decorate, migrateSave: migrateSave, panelHtml: panelHtml, wpTravel: wpTravel, isZone: function (id) { return !!zone(id); }, discover: discover, found: found, isWpZone: isWpZone,
    grantGrounds: grantGrounds, kitOn: kitOn, riftStoneAllowed: riftStoneAllowed, syncZoneList: syncZoneList, groundsId: groundsId,
    rememberOrigin: rememberOrigin, riftReturn: riftReturn, riftReturnName: function (fb) { return zname(riftReturn(fb)); },
    drawGroundsGrid: drawGroundsGrid, gridStats: gridStats,
    walkMask: walkMask, entranceRect: entranceRect, isSideEntrance: isSideEntrance, placeSideEntrances: placeSideEntrances,
    _go: go
  };
})(typeof window !== "undefined" ? window : self);
