/* v93s TTPC-110 (Scott's idea): the item box shows which upgrades an item still has left.
   Data: data/ui.json "itemUpgrades" (all text, sizes, stations, marker settings).
   One compact row of small chips at the end of the item card, one chip per upgrade path that still applies to THIS item:
   - Rank Up  : normal Rare+ gear whose next rank gives a gain (ABForge.rankPreview); uniques / set pieces below the top rank
                (ABForge.famNext, rankUpFamily enabled). Crafting level and materials are player limits, so they do not hide it.
   - Temper   : normal gear with Temper left and at least one Temper craft that can still change it (Hone, Imbue, Punch a socket).
   - Awaken   : weapon / armor / helm / offhand of Elite rank or better (ABAwaken.eligible) below its rank's top stage.
   - Sockets  : an empty socket to fill, or a normal weapon / armor that can still get a socket (Punch, which spends Temper).
   Ashmarks are shelved (data/forge.json ashmarks.enabled false) and Ashen is a drop kind, not an upgrade, so neither is shown.
   Nothing left = no row. Each chip has a small ? that opens a one-line note (where to go, what it needs) with "Show me".
   Show me points the existing quest marker (edge arrow, ground beacon, minimap star: js/ab-questui.js) at the station:
   in a town that has it, at the station; in another town, at that town's waypoint; outside town, at the town portal,
   the waypoint or the way back. The marker goes back to the quest when you reach the spot, after marker.sec, or on Clear.
   Read-only on items: no stat, damage or save change. SAVE_VERSION 9. */
(function (root) {
  "use strict";
  var tipFor = null, tipUid = null, mark = null, pend = 0, wrapped = false;

  function D() { return root.ASHBOUND_DATA || {}; }
  function C() { return ((D().ui || {}).itemUpgrades) || {}; }
  function on() { return C().enabled !== false; }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function T(k, d) { var t = C().text || {}; return t[k] != null ? t[k] : d; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fill(s, o) { return String(s == null ? "" : s).replace(/\{(\w+)\}/g, function (m, k) { return o && o[k] != null ? o[k] : m; }); }
  function player() { var s = S(); return s && s.player; }
  function rankName(r) { var d = root.ABCraft && ABCraft.rarityDef ? ABCraft.rarityDef(r) : null; return (d && (d.label || d.name)) || (r ? r[0].toUpperCase() + r.slice(1) : ""); }
  function matName(k) { try { if (root.ABAwaken && ABAwaken.matName) return ABAwaken.matName(k); } catch (e) {} return k; }
  function costText(cost) {
    var parts = [], order = C().matOrder || Object.keys(cost || {});
    order.forEach(function (k) { var n = (cost || {})[k]; if (n > 0) parts.push(k === "gold" ? fill(T("gold", "{n} gold"), { n: n.toLocaleString("en-US") }) : n + " " + matName(k)); });
    Object.keys(cost || {}).forEach(function (k) { if (order.indexOf(k) < 0 && cost[k] > 0) parts.push(cost[k] + " " + matName(k)); });
    return parts.join(" + ");
  }

  /* ---------- what is left on an item ---------- */
  function F() { return root.ABForge; }
  function isGear(it) { return !!(F() && F().isGear && F().isGear(it)); }
  function isNormal(it) { return !!(F() && F().isNormal && F().isNormal(it)); }
  function isFam(it) { return isGear(it) && !!(it.rarity === "unique" || it.uniqueId || it.rarity === "set" || it.setId); }
  function temperLeft(it) { return it.temper == null ? Infinity : (it.temper | 0); }
  function temperCost(k) { var t = (((D().power || {}).crafting) || {}).temperCost || {}; return t[k] || 0; }
  function temperOk(it, k) { var u = (D().ui || {}).leui || {}; if (u.temperSpend !== true) return true; return temperLeft(it) >= temperCost(k); }
  function blockedByPlayer(reason) { return /Missing materials|crafting level|No Temper|Spent/i.test(reason || ""); }

  function rankLeft(it) {
    var f = F(); if (!f) return null;
    if (isFam(it)) {
      var fam = (((D().power || {}).crafting) || {}).rankUpFamily || {};
      if (fam.enabled === false) return null;
      var n = f.famNext(it); if (!n) return null;
      if (root.ABCraft && ABCraft.canSetTier) { var ck = ABCraft.canSetTier(Object.assign({}, it, { forgeRank: it.forgeRank || { from: root.ABCraft && ABCraft.displayId ? ABCraft.displayId(it) : it.tier } }), n); if (!ck.ok) return null; }
      var need = (fam.craftLevelFor || {})[n] || 0;
      return { id: "rank", to: n, need: need, cost: f.famCost(it), fam: true };
    }
    if (!isNormal(it)) return null;
    var r = it.rarity; if (r === "common" || r === "magic") return null;
    var nx = f.nextRank(it); if (!nx) return null;
    if (root.ABCraft && ABCraft.canSetTier && !ABCraft.canSetTier(it, nx).ok) return null;
    var pv = f.rankPreview(it); if (!pv || !pv.gain) return null;
    var ru = (((D().power || {}).crafting) || {}).rankUp || {};
    return { id: "rank", to: nx, need: (ru.craftLevelFor || {})[nx] || 0, cost: f.rankCost(it), chance: pv.chance };
  }
  function punchLeft(it) {
    var f = F(); if (!f || !isNormal(it) || it.jewelry || it.runeword) return false;
    var mx = f.baseMaxSockets(it); if (!mx || (it.socketMax || 0) >= mx) return false;
    return temperOk(it, "punch");
  }
  function temperUses(it) {
    var f = F(), p = player(), uses = [];
    if (!f || !isNormal(it) || !(temperLeft(it) > 0)) return uses;
    var aff = it.affixes || [];
    if (temperOk(it, "hone")) for (var i = 0; i < aff.length; i++) { var h = f.canHone(p, it, i); if (h.ok || blockedByPlayer(h.reason)) { uses.push("hone"); break; } }
    if (temperOk(it, "imbue")) { var im = f.canImbue(p, it); if (im.ok || blockedByPlayer(im.reason)) uses.push("imbue"); }
    if (punchLeft(it)) uses.push("punch");
    return uses;
  }
  function emptySockets(it) { var n = it.socketMax || 0, s = it.sockets || [], e = 0; for (var i = 0; i < n; i++) if (!s[i]) e++; return e; }
  function awakenLeft(it) {
    var A = root.ABAwaken; if (!A || !A.on || !A.on() || !isGear(it) || !A.eligible(it)) return null;
    var s = A.stage(it) || 0;
    var aw = (D().power || {}).awaken || {}, tier = root.ABPower ? ABPower.tierOf(it) : (it.tier || it.rarity);
    var rm = (aw.maxStageByRarity || {})[tier] || 0;
    if (A.rarityMax) rm = A.rarityMax(it);
    else if (it.runeword) rm = Math.max(rm, aw.runewordMaxStage != null ? aw.runewordMaxStage : 3);
    if (s >= rm) return null;
    var nx = s + 1, ilvl = 0;
    if (root.ABBudget && nx > ABBudget.levelStage(it) && ABBudget.ilvlForStage) ilvl = ABBudget.ilvlForStage(nx);
    var a = it.awaken || {}, ichor = Math.max(0, Math.ceil((A.need(nx) || 0) - (a.ichor || 0)));
    return { id: "awaken", next: nx, max: rm, stage: s, ilvl: ilvl, ichor: isFinite(ichor) ? ichor : 0, ready: A.ready(it), clvl: (aw.craftLevelForStage || [])[nx] || 0 };
  }
  function left(it) {
    var out = []; if (!it || !on() || !isGear(it) || it.identified === false) return out;
    var order = C().order || ["rank", "temper", "awaken", "sockets"];
    var got = {};
    var rk = rankLeft(it); if (rk) got.rank = rk;
    var tu = temperUses(it); if (tu.length) got.temper = { id: "temper", uses: tu, temper: temperLeft(it) };
    var aw = awakenLeft(it); if (aw) got.awaken = aw;
    var emp = emptySockets(it), pu = punchLeft(it);
    if (emp > 0 || pu) got.sockets = { id: "sockets", empty: emp, punch: pu, max: it.socketMax || 0 };
    order.forEach(function (k) { if (got[k]) out.push(got[k]); });
    return out;
  }

  /* ---------- text ---------- */
  function label(u) { var L = C().labels || {}; return L[u.id] || u.id; }
  function stationName(st) { var s = ((D().forge || {}).stations || {})[st] || {}; return s.name || st; }
  function stationTowns(st) {
    var towns = (D().forge || {}).towns || {};
    return Object.keys(towns).filter(function (id) { var t = towns[id]; return t && Array.isArray(t.props) && t.props.some(function (q) { return q.st === st; }); });
  }
  function stationTown(st) { return stationTowns(st)[0] || null; }
  /* " in Hearthveil" only when the station stands in a single town; the Anvil is in every town, so just "at the Anvil". */
  function townPhrase(st) {
    var ids = stationTowns(st), s = S(), w = s && s.world;
    if (!ids.length) return "";
    if (w && w.kind === "town" && ids.indexOf(w.id) >= 0) return "";
    if (ids.length > 1 && !(w && ids.length === 1)) return "";
    return fill(T("inTown", " in {town}"), { town: zoneName(ids[0]) });
  }
  function zoneName(id) { try { var A = root.ASHBOUND || {}, L = A.zones || D().zones || []; if (!Array.isArray(L)) L = []; for (var i = 0; i < L.length; i++) if (L[i].id === id) return L[i].name; } catch (e) {} return id; }
  function station(u) { var s = C().stations || {}; if (u.id === "sockets" && !(u.empty > 0)) return s.punch || "anvil"; return s[u.id] || "anvil"; }
  function tip(it, u) {
    var X = C().tips || {}, st = station(u), where = stationName(st), town = stationTown(st), tn = town ? zoneName(town) : "";
    var w = { where: where, town: tn, at: where + townPhrase(st) };
    if (u.id === "rank") {
      w.rank = rankName(u.to); w.cost = costText(u.cost);
      var s = u.fam ? (X.rankFam || "Rank Up to {rank} at the {at}: {cost}.") : (X.rank || "Rank Up to {rank} at the {at}: {cost}.");
      s = fill(s, w);
      if (u.need && F() && F().craftLevel(player()) < u.need) s += " " + fill(X.craftLevel || "Needs crafting level {n}.", { n: u.need });
      return s;
    }
    if (u.id === "temper") {
      var names = C().useNames || { hone: "Hone", imbue: "Imbue", punch: "Punch a socket" };
      w.uses = u.uses.map(function (k) { return names[k] || k; }).join(", ");
      w.n = isFinite(u.temper) ? u.temper : "";
      return fill(isFinite(u.temper) ? (X.temper || "{uses} at the {at}. Temper left: {n}.") : (X.temperNoN || "{uses} at the {at}."), w);
    }
    if (u.id === "awaken") {
      w.stage = u.next; w.max = u.max;
      var a = u.ready ? (X.awakenReady || "Awakens automatically to stage {stage}.") : (X.awaken || "Awakens automatically to stage {stage}. Wear it and kill for {ichor} more Ichor.");
      w.ichor = u.ichor;
      a = fill(a, w);
      if (u.ilvl) a += " " + fill(X.awakenIlvl || "Needs hero level {n}.", { n: u.ilvl });
      else if (u.clvl && F() && F().craftLevel(player()) < u.clvl) a += " " + fill(X.craftLevel || "Needs crafting level {n}.", { n: u.clvl });
      return a;
    }
    if (u.id === "sockets") {
      if (u.empty > 0) { w.n = u.empty; return fill(u.empty === 1 ? (X.socketFill1 || "1 empty socket: tap Socket on this item and pick a gem.") : (X.socketFill || "{n} empty sockets: tap Socket on this item and pick a gem."), w); }
      return fill(X.socketPunch || "Punch a socket at the {at} (spends Temper).", w);
    }
    return "";
  }

  /* ---------- item box row ---------- */
  function mainCard() {
    var cards = document.querySelectorAll(".detail.item-pop");
    for (var i = 0; i < cards.length; i++) if (cards[i].id !== "detail-compare") return cards[i];
    return null;
  }
  function locate(uid) {
    var p = player(); if (!p || !uid) return null;
    var eq = p.equipment || {}, k;
    for (k in eq) if (eq[k] && eq[k].uid === uid) return eq[k];
    var f = ((p.inventory && p.inventory.items) || []).find(function (x) { return x && x.uid === uid; }); if (f) return f;
    var tabs = (p.stashTabs && p.stashTabs.tabs) || [];
    for (var i = 0; i < tabs.length; i++) { f = ((tabs[i] && tabs[i].items) || []).find(function (x) { return x && x.uid === uid; }); if (f) return f; }
    f = ((p.stash && p.stash.items) || []).find(function (x) { return x && x.uid === uid; }); if (f) return f;
    f = ((p.cube && p.cube.items) || []).find(function (x) { return x && x.uid === uid; }); if (f) return f;
    f = ((p.charms && p.charms.items) || []).find(function (x) { return x && x.uid === uid; }); if (f) return f;
    return null;
  }
  function selectedItem() {
    var s = S(), sel = s && s.ui && s.ui.selected; if (!sel || !sel.uid) return null;
    if (sel.from === "shop" || sel.from === "testvendor") return locate(sel.uid) || null;
    return locate(sel.uid);
  }
  function rowHtml(it, list) {
    var h = '<div class="abu-row" data-abu-row="' + esc(it.uid) + '"><span class="abu-lab">' + esc(T("rowLabel", "Upgrades left")) + "</span>" +
      /* TTPC-317 N-ItemCardBlankUpgradesLeft (Scott t2224u): the label now carries the count of upgrade paths still open on this item. */
      (C().showCount === false ? "" : '<span class="abu-count" data-abu-count="' + list.length + '">' + list.length + "</span>");
    list.forEach(function (u) {
      h += '<span class="abu-chip" data-abu-chip="' + u.id + '">' + esc(label(u)) + '<button type="button" class="abu-q" data-abu-q="' + u.id + '" aria-label="' + esc(fill(T("qAria", "About {name}"), { name: label(u) })) + '">' + esc(T("q", "?")) + "</button></span>";
    });
    return h + "</div>";
  }
  /* The row lives in the pinned footer (.ib-foot, beside the requirements and Awaken lines) so it costs the card no extra
     height when there is room beside them, and only one short line when there is not. Tall cards (Kiln's Due with the equipped
     card beside it) already use the densest fit, so a row inside the scrolling body pushed them into scrolling. */
  function footOf(card) {
    var f = card.querySelector(".ib-foot");
    if (!f) {
      f = document.createElement("div"); f.className = "ib-foot";
      var act = card.querySelector(".detail-actions");
      if (act && act.parentNode === card) card.insertBefore(f, act); else card.appendChild(f);
    }
    return f;
  }
  function refit(card) {
    if (!card || !root.ABItemBox || !ABItemBox.layout) return;
    if (ABItemBox.refreshReadable && ABItemBox.refreshReadable()) return;
    var sc = card.querySelector(".detail-scroll") || card;
    if (sc.scrollHeight > sc.clientHeight + 1) { try { ABItemBox.layout(); } catch (e) {} }
  }
  function decorate() {
    if (!root.document) return;
    css();
    var card = mainCard(), it = selectedItem();
    var list = card && it && on() ? left(it) : [];
    var mine = card ? card.querySelector("[data-abu-row]") : null;
    if (!list.length) {
      if (mine) { mine.remove(); refit(card); }
      document.querySelectorAll("[data-abu-row]").forEach(function (e) { if (!card || !card.contains(e)) e.remove(); });
      if (!card || !it || (tipUid && (!it || it.uid !== tipUid))) closeTip();
      return;
    }
    if (tipUid && tipUid !== it.uid) closeTip();
    var html = rowHtml(it, list);
    var foot = footOf(card);
    if (mine) {
      var moved = mine.parentNode !== foot;
      if (moved) foot.insertBefore(mine, foot.firstChild);
      if (moved || mine.getAttribute("data-abu-sig") !== html) { mine.setAttribute("data-abu-sig", html); mine.innerHTML = html.replace(/^<div[^>]*>|<\/div>$/g, ""); refit(card); }
      placeTip(); return;
    }
    var box = document.createElement("div"); box.innerHTML = html; box = box.firstChild; box.setAttribute("data-abu-sig", html);
    foot.insertBefore(box, foot.firstChild);
    refit(card);
    placeTip();
  }
  function schedule() { if (pend) return; pend = requestAnimationFrame(function () { pend = 0; try { decorate(); tickMark(); } catch (e) { if (root.console) console.warn("ab-upgrades", e); } }); }

  /* ---------- ? note ---------- */
  function closeTip() { var t = document.getElementById("abu-tip"); if (t) t.remove(); tipFor = null; tipUid = null; }
  function openTip(id) {
    var it = selectedItem(); if (!it) return;
    if (tipFor === id && tipUid === it.uid) { closeTip(); return; }
    closeTip();
    var u = left(it).find(function (x) { return x.id === id; }); if (!u) return;
    var t = document.createElement("div"); t.id = "abu-tip"; t.className = "abu-tip"; t.setAttribute("data-abu-tip", id); t.setAttribute("role", "dialog");
    t.innerHTML = '<div class="abu-tip-h">' + esc(label(u)) + '</div><div class="abu-tip-t">' + esc(tip(it, u)) + '</div><div class="abu-tip-b">' +
      (u.id === "awaken" || (C().marker && C().marker.enabled === false) ? "" : '<button type="button" class="abu-show" data-abu-show="' + id + '">' + esc(T("showMe", "Show me")) + "</button>") +
      '<button type="button" class="abu-ok" data-abu-close="1">' + esc(T("close", "Close")) + "</button></div>";
    document.body.appendChild(t);
    tipFor = id; tipUid = it.uid;
    placeTip();
  }
  function placeTip() {
    var t = document.getElementById("abu-tip"); if (!t) return;
    var card = mainCard(); if (!card) { closeTip(); return; }
    var q = card.querySelector('[data-abu-q="' + tipFor + '"]'); if (!q) { closeTip(); return; }
    var cr = card.getBoundingClientRect(), qr = q.getBoundingClientRect(), vw = innerWidth, vh = innerHeight, pad = 6;
    var ins = (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0, bottom: 0 };
    t.style.maxWidth = Math.min(C().tipMaxW || 300, vw - (ins.left || 0) - (ins.right || 0) - pad * 2) + "px";
    var tr = t.getBoundingClientRect();
    var x = Math.max((ins.left || 0) + pad, Math.min(qr.left + qr.width / 2 - tr.width / 2, vw - (ins.right || 0) - pad - tr.width));
    var y = qr.top - tr.height - 6;
    if (y < (ins.top || 0) + pad) y = qr.bottom + 6;
    if (y + tr.height > vh - (ins.bottom || 0) - pad) y = Math.max((ins.top || 0) + pad, vh - (ins.bottom || 0) - pad - tr.height);
    t.style.left = Math.round(x) + "px"; t.style.top = Math.round(y) + "px";
    t.setAttribute("data-abu-card", [Math.round(cr.left), Math.round(cr.top)].join(","));
  }

  /* ---------- marker ---------- */
  function M() { return C().marker || {}; }
  function findProp(w, fn) { var ps = (w && w.props) || []; for (var i = 0; i < ps.length; i++) if (fn(ps[i])) return ps[i]; return null; }
  function resolve() {
    var s = S(), w = s && s.world, pl = s && s.player; if (!mark || !w || !pl) return null;
    var st = mark.st, p = findProp(w, function (q) { return q.kind === "forge" && q.st === st; });
    if (p) return { x: p.x, y: p.y, name: stationName(st), kind: "forge", at: true };
    var wp = findProp(w, function (q) { return q.kind === "waypoint"; });
    if (w.kind === "town") { if (wp) return { x: wp.x, y: wp.y, name: fill(T("viaWaypoint", "Waypoint to {town}"), { town: zoneName(stationTown(st)) }), kind: "waypoint" }; return null; }
    var tp = findProp(w, function (q) { return q.kind === "tportal" && q.side === "field"; });
    if (tp) return { x: tp.x, y: tp.y, name: T("viaPortal", "Town portal"), kind: "tportal" };
    if (wp) return { x: wp.x, y: wp.y, name: T("viaWaypointHere", "Waypoint"), kind: "waypoint" };
    var back = findProp(w, function (q) { return q.kind === "entry" || (q.kind === "exit" && q.town); });
    if (!back && w.kind !== "town") back = findProp(w, function (q) { return q.kind === "exit"; });
    if (back) return { x: back.x, y: back.y, name: back.name || T("viaBack", "Way back"), kind: back.kind };
    return null;
  }
  function clearMark() { if (!mark) return; mark = null; removePill(); }
  function showMe(id) {
    var it = selectedItem(); if (!it) return;
    var u = left(it).find(function (x) { return x.id === id; }); if (!u) return;
    var s = S(); if (!s) return;
    mark = { st: station(u), id: id, t0: s.player.playSeconds || 0, zone: s.world && s.world.id };
    closeTip();
    s.ui.selected = null; s.ui.explain = null;
    if (s.ui.panel) { try { if (root.ASHBOUND.closePanel) ASHBOUND.closePanel(); else s.ui.panel = null; } catch (e) { s.ui.panel = null; } }
    try { ASHBOUND.refresh(); } catch (e) {}
    pill();
  }
  function tickMark() {
    if (!mark) { removePill(); return; }
    var s = S(), pl = s && s.player; if (!pl) return;
    var sec = M().sec == null ? 120 : M().sec;
    if ((pl.playSeconds || 0) - mark.t0 > sec) { clearMark(); return; }
    var t = resolve();
    if (t && t.at && Math.hypot(pl.x - t.x, pl.y - t.y) <= (M().arriveTiles || 2.2)) { clearMark(); return; }
    pill();
  }
  function removePill() { var e = document.getElementById("abu-pill"); if (e) e.remove(); }
  function pill() {
    var s = S(); if (!mark || !s || s.mode !== "play" || s.ui.panel || s.ui.talk || M().pill === false) { removePill(); return; }
    var e = document.getElementById("abu-pill");
    if (!e) {
      e = document.createElement("div"); e.id = "abu-pill"; e.className = "abu-pill";
      e.innerHTML = '<span class="abu-pill-t"></span><button type="button" data-abu-clear="1" aria-label="' + esc(T("clearAria", "Stop showing the way")) + '">' + esc(T("clear", "Clear")) + "</button>";
      document.body.appendChild(e);
    }
    var t = resolve(), txt = fill(T("pill", "Showing: {name}"), { name: t ? t.name : stationName(mark.st) });
    var sp = e.querySelector(".abu-pill-t"); if (sp.textContent !== txt) sp.textContent = txt;
    var P = M().pillPos || {};
    e.style.top = "calc(" + (P.top == null ? 34 : P.top) + "px + env(safe-area-inset-top, 0px))";
    e.style.left = (P.leftPct == null ? 50 : P.leftPct) + "%";
  }
  function wrapQuest() {
    var Q = root.ABQuestUi; if (wrapped || !Q) return; wrapped = true;
    var t0 = Q.target, h0 = Q.held;
    if (t0) Q.target = function (q) { if (mark) { var t = resolve(); if (t) return t; } return t0.apply(this, arguments); };
    if (h0) Q.held = function () { if (mark && resolve()) return false; return h0.apply(this, arguments); };
  }

  /* ---------- events / css ---------- */
  function onClick(ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("[data-abu-q],[data-abu-show],[data-abu-close],[data-abu-clear],#abu-tip") : null;
    if (!el) { if (tipFor && !(ev.target.closest && ev.target.closest(".abu-tip"))) { closeTip(); } return; }
    if (el.hasAttribute("data-abu-q")) { ev.preventDefault(); ev.stopPropagation(); openTip(el.getAttribute("data-abu-q")); return; }
    if (el.hasAttribute("data-abu-show")) { ev.preventDefault(); ev.stopPropagation(); showMe(el.getAttribute("data-abu-show")); return; }
    if (el.hasAttribute("data-abu-close")) { ev.preventDefault(); ev.stopPropagation(); closeTip(); return; }
    if (el.hasAttribute("data-abu-clear")) { ev.preventDefault(); ev.stopPropagation(); clearMark(); return; }
  }
  var cssDone = false;
  function css() {
    if (cssDone || !root.document) return; cssDone = true;
    var z = C().sizes || {};
    var s = document.createElement("style"); s.id = "abu-css";
    s.textContent = [
      ".detail.item-pop .abu-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;max-width:100%;box-sizing:border-box;gap:" + (z.gap || 3) + "px;margin:" + (z.marginTop != null ? z.marginTop : 2) + "px 0 1px;padding:0 2px;line-height:1}",
      ".detail.item-pop .ib-foot > .abu-row{display:flex;flex:1 1 100%;max-width:100%;margin:0}",
      ".detail.item-pop .abu-lab{font-size:" + Math.min(z.labelFont || 10, 10) + "px;color:#b8a888;margin-right:1px;white-space:nowrap}",
      ".detail.item-pop .abu-count{font-size:" + Math.min(z.labelFont || 10, 10) + "px;font-weight:700;color:#ffd98a;margin:0 2px 0 1px;white-space:nowrap}",
      ".detail.item-pop .abu-chip{display:inline-flex;align-items:center;gap:2px;font-size:" + Math.min(z.chipFont || 10, 10) + "px;font-weight:600;color:#ffe2b0;background:rgba(70,44,20,.75);border:1px solid #8a6234;border-radius:8px;padding:0 1px 0 5px;white-space:nowrap;height:" + Math.min(z.chipH || 15, 15) + "px;box-sizing:border-box}",
      ".detail.item-pop .abu-q{all:unset;display:inline-flex;align-items:center;justify-content:center;min-width:" + Math.min(z.qSize || 13, 13) + "px;height:" + Math.min(z.qSize || 13, 13) + "px;border-radius:50%;background:#3a2614;border:1px solid #c89a52;color:#ffd98a;font-size:" + Math.min(z.qFont || 10, 10) + "px;font-weight:700;cursor:pointer;position:relative}",
      ".detail.item-pop .abu-q::after{content:'';position:absolute;inset:-6px}",
      ".abu-tip{position:fixed;z-index:" + (z.tipZ || 95) + ";box-sizing:border-box;padding:7px 9px;border:1px solid #c89a52;border-radius:8px;background:#1c120b;color:#f1e4cc;font-size:" + (z.tipFont || 12) + "px;line-height:1.3;box-shadow:0 4px 14px rgba(0,0,0,.6);text-align:center}",
      ".abu-tip-h{font-weight:700;color:#ffd27a;margin-bottom:2px}",
      ".abu-tip-b{display:flex;justify-content:center;gap:8px;margin-top:6px}",
      ".abu-tip-b button{min-height:32px;padding:4px 12px;border-radius:6px;border:1px solid #c89a52;background:#3a2614;color:#ffe2b0;font-size:12px;font-weight:700}",
      ".abu-tip-b .abu-show{background:#6a3f14;color:#fff1d0}",
      ".abu-pill{position:fixed;left:50%;transform:translateX(-50%);z-index:40;display:flex;align-items:center;gap:8px;padding:3px 4px 3px 10px;border-radius:12px;border:1px solid #c89a52;background:rgba(28,18,11,.88);color:#ffe2b0;font-size:12px;pointer-events:auto}",
      ".abu-pill button{min-height:26px;padding:2px 9px;border-radius:9px;border:1px solid #8a6234;background:#3a2614;color:#ffe2b0;font-size:11px}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(s);
  }
  function init() {
    if (!root.document) return;
    wrapQuest(); css();
    document.addEventListener("click", onClick, true);
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    setInterval(function () { try { tickMark(); } catch (e) {} }, 400);
    schedule();
  }
  function boot() {
    if (root.ASHBOUND_DATA_READY && root.ASHBOUND_DATA_READY.then) root.ASHBOUND_DATA_READY.then(function () { setTimeout(init, 0); }, function () {});
    else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  }
  if (root.document) boot();
  root.ABUpgrades = { left: left, tip: tip, station: station, mark: function () { return mark; }, target: resolve, clear: clearMark, show: showMe, selected: selectedItem };
})(typeof window !== "undefined" ? window : self);
