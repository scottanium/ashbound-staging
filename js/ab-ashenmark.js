/* v84o (TTPC-51): small ember tier marker for Ashen (Mythical-tier) uniques. Ashen uniques lost their "Ashen " name prefix
   (each has its own name now), so a glowing ember dot marks them: before the name in the tooltip, in a corner of the icon in the
   bag / gear slots / tooltip icon, and a glyph before the ground label. Look and labels: data/ui.json "ashenMark". */
(function (root) {
  var done = false;
  function cfg() { var u = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}; return u.ashenMark || {}; }
  function isAshen(it) {
    if (!it) return false;
    if (root.ABAshen && ABAshen.isAshen) return !!ABAshen.isAshen(it);
    return !!it.ashen;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  /* the Ashen rarity glow (data/ui.json rarityGlow tiers.ashen, same recipe as js/ab-rarityglow.js shadows) so the tint keeps it */
  function glow() {
    var G = root.ABRarityGlow, gc = G && G.cfg ? G.cfg() : null, t = gc && gc.tiers ? gc.tiers.ashen : null;
    if (!t || gc.enabled === false) return "drop-shadow(1px 0 0 #050302) drop-shadow(-1px 0 0 #050302) drop-shadow(0 1px 0 #050302) drop-shadow(0 -1px 0 #050302) drop-shadow(0.8px 0.8px 0 #050302) drop-shadow(-0.8px 0.8px 0 #050302) drop-shadow(0.8px -0.8px 0 #050302) drop-shadow(-0.8px -0.8px 0 #050302)";
    var col = G.colorOf ? G.colorOf("ashen") : "#ff9a3a", a = t.alpha != null ? t.alpha : 0.8, hexA = function (h, al) { var m = /^#?([0-9a-f]{6})$/i.exec(h || ""); if (!m) return h; var n = parseInt(m[1], 16); return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + al + ")"; };
    var s = ["drop-shadow(1px 0 0 #050302) drop-shadow(-1px 0 0 #050302) drop-shadow(0 1px 0 #050302) drop-shadow(0 -1px 0 #050302) drop-shadow(0.8px 0.8px 0 #050302) drop-shadow(-0.8px 0.8px 0 #050302) drop-shadow(0.8px -0.8px 0 #050302) drop-shadow(-0.8px -0.8px 0 #050302)"];
    if (t.inner) s.push("drop-shadow(0 0 " + (t.innerPx || 1) + "px " + t.inner + ")");
    if (t.ring) s.push("drop-shadow(0 0 " + t.ring + "px " + col + ")");
    s.push("drop-shadow(0 0 " + (t.px || 3) + "px " + hexA(col, a) + ")");
    return s.join(" ");
  }
  function css() {
    if (done || !root.document) return; done = true;
    var c = cfg(), col = c.colors || {}, core = col.core || "#fff1c2", mid = col.mid || "#ff9a3a", edge = col.edge || "#c8360f", halo = col.halo || "rgba(255,110,30,.85)";
    var ball = "background:radial-gradient(circle at 40% 38%," + core + " 0 18%," + mid + " 45%," + edge + " 78%,rgba(120,20,0,.9) 100%);box-shadow:0 0 " + (c.haloPx || 4) + "px " + halo + ";border-radius:50%;display:inline-block;flex:none;pointer-events:none;";
    var s = root.document.createElement("style"); s.id = "ab-ashenmark-style";
    s.textContent =
      ".ember-mark{" + ball + "width:" + (c.tipPx || 9) + "px;height:" + (c.tipPx || 9) + "px;margin-right:6px;vertical-align:middle;position:relative;top:-1px}" +
      ".ember-badge{" + ball + "position:absolute;left:" + (c.badgeInset || 3) + "px;bottom:" + (c.badgeInset || 3) + "px;width:" + (c.badgePx || 7) + "px;height:" + (c.badgePx || 7) + "px;z-index:3}" +
      ".detail-ico .ember-badge{left:1px;bottom:1px}" +
      /* v87h (Scott t864u): ember-grey tint on the icon next to an Ashen badge, and the letter chip */
      (c.tint ? "*:has(> .ember-badge) img.item-ico, *:has(> .ember-badge) svg.item-ico, *:has(> .ember-badge) .ico canvas{filter:" + c.tint + " " + glow() + " !important}" : "") +
      (c.letter ? ".ember-badge.ember-letter{width:" + (c.letterPx || 12) + "px;height:" + (c.letterPx || 12) + "px;font:bold " + Math.round((c.letterPx || 12) * 0.75) + "px/" + (c.letterPx || 12) + "px sans-serif;color:#2a1206;text-align:center;letter-spacing:0;text-shadow:0 0 1px #fff3}" : "");
    (root.document.head || root.document.documentElement).appendChild(s);
  }
  function html(it, where) {
    var c = cfg();
    if (root.ABClassLook && ABClassLook.isCW(it)) return ABClassLook.markHtml(it, where); /* v89f: class weapons have their own mark */
    if (c.enabled === false || !isAshen(it)) return "";
    css();
    var t = esc(c.title || "Ashen \u00b7 Mythical tier");
    return where === "badge" ? '<span class="ember-badge' + (c.letter ? " ember-letter" : "") + '" data-ashen="1" title="' + t + '" aria-hidden="true">' + (c.letter ? esc(c.letter) : "") + "</span>"
      : '<span class="ember-mark" title="' + t + '" role="img" aria-label="' + t + '"></span>';
  }
  function glyph(it) {
    var c = cfg();
    if (root.ABClassLook && ABClassLook.isCW(it)) return ABClassLook.glyph(it); /* v89f */
    return c.enabled === false || !isAshen(it) ? "" : (c.groundGlyph || "\u2726");
  }
  root.ABAshenMark = { html: html, glyph: glyph, isAshen: isAshen, cfg: cfg };
})(typeof window !== "undefined" ? window : self);
