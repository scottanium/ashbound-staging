/* v90y (Scott t1484u/t1485u): gear stat conversion off-hands (Kindling Heart, data/uniques-trees.json; effect type gear_convert
   in data/unique-effects.json).
   While a worn item carries a gear_convert effect:
     - Strength printed on worn gear counts as Energy instead (strToEnergyPct % of it, 100 = 1 to 1).
     - Attack speed % printed on worn gear counts as cast speed % instead (iasToCastPct %, 100 = 1 to 1).
   Converted means moved, not copied: the Strength / attack speed that converts no longer counts as Strength / attack speed
   (sheet, damage, item requirements). Only the summed bags of worn items convert (affixes, fixed mods, implicit, sockets,
   runewords, awaken lines: what ua() sums per item). Base stats, stat points, paragon, the skill tree, set bonuses, charms,
   the consumed piece and buffs never convert. A weapon's base attacks per second is not a gear stat and does not convert.
   Percentages are not scaled by item level or rank (no hidden power).
   Hooks: index.html us() calls apply(player, wornMap, gearBag, ua) on the gear-only bag before it joins the sheet;
   Re() uses keepStr() for requirement checks; js/ab-effects.js lineHtml adds cardNow(item) to the card line. */
(function (root) {
  "use strict";
  var TYPE = "gear_convert";
  var bagFn = null;
  function D() { return root.ASHBOUND_DATA || {}; }
  function typeDef() { var t = (D().uniqueEffects || {}).types || []; for (var i = 0; i < t.length; i++) if (t[i] && t[i].id === TYPE) return t[i]; return {}; }
  function uniqueDef(id) { var l = D().uniques || []; for (var i = 0; i < l.length; i++) if (l[i] && l[i].id === id) return l[i]; return null; }
  function specOf(it) {
    if (!it || it.identified === false) return null;
    var s = it.effect || (it.uniqueId ? (uniqueDef(it.uniqueId) || {}).effect : null);
    return s && s.type === TYPE ? s : null;
  }
  /* v90y step 5: spec.mainTree (e.g. "ember") = works only while that tree has the most points (ties count, needs > 0).
     Bench: a Warden wearing it turned ~80% attack speed into Faster Cast Rate, which shortens every cooldown, and beat the 30s tank floor. */
  function treeOk(player, s) {
    var t = s && s.mainTree; if (!t) return true;
    var pts = (player && player.tree && player.tree.pts) || {}, mine = pts[t] || 0;
    if (!(mine > 0)) return false;
    for (var k in pts) if (k !== t && (pts[k] || 0) > mine) return false;
    return true;
  }
  function pct(v) { v = +v || 0; return Math.max(0, Math.min(100, v)) / 100; }
  /* the strongest converter among the worn items (two never stack: there is one off-hand slot) */
  function rule(worn, player) {
    var r = null;
    for (var k in worn || {}) {
      var s = specOf(worn[k]); if (!s) continue;
      if (player && !treeOk(player, s)) continue;
      var a = pct(s.strToEnergyPct), b = pct(s.iasToCastPct);
      if (!r) r = { str: a, ias: b, item: worn[k] };
      else { r.str = Math.max(r.str, a); r.ias = Math.max(r.ias, b); }
    }
    return r;
  }
  function round1(v) { return Math.round(v * 10) / 10; }
  /* bag = sum of the worn items' own bags (ce()-shaped). Moves Strength -> Energy and ias -> fcr in place. */
  function apply(player, worn, bag, ua) {
    if (typeof ua === "function") bagFn = ua;
    var r = rule(worn, player);
    if (!r || !bag) return null;
    var s = +bag.str || 0, a = +bag.ias || 0, cs = s * r.str, ca = a * r.ias;
    bag.str = s - cs; bag.ene = (+bag.ene || 0) + cs;
    bag.ias = a - ca; bag.fcr = (+bag.fcr || 0) + ca;
    var out = { str: round1(cs), ias: round1(ca), strPct: Math.round(r.str * 100), iasPct: Math.round(r.ias * 100), uid: r.item && r.item.uid, name: r.item && r.item.name };
    return out;
  }
  /* share of a worn item's own Strength that still counts as Strength (requirement checks in Re()) */
  function keepStr(worn, player) { var r = rule(worn, player); return r ? 1 - r.str : 1; }

  function txt(k, d) { var t = typeDef(); return t[k] != null ? t[k] : d; }
  function fill(s, bag) { return String(s).replace(/\{(\w+)\}/g, function (_, k) { return bag[k] != null ? bag[k] : ""; }); }
  function num(v) { return Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1); }
  /* live amounts for the card: worn -> what converts now; in the bag -> what would convert if it went into the off-hand */
  function amountsFor(item) {
    var A = root.ASHBOUND, st = A && A.state, p = st && st.player;
    if (!p || !item) return null;
    var eq = p.equipment || {}, worn = false, k;
    for (k in eq) if (eq[k] && eq[k].uid === item.uid) worn = true;
    var s0 = specOf(item); if (s0 && !treeOk(p, s0)) return { offTree: true };
    if (worn && st.sheet && st.sheet.conv) return { str: st.sheet.conv.str, ias: st.sheet.conv.ias, worn: true };
    if (worn) return { str: 0, ias: 0, worn: true };
    if (eq.weapon && eq.weapon.hands === 2) return { twoHand: true };
    if (typeof bagFn !== "function") return null;
    var s = specOf(item); if (!s) return null;
    var str = 0, ias = 0;
    for (k in eq) {
      if (k === "offhand" || !eq[k]) continue;
      var b = bagFn(eq[k]); str += +b.str || 0; ias += +b.ias || 0;
    }
    var own = bagFn(item); str += +own.str || 0; ias += +own.ias || 0;
    return { str: round1(str * pct(s.strToEnergyPct)), ias: round1(ias * pct(s.iasToCastPct)), worn: false };
  }
  function cardNow(item) {
    var a = amountsFor(item);
    if (!a) return "";
    if (a.offTree) return " " + txt("offTreeText", "Off: Ember isn't your main tree.");
    if (a.twoHand) return " " + txt("twoHandText", "Can't be worn with a two-handed weapon.");
    if (!(a.str > 0) && !(a.ias > 0)) return " " + txt(a.worn ? "noneText" : "noneIfText", a.worn ? "Your gear has no Strength or Attack Speed to convert." : "Your other gear has no Strength or Attack Speed to convert.");
    var parts = [];
    if (a.str > 0) parts.push(fill(txt("strPart", "{n} Strength \u2192 {n} Energy"), { n: num(a.str) }));
    if (a.ias > 0) parts.push(fill(txt("iasPart", "{n}% Attack Speed \u2192 {n}% Faster Cast Rate"), { n: num(a.ias) }));
    return " " + txt(a.worn ? "nowHead" : "ifHead", a.worn ? "Now:" : "If worn:") + " " + parts.join(", ") + ".";
  }
  root.ABConvert = { TYPE: TYPE, apply: apply, rule: rule, keepStr: keepStr, specOf: specOf, cardNow: cardNow, amountsFor: amountsFor,
    bagOf: function (it) { return typeof bagFn === "function" && it ? bagFn(it) : null; } /* tests / debug: an item's own summed bag (unconverted) */ };
})(typeof window !== "undefined" ? window : globalThis);
