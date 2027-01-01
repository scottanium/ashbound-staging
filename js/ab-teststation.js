/* v88y-station (Scott t1171u / t1188u, TTPC-135): Test Grounds one-stop build station.
   One panel (Menu-free: Test tray > Build station) with:
   - Character: class, subclass, level (1/25/50), Paragon. Skill/stat points are spent by the subclass Quick build.
   - Gear: tier (Normal = Legendary / Mythical), roll quality (poor / typical / perfect), Fully awakened, Max temper / tier.
   - Full quick build: one tap, runs the existing subclass Quick build (js/ab-testkit.js applyQuickBuild).
   - Bulk spawn into Test stash tabs: all Ashen unique weapons, all items for one slot, each complete set,
     all class weapons, all uniques.
   - Reset: undo (restore the backup written before the last build), clear test stash, unequip all to bag.
   - Dummy DPS readout (js/ab-dummy.js).
   Loaded only on staging (index.html abStgBoot) and every entry point also checks STAGING + forge.json testKit.enabled.
   Data: data/test-station.json. */
(function (root) {
  "use strict";
  var C = root.ASHBOUND_CONFIG;
  var B = root.ABSTG_BRIDGE;
  var S = {
    cls: "", sub: "", level: null, paragon: null, tier: "", roll: "", awaken: false, maxUp: false,
    dest: "stash", slot: "weapon", setPick: "", msg: "", confirmUnequip: false, pendingClass: ""
  };
  var bound = false, dpsTimer = 0;

  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return D().testStation || {}; }
  function kitOn() {
    var f = ((D().forge || {}).testKit) || {};
    return !!(C && C.STAGING === true && f.enabled === true && cfg().enabled !== false);
  }
  function o() { return (B && B.o) || (root.ASHBOUND && ASHBOUND.state); }
  function player() { var s = o(); return s && s.player; }
  function TK() { return root.ABTestKit; }
  function T(k, bag) {
    var s = (cfg().text || {})[k];
    if (s == null) s = k;
    return String(s).replace(/\{(\w+)\}/g, function (_, n) { return bag && bag[n] != null ? bag[n] : ""; });
  }
  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function refresh() { var s = o(); if (s && s.ui) s.ui.rev++; if (root.ASHBOUND && ASHBOUND.refresh) ASHBOUND.refresh(); }

  /* ---------- lists ---------- */
  function classes() {
    var list = D().classes; if (list && list.classes) list = list.classes;
    return Array.isArray(list) ? list : [];
  }
  function className(id) {
    var l = classes(), i;
    for (i = 0; i < l.length; i++) if (l[i].id === id) return l[i].name || id;
    return id;
  }
  function branches(cls) {
    var bag = D().branches || [], out = [], i;
    for (i = 0; i < bag.length; i++) if (bag[i] && bag[i].classId === cls) out.push(bag[i]);
    return out;
  }
  function branchName(cls, id) {
    var l = branches(cls), i;
    for (i = 0; i < l.length; i++) if (l[i].id === id) return l[i].name || id;
    return id || "";
  }
  function tiers() { return cfg().tiers || [{ id: "normal", label: "Normal", rarity: "legendary" }, { id: "mythical", label: "Mythical", rarity: "mythical" }]; }
  function tierDef(id) { var l = tiers(), i; for (i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return l[0]; }
  function rolls() { return cfg().rollQuality || [{ id: "poor", label: "Poor", t: 0 }, { id: "typical", label: "Typical", t: 0.5 }, { id: "perfect", label: "Perfect", t: 1 }]; }
  function rollDef(id) { var l = rolls(), i; for (i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return l[0]; }
  function defaults() {
    var p = player();
    if (!S.cls) S.cls = (p && p.classId) || "cinder_warden";
    var br = branches(S.cls), ok = false, i;
    for (i = 0; i < br.length; i++) if (br[i].id === S.sub) ok = true;
    if (!ok) S.sub = (br[0] && br[0].id) || "";
    if (S.level == null) S.level = cfg().defaultLevel || 50;
    if (S.paragon == null) S.paragon = cfg().defaultParagon || 0;
    if (!S.tier) S.tier = cfg().defaultTier || "mythical";
    if (!S.roll) S.roll = cfg().defaultRoll || "typical";
  }

  function baseSlot(baseId) {
    var l = (B && B.bases) || [], i;
    for (i = 0; i < l.length; i++) if (l[i].id === baseId) return l[i].slot;
    return "";
  }
  function kindOf(u) {
    if (u && (u.classWeapon || u.superUnique)) return "classWeapon";
    if (u && (u.ashen || (u.id && String(u.id).indexOf("ashen_") === 0))) return "ashen";
    return "unique";
  }
  function uniqueRows(kinds, slot) {
    var l = (B && B.uniques) || [], out = [], i, k, sl;
    for (i = 0; i < l.length; i++) {
      k = kindOf(l[i]);
      if (kinds && kinds.indexOf(k) < 0) continue;
      sl = baseSlot(l[i].baseId) || l[i].slot || "";
      if (slot && sl !== slot) continue;
      out.push({ kind: k, id: l[i].id, name: l[i].name, slot: sl, def: l[i] });
    }
    return out;
  }
  function setRows(sid, slot) {
    var l = (B && B.sets) || [], out = [], i, sl;
    for (i = 0; i < l.length; i++) {
      if (l[i] && l[i].legacy) continue; /* v94c N-TestVendorHideLegacySetWeapons: retired legacy set pieces never listed */
      if (sid && (l[i].setId || l[i].set) !== sid) continue;
      sl = baseSlot(l[i].baseId) || l[i].slot || "";
      if (slot && sl !== slot) continue;
      out.push({ kind: "set", id: l[i].id, name: l[i].name, slot: sl, def: l[i] });
    }
    return out;
  }
  function setList() {
    var out = [], seen = {}, names = ((D().setDefs || {}).sets) || {};
    var l = (B && B.sets) || [], i, sid;
    for (i = 0; i < l.length; i++) {
      sid = l[i] && (l[i].setId || l[i].set);
      if (l[i] && l[i].legacy) continue;
      if (!sid || seen[sid]) continue;
      seen[sid] = 1;
      out.push({ id: sid, name: (names[sid] && names[sid].name) || l[i].setName || sid.replace(/_/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); }) });
    }
    return out;
  }
  function setName(sid) {
    var l = setList(), i;
    for (i = 0; i < l.length; i++) if (l[i].id === sid) return l[i].name;
    return sid || "";
  }

  /* ---------- item building ---------- */
  function rarityOfTier() { return tierDef(S.tier).rarity || "mythical"; }
  function ilvlFor() {
    var cap = ((D().testkitPresets || {}).ilvlCap) || 54;
    return Math.max(1, Math.min(cap, (player() && player().level) || 50, Math.max(cap, S.level || 50)));
  }
  function makeRow(row, ilvl, rarity) {
    var it = null;
    if (!row || !B) return null;
    if (row.kind === "set") {
      if (root.ABSTG && ABSTG.makeSet) it = ABSTG.makeSet(row.def, ilvl, rarity);
    } else if (B.dropUnique) it = B.dropUnique(row.id, ilvl, rarity);
    if (it) it.identified = true;
    return it;
  }
  function lerp(lo, hi, t) {
    if (Math.floor(lo) === lo && Math.floor(hi) === hi) return Math.round(lo + (hi - lo) * t);
    return Math.round((lo + (hi - lo) * t) * 10) / 10;
  }
  function uniqueDefOf(it) {
    var l = (B && B.uniques) || (D().uniques) || [], i;
    if (!it || !it.uniqueId) return null;
    for (i = 0; i < l.length; i++) if (l[i].id === it.uniqueId) return l[i];
    return null;
  }
  /* Roll quality: unique stat ranges (item.uniqueRoll, js/ab-uroll.js) and rolled affixes (affix.roll) are placed at
     t = 0 (poor), 0.5 (typical) or 1 (perfect) inside their legal range. */
  function applyRollQuality(it, rollId) {
    if (!it) return it;
    var t = rollDef(rollId || S.roll).t; if (t == null) t = 0.5;
    var def = uniqueDefOf(it), k, r;
    if (def && def.ranges) {
      var ur = {};
      for (k in def.ranges) {
        r = def.ranges[k];
        if (!Array.isArray(r)) continue;
        if (Array.isArray(r[0])) ur[k] = [lerp(r[0][0], r[0][1], t), lerp(r[1][0], r[1][1], t)];
        else ur[k] = lerp(r[0], r[1], t);
      }
      if (Object.keys(ur).length) it.uniqueRoll = ur;
      if (root.ABCraft && ABCraft.scaleUnique) { try { ABCraft.scaleUnique(it); } catch (e) {} }
    }
    var rc = root.ABPower && ABPower.rollCfg ? ABPower.rollCfg() : { min: 0.8, max: 1 };
    var kk = rc.min + (rc.max - rc.min) * t;
    var pre = D().prefixes || [], suf = D().suffixes || [];
    (it.affixes || []).forEach(function (row) {
      if (!row || row.roll == null) return;
      var src = pre.concat(suf).find(function (x) { return x.id === row.id; });
      if (src && src.mods && root.ABPower && ABPower.scaleRolled) row.mods = ABPower.scaleRolled(JSON.parse(JSON.stringify(src.mods)), kk);
      row.roll = Math.round(kk * 1000) / 1000;
    });
    return it;
  }
  function applyAwakenMax(it) {
    var AW = root.ABAwaken;
    if (!it || !AW || !AW.eligible || !AW.eligible(it)) return it;
    if (AW.testMax) { var r = AW.testMax(player(), it); if (r && r.ok) return it; }
    var cap = AW.maxStage ? AW.maxStage(it) : 0;
    if (!(cap > 0) || !AW.ensure) return it;
    var a = AW.ensure(it);
    a.asleep = false; a.starved = false; a.stage = cap; a.active = null;
    if (it.dormant) it.dormant = false;
    return it;
  }
  function applyMaxUp(it) {
    if (!it || !root.ABForge) return it;
    var F = root.ABForge, guard = 0, n;
    if (F.isNormal && F.isNormal(it) && F.nextRank) {
      while (guard++ < 8) {
        n = F.nextRank(it);
        if (!n || it.rarity === "common" || it.rarity === "magic") break;
        if (F.addRankTemper) F.addRankTemper(it, n);
        it.rarity = n; it.tier = n;
      }
    }
    if (it.temperMax != null) it.temper = it.temperMax;
    return it;
  }
  function finishItem(it) {
    if (!it) return it;
    it.identified = true;
    if (S.maxUp) applyMaxUp(it);
    if (S.awaken) applyAwakenMax(it);
    applyRollQuality(it, S.roll);
    return it;
  }

  /* ---------- storage: Test stash tabs ---------- */
  function isTestTab(t) { return !!(t && t.testStation); }
  function testTabs(p) {
    var L = root.ABLeData;
    var tabs = (L && L.tabs) ? (L.tabs(p) || []) : (p.stash ? [p.stash] : []);
    return tabs.filter(isTestTab);
  }
  function newTestTab(p) {
    var L = root.ABLeData, c = cfg().stashTab || {};
    if (!L || !L.addTab || !L.canBuy || !L.canBuy(p)) return null;
    var t = L.addTab(p, c.cat || "stash", { name: c.name || "Test stash", bought: false });
    if (t) {
      t.testStation = true;
      var n = testTabs(p).length;
      if (n > 1) t.name = (c.name || "Test stash") + " " + n;
    }
    return t;
  }
  function placeInTestStash(p, it) {
    var tabs = testTabs(p), i, t;
    for (i = 0; i < tabs.length; i++) if (B.q(tabs[i], it)) return "stash";
    t = newTestTab(p);
    if (t && B.q(t, it)) return "stash";
    return null;
  }
  function place(p, it) {
    if (S.dest === "bag") {
      if (B.q(p.inventory, it)) return "bag";
      return placeInTestStash(p, it);
    }
    var w = placeInTestStash(p, it);
    if (w) return w;
    return B.q(p.inventory, it) ? "bag" : null;
  }

  /* ---------- actions ---------- */
  function closeBox() {
    var s = o();
    if (!s || !s.ui || !s.ui.selected) return;
    s.ui.selected = null;
    refresh(); /* redraw, or the item box stays on screen over the station */
  }
  function switchClass(p, cls) {
    if (!cls || p.classId === cls) return;
    p.classId = cls;
    if (root.ABTree && ABTree.fresh) p.tree = ABTree.fresh(cls);
    p.skills = {}; p.bar = [null, null, null, null];
  }
  function fullBuild() {
    var p = player(), s = o();
    if (!kitOn() || !p || !TK() || !TK().applyQuickBuild) return T("off");
    defaults();
    var Q = TK().state && TK().state.Q;
    /* Snapshot BEFORE the class switch: applyQuickBuild writes the shared testkit
       backup after it, so that copy would already be the switched character. */
    snapUndo(p);
    switchClass(p, S.cls);
    if (Q) {
      Q.subclass = S.sub;
      Q.level = S.level;
      Q.paragon = S.paragon;
      Q.rarity = rarityOfTier();
      Q.mix = "none";
      Q.awaken = "none";
      Q.confirm = true;
    }
    TK().applyQuickBuild();
    p = player();
    var slots = Object.keys(p.equipment || {});
    slots.forEach(function (k) { if (p.equipment[k]) finishItem(p.equipment[k]); });
    if (p.consume) finishItem(p.consume);
    closeBox();
    if (B && B.se) B.se();
    if (s && s.sheet) { p.hp = s.sheet.life; p.mana = s.sheet.mana; }
    var lb = TK().lastBuild ? TK().lastBuild() : null;
    var setPart = lb && lb.setName ? " " + T("setPart", { name: lb.setName }) : "";
    var awk = (S.awaken ? ", fully awakened" : "") + (S.maxUp ? ", max temper / tier" : "");
    return T("built", {
      cls: className(p.classId), sub: branchName(p.classId, S.sub), level: p.level,
      para: p.paragonLevel ? " P" + p.paragonLevel : "", tier: tierDef(S.tier).label, roll: rollDef(S.roll).label.toLowerCase(),
      awk: awk
    }) + setPart;
  }
  function bulkRows(kind, arg) {
    var bulk = cfg().bulk || [], b = null, i;
    if (kind === "set") return setRows(arg);
    for (i = 0; i < bulk.length; i++) if (bulk[i].id === kind) b = bulk[i];
    if (!b) return [];
    var kinds = b.kinds || null, slot = b.pickSlot ? (arg || S.slot) : (b.slot || "");
    var rows = uniqueRows(kinds ? kinds.filter(function (k) { return k !== "set"; }) : null, slot);
    if (!kinds || kinds.indexOf("set") >= 0) rows = rows.concat(setRows(null, slot));
    return rows;
  }
  function bulkSpawn(kind, arg) {
    var p = player();
    if (!kitOn() || !p) return T("off");
    var rows = bulkRows(kind, arg), ilvl = ilvlFor(), rar = rarityOfTier();
    var n = 0, skip = 0, bag = 0, stash = 0, i, it, w;
    closeBox();
    for (i = 0; i < rows.length; i++) {
      it = makeRow(rows[i], ilvl, rar);
      if (!it) { skip++; continue; }
      finishItem(it);
      it.testStation = true;
      w = place(p, it);
      if (w === "bag") { bag++; n++; }
      else if (w === "stash") { stash++; n++; }
      else skip++;
    }
    if (B && B.se) B.se();
    var what = kind === "set" ? setName(arg) + " set pieces" : labelOfBulk(kind, arg);
    var where = bag && stash ? "the bag and Test stash" : (bag ? "the bag" : "the Test stash");
    if (!n) return rows.length ? T("spawnedFull", { n: 0, want: rows.length, what: what, skip: skip }) : T("spawnedNone", { what: what });
    if (skip) return T("spawnedFull", { n: n, want: rows.length, what: what, skip: skip });
    return T("spawned", { n: n, what: what, where: where });
  }
  function labelOfBulk(kind, arg) {
    var bulk = cfg().bulk || [], i;
    for (i = 0; i < bulk.length; i++) if (bulk[i].id === kind) {
      if (bulk[i].pickSlot) return "items for slot " + slotName(arg || S.slot);
      return String(bulk[i].label || kind).replace(/^All /, "").toLowerCase();
    }
    return kind;
  }
  function slotName(id) {
    var l = cfg().slots || [], i;
    for (i = 0; i < l.length; i++) if (l[i][0] === id) return l[i][1];
    return id;
  }
  function clearTestStash() {
    var p = player(), n = 0;
    if (!p) return "";
    closeBox();
    testTabs(p).forEach(function (t) {
      var keep = (t.items || []).filter(function (it) { return !(it && it.testStation); });
      n += (t.items || []).length - keep.length;
      t.items = keep;
    });
    if (B && B.se) B.se();
    return n ? T("cleared", { n: n }) : T("clearedNone");
  }
  function unequipAll() {
    var p = player(), n = 0, left = 0;
    if (!p) return "";
    closeBox();
    Object.keys(p.equipment || {}).forEach(function (k) {
      var it = p.equipment[k];
      if (!it) return;
      if (B.q(p.inventory, it)) { p.equipment[k] = null; n++; } else left++;
    });
    if (B && B.se) B.se();
    return left ? T("unequipFull", { n: n, left: left }) : T("unequipped", { n: n });
  }
  var undoSnap = null;
  function undoKey() { return ((C && C.STORAGE_PREFIX) || "ashbound-staging:") + (cfg().undoKey || "teststation-undo"); }
  function snapUndo(p) {
    try { undoSnap = JSON.parse(JSON.stringify(p)); } catch (e) { undoSnap = null; return; }
    try { if (root.localStorage) localStorage.setItem(undoKey(), JSON.stringify(undoSnap)); } catch (e) {}
  }
  function loadUndo() {
    if (undoSnap) return undoSnap;
    try { return root.localStorage ? JSON.parse(localStorage.getItem(undoKey()) || "null") : null; } catch (e) { return null; }
  }
  function restore() {
    var s = o(), p = loadUndo();
    if (!s || !p) return T("noBackup");
    if (root.ABZones && ABZones.migrateSave) { try { ABZones.migrateSave({ player: p }); } catch (e) {} }
    s.player = p;
    undoSnap = null;
    try { if (root.localStorage) localStorage.removeItem(undoKey()); } catch (e) {}
    closeBox();
    if (B && B.se) B.se();
    if (s.player.hp != null && s.sheet) { s.player.hp = s.sheet.life; s.player.mana = s.sheet.mana; }
    refresh();
    return T("restored");
  }
  function openPanel() {
    var s = o();
    if (!kitOn() || !s || !s.ui) return false;
    s.ui.panel = "teststation"; s.ui.talk = null;
    closeBox(); /* an item box left open would cover the station buttons */
    refresh();
    return true;
  }

  /* ---------- dummy DPS ---------- */
  function dps() {
    if (!root.ABDummy || !ABDummy.stats) return null;
    try {
      var st = ABDummy.stats(), w = st && st.window;
      if (!w) return null;
      return { d5: w.sum5 / Math.max(w.win, 0.001), all: w.all / Math.max(w.elapsed, 0.001), hits: (w.n5 || 0) };
    } catch (e) { return null; }
  }
  function fmt(n) { n = Math.round(n || 0); return n.toLocaleString ? n.toLocaleString("en-US") : String(n); }
  function dpsHtml() {
    var d = dps();
    if (!d) return '<span class="muted">' + esc(T("noDummy")) + "</span>";
    return '<span data-st-dps5>' + esc(fmt(d.d5)) + '</span> <span class="muted">' + esc(T("dps5")) + '</span> · <span data-st-dpsall>' + esc(fmt(d.all)) + '</span> <span class="muted">' + esc(T("dpsAll")) + "</span>";
  }
  function dpsTick() {
    var pn = document.getElementById("panel");
    if (!pn || !o() || !o().ui || o().ui.panel !== "teststation") { dpsTimer = 0; return; }
    var d = dps(), a = pn.querySelector("[data-st-dps5]"), b = pn.querySelector("[data-st-dpsall]");
    if (d && a) a.textContent = fmt(d.d5);
    if (d && b) b.textContent = fmt(d.all);
    dpsTimer = setTimeout(dpsTick, 1000);
  }

  /* ---------- HTML ---------- */
  function seg(key, list, cur, cls) {
    return '<div class="st-seg' + (cls ? " " + cls : "") + '" role="group">' + list.map(function (x) {
      var id = Array.isArray(x) ? x[0] : (typeof x === "object" ? x.id : x);
      var lab = Array.isArray(x) ? x[1] : (typeof x === "object" ? (x.label || x.name || x.id) : x);
      return '<button type="button" class="btn st-opt' + (String(cur) === String(id) ? " primary" : "") + '" data-st="' + esc(key) + '" data-v="' + esc(id) + '" aria-pressed="' + (String(cur) === String(id) ? "true" : "false") + '">' + esc(lab) + "</button>";
    }).join("") + "</div>";
  }
  function stack(label, ctl) { return '<div class="st-line st-v"><span class="st-lab">' + esc(label) + "</span>" + ctl + "</div>"; }
  function line(label, ctl) { return '<div class="st-line"><span class="st-lab">' + esc(label) + "</span>" + ctl + "</div>"; }
  function toggle(key, label, on) {
    return '<button type="button" class="btn st-tog' + (on ? " primary" : "") + '" data-st="' + esc(key) + '" aria-pressed="' + (on ? "true" : "false") + '">' + esc(label) + (on ? " ✓" : "") + "</button>";
  }
  function html() {
    root.ABRiftPick && ABRiftPick.trackFields && ABRiftPick.trackFields("station", S, ["cls", "sub", "level", "paragon", "tier", "roll", "awaken", "maxUp", "dest", "slot", "setPick"]);
    if (!kitOn()) return '<p class="small">' + esc(T("off")) + "</p>";
    var p = player();
    if (!p) return '<p class="small">Start a hero first.</p>';
    defaults();
    css();
    var shorts = cfg().classShort || {};
    var h = [], clsList = classes().map(function (c) { return { id: c.id, label: c.name || shorts[c.id] || c.id }; });
    var subs = branches(S.cls).map(function (b) { return { id: b.id, label: b.name || b.id }; });
    h.push('<div class="st" data-ab-scroll-root="teststation">');
    h.push('<div class="st-top"><span class="st-lab">' + esc(T("class")) + "</span>" + seg("cls", clsList, S.cls, "st-classes") + '<span class="st-lab st-destlab">' + esc(T("dest")) + "</span>" + seg("dest", [["stash", T("destStash")], ["bag", T("destBag")]], S.dest, "st-dest") + "</div>");
    h.push('<div class="st-col st-c1" data-ab-scroll-root="st-c1">');
    h.push(stack(T("subclass"), seg("sub", subs, S.sub)));
    h.push(line(T("level"), seg("level", cfg().levels || [1, 25, 50], S.level)));
    h.push(line(T("paragon"), seg("paragon", cfg().paragon || [0, 50, 100], S.paragon)));
    h.push('<div class="st-c2-undo st-bottom-reset"><button type="button" class="btn st-opt" data-st="restore">' + esc(T("restore")) + "</button>");
    h.push('<button type="button" class="btn st-opt" data-st="cleartest">' + esc(T("clearTest")) + "</button>");
    if (!S.confirmUnequip) h.push('<button type="button" class="btn st-opt" data-st="unequip">' + esc(T("clearWorn")) + "</button>");
    else h.push('<button type="button" class="btn primary st-opt" data-st="unequip-yes">' + esc(T("confirmUnequip")) + '</button><button type="button" class="btn st-opt" data-st="unequip-no">' + esc(T("cancelUnequip")) + '</button>');
    h.push("</div>");
    h.push("</div>");
    h.push('<div class="st-col st-c2" data-ab-scroll-root="st-c2">');
    h.push(line(T("tier"), seg("tier", tiers(), S.tier)));
    h.push(line(T("roll"), seg("roll", rolls(), S.roll)));
    h.push('<div class="st-line st-togs">' + toggle("awaken", T("awaken"), S.awaken) + toggle("maxUp", T("maxUp"), S.maxUp) + "</div>");
    h.push('<button type="button" class="btn primary st-big" data-st="build">' + esc(T("fullBuild")) + "</button>");
    h.push('<span class="st-msg small" data-st-msg aria-live="polite">' + esc(S.msg) + "</span>");
    h.push("</div>");
    h.push('<div class="st-col st-c3" data-ab-scroll-root="st-c3">');
    var bulk = cfg().bulk || [], aw = bulk.find(function (b) { return b.id === "ashenWeapons"; });
    var sl = bulk.find(function (b) { return b.id === "slot"; });
    h.push('<div class="st-seg st-bulkrow">');
    if (aw) h.push('<button type="button" class="btn st-bulk" data-st="bulk" data-v="ashenWeapons">' + esc(aw.label) + "</button>");
    if (sl) h.push('<button type="button" class="btn st-bulk" data-st="bulk" data-v="slot">' + esc(sl.label) + ": " + esc(slotName(S.slot)) + "</button>");
    h.push('</div>');
    if (sl) h.push(seg("slot", cfg().slots || [], S.slot, "st-slots"));
    h.push('<div class="st-sub">' + esc(cfg().setsLabel || "Each complete set") + "</div>");
    h.push('<div class="st-seg st-sets">' + setList().map(function (x) {
      return '<button type="button" class="btn st-opt" data-st="bulkset" data-v="' + esc(x.id) + '">' + esc(x.name) + "</button>";
    }).join("") + bulk.filter(function (b) { return b.id !== "ashenWeapons" && b.id !== "slot"; }).map(function (b) {
      return '<button type="button" class="btn st-opt" data-st="bulk" data-v="' + esc(b.id) + '">' + esc(b.label) + "</button>";
    }).join("") + "</div>");
    h.push("</div>");
    h.push("</div>");
    if (!dpsTimer) dpsTimer = setTimeout(dpsTick, 1000);
    return h.join("");
  }

  function css() {
    if (document.getElementById("ab-station-style")) return;
    var st = document.createElement("style"); st.id = "ab-station-style";
    st.textContent = [
      "#panel .panel-body:has(.st){display:flex;flex-direction:column;overflow:hidden;min-height:0}",
      ".st{display:grid;grid-template-columns:1fr 1fr 1.3fr;grid-template-rows:auto minmax(0,1fr) auto;gap:4px 10px;flex:1 1 auto;min-height:0}",
      ".st-top{grid-column:1 / -1;display:flex;align-items:center;gap:8px}.st-top .st-lab{flex:0 0 auto}",
      ".st-top{grid-row:1;grid-column:1 / -1}.st-c1{grid-row:2;grid-column:1}.st-c2{grid-row:2;grid-column:2}.st-c3{grid-row:2 / 4;grid-column:3}.st-top .st-dest{flex:0 0 120px}.st-top .st-classes{flex:1 1 auto}.st-bottom{grid-row:3;grid-column:1 / 3;overflow:hidden;display:flex;flex-direction:row;align-items:center;gap:10px;min-width:0}.st-bottom-reset{display:flex;gap:6px;flex:1 1 auto}.st-bottom-reset .btn{flex:1 1 0}.st-bottom>.st-status{flex:0 1 auto}",
      ".st-col{display:flex;flex-direction:column;gap:4px;min-height:0;min-width:0;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding-right:2px}",
      ".st-h{margin:0;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#f0c090}",
      ".st-line{display:flex;flex-direction:row;align-items:center;gap:6px;min-width:0}",
      ".st-line>.st-lab{flex:0 0 52px;font-size:11px}",
      ".st-line.st-v{flex-direction:column;align-items:stretch;gap:1px}.st-line.st-v>.st-lab{flex:0 0 auto}",
      ".st-lab{font-size:11px;color:#c4b8a4;line-height:1.1}",
      ".st-seg{display:flex;flex-wrap:wrap;gap:4px;min-width:0}",
      ".st .btn{min-height:44px;min-width:44px;white-space:normal;line-height:1.05;text-align:center;padding:2px 3px;font-size:13px!important}",
      "html.ua-ready.rk #panel .st .btn:not(.icon-x){border-image:none!important;border-image-source:none!important;background:linear-gradient(#2e231a,#1a130e)!important;border:1px solid #8d6840!important;border-radius:8px!important;box-shadow:inset 0 1px 0 rgba(255,220,160,.12)!important;color:#e8d4ae!important;letter-spacing:0!important;padding-left:2px!important;padding-right:2px!important}",
      "html.ua-ready.rk #panel .st .btn.primary:not(.icon-x){background:linear-gradient(#e0954a,#b35a1e)!important;border-color:#f6c27a!important;color:#1b0f06!important;font-weight:800}",
      ".st-opt{flex:1 1 0;min-width:44px}",
      ".st-togs{flex-direction:row;flex-wrap:nowrap}.st-tog{flex:1 1 0;min-width:0}",
      ".st-slots .st-opt{flex:1 1 17%;font-size:12px;padding:2px 1px}",
      ".st-sets .st-opt{flex:1 1 46%}",
      ".st-big{min-height:52px!important;font-weight:800;font-size:16px}",
      ".st-bulk{font-weight:700;width:100%}",
      ".st-wide{width:100%}",
      ".st-sub{font-size:11px;color:#c4b8a4}",
      "html.ua-ready.rk #panel .st .st-c3 .btn:not(.icon-x){min-height:36px!important;padding:1px 2px!important}",
      ".st-c3{gap:3px}.st-c3 .st-seg{gap:3px}.st-c3 .btn{font-size:12px!important}",
      ".st-c3 .st-bulkrow .st-bulk{flex:1 1 0;width:auto;min-width:0}",
      ".st-c3 .st-slots .st-opt{flex:1 1 17%;font-size:11px!important}",
      ".st-c3 .st-sets .st-opt{flex:1 1 17%;font-size:11px!important;line-height:1.05}",
      ".st-c3 .st-sub{font-size:10px;line-height:1}",
      "/* v88y nit 3: while the station is up, an item box and its backdrop are hidden behind the station (its buttons are see-through). A pointerdown over the station area also clears the selection, so the same tap reaches the station control and the box does not come back. */",
      "#panel:has(.st) #detail.item-pop,#panel:has(.st) #detail-compare,#panel:has(.st) #item-pop-back{visibility:hidden!important;pointer-events:none!important}",
      ".st-status{display:flex;align-items:center;gap:10px;min-width:0}.st-dps{display:flex;align-items:center;gap:6px;flex:0 0 auto;font-size:12px}.st-status .st-msg{flex:1 1 auto;min-width:0}",
      ".st .st-dpsr{min-height:32px;padding:0 8px;font-size:11px}",
      ".st-msg{display:block;text-align:center;min-height:0;color:#f0e2c4;font-size:12px;line-height:1.2}"
    ].join("\n");
    document.head.appendChild(st);
  }

  /* ---------- events ---------- */
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function onTap(btn) {
    var k = btn.getAttribute("data-st"), v = btn.getAttribute("data-v");
    if (k === "cls") { S.cls = v; S.sub = ""; defaults(); }
    else if (k === "sub") S.sub = v;
    else if (k === "level") S.level = num(v);
    else if (k === "paragon") S.paragon = num(v);
    else if (k === "tier") S.tier = v;
    else if (k === "roll") S.roll = v;
    else if (k === "awaken") S.awaken = !S.awaken;
    else if (k === "maxUp") S.maxUp = !S.maxUp;
    else if (k === "dest") S.dest = v;
    else if (k === "slot") S.slot = v;
    else if (k === "build") S.msg = fullBuild();
    else if (k === "bulk") S.msg = bulkSpawn(v);
    else if (k === "bulkset") S.msg = bulkSpawn("set", v);
    else if (k === "restore") S.msg = restore();
    else if (k === "cleartest") S.msg = clearTestStash();
    else if (k === "unequip") S.confirmUnequip = true;
    else if (k === "unequip-no") S.confirmUnequip = false;
    else if (k === "unequip-yes") { S.confirmUnequip = false; S.msg = unequipAll(); }
    else if (k === "dpsreset") { if (root.ABDummy && ABDummy.resetMeter) ABDummy.resetMeter(); S.msg = ""; }
    else return;
    refresh();
  }
  var lastTap = 0, lastKey = "", swallowUntil = 0;
  function bind() {
    if (bound || typeof document === "undefined") return;
    bound = true;
    function handler(ev) {
      var btn = ev.target && ev.target.closest && ev.target.closest("[data-st]");
      if (!btn) return;
      var pn = document.getElementById("panel");
      if (!pn || !pn.contains(btn)) return;
      ev.preventDefault(); ev.stopPropagation();
      if (ev.type === "click" && Date.now() < swallowUntil) return;
      if (ev.type === "pointerup") swallowUntil = Date.now() + 800;
      var key = btn.getAttribute("data-st") + ":" + (btn.getAttribute("data-v") || "");
      var now = Date.now();
      if (key === lastKey && now - lastTap < 350) return;
      lastTap = now; lastKey = key;
      if (!kitOn()) return;
      onTap(btn);
    }
    document.addEventListener("pointerup", handler, true);
    document.addEventListener("click", handler, true);
    /* v88y nit 3: an item box opened while the station is up sits over the station (z 79/80 vs panel 4).
       A tap on the station area (even through the box or its backdrop) closes the box on pointerdown,
       so the same tap's pointerup lands on the station control underneath. Taps inside the box itself,
       or anywhere else, behave as before. */
    document.addEventListener("pointerdown", function (ev) {
      var s = o();
      if (!kitOn() || !s || !s.ui || s.ui.panel !== "teststation" || !s.ui.selected) return;
      var t = ev.target;
      if (t && t.closest && t.closest("#detail, .detail.item-pop")) return;
      var pn = document.getElementById("panel");
      if (!pn || pn.classList.contains("hidden")) return;
      var r = pn.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) return;
      s.ui.selected = null;
      refresh();
    }, true);
  }
  /* tray / menu actions tt-st-open: wrap the test kit action router */
  function wrapActs() {
    var tk = TK();
    if (!tk || tk._stationWrapped) return;
    var orig = tk.act;
    tk.act = function (e, t) {
      if (e === "tt-st-open") { openPanel(); return true; }
      return orig ? orig.call(tk, e, t) : false;
    };
    tk._stationWrapped = true;
  }
  bind();
  wrapActs();

  root.ABTestStation = {
    on: kitOn, html: html, open: openPanel, state: S,
    title: function () { return cfg().title || "Build station"; },
    trayLabel: function () { return cfg().trayButton || "Build station"; },
    fullBuild: fullBuild, bulkSpawn: bulkSpawn, clearTestStash: clearTestStash, restore: restore, dps: dps,
    testTabs: function () { return testTabs(player()); },
    lists: { uniques: uniqueRows, sets: setRows, setList: setList },
    applyRollQuality: applyRollQuality
  };
})(typeof window !== "undefined" ? window : this);
