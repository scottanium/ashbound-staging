/* v84g: Diablo Immortal-style item pop-up. The detail box sits over or beside the
   tapped item, stays on screen, and closes when you tap outside it. A second
   box shows the currently equipped item when there is room. Equip stays a wide
   button on the bottom of the card with Drop beside it (v84k: Drop lives inside the card); Unequip, Move to
   Stash and the other secondary actions sit in a narrow icon strip beside the card. Drop asks for
   confirmation and names the item (Are you sure? when it is worn or in the charm pouch). Sizes come from data/ui.json "itemBox". A unique's
   "A unique can be consumed…" tip is moved inside the box so it never draws over it. */
(function (root) {
  var DEF = {
    pad: 8,
    maxW: 340,
    maxH: 300,
    rowMinH: 40,
    rowGap: 4,
    rowFont: 13,
    rowPadX: 6,
    keepW: 44,
    singleRow: true,
    fitContent: true,
    effectWrap: true,
    keepTip: "Keep: protects from salvage/sell",
    compareMaxW: 320,
    compareEven: false,
    minW: 200,
    stackMin: 160,
    equipH: 44,
    icon: 44,
    iconGap: 6,
    stripGap: 6,
    z: 80,
    tipZ: 90
  };

  function cfg() {
    var u = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {};
    var b = u.itemBox || {};
    var o = {};
    for (var k in DEF) o[k] = b[k] != null ? b[k] : DEF[k];
    ["center", "showFloor", "showFixedStats", "keepShowWord", "keepTip", "rowMinH", "rowGap", "rowFont", "rowPadX", "keepW", "singleRow", "fitContent", "effectWrap", "noScroll", "showRangesDefault", "rangesKey", "rangesMarkOn", "rangesMarkOff", "rangesAriaOn", "rangesAriaOff", "rangesTipOn", "rangesTipOff", "rangesBtnW", "rangesBtnRight", "rangesHeadPad"].forEach(function (k) { if (b[k] != null) o[k] = b[k]; });
    if (b.type) o.type = b.type;
    if (b.fit) o.fit = b.fit;
    return o;
  }

  /* v90d (Scott 12:10 PM ET Dec 6): show/hide grey unique roll ranges. Stored in localStorage
     (staging-prefixed), never in the character save or SAVE_VERSION. Default is on. */
  function store() {
    var C = root.ASHBOUND_CONFIG || {};
    try {
      if (!root.localStorage) return null;
      if (!C.STAGING) return localStorage;
      var P = C.STORAGE_PREFIX || "ashbound-staging:";
      return { getItem: function (k) { return localStorage.getItem(P + k); }, setItem: function (k, v) { localStorage.setItem(P + k, v); } };
    } catch (e) { return null; }
  }
  var _ranges = null;
  function rangesOn() {
    if (_ranges != null) return _ranges;
    var c = cfg(), s = store(), v = null;
    try { if (s) v = s.getItem(c.rangesKey || "ashbound.itemBoxRanges"); } catch (e) {}
    if (v === "0" || v === "false" || v === "off") _ranges = false;
    else if (v === "1" || v === "true" || v === "on") _ranges = true;
    else _ranges = c.showRangesDefault !== false;
    return _ranges;
  }
  function setRanges(on) {
    _ranges = !!on;
    var c = cfg(), s = store();
    try { if (s) s.setItem(c.rangesKey || "ashbound.itemBoxRanges", _ranges ? "1" : "0"); } catch (e) {}
    return _ranges;
  }
  function captureCardScroll() {
    var o = {};
    ["detail", "detail-compare"].forEach(function (id) {
      var el = document.getElementById(id), sc = el && el.querySelector(".detail-scroll");
      if (sc) o[id] = sc.scrollTop;
    });
    return o;
  }
  function restoreCardScroll(o) {
    function go() {
      Object.keys(o || {}).forEach(function (id) {
        var el = document.getElementById(id), sc = el && el.querySelector(".detail-scroll");
        if (sc) sc.scrollTop = o[id];
      });
    }
    go();
    if (root.requestAnimationFrame) root.requestAnimationFrame(function () { go(); root.requestAnimationFrame(go); });
  }
  function redrawBoxes() {
    var st = root.ASHBOUND && root.ASHBOUND.state;
    if (st && st.ui) st.ui.rev = (st.ui.rev || 0) + 1;
    if (root.ASHBOUND && typeof ASHBOUND.refresh === "function") ASHBOUND.refresh();
    else schedule();
  }
  function addRangesBtn(box) {
    if (!box) return;
    var ur = ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}).uniqueRanges || {};
    if (ur.enabled === false) return;
    var head = box.querySelector(".detail-head");
    var x = head && head.querySelector(".detail-x");
    if (!head || !x || head.querySelector(".ib-ranges")) return;
    var c = cfg(), on = rangesOn();
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn slim ib-ranges" + (on ? " is-on" : "");
    b.setAttribute("data-act", "ib-ranges");
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.setAttribute("aria-label", on ? (c.rangesAriaOn || "Hide roll ranges") : (c.rangesAriaOff || "Show roll ranges"));
    b.title = on ? (c.rangesTipOn || "Hide roll ranges") : (c.rangesTipOff || "Show roll ranges");
    b.textContent = on ? (c.rangesMarkOn || "[]") : (c.rangesMarkOff || "[ ]");
    x.parentNode.insertBefore(b, x);
  }

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  function typeCss(c) {
    var t = c.type || {}, I = t.infoPx || 9.5, Iw = t.infoWeight || 400, Ic = t.infoColor || "#8a7a64";
    var S = t.statPx || 13, Sw = t.statWeight || 700, Sc = t.statColor || "#f3ead6";
    var A = t.affixPx || 13, Aw = t.affixWeight || 700, Ac = t.affixColor || "#cdd6ff";
    var Nm = t.sigNamePx || 14, Nw = t.sigNameWeight || 800, Sp = t.sigPx || 13, Sv = t.sigWeight || 700;
    var Lp = t.stageLinePx || 11, Pp = t.pipPx || 12, Pg = t.pipGap || 4, Wp = t.stageWordPx || 12;
    /* v89g t1270u/t1271u/t1273u: shrink info (drops/cost/reqs/flavor); enlarge stats, affixes, unique/capstone.
       Bonus is left as-is. Sized against a stage-5 card with every stage line showing. */
    var Pfx = "html.ua-ready :is(#panel,body) .detail.item-pop";
    return [
      Pfx + " .detail-scroll .le-base{font-size:" + S + "px !important;font-weight:" + Sw + " !important;color:" + Sc + " !important;line-height:1.3 !important}",
      Pfx + " .detail-scroll .affix{font-size:" + A + "px !important;font-weight:" + Aw + " !important;color:" + Ac + " !important;line-height:1.3 !important;min-height:" + (A + 6) + "px}",
      /* TTPC-307: built-in base (implicit) lines labeled "Base" and separated from rolled affixes by a subtle divider; one stat per line */
      Pfx + " .detail-scroll .le-imp-head{font-size:9.5px !important;line-height:1.1 !important;letter-spacing:.08em;text-transform:uppercase;color:#9a8f7c !important;opacity:.85;margin:1px 0 0 !important;text-align:center}",
      Pfx + " .detail-scroll .affix.le-implicit{color:#d8ccb4 !important;font-weight:600 !important}",
      Pfx + " .detail-scroll .le-imp-div{height:0;border-top:1px solid rgba(232,168,92,.28);margin:2px 18% 2px !important}",
      Pfx + " .detail-scroll .affix.cmp-lost," + Pfx + " .detail-scroll .affix.cmp-lost *{color:#ff6a5a !important}",
      Pfx + " .detail-scroll .affix.skill-other," + Pfx + " .detail-scroll .affix.skill-other *{color:#ff6a5a !important}",
      Pfx + " .detail-scroll .affix.skill-match{color:#6fdc7a !important}",
      ".item-pop-compare .cmp-ring-tabs{display:inline-flex;gap:4px;margin-left:6px;vertical-align:middle}",
      ".item-pop-compare .cmp-ring-tab{padding:1px 6px;min-height:20px;font-size:10px;font-weight:700;border-radius:4px;border:1px solid rgba(232,168,92,.45);background:rgba(24,18,12,.85);color:#d7c7ad;cursor:pointer}",
      ".item-pop-compare .cmp-ring-tab.is-on{background:rgba(224,138,60,.32);border-color:#ffd27a;color:#ffe7b8}",
      Pfx + " .unique-sig," + Pfx + " .unique-sig.capstone{font-size:" + Sp + "px !important;font-weight:" + Sv + " !important;line-height:1.35 !important;margin:6px 0 3px}",
      Pfx + " .unique-sig .unique-sig-name{display:block;font-size:" + Nm + "px !important;font-weight:" + Nw + " !important;letter-spacing:.01em;line-height:1.2 !important;margin:0 0 2px}",
      Pfx + " .le-flavor," + Pfx + " .ttpc-tag," + Pfx + " .ttpc-cost," + Pfx + " .aw-card-line .aw-ichor{font-size:" + I + "px !important;font-weight:" + Iw + " !important;line-height:1.2 !important;color:" + Ic + " !important}",
      Pfx + " .le-req," + Pfx + " .wr-req-line," + Pfx + " .wr-req," + Pfx + " .wr-class{font-size:" + I + "px !important;font-weight:" + Iw + ";line-height:1.2 !important}",
      ".detail.item-pop .le-req,.detail.item-pop .wr-req-line{display:block;margin:3px 0 0;text-align:center}",
      ".detail.item-pop .le-flavor{margin:3px 6px 0;font-style:italic}",
      ".detail.item-pop .ttpc-tag{display:block;margin:2px 0;opacity:.9}",
      ".detail.item-pop .ttpc-cost{margin:2px 0;line-height:1.2}",
      ".detail.item-pop .aw-card-line{display:block;float:none;margin:2px 0 0;padding:0;border:0;background:none;text-align:center}",
      ".detail.item-pop .aw-card-line .aw-h{display:inline-flex;align-items:center;justify-content:center;gap:8px;font-size:" + Wp + "px;font-weight:700;color:#ff9a6a;line-height:1}",
      ".detail.item-pop .aw-card-line .aw-pips{display:inline-flex;align-items:center;gap:" + Pg + "px}",
      ".detail.item-pop .aw-card-line .aw-pip{display:block;width:" + Pp + "px;height:" + Pp + "px;border-radius:50%;box-sizing:border-box;border:2px solid #8a5a2a;background:#2a1c12}",
      ".detail.item-pop .aw-card-line .aw-pip.on{background:#ffb35a;border-color:#ffd27a;box-shadow:0 0 5px rgba(255,179,90,.7)}",
      ".detail.item-pop .aw-card-line .aw-pip.half{background:linear-gradient(90deg,#ffb35a 50%,#2a1c12 50%);border-color:#d9772e}",
      ".detail.item-pop .aw-card-line .aw-ichor{display:block;margin-top:1px;text-align:center}",
      ".detail.item-pop .aw-card-line .aw-l{display:block;margin:2px 0 0;font-size:" + Lp + "px;font-weight:400;line-height:1.25;color:#c8b89a;text-align:left}",
      Pfx + "[data-le-fit='4'] .detail-scroll .le-base," + Pfx + "[data-le-fit='5'] .detail-scroll .le-base{font-size:" + Math.max(12, S-1) + "px !important}",
      Pfx + "[data-le-fit='4'] .detail-scroll .affix," + Pfx + "[data-le-fit='5'] .detail-scroll .affix{font-size:" + Math.max(12, A-1) + "px !important}",
      Pfx + "[data-le-fit='4'] .unique-sig," + Pfx + "[data-le-fit='5'] .unique-sig{font-size:" + Math.max(12, Sp-1) + "px !important}",
      Pfx + "[data-le-fit='4'] .unique-sig-name," + Pfx + "[data-le-fit='5'] .unique-sig-name{font-size:" + Math.max(13, Nm-1) + "px !important}"
    ].join("\n");
  }

  /* v90d (Scott 11:41 AM ET Dec 6): every line of text in an item box is centered, on the main card and the equipped card beside it:
     name, rank / type, item level row, requirements, base stats, affix lines (with their range and green / red compare numbers, and
     the LOSE rows), unique effect and capstone, Cost, set block, Awaken lines, compare rows. Buttons are not touched.
     Turned off by data/ui.json itemBox.center false. Appended after every other item box rule so it wins the cascade. */
  function centerCss(c) {
    if (c.center === false) return "";
    var P = "html.ua-ready :is(#panel,body) .detail.item-pop";
    return [
      P + " .detail-head .detail-name," + P + " .detail-head .detail-name strong," + P + " .detail-head .le-kind," + P + " .item-pop-worn{text-align:center !important}",
      P + " .detail-head .le-ilvl{justify-content:center !important;text-align:center !important}",
      P + " .detail-scroll," + P + " .detail-scroll .le-base," + P + " .detail-scroll .le-flavor," + P + " .unique-sig," + P + " .ttpc-tag," + P + " .ttpc-cost," + P + " .ttpc-bonus," + P + " .ib-dpsline{text-align:center !important}",
      /* v94a: block + inline children so ::before arrow, text, and [T#] chip stay grouped and never orphan onto separate lines */
      P + " .detail-scroll .affix{display:block !important;text-align:center !important;padding-left:2px !important;padding-right:2px !important}",
      P + " .detail-scroll .affix::before{position:static !important;display:inline-block !important;vertical-align:middle !important;margin:0 5px 0 0 !important}",
      /* tchip used margin-left:auto, which shoved the affix text to the left and pinned T1/T2/T4 on the right */
      P + " .detail-scroll .affix .tchip," + P + " .detail-scroll .affix .hchip," + P + " .detail-scroll .affix .affix-meta{display:inline-block !important;vertical-align:middle !important;margin:0 0 0 5px !important;white-space:nowrap !important;order:0 !important}",
      P + " .detail-scroll .affix .hchip{padding:0 3px;font:700 9px/11px var(--ua-label),sans-serif;letter-spacing:.02em;color:#ffcf7a;background:rgba(240,179,90,.16);border:1px solid rgba(240,179,90,.7);border-radius:2px}",
      /* Cost/effect/flavor/set/runeword: inherit center, and keep a little side inset so a full-width paragraph still reads as centered */
      P + " .detail-scroll .ttpc-cost," + P + " .detail-scroll .ttpc-bonus," + P + " .detail-scroll .ttpc-tag," + P + " .detail-scroll .le-flavor," + P + " .detail-scroll .unique-sig," + P + " .detail-scroll .item-set," + P + " .detail-scroll .runeword," + P + " .detail-scroll .le-rune," + P + " .detail-scroll .rw-sig{text-align:center !important;margin-left:auto !important;margin-right:auto !important;max-width:90%;padding-left:8px;padding-right:8px;box-sizing:border-box}",
      P + " .detail-scroll .item-set," + P + " .detail-scroll .item-set *{text-align:center !important}",
      P + " .detail-scroll .compare-head{justify-content:center !important;text-align:center !important}",
      P + " .detail-scroll .compare .le-delta," + P + " .detail-scroll .compare-dual .le-delta{display:flex !important;justify-content:center !important;gap:6px;text-align:center !important}",
      P + " .detail-scroll .compare .le-delta-name," + P + " .detail-scroll .compare .le-delta-val{text-align:center !important}",
      P + " .aw-card-line .aw-l," + P + " .ib-foot," + P + " .le-req," + P + " .wr-req-line{text-align:center !important}"
    ].join("\n");
  }

  /* v90c: view-only fit. Density levels trim spacing and redundant tags only; typography sizes stay in itemBox.type.
     Every number comes from data/ui.json itemBox.fit (levels 1 and 4). */
  function fitCss(c) {
    var f = c.fit || {}, L = f.levels || {}, L1 = L["1"] || {}, L4 = L["4"] || {};
    var Pfx = "html.ua-ready :is(#panel,body) .detail.item-pop";
    var up = function (n) { var a = [], i; for (i = n; i <= 6; i++) a.push("[data-ib-d='" + i + "']"); return ":is(" + a.join(",") + ")"; };
    var o = [];
    /* always: the pinned requirements line and Awaken bubbles share one row when the card is wide enough */
    o.push(Pfx + " .ib-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:0 12px}");
    o.push(Pfx + " .ib-foot > *{margin:0 !important;float:none}");
    o.push(Pfx + " .ib-foot .aw-card-line{display:inline-flex !important;margin:0 !important}");
    if (f.inlineCompare === "hide") {
      o.push(Pfx + " .detail-scroll > .compare," + Pfx + " .detail-scroll > .compare-dual[data-slots='1']{display:none !important}");
      o.push(Pfx + " .detail-scroll > .ib-dpsline{display:block;text-align:center;font-size:" + (f.dpsPx || 10.5) + "px;line-height:1.2;margin:0 0 1px;color:#6fdc7a}");
      o.push(Pfx + " .detail-scroll > .ib-dpsline.bad{color:#ff6a5a}");
      o.push(Pfx + " .detail-scroll > .ib-dpsline .ib-dpslab{color:#8a7a64;font-weight:400}");
      o.push(Pfx + " .detail-scroll > .ib-dpsline b{font-weight:700}");
    }
    if (f.equippedPlaque === "overlay" || f.equippedPlaque === "slim") {
      o.push(Pfx + " .item-pop-worn{display:block !important;margin:0 !important;padding:0 14px !important;border:0 !important;border-image:none !important;font-size:9px !important;line-height:12px !important;letter-spacing:.22em;text-align:center;color:#d9b86a;text-transform:uppercase}");
    }
    /* overflow-x hidden made these three their own scrollers (a 2px wobble); clip instead so nothing in a card scrolls but .detail-scroll */
    o.push(Pfx + " .unique-sig," + Pfx + " .ttpc-cost," + Pfx + " .ttpc-bonus{overflow:clip !important;overflow-clip-margin:3px}");
    if (f.hideDodgeWhileOpen) o.push("body.item-pop-open #ab-dodge{visibility:hidden !important;pointer-events:none !important}");
    /* set items: the set block (name, piece list, bonuses) was the first thing in the scroll and pushed the real stats below the fold.
       It now sits under the affixes, the piece names run as one wrapped line, and the bonuses are info-size lines. */
    var SP = f.setPx || {};
    o.push(Pfx + " .detail-scroll .item-set{display:block;margin:3px 0 0;padding:3px 4px 0;border-top:1px solid rgba(154,116,72,.35);text-align:left}");
    o.push(Pfx + " .detail-scroll .item-set .item-set-name{display:block;font-size:" + (SP.name || 11.5) + "px;font-weight:700;line-height:1.2;margin:0 0 1px}");
    o.push(Pfx + " .detail-scroll .item-set .item-set-piece{display:inline;font-size:" + (SP.piece || 9.5) + "px !important;line-height:1.25;margin:0}");
    o.push(Pfx + " .detail-scroll .item-set .item-set-piece + .item-set-piece::before{content:'\\00b7';margin:0 4px;opacity:.7}");
    o.push(Pfx + " .detail-scroll .item-set .item-set-bonus{display:block;font-size:" + (SP.bonus || 10.5) + "px !important;line-height:1.2;margin:0}");
    /* level 1: tighter spacing */
    var s1 = up(1);
    o.push(Pfx + s1 + " .detail-scroll .affix{min-height:" + (L1.affixMinH || 0) + "px !important;line-height:" + (L1.lineHeight || 1.2) + " !important}");
    o.push(Pfx + s1 + " .detail-scroll .le-base{line-height:" + (L1.lineHeight || 1.2) + " !important}");
    o.push(Pfx + s1 + " .unique-sig," + Pfx + s1 + " .unique-sig.capstone{margin:" + (L1.sigMargin || "3px 0 2px") + " !important;line-height:" + (L1.lineHeight || 1.2) + " !important}");
    o.push(Pfx + s1 + " .unique-sig .unique-sig-name{margin:" + (L1.sigNameMargin || "0") + " !important}");
    o.push(Pfx + s1 + " .ttpc-cost," + Pfx + s1 + " .ttpc-bonus," + Pfx + s1 + " .ttpc-tag{margin:" + (L1.costMargin || "1px 0") + " !important}");
    o.push(Pfx + s1 + " .detail-scroll{padding-left:" + (L1.scrollPadX != null ? L1.scrollPadX : 2) + "px !important;padding-right:" + (L1.scrollPadX != null ? L1.scrollPadX : 2) + "px !important}");
    o.push(Pfx + " .detail-scroll{padding-top:1px !important}");
    o.push(Pfx + s1 + " .detail-head{padding-bottom:" + (L1.headPadBottom || 0) + "px !important;margin-bottom:0 !important;min-height:" + (L1.headMinH || 50) + "px !important}");
    o.push(Pfx + s1 + " .detail-actions{padding-top:" + (L1.actionsPadTop != null ? L1.actionsPadTop : 1) + "px !important}");
    o.push(Pfx + s1 + " .ib-foot{padding:" + (L1.footPad || "1px 8px") + " !important}");
    /* level 2: no flavor, no drops-from line */
    o.push(Pfx + up(2) + " .le-flavor," + Pfx + up(2) + " .ttpc-tag{display:none !important}");
    /* inactive text (locked capstone, 'Not active' and 'Overrides' notes) is reference, not an effect you have: it steps down to 11px / 10px */
    var L2 = L["2"] || {};
    o.push(Pfx + up(2) + " .unique-sig.is-locked," + Pfx + up(2) + " .unique-sig.is-locked :is(.unique-sig-lock,.unique-sig-lockname,.unique-sig-lockhint){font-size:" + (L2.lockedPx || 11) + "px !important;line-height:1.2 !important}");
    o.push(Pfx + up(2) + " .unique-sig-idle," + Pfx + up(2) + " .unique-sig-override{font-size:" + (L2.notePx || 10) + "px !important;line-height:1.2 !important;margin-top:1px !important}");
    /* level 3: slim Item level row, ring pair blocks hidden */
    var s3 = up(3);
    o.push(Pfx + s3 + " .detail-head .le-ilvl .le-headpips{display:none !important}");
    o.push(Pfx + s3 + " .detail-head .le-ilvl .btn{min-height:20px !important;padding:0 6px !important}");
    o.push(Pfx + s3 + " .detail-head{min-height:0 !important}");
    o.push(Pfx + s3 + " .detail-head > .small.muted:not(.le-kind){display:none !important}");
    o.push(Pfx + s3 + " .detail-scroll > .compare-dual{display:none !important}");
    /* wide cards: the kind line and the Item level row share one row (set by fitPass from itemBox.fit.headMergeW) */
    o.push(Pfx + "[data-ib-merge] .detail-head{grid-template-columns:44px minmax(0,1fr) auto !important;grid-template-areas:'ico name name' 'ico kind ilvl' !important;padding-right:2px !important;min-height:0 !important}");
    o.push(Pfx + "[data-ib-merge] .detail-head .detail-name{grid-area:name !important;padding-right:" + (cfg().rangesHeadPad || 90) + "px}");
    o.push(Pfx + "[data-ib-merge] .detail-head .le-kind{grid-area:kind !important;grid-column:2 !important;align-self:center}");
    o.push(Pfx + "[data-ib-merge] .detail-head .le-ilvl{grid-area:ilvl !important;grid-column:3 !important;justify-content:flex-end;flex-wrap:nowrap;padding-right:" + Math.max(40, (cfg().rangesHeadPad || 90) - 2) + "px}");
    o.push(Pfx + "[data-ib-merge] .detail-head .le-ilvl .le-headpips{display:none !important}");
    /* level 4: stats and effects at 12px (never smaller), minimum line gaps */
    var s4 = up(4);
    o.push(Pfx + s4 + " .detail-scroll .item-set .item-set-piece{display:none !important}");
    o.push(Pfx + s4 + " .cmp-lost-tag{padding:0 3px !important;font-size:9px !important;line-height:11px !important;margin-right:4px !important}");
    o.push(Pfx + s4 + " .cmp-gain-tag{padding:0 3px !important;font-size:9px !important;line-height:11px !important;margin-right:4px !important}");
    o.push(Pfx + s4 + " .detail-scroll .le-base{font-size:" + (L4.statPx || 12) + "px !important;line-height:" + (L4.lineHeight || 1.12) + " !important}");
    o.push(Pfx + s4 + " .detail-scroll .affix{font-size:" + (L4.affixPx || 12) + "px !important;line-height:" + (L4.lineHeight || 1.12) + " !important}");
    o.push(Pfx + s4 + " .unique-sig," + Pfx + s4 + " .unique-sig.capstone{font-size:" + (L4.sigPx || 12) + "px !important;line-height:" + (L4.lineHeight || 1.12) + " !important}");
    o.push(Pfx + s4 + " .unique-sig .unique-sig-name{font-size:" + (L4.sigNamePx || 13) + "px !important}");
    o.push(Pfx + s4 + " .ttpc-cost," + Pfx + s4 + " .ttpc-bonus," + Pfx + s4 + " .le-req," + Pfx + s4 + " .wr-req{line-height:" + (L4.infoLineHeight || 1.1) + " !important}");
    /* level 5: last resort, still no scroll: inactive text 10px / 9.5px, minimum line gaps, DPS line dropped */
    var s5 = up(5), L5 = L["5"] || {};
    o.push(Pfx + s5 + " .unique-sig.is-locked," + Pfx + s5 + " .unique-sig.is-locked :is(.unique-sig-lock,.unique-sig-lockname,.unique-sig-lockhint){font-size:" + (L5.lockedPx || 10) + "px !important;line-height:1.15 !important}");
    o.push(Pfx + s5 + " .unique-sig-idle," + Pfx + s5 + " .unique-sig-override{font-size:" + (L5.notePx || 9.5) + "px !important;line-height:1.1 !important;margin-top:0 !important}");
    o.push(Pfx + s5 + " .detail-scroll .affix," + Pfx + s5 + " .detail-scroll .le-base{line-height:" + (L5.lineHeight || 1.06) + " !important}");
    o.push(Pfx + s5 + " .detail-scroll > .ib-dpsline{display:none !important}");
    /* v94a (Scott t1904u / Dec 18 rule): every LOSE stat goes one per line, never side by side and never hidden. */
    o.push(Pfx + " .detail-scroll .affix.cmp-lost{display:block !important;width:100% !important;box-sizing:border-box}");
    o.push(Pfx + s5 + " .item-set .item-set-bonus{font-size:" + (L5.setBonusPx || 9.5) + "px !important;line-height:1.1 !important}");
    o.push(Pfx + s5 + " .item-set .item-set-name{font-size:" + (L5.setNamePx || 10.5) + "px !important}");
    /* v90w r97 level 6, the Equipped side of a compare only, when two unique cards cannot both fit: its Cost prose is hidden and each
       effect keeps one line (name + start); Mimic Strike keeps its full line. Its own card (one tap) shows everything. */
    o.push("#detail-compare[data-ib-d='6'] .ttpc-cost{display:none !important}");
    o.push("#detail-compare[data-ib-d='6'] .unique-sig:not(.le-mimic){display:-webkit-box !important;-webkit-box-orient:vertical !important;-webkit-line-clamp:2;overflow:hidden !important}");
    o.push("#detail-compare[data-ib-d='6'] .unique-sig.capstone{-webkit-line-clamp:1}");
    o.push("#detail-compare[data-ib-d='6'] .unique-sig:not(.le-mimic) *{display:inline !important}");
    return o.join("\n");
  }
  function applyVars() {
    var c = cfg();
    var s = document.getElementById("ab-itembox-style");
    if (!s) {
      s = document.createElement("style");
      s.id = "ab-itembox-style";
      document.head.appendChild(s);
    }
    s.textContent = [
      ":root{--ib-pad:" + c.pad + "px;--ib-icon:" + c.icon + "px;--ib-icon-gap:" + c.iconGap + "px;--ib-strip-gap:" + c.stripGap + "px;--ib-equip-h:" + (c.rowMinH || c.equipH) + "px;--ib-row-gap:" + (c.rowGap || 4) + "px;--ib-row-fs:" + (c.rowFont || 13) + "px;--ib-row-pad:" + (c.rowPadX || 6) + "px;--ib-keep-w:" + (c.keepW || 44) + "px;--ib-z:" + c.z + ";--ib-tip-z:" + c.tipZ + ";}",
      "#item-pop-back{z-index:calc(var(--ib-z) - 1);}",
      "#panel .detail.item-pop,.detail.item-pop{z-index:var(--ib-z);display:flex;flex-direction:column;overflow-x:visible !important;overflow-y:hidden !important;max-width:min(" + c.maxW + "px, calc(100vw - 16px - var(--safe-l,0px) - var(--safe-r,0px)));max-height:calc(100vh - 2 * var(--ib-pad, 8px));}",
      ".detail.item-pop-compare{z-index:calc(var(--ib-z) + 1);}",
      "body.item-pop-open #hud #toasts,body.item-pop-open #hud #hint{display:none !important;visibility:hidden;pointer-events:none;}",
      ".detail.item-pop .detail-head{flex:0 0 auto}",
      ".detail.item-pop .ib-foot{flex:0 0 auto;flex-shrink:0;padding:2px 8px 2px;text-align:center;background:#1a1410;position:relative;z-index:2}",
      ".detail.item-pop .detail-actions{flex:0 0 auto;flex-shrink:0;background:#1a1410;padding-top:2px;border-top:1px solid rgba(154,116,72,0.45);position:relative;z-index:3}",
      ".detail.item-pop .detail-actions .row{display:flex;flex-wrap:nowrap;align-items:stretch;gap:var(--ib-row-gap);margin:0;}",
      ".detail.item-pop .detail-actions.is-empty{display:none;}",
      ":is(#panel,body) .detail.item-pop .detail-actions .row > .btn{flex:1 1 0;min-width:0;min-height:var(--ib-equip-h);display:inline-flex;align-items:center;justify-content:center;gap:4px;font-size:var(--ib-row-fs);font-weight:700;padding:0 var(--ib-row-pad);white-space:normal;line-height:1.15;}",
      ":is(#panel,body) .detail.item-pop .detail-actions .row > .btn.item-drop-inline{flex:1 1 0;min-width:0;padding:0 var(--ib-row-pad);}",
      ".detail.item-pop .detail-actions .btn.item-drop-inline svg{width:14px;height:14px;flex:0 0 auto;fill:currentColor;}",
      ":is(#panel,body) .detail.item-pop .detail-actions .row > .keep-lock{flex:0 0 var(--ib-keep-w);width:var(--ib-keep-w);min-width:var(--ib-keep-w);min-height:var(--ib-equip-h);margin:0;padding:0 4px;justify-content:center;gap:3px;}",
      ":is(#panel,body) .detail.item-pop .detail-actions .row > .keep-lock input{width:18px;height:18px;}",
      /* v89g: unique effect, Cost and Bonus always wrap inside the card (never clip at the right edge) */
      ".detail.item-pop .unique-sig,.detail.item-pop .ttpc-cost,.detail.item-pop .ttpc-bonus{white-space:normal !important;overflow-x:hidden !important;overflow-y:visible !important;text-overflow:unset !important;-webkit-line-clamp:unset !important;line-clamp:unset !important;display:block;max-width:100%;min-width:0;box-sizing:border-box;overflow-wrap:anywhere;word-break:break-word;}",
      /* v89g: compact the head and stack reqs on one row so stats + Cost + effect fit on 844x390 without a scroll */
      ".detail.item-pop .detail-head{padding-bottom:2px;margin-bottom:2px;padding-right:" + (c.rangesHeadPad || 90) + "px !important}",
      ".detail.item-pop .detail-head .ib-ranges{right:" + (c.rangesBtnRight || 40) + "px;width:" + (c.rangesBtnW || 44) + "px !important;min-width:" + (c.rangesBtnW || 44) + "px !important;height:" + (c.rangesBtnW || 44) + "px !important;min-height:" + (c.rangesBtnW || 44) + "px !important;line-height:" + (c.rangesBtnW || 44) + "px !important}",
      typeCss(c),
      fitCss(c),
      ".detail.item-pop .item-consume-tip{margin:0 0 2px;padding:1px 6px;font-size:10px;line-height:1.15;}",
      ".detail.item-pop[data-ib-tight] .le-flavor{display:none;}",
      ".detail.item-pop[data-ib-tight] .ttpc-cost,.detail.item-pop[data-ib-tight] .ttpc-bonus{margin:1px 0;line-height:1.12;}",
      ".detail.item-pop[data-ib-tight] .detail-actions{padding-top:2px;}",
      "html.ua-ready :is(#panel,body) .detail.item-pop .detail-scroll{flex:1 1 auto;min-height:0;min-width:0;overflow-x:hidden !important;overflow-y:auto !important;contain:paint;isolation:isolate;clip-path:inset(0);z-index:0}",
      "html.ua-ready :is(#panel,body) .detail.item-pop .ib-foot{z-index:4}",
      ".item-side-strip{position:absolute;top:40px;display:flex;flex-direction:column;gap:var(--ib-icon-gap);z-index:8;pointer-events:auto;}",
      /* r409: vendor Sell sits in the card footer, with its sale price. */
      ".detail.item-pop .detail-actions .btn.item-sell-inline{display:flex;min-width:0;text-align:center;overflow-wrap:anywhere;}",
      ":is(#panel,body) .detail.item-pop .detail-actions .row:has(> .item-sell-inline) > .btn{padding:0 2px;gap:2px;font-size:12px;}",
      ":is(#panel,body) .detail.item-pop .detail-actions .row:has(> .item-sell-inline) > .btn svg{display:none;}",
      ".item-side-strip.strip-right{left:100%;right:auto;margin-left:var(--ib-strip-gap);margin-right:0;}",
      ".item-side-strip.strip-left{right:100%;left:auto;margin-right:var(--ib-strip-gap);margin-left:0;}",
      "#panel .detail.item-pop .item-icon-btn,.detail.item-pop .item-icon-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;width:var(--ib-icon) !important;min-width:var(--ib-icon) !important;min-height:var(--ib-icon) !important;max-width:var(--ib-icon);padding:4px 2px 3px;margin:0;border-radius:10px;font-size:9px !important;line-height:1.1;font-weight:600;letter-spacing:0.02em;flex:0 0 auto;}",
      ".item-icon-btn svg{width:18px;height:18px;flex:0 0 auto;fill:currentColor;}",
      ".item-icon-btn .item-icon-lab{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".item-icon-btn.primary{font-weight:700;}",
      ".item-drop-confirm .drop-noask{display:flex;align-items:center;gap:8px;margin-top:8px;min-height:32px;font-size:14px;color:#d9ccb4;cursor:pointer}.item-drop-confirm .drop-noask input{width:20px;height:20px;margin:0;accent-color:#c8862a}",
      ".item-drop-confirm{display:none;position:absolute;left:8px;right:8px;bottom:8px;z-index:6;margin:0;padding:8px;border-radius:10px;border:1px solid var(--line,#9a7448);background:#1a1410;box-shadow:0 8px 20px rgba(0,0,0,0.55);}",
      ".item-drop-confirm.on{display:block;}",
      ".item-drop-confirm .drop-ask{display:block;margin:0 0 6px;font-size:13px;}",
      ".item-drop-confirm .row{display:flex;gap:6px;margin:0;}",
      ".item-drop-confirm .btn{flex:1 1 40%;min-height:40px;}",
      ".item-flag.consume-hint{color:var(--ember-2,#e39a45);line-height:1.35;white-space:normal;margin:4px 0 6px;padding:5px 7px;border:1px solid rgba(224,177,90,0.45);border-radius:8px;background:rgba(20,14,10,0.6);}"
    ].join("\n");
    var ts = document.getElementById("ab-itembox-type");
    if (!ts) { ts = document.createElement("style"); ts.id = "ab-itembox-type"; }
    ts.textContent = typeCss(c) + "\n" + centerCss(c);
    document.head.appendChild(ts);
  }

  function ICO(d) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
  }
  var ARROW_R = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10.5h11.2l-4-4L12.3 4.4 20 12l-7.7 7.6-2.1-2.1 4-4H3z"/></svg>';
  var ARROW_L = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 10.5H9.8l4-4-2.1-2.1L4 12l7.7 7.6 2.1-2.1-4-4H21z"/></svg>';
  var ICONS = {
    unequip: ICO("M8 3l2 2h4l2-2 3 2v3l-3-1v12H8V7L5 8V5l3-2zm2 6v2h4V9h-4z"),
    stash: ICO("M4 7h16v3H4V7zm1 4h14v8H5v-8zm2 2v2h10v-2H7z"),
    drop: ICO("M12 3v10.2l3.5-3.5 1.4 1.4L12 16.9 7.1 11.1l1.4-1.4L11 13.2V3h1zM5 19h14v2H5v-2z"),
    consume: ICO("M12 2s5 5 5 9a5 5 0 1 1-10 0c0-4 5-9 5-9zm0 8c-1.2 0-2 .9-2 2.2 0 1.5 1 2.3 2 3.3 1-1 2-1.8 2-3.3 0-1.3-.8-2.2-2-2.2z"),
    sell: ICO("M12 2l2.2 4.5L19 7.2l-3.5 3.4.8 4.9L12 13.8 7.7 15.5l.8-4.9L5 7.2l4.8-.7L12 2z"),
    pack: ICO("M8 5l1-2h6l1 2h4v14H4V5h4zm2 3v2h4V8h-4z"),
    shared: ICO("M4 8h7v10H4V8zm9 0h7v10h-7V8zM7 5h3v2H7V5zm9 0h3v2h-3V5z"),
    pouch: ICO("M9 3h6l-1.2 3H15a4 4 0 014 4v1c0 5-2.6 9-7 9s-7-4-7-9v-1a4 4 0 014-4h1.2L9 3zm3 8a2 2 0 100 4 2 2 0 000-4z"),
    cube: ICO("M3 7l9-4 9 4v10l-9 4-9-4V7zm9 2l6-2.6-6-2.7-6 2.7L12 9zm-7 1.2V16l6 2.7V12.4L5 10.2zm14 0l-6 2.2v6.3l6-2.7v-5.8z"),
    sleep: ICO("M13 3a8 8 0 1 0 8 9 6.5 6.5 0 0 1-8-9z"),
    awaken: ICO("M11 4h2v3h-2V4zm0 13h2v3h-2v-3zM4 11h3v2H4v-2zm13 0h3v2h-3v-2zM6.2 6.2l1.4-1.4 2.1 2.1-1.4 1.4-2.1-2.1zm8.1 8.1l2.1 2.1-1.4 1.4-2.1-2.1 1.4-1.4zM6.2 17.8l2.1-2.1 1.4 1.4-2.1 2.1-1.4-1.4zm8.1-8.1l2.1-2.1 1.4 1.4-2.1 2.1-1.4-1.4zM12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8z"),
    bind: ICO("M8 4h8v2H8V4zm-2 3h12v13H6V7zm3 3v7h2v-7H9zm4 0v7h2v-7h-2z"),
    insert: ICO("M11 3h2v10h3l-4 5-4-5h3V3zm-7 16h16v2H4v-2z"),
    pry: ICO("M7 4l10 10-2 2-3-3-5 5H4v-3l5-5-3-3 2-2zm9.5 9.5L19 16l-3 3-2.5-2.5 3-3z"),
    quill: ICO("M7 20l-3-3 9-11 5 5-11 9zm9-13l2-3 3 2-3 3-2-2z"),
    more: ICO("M6 11h12v2H6v-2z")
  };

  function metaFor(btn) {
    var act = btn.getAttribute("data-act") || "";
    var dest = btn.getAttribute("data-dest") || "";
    var text = (btn.textContent || "").replace(/\s+/g, " ").trim();
    if (act === "unequip" && dest === "stash") return { icon: "stash", label: "Stash" };
    if (act === "unequip") return { icon: "unequip", label: "Unequip" };
    if (act === "drop") return { icon: "drop", label: "Drop" };
    if (act === "to-stash") return { icon: "stash", label: "Stash" };
    if (act === "to-shared") return { icon: "shared", label: "Shared" };
    if (act === "to-pack") return { icon: "pack", label: "Pack" };
    if (act === "to-charms") return { icon: "pouch", label: "Pouch" };
    if (act === "to-cube") return { icon: "cube", label: "Put in cube" };
    if (act === "consume-into") return { icon: "consume", label: "Consume" };
    if (act === "consume-sleep") return { icon: "sleep", label: "Sleep" };
    if (act === "consume-awaken") return { icon: "awaken", label: "Awaken" };
    if (act === "sell") return { icon: "sell", label: text.replace(/^Sell\s*/i, "Sell") || "Sell" };
    if (act === "bind-set") return { icon: "bind", label: "Bind" };
    if (act === "insert") return { icon: "insert", label: "Insert" };
    if (act === "pry") return { icon: "pry", label: "Pry" };
    if (act === "equip-hire") return { icon: "quill", label: "Quill" };
    if (act === "buy" || act === "tt-tv-bag") return { icon: "more", label: "Buy" };
    if (act === "buy-equip" || act === "tt-tv-equip") return { icon: "more", label: "Buy and equip" };
    var short = text.split(" ")[0] || "Use";
    if (short.length > 8) short = short.slice(0, 8);
    return { icon: "more", label: short };
  }

  function isPrimary(btn) {
    var act = btn.getAttribute("data-act");
    return act === "equip" || act === "buy" || act === "tt-tv-bag" || act === "tt-tv-equip" || btn.hasAttribute("data-charm-move") || btn.hasAttribute("data-card-primary"); // v84y: Slot charm / Unslot sit in the card like Equip; v87: book Read too; v89b: Test Vendor Buy / Buy and equip stay the wide card buttons
  }

  function restyleIcon(btn) {
    var m = metaFor(btn);
    var ico = ICONS[m.icon] || ICONS.more;
    btn.classList.add("item-icon-btn");
    btn.classList.remove("equip-btn", "slim");
    if (btn.getAttribute("data-act") === "consume-into" || btn.getAttribute("data-act") === "consume-awaken") {
      btn.classList.add("primary");
    }
    btn.innerHTML = ico + '<span class="item-icon-lab">' + m.label + "</span>";
    if (!btn.getAttribute("aria-label")) btn.setAttribute("aria-label", m.label);
    if (m.label === "Unequip" && (btn.textContent || "").indexOf("Unequip") < 0) {
      /* label is already Unequip in .item-icon-lab */
    }
    return btn;
  }

  function hideConfirm(box) {
    var conf = box && box.querySelector(".item-drop-confirm");
    if (conf) conf.classList.remove("on");
  }

  function fillAsk(s, o) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : m; }); }
  function dropTarget() {
    var A = root.ASHBOUND, s = A && A.state, uid = s && s.ui && s.ui.selected && s.ui.selected.uid;
    if (!uid) return null;
    if (root.ABLeGame && ABLeGame.find) { var hit = ABLeGame.find(uid); if (hit && hit.item) return hit; }
    var p = s && s.player; if (!p) return null;
    var k, i, eq = p.equipment || {}, ch = (p.charms && p.charms.items) || [];
    for (k in eq) if (eq[k] && eq[k].uid === uid) return { item: eq[k], where: "equip" };
    for (i = 0; i < ch.length; i++) if (ch[i] && ch[i].uid === uid) return { item: ch[i], where: "charms" };
    return null;
  }
  function dropAskText() {
    var b = ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}).itemBox || {};
    var info = dropTarget(), name = (info && info.item && info.item.name) || "this item";
    var worn = !!(info && (info.where === "equip" || info.where === "charms"));
    var tmpl = worn ? (b.dropAskWorn || "Are you sure? Drop {name}?") : (b.dropAsk || "Drop {name}?");
    return fillAsk(tmpl, { name: name });
  }
  /* v87d (Scott: let me turn off the second 'are you sure' on Drop): settings.dropConfirm (saved, default on). Off = Drop acts at once.
     Settings button (data-act drop-confirm) and the confirm's 'Don't ask again' box. Text: data/ui.json itemBox.dropConfirmOn/Off/dropNoAsk. */
  function IB() { return ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}).itemBox || {}; }
  function sets() { var A = root.ASHBOUND; return (A && A.state && A.state.settings) || null; }
  function confirmOn() { var st = sets(); return !(st && st.dropConfirm === false); }
  function saveSets() { var st = sets(); try { if (st && root.ABLeHost && ABLeHost.xe) ABLeHost.xe(st); } catch (e) {} }
  function setConfirm(v) { var st = sets(); if (!st) return; st.dropConfirm = !!v; saveSets(); }
  function dropConfirmButton(st) {
    var b = IB(), on = !(st && st.dropConfirm === false);
    return '<button class="btn" data-act="drop-confirm">' + String(on ? (b.dropConfirmOn || "Confirm before dropping: on") : (b.dropConfirmOff || "Confirm before dropping: off")) + "</button>";
  }
  function hookConfirm() {
    if (!root.ABLeGame || !ABLeGame.HOOK) { setTimeout(hookConfirm, 60); return; }
    ABLeGame.HOOK["drop-confirm"] = function (H) {
      var st = H.o.settings; st.dropConfirm = st.dropConfirm === false; if (H.xe) H.xe(st);
      var b = IB(); return { toast: st.dropConfirm ? (b.dropConfirmToastOn || "Drop will ask first.") : (b.dropConfirmToastOff || "Drop acts at once."), save: false };
    };
  }
  function showConfirm(box) {
    var conf = box && box.querySelector(".item-drop-confirm");
    if (!conf) return;
    var b = ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}).itemBox || {};
    var ask = conf.querySelector(".drop-ask");
    if (ask) ask.textContent = dropAskText();
    var kbtn = conf.querySelector("[data-drop-cancel]");
    var ybtn = conf.querySelector("[data-drop-ok]");
    if (kbtn) kbtn.textContent = b.dropKeep || "Keep";
    if (ybtn) ybtn.textContent = b.dropYes || "Drop";
    var nk = conf.querySelector("[data-drop-noask]"); if (nk) nk.checked = false;
    conf.classList.add("on");
  }

  function pinFooter(box) {
    if (!box) return;
    var scroll = box.querySelector(".detail-scroll");
    if (!scroll) return;
    var actions = box.querySelector(".detail-actions");
    var foot = box.querySelector(".ib-foot");
    if (!foot) {
      foot = document.createElement("div");
      foot.className = "ib-foot";
      if (actions && actions.parentNode === box) box.insertBefore(foot, actions);
      else box.appendChild(foot);
    }
    /* Flavor stays in the scroll so the unique effect keeps viewport height; reqs and pips stay pinned. */
    var sels = [".le-req", ".wr-req-line", ".aw-card-line", "[data-aw-card]", "[data-aba-box]"], i, el;
    for (i = 0; i < sels.length; i++) {
      el = scroll.querySelector(sels[i]);
      if (el && el.parentNode !== foot) foot.appendChild(el);
    }
    if (!foot.childNodes.length && foot.parentNode) foot.parentNode.removeChild(foot);
  }
  function decorate(box) {
    if (!box || !box.classList.contains("item-pop")) return;
    if (box.getAttribute("data-ab-decorated") === "1") return;
    box.setAttribute("data-ab-decorated", "1");
    addRangesBtn(box);
    var actions = box.querySelector(".detail-actions");
    var row = actions && actions.querySelector(".row");
    var scroll = box.querySelector(".detail-scroll");
    var strip = document.createElement("div");
    strip.className = "item-side-strip strip-right";
    strip.setAttribute("role", "group");
    strip.setAttribute("aria-label", "Item actions");

    // v84k: Drop sits inside the card, next to Equip, as a normal iron button. Beside the card it could end up
    // under the compare card or the Island on iPhone 17 landscape.
    var dropBtn = null, xferBtn = null, bagBtn = null, uneqBtn = null, sellBtn = null;
    var oneRow = cfg().singleRow !== false;
    /* v87d / v89g: To Stash / To Bag / Unequip sit in the same bottom row as Keep, Equip and Drop (all variants, including the equipped compare card). */
    function xferKind(btn) {
      var a = btn.getAttribute("data-act"), t = dropTarget();
      if (a === "to-stash" || (a === "unequip" && btn.getAttribute("data-dest") === "stash")) return "toStash";
      if (a === "to-pack" && t && t.where === "stash") return "toBag";
      return null;
    }
    /* v84k: at the vendor the Equipped compare card is for reading only; no Unequip / Stash / Drop on it. */
    var A0 = root.ASHBOUND, _panel = A0 && A0.state && A0.state.ui && A0.state.ui.panel, atVendor = box.id === "detail-compare" && (_panel === "vendor" || _panel === "testvendor"); // v89b: Test Vendor compare card is read-only too
    function bagCfg() { var b = ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}).itemBox || {}; return { enabled: b.toBagWornEnabled, label: b.toBagWorn || "To Bag" }; }
    function take(btn) {
      if (!btn || isPrimary(btn)) return;
      if (btn.hasAttribute("data-inline")) return; // v86: in-card choices (book read)
      if (atVendor) {
        var a0 = btn.getAttribute("data-act");
        if (a0 !== "deselect" && a0 !== "item-details") btn.remove();
        return;
      }
      if (btn.getAttribute("data-act") === "drop" && !btn.hasAttribute("data-drop-ok")) {
        if (!dropBtn) dropBtn = btn; else btn.remove();
        return;
      }
      if (!xferBtn && xferKind(btn)) { xferBtn = btn; return; }
      /* v89g: Unequip joins Keep / To Stash / Drop in the bottom row; skip the To Bag clone (same action). */
      if (btn.getAttribute("data-act") === "unequip" && btn.getAttribute("data-dest") !== "stash") {
        if (oneRow) { if (!uneqBtn) uneqBtn = btn; else btn.remove(); return; }
        if (!bagBtn && box.id !== "detail-compare" && bagCfg().enabled !== false) bagBtn = btn.cloneNode(true);
      }
      if (btn.getAttribute("data-act") === "sell" && !sellBtn) { sellBtn = btn; return; }
      restyleIcon(btn);
      strip.appendChild(btn);
    }
    if (row) {
      [].slice.call(row.querySelectorAll("button")).forEach(take);
    }
    if (scroll) {
      [].slice.call(scroll.querySelectorAll("button[data-act]")).forEach(take);
    }
    if (strip.children.length) box.appendChild(strip);
    if (dropBtn) {
      if (!row) {
        if (!actions) { actions = document.createElement("div"); actions.className = "detail-actions"; box.appendChild(actions); }
        row = document.createElement("div"); row.className = "row"; actions.appendChild(row);
      }
      dropBtn.classList.add("btn", "item-drop-inline");
      dropBtn.classList.remove("slim", "primary", "item-icon-btn", "equip-btn");
      dropBtn.innerHTML = ICONS.drop + '<span class="item-drop-lab">Drop</span>';
      dropBtn.setAttribute("aria-label", "Drop");
      row.appendChild(dropBtn);
      actions.classList.remove("is-empty");
    }
    if (xferBtn) {
      if (!row) {
        if (!actions) { actions = document.createElement("div"); actions.className = "detail-actions"; box.appendChild(actions); }
        row = document.createElement("div"); row.className = "row"; actions.appendChild(row);
      }
      var bx = ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}).itemBox || {}, xk = xferKind(xferBtn), xl = xk === "toBag" ? (bx.toBag || "To Bag") : (bx.toStash || "To Stash");
      xferBtn.classList.add("btn", "item-drop-inline", "item-xfer-inline"); xferBtn.classList.remove("slim", "primary", "item-icon-btn", "equip-btn");
      xferBtn.setAttribute("data-xfer", xk);
      xferBtn.innerHTML = (xk === "toBag" ? ARROW_L : ARROW_R) + '<span class="item-drop-lab">' + xl + "</span>";
      xferBtn.setAttribute("aria-label", xl);
      if (dropBtn && dropBtn.parentNode === row) row.insertBefore(xferBtn, dropBtn); else row.appendChild(xferBtn);
      actions.classList.remove("is-empty");
    }
    if (uneqBtn) {
      if (!row) {
        if (!actions) { actions = document.createElement("div"); actions.className = "detail-actions"; box.appendChild(actions); }
        row = document.createElement("div"); row.className = "row"; actions.appendChild(row);
      }
      uneqBtn.classList.add("btn", "item-drop-inline"); uneqBtn.classList.remove("slim", "primary", "item-icon-btn", "equip-btn");
      uneqBtn.innerHTML = '<span class="item-drop-lab">Unequip</span>';
      uneqBtn.setAttribute("aria-label", "Unequip");
      row.appendChild(uneqBtn);
      actions.classList.remove("is-empty");
    }
    if (bagBtn && !oneRow) {
      if (!row) {
        if (!actions) { actions = document.createElement("div"); actions.className = "detail-actions"; box.appendChild(actions); }
        row = document.createElement("div"); row.className = "row"; actions.appendChild(row);
      }
      var bl = bagCfg().label;
      bagBtn.classList.add("btn", "item-drop-inline", "item-xfer-inline", "item-bag-worn"); bagBtn.classList.remove("slim", "primary", "item-icon-btn", "equip-btn");
      bagBtn.setAttribute("data-xfer", "toBagWorn");
      bagBtn.innerHTML = ARROW_L + '<span class="item-drop-lab">' + bl + "</span>";
      bagBtn.setAttribute("aria-label", bl);
      if (dropBtn && dropBtn.parentNode === row) row.insertBefore(bagBtn, dropBtn); else row.appendChild(bagBtn);
      actions.classList.remove("is-empty");
    }
    if (sellBtn) {
      if (!row) {
        if (!actions) { actions = document.createElement("div"); actions.className = "detail-actions"; box.appendChild(actions); }
        row = document.createElement("div"); row.className = "row"; actions.appendChild(row);
      }
      var sellLabel = (sellBtn.textContent || "").replace(/\s+/g, " ").trim() || "Sell";
      sellBtn.classList.add("btn", "item-drop-inline", "item-sell-inline");
      sellBtn.classList.remove("slim", "primary", "item-icon-btn", "equip-btn");
      sellBtn.innerHTML = '<span class="item-drop-lab"></span>';
      sellBtn.firstChild.textContent = sellLabel;
      sellBtn.setAttribute("aria-label", sellLabel);
      row.insertBefore(sellBtn, row.firstChild);
      actions.classList.remove("is-empty");
    }
    if (row && oneRow) {
      var keep = row.querySelector(".keep-lock");
      var pris = [].slice.call(row.querySelectorAll(".btn[data-act=equip], .btn[data-act=buy], .btn[data-act=tt-tv-bag], .btn[data-act=tt-tv-equip], .btn[data-charm-move], .btn[data-card-primary]"));
      var bits = [];
      if (keep) bits.push(keep);
      pris.forEach(function (p0) { bits.push(p0); });
      if (sellBtn) bits.push(sellBtn);
      if (uneqBtn) bits.push(uneqBtn);
      if (xferBtn) bits.push(xferBtn);
      if (dropBtn) bits.push(dropBtn);
      bits.forEach(function (el) { if (el && el.parentNode === row) row.appendChild(el); });
    }
    if (actions && row && !row.querySelector("button") && !row.querySelector(".keep-lock")) actions.classList.add("is-empty");

    if (!atVendor && !box.querySelector(".item-drop-confirm")) {
      var conf = document.createElement("div");
      conf.className = "item-drop-confirm";
      var b0 = ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}).itemBox || {};
      conf.innerHTML = '<span class="drop-ask">' + dropAskText() + '</span><div class="row">' +
        '<button type="button" class="btn slim" data-drop-cancel="1">' + (b0.dropKeep || "Keep") + '</button>' +
        '<button type="button" class="btn slim primary" data-act="drop" data-drop-ok="1">' + (b0.dropYes || "Drop") + '</button>' +
        "</div>" +
        '<label class="drop-noask"><input type="checkbox" data-drop-noask="1"><span>' + (b0.dropNoAsk || "Don't ask again") + "</span></label>";
      box.appendChild(conf);
    }
  }

  function stripW(box) {
    var strip = box && box.querySelector(".item-side-strip");
    if (!strip || !strip.children.length) return 0;
    var c = cfg();
    var w = strip.getBoundingClientRect().width;
    return (w || c.icon) + c.stripGap;
  }

  function setStripSide(box, side) {
    var strip = box && box.querySelector(".item-side-strip");
    if (!strip) return;
    strip.classList.toggle("strip-left", side === "left");
    strip.classList.toggle("strip-right", side !== "left");
  }

  /* v89g (Scott t1258u): size the card to affixes + unique effect + Cost/Bonus + action row first (no cutoff), then shrink toward maxH so it covers less of 844x390. The compare block may scroll. */
  function addBoxChrome(el, h) {
    var view = el.ownerDocument.defaultView;
    var worn = el.querySelector(".item-pop-worn");
    var head = el.querySelector(".detail-head");
    var tip = el.querySelector("#item-consume-tip, .item-consume-tip");
    var foot = el.querySelector(".ib-foot");
    var actions = el.querySelector(".detail-actions");
    if (worn && worn.offsetParent !== null) {
      var wcs = view.getComputedStyle(worn);
      h += worn.offsetHeight + (parseFloat(wcs.marginTop) || 0) + (parseFloat(wcs.marginBottom) || 0);
    }
    if (head) h += head.offsetHeight;
    if (tip && tip.offsetParent !== null) {
      var tcs = view.getComputedStyle(tip);
      h += tip.offsetHeight + (parseFloat(tcs.marginTop) || 0) + (parseFloat(tcs.marginBottom) || 0);
    }
    if (foot && foot.offsetParent !== null) {
      var fcs = view.getComputedStyle(foot);
      h += foot.offsetHeight + (parseFloat(fcs.marginTop) || 0) + (parseFloat(fcs.marginBottom) || 0);
    }
    if (actions && actions.offsetParent !== null) h += actions.offsetHeight;
    var cs = view.getComputedStyle(el);
    h += (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0) + 2;
    return h;
  }
  function scrollKidsH(scroll, stopAtCompare) {
    if (!scroll) return 0;
    var first = null, last = null, node = scroll.firstChild, view = scroll.ownerDocument.defaultView;
    while (node) {
      if (node.nodeType === 1) {
        if (stopAtCompare && isCompare(node)) break;
        if (node.offsetHeight > 0) { if (!first) first = node; last = node; }
      }
      node = node.nextSibling;
    }
    if (!first) return 0;
    /* Bounding range, not a sum of offsetHeights: .le-req is display:inline, so
       three req lines share rows and a sum overcounts by a whole row or more. */
    var a = first.getBoundingClientRect(), b = last.getBoundingClientRect();
    var tcs = view.getComputedStyle(first), bcs = view.getComputedStyle(last);
    return Math.max(0, b.bottom - a.top) + (parseFloat(tcs.marginTop) || 0) + (parseFloat(bcs.marginBottom) || 0);
  }
  /* Affixes + unique effect + flavor + reqs + chrome; stops before an inline compare block. */
  function priorityNeed(el) {
    return addBoxChrome(el, scrollKidsH(el.querySelector(".detail-scroll"), true));
  }
  /* Whole card including the inline compare, used to shrink to content in landscape. */
  function contentNeed(el) {
    return addBoxChrome(el, scrollKidsH(el.querySelector(".detail-scroll"), false));
  }
  function isCompare(el) { return !!(el && el.classList && (el.classList.contains("compare") || el.classList.contains("compare-dual") || /(^|\s)compare/.test(el.className || ""))); }
  function ownOverflow(el) {
    var scroll = el.querySelector(".detail-scroll");
    if (!scroll) return false;
    var bottom = scroll.getBoundingClientRect().bottom;
    var node = scroll.firstChild;
    while (node) {
      if (node.nodeType === 1) {
        if (isCompare(node)) break;
        var r = node.getBoundingClientRect();
        if (r.height > 1 && r.bottom > bottom + 2) return true;
      }
      node = node.nextSibling;
    }
    return false;
  }
  function tighten(el) {
    var lvl = +(el.getAttribute("data-le-fit") || 0);
    while (ownOverflow(el) && lvl < 5) {
      lvl += 1;
      el.setAttribute("data-le-fit", String(lvl));
      if (lvl >= 3) el.setAttribute("data-le-wide", "420");
    }
    if (ownOverflow(el)) el.setAttribute("data-ib-tight", "1");
    return lvl;
  }
  function sizeBox(el, vw, vh, width, maxH, hardCap) {
    var c = cfg();
    var screen = Math.min(vh - ((c.noScroll !== false) ? c.pad : 2 * c.pad), vh);
    /* hardCap: portrait stack cap from place() must not be exceeded. Growing the bag card
       to the viewport (or to include the inline compare) used to cover Drop under the
       equipped compare card (r11 phonePortrait drop confirm). */
    var cap = Math.min(screen, maxH || c.maxH);
    /* Honor a caller height cap (HUD-carved availH, stacked compare) so the box cannot grow over HUD. */
    var ceiling = Math.min(screen, maxH || screen);
    el.style.position = "fixed";
    el.style.zIndex = el.id === "detail-compare" ? String(c.z + 1) : String(c.z);
    el.style.right = "auto";
    el.style.bottom = "auto";
    el.style.margin = "0";
    el.style.minHeight = "0px";
    el.style.height = "auto";
    el.style.maxHeight = "none";
    el.style.width = Math.min(width || c.maxW, vw - 2 * c.pad) + "px";
    el.style.left = "0px";
    el.style.top = "0px";
    var scrollEl = el.querySelector(".detail-scroll");
    if (scrollEl) {
      scrollEl.style.setProperty("flex", "0 0 auto", "important");
      scrollEl.style.height = "auto";
      scrollEl.style.maxHeight = "none";
    }
    el.offsetHeight;
    var need = priorityNeed(el);
    var natural = contentNeed(el);
    if (scrollEl) {
      scrollEl.style.removeProperty("flex");
      scrollEl.style.height = "";
      scrollEl.style.maxHeight = "";
    }
    var h = cap;
    if (c.fitContent !== false) {
      if (hardCap) {
        /* Size to affixes + effect so the stacked compare card keeps leftover height. */
        h = Math.min(ceiling, need);
      } else {
        var soft = (el.querySelector(".detail-scroll .compare, .detail-scroll .compare-dual, .detail-scroll [class*=compare]") || (c.noScroll !== false && natural > cap)) ? ceiling : cap;
        h = Math.min(ceiling, Math.max(need, Math.min(natural, soft)));
      }
    }
    el.style.maxHeight = h + "px";
    el.style.height = (c.fitContent !== false) ? h + "px" : "";
    if (c.noScroll !== false) {
      tighten(el);
      if (ownOverflow(el)) {
        var sc = el.querySelector(".detail-scroll");
        var short = sc ? Math.max(0, sc.scrollHeight - sc.clientHeight) : 0;
        var growTo = Math.min(ceiling, el.getBoundingClientRect().height + short + 4);
        el.style.maxHeight = growTo + "px";
        el.style.height = growTo + "px";
        tighten(el);
      }
    }
    /* Shrink-wrap when the whole card (actions included) fits. If it does not,
       keep the action row pinned and let only .detail-scroll use the leftover. */
    if (c.fitContent !== false) {
      var scrollFit = el.querySelector(".detail-scroll");
      var act = el.querySelector(".detail-actions");
      if (act) { act.style.flex = "0 0 auto"; act.style.flexShrink = "0"; }
      var fitH = hardCap ? priorityNeed(el) : contentNeed(el);
      /* Always keep the scroll as the flex leftover so the action row cannot be
         pushed out of the box (flex 0 0 auto made Drop overflow and sit under
         the stacked compare card, so a Drop tap closed the box instead). */
      if (scrollFit) {
        scrollFit.style.setProperty("flex", "1 1 auto");
        scrollFit.style.minHeight = "0px";
        scrollFit.style.setProperty("overflow-x", "hidden", "important");
        scrollFit.style.setProperty("overflow-y", "auto", "important");
      }
      var boxH = (fitH <= ceiling + 0.5 && !ownOverflow(el)) ? fitH : ceiling;
      el.style.maxHeight = boxH + "px";
      el.style.height = boxH + "px";
      /* Make sure the pinned footer and every action button sit fully inside the box
         (Drop was overflowing the bag card and landing under the stacked compare card). */
      var boxR = el.getBoundingClientRect(), needBot = boxR.bottom, pin, i, pins;
      pin = el.querySelector(".ib-foot");
      if (pin) needBot = Math.max(needBot, pin.getBoundingClientRect().bottom);
      pins = el.querySelectorAll(".detail-actions, .detail-actions .btn, .detail-actions .keep-lock");
      for (i = 0; i < pins.length; i++) {
        if (pins[i].offsetParent === null) continue;
        needBot = Math.max(needBot, pins[i].getBoundingClientRect().bottom);
      }
      if (needBot > boxR.bottom + 0.5) {
        var grown = Math.min(ceiling, boxR.height + (needBot - boxR.bottom) + 4);
        el.style.maxHeight = grown + "px";
        el.style.height = grown + "px";
      }
    }
    return el.getBoundingClientRect();
  }

  /* Desktop panels use CSS zoom, so style.left/top are not screen pixels. Solve the
     (linear) style->screen map with two probes and place the box where we want it on screen. */
  function setPos(el, x, y) {
    el.style.left = "0px"; el.style.top = "0px";
    var a = el.getBoundingClientRect();
    el.style.left = "100px"; el.style.top = "100px";
    var b = el.getBoundingClientRect();
    var kx = (b.left - a.left) / 100 || 1, ky = (b.top - a.top) / 100 || 1;
    el.style.left = ((x - a.left) / kx) + "px";
    el.style.top = ((y - a.top) / ky) + "px";
  }

  function anchorFor(uid, panel, box, cmp) {
    if (!uid || !panel) return null;
    var nodes = panel.querySelectorAll('[data-uid="' + uid + '"]');
    var i, el;
    for (i = 0; i < nodes.length; i++) {
      el = nodes[i];
      if (box && box.contains(el)) continue;
      if (cmp && cmp.contains(el)) continue;
      return el;
    }
    return null;
  }

  var heldHint = null;

  function consumeHintText(text) {
    return !!(text && String(text).indexOf("A unique can be consumed") === 0);
  }

  function takeConsumeToast() {
    var A = root.ASHBOUND, s = A && A.state, list = s && s.toasts;
    if (!list) return null;
    var i, t;
    for (i = 0; i < list.length; i++) {
      t = list[i];
      if (t && consumeHintText(t.text)) {
        list.splice(i, 1);
        return t.text;
      }
    }
    return null;
  }

  function styleTipOnce() {
    if (root.document.getElementById("ab-itembox-tip-style")) return;
    var st = root.document.createElement("style");
    st.id = "ab-itembox-tip-style";
    st.textContent = ".item-consume-tip{flex:0 0 auto;margin:0 0 2px;padding:1px 6px;border-radius:6px;border:1px solid var(--line-dim,#8d6840);background:rgba(40,28,18,0.95);color:var(--ember-2,#e0b15a);font-size:10px;line-height:1.15;} .detail.item-pop[data-le-fit=\"4\"] .item-consume-tip,.detail.item-pop[data-le-fit=\"5\"] .item-consume-tip{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;max-height:2.4em;} .detail.item-pop[data-le-fit=\"5\"] .item-consume-tip{-webkit-line-clamp:1;max-height:1.35em;}";
    (root.document.head || root.document.documentElement).appendChild(st);
  }

  function stripConsumeTip(box) {
    if (!box) return;
    var nodes = box.querySelectorAll(".item-flag.consume-hint, #item-consume-tip, .item-consume-tip"), i;
    for (i = 0; i < nodes.length; i++) if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
  }
  function syncConsumeTip(box, open) {
    /* v89g (Scott, after stage-5 shot): never show the Heart-Cinder consume banner on
       the item card. Swallow the first-unique toast so it does not cover the HUD;
       the hint stays on the consume slot / Bench where consume actually happens. */
    var taken = takeConsumeToast();
    if (taken) heldHint = taken;
    if (!open) heldHint = null;
    stripConsumeTip(box);
    var cmp = root.document.getElementById("detail-compare");
    if (cmp) stripConsumeTip(cmp);
  }


  /* ---- v90c fit pass -------------------------------------------------------------------------
     View-only windows must not scroll (Scott t1262u/t1263u). After place() has put the cards
     down, fitPass re-sizes them: it tries density level 0..maxLevel and, at each level, the
     narrowest width at which the card's whole content plus the pinned button row fits the
     screen height. A single card may grow up to fit.singleMaxW. A card + equipped card pair
     splits the free width. All numbers: data/ui.json itemBox.fit. */
  var FIT_ATTRS = ["data-le-fit", "data-le-wide", "data-ib-tight", "data-ib-d", "data-ib-merge"];
  function fitCfg() { return cfg().fit || {}; }
  function fitActive() {
    var f = fitCfg();
    return f.enabled !== false && (root.innerWidth || 0) > (root.innerHeight || 0);
  }
  function natH(el, w, d) {
    el.setAttribute("data-ib-d", String(d));
    if (d >= 1 && w >= (fitCfg().headMergeW || 420)) el.setAttribute("data-ib-merge", "1"); else el.removeAttribute("data-ib-merge");
    el.style.width = w + "px"; el.style.maxWidth = w + "px";
    el.style.height = "auto"; el.style.maxHeight = "none"; el.style.minHeight = "0px";
    var sc = el.querySelector(".detail-scroll");
    if (sc) { sc.style.setProperty("flex", "0 0 auto", "important"); sc.style.height = "auto"; sc.style.maxHeight = "none"; }
    return el.getBoundingClientRect().height;
  }
  function minWidth(el, d, lo, hi, ceil, step) {
    if (hi < lo) hi = lo;
    if (natH(el, lo, d) <= ceil + 0.5) return lo;
    if (natH(el, hi, d) > ceil + 0.5) return 0;
    while (hi - lo > step) {
      var mid = Math.floor((lo + hi) / 2);
      if (natH(el, mid, d) <= ceil + 0.5) hi = mid; else lo = mid;
    }
    return hi;
  }
  /* v94a (Scott t1904u): if a long card (e.g. Unbanked Loop + LOSE lines) still overflows ceil at max density, progressively shrink font/spacing so 0px vertical/horizontal overflow. */
  function clearShrink(el) {
    if (!el) return;
    el.removeAttribute("data-ib-shrink");
    var sc = el.querySelector(".detail-scroll");
    if (sc) { sc.style.removeProperty("font-size"); sc.style.removeProperty("line-height"); sc.style.removeProperty("padding-top"); sc.style.removeProperty("padding-bottom"); }
    var hd = el.querySelector(".detail-head");
    if (hd) { hd.style.removeProperty("padding-top"); hd.style.removeProperty("padding-bottom"); hd.style.removeProperty("margin-bottom"); hd.style.removeProperty("gap"); }
    var hdKids = el.querySelectorAll(".detail-head .detail-name,.detail-head .detail-sub,.detail-head .le-head-sub,.detail-head .ib-dps,.detail-head .small");
    for (var h = 0; h < hdKids.length; h++) { hdKids[h].style.removeProperty("font-size"); hdKids[h].style.removeProperty("line-height"); hdKids[h].style.removeProperty("margin-top"); hdKids[h].style.removeProperty("margin-bottom"); }
    var cells = el.querySelectorAll(".detail-scroll .abs-cell,.detail-scroll .abs-cell svg");
    for (var c = 0; c < cells.length; c++) { cells[c].style.removeProperty("width"); cells[c].style.removeProperty("height"); }
    var nodes = el.querySelectorAll(".detail-scroll .affix,.detail-scroll .le-base,.detail-scroll .unique-sig,.detail-scroll .unique-sig-name,.detail-scroll .ttpc-cost,.detail-scroll .ttpc-bonus,.detail-scroll .le-req,.detail-scroll .wr-req,.detail-scroll .item-set,.detail-scroll .item-set-bonus,.detail-scroll .le-flavor,.detail-scroll .abs-line,.detail-scroll .abs-head,.detail-scroll .rar-runeword,.detail-scroll .gc-row,.detail-scroll .gc-head,.detail-scroll .gc-note,.detail-head .detail-name,.detail-scroll .unique-sig-lock,.detail-scroll .unique-sig-lockname,.detail-scroll .unique-sig-lockhint,.detail-scroll .le-awfold,.detail-scroll .abs-lab,.detail-scroll .abs-none,.detail-scroll .abs-line *,.detail-scroll .rw-sockline,.detail-scroll .rw-sockline *,.detail-scroll .rw-word,.detail-scroll .rw-block,.detail-scroll .rw-block *,.detail-scroll .small,.detail-scroll .aw-card,.detail-scroll .aw-card *,.detail-scroll .le-awmimic,.detail-scroll .aw-pips,.detail-scroll .dx-aw-box,.detail-scroll .dx-aw,.detail-scroll .dx-aw *,.detail-scroll > div");
    for (var i = 0; i < nodes.length; i++) { nodes[i].style.removeProperty("font-size"); nodes[i].style.removeProperty("line-height"); nodes[i].style.removeProperty("margin-top"); nodes[i].style.removeProperty("margin-bottom"); nodes[i].style.removeProperty("padding-top"); nodes[i].style.removeProperty("padding-bottom"); }
  }
  function applyShrink(el, px) {
    var lh = px <= 6 ? "1.0" : px <= 9.5 ? "1.03" : "1.06";
    el.setAttribute("data-ib-shrink", String(px));
    var sc0 = el.querySelector(".detail-scroll");
    if (sc0) { sc0.style.setProperty("padding-top", "0px", "important"); sc0.style.setProperty("padding-bottom", "0px", "important"); }
    if (px <= 6.5) {
      var hd = el.querySelector(".detail-head");
      if (hd) { hd.style.setProperty("padding-top", "2px", "important"); hd.style.setProperty("padding-bottom", "2px", "important"); hd.style.setProperty("margin-bottom", "1px", "important"); hd.style.setProperty("gap", "1px", "important"); }
      var hdKids = el.querySelectorAll(".detail-head .detail-sub,.detail-head .le-head-sub,.detail-head .ib-dps,.detail-head .small");
      for (var h = 0; h < hdKids.length; h++) { hdKids[h].style.setProperty("font-size", Math.max(px + 1.5, 7) + "px", "important"); hdKids[h].style.setProperty("line-height", "1.05", "important"); hdKids[h].style.setProperty("margin-top", "0px", "important"); hdKids[h].style.setProperty("margin-bottom", "0px", "important"); }
      var dn = el.querySelector(".detail-head .detail-name");
      if (dn) { dn.style.setProperty("font-size", Math.max(px + 4.5, 10) + "px", "important"); dn.style.setProperty("line-height", "1.06", "important"); }
      var cs = el.querySelectorAll(".detail-scroll .abs-cell");
      for (var c = 0; c < cs.length; c++) { cs[c].style.setProperty("width", "12px", "important"); cs[c].style.setProperty("height", "12px", "important"); }
      var csv = el.querySelectorAll(".detail-scroll .abs-cell svg");
      for (var s = 0; s < csv.length; s++) { csv[s].style.setProperty("width", "10px", "important"); csv[s].style.setProperty("height", "10px", "important"); }
    }
    var nodes = el.querySelectorAll(".detail-scroll .affix,.detail-scroll .le-base,.detail-scroll .unique-sig,.detail-scroll .unique-sig-name,.detail-scroll .ttpc-cost,.detail-scroll .ttpc-bonus,.detail-scroll .le-req,.detail-scroll .wr-req,.detail-scroll .item-set,.detail-scroll .item-set-bonus,.detail-scroll .le-flavor,.detail-scroll .abs-line,.detail-scroll .abs-head,.detail-scroll .rar-runeword,.detail-scroll .gc-row,.detail-scroll .gc-head,.detail-scroll .gc-note,.detail-scroll .unique-sig-lock,.detail-scroll .unique-sig-lockname,.detail-scroll .unique-sig-lockhint,.detail-scroll .le-awfold,.detail-scroll .abs-lab,.detail-scroll .abs-none,.detail-scroll .abs-line *,.detail-scroll .rw-sockline,.detail-scroll .rw-sockline *,.detail-scroll .rw-word,.detail-scroll .rw-block,.detail-scroll .rw-block *,.detail-scroll .small,.detail-scroll .aw-card,.detail-scroll .aw-card *,.detail-scroll .le-awmimic,.detail-scroll .aw-pips,.detail-scroll .dx-aw-box,.detail-scroll .dx-aw,.detail-scroll .dx-aw *,.detail-scroll > div");
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].style.setProperty("font-size", px + "px", "important");
      nodes[i].style.setProperty("line-height", lh, "important");
      nodes[i].style.setProperty("margin-top", "0px", "important");
      nodes[i].style.setProperty("margin-bottom", "0px", "important");
      nodes[i].style.setProperty("padding-top", "0px", "important");
      nodes[i].style.setProperty("padding-bottom", "0px", "important");
    }
    var btns = el.querySelectorAll(".detail-scroll button, .detail-scroll .btn");
    for (var b = 0; b < btns.length; b++) {
      btns[b].style.setProperty("font-size", Math.max(px, 5.5) + "px", "important");
      btns[b].style.setProperty("padding", px <= 6.5 ? "0px 5px" : "1px 6px", "important");
      btns[b].style.setProperty("min-height", "0", "important");
      btns[b].style.setProperty("line-height", "1.02", "important");
    }
    var nms = el.querySelectorAll(".detail-scroll .unique-sig-name");
    for (var j = 0; j < nms.length; j++) {
      nms[j].style.setProperty("font-size", Math.max(px + 0.5, px <= 6.5 ? 6 : 9) + "px", "important");
      nms[j].style.setProperty("line-height", lh, "important");
    }
  }
  function settleCard(el, w, d, ceil) {
    clearShrink(el);
    var h = Math.ceil(natH(el, w, d)) + 2, sc = el.querySelector(".detail-scroll");
    ceil = Math.floor(ceil);
    if (h > ceil) h = ceil;
    el.style.width = w + "px"; el.style.maxWidth = w + "px";
    el.style.height = h + "px"; el.style.maxHeight = h + "px";
    if (sc) {
      sc.style.removeProperty("flex"); sc.style.height = ""; sc.style.maxHeight = "";
      var short = sc.scrollHeight - sc.clientHeight;
      if (short > 0.4 && h < ceil) {
        h = Math.min(ceil, h + Math.ceil(short) + 2);
        el.style.height = h + "px"; el.style.maxHeight = h + "px";
      }
      var steps = [11, 10.5, 10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6, 5.5, 5, 4.75, 4.5]; /* v94b r224: heavy cards (awake + locked Mythical capstone + 2-3 filled sockets) keep shrinking past 7px */
      var readable = el.querySelector(".detail-scroll .unique-sig,.detail-scroll .rw-block,.detail-scroll .rar-runeword") ||
        /^Runeword/.test((el.querySelector(".detail-head .le-kind") || {}).textContent || "");
      if (readable && !isTwinCard(el)) steps = []; /* r462: readableCard finishes these cards in one pass and lets them scroll */
      for (var si = 0; si < steps.length && !isTwinCard(el) && (sc.scrollHeight - sc.clientHeight) > 0.5; si++) {
        applyShrink(el, steps[si]);
      }
      if (sc.scrollHeight > sc.clientHeight && h < ceil) {
        h = Math.min(ceil, h + (sc.scrollHeight - sc.clientHeight) + 2);
        el.style.height = h + "px"; el.style.maxHeight = h + "px";
      }
    }
    el.setAttribute("data-ib-fit", String(d));
    return el.getBoundingClientRect();
  }
  /* v90c: the DPS change was only in the (hidden) inline compare block; it becomes one small line under the head. */
  function moveDps(el) {
    if (!el || el.id !== "detail") return;
    var sc = el.querySelector(".detail-scroll");
    var dps = sc && sc.querySelector(".compare .compare-head .le-delta");
    if (!sc || !dps || sc.querySelector(".ib-dpsline") || !el.ownerDocument.getElementById("detail-compare")) return;
    var t = (dps.textContent || "").replace(/\s+/g, " ").trim();
    if (!t) return;
    var ln = el.ownerDocument.createElement("div");
    ln.className = "ib-dpsline " + (/bad|down/.test(dps.className) ? "bad" : "good");
    ln.innerHTML = '<span class="ib-dpslab">' + ((cfg().fit || {}).dpsLabel || "vs equipped") + "</span> <b>" + t.replace(/[&<>]/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[m]; }) + "</b>";
    sc.insertBefore(ln, sc.firstChild);
  }
  function markLost(el) {
    var n = el ? el.querySelectorAll(".detail-scroll .affix.cmp-lost") : [], i, t, lim = ((fitCfg().levels || {})["5"] || {}).shortLostChars || 24;
    for (i = 0; i < n.length; i++) {
      t = (n[i].textContent || "").replace(/\s+/g, " ").replace(/^\s*lose\s*/i, "");
      if (t.length <= lim) n[i].setAttribute("data-ib-short", "1"); else n[i].removeAttribute("data-ib-short");
    }
  }
  function moveSet(el) {
    var sc = el && el.querySelector(".detail-scroll"), set = sc && sc.querySelector(":scope > .item-set");
    if (!set) return;
    var base = sc.querySelector(":scope > .le-base");
    if (!base || !(set.compareDocumentPosition(base) & 4)) return; /* already after the stats */
    var after = null, n = sc.firstElementChild;
    while (n) {
      if (n === set) { n = n.nextElementSibling; continue; }
      if (n.classList.contains("le-flavor") || n.classList.contains("compare") || n.classList.contains("compare-dual") || n.classList.contains("ttpc-tag")) break;
      after = n; n = n.nextElementSibling;
    }
    if (after) after.parentNode.insertBefore(set, after.nextSibling);
  }
  /* r368 (Scott t2330u): restore readable card text. Only crowded single cards with an Awaken box use two columns. */
  function readableSplit(el, avail, ceil) {
    var A = root.ABAwakenCard;
    if (!A || !A.splitCandidate || !A.splitCandidate(el) || avail < 600) return null;
    var sc = el.querySelector(".detail-scroll"); if (!sc) return null;
    var shrunk = parseFloat(el.getAttribute("data-ib-shrink") || "0");
    if (!shrunk || shrunk >= 12) return null;
    var nodes = [el].concat([].slice.call(el.querySelectorAll("*")));
    var saved = nodes.map(function (n) { return [n, n.getAttribute("style")]; });
    var attrs = ["data-ib-d", "data-ib-merge", "data-ib-shrink", "data-ib-fit"].map(function (k) { return [k, el.getAttribute(k)]; });
    var w = Math.floor(Math.min(avail, 780));
    ceil = Math.floor(ceil);
    var steps = [13, 12.5, 12, 11.5, 11, 10.5, 10, 9.5, 9, 8.5, 8];
    var flavor = sc.querySelector(":scope > .le-flavor");
    var best = 0;
    function attempt(px, hideFlavor) {
      clearShrink(el);
      el.setAttribute("data-ib-d", "2");
      el.setAttribute("data-ib-merge", "1");
      el.style.width = w + "px"; el.style.maxWidth = w + "px";
      el.style.height = ceil + "px"; el.style.maxHeight = ceil + "px"; el.style.minHeight = "0px";
      sc.style.removeProperty("flex"); sc.style.height = ""; sc.style.maxHeight = "";
      applyShrink(el, px);
      var text = sc.querySelectorAll(".affix,.le-base,.unique-sig,.unique-sig-name,.ttpc-cost,.ttpc-bonus,.item-set,.item-set-bonus,.le-flavor,.abs-line,.abs-lab,.rw-sockline,.rw-word,.rw-block,.rw-block *,.u-range,.abs-line *");
      for (var i = 0; i < text.length; i++) {
        var n = text[i];
        if (n.closest("button")) continue;
        var size = n.classList.contains("u-range") ? Math.max(10, px - 2) : n.classList.contains("unique-sig-name") ? px + 0.5 : px;
        n.style.setProperty("font-size", size + "px", "important");
        n.style.setProperty("line-height", "1.2", "important");
      }
      if (hideFlavor) el.setAttribute("data-aba-noflavor", "1"); else el.removeAttribute("data-aba-noflavor");
      A.arrangeSplit(el);
      return sc.scrollHeight - sc.clientHeight <= 0.5 && sc.scrollWidth - sc.clientWidth <= 1;
    }
    for (var i = 0; i < steps.length && steps[i] > shrunk; i++) {
      if (attempt(steps[i], false)) { best = steps[i]; break; }
      /* Flavor is already hidden on dense cards; prefer larger effect text over keeping it. */
      if (flavor && steps[i] >= 12 && attempt(steps[i], true)) { best = steps[i]; break; }
    }
    if (!best) {
      A.clearSplit(el);
      saved.forEach(function (q) { if (q[1] == null) q[0].removeAttribute("style"); else q[0].setAttribute("style", q[1]); });
      attrs.forEach(function (q) { if (q[1] == null) el.removeAttribute(q[0]); else el.setAttribute(q[0], q[1]); });
      return null;
    }
    /* Give unused vertical room back, keeping a little space below the content. */
    var content = parseFloat(sc.style.getPropertyValue("--aba-h")) || 0;
    var spare = sc.clientHeight - content;
    if (spare > 8) {
      var h = Math.max(120, Math.ceil(ceil - spare + 4));
      el.style.height = h + "px"; el.style.maxHeight = h + "px";
      A.arrangeSplit(el);
      if (sc.scrollHeight - sc.clientHeight > 0.5) {
        el.style.height = ceil + "px"; el.style.maxHeight = ceil + "px";
        A.arrangeSplit(el);
      }
    }
    el.setAttribute("data-ib-fit", "2");
    return el.getBoundingClientRect();
  }

  function cardFont(el) {
    var n = el.querySelector(".detail-scroll .affix") || el.querySelector(".detail-scroll .unique-sig") || el.querySelector(".detail-scroll .le-base");
    return n ? (parseFloat(getComputedStyle(n).fontSize) || 0) : 13;
  }
  var fitMemo = null;
  function memoSave(a, b) { fitMemo.styles = [a, b].filter(Boolean).map(function (e) { return [e, e.getAttribute("style") || ""]; }); }
  function fitPass(box, cmp, G) {
    if (!fitActive()) {
      [box, cmp].forEach(function (el) { if (el && root.ABAwakenCard && ABAwakenCard.clearSplit) ABAwakenCard.clearSplit(el); });
      return false;
    }
    var f = fitCfg(), maxL = Math.max(0, f.maxLevel | 0 || 4), step = f.widthStep || 4;
    var ceil = Math.max(120, G.maxY - G.minY), pad = G.pad;
    [box, cmp].forEach(function (el) { if (el) { moveDps(el); moveSet(el); markLost(el); } });
    /* place() runs twice per render (now and next frame) and on resize: if this very card (and peer) is already fitted for the same content and room, keep it. */
    var gk = [root.innerWidth, root.innerHeight, G.minX, G.maxX, G.minY, G.maxY, Math.round(G.ar.left), Math.round(G.ar.top), Math.round(G.ar.right), Math.round(G.ar.bottom), box.innerHTML.length, cmp ? cmp.innerHTML.length : -1].join("|");
    var _sc0 = box.querySelector(".detail-scroll");
    if (fitMemo && fitMemo.box === box && fitMemo.cmp === (cmp || null) && fitMemo.key === gk && box.hasAttribute("data-ib-fit") && (!cmp || cmp.hasAttribute("data-ib-fit")) && !(root.ABAwakenCard && ABAwakenCard.splitStale && ABAwakenCard.splitStale(box)) && !(_sc0 && _sc0.scrollHeight > _sc0.clientHeight)) {
      /* the earlier pair placement in place() has moved the cards again; put them back where the fit put them */
      fitMemo.styles.forEach(function (q) { q[0].setAttribute("style", q[1]); });
      return true;
    }
    [box, cmp].forEach(function (el) {
      if (el && root.ABAwakenCard && ABAwakenCard.clearSplit) ABAwakenCard.clearSplit(el);
      if (el) el.removeAttribute("data-aba-compact");
      if (el) FIT_ATTRS.forEach(function (a) { el.removeAttribute(a); });
    });
    fitMemo = { box: box, cmp: cmp || null, key: gk, styles: [] };
    var d, w, wm, wc, pick;
    if (!cmp) {
      var avail = G.availW - G.swMain;
      var lo = Math.min(f.singleMinW || 340, avail), hi = Math.min(f.singleMaxW || 460, avail);
      if (isReadableCard(box) && natH(box, hi, 0) > ceil + 0.5) {
          pick = { d: 0, w: hi }; /* r462: long readable cards use full width and scroll */
        } else {
          for (d = 0; d <= maxL && !pick; d++) { w = minWidth(box, d, lo, hi, ceil, step); if (w) pick = { d: d, w: w }; }
        }
      if (!pick) pick = { d: maxL, w: hi };
      setStripSide(box, "right");
      var br = settleCard(box, pick.w, pick.d, ceil);
      var splitBr = readableSplit(box, avail, ceil);
      if (splitBr) br = splitBr;
      root.__ibFit = { single: pick, h: br.height, ceil: ceil, avail: avail };
      var ar = G.ar, needW = br.width + G.swMain, left, top;
      if (ar.right + pad + needW <= G.maxX) { left = ar.right + pad; top = ar.top; }
      else if (ar.left - pad - needW >= G.minX) { left = ar.left - pad - needW; top = ar.top; }
      else if (ar.bottom + pad + br.height <= G.maxY) { left = ar.left; top = ar.bottom + pad; }
      else if (ar.top - pad - br.height >= G.minY) { left = ar.left; top = ar.top - pad - br.height; }
      else { left = G.minX + (G.availW - needW) / 2; top = G.minY + Math.max(0, G.availH - br.height) / 2; }
      left = clamp(left, G.minX, Math.max(G.minX, G.maxX - needW));
      top = clamp(top, G.minY, Math.max(G.minY, G.maxY - br.height));
      setPos(box, left, top); memoSave(box, null);
      if (box.hasAttribute("data-aba-split")) fitMemo.key = [root.innerWidth, root.innerHeight, G.minX, G.maxX, G.minY, G.maxY, Math.round(G.ar.left), Math.round(G.ar.top), Math.round(G.ar.right), Math.round(G.ar.bottom), box.innerHTML.length, -1].join("|");
      return true;
    }
    /* pair: [main][strip] gap [equipped][strip] */
    var gap = f.pairGap != null ? f.pairGap : pad;
    var total = G.availW - G.swMain - G.swCmp - gap;
    var mLo = f.pairMinMainW || 300, cLo = f.pairMinCmpW || 250;
    var mHi = Math.min(f.pairMaxMainW || 460, total - cLo), cHi = Math.min(f.pairMaxCmpW || 420, total - mLo);
    var mw = [], cw = [];
    var best = null, dm, dc;
    /* levels are tried lazily: a combination using a level above d scores at least d + 1, so stop as soon as the best found cannot be beaten */
    var directReadable = !!((isReadableCard(box) && natH(box, mHi, 0) > ceil + 0.5) ||
      (isReadableCard(cmp) && natH(cmp, cHi, 0) > ceil + 0.5));
    if (directReadable) {
      wm = Math.min(mHi, Math.max(mLo, Math.floor(total * (f.pairMainShare != null ? f.pairMainShare : 0.55))));
      wc = Math.min(cHi, total - wm);
      if (wc < cLo) { wc = cLo; wm = Math.max(1, total - wc); }
      dm = dc = 0;
      best = { dm: 0, dc: 0, score: 0 };
      mw[0] = wm; cw[0] = wc;
    }
    for (d = 0; d <= maxL && !directReadable; d++) {
      mw[d] = minWidth(box, d, mLo, mHi, ceil, step); cw[d] = minWidth(cmp, d, cLo, cHi, ceil, step);
      for (dm = 0; dm <= d; dm++) for (dc = 0; dc <= d; dc++) {
        if (!mw[dm] || !cw[dc] || mw[dm] + cw[dc] > total) continue;
        var sc0 = dm * 1.0 + dc * 1.0 + (dm > dc ? 0.01 : 0);
        if (!best || sc0 < best.score) best = { dm: dm, dc: dc, score: sc0 };
      }
      if (best && best.score <= d + 1) break;
    }
    root.__ibFit = { G: G, ceil: ceil, mw: mw, cw: cw, total: total, mLo: mLo, cLo: cLo, mHi: mHi, cHi: cHi };
    if (best) {
      var extra = total - mw[best.dm] - cw[best.dc], share = f.pairMainShare != null ? f.pairMainShare : 0.55;
      wm = Math.min(f.pairMaxMainW || 460, mw[best.dm] + Math.round(extra * share));
      wc = Math.min(f.pairMaxCmpW || 420, cw[best.dc] + Math.round(total - mw[best.dm] - cw[best.dc] - (wm - mw[best.dm])));
      dm = best.dm; dc = best.dc;
    } else {
      dm = dc = maxL; wm = Math.max(mLo, Math.round(total * 0.55)); wc = Math.max(cLo, total - wm);
      /* v90w r97: nothing fits at the pair caps. When the selected card fits at its own narrowest width, the equipped card gets all the rest
         (past pairMaxCmpW) so it can stop scrolling. */
      if (mw[maxL] && total - mw[maxL] >= cLo) {
        wm = mw[maxL]; wc = total - mw[maxL];
        var c5 = minWidth(cmp, maxL, cLo, wc, ceil, step), c6 = c5 ? 0 : minWidth(cmp, maxL + 1, cLo, wc, ceil, step);
        if (c5) { wc = c5 + Math.round((wc - c5) * 0.5); }
        else if (c6) { dc = maxL + 1; wc = c6 + Math.round((wc - c6) * 0.5); }
        root.__ibFit.fallback = { c5: c5, c6: c6 };
      }
    }
    var rb = settleCard(box, wm, dm, ceil), rc = settleCard(cmp, wc, dc, ceil);
    /* r368: when comparing crowded Awaken cards, use the full line width for effects and share the room
       so the smaller of the two cards is as readable as possible. */
    if ((box.querySelector("[data-aba-box]") || cmp.querySelector("[data-aba-box]")) && Math.min(cardFont(box), cardFont(cmp)) < 11) {
      var pairSave = function () {
        return [box, cmp].map(function (el) {
          return { el: el, nodes: [el].concat([].slice.call(el.querySelectorAll("*"))).map(function (n) { return [n, n.getAttribute("style")]; }),
            attrs: ["data-ib-d", "data-ib-merge", "data-ib-shrink", "data-ib-fit", "data-aba-compact"].map(function (k) { return [k, el.getAttribute(k)]; }) };
        });
      };
      var pairRestore = function (sv) {
        sv.forEach(function (q) {
          q.nodes.forEach(function (n) { if (n[1] == null) n[0].removeAttribute("style"); else n[0].setAttribute("style", n[1]); });
          q.attrs.forEach(function (a) { if (a[1] == null) q.el.removeAttribute(a[0]); else q.el.setAttribute(a[0], a[1]); });
        });
      };
      var scorePair = function () {
        var a = cardFont(box), b = cardFont(cmp);
        var sa = box.querySelector(".detail-scroll"), sb = cmp.querySelector(".detail-scroll");
        var overflow = (sa ? Math.max(0, sa.scrollHeight - sa.clientHeight) : 0) + (sb ? Math.max(0, sb.scrollHeight - sb.clientHeight) : 0);
        return Math.min(a, b, 13) * 100 + Math.min(a, 13) + Math.min(b, 13) - overflow * 100;
      };
      var bestScore = scorePair(), bestSave = pairSave();
      [box, cmp].forEach(function (el) {
        if (el.querySelector("[data-aba-box]") && cardFont(el) < 12) el.setAttribute("data-aba-compact", "1");
      });
      var candidates = [[wm, wc]];
      [0.5, 0.45, 0.55].forEach(function (share2) {
        var a = Math.round(total * share2);
        candidates.push([a, total - a]);
      });
      var dm2 = Math.min(dm, maxL), dc2 = Math.min(dc, maxL);
      candidates.forEach(function (cnd, idx) {
        if (cnd[0] < 280 || cnd[1] < 280) return;
        if (bestScore >= 1100) return;
        for (var prev = 0; prev < idx; prev++) if (candidates[prev][0] === cnd[0] && candidates[prev][1] === cnd[1]) return;
        settleCard(box, cnd[0], idx === 0 ? dm : dm2, ceil);
        settleCard(cmp, cnd[1], idx === 0 ? dc : dc2, ceil);
        var scv = scorePair();
        if (scv > bestScore + 0.01) { bestScore = scv; bestSave = pairSave(); }
      });
      pairRestore(bestSave);
      rb = box.getBoundingClientRect(); rc = cmp.getBoundingClientRect();
    }
    root.__ibFit.pick = { best: best, dm: dm, dc: dc, wm: wm, wc: wc, hb: rb.height, hc: rc.height };
    var groupW = rb.width + G.swMain + gap + rc.width + G.swCmp;
    var ar2 = G.ar, gl;
    if (groupW >= G.availW * 0.92) gl = G.minX + (G.availW - groupW) / 2;
    else if (ar2.right + pad + groupW <= G.maxX) gl = ar2.right + pad;
    else if (ar2.left - pad - groupW >= G.minX) gl = ar2.left - pad - groupW;
    else gl = G.minX + (G.availW - groupW) / 2;
    gl = clamp(gl, G.minX, Math.max(G.minX, G.maxX - groupW));
    var tall = Math.max(rb.height, rc.height);
    var top2 = clamp(G.ar.top, G.minY, Math.max(G.minY, G.maxY - tall));
    setStripSide(box, "right"); setStripSide(cmp, "right");
    var pBx = gl, pBy = clamp(top2, G.minY, Math.max(G.minY, G.maxY - rb.height)), pCx = gl + rb.width + G.swMain + gap, pCy = clamp(top2, G.minY, Math.max(G.minY, G.maxY - rc.height));
    setPos(box, pBx, pBy); setPos(cmp, pCx, pCy); memoSave(box, cmp);
    if (box.hasAttribute("data-aba-compact") || cmp.hasAttribute("data-aba-compact")) fitMemo.key = [root.innerWidth, root.innerHeight, G.minX, G.maxX, G.minY, G.maxY, Math.round(G.ar.left), Math.round(G.ar.top), Math.round(G.ar.right), Math.round(G.ar.bottom), box.innerHTML.length, cmp.innerHTML.length].join("|");
    return true;
  }

  /* v94b r224 (Scott pt1947u): item card scroll NEVER snaps back to the top while the same item stays open.
     The fit pass measures cards with the scroll box unconstrained (flex 0 0 auto; height auto), which clamps scrollTop to 0,
     and js/ab-gemcard.js used to re-run the layout whenever an overflowing card was scrolled. Remember where the player left
     each open card (keyed by the shown item uid) and put it back after every layout. Only a different item starts at the top. */
  var cardScroll = { uid: null, tops: {} };
  var cardScrollHold = 0;
  function cardUidOf(el) {
    if (!el) return "";
    if (el.id === "detail-compare") { var w = el.querySelector("[data-uid]"); return "cmp:" + ((w && w.getAttribute("data-uid")) || ""); }
    var st = root.ASHBOUND && root.ASHBOUND.state, sel = st && st.ui && st.ui.selected;
    if (sel && sel.uid) return String(sel.uid);
    var d = el.querySelector("[data-uid]");
    return d ? "d:" + d.getAttribute("data-uid") : "detail";
  }
  function cardScrollBoxes() {
    return [].slice.call(root.document.querySelectorAll(".detail.item-pop")).filter(function (el) { return el.getClientRects().length; });
  }
  function cardScrollSync() {
    var main = root.document.getElementById("detail");
    var open = !!(main && main.classList.contains("item-pop") && main.getClientRects().length);
    if (!open) { cardScroll.uid = null; cardScroll.tops = {}; return; }
    var uid = cardUidOf(main);
    if (cardScroll.uid !== uid) { cardScroll.uid = uid; cardScroll.tops = {}; }
  }
  function cardScrollRestore() {
    var was = cardScroll.uid;
    cardScrollSync();
    if (cardScroll.uid == null) return;
    if (was != null && was !== cardScroll.uid) {
      /* a different item: its card starts at the top */
      cardScrollBoxes().forEach(function (el) { var sc = el.id === "detail-compare" ? null : el.querySelector(".detail-scroll"); if (sc && sc.scrollTop) { cardScrollHold++; try { sc.scrollTop = 0; } finally { cardScrollHold--; } } });
      return;
    }
    cardScrollBoxes().forEach(function (el) {
      var sc = el.querySelector(".detail-scroll"); if (!sc) return;
      var want = cardScroll.tops[cardUidOf(el)] || 0;
      if (want <= 0) return;
      var max = Math.max(0, sc.scrollHeight - sc.clientHeight);
      if (max <= 0) return; /* fitted with no overflow: nothing to scroll */
      var to = Math.min(want, max);
      if (Math.abs(sc.scrollTop - to) > 0.5) { cardScrollHold++; try { sc.scrollTop = to; } finally { cardScrollHold--; } }
    });
  }
  /* r316 (Scott t2248u-t2250u): scroll events are async. A scroll that lands shortly before a layout pass (the fit pass
     unconstrains the scroll box, clamping scrollTop to 0) could have its scroll event delivered after the clamp, so the
     listener remembered 0 and the card snapped back to the top. Read the live position BEFORE the fit pass instead: if the
     card is scrolled, that is where the player left it. A live 0 is left to the scroll listener (user back at top, or a fresh
     card element after a re-render, which must get the remembered place back). */
  function cardScrollCaptureLive() {
    cardScrollSync();
    if (cardScroll.uid == null) return;
    cardScrollBoxes().forEach(function (el) {
      var sc = el.querySelector(".detail-scroll"); if (!sc) return;
      var top = sc.scrollTop || 0;
      if (top > 0) cardScroll.tops[cardUidOf(el)] = top;
    });
  }
  function cardScrollListen() {
    if (!root.document || root.document.__abCardScroll) return;
    root.document.__abCardScroll = 1;
    root.document.addEventListener("scroll", function (e) {
      var t = e.target;
      if (cardScrollHold || !t || t.nodeType !== 1 || !t.classList || !t.classList.contains("detail-scroll")) return;
      var el = t.closest(".detail.item-pop"); if (!el) return;
      cardScrollSync();
      if (cardScroll.uid == null) return;
      cardScroll.tops[cardUidOf(el)] = t.scrollTop || 0;
    }, true);
  }

  function placeNow() {
    if (root.ABAwakenCard && ABAwakenCard.prepare) ABAwakenCard.prepare();
    applyVars();
    var c = cfg();
    var panel = root.document.getElementById("panel");
    var box = root.document.getElementById("detail");
    var cmp = root.document.getElementById("detail-compare");
    var open = !!(box && box.classList.contains("item-pop"));
    if (root.document.body) root.document.body.classList.toggle("item-pop-open", open);
    syncConsumeTip(box, open);
    if (!open) return;
    decorate(box);
    if (cmp) decorate(cmp);
    pinFooter(box);
    if (cmp) pinFooter(cmp);

    var vw = root.innerWidth || 0, vh = root.innerHeight || 0;
    var safe = (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0, bottom: 0 };
    vw = Math.max(0, vw); vh = Math.max(0, vh);
    var minX = (safe.left || 0) + c.pad;
    var maxX = vw - (safe.right || 0) - c.pad;
    var minY = (safe.top || 0) + c.pad;
    var maxY = vh - (safe.bottom || 0) - c.pad;
    (function carveHud() {
      var pad = Math.max(6, c.pad || 8);
      var nodes = [], ids = ["ab-dodge", "btn-menu", "btn-mute"], i, el, r, cs, hud, q;
      for (i = 0; i < ids.length; i++) { el = root.document.getElementById(ids[i]); if (el) nodes.push(el); }
      hud = root.document.getElementById("hud");
      if (hud) {
        q = hud.querySelectorAll("button, .btn, [data-slot], .skill-slot, .flask, .flask-col");
        for (i = 0; i < q.length; i++) nodes.push(q[i]);
      }
      for (i = 0; i < nodes.length; i++) {
        el = nodes[i];
        if (!el.getClientRects || !el.getClientRects().length) continue;
        cs = root.getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || cs.pointerEvents === "none") continue;
        r = el.getBoundingClientRect();
        if (r.width < 16 || r.height < 16) continue;
        /* v90c: a HUD control the open panel covers (the corner mute button sits under the panel) is not visible, so cards need not dodge it. */
        if (fitActive() && root.document.elementsFromPoint) {
          var stack = root.document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2), top0 = null, k0;
          for (k0 = 0; k0 < stack.length; k0++) {
            if (stack[k0].id === "item-pop-back" || (stack[k0].closest && stack[k0].closest(".detail.item-pop"))) continue;
            top0 = stack[k0]; break;
          }
          if (top0 && top0 !== el && !el.contains(top0) && !top0.contains(el)) continue;
        }
        if (r.right < minX || r.left > maxX || r.bottom < minY || r.top > maxY) continue;
        var midX = (minX + maxX) / 2, midY = (minY + maxY) / 2;
        var portrait = vh > vw;
        /* Portrait: cut top/bottom HUD first so the card can sit beside a floor item.
           Landscape: cut left/right first so a tall card stays clear of Dodge/mute. */
        if (portrait && r.top >= midY && r.top - pad - minY >= 240) maxY = Math.min(maxY, r.top - pad);
        else if (portrait && r.bottom <= midY && maxY - (r.bottom + pad) >= 240) minY = Math.max(minY, r.bottom + pad);
        else if (r.left >= midX && r.left - pad - minX >= 280) maxX = Math.min(maxX, r.left - pad);
        else if (r.right <= midX && maxX - (r.right + pad) >= 280) minX = Math.max(minX, r.right + pad);
        else if (r.top >= midY && r.top - pad - minY >= 180) maxY = Math.min(maxY, r.top - pad);
        else if (r.bottom <= midY && maxY - (r.bottom + pad) >= 180) minY = Math.max(minY, r.bottom + pad);
        else {
          var leftCut = r.right + pad - minX, rightCut = maxX - (r.left - pad);
          var topCut = r.bottom + pad - minY, botCut = maxY - (r.top - pad);
          var best = Math.min(leftCut, rightCut, topCut, botCut);
          if (best === rightCut && r.left - pad - minX >= 200) maxX = Math.min(maxX, r.left - pad);
          else if (best === leftCut && maxX - (r.right + pad) >= 200) minX = Math.max(minX, r.right + pad);
          else if (best === botCut && r.top - pad - minY >= 160) maxY = Math.min(maxY, r.top - pad);
          else if (best === topCut && maxY - (r.bottom + pad) >= 160) minY = Math.max(minY, r.bottom + pad);
        }
      }
    })();
    var availW = Math.max(0, maxX - minX);
    var availH = Math.max(0, maxY - minY);
    var A = root.ASHBOUND, uid = A && A.state && A.state.ui && A.state.ui.selected && A.state.ui.selected.uid;
    var anchor = anchorFor(uid, panel, box, cmp);
    var ar = anchor ? anchor.getBoundingClientRect() : { left: vw / 2, right: vw / 2, top: vh / 2, bottom: vh / 2, width: 0, height: 0 };

    var swMain = stripW(box);
    var swCmp = cmp ? stripW(cmp) : 0;
    var mainW = Math.min(c.maxW, availW);
    var cmpW = Math.min(c.compareMaxW, availW);
    var maxH = c.maxH;
    /* Portrait phones and a card plus its icon strip must stay inside the safe area. */
    if (mainW + swMain > availW) mainW = Math.max(c.minW, availW - swMain);
    if (cmpW + swCmp > availW) cmpW = Math.max(c.minW, availW - swCmp);
    if (cmp && mainW + c.pad + cmpW + swMain + swCmp > availW) {
      /* Keep typography width on the selected card; shrink the equipped compare down to minW. */
      var reserved = c.pad + swMain + swCmp;
      mainW = Math.min(c.maxW, Math.max(c.minW, availW - reserved - c.minW));
      cmpW = Math.max(c.minW, availW - reserved - mainW);
    }
    /* le-ui fit level 3+: a crowded main card gets wider, but never so wide that
       its side strip (Drop / Stash / …) is covered by the compare card or the Island. */
    var wide = +(box.getAttribute("data-le-wide") || 0);
    if (wide > mainW) {
      if (cmp) {
        var wMain = Math.min(wide, Math.max(c.minW, availW - swMain - c.pad - c.minW - swCmp));
        var wCmp = Math.min(cmpW, availW - swMain - c.pad - swCmp - wMain);
        if (wCmp >= c.minW && wMain >= c.minW) { mainW = wMain; cmpW = wCmp; }
      } else {
        mainW = Math.min(wide, Math.max(c.minW, availW - swMain));
      }
    }
    /* v84n (TTPC-49): the equipped card gets an even share so its full stats show (data/ui.json itemBox.compareEven). */
    if (cmp && c.compareEven) {
      var half = Math.floor((availW - c.pad - swMain - swCmp) / 2);
      if (half >= Math.min(c.maxW, 300)) { mainW = Math.min(half, Math.max(c.maxW, wide || 0)); cmpW = Math.min(half, c.compareMaxW); }
    }
    var br = sizeBox(box, vw, vh, mainW, availH);
    var left, top;
    var needW = br.width + swMain;
    if (ar.right + c.pad + needW <= maxX) { left = ar.right + c.pad; top = ar.top; }
    else if (ar.left - c.pad - needW >= minX) { left = ar.left - c.pad - needW; top = ar.top; }
    else if (ar.bottom + c.pad + br.height <= maxY) { left = ar.left; top = ar.bottom + c.pad; }
    else if (ar.top - c.pad - br.height >= minY) { left = ar.left; top = ar.top - c.pad - br.height; }
    else { left = minX + (availW - needW) / 2; top = minY + Math.max(0, availH - br.height) / 2; }
    left = clamp(left, minX, Math.max(minX, maxX - needW));
    top = clamp(top, minY, Math.max(minY, maxY - br.height));

    if (cmp) {
      var cr = sizeBox(cmp, vw, vh, cmpW, availH);
      var groupW = br.width + swMain + c.pad + cr.width + swCmp;
      var cmpLeft, cmpTop, sideBySide = groupW <= availW + 0.5;
      if (sideBySide) {
        /* Strips stay on the inner sides of the pair: [main][strip] gap [cmp][strip]
           or, if the group is packed against the right, both on the left. The pair
           is placed as one unit so a later clamp cannot slide the compare card
           over the pack item's Drop button (iPhone 17 + a widened max-affix card). */
        setStripSide(box, "right");
        setStripSide(cmp, "right");
        var groupLeft = clamp(left, minX, maxX - groupW);
        if (left + br.width + swMain + c.pad + cr.width + swCmp <= maxX + 0.5) {
          groupLeft = clamp(left, minX, maxX - groupW);
        } else if (left - swMain - c.pad - cr.width - swCmp >= minX - 0.5) {
          setStripSide(box, "left");
          setStripSide(cmp, "left");
          groupW = br.width + swMain + c.pad + cr.width + swCmp;
          groupLeft = clamp(left - swMain - c.pad - cr.width, minX, maxX - groupW);
          left = groupLeft + cr.width + swCmp + c.pad + swMain;
          cmpLeft = groupLeft + swCmp;
          cmpTop = top;
        } else {
          groupLeft = minX;
        }
        /* v84k: also when the main card has no strip at all (vendor: Buy only). cmpLeft used to stay
           undefined there, so the compare card kept its probe spot and sat over the shop card. */
        if (cmpLeft == null) {
          left = groupLeft;
          cmpLeft = left + br.width + swMain + c.pad;
          cmpTop = top;
        }
      } else {
        setStripSide(box, (left + br.width + swMain <= maxX + 0.5) ? "right" : "left");
        setStripSide(cmp, (left + cr.width + swCmp <= maxX + 0.5) ? "right" : "left");
        /* Give the bag card as much height as it needs for affixes + effect (up to
           availH - stackMin - pad) so those lines stay unclipped and Drop stays
           above the compare card. A 50/50 split was too short for uniques with a
           capstone, and growing the bag card to the full viewport covered Drop. */
        var mainMax = Math.max(c.stackMin, Math.floor(availH - c.stackMin - c.pad));
        br = sizeBox(box, vw, vh, mainW, mainMax, true);
        var cmpMax = Math.max(c.stackMin, Math.floor(availH - br.height - c.pad));
        cr = sizeBox(cmp, vw, vh, cmpW, cmpMax, true);
        if (br.height + c.pad + cr.height > availH + 0.5) {
          cmpMax = Math.max(c.stackMin, Math.floor(availH - br.height - c.pad));
          cr = sizeBox(cmp, vw, vh, cmpW, cmpMax, true);
          if (br.height + c.pad + cr.height > availH + 0.5) {
            mainMax = Math.max(c.stackMin, Math.floor(availH - cr.height - c.pad));
            br = sizeBox(box, vw, vh, mainW, mainMax, true);
          }
        }
        if (ownOverflow(cmp) && !ownOverflow(box)) {
          var scCmp = cmp.querySelector(".detail-scroll");
          var short = scCmp ? Math.max(0, scCmp.scrollHeight - scCmp.clientHeight) : 0;
          var steal = Math.min(short + 4, Math.max(0, Math.floor(br.height - c.stackMin)));
          if (steal > 0) {
            br = sizeBox(box, vw, vh, mainW, br.height - steal, true);
            cr = sizeBox(cmp, vw, vh, cmpW, Math.max(c.stackMin, Math.floor(availH - br.height - c.pad)), true);
          }
        }
        var mainNeed = br.width + swMain;
        left = clamp(left, minX + (box.querySelector(".item-side-strip.strip-left") ? swMain : 0),
          maxX - br.width - (box.querySelector(".item-side-strip.strip-right") ? swMain : 0));
        if (top + br.height + c.pad + cr.height <= maxY + 0.5) {
          cmpLeft = left; cmpTop = top + br.height + c.pad;
        } else if (top - c.pad - cr.height >= minY - 0.5) {
          cmpLeft = left; cmpTop = top - c.pad - cr.height;
        } else {
          top = minY;
          cmpLeft = left; cmpTop = Math.min(top + br.height + c.pad, maxY - cr.height);
        }
        var cmpNeedL = (cmp.querySelector(".item-side-strip.strip-left") ? swCmp : 0);
        var cmpNeedR = (cmp.querySelector(".item-side-strip.strip-right") ? swCmp : 0);
        cmpLeft = clamp(cmpLeft, minX + cmpNeedL, maxX - cr.width - cmpNeedR);
      }
      top = clamp(top, minY, Math.max(minY, maxY - br.height));
      setPos(box, left, top);
      setPos(cmp, cmpLeft, clamp(cmpTop, minY, Math.max(minY, maxY - cr.height)));
    } else {
      setStripSide(box, (left + br.width + swMain <= maxX + 0.5) ? "right" : "left");
      if (box.querySelector(".item-side-strip.strip-left")) {
        left = clamp(left, minX + swMain, maxX - br.width);
      } else {
        left = clamp(left, minX, maxX - br.width - swMain);
      }
      setPos(box, left, top);
    }
    function rectOf(el) { return el ? el.getBoundingClientRect() : null; }
    function overlap(a, b) {
      return !!(a && b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1);
    }
    function stayInSafe(el, extraL, extraR) {
      if (!el) return;
      var r = el.getBoundingClientRect();
      var x0 = minX + (extraL || 0), y0 = minY;
      var x1 = maxX - r.width - (extraR || 0), y1 = maxY - r.height;
      if (x1 < x0) x1 = x0;
      if (y1 < y0) y1 = y0;
      if (r.left < x0 - 0.5 || r.left > x1 + 0.5 || r.top < y0 - 0.5 || r.top > y1 + 0.5) {
        setPos(el, clamp(r.left, x0, x1), clamp(r.top, y0, y1));
      }
    }
    /* Keep the pair together when shifting for the Dynamic Island, and never let
       the compare card cover the pack item's action strip (Drop). */
    if (cmp) {
      var boxR = rectOf(box), cmpR = rectOf(cmp);
      var sMain = box.querySelector(".item-side-strip");
      var sCmp = cmp.querySelector(".item-side-strip");
      var sMainR = rectOf(sMain), sCmpR = rectOf(sCmp);
      var gL = Math.min(boxR.left - (sMain && sMain.classList.contains("strip-left") ? swMain : 0),
                        cmpR.left - (sCmp && sCmp.classList.contains("strip-left") ? swCmp : 0));
      var gR = Math.max(boxR.right + (sMain && sMain.classList.contains("strip-right") ? swMain : 0),
                        cmpR.right + (sCmp && sCmp.classList.contains("strip-right") ? swCmp : 0));
      var sh = gL < minX ? minX - gL : (gR > maxX ? maxX - gR : 0);
      if (sh && gL + sh >= minX - 0.5 && gR + sh <= maxX + 0.5) {
        setPos(box, boxR.left + sh, boxR.top);
        setPos(cmp, cmpR.left + sh, cmpR.top);
        boxR = rectOf(box); cmpR = rectOf(cmp); sMainR = rectOf(sMain); sCmpR = rectOf(sCmp);
      }
      if (overlap(sMainR, cmpR) || overlap(sCmpR, boxR)) {
        /* Push the overlapping card away if there is room; otherwise shrink and re-place next frame. */
        if (overlap(sMainR, cmpR) && cmpR.left < sMainR.right) {
          var push = sMainR.right + c.pad - cmpR.left;
          if (cmpR.right + push + (sCmp && sCmp.classList.contains("strip-right") ? swCmp : 0) <= maxX + 0.5) {
            setPos(cmp, cmpR.left + push, cmpR.top);
          } else if (boxR.left - push - (sMain && sMain.classList.contains("strip-left") ? 0 : 0) >= minX - 0.5) {
            setPos(box, boxR.left - push, boxR.top);
          }
        }
      }
    } else {
      stayInSafe(box,
        box.querySelector(".item-side-strip.strip-left") ? swMain : 0,
        box.querySelector(".item-side-strip.strip-right") ? swMain : 0);
    }

    /* v90c: the fit pass owns the final size and position of every card (landscape); portrait keeps the v89g placement. */
    if (fitPass(box, cmp, { minX: minX, maxX: maxX, minY: minY, maxY: maxY, availW: availW, availH: availH, ar: ar, swMain: swMain, swCmp: swCmp, pad: c.pad })) return;
    /* le-ui (v85): a skin may tighten the card so nothing scrolls (js/ab-leui.js fitCard) */
    if (root.ABItemBox && typeof root.ABItemBox.afterPlace === "function") root.ABItemBox.afterPlace(box, cmp);
  }

  function schedule() {
    place();
    if (root.requestAnimationFrame) root.requestAnimationFrame(place);
  }

  function onClick(ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var box = t.closest(".detail.item-pop");
    if (t.closest("[data-act=ib-ranges]")) {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      var kept = captureCardScroll();
      setRanges(!rangesOn());
      redrawBoxes();
      restoreCardScroll(kept);
      return;
    }
    /* v90c: the equipped card's Unequip / To Stash / Drop act on the worn item, not on the bag item that is selected beside it
       (before this the toast said "Select something you are wearing" and nothing moved). */
    if (box && box.id === "detail-compare") {
      var ca = t.closest("[data-act=unequip],[data-act=drop][data-drop-ok]");
      var wu = ca && (box.querySelector("[data-uid]") || {}).getAttribute && box.querySelector("[data-uid]").getAttribute("data-uid");
      var st = root.ASHBOUND && root.ASHBOUND.state;
      if (wu && st && st.ui) st.ui.selected = { uid: wu, from: "equip" };
    }
    if (t.closest("[data-drop-cancel]")) {
      ev.preventDefault();
      ev.stopPropagation();
      if (box) hideConfirm(box);
      return;
    }
    if (t.closest(".drop-noask")) { ev.stopPropagation(); return; } // the checkbox toggles itself; the card stays
    var dropOk = t.closest("[data-act=drop][data-drop-ok]");
    if (dropOk) { var nk = box && box.querySelector("[data-drop-noask]"); if (nk && nk.checked) setConfirm(false); return; }
    var dropBtn = t.closest("[data-act=drop]");
    if (!dropBtn) return;
    if (!confirmOn()) return; // v87d: confirm off -> Drop acts at once
    if (!root.document.body.classList.contains("item-pop-open")) return;
    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();
    var host = dropBtn.closest(".detail.item-pop") || document.getElementById("detail");
    if (host) showConfirm(host);
  }

  function boot() {
    applyVars();
    root.document.addEventListener("click", onClick, true);
    hookConfirm();
    schedule();
  }

  /* r406: the twin-runeword card holds two full runewords. Keep its text readable and scroll the card. */
  function isTwinCard(el) { return !!(el && el.querySelector(".detail-scroll .abs-twin-pairs")); }
  function twinReadable(el) {
    if (!el) return;
    if (!isTwinCard(el)) {
      if (el.hasAttribute("data-ib-twin")) {
        el.removeAttribute("data-ib-twin");
        [].slice.call(el.querySelectorAll("[data-ib-twin-style]")).forEach(function (n) {
          n.getAttribute("data-ib-twin-style").split(",").forEach(function (k) { n.style.removeProperty(k); });
          n.removeAttribute("data-ib-twin-style");
        });
      }
      return;
    }
    if (!document.getElementById("ab-twin-card-style")) {
      var st = document.createElement("style"); st.id = "ab-twin-card-style";
      st.textContent = ".detail.item-pop[data-ib-twin] .detail-head{min-height:60px!important;height:auto!important;flex:0 0 auto!important;padding-top:2px!important;padding-bottom:2px!important;margin-bottom:3px!important;overflow:visible!important}\n.detail.item-pop[data-ib-twin] .detail-head .detail-name{font-size:16px!important;line-height:1.1!important}\n.detail.item-pop[data-ib-twin] .detail-head .detail-name .detail-ico{left:2px!important;top:3px!important;width:44px!important;height:56px!important}\n.detail.item-pop[data-ib-twin] .detail-head .detail-name .detail-ico img.item-ico{width:100%!important;height:100%!important;object-fit:contain!important;visibility:visible!important}\n.detail.item-pop[data-ib-twin] .detail-head .small{font-size:11px!important;line-height:1.15!important}\n.detail.item-pop[data-ib-twin] .detail-head .item-kind-unique{font-size:inherit!important}\n.detail.item-pop[data-ib-twin] > .detail-scroll{flex:1 1 auto!important;min-height:0!important;overflow-x:hidden!important;overflow-y:auto!important;padding:2px 0!important;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y}\n.detail.item-pop[data-ib-twin] .detail-scroll .abs-pair-row{min-height:26px!important;flex:0 0 auto!important;gap:7px}\n.detail.item-pop[data-ib-twin] .detail-scroll .abs-cell{width:22px!important;height:22px!important;padding:0!important;flex:0 0 auto!important}\n.detail.item-pop[data-ib-twin] .detail-scroll .abs-cell svg{width:18px!important;height:18px!important}\n.detail.item-pop[data-ib-twin] .detail-scroll .abs-socket-btn{min-height:22px!important;font-size:12px!important;padding:1px 10px!important}\n.detail.item-pop[data-ib-twin] .detail-scroll .abs-twin-pairs + .abs-lines .abs-line{display:block!important;width:100%!important;text-align:center;margin:2px 0!important;padding:1px 4px!important}\n.detail.item-pop[data-ib-twin] .detail-scroll .abs-twin-pairs + .abs-lines .abs-sub{display:block!important;padding:0!important}\n.detail.item-pop[data-ib-twin] .detail-scroll .abs-unsock{width:22px!important;height:20px!important;min-width:22px!important;padding:0!important;margin:0 0 0 5px!important;vertical-align:middle}\n.detail.item-pop[data-ib-twin] .detail-scroll .unique-sig{margin:3px 0!important}\n.detail.item-pop[data-ib-twin] .detail-scroll .affix{margin:1px 0!important}";
      document.head.appendChild(st);
    }
    el.setAttribute("data-ib-twin", "1");
    var sc = el.querySelector(".detail-scroll");
    var saved = sc.scrollTop;
    clearShrink(el);
    var force = function (node, props) {
      if (!node) return;
      for (var k in props) {
        node.style.setProperty(k, props[k], "important");
        node.setAttribute("data-ib-twin-style", Object.keys(props).join(","));
      }
    };
    force(el.querySelector(".detail-head"), {"min-height":"60px","height":"60px","flex":"0 0 auto","padding-top":"2px","padding-bottom":"2px","margin-bottom":"3px","overflow":"visible"});
    force(el.querySelector(".detail-head .detail-ico"), {"position":"absolute","top":"3px","left":"2px","width":"44px","height":"56px","z-index":"2","overflow":"visible"});
    force(el.querySelector(".detail-head .detail-ico img.aw-art"), {"width":"100%","height":"100%","max-width":"100%","max-height":"100%","object-fit":"contain","opacity":"1"});
    el.removeAttribute("data-le-fit");
    var nodes = sc.querySelectorAll("*");
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.closest("svg") || n.matches(".rw-folded")) continue;
      var hasText = false;
      for (var c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && c.textContent.trim()) { hasText = true; break; }
      if (!hasText) continue;
      var size = 12;
      if (n.classList.contains("u-range")) size = 11;
      if (n.classList.contains("unique-sig-name") || n.classList.contains("rw-block-nm") || n.classList.contains("abs-pair-word")) size = 12.5;
      if (n.classList.contains("abs-pair-tag") || n.classList.contains("rw-block-k")) size = 11;
      if (n.classList.contains("u-perfect")) continue;
      n.style.setProperty("font-size", size + "px", "important");
      n.style.setProperty("line-height", "1.2", "important");
      n.style.setProperty("white-space", "normal", "important");
    }
    sc.style.setProperty("font-size", "12px", "important");
    sc.style.setProperty("line-height", "1.2", "important");
    var safe = (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || {};
    var minY = Math.max(4, (safe.top || 0) + 4), maxY = (root.innerHeight || 0) - Math.max(4, (safe.bottom || 0) + 4);
    var r = el.getBoundingClientRect();
    var short = sc.scrollHeight - sc.clientHeight;
    if (short > 1 || el.querySelector(".detail-head")) {
      var h = Math.min(maxY - minY, Math.ceil(r.height + short));
      if (short > 1) h = Math.min(maxY - minY, Math.ceil(r.height + short + 2));
      el.style.height = h + "px"; el.style.maxHeight = h + "px";
    }
    r = el.getBoundingClientRect();
    if (r.bottom > maxY || r.top < minY) {
      var y = Math.max(minY, Math.min(r.top, maxY - r.height));
      setPos(el, r.left, y);
    }
    if (saved > 0) { cardScrollHold++; try { sc.scrollTop = saved; } finally { cardScrollHold--; } }
  }

  var readableRules = new Map(), readableRuleCount = 0;
  function isReadableCard(el) {
    if (!el || !el.classList.contains("item-pop") || el.querySelector(".detail-scroll .abs-twin-pairs")) return false;
    return !!(el.querySelector(".detail-scroll .unique-sig,.detail-scroll .rw-block,.detail-scroll .rar-runeword") ||
      /^Runeword/.test((el.querySelector(".detail-head .le-kind") || {}).textContent || ""));
  }
  /* r462: unique effects and runewords use natural, readable rows; long cards scroll instead of shrinking or overlapping. */
  function readableCard(el) {
    if (!el || !el.classList.contains("item-pop") || isTwinCard(el)) return;
    var sc = el.querySelector(".detail-scroll");
    var head = el.querySelector(".detail-head");
    var batch = null;
    var set = function (n, props) {
      if (!n) return;
      if (batch) {
        var merged = batch.get(n);
        if (!merged) { merged = {}; batch.set(n, merged); }
        for (var key in props) merged[key] = props[key];
        return;
      }
      for (var k in props) {
        if (n.style.getPropertyValue(k) !== props[k] || n.style.getPropertyPriority(k) !== "important")
          n.style.setProperty(k, props[k], "important");
      }
    };
    var target = sc && (sc.querySelector(".unique-sig,.rw-block,.rar-runeword") ||
      (head && /^Runeword/.test((head.querySelector(".le-kind") || {}).textContent || "")));
    if (head) {
      var kind = head.querySelector(".le-kind");
      if (kind && /^Runeword/.test(kind.textContent || "")) {
        set(kind, {"font-size":"11px","line-height":"1.25","white-space":"normal","overflow":"visible",
          "overflow-wrap":"normal","height":"auto","max-height":"none","text-overflow":"clip"});
        [].slice.call(kind.querySelectorAll("*")).forEach(function (n) { set(n, {"font-size":"11px","line-height":"1.25"}); });
      }
    }
    if (!target) return;
    if (!document.getElementById("ab-readable-card-style")) {
      var st = document.createElement("style");
      st.id = "ab-readable-card-style";
      st.textContent = ".detail.item-pop[data-ib-readable] .detail-scroll .le-base + .le-base::before{content:none!important;display:none!important}";
      document.head.appendChild(st);
    }
    var memoKey = cardUidOf(el);
    var saved = (cardScroll.uid != null && cardScroll.tops[memoKey] != null) ? cardScroll.tops[memoKey] : (sc.scrollTop || 0);
    if (!el.hasAttribute("data-ib-readable")) el.setAttribute("data-ib-readable", "1");
    var split = el.hasAttribute("data-aba-split");

    set(el, {"display":"flex","flex-direction":"column"});
    if (head) {
      var hasIcon = !!head.querySelector(".detail-ico");
      set(head, {"height":"auto","max-height":"none","flex":"0 0 auto","overflow":"visible"});
      if (hasIcon) {
        set(head, {"grid-template-columns":"44px minmax(0,1fr) minmax(0,1fr)",
          "grid-template-areas":"'ico name name' 'ico kind kind' 'ico ilvl ilvl'",
          "row-gap":"1px","min-height":"60px","padding-right":"86px"});
        set(head.querySelector(".detail-name"), {"grid-area":"name","padding-right":"0"});
        set(head.querySelector(".le-kind"), {"grid-area":"kind","align-self":"center"});
        set(head.querySelector(".le-ilvl"), {"grid-area":"ilvl"});
      }
      var name = head.querySelector(".detail-name");
      if (name) {
        set(name, {"font-size":Math.max(16, parseFloat(name.style.fontSize) || 0).toString()+"px","line-height":"1.2","height":"auto"});
      }
      [].slice.call(head.querySelectorAll(".le-ilvl > .small,.le-temper")).forEach(function (n) {
        set(n, {"font-size":"11px","line-height":"1.25"});
      });
      set(head.querySelector(".le-ilvl"), {"height":"auto","flex-wrap":"wrap","justify-content":"center","padding-right":"0"});
    }
    set(sc, {"display":"block","flex":"1 1 auto","height":"auto","min-height":"0","max-height":"none",
      "overflow-x":"hidden","overflow-y":"auto","font-size":"12px","line-height":"1.3",
      "padding-top":"2px","padding-bottom":"4px","columns":"auto"});

    var rows = ".affix,.le-base,.unique-sig,.le-flavor,.dx-aw,.dx-aw-box,.rw-block,.rw-block-entry,.rw-block-sig,.rw-block-stats,.rw-block-stat,.rar-runeword,.abs-line,.abs-socks,.item-set,.ttpc-cost,.ttpc-bonus,.le-awfold,.ib-dpsline,.le-imp-head";
    var allNodes = [].slice.call(sc.querySelectorAll("*"));
    var hiddenNodes = new Set();
    batch = new Map();
    /* Read visibility before writing styles to avoid repeated forced layouts. */
    allNodes.forEach(function (n) {
      if (n.closest("svg")) return;
      if (!n.getClientRects().length && getComputedStyle(n).display === "none") hiddenNodes.add(n);
    });
    allNodes.forEach(function (n) {
      if (n.matches(".rw-folded,.abs-hide,.gc-hide")) {
        set(n, {"display":"none"});
        return;
      }
      if (n.closest("svg") || n.closest(".rw-folded,.abs-hide,.gc-hide")) return;
      if (hiddenNodes.has(n)) return;
      if (n.matches(".abs-cell")) {
        set(n, {"width":"20px","height":"20px"});
        return;
      }
      var hasText = false;
      for (var c = n.firstChild; c; c = c.nextSibling)
        if (c.nodeType === 3 && c.textContent.trim()) { hasText = true; break; }

      var row = n.matches(rows) || n.parentNode === sc;
      if (row && !n.matches(".le-imp-div,.abs-row")) {
        var props = {"height":"auto","min-height":"0","max-height":"none","flex-shrink":"0",
          "box-sizing":"border-box","overflow":"visible","text-overflow":"clip","white-space":"normal",
          "-webkit-line-clamp":"unset"};
        if (n.matches(".affix")) {
          props.display = "flex";
          props["flex-wrap"] = "wrap";
          props["align-items"] = "center";
          props["justify-content"] = "center";
          props["column-gap"] = "4px";
        }
        if (n.matches(".le-base,.unique-sig,.le-flavor,.dx-aw,.dx-aw-box,.rw-block,.rw-block-entry,.rw-block-sig,.rw-block-stats,.rw-block-stat,.rar-runeword,.abs-line")) {
          props.display = "block";
        }
        if (n.matches(".affix,.le-base,.rw-block-stat,.abs-line")) {
          props["padding-top"] = "1px";
          props["padding-bottom"] = "1px";
        }
        if (n.matches(".unique-sig")) {
          props["margin-top"] = "4px";
          props["margin-bottom"] = "4px";
          props["padding-top"] = "2px";
          props["padding-bottom"] = "2px";
          props["line-height"] = "1.35";
          props["font-size"] = "12px";
        }
        if (n.matches(".rw-block")) {
          props["padding-top"] = "3px";
          props["padding-bottom"] = "3px";
        }
        if (n.parentNode === sc && !split) {
          props.position = "static";
          props.transform = "none";
          props.float = "none";
          props["max-width"] = "100%";
        }
        set(n, props);
      }
      if (hasText || n.matches(".unique-sig,.unique-sig-name")) {
        var size = 12;
        if (n.matches(".u-range,.cmp-d,.cmp-gain-tag,.cmp-lost-tag,.le-flavor,.rw-block-k,.le-imp-head,.dx-aw")) size = 11;
        if (n.matches(".unique-sig-name,.unique-sig-lockname,.rw-block-nm,.abs-pair-word")) size = 14;
        set(n, {"font-size":size + "px","line-height":"1.3","white-space":"normal","overflow-wrap":"break-word"});
      }
      if (n.matches(".unique-sig-name,.unique-sig-lock")) {
        set(n, {"display":"block","position":"static","height":"auto","max-height":"none","overflow":"visible",
          "margin-top":"0","margin-bottom":"1px","transform":"none","font-size":n.matches(".unique-sig-name") ? "14px" : "12px",
          "line-height":"1.3"});
      }
    });

    /* One shared stylesheet replaces dozens of inline declarations on every line. */
    var readableStyle = document.getElementById("ab-readable-card-style");
    allNodes.forEach(function (n) {
      var merged = batch.get(n);
      if (!merged) {
        if (hiddenNodes.has(n) && n.hasAttribute("data-ibr")) n.removeAttribute("data-ibr");
        return;
      }
      var keys = Object.keys(merged).sort();
      var declarations = keys.map(function (k) { return k + ":" + merged[k] + "!important"; }).join(";");
      if (!readableRules.has(declarations)) {
        readableRuleCount++;
        readableRules.set(declarations, String(readableRuleCount));
        var rule = 'html body :is(#detail,#detail-compare):is(#detail,#detail-compare).detail.item-pop[data-ib-readable] .detail-scroll [data-ibr="' + readableRuleCount + '"]{' + declarations + "}";
        readableStyle.sheet.insertRule(rule, readableStyle.sheet.cssRules.length);
      }
      var id = readableRules.get(declarations);
      if (n.getAttribute("data-ibr") !== id) n.setAttribute("data-ibr", id);
      /* Inline declarations take precedence over the stylesheet; remove only conflicting ones. */
      if (n.hasAttribute("style")) {
        for (var ri = 0; ri < keys.length; ri++) {
          var prop = keys[ri];
          if (n.style.getPropertyValue(prop) &&
              (n.style.getPropertyValue(prop) !== merged[prop] || n.style.getPropertyPriority(prop) !== "important"))
            n.style.removeProperty(prop);
        }
      }
    });
    batch = null;

    [].slice.call(el.children).forEach(function (ch) {
      if (ch !== sc && !ch.matches(".detail-scroll-hint") && getComputedStyle(ch).position !== "absolute")
        set(ch, {"flex-shrink":"0"});
    });
    if (split && root.ABAwakenCard && ABAwakenCard.arrangeSplit) ABAwakenCard.arrangeSplit(el);

    var safe = (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || {};
    var minY = Math.max(4, (safe.top || 0) + 4), maxY = (root.innerHeight || 0) - Math.max(4, (safe.bottom || 0) + 4);
    var r = el.getBoundingClientRect();
    var content = split ? (parseFloat(sc.style.getPropertyValue("--aba-h")) || sc.scrollHeight) : sc.scrollHeight;
    var extra = Math.max(sc.scrollHeight, content) - sc.clientHeight;
    if (extra > 1) {
      var h = Math.min(maxY - minY, Math.ceil(r.height + extra + 2));
      el.style.height = h + "px";
      el.style.maxHeight = h + "px";
    }
    r = el.getBoundingClientRect();
    if (r.height > maxY - minY + 1) {
      el.style.height = (maxY-minY) + "px";
      el.style.maxHeight = (maxY-minY) + "px";
      r = el.getBoundingClientRect();
    }
    if (r.bottom > maxY + 0.5 || r.top < minY - 0.5) {
      setPos(el, r.left, Math.max(minY, Math.min(r.top, maxY-r.height)));
    }
    if (saved > 0) {
      cardScrollHold++;
      try { sc.scrollTop = Math.min(saved, Math.max(0, sc.scrollHeight-sc.clientHeight)); }
      finally { cardScrollHold--; }
    }
  }

  function place() {
    cardScrollListen();
    try { cardScrollCaptureLive(); } catch (e) {}
    cardScrollHold++;
    try {
      placeNow();
      var twinMain = root.document.getElementById("detail");
      if (twinMain && twinMain.classList.contains("item-pop")) {
        twinReadable(twinMain);
        twinReadable(root.document.getElementById("detail-compare"));
      }
      if (root.innerWidth > root.innerHeight) {
        readableCard(root.document.getElementById("detail"));
        readableCard(root.document.getElementById("detail-compare"));
      }
    } finally { cardScrollHold--; }
    cardScrollRestore();
    if (root.requestAnimationFrame) root.requestAnimationFrame(cardScrollRestore);
  }

  /* Decorators add lines after the first render. Readable cards only need those lines styled and their height updated. */
  function refreshReadable() {
    if (!fitActive()) return false;
    var box = root.document.getElementById("detail"), cmp = root.document.getElementById("detail-compare");
    if (!box || !box.hasAttribute("data-ib-readable") || !box.hasAttribute("data-ib-fit") || !isReadableCard(box)) return false;
    if (cmp && (!cmp.hasAttribute("data-ib-readable") || !cmp.hasAttribute("data-ib-fit") || !isReadableCard(cmp))) return false;
    if (refreshPending) return true;
    refreshPending = true;
    /* Coalesce the socket, rune, upgrade and Awaken updates into one pass before paint. */
    Promise.resolve().then(function () {
      refreshPending = false;
      var b = root.document.getElementById("detail"), c = root.document.getElementById("detail-compare");
      if (!b) return;
      if (b !== box || c !== cmp || !fitActive()) { place(); return; }
      cardScrollListen();
      try { cardScrollCaptureLive(); } catch (e) {}
      cardScrollHold++;
      try {
        pinFooter(b);
        if (c) pinFooter(c);
        fitMemo = null;
        readableCard(b);
        readableCard(c);
      } finally { cardScrollHold--; }
      cardScrollRestore();
      if (root.requestAnimationFrame) root.requestAnimationFrame(cardScrollRestore);
    });
    return true;
  }
  var refreshPending = false;
  root.ABItemBox = { refreshReadable: refreshReadable, fitActive: fitActive, place: schedule, layout: place, cfg: cfg, dropConfirmButton: dropConfirmButton, confirmOn: confirmOn, rangesOn: rangesOn, setRanges: setRanges };
  root.addEventListener("resize", schedule);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(typeof self !== "undefined" ? self : window);
