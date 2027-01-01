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
     - (v94d N-RemoveWeaponHitCap: the flat elemental weapon-hit cap is gone; flat adds always show in full, sheet.coreFlatCut stays 0)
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
    var snapSocks = socks.slice(), snapWord = it.runeword, hadWord = "runeword" in it, snapWords = Array.isArray(it.runewords) ? it.runewords.slice() : null, hp = p.hp, mana = p.mana, rev = s.ui ? s.ui.rev : 0;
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
    socks.length = 0; for (var q = 0; q < snapSocks.length; q++) socks.push(snapSocks[q]); if (hadWord) it.runeword = snapWord; if (snapWords) it.runewords = snapWords; // restore in place (same array)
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
    if (res.focusCapped) notes.push(fill(g.focusCap || "Focus from gear caps at {cap}", { cap: focusCap() }));
    if (notes.length) t += (t ? " " : "") + "(" + notes.join("; ") + ")";
    res.text = t;
    return res;
  }
  function effectText(it, f, idx) { return effective(it, f, idx).text; }
  function gemColor(f) { if (!f) return "#bfae92"; if (f.color) return f.color; if (f.gemId) { var g = (D().shards || []).find(function (x) { return x.id === f.gemId; }); if (g && g.color) return g.color; } return f.rarity === "rune" ? "#ff8a4a" : "#bfae92"; }
  function iconHtml(f) { try { if (root.ASHBOUND && ASHBOUND.itemIcon) return ASHBOUND.itemIcon(f); } catch (e) {} return ""; }
  function isTwin(it) { return !!(it && (it.twinRuneword || it.uniqueId === "ashen_twinrune_crown")); }
  function openIndex(it) { return (it.sockets || []).findIndex(function (x) { return !x; }); }
  function openIndexForPair(it, pIdx) {
    if (!it || !(pIdx === 0 || pIdx === 1)) return openIndex(it);
    var socks = it.sockets || [], base = pIdx * 2;
    if (!socks[base]) return base;
    if (!socks[base + 1]) return base + 1;
    return -1;
  }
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

  function socketInto(uid, key, pairIdx) {
    var s = S(), p = s && s.player, L = locate(uid); if (!p || !L) return { ok: false, toast: T("gone", "That gem is no longer there.") };
    var it = L.item;
    var twin = isTwin(it) && (pairIdx === 0 || pairIdx === 1);
    var targetIdx = twin ? openIndexForPair(it, pairIdx) : openIndex(it);
    if (targetIdx < 0) return { ok: false, toast: twin ? ("Pair " + (pairIdx + 1) + " is full.") : T("full", "Every socket is full.") };
    var grp = owned(p).find(function (g) { return g.key === key; }); if (!grp) return { ok: false, toast: T("gone", "That gem is no longer there.") };
    var tk = takeOwned(p, grp); if (!tk) return { ok: false, toast: T("gone", "That gem is no longer there.") };
    var r = root.abSock ? (twin ? root.abSock.put(it, tk.it, targetIdx) : root.abSock.put(it, tk.it)) : { ok: false, reason: "Sockets are not ready." };
    if (!r.ok) { tk.back(); return { ok: false, toast: r.reason }; }
    if (s.sfx) s.sfx.push("socket");
    var formed = r.runeword || (!isTwin(it) && it.runeword ? ((D().runewords || []).find(function (w) { return w.id === it.runeword; }) || { name: it.runeword }) : null);
    var msg = formed ? fill(T("runeword", "{word}! The runeword wakes."), { word: formed.name || formed })
      : fill(T("socketed", "{gem} socketed in {name}."), { gem: tk.it.name, name: twin ? (it.name + " (Pair " + (pairIdx + 1) + ")") : it.name });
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
    var socks = it.sockets || [], n = it.socketMax || 0;
    if (isTwin(it)) {
      var th = '<div class="abs-twin-pairs" data-abs-row="' + esc(it.uid) + '">';
      for (var p = 0; p < 2; p++) {
        var b = p * 2, s0 = socks[b], s1 = socks[b + 1], usedP = (s0 ? 1 : 0) + (s1 ? 1 : 0);
        var wid = Array.isArray(it.runewords) ? it.runewords[p] : null;
        var wdef = wid ? (D().runewords || []).find(function (x) { return x.id === wid; }) : null;
        th += '<div class="abs-row abs-pair-row" data-abs-pair="' + p + '"><span class="abs-lab">Pair ' + (p + 1) + '</span><span class="abs-cells">';
        for (var k = 0; k < 2; k++) {
          var idx = b + k, f = socks[idx];
          if (f) th += '<button type="button" class="abs-cell full" data-abs-act="remove" data-i="' + idx + '" aria-label="' + esc(f.name + ", " + T("filledTap", "tap to take out")) + '" title="' + esc(f.name) + '">' + gemSvg(gemColor(f), true) + "</button>";
          else th += '<span class="abs-cell empty" aria-label="' + esc(T("emptySocket", "Empty socket")) + '">' + gemSvg(null, false) + "</span>";
        }
        th += "</span>";
        if (wdef) th += '<span class="abs-pair-word">' + esc(wdef.name) + "</span>";
        else if (usedP < 2) th += '<button type="button" class="abs-socket-btn" data-abs-act="open" data-uid="' + esc(it.uid) + '" data-pair="' + p + '">' + esc(T("socketBtn", "Socket")) + "</button>";
        else th += '<span class="abs-pair-word muted">2 / 2</span>';
        th += "</div>";
      }
      th += "</div>";
      var tlines = [];
      for (var tj = 0; tj < 4; tj++) {
        var tg = socks[tj]; if (!tg) continue;
        var te = effectText(it, tg, tj);
        var tparts = te ? String(te).split(/, (?![^()]*\))/) : [];
        var pTag = tj < 2 ? "P1" : "P2";
        tlines.push('<div class="abs-line" data-abs-fill="' + tj + '" data-abs-act="remove" data-i="' + tj + '" title="' + esc(T("removeAria", "Take out") + " " + tg.name) + '"><span class="abs-pair-tag">' + pTag + '</span><i style="background:' + esc(gemColor(tg)) + '"></i><b>' + esc(tg.name) + "</b>" + (tparts.length ? ": " + esc(tparts[0]) : "") + tparts.slice(1).map(function (x) { return '<span class="abs-sub">' + esc(x) + "</span>"; }).join("") +
          ' <button type="button" class="abs-unsock" data-abs-act="remove" data-i="' + tj + '" aria-label="' + esc(T("removeAria", "Take out") + " " + tg.name) + '" title="' + esc(T("removeAria", "Take out") + " " + tg.name) + '">×</button></div>');
      }
      if (tlines.length) th += '<div class="abs-lines">' + tlines.join("") + "</div>";
      return th;
    }
    var h = '<div class="abs-row" data-abs-row="' + esc(it.uid) + '"><span class="abs-lab">' + esc(fill(T("socketsHead", "Sockets {used} / {n}"), { used: socks.filter(Boolean).length, n: n })) + '</span><span class="abs-cells">';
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
    if (ABItemBox.refreshReadable && ABItemBox.refreshReadable()) return;
    if (sc.scrollHeight > sc.clientHeight) { try { if (ABItemBox.fitActive) ABItemBox.fitActive(); ABItemBox.layout(); } catch (e) {} }
  }
  function schedule() { if (pend) return; pend = requestAnimationFrame(function () { pend = 0; try { decorate(); cubeDecorate(); } catch (e) { if (root.console) console.warn("ab-socket", e); } }); }

  /* ---------- picker ----------
     v94g TTPC-313 N-SocketPickerOverhaul (Scott Dec 22, t2091u): the long flat list is now a painted picker in the Makings
     window's style: Gems / Runes tabs, a tier filter (gem tiers, rune bands), a small search box, and a compact card grid that
     uses the game's own painted gem / rune icons. The open tab, tier filter, search text and scroll position of each tab are
     remembered (M) across closing, socketing and switching items, so a rune is not hunted again for every socket.
     Scroll: the grid keeps its own place per tab / filter / search; a re-render never sends it back to the top. */
  var M = { tab: null, tier: { gem: "all", rune: "all", word: "all" }, q: { gem: "", rune: "", word: "" }, scroll: {} };
  var GEM_TIERS = [["1", "T1"], ["2", "T2 Cut"], ["3", "T3 Flawless"], ["4", "T4 Radiant"]];
  var RUNE_BANDS = [["low", "Low"], ["mid", "Mid"], ["high", "High"]];
  function completesWord(it, f) {
    if (!f || !f.runeId) return null;
    if (isTwin(it)) {
      if (!wordHost(it)) return null;
      var pIdx = (V.pair === 0 || V.pair === 1) ? V.pair : (openIndexForPair(it, 0) >= 0 ? 0 : 1);
      var ixT = openIndexForPair(it, pIdx); if (ixT < 0) return null;
      var base = pIdx * 2, socksT = (it.sockets || []).slice();
      socksT[ixT] = f;
      var r0 = socksT[base] && socksT[base].runeId, r1 = socksT[base + 1] && socksT[base + 1].runeId;
      if (!r0 || !r1) return null;
      var otherWord = Array.isArray(it.runewords) ? it.runewords[1 - pIdx] : null;
      return (D().runewords || []).find(function (w) { return w.runes.length === 2 && (w.slots || []).indexOf(it.slot) >= 0 && w.runes[0] === r0 && w.runes[1] === r1 && w.id !== otherWord; }) || null;
    }
    if (it.runeword) return null;
    var socks = (it.sockets || []).slice(), ix = openIndex(it); if (ix < 0) return null;
    socks[ix] = f;
    if (!wordHost(it)) return null;
    var ids = socks.map(function (x) { return x && x.runeId || null; }); if (ids.some(function (x) { return !x; })) return null;
    return (D().runewords || []).find(function (w) { return w.runes.length === (it.socketMax || 0) && (w.slots || []).indexOf(it.slot) >= 0 && w.runes.every(function (r, i) { return r === ids[i]; }); }) || null;
  }
  function pickerEl() { return document.getElementById("ab-socket-pick"); }
  function runesOn() { return sockCfg().includeRunes !== false; }
  function kindOf(g) { return g.item.rarity === "rune" ? "rune" : "gem"; }
  function defOf(g) {
    var it = g.item;
    if (it.rarity === "rune") return (D().runes || []).find(function (x) { return x.id === it.runeId; }) || it;
    return (D().shards || []).find(function (x) { return x.id === it.gemId; }) || it;
  }
  function bandOf(g) {
    var d = defOf(g);
    if (root.ABRunes && ABRunes.runeBand) { try { var k = d.tierBand || (d.elder || d.tier >= 9 ? "high" : d.tier >= 5 ? "mid" : "low"); return k; } catch (e) {} }
    return d.tierBand || (d.tier >= 9 ? "high" : d.tier >= 5 ? "mid" : "low");
  }
  function curTab(list) {
    if (!runesOn()) return "gem";
    if (M.tab === "gem" || M.tab === "rune") return M.tab;
    if (M.tab === "word" && root.ABRunes) return "word";
    var hasG = list.some(function (g) { return kindOf(g) === "gem"; }), hasR = list.some(function (g) { return kindOf(g) === "rune"; });
    return !hasG && hasR ? "rune" : "gem";
  }
  function scrollKey(tab) { if (tab === "word") return "word"; return tab + "|" + (M.tier[tab] || "all") + "|" + (M.q[tab] || "").trim().toLowerCase(); }
  function matches(g, tab) {
    var tier = M.tier[tab] || "all", q = (M.q[tab] || "").trim().toLowerCase(), d = defOf(g);
    if (tier !== "all") {
      if (tab === "gem" && String(d.tier || g.item.tier || 1) !== tier) return false;
      if (tab === "rune" && bandOf(g) !== tier) return false;
    }
    if (q && String(g.item.name || "").toLowerCase().indexOf(q) < 0) return false;
    return true;
  }
  function effectLines(it, f) {
    var t = effectText(it, f);
    return String(t || "").split(/,\s+(?=[+\-\dA-Z(])/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function linesHtml(it, f) { return effectLines(it, f).map(function (l) { return '<span class="absp-eff">' + esc(l) + "</span>"; }).join(""); }
  function cardHtml(it, p, g, tab) {
    var w = completesWord(it, g.item);
    var req = fillReq(g.item), locked = (g.item.rarity === "rune" || g.item.rarity === "gem") && (p.level || 1) < req;
    var d = defOf(g), band = tab === "rune" ? "T" + (d.tier || g.item.tier || 1) + " \u00b7 Lv " + req : gemTag(g.item);
    var wh = g.list.every(function (x) { return x.where === "stash"; }) ? T("whereStash", "Stash") : g.list.every(function (x) { return x.where === "stowed"; }) ? T("whereStowed", "Stowed") : "";
    var col = gemColor(g.item);
    return '<button type="button" class="absp-row absp-tile' + (locked ? " is-locked" : "") + '" style="--mc:' + esc(col) + '"' + (locked ? " disabled" : ' data-abs-act="pick"') + ' data-key="' + esc(g.key) + '"' + (matches(g, tab) ? "" : " hidden") + '><span class="absp-top"><span class="absp-ico">' + iconHtml(g.item) + '</span><span class="absp-nm">' + esc(g.item.name) + (g.n > 1 ? ' <small class="ct">' + esc(fill(T("count", "x{n}"), { n: g.n })) + "</small>" : "") + '</span></span>' +
      '<span class="absp-meta">' + esc(band) + (wh ? ' <small class="wh">' + esc(wh) + "</small>" : "") + (locked ? ' <small class="no">Req Lv ' + req + "</small>" : (w ? ' <small class="wd">' + esc(fill(T("completes", "completes {word}"), { word: w.name })) + "</small>" : "")) + "</span>" +
      linesHtml(it, g.item) + "</button>";
  }
  /* ---------- r407 N-SocketRunewordTab: compatible runewords for this item ---------- */
  function wordPair(it) {
    if (!isTwin(it)) return null;
    if (V.pair === 0 || V.pair === 1) return V.pair;
    var socks = it.sockets || [];
    for (var i = 0; i < 2; i++) if (!socks[i * 2] && !socks[i * 2 + 1]) return i;
    for (var j = 0; j < 2; j++) if (!socks[j * 2] || !socks[j * 2 + 1]) return j;
    return 0;
  }
  function fittingWords(it) {
    var R = root.ABRunes;
    if (!it || !R || !wordHost(it)) return [];
    var twin = isTwin(it), n = twin ? 2 : (it.socketMax || 0);
    if (n < 2) return [];
    return (D().runewords || []).filter(function (w) {
      return w && w.runes && w.runes.length === n && (w.slots || []).indexOf(it.slot) >= 0;
    });
  }
  function wordState(p, it, w) {
    var R = root.ABRunes, own = R.owned(p), counts = Object.assign({}, own), pair = wordPair(it);
    var socks = it.sockets || [], target = pair == null ? socks : [socks[pair * 2], socks[pair * 2 + 1]];
    var missing = [], missOrder = [], reasons = [];
    var runes = w.runes.map(function (id) {
      var rd = R.rune(id) || { id: id, name: id, mods: {} };
      var have = counts[id] > 0;
      if (have) counts[id]--;
      else {
        if (!missing[id]) { missing[id] = 0; missOrder.push(id); }
        missing[id]++;
      }
      return { id: id, def: rd, have: have, owned: own[id] || 0 };
    });
    var bands = ["low", "mid", "high"], band = 0;
    w.runes.forEach(function (id) {
      var d = bandOf({ item: { rarity: "rune", runeId: id } });
      band = Math.max(band, bands.indexOf(d));
    });
    var duplicate = pair != null && R.pairWord(it, 1 - pair) === w.id;
    var active = pair != null ? R.pairWord(it, pair) === w.id : it.runeword === w.id;
    var blocked = "";
    if (active) blocked = pair != null ? "Active in Pair " + (pair + 1) : "Already active in this item";
    else if (duplicate) blocked = "Already in Pair " + (2 - pair) + "; each pair needs a different runeword";
    else if (target.some(Boolean) || (pair == null && it.runeword)) blocked = pair != null ? "Empty Pair " + (pair + 1) + " first" : "Empty this item's sockets first";
    var req = R.wordReqLevel(w);
    var ignore = !!(root.ASHBOUND_CONFIG && root.ASHBOUND_CONFIG.STAGING && root.ABSTG_IGNORE === true);
    var locked = !ignore && (p.level || 1) < req;
    if (missOrder.length) reasons.push("Needs " + missOrder.map(function (id) {
      return (missing[id] > 1 ? missing[id] + "× " : "") + ((R.rune(id) || {}).name || id);
    }).join(", "));
    if (locked) reasons.push("Requires level " + req);
    if (blocked) reasons.push(blocked);
    return { w: w, pair: pair, runes: runes, missing: missOrder.length, band: bands[band], reasons: reasons, ready: !reasons.length, req: req };
  }
  function wordBonus(it, w) {
    var R = root.ABRunes;
    var lines = (root.abModLines ? root.abModLines(w.mods || {}) : []).map(plain).filter(Boolean);
    var sig = R.signatureById(w.id), sigLine = "";
    if (sig) {
      var preview = JSON.parse(JSON.stringify(it));
      preview.runeword = w.id;
      if (isTwin(it)) {
        preview.runewords = [w.id, null];
        preview.sockets = w.runes.map(function (id) {
          var rd = R.rune(id) || {};
          return { rarity: "rune", runeId: id, name: rd.name || id, mods: rd.mods || {} };
        }).concat([null, null]);
      } else {
        preview.sockets = w.runes.map(function (id) {
          var rd = R.rune(id) || {};
          return { rarity: "rune", runeId: id, name: rd.name || id, mods: rd.mods || {} };
        });
      }
      sigLine = plain(R.sigText(preview, sig));
    }
    return { lines: lines, sig: sigLine };
  }
  function wordFilter(st, search) {
    var tier = M.tier.word || "all", q = (M.q.word || "").trim().toLowerCase();
    if (tier === "ready" ? !st.ready : tier !== "all" && tier !== st.band) return false;
    return !q || search.indexOf(q) >= 0;
  }
  function wordCard(p, it, st) {
    var w = st.w, bonus = wordBonus(it, w);
    var runeHtml = st.runes.map(function (r, i) {
      var mods = r.def.mods && root.abModLines ? root.abModLines(r.def.mods).map(plain).filter(Boolean) : [];
      var top = '<span class="absp-rw-runehead"><b>' + (i + 1) + ". " + esc(r.def.name) + '</b> <small>' +
        (r.have ? "Owned (" + r.owned + ")" : "Missing") + "</small></span>";
      return '<li class="absp-rw-rune ' + (r.have ? "is-owned" : "is-missing") + '" data-rune="' + esc(r.id) + '">' +
        top + mods.map(function (l) { return '<span class="absp-rw-rmod">' + esc(l) + "</span>"; }).join("") + "</li>";
    });
    var cls = "";
    if (w.classId) {
      var classes = D().classes || [], cl = Array.isArray(classes) ? classes : (classes.classes || []);
      var c = Array.isArray(cl) ? cl.find(function (x) { return x.id === w.classId; }) : null;
      cls = c && c.name ? c.name : String(w.classId).replace(/_/g, " ");
    }
    var search = [w.name, cls].concat(st.runes.map(function (r) { return r.def.name; }), bonus.lines, [bonus.sig]).join(" ").toLowerCase();
    var ok = wordFilter(st, search);
    var action = st.ready ? '<button type="button" class="absp-btn pri absp-rw-go" data-abs-act="word" data-word="' + esc(w.id) + '"' +
      (st.pair != null ? ' data-pair="' + st.pair + '"' : "") + ">Socket all</button>" : "";
    return '<div class="absp-row absp-tile absp-rw' + (st.ready ? " is-ready" : " is-dim") + '" data-rw-card="' + esc(w.id) +
      '" data-band="' + st.band + '" data-ready="' + (st.ready ? "1" : "0") + '" data-search="' + esc(search) + '"' + (ok ? "" : " hidden") + ">" +
      '<div class="absp-top"><span class="absp-nm">' + esc(w.name) + (cls ? "<small>" + esc(cls) + "</small>" : "") + "</span>" + action + "</div>" +
      '<div class="absp-rw-body"><ol class="absp-rw-runes">' + runeHtml.join("") + '</ol><div class="absp-rw-bonus">' +
      (bonus.sig ? '<span class="absp-eff absp-rw-sig">' + esc(bonus.sig) + "</span>" : "") +
      bonus.lines.map(function (l) { return '<span class="absp-eff">' + esc(l) + "</span>"; }).join("") + "</div></div>" +
      (st.reasons.length ? '<div class="absp-rw-need">' + st.reasons.map(function (x) { return "<div>" + esc(x) + "</div>"; }).join("") + "</div>" : "") +
      "</div>";
  }

  function pickerHtml() {
    var s = S(), p = s.player, L = locate(V.uid); if (!L) return "";
    var it = L.item, runes = runesOn(), list = owned(p), tab = curTab(list);
    var socks = it.sockets || [], used = socks.filter(Boolean).length;
    var tabs = runes ? '<div class="absp-tabs" role="tablist">' + [["gem", T("gemsHead", "Gems")], ["rune", T("runesHead", "Runes")]].concat(root.ABRunes ? [["word", "Runewords"]] : []).map(function (t) {
      var n = t[0] === "word" ? fittingWords(it).length : list.filter(function (g) { return kindOf(g) === t[0]; }).reduce(function (a, g) { return a + g.n; }, 0);
      return '<button type="button" class="absp-tab' + (tab === t[0] ? " is-on" : "") + '" role="tab" aria-selected="' + (tab === t[0]) + '" data-abs-act="tab" data-tab="' + t[0] + '">' + esc(t[1]) + ' <small>' + n + "</small></button>";
    }).join("") + "</div>" : "";
    var pairLabel = isTwin(it) && (V.pair === 0 || V.pair === 1) ? (" \u00b7 Pair " + (V.pair + 1)) : "";
    var head = '<div class="absp-head"><b class="absp-title">' + esc(fill(T("pickTitle", "Socket {name}"), { name: it.name }) + pairLabel) + '</b>' + tabs + '<button type="button" class="absp-x" data-abs-act="close" aria-label="' + esc(T("cancel", "Close")) + '">\u00d7</button></div>';
    if (V.pick) {
      var grp = owned(p).find(function (g) { return g.key === V.pick; });
      if (!grp) V.pick = null;
      else {
        var w = completesWord(it, grp.item);
        return '<div class="absp-card absp-confirm" data-absp-confirm="1">' + head + '<div class="absp-conf"><span class="absp-ico big" style="--mc:' + esc(gemColor(grp.item)) + '">' + iconHtml(grp.item) + '</span><div class="absp-ct"><div class="absp-ask">' + esc(fill(T("confirmAsk", "Put {gem} in {name}?"), { gem: grp.item.name, name: it.name })) + "</div>" +
          '<div class="absp-in">' + esc(it.slot === "weapon" ? T("inWeapon", "In this weapon:") : T("inItem", "In this item:")) + "</div>" + linesHtml(it, grp.item) + (w ? '<div class="absp-word">' + esc(fill(T("completes", "completes {word}"), { word: w.name })) + "</div>" : "") + "</div></div>" +
          '<div class="absp-btns"><button type="button" class="absp-btn pri" data-abs-act="confirm">' + esc(T("confirmYes", "Socket it")) + '</button><button type="button" class="absp-btn" data-abs-act="back">' + esc(T("confirmNo", "Back")) + "</button></div></div>";
      }
    }
    var tiers = tab === "word" ? RUNE_BANDS.concat([["ready", "Ready"]]) : tab === "rune" ? RUNE_BANDS : GEM_TIERS, cur = M.tier[tab] || "all";
    var chips = '<div class="absp-tiers">' + [["all", "All"]].concat(tiers).map(function (t) {
      return '<button type="button" class="absp-chip' + (cur === t[0] ? " is-on" : "") + '" data-abs-act="tier" data-tier="' + t[0] + '">' + esc(t[1]) + "</button>";
    }).join("") + '</div><input type="search" class="absp-q" data-absp-q="1" placeholder="Search" aria-label="Search gems and runes" autocomplete="off" value="' + esc(M.q[tab] || "") + '">';
    if (tab === "word") {
      var states = fittingWords(it).map(function (w, i) { var st = wordState(p, it, w); st.order = i; return st; });
      states.sort(function (a, b) { return (Number(b.ready) - Number(a.ready)) || (a.missing - b.missing) || (a.order - b.order); });
      var wp = wordPair(it), about;
      if (wp != null) {
        about = '<span class="absp-about absp-rw-pairs" role="group" aria-label="Socket pair">' + [0, 1].map(function (i) {
          var existing = root.ABRunes.pairWord(it, i), ew = existing && root.ABRunes.word(existing);
          return '<button type="button" class="absp-chip' + (wp === i ? " is-on" : "") + '" data-abs-act="word-pair" data-pair="' + i + '" aria-pressed="' + (wp === i) + '"' +
            (ew ? ' title="' + esc(ew.name) + '"' : "") + ">Pair " + (i + 1) + "</button>";
        }).join("") + "</span>";
      } else about = '<span class="absp-about">' + esc((it.socketMax || socks.length) + " sockets") + "</span>";
      var cards = states.map(function (st) { return wordCard(p, it, st); });
      var visible = cards.filter(function (c) { return c.slice(0, c.indexOf("><div")).indexOf(" hidden") < 0; }).length;
      return '<div class="absp-card absp-wordcard" data-absp-tab="word">' + head +
        '<div class="absp-bar">' + about + chips.replace('aria-label="Search gems and runes"', 'aria-label="Search runewords"') + "</div>" +
        '<div class="absp-list absp-grid absp-rw-list" id="absp-list" data-ab-scroll-root="socket-pick-' + esc(scrollKey(tab)) + '">' +
        cards.join("") +
        (!states.length ? '<div class="absp-none">No runewords fit this item.</div>' : "") +
        '<div class="absp-none absp-nomatch"' + (states.length && !visible ? "" : " hidden") + ">Nothing matches this filter.</div></div></div>";
    }
    var mine = list.filter(function (g) { return kindOf(g) === tab; });
    var shown = mine.filter(function (g) { return matches(g, tab); }).length;
    var h = '<div class="absp-card" data-absp-tab="' + tab + '">' + head +
      '<div class="absp-bar"><span class="absp-about">' + esc("Next empty socket \u00b7 " + used + " / " + (it.socketMax || socks.length) + " filled") + "</span>" + chips + "</div>";
    h += '<div class="absp-list absp-grid" id="absp-list" data-ab-scroll-root="socket-pick-' + esc(scrollKey(tab)) + '">';
    if (!mine.length) h += '<div class="absp-none">' + esc(tab === "rune" ? "You have no runes." : T("none", "You have no gems. Bosses and some monsters drop gems.")) + "</div>";
    mine.forEach(function (g) { h += cardHtml(it, p, g, tab); });
    /* the other tab's cards stay in the DOM, hidden, so older checks that read every .absp-row still find owned runes / gems */
    list.filter(function (g) { return kindOf(g) !== tab; }).forEach(function (g) { h += cardHtml(it, p, g, kindOf(g)).replace(' data-key=', ' data-absp-other="1" hidden data-key='); });
    h += '<div class="absp-none absp-nomatch"' + (mine.length && !shown ? "" : " hidden") + ">Nothing matches this filter.</div>";
    h += "</div></div>";
    return h;
  }
  function listEl() { var el = pickerEl(); return el && el.querySelector(".absp-list"); }
  function saveScroll() { var l = listEl(); if (l) { var k = l.getAttribute("data-ab-scroll-root"); M.scroll[k] = l.scrollTop; } }
  function applyScroll() {
    var l = listEl(); if (!l) return;
    var top = M.scroll[l.getAttribute("data-ab-scroll-root")] || 0;
    l.scrollTop = top;
    var moved = false;
    if (l.classList.contains("absp-rw-list")) {
      /* A delayed restore must not pull the player back after they scroll the new tab. */
      ["wheel", "touchstart", "touchmove", "keydown"].forEach(function (type) {
        l.addEventListener(type, function () { moved = true; }, { passive: true, once: true });
      });
      l.addEventListener("scroll", function () {
        if (l.scrollTop > 1 && Math.abs(l.scrollTop - top) > 1) moved = true;
      });
    }
    var keep = function () { var x = listEl(); if (!moved && x && x === l && Math.abs(x.scrollTop - top) > 1 && x.scrollHeight - x.clientHeight >= top - 1) x.scrollTop = top; };
    if (root.requestAnimationFrame) { requestAnimationFrame(keep); requestAnimationFrame(function () { requestAnimationFrame(keep); }); }
    setTimeout(keep, 60);
  }
  function renderPicker(keepFocus) {
    var el = pickerEl();
    if (!V.open) { if (el) el.remove(); return; }
    if (!locate(V.uid) || !hasOpen(locate(V.uid).item) && !V.pick) { V.open = false; if (el) el.remove(); return; }
    if (!el) { el = document.createElement("div"); el.id = "ab-socket-pick"; document.body.appendChild(el); bindSearch(el); }
    saveScroll();
    var act = document.activeElement, foc = keepFocus && act && el.contains(act) && act.hasAttribute("data-absp-q");
    var caret = foc ? act.selectionStart : null;
    el.innerHTML = pickerHtml();
    applyScroll();
    if (foc) { var q = el.querySelector(".absp-q"); if (q) { try { q.focus({ preventScroll: true }); if (caret != null) q.setSelectionRange(caret, caret); } catch (e) {} } }
  }
  /* search filters cards in place (no rebuild), so typing never moves the grid or drops focus */
  function applyFilter() {
    var el = pickerEl(); if (!el) return;
    var card = el.querySelector(".absp-card[data-absp-tab]"); if (!card) return;
    var tab = card.getAttribute("data-absp-tab");
    if (tab === "word") {
      var all = el.querySelectorAll("[data-rw-card]"), shownW = 0, qW = (M.q.word || "").trim().toLowerCase(), tW = M.tier.word || "all";
      var wl = listEl(), before = wl ? wl.scrollTop : 0;
      all.forEach(function (b) {
        var ok = (tW === "all" || (tW === "ready" ? b.getAttribute("data-ready") === "1" : b.getAttribute("data-band") === tW)) &&
          (!qW || (b.getAttribute("data-search") || "").indexOf(qW) >= 0);
        b.hidden = !ok; if (ok) shownW++;
      });
      var nw = el.querySelector(".absp-nomatch"); if (nw) nw.hidden = !(all.length && !shownW);
      if (wl) { wl.scrollTop = before; M.scroll[wl.getAttribute("data-ab-scroll-root")] = wl.scrollTop; }
      return;
    }
    var list = owned(S().player), byKey = {};
    list.forEach(function (g) { byKey[g.key] = g; });
    var shown = 0, mine = 0;
    el.querySelectorAll(".absp-row:not([data-absp-other])").forEach(function (b) {
      var g = byKey[b.getAttribute("data-key")]; if (!g) return; mine++;
      var ok = matches(g, tab); b.hidden = !ok; if (ok) shown++;
    });
    var nm = el.querySelector(".absp-nomatch"); if (nm) nm.hidden = !(mine && !shown);
    var l = listEl(); if (l) l.setAttribute("data-ab-scroll-root", "socket-pick-" + scrollKey(tab));
    applyScroll();
  }
  function bindSearch(el) {
    el.addEventListener("input", function (e) {
      var t = e.target; if (!t || !t.hasAttribute || !t.hasAttribute("data-absp-q")) return;
      var card = el.querySelector(".absp-card[data-absp-tab]"); if (!card) return;
      M.q[card.getAttribute("data-absp-tab")] = t.value;
      applyFilter();
    });
    el.addEventListener("scroll", function (e) { var t = e.target; if (t && t.classList && t.classList.contains("absp-list")) M.scroll[t.getAttribute("data-ab-scroll-root")] = t.scrollTop; }, true);
  }
  function openPicker(uid, pairIdx) { V.open = true; V.uid = uid; V.pick = null; V.pair = (pairIdx === 0 || pairIdx === 1) ? pairIdx : null; renderPicker(); }
  function closePicker() { saveScroll(); V.open = false; V.pick = null; V.pair = null; renderPicker(); }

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
    if (a === "open") { var dp = t.getAttribute("data-pair"); openPicker(t.getAttribute("data-uid"), dp != null && dp !== "" ? +dp : null); }
    else if (a === "close") closePicker();
    else if (a === "tab") { saveScroll(); var nt = t.getAttribute("data-tab"); M.tab = nt === "rune" ? "rune" : nt === "word" && root.ABRunes ? "word" : "gem"; renderPicker(); }
    else if (a === "word-pair") {
      var selectedPair = +t.getAttribute("data-pair");
      if (selectedPair === 0 || selectedPair === 1) { saveScroll(); V.pair = selectedPair; renderPicker(); }
    }
    else if (a === "word") {
      var player = s && s.player, loc = locate(V.uid), R = root.ABRunes;
      if (!player || !loc || !R) return;
      var host = loc.item, wid = t.getAttribute("data-word");
      var chosen = fittingWords(host).find(function (w) { return w.id === wid; });
      if (!chosen) return;
      var state = wordState(player, host, chosen);
      var clickedPair = t.getAttribute("data-pair");
      if (state.pair != null && clickedPair !== String(state.pair)) { saveScroll(); renderPicker(); return; }
      saveScroll();
      if (!state.ready) {
        toast(state.reasons.join(". "), "bad"); renderPicker(); return;
      }
      r = state.pair != null ? R.socketWord(player, chosen.id, host.uid, state.pair) : R.socketWord(player, chosen.id, host.uid);
      if (r && r.toast) toast(r.toast, r.ok ? "good" : "bad");
      if (r && r.ok) {
        if (s.sfx) s.sfx.push("socket");
        var other = state.pair != null ? 1 - state.pair : -1;
        if (other >= 0 && openIndexForPair(host, other) >= 0) V.pair = other;
        else V.open = false;
      }
      refresh(); renderPicker(); schedule();
    }
    else if (a === "tier") {
      var card = pickerEl() && pickerEl().querySelector(".absp-card[data-absp-tab]");
      if (card) { saveScroll(); M.tier[card.getAttribute("data-absp-tab")] = t.getAttribute("data-tier") || "all"; renderPicker(); }
    }
    else if (a === "pick") { V.pick = t.getAttribute("data-key"); renderPicker(); }
    else if (a === "back") { V.pick = null; renderPicker(); }
    else if (a === "confirm") {
      var key = V.pick, pair = V.pair; V.pick = null; V.pair = null;
      r = socketInto(V.uid, key, pair);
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
      /* v94g TTPC-313 N-SocketPickerOverhaul: painted picker (Makings-style tabs and compact cards on the painted panel texture). */
      "#ab-socket-pick{background:rgba(4,3,2,.66)}",
      "#ab-socket-pick .absp-card{width:min(760px,100%);height:100%;box-sizing:border-box;padding:5px 9px 6px;border-radius:6px;border:1px solid #a07a42;background:linear-gradient(180deg,rgba(46,28,14,.82),rgba(12,8,6,.92)),var(--ua-panel-bg,none);background-size:auto,192px 192px;box-shadow:0 0 0 2px #2a1c10,0 0 0 3px #7a5830,inset 0 0 26px rgba(0,0,0,.55),0 14px 40px rgba(0,0,0,.8);color:#f1e4c8;font:400 12.5px/1.25 'AB Marcellus',Georgia,serif;overflow:hidden}",
      "#ab-socket-pick .absp-head{gap:8px;padding-bottom:3px;border-bottom:1px solid rgba(200,150,80,.4)}",
      "#ab-socket-pick .absp-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:700 14.5px/1.2 'AB Cinzel',Georgia,serif;letter-spacing:.05em;color:#ffdca0;text-shadow:0 1px 1px #000,0 0 8px rgba(255,150,60,.35)}",
      "#ab-socket-pick .absp-tabs{display:flex;gap:4px;flex:0 0 auto}",
      "#ab-socket-pick .absp-tab{min-height:28px;padding:0 14px;border-radius:4px;border:1px solid #7a5830;background:linear-gradient(#3a2818,#1c130c);color:#d8c29c;font:400 12.5px/1 'AB Marcellus',Georgia,serif;letter-spacing:.04em;cursor:pointer}",
      "#ab-socket-pick .absp-tab small{font-size:10.5px;color:#f0b860;margin-left:2px}",
      "#ab-socket-pick .absp-tab.is-on{border-color:#f0a850;background:linear-gradient(#8a4a1c,#4a2610);color:#fff0d4;box-shadow:0 0 10px rgba(255,150,60,.4),inset 0 1px 0 rgba(255,220,170,.25)}",
      "#ab-socket-pick .absp-tab.is-on small{color:#ffe2a0}",
      "#ab-socket-pick .absp-x{width:30px;height:28px;min-height:0;flex:0 0 auto;border-radius:4px;border:1px solid #8a6438;background:linear-gradient(#3e2c1c,#1e140c);color:#f6dfb4;font:700 18px/1 'AB Cinzel',Georgia,serif}",
      "#ab-socket-pick .absp-bar{display:flex;align-items:center;gap:6px;padding:4px 0 3px;min-width:0}",
      "#ab-socket-pick .absp-about{flex:1 1 auto;min-width:0;margin:0;font-size:11px;color:#d8b98a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#ab-socket-pick .absp-tiers{display:flex;gap:3px;flex:0 0 auto}",
      "#ab-socket-pick .absp-chip{min-height:26px;padding:0 9px;border-radius:12px;border:1px solid #6e5030;background:linear-gradient(#2c1f14,#160f0a);color:#cdb590;font:400 11.5px/1 'AB Marcellus',Georgia,serif;cursor:pointer}",
      "#ab-socket-pick .absp-chip.is-on{border-color:#ffc060;background:linear-gradient(#7a4218,#42220e);color:#ffe9c0;box-shadow:0 0 8px rgba(255,160,70,.4)}",
      "#ab-socket-pick .absp-q{flex:0 0 120px;width:120px;min-width:0;height:26px;box-sizing:border-box;padding:0 8px;border-radius:4px;border:1px solid #7a5830;background:rgba(8,5,3,.7);color:#f6e8cc;font:400 12px/1 'AB Marcellus',Georgia,serif}",
      "#ab-socket-pick .absp-q::placeholder{color:#a08a68}",
      "#ab-socket-pick .absp-list.absp-grid{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));grid-auto-rows:max-content;gap:5px;align-content:start;padding:2px 1px 3px;overscroll-behavior:contain;overflow-anchor:none}",
      "#ab-socket-pick .absp-row.absp-tile{display:flex;flex-direction:column;align-items:stretch;gap:1px;min-height:0;min-width:0;text-align:left;padding:4px 6px 5px;border-radius:5px;border:1px solid color-mix(in srgb,var(--mc,#bfae92) 55%,#4a3520);background:linear-gradient(180deg,color-mix(in srgb,var(--mc,#bfae92) 16%,rgba(44,30,18,.92)),rgba(10,7,5,.94));color:#f1e4c8;box-shadow:inset 0 0 10px rgba(0,0,0,.55),0 0 7px color-mix(in srgb,var(--mc,#bfae92) 28%,transparent);cursor:pointer;touch-action:manipulation}",
      "#ab-socket-pick .absp-row.absp-tile[hidden]{display:none}",
      "#ab-socket-pick .absp-row.absp-tile:active{filter:brightness(1.2)}",
      "#ab-socket-pick .absp-row.absp-tile.is-locked{opacity:.5;cursor:default;filter:saturate(.5)}",
      "#ab-socket-pick .absp-top{display:flex;align-items:center;gap:6px;min-width:0}",
      "#ab-socket-pick .absp-ico{flex:0 0 30px;width:30px;height:32px;display:grid;place-items:center;filter:drop-shadow(0 0 4px color-mix(in srgb,var(--mc,#bfae92) 55%,transparent))}",
      "#ab-socket-pick .absp-ico img,#ab-socket-pick .absp-ico svg,#ab-socket-pick .absp-ico canvas{max-width:30px;max-height:32px}",
      "#ab-socket-pick .absp-ico.big{flex:0 0 52px;width:52px;height:56px}",
      "#ab-socket-pick .absp-ico.big img,#ab-socket-pick .absp-ico.big svg,#ab-socket-pick .absp-ico.big canvas{max-width:52px;max-height:56px}",
      "#ab-socket-pick .absp-nm{flex:1 1 auto;min-width:0;font:700 12.5px/1.15 'AB Cinzel',Georgia,serif;color:#ffe8bc;overflow-wrap:anywhere}",
      "#ab-socket-pick .absp-nm small.ct{font:700 11px/1 'AB Marcellus',Georgia,serif;color:#ffd070;margin-left:3px}",
      "#ab-socket-pick .absp-meta{font-size:10.5px;color:#c8ab7c;letter-spacing:.03em}",
      "#ab-socket-pick .absp-meta small.wh{color:#a8c8e8;margin-left:4px}",
      ".abs-twin-pairs{display:flex;flex-direction:column;gap:2px;width:100%;align-items:center}",
      ".abs-pair-row{justify-content:center !important;gap:6px;width:auto}",
      ".abs-pair-word{font-size:1em;font-weight:700;color:#ffd88a;letter-spacing:.02em;white-space:nowrap}",
      ".abs-pair-word.muted{color:#9a8f7c;font-weight:500}",
      ".abs-pair-tag{display:inline-block;font-size:.85em;font-weight:700;color:#e8c27a;background:rgba(120,62,18,.45);border:1px solid rgba(224,162,74,.45);border-radius:3px;padding:0 3px;margin-right:3px;line-height:1.15}",
      ".abs-twin-pairs + .abs-lines{gap:1px}",
      ".abs-twin-pairs + .abs-lines .abs-line{display:inline-flex !important;flex-wrap:nowrap !important;align-items:center;justify-content:center;gap:3px;padding:0 4px !important;margin:0 !important;width:auto !important;align-self:center !important}",
      ".abs-twin-pairs + .abs-lines .abs-unsock{margin-left:3px;padding:0 4px;line-height:1.1;min-height:0;min-width:0}",
      "#ab-socket-pick .absp-meta small.no{color:#ff9a8a;margin-left:4px}",
      "#ab-socket-pick .absp-meta small.wd{color:#9ff0a6;margin-left:4px}",
      "#ab-socket-pick .absp-eff{display:block;font-size:12px;line-height:1.2;color:#ffd58e;text-shadow:0 1px 1px rgba(0,0,0,.8)}",
      "#ab-socket-pick .absp-none{grid-column:1/-1;padding:10px;color:#d0b890;text-align:center}",
      "#ab-socket-pick .absp-none[hidden]{display:none}",
      "#ab-socket-pick .absp-confirm{height:auto;max-height:100%;width:min(460px,100%)}",
      "#ab-socket-pick .absp-conf{margin:8px 0}",
      "#ab-socket-pick .absp-ask{font:700 15px/1.25 'AB Cinzel',Georgia,serif;color:#ffe8bc}",
      "#ab-socket-pick .absp-in{font-size:11.5px;color:#d8b98a;margin-top:3px}",
      "#ab-socket-pick .absp-confirm .absp-eff{font-size:13.5px;color:#ffd58e}",
      "#ab-socket-pick .absp-btn{border-radius:4px;border:1px solid #8a6438;background:linear-gradient(#3e2c1c,#1e140c);color:#f6dfb4;font:700 13px/1 'AB Cinzel',Georgia,serif;letter-spacing:.04em}",
      "#ab-socket-pick .absp-btn.pri{border-color:#ffb860;background:linear-gradient(#8e4c1a,#4e2810);color:#fff0d0;box-shadow:0 0 10px rgba(255,150,60,.35)}",
      "#ab-socket-pick .absp-list.absp-grid.absp-rw-list{grid-template-columns:repeat(2,minmax(0,1fr))}",
      "#ab-socket-pick .absp-row.absp-tile.absp-rw{cursor:default;--mc:#d9a55b;gap:4px;padding:5px 7px;min-width:0;overflow-wrap:anywhere}",
      "#ab-socket-pick .absp-row.absp-tile.absp-rw.is-dim{opacity:.72;filter:saturate(.55)}",
      "#ab-socket-pick .absp-row.absp-tile.absp-rw.is-ready{--mc:#9fe09f}",
      "#ab-socket-pick .absp-rw .absp-top{min-height:26px;border-bottom:1px solid rgba(200,150,80,.25);padding-bottom:2px}",
      "#ab-socket-pick .absp-rw .absp-nm small{font:400 11px/1.1 'AB Marcellus',Georgia,serif;margin-left:5px}",
      "#ab-socket-pick .absp-rw-go{flex:0 0 auto;min-height:26px;padding:3px 8px;font-size:11px;white-space:nowrap}",
      "#ab-socket-pick .absp-rw-body{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.15fr);gap:7px}",
      "#ab-socket-pick .absp-rw-runes{list-style:none;margin:0;padding:0 6px 0 0;border-right:1px solid rgba(200,150,80,.25);display:flex;flex-direction:column;gap:2px}",
      "#ab-socket-pick .absp-rw-runehead{display:block;font-size:12px;line-height:1.2;color:#b8efa9}",
      "#ab-socket-pick .absp-rw-runehead small{font-size:10.5px;font-weight:400}",
      "#ab-socket-pick .absp-rw-rune.is-missing .absp-rw-runehead{color:#ffad99}",
      "#ab-socket-pick .absp-rw-rmod{display:block;padding-left:12px;font-size:11px;line-height:1.2;color:#dfcfb2}",
      "#ab-socket-pick .absp-rw-bonus{display:flex;flex-direction:column;gap:1px;min-width:0}",
      "#ab-socket-pick .absp-rw-sig{color:#9ff0a6;margin-bottom:2px}",
      "#ab-socket-pick .absp-rw-need{font-size:11.5px;line-height:1.2;color:#ffd0b5}",
      "#ab-socket-pick .absp-rw-pairs{display:flex;gap:3px;overflow:visible}",
      "#ab-socket-pick .absp-wordcard .absp-chip{padding:0 6px;white-space:nowrap}",
      "@media (max-height:400px){#ab-socket-pick .absp-list.absp-grid{grid-template-columns:repeat(auto-fill,minmax(156px,1fr))}}",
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
