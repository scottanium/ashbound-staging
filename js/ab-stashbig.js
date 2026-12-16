/* v93r (TTPC-112, Scott): bigger stash cells on phone landscape, and moving items inside the stash by
   tap-to-pick then tap-to-place.
   Layout: the stash ribbon (tabs, +gold, search, Edit) moves up into the panel's top bar, into the empty space between the
   Gear tabs and the close button, and Sort (plus the Move button) sits in a slim column on the right of the grid. The grid
   then starts at the top of the panel body and uses the full body height. The ribbon lives inside .stash-bag, which is a
   size container (a containing block for absolute children), so it is re-parented to #panel after every panel render.
   Moving: with Move on, tap a stash item to pick it up (tap it again to put it back), then tap a cell to place it there.
   Moves go through the existing le-place action (same fit / swap rules as drag), so nothing is lost or duplicated.
   All numbers: data/ui.json "stashBig". */
(function (root) {
  "use strict";
  var doc = root.document;
  var DEF = { enabled: true, profile: "phoneLandscape", maxCell: 46, chromeH: 62, sideW: 48, sideGap: 6, btnH: 44, btnGap: 6, sideTools: true,
    headTop: 2, headH: 44, headGap: 10, closeGap: 8, tapPick: true, moveLabel: "Move", doneLabel: "Done",
    hintPick: "Tap an item to pick it up.", hintPlace: "Tap a slot to put it down. Tap the item again to cancel." };
  function cfg() {
    var u = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}, b = u.stashBig || {}, o = {};
    for (var k in DEF) o[k] = b[k] != null ? b[k] : DEF[k];
    return o;
  }
  function on() { var c = cfg(); return c.enabled && doc.body && doc.body.dataset.invProfile === c.profile && doc.documentElement.classList.contains("ua-ready"); }
  var I = " !important";
  function css() {
    var c = cfg();
    if (!c.enabled) return "";
    var B = "html.ua-ready body[data-inv-profile=" + c.profile + "] ", P = B + "#panel ";
    var S = P + ".gear-board.le-stash ";
    var h = "calc((100vh - var(--safe-t,0px) - var(--safe-b,0px) - " + c.chromeH + "px) / var(--rows))";
    var w = "calc((100cqw - " + (c.sideW + c.sideGap + 4) + "px) / var(--cols))";
    return [
      P + ":has(.stash-board.le-stash) > .tabs{grid-row:1" + I + ";align-self:center" + I + ";z-index:3}",
      P + "> .le-ribbon.r191-top{position:absolute" + I + ";top:calc(var(--safe-t,0px) + " + c.headTop + "px)" + I + ";height:" + c.headH + "px" + I +
        ";left:var(--r191-left,480px)" + I + ";right:var(--r191-right,64px)" + I + ";z-index:4;margin:0" + I + ";min-width:0;justify-content:flex-start}",
      P + "> .le-ribbon.r191-top .le-tab{min-height:" + (c.headH - 6) + "px}",
      // many stash tabs: the tab strip scrolls and clips at the ribbon edge, and +gold sticks to its right end, so it never slides under the close button
      P + "> .le-ribbon.r191-top{overflow:hidden" + I + "}",
      P + "> .le-ribbon.r191-top .le-tabs .le-buy{position:sticky" + I + ";right:0" + I + ";z-index:2;background-color:#0d0907" + I + "}",
      P + "> .le-ribbon.r191-top.le-searching{background:#0d0907" + I + "}",
      S + ".stash-bag{grid-template-columns:minmax(0,1fr) " + c.sideW + "px" + I + ";grid-template-rows:minmax(0,1fr)" + I + ";column-gap:" + c.sideGap + "px" + I +
        ";row-gap:0" + I + ";align-content:stretch" + I + ";height:100%" + I + "}",
      S + ".stash-bag > .grid{grid-column:1" + I + ";grid-row:1" + I + ";grid-auto-rows:0" + I + ";overflow:hidden" + I + ";align-self:start" + I + ";justify-self:start" + I + ";--cell:min(" + c.maxCell + "px," + w + "," + h + ")" + I + "}",
      S + ".stash-bag > .row{grid-column:2" + I + ";grid-row:1" + I + ";display:flex" + I + ";flex-direction:column" + I + ";align-items:stretch" + I +
        ";justify-content:flex-start" + I + ";gap:" + c.btnGap + "px" + I + ";margin:0" + I + "}",
      S + ".stash-bag > .row .btn{min-height:" + c.btnH + "px" + I + ";height:" + c.btnH + "px" + I + ";padding:0 4px" + I + ";font-size:12px}",
      S + ".stash-bag > .row > .le-find," + S + ".stash-bag > .row > .le-edit{min-height:" + c.btnH + "px" + I + ";height:" + c.btnH + "px" + I + ";width:100%" + I + ";justify-content:center}",
      S + ".stash-bag > .row > .le-qpill{min-height:" + c.btnH + "px" + I + ";width:100%" + I + ";overflow:hidden}",
      S + ".stash-bag > .row .r191-move.is-on{box-shadow:0 0 0 2px #ffd38a,0 0 10px rgba(255,180,80,.55);color:#ffe2b8}",
      // move mode highlights
      S + ".stash-bag .gitem.r191-picked{opacity:.45;box-shadow:0 0 0 2px #ffd38a,0 0 12px rgba(255,190,90,.8)}",
      B + "#panel.r191-moving .stash-bag .grid{outline:1px dashed rgba(255,200,120,.35);outline-offset:1px}"
    ].join("\n");
  }
  function installCss() {
    var s = doc.getElementById("ab-stashbig-style");
    if (!s) { s = doc.createElement("style"); s.id = "ab-stashbig-style"; }
    s.textContent = css();
    doc.head.appendChild(s); // last, after le-ui and invfull
  }
  function place() {
    var panel = doc.getElementById("panel"); if (!panel) return;
    var board = panel.querySelector(".gear-board.stash-board.le-stash");
    var tops = panel.querySelectorAll(":scope > .le-ribbon");
    if (!board || !on()) { tops.forEach(function (t) { t.remove(); }); panel.classList.remove("r191-moving"); return; }
    tops.forEach(function (t) { if (t !== panel.firstChild) panel.insertBefore(t, panel.firstChild); });
    var bag = board.querySelector(".stash-bag");
    var rib = bag && bag.querySelector(":scope > .le-ribbon");
    if (rib) { tops.forEach(function (t) { t.remove(); }); rib.classList.add("r191-top"); panel.insertBefore(rib, panel.firstChild); }
    // right column: Search, Edit, Sort + Move (frees the top bar for the stash tabs and +gold)
    var row = bag && bag.querySelector(":scope > .row");
    var topRib = panel.querySelector(":scope > .le-ribbon.r191-top");
    if (row && topRib && cfg().sideTools && !topRib.classList.contains("le-searching")) {
      var tools = topRib.querySelectorAll(":scope > .le-find, :scope > .le-qpill, :scope > .le-qx, :scope > .le-edit");
      for (var i = tools.length - 1; i >= 0; i--) row.insertBefore(tools[i], row.firstChild);
    }
    if (row && cfg().tapPick && !row.querySelector(".r191-move")) {
      var b = doc.createElement("button"); b.type = "button"; b.className = "btn slim r191-move"; b.setAttribute("data-act", "r191-move");
      row.appendChild(b);
    }
    syncMoveUi();
    // header slot: between the Gear tabs and the close button
    var tabs = panel.querySelector(":scope > .tabs"), close = panel.querySelector("#btn-close"), top = panel.querySelector(":scope > .le-ribbon.r191-top");
    if (top && tabs && close) {
      var c = cfg(), pr = panel.getBoundingClientRect();
      var left = tabs.getBoundingClientRect().right - pr.left + c.headGap;
      // searching: the search box, chips and done need more room, so the ribbon borrows the Gear tabs' space
      if (top.classList.contains("le-searching")) left = tabs.getBoundingClientRect().left - pr.left;
      var right = pr.right - close.getBoundingClientRect().left + c.closeGap;
      panel.style.setProperty("--r191-left", Math.round(left) + "px");
      panel.style.setProperty("--r191-right", Math.round(right) + "px");
    }
  }
  var pend = false;
  function schedule() { if (pend) return; pend = true; Promise.resolve().then(function () { pend = false; try { place(); leaveCheck(); } catch (e) { console.error(e); } }); }
  function boot() {
    installCss();
    // #panel is created by the game after this script runs: watch the document until it exists
    var watchPanel = function () {
      var panel = doc.getElementById("panel");
      if (!panel) return false;
      new MutationObserver(schedule).observe(panel, { childList: true }); // direct children only: the game rebuilds #panel children on every render
      schedule();
      return true;
    };
    if (!watchPanel()) {
      var bo = new MutationObserver(function () { if (watchPanel()) bo.disconnect(); });
      bo.observe(doc.documentElement, { childList: true, subtree: true });
    }
    if (root.ABSafeArea && ABSafeArea.listen) ABSafeArea.listen(function () { schedule(); });
    root.addEventListener("resize", schedule);
    schedule();
  }
  // ---- tap-to-pick / tap-to-place ----
  var MV = { on: false, uid: null };
  function syncMoveUi() {
    var panel = doc.getElementById("panel"); if (!panel) return;
    var b = panel.querySelector(".r191-move");
    if (b) { var c = cfg(); var lab = MV.on ? c.doneLabel : c.moveLabel; if (b.textContent !== lab) b.textContent = lab; b.classList.toggle("is-on", MV.on); if (b.getAttribute("aria-pressed") !== String(MV.on)) b.setAttribute("aria-pressed", String(MV.on)); }
    panel.classList.toggle("r191-moving", !!(MV.on && panel.querySelector(".stash-board.le-stash")));
    panel.querySelectorAll(".stash-bag .gitem.r191-picked").forEach(function (e) { if (e.dataset.uid !== MV.uid) e.classList.remove("r191-picked"); });
    if (MV.uid) { var it = panel.querySelector('.stash-bag .gitem[data-uid="' + MV.uid + '"]'); if (it) it.classList.add("r191-picked"); else MV.uid = null; }
  }

  function host() { return root.ABLeHost; }
  function toast(msg, kind) { var H = host(); if (H && H.z && msg) H.z(msg, kind || ""); }
  function stashItems() { var H = host(); return (H && H.o.player && H.o.player.stash && H.o.player.stash.items) || []; }
  function itemByUid(uid) { return stashItems().find(function (i) { return i.uid === uid; }) || null; }
  function snapshot() { return stashItems().map(function (i) { return i.uid + "@" + i.x + "," + i.y; }).sort().join("|"); }
  function cancelPick() { MV.uid = null; syncMoveUi(); }
  function setMode(v) {
    MV.on = !!v; MV.uid = null;
    var H = host(); if (H && H.o.ui.selected) { H.o.ui.selected = null; H.U && H.U(); }
    syncMoveUi();
    if (MV.on) toast(cfg().hintPick);
  }
  // grid cell under a point (works over items too: uses geometry, not the element hit)
  function cellAt(grid, px, py) {
    var r = grid.getBoundingClientRect(), cs = getComputedStyle(grid);
    var ox = r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), oy = r.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop);
    var cell = grid.querySelector(".cell"), c = cell ? cell.getBoundingClientRect().width : 0; if (!c) return null;
    var cols = +grid.style.getPropertyValue("--cols") || 10, rows = +grid.style.getPropertyValue("--rows") || 8;
    var x = Math.floor((px - ox) / c), y = Math.floor((py - oy) / c);
    if (px < r.left || py < r.top || px > r.right || py > r.bottom) return null;
    return { x: Math.max(0, Math.min(cols - 1, x)), y: Math.max(0, Math.min(rows - 1, y)), cols: cols, rows: rows };
  }
  function occupant(x, y, notUid) {
    return stashItems().find(function (i) { return i.uid !== notUid && x >= i.x && x < i.x + (i.w || 1) && y >= i.y && y < i.y + (i.h || 1); }) || null;
  }
  function check(uid, x, y) { try { return root.ABLeGame.check(uid, "stash", x, y); } catch (e) { return "bad"; } }
  // where a picked item lands when the cell (x,y) is tapped
  function targetFor(it, x, y) {
    var w = it.w || 1, h = it.h || 1, G = host().o.player.stash, cols = G.w, rows = G.h;
    var occ = occupant(x, y, it.uid), tx = x, ty = y;
    if (occ && w === (occ.w || 1) && h === (occ.h || 1)) { tx = occ.x; ty = occ.y; } // same size: swap in place
    tx = Math.max(0, Math.min(tx, cols - w)); ty = Math.max(0, Math.min(ty, rows - h)); // keep multi-cell items inside the grid
    if (check(it.uid, tx, ty) !== "bad") return { x: tx, y: ty };
    if (occ) {
      // try footprints that cover the tapped cell (or the occupant), nearest to the tapped cell first
      var best = null, bd = 1e9;
      for (var yy = 0; yy <= rows - h; yy++) for (var xx = 0; xx <= cols - w; xx++) {
        var coversTap = x >= xx && x < xx + w && y >= yy && y < yy + h;
        var coversOcc = occ.x >= xx && occ.y >= yy && occ.x + (occ.w || 1) <= xx + w && occ.y + (occ.h || 1) <= yy + h;
        if (!coversTap && !coversOcc) continue;
        if (check(it.uid, xx, yy) === "bad") continue;
        var d = Math.abs(xx - x) + Math.abs(yy - y) + (coversTap ? 0 : 0.5);
        if (d < bd) { bd = d; best = { x: xx, y: yy }; }
      }
      if (best) return best;
    }
    return { x: tx, y: ty }; // let le-place refuse it with its own message; nothing moves
  }
  function placePicked(x, y) {
    var H = host(), it = itemByUid(MV.uid);
    if (!it) { cancelPick(); return; }
    if (x >= it.x && x < it.x + (it.w || 1) && y >= it.y && y < it.y + (it.h || 1)) { cancelPick(); return; } // tapped itself: put it back
    var t = targetFor(it, x, y), before = snapshot(), n0 = stashItems().length;
    var res = H.re("le-place", { uid: it.uid, to: "stash", x: t.x, y: t.y }) || {};
    var after = snapshot(), n1 = stashItems().length;
    MV.last = { uid: it.uid, x: t.x, y: t.y, result: res.le || "", n0: n0, n1: n1 };
    if (n1 !== n0) console.error("stash move changed item count", n0, n1);
    if (res.le === "bad" || before === after) {
      var el = doc.querySelector('.stash-bag .gitem[data-uid="' + it.uid + '"]');
      if (el) { el.classList.add("le-drop-bad"); setTimeout(function () { el.classList.remove("le-drop-bad"); }, 450); }
      syncMoveUi(); // stays picked
      return;
    }
    MV.uid = null;
    H.o.ui.selected = null; // the item box closes when an item moves
    syncMoveUi();
  }
  function stop(e) { e.preventDefault(); e.stopImmediatePropagation(); }
  function onClick(e) {
    if (!cfg().tapPick || !on()) return;
    var t = e.target; if (!t || !t.closest) return;
    var panel = doc.getElementById("panel"); if (!panel || !panel.contains(t)) return;
    if (t.closest(".r191-move")) { stop(e); setMode(!MV.on); return; }
    if (!MV.on) return;
    var board = panel.querySelector(".stash-board.le-stash");
    if (!board) { MV.on = false; MV.uid = null; return; }
    if (t.closest("#detail, .detail, .le-sortmenu, #panel > .le-ribbon, .stash-bag > .row, .le-rail, .le-sheet")) {
      // controls still work; picking is dropped when tabs / search / sort change the view
      if (t.closest("[data-act=le-tab], [data-act=le-cat], [data-act=sort], [data-act=le-find]")) cancelPick();
      return;
    }
    if (t.closest("#panel > .tabs, #btn-close, .doll-compact, .gear-doll")) { MV.on = false; cancelPick(); return; }
    var grid = board.querySelector(".stash-bag > .grid"); if (!grid) return;
    var inGrid = t.closest(".stash-bag > .grid");
    var item = t.closest(".stash-bag .gitem[data-uid]");
    if (!inGrid && !item) return;
    stop(e);
    if (Date.now() - ((root.ABLeDrag && ABLeDrag.endAt) || 0) < 450) return; // the click that ends a drag
    var c = cellAt(grid, e.clientX, e.clientY); if (!c) return;
    if (!MV.uid) {
      var it = item ? itemByUid(item.dataset.uid) : occupant(c.x, c.y, null);
      if (!it) return;
      MV.uid = it.uid;
      var H = host(); if (H && H.o.ui.selected) { H.o.ui.selected = null; H.U && H.U(); }
      syncMoveUi();
      return;
    }
    placePicked(c.x, c.y);
  }
  function onDown(e) {
    // in move mode a tap on a stash item must not open its item box
    if (!MV.on || !cfg().tapPick) return;
    var t = e.target; if (t && t.closest && t.closest(".stash-bag .gitem[data-uid]")) { var H = host(); if (H && H.o.ui.selected) H.o.ui.selected = null; }
  }
  // a finished drag ends any tap pick (the drag already moved or dropped the item)
  doc.addEventListener("pointerup", function () { if (MV.uid) setTimeout(function () { if (root.ABLeDrag && Date.now() - (ABLeDrag.endAt || 0) < 300) { MV.uid = null; syncMoveUi(); } }, 0); }, true);
  doc.addEventListener("click", onClick, true);
  doc.addEventListener("pointerdown", onDown, true);
  // leaving the stash (panel closed or another tab) ends move mode
  function leaveCheck() {
    if (!MV.on) return;
    var panel = doc.getElementById("panel");
    if (!panel || panel.classList.contains("hidden") || !panel.querySelector(".stash-board.le-stash")) { MV.on = false; MV.uid = null; panel && panel.classList.remove("r191-moving"); }
  }

  root.ABStashBig = { cfg: cfg, place: function () { place(); leaveCheck(); }, move: MV, sync: syncMoveUi, cellAt: cellAt };
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot); else boot();
  root.addEventListener("ab-uiart", function () { setTimeout(function () { installCss(); schedule(); }, 0); });
})(typeof window !== "undefined" ? window : self);
