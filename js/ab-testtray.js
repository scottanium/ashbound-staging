/* r402 N-TestMenuRework (Scott t2405u, Dec 29): the Test chip opens a compact no-scroll dropdown on the left.
   Categories (Hero, Gear, Spawns, World, Combat) open a page of actions beside the list; long pages use short sub-pages
   or native selects, never a scrolling body. Every action calls the existing TEST tools / test kit / station functions.
   Staging + testKit only (same gate as before); live never shows it. Data: data/test-grounds.json hud. */
(function (root) {
  "use strict";
  var el = null, CSS_ID = "ab-testmenu-css", lastKey = "", loaded = false;
  var M = { cat: "", page: "", msg: "", msgAt: 0, qbArm: false };
  function D() { return root.ASHBOUND_DATA || {}; }
  function G() { return D().testGrounds || {}; }
  function H() { return G().hud || {}; }
  function P() { return D().testkitPresets || {}; }
  function st() { return root.ASHBOUND && ASHBOUND.state; }
  function B() { return root.ABSTG_BRIDGE; }
  function TK() { return root.ABTestKit; }
  function TS() { return root.ABSTG; }
  function S() { return TS() && TS().state; }
  function onKit() {
    return !!(root.ASHBOUND_CONFIG && ASHBOUND_CONFIG.STAGING === true && ((D().forge || {}).testKit || {}).enabled);
  }
  function inGrounds() {
    var s = st();
    return !!(s && s.world && s.world.id === (G().id || "test_grounds"));
  }
  function dummyVisible() {
    return !!(root.ABDummy && ABDummy.isVisible && ABDummy.isVisible());
  }
  function overlayOpen() {
    if (!root.document) return false;
    if (H().hideOverOverlays === false) return false;
    var sels = H().overlaySelectors || ["#panel:not(.hidden)", "#ab-bench:not([hidden])", "#say:not(.hidden)", ".detail.item-pop", ".le-fsheet"];
    for (var i = 0; i < sels.length; i++) {
      var n;
      try { n = document.querySelector(sels[i]); } catch (e) { n = null; }
      if (!n) continue;
      var cs = root.getComputedStyle ? getComputedStyle(n) : null;
      if (cs && (cs.display === "none" || cs.visibility === "hidden")) continue;
      var r = n.getBoundingClientRect();
      if (r.width > 2 && r.height > 2) return true;
    }
    return false;
  }
  function want() {
    var s = st();
    if (!s || s.mode !== "play" || !s.player) return false;
    if (s.ui && (s.ui.panel || s.ui.talk)) return false;
    if (overlayOpen()) return false;
    if (!onKit() && !inGrounds()) return false;
    /* r402: the Test button is available in every zone (town, field zones, Test Grounds), not only town/grounds. */
    return true;
  }
  function insets() {
    return (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0, bottom: 0 };
  }
  function storeKey() {
    var p = (root.ASHBOUND_CONFIG && ASHBOUND_CONFIG.STORAGE_PREFIX) || "ashbound:";
    return p + (H().storageKey || "testTray");
  }
  function loadState() {
    if (loaded) return;
    loaded = true;
    /* r402: closed by default on every load. */
    root.__abTrayOpen = false;
    try {
      var j = JSON.parse(localStorage.getItem(storeKey()) || "null");
      if (j && typeof j.cat === "string") M.cat = j.cat;
      if (j && typeof j.page === "string") M.page = j.page;
    } catch (e) {}
  }
  function saveState() {
    try { localStorage.setItem(storeKey(), JSON.stringify({ open: !!root.__abTrayOpen, cat: M.cat, page: M.page })); } catch (e) {}
  }
  function isOpen() { loadState(); return !!root.__abTrayOpen; }
  function setOpen(v) {
    loadState();
    root.__abTrayOpen = !!v;
    saveState();
    if (TK() && ABTestKit.setHudOpen) ABTestKit.setHudOpen(!!v);
    paint(true);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function css() {
    if (!root.document || document.getElementById(CSS_ID)) return;
    var z = H().z || 120;
    var s = document.createElement("style");
    s.id = CSS_ID;
    s.textContent = [
      "#ab-arena-hud.ab-test-tray{position:fixed;z-index:" + z + ";display:flex;flex-direction:row;align-items:flex-start;gap:6px;width:max-content;max-width:calc(100vw - var(--safe-l,0px) - var(--safe-r,0px) - 12px);overflow:visible;pointer-events:auto;touch-action:manipulation;-webkituser-select:none;-webkit-user-select:none;font-size:13px}",
      "#ab-arena-hud.ab-test-tray.hidden{display:none}",
      "#ab-arena-hud .tm-col{display:flex;flex-direction:column;gap:4px}",
      "#ab-arena-hud.ab-test-tray.is-open .tm-col{padding:5px;background:rgba(18,13,10,.86);border:1px solid rgba(141,104,64,.85);border-radius:10px;box-shadow:0 2px 10px rgba(0,0,0,.45)}",
      "#ab-arena-hud .tm-top{display:flex;gap:4px}",
      "#ab-arena-hud .tt-chip{min-height:44px;min-width:64px;font-weight:700;padding:0 12px}",
      "#ab-arena-hud .tm-x{flex:0 0 44px;min-width:44px;min-height:44px;padding:0;font-size:20px;line-height:1}",
      "#ab-arena-hud .tm-cat{min-height:40px;min-width:104px;text-align:left;padding:0 10px;font-weight:600}",
      "#ab-arena-hud .tm-cat.on{outline:2px solid #e0b15a;background:rgba(120,78,30,.55)}",
      "#ab-arena-hud .tm-page{display:flex;flex-direction:column;gap:5px;width:min(372px,calc(100vw - var(--safe-l,0px) - var(--safe-r,0px) - 190px));padding:5px 6px;background:rgba(18,13,10,.9);border:1px solid rgba(141,104,64,.85);border-radius:10px;box-shadow:0 2px 10px rgba(0,0,0,.45);overflow:hidden}",
      "#ab-arena-hud .tm-hd{display:flex;align-items:center;gap:6px;min-height:30px}",
      "#ab-arena-hud .tm-title{flex:1 1 auto;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#e0b15a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#ab-arena-hud .tm-back{min-height:32px;min-width:60px;padding:0 8px}",
      "#ab-arena-hud .tm-msg{flex:0 1 auto;max-width:62%;font-size:12px;color:#9fe08a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#ab-arena-hud .tm-row{display:flex;flex-wrap:wrap;gap:5px;align-items:center;min-width:0}",
      "#ab-arena-hud .tm-row > .btn{flex:1 1 0;min-width:0}",
      "#ab-arena-hud .tm-lab{flex:0 0 auto;font-size:12px;color:#c4b8a4;min-width:44px}",
      "#ab-arena-hud .btn{min-height:40px;padding:0 8px;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#ab-arena-hud .tm-grid{display:grid;grid-template-columns:1fr 1fr;gap:5px}",
      "#ab-arena-hud .tm-grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px}",
      "#ab-arena-hud select.tt-in,#ab-arena-hud input.tt-in{flex:1 1 0;min-width:76px;min-height:40px;background:#120e0b;color:#f0e2c4;border:1px solid var(--line-dim,#6b5030);border-radius:8px;padding:2px 6px;font:inherit;font-size:13px}",
      "#ab-arena-hud input.tt-num{flex:0 0 70px;max-width:70px}",
      "#ab-arena-hud .tm-mini{display:flex;gap:4px;flex:1 1 0;min-width:0;align-items:center}",
      "#ab-arena-hud .tm-mini .tm-lab{min-width:0}",
      "#ab-arena-hud .tm-page[data-cat=combat]{width:min(540px,calc(100vw - var(--safe-l,0px) - var(--safe-r,0px) - 190px))}",
      "#ab-arena-hud .tm-dummy{overflow:hidden}",
      "#ab-arena-hud .tm-dummy #ab-dummy-panel:not(.shut){columns:2;column-gap:14px;max-width:none!important}",
      "#ab-arena-hud .tm-dummy #ab-dummy-panel>*{break-inside:avoid;-webkit-column-break-inside:avoid}",
      "#ab-arena-hud .tm-dummy #ab-dummy-panel{position:relative!important;left:auto!important;right:auto!important;top:auto!important;bottom:auto!important;transform:none!important;max-height:none;max-width:100%;min-width:0;width:auto;box-shadow:none;z-index:auto}",
      "#ab-arena-hud .tm-dummy #ab-dummy-panel.hidden{display:block}",
      "#ab-arena-hud textarea.tm-ta{width:100%;box-sizing:border-box;height:44px;background:#120e0b;color:#f0e2c4;border:1px solid var(--line-dim,#6b5030);border-radius:8px;font:inherit;font-size:12px;resize:none}"
    ].join("\n");
    document.head.appendChild(s);
  }
  function ensure() {
    css();
    if (el && el.parentNode) return el;
    el = document.getElementById("ab-arena-hud");
    if (!el) {
      el = document.createElement("div");
      el.id = "ab-arena-hud";
      document.body.appendChild(el);
    }
    el.classList.add("ab-test-tray", "ab-test-menu");
    el.setAttribute("data-ab-scroll-root", "testtray");
    if (!el._trayBound) {
      el._trayBound = true;
      el.addEventListener("pointerdown", function (ev) { ev.stopPropagation(); });
      el.addEventListener("touchstart", function (ev) { ev.stopPropagation(); }, { passive: true });
      el.addEventListener("pointerup", onAct);
      el.addEventListener("click", onAct);
      el.addEventListener("change", onChange);
      el.addEventListener("input", onChange);
    }
    return el;
  }

  /* ---------- data helpers (read the same lists the TEST tools panel uses) ---------- */
  function sortByName(l) { return (l || []).slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }); }
  function isAshen(u) { return !!(u && (u.ashen || (u.id && String(u.id).indexOf("ashen_") === 0))); }
  function isCW(u) { return !!(u && (u.classWeapon || u.superUnique)); }
  var KINDS = [["gear", "Base item"], ["unique", "Unique"], ["ashen", "Ashen unique"], ["classWeapon", "Class weapon"], ["set", "Set item"], ["runeword", "Runeword"], ["rune", "Rune"], ["gem", "Gem"], ["flask", "Flask"], ["uflask", "Unique flask"], ["charm", "Charm"]];
  function kindList(kind) {
    var b = B(); if (!b) return [];
    if (kind === "gear") return (b.bases || []).slice().sort(function (a, c) { return (a.slot || "").localeCompare(c.slot || "") || a.ilvl - c.ilvl || a.name.localeCompare(c.name); }).map(function (x) { return [x.id, x.name + " · " + x.slot]; });
    if (kind === "unique") return sortByName(b.uniques).map(function (u) { return [u.id, u.name]; });
    if (kind === "ashen") return sortByName((b.uniques || []).filter(isAshen)).map(function (u) { return [u.id, u.name]; });
    if (kind === "classWeapon") return sortByName((b.uniques || []).filter(isCW)).map(function (u) { return [u.id, u.name]; });
    if (kind === "set") return sortByName(b.sets).map(function (u) { return [u.id, u.name]; });
    if (kind === "runeword") return (b.words || []).map(function (w) { return [w.id, w.name]; });
    if (kind === "rune") return (b.runes || []).map(function (r) { return [r.id, r.name]; });
    if (kind === "gem") return (b.gems || []).map(function (g) { return [g.id, g.name]; });
    if (kind === "flask") return [["life", "Life"], ["mana", "Focus"]];
    if (kind === "uflask") return ((root.ABFlaskSlot && ABFlaskSlot.defs) ? ABFlaskSlot.defs() : []).map(function (x) { return [x.id, x.name]; });
    if (kind === "charm") return (b.charmSizes || []).map(function (c) { return [c.id, c.word + " (" + c.w + "x" + c.h + ")"]; });
    return [];
  }
  function kindKey(kind) {
    return { gear: "base", unique: "unique", ashen: "unique", classWeapon: "unique", set: "set", runeword: "word", rune: "rune", gem: "gem", flask: "flask", uflask: "uflask", charm: "charm" }[kind] || "base";
  }
  function spawnRarities() {
    var f = ((D().forge || {}).testKit || {}).spawn || {};
    var ids = f.rarities || ["epic", "legendary", "fabled", "mythical"], R = (D().rarityTable || D().rarity || {}).ranks || [];
    return ids.map(function (id) { var r = R.find(function (x) { return x.id === id; }); return [id, r ? r.name : id]; });
  }
  function opts(list, cur) {
    return list.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (String(x[0]) === String(cur) ? " selected" : "") + ">" + esc(x[1]) + "</option>"; }).join("");
  }
  function sel(attr, list, cur, label) {
    return '<select class="tt-in" ' + attr + ' aria-label="' + esc(label || "") + '">' + opts(list, cur) + "</select>";
  }
  function btn(act, label, extra, cls) {
    var ALIAS = { spawn: "tt-ar-spawn", boss: "tt-ar-boss", kill: "tt-ar-kill", clearg: "tt-ar-clear-ground", clearm: "tt-ar-clear-mobs", station: "tt-st-open", tv: "tt-tv-open", grounds: "tt-grounds" };
    return '<button type="button" class="btn' + (cls ? " " + cls : "") + '" data-tm="' + esc(act) + '"' + (ALIAS[act] ? ' data-act="' + ALIAS[act] + '"' : "") + (extra || "") + ">" + esc(label) + "</button>";
  }
  function num(attr, v, min, max) {
    return '<input class="tt-in tt-num" type="number" inputmode="numeric" ' + attr + ' min="' + min + '" max="' + max + '" value="' + esc(v) + '">';
  }
  function lab(t) { return '<span class="tm-lab">' + esc(t) + "</span>"; }

  var CATS = [["hero", "Hero"], ["gear", "Gear"], ["spawns", "Spawns"], ["world", "World"], ["combat", "Combat"]];
  function catName(id) { for (var i = 0; i < CATS.length; i++) if (CATS[i][0] === id) return CATS[i][1]; return ""; }

  /* ---------- pages ---------- */
  function pageHero(p) {
    var b = B(), h = [], maxL = (b && b.maxLevel) || 50, S0 = S() || {};
    var lv = []; for (var i = 1; i <= maxL; i++) lv.push([i, String(i)]);
    if (!S0.lvl) S0.lvl = maxL;
    h.push('<div class="tm-row">' + lab("Level") + sel('data-tt="lvl"', lv, S0.lvl, "Level") + btn("level", "Set level") + "</div>");
    h.push('<div class="tm-row">' + btn("level50", "Set level " + maxL) + btn("paragon10", "+10 Paragon") + "</div>");
    h.push('<div class="tm-row">' + lab("Points") + num('data-tt="pts"', S0.pts || 5, 1, 500) + btn("stat", "+ Stat") + btn("skill", "+ Skill") + "</div>");
    h.push('<div class="tm-row">' + lab("Gold") + num('data-tt="gold"', S0.gold || 1000, 1, 9999999) + btn("gold", "+ Gold") + btn("heal", "Full heal") + "</div>");
    h.push('<div class="tm-row">' + btn("ign", "Ignore requirements: " + (root.ABSTG_IGNORE ? "ON" : "off"), "", root.ABSTG_IGNORE ? "primary" : "") + btn("go:quick", "Quick build ›") + "</div>");
    return { title: "Hero · level " + p.level + (p.paragonLevel ? " · P" + p.paragonLevel : ""), body: h.join("") };
  }
  function pageQuick(p) {
    var h = [], P0 = P(), branches = [], cls = p.classId;
    ((D().branches) || []).forEach(function (x) { if (x && x.classId === cls) branches.push([x.id, x.name || x.id]); });
    var lvls = (P0.levels || [1, 10, 20, 30, 40, 50]).map(function (n) { return [n, String(n)]; });
    var paras = (P0.paragon || [0, 20, 50, 100]).map(function (n) { return [n, String(n)]; });
    var rares = P0.rarities || [["legendary", "Legendary"], ["mythical", "Mythical"]];
    var mixes = P0.mixes || [["none", "Matching rarity"]];
    var Q = root.__abTmQ || (root.__abTmQ = { level: P0.defaultLevel || 50, paragon: P0.defaultParagon || 0, rarity: P0.defaultRarity || "legendary", mix: P0.defaultMix || "none", awaken: "none", subclass: "" });
    if (branches.length && !branches.some(function (x) { return x[0] === Q.subclass; })) Q.subclass = branches[0][0];
    if (branches.length) h.push('<div class="tm-row">' + lab("Subclass") + sel('data-qb="subclass"', branches, Q.subclass, "Subclass") + "</div>");
    h.push('<div class="tm-row"><span class="tm-mini">' + lab("Level") + sel('data-qb="level"', lvls, Q.level, "Level") + '</span><span class="tm-mini">' + lab("Paragon") + sel('data-qb="paragon"', paras, Q.paragon, "Paragon") + "</span></div>");
    h.push('<div class="tm-row">' + lab("Gear") + sel('data-qb="rarity"', rares, Q.rarity, "Gear rarity") + sel('data-qb="mix"', mixes, Q.mix, "Gear mix") + "</div>");
    h.push('<div class="tm-row">' + lab("Gear") + sel('data-qb="awaken"', [["none", "As rolled"], ["full", "Fully awakened + maxed upgrades"]], Q.awaken, "Awaken") + "</div>");
    h.push('<div class="tm-row">' + btn("qb", M.qbArm ? "Tap again to apply" : "Quick build", "", "primary") + btn("qb-backup", "Back up") + (hasBackup() ? btn("qb-restore", "Restore") : "") + "</div>");
    return { title: "Hero › Quick build", body: h.join(""), back: "hero" };
  }
  function hasBackup() {
    try { var k = TK() && ABTestKit.qbSlotKey && ABTestKit.qbSlotKey(); return !!(k && JSON.parse(localStorage.getItem(k) || "null")); } catch (e) { return false; }
  }
  function pageGear() {
    var h = [];
    h.push('<div class="tm-grid">' + btn("go:spawn", "Spawn an item ›") + btn("go:maxed", "Maxed & bulk ›") + "</div>");
    h.push('<div class="tm-grid">' + btn("go:charms", "Charms & runes ›") + btn("go:consume", "Consume slot ›") + "</div>");
    h.push('<div class="tm-row">' + btn("tv", "Test Vendor", "", "primary") + (root.ABTestStation && ABTestStation.on && ABTestStation.on() ? btn("station", (ABTestStation.trayLabel && ABTestStation.trayLabel()) || "Build station", "", "primary") : "") + "</div>");
    return { title: "Gear", body: h.join("") };
  }
  function pageSpawnItem() {
    var S0 = S() || {}, h = [], kind = S0.kind || "gear";
    var list = kindList(kind), key = kindKey(kind);
    if (list.length && !list.some(function (x) { return String(x[0]) === String(S0[key]); })) S0[key] = list[0][0];
    h.push('<div class="tm-row">' + lab("Type") + sel('data-tt="kind"', KINDS, kind, "Type") + "</div>");
    if (list.length) h.push('<div class="tm-row">' + lab("Item") + sel('data-pick="' + key + '"', list, S0[key], "Item") + "</div>");
    else h.push('<div class="tm-row">' + lab("No items of this type yet.") + "</div>");
    var r2 = '<div class="tm-row">';
    if (kind === "gear") r2 += lab("Rarity") + sel('data-tt="rarity"', [["common", "Common"], ["magic", "Magic"], ["rare", "Rare"]], S0.rarity, "Rarity");
    else if (kind === "unique" || kind === "ashen" || kind === "classWeapon" || kind === "set") r2 += lab("Rank") + sel('data-tt="spawnRarity"', spawnRarities(), S0.spawnRarity || "mythical", "Rank");
    if (kind === "gear" || kind === "unique" || kind === "ashen" || kind === "classWeapon" || kind === "flask" || kind === "charm") r2 += lab("ilvl") + num('data-tt="ilvl"', S0.ilvl || 20, 1, 80);
    
    r2 += "</div>";
    if (r2 !== '<div class="tm-row"></div>') h.push(r2);
    var counts = [1, 2, 3, 5, 10, 20].map(function (n) { return [n, String(n)]; });
    h.push('<div class="tm-row">' + ((kind === "gear" || kind === "unique" || kind === "ashen" || kind === "classWeapon") ? lab("Sockets") + num('data-tt="sockets"', S0.sockets || 0, 0, 6) : "") + lab("How many") + sel('data-tt="count"', counts, S0.count || 1, "How many") + "</div>");
    h.push('<div class="tm-row">' + btn("add", "Add to pack", "", "primary") + btn("equip", "Add and equip") + "</div>");
    return { title: "Gear › Spawn an item", body: h.join(""), back: "gear" };
  }
  function pageMaxed() {
    var S0 = S() || {}, h = [];
    var n = S0.mythCount || 1;
    h.push('<div class="tm-row">' + lab("How many") + [1, 5, 10].map(function (k) { return btn("mc", String(k), ' data-n="' + k + '"', n === k ? "primary" : ""); }).join("") + "</div>");
    h.push('<div class="tm-row">' + btn("mythic", "Random maxed Mythical Ashen unique") + "</div>");
    h.push('<div class="tm-grid">' + btn("setmax", "Random maxed set piece") + btn("normyth", "Random maxed Mythical normal") + "</div>");
    var AR = (((D().forge || {}).testKit || {}).allRunewords) || {};
    h.push('<div class="tm-grid">' + btn("alluniques", "Every Ashen unique") + btn("allwords", AR.label ? "Every runeword" : "Every runeword") + "</div>");
    return { title: "Gear › Maxed & bulk", body: h.join(""), back: "gear" };
  }
  function pageCharms(p) {
    var dust = (p.craftMats && p.craftMats.charm_dust) || 0, h = [];
    h.push('<div class="tm-row">' + btn("charmdust", "+100 Charm Dust") + btn("allrunes", "+20 All Runes") + "</div>");
    h.push('<div class="tm-row">' + btn("rerollpouch", "Reroll pouch charms") + btn("rerollbag", "Reroll pack charms") + "</div>");
    h.push('<div class="tm-row">' + lab("Charm Dust: " + dust) + "</div>");
    return { title: "Gear › Charms & runes", body: h.join(""), back: "gear" };
  }
  function pageConsume() {
    var h = [];
    h.push('<div class="tm-row">' + btn("wakeoil", "Give Wake-Oil") + btn("heartcinder", "Give Heart-Cinder") + "</div>");
    h.push('<div class="tm-row">' + btn("unlockconsume", "Unlock consume slot", "", "primary") + "</div>");
    h.push('<div class="tm-row">' + lab("Consume level") + [0, 5, 10, 15, 20].map(function (n) { return btn("clevel", "+" + n, ' data-n="' + n + '"'); }).join("") + "</div>");
    return { title: "Gear › Consume slot", body: h.join(""), back: "gear" };
  }
  function arenaLists() {
    var A = (G().arena) || {};
    var mons = (D().monsters || []).filter(function (m) { return m && m.id && !m.testKitOnly; }).map(function (m) { return [m.id, m.name || m.id]; });
    var bosses = (A.riftBosses || []).concat(A.campaignBosses || []).map(function (b) { return [b.id, b.name]; });
    var packs = (A.packs || [1, 3, 5, 8]).map(function (n) { return [n, String(n)]; });
    var maxT = 100;
    try { maxT = (root.ABRifts && ABRifts.maxTier && ABRifts.maxTier()) || 100; } catch (e) {}
    var tiers = [["zone", "Zone level"]]; for (var i = 1; i <= maxT; i++) tiers.push([i, "Tier " + i]);
    return { A: A, mons: mons, bosses: bosses, packs: packs, tiers: tiers };
  }
  function pageSpawns() {
    if (root.ABRiftPick && ABRiftPick.track) ABRiftPick.track("traySpawns", {
      read: function () { return M.ar || null; },
      write: function (v) { M.ar = v || null; }
    });
    var L = arenaLists(), h = [], a = M.ar || (M.ar = { tier: "zone", monster: L.A.defaultMonster || (L.mons[0] && L.mons[0][0]) || "", pack: L.A.defaultPack || 3, boss: (L.bosses[0] && L.bosses[0][0]) || "" });
    h.push('<div class="tm-row">' + sel('data-ar="tier"', L.tiers, a.tier, "Rift tier") + sel('data-ar="pack"', L.packs, a.pack, "Pack size") + "</div>");
    h.push('<div class="tm-row">' + sel('data-ar="monster"', L.mons, a.monster, "Monster") + btn("spawn", "Spawn pack", "", "primary") + "</div>");
    h.push('<div class="tm-row">' + sel('data-ar="boss"', L.bosses, a.boss, "Boss") + btn("boss", "Spawn boss") + "</div>");
    h.push('<div class="tm-grid3">' + btn("kill", "Kill All") + btn("clearg", "Clear Ground") + btn("clearm", "Clear Mobs") + "</div>");
    h.push('<div class="tm-row">' + btn("arena", "Go to spawn arena") + "</div>");
    return { title: "Spawns" + (inGrounds() ? "" : " · packs spawn in Test Grounds"), body: h.join("") };
  }
  function pageWorld() {
    var h = [];
    h.push('<div class="tm-grid">' + btn("go:zone", "Go to zone ›") + btn("go:saves", "Saves & loadouts ›") + "</div>");
    h.push('<div class="tm-row">' + (inGrounds() ? btn("leave", "Leave Test Grounds", "", "primary") : btn("grounds", "Test Grounds", "", "primary")) + btn("sides", "Finish all side quests") + "</div>");
    h.push('<div class="tm-row">' + btn("snap", "Copy bug snapshot") + btn("full", "Full TEST tools panel") + "</div>");
    return { title: "World", body: h.join("") };
  }
  function pageZone() {
    var b = B(), h = [], S0 = S() || {};
    var zones = ((b && b.zones) || []).map(function (z) { return [z.id, "Act " + z.act + " · " + z.name + (z.kind === "town" ? " (town)" : "")]; });
    if (!S0.zone && zones.length) S0.zone = zones[0][0];
    h.push('<div class="tm-row">' + sel('data-tt="zone"', zones, S0.zone, "Zone") + "</div>");
    h.push('<div class="tm-row">' + btn("tp", "Go", "", "primary") + "</div>");
    return { title: "World › Go to zone", body: h.join(""), back: "world" };
  }
  function pageSaves() {
    var h = [], L = (D().testkitLoadouts || {}).presets || [];
    var nSlots = (D().testkitLoadouts || {}).slots || P().playerSlots || 4;
    if (typeof nSlots !== "number") nSlots = 4;
    if (!M.preset && L.length) M.preset = L[0].id;
    if (!M.slot) M.slot = "1";
    var slots = [];
    for (var i = 1; i <= nSlots; i++) slots.push([String(i), "Slot " + i]);
    slots.push(["qb", "Quick build backup"]);
    h.push('<div class="tm-row">' + lab("Loadout") + sel('data-ms="preset"', L.map(function (x) { return [x.id, x.name]; }), M.preset, "Loadout") + btn("preset", "Load") + "</div>");
    h.push('<div class="tm-row">' + sel('data-ms="slot"', slots, M.slot, "Save slot") + btn("slotsave", "Save") + btn("slotload", "Load") + "</div>");
    h.push('<div class="tm-row">' + btn("share", "Copy save code") + btn("import", "Import pasted code") + "</div>");
    h.push('<textarea class="tm-ta" id="tm-import-box" placeholder="Paste an ABSAVE1: code to import">' + esc(M.importCode || "") + "</textarea>");
    return { title: "World › Saves & loadouts", body: h.join(""), back: "world" };
  }
  function pageCombat() {
    var h = [], god = TK() && ABTestKit.god ? ABTestKit.god() : false, inst = TK() && ABTestKit.instant ? ABTestKit.instant() : false;
    h.push('<div class="tm-row">' + btn("god", "God mode: " + (god ? "ON" : "off"), "", god ? "primary" : "") + btn("instant", "Instant kill: " + (inst ? "ON" : "off"), "", inst ? "primary" : "") + btn("kill", "Kill All") + "</div>");
    h.push('<div class="tm-dummy" data-tray="dummy"></div>');
    return { title: "Combat · Training Dummy", body: h.join("") };
  }
  function renderPage(p) {
    var c = M.cat, pg = M.page;
    if (c === "hero") return pg === "quick" ? pageQuick(p) : pageHero(p);
    if (c === "gear") {
      if (pg === "spawn") return pageSpawnItem();
      if (pg === "maxed") return pageMaxed();
      if (pg === "charms") return pageCharms(p);
      if (pg === "consume") return pageConsume();
      return pageGear();
    }
    if (c === "spawns") return pageSpawns();
    if (c === "world") {
      if (pg === "zone") return pageZone();
      if (pg === "saves") return pageSaves();
      return pageWorld();
    }
    if (c === "combat") return pageCombat();
    return null;
  }
  function chipLabel() { return H().chip || "Test"; }
  function html() {
    var s = st(), p = s && s.player, open = isOpen(), h = [];
    h.push('<div class="tm-col"><div class="tm-top">');
    h.push('<button type="button" class="btn primary tt-chip ah-chip-btn" data-tm="toggle" data-act="tt-ar-open" aria-expanded="' + (open ? "true" : "false") + '">' + esc(chipLabel()) + "</button>");
    if (open) h.push('<button type="button" class="btn tm-x ah-x" data-tm="close" data-act="tt-ar-close" aria-label="Close">×</button>');
    h.push("</div>");
    if (open) {
      CATS.forEach(function (c) {
        h.push('<button type="button" class="btn tm-cat' + (M.cat === c[0] ? " on" : "") + '" data-tm="cat" data-cat="' + c[0] + '">' + esc(c[1]) + " ›</button>");
      });
    }
    h.push("</div>");
    if (open && M.cat && p) {
      var pg = renderPage(p);
      if (pg) {
        var fresh = M.msg && Date.now() - M.msgAt < 6000;
        h.push('<div class="tm-page" data-cat="' + esc(M.cat) + '" data-page="' + esc(M.page) + '"><div class="tm-hd">');
        if (pg.back) h.push('<button type="button" class="btn tm-back" data-tm="back" data-back="' + pg.back + '">‹ Back</button>');
        h.push('<span class="tm-title">' + esc(pg.title) + '</span><span class="tm-msg" role="status">' + (fresh ? esc(M.msg) : "") + "</span></div>");
        h.push(pg.body + "</div>");
      }
    }
    return h.join("");
  }

  /* ---------- dummy readout (Combat page) ---------- */
  function mountDummy() {
    var host = el && el.querySelector(".tm-dummy");
    var panel = document.getElementById("ab-dummy-panel");
    if (!host) { parkDummy(); return; }
    if (!root.ABDummy) return;
    if (!panel && ABDummy.ensurePanel) panel = ABDummy.ensurePanel();
    if (!panel) return;
    if (panel.parentNode !== host) host.appendChild(panel);
    panel.classList.remove("hidden");
    if (ABDummy.setHosted) ABDummy.setHosted(true);
    if (ABDummy.paint) ABDummy.paint(true);
  }
  function parkDummy() {
    var panel = document.getElementById("ab-dummy-panel");
    if (panel && el && el.contains(panel)) document.body.appendChild(panel);
    if (root.ABDummy && ABDummy.setHosted) ABDummy.setHosted(false);
    if (panel && panel.parentNode === document.body && !dummyVisible()) panel.classList.add("hidden");
    else if (panel && panel.parentNode === document.body) panel.classList.add("hidden");
  }

  /* ---------- actions ---------- */
  function msg(t) { if (t) { M.msg = String(t); M.msgAt = Date.now(); } }
  function lastToast() {
    var o = st();
    var t = o && o.toasts && o.toasts.length ? o.toasts[o.toasts.length - 1] : null;
    return t ? (t.text || t.msg || "") : "";
  }
  var toastSeq = 0, lastSeen = null;
  function toastMark() {
    var o = st(), arr = (o && o.toasts) || [];
    return { n: arr.length, last: arr.length ? arr[arr.length - 1] : null };
  }
  function toastSince(m) {
    var o = st(), arr = (o && o.toasts) || [];
    var last = arr.length ? arr[arr.length - 1] : null;
    if (last && last !== m.last) return last.text || last.msg || "";
    return "";
  }
  function kitAct(a, t) {
    var m = toastMark(), s0 = S() ? S().msg : "";
    if (TK() && ABTestKit.act) ABTestKit.act(a, t || {});
    var tx = toastSince(m);
    if (tx) msg(tx);
    else if (S() && S().msg && S().msg !== s0) msg(S().msg);
    else msg("Done.");
  }
  function stgAct(a, t) {
    if (!TS()) return;
    var m = toastMark(), s0 = S() ? S().msg : "";
    TS().act(a, t || {});
    if (S() && S().msg && S().msg !== s0) msg(S().msg);
    else { var tx = toastSince(m); if (tx) msg(tx); else msg("Done."); }
  }
  /* Quick build reads the TEST tools panel's own choices; mirror ours into that panel's selects and fire its change handler. */
  function syncQuick() {
    var Q = root.__abTmQ; if (!Q) return;
    var panel = document.getElementById("panel"); if (!panel) return;
    var tmp = document.createElement("div"); tmp.style.display = "none"; tmp.setAttribute("data-tm-sync", "1");
    var h = "";
    ["subclass", "level", "paragon", "rarity", "mix", "awaken"].forEach(function (k) {
      if (Q[k] === "" || Q[k] == null) return;
      h += '<select data-tk="' + k + '"><option value="' + esc(Q[k]) + '" selected>' + esc(Q[k]) + "</option></select>";
    });
    tmp.innerHTML = h; panel.appendChild(tmp);
    [].forEach.call(tmp.querySelectorAll("select"), function (s) { s.dispatchEvent(new Event("change", { bubbles: true })); });
    panel.removeChild(tmp);
  }
  function run(a, b) {
    var s = st();
    if (a.indexOf("go:") === 0) { M.page = a.slice(3); M.qbArm = false; return; }
    switch (a) {
      case "level": case "level50": case "paragon10": case "stat": case "skill": case "gold": case "heal": case "ign":
      case "add": case "equip": case "mc": case "mythic": case "setmax": case "normyth": case "alluniques": case "allwords":
      case "charmdust": case "allrunes": case "rerollpouch": case "rerollbag":
      case "wakeoil": case "heartcinder": case "unlockconsume": case "clevel":
        stgAct(a === "mc" ? "tt-mc" : a === "allwords" ? "tt-allwords" : "tt-" + a, { n: b.getAttribute("data-n") }); return;
      case "tp": stgAct("tt-tp", {}); return;
      case "qb":
        syncQuick();
        if (!M.qbArm) { kitAct("tt-qb-prep"); M.qbArm = true; msg("Tap again to apply the Quick build (a backup is kept)."); return; }
        M.qbArm = false; kitAct("tt-qb-apply"); return;
      case "qb-backup": kitAct("tt-qb-backup"); msg("Backup saved."); return;
      case "qb-restore": kitAct("tt-qb-restore"); return;
      case "tv": kitAct("tt-tv-open"); return;
      case "station": kitAct("tt-st-open"); return;
      case "grounds": case "arena": kitAct(a === "arena" ? "tt-ar-go" : "tt-grounds"); return;
      case "leave": if (s) { s.ui.panel = null; root.ASHBOUND.travel((G().gateTo) || "hearthveil"); msg("Left Test Grounds."); } return;
      case "spawn": kitAct("tt-ar-spawn"); return;
      case "boss": kitAct("tt-ar-boss"); return;
      case "kill": kitAct("tt-ar-kill"); return;
      case "clearg": kitAct("tt-ar-clear-ground"); return;
      case "clearm": kitAct("tt-ar-clear-mobs"); return;
      case "sides": kitAct("tt-finish-sides"); return;
      case "snap": kitAct("tt-snap"); return;
      case "god": kitAct("tt-god"); msg("God mode " + (ABTestKit.god && ABTestKit.god() ? "ON." : "off.")); return;
      case "instant": kitAct("tt-instant"); msg("Instant kill " + (ABTestKit.instant && ABTestKit.instant() ? "ON." : "off.")); return;
      case "full": if (s && s.ui) { s.ui.panel = "testtools"; if (root.ASHBOUND.refresh) ASHBOUND.refresh(); } return;
      case "preset": kitAct("tt-lo-load", { id: M.preset }); return;
      case "slotsave": if (M.slot === "qb") { kitAct("tt-qb-backup"); msg("Backup saved."); } else { kitAct("tt-slot-save", { n: M.slot }); msg("Saved slot " + M.slot + "."); } return;
      case "slotload": kitAct("tt-slot-load", { n: M.slot }); if (M.msg === "Done.") msg(M.slot === "qb" ? "Loaded the Quick build backup (if one exists)." : "Loaded slot " + M.slot + " (if saved)."); return;
      case "share": kitAct("tt-share"); return;
      case "import": {
        var box = document.getElementById("tm-import-box"), old = document.getElementById("tt-import-box"), made = false;
        M.importCode = box ? box.value : "";
        if (!old) { old = document.createElement("textarea"); old.id = "tt-import-box"; old.style.display = "none"; document.body.appendChild(old); made = true; }
        var prev = old.value; old.value = M.importCode;
        kitAct("tt-import");
        old.value = prev; if (made) old.parentNode.removeChild(old);
        return;
      }
    }
  }
  var lastAct = 0, lastName = "", swallowUntil = 0;
  function onAct(ev) {
    var b = ev.target && ev.target.closest && ev.target.closest("[data-tm]");
    if (!b || !el.contains(b)) { if (ev.target && ev.target.closest && ev.target.closest("#ab-dummy-panel")) return; ev.stopPropagation(); return; }
    ev.preventDefault(); ev.stopPropagation();
    if (ev.type === "click" && Date.now() < swallowUntil) return;
    if (ev.type === "pointerup") swallowUntil = Date.now() + 800;
    var name = b.getAttribute("data-tm") + ":" + (b.getAttribute("data-n") || "") + ":" + (b.getAttribute("data-cat") || "");
    var now = Date.now();
    if (name === lastName && now - lastAct < 350) return;
    lastAct = now; lastName = name;
    var a = b.getAttribute("data-tm");
    /* The chip only opens (v88w1: a delayed iOS click must not undo an open). Close with X or by... nothing else. */
    if (a === "toggle") { if (!isOpen()) setOpen(true); return; }
    if (a === "close") { setOpen(false); return; }
    if (a === "cat") { var c = b.getAttribute("data-cat"); M.cat = (M.cat === c) ? M.cat : c; if (M.cat !== c) M.page = ""; M.page = ""; M.qbArm = false; saveState(); paint(true); return; }
    if (a === "back") { M.page = ""; M.qbArm = false; saveState(); paint(true); return; }
    try { run(a, b); } catch (e) { msg("Could not do that."); }
    saveState();
    if (root.ASHBOUND && ASHBOUND.refresh) ASHBOUND.refresh();
    setTimeout(function () { paint(true); }, 0);
  }
  function onChange(ev) {
    var t = ev.target; if (!t || !t.getAttribute) return;
    var S0 = S();
    var k = t.getAttribute("data-tt");
    if (k && S0) {
      S0[k] = (t.type === "number" || k === "lvl" || k === "pts" || k === "gold" || k === "count" || k === "ilvl" || k === "sockets") ? Number(t.value) : t.value;
      if (k === "kind") { var key = kindKey(S0.kind), l = kindList(S0.kind); if (l.length) S0[key] = l[0][0]; paint(true); }
      return;
    }
    var pk = t.getAttribute("data-pick");
    if (pk && S0) { S0[pk] = t.value; return; }
    var q = t.getAttribute("data-qb");
    if (q) { var Q = root.__abTmQ || (root.__abTmQ = {}); Q[q] = (q === "level" || q === "paragon") ? Number(t.value) : t.value; M.qbArm = false; return; }
    var ar = t.getAttribute("data-ar");
    if (ar) {
      var a = M.ar || (M.ar = {});
      a[ar] = ar === "pack" ? Number(t.value) : t.value;
      syncArena(ar, t.value);
      return;
    }
    var ms = t.getAttribute("data-ms");
    if (ms) { M[ms] = t.value; return; }
    if (t.id === "tm-import-box") M.importCode = t.value;
  }
  /* Arena choices live in the test kit; drive them through its own spawn-body change handler. */
  var arHost = null;
  function syncArena(k, v) {
    if (!TK() || !ABTestKit.paintArenaBody) return;
    if (!arHost) { arHost = document.createElement("div"); arHost.style.display = "none"; arHost.setAttribute("data-tm-arena", "1"); document.body.appendChild(arHost); }
    ABTestKit.paintArenaBody(arHost);
    var s = arHost.querySelector('[data-ar="' + k + '"]');
    if (!s) return;
    s.value = String(v);
    s.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /* ---------- placement ---------- */
  function boxOf(id) {
    var n = document.getElementById(id);
    if (!n || n.classList.contains("hidden") || n.classList.contains("ab-combat-hide") || n.hidden) return null;
    var r = n.getBoundingClientRect();
    return (r.width > 2 && r.height > 2) ? r : null;
  }
  function place() {
    if (!el || el.classList.contains("hidden")) return;
    var ins = insets(), gap = 6, open = isOpen();
    var left = ins.left + gap;
    var tb = boxOf("topbar");
    if (tb) left = Math.max(left, tb.left);
    el.style.left = Math.round(left) + "px";
    el.style.right = "auto";
    el.style.bottom = "auto";
    el.style.transform = "none";
    var top;
    if (open) {
      top = ins.top + 4;
    } else {
      var qt = boxOf("quest-track"), bb = boxOf("bossbar"), hint = boxOf("hint");
      top = Math.max(ins.top + gap, tb ? tb.bottom : 0, qt ? qt.bottom : 0, bb ? bb.bottom : 0) + gap;
      if (hint) top = Math.max(top, hint.bottom + gap);
    }
    el.style.top = Math.round(top) + "px";
    /* keep the closed chip above the joystick */
    if (!open) {
      var joy = boxOf("joystick"), r = el.getBoundingClientRect();
      if (joy && r.bottom > joy.top - 4 && r.left < joy.right && r.right > joy.left) {
        el.style.top = Math.max(ins.top + 2, joy.top - 4 - r.height) + "px";
      }
    }
  }
  function paint(force) {
    loadState();
    if (root.ABRiftPick && ABRiftPick.trackFields) ABRiftPick.trackFields("trayPages", M, ["cat", "page", "preset", "slot"]);
    css();
    if (!want()) {
      parkDummy();
      if (el) el.classList.add("hidden");
      lastKey = "";
      return;
    }
    ensure();
    el.classList.remove("hidden");
    el.classList.toggle("is-open", isOpen());
    var s = st(), p = s.player;
    var key = [isOpen() ? 1 : 0, M.cat, M.page, inGrounds() ? 1 : 0, p.level, p.paragonLevel || 0, root.ABSTG_IGNORE ? 1 : 0, S() ? JSON.stringify([S().kind, S().mythCount]) : "", M.qbArm ? 1 : 0,
      M.msg && Date.now() - M.msgAt < 6000 ? M.msg : "", hasBackup() ? 1 : 0, TK() && ABTestKit.god ? (ABTestKit.god() ? 1 : 0) : 0, TK() && ABTestKit.instant ? (ABTestKit.instant() ? 1 : 0) : 0,
      (p.craftMats && p.craftMats.charm_dust) || 0].join("|");
    var ae = document.activeElement;
    var busy = ae && el.contains(ae) && /^(SELECT|INPUT|TEXTAREA)$/.test(ae.tagName);
    if ((force || lastKey !== key || !el.firstChild) && !busy) {
      lastKey = key;
      parkDummy();
      el.innerHTML = html();
    }
    if (isOpen()) mountDummy(); else parkDummy();
    place();
  }
  function tick() {
    try { paint(false); } catch (e) {}
    if (root.requestAnimationFrame) requestAnimationFrame(tick);
    else setTimeout(tick, 200);
  }
  root.ABTestTray = {
    paint: paint, isOpen: isOpen, setOpen: setOpen, want: want, el: function () { return el; },
    soon: function () { paint(false); },
    menu: M
  };
  if (root.document && document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { loadState(); tick(); });
  else { loadState(); setTimeout(tick, 0); }
})(typeof window !== "undefined" ? window : this);
