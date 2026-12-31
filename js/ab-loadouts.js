/* Ashbound v93u saved loadouts (MASTER-LIST NEXT 6). Settings and text: data/loadouts.json (ASHBOUND_DATA.loadouts).
   Gear panel > Loadouts tab: 3 slots per hero. Save stores REFERENCES (item uid + name) to the worn gear (incl. the flask slot),
   the charms in the pouch, the trees (slots, points, books), the skill bar and the generator chain. Never item copies.
   Wear builds the whole result, checks it, then commits: items are moved (never copied) from worn slots, pack, any stash tab,
   the shared stash or the cube; displaced items go to the pack, then any stash tab. If anything cannot fit, nothing changes.
   Trees: when the trees change, the game's own tree respec price is charged (level x skillbar.respec.costPerLevel gold). */
(function (root) {
  "use strict";
  var DEF = {
    enabled: true, slots: 3, tab: "Loadouts", defaultName: "Loadout {n}",
    intro: "Save what you wear, your trees and your skill bar. Wear a loadout to swap back.",
    empty: "Empty", save: "Save", saveAgain: "Save again", wear: "Wear", clear: "Clear", sure: "Sure?",
    gearLabel: "{n} items", treeLabel: "Trees: {list}", barLabel: "Bar: {list}",
    saved: "Saved {name}.", cleared: "Cleared {name}.", worn: "Wearing {name}.", already: "You already wear {name}.",
    missing: "Missing: {list}. Those stay as they are.", kept: "Can't wear now: {list}.",
    noRoom: "No room in your pack or stash for the gear you'd take off. Nothing changed.",
    noRoomCharms: "No room in your pack or stash for the charms you'd take out. Nothing changed.",
    treeCost: "Trees changed for {cost} gold.", treeNoGold: "Trees not changed: that costs {cost} gold.",
    nothing: "Nothing saved in {name}.", twoHand: "needs both hands"
  };
  var GEAR = ["helm", "amulet", "weapon", "offhand", "armor", "gloves", "belt", "boots", "ring1", "ring2", "flask"];
  var TREE_BUFFS = ["carillon", "still_water", "bell_resonance", "iron_hymn_hold", "salt_storm", "rhythm", "red_tide", "brine_shield", "twilight_veil", "garden_of_thorns",
    "avatar_of_the_kiln", "life_spite_bulwark", "bastion_rage", "shield_down", "iron_spent", "iron_tithe"];
  var ui = { arm: null, armT: 0, msg: null, msgKind: "" };

  function D() { return (root.ASHBOUND_DATA && root.ASHBOUND_DATA.loadouts) || {}; }
  function C() { var d = D(), o = {}; for (var k in DEF) o[k] = d[k] != null ? d[k] : DEF[k]; return o; }
  function T(k, vars) { var s = String(C()[k] != null ? C()[k] : k); if (vars) for (var v in vars) s = s.split("{" + v + "}").join(String(vars[v])); return s; }
  function on() { return C().enabled !== false; }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function nSlots() { return Math.max(1, Math.min(6, C().slots | 0 || 3)); }
  function defName(i) { return T("defaultName", { n: i + 1 }); }

  function ensure(p) {
    if (!p) return [];
    if (!Array.isArray(p.loadouts)) p.loadouts = [];
    for (var i = 0; i < p.loadouts.length; i++) { if (p.loadouts[i] && typeof p.loadouts[i] !== "object") p.loadouts[i] = null; }
    return p.loadouts;
  }

  // ---- where items are -------------------------------------------------------
  function stashTabs(p) {
    var out = [], seen = [];
    if (root.ABLeData && ABLeData.ensureTabs) ABLeData.ensureTabs(p);
    var tabs = p.stashTabs && Array.isArray(p.stashTabs.tabs) ? p.stashTabs.tabs : [];
    tabs.forEach(function (t) { if (t && Array.isArray(t.items) && seen.indexOf(t) < 0) { seen.push(t); out.push(t); } });
    if (p.stash && Array.isArray(p.stash.items) && seen.indexOf(p.stash) < 0) out.push(p.stash);
    return out;
  }
  function locate(H, uid) {
    var p = H.o.player, k;
    if (!uid) return null;
    for (k in p.equipment) if (p.equipment[k] && p.equipment[k].uid === uid) return { item: p.equipment[k], kind: "equip", slot: k };
    var g = (p.inventory && p.inventory.items || []).find(function (x) { return x && x.uid === uid; });
    if (g) return { item: g, kind: "grid", grid: p.inventory };
    if (p.charms && Array.isArray(p.charms.items)) { g = p.charms.items.find(function (x) { return x && x.uid === uid; }); if (g) return { item: g, kind: "grid", grid: p.charms }; }
    var tabs = stashTabs(p);
    for (var i = 0; i < tabs.length; i++) { g = tabs[i].items.find(function (x) { return x && x.uid === uid; }); if (g) return { item: g, kind: "grid", grid: tabs[i] }; }
    if (p.cube && Array.isArray(p.cube.items)) { g = p.cube.items.find(function (x) { return x && x.uid === uid; }); if (g) return { item: g, kind: "grid", grid: p.cube }; }
    var sh = sharedGrid(H);
    if (sh && Array.isArray(sh.items)) { g = sh.items.find(function (x) { return x && x.uid === uid; }); if (g) return { item: g, kind: "shared", grid: sh }; }
    return null;
  }
  // Ye() parses the shared stash fresh on every call, so one wear keeps ONE copy from start to write-back.
  function sharedGrid(H) { if (H._loShared !== undefined) return H._loShared; return H.Ye ? H.Ye() : null; }
  function takeOut(p, loc) {
    if (loc.kind === "equip") p.equipment[loc.slot] = null;
    else { var a = loc.grid.items.indexOf(loc.item); if (a >= 0) loc.grid.items.splice(a, 1); }
  }
  // every item the hero owns, with where it is (for the duplicate / loss checks and tests)
  function owned(H) {
    var p = H.o.player, out = [];
    for (var k in p.equipment) if (p.equipment[k]) out.push(p.equipment[k]);
    (p.inventory && p.inventory.items || []).forEach(function (x) { out.push(x); });
    ((p.charms && p.charms.items) || []).forEach(function (x) { out.push(x); });
    stashTabs(p).forEach(function (t) { t.items.forEach(function (x) { out.push(x); }); });
    ((p.cube && p.cube.items) || []).forEach(function (x) { out.push(x); });
    var sh = H.Ye && H.Ye(); ((sh && sh.items) || []).forEach(function (x) { out.push(x); });
    return out;
  }

  // ---- snapshot --------------------------------------------------------------
  function treeSnap(p) {
    if (!p.tree || !root.ABTree || !ABTree.active || !ABTree.active(p)) return null;
    return { slots: clone(p.tree.slots || []), pts: clone(p.tree.pts || {}), books: p.tree.books ? clone(p.tree.books) : null };
  }
  function capture(p) {
    var gear = {};
    GEAR.forEach(function (s) { var it = p.equipment && p.equipment[s]; gear[s] = it ? { uid: it.uid, name: it.name || "Item" } : null; });
    var charms = root.ABCharms ? ABCharms.ensure(p) : p.charms;
    return {
      v: 1, at: Date.now(), gear: gear,
      charms: ((charms && charms.items) || []).map(function (c) { return { uid: c.uid, name: c.name || "Charm", x: c.x, y: c.y }; }),
      tree: treeSnap(p), bar: Array.isArray(p.bar) ? p.bar.slice(0, 4) : null,
      genChain: Array.isArray(p.genChain) ? p.genChain.slice() : null
    };
  }

  // ---- trees -----------------------------------------------------------------
  function treeKey(t) {
    if (!t) return "";
    var pts = {}, k; for (k in t.pts || {}) if (t.pts[k]) pts[k] = t.pts[k];
    return JSON.stringify([t.slots || [], pts, t.books || null]);
  }
  function respecCost(p) {
    var r = root.ABSkillBar && ABSkillBar.respecCfg ? ABSkillBar.respecCfg() : { costPerLevel: 40 };
    return Math.max(0, Math.round((p.level || 1) * (r.costPerLevel != null ? r.costPerLevel : 40)));
  }
  function setTree(p, t) {
    p.tree.slots = clone(t.slots); p.tree.pts = clone(t.pts);
    if (t.books) p.tree.books = clone(t.books); else if (p.tree.books) p.tree.books = {};
  }
  function dropTreeBuffs(p) { p.buffs = (p.buffs || []).filter(function (b) { return TREE_BUFFS.indexOf(b.id) < 0; }); }

  // ---- requirements ------------------------------------------------------------
  function ignReq() { var c = root.ASHBOUND_CONFIG; return !!(c && c.STAGING === true && root.ABSTG_IGNORE === true); }
  function wearable(p, it, sheet) {
    if (!it || !it.slot) return false;
    if (root.ABTtpc && ABTtpc.classWhy && ABTtpc.classWhy(p, it)) return false;
    if (p.consume && p.consume.uid === it.uid) return false;
    if (ignReq()) return true;
    if ((p.level || 1) < (it.reqLevel || 1)) return false;
    if (sheet && sheet.str < (it.reqStr || 0)) return false;
    if (sheet && sheet.dex < (it.reqDex || 0)) return false;
    return true;
  }
  function hypo(p, target, tree) {
    var eq = {}; for (var k in p.equipment) eq[k] = p.equipment[k];
    GEAR.forEach(function (s) { eq[s] = target[s] || null; });
    var h = Object.assign({}, p, { equipment: eq });
    if (tree && p.tree) h.tree = Object.assign({}, p.tree, { slots: tree.slots, pts: tree.pts, books: tree.books || p.tree.books });
    return h;
  }

  function sig(p) {
    var a = GEAR.map(function (k) { return p.equipment[k] ? p.equipment[k].uid : "-"; });
    var ch = ((p.charms && p.charms.items) || []).map(function (c) { return c.uid + "@" + c.x + "," + c.y; }).sort();
    return JSON.stringify([a, ch, treeKey(treeSnap(p)), p.bar || []]);
  }
  function backup(H, p) {
    var grids = [];
    function add(g) { if (g && Array.isArray(g.items) && grids.indexOf(g) < 0) grids.push(g); }
    add(p.inventory); add(p.charms); add(p.cube); stashTabs(p).forEach(add);
    var sh = sharedGrid(H); add(sh);
    return {
      eq: Object.assign({}, p.equipment), eqKeys: Object.keys(p.equipment),
      grids: grids.map(function (g) { return { g: g, items: g.items.map(function (it) { return [it, it.x, it.y]; }) }; }),
      tree: clone(p.tree), skills: clone(p.skills), bar: clone(p.bar), barMemory: clone(p.barMemory), genChain: clone(p.genChain),
      gold: p.gold, buffs: (p.buffs || []).slice(), skillPoints: p.skillPoints, sig: sig(p)
    };
  }
  function restore(H, p, b) {
    for (var k in p.equipment) if (b.eqKeys.indexOf(k) < 0) delete p.equipment[k];
    for (var k2 in b.eq) p.equipment[k2] = b.eq[k2];
    b.grids.forEach(function (x) { x.g.items = x.items.map(function (r) { r[0].x = r[1]; r[0].y = r[2]; return r[0]; }); });
    if (b.tree == null) { if (b.tree === null) p.tree = null; } else p.tree = b.tree;
    p.skills = b.skills; p.bar = b.bar; p.gold = b.gold; p.buffs = b.buffs; p.skillPoints = b.skillPoints;
    if (b.barMemory === undefined) delete p.barMemory; else p.barMemory = b.barMemory;
    if (b.genChain === undefined) delete p.genChain; else p.genChain = b.genChain;
    H.se();
  }

  // ---- wear ------------------------------------------------------------------
  function wear(H, i) {
    var o = H.o, p = o.player, list = ensure(p), L = list[i];
    var name = (L && L.name) || defName(i);
    if (!L || !L.gear) return { save: false, touch: true };
    var notes = [], missing = [], kept = [], s;

    var curTree = treeSnap(p), treeChange = false, treeCost = 0, applyTree = false;
    if (L.tree && curTree && treeKey(L.tree) !== treeKey(curTree)) {
      treeChange = true; treeCost = respecCost(p);
      applyTree = (p.gold || 0) >= treeCost;
    }
    var treeAfter = applyTree ? L.tree : curTree;
    H._loShared = H.Ye ? H.Ye() : null;
    var bk = backup(H, p);

    // 1. find wanted gear (undefined = saved item missing: keep what is worn there)
    var want = {}, slot;
    GEAR.forEach(function (sl) {
      var ref = L.gear[sl];
      if (!ref) { want[sl] = null; return; }
      var loc = locate(H, ref.uid);
      if (!loc || loc.item.charm) { missing.push(ref.name || "Item"); want[sl] = undefined; return; }
      want[sl] = loc.item;
    });
    var wantCh = [];
    (L.charms || []).forEach(function (ref) {
      var loc = locate(H, ref.uid);
      if (!loc || !loc.item.charm) { missing.push(ref.name || "Charm"); return; }
      if (wantCh.some(function (w) { return w.item === loc.item; })) return;
      wantCh.push({ item: loc.item, x: ref.x, y: ref.y });
    });

    // 2. target equipment
    var target = {}, claimed = [];
    GEAR.forEach(function (sl) { if (want[sl]) claimed.push(want[sl]); });
    GEAR.forEach(function (sl) {
      if (want[sl] === undefined) { var cur = p.equipment[sl] || null; target[sl] = cur && claimed.indexOf(cur) < 0 ? cur : null; }
      else target[sl] = want[sl];
    });
    if (target.weapon && target.weapon.hands === 2 && target.offhand) {
      if (want.offhand) kept.push((target.offhand.name || "Item") + " (" + T("twoHand") + ")");
      target.offhand = null;
    }
    var used = [];
    GEAR.forEach(function (sl) { var it = target[sl]; if (!it) return; if (used.indexOf(it) >= 0) target[sl] = null; else used.push(it); });

    // 3. requirement pass on the final setup (final trees, final gear)
    var tries = 0, changed = true;
    while (changed && tries++ < 8) {
      changed = false;
      var sheet = H.Re(hypo(p, target, treeAfter));
      for (var gi = 0; gi < GEAR.length; gi++) {
        s = GEAR[gi]; var it = target[s];
        if (!it || it !== want[s] || it === bk.eq[s]) continue;
        if (!wearable(p, it, sheet)) {
          kept.push(it.name || "Item");
          var cur2 = bk.eq[s] || null;
          var taken = GEAR.some(function (o2) { return o2 !== s && target[o2] === cur2; });
          target[s] = cur2 && !taken ? cur2 : null;
          if (s === "weapon" && target[s] && target[s].hands === 2) target.offhand = null;
          changed = true;
        }
      }
    }

    // 4. move items
    var touchedShared = false;
    var targetList = GEAR.map(function (k) { return target[k]; }).filter(Boolean);
    var curWorn = [];
    for (var ek in p.equipment) if (p.equipment[ek]) curWorn.push({ slot: ek, item: p.equipment[ek] });
    targetList.forEach(function (item) {
      var loc = locate(H, item.uid); if (!loc) return;
      if (loc.kind === "shared") touchedShared = true;
      takeOut(p, loc);
    });
    var displaced = [];
    curWorn.forEach(function (w) {
      if (targetList.indexOf(w.item) < 0 && p.equipment[w.slot] === w.item) { p.equipment[w.slot] = null; displaced.push(w.item); }
    });
    for (var ek2 in p.equipment) if (GEAR.indexOf(ek2) < 0 && p.equipment[ek2] && targetList.indexOf(p.equipment[ek2]) >= 0) p.equipment[ek2] = null;
    GEAR.forEach(function (k) { p.equipment[k] = target[k] || null; });

    var displacedCh = [];
    var pouch = root.ABCharms ? ABCharms.ensure(p) : p.charms;
    if (pouch && Array.isArray(L.charms)) {
      var wantItems = wantCh.map(function (w) { return w.item; });
      wantCh.forEach(function (w) { var loc = locate(H, w.item.uid); if (loc) { if (loc.kind === "shared") touchedShared = true; takeOut(p, loc); } });
      pouch.items.slice().forEach(function (c) { if (wantItems.indexOf(c) < 0) { pouch.items.splice(pouch.items.indexOf(c), 1); displacedCh.push(c); } });
      wantCh.forEach(function (w) {
        var c = w.item;
        if (w.x != null && H.Yo(pouch, c, w.x, w.y)) { c.x = w.x; c.y = w.y; pouch.items.push(c); return; }
        var sp = H.ca(pouch, c);
        if (sp) { c.x = sp.x; c.y = sp.y; pouch.items.push(c); } else { kept.push(c.name || "Charm"); displacedCh.push(c); }
      });
    }
    var fail = null;
    displaced.concat(displacedCh).forEach(function (item) {
      if (fail) return;
      if (H.q(p.inventory, item)) return;
      var tabs = stashTabs(p);
      for (var t = 0; t < tabs.length; t++) if (H.q(tabs[t], item)) return;
      fail = displacedCh.indexOf(item) >= 0 ? "noRoomCharms" : "noRoom";
    });
    if (fail) { restore(H, p, bk); ui.msg = T(fail); ui.msgKind = "bad"; return { save: false }; }
    if (touchedShared && H.wn && H._loShared) H.wn(H._loShared);

    // 5. trees + skill bar
    if (applyTree) {
      setTree(p, root.ABSpellBooks && ABSpellBooks.loadoutTree ? ABSpellBooks.loadoutTree(p, L.tree) : L.tree); /* r429: loadouts cannot learn or forget a Spellbook tree */
      p.gold -= treeCost;
      dropTreeBuffs(p);
      notes.push(T("treeCost", { cost: treeCost }));
    } else if (treeChange) notes.push(T("treeNoGold", { cost: treeCost }));
    var treesApplied = !treeChange || applyTree;
    if (root.ABTree && ABTree.active && ABTree.active(p)) ABTree.derive(p);
    if (treesApplied && Array.isArray(L.bar)) {
      var sk = p.skills || {};
      p.bar = [0, 1, 2, 3].map(function (b) { var id = L.bar[b]; return id && (sk[id] || 0) > 0 ? id : null; });
      if (L.genChain) p.genChain = L.genChain.slice(); else delete p.genChain;
      delete p.barMemory;
    }
    H.se();
    if (o.ui) { o.ui.selected = null; o.ui.explain = null; }

    var same = bk.sig === sig(p);
    var msg = same && !missing.length && !kept.length && !notes.length ? T("already", { name: name }) : T("worn", { name: name });
    if (missing.length) msg += " " + T("missing", { list: missing.join(", ") });
    if (kept.length) msg += " " + T("kept", { list: kept.join(", ") });
    if (notes.length) msg += " " + notes.join(" ");
    ui.msg = msg; ui.msgKind = missing.length || kept.length || (treeChange && !applyTree) ? "bad" : "good";
    return {};
  }

  // ---- actions ---------------------------------------------------------------
  function act(name, d, H) {
    if (!on() || typeof name !== "string" || name.slice(0, 3) !== "lo-") return null;
    var p = H.o.player; if (!p) return { save: false };
    var list = ensure(p), i = Number(d && d.i) || 0;
    if (i < 0 || i >= nSlots()) return { save: false };
    var L = list[i], nm = (L && L.name) || defName(i);
    if (name === "lo-save") {
      var keepName = L && L.name;
      list[i] = capture(p); list[i].name = keepName || defName(i);
      ui.arm = null; ui.msg = T("saved", { name: list[i].name }); ui.msgKind = "good";
      return {};
    }
    if (name === "lo-wear") { ui.arm = null; return wear(H, i); }
    if (name === "lo-clear") {
      if (!L) return { save: false };
      if (ui.arm !== i || Date.now() - ui.armT > 4000) { ui.arm = i; ui.armT = Date.now(); return { save: false }; }
      list[i] = null; ui.arm = null; ui.msg = T("cleared", { name: nm }); ui.msgKind = "good";
      return {};
    }
    return { save: false };
  }

  // ---- panel -----------------------------------------------------------------
  function treeNames(t) {
    if (!t) return "";
    return (t.slots || []).filter(function (id) { return (t.pts || {})[id] > 0; }).map(function (id) {
      var def = root.ABTree && ABTree.treeDef ? ABTree.treeDef(id) : null;
      return ((def && def.name) || id) + " " + t.pts[id];
    }).join(", ");
  }
  function skillName(id) {
    try { var d = root.ASHBOUND_DATA && ASHBOUND_DATA.skills; var s = d && (Array.isArray(d) ? d.find(function (x) { return x.id === id; }) : d[id]); return (s && s.name) || id; } catch (e) { return id; }
  }
  function summary(L) {
    var n = GEAR.filter(function (k) { return L.gear && L.gear[k]; }).length + ((L.charms || []).length);
    var parts = [T("gearLabel", { n: n })];
    var tn = treeNames(L.tree); if (tn) parts.push(T("treeLabel", { list: tn }));
    var bar = (L.bar || []).filter(Boolean).map(skillName);
    if (bar.length) parts.push(T("barLabel", { list: bar.join(", ") }));
    return parts.join(" \u00b7 ");
  }
  function panelHtml(H) {
    style();
    var p = H.o.player, list = ensure(p), rows = "";
    for (var i = 0; i < nSlots(); i++) {
      var L = list[i], nm = (L && L.name) || defName(i);
      var armed = ui.arm === i && Date.now() - ui.armT <= 4000;
      rows += '<div class="lo-row' + (L ? "" : " is-empty") + '" data-lo="' + i + '">' +
        '<div class="lo-info"><b class="lo-name">' + esc(nm) + '</b><span class="lo-sum">' + esc(L ? summary(L) : T("empty")) + "</span></div>" +
        '<div class="lo-btns">' +
        (L ? '<button type="button" class="btn slim primary" data-act="lo-wear" data-i="' + i + '">' + esc(T("wear")) + "</button>" : "") +
        '<button type="button" class="btn slim" data-act="lo-save" data-i="' + i + '">' + esc(L ? T("saveAgain") : T("save")) + "</button>" +
        (L ? '<button type="button" class="btn slim lo-clear' + (armed ? " is-armed" : "") + '" data-act="lo-clear" data-i="' + i + '">' + esc(armed ? T("sure") : T("clear")) + "</button>" : "") +
        "</div></div>";
    }
    return '<div class="lo-board" id="lo-board"><p class="small lo-intro">' + esc(T("intro")) + "</p>" + rows +
      (ui.msg ? '<p class="small lo-msg' + (ui.msgKind === "bad" ? " is-bad" : "") + '" id="lo-msg">' + esc(ui.msg) + "</p>" : "") + "</div>";
  }
  function tabHtml(active) {
    if (!on()) return "";
    style();
    return '<button class="btn slim ' + (active ? "primary" : "") + '" data-act="tab" data-tab="loadouts" id="tab-loadouts">' + esc(T("tab")) + "</button>";
  }
  function style() {
    if (typeof document === "undefined" || document.getElementById("ab-loadouts-css")) return;
    var s = document.createElement("style"); s.id = "ab-loadouts-css";
    s.textContent = [
      "#panel .lo-board{display:flex;flex-direction:column;gap:6px;padding:2px 4px;}",
      "#panel .lo-intro{margin:0 0 2px;opacity:.85;}",
      "#panel .lo-row{display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid rgba(200,150,90,.35);border-radius:8px;background:rgba(20,12,8,.45);}",
      "#panel .lo-info{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;}",
      "#panel .lo-name{font-size:15px;}",
      "#panel .lo-sum{font-size:12px;opacity:.85;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      "#panel .lo-row.is-empty .lo-sum{opacity:.55;font-style:italic;}",
      "#panel .lo-btns{display:flex;gap:6px;flex:0 0 auto;}",
      "#panel .lo-btns .btn{min-height:44px;min-width:64px;}",
      "#panel .lo-clear.is-armed{background:#7a2a1a;}",
      /* v93u: six Gear tabs must stay on one line in the top bar (phone landscape, island insets): tighter side padding + gap */
      "html body[data-inv-profile=phoneLandscape] #panel:has(.gear-board) > .tabs:has(> #tab-loadouts){gap:6px;flex-wrap:nowrap;}",
      "html body[data-inv-profile=phoneLandscape] #panel:has(.gear-board) > .tabs:has(> #tab-loadouts) > .btn{padding-left:6px;padding-right:6px;}",
      "#panel .lo-msg{margin:2px 0 0;color:#cfe8b0;}",
      "#panel .lo-msg.is-bad{color:#f0b090;}"
    ].join("\n");
    document.head.appendChild(s);
  }

  root.ABLoadouts = { on: on, act: act, panelHtml: panelHtml, tabHtml: tabHtml, capture: capture, ensure: ensure, locate: locate, owned: owned, _ui: ui, GEAR: GEAR };
})(typeof window !== "undefined" ? window : self);
