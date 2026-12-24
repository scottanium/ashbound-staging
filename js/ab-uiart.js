/* le-ui (v85): painted UI art loader. data/ui-art.json maps two atlases:
   - items@2x.webp / items@1x.webp: painted item icons, 128 (64) px per grid cell. Cut once into a small blob URL per icon (v84k; the old <svg viewBox> crop is only a fallback) so
     every icon shares one decoded atlas (about 10 MB at @2x, 2.6 MB at @1x).
   - chrome@2x.webp: frames, 9-slices, slots, rarity plates/frames/glows, tab icons, chips, badges and glyphs in one file.
     After the first load each piece is cut once into a small blob URL (CSS border-image needs its own image), exposed as
     CSS custom properties --ua-<key>, and the full atlas is released.
   Nothing here changes game rules. If the json or an image is missing, ready stays false and the old look stays. */
(function (root) {
  "use strict";
  var st = { ready: false, failed: false, pieces: {}, items: {}, itemsSrc: "", started: false, ms: 0, bytes: 0, err: "" };
  var waiters = [];
  function D() { return (root.ASHBOUND_DATA || {}).uiArt || null; }
  function off() {
    try { if (/(?:^|[?&])leui=0(?:&|$)/.test(location.search || "")) return true; } catch (e) {}
    var c = root.ASHBOUND_CONFIG || {}; return c.LEUI === false;
  }
  function hd() {
    var u = ((root.ASHBOUND_DATA || {}).ui || {}).leui || {};
    if (u.iconHD === false) return false;
    try { if (/(?:^|[?&])iconhd=0(?:&|$)/.test(location.search || "")) return false; } catch (e) {}
    return (root.devicePixelRatio || 1) >= 1.5;
  }
  function itemsSrc() { var d = D(); if (!d) return ""; return hd() ? d.items.src2x : d.items.src1x; }
  function loadImg(src) {
    return new Promise(function (res, rej) { var im = new Image(); im.decoding = "async"; im.onload = function () { res(im); }; im.onerror = function () { rej(new Error("Could not load " + src)); }; im.src = src; });
  }
  function cut(im, r) {
    var c = document.createElement("canvas"); c.width = r[2]; c.height = r[3];
    c.getContext("2d").drawImage(im, r[0], r[1], r[2], r[3], 0, 0, r[2], r[3]);
    return new Promise(function (res) {
      if (c.toBlob) {
        // TTPC-315: some mobile browsers drop toBlob callbacks under memory pressure, which left the UI art
        // never ready and the title / loading screens in the old unskinned look. Fall back to toDataURL.
        var done = false;
        var fin = function (b) { if (done) return; done = true; clearTimeout(tm); st.bytes += b ? b.size : 0; var u = b ? URL.createObjectURL(b) : c.toDataURL("image/png"); c.width = c.height = 0; res(u); };
        var tm = setTimeout(function () { if (done) return; done = true; var u = ""; try { u = c.toDataURL("image/png"); } catch (eD) {} c.width = c.height = 0; res(u); }, 800);
        try { c.toBlob(fin, "image/png"); } catch (eB) { fin(null); }
      }
      else { var u0 = c.toDataURL("image/png"); c.width = c.height = 0; res(u0); }
    });
  }
  function cutBatched(items, batchSize, fn) {
    var idx = 0;
    function next() {
      if (idx >= items.length) return Promise.resolve();
      var slice = items.slice(idx, idx + batchSize); idx += batchSize;
      return Promise.all(slice.map(fn)).then(next);
    }
    return next();
  }
  function installVars() {
    var d = D(), css = [":root{"];
    Object.keys(st.pieces).forEach(function (k) { css.push("--ua-" + k.replace(/_/g, "-") + ":url(" + st.pieces[k] + ");"); });
    css.push("--ua-items:url(" + st.itemsSrc + ");--ua-doll:url(" + d.photos.doll + ");--ua-panel-bg:url(" + d.photos.panelBg + ");}");
    var s = document.getElementById("ab-uiart-vars"); if (!s) { s = document.createElement("style"); s.id = "ab-uiart-vars"; document.head.appendChild(s); }
    s.textContent = css.join("");
  }
  function start() {
    if (st.started) return whenReady(); st.started = true;
    var d = D(); if (!d || off()) { st.failed = true; st.err = d ? "off" : "no data"; flush(); return Promise.resolve(false); }
    var t0 = (root.performance && performance.now()) || Date.now();
    st.itemsSrc = itemsSrc();
    // TTPC-315: load and cut chrome FIRST so the title screen and buttons skin immediately even on low-memory phones;
    // items cut right after in small batches (with @1x fallback if @2x fails) without ever blocking chrome/ua-ready.
    var itemsP = loadImg(st.itemsSrc).catch(function () {
      if (st.itemsSrc !== d.items.src1x) { st.itemsSrc = d.items.src1x; return loadImg(st.itemsSrc).catch(function () { return null; }); }
      return null;
    });
    return loadImg(d.chrome.src).then(function (im) {
      var keys = Object.keys(d.chrome.rects);
      return cutBatched(keys, 12, function (key) {
        return cut(im, d.chrome.rects[key]).then(function (u) { if (u) st.pieces[key] = u; });
      }).then(function () {
        im.src = ""; // release the full chrome atlas; the small pieces stay
        installVars(); st.ready = true; st.ms = Math.round(((root.performance && performance.now()) || Date.now()) - t0);
        document.documentElement.classList.add("ua-ready");
        flush();
        itemsP.then(function (it) {
          if (!it) return;
          var ir = d.items.rects || {}, k = (st.itemsSrc === d.items.src2x) ? 1 : 0.5;
          st.itemsW = it.naturalWidth; st.itemsH = it.naturalHeight;
          return cutBatched(Object.keys(ir), 12, function (id) {
            var r = ir[id], rr = [Math.round(r[0] * k), Math.round(r[1] * k), Math.round(r[2] * k), Math.round(r[3] * k)];
            return cut(it, rr).then(function (u) { if (u) st.items[id] = u; }, function () {});
          }).then(function () {
            if (Object.keys(st.items).length === Object.keys(ir).length) it.src = "";
            try { root.dispatchEvent(new CustomEvent("ab-uiart", { detail: { ready: st.ready, items: true } })); } catch (e) {}
          });
        });
        return true;
      });
    }).catch(function (e) { st.failed = true; st.err = String(e && e.message || e); flush(); return false; });
  }
  function flush() { var w = waiters; waiters = []; w.forEach(function (f) { try { f(st.ready); } catch (e) {} }); try { root.dispatchEvent(new CustomEvent("ab-uiart", { detail: { ready: st.ready } })); } catch (e) {} }
  function whenReady() { return new Promise(function (res) { if (st.ready || st.failed) res(st.ready); else waiters.push(res); }); }
  // id of the painted icon for an item, or "" when there is none
  function itemArtId(item) {
    var d = D(); if (!d || !item) return "";
    var m = d.misc || {}, rects = d.items.rects, id = "";
    if (item.rarity === "potion") id = m["potion:" + (item.kind === "mana" ? "mana" : "life")];
    else if (item.rarity === "gem") { var gf = item.family || (item.gemId && (((root.ASHBOUND_DATA || {}).shards || []).find(function (x) { return x.id === item.gemId; }) || {}).family); id = rects[item.gemId] ? item.gemId : (gf && rects[gf]) ? gf : rects[item.baseId] ? item.baseId : (item.shardId && rects[item.shardId]) ? item.shardId : m.gem; }
    else if (item.rarity === "rune") id = m.rune;
    else if (item.rarity === "lens") id = m.lens;
    else if (item.rarity === "gold") id = m.gold;
    else if (item.charm) id = m["charm:" + (item.charmSize || "small")];
    else if (item.baseId && rects[item.baseId]) id = item.baseId;
    else if (item.baseId && d.items.alias && rects[d.items.alias[item.baseId]]) id = d.items.alias[item.baseId]; /* v85: new bases borrow an older picture */
    else if (item.matId && rects[item.matId]) id = item.matId;
    return id && rects[id] ? id : "";
  }
  function artSvg(id, cls) {
    var d = D(); if (!d || !id) return ""; var r = d.items.rects[id]; if (!r) return "";
    var k = hd() ? 1 : 0.5, W = d.items.size2x[0] * k, H = d.items.size2x[1] * k;
    var x = r[0] * k, y = r[1] * k, w = r[2] * k, h = r[3] * k;
    // outer svg fits the icon (meet); the nested svg clips to exactly this icon's cell of the atlas
    return '<svg class="item-ico art ' + (cls || "") + '" data-art="' + id + '" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">' +
      '<svg width="' + w + '" height="' + h + '" viewBox="' + x + " " + y + " " + w + " " + h + '"><image href="' + (st.itemsSrc || itemsSrc()) + '" width="' + W + '" height="' + H + '"/></svg></svg>';
  }
  // v84k: a plain <img> of the icon's own cut-out (same class + data-art as before); the svg crop is only a fallback.
  function artImg(id, cls) {
    var u = st.items[id]; if (!u) return "";
    return '<img class="item-ico art ' + (cls || "") + '" data-art="' + id + '" alt="" draggable="false" src="' + u + '">';
  }
  /* TTPC-303 N-DistinctSetItemIconArt (Scott t2163u, t2178u): set pieces show their own painted raster icon
     (assets/seticons/<setItemId>.webp, same painted style and cell size as the atlas gear icons) instead of the shared base picture.
     If a file fails to load, the base atlas picture is put back, so there is never a broken image.
     TTPC-310: repainted as dark oil-painted raster art on dark charcoal (Scott t2183u / t2197u); the two retired legacy set weapons
     (saltglass_edge, briar_fang) get their own tall painted icons too, so an old saved copy never shows the shared base picture. */
  var SET_ICON_PIECES = ("sentinel_hood sentinel_coat sentinel_girdle sentinel_gloves sentinel_boots sentinel_seal " +
    "saltglass_grips saltglass_band saltglass_cap saltglass_coat saltglass_boots saltglass_amulet " +
    "briar_hood briar_wrap briar_band briar_gloves briar_boots briar_belt " +
    "march_boots march_wraps march_hood march_coat march_belt march_amulet " +
    "lamp_hood lamp_cord lamp_coat lamp_gloves lamp_boots lamp_amulet " +
    "bell_loop bell_cord bell_hood bell_coat bell_boots bell_gloves " +
    "pale_hood pale_mail pale_gloves pale_boots pale_belt pale_signet " +
    "oath_ring oath_cord oath_gauntlets oath_helm oath_coat oath_boots " +
    "saltglass_edge briar_fang").split(" ");
  var SET_ICONS = {}; SET_ICON_PIECES.forEach(function (k) { SET_ICONS[k] = true; });
  function setIconId(item) { var id = item && item.setItemId; return id && SET_ICONS[id] ? id : ""; }
  function setIconHtml(item, cls) {
    var sid = setIconId(item); if (!sid) return "";
    var baseId = itemArtId(item), base = baseId ? (artImg(baseId, cls) || artSvg(baseId, cls)) : "";
    var fb = base ? ' onerror="var p=this.parentNode,b=this.getAttribute(&quot;data-base-art&quot;);this.remove();if(p&amp;&amp;b&amp;&amp;window.ABUiArt){var h=ABUiArt.artImg(b)||ABUiArt.artSvg(b);if(h)p.insertAdjacentHTML(&quot;afterbegin&quot;,h)}"' : '';
    return '<img class="item-ico art set-art ' + (cls || "") + '" data-art="set:' + sid + '" data-set-piece="' + sid + '" data-base-art="' + baseId + '" data-set="' + (item.setId || "") + '" alt="" draggable="false" src="assets/seticons/' + sid + '.webp"' + fb + '>';
  }
  function itemHtml(item, cls) { if (off() || !D()) return ""; var si = setIconHtml(item, cls); if (si) return si; var id = itemArtId(item); return id ? (artImg(id, cls) || artSvg(id, cls)) : ""; }
  function piece(k) { return st.pieces[k] || ""; }
  root.ABUiArt = {
    start: start, whenReady: whenReady, ready: function () { return st.ready; }, failed: function () { return st.failed; },
    off: off, data: D, itemArtId: itemArtId, itemHtml: itemHtml, artSvg: artSvg, artImg: artImg, piece: piece,
    itemUrl: function (id) { return st.items[id] || ""; },
    setIconId: setIconId, setIconPieces: function () { return SET_ICON_PIECES.slice(); },
    stats: function () {
      var d = D() || { chrome: { size: [0, 0], rects: {} } }, px = 0;
      Object.keys(d.chrome.rects || {}).forEach(function (k) { var r = d.chrome.rects[k]; px += r[2] * r[3]; });
      return { ready: st.ready, failed: st.failed, err: st.err, ms: st.ms, pieces: Object.keys(st.pieces).length, rects: Object.keys(d.chrome.rects || {}).length,
        items: Object.keys(st.items).length, itemsSrc: st.itemsSrc, itemsW: st.itemsW || 0, itemsH: st.itemsH || 0, blobBytes: st.bytes,
        decodedMB: +(((st.itemsW || 0) * (st.itemsH || 0) * 4 + px * 4) / 1048576).toFixed(1) };
    }
  };
  if (root.ASHBOUND_DATA_READY && root.ASHBOUND_DATA_READY.then) root.ASHBOUND_DATA_READY.then(function () { start(); });
})(typeof window !== "undefined" ? window : self);
