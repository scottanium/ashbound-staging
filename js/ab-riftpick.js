/* v93o (rift ladder to 100): Rift stone tier picker in bands. data/ui.json riftPanel.bands (size 10, label "{a}-{b}").
   index.html sc() asks ABRiftPick.range(openMax) for the tiers to list and puts ABRiftPick.bandsHtml(openMax) above them;
   the band buttons (data-act="rift-band") set ui.riftBand. A freshly opened stone shows the band with the highest open tier;
   the picked band is kept while the panel stays open (the list keeps its scroll) and forgotten when it closes. */
(function (root) {
  "use strict";
  function U() { var d = root.ASHBOUND_DATA || {}; return ((d.ui || {}).riftPanel || {}).bands || {}; }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function N() { return root.ABPower && ABPower.riftTiers ? ABPower.riftTiers() : 12; }
  function size() { var b = U(); return b.enabled === false ? N() : Math.max(1, (b.size | 0) || 10); }
  function count() { return Math.max(1, Math.ceil(N() / size())); }
  function curBand(openMax) { return Math.floor((Math.max(1, Math.min(N(), openMax || 1)) - 1) / size()); }
  function band(openMax) {
    var s = S(), k = s && s.ui ? s.ui.riftBand : null;
    if (k == null || !(k >= 0) || k >= count()) k = curBand(openMax);
    return k;
  }
  function range(openMax) {
    if (count() <= 1) return [1, N()];
    var a = band(openMax) * size() + 1;
    return [a, Math.min(N(), a + size() - 1)];
  }
  function fill(t, o) { return String(t).replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : m; }); }
  function bandsHtml(openMax) {
    if (count() <= 1) return "";
    var k = band(openMax), cur = curBand(openMax), out = [], lab = U().label || "{a}-{b}";
    for (var i = 0; i < count(); i++) {
      var a = i * size() + 1, b = Math.min(N(), a + size() - 1);
      out.push('<button class="rift-band' + (i === k ? " is-sel" : "") + (a > openMax ? " is-locked" : "") + (i === cur ? " is-cur" : "") + '" type="button" data-act="rift-band" data-band="' + i + '" aria-pressed="' + (i === k) + '">' + fill(lab, { a: a, b: b }) + "</button>");
    }
    return '<div class="rift-bands" role="group" aria-label="' + (U().aria || "Tier bands") + '">' + out.join("") + "</div>";
  }
  function pick(k) { var s = S(); if (s && s.ui) s.ui.riftBand = Math.max(0, Math.min(count() - 1, k | 0)); return { save: false }; }
  /* forget the picked band once the stone panel closes, so the next open starts on the highest open tier */
  setInterval(function () { var s = S(); if (s && s.ui && s.ui.panel !== "rift" && s.ui.riftBand != null) s.ui.riftBand = null; }, 400);
  if (root.document) {
    var st = document.createElement("style");
    st.textContent = ".rift-bands{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:4px;margin:2px 0 6px;flex:none}" +
      ".rift-band{min-height:32px;padding:2px 0;font-size:11px;font-weight:600;line-height:1.1;letter-spacing:0;color:var(--ink,#e9dcc4);background:rgba(40,28,22,.72);border:1px solid rgba(182,164,143,.35);border-radius:6px;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;cursor:pointer}" +
      ".rift-band.is-sel{border-color:var(--ember-2,#e9a25a);color:#fff3df;background:rgba(120,52,24,.8);box-shadow:inset 0 0 0 1px rgba(233,162,90,.45)}" +
      ".rift-band.is-locked{opacity:.45}" +
      ".rift-band.is-cur:not(.is-sel){border-color:rgba(233,162,90,.6)}";
    (document.head || document.documentElement).appendChild(st);
  }
  root.ABRiftPick = { range: range, bandsHtml: bandsHtml, pick: pick, band: band, size: size, count: count };
})(typeof window !== "undefined" ? window : self);
