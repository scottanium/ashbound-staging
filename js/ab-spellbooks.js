/* r429 phase 2: cross-class spell books. Design: docs/r429-notes/DESIGN.md.
   One extremely rare book per skill tree. Reading one adds that tree as a 4th tree (player.tree.slots gets a 4th id,
   0 points, shared point pool). Only one book tree at a time. Lye's "Forget borrowed tree" removes it and refunds its points.
   Save: player.tree.books.extra = { tree, book }. Missing = no borrowed tree. SAVE_VERSION stays 9. Old saves load unchanged. */
(function (root) {
  "use strict";
  var TREES = [
    ["brand", "Brand", "cinder_warden"], ["ember", "Ember", "cinder_warden"], ["warden", "Warden", "cinder_warden"],
    ["call", "Call", "reed_caller"], ["tide", "Tide", "reed_caller"], ["bond", "Bond", "reed_caller"],
    ["bell", "Bell", "bell_chanter"], ["hymn", "Hymn", "bell_chanter"], ["keep", "Keep", "bell_chanter"],
    ["edge", "Edge", "salt_reaver"], ["tempo", "Tempo", "salt_reaver"], ["vein", "Vein", "salt_reaver"],
    ["snare", "Snare", "briar_stalker"], ["venom", "Venom", "briar_stalker"], ["hide", "Hide", "briar_stalker"]
  ];
  var DROPS = { chance: { normal: 0.0001, champion: 0.0004, elite: 0.001, boss: 0.008 }, riftMinTier: 20 };
  var stats = { drops: 0, learned: 0, forgotten: 0, err: 0 };
  function S() { return root.ASHBOUND && root.ASHBOUND.state; }
  function T() { return root.ABTree; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function treeInfo(id) { for (var i = 0; i < TREES.length; i++) if (TREES[i][0] === id) return { id: id, name: TREES[i][1], cls: TREES[i][2] }; return null; }
  function bookName(id) { var t = treeInfo(id); return "Spellbook of the " + (t ? t.name : id); }
  function uid() { return "sb" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
  function make(treeId) {
    var t = treeInfo(treeId); if (!t) return null;
    return { uid: uid(), rarity: "book", spellTree: treeId, name: bookName(treeId), w: 1, h: 1, ilvl: 1, identified: true, slot: null, qty: 1 };
  }
  function isBook(it) { return !!(it && it.rarity === "book" && it.spellTree && treeInfo(it.spellTree)); }
  function extra(p) { return p && p.tree && p.tree.books && p.tree.books.extra && p.tree.books.extra.tree ? p.tree.books.extra : null; }
  function slots(p) { return (p && p.tree && p.tree.slots) || []; }
  function ownTree(p, id) {
    var all = (root.ASHBOUND_DATA || {}).skillTreesByClass || {}, c = all[p.classId];
    return !!(c && (c.trees || []).some(function (t) { return t.id === id; }));
  }
  function canLearn(p, it) {
    if (!isBook(it)) return { ok: false, reason: "Not a spellbook." };
    if (!p || !p.tree || !Array.isArray(p.tree.slots)) return { ok: false, reason: "No skill trees." };
    var ex = extra(p);
    if (ex) return { ok: false, reason: "You already learned " + (treeInfo(ex.tree) || {}).name + ". Forget it at Lye first." };
    if (slots(p).indexOf(it.spellTree) >= 0 || ownTree(p, it.spellTree)) return { ok: false, reason: "You already have this tree." };
    if (slots(p).length >= 4) return { ok: false, reason: "You already learned a borrowed tree. Forget it at Lye first." };
    return { ok: true };
  }
  function findIt(p, u) {
    var g = [p.inventory, p.stash].filter(Boolean);
    if (p.stashTabs && Array.isArray(p.stashTabs)) g = g.concat(p.stashTabs);
    else if (p.stashTabs && Array.isArray(p.stashTabs.tabs)) g = g.concat(p.stashTabs.tabs);
    for (var i = 0; i < g.length; i++) { var x = (g[i].items || []).find(function (y) { return y && y.uid === u; }); if (x) return { item: x, grid: g[i] }; }
    return null;
  }
  function learn(p, it) {
    var c = canLearn(p, it); if (!c.ok) return c;
    var f = findIt(p, it.uid); if (!f) return { ok: false, reason: "That book is not in your pack or stash." };
    p.tree.slots.push(it.spellTree);
    p.tree.pts = p.tree.pts || {}; p.tree.pts[it.spellTree] = p.tree.pts[it.spellTree] || 0;
    p.tree.books = p.tree.books || {};
    p.tree.books.extra = { tree: it.spellTree, book: it.spellTree };
    if ((f.item.qty || 1) > 1) f.item.qty -= 1; else f.grid.items = f.grid.items.filter(function (x) { return x !== f.item; });
    stats.learned++;
    try { if (T() && T().derive) T().derive(p); } catch (e) {}
    try { if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc(); } catch (e) {}
    return { ok: true, toast: "Learned " + treeInfo(it.spellTree).name + " as a fourth tree.", kind: "good" };
  }
  function forgetCost(p) { return Math.round(200 + 40 * ((p && p.level) || 1)); }
  function forget(p) {
    var ex = extra(p); if (!ex) return { ok: false, reason: "No borrowed tree to forget." };
    var cost = forgetCost(p);
    if ((p.gold || 0) < cost) return { ok: false, reason: "Need " + cost + " gold." };
    p.gold -= cost;
    var id = ex.tree;
    p.tree.slots = p.tree.slots.filter(function (x) { return x !== id; });
    if (p.tree.pts) delete p.tree.pts[id];
    delete p.tree.books.extra;
    var td = T() && T().treeDef ? T().treeDef(id) : null, ids = td ? (td.nodes || []).map(function (n) { return n.skill; }) : [];
    var sid = function (b) { return b && typeof b === "object" ? (b.id || b.skill || b.skillId) : b; };
    if (Array.isArray(p.bar)) p.bar = p.bar.map(function (b) { return ids.indexOf(sid(b)) >= 0 ? null : b; });
    if (Array.isArray(p.barMemory)) p.barMemory = p.barMemory.map(function (b) { return ids.indexOf(sid(b)) >= 0 ? null : b; });
    if (Array.isArray(p.genChain)) p.genChain = p.genChain.filter(function (b) { return ids.indexOf(sid(b)) < 0; });
    p.buffs = (p.buffs || []).filter(function (b) { return b && ids.indexOf(b.id) < 0 && ids.indexOf(b.skill) < 0; });
    if (p.channel && (ids.indexOf(sid(p.channel)) >= 0)) p.channel = null;
    /* borrowed summons leave with the tree */
    var mins = {};
    ids.forEach(function (k) { var d = T() && T().tools && T().tools.skillDef ? T().tools.skillDef(k) : null; if (d && d.params && d.params.minion) mins[d.params.minion] = true; });
    var st = S();
    if (st && st.player === p && st.world && Array.isArray(st.world.friends)) {
      st.world.friends = st.world.friends.filter(function (f) { if (!f || f.hireling || !f.minionId) return true; if (mins[f.minionId]) { f.dead = true; return false; } return true; });
    }
    if (st && st.ui) {
      st.ui.treeUndo = (st.ui.treeUndo || []).filter(function (t) { return t !== id; });
      if (st.ui.treeTab === id || ids.indexOf(st.ui.skillId) >= 0) { st.ui.treeTab = p.tree.slots[0]; var ft = T().treeDef(p.tree.slots[0]); if (ft && ft.nodes[0]) st.ui.skillId = ft.nodes[0].skill; st.ui.treeDetail = null; }
    }
    if (p.tree.elem && p.tree.elem[id]) { /* element choice stays stored per tree id for when the tree is learned again */ }
    stats.forgotten++;
    try { if (T() && T().derive) T().derive(p); } catch (e) {}
    try { if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc(); } catch (e) {}
    return { ok: true, toast: "Forgot " + ((treeInfo(id) || {}).name || id) + ". Its points are back.", kind: "good" };
  }
  function cardHtml(it) {
    if (!isBook(it)) return "";
    var t = treeInfo(it.spellTree);
    return '<div class="sb-card"><div>Use to learn one tree from another class.</div><div>Adds the ' + esc(t.name) + ' tree as your fourth skill tree.</div><div class="muted">Only one spellbook tree can be learned. Lye can make you forget it.</div></div>';
  }
  function actionHtml(it, where) {
    if (!isBook(it) || (where !== "inventory" && where !== "stash")) return "";
    var s = S(), p = s && s.player, c = canLearn(p, it);
    if (s && s.ui && s.ui.spellBookAsk === it.uid) {
      return '<button type="button" class="btn slim primary" data-act="sbook-confirm" data-uid="' + esc(it.uid) + '">Learn ' + esc(treeInfo(it.spellTree).name) + ' as a fourth tree?</button>' +
        '<button type="button" class="btn slim" data-act="sbook-cancel">Cancel</button>';
    }
    return '<button type="button" class="btn slim primary equip-btn" data-card-primary="1" data-act="sbook-read" data-uid="' + esc(it.uid) + '"' + (c.ok ? "" : ' disabled title="' + esc(c.reason) + '"') + ">Read</button>";
  }
  function handleAct(name, t, s) {
    if (!/^sbook-/.test(name || "")) return null;
    var p = s.player; s.ui = s.ui || {};
    if (name === "sbook-cancel") { s.ui.spellBookAsk = null; return { save: false }; }
    var u = t && t.getAttribute ? t.getAttribute("data-uid") : (t && t.uid);
    var f = u ? findIt(p, u) : null, it = f && f.item;
    if (name === "sbook-read") {
      if (!it) return { toast: "That book is gone.", kind: "bad" };
      var c = canLearn(p, it); if (!c.ok) return { toast: c.reason, kind: "bad" };
      s.ui.spellBookAsk = it.uid; return { save: false };
    }
    if (name === "sbook-confirm") {
      s.ui.spellBookAsk = null;
      if (!it) return { toast: "That book is gone.", kind: "bad" };
      var r = learn(p, it); return { toast: r.ok ? r.toast : r.reason, kind: r.ok ? "good" : "bad" };
    }
    if (name === "sbook-forget") { if (!extra(p)) return { toast: "No borrowed tree to forget.", kind: "bad", save: false }; s.ui.spellBookForget = extra(p).tree; return { save: false }; }
    if (name === "sbook-forget-cancel") { s.ui.spellBookForget = null; return { save: false }; }
    if (name === "sbook-forget-confirm") { s.ui.spellBookForget = null; var fr = forget(p); return { toast: fr.ok ? fr.toast : fr.reason, kind: fr.ok ? "good" : "bad" }; }
    return null;
  }
  function scribeHtml() {
    var s = S(), p = s && s.player; if (!p || !p.tree) return "";
    var ex = extra(p);
    if (!ex) return '<div class="bk-scribe sb-scribe"><p class="small muted">Spellbook: no borrowed tree.</p></div>';
    var cost = forgetCost(p), nm = (treeInfo(ex.tree) || {}).name || ex.tree;
    var pts = (p.tree.pts && p.tree.pts[ex.tree]) || 0;
    if (s.ui && s.ui.spellBookForget === ex.tree) {
      return '<div class="bk-scribe sb-scribe"><p class="small">Forget ' + esc(nm) + '? ' + (pts > 0 ? pts + ' skill point' + (pts === 1 ? '' : 's') + ' will be refunded. ' : '') + 'The Spellbook will not be returned.</p>' +
        '<button type="button" class="btn" data-act="sbook-forget-confirm"' + ((p.gold || 0) < cost ? " disabled" : "") + ">Forget " + esc(nm) + " (" + cost + ' gold)</button> <button type="button" class="btn" data-act="sbook-forget-cancel">Cancel</button></div>';
    }
    return '<div class="bk-scribe sb-scribe"><p class="small">Borrowed tree: ' + esc(nm) + ' (' + pts + ' point' + (pts === 1 ? '' : 's') + ').</p><button type="button" class="btn" data-act="sbook-forget"' + ((p.gold || 0) < cost ? " disabled" : "") + ">Forget borrowed tree (" + cost + " gold)</button></div>";
  }
  function eligible(s, m) {
    var p = s.player, diff = (p.progress && p.progress.difficulty) || "normal";
    var w = s.world || {};
    var rift = w.kind === "rift" || w.zoneKind === "rift" || !!w.rift;
    var tier = w.riftTier || (w.rift && w.rift.tier) || 0;
    if (diff === "whiteash") return true;
    if (rift && tier >= DROPS.riftMinTier) return true;
    return false;
  }
  function pickTree(p, rng) {
    var pool = TREES.filter(function (t) { return !ownTree(p, t[0]) && slots(p).indexOf(t[0]) < 0; }).map(function (t) { return t[0]; });
    if (!pool.length) return null;
    return pool[Math.floor(rng() * pool.length)];
  }
  function place(s, m, it) {
    var w = s.world; if (!w) return;
    w.loots = w.loots || [];
    w.loots.push({ uid: it.uid, x: m.x, y: m.y, item: it, born: s.time || 0 });
  }
  function onKilled(ev) {
    try {
      var s = ev && ev.state, m = ev && ev.target; if (!s || !s.player || !m || m === s.player || m.friendly) return;
      if (!eligible(s, m)) return;
      var rank = m.boss || m.rank === "boss" ? "boss" : (m.rank === "elite" || m.mini ? "elite" : (m.rank === "champion" ? "champion" : "normal"));
      var ch = DROPS.chance[rank] || 0;
      if (!(Math.random() < ch)) return;
      var id = pickTree(s.player, Math.random); if (!id) return;
      place(s, m, make(id)); stats.drops++;
    } catch (err) { stats.err++; }
  }
  function wrapBooks() {
    var B = root.ABBooks; if (!B || B.__sbook) return false;
    var om = B.migrateSave;
    B.migrateSave = function (e) { var r = om ? om.apply(this, arguments) : e; return migrate(r || e); };
    ["cardHtml", "actionHtml", "handleAct", "scribeHtml"].forEach(function (k) {
      var orig = B[k];
      B[k] = function () {
        if (k === "cardHtml" && isBook(arguments[0])) return cardHtml(arguments[0]);
        if (k === "actionHtml" && isBook(arguments[0])) return actionHtml(arguments[0], arguments[1]);
        if (k === "handleAct") { var r = handleAct(arguments[0], arguments[1], arguments[2]); if (r) return r; }
        var out = orig ? orig.apply(this, arguments) : (k === "handleAct" ? null : "");
        if (k === "scribeHtml") out = (out || "") + scribeHtml();
        return out;
      };
    });
    var ok = B.kindLine;
    B.kindLine = function (it) { return isBook(it) ? "Spellbook" : (ok ? ok.apply(this, arguments) : ""); };
    B.__sbook = true; return true;
  }

  /* r442: learned books add a fourth column; never render an empty placeholder. */
  function slotHtml(p) { return ""; }
  /* Loadouts change points only; they cannot learn or forget a borrowed tree. */
  function loadoutTree(p, t) {
    if (!p || !p.tree || !t) return t;
    var cur = extra(p), saved = t.books && t.books.extra && t.books.extra.tree ? t.books.extra : null;
    if (!cur && !saved) return t;
    var out = JSON.parse(JSON.stringify(t));
    out.slots = Array.isArray(out.slots) ? out.slots : [];
    if (saved && (!cur || saved.tree !== cur.tree)) {
      out.slots = out.slots.filter(function (id) { return id !== saved.tree; });
      if (out.pts) delete out.pts[saved.tree];
    }
    if (out.books) delete out.books.extra;
    if (cur) {
      out.slots = out.slots.filter(function (id) { return id !== cur.tree; }).concat([cur.tree]);
      out.pts = out.pts || {};
      if (out.pts[cur.tree] == null || !(saved && saved.tree === cur.tree)) out.pts[cur.tree] = (saved && saved.tree === cur.tree && t.pts && t.pts[cur.tree]) || 0;
      out.books = out.books || {}; out.books.extra = { tree: cur.tree, book: cur.book };
    }
    return out;
  }
  function ownSlots(p) {
    var all = (root.ASHBOUND_DATA || {}).skillTreesByClass || {}, c = all[p.classId];
    return c ? (c.trees || []).map(function (t) { return t.id; }) : [];
  }
  /* Repair only a broken borrowed-tree record. Saves without one are left exactly as they are. */
  function migrate(e) {
    try {
      var p = e && e.player; if (!p || !p.tree || !Array.isArray(p.tree.slots)) return e;
      var x = p.tree.books && p.tree.books.extra;
      if (!x) {
        if (p.tree.slots.length > 3) { var own = ownSlots(p); if (own.length) { p.tree.slots = p.tree.slots.filter(function (id) { return own.indexOf(id) >= 0; }); } }
        return e;
      }
      var id = x && typeof x === "object" ? x.tree : null, own2 = ownSlots(p);
      var valid = id && treeInfo(id) && own2.indexOf(id) < 0;
      if (valid) {
        if (!(p.tree.slots.length === 4 && p.tree.slots[3] === id)) {
          var base = p.tree.slots.filter(function (s2) { return s2 !== id && own2.indexOf(s2) >= 0; }).slice(0, 3);
          p.tree.slots = base.concat([id]);
        }
        p.tree.pts = p.tree.pts || {}; if (p.tree.pts[id] == null) p.tree.pts[id] = 0;
      } else {
        if (id) { p.tree.slots = p.tree.slots.filter(function (s2) { return s2 !== id; }); if (p.tree.pts) delete p.tree.pts[id]; }
        delete p.tree.books.extra;
      }
    } catch (err) { stats.err++; }
    return e;
  }

  function boot() {
    if (root.document && root.document.head && !root.document.getElementById("sb-layout-css")) {
      var st = root.document.createElement("style"); st.id = "sb-layout-css";
      st.textContent =
        "#panel .tt-col>.tt-cp,#panel .tt-col>.tt-hdr{flex:0 0 auto;box-sizing:border-box}" +
        "#panel .tt-col>.tt-board{flex:1 1 0;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain}" +
        "#panel .tt-col>.tt-board>.tt-spine{flex:0 0 auto;align-self:center}" +
        "#panel .tt-forest{container-type:inline-size}" +
        "#panel .tt-forest.has-spellbook{overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y;scrollbar-width:thin}" +
        "#panel .tt-forest.has-spellbook>.tt-col{box-sizing:border-box;width:calc((100cqw - 16px) / 3);flex:0 0 calc((100cqw - 16px) / 3);min-width:0}";
      root.document.head.appendChild(st);
    }
    wrapBooks();
    if (root.ABBus && ABBus.on && !boot.bound) { boot.bound = true; ABBus.on("combat:killed", onKilled); }
  }
  boot();
  if (root.document) document.addEventListener("DOMContentLoaded", boot);
  var tries = 0, iv = setInterval(function () { boot(); if (++tries > 40) clearInterval(iv); }, 250);
  root.ABSpellBooks = { slotHtml: slotHtml, loadoutTree: loadoutTree, migrate: migrate, pickTree: pickTree, make: make, learn: learn, forget: forget, canLearn: canLearn, extra: extra, onKilled: onKilled, eligible: eligible, pickTree: pickTree, stats: stats, trees: TREES, forgetCost: forgetCost, boot: boot };
})(typeof window !== "undefined" ? window : self);
