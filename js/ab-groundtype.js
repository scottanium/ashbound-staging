// v86 (Scott t791u): potions, runes and charms each get their own ground look. Data: data/pickup.json "types".
// potion: no light beam, a liquid-coloured glow + puddle behind the flask (red life / blue mana), name in the liquid colour.
// rune:   a short light pillar, a stone tablet behind the rune with a slowly glowing glyph, name "<Rune> Rune" in rune orange.
// charm:  no beam, a small talisman frame with green sparkles, name "Charm · <name>" in green.
// Each label gets a small mark (drop / diamond / star) left of the name. These types are never hidden by the Ground filter
// (js/ab-ground.js gearOnly). LOW_FX stops pulses and twinkles. Hooks: index.html _d (beam, label colour/name/mark) and abLootIcon (under).
(function (root) {
  "use strict";
  var stats = { beams: 0, under: 0, marks: 0 };
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { var p = D().pickup, t = p && p.types; return t && t.enabled !== false ? t : null; }
  function lowFx() { var c = root.ASHBOUND_CONFIG || {}; return !!c.LOW_FX; }
  function kind(it) {
    if (!it || !cfg()) return null;
    if (it.rarity === "potion") return cfg().potion ? "potion" : null;
    if (it.rarity === "rune") return cfg().rune ? "rune" : null;
    if (it.charm) return cfg().charm ? "charm" : null;
    return null;
  }
  function T(it) { var k = kind(it); return k ? cfg()[k] : null; }
  function pick(v, it) { return v && typeof v === "object" ? (v[it.kind] || v.life || null) : v; }
  function hexA(c, a) {
    var m = /^#([0-9a-f]{6})$/i.exec(c || ""); if (!m) return c;
    var n = parseInt(m[1], 16); return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  // beam: returns true when this type handles its own beam (none or a short pillar), so the default beam is skipped
  function beam(ctx, it, x, y, n, loot, time) {
    var t = T(it); if (!t) return false;
    if (t.beam === "pillar") {
      var LB = root.ABGroundLabels && ABGroundLabels.look && ABGroundLabels.look(), BM = LB && LB.beam || {};
      var h = n * (t.pillarH || 0.55) * (BM.runePillarMul != null ? BM.runePillarMul : 1), w = (t.pillarW || 6) * (BM.widthMul != null ? BM.widthMul : 1), col = t.color || "#ff8a4a", a0 = ctx.globalAlpha;
      var g = ctx.createLinearGradient(x, y, x, y - h); g.addColorStop(0, hexA(col, 0.85)); g.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = g; ctx.fillRect(x - w / 2, y - h, w, h);
      ctx.globalAlpha = a0 * 0.45; ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y + 2, n * 0.3, n * 0.1, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = a0;
    }
    stats.beams++;
    return true;
  }
  // under: drawn in the drop's local frame (translated to the drop), before the icon. up = the icon's top (negative)
  function under(ctx, it, w, h, up, time, loot) {
    var t = T(it); if (!t) return false;
    var k = kind(it), tm = lowFx() ? 0 : (time || 0), cy = up + h / 2, a0 = ctx.globalAlpha;
    if (k === "potion") {
      var col = pick(t.glow, it) || "#ff3b2f", r = Math.max(w, h) * (t.glowRadius || 0.75);
      ctx.globalAlpha = a0 * (t.puddleAlpha || 0.45); ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, 1, w * 0.42, Math.max(2, w * 0.14), 0, 0, Math.PI * 2); ctx.fill();
      var g = ctx.createRadialGradient(0, cy + h * 0.15, 1, 0, cy + h * 0.15, r);
      g.addColorStop(0, hexA(col, t.glowAlpha || 0.7)); g.addColorStop(1, hexA(col, 0));
      ctx.globalAlpha = a0 * (0.85 + 0.15 * Math.sin(tm * 2.2)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, cy + h * 0.15, r, 0, Math.PI * 2); ctx.fill();
    } else if (k === "rune") {
      var tw = w * 1.05, th = h * 1.12, x0 = -tw / 2, y0 = cy - th / 2, rr = Math.min(6, tw * 0.2);
      ctx.globalAlpha = a0; ctx.fillStyle = t.tablet || "#5d554d"; ctx.strokeStyle = t.tabletEdge || "#a79a8a"; ctx.lineWidth = 1.5;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x0, y0, tw, th, [rr, rr, 2, 2]); else ctx.rect(x0, y0, tw, th); ctx.fill(); ctx.stroke();
      var pulse = 0.65 + 0.35 * (0.5 + 0.5 * Math.sin(tm * Math.PI * 2 / (t.pulseS || 2.2)));
      var gg = ctx.createRadialGradient(0, cy, 1, 0, cy, Math.max(tw, th) * 0.75);
      gg.addColorStop(0, hexA(t.glyph || "#ffcf9a", (t.glyphAlpha || 0.9) * pulse)); gg.addColorStop(1, hexA(t.glyph || "#ffcf9a", 0));
      ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(0, cy, Math.max(tw, th) * 0.75, 0, Math.PI * 2); ctx.fill();
    } else if (k === "charm") {
      var c = t.color || "#5fe08a", s = Math.max(w, h) * 0.62;
      ctx.globalAlpha = a0 * 0.9; ctx.strokeStyle = c; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(0, cy - s); ctx.lineTo(s * 0.8, cy); ctx.lineTo(0, cy + s); ctx.lineTo(-s * 0.8, cy); ctx.closePath(); ctx.stroke();
      ctx.globalAlpha = a0 * 0.35; ctx.fillStyle = c; ctx.fill();
      ctx.beginPath(); ctx.arc(0, cy - s - 2, 2, 0, Math.PI * 2); ctx.globalAlpha = a0 * 0.9; ctx.stroke();
      var n = t.sparkles || 5, P = t.twinkleS || 1.6; ctx.fillStyle = t.sparkle || "#c8ffd8";
      for (var i = 0; i < n; i++) {
        var ang = i * 2.399 + (loot && loot.x || 0), rad = s * (0.9 + 0.25 * ((i * 0.37) % 1));
        var tw2 = lowFx() ? 0.8 : 0.5 + 0.5 * Math.sin(tm * Math.PI * 2 / P + i * 1.7);
        var sz = 1 + 1.4 * tw2, px = Math.cos(ang) * rad, py = cy + Math.sin(ang) * rad;
        ctx.globalAlpha = a0 * (0.35 + 0.65 * tw2); ctx.fillRect(px - sz / 2, py - 0.5, sz, 1); ctx.fillRect(px - 0.5, py - sz / 2, 1, sz);
      }
    }
    ctx.globalAlpha = a0; stats.under++;
    return true;
  }
  function labelColor(it) { var t = T(it); return t ? (pick(t.label, it) || null) : null; }
  function labelName(it, name) {
    var t = T(it); if (!t || !t.format) return name;
    // v93g: while the quiet look is on, a kind cue that already marks the type (charm star + backing) can drop the "Charm ·" prefix, so the charm's own name fits (data look.kinds.<kind>.format)
    var LF = root.ABGroundLabels && ABGroundLabels.look ? ABGroundLabels.look() : null, KF = LF && LF.kinds && LF.kinds[kind(it)];
    if (KF && KF.format) return String(KF.format).split("{name}").join(name).split("{tag}").join(t.tag || "").replace(/\s+/g, " ").trim();
    return String(t.format).split("{name}").join(name).split("{tag}").join(t.tag || "").replace(/\s+/g, " ").trim();
  }
  function labelMark(ctx, it, r) {
    var t = T(it); if (!t || !t.mark || !r || !ctx) return false;
    var s = cfg().markPx || 5, x = r.x - s - 3, y = r.y + r.h / 2, col = labelColor(it) || "#fff";
    ctx.save(); ctx.fillStyle = col; ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.lineWidth = 1; ctx.beginPath();
    if (t.mark === "drop") { ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x + s, y + s * 0.4, x, y + s); ctx.quadraticCurveTo(x - s, y + s * 0.4, x, y - s); }
    else if (t.mark === "diamond") { ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.75, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s * 0.75, y); ctx.closePath(); }
    else { for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? s * 0.45 : s; ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } ctx.closePath(); }
    ctx.fill(); ctx.stroke(); ctx.restore(); stats.marks++;
    return true;
  }
  root.ABGroundType = { cfg: cfg, kind: kind, beam: beam, under: under, labelColor: labelColor, labelName: labelName, labelMark: labelMark, stats: stats };
})(typeof window !== "undefined" ? window : globalThis);
