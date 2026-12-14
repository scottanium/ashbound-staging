/* v91m HUD reskin (Scott Dec 9 + Dec 11): the skill / Strike / Ultimate / Dodge circles, the health and Focus pools,
   the movement joystick and the attack markers get one painted ember-and-ash look. Numbers, colours and the Dodge glyph live
   in data/hudskin.json. Looks only: no control moves or resizes (the HUD arc layout, ab-hudedit layouts, safe-area and tap
   targets are untouched). Positions from the HUD editor ride on translate / scale, so this file never sets those or transform on a HUD control.
   enabled:false in the data or ?hudskin=0 puts the v91k look back (the html.hs class is what every rule hangs on). */
(function (root) {
  "use strict";
  var st = { on: false, css: 0, grain: "" };
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return D().hudskin || null; }
  function off() {
    try { if (/(?:^|[?&])hudskin=0(?:&|$)/.test(location.search || "")) return true; } catch (e) {}
    var c = cfg(); return !c || c.enabled === false;
  }
  function pal() { var p = (cfg() || {}).palette || {}; return p; }

  // ---- painted grain tile: soot with a few ember and ash specks (made once, used as a background) ----
  function makeGrain(g) {
    if (!root.document) return "";
    try {
      var n = g.size || 96, cv = document.createElement("canvas"); cv.width = cv.height = n;
      var x = cv.getContext("2d"), seed = g.seed || 7;
      function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
      var P = pal(), cols = ["255,150,70", "201,188,168", "20,10,6", "20,10,6", "255,196,120", "120,60,30"];
      for (var i = 0; i < (g.specks || 260); i++) {
        var px = rnd() * n, py = rnd() * n, r = 0.5 + rnd() * rnd() * 3.2, c = cols[(rnd() * cols.length) | 0], a = (0.04 + rnd() * 0.16) * (g.alpha == null ? 0.5 : g.alpha) * 2;
        for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) { // wrap round the edges so the tile repeats without a seam
          var gx = px + dx * n, gy = py + dy * n; if (gx < -r || gy < -r || gx > n + r || gy > n + r) continue;
          var gr = x.createRadialGradient(gx, gy, 0, gx, gy, r); gr.addColorStop(0, "rgba(" + c + "," + a.toFixed(3) + ")"); gr.addColorStop(1, "rgba(" + c + ",0)");
          x.fillStyle = gr; x.fillRect(gx - r, gy - r, r * 2, r * 2);
        }
      }
      return "url(" + cv.toDataURL("image/png") + ")";
    } catch (e) { return ""; }
  }

  // ---- skill / Strike / Ultimate / Dodge circles ----
  function skillCss(c) {
    var k = c.skill || {}, s = c.strike || {}, u = c.ult || {}, d = c.dodge || {};
    var face = k.face || ["#2c1d14", "#0c0705"], kd = k.key || {}, H = "html.hs ";
    // v91n: the painted icon is drawn iconScale x its box (the SAME size the v91k icon had: 0.64 slots, 0.57 Strike, 0.83 Ult, data/hudskin.json), centred, then cropped to a round
    // medallion (artCropPct of the picture's half-width: the art has a baked gold frame 5% wide at the edge, this crops it away) that fades into the disc. A scale above 1/artCrop zooms the art past its circle (v91m was 1.14).
    function fillCss(S) {
      S = S || 1; var crop = (k.artCropPct || 94) / 100, edge = Math.min(100 / S, crop * 100), fade = edge * (k.edgeFade || 0.8);
      var mask = "radial-gradient(circle closest-side,#000 " + fade.toFixed(1) + "%,rgba(0,0,0," + (k.edgeFadeAlpha == null ? 0.55 : k.edgeFadeAlpha) + ") " + (edge - 0.6).toFixed(1) + "%,transparent " + edge.toFixed(1) + "%)";
      return "position:absolute !important;left:50% !important;top:50% !important;width:" + (S * 100) + "% !important;height:" + (S * 100) + "% !important;max-width:none !important;margin:0 !important;" +
        "transform:translate(-50%,-50%) !important;object-fit:cover !important;border-radius:0 !important;-webkit-mask-image:" + mask + ";mask-image:" + mask + ";filter:none;pointer-events:none;";
    }
    var fill = fillCss(k.iconScale), fillStrike = fillCss(s.iconScale || k.iconScale), fillUlt = fillCss(u.iconScale || k.iconScale);
    // v91u: painted Dodge art (dodge.art, e.g. assets/skills/dodge.webp). Same crop + fill as the skill slots (dodge.iconScale, default = skill.iconScale).
    var dArt = typeof d.art === "string" && d.art ? d.art : "";
    var dS = d.iconScale || k.iconScale || 1;
    var fillDodge = fillCss(dS).replace("position:absolute !important;", "");
    // v91n: Dodge draws its ring INSIDE its 44px box (v91k's Dodge was 44px across; the outside ring made it 49)
    var dring = function (col) { return "inset 0 0 0 " + (k.ringPx || 1.5) + "px " + col + ",inset 0 0 0 " + ((k.ringDarkPx || 1) + (k.ringPx || 1.5)) + "px " + (d.ringDark || "#090504"); };
    var ring = function (px, col) { return "0 0 0 " + (k.ringDarkPx || 1) + "px " + (k.ringDark || "#090504") + ",0 0 0 " + ((k.ringDarkPx || 1) + px) + "px " + col; };
    // v91p: ringInside draws the dark gap + ember ring just INSIDE the button box edge, so the visible circle is the box itself (v91k frame size); false = the v91m/v91n ring outside the box.
    var iring = function (px, col) { var dk = k.ringDarkPx || 1; return "inset 0 0 0 " + px + "px " + col + ",inset 0 0 0 " + (dk + px) + "px " + (k.ringDark || "#090504"); };
    var inSlot = k.ringInside !== false, inStrike = s.ringInside != null ? !!s.ringInside : inSlot;
    // ringOutPx: how far the visible circle reaches past the box edge (v91k's ornate frames reached ~1.5px past it); the outer band is the ring colour, the dark gap + ember line sit just inside it.
    var oS = k.ringOutPx || 0, oT = s.ringOutPx != null ? s.ringOutPx : oS;
    // v91q: the ember line is ONE stroke ringPx thick. Its outer ringOutPx sits past the box edge and only the rest (ringPx - ringOutPx, never below 0) is inset, so the two never stack (v91p stacked 1.6 outside + 1.5 inside = a ~3px double-looking ring).
    var oring = function (px, col, out) { if (!out) return iring(px, col); var dk = k.ringDarkPx || 1, inn = Math.max(0, px - out), sh = "0 0 0 " + out + "px " + col; if (inn > 0) sh += ",inset 0 0 0 " + inn + "px " + col; return sh + ",inset 0 0 0 " + (dk + inn) + "px " + (k.ringDark || "#090504"); };
    var slotRing = function (px, col) { return inSlot ? oring(px, col, oS) : ring(px, col); };
    // v91q-b: ONE single ember ring drawn as an outline (no outer band + inner line, no dark gap). ringOutPx = how far its OUTER edge sits past the box edge; the outline starts (ringOutPx - stroke) from the box edge, so it may overlap the box edge.
    var single = k.ringSingle === true;
    // drawn as a ::after ring (an outline is painted UNDER the icon once the icon fills the circle): the ring box reaches ringOutPx past the button edge, its border is the stroke.
    var oline = function (stroke, col, out) { return "--hs-ring-w:" + stroke + "px;--hs-ring-c:" + col + ";--hs-ring-o:" + out + "px;"; };
    var slotStroke = k.ringStrokePx || k.ringPx || 1.5, strikeStroke = s.ringStrokePx || s.ringPx || 2.2;
    var strikeRing = inStrike ? oring(s.ringPx || 2.2, s.ring || "rgba(240,150,64,.92)", oT) : "0 0 0 " + (k.ringDarkPx || 1) + "px " + (k.ringDark || "#090504") + ",0 0 0 " + ((k.ringDarkPx || 1) + (s.ringPx || 2.2)) + "px " + (s.ring || "rgba(240,150,64,.92)");
    return [
      // slots 1-4: a plain disc, thin ring outside the box, icon fills the circle
      H + ".skill-btn:not(#skill-ult){border:0 !important;border-image:none !important;border-radius:50% !important;overflow:visible !important;" +
        "background:radial-gradient(circle at 50% 38%," + face[0] + "," + face[1] + " 80%) !important;" + (single ? oline(slotStroke, k.ring, oS) : "") + "box-shadow:" + (single ? "" : slotRing(k.ringPx || 1.5, k.ring) + ",") + (k.shadow || "0 3px 8px rgba(0,0,0,.6)") + " !important}",
      H + ".skill-btn.empty-skill:not(#skill-ult){" + (single ? oline(slotStroke, k.ringEmpty, oS) : "") + "box-shadow:" + (single ? "" : slotRing(k.ringPx || 1.5, k.ringEmpty) + ",") + (k.shadow || "0 3px 8px rgba(0,0,0,.6)") + " !important}",
      H + ".skill-btn .skill-ico{filter:none !important}",
      H + ".skill-btn img.skill-ico.skill-art{" + fill + "}",
      H + "#btn-attack.gen-on .gen-ico img.skill-ico.skill-art{" + fillStrike + "}",
      H + ".skill-btn svg.skill-ico,html.hs #btn-attack.gen-on .gen-ico svg.skill-ico{position:absolute !important;left:16% !important;top:16% !important;width:68% !important;height:68% !important;margin:0 !important}",
      H + ".skill-btn .learn-mark{color:" + (k.learnMark || "#ffcf8a") + "}",
      H + ".skill-btn .key," + H + "#btn-attack .key{background:" + (kd.bg || "rgba(12,7,5,.92)") + " !important;border:1px solid " + (kd.border || "rgba(214,132,60,.75)") + " !important;color:" + (kd.color || "#f3dfb5") + " !important;font-family:var(--ua-label) !important;font-size:" + (kd.sizePx || 11) + "px !important;line-height:" + (kd.linePx || 13) + "px !important;min-width:13px;text-align:center;border-radius:" + (kd.radiusPx || 7) + "px !important;padding:0 3px !important;box-shadow:0 1px 2px #000 !important}",
      // the cooldown sweep already fills the circle (inset 0, round); keep the key chip and the count above the icon
      H + ".skill-btn .ab-cd{z-index:3}",
      H + ".skill-btn .key{z-index:5}",
      H + "#cast.ab-arc .skill-btn .key{top:-5px}", // same spot as v91k (the old cast skin set it; it is off while this skin is on)
      // Strike: the big button. Generator icon fills the circle; the face stays ember lacquer when no generator is set
      H + "#btn-attack{border:0 !important;border-image:none !important;border-radius:50% !important;" +
        (single ? oline(strikeStroke, s.ring || "rgba(240,150,64,.92)", oT) : "") + "box-shadow:" + (single ? "" : strikeRing + ",") + "0 4px 10px rgba(0,0,0,.65)," + (s.glow || "none") + " !important}",
      H + "#btn-attack:not(.gen-on){background:radial-gradient(circle at 38% 30%,rgba(255,236,200,.4),rgba(255,236,200,0) 32%),radial-gradient(circle at 50% 50%," + (s.face || ["#cf6a22", "#8f3410", "#2c0f05"]).join(",") + ") !important;color:" + (s.text || "#fff1d8") + " !important}",
      H + "#btn-attack.gen-on{background:radial-gradient(circle at 50% 38%," + face[0] + "," + face[1] + " 80%) !important;overflow:visible !important}",
      H + "#btn-attack.gen-on .gen-ico{position:absolute !important;inset:0 !important;width:100% !important;height:100% !important}",
      H + "#btn-attack .gen-pips{z-index:" + (s.pipsZ || 4) + "}",
      // Ultimate: keeps its gold ring, sunburst ticks, tab and glow (data/skillbar.json ult.skin); the icon fills the circle inside the ring
      H + "#cast #skill-ult.ult-btn{border-width:" + (u.ringPx || 1.75) + "px !important}",
      H + "#cast #skill-ult.ult-btn > img.skill-ico.skill-art{" + fillUlt + "z-index:0}",
      H + "#cast #skill-ult.ult-btn > svg.skill-ico{left:16% !important;top:16% !important;width:68% !important;height:68% !important;border-radius:0 !important}",
      // Dodge: ash-steel disc, pale ring, bone roll glyph, label small enough to sit inside the circle
      H + "#ab-dodge{border:0 !important;background:radial-gradient(circle at 50% 36%," + (d.face || ["#3a342f", "#14100d"]).join(",") + " 82%) !important;overflow:visible !important;color:" + (d.labelColor || "#e9dcc2") + " !important;" +
        "box-shadow:" + dring(d.ring || "rgba(201,188,168,.85)") + ",0 3px 8px rgba(0,0,0,.6) !important}",
      H + "#ab-dodge .abd-ring{display:none}",
      H + "#ab-dodge .abd-ico{left:50% !important;top:" + (d.iconTop || 40) + "% !important;width:" + (d.iconPct || 40) + "% !important;height:" + (d.iconPct || 40) + "% !important;background:no-repeat center/contain url(\"data:image/svg+xml;utf8," + encodeURIComponent((d.glyph || "").replace(/\{c\}/g, d.glyphColor || "#f3e3c4")) + "\") !important}",
      H + "#ab-dodge .abd-lbl{font:700 " + (d.labelPx || 7.5) + "px/1 var(--ua-label,Georgia,serif) !important;letter-spacing:.05em !important;bottom:" + (d.labelBottomPct || 13) + "% !important;color:" + (d.labelColor || "#e9dcc2") + ";text-shadow:0 1px 1px #000,0 0 3px #000}",
      H + "#ab-dodge .abd-cd{z-index:2}",
      H + "#ab-dodge.is-cd{filter:saturate(.7) brightness(.85) !important;box-shadow:" + dring(d.ringCd || "rgba(201,188,168,.4)") + ",0 3px 8px rgba(0,0,0,.6) !important}",
      H + "#ab-dodge.is-roll{box-shadow:" + dring("#f3e3c4") + "," + (d.rollGlow || "0 0 14px rgba(255,190,120,.85)") + " !important}"
          ].concat(single ? [
      H + ".skill-btn:not(#skill-ult)::after," + H + "#btn-attack::after{content:'';position:absolute;inset:calc(-1 * var(--hs-ring-o,1.6px));border-radius:50%;border:var(--hs-ring-w,1.5px) solid var(--hs-ring-c,rgba(214,132,60,.8));box-sizing:border-box;pointer-events:none;z-index:6}"
      ] : []).concat(dArt ? [
      // v91u: once the painted Dodge art has loaded (html.hs-dodge-art, set by dodgeArt()), the Dodge button gets the skill-slot face, the same round cropped art and ONE ember ring like the v91t slots. Size and position of the button stay. If the art fails to load the class is never set and the glyph + DODGE label stay.
      H.slice(0, -1) + ".hs-dodge-art #ab-dodge{background:radial-gradient(circle at 50% 38%," + face[0] + "," + face[1] + " 80%) !important;" + (single ? oline(d.ringStrokePx || slotStroke, d.artRing || k.ring, oS) : "") + "box-shadow:" + (single ? "" : slotRing(k.ringPx || 1.5, k.ring) + ",") + (k.shadow || "0 3px 8px rgba(0,0,0,.6)") + " !important}",
      H.slice(0, -1) + ".hs-dodge-art #ab-dodge .abd-ico{position:absolute !important;left:50% !important;top:50% !important;width:" + (dS * 100) + "% !important;height:" + (dS * 100) + "% !important;" + fillDodge + "background:no-repeat center/cover var(--hs-dodge-art) !important;z-index:1}",
      H.slice(0, -1) + ".hs-dodge-art #ab-dodge .abd-lbl{display:" + (d.artLabel === true ? "block" : "none") + " !important}",
      H.slice(0, -1) + ".hs-dodge-art #ab-dodge.is-cd{box-shadow:" + (single ? "" : slotRing(k.ringPx || 1.5, k.ringEmpty || k.ring) + ",") + (k.shadow || "0 3px 8px rgba(0,0,0,.6)") + " !important}"
      ].concat(single ? [
      H.slice(0, -1) + ".hs-dodge-art #ab-dodge::after{content:'';position:absolute;inset:calc(-1 * var(--hs-ring-o,1.6px));border-radius:50%;border:var(--hs-ring-w,1.5px) solid var(--hs-ring-c,rgba(214,132,60,.8));box-sizing:border-box;pointer-events:none;z-index:6}"
      ] : []) : []).join("\n");
  }

  // ---- health and Focus pools: no frame, a glass globe with the liquid inside ----
  function poolCss(c) {
    var o = c.pools || {}, L = o.life || ["#3a0705", "#a3211a", "#ff7a56"], M = o.mana || ["#050d34", "#2250b8", "#8fbcff"], H = "html.hs ";
    L = L.slice(); L.e = o.emptyLife || o.empty || "rgba(26,8,6,.93)"; M = M.slice(); M.e = o.emptyMana || o.empty || "rgba(7,12,30,.93)";
    function liquid(k) {
      return "linear-gradient(to top," + k[0] + " 0," + k[1] + " calc(var(--pct) * 1% - 6%)," + k[2] + " calc(var(--pct) * 1% - 1.5%)," + k.e + " calc(var(--pct) * 1%),#0d0806 100%)";
    }
    var st = o.stam || {};
    return [
      H + ".orb{border-color:transparent !important;border-image:none !important;box-shadow:0 0 0 " + (o.edgePx || 1) + "px " + (o.edge || "#090504") + "," + (o.shadow || "0 3px 9px rgba(0,0,0,.6)") + "," + (o.inner || "inset 0 0 9px 1px rgba(0,0,0,.78)") + " !important}",
      H + ".orb.life{background:" + liquid(L) + " !important}",
      H + ".orb.mana{background:" + liquid(M) + " !important}",
      // glare + painted grain over the liquid (decoration only, taps pass through)
      H + ".orb::before{content:'';position:absolute;inset:0;border-radius:50%;pointer-events:none;z-index:0;background:radial-gradient(ellipse 46% 26% at 36% 22%," + (o.glare || "rgba(255,244,226,.22)") + ",rgba(255,244,226,0) 100%),radial-gradient(ellipse 80% 14% at 50% calc(100% - var(--pct) * 1% + 1%),rgba(255,236,200,.22),rgba(255,236,200,0) 100%),var(--hs-grain,none);opacity:1}",
      H + ".orb em{background:none !important;box-shadow:none !important;position:relative;z-index:1;font-family:var(--ua-title,var(--serif));font-weight:700;color:" + (o.text || "#fff3e0") + ";text-shadow:0 1px 2px #000,0 0 6px #000,0 0 2px #000}",
      // stamina: a thin ember groove, no frame
      H + ".stam-bar{border-color:transparent !important;background:linear-gradient(" + (st.channel || ["#0b0705", "#1d130d"]).join(",") + ") !important;box-shadow:0 0 0 1px " + (st.edge || "rgba(9,5,4,.9)") + ",0 2px 5px rgba(0,0,0,.5) !important}",
      H + ".stam-bar span{background:linear-gradient(90deg," + (st.fill || ["#8a5a16", "#f0c24a", "#ffe9a0"]).join(",") + ") !important;box-shadow:0 0 5px rgba(255,200,80,.45)}"
    ].join("\n");
  }

  // ---- movement joystick: soot plate, thin ember rings and ticks, dark ash knob with an ember core ----
  function joyPlateSvg(j) {
    var rc = j.ring || "224,128,52", n = j.ticks || 24, o = [];
    o.push("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'>");
    o.push("<defs><radialGradient id='g' cx='50%' cy='50%' r='50%'><stop offset='0' stop-color='#0e0805' stop-opacity='.16'/><stop offset='1' stop-color='#0e0805' stop-opacity='.52'/></radialGradient></defs>");
    o.push("<circle cx='50' cy='50' r='49' fill='url(#g)'/>");
    o.push("<circle cx='50' cy='50' r='48.2' fill='none' stroke='rgb(" + rc + ")' stroke-opacity='" + (j.ringAlpha == null ? 0.6 : j.ringAlpha) + "' stroke-width='.9'/>");
    o.push("<circle cx='50' cy='50' r='31' fill='none' stroke='rgb(" + rc + ")' stroke-opacity='" + (j.innerAlpha == null ? 0.32 : j.innerAlpha) + "' stroke-width='.7' stroke-dasharray='1 2.3'/>");
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2, card = i % (n / 4) === 0, r0 = card ? 40 : 42.2, r1 = 45.2, c = Math.cos(a), s = Math.sin(a);
      o.push("<line x1='" + (50 + c * r0).toFixed(2) + "' y1='" + (50 + s * r0).toFixed(2) + "' x2='" + (50 + c * r1).toFixed(2) + "' y2='" + (50 + s * r1).toFixed(2) + "' stroke='rgb(" + rc + ")' stroke-opacity='" + ((card ? 1.4 : 1) * (j.tickAlpha == null ? 0.42 : j.tickAlpha)).toFixed(2) + "' stroke-width='" + (card ? 1.1 : 0.7) + "' stroke-linecap='round'/>");
    }
    for (var q = 0; q < 4; q++) { // four small chevrons just inside the ring, pointing out
      var b = q * Math.PI / 2, px = 50 + Math.cos(b) * 36.5, py = 50 + Math.sin(b) * 36.5, ux = Math.cos(b), uy = Math.sin(b), vx = -uy, vy = ux;
      o.push("<path d='M" + (px + ux * 2.4).toFixed(2) + " " + (py + uy * 2.4).toFixed(2) + "L" + (px - ux * 1.6 + vx * 2.3).toFixed(2) + " " + (py - uy * 1.6 + vy * 2.3).toFixed(2) + "L" + (px - ux * 1.6 - vx * 2.3).toFixed(2) + " " + (py - uy * 1.6 - vy * 2.3).toFixed(2) + "Z' fill='rgb(" + rc + ")' fill-opacity='" + (j.chevronAlpha == null ? 0.6 : j.chevronAlpha) + "'/>");
    }
    o.push("</svg>");
    return "url(\"data:image/svg+xml;utf8," + encodeURIComponent(o.join("")) + "\")";
  }
  function joyCss(c) {
    var j = c.joystick || {}, H = "html.hs ", kn = j.knob || ["#7a5136", "#3a2417", "#140a06"], core = j.core || "255,150,60";
    return [
      H + "#joystick{background:" + joyPlateSvg(j) + " center/100% 100% no-repeat !important;border-color:transparent !important;box-shadow:" + (j.shadow || "0 3px 8px rgba(0,0,0,.45)") + " !important}",
      H + "#joystick::before{content:'';position:absolute;inset:0;border-radius:50%;pointer-events:none;background:var(--hs-grain,none);opacity:.45}",
      H + "#stick{background:radial-gradient(circle at 38% 30%," + kn.join(",") + " 100%) !important;box-shadow:0 0 0 1px #090504,0 0 0 " + (1 + (j.knobRingPx || 1.6)) + "px " + (j.knobRing || "rgba(224,128,52,.9)") + ",0 3px 7px rgba(0,0,0,.7),inset 0 1px 2px rgba(255,210,160,.35),inset 0 -5px 9px rgba(0,0,0,.6) !important}",
      H + "#stick::after{content:'';position:absolute;left:50%;top:50%;width:34%;height:34%;transform:translate(-50%,-50%);border-radius:50%;pointer-events:none;background:radial-gradient(circle,rgba(255,236,190,.95) 0,rgba(" + core + ",.9) 38%,rgba(" + core + ",0) 72%);opacity:" + (j.coreIdle == null ? 0.55 : j.coreIdle) + "}",
      H + "#joystick.hs-on #stick{box-shadow:0 0 0 1px #090504,0 0 0 " + (1 + (j.knobRingPx || 1.6)) + "px " + (j.knobRing || "rgba(224,128,52,.9)") + "," + (j.heldGlow || "0 0 14px rgba(255,140,50,.65)") + ",0 3px 7px rgba(0,0,0,.7),inset 0 1px 2px rgba(255,210,160,.35),inset 0 -5px 9px rgba(0,0,0,.6) !important}",
      H + "#joystick.hs-on #stick::after{opacity:" + (j.coreHeld == null ? 1 : j.coreHeld) + "}"
    ].join("\n");
  }
  var joyBound = false;
  function bindJoy() { // a thumb on the plate lights the knob core (class only; never touches the stick's own left / top)
    if (joyBound || !root.document) return; joyBound = true;
    document.addEventListener("pointerdown", function (e) { var t = e.target; if (t && t.closest) { var j = t.closest("#joystick"); if (j) j.classList.add("hs-on"); } }, true);
    var up = function () { var j = document.getElementById("joystick"); if (j) j.classList.remove("hs-on"); };
    document.addEventListener("pointerup", up, true); document.addEventListener("pointercancel", up, true);
  }

  // ---- attack markers: painted ember-and-ash telegraphs (drawn in the engine's ground space: ab-hudskin hooks co() in index.html) ----
  var mk = { tex: null, pat: null, seeds: typeof WeakMap !== "undefined" ? new WeakMap() : null };
  function MC() { var c = cfg(); return st.on && c && c.markers && c.markers.enabled !== false ? c.markers : null; }
  function markersOn() { return !!MC(); }
  function rgbOf(col) {
    if (!col || typeof col !== "string") return null;
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(col);
    if (m) { var h = m[1]; if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; return parseInt(h.slice(0, 2), 16) + "," + parseInt(h.slice(2, 4), 16) + "," + parseInt(h.slice(4, 6), 16); }
    m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(col);
    return m ? m[1] + "," + m[2] + "," + m[3] : null;
  }
  function makeTex(M) {
    var T = M.texture || {}, n = T.size || 128, cv = document.createElement("canvas"); cv.width = cv.height = n;
    var x = cv.getContext("2d"), seed = T.seed || 11;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    var cols = ["255,150,60", "255,196,120", "206,194,178", "206,194,178", "60,24,10", "16,7,3"];
    function wrap(fn, gx, gy, r) { for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) { var ax = gx + dx * n, ay = gy + dy * n; if (ax < -r || ay < -r || ax > n + r || ay > n + r) continue; fn(ax, ay); } }
    for (var i = 0; i < (T.strokes || 46); i++) { // soft brush marks
      var gx = rnd() * n, gy = rnd() * n, len = 10 + rnd() * 34, ang = rnd() * 6.28, w = 2 + rnd() * 6, c = cols[(rnd() * cols.length) | 0], a = 0.05 + rnd() * 0.1;
      wrap(function (ax, ay) { x.save(); x.translate(ax, ay); x.rotate(ang); x.lineCap = "round"; x.lineWidth = w; x.strokeStyle = "rgba(" + c + "," + a.toFixed(3) + ")"; x.beginPath(); x.moveTo(-len / 2, 0); x.lineTo(len / 2, 0); x.stroke(); x.restore(); }, gx, gy, len);
    }
    for (var j = 0; j < (T.blobs || 300); j++) { // specks
      var px = rnd() * n, py = rnd() * n, r = 0.6 + rnd() * rnd() * 5, cc = cols[(rnd() * cols.length) | 0], al = 0.1 + rnd() * 0.3;
      wrap(function (ax, ay) { var g = x.createRadialGradient(ax, ay, 0, ax, ay, r); g.addColorStop(0, "rgba(" + cc + "," + al.toFixed(3) + ")"); g.addColorStop(1, "rgba(" + cc + ",0)"); x.fillStyle = g; x.fillRect(ax - r, ay - r, r * 2, r * 2); }, px, py, r);
    }
    return cv;
  }
  function seedOf(t) {
    var w = mk.seeds, s = w && w.get(t);
    if (!s) { s = { a: Math.random() * 6.28, b: Math.random() * 6.28, r: [] }; for (var i = 0; i < 16; i++) s.r.push(Math.random()); if (w) w.set(t, s); }
    return s;
  }
  function trace(ctx, t, R, k, sd, time, wob) {
    var i, N;
    ctx.beginPath();
    if (t.type === "circle") {
      N = 48;
      for (i = 0; i < N; i++) {
        var a = i / N * 6.2832, rr = R * k * (1 + wob * (0.6 * Math.sin(3 * a + sd.a + time * 0.25) + 0.4 * Math.sin(7 * a + sd.b - time * 0.4)));
        if (i) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
    } else if (t.type === "cone") {
      var h = (t.cone || 0.8) / 2; N = 22; ctx.moveTo(0, 0);
      for (i = 0; i <= N; i++) {
        var b = -h + 2 * h * i / N, r2 = R * k * (1 + wob * (0.6 * Math.sin(9 * b + sd.a + time * 0.25) + 0.4 * Math.sin(21 * b + sd.b - time * 0.4)));
        ctx.lineTo(Math.cos(b) * r2, Math.sin(b) * r2);
      }
      ctx.closePath();
    } else {
      var L = R * k, w2 = (t.width || 1) * (t._hsS || 1) / 2; N = 12;
      for (i = 0; i <= N; i++) { var u = i / N, yy = -w2 * (1 + wob * 2 * Math.sin(u * 9 + sd.a + time * 0.3)); if (i) ctx.lineTo(L * u, yy); else ctx.moveTo(0, yy); }
      for (i = N; i >= 0; i--) { var u2 = i / N, y2 = w2 * (1 + wob * 2 * Math.sin(u2 * 9 + sd.b - time * 0.3)); ctx.lineTo(L * u2, y2); }
      ctx.closePath();
    }
  }
  var ptMat = null;
  function marker(ctx, t, G, s, time) {
    var M = MC(); if (!M || !t || (t.type !== "circle" && t.type !== "cone" && t.type !== "line")) return false;
    var o = G(t.x, t.y), prog = t.max ? Math.max(0, Math.min(1, 1 - t.t / t.max)) : 0.5, P = M.palette || {}, sd = seedOf(t);
    var hue = rgbOf(t.color) || ((t.src && (t.src.rank === "elite" || t.src.rank === "champion")) ? P.elite : P.ember) || "255,138,50";
    var hot = P.hot || "255,206,140", ash = P.ash || "206,194,178", soot = P.soot || "16,7,3", wob = M.wobble == null ? 0.028 : M.wobble;
    var R = t.type === "circle" ? (t.radius || 1.5) * s : t.type === "cone" ? (t.range || 5) * s : (t.len || 4) * s;
    var LW = (t.width || 1) * s / 2;
    t._hsS = s;
    ctx.save();
    ctx.translate(o.x, o.y);
    if (t.type !== "circle") ctx.rotate(t.angle || 0);
    // 1) see-through ember wash
    var g, fa = M.fillAlpha == null ? 0.12 : M.fillAlpha;
    if (t.type === "line") { g = ctx.createLinearGradient(0, 0, R, 0); g.addColorStop(0, "rgba(" + hue + "," + (fa * 0.35).toFixed(3) + ")"); g.addColorStop(1, "rgba(" + hue + "," + fa.toFixed(3) + ")"); }
    else { g = ctx.createRadialGradient(0, 0, 0, 0, 0, R); g.addColorStop(0, "rgba(" + hue + "," + (fa * 0.25).toFixed(3) + ")"); g.addColorStop(0.6, "rgba(" + hue + "," + (fa * 0.55).toFixed(3) + ")"); g.addColorStop(1, "rgba(" + hue + "," + fa.toFixed(3) + ")"); }
    trace(ctx, t, R, 1, sd, time, wob); ctx.fillStyle = g; ctx.fill();
    // 2) the windup: a warmer wash grows out from the source (cone / line) or from the middle (circle)
    var ga = (M.growAlpha == null ? 0.26 : M.growAlpha) * (0.55 + 0.45 * prog), kk = Math.max(0.04, prog);
    if (t.type === "line") { g = ctx.createLinearGradient(0, 0, R * kk, 0); g.addColorStop(0, "rgba(" + hue + "," + (ga * 0.4).toFixed(3) + ")"); g.addColorStop(1, "rgba(" + hue + "," + ga.toFixed(3) + ")"); }
    else { g = ctx.createRadialGradient(0, 0, 0, 0, 0, R * kk); g.addColorStop(0, "rgba(" + hue + "," + (ga * 0.2).toFixed(3) + ")"); g.addColorStop(0.7, "rgba(" + hue + "," + (ga * 0.6).toFixed(3) + ")"); g.addColorStop(1, "rgba(" + hue + "," + ga.toFixed(3) + ")"); }
    trace(ctx, t, R, kk, sd, time, wob); ctx.fillStyle = g; ctx.fill();
    // 3) painted grain over the whole area
    if (!mk.tex) { mk.tex = makeTex(M); }
    if (!mk.pat) { try { mk.pat = ctx.createPattern(mk.tex, "repeat"); } catch (e) { mk.pat = null; } }
    if (mk.pat) { ctx.globalAlpha = (M.texAlpha == null ? 0.5 : M.texAlpha) * (0.6 + 0.4 * prog); trace(ctx, t, R, 1, sd, time, wob); ctx.fillStyle = mk.pat; ctx.fill(); ctx.globalAlpha = 1; }
    // a soft ember glow just inside the edge (clipped to the shape)
    ctx.save(); trace(ctx, t, R, 1, sd, time, wob); ctx.clip();
    ctx.lineWidth = M.rimPx || 12; ctx.strokeStyle = "rgba(" + hue + "," + ((M.rimAlpha == null ? 0.14 : M.rimAlpha) * (0.6 + 0.4 * prog)).toFixed(3) + ")"; ctx.lineJoin = "round"; ctx.stroke();
    ctx.restore();
    // 4) rim: ash trail, soot underline, thin ember line (brighter as the hit gets close; a pulse in the last stretch)
    var pulse = prog > (M.pulseFrom == null ? 0.7 : M.pulseFrom) ? 0.12 * Math.sin(time * 6.2832 * (M.pulseHz || 3.2)) : 0;
    var oa = Math.max(0, Math.min(1, (M.outlineAlpha == null ? 0.5 : M.outlineAlpha) + ((M.outlineAlphaEnd == null ? 0.9 : M.outlineAlphaEnd) - (M.outlineAlpha == null ? 0.5 : M.outlineAlpha)) * prog + pulse));
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    trace(ctx, t, R, 1, sd, time, wob);
    ctx.setLineDash([2, 5]); ctx.lineDashOffset = -time * 3; ctx.lineWidth = M.ashPx || 3.2; ctx.strokeStyle = "rgba(" + ash + "," + (M.ashAlpha == null ? 0.2 : M.ashAlpha) + ")"; ctx.stroke(); ctx.setLineDash([]);
    ctx.lineWidth = M.darkPx || 2.6; ctx.strokeStyle = "rgba(" + soot + "," + (M.darkAlpha == null ? 0.3 : M.darkAlpha) + ")"; ctx.stroke();
    ctx.lineWidth = M.outlinePx || 1.3; ctx.strokeStyle = "rgba(" + hue + "," + oa.toFixed(3) + ")"; ctx.stroke();
    // 5) leading edge of the windup
    var fe = M.frontAlpha == null ? 0.45 : M.frontAlpha;
    ctx.strokeStyle = "rgba(" + hot + "," + (fe * (0.5 + 0.5 * prog)).toFixed(3) + ")"; ctx.lineWidth = Math.max(0.8, (M.outlinePx || 1.3) * 0.8);
    ctx.beginPath();
    if (t.type === "circle") ctx.arc(0, 0, R * Math.max(0.12, prog), 0, 6.2832);
    else if (t.type === "cone") ctx.arc(0, 0, R * Math.max(0.05, prog), -(t.cone || 0.8) / 2, (t.cone || 0.8) / 2);
    else { ctx.moveTo(R * Math.max(0.03, prog), -LW); ctx.lineTo(R * Math.max(0.03, prog), LW); }
    ctx.stroke();
    if (t.type === "line") { // a thin chevron at the far end instead of the old solid arrowhead
      ctx.strokeStyle = "rgba(" + hue + "," + (oa * 0.8).toFixed(3) + ")"; ctx.lineWidth = M.outlinePx || 1.3;
      ctx.beginPath(); ctx.moveTo(R - 0.5 * s, -LW - 0.2 * s); ctx.lineTo(R + 0.28 * s, 0); ctx.lineTo(R - 0.5 * s, LW + 0.2 * s); ctx.stroke();
    }
    // 6) a few embers drifting up off the ground
    var MO = M.motes || {};
    if ((MO.count || 0) > 0) {
      var m = ctx.getTransform(), det = m.a * m.d - m.b * m.c;
      if (Math.abs(det) > 1e-6) {
        var ux = m.c / det, uy = -m.a / det, lift = MO.lift || 16, rr = sd.r;
        ctx.fillStyle = "rgb(" + hot + ")";
        for (var i = 0; i < MO.count; i++) {
          var ph = ((time * (MO.hz || 0.55) + rr[i % 16] * 3.7 + i * 0.31) % 1 + 1) % 1, a1 = rr[(i * 3 + 1) % 16], a2 = rr[(i * 5 + 2) % 16], x0, y0;
          if (t.type === "circle") { var ra = Math.sqrt(a1) * R * 0.92, an = a2 * 6.2832; x0 = Math.cos(an) * ra; y0 = Math.sin(an) * ra; }
          else if (t.type === "cone") { var rb = Math.sqrt(a1) * R * 0.95, an2 = (a2 - 0.5) * (t.cone || 0.8) * 0.92; x0 = Math.cos(an2) * rb; y0 = Math.sin(an2) * rb; }
          else { x0 = a1 * R * 0.97; y0 = (a2 - 0.5) * LW * 1.8; }
          ctx.globalAlpha = Math.sin(ph * 3.1416) * (MO.alpha == null ? 0.8 : MO.alpha) * (0.35 + 0.65 * prog);
          ctx.beginPath(); ctx.arc(x0 + ux * lift * ph, y0 + uy * lift * ph, MO.px || 1.15, 0, 6.2832); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }
    if (t.explode) { // exploder pulse (kept): a thin hot ring
      var pu = 0.5 + 0.5 * Math.sin(time * 18); ctx.globalAlpha = 0.3 + 0.4 * pu; ctx.strokeStyle = "rgba(" + hot + ",1)"; ctx.lineWidth = M.outlinePx || 1.3;
      ctx.beginPath(); ctx.arc(0, 0, (t.radius || 1.7) * s * (0.5 + 0.45 * pu), 0, 6.2832); ctx.stroke();
    }
    ctx.restore();
    return true;
  }

  var SECTIONS = [["skill", skillCss], ["pools", poolCss], ["joystick", joyCss]];
  function buildCss(c) {
    var out = [];
    for (var i = 0; i < SECTIONS.length; i++) { try { out.push(SECTIONS[i][1](c)); } catch (e) { if (root.console) console.warn("ABHudSkin " + SECTIONS[i][0], e); } }
    return out.join("\n");
  }
  // v91u: load the painted Dodge art; only when it loads does the Dodge button switch from the glyph to the art (class hs-dodge-art on <html>).
  function dodgeArt(c) {
    var d = (c || {}).dodge || {}, src = d.art;
    try { var q = /(?:^|[?&])dodgeart=([\w-]+)(?:&|$)/.exec(location.search || ""); if (q) src = "assets/skills/" + q[1] + ".webp"; } catch (e) {} // style test only: ?dodgeart=dodge_a picks assets/skills/dodge_a.webp
    if (!src || !root.Image) return;
    var im = new root.Image();
    im.onload = function () { if (im.naturalWidth > 0) { document.documentElement.style.setProperty("--hs-dodge-art", "url(\"" + src.replace(/"/g, "") + "\")"); document.documentElement.classList.add("hs-dodge-art"); st.dodgeArt = src; } };
    im.onerror = function () { st.dodgeArt = "failed"; };
    im.src = src;
  }
  function start() {
    if (st.on || !root.document || off()) return;
    var c = cfg(); dodgeArt(c); // v92d: was dodgeArt(c) BEFORE var c = cfg(), so c was undefined and dodge.art never loaded (only ?dodgeart= worked)
    st.grain = makeGrain(c.grain || {});
    var s = document.createElement("style"); s.id = "ab-hudskin-css"; s.textContent = buildCss(c); document.head.appendChild(s);
    if (st.grain) document.documentElement.style.setProperty("--hs-grain", st.grain);
    bindJoy(); document.documentElement.classList.add("hs"); st.on = true; st.css = s.textContent.length;
  }
  function boot() { start(); }
  root.ABHudSkin = { on: function () { return st.on; }, marker: marker, markersOn: markersOn, cfg: cfg, off: off, stats: st };
  if (root.ASHBOUND_DATA_READY) root.ASHBOUND_DATA_READY.then(boot, boot); else if (root.addEventListener) root.addEventListener("load", boot);
})(typeof window !== "undefined" ? window : this);
