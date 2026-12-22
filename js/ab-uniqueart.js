/* v94b TTPC-267 (MASTER-LIST LATER, Dec 1): living animated art for Unique and Ashen Unique items, and an
   Ashen / Awakened look that clearly outshines Fabled.
   - Unique: subtle ember-mote shimmer, slow breathing heat-sheen and a rune-border glint on the icon
     (pack, stash, worn gear doll, vendor, Bench, item card header).
   - Ashen Unique (Mythical tier, "Ashen awake"): warm molten ash-gold / obsidian gilded filigree frame with corner
     studs, pulsing inner ember-vein sheen and rising ember sparks, on the icon slots AND around the item card.
   Everything is CSS keyframes on opacity / transform / background-position (compositor friendly). No canvas work,
   no per-frame JS, no re-bakes. LOW_FX (config LOW_FX, ?lowfx=1, settings lowFx / particles low / gfx low) and
   prefers-reduced-motion pause every animation but keep the static richer Ashen frame.
   Overlays are <i class="lu-live"> spans added by ABRarityGlow.iconHtml (same hook as the rarity fx overlay), so
   they are part of the normal render and never touch scroll positions. They are pointer-events:none and clipped
   to their box, so item boxes keep 0px overflow. */
(function (root) {
  "use strict";
  var done = false;
  function isAshen(it) {
    if (root.ABAshenMark && ABAshenMark.isAshen) return !!ABAshenMark.isAshen(it);
    return !!(it && (it.ashen || (typeof (it.uniqueId || it.id) === "string" && String(it.uniqueId || it.id).indexOf("ashen_") === 0)));
  }
  function isUnique(it) {
    if (!it) return false;
    if (root.ABClassLook && ABClassLook.isCW && ABClassLook.isCW(it)) return false; /* class weapons keep their own white look */
    if (root.ABCraft && ABCraft.isUnique) return !!ABCraft.isUnique(it);
    return it.rarity === "unique" || !!it.uniqueId;
  }
  function kindOf(it) {
    if (!it) return null;
    if (isAshen(it)) return "ashen";
    return isUnique(it) ? "unique" : null;
  }
  function lowFx() {
    var c = root.ASHBOUND_CONFIG || {};
    if (c.LOW_FX) return true;
    try { if (/(?:^|[?&])lowfx=1(?:&|$)/.test(root.location && location.search || "")) return true; } catch (e) {}
    var s = root.ASHBOUND && ASHBOUND.state, st = s && s.settings;
    if (st && (st.lowFx || st.particles === "low" || st.particles === "off" || st.gfx === "low")) return true;
    return false;
  }
  function syncLow() {
    if (!root.document || !document.body) return;
    document.body.classList.toggle("ab-lu-low", lowFx());
  }
  var SPARKS = '<b class="lu-spark"></b><b class="lu-spark lu-s2"></b><b class="lu-spark lu-s3"></b>';
  function iconHtml(it) {
    var k = kindOf(it);
    if (!k) return "";
    css();
    if (k === "ashen") return '<i class="lu-live lu-ashen" data-lu="ashen" aria-hidden="true"><b class="lu-frame"></b><b class="lu-vein"></b>' + SPARKS + "</i>";
    return '<i class="lu-live lu-unique" data-lu="unique" aria-hidden="true"><b class="lu-sheen"></b><b class="lu-mote"></b><b class="lu-glint"></b></i>';
  }
  /* card-level overlay: Ashen cards get the gilded filigree frame + rising sparks around the whole card */
  function cardHtml(it) {
    if (kindOf(it) !== "ashen") return "";
    css();
    return '<i class="lu-card lu-ashen" data-lu-card="ashen" aria-hidden="true"><b class="lu-frame"></b>' + SPARKS + "</i>";
  }
  function css() {
    if (done || !root.document) return; done = true;
    var o = [];
    o.push(".lu-live{position:absolute;inset:0;pointer-events:none;z-index:2;border-radius:inherit;overflow:hidden;display:block}");
    o.push(".lu-live>b,.lu-card>b{position:absolute;pointer-events:none;display:block}");
    /* keep badges above the living overlay */
    o.push(".ember-badge,.cw-badge,.family-badge,.sockdots,.rpip{z-index:3}");
    /* ---- Unique: breathing heat-sheen, ember motes, rune-border glint ---- */
    o.push(".lu-unique .lu-sheen{inset:0;background:radial-gradient(ellipse at 50% 62%,rgba(255,150,60,.34) 0,rgba(255,110,40,.14) 42%,rgba(255,90,30,0) 72%);mix-blend-mode:screen;animation:abLuBreathe 3.6s ease-in-out infinite;will-change:opacity}");
    o.push(".lu-unique .lu-mote{inset:0;opacity:.85;background:" +
      "radial-gradient(circle,rgba(255,214,140,.95) 0 1px,rgba(255,160,60,0) 2.2px) 22% 78%/5px 5px no-repeat," +
      "radial-gradient(circle,rgba(255,190,110,.9) 0 1px,rgba(255,140,50,0) 2.2px) 64% 86%/5px 5px no-repeat," +
      "radial-gradient(circle,rgba(255,230,170,.9) 0 .9px,rgba(255,170,70,0) 2px) 44% 70%/5px 5px no-repeat;" +
      "animation:abLuMote 4.2s ease-in-out infinite;will-change:transform,opacity}");
    o.push(".lu-unique .lu-glint{inset:1px;border-radius:inherit;padding:1px;" +
      "background:linear-gradient(120deg,rgba(255,226,150,0) 30%,rgba(255,236,190,.95) 50%,rgba(255,226,150,0) 70%) 0 0/300% 100% no-repeat;" +
      "-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);mask-composite:exclude;" +
      "animation:abLuGlint 5.2s linear infinite;will-change:background-position}");
    /* ---- Ashen: gilded filigree frame (molten ash-gold on obsidian), ember-vein sheen, rising sparks ---- */
    var gold = "#f3c46a", goldHi = "#fff0c0", obs = "rgba(8,5,4,.92)";
    function filigree(inset) {
      var st = [];
      /* corner studs */
      [["left","top"],["right","top"],["left","bottom"],["right","bottom"]].forEach(function (c) {
        st.push("radial-gradient(circle," + goldHi + " 0 1.2px," + gold + " 1.4px 2.4px,rgba(40,20,6,.9) 2.6px 3.2px,rgba(0,0,0,0) 3.4px) " + c[0] + " 1px " + c[1] + " 1px/6px 6px no-repeat");
      });
      return st.join(",");
    }
    function cardCorners() {
      var L = [], len = 26, th = 3, inn = 5;
      var g = "linear-gradient(" + goldHi + "," + gold + ")";
      [["left","top"],["right","top"],["left","bottom"],["right","bottom"]].forEach(function (c) {
        var p = c[0] + " " + inn + "px " + c[1] + " " + inn + "px";
        L.push(g + " " + p + "/" + len + "px " + th + "px no-repeat");
        L.push(g + " " + p + "/" + th + "px " + len + "px no-repeat");
        L.push("radial-gradient(circle," + goldHi + " 0 2.2px," + gold + " 2.4px 3.6px,rgba(30,14,5,.95) 3.8px 4.6px,rgba(0,0,0,0) 4.8px) " + c[0] + " " + (inn + 2) + "px " + c[1] + " " + (inn + 2) + "px/10px 10px no-repeat");
      });
      return L.join(",");
    }
    o.push(".lu-ashen .lu-frame{inset:0;border-radius:inherit;background:" + filigree() + ";" +
      "box-shadow:inset 0 0 0 1px " + obs + ",inset 0 0 0 2px " + gold + ",inset 0 0 0 3px rgba(60,28,8,.9),inset 0 0 0 4px rgba(255,214,130,.55),inset 0 0 9px rgba(255,120,30,.45)}");
    o.push(".lu-ashen .lu-vein{inset:3px;border-radius:inherit;mix-blend-mode:screen;" +
      "background:radial-gradient(ellipse at 50% 70%,rgba(255,170,60,.42) 0,rgba(255,100,30,.18) 45%,rgba(255,80,20,0) 75%)," +
      "linear-gradient(115deg,rgba(255,200,110,0) 36%,rgba(255,226,160,.55) 50%,rgba(255,200,110,0) 64%) 0 0/280% 100% no-repeat;" +
      "animation:abLuVein 2.6s ease-in-out infinite,abLuVeinSweep 4.8s linear infinite;will-change:opacity,background-position}");
    o.push(".lu-ashen .lu-spark{bottom:2px;width:2px;height:2px;border-radius:50%;background:#ffd08a;box-shadow:0 0 3px 1px rgba(255,140,40,.9);opacity:0;animation:abLuSpark 2.4s ease-out infinite;will-change:transform,opacity}");
    o.push(".lu-ashen .lu-spark{left:24%}.lu-ashen .lu-s2{left:52%;animation-delay:-.8s;animation-duration:2.9s}.lu-ashen .lu-s3{left:76%;animation-delay:-1.6s;animation-duration:2.1s}");
    /* Ashen item card: gilded filigree frame around the whole card + sparks rising inside it */
    o.push(".detail.item-pop{position:relative}");
    o.push(".lu-card{position:absolute;inset:0;pointer-events:none;z-index:4;border-radius:inherit;overflow:hidden;display:block}");
    o.push(".lu-card .lu-frame{inset:0;border-radius:inherit;background:" + cardCorners() + ";" +
      "box-shadow:inset 0 0 0 1.5px " + obs + ",inset 0 0 0 3.5px " + gold + ",inset 0 0 0 5px rgba(30,14,5,.95),inset 0 0 0 6px rgba(255,170,70,.75),inset 0 0 22px rgba(255,110,30,.55),inset 0 0 3px rgba(255,230,170,.8)}");
    o.push(".lu-card .lu-spark{width:3px;height:3px;bottom:8px;box-shadow:0 0 5px 1.5px rgba(255,140,40,.95)}");
    o.push(".lu-card .lu-spark{animation-name:abLuSparkCard}@keyframes abLuSparkCard{0%{transform:translateY(0) scale(.7);opacity:0}18%{opacity:1}100%{transform:translateY(-70px) scale(1);opacity:0}}");
    o.push(".lu-card .lu-spark{left:12%}.lu-card .lu-s2{left:86%}.lu-card .lu-s3{left:50%}");
    o.push(".detail.item-pop:has(> .lu-card){box-shadow:0 0 0 1px rgba(10,6,4,.95),0 0 10px rgba(255,150,50,.7),0 0 26px rgba(255,100,20,.45),0 3px 10px rgba(0,0,0,.55) !important;animation:abLuCardGlow 2.6s ease-in-out infinite}");
    o.push("@keyframes abLuCardGlow{0%,100%{box-shadow:0 0 0 1px rgba(10,6,4,.95),0 0 8px rgba(255,150,50,.5),0 0 20px rgba(255,100,20,.3),0 3px 10px rgba(0,0,0,.55)}50%{box-shadow:0 0 0 1px rgba(10,6,4,.95),0 0 14px rgba(255,170,70,.85),0 0 32px rgba(255,110,25,.55),0 3px 10px rgba(0,0,0,.55)}}");
    o.push("body.ab-lu-low .detail.item-pop:has(> .lu-card){animation:none !important}");
    o.push("@media (prefers-reduced-motion:reduce){.detail.item-pop:has(> .lu-card){animation:none !important}}");
    /* keyframes */
    o.push("@keyframes abLuBreathe{0%,100%{opacity:.35}50%{opacity:1}}");
    o.push("@keyframes abLuMote{0%{transform:translateY(10%);opacity:0}25%{opacity:.9}100%{transform:translateY(-45%);opacity:0}}");
    o.push("@keyframes abLuGlint{0%{background-position:160% 0}55%,100%{background-position:-60% 0}}");
    o.push("@keyframes abLuVein{0%,100%{opacity:.45}50%{opacity:1}}");
    o.push("@keyframes abLuVeinSweep{0%{background-position:150% 0,150% 0}60%,100%{background-position:-50% 0,-50% 0}}");
    o.push("@keyframes abLuSpark{0%{transform:translateY(0) scale(.7);opacity:0}18%{opacity:1}100%{transform:translateY(-34px) scale(1);opacity:0}}");
    /* LOW_FX / reduced motion: pause, keep the static Ashen frame */
    var pause = ".lu-live>b,.lu-card>b{animation:none !important}";
    o.push("body.ab-lu-low " + pause);
    o.push("body.ab-lu-low .lu-unique .lu-mote,body.ab-lu-low .lu-ashen .lu-spark{opacity:0}");
    o.push("@media (prefers-reduced-motion:reduce){" + pause + ".lu-unique .lu-mote,.lu-ashen .lu-spark{opacity:0}}");
    var s = document.createElement("style"); s.id = "ab-uniqueart-style"; s.textContent = o.join("\n");
    (document.head || document.documentElement).appendChild(s);
    syncLow();
    if (root.setInterval) root.setInterval(syncLow, 1000);
  }
  if (root.document) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { css(); });
    else css();
  }
  root.ABUniqueArt = { iconHtml: iconHtml, cardHtml: cardHtml, kindOf: kindOf, lowFx: lowFx, syncLow: syncLow, css: css };
})(typeof window !== "undefined" ? window : self);
