/* Sort fill direction (v84u-sort). Pack and Stash Sort place items row by row:
   left-to-right (ltr, default) or right-to-left (rtl), rows top to bottom.
   TTPC-83 (v84y): v84u's scan was a no-op (the game's ca() was already row-major); the
   top-to-bottom look came from later items back-filling holes under earlier ones and from mixed
   heights. arrange() bands by height and places with a reading-order cursor. Pickup
   placement (ca) is left alone. Direction lives in data/inventory-layout.json
   sort.direction, with data/stash.json sort.direction as fallback. */
(function (root) {
  "use strict";

  function data() { return root.ASHBOUND_DATA || {}; }
  function direction() {
    var inv = ((data().inventoryLayout || {}).sort || {}).direction;
    var st = ((data().stashCfg || {}).sort || {}).direction;
    var raw = (inv != null && String(inv).length) ? inv : st;
    return String(raw || "ltr").toLowerCase() === "rtl" ? "rtl" : "ltr";
  }

  function overlaps(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  function fits(grid, it, x, y, excludeUid) {
    var w = it.w || 1, h = it.h || 1;
    if (x < 0 || y < 0 || x + w > grid.w || y + h > grid.h) return false;
    if (grid.blocked && root.ABCharms && root.ABCharms.blockedHit(grid, x, y, w, h)) return false; // charm pouch: locked cells
    var r = { x: x, y: y, w: w, h: h }, items = grid.items || [];
    for (var i = 0; i < items.length; i++) {
      var o = items[i];
      if (!o || o.uid === excludeUid || (it.uid && o.uid === it.uid)) continue;
      if (overlaps(r, o)) return false;
    }
    return true;
  }

  // Row-major first-fit: rows top to bottom; each row ltr or rtl.
  function findSortSpot(grid, it, excludeUid) {
    if (!grid || !it) return null;
    var maxY = grid.h - (it.h || 1), maxX = grid.w - (it.w || 1), rtl = direction() === "rtl", y, x;
    if (maxY < 0 || maxX < 0) return null;
    for (y = 0; y <= maxY; y++) {
      if (rtl) {
        for (x = maxX; x >= 0; x--) if (fits(grid, it, x, y, excludeUid)) return { x: x, y: y };
      } else {
        for (x = 0; x <= maxX; x++) if (fits(grid, it, x, y, excludeUid)) return { x: x, y: y };
      }
    }
    return null;
  }

  function cfg() { var inv = (data().inventoryLayout || {}).sort || {}, st = (data().stashCfg || {}).sort || {}; return { bands: inv.bands != null ? inv.bands !== false : st.bands !== false, noBackfill: inv.noBackfill != null ? inv.noBackfill !== false : st.noBackfill !== false }; }
  function sizeKey(a, b) { return ((b.w || 1) * (b.h || 1)) - ((a.w || 1) * (a.h || 1)) || (b.ilvl || 0) - (a.ilvl || 0); }
  function keyFor(by) { var L = root.ABLeData; return (by && by !== "size" && L && L.sortKey) ? L.sortKey(by) : sizeKey; }
  // reading-order index of a cell for the current direction
  function ord(grid, x, y, w) { return direction() === "rtl" ? y * grid.w + (grid.w - x - (w || 1)) : y * grid.w + x; }
  // first fit at or after the cursor in reading order (no jumping back into earlier holes)
  function spotFrom(grid, it, cur) {
    var maxY = grid.h - (it.h || 1), maxX = grid.w - (it.w || 1), rtl = direction() === "rtl", y, x;
    for (y = 0; y <= maxY; y++) {
      for (var k = 0; k <= maxX; k++) {
        x = rtl ? maxX - k : k;
        if (ord(grid, x, y, it.w) < cur) continue;
        if (fits(grid, it, x, y)) return { x: x, y: y };
      }
    }
    return null;
  }
  function place(grid, order, cursor) {
    grid.items = []; var cur = 0;
    for (var i = 0; i < order.length; i++) {
      var it = order[i], s = cursor ? spotFrom(grid, it, cur) : findSortSpot(grid, it);
      if (!s) return false;
      it.x = s.x; it.y = s.y; grid.items.push(it); if (cursor) cur = ord(grid, s.x, s.y, it.w) + 1;
    }
    return true;
  }
  // Sort (TTPC-83): key order, then (bands) taller items first so each band of rows reads left to right,
  // placed with a reading-order cursor so later items never drop into holes above/left of earlier ones.
  // Falls back to plain row-major first-fit, then leaves the grid untouched. All-or-nothing.
  function arrange(grid, by) {
    if (!grid || !Array.isArray(grid.items)) return false;
    var c = cfg(), keep = grid.items.map(function (it) { return [it, it.x, it.y]; }), key = keyFor(by);
    var order = grid.items.map(function (it, i) { return [it, i]; }).sort(function (a, b) { return key(a[0], b[0]) || a[1] - b[1]; }).map(function (p) { return p[0]; });
    if (c.bands) order = order.map(function (it, i) { return [it, i]; }).sort(function (a, b) { return ((b[0].h || 1) - (a[0].h || 1)) || a[1] - b[1]; }).map(function (p) { return p[0]; });
    if (c.noBackfill && place(grid, order, true)) return true;
    if (place(grid, order, false)) return true;
    grid.items = keep.map(function (k) { k[0].x = k[1]; k[0].y = k[2]; return k[0]; });
    return false;
  }
  function sortBySize(grid) { return arrange(grid, "size"); }

  // Every Sort path goes through arrange: ABLeData.sortGrid (keyed modes), the Sort tap (HOOK, incl. size,
  // which used to fall through to the game's own hs), and le-sort-by size (lestash calls ABSort.arrange).
  var dataWrapped = false, hookTries = 0;
  function wrapSortGrid() {
    var L = root.ABLeData;
    if (dataWrapped || !L || !L.sortGrid) return;
    var orig = L.sortGrid;
    L.sortGrid = function (grid, by) { return arrange(grid, by) || orig(grid, by, findSortSpot); };
    L.findSortSpot = findSortSpot;
    dataWrapped = true;
  }
  function gridName(H, d) { var u = H.o.ui; return (d && d.grid) || (u.tab === "stash" ? "stash" : u.tab === "shared" ? "shared" : "inventory"); }
  function wrapHost() {
    var H = root.ABLeHost;
    if (H && !H._abSortFill) { H.hs = sortBySize; H.findSortSpot = findSortSpot; H._abSortFill = true; }
  }
  function installHost() {
    var G = root.ABLeGame;
    if (!G || !G.HOOK) { if (hookTries++ < 40) setTimeout(installHost, 0); return; }
    if (!G.HOOK._abSortAll) {
      var prev = G.HOOK["sort"];
      var hook = function (H, d) {
        var by = (H.o.player && H.o.player.leSort) || "size";
        if (by !== "size" && prev) return prev(H, d);
        var g = gridName(H, d), grid = H.Mn(g); if (!grid) return null;
        if (!arrange(grid, "size")) return null;
        H.Pa(g, grid); return { toast: "Items sorted.", le: "sort", by: "size" };
      };
      hook._abSortAll = true; G.HOOK["sort"] = hook; G.HOOK._abSortAll = true;
    }
    wrapHost();
    if (!root.ABLeHost || !root.ABLeHost._abSortFill) {
      if (hookTries++ < 40) {
        if (root.document && root.document.readyState === "loading" && hookTries === 1) {
          root.document.addEventListener("DOMContentLoaded", function () { setTimeout(installHost, 0); });
        } else setTimeout(installHost, 0);
      }
    }
  }

  wrapSortGrid();
  installHost();

  root.ABSort = {
    direction: direction, findSortSpot: findSortSpot, sortBySize: sortBySize, arrange: arrange,
    wrapSortGrid: wrapSortGrid, installHost: installHost
  };
})(typeof window !== "undefined" ? window : globalThis);
