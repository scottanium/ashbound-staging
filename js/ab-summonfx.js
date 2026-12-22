// v94b N-SummonReskin: Painterly dark-fantasy summon renderer & summon FX
// Uses cached offscreen painted sprites (with organic silhouettes, layered shading, rim-lighting,
// and pixel-level painted surface grain) + live animated frost runes, glowing cores, and orbiting motes.
(function (root) {
  "use strict";

  var decals = []; // { type, x, y, r, t, max, color, seed }
  var spriteCache = new Map();

  function hashS(a, b) { var h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

  function applyGrain(cv, strength) {
    try {
      var w = cv.width, h = cv.height, ctx = cv.getContext("2d");
      var img = ctx.getImageData(0, 0, w, h), d = img.data;
      for (var y = 0; y < h; y++) {
        var cy = y >> 1;
        for (var x = 0; x < w; x++) {
          var i = (y * w + x) * 4;
          if (d[i + 3] < 20) continue;
          var n = ((hashS(x, y) - 0.5) * 1.15 + (hashS(x >> 1, cy) - 0.5) * 0.85) * strength;
          var r = d[i] + n, g = d[i + 1] + n * 0.96, b = d[i + 2] + n * 0.92;
          d[i] = r < 0 ? 0 : r > 255 ? 255 : r;
          d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
          d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
        }
      }
      ctx.putImageData(img, 0, 0);
    } catch (_) {}
  }

  function addDecal(type, x, y, r, dur, color) {
    decals.push({ type: type, x: x, y: y, r: r || 1.2, t: dur || 0.7, max: dur || 0.7, color: color || "#9fe8ff", seed: (x * 13.7 + y * 7.3) % 6.28 });
    if (decals.length > 48) decals.shift();
  }

  function scaleFor(u) {
    if (!u || !u.friendly || u.hireling) return 1;
    if (u._abColossus) return 2.15;
    if (u._abAmalgam || u.minionId === "glass_amalgam") return 1.38;
    if (u._abShard || u.minionId === "glass_shard") return 0.78;
    if (u._abChime || u.minionId === "resonance_chime") return 1.12;
    if (u.minionId === "salt_wisp") return 1.04;
    if (u.minionId === "glassling") return 1.02;
    return 1;
  }

  function isSummon(u) {
    return !!(u && u.friendly && !u.hireling && (u._abColossus || u.minionId || u.summon));
  }

  function drawContactShadow(e, rx, ry, alpha) {
    e.save();
    var g1 = e.createRadialGradient(0, 2, 0, 0, 2, rx * 1.42);
    g1.addColorStop(0, "rgba(3,6,10," + (alpha * 0.58).toFixed(2) + ")");
    g1.addColorStop(0.58, "rgba(3,6,10," + (alpha * 0.26).toFixed(2) + ")");
    g1.addColorStop(1, "rgba(3,6,10,0)");
    e.fillStyle = g1;
    e.beginPath(); e.ellipse(0, 2, rx * 1.42, ry * 1.38, 0, 0, Math.PI * 2); e.fill();
    e.fillStyle = "rgba(2,5,8," + (alpha * 0.74).toFixed(2) + ")";
    e.beginPath(); e.ellipse(0, 1.5, rx * 0.84, ry * 0.8, 0, 0, Math.PI * 2); e.fill();
    e.restore();
  }

  function poly(e, pts, fill, stroke, lw) {
    e.beginPath();
    e.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) e.lineTo(pts[i][0], pts[i][1]);
    e.closePath();
    if (fill) { e.fillStyle = fill; e.fill(); }
    if (stroke) { e.strokeStyle = stroke; e.lineWidth = lw || 1.0; e.stroke(); }
  }

  // Cached painterly offscreen sprites (baked once per tile-scale bucket)
  function bakeGiantSprite(sc) {
    var k = "giant:" + Math.round(sc);
    var hit = spriteCache.get(k);
    if (hit) return hit;
    var W = Math.ceil(sc * 1.55), H = Math.ceil(sc * 1.75);
    var ox = W * 0.5, oy = H * 0.90;
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var e = cv.getContext("2d"); e.lineJoin = "round"; e.lineCap = "round";
    e.save(); e.translate(ox, oy);

    // 1) Heavy sculpted obsidian & basalt legs with dark-iron greaves
    var legL = e.createLinearGradient(-sc * 0.28, -sc * 0.36, -sc * 0.06, 0);
    legL.addColorStop(0, "#2f3b44"); legL.addColorStop(0.6, "#1b2329"); legL.addColorStop(1, "#0d1216");
    poly(e, [[-sc * 0.24, -sc * 0.38], [-sc * 0.07, -sc * 0.36], [-sc * 0.09, -sc * 0.16], [-sc * 0.12, -sc * 0.01], [-sc * 0.27, -sc * 0.02], [-sc * 0.29, -sc * 0.18]], legL, "rgba(6,10,14,0.8)", 1.3);
    var legR = e.createLinearGradient(sc * 0.06, -sc * 0.36, sc * 0.30, 0);
    legR.addColorStop(0, "#3b4a54"); legR.addColorStop(0.6, "#222c34"); legR.addColorStop(1, "#0e1419");
    poly(e, [[sc * 0.07, -sc * 0.36], [sc * 0.25, -sc * 0.38], [sc * 0.31, -sc * 0.18], [sc * 0.28, -sc * 0.01], [sc * 0.12, -sc * 0.01], [sc * 0.09, -sc * 0.17]], legR, "rgba(6,10,14,0.8)", 1.3);
    // Frosted basalt knee guards
    poly(e, [[-sc * 0.26, -sc * 0.24], [-sc * 0.11, -sc * 0.26], [-sc * 0.10, -sc * 0.15], [-sc * 0.25, -sc * 0.14]], "#435662", "rgba(148,224,244,0.38)", 0.9);
    poly(e, [[sc * 0.10, -sc * 0.26], [sc * 0.26, -sc * 0.24], [sc * 0.27, -sc * 0.14], [sc * 0.11, -sc * 0.15]], "#4e6472", "rgba(148,224,244,0.42)", 0.9);

    // Tattered dark-marsh loin drape & braided roots between legs
    poly(e, [[-sc * 0.14, -sc * 0.36], [sc * 0.14, -sc * 0.36], [sc * 0.11, -sc * 0.14], [sc * 0.02, -sc * 0.08], [-sc * 0.09, -sc * 0.16]], "#1b2824", "rgba(10,16,14,0.7)", 1.0);
    poly(e, [[-sc * 0.09, -sc * 0.34], [sc * 0.06, -sc * 0.34], [sc * 0.03, -sc * 0.16], [-sc * 0.05, -sc * 0.18]], "rgba(56,90,68,0.42)");

    // 2) Back massive rocky arm
    var armB = e.createLinearGradient(-sc * 0.48, -sc * 0.74, -sc * 0.22, -sc * 0.22);
    armB.addColorStop(0, "#2f3c46"); armB.addColorStop(0.55, "#1c242c"); armB.addColorStop(1, "#0e1318");
    poly(e, [
      [-sc * 0.28, -sc * 0.74], [-sc * 0.44, -sc * 0.62], [-sc * 0.49, -sc * 0.38],
      [-sc * 0.42, -sc * 0.20], [-sc * 0.27, -sc * 0.23], [-sc * 0.25, -sc * 0.46]
    ], armB, "rgba(6,10,14,0.75)", 1.3);
    // Frosted stone knuckle ridges on back fist
    poly(e, [[-sc * 0.45, -sc * 0.28], [-sc * 0.30, -sc * 0.27], [-sc * 0.28, -sc * 0.18], [-sc * 0.41, -sc * 0.17]], "#5b8fa0", "rgba(180,240,255,0.45)", 0.9);

    // 3) Massive hunched obsidian & marsh-stone torso (organic broad chest tapering to armored waist)
    var bodyG = e.createRadialGradient(-sc * 0.06, -sc * 0.74, sc * 0.06, 0, -sc * 0.60, sc * 0.48);
    bodyG.addColorStop(0, "#4a5c68");
    bodyG.addColorStop(0.45, "#28343e");
    bodyG.addColorStop(0.85, "#151c23");
    bodyG.addColorStop(1, "#0b1014");
    poly(e, [
      [-sc * 0.34, -sc * 0.68], [-sc * 0.28, -sc * 0.90], [-sc * 0.10, -sc * 0.95],
      [sc * 0.12, -sc * 0.95], [sc * 0.30, -sc * 0.89], [sc * 0.36, -sc * 0.64],
      [sc * 0.26, -sc * 0.44], [sc * 0.18, -sc * 0.34], [-sc * 0.18, -sc * 0.34], [-sc * 0.26, -sc * 0.46]
    ], bodyG, "rgba(6,9,13,0.85)", 1.5);

    // Sculpted obsidian rib & chest armor slabs with subtle beveled highlights
    poly(e, [[-sc * 0.26, -sc * 0.82], [-sc * 0.05, -sc * 0.84], [-sc * 0.06, -sc * 0.56], [-sc * 0.23, -sc * 0.60]], "rgba(74,94,108,0.42)", "rgba(10,14,18,0.55)", 0.9);
    poly(e, [[sc * 0.05, -sc * 0.84], [sc * 0.27, -sc * 0.81], [sc * 0.24, -sc * 0.59], [sc * 0.06, -sc * 0.56]], "rgba(58,76,88,0.38)", "rgba(10,14,18,0.55)", 0.9);
    // Waist belt of forged iron & frost runes
    poly(e, [[-sc * 0.21, -sc * 0.40], [sc * 0.21, -sc * 0.40], [sc * 0.19, -sc * 0.33], [-sc * 0.19, -sc * 0.33]], "#1d242a", "rgba(140,210,235,0.28)", 0.9);

    // 4) Massive hunched mossy basalt shoulder pauldrons with jagged rock silhouettes & draped marsh moss
    var pL = e.createLinearGradient(-sc * 0.46, -sc * 0.98, -sc * 0.14, -sc * 0.68);
    pL.addColorStop(0, "#4e616b"); pL.addColorStop(0.55, "#2a363f"); pL.addColorStop(1, "#131a20");
    poly(e, [[-sc * 0.45, -sc * 0.72], [-sc * 0.42, -sc * 0.90], [-sc * 0.30, -sc * 0.99], [-sc * 0.14, -sc * 0.92], [-sc * 0.17, -sc * 0.72], [-sc * 0.32, -sc * 0.66]], pL, "rgba(7,10,14,0.8)", 1.3);
    var pR = e.createLinearGradient(sc * 0.14, -sc * 0.98, sc * 0.48, -sc * 0.68);
    pR.addColorStop(0, "#556a75"); pR.addColorStop(0.55, "#2e3b45"); pR.addColorStop(1, "#141c22");
    poly(e, [[sc * 0.14, -sc * 0.92], [sc * 0.31, -sc * 1.00], [sc * 0.44, -sc * 0.89], [sc * 0.47, -sc * 0.70], [sc * 0.33, -sc * 0.65], [sc * 0.17, -sc * 0.72]], pR, "rgba(7,10,14,0.8)", 1.3);

    // Layered dark-emerald marsh moss & hanging lichen draped organically over both shoulders
    poly(e, [[-sc * 0.42, -sc * 0.83], [-sc * 0.36, -sc * 0.95], [-sc * 0.25, -sc * 0.97], [-sc * 0.18, -sc * 0.88], [-sc * 0.26, -sc * 0.78], [-sc * 0.34, -sc * 0.72], [-sc * 0.39, -sc * 0.78]], "#2d4e3b", "rgba(116,178,136,0.32)", 0.8);
    poly(e, [[sc * 0.18, -sc * 0.89], [sc * 0.29, -sc * 0.98], [sc * 0.41, -sc * 0.91], [sc * 0.44, -sc * 0.77], [sc * 0.35, -sc * 0.73], [sc * 0.27, -sc * 0.79]], "#335843", "rgba(128,194,148,0.34)", 0.8);
    // Hanging moss tendrils
    e.strokeStyle = "#3c684e"; e.lineWidth = Math.max(1.2, sc * 0.018);
    e.beginPath();
    e.moveTo(-sc * 0.37, -sc * 0.76); e.lineTo(-sc * 0.39, -sc * 0.63);
    e.moveTo(-sc * 0.29, -sc * 0.75); e.lineTo(-sc * 0.28, -sc * 0.64);
    e.moveTo(sc * 0.38, -sc * 0.75); e.lineTo(sc * 0.40, -sc * 0.62);
    e.moveTo(sc * 0.30, -sc * 0.76); e.lineTo(sc * 0.29, -sc * 0.65);
    e.stroke();

    // 5) Ancient hunched stag-skulled / horned obsidian helm tucked into shoulders (organic, menacing, NOT a box!)
    var hdG = e.createLinearGradient(-sc * 0.12, -sc * 1.08, sc * 0.12, -sc * 0.82);
    hdG.addColorStop(0, "#3b4c57"); hdG.addColorStop(0.55, "#1d2730"); hdG.addColorStop(1, "#0d1218");
    poly(e, [
      [-sc * 0.13, -sc * 0.92], [-sc * 0.11, -sc * 1.05], [-sc * 0.04, -sc * 1.11],
      [sc * 0.04, -sc * 1.11], [sc * 0.11, -sc * 1.05], [sc * 0.13, -sc * 0.92],
      [sc * 0.07, -sc * 0.82], [0, -sc * 0.79], [-sc * 0.07, -sc * 0.82]
    ], hdG, "rgba(6,9,13,0.85)", 1.3);
    // Brow ridge & pale frost-bone face mask
    poly(e, [[-sc * 0.09, -sc * 0.97], [0, -sc * 1.02], [sc * 0.09, -sc * 0.97], [sc * 0.06, -sc * 0.86], [0, -sc * 0.83], [-sc * 0.06, -sc * 0.86]], "rgba(116,150,168,0.28)");

    // 6) Sweeping gnarled frost-veined colossus stag antlers (curved, organic, multi-tined)
    function drawAntler(sign) {
      e.strokeStyle = "#1b2b34"; e.lineWidth = Math.max(3.6, sc * 0.048);
      e.beginPath();
      e.moveTo(sign * sc * 0.08, -sc * 1.04);
      e.quadraticCurveTo(sign * sc * 0.24, -sc * 1.12, sign * sc * 0.36, -sc * 1.30);
      e.moveTo(sign * sc * 0.20, -sc * 1.13);
      e.quadraticCurveTo(sign * sc * 0.20, -sc * 1.24, sign * sc * 0.16, -sc * 1.32);
      e.moveTo(sign * sc * 0.29, -sc * 1.21);
      e.quadraticCurveTo(sign * sc * 0.38, -sc * 1.20, sign * sc * 0.44, -sc * 1.26);
      e.stroke();
      // Frost-cyan rim highlight along upper antler curve
      e.strokeStyle = "#9ae4f6"; e.lineWidth = Math.max(1.5, sc * 0.02);
      e.beginPath();
      e.moveTo(sign * sc * 0.09, -sc * 1.05);
      e.quadraticCurveTo(sign * sc * 0.24, -sc * 1.13, sign * sc * 0.36, -sc * 1.31);
      e.moveTo(sign * sc * 0.20, -sc * 1.14);
      e.quadraticCurveTo(sign * sc * 0.20, -sc * 1.25, sign * sc * 0.16, -sc * 1.32);
      e.stroke();
    }
    drawAntler(-1);
    drawAntler(1);

    // 7) Enormous front obsidian-and-ice slam arm & jagged stone gauntlet
    var armF = e.createLinearGradient(sc * 0.22, -sc * 0.74, sc * 0.50, -sc * 0.18);
    armF.addColorStop(0, "#41535f"); armF.addColorStop(0.55, "#232f38"); armF.addColorStop(1, "#10161c");
    poly(e, [
      [sc * 0.26, -sc * 0.74], [sc * 0.43, -sc * 0.62], [sc * 0.50, -sc * 0.38],
      [sc * 0.46, -sc * 0.18], [sc * 0.28, -sc * 0.17], [sc * 0.24, -sc * 0.46]
    ], armF, "rgba(6,10,14,0.8)", 1.4);
    // Jagged ice-crystal spikes fused into front gauntlet
    poly(e, [[sc * 0.30, -sc * 0.28], [sc * 0.48, -sc * 0.31], [sc * 0.53, -sc * 0.20], [sc * 0.43, -sc * 0.13], [sc * 0.29, -sc * 0.16]], "#7cd6ec", "rgba(216,250,255,0.55)", 1.0);
    poly(e, [[sc * 0.35, -sc * 0.26], [sc * 0.47, -sc * 0.28], [sc * 0.43, -sc * 0.18]], "rgba(220,252,255,0.5)");

    // Top-left dark-fantasy rim-light contour along shoulders & crown
    e.strokeStyle = "rgba(184,238,255,0.44)"; e.lineWidth = Math.max(1.2, sc * 0.016);
    e.beginPath();
    e.moveTo(-sc * 0.42, -sc * 0.89); e.lineTo(-sc * 0.30, -sc * 0.99); e.lineTo(-sc * 0.14, -sc * 0.92);
    e.moveTo(sc * 0.14, -sc * 0.92); e.lineTo(sc * 0.31, -sc * 1.00); e.lineTo(sc * 0.43, -sc * 0.89);
    e.stroke();

    e.restore();
    applyGrain(cv, 13);
    var res = { c: cv, ox: ox, oy: oy };
    if (spriteCache.size > 40) spriteCache.clear();
    spriteCache.set(k, res);
    return res;
  }

  function bakeGlasslingSprite(sc) {
    var k = "gl:" + Math.round(sc);
    var hit = spriteCache.get(k);
    if (hit) return hit;
    var W = Math.ceil(sc * 1.1), H = Math.ceil(sc * 1.35);
    var ox = W * 0.5, oy = H * 0.88;
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var e = cv.getContext("2d"); e.lineJoin = "round"; e.lineCap = "round";
    e.save(); e.translate(ox, oy);

    // Tapered dark-slate & frosted sea-glass legs
    poly(e, [[-sc * 0.13, -sc * 0.28], [-sc * 0.05, -sc * 0.27], [-sc * 0.09, -sc * 0.02], [-sc * 0.18, -sc * 0.04]], "#233c48", "rgba(8,16,22,0.8)", 1.0);
    poly(e, [[sc * 0.05, -sc * 0.27], [sc * 0.14, -sc * 0.28], [sc * 0.18, -sc * 0.03], [sc * 0.09, -sc * 0.01]], "#2f5262", "rgba(8,16,22,0.8)", 1.0);

    // Back asymmetrical crystalline shoulder spire
    poly(e, [[-sc * 0.18, -sc * 0.56], [-sc * 0.36, -sc * 0.84], [-sc * 0.14, -sc * 0.76], [-sc * 0.06, -sc * 0.52]], "#325b6b", "rgba(164,238,252,0.55)", 0.9);

    // Hunched organic multi-faceted sea-glass torso
    var tG = e.createLinearGradient(-sc * 0.22, -sc * 0.76, sc * 0.24, -sc * 0.24);
    tG.addColorStop(0, "#75cde0"); tG.addColorStop(0.42, "#3a697b"); tG.addColorStop(1, "#182d38");
    poly(e, [
      [-sc * 0.22, -sc * 0.52], [-sc * 0.17, -sc * 0.72], [sc * 0.02, -sc * 0.78],
      [sc * 0.18, -sc * 0.68], [sc * 0.23, -sc * 0.46], [sc * 0.11, -sc * 0.25], [-sc * 0.11, -sc * 0.25]
    ], tG, "rgba(8,18,24,0.82)", 1.1);
    // Internal crystal refraction facets
    poly(e, [[-sc * 0.20, -sc * 0.53], [-sc * 0.15, -sc * 0.71], [0, -sc * 0.58], [-sc * 0.07, -sc * 0.36]], "rgba(186,244,255,0.36)");
    poly(e, [[0, -sc * 0.58], [sc * 0.16, -sc * 0.66], [sc * 0.20, -sc * 0.47], [sc * 0.05, -sc * 0.40]], "rgba(82,158,182,0.28)");

    // Front jagged crystal shoulder spire & razor sea-glass claw arm
    poly(e, [[sc * 0.10, -sc * 0.62], [sc * 0.33, -sc * 0.85], [sc * 0.26, -sc * 0.54], [sc * 0.11, -sc * 0.48]], "#4d8ca0", "rgba(186,244,255,0.6)", 0.9);
    poly(e, [[sc * 0.14, -sc * 0.50], [sc * 0.29, -sc * 0.40], [sc * 0.40, -sc * 0.24], [sc * 0.23, -sc * 0.29]], "#7ad2e6", "rgba(12,26,34,0.8)", 1.0);

    // Angular faceted crystalline crown head
    poly(e, [[-sc * 0.10, -sc * 0.73], [-sc * 0.06, -sc * 0.94], [sc * 0.04, -sc * 0.99], [sc * 0.13, -sc * 0.88], [sc * 0.13, -sc * 0.72], [0, -sc * 0.65]], "#4a899e", "rgba(8,18,24,0.82)", 1.1);
    poly(e, [[-sc * 0.09, -sc * 0.74], [-sc * 0.05, -sc * 0.92], [sc * 0.03, -sc * 0.97], [sc * 0.02, -sc * 0.76]], "rgba(210,248,255,0.44)");

    e.restore();
    applyGrain(cv, 10);
    var res = { c: cv, ox: ox, oy: oy };
    spriteCache.set(k, res);
    return res;
  }

  // 1) GLASSLING
  function drawGlassling(e, u, s, anim, time) {
    var flip = Math.cos(u.facing || 0) < 0 ? -1 : 1;
    var walk = anim === 1 ? Math.sin(time * 10 + (u.x || 0) * 3) : 0;
    var bob = anim === 1 ? Math.abs(walk) * s * 0.045 : Math.sin(time * 3.1 + (u.x || 0) * 2) * s * 0.022;
    var atk = anim === 2 ? Math.min(1, (u.swing || 0.15) * 5) : 0;

    drawContactShadow(e, s * 0.34, s * 0.14, 0.85);
    e.save();
    e.strokeStyle = "rgba(130,224,242,0.34)";
    e.lineWidth = Math.max(1.0, s * 0.02);
    e.beginPath(); e.ellipse(0, 1.5, s * 0.32, s * 0.125, 0, 0, Math.PI * 2); e.stroke();
    e.restore();

    var sc = s * 0.95;
    var sp = bakeGlasslingSprite(sc);

    e.save();
    e.scale(flip, 1);
    e.translate(atk * sc * 0.08, -bob);
    if (anim === 1) e.rotate(walk * 0.06);
    e.drawImage(sp.c, -sp.ox, -sp.oy);

    // Live glowing crystalline core & eyes
    var pulse = 0.72 + 0.28 * Math.sin(time * 5.2 + (u.x || 0));
    var cg = e.createRadialGradient(sc * 0.02, -sc * 0.49, 0, sc * 0.02, -sc * 0.49, sc * 0.18);
    cg.addColorStop(0, "rgba(225,253,255," + pulse.toFixed(2) + ")");
    cg.addColorStop(0.5, "rgba(104,226,248," + (pulse * 0.5).toFixed(2) + ")");
    cg.addColorStop(1, "rgba(104,226,248,0)");
    e.fillStyle = cg;
    e.beginPath(); e.arc(sc * 0.02, -sc * 0.49, sc * 0.18, 0, Math.PI * 2); e.fill();
    poly(e, [[sc * 0.02, -sc * 0.56], [sc * 0.08, -sc * 0.49], [sc * 0.02, -sc * 0.41], [-sc * 0.04, -sc * 0.49]], "#e8ffff");

    e.fillStyle = "#e8ffff";
    e.fillRect(sc * 0.01, -sc * 0.82, sc * 0.042, sc * 0.032);
    e.fillRect(sc * 0.072, -sc * 0.81, sc * 0.038, sc * 0.030);

    if (atk > 0.15) {
      e.strokeStyle = "rgba(196,248,255," + (atk * 0.8).toFixed(2) + ")";
      e.lineWidth = Math.max(1.6, sc * 0.04);
      e.beginPath(); e.arc(sc * 0.22, -sc * 0.42, sc * 0.28, -0.9, 0.7); e.stroke();
    }

    var gx = Math.cos(time * 2.8 + (u.y || 0)) * sc * 0.28;
    var gy = -sc * 0.66 + Math.sin(time * 3.5 + (u.x || 0)) * sc * 0.08;
    e.fillStyle = "rgba(215,250,255,0.75)";
    e.beginPath(); e.arc(gx, gy, Math.max(1.2, sc * 0.024), 0, Math.PI * 2); e.fill();
    e.restore();
  }

  // 2) SALT WISP — Hovering haunted spectral lantern / salt-crystal spirit
  function drawSaltWisp(e, u, s, anim, time) {
    var hover = Math.sin(time * 3.4 + (u.x || 0) * 2.1 + (u.y || 0)) * s * 0.07;
    var atk = anim === 2 ? Math.min(1, (u.swing || 0.15) * 5) : 0;
    var sc = s * 0.96;

    drawContactShadow(e, s * 0.26, s * 0.105, 0.56);
    e.save();
    e.strokeStyle = "rgba(126,232,208,0.32)";
    e.lineWidth = Math.max(1.0, s * 0.02);
    e.beginPath(); e.ellipse(0, 1.5, s * 0.27, s * 0.105, 0, 0, Math.PI * 2); e.stroke();
    e.restore();

    e.save();
    e.translate(0, -sc * 0.24 + hover);

    // Atmospheric spectral teal aura
    var halo = e.createRadialGradient(0, -sc * 0.44, sc * 0.04, 0, -sc * 0.44, sc * 0.48);
    halo.addColorStop(0, "rgba(162,250,238,0.46)");
    halo.addColorStop(0.55, "rgba(68,186,184,0.18)");
    halo.addColorStop(1, "rgba(68,186,184,0)");
    e.fillStyle = halo;
    e.beginPath(); e.arc(0, -sc * 0.44, sc * 0.48, 0, Math.PI * 2); e.fill();

    // Flowing ghostly ectoplasm & icy wisp tail
    var sway = Math.sin(time * 4.6 + (u.x || 0)) * sc * 0.08;
    var tailG = e.createLinearGradient(0, -sc * 0.34, 0, sc * 0.10);
    tailG.addColorStop(0, "rgba(164,244,236,0.78)");
    tailG.addColorStop(0.55, "rgba(86,192,200,0.38)");
    tailG.addColorStop(1, "rgba(56,144,162,0)");
    poly(e, [
      [-sc * 0.15, -sc * 0.34], [sc * 0.15, -sc * 0.34],
      [sc * 0.09 + sway * 0.6, -sc * 0.06], [sway, sc * 0.10], [-sc * 0.09 + sway * 0.5, -sc * 0.08]
    ], tailG);
    poly(e, [[-sc * 0.17, -sc * 0.38], [-sc * 0.08, -sc * 0.30], [-sc * 0.15 - sway * 0.6, 0]], "rgba(182,250,244,0.30)");
    poly(e, [[sc * 0.17, -sc * 0.38], [sc * 0.08, -sc * 0.30], [sc * 0.15 + sway * 0.7, -sc * 0.02]], "rgba(182,250,244,0.30)");

    // Hexagonal salt-crystal & Gothic wrought-iron lantern core
    var coreG = e.createRadialGradient(0, -sc * 0.47, sc * 0.02, 0, -sc * 0.47, sc * 0.22);
    coreG.addColorStop(0, "#f6ffff"); coreG.addColorStop(0.45, "#98f6ea"); coreG.addColorStop(1, "#358f9c");
    poly(e, [
      [0, -sc * 0.73], [sc * 0.18, -sc * 0.57], [sc * 0.15, -sc * 0.34],
      [0, -sc * 0.26], [-sc * 0.15, -sc * 0.34], [-sc * 0.18, -sc * 0.57]
    ], coreG, "#152b33", 1.3);

    // Wrought-iron lantern ribs & spire finial
    e.strokeStyle = "#16242c"; e.lineWidth = Math.max(1.2, sc * 0.028);
    e.beginPath();
    e.moveTo(0, -sc * 0.73); e.lineTo(0, -sc * 0.26);
    e.moveTo(-sc * 0.18, -sc * 0.57); e.lineTo(sc * 0.18, -sc * 0.57);
    e.moveTo(-sc * 0.15, -sc * 0.34); e.lineTo(sc * 0.15, -sc * 0.34);
    e.stroke();
    poly(e, [[-sc * 0.13, -sc * 0.68], [0, -sc * 0.87], [sc * 0.13, -sc * 0.68]], "#1f313b", "#9eece4", 0.9);

    var fl = 0.82 + 0.18 * Math.sin(time * 7.2 + (u.y || 0));
    e.fillStyle = "rgba(246,255,255," + fl.toFixed(2) + ")";
    e.beginPath(); e.ellipse(0, -sc * 0.47, sc * 0.072, sc * 0.11, 0, 0, Math.PI * 2); e.fill();

    // Two orbiting salt-ember motes
    for (var mi = 0; mi < 2; mi++) {
      var ang = time * 3.1 + mi * Math.PI + (u.x || 0);
      var mx = Math.cos(ang) * sc * 0.31, my = -sc * 0.47 + Math.sin(ang) * sc * 0.12;
      var mr = Math.max(1.8, sc * 0.042);
      e.fillStyle = mi === 0 ? "rgba(225,255,252,0.94)" : "rgba(128,238,226,0.86)";
      e.beginPath(); e.arc(mx, my, mr, 0, Math.PI * 2); e.fill();
      e.fillStyle = "rgba(150,248,240,0.3)";
      e.beginPath(); e.arc(mx, my, mr * 2.1, 0, Math.PI * 2); e.fill();
    }
    if (atk > 0.1) {
      e.strokeStyle = "rgba(204,255,250," + (atk * 0.85).toFixed(2) + ")";
      e.lineWidth = Math.max(1.5, sc * 0.035);
      e.beginPath(); e.arc(0, -sc * 0.47, sc * (0.28 + (1 - atk) * 0.18), 0, Math.PI * 2); e.stroke();
    }
    e.restore();
  }

  // 3) THE MERE GIANT (mere_colossus) — Towering moss-and-obsidian colossus
  function drawMereGiant(e, u, s, anim, time) {
    var flip = Math.cos(u.facing || 0) < 0 ? -1 : 1;
    var walk = anim === 1 ? Math.sin(time * 5.2 + (u.x || 0) * 2) : 0;
    var breathe = Math.sin(time * 2.1 + (u.x || 0)) * s * 0.03;
    var atk = anim === 2 ? Math.min(1, (u.swing || 0.18) * 4.5) : 0;
    var sc = s * 2.08;

    // Deep grounded contact shadow
    drawContactShadow(e, s * 0.94, s * 0.37, 0.96);

    // Subtle ground-shaking frost-rune presence aura ring
    e.save();
    var auraPulse = 0.55 + 0.3 * Math.sin(time * 2.8);
    var ag = e.createRadialGradient(0, 2, s * 0.25, 0, 2, s * 1.15);
    ag.addColorStop(0, "rgba(116,220,248," + (auraPulse * 0.20).toFixed(2) + ")");
    ag.addColorStop(0.7, "rgba(74,172,210," + (auraPulse * 0.10).toFixed(2) + ")");
    ag.addColorStop(1, "rgba(74,172,210,0)");
    e.fillStyle = ag;
    e.beginPath(); e.ellipse(0, 2, s * 1.15, s * 0.44, 0, 0, Math.PI * 2); e.fill();

    e.strokeStyle = "rgba(148,234,255," + (0.36 + auraPulse * 0.24).toFixed(2) + ")";
    e.lineWidth = Math.max(1.5, s * 0.032);
    e.beginPath(); e.ellipse(0, 2, s * 0.94, s * 0.36, 0, 0, Math.PI * 2); e.stroke();
    for (var ri = 0; ri < 6; ri++) {
      var ra = time * 0.55 + ri * (Math.PI / 3);
      e.beginPath();
      e.moveTo(Math.cos(ra) * s * 0.86, 2 + Math.sin(ra) * s * 0.33);
      e.lineTo(Math.cos(ra) * s * 1.02, 2 + Math.sin(ra) * s * 0.39);
      e.stroke();
    }
    e.restore();

    var sp = bakeGiantSprite(sc);

    e.save();
    e.scale(flip, 1);
    e.translate(atk * sc * 0.06, -Math.abs(walk) * s * 0.045 + breathe * 0.6);
    if (anim === 1) e.rotate(walk * 0.035);
    e.drawImage(sp.c, -sp.ox, -sp.oy);

    // Live pulsing cracked frost-lit runic chest fissures
    var runeA = 0.72 + 0.28 * Math.sin(time * 3.8);
    var rg = e.createRadialGradient(0, -sc * 0.64, 0, 0, -sc * 0.64, sc * 0.26);
    rg.addColorStop(0, "rgba(168,244,255," + (runeA * 0.58).toFixed(2) + ")");
    rg.addColorStop(1, "rgba(88,204,240,0)");
    e.fillStyle = rg;
    e.beginPath(); e.arc(0, -sc * 0.64, sc * 0.26, 0, Math.PI * 2); e.fill();

    e.strokeStyle = "rgba(196,250,255," + runeA.toFixed(2) + ")";
    e.lineWidth = Math.max(1.8, sc * 0.022);
    e.lineCap = "round";
    e.beginPath();
    e.moveTo(0, -sc * 0.82); e.lineTo(0, -sc * 0.48);
    e.moveTo(-sc * 0.13, -sc * 0.72); e.lineTo(0, -sc * 0.64); e.lineTo(sc * 0.14, -sc * 0.73);
    e.moveTo(-sc * 0.09, -sc * 0.56); e.lineTo(0, -sc * 0.60); e.lineTo(sc * 0.10, -sc * 0.55);
    e.stroke();

    // Blazing pale-cyan spirit eyes tucked under brow
    e.fillStyle = "#ecffff";
    e.beginPath(); e.ellipse(-sc * 0.042, -sc * 0.94, sc * 0.024, sc * 0.015, -0.15, 0, Math.PI * 2); e.fill();
    e.beginPath(); e.ellipse(sc * 0.042, -sc * 0.94, sc * 0.024, sc * 0.015, 0.15, 0, Math.PI * 2); e.fill();

    // Floating cold-mist embers drifting upward
    for (var fi = 0; fi < 4; fi++) {
      var ft = (time * 0.65 + fi * 0.25) % 1;
      var fx = Math.sin(time * 1.8 + fi * 2.1) * sc * 0.36;
      var fy = -sc * (0.18 + ft * 0.95);
      e.fillStyle = "rgba(184,244,255," + ((1 - ft) * 0.62).toFixed(2) + ")";
      e.beginPath(); e.arc(fx, fy, Math.max(1.4, sc * 0.02), 0, Math.PI * 2); e.fill();
    }
    e.restore();
  }

  
  // 4) RESONANCE CHIME (resonance_chime) — Floating wrought-iron & frosted-glass harmonic lantern buff-bot
  function bakeChimeSprite(sc) {
    var k = "chime:" + Math.round(sc);
    var hit = spriteCache.get(k);
    if (hit) return hit;
    var W = Math.ceil(sc * 1.15), H = Math.ceil(sc * 1.50);
    var ox = W * 0.5, oy = H * 0.88;
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var e = cv.getContext("2d"); e.lineJoin = "round"; e.lineCap = "round";
    e.save(); e.translate(ox, oy);

    // Outer wrought-iron crescent cradle
    e.strokeStyle = "#35302a"; e.lineWidth = Math.max(2.0, sc * 0.055);
    e.beginPath(); e.arc(0, -sc * 0.62, sc * 0.28, Math.PI * 0.15, Math.PI * 1.85); e.stroke();
    e.strokeStyle = "rgba(235,204,132,0.55)"; e.lineWidth = Math.max(0.9, sc * 0.02);
    e.beginPath(); e.arc(0, -sc * 0.62, sc * 0.28, Math.PI * 0.25, Math.PI * 1.55); e.stroke();

    // Glowing lantern body (warm gold + cyan frosted glass)
    var lg = e.createRadialGradient(0, -sc * 0.64, sc * 0.03, 0, -sc * 0.62, sc * 0.24);
    lg.addColorStop(0, "#fffbe6");
    lg.addColorStop(0.45, "#ffd97d");
    lg.addColorStop(0.82, "#78d9f2");
    lg.addColorStop(1, "rgba(72,160,196,0.18)");
    poly(e, [[0, -sc * 0.90], [sc * 0.16, -sc * 0.72], [sc * 0.14, -sc * 0.44], [0, -sc * 0.34], [-sc * 0.14, -sc * 0.44], [-sc * 0.16, -sc * 0.72]], lg, "#2b2620", 1.3);

    // Top iron spire & hanging brass chimes
    poly(e, [[0, -sc * 1.06], [sc * 0.06, -sc * 0.88], [-sc * 0.06, -sc * 0.88]], "#453d34", "#1a1714", 1.0);
    for (var i = -1; i <= 1; i++) {
      var cx = i * sc * 0.085, len = i === 0 ? sc * 0.20 : sc * 0.14;
      e.strokeStyle = "#e8c474"; e.lineWidth = Math.max(1.5, sc * 0.03);
      e.beginPath(); e.moveTo(cx, -sc * 0.38); e.lineTo(cx, -sc * 0.38 + len); e.stroke();
    }
    e.restore();
    applyGrain(cv, 10);
    var out = { cv: cv, ox: ox, oy: oy };
    spriteCache.set(k, out);
    return out;
  }

  function drawResonanceChime(e, u, s, anim, time) {
    var sc = s * 1.05;
    var bob = Math.sin(time * 3.4 + (u.x || 0)) * s * 0.08;
    var pulse = 0.5 + 0.5 * Math.sin(time * 4.2);

    // Ground harmonic aura ring (visualizes the buff-bot support aura!)
    e.save();
    var auraR = s * (0.95 + pulse * 0.16);
    var ag = e.createRadialGradient(0, 0, auraR * 0.12, 0, 0, auraR);
    ag.addColorStop(0, "rgba(255,226,140,0.22)");
    ag.addColorStop(0.65, "rgba(130,226,255,0.12)");
    ag.addColorStop(1, "rgba(130,226,255,0)");
    e.fillStyle = ag;
    e.beginPath(); e.ellipse(0, 0, auraR, auraR * 0.44, 0, 0, Math.PI * 2); e.fill();
    e.strokeStyle = "rgba(255,226,150," + (0.45 + pulse * 0.25).toFixed(2) + ")";
    e.lineWidth = Math.max(1.2, s * 0.025);
    e.beginPath(); e.ellipse(0, 0, auraR * 0.85, auraR * 0.38, 0, 0, Math.PI * 2); e.stroke();
    e.restore();

    drawContactShadow(e, s * 0.22, s * 0.10, 0.45);
    var sp = bakeChimeSprite(sc);
    e.save();
    e.translate(0, bob);
    e.drawImage(sp.cv, -sp.ox, -sp.oy);

    // Orbiting harmonic motes
    for (var m = 0; m < 3; m++) {
      var ma = time * 2.6 + m * (Math.PI * 2 / 3);
      var mx = Math.cos(ma) * s * 0.38, my = -s * 0.62 + Math.sin(ma) * s * 0.14;
      e.fillStyle = m % 2 === 0 ? "rgba(255,235,168,0.88)" : "rgba(164,242,255,0.85)";
      e.beginPath(); e.arc(mx, my, Math.max(1.8, s * 0.045), 0, Math.PI * 2); e.fill();
    }
    e.restore();
  }

  function draw(e, u, s, anim, frame, alpha, scale) {
    if (!isSummon(u)) return false;
    if (!u._abSpawnFx && !u.dead) {
      u._abSpawnFx = 1;
      if (u._abColossus) root.ABSummonFx.onColossusSpawn(null, u);
      else root.ABSummonFx.onSpawn(null, u);
    }
    var time = (root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.time) || (performance.now() / 1000);
    e.save();
    if (u.dead) e.globalAlpha *= alpha;
    if (u._abColossus) drawMereGiant(e, u, s, anim, time);
    else if (u._abChime || u.minionId === "resonance_chime") drawResonanceChime(e, u, s, anim, time);
    else if (u.minionId === "salt_wisp") drawSaltWisp(e, u, s, anim, time);
    else if (u._abAmalgam || u.minionId === "glass_amalgam") {
      e.save(); e.scale(1.32, 1.32); drawGlassling(e, u, s, anim, time); e.restore();
      e.strokeStyle = "rgba(170,242,255,0.72)"; e.lineWidth = Math.max(1.5, s * 0.03);
      e.beginPath(); e.ellipse(0, 1.5, s * 0.56, s * 0.25, 0, 0, Math.PI * 2); e.stroke();
    } else if (u._abShard || u.minionId === "glass_shard") {
      e.save(); e.scale(0.76, 0.76); drawGlassling(e, u, s, anim, time); e.restore();
    } else drawGlassling(e, u, s, anim, time);

    if (!u.dead && ((u.frenzyT || 0) > 0 || (u._abRallyT || 0) > 0 || (u._abOverchargedT || 0) > 0)) {
      var rr = (u._abColossus ? s * 0.95 : (u._abAmalgam ? s * 0.54 : s * 0.38));
      e.strokeStyle = (u._abOverchargedT || 0) > 0 ? "rgba(255,218,128,0.82)" : "rgba(148,255,224,0.68)";
      e.lineWidth = Math.max(1.4, s * 0.026);
      e.beginPath(); e.ellipse(0, 1.5, rr, rr * 0.4, 0, 0, Math.PI * 2); e.stroke();
    }
    e.restore();
    return true;
  }

  function drawGround(e, g, s, st) {
    if (!decals.length) return;
    var dt = (st && st._lastDt) || 0.016;
    for (var i = decals.length - 1; i >= 0; i--) {
      var d = decals[i];
      d.t -= dt;
      if (d.t <= 0) { decals.splice(i, 1); continue; }
      var p = 1 - d.t / d.max, a = Math.max(0, 1 - p);
      var P = g(d.x, d.y);
      var rx = d.r * s * (d.type === "slam" ? (0.45 + p * 0.65) : (0.8 + p * 0.25));
      var ry = rx * 0.44;
      e.save();
      e.translate(P.x, P.y);
      if (d.type === "slam") {
        var gr = e.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
        gr.addColorStop(0, "rgba(164,242,255," + (a * 0.30).toFixed(2) + ")");
        gr.addColorStop(0.75, "rgba(96,204,238," + (a * 0.18).toFixed(2) + ")");
        gr.addColorStop(1, "rgba(96,204,238,0)");
        e.fillStyle = gr;
        e.beginPath(); e.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); e.fill();
        e.strokeStyle = "rgba(216,250,255," + (a * 0.72).toFixed(2) + ")";
        e.lineWidth = Math.max(1.8, s * 0.038);
        e.beginPath(); e.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); e.stroke();
        e.lineWidth = Math.max(1.0, s * 0.02);
        for (var k = 0; k < 8; k++) {
          var ang = d.seed + k * (Math.PI / 4);
          e.beginPath();
          e.moveTo(Math.cos(ang) * rx * 0.30, Math.sin(ang) * ry * 0.30);
          e.lineTo(Math.cos(ang) * rx * 0.96, Math.sin(ang) * ry * 0.96);
          e.stroke();
        }
      } else {
        e.strokeStyle = d.color || "#9fe8ff";
        e.globalAlpha = a * 0.65;
        e.lineWidth = Math.max(1.2, s * 0.025);
        e.beginPath(); e.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); e.stroke();
        e.lineWidth = Math.max(0.9, s * 0.018);
        e.beginPath(); e.ellipse(0, 0, rx * 0.68, ry * 0.68, 0, 0, Math.PI * 2); e.stroke();
        for (var j = 0; j < 6; j++) {
          var ja = d.seed + j * (Math.PI / 3) + p * 0.8;
          e.beginPath();
          e.moveTo(Math.cos(ja) * rx * 0.68, Math.sin(ja) * ry * 0.68);
          e.lineTo(Math.cos(ja) * rx * 1.0, Math.sin(ja) * ry * 1.0);
          e.stroke();
        }
      }
      e.restore();
    }
  }

  root.ABSummonFx = {
    isSummon: isSummon,
    scaleFor: scaleFor,
    draw: draw,
    drawGround: drawGround,
    clearDecals: function () { decals.length = 0; },
    onSpawn: function (e, u) {
      if (!u) return;
      addDecal("rune", u.x, u.y, u._abColossus ? 2.2 : 0.85, u._abColossus ? 0.9 : 0.55, u.minionId === "salt_wisp" ? "#8ff6e4" : "#9ce8ff");
    },
    onColossusSpawn: function (e, u) {
      if (!u) return;
      addDecal("rune", u.x, u.y, 2.3, 1.0, "#a8f0ff");
      addDecal("slam", u.x, u.y, 2.6, 0.8, "#c4f4ff");
    },
    onColossusSlam: function (e, u, radius) {
      if (!u) return;
      addDecal("slam", u.x, u.y, Math.max(1.9, radius || 2.3), 0.7, "#b4f0ff");
    },
    onRally: function (e, u) {
      if (!u) return;
      addDecal("rune", u.x, u.y, u._abColossus ? 1.6 : 0.78, 0.5, "#8ef8d8");
    }
  };
})(typeof window !== "undefined" ? window : self);
