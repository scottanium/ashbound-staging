/* v84q Bench crafting (power-notes/DESIGN.md 2c). Numbers and names: data/power.json "crafting". Bench tabs "Forge" and "Salvage".
   Forge on one item: Hone (affix -> next tier of its group), Reforge (reroll one affix), Imbue (add an affix up to the rank's count),
   Rank Up (Rank Stone + gold, chance; a miss keeps the item), Punch / Seal a socket, Reroll a unique's range (js/ab-uroll.js).
   Every forge action except Rank Up spends Temper (data/ui.json leui.temperSpend; labels in data/items.json temper); at 0 it is Spent.
   Rank Up costs no Temper, adds Temper on a hit, and grants a free affix for each newly opened slot. v94c N-UniqueSetTemper:
   uniques and set pieces have Temper too (same by-rank table); their Hone / Reforge / Punch / Seal / Swap element / range reroll spend it. Salvage turns bag gear into Ember Dust / Cinder Glass / Ichor Shards (runes come back).
   v88n: Salvage all uses one Below-rarity dropdown and one confirm (count + materials). Protections and charm dust yields live in data/salvage-protect.json. Bag charms are salvageable. Worn, Keep, Ashen, sets, class weapons, socketed/runeword, stash, pouch, and the consume slot are never touched.
   Crafting XP from every Bench action raises player.craftingLevel (gates Hone T6/T7, Rank Up to Fabled/Mythical, Awaken 4-5).
   Materials go to the wallet player.craftMats (js/ab-awaken.js). Rank Stones / Dust / Glass drop from kills (crafting.matDrops). */
(function (root) {
  "use strict";
  var sel = null, bound = false, cssDone = false, pendAll = null;
  function D() { return root.ASHBOUND_DATA || {}; }
  function C() { return ((D().power || {}).crafting) || {}; }
  function on() { return !!(root.ABPower && ABPower.on() && (D().power || {}).crafting && root.ABAwaken); }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }
  function W() { return root.ABAwaken; }
  function ranks() {
    var table = D().rarityTable || D().rarity || {}, raw = table.ranks || [];
    var ids = raw.map(function (x) { return typeof x === "string" ? x : x && x.id; }).filter(Boolean);
    if (raw.length && raw[0] && raw[0].rank != null) {
      ids = raw.slice().sort(function (a, b) { return (a.rank || 0) - (b.rank || 0); }).map(function (x) { return x.id; }).filter(Boolean);
    }
    if (ids.length) return ids;
    return C().ranks || ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"];
  }
  function rankName(r) { var d = root.ABCraft && ABCraft.rarityDef ? ABCraft.rarityDef(r) : null; return (d && (d.label || d.name)) || (r ? r[0].toUpperCase() + r.slice(1) : ""); }
  function isUniq(it) { return !!(it && (it.rarity === "unique" || it.uniqueId)); }
  function isSet(it) { return !!(it && (it.rarity === "set" || it.setId)); }
  function isGear(it) { return !!(it && it.slot && it.baseId && !it.matId && !it.charm && ["rune", "gem", "currency", "potion", "charm"].indexOf(it.rarity) < 0 && ["rune", "gem", "potion", "mat", "charm"].indexOf(it.kind) < 0); }
  function isNormal(it) { return isGear(it) && !isUniq(it) && !isSet(it) && Array.isArray(it.affixes); }
  function isCharm(it) { return !!(it && (it.charm || it.rarity === "charm" || it.kind === "charm")); }
  /* v93x TTPC-243 (Scott t1738u-t1742u): sockets on uniques, sets and jewelry (gems and single runes; runewords stay on normal
     weapons/armor, js/ab-socket.js wordHost). Caps: data/power.json crafting.sockets.caps. Reforge / Hone open on the ROLLED lines
     (item.affixes) of uniques and sets (crafting.famAffixForge); fixed lines (fixedMods, effects, set bonuses) stay locked. */
  function SK() { return C().sockets || {}; }
  function SKT(k, d) { return (SK().text || {})[k] || d; }
  function jewelSlots() { return SK().jewelrySlots || ["ring", "amulet"]; }
  function isJewel(it) { return !!(it && (it.jewelry || jewelSlots().indexOf(it.slot) >= 0)); }
  /* v94a TTPC-111: Mythical items (unique/ashen/normal) cap at 0-1 sockets so capstones cannot stack 2+ rune runewords. */
  function isMythical(it) {
    if (!it) return false;
    var d = root.ABCraft && ABCraft.displayId ? ABCraft.displayId(it) : null;
    return d === "mythical" || it.tier === "mythical" || it.rarity === "mythical";
  }
  function isTwin(it) { return !!(it && (it.twinRuneword || it.uniqueId === "ashen_twinrune_crown")); }
  function maxSockets(it) {
    if (!isGear(it)) return 0;
    if (isTwin(it)) return 4;
    var cp = SK().caps || {};
    if (isJewel(it)) return ((cp.jewelry || {})[it.slot] | 0);
    var b = baseMaxSockets(it);
    /* v94c N-MythicalRunewordSockets (Scott t2045u-t2047u): no 1-socket Mythical cap; Mythicals use the same caps as their kind (unique/set caps, else base maxSockets; jewelry stays 1). */
    if (isUniq(it) || isSet(it)) return Math.min(b, ((cp.uniqueSet || {})[it.slot] | 0));
    return b;
  }
  function famForge() { var f = C().famAffixForge || {}; return f.enabled === false ? null : f; }
  function FFT(k, d) { return ((famForge() || {}).text || {})[k] || d; }
  function affixForgeable(it) { return isNormal(it) || (isFam(it) && !!famForge() && Array.isArray(it.affixes) && !isClassWeaponIt(it)); }
  function famCap(it) { var f = famForge() || {}, sl = f.budgetSlack == null ? 0.15 : f.budgetSlack; return Math.round(famBudget(famRank(it)) * (1 + sl) * 100) / 100; }
  function famFits(it, idx, a) { var cp = JSON.parse(JSON.stringify(it)); cp.affixes[idx] = a; return famScore(cp) <= famCap(it) + 1e-9; }
  function temperOn() { var u = (D().ui || {}).leui || {}; return u.temperSpend === true; }
  function tcost(k) { return (C().temperCost || {})[k] || 0; }
  function temperGear(it) { return isNormal(it) || isFam(it); } /* v94c N-UniqueSetTemper: uniques / sets spend Temper too */
  function temperOk(it, k) { if (!temperOn() || !temperGear(it)) return true; var t = it.temper == null ? Infinity : it.temper; return t >= tcost(k); }
  function spendTemper(it, k) { if (!temperOn() || !temperGear(it) || it.temper == null) return; it.temper = Math.max(0, (it.temper | 0) - tcost(k)); }
  function tfmt(template, vars) {
    return String(template || "").replace(/\{(\w+)\}/g, function (_, k) { return vars && vars[k] != null ? String(vars[k]) : ""; });
  }
  function temperRefusal(it, k) {
    var c = (D().temper || {}), need = tcost(k), left = it && it.temper != null ? (it.temper | 0) : 0;
    if (left <= 0) return c.none || "No Temper left.";
    return tfmt(c.need || "Needs {need} Temper ({left} left).", { need: need, left: left });
  }
  function rng() { return (root.ABForge && ABForge._rng) || Math.random; }
  function recalc() { if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc(); var s = S(); if (s && s.ui) s.ui.rev++; if (s) s.pendingSave = true; }
  /* ---------- crafting level ---------- */
  function lvlTable() { return (C().level || {}).xpToLevel || [0, 0, 30, 80, 160, 280, 450, 700, 1000, 1400, 1900]; }
  function levelFor(xp) { var t = lvlTable(), mx = (C().level || {}).max || t.length - 1, l = 1; for (var i = 1; i <= mx && i < t.length; i++) if (xp >= t[i]) l = i; return l; }
  function craftLevel(p) { return Math.max((p && p.craftingLevel) || 1, levelFor((p && p.craftXp) || 0)); }
  function addXp(p, n) {
    if (!p || !n) return;
    var before = craftLevel(p); p.craftXp = (p.craftXp || 0) + n; var after = craftLevel(p);
    if (after > (p.craftingLevel || 1)) p.craftingLevel = after;
    var s = S(); if (after > before && s) s.toasts.push({ text: "Crafting level " + after + ".", t: 3, kind: "good" });
  }
  /* ---------- affix pools ---------- */
  function pools() { return { pre: D().prefixes || [], suf: D().suffixes || [] }; }
  function defOf(a) { var p = pools(); return p.pre.concat(p.suf).find(function (x) { return x.id === a.id; }) || null; }
  function fits(it, d) { if (root.ABAffix && ABAffix.allowed) return ABAffix.allowed(d, it); /* v94a: retired flat +Focus and physical lines excluded on caster weapons / foci */ return d.slots && (d.slots.indexOf(it.slot) >= 0 || d.slots.indexOf(it.kind) >= 0); }
  function tierFor(d) { return d.tier || (root.ABLeData && ABLeData.tierForLevel ? ABLeData.tierForLevel(d.level || 1) : 1); }
  function mkAffix(d, isPre, keepRoll, item) { var a = { id: d.id, name: d.name, mods: d.mods, prefix: isPre, level: d.level || 1, tier: tierFor(d) }; if (keepRoll > 0 && root.ABPower && ABPower.scaleRolled) { a.roll = keepRoll; a.mods = ABPower.scaleRolled(d.mods, keepRoll); return a; } return root.ABPower && ABPower.rollAffix ? ABPower.rollAffix(a, null, item) : a; } // v86: new affixes roll their value (data/items.json affixRoll)
  function groupsUsed(it, except) { var u = {}; (it.affixes || []).forEach(function (a, i) { if (i === except) return; var d = defOf(a); u[(d && d.group) || a.group || a.id] = 1; }); return u; }
  function affixSlots(it) { return (root.ABAffix && ABAffix.affixSlotsUsed) ? ABAffix.affixSlotsUsed(it) : (it.affixes || []).length; }
  function isEchoItem(it) { if (!it) return false; if (it.allowDupes) return true; var ud = isUniq(it) ? uDef(it) : null; return !!(ud && ud.allowDupes); }
  /* Hone: if the affix's group has a bigger entry the item's level allows, swap to it; else step the affix's tier +1 and grow its
     numbers by hone.stepPct of the pool values per step (up to T7 and the item level's tier). */
  function ilvlTier(it) { return root.ABLeData && ABLeData.tierForLevel ? ABLeData.tierForLevel(it.ilvl || 1) : 7; }
  function scaleBag(m, k) { var o = {}; for (var q in m) { var v = m[q]; o[q] = (q === "skills" || q === "treeSkills") ? v : Array.isArray(v) ? v.map(function (x) { return Math.round(x * k); }) : (typeof v === "number" ? Math.round(v * k * 10) / 10 : v); } return o; }
  function honeTarget(it, idx) {
    var a = (it.affixes || [])[idx], d = a && defOf(a); if (!d) return null;
    if (swAffixHone(a)) {
      var swCur = a.tier || tierFor(d), sr = a.damageSwap, sd = sr.original && defOf({ id: sr.original.id });
      if (sd) {
        var sp = a.prefix ? pools().pre : pools().suf;
        var sc = sp.filter(function (x) { return x.group === sd.group && (x.level || 1) > (sd.level || 1) && (x.level || 1) <= (it.ilvl || 1) && (fits(it, x) || (sd.excludeKinds && x.slots && x.slots.indexOf(it.slot) >= 0 && sd.excludeKinds.indexOf(it.kind) >= 0)) && tierFor(x) > swCur; })
          .sort(function (x, y) { return (x.level || 1) - (y.level || 1); });
        if (sc[0]) {
          var showDef = a.damageSwap.currentKey === sr.sourceKey ? sc[0] : (sp.filter(function (x) { return x.mods && x.mods[sr.currentKey]; }).sort(function (x, y) { return Math.abs((x.tier || 1) - tierFor(sc[0])) - Math.abs((y.tier || 1) - tierFor(sc[0])); })[0]);
          return { tier: tierFor(sc[0]), def: d, name: showDef ? showDef.name : a.name, damageSwap: true, sourceUpgrade: sc[0], showDef: showDef || null };
        }
      }
      return swCur >= 7 ? null : { tier: swCur + 1, def: d, name: a.name, damageSwap: true };
    }
    var pool = a.prefix ? pools().pre : pools().suf, cur = a.tier || tierFor(d);
    var c = pool.filter(function (x) { return x.group === d.group && (x.level || 1) > (d.level || 1) && (x.level || 1) <= (it.ilvl || 1) && fits(it, x); }).sort(function (x, y) { return (x.level || 1) - (y.level || 1); });
    if (c[0] && tierFor(c[0]) > cur) return { swap: c[0], tier: tierFor(c[0]), name: c[0].name };
    if (cur >= 7) return null;
    return { tier: cur + 1, def: d, name: a.name };
  }
  function honeCost(t) { var h = C().hone || {}; return t.tier >= (h.highFromTier || 4) ? (h.cost || {}).high : (h.cost || {}).low; }
  function canHone(p, it, idx) {
    if (!affixForgeable(it) || !(it.affixes || [])[idx]) return { ok: false, reason: FFT("honeOnly", "Only rolled lines can be honed.") };
    var t = honeTarget(it, idx); if (!t) return { ok: false, reason: "Already T7." };
    if (t.tier > ilvlTier(it)) return { ok: false, reason: "T" + t.tier + " needs a higher item level.", to: t };
    var need = ((C().hone || {}).craftLevelForTier || {})[String(t.tier)]; if (need && craftLevel(p) < need) return { ok: false, reason: "T" + t.tier + " needs crafting level " + need + ".", to: t };
    /* v94c N-RemoveFamLineBudgetCap (Scott t2055u/t2057u): Uniques / Set pieces spend Temper like normal gear, so the old 'Line budget full' (famFits / famCap) Hone block is gone; Temper, item level and crafting level are the only limits. */
    if (!t.swap && root.ABBudget) { var hr = ABBudget.honeRoom(it, idx); if (!hr.ok) return { ok: false, reason: hr.reason, to: t, budget: hr }; } /* v84w power budget (data/power-budget.json systemShares.hone) */
    if (!temperOk(it, "hone")) return { ok: false, reason: temperRefusal(it, "hone"), to: t };
    var cost = honeCost(t); if (!W().canPay(p, cost)) return { ok: false, reason: "Missing materials.", cost: cost, to: t };
    return { ok: true, cost: cost, to: t };
  }
  /* v88k TTPC-108: tier upgrades on high ranks are a gamble (data/power.json crafting.hone.rng). chance[rank][targetTier] is the hit
     chance (missing = certain); a miss spends the mats and the Temper and leaves the affix as it was. A hit grows the numbers by a
     rolled step between stepMin and stepPct instead of the flat stepPct. Ranks not listed keep the old certain hone. */
  function honeRng() { return (C().hone || {}).rng || {}; }
  function honeChance(it, t) {
    var r = honeRng(); if (r.enabled === false || !t) return 1;
    var tb = (r.chance || {})[it && it.tier] || null; if (!tb) return 1;
    var v = tb[String(t.tier)]; return v == null ? 1 : Math.max(0, Math.min(1, v));
  }
  /* r413 N-FlatTierLifeScaling: hone steps by stat kind (data/power.json crafting.hone.stepByStat). */
  var HONE_STEP_V = 4132;
  function statKind(k, sb) {
    if ((sb.lifeStats || []).indexOf(k) >= 0) return "life";
    if ((sb.flatStats || []).indexOf(k) >= 0) return "flat";
    return "capped";
  }
  function honeKind(a) {
    var sb = (C().hone || {}).stepByStat; if (!sb || !a) return "capped";
    var keys = Object.keys(a.mods || {});
    if (a.damageSwap && a.damageSwap.currentKey) keys = [a.damageSwap.currentKey];
    if (!keys.length) return "capped";
    var kinds = keys.map(function (k) { return statKind(k, sb); });
    if (kinds.every(function (k) { return k === "life"; })) return "life";
    if (kinds.every(function (k) { return k === "life" || k === "flat"; })) return "flat";
    return "capped"; /* default: percentages and every unlisted stat */
  }
  function honeStepFactor(a) {
    var sb = (C().hone || {}).stepByStat; if (!sb) return 1;
    var f = sb[honeKind(a)]; return f > 0 ? +f : 1;
  }
  function honeRanked(it) {
    var r = honeRng(); return !!(r.enabled !== false && r.stepMin != null && (r.chance || {})[it && it.tier]);
  }
  function honeRange(a, ranked) {
    var h = C().hone || {}, sb = h.stepByStat || {}, base = h.stepPct == null ? 0.15 : h.stepPct, f = honeStepFactor(a), r = honeRng();
    var hi = Math.round(base * f * 1000) / 1000;
    if (!ranked) return { lo: hi, hi: hi };
    var kind = honeKind(a);
    var lo = (kind === "life" || kind === "flat") && sb.randomFloor != null ? hi * sb.randomFloor : r.stepMin * f;
    return { lo: Math.min(hi, lo), hi: hi };
  }
  function honeStep(it, a) {
    var ranked = honeRanked(it), range = honeRange(a, ranked);
    if (!ranked) return range.hi;
    return Math.round((range.lo + (range.hi - range.lo) * rng()()) * 1000) / 1000;
  }
  function honeScale(m, k) {
    if (!m || typeof m !== "object") return m;
    var o = {};
    for (var q in m) {
      var v = m[q];
      if (q === "skills" || q === "treeSkills") { o[q] = v; continue; }
      if (Array.isArray(v)) o[q] = v.map(function (x) {
        if (typeof x !== "number") return x;
        var y = x * k;
        return Math.round(x) === x ? Math.round(y) : Math.round(y * 10) / 10;
      });
      else if (typeof v === "number") o[q] = Math.round(v * k * 10) / 10;
      else o[q] = v;
    }
    return o;
  }
  /* The hone budget counts the growth a line would have had under the original 15% steps. */
  function honeBudgetBonus(a) {
    if (!a || !(a.honeMul > 1)) return 0;
    var bonus = a.honeMul - 1;
    if (typeof a.honeBudgetBonus === "number" && isFinite(a.honeBudgetBonus)) return Math.max(0, Math.min(bonus, a.honeBudgetBonus));
    if (a.honeStepV !== HONE_STEP_V) return bonus;
    return bonus / honeStepFactor(a);
  }
  function firstRoundFactor(a) {
    var keys = Object.keys(a.mods || {});
    if (a.damageSwap && a.damageSwap.currentKey) return 1;
    var keep = ["poisonDamage", "minionDamagePercent"];
    var cap = ["attackSpeed", "castSpeed", "critChance", "critDamage", "cooldownReduction", "fireResist", "coldResist", "lightningResist", "poisonResist", "allResist", "moveSpeed", "blockChance", "damageReduction", "physicalDamageReduction", "areaOfEffect", "magicFind", "dotDamagePercent", "enhancedDamage", "elementalDamagePercent"];
    if (keys.some(function (k) { return keep.indexOf(k) >= 0; })) return 1;
    if (keys.length && keys.every(function (k) { return cap.indexOf(k) >= 0; })) return 1.2;
    return 1.667;
  }
  /* Saved hones are migrated once. Scale the values actually saved, preserving merged, converted and otherwise altered lines. */
  function rescaleHoneSteps(it) {
    if (!it || !Array.isArray(it.affixes) || it.charm || !(C().hone || {}).stepByStat) return false;
    var changed = false, h = C().hone, r = honeRng(), ranked = honeRanked(it);
    it.affixes.forEach(function (a) {
      if (!a || a.honeStepV === HONE_STEP_V) return;
      var prev = a.honeStepV === 413 ? firstRoundFactor(a) : 1;
      var kind = honeKind(a), f = honeStepFactor(a), range = honeRange(a, ranked);
      function migrate(line) {
        if (!line || !(line.honeMul > 1)) return 1;
        var old = line.honeMul, bonus = old - 1, original = bonus / prev, next;
        var n = +line.honed || +a.honed || 0;
        if (ranked && (kind === "life" || kind === "flat") && n > 0) {
          var base = h.stepPct == null ? 0.15 : h.stepPct;
          var avg = original / n;
          var pos = base > r.stepMin ? (avg - r.stepMin) / (base - r.stepMin) : 1;
          pos = Math.max(0, Math.min(1, pos));
          next = 1 + n * (range.lo + (range.hi - range.lo) * pos);
        } else next = 1 + original * f;
        next = Math.max(old, Math.round(next * 1000) / 1000);
        var ratio = next / old;
        line.honeMul = next;
        if (ratio !== 1 && line.mods) line.mods = honeScale(line.mods, ratio);
        line.honeBudgetBonus = Math.round(Math.min(next - 1, original) * 1000) / 1000;
        changed = true;
        return ratio;
      }
      var shared = a.overBudget && a.overBudget.mods && a.overBudget.mods === a.mods;
      var ratio = migrate(a);
      if (ratio !== 1) {
        if (a.damageSwap) {
          if (a.rolled && Array.isArray(a.rolled[a.damageSwap.currentKey]) && a.mods && Array.isArray(a.mods[a.damageSwap.currentKey])) {
            a.rolled = Object.assign({}, a.rolled);
            a.rolled[a.damageSwap.currentKey] = a.mods[a.damageSwap.currentKey].slice();
          }
          var sw = a.damageSwap = swCopy(a.damageSwap);
          ["source", "storedSource", "current"].forEach(function (k) {
            if (Array.isArray(sw[k])) sw[k] = sw[k].map(function (x) { return typeof x === "number" ? Math.round(x * ratio * 10) / 10 : x; });
          });
          if (a.mods && Array.isArray(a.mods[sw.currentKey])) sw.current = a.mods[sw.currentKey].slice();
          sw.modified = true;
        }
      }
      if (a.overBudget) {
        if (shared) a.overBudget.mods = a.overBudget.mods && Object.assign({}, a.overBudget.mods);
        migrate(a.overBudget);
      }
      a.honeStepV = HONE_STEP_V;
    });
    return changed;
  }
  function recordHoneBudget(it, a, beforeBonus, st) {
    var h = C().hone || {}, base = h.stepPct == null ? 0.15 : h.stepPct, r = honeRng(), ranked = honeRanked(it), range = honeRange(a, ranked), eq;
    if (ranked && range.hi > range.lo) {
      var pos = Math.max(0, Math.min(1, (st - range.lo) / (range.hi - range.lo)));
      eq = r.stepMin + (base - r.stepMin) * pos;
    } else eq = base;
    a.honeBudgetBonus = Math.round((beforeBonus + Math.min(st, eq)) * 1000) / 1000;
    a.honeStepV = HONE_STEP_V;
  }
  function hone(p, it, idx) {
    var c = canHone(p, it, idx); if (!c.ok) return c;
    W().pay(p, c.cost); spendTemper(it, "hone");
    var old = it.affixes[idx], t = c.to, chance = honeChance(it, t);
    if (chance < 1 && rng()() >= chance) {
      addXp(p, (C().hone || {}).xp || 4); recalc();
      var rs = honeRng().strings || {};
      return { ok: true, miss: true, chance: chance, toast: tfmt(rs.miss || "The hone slipped. {name} stays T{tier}.", { name: old.name || "Affix", tier: old.tier || tierFor(defOf(old) || old) }), kind: "bad" };
    }
    if (old.honeStepV !== HONE_STEP_V && (C().hone || {}).stepByStat) {
      /* An item created or imported since the last load: migrate just this line before adding a new step. */
      rescaleHoneSteps({ tier: it.tier, affixes: [old] });
    }
    var beforeBudget = honeBudgetBonus(old);
    if (t.damageSwap) {
      var swSt = t.sourceUpgrade ? 0 : honeStep(it, old);
      swHoneAffix(old, t.tier, swSt, t);
      if (t.sourceUpgrade) delete old.honeBudgetBonus; else recordHoneBudget(it, old, beforeBudget, swSt);
      old.honeStepV = HONE_STEP_V;
      if (t.sourceUpgrade) it.reqLevel = Math.max(it.reqLevel || 1, t.sourceUpgrade.level || 1);
    }
    else if (t.swap) { var sw = mkAffix(t.swap, old.prefix, old.roll || 1); if (old.doubleSlot) { sw.doubleSlot = true; sw.slotCost = old.slotCost || 2; sw.doubleSlotMul = old.doubleSlotMul || 1.85; sw.doubleSlotTag = old.doubleSlotTag || "2\u00d7"; if (root.ABAffix && ABAffix.scaleHeavyMods) sw.mods = ABAffix.scaleHeavyMods(t.swap.mods, sw.doubleSlotMul, old.roll || 1); } it.affixes[idx] = (root.ABTree && ABTree.freshSkillAffix ? ABTree.freshSkillAffix(it, sw) : sw); /* v86: a hone keeps the affix's roll */ it.reqLevel = Math.max(it.reqLevel || 1, t.swap.level || 1); }
    else { var n = (old.honed || 0) + 1, st = honeStep(it, old); recordHoneBudget(it, old, beforeBudget, st); old.honed = n; old.honeMul = Math.round(((old.honeMul || 1) + st) * 1000) / 1000; old.tier = t.tier; old.mods = (old.doubleSlot && root.ABAffix && ABAffix.scaleHeavyMods) ? ABAffix.scaleHeavyMods(t.def.mods, old.honeMul * (old.doubleSlotMul || 1), old.roll || 1) : scaleBag(t.def.mods, old.honeMul * (old.roll || 1)); }
    addXp(p, (C().hone || {}).xp || 4); recalc();
    return { ok: true, chance: chance, toast: (old.name || "Affix") + " honed to T" + t.tier + (t.swap ? " (" + t.swap.name + ")" : "") + "." };
  }
  function reforgePool0(it, idx, ignoreUsed) {
    var a = it.affixes[idx], echo = isEchoItem(it), used = echo ? {} : groupsUsed(it, idx), pool = a.prefix ? pools().pre : pools().suf;
    var fdR = !echo && (it.affixes || []).some(function (x, i) { return i !== idx && x && x.mods && typeof x.mods.defense === "number"; }); /* TTPC-307: no second flat Defense affix */
    var fk = {}; if (!isNormal(it) && !echo) { var fm = it.fixedMods || {}; for (var q in fm) fk[q] = 1; } /* v93x: never a stat a unique / set already has as a fixed line (unless allowDupes Echo item) */
    return pool.filter(function (x) { if ((!echo && x.id === a.id) || (x.level || 1) > (it.ilvl || 1) || (!ignoreUsed && (used[x.group] || (fdR && x.mods && typeof x.mods.defense === "number"))) || !fits(it, x)) return false; for (var k in x.mods || {}) if (fk[k]) return false; return true; });
  }
  function reforgePool(it, idx) { return reforgePool0(it, idx, false); }
  function canReforge(p, it, idx) {
    if (!affixForgeable(it) || !(it.affixes || [])[idx]) return { ok: false, reason: FFT("reforgeOnly", "Only rolled lines can be reforged.") };
    if (!reforgePool(it, idx).length) return { ok: false, reason: "Nothing else can roll there." };
    if (!temperOk(it, "reforge")) return { ok: false, reason: temperRefusal(it, "reforge") };
    var cost = (C().reforge || {}).cost || {}; if (!W().canPay(p, cost)) return { ok: false, reason: "Missing materials.", cost: cost };
    return { ok: true, cost: cost };
  }
  function reforge(p, it, idx) {
    var c = canReforge(p, it, idx); if (!c.ok) return c;
    var l = reforgePool(it, idx), d = l[Math.floor(rng()() * l.length)], old = it.affixes[idx], na = null;
    /* v94c N-RemoveFamLineBudgetCap (Scott t2055u/t2057u): Uniques / Set pieces reforge like normal gear: one roll at full normal affix values, no famCap re-roll loop or trimming. */
    var rep = na || mkAffix(d, old.prefix, 0, it); if (old.doubleSlot) { rep.doubleSlot = true; rep.slotCost = old.slotCost || 2; rep.doubleSlotMul = old.doubleSlotMul || 1.85; rep.doubleSlotTag = old.doubleSlotTag || "2\u00d7"; if (root.ABAffix && ABAffix.scaleHeavyMods) rep.mods = ABAffix.scaleHeavyMods(d.mods, rep.doubleSlotMul, rep.roll || 1); } W().pay(p, c.cost); spendTemper(it, "reforge"); it.affixes[idx] = (root.ABTree && ABTree.freshSkillAffix ? ABTree.freshSkillAffix(it, rep) : rep); it.reqLevel = Math.max(it.reqLevel || 1, d.level || 1);
    addXp(p, (C().reforge || {}).xp || 3); recalc();
    return { ok: true, toast: old.name + " became " + d.name + "." };
  }
  function imbueMax(it) {
    if (root.ABPower && ABPower.affixCap) return ABPower.affixCap(it);
    var im = C().imbue || {}, m = im.maxAffixesByRank || im.maxAffixes || {};
    return m[it && it.rarity] || 0;
  }
  function imbueCapNote(it) {
    var st = ((C().imbue || {}).strings) || {}, cap = imbueMax(it);
    var line = tfmt(st.count || "Affixes {n} / {cap}", { n: affixSlots(it), cap: cap });
    if (root.ABPower && ABPower.affixCapByIlvl && ABPower.affixCapByIlvl(it)) line += " (" + tfmt(st.ilvlCap || "item level {ilvl} cap", { ilvl: it.ilvl || 1 }) + ")";
    return line;
  }
  function fmtMul(x) {
    var s = (Math.round((x || 0) * 100) / 100).toFixed(2).replace(/\.00$/, "").replace(/(\.[0-9])0$/, "$1");
    return s;
  }
  function reachStage(it) {
    var aw = ((D().power || {}).awaken || {}), slots = aw.slots || [];
    if (slots.length && slots.indexOf(it.slot) < 0 && slots.indexOf(it.kind) < 0) return 0;
    var byR = (aw.maxStageByRarity || {})[it.rarity] || 0;
    if (it.runeword) byR = Math.max((aw.maxStageByRarity || {})[root.ABPower ? ABPower.tierOf(it) : (it.tier || it.rarity)] || byR, aw.runewordMaxStage != null ? aw.runewordMaxStage : 3);
    var byL = root.ABBudget && ABBudget.maxStageForIlvl ? ABBudget.levelStage(it) : 99;
    return Math.min(byR, byL);
  }
  function rankPreview(it) {
    var n = nextRank(it), ru = C().rankUp || {}, st = ru.strings || {};
    if (!n) return { gain: false, to: null, lines: [], reason: "Already the top rank." };
    var next = { rarity: n, tier: n, ilvl: it.ilvl, slot: it.slot, kind: it.kind, awaken: it.awaken };
    var curCap = imbueMax(it), nextCap = imbueMax(next);
    var opened = Math.max(0, nextCap - curCap);
    var freeAdd = Math.min(opened, Math.max(0, nextCap - ((it.affixes || []).length)));
    var p0 = root.ABPower && ABPower.itemMul ? ABPower.itemMul(it) : 1;
    var p1 = root.ABPower && ABPower.itemMul ? ABPower.itemMul(Object.assign({}, it, next)) : 1;
    var a0 = root.ABPower && ABPower.attrMul ? ABPower.attrMul(it) : 1;
    var a1 = root.ABPower && ABPower.attrMul ? ABPower.attrMul(Object.assign({}, it, next)) : 1;
    var s0 = reachStage(it), s1 = reachStage(next);
    var powerGain = (p1 > p0 + 1e-9) || (a1 > a0 + 1e-9) || (s1 > s0);
    var gain = freeAdd > 0 || powerGain;
    var lines = [];
    if (nextCap !== curCap) lines.push(tfmt(st.affixCap || "Affix cap {from} \u2192 {to}", { from: curCap, to: nextCap }));
    else lines.push(tfmt(st.affixCapSame || "Affix cap {n}", { n: curCap }) + (root.ABPower && ABPower.affixCapByIlvl && ABPower.affixCapByIlvl(next) ? " (" + tfmt(st.ilvlCap || "item level {ilvl} cap", { ilvl: it.ilvl || 1 }) + ")" : ""));
    if (freeAdd > 0) lines.push(tfmt((freeAdd === 1 ? st.freeAffix : st.freeAffixes) || "+{n} random affix", { n: freeAdd }));
    if (powerGain && (p1 > p0 + 1e-9 || a1 > a0 + 1e-9)) lines.push(tfmt(st.power || "Item power \u00d7{from} \u2192 \u00d7{to}", { from: fmtMul(p0), to: fmtMul(p1) }));
    else if (!powerGain) lines.push(st.powerSame || "Item power unchanged");
    if (s1 > s0) lines.push(tfmt(st.awaken || "Awaken cap {from} \u2192 {to}", { from: s0, to: s1 }));
    var chance = (ru.chance || {})[n] == null ? 1 : ru.chance[n];
    var reason = "";
    if (!gain) {
      var raw = root.ABPower && ABPower.rarityPowerRaw ? ABPower.rarityPowerRaw(next) : 1;
      var fromIlvl = 14, rb = root.ASHBOUND_DATA && ASHBOUND_DATA.powerBudget && ASHBOUND_DATA.powerBudget.base && ASHBOUND_DATA.powerBudget.base.rarityBlend;
      if (rb && rb.fromIlvl != null) fromIlvl = rb.fromIlvl;
      reason = (raw > 1)
        ? tfmt(st.noGainRarity || "No gain at item level {ilvl}: rarity bonus starts at item level {fromIlvl}.", { ilvl: it.ilvl || 1, fromIlvl: fromIlvl })
        : tfmt(st.noGain || "No gain at item level {ilvl}.", { ilvl: it.ilvl || 1 });
    }
    return { gain: gain, to: n, curCap: curCap, nextCap: nextCap, freeAdd: freeAdd, p0: p0, p1: p1, chance: chance, lines: lines, reason: reason };
  }
  function imbueSide(it, isPre, used, fdI, ignoreUsed) {
    return (isPre ? pools().pre : pools().suf).filter(function (x) { return (x.level || 1) <= (it.ilvl || 1) && (ignoreUsed || (!used[x.group] && !(fdI && x.mods && typeof x.mods.defense === "number"))) && fits(it, x); });
  }
  function imbuePick(it) {
    var used = groupsUsed(it, -1), np = it.affixes.filter(function (a) { return a.prefix; }).length, ns = it.affixes.length - np, half = Math.ceil(imbueMax(it) / 2);
    var fdI = (it.affixes || []).some(function (x) { return x && x.mods && typeof x.mods.defense === "number"; }); /* TTPC-307: no second flat Defense affix */
    var sides = np <= ns ? [true, false] : [false, true];
    for (var i = 0; i < 2; i++) {
      var isPre = sides[i]; if ((isPre ? np : ns) >= half) continue;
      var l = imbueSide(it, isPre, used, fdI, false);
      if (l.length) return { list: l, pre: isPre };
    }
    return null;
  }
  function canImbue(p, it) {
    if (!isNormal(it)) return { ok: false, reason: "Only normal items can be imbued." };
    if (affixSlots(it) >= imbueMax(it)) {
      var cap = imbueMax(it);
      var full = !cap ? "This rank can't hold more."
        : (root.ABPower && ABPower.affixCapByIlvl && ABPower.affixCapByIlvl(it))
          ? "Full: " + tfmt((((C().imbue || {}).strings) || {}).ilvlCap || "item level {ilvl} cap", { ilvl: it.ilvl || 1 }) + " (" + cap + " affixes)."
          : "Full: " + rankName(it.rarity) + " holds " + cap + " affixes.";
      return { ok: false, reason: full };
    }
    if (!imbuePick(it)) return { ok: false, reason: "Nothing more can roll on it." };
    if (!temperOk(it, "imbue")) return { ok: false, reason: temperRefusal(it, "imbue") };
    var cost = (C().imbue || {}).cost || {}; if (!W().canPay(p, cost)) return { ok: false, reason: "Missing materials.", cost: cost };
    return { ok: true, cost: cost };
  }
  function imbue(p, it) {
    var c = canImbue(p, it); if (!c.ok) return c;
    var pk = imbuePick(it), d = pk.list[Math.floor(rng()() * pk.list.length)];
    W().pay(p, c.cost); spendTemper(it, "imbue"); var imbued = mkAffix(d, pk.pre, 0, it); it.affixes.push((root.ABTree && ABTree.freshSkillAffix ? ABTree.freshSkillAffix(it, imbued) : imbued)); it.reqLevel = Math.max(it.reqLevel || 1, d.level || 1);
    addXp(p, (C().imbue || {}).xp || 6); recalc();
    return { ok: true, toast: "Imbued: " + d.name + "." };
  }
  function nextRank(it) { var r = ranks(), i = r.indexOf(it.rarity); return i >= 0 && i < r.length - 1 ? r[i + 1] : null; }
  function rankCost(it) { var ru = C().rankUp || {}, n = nextRank(it), o = {}; if (!n) return o; var st = (ru.stoneFor || {})[n]; if (st) o[st] = 1; if ((ru.gold || {})[n]) o.gold = ru.gold[n]; var ex = (ru.extraCost || {})[n]; if (ex) for (var k in ex) o[k] = (o[k] || 0) + ex[k]; return o; }
  function canRankUp(p, it) {
    if (isFam(it)) return canFamRankUp(p, it);
    if (!isNormal(it)) return { ok: false, reason: "Uniques and set pieces keep their rank." };
    var n = nextRank(it); if (!n) return { ok: false, reason: "Already the top rank." };
    if (it.rarity === "common" || it.rarity === "magic") return { ok: false, reason: "Rank Up starts at Rare." };
    if (root.ABCraft && ABCraft.canSetTier) { var ck = ABCraft.canSetTier(it, n); if (!ck.ok) return ck; }
    var need = ((C().rankUp || {}).craftLevelFor || {})[n]; if (need && craftLevel(p) < need) return { ok: false, reason: rankName(n) + " needs crafting level " + need + "." };
    var pv = rankPreview(it), chance = pv.chance;
    if (!pv.gain) return { ok: false, reason: pv.reason, to: n, chance: chance, preview: pv };
    if (!temperOk(it, "rankUp")) return { ok: false, reason: temperRefusal(it, "rankUp"), to: n, chance: chance, preview: pv };
    var cost = rankCost(it); if (!W().canPay(p, cost)) return { ok: false, reason: "Missing materials.", cost: cost, to: n, chance: chance, preview: pv };
    return { ok: true, cost: cost, to: n, chance: chance, preview: pv };
  }
  function addRankTemper(it, to) {
    var g = ((C().rankUp || {}).temperGain || {})[to] || 0;
    if (!g || !it) return 0;
    it.temperMax = (it.temperMax | 0) + g;
    it.temper = (it.temper | 0) + g;
    return g;
  }
  function rankUp(p, it) {
    if (isFam(it)) return famRankUp(p, it);
    var c = canRankUp(p, it); if (!c.ok) return c;
    W().pay(p, c.cost); addXp(p, (C().rankUp || {}).xp || 10);
    if (rng()() >= c.chance) { spendTemper(it, "rankUpFail"); recalc(); return { ok: true, failed: true, kind: "bad", toast: "The rank didn't take. " + (it.name || "The item") + " is unchanged (" + Math.round(c.chance * 100) + "% chance)." }; }
    spendTemper(it, "rankUp");
    var gained = addRankTemper(it, c.to), added = [];
    var freeAdd = c.preview ? c.preview.freeAdd : 0;
    it.rarity = c.to; it.tier = c.to;
    if (freeAdd > 0 && root.ABPower && ABPower.addAffixes) added = ABPower.addAffixes(it, freeAdd, rng());
    if (it.awaken && root.ABAwaken) { /* a higher rank can awaken further; the Ichor already earned stays */ }
    recalc();
    var extra = added.length ? " +" + added.map(function (a) { return a.name; }).join(", ") + "." : ".";
    return { ok: true, added: added, temperGain: gained, toast: (it.name || "Item") + " is now " + rankName(c.to) + extra };
  }
  /* ---------- v87f Rank Up for uniques and set pieces (Scott t853u / t857u). Numbers + text: data/power.json crafting.rankUpFamily.
     +1 rank for a steep, certain cost (Rank Stones + gold + Ichor Shards; chance table defaults to 100%). The item keeps its name,
     its fixed stat list and its rolls; then (1) each fixed line is lifted to lineFloor[rank] x the best pool line for that stat at
     the item's level (never lowered; item.lineFloor), (2) a unique gains random legal affix lines until its stat lines reach
     power.affixCount[rank] (6 at Mythical; a set piece tops up to its own lootpick setAffixes count), (3) Item Power uses the new
     rank, its premium blended by item level like normal gear (js/ab-budget.js forgedRarity), (4) at Mythical the capstone wakes
     (js/ab-effects.js capstoneSpec), with effectMul[rank] on its effect numbers (js/ab-power.js effectMul). ---------- */
  function FAM() { return C().rankUpFamily || {}; }
  function FS(k, d) { return (FAM().strings || {})[k] || d; }
  function isFam(it) { return isGear(it) && (isUniq(it) || isSet(it)); }
  function famRank(it) { return root.ABCraft && ABCraft.displayId ? ABCraft.displayId(it) : (it.tier || "epic"); }
  function famNext(it) { var r = ranks(), i = r.indexOf(famRank(it)); return i >= 0 && i < r.length - 1 ? r[i + 1] : null; }
  function famCost(it) { var n = famNext(it), o = {}, c = n ? ((FAM().cost || {})[n] || {}) : {}; for (var k in c) o[k] = c[k]; return o; }
  function fixedLineCount(it) { var fm = it.fixedMods || {}, n = 0; for (var k in fm) { if (k === "skills" || k === "treeSkills") { for (var q in (fm[k] || {})) n++; } else n++; } return n; }
  function famLineGoal(it, rank) {
    if (isTwin(it)) return fixedLineCount(it);
    if (isSet(it)) { var sa = ((D().lootPick || {}).setAffixes || {}); return fixedLineCount(it) + (sa[rank] != null ? sa[rank] : 3); }
    var want = (((D().power || {}).affixCount) || {})[rank] || 0, il = root.ABPower && ABPower.ilvlAffixCap ? ABPower.ilvlAffixCap(it.ilvl || 1) : 99;
    return Math.max(fixedLineCount(it), Math.min(want, Math.max(il, fixedLineCount(it))));
  }
  function avgV(v) { if (Array.isArray(v)) { var s = 0, n = 0; v.forEach(function (x) { if (typeof x === "number") { s += x; n++; } }); return n ? s / n : 0; } return typeof v === "number" ? v : 0; }
  /* best pool line for stat k at this item level, scaled as a normal item of rank r (falls back to any slot) */
  function poisonFit458(it) {
    if (!it) return false;
    var id = it.uniqueId || it.setItemId;
    return ["briar_tooth", "ashen_briar_tooth", "orchard_knife", "ashen_orchard_knife", "rowmother", "gallbriar_dirk", "ashen_gallbriar_dirk", "briar_fang"].indexOf(id) >= 0;
  }
  function poolRef(it, k, r) {
    /* r458: keep the Forge reference of the replaced Enhanced Damage line. */
    if (k === "poisonDamagePercent" && poisonFit458(it)) k = "enhancedDamage";
    var all = pools().pre.concat(pools().suf), best = 0, any = 0, ref = { rarity: r, tier: r, ilvl: it.ilvl || 1, slot: it.slot, kind: it.kind };
    all.forEach(function (a) {
      if (!a.mods || a.mods[k] == null || (a.level || 1) > (it.ilvl || 1)) return;
      var q = {}; q[k] = a.mods[k]; var v = avgV(root.ABPower ? ABPower.scaleMods(ref, q)[k] : a.mods[k]);
      if (fits(it, a)) best = Math.max(best, v); else any = Math.max(any, v);
    });
    return best || any;
  }
  function famBaseMods(it) {
    if (isUniq(it)) { var d = uDef(it) || ((D().uniques || []).find(function (x) { return x.id === it.uniqueId; })); return d && d.mods ? (root.ABURoll ? ABURoll.base(it, d.mods) : d.mods) : (it.fixedMods || {}); }
    var sd = root.ABCraft && ABCraft.setItemDef ? ABCraft.setItemDef(it.setItemId) : null; return (sd && sd.mods) || it.fixedMods || {};
  }
  /* v88g (Scott t1040u): a unique's fixed line lands on a random share of its floor target per stat (data/power.json
     crafting.uniqueDrops.lineLift.roll[rank] = [lo, hi], Mythical 0.85-1.0) instead of a flat 100%. Seeded by item uid + stat, so the
     same item always gets the same share. Saved copies are never lowered: lineFloors starts from the item's stored factor. */
  function hash01(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 100000) / 100000; }
  function lineRoll(it, k, r) {
    var R = ((UD().lineLift || {}).roll || {})[r]; if (!R || !isUniq(it)) return 1;
    var lo = R[0], hi = R[1] == null ? 1 : R[1]; if (!(lo > 0) || lo >= hi) return lo > 0 ? lo : 1;
    if (k === "poisonDamagePercent" && poisonFit458(it)) k = "enhancedDamage";
    return lo + (hi - lo) * hash01(String(it.uid || ((it.uniqueId || "") + ":" + (it.ilvl || 0))) + "|" + k);
  }
  /* v88g (Scott t1040u): fill lines on uniques (famAddLines) and rolled set lines (js/ab-lootpick.js rollSetAffixes) lean toward the item's
     theme: data/power.json crafting.uniqueDrops.themeLines (per-item group lists, else per-element lists for weapons / other gear).
     An off-theme line is picked with probability offTheme (when on-theme lines are available). Returns null when off. */
  function themeGroups(it) {
    var c = UD().themeLines || {}; if (!on() || c.enabled === false || !it || !(isUniq(it) || isSet(it))) return null;
    var id = it.uniqueId || it.setItemId || "", by = c.items || {}, g = by[id] || (id.indexOf("ashen_") === 0 ? by[id.slice(6)] : null);
    if (!g) { var el = root.ABAwaken && ABAwaken.theme ? ABAwaken.theme({ fixedMods: it.fixedMods, affixes: [], effect: it.effect }) : "phys"; var E = (it.slot === "weapon" ? c.weapon : c["default"]) || {}; g = E[el] || E.phys; }
    return g && g.length ? g : null;
  }
  function themeSplit(it, list, keyFn) {
    var g = themeGroups(it); if (!g) return null;
    var w = (UD().themeLines || {}).offTheme; if (w == null) w = 0.12;
    var onL = [], offL = []; (list || []).forEach(function (x) { var d = keyFn ? keyFn(x) : x; (g.indexOf(d.group || d.id) >= 0 ? onL : offL).push(x); });
    return { on: onL, off: offL, w: w };
  }
  function themeChoose(sp, rg, traceItem) { if (root.ABAffix && ABAffix.tracing && ABAffix.tracing()) { var choices = []; if (sp.on.length) choices.push(sp.on); if (!sp.on.length || (sp.off.length && sp.w > 0)) choices.push(sp.off); if (sp.on.length && sp.off.length && sp.w >= 1) choices = [sp.off]; if (choices.length === 1) return choices[0]; return ABAffix.traceDecision(traceItem || null, choices, function () { return null; }); } return sp.on.length && (!sp.off.length || rg() >= sp.w) ? sp.on : sp.off; }
  function lineFloors(it, r, qOver) {
    var q = qOver != null ? qOver : (FAM().lineFloor || {})[r]; if (!(q > 0)) return it.lineFloor || null;
    var base = famBaseMods(it), sim = Object.assign({}, it), out = {}, mx = FAM().lineFloorMax || 8, old = it.lineFloor || {}, any = false;
    for (var k in base) {
      if (k === "skills" || k === "treeSkills" || k === "allSkills") continue;
      var m = {}; m[k] = base[k]; var cur = avgV(root.ABPower ? ABPower.scaleMods(sim, m)[k] : base[k]), ref = poolRef(it, k, r);
      var qk = q * lineRoll(it, k, r);
      var f = old[k] || 1; if (cur > 0 && ref > 0 && cur * f < qk * ref) f = Math.min(mx, qk * ref / cur);
      if (f > 1) { out[k] = Math.max(old[k] || 0, Math.round(f * 1000) / 1000); any = true; } /* v88g: rounding never lowers a stored factor */
    }
    return any ? out : null;
  }
  /* line quality: a stat line's value / the best pool line for that stat at this item level on a normal item of rank r.
     famScore = sum over the item's lines (each capped at 2; +skills count 1). A normal Mythical scores about 4.6-4.9 at L44-51. */
  function lineQ(it, mods, r) {
    var q = null, sc = root.ABPower ? ABPower.scaleMods(it, mods) : mods;
    for (var k in sc) { if (k === "skills" || k === "treeSkills" || k === "allSkills") { q = q == null ? 1 : Math.min(q, 1); continue; } var ref = poolRef(it, k, r), v = avgV(sc[k]); if (ref > 0 && typeof v === "number") q = q == null ? v / ref : Math.min(q, v / ref); }
    return q;
  }
  function famScore(it, r) {
    r = r || famRank(it); var t = 0, fm = it.fixedMods || {};
    for (var k in fm) { if (k === "skills" || k === "treeSkills") { for (var z in (fm[k] || {})) t += 1; continue; } if (k === "allSkills") { t += 1; continue; } var m = {}; m[k] = fm[k]; var q = lineQ(it, m, r); if (q != null) t += Math.min(2, q); }
    (it.affixes || []).forEach(function (a) { var q = lineQ(it, a.mods, r); if (q != null) t += Math.min(2, q); });
    return Math.round(t * 100) / 100;
  }
  function famBudget(r) { var a = (((D().power || {}).affixCount) || {})[r] || 4, b = (((D().power || {}).budget) || {}).unique || 1; return Math.round(a * b * (FAM().budgetMul == null ? 1 : FAM().budgetMul) * 100) / 100; }
  /* forged lines aim at the room left under famBudget(rank) (6 lines x unique budget 1.2 = 7.2 at Mythical), each between
     forgedQ.min and forgedQ.max of a top line; never a stat the unique already has, one per affix group. */
  function famAddLines(it, n, rg, budOver) {
    if (!(n > 0)) return [];
    if (isTwin(it)) return []; /* r406: the second runeword replaces extra rolled stat lines. */
    if (isClassWeaponIt(it)) return []; /* v89f: a class weapon has ONLY its own fixed stat list, never random extra lines (ashenFill, Rank Up, capstoneLoad all come here) */
    it.affixes = Array.isArray(it.affixes) ? it.affixes : [];
    var r = famRank(it), fq = FAM().forgedQ || { min: 0.35, max: 0.95 };
    var fk = {}, fm = it.fixedMods || {}; for (var k in fm) fk[k] = 1;
    var used = groupsUsed(it, -1), added = [], guard = 0;
    while (added.length < n && guard++ < 24) {
      var left = n - added.length, room = (budOver || famBudget(r)) - famScore(it, r), target = Math.max(fq.min, Math.min(budOver ? (fq.max * budOver / famBudget(r)) : fq.max, room / left));
      var np = it.affixes.filter(function (a) { return a.prefix; }).length, ns = it.affixes.length - np, order = np <= ns ? [true, false] : [false, true], got = null;
      var sides = [];
      for (var i = 0; i < 2; i++) {
        var isPre = order[i], l = (isPre ? pools().pre : pools().suf).filter(function (x) {
          if ((x.level || 1) > (it.ilvl || 1) || used[x.group || x.id] || !fits(it, x)) return false;
          if (x.mods && typeof x.mods.defense === "number" && (it.affixes || []).some(function (y) { return y && y.mods && typeof y.mods.defense === "number"; })) return false; /* TTPC-307: no second flat Defense */
          for (var q in x.mods || {}) if (fk[q]) return false; return true; });
        var c = l.map(function (x) { var q = lineQ(it, x.mods, r); return { x: x, q: q == null ? 0.5 : q, pre: isPre }; }).filter(function (o) { return o.q <= target + 0.05; });
        c.sort(function (a, b) { return Math.abs(a.q - target) - Math.abs(b.q - target); });
        sides.push(c);
      }
      /* v88g (Scott t1040u): lean toward the item's theme (data/power.json crafting.uniqueDrops.themeLines). The preferred side (prefix /
         suffix balance) is used first; if it has no on-theme line the other side's on-theme lines are used, and off-theme lines win
         only with probability offTheme. */
      var pickOf = FAM().forgedPickOf || 4, sp0 = themeSplit(it, sides[0], function (o) { return o.x; }), sp1 = themeSplit(it, sides[1], function (o) { return o.x; }), pickL = null;
      if (sp0 && sp1) {
        var onL = sp0.on.length ? sp0.on : sp1.on, offL = sp0.on.length ? sp0.off : (sp0.off.length ? sp0.off : sp1.off);
        pickL = themeChoose({ on: onL, off: offL, w: sp0.w }, rg, it);
      } else pickL = sides[0].length ? sides[0] : sides[1];
      pickL = (pickL || []).slice(0, pickOf);
      if (pickL.length) { var ch = root.ABAffix && ABAffix.tracing && ABAffix.tracing() ? ABAffix.traceDecision(it, pickL, function (o) { return { d: o.x, pre: o.pre }; }, function (o) { return ABAffix.traceEquiv(o.x, o.pre); }) : pickL[Math.floor(rg() * pickL.length)]; got = { d: ch.x, pre: ch.pre }; }
      if (!got || !got.d) break;
      var a = mkAffix(got.d, got.pre, 1); a.forged = 1; used[got.d.group || got.d.id] = 1; it.affixes.push((root.ABTree && ABTree.freshSkillAffix ? ABTree.freshSkillAffix(it, a) : a)); added.push(a);
    }
    return added;
  }
  /* v95i: the preview runs the same rank change on a copy, so its numbers are the ones the item will get. */
  function num447(v) {
    if (Array.isArray(v)) return v.map(num447).join("\u2013");
    return typeof v === "number" ? String(Math.round(v * 100) / 100) : String(v);
  }
  function diff447(a, b) {
    a = String(a || ""); b = String(b || "");
    if (a === b) return a;
    var re = /\d+(?:,\d{3})*(?:\.\d+)?/g;
    var ap = a.split(re), bp = b.split(re), an = a.match(re) || [], bn = b.match(re) || [];
    if (ap.length !== bp.length || an.length !== bn.length || ap.some(function (x, i) { return x !== bp[i]; })) return a + " \u2192 " + b;
    var out = "";
    for (var i = 0; i < ap.length; i++) {
      out += ap[i];
      if (i < an.length) out += an[i] === bn[i] ? an[i] : an[i] + " \u2192 " + bn[i];
    }
    return out;
  }
  function fixedShown447(it) {
    try {
      var aw = root.ABAwaken && ABAwaken.cardFold ? ABAwaken.cardFold(it) : null;
      if (aw && aw.fixed) return aw.fixed.pre ? aw.fixed.mods : (root.ABPower ? ABPower.scaleMods(it, aw.fixed.mods) : aw.fixed.mods);
    } catch (e) {}
    return root.ABPower ? ABPower.scaleMods(it, it.fixedMods || {}) : (it.fixedMods || {});
  }
  function fxText447(r, it) {
    if (!r) return "";
    var text = "";
    if (r.distinct && root.ABDistinct && ABDistinct.fillText) {
      var d = r.capstone ? ABDistinct.capDef(it.uniqueId) : ABDistinct.effDef(it.uniqueId);
      text = ABDistinct.fillText((d && r.type.text) || r.type.text || "", r.nums, S(), it);
    } else text = ABEffects.formatText(r.type, ABEffects.shownNums ? ABEffects.shownNums(r.nums, it) : r.nums);
    text = String(text || "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "");
    if (root.document) { var el = root.document.createElement("textarea"); el.innerHTML = text; text = el.value; }
    return text;
  }
  function addFx447(out, label, a, b, it, next) {
    if (!a && !b) return;
    var r = b || a, name = (r.spec && r.spec.name) || (r.type && r.type.name) || label;
    var before = fxText447(a, it), after = fxText447(b, next);
    if (!a) { out.push(label + " unlocked \u2014 " + name + ": " + after); return; }
    if (!b) return;
    if (before !== after) {
      var bs = before.split(/(?<=[.!?])\s+/), as = after.split(/(?<=[.!?])\s+/);
      var diff = diff447(before, after);
      if (bs.length === as.length && bs.length > 1) {
        diff = bs.map(function (x, i) { return x === as[i] ? "" : diff447(x, as[i]); }).filter(Boolean).join(" ");
      }
      out.push(name + ": " + diff);
      return;
    }
    // Show a changed underlying value if a derived, rounded display value stayed the same.
    var changes = [];
    for (var k in a.nums || {}) {
      if (k.charAt(0) === "_") continue;
      var x = a.nums[k], y = (b.nums || {})[k];
      if (typeof x === "number" && typeof y === "number" && x !== y) changes.push(k + " " + num447(x) + " \u2192 " + num447(y));
    }
    if (changes.length) out.push(name + ": " + changes.join(", "));
  }
  function affixShown447(it, a) {
    var m = (root.ABFeel && ABFeel.affixMods ? ABFeel.affixMods(a, it.slot) : null) || a.mods || {};
    return root.ABPower ? ABPower.scaleMods(it, m) : m;
  }
  function modsDiff447(out, it, next, a, b, seen) {
    a = a || {}; b = b || {};
    var keys = Object.keys(a);
    Object.keys(b).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
    keys.forEach(function (k) {
      var x = a[k], y = b[k];
      if (x == null || y == null || JSON.stringify(x) === JSON.stringify(y)) return;
      var mx = {}, my = {}; mx[k] = x; my[k] = y;
      var lx = modLines(mx).join(", "), ly = modLines(my).join(", ");
      var line = diff447(lx, ly);
      if (line.indexOf("\u2192") < 0) line = lx + " \u2192 " + ly;
      out.push(line);
    });
  }
  function famPreview(it) {
    var n = famNext(it); if (!n) return { to: null, lines: [], gain: false };
    var cur = famRank(it), sim = Object.assign({}, it, { tier: n, forgeRank: it.forgeRank || { from: cur } }), L = [], changes = [];
    var l0 = fixedLineCount(it) + affixSlots(it), l1 = Math.max(l0, famLineGoal(it, n));
    var p0 = root.ABPower && ABPower.itemMul ? ABPower.itemMul(it) : 1, p1 = root.ABPower && ABPower.itemMul ? ABPower.itemMul(sim) : 1;
    var next = null;
    try {
      next = JSON.parse(JSON.stringify(it));
      var seed = 447;
      var prng = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      var pl = S() && S().player;
      var ap = famApplyRank(next, n, pl || null, prng);
      if (!ap.ok) next = null;
    } catch (e) { next = null; }
    if (next) {
      l1 = fixedLineCount(next) + affixSlots(next);
      try {
        if (root.ABEffects) {
          var e0 = ABEffects.resolved(it), e1 = ABEffects.resolved(next);
          if (!(e0 && e0.runewordSig)) addFx447(changes, "Effect", e0, e1, it, next);
          addFx447(changes, "Capstone", ABEffects.resolvedCapstone(it), ABEffects.resolvedCapstone(next), it, next);
          if (isSet(it) && ABEffects.previewSetEffect) {
            var defs = D().setDefs && D().setDefs.sets, sd = defs && defs[it.setId], player = S() && S().player;
            (sd && sd.bonuses || []).forEach(function (row) {
              if (!row.effect) return;
              var worn = [];
              if (player && player.equipment) Object.keys(player.equipment).forEach(function (k) { var x = player.equipment[k]; if (x && x.setId === it.setId) worn.push(x); });
              var match = worn.findIndex(function (x) { return x === it || (x.uid != null && x.uid === it.uid); });
              if (match < 0) worn.push(it); else worn[match] = it;
              var count = row.count || 1;
              while (worn.length < count) worn.push(it);
              var afterWorn = worn.map(function (x) { return x === it ? next : x; });
              var a = ABEffects.previewSetEffect(player, it.setId, count, worn);
              var b = ABEffects.previewSetEffect(player, it.setId, count, afterWorn);
              if (a && b) {
                var ta = fxText447(a, it), tb = fxText447(b, next);
                if (ta !== tb) changes.push((a.type.name || "Set bonus") + ": " + diff447(ta, tb));
              }
            });
          }
        }
        modsDiff447(changes, it, next, fixedShown447(it), fixedShown447(next));
        (it.affixes || []).forEach(function (a, i) {
          var b = (next.affixes || [])[i];
          if (a && b) modsDiff447(changes, it, next, affixShown447(it, a), affixShown447(next, b));
        });
      } catch (err) {
        if (root.console && root.console.warn) root.console.warn("Rank Up preview", err);
      }
    }
    L = changes.slice();
    if (l1 > l0) L.push(tfmt(FS("lines", "Stat lines {from} \u2192 {to}"), { from: l0, to: l1 }));
    var s0 = reachStage(Object.assign({}, it, { rarity: cur })), s1 = reachStage(Object.assign({}, it, { rarity: n }));
    if (s1 > s0) L.push(tfmt(FS("awaken", "Awaken cap {from} \u2192 {to}"), { from: s0, to: s1 }));
    if (isSet(it) && !(next && D().setDefs && D().setDefs.sets && D().setDefs.sets[it.setId] && (D().setDefs.sets[it.setId].bonuses || []).some(function (r) { return r.effect; }))) L.push(FS("setBonus", "Set bonuses grow with the set's average rank"));
    var ch = (FAM().chance || {})[n]; return { to: n, lines: L, changes: changes, gain: true, chance: ch == null ? 1 : ch, l0: l0, l1: l1, p0: p0, p1: p1 };
  }
  function rankTipHtml447(it) {
    if (!on() || !it || it.identified === false || !(isUniq(it) || isSet(it)) || FAM().enabled === false) return "";
    var n = famNext(it); if (!n) return "";
    var pv = famPreview(it), lines = pv.changes || [];
    if (!lines.length) return "";
    return '<div class="small muted" data-rank-next="1"><b>At ' + esc(rankName(n)) + ':</b>' + lines.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join("") + '</div>';
  }
  function canFamRankUp(p, it) {
    if (FAM().enabled === false) return { ok: false, reason: FS("off", "Uniques and set pieces keep their rank.") };
    var n = famNext(it); if (!n) return { ok: false, reason: FS("top", "Already the top rank.") };
    var need = (FAM().craftLevelFor || {})[n]; if (need && craftLevel(p) < need) return { ok: false, reason: tfmt(FS("level", "{rank} needs crafting level {n}."), { rank: rankName(n), n: need }), to: n };
    if (root.ABCraft && ABCraft.canSetTier) { var ck = ABCraft.canSetTier(Object.assign({}, it, { forgeRank: it.forgeRank || { from: famRank(it) } }), n); if (!ck.ok) return { ok: false, reason: ck.reason, to: n }; }
    var pv = famPreview(it), cost = famCost(it);
    if (!W().canPay(p, cost)) return { ok: false, reason: "Missing materials.", cost: cost, to: n, chance: pv.chance, preview: pv };
    return { ok: true, cost: cost, to: n, chance: pv.chance, preview: pv };
  }
  /* v87h: the item side of a Rank Up (no cost, no xp), shared by famRankUp and capstoneDrop. Returns {ok, added} or {ok:false, reason}. */
  function famApplyRank(it, to, p, rg, extra) {
    var from = famRank(it), keep = { tier: it.tier, forgeRank: it.forgeRank };
    /* v88a: a set piece's earlier lift is taken off its rolled lines before the rank changes and given again at the new rank under
       setLift's cap (lifts at two ranks would stack past it); afterwards no rolled number ends below where it was (prevAff). */
    var prevAff = null;
    if (isSet(it) && Array.isArray(it.affixes)) { prevAff = JSON.parse(JSON.stringify(it.affixes)); it.affixes.forEach(unlift); }
    it.forgeRank = { from: (it.forgeRank && it.forgeRank.from) || from, v: 1, n: ((it.forgeRank && it.forgeRank.n) || 0) + (extra && extra.drop ? 0 : 1) };
    if (extra && extra.drop) it.forgeRank.drop = 1;
    var st = root.ABCraft && ABCraft.setTier ? ABCraft.setTier(it, to, { scale: false }) : (it.tier = to, { ok: true });
    if (!st || !st.ok) { it.tier = keep.tier; it.forgeRank = keep.forgeRank; return { ok: false, reason: (st && st.reason) || "Can't rank up." }; }
    var lf = lineFloors(it, to); if (lf) it.lineFloor = lf;
    if (isUniq(it) && root.ABCraft && ABCraft.scaleUnique) ABCraft.scaleUnique(it, p);
    else if (isSet(it)) { var b = famBaseMods(it); it.fixedMods = root.ABCraft && ABCraft.applyLineFloor ? ABCraft.applyLineFloor(it, b) : b; restoreDamageSwaps(it, "fixed"); if (root.ABCraft && ABCraft.scaleUnique) ABCraft.scaleUnique(it, p); }
    var added = [];
    if (isSet(it) && root.ABLootPick && ABLootPick.rollSetAffixes) { var n0 = (it.affixes || []).length; ABLootPick.rollSetAffixes(it, rg); added = (it.affixes || []).slice(n0); added.forEach(function (a) { a.forged = 1; }); setLift(it, true); if (prevAff) keepUp(it.affixes, prevAff); }
    else {
      added = famAddLines(it, famLineGoal(it, to) - fixedLineCount(it) - affixSlots(it), rg);
      /* r391 cleanup: a new guaranteed reward must carry the full Mythical line count. If strong existing lines used up the
         line budget, add only the missing lines as minimum-size legal lines. Ordinary drops and saved items are unchanged. */
      if (extra && extra.drop && extra.rewardFill && to === "mythical") {
        for (var rf = 0; rf < 6; rf++) {
          var missing = famLineGoal(it, to) - fixedLineCount(it) - affixSlots(it);
          if (missing <= 0) break;
          var fqR = FAM().forgedQ || { min: 0.35, max: 0.95 };
          var more = famAddLines(it, 1, rg, Math.max(famBudget(to), famScore(it, to)) + (fqR.min || 0.35));
          if (!more.length) {
            more = famAddLines(it, 1, rg, Math.max(famBudget(to), famScore(it, to)) + (fqR.max || 0.95));
          }
          if (!more.length) break;
          added = added.concat(more);
        }
      }
    }
    return { ok: true, added: added };
  }
  /* v87h data/power.json crafting.uniqueDrops */
  function UD() { return C().uniqueDrops || {}; }
  function isCapstoneId(it) { var c = UD().capstoneMythical || {}; if (c.enabled !== false && Array.isArray(c.ids) && it && c.ids.indexOf(it.uniqueId) >= 0) return true;
    /* r389: dedicated reward uniques (rewardMythical on the def) drop at true Mythical with the same construction. */
    if (!it || !it.uniqueId) return false;
    var U = ((root.ASHBOUND_DATA || {}).uniques) || [];
    for (var i = 0; i < U.length; i++) if (U[i] && U[i].id === it.uniqueId) return !!U[i].rewardMythical && !U[i].ashen;
    return false; }
  /* Scott t858u: a capstone unique drops at Mythical with its capstone awake, built exactly like a Fabled copy ranked up at the Forge. */
  function capstoneDrop(it, rg) {
    if (!on() || !isUniq(it) || it.ashen || (root.ABCraft && ABCraft.isAshen && ABCraft.isAshen(it)) || !isCapstoneId(it)) return it;
    var to = (UD().capstoneMythical || {}).tier || "mythical";
    /* v88m testKit: an explicit spawn rarity wins, unless it is already the capstone Mythical rank. */
    if (it.spawnTier && it.spawnTier !== to) return it;
    if (it.spawnTier !== to && to === "mythical" && root.ABPower && ABPower.mythicalAllowed && !ABPower.mythicalAllowed()) return it;
    if (famRank(it) === to || it.forgeRank) return it;
    famApplyRank(it, to, null, rg || rng(), { drop: true });
    return it;
  }
  /* Scott (after v87f): naturally dropped uniques get the weak-line lift at their own rank. Never lowers (lineFloors keeps old factors). */
  function liftLines(it) {
    var L = UD().lineLift || {};
    if (!on() || L.enabled === false || !isUniq(it)) return false;
    var v = L.version || 1; if ((it.lineLiftV || 0) >= v) return false;
    var r = famRank(it), q = (L.ranks || {})[r];
    it.lineLiftV = v;
    if (!(q > 0)) return false;
    var lf = lineFloors(it, r, q); if (lf) { it.lineFloor = lf; return true; }
    return false;
  }
  /* Scott t862u: an Ashen unique gets what a forged original gets (weak-line lift, forged lines up to the rank's line count)
     plus an Ashen premium, so at the same rank it always beats its original (data/power.json crafting.uniqueDrops.ashen).
     Fixed lines: at least premium x lineLift of a top line, and at least premium x the original's line (budgets compared).
     The effect / capstone premium lives in js/ab-power.js effectMul. Never lowers a number (lineFloor only rises). */
  function isAshenIt(it) { return !!(it && (it.ashen || (root.ABLeFilter && ABLeFilter.isAshen && ABLeFilter.isAshen(it)) || (root.ABCraft && ABCraft.isAshen && ABCraft.isAshen(it)))); }
  function ashenFill(it, rg) {
    var c = UD().ashen || {};
    if (!on() || c.enabled === false || !isUniq(it) || !isAshenIt(it)) return false;
    var v = c.version || 1; if ((it.ashenFillV || 0) >= v) return false;
    it.ashenFillV = v;
    var r = famRank(it), prem = c.premium || 1, q = ((UD().lineLift || {}).ranks || {})[r] || (FAM().lineFloor || {})[r] || 1;
    var lf = lineFloors(it, r, q * prem) || it.lineFloor || {}, out = Object.assign({}, lf);
    var U = D().uniques || [], def = null, orig = null, i;
    for (i = 0; i < U.length; i++) if (U[i].id === it.uniqueId) def = U[i];
    var oid = (def && def.ashenOf) || it.ashenOf; for (i = 0; i < U.length; i++) if (U[i].id === oid && !U[i].ashen) orig = U[i];
    if (c.beatOriginal !== false && def && orig && orig.mods) {
      var pb = ((D().power || {}).budget) || {}, bu = pb.unique || 1, ba = bu * (pb.ashen || 1) / ((pb.ashenDividesOutAshenScale !== false && (root.ABPower && ABPower.ashenScaleDivisor ? ABPower.ashenScaleDivisor(it, def, pb) : def.ashenScale)) || 1);
      var mine = root.ABURoll ? ABURoll.base(it, def.mods) : def.mods, mx = FAM().lineFloorMax || 8;
      for (var k in orig.mods) {
        if (k === "skills" || k === "treeSkills" || k === "allSkills" || mine[k] == null) continue;
        var a = avgV(mine[k]), o = avgV(orig.mods[k]); if (!(a > 0 && o > 0)) continue;
        var need = Math.min(mx, o * bu * prem / (a * ba)); if (need > (out[k] || 1)) out[k] = Math.round(need * 1000) / 1000;
      }
    }
    if (Object.keys(out).length) it.lineFloor = out;
    if (root.ABCraft && ABCraft.scaleUnique) ABCraft.scaleUnique(it);
    if (c.fill !== false) famAddLines(it, famLineGoal(it, r) - fixedLineCount(it) - affixSlots(it), rg || rng(), famBudget(r) * prem);
    return true;
  }
  /* Scott (Pale Belt vs Senn's Last Count): set pieces get the unique weak-line lift at setLift.mul x line strength for their rank
     (data/power.json crafting.uniqueDrops.setLift): fixed set lines via item.lineFloor, rolled set lines by scaling their numbers up to
     the same share of a top line. On drop, after a Rank Up, and once on load (item.setLiftV). Never lowers a number. */
  function setLift(it, force) {
    var c = UD().setLift || {};
    if (!on() || c.enabled === false || !isSet(it)) return false;
    var v = c.version || 1; if (!force && (it.setLiftV || 0) >= v) return false;
    var r = famRank(it), q = ((UD().lineLift || {}).ranks || {})[r];
    it.setLiftV = v;
    if (!(q > 0)) return false;
    q *= (c.mul == null ? 0.85 : c.mul);
    /* a single piece stays a bit below the same-rank unique: the lift stops at capOfBudget x famBudget(rank) (never below where it was) */
    var cap = c.capOfBudget > 0 ? c.capOfBudget * famBudget(r) : 0;
    if (cap) {
      var s0 = famScore(it, r), snap = JSON.stringify({ f: it.fixedMods, l: it.lineFloor, a: it.affixes }), qq = q, res = false;
      for (var tr = 0; tr < 14; tr++) {
        res = liftSet(it, r, qq);
        if (famScore(it, r) <= Math.max(s0, cap) + 1e-9) return res;
        var o = JSON.parse(snap); it.fixedMods = o.f; if (o.l === undefined) delete it.lineFloor; else it.lineFloor = o.l; it.affixes = o.a;
        qq *= 0.9;
      }
      return false;
    }
    return liftSet(it, r, q);
  }
  function unlift(a) {
    var f = a && a.lift > 1 ? a.lift : 0; if (!f) return;
    var m = {}; for (var k in a.mods) { var x = a.mods[k];
      if (k === "skills" || k === "treeSkills" || k === "allSkills") m[k] = x;
      else if (Array.isArray(x)) m[k] = x.map(function (y) { return typeof y === "number" ? Math.round(y / f) : y; });
      else m[k] = typeof x === "number" ? Math.round(x / f * 10) / 10 : x; }
    a.mods = m; delete a.lift;
  }
  function keepUp(now, prev) {
    (prev || []).forEach(function (p, i) { var a = now[i]; if (!a || !p || a.id !== p.id) return;
      for (var k in p.mods) { var x = p.mods[k], y = a.mods[k];
        if (typeof x === "number" && typeof y === "number" && y < x) a.mods[k] = x;
        else if (Array.isArray(x) && Array.isArray(y)) a.mods[k] = y.map(function (v, j) { return typeof v === "number" && typeof x[j] === "number" && v < x[j] ? x[j] : v; }); }
      if (p.lift > 1 && !(a.lift > 1)) a.lift = p.lift; });
  }
  function liftSet(it, r, q) {
    var any = false, mx = FAM().lineFloorMax || 8;
    var lf = lineFloors(it, r, q);
    if (lf) { it.lineFloor = lf; var b = famBaseMods(it); it.fixedMods = root.ABCraft && ABCraft.applyLineFloor ? ABCraft.applyLineFloor(it, b) : b; restoreDamageSwaps(it, "fixed"); any = true; }
    (it.affixes || []).forEach(function (a) {
      var qa = lineQ(it, a.mods, r); if (!(qa > 0) || qa >= q) return;
      var f = Math.min(mx, q / qa), m = {};
      for (var k in a.mods) { var x = a.mods[k];
        if (k === "skills" || k === "treeSkills" || k === "allSkills") m[k] = x;
        else if (Array.isArray(x)) m[k] = x.map(function (y) { return typeof y === "number" ? Math.max(y, Math.round(y * f)) : y; });
        else m[k] = typeof x === "number" ? Math.max(x, Math.round(x * f * 10) / 10) : x; }
      a.mods = m; a.lift = Math.round(Math.max(a.lift || 1, f) * 1000) / 1000; any = true;
    });
    if (any && root.ABCraft && ABCraft.isConsumePiece && ABCraft.isConsumePiece(it) && ABCraft.scaleUnique) ABCraft.scaleUnique(it);
    return any;
  }
  /* v88a (Scott): every capstone unique stands at Mythical with the rank's full stat lines (famLineGoal, 6 at item level 10+) and its
     effect + capstone. Saved copies: a Fabled (or lower) capstone is raised to Mythical exactly as a capstone drop is (upgradeSaved),
     a Mythical one missing lines gets them. Once per item (item.capFillV = capstoneMythical.version). Never lowers a number. */
  function capstoneLoad(it, rg) {
    var c = UD().capstoneMythical || {};
    if (!on() || c.enabled === false || !isUniq(it) || it.ashen || !isCapstoneId(it)) return false;
    var v = c.version || 1; if ((it.capFillV || 0) >= v) return false;
    it.capFillV = v; rg = rg || rng();
    var to = c.tier || "mythical";
    if (famRank(it) !== to) { if (c.upgradeSaved === false) return false; famApplyRank(it, to, null, rg, { drop: true }); return true; }
    var n = famLineGoal(it, to) - fixedLineCount(it) - affixSlots(it);
    if (n > 0) { famAddLines(it, n, rg); return true; }
    return false;
  }
  function uniqueDrop(it, rg) {
    if (!it || !isUniq(it)) return it;
    if (root.ABAffix && ABAffix.applyUniqueRules) ABAffix.applyUniqueRules(it, null, rg);
    capstoneDrop(it, rg);
    ashenFill(it, rg);
    if (liftLines(it) && root.ABCraft && ABCraft.scaleUnique) ABCraft.scaleUnique(it);
    naturalFill(it, rg);
    if (it.rarityTierV && root.ABPower && ABPower.applyDropFloors) ABPower.applyDropFloors(it, false);
    if (root.ABLeData && ABLeData.restampFamTemper) ABLeData.restampFamTemper(it);
    return it;
  }
  /* v94c (Scott Dec 21 t2039u-t2041u, N-UniqueDropAffixFill): a natural Unique drop rolls bonus legal affixes up to its
     rank's stat-line count, exactly like a Forge Rank Up to that rank (famLineGoal = power.affixCount[rank], within the item
     level's affix cap; famAddLines keeps the rank's line budget). Class weapons keep only their fixed list (v89f), Ashen
     uniques keep their own ashenFill (never filled twice). Only newly created uniques come here (uniqueDrop); saved uniques
     are not touched on load. Once per item (item.naturalFillV). */
  function naturalFill(it, rg) {
    var c = UD().naturalFill || {};
    if (!on() || c.enabled === false || !it || !isUniq(it)) return false;
    if (isClassWeaponIt(it) || isAshenIt(it)) return false;
    var v = c.version || 1; if ((it.naturalFillV || 0) >= v) return false;
    it.naturalFillV = v;
    var r = famRank(it), n = famLineGoal(it, r) - fixedLineCount(it) - affixSlots(it);
    if (n > 0) famAddLines(it, n, rg || rng());
    return true;
  }
  function famRankUp(p, it) {
    var c = canFamRankUp(p, it); if (!c.ok) return c;
    W().pay(p, c.cost); addXp(p, FAM().xp || 25);
    if (c.chance < 1 && rng()() >= c.chance) { recalc(); return { ok: true, failed: true, kind: "bad", toast: tfmt(FS("miss", "The rank didn't take. {name} is unchanged ({pct}% chance)."), { name: it.name || "", pct: Math.round(c.chance * 100) }) }; }
    var ap = famApplyRank(it, c.to, p, rng());
    if (!ap.ok) { recalc(); return { ok: false, reason: ap.reason }; }
    var added = ap.added;
    /* v94c N-UniqueSetTemper: a successful Rank Up adds temperGain[to] like normal gear (Rank Up itself costs 0 Temper) */
    if (it.temperMax == null && root.ABLeData && ABLeData.stampItem) ABLeData.stampItem(it);
    var gained = addRankTemper(it, c.to);
    recalc();
    var woke = isUniq(it) && c.to === "mythical" && root.ABEffects && ABEffects.resolvedCapstone ? ABEffects.resolvedCapstone(it) : null;
    var t = tfmt(FS("done", "{name} is now {rank}."), { name: it.name || "Item", rank: rankName(c.to) });
    if (added.length) t += " " + tfmt(FS("added", "+{lines}."), { lines: added.map(function (a) { return a.name; }).join(", ") });
    if (woke) t += " " + tfmt(FS("woke", "Capstone awake: {name}."), { name: (woke.spec && woke.spec.name) || woke.type.name || "" });
    return { ok: true, added: added, temperGain: gained, woke: !!woke, toast: t };
  }
  function baseMaxSockets(it) { var b = (D().itemBases || []).find(function (x) { return x.id === it.baseId; }); return (b && b.maxSockets) || 0; }
  function socketsBusy(it) { if (isTwin(it)) return !!(Array.isArray(it.runewords) && it.runewords[0] && it.runewords[1]); return !!(it.runeword); }
  function canPunch(p, it) {
    if (!isGear(it)) return { ok: false, reason: SKT("notGear", "Only gear takes sockets.") };
    if (socketsBusy(it)) return { ok: false, reason: "A finished runeword can't change its sockets." };
    var mx = maxSockets(it); if (!mx) return { ok: false, reason: SKT("noSockets", "This item can't hold sockets.") };
    if ((it.socketMax || 0) >= mx) return { ok: false, reason: tfmt(SKT("atMax", "Already at this item's max ({max})."), { max: mx }) };
    if (!temperOk(it, "punch")) return { ok: false, reason: temperRefusal(it, "punch") };
    var cost = ((C().sockets || {}).punch || {}).cost || {}; if (!W().canPay(p, cost)) return { ok: false, reason: "Missing materials.", cost: cost };
    return { ok: true, cost: cost, max: mx };
  }
  function punch(p, it) {
    var c = canPunch(p, it); if (!c.ok) return c;
    W().pay(p, c.cost); spendTemper(it, "punch");
    it.sockets = Array.isArray(it.sockets) ? it.sockets : []; while (it.sockets.length < (it.socketMax || 0)) it.sockets.push(null);
    it.socketMax = (it.socketMax || 0) + 1; it.sockets.push(null);
    addXp(p, ((C().sockets || {}).punch || {}).xp || 3); recalc();
    return { ok: true, toast: "Punched a socket: " + it.socketMax + " of " + c.max + "." };
  }
  function canSeal(p, it) {
    if (!isGear(it) || !(it.socketMax > 0)) return { ok: false, reason: "No socket to seal." };
    if (isTwin(it)) return { ok: false, reason: "Twin-runeword socket pairs cannot be sealed." };
    if (socketsBusy(it)) return { ok: false, reason: "A finished runeword can't change its sockets." };
    if (!(it.sockets || []).some(function (x) { return !x; })) return { ok: false, reason: "Every socket is full. Take a rune out first." };
    if (!temperOk(it, "seal")) return { ok: false, reason: temperRefusal(it, "seal") };
    var cost = ((C().sockets || {}).seal || {}).cost || {}; if (!W().canPay(p, cost)) return { ok: false, reason: "Missing materials.", cost: cost };
    return { ok: true, cost: cost };
  }
  function seal(p, it) {
    var c = canSeal(p, it); if (!c.ok) return c;
    W().pay(p, c.cost); spendTemper(it, "seal");
    var i = it.sockets.lastIndexOf(null); if (i < 0) i = it.sockets.findIndex(function (x) { return !x; }); it.sockets.splice(i, 1); it.socketMax = Math.max(0, (it.socketMax || 1) - 1);
    if (!it.socketMax) it.sockets = [];
    addXp(p, ((C().sockets || {}).seal || {}).xp || 1); recalc();
    return { ok: true, toast: "Sealed a socket: " + it.socketMax + " left." };
  }
  function uDef(it) { return root.ABURoll && ABURoll.defOf ? ABURoll.defOf(it) : null; }
  function rangeKeys(it) { var d = uDef(it); return d && d.ranges ? Object.keys(d.ranges) : []; }
  function canReroll(p, it, key) {
    if (!isUniq(it)) return { ok: false, reason: "Only uniques have ranges." };
    if (rangeKeys(it).indexOf(key) < 0) return { ok: false, reason: "That stat has no range." };
    if (!temperOk(it, "uniqueReroll")) return { ok: false, reason: temperRefusal(it, "uniqueReroll") };
    var cost = (C().uniqueReroll || {}).cost || {}; if (!W().canPay(p, cost)) return { ok: false, reason: "Missing materials.", cost: cost };
    return { ok: true, cost: cost };
  }
  function reroll(p, it, key) {
    var c = canReroll(p, it, key); if (!c.ok) return c;
    var d = uDef(it), one = ABURoll.roll({ ranges: (function () { var o = {}; o[key] = d.ranges[key]; return o; })() }, rng(), root.ABPower && ABPower.rollFloor ? ABPower.rollFloor(it) : 0);
    if (!one) return { ok: false, reason: "Ranges are off." };
    W().pay(p, c.cost); spendTemper(it, "uniqueReroll");
    if (!it.uniqueRoll) { it.uniqueRoll = {}; rangeKeys(it).forEach(function (k) { if (d.mods && d.mods[k] != null) it.uniqueRoll[k] = JSON.parse(JSON.stringify(d.mods[k])); }); }
    var before = JSON.stringify(it.uniqueRoll[key]); it.uniqueRoll[key] = one[key];
    if (root.ABCraft && ABCraft.scaleUnique) ABCraft.scaleUnique(it, p);
    addXp(p, (C().uniqueReroll || {}).xp || 5); recalc();
    return { ok: true, toast: "Rerolled: " + before + " \u2192 " + JSON.stringify(one[key]) + "." };
  }
  /* ---------- salvage ---------- */
  function protCfg() { return D().salvageProtect || {}; }
  function protList() { return protCfg().protect || []; }
  function protOn(id) {
    var list = protList(), i;
    if (!list.length) return true;
    for (i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i].on !== false;
    return true;
  }
  function charmMat() { return protCfg().charmMat || { id: "charm_dust", fallback: [1, 1], yields: {} }; }
  function allText() { return (protCfg().text || {}); }
  function isClassWeaponIt(it) {
    if (!it) return false;
    if (root.ABLeFilter && ABLeFilter.isClassWeapon) return !!ABLeFilter.isClassWeapon(it);
    if (it.classWeapon || it.superUnique) return true;
    var def = (D().uniques || []).find(function (u) { return u && (u.id === it.uniqueId); });
    return !!(def && (def.classWeapon || def.superUnique));
  }
  function sharedItems() {
    try {
      if (root.ABLeData && ABLeData.sharedItems) return ABLeData.sharedItems() || [];
      if (root.ASHBOUND && ASHBOUND.sharedItems) return ASHBOUND.sharedItems() || [];
    } catch (e) {}
    return [];
  }
  function stashUids(p) {
    var o = {}, i, j, tabs, items;
    function add(it) { if (it && it.uid) o[it.uid] = 1; }
    tabs = stashTabs(p);
    for (i = 0; i < tabs.length; i++) {
      items = (tabs[i] && tabs[i].items) || [];
      for (j = 0; j < items.length; j++) add(items[j]);
    }
    items = (p && p.cube && p.cube.items) || [];
    for (i = 0; i < items.length; i++) add(items[i]);
    items = sharedItems();
    for (i = 0; i < items.length; i++) add(items[i]);
    return o;
  }
  function salvageYield(it) {
    if (isCharm(it)) {
      var cm = charmMat(), size = it.charmSize || it.size || "small", rar = it.rarity || it.tier || "magic";
      var tab = ((cm.yields || {})[size] || {})[rar] || cm.fallback || [1, 1];
      var o = {}; o[cm.id || "charm_dust"] = tab; return o;
    }
    var sv = C().salvage || {}, tab = isUniq(it) ? sv.unique : isSet(it) ? sv.set : (sv.byRank || {})[it.rarity || it.tier] || (sv.byRank || {}).common || {};
    var out = Object.assign({}, tab || {});
    /* v94a (Scott t1875u): salvaging any Mythical item yields mythic_ember (exclusive source for Fabled -> Mythical upgrade). */
    var dispRank = (root.ABCraft && ABCraft.displayId) ? ABCraft.displayId(it) : (it.tier || it.rarity);
    if (dispRank === "mythical" || it.rarity === "mythical" || it.tier === "mythical") {
      var mm = sv.mythicalMat || { id: "mythic_ember", amount: [1, 1] };
      if (mm && mm.id) out[mm.id] = mm.amount || [1, 1];
    }
    return out;
  }
  function salvReason(key, fallback) { var r = ((C().salvage || {}).reasons) || {}; return r[key] || fallback; }
  function wornUids(p) {
    var o = {};
    function add(it) { if (it && it.uid) o[it.uid] = 1; }
    var eq = (p && p.equipment) || {};
    for (var k in eq) add(eq[k]);
    var h = p && p.hireling && p.hireling.equipment;
    if (h) for (var hk in h) add(h[hk]);
    return o;
  }
  /* Worn gear, hireling gear, charms in the pouch, and a unique in the consume slot. Bulk salvage never touches these. */
  function protectedUids(p) {
    var o = wornUids(p), i;
    var ch = (p && p.charms && p.charms.items) || [];
    for (i = 0; i < ch.length; i++) addProt(o, ch[i]);
    if (p && p.consume) addProt(o, p.consume);
    if (protOn("stash")) {
      var st = stashUids(p);
      for (i in st) o[i] = 1;
    }
    return o;
  }
  function addProt(o, it) { if (it && it.uid) o[it.uid] = 1; }
  function isProtected(p, it) { return !!(it && (it.locked || it.favorite || protectedUids(p)[it.uid])); }
  function protectWhy(p, it) {
    if (!it) return "missing";
    if (protOn("keep") && (it.locked || it.favorite)) return "keep";
    if (protOn("equipped") && wornUids(p)[it.uid]) return "equipped";
    if (protOn("consume") && p && p.consume && p.consume.uid === it.uid) return "consume";
    if (protOn("pouch") && ((p.charms && p.charms.items) || []).some(function (x) { return x && x.uid === it.uid; })) return "pouch";
    if (protOn("stash") && stashUids(p)[it.uid]) return "stash";
    if (protOn("ashen") && isAshenIt(it)) return "ashen";
    if (protOn("set") && isSet(it)) return "set";
    if (protOn("classWeapon") && isClassWeaponIt(it)) return "classWeapon";
    if (protOn("runeword") && it.runeword) return "runeword";
    if (protOn("socketed") && (it.sockets || []).some(Boolean)) return "socketed";
    return null;
  }
  function canSalvage(p, it) {
    if (!(isGear(it) || isCharm(it))) return { ok: false, reason: salvReason("gear", "Only gear can be salvaged.") };
    var why = protectWhy(p, it);
    if (why === "equipped") return { ok: false, reason: salvReason("worn", "Take it off first.") };
    if (why === "consume") return { ok: false, reason: salvReason("consume", "That unique is being consumed.") };
    if (why === "pouch") return { ok: false, reason: salvReason("pouch", "It's in your charm pouch.") };
    if (why === "keep") return { ok: false, reason: salvReason("locked", "It's locked.") };
    if (why === "stash") return { ok: false, reason: salvReason("bag", "Only items in your bag.") };
    /* v94a: unlocked set pieces CAN be salvaged individually (bulk-clear still skips them via protectWhy/eligible) */
    /* v94b (Scott Dec 21): same for unlocked Ashen uniques and Class Weapons. They stay skipped by bulk-clear
       (protectWhy -> bulkWhy -> eligible); only the single-item Salvage button is allowed. Mythicals still give a Mythic Ember. */
    /* v94a (Scott Dec 21): socketed items and runewords CAN be salvaged; every gem / rune in their sockets comes back.
       Refused only when the returned socketables would not fit (see roomForSockets). */
    if (!(p.inventory.items || []).some(function (x) { return x.uid === it.uid; })) return { ok: false, reason: salvReason("bag", "Only items in your bag.") };
    if (socketFills(it).length && !roomForSockets(p, it)) return { ok: false, reason: salvReason("socketRoom", "No room to return its socketed gems and runes. Free some bag or stash space.") };
    return { ok: true };
  }
  function closeBoxIf(uids) {
    var s = S(); if (!s || !s.ui || !s.ui.selected) return;
    var u = s.ui.selected.uid;
    if (u && (!uids || uids[u])) { s.ui.selected = null; s.ui.explain = null; }
  }
  /* v94a: filled sockets (gems and runes) of an item. */
  function socketFills(it) { return ((it && it.sockets) || []).filter(Boolean); }
  function stashGrids(p) {
    var out = [], tabs = [];
    try { tabs = stashTabs(p) || []; } catch (e) { tabs = []; }
    tabs.forEach(function (t) { if (t && Array.isArray(t.items) && out.indexOf(t) < 0) out.push(t); });
    if (p && p.stash && Array.isArray(p.stash.items) && out.indexOf(p.stash) < 0) out.push(p.stash);
    return out;
  }
  /* Dry run: take the item out of the bag (frees its cells) and try to place each socketed gem / rune in the bag, then stash tabs.
     Everything is put back exactly as it was. True when every socketable finds a spot. */
  function roomForSockets(p, it) {
    var back = socketFills(it); if (!back.length) return true;
    var inv = p.inventory, items = inv.items || [], idx = items.indexOf(it), grids = stashGrids(p);
    var put = root.ASHBOUND && ASHBOUND.putItem;
    if (!put) return true;
    if (idx >= 0) items.splice(idx, 1);
    var placed = [], ok = true;
    for (var i = 0; i < back.length && ok; i++) {
      var f = back[i], done = false;
      if (put(inv, f)) done = true;
      else for (var g = 0; g < grids.length; g++) if (put(grids[g], f)) { done = true; break; }
      if (done) placed.push(f); else ok = false;
    }
    /* mutate arrays in place (never replace inv.items): listBelow may be filtering that same array right now */
    var drop = function (arr) { for (var j = arr.length - 1; j >= 0; j--) if (placed.indexOf(arr[j]) >= 0) arr.splice(j, 1); };
    drop(inv.items);
    grids.forEach(function (t) { drop(t.items); });
    if (idx >= 0 && inv.items.indexOf(it) < 0) inv.items.splice(Math.min(idx, inv.items.length), 0, it);
    return ok;
  }
  /* Return socketables without ever losing one: bag, then stash, else drop it on the ground next to the hero. */
  function returnSocketable(p, f) {
    var put = root.ASHBOUND && ASHBOUND.putItem;
    if (put) {
      if (put(p.inventory, f)) return "bag";
      var grids = stashGrids(p);
      for (var g = 0; g < grids.length; g++) if (put(grids[g], f)) return "stash";
      var s = S();
      if (root.ASHBOUND && ASHBOUND.dropAt && s && s.player && s.world && s.mode === "play") { try { ASHBOUND.dropAt(f, s.player.x, s.player.y); return "ground"; } catch (e) {} }
    }
    if (root.ASHBOUND && ASHBOUND.give) { ASHBOUND.give(f); return "give"; }
    p.inventory.items.push(f); return "bag";
  }
  function salvage(p, it) {
    var c = canSalvage(p, it); if (!c.ok) return c;
    var y = salvageYield(it), got = {}, r = rng();
    for (var k in y) { var lo = y[k][0], hi = y[k][1], n = lo + Math.floor(r() * (hi - lo + 1)); if (n > 0) { W().addMat(p, k, n); got[k] = n; } }
    var rs = isCharm(it) ? {} : (((C().salvage || {}).rankStoneChance || {})[it.rarity] || {}); for (var q in rs) if (r() < rs[q]) { W().addMat(p, q, 1); got[q] = (got[q] || 0) + 1; }
    p.inventory.items = p.inventory.items.filter(function (x) { return x.uid !== it.uid; });
    var back = socketFills(it), where = back.map(function (ru) { return returnSocketable(p, ru); });
    if (back.length) it.sockets = (it.sockets || []).map(function () { return null; });
    addXp(p, (C().salvage || {}).xp || 2); var gone = {}; gone[it.uid] = 1; closeBoxIf(gone); recalc();
    var txt = Object.keys(got).map(function (k) { return "+" + got[k] + " " + W().matName(k); }).join(", ") || "nothing";
    return { ok: true, got: got, toast: "Salvaged " + (it.name || "item") + ": " + txt + (back.length ? " (" + back.length + (back.length === 1 ? " socketed gem or rune" : " socketed gems and runes") + " returned" + (where.indexOf("ground") >= 0 ? " to the ground" : where.indexOf("stash") >= 0 ? ", some to your stash" : " to your bag") + ")" : "") + "." };
  }
  /* v94a: bulk salvage includes unlocked socketed items / runewords (their gems and runes come back). Locked ones stay protected. */
  function bulkWhy(p, it) { var w = protectWhy(p, it); return w === "socketed" || w === "runeword" ? null : w; }
  function eligible(p, it) {
    if (!it) return false;
    if (bulkWhy(p, it)) return false;
    if (!(isNormal(it) || isCharm(it))) return false;
    if (!canSalvage(p, it).ok) return false;
    return true;
  }
  function ranksBelow(below) {
    var R = ranks(), all = (protCfg().allValue || "all");
    if (!below || below === all) return R.slice();
    var i = R.indexOf(below);
    if (i < 0) return [];
    return R.slice(0, i + 1); /* v88q: chosen rank AND all lower */
  }
  function getBelow(p) {
    var s = S(), def = protCfg().defaultBelow || "rare", key = protCfg().setting || "salvageAllBelow";
    if (s && s.settings && s.settings[key]) return s.settings[key];
    if (p && p[key]) return p[key];
    return def;
  }
  function setBelow(p, v) {
    var s = S(), key = protCfg().setting || "salvageAllBelow", R = ranks(), all = protCfg().allValue || "all";
    if (v !== all && R.indexOf(v) < 0) return getBelow(p);
    if (s) {
      s.settings = s.settings || {};
      s.settings[key] = v;
      s.pendingSave = true;
    }
    if (p) p[key] = v;
    return v;
  }
  function listBelow(p, below) {
    var allow = ranksBelow(below), set = {};
    allow.forEach(function (r) { set[r] = 1; });
    var all = (protCfg().allValue || "all");
    return (p.inventory.items || []).filter(function (it) {
      if (!eligible(p, it)) return false;
      if (below === all) return true;
      return !!set[it.rarity || it.tier];
    });
  }
  function yieldRange(items) {
    var lo = {}, hi = {}, i, y, k;
    for (i = 0; i < (items || []).length; i++) {
      y = salvageYield(items[i]);
      for (k in y) {
        lo[k] = (lo[k] || 0) + (y[k][0] || 0);
        hi[k] = (hi[k] || 0) + (y[k][1] != null ? y[k][1] : y[k][0] || 0);
      }
    }
    var keys = Object.keys(lo), text = keys.map(function (k) {
      var a = lo[k], b = hi[k], nm = W().matName(k);
      return (b > a ? a + "\u2013" + b : String(a)) + " " + nm;
    }).join(", ");
    return { lo: lo, hi: hi, text: text };
  }
  function previewBelow(p, below) {
    var items = listBelow(p, below == null ? getBelow(p) : below), yr = yieldRange(items);
    return { count: items.length, items: items, lo: yr.lo, hi: yr.hi, rangeText: yr.text, text: yr.text, below: below == null ? getBelow(p) : below };
  }
  function previewCharms(p) {
    var items = (p.inventory.items || []).filter(function (it) { return isCharm(it) && eligible(p, it); }), yr = yieldRange(items);
    return { count: items.length, items: items, lo: yr.lo, hi: yr.hi, rangeText: yr.text, text: yr.text };
  }
  function salvageList(p, items) {
    var n = 0, tot = {}, gone = {};
    (items || []).forEach(function (it) {
      var r = salvage(p, it);
      if (r.ok) { n++; gone[it.uid] = 1; for (var k in r.got) tot[k] = (tot[k] || 0) + r.got[k]; }
    });
    closeBoxIf(gone);
    var got = Object.keys(tot).map(function (k) { return "+" + tot[k] + " " + W().matName(k); }).join(", ");
    return { ok: n > 0, n: n, got: tot, reason: "Nothing to salvage.", toast: n ? "Salvaged " + n + " items: " + got + "." : "Nothing to salvage." };
  }
  function salvageMany(p, rarities) {
    var set = {};
    (rarities || []).forEach(function (r) { set[r] = 1; });
    var list = (p.inventory.items || []).filter(function (it) { return eligible(p, it) && set[it.rarity || it.tier]; });
    return salvageList(p, list);
  }
  function salvageBelow(p, below) {
    return salvageList(p, listBelow(p, below == null ? getBelow(p) : below));
  }
  function salvageCharms(p) {
    var pr = previewCharms(p), r = salvageList(p, pr.items);
    if (r.ok) r.toast = "Salvaged " + r.n + " charms: " + Object.keys(r.got).map(function (k) { return "+" + r.got[k] + " " + W().matName(k); }).join(", ") + ".";
    return r;
  }

  /* ---------- drops ---------- */
  function onKill(pl) {
    if (!on() || !pl || !pl.state || !pl.target) return;
    var s = pl.state, p = s.player, m = pl.target; if (!p || m === p) return;
    var rank = m.boss || m.rank === "boss" ? "boss" : (m.rank === "elite" || m.mini ? "elite" : (m.rank === "champion" ? "champion" : "normal"));
    var md = C().matDrops || {}, r = rng();
    for (var id in md) { var d = md[id]; if ((m.mlvl || 1) < (d.minMlvl || 0)) continue; var ch = d[rank] || 0; if (ch && r() < ch) { W().addMat(p, id, 1); if (id.indexOf("rank_stone") === 0 || rank === "boss") s.toasts.push({ text: "+1 " + W().matName(id), t: 2.5, kind: "good" }); } }
  }
  /* ---------- UI ---------- */
  function css() {
    if (cssDone || !root.document) return; cssDone = true;
    var st = document.createElement("style"); st.id = "ab-forge-style";
    st.textContent = ["#ab-bench .fpick{display:flex;gap:5px;overflow-x:auto;padding:2px 0 6px;scrollbar-width:thin}",
      "#ab-bench .fpick button{flex:0 0 auto;width:48px;height:48px;border:1px solid #4a3a28;border-radius:8px;background:#211812;position:relative;padding:2px}",
      "#ab-bench .fpick button.on{border-color:#ffb060;box-shadow:0 0 0 1px #ffb060 inset}",
      "#ab-bench .fpick button svg,#ab-bench .fpick button img{max-width:40px;max-height:40px}",
      "#ab-bench .fpick .w{position:absolute;left:2px;top:1px;font-size:8.5px;color:#ffcf96}",
      "#ab-bench .fa{display:flex;align-items:center;gap:6px;padding:3px 0;border-top:1px solid #2e241a}",
      "#ab-bench .fa .t{flex:1 1 auto;min-width:0;font-size:12px}",
      "#ab-bench .fa .c{font-size:10.5px;color:#9a8f80;white-space:nowrap}",
      "#ab-bench .facts{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}",
      "#ab-bench .facts .card{flex:1 1 210px;margin:0;padding:6px 8px;display:flex;align-items:center;gap:6px}",
      "#ab-bench .facts .card .t{flex:1 1 auto;min-width:0}",
      "#ab-bench .tchip{display:inline-block;font-size:9.5px;border-radius:4px;padding:0 4px;margin-right:4px;background:#3a2c20;color:#ffcf96}"].concat(pickCss()).join("\n");
    (document.head || document.documentElement).appendChild(st);
  }
  function pickCss() {
    var k = PK(), c = k.colors || {}, w = k.width || 252, rh = k.rowH || 46, ic = k.ico || [34, 40];
    return ["#ab-bench[data-tab=forge] .bb{overflow:hidden;display:flex;flex-direction:column;padding-bottom:4px;min-height:0}",
      "#ab-bench[data-tab=forge] .bh,#ab-bench[data-tab=forge] .wallet{flex:0 0 auto}",
      "#ab-bench[data-tab=forge] .ftest{min-height:32px;min-width:0;padding:0 8px;font-size:10px}", /* v87d: the kit chip sits in the wallet line (js/ab-forgeui.js) */
      "#ab-bench .fpl-wrap{flex:1 1 auto;min-height:0;display:flex;gap:8px}",
      "#ab-bench .fpl{flex:0 0 " + w + "px;width:" + w + "px;min-height:0;display:flex;flex-direction:column;border-right:1px solid #3a2c20;padding-right:6px}",
      "#ab-bench .fpl-flt{display:flex;flex-wrap:wrap;gap:3px;padding:0 0 4px;flex:0 0 auto}",
      "#ab-bench .fpl-chip{border:1px solid #6b5536;border-radius:14px;padding:0 6px;min-height:28px;font-size:11px;background:#2a1f17;color:#efe4d2}",
      "#ab-bench .fpl-chip.on{background:#d9772e;border-color:#ffb060;color:#1b0f06;font-weight:700}",
      "#ab-bench .fpl-list{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}",
      "#ab-bench .fpl-hd{position:sticky;top:0;z-index:2;background:#1b1410;color:" + (c.section || "#c9a46a") + ";font:700 11px Georgia,serif;letter-spacing:.06em;text-transform:uppercase;padding:3px 2px 2px}",
      "#ab-bench .fpl-hd i{font-style:normal;color:#7d6f5c;font-weight:400}",
      "#ab-bench .fpl-row{display:flex;align-items:center;gap:6px;width:100%;min-height:" + rh + "px;margin:0 0 3px;padding:2px 6px 2px 2px;text-align:left;border:1px solid #3a2c20;border-left:3px solid var(--rc,#8d7b68);border-radius:7px;background:" + (c.rowBg || "#211812") + ";color:#efe4d2}",
      "#ab-bench .fpl-row.on{border-color:" + (c.rowOn || "#ffb060") + ";border-left-color:var(--rc,#8d7b68);box-shadow:0 0 0 1px " + (c.rowOn || "#ffb060") + " inset;background:#2c1f15}",
      "#ab-bench .fpl-ico{flex:0 0 " + ic[0] + "px;width:" + ic[0] + "px;height:" + ic[1] + "px;display:flex;align-items:center;justify-content:center;border:1px solid var(--rc,#8d7b68);border-radius:5px;background:rgba(0,0,0,.35);overflow:hidden}",
      "#ab-bench .fpl-ico svg,#ab-bench .fpl-ico img{max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain;display:block}",
      "#ab-bench .fpl-tx{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;line-height:1.2}",
      "#ab-bench .fpl-nm{font-weight:700;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#ab-bench .fpl-mt{font-size:10px;color:" + (c.meta || "#a89a86") + ";white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#ab-bench .fpl-mt .sp{color:#ff9a8a;font-weight:600}",
      "#ab-bench .fpl-eq{flex:0 0 auto;font-size:9px;font-weight:700;letter-spacing:.03em;text-transform:uppercase;border-radius:4px;padding:1px 4px;background:" + (c.equippedBg || "#2f5a2a") + ";color:" + (c.equippedFg || "#c8f5b8") + "}",
      "#ab-bench .fpl-none{padding:8px 4px}",
      "#ab-bench .fcr-lines{margin:4px 0 6px;font-size:12px;line-height:1.35;color:#efe4d2}#ab-bench .fcr-lines div{display:block}#ab-bench .fcr-cost{white-space:normal}",
      "#ab-bench .fcl div.fcl-row{display:flex}#ab-bench .fcl .fcl-row .t{overflow-wrap:anywhere}#ab-bench .fcl .fcl-row .c{white-space:normal}#ab-bench .fcl .btn2{flex:0 0 auto;min-height:36px}#ab-bench .fcl-fixed{display:block}#ab-bench .fcl-hint{font-size:10.5px;margin:0 0 4px}#ab-bench .fcl-free{display:block;margin:4px 0 2px;min-height:36px;max-width:100%;white-space:normal}",
      "@media (max-height:395px){#ab-bench [data-forge-charm-card]{padding:5px 8px}#ab-bench [data-forge-charm-card] .fcl-free{margin:2px 0;min-height:26px;padding:2px 8px;font-size:11px}#ab-bench [data-forge-charm-card] .fcr-lines{margin:2px 0 3px;font-size:11.5px;line-height:1.22}#ab-bench [data-forge-charm-card] .fcl .fcl-row{padding:2px 0}#ab-bench [data-forge-charm-card] .fcl .btn2{min-height:28px;padding:2px 8px}#ab-bench [data-forge-charm-card] .fcl-hint{font-size:10px;margin:0 0 2px}#ab-bench [data-forge-charm-card] .facts .card{padding:4px 8px}}",
      "#ab-bench .fpl-main .fa .c{white-space:normal}#ab-bench .fpl-main .fa .btn2{flex:0 0 auto}",
      "#ab-bench .fpl-main{flex:1 1 auto;min-width:0;min-height:0;overflow-x:hidden;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding-right:2px}",
      /* v88p: iPhone 17 landscape — keep Salvage all + the bag list visible. The about text used to fill .bb, overflow:hidden clipped the list and the confirm, so the tab could not scroll and Salvage all looked dead. */
      "#ab-bench[data-tab=salvage] .bb{overflow:hidden;display:flex;flex-direction:column;min-height:0;padding-bottom:4px}",
      "#ab-bench .salv-toolbar{flex:0 0 auto;position:sticky;top:0;z-index:3;background:#1b1410;padding:0 0 4px}",
      "#ab-bench .salv-top{flex:0 1 auto;max-height:26%;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch}",
      "#ab-bench .salv-about{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;margin-bottom:6px}",
      "#ab-bench .salv-kept{flex:0 1 auto;max-height:24%;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;border-bottom:1px solid #3a2c20;margin-bottom:4px;padding-bottom:4px}",
      "#ab-bench .salv-list{flex:1 1 auto;min-height:88px;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}",
      "#ab-bench .salv-hd{font:700 11px Georgia,serif;letter-spacing:.06em;text-transform:uppercase;color:#c9a46a;padding:2px 2px 4px}",
      "#ab-bench .salv-row .btn2{min-height:32px}",
      "#ab-bench .salv-row .btn2.on{background:#d9772e;color:#1b0f06;font-weight:700}",
      "#ab-bench .salv-all{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px}",
      "#ab-bench .salv-all-lab{display:flex;align-items:center;gap:6px;font-size:12px;color:#efe4d2}",
      "#ab-bench .salv-all-sel{min-height:44px;min-width:120px;padding:0 8px;border:1px solid #6b5536;border-radius:8px;background:#2a1f17;color:#efe4d2;font-size:14px}",
      "#ab-bench .salv-all .btn2{min-height:44px;padding:0 14px}",
      "#ab-bench .salv-all-conf{margin:0 0 8px}",
      "#ab-bench .salv-lock{display:flex;align-items:center;gap:6px;min-height:44px;min-width:44px;padding:0 8px;flex:none;cursor:pointer;user-select:none}",
      "#ab-bench .salv-lock input{width:22px;height:22px;margin:0;accent-color:#d9772e}",
      "#ab-bench .salv-lock-ico{display:inline-block;width:14px;height:16px;flex:none;background:currentColor;color:#c4b8a4;-webkit-mask:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 14'><rect x='2' y='6' width='8' height='7' rx='1' fill='black'/><path d='M3 6V4a3 3 0 0 1 6 0v2' fill='none' stroke='black' stroke-width='1.4'/></svg>\") center/contain no-repeat;mask:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 14'><rect x='2' y='6' width='8' height='7' rx='1' fill='black'/><path d='M3 6V4a3 3 0 0 1 6 0v2' fill='none' stroke='black' stroke-width='1.4'/></svg>\") center/contain no-repeat}",
      "#ab-bench .salv-lock.on .salv-lock-ico,#ab-bench .salv-row.is-locked .nm .salv-lock-ico{color:#f0c090}",
      "#ab-bench .salv-row .nm .salv-lock-ico{width:12px;height:14px;margin-right:4px;vertical-align:-2px}"];
  }
  function modLines(mods) { try { if (root.abModLines) return root.abModLines(mods); } catch (e) {} var o = []; for (var k in mods || {}) o.push(k + " " + (Array.isArray(mods[k]) ? mods[k].join("\u2013") : JSON.stringify(mods[k]))); return o; }
  /* TTPC-85 picker: Worn (slot order) / Bag / Stash (every stash tab). Layout, labels and colours: data/forge.json picker. */
  var pf = { g: "all", r: 0 };
  function PK() { return ((D().forge || {}).picker) || {}; }
  function PT(k, d) { var t = PK().text || {}; return t[k] != null ? t[k] : d; }
  function fillT(s, o) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : m; }); }
  function stashTabs(p) { var st = p.stashTabs; if (st && Array.isArray(st.tabs) && st.tabs.length) return st.tabs; return p.stash ? [p.stash] : []; }
  function rankIdx(it) { var i = ranks().indexOf(it.tier || it.rarity); return i < 0 ? ranks().indexOf(it.rarity) : i; }
  function list(p) {
    var out = [], seen = {}, eq = p.equipment || {}, wo = PK().wornOrder || ["weapon", "offhand", "helm", "armor", "gloves", "belt", "boots", "ring1", "ring2", "amulet"];
    var keys = Object.keys(eq).sort(function (a, b) { var x = wo.indexOf(a), y = wo.indexOf(b); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y); });
    keys.forEach(function (k) { var it = eq[k]; if (it && isGear(it) && !seen[it.uid]) { out.push({ it: it, worn: true, sec: "worn", key: k }); seen[it.uid] = 1; } });
    var so = PK().slotOrder || ["weapon", "offhand", "helm", "armor", "gloves", "belt", "boots", "ring", "amulet"];
    function ord(a, b) { var x = so.indexOf(a.it.slot), y = so.indexOf(b.it.slot); x = x < 0 ? 99 : x; y = y < 0 ? 99 : y; return x - y || rankIdx(b.it) - rankIdx(a.it) || (b.it.ilvl || 0) - (a.it.ilvl || 0) || String(a.it.uid || "").localeCompare(String(b.it.uid || "")); }
    var bag = []; (p.inventory.items || []).forEach(function (it) { if (isGear(it) && !seen[it.uid]) { bag.push({ it: it, worn: false, sec: "bag" }); seen[it.uid] = 1; } });
    /* v94c N-ForgeCharmReroll: charms (pouch first, then bag, then stash) sit at the end of the Bag / Stash groups. */
    ((p.charms && p.charms.items) || []).forEach(function (it) { if (isCharm(it) && !seen[it.uid]) { bag.push({ it: it, worn: false, sec: "bag", pouch: true }); seen[it.uid] = 1; } });
    (p.inventory.items || []).forEach(function (it) { if (isCharm(it) && !seen[it.uid]) { bag.push({ it: it, worn: false, sec: "bag" }); seen[it.uid] = 1; } });
    var tabs = stashTabs(p), sta = []; tabs.forEach(function (t) { (t && t.items || []).forEach(function (it) { if (isGear(it) && !seen[it.uid]) { sta.push({ it: it, worn: false, sec: "stash", tab: tabs.length > 1 ? t.name : "" }); seen[it.uid] = 1; } }); });
    tabs.forEach(function (t) { (t && t.items || []).forEach(function (it) { if (isCharm(it) && !seen[it.uid]) { sta.push({ it: it, worn: false, sec: "stash", tab: tabs.length > 1 ? t.name : "" }); seen[it.uid] = 1; } }); });
    return out.concat(bag.sort(ord), sta.sort(ord));
  }
  function findAny(p, uid) { var r = list(p).find(function (x) { return x.it.uid === uid; }); return r ? r.it : W().findItem(p, uid); }
  function group() { var gs = PK().groups || [{ id: "all", label: "All" }]; if (pf.g === "charm") return { id: "charm", label: charmText("chip", "Charms"), slots: ["charm"] }; return gs.find(function (g) { return g.id === pf.g; }) || gs[0]; }
  function steps() { return PK().rankSteps || [[null, "Any rank"]]; }
  function passes(r) {
    var g = group(); if (g && g.slots && g.slots.indexOf(isCharm(r.it) ? "charm" : r.it.slot) < 0) return false;
    if (isCharm(r.it)) return true;
    var st = steps()[pf.r] || steps()[0]; if (st && st[0]) { var need = ranks().indexOf(st[0]), have = rankIdx(r.it); if (have >= 0 && have < need) return false; }
    return true;
  }
  function slotLabel(r) { var L = PK().slotLabels || {}; return L[r.key] || L[r.it.slot] || ((D().slotNames || {})[r.it.slot]) || r.it.slot || ""; }
  function rowHtml(r, on) {
    var it = r.it, oc = root.ABCraft && ABCraft.outline ? ABCraft.outline(it) : "#8d7b68", nc = root.ABCraft && ABCraft.nameColor ? ABCraft.nameColor(it) : "#efe4d2";
    if (isCharm(it)) {
      var cm = [esc(charmSizeLabel(it)), esc(fillT(PT("ilvl", "iL {n}"), { n: it.ilvl || 1 }))];
      if (r.pouch) cm.push(esc(charmText("inPouch", "Pouch")));
      if (r.tab) cm.push(esc(r.tab));
      return '<button type="button" data-bench-act="pick" data-uid="' + esc(it.uid) + '" data-sec="' + r.sec + '" data-forge-charm="' + esc(it.uid) + '" class="fpl-row ' + esc(root.ABBench && ABBench.itemCls ? ABBench.itemCls(it) : "") + (on ? " on" : "") + '" style="--rc:' + esc(oc) + '" title="' + esc(it.name) + '">' +
        '<span class="fpl-ico">' + W().icon(it) + "</span>" +
        '<span class="fpl-tx"><span class="fpl-nm" style="color:' + esc(nc) + '">' + esc(it.name) + '</span><span class="fpl-mt">' + cm.join(" · ") + "</span></span>" +
        (r.pouch ? '<span class="fpl-eq">' + esc(charmText("inPouch", "Pouch")) + "</span>" : "") + "</button>";
    }
    var meta = [esc(slotLabel(r)), esc(fillT(PT("ilvl", "iL {n}"), { n: it.ilvl || 1 }))];
    if (temperGear(it) && it.temperMax) meta.push(it.temper ? esc(fillT(PT("temper", "Temper {t}/{m}"), { t: it.temper | 0, m: it.temperMax })) : '<b class="sp">' + esc(PT("spent", "Spent")) + "</b>");
    else if (!temperGear(it)) meta.push(esc(PT("noTemper", "No Temper")));
    if (r.tab) meta.push(esc(r.tab));
    return '<button type="button" data-bench-act="pick" data-uid="' + esc(it.uid) + '" data-sec="' + r.sec + '" class="fpl-row ' + esc(root.ABBench && ABBench.itemCls ? ABBench.itemCls(it) : "") + (on ? " on" : "") + '" style="--rc:' + esc(oc) + '" title="' + esc(it.name) + '">' +
      '<span class="fpl-ico">' + W().icon(it) + (root.ABRarityGlow && ABRarityGlow.iconHtml ? ABRarityGlow.iconHtml(it) : "") + (root.ABWear ? ABWear.cellHtml(it) : "") + "</span>" + /* v86 rarity ladder overlay + unwearable lock (js/ab-wear.js) */
      '<span class="fpl-tx"><span class="fpl-nm" style="color:' + esc(nc) + '">' + esc(it.name) + '</span><span class="fpl-mt">' + meta.join(" \u00b7 ") + "</span></span>" +
      (r.worn ? '<span class="fpl-eq">' + esc(PT("equipped", "Equipped")) + "</span>" : "") + "</button>";
  }
  function pickerHtml(p, l) {
    var gs = PK().groups || [], st = steps(), cur = st[pf.r] || st[0];
    var h = '<div class="fpl"><div class="fpl-flt">' + gs.concat(gs.some(function (g) { return g.id === "charm"; }) ? [] : [{ id: "charm", label: charmText("chip", "Charms"), slots: ["charm"] }]).map(function (g) { return '<button type="button" class="fpl-chip' + (g.id === pf.g ? " on" : "") + '" data-bench-act="fpl-slot" data-v="' + esc(g.id) + '">' + esc(g.label) + "</button>"; }).join("") +
      (st.length > 1 ? '<button type="button" class="fpl-chip fpl-rk' + (pf.r ? " on" : "") + '" data-bench-act="fpl-rank">' + esc(cur[1]) + "</button>" : "") + '</div><div class="fpl-list" data-keep="fpl-list-' + esc(pf.g) + "-" + pf.r + '">';
    var any = false;
    [["worn", PT("worn", "Worn")], ["bag", PT("bag", "Bag")], ["stash", PT("stash", "Stash")]].forEach(function (s) {
      var rows = l.filter(function (r) { return r.sec === s[0] && passes(r); }); if (!rows.length) return; any = true;
      h += '<div class="fpl-sec" data-sec="' + s[0] + '"><div class="fpl-hd">' + esc(s[1]) + ' <i>' + rows.length + "</i></div>" + rows.map(function (r) { return rowHtml(r, r.it.uid === sel); }).join("") + "</div>";
    });
    if (!any) h += '<div class="mut fpl-none">' + esc(PT("empty", "Nothing matches this filter.")) + "</div>";
    return h + "</div></div>";
  }
  function costHtml(p, cost) { return cost ? W().costText(p, cost) : ""; }
  function lvlHtml(p) {
    var t = lvlTable(), l = craftLevel(p), xp = p.craftXp || 0, nx = t[l + 1];
    return '<div class="mut" style="margin-bottom:4px">Crafting level <b style="color:#ffcf96">' + l + "</b>" + (nx != null ? " \u00b7 " + fmt(xp) + " / " + fmt(nx) + " XP" : " \u00b7 max") + "</div>";
  }
  function btn(act, label, c, extra) { return '<button type="button" class="btn2' + (c && c.ok ? " pri" : "") + '" data-bench-act="' + act + '"' + (extra || "") + (c && c.ok ? "" : " disabled") + ">" + label + "</button>"; }
  /* v93x: rolled-line rows (Hone / Reforge) for normal items and the rolled lines of uniques / sets; Sockets card for any gear. */
  function affixRowsHtml(p, it) {
    var h = "";
    (it.affixes || []).forEach(function (a, i) {
        var ch = canHone(p, it, i), cr = canReforge(p, it, i), to = ch.to || honeTarget(it, i);
        h += '<div class="fa" data-forge-affix="' + i + '"><div class="t"><span class="tchip">T' + (a.tier || tierFor(defOf(a) || a)) + "</span>" + esc(modLines(root.ABPower ? ABPower.scaleMods(it, a.mods) : a.mods).join(", ")) +
          '<div class="c">' + (to ? "Hone \u2192 T" + to.tier + (honeChance(it, to) < 1 ? " \u00b7 " + Math.round(100 * honeChance(it, to)) + "%" : "") + ": " + costHtml(p, honeCost(to)) + (ch.ok || !ch.reason || ch.reason === "Missing materials." ? "" : " \u00b7 " + esc(ch.reason)) : "Top tier") + " \u00b7 Reforge: " + costHtml(p, (C().reforge || {}).cost) + " " + poolButton("reforge", i) + "</div></div>" +
          btn("hone", "Hone", ch, ' data-i="' + i + '"') + btn("reforge", "Reforge", cr, ' data-i="' + i + '"') + "</div>";
      });
    return h;
  }
  function sockCardHtml(p, it) {
    var cp = canPunch(p, it), cs = canSeal(p, it), mx = maxSockets(it), n = it.socketMax || 0, used = (it.sockets || []).filter(Boolean).length;
    var head = tfmt(SKT("head", "{used} / {n} filled · max {max}"), { used: used, n: n, max: mx });
    var open = n > 0 && used < n && root.ABSocket && ABSocket.open;
    var note = isJewel(it) || isUniq(it) || isSet(it) ? ' <span class="mut">' + esc(SKT("gemsOnly", "Gems and runes; runewords need a normal weapon or armor.")) + "</span>" : "";
    return '<div class="card" data-forge-sockets="' + esc(it.uid) + '"><div class="t"><b>' + esc(SKT("label", "Sockets")) + '</b> <span class="mut fsk-head">' + esc(head) + '</span><div class="mut">Punch: ' + (cp.ok || cp.reason === "Missing materials." ? costHtml(p, ((C().sockets || {}).punch || {}).cost) : esc(cp.reason)) + note + "</div></div>" +
      btn("punch", "Punch", cp) + btn("seal", "Seal", cs) + (open ? '<button type="button" class="btn2 pri" data-abs-act="open" data-uid="' + esc(it.uid) + '">' + esc(SKT("socketBtn", "Socket gem")) + "</button>" : "") + "</div>";
  }
  function famForgeHtml(p, it) {
    if (!affixForgeable(it) || !(it.affixes || []).length) return '<div class="mut">' + esc(FFT("noRolled", "No rolled lines to Reforge or Hone. Fixed lines stay locked.")) + "</div>";
    return '<div class="mut">' + esc(FFT("rolledHead", "Rolled lines: Reforge / Hone (spends Temper). Fixed lines stay locked.")) + "</div>" + affixRowsHtml(p, it);
  }

  /* v94b N-SwapElement (Scott Dec 21): swap flat elemental damage between Fire/Cold/Lightning/Poison on non-themed items;
     r454 (Scott Dec 31): on elementally themed uniques/sets only fixed lines of the item's own theme element are blocked; rolled lines always swap.
     r387 N-SwapElementPhysical (Scott Dec 28): Physical is the fifth choice, both ways. Conversion is in data/forge.json swapDamage. */
  var SWAP_ELEMS = [
    { key: "fireDamage", label: "Fire", grp: "fire", color: "#ff9a62" },
    { key: "coldDamage", label: "Cold", grp: "cold", color: "#8fd4f8" },
    { key: "lightningDamage", label: "Lightning", grp: "light", color: "#ffe078" },
    { key: "poisonDamage", label: "Poison", grp: "poison", color: "#8fe08a" },
    { key: "physicalDamage", label: "Physical", grp: "phys", color: "#f0e2c4" }
  ];
  var SINGLE_ELEM_PCT = ["fireDamagePercent", "coldDamagePercent", "lightningDamagePercent", "poisonDamagePercent"];
  function isElemLocked(it) {
    if (!it) return false;
    if (it.elemLocked) return true;
    var u = isUniq(it) ? uDef(it) : null;
    if (u) {
      if (u.elemLocked) return true;
      for (var i = 0; i < SINGLE_ELEM_PCT.length; i++) if (u.mods && u.mods[SINGLE_ELEM_PCT[i]] != null) return true;
    }
    if (isSet(it)) {
      var si = (D().setItems || []).find(function (x) { return x.id === it.setItemId; });
      if (si) {
        if (si.elemLocked) return true;
        for (var j = 0; j < SINGLE_ELEM_PCT.length; j++) if (si.mods && si.mods[SINGLE_ELEM_PCT[j]] != null) return true;
      }
      var sb = (D().setBonuses || {})[it.setId];
      if (sb && sb.elemLocked) return true;
      if (sb && Array.isArray(sb.bonuses)) {
        for (var b = 0; b < sb.bonuses.length; b++) {
          var bm = sb.bonuses[b] && sb.bonuses[b].mods;
          if (bm) for (var k = 0; k < SINGLE_ELEM_PCT.length; k++) if (bm[SINGLE_ELEM_PCT[k]] != null) return true;
        }
      }
    }
    return false;
  }
  /* The theme comes from the item definition, never from the element a rolled line currently shows. */
  function themeOfDef(d) {
    if (!d) return null;
    var valid = ["fire", "cold", "lightning", "poison"];
    var tags = [d.lockedFlatElem, d.elemTheme, d.elemFrom];
    for (var i = 0; i < tags.length; i++) if (valid.indexOf(tags[i]) >= 0) return tags[i];
    for (var j = 0; j < valid.length; j++) if (d.mods && d.mods[valid[j] + "DamagePercent"] != null) return valid[j];
    return null;
  }
  function themeDefs(it) {
    var u = isUniq(it) ? uDef(it) || (D().uniques || []).find(function (x) { return x.id === it.uniqueId; }) || null : null;
    var si = !u && isSet(it) ? (D().setItems || []).find(function (x) { return x.id === it.setItemId; }) || null : null;
    var sid = si ? si.setId || it.setId : it.setId;
    var sb = !u && isSet(it) ? (D().setBonuses || {})[sid] || null : null;
    return { u: u, si: si, sb: sb, sid: sid, def: u || si };
  }
  function hasTheme(d) {
    if (!d) return false;
    if (d.elemLocked) return true;
    if (d.mods && SINGLE_ELEM_PCT.some(function (k) { return d.mods[k] != null; })) return true;
    return !!(Array.isArray(d.bonuses) && d.bonuses.some(function (b) {
      return b && b.mods && SINGLE_ELEM_PCT.some(function (k) { return b.mods[k] != null; });
    }));
  }
  function itemSwapTheme(it) {
    if (!it) return null;
    var t = themeDefs(it), d = t.def;
    /* Canonical definitions decide whether a unique or set piece is themed; old saved copies need no migration. */
    if (!d) {
      if (t.sb && hasTheme(t.sb)) { /* Fall through to the set's theme. */ }
      else if ((isUniq(it) || isSet(it)) && hasTheme(it)) return { def: null, theme: themeOfDef(it) };
      else return null;
    } else if (!hasTheme(d) && !hasTheme(t.sb)) return null;

    var theme = (hasTheme(d) ? themeOfDef(d) : null) || themeOfDef(t.sb);
    if (!theme && t.sb) {
      var counts = {};
      function add(e) { if (["fire", "cold", "lightning", "poison"].indexOf(e) >= 0) counts[e] = (counts[e] || 0) + 1; }
      (t.sb.bonuses || []).forEach(function (b) {
        if (!b) return;
        if (b.effect) add(b.effect.element);
        ["fire", "cold", "lightning", "poison"].forEach(function (e) {
          if (b.mods && (b.mods[e + "Damage"] != null || b.mods[e + "DamagePercent"] != null)) add(e);
        });
      });
      (D().setItems || []).forEach(function (x) {
        if (x.setId !== t.sid) return;
        add(themeOfDef(x));
        ["fire", "cold", "lightning", "poison"].forEach(function (e) { if (x.mods && Array.isArray(x.mods[e + "Damage"])) add(e); });
      });
      var best = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
      if (best.length && (best.length === 1 || counts[best[0]] > counts[best[1]])) theme = best[0];
    }
    if (!theme) theme = themeOfDef(d);
    if (!theme && d && d.mods) {
      var own = ["fire", "cold", "lightning", "poison"].filter(function (e) { return Array.isArray(d.mods[e + "Damage"]); });
      if (own.length === 1) theme = own[0];
    }
    return { def: d, theme: theme };
  }
  var swapPick = null;
  function swCopy(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function swSame(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function swRatio() { var c = (D().forge || {}).swapDamage || {}; return c.physicalPerElemental > 0 ? +c.physicalPerElemental : 0.45; }
  function swField(where) { return where === "fixed" ? "fixedMods" : "implicit"; }
  function swRecords(it, where) { return (it && it.damageSwaps && it.damageSwaps[where]) || []; }
  function swRecord(it, info) {
    if (info.where === "affix") { var a = it.affixes[info.idx]; return a && a.damageSwap && a.damageSwap.currentKey === info.key ? a.damageSwap : null; }
    return swRecords(it, info.where).find(function (r) { return r.currentKey === info.key; }) || null;
  }
  function swConvert(r, key) {
    if (key === r.sourceKey) return r.source.slice();
    var fromP = r.sourceKey === "physicalDamage", toP = key === "physicalDamage";
    var k = fromP === toP ? 1 : toP ? r.ratio : 1 / r.ratio;
    if (k === 1) return r.source.slice();
    return r.source.map(function (x) {
      var n = Math.round(x) === x ? Math.round(x * k) : Math.round(x * k * 10) / 10;
      return x > 0 ? Math.max(1, n) : n;
    });
  }
  function swLine(info) { return info.where === "affix" ? "affix:" + info.idx : info.where + ":" + info.key; }
  function swapLines(it) {
    if (!it || !isGear(it)) return [];
    var elem = SWAP_ELEMS.filter(function (e) { return e.key !== "physicalDamage"; }).map(function (e) { return e.key; });
    var aff = Array.isArray(it.affixes) ? it.affixes : [], out = [], seen = {};
    function add(where, idx, key) {
      var bag = where === "affix" ? aff[idx] && aff[idx].mods : it[swField(where)];
      if (!bag || !Array.isArray(bag[key])) return;
      var o = where === "affix" ? { where: where, idx: idx, key: key, val: bag[key] } : { where: where, key: key, val: bag[key] };
      var id = swLine(o); if (!seen[id]) { seen[id] = 1; out.push(o); }
    }
    /* The first line is the same elemental line the Forge selected before Physical was added. */
    var legacy = null;
    aff.some(function (a, i) { return a && a.mods && elem.some(function (k) { if (Array.isArray(a.mods[k])) { legacy = ["affix", i, k]; return true; } return false; }); });
    ["fixed", "implicit"].forEach(function (w) {
      if (!legacy) elem.some(function (k) { var b = it[swField(w)]; if (b && Array.isArray(b[k])) { legacy = [w, 0, k]; return true; } return false; });
    });
    if (legacy) add(legacy[0], legacy[1], legacy[2]);
    aff.forEach(function (a, i) { elem.forEach(function (k) { add("affix", i, k); }); });
    ["fixed", "implicit"].forEach(function (w) { elem.forEach(function (k) { add(w, 0, k); }); });
    aff.forEach(function (a, i) {
      if (!a || !a.mods || !Array.isArray(a.mods.physicalDamage)) return;
      var d = defOf(a);
      var rolled = a.prefix === true || (a.prefix !== false && d && pools().pre.indexOf(d) >= 0);
      if ((a.damageSwap && a.damageSwap.currentKey === "physicalDamage") || (rolled && !a.fixed && !a.implicit && !isClassWeaponIt(it))) add("affix", i, "physicalDamage");
    });
    ["fixed", "implicit"].forEach(function (w) {
      swRecords(it, w).forEach(function (r) { if (r.currentKey === "physicalDamage") add(w, 0, "physicalDamage"); });
    });
    if (!legacy) {
      /* With no elemental line left, prefer a line the player already swapped. */
      var was = out.find(function (o) { return !!swRecord(it, o); });
      if (was) out = [was].concat(out.filter(function (o) { return o !== was; }));
    }
    return out;
  }
  function flatElemInfo(it, line) {
    var all = swapLines(it);
    if (line != null && line !== "") return all.find(function (x) { return swLine(x) === line; }) || null;
    return all.find(function (x) { return !isSwapLineLocked(it, x); }) || all[0] || null;
  }
  function isSwapLineLocked(it, info) {
    if (!it || !info) return false;
    var a = info.where === "affix" && it.affixes ? it.affixes[info.idx] : null;
    if (info.where === "affix" && !(a && (a.fixed || a.implicit))) return false;
    var t = itemSwapTheme(it);
    if (!t) return false;
    var rec = swRecord(it, info), original = rec && rec.sourceKey ? rec.sourceKey : info.key;
    if (!rec && t.theme) {
      var base = null;
      if (info.where === "fixed" && t.def) base = t.def.mods || null;
      if (info.where === "implicit") {
        var b = (D().itemBases || []);
        if (!Array.isArray(b)) b = Object.keys(b).map(function (k) { return Object.assign({ id: k }, b[k]); });
        var bd = b.find(function (x) { return x && x.id === it.baseId; });
        if (bd && bd.implicit && typeof bd.implicit === "object") base = bd.implicit;
      }
      /* Element-to-element swaps of fixed lines may not leave a swap record. Recover the original line from the definition. */
      if (base && base[info.key] == null) {
        var bag = info.where === "affix" ? a.mods : it[swField(info.where)];
        var missing = SWAP_ELEMS.map(function (e) { return e.key; }).filter(function (k) {
          return Array.isArray(base[k]) && (!bag || bag[k] == null);
        });
        if (missing.length === 1) original = missing[0];
      }
    }
    if (!t.theme) return true;
    if (original !== t.theme + "Damage") return false;
    return true;
  }
  function swapCost() { return (C().reforge && C().reforge.cost) || { gold: 40, ember_dust: 2 }; }
  function swDuplicate(it, info, targetKey) {
    var found = false;
    (Array.isArray(it.affixes) ? it.affixes : []).forEach(function (a, i) {
      if (a && a.mods && a.mods[targetKey] != null && !(info.where === "affix" && info.idx === i && info.key === targetKey)) found = true;
    });
    ["fixed", "implicit"].forEach(function (w) {
      var bag = it[swField(w)];
      if (bag && bag[targetKey] != null && !(info.where === w && info.key === targetKey)) found = true;
    });
    return found;
  }
  function canSwapElement(p, it, targetKey, line) {
    var info = flatElemInfo(it, line);
    if (!info) return { ok: false, reason: line ? "That damage line is no longer available to swap." : "Item has no flat damage line to swap." };
    if (isSwapLineLocked(it, info)) {
      var fixedEl = SWAP_ELEMS.find(function (e) { return e.key === info.key; });
      var theme = itemSwapTheme(it);
      var themeEl = theme && theme.theme ? SWAP_ELEMS.find(function (e) { return e.key === theme.theme + "Damage"; }) : fixedEl;
      return { ok: false, locked: true, reason: "Theme-locked fixed " + (themeEl ? themeEl.label + " " : "") + "damage cannot be swapped." };
    }
    var target = SWAP_ELEMS.find(function (e) { return e.key === targetKey; });
    if (targetKey && !target) return { ok: false, reason: "Unknown damage type." };
    if (targetKey && targetKey === info.key) return { ok: false, reason: "Already " + target.label + " damage." };
    if (targetKey && swDuplicate(it, info, targetKey)) return { ok: false, duplicate: true, reason: "This item already has a " + target.label + " damage line." };
    if (temperGear(it) && !temperOk(it, "swapElement")) return { ok: false, reason: temperRefusal(it, "swapElement") };
    if (!W().canPay(p, swapCost())) return { ok: false, reason: "Missing materials." };
    return { ok: true, info: info };
  }
  function swSetRecord(it, info, rec) {
    if (info.where === "affix") {
      var a = it.affixes[info.idx];
      if (rec) a.damageSwap = rec; else delete a.damageSwap;
      return;
    }
    var old = swRecord(it, info), list = swRecords(it, info.where).filter(function (r) { return r !== old; });
    if (rec) list.push(rec);
    it.damageSwaps = Object.assign({}, it.damageSwaps || {});
    if (list.length) it.damageSwaps[info.where] = list;
    else delete it.damageSwaps[info.where];
    if (!Object.keys(it.damageSwaps).length) delete it.damageSwaps;
  }
  function swAffixHone(a) { return !!(a && a.damageSwap && a.mods && Array.isArray(a.mods[a.damageSwap.currentKey])); }
  function swGrow(v, st) {
    var out = v.map(function (x) { return Math.max(x, Math.round(x * (1 + st))); });
    if (out.every(function (x, i) { return x === v[i]; })) out[out.length - 1] = Math.floor(v[v.length - 1]) + 1;
    return out;
  }
  function swHoneAffix(a, tier, st, upgrade) {
    var r = a.damageSwap, key = r.currentKey, before = a.mods[key].slice();
    if (upgrade && upgrade.sourceUpgrade) {
      var ud = upgrade.sourceUpgrade, made = mkAffix(ud, a.prefix, a.roll || 1);
      var uv = made.mods[r.sourceKey];
      if (a.doubleSlot && root.ABAffix && ABAffix.scaleHeavyMods) uv = ABAffix.scaleHeavyMods(ud.mods, a.doubleSlotMul || 1, a.roll || 1)[r.sourceKey];
      r.source = uv.map(function (x, i) { return Math.max(x, r.source[i]); });
      r.naturalSource = r.source.slice();
      r.original = { id: ud.id, name: ud.name };
      a.level = ud.level || a.level;
      if (upgrade.showDef) { a.id = upgrade.showDef.id; a.name = upgrade.showDef.name; }
      delete a.honed; delete a.honeMul;
    } else {
      r.source = swGrow(r.source, st);
      a.honed = (a.honed || 0) + 1;
      a.honeMul = Math.round(((a.honeMul || 1) + st) * 1000) / 1000;
    }
    r.storedSource = r.source.slice();
    var next = swConvert(r, key).map(function (x, i) { return Math.max(x, before[i]); });
    if (next.every(function (x, i) { return x === before[i]; })) next[next.length - 1] = Math.floor(before[next.length - 1]) + 1;
    r.current = next.slice(); r.modified = true;
    if (r.naturalSource) { r.natural = {}; r.natural[key] = swConvert({ sourceKey: r.sourceKey, source: r.naturalSource, ratio: r.ratio }, key); }
    a.mods = Object.assign({}, a.mods); a.mods[key] = next.slice();
    if (a.rolled && a.rolled[key] != null) { a.rolled = Object.assign({}, a.rolled); a.rolled[key] = next.slice(); }
    a.tier = tier;
  }
  /* Reapply saved swaps after a unique, set piece or implicit is rebuilt from its definition. */
  function restoreDamageSwaps(it, rebuilt) {
    if (!it || !it.damageSwaps) return it;
    ["fixed", "implicit"].forEach(function (w) {
      if (rebuilt && rebuilt !== w) return;
      var list = swRecords(it, w), field = swField(w), bag = it[field];
      if (!list.length || !bag) return;
      if (!rebuilt && list.every(function (r) { return swSame(bag[r.currentKey], r.current); })) return;
      var active = list.filter(function (r) { return Array.isArray(bag[r.sourceKey]); });
      if (!active.length) return;
      var out = Object.assign({}, bag);
      active.forEach(function (r) { delete out[r.sourceKey]; });
      active.forEach(function (r) {
        if (out[r.currentKey] != null) { out[r.sourceKey] = bag[r.sourceKey]; return; }
        r.source = bag[r.sourceKey].slice(); r.storedSource = r.source.slice();
        r.current = swConvert(r, r.currentKey);
        out[r.currentKey] = r.current.slice();
      });
      it[field] = out;
    });
    return it;
  }
  function consumeDamageSwaps(it, factor, scale) {
    if (!it || !it.damageSwaps || !it.fixedMods) return;
    swRecords(it, "fixed").forEach(function (r) {
      var b = {}; b[r.sourceKey] = r.source;
      r.source = scale(b, factor)[r.sourceKey].slice(); r.storedSource = r.source.slice();
      r.current = swConvert(r, r.currentKey);
      it.fixedMods = Object.assign({}, it.fixedMods); it.fixedMods[r.currentKey] = r.current.slice();
    });
  }
  function swapElement(p, it, targetKey, line) {
    var ck = canSwapElement(p, it, targetKey, line);
    if (!ck.ok) return ck;
    var info = ck.info, tgt = SWAP_ELEMS.find(function (e) { return e.key === targetKey; });
    if (!tgt) return { ok: false, reason: "Unknown damage type." };
    W().pay(p, swapCost());
    if (temperGear(it)) spendTemper(it, "swapElement");

    var existing = swRecord(it, info);
    if (existing || info.key === "physicalDamage" || targetKey === "physicalDamage") {
      var r = existing ? swCopy(existing) : null, a0 = info.where === "affix" ? it.affixes[info.idx] : null;
      var effective = info.val;
      if (a0 && root.ABFeel && ABFeel.affixMods) {
        var em = ABFeel.affixMods(a0, it.slot);
        if (em && Array.isArray(em[info.key])) effective = em[info.key];
      }
      if (r && !swSame(effective, r.current)) {
        /* A later upgrade changed this line; carry that change into the saved source. */
        r.source = r.source.map(function (x, i) {
          var prev = r.current && r.current[i];
          return prev ? Math.round(x * effective[i] / prev * 10) / 10 : x;
        });
        r.storedSource = r.source.slice(); r.modified = true;
      }
      if (!r) {
        r = { v: 1, sourceKey: info.key, source: effective.slice(), storedSource: info.val.slice(), ratio: swRatio(), currentKey: info.key };
        if (a0) {
          r.original = { id: a0.id, name: a0.name };
          if (a0.rolled && a0.rolled[info.key] != null) r.originalRolled = swCopy(a0.rolled[info.key]);
        }
        if (info.where === "fixed") {
          var def = isUniq(it) ? uDef(it) : isSet(it) ? (D().setItems || []).find(function (x) { return x.id === it.setItemId; }) : null;
          if (def && def.mods && def.mods[info.key] == null) {
            var missing = SWAP_ELEMS.map(function (e) { return e.key; }).filter(function (k) {
              return Array.isArray(def.mods[k]) && it.fixedMods[k] == null;
            });
            if (missing.length === 1) r.sourceKey = missing[0];
          }
          if (r.sourceKey !== info.key && it.uniqueRoll && it.uniqueRoll[info.key] != null) {
            it.uniqueRoll = Object.assign({}, it.uniqueRoll);
            it.uniqueRoll[r.sourceKey] = swCopy(it.uniqueRoll[info.key]);
            delete it.uniqueRoll[info.key];
          }
        }
      }
      var value = swConvert(r, targetKey), back = targetKey === r.sourceKey;
      var stored = back && !r.modified && r.storedSource ? r.storedSource.slice() : value.slice();
      r.currentKey = targetKey; r.current = value.slice();

      if (a0) {
        var nm0 = Object.assign({}, a0.mods); delete nm0[info.key]; nm0[targetKey] = stored.slice();
        a0.mods = nm0;
        if (a0.rolled && a0.rolled[info.key] != null) {
          a0.rolled = Object.assign({}, a0.rolled);
          delete a0.rolled[info.key];
          a0.rolled[targetKey] = back && !r.modified && r.originalRolled != null ? swCopy(r.originalRolled) : value.slice();
        }
        if (back && r.original) {
          a0.id = r.original.id; a0.name = r.original.name;
        } else {
          var pool0 = (a0.prefix === false ? D().suffixes || [] : D().prefixes || []).filter(function (x) { return x.group === tgt.grp && x.mods && x.mods[targetKey]; })
            .sort(function (x, y) { return Math.abs((x.tier || 1) - (a0.tier || 1)) - Math.abs((y.tier || 1) - (a0.tier || 1)); });
          if (pool0[0]) { a0.id = pool0[0].id; a0.name = pool0[0].name; }
        }
        if (a0.overBudget && a0.overBudget.mods) {
          /* The item is now using the visible conversion; don't let an old load backup restore another damage type. */
          var obr = swCopy(a0.overBudget);
          if (Array.isArray(obr.mods[info.key])) {
            var oldBase = { sourceKey: info.key, source: obr.mods[info.key], ratio: r.ratio };
            delete obr.mods[info.key]; obr.mods[targetKey] = swConvert(oldBase, targetKey);
            a0.overBudget = obr;
          }
        }
        if (!r.naturalSource) {
          var oldDef = defOf({ id: r.original ? r.original.id : a0.id });
          var natural = oldDef && oldDef.mods && Array.isArray(oldDef.mods[r.sourceKey]) && a0.honed > 0 ? oldDef.mods[r.sourceKey] : r.source;
          r.naturalSource = natural.slice();
        }
        r.natural = {}; r.natural[targetKey] = swConvert({ sourceKey: r.sourceKey, source: r.naturalSource, ratio: r.ratio }, targetKey);
        if (!r.modified) delete r.modified;
        swSetRecord(it, info, back && !r.modified && !a0.overBudget ? null : r);
        info.nextLine = "affix:" + info.idx;
      } else {
        var field0 = swField(info.where), bag0 = Object.assign({}, it[field0]);
        delete bag0[info.key]; bag0[targetKey] = stored.slice(); it[field0] = bag0;
        swSetRecord(it, info, back ? null : r);
        info.nextLine = info.where + ":" + targetKey;
      }
    } else if (info.where === "affix") {
      var a = it.affixes[info.idx], oldVal = a.mods[info.key];
      var nm = Object.assign({}, a.mods); delete nm[info.key]; nm[targetKey] = [oldVal[0], oldVal[1]];
      a.mods = nm;
      var pool = (D().prefixes || []).filter(function (x) { return x.group === tgt.grp; }).sort(function (x, y) { return Math.abs((x.tier || 1) - (a.tier || 1)) - Math.abs((y.tier || 1) - (a.tier || 1)); });
      if (pool[0]) { a.id = pool[0].id; a.name = pool[0].name; }
      if (a.rolled && a.rolled[info.key]) { a.rolled[targetKey] = a.rolled[info.key]; delete a.rolled[info.key]; }
      info.nextLine = "affix:" + info.idx;
    } else if (info.where === "fixed") {
      var fm = Object.assign({}, it.fixedMods), fv = fm[info.key];
      delete fm[info.key]; fm[targetKey] = [fv[0], fv[1]];
      it.fixedMods = fm;
      if (it.uniqueRoll && it.uniqueRoll[info.key]) { it.uniqueRoll[targetKey] = it.uniqueRoll[info.key]; delete it.uniqueRoll[info.key]; }
      info.nextLine = "fixed:" + targetKey;
    } else if (info.where === "implicit") {
      var im = Object.assign({}, it.implicit), iv = im[info.key];
      delete im[info.key]; im[targetKey] = [iv[0], iv[1]];
      it.implicit = im;
      info.nextLine = "implicit:" + targetKey;
    }
    addXp(p, 8);
    recalc();
    return { ok: true, line: info.nextLine, toast: "Changed flat damage to " + tgt.label + " damage.", kind: "good" };
  }
  function swLineText(info, it) {
    var e = SWAP_ELEMS.find(function (x) { return x.key === info.key; });
    var val = info.val;
    if (info.where === "affix" && root.ABFeel && ABFeel.affixMods) {
      var em = ABFeel.affixMods(it.affixes[info.idx], it.slot);
      if (em && Array.isArray(em[info.key])) val = em[info.key];
    }
    return (e ? e.label : info.key) + " " + val[0] + "–" + val[1];
  }
  function swapElemCardHtml(p, it) {
    var lines = swapLines(it), info = lines[0] || null;
    if (!info) return "";
    info = lines.find(function (x) { return !isSwapLineLocked(it, x); }) || info;
    if (swapPick && swapPick.uid === it.uid) {
      var picked = lines.find(function (x) { return swLine(x) === swapPick.line; });
      if (picked) info = picked;
    }
    var line = swLine(info), reasons = [], lineLocked = isSwapLineLocked(it, info);
    var cur = SWAP_ELEMS.find(function (e) { return e.key === info.key; });
    var choose = "";
    if (lines.length > 1) {
      choose = '<div class="swap-lines" role="group" aria-label="Damage line to swap"><span class="mut">Line:</span>' + lines.map(function (x) {
        var onLine = swLine(x) === line;
        return '<button type="button" class="btn2' + (onLine ? " pri" : "") + '" data-bench-act="swapline" data-line="' + esc(swLine(x)) + '" aria-pressed="' + (onLine ? "true" : "false") + '">' + esc(swLineText(x, it)) + "</button>";
      }).join("") + "</div>";
    }
    if (root.document && !document.getElementById("ab-swap-damage-style")) {
      var st = document.createElement("style"); st.id = "ab-swap-damage-style";
      st.textContent = '#ab-bench [data-swap-elem="open"]>.t{flex:1 1 auto;min-width:0}' +
        '#ab-bench .swap-targets{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;margin-top:4px;width:100%}' +
        '#ab-bench .swap-targets .btn2{min-width:0!important;width:100%;box-sizing:border-box;padding:2px 1px!important;font-size:12px;letter-spacing:0;white-space:nowrap;min-height:30px}' +
        '#ab-bench .swap-targets .btn2[aria-pressed=true]{opacity:1!important;filter:none!important;color:#fff0cf!important;box-shadow:inset 0 0 0 2px #e8bf70,inset 0 0 12px rgba(232,170,70,.45)!important;background-color:#65421f!important}' +
        '#ab-bench .swap-lines{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-top:4px}#ab-bench .swap-lines .btn2{min-width:0;min-height:26px;padding:2px 7px;font-size:11px}';
      document.head.appendChild(st);
    }
    if (lineLocked) {
      var lockTheme = itemSwapTheme(it), lockEl = lockTheme && lockTheme.theme ? SWAP_ELEMS.find(function (e) { return e.key === lockTheme.theme + "Damage"; }) : cur;
      return '<div class="card" data-swap-elem="locked" style="flex:1 1 100%;width:100%;box-sizing:border-box;min-width:0;max-width:100%"><div class="t"><b>Swap Element</b> <span class="mut" style="color:#ff9a8a">Theme-locked</span>' + choose + '<div class="mut">Fixed ' + esc(lockEl ? lockEl.label + " " : "") + 'damage cannot be swapped.</div></div></div>';
    }
    var btns = SWAP_ELEMS.map(function (e) {
      var active = e.key === info.key;
      var ck = active ? { ok: false } : canSwapElement(p, it, e.key, line);
      if (ck.duplicate) reasons.push(ck.reason);
      var preview = "";
      if (!active) {
        var rec = swRecord(it, info), val = info.val;
        if (info.where === "affix" && root.ABFeel && ABFeel.affixMods) {
          var em = ABFeel.affixMods(it.affixes[info.idx], it.slot);
          if (em && Array.isArray(em[info.key])) val = em[info.key];
        }
        var base = rec || (info.key === "physicalDamage" || e.key === "physicalDamage" ? { sourceKey: info.key, source: val, ratio: swRatio() } : null);
        var pv = base ? swConvert(base, e.key) : info.val;
        preview = e.label + " damage: " + pv[0] + "–" + pv[1];
      }
      return '<button type="button" class="btn2' + (active ? " pri" : "") + '" data-bench-act="swapelem" data-el="' + e.key + '" data-line="' + esc(line) + '"' +
        (ck.reason || preview ? ' title="' + esc(ck.reason || preview) + '"' : "") + (active || !ck.ok ? " disabled" : "") + ' aria-pressed="' + (active ? "true" : "false") + '" style="' + (active ? "border-color:" + e.color + ";" : "") + '">' + esc(e.label) + "</button>";
    }).join(" ");
    return '<div class="card" data-swap-elem="open" style="flex:1 1 100%;width:100%;box-sizing:border-box;min-width:0;max-width:100%"><div class="t"><b>Swap Element</b> <span class="mut">Now ' + esc(cur ? cur.label : "") + ' damage · ' + costHtml(p, swapCost()) + '</span>' + choose +
      '<div class="fbtns swap-targets" style="margin-top:4px">' + btns + "</div>" +
      (reasons.length ? '<div class="mut swap-reason">' + esc(reasons.join(" ")) + "</div>" : "") + "</div></div>";
  }

  /* ---------- v94c N-ForgeCharmReroll (Scott t2066u / t2068u): reroll a charm's affixes for Charm Dust ----------
     Keeps the charm's uid, size (and so its grid footprint and cell), rarity, item level, lock / keep flags and fixed lines.
     Fresh lines come from the game's own charm roller (ABCharms.roll with the charm's rarity pinned), which never rolls flat +Focus.
     Cost: data/power.json crafting.charmReroll (Charm Dust by size: small 2, large 4, grand 6). No Temper. */
  function charmRR() { return C().charmReroll || {}; }
  function charmText(k, d) { var t = charmRR().text || {}; return t[k] != null ? t[k] : d; }
  function charmDustId() { return charmRR().mat || (charmMat().id || "charm_dust"); }
  function charmSizeOf(it) { var z = it && (it.charmSize || it.size) || "small"; return z === "large" || z === "grand" ? z : "small"; }
  function charmSizeLabel(it) { var z = charmSizeOf(it), d = ((D().charmSizes) || []).find(function (x) { return x.id === z; }); return d ? d.word + " (" + d.w + "x" + d.h + ")" : z; }
  function charmRerollCost(it) { var c = charmRR().cost || { small: 2, large: 4, grand: 6 }, n = c[charmSizeOf(it)]; if (n == null) n = c.small != null ? c.small : 2; var o = {}; o[charmDustId()] = Math.max(1, Math.round(+n || 1)); return o; }
  /* TTPC-312 N-CharmPerStatForgeReroll: staging test-kit free charm rerolls. Only while data/forge.json testKit.enabled is true
     AND data/forge.json charmLineReroll.testFree.enabled is not false; the toggle is session-only (never saved). */
  function clrCfg() { return ((D().forge || {}).charmLineReroll) || {}; }
  function clrText(k, d) { var t = clrCfg().text || {}; return t[k] != null ? t[k] : d; }
  function testKitOn() { return (((D().forge || {}).testKit) || {}).enabled === true; }
  var charmFree = false;
  function charmFreeAvailable() { return testKitOn() && (clrCfg().testFree || {}).enabled !== false; }
  function charmFreeOn() { return charmFreeAvailable() && charmFree; }
  function setCharmFree(v) { charmFree = charmFreeAvailable() && !!v; return charmFree; }
  function charmLineCost(it) { var c = clrCfg().cost || { small: 1, large: 2, grand: 3 }, n = c[charmSizeOf(it)]; if (n == null) n = c.small != null ? c.small : 1; var o = {}; if (charmFreeOn()) return o; o[charmDustId()] = Math.max(1, Math.round(+n || 1)); return o; }
  function charmDustHave(p) { return W().count ? W().count(p, charmDustId()) : ((p && p.craftMats || {})[charmDustId()] || 0); }
  function charmRarityOf(it) { return (it && (it.tier || it.rarity)) || "magic"; }
  function canRerollCharm(p, it) {
    if (!it || !isCharm(it)) return { ok: false, reason: charmText("notCharm", "Pick a charm first.") };
    if (charmRR().enabled === false) return { ok: false, reason: charmText("off", "Charm rerolling is off.") };
    if (!(root.ABCharms && ABCharms.roll)) return { ok: false, reason: "Charm rolling is not available." };
    var c = charmRerollCost(it);
    if (charmFreeOn()) c = {};
    if (!W().canPay(p, c)) return { ok: false, reason: fillT(charmText("need", "Need {n} {mat} (you have {have})."), { n: c[charmDustId()], mat: W().matName(charmDustId()), have: charmDustHave(p) }), cost: c, missing: true };
    return { ok: true, cost: c };
  }
  function rerollCharm(p, it, rng) {
    var c = canRerollCharm(p, it); if (!c.ok) return c;
    var ilvl = Math.max(1, it.ilvl || 1), rar = charmRarityOf(it), size = it.charmSize, w = it.w, h = it.h;
    var before = charmLines(it);
    W().pay(p, c.cost);
    ABCharms.roll(it, ilvl, rng || root.ABForge && ABForge._rng || Math.random, null, rar);
    it.ilvl = ilvl; it.rarity = rar; it.tier = rar; if (size) it.charmSize = size; if (w) it.w = w; if (h) it.h = h;
    addXp(p, charmRR().xp || 2); recalc();
    return { ok: true, before: before, after: charmLines(it), cost: c.cost, toast: fillT(charmText("toast", "Rerolled {name}: {lines}"), { name: it.name, lines: charmLines(it).join(", ") }) };
  }
  function charmLines(it) {
    var out = [];
    if (it && it.fixedMods) out = out.concat(modLines(it.fixedMods));
    ((it && it.affixes) || []).forEach(function (a) { if (a) out = out.concat(modLines(a.mods || {})); });
    return out;
  }
  function charmRerollHtml(p, it, row) {
    var c = canRerollCharm(p, it), cost = charmRerollCost(it), id = charmDustId(), have = charmDustHave(p);
    if (charmFreeOn()) cost = {};
    var need = cost[id] || 0;
    var rank = root.ABCraft && ABCraft.rankLabel ? ABCraft.rankLabel(it) : rankName(charmRarityOf(it));
    var where = row && row.pouch ? charmText("inPouch", "Pouch") : row && row.sec === "stash" ? PT("stash", "Stash") : PT("bag", "Bag");
    var h = '<div class="card" data-forge-item="' + esc(it.uid) + '" data-forge-charm-card="' + esc(it.uid) + '"><div class="nm"><span class="fnm" style="color:' + esc(root.ABCraft && ABCraft.nameColor ? ABCraft.nameColor(it) : "#efe4d2") + '">' + esc(it.name) + '</span> <span class="mut">' + esc(rank) + " \u00b7 " + esc(charmSizeLabel(it)) + " \u00b7 item level " + (it.ilvl || 1) + " \u00b7 " + esc(where) + "</span></div>";
    h += charmFreeHtml();
    h += charmLineRowsHtml(p, it);
    if (clrCfg().enabled !== false && (it.affixes || []).length) h += '<div class="mut fcl-hint">' + esc(clrText("about", "Reforge rerolls just that line. Keeps the other lines, size, rarity and item level.")) + "</div>";
    h += '<div class="facts"><div class="card" data-charm-reroll="' + esc(it.uid) + '"><div class="t"><b>' + esc(charmText("title", "Reroll charm")) + '</b><div class="mut">' + esc(charmText("about", "New affixes. Keeps size, rarity and item level.")) + '</div><div class="mut fcr-cost">' +
      esc(charmText("cost", "Cost:")) + " " + costHtml(p, cost) + " \u00b7 " + esc(fillT(charmText("have", "You have {have} {mat}"), { have: fmt(have), mat: W().matName(id) })) +
      (c.ok || !c.missing ? (c.ok ? "" : " \u00b7 " + esc(c.reason)) : (have < need ? " \u00b7 " + esc(fillT(charmText("short", "need {n} more"), { n: need - have })) : "")) + "</div>" + poolButton("charm") + "</div>" +
      btn("charm-reroll", esc(charmText("btn", "Reroll charm")), c) + "</div></div>";
    return h + "</div>";
  }

  /* ---------- TTPC-312 N-CharmPerStatForgeReroll (Scott t2086u): gear-style per-affix Reforge on charms ----------
     Each rolled charm line gets its own Reforge button. Only that line changes (ABCharms.rollLine): size, item level, rarity, uid,
     grid cell and every other line stay. Cost: data/forge.json charmLineReroll.cost (Charm Dust by size, half the whole-charm reroll). */
  function charmLineOf(it) {
    var lines = [];
    ((it && it.affixes) || []).forEach(function (a, j) { if (a) modLines(a.mods || {}).forEach(function (l) { lines.push({ i: j, text: l, tier: a.tier }); }); });
    return lines;
  }
  function canReforgeCharmLine(p, it, i) {
    if (!it || !isCharm(it)) return { ok: false, reason: charmText("notCharm", "Pick a charm first.") };
    if (clrCfg().enabled === false) return { ok: false, reason: clrText("off", "Charm line rerolling is off.") };
    if (!(root.ABCharms && ABCharms.rollLine)) return { ok: false, reason: "Charm rolling is not available." };
    if (!it.affixes || !it.affixes[i]) return { ok: false, reason: clrText("noLine", "That line is not there.") };
    if (!ABCharms.canRollLine(it, i)) return { ok: false, reason: clrText("none", "No other stat can roll on this charm.") };
    var c = charmLineCost(it), id = charmDustId();
    if (!W().canPay(p, c)) return { ok: false, reason: fillT(charmText("need", "Need {n} {mat} (you have {have})."), { n: c[id], mat: W().matName(id), have: charmDustHave(p) }), cost: c, missing: true };
    return { ok: true, cost: c };
  }
  function reforgeCharmLine(p, it, i, rng) {
    var c = canReforgeCharmLine(p, it, i); if (!c.ok) return c;
    var before = charmLines(it), oldLine = modLines(it.affixes[i].mods || {}).join(", ");
    var na = ABCharms.rollLine(it, i, rng || root.ABForge && ABForge._rng || Math.random);
    if (!na) return { ok: false, reason: clrText("none", "No other stat can roll on this charm.") };
    W().pay(p, c.cost);
    addXp(p, clrCfg().xp || 1); recalc();
    var newLine = modLines(na.mods || {}).join(", ");
    return { ok: true, before: before, after: charmLines(it), cost: c.cost, free: charmFreeOn(), toast: fillT(clrText("toast", "Reforged line: {old} -> {new}"), { old: oldLine, "new": newLine }) };
  }
  function charmLineRowsHtml(p, it) {
    if (clrCfg().enabled === false) return '<div class="fcr-lines" data-charm-lines="1">' + charmLines(it).map(function (l) { return "<div>" + esc(l) + "</div>"; }).join("") + "</div>";
    var h = '<div class="fcr-lines fcl" data-charm-lines="1">';
    if (it.fixedMods) h += modLines(it.fixedMods).map(function (l) { return '<div class="fcl-fixed">' + esc(l) + "</div>"; }).join("");
    var cost = charmLineCost(it);
    charmLineOf(it).forEach(function (ln) {
      var c = canReforgeCharmLine(p, it, ln.i);
      h += '<div class="fa fcl-row" data-charm-line="' + ln.i + '"><div class="t">' + (ln.tier ? '<span class="tchip">T' + esc(ln.tier) + "</span>" : "") + esc(ln.text) +
        '<div class="c">' + esc(clrText("cost", "Reforge:")) + " " + costHtml(p, cost) + (c.ok || !c.reason || c.missing ? "" : " · " + esc(c.reason)) + " " + poolButton("charm-line", ln.i) + "</div></div>" +
        btn("charm-line-reforge", esc(clrText("btn", "Reforge")), c, ' data-i="' + ln.i + '" data-charm-line-btn="' + ln.i + '"') + "</div>";
    });
    return h + "</div>";
  }
  function charmFreeHtml() {
    if (!charmFreeAvailable()) return "";
    var on = charmFreeOn();
    return '<button type="button" class="btn2 fcl-free' + (on ? " pri" : "") + '" data-bench-act="charm-free-toggle" data-charm-free="' + (on ? "1" : "0") + '" aria-pressed="' + (on ? "true" : "false") + '">' +
      esc(on ? clrText("freeOn", "Test kit: free charm rerolls ON") : clrText("freeOff", "Test kit: free charm rerolls OFF")) + "</button>";
  }


  /* ---------- r377 N-CraftBenchAffixPool (Scott Dec 28, t2355u): free, read-only preview of each craft's affix pool ---------- */
  var poolView = null, poolSerial = 0, poolCache = null;
  function poolClone(x) { return JSON.parse(JSON.stringify(x)); }
  function poolKey(e) { return (e.charm ? "c" : e.pre ? "p" : "s") + "|" + e.d.id; }
  function poolEntry(d, pre) { return { d: d, pre: !!pre, variants: [] }; }

  function poolExplore(it, p, action) {
    var start = Array.isArray(it.affixes) ? it.affixes.length : 0;
    var unique = isFam(it) && !isSet(it);
    return ABAffix.traceExplore(function () {
      var c = poolClone(it), added = [];
      if (isFam(c)) {
        var to = famNext(c);
        if (to) { var r = famApplyRank(c, to, p, ABAffix.traceRng); added = (r && r.added) || []; }
      } else {
        var pv = rankPreview(c);
        if (pv.to && pv.freeAdd > 0 && root.ABPower && ABPower.addAffixes) {
          c.rarity = pv.to; c.tier = pv.to;
          added = ABPower.addAffixes(c, pv.freeAdd, ABAffix.traceRng);
        }
      }
      // set lifting replaces affix objects when it has to retry below its budget cap
      if (isSet(c)) added = (c.affixes || []).slice(start);
      return { item: c, added: added };
    }, {
      limit: 240,
      compact: !unique,
      signature: unique ? function (c) { return JSON.stringify((c && c.affixes || []).map(function (a) { return [a.id, !!a.prefix, a.mods]; })); } : null
    });
  }

  function poolRolled(d, pre, fixed, heavy) {
    var out = [], tier = tierFor(d);
    function add(mods) { out.push({ tier: tier, mods: mods }); }
    function make(roll) {
      var m = d.mods || {};
      if (fixed) {
        if (root.ABPower && ABPower.scaleRolled) m = ABPower.scaleRolled(m, 1);
      } else if (root.ABPower && ABPower.rollAffix) {
        m = ABPower.rollAffix({ mods: m }, function () { return roll; }).mods;
      }
      if (heavy && root.ABAffix && ABAffix.scaleHeavyMods) {
        var rr = 1;
        if (!fixed && root.ABPower && ABPower.rollAffix) rr = ABPower.rollAffix({ mods: d.mods }, function () { return roll; }).roll || 1;
        m = ABAffix.scaleHeavyMods(d.mods, heavy, rr);
      }
      add(m);
    }
    if (fixed) make(0);
    else {
      var cfg = root.ABPower && ABPower.rollCfg ? ABPower.rollCfg() : null;
      if (!cfg || !cfg.on) make(0);
      else {
        // All thousandths the actual value roll can choose; values are independent of which crafting action picked the affix.
        var n = Math.max(1, Math.ceil((cfg.max - cfg.min) * 1000));
        var lo = {}, hi = {}, base = null;
        for (var i = 0; i <= n; i++) {
          var m0;
          var before = out.length;
          make(i / n);
          m0 = out.pop();
          if (!base) base = poolClone(m0.mods || {});
          for (var k in m0.mods || {}) {
            var v = m0.mods[k];
            if (typeof v === "number") { if (lo[k] == null || v < lo[k]) lo[k] = v; if (hi[k] == null || v > hi[k]) hi[k] = v; }
            else if (Array.isArray(v)) {
              if (!lo[k]) { lo[k] = v.slice(); hi[k] = v.slice(); }
              else v.forEach(function (z, j) { if (typeof z === "number") { lo[k][j] = Math.min(lo[k][j], z); hi[k][j] = Math.max(hi[k][j], z); } });
            }
          }
        }
        add(Object.assign({}, base, lo));
        add(Object.assign({}, base, hi));
      }
    }
    return out;
  }

  function affixPoolPreview(it, action, idx, p) {
    p = p || (S() && S().player);
    var res = { action: action, title: "", item: it, display: it, entries: [], blocked: [], note: "", charm: false };
    var entries = [], blocked = [], tr = null, fixed = false, heavy = null;
    function gear(list, pre) { return (list || []).map(function (d) { return poolEntry(d, pre); }); }
    function diff(all, yes) { var seen = {}; yes.forEach(function (e) { seen[poolKey(e)] = 1; }); return all.filter(function (e) { return !seen[poolKey(e)]; }); }

    if (action === "reforge") {
      var a = it.affixes && it.affixes[idx];
      res.title = "Reforge";
      if (!affixForgeable(it) || !a) { res.note = "This line can't be reforged."; return finishPool(res); }
      res.title += " " + (a.prefix ? "prefix" : "suffix");
      entries = gear(reforgePool(it, idx), a.prefix);
      blocked = diff(gear(reforgePool0(it, idx, true), a.prefix), entries);
      heavy = a.doubleSlot ? (a.doubleSlotMul || 1.85) : null;
      res.note = isEchoItem(it) ? "Replaces only this line." : "Replaces only this line and never gives back the exact same affix.";
    } else if (action === "imbue") {
      res.title = "Imbue";
      if (!isNormal(it) || affixSlots(it) >= imbueMax(it)) { res.note = "This item has no open slot for Imbue."; return finishPool(res); }
      var pk = imbuePick(it);
      if (pk) {
        entries = gear(pk.list, pk.pre);
        var used = groupsUsed(it, -1), fd = it.affixes.some(function (x) { return x && x.mods && typeof x.mods.defense === "number"; });
        blocked = diff(gear(imbueSide(it, pk.pre, used, fd, true), pk.pre), entries);
        res.note = "The next Imbue adds one " + (pk.pre ? "prefix" : "suffix") + " to balance this item.";
      }
    } else if (action === "rankup") {
      res.title = "Rank Up";
      if (isClassWeaponIt(it)) { res.note = "Class weapons never gain random affixes."; return finishPool(res); }
      tr = poolExplore(it, p, action);
      entries = tr.entries;
      if (tr.item) res.display = tr.item;
      fixed = isFam(it);
      var initialBlocked = [];
      if (!isFam(it)) {
        var u0 = groupsUsed(it, -1), d0 = (it.affixes || []).some(function (x) { return x && x.mods && typeof x.mods.defense === "number"; });
        [true, false].forEach(function (pre) { initialBlocked = initialBlocked.concat(diff(gear(imbueSide(it, pre, u0, d0, true), pre), gear(imbueSide(it, pre, u0, d0, false), pre))); });
      } else {
        var uf = groupsUsed(it, -1), df = (it.affixes || []).some(function (x) { return x && x.mods && typeof x.mods.defense === "number"; });
        [true, false].forEach(function (pre) {
          initialBlocked = initialBlocked.concat(diff(gear(imbueSide(it, pre, uf, df, true), pre), gear(imbueSide(it, pre, uf, df, false), pre)).filter(function (e) {
            if (isSet(it)) return true;
            return !Object.keys(e.d.mods || {}).some(function (k) { return Object.prototype.hasOwnProperty.call(res.display.fixedMods || {}, k); });
          }));
        });
      }
      if (entries.length) blocked = diff(initialBlocked, entries);
      res.note = (res.display !== it ? "If Rank Up succeeds: " + rankName(isFam(it) ? famNext(it) : nextRank(it)) + ". " : "") + "All free affixes this Rank Up can add.";
    } else if (action === "charm" || action === "charm-line") {
      res.charm = true;
      res.title = action === "charm" ? "Reroll charm" : "Reforge charm line";
      var cp = root.ABCharms && ABCharms.preview ? ABCharms.preview(it, action === "charm" ? -1 : idx) : null;
      if (cp) { entries = cp.pool; blocked = cp.blocked; }
      res.note = action === "charm" ? "Replaces every rolled line on this charm. Charms have their own pool." : "Replaces only this charm line. Charms have their own pool.";
    } else if (action === "box") {
      var bp = root.ASHBOUND && ASHBOUND.boxAffixPreview ? ASHBOUND.boxAffixPreview() : null;
      if (!bp) return finishPool(res);
      res.display = bp.item;
      res.item = bp.source || bp.item;
      entries = bp.entries;
      if (bp.recipe === "temper") { res.title = "Temper the roll"; res.note = "Clears all current affixes and rolls new magic affixes."; }
      else if (bp.recipe === "press_mote") { res.title = "Press a mote"; res.charm = true; res.note = "Creates a small charm with lines from this pool. Charms have their own pool."; }
      else if (bp.recipe === "bind_set") { res.title = "Bind as a set piece"; res.note = "Free affixes added when this item becomes a set piece."; fixed = true; }
      if (bp.recipe === "bind_set") fixed = true;
      tr = bp;
    }

    function variants(e) {
      if (e.charm) return e.variants || [];
      if (fixed && isSet(res.display)) {
        var vs = [{ tier: tierFor(e.d), mods: e.d.mods || {} }];
        (e.finals || []).forEach(function (v) { vs.push(v); });
        // Include the full set lift as well as the unlifted value; the set budget can stop anywhere between them.
        var c = poolClone(res.display), row = { id: e.d.id, name: e.d.name, mods: poolClone(e.d.mods || {}), prefix: e.pre, level: e.d.level || 1, tier: tierFor(e.d) };
        c.affixes = [row];
        var cfg = UD().setLift || {}, r = famRank(c), q = ((UD().lineLift || {}).ranks || {})[r];
        if (on() && cfg.enabled !== false && q > 0) {
          liftSet(c, r, q * (cfg.mul == null ? 0.85 : cfg.mul));
          vs.push({ tier: row.tier, mods: c.affixes[0].mods });
        }
        return vs;
      }
      return poolRolled(e.d, e.pre, fixed, heavy);
    }
    function convert(e, isBlocked) {
      var pre = e.pre;
      if (e.charm) pre = charmGroupPrefix(e.d);
      var vs = variants(e).map(function (v) {
        var m = v.mods || {};
        if (!e.charm && root.ABPower && ABPower.scaleMods) m = ABPower.scaleMods(res.display, m);
        return { tier: v.tier, mods: m };
      });
      return { id: e.d.id, name: e.d.name, group: e.d.group || e.d.id, pre: !!pre, charm: !!e.charm, blocked: !!isBlocked, variants: vs };
    }
    res.entries = entries.map(function (e) { return convert(e, false); });
    res.blocked = blocked.map(function (e) { return convert(e, true); });
    if (tr && tr.truncated) res.truncated = true;
    return finishPool(res);
  }
  function finishPool(res) { return res; }
  function charmGroupPrefix(d) {
    var keys = Object.keys(d.mods || {}).sort().join("|");
    function same(x) { return Object.keys(x.mods || {}).sort().join("|") === keys; }
    if (pools().pre.some(same)) return true;
    if (pools().suf.some(same)) return false;
    return String(d.name || "").indexOf("of ") !== 0;
  }

  function poolNum(v) { return String(Math.round(v * 10) / 10); }
  function poolRange(variants) {
    var keys = [];
    variants.forEach(function (v) { Object.keys(v.mods || {}).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); }); });
    var texts = [];
    keys.forEach(function (k) {
      var lo = null, hi = null, first = null, seen = {};
      variants.forEach(function (v) {
        if (!v.mods || v.mods[k] == null) return;
        var val = v.mods[k];
        if (first == null) first = val;
        if (typeof val === "number") { lo = lo == null ? val : Math.min(lo, val); hi = hi == null ? val : Math.max(hi, val); }
        else if (Array.isArray(val)) {
          if (!lo) { lo = val.slice(); hi = val.slice(); }
          else val.forEach(function (z, j) { if (typeof z === "number") { lo[j] = Math.min(lo[j], z); hi[j] = Math.max(hi[j], z); } });
        }
      });
      function text(v) { var m = {}; m[k] = v; return modLines(m).join(", "); }
      if (lo == null) { texts.push(text(first)); return; }
      var lt = text(lo), ht = text(hi);
      if (lt === ht) { texts.push(lt); return; }

      // Use character-free markers to locate the numeric value inside the game's own stat wording.
      if (typeof lo === "number") {
        var lm = String(lo), marked = null;
        try { marked = text("\u0001"); } catch (e) {}
        if (marked && marked.indexOf("\u0001") >= 0) {
          texts.push(marked.split("\u0001").join(poolNum(lo) + "–" + poolNum(hi)));
          return;
        }
        // Fall back to replacing the number in the formatted low text.
        var tokens = lt.split(/(\d+(?:\.\d+)?)/), replaced = false;
        for (var i = 0; i < tokens.length; i++) {
          if (!replaced && /^\d+(?:\.\d+)?$/.test(tokens[i]) && Number(tokens[i]) === Math.abs(lo)) {
            tokens[i] = poolNum(Math.abs(lo)) + "–" + poolNum(Math.abs(hi)); replaced = true;
          }
        }
        texts.push(replaced ? tokens.join("") : lt + " to " + ht);
      } else if (lo.length === 2) {
        // Each endpoint below is a complete damage roll: lowest roll to highest roll.
        var tm = null;
        try { tm = text(["\u0001", "\u0002"]); } catch (e) {}
        var lowHit = poolNum(lo[0]) + "–" + poolNum(lo[1]), highHit = poolNum(hi[0]) + "–" + poolNum(hi[1]);
        var marker = lowHit + " up to " + highHit;
        if (tm && tm.indexOf("\u0001") >= 0 && tm.indexOf("\u0002") >= 0) {
          var x1 = tm.indexOf("\u0001"), x2 = tm.indexOf("\u0002");
          if (x1 < x2) texts.push(tm.slice(0, x1) + marker + tm.slice(x2 + 1));
          else texts.push(lt + " to " + ht);
        } else texts.push(lt + " to " + ht);
      } else texts.push(lt + " to " + ht);
    });
    return texts.join("; ");
  }
  function poolTiers(vs) {
    var ts = [];
    vs.forEach(function (v) { if (v.tier != null && ts.indexOf(+v.tier) < 0) ts.push(+v.tier); });
    ts.sort(function (a, b) { return a - b; });
    var out = [];
    for (var i = 0; i < ts.length; i++) {
      var j = i;
      while (j + 1 < ts.length && ts[j + 1] === ts[j] + 1) j++;
      out.push(j > i ? "T" + ts[i] + "–T" + ts[j] : "T" + ts[i]);
      i = j;
    }
    return out.join(", ");
  }
  function poolRows(res, pre) {
    var rows = [], map = {};
    var all = res.entries.concat(poolView && poolView.hideBlocked ? [] : res.blocked);
    all.forEach(function (e) {
      if (!!e.pre !== pre) return;
      var stats = e.variants.length ? Object.keys(e.variants[0].mods || {}).sort().join(",") : e.id;
      var key = (e.blocked ? "b|" : "a|") + e.group + "|" + stats;
      if (!map[key]) { map[key] = { ids: [], group: e.group, pre: pre, blocked: e.blocked, names: [], variants: [] }; rows.push(map[key]); }
      map[key].ids.push(e.id);
      if (map[key].names.indexOf(e.name) < 0) map[key].names.push(e.name);
      map[key].variants = map[key].variants.concat(e.variants);
    });
    rows.sort(function (a, b) { return Number(a.blocked) - Number(b.blocked); });
    return rows;
  }
  function poolButton(action, idx) {
    return '<button type="button" class="fpool-btn" data-bench-act="pool-open" data-pool-act="' + action + '"' +
      (idx != null ? ' data-pool-i="' + idx + '"' : "") + ' aria-haspopup="dialog">Possible affixes</button>';
  }
  function poolCss() {
    if (!root.document || document.getElementById("ab-fpool-style")) return;
    var st = document.createElement("style"); st.id = "ab-fpool-style";
    st.textContent = [
      "#ab-bench .fpool-btn{display:inline-block;margin:2px 0 1px;padding:1px 7px;border:1px solid #a87b48;border-radius:6px;background:#3a2414;color:#ffcf96;font:inherit;font-size:11px;line-height:17px;white-space:nowrap;cursor:pointer;vertical-align:middle}",
      "#ab-bench .fpool-mask{position:absolute;inset:0;z-index:20;background:rgba(10,7,5,.72);display:flex;align-items:center;justify-content:center;padding:10px}",
      "#ab-bench .fpool{width:min(760px,100%);height:100%;box-sizing:border-box;display:flex;flex-direction:column;background:#1b1410;border:1px solid #a87b48;border-radius:8px;box-shadow:0 8px 30px rgba(0,0,0,.7);color:#efe4d2;overflow:hidden}",
      "#ab-bench .fpool-hd{display:flex;align-items:center;gap:8px;padding:6px 10px;border-bottom:1px solid #4a3a28;flex:0 0 auto}",
      "#ab-bench .fpool-hd .t{flex:1;min-width:0}#ab-bench .fpool-hd b{font:700 15px Georgia,serif;color:#ffcf96}",
      "#ab-bench .fpool-hd .sub{font-size:11px;color:#c9b79c;margin-top:1px}",
      "#ab-bench .fpool-list{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y;padding:0 10px 8px;-webkit-overflow-scrolling:touch;overflow-anchor:none}",
      "#ab-bench .fpool-group{color:#ffcf96;font-weight:700;font-size:12px;padding:6px 0 3px;border-bottom:1px solid #4a3a28}",
      "#ab-bench .fpool-row{display:flex;align-items:baseline;gap:6px;padding:3px 2px;border-bottom:1px solid #2e241a;font-size:12.5px;line-height:1.3}",
      "#ab-bench .fpool-tier{flex:0 0 102px;color:#ffcf96;font-size:11px}",
      "#ab-bench .fpool-stat{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}",
      "#ab-bench .fpool-name{flex:0 0 auto;max-width:32%;color:#b5a894;font-size:11px;text-align:right}",
      "#ab-bench .fpool-row.blocked .fpool-stat{color:#a99d8c}",
      "#ab-bench .fpool-block{color:#e8ad91;font-size:10.5px;margin-left:6px}",
      "#ab-bench .fpool-detail{display:block;color:#c9b79c;font-size:11px}"
    ].join("\n");
    document.head.appendChild(st);
  }
  function poolViewItem(p) {
    if (!poolView) return null;
    if (poolView.action === "box") {
      var t = root.ASHBOUND && ASHBOUND.boxAffixTarget ? ASHBOUND.boxAffixTarget() : null;
      return t && t.item.uid === poolView.uid && t.recipe === poolView.recipe ? t.item : null;
    }
    var it = findAny(p, poolView.uid);
    return it && String(it.uid) === String(sel) ? it : null;
  }
  function poolViewHtml(p) {
    if (!poolView) return "";
    var it = poolViewItem(p);
    if (!it) { poolView = null; return ""; }
    poolCss();
    var sig = JSON.stringify([poolSerial, it, p.level, p.classId]);
    if (!poolCache || poolCache.sig !== sig) {
      poolCache = { sig: sig, data: affixPoolPreview(it, poolView.action, poolView.idx, p) };
    }
    var res = poolCache.data, item = res.item || it;
    var h = '<div class="fpool-mask" data-fpool-mask="1"><div class="fpool" role="dialog" aria-modal="true" aria-label="Possible affixes" data-fpool="' + esc(poolView.action) + '">' +
      '<div class="fpool-hd"><div class="t"><b>Possible affixes · ' + esc(res.title) + '</b><div class="sub">' + esc(item.name || "") +
      (item.ilvl ? " · item level " + esc(item.ilvl) : "") + (res.note ? " · " + esc(res.note) : "") + "</div></div>" +
      (res.blocked.length ? '<button type="button" class="fpool-btn" data-bench-act="pool-blocked">' + (poolView.hideBlocked ? "Show blocked" : "Hide blocked") + "</button>" : "") +
      '<button type="button" class="fpool-btn" data-bench-act="pool-tiers" aria-pressed="' + (poolView.details ? "true" : "false") + '">' + (poolView.details ? "Hide tier details" : "Tier details") + "</button>" +
      '<button type="button" class="btn2" data-bench-act="pool-close">Back</button></div>' +
      '<div class="fpool-list" data-keep="fpool-' + poolView.serial + '">';
    [true, false].forEach(function (pre) {
      var rows = poolRows(res, pre), available = rows.filter(function (r) { return !r.blocked; }).length;
      h += '<div class="fpool-group">' + (pre ? "Prefixes" : "Suffixes") + ' <span class="mut">' + available + "</span></div>";
      if (!rows.length) h += '<div class="mut fpool-row">No ' + (pre ? "prefixes" : "suffixes") + " from this action.</div>";
      rows.forEach(function (r) {
        var detail = "";
        if (poolView.details) {
          var by = [];
          r.variants.forEach(function (v) { if (by.indexOf(v.tier) < 0) by.push(v.tier); });
          by.sort(function (a, b) { return (a || 0) - (b || 0); });
          detail = by.map(function (t) { return '<span class="fpool-detail">' + (t != null ? "T" + esc(t) + ": " : "") + esc(poolRange(r.variants.filter(function (v) { return v.tier === t; }))) + "</span>"; }).join("");
        }
        h += '<div class="fpool-row' + (r.blocked ? " blocked" : "") + '" data-fpool-ids="' + esc(r.ids.join("|")) + '" data-fpool-side="' + (pre ? "prefix" : "suffix") + '"' + (r.blocked ? ' data-fpool-blocked="1"' : "") + ">" +
          '<span class="fpool-tier">' + esc(poolTiers(r.variants) || "—") + '</span><span class="fpool-stat">' + esc(poolRange(r.variants)) +
          (r.blocked ? '<span class="fpool-block">Blocked: already on item</span>' : "") + detail + "</span>" +
          '<span class="fpool-name">' + esc(r.names.join(", ")) + "</span></div>";
      });
    });
    if (res.charm) h += '<div class="mut" style="padding-top:5px">Charm lines are grouped with the gear prefix or suffix for the same stat.</div>';
    return h + "</div></div></div>";
  }
  function poolAct(act, el, s) {
    if (act === "pool-close") {
      var external = poolView && poolView.external;
      poolView = null; poolCache = null;
      if (external && root.ABBench) root.setTimeout(function () { ABBench.close(); }, 0);
      return null;
    }
    if (act === "pool-blocked") { if (poolView) poolView.hideBlocked = !poolView.hideBlocked; return null; }
    if (act === "pool-tiers") { if (poolView) poolView.details = !poolView.details; return null; }
    var action = el.getAttribute("data-pool-act"), idx = el.hasAttribute("data-pool-i") ? +el.getAttribute("data-pool-i") : -1;
    var it = null, recipe = null;
    if (action === "box") {
      var t = root.ASHBOUND && ASHBOUND.boxAffixTarget ? ASHBOUND.boxAffixTarget() : null;
      if (t) { it = t.item; recipe = t.recipe; }
    } else it = sel0(s.player);
    if (it) { poolSerial++; poolCache = null; poolView = { action: action, idx: idx, uid: it.uid, recipe: recipe, serial: poolSerial, hideBlocked: false, details: false }; }
    return null;
  }
  function poolClose() { poolView = null; poolCache = null; }
  if (root.document) root.document.addEventListener("click", function (ev) {
    var b = ev.target && ev.target.closest && ev.target.closest("#btn-box-affix-pool");
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    var t = root.ASHBOUND && ASHBOUND.boxAffixTarget ? ASHBOUND.boxAffixTarget() : null;
    if (!t || !root.ABBench) return;
    ABBench.open("forge");
    poolSerial++; poolCache = null;
    poolView = { action: "box", idx: -1, uid: t.item.uid, recipe: t.recipe, serial: poolSerial, hideBlocked: false, details: false, external: true };
    ABBench.render();
  }, true);
  function withPool(h, s) {
    if (poolView && (poolView.action !== "box" || poolView.external)) return h + poolViewHtml(s.player);
    return h;
  }

  function forgeBodyHtml(s, st) {
    css(); var p = s.player, l = list(p);
    if (st && st.uid && l.some(function (r) { return r.it.uid === st.uid; })) { sel = st.uid; st.uid = null; }
    if (!l.length) return lvlHtml(p) + '<div class="card mut">No gear or charms to work on.</div>';
    if (!sel || !l.some(function (r) { return r.it.uid === sel; })) { var vis = l.filter(passes); sel = (vis[0] || l[0]).it.uid; }
    var it = l.find(function (r) { return r.it.uid === sel; }).it;
    var h = '<div class="fpl-wrap">' + pickerHtml(p, l) + '<div class="fpl-main" data-keep="fpl-main">' + lvlHtml(p);
    if (isCharm(it)) return h + charmRerollHtml(p, it, l.find(function (r) { return r.it.uid === sel; })) + "</div></div>";
    var spentLabel = ((D().temper || {}).spentLabel) || "Spent";
    var temper = temperGear(it) && it.temperMax ? ' \u00b7 Temper <b style="color:' + (it.temper ? "#ffcf96" : "#ff9a8a") + '">' + (it.temper | 0) + "</b> / " + it.temperMax + (it.temper ? "" : " (" + spentLabel + ")") : (temperGear(it) ? "" : " \u00b7 no Temper");
    h += '<div class="card" data-forge-item="' + esc(it.uid) + '"><div class="nm"><span class="fnm" style="color:' + esc(root.ABCraft && ABCraft.nameColor ? ABCraft.nameColor(it) : "#efe4d2") + '">' + esc(it.name) + '</span> <span class="mut">' + esc(root.ABCraft && ABCraft.rankLabel ? ABCraft.rankLabel(it) : rankName(it.rarity)) + " \u00b7 item level " + (it.ilvl || 1) + temper + "</span></div>";
    if (isNormal(it)) {
      h += affixRowsHtml(p, it);
      var ci = canImbue(p, it), cu = canRankUp(p, it), cp = canPunch(p, it), cs = canSeal(p, it), nr = nextRank(it);
      var pv = cu.preview || (nr ? rankPreview(it) : null);
      var chanceTxt = (nr && (cu.chance != null || (pv && pv.chance != null))) ? " \u00b7 " + Math.round(100 * (cu.chance != null ? cu.chance : pv.chance)) + "%" : "";
      var ruHead = nr ? "\u2192 " + esc(rankName(nr)) + chanceTxt : "";
      var ruBody;
      if (cu.ok || cu.reason === "Missing materials.") {
        ruBody = (pv && pv.lines && pv.lines.length ? pv.lines.map(esc).join(" \u00b7 ") + "<br>" : "") + costHtml(p, rankCost(it));
      } else {
        ruBody = esc(cu.reason || "");
      }
      h += '<div class="facts">' +
        '<div class="card"><div class="t"><b>Imbue</b> <span class="mut">' + esc(imbueCapNote(it)) + '</span><div class="mut">' + (ci.ok || ci.reason === "Missing materials." ? costHtml(p, (C().imbue || {}).cost) : esc(ci.reason)) + "</div>" + poolButton("imbue") + "</div>" + btn("imbue", "Imbue", ci) + "</div>" +
        '<div class="card"><div class="t"><b>Rank Up</b> <span class="mut">' + ruHead + '</span><div class="mut">' + ruBody + "</div>" + (nr && pv && pv.freeAdd > 0 ? poolButton("rankup") : "") + "</div>" + btn("rankup", "Rank Up", cu) + "</div>" +
        swapElemCardHtml(p, it) + sockCardHtml(p, it) + "</div>";
    } else if (isUniq(it)) {
      h += famCardHtml(p, it) + famForgeHtml(p, it) + '<div class="facts">' + swapElemCardHtml(p, it) + sockCardHtml(p, it) + "</div>";
      var keys = rangeKeys(it), roll = it.uniqueRoll || {};
      if (!keys.length) h += '<div class="mut">This unique has no ranged stats to reroll.</div>';
      keys.forEach(function (k) {
        var d = uDef(it), r = d.ranges[k], cur = roll[k] != null ? roll[k] : (d.mods || {})[k], cr = canReroll(p, it, k);
        /* v87h: show this copy's numbers as the item card does (rank, item level, line floor), not the base roll */
        var U = root.ABURoll && ABURoll.scaled ? function (v) { var o = ABURoll.scaled(it, v, k); return Array.isArray(o) ? o.map(function (x) { return Math.round(x * 10) / 10; }) : (typeof o === "number" ? Math.round(o * 10) / 10 : o); } : function (v) { return v; };
        var m = {}; m[k] = U(cur);
        var rr = Array.isArray(r[0]) ? U(r[0]).join("\u2013") + " to " + U(r[1]).join("\u2013") : [U(r[0]), U(r[1])].join("\u2013");
        h += '<div class="fa" data-forge-range="' + esc(k) + '"><div class="t">' + esc(modLines(m).join(", ")) + ' <span class="mut">(' + esc(rr) + ')</span><div class="c">Reroll: ' + costHtml(p, (C().uniqueReroll || {}).cost) + "</div></div>" + btn("reroll", "Reroll", cr, ' data-k="' + esc(k) + '"') + "</div>";
      });
    } else h += famCardHtml(p, it) + famForgeHtml(p, it) + '<div class="facts">' + swapElemCardHtml(p, it) + sockCardHtml(p, it) + "</div>" + (isSet(it) ? '<div class="mut">' + esc(FFT("setNoRanges", "Set pieces have no ranged stats to reroll.")) + "</div>" : "");
    return h + '<div class="mut" style="margin-top:4px">' + esc(((C().temperCost && temperOn()) ? (C().temperFoot || "Each action except Rank Up spends Temper from the item; at 0 it is Spent.") : "")) + "</div></div></div></div>";
  }
  function forgeHtml(s, st) { return withPool(forgeBodyHtml(s, st), s); }
  /* v87f: Rank Up card for a unique or set piece (data/power.json crafting.rankUpFamily) */
  function famCardHtml(p, it) {
    var cu = canFamRankUp(p, it), n = famNext(it), pv = cu.preview || (n ? famPreview(it) : null);
    var head = n ? "\u2192 " + esc(rankName(n)) + (pv && pv.chance != null ? " \u00b7 " + Math.round(100 * pv.chance) + "%" : "") : "";
    var body = (cu.ok || cu.reason === "Missing materials.") ? (pv && pv.lines.length ? pv.lines.map(esc).join("<br>") + "<br>" : "") + costHtml(p, famCost(it)) : esc(cu.reason || "");
    return '<div class="facts"><div class="card" data-forge-famrank="1"><div class="t"><b>' + esc(FS("title", "Rank Up")) + '</b> <span class="mut">' + head + '</span><div class="mut">' + body +
      (n ? '<div class="mut" style="opacity:.8">' + esc(FS("note", "Keeps its name and stats; certain, no Temper.")) + "</div>" : "") + (n && !isClassWeaponIt(it) && ((pv && pv.l1 > pv.l0) || isSet(it)) ? poolButton("rankup") : "") + "</div></div>" + btn("rankup", esc(FS("button", "Rank Up")), cu) + "</div></div>";
  }
  /* v88l: bag order is stable (inventory array order, no re-sort after an action).
     Locked / favorite pieces stay in a strip at the top so "keep this" really keeps it on top.
     Salvaging a row leaves the next row under your finger; scroll is kept by ABPanelScroll. */
  function isKept(it) { return !!(it && (it.locked || it.favorite)); }
  function salvageRows(p) {
    var l = (p.inventory.items || []).filter(function (it) { return isGear(it) || isCharm(it); });
    var kept = [], rest = [];
    l.forEach(function (it) { (isKept(it) ? kept : rest).push(it); });
    return { kept: kept, rest: rest };
  }
  function salvageCard(p, it) {
    var y = salvageYield(it), c = canSalvage(p, it), kept = isKept(it);
    var keepBtn = '<label class="salv-lock' + (kept ? " on" : "") + '"><input type="checkbox" data-bench-act="salv-keep" data-uid="' + esc(it.uid) + '"' + (kept ? " checked" : "") + ' aria-label="' + (kept ? "Unlock, allow salvage" : "Keep, lock from salvage") + '"><span class="salv-lock-ico" aria-hidden="true"></span><span class="salv-lock-lab">' + (kept ? "Locked" : "Keep") + "</span></label>";
    return '<div class="card salv-row' + (kept ? " is-locked" : "") + '" data-salv="' + esc(it.uid) + '" data-bench-act="salv-inspect" data-uid="' + esc(it.uid) + '"><div class="row">' + (root.ABBench && ABBench.icoWrap ? ABBench.icoWrap(W().icon(it), it) : '<div class="ico">' + W().icon(it) + "</div>") + '<div style="flex:1;min-width:0"><div class="nm">' + (kept ? '<span class="salv-lock-ico" aria-hidden="true"></span> ' : "") + esc(it.name) + ' <span class="mut">' + esc(root.ABCraft && ABCraft.rankLabel ? ABCraft.rankLabel(it) : it.rarity) + "</span></div><div class=\"mut\">" +
      Object.keys(y).map(function (k) { return y[k][0] + (y[k][1] > y[k][0] ? "\u2013" + y[k][1] : "") + " " + esc(W().matName(k)); }).join(" \u00b7 ") + (c.ok || kept ? "" : " \u00b7 " + esc(c.reason)) + "</div></div>" +
      keepBtn + (kept ? "" : btn("salvage", "Salvage", c, ' data-uid="' + esc(it.uid) + '"')) + "</div></div>";
  }
  function allBar(p) {
    var tx = allText(), below = getBelow(p), R = ranks(), all = protCfg().allValue || "all";
    var opts = R.slice(1).map(function (r) {
      return '<option value="' + esc(r) + '"' + (below === r ? " selected" : "") + ">" + esc(rankName(r)) + "</option>";
    }).join("") + '<option value="' + esc(all) + '"' + (below === all ? " selected" : "") + ">" + esc(tx.allLabel || "All") + "</option>";
    var conf = "";
    if (pendAll && pendAll.preview) {
      var pr = pendAll.preview, rank = rankName(pendAll.below);
      var ask = pendAll.below === all ? (tx.confirmAll || "Salvage {count} items?") : (tx.confirm || "Salvage {count} items at {rank} and below?");
      ask = ask.replace("{count}", String(pr.count)).replace("{rank}", rank || pendAll.below || "");
      conf = '<div class="card fconf salv-all-conf" data-keep="salv-all"><div class="nm">' + esc(ask) + "</div>" +
        '<div class="mut">' + esc(tx.get || "You get:") + " " + esc(pr.rangeText || "") + "</div>" +
        '<div class="fbtns"><button type="button" class="btn2 pri" data-bench-act="salv-all-yes">' + esc(tx.yes || "Salvage them") + '</button><button type="button" class="btn2" data-bench-act="salv-all-no">' + esc(tx.no || "Cancel") + "</button></div></div>";
    }
    var btnLab = below === all
      ? (tx.btnAll || tx.btn || "Salvage all")
      : String(tx.btn || "Salvage {rank} and below").replace("{rank}", rankName(below) || below || "");
    return '<div class="salv-all">' +
      '<label class="salv-all-lab">' + esc(tx.belowLabel || "Up to") +
      ' <select class="salv-all-sel" data-bench-act="salv-below" aria-label="' + esc(tx.belowLabel || "Up to") + '">' + opts + "</select></label>" +
      '<button type="button" class="btn2 pri" data-bench-act="salv-all">' + esc(btnLab) + "</button></div>" + conf;
  }
  function salvageHtml(s) {
    css(); var p = s.player, rows = salvageRows(p);
    var about = (C().salvage || {}).about || "";
    var h = '<div class="salv-toolbar">' + allBar(p) + "</div>" +
      '<div class="salv-top">' + (about ? '<div class="mut salv-about">' + esc(about) + "</div>" : "") + "</div>";
    if (!rows.kept.length && !rows.rest.length) return h + '<div class="card mut">No gear or charms in your bag.</div>';
    var kept = rows.kept.length ? '<div class="salv-kept" data-keep="salv-kept"><div class="salv-hd">Keeping</div>' + rows.kept.map(function (it) { return salvageCard(p, it); }).join("") + "</div>" : "";
    var rest = '<div class="salv-list" data-keep="salv-list">' + (rows.rest.length ? (rows.kept.length ? '<div class="salv-hd">Bag</div>' : "") + rows.rest.map(function (it) { return salvageCard(p, it); }).join("") : '<div class="card mut">No other gear in your bag.</div>') + "</div>";
    return h + kept + rest;
  }

  /* r401 (Scott t2405u): tap an item in the Salvage list to open the normal item card (with its equipped comparison).
     The card lives inside #panel, which sits under the bench overlay, so while inspecting the card (and its backdrop) is moved
     into #ui and #app is lifted above the bench. Closing puts everything back; the bench itself is never re-rendered by this,
     so the list stays where it was and Keep locks stay as they are. */
  var insp = null, inspMo = null, inspCss = false;
  function inspStyle() {
    if (inspCss || !root.document) return; inspCss = true;
    var s = document.createElement("style"); s.id = "ab-salv-inspect-style";
    s.textContent = "#ui>.detail.item-pop,#ui>#item-pop-back{pointer-events:auto}" +
      "#ui>.detail.item-pop .salv-card-btn{border-color:#ffb060}" +
      "#ab-bench .salv-row[data-bench-act=salv-inspect]{cursor:pointer}";
    document.head.appendChild(s);
  }
  function inspNodes() {
    var all = [].slice.call(document.querySelectorAll("#item-pop-back, .detail.item-pop"));
    /* r401: a closed card can be left behind in #panel; if the next open builds a fresh one, drop the stale copies so cards never stack. */
    ["item-pop-back", "detail", "detail-compare"].forEach(function (id) {
      var same = all.filter(function (e) { return e.id === id; });
      if (same.length < 2) return;
      var keep = same.filter(function (e) { return e.parentElement && e.parentElement.id === "panel"; }).pop() || same[same.length - 1];
      same.forEach(function (e) { if (e !== keep) { e.remove(); all = all.filter(function (x) { return x !== e; }); } });
    });
    return all;
  }
  function inspLift() {
    if (!insp) return;
    var ui = document.getElementById("ui"), pn = document.getElementById("panel"); if (!ui) return;
    inspNodes().forEach(function (e) { if (e.parentElement !== ui) ui.appendChild(e); });
    if (pn && !pn.classList.contains("hidden")) pn.classList.add("hidden");
    var card = document.getElementById("detail");
    if (card && card.classList.contains("item-pop") && card.getClientRects().length) inspButton(card);
  }
  function inspButton(card) {
    var acts = card.querySelector(".detail-actions"); if (!acts || !insp) return;
    var p = S().player, it = W().findItem(p, insp.uid);
    var b = acts.querySelector("[data-salv-card]");
    if (!it) { if (b) b.remove(); return; }
    var c = canSalvage(p, it), kept = isKept(it);
    if (!b) {
      b = document.createElement("button"); b.type = "button"; b.className = "btn slim salv-card-btn"; b.setAttribute("data-salv-card", "1");
      var drop = acts.querySelector('[data-act="drop"]');
      if (drop && drop.parentElement === acts) acts.insertBefore(b, drop); else acts.appendChild(b);
    }
    var lab = kept ? "Locked" : "Salvage";
    if (b.textContent !== lab) b.textContent = lab;
    var dis = kept || !c.ok; if (b.disabled !== dis) b.disabled = dis;
    if (!c.ok && !kept) b.title = c.reason || "";
  }
  function inspectOpen(uid) {
    var s = S(); if (!s || !s.ui || insp) return;
    inspStyle();
    var pn = document.getElementById("panel"), app = document.getElementById("app");
    insp = { uid: uid, panel: s.ui.panel, tab: s.ui.tab, sel: s.ui.selected, appZ: app ? app.style.zIndex : "", viewVis: (document.getElementById("view") || {style:{}}).style.visibility, pnHidden: pn ? pn.classList.contains("hidden") : true };
    s.ui.panel = "gear"; s.ui.tab = "pack"; s.ui.selected = { uid: uid, from: "inventory" }; s.ui.rev++;
    if (root.ASHBOUND && ASHBOUND.refresh) ASHBOUND.refresh();
    if (app) app.style.zIndex = "70";
    /* the world canvas would otherwise cover the bench; hide it so the salvage list shows dimmed behind the card */
    var vw = document.getElementById("view"); if (vw) vw.style.visibility = "hidden";
    inspLift();
    if (!inspMo && root.MutationObserver) {
      inspMo = new MutationObserver(function () {
        if (!insp) return;
        var s2 = S();
        if (inspBenchGone()) { inspectClose(true); return; } /* r401: bench closed or left Salvage under the card */
        if (!s2 || !s2.ui || !s2.ui.selected || s2.ui.selected.uid !== insp.uid) { inspectClose(false); return; }
        inspLift();
      });
      inspMo.observe(document.body, { childList: true, subtree: true });
    }
    [0, 60, 200].forEach(function (ms) { setTimeout(inspLift, ms); });
  }
  function inspectClose(deselect) {
    if (!insp) return;
    var was = insp; insp = null;
    if (inspMo) { inspMo.disconnect(); inspMo = null; }
    var s = S(), pn = document.getElementById("panel"), app = document.getElementById("app");
    var card = document.getElementById("detail"); if (card) { var b = card.querySelector("[data-salv-card]"); if (b) b.remove(); }
    inspNodes().forEach(function (e) { e.style.pointerEvents = ""; if (pn && e.parentElement !== pn) pn.appendChild(e); });
    if (app) app.style.zIndex = was.appZ;
    var vw2 = document.getElementById("view"); if (vw2) vw2.style.visibility = was.viewVis || "";
    if (s && s.ui) {
      if (deselect !== false) s.ui.selected = null;
      s.ui.panel = was.panel; s.ui.tab = was.tab; s.ui.rev++;
      if (root.ASHBOUND && ASHBOUND.refresh) ASHBOUND.refresh();
    }
    if (pn && was.panel == null) pn.classList.add("hidden");
    /* r401: Lock / Drop / Equip / To Stash on the card change the bag, so redraw the Salvage list (its scroll is kept by ABPanelScroll). */
    if (root.ABBench && ABBench.render) ABBench.render();
  }
  function inspBenchGone() {
    var b = document.getElementById("ab-bench");
    return !b || b.hidden || (root.ABBench && ABBench.tab && ABBench.tab() !== "salvage");
  }
  if (root.document) {
    document.addEventListener("click", function (ev) {
      if (!insp) return;
      var t = ev.target; if (!t || !t.closest) return;
      var sb = t.closest("[data-salv-card]");
      if (sb) {
        ev.preventDefault(); ev.stopPropagation();
        if (sb.disabled) return;
        var uid = insp.uid; inspectClose(true);
        var row = document.querySelector('#ab-bench .salv-row[data-salv="' + uid + '"] [data-bench-act="salvage"]');
        if (row && !row.disabled) row.click();
        return;
      }
      if (t.closest("#ui>.detail.item-pop")) {
        /* Equip / To Stash / Drop / Lock act on the item; let the game handle it, then end the inspect if the card closed or the item moved. */
        setTimeout(function () {
          if (!insp) return;
          var s = S(), p = s && s.player;
          if (!s.ui.selected || s.ui.selected.uid !== insp.uid) { inspectClose(false); return; }
          if (!p || !(p.inventory.items || []).some(function (x) { return x && x.uid === insp.uid; })) { inspectClose(true); if (root.ABBench) ABBench.render(); }
        }, 0);
        return;
      }
      if (t.closest("#item-pop-back")) { setTimeout(function () { if (insp && (!S().ui.selected)) inspectClose(false); }, 0); }
    }, true);
    document.addEventListener("pointerdown", function (ev) {
      if (!insp) return;
      var t = ev.target; if (t && t.closest && t.closest("#ui>#item-pop-back")) setTimeout(function () { if (insp && !S().ui.selected) inspectClose(false); }, 50);
    }, true);
  }
  function sel0(p) { return findAny(p, sel); }
  function forgeAct(act, el, s) {
    var p = s.player;
    if (act.indexOf("pool-") === 0) return poolAct(act, el, s);
    if (act === "pick") poolClose();
    if (act === "pick") { sel = el.getAttribute("data-uid"); return null; }
    if (act === "charm-free-toggle") { if (charmFreeAvailable()) charmFree = !charmFree; return null; }
    if (act === "fpl-slot") { pf.g = el.getAttribute("data-v") || "all"; return null; }
    if (act === "fpl-rank") { pf.r = (pf.r + 1) % Math.max(1, steps().length); return null; }
    var it = sel0(p); if (!it) return { ok: false, toast: "Pick an item.", kind: "bad" };
    if (act === "swapline") { swapPick = { uid: it.uid, line: el.getAttribute("data-line") }; return null; }
    if (act === "charm-reroll") { var rc = rerollCharm(p, it); if (!rc.ok && !rc.toast) rc.toast = rc.reason; return rc; }
    if (act === "charm-line-reforge") { var rl = reforgeCharmLine(p, it, +el.getAttribute("data-i")); if (!rl.ok && !rl.toast) rl.toast = rl.reason; return rl; }
    if (isCharm(it)) return null;
    var i = +el.getAttribute("data-i"), r = act === "hone" ? hone(p, it, i) : act === "reforge" ? reforge(p, it, i) : act === "imbue" ? imbue(p, it) : act === "rankup" ? rankUp(p, it) : act === "punch" ? punch(p, it) : act === "seal" ? seal(p, it) : act === "reroll" ? reroll(p, it, el.getAttribute("data-k")) : act === "swapelem" ? swapElement(p, it, el.getAttribute("data-el"), el.getAttribute("data-line") || undefined) : null;
    if (act === "swapelem" && r && r.ok) swapPick = { uid: it.uid, line: r.line };
    if (r && !r.ok && !r.toast) r.toast = r.reason;
    return r;
  }
  function salvageAct(act, el, s) {
    var p = s.player, r, tx = allText();
    if (act === "salv-inspect") {
      var iu = el.getAttribute("data-uid") || el.getAttribute("data-salv");
      if (iu && W().findItem(p, iu)) inspectOpen(iu);
      return { noRender: true };
    }
    if (act === "salv-below") { setBelow(p, el.value || el.getAttribute("data-v")); return null; }
    if (act === "salv-all") {
      var prev = previewBelow(p, getBelow(p));
      if (!prev.count) return { ok: false, toast: tx.none || "Nothing to salvage.", kind: "bad" };
      pendAll = { below: getBelow(p), preview: prev };
      return null;
    }
    if (act === "salv-all-no") { pendAll = null; return { ok: true, toast: tx.kept || "Kept.", kind: "good" }; }
    if (act === "salv-all-yes") { var b = pendAll && pendAll.below; pendAll = null; r = salvageBelow(p, b); }
    else if (act === "salv-low") r = salvageMany(p, ["common", "magic"]);
    else if (act === "salv-rare") r = salvageMany(p, ["rare"]);
    else if (act === "salv-keep") {
      var itK = W().findItem(p, el.getAttribute("data-uid"));
      if (!itK) r = { ok: false, reason: "Item not found." };
      else {
        var box = el.tagName === "INPUT" ? el : (el.querySelector && el.querySelector("input[type=checkbox]"));
        itK.locked = box && box.type === "checkbox" ? !!box.checked : !itK.locked;
        r = { ok: true, toast: itK.locked ? "Locked. Bulk salvage will skip it." : "Unlocked." };
      }
    }
    else if (act === "salvage") { var it = W().findItem(p, el.getAttribute("data-uid")); r = it ? salvage(p, it) : { ok: false, reason: "Item not found." }; }
    if (r && !r.ok && !r.toast) r.toast = r.reason;
    return r;
  }
  function init() {
    if (!bound && root.ABBus) { bound = true; ABBus.on("combat:killed", onKill); }
    if (root.ABBench) { ABBench.register({ id: "forge", label: "Forge", order: 20, html: forgeHtml, onAct: forgeAct, onClose: poolClose }); ABBench.register({ id: "salvage", label: "Salvage", order: 30, html: salvageHtml, onAct: salvageAct, onClose: function () { pendAll = null; } }); }
  }
  if (root.document) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init(); }
  root.ABForge = { honeBudgetBonus: honeBudgetBonus, honeScale: honeScale, rescaleHoneSteps: rescaleHoneSteps, honeStepFactor: honeStepFactor, honeKind: honeKind,  swapLines: swapLines, restoreDamageSwaps: restoreDamageSwaps, consumeDamageSwaps: consumeDamageSwaps, swapHone: swHoneAffix, affixPoolPreview: affixPoolPreview, poolButton: poolButton, poolViewHtml: poolViewHtml, poolAct: poolAct, poolClose: poolClose, reforgePool: reforgePool, imbuePick: imbuePick, on: on, craftLevel: craftLevel, addXp: addXp, levelFor: levelFor, isNormal: isNormal, isGear: isGear, isCharm: isCharm,
    honeTarget: honeTarget, canHone: canHone, hone: hone, honeChance: honeChance, honeStep: honeStep, canReforge: canReforge, reforge: reforge, imbueMax: imbueMax, canImbue: canImbue, imbue: imbue,
    themeGroups: themeGroups, themeSplit: themeSplit, themeChoose: themeChoose, lineRoll: lineRoll, nextRank: nextRank, rankCost: rankCost, famNext: famNext, famCost: famCost, famPreview: famPreview, famLineGoal: famLineGoal, lineFloors: lineFloors, poolRef: poolRef, fixedLineCount: fixedLineCount, famScore: famScore, famBudget: famBudget, lineQ: lineQ, canRankUp: canRankUp, rankUp: rankUp, rankPreview: rankPreview, imbueCapNote: imbueCapNote, addRankTemper: addRankTemper, baseMaxSockets: baseMaxSockets, maxSockets: maxSockets, isJewel: isJewel, affixForgeable: affixForgeable, famCap: famCap, famScore: famScore, canPunch: canPunch, punch: punch, canSeal: canSeal, seal: seal,
    rankTipHtml: rankTipHtml447, famBaseMods: famBaseMods, famApplyRank: famApplyRank, capstoneDrop: capstoneDrop, liftLines: liftLines, uniqueDrop: uniqueDrop, naturalFill: naturalFill, isCapstoneId: isCapstoneId, ashenFill: ashenFill, setLift: setLift, capstoneLoad: capstoneLoad,
    rangeKeys: rangeKeys, canReroll: canReroll, reroll: reroll, isElemLocked: isElemLocked, isSwapLineLocked: isSwapLineLocked, itemSwapTheme: itemSwapTheme, flatElemInfo: flatElemInfo, canSwapElement: canSwapElement, swapElement: swapElement, salvageYield: salvageYield, canSalvage: canSalvage, salvage: salvage, salvageMany: salvageMany, salvageBelow: salvageBelow, salvageCharms: salvageCharms, previewBelow: previewBelow, previewCharms: previewCharms, ranksBelow: ranksBelow, getBelow: getBelow, setBelow: setBelow, protectWhy: protectWhy, wornUids: wornUids, protectedUids: protectedUids, isProtected: isProtected,
    canRerollCharm: canRerollCharm, rerollCharm: rerollCharm, charmRerollCost: charmRerollCost, charmLines: charmLines,
    canReforgeCharmLine: canReforgeCharmLine, reforgeCharmLine: reforgeCharmLine, charmLineCost: charmLineCost, charmFreeAvailable: charmFreeAvailable, charmFreeOn: charmFreeOn, setCharmFree: setCharmFree,
    temperOn: temperOn, isKept: isKept, salvageRows: salvageRows, select: function (uid) { sel = uid; }, pickList: list, pickFilter: function (g, r) { if (g != null) pf.g = g; if (r != null) pf.r = r; return { g: pf.g, r: pf.r }; }, onKill: onKill, _rng: null };
})(typeof window !== "undefined" ? window : self);
