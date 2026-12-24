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
    if ((mlvl || 0) < min) return false;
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
  root.ABAshen = {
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
