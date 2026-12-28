/* v94b TTPC-46: Act 4 painted zone art pass + Ember Rift palette variety.
   - Act 4 zones (Ashgate, Pale Steps, Quiet Fields, Ember Tombs, Stair of Names, The First Kiln) get a painted
     pixel-level grit / crack / scar / ash-drift pass baked ONCE into the cached ground picture (index.html isoBuild,
     right after ABZoneGfx.bake + ABWalls.bake), plus baked masonry grime on wall tiles and Act 4 environmental scars
     (white-ash drifts, cracked white-ash plates, obsidian slag shards, scorched basalt, bone scatter).
   - Ember Rifts rotate through 5 dark-fantasy themes deterministically by tier + rift floor level:
       Scorched Basalt, Ashen Crypt, Verdant Mire, Frost-Bitten Glass, Blood-Kiln Sanctum.
     The theme repaints the cached ground (luminance-mapped palette + painted features), tints rift wall faces/tops
     (cached per theme), adds a cached atmosphere tint + vignette, and draws a few floating embers/spores/flakes
     (static under LOW_FX / reduced motion).
   - 0 steady-state per-frame re-bakes: everything is cached; per frame only cached blits + mote positions. */
(function (root) {
  "use strict";

  var ACT4 = {
    ashgate: "ashgate", pale_steps: "pale_steps", quiet_fields: "quiet_fields",
    ember_tombs: "ember_tombs", stair_of_names: "stair_of_names", first_kiln: "first_kiln"
  };

  // Act 4 zone looks. grit = painted tooth strength; crack/ash/slag colours.
  var A4 = {
    ashgate: { grit: 17, crack: "#4a443c", crackHi: "#f2ebdd", ash: "#e6dfd0", ashDark: "#8e877a", slag: "#1d1a18", slagHi: "#4a4440",
      scar: "#2a211c", ember: null, bone: "#d8d0c0", wallGrime: "rgba(40,34,28,0.16)", tone: [1.0, 0.985, 0.95], feat: "town" },
    pale_steps: { grit: 19, crack: "#3e3a33", crackHi: "#f4eee2", ash: "#ece6d8", ashDark: "#8a847a", slag: "#232120", slagHi: "#55504a",
      scar: "#2c2822", ember: null, bone: "#e2dccf", wallGrime: "rgba(30,28,26,0.2)", tone: [0.99, 0.985, 0.97], feat: "limestone" },
    quiet_fields: { grit: 16, crack: "#3a342e", crackHi: "#d8d0c2", ash: "#cfc7b8", ashDark: "#6e675e", slag: "#1f1c1a", slagHi: "#4a443e",
      scar: "#241f1b", ember: "#c8642a", bone: "#cfc6b6", wallGrime: "rgba(24,20,18,0.22)", tone: [0.97, 0.95, 0.92], feat: "ashfield" },
    ember_tombs: { grit: 15, crack: "#070504", crackHi: "#5a463a", ash: "#8a7c6c", ashDark: "#3a322c", slag: "#0c0a09", slagHi: "#3c302a",
      scar: "#120a07", ember: "#ff7a2a", bone: "#b8aa98", wallGrime: "rgba(10,6,4,0.25)", tone: [1.0, 0.97, 0.94], feat: "basalt" },
    stair_of_names: { grit: 15, crack: "#1a1c22", crackHi: "#cfd6e2", ash: "#c8ced8", ashDark: "#5e6470", slag: "#101216", slagHi: "#3a3e48",
      scar: "#14161c", ember: "#d8e4ff", bone: "#c8c4ba", wallGrime: "rgba(10,12,18,0.22)", tone: [0.97, 0.985, 1.02], feat: "stair" },
    first_kiln: { grit: 16, crack: "#060403", crackHi: "#6a4a30", ash: "#9a8870", ashDark: "#3e322a", slag: "#0a0807", slagHi: "#443428",
      scar: "#160a05", ember: "#ffd27a", bone: "#c8b8a0", wallGrime: "rgba(8,4,2,0.25)", tone: [1.02, 0.98, 0.93], feat: "molten" }
  };

  // Ember Rift themes (rotate by tier + floor).
  var RIFT = [
    { id: "basalt", name: "Scorched Basalt", shadow: [16, 11, 9], mid: [62, 46, 39], hi: [138, 112, 92],
      crack: "#070403", crackHi: "#5a3a28", vein: "#ff6a22", veinCore: "#ffd08a", feat: "#1a1210", featHi: "#6a4a38",
      atmo: "rgba(255,110,50,0.07)", vig: "rgba(10,4,2,0.34)", wallFace: "rgba(30,16,10,0.22)", wallTop: "rgba(40,22,14,0.18)",
      mote: "#ff8a3a", moteKind: "ember" },
    { id: "crypt", name: "Ashen Crypt", shadow: [22, 22, 24], mid: [84, 82, 80], hi: [186, 182, 172],
      crack: "#141416", crackHi: "#d8d4ca", vein: null, veinCore: null, feat: "#b8b2a6", featHi: "#e6e0d4",
      atmo: "rgba(170,180,200,0.08)", vig: "rgba(6,6,10,0.36)", wallFace: "rgba(70,72,80,0.22)", wallTop: "rgba(120,120,124,0.14)",
      mote: "#d8d4cc", moteKind: "ash" },
    { id: "mire", name: "Verdant Mire", shadow: [8, 16, 10], mid: [40, 62, 38], hi: [112, 136, 84],
      crack: "#040a05", crackHi: "#4e6a3a", vein: "#7ad04a", veinCore: "#d0ff9a", feat: "#1e3a1a", featHi: "#5a8a3a",
      atmo: "rgba(80,160,70,0.08)", vig: "rgba(2,8,4,0.36)", wallFace: "rgba(14,40,18,0.3)", wallTop: "rgba(30,60,26,0.22)",
      mote: "#a8f070", moteKind: "spore" },
    { id: "frost", name: "Frost-Bitten Glass", shadow: [10, 16, 26], mid: [58, 84, 112], hi: [190, 220, 240],
      crack: "#06101c", crackHi: "#e6f6ff", vein: "#7ad0ff", veinCore: "#e8fbff", feat: "#a8d4ee", featHi: "#f0fbff",
      atmo: "rgba(120,190,255,0.09)", vig: "rgba(2,6,14,0.34)", wallFace: "rgba(30,60,100,0.28)", wallTop: "rgba(120,180,220,0.16)",
      mote: "#dff4ff", moteKind: "snow" },
    { id: "blood", name: "Blood-Kiln Sanctum", shadow: [20, 6, 8], mid: [78, 26, 28], hi: [168, 84, 74],
      crack: "#0a0203", crackHi: "#7a2a2a", vein: "#ff2a3a", veinCore: "#ffb0a0", feat: "#3a0a0e", featHi: "#9a2a2e",
      atmo: "rgba(220,40,50,0.08)", vig: "rgba(12,2,4,0.36)", wallFace: "rgba(70,8,14,0.3)", wallTop: "rgba(90,14,18,0.2)",
      mote: "#ff4050", moteKind: "ember" }
  ];

  var stats = { groundBakes: 0, act4Bakes: 0, riftBakes: 0, wallBakes: 0, atmoBakes: 0, lastMs: 0, lastTheme: null, lastZone: null };
  var wallCache = new Map();
  var atmoCache = new Map();
  var moteSprite = new Map();

  function hash(i, j, s) { var n = Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul(s | 0, 144067); n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; }
  function lowFx() { try { return !!(root.ABZoneGfx && root.ABZoneGfx.lowDpr && root.ABZoneGfx.lowDpr()); } catch (_) { return false; } }
  function calm() {
    if (lowFx()) return true;
    var st = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.settings;
    if (st && (st.reducedMotion || st.particles === "low" || st.particles === "off")) return true;
    try { if (root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches) return true; } catch (_) {}
    return false;
  }

  function isAct4(d) { return !!(d && ACT4[d.id] && d.kind !== "rift"); }
  function isRift(d) { return !!(d && d.kind === "rift"); }

  // r344 (MASTER-LIST NEXT #9a): tier-band palettes from data/zonegfx.json riftTierPalettes. The 5 painted themes still rotate by
  // tier + floor; the band (last band whose from <= tier) repaints them with its own hue family. Data only; painted art unchanged.
  var BANDS = null, bandCache = {};
  try { fetch("data/zonegfx.json").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    var P = j && j.riftTierPalettes; BANDS = P && P.enabled !== false && P.bands && P.bands.length ? P.bands : null; bandCache = {};
    try { if (BANDS && root.ISO && root.ISO.gw && isRift(root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.world)) root.ISO.gw = null; } catch (_) {}
  }).catch(function () {}); } catch (_) {}
  function bandFor(tier) {
    if (!BANDS) return null;
    var pick = null; for (var i = 0; i < BANDS.length; i++) if (tier >= (+BANDS[i].from || 1)) pick = BANDS[i];
    return pick;
  }
  function riftThemeFor(d) {
    if (!isRift(d)) return null;
    var tier = +(d.riftTier) || 1, lvl = +(d.riftLevel) || 0;
    var idx = ((tier - 1 + lvl) % RIFT.length + RIFT.length) % RIFT.length;
    var base = RIFT[idx], band = bandFor(tier);
    var ov = band && band.themes && band.themes[base.id];
    if (!ov) return base;
    var key = band.id + "|" + base.id; if (bandCache[key]) return bandCache[key];
    var th = {}, k; for (k in base) th[k] = base[k]; for (k in ov) if (ov[k] != null) th[k] = ov[k];
    th.feature = base.feature || base.id;
    th.band = band.id; th.bandName = band.name || band.id;
    th.id = band.keepThemeId ? base.id : band.id + "_" + base.id;
    th.name = (band.name ? band.name + " · " : "") + base.name;
    bandCache[key] = th; return th;
  }
  function themeById(id) { for (var i = 0; i < RIFT.length; i++) if (RIFT[i].id === id) return RIFT[i]; return null; }

  // ---------- pixel helpers ----------
  function clamp8(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

  // Build a per-pixel "paintable" mask at canvas resolution from tile kinds (1 = floor-like, 2 = wall, 0 = skip)
  function tileMask(d, T) {
    var W = d.w, H = d.h, m = new Uint8Array(W * H), TL = d.tiles;
    for (var k = 0; k < W * H; k++) {
      var t = TL[k];
      m[k] = t === 1 ? 2 : (t === 0 || t === 6 || t === 5 || t === 2 || t === 3) ? 1 : 0;
    }
    return m;
  }

  function grainPass(x, d, T, strength, tone, mask, seed, wallStrength) {
    var cv = x.canvas, w = cv.width, h = cv.height;
    var img = x.getImageData(0, 0, w, h), p = img.data, W = d.w;
    for (var y = 0; y < h; y++) {
      var tj = (y / T) | 0, cy = y >> 1;
      for (var xx = 0; xx < w; xx++) {
        var ti = (xx / T) | 0, mk = mask[tj * W + ti];
        if (!mk) continue;
        var i = (y * w + xx) * 4;
        if (p[i + 3] < 8) continue;
        var n1 = hash(xx, y, seed) - 0.5, n2 = hash(xx >> 1, cy, seed + 7) - 0.5, n3 = hash(xx >> 2, y >> 2, seed + 13) - 0.5;
        var s = mk === 2 ? wallStrength : strength;
        var dl = (n1 * 0.55 + n2 * 0.3 + n3 * 0.15) * 2 * s;
        p[i] = clamp8(p[i] * tone[0] + dl);
        p[i + 1] = clamp8(p[i + 1] * tone[1] + dl * 0.96);
        p[i + 2] = clamp8(p[i + 2] * tone[2] + dl * 0.92);
      }
    }
    x.putImageData(img, 0, 0);
  }

  function recolorRift(x, d, T, th, mask, seed) {
    var cv = x.canvas, w = cv.width, h = cv.height;
    var img = x.getImageData(0, 0, w, h), p = img.data, W = d.w;
    var sh = th.shadow, md = th.mid, hi = th.hi;
    for (var y = 0; y < h; y++) {
      var tj = (y / T) | 0, cy = y >> 1;
      for (var xx = 0; xx < w; xx++) {
        var ti = (xx / T) | 0;
        if (!mask[tj * W + ti]) continue;
        var i = (y * w + xx) * 4;
        if (p[i + 3] < 8) continue;
        var r = p[i], g = p[i + 1], b = p[i + 2];
        var L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        // keep glowing seams: warm/bright pixels keep some of their own colour
        var warm = Math.max(0, (r - b) / 255);
        var t = Math.min(1, L * 1.25), c0, c1, u;
        if (t < 0.5) { u = t / 0.5; c0 = sh; c1 = md; } else { u = (t - 0.5) / 0.5; c0 = md; c1 = hi; }
        var nr = c0[0] + (c1[0] - c0[0]) * u, ng = c0[1] + (c1[1] - c0[1]) * u, nb = c0[2] + (c1[2] - c0[2]) * u;
        var keep = 0.18 + warm * 0.35; // retain painted detail / seam colour
        nr = nr * (1 - keep) + r * keep; ng = ng * (1 - keep) + g * keep; nb = nb * (1 - keep) + b * keep;
        var n1 = hash(xx, y, seed) - 0.5, n2 = hash(xx >> 1, cy, seed + 7) - 0.5, n3 = hash(xx >> 2, y >> 2, seed + 13) - 0.5;
        var dl = (n1 * 0.55 + n2 * 0.3 + n3 * 0.15) * 2 * 17;
        p[i] = clamp8(nr + dl); p[i + 1] = clamp8(ng + dl * 0.96); p[i + 2] = clamp8(nb + dl * 0.92);
      }
    }
    x.putImageData(img, 0, 0);
  }

  // ---------- painted features (drawn in ground-canvas pixel space, 1 tile = T px) ----------
  function crackLine(x, sx, sy, len, ang, col, hi, lw, seed) {
    var px = sx, py = sy, a = ang;
    x.lineCap = "round"; x.lineJoin = "round";
    var pts = [[px, py]];
    var segs = 3 + Math.floor(hash(seed, 1, 3) * 4);
    for (var s = 0; s < segs; s++) {
      a += (hash(seed, s, 5) - 0.5) * 1.1;
      var l = len / segs * (0.7 + hash(seed, s, 9) * 0.6);
      px += Math.cos(a) * l; py += Math.sin(a) * l; pts.push([px, py]);
      if (hash(seed, s, 11) > 0.72) { // branch
        var ba = a + (hash(seed, s, 12) > 0.5 ? 0.9 : -0.9);
        x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(ba) * l * 0.7, py + Math.sin(ba) * l * 0.7);
        x.strokeStyle = col; x.lineWidth = lw * 0.7; x.stroke();
      }
    }
    x.beginPath(); x.moveTo(pts[0][0], pts[0][1]); for (var k = 1; k < pts.length; k++) x.lineTo(pts[k][0], pts[k][1]);
    x.strokeStyle = col; x.lineWidth = lw; x.stroke();
    if (hi) { x.save(); x.translate(lw * 0.6, lw * 0.6); x.beginPath(); x.moveTo(pts[0][0], pts[0][1]); for (var q = 1; q < pts.length; q++) x.lineTo(pts[q][0], pts[q][1]); x.strokeStyle = hi; x.globalAlpha = 0.35; x.lineWidth = Math.max(0.6, lw * 0.45); x.stroke(); x.restore(); }
    return pts;
  }

  function blob(x, cx, cy, rx, ry, col, alpha, seed) {
    x.save(); x.globalAlpha = alpha; x.fillStyle = col; x.beginPath();
    var n = 9;
    for (var i = 0; i <= n; i++) {
      var a = i / n * Math.PI * 2, k = 0.75 + hash(seed, i % n, 21) * 0.45;
      var px = cx + Math.cos(a) * rx * k, py = cy + Math.sin(a) * ry * k;
      if (i === 0) x.moveTo(px, py); else x.lineTo(px, py);
    }
    x.closePath(); x.fill(); x.restore();
  }

  function shard(x, cx, cy, r, col, hi, ang) {
    x.save(); x.translate(cx, cy); x.rotate(ang);
    x.fillStyle = col; x.beginPath(); x.moveTo(-r, r * 0.4); x.lineTo(-r * 0.3, -r * 0.8); x.lineTo(r * 0.7, -r * 0.5); x.lineTo(r, r * 0.5); x.lineTo(0, r * 0.8); x.closePath(); x.fill();
    x.strokeStyle = hi; x.globalAlpha = 0.6; x.lineWidth = Math.max(0.6, r * 0.14); x.beginPath(); x.moveTo(-r * 0.3, -r * 0.8); x.lineTo(r * 0.7, -r * 0.5); x.stroke();
    x.restore();
  }

  function bone(x, cx, cy, len, col, ang) {
    x.save(); x.translate(cx, cy); x.rotate(ang); x.strokeStyle = col; x.fillStyle = col; x.lineWidth = Math.max(1, len * 0.16); x.lineCap = "round";
    x.beginPath(); x.moveTo(-len / 2, 0); x.lineTo(len / 2, 0); x.stroke();
    var rr = len * 0.14; [[-len / 2, -rr * 0.6], [-len / 2, rr * 0.6], [len / 2, -rr * 0.6], [len / 2, rr * 0.6]].forEach(function (q) { x.beginPath(); x.arc(q[0], q[1], rr, 0, Math.PI * 2); x.fill(); });
    x.restore();
  }

  function walkable(d, i, j) { if (i < 1 || j < 1 || i >= d.w - 1 || j >= d.h - 1) return false; var t = d.tiles[j * d.w + i]; return t === 0 || t === 6 || t === 5; }

  function paintFeatures(x, d, T, P, seed, riftTheme) {
    var W = d.w, H = d.h;
    x.save();
    for (var j = 1; j < H - 1; j++) for (var i = 1; i < W - 1; i++) {
      if (!walkable(d, i, j)) continue;
      var h0 = hash(i, j, seed), cx = (i + 0.5) * T, cy = (j + 0.5) * T;
      var ox = (hash(i, j, seed + 1) - 0.5) * T * 0.6, oy = (hash(i, j, seed + 2) - 0.5) * T * 0.6;
      var s = (i * 131 + j * 17 + seed) | 0;
      if (riftTheme) {
        var th = riftTheme;
        if (h0 < 0.30) crackLine(x, cx + ox - T * 0.3, cy + oy, T * (0.6 + hash(i, j, seed + 3) * 0.7), hash(i, j, seed + 4) * 6.28, th.crack, th.crackHi, Math.max(1, T * 0.035), s);
        if (th.vein && h0 > 0.86) { var vp = crackLine(x, cx + ox, cy + oy - T * 0.2, T * 0.9, hash(i, j, seed + 6) * 6.28, th.vein, null, Math.max(1.2, T * 0.05), s + 3); x.save(); x.globalAlpha = 0.8; crackLine(x, cx + ox, cy + oy - T * 0.2, T * 0.9, hash(i, j, seed + 6) * 6.28, th.veinCore, null, Math.max(0.6, T * 0.02), s + 3); x.restore(); }
        if ((th.feature || th.id) === "crypt") {
          if (h0 > 0.62 && h0 < 0.78) blob(x, cx + ox, cy + oy, T * 0.42, T * 0.24, th.feat, 0.28, s); // ash drifts
          if (h0 > 0.93) { bone(x, cx + ox, cy + oy, T * 0.36, th.featHi, hash(i, j, seed + 8) * 3.14); }
          if (h0 > 0.80 && h0 < 0.86) { // grave slab
            x.save(); x.translate(cx + ox, cy + oy); x.rotate((hash(i, j, seed + 9) - 0.5) * 0.4);
            x.fillStyle = "rgba(0,0,0,0.35)"; x.fillRect(-T * 0.2 + 2, -T * 0.3 + 2, T * 0.4, T * 0.6);
            x.fillStyle = "#6e6c68"; x.fillRect(-T * 0.2, -T * 0.3, T * 0.4, T * 0.6);
            x.fillStyle = "#8e8c86"; x.fillRect(-T * 0.2, -T * 0.3, T * 0.4, T * 0.08);
            x.strokeStyle = "#2a2a2c"; x.lineWidth = 1; x.strokeRect(-T * 0.2, -T * 0.3, T * 0.4, T * 0.6);
            x.restore();
          }
        } else if ((th.feature || th.id) === "mire") {
          if (h0 > 0.55 && h0 < 0.74) blob(x, cx + ox, cy + oy, T * 0.46, T * 0.3, th.feat, 0.5, s); // moss mats
          if (h0 > 0.74 && h0 < 0.80) { blob(x, cx + ox, cy + oy, T * 0.36, T * 0.2, "#06120a", 0.55, s); blob(x, cx + ox - T * 0.08, cy + oy - T * 0.04, T * 0.16, T * 0.08, "#3a6a30", 0.35, s + 1); } // stagnant pools
          if (h0 > 0.92) { for (var mI = 0; mI < 4; mI++) { x.fillStyle = mI % 2 ? th.veinCore : th.featHi; x.beginPath(); x.arc(cx + ox + (hash(s, mI, 31) - 0.5) * T * 0.5, cy + oy + (hash(s, mI, 32) - 0.5) * T * 0.4, T * 0.035, 0, 6.29); x.fill(); } }
        } else if ((th.feature || th.id) === "frost") {
          if (h0 > 0.58 && h0 < 0.74) { // ice shards
            for (var fI = 0; fI < 3; fI++) shard(x, cx + ox + (hash(s, fI, 41) - 0.5) * T * 0.5, cy + oy + (hash(s, fI, 42) - 0.5) * T * 0.4, T * (0.08 + hash(s, fI, 43) * 0.08), "rgba(150,205,235,0.55)", th.featHi, hash(s, fI, 44) * 6.28);
          }
          if (h0 > 0.80 && h0 < 0.88) blob(x, cx + ox, cy + oy, T * 0.44, T * 0.26, th.feat, 0.18, s); // frost patches
        } else if ((th.feature || th.id) === "blood") {
          if (h0 > 0.60 && h0 < 0.72) blob(x, cx + ox, cy + oy, T * 0.4, T * 0.22, "#4a060c", 0.45, s); // dried blood pools
          if (h0 > 0.90) { bone(x, cx + ox, cy + oy, T * 0.34, "#b8a090", hash(i, j, seed + 8) * 3.14); }
          if (h0 > 0.76 && h0 < 0.82) { // kiln-brick inlay strip
            x.save(); x.translate(cx + ox, cy + oy); x.rotate(hash(i, j, seed + 9) > 0.5 ? 0 : 1.5708);
            for (var bI = -1; bI <= 1; bI++) { x.fillStyle = bI === 0 ? "#5a1418" : "#441014"; x.fillRect(bI * T * 0.24 - T * 0.1, -T * 0.08, T * 0.2, T * 0.16); x.strokeStyle = "#1a0406"; x.lineWidth = 1; x.strokeRect(bI * T * 0.24 - T * 0.1, -T * 0.08, T * 0.2, T * 0.16); }
            x.restore();
          }
        } else { // basalt
          if (h0 > 0.62 && h0 < 0.76) shard(x, cx + ox, cy + oy, T * 0.14, th.feat, th.featHi, hash(i, j, seed + 9) * 6.28); // slag chunks
          if (h0 > 0.80 && h0 < 0.87) blob(x, cx + ox, cy + oy, T * 0.4, T * 0.26, "#050302", 0.4, s); // scorch
        }
        continue;
      }
      // Act 4 zones
      var f = P.feat;
      if (h0 < (f === "town" ? 0.16 : 0.26)) crackLine(x, cx + ox - T * 0.3, cy + oy, T * (0.5 + hash(i, j, seed + 3) * 0.7), hash(i, j, seed + 4) * 6.28, P.crack, P.crackHi, Math.max(1, T * 0.03), s);
      if (f === "limestone") {
        if (h0 > 0.64 && h0 < 0.76) blob(x, cx + ox, cy + oy, T * 0.46, T * 0.22, P.ash, 0.22, s); // wind-blown white ash
        if (h0 > 0.84 && h0 < 0.90) shard(x, cx + ox, cy + oy, T * 0.13, P.slag, P.slagHi, hash(i, j, seed + 9) * 6.28);
        if (h0 > 0.95) bone(x, cx + ox, cy + oy, T * 0.32, P.bone, hash(i, j, seed + 8) * 3.14);
      } else if (f === "ashfield") {
        if (h0 > 0.50 && h0 < 0.70) blob(x, cx + ox, cy + oy, T * 0.55, T * 0.2, P.ash, 0.2, s); // ash ripples
        if (h0 > 0.70 && h0 < 0.78) { // cracked white-ash plate
          x.save(); x.globalAlpha = 0.5; x.fillStyle = P.ashDark; x.beginPath();
          for (var pI = 0; pI < 6; pI++) { var pa = pI / 6 * 6.283, pk = 0.25 + hash(s, pI, 51) * 0.18; var qx = cx + ox + Math.cos(pa) * T * pk * 1.3, qy = cy + oy + Math.sin(pa) * T * pk; if (pI === 0) x.moveTo(qx, qy); else x.lineTo(qx, qy); }
          x.closePath(); x.fill(); x.strokeStyle = P.crack; x.lineWidth = 1; x.stroke(); x.restore();
        }
        if (h0 > 0.88 && h0 < 0.93) blob(x, cx + ox, cy + oy, T * 0.34, T * 0.22, P.scar, 0.35, s);
        if (h0 > 0.96) bone(x, cx + ox, cy + oy, T * 0.34, P.bone, hash(i, j, seed + 8) * 3.14);
      } else if (f === "town") {
        if (h0 > 0.70 && h0 < 0.80) blob(x, cx + ox, cy + oy, T * 0.42, T * 0.24, P.ash, 0.2, s);
        if (h0 > 0.88 && h0 < 0.93) shard(x, cx + ox, cy + oy, T * 0.1, P.slag, P.slagHi, hash(i, j, seed + 9) * 6.28);
        if (h0 > 0.95) blob(x, cx + ox, cy + oy, T * 0.3, T * 0.2, P.scar, 0.22, s); // soot
      } else if (f === "basalt" || f === "molten") {
        if (h0 > 0.60 && h0 < 0.72) shard(x, cx + ox, cy + oy, T * 0.13, P.slag, P.slagHi, hash(i, j, seed + 9) * 6.28); // obsidian slag
        if (h0 > 0.76 && h0 < 0.84) blob(x, cx + ox, cy + oy, T * 0.42, T * 0.26, P.ash, 0.18, s); // ash heaps
        if (h0 > 0.90 && P.ember) { // ember glow in a crack
          var g0 = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, T * 0.28);
          g0.addColorStop(0, f === "molten" ? "rgba(255,220,150,0.55)" : "rgba(255,130,50,0.45)"); g0.addColorStop(1, "rgba(255,90,20,0)");
          x.fillStyle = g0; x.beginPath(); x.arc(cx + ox, cy + oy, T * 0.28, 0, 6.29); x.fill();
        }
        if (h0 > 0.96) bone(x, cx + ox, cy + oy, T * 0.3, P.bone, hash(i, j, seed + 8) * 3.14);
      } else if (f === "stair") {
        if (h0 > 0.62 && h0 < 0.74) blob(x, cx + ox, cy + oy, T * 0.44, T * 0.22, P.ash, 0.16, s); // pale dust
        if (h0 > 0.84 && h0 < 0.9) { // worn carved tally marks
          x.save(); x.strokeStyle = P.crack; x.globalAlpha = 0.55; x.lineWidth = Math.max(1, T * 0.025);
          for (var tI = 0; tI < 4; tI++) { x.beginPath(); x.moveTo(cx + ox + tI * T * 0.07, cy + oy - T * 0.1); x.lineTo(cx + ox + tI * T * 0.07 + T * 0.02, cy + oy + T * 0.1); x.stroke(); }
          x.restore();
        }
        if (h0 > 0.95) shard(x, cx + ox, cy + oy, T * 0.1, P.slag, P.slagHi, hash(i, j, seed + 9) * 6.28);
      }
    }
    x.restore();
  }

  // ---------- ground bake hook (called from isoBuild after ABZoneGfx.bake / ABWalls.bake) ----------
  function bakeGround(x, d, T) {
    if (!x || !d || !d.tiles || !T) return;
    var a4 = isAct4(d), rf = isRift(d);
    if (!a4 && !rf) return;
    var t0 = performance.now();
    try {
      x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over";
      var mask = tileMask(d, T);
      var seed = ((d.seed || 1) * 7 + (d.riftTier || 0) * 31 + (d.riftLevel || 0) * 101) | 0;
      if (rf) {
        var th = riftThemeFor(d);
        recolorRift(x, d, T, th, mask, seed);
        paintFeatures(x, d, T, null, seed, th);
        d._a4Theme = th.id;
        stats.riftBakes++; stats.lastTheme = th.id;
      } else {
        var P = A4[d.id];
        grainPass(x, d, T, P.grit, P.tone, mask, seed, P.grit * 0.8);
        paintFeatures(x, d, T, P, seed, null);
        d._a4Painted = true;
        stats.act4Bakes++;
      }
      x.restore();
      stats.groundBakes++; stats.lastZone = d.id; stats.lastMs = +(performance.now() - t0).toFixed(2);
    } catch (e) { try { x.restore(); } catch (_) {} if (root.console) console.warn("ABAct4Art bake", e); }
  }

  // ---------- rift wall tint (wraps ABWalls.draw; each cached per-tile wall picture gets one tinted copy per theme) ----------
  var picTint = new WeakMap();
  function tintSrc(src, th) {
    if (!src) return src;
    var m = picTint.get(src); if (!m) { m = {}; picTint.set(src, m); }
    if (m[th.id]) return m[th.id];
    var c = document.createElement("canvas"); c.width = src.width; c.height = src.height;
    var g = c.getContext("2d"); g.drawImage(src, 0, 0);
    g.globalCompositeOperation = "source-atop"; g.fillStyle = th.wallFace; g.fillRect(0, 0, c.width, c.height);
    m[th.id] = c; stats.wallBakes++;
    return c;
  }
  function curRiftTheme() {
    var d = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.world;
    return isRift(d) ? riftThemeFor(d) : null;
  }
  function hookWalls() {
    var Wl = root.ABWalls; if (!Wl || Wl.__a4 || typeof Wl.draw !== "function" || typeof Wl._cache !== "function") return;
    Wl.__a4 = true;
    var od = Wl.draw;
    Wl.draw = function (e, d, i, j) {
      var th = curRiftTheme();
      if (!th) return od.apply(this, arguments);
      var cache = Wl._cache(), k = j * d.w + i, C = cache.get(k), c0 = C && C.c, swapped = false;
      if (C && c0) { C.c = tintSrc(c0, th); swapped = true; }
      try {
        var r = od.apply(this, arguments);
        if (!swapped) {
          C = cache.get(k);
          if (C && C.c) e.drawImage(tintSrc(C.c, th), arguments[4].x + C.ox, arguments[4].y + C.oy, C.w, C.h);
        }
        return r;
      } finally { if (swapped) C.c = c0; }
    };
  }

  // ---------- atmosphere + motes (drawn from ABZoneGfx.post hook point) ----------
  function atmo(w, h, th) {
    var k = th.id + "|" + w + "x" + h, c = atmoCache.get(k); if (c) return c;
    c = document.createElement("canvas"); c.width = w; c.height = h;
    var g = c.getContext("2d");
    g.fillStyle = th.atmo; g.fillRect(0, 0, w, h);
    var vg = g.createRadialGradient(w / 2, h * 0.48, Math.min(w, h) * 0.35, w / 2, h * 0.5, Math.max(w, h) * 0.72);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, th.vig);
    g.fillStyle = vg; g.fillRect(0, 0, w, h);
    atmoCache.set(k, c); stats.atmoBakes++;
    return c;
  }
  function mote(th) {
    var c = moteSprite.get(th.id); if (c) return c;
    c = document.createElement("canvas"); c.width = c.height = 16;
    var g = c.getContext("2d"), rg = g.createRadialGradient(8, 8, 0, 8, 8, 8);
    rg.addColorStop(0, th.mote); rg.addColorStop(0.35, th.mote); rg.addColorStop(1, "rgba(0,0,0,0)");
    g.globalAlpha = 0.9; g.fillStyle = rg; g.fillRect(0, 0, 16, 16);
    moteSprite.set(th.id, c); return c;
  }
  function post(e, d, n) {
    if (!isRift(d)) return;
    var th = riftThemeFor(d); if (!th) return;
    var cv = e.canvas, w = cv.width, h = cv.height;
    e.save(); e.setTransform(1, 0, 0, 1, 0, 0);
    if (!lowFx()) e.drawImage(atmo(w, h, th), 0, 0);
    var still = calm();
    var t = still ? 0 : ((root.ASHBOUND.state || {}).time || 0);
    var N = lowFx() ? 10 : 26, sp = mote(th), sc = (n || 1);
    var kind = th.moteKind;
    e.globalCompositeOperation = kind === "ash" || kind === "snow" ? "source-over" : "lighter";
    for (var i = 0; i < N; i++) {
      var hx = hash(i, 3, 77), hy = hash(i, 5, 91), hs = 0.5 + hash(i, 7, 13);
      var x, y;
      if (kind === "ember") { y = ((hy - t * 0.035 * hs) % 1 + 1) % 1; x = hx + Math.sin(t * 0.7 + i) * 0.015; }
      else if (kind === "spore") { y = ((hy - t * 0.012 * hs) % 1 + 1) % 1; x = hx + Math.sin(t * 0.4 + i * 1.7) * 0.03; }
      else { y = ((hy + t * (kind === "snow" ? 0.03 : 0.018) * hs) % 1 + 1) % 1; x = hx + Math.sin(t * 0.5 + i) * 0.025 + t * 0.006; }
      var sz = (kind === "spore" ? 5 : 4) * hs * sc * (kind === "snow" ? 1.2 : 1);
      e.globalAlpha = 0.35 + 0.45 * hs;
      e.drawImage(sp, ((x % 1 + 1) % 1) * w - sz / 2, y * h - sz / 2, sz, sz);
    }
    e.restore();
  }

  function groundHash(d) {
    // small fingerprint of the cached ground picture (tests)
    try {
      var ISO = null, cv = null;
      var gcs = document.querySelectorAll("canvas");
      return null;
    } catch (_) { return null; }
  }

  hookWalls();
  root.ABAct4Art = {
    bakeGround: bakeGround, post: post, riftTheme: riftThemeFor, isAct4: isAct4,
    themes: function () { return RIFT.map(function (t) { return { id: t.id, name: t.name }; }); },
    tierBands: function () { return BANDS ? JSON.parse(JSON.stringify(BANDS)) : null; }, band: function (d) { var b = bandFor(+(d && d.riftTier) || 1); return b ? { id: b.id, name: b.name, from: b.from } : null; },
    stats: function () { return Object.assign({}, stats, { wallCache: wallCache.size, atmoCache: atmoCache.size, low: lowFx(), calm: calm() }); },
    hookWalls: hookWalls
  };
})(window);
