/* v92h affix merge (queue item #4, Scott approved Dec 5): Kindled / Rimed / Stormy / Noxious (+10% fire / cold / lightning / poison damage)
   became ONE affix, Prismatic (+% Elemental Damage: fire, cold, lightning and poison together). Data: data/items.json affixMerge, modFanOut, prefixes.
   Old saved items: ABAffixMerge.fixItem runs from ABLeData.fixItem (every item on load: bag, stash, equipment, hireling, belt, loot on the ground, shared stash).
   - An affix whose id is in affixMerge.from becomes the new affix. Its roll and hone steps are kept; the number is the old number x (new table value / old table value),
     so a 9 on the old affix (roll 0.9 of 10) becomes 7 (roll 0.9 of 8). The old row is kept on affix.mergedFrom; the item name's old prefix word is swapped.
   - Bound affixes (item.ashBound) and over-budget copies (affix.overBudget.mods) are converted the same way.
   - If one item carries two or more of the old four (rare: they were separate groups), the FIRST becomes Prismatic and the others stay as they are
     (legacy lines: same mods, still counted by the sheet, not honeable). The new affix is one per item, like any group, so nothing stacks beyond what the item had.
   Idempotent; enabled:false in data does nothing. No save format change (SAVE_VERSION 9). */
(function (root) {
  function D() { return root.ASHBOUND_DATA || {}; }
  function C() { return D().affixMerge || null; }
  function newDef() { var c = C(); if (!c) return null; var l = (D().prefixes || []).concat(D().suffixes || []); for (var i = 0; i < l.length; i++) if (l[i].id === c.into) return l[i]; return null; }
  function legacyKey(id) { var c = C(); return c && c.from && c.from[id] ? c.from[id] : null; }
  function r1(x) { return Math.round(x * 10) / 10; }
  /* old mods bag {fireDamagePercent: 9} -> {elementalDamagePercent: 7.x}: same share of the old table value, applied to the new table value */
  function convertMods(oldMods, key, d) {
    var c = C(), ov = +c.oldValue || 10, ratio = 1;
    if (oldMods && typeof oldMods[key] === "number") ratio = oldMods[key] / ov;
    var out = {};
    for (var q in d.mods) { var tv = d.mods[q], x = tv * ratio; out[q] = (Math.round(oldMods && oldMods[key]) === (oldMods && oldMods[key])) ? Math.max(1, Math.round(x)) : r1(x); }
    return out;
  }
  function swapName(it, oldName, newName) {
    if (!it || typeof it.name !== "string" || !oldName) return;
    var re = new RegExp("(^|\\s)" + oldName + "(?=\\s|$)");
    if (re.test(it.name)) it.name = it.name.replace(re, "$1" + newName);
  }
  function fixItem(it) {
    var c = C(), d = newDef(); if (!c || c.enabled === false || !d || !it || typeof it !== "object") return false;
    var changed = false, seen = false;
    (it.affixes || []).forEach(function (a) {
      var key = a && legacyKey(a.id), on = a && a.id === d.id; if (on) seen = true;
      if (!key) return;
      if (seen) return; /* a second one on the same item stays a legacy line */
      var old = { id: a.id, name: a.name, mods: a.mods };
      a.mods = convertMods(a.mods, key, d);
      if (a.overBudget && a.overBudget.mods) a.overBudget.mods = convertMods(a.overBudget.mods, key, d);
      a.id = d.id; a.name = d.name; a.mergedFrom = old; seen = true; changed = true;
      swapName(it, old.name, d.name);
    });
    (Array.isArray(it.ashBound) ? it.ashBound : []).forEach(function (b) {
      var key = b && legacyKey(b.id); if (!key) return;
      var old = { id: b.id, name: b.name, mods: b.mods };
      b.mods = convertMods(b.mods, key, d); b.id = d.id; b.name = d.name; b.mergedFrom = old; changed = true;
    });
    return changed;
  }
  root.ABAffixMerge = { fixItem: fixItem, convertMods: convertMods, cfg: C };
})(typeof window !== "undefined" ? window : self);
