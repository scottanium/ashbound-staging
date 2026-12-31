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
      lockedNote: "Locked cells open at level {levels}.",
      cardKind: "{rank} Charm"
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

  /* ---- v87g (Scott t854u / t855u): how a dropped charm rolls. Data: data/charms.json roll. ----
     v87f charms were always Magic and every line had a fixed level by size (grand 18, large 10, small 4), so the tier label
     read T5 on big charms and T2 on small ones and nothing ever varied. Now: rarity by item level (so the groundCharms filter
     means something), lines by size + rarity, and a real tier per line capped by the item level. */
  function rcfg() { var r = cfg().roll; return r && r.enabled !== false ? r : null; }
  function D() { return root.ASHBOUND_DATA || {}; }
  function topTier(ilvl) { return root.ABLeData && ABLeData.tierForLevel ? Math.max(1, ABLeData.tierForLevel(Math.max(1, ilvl | 0)) | 0) : 5; }
  function pickW(w, rng) {
    var k, sum = 0; for (k in w) sum += Math.max(0, +w[k] || 0);
    if (!(sum > 0)) return null;
    var r = rng() * sum; for (k in w) { r -= Math.max(0, +w[k] || 0); if (r < 0) return k; }
    return k;
  }
  function dropChance(rank) {
    var r = rcfg(); if (!r || !r.drop) return rank === "elite" ? 0.22 : 0.08;
    var v = r.drop[rank]; if (v == null) v = r.drop["default"];
    return v == null ? (rank === "elite" ? 0.22 : 0.08) : +v;
  }
  function rarityWeights(ilvl, rank) {
    var r = rcfg(), b = (r && r.rarity && r.rarity.bands) || [], row = null;
    b.forEach(function (x) { if (x && (x.fromIlvl || 1) <= ilvl && (!row || (x.fromIlvl || 1) >= (row.fromIlvl || 1))) row = x; });
    var w = {}, k, m = rank === "elite" && r && r.rarity && r.rarity.eliteBonus ? +r.rarity.eliteBonus.mul || 1 : 1;
    for (k in ((row && row.weights) || { magic: 1 })) w[k] = row.weights[k] * (k === "magic" ? 1 : m);
    return w;
  }
  /* Union of every rarity with a positive weight in roll.rarity.bands, in the rarity-ladder order. */
  function dropRarities() {
    var r = rcfg(), b = (r && r.rarity && r.rarity.bands) || [], seen = {}, out = [], k;
    if (!r) return ["magic"];
    b.forEach(function (row) {
      var w = (row && row.weights) || {};
      for (k in w) if (+w[k] > 0 && !seen[k]) { seen[k] = 1; out.push(k); }
    });
    if (!out.length) out = ["magic"];
    var ladder = ((D().rarityTable && D().rarityTable.ranks) || (D().rarity && D().rarity.ranks) || []).map(function (x) { return x.id; });
    out.sort(function (a, c) {
      var ia = ladder.indexOf(a), ic = ladder.indexOf(c);
      if (ia < 0) ia = 99; if (ic < 0) ic = 99;
      return ia - ic;
    });
    return out;
  }
  function rarityMinIlvl(rar) {
    var r = rcfg(), b = (r && r.rarity && r.rarity.bands) || [], min = null;
    b.forEach(function (row) {
      var w = (row && row.weights) || {};
      if (w[rar] > 0) {
        var lv = row.fromIlvl || 1;
        if (min == null || lv < min) min = lv;
      }
    });
    return min == null ? 1 : min;
  }
  function rarityName(id) {
    var R = (D().rarityTable && D().rarityTable.ranks) || (D().rarity && D().rarity.ranks) || [], found = null;
    R.forEach(function (x) { if (x.id === id) found = x; });
    return found ? found.name : (id ? id.charAt(0).toUpperCase() + id.slice(1) : "Magic");
  }
  function scaleMods(mods, mul) {
    var o = {}, k, v;
    for (k in mods) {
      v = mods[k];
      if (Array.isArray(v)) { o[k] = v.map(function (n) { return typeof n === "number" ? Math.max(1, Math.round(n * mul)) : n; }); if (o[k].length === 2 && o[k][1] < o[k][0]) o[k][1] = o[k][0]; }
      else o[k] = typeof v === "number" ? Math.max(1, Math.round(v * mul)) : v;
    }
    return o;
  }
  function tierMinLevel(t) {
    var by = ((D().affixTiers || {}).byLevel) || [[1, 1], [3, 2], [5, 3], [7, 4], [9, 5], [30, 6], [45, 7]], lv = 1;
    by.forEach(function (p) { if (p[1] === t) lv = p[0]; });
    return lv;
  }
  function basePool() {
    // v94c N-CharmNoFocus: shared by whole-charm rolls, line rolls and the Forge preview.
    return (D().affixes || []).filter(function (a) { return a && !a.retired && !(a.mods && a.mods.mana != null); });
  }
  function tierWeights(ow, fo, top) {
    var w = {}; for (var k = 0; k < ow.length && k <= fo && top - k >= 1; k++) w[k] = ow[k];
    return w;
  }
  function charmPreview(it, idx) {
    var r = rcfg(); if (!r || !it || !it.charm) return null;
    var whole = idx == null || idx < 0, lp = null;
    var ilvl = Math.max(1, it.ilvl || 1), rar = it.tier || it.rarity || "magic";
    var sizes = D().charmSizes || [], size = sizes.filter(function (x) { return x.id === it.charmSize; })[0] || sizes[0] || { id: "small", scale: 1 };
    var base = basePool().filter(function (a) { return (!root.ABTree || !ABTree.itemModsEligible || ABTree.itemModsEligible(it, a.mods)); }), pool = base, blocked = [];
    if (!whole) {
      lp = linePool(it, idx); if (!lp) return null;
      pool = lp.pool;
      var cur = it.affixes[idx], curDef = (D().affixes || []).filter(function (a) { return a && a.id === cur.id; })[0] || cur;
      var conflictG = {}, conflictK = {};
      it.affixes.forEach(function (a, j) { if (a && j !== idx) { conflictG[a.group || a.id] = 1; statKeys(a.mods).forEach(function (k) { conflictK[k] = 1; }); } });
      blocked = base.filter(function (a) {
        if (pool.indexOf(a) >= 0 || a.id === cur.id) return false;
        var ks = statKeys(a.mods);
        if (ks.some(function (k) { return ELEM_PCT[k] || statKeys(cur.mods).indexOf(k) >= 0; })) return false;
        if (it.fixedMods && ks.some(function (k) { return statKeys(it.fixedMods).indexOf(k) >= 0; })) return false;
        return !!((conflictG[a.group || a.id] && (a.group || a.id) !== (curDef.group || curDef.id)) || ks.some(function (k) { return conflictK[k]; }));
      });
    } else {
      var legal = dropRarities();
      if (!base.length) return { pool: [], blocked: [] };
      if (!(rar && legal.indexOf(rar) >= 0)) {
        // The actual roll can choose another rarity when the saved one is not droppable.
        var weights = rarityWeights(ilvl, null), possible = [];
        for (var rk in weights) if (+weights[rk] > 0) possible.push(rk);
        rar = possible.length ? possible : ["magic"];
      }
      var L = r.lines || {}, baseN = ((D().charmCounts || {})[size.id]) || 1;
      var rars = Array.isArray(rar) ? rar : [rar];
      rars = rars.filter(function (x) { return Math.min(baseN + (((L.bonus || {})[x]) | 0), ((L.cap || {})[size.id]) || (baseN + 2)) > 0; });
      rar = rars;
    }
    var T = r.tiers || {}, top = topTier(ilvl), ow = T.offsetWeights || [1], tiers = [];
    (Array.isArray(rar) ? rar : [rar]).forEach(function (rr) {
      var fo = (T.floorOffset || {})[rr]; if (fo == null) fo = ow.length - 1;
      var w = tierWeights(ow, fo, top), any = false;
      for (var k in w) if (Math.max(0, +w[k] || 0) > 0) { any = true; var t = Math.max(1, top - (+k)); if (tiers.indexOf(t) < 0) tiers.push(t); }
      if (!any && tiers.indexOf(Math.max(1, top)) < 0) tiers.push(Math.max(1, top));
    });
    tiers.sort(function (a, b) { return a - b; });
    function entry(a) {
      return { d: a, charm: true, variants: tiers.map(function (t) { return { tier: t, mods: scaleMods(a.mods || {}, (size.scale || 1) * (+((T.mul || {})[t]) || 1)) }; }) };
    }
    return { pool: pool.map(entry), blocked: blocked.map(entry) };
  }

  // roll(item, ilvl, rng, rank, wantRar): re-rolls a fresh random charm in place (rarity, lines, tiers). Returns the item.
  // rank is the monster rank (elite bonus on drop weights). wantRar, if it is a droppable rarity, is used instead of a weighted pick (Test Vendor).
  // v91e: picks (optional array of affix ids, testKit Quick build only) = those lines at the item level's top tier instead of random ones; the line count and numbers still come from the rarity, size and tier rules.
  function roll(it, ilvl, rng, rank, wantRar, picks) {
    var r = rcfg(); if (!r || !it || !it.charm) return it;
    rng = rng || Math.random; ilvl = Math.max(1, ilvl || it.ilvl || 1);
    var sizes = D().charmSizes || [], size = sizes.filter(function (x) { return x.id === it.charmSize; })[0] || sizes[0] || { id: "small", scale: 1 };
    // v94c N-CharmNoFocus (Scott t2042u): flat +Focus (mana) never rolls on new charms, same rule as the v94a retired gear affixes.
    var pool = basePool().filter(function (a) { return (!root.ABTree || !ABTree.itemModsEligible || ABTree.itemModsEligible(Object.assign({}, it, { ilvl: ilvl }), a.mods)); }); if (!pool.length) return it;
    var legal = dropRarities(), rar = (wantRar && legal.indexOf(wantRar) >= 0) ? wantRar : (pickW(rarityWeights(root.abPlayerDropCtx ? root.abPlayerDropCtx.gate : ilvl, rank), rng) || "magic");
    var L = r.lines || {}, base = ((D().charmCounts || {})[size.id]) || 1;
    var n = Math.min(base + (((L.bonus || {})[rar]) | 0), ((L.cap || {})[size.id]) || (base + 2));
    var T = r.tiers || {}, top = topTier(ilvl), ow = T.offsetWeights || [1], fo = (T.floorOffset || {})[rar];
    if (fo == null) fo = ow.length - 1;
    var used = {}, out = [], oldName = it.affixes && it.affixes[0] && it.affixes[0].name;
    for (var i = 0; i < n && pool.length; i++) {
      var fresh = pool.filter(function (a) { return !used[a.group || a.id]; }), src = fresh.length ? fresh : pool;
      var a = src[Math.floor(rng() * src.length) % src.length];
      if (picks && picks[i]) { var pk = src.filter(function (x) { return x.id === picks[i]; })[0]; if (pk) a = pk; }
      used[a.group || a.id] = 1; pool.splice(pool.indexOf(a), 1);
      var w = tierWeights(ow, fo, top);
      var off = picks ? 0 : +(pickW(w, rng) || 0), t = Math.max(1, top - off), mul = +((T.mul || {})[t]) || 1;
      out.push({ id: a.id, name: a.name, mods: scaleMods(a.mods || {}, (size.scale || 1) * mul), level: tierMinLevel(t), tier: t, charmRoll: 1 });
    }
    it.affixes = out; it.rarity = rar; it.tier = rar; it.ilvl = ilvl; it.charmVer = 2;
    if (out[0] && typeof it.name === "string") it.name = oldName && it.name.slice(-oldName.length) === oldName ? it.name.slice(0, it.name.length - oldName.length) + out[0].name : it.name;
    return it;
  }
  // TTPC-312 N-CharmPerStatForgeReroll (Scott t2086u): reroll ONE rolled line (index i) of a charm in place, gear-style Reforge.
  // Same pool, size scale and tier rules as roll(); the charm's rarity, item level, size and every other line stay as they are.
  // The new line never repeats the line it replaces, never uses an affix group or stat key already on the charm (other lines + fixed lines),
  // never rolls flat +Focus (mana), and never rolls a single-element % (Scott's elemental rule: only universal +% Elemental Damage).
  // Returns the new affix, or null when no legal line exists (the charm is left untouched).
  var ELEM_PCT = { fireDamagePercent: 1, coldDamagePercent: 1, lightningDamagePercent: 1, poisonDamagePercent: 1 };
  function statKeys(mods) { var o = []; for (var k in mods || {}) o.push(k); return o; }
  function linePool(it, i) {
    var r = rcfg(); if (!r || !it || !it.charm || !it.affixes || !it.affixes[i]) return null;
    var ilvl = Math.max(1, it.ilvl || 1), rar = it.tier || it.rarity || "magic";
    var sizes = D().charmSizes || [], size = sizes.filter(function (x) { return x.id === it.charmSize; })[0] || sizes[0] || { id: "small", scale: 1 };
    var usedG = {}, usedK = {}, cur = it.affixes[i];
    function mark(a) { if (!a) return; usedG[a.group || a.id] = 1; statKeys(a.mods).forEach(function (k) { usedK[k] = 1; }); }
    it.affixes.forEach(function (a, j) { if (j !== i) mark(a); });
    var defs = D().affixes || [];
    if (it.fixedMods) statKeys(it.fixedMods).forEach(function (k) { usedK[k] = 1; });
    var curDef = defs.filter(function (a) { return a && a.id === cur.id; })[0] || cur;
    var pool = defs.filter(function (a) {
      if (!a) return false;
      if (!(!root.ABTree || !ABTree.itemModsEligible || ABTree.itemModsEligible(it, a.mods))) return false;
      if (a.retired || (a.mods && a.mods.mana != null)) return false;
      if (a.id === cur.id) return false;
      if (usedG[a.group || a.id] && (a.group || a.id) !== (curDef.group || curDef.id)) return false;
      var ks = statKeys(a.mods);
      if (ks.some(function (k) { return ELEM_PCT[k]; })) return false;
      return !ks.some(function (k) { return usedK[k]; });
    });
    // a reroll always changes the stat: the replaced line's own stat keys are not rolled again
    pool = pool.filter(function (a) { return !statKeys(a.mods).some(function (k) { return statKeys(cur.mods).indexOf(k) >= 0; }); });
    return { pool: pool, size: size, ilvl: ilvl, rar: rar, r: r, cur: cur };
  }
  function rollLine(it, i, rng) {
    var lp = linePool(it, i); if (!lp || !lp.pool.length) return null;
    rng = rng || Math.random;
    var pool = lp.pool, size = lp.size, ilvl = lp.ilvl, rar = lp.rar, r = lp.r, cur = lp.cur;
    var a = pool[Math.floor(rng() * pool.length) % pool.length];
    var T = r.tiers || {}, top = topTier(ilvl), ow = T.offsetWeights || [1], fo = (T.floorOffset || {})[rar];
    if (fo == null) fo = ow.length - 1;
    var w = tierWeights(ow, fo, top);
    var off = +(pickW(w, rng) || 0), t = Math.max(1, top - off), mul = +((T.mul || {})[t]) || 1;
    var na = { id: a.id, name: a.name, mods: scaleMods(a.mods || {}, (size.scale || 1) * mul), level: tierMinLevel(t), tier: t, charmRoll: 1 };
    var oldName = cur.name;
    if (root.ABTree && ABTree.rerouteAffix) ABTree.rerouteAffix(it, na, rng);
    it.affixes[i] = na;
    if (i === 0 && oldName && typeof it.name === "string" && it.name.slice(-oldName.length) === oldName) it.name = it.name.slice(0, it.name.length - oldName.length) + na.name;
    return na;
  }
  function canRollLine(it, i) {
    if (!rcfg() || !it || !it.charm || !it.affixes || !it.affixes[i]) return false;
    var snap = JSON.stringify(it), copy = JSON.parse(snap), ok = !!rollLine(copy, i, function () { return 0; });
    return ok;
  }

  // v87g: the card's kind line names the charm's rarity ("Rare Charm"), text in data/charms.json text.cardKind
  function kindLine(it) {
    var id = (it && (it.tier || it.rarity)) || "magic", R = (D().rarityTable && D().rarityTable.ranks) || (D().rarity && D().rarity.ranks) || [], r = null;
    R.forEach(function (x) { if (x.id === id) r = x; });
    return String(T("cardKind") || "Charm").split("{rank}").join(r ? r.name : id.charAt(0).toUpperCase() + id.slice(1)).trim();
  }
  // Charms saved before v87g: keep the numbers, fix the label (their numbers are a T5 roll). Runs from ABLeData.fixItem.
  function fixLegacy(it) {
    if (!it || !it.charm || it.charmVer >= 2) return it;
    var r = rcfg(); if (!r) return it;
    var t = Math.min(((r.legacy || {}).tier) || 5, topTier(it.ilvl || 1));
    (it.affixes || []).forEach(function (a) { if (a && !a.charmRoll) a.tier = t; });
    it.charmVer = 2;
    return it;
  }

  root.ABCharms = {
    cfg: cfg, text: T, ensure: ensure, items: items, isCharm: isCharm, lockedCells: lockedCells, cellLocked: cellLocked, blockedHit: blockedHit,
    stuckItems: stuckItems, packCharms: packCharms, tip: tip, lockedHtml: lockedHtml, hint: hint, boardHtml: boardHtml, css: css, install: install,
    dropChance: dropChance, rarityWeights: rarityWeights, dropRarities: dropRarities, rarityMinIlvl: rarityMinIlvl, rarityName: rarityName, roll: roll, rollLine: rollLine, canRollLine: canRollLine, preview: charmPreview, fixLegacy: fixLegacy, topTier: topTier, kindLine: kindLine
  };
})(typeof window !== "undefined" ? window : globalThis);
