/* Charm pouch (v84v-charms). A fixed grid for charms, in the spirit of Last Epoch's idol grid. player.charms = {w, h, items}.
   Charms give their stats ONLY while they sit in the pouch. Nothing moves a charm in automatically: a pickup lands in the
   pack like any item and the player drags it across (or taps "To pouch"). Cells listed in data/charms.json pouch.locked are
   closed until the hero reaches that level; a locked cell can't hold part of a charm.
   Everything numeric or worded comes from data/charms.json (ASHBOUND_DATA.charmsCfg); DEF below is only the fallback. */
(function (root) {
  "use strict";
  var DEF = {
    pouch: { w: 6, h: 4, locked: [] },
    tab: { label: "Charms" },
    layout: { maxCell: 56, packMaxCell: 48, gap: 14 },
    text: {
      title: "Charm pouch", sub: "Charms work only while they sit here.", tipWorks: "Works only from your charm pouch.",
      tipIdle: "Not working. Move it into your charm pouch.", lockedCell: "Opens at level {level}.", full: "The charm pouch is full.",
      onlyCharms: "Only charms go in the pouch.", toPouch: "To pouch", toPack: "To pack", packLabel: "Your pack",
      slotCharm: "Slot charm", unslot: "Unslot", packFull: "Your pack is full.",
      hint: "Charms now work only from the charm pouch. Open Gear, then Charms, and drag them in.",
      hintIdle: "You have charms in your pack that aren't working. Open Gear, then Charms, and drag them in.",
      pouchEmpty: "Drag a charm here from your pack.",
      lockedNote: "Locked cells open at level {levels}."
    },
    hint: { seconds: 5.5 }
  };
  function merge(a, b) {
    var o = {}, k;
    for (k in a) o[k] = a[k];
    for (k in (b || {})) o[k] = (a[k] && typeof a[k] === "object" && !Array.isArray(a[k]) && b[k] && typeof b[k] === "object") ? merge(a[k], b[k]) : b[k];
    return o;
  }
  function cfg() { return merge(DEF, (root.ASHBOUND_DATA || {}).charmsCfg || {}); }
  function T(k) { return cfg().text[k] || ""; }

  // Make sure a player has a pouch of the data size. w/h always follow the data (items keep their cells, so growing is safe).
  // `blocked` is a non-enumerable getter: the cells still locked at the hero's level. It is never saved.
  function ensure(p) {
    if (!p) return null;
    var c = cfg().pouch, g = p.charms;
    if (!g || !Array.isArray(g.items)) g = p.charms = { w: c.w, h: c.h, items: [] };
    g.w = c.w; g.h = c.h;
    if (!Object.getOwnPropertyDescriptor(g, "blocked")) {
      Object.defineProperty(g, "blocked", { enumerable: false, configurable: true, get: function () { return lockedCells(p); } });
    }
    return g;
  }
  function lockedCells(p) {
    var lv = (p && p.level) || 1;
    return (cfg().pouch.locked || []).filter(function (c) { return lv < (c.level || 1); });
  }
  function cellLocked(g, x, y) {
    var b = g && g.blocked; if (!b) return null;
    for (var i = 0; i < b.length; i++) if (b[i].x === x && b[i].y === y) return b[i];
    return null;
  }
  // does the rectangle touch a locked cell of this grid?
  function blockedHit(g, x, y, w, h) {
    var b = g && g.blocked; if (!b || !b.length) return false;
    for (var i = 0; i < b.length; i++) if (b[i].x >= x && b[i].x < x + w && b[i].y >= y && b[i].y < y + h) return true;
    return false;
  }
  function stuckItems(g) { // items sitting on a cell that is locked (only possible if the data changed); the game moves them out
    return (g.items || []).filter(function (it) { return blockedHit(g, it.x, it.y, it.w || 1, it.h || 1); });
  }
  function items(p) { return (p && p.charms && p.charms.items) || []; }
  function isCharm(it) { return !!(it && it.charm); }
  function packCharms(p) {
    var n = 0, s = (p.inventory && p.inventory.items || []).concat(p.stash && p.stash.items || []);
    for (var i = 0; i < s.length; i++) if (s[i] && s[i].charm) n++;
    return n;
  }
  function tip(where) { return where === "charms" ? T("tipWorks") : T("tipIdle"); }
  function lockedTitle(c) { return T("lockedCell").replace("{level}", c.level); }
  // Locked cells are drawn as explicit-placed overlays (the grid's plain cells flow around placed items, so index math would drift).
  function lockedHtml(g) {
    return (g.blocked || []).map(function (c) {
      return '<i class="cell cell-locked" title="' + lockedTitle(c) + '" data-unlock="' + c.level + '" style="grid-column:' + (c.x + 1) + ';grid-row:' + (c.y + 1) + '"></i>';
    }).join("");
  }
  // One-time hint (per hero): charms now only work from the pouch. why = "pickup" (a charm just landed in the pack) or "load".
  function hint(o, why) {
    var p = o && o.player; if (!p || p.charmHint) return false;
    if (why !== "pickup" && !packCharms(p)) return false;
    p.charmHint = true;
    (o.toasts = o.toasts || []).push({ text: why === "pickup" ? T("hint") : T("hintIdle"), t: cfg().hint.seconds, kind: "" });
    if (o.toasts.length > 4) o.toasts.shift();
    o.pendingSave = true;
    return true;
  }
  function seen(p) { if (p && !p.charmHint) p.charmHint = true; }

  // The Charms tab: the pack on the left, the pouch on the right, so drag and drop works between them.
  function boardHtml(H) {
    var o = H.o, p = o.player, g = ensure(p), tx = cfg().text;
    seen(p);
    var free = g.w * g.h - (g.blocked || []).length;
    var used = g.items.reduce(function (n, it) { return n + (it.w || 1) * (it.h || 1); }, 0);
    return '<div class="gear-board charm-board" style="--pcols:' + p.inventory.w + ';--pouchcols:' + g.w + '">' +
      '<section class="charm-col charm-packcol"><header class="charm-colhead"><h3>' + H.R(tx.packLabel) + '</h3>' +
      '<button class="btn slim" data-act="sort" data-grid="inventory">Sort</button></header>' + H.et(p.inventory, "inventory", { slim: true }) + '</section>' +
      '<section class="charm-col charm-pouchcol"><header class="charm-colhead"><h3>' + H.R(tx.title) + '</h3>' +
      '<button class="btn slim" data-act="sort" data-grid="charms">Sort</button></header>' +
      '<div class="charm-frame">' + H.et(g, "charms", { slim: true }) + '</div>' +
      '<p class="small charm-sub">' + H.R(tx.sub) + '</p>' +
      (g.blocked && g.blocked.length ? '<p class="small muted charm-locknote">' + H.R(tx.lockedNote.replace("{levels}", g.blocked.map(function (c) { return c.level; }).join(", "))) + '</p>' : '') +
      '<p class="small muted charm-count" data-used="' + used + '" data-free="' + free + '">' + (g.items.length ? used + " / " + free + " cells" : H.R(tx.pouchEmpty)) + '</p>' +
      '</section></div>';
  }

  function css() {
    var L = cfg().layout, W = "html body[data-inv-profile=phoneLandscape] #panel .charm-board";
    var w = "calc((100vw - var(--safe-l,0px) - var(--safe-r,0px) - 36px - " + L.gap + "px - 2 * var(--charm-pad,8px)) / (var(--pcols) + var(--pouchcols)))";
    var h = "calc((100vh - var(--safe-t,0px) - var(--safe-b,0px) - 118px) / 6)";
    var I = " !important";
    var lock = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M7 10V8a5 5 0 0110 0v2h1.5v10h-13V10H7zm2 0h6V8a3 3 0 00-6 0v2z' fill='%238a6a44'/></svg>\")";
    return [
      ".charm-board{display:flex;flex-direction:row;align-items:flex-start;justify-content:flex-start;gap:" + L.gap + "px;min-width:0;--cell:min(" + L.maxCell + "px," + w + "," + h + ")}",
      ".charm-board .charm-col{min-width:0;display:flex;flex-direction:column;gap:4px}",
      ".charm-board .charm-colhead{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px}",
      ".charm-board .charm-colhead h3{margin:0;font-family:var(--ua-title,var(--serif));font-weight:700;letter-spacing:.1em;font-size:14px;color:#ecd6b0;text-shadow:0 1px 2px #000,0 0 10px rgba(255,140,60,.25);white-space:nowrap}",
      ".charm-board .charm-colhead .btn{min-height:32px;height:32px;padding:0 12px}",
      ".charm-board .grid{--cell:inherit}",
      ".charm-board .charm-frame{position:relative;padding:6px;border-radius:6px;background:radial-gradient(ellipse at 50% 0,rgba(255,150,60,.16),rgba(0,0,0,0) 70%),#0c0907;box-shadow:inset 0 0 0 1px rgba(214,170,98,.55),inset 0 0 0 3px #090705,inset 0 0 0 4px rgba(150,106,52,.45),0 0 18px rgba(255,130,40,.12)}",
      ".charm-board .charm-frame::before,.charm-board .charm-frame::after{content:'';position:absolute;width:10px;height:10px;border:2px solid rgba(226,184,110,.8);pointer-events:none}",
      ".charm-board .charm-frame::before{left:-1px;top:-1px;border-right:0;border-bottom:0}",
      ".charm-board .charm-frame::after{right:-1px;bottom:-1px;border-left:0;border-top:0}",
      ".charm-board .charm-frame .grid{margin:0}",
      ".charm-board .cell-locked{background:repeating-linear-gradient(45deg,#120d09,#120d09 4px,#1b130c 4px,#1b130c 8px) !important;position:relative}",
      ".charm-board .cell-locked::after{content:'';position:absolute;inset:22%;background:" + lock + " center/contain no-repeat;opacity:.9}",
      ".charm-board .charm-sub{margin:2px 0 0;max-width:calc(var(--cell) * " + "var(--pouchcols));color:#cdb898}",
      ".charm-board .charm-count,.charm-board .charm-locknote{margin:0}",
      ".charm-tip{margin-top:2px}",
      // v84y: a carried charm can be dropped on the Charms tab; iOS must not start its own image drag on a long press
      "#panel .tabs .btn.le-slot-ok{box-shadow:0 0 0 2px #6fd36a,0 0 14px rgba(111,211,106,.6)}",
      "#panel .tabs .btn.le-slot-bad{box-shadow:0 0 0 2px #e05a4a}",
      "html.ua-ready #panel .gitem img{-webkit-user-drag:none;user-drag:none;pointer-events:none;-webkit-touch-callout:none}",
      W + " .grid{--cell:min(" + L.maxCell + "px," + w + "," + h + ")" + I + "}",
      W + " .charm-packcol .grid{--cell:min(" + L.packMaxCell + "px," + w + "," + h + ")" + I + "}",
      W + " .gitem{padding:0" + I + "}",
      "html body[data-inv-profile=phoneLandscape] #panel:has(.charm-board) .panel-body{padding-top:2px}",
      "@media (orientation:landscape){html body[data-inv-profile=phoneLandscape] #panel:has(.charm-board) .panel-body{overflow:hidden}}"
    ].join("\n");
  }
  function install() {
    var d = root.document; if (!d || !d.head) return;
    var s = d.getElementById("ab-charms-style");
    if (!s) { s = d.createElement("style"); s.id = "ab-charms-style"; }
    s.textContent = css();
    d.head.appendChild(s);
  }
  root.addEventListener("ab-uiart", function () { setTimeout(install, 0); });
  if (root.document && root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", function () { setTimeout(install, 0); }); else setTimeout(install, 0);

  root.ABCharms = {
    cfg: cfg, text: T, ensure: ensure, items: items, isCharm: isCharm, lockedCells: lockedCells, cellLocked: cellLocked, blockedHit: blockedHit,
    stuckItems: stuckItems, packCharms: packCharms, tip: tip, lockedHtml: lockedHtml, hint: hint, boardHtml: boardHtml, css: css, install: install
  };
})(typeof window !== "undefined" ? window : globalThis);
