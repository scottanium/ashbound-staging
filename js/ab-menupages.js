/* v94b N-MenuPages (Scott Dec 21, t1958u): the long scrolling Options/Pause Menu sheet becomes clickable pages
   (Play / Display & HUD / Audio / Save & Test) so players tap between pages instead of scrolling a tall sheet on phone.
   Works on the rendered menu DOM (moves nodes, never recreates buttons), so every existing control and its handler stays,
   including N-FilterTab: on staging the Loot Filter button stays right after Test Grounds; on live it stays in its spot. */
(function (root) {
  "use strict";
  var doc = root.document; if (!doc) return;
  var PAGES = [["play", "Play"], ["display", "Display & HUD"], ["audio", "Audio"], ["save", "Save & Test"]];
  var cur = "play", busy = false;
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function css() {
    if (doc.getElementById("ab-menupages-style")) return;
    var s = doc.createElement("style"); s.id = "ab-menupages-style";
    s.textContent = [
      "#panel .mp-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;margin:0 0 6px}",
      "#panel .mp-tabs .mp-tab{min-height:30px;padding:0 4px;border-radius:4px;border:1px solid #6b4d2a;background:linear-gradient(#2e2117,#1a120c);color:#cdb898;font:400 12px/1 'AB Marcellus',Georgia,serif;letter-spacing:.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}",
      "#panel .mp-tabs .mp-tab.is-on{border-color:#d0904a;background:linear-gradient(#6a3a18,#3a2010);color:#ffe9c8;box-shadow:0 0 8px rgba(255,140,60,.25)}",
      "#panel .mp-page{display:flex;flex-direction:column;gap:6px}",
      "#panel .mp-page[hidden]{display:none !important}",
      "#panel .mp-page .ab-menu-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}",
      "#panel .mp-page .row{display:flex;gap:6px;flex-wrap:wrap}",
      "#panel .mp-page .row > .btn{flex:1 1 0;min-width:0}",
      "#panel .mp-page > .btn, #panel .mp-page .ab-menu-grid > .btn{width:100%}",
      "#panel .mp-page details.ab-menu-fold{margin-top:2px}",
      "#panel .mp-page textarea#backup-text{min-height:44px}",
      /* compact pages: smaller gaps, save page in two columns so it fits without scrolling */
      "#panel .mp-page{gap:4px}",
      "#panel .mp-page .ab-menu-grid{gap:4px}",
      "#panel .mp-page .btn{min-height:32px}",
      "#panel .mp-page[data-mp-page=save]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 6px;align-content:start}",
      "#panel .mp-page[data-mp-page=save][hidden]{display:none !important}",
      "#panel .mp-page[data-mp-page=save] > *{min-width:0;margin:0}",
      "#panel .mp-page[data-mp-page=save] > :is(.row, .ab-buildcode, details.mp-bc, textarea, input[type=file]){grid-column:1 / -1}",
      "#panel .mp-page[data-mp-page=save] > span[data-ab-save-status]{grid-column:1 / -1;text-align:center;font-size:11px}",
      "#panel .mp-page details.ab-menu-fold > summary{min-height:32px !important;margin-top:0 !important}",
      "#panel .mp-page .ab-buildcode{font-size:12px}",
      "#panel .mp-page[data-mp-page=save] > span[data-ab-save-status]{grid-column:auto;align-self:center;text-align:left;padding-left:6px}",
      "#panel .mp-page details.mp-bc > .ab-buildcode{margin:4px 0 0}" ,,
      "#panel .mp-tabs{margin-bottom:4px}"
    ].join("\n");
    (doc.head || doc.documentElement).appendChild(s);
  }
  function pageOf(el) {
    var act = el.getAttribute && el.getAttribute("data-act");
    if (el.matches && el.matches("details.ab-menu-fold, textarea#backup-text")) return "save";
    if (el.id === "backup-text") return "save";
    if (el.querySelector && el.querySelector("button[data-act=download-save], #backup-text")) return "save";
    if (el.matches && el.matches("label.slider")) return "audio";
    if (el.id === "btn-menu-sound") return "audio";
    if (act) {
      if (/^(overhead-bars|auto-move|targeting|hand)$/.test(act)) return "play";
      if (/^(particles|text-size|colorblind|shake|gfx|tod|fps|hitfx|dmg-numbers|drop-confirm|debuff)/.test(act)) return "display";
      if (/^(sound|mute)$/.test(act)) return "audio";
      if (/^(copy-save|pick-file|save|return|title|tt-|download-save|import)/.test(act)) return "save";
    }
    if (el.querySelector && el.querySelector("[data-hudedit-open]")) return "display";
    if (el.querySelector && el.querySelector("#btn-menu-sound")) return "audio";
    return "save";
  }
  function isMenu(panel) {
    var st = S(); if (!st || !st.ui || st.ui.panel !== "menu") return false;
    var h = panel.querySelector(".panel-head h2"); return !!h && /^\s*Menu\s*$/.test(h.textContent || "");
  }
  function layout() {
    var panel = doc.getElementById("panel"); if (!panel || panel.classList.contains("hidden") || !isMenu(panel)) return;
    var body = panel.querySelector(".panel-body"); if (!body || body.querySelector(":scope > .mp-tabs")) return;
    var stack = body.querySelector(":scope > .stack"); if (!stack) return;
    busy = true;
    try {
      css();
      var pages = {}, tabs = doc.createElement("div"); tabs.className = "mp-tabs"; tabs.setAttribute("role", "tablist");
      PAGES.forEach(function (p) {
        var b = doc.createElement("button"); b.type = "button"; b.className = "mp-tab"; b.setAttribute("role", "tab"); b.dataset.mpTab = p[0]; b.textContent = p[1]; tabs.appendChild(b);
        var d = doc.createElement("div"); d.className = "mp-page"; d.dataset.mpPage = p[0]; pages[p[0]] = d;
      });
      // top row: Resume (+ sound button goes to Audio)
      var kids = Array.prototype.slice.call(stack.children);
      kids.forEach(function (el) {
        if (el.classList.contains("row") && el.querySelector('[data-act="close"]')) {
          var snd = el.querySelector("#btn-menu-sound");
          pages.play.appendChild(el);
          if (snd) pages.audio.appendChild(snd);
          return;
        }
        if (el.classList.contains("ab-menu-grid")) {
          Array.prototype.slice.call(el.children).forEach(function (c) {
            var pg = pageOf(c), g = pages[pg]._grid;
            if (!g) { g = doc.createElement("div"); g.className = "ab-menu-grid"; pages[pg].appendChild(g); pages[pg]._grid = g; }
            g.appendChild(c);
          });
          return;
        }
        if (el.classList.contains("ab-buildcode") && !el.parentElement.closest("details.mp-bc")) {
          var dt = doc.createElement("details"); dt.className = "ab-menu-fold mp-bc"; dt.dataset.fold = "buildCode";
          var sm = doc.createElement("summary"); sm.setAttribute("style", "cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;min-height:32px;padding:0 12px;border:1px solid rgba(200,160,100,.45);border-radius:9px;font:700 14px/1 Georgia,serif;letter-spacing:.04em;text-transform:uppercase;color:#e8c890");
          var h3 = el.querySelector("h3"); sm.innerHTML = "<span>" + ((h3 && h3.textContent) || "Build code") + "</span><span aria-hidden=\"true\">&#9662;</span>";
          if (h3) h3.style.display = "none";
          dt.open = !!((root.__abMenuFold || {}).buildCode);
          dt.appendChild(sm); dt.appendChild(el); pages.save.appendChild(dt); return;
        }
        pages[pageOf(el)].appendChild(el);
      });
      Array.prototype.slice.call(body.children).forEach(function (el) {
        if (el === stack) return;
        pages[pageOf(el)].appendChild(el);
      });
      body.insertBefore(tabs, stack);
      PAGES.forEach(function (p) { body.insertBefore(pages[p[0]], stack); });
      stack.remove();
      show(cur);
    } finally { busy = false; }
  }
  function show(id) {
    var panel = doc.getElementById("panel"); if (!panel) return;
    cur = id;
    panel.querySelectorAll(".mp-page").forEach(function (p) { p.hidden = p.dataset.mpPage !== id; });
    panel.querySelectorAll(".mp-tab").forEach(function (b) { var on = b.dataset.mpTab === id; b.classList.toggle("is-on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
  }
  doc.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("#panel .mp-tab"); if (!b) return;
    e.preventDefault(); e.stopPropagation(); show(b.dataset.mpTab);
  }, true);
  function watch() {
    var panel = doc.getElementById("panel"); if (!panel) { root.setTimeout(watch, 300); return; }
    new MutationObserver(function () { if (!busy) layout(); }).observe(panel, { childList: true, subtree: true });
    layout();
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", watch); else watch();
  root.ABMenuPages = { show: show, page: function () { return cur; }, relayout: layout };
})(typeof window !== "undefined" ? window : globalThis);
