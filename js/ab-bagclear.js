/* v88n TTPC-123: Clear charms on the pack row. Salvages every unslotted bag charm that is not Keep,
   after one confirm that names the count and Charm Dust gained. Pouch, stash, and Keep are never touched.
   Data: data/salvage-protect.json clearCharms. Charm crafting is not built yet. */
(function (root) {
  "use strict";
  var pend = null, cssDone = false;
  function D() { return root.ASHBOUND_DATA || {}; }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function C() { return (D().salvageProtect || {}).clearCharms || {}; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fill(s, o) { return String(s || "").replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : m; }); }
  function css() {
    if (cssDone || !root.document) return;
    cssDone = true;
    var s = document.createElement("style");
    s.id = "ab-bagclear-style";
    s.textContent = [
      ".ab-cc-conf{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:80;min-width:min(320px,86vw);max-width:92vw;padding:12px 14px;border:1px solid #6a5438;border-radius:8px;background:#1a140e;color:#efe4cc;box-shadow:0 8px 28px rgba(0,0,0,.55)}",
      ".ab-cc-conf .nm{font-weight:700;margin-bottom:4px}",
      ".ab-cc-conf .mut{opacity:.8;margin:2px 0 8px}",
      ".ab-cc-conf .fbtns{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}",
      ".ab-cc-conf .fbtns button{min-height:44px;padding:8px 14px}"
    ].join("");
    (document.head || document.documentElement).appendChild(s);
  }
  function html() {
    css();
    var L = C().btn || "Clear charms";
    var out = '<button type="button" class="btn slim" data-act="clear-charms">' + esc(L) + "</button>";
    if (!pend || !pend.preview) return out;
    var pr = pend.preview, ask = fill(C().confirm || "Salvage {count} unslotted charms?", { count: pr.count });
    out += '<div class="ab-cc-conf" data-keep="clear-charms"><div class="nm">' + esc(ask) + "</div>";
    out += '<div class="mut">' + esc(C().get || "You get:") + " " + esc(pr.rangeText || pr.text || "") + "</div>";
    out += '<div class="fbtns"><button type="button" class="btn2 pri" data-act="clear-charms-yes">' + esc(C().yes || "Salvage them") + '</button>';
    out += '<button type="button" class="btn2" data-act="clear-charms-no">' + esc(C().no || "Cancel") + "</button></div></div>";
    return out;
  }
  function preview(p) { return root.ABForge && ABForge.previewCharms ? ABForge.previewCharms(p) : { count: 0 }; }
  function closeBox() {
    var s = S();
    if (s && s.ui) { s.ui.selected = null; s.ui.explain = null; }
  }
  function hook() {
    if (!root.ABLeGame) return;
    root.ABLeGame.HOOK = root.ABLeGame.HOOK || {};
    if (root.ABLeGame.HOOK["clear-charms"]) return;
    root.ABLeGame.HOOK["clear-charms"] = function (h) {
      var p = h && h.o && h.o.player;
      var pr = preview(p);
      if (!pr || !pr.count) return { toast: C().none || "No charms to clear.", kind: "bad", save: false };
      pend = { preview: pr };
      return { save: false };
    };
    root.ABLeGame.HOOK["clear-charms-no"] = function () {
      pend = null;
      return { toast: C().kept || "Kept.", kind: "good", save: false };
    };
    root.ABLeGame.HOOK["clear-charms-yes"] = function (h) {
      var p = h && h.o && h.o.player;
      pend = null;
      closeBox();
      var r = root.ABForge && ABForge.salvageCharms ? ABForge.salvageCharms(p) : { ok: false, toast: C().none || "No charms to clear." };
      if (r && !r.toast) r.toast = r.reason;
      return r;
    };
  }
  hook();
  if (root.document) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hook);
    else hook();
  }
  root.ABBagClear = { html: html, hook: hook };
})(typeof window !== "undefined" ? window : self);
