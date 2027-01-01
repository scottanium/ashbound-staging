/* Ashbound STAGING-ONLY Test Tools. Loaded by index.html only when ASHBOUND_CONFIG.STAGING === true, and this file does nothing
   unless that is true AND the game handed over its bridge AND data/forge.json testKit.enabled is true. The live build never loads it. When the kit is off, the menu button, vendor, Test Grounds and What's new list are unreachable.
   Panel: Menu > TEST tools. Spawn items (base / rarity / unique / Ashen / set / class weapon / runeword / rune / gem / flask / charm, item level, sockets),
   set the hero's level, add points and gold, ignore level and stat requirements, jump to any zone.
   Also spawn 1/5/10 random maxed uniques raised to Mythical (top upgrade tier; no separate awakened flag) or random maxed set pieces (including Mythical). Also spawn a random maxed Mythical normal item (no unique or set). */
(function () {
  "use strict";
  var C = self.ASHBOUND_CONFIG, B = self.ABSTG_BRIDGE;
  if (!C || C.STAGING !== true || !B) return;
  var S = { kind: "gear", base: "", rarity: "rare", spawnRarity: "mythical", ilvl: 20, sockets: 0, unique: "", set: "", word: "", rune: "", gem: "", flask: "life", charm: "small", count: 1, mythCount: 1, lvl: 30, pts: 5, gold: 1000, zone: "", msg: "" };
  self.ABSTG_IGNORE = false;
  var KINDS = [["gear", "Base item"], ["unique", "Unique"], ["ashen", "Ashen unique"], ["classWeapon", "Class weapon"], ["set", "Set item"], ["runeword", "Runeword"], ["rune", "Rune"], ["gem", "Gem"], ["flask", "Flask"], ["uflask", "Unique flask"], ["charm", "Charm"]];
  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function opts(list, cur, val, lab) { return list.map(function (x) { var v = val(x); return '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? " selected" : "") + ">" + esc(lab(x)) + "</option>"; }).join(""); }
  function sel(key, list, val, lab) { if (!S[key] && list.length) S[key] = val(list[0]); return '<select class="tt-in" data-tt="' + key + '">' + opts(list, S[key], val, lab) + "</select>"; }
  function num(key, min, max) { return '<input class="tt-in tt-num" data-tt="' + key + '" type="number" inputmode="numeric" min="' + min + '" max="' + max + '" value="' + esc(S[key]) + '">'; }
  function row(label, ctl) { return '<label class="tt-row"><span>' + esc(label) + "</span>" + ctl + "</label>"; }
  function bases() { return B.bases.slice().sort(function (a, b) { return (a.slot || "").localeCompare(b.slot || "") || a.ilvl - b.ilvl || a.name.localeCompare(b.name); }); }
  function spawnCfg() { var f = ((self.ASHBOUND_DATA || {}).forge || {}).testKit; return (f && f.spawn) || { rarities: ["epic", "legendary", "fabled", "mythical"], defaultRarity: "mythical" }; }
  function spawnRarities() {
    var ids = spawnCfg().rarities || ["epic", "legendary", "fabled", "mythical"], R = ((self.ASHBOUND_DATA || {}).rarityTable || (self.ASHBOUND_DATA || {}).rarity || {}).ranks || [];
    return ids.map(function (id) { var r = R.find(function (x) { return x.id === id; }); return [id, r ? r.name : id.charAt(0).toUpperCase() + id.slice(1)]; });
  }
  function isAshenDef(u) { return !!(u && (u.ashen || (u.id && String(u.id).indexOf("ashen_") === 0))); }
  function isClassWeaponDef(u) { return !!(u && (u.classWeapon || u.superUnique)); }
  function sortUniques(list) { return (list || []).slice().sort(function (a, b) { return a.name.localeCompare(b.name); }); }
  function uflaskList() { return self.ABFlaskSlot && ABFlaskSlot.defs ? ABFlaskSlot.defs() : []; }
  function uniqueList() { return sortUniques(B.uniques); }
  function ashenList() { return sortUniques((B.uniques || []).filter(isAshenDef)); }
  function classWeaponList() { return sortUniques((B.uniques || []).filter(isClassWeaponDef)); }
  function spawnRarityRow() {
    if (!S.spawnRarity) S.spawnRarity = spawnCfg().defaultRarity || "mythical";
    return row("Rarity", sel("spawnRarity", spawnRarities(), function (x) { return x[0]; }, function (x) { return x[1]; }));
  }
  function kitOn() { return !!(self.ABTestKit && ABTestKit.on && ABTestKit.on()); }
  function render() {
    self.ABRiftPick && ABRiftPick.trackFields && ABRiftPick.trackFields("tools", S, ["kind", "base", "rarity", "spawnRarity", "ilvl", "sockets", "unique", "set", "word", "rune", "gem", "flask", "charm", "count", "mythCount", "lvl", "pts", "gold", "zone"]);
    if (!kitOn()) return '<p class="small">The test kit is off.</p>';
    var o = B.o, p = o.player, h = [];
    if (!p) return '<p class="small">Start a hero first.</p>';
    if (self.ABTestKit && ABTestKit.toolsHtml) h.push(ABTestKit.toolsHtml());
    h.push('<div class="tt"><p class="small tt-note">STAGING test tools. Not in the live game.' + (S.msg ? ' <strong class="good">' + esc(S.msg) + "</strong>" : "") + "</p>");
    h.push("<section class=\"tt-card\"><h3>Spawn item</h3>");
    h.push(row("Type", sel("kind", KINDS, function (x) { return x[0]; }, function (x) { return x[1]; })));
    if (S.kind === "gear") {
      h.push(row("Base", sel("base", bases(), function (b) { return b.id; }, function (b) { return b.name + " \u00b7 " + b.slot + " \u00b7 il" + b.ilvl; })));
      h.push(row("Rarity", sel("rarity", [["common", "Common"], ["magic", "Magic"], ["rare", "Rare"]], function (x) { return x[0]; }, function (x) { return x[1]; })));
      h.push(row("Item level", num("ilvl", 1, 80))); h.push(row("Sockets", num("sockets", 0, 6)));
    } else if (S.kind === "unique" || S.kind === "ashen" || S.kind === "classWeapon") {
      var ulist = S.kind === "ashen" ? ashenList() : S.kind === "classWeapon" ? classWeaponList() : uniqueList();
      var lab = S.kind === "ashen" ? "Ashen unique" : S.kind === "classWeapon" ? "Class weapon" : "Unique";
      if (ulist.length) {
        h.push(row(lab, sel("unique", ulist, function (u) { return u.id; }, function (u) { return u.name + " \u00b7 lvl " + u.qlvl; })));
        h.push(spawnRarityRow());
        h.push(row("Item level", num("ilvl", 1, 80)));
        h.push(row("Sockets", num("sockets", 0, 6)));
      } else {
        h.push('<p class="small muted">No ' + esc(lab.toLowerCase()) + "s in the game yet. The list will fill when they land.</p>");
      }
    } else if (S.kind === "set") {
      h.push(row("Set item", sel("set", B.sets.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }), function (u) { return u.id; }, function (u) { return u.name + " \u00b7 " + u.setId; })));
      h.push(spawnRarityRow());
      h.push(row("Item level", num("ilvl", 1, 80)));
    } else if (S.kind === "runeword") {
      h.push(row("Runeword", sel("word", B.words, function (w) { return w.id; }, function (w) { return w.name + " (" + w.runes.map(function (r) { return (B.rune(r) || {}).name || r; }).join("+") + ")"; })));
    } else if (S.kind === "rune") {
      h.push(row("Rune", sel("rune", B.runes, function (r) { return r.id; }, function (r) { return r.name + " \u00b7 tier " + r.tier; })));
    } else if (S.kind === "gem") {
      h.push(row("Gem", sel("gem", B.gems, function (g) { return g.id; }, function (g) { return g.name; })));
    } else if (S.kind === "flask") {
      h.push(row("Flask", sel("flask", [["life", "Life"], ["mana", "Focus"]], function (x) { return x[0]; }, function (x) { return x[1]; }))); h.push(row("Item level", num("ilvl", 1, 80)));
    } else if (S.kind === "uflask") { // v93m unique flasks (data/flasks.json)
      h.push(row("Unique flask", sel("uflask", uflaskList(), function (x) { return x.id; }, function (x) { return x.name + " \u00b7 lvl " + x.qlvl; })));
    } else if (S.kind === "charm") {
      h.push(row("Charm size", sel("charm", B.charmSizes, function (c) { return c.id; }, function (c) { return c.word + " (" + c.w + "x" + c.h + ")"; }))); h.push(row("Item level", num("ilvl", 1, 80)));
    }
    h.push(row("How many", num("count", 1, 20)));
    h.push('<div class="row"><button class="btn primary" data-act="tt-add">Add to pack</button><button class="btn" data-act="tt-equip">Add and equip</button></div></section>');
    h.push('<section class="tt-card"><h3>Spawn maxed</h3>');
    h.push('<p class="small muted">Random Ashen unique or set piece with best base defense, full sockets, and top legal rank. Sets can now be Mythical (same as a natural Mythical set drop). There is no separate awakened flag.</p>');
    h.push('<div class="row tt-counts">' + [1, 5, 10].map(function (n) {
      return '<button class="btn' + (S.mythCount === n ? " primary" : "") + '" data-act="tt-mc" data-n="' + n + '">' + n + "</button>";
    }).join("") + "</div>");
    h.push('<button class="btn primary" data-act="tt-mythic">Spawn random maxed Mythical Ashen unique</button>');
    h.push('<button class="btn primary" data-act="tt-setmax">Spawn random maxed set piece</button>');
    h.push('<button class="btn primary" data-act="tt-normyth">Spawn random maxed Mythical normal item</button>');
    h.push('<button class="btn" data-act="tt-alluniques">Spawn every Ashen unique (Mythical)</button>');
    var AR = arCfg();
    if (AR && (AR.label || AR.act)) {
      h.push('<button class="btn" data-act="' + esc(AR.act || "tt-allwords") + '">' + esc(AR.label) + "</button>");
      if (AR.help) h.push('<p class="small muted">' + esc(AR.help) + "</p>");
    }
    h.push("</section>");
    /* v94c N-ForgeCharmReroll (Scott t2066u/t2068u): quick charm reroller for staging playtests. */
    var chN = ttCharms(p), dust = (p.craftMats && p.craftMats.charm_dust) || 0;
    h.push('<section class="tt-card" data-tt-charms="1"><h3>Charms</h3>');
    h.push('<p class="small muted">Reroll keeps each charm\'s size, rarity, item level and spot (free here). Charm Dust: ' + dust + ' \u00b7 charms: ' + chN.pouch.length + ' in pouch, ' + chN.bag.length + ' in pack.</p>');
    h.push('<div class="row"><button class="btn" data-act="tt-charmdust">+100 Charm Dust</button><button class="btn" data-act="tt-rerollpouch">Reroll pouch charms</button></div>');
    h.push('<button class="btn" data-act="tt-rerollbag">Reroll pack charms</button>');
    /* v94c N-TestToolsAllRunes (Scott t2072u): 20 of every rune, stowed in Makings so the pack never floods. */
    h.push('<button class="btn" data-act="tt-allrunes">+20 All Runes</button></section>');
    h.push('<section class="tt-card"><h3>Hero</h3>');
    h.push(row("Level (now " + p.level + (p.paragonLevel ? ", P" + p.paragonLevel : "") + ")", num("lvl", 1, B.maxLevel))); h.push('<button class="btn" data-act="tt-level">Set level now</button>');
    h.push('<div class="row"><button class="btn" data-act="tt-level50">Set level 50</button><button class="btn" data-act="tt-paragon10">+10 Paragon</button></div>');
    h.push(row("Points", num("pts", 1, 500)));
    h.push('<div class="row"><button class="btn" data-act="tt-stat">+ stat points</button><button class="btn" data-act="tt-skill">+ skill points</button></div>');
    h.push(row("Gold", num("gold", 1, 9999999))); h.push('<button class="btn" data-act="tt-gold">+ gold</button>');
    h.push('<div class="row"><button class="btn" data-act="tt-heal">Full heal</button><button class="btn" data-act="tt-kill">Kill all here</button></div></section>');
    h.push('<section class="tt-card"><h3>Consume slot</h3>');
    h.push('<p class="small muted">STAGING helpers for awakening playtests. Gear now awakens automatically. Sleep still requires consume +20 unless you force it in a test.</p>');
    h.push('');
    h.push('<button class="btn primary" data-act="tt-unlockconsume">Unlock consume slot</button>');
    h.push('<div class="row tt-counts">' + [0, 5, 10, 15, 20].map(function (n) {
      return '<button class="btn" data-act="tt-clevel" data-n="' + n + '">+' + n + "</button>";
    }).join("") + "</div></section>");
    h.push('<section class="tt-card"><h3>Rules</h3><button class="btn ' + (self.ABSTG_IGNORE ? "primary" : "") + '" data-act="tt-ign">Ignore level &amp; stat requirements: ' + (self.ABSTG_IGNORE ? "ON" : "off") + "</button>");
    h.push('<p class="small muted">Equip any item and learn any skill whatever your level, Strength or Dexterity. Skills still cost a point.</p></section>');
    h.push('<section class="tt-card"><h3>Go to zone</h3>');
    h.push(row("Zone", sel("zone", B.zones, function (z) { return z.id; }, function (z) { return "Act " + z.act + " \u00b7 " + z.name + (z.kind === "town" ? " (town)" : ""); })));
    h.push('<button class="btn" data-act="tt-tp">Go</button></section>');
    h.push('<button class="btn" data-act="panel" data-panel="menu">Back to Menu</button></div>');
    return h.join("");
  }
  /* v94c N-ForgeCharmReroll: reroll charms in place with the game's charm roller, rarity pinned. */
  function ttCharms(p) {
    return { pouch: ((p.charms && p.charms.items) || []).filter(function (x) { return x && x.charm; }), bag: ((p.inventory && p.inventory.items) || []).filter(function (x) { return x && x.charm; }) };
  }
  function ttRerollCharm(it) {
    if (!self.ABCharms || !ABCharms.roll) return false;
    var ilvl = Math.max(1, it.ilvl || 1), rar = it.tier || it.rarity || "magic", size = it.charmSize, w = it.w, h = it.h;
    ABCharms.roll(it, ilvl, Math.random, null, rar);
    it.ilvl = ilvl; it.rarity = rar; it.tier = rar; if (size) it.charmSize = size; if (w) it.w = w; if (h) it.h = h;
    return true;
  }
  /* v94c N-TestToolsAllRunes: add n of every rune to the stowed Makings counts (player.mats["rune:<id>"]),
     keeping one prototype per rune (player.matsProto) so tapping a count puts a real rune back in the pack. */
  function ttAllRunes(p, n) {
    var runes = B.runes || [], added = 0, i, r, it, k;
    if (!p.mats || typeof p.mats !== "object") p.mats = {};
    if (!p.matsProto || typeof p.matsProto !== "object") p.matsProto = {};
    for (i = 0; i < runes.length; i++) {
      r = runes[i]; if (!r || !r.id) continue;
      k = "rune:" + r.id;
      if (!p.matsProto[k] && B.Oe) { it = B.Oe(r.id); if (it) { delete it.uid; delete it.x; delete it.y; p.matsProto[k] = it; } }
      p.mats[k] = (p.mats[k] || 0) + n; added++;
    }
    /* TTPC-311: one summary toast. Owning every rune completes every runeword set, and the runeword scan
       (js/ab-runes.js, every 2 s) would toast "You hold every rune for <word>" once per runeword. Mark those
       first-set notices as seen so the button only shows its own "+20 of every rune" toast. */
    try {
      var ws = (self.ASHBOUND_DATA && ASHBOUND_DATA.runewords) || [];
      p.progress = p.progress || {}; var seen = p.progress.rwSetSeen = p.progress.rwSetSeen || {};
      for (i = 0; i < ws.length; i++) if (ws[i] && ws[i].id) seen[ws[i].id] = 1;
    } catch (err) {}
    return added;
  }
  function give(item) { return B.q(B.o.player.inventory, item) || B.q(B.o.player.stash, item); }
  function arCfg() { var f = ((self.ASHBOUND_DATA || {}).forge || {}).testKit; return (f && f.allRunewords) || {}; }
  function closeItemBox() { var o = B.o; if (o && o.ui) o.ui.selected = null; }
  function wordRank(w) {
    var cap = ((((self.ASHBOUND_DATA || {}).power || {}).runewords) || {}).normalRankCap || "fabled";
    return (w && (w.elder || (self.ABRunes && ABRunes.isElder && ABRunes.isElder(w.id)))) ? "mythical" : cap;
  }
  function topWordIlvl() { var c = arCfg(); if (c.ilvl) return Math.max(1, c.ilvl | 0); var u = ubuild(); return Math.max(1, (u && u.ilvl) || 80); }
  function bestBase(slot, need) {
    var list = (B.bases || []).filter(function (b) { return !b.uniqueOnly && b.slot === slot && (b.maxSockets || 0) >= need; });
    if (!list.length) return null;
    list.sort(function (a, b) { return (b.ilvl || 0) - (a.ilvl || 0) || (b.maxSockets || 0) - (a.maxSockets || 0) || String(a.id).localeCompare(String(b.id)); });
    return list[0];
  }
  function applyWordRank(it, rank) {
    if (!it || !rank) return it;
    if (self.ABForge && ABForge.famApplyRank) ABForge.famApplyRank(it, rank, null, Math.random, { drop: true });
    else { it.tier = rank; }
    return it;
  }
  function makeWordItem(w, slot) {
    if (!w || !slot) return null;
    var need = (w.runes || []).length, b = bestBase(slot, need), il = topWordIlvl(), rank = wordRank(w), it;
    if (!b) return null;
    it = B.le ? B.le(il, 0, Math.random, { baseId: b.id, rarity: "rare" }) : (B._e ? B._e(b.id) : null);
    if (!it) return null;
    it.ilvl = Math.max(it.ilvl || 1, il, b.ilvl || 1);
    if (B.rn) B.rn(it, need);
    (w.runes || []).forEach(function (r) { if (B.on && B.Oe) B.on(it, B.Oe(r)); });
    it.identified = true;
    if (w.elder) it.elderWord = true;
    applyWordRank(it, rank);
    if (self.ABAwaken && ABAwaken.testMax && ABAwaken.eligible && ABAwaken.eligible(it) && B.o && B.o.player) ABAwaken.testMax(B.o.player, it);
    return it;
  }
  function giveOverflow(item) {
    var p = B.o.player, L = self.ABLeData, tabs, i, cfg, name, found;
    if (B.q(p.inventory, item)) return "bag";
    tabs = (L && L.ensureTabs) ? (L.tabs(p) || []) : (p.stash ? [p.stash] : []);
    for (i = 0; i < tabs.length; i++) { if (tabs[i] && B.q(tabs[i], item)) return "stash"; }
    cfg = arCfg().stashTab || {};
    name = cfg.name;
    if (!name) return null;
    found = null;
    for (i = 0; i < tabs.length; i++) { if (tabs[i] && tabs[i].name === name) { found = tabs[i]; break; } }
    if (!found && L && L.addTab && L.canBuy && L.canBuy(p)) {
      found = L.addTab(p, cfg.cat || "stash", { name: name, bought: cfg.bought === false ? false : cfg.bought });
    }
    if (found && B.q(found, item)) return "stash";
    return null;
  }
  function spawnAllRunewords() {
    var words = B.words || [], want = 0, bag = 0, stash = 0, skip = 0, list = [], i, w, slots, s, it, where, c, n, msg;
    closeItemBox();
    for (i = 0; i < words.length; i++) {
      w = words[i];
      slots = (w.slots && w.slots.length) ? w.slots : [];
      for (s = 0; s < slots.length; s++) {
        want++;
        it = makeWordItem(w, slots[s]);
        if (!it) { skip++; continue; }
        where = giveOverflow(it);
        if (where === "bag") bag++;
        else if (where === "stash") stash++;
        else skip++;
        if (where) list.push({ id: w.id, name: w.name || it.name, slot: slots[s], baseId: it.baseId, base: ((baseOf(it) || {}).name) || it.baseId, ilvl: it.ilvl, rarity: it.rarity, tier: it.tier || it.rarity, runeword: it.runeword, elder: !!w.elder, awaken: it.awaken && it.awaken.stage });
      }
    }
    self.ABSTG_LAST_WORDS = list;
    c = arCfg(); n = bag + stash;
    if (!n) msg = c.toastNone || "";
    else if (skip) msg = String(c.toastFull || "").replace(/\{n\}/g, n).replace(/\{want\}/g, want).replace(/\{skip\}/g, skip).replace(/\{bag\}/g, bag).replace(/\{stash\}/g, stash);
    else msg = String(c.toast || "").replace(/\{n\}/g, n).replace(/\{bag\}/g, bag).replace(/\{stash\}/g, stash).replace(/\{want\}/g, want);
    say(msg);
    B.se(); B.refresh();
    return list;
  }
  function baseOf(it) {
    var id = it && it.baseId;
    for (var i = 0; i < B.bases.length; i++) if (B.bases[i].id === id) return B.bases[i];
    return null;
  }
  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
  function ashenUniques() {
    if (self.ABAshen && ABAshen.ashenOnly) return ABAshen.ashenOnly();
    var list = (B.uniques || []).filter(function (u) { return u && (u.ashen || (u.id && String(u.id).indexOf("ashen_") === 0)); });
    return list;
  }

  /* v88f (Scott pt982u): uniques are built through the SAME path as a real drop (base roll, es(), ABForge.uniqueDrop: capstone, Ashen fill, line lift),
     at the item level and rank in data/forge.json testKit.uniqueBuild, so a generated unique has the lines, effect and capstone of a dropped one. */
  function ubuild() { var f = ((self.ASHBOUND_DATA || {}).forge || {}).testKit; return (f && f.uniqueBuild) || { ilvl: 54, tier: "mythical" }; }
  function buildUnique(id, il, tier) {
    var u = ubuild(), want = tier === undefined ? (S.spawnRarity || u.tier || spawnCfg().defaultRarity || "mythical") : tier;
    var d = B.dropUnique ? B.dropUnique(id, Math.max(il || 0, u.ilvl || 0, S.ilvl || 0), want) : null;
    return d || B.Lt(id);
  }
  function rankId(id) {
    var R = ((self.ASHBOUND_DATA || {}).rarityTable || (self.ASHBOUND_DATA || {}).rarity || {}).ranks || [], i;
    for (i = 0; i < R.length; i++) if (R[i].id === id) return R[i].rank || 0;
    return 0;
  }
  function applySetRank(it, tier, rng) {
    var r = applySetRankCore(it, tier, rng);
    /* v94c N-UniqueSetTemper: the picker can change the rank after the maker stamped Temper; restamp an untouched piece for its final rank */
    if (r && self.ABLeData && ABLeData.restampFamTemper) ABLeData.restampFamTemper(r);
    return r;
  }
  function applySetRankCore(it, tier, rng) {
    if (!it || !tier) return it;
    rng = rng || Math.random;
    it.spawnTier = tier;
    var cur = (self.ABCraft && ABCraft.displayId && ABCraft.displayId(it)) || it.tier || "epic";
    if (tier === "mythical" && self.ABForge && ABForge.famApplyRank && !it.forgeRank) {
      ABForge.famApplyRank(it, "mythical", null, rng, { drop: true });
      return it;
    }
    if (rankId(tier) > rankId(cur) && self.ABForge && ABForge.famApplyRank) {
      ABForge.famApplyRank(it, tier, null, rng, { drop: true });
      return it;
    }
    if (cur !== tier) { it.tier = tier; if (it.tierRoll && it.tierRoll.from === tier) delete it.tierRoll; }
    if (self.ABLootPick && ABLootPick.rollSetAffixes) ABLootPick.rollSetAffixes(it, rng);
    if (self.ABForge && ABForge.setLift) ABForge.setLift(it, true);
    return it;
  }
  function maxOut(it) {
    var b = baseOf(it);
    if (b) {
      if (b.defense) it.defense = Array.isArray(b.defense) ? b.defense[b.defense.length - 1] : b.defense;
      if (b.maxSockets) B.rn(it, b.maxSockets);
      it.ilvl = Math.max(it.ilvl || 1, b.ilvl || 1, 80);
    } else it.ilvl = Math.max(it.ilvl || 1, 80);
    it.tier = "mythical";
    it.identified = true;
    if (self.ABCraft && ABCraft.enforceTierCap) ABCraft.enforceTierCap(it);
    if (self.ABCraft && ABCraft.scaleUnique) ABCraft.scaleUnique(it);
    return it;
  }
  function makeSet(def, il, tier) {
    if (!def) return null;
    var it = B._e(def.baseId), want = tier === undefined ? (S.spawnRarity || spawnCfg().defaultRarity || "mythical") : tier;
    if (!it) return null;
    if (it.uniqueId || it.rarity === "unique") return null;
    it.ilvl = Math.max(it.ilvl || 1, il || S.ilvl || 1);
    if (!B.Ho(it, def)) return null; /* no ctx: do not randomly roll a drop rank; the picker chooses it */
    it.identified = true;
    return applySetRank(it, want);
  }
  function spawnMaxed(kind, n) {
    var out = [], i, it, def;
    n = Math.max(1, Math.min(10, n | 0));
    for (i = 0; i < n; i++) {
      it = null;
      if (kind === "mythic") { def = pick(ashenUniques().length ? ashenUniques() : B.uniques); it = def ? buildUnique(def.id) : null; }
      else if (kind === "set") { def = pick(B.sets); it = makeSet(def); }
      else {
        def = pick(B.bases.filter(function (b) { return !b.uniqueOnly; }));
        it = def ? B._e(def.id) : null;
        if (it && (it.uniqueId || it.setId || it.setItemId || it.rarity === "unique" || it.rarity === "set")) it = null;
        if (it) { it.rarity = "mythical"; it.uniqueId = null; it.setId = null; it.setItemId = null; }
      }
      if (it) out.push(kind === "mythic" ? (it.identified = true, it) : maxOut(it));
    }
    return out;
  }
  function make() {
    var n = [], k = S.kind, p = B.o.player, il = Math.max(1, Math.min(80, S.ilvl | 0)), so = Math.max(0, Math.min(6, S.sockets | 0));
    for (var i = 0; i < Math.max(1, Math.min(20, S.count | 0)); i++) {
      var it = null;
      if (k === "gear") { it = B.le(il, 0, Math.random, { baseId: S.base, rarity: S.rarity }); if (so) B.rn(it, so); }
      else if (k === "unique" || k === "ashen" || k === "classWeapon") { it = buildUnique(S.unique, il, S.spawnRarity); if (it && so) B.rn(it, so); }
      else if (k === "set") { var si = B.sets.find(function (x) { return x.id === S.set; }); it = makeSet(si, il, S.spawnRarity); }
      else if (k === "runeword") {
        var w = B.words.find(function (x) { return x.id === S.word; }), bs = B.bases.filter(function (b) { return w.slots.indexOf(b.slot) >= 0 && (b.maxSockets || 0) >= w.runes.length; }).sort(function (a, b) { return a.ilvl - b.ilvl; });
        var pick = bs.find(function (b) { return b.id === S.base; }) || bs[0]; if (!pick) return n;
        it = B._e(pick.id); B.rn(it, w.runes.length); w.runes.forEach(function (r) { B.on(it, B.Oe(r)); });
      }
      else if (k === "rune") it = B.Oe(S.rune);
      else if (k === "gem") it = B.Tt(S.gem);
      else if (k === "flask") it = B.be(S.flask, il);
      else if (k === "uflask") it = self.ABFlaskSlot ? ABFlaskSlot.make(S.uflask || (uflaskList()[0] || {}).id) : null;
      else if (k === "charm") it = B.la(null, S.charm, Math.random, { ilvl: il });
      if (it) { it.identified = true; n.push(it); }
    }
    return n;
  }
  function say(m) { S.msg = m; B.toast(m, "good"); }
  // v84m1: Menu > "Go to Reed Marsh (test)". Label, zone, toast and level clamp live in data/zonegfx.json stagingTest.
  function tcfg() { var Z = self.ABZoneGfx && self.ABZoneGfx.cfg && self.ABZoneGfx.cfg(); return (Z && Z.stagingTest) || null; }
  function menuButton() {
    if (!kitOn()) return "";
    var extra = (self.ABTestKit && ABTestKit.menuButtons) ? ABTestKit.menuButtons() : "";
    if (!self.ASHBOUND_CONFIG || self.ASHBOUND_CONFIG.STAGING !== true || !B.o.player) return extra;
    /* v94b N-FilterTab (Scott Dec 21, t1957u): the "Go to Reed Marsh (test)" button is gone; the Loot Filter button takes its spot
       (index.html menu drops its lower Loot Filter button on staging while the test kit is on). zoneTest stays for old callers. */
    return extra + lootFilterButton();
  }
  function lootFilterButton() {
    try { return (self.ABLeFilter && ABLeFilter.button) ? ABLeFilter.button() : ""; } catch (e) { return ""; }
  }
  function zoneTest(p) {
    var T = tcfg(), id = T && T.zone, z = id && B.zones.find(function (x) { return x.id === id; });
    if (!z || !self.ABZones || !self.ABZones._go) return say("Zone test is not available.");
    var old = z.mlvl, C2 = T.clamp || {}, lo = old ? old[0] : 1, hi = old ? old[1] : 1;
    if (C2.enabled !== false && old) {
      var cap = Math.max(1, (p.level || 1) + (C2.above || 0));
      if (cap < old[1]) { hi = cap; lo = Math.max(1, Math.min(old[0], cap - (C2.span || 0))); z.mlvl = [lo, hi]; }
    }
    try { self.ABZones._go(id); } finally { z.mlvl = old; }
    say(String(T.toast || "").replace("{lo}", lo).replace("{hi}", hi));
  }
  function act(e, t) {
    if (!kitOn()) return;
    if (self.ABTestKit && ABTestKit.act && ABTestKit.act(e, t)) { B.refresh(); return; }
    var o = B.o, p = o.player; if (!p) return;
    if (e === "tt-zonetest") { zoneTest(p); return; }
    if (e === "tt-add" || e === "tt-equip") {
      if ((S.kind === "classWeapon" && !classWeaponList().length) || (S.kind === "ashen" && !ashenList().length) || (S.kind === "unique" && !S.unique)) {
        say(S.kind === "classWeapon" ? "No class weapons in the game yet." : "Pick an item first.");
        B.se(); B.refresh(); return;
      }
      var items = make(), ok = 0, last = null;
      items.forEach(function (it) { if (give(it)) { ok++; last = it; } });
      if (e === "tt-equip" && last && last.slot) { var slot = last.slot === "ring" ? (p.equipment.ring1 ? "ring2" : "ring1") : last.slot; B.equip(last, slot); }
      say(ok ? "Added " + ok + (ok === 1 ? " item" : " items") + (e === "tt-equip" ? " (equipped)" : "") : "Pack and stash are full.");
    } else if (e === "tt-level" || e === "tt-level50") {
      var N = e === "tt-level50" ? B.maxLevel : Math.max(1, Math.min(B.maxLevel, S.lvl | 0)), d = N - p.level;
      if (d > 0) { p.statPoints += B.perLevel.stat * d; p.skillPoints += B.perLevel.skill * d; }
      p.level = N; p.xp = 0;
      if (N < B.maxLevel) { p.paragonLevel = 0; p.paragonXp = 0; }
      B.se(); p.hp = o.sheet.life; p.mana = o.sheet.mana; say("Level " + N + ".");
    } else if (e === "tt-paragon10") {
      if (self.ASHBOUND && self.ASHBOUND.addParagon) self.ASHBOUND.addParagon(10);
      else {
        if (typeof ABProgress !== "undefined") ABProgress.addParagonLevels(p, 10);
        B.se(); p.hp = o.sheet.life; p.mana = o.sheet.mana;
      }
      say("Paragon " + (p.paragonLevel || 0) + ".");
    } else if (e === "tt-stat") { p.statPoints += Math.max(1, S.pts | 0); say("+" + (S.pts | 0) + " stat points."); }
    else if (e === "tt-skill") {
      if (typeof ABTree !== "undefined" && ABTree.active(p)) { p.tree.testBonus = (p.tree.testBonus || 0) + Math.max(1, S.pts | 0); B.se(); say("+" + (S.pts | 0) + " tree points (test)."); }
      else { p.skillPoints += Math.max(1, S.pts | 0); say("+" + (S.pts | 0) + " skill points."); }
    }
    else if (e === "tt-allrunes") { var nr = ttAllRunes(p, 20); say("+" + 20 + " of every rune (" + nr + " runes) stowed in Makings."); }
    else if (e === "tt-charmdust") { if (self.ABAwaken && ABAwaken.addMat) ABAwaken.addMat(p, "charm_dust", 100); else { p.craftMats = p.craftMats || {}; p.craftMats.charm_dust = (p.craftMats.charm_dust || 0) + 100; } say("+100 Charm Dust."); }
    else if (e === "tt-rerollpouch" || e === "tt-rerollbag") {
      var cc = ttCharms(p), lst = e === "tt-rerollpouch" ? cc.pouch : cc.bag, done = 0;
      lst.forEach(function (it) { if (ttRerollCharm(it)) done++; });
      say(done ? ("Rerolled " + done + (e === "tt-rerollpouch" ? " pouch" : " pack") + (done === 1 ? " charm." : " charms.")) : (e === "tt-rerollpouch" ? "No charms in the pouch." : "No charms in the pack."));
    }
    else if (e === "tt-gold") { p.gold += Math.max(1, S.gold | 0); say("+" + (S.gold | 0) + " gold."); }
    else if (e === "tt-heal") { B.se(); p.hp = o.sheet.life; p.mana = o.sheet.mana; say("Healed."); }
    else if (e === "tt-kill") { if (self.ASHBOUND && self.ASHBOUND.killAll) self.ASHBOUND.killAll(); say("Cleared the zone."); }
    else if (e === "tt-ign") { self.ABSTG_IGNORE = !self.ABSTG_IGNORE; B.se(); say("Requirements " + (self.ABSTG_IGNORE ? "ignored." : "back on.")); }
    else if (e === "tt-tp") { o.ui.panel = null; self.ASHBOUND.travel(S.zone); }
    else if (e === "tt-mc") { S.mythCount = Math.max(1, Math.min(10, Number(t && t.n) || 1)); }
    else if (e === "tt-mythic" || e === "tt-setmax" || e === "tt-normyth") {
      var kind = e === "tt-mythic" ? "mythic" : e === "tt-setmax" ? "set" : "normal";
      var items = spawnMaxed(kind, S.mythCount), ok = 0;
      items.forEach(function (it) { if (give(it)) ok++; });
      var label = kind === "mythic" ? "mythic unique" : kind === "set" ? "set piece" : "mythic normal item";
      say(ok ? ("Added " + ok + " maxed " + label + (ok === 1 ? "" : "s")) : "Pack and stash are full.");
    } else if (e === "tt-wakeoil" || e === "tt-heartcinder") {
      var mid = e === "tt-wakeoil" ? "wake_oil" : "heart_cinder";
      var mat = self.ASHBOUND && self.ASHBOUND.giveMat ? self.ASHBOUND.giveMat(mid, 1) : (self.ABCraft && ABCraft.makeMat && give(ABCraft.makeMat(mid, 1)));
      say(mat ? ("Gave " + (mat.name || mid) + ".") : "Could not give that mat.");
    } else if (e === "tt-unlockconsume") {
      p.craftingLevel = Math.max(p.craftingLevel || 1, 6);
      var un = self.ASHBOUND && self.ASHBOUND.unlockConsume ? self.ASHBOUND.unlockConsume({ force: true }) : (self.ABCraft && ABCraft.unlockConsume(p, { force: true }));
      say(un && un.ok ? (un.already ? "Consume slot already open." : "Consume slot unlocked.") : ((un && un.reason) || "Could not unlock."));
    } else if (e === "tt-clevel") {
      var lv = Math.max(0, Math.min(20, Number(t && t.n) || 0));
      var set = self.ASHBOUND && self.ASHBOUND.setConsumeLevel ? self.ASHBOUND.setConsumeLevel(lv) : (self.ABCraft && ABCraft.setConsumeLevel(p, lv));
      say(set && set.ok ? ("Consume level +" + lv + ".") : ((set && set.reason) || "Nothing is in the consume slot."));
    } else if (e === "tt-alluniques") {
      var added = 0, skipped = 0, i, it, def, list = ashenUniques();
      for (i = 0; i < list.length; i++) {
        def = list[i];
        it = def ? buildUnique(def.id) : null;
        if (it && (it.identified = true) && give(it)) added++;
        else skipped++;
      }
      say(skipped ? ("Added " + added + " Mythical Ashen uniques. Pack and stash are full, " + skipped + " not placed.") : (added ? ("Added " + added + " Mythical Ashen uniques.") : "Pack and stash are full."));
    } else if (e === "tt-allwords" || e === (arCfg().act || "tt-allwords")) {
      spawnAllRunewords();
      return;
    }
    B.se(); B.refresh();
  }
  function onChange(ev) {
    var el = ev.target; if (!el || !el.dataset || !el.dataset.tt || !el.closest || !el.closest("#panel")) return;
    var k = el.dataset.tt, v = el.type === "number" ? Number(el.value) : el.value; S[k] = v; S.msg = "";
    if (k === "kind") {
      var list = S.kind === "ashen" ? ashenList() : S.kind === "classWeapon" ? classWeaponList() : S.kind === "unique" ? uniqueList() : [];
      if (list.length && !list.some(function (u) { return u.id === S.unique; })) S.unique = list[0].id;
    }
    if (k === "kind" || k === "base") B.refresh();
  }
  document.addEventListener("change", onChange);
  if (!document.getElementById("ab-tt-style")) {
    var st = document.createElement("style"); st.id = "ab-tt-style";
    st.textContent = ".tt{display:flex;flex-direction:column;gap:8px}.tt-card{border:1px solid var(--line-dim);border-radius:12px;background:#1c1612;padding:8px 10px;display:flex;flex-direction:column;gap:6px}" +
      ".tt-card h3{margin:0 0 2px;font-size:14px}.tt-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px}.tt-row span{flex:0 0 auto;max-width:42%}" +
      ".tt-in{flex:1 1 auto;min-width:0;min-height:44px;background:#120e0b;color:#f0e2c4;border:1px solid var(--line-dim);border-radius:8px;padding:4px 8px;font:inherit}.tt-num{max-width:130px}" +
      ".tt .btn{min-height:44px}.tt .row{display:flex;gap:8px;flex-wrap:wrap}.tt .row .btn{flex:1 1 120px}.tt-counts .btn{flex:1 1 44px}";
    document.head.appendChild(st);
  }
  self.ABSTG = { render: render, act: act, state: S, menuButton: menuButton, buildUnique: buildUnique, makeSet: makeSet, applySetRank: applySetRank, classWeaponList: classWeaponList, ashenList: ashenList, makeWordItem: makeWordItem, bestBase: bestBase, wordRank: wordRank, spawnAllRunewords: spawnAllRunewords, lastWords: function () { return self.ABSTG_LAST_WORDS || []; } };
  B.refresh();
})();
