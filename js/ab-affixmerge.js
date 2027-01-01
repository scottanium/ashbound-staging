/* v92h affix merge (queue item #4, Scott approved Dec 5): Kindled / Rimed / Stormy / Noxious (+10% fire / cold / lightning / poison damage)
   became ONE affix, Prismatic (+% Elemental Damage: fire, cold, lightning and poison together). Data: data/items.json affixMerge, modFanOut, prefixes.
   r403 (Scott t2407u): every single-element % damage line (fire/cold/lightning/poisonDamagePercent) on saved items (fixedMods, implicit, rwMods,
   affixes, ashBound, overBudget) also converts to universal elementalDamagePercent on load, trimmed by singleElemTrim (0.8) and merged with any
   existing elementalDamagePercent line so there are no duplicates.
   Old saved items: ABAffixMerge.fixItem runs from ABLeData.fixItem (every item on load: bag, stash, equipment, hireling, belt, loot on the ground, shared stash).
   Idempotent; enabled:false in data does nothing. No save format change (SAVE_VERSION 9). */
(function (root) {
  function D() { return root.ASHBOUND_DATA || {}; }
  function C() { return D().affixMerge || null; }
  function newDef() { var c = C(); if (!c) return null; var l = (D().prefixes || []).concat(D().suffixes || []); for (var i = 0; i < l.length; i++) if (l[i].id === c.into) return l[i]; return null; }
  function legacyKey(id) { var c = C(); return c && c.from && c.from[id] ? c.from[id] : null; }
  function singleKeys() { var c = C(); return (c && Array.isArray(c.singleElemKeys) && c.singleElemKeys.length) ? c.singleElemKeys : ["fireDamagePercent", "coldDamagePercent", "lightningDamagePercent", "poisonDamagePercent"]; }
  function singleTrim() { var c = C(); return (c && typeof c.singleElemTrim === "number" && c.singleElemTrim > 0) ? c.singleElemTrim : 0.8; }
  function r1(x) { return Math.round(x * 10) / 10; }
  function poisonTrim() { var c = C(); return (c && typeof c.singleElemTrimPoison === "number" && c.singleElemTrimPoison > 0) ? c.singleElemTrimPoison : 1; }
  function trimVal(v, ratio) {
    var x = v * ratio;
    return (Math.round(v) === v) ? Math.max(1, Math.round(x)) : r1(x);
  }
  /* old mods bag {fireDamagePercent: 9} -> {elementalDamagePercent: 7.x}: same share of the old table value, applied to the new table value */
  function convertMods(oldMods, key, d) {
    var c = C(), ov = +c.oldValue || 10, ratio = 1;
    if (oldMods && typeof oldMods[key] === "number") ratio = oldMods[key] / ov;
    var out = {};
    for (var q in d.mods) { var tv = d.mods[q], x = tv * ratio; out[q] = (Math.round(oldMods && oldMods[key]) === (oldMods && oldMods[key])) ? Math.max(1, Math.round(x)) : r1(x); }
    return out;
  }
  /* r403 Part F: per-def map [oldTotal, newValue] (a615f110 -> now) so a saved line keeps its roll quality and scaling */
  function defEntry(it) {
    var c = C(), m = c && c.singleElemDefMap; if (!m || !it) return null;
    var ids = [it.uniqueId, it.setItemId, it.runeword, it.baseUniqueId];
    for (var i = 0; i < ids.length; i++) { var e = ids[i] && m[ids[i]]; if (Array.isArray(e) && e.length === 2 && e[0] > 0 && e[1] >= 0) return e; }
    return null;
  }
  /* convert any single-element % damage keys in a mod bag into elementalDamagePercent, trimming and merging duplicates.
     ent = per-def [oldTotal, newValue] or null (fallback: singleElemTrim 0.8, poison singleElemTrimPoison). */
  function convertBag(bag, ent) {
    if (!bag || typeof bag !== "object") return false;
    var ks = singleKeys(), trim = singleTrim(), hit = false, sum = 0, pois = false, hadElem = typeof bag.elementalDamagePercent === "number";
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i];
      if (typeof bag[k] !== "number") continue;
      sum += bag[k]; if (k === "poisonDamagePercent") pois = true;
      delete bag[k];
      hit = true;
    }
    if (!hit) return false;
    var tv;
    if (ent) {
      var total = sum + (hadElem ? bag.elementalDamagePercent : 0);
      var x = total * ent[1] / ent[0];
      tv = (Math.round(total) === total) ? Math.max(1, Math.round(x)) : r1(x);
      bag.elementalDamagePercent = tv; /* the def's elemental line already includes any old elemental line it merged */
    } else {
      tv = trimVal(sum, pois ? poisonTrim() : trim);
      bag.elementalDamagePercent = (hadElem ? bag.elementalDamagePercent : 0) + tv;
    }
    return true;
  }
  function swapName(it, oldName, newName) {
    if (!it || typeof it.name !== "string" || !oldName) return;
    var re = new RegExp("(^|\\s)" + oldName + "(?=\\s|$)");
    if (re.test(it.name)) it.name = it.name.replace(re, "$1" + newName);
  }
  /* r404: uniques moved off fire (cold / lightning / poison). Saved copies keep their rolled flat line under the new key,
     and a stored legacy effect / capstone copy follows the live def element. Idempotent. */
  var R404_MOVE = { heart_nail: "coldDamage", ashen_heart_nail: "coldDamage" };
  var R404_ELEM = { heart_nail: "cold", ashen_heart_nail: "cold", ember_stylus: "light", ashen_ember_stylus: "light" };
  var R404_RENAME = {"ashen_embertide_torc": ["Embertide Torc", "Frosttide Torc", "Hammered where lava meets the surf; it rewards every change of pace.", "Hammered where the glacier breaks into the surf; it rewards every change of pace."], "ember_stylus": ["Ember Stylus", "Storm Stylus", "Used to score runes into hot clay. Still writes in sparks.", "Used to score storm runes into wet clay. Still writes in sparks."], "ashen_emberglass_band": ["The Emberglass Band", "The Stormglass Loop", "A ring of kiln glass that hums a half-beat ahead of every spell.", "A ring of glass fused by lightning, humming a half-beat ahead of every spell."], "slagheart_torc": ["Slagheart Torc", "Bitterheart Torc", "A heavy collar of kiln-slag; one vow burned twice as deep.", "A heavy collar stained with marsh venom; one vow cut twice as deep."], "ashen_slagheart_torc": ["Vow Burned Thrice", "Thrice-Sworn Venom", "One vow, burned twice, then burned again in the ash of the second fire.", "One vow, steeped twice, then sealed a third time in the venom of the first."]};
  function r404Fix(it) {
    var id = it && it.uniqueId; if (!id) return;
    var rn = R404_RENAME[id];
    if (rn) {
      if (typeof it.name === "string") {
        if (it.name.indexOf(rn[0]) >= 0) it.name = it.name.replace(rn[0], rn[1]);
      }
      if (rn[2] && it.flavor === rn[2]) it.flavor = rn[3];
    }
    if (id === "ashen_ember_stylus" && it.flavor === "Scored runes into white-hot clay; every spark still writes twice.") it.flavor = "Scored into white clay during a storm; every spark still writes twice.";
    var nk = R404_MOVE[id];
    if (nk) {
      [it.fixedMods, it.uniqueRoll, it.lineFloor, it.implicit].forEach(function (bag) {
        if (!bag || typeof bag !== "object" || !("fireDamage" in bag)) return;
        if (bag[nk] == null) {
          var out = {};
          for (var k in bag) out[k === "fireDamage" ? nk : k] = bag[k];
          for (var q in bag) delete bag[q];
          for (var r in out) bag[r] = out[r];
        } else delete bag.fireDamage;
      });
    }
    if (id === "ashen_last_watch_plate") {
      if (it.effect && it.effect.element === "fire") it.effect = Object.assign({}, it.effect, { element: "cold" });
    }
    var el = R404_ELEM[id];
    if (el) {
      if (it.effect && it.effect.element === "fire") it.effect = Object.assign({}, it.effect, { element: el });
      if (it.capstone && it.capstone.element === "fire") it.capstone = Object.assign({}, it.capstone, { element: el });
    }
  }
  /* r458: poison-themed fixed lines retain their +% Poison Damage, including Dusk Knife. */
  var R458_POISON = { dusk_knife: 1, briar_tooth: 1, ashen_briar_tooth: 1, orchard_knife: 1, ashen_orchard_knife: 1, rowmother: 1, gallbriar_dirk: 1, ashen_gallbriar_dirk: 1 };
  function keepPoison458(it) {
    if (!it) return false;
    if (it.uniqueId) return !!R458_POISON[it.uniqueId];
    return !!(it.setItemId === "briar_fang");
  }
  function fixItem(it) {
    try { r404Fix(it); } catch (eR404) {}
    /* r448: these themed alchemist uniques keep their locked +% Poison Damage. */
    if (it && root.ABR448 && ABR448.owns(it.uniqueId)) return false;
    var c = C(), d = newDef(); if (!c || c.enabled === false || !d || !it || typeof it !== "object") return false;
    var changed = false, firstElemAff = null, ent = defEntry(it);
    var keep458 = keepPoison458(it);
    if (keep458 && root.ABCraft && ABCraft.migrateItem && it.poisonFitV !== 1) {
      ABCraft.migrateItem(it);
      changed = true;
    }
    function convertFixed458(bag) {
      if (!keep458 || !bag || typeof bag !== "object" || bag.poisonDamagePercent == null) return convertBag(bag, ent);
      var keep = bag.poisonDamagePercent;
      var pos = Object.keys(bag);
      delete bag.poisonDamagePercent;
      var did = convertBag(bag, null);
      var out = {};
      pos.forEach(function (k) {
        if (k === "poisonDamagePercent") out[k] = keep;
        else if (bag[k] != null) out[k] = bag[k];
      });
      Object.keys(bag).forEach(function (k) { if (!(k in out)) out[k] = bag[k]; delete bag[k]; });
      Object.keys(bag).forEach(function (k) { delete bag[k]; });
      Object.assign(bag, out);
      return did;
    }
    if (convertFixed458(it.fixedMods)) changed = true;
    if (convertBag(it.implicit, ent)) changed = true;
    if (convertBag(it.rwMods, ent)) changed = true;
    if (convertFixed458(it.uniqueRoll)) changed = true;
    if (it.lineFloor && typeof it.lineFloor === "object") { /* Forge rank-up floors are keyed by stat */
      var sk = singleKeys().filter(function (k) { return !(keep458 && k === "poisonDamagePercent"); });
      for (var q = 0; q < sk.length; q++) if (typeof it.lineFloor[sk[q]] === "number") { if (it.lineFloor.elementalDamagePercent == null) it.lineFloor.elementalDamagePercent = it.lineFloor[sk[q]]; delete it.lineFloor[sk[q]]; changed = true; }
    } /* r403 Part D: v84o unique rolls are laid over def.mods by key; an unconverted roll key would be dropped and the def value used */
    var dropIdx = [];
    (it.affixes || []).forEach(function (a, idx) {
      if (!a) return;
      var key = legacyKey(a.id), on = a.id === d.id;
      if (on && !firstElemAff) firstElemAff = a;
      if (key) {
        var old = { id: a.id, name: a.name, mods: a.mods };
        var conv = convertMods(a.mods, key, d);
        if (firstElemAff && firstElemAff !== a) {
          /* merge duplicate elementalDamagePercent affix into the first one */
          if (firstElemAff.mods && typeof conv.elementalDamagePercent === "number") {
            firstElemAff.mods.elementalDamagePercent = (typeof firstElemAff.mods.elementalDamagePercent === "number" ? firstElemAff.mods.elementalDamagePercent : 0) + conv.elementalDamagePercent;
          }
          dropIdx.push(idx);
          changed = true;
          return;
        }
        a.mods = conv;
        if (a.overBudget && a.overBudget.mods) a.overBudget.mods = convertMods(a.overBudget.mods, key, d);
        a.id = d.id; a.name = d.name; a.mergedFrom = old; firstElemAff = a; changed = true;
        swapName(it, old.name, d.name);
        return;
      }
      if (convertBag(a.mods)) changed = true;
      if (a.overBudget && convertBag(a.overBudget.mods)) changed = true;
      if (!firstElemAff && a.mods && typeof a.mods.elementalDamagePercent === "number") firstElemAff = a;
    });
    if (dropIdx.length && Array.isArray(it.affixes)) {
      for (var j = dropIdx.length - 1; j >= 0; j--) it.affixes.splice(dropIdx[j], 1);
    }
    (Array.isArray(it.ashBound) ? it.ashBound : []).forEach(function (b) {
      if (!b) return;
      var key = legacyKey(b.id);
      if (key) {
        var old = { id: b.id, name: b.name, mods: b.mods };
        b.mods = convertMods(b.mods, key, d); b.id = d.id; b.name = d.name; b.mergedFrom = old; changed = true;
        return;
      }
      if (convertBag(b.mods)) changed = true;
    });
    return changed;
  }
  root.ABAffixMerge = { fixItem: fixItem, convertMods: convertMods, convertBag: convertBag, cfg: C };
})(typeof window !== "undefined" ? window : self);
