/* v94b TTPC-289 (Scott t2082u: "Try using some more bright coloring"): vibrant color pass.
   Runs ONCE per ground bake (index.html isoBuild, right after ABZoneGfx.bake + ABWalls.bake + ABAct4Art.bakeGround),
   on the cached ground picture only, so there is no per-frame cost. All colors/strengths are data: data/zonegfx.json "vibrant".
   Per pixel (HSL): S' = min(1, S * sat + grayPush * grayMask)  -> grey / muddy pixels gain chroma toward their own hue
   (a cast grey stone becomes warm sandstone, a dull moss becomes emerald), optional hue pull toward hueTo, and a midtone lift.
   Near-black pixels (luma < darkKeep) are left alone so shadows, outlines and contrast stay crisp. */
(function (root) {
  "use strict";
  var V = null, stats = { bakes: 0, lastKey: null, lastMs: 0 };
  try { fetch("data/zonegfx.json").then(function (r) { return r.json(); }).then(function (j) { V = j.vibrant || null; if (V) { V._zones = j.zones || {}; V._palettes = j.palettes || {}; } try { if (root.ISO && root.ISO.gw) root.ISO.gw = null; } catch (_) {} }).catch(function () {}); } catch (_) {}

  function hex(h) { h = String(h || "#000").replace("#", ""); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; var n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function hueOf(c) { var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0;
    var h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; return h < 0 ? h + 360 : h; }
  function act4Id(d) { return !!(d && d.kind !== "rift" && { ashgate: 1, pale_steps: 1, quiet_fields: 1, ember_tombs: 1, stair_of_names: 1, first_kiln: 1 }[d.id]); }
  function riftThemeId(d) { try { if (d._a4Theme && root.ABAct4Art && root.ABAct4Art.riftTheme) { var t4 = root.ABAct4Art.riftTheme(d); if (t4 && t4.feature) return t4.feature; } } catch (_) {} if (d._a4Theme) return d._a4Theme; try { var th = root.ABAct4Art && root.ABAct4Art.riftTheme ? root.ABAct4Art.riftTheme(d) : null; return th ? (th.feature || th.id) : null; } /* r344: tier-band ids map back to their painted theme */ catch (_) { return null; } }
  function pick(d) {
    if (!V || V.enabled === false || !d) return null;
    var sets = {}, zid;
    sets = V._zones || {}; zid = sets[d.id] || (V._palettes || {})[d.palette];
    if (d.kind === "rift") { var t = riftThemeId(d); var rt = t && (V.riftThemes || {})[t]; return rt ? { key: "rift:" + t, p: rt } : (V.sets || {}).rift ? { key: "rift", p: V.sets.rift } : null; }
    if ((V.zones || {})[d.id]) return { key: d.id, p: V.zones[d.id] };
    if (zid && (V.sets || {})[zid]) return { key: zid, p: V.sets[zid] };
    return null;
  }

  function bake(x, d, T) {
    var P0 = pick(d); if (!P0 || !x) return;
    var P = P0.p, t0 = performance.now();
    try {
      var cv = x.canvas, w = cv.width, h = cv.height;
      var img = x.getImageData(0, 0, w, h), p = img.data;
      var sat = P.sat != null ? P.sat : 1, push = P.grayPush || 0, grayAt = P.grayAt || 0.22, lift = P.lift || 0;
      var dk = P.darkKeep != null ? P.darkKeep : 0.06, dkr = P.darkRamp || 0.08;
      var hueTo = P.hueTo ? hueOf(hex(P.hueTo)) : null, hueAmt = P.hueAmt || 0, hueOnly = P.hueFrom || null;
      var tint = P.tint ? hex(P.tint) : null, tintAmt = P.tintAmt || 0;
      for (var i = 0; i < p.length; i += 4) {
        if (p[i + 3] < 8) continue;
        var r = p[i] / 255, g = p[i + 1] / 255, b = p[i + 2] / 255;
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b), L = (mx + mn) / 2, dd = mx - mn;
        var lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        var keep = lum <= dk ? 0 : lum >= dk + dkr ? 1 : (lum - dk) / dkr;
        if (!keep) continue;
        var S = dd === 0 ? 0 : dd / (1 - Math.abs(2 * L - 1));
        var H = 0;
        if (dd) { H = mx === r ? ((g - b) / dd) % 6 : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4; H *= 60; if (H < 0) H += 360; }
        var gm = S < grayAt ? 1 - S / grayAt : 0;
        var S2 = Math.min(1, S * sat + push * gm);
        if (hueTo != null && hueAmt > 0 && (S < grayAt || !dd)) { // grey pixels take the zone's accent hue
          var dh = hueTo - H; if (dh > 180) dh -= 360; if (dh < -180) dh += 360; H += dh * hueAmt * (P.hueSnap ? 1 : gm); /* r351: hueSnap sets land grey pixels on the accent hue (a partial pull from warm grey crosses green) */
        } else if (hueTo != null && hueAmt > 0 && (hueOnly || P.hueAll)) {
          if (P.hueAll || (H >= hueOnly[0] && H <= hueOnly[1])) { var dh2 = hueTo - H; if (dh2 > 180) dh2 -= 360; if (dh2 < -180) dh2 += 360; var wgt = 1; H += dh2 * hueAmt * wgt; }
        }
        if (H < 0) H += 360; H %= 360;
        var L2 = L + lift * (1 - L) * (L > 0.5 ? 2 * (1 - L) : 2 * L) * 1.0;
        var C2 = (1 - Math.abs(2 * L2 - 1)) * S2, X = C2 * (1 - Math.abs((H / 60) % 2 - 1)), m = L2 - C2 / 2, rr, gg, bb;
        var hs = (H / 60) | 0;
        if (hs === 0) { rr = C2; gg = X; bb = 0; } else if (hs === 1) { rr = X; gg = C2; bb = 0; } else if (hs === 2) { rr = 0; gg = C2; bb = X; }
        else if (hs === 3) { rr = 0; gg = X; bb = C2; } else if (hs === 4) { rr = X; gg = 0; bb = C2; } else { rr = C2; gg = 0; bb = X; }
        rr = (rr + m) * 255; gg = (gg + m) * 255; bb = (bb + m) * 255;
        if (tint && tintAmt > 0) { rr += (tint[0] - rr) * tintAmt * gm; gg += (tint[1] - gg) * tintAmt * gm; bb += (tint[2] - bb) * tintAmt * gm; }
        p[i] = p[i] + (rr - p[i]) * keep; p[i + 1] = p[i + 1] + (gg - p[i + 1]) * keep; p[i + 2] = p[i + 2] + (bb - p[i + 2]) * keep;
        p[i] = p[i] < 0 ? 0 : p[i] > 255 ? 255 : p[i]; p[i + 1] = p[i + 1] < 0 ? 0 : p[i + 1] > 255 ? 255 : p[i + 1]; p[i + 2] = p[i + 2] < 0 ? 0 : p[i + 2] > 255 ? 255 : p[i + 2];
      }
      x.putImageData(img, 0, 0);
      stats.bakes++; stats.lastKey = P0.key; stats.lastMs = +(performance.now() - t0).toFixed(2);
    } catch (e) { if (root.console) console.warn("ABVibrant", e); }
  }
  root.ABVibrant = { bake: bake, stats: function () { return Object.assign({ ready: !!V, cfg: V }, stats); }, setCfg: function (v) { V = v; } };
})(window);
