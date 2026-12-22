/* v86: rarity ladder (fx overlay per tier, Unique/Set card + ground-label trim, mythical embers); see fxCss below.
   v86c (Scott t813u): item cells keep the v84v near-transparent black well. The overlay no longer draws a colored edge or
   a double gold/green frame on bag, stash, charms, equipped or Anvil boxes. Rarity reads from the art glow. Unique cells
   get a thin gold inner hairline plus a gold-blue pulsing halo; Set cells do the same with green. Item cards keep their
   double trim; ground labels are unchanged. LOW_FX turns off shimmer, embers and the halo pulse.
   v84o (TTPC-51): rarity glow on painted item art, like the old pixel-art icon glow (data/icons.json rarity .glow colours).
   Bag items, gear (doll) slots and the tooltip icon get a CSS drop-shadow glow in the rarity colour; set, unique and Ashen
   items glow stronger, and uniques / Ashen get a slow halo pulse behind the art (opacity only, so it stays on the compositor).
   Ground drops get the same glow as a cached, pre-blurred sprite drawn behind the icon (one extra drawImage per drop; the
   sprite is baked once per icon + colour). All numbers in data/ui.json "rarityGlow"; LOW_FX turns the pulses off.
   Hook for later: an item that is maxed (Ashen / Mythical with a perfect roll on every ranged stat, js/ab-uroll.js) gets
   <i class="glow-maxed"> inside its icon box and ABRarityGlow.hooks.maxedGround(ctx, item, x, y, w, h, time) is called for its
   ground drop. Neither draws anything yet: register a future special effect there (data rarityGlow.maxed). */
(function (root) {
  var done = false, sprites = new WeakMap();
  var hooks = { maxedGround: null, maxedCss: "" }, api = {};
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { var u = D().ui || {}; return u.rarityGlow || {}; }
  function lowFx() { var c = root.ASHBOUND_CONFIG || {}; return !!c.LOW_FX; }
  function oldGlow(id) { var r = ((D().icons || {}).rarity || {})[id] || {}; return r.glow || r.border || ""; }
  function tierCfg(key) { return (cfg().tiers || {})[key] || null; }
  function colorOf(key) { var t = tierCfg(key) || {}; return t.color || oldGlow(key) || "#ffd34d"; }
  function isAshen(it) { return root.ABAshenMark ? ABAshenMark.isAshen(it) : !!(it && it.ashen); }
  function rankId(it) {
    if (root.ABCraft && ABCraft.cssClass) { var m = /rar-(\S+)/.exec(ABCraft.cssClass(it)); if (m) return m[1]; }
    return (it && it.rarity) || "common";
  }
  /* which glow an item gets: ashen > unique > set > its rank; null = none */
  function tierOf(it) {
    if (!it) return null;
    if (root.ABClassLook && ABClassLook.isCW(it) && tierCfg("classweapon")) return "classweapon"; /* v89f */
    if (isAshen(it) && tierCfg("ashen")) return "ashen";
    if (root.ABCraft && ABCraft.isUnique && ABCraft.isUnique(it) && tierCfg("unique")) return "unique";
    if (root.ABCraft && ABCraft.isSet && ABCraft.isSet(it) && tierCfg("set")) return "set";
    var r = rankId(it);
    return tierCfg(r) ? r : null;
  }
  function isMaxed(it) {
    var m = cfg().maxed || {};
    if (m.enabled === false || !it) return false;
    var tierOk = isAshen(it) || it.tier === "mythical";
    return tierOk && !!(root.ABURoll && ABURoll.isPerfect(it));
  }
  function shadows(t, col) {
    var px = t.px || 3, a = t.alpha != null ? t.alpha : 0.8, s = [];
    s.push("drop-shadow(1px 0 0 #050302) drop-shadow(-1px 0 0 #050302) drop-shadow(0 1px 0 #050302) drop-shadow(0 -1px 0 #050302) drop-shadow(0.8px 0.8px 0 #050302) drop-shadow(-0.8px 0.8px 0 #050302) drop-shadow(0.8px -0.8px 0 #050302) drop-shadow(-0.8px -0.8px 0 #050302)");
    if (t.inner) s.push("drop-shadow(0 0 " + (t.innerPx || 1) + "px " + t.inner + ")");
    if (t.ring) s.push("drop-shadow(0 0 " + t.ring + "px " + col + ")");
    s.push("drop-shadow(0 0 " + px + "px " + hexA(col, a) + ")");
    return s.join(" ");
  }
  function hexA(c, a) {
    var m = /^#([0-9a-f]{6})$/i.exec(c || "");
    if (!m) return c;
    var n = parseInt(m[1], 16);
    return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  /* ---- v86 rarity ladder: an overlay <i class="rg-fx rg-TIER"> in every item box (data/ui.json rarityGlow.tiers[k].fx) ---- */
  function fxCfg() { return cfg().fx || {}; }
  function fxOn() { var f = fxCfg(); return cfg().enabled !== false && f.enabled !== false; }
  function trimOf(k) { var t = ((D().rarityTable || {}).trim || {})[k]; return t || null; }
  function fxList(k) { var t = tierCfg(k); return (t && t.fx) || []; }
  function animOk() { var f = fxCfg(); return !lowFx() && f.animate !== false; }
  function fxHtml(it) {
    if (!fxOn()) return "";
    var k = tierOf(it); if (!k) return "";
    var L = fxList(k); if (!L.length) return "";
    var e = L.indexOf("embers") >= 0 && animOk() ? '<b class="rg-e"></b><b class="rg-e rg-e2"></b>' : "";
    return '<i class="rg-fx rg-' + k + '" data-rg="' + k + '" aria-hidden="true">' + e + "</i>";
  }
  function corners(col, len, th, ins) {
    var g = "linear-gradient(" + col + "," + col + ")", L = [], pos = ["left " + ins + "px top " + ins + "px", "right " + ins + "px top " + ins + "px", "left " + ins + "px bottom " + ins + "px", "right " + ins + "px bottom " + ins + "px"];
    pos.forEach(function (p) { L.push(g + " " + p + "/" + len + "px " + th + "px no-repeat"); L.push(g + " " + p + "/" + th + "px " + len + "px no-repeat"); });
    return L.join(",");
  }
  function dots(col, d, ins) {
    var g = "radial-gradient(circle," + col + " 0 45%," + hexA(col, 0) + " 60%)", pos = ["left " + ins + "px top " + ins + "px", "right " + ins + "px top " + ins + "px", "left " + ins + "px bottom " + ins + "px", "right " + ins + "px bottom " + ins + "px"];
    return pos.map(function (p) { return g + " " + p + "/" + d + "px " + d + "px no-repeat"; }).join(",");
  }
  /* v86c: cells never get a thick or colored frame. Unique/Set draw a thin inner hairline (data/ui.json rarityGlow.fx.hairline);
     the double trim stays on the item card and ground label only (fxCss card + groundLabel). The old "edge" rim is unused. */
  function rimShadow(k, t, col) {
    var L = fxList(k), sh = [], tr = trimOf(k), H = fxCfg().hairline || {};
    if (L.indexOf("trim") >= 0 && tr) {
      var w = H.widthPx != null ? H.widthPx : 1, a = H.alpha != null ? H.alpha : 0.82;
      sh.push("inset 0 0 0 " + w + "px " + hexA(tr.outer, a));
    }
    return sh.join(",");
  }
  function fxCss(c, out) {
    if (!fxOn()) return;
    var F = fxCfg(), T = c.tiers || {}, P = F.pips || {}, B = F.brackets || {}, S = F.shimmer || {}, E = F.embers || {}, anim = animOk();
    out.push(".gitem,.doll-slot,.detail-ico,.shop-ico,#ab-bench .fpl-ico,#ab-bench .ico{position:relative}");
    out.push(".rg-fx{position:absolute;inset:0;pointer-events:none;z-index:2;border-radius:inherit;overflow:hidden;display:block}");
    out.push(".rg-fx::before,.rg-fx::after{content:'';position:absolute;inset:0;pointer-events:none;border-radius:inherit}");
    (c.order || Object.keys(T)).forEach(function (k) {
      var t = T[k]; if (!t || !t.fx || !t.fx.length) return;
      var col = colorOf(k), tr = trimOf(k), L = t.fx, sel = ".rg-fx.rg-" + k, rules = [];
      var rim = rimShadow(k, t, col); if (rim) rules.push("box-shadow:" + rim);
      if (L.indexOf("trim") >= 0) {
        var ins = (F.hairline || {}).insetPx; if (ins == null) ins = 1;
        rules.push("inset:" + ins + "px");
      }
      out.push(sel + "{" + rules.join(";") + "}");
      var bg = [];
      var cc = (tr && L.indexOf("trim") >= 0 && tr.corner) || col;
      if (L.indexOf("brackets") >= 0) bg.push(L.indexOf("trim") >= 0 ? corners(cc, B.lenPxTrim || 9, B.thickPxTrim || 2, B.insetPx || 1) : corners(hexA(cc, 0.95), B.lenPx || 7, B.thickPx || 1.5, B.insetPx || 1));
      if (L.indexOf("pips") >= 0) bg.push(dots(cc, P.sizePx || 4, P.insetPx || 2));
      if (bg.length) out.push(sel + "::after{background:" + bg.join(",") + "}");
      if (L.indexOf("shimmer") >= 0 && anim) {
        var sc = (tr && tr.shimmer) || col, b = S.bandPct || 12, a = S.alpha != null ? S.alpha : 0.26;
        out.push(sel + "::before{background:linear-gradient(" + (S.angleDeg || 115) + "deg," + hexA(sc, 0) + " " + (50 - b) + "%," + hexA(sc, a) + " 50%," + hexA(sc, 0) + " " + (50 + b) + "%);background-size:300% 100%;background-repeat:no-repeat;mix-blend-mode:screen;animation:abRgSweep " + (t.shimmerS || S.periodS || 3.8) + "s linear infinite;will-change:background-position}");
      }
    });
    if (anim) {
      var es = E.sizePx || 1.6, ec = E.color || "#ffd0ef", ea = E.alpha != null ? E.alpha : 0.95, n = E.count || 6, dl = [];
      for (var i = 0; i < n; i++) dl.push("radial-gradient(circle," + ec + " 0 " + es + "px," + hexA(ec, 0) + " " + (es + 1) + "px) " + Math.round(8 + (i * 84 / Math.max(1, n - 1))) + "% " + Math.round(60 + ((i * 37) % 40)) + "%/" + (es * 2 + 4) + "px " + (es * 2 + 4) + "px no-repeat");
      out.push(".rg-fx .rg-e{position:absolute;inset:0;background:" + dl.join(",") + ";opacity:0;animation:abRgEmber " + (E.periodS || 2.6) + "s ease-out infinite}");
      out.push(".rg-fx .rg-e2{transform:scaleX(-1);animation-delay:-" + ((E.periodS || 2.6) / 2) + "s}");
      out.push("@keyframes abRgSweep{0%{background-position:150% 0}60%,100%{background-position:-50% 0}}");
      out.push("@keyframes abRgEmber{0%{transform:translateY(0);opacity:0}20%{opacity:" + ea + "}100%{transform:translateY(-55%);opacity:0}}");
      out.push(".rg-fx .rg-e2{animation-name:abRgEmber2}@keyframes abRgEmber2{0%{transform:scaleX(-1) translateY(0);opacity:0}20%{opacity:" + ea + "}100%{transform:scaleX(-1) translateY(-55%);opacity:0}}");
      out.push("@media (prefers-reduced-motion:reduce){.rg-fx::before{animation:none !important;background:none !important}.rg-fx .rg-e{display:none}}");
    }
    // item card (#detail) frame: Unique / Set double trim (Ashen keeps its own look)
    var C = F.card || {};
    if (C.enabled !== false) ["unique", "set"].forEach(function (k) {
      var tr = trimOf(k); if (!tr || !T[k] || (T[k].fx || []).indexOf("trim") < 0) return;
      var o = C.outerPx || 1.5, gp = C.gapPx || 2, i2 = C.innerPx || 1.2;
      var q = k === "unique" ? ':is(#panel,body) #detail[data-rk~="family-unique"]:not(:has(.ember-badge))' : ':is(#panel,body) #detail[data-rk~="family-set"]';
      out.push(q + "{box-shadow:0 0 0 " + i2 + "px " + tr.inner + ",0 0 0 " + (i2 + gp) + "px rgba(10,7,5,.85),0 0 0 " + (i2 + gp + o) + "px " + tr.outer + ",0 0 " + (C.glowPx || 14) + "px " + hexA(tr.outer, C.glowAlpha || 0.35) + ",0 3px 10px rgba(0,0,0,.5) !important}");
    });
  }
  /* ground label (canvas): Unique / Set double trim around the name box. r = the label box drawn this frame */
  function groundLabel(ctx, it, r) {
    var G = fxCfg().groundLabel || {};
    if (!fxOn() || G.enabled === false || !r || !ctx) return false;
    var k = tierOf(it); if (k !== "unique" && k !== "set") return false;
    var tr = trimOf(k); if (!tr || fxList(k).indexOf("trim") < 0) return false;
    var p = G.padPx != null ? G.padPx : 2, o = G.outerPx || 1.5, gp = G.gapPx || 1.5, i = G.innerPx || 1;
    ctx.save(); ctx.shadowBlur = 0;
    ctx.lineWidth = i; ctx.strokeStyle = tr.inner; ctx.strokeRect(r.x - p + i / 2, r.y - p + i / 2, r.w + p * 2 - i, r.h + p * 2 - i);
    ctx.lineWidth = o; ctx.strokeStyle = tr.outer; var q = p + i + gp; ctx.strokeRect(r.x - q + o / 2, r.y - q + o / 2, r.w + q * 2 - o, r.h + q * 2 - o);
    ctx.restore(); api.labelTrims = (api.labelTrims || 0) + 1;
    return true;
  }
  /* ground embers for tiers with "embers" (drawn behind the icon, rise and fade). Cheap: count fillRects, off with LOW_FX */
  function groundFx(ctx, k, x, y, w, h, time, seed) {
    if (!fxOn() || !animOk() || fxList(k).indexOf("embers") < 0) return 0;
    var E = fxCfg().embers || {}, n = E.ground || 4, P = E.periodS || 2.6, rise = E.groundRisePx || 18, col = E.color || "#ffd0ef", a0 = ctx.globalAlpha;
    ctx.fillStyle = col;
    for (var i = 0; i < n; i++) {
      var ph = (((time || 0) / P) + i / n + (seed || 0)) % 1, px = x + w * (0.15 + 0.7 * ((i * 0.618 + (seed || 0)) % 1)), py = y + h * 0.8 - ph * (h * 0.6 + rise);
      ctx.globalAlpha = a0 * (ph < 0.2 ? ph / 0.2 : 1 - (ph - 0.2) / 0.8) * (E.alpha != null ? E.alpha : 0.95);
      ctx.fillRect(px - 1, py - 1, 2, 2);
    }
    ctx.globalAlpha = a0; api.emberDraws = (api.emberDraws || 0) + 1;
    return n;
  }
  function css() {
    if (done || !root.document) return; done = true;
    var c = cfg(); if (c.enabled === false) return;
    var T = c.tiers || {}, P = c.pulse || {}, out = [];
    var joinSel = function (base, extra, q) { return base.concat((extra || []).map(function (t) { return t.replace(/\{q\}/g, q); })).join(","); };
    var boxes = function (q) { return joinSel([".gitem" + q + " .item-ico.art", ".doll-slot" + q + " .item-ico.art", ".detail-ico" + q + " .item-ico.art"], c.extraBoxes, q); };
    var halos = function (q) { return joinSel([".gitem" + q + " .ico::before", ".doll-slot" + q + " .slot-ico::before", ".detail-ico" + q + "::before"], c.extraHalos, q); };
    var order = (c.order || ["magic", "rare", "elite", "epic", "legendary", "fabled", "mythical", "set", "unique", "ashen"]);
    order.forEach(function (k) {
      var t = T[k]; if (!t) return;
      var q = k === "classweapon" ? ":has(.cw-badge)" : k === "set" ? ".family-set" : k === "unique" ? ".family-unique" : k === "ashen" ? ".family-unique:has(.ember-badge)" : ".rar-" + k;
      out.push(boxes(q) + "{filter:" + shadows(t, colorOf(k)) + "}");
      if (t.pulse && P.enabled !== false && !lowFx()) {
        var cols = t.pulseColors || [colorOf(k)], pa = t.pulseAlpha || 0.45, psz = t.pulseSize || P.size || "80%";
        var grad = cols.length >= 2
          ? "radial-gradient(circle," + hexA(cols[0], pa) + " 0," + hexA(cols[1], pa * 0.75) + " 42%," + hexA(cols[1], 0) + " 74%)"
          : "radial-gradient(circle," + hexA(cols[0], pa) + " 0," + hexA(cols[0], 0) + " 70%)";
        out.push(halos(q) + "{content:'';position:absolute;left:50%;top:50%;width:" + psz + ";height:" + psz +
          ";transform:translate(-50%,-50%);border-radius:50%;pointer-events:none;z-index:0;background:" + grad +
          ";animation:abGlowPulse " + (t.periodS || P.periodS || 2.6) + "s ease-in-out infinite;will-change:opacity}");
      }
    });
    out.push(".gitem .ico,.doll-slot .slot-ico{position:relative}.gitem .ico>.item-ico,.doll-slot .slot-ico>.item-ico,.detail-ico>.item-ico{position:relative;z-index:1}");
    out.push("@keyframes abGlowPulse{0%,100%{opacity:" + (P.min != null ? P.min : 0.35) + "}50%{opacity:" + (P.max != null ? P.max : 0.9) + "}}");
    out.push("@media (prefers-reduced-motion:reduce){.gitem .ico::before,.doll-slot .slot-ico::before,.detail-ico::before{animation:none !important}}");
    out.push(".glow-maxed{display:none}" + (hooks.maxedCss || (c.maxed && c.maxed.css) || ""));
    fxCss(c, out);
    var s = root.document.createElement("style"); s.id = "ab-rarityglow-style"; s.textContent = out.join("\n");
    (root.document.head || root.document.documentElement).appendChild(s);
  }
  /* icon-box extras (rendered from abFamilyBadge): the maxed hook marker */
  function iconHtml(it) {
    css();
    var m = cfg().maxed || {};
    var lu = root.ABUniqueArt && ABUniqueArt.iconHtml ? ABUniqueArt.iconHtml(it) : ""; /* v94b TTPC-267 living Unique / Ashen art */
    return fxHtml(it) + lu + (isMaxed(it) ? '<i class="' + (m.className || "glow-maxed") + '" data-glow-maxed="1" aria-hidden="true"></i>' : "");
  }
  function sprite(c, col, blur, pad) {
    var bag = sprites.get(c); if (!bag) { bag = {}; sprites.set(c, bag); }
    var key = col + "|" + blur;
    if (bag[key]) return bag[key];
    var W = c.width + pad * 2, H = c.height + pad * 2, cv = root.document.createElement("canvas"); cv.width = W; cv.height = H;
    var x = cv.getContext("2d");
    x.shadowColor = col; x.shadowBlur = blur; x.shadowOffsetX = W * 2;  // draw only the shadow (image itself lands off-canvas)
    x.drawImage(c, pad - W * 2, pad); x.drawImage(c, pad - W * 2, pad);
    bag[key] = { cv: cv, pad: pad };
    return bag[key];
  }
  /* ground drop: glow sprite behind the icon. ctx is translated to the drop; x,y,w,h is where the icon is drawn */
  function ground(ctx, it, c, x, y, w, h, time) {
    var g = cfg().ground || {};
    if (cfg().enabled === false || g.enabled === false || !c || !root.document) return false;
    var k = tierOf(it); if (!k) return false;
    var t = tierCfg(k) || {}, col = colorOf(k), sc = w / c.width;
    var blur = Math.max(2, Math.round((t.px || 3) * (g.blurMul || 1.6) / Math.max(0.2, sc)));
    var sp = sprite(c, col, blur, Math.round(blur * 1.5) + (g.padPx || 4));
    var pulse = t.pulse && !lowFx() ? 1 - (g.pulseAmp != null ? g.pulseAmp : 0.25) * (0.5 + 0.5 * Math.sin((time || 0) * (Math.PI * 2) / (t.periodS || 2.6))) : 1;
    var a0 = ctx.globalAlpha;
    ctx.globalAlpha = a0 * Math.min(1, (g.alpha != null ? g.alpha : 0.85) * (t.alpha != null ? t.alpha : 0.8) * pulse * (t.groundBoost || 1));
    var p = sp.pad * sc;
    ctx.drawImage(sp.cv, x - p, y - p, w + p * 2, h + p * 2);
    ctx.globalAlpha = a0;
    groundFx(ctx, k, x, y, w, h, time, ((it && it.uid ? String(it.uid).length * 0.137 : 0) % 1));
    if (isMaxed(it) && typeof hooks.maxedGround === "function") { try { hooks.maxedGround(ctx, it, x, y, w, h, time); } catch (e) { /* hook must not break the frame */ } }
    return true;
  }
  root.ABRarityGlow = { stats: api, fxHtml: fxHtml, fxList: fxList, trimOf: trimOf, groundLabel: groundLabel, groundFx: groundFx, tierOf: tierOf, colorOf: colorOf, isMaxed: isMaxed, iconHtml: iconHtml, ground: ground, css: css, hooks: hooks, cfg: cfg,
    _spriteCount: function (c) { var b = sprites.get(c); return b ? Object.keys(b).length : 0; } };
})(typeof window !== "undefined" ? window : self);
