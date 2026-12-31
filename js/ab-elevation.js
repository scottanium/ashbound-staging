/* Ashbound v94b (N-WorldDepth Part 2): Multi-level Terrain Elevation & Walk-in Cutaway Caves.
   - Deterministic raised plateaus/hills with painted rocky cliff faces, cast drop shadows,
     and walkable carved stone ramps in outdoor campaign wild zones (cinderwood, reed_marsh,
     mirror_flats, briar_rows, pale_steps, etc.).
   - Smooth vertical elevation interpolation (elevAt / liftPx) for hero, enemies, summons,
     loot, and props, plus sub-tile cliff-edge & ramp-curb collision compatible with ABFeel.slideStep.
   - Seamless walk-in cutaway caves/grottos with painted rock arch entrance, carved dimly lit
     cavern floor & glowing wall sconces, and cached offscreen rocky roof canopy that smoothly
     fades (alpha 1.0 -> 0.14) when the hero steps inside and restores upon exiting.
   - 100% cached offscreen rendering: 0 steady-state per-frame re-bakes. */
(function (root) {
  "use strict";

  var ELEV_H = 0.62; // elevation 1.0 height in tile units (~22-27px on phone)
  var ROOF_FADE_IN = 0.14;
  var ROOF_FADE_SPEED = 8.5;
  var CACHE_MAX = 48;

  var cache = new Map();
  var stats = {
    plateauBakes: 0,
    caveFloorBakes: 0,
    caveRoofBakes: 0,
    totalBakes: 0,
    cacheHits: 0,
    draws: 0
  };

  var THEMES = {
    wood: {
      topBase: "#473c31", topAlt: "#3b3228", topHi: "#615344", rim: "#7a6955",
      cliffS: "#342c26", cliffE: "#241e1a", cliffDark: "#15110e", crack: "#100d0a",
      moss: "#3d5434", mossHi: "#567346",
      rampTop: "#5c5246", rampFace: "#38312a", rampSide: "#29231e", rampEdge: "#7a6f61",
      caveFloor: "#231e1b", caveFloorAlt: "#2c2622", caveWall: "#1b1714", caveWallHi: "#3a322b",
      roofTop: "#3b332b", roofMid: "#2c251f", roofDark: "#1c1713", roofHi: "#574b3e",
      sconce: "#ff8c38", sconceGlow: "rgba(255,140,56,0.34)", lightType: 1
    },
    mere: {
      topBase: "#324942", topAlt: "#283c36", topHi: "#48685e", rim: "#5b7d72",
      cliffS: "#293b37", cliffE: "#1c2a27", cliffDark: "#111a18", crack: "#0a1110",
      moss: "#3f6e52", mossHi: "#5f9975",
      rampTop: "#4b5e57", rampFace: "#2e3d38", rampSide: "#1f2b27", rampEdge: "#6c857c",
      caveFloor: "#1a2523", caveFloorAlt: "#22302d", caveWall: "#141d1b", caveWallHi: "#2e413d",
      roofTop: "#2f413c", roofMid: "#22302c", roofDark: "#151f1c", roofHi: "#465e57",
      sconce: "#5de0c0", sconceGlow: "rgba(93,224,192,0.30)", lightType: 3
    },
    salt: {
      topBase: "#b5c2ba", topAlt: "#9eada4", topHi: "#d4e0d8", rim: "#e2ece6",
      cliffS: "#7c8b84", cliffE: "#5b6963", cliffDark: "#3a4540", crack: "#28312d",
      moss: "#88b4b8", mossHi: "#aed4d8",
      rampTop: "#c4d0c8", rampFace: "#84948c", rampSide: "#64736c", rampEdge: "#e0eae4",
      caveFloor: "#36403d", caveFloorAlt: "#424e4a", caveWall: "#272f2c", caveWallHi: "#586661",
      roofTop: "#8e9d96", roofMid: "#6f7d77", roofDark: "#4b5752", roofHi: "#b4c2bc",
      sconce: "#8cd8ff", sconceGlow: "rgba(140,216,255,0.32)", lightType: 3
    },
    orchard: {
      topBase: "#473e2a", topAlt: "#3a3221", topHi: "#615438", rim: "#7c6c4a",
      cliffS: "#3a3023", cliffE: "#282017", cliffDark: "#19130d", crack: "#100c08",
      moss: "#4f682e", mossHi: "#6e8e42",
      rampTop: "#5e5340", rampFace: "#3c3326", rampSide: "#2b241a", rampEdge: "#80725a",
      caveFloor: "#241f18", caveFloorAlt: "#2e271e", caveWall: "#1b1611", caveWallHi: "#3d3326",
      roofTop: "#423728", roofMid: "#30271c", roofDark: "#1e1811", roofHi: "#5d4e39",
      sconce: "#f0a848", sconceGlow: "rgba(240,168,72,0.32)", lightType: 1
    },
    pale: {
      topBase: "#928a7c", topAlt: "#7f786b", topHi: "#b0a796", rim: "#c9c0ae",
      cliffS: "#6b6459", cliffE: "#504a41", cliffDark: "#34302a", crack: "#211e1a",
      moss: "#6b6a58", mossHi: "#8a8870",
      rampTop: "#a89f90", rampFace: "#736c60", rampSide: "#575148", rampEdge: "#cfc6b4",
      caveFloor: "#302c27", caveFloorAlt: "#3b3630", caveWall: "#23201c", caveWallHi: "#524c44",
      roofTop: "#7d7669", roofMid: "#625c52", roofDark: "#433f38", roofHi: "#9e9687",
      sconce: "#ffd580", sconceGlow: "rgba(255,213,128,0.30)", lightType: 1
    },
    kiln: {
      topBase: "#3c2c24", topAlt: "#2f221c", topHi: "#543d32", rim: "#704d3c",
      cliffS: "#2e201a", cliffE: "#1f1511", cliffDark: "#120b09", crack: "#0a0605",
      moss: "#6a341e", mossHi: "#a84a22",
      rampTop: "#4d3a31", rampFace: "#30231d", rampSide: "#211713", rampEdge: "#705344",
      caveFloor: "#1f1613", caveFloorAlt: "#291d18", caveWall: "#160f0d", caveWallHi: "#3d2a22",
      roofTop: "#36261f", roofMid: "#261a15", roofDark: "#170f0c", roofHi: "#52382d",
      sconce: "#ff6a28", sconceGlow: "rgba(255,106,40,0.38)", lightType: 2
    }
  };

  function themeFor(pal) {
    return THEMES[pal] || THEMES.wood;
  }

  function hashStr(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function distPtSegSq(px, py, ax, ay, bx, by) {
    var vx = bx - ax, vy = by - ay;
    var l2 = vx * vx + vy * vy;
    if (l2 < 1e-9) {
      var dx0 = px - ax, dy0 = py - ay;
      return dx0 * dx0 + dy0 * dy0;
    }
    var t = ((px - ax) * vx + (py - ay) * vy) / l2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    var cx = ax + t * vx, cy = ay + t * vy;
    var dx = px - cx, dy = py - cy;
    return dx * dx + dy * dy;
  }

  function rectsOverlap(a, b, pad) {
    pad = pad || 0;
    return !(a.x1 + pad <= b.x0 || b.x1 + pad <= a.x0 || a.y1 + pad <= b.y0 || b.y1 + pad <= a.y0);
  }

  function pointInRect(px, py, r, pad) {
    pad = pad || 0;
    return px >= r.x0 - pad && px <= r.x1 + pad && py >= r.y0 - pad && py <= r.y1 + pad;
  }

  function isOutdoorWild(d) {
    if (!d || d.kind !== "wild") return false;
    if (!d.w || !d.h || !d.tiles) return false;
    if (d.w < 24 || d.h < 24) return false;
    return true;
  }

  function isRegionValid(d, rect, existing) {
    if (rect.x0 < 3 || rect.y0 < 3 || rect.x1 > d.w - 4 || rect.y1 > d.h - 4) return false;
    // Keep clear of spawn & exit
    if (d.spawn && pointInRect(d.spawn.x, d.spawn.y, rect, 3.6)) return false;
    if (d.exit && pointInRect(d.exit.x, d.exit.y, rect, 4.5)) return false;
    // TTPC-315: Keep clear of the main road/walkway spine so buildings and steps never drop in the middle of a walkway
    if (d.roadSpine && d.roadSpine.length) {
      for (var rs = 0; rs < d.roadSpine.length; rs++) {
        var rp = d.roadSpine[rs];
        if (rp && pointInRect(rp.x, rp.y, rect, 2.8)) return false;
      }
    }
    // Keep clear of ravines
    if (d.ravines) {
      for (var r = 0; r < d.ravines.length; r++) {
        var rv = d.ravines[r];
        var rvBox = {
          x0: rv.x - (rv.halfW || 2.1) - 1.8,
          x1: rv.x + (rv.halfW || 2.1) + 1.8,
          y0: rv.y - (rv.halfL || 9.2) - 1.5,
          y1: rv.y + (rv.halfL || 9.2) + 1.5
        };
        if (rectsOverlap(rect, rvBox, 1.0)) return false;
      }
    }
    // Keep clear of important props (exits, waypoints, NPCs, setpieces, shrines, doors)
    if (d.props) {
      for (var p = 0; p < d.props.length; p++) {
        var pr = d.props[p];
        if (!pr) continue;
        var pad = (pr.kind === "setpiece" || pr.kind === "exit" || pr.kind === "waypoint" || pr.kind === "npc") ? 3.8 : 2.2;
        if (pointInRect(pr.sideFrom ? pr.sideFrom[0] : pr.x, pr.sideFrom ? pr.sideFrom[1] : pr.y, rect, pad)) return false;
      }
    }
    // Keep clear of existing elevation/cave structures
    for (var k = 0; k < existing.length; k++) {
      if (rectsOverlap(rect, existing[k], 2.5)) return false;
    }
    // Check tiles inside footprint: forbid WALL (1), LAVA (4), EXIT (5), BUILDING (7)
    var w = d.w, tiles = d.tiles, floorCount = 0, total = 0;
    for (var y = Math.floor(rect.y0); y < Math.ceil(rect.y1); y++) {
      for (var x = Math.floor(rect.x0); x < Math.ceil(rect.x1); x++) {
        var tv = tiles[y * w + x];
        total++;
        if (tv === 1 || tv === 4 || tv === 5 || tv === 7) return false;
        if (tv === 0 || tv === 6) floorCount++;
      }
    }
    // Ensure at least 35% of footprint is already open ground so it connects naturally to paths
    return total > 0 && (floorCount / total) >= 0.35;
  }


  // r358 (Scott Dec 28 t2297u): keep raised plateaus and cutaway caves out of narrow corridors.
  // A blocking tile for bypass width: wall, tree/crystal, rock, water/lava, building.
  function blocksBypass(tv) {
    return tv === 1 || tv === 2 || tv === 3 || tv === 4 || tv === 7;
  }

  function medianOf(vals) {
    if (!vals.length) return 0;
    vals = vals.slice().sort(function (a, b) { return a - b; });
    return vals[Math.floor(vals.length / 2)];
  }

  // Median walkable clearance from each side of rect to the nearest blocking tile.
  function bypassMargins(d, rect) {
    var w = d.w, h = d.h, tiles = d.tiles;
    function scan(dx, dy) {
      var vals = [], dist, x, y, guard;
      if (dx) {
        for (y = Math.floor(rect.y0); y < Math.ceil(rect.y1 - 0.001); y++) {
          dist = 0;
          x = dx > 0 ? Math.ceil(rect.x1 - 0.001) : Math.floor(rect.x0) - 1;
          guard = 0;
          while (x >= 0 && x < w && y >= 0 && y < h && !blocksBypass(tiles[y * w + x]) && dist < 30 && guard++ < 40) {
            x += dx; dist++;
          }
          vals.push(dist);
        }
      } else {
        for (x = Math.floor(rect.x0); x < Math.ceil(rect.x1 - 0.001); x++) {
          dist = 0;
          y = dy > 0 ? Math.ceil(rect.y1 - 0.001) : Math.floor(rect.y0) - 1;
          guard = 0;
          while (x >= 0 && x < w && y >= 0 && y < h && !blocksBypass(tiles[y * w + x]) && dist < 30 && guard++ < 40) {
            y += dy; dist++;
          }
          vals.push(dist);
        }
      }
      return medianOf(vals);
    }
    return { n: scan(0, -1), s: scan(0, 1), w: scan(-1, 0), e: scan(1, 0) };
  }

  function overlapsRoad(d, rect) {
    if (!d.road) return false;
    var w = d.w;
    for (var y = Math.floor(rect.y0); y < Math.ceil(rect.y1 - 0.001); y++) {
      for (var x = Math.floor(rect.x0); x < Math.ceil(rect.x1 - 0.001); x++) {
        if (x < 0 || y < 0 || x >= d.w || y >= d.h) continue;
        if (d.road[y * w + x] === 0) return true;
      }
    }
    return false;
  }

  function corridorOk(d, rect, minBypass) {
    if (overlapsRoad(d, rect)) return false;
    var m = bypassMargins(d, rect);
    var lr = m.w + m.e, ud = m.n + m.s;
    if (lr < minBypass || ud < minBypass) return false;
    // At least one side of each axis must be a real walk-around (>= 2 tiles), so a
    // structure tucked against a wall still leaves a wide opposite margin.
    if (Math.max(m.w, m.e) < 2 || Math.max(m.n, m.s) < 2) return false;
    return true;
  }

  function tileWalkable(d, x, y) {
    if (x < 0 || y < 0 || x >= d.w || y >= d.h) return false;
    var tv = d.tiles[y * d.w + x];
    return !(tv === 1 || tv === 2 || tv === 3 || tv === 4 || tv === 7);
  }

  function segBlocks(segs, x, y, r) {
    var r2 = r * r;
    for (var j = 0; j < segs.length; j++) {
      var sg = segs[j];
      if (distPtSegSq(x, y, sg[0], sg[1], sg[2], sg[3]) < r2) return true;
    }
    return false;
  }

  function pathLen(d, sx, sy, ex, ey, segs) {
    if (!tileWalkable(d, sx, sy) || !tileWalkable(d, ex, ey)) return -1;
    if (segs && (segBlocks(segs, sx + 0.5, sy + 0.5, 0.36) || segBlocks(segs, ex + 0.5, ey + 0.5, 0.36))) return -1;
    var w = d.w, h = d.h;
    var seen = new Uint8Array(w * h);
    var qx = [sx], qy = [sy], qd = [0], qi = 0;
    seen[sy * w + sx] = 1;
    while (qi < qx.length) {
      var x = qx[qi], y = qy[qi], dist = qd[qi];
      qi++;
      if (x === ex && y === ey) return dist;
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var k = 0; k < 4; k++) {
        var nx = x + dirs[k][0], ny = y + dirs[k][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        var idx = ny * w + nx;
        if (seen[idx] || !tileWalkable(d, nx, ny)) continue;
        if (segs && segBlocks(segs, nx + 0.5, ny + 0.5, 0.36)) continue;
        seen[idx] = 1;
        qx.push(nx); qy.push(ny); qd.push(dist + 1);
      }
    }
    return -1;
  }

  function nearestWalkable(d, x, y, segs) {
    x = Math.max(0, Math.min(d.w - 1, Math.round(x)));
    y = Math.max(0, Math.min(d.h - 1, Math.round(y)));
    for (var rad = 0; rad <= 4; rad++) {
      for (var dy = -rad; dy <= rad; dy++) {
        for (var dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
          var nx = x + dx, ny = y + dy;
          if (!tileWalkable(d, nx, ny)) continue;
          if (segs && segBlocks(segs, nx + 0.5, ny + 0.5, 0.36)) continue;
          return { x: nx, y: ny };
        }
      }
    }
    return null;
  }

  function collectSegs(list) {
    var segs = [];
    for (var i = 0; i < list.length; i++) {
      var st = list[i];
      if (!st || !st.segs) continue;
      for (var j = 0; j < st.segs.length; j++) segs.push(st.segs[j]);
    }
    return segs;
  }

  // Reject a candidate if it lengthens the spawn->exit route, or if walking from one
  // side of it to the opposite side becomes a long detour through a squeezed lane.
  function detourOk(d, struct, existingStructs, baseSpawnExit) {
    var segs = collectSegs(existingStructs).concat(struct.segs);
    if (d.spawn && d.exit && baseSpawnExit > 0) {
      var after = pathLen(d, Math.floor(d.spawn.x), Math.floor(d.spawn.y), Math.floor(d.exit.x), Math.floor(d.exit.y), segs);
      if (after < 0) { return false; }
      if (after > baseSpawnExit + Math.max(6, baseSpawnExit * 0.08)) { return false; }
    }
    var x0 = struct.x0, y0 = struct.y0, x1 = struct.x1;
    var y1 = struct.ry1 != null ? struct.ry1 : struct.y1;
    var midX = (x0 + x1) * 0.5, midY = (y0 + y1) * 0.5;
    var pairs = [
      [x0 - 1.6, midY, x1 + 1.6, midY],
      [midX, y0 - 1.6, midX, y1 + 1.6]
    ];
    var beforeSegs = collectSegs(existingStructs);
    for (var p = 0; p < pairs.length; p++) {
      var a = nearestWalkable(d, pairs[p][0], pairs[p][1], segs);
      var b = nearestWalkable(d, pairs[p][2], pairs[p][3], segs);
      if (!a || !b) continue;
      var before = pathLen(d, a.x, a.y, b.x, b.y, beforeSegs);
      if (before < 0) continue;
      var after2 = pathLen(d, a.x, a.y, b.x, b.y, segs);
      if (after2 < 0) { return false; }
      var span = p === 0 ? (y1 - y0) : (x1 - x0);
      if (after2 > before + span + 8) { return false; }
    }
    return true;
  }

  function sideWalkHits(d, mask, r) {
    if (!mask) return false;
    for (var y = Math.floor(r.y0); y < Math.ceil(r.y1 - .001); y++)
      for (var x = Math.floor(r.x0); x < Math.ceil(r.x1 - .001); x++)
        if (x < 0 || y < 0 || x >= d.w || y >= d.h || mask[y * d.w + x]) return true;
    return false;
  }
  function sideReach(d) {
    var seen = new Uint8Array(d.w * d.h);
    if (!d.spawn) return seen;
    var sx = Math.floor(d.spawn.x), sy = Math.floor(d.spawn.y);
    if (sx < 0 || sy < 0 || sx >= d.w || sy >= d.h) return seen;
    var q = [sy * d.w + sx]; seen[q[0]] = 1;
    for (var h = 0; h < q.length; h++) {
      var c = q[h], x = c % d.w, y = (c - x) / d.w;
      for (var k = 0; k < 4; k++) {
        var nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (!tileWalkable(d, nx, ny)) continue;
        var n = ny * d.w + nx;
        if (!seen[n]) { seen[n] = 1; q.push(n); }
      }
    }
    return seen;
  }
  // A two-tile-wide, two-tile-deep approach opens south from the existing painted arch.
  function sideCaveApproach(d, c, seen, walls) {
    var mx0 = Math.floor((c.x0 + c.x1) / 2) - 1, mx1 = mx0 + 2;
    if (c.y1 + 2 >= d.h) return false;
    for (var y = c.y1; y < c.y1 + 2; y++) for (var x = mx0; x < mx1; x++) {
      var t = d.tiles[y * d.w + x];
      if (t === 4 || t === 5 || t === 7) return false;
      if (t === 1 && !walls) return false;
    }
    // Both first-row tiles must already connect to the zone, or connect through the second row.
    var first = seen[c.y1 * d.w + mx0] && seen[c.y1 * d.w + mx1 - 1];
    var second = seen[(c.y1 + 1) * d.w + mx0] && seen[(c.y1 + 1) * d.w + mx1 - 1];
    if (first) return true;
    return !!(second && (
      seen[c.y1 * d.w + mx0] || seen[c.y1 * d.w + mx1 - 1] ||
      d.tiles[c.y1 * d.w + mx0] === 2 || d.tiles[c.y1 * d.w + mx0] === 3 || (walls && d.tiles[c.y1 * d.w + mx0] === 1) ||
      d.tiles[c.y1 * d.w + mx1 - 1] === 2 || d.tiles[c.y1 * d.w + mx1 - 1] === 3 || (walls && d.tiles[c.y1 * d.w + mx1 - 1] === 1)
    ));
  }
  function sideCaveEdge(d, c) {
    var n = 0;
    for (var x = c.x0; x < c.x1; x++) if (blocksBypass(d.tiles[(c.y0 - 1) * d.w + x])) n++;
    for (var y = c.y0; y < c.y1; y++) {
      if (blocksBypass(d.tiles[y * d.w + c.x0 - 1])) n++;
      if (blocksBypass(d.tiles[y * d.w + c.x1])) n++;
    }
    return n;
  }

  function findSideCave(d, pw, ph, existing, rng, pal, existingStructs, baseSpawnExit) {
    var mask = root.ABZones.walkMask(d), seen = sideReach(d), cands = [];
    var sx = d.spawn ? d.spawn.x : d.w * .25, sy = d.spawn ? d.spawn.y : d.h * .5;
    for (var y = 4; y <= d.h - ph - 4; y++) {
      for (var x = 4; x <= d.w - pw - 4; x++) {
        var box = { x0: x, y0: y, x1: x + pw, y1: y + ph + 2 };
        var c = { x0: x, y0: y, x1: x + pw, y1: y + ph, box: box, score: 0, walls: false };
        if (sideWalkHits(d, mask, c)) continue;
        var cx = x + pw / 2, cy = y + ph / 2;
        var dist = Math.hypot(cx - sx, cy - sy);
        c.score = Math.abs(dist - 20) - Math.min(10, sideCaveEdge(d, c) * .65);
        var apronMask = { x0: Math.floor(cx) - 1, x1: Math.floor(cx) + 1, y0: c.y1, y1: c.y1 + 1 };
        // The immediate doorway itself should also be off the through-route.
        if (sideWalkHits(d, mask, apronMask)) continue;
        if (sideCaveApproach(d, c, seen, false) && isRegionValid(d, box, existing)) {
          cands.push(c);
          continue;
        }
        // A cave can be tucked into inner terrain to create a side alcove, without opening lava or buildings.
        if (!sideCaveApproach(d, c, seen, true)) continue;
        var tilesCopy = [], walls = 0, bad = false;
        for (var ty = box.y0; ty < box.y1; ty++) for (var tx = box.x0; tx < box.x1; tx++) {
          var ti = ty * d.w + tx;
          if (d.tiles[ti] === 1 && tx > 1 && ty > 1 && tx < d.w - 2 && ty < d.h - 2) {
            tilesCopy.push(ti); d.tiles[ti] = 3; walls++;
          }
        }
        if (walls) bad = !isRegionValid(d, box, existing);
        else bad = true;
        for (var j = 0; j < tilesCopy.length; j++) d.tiles[tilesCopy[j]] = 1;
        if (bad || walls > pw * ph * .65) continue;
        c.walls = true;
        c.score += 5 + walls * .35;
        cands.push(c);
      }
    }
    var jitter = rng(); // preserve a deterministic variation without using the gameplay random stream
    cands.forEach(function (c) {
      c.score += (((c.x0 * 73856093) ^ (c.y0 * 19349663)) >>> 0) % 100 / 100 * 1.5 * jitter;
    });
    cands.sort(function (a, b) { return a.score - b.score; });
    for (var i = 0; i < cands.length; i++) {
      var pick = cands[i], struct = makeCave(pick, pal);
      if (!detourOk(d, struct, existingStructs || [], baseSpawnExit)) continue;
      return pick;
    }
    return null;
  }

  // Dense branching maps: carve a side alcove into the terrain rather than drop the cave
  // or put it across a walkway.
  function findSideCaveAlcove(d, pw, ph, pal, baseSpawnExit) {
    var mask = root.ABZones.walkMask(d), seen = sideReach(d), cands = [];
    var sx = d.spawn ? d.spawn.x : d.w * .25, sy = d.spawn ? d.spawn.y : d.h * .5;
    for (var y = 3; y + ph + 2 < d.h - 2; y++) {
      for (var x = 3; x + pw < d.w - 2; x++) {
        var c = { x0: x, y0: y, x1: x + pw, y1: y + ph, score: 0, sideCarve: true };
        if (sideWalkHits(d, mask, c)) continue;
        if (d.spawn && pointInRect(d.spawn.x, d.spawn.y, c, 2.5)) continue;
        if (d.exit && pointInRect(d.exit.x, d.exit.y, c, 2.5)) continue;
        var mx = Math.floor(x + pw / 2) - 1;
        var apron = { x0: mx, y0: c.y1, x1: mx + 2, y1: c.y1 + 2 };
        var full = { x0: x, y0: y, x1: x + pw, y1: c.y1 + 2 };
        var bad = false, carved = 0;
        for (var ty = y; ty < c.y1 && !bad; ty++) for (var tx = x; tx < x + pw; tx++) {
          var t = d.tiles[ty * d.w + tx];
          if (t === 4 || t === 5 || t === 7) { bad = true; break; }
          if (blocksBypass(t)) carved++;
        }
        if (bad) continue;
        var connected = false;
        for (var ay = apron.y0; ay < apron.y1 && !bad; ay++) for (var ax = apron.x0; ax < apron.x1; ax++) {
          var at = d.tiles[ay * d.w + ax];
          if (at === 4 || at === 5 || at === 7) { bad = true; break; }
          if (seen[ay * d.w + ax]) { connected = true; continue; }
          var dirs = [[1, 0], [-1, 0], [0, 1]];
          for (var k = 0; k < dirs.length; k++) {
            var nx = ax + dirs[k][0], ny = ay + dirs[k][1];
            if (nx >= 0 && ny >= c.y1 && nx < d.w && ny < d.h && seen[ny * d.w + nx]) connected = true;
          }
        }
        if (bad || !connected) continue;
        for (var pi = 0; pi < (d.props || []).length && !bad; pi++) {
          var pr = d.props[pi]; if (!pr) continue;
          var px = pr.sideFrom ? pr.sideFrom[0] : pr.x, py = pr.sideFrom ? pr.sideFrom[1] : pr.y;
          if (pointInRect(px, py, full, pr.kind === "setpiece" ? 3 : 1.2)) bad = true;
        }
        if (bad) continue;
        if ((d.ravines || []).some(function (rv) {
          return rectsOverlap(full, { x0: rv.x - (rv.halfW || 2.1), x1: rv.x + (rv.halfW || 2.1), y0: rv.y - (rv.halfL || 9.2), y1: rv.y + (rv.halfL || 9.2) }, 1);
        })) continue;
        var zs = (root.ASHBOUND_DATA || {}).zoneshape;
        if (zs && zs.elevation && zs.elevation.freestandingPlateaus === true && d._sidePlateaus) {
          if (d._sidePlateaus.some(function (pl) { return rectsOverlap(full, pl, 1); })) continue;
        }
        c.score = carved * .45 + Math.abs(Math.hypot(x + pw / 2 - sx, y + ph / 2 - sy) - 20) * .25;
        cands.push(c);
      }
    }
    cands.sort(function (a, b) { return a.score - b.score; });
    for (var i = 0; i < cands.length && i < 60; i++) {
      var pick = cands[i], changed = [];
      var cx0 = Math.floor((pick.x0 + pick.x1) / 2) - 1;
      for (var yy = pick.y0; yy < pick.y1 + 2; yy++) for (var xx = pick.x0; xx < pick.x1; xx++) {
        if (yy >= pick.y1 && (xx < cx0 || xx >= cx0 + 2)) continue;
        var idx = yy * d.w + xx;
        if (d.tiles[idx] === 1 || d.tiles[idx] === 2 || d.tiles[idx] === 3) {
          changed.push([idx, d.tiles[idx]]); d.tiles[idx] = 0;
        }
      }
      var ok = detourOk(d, makeCave(pick, pal), [], baseSpawnExit);
      for (var j = 0; j < changed.length; j++) d.tiles[changed[j][0]] = changed[j][1];
      if (ok) return pick;
    }
    return null;
  }

  function findPlacement(d, pw, ph, extraSouth, existing, rng, preferNearSpawn, kind, pal, existingStructs, baseSpawnExit) {
    if (kind === "cave" && root.ABZones && root.ABZones.walkMask) {
      var side = findSideCave(d, pw, ph, existing, rng, pal, existingStructs, baseSpawnExit);
      var zs0 = (root.ASHBOUND_DATA || {}).zoneshape;
      if (!side) {
        if (zs0 && zs0.elevation && zs0.elevation.freestandingPlateaus === true) d._sidePlateaus = existing;
        try { side = findSideCaveAlcove(d, pw, ph, pal, baseSpawnExit); }
        finally { if (d._sidePlateaus) delete d._sidePlateaus; }
      }
      if (side) { side.sideCarve = true; return side; }
      return null;
    }
    var sx = d.spawn ? d.spawn.x : d.w * 0.25;
    var sy = d.spawn ? d.spawn.y : d.h * 0.5;
    var cands = [];
    // Deterministic candidate grid scan (step 2) so placement is fast and guaranteed
    for (var y = 4; y <= d.h - ph - extraSouth - 4; y += 2) {
      for (var x = 4; x <= d.w - pw - 4; x += 2) {
        var box = { x0: x, y0: y, x1: x + pw, y1: y + ph + extraSouth };
        if (!isRegionValid(d, box, existing)) continue;
        var cx = x + pw * 0.5, cy = y + ph * 0.5;
        var dist = Math.hypot(cx - sx, cy - sy);
        var ideal = preferNearSpawn ? 13 : 20;
        var score = Math.abs(dist - ideal) + rng() * 3.5;
        cands.push({ x0: x, y0: y, x1: x + pw, y1: y + ph, box: box, score: score });
      }
    }
    cands.sort(function (a, b) { return a.score - b.score; });
    var thresholds = [5, 4, 3];
    for (var t = 0; t < thresholds.length; t++) {
      for (var i = 0; i < cands.length; i++) {
        var c = cands[i];
        if (!corridorOk(d, c.box, thresholds[t])) continue;
        var struct = kind === "cave" ? makeCave(c, pal) : makePlateau(c, pal);
        if (!detourOk(d, struct, existingStructs || [], baseSpawnExit)) continue;
        return c;
      }
    }
    return null;
  }

  function clearTiles(d, x0, y0, x1, y1) {
    var w = d.w, h = d.h, tiles = d.tiles;
    for (var y = Math.max(1, Math.floor(y0)); y <= Math.min(h - 2, Math.floor(y1 - 0.001)); y++) {
      for (var x = Math.max(1, Math.floor(x0)); x <= Math.min(w - 2, Math.floor(x1 - 0.001)); x++) {
        var idx = y * w + x;
        var tv = tiles[idx];
        // Clear trees (2) and rocks (3) into walkable floor (0)
        if (tv === 2 || tv === 3) tiles[idx] = 0;
      }
    }
  }

  function makePlateau(place, pal) {
    var x0 = place.x0, y0 = place.y0, x1 = place.x1, y1 = place.y1;
    var w = x1 - x0, h = y1 - y0;
    var rampW = 2.2, rampL = 2.0;
    var rx0 = x0 + (w - rampW) * 0.5;
    var rx1 = rx0 + rampW;
    var ry0 = y1;
    var ry1 = y1 + rampL;

    // Cliff-edge & ramp-curb collision segments
    var segs = [
      [x0, y0, x1, y0],       // North cliff
      [x0, y0, x0, y1],       // West cliff
      [x1, y0, x1, y1],       // East cliff
      [x0, y1, rx0, y1],      // South-west cliff
      [rx1, y1, x1, y1],      // South-east cliff
      [rx0, ry0, rx0, ry1 - 0.28], // Ramp west curb
      [rx1, ry0, rx1, ry1 - 0.28]  // Ramp east curb
    ];
    return {
      x0: x0, y0: y0, x1: x1, y1: y1, w: w, h: h,
      rx0: rx0, rx1: rx1, ry0: ry0, ry1: ry1,
      pal: pal,
      segs: segs,
      box: { x0: x0 - 1, y0: y0 - 1, x1: x1 + 1, y1: ry1 + 1 }
    };
  }

  function makeCave(place, pal) {
    var x0 = place.x0, y0 = place.y0, x1 = place.x1, y1 = place.y1;
    var w = x1 - x0, h = y1 - y0;
    var archW = 2.6;
    var ex0 = x0 + (w - archW) * 0.5;
    var ex1 = ex0 + archW;
    var pad = 0.32;
    var segs = [
      [x0 + pad, y0 + pad, x1 - pad, y0 + pad],     // North cave wall
      [x0 + pad, y0 + pad, x0 + pad, y1 - 0.1],     // West cave wall
      [x1 - pad, y0 + pad, x1 - pad, y1 - 0.1],     // East cave wall
      [x0 + pad, y1 - 0.1, ex0, y1 - 0.1],          // South-left arch pillar
      [ex1, y1 - 0.1, x1 - pad, y1 - 0.1]           // South-right arch pillar
    ];
    return {
      x0: x0, y0: y0, x1: x1, y1: y1, w: w, h: h,
      ex0: ex0, ex1: ex1,
      pal: pal,
      segs: segs,
      roofAlpha: 1.0,
      inside: false,
      sconces: [
        { x: x0 + 1.15, y: y0 + 1.1 },
        { x: x1 - 1.15, y: y0 + 1.1 },
        { x: ex0 - 0.35, y: y1 - 0.45 },
        { x: ex1 + 0.35, y: y1 - 0.45 }
      ],
      box: { x0: x0 - 1, y0: y0 - 1, x1: x1 + 1, y1: y1 + 1.5 }
    };
  }

  function nudgeStuckEntities(d, data) {
    var list = d.monsters;
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m || m.dead) continue;
      if (blocked(d, m.x, m.y, m.radius || 0.35)) {
        // Nudge safely onto nearest clear offset
        var moved = false;
        for (var rad = 0.8; rad <= 3.2 && !moved; rad += 0.8) {
          for (var a = 0; a < 8; a++) {
            var ang = (a / 8) * Math.PI * 2;
            var nx = m.x + Math.cos(ang) * rad;
            var ny = m.y + Math.sin(ang) * rad;
            if (nx > 2 && ny > 2 && nx < d.w - 2 && ny < d.h - 2 && !blocked(d, nx, ny, m.radius || 0.35)) {
              var tv = d.tiles[Math.floor(ny) * d.w + Math.floor(nx)];
              if (tv === 0 || tv === 6) {
                m.x = nx; m.y = ny;
                moved = true;
                break;
              }
            }
          }
        }
      }
    }
  }

  function ensure(d) {
    if (!d) return null;
    if (d._elevData !== undefined) return d._elevData;
    if (!isOutdoorWild(d)) {
      d._elevData = null;
      return null;
    }
    var seed = hashStr((d.id || "wild") + ":" + (d.seed || 1) + ":" + d.w + "x" + d.h);
    var rng = mulberry32(seed);
    var pal = d.palette || "wood";
    var data = { plateaus: [], caves: [], pal: pal, seed: seed };
    var placed = [];

    // 1) Place primary raised plateau with south-facing stone ramp
    var baseSpawnExit = (d.spawn && d.exit) ? pathLen(d, Math.floor(d.spawn.x), Math.floor(d.spawn.y), Math.floor(d.exit.x), Math.floor(d.exit.y), null) : -1;
    var built = [];
    var p1 = findPlacement(d, 6, 5, 3, placed, rng, true, "plateau", pal, built, baseSpawnExit);
    if (p1) {
      var pl1 = makePlateau(p1, pal);
      data.plateaus.push(pl1);
      placed.push(pl1.box);
      built.push(pl1);
      // Clear trees/rocks on plateau top, ramp, and 1.5-tile ramp landing apron
      clearTiles(d, pl1.x0, pl1.y0, pl1.x1, pl1.y1);
      clearTiles(d, pl1.rx0 - 1.0, pl1.ry0, pl1.rx1 + 1.0, pl1.ry1 + 2.2);
    }

    // 2) Place walk-in cutaway cave / grotto
    var c1 = findPlacement(d, 7, 6, 2, placed, rng, false, "cave", pal, built, baseSpawnExit);
    if (c1) {
      var cv1 = makeCave(c1, pal);
      data.caves.push(cv1);
      placed.push(cv1.box);
      built.push(cv1);
      // Clear interior and entrance apron so player walks right in smoothly
      if (c1.sideCarve) {
        for (var sy1 = cv1.y0; sy1 < cv1.y1 + 2; sy1++) for (var sx1 = cv1.x0; sx1 < cv1.x1; sx1++) {
          if (sy1 >= cv1.y1 && (sx1 < Math.floor(cv1.ex0 - .8) || sx1 > Math.floor(cv1.ex1 + .8 - .001))) continue;
          if (d.tiles[sy1 * d.w + sx1] === 1) d.tiles[sy1 * d.w + sx1] = 0;
        }
      }
      clearTiles(d, cv1.x0, cv1.y0, cv1.x1, cv1.y1);
      clearTiles(d, cv1.ex0 - 0.8, cv1.y1, cv1.ex1 + 0.8, cv1.y1 + 2.0);
      if (c1.sideCarve) {
        // Keep the existing woodland rim around any newly opened side ground.
        for (var ry1 = cv1.y0; ry1 < cv1.y1 + 2; ry1++) for (var rx1 = cv1.x0; rx1 < cv1.x1; rx1++) {
          if (!tileWalkable(d, rx1, ry1)) continue;
          for (var oy1 = -1; oy1 <= 1; oy1++) for (var ox1 = -1; ox1 <= 1; ox1++) {
            var nx1 = rx1 + ox1, ny1 = ry1 + oy1;
            if (nx1 > 0 && ny1 > 0 && nx1 < d.w - 1 && ny1 < d.h - 1 && d.tiles[ny1 * d.w + nx1] === 1)
              d.tiles[ny1 * d.w + nx1] = 3;
          }
        }
      }
    }

    // 3) Optional second smaller plateau on larger zones
    if (d.w >= 44 && d.h >= 40) {
      var p2 = findPlacement(d, 5, 4, 3, placed, rng, false, "plateau", pal, built, baseSpawnExit);
      if (p2) {
        var pl2 = makePlateau(p2, pal);
        data.plateaus.push(pl2);
        placed.push(pl2.box);
        clearTiles(d, pl2.x0, pl2.y0, pl2.x1, pl2.y1);
        clearTiles(d, pl2.rx0 - 1.0, pl2.ry0, pl2.rx1 + 1.0, pl2.ry1 + 2.2);
      }
    }

    // Keep the deterministic legacy layout for retained caves, then omit the freestanding
    // plateaus entirely. Their former footprints remain normal painted, walkable ground.
    var zs = (root.ASHBOUND_DATA || {}).zoneshape;
    var plateausEnabled = !!(zs && zs.elevation && zs.elevation.freestandingPlateaus === true);
    if (!plateausEnabled) {
      data.plateaus = [];
    }
    d._elevData = (data.plateaus.length || data.caves.length) ? data : null;
    if (d._elevData) nudgeStuckEntities(d, d._elevData);
    return d._elevData;
  }

  function elevAt(d, x, y) {
    var data = ensure(d);
    if (!data || !data.plateaus.length) return 0;
    for (var i = 0; i < data.plateaus.length; i++) {
      var pl = data.plateaus[i];
      if (x >= pl.x0 && x <= pl.x1 && y >= pl.y0 && y <= pl.y1) return 1.0;
      if (x >= pl.rx0 && x <= pl.rx1 && y >= pl.ry0 && y <= pl.ry1) {
        var t = 1.0 - (y - pl.ry0) / (pl.ry1 - pl.ry0);
        return t < 0 ? 0 : (t > 1 ? 1 : t);
      }
    }
    return 0;
  }

  function liftPx(d, x, y, s, cam) {
    if (!cam || !cam.on) return 0;
    var el = elevAt(d, x, y);
    if (el <= 0) return 0;
    return el * ELEV_H * (cam.hs || 1) * (cam.cp || 0.819) * s;
  }

  function blocked(d, x, y, r) {
    var data = ensure(d);
    if (!data) return false;
    var rr = (r || 0.32);
    var r2 = rr * rr;
    for (var i = 0; i < data.plateaus.length; i++) {
      var pl = data.plateaus[i];
      if (x < pl.x0 - rr - 0.2 || x > pl.x1 + rr + 0.2 || y < pl.y0 - rr - 0.2 || y > pl.ry1 + rr + 0.2) continue;
      for (var j = 0; j < pl.segs.length; j++) {
        var sg = pl.segs[j];
        if (distPtSegSq(x, y, sg[0], sg[1], sg[2], sg[3]) < r2) return true;
      }
    }
    for (var k = 0; k < data.caves.length; k++) {
      var cv = data.caves[k];
      if (x < cv.x0 - rr - 0.2 || x > cv.x1 + rr + 0.2 || y < cv.y0 - rr - 0.2 || y > cv.y1 + rr + 0.2) continue;
      for (var m = 0; m < cv.segs.length; m++) {
        var cs = cv.segs[m];
        if (distPtSegSq(x, y, cs[0], cs[1], cs[2], cs[3]) < r2) return true;
      }
    }
    return false;
  }

  function inCave(cv, x, y) {
    return x > cv.x0 + 0.12 && x < cv.x1 - 0.12 && y > cv.y0 + 0.12 && y < cv.y1 + 0.35;
  }

  // TTPC-315: also fade the keep roof when the hero walks behind it so the stone building never covers the hero
  function occludesHero(cv, x, y) {
    return x >= cv.x0 - 2.2 && x <= cv.x1 + 0.8 && y >= cv.y0 - 2.4 && y <= cv.y1 + 0.35;
  }

  function tick(d, player, dt) {
    var data = ensure(d);
    if (!data || !player) return;
    var step = Math.min(1, Math.max(0.016, dt || 0.016) * ROOF_FADE_SPEED);
    for (var i = 0; i < data.caves.length; i++) {
      var cv = data.caves[i];
      var inside = inCave(cv, player.x, player.y);
      var behind = !inside && occludesHero(cv, player.x, player.y);
      cv.inside = inside;
      var target = inside ? ROOF_FADE_IN : (behind ? 0.24 : 1.0);
      cv.roofAlpha += (target - cv.roofAlpha) * step;
      if (Math.abs(target - cv.roofAlpha) < 0.004) cv.roofAlpha = target;
    }
  }

  // ---------- Cached Offscreen Baking (0 steady-state re-bakes) ----------
  function cachePut(key, val) {
    if (cache.size >= CACHE_MAX) {
      var first = cache.keys().next().value;
      if (first !== undefined) cache.delete(first);
    }
    cache.set(key, val);
  }

  function makePoly(ctx, pts, fill, stroke, lw, alpha) {
    ctx.save();
    if (alpha != null) ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
    ctx.restore();
  }

  function paintRockGrain(ctx, polyPts, rng, baseDark, baseLight, accentCol, count, k) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(polyPts[0].x, polyPts[0].y);
    for (var i = 1; i < polyPts.length; i++) ctx.lineTo(polyPts[i].x, polyPts[i].y);
    ctx.closePath();
    ctx.clip();

    var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (var j = 0; j < polyPts.length; j++) {
      if (polyPts[j].x < minX) minX = polyPts[j].x;
      if (polyPts[j].x > maxX) maxX = polyPts[j].x;
      if (polyPts[j].y < minY) minY = polyPts[j].y;
      if (polyPts[j].y > maxY) maxY = polyPts[j].y;
    }
    var bw = Math.max(1, maxX - minX), bh = Math.max(1, maxY - minY);

    // Layered mottled stone/earth brush blotches
    for (var b = 0; b < count; b++) {
      var bx = minX + rng() * bw;
      var by = minY + rng() * bh;
      var rx = k * (0.08 + rng() * 0.28);
      var ry = rx * (0.45 + rng() * 0.35);
      ctx.fillStyle = b % 3 === 0 ? baseDark : (b % 3 === 1 ? baseLight : accentCol);
      ctx.globalAlpha = b % 3 === 2 ? (0.14 + rng() * 0.16) : (0.18 + rng() * 0.22);
      ctx.beginPath();
      ctx.ellipse(bx, by, rx, ry, (rng() - 0.5) * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine rocky grit / pebble speckles
    var specks = Math.min(260, Math.round(count * 2.2));
    for (var sp = 0; sp < specks; sp++) {
      var sx = minX + rng() * bw;
      var sy = minY + rng() * bh;
      var sr = Math.max(0.7, k * (0.015 + rng() * 0.032));
      ctx.fillStyle = sp % 2 === 0 ? "rgba(0,0,0,0.42)" : "rgba(255,236,210,0.16)";
      ctx.globalAlpha = 0.35 + rng() * 0.35;
      ctx.fillRect(sx, sy, sr, sr * 0.8);
    }

    // Irregular weathered fracture veins
    var cracks = Math.max(3, Math.round(count * 0.18));
    ctx.strokeStyle = "rgba(10,7,5,0.62)";
    ctx.lineWidth = Math.max(0.8, k * 0.018);
    ctx.globalAlpha = 0.65;
    for (var c = 0; c < cracks; c++) {
      var cx = minX + rng() * bw, cy = minY + rng() * bh;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      var segs = 2 + Math.floor(rng() * 3);
      for (var sg = 0; sg < segs; sg++) {
        cx += (rng() - 0.5) * k * 0.7;
        cy += (rng() - 0.5) * k * 0.42;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }


  // ---------- v94b texture upgrade: pixel-level painterly bakes (bake-time only, cached) ----------
  function hexRgb(h) {
    h = String(h || "#000000").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var v = parseInt(h, 16) || 0;
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function h2(ix, iy, sd) {
    var h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(sd | 0, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function vn(x, y, sd) {
    var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    var a = h2(ix, iy, sd), b = h2(ix + 1, iy, sd), c = h2(ix, iy + 1, sd), d = h2(ix + 1, iy + 1, sd);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  function fbm(x, y, sd) {
    return vn(x, y, sd) * 0.52 + vn(x * 2.07 + 5.1, y * 2.07 + 1.7, sd + 11) * 0.29 + vn(x * 4.21 + 9.3, y * 4.21 + 3.9, sd + 23) * 0.19;
  }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function makePainter(ctx, W, H, ox, oy, k, cam) {
    var mask = document.createElement("canvas");
    mask.width = W; mask.height = H;
    var mc = mask.getContext("2d", { willReadFrequently: true });
    var c = cam.c, sn = cam.sn, p = cam.p, hz = (cam.hs || 1) * (cam.cp || 0.819);
    var P = {
      region: function (pts, id) {
        mc.fillStyle = "rgb(" + id + ",0,0)";
        mc.beginPath(); mc.moveTo(pts[0].x, pts[0].y);
        for (var i = 1; i < pts.length; i++) mc.lineTo(pts[i].x, pts[i].y);
        mc.closePath(); mc.fill();
      },
      horiz: function (px, py, z) {
        var sx = (px + 0.5 - ox) / k, sy = (py + 0.5 - oy) / k + z * hz, Y = sy / p;
        return [sx * c + Y * sn, -sx * sn + Y * c];
      },
      planeY: function (px, py, wy) {
        var sx = (px + 0.5 - ox) / k, sy = (py + 0.5 - oy) / k;
        var wx = (sx + wy * sn) / c;
        return [wx, ((wx * sn + wy * c) * p - sy) / hz];
      },
      planeX: function (px, py, wx) {
        var sx = (px + 0.5 - ox) / k, sy = (py + 0.5 - oy) / k;
        var wy = (wx * c - sx) / sn;
        return [wy, ((wx * sn + wy * c) * p - sy) / hz];
      },
      apply: function (shader) {
        var md = mc.getImageData(0, 0, W, H).data;
        var img = ctx.getImageData(0, 0, W, H), D = img.data;
        var out = [0, 0, 0];
        for (var py = 0; py < H; py++) {
          for (var px = 0; px < W; px++) {
            var q = (py * W + px) * 4;
            var id = md[q];
            if (!id || md[q + 3] < 128) continue;
            if (shader(id, px, py, out) === false) continue;
            D[q] = out[0] < 0 ? 0 : out[0] > 255 ? 255 : out[0];
            D[q + 1] = out[1] < 0 ? 0 : out[1] > 255 ? 255 : out[1];
            D[q + 2] = out[2] < 0 ? 0 : out[2] > 255 ? 255 : out[2];
            if (D[q + 3] < 255) D[q + 3] = 255;
          }
        }
        ctx.putImageData(img, 0, 0);
      }
    };
    return P;
  }

  function setOut(out, col) { out[0] = col[0]; out[1] = col[1]; out[2] = col[2]; }

  // Ash-stone masonry in face coords (u along face, z height). Returns rgb.
  function masonry(u, z, sd, base, dark, light, courseH, blockW, out, moss, mossAmt) {
    var row = Math.floor(z / courseH);
    var uu = u + (row & 1 ? blockW * 0.5 : 0) + (h2(row, 3, sd) - 0.5) * blockW * 0.18;
    var col = Math.floor(uu / blockW);
    var fu = uu / blockW - col, fz = z / courseH - row;
    var bw = 0.055 + h2(col, row, sd + 5) * 0.03, bh = 0.10 + h2(col, row, sd + 6) * 0.05;
    var joint = fu < bw || fz < bh;
    var tint = (h2(col, row, sd + 9) - 0.5) * 0.34;
    var g = fbm(u * 7.5, z * 7.5, sd + 2);
    var fine = h2(Math.floor(u * 90), Math.floor(z * 90), sd + 4);
    var c0 = mix3(base, tint > 0 ? light : dark, Math.abs(tint));
    c0 = mix3(c0, g > 0.5 ? light : dark, Math.abs(g - 0.5) * 0.55);
    if (fine > 0.9) c0 = mix3(c0, light, 0.35);
    else if (fine < 0.08) c0 = mix3(c0, dark, 0.45);
    if (joint) {
      c0 = mix3(dark, [0, 0, 0], 0.35);
      if (moss && h2(col * 3 + row, Math.floor(u * 14), sd + 8) > 1 - mossAmt * 1.6) c0 = mix3(c0, moss, 0.55);
    } else {
      // bevel: lit top edge of each block, shaded bottom/right
      if (fz > 1 - bh - 0.12) c0 = mix3(c0, light, 0.22);
      if (fz < bh + 0.08) c0 = mix3(c0, dark, 0.25);
      // chipped corners
      if (h2(col, row, sd + 12) > 0.72 && fu < bw + 0.12 && fz > 1 - bh - 0.16) c0 = mix3(c0, dark, 0.4);
    }
    // cracks across blocks
    var cr = Math.abs(fbm(u * 3.1 + 2, z * 3.1, sd + 31) - 0.5);
    if (cr < 0.018) c0 = mix3(c0, dark, 0.6);
    setOut(out, c0);
    return out;
  }

  function texturePlateau(cv, pl, cam, s, n, ox, oy, k) {
    var W = cv.width, H = cv.height, ctx = cv.getContext("2d", { willReadFrequently: true });
    var th = themeFor(pl.pal), sd = hashStr("pltex:" + pl.pal + ":" + pl.w + "x" + pl.h) & 65535;
    var pw = pl.w, ph = pl.h, eh = ELEV_H;
    var rlx0 = pl.rx0 - pl.x0, rlx1 = pl.rx1 - pl.x0, rL = pl.ry1 - pl.ry0, steps = 6;
    var c = cam.c, sn = cam.sn, p = cam.p, hz = (cam.hs || 1) * (cam.cp || 0.819);
    function X(wx, wy, wz) { return { x: ox + (wx * c - wy * sn) * k, y: oy + ((wx * sn + wy * c) * p - (wz || 0) * hz) * k }; }
    var P = makePainter(ctx, W, H, ox, oy, k, cam);
    var ember = pl.pal === "wood" || pl.pal === "kiln" || pl.pal === "orchard";
    var vein = hexRgb(th.sconce), moss = hexRgb(th.moss), mossHi = hexRgb(th.mossHi);
    var gDark = mix3(hexRgb(th.topAlt), hexRgb(th.cliffDark), 0.55), gMid = mix3(hexRgb(th.topBase), hexRgb(th.cliffDark), 0.28), gHi = hexRgb(th.topHi);
    var stBase = mix3(hexRgb(th.rampTop), hexRgb(th.cliffS), 0.35), stLight = hexRgb(th.rampEdge), stDark = hexRgb(th.cliffDark);

    P.region([X(0, 0, eh), X(pw, 0, eh), X(pw, ph, eh), X(0, ph, eh)], 1);
    P.region([X(0, ph, 0), X(rlx0, ph, 0), X(rlx0, ph, eh), X(0, ph, eh)], 2);
    P.region([X(rlx1, ph, 0), X(pw, ph, 0), X(pw, ph, eh), X(rlx1, ph, eh)], 3);
    P.region([X(pw, 0, 0), X(pw, ph, 0), X(pw, ph, eh), X(pw, 0, eh)], 4);
    P.region([X(rlx1, ph, 0), X(rlx1, ph + rL, 0), X(rlx1, ph + rL, 0.06), X(rlx1, ph, eh)], 5);
    for (var st = 0; st < steps; st++) {
      var ya = ph + (st / steps) * rL, yb = ph + ((st + 1) / steps) * rL;
      var zTop = eh * (1 - st / steps), zBot = eh * (1 - (st + 1) / steps);
      P.region([X(rlx0, yb, zBot), X(rlx1, yb, zBot), X(rlx1, yb, zTop), X(rlx0, yb, zTop)], 20 + st);
      P.region([X(rlx0, ya, zTop), X(rlx1, ya, zTop), X(rlx1, yb, zTop), X(rlx0, yb, zTop)], 10 + st);
    }

    P.apply(function (id, px, py, out) {
      if (id === 1) {
        var w = P.horiz(px, py, eh), wx = w[0], wy = w[1];
        if (wx < -0.05 || wy < -0.05 || wx > pw + 0.05 || wy > ph + 0.05) return false;
        var n1 = fbm(wx * 1.35, wy * 1.35, sd), n2 = fbm(wx * 3.6 + 4, wy * 3.6 + 2, sd + 7);
        var col = mix3(gDark, gMid, clamp01((n1 - 0.28) * 2.1));
        col = mix3(col, n2 > 0.5 ? gHi : gDark, Math.abs(n2 - 0.5) * 0.7);
        var gx = Math.floor(wx * k * 0.62), gy = Math.floor(wy * k * 0.62), gr = h2(gx, gy, sd + 3);
        if (gr > 0.86) col = mix3(col, gHi, 0.42);
        else if (gr < 0.13) col = mix3(col, [6, 4, 3], 0.5);
        var gr2 = h2(Math.floor(wx * k * 0.3) + 77, Math.floor(wy * k * 0.3), sd + 13);
        if (gr2 > 0.955) col = mix3(col, stLight, 0.5);
        var cr = Math.abs(fbm(wx * 2.3 + 11, wy * 2.3 + 5, sd + 19) - 0.5);
        if (cr < 0.022) col = mix3(col, [8, 5, 4], 0.72);
        else if (cr < 0.04) col = mix3(col, gDark, 0.35);
        var mp = fbm(wx * 0.95 + 21, wy * 0.95 + 8, sd + 29);
        if (mp > 0.6) {
          var mt = clamp01((mp - 0.6) * 4.2) * (0.55 + 0.45 * h2(gx, gy, sd + 31));
          col = mix3(col, h2(gx + 5, gy, sd + 33) > 0.6 ? mossHi : moss, mt * 0.8);
        }
        var vr = Math.abs(fbm(wx * 1.7 + 31, wy * 1.7 + 17, sd + 41) - 0.5);
        var vmask = fbm(wx * 0.8 + 51, wy * 0.8 + 23, sd + 43);
        if (vr < 0.016 && vmask > 0.5) {
          var vt = (1 - vr / 0.016) * clamp01((vmask - 0.5) * 5);
          col = mix3(col, mix3(vein, [120, 40, 16], 0.35), ember ? 0.25 + vt * 0.45 : 0.12 + vt * 0.2);
        } else if (vr < 0.032 && ember && vmask > 0.5) col = mix3(col, [90, 34, 16], 0.22);
        var inRamp = wx >= rlx0 && wx <= rlx1;
        var dS = inRamp ? 99 : ph - wy;
        var dW = wx, dE = pw - wx, dN = wy;
        var dEdge = Math.min(dW, dE, dN, dS);
        var chip = (fbm(wx * 6.5, wy * 6.5, sd + 53) - 0.5) * 0.16;
        var cw0 = 0.40 + chip;
        if (dEdge < cw0) {
          var along = (dEdge === dN || dEdge === dS) ? wx : wy;
          var bi = Math.floor(along / 0.52), fb = along / 0.52 - bi;
          var cc = mix3(stBase, stLight, 0.18 + h2(bi, 1, sd + 57) * 0.22);
          var gg = fbm(wx * 9, wy * 9, sd + 59);
          cc = mix3(cc, gg > 0.5 ? stLight : stDark, Math.abs(gg - 0.5) * 0.6);
          if (fb < 0.07 || fb > 0.95) cc = mix3(stDark, [0, 0, 0], 0.3);
          if (dEdge < 0.07 + chip * 0.4) cc = mix3(cc, stLight, 0.45);
          if (dEdge > cw0 - 0.06) cc = mix3(cc, [0, 0, 0], 0.45);
          if (h2(bi, Math.floor(dEdge * 20), sd + 61) > 0.8 && dEdge < 0.16) cc = mix3(cc, stDark, 0.5);
          col = cc;
        } else if (dEdge < cw0 + 0.28) {
          col = mix3(col, [0, 0, 0], (1 - (dEdge - cw0) / 0.28) * 0.38);
        }
        setOut(out, col);
        return true;
      }
      if (id === 2 || id === 3 || id === 4 || id === 5) {
        var f = id === 4 || id === 5 ? P.planeX(px, py, id === 4 ? pw : rlx1) : P.planeY(px, py, ph);
        var u = f[0], z = f[1];
        masonry(u, z, sd + id, id === 4 || id === 5 ? hexRgb(th.cliffE) : hexRgb(th.cliffS), hexRgb(th.cliffDark), hexRgb(th.rim), 0.29, 0.62, out, moss, 0.35);
        var top = id === 5 ? eh * clamp01(1 - (u - ph) / rL) : eh;
        if (z > top - 0.07) { out[0] *= 0.62; out[1] *= 0.62; out[2] *= 0.62; }
        if (z < 0.12) { var ao = 0.55 + 0.45 * (z / 0.12); out[0] *= ao; out[1] *= ao; out[2] *= ao; }
        if (z > top - 0.2 && h2(Math.floor(u * 9), id, sd + 71) > 0.55) {
          var mm = mix3([out[0], out[1], out[2]], moss, 0.45 * clamp01((z - (top - 0.2)) / 0.14));
          setOut(out, mm);
        }
        return true;
      }
      if (id >= 20 && id < 20 + steps) {
        var si = id - 20, yb2 = ph + ((si + 1) / steps) * rL;
        var zT = eh * (1 - si / steps), zB = eh * (1 - (si + 1) / steps);
        var fr = P.planeY(px, py, yb2);
        masonry(fr[0], fr[1], sd + 80 + si, hexRgb(th.rampFace), stDark, stLight, Math.max(0.08, (zT - zB)), 0.55, out, moss, 0.3);
        var lip = clamp01((zT - fr[1]) / Math.max(0.02, (zT - zB) * 0.35));
        var dk = 1 - (1 - lip) * 0.55;
        out[0] *= dk; out[1] *= dk; out[2] *= dk;
        return true;
      }
      if (id >= 10 && id < 10 + steps) {
        var sj = id - 10, zTj = eh * (1 - sj / steps);
        var ya2 = ph + (sj / steps) * rL, yb3 = ph + ((sj + 1) / steps) * rL;
        var t = P.horiz(px, py, zTj), tx = t[0], ty = t[1];
        var tc = mix3(stBase, stLight, 0.1 + h2(sj, Math.floor(tx * 2), sd + 90) * 0.18);
        var tg = fbm(tx * 8, ty * 8, sd + 91), tf = h2(Math.floor(tx * k * 0.6), Math.floor(ty * k * 0.6), sd + 92);
        tc = mix3(tc, tg > 0.5 ? stLight : stDark, Math.abs(tg - 0.5) * 0.65);
        if (tf > 0.88) tc = mix3(tc, stLight, 0.4); else if (tf < 0.1) tc = mix3(tc, stDark, 0.5);
        var jx = rlx0 + (rlx1 - rlx0) * (sj % 2 ? 0.62 : 0.41), jx2 = rlx0 + (rlx1 - rlx0) * (sj % 2 ? 0.27 : 0.8);
        if (Math.abs(tx - jx) < 0.025 || Math.abs(tx - jx2) < 0.022) tc = mix3(stDark, [0, 0, 0], 0.35);
        var tcr = Math.abs(fbm(tx * 3.3 + sj, ty * 3.3, sd + 93) - 0.5);
        if (tcr < 0.02) tc = mix3(tc, stDark, 0.6);
        var mid = (rlx0 + rlx1) * 0.5, dm = Math.abs(tx - mid) / ((rlx1 - rlx0) * 0.5);
        if (dm < 0.62) { var wt = (1 - dm / 0.62); tc = mix3(tc, stLight, wt * 0.22); }
        var dBack = ty - ya2, dFront = yb3 - ty;
        if (dBack < 0.07) { tc = mix3(tc, [0, 0, 0], (1 - dBack / 0.07) * 0.5); if (h2(Math.floor(tx * 12), sj, sd + 94) > 0.62) tc = mix3(tc, moss, 0.4); }
        if (dFront < 0.06) tc = mix3(tc, stLight, 0.55);
        else if (dFront < 0.1) tc = mix3(tc, stLight, 0.2);
        if (dFront < 0.09 && h2(Math.floor(tx * 16), sj + 3, sd + 95) > 0.74) tc = mix3(tc, stDark, 0.55);
        if (tx - rlx0 < 0.05 || rlx1 - tx < 0.05) tc = mix3(tc, stDark, 0.3);
        setOut(out, tc);
        return true;
      }
      return false;
    });
  }

  function textureCaveFloor(cv, cave, cam, s, n, ox, oy, k) {
    var W = cv.width, H = cv.height, ctx = cv.getContext("2d", { willReadFrequently: true });
    var th = themeFor(cave.pal), sd = hashStr("cftex:" + cave.pal + ":" + cave.w + "x" + cave.h) & 65535;
    var cw = cave.w, ch = cave.h, ex0 = cave.ex0 - cave.x0, ex1 = cave.ex1 - cave.x0, wh = 0.82;
    var c = cam.c, sn = cam.sn, p = cam.p, hz = (cam.hs || 1) * (cam.cp || 0.819);
    function X(wx, wy, wz) { return { x: ox + (wx * c - wy * sn) * k, y: oy + ((wx * sn + wy * c) * p - (wz || 0) * hz) * k }; }
    var P = makePainter(ctx, W, H, ox, oy, k, cam);
    var moss = hexRgb(th.moss), mossHi = hexRgb(th.mossHi), vein = hexRgb(th.sconce);
    var fDark = mix3(hexRgb(th.caveFloor), [0, 0, 0], 0.2), fMid = hexRgb(th.caveFloorAlt), fHi = hexRgb(th.caveWallHi);
    P.region([X(0, 0, 0), X(cw, 0, 0), X(cw, ch, 0), X(0, ch, 0)], 1);
    P.region([X(ex0 - 0.15, ch - 0.2, 0), X(ex1 + 0.15, ch - 0.2, 0), X(ex1 + 0.4, ch + 0.95, 0), X(ex0 - 0.4, ch + 0.95, 0)], 2);
    P.region([X(0, 0, 0), X(cw, 0, 0), X(cw, 0, wh), X(0, 0, wh)], 3);
    P.region([X(0, 0, 0), X(0, ch, 0), X(0, ch, wh), X(0, 0, wh)], 4);
    P.apply(function (id, px, py, out) {
      if (id === 1 || id === 2) {
        var w = P.horiz(px, py, 0), wx = w[0], wy = w[1];
        var rowH = 0.82, colW = 0.9;
        var wob = (fbm(wx * 3.1, wy * 3.1, sd + 5) - 0.5) * 0.09;
        var row = Math.floor((wy + wob) / rowH), yy = (wy + wob) / rowH - row;
        var xs = wx + wob + (row & 1 ? colW * 0.5 : 0);
        var col = Math.floor(xs / colW), xx = xs / colW - col;
        var tone = h2(col, row, sd + 1);
        var c0 = mix3(fDark, fMid, 0.25 + tone * 0.6);
        if (id === 2) c0 = mix3(c0, hexRgb(th.rampFace), 0.45);
        var g = fbm(wx * 6.5, wy * 6.5, sd + 3);
        c0 = mix3(c0, g > 0.5 ? fHi : fDark, Math.abs(g - 0.5) * 0.6);
        var gx = Math.floor(wx * k * 0.6), gy = Math.floor(wy * k * 0.6), gr = h2(gx, gy, sd + 9);
        if (gr > 0.88) c0 = mix3(c0, fHi, 0.38); else if (gr < 0.11) c0 = mix3(c0, [0, 0, 0], 0.5);
        var crack = Math.abs(fbm(wx * 2.6 + 7, wy * 2.6 + 3, sd + 15) - 0.5);
        if (crack < 0.02) c0 = mix3(c0, [0, 0, 0], 0.6);
        var gw = 0.055 + h2(col, row, sd + 17) * 0.03;
        if (xx < gw || yy < gw * 1.2 || xx > 1 - gw * 0.5 || yy > 1 - gw * 0.6) {
          c0 = mix3(fDark, [0, 0, 0], 0.55);
          var mj = fbm(wx * 2.2 + 40, wy * 2.2, sd + 19);
          if (mj > 0.56) c0 = mix3(c0, mj > 0.66 ? mossHi : moss, 0.6);
        } else {
          if (yy < gw * 1.2 + 0.06) c0 = mix3(c0, fHi, 0.18);
          if (h2(col, row, sd + 21) > 0.7 && xx > 0.8 && yy < 0.22) c0 = mix3(c0, fDark, 0.45);
        }
        var back = clamp01(wy / ch);
        c0 = mix3(c0, [0, 0, 0], (1 - back) * 0.22);
        var vr = Math.abs(fbm(wx * 1.9 + 13, wy * 1.9 + 27, sd + 23) - 0.5);
        if (vr < 0.018 && fbm(wx * 0.9 + 61, wy * 0.9 + 7, sd + 25) > 0.52) c0 = mix3(c0, mix3(vein, [110, 40, 18], 0.4), 0.32);
        setOut(out, c0);
        return true;
      }
      if (id === 3 || id === 4) {
        var f = id === 3 ? P.planeY(px, py, 0) : P.planeX(px, py, 0);
        masonry(f[0], f[1], sd + 40 + id, id === 3 ? hexRgb(th.caveWallHi) : hexRgb(th.caveWall), hexRgb(th.cliffDark), hexRgb(th.rim), 0.27, 0.58, out, moss, 0.5);
        if (f[1] < 0.16) { var ao = 0.5 + 0.5 * (f[1] / 0.16); out[0] *= ao; out[1] *= ao; out[2] *= ao; }
        return true;
      }
      return false;
    });
  }

  function textureCaveRoof(cv, cave, cam, s, n, ox, oy, k) {
    var W = cv.width, H = cv.height, ctx = cv.getContext("2d", { willReadFrequently: true });
    var th = themeFor(cave.pal), sd = hashStr("crtex:" + cave.pal + ":" + cave.w + "x" + cave.h) & 65535;
    var cw = cave.w, ch = cave.h, ex0 = cave.ex0 - cave.x0, ex1 = cave.ex1 - cave.x0;
    var wallH = 0.96, roofH = 1.28, inX = 0.85, inY = 0.75;
    var c = cam.c, sn = cam.sn, p = cam.p, hz = (cam.hs || 1) * (cam.cp || 0.819);
    function X(wx, wy, wz) { return { x: ox + (wx * c - wy * sn) * k, y: oy + ((wx * sn + wy * c) * p - (wz || 0) * hz) * k }; }
    var P = makePainter(ctx, W, H, ox, oy, k, cam);
    var moss = hexRgb(th.moss), mossHi = hexRgb(th.mossHi);
    var rDark = hexRgb(th.roofDark), rMid = hexRgb(th.roofMid), rHi = hexRgb(th.roofHi);
    P.region([X(0, ch, 0), X(ex0, ch, 0), X(ex0, ch, wallH), X(0, ch, wallH)], 3);
    P.region([X(ex1, ch, 0), X(cw, ch, 0), X(cw, ch, wallH), X(ex1, ch, wallH)], 3);
    P.region([X(cw, 0, 0), X(cw, ch, 0), X(cw, ch, wallH), X(cw, 0, wallH)], 4);
    P.region([X(ex0, ch, 0.72), X(ex1, ch, 0.72), X(ex1, ch, wallH + 0.16), X(ex0, ch, wallH + 0.16)], 5);
    P.region([X(-0.1, -0.1, wallH), X(cw + 0.1, -0.1, wallH), X(cw + 0.1, ch + 0.08, wallH), X(-0.1, ch + 0.08, wallH)], 1);
    P.region([X(inX, ch - inY, wallH), X(cw - inX, ch - inY, wallH), X(cw - inX, ch - inY, roofH), X(inX, ch - inY, roofH)], 6);
    P.region([X(cw - inX, inY, wallH), X(cw - inX, ch - inY, wallH), X(cw - inX, ch - inY, roofH), X(cw - inX, inY, roofH)], 7);
    P.region([X(inX, inY, roofH), X(cw - inX, inY, roofH), X(cw - inX, ch - inY, roofH), X(inX, ch - inY, roofH)], 2);
    function rockTop(wx, wy, lift, out) {
      var warp = fbm(wx * 1.2 + 3, wy * 1.2 + 9, sd + 2);
      var band = (wy * 1.9 + wx * 0.35 + warp * 1.6);
      var fb = band - Math.floor(band);
      var c0 = mix3(rDark, rMid, clamp01(fb * 1.6));
      if (fb > 0.86) c0 = mix3(c0, rHi, (fb - 0.86) * 5);
      if (fb < 0.08) c0 = mix3(c0, [0, 0, 0], 0.55);
      var cell = 0.7, ci = Math.floor(wx / cell), cj = Math.floor(wy / cell);
      var best = 9, second = 9;
      for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) {
        var ii = ci + di, jj = cj + dj;
        var fx = (ii + 0.2 + h2(ii, jj, sd + 4) * 0.6) * cell, fy = (jj + 0.2 + h2(ii, jj, sd + 5) * 0.6) * cell;
        var dd = Math.hypot(wx - fx, wy - fy);
        if (dd < best) { second = best; best = dd; } else if (dd < second) second = dd;
      }
      var edge = second - best;
      if (edge < 0.07) c0 = mix3(c0, [0, 0, 0], (1 - edge / 0.07) * 0.6);
      else if (edge < 0.13) c0 = mix3(c0, rHi, 0.16);
      var g = fbm(wx * 7, wy * 7, sd + 7);
      c0 = mix3(c0, g > 0.5 ? rHi : rDark, Math.abs(g - 0.5) * 0.55);
      var gr = h2(Math.floor(wx * k * 0.6), Math.floor(wy * k * 0.6), sd + 8);
      if (gr > 0.88) c0 = mix3(c0, rHi, 0.36); else if (gr < 0.1) c0 = mix3(c0, [0, 0, 0], 0.45);
      var cr = Math.abs(fbm(wx * 2.8 + 15, wy * 2.8 + 1, sd + 9) - 0.5);
      if (cr < 0.02) c0 = mix3(c0, [0, 0, 0], 0.65);
      var mp = fbm(wx * 1.1 + 25, wy * 1.1 + 4, sd + 11);
      if (mp > 0.57 || (edge < 0.09 && mp > 0.46)) {
        var mt = clamp01((mp - 0.5) * 3) * (0.5 + 0.5 * h2(Math.floor(wx * k * 0.5), Math.floor(wy * k * 0.5), sd + 12));
        c0 = mix3(c0, h2(Math.floor(wx * 11), Math.floor(wy * 11), sd + 13) > 0.6 ? mossHi : moss, Math.max(mt, edge < 0.09 ? 0.35 : 0) * 0.8);
      }
      if (lift) c0 = mix3(c0, rHi, 0.12);
      setOut(out, c0);
    }
    P.apply(function (id, px, py, out) {
      if (id === 1 || id === 2) {
        var w = P.horiz(px, py, id === 1 ? wallH : roofH);
        rockTop(w[0], w[1], id === 2, out);
        return true;
      }
      if (id === 3 || id === 5) {
        var f = P.planeY(px, py, ch);
        if (id === 5) {
          var ac = (ex0 + ex1) * 0.5, ang = Math.atan2(f[1] - 0.62, f[0] - ac);
          var seg = ang / (Math.PI / 6), fseg = seg - Math.floor(seg);
          masonry(f[0], f[1], sd + 60, hexRgb(th.cliffS), hexRgb(th.cliffDark), hexRgb(th.rampEdge), 0.5, 0.5, out, moss, 0.25);
          if (fseg < 0.07 || fseg > 0.95) setOut(out, mix3([out[0], out[1], out[2]], [0, 0, 0], 0.6));
          if (f[1] < 0.78) { out[0] *= 0.7; out[1] *= 0.7; out[2] *= 0.7; }
          return true;
        }
        masonry(f[0], f[1], sd + 50, rMid, rDark, rHi, 0.3, 0.64, out, moss, 0.4);
        if (f[1] > wallH - 0.08) { out[0] *= 0.66; out[1] *= 0.66; out[2] *= 0.66; }
        if (f[1] < 0.14) { var ao = 0.55 + 0.45 * (f[1] / 0.14); out[0] *= ao; out[1] *= ao; out[2] *= ao; }
        return true;
      }
      if (id === 4 || id === 6 || id === 7) {
        var fx = P.planeX(px, py, id === 4 ? cw : cw - inX);
        masonry(fx[0], fx[1], sd + 55 + id, id === 4 ? rDark : rMid, rDark, rHi, 0.26, 0.6, out, moss, 0.4);
        if (fx[1] < 0.14 && id === 4) { var ao2 = 0.55 + 0.45 * (fx[1] / 0.14); out[0] *= ao2; out[1] *= ao2; out[2] *= ao2; }
        return true;
      }
      return false;
    });
  }

  function bakePlateau(pl, cam, s, n) {
    var k = Math.round(s * n);
    var key = "pl4:" + pl.pal + ":" + pl.w + "x" + pl.h + ":" + k;
    var hit = cache.get(key);
    if (hit) { stats.cacheHits++; return hit; }

    var th = themeFor(pl.pal);
    var c = cam.c, sn = cam.sn, p = cam.p, hz = (cam.hs || 1) * (cam.cp || 0.819);
    var padX = 1.6, padY = 1.8;
    var totalH = pl.h + 2.4;
    var W = Math.ceil(((pl.w + padX * 2) * c + (totalH + padY * 2) * sn) * k) + 16;
    var H = Math.ceil(((pl.w + padX * 2) * sn + (totalH + padY * 2) * c) * p * k + (ELEV_H + 0.8) * hz * k) + 16;
    var ox = Math.round((totalH + padY) * sn * k + 8);
    var oy = Math.round((ELEV_H + 0.65) * hz * k + padY * p * k + 8);

    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var x = cv.getContext("2d");
    x.lineJoin = "round"; x.lineCap = "round";

    function X(wx, wy, wz) {
      return {
        x: ox + (wx * c - wy * sn) * k,
        y: oy + ((wx * sn + wy * c) * p - (wz || 0) * hz) * k
      };
    }

    var pw = pl.w, ph = pl.h, eh = ELEV_H;
    var rlx0 = pl.rx0 - pl.x0, rlx1 = pl.rx1 - pl.x0, rL = pl.ry1 - pl.ry0;
    var rng = mulberry32(hashStr("plbake2:" + pl.pal + ":" + pw + "x" + ph));

    // 1) Soft layered cast drop shadow onto lower ground along front-south & east cliffs
    makePoly(x, [X(0.1, ph, 0), X(pw + 0.85, ph, 0), X(pw + 0.95, ph + 1.0, 0), X(0.25, ph + 1.0, 0)], "rgba(0,0,0,0.28)");
    makePoly(x, [X(0.15, ph, 0), X(pw + 0.55, ph, 0), X(pw + 0.62, ph + 0.65, 0), X(0.25, ph + 0.65, 0)], "rgba(0,0,0,0.44)");
    makePoly(x, [X(pw, 0.1, 0), X(pw + 0.92, 0.35, 0), X(pw + 0.92, ph + 0.88, 0), X(pw, ph, 0)], "rgba(0,0,0,0.34)");
    makePoly(x, [X(pw, 0.15, 0), X(pw + 0.58, 0.28, 0), X(pw + 0.58, ph + 0.58, 0), X(pw, ph, 0)], "rgba(0,0,0,0.46)");
    makePoly(x, [X(rlx0 - 0.18, ph, 0), X(rlx1 + 0.52, ph, 0), X(rlx1 + 0.42, ph + rL + 0.35, 0), X(rlx0 - 0.12, ph + rL + 0.28, 0)], "rgba(0,0,0,0.38)");

    // 2) Painted rocky cliff faces: South face (split around ramp) & East face
    function drawCliffFace(ax, ay, bx, by, baseCol, darkCol, segCount) {
      var facePts = [X(ax, ay, 0), X(bx, by, 0), X(bx, by, eh), X(ax, ay, eh)];
      makePoly(x, facePts, baseCol, th.crack, Math.max(1, k * 0.028));
      paintRockGrain(x, facePts, rng, darkCol, th.topHi, th.moss, Math.max(16, segCount * 6), k);
      // Lower darker ground-occlusion strata band
      makePoly(x, [X(ax, ay, 0), X(bx, by, 0), X(bx, by, eh * 0.40), X(ax, ay, eh * 0.40)], darkCol, null, 0, 0.58);
      // Dressed rough-hewn stone block courses
      for (var row = 0; row < 2; row++) {
        var za = row === 0 ? 0.04 : eh * 0.50;
        var zb = row === 0 ? eh * 0.50 : eh * 0.96;
        for (var i = 0; i < segCount; i++) {
          var t0 = (i + (row ? 0.35 : 0)) / segCount;
          var t1 = Math.min(1, (i + 1 + (row ? 0.35 : 0)) / segCount);
          if (t0 >= 1) continue;
          var x0 = ax + (bx - ax) * t0, y0 = ay + (by - ay) * t0;
          var x1 = ax + (bx - ax) * t1, y1 = ay + (by - ay) * t1;
          var bp = [X(x0, y0, za), X(x1, y1, za), X(x1, y1, zb), X(x0, y0, zb)];
          makePoly(x, bp, i % 2 === 0 ? baseCol : darkCol, th.crack, Math.max(0.9, k * 0.022), 0.34);
          // Upper bevel gleam on each cliff stone block
          var h0 = X(x0, y0, zb - 0.03), h1 = X(x1, y1, zb - 0.03);
          x.strokeStyle = "rgba(255,235,205,0.16)";
          x.lineWidth = Math.max(0.8, k * 0.016);
          x.beginPath(); x.moveTo(h0.x, h0.y); x.lineTo(h1.x, h1.y); x.stroke();
        }
      }
      // Moss / turf overhang tufts along cliff crown
      for (var m = 0; m < segCount * 2; m++) {
        var mt = (m + 0.25 + rng() * 0.5) / (segCount * 2);
        var ux = ax + (bx - ax) * mt, uy = ay + (by - ay) * mt;
        var mw = 0.14 + rng() * 0.12;
        var mh = eh * (0.14 + rng() * 0.20);
        makePoly(x, [
          X(ux - (bx - ax) * mw * 0.25, uy - (by - ay) * mw * 0.25, eh),
          X(ux + (bx - ax) * mw * 0.25, uy + (by - ay) * mw * 0.25, eh),
          X(ux, uy, eh - mh)
        ], m % 2 === 0 ? th.moss : th.mossHi, null, 0, 0.72);
      }
    }

    drawCliffFace(0, ph, rlx0, ph, th.cliffS, th.cliffDark, Math.max(3, Math.round(rlx0 * 1.8)));
    drawCliffFace(rlx1, ph, pw, ph, th.cliffS, th.cliffDark, Math.max(3, Math.round((pw - rlx1) * 1.8)));
    drawCliffFace(pw, 0, pw, ph, th.cliffE, th.cliffDark, Math.max(5, Math.round(ph * 1.8)));

    // 3) Elevated plateau top surface (at z = eh) with rich dark-fantasy painted ground texture
    var topPts = [X(0, 0, eh), X(pw, 0, eh), X(pw, ph, eh), X(0, ph, eh)];
    makePoly(x, topPts, th.topAlt, th.crack, Math.max(1.2, k * 0.026));
    paintRockGrain(x, topPts, rng, th.cliffDark, th.topHi, th.moss, 78, k);

    // Worn irregular flagstone border slabs around the plateau rim
    for (var bx = 0; bx < pw; bx++) {
      var slabN = [X(bx + 0.06, 0.06, eh), X(bx + 0.94, 0.06, eh), X(bx + 0.94, 0.52, eh), X(bx + 0.06, 0.52, eh)];
      makePoly(x, slabN, th.topBase, th.crack, Math.max(0.7, k * 0.015), 0.42);
      if (bx + 0.5 < rlx0 || bx + 0.5 > rlx1) {
        var slabS = [X(bx + 0.06, ph - 0.52, eh), X(bx + 0.94, ph - 0.52, eh), X(bx + 0.94, ph - 0.06, eh), X(bx + 0.06, ph - 0.06, eh)];
        makePoly(x, slabS, th.topBase, th.crack, Math.max(0.7, k * 0.015), 0.46);
      }
    }
    // Subtle warm ember/mineral glow veins on wood/kiln plateaus to blend with Cinderwood ground
    if (pl.pal === "wood" || pl.pal === "kiln") {
      x.save();
      x.strokeStyle = th.sconce;
      x.lineWidth = Math.max(0.9, k * 0.02);
      x.globalAlpha = 0.28;
      for (var ev = 0; ev < 5; ev++) {
        var ex = 0.8 + rng() * (pw - 1.6), ey = 0.8 + rng() * (ph - 1.6);
        var ep0 = X(ex, ey, eh), ep1 = X(ex + (rng() - 0.5) * 1.1, ey + (rng() - 0.5) * 0.9, eh);
        x.beginPath(); x.moveTo(ep0.x, ep0.y); x.lineTo(ep1.x, ep1.y); x.stroke();
      }
      x.restore();
    }

    // Crisp weathered rim bevel along plateau top edges (excluding ramp opening)
    x.strokeStyle = th.rim;
    x.lineWidth = Math.max(1.5, k * 0.042);
    x.globalAlpha = 0.78;
    x.beginPath();
    var pNW = X(0, 0, eh), pNE = X(pw, 0, eh), pSE = X(pw, ph, eh), pSW = X(0, ph, eh);
    var pRL = X(rlx0, ph, eh), pRR = X(rlx1, ph, eh);
    x.moveTo(pSW.x, pSW.y); x.lineTo(pNW.x, pNW.y); x.lineTo(pNE.x, pNE.y); x.lineTo(pSE.x, pSE.y);
    x.lineTo(pRR.x, pRR.y);
    x.moveTo(pSW.x, pSW.y); x.lineTo(pRL.x, pRL.y);
    x.stroke();
    x.globalAlpha = 1;

    // 4) Walkable carved & weathered stone ramp (6 steps with mortar joints, cracks & grain)
    var steps = 6;
    var cheekPts = [X(rlx1, ph, 0), X(rlx1, ph + rL, 0), X(rlx1, ph + rL, 0.06), X(rlx1, ph, eh)];
    makePoly(x, cheekPts, th.rampSide, th.crack, Math.max(1, k * 0.025));
    paintRockGrain(x, cheekPts, rng, th.cliffDark, th.cliffS, th.moss, 12, k);

    for (var st = 0; st < steps; st++) {
      var ya = ph + (st / steps) * rL;
      var yb = ph + ((st + 1) / steps) * rL;
      var zTop = eh * (1 - st / steps);
      var zBot = eh * (1 - (st + 1) / steps);
      var riserPts = [X(rlx0, yb, zBot), X(rlx1, yb, zBot), X(rlx1, yb, zTop), X(rlx0, yb, zTop)];
      makePoly(x, riserPts, th.rampFace, th.crack, Math.max(0.9, k * 0.02));
      var treadPts = [X(rlx0, ya, zTop), X(rlx1, ya, zTop), X(rlx1, yb, zTop), X(rlx0, yb, zTop)];
      makePoly(x, treadPts, st % 2 === 0 ? th.rampTop : th.topBase, th.crack, Math.max(0.9, k * 0.018));
      paintRockGrain(x, treadPts, rng, th.cliffDark, th.rampEdge, th.moss, 10, k);
      // Stone slab mortar joints across each tread
      var jx = rlx0 + (rlx1 - rlx0) * (st % 2 === 0 ? 0.42 : 0.62);
      var jp0 = X(jx, ya, zTop), jp1 = X(jx, yb, zTop);
      x.strokeStyle = th.crack; x.globalAlpha = 0.65; x.lineWidth = Math.max(0.9, k * 0.02);
      x.beginPath(); x.moveTo(jp0.x, jp0.y); x.lineTo(jp1.x, jp1.y); x.stroke();
      // Worn stone leading-edge highlight
      var e0 = X(rlx0 + 0.06, yb, zTop), e1 = X(rlx1 - 0.06, yb, zTop);
      x.strokeStyle = th.rampEdge; x.globalAlpha = 0.58; x.lineWidth = Math.max(1, k * 0.022);
      x.beginPath(); x.moveTo(e0.x, e0.y); x.lineTo(e1.x, e1.y); x.stroke();
      x.globalAlpha = 1;
    }

    // Weathered stone curb bollards flanking the ramp mouth with subtle ember/rune cap
    function drawBollard(bx, by, bz) {
      var bh = 0.28, bw = 0.22;
      makePoly(x, [X(bx - bw, by + bw, bz), X(bx + bw, by + bw, bz), X(bx + bw, by + bw, bz + bh), X(bx - bw, by + bw, bz + bh)], th.cliffS, th.crack, 1);
      makePoly(x, [X(bx + bw, by - bw, bz), X(bx + bw, by + bw, bz), X(bx + bw, by + bw, bz + bh), X(bx + bw, by - bw, bz + bh)], th.cliffE, th.crack, 1);
      makePoly(x, [X(bx - bw, by - bw, bz + bh), X(bx + bw, by - bw, bz + bh), X(bx + bw, by + bw, bz + bh), X(bx - bw, by + bw, bz + bh)], th.rampEdge, th.crack, 1);
      var gp = X(bx, by, bz + bh + 0.01);
      x.fillStyle = th.sconce; x.globalAlpha = 0.72;
      x.beginPath(); x.arc(gp.x, gp.y, Math.max(1.8, k * 0.065), 0, Math.PI * 2); x.fill();
      x.globalAlpha = 1;
    }
    drawBollard(rlx0 - 0.14, ph + rL - 0.18, 0);
    drawBollard(rlx1 + 0.14, ph + rL - 0.18, 0);

    texturePlateau(cv, pl, cam, s, n, ox, oy, k);
    var res = { c: cv, ox: ox / n, oy: oy / n, w: W / n, h: H / n };
    cachePut(key, res);
    stats.plateauBakes++;
    stats.totalBakes++;
    return res;
  }

  function bakeCaveFloor(cave, cam, s, n) {
    var k = Math.round(s * n);
    var key = "cf4:" + cave.pal + ":" + cave.w + "x" + cave.h + ":" + k;
    var hit = cache.get(key);
    if (hit) { stats.cacheHits++; return hit; }

    var th = themeFor(cave.pal);
    var c = cam.c, sn = cam.sn, p = cam.p, hz = (cam.hs || 1) * (cam.cp || 0.819);
    var cw = cave.w, ch = cave.h;
    var ex0 = cave.ex0 - cave.x0, ex1 = cave.ex1 - cave.x0;
    var pad = 1.4;
    var W = Math.ceil(((cw + pad * 2) * c + (ch + pad * 2) * sn) * k) + 16;
    var H = Math.ceil(((cw + pad * 2) * sn + (ch + pad * 2) * c) * p * k + 1.2 * hz * k) + 16;
    var ox = Math.round((ch + pad) * sn * k + 8);
    var oy = Math.round(1.0 * hz * k + pad * p * k + 8);

    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var x = cv.getContext("2d");
    x.lineJoin = "round"; x.lineCap = "round";

    function X(wx, wy, wz) {
      return {
        x: ox + (wx * c - wy * sn) * k,
        y: oy + ((wx * sn + wy * c) * p - (wz || 0) * hz) * k
      };
    }

    var rng = mulberry32(hashStr("cfbake2:" + cave.pal + ":" + cw + "x" + ch));

    // 1) Dark carved cavern floor footprint with rich stone grain
    var flPts = [X(0, 0, 0), X(cw, 0, 0), X(cw, ch, 0), X(0, ch, 0)];
    makePoly(x, flPts, th.caveFloor, th.crack, Math.max(1.2, k * 0.03));
    paintRockGrain(x, flPts, rng, "#0e0b09", th.caveWallHi, th.moss, 64, k);

    // Worn carved flagstones inside cavern
    for (var ty = 0; ty < ch; ty++) {
      for (var tx = 0; tx < cw; tx++) {
        var inset = 0.07;
        makePoly(x, [
          X(tx + inset, ty + inset, 0),
          X(tx + 1 - inset, ty + inset, 0),
          X(tx + 1 - inset, ty + 1 - inset, 0),
          X(tx + inset, ty + 1 - inset, 0)
        ], ((tx + ty) & 1) ? th.caveFloorAlt : th.caveFloor, "rgba(0,0,0,0.48)", Math.max(0.7, k * 0.015), 0.55);
      }
    }

    // Worn stone threshold apron extending out of entrance arch
    var aprPts = [X(ex0 - 0.15, ch - 0.2, 0), X(ex1 + 0.15, ch - 0.2, 0), X(ex1 + 0.4, ch + 0.95, 0), X(ex0 - 0.4, ch + 0.95, 0)];
    makePoly(x, aprPts, th.rampFace, th.crack, 1, 0.78);
    paintRockGrain(x, aprPts, rng, th.cliffDark, th.rampTop, th.moss, 14, k);

    // 2) Carved stone interior back walls (North y=0 & West x=0)
    var wh = 0.82;
    var nWall = [X(0, 0, 0), X(cw, 0, 0), X(cw, 0, wh), X(0, 0, wh)];
    var wWall = [X(0, 0, 0), X(0, ch, 0), X(0, ch, wh), X(0, 0, wh)];
    makePoly(x, nWall, th.caveWallHi, th.crack, Math.max(1, k * 0.025));
    paintRockGrain(x, nWall, rng, th.cliffDark, th.cliffS, th.moss, 22, k);
    makePoly(x, wWall, th.caveWall, th.crack, Math.max(1, k * 0.025));
    paintRockGrain(x, wWall, rng, th.cliffDark, th.caveWallHi, th.moss, 22, k);

    for (var i = 1; i < cw; i++) {
      var a0 = X(i, 0, 0), a1 = X(i, 0, wh);
      x.strokeStyle = th.crack; x.lineWidth = Math.max(1, k * 0.022);
      x.beginPath(); x.moveTo(a0.x, a0.y); x.lineTo(a1.x, a1.y); x.stroke();
    }
    for (var j = 1; j < ch; j++) {
      var b0 = X(0, j, 0), b1 = X(0, j, wh);
      x.strokeStyle = th.crack; x.lineWidth = Math.max(1, k * 0.022);
      x.beginPath(); x.moveTo(b0.x, b0.y); x.lineTo(b1.x, b1.y); x.stroke();
    }

    // 3) Carved relic altar / grotto chest alcove at back center
    var ax = cw * 0.5, ay = 1.25;
    makePoly(x, [X(ax - 0.72, ay - 0.48, 0), X(ax + 0.72, ay - 0.48, 0), X(ax + 0.72, ay + 0.48, 0), X(ax - 0.72, ay + 0.48, 0)], "rgba(0,0,0,0.55)");
    makePoly(x, [X(ax - 0.54, ay + 0.32, 0), X(ax + 0.54, ay + 0.32, 0), X(ax + 0.54, ay + 0.32, 0.38), X(ax - 0.54, ay + 0.32, 0.38)], th.cliffS, th.crack, 1);
    makePoly(x, [X(ax + 0.54, ay - 0.32, 0), X(ax + 0.54, ay + 0.32, 0), X(ax + 0.54, ay + 0.32, 0.38), X(ax + 0.54, ay - 0.32, 0.38)], th.cliffE, th.crack, 1);
    makePoly(x, [X(ax - 0.54, ay - 0.32, 0.38), X(ax + 0.54, ay - 0.32, 0.38), X(ax + 0.54, ay + 0.32, 0.38), X(ax - 0.54, ay + 0.32, 0.38)], th.rampEdge, th.crack, 1);
    var ap = X(ax, ay, 0.39);
    var ag = x.createRadialGradient(ap.x, ap.y, 1, ap.x, ap.y, k * 0.85);
    ag.addColorStop(0, th.sconceGlow); ag.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = ag; x.beginPath(); x.arc(ap.x, ap.y, k * 0.85, 0, Math.PI * 2); x.fill();
    x.fillStyle = th.sconce; x.globalAlpha = 0.9;
    x.beginPath(); x.arc(ap.x, ap.y, Math.max(2.6, k * 0.11), 0, Math.PI * 2); x.fill();
    x.globalAlpha = 1;

    // 4) Glowing ember / moss sconces along interior walls & entrance arch pillars
    var scPts = [
      [1.15, 0.35, 0.48], [cw - 1.15, 0.35, 0.48],
      [ex0 - 0.25, ch - 0.15, 0.44], [ex1 + 0.25, ch - 0.15, 0.44]
    ];
    for (var sIdx = 0; sIdx < scPts.length; sIdx++) {
      var sp = scPts[sIdx];
      var gPt = X(sp[0], sp[1], 0.02);
      var grad = x.createRadialGradient(gPt.x, gPt.y, 1, gPt.x, gPt.y, k * 1.25);
      grad.addColorStop(0, th.sconceGlow);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      x.fillStyle = grad;
      x.beginPath(); x.arc(gPt.x, gPt.y, k * 1.25, 0, Math.PI * 2); x.fill();

      var fPt = X(sp[0], sp[1], sp[2]);
      x.fillStyle = th.sconce;
      x.beginPath(); x.arc(fPt.x, fPt.y, Math.max(2.6, k * 0.105), 0, Math.PI * 2); x.fill();
      x.fillStyle = "#fff5d6";
      x.beginPath(); x.arc(fPt.x, fPt.y, Math.max(1.3, k * 0.048), 0, Math.PI * 2); x.fill();
    }

    // 5) Entrance arch stone jamb pillars flanking South opening
    function drawJamb(jx, jy) {
      var jw = 0.36, jh = 0.88;
      makePoly(x, [X(jx - jw, jy + jw, 0), X(jx + jw, jy + jw, 0), X(jx + jw, jy + jw, jh), X(jx - jw, jy + jw, jh)], th.cliffS, th.crack, 1);
      makePoly(x, [X(jx + jw, jy - jw, 0), X(jx + jw, jy + jw, 0), X(jx + jw, jy + jw, jh), X(jx + jw, jy - jw, jh)], th.cliffE, th.crack, 1);
      makePoly(x, [X(jx - jw, jy - jw, jh), X(jx + jw, jy - jw, jh), X(jx + jw, jy + jw, jh), X(jx - jw, jy + jw, jh)], th.rim, th.crack, 1);
    }
    drawJamb(ex0 - 0.32, ch - 0.12);
    drawJamb(ex1 + 0.32, ch - 0.12);

    textureCaveFloor(cv, cave, cam, s, n, ox, oy, k);
    var res = { c: cv, ox: ox / n, oy: oy / n, w: W / n, h: H / n };
    cachePut(key, res);
    stats.caveFloorBakes++;
    stats.totalBakes++;
    return res;
  }

  var KEEP = {
    wood:  { stone: "#8a7356", stoneHi: "#b89a70", stoneLo: "#55432f", dark: "#2a1f15", plinth: "#6e5a40", plinthHi: "#9c8260",
             roof: "#7a6248", roofHi: "#a98a62", trim: "#c9a46a", banner: "#d8402a", banner2: "#ff8a3a", torch: "#ffb040", glow: "#ff9a30", path: "#a88c64" },
    reed:  { stone: "#5f7a6e", stoneHi: "#8fb09e", stoneLo: "#354a41", dark: "#16241e", plinth: "#4a6258", plinthHi: "#7a9a8a",
             roof: "#4f6a5f", roofHi: "#7fa08f", trim: "#b8d8a0", banner: "#2fae8a", banner2: "#7ff0c8", torch: "#ffd070", glow: "#ffc050", path: "#7f9a86" },
    salt:  { stone: "#b9c6bf", stoneHi: "#e6efe8", stoneLo: "#7c8c85", dark: "#3a4642", plinth: "#9aa9a2", plinthHi: "#d4e0d8",
             roof: "#a6b6ae", roofHi: "#d6e4dc", trim: "#f0c870", banner: "#2f7fd0", banner2: "#70c0ff", torch: "#ffd890", glow: "#ffe0a0", path: "#c8d2c8" },
    briar: { stone: "#7d7050", stoneHi: "#b0a070", stoneLo: "#4a412c", dark: "#241f14", plinth: "#645a40", plinthHi: "#948458",
             roof: "#6e6246", roofHi: "#a09060", trim: "#d0b060", banner: "#7a3fa0", banner2: "#c080f0", torch: "#ffb850", glow: "#ffa840", path: "#9a8a60" },
    pale:  { stone: "#b3aa98", stoneHi: "#e2d9c4", stoneLo: "#756d5f", dark: "#332f29", plinth: "#968d7c", plinthHi: "#cfc5b0",
             roof: "#a49b89", roofHi: "#d6ccb6", trim: "#e8c878", banner: "#2d5fc8", banner2: "#78a8ff", torch: "#ffd27a", glow: "#ffbf55", path: "#cfc3a6" },
    kiln:  { stone: "#6a4738", stoneHi: "#a06a4c", stoneLo: "#3c261d", dark: "#1a0e0a", plinth: "#553629", plinthHi: "#8a543c",
             roof: "#5c3a2c", roofHi: "#8e5a40", trim: "#e0904a", banner: "#e0481c", banner2: "#ff9040", torch: "#ff8030", glow: "#ff6020", path: "#8a5a42" }
  };
  function keepPal(pal) { return KEEP[pal] || KEEP.wood; }
  /* TTPC-298 (polish of TTPC-297, Scott t2161u): the keep no longer sits on a flat light-grey stone apron that
     cantilevered past cliff edges (it read as floating), and the entrance steps no longer stick out like a diving
     board. The overhanging apron and the paved lead-in are gone. Instead a deep, solid stone foundation /
     retaining wall runs straight down from the keep's base walls (flush with the footprint, never beyond it) into
     the terrain or cliffside below, in heavy weathered foundation blocks with a dark mossy base and a soft contact
     shadow, so the keep reads as built INTO the rock. The entrance steps are compact and hug the threshold.
     Stone is painterly weathered masonry (pixel-level texture shared with the cliff faces: tonal variation,
     dark mortar, block bevels, moss / soot at the base, ambient occlusion under the parapet, directional light),
     with no hard black cartoon outlines; warm torchlight spills on the arched entrance and the banners are rich cloth. */
  function bakeCaveRoof(cave, cam, s, n) {
    var k = Math.round(s * n);
    var key = "cr8root:" + cave.pal + ":" + cave.w + "x" + cave.h + ":" + k;
    var hit = cache.get(key);
    if (hit) { stats.cacheHits++; return hit; }

    var K = keepPal(cave.pal);
    var th = themeFor(cave.pal);
    var c = cam.c, sn = cam.sn, p = cam.p, hz = (cam.hs || 1) * (cam.cp || 0.819);
    var cw = cave.w, ch = cave.h;
    var ex0 = cave.ex0 - cave.x0, ex1 = cave.ex1 - cave.x0;
    var roofH = 1.36;
    var pad = 1.9;
    var FD = 0.0;          // TTPC-315: foundation ends at ground level so the keep sits ON the ground (1.3 hung below the ground line and read as floating)
    var W = Math.ceil(((cw + pad * 2) * c + (ch + pad * 2) * sn) * k) + 16;
    var H = Math.ceil(((cw + pad * 2) * sn + (ch + pad * 2) * c) * p * k + (roofH + 1.2 + FD + 0.5) * hz * k) + 16;
    var ox = Math.round((ch + pad) * sn * k + 8);
    var oy = Math.round((roofH + 0.9) * hz * k + pad * p * k + 8);

    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var x = cv.getContext("2d", { willReadFrequently: true });
    x.lineJoin = "round"; x.lineCap = "round";

    function X(wx, wy, wz) {
      return { x: ox + (wx * c - wy * sn) * k, y: oy + ((wx * sn + wy * c) * p - (wz || 0) * hz) * k };
    }
    var rng = mulberry32(hashStr("keepbake:" + cave.pal + ":" + cw + "x" + ch));
    var lw = Math.max(1, k * 0.018);
    var PL = 0.2;          // plinth height
    var WALL = 1.2;        // wall top
    var PAR = 1.5;         // parapet / crenel top
    var PO = 0.1;          // plinth outset (small footing, stays on the footprint edge)
    function rgb(a) { return "rgb(" + Math.round(a[0]) + "," + Math.round(a[1]) + "," + Math.round(a[2]) + ")"; }
    function rgba(a, al) { return "rgba(" + Math.round(a[0]) + "," + Math.round(a[1]) + "," + Math.round(a[2]) + "," + al + ")"; }

    function faceS(Yf, xa, xb, za, zb, col) {
      makePoly(x, [X(xa, Yf, za), X(xb, Yf, za), X(xb, Yf, zb), X(xa, Yf, zb)], col, null, 0);
    }
    function faceE(Xf, ya, yb, za, zb, col) {
      makePoly(x, [X(Xf, ya, za), X(Xf, yb, za), X(Xf, yb, zb), X(Xf, ya, zb)], col, null, 0);
    }
    function topRect(x0, y0, x1, y1, z, col) {
      makePoly(x, [X(x0, y0, z), X(x1, y0, z), X(x1, y1, z), X(x0, y1, z)], col, null, 0);
    }
    function pathOf(pts) {
      x.beginPath(); x.moveTo(pts[0].x, pts[0].y);
      for (var i = 1; i < pts.length; i++) x.lineTo(pts[i].x, pts[i].y);
      x.closePath();
    }

    var yS = ch + PO, xE = cw + PO, xW = -PO, yN = -PO;
    var archTop = 1.02, spring = 0.62, ac = (ex0 + ex1) * 0.5, ar = (ex1 - ex0) * 0.5;

    // ---------- 0) soft contact shadow: hugs the foundation foot and fades into the ground ----------
    (function () {
      var foot = -FD + 0.05;
      // south side
      var a0 = X(-0.35, ch + 0.02, foot), a1 = X(cw + 0.35, ch + 0.02, foot);
      x.save();
      var gs = x.createLinearGradient(0, a0.y - k * 0.1, 0, a0.y + k * 0.42);
      gs.addColorStop(0, "rgba(0,0,0,0)"); gs.addColorStop(0.35, "rgba(0,0,0,0.42)"); gs.addColorStop(1, "rgba(0,0,0,0)");
      x.fillStyle = gs;
      pathOf([X(-0.4, ch, foot + 0.12), X(cw + 0.45, ch, foot + 0.12), X(cw + 0.75, ch + 0.75, foot - 0.05), X(-0.1, ch + 0.75, foot - 0.05)]);
      x.fill();
      // east side
      pathOf([X(cw, -0.3, foot + 0.12), X(cw, ch + 0.05, foot + 0.12), X(cw + 0.7, ch + 0.45, foot - 0.05), X(cw + 0.7, 0.1, foot - 0.05)]);
      x.fill();
      x.restore();
    })();

    // ---------- 1) deep foundation / retaining wall straight down from the base walls ----------
    var fLo = -FD;
    faceS(ch, 0, cw, fLo, PL, K.stoneLo);
    faceE(cw, 0, ch, fLo, PL, K.dark);
    // jagged buried bottom edge: rough broken stone sinking into the earth
    (function () {
      var segs = Math.max(6, Math.round(cw / 0.45));
      var pts = [];
      for (var i = 0; i <= segs; i++) { var wx = (cw * i) / segs; pts.push(X(wx, ch, fLo + (i === 0 || i === segs ? 0.02 : rng() * 0.22))); }
      pts.push(X(cw, ch, fLo + 0.3)); pts.push(X(0, ch, fLo + 0.3));
      makePoly(x, pts, K.dark, null, 0);
      var segsE = Math.max(6, Math.round(ch / 0.45));
      var pe = [];
      for (var j = 0; j <= segsE; j++) { var wy = (ch * j) / segsE; pe.push(X(cw, wy, fLo + (j === 0 || j === segsE ? 0.02 : rng() * 0.22))); }
      pe.push(X(cw, ch, fLo + 0.3)); pe.push(X(cw, 0, fLo + 0.3));
      makePoly(x, pe, K.dark, null, 0);
    })();
    // plinth cap (small footing course) top
    topRect(xW, yN, xE, yS, PL, K.plinthHi);

    // ---------- 2) walls rising straight from the plinth ----------
    function inDoor(a, z0, z1) {
      if (a < ex0 - 0.05 || a > ex1 + 0.05) return false;
      var dx = a - ac; var top = z1 > spring ? spring + Math.sqrt(Math.max(0, ar * ar - dx * dx)) * ((archTop - spring) / ar) : spring;
      return z0 < top;
    }
    faceS(ch, 0, ex0, PL, WALL, K.stone);
    faceS(ch, ex1, cw, PL, WALL, K.stone);
    faceS(ch, ex0, ex1, archTop - 0.02, WALL, K.stone);
    faceE(cw, 0, ch, PL, WALL, K.stoneLo);

    // ---------- 3) compact entrance steps: hug the threshold, never wider than the doorway surround ----------
    var sN = 2, stepD = 0.15, stepH = PL / sN;
    var stepsGeo = [];
    for (var si = sN - 1; si >= 0; si--) {
      var y0s = ch + si * stepD, y1s = ch + (si + 1) * stepD;
      var zt = stepH * (sN - 1 - si);
      var xa = ex0 - 0.14, xb = ex1 + 0.14;
      topRect(xa, y0s, xb, y1s, zt + stepH, K.stoneHi);
      faceS(y1s, xa, xb, zt, zt + stepH, K.stone);
      faceE(xb, y0s, y1s, zt, zt + stepH, K.stoneLo);
      stepsGeo.push([xa, y0s, xb, y1s, zt, zt + stepH]);
    }

    // ---------- 4) roof slab seated on the walls + crenellated parapet ----------
    topRect(-0.08, -0.08, cw + 0.08, ch + 0.08, WALL, K.roof);
    var PT = 0.26; // parapet thickness
    faceS(ch + 0.08, -0.08, cw + 0.08, WALL, PAR - 0.12, K.stone);
    faceE(cw + 0.08, -0.08, ch + 0.08, WALL, PAR - 0.12, K.stoneLo);
    var crenS = [], crenE = [];
    function crenelS(xa, xb) {
      faceS(ch + 0.08, xa, xb, PAR - 0.12, PAR, K.stoneHi);
      topRect(xa, ch + 0.08 - PT, xb, ch + 0.08, PAR, K.trim);
      crenS.push([xa, xb]);
    }
    function crenelE(ya, yb) {
      faceE(cw + 0.08, ya, yb, PAR - 0.12, PAR, K.stone);
      topRect(cw + 0.08 - PT, ya, cw + 0.08, yb, PAR, K.trim);
      crenE.push([ya, yb]);
    }
    topRect(-0.08, -0.08, cw + 0.08, -0.08 + PT, PAR - 0.12, K.stone);
    topRect(-0.08, -0.08, -0.08 + PT, ch + 0.08, PAR - 0.12, K.stone);
    for (var cs = -0.08; cs < cw - 0.2; cs += 0.8) crenelS(cs, Math.min(cw + 0.08, cs + 0.46));
    for (var ce = -0.08; ce < ch - 0.2; ce += 0.8) crenelE(ce, Math.min(ch + 0.08, ce + 0.46));
    crenelS(cw + 0.08 - 0.46, cw + 0.08);
    // south-east corner turret cap
    faceS(ch + 0.12, cw - 0.5, cw + 0.12, WALL, PAR + 0.16, K.stoneHi);
    faceE(cw + 0.12, ch - 0.5, ch + 0.12, WALL, PAR + 0.16, K.stone);
    topRect(cw - 0.5, ch - 0.5, cw + 0.12, ch + 0.12, PAR + 0.16, K.trim);

    // ---------- 5) painterly weathered masonry pass (pixel level, bake-time only) ----------
    (function () {
      var P = makePainter(x, W, H, ox, oy, k, cam);
      // ids: 1 foundation S, 2 foundation E, 3 wall S, 4 wall E, 5 roof, 6 parapet S, 7 parapet E,
      //      8 crenel S faces, 9 crenel E faces, 10 crenel/parapet tops, 11 steps, 12 plinth top, 13 turret
      P.region([X(0, ch, fLo - 0.02), X(cw, ch, fLo - 0.02), X(cw, ch, PL), X(0, ch, PL)], 1);
      P.region([X(cw, 0, fLo - 0.02), X(cw, ch, fLo - 0.02), X(cw, ch, PL), X(cw, 0, PL)], 2);
      P.region([X(0, ch, PL), X(cw, ch, PL), X(cw, ch, WALL), X(0, ch, WALL)], 3);
      P.region([X(cw, 0, PL), X(cw, ch, PL), X(cw, ch, WALL), X(cw, 0, WALL)], 4);
      P.region([X(-0.08, -0.08, WALL), X(cw + 0.08, -0.08, WALL), X(cw + 0.08, ch + 0.08, WALL), X(-0.08, ch + 0.08, WALL)], 5);
      P.region([X(-0.08, ch + 0.08, WALL), X(cw + 0.08, ch + 0.08, WALL), X(cw + 0.08, ch + 0.08, PAR - 0.12), X(-0.08, ch + 0.08, PAR - 0.12)], 6);
      P.region([X(cw + 0.08, -0.08, WALL), X(cw + 0.08, ch + 0.08, WALL), X(cw + 0.08, ch + 0.08, PAR - 0.12), X(cw + 0.08, -0.08, PAR - 0.12)], 7);
      crenS.forEach(function (q) { P.region([X(q[0], ch + 0.08, PAR - 0.12), X(q[1], ch + 0.08, PAR - 0.12), X(q[1], ch + 0.08, PAR), X(q[0], ch + 0.08, PAR)], 8); });
      crenE.forEach(function (q) { P.region([X(cw + 0.08, q[0], PAR - 0.12), X(cw + 0.08, q[1], PAR - 0.12), X(cw + 0.08, q[1], PAR), X(cw + 0.08, q[0], PAR)], 9); });
      stepsGeo.forEach(function (g) {
        P.region([X(g[0], g[1], g[5]), X(g[2], g[1], g[5]), X(g[2], g[3], g[5]), X(g[0], g[3], g[5])], 11);
        P.region([X(g[0], g[3], g[4]), X(g[2], g[3], g[4]), X(g[2], g[3], g[5]), X(g[0], g[3], g[5])], 11);
      });
      P.region([X(cw - 0.5, ch + 0.12, WALL), X(cw + 0.12, ch + 0.12, WALL), X(cw + 0.12, ch + 0.12, PAR + 0.16), X(cw - 0.5, ch + 0.12, PAR + 0.16)], 13);
      P.region([X(cw + 0.12, ch - 0.5, WALL), X(cw + 0.12, ch + 0.12, WALL), X(cw + 0.12, ch + 0.12, PAR + 0.16), X(cw + 0.12, ch - 0.5, PAR + 0.16)], 14);

      var sd = hashStr("keeptex:" + cave.pal + ":" + cw + "x" + ch) & 65535;
      var stS = mix3(hexRgb(K.stone), hexRgb(th.cliffS), 0.3), stE = mix3(hexRgb(K.stoneLo), hexRgb(th.cliffE), 0.3);
      var stHi = hexRgb(K.stoneHi), stDark = mix3(hexRgb(th.cliffDark), [0, 0, 0], 0.15);
      var moss = hexRgb(th.moss), mossHi = hexRgb(th.mossHi);
      var roofB = mix3(hexRgb(K.roof), hexRgb(th.roofMid), 0.35), roofH2 = mix3(hexRgb(K.roofHi), hexRgb(th.roofHi), 0.3);
      var torchC = hexRgb(K.torch), warm = [255, 176, 90];
      var torchZ = 0.64, tLx = ex0 - 0.28, tRx = ex1 + 0.28;
      var out = [0, 0, 0];
      function light(col, f) { return [col[0] * f, col[1] * f, col[2] * f]; }
      function torchSpill(col, u, z, face) {
        var best = 0;
        var d1 = Math.sqrt((u - tLx) * (u - tLx) + (z - torchZ) * (z - torchZ) * 1.3);
        var d2 = Math.sqrt((u - tRx) * (u - tRx) + (z - torchZ) * (z - torchZ) * 1.3);
        best = Math.max(Math.max(0, 1 - d1 / 1.25), Math.max(0, 1 - d2 / 1.25));
        // doorway glow spilling onto the surround and threshold
        var dd = Math.sqrt((u - ac) * (u - ac) * 0.8 + Math.max(0, z - 0.2) * Math.max(0, z - 0.2));
        best = Math.max(best, Math.max(0, 1 - dd / 1.35) * 0.55);
        if (best <= 0) return col;
        var flick = 0.9 + 0.1 * fbm(u * 5, z * 5, sd + 77);
        return mix3(col, warm, Math.min(0.5, best * best * 0.55 * flick));
      }
      P.apply(function (id, px, py, o) {
        var col, u, z, w;
        if (id === 1 || id === 3) {
          w = P.planeY(px, py, ch); u = w[0]; z = w[1];
          if (id === 3 && inDoor(u, z, z + 0.001) && z < archTop + 0.02 && u > ex0 - 0.02 && u < ex1 + 0.02) return false;
          var found = id === 1 && z < 0.02;
          masonry(u, z + 4, sd + (found ? 3 : 0), found ? mix3(stS, stDark, 0.22) : stS, stDark, stHi, found ? 0.32 : 0.25, found ? 0.78 : 0.62, out, moss, found ? 0.55 : 0.25);
          col = out.slice();
          // directional top-left light: lighter toward the top and the west end
          col = light(col, 0.9 + 0.16 * Math.max(0, Math.min(1, (z + FD) / (WALL + FD))) - 0.06 * (u / cw));
          if (id === 3 && z > WALL - 0.22) col = light(col, 1 - 0.42 * (z - (WALL - 0.22)) / 0.22); // AO under parapet
          if (z < 0.55) { // moss / soot toward the base and down the foundation
            var mAmt = Math.max(0, Math.min(1, (0.55 - z) / (0.55 + FD)));
            var mn = fbm(u * 2.3, z * 2.3, sd + 41);
            col = mix3(col, mix3(col, [0, 0, 0], 0.45), mAmt * 0.75);
            if (mn > 0.52) col = mix3(col, moss, Math.min(0.6, (mn - 0.52) * 2.2) * (0.35 + mAmt));
          }
          if (z < fLo + 0.35) col = mix3(col, [6, 5, 4], Math.min(0.85, (fLo + 0.35 - z) / 0.35 * 0.85)); // buried foot
          if (id === 3) col = torchSpill(col, u, z, "s");
          // plinth course line
          if (Math.abs(z - PL) < 0.018) col = mix3(col, stDark, 0.6);
          if (z > PL - 0.05 && z < PL - 0.012) col = mix3(col, stHi, 0.25);
        } else if (id === 2 || id === 4) {
          w = P.planeX(px, py, cw); u = w[0]; z = w[1];
          var foundE = id === 2 && z < 0.02;
          masonry(u, z + 4, sd + 11 + (foundE ? 3 : 0), foundE ? mix3(stE, stDark, 0.25) : stE, stDark, stHi, foundE ? 0.32 : 0.25, foundE ? 0.78 : 0.62, out, moss, foundE ? 0.5 : 0.2);
          col = light(out.slice(), 0.78 + 0.12 * Math.max(0, Math.min(1, (z + FD) / (WALL + FD))));
          if (id === 4 && z > WALL - 0.22) col = light(col, 1 - 0.4 * (z - (WALL - 0.22)) / 0.22);
          if (z < 0.55) {
            var mAmtE = Math.max(0, Math.min(1, (0.55 - z) / (0.55 + FD)));
            var mnE = fbm(u * 2.3, z * 2.3, sd + 43);
            col = mix3(col, mix3(col, [0, 0, 0], 0.45), mAmtE * 0.75);
            if (mnE > 0.52) col = mix3(col, moss, Math.min(0.6, (mnE - 0.52) * 2.2) * (0.35 + mAmtE));
          }
          if (z < fLo + 0.35) col = mix3(col, [6, 5, 4], Math.min(0.85, (fLo + 0.35 - z) / 0.35 * 0.85));
          if (Math.abs(z - PL) < 0.018) col = mix3(col, stDark, 0.6);
        } else if (id === 5) {
          w = P.horiz(px, py, WALL); u = w[0]; z = w[1];
          masonry(u, z, sd + 21, roofB, mix3(stDark, roofB, 0.42), roofH2, 0.95, 0.95, out, moss, 0.12);
          col = out.slice();
          // roof: slightly darker toward the back, weathered patches
          col = light(col, 0.86 + 0.12 * ((u + z) / (cw + ch)));
          var pt = fbm(u * 1.7, z * 1.7, sd + 51);
          if (pt > 0.62) col = mix3(col, moss, (pt - 0.62) * 0.9);
        } else if (id === 6 || id === 8 || id === 13) {
          w = P.planeY(px, py, id === 13 ? ch + 0.12 : ch + 0.08); u = w[0]; z = w[1];
          masonry(u, z, sd + 31, id === 6 ? stS : mix3(stS, stHi, 0.18), stDark, stHi, 0.22, 0.46, out, moss, 0.1);
          col = light(out.slice(), id === 6 ? 0.92 : 1.02);
          if (id === 6 && z < WALL + 0.08) col = light(col, 0.78); // shadow line where parapet meets the roof edge
        } else if (id === 7 || id === 9 || id === 14) {
          w = P.planeX(px, py, id === 14 ? cw + 0.12 : cw + 0.08); u = w[0]; z = w[1];
          masonry(u, z, sd + 33, stE, stDark, stHi, 0.22, 0.46, out, moss, 0.1);
          col = light(out.slice(), id === 7 ? 0.76 : 0.86);
        } else if (id === 11) {
          w = P.planeY(px, py, ch + stepD * 2); u = w[0]; z = w[1];
          var hh = P.horiz(px, py, 0);
          masonry(hh[0], hh[1], sd + 61, mix3(stS, stHi, 0.25), stDark, stHi, 0.3, 0.5, out, moss, 0.3);
          col = out.slice();
          col = torchSpill(col, u, 0.2, "s");
        } else return false;
        o[0] = col[0]; o[1] = col[1]; o[2] = col[2];
      });
    })();

    // crenel / parapet tops: weathered caps with a soft lit lip (drawn after the texture pass)
    (function () {
      crenS.forEach(function (q) {
        topRect(q[0], ch + 0.08 - PT, q[1], ch + 0.08, PAR, rgba(mix3(hexRgb(K.stoneHi), hexRgb(th.rim), 0.35), 0.55));
      });
      crenE.forEach(function (q) {
        topRect(cw + 0.08 - PT, q[0], cw + 0.08, q[1], PAR, rgba(mix3(hexRgb(K.stone), hexRgb(th.rim), 0.3), 0.5));
      });
    })();
    // soft edge shading on the silhouette corners (no hard outline): thin dark seam at the south-east corner
    (function () {
      var q0 = X(cw, ch, fLo + 0.2), q1 = X(cw, ch, WALL);
      x.save(); x.strokeStyle = "rgba(8,6,5,0.45)"; x.lineWidth = Math.max(1, k * 0.02);
      x.beginPath(); x.moveTo(q0.x, q0.y); x.lineTo(q1.x, q1.y); x.stroke(); x.restore();
    })();

    // ---------- 6) lit arched doorway ----------
    function archPts(inset, zLift) {
      var pts = [], a0 = ex0 + inset, a1 = ex1 - inset, rr = (a1 - a0) * 0.5, cc = (a0 + a1) * 0.5;
      pts.push(X(a0, ch, PL - 0.02));
      pts.push(X(a0, ch, spring));
      for (var i = 1; i < 14; i++) {
        var t = Math.PI - (Math.PI * i) / 14;
        pts.push(X(cc + Math.cos(t) * rr, ch, spring + Math.sin(t) * (archTop - spring - inset * 0.6) + (zLift || 0)));
      }
      pts.push(X(a1, ch, spring));
      pts.push(X(a1, ch, PL - 0.02));
      return pts;
    }
    // stone surround: weathered lighter voussoirs, soft dark seam instead of a black outline
    var sur = archPts(-0.2, 0.12);
    makePoly(x, sur, rgb(mix3(hexRgb(K.stoneHi), hexRgb(th.rim), 0.2)), rgba(hexRgb(th.cliffDark), 0.7), lw);
    x.save(); pathOf(sur); x.clip();
    (function () {
      var s0 = X(ac, ch, archTop + 0.3), s1 = X(ac, ch, PL);
      var sg = x.createLinearGradient(s0.x, s0.y, s1.x, s1.y);
      sg.addColorStop(0, "rgba(255,236,200,0.22)"); sg.addColorStop(0.6, "rgba(255,170,80,0.12)"); sg.addColorStop(1, "rgba(255,150,60,0.28)");
      x.fillStyle = sg; x.fillRect(0, 0, W, H);
    })();
    x.restore();
    // warm lit interior: dark at top, glowing floor at the bottom
    var dp = archPts(0.02, 0);
    x.save();
    pathOf(dp);
    var dTop = X(ac, ch, archTop), dBot = X(ac, ch, PL);
    var dg = x.createLinearGradient(dTop.x, dTop.y, dBot.x, dBot.y);
    dg.addColorStop(0, "#140a06"); dg.addColorStop(0.45, "#5a2a10"); dg.addColorStop(0.8, K.glow); dg.addColorStop(1, "#ffe2a0");
    x.fillStyle = dg; x.fill();
    x.clip();
    var fp = X(ac, ch, PL + 0.05);
    var fg = x.createRadialGradient(fp.x, fp.y, 1, fp.x, fp.y, k * 1.1);
    fg.addColorStop(0, "rgba(255,236,180,0.85)"); fg.addColorStop(1, "rgba(255,180,80,0)");
    x.fillStyle = fg; x.beginPath(); x.arc(fp.x, fp.y, k * 1.1, 0, Math.PI * 2); x.fill();
    // inner shadow at the arch rim (depth of the doorway)
    x.strokeStyle = "rgba(10,5,3,0.55)"; x.lineWidth = Math.max(2, k * 0.06); pathOf(dp); x.stroke();
    x.restore();
    // voussoir joints on the surround arch
    x.save(); x.strokeStyle = rgba(hexRgb(th.cliffDark), 0.75); x.lineWidth = Math.max(0.8, k * 0.014);
    for (var v = 1; v < 7; v++) {
      var tv = Math.PI - (Math.PI * v) / 7;
      var ri = ar - 0.02, ro = ar + 0.2;
      var va = X(ac + Math.cos(tv) * ri, ch, spring + Math.sin(tv) * (archTop - spring)), vb = X(ac + Math.cos(tv) * ro, ch, spring + Math.sin(tv) * (archTop - spring + 0.12));
      x.beginPath(); x.moveTo(va.x, va.y); x.lineTo(vb.x, vb.y); x.stroke();
    }
    x.restore();
    // keystone
    makePoly(x, [X(ac - 0.16, ch, archTop - 0.1), X(ac + 0.16, ch, archTop - 0.1), X(ac + 0.2, ch, archTop + 0.2), X(ac - 0.2, ch, archTop + 0.2)], rgb(mix3(hexRgb(K.trim), hexRgb(K.stoneHi), 0.35)), rgba(hexRgb(th.cliffDark), 0.7), lw * 0.8);
    // warm light spilling out of the doorway onto the steps and ground in front
    (function () {
      var sp = X(ac, ch + 0.25, 0.05);
      x.save();
      var sgr = x.createRadialGradient(sp.x, sp.y, 1, sp.x, sp.y, k * 1.3);
      sgr.addColorStop(0, "rgba(255,190,100,0.38)"); sgr.addColorStop(1, "rgba(255,150,60,0)");
      x.fillStyle = sgr; x.beginPath(); x.ellipse(sp.x, sp.y, k * 1.3, k * 0.55, 0, 0, Math.PI * 2); x.fill();
      x.restore();
    })();

    // ---------- 7) banners and torches flanking the doorway ----------
    function banner(bx) {
      var top = WALL - 0.08, bot = 0.5, hw = 0.24;
      var r0 = X(bx - hw - 0.08, ch + 0.01, top + 0.04), r1 = X(bx + hw + 0.08, ch + 0.01, top + 0.04);
      x.strokeStyle = rgb(mix3(hexRgb(K.trim), [60, 40, 20], 0.25)); x.lineWidth = Math.max(1.4, k * 0.035);
      x.beginPath(); x.moveTo(r0.x, r0.y); x.lineTo(r1.x, r1.y); x.stroke();
      var pts = [X(bx - hw, ch + 0.02, top), X(bx + hw, ch + 0.02, top), X(bx + hw, ch + 0.02, bot + 0.12), X(bx, ch + 0.02, bot - 0.1), X(bx - hw, ch + 0.02, bot + 0.12)];
      var bA = hexRgb(K.banner), bB = hexRgb(K.banner2);
      makePoly(x, pts, rgb(mix3(bA, [0, 0, 0], 0.08)), rgba(mix3(bA, [0, 0, 0], 0.6), 0.8), lw * 0.7);
      x.save(); pathOf(pts); x.clip();
      // cloth folds: vertical light / shade bands
      var f0 = X(bx - hw, ch, top), f1 = X(bx + hw, ch, top);
      var cg = x.createLinearGradient(f0.x, f0.y, f1.x, f1.y);
      cg.addColorStop(0, "rgba(0,0,0,0.42)"); cg.addColorStop(0.22, "rgba(255,255,255,0.2)"); cg.addColorStop(0.45, "rgba(0,0,0,0.22)");
      cg.addColorStop(0.62, "rgba(255,255,255,0.16)"); cg.addColorStop(0.82, "rgba(0,0,0,0.18)"); cg.addColorStop(1, "rgba(0,0,0,0.48)");
      x.fillStyle = cg; x.fillRect(0, 0, W, H);
      var t0 = X(bx, ch, top), t1 = X(bx, ch, bot);
      var vg = x.createLinearGradient(t0.x, t0.y, t1.x, t1.y);
      vg.addColorStop(0, "rgba(255,230,190,0.12)"); vg.addColorStop(1, "rgba(0,0,0,0.35)");
      x.fillStyle = vg; x.fillRect(0, 0, W, H);
      x.restore();
      // stripe
      makePoly(x, [X(bx - 0.06, ch + 0.03, top), X(bx + 0.06, ch + 0.03, top), X(bx + 0.06, ch + 0.03, bot), X(bx, ch + 0.03, bot - 0.1), X(bx - 0.06, ch + 0.03, bot)], rgba(bB, 0.92), null, 0);
      var ep = X(bx, ch + 0.03, top - 0.26);
      x.fillStyle = K.trim; x.beginPath(); x.arc(ep.x, ep.y, Math.max(1.6, k * 0.06), 0, Math.PI * 2); x.fill();
      x.fillStyle = "rgba(255,250,230,0.55)"; x.beginPath(); x.arc(ep.x - k * 0.02, ep.y - k * 0.02, Math.max(0.8, k * 0.025), 0, Math.PI * 2); x.fill();
    }
    function torch(tx) {
      var bz = 0.62;
      var b0 = X(tx, ch + 0.02, bz - 0.22), b1 = X(tx, ch + 0.02, bz);
      x.strokeStyle = "#2e1d10"; x.lineWidth = Math.max(1.6, k * 0.05);
      x.beginPath(); x.moveTo(b0.x, b0.y); x.lineTo(b1.x, b1.y); x.stroke();
      var fp2 = X(tx, ch + 0.02, bz + 0.02);
      var tg = x.createRadialGradient(fp2.x, fp2.y, 1, fp2.x, fp2.y, k * 1.15);
      tg.addColorStop(0, "rgba(255,200,110,0.62)"); tg.addColorStop(0.45, "rgba(255,150,50,0.26)"); tg.addColorStop(1, "rgba(255,120,30,0)");
      x.fillStyle = tg; x.beginPath(); x.arc(fp2.x, fp2.y, k * 1.15, 0, Math.PI * 2); x.fill();
      var fl = X(tx, ch + 0.02, bz + 0.2);
      x.fillStyle = K.torch; x.beginPath(); x.moveTo(fp2.x - k * 0.08, fp2.y); x.quadraticCurveTo(fp2.x - k * 0.09, fl.y + k * 0.04, fl.x, fl.y - k * 0.06); x.quadraticCurveTo(fp2.x + k * 0.09, fl.y + k * 0.04, fp2.x + k * 0.08, fp2.y); x.closePath(); x.fill();
      x.fillStyle = "#fff4c8"; x.beginPath(); x.ellipse(fp2.x, fp2.y - k * 0.05, k * 0.035, k * 0.07, 0, 0, Math.PI * 2); x.fill();
    }
    banner(ex0 - 0.72);
    banner(ex1 + 0.72);
    torch(ex0 - 0.28);
    torch(ex1 + 0.28);
    // east wall banner
    (function () {
      var by = ch * 0.5, top = WALL - 0.08, bot = 0.52, hw = 0.26;
      var pts = [X(cw + 0.02, by - hw, top), X(cw + 0.02, by + hw, top), X(cw + 0.02, by + hw, bot + 0.12), X(cw + 0.02, by, bot - 0.1), X(cw + 0.02, by - hw, bot + 0.12)];
      var bA = hexRgb(K.banner), bB = hexRgb(K.banner2);
      makePoly(x, pts, rgb(mix3(bA, [0, 0, 0], 0.18)), rgba(mix3(bA, [0, 0, 0], 0.6), 0.8), lw * 0.7);
      x.save(); pathOf(pts); x.clip();
      var f0 = X(cw, by - hw, top), f1 = X(cw, by + hw, top);
      var cg = x.createLinearGradient(f0.x, f0.y, f1.x, f1.y);
      cg.addColorStop(0, "rgba(0,0,0,0.4)"); cg.addColorStop(0.3, "rgba(255,255,255,0.16)"); cg.addColorStop(0.6, "rgba(0,0,0,0.2)"); cg.addColorStop(1, "rgba(0,0,0,0.45)");
      x.fillStyle = cg; x.fillRect(0, 0, W, H);
      x.restore();
      makePoly(x, [X(cw + 0.03, by - 0.06, top), X(cw + 0.03, by + 0.06, top), X(cw + 0.03, by + 0.06, bot), X(cw + 0.03, by, bot - 0.1), X(cw + 0.03, by - 0.06, bot)], rgba(bB, 0.9), null, 0);
    })();
    try { cv.__abKeep = { k: k, ox: ox, oy: oy, cw: cw, ch: ch, ex0: ex0, ex1: ex1, c: c, sn: sn, p: p, hz: hz }; } catch (eK) {}
    var res = { c: cv, ox: ox / n, oy: oy / n, w: W / n, h: H / n };
    cachePut(key, res);
    stats.caveRoofBakes++;
    stats.totalBakes++;
    return res;
  }

  function blit(e, bk, P, alpha) {
    if (!bk || !bk.c) return;
    e.save();
    if (alpha != null && alpha < 0.999) e.globalAlpha = alpha;
    e.drawImage(bk.c, P.x - bk.ox, P.y - bk.oy, bk.w, bk.h);
    e.restore();
    stats.draws++;
  }

  function drawTerrain(e, d, g, s, n, cam, time, abL) {
    if (!cam || !cam.on) return;
    var data = ensure(d);
    if (!data) return;

    // Draw raised plateaus (cliff faces, shadows, elevated tops, stone ramps)
    for (var i = 0; i < data.plateaus.length; i++) {
      var pl = data.plateaus[i];
      var P = g(pl.x0, pl.y0);
      var bk = bakePlateau(pl, cam, s, n);
      blit(e, bk, P, 1);
    }

    // Draw cutaway cave interior floors & arch jambs
    for (var j = 0; j < data.caves.length; j++) {
      var cv = data.caves[j];
      var C = g(cv.x0, cv.y0);
      var fb = bakeCaveFloor(cv, cam, s, n);
      blit(e, fb, C, 1);

      // Push warm/mystic sconce light points when inside or near cave
      if (abL && abL.pts && abL.pts.length < 248 && cv.roofAlpha < 0.92) {
        var th = themeFor(cv.pal);
        for (var q = 0; q < cv.sconces.length && abL.pts.length < 252; q++) {
          var sc = cv.sconces[q];
          var sp = g(sc.x, sc.y);
          abL.pts.push(sp.x, sp.y - s * 0.25, s * 2.4, th.lightType || 1);
        }
      }
    }
  }

  function drawRoofs(e, d, g, s, n, cam) {
    if (!cam || !cam.on) return;
    var data = ensure(d);
    if (!data || !data.caves.length) return;

    for (var i = 0; i < data.caves.length; i++) {
      var cv = data.caves[i];
      if (cv.roofAlpha <= 0.01) continue;
      var C = g(cv.x0, cv.y0);
      var rb = bakeCaveRoof(cv, cam, s, n);
      blit(e, rb, C, cv.roofAlpha);
    }
  }

  function inspect(d, player) {
    var data = ensure(d);
    if (!data) return { active: false, plateaus: [], caves: [] };
    return {
      active: true,
      structureStyle: "grounded-keep",
      pal: data.pal,
      playerElev: player ? elevAt(d, player.x, player.y) : 0,
      plateaus: data.plateaus.map(function (pl) {
        return {
          x0: pl.x0, y0: pl.y0, x1: pl.x1, y1: pl.y1,
          rx0: pl.rx0, rx1: pl.rx1, ry0: pl.ry0, ry1: pl.ry1,
          center: { x: (pl.x0 + pl.x1) * 0.5, y: (pl.y0 + pl.y1) * 0.5 },
          rampBottom: { x: (pl.rx0 + pl.rx1) * 0.5, y: pl.ry1 + 0.55 },
          rampMid: { x: (pl.rx0 + pl.rx1) * 0.5, y: (pl.ry0 + pl.ry1) * 0.5 },
          rampTop: { x: (pl.rx0 + pl.rx1) * 0.5, y: pl.ry0 - 0.55 }
        };
      }),
      caves: data.caves.map(function (cv) {
        return {
          x0: cv.x0, y0: cv.y0, x1: cv.x1, y1: cv.y1,
          ex0: cv.ex0, ex1: cv.ex1,
          roofAlpha: cv.roofAlpha,
          inside: cv.inside,
          outsidePos: { x: (cv.ex0 + cv.ex1) * 0.5, y: cv.y1 + 1.35 },
          insidePos: { x: (cv.x0 + cv.x1) * 0.5, y: (cv.y0 + cv.y1) * 0.5 + 0.4 }
        };
      })
    };
  }

  function getStats() {
    return {
      plateauBakes: stats.plateauBakes,
      caveFloorBakes: stats.caveFloorBakes,
      caveRoofBakes: stats.caveRoofBakes,
      totalBakes: stats.totalBakes,
      cacheHits: stats.cacheHits,
      draws: stats.draws,
      cacheSize: cache.size
    };
  }


  function onPlateauFloor(d, x, y) {
    var data = d && d._elevData;
    if (!data || !data.plateaus) return false;
    for (var i = 0; i < data.plateaus.length; i++) {
      var pl = data.plateaus[i];
      if (x >= pl.x0 && x <= pl.x1 && y >= pl.y0 && y <= pl.y1) return true;
      if (x >= pl.rx0 && x <= pl.rx1 && y >= pl.ry0 && y <= pl.ry1) return true;
    }
    return false;
  }

  function mapEdges(d) {
    var data = ensure(d);
    if (!data) return [];
    var out = [];
    for (var i = 0; i < data.plateaus.length; i++) {
      var pl = data.plateaus[i];
      for (var j = 0; j < pl.segs.length; j++) out.push(pl.segs[j]);
    }
    for (var k = 0; k < data.caves.length; k++) {
      var cv = data.caves[k];
      for (var m = 0; m < cv.segs.length; m++) out.push(cv.segs[m]);
    }
    return out;
  }

  root.ABElevation = {
    ELEV_H: ELEV_H,
    ensure: ensure,
    onPlateauFloor: onPlateauFloor,
    mapEdges: mapEdges,
    elevAt: elevAt,
    liftPx: liftPx,
    blocked: blocked,
    tick: tick,
    drawTerrain: drawTerrain,
    drawRoofs: drawRoofs,
    inspect: inspect,
    stats: getStats
  };
})(window);
