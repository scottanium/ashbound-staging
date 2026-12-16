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
  function off() { try { return /(?:^|[?&])power=off(?:&|$)/.test(root.location && root.location.search || ""); } catch (e) { return false; } }
  function on() { var c = cfg(); return !!(c && c.enabled !== false && !off()); }
  function keySets() {
    if (sets) return sets;
    var c = cfg() || {}; sets = { p: {}, u: {}, a: {} };
    (c.powerStats || []).forEach(function (k) { sets.p[k] = 1; });
    (c.utilityStats || []).forEach(function (k) { sets.u[k] = 1; });
    (c.attributeStats || []).forEach(function (k) { sets.a[k] = 1; delete sets.u[k]; delete sets.p[k]; });
    return sets;
  }
  function tierOf0(item) {
    if (!item) return "common";
    if (root.ABCraft && ABCraft.displayId) { var id = ABCraft.displayId(item); if (id && (cfg().rarityPower || {})[id] != null) return id; }
    var t = item.tier || item.rarity || "common";
    return (cfg().rarityPower || {})[t] != null ? t : "epic";
  }
  /* Scott (Nov 27): only Elder runewords reach Mythical; a normal runeword counts as at most runewords.normalRankCap (Fabled) */
  var RANKS = ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"];
  function tierOf(item) {
    var t = tierOf0(item), rw = (cfg() || {}).runewords || {}, cap = rw.normalRankCap;
    if (!cap || !item || !item.runeword) return t;
    var w = (D().runewords || []).find(function (x) { return x.id === item.runeword; });
    if (w && w.elder) return t;
    return RANKS.indexOf(t) > RANKS.indexOf(cap) ? cap : t;
  }
  function levelPower(ilvl) {
    var lp = (cfg() || {}).levelPower || {}, g = lp.growth || 1, a = lp.anchorIlvl || 14, mn = lp.minPower != null ? lp.minPower : 0;
    return Math.max(mn, Math.pow(g, (ilvl || 1) - a));
  }
  /* v84w: the premium above 1.0 blends in with item level (js/ab-budget.js, data/power-budget.json base.rarityBlend) */
  function rarityPowerRaw(item) { var r = (cfg() || {}).rarityPower || {}, v = r[tierOf(item)]; return v != null ? v : 1; }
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
  function round(orig, v) { return Math.abs(orig - Math.round(orig)) < 1e-9 ? Math.round(v) : Math.round(v * 10) / 10; }
  function mulFor(item, key, P, U) {
    var s = keySets();
    if (s.a[key]) return attrMul(item);
    if (s.p[key]) return P;
    if (s.u[key]) return U;
    return 1;
  }
  /* scaled copy of a mod bag ({enhancedDamage: 40, fireDamage: [5, 12], skills: {...}}) for this item */
  /* sys (optional): "gems" or "runewords" -> the power-budget clamp for that system on this item (js/ab-budget.js sysMul) */
  function scaleMods(item, mods, sys) {
    if (!mods || !on() || !item) return mods;
    var P = itemMul(item), U = utilityMul(item), F = sys && root.ABBudget ? ABBudget.sysMul(item, sys) : 1;
    if (P === 1 && U === 1 && F === 1 && attrMul(item) === 1) return mods;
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
    var T = coreTune(); if (T.damageModel !== "core") return scaleMods(item, mods, sys);
    if (!mods || !on() || !item) return mods;
    var e = T.coreSocketLevelExp == null ? 1 : T.coreSocketLevelExp, k = T.coreSocketMul == null ? 1 : T.coreSocketMul;
    var P = Math.pow(levelPower(item.ilvl || 1), e) * k, U = utilityMul(item), o = {};
    for (var key in mods) {
      var v = mods[key];
      if (key === "skills" || key === "allSkills" || key === "treeSkills") { o[key] = v; continue; }
      var m = mulFor(item, key, P, U);
      if (typeof v === "number") o[key] = m === 1 ? v : round(v, v * m);
      else if (Array.isArray(v)) o[key] = v.map(function (x) { return typeof x === "number" && m !== 1 ? round(x, x * m) : x; });
      else o[key] = v;
    }
    return o;
  }
  /* v88h: 2H base weapon damage premium (data/power.json budget.twoHandDmgMul). Item power / stage / budget still match 1H. */
  function twoHandMul(item) {
    if (!item || item.slot !== "weapon" || (item.hands || 1) !== 2) return 1;
    var m = ((cfg() || {}).budget || {}).twoHandDmgMul; var T = coreTune(); if (T.damageModel === "core" && T.coreTwoHandMul > 0) m = T.coreTwoHandMul; return m > 0 ? m : 1;
  }
  /* one number of a power stat on this item ("dmg" for weapon damage, "defense") */
  function num(item, key, v) {
    if (!on() || !item || typeof v !== "number") return v;
    var m = keySets().a[key] ? attrMul(item) : (key === "dmg" || keySets().p[key] ? itemMul(item) : (keySets().u[key] ? utilityMul(item) : 1));
    if (key === "dmg") m *= twoHandMul(item);
    return m === 1 ? v : round(v, v * m);
  }
  /* tooltip context: abItemTextHtml sets the item it is drawing; Hn and socket lines scale through it */
  var tipItem = null;
  function tip(mods, sys) { return tipItem ? scaleMods(tipItem, mods, sys) : mods; }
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
  var TOP = { epic: 1, legendary: 1, fabled: 1, mythical: 1 };
  /* Scott Nov 27 10:45 PM: campaign = mostly Elite/Epic + a rare Legendary; Legendary+ scale with rift tier and difficulty.
     p is the table chance for grade g (base + MF + bump). ctx = game state (world.kind/riftTier, player.progress.difficulty). */
  function dropAdj(T, g, p, mlvl, opts, ctx) {
    if (!on() || !TOP[g]) return p;
    var d = (cfg() || {}).drops || {}, w = ctx && ctx.world, diff = (ctx && ctx.player && ctx.player.progress && ctx.player.progress.difficulty) || "normal";
    var dm = (d.difficulty || {})[diff] || {}, dmul = dm[g] != null ? dm[g] : 1, mf = ((ctx && ctx.sheet && ctx.sheet.mf) || 0) / 100;
    opts = opts || {};
    if (w && (w.kind === "rift" || w.id === "rift") && d.rift) {
      var r = d.rift, T0 = w.riftTier || 1, pr;
      if (g === "epic") { pr = (r.epicBase || 0) + (r.epicPerTier || 0) * T0; if (r.epicMax > 0) pr = Math.min(pr, r.epicMax); } /* v93o epicMax */
      else pr = Math.min((r.max || {})[g] || 1, ((r.per || {})[g] || 0) * Math.max(0, T0 - ((r.from || {})[g] || 1) + 1));
      pr *= 1 + (r.magicFindMul == null ? 1 : r.magicFindMul) * mf;
      if (opts.boss) pr *= r.bossMul || 1; else if (opts.elite || opts.champion) pr *= r.packMul || 1;
      return Math.max(0, pr * dmul);
    }
    var mn = (d.minMlvl || {})[g];
    if (g === "fabled" && dm.fabledCampaign && (mlvl || 0) >= (dm.fabledCampaignMinMlvl || 0)) return dm.fabledCampaign * (opts.boss ? 5 : 1);
    if (mn != null && (mlvl || 0) < mn) return 0;
    var rp = (d.ramp || {})[g];
    if (rp) { var f = Math.max(0, Math.min(1, ((mlvl || 0) - rp[0]) / Math.max(1, rp[1] - rp[0]))); p *= 0.25 + 0.75 * f; }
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
  function riftMul(T, kind, rank) {
    if (!on()) return 1;
    var c = eg().riftCurve, k0 = (c && c.keepTo) || 30, t = Math.max(1, Math.round(T || 1));
    if (riftCurveOn() && t > k0) {
      var rk = rank === "boss" ? "boss" : "pack", m = riftMul0(k0, kind, rank), i;
      for (i = k0 + 1; i <= t; i++) { var s = riftCurveSeg(i), g = s && s[kind === "dmg" ? "dmg" : "hp"]; m *= (g && g[rk]) || 1; }
      return m;
    }
    return riftMul0(t, kind, rank);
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
    var c = eg().riftBossLife; if (!on() || !c || c.enabled === false || !def || (T || 0) < (c.fromTier || 13)) return 1;
    var B = (D().monsters && D().monsters.bosses) || D().bosses || {}, ref = null;
    for (var k in B) if (B[k] && B[k].id === c.ref) ref = B[k];
    if (!ref) return 1;
    var L = mlvl || 1, mine = (def.hp || 0) + (def.hpLvl || 0) * L, want = (ref.hp || 0) + (ref.hpLvl || 0) * L;
    return mine > 0 && want > 0 ? want / mine : 1;
  }
  function riftMlvl(T) { var r = eg().riftMlvl || {}; return Math.min(r.max || 999, (r.base == null ? 32 : r.base) + (r.perTier == null ? 3 : r.perTier) * Math.max(1, T || 1)); }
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
  function rollAffix(row, rng) {
    var c = rollCfg();
    if (!row || !c.on || row.roll != null) return row;
    rng = rng || Math.random;
    var r = Math.round((c.min + (c.max - c.min) * rng()) * 1000) / 1000;
    row.roll = r;
    row.mods = scaleRolled(row.mods, r);
    return row;
  }
  /* v86: the multiplier a hone recompute must use so the roll is kept */
  function affixMul(a) { return ((a && a.honeMul) || 1) * ((a && a.roll) || 1); }
  /* add up to n legal affixes (level <= ilvl, slot match, one per group). Never removes existing ones. */
  function addAffixes(item, n, rng) {
    if (!item || !Array.isArray(item.affixes) || !(n > 0)) return [];
    if (item.classWeapon) return []; /* v89f: class weapons never get random affixes */
    rng = rng || Math.random;
    var pre = D().prefixes || [], suf = D().suffixes || [], used = {}, added = [], cap = affixCap(item) || 99;
    item.affixes.forEach(function (a) { var d = pre.concat(suf).find(function (x) { return x.id === a.id; }); used[(d && d.group) || a.group || a.id] = 1; });
    var guard = 0, want = item.affixes.length + n;
    if (cap) want = Math.min(want, cap);
    while (item.affixes.length < want && guard++ < 20) {
      var np = item.affixes.filter(function (a) { return a.prefix; }).length, ns = item.affixes.length - np;
      var first = np <= ns ? pre : suf, second = first === pre ? suf : pre, picked = null, isPre = first === pre;
      [first, second].some(function (pool, j) {
        if (j === 1 && root.ABAffix && ABAffix.sideRoom && !ABAffix.sideRoom(item, pool === pre, want)) return false; /* v87 prefix/suffix split */
        var e = pool.filter(function (a) { return (a.level || 1) <= (item.ilvl || 1) && !used[a.group] && a.slots && (a.slots.indexOf(item.slot) >= 0 || a.slots.indexOf(item.kind) >= 0); });
        if (!e.length) return false;
        picked = root.ABAffix && ABAffix.pick ? ABAffix.pick(e, item, rng) : e[Math.floor(rng() * e.length)]; isPre = (j === 0) === (first === pre); return true; /* v87 weighted group pick */
      });
      if (!picked) break;
      used[picked.group] = 1;
      var row = { id: picked.id, name: picked.name, mods: picked.mods, prefix: isPre, level: picked.level || 1, tier: picked.tier || (root.ABLeData && ABLeData.tierForLevel ? ABLeData.tierForLevel(picked.level) : 1) };
      rollAffix(row, rng);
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
  root.ABPower = { riftBossLifeMul: riftBossLifeMul, riftDmgPast: riftDmgPast, riftUnlockAll: riftUnlockAll, riftOpenMax: riftOpenMax, riftFastTiers: riftFastTiers, on: on, cfg: cfg, levelPower: levelPower, rarityPower: rarityPower, rarityPowerRaw: rarityPowerRaw, utilityMul: utilityMul, budget: budget, activeStage: activeStage,
    ashenScaleDivisor: ashenScaleDivisor, twoHandMul: twoHandMul, stagePower: stagePower, stagePowerAt: stagePowerAt, stageCurve: stageCurve, itemMul: itemMul, attrMul: attrMul, scaleMods: scaleMods, socketMods: socketMods, num: num, tip: tip, withTip: withTip, effectMul: effectMul,
    monHp: monHp, monDmg: monDmg, dropTable: dropTable, gradeOpen: gradeOpen, dropAdj: dropAdj, riftTiers: riftTiers, riftMul: riftMul, riftMul0: riftMul0, riftCurveOn: riftCurveOn, riftExtraMul: riftExtraMul, riftMlvl: riftMlvl, diffMul: diffMul, fillAffixes: fillAffixes, addAffixes: addAffixes, rollAffix: rollAffix, scaleRolled: scaleRolled, affixMul: affixMul, rollCfg: rollCfg, rankAffixCap: rankAffixCap, ilvlAffixCap: ilvlAffixCap, affixCap: affixCap, affixCapByIlvl: affixCapByIlvl, tierOf: tierOf, _reset: function () { sets = null; } };
})(typeof window !== "undefined" ? window : self);
