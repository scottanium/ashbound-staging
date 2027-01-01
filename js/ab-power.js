/* v84q item power (power-notes/DESIGN.md, approved by Scott Nov 27 2026). All numbers live in data/power.json.
   Item Power = levelPower(ilvl) x rarityPower[tier] x awaken stagePower[active stage] x budget (uniques / Ashen).
   Power stats (damage, defense, flat element damage, life, attributes ...) are multiplied by Item Power; utility stats
   (speeds, crit, resists, leech, % multipliers, +skills) only by utilityMul so their caps keep meaning.
   Used by: the stat bag (index.html ua / Zo / Re), the tooltip (Hn / socket lines / base Damage and Defense lines),
   js/ab-compare.js totals, js/ab-uroll.js range text, js/ab-effects.js proc numbers, monster life/damage (index.html ge),
   the drop grade roll (index.html Vo) and the affix top-up for Elite and better (index.html le).
   Off switch: data/power.json enabled:false, or ?power=off on staging. */
(function (root) {
  "use strict";
  var sets = null;
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return D().power || null; }
  var offSearch = null, offVal = false;
  function off() {
    try {
      var q = root.location && root.location.search || "";
      if (q === offSearch) return offVal;
      offSearch = q;
      offVal = /(?:^|[?&])power=off(?:&|$)/.test(q);
      return offVal;
    } catch (e) { return false; }
  }
  function on() { var c = cfg(); return !!(c && c.enabled !== false && !off()); }
  function keySets() {
    if (sets) return sets;
    var c = cfg() || {}; sets = { p: {}, u: {}, a: {}, v: {} };
    (c.powerStats || []).forEach(function (k) { sets.p[k] = 1; });
    (c.utilityStats || []).forEach(function (k) { sets.u[k] = 1; });
    (c.vitalStats || []).forEach(function (k) { sets.v[k] = 1; delete sets.p[k]; delete sets.u[k]; });
    (c.attributeStats || []).forEach(function (k) { sets.a[k] = 1; delete sets.u[k]; delete sets.p[k]; delete sets.v[k]; });
    return sets;
  }
  function tierOf0(item) {
    if (!item) return "common";
    if (root.ABCraft && ABCraft.displayId) { var id = ABCraft.displayId(item); if (id && (cfg().rarityPower || {})[id] != null) return id; }
    var t = item.tier || item.rarity || "common";
    return (cfg().rarityPower || {})[t] != null ? t : "epic";
  }
  /* v94a TTPC-111 D4-style runewords: forming a runeword never downgrades the host item's rank/affixes. */
  var RANKS = ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"];
  function tierOf(item) {
    var t = tierOf0(item), rw = (cfg() || {}).runewords || {}, cap = rw.normalRankCap;
    if (rw.d4Style || !cap || !item || !item.runeword) return t;
    var w = (D().runewords || []).find(function (x) { return x.id === item.runeword; });
    if (w && w.elder) return t;
    return RANKS.indexOf(t) > RANKS.indexOf(cap) ? cap : t;
  }
  function levelPower(ilvl) {
    var lp = (cfg() || {}).levelPower || {}, g = lp.growth || 1, a = lp.anchorIlvl || 14, mn = lp.minPower != null ? lp.minPower : 0;
    return Math.max(mn, Math.pow(g, (ilvl || 1) - a));
  }
  /* v84w: the premium above 1.0 blends in with item level (js/ab-budget.js, data/power-budget.json base.rarityBlend) */
  /* v95r: new items carry rarityTierV; older saved items keep the rarity power they had when they dropped. */
  function tierValue(item, t) {
    var c = cfg() || {}, r = c.rarityPower || {}, td = c.rarityTierDrops;
    if (td && !(item && item.rarityTierV) && td.legacy && Object.prototype.hasOwnProperty.call(td.legacy, t)) return td.legacy[t];
    return r[t];
  }
  function rarityPowerRaw(item) { var v = tierValue(item, tierOf(item)); return v != null ? v : 1; }
  function markRarityTier(item) { if (item && (cfg() || {}).rarityTierDrops) item.rarityTierV = 1; return item; }
  function rollFloor(item) {
    if (!item || !item.rarityTierV || !on()) return 0;
    var f = (((cfg() || {}).rarityTierDrops || {}).rollFloor || {})[tierOf(item)];
    return f > 0 ? Math.min(1, f) : 0;
  }
  function rarityPower(item) { var v = rarityPowerRaw(item); return root.ABBudget ? ABBudget.effRarity(item, v) : v; }
  function utilityMul(item) { var r = (cfg() || {}).utilityMul || {}, v = r[tierOf(item)]; return v != null ? v : 1; }
  function isUnique(item) { return !!(item && (item.uniqueId || item.rarity === "unique")); }
  function uniqueDef(item) {
    if (!item || !item.uniqueId) return null;
    var l = D().uniques || []; for (var i = 0; i < l.length; i++) if (l[i].id === item.uniqueId) return l[i];
    return null;
  }
  function isAshen(item) { return !!(item && (item.ashen || (root.ABAshen && ABAshen.isAshen && ABAshen.isAshen(item)))); }
  /* v88h: 1-hand ashen weapons cap ashenScale when it divides item budget (data/power.json budget.ashenScaleCap). */
  function ashenScaleDivisor(item, d, b) {
    b = b || (cfg() || {}).budget || {};
    var sc = (d && d.ashenScale) || 1, cap = b.ashenScaleCap;
    if (cap && item && item.slot === "weapon" && (item.hands || 1) !== 2) sc = Math.min(sc, cap);
    return sc || 1;
  }
  function budget(item) {
    var b = (cfg() || {}).budget || {}; if (!isUnique(item)) return 1;
    var m = b.unique || 1;
    if (isAshen(item)) {
      var d = uniqueDef(item); m *= (b.ashen || 1);
      if (b.ashenDividesOutAshenScale !== false && d && d.ashenScale) m /= ashenScaleDivisor(item, d, b);
    }
    /* v88k: a unique can carry powerTrim when one item is far over the budget for its slot.
       Multiplies item power (weapon damage, power and attribute lines); effects are separate.
       budget.powerTrim false turns the hook off. Searmark is not trimmed here: v88h ashenScaleCap already bands it. */
    var td = uniqueDef(item); if (td && td.powerTrim > 0 && b.powerTrim !== false) m *= td.powerTrim;
    return m;
  }
  /* awaken: the stage that is fighting now (earned stage, lowered by Suppress and by a Starved item) */
  function activeStage(item) {
    if (!item || !item.awaken) return 0;
    var a = item.awaken, s = Math.max(0, Math.min(a.stage || 0, a.active == null ? (a.stage || 0) : a.active));
    if (a.starved) { var h = (((cfg() || {}).awaken || {}).hunger || {}).starved || {}; s = Math.max(0, s - (h.dropStages || 1)); }
    if (root.ABBudget) s = ABBudget.capStage(item, s); /* v84w: item level caps the stage it fights at (data/power-budget.json awaken.unlockByIlvl) */
    return s;
  }
  /* v88g (Scott t1014u): the stage curve is split by slot (data/power.json awaken.stagePowerBySlot: weapon / default); awaken.stagePower is the old fallback */
  function stageCurve(item) { var a = (cfg() || {}).awaken || {}, by = a.stagePowerBySlot; if (by) return (item && item.slot === "weapon" ? by.weapon : by["default"]) || by["default"] || a.stagePower || [1]; return a.stagePower || [1]; }
  function stagePowerAt(item, s) { var sp = stageCurve(item); return sp[Math.min(Math.max(0, s), sp.length - 1)] || 1; }
  function stagePower(item) { return stagePowerAt(item, activeStage(item)); }
  /* v88g: how much of the stage multiplier attributes get (data/power.json stageAttributeFactor; 0 = attributes ignore awaken stage) */
  function attrStage(item) { var f = (cfg() || {}).stageAttributeFactor; if (f == null) f = 1; return 1 + (stagePower(item) - 1) * f; }
  function itemMul(item) {
    if (!on() || !item) return 1;
    return levelPower(item.ilvl || 1) * rarityPower(item) * stagePower(item) * budget(item);
  }
  /* v84v: attributes (str/dex/vit/ene) gain half of what the power stats gain: 1 + (ItemPower - 1) x attributeFactor.
     Nothing changes while level x rarity x awaken stage power is 1 (Act 1, Epic and below), so unique budget alone never moves them. */
  function attrMul(item) {
    if (!on() || !item) return 1;
    var f = (cfg() || {}).attributeFactor; if (f == null) f = 0.5;
    var TU = root.AB_TUNE || ((root.ASHBOUND_DATA || {}).tune) || {}; if (TU.damageModel === "core") f = TU.coreAttributeFactor == null ? 0 : TU.coreAttributeFactor; /* v90r core model */
    var base = levelPower(item.ilvl || 1) * rarityPower(item), st = attrStage(item);
    if (base * st <= 1) return 1;
    return 1 + (base * st * budget(item) - 1) * f;
  }
  /* v94a (Scott t1904u): flat life/mana/regen/on-kill use vitalRarityMul + stageVitalFactor instead of the 7x Mythical damage curve. */
  function vitalRarity(item) { var r = (cfg() || {}).vitalRarityMul || {}, v = r[tierOf(item)]; v = v != null ? v : 1; return root.ABBudget ? ABBudget.effRarity(item, v) : v; }
  function vitalStage(item) { var f = (cfg() || {}).stageVitalFactor; if (f == null) f = 0.25; return 1 + (stagePower(item) - 1) * f; }
  function vitalMul(item) {
    if (!on() || !item) return 1;
    return levelPower(item.ilvl || 1) * vitalRarity(item) * vitalStage(item) * budget(item);
  }
  function round(orig, v) { return Math.abs(orig - Math.round(orig)) < 1e-9 ? Math.round(v) : Math.round(v * 10) / 10; }
  function mulFor(item, key, P, U) {
    var s = keySets();
    if (s.a[key]) return attrMul(item);
    if (s.v[key]) return vitalMul(item);
    if (s.p[key]) return P;
    if (s.u[key]) return U;
    return 1;
  }
  /* scaled copy of a mod bag ({enhancedDamage: 40, fireDamage: [5, 12], skills: {...}}) for this item */
  /* sys (optional): "gems" or "runewords" -> the power-budget clamp for that system on this item (js/ab-budget.js sysMul) */
  function scaleMods(item, mods, sys) {
    if (!mods || !on() || !item) return mods;
    var P = itemMul(item), U = utilityMul(item), F = sys && root.ABBudget ? ABBudget.sysMul(item, sys) : 1;
    if (P === 1 && U === 1 && F === 1 && attrMul(item) === 1 && vitalMul(item) === 1) return mods;
    var o = {};
    for (var k in mods) {
      var v = mods[k];
      if (k === "skills" || k === "allSkills" || k === "treeSkills") { o[k] = v; continue; }
      var m = mulFor(item, k, P, U) * F;
      if (typeof v === "number") o[k] = m === 1 ? v : round(v, v * m);
      else if (Array.isArray(v)) o[k] = v.map(function (x) { return typeof x === "number" && m !== 1 ? round(x, x * m) : x; });
      else o[k] = v;
    }
    return o;
  }
  /* v90r core model (tune.damageModel "core"): a socket fill (rune / gem / shard) no longer takes the host item's power
     (rarity x awaken x budget). Power stats get levelPower(host ilvl)^coreSocketLevelExp x coreSocketMul only, so a rune
     in a Mythical awakened weapon is worth the same as in a Rare one of that level. Utility stats keep the utility tier. */
  function coreTune() { return root.AB_TUNE || ((root.ASHBOUND_DATA || {}).tune) || {}; }
  function socketMods(item, mods, sys) {
    /* v94a (Scott, Dec 18 2026): hidden host multipliers never apply to socketed gems or runes. The printed socket
       number is the number added, whatever the host item's level, rarity, awaken stage, slot or hands. Later character
       multipliers that apply to any regular stat line (% elemental damage, % max life ...) still apply afterwards.
       (Before: core model = levelPower(host ilvl) x coreSocketMul on power stats + host utility tier; baseline = full host item power.) */
    return mods;
  }

  /* v88h: 2H base weapon damage premium (data/power.json budget.twoHandDmgMul). Item power / stage / budget still match 1H. */
  function twoHandMul(item) {
    if (!item || item.slot !== "weapon" || (item.hands || 1) !== 2) return 1;
    var m = ((cfg() || {}).budget || {}).twoHandDmgMul; var T = coreTune(); if (T.damageModel === "core" && T.coreTwoHandMul > 0) m = T.coreTwoHandMul; return m > 0 ? m : 1;
  }
  /* one number of a power stat on this item ("dmg" for weapon damage, "defense") */
  function num(item, key, v) {
    if (!on() || !item || typeof v !== "number") return v;
    var s = keySets(), m = s.a[key] ? attrMul(item) : (s.v[key] ? vitalMul(item) : (key === "dmg" || s.p[key] ? itemMul(item) : (s.u[key] ? utilityMul(item) : 1)));
    if (key === "dmg") m *= twoHandMul(item);
    return m === 1 ? v : round(v, v * m);
  }
  /* tooltip context: abItemTextHtml sets the item it is drawing; Hn and socket lines scale through it */
  var tipItem = null;
  /* v94a (Scott, Dec 18 2026): runeword bonus lines print their own numbers; no host item power on them. */
  function tip(mods, sys) { if (sys === "runewords" || sys === "gems") return mods; return tipItem ? scaleMods(tipItem, mods, sys) : mods; }
  function withTip(item, fn) { var prev = tipItem; tipItem = item || null; try { return fn(); } finally { tipItem = prev; } }
  /* v87h: Ashen effect premium = max over shared effect / capstone numbers of (original x Forge effectMul x premium) / (Ashen now), at least 1 */
  var _afx = {};
  function ashenFx(item) {
    var c = ((((cfg() || {}).crafting || {}).uniqueDrops || {}).ashen) || {};
    if (c.enabled === false || c.effectFloor === false) return 1;
    var t = tierOf(item), key = (item.uniqueId || "") + "|" + t; if (_afx[key] != null) return _afx[key];
    var d = uniqueDef(item), U = D().uniques || [], o = null, i, f = 1;
    for (i = 0; d && i < U.length; i++) if (U[i].id === d.ashenOf && !U[i].ashen) o = U[i];
    if (d && o) {
      var b = (cfg() || {}).budget || {}, cur = d.effectScale ? (b.ashen || 1) / d.effectScale : 1, fe = ((((cfg() || {}).crafting || {}).rankUpFamily || {}).effectMul || {})[t] || 1, prem = c.premium || 1;
      var R = root.ABAshen && ABAshen.rules ? ABAshen.rules() : {}, keys = c.effectKeys || R.effectScaleKeys || ["damage", "heal", "absorb", "mana", "amount"];
      ["effect", "capstone"].forEach(function (s) { var a = d[s], x = o[s]; if (!a || !x || a.type !== x.type) return;
        keys.forEach(function (k) { if (typeof a[k] === "number" && typeof x[k] === "number" && a[k] > 0) f = Math.max(f, x[k] * fe * prem / (a[k] * cur)); }); });
    }
    f = Math.min(f, c.effectFloorMax || 3);
    _afx[key] = f; return f;
  }
  /* unique signature effects (js/ab-effects.js scaleNums) */
  function effectMul(item) {
    if (!on() || !item) return 1;
    var e = (cfg() || {}).effect || {}, m = 1;
    if (e.useLevelPower !== false) m *= levelPower(item.ilvl || 1);
    if (e.useStagePower !== false) m *= stagePower(item);
    if (e.sigBonusFromStage != null && activeStage(item) >= e.sigBonusFromStage) m *= (e.sigBonus || 1);
    if (isAshen(item)) { var d = uniqueDef(item), b = (cfg() || {}).budget || {}; if (d && d.effectScale) m *= (b.ashen || 1) / d.effectScale; }
    if (isAshen(item)) m *= ashenFx(item); /* v87h Scott t862u: Ashen effect / capstone beat the forged original (crafting.uniqueDrops.ashen) */
    if (item.forgeRank && !isAshen(item)) { var fe = ((((cfg() || {}).crafting || {}).rankUpFamily || {}).effectMul || {})[tierOf(item)]; if (fe) m *= fe; } /* v87f Forge rank-up */
    return m;
  }
  /* monsters (index.html ge): life and damage on top of hp + hpLvl * L */
  function monHp(level) { if (!on()) return 1; var m = (cfg() || {}).monsterScale || {}, a = m.anchorLevel || 14; return level > a ? Math.pow(m.hpGrowth || 1, level - a) : 1; }
  function monDmg(level) { if (!on()) return 1; var m = (cfg() || {}).monsterScale || {}, a = m.anchorLevel || 14; return level > a ? Math.pow(m.dmgGrowth || 1, level - a) : 1; }
  /* drop grades (index.html Vo): the new grades, their chances and their monster-level gates merged over difficulty.json */
  function dropTable(T) {
    if (!on() || !T) return T;
    var d = (cfg() || {}).drops; if (!d) return T;
    if (T.__abPower) return T.__abPower;
    var o = JSON.parse(JSON.stringify(T));
    o.order = d.order || o.order;
    ["base", "magicFind", "boss", "elitePack", "champion"].forEach(function (k) { if (d[k]) o[k] = Object.assign({}, o[k] || {}, d[k]); });
    o.minMlvl = d.minMlvl || {};
    Object.defineProperty(T, "__abPower", { value: o, enumerable: false, configurable: true });
    return o;
  }
  /* the campaign gate only; rifts and White Ash open grades in dropAdj */
  function gradeOpen(T, g, mlvl) { return true; }
  var TOP = { elite: 1, epic: 1, legendary: 1, fabled: 1, mythical: 1 };
  var CURVE_G = { rare: 1, elite: 1, epic: 1, legendary: 1, fabled: 1, unique: 1, set: 1 };
  var DIFF_BASE_U = { normal: 0, kindled: 4, whiteash: 8 };
  function curveCfg() {
    var c = ((cfg() || {}).drops || {}).campaignCurve;
    return c && c.enabled !== false ? c : null;
  }
  function evalCurve(knots, u) {
    if (!Array.isArray(knots) || !knots.length) return 1;
    if (u <= knots[0][0]) return +knots[0][1] || 0;
    var last = knots[knots.length - 1];
    if (u >= last[0]) return +last[1] || 0;
    for (var i = 0; i < knots.length - 1; i++) {
      var x0 = knots[i][0], y0 = knots[i][1], x1 = knots[i + 1][0], y1 = knots[i + 1][1];
      if (u >= x0 && u <= x1) {
        var t = (x1 > x0) ? (u - x0) / (x1 - x0) : 1;
        return y0 + (y1 - y0) * t;
      }
    }
    return +last[1] || 0;
  }
  function campaignProgress(ctx, mlvl) {
    ctx = ctx || (root.ASHBOUND && root.ASHBOUND.state) || null;
    var diff = (ctx && ctx.player && ctx.player.progress && ctx.player.progress.difficulty) || "normal";
    var base = DIFF_BASE_U[diff] != null ? DIFF_BASE_U[diff] : 0;
    var w = ctx && ctx.world;
    var zs = (D().campaignIntro && D().campaignIntro.zones) || [];
    if (w && w.id && zs.length) {
      var idx = zs.indexOf(w.id);
      if (idx >= 0) return base + (idx / zs.length) * 4;
    }
    var act = actOf(ctx, mlvl, diff);
    var adj = (mlvl || 1) - (diff === "whiteash" ? 10 : diff === "kindled" ? 5 : 0);
    var ranges = { 1: [1, 18], 2: [15, 28], 3: [24, 36], 4: [36, 54] };
    var rg = ranges[act] || [1, 54];
    var frac = Math.max(0, Math.min(1, (adj - rg[0]) / Math.max(1, rg[1] - rg[0])));
    return base + Math.max(0, Math.min(3, (act | 0) - 1)) + frac * 0.85;
  }
  function introPressureMul(cc, diff, g, ctx) {
    var ip = cc && cc.introPressure && cc.introPressure[diff] && cc.introPressure[diff][g];
    if (!ip || !(ip.softCap >= 0)) return 1;
    var rp = ctx && ctx.player && ctx.player.progress && ctx.player.progress.rarityPacing;
    var cnt = (rp && rp[diff] && rp[diff][g]) || 0;
    if (cnt < ip.softCap) return 1;
    var dec = ip.decay != null ? +ip.decay : 0.25;
    return Math.pow(Math.max(0.01, dec), cnt - ip.softCap + 1);
  }
  function noteRarityDrop(it, ctx, opts) {
    if (!it || !ctx || !ctx.player) return;
    var w = ctx.world;
    if (w && (w.kind === "rift" || w.id === "rift" || w.riftRun)) return;
    if (opts && (opts.noCeiling || opts.maelGuaranteed)) return;
    if (curveExemptSource(it, ctx, opts)) return;
    var diff = (ctx.player.progress && ctx.player.progress.difficulty) || "normal";
    var t = isUSItem(it) ? (it.tier || "epic") : tierOfItem(it);
    var cc = curveCfg();
    if (cc && cc.introPressure && cc.introPressure[diff] && cc.introPressure[diff][t]) {
      ctx.player.progress = ctx.player.progress || {};
      var rp = ctx.player.progress.rarityPacing || (ctx.player.progress.rarityPacing = {});
      var bucket = rp[diff] || (rp[diff] = {});
      bucket[t] = (bucket[t] || 0) + 1;
    }
    if (isUSItem(it) && w && w.kind !== "boss" && !(opts && opts.boss)) {
      w._abZoneUs = (w._abZoneUs || 0) + 1;
    }
  }
  function applyUsIntroGate(it, mlvl, ctx, opts) {
    if (!it || !isUSItem(it)) return it;
    var cc = curveCfg(); if (!cc || !cc.usIntroGate) return it;
    var w = ctx && ctx.world;
    if (w && (w.kind === "rift" || w.id === "rift" || w.riftRun)) return it;
    if (opts && (opts.noCeiling || opts.maelGuaranteed)) return it;
    if (curveExemptSource(it, ctx, opts)) return it;
    var diff = (ctx && ctx.player && ctx.player.progress && ctx.player.progress.difficulty) || "normal";
    var u = opts && opts.questZone ? questCurveProgress(ctx, mlvl, opts.questZone) : campaignProgress(ctx, mlvl);
    var g = it.tier || "epic";
    var stepDown = { mythical: "fabled", fabled: "legendary", legendary: "epic", epic: "elite", elite: "rare" };
    for (var guard = 0; guard < 5; guard++) {
      var gate = cc.usIntroGate[g];
      if (!gate || u >= (gate.doneAt != null ? gate.doneAt : gate.to)) break;
      var p;
      if (u < gate.from) p = 0;
      else if (gate.curve) p = evalCurve(gate.curve, u);
      else {
        var frac = Math.max(0, Math.min(1, (u - gate.from) / Math.max(0.01, gate.to - gate.from)));
        p = (gate.startP || 0) + ((gate.endP != null ? gate.endP : 1) - (gate.startP || 0)) * frac;
      }
      p *= introPressureMul(cc, diff, g, ctx);
      if (Math.random() < p) break;
      var lower = stepDown[g];
      if (!lower) break;
      it.curveCapped = it.curveCapped || g;
      it.tier = lower;
      g = lower;
    }
    return it;
  }
  var curveGen = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function curveRiftWorld(w) { return !!(w && (w.kind === "rift" || w.id === "rift" || w.riftRun)); }
  function curveExemptSource(it, ctx, opts) {
    var w = ctx && ctx.world;
    opts = opts || {};
    if (curveRiftWorld(w)) return true;
    if (opts.noCeiling || opts.maelGuaranteed || opts.rift || opts.riftReward || opts.fromRift || opts.riftDrop || opts.raid || opts.raidBoss) return true;
    if (w && (w.raid || w.kind === "raid")) return true;
    return !!(it && (it.maelGuaranteed || it.riftOnly || it.riftGuaranteed || it.riftGuaranteedMythical || it.riftReward || it.fromRift || it.rewardMythical));
  }
  function questCurveProgress(ctx, mlvl, zone) {
    var z = zone, zs = D().zones || (D().content && D().content.zones) || [], def = null;
    for (var i = 0; i < zs.length; i++) if (zs[i] && zs[i].id === z) { def = zs[i]; break; }
    return campaignProgress({ player: ctx && ctx.player, world: { id: z, act: def ? def.act : undefined } }, mlvl);
  }
  /* Side areas belong to the campaign in Normal and Kindled; White Ash side areas remain special endgame sources. */
  function curveUsesSide(diff) { return diff === "normal" || diff === "kindled"; }
  function actOf(ctx, mlvl, diff) {
    var w = ctx && ctx.world;
    if (w && w.act != null) return w.act | 0;
    if (w && w.id) {
      var zs = D().zones || (D().content && D().content.zones) || [];
      for (var i = 0; i < zs.length; i++) if (zs[i] && zs[i].id === w.id && zs[i].act != null) return zs[i].act | 0;
    }
    var adj = (mlvl || 1) - (diff === "whiteash" ? 10 : diff === "kindled" ? 5 : 0);
    return adj >= 36 ? 4 : adj >= 28 ? 3 : adj >= 19 ? 2 : 1;
  }
  function specialMythSource(ctx, opts) {
    var w = ctx && ctx.world;
    opts = opts || {};
    var isRift = !!(w && (w.kind === "rift" || w.id === "rift")) || !!opts.rift;
    var isRaid = !!(w && (w.raid || w.kind === "raid")) || !!(opts.raid || opts.raidBoss);
    var isSide = !!(w && (w.side || w.sideArea || w.kind === "side")) || !!(opts.side || opts.sideArea);
    return { isRift: isRift, isRaid: isRaid, isSide: isSide, any: isRift || isRaid || isSide };
  }
  /* v94a (Scott t1874u-t1875u): Mythicals NEVER drop in Normal or Kindled, and NEVER drop from regular White Ash campaign mobs/chests.
     Only White Ash Rifts, raid boss, side areas, and Act 4 White Ash final boss Mael (guaranteed class-suited Mythical unique). */
  /* TTPC-293 N-NormalAct1EpicDropGate: true when a Rank 5 Epic (incl. Epic-tier uniques / sets, boss first-kill
     guarantees) must not drop here: Normal difficulty, campaign (not a Rift), and either the act is before
     drops.difficulty.normal.epicMinAct or the monster level is below drops.minMlvl.epic. */
  /* TTPC-319 N-EarlyLevelingRareUniquesAndBossEliteGate (Scott t2229u): in Normal campaign (not Rifts),
     Rank 4 Elite drops are locked until Act 1 boss Veyra is defeated (progress.bosses.veyra). */
  function eliteLocked(ctx) {
    if (!on()) return false;
    ctx = ctx || (root.ASHBOUND && root.ASHBOUND.state) || null;
    var diff = (ctx && ctx.player && ctx.player.progress && ctx.player.progress.difficulty) || "normal";
    if (diff !== "normal") return false;
    var w = ctx && ctx.world;
    if (w && (w.kind === "rift" || w.id === "rift" || w.riftRun)) return false;
    var d = (cfg() || {}).drops || {}, dm = (d.difficulty || {}).normal || {};
    if (!dm.eliteRequiresAct1Boss) return false;
    var bosses = ctx && ctx.player && ctx.player.progress && ctx.player.progress.bosses;
    return !(bosses && bosses.veyra);
  }
  function epicLocked(ctx, mlvl) {
    if (!on()) return false;
    ctx = ctx || (root.ASHBOUND && root.ASHBOUND.state) || null;
    var diff = (ctx && ctx.player && ctx.player.progress && ctx.player.progress.difficulty) || "normal";
    if (diff !== "normal") return false;
    var w = ctx && ctx.world;
    if (w && (w.kind === "rift" || w.id === "rift" || w.riftRun)) return false;
    var d = (cfg() || {}).drops || {}, dm = (d.difficulty || {}).normal || {};
    var act = actOf(ctx, mlvl, diff);
    if (dm.epicMinAct && act < dm.epicMinAct) return true;
    var mn = (d.minMlvl || {}).epic;
    return mn != null && (mlvl || 0) < mn;
  }
  var RK = { common: 1, magic: 2, rare: 3, elite: 4, epic: 5, legendary: 6, fabled: 7, mythical: 8 };
  function tierOfItem(it) { return it && (it.tier || (it.rarity !== "unique" && it.rarity !== "set" ? it.rarity : null)); }
  /* downgrade one dropped Epic to Elite (the best grade still allowed there) */
  function epicDowngrade(it, mlvl, ctx) {
    if (!it || !epicLocked(ctx, mlvl)) return it;
    var t = tierOfItem(it);
    if (!t || (RK[t] || 0) < 5) return it;
    if (it.rarity === "unique" || it.rarity === "set" || it.uniqueId || it.setId || it.setItemId) { it.diffCapped = it.diffCapped || t; it.tier = "elite"; return it; }
    it.rarity = "elite"; if (it.tier) it.tier = "elite";
    return it;
  }
  function epicGateList(list, mlvl, ctx) {
    if (!Array.isArray(list) || !epicLocked(ctx, mlvl)) return list;
    for (var i = 0; i < list.length; i++) epicDowngrade(list[i], mlvl, ctx);
    return list;
  }
  /* TTPC-294 N-NormalBossFabledDropLeak (Scott t2158u / t2164u): ONE hard difficulty max-rarity ceiling for every dropped item,
     whatever path rolled, upgraded or forced it (mob / elite / boss drops, ABBossLoot first-kill unique/set, unique baseRarity,
     capstone / Ashen Mythical upgrades, set tier rolls, quest rewards).
       Normal (Banked Fire): Acts 1-2 max Elite, Act 3 max Epic, Act 4 max Legendary. Never Fabled / Mythical.
       Kindled: Acts 1-2 max Legendary, Acts 3-4 max Fabled. Never Mythical.
       White Ash: max Fabled; Mythical only where mythicalAllowed (Rifts, raid, side areas, White Ash Act 4 Mael). */
  var CAPR = ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"];
  function dropCeiling(ctx, mlvl, opts) {
    ctx = ctx || (root.ASHBOUND && root.ASHBOUND.state) || null;
    var diff = (ctx && ctx.player && ctx.player.progress && ctx.player.progress.difficulty) || "normal";
    var w = ctx && ctx.world;
    var rift = !!(w && (w.kind === "rift" || w.id === "rift" || w.riftRun));
    var act = actOf(ctx, mlvl, diff);
    if (diff === "normal") { if (rift) return "legendary"; /* v94e: Rifts are exempt from the Normal campaign act ceiling; TTPC-319: pre-Veyra Normal caps at Rare. */ if (eliteLocked(ctx)) return "rare"; return act >= 4 ? "legendary" : act === 3 ? "epic" : "elite"; }
    if (diff === "kindled") { if (rift) return "fabled"; return act >= 3 ? "fabled" : "legendary"; }
    if (mythicalAllowed(ctx, opts)) return "mythical";
    /* White Ash Act 4 Mael (first_kiln): its guaranteed class-suited Mythical unique and Mythical drops stay. */
    var mael = !!(w && (w.id === "first_kiln" || w.bossId === "mael"));
    return mael ? "mythical" : "fabled";
  }
  function isUSItem(it) { return !!(it && (it.rarity === "unique" || it.rarity === "set" || it.uniqueId || it.setId || it.setItemId)); }
  function capDropItem(it, mlvl, ctx, opts) {
    var dc = root.abPlayerDropCtx;
    if (dc && root.abFinishPlayerDrop) root.abFinishPlayerDrop(it, dc);
    var result = capDropItem0(it, mlvl, ctx, opts);
    if (root.ABTree && ABTree.finishSkillRolls) ABTree.finishSkillRolls(it);
    if (dc && root.abFinishPlayerDrop) root.abFinishPlayerDrop(it, dc);
    if (it && it.rarityTierV) applyDropFloors(it, true);
    return result;
  }
  /* r468 high-Rift rarity climb (data/lootpick.json riftHighCurve). Only real drops (curveDrop), only in a Rift above fromTier. */
  function riftHighLift(it, ctx) {
    var c = ((root.ASHBOUND_DATA || {}).lootPick || {}).riftHighCurve;
    if (!c || c.enabled === false || !it || it.charm || it.riftHighLift) return it;
    if (!it.slot && !isUSItem(it)) return it;
    if (it.classWeapon || it.ashen) return it;
    ctx = ctx || (root.ASHBOUND && root.ASHBOUND.state) || null;
    var w = ctx && ctx.world; if (!w || !(w.kind === "rift" || w.id === "rift" || w.riftRun)) return it;
    var T = +w.riftTier || 0, from = c.fromTier == null ? 50 : +c.fromTier, to = c.toTier == null ? 100 : +c.toTier;
    if (!(T > from)) return it;
    var diff = (ctx.player && ctx.player.progress && ctx.player.progress.difficulty) || "normal";
    if (diff !== "whiteash") return it;
    var us = isUSItem(it), g = us ? (it.tier || "epic") : ((it.tier && CAPR.indexOf(it.tier) >= 0) ? it.tier : it.rarity);
    var gi = CAPR.indexOf(g); if (gi < 0 || gi >= CAPR.indexOf("fabled")) return it;
    it.riftHighLift = 1;
    var t = Math.max(0, Math.min(1, (T - from) / Math.max(1, to - from))), sm = t * t * (3 - 2 * t);
    var up = (c.upgradeAt100 == null ? 0.9 : +c.upgradeAt100) * sm;
    if (!(Math.random() < up)) return it;
    var myth = Math.random() < (c.mythShare == null ? 0.4 : +c.mythShare) && mythicalAllowed(ctx, { rift: true });
    var to2 = myth ? "mythical" : "fabled";
    try {
      if (root.ABForge && ABForge.famApplyRank) ABForge.famApplyRank(it, to2, null, Math.random, { drop: true });
      else if (us) it.tier = to2; else { it.rarity = to2; it.tier = to2; }
      it.riftHighLift = 2;
    } catch (e) {}
    return it;
  }
  function capDropItem0(it, mlvl, ctx, opts) {
    if (!it || typeof it !== "object" || it.charm) return it;
    if (!it.slot && !isUSItem(it)) return it;
    /* TTPC-304: test-kit gear (Quick build / Test Vendor) skips the rarity ceiling, but still gets the Normal req-level clamp below,
       so preset uniques stay wearable on a low-level test hero (without it Lv 15 Venom lost its uniques and its Needle aim drifted onto adds). */
    if (opts && opts.noCeiling) { normalReqClamp(it, ctx || (root.ASHBOUND && root.ASHBOUND.state) || null); return it; }
    ctx = ctx || (root.ASHBOUND && root.ASHBOUND.state) || null;
    var ml = mlvl != null ? mlvl : (it.ilvl || 1);
    epicDowngrade(it, ml, ctx);
    var us = isUSItem(it);
    var g = us ? (it.tier || "epic") : ((it.tier && CAPR.indexOf(it.tier) >= 0) ? it.tier : it.rarity);
    var gi = CAPR.indexOf(g); if (gi < 0) return it;
    var max = dropCeiling(ctx, ml), mi = CAPR.indexOf(max);
    if (gi > mi) {
      it.diffCapped = g;
      if (us) it.tier = max;
      else { it.rarity = max; if (it.tier && CAPR.indexOf(it.tier) >= 0) it.tier = max; }
      if (it.forgeRank && CAPR.indexOf(it.forgeRank) > mi) it.forgeRank = max;
    }
    if (opts && opts.curveGenerate && curveGen) {
      var go = opts.gen || {};
      curveGen.set(it, { boss: !!go.boss, rift: !!(go.rift || go.riftReward || go.fromRift), maelGuaranteed: !!go.maelGuaranteed,
        raid: !!(go.raid || go.raidBoss) });
    }
    /* Only the actual drop or reward delivery applies campaign pacing; generic item generation never does. */
    if (opts && opts.curveDrop && !it.curveDone && !it._abCurveDone) {
      var gen = curveGen && curveGen.get(it);
      var co = opts;
      if (gen) {
        co = {};
        for (var ck in opts) co[ck] = opts[ck];
        co.boss = !!(opts.boss || gen.boss);
        co.rift = !!(opts.rift || gen.rift);
        co.maelGuaranteed = !!(opts.maelGuaranteed || gen.maelGuaranteed);
        co.raid = !!(opts.raid || gen.raid);
      }
      it.curveDone = true;
      if (curveGen) curveGen.delete(it);
      if (!curveExemptSource(it, ctx, co)) {
        if (co.questId && isUSItem(it)) {
          var qc = curveCfg(), qd = (ctx && ctx.player && ctx.player.progress && ctx.player.progress.difficulty) || "normal";
          var qcap = qc && qc.questUniqueTierCaps && qc.questUniqueTierCaps[qd] && qc.questUniqueTierCaps[qd][co.questId];
          if (qcap && CAPR.indexOf(it.tier) > CAPR.indexOf(qcap)) {
            it.curveCapped = it.curveCapped || it.tier;
            it.tier = qcap;
          }
        }
        applyUsIntroGate(it, ml, ctx, co);
        noteRarityDrop(it, ctx, co);
      }
    }
    if (opts && opts.curveDrop) riftHighLift(it, ctx);
    normalReqClamp(it, ctx);
    return it;
  }
  /* TTPC-294 N-NormalCampaignXPPacingAndItemReqLevel: Normal campaign drops never need a higher level than the Normal
     Lv 1-25 curve for that act (Act 4 zones are mlvl 36-54, which made ilvl 36 / req 32 drops for a ~Lv 18 hero). */
  var NORMAL_REQ_CAP = { 1: 8, 2: 15, 3: 21, 4: 26 };
  /* r395: the level a new drop will be wearable at, without changing the item. */
  function skillDropLevel(it) {
    var ctx = (root.ASHBOUND && root.ASHBOUND.state) || null;
    if (!it || !ctx || it.charm || (!it.slot && !isUSItem(it))) return null;
    var us = isUSItem(it), g = us ? (it.tier || "epic") : ((it.tier && CAPR.indexOf(it.tier) >= 0) ? it.tier : it.rarity);
    if (CAPR.indexOf(g) < 0 && !root.__abTestKitMake) return null;
    var c = Object.assign({}, it, { reqLevel: Math.max(1, it.ilvl || 1, it.reqLevel || 1) });
    delete c.reqLevelRaw;
    normalReqClamp(c, ctx);
    return c.reqLevel;
  }
  function normalReqClamp(it, ctx) {
    ctx = ctx || (root.ASHBOUND && root.ASHBOUND.state) || null;
    var diff = (ctx && ctx.player && ctx.player.progress && ctx.player.progress.difficulty) || "normal";
    if (diff !== "normal" || !it) return it;
    var w = ctx && ctx.world; if (w && (w.kind === "rift" || w.id === "rift" || w.riftRun)) return it;
    var act = actOf(ctx, it.ilvl, diff), cap = NORMAL_REQ_CAP[act] || 26;
    /* TTPC-307 N-RuinedSpireDropReqLevel (Scott t2195u): early Normal Act 1 drops never need more than the hero's level + 1,
       so a Lv 5-6 hero in Ruined Spire gets wearable gear with occasional +1/+2 upgrades instead of red-locked Lv 8 items. */
    var plv = ctx && ctx.player && ctx.player.level;
    if (act <= 1 && plv > 0 && (it.ilvl || 1) <= 16) cap = Math.min(cap, Math.max(1, plv) + 1);
    /* TTPC-317 N-NormalMidgameXPCurveAndAct2to4ReqLevelClamp (Scott t2246u): Normal Acts 2-4 drops need at most the hero's level
       + reqPlayerPlus (data/power.json drops.normalReqClamp), within the act cap, so a hero who reaches Act 3 at Lv 17 is not
       handed red-locked Lv 21 gear. */
    var rc = ((cfg() || {}).drops || {}).normalReqClamp || {};
    if (act >= 2 && rc.enabled !== false && plv > 0) cap = Math.min(cap, Math.max(1, plv) + (rc.plus != null ? +rc.plus : 2));
    if ((it.reqLevel || 1) > cap) { it.reqLevelRaw = it.reqLevel; it.reqLevel = cap; }
    return it;
  }
  function capDropList(list, mlvl, ctx, opts) {
    if (!Array.isArray(list)) return list;
    for (var i = 0; i < list.length; i++) capDropItem(list[i], mlvl, ctx, opts);
    return list;
  }
  function mythicalAllowed(ctx, opts) {
    ctx = ctx || (root.ASHBOUND && root.ASHBOUND.state) || null;
    var diff = (ctx && ctx.player && ctx.player.progress && ctx.player.progress.difficulty) || "normal";
    var d = (cfg() || {}).drops || {}, dm = (d.difficulty || {})[diff] || {};
    if (dm.allowMythical === false || diff === "normal" || diff === "kindled") return false;
    if (opts && opts.maelGuaranteed && diff === "whiteash") return true;
    return specialMythSource(ctx, opts).any;
  }
  /* v94c N-RiftTierLootScaling (Scott t2054u/t2058u): past drops.rift.post30.from the capped rift chance keeps climbing. */
  function riftPost30(r, g, T0, pr) {
    var p3 = r && r.post30; if (!p3 || !p3.per || p3.per[g] == null) return pr;
    var from = p3.from == null ? 30 : +p3.from;
    if (!(T0 > from)) return pr;
    pr += (+p3.per[g] || 0) * (T0 - from);
    if (p3.max && p3.max[g] > 0) pr = Math.min(pr, p3.max[g]);
    return pr;
  }
  function dropAdj(T, g, p, mlvl, opts, ctx) {
    if (!on() || (!TOP[g] && !CURVE_G[g])) return p;
    var d = (cfg() || {}).drops || {}, w = ctx && ctx.world, diff = (ctx && ctx.player && ctx.player.progress && ctx.player.progress.difficulty) || "normal";
    var dm = (d.difficulty || {})[diff] || {}, dmul = dm[g] != null ? dm[g] : 1, mf = ((ctx && ctx.sheet && ctx.sheet.mf) || 0) / 100;
    opts = opts || {};
    var src = specialMythSource(ctx, opts);
    var riftRewardOpts = !!(opts.riftReward || opts.fromRift || curveRiftWorld(w));
    var curveHere = !src.isRift && !src.isRaid && !riftRewardOpts && (!src.isSide || curveUsesSide(diff));
    var curveNow = curveHere ? curveCfg() : null;
    if (!TOP[g] && !(curveNow && curveNow.curves && curveNow.curves[g])) return p;
    if (g === "mythical") {
      if (!mythicalAllowed(ctx, opts)) return 0;
      if (src.isRift && d.rift) {
        var rM = d.rift, T0M = (w && w.riftTier) || opts.riftTier || 1;
        var pm = Math.min((rM.max || {}).mythical || 1, ((rM.per || {}).mythical || 0) * Math.max(0, T0M - ((rM.from || {}).mythical || 1) + 1));
        pm = riftPost30(rM, "mythical", T0M, pm);
        pm *= 1 + (rM.magicFindMul == null ? 1 : rM.magicFindMul) * mf;
        if (opts.boss) pm *= rM.bossMul || 1; else if (opts.elite || opts.champion) pm *= rM.packMul || 1;
        return Math.max(0, pm * dmul);
      }
      if (src.isRaid) return Math.max(0, (dm.mythicalRaidBase != null ? dm.mythicalRaidBase : 0.06) * (1 + mf));
      if (src.isSide) return Math.max(0, (dm.mythicalSideBase != null ? dm.mythicalSideBase : 0.004) * (1 + mf) * (opts.boss ? 5 : (opts.elite || opts.champion ? 2 : 1)));
      return 0;
    }
    if (src.isRift && d.rift) {
      if (g === "elite") return Math.max(0, p * dmul);
      var r = d.rift, T0 = (w && w.riftTier) || opts.riftTier || 1, pr;
      if (g === "epic") { pr = (r.epicBase || 0) + (r.epicPerTier || 0) * T0; if (r.epicMax > 0) pr = Math.min(pr, r.epicMax); }
      else pr = Math.min((r.max || {})[g] || 1, ((r.per || {})[g] || 0) * Math.max(0, T0 - ((r.from || {})[g] || 1) + 1));
      pr = riftPost30(r, g, T0, pr);
      pr *= 1 + (r.magicFindMul == null ? 1 : r.magicFindMul) * mf;
      if (opts.boss) pr *= r.bossMul || 1; else if (opts.elite || opts.champion) pr *= r.packMul || 1;
      return Math.max(0, pr * dmul);
    }
    if (src.isRift) return p; /* non-TOP grades (rare/unique/set) untouched in Rifts */
    var act = actOf(ctx, mlvl, diff);
    var cc = curveNow;
    if (cc && cc.curves && cc.curves[g]) {
      if (g === "elite" && eliteLocked(ctx)) return 0;
      if (g === "epic" && diff === "normal") {
        if (dm.epicMinAct && act < dm.epicMinAct) return 0;
        var mnE0 = (d.minMlvl || {}).epic;
        if (mnE0 != null && (mlvl || 0) < mnE0) return 0;
      }
      if (g === "legendary" && dm.legendaryMinAct && act < dm.legendaryMinAct) return 0;
      if (g === "fabled" && ((dm.fabledMinAct && act < dm.fabledMinAct) || !dm.fabledCampaign)) return 0;
      var u = campaignProgress(ctx, mlvl);
      var cv = evalCurve(cc.curves[g], u);
      var res;
      if (g === "fabled") {
        res = cv * (1 + 0.5 * mf) * (opts.boss ? 3 : (opts.elite || opts.champion ? 1.5 : 1));
      } else {
        res = p * cv;
      }
      if ((g === "unique" || g === "set") && cc.zoneUsPressure && w && !opts.boss) {
        var zc = w._abZoneUs || 0;
        var zp = cc.zoneUsPressure[Math.min(zc, cc.zoneUsPressure.length - 1)];
        if (typeof zp === "number") res *= zp;
      }
      res *= introPressureMul(cc, diff, g, ctx);
      return Math.max(0, res);
    }
    if (!TOP[g]) return p;
    if (g === "elite") {
      if (eliteLocked(ctx)) return 0;
      /* TTPC-307: Normal Act 1 Elite ramp (drops.difficulty.normal.eliteEarly) */
      var ee = dm.eliteEarly;
      if (diff === "normal" && ee && ee.from != null && act <= 1) {
        var toM = ee.to != null ? +ee.to : 14, fE2 = Math.max(0, Math.min(1, ((mlvl || 1) - 1) / Math.max(1, toM - 1)));
        dmul = +ee.from + (dmul - ee.from) * fE2;
      }
      return Math.max(0, p * dmul);
    }
    if (g === "fabled") {
      if (dm.fabledMinAct && act < dm.fabledMinAct) return 0;
      if (dm.fabledCampaign) return Math.max(0, dm.fabledCampaign * (1 + 0.5 * mf) * (opts.boss ? 3 : (opts.elite || opts.champion ? 1.5 : 1)));
      return 0;
    }
    if (g === "legendary") {
      if (dm.legendaryMinAct && act < dm.legendaryMinAct) return 0;
      if (diff === "normal") {
        var rpL = (d.ramp || {}).legendary;
        if (rpL) { var fL = Math.max(0, Math.min(1, ((mlvl || 0) - rpL[0]) / Math.max(1, rpL[1] - rpL[0]))); p *= 0.25 + 0.75 * fL; }
      }
      return Math.max(0, p * dmul);
    }
    if (g === "epic") {
      if (diff === "normal") {
        /* TTPC-293 N-NormalAct1EpicDropGate (Scott t2141u/t2142u): no Rank 5 Epics in Normal Acts 1-2. */
        if (dm.epicMinAct && act < dm.epicMinAct) return 0;
        var mnE = (d.minMlvl || {}).epic;
        if (mnE != null && (mlvl || 0) < mnE) return 0;
        var rpE = (d.ramp || {}).epic;
        if (rpE) { var fE = Math.max(0, Math.min(1, ((mlvl || 0) - rpE[0]) / Math.max(1, rpE[1] - rpE[0]))); p *= 0.25 + 0.75 * fE; }
      }
      return Math.max(0, p * dmul);
    }
    return Math.max(0, p * dmul);
  }
  /* Ember Rift ladder and difficulty (data/power.json endgame) */
  function eg() { return (cfg() || {}).endgame || {}; }
  function riftTiers() { return on() ? (eg().riftTiers || 12) : 12; }
  /* v87h (Scott t866u) rift unlocks. Staging test switch: data/forge.json testKit.unlockAllRifts opens every tier (needs testKit.enabled
     and a STAGING build; nothing in the save changes, so turning it off restores the earned unlocks). Fast clear: endgame.riftFastClear. */
  function riftUnlockAll() {
    var f = D().forge, tk = f && f.enabled !== false ? f.testKit : null, stg = !!(root.ASHBOUND_CONFIG && root.ASHBOUND_CONFIG.STAGING === true);
    return !!(tk && tk.enabled && tk.unlockAllRifts && stg);
  }
  function riftOpenMax(board) {
    var N = riftTiers(); if (riftUnlockAll()) return N;
    board = board || {}; return Math.max(1, Math.min(N, Math.max((board.best || 0) + 1, board.unlocked || 0)));
  }
  /* tiers a clear in `secs` unlocks: the first step whose `under` beats the time (steps sorted fastest first), else 1 */
  function riftFastTiers(secs) {
    var c = eg().riftFastClear || {}; var rr = root.ABRiftRun && ABRiftRun.fastClear && ABRiftRun.fastClear(); if (rr) c = rr; /* v93p timed rifts: data/riftrun.json fastClear */ if (!on() || c.enabled === false) return 1;
    var st = (c.steps || []).slice().sort(function (a, b) { return a.under - b.under; });
    for (var i = 0; i < st.length; i++) if (secs < st[i].under) return Math.max(1, st[i].tiers | 0);
    return 1;
  }
  function riftExtraMul(x, T, rank) {
    if (!x || !(x.fromTier > 0) || (T || 1) < x.fromTier) return 1;
    var cfg = x, by = x.byRank || null, rk = rank || "normal";
    if (by) {
      cfg = (rk === "boss" ? by.boss : (by[rk] || by.pack)) || null;
      if (!cfg) return 1;
    } else if (x.ranks && x.ranks.length && x.ranks.indexOf(rk) < 0) return 1;
    var p = cfg.perTier != null ? cfg.perTier : x.perTier;
    if (!p) return 1;
    var extra = Math.pow(p, (T || 1) - x.fromTier);
    var cap = cfg.maxMul != null ? cfg.maxMul : x.maxMul;
    if (cap > 0) extra = Math.min(extra, cap);
    return extra;
  }
  /* v91k (Scott: the tank should start taking real damage from about T35 while T32 stays comfortable): riftDmgExtra hits its maxMul
     caps at T31 (packs x8, bosses x12), so past T32 monster damage only grew by riftTierDmg (x1.07 a tier) while boss life grew x1.25.
     endgame.riftDmgPast adds perTier^(T - afterTier) for every rank above afterTier (32). T32 and below are unchanged. */
  function riftDmgPast(T) { var c = eg().riftDmgPast; if (!c || c.enabled === false || !(c.perTier > 0)) return 1; var a = c.afterTier || 32; return (T || 1) > a ? Math.pow(c.perTier, (T || 1) - a) : 1; }
  /* v93o (rift ladder to 100): endgame.riftCurve. Tiers up to keepTo (30) use the v88i-v91k formula below unchanged. Above it, monster
     life / damage = the keepTo value x the per-tier growth of each segment the tier passes through (segments[i] {from, to, hp:{pack, boss},
     dmg:{pack, boss}}; boss = rift bosses, pack = everything else). riftDmgPast / riftHpExtra / riftDmgExtra only shape tiers <= keepTo. */
  function riftCurveSeg(t) { var c = eg().riftCurve, S = (c && c.segments) || [], last = null; for (var i = 0; i < S.length; i++) { last = S[i]; if (t >= S[i].from && t <= S[i].to) return S[i]; } return last; }
  function riftCurveOn() { var c = eg().riftCurve; return !!(c && c.enabled !== false && c.segments && c.segments.length); }
  function riftMulShipped(T, kind, rank) {
    if (!on()) return 1;
    var c = eg().riftCurve, k0 = (c && c.keepTo) || 30, t = Math.max(1, Math.round(T || 1));
    if (riftCurveOn() && t > k0) {
      var rk = rank === "boss" ? "boss" : "pack", m = riftMul0(k0, kind, rank), i;
      for (i = k0 + 1; i <= t; i++) { var s = riftCurveSeg(i), g = s && s[kind === "dmg" ? "dmg" : "hp"]; m *= (g && g[rk]) || 1; }
      return m;
    }
    return riftMul0(t, kind, rank);
  }
  /* r380 (Scott Dec 28 t2359u / t2361u / t2362u): low-tier Rifts were far easier than the end of White Ash (Rifts never take the
     difficulty multipliers). Scott: "rift 25 is how rift 1 should feel" and "Boss needs its health and damage scaled up a bit tho at that level."
     endgame.riftLowTier: below joinTier, the spawned toughness (tier multiplier x monster-level scale) runs on a log-linear ramp from
     tier 1 = the shipped anchorTier (25) toughness, with the guardian x bossHpBump life and x bossDmgBump damage, to the shipped joinTier value.
     joinTier and above return the shipped curve exactly. enabled:false = shipped curve. Loot, XP and item level are not touched. */
  function riftLowCfg() { var c = eg().riftLowTier; return c && c.enabled !== false ? c : null; }
  function riftLevelFactor(mlvl, kind, boss) {
    var m = (cfg() || {}).monsterScale || {}, a = m.anchorLevel || 14, L = mlvl || 1;
    var g = kind === "dmg" ? (m.dmgGrowth || 1.025) : (m.hpGrowth || 1.035);
    var scale = L > a ? Math.pow(g, L - a) : 1;
    if (kind === "dmg") return scale;
    var b = boss ? 560 : 150, gl = boss ? 12 : 9; /* bell_warden (riftBossLife ref) / tomb_warden base life; only the ratio between levels matters */
    return (b + gl * L) * scale;
  }
  /* r380 guardian cycle (index.html Hs): tiers 1-4 Cinder Maw, 5-8 Bell Warden, 9-12 Unbanked Shade, repeating every 12. */
  function riftGuardianIdx(t) { return (Math.ceil(t / 4) - 1) % 3; }
  function riftGuardianDef(t) {
    var B = (D().monsters && D().monsters.bosses) || D().bosses || {}, ids = ["cinder_maw", "bell_warden", "unbanked_shade"], id = ids[riftGuardianIdx(t)];
    for (var k in B) if (B[k] && B[k].id === id) return B[k];
    return null;
  }
  function riftBossDmgEven(t, c) {
    /* even guardian base damage x attack speed to Cinder Maw, the anchor guardian of v94l T25 / T28; fades to 1 at joinTier */
    if (!c.evenBossDamage || !c.evenBossDamage.enabled) return 1;
    var join = c.joinTier || 50; if (t >= join) return 1;
    var me = riftGuardianDef(t), ref = riftGuardianDef(1); if (!me || !ref || !me.dmg || !ref.dmg) return 1;
    var mine = (me.dmg[0] + me.dmg[1]) / 2 * (me.aps || 1), want = (ref.dmg[0] + ref.dmg[1]) / 2 * (ref.aps || 1);
    if (!(mine > 0) || !(want > 0)) return 1;
    var full = want / mine, w = (join - t) / (join - 1);
    return Math.pow(full, w);
  }
  function riftAnchorF(tier, kind, boss) { return riftMulShipped(tier, kind, boss ? "boss" : "normal") * riftLevelFactor(riftMlvl(tier), kind, boss); }
  function riftDmgBumpMul(kind, rank) {
    if (kind !== "dmg") return 1;
    var b = eg().riftDamageBump;
    if (!b || b.enabled === false) return 1;
    var v = rank === "boss" ? b.boss : b.pack;
    return v > 0 ? v : 1;
  }
  function riftLateBossDmgMul(T, kind, rank) {
    if (kind !== "dmg" || rank !== "boss") return 1;
    var c = eg().riftLateBossDmg;
    if (!c || c.enabled === false) return 1;
    var t = Math.max(1, Math.round(T || 1)), a = c.fromTier || 71, b = c.toTier || 100;
    if (t < a) return 1;
    var m0 = c.mulAtFrom > 0 ? c.mulAtFrom : 1, m1 = c.mulAtTo > 0 ? c.mulAtTo : m0;
    if (t >= b || b <= a) return m1;
    return m0 + (m1 - m0) * (t - a) / (b - a);
  }
  function riftMul(T, kind, rank) {
    var rBump = riftDmgBumpMul(kind, rank);
    var base = riftMulShipped(T, kind, rank) * rBump * riftLateBossDmgMul(T, kind, rank);
    var c = riftLowCfg(); if (!on() || !c) return base;
    var join = c.joinTier || 50, t = Math.max(1, Math.round(T || 1));
    if (t >= join) return base;
    var boss = rank === "boss";
    var A1 = c.anchorT1 || {}, A5 = c.anchorT5 || {}, mid = A5.tier || 5;
    var bump = boss ? (kind === "dmg" ? (A1.guardianDmgBump == null ? 1.15 : A1.guardianDmgBump) : (A1.guardianHpBump == null ? 1.25 : A1.guardianHpBump)) : 1;
    var F1 = riftAnchorF(boss ? (A1.guardianFromTier || 25) : (A1.packFromTier || 25), kind, boss) * bump;
    var F5 = riftAnchorF(boss ? (A5.guardianFromTier || 28) : (A5.packFromTier || 28), kind, boss);
    /* real spawned stats include the tier's map affix (content.json mapAffixes, cycles every 8 tiers): T5 is Swarm (life x0.9),
       v94l T28 is Bright Finds (x1.12 / x1.12). anchorT5.affixMatch scales the T5 anchor so T5's real stats equal v94l T28's. */
    var AM = A5.affixMatch || {}; if (AM[kind === "dmg" ? "dmg" : "hp"] > 0) F5 *= AM[kind === "dmg" ? "dmg" : "hp"];
    var FJ = riftAnchorF(join, kind, boss);
    if (!(F1 > 0) || !(F5 > 0) || !(FJ > 0)) return base;
    var want = t <= mid ? F1 * Math.pow(F5 / F1, (t - 1) / (mid - 1)) : F5 * Math.pow(FJ / F5, (t - mid) / (join - mid));
    var out = want / riftLevelFactor(riftMlvl(t), kind, boss);
    /* Low tiers also draw weaker monster rosters (T1-3, T4-6, T7-9), while T10+ and the anchors T25 / T28 use the Act 4 roster.
       packRoster = average base stat of the anchor roster / of this tier's roster. */
    if (!boss && c.packRoster) {
      var R = c.packRoster, key = kind === "dmg" ? "dmg" : "hp", best = null;
      for (var i = 0; i < R.length; i++) if (t <= R[i].toTier && (best == null || R[i].toTier < best.toTier)) best = R[i];
      if (best && best[key] > 0) out *= best[key];
    }
    if (boss && kind === "dmg") out *= riftBossDmgEven(t, c);
    return out * rBump;
  }
  function riftMul0(T, kind, rank) {
    var g = kind === "dmg" ? eg().riftTierDmg : eg().riftTierHp, m = g ? Math.pow(g, Math.max(0, (T || 1) - 1)) : 1;
    /* v88i: late HP extra is mostly on bosses; packs use a trim curve. Damage extra is all ranks (endgame.riftDmgExtra). */
    if (kind === "dmg") { m *= riftExtraMul(eg().riftDmgExtra, T, rank); m *= riftDmgPast(T); }
    else m *= riftExtraMul(eg().riftHpExtra, T, rank);
    return m;
  }
  /* v91k (Scott): the three rift bosses that cycle past tier 12 have different base life (Unbanked Shade 1476, Bell Warden 1208, Cinder Maw 960
     at level 54), so boss life jumped at T36 (Shade) and sagged at T40 (Maw). endgame.riftBossLife evens them: from fromTier up, every cycled
     rift boss gets ref boss base life / its own base life (hp + hpLvl x level), so the boss life curve only follows the tier. T32 (Bell Warden,
     the ref) is unchanged. Returns 1 when off. */
  function riftBossLifeMul(def, mlvl, T) {
    var c = eg().riftBossLife; if (!on() || !c || c.enabled === false || !def || ((T || 0) < (c.fromTier || 13) && !(riftLowCfg() && riftLowCfg().evenBossLifeFromTier1 !== false && (T || 0) >= 1))) return 1;
    var B = (D().monsters && D().monsters.bosses) || D().bosses || {}, ref = null;
    for (var k in B) if (B[k] && B[k].id === c.ref) ref = B[k];
    if (!ref) return 1;
    var L = mlvl || 1, mine = (def.hp || 0) + (def.hpLvl || 0) * L, want = (ref.hp || 0) + (ref.hpLvl || 0) * L;
    return mine > 0 && want > 0 ? want / mine : 1;
  }
  function riftMlvl(T) { var r = eg().riftMlvl || {}; return Math.min(r.max || 999, (r.base == null ? 49 : r.base) + (r.perTier == null ? 1 : r.perTier) * Math.max(1, T || 1)); }
  function diffMul(dd, kind) {
    if (!dd) return 1; var base = kind === "dmg" ? dd.dmgMul : dd.hpMul;
    if (!on()) return base || 1;
    var a = (eg().difficultyAdd || {})[dd.id]; var v = a && (kind === "dmg" ? a.dmgMul : a.hpMul);
    return v != null ? v : (base || 1);
  }
  /* v84y affix caps: rank cap (crafting.imbue.maxAffixesByRank) limited by item level (maxAffixesByIlvl). Never used to delete affixes. */
  function craft() { return (cfg() || {}).crafting || {}; }
  function rankAffixCap(rarity) {
    var im = craft().imbue || {}, m = im.maxAffixesByRank || im.maxAffixes || {};
    return m[rarity] || 0;
  }
  function ilvlAffixCap(ilvl) {
    var rows = ((craft().imbue || {}).maxAffixesByIlvl) || [[1, 4], [5, 5], [10, 6]], t = 0, l = ilvl || 1;
    rows.forEach(function (r) { if (l >= r[0]) t = r[1]; });
    return t;
  }
  function affixCap(it) { return Math.min(rankAffixCap(it && it.rarity), ilvlAffixCap(it && it.ilvl || 1)); }
  function affixCapByIlvl(it) { return ilvlAffixCap(it && it.ilvl || 1) < rankAffixCap(it && it.rarity); }
  /* v86: per-affix value roll (data/items.json affixRoll). Fixed tier numbers + one affix per group made small pools (belts)
     give identical items. roll in [min,max] is stored on the affix; mods = table mods x roll. Old affixes have no roll (= 1). */
  function rollCfg() { var c = D().affixRoll || {}; return { on: c.enabled !== false && !!D().affixRoll, min: +c.min || 0.8, max: c.max == null ? 1 : +c.max }; }
  function scaleRolled(m, k) {
    if (!m || k === 1) return m;
    var o = {};
    for (var q in m) {
      var v = m[q];
      if (q === "skills" || q === "treeSkills") o[q] = v;
      else if (Array.isArray(v)) o[q] = v.map(function (x) { return typeof x === "number" ? (Math.round(x) === x ? Math.max(1, Math.round(x * k)) : Math.round(x * k * 10) / 10) : x; });
      else if (typeof v === "number") o[q] = Math.round(v) === v ? (v === 0 ? 0 : Math.max(1, Math.round(v * k))) : Math.round(v * k * 10) / 10;
      else o[q] = v;
    }
    return o;
  }
  function affixFloorRoll(f) { var c = rollCfg(); return Math.round((c.min + (c.max - c.min) * f) * 1000) / 1000; }
  function rollAffix(row, rng, item) {
    var c = rollCfg();
    if (!row || !c.on || row.roll != null) return row;
    rng = rng || Math.random;
    var x = rng(), f = rollFloor(item);
    if (f > 0) { x = f + (1 - f) * x; row.rollFloor = f; }
    var r = Math.round((c.min + (c.max - c.min) * x) * 1000) / 1000;
    if (f > 0) r = Math.max(r, affixFloorRoll(f));
    row.roll = r;
    row.mods = scaleRolled(row.mods, r);
    if (f > 0) ensureAffixFloor(row, f);
    return row;
  }
  function affixDef(row) {
    var d = D(), lists = [d.prefixes || [], d.suffixes || []];
    for (var i = 0; i < lists.length; i++) for (var j = 0; j < lists[i].length; j++) if (lists[i][j].id === row.id) return lists[i][j];
    return null;
  }
  /* Rounding small integer lines can land below the floor; raise only those new lines to the first whole value at or above it. */
  function ensureAffixFloor(row, f) {
    if (!row || !row.mods || row.honeMul || row.doubleSlotMul || row.lift || row.echo) return;
    var d = affixDef(row); if (!d || !d.mods) return;
    var c = rollCfg(), mn = affixFloorRoll(f);
    function fix(v, top) {
      if (typeof v !== 'number' || typeof top !== 'number' || !(top > 0)) return v;
      var low = scaleRolled({ x: top }, c.min).x;
      if (!(top > low)) return v;
      var want = low + (top - low) * f;
      if (v + 1e-9 >= want) return v;
      var n = Math.round(top) === top ? Math.ceil(want - 1e-9) : Math.ceil(want * 10 - 1e-9) / 10;
      return Math.min(top, n);
    }
    var o = null;
    for (var k in row.mods) {
      if (k === 'skills' || k === 'treeSkills' || k === 'allSkills') continue;
      var v = row.mods[k], top = d.mods[k], n = v;
      if (Array.isArray(v) && Array.isArray(top)) n = v.map(function (x, i) { return fix(x, top[i]); });
      else n = fix(v, top);
      if (JSON.stringify(n) !== JSON.stringify(v)) {
        if (!o) o = Object.assign({}, row.mods);
        o[k] = n;
      }
    }
    if (o) row.mods = o;
  }
  /* Called once the generated item has its final starting rank. Normal Elite/Epic items first roll their lines as Rare. */
  function applyDropFloors(item, finalPass) {
    if (!item || !item.rarityTierV || !on()) return item;
    if (finalPass && item.rarityFloorDone) return item;
    var f = rollFloor(item), c = rollCfg();
    if (f > 0) {
      (item.affixes || []).forEach(function (a) {
        if (!a || a.fixed || a.roll == null || a.honeMul || a.doubleSlotMul || a.lift || a.echo) return;
        if ((a.rollFloor || 0) >= f) return;
        var prev = a.rollFloor || 0, d = affixDef(a);
        if (!d || !d.mods || c.max <= c.min) return;
        /* Only plain generated rolls are remapped; custom test-kit or transformed lines stay as made. */
        if (JSON.stringify(a.mods) !== JSON.stringify(scaleRolled(d.mods, a.roll))) {
          var plain = scaleRolled(d.mods, a.roll), e = { id: a.id, mods: JSON.parse(JSON.stringify(plain)) };
          if (prev) ensureAffixFloor(e, prev);
          if (JSON.stringify(a.mods) !== JSON.stringify(e.mods)) return;
        }
        var x = Math.max(0, Math.min(1, (a.roll - c.min) / (c.max - c.min)));
        x = prev < 1 ? Math.max(0, (x - prev) / (1 - prev)) : 0;
        var y = f + (1 - f) * x;
        a.roll = Math.max(affixFloorRoll(f), Math.round((c.min + (c.max - c.min) * y) * 1000) / 1000);
        a.mods = scaleRolled(d.mods, a.roll);
        a.rollFloor = f;
        ensureAffixFloor(a, f);
      });
      if (item.uniqueRoll && root.ABURoll && ABURoll.floorItem) ABURoll.floorItem(item, f);
      var bases = D().itemBases || D().bases || [];
      var b = bases.find(function (z) { return z && z.id === item.baseId; });
      if (b && Array.isArray(b.defense) && typeof item.defense === 'number' && item.defense >= b.defense[0] && item.defense <= b.defense[1] && (item.baseRollFloor || 0) < f) {
        var lo = b.defense[0], hi = b.defense[1], bp = item.baseRollFloor || 0;
        if (hi > lo) {
          var bx = (item.defense - lo) / (hi - lo);
          bx = bp < 1 ? Math.max(0, (bx - bp) / (1 - bp)) : 0;
          var want = lo + (hi - lo) * (f + (1 - f) * bx);
          item.defense = Math.min(hi, Number.isInteger(item.defense) ? Math.ceil(want - 1e-9) : want);
        }
        item.baseRollFloor = f;
      }
    }
    if (finalPass) item.rarityFloorDone = 1;
    return item;
  }
  /* v86: the multiplier a hone recompute must use so the roll is kept */
  function affixMul(a) { return ((a && a.honeMul) || 1) * ((a && a.roll) || 1) * ((a && a.doubleSlotMul) || 1); }
  function slotsUsed(item) { return (root.ABAffix && ABAffix.affixSlotsUsed) ? ABAffix.affixSlotsUsed(item) : ((item && item.affixes) ? item.affixes.length : 0); }
  /* add up to n legal affixes (level <= ilvl, slot match, one per group; or generic allowDupes/doubleSlot via opts). Never removes existing ones. */
  function addAffixes(item, n, rng, opts) {
    if (!item || !Array.isArray(item.affixes)) return [];
    if (item.classWeapon) return []; /* v89f: class weapons never get random affixes */
    if (opts && (opts.allowDupes || opts.doubleSlot) && root.ABAffix && ABAffix.rollBonusAffixes) {
      return ABAffix.rollBonusAffixes(item, Object.assign({ count: n, slotCap: affixCap(item) || 99 }, opts), rng);
    }
    if (!(n > 0)) return [];
    rng = rng || Math.random;
    var pre = D().prefixes || [], suf = D().suffixes || [], used = {}, added = [], cap = affixCap(item) || 99;
    item.affixes.forEach(function (a) { var d = pre.concat(suf).find(function (x) { return x.id === a.id; }); used[(d && d.group) || a.group || a.id] = 1; });
    var guard = 0, want = slotsUsed(item) + n;
    if (cap) want = Math.min(want, cap);
    while (slotsUsed(item) < want && guard++ < 20) {
      var np = item.affixes.filter(function (a) { return a.prefix; }).length, ns = item.affixes.length - np;
      var first = np <= ns ? pre : suf, second = first === pre ? suf : pre, picked = null, isPre = first === pre;
      [first, second].some(function (pool, j) {
        if (j === 1 && root.ABAffix && ABAffix.sideRoom && !ABAffix.sideRoom(item, pool === pre, want)) return false; /* v87 prefix/suffix split */
        var fdP = (item.affixes || []).some(function (x) { return x && x.mods && typeof x.mods.defense === "number"; }); /* TTPC-307: no second flat Defense affix */
        var e = pool.filter(function (a) { return (a.level || 1) <= (item.ilvl || 1) && !used[a.group] && !(fdP && a.mods && typeof a.mods.defense === "number") && a.slots && (root.ABAffix && ABAffix.allowed ? ABAffix.allowed(a, item) : (a.slots.indexOf(item.slot) >= 0 || a.slots.indexOf(item.kind) >= 0)); }); /* v94a */
        if (!e.length) return false;
        picked = root.ABAffix && ABAffix.tracing && ABAffix.tracing() ? ABAffix.traceDecision(item, e, function (x) { return { d: x, pre: pool === pre }; }, function (x) { return ABAffix.traceEquiv(x, pool === pre); }) : root.ABAffix && ABAffix.pick ? (ABAffix.pickDrop || ABAffix.pick)(e, item, rng) : e[Math.floor(rng() * e.length)]; isPre = (j === 0) === (first === pre); return true; /* v87 weighted group pick */
      });
      if (!picked) break;
      used[picked.group] = 1;
      var row = { id: picked.id, name: picked.name, mods: picked.mods, prefix: isPre, level: picked.level || 1, tier: picked.tier || (root.ABLeData && ABLeData.tierForLevel ? ABLeData.tierForLevel(picked.level) : 1) };
      rollAffix(row, rng, item);
      if (root.ABTree && ABTree.freshSkillAffix) ABTree.freshSkillAffix(item, row, rng);
      item.affixes.push(row); added.push(row);
      item.reqLevel = Math.max(item.reqLevel || 1, picked.level || 1);
    }
    return added;
  }
  /* affix top-up for Elite and better (index.html le): same pools, capped by the item-level slot cap. Never deletes. */
  function fillAffixes(item, rng) {
    if (!on() || !item || !Array.isArray(item.affixes)) return item;
    var want = ((cfg() || {}).affixCount || {})[item.rarity] || 0;
    var cap = affixCap(item);
    if (cap) want = Math.min(want || 0, cap);
    if (!want || item.affixes.length >= want) return item;
    addAffixes(item, want - item.affixes.length, rng);
    return item;
  }
  root.ABPower = { tierValue: tierValue, markRarityTier: markRarityTier, rollFloor: rollFloor, applyDropFloors: applyDropFloors, riftBossLifeMul: riftBossLifeMul, riftDmgPast: riftDmgPast, riftUnlockAll: riftUnlockAll, riftOpenMax: riftOpenMax, riftFastTiers: riftFastTiers, on: on, cfg: cfg, levelPower: levelPower, rarityPower: rarityPower, rarityPowerRaw: rarityPowerRaw, utilityMul: utilityMul, budget: budget, activeStage: activeStage,
    ashenScaleDivisor: ashenScaleDivisor, twoHandMul: twoHandMul, stagePower: stagePower, stagePowerAt: stagePowerAt, stageCurve: stageCurve, itemMul: itemMul, attrMul: attrMul, vitalMul: vitalMul, actOf: actOf, mythicalAllowed: mythicalAllowed, scaleMods: scaleMods, socketMods: socketMods, num: num, tip: tip, withTip: withTip, effectMul: effectMul,
    monHp: monHp, monDmg: monDmg, dropTable: dropTable, gradeOpen: gradeOpen, dropAdj: dropAdj, campaignProgress: campaignProgress, evalCurve: evalCurve, eliteLocked: eliteLocked, epicLocked: epicLocked, epicDowngrade: epicDowngrade, epicGateList: epicGateList, dropCeiling: dropCeiling, capDropItem: capDropItem, capDropList: capDropList, skillDropLevel: skillDropLevel, riftTiers: riftTiers, riftMul: riftMul, riftMulShipped: riftMulShipped, riftMul0: riftMul0, riftCurveOn: riftCurveOn, riftExtraMul: riftExtraMul, riftMlvl: riftMlvl, diffMul: diffMul, fillAffixes: fillAffixes, addAffixes: addAffixes, rollAffix: rollAffix, scaleRolled: scaleRolled, affixMul: affixMul, rollCfg: rollCfg, rankAffixCap: rankAffixCap, ilvlAffixCap: ilvlAffixCap, affixCap: affixCap, affixCapByIlvl: affixCapByIlvl, tierOf: tierOf, _reset: function () { sets = null; } };
})(typeof window !== "undefined" ? window : self);
