// v85 TTPC-87 ground loot filter. Data: data/pickup.json "ground" (ASHBOUND_DATA.pickup.ground); setting: settings[ground.setting] (default ground.default).
// Hidden drops stay in world.loots (saved, kept by zoneKeep) but are not drawn, named, tapped, offered by the Pick up button / E key, or counted by the door guard,
// so a hidden white under a rare never steals the pickup. Dimmed drops draw at the mode's alpha. beamFrom feeds ABPickup.beamBig.
// Hooks: index.html (_d draw + abLootIcon alpha, the loot draw loop, tap pick, Pick up button / E key, prompt, settings button + action), js/ab-pickup.js (beamBig, nearLoot, guardDoor).
(function (root) {
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { var p = D().pickup; return (p && p.ground && p.ground.enabled !== false) ? p.ground : null; }
  function st() { return root.ASHBOUND && ASHBOUND.state; }
  function settings() { var s = st(); return (s && s.settings) || {}; }
  function key() { var c = cfg(); return (c && c.setting) || "groundFilter"; }
  function modeId() {
    var c = cfg(); if (!c) return null;
    var v = settings()[key()];
    return (v && c.modes && c.modes[v]) ? v : c["default"];
  }
  function mode() { var c = cfg(), id = modeId(); return (c && id && c.modes && c.modes[id]) || null; }
  function rankOf(it) { return (it && (it.tier || it.rarity)) || ""; }
  function isGear(it) {
    if (!it || !it.slot || it.charm) return false;
    var r = it.rarity;
    return !(r === "gold" || r === "potion" || r === "rune" || r === "gem" || r === "lens" || r === "mat");
  }
  function spared(it) {
    var c = cfg(), keep = (c && c.neverHide) || [];
    if (it.runeword && keep.indexOf("runeword") >= 0) return true;
    if (it.riftOnly && keep.indexOf("riftOnly") >= 0) return true;
    if ((it.uniqueId || it.rarity === "unique") && keep.indexOf("unique") >= 0) return true;
    if ((it.setId || it.rarity === "set") && keep.indexOf("set") >= 0) return true;
    if ((it.quest || it.questItem) && keep.indexOf("quest") >= 0) return true;
    return false;
  }
  function hidden(it) {
    if (it && it.item) it = it.item;
    var m = mode(); if (!m || !it || !(m.hide || []).length) return false;
    if (cfg().gearOnly !== false && !isGear(it)) return false;
    if (spared(it)) return false;
    if (m.hide.indexOf(rankOf(it)) < 0) return false;
    if (cfg().ruleWins !== false && root.ABLeFilter && ABLeFilter.verdict) { var v = ABLeFilter.verdict(it); if (v && v.act && v.act !== "hide") return false; } /* a matching Loot Filter rule (show/recolor/big) still shows it */
    return true;
  }
  function dim(it) {
    if (it && it.item) it = it.item;
    var m = mode(); if (!m || !it || !m.dim) return 1;
    if (cfg().gearOnly !== false && !isGear(it)) return 1;
    if (spared(it)) return 1;
    var a = m.dim[rankOf(it)];
    return (typeof a === "number" && a > 0 && a < 1) ? a : 1;
  }
  function vis(list) {
    if (!list || !mode()) return list || [];
    var out = [];
    for (var i = 0; i < list.length; i++) { var l = list[i]; if (!(l && l.item && hidden(l.item))) out.push(l); }
    return out;
  }
  function hiddenCount(list) { var n = 0; (list || []).forEach(function (l) { if (l && l.item && hidden(l.item)) n++; }); return n; }
  function beamFrom() { var m = mode(); return (m && m.beamFrom) || null; }
  function esc(t) { return String(t == null ? "" : t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function button() {
    var c = cfg(), m = mode(); if (!c || !m) return "";
    return '<button class="btn" data-act="ground-filter" data-ground="' + esc(modeId()) + '" title="' + esc(m.help || "") + '">' + esc((c.label || "Ground") + ": " + (m.button || m.label || modeId())) + "</button>";
  }
  function cycle(s) {
    var c = cfg(); if (!c) return null;
    s = s || settings();
    var order = c.order || Object.keys(c.modes || {}), cur = modeId(), i = order.indexOf(cur);
    var next = order[(i + 1) % order.length];
    s[key()] = next;
    var m = c.modes[next] || {};
    return { mode: next, toast: m.toast || m.label || next };
  }
  root.ABGround = { cfg: cfg, mode: mode, modeId: modeId, hidden: hidden, dim: dim, vis: vis, hiddenCount: hiddenCount, beamFrom: beamFrom, button: button, cycle: cycle, isGear: isGear };
})(typeof window !== "undefined" ? window : globalThis);
