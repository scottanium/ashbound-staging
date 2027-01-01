/* le-ui (v85) step 18: loot filter for ground names. settings.leFilter = {on, rules:[{on, act, color, cond}]}, top rule
   wins. act: show (always name it) / hide (no name) / recolor (name in a colour) / big (larger name). cond (all set keys
   must match): rankMin, family ("unique"/"set"), slot, lvl [a,b] (item level), t6 (any affix T6+). Up to data max rules.
   Kept apart from settings.lootFilter, which is the game's own pick-up setting ("magic"/"all"). Data: data/lootfilter.json.
   Labels are working names for Koto's pass. index.html asks verdict() in Md (show/hide) and color()/big() when drawing. */
(function (root) {
  "use strict";
  var RANKS = ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"], cache = {}, rev = 0;
  function D() { return (root.ASHBOUND_DATA && root.ASHBOUND_DATA.lootFilter) || { max: 20, acts: [["show", "Show"], ["hide", "Hide"], ["recolor", "Recolor"], ["big", "Big name"]], colors: {} }; }
  function H() { return root.ABLeHost; }
  function st() { syncHero(); var h = H(); return h && h.o && h.o.settings; }
  /* ---- v94a: loot filter settings per character (Scott Dec 18 / Dec 21) --------------------------------------
     The loot filter keys used to live only in the account settings store (ashbound.settings), so every hero shared one filter.
     Now each hero carries player.lootPrefs = {v:1, ...loot keys}. state.settings stays the live working copy every reader uses:
     when the active hero changes (load, new hero, import, reload) its lootPrefs are copied into state.settings; afterwards any
     change to those keys in state.settings is copied back into the hero (saved with the hero). A hero without lootPrefs (old
     saves) takes the account settings once, so nobody loses their setup. SAVE_VERSION stays 9; account settings are never deleted. */
  var PKEYS = ["lootFilter", "lootLabels", "groundFilter", "groundMin", "groundCharms", "groundUniqueKind", "groundUniquesSets", "leFilter"];
  var boundP = null, boundSlot = null, lastSnap = null, migrated = false;
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function snapOf(s) { var o = { v: 1 }; PKEYS.forEach(function (k) { if (s[k] !== undefined) o[k] = clone(s[k]); }); return JSON.stringify(o); }
  var frozen = null;
  function validPrefs(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function baseline(s) {
    var o = JSON.parse(snapOf(s || frozen || {}));
    o.v = 2; o.fromAccount = true;
    return o;
  }
  function copyPrefs(lp) {
    var o = clone(lp); o.v = 2; delete o.fromAccount; return o;
  }
  function syncHero() {
    var S = root.ASHBOUND && ASHBOUND.state; if (!S || !S.settings || !S.player) return;
    if (S.mode === "title" || S.mode === "create") return;
    var p = S.player, s = S.settings;
    if (p !== boundP || S.slot !== boundSlot) {
      /* keep any last change made by the character being left */
      if (boundP && lastSnap != null) {
        var before = snapOf(s);
        if (before !== lastSnap) boundP.lootPrefs = copyPrefs(JSON.parse(before));
      }
      var first = !boundP;
      boundP = p; boundSlot = S.slot;
      var lp = p.lootPrefs;
      if (validPrefs(lp)) {
        PKEYS.forEach(function (k) { if (lp[k] !== undefined) s[k] = clone(lp[k]); else delete s[k]; });
        p.lootPrefs = copyPrefs(lp);
      } else {
        /* r452: every legacy character starts from the same snapshot taken before any character changed its filter */
        var source = (!first && createdPlayers.indexOf(p) >= 0) ? s : (frozen || s);
        p.lootPrefs = baseline(source);
        PKEYS.forEach(function (k) { if (p.lootPrefs[k] !== undefined) s[k] = clone(p.lootPrefs[k]); else delete s[k]; });
        p.lootPrefs = copyPrefs(p.lootPrefs);
        p.lootPrefs.fromAccount = true;
        migrated = true;
      }
      if (S.ui) { S.ui.leFEdit = null; S.ui.leFDraft = null; }
      lastSnap = snapOf(s); bump();
      if (migrated) { migrated = false; try { if (root.ASHBOUND && ASHBOUND.save) setTimeout(function () { try { ASHBOUND.save(); } catch (e) {} }, 0); } catch (e) {} }
      return;
    }
    var n = snapOf(s);
    if (n !== lastSnap || !validPrefs(p.lootPrefs)) { lastSnap = n; p.lootPrefs = copyPrefs(JSON.parse(n)); bump(); }
  }
  var createdPlayers = [];
  /* A new hero starts with an independent copy of the filter last used on this device. */
  function created(p) {
    if (!p) return;
    createdPlayers = [p];
    var h = H(), S = (root.ASHBOUND && ASHBOUND.state) || (h && h.o);
    if (S && S.settings) {
      /* called as the new hero is installed, before anything else syncs to it */
      if (boundP && boundP !== p && lastSnap != null) {
        var before = snapOf(S.settings);
        if (before !== lastSnap) boundP.lootPrefs = copyPrefs(JSON.parse(before));
      }
      p.lootPrefs = copyPrefs(JSON.parse(snapOf(S.settings)));
    }
  }
  function forSave(state) {
    var S = root.ASHBOUND && ASHBOUND.state;
    if (S && state === S) syncHero();
    else if (!S && state && state.player && state.settings && H() && H().o === state) {
      /* boot: ASHBOUND is assigned just after the first title load */
    }
  }
  var MIGKEY = "ashbound.lootfilter.migration.v2";
  function migrateAll(store, settings, keys) {
    if (!store) return;
    try {
      var raw = store.getItem(MIGKEY), m = raw ? JSON.parse(raw) : null;
      if (m && validPrefs(m.filter)) frozen = clone(m.filter);
      else {
        frozen = JSON.parse(snapOf(settings || {}));
        m = { v: 2, filter: clone(frozen), done: false };
        store.setItem(MIGKEY, JSON.stringify(m));
      }
    } catch (e) {
      try { console.warn("loot filter migration could not record its starting filter", e); } catch (_) {}
      if (!frozen) return;
    }
    if (root.ABSaveStore && ABSaveStore.waitingForLate && ABSaveStore.waitingForLate()) return;
    var failed = false;
    (keys || []).forEach(function (k) {
      try {
        var txt = store.getItem(k); if (!txt) return;
        var d = JSON.parse(txt);
        if (!d || !d.player || typeof d.player !== "object" || Array.isArray(d.player)) return;
        if (!(root.ABSave && root.ABSave.supported ? root.ABSave.supported(d.v) : d.v === 9)) return;
        var S = root.ASHBOUND && ASHBOUND.state;
        if (S && S.player && S.mode !== "title" && S.mode !== "create" && k === "ashbound.save." + S.slot) return;
        if (validPrefs(d.player.lootPrefs)) return;
        d.player.lootPrefs = baseline(frozen || settings);
        store.setItem(k, JSON.stringify(d)); /* savedAt is preserved, so the Continue order stays the same */
      } catch (e) {
        failed = true;
        try { console.warn("loot filter migration deferred for " + k, e); } catch (_) {}
      }
    });
    try {
      var cur = store.getItem(MIGKEY);
      var done = JSON.parse(cur || "null") || { v: 2, filter: clone(frozen) };
      done.done = !failed;
      if (cur !== JSON.stringify(done)) store.setItem(MIGKEY, JSON.stringify(done));
    } catch (e) {}
  }
  function heroPrefs() { syncHero(); var S = root.ASHBOUND && ASHBOUND.state; return S && S.player ? S.player.lootPrefs || null : null; }
  function cfg() { var s = st(); if (!s) return null; if (!s.leFilter || !Array.isArray(s.leFilter.rules)) s.leFilter = { on: true, rules: [] }; return s.leFilter; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function tierOf(a) { return root.ABLeData && ABLeData.tierOf ? ABLeData.tierOf(a) : (a && a.tier) || 0; }
  /* v88a (Scott): 'Ashen unique' is its own Kind. A rule saved from v88a on (rule.v >= 2) reads Kind 'Unique' as regular uniques only;
     older saved rules keep matching Ashen uniques as Unique (data/lootfilter.json ashenKind). */
  function isAshen(it) { return !!(it && (it.ashen || (root.ABAshen && ABAshen.isAshen && ABAshen.isAshen(it)))); }
  function uniqueDef(id) {
    var U = (root.ASHBOUND_DATA && ASHBOUND_DATA.uniques) || [], i;
    if (!id) return null;
    for (i = 0; i < U.length; i++) if (U[i] && U[i].id === id) return U[i];
    return null;
  }
  /* v88m: a T30+ per-class chase weapon is tagged classWeapon (or superUnique) on its unique definition. Documented in data/lootfilter.json classWeapon. */
  function isClassWeapon(it) {
    if (!it) return false;
    if (it.classWeapon || it.superUnique) return true;
    var def = uniqueDef(it.uniqueId || it.id);
    return !!(def && (def.classWeapon || def.superUnique));
  }
  function famOk(fam, it, v) {
    var ak = D().ashenKind || {}, nv = (v || 1) >= (ak.ruleV || 2);
    if (fam === "ashen") return isAshen(it);
    if (fam === "classWeapon") return isClassWeapon(it);
    if (fam === "unique") {
      if (!(it.rarity === "unique" || it.uniqueId)) return false;
      if (ak.enabled !== false && nv && isAshen(it)) return false;
      if (nv && isClassWeapon(it)) return false;
      return true;
    }
    return it.rarity === fam;
  }
  function match(c, it, v) {
    if (!it || !c) return false;
    if (c.rankMin && (RANKS.indexOf(it.tier) < RANKS.indexOf(c.rankMin))) return false;
    if (c.family && !famOk(c.family, it, v)) return false;
    if (c.slot && it.slot !== c.slot) return false;
    if (c.lvl && ((it.ilvl || 0) < (c.lvl[0] || 0) || (it.ilvl || 0) > (c.lvl[1] == null ? 1e9 : c.lvl[1]))) return false;
    if (c.t6 && !(it.affixes || []).some(function (a) { return tierOf(a) >= 6; })) return false;
    if (c.sock && !(it.socketMax > 0 && !it.runeword)) return false; // v84q: Sockets (empty-socket bases)
    return true;
  }
  function verdict(it) {
    var f = cfg(); if (!f || !f.on || !f.rules.length || !it || it.rarity === "gold") return null;
    var k = (it.uid || "") + "|" + rev, v = cache[k]; if (v !== undefined) return v;
    v = null;
    for (var i = 0; i < f.rules.length; i++) { var r = f.rules[i]; if (r && r.on !== false && match(r.cond || {}, it, r.v)) { v = r; break; } }
    cache[k] = v; return v;
  }
  function color(it) { var v = verdict(it); return v && v.act === "recolor" ? (D().colors || {})[v.color] || v.color || null : null; }
  function big(it) { var v = verdict(it); return !!(v && v.act === "big"); }
  function bump() { rev++; cache = {}; }
  // ---- sheet ------------------------------------------------------------------------------------------------
  function label(list, id) { var x = (list || []).find(function (o) { return o[0] === id; }); return x ? x[1] : id; }
  function summary(r) {
    var d = D(), c = r.cond || {}, bits = [];
    if (c.family) bits.push(label(d.families, c.family));
    if (c.rankMin) bits.push(label(d.ranks, c.rankMin) + "+");
    if (c.slot) bits.push(label(d.slots, c.slot));
    if (c.lvl) bits.push("Lv " + (c.lvl[0] || 0) + (c.lvl[1] == null ? "+" : "\u2013" + c.lvl[1]));
    if (c.t6) bits.push(d.t6Label || "Top tier (T6+)");
    if (c.sock) bits.push(d.sockLabel || "Sockets");
    return bits.length ? bits.join(" \u00b7 ") : (d.anyLabel || "Any item");
  }
  /* v94a: the ONE Menu entry for loot. Summary: what the ground shows + rule count. */
  function button() {
    var f = cfg(), G = root.ABGround, bits = [];
    try { if (G && G.minRank) { var r = G.minRank(); bits.push(r === (G.ladder()[0]) ? "all drops" : G.rankName(r) + " and up"); } } catch (e) {}
    var n = f && f.on ? f.rules.filter(function (r) { return r && r.on !== false; }).length : 0;
    if (n) bits.push(n + " " + (n === 1 ? "rule" : "rules"));
    return '<button class="btn ab-loot-menu" data-act="le-filter-open" data-loot-menu="1">' + esc(D().title || "Loot Filter") + (bits.length ? ": " + esc(bits.join(", ")) : "") + "</button>";
  }
  function namesMode() { var s = st() || {}; var v = s.lootLabels; return v === "always" || v === "tap" ? v : "rare"; }
  function namesRow() {
    var cur = namesMode(), opts = [["always", "Always"], ["rare", "Rares and up"], ["tap", "On tap"]];
    var ch = opts.map(function (o) { var on = o[0] === cur; return '<button type="button" class="le-fchip le-fnameschip' + (on ? " is-on" : "") + '" data-act="le-filter-names" data-val="' + o[0] + '" aria-pressed="' + on + '">' + o[1] + "</button>"; }).join("");
    return '<div class="le-fsub">Name labels</div><div class="le-frow le-fnames" data-loot-names="' + esc(cur) + '"><span class="le-flab">Names</span><div class="le-fchips">' + ch + "</div></div>" +
      '<p class="le-fnameshelp">' + esc(((D().shortHelp || {}).names) || "When a shown drop's name is written on the ground. Show / Hide rules above still win.") + "</p>";
  }
  function chips(key, list, cur, extra) {
    return list.map(function (o) { var on = cur === o[0]; return '<button type="button" class="le-fchip' + (on ? " is-on" : "") + '" data-act="le-filter-pick" data-key="' + key + '" data-val="' + esc(o[0]) + '" aria-pressed="' + on + '"' + (extra ? extra(o) : "") + ">" + esc(o[1]) + "</button>"; }).join("");
  }
  function editor(ui) {
    var d = D(), r = ui.leFDraft || { act: "show", cond: {} }, c = r.cond || {}, cols = d.colors || {};
    var row = function (lab, html) { return '<div class="le-frow"><span class="le-flab">' + esc(lab) + '</span><div class="le-fchips">' + html + "</div></div>"; };
    var lv = c.lvl || null;
    var h = row(d.actLabel || "Action", chips("act", d.acts, r.act));
    if (r.act === "recolor") h += row(d.colorLabel || "Color", Object.keys(cols).map(function (k) { var on = r.color === k; return '<button type="button" class="le-fsw' + (on ? " is-on" : "") + '" data-act="le-filter-pick" data-key="color" data-val="' + esc(k) + '" aria-label="' + esc(k) + '" style="background:' + esc(cols[k]) + '"></button>'; }).join(""));
    h += row(d.rankLabel || "Minimum rank", chips("rankMin", [["", "Any"]].concat(d.ranks || []), c.rankMin || ""));
    h += row(d.familyLabel || "Kind", chips("family", [["", "Any"]].concat(d.families || []), c.family || "") + '<span class="le-fgap"></span>' +
      '<button type="button" class="le-fchip' + (c.t6 ? " is-on" : "") + '" data-act="le-filter-pick" data-key="t6" data-val="1" aria-pressed="' + !!c.t6 + '">' + esc(d.t6Label || "Top tier (T6+)") + '</button>' +
      '<button type="button" class="le-fchip' + (c.sock ? " is-on" : "") + '" data-act="le-filter-pick" data-key="sock" data-val="1" aria-pressed="' + !!c.sock + '">' + esc(d.sockLabel || "Sockets") + '</button>' +
      '<span class="le-fgap"></span><span class="le-flv">' + esc(d.levelLabel || "Level") + ' <button type="button" class="le-fstep" data-act="le-filter-lv" data-d="-5" aria-label="Lower">\u2212</button><b>' + (lv ? (lv[0] || 0) + "+" : "Any") + '</b><button type="button" class="le-fstep" data-act="le-filter-lv" data-d="5" aria-label="Higher">+</button></span>');
    h += row(d.slotLabel || "Slot", chips("slot", [["", "Any"]].concat(d.slots || []), c.slot || ""));
    return '<div class="le-fsheet le-fedit" role="dialog" aria-label="' + esc(d.title || "Loot Filter") + '"><div class="le-fin"><div class="le-fhead"><b>' + esc(ui.leFEdit === "new" ? (d.addLabel || "New rule") : (d.editLabel || "Edit rule")) + "</b><span>" + esc(summary(r)) + "</span></div>" + h +
      '<div class="le-fbtns"><span class="le-fgap"></span><button type="button" class="btn slim le-btn" data-act="le-filter-cancel">Cancel</button><button type="button" class="btn slim primary le-btn" data-act="le-filter-save">Save</button></div></div></div>';
  }
  function sheet() {
    var h = H(); if (!h || !h.o || !h.o.ui || !h.o.ui.leFilter) return "";
    var ui = h.o.ui, f = cfg(), d = D(); if (ui.leFEdit) return editor(ui);
    var rows = f.rules.map(function (r, i) {
      var col = r.act === "recolor" ? (d.colors || {})[r.color] || "#fff" : "";
      return '<div class="le-frule' + (r.on === false ? " is-off" : "") + '" data-i="' + i + '">' +
        '<button type="button" class="le-fon" data-act="le-filter-toggle" data-i="' + i + '" aria-pressed="' + (r.on !== false) + '" aria-label="On">' + (r.on !== false ? "\u2713" : "") + "</button>" +
        '<span class="le-fact le-fact-' + esc(r.act) + '"' + (col ? ' style="color:' + esc(col) + '"' : "") + ">" + esc(label(d.acts, r.act)) + "</span>" +
        '<button type="button" class="le-fsum" data-act="le-filter-edit" data-i="' + i + '">' + esc(summary(r)) + "</button>" +
        '<button type="button" class="le-fmv" data-act="le-filter-move" data-i="' + i + '" data-d="-1" aria-label="Up"' + (i ? "" : " disabled") + ">\u25b2</button>" +
        '<button type="button" class="le-fmv" data-act="le-filter-move" data-i="' + i + '" data-d="1" aria-label="Down"' + (i < f.rules.length - 1 ? "" : " disabled") + ">\u25bc</button>" +
        '<button type="button" class="le-fdel" data-act="le-filter-del" data-i="' + i + '" aria-label="Delete">\u00d7</button></div>';
    }).join("");
    return '<div class="le-fsheet" role="dialog" aria-label="' + esc(d.title || "Loot Filter") + '"><div class="le-fin"><div class="le-fhead"><b>' + esc(d.title || "Loot Filter") + "</b><span>Saved for this character</span></div>" +
      '<div class="le-fsub">What shows on the ground</div>' + minRow() + usOnlyRow() + charmRow() + uniqueKindRow() + namesRow() +
      '<div class="le-fsub le-fruleshead"><span>Custom rules <i>(top rule wins)</i></span><button type="button" class="btn slim le-btn le-fmaster" data-act="le-filter-onoff" aria-pressed="' + !!f.on + '">Custom rules: ' + (f.on ? "on" : "off") + '</button></div>' +
      '<div class="le-frules' + (f.on ? "" : " is-off") + '">' + (rows || '<p class="le-fnone">' + esc(d.empty || "No rules yet.") + "</p>") + "</div>" +
      '<div class="le-fbtns"><span class="le-fgap"></span>' +
      (f.rules.length < (d.max || 20) ? '<button type="button" class="btn slim le-btn" data-act="le-filter-edit" data-i="new">' + esc(d.addLabel || "New rule") + "</button>" : "") +
      '<button type="button" class="btn slim primary le-btn" data-act="le-filter-close">Done</button></div></div></div>';
  }
  /* v93k: one short help line per row (Scott Dec 15). Text lives in data/lootfilter.json shortHelp; falls back to the old pickup.json rowHelp. */
  function shortHelp(k, old) { var t = (D().shortHelp || {})[k]; return t || old || ""; }
  // v87b TTPC-97: 'Show <rarity> and up' picker (data/pickup.json ground.min; state in settings via ABGround.setMin)
  function minRow() {
    var G = root.ABGround, m = G && G.minCfg && G.minCfg(); if (!m) return "";
    var cur = G.minRank(), R = (root.ASHBOUND_DATA && (ASHBOUND_DATA.rarityTable || ASHBOUND_DATA.rarity) || {}).ranks || [];
    var col = function (id) { var r = R.find(function (x) { return x.id === id; }); return r ? r.color : ""; };
    var ch = m.ladder.map(function (id) { var on = id === cur;
      return '<button type="button" class="le-fchip le-fminchip' + (on ? " is-on" : "") + '" data-act="le-filter-min" data-val="' + esc(id) + '" aria-pressed="' + on + '"' + (col(id) ? ' style="--rk:' + esc(col(id)) + '"' : "") + ">" + esc(G.rankName(id)) + "</button>"; }).join("");
    return '<div class="le-frow le-fmin" data-ground-min="' + esc(cur) + '" title="' + esc(m.rowHelp || "") + '"><span class="le-flab">' + esc(m.rowLabel || "Show") + '</span><div class="le-fchips">' + ch + '<span class="le-fminafter">' + esc(m.rowAfter || "and up") + "</span></div></div>" +
      '<p class="le-fminhelp">' + esc(shortHelp("min", m.rowHelp)) + "</p>";
  }
  // v87d (Scott t837u): 'Charms [Show all] [Rare+] .. [Hide all]' picker (data/pickup.json ground.charms; state in settings via ABGround.setCharms)
  function charmRow() {
    var G = root.ABGround, k = G && G.charmCfg && G.charmCfg(); if (!k) return "";
    var cur = G.charmMode(), R = (root.ASHBOUND_DATA && (ASHBOUND_DATA.rarityTable || ASHBOUND_DATA.rarity) || {}).ranks || [];
    var col = function (id) { var r = R.find(function (x) { return x.id === id; }); return r ? r.color : ""; };
    var ch = G.charmOpts().map(function (id) { var on = id === cur, c = col(id);
      return '<button type="button" class="le-fchip le-fcharmchip' + (on ? " is-on" : "") + '" data-act="le-filter-charms" data-val="' + esc(id) + '" aria-pressed="' + on + '"' + (c ? ' style="--rk:' + esc(c) + '"' : "") + ">" + esc(G.charmLabel(id)) + "</button>"; }).join("");
    return '<div class="le-frow le-fcharms" data-ground-charms="' + esc(cur) + '" title="' + esc(k.rowHelp || "") + '"><span class="le-flab">' + esc(k.rowLabel || "Charms") + '</span><div class="le-fchips">' + ch + "</div></div>" +
      '<p class="le-fcharmhelp">' + esc(shortHelp("charms", k.rowHelp)) + "</p>";
  }
  // r468 (Scott t2598u): 'Show [Everything] [Uniques & Sets only]' (data/pickup.json ground.uniquesSetsOnly)
  function usOnlyRow() {
    var G = root.ABGround, k = G && G.usOnlyCfg && G.usOnlyCfg(); if (!k) return "";
    var cur = G.uniquesSetsOnly() ? "only" : "all";
    var opts = [["all", k.allLabel || "Everything"], ["only", k.onlyLabel || "Uniques & Sets only"]];
    var ch = opts.map(function (o) { var on = o[0] === cur; return '<button type="button" class="le-fchip le-fuschip' + (on ? " is-on" : "") + '" data-act="le-filter-usonly" data-val="' + o[0] + '" aria-pressed="' + on + '">' + esc(o[1]) + "</button>"; }).join("");
    return '<div class="le-frow le-fusonly" data-ground-usonly="' + cur + '" title="' + esc(k.rowHelp || "") + '"><span class="le-flab">' + esc(k.rowLabel || "Show") + '</span><div class="le-fchips">' + ch + "</div></div>" +
      '<p class="le-fushelp">' + esc(k.rowHelp || "") + "</p>";
  }
  // v88m: 'Uniques [Show all] [Ashen only] [Class weapons only]' (data/pickup.json ground.uniqueKind)
  function uniqueKindRow() {
    var G = root.ABGround, k = G && G.uniqueKindCfg && G.uniqueKindCfg(); if (!k) return "";
    var cur = G.uniqueKindMode();
    var ch = G.uniqueKindOpts().map(function (id) { var on = id === cur;
      return '<button type="button" class="le-fchip le-fukchip' + (on ? " is-on" : "") + '" data-act="le-filter-uniquekind" data-val="' + esc(id) + '" aria-pressed="' + on + '">' + esc(G.uniqueKindLabel(id)) + "</button>"; }).join("");
    return '<div class="le-frow le-funiques" data-ground-uniquekind="' + esc(cur) + '" title="' + esc(k.rowHelp || "") + '"><span class="le-flab">' + esc(k.rowLabel || "Uniques") + '</span><div class="le-fchips">' + ch + "</div></div>" +
      '<p class="le-fukhelp">' + esc(shortHelp("uniques", k.rowHelp)) + "</p>";
  }
  function saveSettings(h) { bump(); try { h.o.ui.rev = (h.o.ui.rev || 0) + 1; } catch (e) {} return { save: false, le: "filter", settings: true }; }
  function install() {
    if (!root.ABLeGame || ABLeGame.ACTS["le-filter-open"]) return;
    var A = function (n, f) { ABLeGame.ACTS[n] = f; };
    A("le-filter-open", function (h) { cfg(); h.o.ui.leFilter = true; h.o.ui.leFEdit = null; return { save: false }; });
    A("le-filter-min", function (h, d) { var G = root.ABGround; var r = G && G.setMin ? G.setMin(d.val, h.o.settings) : null; if (!r) return { save: false }; persist(h); var o = saveSettings(h); o.toast = r.toast; return o; });
    A("le-filter-charms", function (h, d) { var G = root.ABGround; var r = G && G.setCharms ? G.setCharms(d.val, h.o.settings) : null; if (!r) return { save: false }; persist(h); var o = saveSettings(h); o.toast = r.toast; return o; });
    A("le-filter-usonly", function (h, d) { var G = root.ABGround; var r = G && G.setUniquesSetsOnly ? G.setUniquesSetsOnly(d.val === "only", h.o.settings) : null; if (!r) return { save: false }; persist(h); var o = saveSettings(h); o.toast = r.toast; return o; });
    A("le-filter-uniquekind", function (h, d) { var G = root.ABGround; var r = G && G.setUniqueKind ? G.setUniqueKind(d.val, h.o.settings) : null; if (!r) return { save: false }; persist(h); var o = saveSettings(h); o.toast = r.toast; return o; });
    A("le-filter-names", function (h, d) { if (d.val === "always" || d.val === "rare" || d.val === "tap") h.o.settings.lootLabels = d.val; persist(h); return saveSettings(h); });
    A("le-filter-close", function (h) { h.o.ui.leFilter = false; h.o.ui.leFEdit = null; persist(h); return { save: false }; });
    A("le-filter-onoff", function (h) { var f = cfg(); f.on = !f.on; persist(h); return saveSettings(h); });
    A("le-filter-toggle", function (h, d) { var r = cfg().rules[+d.i]; if (r) { r.on = r.on === false; persist(h); } return saveSettings(h); });
    A("le-filter-del", function (h, d) { cfg().rules.splice(+d.i, 1); persist(h); return saveSettings(h); });
    A("le-filter-move", function (h, d) { var R = cfg().rules, i = +d.i, j = i + (+d.d); if (R[i] && j >= 0 && j < R.length) { var t = R[i]; R[i] = R[j]; R[j] = t; persist(h); } return saveSettings(h); });
    A("le-filter-edit", function (h, d) {
      var f = cfg(); if (d.i === "new") { if (f.rules.length >= (D().max || 20)) return { toast: "That's the most rules.", kind: "bad", save: false }; h.o.ui.leFEdit = "new"; h.o.ui.leFDraft = { on: true, act: "show", cond: {} }; }
      else { var r = f.rules[+d.i]; if (!r) return { save: false }; h.o.ui.leFEdit = String(+d.i); h.o.ui.leFDraft = JSON.parse(JSON.stringify(r)); h.o.ui.leFDraft.cond = h.o.ui.leFDraft.cond || {}; }
      return { save: false };
    });
    A("le-filter-cancel", function (h) { h.o.ui.leFEdit = null; h.o.ui.leFDraft = null; return { save: false }; });
    A("le-filter-pick", function (h, d) {
      var r = h.o.ui.leFDraft; if (!r) return { save: false }; var c = r.cond || (r.cond = {}), dd = D();
      if (d.key === "act") { if ((dd.acts || []).some(function (a) { return a[0] === d.val; })) { r.act = d.val; if (r.act === "recolor" && !r.color) r.color = Object.keys(dd.colors || {})[0]; } }
      else if (d.key === "color") { if ((dd.colors || {})[d.val]) r.color = d.val; }
      else if (d.key === "t6") { if (c.t6) delete c.t6; else c.t6 = true; }
      else if (d.key === "sock") { if (c.sock) delete c.sock; else c.sock = true; }
      else if (d.key === "rankMin" || d.key === "family" || d.key === "slot") { if (d.val) c[d.key] = d.val; else delete c[d.key]; }
      return { save: false };
    });
    A("le-filter-lv", function (h, d) {
      var r = h.o.ui.leFDraft; if (!r) return { save: false }; var c = r.cond || (r.cond = {}), a = (c.lvl ? c.lvl[0] : 0) + (+d.d);
      if (a <= 0) delete c.lvl; else c.lvl = [Math.min(a, 100), null];
      return { save: false };
    });
    A("le-filter-save", function (h) {
      var r = h.o.ui.leFDraft, f = cfg(); if (!r) return { save: false };
      var clean = { on: r.on !== false, act: r.act, cond: r.cond || {}, v: (D().ashenKind || {}).ruleV || 2 }; if (r.act === "recolor") clean.color = r.color;
      if (h.o.ui.leFEdit === "new") f.rules.push(clean); else f.rules[+h.o.ui.leFEdit] = clean;
      f.rules = f.rules.slice(0, D().max || 20); h.o.ui.leFEdit = null; h.o.ui.leFDraft = null; persist(h);
      return saveSettings(h);
    });
  }
  // settings live in their own store (the game's xe()); host exposes it as saveSettings when present
  function persist(h) { bump(); try { if (boundP && H() && H().o.player === boundP && H().o.slot === boundSlot) syncHero(); } catch (e) {} try { if (h.xe) h.xe(h.o.settings); } catch (e) {} try { syncHero(); if (h.ne && h.o && h.o.player && h.o.slot != null) h.ne(); } catch (e) {} }
  function css() {
    if (!root.document || root.document.getElementById("ab-lefilter-style")) return;
    var s = root.document.createElement("style"); s.id = "ab-lefilter-style";
    s.textContent = [
      ".le-fsheet{position:absolute;z-index:40;inset:var(--le-ftop,max(6px,var(--safe-t,0px))) max(6px,var(--safe-r,0px)) max(6px,var(--safe-b,0px)) max(6px,var(--safe-l,0px));display:flex;background:linear-gradient(180deg,#1a130e,#0e0a08);border:1px solid var(--line,#c8a46a);border-radius:8px;box-shadow:0 8px 30px rgba(0,0,0,.7)}",
      ".le-fin{display:flex;flex-direction:column;gap:5px;padding:8px 10px;width:100%;min-width:0;min-height:0;overflow-x:hidden;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y}",
      ".le-fin>*{flex-shrink:0}",
      ".le-fhead{display:flex;align-items:baseline;gap:10px;font-size:11px;opacity:.95}.le-fhead b{font-size:14px;color:#ffe2a8;white-space:nowrap}.le-fhead span{opacity:.75;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      "/* v94a: the rules list used to be flex:1 1 auto;min-height:0 inside the scrolling sheet, so it collapsed to 0px and the rules could not be seen or tapped */" +
      ".le-frules{display:flex;flex-direction:column;gap:3px;flex:0 0 auto;min-height:0;overflow:visible}",
      ".le-frule{display:flex;align-items:center;gap:5px;min-height:38px;padding:0 4px;border:1px solid var(--line-dim,#5a4630);border-radius:5px;background:rgba(0,0,0,.3)}",
      ".le-frule.is-off{opacity:.5}",
      ".le-fon,.le-fmv,.le-fdel{flex:0 0 auto;width:36px;height:34px;border:1px solid var(--line-dim,#5a4630);border-radius:4px;background:rgba(0,0,0,.35);color:#ffe2a8;font-size:13px}",
      ".le-fmv[disabled]{opacity:.3}",
      ".le-fact{flex:0 0 74px;font-size:12px;font-weight:700;color:#e8d6b0}.le-fact-hide{color:#9a8f80}.le-fact-big{font-size:14px}",
      ".le-fsum{flex:1 1 auto;min-width:0;min-height:34px;text-align:left;padding:0 8px;border:0;background:none;color:inherit;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".le-fnone{opacity:.7;font-size:12px;margin:8px 0}",
      ".le-fbtns{display:flex;align-items:center;gap:8px}.le-fbtns .btn{min-height:44px}",
      ".le-fgap{flex:1 1 auto}",
      ".le-fedit .le-fbtns{margin-top:auto}",
      "body:has(.le-fsheet) #btn-mute{z-index:1 !important}",
      ".le-frow{display:flex;align-items:center;gap:6px;min-height:34px}",
      ".le-flab{flex:0 0 78px;font-size:11px;opacity:.8}",
      ".le-fchips{display:flex;flex-wrap:wrap;gap:3px;align-items:center;min-width:0;flex:1}",
      ".le-fchip{min-height:32px;padding:0 8px;border:1px solid var(--line-dim,#5a4630);border-radius:16px;background:rgba(0,0,0,.3);color:inherit;font-size:11px}",
      ".le-fchip.is-on{border-color:#ffd38a;background:rgba(255,190,90,.2);color:#ffe2a8}",
      ".le-fsw{width:30px;height:30px;border:1px solid #000;border-radius:4px}.le-fsw.is-on{box-shadow:0 0 0 2px #ffd38a}",
      ".le-flv{display:inline-flex;align-items:center;gap:4px;font-size:11px}.le-flv b{min-width:30px;text-align:center;color:#ffe2a8}",
      ".le-fmin{border-bottom:1px solid var(--line-dim,#5a4630);padding-bottom:3px}.le-fminchip{color:var(--rk,inherit)}.le-fminchip.is-on{color:var(--rk,#ffe2a8);border-color:var(--rk,#ffd38a);box-shadow:inset 0 0 0 1px var(--rk,#ffd38a)}.le-fminafter{font-size:11px;opacity:.8;margin-left:4px}",
      ".le-fminhelp{margin:0;font-size:10.5px;opacity:.7;line-height:1.2}",
      ".le-fcharms{border-bottom:1px solid var(--line-dim,#5a4630);padding-bottom:3px}.le-fcharmchip{color:var(--rk,inherit)}.le-fcharmchip.is-on{color:var(--rk,#ffe2a8);border-color:var(--rk,#ffd38a);box-shadow:inset 0 0 0 1px var(--rk,#ffd38a)}",
      ".le-fcharmhelp{margin:0;font-size:10.5px;opacity:.7;line-height:1.2}",
      ".le-funiques{border-bottom:1px solid var(--line-dim,#5a4630);padding-bottom:3px}.le-fukchip.is-on{color:#ffe2a8;border-color:#ffd38a;box-shadow:inset 0 0 0 1px #ffd38a}",
      ".le-fukhelp{margin:0;font-size:10.5px;opacity:.7;line-height:1.2}",
      ".le-fsub{font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:#e8c890;opacity:.9;margin-top:3px;border-top:1px solid var(--line-dim,#5a4630);padding-top:4px}",
      ".le-fruleshead{display:flex;align-items:center;justify-content:space-between;gap:8px}.le-fruleshead i{font-style:normal;text-transform:none;letter-spacing:0;opacity:.75}.le-fruleshead .btn{min-height:34px;padding:0 10px;font-size:12px}",
      ".le-frules.is-off{opacity:.5}",
      ".le-fnameshelp{margin:0;font-size:10.5px;opacity:.7;line-height:1.2}",
      ".le-fstep{width:32px;height:32px;border:1px solid var(--line-dim,#5a4630);border-radius:4px;background:rgba(0,0,0,.35);color:inherit;font-size:15px}"
    ].join("");
    (root.document.head || root.document.documentElement).appendChild(s);
  }
  if (root.document) { if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", css); else css(); }
  install();
  if (root.document) { if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", closeWithMenu); else closeWithMenu(); }
  /* v93k (Scott Dec 15): closing the Menu while the Loot Filter is open left ui.leFilter set, so reopening the Menu
     showed the filter again on top of it, and the sheet covered the menu X. The filter now closes with the Menu on every
     close path (X, Resume, Esc, back gesture, leaving). Settings themselves stay saved. */
  function closeWithMenu() {
    var d = root.document; if (!d || !root.MutationObserver) return;
    var panel = d.getElementById("panel"); if (!panel) { setTimeout(closeWithMenu, 50); return; } /* v93k: this script runs in <head>, before #panel exists and while readyState is still "loading" */
    var wasOpen = false;
    var check = function () {
      var h = H(), ui = h && h.o && h.o.ui; if (!ui) return;
      var open = ui.panel === "menu" && !panel.classList.contains("hidden");
      if (wasOpen && !open && (ui.leFilter || ui.leFEdit)) {
        ui.leFilter = false; ui.leFEdit = null; ui.leFDraft = null;
      }
      wasOpen = open;
      placeBelowHead(panel);
    };
    new MutationObserver(check).observe(panel, { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
    d.addEventListener("click", function () { setTimeout(check, 0); }, true);
    root.addEventListener("popstate", function () { setTimeout(check, 0); });
    root.addEventListener("resize", function () { setTimeout(check, 0); });
    check();
  }
  /* sheet top = bottom of the panel header (relative to the panel padding box) + 4px, so the menu X stays tappable */
  function placeBelowHead(panel) {
    try {
      if (!panel.querySelector(".le-fsheet")) return;
      var head = panel.querySelector(".panel-head"); if (!head) return;
      var pr = panel.getBoundingClientRect(), hr = head.getBoundingClientRect();
      var top = Math.round(hr.bottom - pr.top - (panel.clientTop || 0) + 4);
      if (top > 0 && panel.style.getPropertyValue("--le-ftop") !== top + "px") panel.style.setProperty("--le-ftop", top + "px");
    } catch (e) {}
  }
  /* hide rule on Kind Unique / Ashen also keeps the drop out of Pick up / E / taps (js/ab-ground.js hidden) */
  /* v94a: a matching Hide rule hides the drop itself (any condition), not only Unique / Ashen / Class weapon kinds */
  function ruleHides(it) { if (!it || it.rarity === "gold") return false; var v = verdict(it); return !!(v && v.act === "hide"); }
  function kindHides(it) { var ak = D().ashenKind || {}; if (ak.hideHidesDrop === false) return false; var v = verdict(it); return !!(v && v.act === "hide" && v.cond && (v.cond.family === "ashen" || v.cond.family === "unique" || v.cond.family === "classWeapon")); }
  root.ABLeFilter = { migrateAll: migrateAll, forSave: forSave, created: created, ruleHides: ruleHides, syncHero: syncHero, heroPrefs: heroPrefs, kindHides: kindHides, isAshen: isAshen, isClassWeapon: isClassWeapon, verdict: verdict, color: color, big: big, match: match, bump: bump, button: button, sheet: sheet, summary: summary, install: install };
})(typeof window !== "undefined" ? window : globalThis);
