// v85 TTPC-87 ground loot filter. Data: data/pickup.json "ground" (ASHBOUND_DATA.pickup.ground); setting: settings[ground.setting] (default ground.default).
// Hidden drops stay in world.loots (saved, kept by zoneKeep) but are not drawn, named, tapped, offered by the Pick up button / E key, or counted by the door guard,
// so a hidden white under a rare never steals the pickup. Dimmed drops draw at the mode's alpha. beamFrom feeds ABPickup.beamBig.
// Hooks: index.html (_d draw + abLootIcon alpha, the loot draw loop, tap pick, Pick up button / E key, prompt, settings button + action), js/ab-pickup.js (beamBig, nearLoot, guardDoor).
(function (root) {
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { var p = D().pickup; return (p && p.ground && p.ground.enabled !== false) ? p.ground : null; }
  function st() { return root.ASHBOUND && ASHBOUND.state; }
  /* v94a: loot filter settings are per character (ABLeFilter.syncHero keeps the active hero's copy in state.settings) */
  function settings() { var F = root.ABLeFilter; if (F && F.syncHero) { try { F.syncHero(); } catch (e) {} } var s = st(); return (s && s.settings) || {}; }
  function key() { var c = cfg(); return (c && c.setting) || "groundFilter"; }
  /* v87b TTPC-97: 'Show <rarity> and up' (ground.min). settings[min.setting] is the lowest rank shown; the old presets map onto it. */
  function mcfg() { var c = cfg(); return (c && c.min && c.min.enabled !== false && Array.isArray(c.min.ladder)) ? c.min : null; }
  function ladder() { var m = mcfg(); return m ? m.ladder.slice() : []; }
  function rankName(id) { var R = (D().rarityTable && D().rarityTable.ranks) || (D().rarity && D().rarity.ranks) || []; var r = R.find(function (x) { return x.id === id; }); return r ? r.name : (id ? id.charAt(0).toUpperCase() + id.slice(1) : ""); }
  function minRank() {
    var m = mcfg(); if (!m) return null; var s = settings(), v = s[m.setting || "groundMin"];
    /* v94a: groundMin is the one source of truth. The old Ground preset (settings.groundFilter) only speaks when no groundMin was ever
       saved; before, a leftover preset (clean/all/strict) silently overrode a different groundMin, so the two settings could disagree. */
    if (v && m.ladder.indexOf(v) >= 0) return v;
    var old = s[key()]; if (old && m.presets && m.presets[old]) return m.presets[old];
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
  /* v88m: Uniques chip row — Show all / Ashen only / Class weapons only (data/pickup.json ground.uniqueKind). */
  function ukcfg() { var c = cfg(); return (c && c.uniqueKind && c.uniqueKind.enabled !== false) ? c.uniqueKind : null; }
  function uniqueKindOpts() { var k = ukcfg(); return k ? (k.options || ["all", "ashen", "classWeapon"]).slice() : []; }
  function uniqueKindMode() {
    var k = ukcfg(); if (!k) return "all"; var v = settings()[k.setting || "groundUniqueKind"], o = uniqueKindOpts();
    if (v && o.indexOf(v) >= 0) return v;
    return o.indexOf(k["default"]) >= 0 ? k["default"] : "all";
  }
  function uniqueKindLabel(v) {
    var k = ukcfg() || {};
    if (v === "ashen") return k.ashenLabel || "Ashen only";
    if (v === "classWeapon") return k.classWeaponLabel || "Class weapons only";
    return k.allLabel || "Show all";
  }
  function setUniqueKind(v, s) {
    var k = ukcfg(); if (!k || uniqueKindOpts().indexOf(v) < 0) return null; s = s || settings();
    s[k.setting || "groundUniqueKind"] = v;
    var t = v === "ashen" ? (k.toastAshen || "Showing only Ashen uniques.") : v === "classWeapon" ? (k.toastClassWeapon || "Showing only class weapons.") : (k.toastAll || "Showing every unique.");
    return { uniqueKind: v, toast: t };
  }
  function isUniqueIt(it) { return !!(it && (it.uniqueId || it.rarity === "unique")); }
  function uniqueKindHidden(it) {
    var k = ukcfg(); if (!k || !it) return false;
    var v = uniqueKindMode(); if (v === "all") return false;
    if (!isUniqueIt(it)) return false;
    var F = root.ABLeFilter || {};
    var ashen = F.isAshen ? F.isAshen(it) : !!(it.ashen);
    var cw = F.isClassWeapon ? F.isClassWeapon(it) : !!(it.classWeapon || it.superUnique);
    if (v === "ashen" && ashen) return false;
    if (v === "classWeapon" && cw) return false;
    if (spared(it) && v === "all") return false;
    if (cfg().ruleWins !== false && F.verdict) { var r = F.verdict(it); if (r && r.act && r.act !== "hide") return false; }
    return true;
  }
  /* r468 (Scott Jan 1 t2598u): 'Uniques & Sets only' (data/pickup.json ground.uniquesSetsOnly). */
  function uscfg() { var c = cfg(); return (c && c.uniquesSetsOnly && c.uniquesSetsOnly.enabled !== false) ? c.uniquesSetsOnly : null; }
  function uniquesSetsOnly() { var k = uscfg(); if (!k) return false; return settings()[k.setting || "groundUniquesSets"] === true; }
  function setUniquesSetsOnly(v, s) {
    var k = uscfg(); if (!k) return null; s = s || settings();
    var on = v === true || v === "1" || v === 1 || v === "on" || v === "only";
    s[k.setting || "groundUniquesSets"] = on;
    return { uniquesSetsOnly: on, toast: on ? (k.toastOn || "Showing only uniques and sets.") : (k.toastOff || "Showing drops by the rows above.") };
  }
  function isAshenItem(it) {
    if (!it) return false;
    if (it.ashen) return true;
    var F = root.ABLeFilter; if (F && F.isAshen) { try { return !!F.isAshen(it); } catch (e) {} }
    return typeof it.uniqueId === "string" && it.uniqueId.indexOf("ashen_") === 0;
  }
  function isClassItem(it) {
    if (!it) return false;
    if (it.classWeapon || it.superUnique) return true;
    var F = root.ABLeFilter; if (F && F.isClassWeapon) { try { return !!F.isClassWeapon(it); } catch (e) {} }
    return false;
  }
  function usOnlyHides(it) {
    if (!uniquesSetsOnly() || !it) return false;
    var r = it.rarity;
    if (r === "rune" || r === "gem") return false;
    if (it.quest || it.questItem || r === "quest") return false;
    if (it.uniqueId || r === "unique" || it.setId || it.setItemId || r === "set") return false;
    if (isAshenItem(it) || isClassItem(it)) return false;
    return true;
  }
  function hidden(it) {
    if (it && it.item) it = it.item;
    /* v94a: any Loot Filter 'Hide' rule (top rule wins) hides the drop itself, not just its name: no icon, label, tap, Pick up / E, door guard */
    if (it && it.rarity !== "gold" && root.ABLeFilter && ABLeFilter.ruleHides && ABLeFilter.ruleHides(it)) return true;
    if (it && root.ABLeFilter && ABLeFilter.kindHides && ABLeFilter.kindHides(it)) return true; /* v88a: Loot Filter 'Hide' on Kind Unique / Ashen unique */
    if (it && uniqueKindHidden(it)) return true;
    if (it && usOnlyHides(it)) return true; /* r468 */
    if (it && it.charm && ccfg()) return charmHidden(it);
    var m = mode(); if (!m || !it || !(m.hide || []).length) return false;
    if (cfg().gearOnly !== false && !isGear(it)) return false;
    if (spared(it)) return false;
    if (m.hide.indexOf(rankOf(it)) < 0) return false;
    /* r468 (Scott Jan 1 t2603u): Ashens always show on the ground regardless of the Show-and-up minimum. */
    if (isAshenItem(it)) return false;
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
  /* ---------- v88f drop placement: floor the player can reach, never a wall (data/pickup.json ground.dropPlace) ---------- */
  function pcfg() { var c = cfg(); return (c && c.dropPlace && c.dropPlace.enabled !== false) ? c.dropPlace : null; }
  var reachCache = null;
  function reachSet(s, solid, c) {
    var w = s.world, p = s.player, key = (w.uid || w.id || w.kind) + ":" + Math.floor(p.x * 2) + ":" + Math.floor(p.y * 2), t = s.time || 0;
    if (reachCache && reachCache.key === key && t - reachCache.t < 0.6 && t >= reachCache.t) return reachCache.set;
    var cs = c.cell || 0.5, rr = c.reachRange || 16, pc = c.playerClear || 0.3, set = Object.create(null), q = [], n = 0, lim = c.cells || 7000;
    function cx(v) { return Math.floor(v / cs); }
    var sx = cx(p.x), sy = cx(p.y);
    if (solid(sx * cs + cs / 2, sy * cs + cs / 2, pc)) {   /* the player stands against a wall: start from the nearest free cell */
      var f = null; for (var rg = 1; rg < 5 && !f; rg++) for (var dy = -rg; dy <= rg && !f; dy++) for (var dx = -rg; dx <= rg && !f; dx++) if (!solid((sx + dx) * cs + cs / 2, (sy + dy) * cs + cs / 2, pc)) f = [sx + dx, sy + dy];
      if (!f) { reachCache = { key: key, t: t, set: set }; return set; } sx = f[0]; sy = f[1];
    }
    set[sx + "," + sy] = 1; q.push([sx, sy]);
    var nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (var h = 0; h < q.length && n < lim; h++) {
      var cur = q[h];
      for (var k = 0; k < 8; k++) {
        var nx = cur[0] + nb[k][0], ny = cur[1] + nb[k][1], id = nx + "," + ny;
        if (set[id]) continue;
        var wx = nx * cs + cs / 2, wy = ny * cs + cs / 2;
        if (Math.abs(wx - p.x) > rr || Math.abs(wy - p.y) > rr) continue;
        if (solid(wx, wy, pc)) continue;
        if (k > 3 && (solid(cur[0] * cs + cs / 2 + nb[k][0] * cs, cur[1] * cs + cs / 2, pc) || solid(cur[0] * cs + cs / 2, cur[1] * cs + cs / 2 + nb[k][1] * cs, pc))) continue;   /* no cutting a corner */
        set[id] = 1; q.push([nx, ny]); n++;
      }
    }
    reachCache = { key: key, t: t, set: set }; return set;
  }
  function reachable(set, c, x, y) { var cs = c.cell || 0.5; return !!set[Math.floor(x / cs) + "," + Math.floor(y / cs)]; }
  /* the point near (x, y) where a drop is placed; solid(x, y, r) = true when a circle of radius r overlaps a wall / pillar / building / npc */
  function place(s, x, y, solid) {
    var c = pcfg(); if (!c || !s || !s.world || !s.player || typeof solid !== "function") return null;
    var set = reachSet(s, solid, c), pr = Math.hypot(x - s.player.x, y - s.player.y);
    function okAt(px, py, r) { return !solid(px, py, r) && (pr > (c.reachRange || 16) - 1 || reachable(set, c, px, py)); }
    if (okAt(x, y, c.clear)) return { x: x, y: y };
    var step = c.step || 0.35, maxR = c.maxRadius || 9, best = null;
    for (var pass = 0; pass < 2 && !best; pass++) {
      var r = pass ? c.minClear : c.clear;
      for (var rad = step; rad <= maxR && !best; rad += step) {
        var n = Math.max(8, Math.round(rad * 8)), start = ((rad * 7.3) % 1) * Math.PI * 2;
        for (var i = 0; i < n; i++) { var a = start + i / n * Math.PI * 2, px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad; if (okAt(px, py, r)) { best = { x: px, y: py }; break; } }
      }
    }
    if (best) return best;
    return { x: s.player.x, y: s.player.y };   /* nothing found in range: at the player's feet */
  }
  /* drops already on the ground (saved from an older build, or pushed by another path): move any that sit in a wall or cannot be reached, once */
  var fixed = (typeof WeakSet !== "undefined") ? new WeakSet() : null, lastScan = -1e9, lastWorld = null;
  function fixLoots(s, solid) {
    var c = pcfg(); if (!c || !s || !s.world || !s.player || !s.world.loots || !fixed) return 0;
    var t = s.time || 0; if (s.world !== lastWorld) { lastWorld = s.world; lastScan = -1e9; }
    if (t - lastScan < (c.checkSec || 1.2) && t >= lastScan) return 0; lastScan = t;
    var p = s.player, rg = c.scanRange || 14, moved = 0, set = null;
    s.world.loots.forEach(function (l) {
      if (!l || fixed.has(l)) return;
      if (Math.abs(l.x - p.x) > rg || Math.abs(l.y - p.y) > rg) return;
      fixed.add(l);
      set = set || reachSet(s, solid, c);
      if (!solid(l.x, l.y, c.minClear) && reachable(set, c, l.x, l.y)) return;
      var q = place(s, l.x, l.y, solid); if (q) { l.x = q.x; l.y = q.y; moved++; }
    });
    return moved;
  }
  root.ABGround = { usOnlyCfg: uscfg, uniquesSetsOnly: uniquesSetsOnly, setUniquesSetsOnly: setUniquesSetsOnly, isAshenItem: isAshenItem, place: place, fixLoots: fixLoots, cfg: cfg, mode: mode, modeId: modeId, minCfg: mcfg, ladder: ladder, minRank: minRank, setMin: setMin, rankName: rankName, hidden: hidden, charmCfg: ccfg, charmOpts: charmOpts, charmMode: charmMode, setCharms: setCharms, charmLabel: charmLabel, charmHidden: charmHidden, uniqueKindCfg: ukcfg, uniqueKindOpts: uniqueKindOpts, uniqueKindMode: uniqueKindMode, setUniqueKind: setUniqueKind, uniqueKindLabel: uniqueKindLabel, uniqueKindHidden: uniqueKindHidden, dim: dim, vis: vis, hiddenCount: hiddenCount, beamFrom: beamFrom, button: button, cycle: cycle, isGear: isGear };
})(typeof window !== "undefined" ? window : globalThis);
