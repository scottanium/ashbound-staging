/* v89f (Scott pt1240u): the five class weapons (Kiln's Due, Mereheart, Rowmother, The Unspent Cut, The Unrung) have their own look,
   so they read as a different thing from Ashen uniques. They are still Ashen inside (Mythical floor, power rules); only how they LOOK changes.
   What you see: a white-core diamond badge in the corner of every item box (bag, stash, gear slots, charms, forge), a slowly turning
   prismatic ring around that box, a white name (no "Class Weapon · <Class>" chip; the card keeps a single Requires class line), a white / silver card frame, and on
   the ground a dark label with a silver border and a prismatic band sweeping round it, plus a tall white beam. Every colour family
   is already taken by another tier, so white + the turning prismatic ring is what no other tier has.
   Cost: the ring is one CSS element per box turning with transform only (no layout, no per-frame JS); the ground label border is one
   gradient per label per frame. LOW_FX and prefers-reduced-motion keep the ring still and the label border flat.
   Every colour, speed, size and word is data: data/uniques-ttpc120.json rules.look (this file), data/ui.json rarityGlow.tiers.classweapon
   (box glow and ground glow sprite), data/pickup.json groundLabels.special.kinds.classWeapon (ground label + beam). */
(function (root) {
  var done = false;
  function D() { return root.ASHBOUND_DATA || {}; }
  function rules() { var t = D().ttpc; return (t && t.rules) || {}; }
  function look() { return rules().look || {}; }
  function lowFx() { var c = root.ASHBOUND_CONFIG || {}; return !!c.LOW_FX; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function on() { return look().enabled !== false; }
  function isCW(it) {
    if (!it || !on()) return false;
    if (it.classWeapon) return true;
    return !!(root.ABLeFilter && ABLeFilter.isClassWeapon && ABLeFilter.isClassWeapon(it));
  }
  /* the weapon's own class (its data entry), not the class of whoever picked it up */
  function classId(it) {
    var U = D().uniques || [], id = it.uniqueId || it.id, i;
    for (i = 0; i < U.length; i++) if (U[i] && U[i].id === id && U[i].classId) return U[i].classId;
    return it.classId || "";
  }
  function className(it) { var n = rules().classNames || {}, c = classId(it); return n[c] || c || ""; }
  function fill(t, it) { return String(t || "").split("{class}").join(className(it)); }
  function title(it) { return fill(look().title || look().tag || "Class Weapon \u00b7 {class}", it); }
  /* where: "badge" = corner of an item box, "tip" = before the name on the card */
  function markHtml(it, where) {
    if (!isCW(it)) return "";
    css();
    var t = esc(title(it));
    return where === "badge" ? '<span class="cw-badge" data-cw="1" title="' + t + '" aria-hidden="true"></span>'
      : '<span class="cw-mark" data-cw="1" title="' + t + '" role="img" aria-label="' + t + '"></span>';
  }
  /* the chip under the name on the item card */
  function chipHtml(it) {
    if (!isCW(it)) return "";
    if (look().showChip === false) return ""; /* v89g (Scott t1261u): drop the Class Weapon · Class tag; Requires class stays on the card */
    css();
    return '<div class="cw-chip" data-cw-chip="1"><span class="cw-chip-dia" aria-hidden="true"></span>' + esc(fill(look().tag || "Class Weapon \u00b7 {class}", it)) + "</div>";
  }
  function glyph(it) { return isCW(it) ? (look().groundGlyph || "\u25c6") : ""; }
  function css() {
    if (done || !root.document) return; done = true;
    var L = look(), c = L.colors || {}, R = L.ring || {}, B = L.badge || {}, K = L.card || {}, N = L.chip || {};
    var core = c.core || "#fff", sil = c.silver || "#e9e6ff", dp = c.deep || "#12101e", nm = c.name || "#fff", halo = c.halo || "#b7a8ff";
    var sp = (c.spectrum && c.spectrum.length ? c.spectrum : ["#ff5d73", "#ffcf4a", "#5dffb0", "#4dc3ff", "#b97dff"]);
    var anim = !lowFx() && R.animate !== false, w = R.widthPx || 2.5;
    var conic = "conic-gradient(from 0deg," + sp.concat([sp[0]]).map(function (x, i, a) { return x + " " + Math.round(i * 100 / (a.length - 1)) + "%"; }).join(",") + ")";
    var dia = "background:radial-gradient(circle at 38% 34%," + core + " 0 28%,rgba(255,255,255,0) 62%)," + conic + ";box-shadow:0 0 " + (B.haloPx || 4) + "px " + halo + ";transform:rotate(45deg);display:inline-block;flex:none;";
    var s = [];
    s.push(".cw-mark{" + dia + "width:" + (B.tipPx || 8) + "px;height:" + (B.tipPx || 8) + "px;margin:0 8px 0 3px;vertical-align:middle;position:relative;top:-1px}");
    s.push(".cw-badge{" + dia + "position:absolute;left:" + (B.inset || 4) + "px;bottom:" + (B.inset || 4) + "px;width:" + (B.px || 8) + "px;height:" + (B.px || 8) + "px;z-index:3}");
    s.push(".detail-ico .cw-badge{left:3px;bottom:3px}");
    /* turning ring: the box overlay (data/ui.json rarityGlow.tiers.classweapon.fx) is masked down to a thin ring; a big square
       prismatic conic gradient turns behind the mask with transform only (no layout, no JS per frame). */
    s.push(".rg-fx.rg-classweapon{padding:" + w + "px;-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);mask-composite:exclude;z-index:3}");
    s.push(".rg-fx.rg-classweapon::before{content:'';position:absolute;inset:auto;left:50%;top:50%;width:" + (R.sizePct || 480) + "%;aspect-ratio:1/1;margin:0;translate:-50% -50%;background:" + conic + ";" +
      (anim ? "animation:abCwSpin " + (R.periodS || 5) + "s linear infinite;will-change:transform;" : "") + "}");
    s.push(".rg-fx.rg-classweapon::after{display:none}");
    if (anim) s.push("@keyframes abCwSpin{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){.rg-fx.rg-classweapon::before{animation:none !important}}");
    /* the item card */
    s.push(".detail-name:has(.cw-mark) strong{color:" + nm + " !important;text-shadow:0 0 " + (K.nameGlowPx || 6) + "px " + hexA(halo, 0.9) + "}");
    s.push(".cw-chip{display:inline-flex;align-items:center;gap:6px;margin:2px 0 3px;padding:1px 9px 1px 6px;border-radius:9px;font-weight:700;font-size:" + (N.fontEm || 0.88) + "em;letter-spacing:.02em;color:" + nm + ";" +
      "border:1.5px solid transparent;background:linear-gradient(" + hexA(dp, 0.92) + "," + hexA(dp, 0.92) + ") padding-box," + conic + " border-box;box-shadow:0 0 6px " + hexA(halo, 0.45) + "}");
    s.push(".cw-chip-dia{width:7px;height:7px;transform:rotate(45deg);background:radial-gradient(circle at 38% 34%," + core + " 0 30%,rgba(255,255,255,0) 64%)," + conic + ";flex:none}");
    if (K.frame !== false) s.push(':is(#panel,body) #detail[data-rk~="family-unique"]:has(.cw-mark){box-shadow:0 0 0 1.2px ' + core + ',0 0 0 3.2px rgba(10,8,18,.92),0 0 0 4.7px ' + sil + ',0 0 ' + (K.glowPx || 16) + 'px ' + hexA(halo, K.glowAlpha || 0.4) + ',0 3px 10px rgba(0,0,0,.5) !important}');
    var st = root.document.createElement("style"); st.id = "ab-classlook-style"; st.textContent = s.join("\n");
    (root.document.head || root.document.documentElement).appendChild(st);
  }
  function hexA(h, a) {
    var m = /^#?([0-9a-f]{6})$/i.exec(h || ""); if (!m) return h;
    var n = parseInt(m[1], 16); return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  root.ABClassLook = { isCW: isCW, on: on, markHtml: markHtml, chipHtml: chipHtml, glyph: glyph, className: className, title: title, look: look, css: css };
})(typeof window !== "undefined" ? window : self);
