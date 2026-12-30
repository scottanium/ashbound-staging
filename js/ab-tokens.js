/* v92q (Scott's idea Dec 7, TTPC-169; Tink's design): class weapon token merchant.
   - The town vendor panel (Senn / Brin / Vetch / Rook) gets a third tab "Class Tokens" beside Stall / Your pack.
   - Sell: any class weapon in the pack or any stash tab for sellTokens (1) Class Token. Asks first. Equipped weapons and
     Keep-locked weapons cannot be sold.
   - Buy: buyCost (3) Class Tokens for the class weapon you pick (any class, any of its base types; today one per class).
     Made like a normal class weapon drop: Lt-equivalent build (base + unique stamp + fresh unique drop roll) and
     ABTtpc.lockClassWeapon (Mythical, item level 80). No hidden bonus. Buying your own class's weapon resets the bad-luck counter.
   - Tokens: player.classTokens (saved with the hero; missing = 0). SAVE_VERSION stays 9.
   - All numbers and text: data/token-merchant.json.
   - Self-contained: injects its tab and view after each panel render (MutationObserver) and handles its own buttons
     (tok-* actions) in a capture-phase click listener, so index.html only gains the <script> tag. */
(function (root) {
  "use strict";
  var DEF = {
    enabled: true, sellTokens: 1, buyCost: 3, itemLevel: 80, resetPityOnOwnBuy: true, saveKey: "classTokens", tab: "tokens",
    classOrder: ["cinder_warden", "reed_caller", "briar_stalker", "salt_reaver", "bell_chanter"],
    text: {
      tab: "Class Tokens", have: "Class Tokens: {n}", rules: "Sell a class weapon for {sell}. {buy} tokens buy a class weapon of your choice.",
      sellHead: "Sell a class weapon", sellNone: "No class weapon in your pack or stash.", sellBtn: "Sell",
      wherePack: "Pack", whereStash: "Stash", kept: "Kept", confirmSell: "Sell {name} for {n} Class Token?", confirmYes: "Sell", confirmNo: "Cancel",
      sold: "Sold {name} for {n} Class Token. You have {have}.", blockedEquipped: "Unequip {name} before selling it.",
      blockedLocked: "{name} is kept (locked). Unlock it to sell it.", blockedGone: "That weapon is no longer there.",
      buyHead: "Buy a class weapon", buyPick: "Pick a class, then Buy.", buyPreview: "{name} · Mythical, item level {lvl}",
      buyBtn: "Buy ({n} tokens)", buyShort: "You need {n} Class Tokens.", bought: "Bought {name}. {left} Class Tokens left.",
      boughtStash: "Bought {name}. Your pack was full, so it went to your stash. {left} Class Tokens left.", noRoom: "No room in your pack or stash.", yours: "Your class"
    }
  };
  var V = { pick: null, confirm: null };
  var stats = { sold: 0, bought: 0, refused: 0 };

  function D() {
    var d = (root.ASHBOUND_DATA || {}).tokenMerchant || {};
    return {
      enabled: d.enabled !== false && DEF.enabled,
      sellTokens: d.sellTokens != null ? +d.sellTokens : DEF.sellTokens,
      buyCost: d.buyCost != null ? +d.buyCost : DEF.buyCost,
      itemLevel: d.itemLevel != null ? +d.itemLevel : DEF.itemLevel,
      resetPityOnOwnBuy: d.resetPityOnOwnBuy != null ? !!d.resetPityOnOwnBuy : DEF.resetPityOnOwnBuy,
      saveKey: d.saveKey || DEF.saveKey,
      tab: d.tab || DEF.tab,
      classOrder: d.classOrder || DEF.classOrder,
      text: Object.assign({}, DEF.text, d.text || {})
    };
  }
  function txt(k, v) { var s = D().text[k]; s = s == null ? k : String(s); for (var n in (v || {})) s = s.split("{" + n + "}").join(String(v[n])); return s; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function st() { return root.ASHBOUND && root.ASHBOUND.state; }
  function key() { return D().saveKey; }
  function tokens(p) { var n = p ? +p[key()] : 0; return isFinite(n) && n > 0 ? Math.floor(n) : 0; }
  function setTokens(p, n) { if (p) p[key()] = Math.max(0, Math.floor(n) || 0); }
  function isCW(it) {
    if (!it) return false;
    if (root.ABTtpc && ABTtpc.isClassWeaponItem) return !!ABTtpc.isClassWeaponItem(it);
    return !!it.classWeapon;
  }
  function defs() {
    var list = ((root.ASHBOUND_DATA || {}).uniques || []).filter(function (u) { return u && u.classWeapon; });
    var order = D().classOrder;
    list.sort(function (a, b) { var ia = order.indexOf(a.classId), ib = order.indexOf(b.classId); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); });
    return list;
  }
  function defById(id) { return defs().filter(function (u) { return u.id === id; })[0] || null; }
  function className(cid) {
    var n = ((((root.ASHBOUND_DATA || {}).ttpc || {}).rules || {}).classNames || {})[cid];
    if (n) return n;
    var c = ((root.ASHBOUND_DATA || {}).classes || []).filter(function (x) { return x && x.id === cid; })[0];
    return (c && c.name) || cid;
  }
  function baseName(bid) {
    var A = root.ASHBOUND_DATA || {}, list = A.itemBases || (A.items || {}).itemBases || [], b = list.filter(function (x) { return x && x.id === bid; })[0];
    if (b && b.name) return b.name;
    var n = ((A.tokenMerchant || {}).baseNames || {})[bid];
    return n || String(bid || "").replace(/_/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  }

  // ---- where a weapon is -------------------------------------------------------------
  function stashTabs(p) {
    var out = [];
    if (root.ABLeData && ABLeData.tabs) { try { out = ABLeData.tabs(p) || []; } catch (e) { out = []; } }
    if (p && p.stash && out.indexOf(p.stash) < 0) out.push(p.stash);
    return out.filter(function (t) { return t && Array.isArray(t.items); });
  }
  /* {item, where: pack|stash|equip|hire|other, grid} */
  function locate(p, uid) {
    if (!p || !uid) return null;
    var inv = p.inventory && p.inventory.items || [], i;
    for (i = 0; i < inv.length; i++) if (inv[i] && inv[i].uid === uid) return { item: inv[i], where: "pack", grid: p.inventory };
    var tabs = stashTabs(p), t, j;
    for (t = 0; t < tabs.length; t++) for (j = 0; j < tabs[t].items.length; j++) if (tabs[t].items[j] && tabs[t].items[j].uid === uid) return { item: tabs[t].items[j], where: "stash", grid: tabs[t] };
    var eq = p.equipment || {};
    for (var k in eq) if (eq[k] && eq[k].uid === uid) return { item: eq[k], where: "equip" };
    var he = p.hireling && p.hireling.equipment || {};
    for (var h in he) if (he[h] && he[h].uid === uid) return { item: he[h], where: "hire" };
    return { item: null, where: "other" };
  }
  function sellable() {
    var o = st(), p = o && o.player, out = [];
    if (!p) return out;
    (p.inventory && p.inventory.items || []).forEach(function (it) { if (isCW(it)) out.push({ item: it, where: "pack" }); });
    stashTabs(p).forEach(function (tb) { tb.items.forEach(function (it) { if (isCW(it)) out.push({ item: it, where: "stash" }); }); });
    return out;
  }
  function equippedCWs() {
    var o = st(), p = o && o.player, out = [], eq = (p && p.equipment) || {};
    for (var k in eq) if (isCW(eq[k])) out.push(eq[k]);
    return out;
  }

  // ---- actions ----------------------------------------------------------------------
  function toast(o, s, kind) { o.toasts = o.toasts || []; o.toasts.push({ text: s, t: 2.6, kind: kind || "" }); if (o.toasts.length > 4) o.toasts.shift(); }
  function redraw() { var A = root.ASHBOUND; if (!A) return; if (A.refresh) A.refresh(); else if (A.redraw) A.redraw(); }
  function save() { var A = root.ASHBOUND; if (A && A.save) A.save(); }
  function closeCard(o) { if (o && o.ui) { o.ui.selected = null; o.ui.explain = null; } }

  function askSell(uid) {
    var o = st(), p = o && o.player, loc = locate(p, uid);
    if (!loc || !loc.item || !isCW(loc.item)) { stats.refused++; return { ok: false, toast: txt("blockedGone") }; }
    if (loc.where === "equip" || loc.where === "hire") { stats.refused++; return { ok: false, toast: txt("blockedEquipped", { name: loc.item.name }) }; }
    if (loc.where !== "pack" && loc.where !== "stash") { stats.refused++; return { ok: false, toast: txt("blockedGone") }; }
    if (loc.item.locked) { stats.refused++; return { ok: false, toast: txt("blockedLocked", { name: loc.item.name }) }; }
    V.confirm = uid; closeCard(o);
    return { ok: true };
  }
  function sell(uid) {
    var o = st(), p = o && o.player, loc = locate(p, uid), d = D();
    V.confirm = null;
    if (!loc || !loc.item || !isCW(loc.item)) { stats.refused++; return { ok: false, toast: txt("blockedGone") }; }
    if (loc.where === "equip" || loc.where === "hire") { stats.refused++; return { ok: false, toast: txt("blockedEquipped", { name: loc.item.name }) }; }
    if (loc.where !== "pack" && loc.where !== "stash") { stats.refused++; return { ok: false, toast: txt("blockedGone") }; }
    if (loc.item.locked) { stats.refused++; return { ok: false, toast: txt("blockedLocked", { name: loc.item.name }) }; }
    var name = loc.item.name, ix = loc.grid.items.indexOf(loc.item);
    if (ix < 0) { stats.refused++; return { ok: false, toast: txt("blockedGone") }; }
    loc.grid.items.splice(ix, 1);
    setTokens(p, tokens(p) + d.sellTokens);
    closeCard(o); // the item moved (left the pack/stash): its card closes
    stats.sold++;
    if (o.sfx) o.sfx.push("gold");
    return { ok: true, toast: txt("sold", { name: name, n: d.sellTokens, have: tokens(p) }), kind: "good" };
  }

  /* same build as a normal class weapon drop: base item + unique stamp (index.html es via Lt) + fresh unique drop roll */
  function makeBought(id) {
    var d = D(), made = null, def = defById(id);
    if (!def) return null;
    if (root.ABLootPick && root.ABLootPick.gearDisabled && root.ABLootPick.gearDisabled(def)) return null;
    if (root.ASHBOUND && ASHBOUND.makeUnique) made = ASHBOUND.makeUnique(id);
    if (!made) return null;
    made.ilvl = d.itemLevel;
    made.identified = true;
    if (root.ABForge && ABForge.uniqueDrop) ABForge.uniqueDrop(made, Math.random);
    if (root.ABTtpc && ABTtpc.lockClassWeapon) ABTtpc.lockClassWeapon(made);
    made.ilvl = d.itemLevel;
    return made;
  }
  function placeBought(p, it) {
    var put = root.ASHBOUND && ASHBOUND.putItem;
    if (!put) return null;
    if (p.inventory && put(p.inventory, it)) return "pack";
    var tabs = stashTabs(p);
    for (var i = 0; i < tabs.length; i++) if (put(tabs[i], it)) return "stash";
    return null;
  }
  function buy(id) {
    var o = st(), p = o && o.player, d = D(), def = defById(id);
    if (!p || !def) return { ok: false };
    if (root.ABLootPick && root.ABLootPick.gearDisabled && root.ABLootPick.gearDisabled(def)) return { ok: false, toast: txt("blockedGone"), kind: "bad" };
    if (tokens(p) < d.buyCost) { stats.refused++; return { ok: false, toast: txt("buyShort", { n: d.buyCost }), kind: "bad" }; }
    var made = makeBought(id);
    if (!made) return { ok: false, toast: txt("blockedGone"), kind: "bad" };
    var where = placeBought(p, made);
    if (!where) { stats.refused++; return { ok: false, toast: txt("noRoom"), kind: "bad" }; }
    setTokens(p, tokens(p) - d.buyCost);
    if (d.resetPityOnOwnBuy && root.ABTtpc && ABTtpc.resetClassWeaponPity && def.classId === p.classId) ABTtpc.resetClassWeaponPity(p);
    closeCard(o);
    stats.bought++;
    if (o.sfx) o.sfx.push("gold");
    return { ok: true, item: made, where: where, toast: txt(where === "stash" ? "boughtStash" : "bought", { name: made.name, left: tokens(p) }), kind: "good" };
  }

  // ---- view -------------------------------------------------------------------------
  function icon(it) {
    try { if (root.ABIcons && ABIcons.ready && ABIcons.ready()) return ABIcons.html(it, "mythical") || ""; } catch (e) { }
    return "";
  }
  function sample(def) { return { uid: "tok-" + def.id, uniqueId: def.id, baseId: def.baseId, rarity: "unique", tier: "mythical", classWeapon: true, ashen: true, name: def.name, slot: "weapon" }; }
  function html() {
    var o = st(), p = o.player, d = D(), have = tokens(p), out = [];
    out.push('<div class="tok-wrap" id="tok-wrap">');
    var pick0 = V.pick && defById(V.pick), can0 = have >= d.buyCost;
    if (pick0 && root.ABLootPick && root.ABLootPick.gearDisabled && root.ABLootPick.gearDisabled(pick0)) pick0 = null;
    out.push('<div class="tok-top"><b class="tok-have" id="tok-have">' + esc(txt("have", { n: have })) + '</b><span class="tok-rules">' + esc(txt("rules", { sell: d.sellTokens, buy: d.buyCost })) + "</span>" +
      '<span class="tok-preview small" id="tok-preview">' + esc(pick0 ? txt("buyPreview", { name: pick0.name, base: baseName(pick0.baseId), lvl: d.itemLevel }) : txt("buyPick")) + "</span>" +
      '<button class="btn slim primary" id="tok-buy" data-act="tok-buy"' + (pick0 && can0 ? "" : " disabled") + ">" + esc(txt("buyBtn", { n: d.buyCost })) + "</button></div>");
    out.push('<div class="tok-cols">');
    // sell
    out.push('<div class="tok-col tok-sell"><h3>' + esc(txt("sellHead")) + "</h3>");
    var list = sellable(), worn = equippedCWs();
    if (V.confirm) {
      var loc = locate(p, V.confirm);
      if (loc && loc.item) {
        out.push('<div class="tok-confirm" id="tok-confirm"><span>' + esc(txt("confirmSell", { name: loc.item.name, n: d.sellTokens })) + '</span><div class="row">' +
          '<button class="btn slim primary" data-act="tok-sell-yes" data-uid="' + esc(V.confirm) + '">' + esc(txt("confirmYes")) + '</button>' +
          '<button class="btn slim" data-act="tok-sell-no">' + esc(txt("confirmNo")) + "</button></div></div>");
      } else V.confirm = null;
    }
    if (!list.length && !worn.length) out.push('<p class="small muted">' + esc(txt("sellNone")) + "</p>");
    out.push('<div class="tok-list" id="tok-sell-list">');
    list.forEach(function (r) {
      var it = r.item;
      out.push('<div class="tok-row" data-uid="' + esc(it.uid) + '"><span class="tok-ico shop-ico">' + icon(it) + '</span><span class="tok-name">' + esc(it.name) +
        '<small>' + esc(r.where === "stash" ? txt("whereStash") : txt("wherePack")) + (it.locked ? " · " + esc(txt("kept")) : "") + "</small></span>" +
        '<button class="btn slim" data-act="tok-sell" data-uid="' + esc(it.uid) + '"' + (it.locked ? ' aria-disabled="true"' : "") + ">" + esc(txt("sellBtn")) + "</button></div>");
    });
    worn.forEach(function (it) {
      out.push('<div class="tok-row is-worn" data-uid="' + esc(it.uid) + '"><span class="tok-ico shop-ico">' + icon(it) + '</span><span class="tok-name">' + esc(it.name) +
        '<small>' + esc(txt("equipped")) + '</small></span><button class="btn slim" data-act="tok-sell" data-uid="' + esc(it.uid) + '" aria-disabled="true">' + esc(txt("sellBtn")) + "</button></div>");
    });
    out.push("</div></div>");
    // buy
    out.push('<div class="tok-col tok-buy"><h3>' + esc(txt("buyHead")) + '</h3><div class="tok-classes" id="tok-classes">');
    var all = root.ABLootPick && root.ABLootPick.available ? root.ABLootPick.available(defs()) : defs();
    all.forEach(function (u) {
      var sel = V.pick === u.id;
      out.push('<button class="tok-class' + (sel ? " is-sel" : "") + '" data-act="tok-pick" data-id="' + esc(u.id) + '" aria-pressed="' + (sel ? "true" : "false") + '">' +
        '<span class="tok-ico shop-ico">' + icon(sample(u)) + '</span><span class="tok-cname">' + esc(className(u.classId)) + (p.classId === u.classId ? '<small>' + esc(txt("yours")) + "</small>" : "") +
        "</span><span class=\"tok-wname\">" + esc(u.name) + "<small>" + esc(baseName(u.baseId)) + "</small></span></button>");
    });
    out.push("</div>");
    var can = have >= d.buyCost;
    if (!can) out.push('<p class="small muted tok-short">' + esc(txt("buyShort", { n: d.buyCost })) + "</p>");
    out.push("</div></div></div>");
    return out.join("");
  }

  function style() {
    if (document.getElementById("tok-style")) return;
    var s = document.createElement("style"); s.id = "tok-style";
    s.textContent = [
      "#panel .tok-wrap{display:flex;flex-direction:column;gap:4px}",
      "#panel .tok-top{display:flex;align-items:center;gap:10px;flex-wrap:nowrap;min-height:32px}",
      "#panel .tok-top .tok-preview{margin-left:auto;text-align:right;white-space:nowrap}",
      "#panel .tok-top .btn{min-height:30px;flex:none}",
      "#panel .tok-have{font-size:15px;color:#f3d9a4}",
      "#panel .tok-rules{font-size:11px;opacity:.8}",
      "#panel .tok-cols{display:grid;grid-template-columns:1fr 1.25fr;gap:10px}",
      "#panel .tok-col h3{margin:0 0 3px;font-size:12px}",
      "#panel .tok-list{display:flex;flex-direction:column;gap:4px}",
      "#panel .tok-row{display:flex;align-items:center;gap:6px;padding:2px 4px;border:1px solid rgba(200,170,120,.25);border-radius:8px}",
      "#panel .tok-row.is-worn{opacity:.7}",
      "#panel .tok-ico{width:26px;height:26px;flex:none;display:inline-flex;align-items:center;justify-content:center}",
      "#panel .tok-ico img,#panel .tok-ico svg{max-width:100%;max-height:100%}",
      "#panel .tok-name{flex:1;min-width:0;font-size:12px;display:flex;flex-direction:column;line-height:1.15}",
      "#panel .tok-name small,#panel .tok-cname small,#panel .tok-wname small{font-size:10px;opacity:.75}",
      "#panel .tok-row .btn{min-height:32px}",
      "#panel .tok-confirm{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:4px 6px;margin-bottom:4px;border:1px solid #d9a35a;border-radius:8px;background:rgba(60,35,15,.6);font-size:12px}",
      "#panel .tok-confirm .row{display:flex;gap:6px;margin:0}",
      "#panel .tok-classes{display:flex;flex-direction:column;gap:2px}",
      "#panel .tok-class{display:flex;align-items:center;gap:6px;text-align:left;min-height:30px;padding:1px 6px;border:1px solid rgba(200,170,120,.3);border-radius:8px;background:rgba(20,14,10,.55);color:inherit;font:inherit}",
      "#panel .tok-class.is-sel{border-color:#f0c070;box-shadow:0 0 0 1px #f0c070 inset;background:rgba(90,55,20,.6)}",
      "#panel .tok-cname{flex:1;font-size:12px;display:flex;flex-direction:column;line-height:1.15}",
      "#panel .tok-wname{font-size:12px;display:flex;flex-direction:column;align-items:flex-end;line-height:1.15;color:#f4f0e8}",
      "#panel .tok-buyrow{display:flex;align-items:center;gap:8px;margin-top:5px}",
      "#panel .tok-preview{flex:1}",
      "#panel .tok-short{margin:2px 0 0}"
    ].join("\n");
    document.head.appendChild(s);
  }

  function vendorOpen(o) { return !!(o && o.player && o.ui && o.ui.panel === "vendor"); }
  function sync() {
    var o = st();
    if (!D().enabled || !vendorOpen(o)) { if (V.confirm && !(o && o.ui && o.ui.panel === "vendor")) V.confirm = null; return; }
    var panel = document.getElementById("panel");
    if (!panel || panel.classList.contains("hidden")) return;
    var tabs = panel.querySelector(".tabs");
    if (!tabs || !tabs.querySelector('[data-act="tab"][data-tab="pack"]')) return; // vendor footer tabs only
    style();
    var on = o.ui.tab === D().tab;
    var btn = tabs.querySelector('[data-act="tok-tab"]');
    if (!btn) {
      btn = document.createElement("button");
      btn.className = "btn slim"; btn.type = "button";
      btn.setAttribute("data-act", "tok-tab");
      btn.textContent = txt("tab");
      tabs.appendChild(btn);
    }
    btn.classList.toggle("primary", on);
    if (on) {
      tabs.querySelectorAll('[data-act="tab"]').forEach(function (b) { b.classList.remove("primary"); });
      var body = panel.querySelector(".panel-body");
      if (body) {
        var h = html();
        if (body.getAttribute("data-tok") !== h) { body.innerHTML = h; body.setAttribute("data-tok", h); }
      }
    }
  }
  var pend = false;
  function schedule() { if (pend) return; pend = true; (root.requestAnimationFrame || setTimeout)(function () { pend = false; try { sync(); } catch (e) { console.warn("ABTokens", e); } }); }

  function onClick(ev) {
    var t = ev.target && ev.target.closest && ev.target.closest("[data-act]");
    if (!t) return;
    var a = t.getAttribute("data-act") || "";
    var o = st();
    if (a === "tab" && vendorOpen(o)) { V.confirm = null; return; } // Stall / Your pack: let the game switch
    if (a.slice(0, 4) !== "tok-") return;
    ev.preventDefault(); ev.stopPropagation(); if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
    if (!vendorOpen(o)) return;
    var r = null;
    if (a === "tok-tab") { o.ui.tab = D().tab; V.confirm = null; closeCard(o); }
    else if (a === "tok-sell") r = askSell(t.getAttribute("data-uid"));
    else if (a === "tok-sell-yes") r = sell(t.getAttribute("data-uid"));
    else if (a === "tok-sell-no") V.confirm = null;
    else if (a === "tok-pick") { V.pick = t.getAttribute("data-id"); V.confirm = null; }
    else if (a === "tok-buy") { if (V.pick) r = buy(V.pick); }
    if (r && r.toast) toast(o, r.toast, r.kind || (r.ok ? "good" : "bad"));
    if (r && r.ok && (a === "tok-sell-yes" || a === "tok-buy")) save();
    sync();
    redraw();
    schedule();
  }

  function install() {
    if (!root.document || install.done) return;
    install.done = true;
    document.addEventListener("click", onClick, true);
    var mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    setInterval(schedule, 400);
    schedule();
  }
  if (root.document) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install); else install();
  }

  root.ABTokens = {
    tokens: function (p) { return tokens(p || (st() && st().player)); }, setTokens: setTokens,
    sell: sell, askSell: askSell, buy: buy, makeBought: makeBought, sellable: sellable, locate: locate, sync: sync, stats: stats, view: V, cfg: D
  };
})(typeof window !== "undefined" ? window : globalThis);
