/* v84v-itemlook: Diablo-style item cells. Painted rarity frames become a nearly transparent
   black box; item art gets a stronger rarity glow plus contrast/saturation. All numbers in
   data/itemlook.json (ASHBOUND_DATA.itemlook). Applies to bag, stash, doll slots, tooltip
   icons and vendor shop icons. Ground drops get the same stronger glow/contrast on the art;
   their name labels were already a plain dark fill, not an ornate frame.
   v86c: Unique / Set / Ashen pulse sizes (pulse.sizeUnique / sizeSet / sizeAshen) stay larger
   than the default so the halo reads around the art; the v86 overlay no longer frames the cell. */
(function (root) {
  var done = false, wrapped = false;
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return D().itemlook || {}; }
  function on() { var c = cfg(); return !!(c && c.enabled !== false && Object.keys(c).length); }
  function rarityGlow() { return (D().ui || {}).rarityGlow || {}; }
  function oldGlow(id) { var r = ((D().icons || {}).rarity || {})[id] || {}; return r.glow || r.border || ""; }
  function colorOf(key) {
    var g = (cfg().glow || {})[key] || {};
    if (g.color) return g.color;
    if (root.ABRarityGlow && ABRarityGlow.colorOf) return ABRarityGlow.colorOf(key);
    var t = ((rarityGlow().tiers || {})[key]) || {};
    return t.color || oldGlow(key) || "#ffd34d";
  }
  function hexA(c, a) {
    var m = /^#([0-9a-f]{6})$/i.exec(c || "");
    if (!m) {
      var r = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(c || "");
      if (r) return "rgba(" + r[1] + "," + r[2] + "," + r[3] + "," + a + ")";
      return c;
    }
    var n = parseInt(m[1], 16);
    return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  function shadows(t, col, art) {
    var px = t.px || 7, a = t.alpha != null ? t.alpha : 0.95, s = [];
    if (art) {
      if (art.contrast != null) s.push("contrast(" + art.contrast + ")");
      if (art.saturate != null) s.push("saturate(" + art.saturate + ")");
      if (art.brightness != null) s.push("brightness(" + art.brightness + ")");
    }
    s.push("drop-shadow(1px 0 0 #050302) drop-shadow(-1px 0 0 #050302) drop-shadow(0 1px 0 #050302) drop-shadow(0 -1px 0 #050302) drop-shadow(0.8px 0.8px 0 #050302) drop-shadow(-0.8px 0.8px 0 #050302) drop-shadow(0.8px -0.8px 0 #050302) drop-shadow(-0.8px -0.8px 0 #050302)");
    if (t.inner) s.push("drop-shadow(0 0 " + (t.innerPx || 1) + "px " + t.inner + ")");
    if (t.ring) s.push("drop-shadow(0 0 " + t.ring + "px " + col + ")");
    s.push("drop-shadow(0 0 " + px + "px " + hexA(col, a) + ")");
    return s.join(" ");
  }
  function boxColor() {
    var b = cfg().box || {}, a = b.alpha != null ? b.alpha : 0.45, rgb = b.rgb || "0,0,0";
    return "rgba(" + rgb + "," + a + ")";
  }
  function boxImage(tintCol, tintA) {
    if (tintCol && tintA > 0) return "linear-gradient(" + hexA(tintCol, tintA) + "," + hexA(tintCol, tintA) + ")";
    return "none";
  }
  function boxBg(tintCol, tintA) {
    var img = boxImage(tintCol, tintA);
    return (img !== "none" ? img + ", " : "") + boxColor();
  }
  function boxDecl(tintCol, tintA) {
    return "background-color:" + boxColor() + " !important;background-image:" + boxImage(tintCol, tintA) + " !important";
  }
  function edgeShadow(col, edgeA) {
    var b = cfg().box || {}, w = b.edgeWidthPx != null ? b.edgeWidthPx : 1;
    var eRgb = b.edgeRgb || "0,0,0", eA = edgeA != null ? edgeA : (b.edgeAlpha != null ? b.edgeAlpha : 0.3);
    var edge = col ? hexA(col, eA) : "rgba(" + eRgb + "," + eA + ")";
    return "inset 0 0 0 " + w + "px " + edge;
  }
  function selFor(k) {
    if (k === "set") return ".family-set";
    if (k === "unique") return ".family-unique";
    if (k === "ashen") return ".family-unique:has(.ember-badge)";
    if (k === "classweapon") return ":has(.cw-badge)"; /* v89f */
    return ".rar-" + k;
  }
  /* keep rarityGlow numbers in sync so ground() and later readers use the same glow */
  function patchGlow() {
    var c = cfg(), G = c.glow || {};
    var ui = D().ui; if (!ui) return;
    ui.rarityGlow = ui.rarityGlow || {};
    var T = ui.rarityGlow.tiers = ui.rarityGlow.tiers || {};
    Object.keys(G).forEach(function (k) {
      T[k] = Object.assign({}, T[k] || {}, G[k]);
    });
    var g = c.ground || {};
    ui.rarityGlow.ground = Object.assign({}, ui.rarityGlow.ground || {}, {
      blurMul: g.blurMul != null ? g.blurMul : 2.2,
      alpha: g.alpha != null ? g.alpha : 1
    });
    if (c.pulse) ui.rarityGlow.pulse = Object.assign({}, ui.rarityGlow.pulse || {}, c.pulse);
  }
  function cells(extra) {
    var list = [".gitem", ".doll-slot.has-item", ".detail-ico", ".shop-ico"];
    return list.map(function (s) { return "html.ua-ready.il-ready " + s + (extra || ""); }).join(",");
  }
  function cssText() {
    var c = cfg(); if (!on()) return "";
    var b = c.box || {}, art = c.art || {}, G = c.glow || {}, E = c.edge || {}, Tn = c.tint || {};
    var rad = (b.radiusPx != null ? b.radiusPx : 2) + "px";
    var sel = c.select || {};
    var out = [];
    out.push(":root{--il-box-alpha:" + (b.alpha != null ? b.alpha : 0.45) + ";--il-edge-width:" + (b.edgeWidthPx != null ? b.edgeWidthPx : 1) + "px;--il-art-contrast:" + (art.contrast != null ? art.contrast : 1) + ";--il-art-saturate:" + (art.saturate != null ? art.saturate : 1) + "}");
    out.push(cells() + "{background:transparent !important;border-color:transparent !important;overflow:visible;border-radius:" + rad + "}");
    out.push(cells("::before") + "{content:'';position:absolute;inset:0;z-index:-1;pointer-events:none;border:0 !important;border-image:none !important;border-image-source:none !important;border-radius:" + rad + ";" + boxDecl(null, 0) + ";box-shadow:" + edgeShadow(null, b.edgeAlpha) + "}");
    out.push(cells("::after") + "{border:0 !important;border-width:0 !important;border-image:none !important;border-image-source:none !important;background:none !important;box-shadow:none !important;filter:none !important;opacity:0}");
    var order = (c.order || ["magic", "rare", "elite", "epic", "legendary", "fabled", "mythical", "set", "unique", "ashen"]).slice();
    /* rank first, families last so unique/set/ashen edges win */
    order.forEach(function (k) {
      var q = selFor(k), col = colorOf(k);
      var eA = E[k] != null ? E[k] : b.edgeAlpha, tA = Tn[k] != null ? Tn[k] : (b.tintAlpha || 0);
      out.push(cells(q) + "::before{" + boxDecl(col, tA) + ";box-shadow:" + edgeShadow(col, eA) + "}");
      var t = G[k];
      if (t) {
        var boxes = [".gitem" + q + " .item-ico.art", ".doll-slot" + q + " .item-ico.art", ".detail-ico" + q + " .item-ico.art", ".shop-ico" + q + " .item-ico.art"].join(",");
        out.push("html.ua-ready.il-ready " + boxes + "{filter:" + shadows(t, col, art) + "}");
      }
    });
    /* currency / mats: same dark well, no heavy frame */
    ["potion", "gem", "rune", "lens", "gold", "material"].forEach(function (k) {
      out.push(cells(".rar-" + k) + "::before{" + boxDecl(null, 0) + ";box-shadow:" + edgeShadow(null, E.currency) + "}");
    });
    /* commons and empty-of-rank items keep a plain dark well; a slight contrast still helps the art */
    var comFilt = [];
    if (art.contrast != null) comFilt.push("contrast(" + art.contrast + ")");
    if (art.saturate != null) comFilt.push("saturate(" + Math.max(1, (art.saturate + 1) / 2) + ")");
    if (art.brightness != null) comFilt.push("brightness(" + art.brightness + ")");
    comFilt.push("drop-shadow(1px 0 0 #050302) drop-shadow(-1px 0 0 #050302) drop-shadow(0 1px 0 #050302) drop-shadow(0 -1px 0 #050302) drop-shadow(0.8px 0.8px 0 #050302) drop-shadow(-0.8px 0.8px 0 #050302) drop-shadow(0.8px -0.8px 0 #050302) drop-shadow(-0.8px -0.8px 0 #050302)");
    out.push("html.ua-ready.il-ready .gitem.rar-common .item-ico.art,html.ua-ready.il-ready .doll-slot.rar-common .item-ico.art,html.ua-ready.il-ready .detail-ico.rar-common .item-ico.art{filter:" + comFilt.join(" ") + "}");
    var edge = sel.edge || "rgba(255,210,140,.7)", glow = sel.glow || "rgba(255,170,80,.45)", gpx = sel.glowPx != null ? sel.glowPx : 6;
    out.push("html.ua-ready.il-ready .gitem.is-sel,html.ua-ready.il-ready .doll-slot.is-sel{box-shadow:inset 0 0 0 1px " + edge + ",0 0 " + gpx + "px " + glow + " !important;outline:0 !important}");
    out.push("html.ua-ready.il-ready .gitem.is-sel::after,html.ua-ready.il-ready .doll-slot.is-sel::after{filter:none !important;opacity:0}");
    out.push("html.ua-ready.il-ready .gitem .ico,html.ua-ready.il-ready .doll-slot .slot-ico,html.ua-ready.il-ready .detail-ico{overflow:visible}");
    var ps = (c.pulse && c.pulse.size) || "58%";
    out.push("html.ua-ready.il-ready .gitem .ico::before,html.ua-ready.il-ready .doll-slot .slot-ico::before,html.ua-ready.il-ready .detail-ico::before{width:" + ps + ";height:" + ps + "}");
    /* v86c: Unique / Set / Ashen halos stay larger than the default pulse so the glow reads around the art, not as a frame */
    var Psz = c.pulse || {};
    [[".family-unique:not(:has(.ember-badge))", Psz.sizeUnique || (G.unique && G.unique.pulseSize)],
     [".family-set", Psz.sizeSet || (G.set && G.set.pulseSize)],
     [".family-unique:has(.ember-badge)", Psz.sizeAshen || (G.ashen && G.ashen.pulseSize)],
     [":has(.cw-badge)", Psz.sizeClassWeapon || (G.classweapon && G.classweapon.pulseSize)]].forEach(function (row) {
      if (!row[1]) return;
      var q = row[0], sz = row[1];
      out.push("html.ua-ready.il-ready .gitem" + q + " .ico::before,html.ua-ready.il-ready .doll-slot" + q + " .slot-ico::before,html.ua-ready.il-ready .detail-ico" + q + "::before{width:" + sz + ";height:" + sz + "}");
    });
    return out.join("\n");
  }
  function install() {
    if (!root.document) return false;
    if (!on()) return false;
    patchGlow();
    var s = document.getElementById("ab-itemlook-style");
    if (!s) { s = document.createElement("style"); s.id = "ab-itemlook-style"; }
    s.textContent = cssText();
    (document.head || document.documentElement).appendChild(s);
    if (document.documentElement) document.documentElement.classList.add("il-ready");
    done = true;
    wrapGround();
    return true;
  }
  function wrapGround() {
    if (wrapped) return;
    var fn = root.abLootIcon;
    if (typeof fn !== "function") return;
    var g = (cfg().ground || {}), art = (cfg().art || {});
    var c = g.contrast != null ? g.contrast : art.contrast;
    var s = g.saturate != null ? g.saturate : art.saturate;
    var b = g.brightness != null ? g.brightness : art.brightness;
    if (!(c > 1 || s > 1 || b > 1)) { wrapped = true; return; }
    root.abLootIcon = function (e) {
      e.save();
      try {
        var prev = e.filter && e.filter !== "none" ? e.filter + " " : "";
        e.filter = prev + "contrast(" + (c || 1) + ") saturate(" + (s || 1) + ") brightness(" + (b || 1) + ")";
      } catch (err) {}
      var ok = fn.apply(this, arguments);
      e.restore();
      return ok;
    };
    root.abLootIcon._itemlook = true;
    wrapped = true;
  }
  function boot() {
    var ready = root.ASHBOUND_DATA_READY;
    var go = function () { try { install(); } catch (e) {} };
    if (ready && typeof ready.then === "function") ready.then(go); else go();
    root.addEventListener("ab-uiart", function (e) { if (e.detail && e.detail.ready) go(); });
    if (root.ABLeUI && ABLeUI.installCss && !ABLeUI.installCss._itemlook) {
      var prev = ABLeUI.installCss;
      ABLeUI.installCss = function () { var r = prev.apply(this, arguments); go(); return r; };
      ABLeUI.installCss._itemlook = true;
    }
    /* abLootIcon is declared later in index.html; wrap it once the game is up */
    if (root.document) {
      if (document.readyState === "complete") setTimeout(wrapGround, 0);
      else root.addEventListener("load", function () { wrapGround(); });
    }
  }
  boot();
  root.ABItemLook = { cfg: cfg, install: install, colorOf: colorOf, shadows: shadows, boxBg: boxBg, boxColor: boxColor };
})(typeof window !== "undefined" ? window : self);
