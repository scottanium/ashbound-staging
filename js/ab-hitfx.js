/* Ashbound v88: hit feedback (Scott t832u: hits should feel stronger). Numbers in data/hitfx.json.
   index.html calls:
     combat:struck  -> ABHitFx.struck(ev)         flash time, flinch strength (ent.hitK), stagger, knockback start
     combat:hit     -> ABHitFx.stop(ev)           hitstop (heavy hits + crits only, minGap apart)
                       ABHitFx.shake(ev, cur)     shake (big hits only, Settings > Screen shake respected by the caller)
     D() knockback  -> ABHitFx.knock(t, amount, crit)
     monster loop   -> ABHitFx.kbStep(ent, dt)    eased knockback motion (the caller moves it through walls-aware me())
     abOnCombatKilled -> ABHitFx.killStop(t)
     float drawing  -> ABHitFx.pop(b, tilePx, ctx, x, y)   readable damage numbers, clear of the Dynamic Island
     sprite wash    -> ABHitFx.wash(ent)          {color, alpha} of the hit flash */
(function (root) {
  "use strict";
  var DEF = {
    enabled: true, heavyFrac: 0.22, heavyAbs: 0,
    hitstop: { normal: 0, crit: 0.06, heavy: 0.075, heavyCrit: 0.1, kill: 0, killElite: 0.08, killBoss: 0.13, max: 0.13, minGap: 0.3 },
    flash: { dur: 0.12, heavyDur: 0.2, alpha: 0.7, color: "#ffffff" },
    flinch: { min: 0.35, max: 1.6, scale: 4, critMul: 1.3, bossMul: 0.35, eliteMul: 0.7 },
    stagger: { sec: 0.28, critSec: 0.18, eliteMul: 0.5 },
    knockback: { base: 0, minFrac: 0.06, perFrac: 0.9, critMul: 1.4, max: 0.55, bossMul: 0.15, eliteMul: 0.5, dur: 0.12 },
    shake: { heavy: 2.2, heavyCap: 4, crit: 2.6, critCap: 4.6, critFrac: 0.12 },
    pops: { minPx: 20, tileMul: 0.5, critMul: 1.4, heavyMul: 1.2, popScale: 1.45, popSec: 0.14, outlinePx: 4, critOutlinePx: 5.5, outline: "rgba(0,0,0,0.9)", edgePx: 6, font: "700 {px}px \"Iowan Old Style\", Palatino, Georgia, serif" }
  };
  var CK = null, CV = null, lastStop = -9;
  var stats = { struck: 0, heavy: 0, stops: 0, gapSkips: 0, knocks: 0, staggers: 0, shakes: 0, pops: 0, clamped: 0, lastKnock: 0, lastStop: 0, lastK: 0 };
  function merge(base, over) {
    var o = {}, k;
    for (k in base) o[k] = base[k];
    if (over) for (k in over) {
      if (over[k] && typeof over[k] === "object" && !Array.isArray(over[k]) && o[k] && typeof o[k] === "object") o[k] = merge(o[k], over[k]);
      else if (over[k] != null) o[k] = over[k];
    }
    return o;
  }
  /* r423: reuse the merged config while ASHBOUND_DATA.hitfx still has the same values.
     Cracked Bell chains call this several times per hit, and each call used to deep-merge the file.
     The comparison walks the live object against a snapshot, so an in-place edit is seen on the next call. */
  var cfgCache = null, cfgSnap = null, cfgSrc = undefined, cfgHas = false;
  function cloneTree(o) {
    if (o == null || typeof o !== "object") return o;
    if (Array.isArray(o)) { var a = []; for (var i = 0; i < o.length; i++) a.push(cloneTree(o[i])); return a; }
    var c = {}, ks = Object.keys(o);
    for (var j = 0; j < ks.length; j++) c[ks[j]] = cloneTree(o[ks[j]]);
    return c;
  }
  function sameTree(a, b) {
    if (a === b) return true;
    if (a == null || b == null || typeof a !== "object" || typeof b !== "object") return a === b;
    var aa = Array.isArray(a), ba = Array.isArray(b);
    if (aa !== ba) return false;
    if (aa) {
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (!sameTree(a[i], b[i])) return false;
      return true;
    }
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var j = 0; j < ka.length; j++) {
      var k = ka[j];
      if (!Object.prototype.hasOwnProperty.call(b, k) || !sameTree(a[k], b[k])) return false;
    }
    return true;
  }
  function cfg() {
    var s = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.hitfx) || null;
    if (cfgHas && cfgSrc === s && cfgCache && sameTree(s, cfgSnap)) return cfgCache;
    cfgSrc = s; cfgSnap = cloneTree(s); cfgCache = merge(DEF, s || {}); cfgHas = true;
    return cfgCache;
  }
  function on() { return cfg().enabled !== false; }
  function game() { return root.ASHBOUND && root.ASHBOUND.state; }
  function clock() { var g = game(); return g ? (g.time || 0) : 0; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rankMul(t, M) { return t && t.boss ? (M.bossMul != null ? M.bossMul : 1) : t && (t.rank === "elite" || t.rank === "champion") ? (M.eliteMul != null ? M.eliteMul : 1) : 1; }
  function frac(t, amount) { var mx = (t && (t.maxHp || t.hp)) || 1; return Math.max(0, amount || 0) / Math.max(1, mx); }
  function isHeavy(t, amount) {
    var c = cfg(); if (!t) return false;
    return frac(t, amount) >= c.heavyFrac || (c.heavyAbs > 0 && amount >= c.heavyAbs);
  }

  function struck(ev) {
    if (!on() || !ev || !ev.target || ev.kind === "dot" || !(ev.amount >= 1)) return null;
    var c = cfg(), t = ev.target, u = ev.amount || 0, crit = !!ev.crit, hv = isHeavy(t, u);
    stats.struck++; if (hv) stats.heavy++;
    var F = c.flinch, k = clamp(frac(t, u) * F.scale, F.min, F.max) * (crit ? F.critMul : 1) * rankMul(t, F);
    t.hitK = +k.toFixed(3); stats.lastK = t.hitK;
    t.flash = hv || crit ? c.flash.heavyDur : c.flash.dur; t.flashMax = t.flash;
    if ((hv || crit) && !t.boss && !t.dead && ev.source !== "monster") {
      var S = c.stagger, sec = (hv ? S.sec : S.critSec) * rankMul(t, { eliteMul: S.eliteMul, bossMul: 0 });
      if (sec > 0) { t.attackCd = Math.max(t.attackCd || 0, sec); t.staggerT = sec; stats.staggers++; }
    }
    return { heavy: hv, k: k };
  }
  function stop(ev) {
    if (!on()) return root.ABFeel ? ABFeel.hitStopFor("hit", ev && ev.crit) : 0;
    var c = cfg(), H = c.hitstop; if (!ev || ev.source === "monster") return 0;
    var hv = isHeavy(ev.target, ev.amount), cr = !!ev.crit;
    var s = hv && cr ? H.heavyCrit : hv ? H.heavy : cr ? H.crit : H.normal;
    if (!(s > 0)) return 0;
    var now = clock(); if (now - lastStop < (H.minGap || 0)) { stats.gapSkips++; return 0; }
    lastStop = now; stats.stops++; stats.lastStop = s;
    return Math.min(H.max || s, s);
  }
  function killStop(t) {
    if (!on()) return root.ABFeel ? ABFeel.hitStopFor("kill") : 0;
    var H = cfg().hitstop, s = t && t.boss ? H.killBoss : t && (t.rank === "elite" || t.rank === "champion") ? H.killElite : H.kill;
    if (!(s > 0)) return 0;
    var now = clock(); if (!(t && t.boss) && now - lastStop < (H.minGap || 0)) { stats.gapSkips++; return 0; }
    lastStop = now; stats.stops++; return Math.min(H.max || s, s);
  }
  function shake(ev, cur) {
    if (!on() || !ev || ev.source === "monster") return null;
    var S = cfg().shake, t = ev.target, u = ev.amount || 0, hv = isHeavy(t, u), big = !!ev.crit && frac(t, u) >= S.critFrac;
    if (!hv && !big) return null;
    stats.shakes++;
    return big ? Math.min(S.critCap, (cur || 0) + S.crit) : Math.min(S.heavyCap, (cur || 0) + S.heavy);
  }
  function knock(t, amount, crit) {
    if (!on()) return null;
    var K = cfg().knockback, fr = frac(t, amount); if (fr < (K.minFrac || 0)) return 0;
    var d = ((K.base || 0) + K.perFrac * fr) * (crit ? K.critMul : 1);
    d = Math.min(K.max, d) * rankMul(t, K);
    stats.knocks++; stats.lastKnock = +d.toFixed(3);
    return d;
  }
  function kbStart(t, ang, d) {
    if (!t || !(d > 0)) return;
    var K = cfg().knockback; t.kb = { x: Math.cos(ang) * d, y: Math.sin(ang) * d, t: 0, dur: Math.max(0.016, K.dur || 0.12), done: 0 };
  }
  /* -> {dx, dy} for this frame (eased out), or null */
  function kbStep(t, dt) {
    var k = t && t.kb; if (!k) return null;
    k.t += dt; var p = Math.min(1, k.t / k.dur), e = 1 - (1 - p) * (1 - p), inc = e - k.done; k.done = e;
    if (p >= 1) t.kb = null;
    return inc > 0 ? { dx: k.x * inc, dy: k.y * inc } : null;
  }
  function wash(ent) {
    var F = cfg().flash, mx = (ent && ent.flashMax) || F.heavyDur || 0.2, f = (ent && ent.flash) || 0;
    return { color: F.color || "#ffffff", alpha: on() ? clamp(F.alpha * (0.25 + 0.75 * f / Math.max(0.01, mx)), 0, 1) : 0.55 };
  }
  /* v90a: draw the hit flash over a sprite. flash.op "lighter" adds warm light on top so the sprite's own detail still shows
     (the old source-over wash painted a flat white silhouette). Corpses never flash (the killing blow's flash used to freeze
     on the body for the whole death). Returns true when it drew (or chose not to draw). */
  function washDraw(ctx, img, x, y, w, h, ent, fbAlpha) {
    var F = cfg().flash || {};
    if (ent && ent.dead && F.noCorpse !== false) return true;
    var a = ent ? wash(ent).alpha : (F.fbAlpha != null ? F.fbAlpha : fbAlpha);
    if (!ent && F.fbMul != null) a = fbAlpha * F.fbMul;
    if (!(a > 0)) return true;
    var op0 = ctx.globalCompositeOperation, a0 = ctx.globalAlpha;
    if (F.op) ctx.globalCompositeOperation = F.op;
    ctx.globalAlpha = Math.min(1, a0 * a);
    ctx.drawImage(root.ABHitFxTint ? root.ABHitFxTint(img, F.color || "#ffffff") : img, x, y, w, h);
    ctx.globalCompositeOperation = op0; ctx.globalAlpha = a0;
    return true;
  }
  function insets() { try { return root.ABSafeArea && ABSafeArea.insets ? ABSafeArea.insets() : { left: 0, right: 0 }; } catch (e) { return { left: 0, right: 0 }; } }
  /* draws one float (damage pop). b: {text,color,big,heavy,t,max}; returns false when off (caller draws the old way) */
  function pop(ctx, b, tile, x, y) {
    if (!on()) return false;
    var P = cfg().pops, CH = (root.ASHBOUND_DATA && ASHBOUND_DATA.ui && ASHBOUND_DATA.ui.combatHud) || {}, CP = CH.pops || {};
    if (CH.enabled !== false && CP && root.document && document.body && document.body.classList.contains("boss-up")) {
      P = { minPx: CP.bossMinPx != null ? CP.bossMinPx : P.minPx, tileMul: CP.bossTileMul != null ? CP.bossTileMul : P.tileMul, popScale: CP.bossPopScale != null ? CP.bossPopScale : P.popScale, critMul: P.critMul, heavyMul: P.heavyMul, popSec: P.popSec, outlinePx: P.outlinePx, critOutlinePx: P.critOutlinePx, outline: P.outline, edgePx: P.edgePx, font: P.font };
    }
    var px = Math.max(P.minPx, tile * P.tileMul) * (b.big ? P.critMul : b.heavy ? P.heavyMul : 1);
    px *= numScale(b);   /* v92n: Small = 60% (crits 75%), hero damage smaller still */
    var age = (b.max || 1) - (b.t || 0), sc = age < P.popSec ? P.popScale - (P.popScale - 1) * (age / P.popSec) : 1;
    px = Math.round(px * sc);
    ctx.font = String(P.font).replace("{px}", px);
    ctx.textAlign = "center";
    var w = ctx.measureText(b.text).width, ins = insets(), W = ctx.canvas ? ctx.canvas.width / ((root.devicePixelRatio || 1) || 1) : root.innerWidth;
    W = root.innerWidth || W;
    var lo = (ins.left || 0) + P.edgePx + w / 2, hi = W - (ins.right || 0) - P.edgePx - w / 2;
    var cx = hi > lo ? clamp(x, lo, hi) : W / 2; if (cx !== x) stats.clamped++;
    var cy = Math.max(px + (ins.top || 0) + 2, y);
    var NN = N();
    if (NN && NN.avoidHero !== false && b && b._dn && root.__abHeroScr && root.ASHBOUND && root.ASHBOUND.state) {
      var hs = root.__abHeroScr, HB = NN.heroBox || {}, hw = (HB.halfW != null ? HB.halfW : 0.42) * tile, up = (HB.up != null ? HB.up : 1.55) * tile, dn = (HB.down != null ? HB.down : 0.15) * tile, gp = NN.gapPx != null ? NN.gapPx : 4;
      var top = cy - px * 0.8, bot = cy + px * 0.25;
      if (cx + w / 2 > hs.x - hw - gp && cx - w / 2 < hs.x + hw + gp && bot > hs.y - up - gp && top < hs.y + dn + gp) { cy = hs.y - up - gp - px * 0.25; stats.heroAvoid = (stats.heroAvoid || 0) + 1; }
    }
    ctx.lineJoin = "round";
    ctx.lineWidth = b.big ? P.critOutlinePx : P.outlinePx;
    ctx.strokeStyle = P.outline;
    ctx.strokeText(b.text, cx, cy);
    ctx.fillStyle = b.color;
    ctx.fillText(b.text, cx, cy);
    stats.pops++;
    return { x: cx, y: cy, w: w, px: px, left: cx - w / 2, right: cx + w / 2 };
  }
  /* ---------- v92n damage numbers (Scott, Dec 14 5:06 PM). All values: data/hitfx.json "numbers". ---------- */
  function N() { var n = cfg().numbers; return n && n.enabled !== false ? n : null; }
  function numMode() {
    var n = N(); if (!n) return "legacy";
    var st = root.ASHBOUND && root.ASHBOUND.state, v = st && st.settings && st.settings.dmgNumbers;
    return n.modes && n.modes.indexOf(v) >= 0 ? v : (n.default || "small");
  }
  function isNum(t) { return /^\d+$/.test(String(t)); }
  /* called by index.html dt() right after a float was pushed for target t */
  function floatAdded(e, t, text) {
    var n = N(); if (!n || !e || !e.floats || !e.floats.length || !t) return;
    var f = e.floats[e.floats.length - 1]; if (f.text !== String(text) || f._dn) return;
    var pl = e.player, hero = t === pl, now = e.time || 0;
    f._dn = 1; f._hero = hero; f._tgt = t; f._born = now;
    var H = n.hero || {};
    f.x = t.x; f.y = t.y - (hero ? (H.headTiles != null ? H.headTiles : 2.1) : (n.headTiles != null ? n.headTiles : 1.9));
    var dx = 0, dy = -1;
    if (!hero && pl) {
      var sx = (t.x - pl.x) - (t.y - pl.y), sy = (t.x - pl.x) + (t.y - pl.y), L = Math.hypot(sx, sy);
      if (L > 0.05) { sx /= L; sy = sy / L - 1; var L2 = Math.hypot(sx, sy) || 1; dx = sx / L2; dy = sy / L2; }   /* screen away-from-hero, tilted upward */
    }
    f._dx = dx; f._dy = dy;
    f.max = f.t = f.max * (n.lifeMul != null ? n.lifeMul : 0.6);
    /* merge rapid numbers on the same target */
    if (isNum(f.text) && n.mergeSec > 0) {
      for (var i = e.floats.length - 2; i >= 0; i--) {
        var g = e.floats[i];
        if (g._dn && g._tgt === t && isNum(g.text) && !!g._hero === hero && now - (g._last != null ? g._last : g._born) <= n.mergeSec) {
          g.text = String(parseInt(g.text, 10) + parseInt(f.text, 10)); g._last = now; g.t = g.max;
          if (f.big) g.big = true; if (f.heavy) g.heavy = true;
          e.floats.pop(); f = g; break;
        }
      }
    }
    var cap = n.maxOnScreen || 14;
    while (e.floats.length > cap) e.floats.shift();
  }
  /* world position of a float to draw (drift), or null = old placement */
  function floatPos(b) {
    var n = N(); if (!n || !b || !b._dn || numMode() === "off") return null;
    var age = Math.max(0, Math.min(1, 1 - (b.t || 0) / (b.max || 1))), H = n.hero || {};
    var rise = b._hero ? (H.riseTiles != null ? H.riseTiles : 0.6) : (n.riseTiles != null ? n.riseTiles : 0.8);
    var away = b._hero ? 0 : (n.awayTiles != null ? n.awayTiles : 0.7);
    var ux = (b._dx || 0) * away * age, uy = (b._dy == null ? -1 : b._dy) * away * age;
    /* screen (ux, uy) -> world: wx = (sx + sy) / 2, wy = (sy - sx) / 2 ; rise is straight up the screen = (-rise/2, -rise/2) */
    return { x: b.x + (ux + uy) / 2 - rise * age / 2, y: b.y + (uy - ux) / 2 - rise * age / 2 };
  }
  function floatSkip() { return !!N() && numMode() === "off"; }
  function floatAlpha(b, old) {
    var n = N(); if (!n || !b || !b._dn) return old;
    var age = Math.max(0, Math.min(1, 1 - (b.t || 0) / (b.max || 1))), fs = n.fadeFrom != null ? n.fadeFrom : 0.45;
    return age <= fs ? 1 : Math.max(0, 1 - (age - fs) / Math.max(0.01, 1 - fs));
  }
  function numScale(b) {
    var n = N(), m = numMode(); if (!n || !b || !b._dn || m === "legacy") return 1;
    var S = (n.sizes || {})[m] || {}, k = b.big ? (S.crit != null ? S.crit : 1) : (S.normal != null ? S.normal : 1);
    if (b._hero) k *= ((n.hero || {}).sizeMul != null ? n.hero.sizeMul : 0.8);
    return k;
  }
  function settingsButton(settings) {
    var n = N(); if (!n) return "";
    var L = n.labels || {}, m = numMode();
    return '<button class="btn" data-act="dmg-numbers">' + (L.button || "Damage Numbers") + ": " + (L[m] || m) + "</button>";
  }
  function settingsCycle(state) {
    var n = N(); if (!n || !state || !state.settings) return null;
    var ms = n.modes || ["full", "small", "off"], m = numMode(), nx = ms[(ms.indexOf(m) + 1) % ms.length];
    state.settings.dmgNumbers = nx;
    var L = n.labels || {};
    return (L.button || "Damage Numbers") + ": " + (L[nx] || nx);
  }
  root.ABHitFx = {
    cfg: cfg, on: on, heavy: isHeavy, struck: struck, stop: stop, killStop: killStop, shake: shake, knock: knock, kbStart: kbStart, kbStep: kbStep, wash: wash, washDraw: washDraw, pop: pop,
    floatAdded: floatAdded, floatPos: floatPos, floatSkip: floatSkip, floatAlpha: floatAlpha, numMode: numMode, settingsButton: settingsButton, settingsCycle: settingsCycle,
    stats: function () { var o = {}; for (var k in stats) o[k] = stats[k]; return o; },
    reload: function () { CK = null; CV = null; lastStop = -9; return cfg(); }, resetGap: function () { lastStop = -9; }
  };
})(typeof window !== "undefined" ? window : this);
