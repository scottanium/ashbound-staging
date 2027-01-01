/* v88o STAGING test kit: Quick build, Test Vendor, Test Grounds travel.
   Loaded only when ASHBOUND_CONFIG.STAGING === true (with the test tools).
   Every action and every panel is also gated on data/forge.json testKit.enabled.
   When the kit is off the buttons, vendor, zone and waypoint are unreachable. */
(function (root) {
  "use strict";
  var C = root.ASHBOUND_CONFIG, B = root.ABSTG_BRIDGE;
  var Q = { level: 50, paragon: 0, rarity: "legendary", mix: "none", awaken: "none", subclass: "", confirm: false, msg: "" };
  var V = { q: "", cat: "all", slot: "", rarity: "rare", ilvl: 20, exact: "", pick: "", msg: "", listTop: 0, awaken: "none", awakenLevel: 1, maxUp: false, preview: null };

  function D() { return root.ASHBOUND_DATA || {}; }
  function forgeKit() { return ((D().forge || {}).testKit) || {}; }
  function on() { return !!(C && C.STAGING === true && forgeKit().enabled === true); }
  function P() { return D().testkitPresets || {}; }
  function G() { return D().testGrounds || {}; }
  function groundsId() { return G().id || "test_grounds"; }
  function T(k, bag) {
    var s = (P().text || {})[k] || (G().text || {})[k] || k;
    return String(s).replace(/\{(\w+)\}/g, function (_, n) { return bag && bag[n] != null ? bag[n] : ""; });
  }
  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function S() { return B && B.o; }
  function player() { var o = S(); return o && o.player; }

  function syncZones() {
    var z = G().zone, id = groundsId(), L = (D().zones || []);
    if (B && B.zones && B.zones !== L) L = B.zones;
    var i, idx = -1;
    for (i = 0; i < L.length; i++) if (L[i] && L[i].id === id) { idx = i; break; }
    if (on() && z) {
      if (idx < 0) L.push(z);
    } else if (idx >= 0) L.splice(idx, 1);
    if (root.ABZones && ABZones.syncTownSpot) ABZones.syncTownSpot();
    return L;
  }

  function backupKey() {
    var pref = (C && C.STORAGE_PREFIX) || "ashbound-staging:";
    return pref + (P().backupKey || "testkit-backup");
  }
  function hasBackup() {
    try { return !!(root.localStorage && localStorage.getItem(backupKey())); } catch (e) { return false; }
  }
  function qbSlotKey() { return ((C && C.STORAGE_PREFIX) || "ashbound-staging:") + "testkit-slot-qb"; }
  function backupBag() {
    var p = player(), o = S();
    if (!p) return null;
    return { at: Date.now(), slot: o && o.slot, name: p.name, classId: p.classId, level: p.level, paragonLevel: p.paragonLevel || 0, label: "Quick build backup", player: JSON.parse(JSON.stringify(p)) };
  }
  function backupNow() {
    if (!player() || !root.localStorage) return false;
    try {
      var bag = backupBag();
      if (!bag) return false;
      localStorage.setItem(backupKey(), JSON.stringify(bag));
      localStorage.setItem(qbSlotKey(), JSON.stringify(bag));
      return true;
    } catch (e) { return false; }
  }
  function restoreBackup() {
    var o = S();
    if (!o || !root.localStorage) return false;
    var raw;
    try { raw = JSON.parse(localStorage.getItem(backupKey()) || "null"); } catch (e) { return false; }
    if (!raw || !raw.player) return false;
    var p = raw.player;
    if (root.ABZones && ABZones.migrateSave) ABZones.migrateSave({ player: p });
    o.player = p;
    if (typeof root.Lr === "function") { /* not exposed */ }
    if (B.se) B.se();
    if (p.hp != null && o.sheet) { p.hp = o.sheet.life; p.mana = o.sheet.mana; }
    return true;
  }

  function classPreset(p) {
    var all = P().classes || {};
    return all[(p && p.classId) || ""] || all.cinder_warden || { weapon: "salt_saber", trees: [], stats: { vitality: 1 } };
  }

  function branchList(classId) {
    var bag = D().branches || [], out = [], i, c = classId || "";
    for (i = 0; i < bag.length; i++) if (bag[i] && bag[i].classId === c) out.push(bag[i]);
    return out;
  }
  function defaultSubclass(classId) {
    var b = branchList(classId);
    return (b[0] && b[0].id) || "";
  }
  function currentSubclass(p) {
    var cls = (p && p.classId) || "";
    var id = Q.subclass || "";
    var list = branchList(cls), i;
    for (i = 0; i < list.length; i++) if (list[i].id === id) return id;
    id = defaultSubclass(cls);
    Q.subclass = id;
    return id;
  }
  function branchName(classId, id) {
    var list = branchList(classId), i;
    for (i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name || id;
    return id || "";
  }
  function subclassPreset(p) {
    var base = classPreset(p), cls = (p && p.classId) || "", bid = currentSubclass(p);
    var bag = ((P().builds || {})[cls] || {})[bid] || {};
    var trees = bag.trees && bag.trees.length ? bag.trees : (bid ? [bid].concat(base.trees || []) : (base.trees || []));
    return {
      weapon: bag.weapon || base.weapon,
      trees: trees,
      stats: bag.stats || base.stats || { vitality: 1 },
      primaryTo: bag.primaryTo != null ? bag.primaryTo : base.primaryTo,
      set: bag.set || null,
      uniques: bag.uniques || {},
      genChain: bag.genChain || null,
      bar: bag.bar || null,
      meetClassWeaponReqs: !!bag.meetClassWeaponReqs,
      charms: bag.charms || null,
      sockets: bag.sockets || null
    };
  }

  function capIlvl(n) {
    var cap = P().ilvlCap || 54;
    return Math.max(1, Math.min(cap, n | 0));
  }
  /* v91d rollctl (Scott pt1564u): test gear matches real gear. Non-class items top out at the rift drop cap,
     power.endgame.riftMlvl.max (54). Class weapons only exist at rules.classWeapon.ilvl (80, js/ab-ttpc.js lockClassWeapon).
     Quick build keeps its own capIlvl (testkitPresets.ilvlCap). */
  function riftIlvlMax() {
    var m = ((((D().power || {}).endgame) || {}).riftMlvl || {}).max;
    return m > 0 ? m : (P().ilvlCap || 54);
  }
  function cwIlvlTop() { return (root.ABTtpc && ABTtpc.cwIlvl) ? ABTtpc.cwIlvl() : 80; }
  function rowIsClassWeapon(row, it) {
    if (row && (row.kind === "classWeapon" || (row.def && (row.def.classWeapon || row.def.superUnique)))) return true;
    if (it && (it.classWeapon || it.superUnique)) return true;
    return false;
  }
  /* ceiling of the item level box for the picked row (no pick: the non-class ceiling) */
  function vendorIlvlCeiling(row, it) { return rowIsClassWeapon(row, it) ? cwIlvlTop() : riftIlvlMax(); }
  function capVendorIlvl(n, row, it) { return Math.max(1, Math.min(vendorIlvlCeiling(row, it), n | 0)); }
  function pickedRow() { return V.pick ? catalog().find(function (r) { return r.id === V.pick; }) : null; }

  function setLevelAndParagon(p, level, para) {
    var maxL = (B && B.maxLevel) || (root.ABProgress && ABProgress.maxLevel && ABProgress.maxLevel()) || 50;
    var L = Math.max(1, Math.min(maxL, level | 0));
    var capP = 100;
    if (root.ABProgress && ABProgress.para) {
      var lim = ABProgress.para().levelLimit;
      if (typeof lim === "number") capP = lim;
    }
    para = Math.max(0, Math.min(capP, para | 0));
    var cls = (D().classes && (D().classes.classes || D().classes).find && (D().classes.classes || D().classes).find(function (c) { return c.id === p.classId; })) || null;
    if (!cls) {
      var list = D().classes;
      if (list && list.classes) list = list.classes;
      if (Array.isArray(list)) cls = list.find(function (c) { return c.id === p.classId; });
    }
    if (cls && cls.base) {
      p.base = { strength: cls.base.strength || 0, dexterity: cls.base.dexterity || 0, vitality: cls.base.vitality || 0, energy: cls.base.energy || 0 };
    }
    p.level = L; p.xp = 0;
    p.paragonLevel = 0; p.paragonXp = 0;
    var statPer = (B && B.perLevel && B.perLevel.stat) || (root.ABProgress && ABProgress.statPerLevel && ABProgress.statPerLevel()) || 5;
    var pStat = (root.ABProgress && ABProgress.paragonStatPerLevel && ABProgress.paragonStatPerLevel()) || 5;
    p.statPoints = statPer * (L - 1);
    if (para > 0) {
      if (root.ABProgress && ABProgress.addParagonLevels) ABProgress.addParagonLevels(p, para);
      else { p.paragonLevel = para; p.statPoints += pStat * para; }
    }
    p.skillPoints = 0;
    p.tree && (p.tree.testBonus = 0);
  }

  /* v90m2: read the class weapon's real Strength / Dexterity requirements from unique + base data.
     A preset with meetClassWeaponReqs spends only the points needed to meet those, then the usual weights. */
  function classWeaponStatReqs(p) {
    var cls = (p && p.classId) || "", list = D().uniques || [], bases = D().itemBases || [];
    var reqs = { strength: 0, dexterity: 0 }, i, j, u, b, rs, rd;
    for (i = 0; i < list.length; i++) {
      u = list[i];
      if (!u || !u.classWeapon || u.classId !== cls) continue;
      b = null;
      if (u.baseId) {
        for (j = 0; j < bases.length; j++) if (bases[j] && bases[j].id === u.baseId) { b = bases[j]; break; }
      }
      rs = (u.reqStr != null ? u.reqStr : ((b && b.reqStr) || 0)) | 0;
      rd = (u.reqDex != null ? u.reqDex : ((b && b.reqDex) || 0)) | 0;
      if (rs > reqs.strength) reqs.strength = rs;
      if (rd > reqs.dexterity) reqs.dexterity = rd;
    }
    return reqs;
  }
  /* v90o: the REAL class weapon of this hero, built the way the Test Vendor builds it (same drop path, rarity, awakening),
     so its requirement is the final one the equip check will read (item.reqStr / item.reqDex after tier scaling), not the data default. */
  function realClassWeapons(p) {
    var cls = (p && p.classId) || "", list = D().uniques || [], out = [], i, it, rar = Q.rarity || P().defaultRarity || "legendary";
    if (!B || !B.dropUnique) return out;
    for (i = 0; i < list.length; i++) {
      if (!list[i] || !list[i].classWeapon || list[i].classId !== cls) continue;
      try { it = B.dropUnique(list[i].id, capIlvl(p.level || 1), rar); } catch (e) { it = null; }
      if (!it) continue;
      if (Q.awaken === "full") { try { applyMaxUpgrades(it); applyAwaken(it, "full"); } catch (e2) {} }
      out.push(it);
    }
    return out;
  }
  /* v90n: after gear is rolled, every worn item must be ACTIVE (sheet.activeUids, the game's own requirement test in index.html Re).
     An inactive item gets the Strength / Dexterity it is short moved in: unspent points first, then from the donor stats in
     data testkit-presets.json meetWornDonors order (v90o: Vitality first, then the others by size; never the stat being raised).
     "have" is measured with the item taken off, because the game discounts the item's own Strength / Dexterity bonus.
     v90o: the hero's own class weapon (built for real, awakening included) is checked too, as if it replaced the worn weapon,
     so the Quick build can always equip it. Data: testkit-presets.json meetWornReqs, meetClassWeapon, meetWornDonors. */
  function meetWornReqs(p) {
    var o = S(), eq = p && p.equipment, keys = ["strength", "dexterity"], iter, slot, it, k, have, need, take, donor, n, changed, act, list, d, saved, order, j, cand;
    if (P().meetWornReqs === false || !o || !eq || !B || !B.se) return 0;
    var moved = 0, extra = (P().meetClassWeapon === false) ? [] : realClassWeapons(p).filter(function (w) { return (w.reqLevel || 1) <= (p.level || 1); });
    order = P().meetWornDonors || ["vitality", "energy", "strength", "dexterity"];
    function haveWithout(slotKey) {
      var held = eq[slotKey], r;
      delete eq[slotKey]; B.se(); r = { strength: o.sheet.str, dexterity: o.sheet.dex };
      if (held) eq[slotKey] = held;
      return r;
    }
    for (iter = 0; iter < 8; iter++) {
      B.se(); act = (o.sheet && o.sheet.activeUids) || null;
      if (!act) return moved;
      list = [];
      for (slot in eq) { it = eq[slot]; if (it && it.slot && act.indexOf(it.uid) < 0) list.push({ it: it, slot: slot }); }
      for (j = 0; j < extra.length; j++) list.push({ it: extra[j], slot: "weapon", cw: true });
      changed = false;
      for (n = 0; n < list.length; n++) {
        it = list[n].it; have = haveWithout(list[n].slot);
        /* the class weapon must be wearable from the hero's own points alone (not only while other gear's Strength is on), so swapping gear never locks it */
        if (list[n].cw) have = { strength: Math.min(have.strength, p.base.strength || 0), dexterity: Math.min(have.dexterity, p.base.dexterity || 0) };
        for (k = 0; k < keys.length; k++) {
          need = (it[k === 0 ? "reqStr" : "reqDex"] || 0) - (have[keys[k]] || 0);
          if (!(need > 0)) continue;
          take = Math.min(need, p.statPoints | 0);
          if (take > 0) { p.base[keys[k]] += take; p.statPoints -= take; need -= take; moved += take; changed = true; }
          for (j = 0; j < order.length && need > 0; j++) {
            donor = order[j];
            if (donor === keys[k] || !(p.base[donor] > 1)) continue;
            d = Math.min(need, p.base[donor] - 1);
            p.base[donor] -= d; p.base[keys[k]] += d; need -= d; moved += d; changed = true;
          }
        }
      }
      if (!changed) break;
    }
    B.se();
    return moved;
  }
  function spendStats(p, preset) {
    var w = preset.stats || {}, order = P().statOrder || ["strength", "dexterity", "vitality", "energy"];
    var total = 0, k;
    for (k in w) if (w[k] > 0) total += w[k];
    if (total <= 0) { w = { vitality: 1 }; total = 1; }
    var left = p.statPoints | 0, i, n, got = 0, need, add;
    if (preset && preset.meetClassWeaponReqs && P().meetClassWeapon === false) {
      /* v90o: with meetClassWeapon on (default) meetWornReqs does this after gear, from the real item, taking points from Vitality first */
      need = classWeaponStatReqs(p);
      for (i = 0; i < order.length; i++) {
        k = order[i];
        if (!(need[k] > 0) || left <= 0) continue;
        add = need[k] - (p.base[k] || 0);
        if (add < 0) add = 0;
        if (add > left) add = left;
        if (add > 0) {
          p.base[k] = (p.base[k] || 0) + add;
          p.statPoints -= add;
          left = p.statPoints;
        }
      }
    }
    /* v90o-diag: every share is taken from the SAME pool (the points left after any class-weapon pre-spend), so a 0.7 / 0.3 preset
       really gives 70% / 30%. Before, each later stat took its weight of what was LEFT after the earlier ones (0.3 of the remaining 30% = 9%),
       and the remainder fell back on the first weighted stat, so Strength builds got about 91% Strength (Brand at P100: Str 703, Vit 87). */
    var pool = left, lastW = -1;
    for (i = 0; i < order.length; i++) if (w[order[i]] > 0) lastW = i;
    for (i = 0; i < order.length; i++) {
      k = order[i];
      if (!(w[k] > 0) || left <= 0) continue;
      n = (i === lastW) ? left : Math.floor(pool * (w[k] / total) + 0.0001);
      if (n > left) n = left;
      p.base[k] = (p.base[k] || 0) + n;
      p.statPoints -= n;
      got += n;
      left = p.statPoints;
    }
    if (p.statPoints > 0) {
      k = order.find(function (s) { return w[s] > 0; }) || "vitality";
      p.base[k] = (p.base[k] || 0) + p.statPoints;
      p.statPoints = 0;
    }
  }

  function treePriority(p, preset) {
    var pref = (preset && preset.trees) || [], slots = [], i, out = [], seen = {};
    if (root.ABTree && ABTree.slotTrees && p && p.tree) {
      var st = ABTree.slotTrees(p) || [];
      for (i = 0; i < st.length; i++) if (st[i] && st[i].id) slots.push(st[i].id);
    }
    function add(id) { if (id && !seen[id]) { seen[id] = 1; out.push(id); } }
    for (i = 0; i < pref.length; i++) add(pref[i]);
    for (i = 0; i < slots.length; i++) add(slots[i]);
    return out;
  }
  function canSpendTree(p, id) {
    if (!root.ABTree || !ABTree.canSpend) return false;
    var c = ABTree.canSpend(p, id);
    return !!(c && (c === true || c.ok === true));
  }
  function resetTreesToPreset(p, preset) {
    /* v88r t1119u: Quick build must drop learned skill-book / crown trees (even with 0 points) and clear p.tree.books, then start from the class (preset) slots. resetFree only zeros points and leaves the book equipped. */
    if (!root.ABTree) return;
    var fresh = ABTree.fresh && ABTree.fresh(p.classId);
    if (fresh) p.tree = fresh;
    else if (ABTree.resetFree) ABTree.resetFree(p);
    if (p.tree) p.tree.books = {};
    if (ABTree.derive) ABTree.derive(p);
  }
  /* v90m2: a subclass preset may pin the generator chain (big button) and the 1-4 skill bar.
     Missing fields leave the default fill / "tree with the most points" chain alone.
     A short bar list leaves the remaining slots empty (remembered with the empty token so auto-fill does not put leftover melee actives there). */
  function applyPresetBarAndGens(p, preset) {
    var skillOf = root.ASHBOUND && ASHBOUND.skill, i, id, bar, mem, emptyTok;
    if (preset && Array.isArray(preset.genChain) && preset.genChain.length) {
      if (root.ABGen && ABGen.setChain) ABGen.setChain(p, preset.genChain);
      else p.genChain = preset.genChain.slice();
    }
    if (preset && Array.isArray(preset.bar) && preset.bar.length) {
      emptyTok = ((((root.ASHBOUND_DATA || {}).skillbar || {}).headerBar || {}).keepEmptyToken) || "__empty__";
      bar = [null, null, null, null];
      mem = [null, null, null, null];
      for (i = 0; i < 4; i++) {
        id = preset.bar[i];
        if (id) { bar[i] = id; mem[i] = null; }
        else mem[i] = emptyTok;
      }
      p.bar = bar;
      p.barMemory = mem;
    } else {
      p.bar = [null, null, null, null];
    }
    if (root.ABSkillBar && ABSkillBar.fill) ABSkillBar.fill(p, skillOf);
  }
    function spendTrees(p, preset) {
    if (!root.ABTree || !ABTree.active) return;
    if (!ABTree.active(p) && ABTree.fresh) p.tree = ABTree.fresh(p.classId);
    if (!ABTree.active(p)) return;
    resetTreesToPreset(p, preset);
    var trees = treePriority(p, preset), i, guard = 0, progressed;
    var cap = (preset && preset.primaryTo != null) ? preset.primaryTo : ((ABTree.ultAt && ABTree.ultAt()) || 40);
    /* fill the first tree up to primaryTo (the ultimate gate), then each later tree, then dump leftovers anywhere that will take them */
    while (trees[0] && canSpendTree(p, trees[0]) && (p.tree.pts[trees[0]] || 0) < cap && guard++ < 200) ABTree.spend(p, trees[0]);
    for (i = 1; i < trees.length && guard < 200; i++) {
      while (canSpendTree(p, trees[i]) && guard++ < 200) ABTree.spend(p, trees[i]);
    }
    while (((ABTree.freePoints && ABTree.freePoints(p)) || 0) > 0 && guard++ < 240) {
      progressed = false;
      for (i = 0; i < trees.length; i++) {
        if (canSpendTree(p, trees[i])) { ABTree.spend(p, trees[i]); progressed = true; break; }
      }
      if (!progressed) break;
    }
    if (ABTree.derive) ABTree.derive(p);
    applyPresetBarAndGens(p, preset);
  }

  function baseById(id) {
    var list = (B && B.bases) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function bestBase(slot, ilvl, preferId) {
    var pref = preferId && baseById(preferId);
    if (pref && pref.slot === (slot === "ring1" || slot === "ring2" ? "ring" : slot) && (pref.ilvl || 1) <= ilvl) return pref;
    var want = slot === "ring1" || slot === "ring2" ? "ring" : slot, best = null, list = (B && B.bases) || [], i, b;
    for (i = 0; i < list.length; i++) {
      b = list[i];
      if (b.uniqueOnly || b.slot !== want || (b.ilvl || 1) > ilvl) continue;
      if (!best || (b.ilvl || 0) > (best.ilvl || 0)) best = b;
    }
    if (best) return best;
    for (i = 0; i < list.length; i++) if (list[i].slot === want && !list[i].uniqueOnly) {
      if (!best || (list[i].ilvl || 0) < (best.ilvl || 99)) best = list[i];
    }
    return best;
  }
  function isAshenDef(u) { return !!(u && (u.ashen || (u.id && String(u.id).indexOf("ashen_") === 0))); }
  function isClassWeaponDef(u) { return !!(u && (u.classWeapon || u.superUnique)); }
  function uniques() { return (B && B.uniques) || []; }
  function sets() { return (B && B.sets) || []; }
  function slotWant(slot) { return slot === "ring1" || slot === "ring2" ? "ring" : slot; }

  function defById(id) {
    if (!id) return null;
    var list = uniques().concat(sets()), i;
    for (i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }
  function preferDef(id) {
    if (!id) return null;
    var a = String(id).indexOf("ashen_") === 0 ? defById(id) : defById("ashen_" + id);
    var b = String(id).indexOf("ashen_") === 0 ? defById(id.slice(6)) : defById(id);
    return a || b || null;
  }
  function preferDefLegal(id, slot, p, ilvl, used) {
    if (!id) return null;
    var names = String(id).indexOf("ashen_") === 0 ? [id, id.slice(6)] : ["ashen_" + id, id];
    var i, def;
    for (i = 0; i < names.length; i++) {
      def = defById(names[i]);
      if (!def) continue;
      if (!defLegalFor(def, slot, ilvl, p.level)) continue;
      if (isClassWeaponDef(def) && def.classId && def.classId !== (p.classId || "")) continue;
      if (otherClassBlocked(def, p)) continue;
      if (conflictsUsed(def, used)) continue;
      return def;
    }
    return null;
  }
  function setPieceDefs(sid) {
    if (!sid) return [];
    return sets().filter(function (d) { return d && (d.setId === sid || d.set === sid); });
  }
  function setNameOf(sid) {
    var sd = sid && (setDefOf({ setId: sid, set: sid }));
    return (sd && sd.name) || sid || "";
  }
  function defSlotKind(def) {
    if (!def) return "";
    var b = baseById(def.baseId);
    return (b && b.slot) || def.slot || "";
  }
  function eqSlotFor(kind, placed) {
    if (kind === "ring") return !placed.ring1 ? "ring1" : (!placed.ring2 ? "ring2" : "");
    return kind || "";
  }
  function skillOwnerClass(id) {
    if (!id) return "";
    if (root.ABAffix && ABAffix.skillInfo) {
      var si = ABAffix.skillInfo(id);
      if (si && si.tree && si.tree.cls) return si.tree.cls;
    }
    var by = D().skillTreesByClass || {}, cls, trees, t, n, i, j;
    for (cls in by) {
      trees = (by[cls] && by[cls].trees) || [];
      for (i = 0; i < trees.length; i++) {
        t = trees[i];
        if ((t.nodes || []).concat((function(t){var c=t&&t.classPassive;return c?[{skill:(typeof c==='string'?c:c.skill),classPassive:true}]:[]})(t)).some(function (x) { return x && x.skill === id; })) return cls; /* v92u */
      }
    }
    var skills = D().skills || [];
    for (i = 0; i < skills.length; i++) {
      if (skills[i] && skills[i].id === id) {
        if (skills[i].classId) return skills[i].classId;
        if (skills[i].branch && root.ABAffix && ABAffix.treeInfo) {
          n = ABAffix.treeInfo(skills[i].branch);
          if (n && n.cls) return n.cls;
        }
        var br = (D().branches || []).find(function (x) { return x && x.id === skills[i].branch; });
        if (br && br.classId) return br.classId;
      }
    }
    return "";
  }
  function treeOwnerClass(id) {
    if (!id) return "";
    if (root.ABAffix && ABAffix.treeInfo) {
      var tr = ABAffix.treeInfo(id);
      if (tr && tr.cls) return tr.cls;
    }
    var by = D().skillTreesByClass || {}, cls, trees, i;
    for (cls in by) {
      trees = (by[cls] && by[cls].trees) || [];
      for (i = 0; i < trees.length; i++) if (trees[i] && trees[i].id === id) return cls;
    }
    var br = (D().branches || []).find(function (x) { return x && x.id === id; });
    return (br && br.classId) || "";
  }
  function defModBag(def) {
    if (!def) return {};
    var m = def.mods || def.fixedMods || {};
    return m;
  }
  /* v88x (Scott t1147u): never pick a unique/set whose fixed or signature lines grant another class's skills or trees. allSkills is fine. */
  function otherClassBlocked(def, p) {
    var cls = (p && p.classId) || "", mods, skills, trees, id, own, aff, i;
    if (!def || !cls) return false;
    if (def.classId && def.classId !== cls) return true;
    if (isClassWeaponDef(def) && def.classId && def.classId !== cls) return true;
    mods = defModBag(def);
    skills = mods.skills;
    if (skills && typeof skills === "object" && !Array.isArray(skills)) {
      for (id in skills) {
        own = skillOwnerClass(id);
        if (own && own !== cls) return true;
      }
    }
    trees = mods.treeSkills;
    if (trees && typeof trees === "object") {
      for (id in trees) {
        own = treeOwnerClass(id);
        if (own && own !== cls) return true;
      }
    }
    aff = def.affixes || [];
    for (i = 0; i < aff.length; i++) if (affixOtherClass(aff[i], p)) return true;
    return false;
  }
  function affixOtherClass(row, p) {
    var cls = (p && p.classId) || "", mods, id, own, tid;
    if (!row || !cls) return false;
    if (row.classId && row.classId !== cls) return true;
    tid = row.tree || row.branch || row.treeId;
    if (tid) {
      own = treeOwnerClass(tid);
      if (own && own !== cls) return true;
    }
    mods = row.mods || {};
    if (mods.skills && typeof mods.skills === "object" && !Array.isArray(mods.skills)) {
      for (id in mods.skills) {
        own = skillOwnerClass(id);
        if (own && own !== cls) return true;
      }
    }
    if (mods.treeSkills && typeof mods.treeSkills === "object") {
      for (id in mods.treeSkills) {
        own = treeOwnerClass(id);
        if (own && own !== cls) return true;
      }
    }
    return false;
  }
  function defLegalFor(def, slot, ilvl, level) {
    if (!def) return false;
    var b = baseById(def.baseId);
    if (!b || b.slot !== slotWant(slot)) return false;
    if ((def.reqLevel || b.reqLevel || 1) > (level || 1)) return false;
    if ((def.ilvl || b.ilvl || 1) > (ilvl || 99) + 4) return false;
    return true;
  }
  function classTags(p) {
    var cls = (p && p.classId) || "", pri = ((P().affixPriority || {})[cls]) || {};
    return pri.tags || classPreset(p).gearTags || [];
  }
  /* r403: single-element % lines became elementalDamagePercent; elemFrom keeps the original element word so Quick build tag scoring (and gear picks) stay as before. */
  function defBlob(def) { return (def.id + " " + (def.name || "") + " " + JSON.stringify(def.mods || def.affixes || def.effects || {}) + (def.elemFrom ? " " + def.elemFrom + "damagepercent" : "")).toLowerCase(); }
  function tagScore(blob, tags) {
    var s = 0, i;
    for (i = 0; i < tags.length; i++) if (blob.indexOf(String(tags[i]).toLowerCase()) >= 0) s += Math.max(1, tags.length - i);
    return s;
  }
  function kindWeight(def, cls) {
    var w = (P().gearRank || {}).weights || { classWeapon: 420, ashen: 300, unique: 200, set: 150 };
    if (isClassWeaponDef(def)) return (def.classId && def.classId !== cls) ? -40 : (w.classWeapon || 420);
    if (isAshenDef(def)) return w.ashen || 300;
    if (def.setId || def.setItemId) return w.set || 150;
    return w.unique || 200;
  }
  function scoreDef(def, slot, p, ilvl, used) {
    var cls = p.classId || "";
    var s = kindWeight(def, cls) + tagScore(defBlob(def), classTags(p));
    var sid = def && (def.setId || def.set);
    s += (def.ilvl || 0) * 0.15;
    if (def.classId && def.classId === cls) s += 40;
    if (sid && used && used.commitSet === sid) {
      s += 80;
      s += 70 * setBonusTypesIfAdded(def, used.sets || {}).length;
    }
    return s;
  }
  /* v88u (Scott t1133u): Quick build / loadout presets never equip the same unique twice,
     and never two items whose signature (or a set bonus that would now turn on) share an effect type,
     so nothing is idle. used = { ids, types, sets }. */
  function setDefOf(def) {
    var bag = ((D().setDefs && D().setDefs.sets) || D().sets || {}), sid = def && (def.setId || def.set);
    if (!sid) return null;
    if (Array.isArray(bag)) {
      var i; for (i = 0; i < bag.length; i++) if (bag[i] && bag[i].id === sid) return bag[i];
      return null;
    }
    return bag[sid] || null;
  }
  function defFxTypes(def) {
    var t = [];
    if (def && def.effect && def.effect.type) t.push(def.effect.type);
    if (def && def.capstone && def.capstone.type) t.push(def.capstone.type);
    return t;
  }
  function setBonusTypesIfAdded(def, counts) {
    var sd = setDefOf(def), sid = def && (def.setId || def.set), out = [], next, have;
    if (!sd || !sid) return out;
    have = (counts && counts[sid]) || 0;
    next = have + 1;
    (sd.bonuses || []).forEach(function (row) {
      if (row && row.effect && row.effect.type && next >= (row.count || 0) && have < (row.count || 0)) out.push(row.effect.type);
    });
    return out;
  }
  function conflictsUsed(def, used) {
    if (!used) return false;
    var id = def && (def.id || def.uniqueId || def.setItemId);
    if (id && used.ids && used.ids[id]) return true;
    if (def && def.uniqueId && used.ids && used.ids[def.uniqueId]) return true;
    if (def && def.setItemId && used.ids && used.ids[def.setItemId]) return true;
    var types = defFxTypes(def).concat(setBonusTypesIfAdded(def, used.sets || {})), i;
    for (i = 0; i < types.length; i++) if (used.types && used.types[types[i]]) return true;
    return false;
  }
  function markUsed(used, def) {
    if (!used || !def) return used;
    used.ids = used.ids || {}; used.types = used.types || {}; used.sets = used.sets || {};
    if (def.id) used.ids[def.id] = 1;
    if (def.uniqueId) used.ids[def.uniqueId] = 1;
    if (def.setItemId) used.ids[def.setItemId] = 1;
    defFxTypes(def).forEach(function (ty) { used.types[ty] = 1; });
    setBonusTypesIfAdded(def, used.sets).forEach(function (ty) { used.types[ty] = 1; });
    if (def.setId || def.set) used.sets[def.setId || def.set] = (used.sets[def.setId || def.set] || 0) + 1;
    return used;
  }
  function bestSpecialForSlot(slot, p, ilvl, used) {
    var cls = p.classId || "", best = null, bestS = -1e9, i, def, list, s;
    list = uniques().concat(sets());
    for (i = 0; i < list.length; i++) {
      def = list[i];
      if (def && def.quickBuildSkip) continue; /* v93t (v90y): opt-in gear (Kindling Heart) is never auto-picked; a preset can still name it */
      if (!defLegalFor(def, slot, ilvl, p.level)) continue;
      if (isClassWeaponDef(def) && def.classId && def.classId !== cls) continue;
      if (otherClassBlocked(def, p)) continue;
      if (used && used.commitSet && (def.setId || def.set) && (def.setId || def.set) !== used.commitSet) continue;
      if (used && !used.commitSet && (def.setId || def.set)) continue;
      if (conflictsUsed(def, used)) continue;
      s = scoreDef(def, slot, p, ilvl, used);
      if (s > bestS) { bestS = s; best = def; }
    }
    return best;
  }
  function makeSpecial(def, ilvl, rarity) {
    var it = null;
    if (!def) return null;
    if (def.setId || def.setItemId) {
      if (root.ABSTG && ABSTG.makeSet) it = ABSTG.makeSet(def, ilvl, rarity);
      else if (B._e && B.Ho) {
        it = B._e(def.baseId);
        if (it) { it.ilvl = Math.max(it.ilvl || 1, ilvl); B.Ho(it, def); it.identified = true; if (self.ABSTG && self.ABSTG.applySetRank) self.ABSTG.applySetRank(it, rarity); }
      }
    } else if (B.dropUnique) it = B.dropUnique(def.id, ilvl, rarity);
    return it;
  }
  function affixBlob(row) { return ((row && (row.id + " " + (row.name || "") + " " + JSON.stringify(row.mods || {}))) || "").toLowerCase(); }
  function pickPriorityAffix(item, used, tags, wantPrefix, p) {
    var pre = (root.ASHBOUND_DATA && ASHBOUND_DATA.prefixes) || [], suf = (root.ASHBOUND_DATA && ASHBOUND_DATA.suffixes) || [];
    var pools = wantPrefix ? [pre, suf] : [suf, pre], i, j, pool, row, best = null, bestS = 0, sc, isPre;
    for (i = 0; i < pools.length; i++) {
      pool = pools[i];
      for (j = 0; j < pool.length; j++) {
        row = pool[j];
        if ((row.level || 1) > (item.ilvl || 1)) continue;
        if (used[(row.group || row.id)]) continue;
        if (root.ABAffix && ABAffix.allowed ? !ABAffix.allowed(row, item) : (!row.slots || (row.slots.indexOf(item.slot) < 0 && row.slots.indexOf(item.kind) < 0))) continue; /* v94a */
        if (affixOtherClass(row, p)) continue;
        sc = tagScore(affixBlob(row), tags) + 1;
        if (sc > bestS) { bestS = sc; best = row; isPre = (pools[i] === pre); }
      }
      if (best && bestS > 1) break;
    }
    return best ? { def: best, prefix: isPre, score: bestS } : null;
  }
  function highLegalRoll() {
    var c = root.ABPower && ABPower.rollCfg ? ABPower.rollCfg() : { min: 0.8, max: 1 };
    return c.max == null ? 1 : c.max;
  }
  function applyHighRoll(row) {
    if (!row) return row;
    var k = highLegalRoll();
    if (root.ABPower && ABPower.scaleRolled) {
      /* rebuild from the table def so we don't stack rolls */
      var pre = (root.ASHBOUND_DATA && ASHBOUND_DATA.prefixes) || [], suf = (root.ASHBOUND_DATA && ASHBOUND_DATA.suffixes) || [];
      var src = pre.concat(suf).find(function (x) { return x.id === row.id; });
      if (src && src.mods) row.mods = ABPower.scaleRolled(JSON.parse(JSON.stringify(src.mods)), k);
    }
    row.roll = k;
    return row;
  }
  /* v88x-sets (Scott 8:57): per-subclass priority affix ids (data/testkit-presets.json subclassAffixPriority). */
  function subclassAffixList(p) {
    var cfg = P().subclassAffixPriority || {};
    if (cfg.enabled === false) return null;
    var cls = (p && p.classId) || "", bid = currentSubclass(p);
    var list = (cfg[cls] || {})[bid];
    return Array.isArray(list) && list.length ? list : null;
  }
  function affixDefById(id) {
    var pre = (root.ASHBOUND_DATA && ASHBOUND_DATA.prefixes) || [], suf = (root.ASHBOUND_DATA && ASHBOUND_DATA.suffixes) || [], i;
    for (i = 0; i < pre.length; i++) if (pre[i].id === id) return { def: pre[i], prefix: true };
    for (i = 0; i < suf.length; i++) if (suf[i].id === id) return { def: suf[i], prefix: false };
    return null;
  }
  function sideOk(item, isPre, total) {
    if (root.ABAffix && ABAffix.sideRoom) return ABAffix.sideRoom(Object.assign({}, item, { affixes: item._qbKeep || item.affixes }), isPre, total);
    return true;
  }
  function pickListedAffix(item, used, list, p, total) {
    for (var i = 0; i < list.length; i++) {
      var hit = affixDefById(list[i]); if (!hit) continue;
      var row = hit.def;
      if ((row.level || 1) > (item.ilvl || 1)) continue;
      if (used[(row.group || row.id)]) continue;
      if (root.ABAffix && ABAffix.allowed ? !ABAffix.allowed(row, item) : (row.slots && row.slots.indexOf(item.slot) < 0 && row.slots.indexOf(item.kind) < 0)) continue; /* v94a */
      if (affixOtherClass(row, p)) continue;
      if (!sideOk(item, hit.prefix, total)) continue;
      return hit;
    }
    return null;
  }
  function optimizeAffixes(item, p) {
    if (!item) return item;
    if (item.classWeapon) { item.affixes = []; item.identified = true; return item; } /* v89f: class weapons keep only their fixed stat list */
    var tags = classTags(p), cap = (root.ABPower && ABPower.affixCap) ? ABPower.affixCap(item) : (item.affixes || []).length, i, used = {}, keep = [], row, pick, isUnique;
    var listed = subclassAffixList(p);
    /* v88x-sets: set pieces and uniques carry rarity "set"/"unique", which has no imbue cap, so ABPower.affixCap is 0 and nothing was
       filled. Their rolled-affix count is the Forge family goal (fixed lines + lootpick setAffixes / power.affixCount) minus fixed lines. */
    if (!cap && listed && root.ABForge && ABForge.famLineGoal) {
      var rk = item.tier || item.rarity || "mythical";
      var fixedN = 0, fm = item.fixedMods || {}; for (var fk in fm) { if (fk === "skills" || fk === "treeSkills") { for (var fq in (fm[fk] || {})) fixedN++; } else fixedN++; }
      cap = Math.max(0, (ABForge.famLineGoal(item, rk) || 0) - fixedN);
    }
    isUnique = !!(item.uniqueId || item.setId || item.setItemId);
    item.affixes = item.affixes || [];
    if (isUnique && !listed) {
      for (i = 0; i < item.affixes.length; i++) {
        row = item.affixes[i];
        if (affixOtherClass(row, p)) continue;
        applyHighRoll(row);
        keep.push(row);
        used[(row.group || row.id)] = 1;
      }
    }
    /* listed subclass: the random rolled affixes on uniques / set pieces are replaced by the subclass priority list */
    /* fill remaining cap with priority affixes at a high legal roll */
    if (!isUnique) { item.affixes = []; keep = []; used = {}; }
    while (keep.length < (cap || keep.length) && keep.length < 8) {
      item._qbKeep = keep;
      pick = listed ? pickListedAffix(item, used, listed, p, cap) : null;
      if (!pick && !listed) pick = pickPriorityAffix(item, used, tags, keep.filter(function (a) { return a.prefix; }).length <= keep.length / 2, p);
      if (!pick) break;
      used[pick.def.group || pick.def.id] = 1;
      row = { id: pick.def.id, name: pick.def.name, mods: JSON.parse(JSON.stringify(pick.def.mods || {})), prefix: pick.prefix, level: pick.def.level || 1, group: pick.def.group, tier: pick.def.tier || 1 };
      applyHighRoll(row);
      if (root.ABTree && ABTree.freshSkillAffix) ABTree.freshSkillAffix(item, row);
      keep.push(row);
    }
    item.affixes = keep;
    delete item._qbKeep;
    item.identified = true;
    return item;
  }
  function describeGear(it, slot, kind) {
    return { slot: slot, name: it && it.name, rarity: it && (it.rarity || it.tier), uniqueId: it && it.uniqueId, setId: it && (it.setId || it.setItemId), ashen: !!(it && (it.ashen || (it.uniqueId && String(it.uniqueId).indexOf("ashen_") === 0))), classWeapon: !!(it && (it.classWeapon || it.superUnique)), kind: kind, affixes: ((it && it.affixes) || []).map(function (a) { return a.name || a.id; }) };
  }
  function kindOfDef(def) {
    if (!def) return "mythical";
    if (isClassWeaponDef(def)) return "classWeapon";
    if (isAshenDef(def)) return "ashen";
    if (def.setId || def.setItemId || def.set) return "set";
    return "unique";
  }
  function setBonusScore(sid, count) {
    var sd = setDefOf({ setId: sid, set: sid }), n = 0;
    ((sd && sd.bonuses) || []).forEach(function (row) { if (row && count >= (row.count || 0)) n += 90 + (row.count === 6 ? 80 : 0); });
    return n + count * 25;
  }
  function canPlaceDef(def, slot, p, ilvl, used, used2h) {
    if (!def || !slot) return false;
    if (slot === "offhand" && used2h) return false;
    if (!defLegalFor(def, slot, ilvl, p.level)) return false;
    if (isClassWeaponDef(def) && def.classId && def.classId !== (p.classId || "")) return false;
    if (otherClassBlocked(def, p)) return false;
    if (conflictsUsed(def, used)) return false;
    return true;
  }
  function finishItem(it, p) {
    if (!it) return it;
    it.identified = true;
    optimizeAffixes(it, p);
    return it;
  }
  function pickBestFallbackSet(p, ilvl, used, empty, used2h) {
    var best = null, bestS = 0, by = {}, i, sid, list, score, typesOk, types;
    list = sets();
    /* group pieces by set, see how many legal empty slots each set can fill */
    list.forEach(function (d) {
      sid = d && (d.setId || d.set);
      if (!sid) return;
      (by[sid] = by[sid] || []).push(d);
    });
    Object.keys(by).forEach(function (id) {
      var placed = {}, n = 0, taken = {}, piece, sk, sl, legal = [];
      /* copy which slots are still empty */
      empty.forEach(function (s) { placed[s] = false; });
      for (i = 0; i < by[id].length; i++) {
        piece = by[id][i];
        sk = defSlotKind(piece);
        sl = sk === "ring" ? (!taken.ring1 && empty.indexOf("ring1") >= 0 ? "ring1" : (!taken.ring2 && empty.indexOf("ring2") >= 0 ? "ring2" : "")) : (empty.indexOf(sk) >= 0 ? sk : "");
        if (!sl || taken[sl]) continue;
        if (sl === "offhand" && used2h) continue;
        if (!canPlaceDef(piece, sl, p, ilvl, used, used2h)) continue;
        /* tentative conflict with set bonuses already in used is already in canPlaceDef */
        legal.push({ def: piece, slot: sl });
        taken[sl] = 1;
        n++;
      }
      /* v88x: only commit to a set when every piece can be worn, so leftover fill never mixes a partial set into a unique loadout */
      if (n < by[id].length) return;
      types = [];
      typesOk = true;
      /* simulate bonus types at this count against used.types */
      (function () {
        var fake = { sets: Object.assign({}, used.sets || {}), types: used.types || {} };
        legal.forEach(function (row) {
          setBonusTypesIfAdded(row.def, fake.sets).forEach(function (ty) { if (fake.types[ty]) typesOk = false; types.push(ty); });
          fake.sets[id] = (fake.sets[id] || 0) + 1;
        });
      })();
      if (!typesOk) return;
      score = setBonusScore(id, n);
      legal.forEach(function (row) { score += scoreDef(row.def, row.slot, p, ilvl, { commitSet: id, sets: used.sets || {} }); });
      if (score > bestS) { bestS = score; best = { setId: id, pieces: legal, score: score, count: n }; }
    });
    return best;
  }
  function planGear(p, rarity, mix, ilvl) {
    var slots = P().slots || ["weapon", "offhand", "helm", "armor", "gloves", "boots", "belt", "ring1", "ring2", "amulet"];
    var preset = subclassPreset(p);
    var usedFx = { ids: {}, types: {}, sets: {}, commitSet: null };
    var used2h = false, placed = {}, report = [], out = [], i, slot, def, it, kind, base, empty, pick, row;
    function put(slot, def, it, kind) {
      if (!it || !slot) return false;
      it = finishItem(it, p);
      if ((baseById(it.baseId) || {}).hands === 2) {
        used2h = true;
        if (placed.offhand) return false;
      }
      placed[slot] = { def: def, it: it, kind: kind };
      markUsed(usedFx, def);
      return true;
    }
    /* 1. curated set: place every legal piece so the full bonus can fire */
    if (preset.set) {
      usedFx.commitSet = preset.set;
      setPieceDefs(preset.set).forEach(function (sd) {
        var kind = defSlotKind(sd);
        var sl = eqSlotFor(kind, Object.keys(placed).reduce(function (m, k) { m[k] = 1; return m; }, {}));
        /* eqSlotFor with placed keys as flags */
      });
      setPieceDefs(preset.set).forEach(function (sd) {
        var sk = defSlotKind(sd), sl;
        if (sk === "ring") sl = !placed.ring1 ? "ring1" : (!placed.ring2 ? "ring2" : "");
        else sl = sk;
        if (!sl || placed[sl]) return;
        if (!canPlaceDef(sd, sl, p, ilvl, usedFx, used2h)) return;
        it = makeSpecial(sd, ilvl, rarity);
        if (it) put(sl, sd, it, "set");
      });
    }
    /* 2. curated uniques for empty slots */
    Object.keys(preset.uniques || {}).forEach(function (sl) {
      if (placed[sl]) return;
      if (sl === "offhand" && used2h) return;
      def = preferDefLegal(preset.uniques[sl], sl, p, ilvl, usedFx);
      if (!def) return;
      it = makeSpecial(def, ilvl, rarity);
      if (it) put(sl, def, it, kindOfDef(def));
    });
    /* 3. fallback: commit to one set for leftover slots if no set was curated (or curated set missed pieces) */
    empty = slots.filter(function (s) { return !placed[s] && !(s === "offhand" && used2h); });
    if (empty.length && !usedFx.commitSet) {
      pick = pickBestFallbackSet(p, ilvl, usedFx, empty, used2h);
      if (pick && pick.pieces && pick.pieces.length) {
        usedFx.commitSet = pick.setId;
        pick.pieces.forEach(function (row) {
          if (placed[row.slot]) return;
          if (!canPlaceDef(row.def, row.slot, p, ilvl, usedFx, used2h)) return;
          it = makeSpecial(row.def, ilvl, rarity);
          if (it) put(row.slot, row.def, it, "set");
        });
      }
    } else if (empty.length && usedFx.commitSet) {
      setPieceDefs(usedFx.commitSet).forEach(function (sd) {
        var sk = defSlotKind(sd), sl;
        if (sk === "ring") sl = !placed.ring1 ? "ring1" : (!placed.ring2 ? "ring2" : "");
        else sl = sk;
        if (!sl || placed[sl]) return;
        if (!canPlaceDef(sd, sl, p, ilvl, usedFx, used2h)) return;
        it = makeSpecial(sd, ilvl, rarity);
        if (it) put(sl, sd, it, "set");
      });
    }
    /* 4. leftover slots: set-aware scorer (uniques / ashen / class weapons / leftover committed set pieces), then a rare base */
    for (i = 0; i < slots.length; i++) {
      slot = slots[i];
      if (placed[slot]) continue;
      if (slot === "offhand" && used2h) continue;
      def = bestSpecialForSlot(slot, p, ilvl, usedFx);
      kind = "mythical";
      it = null;
      if (def) {
        it = makeSpecial(def, ilvl, rarity);
        if (it) kind = kindOfDef(def);
      }
      if (!it) {
        base = bestBase(slot, ilvl, slot === "weapon" ? preset.weapon : null);
        if (!base) continue;
        it = B.le(ilvl, 0, Math.random, { baseId: base.id, rarity: rarity });
        def = null;
        kind = "mythical";
      }
      if (!it) continue;
      if (def) put(slot, def, it, kind);
      else {
        finishItem(it, p);
        if ((baseById(it.baseId) || {}).hands === 2) used2h = true;
        placed[slot] = { def: null, it: it, kind: kind };
      }
    }
    return { placed: placed, used2h: used2h, commitSet: usedFx.commitSet, preset: preset, slots: slots };
  }
  function rollGear(p, rarity, mix, ilvl) {
    if (!B || !B.le) return [];
    var plan = planGear(p, rarity, mix, ilvl), slots = plan.slots, out = [], report = [], i, slot, row;
    p.equipment = p.equipment || {};
    for (i = 0; i < slots.length; i++) p.equipment[slots[i]] = null;
    for (i = 0; i < slots.length; i++) {
      slot = slots[i];
      row = plan.placed[slot];
      if (slot === "offhand" && plan.used2h) { p.equipment.offhand = null; continue; }
      if (!row || !row.it) continue;
      p.equipment[slot] = row.it;
      out.push(row.it);
      report.push(describeGear(row.it, slot, row.kind));
    }
    lastBuild = { classId: p.classId, subclass: currentSubclass(p), level: p.level, rarity: rarity, setId: plan.commitSet, setName: plan.commitSet ? setNameOf(plan.commitSet) : "", items: report };
    return out;
  }
  function previewLoadout(p, rarity, ilvl) {
    var preset = subclassPreset(p), cls = (p && p.classId) || "", bid = currentSubclass(p);
    var setId = preset.set || "", names = [], slot, def, bits = [];
    if (setId) bits.push(T("confirmSet", { name: setNameOf(setId) }));
    Object.keys(preset.uniques || {}).forEach(function (sl) {
      def = preferDef(preset.uniques[sl]);
      if (def && def.name && names.indexOf(def.name) < 0) names.push(def.name);
    });
    if (names.length) bits.push(T(setId ? "confirmUniques" : "confirmUniquesOnly", { list: names.join(", ") }));
    return {
      classId: cls,
      subclass: bid,
      subclassName: branchName(cls, bid),
      setId: setId,
      setName: setId ? setNameOf(setId) : "",
      uniques: names,
      text: bits.length ? bits.join(", ") : "a fallback unique / set loadout for this subclass"
    };
  }
  function fillFlasks(p) {
    if (!B || !B.be) return;
    var life = B.be("life", p.level || 1), mana = B.be("mana", p.level || 1);
    if (life) life.identified = true;
    if (mana) mana.identified = true;
    if (!p.belt) p.belt = [null, null, null, null];
    if (root.ABFlasks && ABFlasks.fresh) {
      /* keep existing belt layout; replace empties or first life/mana */
    }
    p.belt[0] = life || p.belt[0];
    if (mana) p.belt[2] = mana;
    else p.belt[2] = null;
  }

  /* v91e (Scott t1568u): Quick build also fills the charm pouch and the sockets. Data: testkit-presets.json charms / sockets and each build's own
     charms (recipes: size, lines = charm affix ids, count) and sockets (slot -> ["rune:hal", "gem:ember_shard", ...]). Charm rarity is the best a charm
     of that item level can roll (data/charms.json roll.rarity.bands), every line is at the item level's top tier, and charms only take pouch cells
     that are open at the hero's level. Sockets are filled only on pieces that really have one (uniques, sets and jewelry never do in this game). */
  function charmIlvl(p) {
    var C = P().charms || {}, maxL = (B && B.maxLevel) || 50;
    return Math.max(1, Math.min(riftIlvlMax(), (p.level || 1) >= maxL && C.ilvlAtMaxLevel ? C.ilvlAtMaxLevel : capIlvl(p.level)));
  }
  function charmRarity(ilvl) {
    var C = P().charms || {}, list = (root.ABCharms && ABCharms.dropRarities) ? ABCharms.dropRarities() : ["magic"], i;
    if (C.rarity && list.indexOf(C.rarity) >= 0 && ABCharms.rarityMinIlvl(C.rarity) <= ilvl) return C.rarity;
    for (i = list.length - 1; i >= 0; i--) if (!ABCharms.rarityMinIlvl || ABCharms.rarityMinIlvl(list[i]) <= ilvl) return list[i];
    return "magic";
  }
  function pouchSpot(g, w, h) {
    var x, y, i, it;
    for (y = 0; y + h <= g.h; y++) for (x = 0; x + w <= g.w; x++) {
      if (root.ABCharms && ABCharms.blockedHit && ABCharms.blockedHit(g, x, y, w, h)) continue;
      for (i = 0; i < g.items.length; i++) {
        it = g.items[i];
        if (x < it.x + (it.w || 1) && x + w > it.x && y < it.y + (it.h || 1) && y + h > it.y) break;
      }
      if (i === g.items.length) return { x: x, y: y };
    }
    return null;
  }
  function applyCharms(p, preset) {
    var C = P().charms || {};
    if (!B || !B.la || !root.ABCharms || C.enabled === false) return 0;
    var recipes = preset.charms || C.fallback || [], g = ABCharms.ensure(p), ilvl = charmIlvl(p), rar = charmRarity(ilvl), n = 0, r, k, it, sp;
    g.items = [];
    for (r = 0; r < recipes.length; r++) {
      var rc = recipes[r], size = (B.charmSizes || []).filter(function (x) { return x.id === rc.size; })[0];
      if (!size) continue;
      for (k = 0; k < (rc.count == null ? 99 : rc.count); k++) {
        sp = pouchSpot(g, size.w, size.h);
        if (!sp) break;
        it = B.la(null, size.id, Math.random, { ilvl: ilvl });
        if (ABCharms.roll) it = ABCharms.roll(it, ilvl, Math.random, null, rar, rc.lines || []);
        it.identified = true; it.x = sp.x; it.y = sp.y;
        g.items.push(it); n++;
      }
    }
    return n;
  }
  /* entry = "rune:vael|rune:ix": the first alternative the hero may use (Elder runes need level 40) */
  function socketPick(entry, level) {
    var minElder = (((D().power || {}).runewords) || {}).elderMinMlvl || 40, alts = String(entry || "").split("|"), i, kind, id, rn;
    for (i = 0; i < alts.length; i++) {
      kind = alts[i].split(":")[0]; id = alts[i].split(":")[1];
      if (kind === "rune") {
        rn = ((B && B.runes) || []).filter(function (x) { return x.id === id; })[0];
        if (!rn || (rn.elder && (level || 1) < minElder)) continue;
        return (function (rid) { return { make: function () { return B.Oe(rid); } }; })(id);
      }
      if (kind === "gem" && ((B && B.gems) || []).some(function (x) { return x.id === id; })) return (function (gid) { return { make: function () { return B.Tt(gid); } }; })(id);
    }
    return null;
  }
  function applySockets(p, preset) {
    var C = P().sockets || {}, eq = p.equipment || {}, n = 0;
    if (!B || !B.on || C.enabled === false) return 0;
    Object.keys(eq).forEach(function (slot) {
      var it = eq[slot]; if (!it || !(it.socketMax > 0) || it.runeword) return;
      var list = ((preset.sockets || {})[slotWant(slot)]) || ((preset.sockets || {})[slot]) || ((C.bySlot || {})[slotWant(slot)]) || [], i, pick, r;
      it.sockets = Array.isArray(it.sockets) ? it.sockets : [];
      while (it.sockets.length < it.socketMax) it.sockets.push(null);
      for (i = 0; i < it.socketMax; i++) {
        if (it.sockets[i] || !list.length) continue;
        pick = socketPick(list[Math.min(i, list.length - 1)], p.level);
        if (!pick) continue;
        r = B.on(it, pick.make());
        if (r && r.ok) n++;
      }
    });
    return n;
  }

  var lastBuild = null;
  /* TTPC-304: test-kit gear (Quick build, Test Vendor) is made, not dropped. While it is built, the TTPC-294 difficulty drop
     ceiling (index.html sn -> ABPower.capDropItem) is skipped, so a Mythical Quick build keeps Mythical uniques with their
     extra lines instead of being cut to the Normal Act 1 ceiling (Elite tier, lines stripped). Real drops are unchanged. */
  function testKitMake(fn) {
    var w = root;
    w.__abTestKitMake = (w.__abTestKitMake || 0) + 1;
    try { return fn(); } finally { w.__abTestKitMake--; }
  }
  function applyQuickBuild() { return testKitMake(applyQuickBuildMade); }
  function applyQuickBuildMade() {
    var p = player(), o = S();
    if (!on() || !p || !B) return "The test kit is off.";
    var level = Q.level, para = Q.paragon, rarity = Q.rarity, mix = Q.mix;
    var preset = subclassPreset(p);
    backupNow();
    setLevelAndParagon(p, level, para);
    spendStats(p, preset);
    spendTrees(p, preset);
    p.equipment = p.equipment || {};
    var gear = rollGear(p, rarity, mix, capIlvl(p.level));
    if (Q.awaken === "full") {
      (gear || []).forEach(function (it) { applyMaxUpgrades(it); applyAwaken(it, "full"); });
      Object.keys(p.equipment || {}).forEach(function (k) {
        if (p.equipment[k]) { applyMaxUpgrades(p.equipment[k]); applyAwaken(p.equipment[k], "full"); }
      });
    }
    applySockets(p, preset);
    applyCharms(p, preset);
    meetWornReqs(p);
    fillFlasks(p);
    if (B.se) B.se();
    if (o.sheet) { p.hp = o.sheet.life; p.mana = o.sheet.mana; }
    Q.confirm = false;
    return T("done", { level: p.level, para: p.paragonLevel ? (", P" + p.paragonLevel) : "", rarity: rarity });
  }

  function toolsHtml() {
    root.ABRiftPick && ABRiftPick.trackFields && ABRiftPick.trackFields("vendor", V, ["q", "cat", "slot", "rarity", "ilvl", "exact", "pick", "listTop", "awaken", "awakenLevel"]);
    if (!on()) return "";
    var p = player();
    if (!p) return "";
    var h = [], lvls = P().levels || [1, 10, 20, 30, 40, 50], paras = P().paragon || [0, 20, 50, 100];
    var rares = P().rarities || [], mixes = P().mixes || [];
    if (!Q.level) Q.level = P().defaultLevel || 50;
    if (Q.paragon == null) Q.paragon = P().defaultParagon || 0;
    if (!Q.rarity) Q.rarity = P().defaultRarity || "legendary";
    if (!Q.mix) Q.mix = P().defaultMix || "none";
    var branches = branchList(p.classId), bid = currentSubclass(p), prev, i;
    h.push('<section class="tt-card tk-quick"><h3>' + esc(T("quickTitle")) + "</h3>");
    h.push('<p class="small muted">' + esc(T("quickHelp")) + "</p>");
    if (branches.length) {
      h.push('<label class="tt-row"><span>' + esc(T("subclass")) + '</span><select class="tt-in" data-tk="subclass">');
      for (i = 0; i < branches.length; i++) {
        h.push('<option value="' + esc(branches[i].id) + '"' + (bid === branches[i].id ? " selected" : "") + ">" + esc(branches[i].name || branches[i].id) + "</option>");
      }
      h.push("</select></label>");
    }
    h.push('<label class="tt-row"><span>Level</span><select class="tt-in" data-tk="level">' + lvls.map(function (n) {
      return '<option value="' + n + '"' + (Q.level === n ? " selected" : "") + ">" + n + "</option>";
    }).join("") + "</select></label>");
    h.push('<label class="tt-row"><span>Paragon</span><select class="tt-in" data-tk="paragon">' + paras.map(function (n) {
      return '<option value="' + n + '"' + (Q.paragon === n ? " selected" : "") + ">" + n + "</option>";
    }).join("") + "</select></label>");
    h.push('<label class="tt-row"><span>Gear</span><select class="tt-in" data-tk="rarity">' + rares.map(function (x) {
      return '<option value="' + esc(x[0]) + '"' + (Q.rarity === x[0] ? " selected" : "") + ">" + esc(x[1]) + "</option>";
    }).join("") + "</select></label>");
    h.push('<label class="tt-row"><span>Mix</span><select class="tt-in" data-tk="mix">' + mixes.map(function (x) {
      return '<option value="' + esc(x[0]) + '"' + (Q.mix === x[0] ? " selected" : "") + ">" + esc(x[1]) + "</option>";
    }).join("") + "</select></label>");
    if (!Q.awaken) Q.awaken = "none";
    h.push('<label class="tt-row"><span>Gear</span><select class="tt-in" data-tk="awaken">' +
      [["none", "As rolled"], ["full", "Fully awakened + maxed upgrades"]].map(function (x) {
        return '<option value="' + x[0] + '"' + (Q.awaken === x[0] ? " selected" : "") + ">" + x[1] + "</option>";
      }).join("") + "</select></label>");
    if (!Q.confirm) {
      h.push('<button type="button" class="btn primary" data-act="tt-qb-prep">Quick build…</button>');
    } else {
      prev = previewLoadout(p, Q.rarity, capIlvl(Q.level || p.level));
      h.push('<p class="small">' + esc(T("confirm")) + "</p>");
      if (prev && prev.text) h.push('<p class="small">' + esc(T("confirmLoadout", { loadout: prev.text })) + (prev.subclassName ? " " + esc(prev.subclassName) + " spend." : "") + "</p>");
      h.push('<div class="row"><button type="button" class="btn" data-act="tt-qb-backup">' + esc(T("backup")) + "</button>");
      if (hasBackup()) h.push('<button type="button" class="btn" data-act="tt-qb-restore">' + esc(T("restore")) + "</button>");
      h.push("</div>");
      h.push('<div class="row"><button type="button" class="btn primary" data-act="tt-qb-apply">' + esc(T("apply")) + "</button>");
      h.push('<button type="button" class="btn" data-act="tt-qb-cancel">' + esc(T("cancel")) + "</button></div>");
    }
    if (Q.msg) h.push('<p class="small">' + esc(Q.msg) + "</p>");
    h.push("</section>");
    h.push('<section class="tt-card"><h3>Test Grounds</h3>');
    h.push('<div class="row"><button type="button" class="btn primary" data-act="tt-grounds">' + esc(T("menuGrounds")) + "</button>");
    h.push('<button type="button" class="btn" data-act="tt-tv-open">' + esc(T("menuVendor")) + "</button></div></section>");
    return h.join("");
  }

  function menuButtons() {
    if (!on() || !player()) return "";
    return '<button class="btn" data-act="tt-tv-open">' + esc(T("menuVendor")) + "</button>" +
      '<button class="btn" data-act="tt-grounds">' + esc(T("menuGrounds")) + "</button>";
  }

  function goGrounds() {
    if (!on()) return false;
    syncZones();
    var id = groundsId();
    var o = S();
    if (root.ABZones && ABZones.grantGrounds) ABZones.grantGrounds(player());
    if (root.ABZones && ABZones.go) return ABZones.go(id, "wp");
    if (root.ASHBOUND && ASHBOUND.travel) {
      if (o) o.ui.panel = null;
      ASHBOUND.travel(id);
      return true;
    }
    return false;
  }

  function isPotion(it) { return !!(it && (it.rarity === "potion" || it.kind === "life" || it.kind === "mana" || it.flask)); }

  function giveToBag(it) {
    var p = player(), o = S();
    if (!p || !it) return { ok: false, why: "no" };
    if (isPotion(it)) {
      if (root.ABFlasks && ABFlasks.takeLoot) {
        var r = ABFlasks.takeLoot(p, (o && o.sheet) || {}, it);
        if (r) return { ok: true, potion: true };
      }
      if (p.belt) {
        for (var i = 0; i < p.belt.length; i++) if (!p.belt[i]) { p.belt[i] = it; return { ok: true, potion: true }; }
      }
      return { ok: false, why: "potion" };
    }
    if (B && B.q && B.q(p.inventory, it)) return { ok: true };
    return { ok: false, why: "full" };
  }

  function closeBoxIfMoved(uid) {
    var o = S();
    if (!o || !o.ui || !o.ui.selected) return;
    if (o.ui.selected.uid === uid || o.ui.selected === uid) o.ui.selected = null;
  }

  function catalog() {
    var cat = V.cat || "all", q = (V.q || "").toLowerCase(), slotF = V.slot || "";
    var rows = [], i, b, u, s, id, name, kind, slot, armor = P().armorSlots || [], jew = P().jewelrySlots || [];
    function add(row) {
      if (root.ABLootPick && root.ABLootPick.gearDisabled && ["base", "unique", "ashen", "classWeapon", "set"].indexOf(row.kind) >= 0 && root.ABLootPick.gearDisabled(row.def)) return;
      if (slotF && row.slot !== slotF && !(slotF === "ring" && (row.slot === "ring" || row.eq === "ring1"))) return;
      if (q && (row.name + " " + row.id + " " + (row.slot || "")).toLowerCase().indexOf(q) < 0) return;
      rows.push(row);
    }
    if (cat === "charm") {
      var sizes = (B && B.charmSizes) || [{ id: "small", word: "Small", w: 1, h: 1 }, { id: "large", word: "Large", w: 2, h: 1 }, { id: "grand", word: "Grand", w: 3, h: 1 }];
      /* Same rarities the drop roller uses (data/charms.json roll.rarity.bands). One row per size x rarity so late-game Legendary is a pick, not a 2% roll. */
      var rars = (root.ABCharms && ABCharms.dropRarities) ? ABCharms.dropRarities() : ["magic"];
      sizes.forEach(function (c) {
        rars.forEach(function (rar) {
          var rname = (root.ABCharms && ABCharms.rarityName) ? ABCharms.rarityName(rar) : rar;
          var word = c.word || c.id;
          add({ kind: "charm", id: c.id + ":" + rar, size: c.id, rarity: rar, name: rname + " " + word, tag: rname, slot: "charm" });
        });
      });
      return rows;
    }
    if (cat === "potion" && root.ABFlasks && ABFlasks.dropOff && ABFlasks.dropOff()) return rows; /* v93f: cooldown potion, the Test Vendor sells no flasks */
    if (cat === "potion") {
      /* v91c: health flasks, same tiers the town stall and ground pickups use (data/ui.json flasks.heal.tiers). They go to the belt, never the bag. */
      ((root.ABFlasks && ABFlasks.healCfg && ABFlasks.healCfg().tiers) || []).forEach(function (t) {
        add({ kind: "potion", id: "life:" + t.id, name: (t.name || t.id) + " of Blood", tag: "Lv " + (t.minLevel || 1) + "+", slot: "", level: t.minLevel || 1 });
      });
      return rows;
    }
    if (cat === "unique" || cat === "ashen" || cat === "classWeapon" || cat === "all") {
      uniques().forEach(function (u) {
        if (cat === "ashen" && !isAshenDef(u)) return;
        if (cat === "classWeapon" && !isClassWeaponDef(u)) return;
        if (cat === "unique" && (isAshenDef(u) || isClassWeaponDef(u))) return;
        if (cat === "all" && !(V.q || slotF)) return; /* all without a search stays light: bases only */
        var bb = baseById(u.baseId);
        add({ kind: isClassWeaponDef(u) ? "classWeapon" : (isAshenDef(u) ? "ashen" : "unique"), id: u.id, name: u.name, slot: (bb && bb.slot) || "weapon", def: u });
      });
    }
    if (cat === "set" || (cat === "all" && (V.q || slotF))) {
      sets().forEach(function (s) {
        if (s && s.legacy) return; /* v94c N-TestVendorHideLegacySetWeapons */
        var bb = baseById(s.baseId);
        add({ kind: "set", id: s.id, name: s.name + " · " + (s.setId || "set"), slot: (bb && bb.slot) || "", def: s });
      });
    }
    if (cat === "runeword") {
      ((B && B.words) || []).forEach(function (w) {
        add({ kind: "runeword", id: w.id, name: w.name, slot: (w.slots && w.slots[0]) || "weapon", def: w });
      });
    }
    if (cat === "all" || cat === "bases" || cat === "weapon" || cat === "armor" || cat === "jewelry") {
      ((B && B.bases) || []).forEach(function (b) {
        if (cat === "weapon" && b.slot !== "weapon") return;
        if (cat === "armor" && armor.indexOf(b.slot) < 0) return;
        if (cat === "jewelry" && jew.indexOf(b.slot) < 0) return;
        if (b.uniqueOnly) return; /* v93t (v90y): a unique-only base (Cinder Focus) is bought as its unique */
        add({ kind: "base", id: b.id, name: b.name, slot: b.slot, def: b });
      });
    }
    rows.sort(function (a, b) { return a.name.localeCompare(b.name); });
    return rows;
  }

  function wordRankOf(w) {
    var cap = ((((root.ASHBOUND_DATA || {}).power || {}).runewords) || {}).normalRankCap || "fabled";
    var id = (w && (w.id || w)) || "";
    return (w && (w.elder || (root.ABRunes && ABRunes.isElder && ABRunes.isElder(id)))) ? "mythical" : cap;
  }
  /* v88s: list thumbs must use the rarity/rank class the spawned item really gets (unique gold, set green,
     runeword cap rank). Only plain bases follow the Rarity dropdown. */
  function thumbItem(r) {
    var it = { name: r && r.name, identified: true, slot: r && r.slot }, def = (r && r.def) || {}, need, slots, bases, pick, i, b, rank;
    if (!r) return it;
    if (r.kind === "base") {
      it.baseId = r.id;
      it.rarity = V.rarity || "rare";
      return it;
    }
    if (r.kind === "unique" || r.kind === "ashen" || r.kind === "classWeapon") {
      it.baseId = def.baseId;
      it.uniqueId = r.id;
      it.rarity = "unique";
      if (r.kind === "ashen" || isAshenDef(def)) it.ashen = true;
      if (r.kind === "classWeapon" || isClassWeaponDef(def)) it.classWeapon = true;
      return it;
    }
    if (r.kind === "set") {
      it.baseId = def.baseId;
      it.setId = def.setId;
      it.setItemId = r.id;
      it.rarity = "set";
      return it;
    }
    if (r.kind === "runeword") {
      it.runeword = r.id;
      if (def.elder) it.elderWord = true;
      rank = wordRankOf(def);
      it.rarity = rank;
      it.tier = rank;
      need = (def.runes || []).length;
      slots = def.slots || (r.slot ? [r.slot] : []);
      bases = ((B && B.bases) || []);
      pick = null;
      for (i = 0; i < bases.length; i++) {
        b = bases[i];
        if (slots.indexOf(b.slot) >= 0 && (b.maxSockets || 0) >= need) {
          if (!pick || (b.ilvl || 0) > (pick.ilvl || 0)) pick = b;
        }
      }
      if (pick) { it.baseId = pick.id; it.slot = pick.slot || it.slot; }
      return it;
    }
    if (r.kind === "potion") {
      it.rarity = "potion";
      it.kind = "life";
      return it;
    }
    if (r.kind === "charm") {
      it.charm = true;
      it.rarity = r.rarity || "magic";
      it.charmSize = r.size || String(r.id || "small").split(":")[0];
      it.baseId = it.charmSize;
      return it;
    }
    it.baseId = def.baseId || r.id;
    it.rarity = V.rarity || "rare";
    return it;
  }
  function iconHtml(it) {
    if (!it) return '<span class="shop-ico"></span>';
    var inner = "";
    if (root.ASHBOUND && ASHBOUND.itemIcon) inner = ASHBOUND.itemIcon(it);
    else if (root.ABIcons && ABIcons.item) inner = ABIcons.item(it);
    else if (root.ABBench && ABBench.icoWrap && Wicon) inner = Wicon(it);
    var cls = (root.ABCraft && ABCraft.cssClass) ? ABCraft.cssClass(it)
      : ((root.ABCraft && ABCraft.rankCss) ? ABCraft.rankCss(it) : ("rar-" + (it.rarity || "common")));
    if (root.abRankCss) cls = root.abRankCss(it);
    return '<span class="shop-ico ' + cls + '">' + (inner || "") + (root.ABWear && ABWear.cellHtml ? ABWear.cellHtml(it) : "") + "</span>";
  }
  function Wicon(it) { try { return (root.ABForge && ABForge.icon) ? ABForge.icon(it) : ""; } catch (e) { return ""; } }
  function applyAwaken(it, mode, level) {
    if (!it || !root.ABAwaken) return it;
    var AW = root.ABAwaken;
    if (!AW.eligible || !AW.eligible(it)) return it;
    var cap = AW.maxStage ? AW.maxStage(it) : 0;
    if (!(cap > 0)) return it;
    if (!mode || mode === "none") return it;
    var want = mode === "full" ? cap : Math.max(0, Math.min(cap, Number(level) || 0));
    if (!(want > 0)) return it;
    if (mode === "full" && AW.testMax) { AW.testMax(player(), it); return it; }
    var a = AW.ensure(it);
    a.asleep = false; a.starved = false; a.stage = want; a.active = null;
    if (it.dormant) it.dormant = false;
    if (AW.need) a.ichor = Math.max(a.ichor || 0, AW.need(want) || 0);
    var hMax = ((root.ASHBOUND_DATA || {}).power || {}).awaken || {};
    a.hunger = ((hMax.hunger || {}).max) || 100;
    return it;
  }
  function applyMaxUpgrades(it) {
    if (!it || !root.ABForge) return it;
    var F = root.ABForge, i, n, guard, t, af;
    if (F.isNormal && F.isNormal(it) && F.nextRank) {
      guard = 0;
      while (guard++ < 8) {
        n = F.nextRank(it);
        if (!n) break;
        if (it.rarity === "common" || it.rarity === "magic") break;
        if (root.ABCraft && ABCraft.canSetTier) { var ck = ABCraft.canSetTier(it, n); if (!ck.ok) break; }
        if (F.addRankTemper) F.addRankTemper(it, n);
        it.rarity = n; it.tier = n;
      }
    }
    if (F.imbueMax && F.canImbue && F.imbue) {
      guard = 0;
      while (guard++ < 8) {
        var p = player();
        if (!F.canImbue(p, it).ok && F.imbueMax(it) <= ((it.affixes || []).length)) break;
        /* don't spend mats; stop at legal cap by reading imbueMax */
        break;
      }
    }
    if (F.honeTarget) {
      for (i = 0; i < (it.affixes || []).length; i++) {
        guard = 0;
        while (guard++ < 12) {
          t = F.honeTarget(it, i);
          if (!t) break;
          af = it.affixes[i];
          if (t.swap) {
            af.id = t.swap.id || af.id; af.name = t.swap.name || af.name;
            if (t.swap.group) af.group = t.swap.group;
            if (t.tier != null) af.tier = t.tier;
            if (t.swap.min != null) { af.min = t.swap.min; af.max = t.swap.max; }
          } else if (t.tier != null && t.tier > (af.tier || 0)) af.tier = t.tier;
          else break;
        }
      }
    }
    if (it.temperMax != null) it.temper = it.temperMax;
    return it;
  }
  function finishVendorItem(it) {
    if (!it) return it;
    it.identified = true;
    if (V.maxUp) applyMaxUpgrades(it);
    applyAwaken(it, V.awaken, V.awakenLevel);
    applyVendorSockets(it);
    return it;
  }
  /* v94b N-TestVendor (Scott Dec 21, t1980u): Sockets picker Auto / 0 / 1 / 2 / 3. Auto keeps the rolled sockets.
     A number sets exactly that many empty sockets, clamped to the item's own max (ABForge.maxSockets: base max,
     unique/set per-slot cap, Mythical 0-1). Runewords keep their recipe sockets; charms, potions, runes and gems have none. */
  function socketChoice() { var v = V.sockets; return (v == null || v === "" || v === "auto") ? null : Math.max(0, Math.min(3, Number(v) | 0)); }
  function socketCapOf(it) {
    if (!it || it.charm || it.rarity === "potion" || it.rarity === "rune" || it.rarity === "gem" || it.rarity === "lens" || !it.slot) return 0;
    if (root.ABForge && ABForge.maxSockets) { try { return ABForge.maxSockets(it) | 0; } catch (e) {} }
    var b = it.baseId ? baseById(it.baseId) : null; return (b && b.maxSockets) | 0;
  }
  function applyVendorSockets(it) {
    var want = socketChoice(); if (want == null || !it || it.runeword) return it;
    var cap = socketCapOf(it); if (!(cap > 0) && !(it.socketMax > 0)) return it;
    var n = Math.min(want, cap);
    it.socketMax = n;
    it.sockets = [];
    for (var i = 0; i < n; i++) it.sockets.push(null);
    return it;
  }
  function previewItem() { return V.preview || null; }
  function openPreview(it) {
    var o = S();
    V.preview = it || null;
    if (!o || !o.ui) return;
    if (it) o.ui.selected = { uid: it.uid, from: "testvendor" };
    else o.ui.selected = null;
    if (B && B.refresh) B.refresh();
  }

  /* v91d rollctl: highest legal item level for the picked vendor row.
     - class weapon: rules.classWeapon.ilvl (80), js/ab-ttpc.js lockClassWeapon.
     - everything else: power.endgame.riftMlvl.max (54), the highest item level real (non-test) drops reach. */
  function maxLegalIlvl(row, it) { return vendorIlvlCeiling(row, it); }
  /* Re-level one existing copy in place (same uid, same rolls). Line floors are seeded by uid + stat, so they are
     recomputed for the new level by the same Forge code a fresh drop uses. */
  function relevelItem(it, ilvl) {
    if (!it) return it;
    var want = capVendorIlvl(ilvl, null, it);
    var b = it.baseId ? baseById(it.baseId) : null;
    if (b && b.ilvl && !rowIsClassWeapon(null, it)) want = Math.max(want, Math.min(b.ilvl, riftIlvlMax()));
    it.ilvl = want;
    if (it.uniqueId && root.ABForge && ABForge.uniqueDrop) {
      delete it.lineFloor; delete it.lineLiftV; delete it.ashenFillV;
      try { ABForge.uniqueDrop(it); } catch (e) {}
    }
    if (root.ABCraft && ABCraft.scaleUnique && it.uniqueId) { try { ABCraft.scaleUnique(it, player()); } catch (e) {} }
    if (root.ABTtpc && ABTtpc.lockClassWeapon) { try { ABTtpc.lockClassWeapon(it); } catch (e) {} }
    return it;
  }

  function makeVendorItem(row) { return testKitMake(function () { return makeVendorItemMade(row); }); }
  function makeVendorItemMade(row) {
    if (!row || !B) return null;
    var il = capVendorIlvl(V.ilvl || 1, row, null), rar = V.rarity || "rare", it = null;
    if (row.kind === "base") it = B.le(il, 0, Math.random, { baseId: row.id, rarity: rar });
    else if (row.kind === "potion") it = B.be ? B.be("life", row.level || 1) : null;
    else if (row.kind === "unique" || row.kind === "ashen" || row.kind === "classWeapon") it = B.dropUnique ? B.dropUnique(row.id, il, rar) : (B.Lt && B.Lt(row.id));
    else if (row.kind === "set") {
      if (root.ABSTG && ABSTG.makeSet) it = ABSTG.makeSet(row.def, il, rar);
      else if (B._e && B.Ho && row.def) { it = B._e(row.def.baseId); if (it) { it.ilvl = Math.max(it.ilvl || 1, il); B.Ho(it, row.def); it.identified = true; } }
    } else if (row.kind === "charm") {
      var size = row.size || String(row.id || "small").split(":")[0];
      var ilCharm = il;
      if (root.ABCharms && ABCharms.rarityMinIlvl && row.rarity) ilCharm = Math.max(ilCharm, capVendorIlvl(ABCharms.rarityMinIlvl(row.rarity), row, null));
      it = B.la && B.la(null, size, Math.random, { ilvl: ilCharm });
      if (it && root.ABCharms && ABCharms.roll) it = ABCharms.roll(it, ilCharm, Math.random, null, row.rarity);
    }
    else if (row.kind === "runeword" && row.def) {
      var w = row.def, bs = ((B && B.bases) || []).filter(function (b) { return (w.slots || []).indexOf(b.slot) >= 0 && (b.maxSockets || 0) >= (w.runes || []).length; });
      var pick = bs[0], wrank;
      if (pick) {
        it = B._e(pick.id);
        if (B.rn) B.rn(it, w.runes.length);
        (w.runes || []).forEach(function (r) { if (B.on && B.Oe) B.on(it, B.Oe(r)); });
        wrank = wordRankOf(w);
        if (w.elder) it.elderWord = true;
        if (root.ABForge && ABForge.famApplyRank) ABForge.famApplyRank(it, wrank, null, Math.random, { drop: true });
        else { it.tier = wrank; }
      }
    }
    if (it) { it.identified = true; finishVendorItem(it); }
    return it;
  }

  function buy(equip, maxRolls) {
    if (!on()) return;
    var rows = catalog(), row = rows.find(function (r) { return r.id === V.pick; });
    if (!row) { V.msg = "Pick an item first."; return; }
    var it = (V.preview && V.pick === row.id) ? V.preview : makeVendorItem(row);
    if (!it) { V.msg = "Could not build that item."; return; }
    if (maxRolls && root.ABRollCtl && ABRollCtl.setAll) ABRollCtl.setAll(it, "max");
    V.preview = null;
    var uid = it.uid, p = player(), placed = giveToBag(it);
    if (!placed.ok) { V.msg = placed.why === "potion" ? T("noPotionBag") : T("bagFull"); return; }
    if (equip && !placed.potion && it.slot && B.equip) {
      var slot = it.slot === "ring" ? (p.equipment.ring1 ? "ring2" : "ring1") : it.slot;
      B.equip(it, slot);
    }
    closeBoxIfMoved(uid);
    V.msg = placed.potion ? T("potionBelt") : T("bought", { name: it.name });
    var o2 = S(); if (o2 && o2.ui) o2.ui.selected = null;
    captureListScroll();
    if (B.se) B.se();
    if (B && B.refresh) B.refresh();
  }
  function captureListScroll() {
    var el = typeof document !== "undefined" && document.getElementById("tv-list");
    /* A remounted list reads 0; don't clobber a real offset on the second click / post-buy pointerdown. */
    if (el && el.scrollTop > 0) V.listTop = el.scrollTop;
  }
  function restoreListScroll() {
    var el = typeof document !== "undefined" && document.getElementById("tv-list");
    if (el && V.listTop) el.scrollTop = V.listTop;
  }

  function vendorListHtml() {
    var rows = catalog(), h = [];
    if (!rows.length) h.push('<p class="small muted">Nothing matches.</p>');
    rows.forEach(function (r) {
      var thumb = '<span class="shop-ico tv-ico"></span>';
      try {
        var sample = (V.preview && V.pick === r.id) ? V.preview : null;
        if (sample) thumb = iconHtml(sample);
        else if (root.ASHBOUND && ASHBOUND.itemIcon) thumb = iconHtml(thumbItem(r));
      } catch (err) {}
      h.push('<button type="button" class="tv-row' + (V.pick === r.id ? " on" : "") + '" data-act="tt-tv-pick" data-id="' + esc(r.id) + '">' + thumb + '<span class="tv-name">' + esc(r.name) + '</span><span class="small muted">' + esc(r.tag || (r.kind + (r.slot ? " · " + r.slot : ""))) + "</span></button>");
    });
    if (rows.length) h.push('<p class="small muted tv-count" data-tv-count="' + rows.length + '">' + rows.length + (rows.length === 1 ? " match" : " matches") + ".</p>");
    return h.join("");
  }
  function paintVendorList() {
    var list = typeof document !== "undefined" && document.getElementById("tv-list");
    if (!list) return false;
    var top = list.scrollTop;
    list.innerHTML = vendorListHtml();
    list.scrollTop = (V.listTop || top);
    return true;
  }
  function rememberSearchCaret() {
    var el = typeof document !== "undefined" && document.getElementById("tv-search");
    if (el && document.activeElement === el) {
      V._keepQ = true;
      try { V._caret = el.selectionStart; } catch (e) { V._caret = (V.q || "").length; }
    } else V._keepQ = false;
  }
  function restoreSearchFocus() {
    if (!V._keepQ) return;
    var el = typeof document !== "undefined" && document.getElementById("tv-search");
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
    try {
      var c = V._caret == null ? (el.value || "").length : V._caret;
      if (el.setSelectionRange) el.setSelectionRange(c, c);
    } catch (e) {}
  }

  function vendorHtml() {
    root.ABRiftPick && ABRiftPick.trackFields && ABRiftPick.trackFields("vendor", V, ["q", "cat", "slot", "rarity", "ilvl", "exact", "pick", "listTop", "awaken", "awakenLevel"]);
    if (!on()) return '<p class="small">The test kit is off.</p>';
    var p = player();
    if (!p) return '<p class="small">Start a hero first.</p>';
    if (!V.ilvl) V.ilvl = Math.min(P().ilvlCap || 54, p.level || 20);
    if (!V.rarity) V.rarity = "rare";
    /* v94b N-TestVendor: Category used to list Weapons / Armor / Jewelry, which repeated the Slot picker next to it.
       Category now picks the item kind only (All, Item bases, Uniques, ...); Slot picks the equipment slot. */
    var SLOT_CATS = { weapon: 1, armor: 1, jewelry: 1 };
    var cats = [], sawBases = false;
    (P().vendorCats || []).forEach(function (c) {
      if (SLOT_CATS[c[0]]) { if (!sawBases) { cats.push(["bases", "Item bases"]); sawBases = true; } return; }
      cats.push(c);
    });
    if (!sawBases && !cats.some(function (c) { return c[0] === "bases"; })) cats.splice(Math.min(1, cats.length), 0, ["bases", "Item bases"]);
    var catSel = SLOT_CATS[V.cat] ? "bases" : (V.cat || "all");
    var rares = (P().rarities || []).slice();
    if (!rares.some(function (x) { return x[0] === "rare"; })) rares.unshift(["rare", "Rare"]);
    if (!rares.some(function (x) { return x[0] === "magic"; })) rares.unshift(["magic", "Magic"]);
    var slots = ["", "weapon", "offhand", "helm", "armor", "gloves", "boots", "belt", "ring", "amulet"];
    var h = [];
    h.push('<div class="tv" data-ab-scroll-root="testvendor">');
    h.push('<input id="tv-search" class="tt-in tv-search" data-tv="q" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Search name or base" value="' + esc(V.q) + '">');
    /* v91d rollctl (Scott): the category tabs repeated the dropdowns below and pushed the item list off a 390px-tall screen.
       One Category dropdown lists every tab (data testkitPresets.vendorCats, plus any later tab such as v91c Potions). */
    h.push('<div class="tv-filters tv-grid">');
    h.push('<label class="tt-row"><span>' + esc(T("category")) + '</span><select class="tt-in" id="tv-cat" data-tv="cat">' + cats.map(function (c) {
      return '<option value="' + esc(c[0]) + '"' + (catSel === c[0] ? " selected" : "") + ">" + esc(c[1]) + "</option>";
    }).join("") + "</select></label>");
    h.push('<label class="tt-row"><span>Slot</span><select class="tt-in" data-tv="slot">' + slots.map(function (s) {
      return '<option value="' + esc(s) + '"' + (V.slot === s ? " selected" : "") + ">" + (s || "Any") + "</option>";
    }).join("") + "</select></label>");
    h.push('<label class="tt-row"><span>Rarity</span><select class="tt-in" data-tv="rarity">' + rares.map(function (x) {
      return '<option value="' + esc(x[0]) + '"' + (V.rarity === x[0] ? " selected" : "") + ">" + esc(x[1]) + "</option>";
    }).join("") + "</select></label>");
    var ilTop = vendorIlvlCeiling(pickedRow(), V.preview);
    if ((V.ilvl | 0) > ilTop) V.ilvl = ilTop;
    var ilTip = T("ilvlMaxTip", { max: ilTop, rift: riftIlvlMax(), cw: cwIlvlTop() });
    h.push('<label class="tt-row tv-ilvl"><span>Item level</span><span class="tv-ilvl-box"><input class="tt-in tt-num" data-tv="ilvl" type="number" inputmode="numeric" min="1" max="' + ilTop + '" value="' + esc(V.ilvl) + '" title="' + esc(ilTip) + '"><button type="button" class="btn slim" data-act="tt-tv-ilvl-max" title="' + esc(ilTip) + '">' + esc(T("ilvlMax")) + "</button></span></label>");
    h.push('<label class="tt-row"><span>Awaken</span><select class="tt-in" data-tv="awaken">' +
      [["none", "None"], ["level", "Pick level"], ["full", "Fully awakened"]].map(function (x) {
        return '<option value="' + x[0] + '"' + (V.awaken === x[0] ? " selected" : "") + ">" + x[1] + "</option>";
      }).join("") + "</select></label>");
    if (V.awaken === "level") {
      var awMax = 8, ai;
      h.push('<label class="tt-row"><span>Awaken level</span><select class="tt-in" data-tv="awakenLevel">');
      for (ai = 1; ai <= awMax; ai++) h.push('<option value="' + ai + '"' + ((V.awakenLevel | 0) === ai ? " selected" : "") + ">" + ai + "</option>");
      h.push("</select></label>");
    }
    h.push('<label class="tt-row"><span>Max upgrades</span><select class="tt-in" data-tv="maxUp">' +
      '<option value="0"' + (!V.maxUp ? " selected" : "") + ">Off</option>" +
      '<option value="1"' + (V.maxUp ? " selected" : "") + ">Temper and tier maxed</option></select></label>");
    var sockCur = socketChoice();
    h.push('<label class="tt-row tv-sockets"><span>Sockets</span><select class="tt-in" id="tv-sockets" data-tv="sockets">' +
      [["auto", "Auto"], ["0", "0"], ["1", "1"], ["2", "2"], ["3", "3"]].map(function (x) {
        return '<option value="' + x[0] + '"' + ((sockCur == null ? "auto" : String(sockCur)) === x[0] ? " selected" : "") + ">" + x[1] + "</option>";
      }).join("") + "</select></label>");
    h.push("</div>");
    h.push('<div class="tv-list" id="tv-list">');
    h.push(vendorListHtml());
    h.push("</div>");
    if (V.pick) {
      h.push('<div class="row tv-buy"><button type="button" class="btn primary" data-act="tt-tv-bag">' + esc(T("buyBag")) + "</button>");
      h.push('<button type="button" class="btn" data-act="tt-tv-equip">' + esc(T("buyEquip")) + "</button>");
      var pv = (V.preview && root.ABRollCtl && ABRollCtl.hasRolls) ? ABRollCtl.hasRolls(V.preview) : false;
      if (pv) h.push('<button type="button" class="btn" data-act="tt-tv-bag-max">' + esc(T("buyMaxRolls")) + "</button>");
      h.push("</div>");
    }
    if (V.msg) h.push('<p class="small tv-msg">' + esc(V.msg) + "</p>");
    h.push('<button type="button" class="btn" data-act="panel" data-panel="menu">Back to Menu</button>');
    h.push("</div>");
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(function () { restoreListScroll(); restoreSearchFocus(); });
      requestAnimationFrame(function () { requestAnimationFrame(function () { restoreListScroll(); restoreSearchFocus(); }); });
    }
    setTimeout(function () { restoreListScroll(); restoreSearchFocus(); }, 0);
    setTimeout(function () { restoreListScroll(); restoreSearchFocus(); }, 50);
    setTimeout(function () { restoreListScroll(); restoreSearchFocus(); }, 120);
    setTimeout(function () { restoreListScroll(); restoreSearchFocus(); }, 300);
    setTimeout(function () { restoreListScroll(); restoreSearchFocus(); }, 450);
    return h.join("");
  }

  function act(e, t) {
    if (!e || String(e).indexOf("tt-") !== 0) return false;
    if (!on() && e !== "tt-open") return false;
    if (e === "tt-qb-prep") { Q.confirm = true; Q.msg = ""; return true; }
    if (e === "tt-qb-cancel") { Q.confirm = false; Q.msg = ""; return true; }
    if (e === "tt-qb-backup") { Q.msg = backupNow() ? T("backed") : "Could not write a backup."; return true; }
    if (e === "tt-qb-restore") { Q.msg = restoreBackup() ? "Backup restored." : "No backup found."; Q.confirm = false; if (B && B.refresh) B.refresh(); return true; }
    if (e === "tt-qb-apply") {
      if (!Q.confirm) { Q.confirm = true; return true; }
      Q.msg = applyQuickBuild();
      if (B && B.refresh) B.refresh();
      return true;
    }
    if (e === "tt-grounds") { goGrounds(); return true; }
    if (e === "tt-tv-open") {
      var o = S(); if (o && o.ui) { o.ui.panel = "testvendor"; o.ui.talk = null; } if (B && B.refresh) B.refresh(); return true;
    }
    if (e === "tt-tv-cat") { V.cat = (t && t.cat) || "all"; V.pick = ""; V.msg = ""; return true; }
    if (e === "tt-tv-pick") {
      V.pick = (t && t.id) || ""; V.msg = "";
      var row = catalog().find(function (r) { return r.id === V.pick; });
      /* the box follows the picked item's ceiling: a class weapon is always item level 80; others top out at the rift cap (54) */
      if (rowIsClassWeapon(row, null)) V.ilvl = cwIlvlTop();
      else if ((V.ilvl | 0) > riftIlvlMax()) V.ilvl = riftIlvlMax();
      openPreview(row ? makeVendorItem(row) : null);
      return true;
    }
    if (e === "tt-tv-bag") { buy(false); return true; }
    if (e === "tt-tv-equip") { buy(true); return true; }
    if (e === "tt-tv-bag-max") { buy(false, true); return true; }
    if (e === "tt-tv-ilvl-max") {
      var rowM = pickedRow();
      var top = maxLegalIlvl(rowM, V.preview);
      V.ilvl = top; V.msg = T("ilvlMaxSet", { ilvl: top, name: rowM ? rowM.name : "" }).replace(/\s+\.$/, ".");
      /* keep edited rolls on the preview: re-level the same copy instead of dropping it */
      if (V.preview && rowM) relevelItem(V.preview, top);
      else V.preview = null;
      if (B && B.refresh) B.refresh();
      return true;
    }
    return false;
  }

  function onChange(ev) {
    var el = ev.target; if (!el || !el.closest || !el.closest("#panel")) return;
    if (el.dataset && el.dataset.tk) {
      var k = el.dataset.tk, v = el.type === "number" ? Number(el.value) : el.value;
      if (k === "level" || k === "paragon") Q[k] = Number(v); else Q[k] = v;
      Q.msg = "";
    }
    if (el.dataset && el.dataset.tv) {
      var k2 = el.dataset.tv, v2 = el.type === "number" ? Number(el.value) : el.value;
      if (k2 === "maxUp") v2 = v2 === "1" || v2 === 1 || v2 === true;
      if (k2 === "awakenLevel") v2 = Number(v2);
      if (k2 === "ilvl") v2 = capVendorIlvl(Number(v2) || 1, pickedRow(), V.preview);
      if (k2 === "cat" && v2 !== V.cat) V.pick = "";
      if (k2 === "sockets") v2 = (v2 === "auto" || v2 === "") ? "auto" : String(Math.max(0, Math.min(3, Number(v2) | 0)));
      V[k2] = v2; V.msg = ""; V.preview = null;
      if (k2 === "sockets" && V.pick) {
        var rowS = catalog().find(function (r) { return r.id === V.pick; });
        if (rowS) { openPreview(makeVendorItem(rowS)); return; }
      }
      var o3 = S(); if (o3 && o3.ui && o3.ui.selected && o3.ui.selected.from === "testvendor") o3.ui.selected = null;
      if (B && B.refresh) B.refresh();
    }
  }
  if (root.document) {
    document.addEventListener("pointerdown", function (ev) {
      var t = ev.target && ev.target.closest && ev.target.closest("[data-act^='tt-tv']");
      if (t) captureListScroll();
    }, true);
    document.addEventListener("change", onChange);
    document.addEventListener("scroll", function (ev) {
      if (ev.target && ev.target.id === "tv-list") V.listTop = ev.target.scrollTop;
    }, true);
    document.addEventListener("input", function (ev) {
      var el = ev.target;
      if (el && el.dataset && el.dataset.tv === "q") {
        /* v88w1: never rebuild the panel (or the input) on a keystroke — that steals iOS focus and the caret. */
        V.q = el.value;
        V._keepQ = true;
        try { V._caret = el.selectionStart; } catch (e) { V._caret = (V.q || "").length; }
        if (V._qTimer) { clearTimeout(V._qTimer); V._qTimer = 0; }
        V._qTimer = setTimeout(function () { V._qTimer = 0; paintVendorList(); }, 160);
      }
    });
    var _rf = B && B.refresh;
    if (_rf && !B._tkListHook) {
      B._tkListHook = true;
      B.refresh = function () {
        rememberSearchCaret();
        var r = _rf.apply(this, arguments);
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(function () { restoreListScroll(); restoreSearchFocus(); });
        else setTimeout(function () { restoreListScroll(); restoreSearchFocus(); }, 0);
        return r;
      };
    }
    if (!document.getElementById("ab-tk-style")) {
      var st = document.createElement("style"); st.id = "ab-tk-style";
      st.textContent = ".tv{display:flex;flex-direction:column;gap:8px;padding-bottom:8px}" +
        ".tv-title{margin:0;font-size:16px}.tv-search{min-height:44px;width:100%;box-sizing:border-box}" +
        ".tv-cats,.tv-buy{display:flex;flex-wrap:wrap;gap:6px}.tv-cats .btn{min-height:44px;flex:1 1 110px}" +
        ".tv-filters{display:flex;flex-direction:column;gap:6px}" +
        ".tv .tv-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 10px}" +
        ".tv .tv-grid .tt-row{min-width:0}.tv .tv-grid .tt-row>span{max-width:none;flex:0 0 auto}" +
        ".tv .tv-grid .tt-in{min-width:0;flex:1 1 auto;width:100%}" +
        ".tv-ilvl-box{display:flex;gap:4px;flex:1 1 auto;min-width:0}.tv-ilvl-box .tt-num{flex:1 1 40px;min-width:0}.tv-ilvl-box .btn{flex:0 0 auto;min-height:44px;padding:0 10px}" +
        ".tv-row .tv-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tv-row .small{white-space:nowrap}" +
        ".tv-list{display:flex;flex-direction:column;gap:4px;flex:1 1 auto;min-height:140px;max-height:min(58vh,420px);overflow:auto;-webkit-overflow-scrolling:touch}" +
        ".tv-row{display:flex;justify-content:flex-start;align-items:center;gap:8px;min-height:48px;padding:4px 10px;text-align:left;background:#1c1612;color:#f0e2c4;border:1px solid var(--line-dim,#4a3a28);border-radius:8px}" +
        ".tv-row .shop-ico,.tv-row .tv-ico{width:40px;height:40px;padding:2px;box-sizing:border-box;flex:none}" +
        ".tv-row .tv-name{flex:1;min-width:0}" +
        ".tv-row .small{flex:none}" +
        ".tv-row.on{border-color:#c4a050;background:#2a2218}" +
        "#panel:has(.tv) .panel-head,#panel:has(.tk-quick) .panel-head{max-width:none}" +
        "@supports (padding:max(0px)){.tv{padding-left:max(0px,env(safe-area-inset-left));padding-right:max(0px,env(safe-area-inset-right))}}";
      document.head.appendChild(st);
    }
  }

  if (on()) try { syncZones(); } catch (e) {}

  root.ABTestKit = {
    on: on, syncZones: syncZones, toolsHtml: toolsHtml, vendorHtml: vendorHtml, vendorCatalog: catalog, menuButtons: menuButtons,
    act: act, goGrounds: goGrounds, applyQuickBuild: applyQuickBuild, backupNow: backupNow, previewLoadout: previewLoadout,
    applyCharms: applyCharms, applySockets: applySockets, restoreBackup: restoreBackup, hasBackup: hasBackup, qbSlotKey: qbSlotKey, lastBuild: function () { return lastBuild; }, previewItem: previewItem, state: { Q: Q, V: V }, grant: function (pl) {
      return root.ABZones && ABZones.grantGrounds ? ABZones.grantGrounds(pl || player()) : false;
    }
  };
})(self);

/* v88o extras: bug snapshot, loadouts, share/import save, spawn arena, god / instant CD, what's new. */
(function (root) {
  "use strict";
  var TK = root.ABTestKit, C = root.ASHBOUND_CONFIG, B = root.ABSTG_BRIDGE;
  if (!TK) return;
  var errs = [], god = false, instant = false, hooked = false, arenaHud = null;
  var AState = { monster: "", pack: 3, boss: "cinder_maw", rank: "normal", tier: "8", share: "", importCode: "", slotMsg: "", snapText: "" };

  function D() { return root.ASHBOUND_DATA || {}; }
  function on() { return TK.on && TK.on(); }
  function P() { return D().testkitPresets || {}; }
  function G() { return D().testGrounds || {}; }
  function Lcfg() { return D().testkitLoadouts || {}; }
  function Wcfg() { return D().whatsnew || {}; }
  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function T(k, bag) {
    var s = (P().text || {})[k] || (G().text || {})[k] || k;
    return String(s).replace(/\{(\w+)\}/g, function (_, n) { return bag && bag[n] != null ? bag[n] : ""; });
  }
  function S() { return B && B.o; }
  function player() { var o = S(); return o && o.player; }
  function pref() { return (C && C.STORAGE_PREFIX) || "ashbound-staging:"; }
  function lsGet(k) { try { return root.localStorage && localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (root.localStorage) localStorage.setItem(k, v); return true; } catch (e) { return false; } }

  /* ---- console ring (last ~20) ---- */
  function pushErr(msg) {
    var line = String(msg || "").slice(0, 500);
    if (!line) return;
    var t = new Date();
    var stamp = (t.getHours() < 10 ? "0" : "") + t.getHours() + ":" + (t.getMinutes() < 10 ? "0" : "") + t.getMinutes() + ":" + (t.getSeconds() < 10 ? "0" : "") + t.getSeconds();
    errs.push("[" + stamp + "] " + line);
    if (errs.length > 20) errs.splice(0, errs.length - 20);
  }
  function hookConsole() {
    if (hooked || !root.console) return;
    hooked = true;
    var ce = console.error, cw = console.warn;
    console.error = function () { try { pushErr("error: " + [].join.call(arguments, " ")); } catch (e) {} return ce.apply(console, arguments); };
    root.addEventListener("error", function (ev) { pushErr((ev && ev.message) || ev); });
    root.addEventListener("unhandledrejection", function (ev) { pushErr("unhandled: " + ((ev && ev.reason && (ev.reason.message || ev.reason)) || ev)); });
  }
  hookConsole();
  TK.errors = function () { return errs.slice(); };

  /* ---- what's new ---- */
  function ver() { return (C && C.VERSION) || ""; }
  function wnKey() { return pref() + "whatsnew:" + ver(); }
  function wnItems() {
    var all = (Wcfg().versions) || {}, cur = all[ver()] || null, items = [], v, block;
    /* include this version and, for v88o, also v88n so Scott can tick both */
    var order = [];
    if (all.v88n) order.push("v88n");
    if (all.v88o) order.push("v88o");
    if (all.v88p) order.push("v88p");
    if (all.v88x) order.push("v88x"); /* v88x-uniques: TTPC-120 block shows while VERSION stays v88w */
    if (all.v88y) order.push("v88y");
    if (order.indexOf(ver()) < 0 && all[ver()]) order.push(ver());
    order.forEach(function (id) {
      block = all[id];
      if (!block || !block.items) return;
      items.push({ version: id, title: block.title || id, intro: block.intro || "", lookAt: block.lookAt || [], items: block.items });
    });
    return items;
  }
  function wnResults() {
    try { return JSON.parse(lsGet(wnKey()) || "null") || { version: ver(), ticks: {}, notes: {}, savedAt: 0 }; } catch (e) { return { version: ver(), ticks: {}, notes: {}, savedAt: 0 }; }
  }
  function wnSave(part) {
    var r = wnResults(), ticks = part && part.ticks ? part.ticks : (part && !part.notes && part) || r.ticks;
    /* allow wnSave(ticks) from older callers, or wnSave({ticks, notes}) */
    if (part && (part.ticks || part.notes || part.dismissed != null)) {
      if (part.ticks) r.ticks = part.ticks;
      if (part.notes) r.notes = part.notes;
      if (part.dismissed != null) r.dismissed = part.dismissed;
    } else if (part && !part.ticks && !part.notes) r.ticks = part;
    r.notes = r.notes || {};
    r.ticks = r.ticks || ticks || {};
    r.version = ver();
    r.savedAt = Date.now();
    lsSet(wnKey(), JSON.stringify(r));
    return r;
  }
  function wnReportText() {
    var res = wnResults(), blocks = wnItems(), lines = [], i, j, it, key, mark, note, look, row, bit, w;
    w = Wcfg() || {};
    lines.push("Ashbound " + ver() + (C && C.STAGING ? " (staging)" : ""));
    if (!blocks.length) lines.push("No checklist for this build.");
    for (i = 0; i < blocks.length; i++) {
      lines.push((blocks[i].title || blocks[i].version) + ":");
      look = lookAtOf(blocks[i]);
      if (look.length) {
        lines.push((w.lookAtTitle || "To look at") + ":");
        for (j = 0; j < look.length; j++) {
          row = look[j];
          bit = "  - " + (row.what || "");
          if (row.where) bit += " — " + (w.lookAtWhereLab || "Where") + ": " + row.where;
          if (row.feel) bit += " — " + (w.lookAtFeelLab || "Feel for") + ": " + row.feel;
          lines.push(bit);
        }
      }
      if ((blocks[i].items || []).length) lines.push((w.changesTitle || "Changes") + ":");
      for (j = 0; j < (blocks[i].items || []).length; j++) {
        it = blocks[i].items[j];
        if (ticksOn()) {
          key = blocks[i].version + ":" + it.id;
          mark = (res.ticks && res.ticks[key]) || "unticked";
          note = (res.notes && res.notes[key]) || "";
          lines.push("  " + (it.id || key) + ": " + String(mark).toUpperCase());
          if (note) lines.push("    " + note.replace(/\n/g, "\n    "));
        } else {
          lines.push("  - " + (it.text || it.id));
        }
      }
    }
    return lines.join("\n");
  }
  function wnSeen() { var r = wnResults(); return !!(r.savedAt || r.dismissed); }

  function ticksOn() {
    var w = Wcfg();
    return !!(w && w.ticksEnabled);
  }
  function lookAtOf(block) {
    var raw = (block && block.lookAt) || [], out = [], i, x;
    for (i = 0; i < raw.length; i++) {
      x = raw[i];
      if (x && (x.what || x.where || x.feel)) out.push(x);
    }
    return out;
  }
  function wnLookHtml(b) {
    var look = lookAtOf(b);
    if (!look.length) return "";
    var w = Wcfg() || {};
    var h = ['<section class="wn-look" data-wn-look="' + esc(b.version) + '">'];
    h.push('<h4 class="wn-look-title">' + esc(w.lookAtTitle || T("wnLookAt") || "To look at") + "</h4>");
    look.forEach(function (row) {
      h.push('<div class="wn-look-item">');
      if (row.what) h.push('<p class="wn-look-what">' + esc(row.what) + "</p>");
      if (row.where) h.push('<p class="wn-look-where"><span class="wn-look-lab">' + esc(w.lookAtWhereLab || T("wnLookWhere") || "Where") + "</span> " + esc(row.where) + "</p>");
      if (row.feel) h.push('<p class="wn-look-feel"><span class="wn-look-lab">' + esc(w.lookAtFeelLab || T("wnLookFeel") || "Feel for") + "</span> " + esc(row.feel) + "</p>");
      h.push("</div>");
    });
    h.push("</section>");
    return h.join("");
  }
  function wnItemHtml(b, it, res) {
    var key = b.version + ":" + it.id;
    var mark = (res.ticks && res.ticks[key]) || "";
    var note = (res.notes && res.notes[key]) || "", open = mark === "fail" || !!note;
    var h = ['<div class="wn-item" data-wn-key="' + esc(key) + '"><p>' + esc(it.text) + "</p>"];
    if (ticksOn()) {
      h.push('<div class="row wn-tick">');
      h.push('<button type="button" class="btn slim' + (mark === "pass" ? " primary" : "") + '" data-act="tt-wn-tick" data-id="' + esc(key) + '" data-v="pass">Pass</button>');
      h.push('<button type="button" class="btn slim' + (mark === "fail" ? " primary" : "") + '" data-act="tt-wn-tick" data-id="' + esc(key) + '" data-v="fail">Fail</button>');
      if (mark === "pass" && !note) h.push('<button type="button" class="btn slim" data-act="tt-wn-note" data-id="' + esc(key) + '">Note</button>');
      h.push("</div>");
      if (open) h.push('<textarea class="wn-note" data-wn-note="' + esc(key) + '" rows="3" placeholder="' + esc(T("wnNoteHint") || "Note (optional)") + '">' + esc(note) + "</textarea>");
    }
    h.push("</div>");
    return h.join("");
  }

  function wnHtml() {
    if (!on()) return '<p class="small">The test kit is off.</p>';
    var blocks = wnItems(), res = wnResults(), h = ['<div class="wn" data-ab-scroll-root="whatsnew">'];
    if (!blocks.length) h.push('<p class="small">No checklist for this build.</p>');
    blocks.forEach(function (b) {
      h.push('<h3 class="tv-title">' + esc(b.title) + "</h3>");
      if (b.intro) h.push('<p class="small muted">' + esc(b.intro) + "</p>");
      h.push(wnLookHtml(b));
      if ((b.items || []).length) {
        h.push('<h4 class="wn-changes-title">' + esc((Wcfg() || {}).changesTitle || T("wnChanges") || "Changes") + "</h4>");
      }
      (b.items || []).forEach(function (it) { h.push(wnItemHtml(b, it, res)); });
    });
    h.push('<div class="row wn-actions">');
    if (ticksOn()) {
      h.push('<button type="button" class="btn primary" data-act="tt-wn-save">Save and close</button>');
    } else {
      h.push('<button type="button" class="btn primary" data-act="tt-wn-save">' + esc(T("wnClose") || "Close") + "</button>");
    }
    h.push('<button type="button" class="btn" data-act="tt-wn-copy">' + esc(T("wnCopy") || "Copy report") + "</button>");
    h.push('<button type="button" class="btn" data-act="tt-wn-later">Later</button></div></div>');
    return h.join("");
  }
  var wnAutoShown = false;
  function maybeWhatsNew() {
    if (root.navigator && navigator.webdriver) return;
    if (!on() || wnSeen() || wnAutoShown) return;
    var o = S();
    if (!o || o.mode !== "play" || !o.player || o.ui.panel) return;
    wnAutoShown = true;
    o.ui.panel = "whatsnew";
    if (B && B.refresh) B.refresh();
  }

  /* ---- bug snapshot ---- */
  function gearLines(p) {
    var eq = (p && p.equipment) || {}, k, it, out = [];
    Object.keys(eq).forEach(function (k) {
      it = eq[k];
      if (!it) return;
      out.push(k + ": " + (it.name || it.baseId || "?") + " · " + (it.rarity || it.tier || "") + " il" + (it.ilvl || "?") + (it.uniqueId ? " [" + it.uniqueId + "]" : "") + (it.setId ? " set:" + it.setId : ""));
    });
    return out;
  }
  function snapshotText() {
    var o = S(), p = player(), w = o && o.world, lines = [], res = wnResults(), k;
    lines.push("Ashbound bug snapshot");
    lines.push("version: " + ver() + (C && C.STAGING ? " (staging)" : ""));
    lines.push("testKit: " + (on() ? "on" : "off") + "  god: " + (god ? "on" : "off") + "  instantCD: " + (instant ? "on" : "off"));
    if (p) {
      lines.push("hero: " + (p.name || "?") + "  class: " + (p.classId || "?") + "  level: " + p.level + (p.paragonLevel ? " P" + p.paragonLevel : ""));
      lines.push("zone: " + ((w && (w.name || w.id)) || "?") + "  pos: " + (p.x != null ? (Math.round(p.x * 10) / 10 + ", " + Math.round(p.y * 10) / 10) : "?"));
      lines.push("gold: " + (p.gold || 0));
      lines.push("gear:");
      gearLines(p).forEach(function (g) { lines.push("  " + g); });
    }
    if (ticksOn()) {
      lines.push("what's new (" + (res.version || ver()) + "):");
      var ticks = res.ticks || {}, keys = Object.keys(ticks);
      if (!keys.length) lines.push("  (none ticked yet)");
      keys.sort().forEach(function (k) {
        lines.push("  " + k + ": " + ticks[k]);
        if (res.notes && res.notes[k]) lines.push("    note: " + res.notes[k]);
      });
      Object.keys(res.notes || {}).sort().forEach(function (k) {
        if (ticks[k]) return;
        lines.push("  " + k + ": (no tick)");
        lines.push("    note: " + res.notes[k]);
      });
    }
    lines.push("console errors (last " + errs.length + "):");
    if (!errs.length) lines.push("  (none captured)");
    else errs.forEach(function (e) { lines.push("  " + e); });
    return lines.join("\n");
  }
  function copyText(text) {
    AState.snapText = text;
    try {
      if (root.navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    try {
      var ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", "readonly");
      ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0";
      document.body.appendChild(ta); ta.select(); document.execCommand("copy"); document.body.removeChild(ta);
      return true;
    } catch (e2) { return false; }
  }

  /* ---- god / instant ---- */
  function hookCombat() {
    var A = root.ASHBOUND;
    if (!A || A._tkDmgWrapped || !A.dealDamage) return;
    var Dmg = A.dealDamage;
    A.dealDamage = function (state, target, pkt) {
      if (god && on() && state && target && target === state.player) return 0;
      return Dmg.apply(this, arguments);
    };
    A._tkDmgWrapped = true;
  }
  function tickToggles() {
    if (!on()) return;
    hookCombat();
    var p = player();
    if (instant && p && p.cooldowns) {
      var k; for (k in p.cooldowns) delete p.cooldowns[k];
      if (p.attackTimer) p.attackTimer = 0;
    }
    leashArena();
    paintArenaHud();
  }

  /* ---- arena ---- */
  function arenaCfg() { return G().arena || null; }
  function stampArena(w) {
    var A = arenaCfg();
    if (!w || !w.tiles || !A) return w;
    var W = w.w, x, y, i, gate, wall = 1, floor = 0;
    for (y = A.y0 | 0; y <= (A.y1 | 0); y++) {
      for (x = A.x0 | 0; x <= (A.x1 | 0); x++) {
        if (x < 0 || y < 0 || x >= W || y >= w.h) continue;
        gate = A.gate && x === (A.gate.x | 0) && y >= (A.gate.y0 | 0) && y <= (A.gate.y1 | 0);
        i = y * W + x;
        if (gate) w.tiles[i] = 6; /* PATH */
        else if ((x === (A.x0 | 0) || x === (A.x1 | 0) || y === (A.y0 | 0) || y === (A.y1 | 0))) w.tiles[i] = wall;
        else if (x > A.x0 && x < A.x1 && y > A.y0 && y < A.y1) w.tiles[i] = floor;
      }
    }
    if (!(w.props || []).some(function (p) { return p.uid === "arena"; })) {
      w.props = w.props || [];
      w.props.push({ uid: "arena", kind: "marker", name: (G().text || {}).arena || "Spawn Arena", x: (A.spawn && A.spawn[0]) || ((A.x0 + A.x1) / 2), y: (A.spawn && A.spawn[1]) || ((A.y0 + A.y1) / 2), radius: 0.2 });
    }
    return w;
  }
  function inArenaRect(x, y, pad) {
    var A = arenaCfg(); if (!A) return false;
    pad = pad == null ? 0.15 : pad;
    return x > A.x0 + pad && x < A.x1 - pad && y > A.y0 + pad && y < A.y1 - pad;
  }
  function playerInArena() {
    var o = S(), p = player();
    return !!(on() && o && o.world && o.world.id === (G().id || "test_grounds") && p && inArenaRect(p.x, p.y, -0.2));
  }
  function inGrounds() {
    var o = S();
    return !!(on() && o && o.world && o.world.id === (G().id || "test_grounds"));
  }
  function hudCfg() { return G().hud || {}; }
  function hudOpen() {
    var H = hudCfg();
    if (H.openOnProximity) return playerInArena();
    return !!AState.hudOpen;
  }
  function clampToArena(m) {
    var A = arenaCfg(); if (!A || !m) return;
    var pad = 0.7, x0 = A.x0 + pad, x1 = A.x1 - pad, y0 = A.y0 + pad, y1 = A.y1 - pad;
    if (m.x < x0) m.x = x0; if (m.x > x1) m.x = x1;
    if (m.y < y0) m.y = y0; if (m.y > y1) m.y = y1;
    if (m.homeX != null) { if (m.homeX < x0 || m.homeX > x1 || m.homeY < y0 || m.homeY > y1) { m.homeX = m.x; m.homeY = m.y; } }
    if (m.walkTo) { var wt = m.walkTo; if (wt.x < x0 || wt.x > x1 || wt.y < y0 || wt.y > y1) m.walkTo = { x: m.x, y: m.y }; }
  }
  function leashArena() {
    var o = S(), A = arenaCfg();
    if (!on() || !o || !o.world || o.world.id !== (G().id || "test_grounds") || !A) return;
    (o.world.monsters || []).forEach(function (m) {
      if (!m || m.dead || m.dummy) return;
      if (m.arena || inArenaRect(m.x, m.y, -0.4)) { m.arena = true; clampToArena(m); }
    });
  }
  function monDef(id) {
    var data = D(), i, list = data.monsters || [], d, k;
    for (i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    var bosses = data.bosses || {};
    for (k in bosses) if (bosses[k] && bosses[k].id === id) return bosses[k];
    var named = { veyra: data.bossVeyra, morra: data.bossMorra, sallow: data.bossSallow, mael: data.bossMael };
    return named[id] || null;
  }
  function ensureBossLookup() {
    var data = D(), list = data.monsters, bosses = data.bosses || {}, k, d;
    if (!Array.isArray(list)) return;
    function add(def) {
      if (!def || !def.id) return;
      if (list.some(function (x) { return x && x.id === def.id; })) return;
      var c = JSON.parse(JSON.stringify(def)); c.testKitOnly = true; list.push(c);
    }
    for (k in bosses) add(bosses[k]);
    add(data.bossVeyra); add(data.bossMorra); add(data.bossSallow); add(data.bossMael);
  }
  function maxRiftTier() {
    if (root.ABPower && ABPower.riftTiers) return ABPower.riftTiers();
    return (((D().power || {}).endgame || {}).riftTiers) || 32;
  }
  function currentTier() {
    root.ABRiftPick && ABRiftPick.trackFields && ABRiftPick.trackFields("arena", AState, ["monster", "pack", "boss", "rank", "tier"]);
    var A = arenaCfg() || {};
    if (AState.tier == null || AState.tier === "") AState.tier = String(A.defaultTier != null ? A.defaultTier : 8);
    return AState.tier;
  }
  function spawnScale(isBoss) {
    var raw = currentTier(), p = player(), zoneLvl = (p && p.level) || 1;
    var out = { mlvl: zoneLvl, hpMul: 1, dmgMul: 1, riftTier: null, label: "" };
    if (raw === "zone" || raw === "Zone" || raw === (arenaCfg() || {}).zoneTier) {
      out.label = T("tierZone", { mlvl: out.mlvl });
      return out;
    }
    var Tiers = maxRiftTier(), t = Math.max(1, Math.min(Tiers, Number(raw) || 1));
    var mlvl = (root.ABPower && ABPower.riftMlvl) ? ABPower.riftMlvl(t) : (32 + t * 3);
    var rank = isBoss ? "boss" : "normal";
    var hpMul = 1, dmgMul = 1;
    if (typeof root.abRiftM === "function") { hpMul = root.abRiftM(t, "hp", rank); dmgMul = root.abRiftM(t, "dmg", rank); }
    else if (root.ABPower && ABPower.riftMul) { hpMul = ABPower.riftMul(t, "hp", rank); dmgMul = ABPower.riftMul(t, "dmg", rank); }
    out.mlvl = mlvl; out.hpMul = hpMul; out.dmgMul = dmgMul; out.riftTier = t;
    out.label = T("tierNow", { tier: t, mlvl: mlvl });
    return out;
  }
  function toastTier() {
    var t = currentTier();
    if (t == null || t === "zone") return "zone level";
    return "rift " + t;
  }
  function kitToast(text, kind) {
    var o = S();
    if (o && o.toasts) o.toasts.push({ text: text, t: 3.4, kind: kind || "good" });
    else if (B && B.toast) B.toast({ toast: text, kind: kind || "good", ok: kind !== "bad" });
  }
  function spawnAt(id, x, y, rank, isBoss) {
    ensureBossLookup();
    var o = S(), A = root.ASHBOUND, m = null, sc = spawnScale(!!isBoss);
    var opts = { mlvl: sc.mlvl, hpMul: sc.hpMul, dmgMul: sc.dmgMul };
    if (sc.riftTier != null) opts.riftTier = sc.riftTier;
    if (!o || !o.world) return { m: null, why: "No world is loaded." };
    if (!(A && A.spawnMonster)) return { m: null, why: "Spawn is not available." };
    m = A.spawnMonster(id, x, y, rank || "normal", opts);
    if (m) {
      m.arena = true; m.homeX = x; m.homeY = y;
      if (isBoss) m.boss = true;
      if (sc.riftTier != null) m.riftTier = sc.riftTier;
      clampToArena(m);
      return { m: m, why: null };
    }
    return { m: null, why: "Could not spawn " + (id || "that monster") + "." };
  }
  function spawnPack() {
    if (!on()) return { n: 0, why: "The test kit is off." };
    if (!playerInWorld()) return { n: 0, why: "Go to the Test Grounds first." };
    var A = arenaCfg(), n = Math.max(1, Math.min(12, AState.pack | 0)), id = AState.monster || (A && A.defaultMonster) || "bramble_hound";
    var c = (A && A.spawn) || [20.5, 8], i, ok = 0, ang, r, x, y, why = null, one;
    for (i = 0; i < n; i++) {
      ang = (Math.PI * 2 * i) / n; r = 0.4 + (n > 1 ? 0.55 : 0);
      x = c[0] + Math.cos(ang) * r; y = c[1] + Math.sin(ang) * r;
      if (!inArenaRect(x, y, 0.6)) { why = why || "Spawn point is outside the arena."; continue; }
      one = spawnAt(id, x, y, AState.rank || "normal", false);
      if (one && one.m) ok++;
      else why = why || (one && one.why) || ("Could not spawn " + id + ".");
    }
    return { n: ok, why: ok ? null : (why || "Could not spawn.") };
  }
  function spawnBoss() {
    if (!on()) return { n: 0, why: "The test kit is off." };
    if (!playerInWorld()) return { n: 0, why: "Go to the Test Grounds first." };
    var A = arenaCfg(), id = AState.boss || (A && A.riftBosses && A.riftBosses[0] && A.riftBosses[0].id) || "cinder_maw";
    var c = (A && A.spawn) || [20.5, 8];
    if (!inArenaRect(c[0], c[1], 0.2)) return { n: 0, why: "Boss spawn is outside the arena." };
    var one = spawnAt(id, c[0], c[1], "boss", true);
    return (one && one.m) ? { n: 1, why: null, name: one.m.name || id } : { n: 0, why: (one && one.why) || ("Could not spawn " + id + ".") };
  }
  function playerInWorld() {
    var o = S();
    return !!(o && o.world && o.world.id === (G().id || "test_grounds"));
  }
  function killAll() {
    var o = S(), A = root.ASHBOUND;
    if (!o || !o.world) return 0;
    var n = 0;
    (o.world.monsters || []).forEach(function (m) {
      if (!m || m.dead || m.dummy) return;
      if (A && A.dealDamage) A.dealDamage(o, m, { phys: 1e12, kind: "special", source: "world", canMiss: false });
      if (!m.dead) { m.hp = 0; m.dead = true; }
      n++;
    });
    return n;
  }
  /* v88w (Scott t1135u): Clear Ground removes every item on the ground in Test Grounds only.
     It does not touch the bag, stash, belt, pouch, cube or worn gear. */
  function clearGround() {
    if (!inGrounds()) return 0;
    var o = S(), w = o && o.world;
    if (!w) return 0;
    var n = (w.loots || []).length;
    w.loots = [];
    return n;
  }
  /* v88w: despawn spawned packs without a death (no loot, no XP). Leave the training dummy. */
  function clearMobs() {
    if (!inGrounds()) return 0;
    var o = S(), w = o && o.world;
    if (!w) return 0;
    var keep = [], n = 0;
    (w.monsters || []).forEach(function (m) {
      if (m && m.dummy) { keep.push(m); return; }
      if (m) { m.dead = true; m.hp = 0; n++; }
    });
    w.monsters = keep;
    return n;
  }
  function monsterOptions() {
    var list = (D().monsters || []).filter(function (m) { return m && m.id && !m.testKitOnly; });
    return list.map(function (m) { return [m.id, m.name || m.id]; });
  }
  function spawnBodyHtml() {
    var H = hudCfg(), A = arenaCfg() || {}, mons = monsterOptions();
    if (!AState.monster) AState.monster = A.defaultMonster || (mons[0] && mons[0][0]) || "";
    if (!AState.boss) AState.boss = (A.riftBosses && A.riftBosses[0] && A.riftBosses[0].id) || "cinder_maw";
    if (!AState.pack) AState.pack = A.defaultPack || 3;
    currentTier();
    var sc = spawnScale(false), maxT = maxRiftTier(), cur = String(currentTier()), i;
    var h = [];
    h.push('<div class="ah-body">');
    h.push('<div class="ah-head"><div class="ah-tier" data-ar-tier-label="1">' + esc(sc.label) + "</div></div>");
    h.push('<div class="ah-row ah-clear">');
    h.push('<button type="button" class="btn primary ah-kill" data-act="tt-ar-kill">' + esc(T("killAll")) + "</button>");
    h.push('<button type="button" class="btn ah-clear-ground" data-act="tt-ar-clear-ground">' + esc(T("clearGround") || "Clear Ground") + "</button>");
    h.push('<button type="button" class="btn ah-clear-mobs" data-act="tt-ar-clear-mobs">' + esc(T("clearMobs") || "Clear Mobs") + "</button>");
    h.push("</div>");
    h.push('<div class="ah-row">');
    h.push('<label class="ah-lab">' + esc(T("riftTier") || "Rift tier") + '</label>');
    h.push('<select class="tt-in ah-tier-sel" data-ar="tier" aria-label="' + esc(T("riftTier") || "Rift tier") + '">');
    h.push('<option value="zone"' + (cur === "zone" ? " selected" : "") + ">" + esc(T("zoneLevel") || "Zone level") + "</option>");
    for (i = 1; i <= maxT; i++) h.push('<option value="' + i + '"' + (cur === String(i) ? " selected" : "") + ">" + i + "</option>");
    h.push("</select>");
    h.push('<select class="tt-in" data-ar="monster">');
    mons.forEach(function (p) { h.push('<option value="' + esc(p[0]) + '"' + (AState.monster === p[0] ? " selected" : "") + ">" + esc(p[1]) + "</option>"); });
    h.push("</select>");
    h.push('<select class="tt-in ah-pack" data-ar="pack">');
    (A.packs || [1, 3, 5, 8]).forEach(function (n) { h.push('<option value="' + n + '"' + ((AState.pack | 0) === n ? " selected" : "") + ">" + n + "</option>"); });
    h.push("</select>");
    h.push('<button type="button" class="btn" data-act="tt-ar-spawn">' + esc(T("spawn")) + "</button>");
    h.push("</div><div class=\"ah-row\">");
    h.push('<select class="tt-in" data-ar="boss">');
    (A.riftBosses || []).concat(A.campaignBosses || []).forEach(function (b) {
      h.push('<option value="' + esc(b.id) + '"' + (AState.boss === b.id ? " selected" : "") + ">" + esc(b.name) + "</option>");
    });
    h.push("</select>");
    h.push('<button type="button" class="btn" data-act="tt-ar-boss">' + esc(T("spawnBoss")) + "</button>");
    h.push("</div></div>");
    return { html: h.join(""), key: [cur, AState.monster, AState.pack, AState.boss, sc.label || ""].join("|") };
  }
  function paintArenaBody(host) {
    if (!host || typeof document === "undefined") return;
    var rec = spawnBodyHtml(), y = host.scrollTop;
    if (host._key !== rec.key || !host.firstChild) {
      host._key = rec.key;
      host.innerHTML = rec.html;
      host.scrollTop = y;
    }
    if (!host._bound) {
      host._bound = true;
      host.addEventListener("change", function (ev) {
        var el = ev.target; if (!el || !el.dataset || !el.dataset.ar) return;
        var k = el.dataset.ar, v = el.value;
        if (k === "pack") AState.pack = Number(v); else AState[k] = v;
      });
    }
  }
  function setHudOpen(v) { AState.hudOpen = !!v; }
  function paintArenaHud() {
    if (typeof document === "undefined") return;
    if (root.ABTestTray) { root.ABTestTray.soon(); return; }
    var H = hudCfg();
    /* v88u: chip stays up while in Test Grounds; the panel opens only from the chip, never from proximity (unless hud.openOnProximity). */
    var showChip = inGrounds() && H.chipWhileInGrounds !== false;
    var open = showChip && hudOpen();
    if (!showChip) { if (arenaHud) arenaHud.classList.add("hidden"); return; }
    if (!arenaHud) {
      arenaHud = document.createElement("div");
      arenaHud.id = "ab-arena-hud";
      document.body.appendChild(arenaHud);
      var lastHudAct = 0, lastHudName = "", swallowClickUntil = 0;
      function onHudAct(ev) {
        var btn = ev.target && ev.target.closest && ev.target.closest("[data-act]");
        if (!btn || !arenaHud.contains(btn)) return;
        ev.preventDefault(); ev.stopPropagation();
        /* v88w1: iOS can fire a compatibility click well after pointerup. Swallow that click so Spawn / Clear / Kill do not run twice, and so an old close-on-chip path cannot undo an open. */
        if (ev.type === "click" && Date.now() < swallowClickUntil) return;
        if (ev.type === "pointerup") swallowClickUntil = Date.now() + 800;
        var name = btn.getAttribute("data-act");
        var now = Date.now();
        if (name === lastHudName && now - lastHudAct < 400) return; /* same button only — opening then tapping Spawn must still work */
        lastHudAct = now;
        lastHudName = name;
        actEx(name, { id: btn.getAttribute("data-id"), n: btn.getAttribute("data-n") });
        if (B && B.refresh) B.refresh();
      }
      arenaHud.addEventListener("pointerup", onHudAct);
      arenaHud.addEventListener("click", onHudAct);
    }
    arenaHud.classList.remove("hidden");
    if (open) arenaHud.classList.add("is-open"); else arenaHud.classList.remove("is-open");
    var mons = monsterOptions(), A = arenaCfg() || {};
    if (!AState.monster) AState.monster = A.defaultMonster || (mons[0] && mons[0][0]) || "";
    if (!AState.boss) AState.boss = (A.riftBosses && A.riftBosses[0] && A.riftBosses[0].id) || "cinder_maw";
    if (!AState.pack) AState.pack = A.defaultPack || 3;
    currentTier();
    var sc = spawnScale(false), maxT = maxRiftTier(), cur = String(currentTier()), i;
    var h = [];
    h.push('<div class="ah-chip">');
    /* v88w1: the chip only opens. A delayed iOS click after pointerup used to hit this same button after it flipped to tt-ar-close and shut the panel. Close with X. */
    h.push('<button type="button" class="btn primary ah-chip-btn" data-act="tt-ar-open" aria-expanded="' + (open ? "true" : "false") + '">' + esc(T("chip") || "Spawn") + "</button>");
    if (H.killAllOnChip !== false) h.push('<button type="button" class="btn primary ah-kill" data-act="tt-ar-kill">' + esc(T("killAll")) + "</button>");
    h.push("</div>");
    if (open) {
      h.push('<div class="ah-body">');
      h.push('<div class="ah-head"><div class="ah-tier" data-ar-tier-label="1">' + esc(sc.label) + "</div>");
      h.push('<button type="button" class="btn ah-x" data-act="tt-ar-close" aria-label="' + esc(T("close") || "Close") + '">' + esc(T("closeMark") || "\u00d7") + "</button></div>");
      h.push('<div class="ah-row">');
      h.push('<label class="ah-lab">' + esc(T("riftTier") || "Rift tier") + '</label>');
      h.push('<select class="tt-in ah-tier-sel" data-ar="tier" aria-label="' + esc(T("riftTier") || "Rift tier") + '">');
      h.push('<option value="zone"' + (cur === "zone" ? " selected" : "") + ">" + esc(T("zoneLevel") || "Zone level") + "</option>");
      for (i = 1; i <= maxT; i++) h.push('<option value="' + i + '"' + (cur === String(i) ? " selected" : "") + ">" + i + "</option>");
      h.push("</select>");
      h.push('<select class="tt-in" data-ar="monster">');
      mons.forEach(function (p) { h.push('<option value="' + esc(p[0]) + '"' + (AState.monster === p[0] ? " selected" : "") + ">" + esc(p[1]) + "</option>"); });
      h.push("</select>");
      h.push('<select class="tt-in ah-pack" data-ar="pack">');
      (A.packs || [1, 3, 5, 8]).forEach(function (n) { h.push('<option value="' + n + '"' + ((AState.pack | 0) === n ? " selected" : "") + ">" + n + "</option>"); });
      h.push("</select>");
      h.push('<button type="button" class="btn" data-act="tt-ar-spawn">' + esc(T("spawn")) + "</button>");
      h.push("</div><div class=\"ah-row\">");
      h.push('<select class="tt-in" data-ar="boss">');
      (A.riftBosses || []).concat(A.campaignBosses || []).forEach(function (b) {
        h.push('<option value="' + esc(b.id) + '"' + (AState.boss === b.id ? " selected" : "") + ">" + esc(b.name) + "</option>");
      });
      h.push("</select>");
      h.push('<button type="button" class="btn" data-act="tt-ar-boss">' + esc(T("spawnBoss")) + "</button>");
      h.push("</div>");
      h.push('<div class="ah-row ah-clear">');
      h.push('<button type="button" class="btn ah-clear-ground" data-act="tt-ar-clear-ground">' + esc(T("clearGround") || "Clear Ground") + "</button>");
      h.push('<button type="button" class="btn ah-clear-mobs" data-act="tt-ar-clear-mobs">' + esc(T("clearMobs") || "Clear Mobs") + "</button>");
      h.push("</div></div>");
    }
    /* v88q: never compare live innerHTML to the source string — WebKit rewrites it every
       paint, which tore down the buttons each frame and swallowed iOS click. Paint only when state changes. */
    var html = h.join(""), key = [open ? 1 : 0, cur, AState.monster, AState.pack, AState.boss, sc.label || ""].join("|");
    if (arenaHud._key !== key || !arenaHud.firstChild) {
      arenaHud._key = key;
      arenaHud.innerHTML = html;
    }
    if (!arenaHud._bound) {
      arenaHud._bound = true;
      arenaHud.addEventListener("change", function (ev) {
        var el = ev.target; if (!el || !el.dataset || !el.dataset.ar) return;
        var k = el.dataset.ar, v = el.value;
        if (k === "pack") AState.pack = Number(v); else AState[k] = v;
      });
    }
  }

  /* ---- loadouts / slots / share ---- */
  function toB64(str) {
    var bytes = root.TextEncoder ? new TextEncoder().encode(str) : (function () { var u = unescape(encodeURIComponent(str)), o = new Uint8Array(u.length), i; for (i = 0; i < u.length; i++) o[i] = u.charCodeAt(i); return o; })();
    var bin = "", i; for (i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return (root.btoa ? btoa(bin) : "").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function fromB64(s) {
    var pad = s.length % 4 === 0 ? "" : "====".slice(s.length % 4);
    var bin = root.atob ? atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad) : "";
    if (root.TextDecoder) return new TextDecoder().decode(Uint8Array.from(bin, function (c) { return c.charCodeAt(0); }));
    try { return decodeURIComponent(escape(bin)); } catch (e) { return bin; }
  }
  function encodeSave(p) {
    if (!p) return "";
    var copy;
    try { copy = JSON.parse(JSON.stringify(p)); } catch (e) { return ""; }
    delete copy.walkTo; delete copy.targetId; delete copy.channel; delete copy.attackTimer;
    return (P().savePrefix || "ABSAVE1:") + toB64(JSON.stringify({ v: 1, version: ver(), player: copy }));
  }
  function decodeSave(text) {
    var pre = P().savePrefix || "ABSAVE1:", s = String(text || "").trim();
    if (!s) return { err: "Paste a save code first." };
    if (s.slice(0, pre.length) !== pre) return { err: "That is not an Ashbound save code. It should start with " + pre };
    try {
      var bag = JSON.parse(fromB64(s.slice(pre.length)));
      if (!bag || !bag.player || !bag.player.classId) return { err: "That save code is missing the hero." };
      return { ok: true, bag: bag };
    } catch (e) { return { err: "Could not read that save code." }; }
  }
  function applyPlayer(src) {
    var o = S(); if (!o || !src) return false;
    var p;
    try { p = JSON.parse(JSON.stringify(src)); } catch (e) { return false; }
    if (root.ABZones && ABZones.grantGrounds) ABZones.grantGrounds(p);
    if (root.ABZones && ABZones.migrateSave) ABZones.migrateSave({ player: p });
    o.player = p;
    if (B.se) B.se();
    if (o.sheet) { p.hp = o.sheet.life; p.mana = o.sheet.mana; }
    return true;
  }
  function slotKey(n) { return pref() + "testkit-slot-" + n; }
  function readSlot(n) { try { return JSON.parse(lsGet(slotKey(n)) || "null"); } catch (e) { return null; } }
  function writeSlot(n) {
    var p = player(); if (!p) return false;
    return lsSet(slotKey(n), JSON.stringify({ at: Date.now(), name: p.name, classId: p.classId, level: p.level, paragonLevel: p.paragonLevel || 0, player: JSON.parse(JSON.stringify(p)) }));
  }
  function loadPreset(id) {
    var list = (Lcfg().presets || []), pr = list.find(function (x) { return x.id === id; }), p = player();
    if (!pr || !p || !on()) return "Pick a loadout first.";
    if (pr.classId && pr.classId !== p.classId) {
      p.classId = pr.classId;
      if (root.ABTree && ABTree.fresh) p.tree = ABTree.fresh(pr.classId);
      p.skills = {}; p.bar = [null, null, null, null];
    }
    var Q = TK.state && TK.state.Q;
    if (Q) { Q.level = pr.level || 50; Q.paragon = pr.paragon || 0; Q.rarity = pr.rarity || "legendary"; Q.mix = pr.mix || "none"; Q.confirm = true; }
    return TK.applyQuickBuild ? TK.applyQuickBuild() : "Could not apply.";
  }

  /* ---- extra tools HTML ---- */
  function extraHtml() {
    if (!on() || !player()) return "";
    var h = [], list = (Lcfg().presets || []), nSlots = (Lcfg().slots || P().playerSlots || 4), i, sl, A = arenaCfg() || {};
    var mons = monsterOptions();
    if (!AState.monster) AState.monster = A.defaultMonster || (mons[0] && mons[0][0]) || "";
    if (!AState.boss) AState.boss = (A.riftBosses && A.riftBosses[0] && A.riftBosses[0].id) || "cinder_maw";
    if (!AState.pack) AState.pack = A.defaultPack || 3;

    h.push('<section class="tt-card"><h3>Toggles</h3>');
    h.push('<div class="row"><button type="button" class="btn' + (god ? " primary" : "") + '" data-act="tt-god">' + esc(T("god")) + ": " + (god ? "ON" : "off") + "</button>");
    h.push('<button type="button" class="btn' + (instant ? " primary" : "") + '" data-act="tt-instant">' + esc(T("instant")) + ": " + (instant ? "ON" : "off") + "</button></div>");
    h.push('<p class="small muted">No game-speed toggle. These stay off when the test kit is off.</p></section>');

    h.push('<section class="tt-card"><h3>' + esc(T("snapshot")) + "</h3>");
    h.push('<button type="button" class="btn primary" data-act="tt-snap">' + esc(T("snapshot")) + "</button>");
    if (AState.snapText) h.push('<textarea class="tv-share" id="tt-snap-box" readonly rows="6">' + esc(AState.snapText) + "</textarea>");
    h.push("</section>");

    h.push('<section class="tt-card"><h3>' + esc(T("loadouts")) + "</h3>");
    list.forEach(function (pr) {
      h.push('<div class="tk-lo"><div><strong>' + esc(pr.name) + '</strong><p class="small muted">' + esc(pr.note || "") + "</p></div>");
      h.push('<button type="button" class="btn" data-act="tt-lo-load" data-id="' + esc(pr.id) + '">' + esc(T("loadPreset")) + "</button></div>");
    });
    h.push("</section>");

    h.push('<section class="tt-card"><h3>' + esc(T("playerSlots")) + "</h3>");
    (function () {
      var qb = null, k = TK.qbSlotKey && TK.qbSlotKey();
      try { qb = k && JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { qb = null; }
      if (qb && qb.player) {
        var when = qb.at ? new Date(qb.at).toLocaleString() : "";
        h.push('<div class="tk-lo"><div><strong>' + esc(T("qbBackup") || "Quick build backup") + "</strong><p class=\"small muted\">" +
          esc((qb.name || "Hero") + " · " + (qb.classId || "") + " · L" + (qb.level || qb.player.level || "?") + (qb.paragonLevel ? " P" + qb.paragonLevel : "") + (when ? " · " + when : "")) +
          "</p></div><div class=\"row\"><button type=\"button\" class=\"btn\" data-act=\"tt-slot-load\" data-n=\"qb\">" + esc(T("loadSlot")) + "</button></div></div>");
      }
    })();
    for (i = 1; i <= nSlots; i++) {
      sl = readSlot(i);
      h.push('<div class="tk-lo"><div><strong>Slot ' + i + "</strong><p class=\"small muted\">" +
        (sl ? esc((sl.name || "Hero") + " · L" + (sl.level || "?") + (sl.paragonLevel ? " P" + sl.paragonLevel : "")) : esc(T("slotEmpty"))) +
        "</p></div><div class=\"row\"><button type=\"button\" class=\"btn\" data-act=\"tt-slot-save\" data-n=\"" + i + "\">" + esc(T("saveSlot")) +
        "</button><button type=\"button\" class=\"btn\" data-act=\"tt-slot-load\" data-n=\"" + i + "\"" + (sl ? "" : " disabled") + ">" + esc(T("loadSlot")) + "</button></div></div>");
    }
    if (AState.slotMsg) h.push('<p class="small">' + esc(AState.slotMsg) + "</p>");
    h.push('<label class="tt-row" style="display:block"><span>' + esc(T("shareSave")) + "</span></label>");
    h.push('<div class="row"><button type="button" class="btn" data-act="tt-share">' + esc(T("shareSave")) + "</button></div>");
    if (AState.share) h.push('<textarea class="tv-share" id="tt-share-box" rows="3">' + esc(AState.share) + "</textarea>");
    h.push('<label class="tt-row" style="display:block"><span>' + esc(T("importSave")) + "</span></label>");
    h.push('<textarea class="tv-share" id="tt-import-box" rows="3" data-tvkeep="import" placeholder="Paste an ABSAVE1: code">' + esc(AState.importCode) + "</textarea>");
    h.push('<button type="button" class="btn" data-act="tt-import">' + esc(T("importSave")) + "</button>");
    h.push("</section>");

    h.push('<section class="tt-card"><h3>' + esc((G().text || {}).arena || "Spawn Arena") + "</h3>");
    h.push('<p class="small muted">A walled yard on the east side of Test Grounds, reached by the path from the spawn. Spawned monsters cannot leave it and scale like a real rift at the chosen tier. Kill All is also on screen while you are in the arena.</p>');
    (function(){ currentTier(); var sc=spawnScale(false), maxT=maxRiftTier(), cur=String(currentTier()), i;
      h.push('<p class="small" data-ar-tier-label="1">' + esc(sc.label) + "</p>");
      h.push('<label class="tt-row"><span>' + esc(T("riftTier") || "Rift tier") + '</span><select class="tt-in" data-ar="tier">');
      h.push('<option value="zone"' + (cur==="zone"?" selected":"") + ">" + esc(T("zoneLevel") || "Zone level") + "</option>");
      for(i=1;i<=maxT;i++) h.push('<option value="'+i+'"'+(cur===String(i)?" selected":"")+">"+i+"</option>");
      h.push("</select></label>");
    })();
    h.push('<label class="tt-row"><span>Monster</span><select class="tt-in" data-ar="monster">');
    mons.forEach(function (p) { h.push('<option value="' + esc(p[0]) + '"' + (AState.monster === p[0] ? " selected" : "") + ">" + esc(p[1]) + "</option>"); });
    h.push("</select></label>");
    h.push('<label class="tt-row"><span>Pack</span><select class="tt-in" data-ar="pack">');
    (A.packs || [1, 3, 5, 8]).forEach(function (n) { h.push('<option value="' + n + '"' + ((AState.pack | 0) === n ? " selected" : "") + ">" + n + "</option>"); });
    h.push("</select></label>");
    h.push('<div class="row"><button type="button" class="btn primary" data-act="tt-ar-go">Go to arena</button><button type="button" class="btn" data-act="tt-ar-spawn">' + esc(T("spawn")) + "</button></div>");
    h.push('<label class="tt-row"><span>Boss</span><select class="tt-in" data-ar="boss">');
    (A.riftBosses || []).concat(A.campaignBosses || []).forEach(function (b) {
      h.push('<option value="' + esc(b.id) + '"' + (AState.boss === b.id ? " selected" : "") + ">" + esc(b.name) + "</option>");
    });
    h.push("</select></label>");
    h.push('<div class="row"><button type="button" class="btn" data-act="tt-ar-boss">' + esc(T("spawnBoss")) + "</button>");
    h.push('<button type="button" class="btn primary" data-act="tt-ar-kill">' + esc(T("killAll")) + "</button></div></section>");

    /* v91y TTPC-195: the stale What's new screen and its buttons are removed */
    return h.join("");
  }

  function actEx(e, t) {
    if (!e || String(e).indexOf("tt-") !== 0) return false;
    if (!on() && e !== "tt-open") return false;
    if (e === "tt-god") { god = !god; hookCombat(); return true; }
    if (e === "tt-instant") { instant = !instant; return true; }
    if (e === "tt-snap") { AState.snapText = snapshotText(); copyText(AState.snapText); if (B && B.toast) B.toast(T("snapCopied"), "good"); return true; }
    if (e === "tt-lo-load") { AState.slotMsg = loadPreset(t && t.id); if (B && B.toast) B.toast(AState.slotMsg, "good"); return true; }
    if (e === "tt-slot-save") { AState.slotMsg = writeSlot(Number(t && t.n) || 1) ? "Saved slot " + (t.n || 1) + "." : "Could not save."; return true; }
    if (e === "tt-slot-load") {
      var nLoad = t && t.n, sl = null;
      if (String(nLoad) === "qb") {
        try { sl = JSON.parse((TK.qbSlotKey && localStorage.getItem(TK.qbSlotKey())) || "null"); } catch (err) { sl = null; }
      } else sl = readSlot(Number(nLoad) || 1);
      AState.slotMsg = sl && sl.player && applyPlayer(sl.player) ? (String(nLoad) === "qb" ? "Quick build backup loaded." : "Loaded slot " + nLoad + ".") : "That slot is empty.";
      return true;
    }
    if (e === "tt-share") { AState.share = encodeSave(player()); copyText(AState.share); if (B && B.toast) B.toast(T("shareCopied"), "good"); return true; }
    if (e === "tt-import") {
      var box = typeof document !== "undefined" && document.getElementById("tt-import-box");
      if (box) AState.importCode = box.value;
      var dec = decodeSave(AState.importCode);
      if (!dec.ok) { AState.slotMsg = dec.err; return true; }
      if (TK.backupNow) TK.backupNow();
      AState.slotMsg = applyPlayer(dec.bag.player) ? T("imported") : "Could not import.";
      return true;
    }
    if (e === "tt-ar-go") {
      if (TK.goGrounds) TK.goGrounds();
      var o = S(), A = arenaCfg(), p = player();
      if (p && A && A.spawn && o && o.world) { p.x = A.spawn[0]; p.y = A.spawn[1] + 1.2; }
      return true;
    }
    if (e === "tt-ar-spawn") {
      var pack = spawnPack();
      if (pack.n) kitToast("Spawned " + pack.n + " at " + toastTier(), "good");
      else kitToast(pack.why || "Could not spawn.", "bad");
      return true;
    }
    if (e === "tt-ar-boss") {
      var boss = spawnBoss();
      if (boss.n) kitToast("Spawned " + (boss.name || "boss") + " at " + toastTier(), "good");
      else kitToast(boss.why || "Could not spawn that boss.", "bad");
      return true;
    }
    if (e === "tt-ar-open") { AState.hudOpen = true; if (root.ABTestTray && ABTestTray.setOpen) ABTestTray.setOpen(true); else paintArenaHud(); return true; }
    if (e === "tt-ar-close") { AState.hudOpen = false; if (root.ABTestTray && ABTestTray.setOpen) ABTestTray.setOpen(false); else paintArenaHud(); return true; }
    if (e === "tt-ar-kill") { var k = killAll(); kitToast("Cleared " + k + ".", "good"); return true; }
    if (e === "tt-ar-clear-ground") {
      var g = clearGround();
      kitToast(T("clearedGround", { n: g }) || ("Cleared " + g + " from the ground."), "good");
      return true;
    }
    if (e === "tt-ar-clear-mobs") {
      var c = clearMobs();
      kitToast(T("clearedMobs", { n: c }) || ("Despawned " + c + "."), "good");
      return true;
    }
    if (e === "tt-wn-open") { var o2 = S(); if (o2 && o2.ui) o2.ui.panel = "whatsnew"; return true; }
    if (e === "tt-wn-tick" || e === "tt-wn-note") {
      if (!ticksOn()) return true;
      var res = wnResults(); res.ticks = res.ticks || {}; res.notes = res.notes || {};
      if (e === "tt-wn-tick") res.ticks[t && t.id || ""] = (t && t.v) || "pass";
      else if (!res.notes[t && t.id || ""]) res.notes[t && t.id || ""] = "";
      wnSave(res);
      return true;
    }
    if (e === "tt-wn-copy") {
      var report = wnReportText(); copyText(report); if (B && B.toast) B.toast(T("wnCopied") || "Report copied.", "good"); return true;
    }
    if (e === "tt-wn-save") { wnSave(wnResults()); var o3 = S(); if (o3 && o3.ui) o3.ui.panel = "menu"; return true; }
    if (e === "tt-wn-later") { var rL = wnResults(); rL.dismissed = true; wnSave(rL); var oL = S(); if (oL && oL.ui) oL.ui.panel = "menu"; return true; }
    return false;
  }

  if (root.document) {
    document.addEventListener("change", function (ev) {
      var el = ev.target; if (!el || !el.dataset || !el.dataset.ar) return;
      if (el.dataset.ar === "pack") AState.pack = Number(el.value); else AState[el.dataset.ar] = el.value;
    });
    document.addEventListener("input", function (ev) {
      var el = ev.target; if (el && el.id === "tt-import-box") AState.importCode = el.value;
      if (el && el.dataset && el.dataset.wnNote) {
        if (!ticksOn()) return;
        var r = wnResults(); r.notes = r.notes || {}; r.notes[el.dataset.wnNote] = el.value; wnSave(r);
      }
    });
    function wnLift() {
      var a = document.activeElement, vv = root.visualViewport, panel = document.getElementById("panel");
      if (!a || !a.classList || !a.classList.contains("wn-note")) {
        if (panel) { panel.classList.remove("wn-kb"); panel.style.removeProperty("--wn-kb"); }
        return;
      }
      if (panel && vv) {
        var covered = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
        panel.classList.add("wn-kb");
        panel.style.setProperty("--wn-kb", covered + 16 + "px");
      }
      setTimeout(function () {
        try { a.scrollIntoView({ block: "center", inline: "nearest" }); } catch (e) { a.scrollIntoView(); }
        if (vv) {
          var r = a.getBoundingClientRect(), bottom = (vv.offsetTop || 0) + vv.height - 12;
          var rootEl = a.closest("#panel") || a.closest("[data-ab-scroll-root]");
          if (rootEl && r.bottom > bottom) rootEl.scrollTop += (r.bottom - bottom);
        }
      }, 60);
    }
    document.addEventListener("focusin", function (ev) { if (ev.target && ev.target.classList && ev.target.classList.contains("wn-note")) wnLift(); });
    document.addEventListener("focusout", function () { setTimeout(wnLift, 0); });
    if (root.visualViewport) {
      root.visualViewport.addEventListener("resize", wnLift);
      root.visualViewport.addEventListener("scroll", wnLift);
    }
    if (!document.getElementById("ab-tk-plus-style")) {
      var st = document.createElement("style"); st.id = "ab-tk-plus-style";
      st.textContent = ".tk-lo{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin:6px 0;padding:6px 0;border-top:1px solid rgba(176,131,80,.25)}" +
        ".tk-lo .btn{min-height:44px;flex:0 0 auto}.tk-lo p{margin:2px 0 0}" +
        ".tv-share{width:100%;min-height:72px;box-sizing:border-box;background:#120e0b;color:#f0e2c4;border:1px solid var(--line-dim,#4a3a28);border-radius:8px;padding:8px;font:12px/1.35 ui-monospace,monospace}" +
        ".wn{display:flex;flex-direction:column;gap:10px;padding-bottom:8px}" +
        ".wn-item{border:1px solid var(--line-dim,#4a3a28);border-radius:10px;padding:8px 10px;background:#1c1612}.wn-item p{margin:0 0 6px}" +
        ".wn-tick .btn{min-height:44px;flex:1 1 80px}" +
        ".wn-note{display:block;width:100%;box-sizing:border-box;min-height:72px;margin-top:8px;padding:8px;border:1px solid var(--line-dim,#4a3a28);border-radius:8px;background:#120e0b;color:#f0e2c4;font:13px/1.35 system-ui,sans-serif}" +
        ".wn-look{display:flex;flex-direction:column;gap:8px;margin:0 0 6px;padding:8px 10px;border:1px solid #8d6840;border-radius:10px;background:#241910}" +
        ".wn-look-title{margin:0 0 2px;font:700 14px/1.2 system-ui,sans-serif;color:#f0c090}" +
        ".wn-look-item{padding:6px 0;border-top:1px solid #4a3a28}.wn-look-item:first-of-type{border-top:0;padding-top:0}" +
        ".wn-look-what{margin:0 0 2px;font:700 13px/1.3 system-ui,sans-serif;color:#f0e2c4}" +
        ".wn-look-where,.wn-look-feel{margin:0;font:12px/1.35 system-ui,sans-serif;color:#c4b8a4}" +
        ".wn-look-lab{color:#f0c090;font-weight:700}" +
        ".wn-changes-title{margin:8px 0 4px;font:700 13px/1.2 system-ui,sans-serif;color:#c4b8a4}" +
        "#panel.wn-kb .wn{padding-bottom:max(96px, var(--wn-kb, 0px))}" +
        "#ab-arena-hud:not(.ab-test-tray){position:fixed;top:max(8px,env(safe-area-inset-top,0px),var(--safe-t,0px));left:50%;transform:translateX(-50%);right:auto;bottom:auto;z-index:" + ((hudCfg().z) || 120) + ";" +
        "display:flex;flex-direction:column;gap:4px;width:max-content;max-width:min(" + ((hudCfg().maxWidth) || 300) + "px,calc(100vw - 24px - max(" + ((hudCfg().islandClear) || 59) + "px, env(safe-area-inset-left,0px)) - max(" + ((hudCfg().islandClear) || 59) + "px, env(safe-area-inset-right,0px))));" +
        "max-height:calc(100dvh - " + ((hudCfg().skillClear) || 120) + "px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px));overflow:auto;overscroll-behavior:contain;" +
        "padding:6px 8px;background:rgba(18,13,10,.82);border:1px solid #8d6840;border-radius:10px;" +
        "box-shadow:0 2px 10px rgba(0,0,0,.45);pointer-events:auto;touch-action:manipulation;-webkit-user-select:none}" +
        "#ab-arena-hud.hidden,#ab-arena-hud:not(.ab-test-tray).hidden{display:none}" +
        "#ab-arena-hud .ah-chip{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:center}" +
        "#ab-arena-hud .ah-chip-btn{font-weight:700}" +
        "#ab-arena-hud .ah-head{display:flex;align-items:center;justify-content:space-between;gap:8px}" +
        "#ab-arena-hud .ah-x{flex:0 0 44px;min-width:44px;padding:0;font-size:20px;line-height:1}" +
        "#ab-arena-hud .ah-body{display:flex;flex-direction:column;gap:4px}" +
        "#ab-arena-hud .ah-tier{font-size:12px;color:#f0c090;font-weight:700;letter-spacing:.02em}" +
        "#ab-arena-hud .ah-lab{font-size:11px;color:#c4b8a4;margin-right:2px}" +
        "#ab-arena-hud .ah-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}" +
        "#ab-arena-hud .btn,#ab-arena-hud .tt-in{min-height:" + ((hudCfg().btnMin) || 44) + "px}" +
        "#ab-arena-hud .tt-in{flex:1 1 90px;max-width:160px}" +
        "#ab-arena-hud .ah-tier-sel{flex:0 1 90px;max-width:110px}" +
        "#ab-arena-hud .ah-kill{flex:1 1 88px;font-weight:700}" +
        "#ab-arena-hud .ah-clear{display:flex;flex-wrap:wrap;gap:6px;align-items:stretch}" +
        "#ab-arena-hud .ah-clear .btn{flex:1 1 120px;font-weight:700}" +
        "body.left-hand #ab-arena-hud:not(.ab-test-tray){left:50%;right:auto;transform:translateX(-50%)}" +
        "@supports (padding:max(0px)){.wn{padding-top:max(0px,env(safe-area-inset-top))}}";
      document.head.appendChild(st);
    }
  }

  var prevTools = TK.toolsHtml, prevAct = TK.act, prevMenu = TK.menuButtons;
  TK.toolsHtml = function () { return (prevTools ? prevTools() : "") + extraHtml(); };
  TK.act = function (e, t) { if (actEx(e, t)) return true; return prevAct ? prevAct(e, t) : false; };
  TK.menuButtons = function () {
    var s = prevMenu ? prevMenu() : "";
    return s;
  };
  TK.vendorHtml = TK.vendorHtml;
  TK.whatsnewHtml = wnHtml; TK.wnReportText = wnReportText; TK.wnTicksOn = ticksOn;
  TK.stampArena = stampArena;
  TK.paintArenaBody = paintArenaBody;
  TK.setHudOpen = setHudOpen;
  TK.hudOpen = hudOpen;
  TK.inGrounds = inGrounds;

  TK.playerInArena = playerInArena;
  TK.killAll = killAll;
  TK.clearGround = clearGround;
  TK.clearMobs = clearMobs;
  TK.spawnScale = spawnScale;
  TK.currentTier = currentTier;
  TK.snapshotText = snapshotText;
  TK.god = function (v) { if (v != null) god = !!v; return god; };
  TK.instant = function (v) { if (v != null) instant = !!v; return instant; };
  TK.maybeWhatsNew = maybeWhatsNew;
  TK.wnResults = wnResults;
  TK.encodeSave = encodeSave;
  TK.decodeSave = decodeSave;
  TK.applyPlayer = applyPlayer;

  function loop() {
    try { tickToggles(); } catch (e) {}   /* v91y TTPC-195: no automatic What's new popup */
    if (root.requestAnimationFrame) requestAnimationFrame(loop);
    else setTimeout(loop, 200);
  }
  if (root.requestAnimationFrame) requestAnimationFrame(loop);
  else setTimeout(loop, 200);
})(self);

/* v91d rollctl (Scott t1557u): testKit-only unique roll editor + "Buy max rolls".
   Works on a unique the hero owns (bag, equipped, stash, cube, shared) and on Test Vendor stock (the preview before buying).
   Edits item.uniqueRoll, the same field the drop roller (js/ab-uroll.js ABURoll.roll) and the Forge reroll (js/ab-forge.js reroll)
   write, then re-derives item.fixedMods with ABCraft.scaleUnique, so the card, the grey (min-max) range and the sheet agree.
   Every value is clamped to the unique def's ranges for that line. */
(function (root) {
  "use strict";
  var TK = root.ABTestKit, B = root.ABSTG_BRIDGE;
  if (!TK) return;
  var R = { uid: null, where: null, top: 0, open: false };

  function D() { return root.ASHBOUND_DATA || {}; }
  function on() { return !!(TK.on && TK.on()); }
  function P() { return D().testkitPresets || {}; }
  function T(k, bag) {
    var s = ((P().rollCtl || {}).text || {})[k];
    if (s == null) s = k;
    return String(s).replace(/\{(\w+)\}/g, function (_, n) { return bag && bag[n] != null ? bag[n] : ""; });
  }
  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function S() { return B && B.o; }
  function player() { var o = S(); return o && o.player; }
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

  function defOf(it) { return root.ABURoll && ABURoll.defOf ? ABURoll.defOf(it) : null; }
  function isUniqueItem(it) { return !!(it && it.uniqueId && (it.rarity === "unique" || it.unique)); }
  function rangeKeys(it) {
    var d = defOf(it), out = [];
    if (!d || !d.ranges) return out;
    for (var k in d.ranges) if (Array.isArray(d.ranges[k])) out.push(k);
    return out;
  }
  function hasRolls(it) { return isUniqueItem(it) && rangeKeys(it).length > 0; }
  function isPair(r) { return Array.isArray(r) && Array.isArray(r[0]); }

  /* current stored roll of a line (old copies without uniqueRoll show def.mods, as the card does) */
  function curOf(it, key) {
    var d = defOf(it);
    if (it.uniqueRoll && Object.prototype.hasOwnProperty.call(it.uniqueRoll, key) && it.uniqueRoll[key] != null) return it.uniqueRoll[key];
    return d && d.mods ? d.mods[key] : null;
  }
  function ensureRoll(it) {
    var d = defOf(it);
    if (!it.uniqueRoll) {
      it.uniqueRoll = {};
      rangeKeys(it).forEach(function (k) { if (d.mods && d.mods[k] != null) it.uniqueRoll[k] = clone(d.mods[k]); });
    }
    return it.uniqueRoll;
  }
  function clampNum(v, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) v = lo;
    if (Math.floor(lo) === lo && Math.floor(hi) === hi) v = Math.round(v);
    else v = Math.round(v * 10) / 10;
    return Math.max(lo, Math.min(hi, v));
  }
  /* clamp any value into the def range of that line */
  function clampToRange(r, v) {
    if (isPair(r)) {
      var a = Array.isArray(v) ? v[0] : r[0][0], b = Array.isArray(v) ? v[1] : r[1][1];
      a = clampNum(a, r[0][0], r[0][1]); b = clampNum(b, r[1][0], r[1][1]);
      if (a > b) { var t = a; a = b; b = t; }
      return [a, b];
    }
    return clampNum(Array.isArray(v) ? v[0] : v, r[0], r[1]);
  }
  function edgeOf(r, edge) {
    if (isPair(r)) return edge === "min" ? [r[0][0], r[1][0]] : [r[0][1], r[1][1]];
    return edge === "min" ? r[0] : r[1];
  }
  function rerollOf(it, key) {
    var d = defOf(it), o = {};
    o[key] = d.ranges[key];
    var one = root.ABURoll && ABURoll.roll ? ABURoll.roll({ ranges: o }) : null; /* the game's own roll code */
    return one ? one[key] : null;
  }
  function applyDerived(it) {
    if (root.ABCraft && ABCraft.scaleUnique) { try { ABCraft.scaleUnique(it, player()); } catch (e) {} }
  }
  function afterChange(it, where) {
    applyDerived(it);
    var A = root.ASHBOUND;
    if (A && A.recalc) A.recalc(); else if (B && B.refresh) B.refresh();
    if (where !== "testvendor" && A && A.save) { try { A.save(); } catch (e) {} }
    paint();
  }
  /* mode: "min" | "max" | "reroll" */
  function setLine(it, key, mode) {
    if (!on() || !hasRolls(it)) return false;
    var d = defOf(it), r = d.ranges[key];
    if (!Array.isArray(r)) return false;
    var ur = ensureRoll(it), v;
    if (mode === "reroll") v = rerollOf(it, key);
    else v = edgeOf(r, mode === "min" ? "min" : "max");
    if (v == null) return false;
    ur[key] = clampToRange(r, v);
    return true;
  }
  function setAll(it, mode) {
    if (!on() || !hasRolls(it)) return false;
    rangeKeys(it).forEach(function (k) { setLine(it, k, mode); });
    applyDerived(it);
    return true;
  }

  /* ---- which item ---- */
  function findItem(uid) {
    if (!uid) return null;
    var pv = TK.previewItem ? TK.previewItem() : null;
    if (pv && pv.uid === uid) return { item: pv, where: "testvendor" };
    var A = root.ASHBOUND;
    if (A && A.findItem) { var f = A.findItem(uid); if (f && f.item) return f; }
    return null;
  }
  function target() { return R.uid ? findItem(R.uid) : null; }

  /* ---- labels ---- */
  function lineText(key, v) {
    var o = {}; o[key] = v;
    try { if (root.abModLines) { var l = root.abModLines(o); if (l && l.length) return l.join(", "); } } catch (e) {}
    return key + " " + (Array.isArray(v) ? v.join("\u2013") : v);
  }
  function fmtV(v) { return Array.isArray(v) ? v.map(fmtV).join("\u2013") : String(Math.round(v * 10) / 10); }
  function rangeText(it, key, r) {
    var sc = function (x) { return root.ABURoll && ABURoll.scaled ? ABURoll.scaled(it, x, key) : x; };
    if (isPair(r)) return fmtV(sc(r[0][0])) + "\u2013" + fmtV(sc(r[0][1])) + " to " + fmtV(sc(r[1][0])) + "\u2013" + fmtV(sc(r[1][1]));
    return fmtV(sc(r[0])) + "\u2013" + fmtV(sc(r[1]));
  }
  function shownCur(it, key) {
    var v = curOf(it, key);
    if (v == null) return "";
    return root.ABURoll && ABURoll.scaled ? ABURoll.scaled(it, v, key) : v;
  }

  /* ---- overlay ---- */
  function host() {
    var el = document.getElementById("ab-rollctl");
    if (!el) {
      el = document.createElement("div");
      el.id = "ab-rollctl";
      el.className = "rc hidden";
      el.setAttribute("role", "dialog");
      document.body.appendChild(el);
    }
    return el;
  }
  function bodyHtml(f) {
    var it = f.item, d = defOf(it), h = [];
    rangeKeys(it).forEach(function (k) {
      var r = d.ranges[k], cur = shownCur(it, k);
      var lf = it.lineFloor && it.lineFloor[k] > 1;
      h.push('<div class="rc-line" data-rc-line="' + esc(k) + '">');
      h.push('<div class="rc-txt"><div class="rc-cur" data-rc-cur="' + esc(k) + '">' + esc(lineText(k, cur)) + '</div>' +
        '<div class="rc-range small muted">' + esc(T("range")) + " " + esc(rangeText(it, k, r)) + (lf ? " \u00b7 " + esc(T("lifted")) : "") + "</div></div>");
      h.push('<div class="rc-btns">' +
        '<button type="button" class="btn slim" data-rc="min" data-key="' + esc(k) + '">' + esc(T("min")) + "</button>" +
        '<button type="button" class="btn slim" data-rc="max" data-key="' + esc(k) + '">' + esc(T("max")) + "</button>" +
        '<button type="button" class="btn slim" data-rc="reroll" data-key="' + esc(k) + '">' + esc(T("reroll")) + "</button></div>");
      h.push("</div>");
    });
    return h.join("");
  }
  function paint() {
    if (!root.document) return;
    var el = host();
    if (!R.open || !on()) { el.classList.add("hidden"); el.innerHTML = ""; return; }
    var f = target();
    if (!f || !hasRolls(f.item)) { close(); return; }
    var body = el.querySelector(".rc-body"), keep = body ? body.scrollTop : R.top;
    el.classList.remove("hidden");
    el.innerHTML = '<div class="rc-card">' +
      '<div class="rc-head"><strong>' + esc(T("title")) + " \u00b7 " + esc(f.item.name || "") + '</strong>' +
      '<span class="small muted">' + esc(T("ilvl", { ilvl: f.item.ilvl || 1 })) + (f.where === "testvendor" ? " \u00b7 " + esc(T("vendorStock")) : "") + "</span>" +
      '<button type="button" class="btn icon-x rc-x" data-rc="close" aria-label="' + esc(T("close")) + '">\u00d7</button></div>' +
      '<div class="rc-body" data-ab-scroll-root="rollctl">' + bodyHtml(f) + "</div>" +
      '<div class="rc-foot"><button type="button" class="btn" data-rc="all-min">' + esc(T("allMin")) + "</button>" +
      '<button type="button" class="btn" data-rc="all-reroll">' + esc(T("allReroll")) + "</button>" +
      '<button type="button" class="btn primary" data-rc="all-max">' + esc(T("allMax")) + "</button></div></div>";
    var nb = el.querySelector(".rc-body");
    if (nb && keep) nb.scrollTop = keep;
    R.top = keep || 0;
  }
  function openFor(uid) {
    var f = findItem(uid);
    if (!on() || !f || !hasRolls(f.item)) return false;
    if (R.uid !== uid) R.top = 0;
    R.uid = uid; R.where = f.where; R.open = true;
    css();
    paint();
    return true;
  }
  function close() {
    R.open = false;
    var el = document.getElementById("ab-rollctl");
    if (el) { el.classList.add("hidden"); el.innerHTML = ""; }
  }

  function onTap(ev) {
    var b = ev.target && ev.target.closest && ev.target.closest("#ab-rollctl [data-rc]");
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    if (ev.type === "pointerup") R.swallow = Date.now() + 700;
    else if (R.swallow && Date.now() < R.swallow) return;
    var a = b.getAttribute("data-rc"), key = b.getAttribute("data-key");
    if (a === "close") { close(); return; }
    var f = target();
    if (!f) { close(); return; }
    var body = document.querySelector("#ab-rollctl .rc-body");
    if (body) R.top = body.scrollTop;
    if (a === "min" || a === "max" || a === "reroll") setLine(f.item, key, a);
    else if (a === "all-min") setAll(f.item, "min");
    else if (a === "all-max") setAll(f.item, "max");
    else if (a === "all-reroll") setAll(f.item, "reroll");
    else return;
    afterChange(f.item, f.where);
  }
  if (root.document) {
    document.addEventListener("pointerup", onTap, true);
    document.addEventListener("click", onTap, true);
    document.addEventListener("scroll", function (ev) {
      if (ev.target && ev.target.classList && ev.target.classList.contains("rc-body")) R.top = ev.target.scrollTop;
    }, true);
  }

  /* item-card action: wrap ABCraft.itemActions (the hook the item card already calls) */
  function cardBtn(item, where) {
    if (!on() || !hasRolls(item)) return "";
    var ok = ["inventory", "equip", "stash", "shared", "cube", "testvendor"].indexOf(where) >= 0;
    if (!ok) return "";
    return '<button type="button" class="btn slim" data-card-primary="1" data-act="tt-roll-open" data-uid="' + esc(item.uid) + '">' + esc(T("cardButton")) + "</button>";
  }
  function hookCard() {
    var C = root.ABCraft;
    if (!C || C._rollCtlHook) return;
    var prev = C.itemActions;
    C.itemActions = function (item, where, state) {
      var r = prev ? prev.call(C, item, where, state) : null;
      r = r || { pin: "", extra: "" };
      var b = cardBtn(item, where);
      /* pin = the card's bottom action row, always visible on a 390px-tall screen (extra goes to the scroll body / side strip,
         where the compare card can cover it) */
      if (b) r.pin = (r.pin || "") + b;
      return r;
    };
    C._rollCtlHook = true;
  }
  hookCard();

  var prevAct = TK.act;
  TK.act = function (e, t) {
    if (e === "tt-roll-open") {
      if (!on()) return true;
      var o = S(), uid = (t && t.uid) || (o && o.ui && o.ui.selected && o.ui.selected.uid);
      openFor(uid);
      return true;
    }
    return prevAct ? prevAct(e, t) : false;
  };

  function css() {
    if (document.getElementById("ab-rollctl-style")) return;
    var s = document.createElement("style"); s.id = "ab-rollctl-style";
    s.textContent = "#ab-rollctl{position:fixed;inset:0;z-index:120;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);padding:max(6px,env(safe-area-inset-top)) max(6px,env(safe-area-inset-right)) max(6px,env(safe-area-inset-bottom)) max(6px,env(safe-area-inset-left))}" +
      "#ab-rollctl.hidden{display:none}" +
      "#ab-rollctl .rc-card{display:flex;flex-direction:column;width:min(640px,100%);max-height:100%;background:#17110d;color:#f0e2c4;border:1px solid #6a5236;border-radius:10px;box-shadow:0 6px 30px rgba(0,0,0,.6);overflow:hidden}" +
      "#ab-rollctl .rc-head{display:flex;align-items:center;gap:10px;padding:6px 8px 6px 12px;border-bottom:1px solid #3a2c1e}" +
      "#ab-rollctl .rc-head strong{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      "#ab-rollctl .rc-x{flex:0 0 auto;min-width:44px;min-height:44px}" +
      "#ab-rollctl .rc-body{flex:1 1 auto;overflow:auto;-webkit-overflow-scrolling:touch;padding:6px 10px}" +
      "#ab-rollctl .rc-line{display:flex;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid #2a2018}" +
      "#ab-rollctl .rc-txt{flex:1 1 auto;min-width:0}" +
      "#ab-rollctl .rc-cur{font-size:14px}#ab-rollctl .rc-range{font-size:12px}" +
      "#ab-rollctl .rc-btns{display:flex;gap:6px;flex:0 0 auto}" +
      "#ab-rollctl .rc-btns .btn,#ab-rollctl .rc-foot .btn{min-height:44px;min-width:64px}" +
      "#ab-rollctl .rc-foot{display:flex;gap:8px;justify-content:flex-end;padding:6px 10px;border-top:1px solid #3a2c1e}";
    document.head.appendChild(s);
  }

  root.ABRollCtl = { on: on, open: openFor, close: close, hasRolls: hasRolls, setLine: setLine, setAll: setAll, rangeKeys: rangeKeys, state: R, curOf: curOf };
  TK.rollCtl = root.ABRollCtl;
})(self);

/* TTPC-306 N-TestToolsFinishAllSideQuests (Scott Dec 23, t2188u): Menu > TEST tools gets a "Finish all side quests" button.
   Staging + testKit only (this file loads only then). Completes and turns in every side quest of the current difficulty through
   ABCampaign.finishAllSides (same pay() path as a real turn-in). Clicking again grants nothing. */
(function (root) {
  "use strict";
  var TK = root.ABTestKit, B = root.ABSTG_BRIDGE;
  if (!TK || !B) return;
  var ACT = "tt-finish-sides";
  function on() { return !!(TK.on && TK.on()); }
  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function sideCounts() {
    var o = B.o, p = o && o.player, qs = (root.ABCampaign && ABCampaign.quests) ? ABCampaign.quests() : [];
    var sides = (p && p.progress && p.progress.sides) || {}, done = 0;
    qs.forEach(function (q) { var st = sides[q.id]; if (st && (st.paid || (st.step | 0) >= 2)) done += 1; });
    return { done: done, total: qs.length };
  }

  function cardHtml() {
    if (!on() || !B.o || !B.o.player) return "";
    var c = sideCounts();
    return '<section class="tt-card" data-tt-sides="1"><h3>Side quests</h3>' +
      '<button type="button" class="btn primary" data-act="' + ACT + '">Finish all side quests</button>' +
      '<p class="small muted">Turns in every side quest on this difficulty and grants its rewards once (' + c.done + '/' + c.total + ' done). Clicking again adds nothing.</p></section>';
  }

  /* same gem tier pick the NPC turn-in uses (index.html abPickGem) */
  function pickGem(r, ml) {
    var gems = B.gems || [], lv = Math.max(1, ml || 1);
    var pool = gems.filter(function (g) { return lv >= (g.dropMinMlvl || 1) && lv <= (g.dropMaxMlvl || 999); });
    if (!pool.length) pool = gems.filter(function (g) { return (g.tier || 1) === 1; });
    if (!pool.length) pool = gems;
    var tiers = [];
    pool.forEach(function (g) { if (tiers.indexOf(g.tier || 1) < 0) tiers.push(g.tier || 1); });
    tiers.sort(function (a, b) { return a - b; });
    var u = r(), pt = tiers[0], v = u;
    if (tiers.length > 1) {
      var hi = tiers[tiers.length - 1], lo = tiers[0], hw = hi === 4 ? (lv >= 50 ? 0.6 : 0.45) : 0.65;
      if (u < hw) { pt = hi; v = u / hw; } else { pt = lo; v = (u - hw) / (1 - hw); }
    }
    var sub = pool.filter(function (g) { return (g.tier || 1) === pt; }), arr = sub.length ? sub : pool;
    return arr[Math.min(arr.length - 1, Math.floor(v * arr.length))];
  }
  /* pack first, then stash tabs (never lost, never dropped under the TEST tools panel), same as the other TEST tools spawns */
  function putReward(inv, item) {
    if (B.q(inv, item)) return true;
    var p = B.o.player, L = root.ABLeData, tabs = (L && L.ensureTabs && L.tabs) ? (L.tabs(p) || []) : (p.stash ? [p.stash] : []);
    for (var i = 0; i < tabs.length; i++) if (tabs[i] && B.q(tabs[i], item)) return true;
    return false;
  }
  function addXp(state, xp) {
    var a = state.player;
    if (!xp || !a || !root.ABProgress || !ABProgress.gainXp) return;
    if (ABProgress.ensure) ABProgress.ensure(a);
    var r = ABProgress.gainXp(a, xp);
    if (!r || !(r.leveled || r.paragoned)) return;
    var s = B.Re ? B.Re(a) : null;
    if (s) { state.sheet = s; if (r.leveled) { a.hp = s.life; a.mana = s.mana; } }
  }

  function finishAll() {
    var o = B.o;
    if (!on() || !o || !o.player || !root.ABCampaign || !ABCampaign.finishAllSides) return;
    var res = ABCampaign.finishAllSides(o, {
      makeUnique: function (id) { var d = B.Lt(id); return root.ABForge && ABForge.uniqueDrop ? ABForge.uniqueDrop(d) : d; },
      rollGear: B.le, makeRune: B.Oe, runes: B.runes, pickGem: pickGem, makeGem: B.Tt,
      putInv: putReward, addXp: addXp, recalc: B.se
    });
    var msg = res.finished
      ? "Finished " + res.finished + " side quest" + (res.finished === 1 ? "" : "s") + (res.already ? " (" + res.already + " already done)" : "") + ". Rewards granted."
      : "All " + res.total + " side quests are already finished. Nothing added.";
    if (B.toast) B.toast(msg, "good");
    root.ABSTG_LAST_SIDES = res;
  }

  var prevTools = TK.toolsHtml, prevAct = TK.act;
  TK.toolsHtml = function () { return cardHtml() + (prevTools ? prevTools() : ""); };
  TK.act = function (e, t) {
    if (e === ACT) { finishAll(); return true; }
    return prevAct ? prevAct(e, t) : false;
  };
  TK.finishAllSides = finishAll;
  /* r457: advance or finish one side quest by killing only the enemies that count for it. */
  TK.killSideQuest = function (id, count) {
    var A = root.ASHBOUND, o = A ? A.state : null;
    if (!on() || !o || !o.player || !o.world || !root.ABCampaign) return 0;
    var q = ABCampaign.quests().find(function (x) { return x.id === id; });
    var st = q && o.player.progress.sides && o.player.progress.sides[id];
    if (!q || !st || st.step !== 1 || o.world.id !== q.zone) return 0;
    var limit = count == null ? Infinity : count, n = 0;
    var list = (o.world.monsters || []).slice();
    if (q.kind === "named") list.sort(function (a, b) { return (b && b.name === q.targetName ? 1 : 0) - (a && a.name === q.targetName ? 1 : 0); });
    for (var i = 0; i < list.length && n < limit && st.kills < (q.need || 1); i++) {
      var m = list[i];
      if (!m || m.dead || m.friendly || m.summoner || !m.xp || m.dummy) continue;
      if (q.kind === "named" && m.name !== q.targetName && m.packId !== "named") continue;
      A.dealDamage(o, m, { phys: 1e12, kind: "spell", source: "player", canMiss: false, canCrit: false, canLeech: false });
      n++;
    }
    return n;
  };
  TK.killSideBoss = function () {
    var A = root.ASHBOUND, o = A ? A.state : null;
    if (!on() || !o || !o.world) return;
    (o.world.monsters || []).slice().forEach(function (m) {
      if (m && m.boss && !m.dead) A.dealDamage(o, m, { phys: 1e12, kind: "spell", source: "player", canMiss: false });
    });
  };

})(self);
