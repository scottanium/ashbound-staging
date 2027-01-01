// Phase A craft/rarity helpers. Combat, AI, and render do not import this.
// Looks up ASHBOUND_DATA at call time (data may still be loading when this file parses).
(function (root) {
  function gearIds() {
    const list = ranks();
    return list.length ? list.map((r) => r.id) : ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"];
  }

  function currencyIds() {
    const table = data().rarityTable || {};
    const list = table.currency;
    if (Array.isArray(list) && list.length) return list;
    return ["rune", "gem", "potion", "gold", "lens"];
  }

  function data() {
    return root.ASHBOUND_DATA || root.ABDATA || {};
  }

  function ranks() {
    const table = data().rarityTable || data().rarityRanks;
    if (table && Array.isArray(table.ranks)) return table.ranks;
    if (Array.isArray(table)) return table;
    return [];
  }

  function strings() {
    const table = data().rarityTable;
    return (table && table.strings) || {};
  }

  function rarityDef(id) {
    if (!id) return null;
    const list = ranks();
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function affixCount(id) {
    const def = rarityDef(id);
    return def && def.affixCount != null ? def.affixCount : 0;
  }

  function isUnique(item) {
    return !!(item && (item.uniqueId || item.rarity === "unique"));
  }

  function isSet(item) {
    return !!(item && (item.setId || item.setItemId || item.rarity === "set"));
  }

  function isCurrency(item) {
    const ids = currencyIds();
    return !!(item && item.rarity && ids.indexOf(item.rarity) >= 0);
  }

  function uniqueDef(id) {
    const list = data().uniques || [];
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function setItemDef(id) {
    const list = data().setItems || [];
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function baseRarityFor(item) {
    if (!item || isCurrency(item) || item.charm) return null;
    if (item.uniqueId) {
      const def = uniqueDef(item.uniqueId);
      return (def && def.baseRarity) || "epic";
    }
    if (item.setItemId || item.setId) {
      const def = setItemDef(item.setItemId);
      if (def && def.baseRarity) return def.baseRarity;
      const bonuses = data().setBonuses || {};
      const setDef = item.setId && bonuses[item.setId];
      return (setDef && setDef.baseRarity) || "epic";
    }
    if (item.rarity === "unique") return "epic";
    if (item.rarity === "set") return "epic";
    if (gearIds().indexOf(item.rarity) >= 0) return item.rarity;
    return null;
  }

  function displayId(item) {
    if (!item) return "common";
    if (isCurrency(item)) return item.rarity;
    if (item.tier && rarityDef(item.tier)) return item.tier;
    const floor = baseRarityFor(item);
    if (floor && (isUnique(item) || isSet(item))) return floor;
    if (gearIds().indexOf(item.rarity) >= 0) return item.rarity;
    return "common";
  }

  function format(template, vars) {
    return String(template || "").replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? vars[k] : ""));
  }

  function rankLabel(item) {
    const id = displayId(item);
    const def = rarityDef(id);
    if (!def) return "";
    const s = strings();
    return format(s.rankLabel || "Rank {n} {name}", { n: def.rank, name: def.name });
  }

  function floorLabel(item) {
    var ib = ((root.ASHBOUND_DATA || {}).ui || {}).itemBox || {};
    if (ib.showFloor === false) return "";
    if (!isUnique(item) && !isSet(item)) return "";
    const floor = baseRarityFor(item);
    const def = rarityDef(floor);
    if (!def) return "";
    const s = strings();
    return format(s.floorLabel || "Floor: {name}", { name: def.name });
  }

  function kindLabel(item) {
    const s = strings();
    if (isUnique(item)) return s.uniqueKind || "Unique";
    if (isSet(item)) return s.setKind || "Set";
    return "";
  }

  function color(itemOrId) {
    const id = typeof itemOrId === "string" ? itemOrId : displayId(itemOrId);
    const def = rarityDef(id);
    if (def && def.color) return def.color;
    if (itemOrId && typeof itemOrId === "object" && itemOrId.rarity) {
      const cur = rarityDef(itemOrId.rarity);
      if (cur && cur.color) return cur.color;
    }
    return "#e6dece";
  }

  function outline(itemOrId) {
    const id = typeof itemOrId === "string" ? itemOrId : displayId(itemOrId);
    const def = rarityDef(id);
    if (def) return def.outline || def.border || def.color || "#e6dece";
    return color(itemOrId);
  }

  function families() {
    const table = data().rarityTable || {};
    return table.families || {};
  }

  function family(item) {
    if (isUnique(item)) return "unique";
    if (isSet(item)) return "set";
    return "normal";
  }

  function familyDef(itemOrId) {
    const id = typeof itemOrId === "string" ? itemOrId : family(itemOrId);
    const bag = families();
    return bag[id] || bag.normal || null;
  }

  function cssClass(item) {
    if (!item) return "rar-common";
    if (isCurrency(item)) return "rar-" + item.rarity;
    const id = displayId(item);
    let cls = "rar-" + (rarityDef(id) ? id : (item.rarity || "common"));
    if (isSet(item)) cls += " family-set";
    else if (isUnique(item)) cls += " family-unique";
    return cls;
  }


  function nameColor(item) {
    if (!item) return "#e6dece";
    if (isSet(item)) {
      const fam = families().set || {};
      if (fam.color) return fam.color;
    }
    const col = color(item);
    if (col) return col;
    const tokens = (data().rarityTable || {}).cssTokens || {};
    const rar = item.rarity;
    if (rar && tokens[rar] && tokens[rar].color) return tokens[rar].color;
    return "#e6dece";
  }

  function legacyColorMap() {
    const out = { common: "#e6dece", magic: "#8fd3ff", rare: "#f0d56a", set: "#63c56d", unique: "#ff9a3c", rune: "#ff8a4a", gem: "#7dcea0", potion: "#f4ecdf", gold: "#f0d56a" };
    const table = data().rarityTable || {};
    const ranks = table.ranks || [];
    for (let i = 0; i < ranks.length; i++) {
      const r = ranks[i];
      if (r && r.id && r.color) out[r.id] = r.color;
    }
    const tokens = table.cssTokens || {};
    const keys = Object.keys(tokens);
    for (let i = 0; i < keys.length; i++) {
      const tok = tokens[keys[i]];
      if (tok && tok.color) out[keys[i]] = tok.color;
    }
    const setFam = (table.families || {}).set;
    if (setFam && setFam.color) out.set = setFam.color;
    // Unique names use the item's rank, not a family gold. Keep a rank-neutral
    // fallback only for code that still keys on rarity==="unique".
    const epic = rarityDef("epic");
    if (epic && epic.color) out.unique = epic.color;
    return out;
  }

  function rarityCss() {
    const table = data().rarityTable || {};
    const ranks = table.ranks || [];
    const vars = [];
    const rules = [];
    const fams = table.families || {};
    for (let i = 0; i < ranks.length; i++) {
      const r = ranks[i];
      const id = r.id;
      const col = r.color || "#e6dece";
      const border = r.outline || r.border || col;
      const bg = r.bg || "transparent";
      const out = r.outline || "";
      vars.push("--" + id + ":" + col);
      if (out) vars.push("--" + id + "-outline:" + out);
      rules.push(".rar-" + id + "{color:var(--" + id + ")}");
      let extra = "";
      if (out && out.toLowerCase() !== col.toLowerCase()) {
        extra = "box-shadow:0 0 8px " + out + ";";
        rules.push(".rar-" + id + "{text-shadow:0 0 6px " + out + "}");
      }
      if (id === "elite") rules.push(".rar-elite{text-shadow:0 1px 0 #000,0 0 3px #000,0 0 6px rgba(0,0,0,.85)}");
      rules.push(".gitem.rar-" + id + ",.slot.has-item.rar-" + id + "{color:" + col + ";border-color:" + border + ";background:" + bg + ";" + extra + "}");
      rules.push(".shop-row .rar-" + id + ",.detail-name.rar-" + id + " strong,.gitem.rar-" + id + " .iname{color:" + col + "}");
    }
    const famKeys = ["unique", "set", "normal"];
    for (let f = 0; f < famKeys.length; f++) {
      const key = famKeys[f];
      const fam = fams[key] || {};
      if (fam.color) vars.push("--family-" + key + ":" + fam.color);
      const cls = fam.className || (key === "normal" ? "" : "family-" + key);
      if (!cls) {
        rules.push(".gitem,.slot.has-item,.shop-ico,.detail-ico{border-style:" + (fam.borderStyle || "solid") + ";border-width:" + (fam.borderWidth || "1px") + "}");
        continue;
      }
      const col = fam.color || "#e6dece";
      const style = fam.borderStyle || "double";
      const width = fam.borderWidth || "3px";
      const sel = ".gitem." + cls + ",.slot.has-item." + cls + ",.shop-ico." + cls + ",.detail-ico." + cls + ",.flask." + cls;
      rules.push(sel + "{border-style:" + style + ";border-width:" + width + "}");
      rules.push(".family-badge-" + key + "{color:" + col + "}");
      if (key === "set") {
        // Set item NAMES stay family green (specificity beats .gitem.rar-* .iname).
        // Frames still use the rank border.
        rules.push(".gitem." + cls + " .iname,.slot." + cls + " .iname,.shop-row ." + cls + ",.detail-name." + cls + " strong,.item-kind-" + key + "{color:" + col + "}");
      } else {
        // Unique family gold is for the U badge and the word "Unique" only.
        // Item names, tooltip headers, shop names, and pips follow the rank color.
        rules.push(".item-kind-" + key + "{color:" + col + "}");
      }
    }
    rules.push(".family-badge{position:absolute;top:1px;right:1px;z-index:2;min-width:11px;height:12px;padding:0 2px;font:700 9px/12px var(--sans);text-align:center;border-radius:2px;background:rgba(12,8,6,.82);pointer-events:none}");
    rules.push(".gitem.family-unique .iname,.gitem.family-set .iname{display:block}");
    const tokens = table.cssTokens || {};
    const tokKeys = Object.keys(tokens);
    for (let i = 0; i < tokKeys.length; i++) {
      const key = tokKeys[i];
      const tok = tokens[key] || {};
      const col = tok.color || "#e6dece";
      const border = tok.border || col;
      const bg = tok.bg || "transparent";
      vars.push("--" + key + ":" + col);
      rules.push(".rar-" + key + "{color:var(--" + key + ")}");
      rules.push(".gitem.rar-" + key + ",.slot.has-item.rar-" + key + "{color:" + col + ";border-color:" + border + ";background:" + bg + "}");
    }
    rules.push(".family-set:not(.gitem):not(.slot):not(.shop-ico):not(.detail-ico),.rar-set{color:var(--set)}");
    return ":root{" + vars.join(";") + "}\n" + rules.join("\n");
  }

  function pip(item) {
    if (!item || isCurrency(item) || item.charm) return null;
    const def = rarityDef(displayId(item));
    if (!def) return null;
    return {
      letter: String(def.letter || def.rank),
      shape: def.pip || "circle",
      title: rankLabel(item),
      color: def.color
    };
  }

  function goldMul(item) {
    const table = data().rarityTable;
    const def = rarityDef(displayId(item));
    if (def && def.goldMul != null) return def.goldMul;
    const legacy = (table && table.legacyGold) || {};
    if (item && legacy[item.rarity] != null) return legacy[item.rarity];
    return 1;
  }

  function isAshen(item) {
    if (!item) return false;
    if (root.ABAshen && ABAshen.isAshen) return !!ABAshen.isAshen(item);
    if (item.ashen) return true;
    const id = item.uniqueId || item.id || "";
    return typeof id === "string" && id.indexOf("ashen_") === 0;
  }

  function mythicRefusal() {
    return "Only Ashen (level 50) uniques can become Mythical.";
  }

  function isStagingStore() {
    const C = root.ASHBOUND_CONFIG || {};
    return C.STAGING === true;
  }

  // Non-Ashen uniques and set pieces cap at Fabled. Normal (non-unique, non-set)
  // items may still be Mythical. Only Ashen L50 uniques can reach Mythical.
  function tierCap(item) {
    if (isAshen(item)) return "mythical";
    // v87f (Scott t853u): a unique or set piece ranked up at the Forge may climb to Mythical (js/ab-forge.js rankUpFamily).
    if ((isUnique(item) || isSet(item)) && item.forgeRank) return "mythical";
    if (isUnique(item) || isSet(item)) return "fabled";
    return "mythical";
  }

  function rankOf(id) {
    const def = rarityDef(id);
    return def && def.rank != null ? def.rank : 0;
  }

  function canSetTier(item, tier) {
    if (!item) return { ok: false, reason: "Pick an item first." };
    const cap = tierCap(item);
    if (rankOf(tier) > rankOf(cap)) {
      return { ok: false, reason: mythicRefusal(), cap: cap };
    }
    return { ok: true, cap: cap };
  }

  function setTier(item, tier, opts) {
    opts = opts || {};
    const check = canSetTier(item, tier);
    if (!check.ok) return check;
    item.tier = tier;
    if (opts.scale !== false && isUnique(item)) scaleUnique(item);
    return { ok: true, item: item, tier: item.tier };
  }

  function enforceTierCap(item) {
    if (!item || isCurrency(item) || item.charm) return item;
    const cap = tierCap(item);
    const cur = item.tier && rarityDef(item.tier) ? item.tier : null;
    if (cur && rankOf(cur) > rankOf(cap)) item.tier = cap;
    return item;
  }

  function stampTier(item) {
    if (!item || isCurrency(item) || item.charm) return item;
    if (isUnique(item) || isSet(item)) {
      const floor = baseRarityFor(item) || "epic";
      const cur = item.tier && rarityDef(item.tier) ? item.tier : null;
      const curRank = cur && rarityDef(cur) ? (rarityDef(cur).rank || 0) : 0;
      const floorRank = rarityDef(floor) ? (rarityDef(floor).rank || 0) : 0;
      /* TTPC-317 N-QuestRewardBypassesNormalRarityCap (Scott t2227u): a unique / set piece the difficulty ceiling capped
         (item.diffCapped, e.g. the Act 1 Normal Senn's Measure quest reward capped to Elite) is never lifted back to its
         Epic floor by this load-time stamp. */
      const capped = !!(item.diffCapped || item.curveCapped) && !!cur;
      if ((!cur || curRank < floorRank) && !capped) item.tier = floor;
    } else if (gearIds().indexOf(item.rarity) >= 0) item.tier = item.rarity;
    return item;
  }


  function uniqueStatMul(item) {
    if (root.ABEffects && ABEffects.statMul) return ABEffects.statMul(item);
    return 1;
  }

  function scaleUnique(item) {
    if (!item || !isUnique(item)) return item;
    const def = item.uniqueId ? uniqueDef(item.uniqueId) : null;
    if (!def || !def.mods) return item;
    const mul = uniqueStatMul(item);
    // v84o: this copy's rolled stats (item.uniqueRoll, js/ab-uroll.js) over def.mods; old items have no rolls and keep def.mods
    const baseMods = applyLineFloor(item, root.ABURoll ? ABURoll.base(item, def.mods) : def.mods);
    if (root.ABEffects && ABEffects.scaleMods) item.fixedMods = ABEffects.scaleMods(baseMods, mul);
    else item.fixedMods = baseMods;
    item.uniqueStatMul = mul;
    if (item.damageSwaps && root.ABForge && ABForge.restoreDamageSwaps) ABForge.restoreDamageSwaps(item, "fixed");
    if (def.effect && !item.effect) item.effect = def.effect;
    if (def.capstone && !item.capstone) item.capstone = def.capstone;
    return item;
  }

  // v87f: a Forge rank-up stores per-stat floor multipliers (item.lineFloor, js/ab-forge.js) so each fixed line reaches the
  // new rank's floor at the item's level. Old items have none and are unchanged. Never lowers a number.
  // v95i: forged uniques and set pieces gain +8% fixed stats for each rank above their drop rank.
  const RANK447 = ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"];
  function rankSteps447(item) {
    if (!item || (!isUnique(item) && !isSet(item))) return 0;
    const cur = RANK447.indexOf(displayId(item));
    if (cur < 0) return 0;
    let steps = 0;
    if (item.forgeRank) {
      const from = RANK447.indexOf(item.forgeRank.from);
      if (from >= 0) steps = Math.max(0, cur - from);
      else steps = Math.max(0, +item.forgeRank.n || (item.forgeRank.drop ? 1 : 0));
    }
    // Ashen twins match an original forged all the way from Rare to the same rank.
    if (isAshen(item)) steps = Math.max(steps, cur - RANK447.indexOf("rare"), 0);
    return steps;
  }
  function rankBoost447(x, steps) {
    const pct = (((root.ASHBOUND_DATA || {}).power || {}).crafting || {}).rankUpFamily || {};
    const per = pct.fixedStepPct == null ? 8 : +pct.fixedStepPct;
    if (typeof x !== "number" || !(x > 0) || !(steps > 0) || !(per > 0)) return x;
    const y = x * (1 + per * steps / 100);
    // Keep small increases visible, including low-level items.
    let out = Number.isInteger(x) && x >= 20 ? Math.round(y) : Math.round(y * 10) / 10;
    if (out <= x) out = Math.round((x + .1 * steps) * 10) / 10;
    return out;
  }
  function rankFixed447(item, mods) {
    const steps = rankSteps447(item);
    if (!mods || !steps) return mods;
    const out = {};
    for (const k of Object.keys(mods)) {
      const v = mods[k];
      if (k === "skills" || k === "treeSkills" || k === "allSkills") out[k] = v;
      else if (Array.isArray(v)) out[k] = v.map(x => rankBoost447(x, steps));
      else out[k] = rankBoost447(v, steps);
    }
    return out;
  }
  function applyLineFloor(item, mods) {
    return rankFixed447(item, applyLineFloorBase(item, mods));
  }
  function applyLineFloorBase(item, mods) {
    const f = (item && item.lineFloor) || {};
    const def = item && item.uniqueId ? uniqueDef(item.uniqueId) : null;
    const lt = def && def.lineTrim;
    if ((!item || !item.lineFloor || !mods) && !(lt && mods)) return mods;
    const out = {};
    for (const k of Object.keys(mods)) {
      const v = mods[k], m = f[k];
      if (lt && lt[k] > 0 && k !== "skills" && k !== "treeSkills" && k !== "allSkills") {
        /* r367: item-specific trim after the line floor, so the floor does not lift the line back up. Fixed lines only; sockets are separate. */
        const fl = m > 1 ? m : 1;
        const lift = function (x) { return m > 1 ? (Math.round(x) === x ? Math.round(x * fl) : Math.round(x * fl * 10) / 10) : x; };
        const cut = function (x) { return typeof x === "number" ? Math.round(lift(x) * lt[k] * 10) / 10 : x; };
        out[k] = Array.isArray(v) ? v.map(cut) : cut(v);
        continue;
      }
      if (!(m > 1) || k === "skills" || k === "treeSkills" || k === "allSkills") { out[k] = v; continue; }
      const r = function (x) { return Math.round(x) === x ? Math.round(x * m) : Math.round(x * m * 10) / 10; };
      if (Array.isArray(v)) out[k] = v.map(function (x) { return typeof x === "number" ? r(x) : x; });
      else if (typeof v === "number") out[k] = r(v);
      else out[k] = v;
    }
    return out;
  }

  function migrateItem(item) {
    if (!item) return item;
    if (isCurrency(item) || item.charm) return item;
    if (isUnique(item) && isSet(item)) {
      delete item.setId;
      delete item.setItemId;
      if (item.rarity === "set") item.rarity = "unique";
      const def = item.uniqueId ? uniqueDef(item.uniqueId) : null;
      if (def) {
        if (def.name) item.name = def.name;
        if (def.mods) item.fixedMods = def.mods;
        if (def.flavor != null) item.flavor = def.flavor;
      }
    }
    /* r451 (Scott t2531u): migrate saved Dusk Knives off old crit/ED assassin mods onto poison tank mods. */
    if (isUnique(item) && item.uniqueId === "dusk_knife" && item.fixedMods && (item.fixedMods.enhancedDamage != null || item.fixedMods.critChance != null) && item.fixedMods.poisonDamagePercent == null) {
      const def = uniqueDef("dusk_knife");
      if (def && def.mods) {
        item.fixedMods = JSON.parse(JSON.stringify(def.mods));
        item.elemTheme = "poison"; item.lockedFlatElem = "poison"; item.elemLocked = true; item.elemFrom = "poison";
        if (item.damageSwaps) delete item.damageSwaps;
      }
    }
    /* r458 (Scott t2531u): same load-time correction as Dusk Knife, keeping this copy's rolls, Forge lifts and rolled affixes. */
    {
      const p458 = isUnique(item) ? item.uniqueId : isSet(item) ? item.setItemId : null;
      const changed458 = ["briar_tooth", "ashen_briar_tooth", "orchard_knife", "ashen_orchard_knife", "rowmother", "gallbriar_dirk", "ashen_gallbriar_dirk"];
      const isSet458 = !isUnique(item) && isSet(item) && p458 === "briar_fang";
      const needle458 = isUnique(item) && (p458 === "needle_wrap" || p458 === "ashen_needle_wrap");
      const changed458Item = (isUnique(item) && changed458.indexOf(p458) >= 0) || isSet458;
      if ((changed458Item || needle458 || (isUnique(item) && p458 === "dusk_knife")) && item.fixedMods) {
        const def458 = isSet458 ? setItemDef(p458) : uniqueDef(p458);
        const fm = item.fixedMods;
        const duskLegacy = p458 === "dusk_knife" && fm.poisonDamagePercent == null && typeof fm.elementalDamagePercent === "number";
        const old458 = changed458Item && (fm.enhancedDamage != null || fm.critChance != null || fm.critDamage != null);
        if (def458 && def458.mods && (old458 || duskLegacy)) {
          const from = duskLegacy ? "elementalDamagePercent" : "enhancedDamage";
          const to = "poisonDamagePercent";
          const clone = function (v) { return JSON.parse(JSON.stringify(v)); };
          const transfer = function (bag, fallback) {
            if (!bag || typeof bag !== "object") return;
            const out = {};
            let placed = false;
            let source = bag[from];
            if (source == null) for (const k of ["critChance", "critDamage"]) if (!duskLegacy && bag[k] != null) { source = fallback; break; }
            for (const k of Object.keys(bag)) {
              const dead = k === from || (!duskLegacy && (k === "critChance" || k === "critDamage"));
              if (dead) {
                if (!placed) {
                  placed = true;
                  if (bag[to] != null) out[to] = bag[to];
                  else if (source != null) out[to] = clone(source);
                }
              } else if (k === to && placed) {
                out[to] = bag[k];
              } else out[k] = bag[k];
            }
            for (const k of Object.keys(bag)) delete bag[k];
            Object.assign(bag, out);
          };
          if (!isSet458 && !duskLegacy) {
            if (item.uniqueRoll) {
              transfer(item.uniqueRoll, def458.mods.poisonDamagePercent);
            }
            transfer(item.lineFloor);
            item.fixedMods = clone(def458.mods);
            scaleUnique(item);
          } else {
            transfer(item.fixedMods, isSet458 ? def458.mods.poisonDamagePercent : def458.mods.poisonDamagePercent);
            transfer(item.uniqueRoll, def458.mods.poisonDamagePercent);
            transfer(item.lineFloor);
          }
        }
        if (def458 && item.poisonFitV !== 1) {
          item.elemTheme = "poison"; item.elemLocked = true; item.elemFrom = "poison";
          if (def458.lockedFlatElem === "poison" || (def458.mods && def458.mods.poisonDamage != null)) {
            item.lockedFlatElem = "poison";
            /* Fixed themed poison returns to poison; player-rolled affixes and their swaps stay as chosen. */
            const swaps = item.damageSwaps && Array.isArray(item.damageSwaps.fixed) ? item.damageSwaps.fixed : null;
            if (swaps) {
              const removed = swaps.filter(function (r) { return r && r.sourceKey === "poisonDamage"; });
              removed.forEach(function (r) {
                if (r.currentKey !== "poisonDamage") delete item.fixedMods[r.currentKey];
                item.fixedMods.poisonDamage = JSON.parse(JSON.stringify(r.source || def458.mods.poisonDamage));
              });
              if (removed.length) {
                item.damageSwaps.fixed = swaps.filter(function (r) { return !r || r.sourceKey !== "poisonDamage"; });
                if (!item.damageSwaps.fixed.length) delete item.damageSwaps.fixed;
                if (!Object.keys(item.damageSwaps).length) delete item.damageSwaps;
                if (isUnique(item)) scaleUnique(item);
              }
            }
            if (item.fixedMods.poisonDamage == null) {
              let oldElem = null;
              for (const k of ["fireDamage", "coldDamage", "lightningDamage", "physicalDamage"]) if (item.fixedMods[k] != null) { oldElem = k; break; }
              if (oldElem) {
                delete item.fixedMods[oldElem];
                item.fixedMods.poisonDamage = JSON.parse(JSON.stringify(def458.mods.poisonDamage));
                if (isUnique(item)) scaleUnique(item);
              }
            }
          }
          item.poisonFitV = 1;
        }
      }
    }
    if (item.enchantLevel == null) item.enchantLevel = 0;
    if (item.itemLevel == null) item.itemLevel = 0;
    if (item.consumeLevel == null) item.consumeLevel = 0;
    if (item.consumeXp == null) item.consumeXp = 0;
    if (item.dormant == null) item.dormant = false;
    // v84o: Ashen uniques got their own names (Koto); saved copies take the current def name
    if (isAshen(item) && item.uniqueId) { const ad = uniqueDef(item.uniqueId); if (ad && ad.name && item.name !== ad.name) item.name = ad.name; }
    stampTier(item);
    if (isStagingStore() && (isUnique(item) || isSet(item)) && !isAshen(item) && !item.forgeRank && item.tier === "mythical") {
      item.tier = "fabled";
    }
    /* v90t (Scott): a saved class weapon below Mythical or not at item level 80 becomes the max base, level 80 Mythical (js/ab-ttpc.js lockClassWeapon). No SAVE_VERSION bump. */
    if (root.ABTtpc && ABTtpc.lockClassWeapon) ABTtpc.lockClassWeapon(item);
    /* v89f (Scott): a class weapon has ONLY its own fixed stat list. Random affixes an older save picked up (Kiln's Due with cold damage) are taken off on load; the fixed lines keep their rolls. */
    if (isUnique(item) && root.ABLeFilter && ABLeFilter.isClassWeapon && ABLeFilter.isClassWeapon(item)) { item.classWeapon = true; if (Array.isArray(item.affixes) && item.affixes.length) item.affixes = []; }
    if (isUnique(item) && root.ABForge && ABForge.ashenFill) { let sd = 0; const u = String(item.uid || item.uniqueId || "a"); for (let i = 0; i < u.length; i++) sd = (sd * 31 + u.charCodeAt(i)) >>> 0; sd = (sd % 2147483646) + 1; ABForge.ashenFill(item, function () { sd = (sd * 16807) % 2147483647; return sd / 2147483647; }); if (ABForge.capstoneLoad) ABForge.capstoneLoad(item, function () { sd = (sd * 16807) % 2147483647; return sd / 2147483647; }); } // v87h Scott t862u: saved Ashen uniques get the Ashen fill on load (seeded by uid; never lowers)
    if (isUnique(item) && root.ABForge && ABForge.liftLines) ABForge.liftLines(item);
    if (isSet(item) && root.ABForge && ABForge.setLift) ABForge.setLift(item); // v88a: set pieces get the line lift at setLift.mul on load (never lowers) // v87h: weak-line lift for saved uniques (never lowers; data/power.json crafting.uniqueDrops.lineLift)
    if (isUnique(item)) scaleUnique(item);
    if (isSet(item) && !isUnique(item) && item.forgeRank && root.ABForge && ABForge.famBaseMods) {
      const base = ABForge.famBaseMods(item);
      if (base) {
        item.fixedMods = applyLineFloor(item, base);
        if (root.ABForge.restoreDamageSwaps) ABForge.restoreDamageSwaps(item, "fixed");
        if (isConsumePiece(item)) scaleUnique(item);
      }
    }
    if (item.damageSwaps && root.ABForge && ABForge.restoreDamageSwaps) ABForge.restoreDamageSwaps(item);
    const cap = affixCount(item.tier || displayId(item));
    const n = (item.affixes && item.affixes.length) || 0;
    if (!isUnique(item) && !isSet(item) && n > cap) item.legacyAffixes = true;
    return item;
  }

  function walkItems(list, fn) {
    if (!list) return;
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) fn(list[i]);
      return;
    }
    const keys = Object.keys(list);
    for (let i = 0; i < keys.length; i++) fn(list[keys[i]]);
  }

  function migrateAllItems(player, world) {
    if (player) {
      walkItems(player.inventory && player.inventory.items, migrateItem);
      walkItems(player.stash && player.stash.items, migrateItem);
      walkItems(player.cube && player.cube.items, migrateItem);
      walkItems(player.equipment, migrateItem);
      walkItems(player.belt, migrateItem);
      if (player.hireling && player.hireling.equipment) walkItems(player.hireling.equipment, migrateItem);
      if (player.companions) {
        for (let i = 0; i < player.companions.length; i++) {
          const c = player.companions[i];
          if (c && c.equipment) walkItems(c.equipment, migrateItem);
        }
      }
    }
    if (world && world.loots) walkItems(world.loots, migrateItem);
  }

  function migrateSave(dto) {
    if (!dto) return dto;
    if (dto.player) ensurePlayer(dto.player);
    migrateAllItems(dto.player, dto.world);
    if (dto.player && dto.player.consume) migrateItem(dto.player.consume);
    dto.v = 5;
    return dto;
  }

  function migrateShared(bag) {
    if (!bag) return bag;
    walkItems(bag.items, migrateItem);
    bag.v = 5;
    return bag;
  }


  function consumeCfg() {
    return data().consume || {};
  }

  function milestones() {
    return data().milestones || data().milestoneCurve || {};
  }

  function setTable() {
    return data().setDefs || data().sets || {};
  }

  function setDef(id) {
    if (!id) return null;
    const table = setTable();
    if (table && table.sets && table.sets[id]) return table.sets[id];
    const bonuses = data().setBonuses || {};
    return bonuses[id] || null;
  }

  function milestoneMul(level) {
    if (root.ABEffects && ABEffects.milestoneMul) return ABEffects.milestoneMul(level);
    const c = milestones();
    const cap = c.consumeCap || 20;
    const pkg = c.package != null ? c.package : 0.5;
    const n = Math.max(0, Math.min(cap, level || 0));
    if (!n) return 1;
    const weights = c.weights || { "5": 1, "10": 1.6, "15": 2.5, "20": 4 };
    const keys = Object.keys(weights).map(Number).sort((a, b) => a - b);
    let total = 0;
    for (let i = 0; i < keys.length; i++) total += weights[String(keys[i])] || 0;
    if (total <= 0) return 1;
    const between = c.betweenShare != null ? c.betweenShare : 0.4;
    let acc = 0;
    let prev = 0;
    for (let k = 0; k < keys.length; k++) {
      const at = keys[k];
      const w = (weights[String(at)] || 0) / total;
      if (n >= at) {
        acc += w;
        prev = at;
        continue;
      }
      const span = at - prev;
      const into = n - prev;
      if (span > 0 && into > 0) acc += w * between * (into / span);
      break;
    }
    return 1 + pkg * acc;
  }

  function majorSlots() {
    const list = consumeCfg().majorSlots;
    return Array.isArray(list) && list.length ? list : ["weapon", "armor", "helm", "offhand"];
  }

  function isMajorSlot(slot) {
    return majorSlots().indexOf(slot) >= 0;
  }

  function matDef(id) {
    const mats = (consumeCfg().materials || {});
    return mats[id] || null;
  }

  function isBoundMat(item) {
    if (!item) return false;
    if (item.bound) return true;
    const def = item.matId ? matDef(item.matId) : null;
    return !!(def && def.bound);
  }

  function makeMat(id, qty) {
    const def = matDef(id);
    if (!def) return null;
    const n = qty == null ? 1 : qty;
    return {
      uid: "mat" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36),
      rarity: def.rarity || "material",
      matId: def.id,
      name: def.name,
      flavor: def.flavor || "",
      bound: !!def.bound,
      amount: n,
      w: def.w || 1,
      h: def.h || 1,
      ilvl: 1,
      identified: true,
      slot: null
    };
  }

  function consumePieceId(setId) {
    const def = setDef(setId);
    return (def && (def.consumePiece || def.consume)) || null;
  }

  function isConsumePiece(item) {
    if (!item) return false;
    const sid = item.setId;
    if (!sid) return false;
    const pid = consumePieceId(sid);
    if (!pid) return false;
    return item.setItemId === pid || item.id === pid || item.uniqueId === pid;
  }

  function itemSlot(item) {
    if (!item) return null;
    if (item.slot) return item.slot;
    const bases = data().itemBases || [];
    const bid = item.baseId;
    for (let i = 0; i < bases.length; i++) if (bases[i].id === bid) return bases[i].slot;
    return null;
  }

  function canConsume(item, player, opts) {
    opts = opts || {};
    if (!item) return { ok: false, reason: "Pick an item first." };
    const slot = itemSlot(item);
    const jewelry = (consumeCfg().jewelrySlots || ["ring", "amulet"]);
    if (jewelry.indexOf(slot) >= 0) return { ok: false, reason: "Jewelry cannot go in the consume slot." };
    if (!isMajorSlot(slot)) return { ok: false, reason: "Only a weapon, chest, helm, or shield can be consumed." };
    const uniqueOk = isUnique(item);
    const setOk = isConsumePiece(item);
    if (!uniqueOk && !setOk) return { ok: false, reason: "Only a unique, or a set's designated consume piece, can go here." };
    if (item.dormant && !opts.awakening) return { ok: false, reason: "That unique is dormant. Awaken it with Wake-Oil first." };
    if (player && player.consume && player.consume.uid && player.consume.uid !== item.uid) {
      return { ok: false, reason: "The consume slot already holds a unique." };
    }
    if (player && remnantOf(player, uniqueKey(item)) && !(player.consume && player.consume.uid === item.uid)) {
      // remnant of this unique is fine if we are putting the same unique back; otherwise block double
    }
    return { ok: true, slot: slot };
  }

  function uniqueKey(item) {
    if (!item) return null;
    return item.uniqueId || (isConsumePiece(item) ? (item.setItemId || item.id) : null) || item.setItemId || null;
  }

  function remnantOf(player, key) {
    if (!player || !key) return null;
    const list = player.remnants || [];
    for (let i = 0; i < list.length; i++) if (list[i] && list[i].uniqueId === key) return list[i];
    return null;
  }

  function remnantList(player) {
    return (player && player.remnants) || [];
  }

  function remnantActive(player, key) {
    if (!player || !key) return false;
    const rec = remnantOf(player, key);
    if (!rec) return false;
    const cur = player.consume;
    if (cur && uniqueKey(cur) === key && !cur.dormant) return false;
    return rec.on !== false;
  }

  const RANK_KEYS = { allSkills: 1, skills: 1, treeSkills: 1, skill: 1, skillRanks: 1 };
  function scaleModBag(mods, mul, skip) {
    if (!mods || mul === 1) return mods ? JSON.parse(JSON.stringify(mods)) : mods;
    const out = {};
    const skipKeys = skip || { skills: 1, treeSkills: 1 };
    /* v94d N-SetBonusZeroAllSkillsFix (Scott t2100u): +skill rank mods are whole ranks. Scaling down (dormant 25%) never turns
       +1 to All Skills into +0: keep at least the printed rank's sign-safe floor of 1 (and never below the printed rank when scaling down). */
    const rankFloor = function (k, v, out) {
      if (!RANK_KEYS[k] || typeof v !== "number" || !(v >= 1) || mul >= 1) return out;
      return Math.max(out, Math.round(v));
    };
    for (const k of Object.keys(mods)) {
      const v = mods[k];
      if (skipKeys[k]) {
        out[k] = typeof v === "object" && v && !Array.isArray(v) ? Object.assign({}, v) : v;
        continue;
      }
      if (typeof v === "number") {
        const s = v * mul;
        if (RANK_KEYS[k]) { out[k] = rankFloor(k, v, Math.round(s)); continue; }
        if (k === "lifePct") { out[k] = Math.round(s * 100) / 100; continue; } /* v93n: % max life keeps 2 decimals (never rounds to 0) */
        out[k] = Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(s) : Math.round(s * 100) / 100;
      } else if (Array.isArray(v)) {
        out[k] = v.map((n) => (typeof n === "number" ? (Math.abs(n - Math.round(n)) < 1e-9 ? Math.round(n * mul) : Math.round(n * mul * 100) / 100) : n));
      } else if (v && typeof v === "object") {
        out[k] = scaleModBag(v, mul, skip);
      } else out[k] = v;
    }
    return out;
  }

  function mergeMods(dst, src) {
    if (!src) return dst;
    dst = dst || {};
    for (const k of Object.keys(src)) {
      const v = src[k];
      if (v && typeof v === "object" && !Array.isArray(v)) dst[k] = mergeMods(dst[k] || {}, v);
      else if (Array.isArray(v)) {
        const cur = Array.isArray(dst[k]) ? dst[k] : [dst[k] || 0, dst[k] || 0];
        dst[k] = [(cur[0] || 0) + (v[0] || 0), (cur[1] || 0) + (v[1] || 0)];
      } else if (typeof v === "number") dst[k] = (dst[k] || 0) + v;
      else if (dst[k] == null) dst[k] = v;
    }
    return dst;
  }

  function uniqueBaseMods(item) {
    if (!item) return {};
    if (item.uniqueId) {
      const def = uniqueDef(item.uniqueId);
      if (def && def.mods) return root.ABURoll ? ABURoll.base(item, def.mods) : def.mods;
    }
    if (item.setItemId) {
      const def = setItemDef(item.setItemId);
      if (def && def.mods) return def.mods;
    }
    return item.fixedMods || item.mods || {};
  }

  function consumePackageMul(item) {
    if (!item) return 1;
    return milestoneMul(item.consumeLevel || 0);
  }

  function isConsumedNow(item, player) {
    return !!(item && player && player.consume && player.consume.uid === item.uid && !item.dormant);
  }

  const _scaleUniqueOrig = scaleUnique;
  function scaleUniqueWithConsume(item, player) {
    if (!item) return item;
    const unique = isUnique(item);
    const piece = isConsumePiece(item);
    if (unique) _scaleUniqueOrig(item);
    else if (piece) {
      const defMods = applyLineFloor(item, uniqueBaseMods(item));
      const mul = uniqueStatMul(item);
      if (root.ABEffects && ABEffects.scaleMods) item.fixedMods = ABEffects.scaleMods(defMods, mul);
      else item.fixedMods = scaleModBag(defMods, mul);
      item.uniqueStatMul = mul;
      if (item.damageSwaps && root.ABForge && ABForge.restoreDamageSwaps) ABForge.restoreDamageSwaps(item, "fixed");
    } else return item;
    const armed = player ? isConsumedNow(item, player) : (item._consumeArmed && !item.dormant);
    if (armed) {
      const cm = consumePackageMul(item);
      if (cm !== 1 && item.fixedMods) {
        item.fixedMods = scaleModBag(item.fixedMods, cm);
        if (item.damageSwaps && root.ABForge && ABForge.consumeDamageSwaps) ABForge.consumeDamageSwaps(item, cm, scaleModBag);
      }
      item.consumeMul = cm;
    } else {
      item.consumeMul = 1;
    }
    return item;
  }

  function setAverageRank(items) {
    const list = (items || []).filter(Boolean);
    if (!list.length) return 5;
    let sum = 0, n = 0;
    for (let i = 0; i < list.length; i++) {
      const id = displayId(list[i]);
      const def = rarityDef(id);
      const rank = def && def.rank != null ? def.rank : 5;
      sum += rank;
      n += 1;
    }
    return n ? sum / n : 5;
  }

  function setRankMul(avgRank) {
    const table = setTable();
    const bag = (table && table.setAverageMuls) || { "5": 1, "6": 1.15, "7": 1.3, "8": 1.5 };
    const r = Math.max(5, Math.min(8, avgRank == null ? 5 : avgRank));
    const lo = Math.floor(r);
    const hi = Math.ceil(r);
    const a = bag[String(lo)] != null ? bag[String(lo)] : 1;
    const b = bag[String(hi)] != null ? bag[String(hi)] : a;
    if (hi === lo) return a;
    return a + (b - a) * (r - lo);
  }

  function sixWornDormantOn() {
    const table = data().rarityTable || {};
    if (table.setSixWornDormant === false) return false;
    return true;
  }

  function setAwakened(setId, player, wornItems) {
    const pid = consumePieceId(setId);
    if (!pid) return false;
    const cur = player && player.consume;
    if (!cur || cur.dormant) return false;
    const key = uniqueKey(cur);
    if (cur.setId !== setId && key !== pid && cur.setItemId !== pid) return false;
    return !cur.dormant && (cur.setId === setId || key === pid || cur.setItemId === pid);
  }

  function wornSetItems(equipment, player) {
    const out = [];
    const seen = {};
    function add(it) {
      if (!it || !it.setId) return;
      const sid = it.setItemId || it.uid || uniqueKey(it);
      const k = it.setId + ":" + sid;
      if (seen[k]) return;
      seen[k] = true;
      out.push(it);
    }
    const eq = equipment || (player && player.equipment) || {};
    const keys = Object.keys(eq);
    for (let i = 0; i < keys.length; i++) add(eq[keys[i]]);
    if (player && player.consume) add(player.consume);
    return out;
  }

  /* v87f (Scott t843u/t844u): set bonuses grow with the worn pieces' item level and rank like any gear (Item Power:
     levelPower x rarity, js/ab-power.js). On when data/sets.json bonusPower.enabled; the old setAverageMuls rank table is then
     replaced by the rarity in Item Power. A piece ranked up at the Forge raises the average rank, so its set bonuses grow. */
  function setBonusPower(worn, averageRank) {
    const bp = (setTable() || {}).bonusPower || {};
    if (!bp.enabled || !root.ABPower || !ABPower.on() || !worn || !worn.length) return null;
    let il = 0; worn.forEach(function (w) { il += (w && w.ilvl) || 1; }); il = Math.round(il / worn.length);
    const list = ranks(); let best = null;
    for (let i = 0; i < list.length; i++) if (list[i].rank != null && list[i].rank <= Math.round(averageRank || 5) && (!best || list[i].rank > best.rank)) best = list[i];
    const forged = worn.some(function (w) { return w && w.forgeRank; });
    const from = forged ? (worn.find(function (w) { return w && w.forgeRank; }).forgeRank.from) : null;
    /* v87h: a set piece whose rank rolled above its set's baseRarity (item.tierRoll) is level-gated here too */
    const rolled = !forged && worn.some(function (w) { return w && w.tierRoll; });
    const rfrom = rolled ? worn.find(function (w) { return w && w.tierRoll; }).tierRoll.from : null;
    return { synth: { rarity: "set", setId: "x", tier: best ? best.id : "epic", ilvl: il, forgeRank: forged ? { from: from } : undefined, tierRoll: rolled ? { from: rfrom } : undefined }, mul: bp.mul == null ? 1 : bp.mul };
  }

  function setsLifePctFull() { const bp = (setTable() || {}).bonusPower || {}; return bp.lifePctFull !== false; }
  function scaleSetBonus(bonus, averageRank, awakened, worn) {
    if (!bonus) return { mods: {}, text: "", active: false };
    const bpCfg = (setTable() || {}).bonusPower || {};
    const dormantMul = (consumeCfg().dormantSetMul != null ? consumeCfg().dormantSetMul : 0.74);
    const awCfg = bpCfg.awakenedMul != null ? bpCfg.awakenedMul
      : (consumeCfg().awakenedSetMul != null ? consumeCfg().awakenedSetMul : (1 / dormantMul));
    const sp = setBonusPower(worn, averageRank);
    if (sp) {
      const awM = awakened ? awCfg : 1;
      /* r336 (Scott t2279u-t2282u): set bonuses are authored at 100% real baseline (bonusPower.mul = 1, awakenedMul = 1.35).
         lifePct never takes any flat bonusPower.mul cut or item-power scale, and scales cleanly with awakenedMul. */
      const lpKeep = (bonus.mods || {}).lifePct;
      const raw = scaleModBag(bonus.mods || {}, awM * sp.mul);
      if (typeof lpKeep === "number" && setsLifePctFull()) raw.lifePct = Math.round(lpKeep * awM * 10) / 10;
      const mods = ABPower.scaleMods(sp.synth, raw) || raw;
      const pm = ABPower.itemMul(sp.synth);
      let text;
      try { text = root.abModLines ? root.abModLines(mods).join(", ") : scaleBonusText(bonus.text || "", awM * pm * sp.mul); } catch (e) { text = scaleBonusText(bonus.text || "", awM * pm * sp.mul); }
      if (awakened && text && text.indexOf("(awakened)") < 0) text = text + " (awakened)";
      return { mods: mods, text: text, mul: awM * pm * sp.mul, rankMul: pm, powerMul: pm, awakened: !!awakened, count: bonus.count };
    }
    const rankMul = setRankMul(averageRank);
    const base = bonus.mods || {};
    const awakenMul = awakened ? awCfg : 1;
    const mods = scaleModBag(base, awakenMul * rankMul);
    if (typeof base.lifePct === "number" && setsLifePctFull()) mods.lifePct = Math.round(base.lifePct * awakenMul * 10) / 10;
    let text = "";
    try { text = root.abModLines ? root.abModLines(mods).join(", ") : (bonus.text || ""); } catch (e) { text = bonus.text || ""; }
    if (!root.abModLines) {
      const textMul = awakenMul * rankMul;
      if (textMul !== 1) text = scaleBonusText(text, textMul);
    }
    if (awakened && text && text.indexOf("(awakened)") < 0) text = text + " (awakened)";
    return { mods: mods, text: text, mul: awakenMul * rankMul, rankMul: rankMul, awakened: !!awakened, count: bonus.count };
  }

  function scaleBonusText(text, mul) {
    if (!text || mul == null || mul === 1) return text || "";
    return String(text).replace(/([+-]?)(\d+)(\s*%)?/g, function (full, sign, num, pct, offset, src) {
      const after = src.slice(offset + full.length);
      if (/^\s*to\s+[A-Z]/.test(after)) return full;
      const v = Math.round(Number(num) * mul);
      return (sign || "") + v + (pct || "");
    });
  }

  function setBonuses(equipment, player, hooks) {
    hooks = hooks || {};
    const items = wornSetItems(equipment, player);
    const counts = {};
    const bySet = {};
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it || !it.setId) continue;
      counts[it.setId] = (counts[it.setId] || 0) + 1;
      (bySet[it.setId] = bySet[it.setId] || []).push(it);
    }
    const detail = [];
    let mods = hooks.zero ? hooks.zero() : {};
    const add = hooks.add || mergeMods;
    const fromMods = hooks.fromMods || function (m) { return m; };
    const ids = Object.keys(counts);
    for (let s = 0; s < ids.length; s++) {
      const sid = ids[s];
      const def = setDef(sid) || (data().setBonuses || {})[sid];
      if (!def) continue;
      const worn = bySet[sid];
      const n = counts[sid];
      const avg = setAverageRank(worn);
      const awakened = setAwakened(sid, player, worn);
      const list = def.bonuses || [];
      /* v87h: an active row reads the rank and item level of its best row.count pieces, so wearing one more (weaker) piece never
         shrinks a bonus you already had (data/sets.json bonusPower.bestPieces; false = average of every worn piece). */
      const bestOn = ((setTable() || {}).bonusPower || {}).bestPieces !== false;
      const rankedWorn = bestOn ? worn.slice().sort(function (x, y) { return (rankOf(displayId(y)) - rankOf(displayId(x))) || (((y && y.ilvl) || 1) - ((x && x.ilvl) || 1)); }) : worn;
      for (let b = 0; b < list.length; b++) {
        const row = list[b];
        const on = n >= (row.count || 0);
        const sub = bestOn && on && row.count ? rankedWorn.slice(0, row.count) : worn;
        const scaled = scaleSetBonus(row, bestOn ? setAverageRank(sub) : avg, awakened && on, sub);
        let text = (row.count || 0) + " pieces: " + (scaled.text || "");
        /* v88k: a set row's effect shows in the text, at live numbers once the row is active (Epic-base numbers before) */
        if (row.effect && root.ABEffects && ABEffects.typeDef) { const td = ABEffects.typeDef(row.effect.type); if (td) { let nums = row.effect; try { const ps = on && ABEffects.setEffectItems ? ABEffects.setEffectItems(player || { equipment: equipment }).find(function (x) { return x.uid === "setfx-" + sid + "-" + row.count; }) : null; const rs = ps && ABEffects.resolved(ps) || (!on && ABEffects.previewSetEffect ? ABEffects.previewSetEffect(player, sid, row.count, worn) : null); if (rs) nums = rs.nums; } catch (e) {} text += (scaled.text ? ", " : "") + (td.name || td.id) + ": " + ABEffects.formatText(td, nums); } }
        detail.push({
          setId: sid,
          name: def.name,
          text: text,
          active: on,
          awakened: !!(awakened && on),
          dormant: on && !awakened,
          count: row.count,
          worn: n,
          mods: scaled.mods
        });
        if (on) {
          if (hooks.add && hooks.fromMods) hooks.add(mods, hooks.fromMods(scaled.mods));
          else mods = mergeMods(mods, scaled.mods);
        }
      }
    }
    return { mods: mods, detail: detail, counts: counts };
  }

  function remnantMods(player) {
    const out = {};
    const list = remnantList(player);
    for (let i = 0; i < list.length; i++) {
      const rec = list[i];
      if (!rec || !remnantActive(player, rec.uniqueId)) continue;
      mergeMods(out, rec.mods || {});
    }
    return out;
  }

  function buildRemnant(item) {
    const key = uniqueKey(item);
    if (!key) return null;
    const mul = consumeCfg().remnantMul != null ? consumeCfg().remnantMul : 0.12;
    const base = uniqueBaseMods(item);
    const rarity = (root.ABEffects && ABEffects.statMul) ? ABEffects.statMul(item) : uniqueStatMul(item);
    // Remnant is a crumb of the *unconsumed* unique lines, never the proc.
    const mods = scaleModBag(base, mul * (rarity || 1), { skills: 1, treeSkills: 1 });
    return {
      uniqueId: key,
      setId: item.setId || null,
      name: item.name || key,
      consumeLevel: item.consumeLevel || 0,
      mods: mods,
      on: true
    };
  }

  function countMat(player, id) {
    let n = 0;
    const grids = [];
    if (player && player.inventory) grids.push(player.inventory.items || []);
    if (player && player.stash) grids.push(player.stash.items || []);
    for (let g = 0; g < grids.length; g++) {
      for (let i = 0; i < grids[g].length; i++) {
        const it = grids[g][i];
        if (it && it.matId === id) n += it.amount || 1;
      }
    }
    return n;
  }

  function spendMat(player, id, amount, hooks) {
    let need = amount || 1;
    const grids = [];
    if (player && player.inventory) grids.push(player.inventory);
    if (player && player.stash) grids.push(player.stash);
    for (let g = 0; g < grids.length && need > 0; g++) {
      const items = grids[g].items || [];
      for (let i = items.length - 1; i >= 0 && need > 0; i--) {
        const it = items[i];
        if (!it || it.matId !== id) continue;
        const have = it.amount || 1;
        if (have > need) {
          it.amount = have - need;
          need = 0;
        } else {
          need -= have;
          if (hooks && hooks.remove) hooks.remove(grids[g], it.uid);
          else items.splice(i, 1);
        }
      }
    }
    return need <= 0;
  }

  function ensurePlayer(player) {
    if (!player) return player;
    if (!player.remnants) player.remnants = [];
    if (player.consumeUnlocked == null) player.consumeUnlocked = false;
    if (player.craftingLevel == null) player.craftingLevel = 1;
    if (player.consume === undefined) player.consume = null;
    player.progress = player.progress || {};
    player.progress.seen = player.progress.seen || {};
    return player;
  }

  function accountRecipes(bag) {
    if (!bag) return {};
    bag.recipes = bag.recipes || {};
    return bag.recipes;
  }

  function learnRecipe(bag, id) {
    const rec = accountRecipes(bag);
    if (id) rec[id] = true;
    return rec;
  }

  function hasRecipe(bag, id) {
    const rec = accountRecipes(bag);
    return !!(id && rec[id]);
  }

  function unlockConsume(player, opts) {
    opts = opts || {};
    ensurePlayer(player);
    if (player.consumeUnlocked) return { ok: true, already: true };
    const u = consumeCfg().unlock || {};
    const needLv = u.craftingLevel || 6;
    if (!opts.force && (player.craftingLevel || 1) < needLv) {
      return { ok: false, reason: "The consume recipe is learned at crafting level " + needLv + "." };
    }
    if (!opts.force && u.gold && (player.gold || 0) < u.gold) {
      return { ok: false, reason: "Not enough gold." };
    }
    const mats = u.mats || { heart_cinder: 1 };
    if (!opts.force) {
      const ids = Object.keys(mats);
      for (let i = 0; i < ids.length; i++) {
        if (countMat(player, ids[i]) < (mats[ids[i]] || 1)) {
          return { ok: false, reason: "This craft needs " + ((matDef(ids[i]) && matDef(ids[i]).name) || ids[i]) + "." };
        }
      }
      if (u.gold) player.gold = (player.gold || 0) - u.gold;
      for (let i = 0; i < ids.length; i++) spendMat(player, ids[i], mats[ids[i]] || 1, opts);
    }
    player.consumeUnlocked = true;
    if (opts.recipes) learnRecipe(opts.recipes, (u.recipeId || "consume_slot"));
    if (opts.recipes && opts.saveRecipes) opts.saveRecipes(opts.recipes);
    return { ok: true };
  }

  function findAndTake(player, uid, hooks) {
    if (player.consume && player.consume.uid === uid) {
      const it = player.consume;
      player.consume = null;
      return { item: it, where: "consume" };
    }
    const grids = [];
    if (player.inventory) grids.push(["inventory", player.inventory]);
    if (player.stash) grids.push(["stash", player.stash]);
    if (player.cube) grids.push(["cube", player.cube]);
    for (let g = 0; g < grids.length; g++) {
      const items = grids[g][1].items || [];
      for (let i = 0; i < items.length; i++) {
        if (items[i] && items[i].uid === uid) {
          const it = items[i];
          if (hooks && hooks.remove) hooks.remove(grids[g][1], uid);
          else items.splice(i, 1);
          return { item: it, where: grids[g][0] };
        }
      }
    }
    if (player.equipment) {
      const keys = Object.keys(player.equipment);
      for (let i = 0; i < keys.length; i++) {
        const it = player.equipment[keys[i]];
        if (it && it.uid === uid) {
          player.equipment[keys[i]] = null;
          return { item: it, where: "equip", slot: keys[i] };
        }
      }
    }
    return null;
  }

  function giveBack(player, item, hooks) {
    if (!item) return false;
    if (hooks && hooks.give) return !!hooks.give(item);
    const grids = [player.inventory, player.stash];
    for (let i = 0; i < grids.length; i++) {
      if (!grids[i] || !grids[i].items) continue;
      if (typeof hooks !== "undefined" && hooks && hooks.insert) {
        if (hooks.insert(grids[i], item)) return true;
      } else {
        item.x = item.x || 0;
        item.y = item.y || 0;
        grids[i].items.push(item);
        return true;
      }
    }
    return false;
  }

  function consumeInto(player, item, opts) {
    opts = opts || {};
    ensurePlayer(player);
    if (!player.consumeUnlocked && !opts.force) {
      return { ok: false, reason: "The consume slot is still locked." };
    }
    const check = canConsume(item, player, opts);
    if (!check.ok) return check;
    const key = uniqueKey(item);
    if (player.consume && player.consume.uid !== item.uid) {
      return { ok: false, reason: "The consume slot already holds a unique." };
    }
    if (item.dormant && !opts.awakening) {
      return { ok: false, reason: "That unique is dormant. Awaken it with Wake-Oil first." };
    }
    const taken = opts.alreadyTaken ? { item: item } : findAndTake(player, item.uid, opts);
    const held = taken && taken.item ? taken.item : item;
    held.consumeLevel = held.consumeLevel || 0;
    held.consumeXp = held.consumeXp || 0;
    // Set consume pieces stay consumed-dormant until Wake-Oil; ordinary uniques stay awake.
    if (opts.awakening) held.dormant = false;
    else if (isConsumePiece(held)) held.dormant = true;
    else held.dormant = false;
    if (player.equipment) {
      const slots = Object.keys(player.equipment);
      for (let i = 0; i < slots.length; i++) {
        const worn = player.equipment[slots[i]];
        if (worn && worn.uid === held.uid) player.equipment[slots[i]] = null;
      }
    }
    player.consume = held;
    const rem = remnantOf(player, key);
    if (rem) rem.on = false;
    if (opts.scale !== false) scaleUniqueWithConsume(held, player);
    return { ok: true, item: held };
  }

  function setConsumeLevel(player, level, opts) {
    opts = opts || {};
    ensurePlayer(player);
    const item = player.consume;
    if (!item) return { ok: false, reason: "Nothing is in the consume slot." };
    const cap = consumeCfg().cap || 20;
    const n = Math.max(0, Math.min(cap, level == null ? 0 : level));
    item.consumeLevel = n;
    if (n >= cap) item.consumeXp = 0;
    if (opts.scale !== false) scaleUniqueWithConsume(item, player);
    return { ok: true, item: item, level: n };
  }

  function sleepConsume(player, opts) {
    opts = opts || {};
    ensurePlayer(player);
    const item = player.consume;
    if (!item) return { ok: false, reason: "Nothing is in the consume slot." };
    const cap = consumeCfg().cap || 20;
    if (consumeCfg().sleepRequiresCap !== false && (item.consumeLevel || 0) < cap && !opts.force) {
      return { ok: false, reason: "A unique can be put to sleep once it reaches consume +" + cap + "." };
    }
    const key = uniqueKey(item);
    const existing = remnantOf(player, key);
    const rem = buildRemnant(item);
    if (existing) {
      // Same unique never double-stacks; refresh numbers from the best consume level.
      if ((item.consumeLevel || 0) >= (existing.consumeLevel || 0)) {
        existing.mods = rem.mods;
        existing.consumeLevel = item.consumeLevel || 0;
      }
      existing.on = true;
    } else if (rem) {
      player.remnants.push(rem);
    }
    item.dormant = true;
    player.consume = null;
    if (opts.scale !== false) {
      // Revert to pre-consume stats (rarity frame only).
      if (isUnique(item) || isConsumePiece(item)) _scaleUniqueOrig(item);
      item.consumeMul = 1;
    }
    if (!opts.keepItem) giveBack(player, item, opts);
    return { ok: true, item: item, remnant: remnantOf(player, key) };
  }

  function awakenConsume(player, item, opts) {
    opts = opts || {};
    ensurePlayer(player);
    if (!item) return { ok: false, reason: "Pick a dormant unique." };
    if (!item.dormant) return { ok: false, reason: "That unique is not dormant." };
    if (!opts.force && !opts.oilSpent) {
      if (countMat(player, "wake_oil") < 1) return { ok: false, reason: "Awakening costs one Wake-Oil." };
      if (!spendMat(player, "wake_oil", 1, opts)) return { ok: false, reason: "Awakening costs one Wake-Oil." };
    }
    item.dormant = false;
    const key = uniqueKey(item);
    const rem = remnantOf(player, key);
    const slotFree = !player.consume;
    const result = { ok: true, item: item, oil: !opts.force };
    if (slotFree && player.consumeUnlocked) {
      const into = consumeInto(player, item, Object.assign({}, opts, { alreadyTaken: !!opts.alreadyTaken, awakening: true }));
      if (!into.ok) {
        if (rem) rem.on = false;
        result.inserted = false;
        result.reason = into.reason;
        return result;
      }
      result.inserted = true;
    } else if (rem) {
      rem.on = false;
    }
    return result;
  }

  function canMoveToShared(item, opts) {
    opts = opts || {};
    if (!isBoundMat(item)) return { ok: true };
    if (opts.giveToCrafter) return { ok: true, gift: true };
    return { ok: false, reason: "Heart-Cinder is bound to this hero and cannot go in the shared stash as trade goods." };
  }

  function giveToCrafter(src, dest, item, opts) {
    opts = opts || {};
    if (!item || !isBoundMat(item)) return { ok: false, reason: "That is not a bound craft mat." };
    const def = item.matId ? matDef(item.matId) : null;
    if (def && def.giveToHigherCrafter === false) return { ok: false, reason: "That mat cannot be given." };
    const srcLv = (src && src.craftingLevel) || 1;
    const destLv = (dest && dest.craftingLevel) || 1;
    if (destLv <= srcLv) return { ok: false, reason: "Heart-Cinder can only be given to a crafter of a higher crafting level." };
    return { ok: true, srcLevel: srcLv, destLevel: destLv };
  }

  function noteFirstUnique(player, item) {
    ensurePlayer(player);
    if (!item || !isUnique(item)) return null;
    if (player.progress.seen.consumeHint) return null;
    player.progress.seen.consumeHint = true;
    return consumeCfg().hint || "A unique can be consumed at the Bench once you have Heart-Cinder.";
  }

  function consumeTick(player, amount) {
    ensurePlayer(player);
    const item = player.consume;
    if (!item || item.dormant) return { ok: false };
    const cap = consumeCfg().cap || 20;
    if ((item.consumeLevel || 0) >= cap) return { ok: true, level: cap, capped: true };
    item.consumeXp = (item.consumeXp || 0) + (amount || 0);
    // Simple stand-in: 100 xp per consume level, until a later item-XP pass.
    const need = 100;
    let ups = 0;
    while ((item.consumeLevel || 0) < cap && (item.consumeXp || 0) >= need) {
      item.consumeXp -= need;
      item.consumeLevel = (item.consumeLevel || 0) + 1;
      ups += 1;
    }
    if (ups) scaleUniqueWithConsume(item, player);
    return { ok: true, level: item.consumeLevel || 0, ups: ups };
  }

  root.ABCraft = {
    rarityDef, affixCount, isUnique, isSet, isCurrency,
    baseRarityFor, displayId, rankLabel, floorLabel, kindLabel,
    cssClass, family, familyDef, families, color, nameColor, legacyColorMap, rarityCss, outline, pip, goldMul, stampTier, isAshen, isStagingStore, mythicRefusal, tierCap, canSetTier, setTier, enforceTierCap, migrateItem, migrateSave,
    migrateShared, migrateAllItems, ranks, strings, scaleUnique: scaleUniqueWithConsume, applyLineFloor, rankBoost447, rankSteps447, uniqueBaseMods, setItemDef, uniqueStatMul,
    milestoneMul, consumeCfg, milestones, setDef, setTable, majorSlots, isMajorSlot,
    matDef, isBoundMat, makeMat, canConsume, uniqueKey, isConsumePiece, consumePieceId,
    remnantList, remnantOf, remnantActive, remnantMods, buildRemnant,
    scaleModBag, mergeMods, setAverageRank, setRankMul, scaleSetBonus, scaleBonusText, setBonuses, setAwakened,
    sixWornDormantOn, wornSetItems, consumePackageMul, isConsumedNow,
    ensurePlayer, unlockConsume, consumeInto, setConsumeLevel, sleepConsume, awakenConsume,
    consumeTick, canMoveToShared, giveToCrafter, noteFirstUnique,
    countMat, spendMat, accountRecipes, learnRecipe, hasRecipe, findAndTake, giveBack
  };
})(typeof window !== "undefined" ? window : self);
