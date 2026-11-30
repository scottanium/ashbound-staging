/* Sort fill direction (v84u-sort). Pack and Stash Sort place items row by row:
   left-to-right (ltr, default) or right-to-left (rtl), rows top to bottom.
   Sort-key order is unchanged; only the first-fit scan changes. Pickup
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

  // Size sort (the game's own sort): biggest first, then item level; all-or-nothing.
  function sortBySize(grid) {
    if (!grid || !Array.isArray(grid.items)) return false;
    var keep = grid.items.map(function (it) { return [it, it.x, it.y]; });
    var order = grid.items.slice().sort(function (a, b) {
      return ((b.w || 1) * (b.h || 1)) - ((a.w || 1) * (a.h || 1)) || (b.ilvl || 0) - (a.ilvl || 0);
    });
    grid.items = [];
    for (var i = 0; i < order.length; i++) {
      var s = findSortSpot(grid, order[i]);
      if (!s) {
        grid.items = keep.map(function (k) { k[0].x = k[1]; k[0].y = k[2]; return k[0]; });
        return false;
      }
      order[i].x = s.x; order[i].y = s.y; grid.items.push(order[i]);
    }
    return true;
  }

  var dataWrapped = false, hostTries = 0;
  function wrapSortGrid() {
    var L = root.ABLeData;
    if (dataWrapped || !L || !L.sortGrid) return;
    var orig = L.sortGrid;
    L.sortGrid = function (grid, by, findSpot) { return orig(grid, by, findSortSpot); };
    L.findSortSpot = findSortSpot;
    dataWrapped = true;
  }
  function installHost() {
    var H = root.ABLeHost;
    if (H && !H._abSortFill) {
      H.hs = function (grid) { return sortBySize(grid); };
      H.findSortSpot = findSortSpot;
      H._abSortFill = true;
      return;
    }
    if (H && H._abSortFill) return;
    if (hostTries++ < 40) {
      if (root.document && root.document.readyState === "loading" && hostTries === 1) {
        root.document.addEventListener("DOMContentLoaded", function () { setTimeout(installHost, 0); });
      } else {
        setTimeout(installHost, 0);
      }
    }
  }

  wrapSortGrid();
  installHost();

  root.ABSort = {
    direction: direction, findSortSpot: findSortSpot, sortBySize: sortBySize,
    wrapSortGrid: wrapSortGrid, installHost: installHost
  };
})(typeof window !== "undefined" ? window : globalThis);
