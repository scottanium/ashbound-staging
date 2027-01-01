/* v87 affix pool expansion (js/ab-affixes.js). Data: data/items.json affixPools, prefixes, suffixes.
   Step A: Life per Kill / Mana per Kill (sheet.lifeOnKill / manaOnKill) heal the hero when a monster dies.
   Step B: the affix picker every roll path uses (index.html Rt, ABPower.addAffixes, ABLootPick set affixes):
     1) pick a GROUP, weighted by affixPools.lean (weapons lean offense, armor defense, jewelry utility; groupCat says which
        group is which; per-slot rows in lean.bySlot win), times an optional per-affix weight;
     2) pick a tier row inside that group, each higher-level row tierBias x likelier than the one below.
   sideRoom: prefix/suffix split, at most ceil(total x split.maxShare) of either side on one item.
   Step D: +skill lines name the class and tree (affixPools.skillLine formats) and are green when the skill's tree is one of the
   hero's trees (borrowed book trees count) or the skill's class is the hero's class, red when not (colors in data). */
(function (root) {
  function D() { return root.ASHBOUND_DATA || {}; }
  function P() { return D().affixPools || {}; }
  function onKilled(p) {
    var e = p && p.state, t = p && p.target; if (!e || !t || !e.player || !e.sheet) return;
    var pl = e.player, sh = e.sheet; if (!(pl.hp > 0)) return;
    if (!e.world || (e.world.monsters || []).indexOf(t) < 0) return; /* monsters only: not friends, summons or the hero */
    var lk = sh.lifeOnKill || 0, mk = sh.manaOnKill || 0;
    if (lk > 0) { if (root.ABSustain && ABSustain.applyLife) ABSustain.applyLife(e, lk, { kind: "kill", target: t }); else pl.hp = Math.min(sh.life, pl.hp + lk * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)); }
    if (mk > 0) pl.mana = Math.min(sh.mana, (pl.mana || 0) + (root.ABGen && ABGen.give ? ABGen.give(e, mk, "kill") : mk));
  }
  function slotClass(it) { var c = P().slotClass || {}; return c[it && it.slot] || c[it && it.kind] || "armor"; }
  function weightOf(d, it) {
    var cat = (P().groupCat || {})[d.group] || "utility", L = P().lean || {}, by = L.bySlot || {};
    var row = by[it && it.kind] || by[it && it.slot] || L[slotClass(it)] || {}, w = row[cat];
    /* r385: kindWeights lowers one affix on one gear kind (cast speed and Energy on shields), for drops and Forge alike. */
    var kw = d.kindWeights && it ? (d.kindWeights[it.kind] != null ? d.kindWeights[it.kind] : d.kindWeights[it.slot]) : null;
    return (w == null ? 1 : +w) * (d.weight == null ? 1 : +d.weight) * (kw == null ? 1 : +kw) * (dropPick ? dropLean(d) : 1);
  }
  /* drop variant of pick: same weighted pick, times the hero class's affix-group lean */
  function pickDrop(list, it, rng) { dropPick = true; try { return pick(list, it, rng); } finally { dropPick = false; } }
  /* r458: new rolls on poison-themed uniques and sets skip stats that do nothing for poison.
     Existing additional affixes on saved items are left as the player has them. */
  var POISON_ITEMS = {"briar_tooth":1,"sallow_crown":1,"orchard_knife":1,"row_walkers":1,"needle_wrap":1,"slagheart_torc":1,"orchard_crown":1,"marsh_thorn":1,"dusk_knife":1,"rowmother":1,"gallbriar_dirk":1,"ashen_gallbriar_dirk":1,"briarhook_board":1,"ashen_briarhook_board":1,"thornroot_torc":1,"ashen_thornroot_torc":1,"distillers_patchcoat":1,"steeping_bile_bandolier":1,"healing_still_lid":1,"ashen_briar_tooth":1,"ashen_sallow_crown":1,"ashen_orchard_knife":1,"ashen_row_walkers":1,"ashen_needle_wrap":1,"ashen_slagheart_torc":1,"ashen_mirecoil_signet":1,"ashen_blightbloom_band":1,"ashen_blightcarapace":1,"ashen_briarstep_greaves":1,"ashen_venomthorn_pendant":1,"briar_hood":1,"briar_wrap":1,"briar_fang":1,"briar_band":1,"briar_gloves":1,"briar_boots":1,"briar_belt":1};
  var POISON_DEAD = /^(critChance|critDamage|enhancedDamage|physicalDamagePercent|physDamagePercent|weaponDamagePercent|meleeDamagePercent|rangedDamagePercent|attackRating)$/;
  function poisonDeadAffix(d, it) {
    if (!d.mods || (!it.uniqueId && !it.setItemId && !it.setId)) return false;
    var hit = false;
    for (var k in d.mods) if (POISON_DEAD.test(k)) { hit = true; break; }
    if (!hit) return false;
    if (POISON_ITEMS[it.uniqueId || it.setItemId] || (!it.uniqueId && it.setId === "briar_three")) return true;
    var th = root.ABForge && ABForge.itemSwapTheme && ABForge.itemSwapTheme(it);
    return !!(th && th.theme === "poison");
  }
  /* v94a: may this affix row roll on this item? slot/kind match, not retired (flat +Focus), and not excluded
     for this item kind (physical-attack lines on Wands, Staves, Foci). Every roll path calls this. */
  function allowed(d, it) {
    if (!d || !it) return false;
    if (poisonDeadAffix(d, it)) return false;
    var R = P().rules || {};
    if (R.enabled !== false && d.retired) return false;
    if (d.mods && d.mods.skills && root.ABTree && ABTree.itemModsEligible && !ABTree.itemModsEligible(it, d.mods)) return false; /* r395 */

    if (!(d.slots && (d.slots.indexOf(it.slot) >= 0 || d.slots.indexOf(it.kind) >= 0))) return false;
    var ex = R.enabled !== false && d.excludeKinds;
    if (ex && ex.length && (ex.indexOf(it.kind) >= 0 || ex.indexOf(it.slot) >= 0)) return false;
    return true;
  }
  /* v94a gentle class lean on DROPS only (data/lootpick.json classLean). Forge crafts pass no drop flag and are not leaned. */
  function dropLean(d) {
    var c = (D().lootPick || {}).classLean; if (!c || c.enabled === false) return 1;
    /* v94a TTPC-251: same campaign boost / Rift free-farm as the gear-kind lean (js/ab-lootpick.js leanStrength). */
    var s = 1;
    if (root.ABLootPick && ABLootPick.leanStrength) s = ABLootPick.leanStrength();
    else { var w0 = root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.world; if (w0 && (w0.kind === "rift" || w0.id === "rift" || w0.riftRun)) s = c.riftStrength != null ? +c.riftStrength : 1; else s = c.campaignStrength != null ? +c.campaignStrength : 1; }
    if (!(s > 0)) return 1;
    var p = hero(), row = p && c.byClass && c.byClass[p.classId]; var g = row && row.affixGroups;
    var w = g ? g[d.group] : null; if (w == null) return 1; w = +w;
    return w >= 1 ? 1 + (w - 1) * s : Math.max(0.25, 1 - (1 - w) * s); /* off-class leans shrink but never below 0.25, so off-class finds keep dropping */
  }
  var dropPick = false;
  function pickW(arr, ws, rng) { var t = 0, i; for (i = 0; i < ws.length; i++) t += ws[i]; if (!(t > 0)) return arr[Math.floor(rng() * arr.length)]; var r = rng() * t; for (i = 0; i < arr.length; i++) { r -= ws[i]; if (r < 0) return arr[i]; } return arr[arr.length - 1]; }
  /* list: affix defs already legal for the item (level, slot, unused group). Returns one def. */
  function pick(list, it, rng) {
    if (!list || !list.length) return null; rng = rng || Math.random;
    if (P().enabled === false) return list[Math.floor(rng() * list.length)];
    var groups = {}, order = [];
    list.forEach(function (d) { var g = d.group || d.id; if (!groups[g]) { groups[g] = []; order.push(g); } groups[g].push(d); });
    var g = pickW(order, order.map(function (k) { return Math.max.apply(null, groups[k].map(function (d) { return weightOf(d, it); })); }), rng);
    var rows = groups[g].slice().sort(function (a, b) { return (a.level || 1) - (b.level || 1); }), bias = P().tierBias == null ? 1.5 : +P().tierBias;
    return pickW(rows, rows.map(function (d, i) { return Math.pow(bias, i); }), rng);
  }
  function sideCap(total) { var sp = P().split || {}, sh = sp.maxShare == null ? 0.5 : +sp.maxShare; return Math.max(1, Math.ceil((total || 1) * sh)); }
  function sideRoom(it, isPre, total) {
    if ((P().split || {}).enabled === false) return true;
    var n = ((it && it.affixes) || []).filter(function (a) { return !!a.prefix === !!isPre; }).length;
    return n < sideCap(total);
  }
  /* ---- +skill lines ---- */
  function SL() { return P().skillLine || {}; }
  function classes() { var c = D().classes; return Array.isArray(c) ? c : (c && c.classes) || []; }
  function className(id) { var c = classes().find(function (x) { return x && x.id === id; }); return (c && c.name) || id || ""; }
  function allTrees() {
    var out = [], by = D().skillTreesByClass || {};
    Object.keys(by).forEach(function (cls) { ((by[cls] && by[cls].trees) || []).forEach(function (t) { out.push({ t: t, cls: cls }); }); });
    return out;
  }
  function treeInfo(id) {
    var hit = allTrees().find(function (x) { return x.t.id === id; });
    if (hit) return { id: id, name: hit.t.name || id, cls: hit.cls };
    var t = root.ABTree && ABTree.treeDef ? ABTree.treeDef(id) : null; if (!t) return null;
    return { id: id, name: t.name || id, cls: t.kitClass || (root.ABTree && ABTree.ownerClass ? ABTree.ownerClass(t) : null) };
  }
  function skillInfo(id) {
    var sk = (D().skills || []).find(function (x) { return x && x.id === id; });
    var hit = allTrees().find(function (x) { return (x.t.nodes || []).concat((function(t){var c=t&&t.classPassive;return c?[{skill:(typeof c==='string'?c:c.skill),classPassive:true}]:[]})(x.t)).some(function (n) { return n.skill === id; }); }); /* v92u */
    var tr = hit ? { id: hit.t.id, name: hit.t.name || hit.t.id, cls: hit.cls } : (sk && sk.branch ? treeInfo(sk.branch) : null);
    return { name: (sk && sk.name) || id, tree: tr };
  }
  function hero() { var A = root.ASHBOUND; return A && A.state && A.state.player; }
  function fitOf(tr, p) {
    p = p || hero(); if (!tr || !p) return null;
    var slots = (p.tree && p.tree.slots) || [];
    return (slots.indexOf(tr.id) >= 0 || (tr.cls && tr.cls === p.classId)) ? "match" : "other";
  }
  function fmt(t, v) { var s = String(t || ""); for (var k in v) s = s.split("{" + k + "}").join(v[k] == null ? "" : v[k]); return s; }
  /* kind "skill" (mods.skills) or "tree" (mods.treeSkills). Returns a String object (so callers can still escape it) with .fit */
  function skillLine(kind, id, n, p) {
    var c = SL(), line, fit = null;
    if (kind === "tree") {
      var tr = treeInfo(id), tn = tr ? tr.name : id;
      line = tr && tr.cls ? fmt(c.tree || "+{n} to {tree} Skills ({cls})", { n: n, tree: tn, cls: className(tr.cls) }) : fmt(c.treeBare || "+{n} to {tree} Skills", { n: n, tree: tn });
      fit = fitOf(tr, p);
    } else {
      var si = skillInfo(id);
      line = si.tree && si.tree.cls ? fmt(c.skill || "+{n} to {skill} ({tree} tree, {cls})", { n: n, skill: si.name, tree: si.tree.name, cls: className(si.tree.cls) }) : fmt(c.skillBare || "+{n} to {skill}", { n: n, skill: si.name });
      fit = fitOf(si.tree, p);
    }
    var hp = p || hero();
    if (kind === "skill" && hp && root.ABTree && ABTree.gearNote) { var note = ABTree.gearNote(hp, id); if (note) line += " " + note; }
    var o = new String(line); if (fit && c.enabled !== false) o.fit = fit; return o;
  }
  var cssDone = false;
  function css() {
    if (cssDone || !root.document || !root.document.head) return; cssDone = true;
    var c = SL(), col = c.colors || {}, st = root.document.createElement("style"); st.id = "ab-affixes-style";
    st.textContent = ".affix.skill-match,.detail .affix.skill-match,html .detail .detail-scroll .affix.skill-match{color:" + (col.match || "#6fdc7a") + " !important}" +
      ".affix.skill-other,.detail .affix.skill-other,html .detail .detail-scroll .affix.skill-other{color:" + (col.other || "#ff6a5a") + " !important}";
    root.document.head.appendChild(st);
  }
  var bound = false;
  function init() { css(); if (!bound && root.ABBus) { bound = true; ABBus.on("combat:killed", onKilled); } }
  if (root.document) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init(); }
  
  /* ---- v94a TTPC-72: generic data-driven Echo (allowDupes) & Heavy (doubleSlot) affix rules ----
     Reusable by named uniques AND future procedural / crafted one-of-a-kind uniques with zero ID special-casing. */
  function affixSlotsUsed(it) {
    var list = (it && Array.isArray(it.affixes)) ? it.affixes : [], n = 0;
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (!a) continue;
      n += (a.slotCost > 0 ? a.slotCost : (a.doubleSlot ? 2 : 1));
    }
    return n;
  }
  function normDupeRule(r) {
    if (!r) return null;
    if (r === true) return { enabled: true, bonusCount: 3, dupeWeight: 3.5, dupePool: null, maxPerStat: 3, allowFixedOverlap: true };
    if (typeof r !== "object" || r.enabled === false) return null;
    return {
      enabled: true,
      bonusCount: r.bonusCount != null ? Math.max(0, r.bonusCount | 0) : 3,
      dupeWeight: r.dupeWeight > 0 ? +r.dupeWeight : 3.5,
      dupePool: Array.isArray(r.dupePool) && r.dupePool.length ? r.dupePool.slice() : null,
      maxPerStat: r.maxPerStat > 0 ? (r.maxPerStat | 0) : 3,
      allowFixedOverlap: r.allowFixedOverlap !== false
    };
  }
  function normDoubleRule(r) {
    if (!r) return null;
    if (r === true) return { enabled: true, slots: 2, stat: null, group: null, rarePool: null, mult: 1.85, rollMin: 0.85, rollMax: 1.0, tag: "2×", extraSlots: 0, mods: null, name: null, prefix: null };
    if (typeof r !== "object" || r.enabled === false) return null;
    return {
      enabled: true,
      slots: r.slots >= 2 ? (r.slots | 0) : 2,
      stat: r.stat || null,
      group: r.group || null,
      rarePool: Array.isArray(r.rarePool) && r.rarePool.length ? r.rarePool.slice() : null,
      mult: r.mult > 1 ? +r.mult : 1.85,
      rollMin: r.rollMin > 0 ? +r.rollMin : 0.85,
      rollMax: r.rollMax > 0 ? +r.rollMax : 1.0,
      tag: r.tag || "2×",
      extraSlots: r.extraSlots > 0 ? (r.extraSlots | 0) : 0,
      mods: r.mods || null,
      name: r.name || null,
      prefix: r.prefix != null ? !!r.prefix : null
    };
  }
  function scaleHeavyMods(mods, mult, roll) {
    if (!mods) return mods;
    var k = (mult || 1) * (roll || 1), o = {};
    for (var q in mods) {
      var v = mods[q];
      if (q === "allSkills") {
        o[q] = typeof v === "number" ? Math.max(2, Math.round(v * (mult || 1))) : v;
      } else if (q === "skills" || q === "treeSkills") {
        if (v && typeof v === "object") {
          var sub = {};
          for (var sid in v) sub[sid] = typeof v[sid] === "number" ? Math.max(1, Math.round(v[sid] * (mult || 1))) : v[sid];
          o[q] = sub;
        } else o[q] = v;
      } else if (Array.isArray(v)) {
        o[q] = v.map(function (x) { return typeof x === "number" ? (Math.round(x) === x ? Math.max(1, Math.round(x * k)) : Math.round(x * k * 10) / 10) : x; });
      } else if (typeof v === "number") {
        o[q] = Math.round(v) === v ? (v === 0 ? 0 : Math.max(1, Math.round(v * k))) : Math.round(v * k * 10) / 10;
      } else o[q] = v;
    }
    return o;
  }
  function modMatchesTargets(d, targets) {
    if (!d || !targets || !targets.length) return false;
    if (targets.indexOf(d.group) >= 0 || targets.indexOf(d.id) >= 0) return true;
    var m = d.mods || {};
    for (var k in m) if (targets.indexOf(k) >= 0) return true;
    return false;
  }
  function legalAffixRows(it) {
    var pre = D().prefixes || [], suf = D().suffixes || [], out = [], ilvl = (it && it.ilvl) || 1;
    for (var i = 0; i < pre.length; i++) {
      var p = pre[i];
      if (p && (p.level || 1) <= ilvl && allowed(p, it)) out.push({ def: p, prefix: true });
    }
    for (var j = 0; j < suf.length; j++) {
      var s = suf[j];
      if (s && (s.level || 1) <= ilvl && allowed(s, it)) out.push({ def: s, prefix: false });
    }
    return out;
  }
  function tierForRow(d) {
    if (!d) return 1;
    if (d.tier) return d.tier;
    return (root.ABLeData && ABLeData.tierForLevel) ? ABLeData.tierForLevel(d.level || 1) : 1;
  }
  function rollDoubleSlotAffix(it, spec, rng) {
    var c = normDoubleRule(spec);
    if (!it || !c) return null;
    rng = rng || Math.random;
    it.affixes = Array.isArray(it.affixes) ? it.affixes : [];
    var lo = Math.min(c.rollMin, c.rollMax), hi = Math.max(c.rollMin, c.rollMax);
    var r = Math.round((lo + (hi - lo) * rng()) * 1000) / 1000;
    if (c.mods) {
      var customRow = {
        id: "heavy_" + (c.stat || c.group || "custom"),
        name: c.name || "Heavy",
        mods: scaleHeavyMods(c.mods, c.mult, r),
        prefix: c.prefix != null ? c.prefix : true,
        level: it.ilvl || 1,
        tier: tierForRow({ level: it.ilvl || 1 }),
        roll: r,
        doubleSlot: true,
        slotCost: c.slots,
        doubleSlotMul: c.mult,
        doubleSlotTag: c.tag,
        group: c.group || c.stat || "heavy"
      };
      if (root.ABTree && ABTree.freshSkillAffix) ABTree.freshSkillAffix(it, customRow, rng);
      it.affixes.push(customRow);
      return customRow;
    }
    var legal = legalAffixRows(it);
    if (!legal.length) return null;
    var targets = [];
    if (c.stat) targets = targets.concat(Array.isArray(c.stat) ? c.stat : [c.stat]);
    if (c.group) targets = targets.concat(Array.isArray(c.group) ? c.group : [c.group]);
    if (c.rarePool) targets = targets.concat(c.rarePool);
    var pool = targets.length ? legal.filter(function (x) { return modMatchesTargets(x.def, targets); }) : legal;
    if (!pool.length) pool = legal;
    /* Group by stat/group and pick the highest-level legal tier inside the chosen group */
    var byGroup = {}, gKeys = [];
    for (var i = 0; i < pool.length; i++) {
      var gk = pool[i].def.group || pool[i].def.id;
      if (!byGroup[gk]) { byGroup[gk] = []; gKeys.push(gk); }
      byGroup[gk].push(pool[i]);
    }
    var chosenGroup = gKeys[Math.floor(rng() * gKeys.length)];
    var rows = byGroup[chosenGroup].slice().sort(function (a, b) { return (b.def.level || 1) - (a.def.level || 1); });
    var picked = rows[0];
    var d = picked.def;
    var row = {
      id: d.id,
      name: d.name,
      mods: scaleHeavyMods(d.mods, c.mult, r),
      prefix: picked.prefix,
      level: d.level || 1,
      tier: tierForRow(d),
      roll: r,
      doubleSlot: true,
      slotCost: c.slots,
      doubleSlotMul: c.mult,
      doubleSlotTag: c.tag,
      group: d.group || d.id
    };
    if (root.ABTree && ABTree.freshSkillAffix) ABTree.freshSkillAffix(it, row, rng);
    it.affixes.push(row);
    it.reqLevel = Math.max(it.reqLevel || 1, d.level || 1);
    return row;
  }
  function rollBonusAffixes(it, opts, rng) {
    if (!it || !opts) return [];
    rng = rng || Math.random;
    it.affixes = Array.isArray(it.affixes) ? it.affixes : [];
    var dupe = normDupeRule(opts.allowDupes);
    var dbl = normDoubleRule(opts.doubleSlot);
    var added = [];
    if (dbl) {
      var h = rollDoubleSlotAffix(it, dbl, rng);
      if (h) added.push(h);
    }
    var want = opts.count != null ? Math.max(0, opts.count | 0) : ((dupe ? dupe.bonusCount : 0) + (dbl ? dbl.extraSlots : 0));
    if (!(want > 0)) return added;
    var slotCap = opts.slotCap > 0 ? opts.slotCap : 0;
    var allowFixedOverlap = opts.allowFixedOverlap != null ? !!opts.allowFixedOverlap : (dupe ? dupe.allowFixedOverlap : false);
    var fixedKeys = {};
    if (!allowFixedOverlap && it.fixedMods) {
      for (var fk in it.fixedMods) fixedKeys[fk] = 1;
    }
    var presentStats = {}, groupCounts = {};
    if (it.fixedMods) { for (var pk in it.fixedMods) presentStats[pk] = 1; }
    for (var ii = 0; ii < it.affixes.length; ii++) {
      var ea = it.affixes[ii];
      if (!ea) continue;
      var eg = ea.group || ea.id;
      groupCounts[eg] = (groupCounts[eg] || 0) + 1;
      for (var mk in (ea.mods || {})) presentStats[mk] = 1;
    }
    var legal = legalAffixRows(it);
    if (!legal.length) return added;
    var guard = 0, rolled = 0;
    while (rolled < want && guard++ < 32) {
      if (slotCap && affixSlotsUsed(it) >= slotCap) break;
      var maxRep = dupe ? dupe.maxPerStat : 1;
      var cands = legal.filter(function (x) {
        var g = x.def.group || x.def.id;
        if ((groupCounts[g] || 0) >= maxRep) return false;
        if (!allowFixedOverlap) {
          for (var q in (x.def.mods || {})) if (fixedKeys[q]) return false;
        }
        return true;
      });
      if (!cands.length) break;
      var ws = cands.map(function (x) {
        var w = weightOf(x.def, it);
        if (dupe) {
          var g = x.def.group || x.def.id;
          var inPool = dupe.dupePool && modMatchesTargets(x.def, dupe.dupePool);
          var isDup = (groupCounts[g] || 0) > 0;
          if (!isDup) {
            for (var q in (x.def.mods || {})) if (presentStats[q]) { isDup = true; break; }
          }
          if (inPool) w *= dupe.dupeWeight;
          if (isDup) w *= dupe.dupeWeight;
        }
        return Math.max(0.01, w);
      });
      var chosen = pickW(cands, ws, rng);
      if (!chosen) break;
      var d = chosen.def;
      var row = {
        id: d.id,
        name: d.name,
        mods: d.mods,
        prefix: chosen.prefix,
        level: d.level || 1,
        tier: tierForRow(d),
        group: d.group || d.id
      };
      if (dupe) row.echo = true;
      if (root.ABPower && ABPower.rollAffix) ABPower.rollAffix(row, rng, it);
      if (root.ABTree && ABTree.freshSkillAffix) ABTree.freshSkillAffix(it, row, rng);
      it.affixes.push(row);
      it.reqLevel = Math.max(it.reqLevel || 1, d.level || 1);
      var cg = d.group || d.id;
      groupCounts[cg] = (groupCounts[cg] || 0) + 1;
      for (var ck in (d.mods || {})) presentStats[ck] = 1;
      added.push(row);
      rolled++;
    }
    return added;
  }
  function resolveUniqueDef(it) {
    if (!it || !it.uniqueId) return null;
    var u = D().uniques || [];
    for (var i = 0; i < u.length; i++) if (u[i] && u[i].id === it.uniqueId) return u[i];
    return null;
  }
  function applyUniqueRules(it, defOrSpec, rng) {
    if (!it) return [];
    var spec = defOrSpec || resolveUniqueDef(it);
    if (!spec) return [];
    var dupe = normDupeRule(spec.allowDupes);
    var dbl = normDoubleRule(spec.doubleSlot);
    if (!dupe && !dbl) return [];
    if (it._wackyRolled) return [];
    it._wackyRolled = true;
    if (dupe) it.allowDupes = true;
    if (dbl) it.hasDoubleSlot = true;
    return rollBonusAffixes(it, { allowDupes: spec.allowDupes, doubleSlot: spec.doubleSlot, slotCap: spec.affixSlotCap }, rng);
  }

  /* ---------- r377: explore multi-step crafting rolls on copies, using the rolling functions themselves ---------- */
  var TR = null, STOP_TRACE = { stopTrace: true };
  function tracing() { return !!TR; }
  function traceSig(it, level) {
    if (!it) return String(level);
    var a = (it.affixes || []).map(function (x) {
      if (!x) return "-";
      var m = x.mods || {}, def = typeof m.defense === "number" ? "d" : "";
      return (x.prefix ? "+" : "-") + (x.group || x.id) + def;
    });
    return JSON.stringify([a, it.rarity, it.tier, it.ilvl]);
  }
  function traceEquiv(d, pre) {
    return (pre ? "+" : "-") + (d.group || d.id) + (d.mods && typeof d.mods.defense === "number" ? ":d" : "");
  }
  /* options: every choice at this point. describe(option) -> {d, pre} or null for a non-affix decision. */
  function traceDecision(it, options, describe, equiv) {
    var T = TR;
    if (options.length === 1) {
      var only = describe && describe(options[0]);
      if (only) T.record(only, it);
      return options[0];
    }
    var k = T.depth++;
    for (var i = 0; i < options.length; i++) {
      var e = describe && describe(options[i]);
      if (e) T.record(e, it);
    }
    if (k < T.path.length) {
      var wanted = T.path[k];
      return options[wanted < options.length ? wanted : 0];
    }
    if (!T.collapsed) {
      var sig = k + "|" + (T.signature ? T.signature(it) : traceSig(it)) + "|" + options.length;
      if (!T.seen[sig]) {
        T.seen[sig] = 1;
        var used = {}, chosen = [];
        var compactOptions = options;
        // Additive rolls mostly remove groups. Two representatives per side, plus each defense case,
        // preserve the alternatives without exploring every combination of groups.
        var buckets = {};
        if (T.compact && equiv) {
          options.forEach(function (o, j) {
            var key = equiv(o), cat = key.charAt(0) + (key.indexOf(":d") >= 0 ? ":d" : "");
            if (!buckets[cat]) buckets[cat] = [];
            buckets[cat].push(j);
          });
          var keep = {};
          Object.keys(buckets).forEach(function (cat) {
            var arr = buckets[cat];
            keep[arr[0]] = 1;
            if (arr.length > 1) keep[arr[arr.length - 1]] = 1;
            if (arr.length > 3) keep[arr[Math.floor(arr.length / 2)]] = 1;
          });
        }
        options.forEach(function (o, j) {
          var key = equiv ? equiv(o) : String(j);
          if (T.compact && equiv && !keep[j]) return;
          if (Object.prototype.hasOwnProperty.call(used, key)) return;
          used[key] = 1; chosen.push(j);
        });
        var first = chosen.length ? chosen[0] : 0;
        for (var c = 1; c < chosen.length; c++) {
          if (T.tasks.length + T.runs >= T.limit) { T.truncated = true; continue; }
          T.tasks.push(T.path.concat([chosen[c]]));
        }
        // Follow the first branch in this same run; queue only the alternatives.
        T.path = T.path.concat([first]);
        return options[first];
      }
      T.collapsed = true;
      if (!T.keepFinals) throw STOP_TRACE;
    }
    return options[0];
  }
  function traceExplore(run, opts) {
    opts = opts || {};
    var prev = TR, out = { entries: [], map: {}, item: null, runs: 0, truncated: false };
    var T = { tasks: [[]], seen: {}, runs: 0, limit: opts.limit || 160, signature: opts.signature || null, compact: !!opts.compact, finishRuns: true, truncated: false };
    T.record = function (e, it) {
      var key = (e.charm ? "c" : e.pre ? "p" : "s") + "|" + e.d.id;
      var x = out.map[key];
      if (!x) {
        x = out.map[key] = { d: e.d, pre: !!e.pre, charm: !!e.charm, variants: [] };
        out.entries.push(x);
      }
      if (e.variant && !x.variants.some(function (v) { return v.tier === e.variant.tier && JSON.stringify(v.mods) === JSON.stringify(e.variant.mods); })) x.variants.push(e.variant);
    };
    try {
      while (T.tasks.length) {
        T.path = T.tasks.shift(); T.depth = 0; T.collapsed = false; T.runs++;
        TR = T;
        var result;
        try { result = run(); } catch (err) { if (err !== STOP_TRACE) throw err; }
        if (result) {
          if (!out.item) out.item = result.item;
          if (result.added) result.added.forEach(function (a) {
            var key = (a.charmRoll || a.charm ? "c" : a.prefix ? "p" : "s") + "|" + a.id;
            var x = out.map[key];
            if (x) {
              x.finals = x.finals || [];
              var fk = JSON.stringify([a.tier, a.mods]);
              x.finalKeys = x.finalKeys || {};
              if (!x.finalKeys[fk]) { x.finalKeys[fk] = 1; x.finals.push({ tier: a.tier, mods: a.mods }); }
            }
          });
        }
      }
    } finally { TR = prev; }
    out.runs = T.runs; out.truncated = T.truncated;
    return out;
  }
  /* Preview-only random source; never consumes the game's random stream. */
  function traceRng() { return 0.5; }

  root.ABAffix = { tracing: tracing, traceDecision: traceDecision, traceExplore: traceExplore, traceEquiv: traceEquiv, traceRng: traceRng, cfg: P, onKilled: onKilled, init: init, pick: pick, pickDrop: pickDrop, allowed: allowed, weightOf: weightOf, slotClass: slotClass, sideCap: sideCap, sideRoom: sideRoom, skillLine: skillLine, skillInfo: skillInfo, treeInfo: treeInfo, fitOf: fitOf, className: className, affixSlotsUsed: affixSlotsUsed, normDupeRule: normDupeRule, normDoubleRule: normDoubleRule, scaleHeavyMods: scaleHeavyMods, rollDoubleSlotAffix: rollDoubleSlotAffix, rollBonusAffixes: rollBonusAffixes, applyUniqueRules: applyUniqueRules };
})(typeof window !== "undefined" ? window : globalThis);
