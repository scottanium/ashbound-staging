// Ashen uniques: merge data/uniques-ashen.json into ASHBOUND_DATA.uniques
// and gate late-area drops. Original unique defs are never rewritten.
(function (root) {
  function rulesOf(bag) {
    const data = (bag && bag.rules) ? bag : ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.ashen) || {});
    return data.rules || data || {};
  }

  function listOf(bag) {
    if (bag && Array.isArray(bag.uniques)) return bag.uniques;
    if (Array.isArray(bag)) return bag;
    const D = root.ASHBOUND_DATA || {};
    return D.ashenUniques || [];
  }

  function isAshen(defOrItem) {
    if (!defOrItem) return false;
    if (defOrItem.ashen) return true;
    const id = defOrItem.id || defOrItem.uniqueId || "";
    return typeof id === "string" && id.indexOf("ashen_") === 0;
  }

  function world() {
    return (root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.world) || null;
  }

  function inLateZone(w, rules) {
    if (!w) return false;
    const late = (rules && rules.lateZones) || ["quiet_fields", "stair_of_names", "first_kiln"];
    if (w.id && late.indexOf(w.id) >= 0) return true;
    if ((rules && rules.allowHighRift !== false) && w.kind === "rift") return true;
    return false;
  }

  function canDrop(mlvl, isBoss, def) {
    if (def && !isAshen(def)) {
      if (def.riftOnly) return false;
      if (def.bossOnly && !isBoss) return false;
      return (def.qlvl || 0) <= (mlvl || 0);
    }
    const rules = rulesOf();
    const min = (def && def.dropMinLevel != null) ? def.dropMinLevel : (rules.dropMinLevel || 45);
    if (((root.abPlayerDropCtx ? root.abPlayerDropCtx.gate : mlvl) || 0) < min) return false;
    if (!inLateZone(world(), rules)) return false;
    return endgameMythicalOk(rules);
  }

  /* TTPC-318 N-AshenUniqueDowngradedToLegendaryInNormal (Scott t2254u): Ashen uniques are Level-50 Mythicals. They used to roll in
     Normal Act 4 late zones and Normal rifts (monster level >= 45) and ABPower.capDropItem then downgraded them to Legendary.
     Now they only roll where the difficulty's drop ceiling is Mythical (White Ash rifts / raid / side areas / White Ash Act 4 Mael),
     so an Ashen unique is never downgraded. rules.requireMythicalCeiling:false restores the old behaviour. */
  function endgameMythicalOk(rules) {
    if (rules && rules.requireMythicalCeiling === false) return true;
    var P = root.ABPower;
    if (!P || !P.dropCeiling) return true;
    try { return P.dropCeiling(root.ASHBOUND && root.ASHBOUND.state) === "mythical"; } catch (e) { return false; }
  }

  function originals(list) {
    const src = list || ((root.ASHBOUND_DATA && ASHBOUND_DATA.uniques) || []);
    const out = [];
    for (let i = 0; i < src.length; i++) if (src[i] && !isAshen(src[i])) out.push(src[i]);
    return out;
  }

  function ashenOnly(list) {
    const src = list || ((root.ASHBOUND_DATA && ASHBOUND_DATA.uniques) || []);
    const out = [];
    for (let i = 0; i < src.length; i++) if (src[i] && isAshen(src[i])) out.push(src[i]);
    return out;
  }

  function merge(D, bag) {
    if (!D) return D;
    const payload = bag || D.ashen || {};
    const extra = listOf(payload);
    D.ashen = payload.rules ? payload : { rules: rulesOf(payload), uniques: extra };
    D.ashenUniques = extra;
    const have = {};
    const list = Array.isArray(D.uniques) ? D.uniques.slice() : [];
    for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
    for (let i = 0; i < extra.length; i++) {
      const u = extra[i];
      if (!u || !u.id || have[u.id]) continue;
      list.push(u);
      have[u.id] = true;
    }
    D.uniques = list;
    mergeSlotUniques(D, payload);
    return D;
  }

  /* v88x-ashen (Scott pt1158u): Ashen-only uniques that fill thin slots to 6+ (data/uniques-ashen.json slotUniques). They join
     D.uniques, so drops (late zones / rifts, monster level >= 45), the Test Vendor Ashen category and the TEST tools Ashen list
     pick them up with no other change. Their signature types and percent rules ride in the same file (slotEffectTypes,
     slotEffectPct) and are registered into uniqueEffects.types and powerBudget.signatureEffects.percent.types here.
     weapon kinds too (Scott 9:40 AM ET): weaponUniques / weaponEffectTypes / weaponEffectPct. They join
     the same lists; weaponUniquesEnabled:false leaves only those out. */
  function mergeSlotUniques(D, payload) {
    if (!D || !payload || payload.slotUniquesEnabled === false) return;
    const extra = (Array.isArray(payload.slotUniques) ? payload.slotUniques : [])
      .concat(payload.weaponUniquesEnabled === false ? [] : (Array.isArray(payload.weaponUniques) ? payload.weaponUniques : []));
    const list = Array.isArray(D.uniques) ? D.uniques : (D.uniques = []);
    const have = {};
    for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
    D.ashenSlotUniques = [];
    for (let i = 0; i < extra.length; i++) {
      const u = extra[i];
      if (!u || !u.id) continue;
      D.ashenSlotUniques.push(u);
      if (have[u.id]) continue;
      list.push(u);
      have[u.id] = true;
    }
    const types = (Array.isArray(payload.slotEffectTypes) ? payload.slotEffectTypes : [])
      .concat(payload.weaponUniquesEnabled === false ? [] : (Array.isArray(payload.weaponEffectTypes) ? payload.weaponEffectTypes : []));
    if (types.length) {
      const ue = D.uniqueEffects || (D.uniqueEffects = {});
      if (!Array.isArray(ue.types)) ue.types = ue.types ? Object.keys(ue.types).map(function (k) { return ue.types[k]; }) : [];
      const seen = {};
      for (let i = 0; i < ue.types.length; i++) if (ue.types[i] && ue.types[i].id) seen[ue.types[i].id] = true;
      for (let i = 0; i < types.length; i++) if (types[i] && types[i].id && !seen[types[i].id]) { ue.types.push(types[i]); seen[types[i].id] = true; }
    }
    const pr = Object.assign({}, (payload.slotEffectPct && payload.slotEffectPct.types) || {},
      payload.weaponUniquesEnabled === false ? {} : ((payload.weaponEffectPct && payload.weaponEffectPct.types) || {}));
    const pb = D.powerBudget;
    if (pr && pb && pb.signatureEffects && pb.signatureEffects.percent) {
      const t = pb.signatureEffects.percent.types || (pb.signatureEffects.percent.types = {});
      for (const k in pr) if (!t[k]) t[k] = pr[k];
    }
  }

  /* v87h (Scott t860u): "Ashen Shadechord" under an Ashen unique's name on the item card (rules.originLine) */
  function originName(it) {
    if (!it || !isAshen(it)) return "";
    const D = root.ASHBOUND_DATA || {}, uid = it.uniqueId || it.id;
    const def = (D.uniques || []).find(function (u) { return u.id === uid; }) || (D.ashenUniques || []).find(function (u) { return u.id === uid; }) || null;
    const of = (def && def.ashenOf) || (typeof uid === "string" ? uid.replace(/^ashen_/, "") : "");
    const orig = of && ((D.uniques || []).find(function (u) { return u.id === of && !u.ashen; }));
    return orig ? orig.name : "";
  }
  function originLine(it) {
    if (root.ABClassLook && ABClassLook.isCW(it)) return ABClassLook.chipHtml(it); /* v89f: "Class Weapon · <Class>" instead of the Ashen line */
    const n = originName(it), tpl = rulesOf().originLine;
    if (!n || tpl === "" || tpl == null && false) return "";
    const txt = String(tpl == null ? "Ashen {name}" : tpl).split("{name}").join(n);
    const esc = function (x) { return String(x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
    return '<div class="small muted le-ashenof" data-ashen-of="' + esc(n) + '">' + esc(txt) + "</div>";
  }
  /* r379 N-MaelGuaranteedUnique (Scott Dec 28 2026, t2357u). Config: data/power.json drops.maelGuaranteedUnique. */
  function maelCfg() { return ((((root.ASHBOUND_DATA || {}).power || {}).drops || {}).maelGuaranteedUnique) || null; }
  function isMaelReward(m, st) {
    var c = maelCfg();
    if (!c || !m || m.rank !== "boss" || !st || !st.player || !st.player.progress) return false;
    var diff = st.player.progress.difficulty;
    var dm = ((((root.ASHBOUND_DATA.power || {}).drops || {}).difficulty || {})[diff]) || {};
    if (diff !== c.difficulty || diff !== "whiteash" || dm.maelGuaranteedMythical === false) return false;
    var ids = c.bossIds || [];
    return ids.indexOf(m.defId) >= 0 || (!m.defId && ids.indexOf(m.bossId) >= 0);
  }
  function maelPool(st, lvl) {
    var c = maelCfg(), out = { classSpecific: [], general: [] };
    /* r391 N-RegularMythicalReward (Scott t2382u, Dec 28): Mael's White Ash guarantee is a regular (non-Ashen) Mythical
       unique from the same per-class reward pool as the Rift guardian, minus rift-only uniques. */
    var rc = (((root.ASHBOUND_DATA || {}).lootPick || {}).mythicalReward) || null;
    if (c && c.regularMythical !== false && rc && rc.enabled !== false && root.ABLootPick && ABLootPick.mythicalRewardPool) {
      var cls0 = st && st.player && st.player.classId;
      out.classSpecific = ABLootPick.mythicalRewardPool(cls0, false);
      return out;
    }
    var p = st && st.player;
    if (!c || !p) return out;
    var cls = p.classId, pool = (c.pools || {})[cls];
    if (!pool) return out;
    var defs = {}, bases = {};
    ((root.ASHBOUND_DATA || {}).uniques || []).forEach(function (u) { if (u) defs[u.id] = u; });
    ((root.ASHBOUND_DATA || {}).itemBases || []).forEach(function (b) { if (b) bases[b.id] = b; });
    var seen = {};
    ["classSpecific", "general"].forEach(function (group) {
      (pool[group] || []).forEach(function (id) {
        var u = defs[id];
        if (!u || seen[id] || !bases[u.baseId]) return;
        var orig = u.ashenOf && defs[u.ashenOf];
        if (!isAshen(u) || u.tier !== c.tier || u.disabled || u.noDrop || (root.ABLootPick && root.ABLootPick.gearDisabled && root.ABLootPick.gearDisabled(u))) return;
        if (u.classWeapon || u.riftOnly || (orig && (orig.classWeapon || orig.riftOnly))) return;
        if (root.ABTtpc && root.ABTtpc.poolBlock && root.ABTtpc.poolBlock(u)) return;
        if (u.classId && u.classId !== cls) return;
        if (Array.isArray(u.classes) && u.classes.length && u.classes.indexOf(cls) < 0) return;
        var b = bases[u.baseId];
        if (b.classId && b.classId !== cls) return;
        if ((u.qlvl || 0) > lvl) return;
        seen[id] = true;
        out[group].push(u);
      });
    });
    return out;
  }
  function maelUnique(m, rng, make) {
    var st = root.ASHBOUND && root.ASHBOUND.state, c = maelCfg();
    if (!isMaelReward(m, st)) return null;
    rng = rng || Math.random;
    var lvl = Math.max(c.minLevel, m.mlvl || c.defaultLevel);
    var pool = maelPool(st, lvl), p = st.player;
    var first = rng() < c.classSpecificChance ? "classSpecific" : "general";
    var list = pool[first].length ? pool[first] : pool[first === "general" ? "classSpecific" : "general"];
    if (!list.length) return null;
    var regular = !!(c.regularMythical !== false && ((((root.ASHBOUND_DATA || {}).lootPick || {}).mythicalReward) || {}).enabled !== false && root.ABLootPick && ABLootPick.pickMythicalReward);
    var pick;
    if (regular) {
      /* same strong duplicate protection as the Rift reward */
      pick = ABLootPick.pickMythicalReward(p.classId, false, rng, p) || list[Math.floor(rng() * list.length)];
    } else {
    var found = p.uniquesFound || {}, total = 0;
    var weights = list.map(function (u) { var w = found[u.id] ? c.dupeWeight : 1; total += w; return w; });
    var r = rng() * total, pick = list[list.length - 1];
    for (var i = 0; i < list.length; i++) { r -= weights[i]; if (r < 0) { pick = list[i]; break; } }
    }
    var it = make(pick.id, lvl);
    if (regular && it && it.tier !== "mythical" && !it.ashen && root.ABForge && ABForge.famApplyRank) {
      try { ABForge.famApplyRank(it, "mythical", null, rng, { drop: true, rewardFill: true }); it.rewardMythical = true; } catch (x) {}
    }
    if (!it) return null;
    if (regular && root.ABElemConv && ABElemConv.rollReward) ABElemConv.rollReward(it, p.classId, rng);
    if (root.ABLootPick && root.ABLootPick.on() && root.ABLootPick.noteFound) root.ABLootPick.noteFound(pick, p);
    it.forClass = p.classId || null;
    it.maelGuaranteed = true;
    return it;
  }
  function keepMaelReward(it) {
    var c = maelCfg();
    return !!(c && c.preserveGuaranteed && it && it.maelGuaranteed && it.uniqueId);
  }

  /* r385: only the guaranteed White Ash Rift reward (and Mael's reward) survives Ashen thinning. */
  function keepGuaranteedReward(it) {
    if (keepMaelReward(it)) return true;
    var c = (((root.ASHBOUND_DATA || {}).lootPick || {}).riftGuaranteed) || null;
    return !!(c && c.preserveGuaranteed !== false && it && it.riftGuaranteedMythical && it.uniqueId);
  }

  root.ABAshen = {
    keepGuaranteedReward: keepGuaranteedReward,
    isMaelReward: isMaelReward,
    maelPool: maelPool,
    maelUnique: maelUnique,
    keepMaelReward: keepMaelReward,
    originName: originName,
    originLine: originLine,
    merge: merge,
    canDrop: canDrop,
    isAshen: isAshen,
    originals: originals,
    ashenOnly: ashenOnly,
    inLateZone: function (w) { return inLateZone(w || world(), rulesOf()); },
    rules: function () { return rulesOf(); },
    mergeSlotUniques: mergeSlotUniques
  };
})(typeof window !== "undefined" ? window : globalThis);
