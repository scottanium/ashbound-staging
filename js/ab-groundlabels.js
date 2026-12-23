/* v87c (Scott pt830u): D2/PoE-style ground labels. Data: data/pickup.json "groundLabels".
   index.html _d() hands each wanted label to add() instead of drawing it under the scenery; flush() runs once per frame after
   ABZoneGfx.post (trees, walls, buildings, canopies, lighting) and draws every label on top: dark plate, rarity-coloured text with a
   thin outline, a type glyph, Unique/Set double trim (ABRarityGlow.groundLabel), never overlapping (piles become columns, best on top,
   with leader lines back to the drop). Each plate (plus half the gap around it) is that item's tap box (ABPickup.label(..., true));
   boxes never overlap, so a tap on a label picks exactly that item. The beam and glow stay on the item (drawn in _d as before).
   Hidden drops (ABGround / Loot Filter) never reach add(). v87d: only drops on screen and near the hero are labelled (inRange, data range). LOW cost: text widths cached, layout cached while the pile does not change. */
(function (root) {
  "use strict";
  var stats = { order: "", frames: 0, labels: 0, layoutMs: 0, cacheHits: 0, leaders: 0 };
  var list = [], last = null, wcache = new Map(), lay = { key: "", rel: null }, frameN = 0, prevPos = {}, chip = null, dropped = 0, mctx = null, insAt = -1e9, ins = { left: 0, right: 0, top: 0, bottom: 0 }, avoid = [];
  function D() { return root.ASHBOUND_DATA || {}; }
  function rawCfg() { var p = D().pickup; return (p && p.groundLabels) || null; }
  function cfg() {
    var c = rawCfg(); if (!c) return null;
    var o = {}, k; for (k in c) o[k] = c[k];
    /* v93g (Scott Dec 15): quieter painted ground names. look.enabled merges look overrides (font, sizes, gaps) over the base values;
       look.enabled:false restores the v93e boxed labels. Data: pickup.json groundLabels.look */
    var LK = c.look;
    if (LK && LK.enabled !== false && LK.over) { for (k in LK.over) o[k] = LK.over[k]; }
    var extra = ["#bossbar", "#ab-hunger", "#ab-durwarn", "#ab-arena-hud", "#toasts"];
    function add(list, sel) { if (list.indexOf(sel) < 0) list.push(sel); }
    o.cover = (c.cover || []).slice(); o.avoid = (c.avoid || []).slice();
    extra.forEach(function (s) { add(o.cover, s); add(o.avoid, s); });
    var CH = (D().ui || {}).combatHud, L = CH && CH.labels;
    if (CH && CH.enabled !== false && L && root.document && document.body && document.body.classList.contains("boss-up")) {
      if (L.bossMaxLabels != null) o.maxLabels = L.bossMaxLabels;
      if (L.bossFontPx != null) o.fontPx = L.bossFontPx;
    }
    return o;
  }
  function on() { var c = cfg(); return !!(c && c.enabled !== false); }
  function st() { return root.ASHBOUND && ASHBOUND.state; }
  function num(v, d) { return v == null || isNaN(+v) ? d : +v; }
  function kindOf(it) {
    if (!it) return "armor";
    var r = it.rarity;
    if (r === "gold") return "gold";
    if (r === "potion") return "potion";
    if (r === "rune") return "rune";
    if (r === "gem" || r === "lens" || r === "mat") return "gem";
    if (r === "book") return "book";
    if (it.charm || r === "charm") return "charm";
    if (it.slot === "ring" || it.slot === "amulet") return "jewelry";
    if (it.slot === "weapon") return "weapon";
    return "armor";
  }
  function prio(it) {
    if (!it) return 0;
    if (it.rarity === "gold") return -2;
    var o = ((D().pickup || {}).labels || {}).rankOrder || ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"];
    var i = o.indexOf(it.tier || it.rarity); if (i < 0) i = o.indexOf(it.rarity); if (i < 0) i = 1;
    if (it.uniqueId || it.rarity === "unique" || it.setId || it.rarity === "set" || it.runeword || it.riftOnly) i = o.length + (it.uniqueId || it.rarity === "unique" ? 1 : 0);
    var kp = (cfg() || {}).kindPrio || {}, kk = kindOf(it);
    if (kp[kk] != null && !(it.uniqueId || it.setId || it.runeword)) i = +kp[kk];
    else if (it.rarity === "potion" || it.rarity === "gem" || it.rarity === "mat") i = Math.min(i, 0.5);
    return i;
  }
  function begin() { list.length = 0; stats.culled = 0; }
  /* v87d (Scott t838u: 'gear from across the map is popping up over me'): a drop gets a label only when its anchor is inside the
     visible view (plus range.marginPx) AND it is within range.maxTiles of the hero (world distance). Anything else is never added,
     so it is never clamped to a screen edge, never takes a label slot and never counts in the '+N more' chip. */
  function inRange(t, x, y, W, H) {
    var R = (cfg() || {}).range || {}; if (R.enabled === false) return true;
    var m = num(R.marginPx, 16), s = st(), v = s && s.view;
    if (W == null && v && v.w) { W = v.w; H = v.h; }
    if (!isFinite(x) || !isFinite(y)) return false;
    if (W != null && (x < -m || x > W + m || y < -m || y > H + m)) return false;
    var p = s && s.player;
    if (p && t && isFinite(t.x) && isFinite(t.y) && Math.hypot(t.x - p.x, t.y - p.y) > num(R.maxTiles, 12)) return false;
    return true;
  }
  /* v87d (Scott: a mythical unique 'U Emberstride' read as a white item): Unique / Set / Mythical labels get their own dark plate,
     saturated text, a thick glowing pulsing border and a ground beam. Data: groundLabels.special. Returns the kinds key or null. */
  function special(it) {
    var S = (cfg() || {}).special; if (!it || !S || S.enabled === false) return null;
    var K = S.kinds || {}, myth = (it.tier || it.rarity) === "mythical" || it.rarity === "mythical";
    if (K.classWeapon && root.ABClassLook && ABClassLook.isCW(it)) return "classWeapon"; /* v89f: class weapons have their own kind */
    var uq = !!(it.uniqueId || it.rarity === "unique" || it.ashen || (root.ABCraft && ABCraft.isUnique && ABCraft.isUnique(it)));
    var se = !uq && !!(it.setId || it.rarity === "set" || (root.ABCraft && ABCraft.isSet && ABCraft.isSet(it)));
    var k = uq ? (myth && K.mythicalUnique ? "mythicalUnique" : "unique") : se ? "set" : myth ? "mythical" : null;
    return k && K[k] ? k : null;
  }
  function lowFx() { var C = root.ASHBOUND_CONFIG || {}; return !!C.LOW_FX; }
  function look() { var c = cfg(), L = c && c.look; return L && L.enabled !== false ? L : null; }
  /* v93g: which labels keep a frame: uniques (incl. mythical uniques and class weapons). Sets and everything else: text only. */
  function framed(e) { var L = look(); if (!L) return null; var F = L.framed || ["unique", "mythicalUnique", "classWeapon"]; return e.sp && F.indexOf(e.sp) >= 0 ? e.sp : false; }
  function isUq(it) { return !!(it && (it.uniqueId || it.rarity === "unique" || it.ashen || (root.ABCraft && ABCraft.isUnique && ABCraft.isUnique(it)))); }
  /* beam height / alpha multipliers for the default drop beam drawn in index.html _d (1 = v93e) */
  function beamScale(it, big) { var L = look(), B = L && L.beam; if (!B) return 1; var u = isUq(it); return num(u ? B.uniqueHeightMul : B.heightMul, 1); }
  function beamAlpha(it, big) { var L = look(), B = L && L.beam; if (!B) return 1; var u = isUq(it); return num(u ? B.uniqueAlphaMul : B.alphaMul, 1); }
  var fontsAsked = {};
  function wantFont(f) { /* make sure the painted UI font is loaded before measuring, then re-measure */
    try { if (!root.document || !document.fonts || !f) return; var fam = (/"([^"]+)"/.exec(f) || [])[1]; if (!fam || fontsAsked[fam]) return; fontsAsked[fam] = 1;
      if (document.fonts.check && !document.fonts.check('600 12px "' + fam + '"')) document.fonts.load('600 12px "' + fam + '"').then(function () { wcache.clear(); lay.key = ""; }).catch(function () {}); } catch (e) {}
  }
  /* from _d: loot t, item it, anchor (x,y) in CSS px, tile n, o = {fill, nm, big, out, alpha} */
  function add(t, it, x, y, n, o) {
    if (!on() || !t || !it) return false;
    if (!inRange(t, x, y)) { stats.culled = (stats.culled || 0) + 1; return true; }
    var c = cfg(); if (list.length >= num(c.maxCollect, 120)) return true;
    list.push({ t: t, it: it, ax: x, ay: y, fill: o.fill, text: String(o.nm == null ? it.name || "" : o.nm), big: !!o.big, out: o.out, alpha: o.alpha == null ? 1 : o.alpha });
    return true;
  }
  function goldOn() { var c = cfg(); return !!(on() && c.gold && c.gold.show); }
  function insets() {
    var t = Date.now(); if (t - insAt < (anchoredOn() ? num((cfg().anchored || {}).avoidRefreshMs, 0) : 1000)) return ins; /* v91m: anchored re-reads the controls every layout (0 ms), because the tutorial card / quest track move and a 150 ms stale rect left plates under them */ insAt = t; /* v91m: the anchored layout re-reads the controls sooner, so a plate is not left under the Pick up button for up to 1 s after it appears */
    try { var s = root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets(); if (s) ins = { left: +s.left || 0, right: +s.right || 0, top: +s.top || 0, bottom: +s.bottom || 0 }; } catch (e) {}
    /* on-screen controls a tap cannot reach through (the game ignores canvas taps within their pad): labels are kept off them */
    avoid = [];
    try {
      var c = cfg() || {}, sel = c.avoid || [], pad = num(c.avoidPadPx, 14), cv = root.document && document.getElementById("view");
      var cr = cv && cv.getBoundingClientRect ? cv.getBoundingClientRect() : { left: 0, top: 0 };
      var add = function (list, pad) {
        var els = []; for (var i0 = 0; i0 < list.length; i0++) els.push.apply(els, document.querySelectorAll(list[i0]));
        for (var i = 0; i < els.length; i++) { var el = els[i]; if (!el || !el.offsetParent) continue; var st = getComputedStyle(el); if (st.visibility === "hidden" || +st.opacity === 0) continue;
          var r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
          avoid.push({ x: r.left - cr.left - pad, y: r.top - cr.top - pad, w: r.width + pad * 2, h: r.height + pad * 2, id: el.id }); }
      };
      add(sel, pad); add(c.cover || [], num(c.coverPadPx, 3));
    } catch (e) {}
    return ins;
  }
  function fontPx(e) {
    var c = cfg(), L = look(), s = st(), large = s && s.settings && s.settings.textSize === "large";
    var rk = e && e.it ? (e.it.rarity === "gold" ? "gold" : (e.it.tier || e.it.rarity)) : null;
    var basePx = e.big ? num(c.bigPx, 16) : (L && L.rarityPx && rk && L.rarityPx[rk] != null ? num(L.rarityPx[rk], num(c.fontPx, 13)) : num(c.fontPx, 13));
    return Math.round(basePx * (large ? num(c.largeTextMul, 1.2) : 1));
  }
  function fontOf(px) { return String(cfg().font || '600 {px}px "Avenir Next", "Segoe UI", sans-serif').split("{px}").join(px); }
  function measure(ctx, text, px) {
    var k = px + "|" + fontOf(px) + "|" + text, w = wcache.get(k); if (w != null) return w;
    if (wcache.size > 600) wcache.clear();
    ctx.font = fontOf(px); var c = cfg(), maxW = num(c.maxTextW, 170), t = text;
    w = ctx.measureText(t).width;
    if (w > maxW) { while (t.length > 2 && ctx.measureText(t + "\u2026").width > maxW) t = t.slice(0, -1); t += "\u2026"; w = ctx.measureText(t).width; }
    w = { w: w, t: t }; wcache.set(k, w); return w;
  }
  /* grid offsets in rings around (0,0), nearest first (above before below), built once per ring count */
  var grids = {};
  function grid(R) {
    if (grids[R]) return grids[R];
    var out = [], s, i, j;
    for (s = 1; s <= R; s++) { var ring = []; for (i = -s; i <= s; i++) for (j = -s; j <= s; j++) if (Math.max(Math.abs(i), Math.abs(j)) === s) ring.push([i, j]);
      ring.sort(function (a, b) { return (Math.hypot(a[0] * 2, a[1] * 1.3) - Math.hypot(b[0] * 2, b[1] * 1.3)) || (a[1] - b[1]); }); out.push.apply(out, ring); }
    return (grids[R] = out);
  }
  function chipW(t, px) { if (!mctx) return t.length * px * 0.55; mctx.font = fontOf(px); return mctx.measureText(t).width; }
  function inter(a, b, g) { return a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g; }

  /* v91m (Scott Dec 9: plates drift off their drops into a column, one ~110 px from its item): every plate is laid out on its OWN drop.
     Best label first; each one takes the first free spot (no overlap, off the HUD, on screen) within anchored.maxDriftPx of its default spot
     straight above its drop (a step up, a half-plate to the side, a stagger) and never further. A drop that finds no such spot stays unlabelled
     (its icon stays tappable) and counts in the "+N more" chip. Data: pickup.json groundLabels.anchored; enabled:false brings the v91k columns back. */
  function anchoredOn() { var c = cfg(); return !!(c && c.anchored && c.anchored.enabled !== false); }
  var anchorOffs = {};
  function anchorOffsets(A) { // [dx, dy] steps inside the drift circle, nearest first (up before sideways at the same distance)
    var key = [A.maxDriftPx, A.maxSidePx, A.maxUpPx, A.downPx, A.stepX, A.stepY].join("|"); if (anchorOffs[key]) return anchorOffs[key];
    var R = num(A.maxDriftPx, 64), sx = num(A.stepX, 14), sy = num(A.stepY, 7), out = [], dx, dy;
    /* v91m: sideways drift is capped on its own (maxSidePx) so a plate never slides off to the side; downward steps (downPx) let plates stack
       under a pile when the space above is taken by the quest banner / tutorial card */
    var side = Math.min(R, num(A.maxSidePx, R)), up = Math.min(R, num(A.maxUpPx, R)), dn = num(A.downPx, 0), k;
    var DX = [0]; for (dx = sx; dx <= side + 0.01; dx += sx) { DX.push(dx); if (dx < side - 0.01) DX.push(-dx); } if (side > 0 && DX.indexOf(side) < 0) { DX.push(side); DX.push(-side); } /* always include dx 0 (the default spot) */
    for (dy = 0; dy >= -up - 0.01; dy -= sy) for (k = 0; k < DX.length; k++) out.push([DX[k], dy]);
    if (up > 0 && out.every(function (o) { return o[1] !== -up; })) for (k = 0; k < DX.length; k++) out.push([DX[k], -up]);
    for (dy = sy; dy <= dn + 0.01; dy += sy) for (k = 0; k < DX.length; k++) out.push([DX[k], dy]);
    if (dn > 0 && dn % sy !== 0) for (k = 0; k < DX.length; k++) out.push([DX[k], dn]);
    out.sort(function (a, b) { return (Math.hypot(a[0], a[1] * 1.15) - Math.hypot(b[0], b[1] * 1.15)) || (a[1] - b[1]) || (Math.abs(a[0]) - Math.abs(b[0])); });
    return (anchorOffs[key] = out);
  }
  function layoutAnchored(E, W, H) {
    var c = cfg(), A = c.anchored || {}, gap = num(c.gap, 4), offY = num(c.offsetY, 20), I = insets(), edge = num(c.edgePx, 4);
    var L = I.left + edge, Rr = W - I.right - edge, T = I.top + num(c.topPx, 4), B = H - I.bottom - edge;
    var maxDrift = num(A.maxDriftPx, 64), slack = num(A.edgeSlackPx, 24),
        sideMax = Math.min(maxDrift, num(A.maxSidePx, maxDrift)), upMax = Math.min(maxDrift, num(A.maxUpPx, maxDrift)), downMax = num(A.downPx, 0);
    function inDrift(b, d) { var dx = b.x - d.x, dy = b.y - d.y; return Math.abs(dx) <= sideMax + slack && dy >= -(upMax + slack) && dy <= downMax + slack && (downMax > 0 || Math.hypot(dx, dy) <= maxDrift + slack); }
    var plateClear = num(A.plateClearPx, 6);
    function clearOfDrops(b, own) {
      if (A.avoidOtherDrops === false) return true;
      if (Math.abs(b.x - own.def.x) < 0.5 && Math.abs(b.y - own.def.y) < 0.5) return true;
      for (var q2 = 0; q2 < order.length; q2++) { var o2 = order[q2]; if (o2 === own) continue;
        if (Math.abs(o2.ax - own.ax) < 0.01 && Math.abs(o2.ay - own.ay) < 0.01) continue;
        if (b.x < o2.ax + plateClear && o2.ax - plateClear < b.x + b.w && b.y < o2.ay + plateClear && o2.ay - plateClear < b.y + b.h) return false; }
      return true;
    }
    var placed = avoid.slice(), clampedAny = false, colId = 1, i, j, e;
    var offs = anchorOffsets(A), order = E.slice().sort(function (a, b) { return b.p - a.p || a.d - b.d; });
    function clampBox(b) { return { x: Math.max(L, Math.min(Rr - b.w, b.x)), y: Math.max(T, Math.min(B - b.h, b.y)), w: b.w, h: b.h }; }
    function free(b) { for (var q = 0; q < placed.length; q++) if (inter(b, placed[q], gap)) return false; return true; }
    for (i = 0; i < order.length; i++) { e = order[i]; e.skip = true; e.x = e.y = undefined; e.def = { x: e.ax - e.w / 2, y: e.ay - offY - e.h, w: e.w, h: e.h }; }
    /* best first, always: every plate is laid out fresh (best label first), so a label shown last frame can never keep a spot that a better
       label needs (the old sticky-first pass let lesser plates block a Unique whose default spot sat under the Pick up button) */
    var rest = order;
    for (i = 0; i < rest.length; i++) {
      e = rest[i]; var d0 = e.def, got = null, s;
      for (s = 0; s < offs.length && !got; s++) {
        var raw = { x: d0.x + offs[s][0], y: d0.y + offs[s][1], w: e.w, h: e.h }, cb = clampBox(raw);
        if (!inDrift(cb, d0)) continue;
        if (free(cb) && clearOfDrops(cb, e)) { got = cb; if (Math.abs(cb.x - raw.x) > 0.5 || Math.abs(cb.y - raw.y) > 0.5) clampedAny = true; }
      }
      if (got) { e.x = got.x; e.y = got.y; e.skip = false; e.col = colId++; e.box = got; got.own = e; placed.push(got); }
    }
    /* stability: a plate shown last frame goes back to its previous spot (relative to its drop) when that spot is free, in range and clear of other drops */
    if (A.sticky !== false) for (i = 0; i < order.length; i++) {
      e = order[i]; var pv1 = prevPos[e.uid]; if (!pv1 || e.skip) continue;
      var pb = { x: e.ax + pv1.dx, y: e.ay + pv1.dy, w: e.w, h: e.h };
      if (Math.abs(pb.x - e.x) < 0.5 && Math.abs(pb.y - e.y) < 0.5) continue;
      if (!(inDrift(pb, e.def) && pb.x >= L - 0.5 && pb.x + pb.w <= Rr + 0.5 && pb.y >= T - 0.5 && pb.y + pb.h <= B + 0.5)) continue;
      var freePrev = true;
      for (var q3 = 0; q3 < placed.length; q3++) { var pq = placed[q3]; if (pq === e.box) continue; if (inter(pb, pq, gap)) { freePrev = false; break; } }
      if (freePrev && clearOfDrops(pb, e)) { var ix = placed.indexOf(e.box); if (ix >= 0) placed[ix] = pb; pb.own = e; e.box = pb; e.x = pb.x; e.y = pb.y; }
    }
    /* "+N more" chip: near the drops that stayed unlabelled, in any free gap close by */
    chip = null; var off = order.filter(function (q) { return q.skip; }), extra = off.length + dropped;
    if (extra > 0 && c.more && c.more.show !== false) {
      var mx = 0, my = 1e9, base = off.length ? off : order; base.forEach(function (q) { mx += q.ax; my = Math.min(my, q.ay); }); mx /= base.length;
      var txt = String(c.more.text || "+{n} more").split("{n}").join(extra), px = num(c.more.px, 12), ch = { chip: true, text: txt, px: px, w: Math.ceil(chipW(txt, px) + num(c.padX, 6) * 2), h: Math.max(18, px + 8) };
      var cx0 = mx - ch.w / 2, cy0 = my + 6, ring = grid(num(A.chipRings, 6)), got2 = null;
      for (j = -1; j < ring.length && !got2; j++) {
        var rb = clampBox({ x: cx0 + (j < 0 ? 0 : ring[j][0] * 18), y: cy0 + (j < 0 ? 0 : ring[j][1] * 12), w: ch.w, h: ch.h }); if (free(rb)) got2 = rb;
      }
      if (got2) { ch.x = got2.x; ch.y = got2.y; ch.ax = mx; ch.ay = my; chip = ch; }
    }
    return clampedAny;
  }
  /* place labels: clusters of colliding labels become columns (best first = top), clusters then pushed apart */
  function layout(E, W, H, fill) {
    var c = cfg(), gap = num(c.gap, 4), offY = num(c.offsetY, 20), I = insets(), edge = num(c.edgePx, 4);
    var L = I.left + edge, Rr = W - I.right - edge, T = I.top + num(c.topPx, 4), B = H - I.bottom - edge, maxRows = num(c.maxRows, 8);
    var i, j, placed = avoid.slice(), colId = 1, clampedAny = false, pk, RG = c.range || {}, maxShift = RG.enabled === false ? 0 : num(RG.maxShiftPx, 0);
    for (pk in prevPos) colId = Math.max(colId, (prevPos[pk].col || 0) + 1);
    /* sticky: a label shown last frame keeps its spot (relative to its drop) while that spot is still free and on screen,
       so picking one item out of a pile does not reshuffle the rest; only new labels are laid out around them */
    var R0 = [];
    if (c.sticky !== false) E.slice().sort(function (a, b) { return b.p - a.p || a.d - b.d; }).forEach(function (e) {
      var pv = prevPos[e.uid];
      if (pv) { var bx = { x: e.ax + pv.dx, y: e.ay + pv.dy, w: e.w, h: e.h };
        if (bx.x >= L - 0.5 && bx.x + bx.w <= Rr + 0.5 && bx.y >= T - 0.5 && bx.y + bx.h <= B + 0.5 && !placed.some(function (r) { return inter(bx, r, gap); })) { e.x = bx.x; e.y = bx.y; e.col = pv.col; placed.push(bx); return; } }
      R0.push(e);
    }); else R0 = E.slice();
    var all = E; E = R0; var n = E.length;
    for (i = 0; i < n; i++) { var e = E[i]; e.def = { x: e.ax - e.w / 2, y: e.ay - offY - e.h, w: e.w, h: e.h }; }
    // clusters by overlap of default boxes (union-find)
    var par = []; for (i = 0; i < n; i++) par[i] = i;
    function f(a) { while (par[a] !== a) a = par[a] = par[par[a]]; return a; }
    for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) if (inter(E[i].def, E[j].def, gap)) par[f(i)] = f(j);
    var groups = {}; for (i = 0; i < n; i++) (groups[f(i)] = groups[f(i)] || []).push(E[i]);
    var cl = Object.keys(groups).map(function (k) { var g = groups[k]; g.sort(function (a, b) { return b.p - a.p || a.d - b.d; }); return g; });
    cl.sort(function (a, b) { return b[0].p - a[0].p || a[0].d - b[0].d; });
    /* a pile that cannot be placed clear of the other piles and the controls drops its lowest label and tries again */
    cl.forEach(function (g) {
      g = g.slice(); if (placeCluster(g, 0)) return;
      /* no room for the whole block: place it column by column (best column first), each column next to the last */
      var rows = Math.max(1, Math.min(maxRows, Math.floor((B - T + gap) / (g[0].h + gap))));
      var left = [];
      for (var q = 0; q < g.length; q += rows) { var part = g.slice(q, q + rows); if (!placeCluster(part, 1)) left.push.apply(left, part); }
      /* whatever did not fit in a column goes in any free gap near its drop, one label at a time (best first) */
      left.sort(function (a, b) { return b.p - a.p || a.d - b.d; });
      singles(left);
    });
    /* one label at a time, best first; after fillFails misses in a row the screen is full: the rest stay off */
    function singles(arr) { var miss = 0, mf = num(c.fillFails, 3); arr.forEach(function (e) { if (miss >= mf) { e.skip = true; return; } e.skip = !placeCluster([e], 1); miss = e.skip ? miss + 1 : 0; }); }
    function placeCluster(g, oneCol) {
      var k = g.length, pitch = 0; g.forEach(function (e) { pitch = Math.max(pitch, e.h); }); pitch += gap;
      var ax = 0, ay = 1e9; g.forEach(function (e) { ax += e.ax; ay = Math.min(ay, e.ay); }); ax /= k;
      /* rows: up to maxRows (more when the pile would not fit across the screen); the column may run below the drop (it is then clamped / leader-lined) */
      var bottom = ay - offY, rowsMax = Math.max(1, Math.floor((B - T + gap) / pitch)), wmax = 0;
      g.forEach(function (e) { wmax = Math.max(wmax, e.w); });
      var rows = Math.max(1, Math.min(oneCol ? k : maxRows, k, rowsMax)), cols = Math.ceil(k / rows);
      /* room above the drop is short: prefer more columns that stay above it, while they fit across the screen */
      var rowsAbove = Math.floor((bottom - T + gap) / pitch);
      if (!oneCol && rows > rowsAbove && rowsAbove >= 2 && Math.ceil(k / rowsAbove) * (wmax + gap) - gap <= (Rr - L) * 0.7) { rows = rowsAbove; cols = Math.ceil(k / rows); }
      while (cols > 1 && cols * (wmax + gap) - gap > Rr - L && rows < rowsMax) { rows++; cols = Math.ceil(k / rows); }
      var colsMax = Math.max(1, Math.floor((Rr - L + gap) / (wmax + gap)));
      if (cols > colsMax) { cols = colsMax; for (var q2 = cols * rows; q2 < k; q2++) g[q2].skip = true; g.length = cols * rows; k = g.length; }
      rows = Math.ceil(k / cols);
      var cw = [], ci; for (ci = 0; ci < cols; ci++) cw[ci] = 0;
      g.forEach(function (e, q) { ci = Math.floor(q / rows); cw[ci] = Math.max(cw[ci], e.w); });
      var tw = cw.reduce(function (s, v) { return s + v; }, 0) + gap * (cols - 1), th = rows * pitch - gap;
      var box = { x: ax - tw / 2, y: bottom - th, w: tw, h: th };
      function clampBox(b) { var x = Math.max(L, Math.min(Rr - b.w, b.x)), y = Math.max(T, Math.min(B - b.h, b.y)); return { x: x, y: y, w: b.w, h: b.h }; }
      var b0 = clampBox(box), best = null; if (Math.abs(b0.x - box.x) > 0.5 || Math.abs(b0.y - box.y) > 0.5) clampedAny = true;
      // push away from clusters already placed: try up, sideways, down
      var tries = [[0, 0]], s;
      /* sticky: a pile whose best label was placed last time tries that same spot first (labels do not jump about) */
      var pv = prevPos[g[0].uid];
      if (pv) tries.unshift([g[0].ax + pv.dx - (cw[0] - g[0].w) / 2 - b0.x, g[0].ay + pv.dy - b0.y]);
      /* rings of a grid around the spot, nearest first (above before below at the same ring) */
      var dx = Math.max(20, (tw + gap) / 2), dy = Math.max(12, pitch / 2), R = k === 1 ? num(c.searchRings, 8) : Math.min(5, num(c.searchRings, 8)), ii, jj;
      var G = grid(R); for (s = 0; s < G.length; s++) tries.push([G[s][0] * dx, G[s][1] * dy]);
      stats.tries = (stats.tries || 0);
      for (s = 0; s < tries.length && !best; s++) { stats.tries++;
        var cb = clampBox({ x: b0.x + tries[s][0], y: b0.y + tries[s][1], w: tw, h: th }), ok = true;
        /* v87d: a label block never lands further than range.maxShiftPx from its own drop (no names flung across the screen) */
        if (maxShift > 0) { var nx = Math.max(cb.x, Math.min(cb.x + cb.w, ax)), ny = Math.max(cb.y, Math.min(cb.y + cb.h, ay)); if (Math.hypot(nx - ax, ny - ay) > maxShift) { stats.shiftRejects = (stats.shiftRejects || 0) + 1; continue; } }
        for (j = 0; j < placed.length; j++) if (inter(cb, placed[j], gap)) { ok = false; break; }
        if (ok) best = cb;
      }
      if (!best) return false;
      placed.push(best);
      var x0 = best.x;
      for (ci = 0; ci < cols; ci++) {
        var id = colId++;
        for (var r = 0; r < rows; r++) {
          var e = g[ci * rows + r]; if (!e) break;
          e.x = x0 + (cw[ci] - e.w) / 2; e.y = best.y + r * pitch; e.col = id;
        }
        x0 += cw[ci] + gap;
      }
      return true;
    }
    /* last chance, best first: every label still left off tries any free gap near its own drop */
    E = all;
    if (fill) {
      var rest = E.filter(function (e) { return e.skip; }).concat(fill);
      rest.sort(function (a, b) { return b.p - a.p || a.d - b.d; });
      singles(rest);
      E = E.concat(fill);
    }
    /* labels left off (no room, or past maxLabels): one small "+N more" chip near them (shown only; their icons stay tappable) */
    chip = null; var off = E.filter(function (e) { return e.skip; }), extra = off.length + dropped;
    if (extra > 0 && c.more && c.more.show !== false) {
      var base = off.length ? off : E, mx = 0, my = 1e9; base.forEach(function (e) { mx += e.ax; my = Math.min(my, e.ay); }); mx /= base.length;
      var txt = String(c.more.text || "+{n} more").split("{n}").join(extra), px = num(c.more.px, 12);
      var ch = { chip: true, text: txt, px: px, w: Math.ceil(chipW(txt, px) + num(c.padX, 6) * 2), h: Math.max(18, px + 8), ax: mx, ay: my + num(c.offsetY, 20) + Math.max(18, px + 8) + gap, p: -9 };
      if (placeCluster([ch], 1)) chip = ch;
    }
    return clampedAny;
  }
  /* never leave a better label off while a worse one is shown: lay out again without the worst shown ones (at most 8 passes) */
  function layoutPrio(E, W, H) {
    if (anchoredOn()) { dropped = dropped; return layoutAnchored(E, W, H); }
    var asc = E.slice().sort(function (a, b) { return a.p - b.p || b.d - a.d; }), excl = 0, cl = false, base = dropped, pass;
    for (pass = 0; pass < 2; pass++) {
      var use = [], i;
      for (i = 0; i < asc.length; i++) { var e = asc[i]; e.skip = false; e.x = e.y = undefined; if (i < excl) e.skip = true; else use.push(e); }
      dropped = base + excl; cl = layout(use, W, H);
      var hid = use.filter(function (e) { return e.skip; }), shown = use.filter(function (e) { return !e.skip; });
      if (!hid.length || !shown.length) break;
      var shownMin = Math.min.apply(null, shown.map(function (e) { return e.p; }));
      var worse = hid.filter(function (e) { return e.p > shownMin; }).length;
      if (!worse) break;
      excl += Math.max(worse, hid.length);
    }
    if (excl || use.some(function (e) { return e.skip; })) {
      for (i = 0; i < asc.length; i++) { asc[i].skip = false; asc[i].x = asc[i].y = undefined; }
      dropped = base; cl = layout(asc.slice(excl), W, H, asc.slice(0, excl));
    }
    dropped = base;
    return cl;
  }
  function rrect(ctx, x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function glyph(ctx, k, cx, cy, g, col) {
    var h = g / 2; ctx.save(); ctx.translate(cx, cy); ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.4, g / 7); ctx.lineCap = "round"; ctx.lineJoin = "round";
    var dark = "rgba(0,0,0,.55)";
    if (k === "weapon") { ctx.beginPath(); ctx.moveTo(-h * 0.75, h * 0.75); ctx.lineTo(h * 0.8, -h * 0.8); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-h * 0.75, h * 0.05); ctx.lineTo(-h * 0.05, h * 0.75); ctx.stroke(); }
    else if (k === "armor") { ctx.beginPath(); ctx.moveTo(-h, -h * 0.6); ctx.lineTo(-h * 0.4, -h); ctx.lineTo(0, -h * 0.65); ctx.lineTo(h * 0.4, -h); ctx.lineTo(h, -h * 0.6); ctx.lineTo(h * 0.65, -h * 0.1); ctx.lineTo(h * 0.65, h); ctx.lineTo(-h * 0.65, h); ctx.lineTo(-h * 0.65, -h * 0.1); ctx.closePath(); ctx.fill(); }
    else if (k === "jewelry") { ctx.beginPath(); ctx.arc(0, h * 0.2, h * 0.65, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, -h); ctx.lineTo(h * 0.35, -h * 0.55); ctx.lineTo(0, -h * 0.25); ctx.lineTo(-h * 0.35, -h * 0.55); ctx.closePath(); ctx.fill(); }
    else if (k === "book") { ctx.fillRect(-h * 0.75, -h, h * 1.5, h * 2); ctx.fillStyle = dark; ctx.fillRect(-h * 0.45, -h * 0.85, h * 0.18, h * 1.7); ctx.fillRect(-h * 0.1, -h * 0.4, h * 0.65, h * 0.18); }
    else if (k === "rune") { ctx.beginPath(); ctx.moveTo(0, -h); ctx.lineTo(h * 0.8, 0); ctx.lineTo(0, h); ctx.lineTo(-h * 0.8, 0); ctx.closePath(); ctx.fill(); ctx.strokeStyle = dark; ctx.beginPath(); ctx.moveTo(0, -h * 0.55); ctx.lineTo(0, h * 0.55); ctx.moveTo(0, -h * 0.1); ctx.lineTo(h * 0.35, -h * 0.4); ctx.stroke(); }
    else if (k === "charm") { ctx.beginPath(); for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? h * 0.42 : h; ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q); } ctx.closePath(); ctx.fill(); }
    else if (k === "gem") { ctx.beginPath(); ctx.moveTo(-h * 0.8, -h * 0.3); ctx.lineTo(-h * 0.4, -h * 0.85); ctx.lineTo(h * 0.4, -h * 0.85); ctx.lineTo(h * 0.8, -h * 0.3); ctx.lineTo(0, h); ctx.closePath(); ctx.fill(); ctx.strokeStyle = dark; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-h * 0.8, -h * 0.3); ctx.lineTo(h * 0.8, -h * 0.3); ctx.stroke(); }
    else if (k === "potion") { ctx.beginPath(); ctx.arc(0, h * 0.3, h * 0.7, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(-h * 0.25, -h, h * 0.5, h * 0.8); }
    else if (k === "gold") { ctx.beginPath(); ctx.arc(0, 0, h * 0.85, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = dark; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, h * 0.5, 0, Math.PI * 2); ctx.stroke(); }
    ctx.restore();
  }
  function flush(ctx, W, H, hero) {
    stats.frames++; stats.order = "after-post"; frameN++;
    if (!on() || !list.length) { last = { labels: [], W: W, H: H, leaders: 0 }; stats.labels = 0; return; }
    var c = cfg(), t0 = (root.performance ? performance.now() : Date.now());
    var padX = num(c.padX, 6), padY = num(c.padY, 5), gpx = num(c.glyphPx, 12), ggap = num(c.glyphGap, 5), minH = num(c.minPlateH, 24), gap = num(c.gap, 4);
    var E = list.filter(function (q) { return inRange(q.t, q.ax, q.ay, W, H); }), hx = hero ? hero.x : W / 2, hy = hero ? hero.y : H / 2, i, e;
    if (!E.length) { last = { labels: [], W: W, H: H, leaders: 0, culled: stats.culled || 0 }; stats.labels = 0; chip = null; prevPos = {}; return; }
    for (i = 0; i < E.length; i++) {
      e = E[i]; e.px = fontPx(e); var m = measure(ctx, e.text, e.px); e.shown = m.t;
      e.w = Math.ceil(padX * 2 + gpx + ggap + m.w); e.h = Math.max(minH, Math.ceil(e.px + padY * 2));
      e.p = prio(e.it); e.d = Math.hypot(e.ax - hx, e.ay - hy); e.k = kindOf(e.it); e.uid = e.t.uid || (e.it && e.it.uid);
      var LK0 = look(), tk = e.it.rarity === "gold" ? "gold" : (e.it.tier || e.it.rarity); e.rk = tk;
      var hasFilterCol = !!(root.ABLeFilter && ABLeFilter.color && ABLeFilter.color(e.it));
      if (LK0) { wantFont(LK0.over && LK0.over.font); var TC = LK0.textColors || {};
        if (!hasFilterCol) { var gt = root.ABGroundType && ABGroundType.kind ? ABGroundType.kind(e.it) : null; if (gt && TC[gt]) e.fill = TC[gt]; else if (TC[tk]) e.fill = TC[tk]; } }
      /* TTPC-294 N-EpicVsUniqueGroundLabelDistinction: a Unique keeps the Unique gold text at every tier (non-unique Epics moved to violet). */
      if (LK0 && !hasFilterCol && LK0.uniqueText && isUq(e.it) && !(root.ABClassLook && ABClassLook.isCW && ABClassLook.isCW(e.it))) e.fill = LK0.uniqueText;
      e.sp = special(e.it);
      if (e.sp && !hasFilterCol) {
        if (!LK0 || e.sp === "classWeapon" || !(LK0.textColors && LK0.textColors[tk])) {
          e.fill = c.special.kinds[e.sp].text || e.fill;
        }
        e.out = (LK0 && LK0.rarityGlow && LK0.rarityGlow[tk] && LK0.rarityGlow[tk].color) || c.special.kinds[e.sp].glow || e.out;
      }
    }
    var maxL = num(c.maxLabels, 40);
    dropped = 0; mctx = ctx;
    if (E.length > maxL) { E.sort(function (a, b) { return b.p - a.p || a.d - b.d; }); dropped = E.length - maxL; E = E.slice(0, maxL); }
    E.sort(function (a, b) { return (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0); });
    // cached layout: same labels with the same spacing relative to the first anchor -> reuse offsets
    var key = W + "x" + H + "|" + E.map(function (q) { return q.uid + ":" + Math.round(q.ax - E[0].ax) + "," + Math.round(q.ay - E[0].ay) + ":" + q.w + "x" + q.h; }).join(";");
    var clamped = false;
    key += anchoredOn() ? "|A" : "|C"; insets(); key += "|" + avoid.map(function (r) { return Math.round(r.x) + "," + Math.round(r.y) + "," + Math.round(r.w); }).join(";");
    // a layout pushed in from the screen edge or around a control is kept while the camera moves (if it still fits) and redone every relayoutMs
    var now = root.performance ? performance.now() : Date.now(), moved = lay.ax != null && (Math.abs(lay.ax - E[0].ax) > 0.5 || Math.abs(lay.ay - E[0].ay) > 0.5);
    if (lay.clamped && moved && now - (lay.at || 0) > num(c.relayoutMs, 250)) lay.key = "";
    if (lay.key === key && lay.rel) {
      stats.cacheHits++;
      for (i = 0; i < E.length; i++) { var r = lay.rel[i]; E[i].x = E[0].ax + r.x; E[i].y = E[0].ay + r.y; E[i].col = r.col; E[i].skip = r.skip; }
      chip = lay.chip ? Object.assign({}, lay.chip, { x: E[0].ax + lay.chip.rx, y: E[0].ay + lay.chip.ry }) : null;
      // a cached layout can drift into the screen edge when the camera moves: redo it then
      for (i = 0; i < E.length; i++) if (!E[i].skip && (E[i].x < insets().left || E[i].x + E[i].w > W - insets().right || E[i].y < 0 || E[i].y + E[i].h > H || avoid.some(function (r) { return inter(E[i], r, 0); }))) { lay.key = ""; break; }
    }
    if (lay.key !== key) {
      var tl = root.performance ? performance.now() : Date.now();
      clamped = layoutPrio(E, W, H);
      stats.layoutMsMax = Math.max(stats.layoutMsMax || 0, Math.round(((root.performance ? performance.now() : Date.now()) - tl) * 1000) / 1000);
      lay.clamped = clamped; lay.key = key; lay.at = now; lay.ax = E[0].ax; lay.ay = E[0].ay; stats.layouts = (stats.layouts || 0) + 1;
      lay.rel = E.map(function (q) { return { x: q.x - E[0].ax, y: q.y - E[0].ay, col: q.col, skip: q.skip }; });
      lay.chip = chip ? Object.assign({}, chip, { rx: chip.x - E[0].ax, ry: chip.y - E[0].ay }) : null;
    }
    var L = c.leader || {}, lmin = num(L.minPx, 10), plate = c.plate || "rgba(10,7,5,0.84)", bA = num(c.borderAlpha, 0.55), out = c.outline || "rgba(0,0,0,0.9)", oW = num(c.outlinePx, 2.5), rad = num(c.radius, 4), dimF = num(c.dimFloor, 0.8);
    var res = [], nlead = 0;
    ctx.save(); ctx.setLineDash([]); ctx.shadowBlur = 0;
    // leaders first (under the plates)
    var S = c.special || {}, SB = S.beam || {}, tnow = (root.performance ? performance.now() : Date.now()) / 1000, P = S.pulse || {};
    var pul = lowFx() || P.enabled === false ? 1 : num(P.min, 0.55) + (num(P.max, 1) - num(P.min, 0.55)) * (0.5 + 0.5 * Math.sin(tnow * Math.PI * 2 / num(P.periodS, 1.6)));
    var beams = [];
    if (SB.enabled !== false) for (i = 0; i < E.length; i++) { e = E[i]; if (!e.sp) continue;
      var K = S.kinds[e.sp], LKB = (look() || {}).beam || {}, uqB = e.sp !== "set", bhm = num(uqB ? LKB.uniqueHeightMul : LKB.setHeightMul, 1), bam = num(uqB ? LKB.uniqueAlphaMul : LKB.setAlphaMul, 1);
      var bw = num(K.beamWidthPx, num(SB.widthPx, 6)) * num(LKB.widthMul, 1), bh = num(K.beamHeightPx, num(SB.heightPx, 90)) * bhm, gr = ctx.createLinearGradient(0, e.ay, 0, e.ay - bh);
      gr.addColorStop(0, K.beam || K.border || e.fill); gr.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = num(SB.alpha, 0.55) * (0.75 + 0.25 * pul) * bam; ctx.fillStyle = gr; ctx.fillRect(e.ax - bw / 2, e.ay - bh, bw, bh);
      ctx.globalAlpha = num(SB.coreAlpha, 0.8) * (0.75 + 0.25 * pul) * bam; if (K.beamCore) ctx.fillStyle = K.beamCore; ctx.fillRect(e.ax - 1, e.ay - bh * 0.8, 2, bh * 0.8);
      ctx.globalAlpha = num(SB.poolAlpha, 0.35) * pul * bam; ctx.fillStyle = K.beam || K.border || e.fill; ctx.beginPath(); ctx.ellipse(e.ax, e.ay, bw * 1.6, bw * 0.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1; beams.push(e.uid); }
    stats.beams = beams.length;
    ctx.lineWidth = num(L.width, 1); ctx.strokeStyle = L.color || "rgba(255,240,210,0.55)";
    for (i = 0; i < E.length; i++) {
      e = E[i]; if (e.skip) continue;
      var bx = Math.max(e.x, Math.min(e.x + e.w, e.ax)), by = e.y + e.h, ay = e.ay - num(c.leaderLift, 6);
      if (by > ay) by = e.y; // label below the drop: start at its top edge
      e.moved = Math.hypot((e.x + e.w / 2) - e.ax, (e.y + e.h) - (e.ay - num(c.offsetY, 20))) > lmin;
      if (e.moved) { ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.moveTo(e.ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillStyle = ctx.strokeStyle; ctx.fillRect(e.ax - 1.5, ay - 1.5, 3, 3); e.leader = { x1: e.ax, y1: ay, x2: bx, y2: by }; nlead++; }
    }
    for (i = 0; i < E.length; i++) {
      e = E[i]; if (e.skip) continue;
      var a = Math.max(dimF, e.alpha); ctx.globalAlpha = a;
      var K2 = e.sp ? S.kinds[e.sp] : null, pc = K2 ? (K2.plate || S.plate || plate) : plate; e.pc = pc; e.bw = 1;
      if (K2) { a = 1; ctx.globalAlpha = 1; }
      var LK1 = look(), FR = LK1 ? framed(e) : null, noBox = !!LK1 && !FR;
      var RG = (LK1 && LK1.rarityGlow && e.rk) ? LK1.rarityGlow[e.rk] : null;
      e.frame = LK1 ? (FR === "set" ? "set" : FR === "classWeapon" ? "classWeapon" : FR ? "gold" : "none") : "v93e";
      if (noBox) { /* v93g: no box, no border */ e.pc = null; }
      else if (LK1 && FR) { /* v94b N-Plates: dark painted plate + thin painted family frame (gold Unique / bright-green Set / prismatic ClassWeapon) + rarity inner trim & neon glow */
        var isSet = FR === "set", isCW = FR === "classWeapon";
        var fRad = num(LK1.uniqueRadius, rad);
        pc = isCW ? ((K2 && K2.plate) || pc) : isSet ? (LK1.setPlate || "rgba(6,24,11,0.86)") : (LK1.uniquePlate || pc);
        e.pc = pc; a = 1; ctx.globalAlpha = 1;
        if (RG && !lowFx()) {
          ctx.save();
          ctx.shadowColor = RG.color || e.fill; ctx.shadowBlur = num(RG.blur, 8);
          ctx.globalAlpha = num(RG.alpha, 0.65) * 0.7;
          ctx.lineWidth = 2; ctx.strokeStyle = RG.color || e.fill;
          rrect(ctx, e.x, e.y, e.w, e.h, fRad); ctx.stroke();
          ctx.restore();
        }
        rrect(ctx, e.x, e.y, e.w, e.h, fRad); ctx.fillStyle = pc; ctx.fill();
        ctx.lineWidth = e.bw = num(LK1.uniqueFramePx, 1.35);
        if (isCW && K2 && K2.borderBand && K2.borderBand.length && !lowFx()) {
          var sw2 = ((tnow / num(K2.cycleS, 2.6)) % 1) * 2 * e.w - e.w, bg2 = ctx.createLinearGradient(e.x + sw2, e.y, e.x + sw2 + e.w, e.y + e.h * 0.5), nb2 = K2.borderBand.length;
          bg2.addColorStop(0, K2.border || "#e9e6ff"); for (var bi2 = 0; bi2 < nb2; bi2++) bg2.addColorStop((bi2 + 1) / (nb2 + 1), K2.borderBand[bi2]); bg2.addColorStop(1, K2.border || "#e9e6ff");
          ctx.strokeStyle = bg2;
        } else {
          ctx.strokeStyle = isCW ? ((K2 && K2.border) || "#e9e6ff") : isSet ? (LK1.setFrame || "#3cff72") : (LK1.uniqueFrame || "#d8b060");
        }
        ctx.stroke();
        var innerCol = (!isCW && LK1.textColors && LK1.textColors[e.rk]) || (isSet ? LK1.setInnerLine : LK1.uniqueInnerLine);
        if (innerCol) {
          ctx.globalAlpha = (!isCW && LK1.textColors && LK1.textColors[e.rk]) ? 0.65 : num(LK1.uniqueInnerAlpha, 0.4);
          ctx.lineWidth = 1; ctx.strokeStyle = innerCol;
          rrect(ctx, e.x + 2, e.y + 2, e.w - 4, e.h - 4, Math.max(1, fRad - 1)); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        stats.specialDrawn = (stats.specialDrawn || 0) + 1;
      } else {
      rrect(ctx, e.x, e.y, e.w, e.h, rad); ctx.fillStyle = pc; ctx.fill();
      /* glow = two wide low-alpha strokes under the border (no shadowBlur: cheap on phones) */
      if (K2) { var gpx2 = num(S.glowPx, 10) * pul; ctx.strokeStyle = K2.glow || K2.border || e.fill;
        ctx.globalAlpha = 0.16; ctx.lineWidth = gpx2; ctx.stroke(); ctx.globalAlpha = 0.28; ctx.lineWidth = gpx2 * 0.5; ctx.stroke();
        ctx.globalAlpha = 0.7 + 0.3 * pul; ctx.lineWidth = e.bw = num(S.borderPx, 2.5); ctx.strokeStyle = K2.border || e.fill;
        if (K2.borderBand && K2.borderBand.length && !lowFx()) { var sw = ((tnow / num(K2.cycleS, 2.6)) % 1) * 2 * e.w - e.w, bg = ctx.createLinearGradient(e.x + sw, e.y, e.x + sw + e.w, e.y + e.h * 0.5), nb = K2.borderBand.length; bg.addColorStop(0, K2.border); for (var bi = 0; bi < nb; bi++) bg.addColorStop((bi + 1) / (nb + 1), K2.borderBand[bi]); bg.addColorStop(1, K2.border); ctx.strokeStyle = bg; } /* v89f: a prismatic band sweeps round the border */
        ctx.stroke(); ctx.globalAlpha = a; stats.specialDrawn = (stats.specialDrawn || 0) + 1; }
      else { ctx.globalAlpha = a * bA; ctx.lineWidth = 1; ctx.strokeStyle = e.fill; ctx.stroke(); ctx.globalAlpha = a; }
      }
      e.cue = null; e.pips = 0; e.pill = null; var KC = LK1 && noBox && LK1.kinds ? LK1.kinds[e.k] : null, gsz = gpx;
      /* v94a (Scott Dec 21): every ground item name sits on the rune-style dark shadowed pill, keeping its rarity / type colour. */
      var PIL = LK1 && LK1.pill;
      if (PIL && PIL.enabled !== false && noBox && !KC) {
        var RK = (LK1.kinds && LK1.kinds.rune) || {};
        ctx.save(); ctx.globalAlpha = a;
        var pr = num(PIL.radius, num(LK1.kinds && LK1.kinds.radius, 3));
        if (!lowFx()) { ctx.save(); ctx.globalAlpha = a * num(PIL.shadowAlpha, 0.45); ctx.fillStyle = PIL.shadow || "rgba(0,0,0,0.9)"; rrect(ctx, e.x + num(PIL.shadowDx, 0), e.y + num(PIL.shadowDy, 1.5), e.w, e.h, pr); ctx.fill(); ctx.restore(); }
        if (RG && !lowFx()) {
          ctx.save();
          ctx.shadowColor = RG.color || e.fill; ctx.shadowBlur = num(RG.blur, 6);
          ctx.globalAlpha = a * num(RG.alpha, 0.5) * 0.65;
          ctx.lineWidth = 1.25; ctx.strokeStyle = RG.color || e.fill;
          rrect(ctx, e.x, e.y, e.w, e.h, pr); ctx.stroke();
          ctx.restore();
        }
        rrect(ctx, e.x, e.y, e.w, e.h, pr); ctx.fillStyle = PIL.plate || RK.plate || "rgba(30,16,6,0.62)"; ctx.fill();
        if (RG) {
          ctx.save(); ctx.globalAlpha = a * Math.min(0.85, num(RG.alpha, 0.5) + 0.15);
          ctx.lineWidth = 1; ctx.strokeStyle = RG.color || e.fill;
          rrect(ctx, e.x + 0.5, e.y + 0.5, e.w - 1, e.h - 1, pr); ctx.stroke();
          ctx.restore();
        }
        ctx.restore(); e.pill = PIL.plate || RK.plate || "rgba(30,16,6,0.62)";
      }
      if (KC) { /* v93g: charm / rune / gem cue: soft tinted backing, left accent line, bigger glyph, pip badge */
        var KR = LK1.kinds;
        ctx.save(); ctx.globalAlpha = a; rrect(ctx, e.x, e.y, e.w, e.h, num(KR.radius, 3)); ctx.fillStyle = KC.plate || "rgba(10,10,10,0.6)"; ctx.fill();
        var ap = num(KR.accentPx, 2); ctx.globalAlpha = a * num(KC.accentAlpha, 0.85); ctx.fillStyle = KC.accent || e.fill;
        ctx.fillRect(e.x + 1, e.y + 2, ap, e.h - 4); ctx.restore();
        gsz = gpx * num(KR.glyphMul, 1.25); e.cue = e.k;
      }
      glyph(ctx, e.k, e.x + padX + gpx / 2, e.y + e.h / 2, gsz, KC ? (KC.glyph || e.fill) : e.fill);
      if (KC && KC.pips && KC.pips !== "none") {
        var np = 0, KR2 = LK1.kinds;
        if (KC.pips === "size") np = ({ small: 1, large: 2, grand: 3 })[e.it.charmSize || "small"] || 1;
        else if (KC.pips === "runeTier") { var rt = num(e.it.tier, 1), TH = KR2.runeTierPips || [1, 11, 22]; np = rt >= TH[2] ? 3 : rt >= TH[1] ? 2 : 1; }
        if (np) { var pp2 = num(KR2.pipPx, 2.2), gx = e.x + padX + gpx / 2, gy = e.y + e.h - pp2 - 0.5;
          ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = KR2.pipColor || "#f6ecd4";
          for (var pi = 0; pi < np; pi++) { var px2 = gx + (pi - (np - 1) / 2) * (pp2 + 1.2); ctx.beginPath(); ctx.arc(px2, gy, pp2 / 2, 0, Math.PI * 2); ctx.fill(); }
          ctx.restore(); e.pips = np; }
      }
      ctx.font = fontOf(e.px); ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
      var tx = e.x + padX + gpx + ggap, ty = e.y + e.h / 2 + 0.5;
      if (noBox) { /* soft dark shadow: a few offset dark copies, no outline glow */
        var SH = LK1.shadow || {}, so = num(SH.offsetPx, 1), sc = SH.color || "rgba(0,0,0,0.85)";
        ctx.save(); ctx.fillStyle = sc; ctx.globalAlpha = a * num(SH.alpha, 0.55);
        ctx.fillText(e.shown, tx + so, ty + so); ctx.fillText(e.shown, tx - so, ty + so); ctx.fillText(e.shown, tx, ty + so * 1.6);
        if (!lowFx() && SH.halo !== false) { ctx.globalAlpha = a * num(SH.haloAlpha, 0.35); ctx.fillText(e.shown, tx + so * 2, ty + so); ctx.fillText(e.shown, tx - so * 2, ty + so); }
        ctx.restore();
        if (RG && !lowFx()) {
          ctx.save(); ctx.shadowColor = RG.color || e.fill; ctx.shadowBlur = num(RG.blur, 6) * 0.75;
          ctx.fillStyle = e.fill; ctx.fillText(e.shown, tx, ty); ctx.restore();
        } else {
          ctx.fillStyle = e.fill; ctx.fillText(e.shown, tx, ty);
        }
      } else {
        ctx.lineWidth = LK1 ? num(LK1.uniqueOutlinePx, oW) : oW; ctx.strokeStyle = out; ctx.strokeText(e.shown, tx, ty);
        if (LK1 && FR && FR !== "classWeapon" && !(LK1.textColors && LK1.textColors[e.rk])) {
          e.fill = FR === "set" ? (LK1.setText || e.fill) : (LK1.uniqueText || e.fill);
        }
        var glowCol = (RG && RG.color) || (e.out && String(e.out).toLowerCase() !== String(e.fill).toLowerCase() ? e.out : null);
        if (glowCol && !lowFx()) {
          ctx.save(); ctx.shadowColor = glowCol; ctx.shadowBlur = RG ? num(RG.blur, 7) * 0.8 : num(c.glowPx, 6);
          ctx.fillStyle = e.fill; ctx.fillText(e.shown, tx, ty); ctx.restore();
        } else {
          ctx.fillStyle = e.fill; ctx.fillText(e.shown, tx, ty);
        }
      }
      var rect = { x: e.x, y: e.y, w: e.w, h: e.h }, trim = false;
      if (!LK1 && root.ABRarityGlow && ABRarityGlow.groundLabel) trim = !!ABRarityGlow.groundLabel(ctx, e.it, rect); /* v93g: the double trim is a border, kept only in the v93e look */
      if (root.ABWear && ABWear.groundMark) ABWear.groundMark(ctx, e.it, rect);
      var hit = { x: e.x - gap / 2, y: e.y - gap / 2, w: e.w + gap, h: e.h + gap };
      if (LK1 && LK1.minHitH) { var mh = num(LK1.minHitH, 0); if (hit.h < mh) { hit.y -= (mh - hit.h) / 2; hit.h = mh; } } /* v93g: smaller text, same finger target */
      if (root.ABPickup && ABPickup.label) ABPickup.label(e.t, hit, true);
      res.push({ uid: e.uid, text: e.shown, plate: rect, hit: hit, col: e.col, prio: e.p, fill: e.fill, px: e.px, rarity: e.rk || null, glow: !!RG, glyph: e.k, plateColor: noBox ? (e.pill || (e.cue && LK1.kinds[e.cue] ? (LK1.kinds[e.cue].plate || null) : null)) : (e.pc || plate), pill: !!e.pill, frame: e.frame, cue: e.cue || null, pips: e.pips || 0, special: e.sp || null, border: e.bw || 1, trim: trim, moved: !!e.moved, leader: e.leader || null, anchor: { x: e.ax, y: e.ay } });
    }
    var pp = {}; for (i = 0; i < E.length; i++) { e = E[i]; if (!e.skip && e.x != null) pp[e.uid] = { dx: e.x - e.ax, dy: e.y - e.ay, col: e.col }; } prevPos = pp;
    var more = null;
    if (chip) {
      ctx.globalAlpha = 1; rrect(ctx, chip.x, chip.y, chip.w, chip.h, rad); ctx.fillStyle = (c.more && c.more.plate) || plate; ctx.fill();
      ctx.font = fontOf(chip.px); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineWidth = oW; ctx.strokeStyle = out;
      ctx.strokeText(chip.text, chip.x + chip.w / 2, chip.y + chip.h / 2 + 0.5); ctx.fillStyle = (c.more && c.more.color) || "#cfc6b4"; ctx.fillText(chip.text, chip.x + chip.w / 2, chip.y + chip.h / 2 + 0.5);
      more = { text: chip.text, plate: { x: chip.x, y: chip.y, w: chip.w, h: chip.h } };
    }
    ctx.restore(); ctx.globalAlpha = 1;
    stats.labels = res.length; stats.leaders = nlead; stats.layoutMs = Math.round(((root.performance ? performance.now() : Date.now()) - t0) * 1000) / 1000;
    last = { labels: res, W: W, H: H, leaders: nlead, frame: frameN, more: more, culled: stats.culled || 0, hero: { x: hx, y: hy }, beams: beams };
  }
  root.ABGroundLabels = { look: look, beamScale: beamScale, beamAlpha: beamAlpha, cfg: cfg, on: on, goldOn: goldOn, begin: begin, add: add, inRange: inRange, flush: flush, last: function () { return last; }, kindOf: kindOf, prio: prio, special: special, stats: stats };
})(typeof window !== "undefined" ? window : globalThis);
