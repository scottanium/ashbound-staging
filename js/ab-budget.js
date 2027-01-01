/* v84w power budget (TTPC-76, docs/POWER-BUDGET.md). Every number lives in data/power-budget.json (loaded as ASHBOUND_DATA.powerBudget).
   Item level caps every system:
   - rarity: the premium above 1.0 (Legendary 1.8, Fabled 3.5, Mythical 7) blends in from base.rarityBlend.fromIlvl to fullIlvl
     (js/ab-power.js rarityPower asks effRarity). Families listed in rarityBlend.exempt (uniques, set pieces) keep their table value.
   - awaken: the stage an item fights at is also capped by awaken.unlockByIlvl (js/ab-power.js activeStage, js/ab-awaken.js).
   - affix tiers: the tier table is items.json affixTiers.byLevel (js/ab-ledata.js tierForLevel); hone stops at the item level's tier.
   - systemShares: hone, gems and runewords may only add their share of the item's level-and-rarity base, and all crafted systems
     together no more than combinedCap (meter() below; hone is refused past its share in js/ab-forge.js and recomputed on load).
   Off switch: data/power-budget.json enforce:false, or ?budget=off on staging (old v84v numbers). */
(function (root) {
  "use strict";
  function D() { return root.ASHBOUND_DATA || {}; }
  function B() { return D().powerBudget || null; }
  var offSearch = null, offVal = false;
  function off() {
    try {
      var q = root.location && root.location.search || "";
      if (q === offSearch) return offVal;
      offSearch = q;
      offVal = /(?:^|[?&])budget=off(?:&|$)/.test(q);
      return offVal;
    } catch (e) { return false; }
  }
  function on() { var b = B(); return !!(b && b.enforce !== false && !off() && (!root.ABPower || ABPower.on())); }
  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function isUniq(it) { return !!(it && (it.uniqueId || it.rarity === "unique")); }
  function isSet(it) { return !!(it && (it.setId || it.rarity === "set")); }
  function family(it) { return isUniq(it) ? "unique" : isSet(it) ? "set" : "normal"; }
  /* ---------- rarity blend ---------- */
  function blend(ilvl) {
    var rb = ((B() || {}).base || {}).rarityBlend || {}, lo = rb.fromIlvl == null ? 14 : rb.fromIlvl, hi = rb.fullIlvl == null ? 50 : rb.fullIlvl;
    var l = ilvl || 1;
    if (hi <= lo) return l >= hi ? 1 : 0;
    return clamp01((l - lo) / (hi - lo));
  }
  function blendExempt(it) { var ex = ((((B() || {}).base || {}).rarityBlend || {}).exempt) || []; return ex.indexOf(family(it)) >= 0; }
  /* v87f: a unique / set piece ranked up at the Forge keeps the table value of the rank it dropped at (it.forgeRank.from) and
     gets the premium above that blended by item level, the same blend normal items use, so the level gate holds.
     Switch: data/power.json crafting.rankUpFamily.blendForged (false = full table value). */
  function forgedRarity(it, raw) {
    var fam = ((((D().power || {}).crafting) || {}).rankUpFamily) || {}, rp = ((D().power || {}).rarityPower) || {};
    if (fam.blendForged === false) return raw;
    var fromTier = (it.forgeRank && it.forgeRank.from) || (it.tierRoll && it.tierRoll.from) || "";
    var from = root.ABPower && ABPower.tierValue ? ABPower.tierValue(it, fromTier) : rp[fromTier]; if (from == null) from = 1;
    var blended = raw <= 1 ? raw : 1 + (raw - 1) * blend(it.ilvl);
    return Math.max(Math.min(from, raw), blended);
  }
  /* raw = the power.json rarityPower for the item's rank */
  function effRarity(it, raw) {
    if (on() && raw != null && it && (it.forgeRank || it.tierRoll) && blendExempt(it)) return forgedRarity(it, raw); /* v87h: a set piece rolled above its set's baseRarity (item.tierRoll) blends the same way */
    if (!on() || raw == null || raw <= 1 || blendExempt(it)) return raw;
    return 1 + (raw - 1) * blend(it && it.ilvl);
  }
  /* ---------- awaken stage by item level ---------- */
  function unlockRows() { var a = (B() || {}).awaken || {}; return a.unlockByIlvl || [[1, 0], [20, 1], [30, 2], [40, 3], [45, 4], [50, 5]]; }
  function maxStageForIlvl(ilvl) {
    if (!on()) return 99;
    var l = ilvl || 1, s = 0;
    unlockRows().forEach(function (r) { if (l >= r[0]) s = Math.max(s, r[1]); });
    return s;
  }
  function ilvlForStage(stage) { var rows = unlockRows(); for (var i = 0; i < rows.length; i++) if (rows[i][1] >= stage) return rows[i][0]; return null; }
  /* r455 (Scott t2507u): the same thresholds now depend on the hero's level. */
  var heroCtx = null;
  function heroLevel(it) {
    var p = heroCtx || (root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.player);
    if (p && p.level != null && Number.isFinite(+p.level)) return Math.max(1, Math.floor(+p.level));
    return (it && it.ilvl) || 1; /* data previews without a loaded hero */
  }
  function levelStage(it) { return maxStageForIlvl(heroLevel(it)); }
  function withHero(p, fn) {
    var prev = heroCtx; heroCtx = p || prev;
    try { return fn(); } finally { heroCtx = prev; }
  }
  function capStage(it, s) { return Math.min(s, levelStage(it)); }
  /* ---------- system shares ---------- */
  var SYS = ["affixesSlotsImbue", "hone", "enchant", "setBinding", "gems", "runewords"];
  function shares() { var s = (B() || {}).systemShares || {}, o = {}; SYS.forEach(function (k) { o[k] = typeof s[k] === "number" ? s[k] : Infinity; }); o.combinedCap = typeof s.combinedCap === "number" ? s.combinedCap : Infinity; return o; }
  function share(k) { return shares()[k]; }
  /* ---------- the share meter (weapons) ----------
     Shares are measured on the weapon's offense score, the same one tests/power_budget.py uses: weapon damage after item power,
     plus enhanced damage on that, plus flat elemental damage after item power (awaken left out; it is the separate multiplier).
     The base a share is taken from is the item as it rolled: its level-and-rarity item power on the base weapon plus its affixes
     at their pool (unhoned) values. Hone may add systemShares.hone of that, socketed gems/runes systemShares.gems, a finished
     runeword systemShares.runewords, and everything crafted together no more than combinedCap.
     systemShares.enforce says which shares the game clamps today (others are measured and shown in the meter only).
     Armor and jewelry have no offense score yet: for them the item-level tier cap and the awaken cap are the limits. */
  var ELEM = ["fireDamage", "coldDamage", "lightningDamage", "poisonDamage", "physicalDamage"]; /* v87: flat physical (Honed/Barbed/Serrated) is metered like flat element */
  function enforced(k) { var e = ((B() || {}).systemShares || {}).enforce; if (!e) return true; return e[k] !== false; }
  function poolDef(a) { if (!a || !a.id) return null; var l = (D().prefixes || []).concat(D().suffixes || []); for (var i = 0; i < l.length; i++) if (l[i].id === a.id) return l[i]; return null; }
  function avg(v) { if (Array.isArray(v)) { var n = v.filter(function (x) { return typeof x === "number"; }); return n.length ? n.reduce(function (a, b) { return a + b; }, 0) / n.length : 0; } return typeof v === "number" ? v : 0; }
  function socketMods(it, s) {
    if (!s) return null;
    if (s.gemId) { var g = (D().shards || []).find(function (x) { return x.id === s.gemId; }); if (!g) return null; var m = g.modsBySlot || {}; return m[it.slot] || m.default || null; }
    if (s.runeId) { var r = (D().runes || []).find(function (x) { return x.id === s.runeId; }); return r ? r.mods : null; }
    return null;
  }
  function wordModsList(it) {
    var ids = (root.ABRunes && ABRunes.itemWords) ? ABRunes.itemWords(it) : ((it.twinRuneword || it.uniqueId === "ashen_twinrune_crown") && Array.isArray(it.runewords) ? it.runewords.filter(Boolean) : (it.runeword ? [it.runeword] : []));
    var out = [];
    ids.forEach(function (id) { var w = (D().runewords || []).find(function (x) { return x.id === id; }); if (w) out.push(root.ABRunes && ABRunes.wordMods ? ABRunes.wordMods(it, w) : w.mods); });
    return out;
  }
  function wordMods(it) { var a = wordModsList(it); return a[0] || null; }
  function meterable(it) { return !!(it && it.slot === "weapon" && !isUniq(it) && !isSet(it) && Array.isArray(it.affixes) && ((it.dmgMin || 0) + (it.dmgMax || 0)) > 0); }
  /* pieces: list of mod bags; returns {ed, flat} */
  function sumBags(bags) { var ed = 0, flat = 0; bags.forEach(function (m) { if (!m) return; ed += +m.enhancedDamage || 0; ELEM.forEach(function (k) { if (m[k] != null) flat += avg(m[k]); }); }); return { ed: ed, flat: flat }; }
  function score(it, bags) {
    var P = root.ABPower ? ABPower.levelPower(it.ilvl || 1) * ABPower.rarityPower(it) * ABPower.budget(it) : 1, U = root.ABPower ? ABPower.utilityMul(it) : 1;
    var base = P * ((it.dmgMin || 0) + (it.dmgMax || 0)) / 2, s = sumBags(bags);
    return base + base * U * s.ed / 100 + P * s.flat;
  }
  function natMods(a) {
    var d = poolDef(a);
    if (a && a.damageSwap && a.damageSwap.natural) return a.damageSwap.natural;
    return (a && a.honed > 0 && d) ? d.mods : (a && a.mods);
  }
  /* r413: larger hone steps spend the same budget as the original 15% steps.
     Only the budget reads these copies; the item and its displayed stats keep their full values. */
  function budgetHoneMods(a) {
    if (!a) return null;
    var m = a.mods;
    if (!m || !(a.honeMul > 1) || !(a.honed > 0) || !root.ABForge || !ABForge.honeBudgetBonus) return m;
    var bonus = a.honeMul - 1, eq = ABForge.honeBudgetBonus(a);
    if (!(eq < bonus)) return m;
    var o = {};
    for (var q in m) {
      var v = m[q];
      function norm(x) {
        if (typeof x !== "number") return x;
        var y = x * (1 + eq) / a.honeMul;
        return x >= 0 ? Math.min(x, y) : Math.max(x, y);
      }
      if (q === "enhancedDamage") o[q] = norm(v);
      else if (ELEM.indexOf(q) >= 0) o[q] = Array.isArray(v) ? v.map(norm) : norm(v);
      else o[q] = v;
    }
    return o;
  }
  function meter(it) {
    if (!on() || !meterable(it)) return null;
    var nat = (it.affixes || []).map(natMods), honed = (it.affixes || []).map(budgetHoneMods);
    var sock = (it.sockets || []).map(function (s) { return socketMods(it, s); }), word = wordModsList(it);
    var gems = it.runeword ? [] : sock, rw = it.runeword ? sock.concat(word) : [];
    var n = score(it, nat), sh = shares();
    var add = { hone: score(it, honed) - n, gems: score(it, nat.concat(gems)) - n, runewords: score(it, nat.concat(rw)) - n, enchant: 0, setBinding: 0 };
    var o = { natural: n, add: add, share: {}, cap: {}, mul: {}, enforce: {} };
    var used = 0;
    ["hone", "gems", "runewords", "enchant", "setBinding"].forEach(function (k) {
      var a = Math.max(0, add[k]), c = sh[k] * n, en = enforced(k);
      o.share[k] = n > 0 ? a / n : 0; o.cap[k] = sh[k]; o.enforce[k] = en;
      o.mul[k] = (en && a > c && a > 0) ? c / a : 1;
      used += a * o.mul[k];
    });
    /* combined cap: shrink the runtime-clamped systems (gems, runewords) further if the total is over */
    var cc = sh.combinedCap * n;
    if (used > cc && used > 0) {
      var fixed = Math.max(0, add.hone) * o.mul.hone, flex = used - fixed, room = Math.max(0, cc - fixed), f = flex > 0 ? Math.min(1, room / flex) : 1;
      ["gems", "runewords", "enchant", "setBinding"].forEach(function (k) { if (o.enforce[k] || enforced("combinedCap")) o.mul[k] *= f; });
    }
    o.total = n > 0 ? used / n : 0;
    return o;
  }
  /* factor for a system's mods on this item (1 = no clamp). hone is enforced at the forge and on load, so it is not scaled here. */
  var cache = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function sig(it) { return [it.ilvl, it.rarity, it.tier, Array.isArray(it.runewords) ? it.runewords.join("+") : (it.runeword || ""), (it.affixes || []).map(function (a) { return a && (a.id + ":" + (a.honed || 0)); }).join(","), (it.sockets || []).map(function (s) { return s ? (s.gemId || s.runeId || "?") : "-"; }).join(","), it.dmgMin, it.dmgMax, JSON.stringify(((B() || {}).systemShares) || {})].join("|"); }
  function sysMul(it, k) {
    if (!on() || !it || k === "hone" || !meterable(it)) return 1;
    var key = sig(it), c = cache && cache.get(it);
    if (!c || c.key !== key) { c = { key: key, m: meter(it) }; if (cache) cache.set(it, c); }
    return c.m && c.m.mul[k] != null ? c.m.mul[k] : 1;
  }
  /* ---------- hone limits (js/ab-forge.js) ---------- */
  function step(a) { var h = (((D().power || {}).crafting) || {}).hone || {}; var b = h.stepPct == null ? 0.15 : h.stepPct; return b * (a && root.ABForge && ABForge.honeStepFactor ? ABForge.honeStepFactor(a) : 1); } /* r413: per-stat hone step */
  function tierCap(it) { return root.ABLeData && ABLeData.tierForLevel ? ABLeData.tierForLevel(it && it.ilvl || 1) : 7; }
  function natTier(d) { return d.tier || (root.ABLeData && ABLeData.tierForLevel ? ABLeData.tierForLevel(d.level || 1) : 1); }
  function scaleBag(m, k) { var o = {}; for (var q in m) { var v = m[q]; o[q] = (q === "skills" || q === "treeSkills") ? v : Array.isArray(v) ? v.map(function (x) { return Math.round(x * k); }) : (typeof v === "number" ? Math.round(v * k * 10) / 10 : v); } return o; }
  function setHoned(a, d, n) { a.honed = n; if (n > 0) { a.honeMul = 1 + step(a) * n; a.mods = scaleBag(d.mods, a.honeMul * (a.roll || 1)); } else { delete a.honeMul; a.mods = a.roll && root.ABPower && ABPower.scaleRolled ? ABPower.scaleRolled(d.mods, a.roll) : d.mods; } a.tier = Math.min(7, natTier(d) + n); }
  function baseStep() { var h = (((D().power || {}).crafting) || {}).hone || {}; return h.stepPct == null ? 0.15 : h.stepPct; }
  function saveBudget(a) {
    return { v: "v84w", tier: a.tier, honed: a.honed, honeMul: a.honeMul == null ? null : a.honeMul, mods: a.mods,
      honeBudgetBonus: a.honeBudgetBonus == null ? null : a.honeBudgetBonus };
  }
  function trimHoned(a, d, n) {
    var oldN = a.honed || 0;
    if (!(oldN > 0) || !a.mods || !root.ABForge || !ABForge.honeBudgetBonus) { setHoned(a, d, n); return; }
    var oldMul = a.honeMul || 1, eq = ABForge.honeBudgetBonus(a);
    a.honed = n;
    if (n > 0) {
      a.honeMul = Math.round((1 + (oldMul - 1) * n / oldN) * 1000) / 1000;
      a.mods = ABForge.honeScale(a.mods, a.honeMul / oldMul);
      a.honeBudgetBonus = Math.round(eq * n / oldN * 1000) / 1000;
    } else {
      a.mods = ABForge.honeScale(a.mods, 1 / oldMul);
      delete a.honeMul; delete a.honeBudgetBonus;
    }
    a.tier = Math.min(7, natTier(d) + n);
  }
  /* would one more hone step on affix idx stay inside the hone share? (swaps to a bigger pool entry are the affix system, not hone) */
  function honeRoom(it, idx) {
    if (!on() || !enforced("hone") || !meterable(it)) return { ok: true };
    var a = (it.affixes || [])[idx], d = poolDef(a); if (!a || !d) return { ok: true };
    var copy = JSON.parse(JSON.stringify(it)), ca = copy.affixes[idx];
    if (ca.damageSwap && root.ABForge && ABForge.swapHone) {
      var rg = (((((D().power || {}).crafting || {}).hone || {}).rng) || {});
      var ranked = rg.enabled !== false && rg.chance && rg.chance[it.tier];
      var beforeEq = root.ABForge.honeBudgetBonus ? ABForge.honeBudgetBonus(ca) : Math.max(0, (ca.honeMul || 1) - 1);
      ABForge.swapHone(ca, (a.tier || 1) + 1, ranked && rg.stepMin != null ? Math.max(rg.stepMin, step(ca)) : step(ca));
      ca.honeBudgetBonus = Math.round((beforeEq + baseStep()) * 1000) / 1000;
    } else {
      setHoned(ca, d, (a.honed || 0) + 1);
      ca.honeBudgetBonus = baseStep() * ca.honed;
    }
    var m = meter(copy); if (!m) return { ok: true };
    var cap = shares().hone;
    return m.share.hone <= cap + 1e-9 ? { ok: true, share: m.share.hone } : { ok: false, share: m.share.hone, cap: cap, reason: "Hone budget full: honing may add up to +" + Math.round(cap * 100) + "% to this item (item level " + (it.ilvl || 1) + ")." };
  }
  /* ---------- on load: relabel tiers, re-cap hones (originals kept in affix.overBudget, restored first so a looser rule gives them back) */
  function fixItem(it) {
    if (!on() || !it || isUniq(it) || isSet(it) || !Array.isArray(it.affixes)) return false;
    var changed = false, cap = tierCap(it);
    it.affixes.forEach(function (a) {
      var d = poolDef(a); if (!a || !d) return;
      if (a.damageSwap && a.mods && Array.isArray(a.mods[a.damageSwap.currentKey])) return; /* r387: keep the converted line and its honed value */
      if (a.overBudget) { var ob = a.overBudget; a.honed = ob.honed; if (ob.honeMul != null) a.honeMul = ob.honeMul; else delete a.honeMul;
        if (ob.honeBudgetBonus != null) a.honeBudgetBonus = ob.honeBudgetBonus; else delete a.honeBudgetBonus;
        a.mods = ob.mods; a.tier = ob.tier; delete a.overBudget; changed = true; }
      var n = a.honed || 0, nt = natTier(d), allowed = Math.max(0, Math.min(n, Math.max(0, Math.min(7, cap) - nt)));
      if (allowed < n) { a.overBudget = saveBudget(a); trimHoned(a, d, allowed); changed = true; }
      else { var want = n > 0 ? Math.min(7, nt + n) : nt; if (a.tier !== want) { a.tier = want; changed = true; } }
    });
    if (enforced("hone") && meterable(it)) {
      var guard = 0, m = meter(it);
      while (m && m.share.hone > shares().hone + 1e-9 && guard++ < 60) {
        var best = -1, bn = 0;
        it.affixes.forEach(function (a, i) { if (a && (a.honed || 0) > bn && poolDef(a)) { var mm = natMods(a) || {}; if (!a.damageSwap && (mm.enhancedDamage != null || ELEM.some(function (k) { return mm[k] != null; }))) { best = i; bn = a.honed; } } });
        if (best < 0) break;
        var a = it.affixes[best], d = poolDef(a);
        if (!a.overBudget) a.overBudget = saveBudget(a);
        trimHoned(a, d, a.honed - 1); changed = true; m = meter(it);
      }
    }
    return changed;
  }
  root.ABBudget = { heroLevel: heroLevel, levelStage: levelStage, withHero: withHero, on: on, blend: blend, effRarity: effRarity, maxStageForIlvl: maxStageForIlvl, ilvlForStage: ilvlForStage, capStage: capStage,
    shares: shares, share: share, family: family, SYSTEMS: SYS, enforced: enforced, meter: meter, sysMul: sysMul, honeRoom: honeRoom, fixItem: fixItem,
    tierCap: tierCap };
})(typeof window !== "undefined" ? window : self);
