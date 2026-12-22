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
        if (pointInRect(pr.x, pr.y, rect, pad)) return false;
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

  function findPlacement(d, pw, ph, extraSouth, existing, rng, preferNearSpawn) {
    var sx = d.spawn ? d.spawn.x : d.w * 0.25;
    var sy = d.spawn ? d.spawn.y : d.h * 0.5;
    var best = null, bestScore = 1e9;
    // Deterministic candidate grid scan (step 2) so placement is fast and guaranteed
    for (var y = 4; y <= d.h - ph - extraSouth - 4; y += 2) {
      for (var x = 4; x <= d.w - pw - 4; x += 2) {
        var box = { x0: x, y0: y, x1: x + pw, y1: y + ph + extraSouth };
        if (!isRegionValid(d, box, existing)) continue;
        var cx = x + pw * 0.5, cy = y + ph * 0.5;
        var dist = Math.hypot(cx - sx, cy - sy);
        // Prefer 9..24 tiles from spawn so player encounters it naturally without crowding spawn
        var ideal = preferNearSpawn ? 13 : 20;
        var score = Math.abs(dist - ideal) + rng() * 3.5;
        if (score < bestScore) {
          bestScore = score;
          best = { x0: x, y0: y, x1: x + pw, y1: y + ph, box: box };
        }
      }
    }
    return best;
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
      [rx0, ry0, rx0, ry1 - 0.15], // Ramp west curb
      [rx1, ry0, rx1, ry1 - 0.15]  // Ramp east curb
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
    var p1 = findPlacement(d, 6, 5, 3, placed, rng, true);
    if (p1) {
      var pl1 = makePlateau(p1, pal);
      data.plateaus.push(pl1);
      placed.push(pl1.box);
      // Clear trees/rocks on plateau top, ramp, and 1.5-tile ramp landing apron
      clearTiles(d, pl1.x0, pl1.y0, pl1.x1, pl1.y1);
      clearTiles(d, pl1.rx0 - 0.6, pl1.ry0, pl1.rx1 + 0.6, pl1.ry1 + 1.5);
    }

    // 2) Place walk-in cutaway cave / grotto
    var c1 = findPlacement(d, 7, 6, 2, placed, rng, false);
    if (c1) {
      var cv1 = makeCave(c1, pal);
      data.caves.push(cv1);
      placed.push(cv1.box);
      // Clear interior and entrance apron so player walks right in smoothly
      clearTiles(d, cv1.x0, cv1.y0, cv1.x1, cv1.y1);
      clearTiles(d, cv1.ex0 - 0.8, cv1.y1, cv1.ex1 + 0.8, cv1.y1 + 2.0);
    }

    // 3) Optional second smaller plateau on larger zones
    if (d.w >= 44 && d.h >= 40) {
      var p2 = findPlacement(d, 5, 4, 3, placed, rng, false);
      if (p2) {
        var pl2 = makePlateau(p2, pal);
        data.plateaus.push(pl2);
        placed.push(pl2.box);
        clearTiles(d, pl2.x0, pl2.y0, pl2.x1, pl2.y1);
        clearTiles(d, pl2.rx0 - 0.6, pl2.ry0, pl2.rx1 + 0.6, pl2.ry1 + 1.5);
      }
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

  function tick(d, player, dt) {
    var data = ensure(d);
    if (!data || !player) return;
    var step = Math.min(1, Math.max(0.016, dt || 0.016) * ROOF_FADE_SPEED);
    for (var i = 0; i < data.caves.length; i++) {
      var cv = data.caves[i];
      var inside = inCave(cv, player.x, player.y);
      cv.inside = inside;
      var target = inside ? ROOF_FADE_IN : 1.0;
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

  function bakeCaveRoof(cave, cam, s, n) {
    var k = Math.round(s * n);
    var key = "cr3:" + cave.pal + ":" + cave.w + "x" + cave.h + ":" + k;
    var hit = cache.get(key);
    if (hit) { stats.cacheHits++; return hit; }

    var th = themeFor(cave.pal);
    var c = cam.c, sn = cam.sn, p = cam.p, hz = (cam.hs || 1) * (cam.cp || 0.819);
    var cw = cave.w, ch = cave.h;
    var ex0 = cave.ex0 - cave.x0, ex1 = cave.ex1 - cave.x0;
    var roofH = 1.28;
    var pad = 1.5;
    var W = Math.ceil(((cw + pad * 2) * c + (ch + pad * 2) * sn) * k) + 16;
    var H = Math.ceil(((cw + pad * 2) * sn + (ch + pad * 2) * c) * p * k + (roofH + 0.9) * hz * k) + 16;
    var ox = Math.round((ch + pad) * sn * k + 8);
    var oy = Math.round((roofH + 0.7) * hz * k + pad * p * k + 8);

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

    var rng = mulberry32(hashStr("crbake2:" + cave.pal + ":" + cw + "x" + ch));

    // 1) Cast shadow around cave exterior
    makePoly(x, [X(0.2, ch, 0), X(cw + 0.85, ch, 0), X(cw + 0.95, ch + 0.95, 0), X(0.3, ch + 0.95, 0)], "rgba(0,0,0,0.46)");
    makePoly(x, [X(cw, 0.2, 0), X(cw + 0.95, 0.4, 0), X(cw + 0.95, ch + 0.85, 0), X(cw, ch, 0)], "rgba(0,0,0,0.50)");

    // 2) Exterior rocky cave walls with painted stone grain
    var wallH = 0.96;
    var swL = [X(0, ch, 0), X(ex0, ch, 0), X(ex0, ch, wallH), X(0, ch, wallH)];
    var swR = [X(ex1, ch, 0), X(cw, ch, 0), X(cw, ch, wallH), X(ex1, ch, wallH)];
    var ew = [X(cw, 0, 0), X(cw, ch, 0), X(cw, ch, wallH), X(cw, 0, wallH)];
    makePoly(x, swL, th.roofMid, th.crack, Math.max(1, k * 0.025));
    paintRockGrain(x, swL, rng, th.cliffDark, th.cliffS, th.moss, 14, k);
    makePoly(x, swR, th.roofMid, th.crack, Math.max(1, k * 0.025));
    paintRockGrain(x, swR, rng, th.cliffDark, th.cliffS, th.moss, 14, k);
    makePoly(x, ew, th.roofDark, th.crack, Math.max(1, k * 0.025));
    paintRockGrain(x, ew, rng, th.crack, th.roofMid, th.moss, 24, k);

    // Painted stone arch lintel over South cave entrance
    var archPts = [X(ex0, ch, 0.72), X(ex1, ch, 0.72), X(ex1, ch, wallH + 0.16), X(ex0, ch, wallH + 0.16)];
    makePoly(x, archPts, th.cliffS, th.crack, Math.max(1.2, k * 0.03));
    paintRockGrain(x, archPts, rng, th.cliffDark, th.rampEdge, th.moss, 10, k);
    for (var v = 1; v < 5; v++) {
      var vt = ex0 + (ex1 - ex0) * (v / 5);
      var va = X(vt, ch, 0.72), vb = X(vt, ch, wallH + 0.16);
      x.strokeStyle = th.crack; x.lineWidth = Math.max(1, k * 0.024);
      x.beginPath(); x.moveTo(va.x, va.y); x.lineTo(vb.x, vb.y); x.stroke();
    }
    makePoly(x, [X(ex0 + 0.08, ch, 0.02), X(ex1 - 0.08, ch, 0.02), X(ex1 - 0.08, ch, 0.72), X(ex0 + 0.08, ch, 0.72)], "rgba(6,4,3,0.74)");

    // 3) Layered painted rocky roof canopy dome with boulder strata & moss drapes
    var roofBase = [X(-0.1, -0.1, wallH), X(cw + 0.1, -0.1, wallH), X(cw + 0.1, ch + 0.08, wallH), X(-0.1, ch + 0.08, wallH)];
    makePoly(x, roofBase, th.roofTop, th.crack, Math.max(1.2, k * 0.03));
    paintRockGrain(x, roofBase, rng, th.roofDark, th.roofHi, th.moss, 56, k);

    var inX = 0.85, inY = 0.75;
    makePoly(x, [X(inX, ch - inY, wallH), X(cw - inX, ch - inY, wallH), X(cw - inX, ch - inY, roofH), X(inX, ch - inY, roofH)], th.roofMid, th.crack, 1);
    makePoly(x, [X(cw - inX, inY, wallH), X(cw - inX, ch - inY, wallH), X(cw - inX, ch - inY, roofH), X(cw - inX, inY, roofH)], th.roofDark, th.crack, 1);
    var crownPts = [X(inX, inY, roofH), X(cw - inX, inY, roofH), X(cw - inX, ch - inY, roofH), X(inX, ch - inY, roofH)];
    makePoly(x, crownPts, th.roofHi, th.crack, Math.max(1, k * 0.025));
    paintRockGrain(x, crownPts, rng, th.roofDark, th.rim, th.mossHi, 38, k);

    // Subtle rim light along crown ridge
    var rNW = X(inX, inY, roofH), rNE = X(cw - inX, inY, roofH), rSW = X(inX, ch - inY, roofH);
    x.strokeStyle = "rgba(255,238,210,0.30)";
    x.lineWidth = Math.max(1.2, k * 0.03);
    x.beginPath(); x.moveTo(rSW.x, rSW.y); x.lineTo(rNW.x, rNW.y); x.lineTo(rNE.x, rNE.y); x.stroke();

    textureCaveRoof(cv, cave, cam, s, n, ox, oy, k);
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

  root.ABElevation = {
    ELEV_H: ELEV_H,
    ensure: ensure,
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
