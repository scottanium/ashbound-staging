/* v94b N-FcrSplit (Scott Dec 21): gear stat conversion shields/off-hands (Kindling Heart, data/uniques-trees.json; effect type gear_convert
   in data/unique-effects.json).
   While a worn item carries a gear_convert effect:
     - Attack Speed % printed on worn gear counts as Faster Cast Rate % instead (iasToCastPct %, 100 = 1 to 1).
     - Attack Rating printed on worn gear converts into Elemental Penetration (1% per arPerElemPen AR, capped at elemPenCap %).
     - Optional legacy strToEnergyPct (only if > 0; Kindling Heart dropped Strength -> Energy in v94b).
   Converted means moved, not copied. Only the summed bags of worn items convert (ua() per item).
   Percentages and ratios are not scaled by item level or rank (no hidden power). */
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
  function treeOk(player, s) {
    var t = s && s.mainTree; if (!t) return true;
    var pts = (player && player.tree && player.tree.pts) || {}, mine = pts[t] || 0;
    if (!(mine > 0)) return false;
    for (var k in pts) if (k !== t && (pts[k] || 0) > mine) return false;
    return true;
  }
  function pct(v) { v = +v || 0; return Math.max(0, Math.min(100, v)) / 100; }
  function rule(worn, player) {
    var r = null;
    for (var k in worn || {}) {
      var s = specOf(worn[k]); if (!s) continue;
      if (player && !treeOk(player, s)) continue;
      var a = pct(s.strToEnergyPct), b = pct(s.iasToCastPct);
      var arPer = +s.arPerElemPen || 0, penCap = +s.elemPenCap || 25;
      /* r369b: Devoured its twin raises Kindling Heart's Elemental Penetration cap (its conversion strength) */
      try { var dmc = root.ABSoulSteal && ABSoulSteal.devourMul ? ABSoulSteal.devourMul(worn[k]) : 1; if (dmc > 1) penCap = Math.round(penCap * dmc * 10) / 10; } catch (eD) {}
      if (!r) r = { str: a, ias: b, arPer: arPer, penCap: penCap, item: worn[k] };
      else {
        r.str = Math.max(r.str, a);
        r.ias = Math.max(r.ias, b);
        if (arPer > 0 && (!r.arPer || arPer < r.arPer)) r.arPer = arPer;
        r.penCap = Math.max(r.penCap, penCap);
      }
    }
    return r;
  }
  function round1(v) { return Math.round(v * 10) / 10; }
  function apply(player, worn, bag, ua) {
    if (typeof ua === "function") bagFn = ua;
    var r = rule(worn, player);
    if (!r || !bag) return null;
    var s = +bag.str || 0, a = +bag.ias || 0, ar = +bag.ar || 0;
    var cs = r.str > 0 ? s * r.str : 0;
    var ca = r.ias > 0 ? a * r.ias : 0;
    var pen = 0, usedAr = 0;
    if (r.arPer > 0 && ar > 0) {
      pen = Math.min(r.penCap, ar / r.arPer);
      usedAr = ar;
      bag.ar = 0;
      bag.elemPen = (+bag.elemPen || 0) + pen;
    }
    if (cs > 0) { bag.str = s - cs; bag.ene = (+bag.ene || 0) + cs; }
    if (ca > 0) { bag.ias = a - ca; bag.fcr = (+bag.fcr || 0) + ca; }
    return {
      str: round1(cs), ias: round1(ca), ar: Math.round(usedAr), pen: round1(pen), penCap: r.penCap,
      strPct: Math.round(r.str * 100), iasPct: Math.round(r.ias * 100),
      uid: r.item && r.item.uid, name: r.item && r.item.name
    };
  }
  function keepStr(worn, player) { var r = rule(worn, player); return r && r.str > 0 ? 1 - r.str : 1; }

  function txt(k, d) { var t = typeDef(); return t[k] != null ? t[k] : d; }
  function fill(s, map) { return String(s).replace(/\{(\w+)\}/g, function (_, k) { return map[k] != null ? map[k] : ""; }); }
  function num(n) { return Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1); }
  function amountsFor(item) {
    if (!item || !specOf(item)) return null;
    var st = root.ASHBOUND && ASHBOUND.state, p = st && st.player;
    if (!p) return null;
    var eq = p.equipment || {}, worn = false, k;
    for (k in eq) if (eq[k] && item.uid && eq[k].uid === item.uid) worn = true;
    var s0 = specOf(item); if (s0 && !treeOk(p, s0)) return { offTree: true };
    if (worn && st.sheet && st.sheet.conv) {
      var cv = st.sheet.conv;
      return { str: cv.str || 0, ias: cv.ias || 0, ar: cv.ar || 0, pen: cv.pen || 0, penCap: cv.penCap || (s0.elemPenCap || 25), worn: true };
    }
    if (worn) return { str: 0, ias: 0, ar: 0, pen: 0, penCap: s0.elemPenCap || 25, worn: true };
    if (eq.weapon && eq.weapon.hands === 2) return { twoHand: true };
    if (typeof bagFn !== "function") return null;
    var s = specOf(item); if (!s) return null;
    var str = 0, ias = 0, ar = 0;
    for (k in eq) {
      if (k === "offhand" || !eq[k]) continue;
      var b = bagFn(eq[k]); str += +b.str || 0; ias += +b.ias || 0; ar += +b.ar || 0;
    }
    var own = bagFn(item); str += +own.str || 0; ias += +own.ias || 0; ar += +own.ar || 0;
    var arPer = +s.arPerElemPen || 0, cap = +s.elemPenCap || 25;
    var pen = arPer > 0 && ar > 0 ? Math.min(cap, ar / arPer) : 0;
    return { str: round1(str * pct(s.strToEnergyPct)), ias: round1(ias * pct(s.iasToCastPct)), ar: Math.round(ar), pen: round1(pen), penCap: cap, worn: false };
  }
  function cardNow(item) {
    var a = amountsFor(item);
    if (!a) return "";
    if (a.offTree) return " " + txt("offTreeText", "Off: main tree mismatch.");
    if (a.twoHand) return " " + txt("twoHandText", "Can't be worn with a two-handed weapon.");
    if (!(a.str > 0) && !(a.ias > 0) && !(a.pen > 0)) return " " + txt(a.worn ? "noneText" : "noneIfText", a.worn ? "Your gear has no Attack Speed or Attack Rating to convert." : "Your other gear has no Attack Speed or Attack Rating to convert.");
    var parts = [];
    if (a.str > 0) parts.push(fill(txt("strPart", "{n} Strength \u2192 {n} Energy"), { n: num(a.str) }));
    if (a.ias > 0) parts.push(fill(txt("iasPart", "{n}% Attack Speed \u2192 {n}% Faster Cast Rate"), { n: num(a.ias) }));
    if (a.pen > 0) parts.push(fill(txt("arPart", "{ar} Attack Rating \u2192 +{pen}% Elemental Penetration (cap {cap}%)"), { ar: a.ar, pen: num(a.pen), cap: a.penCap }));
    return " " + txt(a.worn ? "nowHead" : "ifHead", a.worn ? "Now:" : "If worn:") + " " + parts.join(", ") + ".";
  }
  root.ABConvert = { TYPE: TYPE, apply: apply, rule: rule, keepStr: keepStr, specOf: specOf, cardNow: cardNow, amountsFor: amountsFor,
    bagOf: function (it) { return typeof bagFn === "function" && it ? bagFn(it) : null; } };
})(typeof window !== "undefined" ? window : globalThis);
