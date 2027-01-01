/* r368 (Scott t2330u, Dec 28 2026): Awaken detail panel.
   The per-stage Awaken explanations (Awaken 1 / 2 / 3 / 5 ...) made item card text too small. They move off the card into a
   tappable "Awaken" box built like the socket row (Sockets n / n) on the item card. The card keeps the unique effect, the
   capstone, a compact one-line Awaken summary (stage word + pips, now "Awaken: Stage n/m" + pips) and, when Stage 5 is awake,
   a short active Stage 5 / Soul-stolen line.
   Numbers: every stage line comes from ABAwaken.rewardRows (already wrapped by ABDistinct for item-specific Awakens and by
   ABSoulSteal for a stolen Stage 5), i.e. the same text the card printed. Nothing is recomputed here.
   Scroll: the panel list is its own [data-ab-scroll-root]; it starts at the top only when freshly opened and keeps its place
   across re-renders. The item card's scroll is saved and restored around the refit. UI only; no save change (SAVE_VERSION 9). */
(function (root) {
  "use strict";
  var V = { open: false, uid: null, top: 0, fresh: false };
  var pend = 0, cssDone = false;
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function W() { return root.ABAwaken; }
  function DX() { return root.ABDistinct; }
  function SS() { return root.ABSoulSteal; }
  function C() { return (((root.ASHBOUND_DATA || {}).power || {}).awaken) || {}; }

  function locate(uid) {
    var s = S(), p = s && s.player; if (!p || !uid) return null;
    var eq = p.equipment || {}, k;
    for (k in eq) if (eq[k] && eq[k].uid === uid) return eq[k];
    var lists = [p.inventory && p.inventory.items, p.cube && p.cube.items];
    var st = p.stash; if (st && st.items) lists.push(st.items);
    ((p.stashTabs && p.stashTabs.tabs) || []).forEach(function (t) { if (t && t.items) lists.push(t.items); });
    for (var i = 0; i < lists.length; i++) { var f = (lists[i] || []).find(function (x) { return x && x.uid === uid; }); if (f) return f; }
    return null;
  }
  function selectedItem() {
    var s = S(), sel = s && s.ui && s.ui.selected; if (!sel || !sel.uid) return null;
    return locate(sel.uid);
  }
  function compareItem(card) {
    var sel = selectedItem(), slot = card.getAttribute("data-cmp-slot"), s = S();
    if (!s || !s.player) return null;
    var eq = s.player.equipment || {};
    if (slot && eq[slot]) return eq[slot];
    if (sel && root.ABCompare && ABCompare.dualSlots) { var ds = ABCompare.dualSlots(sel.slot) || []; for (var i = 0; i < ds.length; i++) if (eq[ds[i]]) return eq[ds[i]]; }
    return null;
  }
  function canAwakenCard(it) {
    try { return !!(it && W() && ABAwaken.on && ABAwaken.on() && ABAwaken.eligible && ABAwaken.eligible(it) && it.identified !== false); } catch (e) { return false; }
  }
  function heldOf(it) { try { return ABAwaken.held ? ABAwaken.held(it) : ((it.awaken && it.awaken.stage) || 0); } catch (e) { return 0; } }
  function activeOf(it) { try { return ABAwaken.active ? ABAwaken.active(it) : ((it.awaken && it.awaken.stage) || 0); } catch (e) { return 0; } }
  function maxOf(it) { try { return ABAwaken.rarityMax ? ABAwaken.rarityMax(it) : ABAwaken.maxStage ? ABAwaken.maxStage(it) : 5; } catch (e) { return 5; } }
  function soulOf(it) { try { return SS() && SS().soul ? SS().soul(it) : (it.awaken && it.awaken.soul) || null; } catch (e) { return null; } }
  function isDx(it) { try { return !!(it && it.uniqueId && DX() && DX().awDef && DX().awDef(it.uniqueId)); } catch (e) { return false; } }
  function isMimic(it) {
    /* Soul-steal wraps replacesStage5 to suppress Mimic Strike; the panel still needs to know what the item originally had. */
    try {
      if (DX() && DX().awDef) { var a = it && it.uniqueId ? DX().awDef(it.uniqueId) : null; return !(a && a.s5); }
      return !(DX() && DX().replacesStage5 && DX().replacesStage5(it));
    } catch (e) { return true; }
  }
  function originalLine(it) {
    try {
      if (!ABAwaken.cardLine) return null;
      var t = document.createElement("template"); t.innerHTML = ABAwaken.cardLine(it) || "";
      return t.content;
    } catch (e) { return null; }
  }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString("en-US"); }
  function stageRequirement(it, n) {
    var hero = root.ABBudget && ABBudget.heroLevel ? ABBudget.heroLevel(it) : 1;
    var lv = root.ABBudget && ABBudget.on && ABBudget.on() ? ABBudget.ilvlForStage(n) : null;
    return lv != null && hero < lv ? lv : null;
  }
  function requirementText(it, n) {
    var names = C().stageNames || [], name = names[n] || ("Stage " + n), lv = stageRequirement(it, n), need = ABAwaken.need(n);
    var ichor = isFinite(need) ? fmt(need) + " Ichor" : "";
    if (lv != null) return name + " unlocks at hero level " + lv + (ichor ? " and needs " + ichor : "") + ".";
    return ichor ? name + " needs " + ichor + "." : "";
  }
  function progressOf(it) {
    if (!canAwakenCard(it)) {
      return it.awaken && it.awaken.asleep ? "This item is asleep." : "Only an identified weapon, body armor, helm or shield of Elite rank or better can awaken.";
    }
    var a = it.awaken || {}, st = a.stage || 0, m = maxOf(it), n = st + 1, names = C().stageNames || [];
    if (st >= m) return "Fully awake for its rank.";
    var need = ABAwaken.need(n), lv = stageRequirement(it, n), name = names[n] || ("Stage " + n);
    var progress = "Ichor " + fmt(Math.floor(a.ichor || 0)) + (isFinite(need) ? " / " + fmt(need) : "") + ".";
    if (lv != null) return name + " unlocks at hero level " + lv + ". " + progress;
    if ((a.ichor || 0) >= need) return name + " awakens automatically. " + progress;
    return name + ": " + progress;
  }
  /* ---------- card ---------- */
  function pipHtml(card, it) {
    var orig = originalLine(it);
    var p = (orig && orig.querySelector(".aw-pips")) || card.querySelector(".aw-card-line .aw-pips") || card.querySelector(".aba-box .aw-pips");
    return p ? p.outerHTML : "";
  }
  function boxHtml(card, it) {
    var h = heldOf(it), m = maxOf(it);
    if (!canAwakenCard(it)) {
      return '<button type="button" class="aba-box" data-aba-open="' + esc(it.uid) + '" aria-haspopup="dialog" aria-label="Awaken preview. Tap for every Awaken stage">' +
        '<span class="abs-lab aba-lab">Awaken: Preview</span><span class="aba-more" aria-hidden="true">&#9656;</span></button>';
    }
    return '<button type="button" class="aba-box" data-aba-open="' + esc(it.uid) + '" aria-haspopup="dialog" aria-label="Awaken: Stage ' + h + ' of ' + m + '. Tap for every Awaken stage">' +
      '<span class="abs-lab aba-lab">Awaken: Stage ' + h + '/' + m + '</span>' + pipHtml(card, it) + '<span class="aba-more" aria-hidden="true">\u25b8</span></button>';
  }
  function s5Line(card, it) {
    var so = soulOf(it), act = activeOf(it);
    if (act < 5) return "";
    if (so) {
      var txt = ""; try { txt = SS().stolenText(so); } catch (e) { txt = ""; }
      return '<div class="unique-sig aba-s5" data-aba-s5="soul" data-soul="' + esc(so.id) + '"><span class="unique-sig-name">Soul-stolen from ' + esc(so.name) + ":</span> " + esc(txt) + "</div>";
    }
    if (isDx(it)) {
      var t5 = ""; try { t5 = DX().stageText(it, 5) || ""; } catch (e) { t5 = ""; }
      if (!t5) return "";
      return '<div class="unique-sig aba-s5" data-aba-s5="own"><span class="unique-sig-name">Stage 5:</span> ' + esc(t5) + "</div>";
    }
    return ""; /* non-distinct items already print Mimic Strike / stolen soul in .le-mimic */
  }
  function decorateCard(card, it) {
    if (!card || !it) return false;
    var scroll = card.querySelector(".detail-scroll"); if (!scroll) return false;
    var dxBox = scroll.querySelector(".dx-aw-box");
    var line = card.querySelector(".aw-card-line[data-aw-card]");
    var mine = card.querySelector("[data-aba-box]");
    var preview = !canAwakenCard(it) && it.identified !== false && W() && ABAwaken.on && ABAwaken.on() &&
      (dxBox || (mine && mine.hasAttribute("data-aba-preview")));
    if (!canAwakenCard(it) && !preview) { if (mine) { mine.remove(); return true; } return false; }
    if (!dxBox && !line && !mine) return false;
    var changed = false, top = scroll.scrollTop;
    var s5html = s5Line(card, it);
    var existing = scroll.querySelector("[data-aba-s5]");
    /* Keep the active Stage 5 line in sync even when the game reuses a card that was already decorated. */
    if (existing && existing.getAttribute("data-aba-s5-sig") !== s5html) {
      if (s5html) {
        existing.insertAdjacentHTML("beforebegin", s5html);
        existing.previousElementSibling.setAttribute("data-aba-s5-sig", s5html);
      }
      existing.remove(); existing = scroll.querySelector("[data-aba-s5]"); changed = true;
    }
    if (s5html && !existing) {
      var sigs = scroll.querySelectorAll(".unique-sig");
      var last = sigs.length ? sigs[sigs.length - 1] : null;
      if (dxBox) dxBox.insertAdjacentHTML("beforebegin", s5html);
      else if (last) last.insertAdjacentHTML("afterend", s5html);
      else scroll.insertAdjacentHTML("beforeend", s5html);
      existing = scroll.querySelector("[data-aba-s5]");
      if (existing) existing.setAttribute("data-aba-s5-sig", s5html);
      changed = true;
    }
    if (dxBox) { dxBox.remove(); changed = true; }
    /* a soul line soulsteal appended for a dormant Stage 5 is a per-stage note: it lives in the panel now */
    scroll.querySelectorAll(".unique-sig.le-mimic[data-soul]").forEach(function (el) { if (/dormant/.test(el.textContent)) { el.remove(); changed = true; } });
    var host = line ? line.parentNode : (card.querySelector(".ib-foot") || scroll);
    var html = boxHtml(card, it);
    if (mine && line) { line.remove(); changed = true; }
    if (mine) {
      if (mine.getAttribute("data-aba-sig") !== html) { var nb = wrapBox(html); mine.parentNode.replaceChild(nb, mine); changed = true; }
    } else {
      var w = wrapBox(html);
      if (line) { host.replaceChild(w, line); } else host.appendChild(w);
      changed = true;
    }
    var finalBox = card.querySelector("[data-aba-box]");
    if (finalBox) {
      if (preview) { if (!finalBox.hasAttribute("data-aba-preview")) finalBox.setAttribute("data-aba-preview", "1"); }
      else if (finalBox.hasAttribute("data-aba-preview")) finalBox.removeAttribute("data-aba-preview");
    }
    if (changed && !preparing) {
      refit(card);
      if (top > 0 && Math.abs(scroll.scrollTop - top) > 0.5) scroll.scrollTop = top;
    }
    return changed;
  }
  function wrapBox(html) { var w = document.createElement("span"); w.className = "aba-wrap"; w.setAttribute("data-aba-box", "1"); w.setAttribute("data-aba-sig", html); w.innerHTML = html; return w; }
  function refit(card) {
    /* always re-lay out: the fit pass shrinks text to fit, and once shrunk a shorter card no longer overflows,
       so the shrink would stick. A full layout clears the shrink and re-picks size from the new content. */
    try { if (root.ABItemBox && ABItemBox.refreshReadable && ABItemBox.refreshReadable()) return; if (root.ABItemBox && ABItemBox.layout) ABItemBox.layout(); } catch (e) {}
  }
  var preparing = false;
  function prepare() {
    if (!root.document || preparing) return;
    preparing = true;
    try {
      css();
      var cards = document.querySelectorAll(".detail.item-pop");
      for (var i = 0; i < cards.length; i++) {
        var c = cards[i], it = c.id === "detail-compare" ? compareItem(c) : selectedItem();
        try { decorateCard(c, it); } catch (e) { if (root.console) console.warn("ab-awakencard", e); }
      }
    } finally { preparing = false; }
  }
  function decorate() {
    if (!root.document) return;
    css();
    var cards = document.querySelectorAll(".detail.item-pop");
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      var it = c.id === "detail-compare" ? compareItem(c) : selectedItem();
      try { decorateCard(c, it); } catch (e) { if (root.console) console.warn("ab-awakencard", e); }
    }
    if (V.open) renderPanel(false);
  }
  function schedule() { if (pend) return; pend = setTimeout(function () { pend = 0; decorate(); }, 0); }

  /* ---------- panel ---------- */
  function rowsFor(it) {
    var m = maxOf(it), rows = [];
    if (!canAwakenCard(it) && isDx(it)) {
      try { return (ABAwaken.rewardRows(it, 5) || []).filter(function (r) { return r.n <= 5; }); } catch (e) { return []; }
    }
    try { rows = ABAwaken.rewardRows(it, Math.max(m, 5)) || []; } catch (e) { rows = []; }
    return rows.filter(function (r) { return r.n <= Math.max(m, 0) || (m >= 5); }).filter(function (r) { return r.n <= 5; });
  }
  function panelHtml(it) {
    var names = C().stageNames || [], h = heldOf(it), earned = (it.awaken && it.awaken.stage) || 0, m = maxOf(it);
    var so = soulOf(it), act = activeOf(it);
    var rows = rowsFor(it);
    var o = '<div class="abac-card" role="dialog" aria-modal="true" aria-label="Awaken stages for ' + esc(it.name) + '">';
    o += '<div class="abac-head"><span class="abac-title">Awaken \u00b7 ' + esc(it.name) + '</span><span class="abac-sum">' + (!canAwakenCard(it) ? ((it.awaken && it.awaken.asleep) ? "Asleep" : "Preview") : 'Stage ' + h + ' / ' + m + (names[h] ? " \u00b7 " + esc(names[h]) : "") + '') + '</span>' +
      '<button type="button" class="abac-x" data-aba-close="1" aria-label="Close Awaken stages">\u00d7</button></div>';
    var wide = (root.innerWidth || 0) >= 700;
    o += '<div class="abac-list' + (wide ? " cols" : "") + '" data-ab-scroll-root="awaken-panel-' + esc(it.uid) + '">';
    if (wide) o += '<div class="abac-stages">';
    rows.forEach(function (r) {
      var unlocked = h >= r.n, cur = h === r.n || (h === 0 && false);
      var state = unlocked ? (earned > h && r.n > h ? "unlocked" : "unlocked") : "locked";
      var heldBack = !unlocked && earned >= r.n;
      o += '<div class="abac-row' + (unlocked ? " on" : " off") + (cur ? " cur" : "") + '" data-aba-stage="' + r.n + '" data-aba-state="' + (unlocked ? "unlocked" : "locked") + '"' + (cur ? ' data-aba-cur="1"' : "") + '>' +
        '<span class="abac-n">' + r.n + '</span><div class="abac-body"><div class="abac-h">Stage ' + r.n + (r.name ? " \u00b7 " + esc(r.name) : "") +
        '<span class="abac-state">' + (cur ? "Current \u00b7 " : "") + (unlocked ? "Unlocked" : heldBack ? "Held back" : "Locked") + "</span></div>" +
        '<div class="abac-t">' + esc(r.line) + (r.stat ? ' <b class="abac-st">' + esc(r.stat) + "</b>" : "") + "</div>" +
        (!unlocked && canAwakenCard(it) ? '<div class="abac-t" data-aba-req="' + r.n + '">' + esc(requirementText(it, r.n)) + "</div>" : "") + "</div></div>";
    });
    if (wide) o += "</div>";
    if (m >= 5 || rows.some(function (r) { return r.n === 5; })) {
      var own = "", mim = isMimic(it);
      try { own = SS() && SS().currentS5 ? SS().currentS5(it) : ""; } catch (e) { own = ""; }
      if (!own) { try { own = isDx(it) ? (DX().stageText(it, 5) || "") : (ABAwaken.rewardStat ? ABAwaken.rewardStat(it, 5) : ""); } catch (e) { own = ""; } }
      var choice = so ? "soul" : mim ? "mimic" : "own";
      o += '<div class="abac-choice" data-aba-choice="' + choice + '"><div class="abac-ch-h">Stage 5 choice' + (act >= 5 ? "" : ' <span class="abac-state">needs Stage 5 awake</span>') + "</div>";
      o += '<div class="abac-opt' + (choice !== "soul" ? " pick" : "") + '" data-aba-opt="' + (mim ? "mimic" : "own") + '"><b>' + (mim ? "Mimic Strike" : "Its own Stage 5") + "</b>" + (choice !== "soul" ? ' <span class="abac-state">' + (act >= 5 ? "Active choice" : "Selected") + '</span>' : "") + '<div class="abac-t">' + esc(own) + "</div></div>";
      if (!mim) o += '<div class="abac-opt alt" data-aba-opt="mimic-na"><b>Mimic Strike</b><div class="abac-t">Replaced by this item\'s own Stage 5.</div></div>';
      o += '<div class="abac-opt' + (choice === "soul" ? " pick" : "") + '" data-aba-opt="soul"><b>' + (so ? "Soul-stolen from " + esc(so.name) : "Soul-steal") + "</b>" + (choice === "soul" ? ' <span class="abac-state">' + (act >= 5 ? "Active choice" : "Selected") + '</span>' : "") +
        '<div class="abac-t">' + (so ? esc(SS().stolenText(so)) : "Not chosen. At the Awaken bench, a Stage 5 item can consume another unique and take its unique effect as Stage 5.") + "</div></div>";
      o += "</div>";
    }
    var progress = progressOf(it);
    if (progress) {
      var ph = '<div class="abac-progress" data-aba-progress="1">' + esc(progress) + "</div>";
      var at = o.indexOf('<div class="abac-list');
      o = at >= 0 ? o.slice(0, at) + ph + o.slice(at) : o + ph;
    }
    o += "</div></div>";
    return o;
  }
  function panelEl() { return document.getElementById("ab-awaken-panel"); }
  var renderGen = 0;
  function renderPanel(fresh) {
    var it = V.uid ? locate(V.uid) : null;
    var el = panelEl();
    if (!V.open || !it) { V.open = false; if (el) el.remove(); return; }
    css();
    if (!el) { el = document.createElement("div"); el.id = "ab-awaken-panel"; document.body.appendChild(el); }
    var list0 = el.querySelector(".abac-list");
    if (!fresh && list0 && list0.scrollTop > 0) V.top = list0.scrollTop;
    var html = panelHtml(it), rebuilt = false;
    if (el.getAttribute("data-aba-html") !== html) { rebuilt = true;
      el.innerHTML = html; el.setAttribute("data-aba-html", html);
    }
    var list = el.querySelector(".abac-list");
    if (list) {
      if (fresh) { renderGen++; V.top = 0; list.scrollTop = 0; }
      else if (rebuilt) {
        var top = V.top, gen = ++renderGen;
        var keep = function () {
          if (!V.open || gen !== renderGen) return;
          var x = panelEl() && panelEl().querySelector(".abac-list");
          if (x && Math.abs(x.scrollTop - top) > 1 && x.scrollHeight - x.clientHeight >= top - 1) x.scrollTop = top;
        };
        list.scrollTop = top; keep();
        if (root.requestAnimationFrame) { requestAnimationFrame(keep); requestAnimationFrame(function () { requestAnimationFrame(keep); }); }
        setTimeout(keep, 60);
      }
    }
  }
  function open(uid) {
    var s = S(), p = s && s.player;
    if (p && W() && ABAwaken.syncPlayer && ABAwaken.syncPlayer(p) && root.ASHBOUND.recalc) root.ASHBOUND.recalc();
    V.open = true; V.uid = uid; V.top = 0; renderPanel(true); }
  function close() { V.open = false; var el = panelEl(); if (el) el.remove(); }

  function onClick(ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest("[data-aba-open],[data-aba-close],#ab-awaken-panel") : null;
    if (!t) return;
    if (t.hasAttribute("data-aba-open")) { ev.preventDefault(); ev.stopPropagation(); open(t.getAttribute("data-aba-open")); return; }
    if (t.id === "ab-awaken-panel" || t.hasAttribute("data-aba-close")) { ev.preventDefault(); ev.stopPropagation(); close(); }
  }
  function onScroll(ev) {
    var t = ev.target;
    if (!V.open || !t || !t.classList || !t.classList.contains("abac-list") || !t.isConnected) return;
    /* Ignore a layout clamp that drops the list to the top; a player scrolling back up is still recorded. */
    if (t.scrollTop === 0 && V.top > 2 && t.scrollHeight - t.clientHeight < V.top - 2) return;
    V.top = t.scrollTop;
  }

  function css() {
    if (cssDone || !root.document) return; cssDone = true;
    var st = document.createElement("style"); st.id = "ab-awakencard-style";
    st.textContent = [
      ".aba-wrap{display:inline-flex;align-items:center}",
      ".detail.item-pop .aba-box{display:inline-flex;align-items:center;justify-content:center;gap:6px;margin:0;padding:1px 8px;min-height:20px;border-radius:5px;border:1px solid #a07a42;background:linear-gradient(180deg,rgba(74,44,22,.85),rgba(30,17,9,.9));color:#ffe2b0;cursor:pointer;touch-action:manipulation;box-shadow:inset 0 0 0 1px #2a1c10,0 0 6px rgba(255,150,60,.18)}",
      ".detail.item-pop .aba-box .aba-lab{font-family:'AB Marcellus',Georgia,serif;font-weight:400;letter-spacing:.06em;text-transform:uppercase;color:#ffd9a0;font-size:11.5px;white-space:nowrap}",
      ".detail.item-pop .aba-box .aw-pips{display:inline-flex;align-items:center;gap:3px}",
      ".detail.item-pop .aba-box .aw-pip{display:block;width:8px;height:8px;border-radius:50%;box-sizing:border-box;border:1.5px solid #8a5a2a;background:#2a1c12}",
      ".detail.item-pop .aba-box .aw-pip.on{background:#ffb35a;border-color:#ffd27a;box-shadow:0 0 4px rgba(255,179,90,.7)}",
      ".detail.item-pop .aba-box .aw-pip.half{background:linear-gradient(90deg,#ffb35a 50%,#2a1c12 50%);border-color:#d9772e}",
      ".detail.item-pop .aba-box .aba-more{color:#ffcf7a;font-size:11px;line-height:1}",
      ".detail.item-pop .detail-scroll .aba-s5{margin:3px 0 2px}",
      "#ab-awaken-panel{position:fixed;inset:0;z-index:130;background:rgba(4,3,2,.66);display:flex;align-items:center;justify-content:center;padding:calc(var(--safe-t,0px) + 6px) calc(var(--safe-r,0px) + 10px) calc(var(--safe-b,0px) + 6px) calc(var(--safe-l,0px) + 10px)}",
      "#ab-awaken-panel .abac-card{width:min(860px,100%);max-height:100%;box-sizing:border-box;display:flex;flex-direction:column;padding:5px 9px 7px;border-radius:6px;border:1px solid #a07a42;background:linear-gradient(180deg,rgba(46,28,14,.86),rgba(12,8,6,.94)),var(--ua-panel-bg,none);background-size:auto,192px 192px;box-shadow:0 0 0 2px #2a1c10,0 0 0 3px #7a5830,inset 0 0 26px rgba(0,0,0,.55),0 14px 40px rgba(0,0,0,.8);color:#f1e4c8;font:400 12.5px/1.25 'AB Marcellus',Georgia,serif;overflow:hidden}",
      "#ab-awaken-panel .abac-head{display:flex;align-items:center;gap:8px;padding-bottom:3px;border-bottom:1px solid rgba(200,150,80,.4);flex:0 0 auto}",
      "#ab-awaken-panel .abac-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:700 14.5px/1.2 'AB Cinzel',Georgia,serif;letter-spacing:.05em;color:#ffdca0;text-shadow:0 1px 1px #000,0 0 8px rgba(255,150,60,.35)}",
      "#ab-awaken-panel .abac-sum{flex:0 0 auto;color:#ffcf7a;font-size:12px}",
      "#ab-awaken-panel .abac-x{flex:0 0 auto;width:28px;height:26px;border-radius:4px;border:1px solid #8a6234;background:linear-gradient(#4a2c16,#241408);color:#ffe9c8;font-size:17px;line-height:1;cursor:pointer}",
      "#ab-awaken-panel .abac-list.cols{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:0 8px;align-content:start}",
      "#ab-awaken-panel .abac-list.cols .abac-choice{margin-top:2px}",
      "#ab-awaken-panel .abac-list{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding-top:3px}",
      "#ab-awaken-panel .abac-row{display:flex !important;gap:6px;align-items:flex-start;margin:1px 0;padding:1px 6px;border-radius:5px;border:1px solid rgba(138,98,52,.45);background:rgba(20,13,8,.55)}",
      "#ab-awaken-panel .abac-row.on{border-color:rgba(240,168,80,.75);background:linear-gradient(180deg,rgba(90,50,20,.45),rgba(30,17,9,.6))}",
      "#ab-awaken-panel .abac-row.on .abac-t{color:#ffe2a8}",
      "#ab-awaken-panel .abac-row.off .abac-t,#ab-awaken-panel .abac-row.off .abac-h{color:#cbbba4}",
      "#ab-awaken-panel .abac-row.cur{border-color:#ffd27a;box-shadow:0 0 9px rgba(255,190,90,.45),inset 0 0 10px rgba(255,170,70,.12)}",
      "#ab-awaken-panel .abac-n{flex:0 0 20px;height:20px;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:12px;border:1.5px solid #8a5a2a;background:#2a1c12;color:#c8b89a}",
      "#ab-awaken-panel .abac-row.on .abac-n{background:#ffb35a;border-color:#ffd27a;color:#2a1408}",
      "#ab-awaken-panel .abac-body{flex:1 1 auto;min-width:0}",
      "#ab-awaken-panel .abac-h{font-weight:700;color:#ffb877;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}",
      "#ab-awaken-panel .abac-state{font-weight:400;font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;color:#d8bd90}",
      "#ab-awaken-panel .abac-row.cur .abac-state{color:#ffe9a8}",
      "#ab-awaken-panel .abac-t{overflow-wrap:anywhere}",
      "#ab-awaken-panel .abac-st{color:#9fe08a;font-weight:400}",
      "#ab-awaken-panel .abac-list{line-height:1.18}",
      "@media (max-height:395px){#ab-awaken-panel .abac-list{font-size:11.5px;line-height:1.15}#ab-awaken-panel .abac-row{margin:1px 0;padding:0 6px}#ab-awaken-panel .abac-opt{margin:1px 0}}",
      "#ab-awaken-panel .abac-opt b{display:inline}",
      "#ab-awaken-panel .abac-choice{margin-top:4px;padding:3px 6px 4px;border-radius:6px;border:1px solid #7a5290;background:linear-gradient(180deg,rgba(58,30,70,.35),rgba(30,16,36,.35))}",
      "#ab-awaken-panel .abac-ch-h{font-weight:700;color:#e0b4ff}",
      "#ab-awaken-panel .abac-opt{display:block !important;margin:2px 0;padding:1px 6px;border-left:3px solid rgba(160,110,190,.35);color:#cfc0aa}",
      "#ab-awaken-panel .abac-opt.pick{border-left-color:#ffd27a;color:#ffe2a8;background:rgba(255,190,90,.08)}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-split] .detail-scroll{position:relative!important;display:block!important}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-split] .detail-scroll::after{content:'';display:block;height:var(--aba-h,0px);pointer-events:none}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-split] .detail-scroll::before{content:'';position:absolute;top:2px;left:50%;height:calc(var(--aba-h,0px) - 4px);border-left:1px solid rgba(200,150,80,.35);pointer-events:none}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-split] .detail-scroll > [data-aba-col]{position:absolute!important;margin:0!important;box-sizing:border-box!important;max-width:none!important;top:var(--aba-top)!important;left:var(--aba-left)!important;width:var(--aba-width)!important}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-split] .detail-scroll .unique-sig{padding-left:2px!important;padding-right:2px!important}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-split][data-aba-noflavor] .detail-scroll .le-flavor{display:none!important}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-split] .detail-scroll .le-imp-head{color:#d8bd90!important;opacity:1!important}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-split] .detail-scroll .u-range{color:#cbbba4!important}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-split] .detail-scroll .abs-lines{row-gap:0!important}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-split] .detail-scroll > .rw-block{display:block;margin:0!important}",
      "#ab-awaken-panel .abac-progress{margin:4px 0 5px;padding:0 6px;flex:0 0 auto;color:#ffe2a8}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-compact] .detail-scroll .unique-sig{max-width:100%!important;padding-left:2px!important;padding-right:2px!important}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-compact] .detail-scroll .unique-sig > .unique-sig-name{display:inline!important}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-compact] .detail-scroll .unique-sig:not([data-aba-s5='soul']):not([data-soul]) > .unique-sig-name::after{content:':'}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-compact] .detail-scroll .le-flavor{display:none!important}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-compact] .detail-scroll .le-imp-div{margin-top:3px!important;margin-bottom:3px!important}",
      "html.ua-ready :is(#panel,body) .detail.item-pop[data-aba-compact] .detail-scroll .u-range{color:#cbbba4!important}",
      "#ab-awaken-panel .abac-opt.alt{opacity:.9}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(st);
  }
  function init() {
    if (!root.document) return;
    document.addEventListener("click", onClick, true);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("keydown", function (e) { if (V.open && e.key === "Escape") { e.stopPropagation(); close(); } }, true);
    var mo = new MutationObserver(function () { schedule(); });
    mo.observe(document.body, { childList: true, subtree: true });
    schedule();
  }
  /* r368: a crowded single card uses the phone's width: stats and sockets on the left, unique effects on the right.
     Only CSS positions change; the original DOM order stays intact for sockets, runes and other card decorators. */
  function clearSplit(card) {
    if (!card || !card.hasAttribute("data-aba-split")) return;
    card.removeAttribute("data-aba-split");
    card.removeAttribute("data-aba-noflavor");
    var sc = card.querySelector(".detail-scroll");
    if (sc) sc.style.removeProperty("--aba-h");
    card.querySelectorAll("[data-aba-col]").forEach(function (e) {
      e.removeAttribute("data-aba-col");
      ["--aba-left", "--aba-top", "--aba-width"].forEach(function (k) { e.style.removeProperty(k); });
    });
  }
  function splitStale(card) {
    if (!card || !card.hasAttribute("data-aba-split")) return false;
    var sc = card.querySelector(".detail-scroll"); if (!sc) return false;
    return [].some.call(sc.children, function (e) {
      return e.hasAttribute("data-aba-col") === (getComputedStyle(e).display === "none");
    });
  }
  function splitCandidate(card) {
    if (!card || !card.querySelector("[data-aba-box]")) return false;
    var sc = card.querySelector(".detail-scroll"); if (!sc) return false;
    if (!sc.querySelector(":scope > .unique-sig")) return false;
    var inline = sc.querySelectorAll(":scope > .compare, :scope > .compare-dual");
    for (var i = 0; i < inline.length; i++) if (getComputedStyle(inline[i]).display !== "none") return false;
    return true;
  }
  function arrangeSplit(card) {
    var sc = card.querySelector(".detail-scroll"); if (!sc) return;
    card.setAttribute("data-aba-split", "1");
    var W = sc.clientWidth, gap = 12, col = (W - gap - 4) / 2;
    var ys = [2, 2], kids = [].slice.call(sc.children);
    function set(e, side, x, y, w) {
      e.setAttribute("data-aba-col", String(side));
      e.style.setProperty("--aba-left", x + "px");
      e.style.setProperty("--aba-top", y + "px");
      e.style.setProperty("--aba-width", typeof w === "number" ? w + "px" : w);
    }
    kids.forEach(function (e) {
      if (e.hasAttribute("data-aba-col") && getComputedStyle(e).display === "none") e.removeAttribute("data-aba-col");
    });
    var bases = kids.filter(function (e) { return e.classList.contains("le-base") && getComputedStyle(e).display !== "none"; });
    if (bases.length) {
      var widths = bases.map(function (e) { set(e, 0, 2, ys[0], "max-content"); return e.getBoundingClientRect().width; });
      var total = widths.reduce(function (a, b) { return a + b; }, 0);
      if (total + bases.length <= col && !card.hasAttribute("data-ib-readable")) {
        var x = 2 + (col - total) / 2, bh = 0;
        bases.forEach(function (e, i) {
          set(e, 0, x, ys[0], widths[i] + 1); x += widths[i];
          bh = Math.max(bh, e.getBoundingClientRect().height);
        });
        ys[0] += bh + 2;
      } else {
        bases.forEach(function (e) { set(e, 0, 2, ys[0], col); ys[0] += e.getBoundingClientRect().height + 1; });
      }
    }
    kids.forEach(function (e) {
      if (bases.indexOf(e) >= 0) return;
      if (getComputedStyle(e).display === "none") return;
      var side = e.matches(".unique-sig,.ttpc-cost,.ttpc-bonus,.le-flavor") ? 1 : 0;
      var x = 2 + side * (col + gap), w = col;
      var divider = e.classList.contains("le-imp-div");
      if (divider) { x += col * 0.15; w = col * 0.7; ys[side] += 3; }
      set(e, side, x, ys[side], w);
      ys[side] += e.getBoundingClientRect().height + (side ? 4 : 1) + (divider ? 3 : 0);
    });
    sc.style.setProperty("--aba-h", Math.ceil(Math.max(ys[0], ys[1])) + "px");
  }

  if (root.document) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init(); }
  root.ABAwakenCard = { prepare: prepare, clearSplit: clearSplit, splitStale: splitStale, splitCandidate: splitCandidate, arrangeSplit: arrangeSplit, open: open, close: close, decorate: decorate, view: V, panelHtml: panelHtml, rowsFor: rowsFor };
})(typeof window !== "undefined" ? window : globalThis);
