/* v87 affix pool expansion (js/ab-affixes.js). Data: data/items.json affixPools, prefixes, suffixes.
   Step A: Life per Kill / Mana per Kill (sheet.lifeOnKill / manaOnKill) heal the hero when a monster dies.
   Step B: the affix picker every roll path uses (index.html Rt, ABPower.addAffixes, ABLootPick set affixes):
     1) pick a GROUP, weighted by affixPools.lean (weapons lean offense, armor defense, jewelry utility; groupCat says which
        group is which; per-slot rows in lean.bySlot win), times an optional per-affix weight;
     2) pick a tier row inside that group, each higher-level row tierBias x likelier than the one below.
   sideRoom: prefix/suffix split, at most ceil(total x split.maxShare) of either side on one item.
   Step D: +skill lines name the class and tree (affixPools.skillLine formats) and are green when the skill's tree is one of the
   hero's trees (borrowed book trees count) or the skill's class is the hero's class, red when not (colors in data). */
(function (root) {
  function D() { return root.ASHBOUND_DATA || {}; }
  function P() { return D().affixPools || {}; }
  function onKilled(p) {
    var e = p && p.state, t = p && p.target; if (!e || !t || !e.player || !e.sheet) return;
    var pl = e.player, sh = e.sheet; if (!(pl.hp > 0)) return;
    if (!e.world || (e.world.monsters || []).indexOf(t) < 0) return; /* monsters only: not friends, summons or the hero */
    var lk = sh.lifeOnKill || 0, mk = sh.manaOnKill || 0;
    if (lk > 0) { if (root.ABSustain && ABSustain.applyLife) ABSustain.applyLife(e, lk, { kind: "kill", target: t }); else pl.hp = Math.min(sh.life, pl.hp + lk); }
    if (mk > 0) pl.mana = Math.min(sh.mana, (pl.mana || 0) + (root.ABGen && ABGen.give ? ABGen.give(e, mk, "kill") : mk));
  }
  function slotClass(it) { var c = P().slotClass || {}; return c[it && it.slot] || c[it && it.kind] || "armor"; }
  function weightOf(d, it) {
    var cat = (P().groupCat || {})[d.group] || "utility", L = P().lean || {}, by = L.bySlot || {};
    var row = by[it && it.kind] || by[it && it.slot] || L[slotClass(it)] || {}, w = row[cat];
    return (w == null ? 1 : +w) * (d.weight == null ? 1 : +d.weight);
  }
  function pickW(arr, ws, rng) { var t = 0, i; for (i = 0; i < ws.length; i++) t += ws[i]; if (!(t > 0)) return arr[Math.floor(rng() * arr.length)]; var r = rng() * t; for (i = 0; i < arr.length; i++) { r -= ws[i]; if (r < 0) return arr[i]; } return arr[arr.length - 1]; }
  /* list: affix defs already legal for the item (level, slot, unused group). Returns one def. */
  function pick(list, it, rng) {
    if (!list || !list.length) return null; rng = rng || Math.random;
    if (P().enabled === false) return list[Math.floor(rng() * list.length)];
    var groups = {}, order = [];
    list.forEach(function (d) { var g = d.group || d.id; if (!groups[g]) { groups[g] = []; order.push(g); } groups[g].push(d); });
    var g = pickW(order, order.map(function (k) { return Math.max.apply(null, groups[k].map(function (d) { return weightOf(d, it); })); }), rng);
    var rows = groups[g].slice().sort(function (a, b) { return (a.level || 1) - (b.level || 1); }), bias = P().tierBias == null ? 1.5 : +P().tierBias;
    return pickW(rows, rows.map(function (d, i) { return Math.pow(bias, i); }), rng);
  }
  function sideCap(total) { var sp = P().split || {}, sh = sp.maxShare == null ? 0.5 : +sp.maxShare; return Math.max(1, Math.ceil((total || 1) * sh)); }
  function sideRoom(it, isPre, total) {
    if ((P().split || {}).enabled === false) return true;
    var n = ((it && it.affixes) || []).filter(function (a) { return !!a.prefix === !!isPre; }).length;
    return n < sideCap(total);
  }
  /* ---- +skill lines ---- */
  function SL() { return P().skillLine || {}; }
  function classes() { var c = D().classes; return Array.isArray(c) ? c : (c && c.classes) || []; }
  function className(id) { var c = classes().find(function (x) { return x && x.id === id; }); return (c && c.name) || id || ""; }
  function allTrees() {
    var out = [], by = D().skillTreesByClass || {};
    Object.keys(by).forEach(function (cls) { ((by[cls] && by[cls].trees) || []).forEach(function (t) { out.push({ t: t, cls: cls }); }); });
    return out;
  }
  function treeInfo(id) {
    var hit = allTrees().find(function (x) { return x.t.id === id; });
    if (hit) return { id: id, name: hit.t.name || id, cls: hit.cls };
    var t = root.ABTree && ABTree.treeDef ? ABTree.treeDef(id) : null; if (!t) return null;
    return { id: id, name: t.name || id, cls: t.kitClass || (root.ABTree && ABTree.ownerClass ? ABTree.ownerClass(t) : null) };
  }
  function skillInfo(id) {
    var sk = (D().skills || []).find(function (x) { return x && x.id === id; });
    var hit = allTrees().find(function (x) { return (x.t.nodes || []).concat((function(t){var c=t&&t.classPassive;return c?[{skill:(typeof c==='string'?c:c.skill),classPassive:true}]:[]})(x.t)).some(function (n) { return n.skill === id; }); }); /* v92u */
    var tr = hit ? { id: hit.t.id, name: hit.t.name || hit.t.id, cls: hit.cls } : (sk && sk.branch ? treeInfo(sk.branch) : null);
    return { name: (sk && sk.name) || id, tree: tr };
  }
  function hero() { var A = root.ASHBOUND; return A && A.state && A.state.player; }
  function fitOf(tr, p) {
    p = p || hero(); if (!tr || !p) return null;
    var slots = (p.tree && p.tree.slots) || [];
    return (slots.indexOf(tr.id) >= 0 || (tr.cls && tr.cls === p.classId)) ? "match" : "other";
  }
  function fmt(t, v) { var s = String(t || ""); for (var k in v) s = s.split("{" + k + "}").join(v[k] == null ? "" : v[k]); return s; }
  /* kind "skill" (mods.skills) or "tree" (mods.treeSkills). Returns a String object (so callers can still escape it) with .fit */
  function skillLine(kind, id, n, p) {
    var c = SL(), line, fit = null;
    if (kind === "tree") {
      var tr = treeInfo(id), tn = tr ? tr.name : id;
      line = tr && tr.cls ? fmt(c.tree || "+{n} to {tree} Skills ({cls})", { n: n, tree: tn, cls: className(tr.cls) }) : fmt(c.treeBare || "+{n} to {tree} Skills", { n: n, tree: tn });
      fit = fitOf(tr, p);
    } else {
      var si = skillInfo(id);
      line = si.tree && si.tree.cls ? fmt(c.skill || "+{n} to {skill} ({tree} tree, {cls})", { n: n, skill: si.name, tree: si.tree.name, cls: className(si.tree.cls) }) : fmt(c.skillBare || "+{n} to {skill}", { n: n, skill: si.name });
      fit = fitOf(si.tree, p);
    }
    var o = new String(line); if (fit && c.enabled !== false) o.fit = fit; return o;
  }
  var cssDone = false;
  function css() {
    if (cssDone || !root.document || !root.document.head) return; cssDone = true;
    var c = SL(), col = c.colors || {}, st = root.document.createElement("style"); st.id = "ab-affixes-style";
    st.textContent = ".affix.skill-match,.detail .affix.skill-match,html .detail .detail-scroll .affix.skill-match{color:" + (col.match || "#6fdc7a") + " !important}" +
      ".affix.skill-other,.detail .affix.skill-other,html .detail .detail-scroll .affix.skill-other{color:" + (col.other || "#ff6a5a") + " !important}";
    root.document.head.appendChild(st);
  }
  var bound = false;
  function init() { css(); if (!bound && root.ABBus) { bound = true; ABBus.on("combat:killed", onKilled); } }
  if (root.document) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init(); }
  root.ABAffix = { cfg: P, onKilled: onKilled, init: init, pick: pick, weightOf: weightOf, slotClass: slotClass, sideCap: sideCap, sideRoom: sideRoom, skillLine: skillLine, skillInfo: skillInfo, treeInfo: treeInfo, fitOf: fitOf, className: className };
})(typeof window !== "undefined" ? window : globalThis);
