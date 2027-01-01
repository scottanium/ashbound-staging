// Unique signature effects. Listens on ABBus and writes numbers onto the
// item or hero for the existing combat/stat path to read. Combat resolution
// still goes through the hooked apply() (the game's D()).
(function (root) {
  "use strict";

  var hook = { apply: null, float: null, recalc: null };
  var fired = [];
  var bound = false;
  var styleDone = false;

  function data() {
    return root.ASHBOUND_DATA || {};
  }

  function table() {
    return data().uniqueEffects || {};
  }

  function types() {
    return table().types || [];
  }

  function typeDef(id) {
    if (!id) return null;
    var list = types();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function rarityId(item) {
    if (!item) return "epic";
    if (root.ABCraft && ABCraft.displayId) {
      var id = ABCraft.displayId(item);
      if (id) return id;
    }
    return item.tier || "epic";
  }

  function rankField(item, field, fallbackBag) {
    var id = rarityId(item);
    var def = root.ABCraft && ABCraft.rarityDef && ABCraft.rarityDef(id);
    if (def && def[field] != null) return def[field];
    var bag = fallbackBag || {};
    return bag[id] != null ? bag[id] : 1;
  }

  function rarityMul(item) {
    return rankField(item, "effectMul", table().rarityMul);
  }

  function statMul(item) {
    if (root.ABPower && ABPower.on()) return 1; // v84q: rarity is in Item Power (js/ab-power.js), not baked into fixedMods
    return rankField(item, "uniqueStatMul", table().statMul);
  }

  function curve() {
    return data().milestones || data().milestoneCurve || {};
  }

  function consumedNow(item) {
    if (!item) return false;
    var st = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.player;
    if (st && st.consume && st.consume.uid === item.uid && !item.dormant) return true;
    return !!(item._consumeArmed && !item.dormant);
  }

  function consumeMul(item) {
    if (!consumedNow(item)) return 1;
    if (item.consumeMul && item.consumeMul !== 1) return item.consumeMul;
    return milestoneMul(item.consumeLevel || 0);
  }

  function milestoneMul(level) {
    var c = curve();
    var cap = c.consumeCap || 20;
    var pkg = c.package != null ? c.package : 0.5;
    var n = Math.max(0, Math.min(cap, level || 0));
    if (!n) return 1;
    var weights = c.weights || { "5": 1, "10": 1.6, "15": 2.5, "20": 4 };
    var keys = Object.keys(weights).map(Number).sort(function (a, b) { return a - b; });
    var total = 0;
    for (var i = 0; i < keys.length; i++) total += weights[String(keys[i])] || 0;
    if (total <= 0) return 1;
    var between = c.betweenShare != null ? c.betweenShare : 0.4;
    var spike = c.spikeShare != null ? c.spikeShare : 0.6;
    var acc = 0;
    var prev = 0;
    for (var k = 0; k < keys.length; k++) {
      var at = keys[k];
      var w = (weights[String(at)] || 0) / total;
      if (n >= at) {
        acc += w;
        prev = at;
        continue;
      }
      var span = at - prev;
      var into = n - prev;
      if (span > 0 && into > 0) acc += w * between * (into / span);
      break;
    }
    // Full milestones include their spike share; the last completed one already added full w.
    // The definition "60% lands on the milestone, 40% drips" is already encoded by
    // giving the full weight once the milestone is reached, and only betweenShare
    // of the upcoming weight while climbing toward it.
    return 1 + pkg * acc;
  }

  function scaleVal(v, mul) {
    if (typeof v !== "number") return v;
    var s = v * mul;
    if (Math.abs(v - Math.round(v)) < 1e-9) return Math.round(s);
    return Math.round(s * 100) / 100;
  }

  /* v88t (Scott t1127u): signature damage / heal / absorb / mana catch up part of the gap between the effect rank
     multiplier (unique-effects.json rarityMul, Mythical 2.2) and the stat rank multiplier (power.json rarityPower, Mythical 7).
     All numbers live in data/power-budget.json signatureEffects. Blended by item level so ilvl 14 and under is unchanged. */
  function sigCfg() { var b = data().powerBudget || {}; return b.signatureEffects || {}; }
  function sigBlend(ilvl, cfg) {
    var bl = (cfg && cfg.blend) || {}, lo = bl.fromIlvl == null ? 14 : bl.fromIlvl, hi = bl.fullIlvl == null ? 50 : bl.fullIlvl, l = ilvl || 1;
    if (hi <= lo) return l >= hi ? 1 : 0;
    return Math.max(0, Math.min(1, (l - lo) / (hi - lo)));
  }
  function sigFamily(item) {
    if (!item) return "unique";
    if (item.setBonusFx) return item.setFullFx ? "setFull" : "setTwo";
    var _wids = itemWordIds(item);
    if (_wids.length) return _wids.some(function (id) { return root.ABRunes && ABRunes.isElder && ABRunes.isElder(id); }) ? "elder" : "runeword";
    if (item.ashen || (root.ABAshen && ABAshen.isAshen && ABAshen.isAshen(item))) return "ashen";
    return "unique";
  }
  function signatureCatchUp(item) {
    var cfg = sigCfg();
    if (!cfg || cfg.enabled === false || !item) return 1;
    var tier = root.ABPower && ABPower.tierOf ? ABPower.tierOf(item) : (item.tier || "epic");
    var rpBag = (((root.ABPower && ABPower.cfg && ABPower.cfg()) || {}).rarityPower) || {};
    var rp = rpBag[tier]; if (rp == null) rp = 1;
    /* v95r changes dropped stat lines only; signature effects keep their previous strength. */
    var td456 = ((((root.ABPower && ABPower.cfg && ABPower.cfg()) || {}).rarityTierDrops || {}).legacy || {});
    if (Object.prototype.hasOwnProperty.call(td456, tier)) rp = td456[tier];
    var rm = rarityMul(item) || 1;
    var gap = rp / rm;
    if (cfg.neverNerf !== false && gap < 1) gap = 1;
    var strength = cfg.strength == null ? 1 : cfg.strength;
    var fam = (cfg.familyMul || {})[sigFamily(item)]; if (fam == null) fam = 1;
    var f = 1 + (gap - 1) * strength * sigBlend(item.ilvl, cfg) * fam;
    if (cfg.neverNerf !== false) f = Math.max(1, f);
    return f;
  }


  /* v88v (Scott t1134u): signature magnitudes as a percent of the triggering hit, weapon hit, player life or mana.
     Rules live in data/power-budget.json signatureEffects.percent. */
  function pctCfg() { return sigCfg().percent || {}; }
  function pctOn() { var c = pctCfg(); return !!(c && c.enabled !== false && c.types); }
  function pctIlvlMul(ilvl) {
    var c = pctCfg();
    var lo = c.lowIlvl == null ? 1 : c.lowIlvl, hi = c.fullIlvl == null ? 50 : c.fullIlvl;
    var lowMul = c.lowMul == null ? 0.35 : c.lowMul, l = ilvl || 1, t;
    if (hi <= lo) t = l >= hi ? 1 : 0;
    else t = Math.max(0, Math.min(1, (l - lo) / (hi - lo)));
    return lowMul + (1 - lowMul) * t;
  }
  function roundPct(v) {
    if (typeof v !== "number" || !isFinite(v)) return v;
    var r = Math.round(v * 10) / 10;
    return Math.abs(r - Math.round(r)) < 1e-9 ? Math.round(r) : r;
  }
  // v95i: percentage effects use the same visible Forge rank steps as flat effects.
  function rankPct447(item) {
    if (!item || (item.setBonusFx && !item.forgeRank)) return 1;
    var C0 = (((root.ASHBOUND_DATA || {}).power || {}).crafting) || {};
    var F = (C0.rankUpFamily || {}).effectMul || {};
    var tier = root.ABPower && ABPower.tierOf ? ABPower.tierOf(item) : (item.tier || item.rarity);
    var fe = +F[tier] || 1;
    if (fe <= 1) return 1;
    if (item.ashen || (root.ABCraft && ABCraft.isAshen && ABCraft.isAshen(item))) {
      var fm = pctCfg().familyMul || {}, af = fm.ashen || 1, uf = fm.unique || 1;
      var prem = Math.max(1, +((C0.uniqueDrops || {}).ashen || {}).premium || 1);
      return Math.max(1, fe * prem * uf / af);
    }
    if (item.forgeRank && (item.uniqueId || item.rarity === "unique" || item.setId || item.rarity === "set")) return fe;
    return 1;
  }
  function effectPct(item, typ, capstone) {
    var c = pctCfg();
    if (!pctOn() || !typ) return null;
    var rule = (c.types || {})[typ.id];
    if (!rule || typeof rule.pct !== "number") return null;
    var fam = (c.familyMul || {})[sigFamily(item)]; if (fam == null) fam = 1;
    var cap = capstone ? (c.capstoneMul == null ? 1 : c.capstoneMul) : 1;
    var mul = fam * cap * pctIlvlMul(item && item.ilvl);
    var pct = rule.pct * mul;
    if (c.maxPct != null) pct = Math.min(pct, c.maxPct);
    var lifePct = typeof rule.monsterLifePct === "number" ? rule.monsterLifePct * mul : null;
    if (lifePct != null && c.maxPct != null) lifePct = Math.min(lifePct, c.maxPct);
    var wardMax = typeof rule.maxPct === "number" ? rule.maxPct * mul : null;
    if (wardMax != null && c.maxPct != null) wardMax = Math.min(wardMax, c.maxPct);
    var forge447 = rankPct447(item);
    if (forge447 !== 1) {
      pct *= forge447;
      if (lifePct != null) lifePct *= forge447;
      if (wardMax != null) wardMax *= forge447;
    }
    return { pct: pct, lifePct: lifePct, wardMaxPct: wardMax, rule: rule, mul: mul };
  }
  function currentState() { return root.ASHBOUND && ASHBOUND.state || null; }
  function sheetOf(state) {
    var st = state || currentState();
    return (st && st.sheet) || {};
  }
  function avgPair(a, b) { return ((+a || 0) + (+b || 0)) / 2; }
  function weaponHit(state) {
    var sh = sheetOf(state), c = pctCfg();
    var w = avgPair(sh.physMin, sh.physMax);
    if (c.weaponIncludesElements !== false) {
      w += avgPair(sh.fireMin, sh.fireMax) + avgPair(sh.coldMin, sh.coldMax) + avgPair(sh.lightMin, sh.lightMax) + avgPair(sh.poisonMin, sh.poisonMax);
    }
    return Math.max(0, w);
  }
  function playerLife(state) {
    var st = state || currentState(), sh = sheetOf(st);
    return Math.max(0, sh.life || (st && st.player && st.player.hp) || 0);
  }
  function playerMana(state) {
    var st = state || currentState(), sh = sheetOf(st);
    return Math.max(0, sh.mana || (st && st.player && st.player.mana) || 0);
  }
  function isProcKind(kind) {
    return kind === "effect" || kind === "thorns" || kind === "dot" || kind === "lava" || kind === "explode";
  }
  function payloadKind(payload) {
    return payload && (payload.kind || (payload.packet && payload.packet.kind));
  }
  function killingHit(payload, state) {
    var t = payload && payload.target;
    if (t && t._abLastPlayerHitPre > 0 && (pctCfg().critProcBasis || "preCrit") === "preCrit") return t._abLastPlayerHitPre;
    if (t && t._abLastPlayerHit > 0) return t._abLastPlayerHit;
    if (payload && payload.amount > 0 && !isProcKind(payloadKind(payload))) return payload.amount;
    return weaponHit(state);
  }
  function monsterMaxLife(target) {
    if (!target) return 0;
    return Math.max(0, target.maxHp || target.hpMax || target.life || 0);
  }
  var lastDerived = false; /* v90r core: the next applyHit is a % of a hit (that hit's payoff is stripped in ABTree core) */
  function pctCombatAmount(nums, payload, state) {
    if (!nums || !nums._pctMode) return null;
    var of = nums._pctOf, pct = nums.pct || 0;
    lastDerived = !(of === "life" || of === "mana" || of === "weapon");
    if (of === "life") return playerLife(state) * pct / 100;
    if (of === "mana") return playerMana(state) * pct / 100;
    if (of === "weapon") return weaponHit(state) * pct / 100;
    if (of === "kill") {
      var kh = killingHit(payload, state);
      if (!(t0Pre(payload))) kh = uncritHit(kh, payload);
      var fromHit = kh * pct / 100;
      var ml = monsterMaxLife(payload && payload.target);
      var fromLife = nums.lifePct != null ? ml * nums.lifePct / 100 : 0;
      var amt = (nums._combine === "max") ? Math.max(fromHit, fromLife) : fromHit;
      if (nums._capOfHit != null && kh > 0) amt = Math.min(amt, kh * nums._capOfHit / 100);
      return Math.max(0, amt);
    }
    /* of hit: the triggering hit */
    var hit = payload && payload.amount > 0 ? payload.amount : weaponHit(state);
    hit = uncritHit(hit, payload);
    return Math.max(0, hit * pct / 100);
  }
  /* v88x-sets (Scott 8:56): a damage proc that is a percent of the triggering hit used the post-crit amount, so a crit
     multiplied both the hit and the proc (and the set's crit_ignite only fires on crits, so it always got the crit
     multiplier). With critProcBasis "preCrit" the proc is a percent of the same hit without its crit multiplier.
     The crit itself is unchanged. data/power-budget.json signatureEffects.percent.critProcBasis. */
  function t0Pre(payload) {
    var t = payload && payload.target;
    return !!(t && t._abLastPlayerHitPre > 0);
  }
  function uncritHit(hit, payload) {
    var c = pctCfg();
    if ((c.critProcBasis || "preCrit") !== "preCrit" || !payload || !payload.crit) return hit;
    var m = payload.critApplied;
    if (!(m > 1) && payload.state && payload.state.sheet) m = payload.state.sheet.critMult;
    if (m > 1) return hit / m;
    return hit;
  }
  function previewAmount(nums, state) {
    if (!nums || !nums._pctMode) return null;
    var of = nums._pctOf, pct = nums.pct || 0;
    if (of === "life") return playerLife(state) * pct / 100;
    if (of === "mana") return playerMana(state) * pct / 100;
    if (of === "kill") {
      var kh = weaponHit(state);
      var amt = kh * pct / 100;
      if (nums._capOfHit != null && kh > 0) amt = Math.min(amt, kh * nums._capOfHit / 100);
      return amt;
    }
    return weaponHit(state) * pct / 100;
  }
  function applyPercentOverlay(out, item, typ, capstone, epOverride) {
    var ep = epOverride || effectPct(item, typ, capstone);
    if (!ep) return out;
    out._pctMode = true;
    out._pctOf = ep.rule.of || "hit";
    out.pct = roundPct(ep.pct);
    if (ep.lifePct != null) out.lifePct = roundPct(ep.lifePct);
    if (ep.wardMaxPct != null) out.maxPct = roundPct(ep.wardMaxPct);
    if (ep.rule.combine) out._combine = ep.rule.combine;
    if (ep.rule.capOfHit != null) out._capOfHit = !epOverride && rankPct447(item) !== 1 ? roundPct(ep.rule.capOfHit * rankPct447(item)) : ep.rule.capOfHit;
    var preview = previewAmount(out, null);
    var n = preview == null ? 0 : Math.round(preview);
    var of = out._pctOf;
    if (of === "life") {
      if (typ.id === "ward_on_hit" || typ.id === "ashen_ward_on_hit") {
        out.absorb = n;
        if (ep.wardMaxPct != null) out.absorbMax = Math.round(playerLife(null) * ep.wardMaxPct / 100);
      } else if (typ.id === "low_life_shield" || typ.id === "ashen_low_life_shield") out.absorb = n;
      else out.heal = n;
    } else if (of === "mana") out.mana = n;
    else out.damage = n;
    return out;
  }

  function scaleNums(nums, item, typ, capstone, isRuneword) {
    var out = {};
    var keys = typ && typ.scale || ["damage", "absorb", "heal", "mana", "amount", "move", "ias", "duration", "absorbMax"];
    /* v94b standing socket rule: hidden host multipliers NEVER apply to runeword bonuses or signatures. */
    var mul = isRuneword ? 1 : (rarityMul(item) * milestoneMul(item && item.enchantLevel) * consumeMul(item) * (root.ABPower ? ABPower.effectMul(item) : 1));
    var catchUp = isRuneword ? 1 : signatureCatchUp(item), catchKeys = sigCfg().keys || ["damage", "heal", "absorb", "absorbMax", "mana", "amount"];
    /* v87h: durations scale by rank only, capped (data/unique-effects.json durationScale) */
    var ds = table().durationScale || {}, dk = ds.enabled === false ? [] : (ds.keys || ["duration"]);
    var dmul = isRuneword ? 1 : Math.min(ds.maxMul == null ? 1.5 : ds.maxMul, rarityMul(item) * milestoneMul(item && item.enchantLevel));
    var dmax = (ds.maxSeconds || {})[typ && typ.id]; if (dmax == null) dmax = (ds.maxSeconds || {})["default"];
    var k, v;
    for (k in nums) {
      if (!Object.prototype.hasOwnProperty.call(nums, k)) continue;
      v = nums[k];
      if (isRuneword) { out[k] = v; continue; }
      if (keys.indexOf(k) >= 0 && dk.indexOf(k) >= 0 && typeof v === "number") { var dv = scaleVal(v, Math.max(1, dmul)); if (dmax != null) dv = Math.max(v, Math.min(dmax, dv)); out[k] = dv; continue; }
      out[k] = keys.indexOf(k) >= 0 ? scaleVal(v, mul * (catchKeys.indexOf(k) >= 0 ? catchUp : 1)) : v;
      // v95i: preserve small rank steps instead of hiding them through integer rounding.
      if (keys.indexOf(k) >= 0 && typeof v === "number" && v > 0 && item && (item.forgeRank || item.ashen)) {
        var fm447 = (((((root.ASHBOUND_DATA || {}).power || {}).crafting || {}).rankUpFamily || {}).effectMul || {});
        var ft447 = root.ABPower && ABPower.tierOf ? ABPower.tierOf(item) : item.tier;
        var raw447 = v * mul * (catchKeys.indexOf(k) >= 0 ? catchUp : 1);
        if (fm447[ft447] && raw447 < 100) out[k] = Math.round(raw447 * 10) / 10;
      }
    }
    out._mul = mul;
    out._catchUp = catchUp;
    out._type = typ && typ.id;
    out._rw = !!isRuneword;
    if (!isRuneword) applyPercentOverlay(out, item, typ, !!capstone);
    /* r332 (Scott t2266u): runeword signatures use the same percent-of-hit / weapon-hit / life / mana rules as unique
       signatures, so they stay useful at Lv 50 Mythical. The percent is the runeword's own (family mul only): no host
       item level, rank, awaken or effectMul, so it prints the same number on every base (socket parity rule). */
    else applyRunewordPercent(out, item, typ);
    return out;
  }
  function applyRunewordPercent(out, item, typ) {
    var c = pctCfg();
    if (!pctOn() || !typ) return out;
    var rule = (c.types || {})[typ.id];
    if (!rule || typeof rule.pct !== "number") return out;
    var fam = (c.familyMul || {})[sigFamily(item)]; if (fam == null) fam = 1;
    var pct = rule.pct * fam;
    if (c.maxPct != null) pct = Math.min(pct, c.maxPct);
    var lifePct = typeof rule.monsterLifePct === "number" ? rule.monsterLifePct * fam : null;
    if (lifePct != null && c.maxPct != null) lifePct = Math.min(lifePct, c.maxPct);
    var wardMax = typeof rule.maxPct === "number" ? rule.maxPct * fam : null;
    if (wardMax != null && c.maxPct != null) wardMax = Math.min(wardMax, c.maxPct);
    return applyPercentOverlay(out, item, typ, false, { pct: pct, lifePct: lifePct, wardMaxPct: wardMax, rule: rule, mul: fam });
  }

  function uniqueDef(id) {
    var list = data().uniques || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* v94a TTPC-111 D4-style runewords: a Unique with a runeword keeps its unique effect AND adds the runeword signature. */
  function uniqueEffectSpec(item) {
    /* v94a: distinct Ashen unique twists always resolve from the live Ashen def (legacy saves included). */
    var def = item && item.uniqueId ? uniqueDef(item.uniqueId) : null;
    if (def && def.ashen && def.effect) return def.effect;
    if (item && item.effect) return item.effect;
    return def && def.effect || null;
  }
  function itemWordIds(item) {
    if (!item) return [];
    if (root.ABRunes && ABRunes.itemWords) return ABRunes.itemWords(item);
    if ((item.twinRuneword || item.uniqueId === "ashen_twinrune_crown") && Array.isArray(item.runewords)) return item.runewords.filter(Boolean);
    return item.runeword ? [item.runeword] : [];
  }
  function runewordEffectSpecById(wid) {
    if (!wid || !root.ABRunes) return null;
    if (ABRunes.signatureById) return ABRunes.signatureById(wid) || null;
    return ABRunes.signature ? ABRunes.signature({ runeword: wid }) || null : null;
  }
  function runewordEffectSpec(item) {
    var ids = itemWordIds(item);
    return ids.length ? runewordEffectSpecById(ids[0]) : null;
  }
  function effectSpec(item) {
    return uniqueEffectSpec(item) || runewordEffectSpec(item);
  }

  function capstoneSpec(item) {
    if (!(item && (item.tier === "mythical" || rarityId(item) === "mythical"))) return null;
    if (item.capstone) return item.capstone;
    var def = item.uniqueId ? uniqueDef(item.uniqueId) : null;
    return def && def.capstone || null;
  }

  /* r404: Heart Nail and Doorbreaker Nail use cold; other items keep these shared effect looks. */
  function nailType(item, typ) {
    if (!typ || !item || (item.uniqueId !== "heart_nail" && item.uniqueId !== "ashen_heart_nail")) return typ;
    if (typ.id !== "kill_explode" && typ.id !== "ashen_kill_explode" && typ.id !== "hit_burst") return typ;
    var o = Object.assign({}, typ, { flash: "#76d4ff" });
    if (typ.id === "ashen_kill_explode") o.name = "Rime Chain";
    if (typ.id === "hit_burst") o.name = "Rime Burst";
    return o;
  }
  function resolved(item) {
    var uSpec = uniqueEffectSpec(item), isRw = !uSpec;
    var spec = uSpec || runewordEffectSpec(item);
    if (!spec || !spec.type) return null;
    var typ = isRw ? typeDef(spec.type) : nailType(item, typeDef(spec.type));
    if (!typ) return null;
    var nums = {};
    for (var k in spec) if (k !== "type" && k !== "id") nums[k] = spec[k];
    return { type: typ, nums: scaleNums(nums, item, typ, false, isRw), spec: spec, capstone: false, runewordSig: isRw };
  }

  function resolvedRunewords(item) {
    var ids = itemWordIds(item), out = [], hasU = !!uniqueEffectSpec(item);
    for (var i = 0; i < ids.length; i++) {
      if (!hasU && i === 0) continue; // non-unique: first word already handled by resolved(item)
      var spec = runewordEffectSpecById(ids[i]);
      if (!spec || !spec.type) continue;
      var typ = typeDef(spec.type);
      if (!typ) continue;
      var nums = {};
      for (var k in spec) if (k !== "type" && k !== "id") nums[k] = spec[k];
      out.push({ type: typ, nums: scaleNums(nums, item, typ, false, true), spec: spec, capstone: false, runewordSig: true, wordId: ids[i] });
    }
    return out;
  }
  function resolvedRuneword(item) { var a = resolvedRunewords(item); return a[0] || null; }

  function resolvedCapstone(item) {
    var spec = capstoneSpec(item);
    if (!spec || !spec.type) return null;
    var typ = nailType(item, typeDef(spec.type));
    if (!typ) return null;
    var nums = {};
    for (var k in spec) if (k !== "type" && k !== "id") nums[k] = spec[k];
    return { type: typ, nums: scaleNums(nums, item, typ, true), spec: spec, capstone: true };
  }

  /* v90w (Scott t1468u): the damage number on the card is what the proc really deals (no crit, no enemy debuffs):
     a % of the hit is shown on a real basic attack hit (ABTree.basicHitMul) and says so; any other damage proc gets Strength and the
     always-on damage % the core model gives it (ABTree.procMul). Combat numbers (nums) are untouched. Text: data/unique-effects.json shownText */
  function shownState() { return root.ASHBOUND && root.ASHBOUND.state; }
  /* r107: Quick Step's Faster Run is shown as the real gain on top of the hero's current gear Faster Run (gear cap 80%, buff total
     cap data/feel.json affix.frwBuffCap). Only when the item is worn and the gain is smaller than the printed buff. */
  function hasteShown(nums) {
    var F = root.ABFeel, st = shownState();
    if (!nums || (nums._type !== "haste_on_kill" && nums._type !== "ashen_haste_on_kill") || !(nums.move > 0) || !F || !F.hasteGain || !st || !st.player) return nums;
    if (nums._worn === false) return nums;
    var gain = F.hasteGain(st.player, nums.move);
    if (!(gain < nums.move)) return nums;
    var a = (((root.ASHBOUND_DATA || {}).feel || {}).affix) || {};
    var o = Object.assign({}, nums); o.move = gain; o._hasteCapped = true; o._buffCap = a.frwBuffCap;
    return o;
  }
  function rwElemMult(sh, el) {
    if (!sh) return 0;
    if (el === "fire") return sh.fireMult || 0;
    if (el === "cold") return sh.coldMult || 0;
    if (el === "lightning" || el === "light") return sh.lightMult || 0;
    if (el === "poison") return sh.poisonMult || 0;
    return 0;
  }
  function bestElement(state, item) {
    var sh = state && state.sheet;
    if (sh) {
      var best = "", bv = 0;
      var pairs = [["fire", sh.fireMult || 0], ["cold", sh.coldMult || 0], ["lightning", sh.lightMult || 0], ["poison", sh.poisonMult || 0]];
      for (var i = 0; i < pairs.length; i++) if (pairs[i][1] > bv) { bv = pairs[i][1]; best = pairs[i][0]; }
      if (best) return best;
    }
    if (item && root.ABAwaken && ABAwaken.theme) {
      var th = ABAwaken.theme(item);
      if (th === "fire" || th === "cold" || th === "lightning" || th === "poison") return th;
    }
    return "fire";
  }
  /* r463 N-GlobalHealCut: unique / runeword / capstone card text shows the multiplied heal. */
  function healShownNums(nums) {
    var m = (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1);
    if (!nums || m === 1) return nums;
    var o = null, r2 = function (v) { var x = Math.round(v * m * 100) / 100; return (v > 0 && x === 0) ? Math.round(v * m * 10000) / 10000 : x; }; /* r466 */
    ["heal", "healPct", "healCapPct", "fixedHealPct", "leechPct"].forEach(function (k) {
      if (typeof nums[k] === "number") { if (!o) o = Object.assign({}, nums); o[k] = r2(nums[k]); }
    });
    return o || nums;
  }
  function shownNums(nums, item) {
    nums = healShownNums(nums);
    if (nums && (nums._type === "haste_on_kill" || nums._type === "ashen_haste_on_kill")) { if (item) { var fw = fxWorld(item); nums = Object.assign({}, nums, { _worn: !!(fw.worn || fw.virtual) }); } return hasteShown(nums); }
    var T = root.ABTree, st = shownState();
    if (nums && (nums._type === "rw_echo" || nums._type === "rw_chain_pulse" || nums._type === "rw_minion_frenzy" || nums._type === "rw_ward_strike")) {
      var oRw = Object.assign({}, nums), shRw = st && st.sheet || {}, elRw = bestElement(st, item);
      oRw.element = elRw;
      if (nums._type === "rw_chain_pulse") oRw.cdText = nums.cdCut ? (" & -" + nums.cdCut + "s CD" + (nums.cdrOnce ? ", once per attack" : "")) : "";
      if (nums._type === "rw_echo") {
        var refRw = T && T.procRefHit && st && st.player ? T.procRefHit(st) : null;
        var baseHit = refRw && refRw.avg > 0 ? refRw.avg : (weaponHit(st) * (T && T.basicHitMul && st && st.player ? T.basicHitMul(st) : 1));
        oRw.damage = Math.max(1, Math.round(baseHit * (nums.pct || 50) / 100));
      } else if (nums.pct != null) {
        /* r332: percent-of-hit runeword procs print the real amount on the hero's reference hit (same basis as rw_echo). */
        var refP = T && T.procRefHit && st && st.player ? T.procRefHit(st) : null;
        var baseP = refP && refP.avg > 0 ? refP.avg : (weaponHit(st) * (T && T.basicHitMul && st && st.player ? T.basicHitMul(st) : 1));
        oRw.damage = Math.max(1, Math.round(baseP * nums.pct / 100));
      } else if (nums.damage != null) {
        var pmRw = T && T.procMul && st && st.player ? T.procMul(st) : 1;
        oRw.damage = Math.max(1, Math.round(nums.damage * pmRw * (1 + rwElemMult(shRw, elRw))));
      }
      return oRw;
    }
    if (!nums || !T || !T.procMul || !st || !st.player || nums.damage == null) return nums;
    var o = Object.assign({}, nums), of = nums._pctMode ? nums._pctOf : null;
    if (of === "hit" || of === "kill") {
      var ref = T.procRefHit ? T.procRefHit(st) : null;
      if (ref && ref.avg > 0) { var amt = ref.avg * (nums.pct || 0) / 100; if (nums._capOfHit != null) amt = Math.min(amt, ref.avg * nums._capOfHit / 100); o.damage = Math.round(amt); o._ref = ref.name; }
      else { o.damage = Math.round(nums.damage * T.basicHitMul(st)); o._basic = true; }
    }
    else if (nums._type === "pyre_zombie" || nums._type === "ashen_pyre_zombie") {
      var sh = st.sheet || (st.player && st.player.sheet) || {}, mds = sh.mods || {};
      var pm = T.procMul ? T.procMul(st) : 1;
      o.damage = Math.round(nums.damage * pm * (1 + (mds.minionDmg || 0)) * (1 + (sh.fireMult || 0) + (sh.coldMult || 0)));
    }
    else if (of !== "life" && of !== "mana") o.damage = Math.round(nums.damage * T.procMul(st));
    return o;
  }
  function formatText(typ, nums) {
    var text = (nums && nums._pctMode && typ && typ.textPct) ? typ.textPct : (typ.text || typ.name || typ.id);
    if (nums && nums._hasteCapped) { var hb = (((root.ASHBOUND_DATA || {}).feel || {}).affix) || {}; if (hb.frwBuffTipText) text = String(hb.frwBuffTipText).split("{buffCap}").join(String(nums._buffCap)); }
    if (nums && (nums._basic || nums._ref)) { var stx = table().shownText || {}, suf = nums._ref ? String(stx.refHit || " on {skill}").split("{skill}").join(nums._ref) : (stx.basicHit || " on a basic hit"); text = String(text).replace(/damage\)/, "damage" + suf + ")"); }
    return String(text).replace(/\{(\w+)\}(st|nd|rd|th)?/g, function (m, k, suf) {
      if (!nums || nums[k] == null) return "";
      if (!suf) return nums[k];
      var n = Number(nums[k]);
      if (!isFinite(n)) return String(nums[k]) + suf;
      var a = Math.abs(n) % 100, b = a % 10;
      var o = (a >= 11 && a <= 13) ? "th" : b === 1 ? "st" : b === 2 ? "nd" : b === 3 ? "rd" : "th";
      return String(nums[k]) + o;
    });
  }

  function fillDupText(tpl, typ, peer) {
    var typeName = (typ && typ.name) || (typ && typ.id) || "this effect";
    var itemName = (peer && peer.name) || "another item";
    return String(tpl || "").replace(/\{type\}/g, typeName).replace(/\{item\}/g, itemName).replace(/\{effect\}/g, typeName);
  }
  function lineHtml(item, resolvedFx, cap) {
    if (!resolvedFx) return "";
    var typ = resolvedFx.type;
    var name = (resolvedFx.spec && resolvedFx.spec.name) || typ.name || typ.id;
    var body = formatText(typ, shownNums(resolvedFx.nums, item));
    if (!cap && root.ABConvert && typ.id === ABConvert.TYPE) body += ABConvert.cardNow(item); /* v93t (v90y): live conversion amounts */
    var idle = isIdle(item, resolvedFx);
    var peer = idle ? idlePeer(item, resolvedFx) : overridesPeer(item, resolvedFx);
    var cls = (cap ? "unique-sig capstone" : "unique-sig") + (idle ? " is-idle" : "");
    var note = "";
    if (idle) {
      note = ' <span class="unique-sig-idle" data-fx-idle="1">' + esc(fillDupText(dupCfg().idleText || "Not active: doesn't stack with {type} from {item}. Only the strongest one works.", typ, peer)) + "</span>";
    } else if (peer) {
      note = ' <span class="unique-sig-override" data-fx-override="1">' + esc(fillDupText(dupCfg().overrideText || "Overrides {item}", typ, peer)) + "</span>";
    }
    return '<div class="' + cls + '"><span class="unique-sig-name">' + esc(name) + "</span> " + esc(body) + note + "</div>";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function tooltipHtml(item) {
    if (!item || item.identified === false) return "";
    var E = root.ABEffects;
    var a = E && E.resolved ? E.resolved(item) : resolved(item);
    var rw = resolvedRuneword(item);
    var b = E && E.resolvedCapstone ? E.resolvedCapstone(item) : resolvedCapstone(item);
    var html = "";
    if (a) html += lineHtml(item, a, false);
    if (rw) html += lineHtml(item, rw, false);
    if (b) html += lineHtml(item, b, true);
    else html += lockedCapstoneHtml(item);
    return html;
  }
  /* v87 (Scott t798u): a unique below Mythical shows its capstone as a locked preview, at Mythical numbers
     (data/items.json affixPools.uniqueCard: lockedHead, lockedColor; enabled:false hides it). */
  function uniqueCardCfg() { var d = root.ASHBOUND_DATA || {}; return (d.affixPools && d.affixPools.uniqueCard) || {}; }
  function lockedCapstone(item) {
    if (!item || !item.uniqueId || uniqueCardCfg().enabled === false) return null;
    if (item.tier === "mythical" || rarityId(item) === "mythical") return null;
    var def = uniqueDef(item.uniqueId), spec = item.capstone || (def && def.capstone);
    if (!spec || !spec.type) return null;
    var typ = nailType(item, typeDef(spec.type)); if (!typ) return null;
    var nums = {}; for (var k in spec) if (k !== "type" && k !== "id") nums[k] = spec[k];
    var at = Object.assign({}, item, { tier: "mythical" });
    if (!item.ashen && uniqueCardCfg().previewForged !== false) at.forgeRank = item.forgeRank || { from: item.tier || "fabled" }; /* v87f: preview = what a Forge rank-up gives */
    return { type: typ, nums: scaleNums(nums, at, typ, true), spec: spec, capstone: true, locked: true };
  }
  function lockedCapstoneHtml(item) {
    var E = root.ABEffects;
    var r = E && E.lockedCapstone ? E.lockedCapstone(item) : lockedCapstone(item); if (!r) return "";
    var c = uniqueCardCfg(), name = (r.spec && r.spec.name) || r.type.name || r.type.id;
    return '<div class="unique-sig capstone is-locked" data-capstone-locked="1"><span class="unique-sig-lock">' + esc(c.lockedHead || "Capstone \u00b7 locked until Mythical") +
      '</span> <b class="unique-sig-lockname">' + esc(name) + "</b> " + esc(formatText(r.type, shownNums(r.nums, item))) +
      (c.lockedHint ? '<span class="unique-sig-lockhint" data-capstone-hint="1">' + esc(c.lockedHint) + "</span>" : "") + "</div>";
  }

  function ensureStyle() {
    if (styleDone || !root.document) return;
    styleDone = true;
    if (document.getElementById("ab-effects-style")) return;
    var fam = (data().rarityTable && data().rarityTable.families && data().rarityTable.families.unique) || {};
    var col = fam.color || "#ffd34d";
    var st = document.createElement("style");
    st.id = "ab-effects-style";
    st.textContent = ".unique-sig{color:" + col + ";font-weight:700;margin:3px 0 2px;line-height:1.3}.unique-sig-name{display:block;font-size:.92em}.unique-sig.capstone{text-shadow:0 0 6px " + col + "}" +
      ".unique-sig.capstone.is-locked{color:" + (uniqueCardCfg().lockedColor || "#9b8f78") + ";text-shadow:none;font-weight:600;opacity:.92;font-size:11px;line-height:1.25;margin:2px 0}.unique-sig-lock{font-size:.86em;opacity:.9}.unique-sig-lockhint{display:block;font-size:.86em;font-weight:700;color:" + (uniqueCardCfg().hintColor || "#ffcf96") + "}.unique-sig-lockname{font-weight:700}" +
      ".unique-sig.is-idle{opacity:.55;color:#9a8f80;font-weight:500;text-shadow:none}" +
      ".unique-sig-idle{display:block;font-weight:400;font-size:.92em;color:#c4b8a4;margin-top:2px}" +
      ".unique-sig-override{display:block;font-weight:600;font-size:.92em;color:#e6c98a;margin-top:2px}";
    document.head.appendChild(st);
  }

  function equippedUniques(player) {
    var out = [], seenU = {}, eq = player && player.equipment || {}, k, it;
    for (k in eq) {
      it = eq[k];
      if (it && (it.uniqueId || (it.rarity === "unique") || (it.runeword && root.ABRunes && ABRunes.signature(it))) && it.identified !== false) {
        if (it.uniqueId) {
          if (seenU[it.uniqueId]) continue;
          seenU[it.uniqueId] = true;
        }
        out.push(it);
      }
    }
    /* r342 Stage 5 soul-steal: a worn item fighting at Stage 5 that stole a legacy unique's soul runs that effect from a
       proxy of the consumed unique (its own scaling). A stolen distinct effect runs in js/ab-distinct.js instead. */
    if (root.ABSoulSteal && ABSoulSteal.stolenLegacyProxies) try { ABSoulSteal.stolenLegacyProxies(player).forEach(function (x) { out.push(x); }); } catch (e) {}
    return out;
  }

  function effectsOn(item) {
    var list = [], E = root.ABEffects;
    var a = E && E.resolved ? E.resolved(item) : resolved(item);
    var rws = resolvedRunewords(item);
    var b = E && E.resolvedCapstone ? E.resolvedCapstone(item) : resolvedCapstone(item);
    if (a) list.push(a);
    for (var ri = 0; ri < rws.length; ri++) list.push(rws[ri]);
    if (b) list.push(b);
    return list;
  }

  function skipPacket(payload) {
    var kind = payload && (payload.kind || (payload.packet && payload.packet.kind));
    return kind === "effect" || kind === "thorns" || kind === "dot" || kind === "lava" || kind === "explode";
  }

  function note(item, typ, nums, extra) {
    var rec = { type: typ.id, name: typ.name, item: item && (item.uniqueId || item.name), nums: nums, capstone: !!(extra && extra.capstone) };
    if (extra) for (var k in extra) rec[k] = extra[k];
    fired.push(rec);
    if (fired.length > 40) fired.shift();
    return rec;
  }

  function flash(state, typ, x, y) {
    if (!state) return;
    var color = typ.flash || "#ffd34d";
    if (state.effects) {
      state.effects.push({ type: "ring", x: x, y: y, radius: 1.15, t: 0.35, max: 0.35, color: color });
    }
    var p = state.player;
    if (p && Math.hypot((x || 0) - (p.x || 0), (y || 0) - (p.y || 0)) < 0.2) p.flash = Math.max(p.flash || 0, 0.22);
  }

  /* r467 N-PoisonPackStacking: splash / secondary proc damage never applies poison stacks. */
  function applySplash(state, target, packet) {
    if (packet) packet._r467Splash = 1;
    else packet = { _r467Splash: 1 };
    return applyHit(state, target, packet);
  }
  /* r467 N-PoisonPackStacking: splash / secondary proc damage never applies poison stacks. */
  function applySplash(state, target, packet) {
    packet = packet || {};
    packet._r467Splash = 1;
    return applyHit(state, target, packet);
  }
  function applyHit(state, target, packet) {
    if (!hook.apply || !target || target.dead) return null;
    packet = packet || {};
    packet.kind = packet.kind || "effect";
    if (lastDerived) { packet._derived = true; lastDerived = false; }
    packet.source = packet.source || "player";
    if (packet.canMiss == null) packet.canMiss = false;
    if (packet.canCrit == null) packet.canCrit = false;
    if (packet.canLeech == null) packet.canLeech = false;
    /* v88c: combat:struck does not carry packet.tag; stamp it so the dummy can attribute Execute as its own line. */
    if (packet.tag) target._abHitTag = packet.tag;
    return hook.apply(state, target, packet);
  }

  function near(state, x, y, radius, except) {
    var list = (state && state.world && state.world.monsters) || [];
    var out = [], i, m, r = radius || 1.4;
    for (i = 0; i < list.length; i++) {
      m = list[i];
      if (!m || m.dead || m === except) continue;
      if (Math.hypot((m.x || 0) - x, (m.y || 0) - y) <= r + (m.radius || 0.3)) out.push(m);
    }
    return out;
  }

  function elemPacket(element, damage) {
    var p = {};
    var el = element || "fire";
    if (el === "phys") p.phys = damage;
    else if (el === "cold") p.cold = damage;
    else if (el === "light" || el === "lightning") p.light = damage;
    else if (el === "poison") p.poison = damage;
    else p.fire = damage;
    return p;
  }

  function healHero(state, amount, kind) {
    if (root.ABSustain && ABSustain.applyLife) return ABSustain.applyLife(state, amount, { kind: kind || "heal" });
    var p = state && state.player, sh = state && state.sheet;
    if (!p || !amount) return 0;
    amount = amount * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1); /* r463 N-GlobalHealCut */
    var cap = sh && sh.life || p.hp;
    var before = p.hp || 0;
    p.hp = Math.min(cap, before + amount);
    return p.hp - before;
  }

  function manaHero(state, amount) {
    var p = state && state.player, sh = state && state.sheet;
    if (!p || !amount) return 0;
    var cap = sh && sh.mana || p.mana || 0;
    var before = p.mana || 0;
    if (root.ABGen && root.ABGen.give) amount = root.ABGen.give(state, amount, "effect"); /* v91q: Focus per kill / kindled gains share the other-inflow budget */
    p.mana = Math.min(cap, before + amount);
    return p.mana - before;
  }

  function addBuff(state, id, name, remaining, mods, absorb) {
    var p = state && state.player;
    if (!p) return;
    p.buffs = (p.buffs || []).filter(function (b) { return b.id !== id; });
    var b = { id: id, name: name, remaining: remaining, mods: mods || {} };
    if (absorb) { b.absorb = absorb; b.absorbMax = absorb; }
    p.buffs.push(b);
    if (hook.recalc) hook.recalc();
  }

  function chill(target, duration) {
    if (!target) return;
    target.slowT = Math.max(target.slowT || 0, duration || 2);
  }

  function nowT(state) {
    return (state && state.t) || (state && state.time) || Date.now() / 1000;
  }

  function onCooldown(item, key, state, cd) {
    if (!item) return true;
    item._fxCd = item._fxCd || {};
    var t = nowT(state);
    if ((item._fxCd[key] || 0) > t) return true;
    item._fxCd[key] = t + (cd || 0);
    return false;
  }

  function shaveCooldowns(player, sec) {
    if (!player || !(sec > 0)) return 0;
    var cd = player.cooldowns || {}, cut = 0, k;
    for (k in cd) if (cd[k] > 0) { cd[k] = Math.max(0, cd[k] - sec); cut++; }
    return cut;
  }

  function fireEffect(fx, event, payload, item) {
    var typ = fx.type, nums = fx.nums, state = payload.state, typId = typ.id;
    if (typ.trigger && typ.trigger !== event) return;
    if (event === "combat:hit" && skipPacket(payload)) return;
    var target = payload.target;
    var player = state && state.player;
    var rec;

    if (typId === "hit_burst") {
      if (payload.source && payload.source !== "player") return;
      var chance = nums.chance != null ? nums.chance : 100;
      if (!payload.force && Math.random() * 100 >= chance) return;
      var dmg = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      var pkt = elemPacket(nums.element || "fire", dmg);
      var hits = 0;
      if (target) { applyHit(state, target, pkt); hits++; }
      if (nums.radius) {
        near(state, target ? target.x : player.x, target ? target.y : player.y, nums.radius, target).forEach(function (m) {
          applySplash(state, m, elemPacket(nums.element || "fire", dmg));
          hits++;
        });
      }
      rec = note(item, typ, nums, { hits: hits, amount: dmg, capstone: fx.capstone });
      flash(state, typ, target ? target.x : player.x, target ? target.y : player.y);
      return rec;
    }

    if (typId === "kill_explode") {
      if (!target) return;
      var kindIn = payload.kind || (payload.packet && payload.packet.kind);
      if (kindIn === "explode") return;
      var dmg2 = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      var n2 = 0;
      near(state, target.x, target.y, nums.radius || 1.6, target).forEach(function (m) {
        var pkt = elemPacket(nums.element || "fire", dmg2);
        pkt.kind = "explode";
        applySplash(state, m, pkt);
        n2++;
      });
      rec = note(item, typ, nums, { hits: n2, amount: dmg2, capstone: fx.capstone });
      flash(state, typ, target.x, target.y);
      return rec;
    }

    if (typId === "low_life_shield") {
      if (!player) return;
      var life = (state.sheet && state.sheet.life) || player.hp || 1;
      var pct = (player.hp / life) * 100;
      var need = nums.hpPct != null ? nums.hpPct : 35;
      if (pct > need && !payload.force) return;
      if (onCooldown(item, "low_life_shield", state, nums.cooldown || 12) && !payload.force) return;
      var shieldAmt = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.absorb || 0);
      addBuff(state, "fx-shield-" + (item.uid || item.uniqueId), typ.name, nums.duration || 6, {}, shieldAmt);
      rec = note(item, typ, nums, { absorb: nums.absorb, capstone: fx.capstone });
      flash(state, typ, player.x, player.y);
      return rec;
    }

    if (typId === "nth_strike") {
      if (payload.source && payload.source !== "player") return;
      item._strikes = (item._strikes || 0) + 1;
      var every = nums.every || 5;
      if (!payload.force && item._strikes % every !== 0) return;
      var d3 = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      var chain = target ? [target] : [];
      if (nums.chains) {
        near(state, target ? target.x : player.x, target ? target.y : player.y, nums.radius || 2.2, target)
          .slice(0, nums.chains).forEach(function (m) { chain.push(m); });
      }
      chain.forEach(function (m) { (m === target ? applyHit : applySplash)(state, m, elemPacket(nums.element || "light", d3)); });
      rec = note(item, typ, nums, { hits: chain.length, amount: d3, capstone: fx.capstone });
      flash(state, typ, target ? target.x : player.x, target ? target.y : player.y);
      return rec;
    }

    if (typId === "freeze_attackers") {
      var src = payload.source;
      if (src && typeof src === "object") chill(src, nums.duration || 2);
      rec = note(item, typ, nums, { capstone: fx.capstone, chilled: !!(src && src.slowT) });
      flash(state, typ, player ? player.x : 0, player ? player.y : 0);
      return rec;
    }

    if (typId === "thorns_nova") {
      if ((payload.kind || (payload.packet && payload.packet.kind)) === "dot") return;
      if (onCooldown(item, (fx.runewordSig && fx.wordId && item && item.twinRuneword ? "thorns_nova:" + fx.wordId : "thorns_nova"), state, 0.5)) return;
      var d4 = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      var src2 = payload.source && typeof payload.source === "object" ? payload.source : null;
      var n4 = 0;
      if (src2) { applyHit(state, src2, elemPacket(nums.element || "phys", d4)); n4++; }
      var ox = src2 ? src2.x : (player && player.x), oy = src2 ? src2.y : (player && player.y);
      near(state, ox, oy, nums.radius || 1.3, src2).forEach(function (m) {
        applySplash(state, m, elemPacket(nums.element || "phys", d4));
        n4++;
      });
      rec = note(item, typ, nums, { hits: n4, amount: d4, capstone: fx.capstone });
      flash(state, typ, player ? player.x : 0, player ? player.y : 0);
      return rec;
    }

    if (typId === "life_on_hit") {
      if (payload.source && payload.source !== "player") return;
      var healed = healHero(state, nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.heal || 0), "hit");
      rec = note(item, typ, nums, { healed: healed, capstone: fx.capstone });
      if (healed && hook.float && player) hook.float(state, player, "+" + Math.round(healed), "#9ddea0");
      return rec;
    }

    if (typId === "mana_on_kill") {
      var got = manaHero(state, nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.mana || 0));
      rec = note(item, typ, nums, { mana: got, capstone: fx.capstone });
      if (got && hook.float && player) hook.float(state, player, "+" + Math.round(got), "#7ea7ff");
      flash(state, typ, player ? player.x : 0, player ? player.y : 0);
      return rec;
    }

    if (typId === "haste_on_kill") {
      addBuff(state, "fx-haste-" + (item.uid || item.uniqueId), typ.name, nums.duration || 3, {
        frw: nums.move || 0,
        ias: nums.ias || 0
      });
      rec = note(item, typ, nums, { capstone: fx.capstone });
      flash(state, typ, player ? player.x : 0, player ? player.y : 0);
      return rec;
    }

    if (typId === "crit_ignite") {
      if (payload.source && payload.source !== "player") return;
      if (payload.minion && !payload.force) return; /* v94b TTPC-252: servant/hireling crits deal crit damage but do not fire the player's on-crit procs */
      if (!payload.crit && !payload.force) return;
      var d5 = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      if (target) applyHit(state, target, elemPacket("fire", d5));
      rec = note(item, typ, nums, { amount: d5, capstone: fx.capstone });
      flash(state, typ, target ? target.x : player.x, target ? target.y : player.y);
      return rec;
    }

    if (typId === "brand") {
      if (payload.source && payload.source !== "player") return;
      if (!target) return;
      target._brands = target._brands || {};
      var key = item.uid || item.uniqueId || typ.id;
      var stacks = (target._brands[key] || 0) + 1;
      var need = nums.stacks || 5;
      target._brands[key] = stacks;
      if (stacks < need && !payload.force) {
        rec = note(item, typ, nums, { stacks: stacks, burst: false, capstone: fx.capstone });
        return rec;
      }
      target._brands[key] = 0;
      var d6 = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      applyHit(state, target, elemPacket(nums.element || "poison", d6));
      rec = note(item, typ, nums, { stacks: need, burst: true, amount: d6, capstone: fx.capstone });
      flash(state, typ, target.x, target.y);
      return rec;
    }

    if (typId === "frost_on_hit") {
      if (payload.source && payload.source !== "player") return;
      chill(target, nums.duration || 2);
      rec = note(item, typ, nums, { capstone: fx.capstone, chilled: !!(target && target.slowT) });
      return rec;
    }

    if (typId === "execute") {
      if (payload.source && payload.source !== "player") return;
      if (!target) return;
      var maxHp = target.life || target.hpMax || target.maxHp || target.hp || 1;
      var hpPctNow = (target.hp / maxHp) * 100;
      var line = nums.hpPct != null ? nums.hpPct : 30;
      if (hpPctNow > line && !payload.force) return;
      var d7 = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      applyHit(state, target, Object.assign(elemPacket(nums.element || "phys", d7), { tag: "execute", fx: typId }));
      rec = note(item, typ, nums, { amount: d7, capstone: fx.capstone });
      flash(state, typ, target.x, target.y);
      return rec;
    }

    if (typId === "ward_on_hit") {
      if (payload.source && payload.source !== "player") return;
      var id = "fx-ward-" + (item.uid || item.uniqueId);
      var have = 0;
      (player && player.buffs || []).forEach(function (b) { if (b.id === id) have = b.absorb || 0; });
      var add = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.absorb || 0);
      var capA = nums.absorbMax != null ? nums.absorbMax : add * 3;
      if (nums._pctMode && nums.maxPct != null) capA = playerLife(state) * nums.maxPct / 100;
      var next = Math.min(capA, have + add);
      addBuff(state, id, typ.name, nums.duration || 6, {}, next);
      rec = note(item, typ, nums, { absorb: next, capstone: fx.capstone });
      return rec;
    }

    if (typId === "kindled_mana") {
      // v84v Ember hood: spell hits on Kindled foes (js/ab-skilltree.js sigStacks "ember") restore mana
      if (payload.source && payload.source !== "player") return;
      var kindK = payload.kind || (payload.packet && payload.packet.kind);
      if (kindK !== "spell" || !target || !(payload.amount > 0)) return;
      var kst = root.ABTree && ABTree.sigStacks ? ABTree.sigStacks(target, "ember") : 0;
      if (!(kst > 0)) return;
      var gotK = manaHero(state, nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.mana || 0));
      rec = note(item, typ, nums, { mana: gotK, stacks: kst, capstone: fx.capstone });
      return rec;
    }

    if (typId === "life_on_kill") {
      var healed2 = healHero(state, nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.heal || 0), "kill");
      rec = note(item, typ, nums, { healed: healed2, capstone: fx.capstone });
      if (healed2 && hook.float && player) hook.float(state, player, "+" + Math.round(healed2), "#9ddea0");
      flash(state, typ, player ? player.x : 0, player ? player.y : 0);
      return rec;
    }

    /* v94a: Distinct Ashen unique mechanical twists (18 ashen_* types across all 50 ashenOf uniques). */
    if (typId === "ashen_hit_burst") {
      if (payload.source && payload.source !== "player") return;
      var chA = nums.chance != null ? nums.chance : 100;
      if (!payload.force && Math.random() * 100 >= chA) return;
      var dA = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      var hitsA = 0;
      if (target) { applyHit(state, target, elemPacket(nums.element || "fire", dA)); hitsA++; }
      if (nums.radius) {
        near(state, target ? target.x : player.x, target ? target.y : player.y, nums.radius, target).forEach(function (m) {
          applySplash(state, m, elemPacket(nums.element || "fire", dA));
          hitsA++;
        });
      }
      var mgA = Math.min(nums.manaCap || 12, hitsA * (nums.manaGain || 3));
      var gotMA = mgA > 0 ? manaHero(state, mgA) : 0;
      rec = note(item, typ, nums, { hits: hitsA, amount: dA, mana: gotMA, capstone: fx.capstone });
      flash(state, typ, target ? target.x : player.x, target ? target.y : player.y);
      return rec;
    }

    if (typId === "ashen_kill_explode") {
      if (!target) return;
      var kindInA = payload.kind || (payload.packet && payload.packet.kind);
      if (kindInA === "explode") return;
      var dKE = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      var nKE = 0;
      near(state, target.x, target.y, nums.radius || 1.8, target).forEach(function (m) {
        var pktKE = elemPacket(nums.element || "fire", dKE);
        pktKE.kind = "explode";
        applySplash(state, m, pktKE);
        chill(m, nums.chillSec || 2);
        nKE++;
      });
      var hPctKE = Math.min(nums.healCapPct || 6, nKE * (nums.healPct || 1.5));
      var healedKE = hPctKE > 0 ? healHero(state, playerLife(state) * hPctKE / 100, "kill") : 0;
      rec = note(item, typ, nums, { hits: nKE, amount: dKE, healed: healedKE, chilled: nKE, capstone: fx.capstone });
      flash(state, typ, target.x, target.y);
      return rec;
    }

    if (typId === "ashen_low_life_shield") {
      if (!player) return;
      var lifeLS = (state.sheet && state.sheet.life) || player.hp || 1;
      var pctLS = (player.hp / lifeLS) * 100;
      var needLS = nums.hpPct != null ? nums.hpPct : 35;
      if (pctLS > needLS && !payload.force) return;
      if (onCooldown(item, "ashen_low_life_shield", state, nums.cooldown || 12) && !payload.force) return;
      var shLS = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.absorb || 0);
      addBuff(state, "fx-shield-" + (item.uid || item.uniqueId), typ.name, nums.duration || 6, {}, shLS);
      var chilledLS = 0;
      near(state, player.x, player.y, nums.radius || 2.6, null).forEach(function (m) {
        chill(m, nums.chillSec || 2.5);
        chilledLS++;
      });
      var cutLS = shaveCooldowns(player, nums.cdCut || 2);
      rec = note(item, typ, nums, { absorb: shLS, chilled: chilledLS, cdCut: cutLS, capstone: fx.capstone });
      flash(state, typ, player.x, player.y);
      return rec;
    }

    if (typId === "ashen_nth_strike") {
      if (payload.source && payload.source !== "player") return;
      if (nums.cdrOnce) {
        var actN = payload.rwAction || null;
        if (actN) {
          if (item._cdrAct === actN) return;
          item._cdrAct = actN;
        } else {
          var frN = (state && state.time) || 0;
          if (item._cdrFrame === frN) return;
          item._cdrFrame = frN;
        }
      }
      item._strikes = (item._strikes || 0) + 1;
      var everyA = nums.every || 5;
      if (!payload.force && item._strikes % everyA !== 0) return;
      var dNS = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      var chainA = target ? [target] : [];
      if (nums.chains) {
        near(state, target ? target.x : player.x, target ? target.y : player.y, nums.radius || 2.4, target)
          .slice(0, nums.chains).forEach(function (m) { chainA.push(m); });
      }
      chainA.forEach(function (m) { (m === target ? applyHit : applySplash)(state, m, elemPacket(nums.element || "light", dNS)); });
      var cutNS = shaveCooldowns(player, nums.cdCut || 0.6);
      var manaNS = manaHero(state, nums.manaGain || 6);
      rec = note(item, typ, nums, { hits: chainA.length, amount: dNS, cdCut: cutNS, mana: manaNS, capstone: fx.capstone });
      flash(state, typ, target ? target.x : player.x, target ? target.y : player.y);
      return rec;
    }

    if (typId === "ashen_freeze_attackers") {
      var srcFA = payload.source && typeof payload.source === "object" ? payload.source : null;
      if (srcFA) chill(srcFA, nums.duration || 2);
      var dFA = 0, nFA = 0, mFA = 0;
      if (!onCooldown(item, "ashen_freeze_attackers", state, nums.cooldown || 1) || payload.force) {
        dFA = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
        if (srcFA && dFA > 0) { applyHit(state, srcFA, elemPacket("cold", dFA)); nFA++; }
        var fxX = srcFA ? srcFA.x : (player && player.x || 0), fxY = srcFA ? srcFA.y : (player && player.y || 0);
        near(state, fxX, fxY, nums.radius || 1.8, srcFA).forEach(function (m) {
          if (dFA > 0) applySplash(state, m, elemPacket("cold", dFA));
          chill(m, nums.duration || 2);
          nFA++;
        });
        mFA = manaHero(state, nums.manaGain || 5);
      }
      rec = note(item, typ, nums, { hits: nFA, amount: dFA, mana: mFA, chilled: !!(srcFA && srcFA.slowT), capstone: fx.capstone });
      flash(state, typ, player ? player.x : 0, player ? player.y : 0);
      return rec;
    }

    if (typId === "ashen_thorns_nova") {
      if ((payload.kind || (payload.packet && payload.packet.kind)) === "dot") return;
      if (onCooldown(item, "ashen_thorns_nova", state, 0.5) && !payload.force) return;
      var dTN = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      var srcTN = payload.source && typeof payload.source === "object" ? payload.source : null;
      var nTN = 0;
      if (srcTN) { applyHit(state, srcTN, elemPacket(nums.element || "phys", dTN)); nTN++; }
      var oxTN = srcTN ? srcTN.x : (player && player.x), oyTN = srcTN ? srcTN.y : (player && player.y);
      near(state, oxTN, oyTN, nums.radius || 1.5, srcTN).forEach(function (m) {
        applySplash(state, m, elemPacket(nums.element || "phys", dTN));
        nTN++;
      });
      var cutTN = shaveCooldowns(player, nums.cdCut || 0.5);
      var manaTN = manaHero(state, nums.manaGain || 4);
      rec = note(item, typ, nums, { hits: nTN, amount: dTN, cdCut: cutTN, mana: manaTN, capstone: fx.capstone });
      flash(state, typ, player ? player.x : 0, player ? player.y : 0);
      return rec;
    }

    if (typId === "ashen_life_on_hit") {
      if (payload.source && payload.source !== "player") return;
      var rawLH = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.heal || 0);
      var healedLH = healHero(state, rawLH, "hit");
      var overLH = Math.max(0, rawLH - healedLH);
      var wardLH = 0;
      if (overLH > 0 && player) {
        var widLH = "fx-overheal-" + (item.uid || item.uniqueId);
        var haveLH = 0;
        (player.buffs || []).forEach(function (b) { if (b.id === widLH) haveLH = b.absorb || 0; });
        var capLH = playerLife(state) * (nums.overhealMaxPct || 12) / 100;
        wardLH = Math.min(capLH, haveLH + overLH);
        if (wardLH > 0) addBuff(state, widLH, typ.name, nums.duration || 5, {}, wardLH);
      }
      rec = note(item, typ, nums, { healed: healedLH, absorb: wardLH, capstone: fx.capstone });
      if (healedLH && hook.float && player) hook.float(state, player, "+" + Math.round(healedLH), "#9ddea0");
      return rec;
    }

    if (typId === "ashen_mana_on_kill") {
      var gotMK = manaHero(state, nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.mana || 0));
      addBuff(state, "fx-siphon-" + (item.uid || item.uniqueId), typ.name, nums.duration || 4, {
        fcr: nums.fcr || 12,
        crit: nums.crit || 6
      });
      rec = note(item, typ, nums, { mana: gotMK, fcr: nums.fcr || 12, crit: nums.crit || 6, capstone: fx.capstone });
      if (gotMK && hook.float && player) hook.float(state, player, "+" + Math.round(gotMK), "#7ea7ff");
      flash(state, typ, player ? player.x : 0, player ? player.y : 0);
      return rec;
    }

    if (typId === "ashen_haste_on_kill") {
      addBuff(state, "fx-haste-" + (item.uid || item.uniqueId), typ.name, nums.duration || 3.5, {
        frw: nums.move || 0,
        ias: nums.ias || 0,
        fcr: nums.fcr || 12
      });
      var cutHK = shaveCooldowns(player, nums.cdCut || 0.5);
      rec = note(item, typ, nums, { cdCut: cutHK, fcr: nums.fcr || 12, capstone: fx.capstone });
      flash(state, typ, player ? player.x : 0, player ? player.y : 0);
      return rec;
    }

    if (typId === "ashen_crit_ignite") {
      if (payload.source && payload.source !== "player") return;
      if (payload.minion && !payload.force) return; /* v94b TTPC-252: servant/hireling crits do not fire the player's on-crit procs */
      if (!payload.crit && !payload.force) return;
      var dCI = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      var hitsCI = 0;
      if (target) { applyHit(state, target, elemPacket("fire", dCI)); hitsCI++; }
      var spCI = dCI * (nums.splashPct || 60) / 100;
      if (spCI > 0) {
        near(state, target ? target.x : player.x, target ? target.y : player.y, nums.radius || 1.8, target).forEach(function (m) {
          applySplash(state, m, elemPacket("fire", spCI));
          hitsCI++;
        });
      }
      addBuff(state, "fx-crit-haste-" + (item.uid || item.uniqueId), typ.name, nums.duration || 3, {
        ias: nums.ias || 8,
        fcr: nums.ias || 8
      });
      rec = note(item, typ, nums, { hits: hitsCI, amount: dCI, splash: spCI, capstone: fx.capstone });
      flash(state, typ, target ? target.x : player.x, target ? target.y : player.y);
      return rec;
    }

    if (typId === "ashen_brand") {
      if (payload.source && payload.source !== "player") return;
      if (!target) return;
      target._brands = target._brands || {};
      var keyAB = item.uid || item.uniqueId || typ.id;
      var stacksAB = (target._brands[keyAB] || 0) + 1;
      var needAB = nums.stacks || 5;
      target._brands[keyAB] = stacksAB;
      if (stacksAB < needAB && !payload.force) {
        rec = note(item, typ, nums, { stacks: stacksAB, burst: false, capstone: fx.capstone });
        return rec;
      }
      target._brands[keyAB] = 0;
      var dAB = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      applyHit(state, target, elemPacket(nums.element || "poison", dAB));
      var spreadN = 0, addSt = nums.spreadStacks || 2, maxSt = Math.max(1, needAB - 1);
      near(state, target.x, target.y, nums.radius || 2.5, target).slice(0, nums.spreadTargets || 2).forEach(function (m) {
        m._brands = m._brands || {};
        m._brands[keyAB] = Math.min(maxSt, (m._brands[keyAB] || 0) + addSt);
        spreadN++;
      });
      rec = note(item, typ, nums, { stacks: needAB, burst: true, amount: dAB, spread: spreadN, capstone: fx.capstone });
      flash(state, typ, target.x, target.y);
      return rec;
    }

    if (typId === "ashen_frost_on_hit") {
      if (payload.source && payload.source !== "player") return;
      var wasChilled = !!(target && target.slowT > 0);
      chill(target, nums.duration || 2.5);
      var dFH = 0, hitsFH = 0;
      if (target && (wasChilled || payload.force) && (!onCooldown(item, "ashen_frost_on_hit", state, nums.cooldown || 1.5) || payload.force)) {
        dFH = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
        if (dFH > 0) {
          applyHit(state, target, elemPacket("cold", dFH)); hitsFH++;
          near(state, target.x, target.y, nums.radius || 1.8, target).forEach(function (m) {
            applySplash(state, m, elemPacket("cold", dFH));
            chill(m, nums.duration || 2.5);
            hitsFH++;
          });
        }
        flash(state, typ, target.x, target.y);
      }
      rec = note(item, typ, nums, { chilled: !!(target && target.slowT), shattered: hitsFH > 0, hits: hitsFH, amount: dFH, capstone: fx.capstone });
      return rec;
    }

    if (typId === "ashen_execute") {
      if (payload.source && payload.source !== "player") return;
      if (!target) return;
      var maxHpAE = target.life || target.hpMax || target.maxHp || target.hp || 1;
      var hpPctAE = (target.hp / maxHpAE) * 100;
      var lineAE = nums.hpPct != null ? nums.hpPct : 30;
      if (hpPctAE > lineAE && !payload.force) return;
      var dAE = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      applyHit(state, target, Object.assign(elemPacket(nums.element || "phys", dAE), { tag: "execute", fx: typId }));
      var healedAE = 0;
      if (!onCooldown(item, "ashen_execute_heal", state, nums.cooldown || 1.5) || payload.force) {
        healedAE = healHero(state, playerLife(state) * (nums.healPct || 4) / 100, "hit");
      }
      rec = note(item, typ, nums, { amount: dAE, healed: healedAE, capstone: fx.capstone });
      flash(state, typ, target.x, target.y);
      return rec;
    }

    if (typId === "ashen_ward_on_hit") {
      if (payload.source && payload.source !== "player") return;
      var widWH = "fx-ward-" + (item.uid || item.uniqueId);
      var haveWH = 0;
      (player && player.buffs || []).forEach(function (b) { if (b.id === widWH) haveWH = b.absorb || 0; });
      var addWH = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.absorb || 0);
      var capWH = nums.absorbMax || (addWH * 3);
      if (nums._pctMode && nums.maxPct != null) capWH = playerLife(state) * nums.maxPct / 100;
      var atCap = capWH > 0 && haveWH >= capWH * 0.98;
      var nextWH = Math.min(capWH, haveWH + addWH);
      addBuff(state, widWH, typ.name, nums.duration || 6, {}, nextWH);
      var pulseHits = 0, pulseDmg = 0;
      if ((atCap || payload.force) && (!onCooldown(item, "ashen_ward_pulse", state, nums.cooldown || 1.5) || payload.force)) {
        pulseDmg = weaponHit(state) * (nums.pulsePct || 45) / 100;
        if (pulseDmg > 0 && player) {
          near(state, player.x, player.y, nums.radius || 2.2, null).forEach(function (m) {
            applySplash(state, m, elemPacket(nums.element || "fire", pulseDmg));
            pulseHits++;
          });
          if (pulseHits > 0) flash(state, typ, player.x, player.y);
        }
      }
      rec = note(item, typ, nums, { absorb: nextWH, pulsed: pulseHits > 0, hits: pulseHits, amount: pulseDmg, capstone: fx.capstone });
      return rec;
    }

    if (typId === "ashen_life_on_kill") {
      var healedLK = healHero(state, nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.heal || 0), "kill");
      var manaLK = manaHero(state, playerMana(state) * (nums.manaPct || 8) / 100);
      addBuff(state, "fx-reaper-" + (item.uid || item.uniqueId), typ.name, nums.duration || 4, {
        dr: nums.dr || 10
      });
      rec = note(item, typ, nums, { healed: healedLK, mana: manaLK, dr: nums.dr || 10, capstone: fx.capstone });
      if (healedLK && hook.float && player) hook.float(state, player, "+" + Math.round(healedLK), "#9ddea0");
      flash(state, typ, player ? player.x : 0, player ? player.y : 0);
      return rec;
    }

    if (typId === "ashen_spark_coal") {
      if (payload.source && payload.source !== "player") return;
      var kindSC = payload.kind || (payload.packet && payload.packet.kind);
      if (kindSC !== "spell" && !payload.force) return;
      item._sparkStrikes = (item._sparkStrikes || 0) + 1;
      var everySC = nums.every || 4;
      if (!payload.force && item._sparkStrikes % everySC !== 0) return;
      var dSC = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      var foesSC = near(state, target ? target.x : player.x, target ? target.y : player.y, nums.radius || 3.0, target);
      var arcT = foesSC[0] || target;
      if (arcT && dSC > 0) {
        applyHit(state, arcT, elemPacket("fire", dSC));
        flash(state, typ, arcT.x, arcT.y);
      }
      rec = note(item, typ, nums, { hits: arcT ? 1 : 0, amount: dSC, capstone: fx.capstone });
      return rec;
    }

    if (typId === "ashen_kindled_mana") {
      if (payload.source && payload.source !== "player") return;
      var kindKM = payload.kind || (payload.packet && payload.packet.kind);
      if (kindKM !== "spell" && !payload.force) return;
      if (!target || (!(payload.amount > 0) && !payload.force)) return;
      var kstA = root.ABTree && ABTree.sigStacks ? ABTree.sigStacks(target, "ember") : 0;
      if (!(kstA > 0) && !payload.force) return;
      var gotKM = manaHero(state, nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.mana || 0));
      addBuff(state, "fx-ashdraught-" + (item.uid || item.uniqueId), typ.name, nums.duration || 3, {
        fcr: nums.fcr || 12
      });
      rec = note(item, typ, nums, { mana: gotKM, fcr: nums.fcr || 12, stacks: kstA, capstone: fx.capstone });
      return rec;
    }

    if (typId === "ashen_slag_rock") {
      if (payload.source && payload.source !== "player") return;
      var kindSR = payload.kind || (payload.packet && payload.packet.kind);
      if ((kindSR !== "spell" || !payload.crit) && !payload.force) return;
      if (payload.minion && payload.crit && !payload.force) return; /* v94b TTPC-252: servant spell crits do not fire the player's crit-spell proc */
      if (onCooldown(item, "ashen_slag_rock", state, nums.cooldown || 1.5) && !payload.force) return;
      var dSR = nums._pctMode ? (pctCombatAmount(nums, payload, state) || 0) : (nums.damage || 0);
      var hitsSR = 0;
      if (target && dSR > 0) { applyHit(state, target, elemPacket("fire", dSR)); hitsSR++; }
      near(state, target ? target.x : player.x, target ? target.y : player.y, nums.radius || 1.8, target).forEach(function (m) {
        if (dSR > 0) applySplash(state, m, elemPacket("fire", dSR));
        hitsSR++;
      });
      rec = note(item, typ, nums, { hits: hitsSR, amount: dSR, capstone: fx.capstone });
      flash(state, typ, target ? target.x : player.x, target ? target.y : player.y);
      return rec;
    }

    /* v94b N-RW-Design: universal mechanical runeword signatures (zero hidden host multipliers; adaptive element). */
    if (typId === "rw_echo") {
      if (payload.source && payload.source !== "player") return;
      if (payload.minion && !payload.force) return;
      item._rwStrikes = (item._rwStrikes || 0) + 1;
      var evN = Math.max(1, Math.round(nums.every || 3));
      if (!payload.force && item._rwStrikes % evN !== 0) return;
      if (onCooldown(item, "rw_echo", state, nums.cd || 1.0) && !payload.force) return;
      var hitPre = uncritHit(payload.amount || weaponHit(state), payload);
      var echoDmg = Math.max(1, Math.round(hitPre * (nums.pct || 50) / 100));
      var echoEl = bestElement(state, item);
      if (target) {
        lastDerived = true;
        var pkE = elemPacket(echoEl, echoEl === "fire" ? echoDmg : Math.max(1, Math.round(echoDmg / (1 + rwElemMult(state.sheet, echoEl)))));
        pkE.tag = (fx.spec && fx.spec.name) || typ.name;
        applyHit(state, target, pkE);
      }
      var gotF = nums.mana ? manaHero(state, nums.mana) : 0;
      rec = note(item, typ, nums, { amount: echoDmg, element: echoEl, mana: gotF, capstone: fx.capstone });
      flash(state, typ, target ? target.x : player.x, target ? target.y : player.y);
      return rec;
    }

    if (typId === "rw_chain_pulse") {
      if (payload.source && payload.source !== "player") return;
      if (!payload.force && Math.random() * 100 >= (nums.chance || 25)) return;
      if (onCooldown(item, "rw_chain_pulse", state, nums.cd || 1.0) && !payload.force) return;
      var cpEl = bestElement(state, item), shCP = state.sheet || {};
      var cpRaw = cpEl === "fire" ? Math.round((nums.damage || 20) * (1 + rwElemMult(shCP, "fire"))) : (nums.damage || 20);
      if (nums.pct != null) { /* r332: percent of the triggering hit (pre-crit), like rw_echo */ cpRaw = Math.max(1, Math.round(uncritHit(payload.amount || weaponHit(state), payload) * nums.pct / 100)); }
      var maxT = Math.max(1, Math.round(nums.targets || 2)), radCP = nums.radius || 3.5;
      var pool = [];
      if (target && !target.dead) pool.push(target);
      var others = near(state, target ? target.x : player.x, target ? target.y : player.y, radCP, target);
      for (var ci = 0; ci < others.length && pool.length < maxT; ci++) pool.push(others[ci]);
      pool.forEach(function (m) {
        if (nums.pct != null) lastDerived = true;
        var pkC = elemPacket(cpEl, (nums.pct != null && cpEl !== "fire") ? Math.max(1, Math.round(cpRaw / (1 + rwElemMult(shCP, cpEl)))) : cpRaw); /* r332: pct path mirrors rw_echo */
        pkC.tag = (fx.spec && fx.spec.name) || typ.name;
        (m === target ? applyHit : applySplash)(state, m, pkC);
      });
      var cutCP = 0;
      if (nums.cdCut) {
        var skipCP = false;
        if (nums.cdrOnce && payload) {
          var actCP = payload.rwAction || null;
          if (actCP) { if (item._cdrAct === actCP) skipCP = true; else item._cdrAct = actCP; }
          else { var frCP = (state && state.time) || 0; if (item._cdrFrame === frCP) skipCP = true; else item._cdrFrame = frCP; }
        }
        if (!skipCP) cutCP = shaveCooldowns(player, nums.cdCut);
      }
      rec = note(item, typ, nums, { hits: pool.length, amount: cpRaw, element: cpEl, cdCut: cutCP, capstone: fx.capstone });
      flash(state, typ, target ? target.x : player.x, target ? target.y : player.y);
      return rec;
    }

    if (typId === "rw_kill_surge") {
      var cutKS = shaveCooldowns(player, nums.cdCut || 0.6);
      addBuff(state, "fx-rw-surge-" + (item.uid || "it") + "-" + (fx.wordId || item.runeword || "rw"), (fx.spec && fx.spec.name) || typ.name, nums.duration || 3.5, {
        ias: nums.ias || 10,
        fcr: nums.fcr || 10,
        frw: nums.move || 12
      });
      rec = note(item, typ, nums, { cdCut: cutKS, capstone: fx.capstone });
      flash(state, typ, player ? player.x : 0, player ? player.y : 0);
      return rec;
    }

    if (typId === "rw_minion_frenzy") {
      if (payload.source && payload.source !== "player") return;
      if (onCooldown(item, "rw_minion_frenzy", state, nums.cd || 2.5) && !payload.force) return;
      var servs = (state.world && state.world.servants) || [], rallied = 0;
      servs.forEach(function (u) {
        if (!u || u.dead) return;
        u.frenzyT = Math.max(u.frenzyT || 0, nums.duration || 4);
        u.frenzyDmg = Math.max(u.frenzyDmg || 0, (nums.minionDmg || 25) / 100);
        u.frenzyAps = Math.max(u.frenzyAps || 0, (nums.minionAps || 20) / 100);
        rallied++;
      });
      var mfEl = bestElement(state, item), shMF = state.sheet || {};
      var mfRaw = mfEl === "fire" ? Math.round((nums.damage || 24) * (1 + rwElemMult(shMF, "fire"))) : (nums.damage || 24);
      if (nums.pct != null) { mfRaw = Math.max(1, Math.round(uncritHit(payload.amount || weaponHit(state), payload) * nums.pct / 100)); } /* r332 */
      if (target && mfRaw > 0) {
        if (nums.pct != null) lastDerived = true;
        var pkM = elemPacket(mfEl, (nums.pct != null && mfEl !== "fire") ? Math.max(1, Math.round(mfRaw / (1 + rwElemMult(shMF, mfEl)))) : mfRaw); /* r332 */
        pkM.tag = (fx.spec && fx.spec.name) || typ.name;
        applyHit(state, target, pkM);
      }
      rec = note(item, typ, nums, { rallied: rallied, amount: mfRaw, element: mfEl, capstone: fx.capstone });
      flash(state, typ, target ? target.x : player.x, target ? target.y : player.y);
      return rec;
    }

    if (typId === "rw_ward_strike") {
      if (payload.source && payload.source !== "player") return;
      if (onCooldown(item, "rw_ward_strike", state, nums.cd || 1.5) && !payload.force) return;
      var bid = "fx-rw-ward-" + (item.uid || "it") + "-" + (fx.wordId || item.runeword || "rw");
      var prevB = (player.buffs || []).find(function (b) { return b.id === bid; });
      var nextAbs = Math.min(nums.absorbMax || 135, ((prevB && prevB.absorb) || 0) + (nums.absorb || 45));
      addBuff(state, bid, (fx.spec && fx.spec.name) || typ.name, nums.duration || 5, { frw: nums.move || 8 }, nextAbs);
      item._rwWardHits = (item._rwWardHits || 0) + 1;
      var wEvery = Math.max(1, Math.round(nums.every || 4)), wHits = 0;
      if (payload.force || item._rwWardHits % wEvery === 0) {
        var wsEl = bestElement(state, item), shWS = state.sheet || {};
        var wsRaw = wsEl === "fire" ? Math.round((nums.damage || 30) * (1 + rwElemMult(shWS, "fire"))) : (nums.damage || 30);
        if (nums.pct != null) { wsRaw = Math.max(1, Math.round(uncritHit(payload.amount || weaponHit(state), payload) * nums.pct / 100)); } /* r332 */
        var cx = target ? target.x : player.x, cy = target ? target.y : player.y;
        if (target && !target.dead) { if (nums.pct != null) lastDerived = true; var pkW0 = elemPacket(wsEl, (nums.pct != null && wsEl !== "fire") ? Math.max(1, Math.round(wsRaw / (1 + rwElemMult(shWS, wsEl)))) : wsRaw); pkW0.tag = (fx.spec && fx.spec.name) || typ.name; applyHit(state, target, pkW0); wHits++; }
        near(state, cx, cy, nums.radius || 2.8, target).forEach(function (m) {
          if (nums.pct != null) lastDerived = true;
          var pkW = elemPacket(wsEl, (nums.pct != null && wsEl !== "fire") ? Math.max(1, Math.round(wsRaw / (1 + rwElemMult(shWS, wsEl)))) : wsRaw); pkW.tag = (fx.spec && fx.spec.name) || typ.name;
          applySplash(state, m, pkW); wHits++;
        });
      }
      rec = note(item, typ, nums, { absorb: nextAbs, hits: wHits, capstone: fx.capstone });
      flash(state, typ, player.x, player.y);
      return rec;
    }
  }

  /* v84v: summed numbers of a passive (or partly passive) effect across worn uniques, e.g. passiveSum(p, "spark_coal", "projectiles").
     Effect + capstone both count; numbers are the resolved ones the tooltip prints. */
  function passiveMatches(typ, typeId) {
    return !!(typ && (typ.id === typeId || typ.baseType === typeId));
  }
  function passiveSum(player, typeId, key) {
    if ((dupCfg().mode || "best") !== "stack") { var act = activeEffects(player); for (var a = 0; a < act.length; a++) if (passiveMatches(act[a].fx.type, typeId)) { var v = act[a].fx.nums && act[a].fx.nums[key]; return typeof v === "number" ? v : 0; } return 0; }
    var items = equippedUniques(player), sum = 0, i, j, list, n;
    for (i = 0; i < items.length; i++) {
      list = effectsOn(items[i]);
      for (j = 0; j < list.length; j++) {
        if (!passiveMatches(list[j].type, typeId)) continue;
        n = list[j].nums && list[j].nums[key];
        if (typeof n === "number") sum += n;
      }
    }
    return sum;
  }
  function passiveMax(player, typeId, key) {
    var items = equippedUniques(player), best = null, i, j, list, n;
    for (i = 0; i < items.length; i++) {
      list = effectsOn(items[i]);
      for (j = 0; j < list.length; j++) {
        if (!passiveMatches(list[j].type, typeId)) continue;
        n = list[j].nums && list[j].nums[key];
        if (typeof n === "number" && (best == null || n > best)) best = n;
      }
    }
    return best;
  }

  /* v88k TTPC-109: the same effect type on two worn items does not stack. Only the strongest copy (by the first number in
     data/unique-effects.json duplicates.scoreKeys) fires or counts; the other copy is idle while both are worn. duplicates.mode
     "stack" restores the old behaviour. Effect and capstone of one item count as copies too. */
  function dupCfg() { return table().duplicates || {}; }
  function fxScore(fx) {
    var keys = dupCfg().scoreKeys || ["pct", "damage", "heal", "absorb", "mana", "amount", "move", "ias", "duration", "chance"], n = fx && fx.nums || {};
    for (var i = 0; i < keys.length; i++) if (typeof n[keys[i]] === "number") return n[keys[i]] * ((keys[i] === "damage" || keys[i] === "pct") && typeof n.chance === "number" ? n.chance / 100 : 1);
    return 0;
  }
  /* v88k: set bonus rows can carry an effect (data/sets.json bonuses[].effect, setEffects). Each active row becomes a
     pseudo item: rank = the lowest rank among the best row.count worn pieces, item level = their lowest item level, no awaken
     stage. The full-set row's numbers get setEffects.fullMul. */
  var _setFxCache = {};
  var RANKS = ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"];
  function setFx() { var d = data(); return (d.setDefs && d.setDefs.setEffects) || {}; }
  function setEffectItems(player) {
    var cfg = setFx(), d = data(), sets = d.setDefs && d.setDefs.sets; if (!sets || cfg.enabled === false || !player) return [];
    var pl = player;
    var eq = pl.equipment || {}, by = {}, k, it, out = [], seen = {};
    function addPiece(x) {
      if (!x || !x.setId || x.identified === false) return;
      var key = x.uid || x;
      if (seen[key]) return;
      seen[key] = 1;
      (by[x.setId] = by[x.setId] || []).push(x);
    }
    for (k in eq) addPiece(eq[k]);
    /* v88x-sets: the consume slot counts as worn, like ABCraft.wornSetItems, so a full set awakened through consume
       keeps its full-set effect. */
    addPiece(pl.consume);
    for (var sid in by) {
      var def = sets[sid]; if (!def) continue;
      var worn = by[sid].slice().sort(function (a, b) { return (RANKS.indexOf(rarityId(b)) - RANKS.indexOf(rarityId(a))) || ((b.ilvl || 1) - (a.ilvl || 1)); });
      (def.bonuses || []).forEach(function (row) {
        if (!row.effect || worn.length < (row.count || 0)) return;
        var sub = worn.slice(0, row.count || 1), low = sub[sub.length - 1], fx = {}, q;
        for (q in row.effect) fx[q] = row.effect[q];
        if (row.fullSet && cfg.fullMul) { var sk = (typeDef(fx.type) || {}).scale || ["damage", "absorb", "heal", "mana", "amount", "move", "ias", "absorbMax"]; sk.forEach(function (x) { if (typeof fx[x] === "number") fx[x] = Math.round(fx[x] * cfg.fullMul * 100) / 100; }); }
        var nm = String((row.fullSet ? (cfg.names || {}).full : (cfg.names || {}).two) || "Set: {set}").replace("{set}", def.name || sid);
        var uidK = "setfx-" + sid + "-" + row.count, prev = _setFxCache[uidK];
        var obj = { uid: uidK, name: nm, rarity: "set", tier: rarityId(low), ilvl: Math.min.apply(null, sub.map(function (x) { return x.ilvl || 1; })), identified: true, setBonusFx: true, setFullFx: !!row.fullSet, setId: sid, effect: fx };
        if (sub.length && sub.every(function (x) { return !!x.forgeRank; })) obj.forgeRank = { from: low.forgeRank.from, v: 1 };
        if (prev && prev._fxCd) obj._fxCd = prev._fxCd; if (prev && prev._strikes) obj._strikes = prev._strikes;
        _setFxCache[uidK] = obj; out.push(obj);
      });
    }
    return out;
  }
  // r441: show inactive set effects in the same units as the active effect, without touching combat state.
  function previewSetEffect(player, sid, count, worn) {
    if (!worn || !worn.length) return null;
    var saved = _setFxCache;
    try {
      _setFxCache = {};
      var eq = {};
      for (var i = 0; i < Math.max(count, worn.length); i++) {
        var src = worn[i] || worn[worn.length - 1];
        eq["p" + i] = Object.assign({}, src, { uid: "r441-preview-" + i, setItemId: "r441-preview-" + i, identified: true });
      }
      var pl = Object.assign({}, player || {}, { equipment: eq, consume: null });
      var ps = setEffectItems(pl).find(function (x) { return x.uid === "setfx-" + sid + "-" + count; });
      return ps ? resolved(ps) : null;
    } finally { _setFxCache = saved; }
  }

  function activeEffects(player) {
    var items = equippedUniques(player).concat(setEffectItems(player)), all = [], i, j, list;
    for (i = 0; i < items.length; i++) { list = effectsOn(items[i]); for (j = 0; j < list.length; j++) all.push({ fx: list[j], item: items[i] }); }
    if ((dupCfg().mode || "best") === "stack") return all;
    var best = {}, order = [];
    all.forEach(function (e) {
      var id = e.fx.type && e.fx.type.id; if (!id) return;
      /* r342: a soul-stolen legacy effect is its own effect, so it is not merged with a worn item's effect of the same type */
      if (e.item && e.item.soulProxy) id = "soul:" + e.item.uniqueId;
      /* r406: both words in the twin helm apply in full, even when their signatures share a type. */
      if (e.fx.runewordSig && e.fx.wordId && e.item && (e.item.twinRuneword || e.item.uniqueId === "ashen_twinrune_crown")) id = "twin:" + e.item.uid + ":" + e.fx.wordId;
      if (!best[id]) { best[id] = e; order.push(id); return; }
      if (fxScore(e.fx) > fxScore(best[id].fx)) best[id] = e;
    });
    return order.map(function (id) { return best[id]; });
  }
  function twinLinked(entry, state) {
    if (entry.fx.runewordSig && entry.fx.wordId && entry.item && (entry.item.twinRuneword || entry.item.uniqueId === "ashen_twinrune_crown") && root.ABDistinct && ABDistinct.twinWord) {
      ABDistinct.twinWord(entry.item, entry.fx.wordId, state);
    }
  }
  function handle(event, payload) {
    payload = payload || {};
    var state = payload.state;
    if (!state || !state.player) return [];
    /* v88v: remember the player's own (non-proc) hit so explode-on-kill can use the killing hit. */
    if (event === "combat:hit" && payload.source === "player" && !isProcKind(payloadKind(payload)) && payload.target && payload.amount > 0) {
      payload.target._abLastPlayerHit = payload.amount;
      payload.target._abLastPlayerHitPre = uncritHit(payload.amount, payload);
    }
    /* v88v (Scott t1134u): proc damage cannot trigger other signature effects. */
    if ((event === "combat:hit" || event === "combat:killed" || event === "combat:playerHurt") && isProcKind(payloadKind(payload))) {
      /* r107: a kill is a kill whatever dealt the last hit. Non-damage on-kill rewards (data/unique-effects.json procKills.allowTypes) still fire. */
      /* TTPC-318 N-PoisonDotKillsBlockedFromUniqueOnKill: a foe finished by the player's own poison / DoT tick is a normal kill, so every
         on-kill effect fires (kill_explode / ashen_kill_explode still refuse kind "explode", so explosions never chain). DoT ticks on
         combat:hit / combat:playerHurt stay proc-guarded below. */
      if (event === "combat:killed" && payloadKind(payload) === "dot" && ((table().procKills || {}).dotKillsFireAll !== false)) {
        var outD = [], listD = activeEffects(state.player), id_, gd;
        for (id_ = 0; id_ < listD.length; id_++) { gd = fireEffect(listD[id_].fx, event, payload, listD[id_].item); if (gd) { outD.push(gd); twinLinked(listD[id_], state); } }
        return outD;
      }
      var allowK = event === "combat:killed" ? ((table().procKills || {}).allowTypes || null) : null;
      if (!allowK || !allowK.length) return [];
      var outK = [], listK = activeEffects(state.player), ik, gk;
      for (ik = 0; ik < listK.length; ik++) {
        if (!listK[ik].fx.type || allowK.indexOf(listK[ik].fx.type.id) < 0) continue;
        gk = fireEffect(listK[ik].fx, event, payload, listK[ik].item);
        if (gk) { outK.push(gk); twinLinked(listK[ik], state); }
      }
      return outK;
    }
    var out = [], list = activeEffects(state.player), i, got;
    for (i = 0; i < list.length; i++) {
      got = fireEffect(list[i].fx, event, payload, list[i].item);
      if (got) { out.push(got); twinLinked(list[i], state); }
    }
    return out;
  }
  /* v88u (Scott t1132u): for a worn item, use the real loadout. For a bag item (compare view),
     pretend it is worn in its slot so the card can say it would be idle or would override. */
  function fxWorld(item) {
    var pl = root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.player;
    if (!pl || !item) return { player: pl, worn: false };
    var eq = pl.equipment || {}, k, worn = false;
    for (k in eq) if (eq[k] && item.uid && eq[k].uid === item.uid) worn = true;
    if (worn) return { player: pl, worn: true };
    var slot = item.slot === "ring" ? "ring1" : item.slot;
    if (!slot) return { player: pl, worn: false };
    var eq2 = {};
    for (k in eq) eq2[k] = eq[k];
    if (!item.uid) item.uid = "cmp-" + slot;
    eq2[slot] = item;
    return { player: { equipment: eq2 }, worn: false, virtual: true };
  }
  function isIdle(item, fx) {
    if ((dupCfg().mode || "best") === "stack" || !item || !fx || !fx.type) return false;
    var world = fxWorld(item), pl = world.player;
    if (!pl || (!world.worn && !world.virtual)) return false;
    var act = activeEffects(pl), i, e;
    for (i = 0; i < act.length; i++) {
      e = act[i];
      if (e.fx.type && e.fx.type.id === fx.type.id) return !(e.item.uid === item.uid && !!e.fx.capstone === !!fx.capstone);
    }
    return false;
  }
  function idlePeer(item, fx) {
    if (!isIdle(item, fx)) return null;
    var world = fxWorld(item), act = activeEffects(world.player), i, e;
    for (i = 0; i < act.length; i++) {
      e = act[i];
      if (e.fx.type && fx && fx.type && e.fx.type.id === fx.type.id) return e.item;
    }
    return null;
  }
  function overridesPeer(item, fx) {
    if (!item || !fx || !fx.type || isIdle(item, fx) || (dupCfg().mode || "best") === "stack") return null;
    var world = fxWorld(item), pl = world.player;
    if (!pl || (!world.worn && !world.virtual)) return null;
    var act = activeEffects(pl), i, e, winner = false;
    for (i = 0; i < act.length; i++) {
      e = act[i];
      if (e.fx.type && e.fx.type.id === fx.type.id && e.item.uid === item.uid && !!e.fx.capstone === !!fx.capstone) winner = true;
    }
    if (!winner) return null;
    var items = equippedUniques(pl).concat(setEffectItems(pl)), j, list, other = null;
    for (i = 0; i < items.length; i++) {
      if (items[i].uid === item.uid) continue;
      list = effectsOn(items[i]);
      for (j = 0; j < list.length; j++) {
        if (list[j].type && list[j].type.id === fx.type.id) { other = items[i]; break; }
      }
      if (other) break;
    }
    return other;
  }
  function idleCopies(player) {
    var act = activeEffects(player), out = [];
    equippedUniques(player).forEach(function (it) {
      effectsOn(it).forEach(function (fx) {
        var on = act.some(function (e) { return e.fx.type.id === fx.type.id && e.item.uid === it.uid && !!e.fx.capstone === !!fx.capstone; });
        if (!on) out.push({ item: it.name, type: fx.type.id, capstone: !!fx.capstone });
      });
    });
    return out;
  }

  function onHit(p) {
    if (p && p.minion && !p._forceMinionProc) {
      var rate = (root.ASHBOUND_DATA && ASHBOUND_DATA.tune && ASHBOUND_DATA.tune.minionOnHitProcRate != null) ? +ASHBOUND_DATA.tune.minionOnHitProcRate : 0.07;
      if (Math.random() >= rate) return;
    }
    handle("combat:hit", p);
  }
  function onKilled(p) { handle("combat:killed", p); }
  function onHurt(p) { handle("combat:playerHurt", p); }

  function bindBus() {
    if (bound || !root.ABBus) return;
    bound = true;
    ABBus.on("combat:hit", onHit);
    ABBus.on("combat:killed", onKilled);
    ABBus.on("combat:playerHurt", onHurt);
  }

  function attach(api) {
    hook.apply = api && api.apply || hook.apply;
    hook.float = api && api.float || hook.float;
    hook.recalc = api && api.recalc || hook.recalc;
    bindBus();
    ensureStyle();
    return root.ABEffects;
  }

  function scaleMods(mods, mul) {
    if (!mods || mul == null || mul === 1) {
      if (!mods) return mods;
      // still clone
    }
    function walk(v, key) {
      if (key === "skills" || key === "treeSkills") return v; // v84v: +tree skills are ranks, never scaled
      if (typeof v === "number") return scaleVal(v, mul);
      if (Array.isArray(v)) return v.map(function (x) { return typeof x === "number" ? scaleVal(x, mul) : x; });
      if (v && typeof v === "object") {
        var o = {}, k;
        for (k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = walk(v[k], k);
        return o;
      }
      return v;
    }
    return walk(mods, "");
  }

  /* v94c N-MoveWhileCastingChase (Scott t2077u): chase Ashen uniques (data/uniques-ashen.json slotUniques, moveWhileFlag) put
     moveWhileAttacking / moveWhileCasting / moveWhileCastingAll on the freshly built sheet, which js/ab-anim.js castStop reads.
     Only gear that counts on the sheet (sheet.gear: worn, requirements met) grants it; a new sheet is built on every recalc,
     so taking the item off removes the flag at once. Called from Re0 in index.html right after ABGen.postSheet. */
  var MW_FLAGS = ["moveWhileAttacking", "moveWhileCasting", "moveWhileCastingAll"];
  function moveWhileFlags(player, sheet) {
    if (!sheet) return sheet;
    try {
      var gear = sheet.gear || (player && player.equipment) || {}, k, it, def, f;
      sheet.moveWhileFrom = null;
      for (k in gear) {
        it = gear[k];
        if (!it || !it.uniqueId || it.identified === false) continue;
        def = uniqueDef(it.uniqueId);
        f = def && def.moveWhileFlag;
        if (!f || MW_FLAGS.indexOf(f) < 0) continue;
        sheet[f] = true;
        (sheet.moveWhileFrom || (sheet.moveWhileFrom = [])).push(def.id);
      }
    } catch (e) {}
    return sheet;
  }

  root.ABEffects = {
    applyHit: applyHit, // v84q: Mimic Strike (js/ab-awaken.js)
    elemPacket: elemPacket,
    attach: attach,
    handle: handle,
    tooltipHtml: tooltipHtml, shownNums: shownNums,
    resolved: resolved,
    moveWhileFlags: moveWhileFlags,
    resolvedRuneword: resolvedRuneword,
    resolvedCapstone: resolvedCapstone,
    effectsOn: effectsOn,
    lockedCapstone: lockedCapstone, /* r107: read by js/ab-sustain.js for the boss-cap note */
    lockedCapstone: lockedCapstone, // v87
    rarityMul: rarityMul,
    statMul: statMul,
    milestoneMul: milestoneMul,
    consumeMul: consumeMul,
    typeDef: typeDef,
    types: types,
    formatText: formatText,
    scaleMods: scaleMods,
    equipped: equippedUniques,
    passiveSum: passiveSum,
    grantBuff: addBuff,
    activeEffects: activeEffects, idleCopies: idleCopies, isIdle: isIdle, idlePeer: idlePeer, overridesPeer: overridesPeer, fxScore: fxScore, setEffectItems: setEffectItems, previewSetEffect: previewSetEffect,
    passiveMax: passiveMax,
    fired: function () { return fired.slice(); },
    recordFired: function (rec) { if (rec) { fired.push(rec); if (fired.length > 40) fired.shift(); } return rec; },
    lastFired: function () { return fired.length ? fired[fired.length - 1] : null; },
    clearFired: function () { fired = []; },
    bindBus: bindBus
  };

  if (root.ABBus) bindBus();
  if (root.document) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ensureStyle);
    else ensureStyle();
  }
})(typeof window !== "undefined" ? window : self);
