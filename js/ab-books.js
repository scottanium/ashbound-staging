/* v86 skill books (backbone). Data, rules and text: data/books.json (its "about" explains the design).
   Three book types: codex (alternate tree for your own class), grimoire (borrow another class's tree; that class's kit runs
   for it, js/ab-skilltree.js kitsOf), crown (rewrites the 40-point ultimate of one tree: a "crown~<book>~<tree>" tree that
   is the base tree with its ultimate node swapped). Reading: pick a slot, confirm, ABTree.replaceTree (free full respec).
   player.tree.books[slot] = {book, type, tier, origin} remembers what the slot held so Lye can restore it for gold.
   Books never add points: ABTree.totalPoints is level-based and untouched. Tier bonuses are level-gated. */
(function (root) {
  "use strict";
  var stats = { reads: 0, restores: 0, drops: 0 };
  var cache = {}, cssDone = false;
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return D().books || null; }
  function on() { var c = cfg(); return !!(c && c.enabled !== false); }
  function S() { return (cfg() || {}).strings || {}; }
  function str(k, v) { var s = S()[k] || ""; for (var n in (v || {})) s = s.split("{" + n + "}").join(String(v[n])); return s; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function T() { return root.ABTree; }
  function st() { return root.ASHBOUND && root.ASHBOUND.state; }
  function tiers() { return (cfg() || {}).tiers || []; }
  function tierOf(id) { var t = tiers(); for (var i = 0; i < t.length; i++) if (t[i].id === id) return t[i]; return t[0] || { id: "worn", name: "Worn", bonuses: [] }; }
  function books() { return (cfg() || {}).books || []; }
  function bookDef(id) { var b = books(); for (var i = 0; i < b.length; i++) if (b[i].id === id) return b[i]; return null; }
  function typeCfg(t) { return ((cfg() || {}).types || {})[t] || { name: t, short: t }; }
  function skillDef(id) { return (D().skills || []).find(function (s) { return s && s.id === id; }) || null; }
  function clsData(c) { return (D().skillTreesByClass || {})[c] || null; }
  function originalSlots(classId) { var d = clsData(classId); return d && Array.isArray(d.trees) ? d.trees.map(function (t) { return t.id; }) : []; }
  function className(c) { return ((S().classNames || {})[c]) || c; }
  /* which class's kit drives a tree (its own class, or kitClass for book trees) */
  function ownerOf(treeId) {
    var all = D().skillTreesByClass || {};
    for (var c in all) if ((all[c].trees || []).some(function (t) { return t.id === treeId; })) return c;
    var t = resolveTree(treeId); return (t && t.kitClass) || null;
  }
  /* tree ids that are not in class data: book trees (codex) and crowned trees */
  function resolveTree(id) {
    if (!id || !cfg()) return null;
    if (cache[id]) return cache[id];
    var b = books();
    for (var i = 0; i < b.length; i++) if (b[i].tree && b[i].tree.id === id) { cache[id] = Object.assign({}, b[i].tree, { book: b[i].id }); return cache[id]; }
    var m = /^crown~([^~]+)~(.+)$/.exec(id);
    if (m) {
      var bk = bookDef(m[1]), base = T() && T().treeDef(m[2]);
      if (!bk || !base) return null;
      var nodes = (base.nodes || []).map(function (n) { return n.ultimate ? { at: n.at, skill: bk.ultimate, ultimate: true, kind: ((skillDef(bk.ultimate) || {}).type === "passive" ? "passive" : "active") } : n; });
      cache[id] = Object.assign({}, base, { id: id, name: base.name + " " + (bk.treeSuffix || ""), nodes: nodes, crownOf: m[2], book: bk.id, kitClass: ownerOf(m[2]) });
      return cache[id];
    }
    return null;
  }
  /* v87 TTPC-95b: tier ladder + roll quality (data books.json roll) */
  function tierIndex(id) { var t = tiers(); for (var i = 0; i < t.length; i++) if (t[i].id === id) return i; return 0; }
  function rollCfg() { var r = (cfg() || {}).roll || {}; return { on: r.enabled !== false, min: r.min == null ? 0.8 : r.min, max: r.max == null ? 1 : r.max, step: r.step || 0.05 }; }
  function rollValue(rng) { var c = rollCfg(); if (!c.on) return c.max; var n = Math.round((c.max - c.min) / c.step), k = Math.floor((rng || Math.random)() * (n + 1)); return Math.round(Math.min(c.max, c.min + k * c.step) * 1000) / 1000; }
  function rollOf(x) { var c = rollCfg(); if (!c.on) return c.max; var v = x && typeof x.bookRoll === "number" ? x.bookRoll : x && typeof x.roll === "number" ? x.roll : c.max; return Math.max(c.min, Math.min(c.max, v)); }
  function r1(v) { return Math.round(v * 10) / 10; }
  function scaleBonus(b, roll) { var o = { level: b.level }; if (b.treeDamagePct) o.treeDamagePct = r1(b.treeDamagePct * roll); if (b.mods) { o.mods = {}; for (var k in b.mods) o.mods[k] = r1(b.mods[k] * roll); } return o; }
  function rec(p) { if (!p || !p.tree) return {}; if (!p.tree.books || typeof p.tree.books !== "object") p.tree.books = {}; return p.tree.books; }
  function treeName(id) { var t = T() && T().treeDef(id); return (t && t.name) || id; }
  function baseOf(id) { var t = resolveTree(id); return (t && t.crownOf) || id; }
  /* the tree this book puts into slot i, or {reason} */
  function resultTree(p, b, i) {
    var slots = p.tree.slots || [], cur = slots[i];
    if (b.type === "codex") {
      if (b.classId !== p.classId) return { reason: str("wrongClass") };
      return { id: b.tree.id };
    }
    if (b.type === "grimoire") {
      if (b.borrowClass === p.classId) return { reason: str("ownClass") };
      return { id: b.borrowTree };
    }
    if (b.type === "crown") return { id: "crown~" + b.id + "~" + baseOf(cur) };
    return { reason: "?" };
  }
  function bookOf(it) { return it && it.rarity === "book" ? bookDef(it.bookId) : null; }
  function choices(p, it) {
    var b = bookOf(it), out = [];
    if (!b || !p || !p.tree || !T() || !T().active(p)) return out;
    var slots = p.tree.slots || [];
    for (var i = 0; i < slots.length; i++) {
      var r = resultTree(p, b, i), ok = !r.reason && !!(T().treeDef(r.id));
      var why = r.reason || "";
      if (ok && slots.indexOf(r.id) >= 0) { ok = false; why = str("already"); }
      if (ok && b.type !== "crown" && slots.some(function (s, j) { return j !== i && baseOf(s) === r.id; })) { ok = false; why = str("already"); }
      out.push({ slot: i, cur: slots[i], name: treeName(slots[i]), pts: (p.tree.pts || {})[slots[i]] || 0, result: r.id || null, ok: ok, why: why });
    }
    return out;
  }
  function canRead(p, it) {
    var b = bookOf(it); if (!b) return { ok: false, reason: "?" };
    if (!p || !p.tree || !T() || !T().active(p)) return { ok: false, reason: str("noTrees") };
    var c = choices(p, it), any = c.filter(function (x) { return x.ok; });
    return any.length ? { ok: true, choices: c } : { ok: false, reason: (c[0] && c[0].why) || str("already"), choices: c };
  }
  function takeOne(p, it) {
    var grids = [p.inventory, p.stash].filter(Boolean);
    for (var g = 0; g < grids.length; g++) {
      var k = grids[g].items.indexOf(it); if (k < 0) k = grids[g].items.findIndex(function (x) { return x.uid === it.uid; });
      if (k >= 0) { var x = grids[g].items[k]; if ((x.qty || 1) > 1) x.qty -= 1; else grids[g].items.splice(k, 1); return true; }
    }
    return false;
  }
  function read(p, it, i) {
    var b = bookOf(it); if (!b) return { ok: false, reason: "?" };
    var c = choices(p, it)[i]; if (!c || !c.ok) return { ok: false, reason: (c && c.why) || "?" };
    var r = rec(p), orig = (r[i] && r[i].origin) || originalSlots(p.classId)[i] || c.cur, old = c.name;
    if (!takeOne(p, it)) return { ok: false, reason: str("carry") || "Carry the book in your pack." };
    if (!T().replaceTree(p, i, c.result)) return { ok: false, reason: "?" };
    r[i] = { book: b.id, type: b.type, tier: it.bookTier || "worn", origin: orig, level: p.level || 1, roll: rollOf(it) };
    stats.reads++;
    return { ok: true, toast: str("readToast", { "new": treeName(c.result), old: old }) };
  }
  function scribeCost(p) { var s = (cfg() || {}).scribe || {}; return Math.round((s.base || 0) + (s.perLevel || 0) * ((p && p.level) || 1)); }
  function restore(p, i) {
    var r = rec(p), x = r[i]; if (!x) return { ok: false, reason: str("scribeNone") };
    var cost = scribeCost(p);
    if ((p.gold || 0) < cost) return { ok: false, reason: str("scribeGold", { orig: treeName(x.origin), cost: cost }) };
    if ((p.tree.slots || []).indexOf(x.origin) >= 0 && p.tree.slots[i] !== x.origin) return { ok: false, reason: str("already") };
    if (!T().replaceTree(p, i, x.origin)) return { ok: false, reason: "?" };
    p.gold -= cost; delete r[i]; stats.restores++;
    return { ok: true, toast: str("scribeToast", { orig: treeName(x.origin) }) };
  }
  /* tier bonuses for a tree in a slot, level-gated */
  function slotOf(p, treeId) { return p && p.tree ? (p.tree.slots || []).indexOf(treeId) : -1; }
  function tierBonus(p, treeId) {
    var out = { dmg: 0, mods: {} }, i = slotOf(p, treeId), x = i >= 0 ? rec(p)[i] : null;
    if (!x) return out;
    var rl = rollOf(x);
    (tierOf(x.tier).bonuses || []).forEach(function (b0) {
      if ((p.level || 1) < (b0.level || 1)) return; var b = scaleBonus(b0, rl);
      out.dmg += b.treeDamagePct || 0;
      for (var k in (b.mods || {})) out.mods[k] = (out.mods[k] || 0) + b.mods[k];
    });
    return out;
  }
  function treeDamagePct(p, t) { return on() && t ? tierBonus(p, t.id).dmg : 0; }
  /* v88g (Scott chose option B): Heart of the Pyre dmgMul is a multiplier after additive edmg. ranks (optional) is the effective rank bag from Jo (items / all-skills). */
  function mulAt(spec, r) {
    if (!spec) return 1;
    var t = Array.isArray(spec) ? spec : spec.byRank;
    if (t && t.length) { r = Math.max(0, Math.min(r, t.length - 1)); return t[r] != null ? t[r] : 1; }
    if (spec.atMax && spec.maxRank) return 1 + (spec.atMax - 1) * (Math.max(0, r) / spec.maxRank);
    if (spec.perRank) return 1 + spec.perRank * Math.max(0, r);
    return 1;
  }
  function dmgMulApplies() {
    /* v88h: Heart (or any book skill with dmgMul) says where the multiplier lands. physical = weapon phys only; all = also elemental (v88g). */
    var list = (D().skills || []);
    for (var i = 0; i < list.length; i++) {
      var sp = list[i] && list[i].dmgMul; if (!sp) continue;
      return (Array.isArray(sp) ? "physical" : (sp.appliesTo || "physical"));
    }
    return "physical";
  }
  function dmgMul(p, ranks) {
    if (!on() || !p) return 1;
    var mul = 1, seen = {};
    function add(id, r) {
      if (!id || seen[id] || !(r > 0)) return;
      var d = skillDef(id); if (!d || !d.dmgMul) return;
      seen[id] = 1; mul *= mulAt(d.dmgMul, r);
    }
    if (ranks) { for (var k in ranks) add(k, ranks[k]); }
    else {
      (p.tree && p.tree.slots || []).forEach(function (id) {
        var t = T() && T().treeDef(id); if (!t) return;
        (t.nodes || []).forEach(function (n) { add(n.skill, (p.skills && p.skills[n.skill]) || 0); });
      });
    }
    return mul;
  }
  function fillNote(d, text, rank) {
    if (!text || text.indexOf("{") < 0) return text;
    var spec = d && d.dmgMul, mul = mulAt(spec, rank || 0), mx = 1, mr = 0;
    if (spec) {
      var t = Array.isArray(spec) ? spec : spec.byRank;
      if (t && t.length) { mr = t.length - 1; mx = t[mr]; }
      else if (spec.atMax && spec.maxRank) { mx = spec.atMax; mr = spec.maxRank; }
    }
    function fmt(n) { n = Math.round(n * 100) / 100; return String(n); }
    return String(text).split("{dmgMul}").join(fmt(mul)).split("{dmgMulMax}").join(fmt(mx)).split("{dmgMulMaxRank}").join(String(mr));
  }
  function sheetMods(p, m) {
    if (!on() || !p || !p.tree) return m;
    (p.tree.slots || []).forEach(function (id) {
      var tb = tierBonus(p, id); for (var k in tb.mods) m[k] = (m[k] || 0) + tb.mods[k];
      var t = T().treeDef(id); if (!t) return;
      (t.nodes || []).forEach(function (n) {
        var d = skillDef(n.skill), r = (p.skills && p.skills[n.skill]) || 0;
        if (!d || !d.bookMods || !(r > 0)) return;
        for (var q in d.bookMods) m[q] = (m[q] || 0) + d.bookMods[q] * r;
      });
    });
    return m;
  }
  // r441: display-only definitions for book skills while legacy books are disabled.
  var displayBooks = {};
  function displaySkill(id) {
    var d = skillDef(id); if (d) return d;
    if (displayBooks[id]) return displayBooks[id];
    var list = ((cfg() || {}).skills || {}).list || [];
    var b = list.find(function (x) { return x && x.id === id; }); if (!b) return null;
    var base = skillDef(b.base) || {};
    d = Object.assign({}, JSON.parse(JSON.stringify(base)), { tree: true, book: true, reqLevel: 1 }, JSON.parse(JSON.stringify(b)));
    displayBooks[id] = d;
    return d;
  }
  function displayText(d) {
    if (!d) return "";
    if (T() && typeof T().rankLines === "function") {
      try {
        var rendered = T().rankLines(d, 1).filter(function (l) { return typeof l === "string" && l.trim(); });
        if (root.ABSkillTip && root.ABSkillTip.tokLine) {
          var ss = st(), pp = ss && ss.player, tt = null;
          var allTrees = D().skillTreesByClass || {}, candidates = [];
          for (var cc in allTrees) candidates = candidates.concat(allTrees[cc].trees || []);
          books().forEach(function (bk) { if (bk.tree) candidates.push(bk.tree); });
          for (var ci = 0; ci < candidates.length && !tt; ci++) {
            if ((candidates[ci].nodes || []).some(function (nd) { return nd.skill === d.id; })) tt = candidates[ci];
          }
          rendered = rendered.map(function (l) { return root.ABSkillTip.tokLine({ e: ss, d: d, p: pp, tree: tt }, l, 1); });
        }
        if (rendered.length && !rendered.some(function (l) { return /\{[A-Za-z_][\w.]*%?\}/.test(l); })) {
          var joined = rendered.join(" ");
          var active = d.behavior !== "passive" && d.type !== "passive";
          var A1 = root.ASHBOUND, s1 = A1 && A1.state;
          if (active && root.ABHitEst && root.ABHitEst.parts && s1 && !/\d(?:[.,]\d+)?\s*[–-]\s*\d/.test(joined)) {
            var z1 = root.ABHitEst.parts(s1, d, 1);
            if (z1 && Array.isArray(z1.total) && z1.total[1] > 0) joined += " Rank 1: " + Math.round(z1.total[0]) + "–" + Math.round(z1.total[1]) + " damage.";
          }
          return joined;
        }
      } catch (e) {}
    }
    var notes = (d.notes || []).filter(Boolean), text = notes.length ? notes.join(" ") : (d.about || "");
    text = fillNote(d, text, 1);
    if (T() && T().tools && T().tools.fillParams) text = T().tools.fillParams(d, text, 1);
    var pr = d.params || {}, bits = [];
    if (d.type === "passive" && pr.perRank && !/\d/.test(text)) {
      var names = { defense: " armor", life: " life", attackSpeed: "% attack speed", fireDamagePercent: "% fire damage" };
      for (var k in pr.perRank) if (typeof pr.perRank[k] === "number" && names[k]) bits.push("+" + pr.perRank[k] + names[k]);
      if (bits.length) text += " Each rank adds " + bits.join(", ") + ".";
    }
    if (d.behavior !== "passive" && d.type !== "passive" && T() && T().tools && d.about && !/\d/.test(text)) {
      try {
        var A = root.ASHBOUND, s = A && A.state, z = root.ABHitEst && root.ABHitEst.parts ? root.ABHitEst.parts(s, d, 1) : null;
        if (z && Array.isArray(z.total) && z.total[1] > 0) text += " Rank 1: " + Math.round(z.total[0]) + "–" + Math.round(z.total[1]) + " damage.";
      } catch (e) {}
    }
    return text;
  }

  /* items */
  function uid() { return "bk" + Math.random().toString(36).slice(2, 10); }
  function make(bookId, tierId, ilvl, roll) {
    var b = bookDef(bookId); if (!b) return null; var t = tierOf(tierId);
    var it = { uid: uid(), rarity: "book", bookId: b.id, bookTier: t.id, tier: t.rank || "magic", name: t.name + " " + b.name, w: 1, h: 1, ilvl: ilvl || 1, identified: true, slot: null, qty: 1, flavor: b.flavor || "" };
    if ((t.bonuses || []).length && rollCfg().on) it.bookRoll = typeof roll === "number" ? Math.max(rollCfg().min, Math.min(rollCfg().max, roll)) : rollCfg().max;
    return it;
  }
  function usable(p, b) {
    if (!p || !T() || !T().supports(p.classId)) return false;
    if (b.type === "codex") return b.classId === p.classId;
    if (b.type === "grimoire") return b.borrowClass !== p.classId;
    return b.type === "crown";
  }
  function pickW(rng, list, w) { var tot = 0; list.forEach(function (x) { tot += w(x); }); var r = rng() * tot; for (var i = 0; i < list.length; i++) { r -= w(list[i]); if (r < 0) return list[i]; } return list[list.length - 1]; }
  function roll(mlvl, rng, p) {
    if (!on()) return null;
    rng = rng || Math.random; p = p || (st() && st().player);
    var c = cfg() || {}, dr = c.drops || {}, tw = dr.typeWeight || {};
    var pool = books().filter(function (b) { return usable(p, b) && (tw[b.type] || 0) > 0; });
    var ts = tiers().filter(function (t) { return (t.minMlvl || 1) <= (mlvl || 1); });
    if (!pool.length || !ts.length) return null;
    var b = pickW(rng, pool, function (x) { return tw[x.type] || 0; }), t = pickW(rng, ts, function (x) { return x.weight || 0; });
    return make(b.id, t.id, mlvl, rollValue(rng));
  }
  /* index.html ds: maybe add one book to a kill's drops */
  function drop(list, mon, rng) {
    if (!on() || !mon) return;
    var dr = (cfg() || {}).drops || {}, ml = mon.mlvl || 1; rng = rng || Math.random;
    if (ml < (dr.minMlvl || 1)) return;
    var rk = mon.rank === "boss" ? "boss" : mon.rank === "elite" ? "elite" : mon.rank === "champion" ? "champion" : "normal";
    var ch = (dr.chance || {})[rk] || 0;
    if (!(rng() < ch)) return;
    var it = roll(root.abPlayerDropCtx ? root.abPlayerDropCtx.level : ml, rng); if (it) { list.push(it); stats.drops++; }
  }
  /* same book + tier stacks in one cell (index.html q) */
  function stackInto(grid, it) {
    if (!it || it.rarity !== "book" || !grid || !Array.isArray(grid.items)) return false;
    var m = grid.items.find(function (x) { return x && x !== it && x.uid !== it.uid && x.rarity === "book" && x.bookId === it.bookId && x.bookTier === it.bookTier && rollOf(x) === rollOf(it); });
    if (!m) return false;
    m.qty = (m.qty || 1) + (it.qty || 1); return true;
  }
  function price(it) { var p = (cfg() || {}).price || {}, i = tiers().findIndex(function (t) { return t.id === it.bookTier; }); return Math.round((p.base || 60) + (p.perTier || 90) * Math.max(0, i)); }
  function icon(it) {
    var t = tierOf(it.bookTier), col = t.color || "#d8c49a", b = bookOf(it) || {}, gl = b.type === "grimoire" ? "#7fc8ff" : b.type === "crown" ? "#ffd25a" : "#ff8a4a";
    var q = (it.qty || 1) > 1 ? '<b class="bk-qty">' + esc(str("qty", { n: it.qty })) + "</b>" : "";
    css();
    return '<svg class="bk-ico" viewBox="0 0 32 32" aria-hidden="true"><path d="M6 5h16a4 4 0 0 1 4 4v18H10a4 4 0 0 1-4-4z" fill="#3a2a1c" stroke="' + col + '" stroke-width="1.6"/>' +
      '<path d="M10 27a4 4 0 0 1 0-8h16" fill="none" stroke="' + col + '" stroke-width="1.4"/><rect x="9" y="8" width="13" height="9" rx="1.5" fill="none" stroke="' + col + '" stroke-width="1"/>' +
      (b.type === "crown" ? '<path d="M11 15l2-5 2.5 3 2.5-3 2 5z" fill="' + gl + '"/>' : '<circle cx="15.5" cy="12.5" r="2.6" fill="' + gl + '"/>') + "</svg>" + q;
  }
  function kindLine(it) { var b = bookOf(it) || {}; return str("kindLine", { tier: tierOf(it.bookTier).name, type: typeCfg(b.type).name, n: tierIndex(it.bookTier) + 1, total: tiers().length }); }
  function tierHtml(it) {
    var t = tierOf(it.bookTier), h = '<div class="small bk-tierlbl" style="color:' + esc(t.color || "") + '">' + esc(str("tierLabel", { tier: t.name, n: tierIndex(it.bookTier) + 1, total: tiers().length })) + "</div>";
    if ((t.bonuses || []).length && rollCfg().on) {
      var c = rollCfg(), pct = Math.round(100 * rollOf(it) / (c.max || 1));
      h += '<div class="small bk-roll"><span>' + esc(str("rollLine", { pct: pct })) + '</span><i class="bk-rollbar"><b style="width:' + pct + "%;background:" + esc(t.color || "#d8c49a") + '"></b></i></div>';
    }
    return h;
  }
  function trunc(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "\u2026" : s; }
  function previewHtml(it) {
    var b = bookOf(it), s = st(), p = s && s.player, h = ['<div class="bk-prev">'], n = ((cfg() || {}).preview || {}).aboutChars || 52;
    var tr = b.type === "codex" ? b.tree : b.type === "grimoire" ? (T() && T().treeDef(b.borrowTree)) : null;
    if (tr) {
      h.push('<div class="small bk-prev-h">' + esc(str("previewHead", { tree: tr.name })) + "</div><div class=\"bk-prev-grid\">");
      (tr.nodes || []).forEach(function (nd) { var d = displaySkill(nd.skill) || {};
        h.push('<div class="bk-prev-row' + (nd.ultimate ? " ult" : "") + '"><b>' + esc(str("previewAt", { at: nd.at })) + "</b> <span class=\"nm\">" + esc(d.name || nd.skill) + (nd.ultimate ? " \u2605" : "") + '</span> <span class="ab">' + esc(displayText(d)) + "</span></div>"); });
      h.push("</div>");
    }
    if (b.type === "crown") {
      var u = displaySkill(b.ultimate) || {};
      h.push('<div class="small bk-prev-h">' + esc(str("previewCrownHead")) + "</div>");
      var slots = (p && p.tree && p.tree.slots) || [];
      slots.forEach(function (id) { var base = T() && T().treeDef(baseOf(id)); if (!base) return; var un = (base.nodes || []).find(function (x) { return x.ultimate; }); var od = un ? displaySkill(un.skill) || {} : {};
        h.push('<div class="bk-prev-row before"><b>' + esc(str("previewBefore", { tree: base.name })) + '</b> <span class="nm">' + esc(od.name || (un && un.skill) || "?") + '</span> <span class="ab">' + esc(displayText(od)) + "</span></div>"); });
      h.push('<div class="bk-prev-row after"><b>' + esc(str("previewAfter")) + '</b> <span class="nm">' + esc(u.name || b.ultimate) + ' \u2605</span> <span class="ab">' + esc(displayText(u)) + "</span></div>");
    }
    h.push('<div class="small muted">' + esc(str("previewNote")) + "</div>");
    h.push('<button type="button" data-inline="1" class="bk-opt bk-prevbtn" data-act="book-preview" data-uid="' + esc(it.uid) + '">' + esc(str("previewBack")) + "</button></div>");
    return h.join("");
  }
  function bonusText(b, tree) {
    var parts = [];
    if (b.treeDamagePct) parts.push(str("treeDamage", { n: b.treeDamagePct, tree: tree }));
    var names = { life: "life", defense: "armor", crit: "% crit", ias: "% attack speed", frw: "% move speed", fres: "% fire resist", lifeRegen: "life per second", mana: "Focus", manaRegen: "Focus per second", edmg: "% damage" };
    for (var k in (b.mods || {})) { var nm = names[k] || k; parts.push("+" + b.mods[k] + (nm.charAt(0) === "%" ? nm : " " + nm)); }
    return parts.join(", ");
  }
  function cardHtml(it) {
    var b = bookOf(it); if (!b) return "";
    css();
    var s = st(), p = s && s.player, h = [], t = tierOf(it.bookTier);
    var treeLabel = b.type === "codex" ? b.tree.name : b.type === "grimoire" ? treeName(b.borrowTree) : "";
    h.push('<div class="bk-card">');
    var rd = s && s.ui && s.ui.bookRead, picking = !!(rd && rd.uid === it.uid && p);
    if (picking) {
      var cs = choices(p, it);
      if (rd.slot == null) {
        h.push('<div class="bk-pick"><div class="small"><strong>' + esc(str("pick")) + "</strong></div>");
        cs.forEach(function (c) { h.push('<button type="button" data-inline="1" class="bk-opt bk-slot" data-act="book-slot" data-uid="' + esc(it.uid) + '" data-index="' + c.slot + '"' + (c.ok ? "" : ' disabled title="' + esc(c.why) + '"') + ">" + esc(str("pickPts", { name: c.name, pts: c.pts })) + (c.ok ? "" : " · " + esc(c.why)) + "</button>"); });
        h.push('<button type="button" data-inline="1" class="bk-opt bk-no" data-act="book-cancel">' + esc(str("no")) + "</button></div>");
      } else {
        var c = cs[rd.slot], r = rec(p)[rd.slot], orig = (r && r.origin) || originalSlots(p.classId)[rd.slot];
        h.push('<div class="bk-pick"><div class="small bk-confirm">' + esc(str("confirm", { old: c ? c.name : "?", "new": c ? treeName(c.result) : "?", orig: treeName(orig) })) + "</div>");
        h.push('<button type="button" data-inline="1" class="bk-opt bk-yes" data-act="book-confirm" data-uid="' + esc(it.uid) + '" data-index="' + rd.slot + '">' + esc(str("yes")) + "</button>");
        h.push('<button type="button" data-inline="1" class="bk-opt bk-no" data-act="book-cancel">' + esc(str("no")) + "</button></div>");
      }
    }
    var prev = !picking && s && s.ui && s.ui.bookPreview === it.uid;
    if (prev) { h.push(tierHtml(it)); h.push(previewHtml(it)); }
    if (!picking && !prev) {
    h.push(tierHtml(it));
    h.push('<div class="small">' + esc(typeCfg(b.type).about) + "</div>");
    if (b.type === "codex") h.push('<div class="small">' + esc(str("teaches", { tree: b.tree.name })) + "</div>");
    if (b.type === "grimoire") h.push('<div class="small">' + esc(str("teaches", { tree: treeLabel })) + " " + esc(str("borrow", { cls: className(b.borrowClass) })) + "</div>");
    if (b.type === "crown") { var u = displaySkill(b.ultimate); h.push('<div class="small">' + esc(str("crownLine", { ult: (u && u.name) || b.ultimate })) + "</div>"); }
    var tr = b.type === "codex" ? b.tree : b.type === "grimoire" ? (T() && T().treeDef(b.borrowTree)) : null;
    if (tr) h.push('<div class="small muted bk-nodes">' + tr.nodes.map(function (n) { var d = displaySkill(n.skill); return esc((d && d.name) || n.skill) + (n.ultimate ? " ★" : ""); }).join(" · ") + "</div>");
    h.push('<div class="small muted">' + esc(str("rules")) + "</div>");
    var bs = t.bonuses || [];
    h.push('<div class="small bk-tier" style="color:' + esc(t.color || "") + '">' + esc(bs.length ? str("tierHead", { tier: t.name }) : str("tierNone")) + "</div>");
    var rl0 = rollOf(it);
    bs.forEach(function (x0) {
      var x = scaleBonus(x0, rl0), lock = p && (p.level || 1) < (x.level || 1);
      bonusText(x, treeLabel || "tree").split(", ").forEach(function (piece, pi) {
        var txt = pi === 0 ? str("tierLine", { level: x.level, text: piece }) : piece;
        h.push('<div class="small bk-bonus' + (pi ? " bk-bonus-cont" : "") + (lock ? " muted" : " good") + '">' + esc(txt) + (!pi && lock ? " " + esc(str("locked", { level: x.level })) : "") + "</div>");
      });
    });
    h.push('<button type="button" data-inline="1" class="bk-opt bk-prevbtn" data-act="book-preview" data-uid="' + esc(it.uid) + '">' + esc(str("preview")) + "</button>");
    }
    h.push("</div>");
    return h.join("");
  }
  /* the Read button (item card action row) */
  function actionHtml(it, where) {
    if (!bookOf(it) || (where !== "inventory" && where !== "stash")) return "";
    var s = st(), p = s && s.player, c = canRead(p, it);
    css(); // v87: data-card-primary keeps Read in the card's action row beside Drop (js/ab-itembox.js isPrimary)
    return '<button type="button" class="btn slim primary equip-btn bk-read" data-card-primary="1" data-act="book-read" data-uid="' + esc(it.uid) + '"' + (c.ok ? "" : ' disabled title="' + esc(c.reason) + '"') + ">" + esc(str("read")) + (c.ok ? "" : '<span class="bk-why">' + esc(c.reason) + "</span>") + "</button>";
  }
  function findIt(p, u) { var g = [p.inventory, p.stash].filter(Boolean); for (var i = 0; i < g.length; i++) { var x = g[i].items.find(function (y) { return y.uid === u; }); if (x) return x; } return null; }
  function handleAct(name, t, s) {
    if (!/^book-/.test(name || "")) return null;
    var p = s.player; s.ui = s.ui || {};
    if (name === "book-cancel") { s.ui.bookRead = null; return { save: false }; }
    if (name === "book-preview") { // v87b: open the real skill tree screen on the book's tree, read-only (ABTree.previewOpen); nothing in the save changes
      var pit = t && t.uid ? findIt(p, t.uid) : null, pb = pit ? bookOf(pit) : null; s.ui.bookRead = null;
      if (pb && T() && T().previewOpen && T().active(p)) {
        var sl = pb.type === "codex" ? [pb.tree.id] : pb.type === "grimoire" ? [pb.borrowTree] : (p.tree.slots || []).map(function (id) { return "crown~" + pb.id + "~" + baseOf(id); });
        sl = sl.filter(function (id) { return !!T().treeDef(id); });
        var focus = pb.type === "crown" ? pb.ultimate : null;
        if (sl.length && T().previewOpen(s, { book: pb.id, name: pit.name, uid: pit.uid, slots: sl, focus: focus })) return { save: false };
      }
      s.ui.bookPreview = s.ui.bookPreview === (t && t.uid) ? null : (t && t.uid) || null; return { save: false }; // fallback: the inline list (no trees)
    }
    var it = t && t.uid ? findIt(p, t.uid) : null;
    if (name === "book-read") { if (!it) return { toast: "?", kind: "bad" }; var c = canRead(p, it); if (!c.ok) return { toast: c.reason, kind: "bad", save: false }; s.ui.bookRead = { uid: it.uid, slot: null }; return { save: false }; }
    if (name === "book-slot") { if (!it) return { toast: "?", kind: "bad" }; s.ui.bookRead = { uid: it.uid, slot: Number(t.index) }; return { save: false }; }
    if (name === "book-confirm") {
      if (!it) return { toast: "?", kind: "bad" };
      var r = read(p, it, Number(t.index)); s.ui.bookRead = null;
      if (!r.ok) return { toast: r.reason, kind: "bad" };
      s.ui.selected = null; if (root.ASHBOUND && root.ASHBOUND.recalc) root.ASHBOUND.recalc();
      return { toast: r.toast, kind: "good" };
    }
    if (name === "book-restore") { var q = restore(p, Number(t.index)); if (!q.ok) return { toast: q.reason, kind: "bad" }; if (root.ASHBOUND && root.ASHBOUND.recalc) root.ASHBOUND.recalc(); return { toast: q.toast, kind: "good" }; }
    return null;
  }
  /* Lye's panel */
  function scribeHtml() {
    if (!on()) return ""; var s = st(), p = s && s.player; if (!p || !p.tree) return "";
    var r = rec(p), ks = Object.keys(r), h = ['<div class="bk-scribe"><p class="small">' + esc(str("scribeHead")) + "</p>"];
    if (!ks.length) h.push('<p class="small muted">' + esc(str("scribeNone")) + "</p>");
    var cost = scribeCost(p);
    ks.forEach(function (i) {
      var x = r[i], now = treeName(p.tree.slots[i]), o = treeName(x.origin);
      h.push('<p class="small">' + esc(str("scribeRow", { now: now, orig: o })) + "</p>");
      h.push('<button class="btn" data-act="book-restore" data-index="' + esc(i) + '"' + ((p.gold || 0) < cost ? ' disabled title="' + esc(str("scribeGold", { orig: o, cost: cost })) + '"' : "") + ">" + esc(str("scribeBtn", { orig: o, cost: cost })) + "</button>");
    });
    h.push("</div>");
    return h.join("");
  }
  /* save: fill-missing p.tree.books; a slot whose tree no longer resolves (book data removed) goes back to its class tree
     (points come back free). Idempotent, no version bump. */
  function migrateSave(e) {
    if (!on()) return e;
    var p = e && e.player; if (!p || !p.tree || !Array.isArray(p.tree.slots)) return e;
    var r = rec(p), orig = originalSlots(p.classId), fixed = false;
    p.tree.slots.forEach(function (id, i) {
      if (T() && T().treeDef(id)) return;
      var back = (r[i] && r[i].origin) || orig[i]; if (!back) return;
      delete p.tree.pts[id]; p.tree.slots[i] = back; p.tree.pts[back] = 0; delete r[i]; fixed = true;
    });
    if (fixed && T()) { for (var k in p.tree.pts) p.tree.pts[k] = 0; T().derive && T().derive(p); }
    return e;
  }
  function css() {
    if (cssDone || typeof document === "undefined") return; cssDone = true;
    var el = document.createElement("style"); el.id = "ab-books-css";
    el.textContent = ".bk-ico{width:100%;height:100%;display:block}.bk-qty{position:absolute;right:2px;bottom:1px;font:700 10px/1 var(--sans,sans-serif);color:#fff;text-shadow:0 0 2px #000,0 0 2px #000;z-index:4;pointer-events:none}" +
      ".bk-card{margin-top:4px}.bk-card .small{margin:2px 0}.bk-pick{margin-top:6px;display:flex;flex-direction:column;gap:4px}.bk-opt{min-height:44px;width:100%;padding:6px 10px;border:1px solid #8d6a3c;border-radius:6px;background:#2a1c12;color:#f1e2c2;font:600 13px/1.2 var(--sans,sans-serif);text-align:left}.bk-opt:disabled{opacity:.45}.bk-yes{background:#5a2c10;border-color:#ffb060;color:#fff}.bk-no{text-align:center}.bk-pick{display:grid;grid-template-columns:1fr 1fr;gap:6px}.bk-pick>div{grid-column:1/-1}.bk-confirm{color:#ffd9a0}.bk-read{flex-direction:column}.bk-read .bk-why{display:block;font:600 11px/1.15 var(--sans,sans-serif);opacity:.9;margin-top:2px;text-transform:none;letter-spacing:0}.bk-scribe{margin:6px 0}.bk-tierlbl{font-weight:700;letter-spacing:.02em}.bk-roll{display:flex;align-items:center;justify-content:center;gap:6px}.bk-rollbar{display:inline-block;width:70px;height:5px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden;font-style:normal}.bk-rollbar b{display:block;height:100%}.bk-prevbtn{min-height:36px;margin-top:4px;text-align:center}.bk-prev-h{font-weight:700;color:#ffd9a0}.bk-prev-grid{display:grid;grid-template-columns:1fr 1fr;gap:1px 8px}.bk-prev-row{font:500 11px/1.3 var(--sans,sans-serif);text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bk-prev-row b{color:#ffb060;display:inline-block;min-width:16px}.bk-prev-row .nm{color:#f1e2c2;font-weight:700}.bk-prev-row .ab{color:#b8a888}.bk-prev-row.ult .nm,.bk-prev-row.after .nm{color:#ffd25a}.bk-prev-row.before .nm{color:#9b8f78;text-decoration:line-through}";
    (document.head || document.documentElement).appendChild(el);
  }
  root.ABBooks = { cfg: cfg, on: on, tiers: tiers, tierOf: tierOf, bookDef: bookDef, resolveTree: resolveTree, ownerOf: ownerOf, choices: choices, canRead: canRead, read: read,
    displaySkill: displaySkill, displayText: displayText, restore: restore, scribeCost: scribeCost, tierBonus: tierBonus, treeDamagePct: treeDamagePct, dmgMul: dmgMul, dmgMulApplies: dmgMulApplies, mulAt: mulAt, fillNote: fillNote, sheetMods: sheetMods, make: make, roll: roll, drop: drop,
    stackInto: stackInto, price: price, icon: icon, kindLine: kindLine, cardHtml: cardHtml, actionHtml: actionHtml, handleAct: handleAct, scribeHtml: scribeHtml,
    migrateSave: migrateSave, originalSlots: originalSlots, rec: rec, stats: stats, rollOf: rollOf, rollValue: rollValue, tierIndex: tierIndex, previewHtml: previewHtml };
})(typeof window !== "undefined" ? window : self);
