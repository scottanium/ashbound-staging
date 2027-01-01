/* v93j (Scott pt1703u / pt1704u): gem and rune item boxes say what they are and what they do; the roll-range
   button next to X and the Keep lock checkbox are labelled.
   Data: data/gemcard.json (fetched here, so js/ab-data.js is untouched).
   - Gem box: kind line "Gem" (was "Gem Gem"), no "Item level 1" (gems have no item level and no tiers in the data),
     one line per socket slot type with the value the gem gives there at item level 14 and below (the same base numbers the
     socket code applies before level scaling), a note that higher item levels raise them, and the Cube uses.
   - Rune box: "Rune · Tier N" kept, Elder named, no "Item level" (it was just tier x 2), runeword list headed with the order
     rule and each word's stats, Cube upgrade line, small tier tag on the header icon.
   - Roll-range button (v90d, shows/hides grey unique roll ranges): painted icon + tiny "Rolls" label; hidden on items
     that have no roll ranges (gems, runes, normal items...).
   - Keep lock checkbox: "Lock" / "Locked" label under it on every item box.
   No stat, damage or save change. */
(function (root) {
  "use strict";
  var C = null, pend = 0, ready = false;
  function D() { return root.ASHBOUND_DATA || {}; }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function fill(s, o) { return String(s == null ? "" : s).replace(/\{(\w+)\}/g, function (m, k) { return o && o[k] != null ? o[k] : m; }); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function plain(x) { x = String(x == null ? "" : x); if (x.indexOf("<") < 0) return x.trim(); var d = document.createElement("div"); d.innerHTML = x; return (d.textContent || "").replace(/\s+/g, " ").trim(); }
  var NOTES = [];
  function lines(m) {
    try {
      if (!root.abModLines || !m) return [];
      return root.abModLines(m).map(function (x) {
        var t = plain(x);
        var mm = /\(([^)]*capped[^)]*)\)/i.exec(t); if (mm && NOTES.indexOf(mm[1]) < 0) NOTES.push(mm[1]);
        return t.replace(/\s*\([^)]*capped[^)]*\)/i, "").trim();
      }).filter(Boolean);
    } catch (e) { return []; }
  }
  function noteLines() { var o = NOTES.map(function (n) { return '<div class="gc-note">' + esc(n.charAt(0).toUpperCase() + n.slice(1)) + ".</div>"; }); NOTES = []; return o.join(""); }

  /* ---------- items ---------- */
  function findUid(uid) {
    var s = S(), p = s && s.player; if (!p || !uid) return null;
    var eq = p.equipment || {}, k;
    for (k in eq) if (eq[k] && eq[k].uid === uid) return eq[k];
    var grids = [p.inventory, p.stash, p.shared, p.cube].concat((p.stashTabs || []), (p.sharedTabs || []));
    try { if (root.ABLeData && ABLeData.tabs) grids = grids.concat(ABLeData.tabs(p) || []); } catch (e) {}
    for (var i = 0; i < grids.length; i++) { var g = grids[i]; var f = g && (g.items || []).find(function (x) { return x && x.uid === uid; }); if (f) return f; }
    if (p.charms && p.charms.items) { f = p.charms.items.find(function (x) { return x && x.uid === uid; }); if (f) return f; }
    if (root.ABSocket && ABSocket.locate) { try { var l = ABSocket.locate(uid); if (l && l.item) return l.item; } catch (e) {} }
    return null;
  }
  function boxItem(box) {
    var s = S(); if (!s || !s.ui) return null;
    var u = box.querySelector("[data-uid]"); var uid = u && u.getAttribute("data-uid");
    if (!uid && box.id !== "detail-compare" && s.ui.selected) uid = s.ui.selected.uid;
    return uid ? findUid(uid) : null;
  }

  /* ---------- gem / rune text ---------- */
  function gemDef(it) { return (D().shards || []).find(function (g) { return g.id === it.gemId; }) || null; }
  function runeDef(it) { return (D().runes || []).find(function (r) { return r.id === it.runeId; }) || null; }
  function slotName(s) { var o = ((C || {}).rune || {}).slotNames || {}; if (o[s]) return o[s]; var n = (D().slotNames || {})[s] || s; return n.charAt(0).toUpperCase() + n.slice(1); }
  function socketSlots() {
    var set = {}; (D().itemBases || []).forEach(function (b) { if (b.maxSockets > 0) set[b.slot] = 1; }); return set;
  }
  function anchorIlvl() { var lp = (D().power || {}).levelPower || {}; return lp.anchorIlvl || 14; }
  function gemHtml(it) {
    var g = gemDef(it), t = C.gem || {}; if (!g) return "";
    var m = g.modsBySlot || {}, canSock = socketSlots(), h = [], req = g.reqLevel || it.reqLevel || 1;
    h.push('<div class="gc-head">' + esc(fill(t.socketHead || "Socket (Requires level {lvl}) to gain:", { lvl: req })) + "</div>");
    (t.slots || []).forEach(function (row) {
      var mods = row.slot === "default" ? m["default"] : (m[row.slot] || m["default"]);
      if (!mods) return;
      var label = row.label || row.slot;
      if (row.merge) {
        var names = row.merge.filter(function (s) { return canSock[s]; }).map(slotName);
        if (!names.length) return;
        label = fill(label, { slots: names.length > 1 ? names.slice(0, -1).join(", ") + " or " + names[names.length - 1] : names[0] });
      } else if (!canSock[row.slot]) return;
      var ls = lines(mods); if (!ls.length) return;
      ls.forEach(function (line, li) {
        h.push('<div class="gc-row"><span class="gc-slot">' + (li ? "" : esc(label)) + '</span><span class="gc-val">' + esc(line) + "</span></div>");
      });
    });
    h.push(noteLines());
    if (t.scaleNote) h.push('<div class="gc-note">' + esc(fill(t.scaleNote, { lvl: anchorIlvl() })) + "</div>");
    var nextGem = g.upgradeTo ? (D().shards || []).find(function (x) { return x.id === g.upgradeTo; }) : null;
    if (t.upgrade && nextGem) h.push('<div class="gc-note gc-cube">' + esc(fill(t.upgrade, { name: g.name, next: nextGem.name, gold: g.upgradeGold || 0 })) + "</div>");
    else if (t.upgradeTop && !g.upgradeTo) h.push('<div class="gc-note gc-cube">' + esc(t.upgradeTop) + "</div>");
    if (t.cubeNote) {
      var mote = (D().materials || {})[g.family || g.id], gold = 40;
      try { var rc = ((D().socketing || {}).text || {}).recipes || []; rc.forEach(function (r) { var mm = /(\d+) gold/.exec(r.text || ""); if (r.id === "press_mote" && mm) gold = +mm[1]; }); } catch (e) {}
      h.push('<div class="gc-note gc-cube">' + esc(fill(t.cubeNote, { gold: gold, mote: mote ? mote.name : (t.moteFallback || "charm") })) + "</div>");
    }
    return '<div class="gc-body gc-gem" data-gc="gem">' + h.join("") + "</div>";
  }
  function wordMods(w) {
    var ls = lines(w.mods || {});
    var sk = (w.mods || {}).skills; if (sk) { /* skill lines are part of abModLines when supported */ }
    return ls.join(", ");
  }
  function runeHtml(it) {
    var r = runeDef(it) || it, t = C.rune || {}, h = [];
    var words = (D().runewords || []).filter(function (w) { return (w.runes || []).indexOf(r.id) >= 0; });
    var mods = r.mods || it.mods, ls = lines(mods);
    var L = ((D().ui || {}).runeTips || {}).labels || {};
    var req = r.reqLevel || it.reqLevel || 1;
    /* v94b: one stat per line (Scott Dec 18 item box rule) */
    h.push('<div class="gc-row gc-rune-req"><span class="gc-slot">' + esc(fill(t.reqLine || "Requires level {lvl}", { lvl: req })) + '</span><span class="gc-val">' + esc(ls[0] || "") + "</span></div>");
    ls.slice(1).forEach(function (x) { h.push('<div class="gc-row gc-rune-req"><span class="gc-slot"></span><span class="gc-val">' + esc(x) + "</span></div>"); });
    if (words.length) {
      h.push('<div class="gc-head">' + esc(t.wordsHead || "Runewords:") + "</div>");
      words.forEach(function (w) {
        var order = fill(t.wordLine || "{runes} · {slots}", { runes: w.runes.map(function (x) { var d = (D().runes || []).find(function (q) { return q.id === x; }); return d ? d.name : x; }).join(" + "),
          slots: w.slots.map(slotName).join(" or ") });
        var gm = wordMods(w);
        h.push('<div class="gc-word"><strong class="rar-runeword">' + esc(w.name) + '</strong> <span class="gc-order">' + esc(order) + "</span>" +
          (gm ? ' <span class="gc-gives">' + lines((w.mods || {})).map(function (line, li) { return '<span style="display:block">' + esc(li ? line : fill(t.gives || "gives {mods}", { mods: line })) + "</span>"; }).join("") + "</span>" : "") + "</div>");
      });
    }
    h.push(noteLines());
    if (!words.length) h.push('<div class="gc-note">' + esc(L.none || "Not part of a runeword yet.") + "</div>");
    var all = D().runes || [], i = all.findIndex(function (x) { return x.id === r.id; });
    var nx = "upgradeTo" in r ? (r.upgradeTo ? all.find(function (x) { return x.id === r.upgradeTo; }) : null) : (i >= 0 && i < all.length - 1 ? all[i + 1] : null); /* v94b: explicit Cube step */
    if (t.upgrade && nx) h.push('<div class="gc-note gc-cube">' + esc(fill(t.upgrade, { name: r.name, next: nx.name })) + "</div>");
    else if (t.upgradeTop) h.push('<div class="gc-note gc-cube">' + esc(t.upgradeTop) + "</div>");
    return '<div class="gc-body gc-rune" data-gc="rune">' + h.join("") + "</div>";
  }
  function decorateFill(box, it) {
    var head = box.querySelector(".detail-head"); if (!head) return;
    var kind = head.querySelector(".le-kind");
    if (it.rarity === "gem") {
      var g = gemDef(it) || it, gt = g.tier || it.tier || 1, gtn = g.tierName || it.tierName || "Shard", gcCfg = C.gem || {};
      var want = fill(gcCfg.kind || "Gem · {tierName} · T{tier}", { tier: gt, tierName: gtn });
      if (kind && kind.textContent !== want) kind.textContent = want;
      var gico = head.querySelector(".detail-ico");
      if (gico && gcCfg.thumbTier && !gico.querySelector(".gc-tier")) {
        gico.classList.add("gc-ico");
        var gb = document.createElement("span"); gb.className = "gc-tier"; gb.textContent = fill(gcCfg.thumbTier, { tier: gt }); gico.appendChild(gb);
      }
    } else {
      var r = runeDef(it) || it, tier = it.tier || r.tier || 1, t = C.rune || {};
      var band = root.ABRunes && ABRunes.runeBand ? ABRunes.runeBand(r) : (r.elder || tier >= 9 ? "High · Elder" : tier >= 5 ? "Mid" : "Low");
      var wk = fill(r.elder ? (t.kindElder || "Rune · {band} · T{tier}") : (t.kind || "Rune · {band} · T{tier}"), { tier: tier, band: band });
      if (kind && kind.textContent !== wk) kind.textContent = wk;
      var ico = head.querySelector(".detail-ico");
      if (ico && t.thumbTier && !ico.querySelector(".gc-tier")) {
        ico.classList.add("gc-ico");
        var b = document.createElement("span"); b.className = "gc-tier"; b.textContent = fill(t.thumbTier, { tier: tier }); ico.appendChild(b);
      }
    }
    var il = head.querySelector(".le-ilvl");
    if (il) { var sp = [].slice.call(il.querySelectorAll("span.small")).find(function (x) { return /^Item level/.test(x.textContent.trim()); }); if (sp && !sp.classList.contains("gc-hide")) sp.classList.add("gc-hide"); }
    var scroll = box.querySelector(".detail-scroll");
    if (scroll) {
      [].slice.call(scroll.querySelectorAll(".compare, .compare-dual, .compare-head")).forEach(function (c) { if (!c.classList.contains("gc-hide")) c.classList.add("gc-hide"); });
    }
    if (scroll && !scroll.querySelector("[data-gc]")) {
      var html = it.rarity === "gem" ? gemHtml(it) : runeHtml(it);
      if (html) {
        if (it.rarity === "rune") scroll.innerHTML = ""; /* replace the old rune tip (same effect line, new layout) */
        scroll.insertAdjacentHTML("beforeend", html);
        refit(box);
      }
    }
  }
  function refit(box) {
    try { if (root.ABItemBox && ABItemBox.fitActive) ABItemBox.fitActive(); } catch (e) {}
    try { if (root.ABItemBox && ABItemBox.layout) ABItemBox.layout(); } catch (e) {}
  }

  /* ---------- roll-range button ---------- */
  var BRACKETS = '<svg class="gc-rb-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H5v16h4M15 4h4v16h-4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 9h2M11 12h2M11 15h2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  function hasRanges(it) {
    if (!it || !it.uniqueId || !root.ABURoll || !ABURoll.defOf) return false;
    try { var d = ABURoll.defOf(it); return !!(d && d.ranges && Object.keys(d.ranges).length); } catch (e) { return false; }
  }
  function rangesBtn(box, it) {
    var b = box.querySelector(".ib-ranges"), rc = C.ranges || {}; if (!b || rc.enabled === false) return;
    var show = rc.onlyWithRanges === false || hasRanges(it);
    b.classList.toggle("gc-hide", !show);
    if (!show || b.getAttribute("data-gc") === "1") return;
    b.setAttribute("data-gc", "1");
    var on = b.classList.contains("is-on");
    b.classList.add("gc-ranges");
    b.innerHTML = BRACKETS + '<span class="gc-rb-lab">' + esc(on ? (rc.labelOn || "Rolls") : (rc.labelOff || "Rolls")) + "</span>";
  }

  /* ---------- lock label ---------- */
  function lockLabel(box) {
    var lc = C.lock || {}; if (lc.enabled === false) return;
    [].slice.call(box.querySelectorAll(".keep-lock")).forEach(function (k) {
      var on = k.classList.contains("on"), want = on ? (lc.labelOn || lc.label || "Locked") : (lc.label || "Lock");
      var lab = k.querySelector(".gc-lock-lab");
      if (!lab) { lab = document.createElement("span"); lab.className = "gc-lock-lab"; lab.setAttribute("aria-hidden", "true"); k.appendChild(lab); k.classList.add("gc-lock"); }
      if (lab.textContent !== want) lab.textContent = want;
    });
  }

  var gemFitTried = typeof WeakMap === "function" ? new WeakMap() : { m: [], get: function (k) { for (var i = 0; i < this.m.length; i++) if (this.m[i][0] === k) return this.m[i][1]; }, set: function (k, v) { for (var i = 0; i < this.m.length; i++) if (this.m[i][0] === k) { this.m[i][1] = v; return; } this.m.push([k, v]); } };
  function gemFitSig(box, sc) {
    var st = root.ASHBOUND && root.ASHBOUND.state, sel = st && st.ui && st.ui.selected;
    return [box.id, (sel && sel.uid) || "", sc.childNodes.length, (sc.textContent || "").length, root.innerWidth, root.innerHeight].join("|");
  }
  function each() {
    if (!ready || !C || C.enabled === false) return;
    [].slice.call(document.querySelectorAll(".detail.item-pop")).forEach(function (box) {
      try {
        var it = boxItem(box);
        if (it && (it.rarity === "gem" || it.rarity === "rune") && box.querySelector(".detail-head")) decorateFill(box, it);
        rangesBtn(box, it);
        lockLabel(box);
        /* v94b r224 (Scott pt1947u): this runs on every DOM mutation, and scrolling an overflowing card toggles its
           is-overflow / is-at-end classes. Re-laying out on every scroll snapped the card back to the top, and when the card
           still overflowed after the fit it looped forever. Re-fit only when the card or its content changed since the last try. */
        var sc0 = box.querySelector(".detail-scroll");
        if (sc0 && sc0.scrollHeight > sc0.clientHeight) {
          var sig = gemFitSig(box, sc0);
          if (gemFitTried.get(box) !== sig) {
            gemFitTried.set(box, sig);
            /* r462: overflow is expected on readable cards. Update their content without another full fit. */
            if (box.hasAttribute("data-ib-readable") && root.ABItemBox && ABItemBox.refreshReadable && ABItemBox.refreshReadable()) return;
            refit(box);
          }
        }
      } catch (e) { if (root.console) console.warn("gemcard", e); }
    });
  }
  function schedule() { if (pend) return; pend = setTimeout(function () { pend = 0; each(); }, 0); }

  function css() {
    if (document.getElementById("ab-gemcard-style")) return;
    var s = document.createElement("style"); s.id = "ab-gemcard-style";
    s.textContent = [
      ".detail.item-pop .gc-hide{display:none !important}",
      ".detail.item-pop .gc-body{display:block;text-align:center;padding:0 2px}",
      ".detail.item-pop .detail-scroll:has(> .gc-body){padding-top:0 !important;padding-bottom:0 !important}",
      ".detail.item-pop .gc-head{display:block;font-size:10.5px;line-height:1.25;color:#a8977c;margin:0 0 1px}",
      ".detail.item-pop .gc-row{display:flex;justify-content:center;align-items:baseline;gap:6px;font-size:12px;line-height:1.22;margin:0}",
      ".detail.item-pop .gc-slot{flex:0 0 auto;color:#c8b89a;font-size:11px}",
      ".detail.item-pop .gc-val{font-weight:700;color:#cdd6ff}",
      ".detail.item-pop .gc-gem .gc-row{display:grid;grid-template-columns:1fr 1.25fr;gap:8px;align-items:baseline}",
      ".detail.item-pop .gc-gem .gc-slot{text-align:right}",
      ".detail.item-pop .gc-gem .gc-val{text-align:left}",
      ".detail.item-pop .gc-note{display:block;font-size:10px;line-height:1.25;color:#9a8f80;margin:2px 0 0}",
      ".detail.item-pop .gc-word{display:block;margin:1px 0 1px;line-height:1.18;font-size:11px}",
      ".detail.item-pop .gc-word .gc-gives{display:inline}",
      "",
      ".detail.item-pop .gc-order{color:#cdbfa6;font-size:11px}",
      ".detail.item-pop .gc-gives{font-size:10.5px;color:#cdd6ff;opacity:.92}",
      ".detail.item-pop .detail-ico.gc-ico{position:relative}",
      ".detail.item-pop .gc-tier{position:absolute;right:-4px;bottom:-3px;font-size:9px;font-weight:700;line-height:11px;padding:0 3px;border-radius:6px;background:#2a1a0e;color:#ffd2a6;border:1px solid #8a5a2a}",
      ".detail.item-pop .detail-head .ib-ranges.gc-ranges{display:flex !important;flex-direction:column;align-items:center;justify-content:center;gap:0;line-height:1 !important;padding:2px 0 1px !important}",
      ".detail.item-pop .ib-ranges.gc-ranges .gc-rb-ico{width:20px;height:20px;display:block;color:#e8c89a}",
      ".detail.item-pop .ib-ranges.gc-ranges .gc-rb-lab{display:block;font-size:8.5px;line-height:9px;letter-spacing:.04em;color:#d8c4a4;margin-top:1px}",
      ".detail.item-pop .ib-ranges.gc-ranges:not(.is-on) .gc-rb-ico,.detail.item-pop .ib-ranges.gc-ranges:not(.is-on) .gc-rb-lab{opacity:.5}",
      ":is(#panel,body) .detail.item-pop .detail-actions .row > .keep-lock.gc-lock{position:relative;gap:2px;padding:0 2px;align-items:flex-start;padding-top:3px}",
      ".detail.item-pop .keep-lock.gc-lock .gc-lock-lab{position:absolute;left:0;right:0;bottom:1px;text-align:center}",
      ".detail.item-pop .keep-lock.gc-lock .gc-lock-lab{display:block;font-size:8.5px;line-height:9px;color:#c4b8a4;letter-spacing:.03em}",
      ".detail.item-pop .keep-lock.gc-lock.on .gc-lock-lab{color:#f0c090}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(s);
  }
  function init() {
    css();
    fetch("data/gemcard.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      C = j || {}; ready = true;
      new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
      schedule();
    }).catch(function () {});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  root.ABGemCard = { run: each, cfg: function () { return C; }, v93j: true };
})(typeof window !== "undefined" ? window : self);
