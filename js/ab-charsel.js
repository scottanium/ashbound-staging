/* v91n character select (Scott t1589u: "Shouldn't continue just take you to a page with all of your characters that you can
   play from?" / t1590u: "Go").
   Title screen: one Continue (only when at least one hero exists) which opens the character select screen; the extra
   "Continue <name>" buttons are gone. With no saves the title shows New hero as before and no Continue.
   Select screen: one card per hero (portrait, name, class, level, best rift tier, last played from the save's savedAt),
   the last-played hero preselected; tapping a card selects it, double-tap or Play loads it; a New hero card sits in the
   first empty slot (none when all slots are full); Back returns to the title. Imported test heroes (build-code import
   slots 10-14, staging) get their own cards so they stay reachable. No delete in this pass.
   Save data and SAVE_VERSION are untouched: this only reads the slot summaries the title already lists.
   Strings and tuning: data/charsel.json. enabled:false or ?charsel=0 = the old title buttons. */
(function (root) {
  "use strict";
  var FALLBACK = {
    continue: "Continue", newHero: "New hero", telling: "The telling", settings: "Settings", heading: "Choose a hero",
    play: "Play", back: "Back", level: "Lv {n}", paragon: " P{n}", rift: "Best rift {n}", riftNone: "No rift cleared",
    lastPlayed: "Played {t}", justNow: "just now", minutes: "{n}m ago", hours: "{n}h ago", days: "{n}d ago",
    weeks: "{n}w ago", months: "{n}mo ago", years: "{n}y ago", emptySlot: "Empty slot", imported: "Imported", lastTag: "Last played",
    brokenName: "Damaged save", brokenSlot: "Slot {n}", brokenKept: "Kept, not deleted", brokenLoad: "That save is damaged and could not be read. It has not been deleted or changed.",
    slotTaken: "That slot still holds a saved hero. Go back and pick an empty slot.",
    delete: "Delete", deleteAsk: "Delete {name}? This hero and everything they carry is gone for good. Your other heroes are not touched.", deleteCancel: "Keep", deleteYes: "Delete hero"
  };
  function cfg() { return ((root.ASHBOUND_DATA || {}).charsel) || {}; }
  function T(k) { var t = cfg().text || {}; return t[k] != null ? t[k] : FALLBACK[k]; }
  function fmt(k, vals) { return String(T(k)).replace(/\{(\w+)\}/g, function (_, n) { return vals && vals[n] != null ? vals[n] : ""; }); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function enabled() {
    try { if (/(?:^|[?&])charsel=0(?:&|$)/.test(location.search || "")) return false; } catch (e) {}
    return cfg().enabled !== false;
  }

  // ---- slot reading (read-only) ----
  function raw(host, n) { try { var s = host.store().getItem(host.key(n)); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function isImport(n) { return !!(root.ABBuildCode && ABBuildCode.isImportSlot && ABBuildCode.isImportSlot(n)); }
  function heroes(host) {
    var out = [], n = cfg().slots || 3, i, s, a, p;
    for (i = 0; i < n; i++) {
      s = host.listOne(i);
      if (!s || s.empty) continue;
      // v93z: a damaged (unreadable) save stays visible as a damaged card; it is never treated as an empty slot
      if (s.broken) { out.push({ slot: i, name: s.name || T("brokenName"), classId: "", level: 0, paragon: 0, riftBest: 0, savedAt: 0, imported: false, broken: true }); continue; }
      a = raw(host, i) || {}; p = a.player || {};
      out.push({ slot: i, name: s.name, classId: s.classId || p.classId || "cinder_warden", level: s.level || p.level || 1,
        paragon: p.paragonLevel || 0, riftBest: (p.progress && p.progress.riftBest) || 0, savedAt: s.savedAt || a.savedAt || 0, imported: false });
    }
    if (cfg().showImports !== false && root.ABBuildCode && ABBuildCode.listImportSlots) {
      var im = ABBuildCode.listImportSlots(host.listOne) || [];
      for (i = 0; i < im.length; i++) {
        s = im[i]; a = raw(host, s.slot) || {}; p = a.player || {};
        var nm = ABBuildCode.slotLabel ? ABBuildCode.slotLabel(Object.assign({}, s, { imported: true })) : s.name;
        out.push({ slot: s.slot, name: nm, classId: s.classId || p.classId || "cinder_warden", level: s.level || p.level || 1,
          paragon: p.paragonLevel || 0, riftBest: (p.progress && p.progress.riftBest) || 0, savedAt: s.savedAt || a.savedAt || 0, imported: true });
      }
    }
    return out;
  }
  function firstEmpty(host) {
    var n = cfg().slots || 3;
    // v93z: only a slot with nothing stored is empty; a damaged save occupies its slot so a new hero never overwrites it
    for (var i = 0; i < n; i++) { var s = host.listOne(i); if ((!s || s.empty) && !(s && s.broken)) return i; }
    return -1;
  }
  function lastPlayed(list) {
    var best = null;
    for (var i = 0; i < list.length; i++) if (!best || (list[i].savedAt || 0) > (best.savedAt || 0)) best = list[i];
    return best;
  }
  function manyFrom() { var g = cfg().grid || {}; return g.manyFrom != null ? g.manyFrom : 5; }
  function className(id) {
    var L = ((root.ASHBOUND_DATA || {}).classes) || [];
    L = Array.isArray(L) ? L : (L.classes || []);
    for (var i = 0; i < L.length; i++) if (L[i].id === id) return L[i].name || id;
    return id || "";
  }
  function relTime(at, now) {
    if (!at) return "";
    var d = Math.max(0, (now || Date.now()) - at) / 1000;
    if (d < 60) return T("justNow");
    if (d < 3600) return fmt("minutes", { n: Math.floor(d / 60) });
    if (d < 86400) return fmt("hours", { n: Math.floor(d / 3600) });
    if (d < 7 * 86400) return fmt("days", { n: Math.floor(d / 86400) });
    if (d < 30 * 86400) return fmt("weeks", { n: Math.floor(d / (7 * 86400)) });
    if (d < 365 * 86400) return fmt("months", { n: Math.floor(d / (30 * 86400)) });
    return fmt("years", { n: Math.floor(d / (365 * 86400)) });
  }
  function levelText(h) {
    var s = fmt("level", { n: h.level });
    var maxL = root.ABProgress && ABProgress.maxLevel ? ABProgress.maxLevel() : 50;
    if (h.paragon > 0 || h.level >= maxL) s += fmt("paragon", { n: h.paragon });
    return s;
  }

  // ---- title buttons ----
  // returns the inner HTML of .title-actions, or null to keep the old title buttons
  function titleButtons(host) {
    if (!enabled()) return null;
    var list = heroes(host), h = [];
    if (list.length) h.push('<button class="btn primary" id="btn-continue" data-act="charsel-open" type="button">' + esc(T("continue")) + "</button>");
    else h.push('<button class="btn" id="slot-0" data-act="new-slot" data-slot="' + Math.max(0, firstEmpty(host)) + '" type="button">' + esc(T("newHero")) + "</button>");
    h.push('<button class="btn" type="button" data-act="cinematic" id="btn-cinematic">' + esc(T("telling")) + "</button>");
    h.push('<button class="btn" type="button" data-act="title-settings" id="btn-title-settings">' + esc(T("settings")) + "</button>");
    return h.join("\n        ");
  }

  // ---- select screen ----
  function state(host) { var o = host.o; o.ui = o.ui || {}; return o.ui.charSel || (o.ui.charSel = { sel: null, from: null, tapSlot: null, tapAt: 0 }); }
  function open(host) {
    var o = host.o, st = state(host), list = heroes(host);
    if (!list.length) return;
    var lp = lastPlayed(list);
    st.sel = lp ? "h" + lp.slot : null; st.tapSlot = null; st.tapAt = 0;
    scrollMem.left = 0; scrollMem.opened = false;
    o.mode = "charsel"; o.banner = "";
  }
  function cardHtml(h, sel, isLast) {
    if (h.broken) return brokenCardHtml(h, sel);
    var rel = relTime(h.savedAt);
    return '<button type="button" class="cs-card' + (sel ? " is-sel" : "") + '" data-act="charsel-card" data-slot="' + h.slot + '" data-kind="hero" id="cs-card-' + h.slot + '" aria-pressed="' + (sel ? "true" : "false") + '">' +
      (isLast ? '<span class="cs-tag">' + esc(T("lastTag")) + "</span>" : "") +
      /* v92q1: data-slot lets the portrait draw this saved hero's own worn gear (index.html gc -> abRealPortrait) */
      '<canvas class="class-hero cs-portrait" data-class="' + esc(h.classId) + '" data-slot="' + h.slot + '" width="160" height="160"></canvas>' +
      '<strong class="cs-name">' + esc(h.name) + "</strong>" +
      '<span class="cs-class">' + esc(className(h.classId)) + "</span>" +
      '<span class="cs-line">' + esc(levelText(h)) + " &middot; " + esc(h.riftBest > 0 ? fmt("rift", { n: h.riftBest }) : T("riftNone")) + "</span>" +
      (rel ? '<span class="cs-when">' + esc(fmt("lastPlayed", { t: rel })) + "</span>" : "") +
      "</button>";
  }
  function brokenCardHtml(h, sel) {
    return '<button type="button" class="cs-card cs-broken' + (sel ? " is-sel" : "") + '" data-act="charsel-card" data-slot="' + h.slot + '" data-kind="broken" id="cs-card-' + h.slot + '" aria-pressed="' + (sel ? "true" : "false") + '">' +
      '<span class="cs-broken-mark" aria-hidden="true">!</span>' +
      '<strong class="cs-name">' + esc(T("brokenName")) + "</strong>" +
      '<span class="cs-class">' + esc(fmt("brokenSlot", { n: h.slot + 1 })) + "</span>" +
      '<span class="cs-line">' + esc(T("brokenKept")) + "</span>" +
      "</button>";
  }
  // v92l: remember the sideways scroll of the card grid before the screen is rebuilt (Scott: never reset scroll after an action)
  var scrollMem = { left: 0, opened: false };
  function gridEl() { try { return root.document.querySelector("#screen-charsel .cs-cards"); } catch (e) { return null; } }
  function rememberScroll() { var g = gridEl(); if (g && root.document.getElementById("charsel")) scrollMem.left = g.scrollLeft; }
  function restoreScroll(revealSel) {
    var run = function () {
      var g = gridEl(); if (!g) return;
      g.scrollLeft = scrollMem.left;
      if (revealSel) {
        var sel = g.querySelector(".cs-card.is-sel");
        if (sel) {
          var gr = g.getBoundingClientRect(), sr = sel.getBoundingClientRect();
          if (sr.left < gr.left) g.scrollLeft -= (gr.left - sr.left) + 8;
          else if (sr.right > gr.right) g.scrollLeft += (sr.right - gr.right) + 8;
        }
        scrollMem.left = g.scrollLeft;
      }
    };
    run();
    if (root.requestAnimationFrame) root.requestAnimationFrame(run);
  }
  function html(host) {
    rememberScroll();
    var reveal = !scrollMem.opened; scrollMem.opened = true;
    setTimeout(function () { restoreScroll(reveal); }, 0);
    var st = state(host), list = heroes(host), lp = lastPlayed(list), emp = firstEmpty(host);
    if (!list.length) return "";
    if (!st.sel || (st.sel !== "new" && !list.some(function (h) { return "h" + h.slot === st.sel; })) || (st.sel === "new" && emp < 0)) st.sel = "h" + (lp || list[0]).slot;
    var cards = list.map(function (h) { return '<div class="cs-slot' + (st.sel === "h" + h.slot ? " is-sel" : "") + '">' + cardHtml(h, st.sel === "h" + h.slot, lp && h === lp && list.length > 1) +
      /* TTPC-307 N-CharSelDeleteHero (Scott t2190u): Delete on each hero card; asks for confirmation naming the hero */
      '<button type="button" class="cs-del" data-act="charsel-delete" data-slot="' + h.slot + '" id="cs-del-' + h.slot + '" aria-label="' + esc("Delete " + h.name) + '">' + "&#10005;</button></div>"; });
    if (emp >= 0) cards.push('<button type="button" class="cs-card cs-new' + (st.sel === "new" ? " is-sel" : "") + '" data-act="charsel-card" data-slot="' + emp + '" data-kind="new" id="cs-new" aria-pressed="' + (st.sel === "new" ? "true" : "false") + '">' +
      '<span class="cs-plus" aria-hidden="true">+</span><strong class="cs-name">' + esc(T("newHero")) + '</strong><span class="cs-class">' + esc(T("emptySlot")) + "</span></button>");
    return '<div class="cs-wrap" id="charsel">' +
      '<div class="cs-head"><h2 class="cs-title">' + esc(T("heading")) + "</h2>" +
      '<span class="cs-count">' + esc(fmt("slotCount", { n: list.filter(function (h) { return !h.imported; }).length, max: cfg().slots || 3 })) + "</span>" + "</div>" +
      '<div class="cs-cards' + (cards.length > manyFrom() ? " cs-many" : "") + '" data-n="' + cards.length + '" data-ab-scroll-root="charsel">' + cards.join("") + "</div>" +
      '<div class="cs-foot"><button class="btn" type="button" data-act="charsel-back" id="cs-back">' + esc(T("back")) + "</button>" +
      '<button class="btn primary" type="button" data-act="charsel-play" id="cs-play">' + esc(st.sel === "new" ? T("newHero") : T("play")) + "</button></div>" +
      '<p class="banner cs-banner">' + esc(host.o.banner || "") + "</p>" + confirmHtml(host, st, list) + "</div>";
  }
  function confirmHtml(host, st, list) {
    if (st.confirmDel == null) return "";
    var h = list.filter(function (x) { return x.slot === st.confirmDel; })[0];
    if (!h) { st.confirmDel = null; return ""; }
    return '<div class="cs-confirm" id="cs-confirm" role="dialog" aria-modal="true"><div class="cs-confirm-box">' +
      '<p class="cs-confirm-text">' + esc(fmt("deleteAsk", { name: h.name })) + "</p>" +
      '<div class="cs-confirm-btns"><button class="btn" type="button" data-act="charsel-delete-cancel" id="cs-del-cancel">' + esc(T("deleteCancel")) + "</button>" +
      '<button class="btn cs-del-yes" type="button" data-act="charsel-delete-confirm" id="cs-del-yes">' + esc(T("deleteYes")) + "</button></div></div></div>";
  }
  function activate(host, kind, slot) {
    var o = host.o, st = state(host);
    if (kind === "new") { st.from = "charsel"; host.newSlot(slot); return; }
    if (kind === "broken") { o.banner = T("brokenLoad"); return; }
    // r375: a double-tap on a hero card loads it; show the loading screen around the whole activation.
    if (window.ABLoadScreen && ABLoadScreen.later && ABLoadScreen.later(function () { activate(host, kind, slot); }, "Loading\u2026")) return;
    host.loadSlot(slot);
    if (o.mode === "play" || o.mode === "dead") st.from = null;
  }
  // returns an action result, or undefined when the action is not ours
  function act(e, t, host) {
    if (!enabled() || typeof e !== "string" || e.slice(0, 8) !== "charsel-") return undefined;
    var o = host.o, st = state(host);
    if (e === "charsel-open") { open(host); return { save: false }; }
    rememberScroll();
    if (e === "charsel-back") { o.mode = "title"; o.slots = host.refresh(); o.banner = ""; return { save: false }; }
    if (e === "charsel-card") {
      var slot = Number(t.slot), kind = null;
      try { var el = root.document.querySelector('[data-act="charsel-card"][data-slot="' + slot + '"]'); kind = el && el.dataset.kind; } catch (x) {}
      if (!kind) kind = heroes(host).some(function (h) { return h.slot === slot; }) ? "hero" : "new";
      var key = kind === "new" ? "new" : "h" + slot, now = Date.now(), dbl = st.tapSlot === key && now - st.tapAt <= (cfg().doubleTapMs || 380);
      if (dbl) { st.tapSlot = null; st.tapAt = 0; st.sel = key; activate(host, kind, slot); return { save: false }; }
      st.sel = key; st.tapSlot = key; st.tapAt = now;
      return { save: false };
    }
    if (e === "charsel-delete") {
      var ds = Number(t.slot), dl = heroes(host).filter(function (h) { return h.slot === ds; })[0];
      if (!dl) return { save: false };
      st.confirmDel = ds; o.banner = "";
      return { save: false };
    }
    if (e === "charsel-delete-cancel") { st.confirmDel = null; return { save: false }; }
    if (e === "charsel-delete-confirm") {
      var cs = st.confirmDel; st.confirmDel = null;
      if (cs == null || !heroes(host).some(function (h) { return h.slot === cs; })) return { save: false };
      try { host.store().removeItem(host.key(cs)); } catch (x) {}
      o.slots = host.refresh ? host.refresh() : o.slots;
      var left = heroes(host);
      st.sel = null; st.tapSlot = null;
      if (!left.length) { o.mode = "title"; }
      return { save: false };
    }
    if (e === "charsel-play") {
      if (!st.sel) return { save: false };
      if (st.sel === "new") { var emp = firstEmpty(host); if (emp >= 0) activate(host, "new", emp); return { save: false }; }
      var ps = Number(st.sel.slice(1)), psl = host.listOne(ps);
      if (psl && psl.broken) { activate(host, "broken", ps); return { save: false }; }
      activate(host, "hero", Number(st.sel.slice(1)));
      return { save: false };
    }
    return undefined;
  }
  // create screen Back: return to the select screen when New hero was started from there
  function createBack(host) {
    var st = host.o.ui && host.o.ui.charSel;
    if (!enabled() || !st || st.from !== "charsel") return false;
    st.from = null;
    if (!heroes(host).length) return false;
    host.o.mode = "charsel"; host.o.banner = "";
    return true;
  }

  function css() {
    var S = cfg().style || {};
    return [
      "#screen-charsel{justify-content:center;align-items:center;padding:calc(8px + var(--safe-t)) calc(14px + var(--safe-r)) calc(8px + var(--safe-b)) calc(14px + var(--safe-l));background:linear-gradient(to bottom,rgba(8,5,4,.62),rgba(8,5,4,.38) 45%,rgba(8,5,4,.78));overflow:hidden}",
      ".cs-wrap{display:flex;flex-direction:column;align-items:center;justify-content:space-between;width:100%;height:100%;gap:6px;min-height:0;padding-top:12px}",
      ".cs-head{flex:0 0 auto}",
      ".cs-title{font-family:var(--ua-title,var(--serif));font-weight:700;font-size:22px;letter-spacing:.14em;text-transform:uppercase;color:#f2d3a2;text-shadow:0 1px 2px #000,0 0 12px rgba(255,130,50,.45);text-align:center}",
      ".cs-cards{flex:1 1 auto;display:flex;align-items:stretch;justify-content:center;gap:" + (S.cardGap || 14) + "px;width:100%;min-height:0;overflow:hidden}",
      ".cs-card{position:relative;flex:1 1 0;max-width:" + (S.cardMaxW || 210) + "px;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:8px 6px 6px;color:#e8d6b8;text-align:center;border:14px solid transparent;border-radius:0;background:linear-gradient(180deg,rgba(52,30,16,.5),rgba(0,0,0,0) 50%),linear-gradient(rgba(16,11,8,.9),rgba(16,11,8,.9));background-clip:padding-box;box-shadow:0 4px 14px rgba(0,0,0,.6);-webkit-tap-highlight-color:transparent;touch-action:manipulation}",
      "html.ua-ready .cs-card{border-image:var(--ua-hud-frame) 26 fill / 14px stretch}",
      ".cs-card.is-sel{box-shadow:0 0 0 2px #ffb060,0 0 18px rgba(255,130,50,.65),0 4px 14px rgba(0,0,0,.6);filter:brightness(1.12)}",
      ".cs-card:active{filter:brightness(1.25)}",
      ".cs-portrait{width:" + (S.portrait || 104) + "px;height:" + (S.portrait || 104) + "px;max-height:46%;object-fit:contain;pointer-events:none}",
      ".cs-name{font-family:var(--ua-title,var(--serif));font-weight:700;font-size:17px;letter-spacing:.04em;color:#f4e2c2;text-shadow:0 1px 2px #000;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".cs-class{font-family:var(--ua-label,var(--serif));font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#f0a35a}",
      ".cs-line{font-family:var(--ua-label,var(--serif));font-size:12px;color:#d8c4a4;white-space:nowrap;max-width:100%}", /* v92q1: stat line stays on one line */
      ".cs-when{font-family:var(--ua-label,var(--serif));font-size:11px;color:#a8947a}",
      ".cs-tag{position:absolute;top:-6px;left:50%;transform:translateX(-50%);font-family:var(--ua-label,var(--serif));font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#2a1406;background:linear-gradient(#f0a860,#c8682a);border:1px solid #ffd6a0;border-radius:8px;padding:0 7px;white-space:nowrap;box-shadow:0 1px 3px #000}",
      ".cs-new{border-style:solid;opacity:.92}",
      ".cs-plus{font-family:var(--ua-title,var(--serif));font-size:54px;line-height:1;color:#ffb870;text-shadow:0 0 12px rgba(255,130,50,.6),0 2px 2px #000;margin:10px 0 6px}",
      ".cs-foot{flex:0 0 auto;display:flex;gap:14px;justify-content:center;width:100%}",
      ".cs-foot .btn{min-width:150px;min-height:44px}",
      ".cs-foot .btn.primary{min-width:220px;font-size:18px;letter-spacing:.12em;text-transform:uppercase}",
      ".cs-banner{position:absolute;bottom:2px;margin:0}",
      ".cs-head{display:flex;align-items:baseline;justify-content:center;gap:12px}",
      ".cs-card.cs-broken{border-color:#b5563a;background:rgba(60,18,10,.55)}",
      ".cs-broken-mark{display:flex;align-items:center;justify-content:center;width:44px;height:44px;margin:14px auto 6px;border-radius:50%;border:2px solid #ff8a5a;color:#ff8a5a;font-size:26px;font-weight:700}",
      ".cs-card.cs-broken .cs-line{color:#ffb59a}",
      ".cs-count{font-family:var(--ua-label,var(--serif));font-size:12px;letter-spacing:.08em;color:#c9b08c}",
      ".cs-cards.cs-many{display:grid;grid-auto-flow:column;grid-template-rows:repeat(2,minmax(0,1fr));grid-auto-columns:" + ((cfg().grid || {}).cardW || 150) + "px;justify-content:start;align-items:stretch;gap:" + ((cfg().grid || {}).cardGap || 10) + "px;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain;scroll-snap-type:x proximity;padding:8px 4px 6px;scrollbar-width:thin}",
      ".cs-cards.cs-many .cs-card{flex:none;width:100%;max-width:none;scroll-snap-align:start;padding:6px 5px 5px;border-width:10px}",
      "html.ua-ready .cs-cards.cs-many .cs-card{border-image-width:10px}",
      ".cs-cards.cs-many .cs-portrait{width:" + ((cfg().grid || {}).portrait || 64) + "px;height:" + ((cfg().grid || {}).portrait || 64) + "px;max-height:52%}",
      ".cs-cards.cs-many .cs-card > *{flex-shrink:0}",
      ".cs-cards.cs-many .cs-name{font-size:15px;line-height:1.15}",
      ".cs-cards.cs-many .cs-class,.cs-cards.cs-many .cs-line{font-size:11px}",
      ".cs-cards.cs-many .cs-when{font-size:10px}",
      ".cs-cards.cs-many .cs-plus{font-size:40px;margin:4px 0 2px}",
      ".cs-cards.cs-many .cs-tag{top:-4px}",
      ".cs-slot{position:relative;display:flex;flex:0 0 auto;min-width:0}",
      ".cs-slot > .cs-card{flex:1 1 auto;width:100%}",
      ".cs-cards.cs-many .cs-slot{flex:none;width:100%}",
      /* TTPC-314 N-CharSelDeleteButtonLayout (Scott t2211u): small muted corner x in the card's top-right, clear of portrait, name, class, level and played lines */
      ".cs-del{position:absolute;right:3px;top:3px;bottom:auto;z-index:3;width:22px;height:22px;min-width:0;min-height:0;padding:0;border-radius:50%;border:1px solid rgba(200,120,100,.38);background:rgba(24,12,10,.55);color:rgba(232,170,156,.78);font:700 11px/20px inherit;text-align:center;box-shadow:none;opacity:.85}",
      ".cs-del:active{opacity:1;background:rgba(70,18,14,.85)}",
      ".cs-cards.cs-many .cs-del{right:2px;top:2px;width:20px;height:20px;font-size:10px;line-height:18px}",
      ".cs-confirm{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.62)}",
      ".cs-wrap{position:relative !important}",
      ".cs-confirm-box{max-width:min(420px,88%);padding:12px 14px;border:1px solid rgba(255,110,90,.6);border-radius:10px;background:#1c120e;color:#f4e6d0;text-align:center}",
      ".cs-confirm-text{margin:0 0 10px;font-size:13px;line-height:1.3}",
      ".cs-confirm-btns{display:flex;gap:10px;justify-content:center}",
      ".cs-del-yes{border-color:#ff6a5a !important;color:#ffd2ca !important;background:#5a1a14 !important}",
      "@media (max-height:400px){.cs-title{font-size:19px}.cs-portrait{width:" + (S.portraitSmall || 88) + "px;height:" + (S.portraitSmall || 88) + "px}.cs-plus{font-size:46px}}"
    ].join("\n");
  }
  function injectCss() {
    if (typeof document === "undefined" || document.getElementById("ab-charsel-style")) return;
    var s = document.createElement("style"); s.id = "ab-charsel-style"; s.textContent = css();
    (document.head || document.documentElement).appendChild(s);
  }
  if (typeof document !== "undefined") { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", injectCss); else injectCss(); }

  root.ABCharSel = { enabled: enabled, heroes: heroes, firstEmpty: firstEmpty, lastPlayed: lastPlayed, relTime: relTime,
    titleButtons: titleButtons, html: html, act: act, createBack: createBack, open: open };
})(typeof window !== "undefined" ? window : globalThis);
