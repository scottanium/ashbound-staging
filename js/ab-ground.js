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
  /* v87b TTPC-97: 'Show <rarity> and up' (ground.min). settings[min.setting] is the lowest rank shown; the old presets map onto it. */
  function mcfg() { var c = cfg(); return (c && c.min && c.min.enabled !== false && Array.isArray(c.min.ladder)) ? c.min : null; }
  function ladder() { var m = mcfg(); return m ? m.ladder.slice() : []; }
  function rankName(id) { var R = (D().rarityTable && D().rarityTable.ranks) || (D().rarity && D().rarity.ranks) || []; var r = R.find(function (x) { return x.id === id; }); return r ? r.name : (id ? id.charAt(0).toUpperCase() + id.slice(1) : ""); }
  function minRank() {
    var m = mcfg(); if (!m) return null; var s = settings(), v = s[m.setting || "groundMin"];
    var old = s[key()]; if (old && m.presets && m.presets[old]) return m.presets[old]; // a Ground preset (old saves, or set by setMin for a preset rank) reads as its rank
    if (v && m.ladder.indexOf(v) >= 0) return v; // any other rank: setMin wrote groundFilter "min"
    return m.ladder.indexOf(m["default"]) >= 0 ? m["default"] : m.ladder[0];
  }
  function setMin(rank, s) {
    var m = mcfg(); if (!m || m.ladder.indexOf(rank) < 0) return null; s = s || settings();
    s[m.setting || "groundMin"] = rank;
    var pid = Object.keys(m.presets || {}).find(function (k) { return m.presets[k] === rank; }); s[key()] = pid || "min";
    return { min: rank, toast: rank === m.ladder[0] ? (m.allToast || "Showing every drop.") : String(m.toast || "Showing {rank} and up.").split("{rank}").join(rankName(rank)) };
  }
  function modeId() {
    var c = cfg(); if (!c) return null;
    var m = mcfg(); if (m) { var r = minRank(), pid = Object.keys(m.presets || {}).find(function (k) { return m.presets[k] === r; }); return pid || "min"; }
    var v = settings()[key()];
    return (v && c.modes && c.modes[v]) ? v : c["default"];
  }
  function mode() {
    var c = cfg(), id = modeId(), m = mcfg();
    if (m) {
      var r = minRank(), i = m.ladder.indexOf(r), base = (c.modes && c.modes[id]) || {};
      return { label: base.label || rankName(r), button: r === m.ladder[0] ? (m.allButton || "show all") : String(m.button || "{rank} and up").split("{rank}").join(rankName(r)),
        help: m.rowHelp || base.help || "", toast: base.toast, hide: m.ladder.slice(0, Math.max(0, i)), dim: (m.dimAt && m.dimAt[r]) || {}, beamFrom: m.beamFrom || base.beamFrom || null, min: r };
    }
    return (c && id && c.modes && c.modes[id]) || null;
  }
  function rankOf(it) { return (it && (it.tier || it.rarity)) || ""; }
  function isGear(it) {
    if (!it || !it.slot || it.charm) return false;
    var r = it.rarity;
    return !(r === "gold" || r === "potion" || r === "rune" || r === "gem" || r === "lens" || r === "mat" || r === "book" || r === "quest");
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
  /* v87d (Scott t837u): ground.charms, a charm-only picker. settings[charms.setting] = 'all' | rank id (charms below it hidden) | 'none' */
  function ccfg() { var c = cfg(); return (c && c.charms && c.charms.enabled !== false) ? c.charms : null; }
  function charmOpts() { var k = ccfg(); return k ? (k.options || ["all", "none"]).slice() : []; }
  function charmMode() {
    var k = ccfg(); if (!k) return "all"; var v = settings()[k.setting || "groundCharms"], o = charmOpts();
    if (v && o.indexOf(v) >= 0) return v;
    return o.indexOf(k["default"]) >= 0 ? k["default"] : "all";
  }
  function setCharms(v, s) {
    var k = ccfg(); if (!k || charmOpts().indexOf(v) < 0) return null; s = s || settings();
    s[k.setting || "groundCharms"] = v;
    var t = v === "all" ? (k.toastAll || "Showing every charm.") : v === "none" ? (k.toastNone || "Hiding every charm on the ground.") : String(k.toastRank || "Charms: showing {rank} and up.").split("{rank}").join(rankName(v));
    return { charms: v, toast: t };
  }
  function charmLabel(v) { var k = ccfg() || {}; return v === "all" ? (k.allLabel || "Show all") : v === "none" ? (k.noneLabel || "Hide all") : String(k.rankLabel || "{rank}+").split("{rank}").join(rankName(v)); }
  function charmHidden(it) {
    var k = ccfg(); if (!k || !it || !it.charm) return false;
    var v = charmMode(); if (v === "all") return false;
    if (v !== "none") {
      var lad = (mcfg() && mcfg().ladder) || ((D().pickup || {}).labels || {}).rankOrder || ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"];
      var need = lad.indexOf(v), have = lad.indexOf(rankOf(it)); if (have < 0) have = lad.indexOf(it.rarity);
      if (need < 0 || have >= need) return false;
    }
    if (spared(it)) return false;
    if (cfg().ruleWins !== false && root.ABLeFilter && ABLeFilter.verdict) { var r = ABLeFilter.verdict(it); if (r && r.act && r.act !== "hide") return false; }
    return true;
  }
  function hidden(it) {
    if (it && it.item) it = it.item;
    if (it && root.ABLeFilter && ABLeFilter.kindHides && ABLeFilter.kindHides(it)) return true; /* v88a: Loot Filter 'Hide' on Kind Unique / Ashen unique */
    if (it && it.charm && ccfg()) return charmHidden(it);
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
    if (!list || (!mode() && !ccfg())) return list || [];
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
    var mm = mcfg(); if (mm && mm.presets && mm.presets[next]) { var r0 = setMin(mm.presets[next], s); var m0 = c.modes[next] || {}; return { mode: next, min: r0 && r0.min, toast: m0.toast || (r0 && r0.toast) || next }; }
    s[key()] = next;
    var m = c.modes[next] || {};
    return { mode: next, toast: m.toast || m.label || next };
  }
  root.ABGround = { cfg: cfg, mode: mode, modeId: modeId, minCfg: mcfg, ladder: ladder, minRank: minRank, setMin: setMin, rankName: rankName, hidden: hidden, charmCfg: ccfg, charmOpts: charmOpts, charmMode: charmMode, setCharms: setCharms, charmLabel: charmLabel, charmHidden: charmHidden, dim: dim, vis: vis, hiddenCount: hiddenCount, beamFrom: beamFrom, button: button, cycle: cycle, isGear: isGear };
})(typeof window !== "undefined" ? window : globalThis);
