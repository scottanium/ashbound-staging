/* v92s TTPC-165 (Scott: can't tell how to socket items; the cube should be its own crafting station).
   Data: data/socketing.json (all text and rules).
   - Item box: a clear "Socket" button on the card of any item with an open socket. It opens a small picker of the gems
     (and runes) you own: pack, stash tabs and stowed makings. Each one shows its exact effect in THIS item, in real numbers,
     computed with the same code the stat sheet uses (ABPower.socketMods + abModLines). Pick one, confirm, it goes in the
     next empty socket through the game's own abSock.put (same result as the old Insert).
   - Socket row on the item box: empty sockets are hollow rings, filled ones show the gem in its colour with its name and
     effect. Tap a filled socket to take it out (free; the gem goes back to the pack).
   - The old per-gem "Insert <gem>" / "Pry <gem>" icons in the side strip are hidden (they sat under the compare card and
     never named the gem). The Sockets tab at the Rune Table still works for runewords.
   - Cube: the cube prop in town opens the Cube screen directly (the old "Bench" box panel, retitled "Cube", without the
     forge tab buttons). The Forge loses its "Box" tab. Towns without a cube get one (data cube.extraTownSpots).
   - No stat change: socketing uses the existing put/take; no save shape change; SAVE_VERSION 9. */
(function (root) {
  "use strict";
  var V = { open: false, uid: null, pick: null, scroll: 0 };
  var cssDone = false, pend = 0;
  function D() { return root.ASHBOUND_DATA || {}; }
  function C() { return D().socketing || null; }
  function on() { var c = C(); return !!(c && c.enabled !== false); }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function T(k, d) { var t = (C() || {}).text || {}; return t[k] != null ? t[k] : d; }
  function fill(s, o) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return o && o[k] != null ? o[k] : m; }); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function sockCfg() { return (C() || {}).socket || {}; }
  function cubeCfg() { return (C() || {}).cube || {}; }
  /* v93x TTPC-243: runewords only on normal weapons/armor (data/socketing.json runewords.normalOnly); uniques, sets and jewelry keep
     gems and single runes as plain fills. Tile pips (pips) and the "Sockets 1 / 2" head come from data too. */
  function isJewel(it) { return !!(it && (it.jewelry || ((C() || {}).jewelrySlots || ["ring", "amulet"]).indexOf(it.slot) >= 0)); }
  /* v94a TTPC-111 D4-style runewords: runewords work in any socketed item rarity (Common-Fabled, Set, Unique); jewelry & Mythicals cap at 1 socket. */
  function wordHost(it) {
    if (!it || isJewel(it)) return false;
    var rw = (C() || {}).runewords || {};
    if (rw.normalOnly === false) return true;
    return !(it.rarity === "unique" || it.uniqueId || it.rarity === "set" || it.setId || it.setItemId);
  }
  function fillReq(f) {
    if (!f) return 1;
    if (f.rarity === "rune") { var r = (D().runes || []).find(function (x) { return x.id === f.runeId; }) || f; return r.reqLevel || 1; }
    if (f.rarity === "gem") { var g = (D().shards || []).find(function (x) { return x.id === f.gemId; }) || f; return g.reqLevel || 1; }
    return 1;
  }
  function gemTag(f) {
    if (!f || f.rarity !== "gem") return "";
    var g = (D().shards || []).find(function (x) { return x.id === f.gemId; }) || f;
    var t = g.tier || 1;
    return "T" + t + ((g.reqLevel || 1) > 1 ? " · Lv " + g.reqLevel : "");
  }
  function pipCfg() { return (C() || {}).pips || {}; }
  function pipColor(f) { return f ? (f.gemId || f.color ? gemColor(f) : (f.runeId ? "#ff8a4a" : (pipCfg().filled || "#ffc65a"))) : ""; }
  function cubeSep() { return on() && cubeCfg().separate !== false; }
  function refresh() { var s = S(); if (s) { s.pendingSave = true; if (s.ui) s.ui.rev++; } if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc(); else if (root.ASHBOUND && ASHBOUND.refresh) ASHBOUND.refresh(); }
  function toast(text, kind) { var s = S(); if (s && s.toasts) s.toasts.push({ text: text, t: 3, kind: kind || "" }); }

  /* ---------- items ---------- */
  function stashGrids(p) {
    var out = [], seen = [];
    try { if (root.ABLeData && ABLeData.tabs) ABLeData.tabs(p).forEach(function (t) { if (t && seen.indexOf(t) < 0) { seen.push(t); out.push(t); } }); } catch (e) {}
    if (p.stash && seen.indexOf(p.stash) < 0) out.push(p.stash);
    return out;
  }
  function locate(uid) {
    var s = S(), p = s && s.player; if (!p || !uid) return null;
    var eq = p.equipment || {}, k;
    for (k in eq) if (eq[k] && eq[k].uid === uid) return { item: eq[k], where: "equip" };
    var f = (p.inventory.items || []).find(function (x) { return x && x.uid === uid; }); if (f) return { item: f, where: "inventory", grid: p.inventory };
    var tabs = stashGrids(p);
    for (var i = 0; i < tabs.length; i++) { f = (tabs[i].items || []).find(function (x) { return x && x.uid === uid; }); if (f) return { item: f, where: "stash", grid: tabs[i] }; }
    f = ((p.cube && p.cube.items) || []).find(function (x) { return x && x.uid === uid; }); if (f) return { item: f, where: "cube" };
    return null;
  }
  function isFill(x) { return !!x && (x.rarity === "gem" || (x.rarity === "rune" && sockCfg().includeRunes !== false)); }
  /* owned gems / runes grouped by kind: [{key, item, n, where:[...]}] */
  function owned(p) {
    var groups = {}, order = [];
    function add(it, where, grid) {
      if (!isFill(it)) return;
      var key = it.rarity + ":" + (it.gemId || it.runeId || it.name);
      if (!groups[key]) { groups[key] = { key: key, item: it, n: 0, list: [] }; order.push(key); }
      groups[key].n++; groups[key].list.push({ it: it, where: where, grid: grid });
    }
    (p.inventory.items || []).forEach(function (x) { add(x, "inventory", p.inventory); });
    if (sockCfg().includeStash !== false) stashGrids(p).forEach(function (g) { (g.items || []).forEach(function (x) { add(x, "stash", g); }); });
    if (sockCfg().includeStowed !== false && p.mats) Object.keys(p.mats).forEach(function (k) {
      var n = p.mats[k] || 0, pr = (p.matsProto || {})[k]; if (!(n > 0) || !pr || !isFill(pr)) return;
      var key = pr.rarity + ":" + (pr.gemId || pr.runeId || pr.name);
      if (!groups[key]) { groups[key] = { key: key, item: pr, n: 0, list: [] }; order.push(key); }
      groups[key].n += n; for (var i = 0; i < n; i++) groups[key].list.push({ it: null, where: "stowed", k: k });
    });
    var gemOrder = (D().shards || []).map(function (g) { return "gem:" + g.id; });
    return order.map(function (k) { return groups[k]; }).sort(function (a, b) {
      var ga = a.item.rarity === "gem" ? 0 : 1, gb = b.item.rarity === "gem" ? 0 : 1;
      if (ga !== gb) return ga - gb;
      if (!ga) return gemOrder.indexOf(a.key) - gemOrder.indexOf(b.key);
      return (a.item.tier || 0) - (b.item.tier || 0);
    });
  }
  function coreOn() { var t = root.AB_TUNE || D().tune || {}; return t.damageModel === "core"; }
  /* the mods a fill gives in this item, scaled exactly as the stat sheet does (index.html Zo) */
  function fillMods(it, f) {
    if (!f) return null;
    var sys = it.runeword ? "runewords" : "gems", m = null;
    if (f.gemId) { var g = (D().shards || []).find(function (x) { return x.id === f.gemId; }); if (!g) return null; var n = g.modsBySlot || {}; m = n[it.slot] || n["default"] || null; }
    else if (f.runeId) { var r = (D().runes || []).find(function (x) { return x.id === f.runeId; }); m = r ? r.mods : null; }
    else m = f.mods || f.fixedMods || null;
    if (!m) return null;
    /* v94a (Scott, Dec 18 2026): the printed gem / rune number is what this item adds; no host item multiplier. */
    return m;
  }
  function modText(m) { try { if (root.abModLines && m) return root.abModLines(m).map(plain).filter(Boolean).join(", "); } catch (e) {} return ""; }
  /* abModLines can carry small HTML notes (e.g. the boss leech cap note); show plain text */
  function plain(x) { x = String(x == null ? "" : x); if (x.indexOf("<") < 0) return x.trim(); var d = document.createElement("div"); d.innerHTML = x; return (d.textContent || "").replace(/\s+/g, " ").trim(); }

  /* ---------- v92w TTPC-217: effective gem values (Scott: a tooltip shows what it really gives) ----------
     Two existing rules can make a socketed gem / rune give less than its printed value:
     - flat elemental adds (fire/cold/lightning/poison) from all gear together are capped at tune.coreFlatCapPct % of the weapon hit
       (js/ab-skilltree.js postSheet, sheet.coreFlatCut = the share cut);
     - flat "+Focus" from gear and trees counts up to genspend economy.pool.gearCap (js/ab-genspend.js postSheet).
     The shown value is the gem's printed value x the share that survives the cap, measured on the hero's stat sheet with THIS item
     worn (a pack / stash item is tried on in its slot, the same way the compare card does) and, for the picker, with the gem in the
     next empty socket. Gem values themselves are unchanged. Text: data/socketing.json gemTips. */
  function GT() { return (C() || {}).gemTips || {}; }
  var ELEM_KEYS = { fireDamage: 1, coldDamage: 1, lightningDamage: 1, poisonDamage: 1 };
  function focusCap() {
    var g = D().genspend, x = g && g.economy, pc = x && x.enabled !== false && g.enabled !== false ? x.pool : null;
    return pc && pc.mode === "fixed" && pc.gearCap > 0 ? pc.gearCap : 0;
  }
  function wornSlot(p, it) {
    var eq = p.equipment || {};
    for (var k in eq) if (eq[k] === it) return k;
    return null;
  }
  function targetSlot(p, it) {
    if (it.slot === "ring") { var eq = p.equipment || {}; return !eq.ring1 ? "ring1" : !eq.ring2 ? "ring2" : "ring1"; }
    return it.slot;
  }
  /* stat sheet with the item worn and the fill in it (in its socket if already there, else in the next empty socket). State is restored. */
  function sheetWith(it, f, idx) {
    var s = S(), p = s && s.player, A = root.ASHBOUND; if (!p || !A || !A.recalc) return null;
    var eq = p.equipment, socks = it.sockets || [], snapEq = {}, k;
    for (k in eq) snapEq[k] = eq[k];
    var snapSocks = socks.slice(), snapWord = it.runeword, hadWord = "runeword" in it, hp = p.hp, mana = p.mana, rev = s.ui ? s.ui.rev : 0;
    var out = null;
    try {
      var at = wornSlot(p, it);
      if (!at) {
        at = targetSlot(p, it); if (!at) return null;
        eq[at] = it;
        if (at === "weapon" && it.hands === 2) eq.offhand = null;
        if (at === "offhand" && eq.weapon && eq.weapon.hands === 2) eq.weapon = null;
      }
      var inIt = idx != null && idx >= 0 ? idx : socks.indexOf(f); /* a fill still listed in the pack is a different copy, never the socketed one */
      if (inIt < 0) { inIt = socks.indexOf(null); if (inIt < 0) inIt = socks.length; socks[inIt] = f; if (root.abSock && root.abSock.check) root.abSock.check(it); }
      A.recalc();
      var sh = s.sheet || {};
      out = { worn: !!(sh.activeUids && sh.activeUids.indexOf(it.uid) >= 0), cut: +sh.coreFlatCut || 0, gearMana: (sh.mods && sh.mods.mana) || 0, slot: at };
    } catch (e) { out = null; }
    for (k in snapEq) eq[k] = snapEq[k];
    for (k in eq) if (!(k in snapEq)) delete eq[k];
    socks.length = 0; for (var q = 0; q < snapSocks.length; q++) socks.push(snapSocks[q]); if (hadWord) it.runeword = snapWord; // restore in place (same array)
    A.recalc();
    p.hp = hp; p.mana = mana; if (s.ui) s.ui.rev = rev;
    return out;
  }
  /* whole numbers like every other item line; a value the cap shrinks below 0.5 keeps one decimal (0.3) instead of showing 0 */
  function rnd(x) { var r = Math.round(x); if (r === 0 && x > 0) r = Math.max(0.1, Math.round(x * 10) / 10); return r; }
  /* returns {text, flatCapped, focusCapped, info} */
  function effective(it, f, idx) {
    var m = fillMods(it, f), res = { text: modText(m), flatCapped: false, focusCapped: false };
    var g = GT(); if (g.enabled === false || !m || !it) return res;
    var hasElem = Object.keys(m).some(function (k) { return ELEM_KEYS[k]; }), hasFocus = typeof m.mana === "number" && m.mana > 0 && focusCap() > 0;
    if (!hasElem && !hasFocus) return res;
    var info = sheetWith(it, f, idx); res.info = info;
    if (!info || !info.worn) return res;
    var o = {}, changed = false;
    for (var k in m) {
      var v = m[k];
      if (hasElem && ELEM_KEYS[k] && info.cut > 0.000001) {
        var fct = 1 - info.cut;
        o[k] = Array.isArray(v) ? v.map(function (x) { return typeof x === "number" ? rnd(x * fct) : x; }) : (typeof v === "number" ? rnd(v * fct) : v);
        if (JSON.stringify(o[k]) !== JSON.stringify(v)) { res.flatCapped = true; changed = true; }
      } else if (k === "mana" && hasFocus && info.gearMana > focusCap()) {
        var share = focusCap() / info.gearMana;
        o[k] = rnd(v * share);
        if (o[k] !== v) { res.focusCapped = true; changed = true; }
      } else o[k] = v;
    }
    if (!changed) { res.flatCapped = false; res.focusCapped = false; return res; }
    var lines = [];
    try { lines = root.abModLines ? root.abModLines(o).map(plain).filter(Boolean) : []; } catch (e) { lines = []; }
    lines = lines.filter(function (l) { return !/(^|[^\d.])0(\.0+)?([^\d.]|$)/.test(l) || !g.dropZeroLines; });
    var t = lines.join(", ");
    var notes = [];
    var pct = ((root.AB_TUNE || D().tune || {}).coreFlatCapPct);
    if (res.flatCapped) notes.push(pct != null && pct !== 100 ? fill(g.flatCapPct || "capped at {pct}% of weapon hit", { pct: pct }) : (g.flatCap || "capped at weapon hit"));
    if (res.focusCapped) notes.push(fill(g.focusCap || "Focus from gear caps at {cap}", { cap: focusCap() }));
    if (notes.length) t += (t ? " " : "") + "(" + notes.join("; ") + ")";
    res.text = t;
    return res;
  }
  function effectText(it, f, idx) { return effective(it, f, idx).text; }
  function gemColor(f) { if (!f) return "#bfae92"; if (f.color) return f.color; if (f.gemId) { var g = (D().shards || []).find(function (x) { return x.id === f.gemId; }); if (g && g.color) return g.color; } return f.rarity === "rune" ? "#ff8a4a" : "#bfae92"; }
  function iconHtml(f) { try { if (root.ASHBOUND && ASHBOUND.itemIcon) return ASHBOUND.itemIcon(f); } catch (e) {} return ""; }
  function openIndex(it) { return (it.sockets || []).findIndex(function (x) { return !x; }); }
  function hasOpen(it) { return !!(it && it.socketMax > 0 && it.slot && openIndex(it) >= 0); }

  /* place an item in a grid (first free spot, like the game's own q) */
  function fits(g, it, x, y) {
    if (x < 0 || y < 0 || x + (it.w || 1) > g.w || y + (it.h || 1) > g.h) return false;
    return !(g.items || []).some(function (r) { return r && x < r.x + (r.w || 1) && x + (it.w || 1) > r.x && y < r.y + (r.h || 1) && y + (it.h || 1) > r.y; });
  }
  function putIn(g, it) {
    if (!g || !Array.isArray(g.items)) return false;
    if (g.items.some(function (x) { return x && x.uid === it.uid; })) return true;
    for (var y = 0; y <= g.h - (it.h || 1); y++) for (var x = 0; x <= g.w - (it.w || 1); x++) if (fits(g, it, x, y)) { it.x = x; it.y = y; g.items.push(it); return true; }
    return false;
  }
  var seq = 0;
  function takeOwned(p, grp) {
    var e = grp.list[0]; if (!e) return null;
    if (e.where === "stowed") {
      var pr = (p.matsProto || {})[e.k]; if (!pr) return null;
      var it = JSON.parse(JSON.stringify(pr)); it.uid = "sk" + Date.now().toString(36) + (seq++).toString(36);
      it.w = it.w || 1; it.h = it.h || 1;
      if (--p.mats[e.k] <= 0) delete p.mats[e.k];
      return { it: it, back: function () { p.mats[e.k] = (p.mats[e.k] || 0) + 1; } };
    }
    var g = e.grid, ix = g.items.indexOf(e.it); if (ix < 0) return null;
    g.items.splice(ix, 1);
    return { it: e.it, back: function () { if (!putIn(g, e.it)) putIn(p.inventory, e.it); } };
  }

  function socketInto(uid, key) {
    var s = S(), p = s && s.player, L = locate(uid); if (!p || !L) return { ok: false, toast: T("gone", "That gem is no longer there.") };
    var it = L.item; if (!hasOpen(it)) return { ok: false, toast: T("full", "Every socket is full.") };
    var grp = owned(p).find(function (g) { return g.key === key; }); if (!grp) return { ok: false, toast: T("gone", "That gem is no longer there.") };
    var tk = takeOwned(p, grp); if (!tk) return { ok: false, toast: T("gone", "That gem is no longer there.") };
    var r = root.abSock ? root.abSock.put(it, tk.it) : { ok: false, reason: "Sockets are not ready." };
    if (!r.ok) { tk.back(); return { ok: false, toast: r.reason }; }
    if (s.sfx) s.sfx.push("socket");
    var msg = it.runeword ? fill(T("runeword", "{word}! The runeword wakes."), { word: ((D().runewords || []).find(function (w) { return w.id === it.runeword; }) || {}).name || it.runeword })
      : fill(T("socketed", "{gem} socketed in {name}."), { gem: tk.it.name, name: it.name });
    return { ok: true, toast: msg, index: r.index };
  }
  function removeAt(uid, i) {
    var s = S(), p = s && s.player, L = locate(uid); if (!p || !L) return { ok: false };
    var it = L.item; if (!it.sockets || !it.sockets[i]) return { ok: false };
    var f = root.abSock.take(it, i); if (!f) return { ok: false };
    if (!putIn(p.inventory, f)) { it.sockets[i] = f; if (root.abSock.check) root.abSock.check(it); return { ok: false, toast: T("noRoom", "No room in your pack to take it out.") }; }
    return { ok: true, toast: fill(T("removed", "{gem} taken out. It is back in your pack."), { gem: f.name }) };
  }

  /* ---------- item box ---------- */
  function mainCard() {
    var cards = document.querySelectorAll(".detail.item-pop");
    for (var i = 0; i < cards.length; i++) if (cards[i].id !== "detail-compare") return cards[i];
    return null;
  }
  function selectedItem() {
    var s = S(), sel = s && s.ui && s.ui.selected; if (!sel || !sel.uid) return null;
    if (sel.from === "shop" || sel.from === "testvendor") return null;
    var L = locate(sel.uid); return L && L.where !== "cube" ? L.item : null;
  }
  function gemSvg(color, filled) {
    return filled
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1l11 11-11 11L1 12z" fill="#2a1c10" stroke="#0a0604" stroke-width="1"/><path d="M12 3l9 9-9 9-9-9z" fill="#6b4a28"/><path d="M12 4.6l7.4 7.4-7.4 7.4-7.4-7.4z" fill="#120b06"/><path d="M12 6.4l5.6 5.6-5.6 5.6-5.6-5.6z" fill="' + esc(color) + '"/><path d="M12 6.4l5.6 5.6h-5.6z" fill="#fff" opacity=".28"/><path d="M12 12l5.6 0-5.6 5.6z" fill="#000" opacity=".25"/><path d="M12 3.6l1.3 1.3-1.3 1.3-1.3-1.3z" fill="#e8c27a"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1l11 11-11 11L1 12z" fill="#241810" stroke="#0a0604" stroke-width="1"/><path d="M12 3l9 9-9 9-9-9z" fill="#5a3f26"/><path d="M12 4.6l7.4 7.4-7.4 7.4-7.4-7.4z" fill="#8a6840" opacity=".55"/><path d="M12 6.2l5.8 5.8-5.8 5.8-5.8-5.8z" fill="#070504"/><path d="M6.2 12l5.8-5.8 5.8 5.8" fill="none" stroke="#000" stroke-width="1.4" opacity=".8"/><path d="M6.2 12l5.8 5.8 5.8-5.8" fill="none" stroke="#6a5236" stroke-width=".8" opacity=".6"/></svg>';
  }
  function rowHtml(it) {
    var socks = it.sockets || [], n = it.socketMax || 0, h = '<div class="abs-row" data-abs-row="' + esc(it.uid) + '"><span class="abs-lab">' + esc(fill(T("socketsHead", "Sockets {used} / {n}"), { used: socks.filter(Boolean).length, n: n })) + '</span><span class="abs-cells">';
    for (var i = 0; i < n; i++) {
      var f = socks[i];
      if (f) h += '<button type="button" class="abs-cell full" data-abs-act="remove" data-i="' + i + '" aria-label="' + esc(f.name + ", " + T("filledTap", "tap to take out")) + '" title="' + esc(f.name) + '">' + gemSvg(gemColor(f), true) + "</button>";
      else h += '<span class="abs-cell empty" aria-label="' + esc(T("emptySocket", "Empty socket")) + '">' + gemSvg(null, false) + "</span>";
    }
    h += "</span>";
    if (hasOpen(it)) h += '<button type="button" class="abs-socket-btn" data-abs-act="open" data-uid="' + esc(it.uid) + '">' + esc(T("socketBtn", "Socket")) + "</button>";
    h += "</div>";
    var lines = [];
    for (var j = 0; j < n; j++) { var g = socks[j]; if (!g) continue; var e = effectText(it, g, j); /* v94b (Scott Dec 18 item box rule): one stat per line */
      var parts = e ? String(e).split(/, (?![^()]*\))/) : [];
      /* v94b r224 (Scott t1945u): a clear tappable remove button on every filled socket line; tapping it (or the filled socket pip) takes the gem/rune out for free. */
      lines.push('<div class="abs-line" data-abs-fill="' + j + '" data-abs-act="remove" data-i="' + j + '" title="' + esc(T("removeAria", "Take out") + " " + g.name) + '"><i style="background:' + esc(gemColor(g)) + '"></i><b>' + esc(g.name) + "</b>" + (parts.length ? ": " + esc(parts[0]) : "") + parts.slice(1).map(function (x) { return '<span class="abs-sub">' + esc(x) + "</span>"; }).join("") +
        ' <button type="button" class="abs-unsock" data-abs-act="remove" data-i="' + j + '" aria-label="' + esc(T("removeAria", "Take out") + " " + g.name) + '" title="' + esc(T("removeAria", "Take out") + " " + g.name) + '">\u00d7</button></div>'); }
    if (lines.length) h += '<div class="abs-lines">' + lines.join("") + "</div>";
    return h;
  }
  /* v94b N-CompareGains (Scott Dec 21): socketed gem / rune lines on the viewed card get the same green / red compare numbers
     (and the green GAIN tag for a stat the worn item lacks) as the affix lines. A stat already compared on an earlier line is not
     repeated; a Lose line for that stat (the worn item has it, this item's only copy is in a socket) is dropped, since it is not lost. */
  function sockMods(it, g) {
    if (!g) return null;
    var D = root.ASHBOUND_DATA || {};
    if (g.gemId) { var gm = (D.shards || []).find(function (x) { return x.id === g.gemId; }); var n = gm && gm.modsBySlot || {}; return gm ? (n[it.slot] || n["default"] || null) : null; }
    if (g.runeId) { var rn = (D.runes || []).find(function (x) { return x.id === g.runeId; }); return rn ? rn.mods : null; }
    return g.mods || g.fixedMods || null;
  }
  function cmpMarks(html, it) {
    var C = root.__abCmpCard, A = root.ABCompare;
    if (!C || !C.ctx || !A || !A.mark || !it || C.item !== it || html.indexOf("data-abs-fill") < 0 || typeof DOMParser === "undefined") return html;
    var doc = new DOMParser().parseFromString('<div id="w">' + html + "</div>", "text/html"), w = doc.getElementById("w");
    var lines = w.querySelectorAll(".abs-line[data-abs-fill]"), card = mainCard(), changed = false;
    for (var j = 0; j < lines.length; j++) {
      var ln = lines[j], g = (it.sockets || [])[+ln.getAttribute("data-abs-fill")], m = sockMods(it, g);
      if (!m) continue;
      var ks = A.keys(m), subs = ln.querySelectorAll(".abs-sub"), btn = ln.querySelector(".abs-unsock");
      var fi = ln.getAttribute("data-abs-fill"); C.sock = C.sock || {};
      ks.forEach(function (k, i) {
        var id = fi + ":" + k, mk;
        if (Object.prototype.hasOwnProperty.call(C.sock, id)) mk = C.sock[id]; /* redraw: reuse the mark this socket line already earned */
        else { if (C.ctx.shown[k]) return; mk = C.sock[id] = A.mark(C.ctx, k); }
        if (!mk) return;
        var tpl = doc.createElement("template"); tpl.innerHTML = mk;
        var ref = i === 0 ? (subs.length ? subs[0] : btn) : (subs[i] || btn);
        var nodes = Array.prototype.slice.call(tpl.content.childNodes);
        if (ref && i === 0) ln.insertBefore(doc.createTextNode(" "), ref);
        nodes.forEach(function (nd) { if (ref) ln.insertBefore(nd, ref); else ln.appendChild(nd); });
        changed = true;
        if (C.lost && C.lost.indexOf(k) >= 0 && card) { var ll = card.querySelector('.affix.cmp-lost[data-cmp="' + k.replace(/"/g, "") + '"]'); if (ll) ll.remove(); }
      });
    }
    return changed ? w.innerHTML : html;
  }
  function decorate() {
    if (!on() || !root.document) return;
    css();
    var card = mainCard(), it = selectedItem();
    if (!card || !it || !it.slot) return;
    var scroll = card.querySelector(".detail-scroll") || card;
    if (!(it.socketMax > 0)) { /* v93x: a socketable item with 0 sockets gets one quiet line naming its max (Punch at the Forge) */
      var mx = pipCfg().showUnsocketed !== false && root.ABForge && ABForge.maxSockets ? ABForge.maxSockets(it) : 0, ex = scroll.querySelector("[data-abs-none]");
      if (!mx || it.runeword) { if (ex) ex.remove(); return; }
      var tx = fill(T("socketsNone", "Sockets 0 / {max} · Punch at the Forge"), { max: mx });
      if (ex) { if (ex.textContent !== tx) { ex.textContent = tx; refit(card); } return; }
      var nb = document.createElement("div"); nb.className = "abs-none"; nb.setAttribute("data-abs-none", "1"); nb.textContent = tx; scroll.appendChild(nb); refit(card); return;
    }
    var exn = scroll.querySelector("[data-abs-none]"); if (exn) exn.remove();
    var old = scroll.querySelector(".sockets");
    var mine = scroll.querySelector("[data-abs-row]");
    var html = rowHtml(it);
    try { html = cmpMarks(html, it); } catch (eC) {}
    if (mine) {
      var wrap = mine.parentNode;
      if (wrap.getAttribute("data-abs-sig") !== html) { wrap.setAttribute("data-abs-sig", html); wrap.innerHTML = html; refit(card); }
      return;
    }
    var box = document.createElement("div"); box.className = "abs-socks"; box.setAttribute("data-abs-sig", html); box.innerHTML = html;
    if (old) { old.parentNode.insertBefore(box, old); old.classList.add("abs-hide"); }
    var sl = scroll.querySelector(".rw-sockline");
    if (sl) {
      var pips = sl.querySelector(".pips"); if (pips) pips.classList.add("abs-hide");
      var gb = sl.querySelector("[data-bench-gated]"); if (gb) gb.classList.add("abs-hide");
      var vis = [].some.call(sl.childNodes, function (n) {
        if (n.nodeType === 3) return !!n.textContent.trim();
        return n.nodeType === 1 && !n.classList.contains("abs-hide") && !n.classList.contains("pips") && !!n.textContent.trim();
      });
      var hasRune = (it.sockets || []).some(function (x) { return x && x.runeId; });
      sl.classList.toggle("abs-hide", !vis || !(hasRune || it.runeword)); // gem-only items: no "Spelling ..." line (our Sockets row shows them)
    }
    else scroll.appendChild(box);
    refit(card);
  }
  /* v92w: the socket lines are added after the item box fit pass, and a capped line can be longer than the printed one. If the card now
     overflows, run the item box layout again so its fit pass can widen / heighten the card (no scrolling in a look-only window). */
  function refit(card) {
    if (GT().refit === false || !card || !root.ABItemBox || !ABItemBox.layout) return;
    var sc = card.querySelector(".detail-scroll") || card;
    if (sc.scrollHeight > sc.clientHeight) { try { if (ABItemBox.fitActive) ABItemBox.fitActive(); ABItemBox.layout(); } catch (e) {} }
  }
  function schedule() { if (pend) return; pend = requestAnimationFrame(function () { pend = 0; try { decorate(); cubeDecorate(); } catch (e) { if (root.console) console.warn("ab-socket", e); } }); }

  /* ---------- picker ---------- */
  function completesWord(it, f) {
    if (!f || !f.runeId || it.runeword) return null;
    var socks = (it.sockets || []).slice(), ix = openIndex(it); if (ix < 0) return null;
    socks[ix] = f;
    if (!wordHost(it)) return null;
    var ids = socks.map(function (x) { return x && x.runeId || null; }); if (ids.some(function (x) { return !x; })) return null;
    return (D().runewords || []).find(function (w) { return w.runes.length === (it.socketMax || 0) && (w.slots || []).indexOf(it.slot) >= 0 && w.runes.every(function (r, i) { return r === ids[i]; }); }) || null;
  }
  function pickerEl() { return document.getElementById("ab-socket-pick"); }
  function pickerHtml() {
    var s = S(), p = s.player, L = locate(V.uid); if (!L) return "";
    var it = L.item, runes = sockCfg().includeRunes !== false;
    var head = '<div class="absp-head"><b>' + esc(fill(T("pickTitle", "Socket {name}"), { name: it.name })) + '</b><button type="button" class="absp-x" data-abs-act="close" aria-label="' + esc(T("cancel", "Close")) + '">\u00d7</button></div>';
    if (V.pick) {
      var grp = owned(p).find(function (g) { return g.key === V.pick; });
      if (!grp) V.pick = null;
      else {
        var e = effectText(it, grp.item), w = completesWord(it, grp.item);
        return '<div class="absp-card" data-absp-confirm="1">' + head + '<div class="absp-conf"><span class="absp-ico">' + iconHtml(grp.item) + '</span><div class="absp-ct"><div class="absp-ask">' + esc(fill(T("confirmAsk", "Put {gem} in {name}?"), { gem: grp.item.name, name: it.name })) + "</div>" +
          '<div class="absp-eff">' + esc((it.slot === "weapon" ? T("inWeapon", "In this weapon:") : T("inItem", "In this item:")) + " " + e) + "</div>" + (w ? '<div class="absp-word">' + esc(fill(T("completes", "completes {word}"), { word: w.name })) + "</div>" : "") + "</div></div>" +
          '<div class="absp-btns"><button type="button" class="absp-btn pri" data-abs-act="confirm">' + esc(T("confirmYes", "Socket it")) + '</button><button type="button" class="absp-btn" data-abs-act="back">' + esc(T("confirmNo", "Back")) + "</button></div></div>";
      }
    }
    var list = owned(p);
    var h = '<div class="absp-card">' + head + '<div class="absp-about">' + esc(runes ? T("pickAboutRunes", "Pick a gem or rune for the next empty socket.") : T("pickAbout", "Pick a gem for the next empty socket.")) + "</div>";
    h += '<div class="absp-list" data-ab-scroll-root="socket-pick">';
    if (!list.length) h += '<div class="absp-none">' + esc(runes ? T("noneRunes", "You have no gems or runes.") : T("none", "You have no gems.")) + "</div>";
    var lastKind = null;
    list.forEach(function (g) {
      if (runes && g.item.rarity !== lastKind) { lastKind = g.item.rarity; if (list.some(function (x) { return x.item.rarity === "gem"; }) && list.some(function (x) { return x.item.rarity === "rune"; })) h += '<div class="absp-sec">' + esc(lastKind === "gem" ? T("gemsHead", "Gems") : T("runesHead", "Runes")) + "</div>"; }
      var e = effectText(it, g.item), w = completesWord(it, g.item);
      var req = fillReq(g.item), locked = (g.item.rarity === "rune" || g.item.rarity === "gem") && (p.level || 1) < req;
      var band = g.item.rarity === "rune" && root.ABRunes && ABRunes.runeBand ? ABRunes.runeBand(g.item) + " · Lv " + req : (g.item.rarity === "gem" ? gemTag(g.item) : "");
      var wh = g.list.every(function (x) { return x.where === "stash"; }) ? T("whereStash", "Stash") : g.list.every(function (x) { return x.where === "stowed"; }) ? T("whereStowed", "Stowed") : "";
      h += '<button type="button" class="absp-row' + (locked ? " is-locked" : "") + '"' + (locked ? " disabled" : ' data-abs-act="pick"') + ' data-key="' + esc(g.key) + '"><span class="absp-ico">' + iconHtml(g.item) + '</span><span class="absp-tx"><span class="absp-nm">' + esc(g.item.name) + (band ? ' <small>' + esc(band) + "</small>" : "") + (g.n > 1 ? ' <small>' + esc(fill(T("count", "x{n}"), { n: g.n })) + "</small>" : "") + (wh ? ' <small class="wh">' + esc(wh) + "</small>" : "") + (locked ? ' <small class="no">Req Lv ' + req + "</small>" : (w ? ' <small class="wd">' + esc(fill(T("completes", "completes {word}"), { word: w.name })) + "</small>" : "")) + '</span><span class="absp-eff">' + esc(e) + "</span></span></button>";
    });
    h += "</div></div>";
    return h;
  }
  function renderPicker() {
    var el = pickerEl();
    if (!V.open) { if (el) el.remove(); return; }
    if (!locate(V.uid) || !hasOpen(locate(V.uid).item) && !V.pick) { V.open = false; if (el) el.remove(); return; }
    if (!el) { el = document.createElement("div"); el.id = "ab-socket-pick"; document.body.appendChild(el); }
    var lst = el.querySelector(".absp-list"), top = lst ? lst.scrollTop : V.scroll;
    if (lst) V.scroll = lst.scrollTop; // keep the list position while the confirm step replaces the list
    el.innerHTML = pickerHtml();
    lst = el.querySelector(".absp-list"); if (lst) lst.scrollTop = top || 0;
  }
  function openPicker(uid) { V.open = true; V.uid = uid; V.pick = null; V.scroll = 0; renderPicker(); }
  function closePicker() { V.open = false; V.pick = null; renderPicker(); }

  function onClick(ev) {
    var t = ev.target && ev.target.closest && ev.target.closest("[data-abs-act]");
    if (!t) {
      var pk = pickerEl();
      if (pk && V.open && !pk.querySelector(".absp-card").contains(ev.target)) { ev.preventDefault(); ev.stopPropagation(); closePicker(); }
      return;
    }
    if (!on()) return;
    ev.preventDefault(); ev.stopPropagation();
    var a = t.getAttribute("data-abs-act"), r = null, s = S();
    if (a === "open") openPicker(t.getAttribute("data-uid"));
    else if (a === "close") closePicker();
    else if (a === "pick") { V.pick = t.getAttribute("data-key"); renderPicker(); }
    else if (a === "back") { V.pick = null; renderPicker(); }
    else if (a === "confirm") {
      var key = V.pick; V.pick = null;
      r = socketInto(V.uid, key);
      if (r && r.toast) toast(r.toast, r.ok ? "good" : "bad");
      V.open = false; // back to the item box, which now shows the filled socket
      refresh(); renderPicker(); schedule();
    } else if (a === "remove") {
      var it = selectedItem(); if (!it) return;
      r = removeAt(it.uid, +t.getAttribute("data-i"));
      if (r && r.toast) toast(r.toast, r.ok ? "good" : "bad");
      refresh(); schedule();
    }
  }

  /* ---------- cube station ---------- */
  function openCube() {
    var s = S(); if (!s) return;
    if (root.ABBench && ABBench.isOpen && ABBench.isOpen()) ABBench.close();
    s.ui.panel = "craft"; s.ui.selected = null;
    if (root.ASHBOUND && ASHBOUND.refresh) ASHBOUND.refresh();
    cubeDecorate();
  }
  function cubeDecorate() {
    if (!cubeSep() || !root.document) return;
    var s = S(); if (!s || !s.ui || s.ui.panel !== "craft") return;
    var panel = document.getElementById("panel"); if (!panel) return;
    css();
    panel.classList.add("abs-cube");
    var h2 = panel.querySelector(".panel-head h2"); if (h2 && h2.textContent !== T("cubeTitle", "Cube")) h2.textContent = T("cubeTitle", "Cube");
    var row = panel.querySelector(".bench-open-row"); if (row && !row.classList.contains("abs-hide")) row.classList.add("abs-hide");
    var sc = panel.querySelector(".craft-scroll"); if (!sc) return;
    if (!sc.classList.contains("abs-cube-grid")) {
      sc.classList.add("abs-cube-grid");
      var kids = [].slice.call(sc.children).filter(function (e) { return !e.classList.contains("bench-open-row") && !(e.tagName === "P" && e.classList.contains("small")); });
      // order: cube sort row, cube grid, Pack h3, pack row, pack grid, recipes
      var cls = ["abs-c-cubesort", "abs-c-cube", "abs-c-packh", "abs-c-packrow", "abs-c-pack", "abs-c-recipes"];
      kids.forEach(function (e, i) { if (cls[i]) e.classList.add(cls[i]); });
    }
    var intro = sc.querySelector("p.small"); if (intro && intro.textContent !== T("cubeAbout", "Put pieces in the Cube, then tap Transmute.")) intro.textContent = T("cubeAbout", "Put pieces in the Cube, then tap Transmute.");
    var stack = sc.querySelector(".stack");
    if (stack && !stack.classList.contains("abs-recipes")) {
      var gold = 40; try { gold = 40; } catch (e) {}
      stack.classList.add("abs-recipes");
      stack.innerHTML = '<h3 class="abs-rh">' + esc(T("recipesHead", "Cube recipes")) + "</h3>" + (T("recipes", []) || []).map(function (r) {
        return '<p class="small" data-recipe="' + esc(r.id) + '"><strong>' + esc(r.name) + ".</strong> " + esc(fill(r.text, { gold: gold })) + "</p>";
      }).join("");
    }
    panel.querySelectorAll('[data-act="to-cube"]').forEach(function (b) {
      var lab = b.querySelector(".item-icon-lab"); var want = T("putInCube", "Put in Cube");
      if (lab) { if (lab.textContent !== want) lab.textContent = want; } else if (b.textContent.trim() !== want) b.textContent = want;
      if (b.getAttribute("aria-label") && b.getAttribute("aria-label") !== want) b.setAttribute("aria-label", want);
    });
  }
  function relabelCubeButtons() {
    if (!cubeSep()) return;
    document.querySelectorAll('[data-act="to-cube"] .item-icon-lab').forEach(function (l) { var want = T("putInCube", "Put in Cube"); if (l.textContent !== want) l.textContent = want; });
  }
  function wrapYard() {
    if (!root.ABZones || ABZones.__absCube) return; ABZones.__absCube = true;
    var oi = ABZones.interact, ow = ABZones.onWorld;
    ABZones.interact = function (e) {
      if (cubeSep() && e && e.kind === "forge" && e.st === "cube") { openCube(); return true; }
      return oi ? oi.apply(ABZones, arguments) : false;
    };
    ABZones.onWorld = function (w) {
      var r = ow ? ow.apply(ABZones, arguments) : undefined;
      try { addCube(w); } catch (e) {}
      return r;
    };
    try { var s = S(); if (s && s.world) addCube(s.world); } catch (e) {}
  }
  function addCube(w) {
    if (!cubeSep() || !w || w.kind !== "town" || !Array.isArray(w.props)) return;
    if (w.props.some(function (q) { return q && q.kind === "forge" && q.st === "cube"; })) return;
    var spot = (cubeCfg().extraTownSpots || {})[w.id]; if (!spot || spot.x == null) return;
    var d = (((D().forge || {}).stations) || {}).cube || {};
    w.props.push({ uid: "forge_cube", kind: "forge", st: "cube", name: d.name || "Cube", title: "", tab: null, talk: false, x: spot.x, y: spot.y, radius: .3 });
  }
  function hideBoxTab() {
    var f = D().forge; if (!cubeSep() || !f) return;
    f.tabs = f.tabs || {}; f.tabs.box = Object.assign({}, f.tabs.box || {}, { enabled: false });
    if (f.stations && f.stations.cube) f.stations.cube.name = T("cubeName", "Cube");
  }

  function css() {
    if (cssDone) return; cssDone = true;
    var s = document.createElement("style"); s.id = "ab-socket-style";
    s.textContent = [
      ".abs-hide{display:none !important}",
      ".item-side-strip [data-act=insert],.item-side-strip [data-act=pry]{display:none !important}",
      ".detail-scroll .sockets.abs-hide{display:none !important}",
      ".abs-socks{margin:1px 0 1px}",
      ".abs-row{display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;line-height:1}",
      ".abs-lab{font-size:11.5px;color:#e8d6b4;letter-spacing:.03em;font-weight:700}",
      ".abs-none{font-size:10.5px;color:#a8977c;text-align:center;margin:2px 0 0}",
      (function () { var q = pipCfg(), z = q.size || 7, g = q.gap == null ? 2 : q.gap, ins = q.inset == null ? 2 : q.inset;
        return ".sockdots{bottom:" + ins + "px !important;right:" + ins + "px !important;gap:" + g + "px !important;z-index:2;padding:1px;border-radius:" + z + "px;background:rgba(0,0,0,.55)}" +
          ".sockdots i{width:" + z + "px !important;height:" + z + "px !important;box-sizing:border-box;border-radius:50%;background:" + (q.empty || "#140e09") + " !important;box-shadow:none !important;border:1.5px solid " + (q.ring || "#f6e6c8") + "}" +
          ".sockdots i.on{background:" + (q.filled || "#ffc65a") + " !important;box-shadow:0 0 3px rgba(255,210,140,.8) !important}" +
          ".sockdots i.on[data-c]{background:var(--pc) !important}"; })(),
      ".abs-cells{display:inline-flex;gap:5px;align-items:center}",
      ".abs-cell{width:20px;height:20px;min-width:0;min-height:0;padding:0;border:0;background:none;display:inline-grid;place-items:center}",
      ".abs-cell svg{width:18px;height:18px;display:block}",
      ".abs-cell.full{cursor:pointer;filter:drop-shadow(0 0 3px rgba(255,200,120,.35))}",
      ".abs-socket-btn{min-height:26px;padding:2px 14px;border-radius:8px;border:1px solid #ffb060;background:linear-gradient(#5a3418,#3a2010);color:#ffd9a6;font:700 13px/1 'Noto Sans',system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;box-shadow:0 0 8px rgba(255,150,60,.25)}",
      ".abs-lines{margin-top:1px;display:flex;flex-direction:column;flex-wrap:nowrap;align-items:center;row-gap:1px}",
      ".abs-line .abs-sub{display:block;padding-left:13px}",
      ".abs-line{font-size:11px;color:#e8dcc4;line-height:1.2;text-align:center}",
      ".abs-line i{display:inline-block;width:8px;height:8px;border-radius:2px;transform:rotate(45deg);margin-right:5px;vertical-align:middle}",
      ".abs-line .abs-unsock{display:inline-grid;place-items:center;width:22px;height:18px;min-width:22px;min-height:0;margin:0 0 0 6px;padding:0;border-radius:6px;border:1px solid #b5483a;background:linear-gradient(#4a1c16,#2a100c);color:#ffb3a6;font:700 14px/1 'Noto Sans',system-ui,sans-serif;vertical-align:middle;cursor:pointer;touch-action:manipulation}",
      ".abs-line .abs-unsock:active{background:#6a241c;color:#fff}",
      /* v94b r224: when the item box had to shrink text to fit, the socket rows shrink with it so the whole Sockets block stays visible */
      ".detail.item-pop[data-ib-shrink] .abs-cell{width:16px;height:16px}",
      ".detail.item-pop[data-ib-shrink] .abs-cell svg{width:14px;height:14px}",
      ".detail.item-pop[data-ib-shrink] .abs-row{min-height:0}",
      ".detail.item-pop[data-ib-shrink] .abs-line .abs-unsock{width:18px;height:14px;min-width:18px;font-size:11px;margin-left:4px}",
      ".detail.item-pop[data-ib-shrink] .abs-socket-btn{min-height:20px;padding:1px 10px;font-size:11px}",
      ".rw-sockline{max-width:100%}",
      ".rw-sockline .bench-gated{max-width:100%;white-space:normal}",
      "#ab-socket-pick{position:fixed;inset:0;z-index:120;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:calc(var(--safe-t,0px) + 6px) calc(var(--safe-r,0px) + 10px) calc(var(--safe-b,0px) + 6px) calc(var(--safe-l,0px) + 10px)}",
      "#ab-socket-pick .absp-card{width:min(520px,100%);max-height:100%;display:flex;flex-direction:column;background:#1b1410;border:1px solid #8a6a3c;border-radius:12px;color:#efe4d2;font:13px/1.3 'Noto Sans',system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.7);padding:8px 10px}",
      "#ab-socket-pick .absp-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:15px;color:#ffd9a6}",
      "#ab-socket-pick .absp-x{width:34px;height:34px;border-radius:8px;border:1px solid #6b5536;background:#2a1f17;color:#efe4d2;font-size:20px;line-height:1}",
      "#ab-socket-pick .absp-about{font-size:12px;color:#b9a98f;margin:2px 0 6px}",
      "#ab-socket-pick .absp-list{overflow-y:auto;min-height:0;display:flex;flex-direction:column;gap:5px;-webkit-overflow-scrolling:touch}",
      "#ab-socket-pick .absp-sec{font-size:11px;color:#c9a46a;letter-spacing:.05em;text-transform:uppercase;margin-top:2px}",
      "#ab-socket-pick .absp-row{display:flex;align-items:center;gap:9px;min-height:46px;text-align:left;padding:4px 8px;border:1px solid #4a3a28;border-radius:9px;background:#241a13;color:#efe4d2}",
      "#ab-socket-pick .absp-ico{flex:0 0 34px;width:34px;height:38px;display:grid;place-items:center}",
      "#ab-socket-pick .absp-ico img,#ab-socket-pick .absp-ico svg,#ab-socket-pick .absp-ico canvas{max-width:34px;max-height:38px}",
      "#ab-socket-pick .absp-tx{display:flex;flex-direction:column;min-width:0}",
      "#ab-socket-pick .absp-nm{font-weight:700;color:#f3e6cc}",
      "#ab-socket-pick .absp-nm small{font-weight:400;color:#b9a98f;margin-left:4px}",
      "#ab-socket-pick .absp-nm small.wd{color:#9fe09f}",
      "#ab-socket-pick .absp-eff{font-size:12.5px;color:#ffd08a}",
      "#ab-socket-pick .absp-none{padding:10px;color:#b9a98f;text-align:center}",
      "#ab-socket-pick .absp-conf{display:flex;gap:10px;align-items:center;margin:8px 0}",
      "#ab-socket-pick .absp-ask{font-size:15px;color:#f3e6cc}",
      "#ab-socket-pick .absp-word{color:#9fe09f;font-size:12.5px}",
      "#ab-socket-pick .absp-btns{display:flex;gap:8px;justify-content:flex-end}",
      "#ab-socket-pick .absp-btn{min-height:40px;padding:4px 18px;border-radius:9px;border:1px solid #6b5536;background:#2a1f17;color:#efe4d2;font-weight:700}",
      "#ab-socket-pick .absp-btn.pri{border-color:#ffb060;background:linear-gradient(#5a3418,#3a2010);color:#ffd9a6}",
      "#panel.abs-cube .abs-recipes h3.abs-rh{margin:6px 0 2px;font-size:13px;color:#ffd9a6}",
      /* Cube screen laid out in columns so cube, pack and recipes fit 844x390 without scrolling */
      "#panel.abs-cube .craft-scroll.abs-cube-grid{display:grid;grid-template-columns:auto minmax(0,1fr) minmax(0,300px);grid-template-rows:auto auto auto minmax(0,1fr);column-gap:16px;row-gap:4px;align-content:start;overflow:auto}",
      "#panel.abs-cube .abs-cube-grid>p.small{grid-column:1/-1;grid-row:1}",
      "#panel.abs-cube .abs-c-cubesort{grid-column:1;grid-row:2}",
      "#panel.abs-cube .abs-c-cube{grid-column:1;grid-row:3/6;align-self:start}",
      "#panel.abs-cube .abs-c-packh{grid-column:2;grid-row:2;margin:0;align-self:center}",
      "#panel.abs-cube .abs-c-packrow{grid-column:2;grid-row:3}",
      "#panel.abs-cube .abs-c-pack{grid-column:2;grid-row:4/6;align-self:start;justify-self:start}",
      "#panel.abs-cube .abs-c-recipes{grid-column:3;grid-row:2/6;align-self:start}",
      "#panel.abs-cube .abs-c-recipes p.small{margin:0 0 3px;font-size:12px;line-height:1.25}",
      "#panel.abs-cube .abs-cube-grid .grid{--cell:24px}",
      "#panel.abs-cube .abs-c-packrow .btn{min-height:32px;padding:2px 8px;font-size:11px}",
      "#panel.abs-cube .abs-c-cubesort .btn{min-height:32px;padding:2px 8px;font-size:11px}",
      "#panel.abs-cube .abs-c-pack .gitem .iname{font-size:8px}",
      "#panel.abs-cube .abs-c-packrow{display:none !important}",
      "#panel.abs-cube .abs-c-cubesort{display:none !important}",
      /* v94b N-ItemCardReskin (Scott Dec 21, t2016u): SOCKET button, socket bezels and stat / gem / rune lines in the painted dark-fantasy card language. */
      ".abs-socket-btn{border-radius:3px;border:1px solid transparent;background:linear-gradient(180deg,#4a2c16,#241408);color:#ffe2b0;font:400 12.5px/1 'AB Cinzel',Georgia,serif;letter-spacing:.12em;text-shadow:0 1px 1px #000,0 0 6px rgba(255,140,60,.35);box-shadow:inset 0 0 0 1px #8a6234,inset 0 0 0 2px #1a0f08,inset 0 1px 0 rgba(255,210,150,.18),0 1px 3px rgba(0,0,0,.7)}",
      "html.ua-ready .abs-socket-btn{background:none !important;box-shadow:none;border-image:var(--ua-btn-ember) 0 65 fill / 0 12px stretch;color:#ffe9c8}",
      ".abs-socket-btn:active{filter:brightness(1.15)}",
      ".abs-lab{font-family:'AB Marcellus',Georgia,serif;font-weight:400;letter-spacing:.1em;text-transform:uppercase;color:#d8bd90}",
      ".abs-cell.full{filter:drop-shadow(0 0 3px rgba(255,190,110,.45)) drop-shadow(0 1px 1px #000)}",
      ".abs-lines{row-gap:2px}",
      ".abs-line{font-family:'AB Marcellus',Georgia,serif;color:#ecdcbd;letter-spacing:.015em;text-shadow:0 1px 1px rgba(0,0,0,.8)}",
      ".abs-line b{font-weight:400;color:#f3dcb0}",
      ".abs-line i{width:7px;height:7px;border-radius:1px;box-shadow:0 0 0 1px #1a0f08,0 0 0 2px #8a6234,0 0 4px rgba(255,190,110,.35)}",
      ".abs-line .abs-unsock{border-radius:3px;border:1px solid #8a3428;background:linear-gradient(#4a1c16,#240c09);box-shadow:inset 0 0 0 1px #1a0a08;font-family:'AB Cinzel',Georgia,serif}",
      ".detail.item-pop .detail-scroll .affix{font-family:'AB Marcellus',Georgia,serif;letter-spacing:.012em;text-shadow:0 1px 1px rgba(0,0,0,.75)}",
      ".detail.item-pop .detail-scroll .le-base{font-family:'AB Marcellus',Georgia,serif;color:#f0e2c6}",
      ".detail.item-pop .detail-scroll .affix::before{border-left-color:#d8a552;filter:drop-shadow(0 0 2px rgba(255,170,80,.35))}",
      ".detail.item-pop .detail-scroll .affix .affix-meta{font-family:'AB Marcellus',Georgia,serif}",
    ].join("\n");
    (document.head || document.documentElement).appendChild(s);
  }

  function init() {
    if (!on()) return;
    hideBoxTab(); wrapYard(); css();
    document.addEventListener("click", onClick, true);
    var mo = new MutationObserver(function () { relabelCubeButtons(); schedule(); });
    mo.observe(document.body, { childList: true, subtree: true });
    schedule();
  }
  function boot() {
    if (root.ASHBOUND_DATA_READY && root.ASHBOUND_DATA_READY.then) root.ASHBOUND_DATA_READY.then(function () { setTimeout(init, 0); }, function () {});
    else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  }
  if (root.document) boot();
  root.ABSocket = { wordHost: wordHost, pipColor: pipColor, isJewel: isJewel, open: openPicker, close: closePicker, socketInto: socketInto, removeAt: removeAt, owned: function () { return owned(S().player); }, effectText: effectText, effective: effective, fillMods: fillMods, openCube: openCube, view: V, locate: locate };
})(typeof window !== "undefined" ? window : self);
