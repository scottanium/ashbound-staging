/* Ashbound v92e: Kilnborn blue flame (the Cinder Warden's Brand ultimate, buff avatar_of_the_kiln). VISUAL ONLY: reads the buff's remaining time and the
   hero's position, nothing else; no stat, damage or timing is read or changed. All numbers (sizes, timings, colours, tongue layout) are in data/kilnflame.json.
   Painted blue sprites: assets/fx/kiln-blue.webp, hue-mapped from the house ember sprites (tools/r143_kilnflame_atlas.py).
   index.html hooks (guarded): ABKilnFlame.ground(ctx, g, s, state) right after ABSkillFx.ground (floor pass: glow, back tongues, shock rings: behind the hero),
   ABKilnFlame.air(ctx, g, s, state, lift) right after ABSkillFx.air (flash, front tongues, plume, embers: over the hero, additive, side-placed so the hero stays readable).
   Activation = the buff appears (remaining >= freshAbove) or is refreshed; end = the buff is gone (a short puff). Low graphics: fewer tongues, no embers or floor ring.
   Zero allocation per frame (fixed pools). ?kilnflame=0 or data enabled:false = off. Test hooks: ABKilnFlame.slow(k), .stats(), .setOn(v), .force(on). */
(function (w) {
  "use strict";
  var TAU = Math.PI * 2, C = null, IMG = null, OK = false, FAILED = false, FORCE = null, OFF = false;
  try { if (/[?&]kilnflame=0/.test(w.location.search)) OFF = true; } catch (e) {}
  var now = 0, last = 0, SCALE = 1, dt = 0;
  var st = { lift: 0, active: false, t0: 0, burstT: -9, endT: -9, lastRem: 0, world: null, rem: 0, ex: 0, ey: 0 };
  var B = { ox: 0, oy: 0, ex: 0, ey: 0, fx: 0, fy: 0 };
  var EM = [], EMN = 0, emAcc = 0;
  var stats = { frames: 0, msSum: 0, msMax: 0, last: 0, drawImage: 0, bursts: 0, ends: 0, errs: 0 };
  var cnt = 0;

  function load() {
    var x = new XMLHttpRequest(); x.open("GET", "data/kilnflame.json"); x.onload = function () {
      try { C = (w.ASHBOUND_DATA && w.ASHBOUND_DATA.kilnflame) || JSON.parse(x.responseText); init(); } catch (e) { FAILED = true; }
    }; x.onerror = function () { FAILED = true; }; x.send();
  }
  function init() {
    if (!C) { FAILED = true; return; }
    var im = new Image(); im.decoding = "async"; im.onload = function () { OK = true; }; im.onerror = function () { FAILED = true; }; im.src = C.atlas.src; IMG = im;
    var n = (C.wreath.embers && C.wreath.embers.max || 18) + (C.burst.embers || 14) + (C.end.embers || 8);
    for (var i = 0; i < n; i++) EM.push({ a: false, x: 0, y: 0, vx: 0, vy: 0, t: 0, m: 1, sz: 0.1, ph: 0 });
  }
  function cfg() { return C || (w.ASHBOUND_DATA && w.ASHBOUND_DATA.kilnflame) || null; }
  function lvl() { return w.ABSkillFx && w.ABSkillFx.level ? w.ABSkillFx.level() : 2; }
  function on() { return !OFF && FORCE !== false && !FAILED && OK && C && C.enabled !== false && lvl() > 0; }
  function rect(n) { return C.sprites[n]; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function easeOut(t) { return 1 - (1 - t) * (1 - t); }

  function basis(g, px, py) {
    var o = g(px, py), a = g(px + 1, py), b = g(px, py + 1);
    B.ox = o.x; B.oy = o.y; B.ex = a.x - o.x; B.ey = a.y - o.y; B.fx = b.x - o.x; B.fy = b.y - o.y;
  }
  /* screen point of a ground offset (dx, dy tiles in the world axes) */
  function sx(dx, dy) { return B.ox + B.ex * dx + B.fx * dy; }
  function sy(dx, dy) { return B.oy + B.ey * dx + B.fy * dy; }
  function img(ctx, name, cx, cy, wpx, hpx, alpha) {
    var r = C.sprites[name]; if (!r || alpha <= 0.01) return;
    ctx.globalAlpha = alpha > 1 ? 1 : alpha; ctx.drawImage(IMG, r[0], r[1], r[2], r[3], cx - wpx / 2, cy - hpx / 2, wpx, hpx); cnt++;
  }
  /* upright flame tongue, base at (bx, by), leaning by skew (x shift per px of height) */
  function tongue(ctx, name, bx, by, wpx, hpx, skew, alpha) {
    var r = C.sprites[name]; if (!r || alpha <= 0.01 || hpx < 2) return;
    ctx.save(); ctx.translate(bx, by); ctx.transform(1, 0, skew, 1, 0, 0); ctx.globalAlpha = alpha > 1 ? 1 : alpha;
    ctx.drawImage(IMG, r[0], r[1], r[2], r[3], -wpx / 2, -hpx * 0.96, wpx, hpx); ctx.restore(); cnt++;
  }
  /* sprite flattened on the floor, radius in tiles */
  function floor(ctx, name, r, alpha, rot) {
    var s = C.sprites[name]; if (!s || alpha <= 0.01 || r <= 0.02) return;
    ctx.save(); ctx.transform(B.ex, B.ey, B.fx, B.fy, B.ox, B.oy); if (rot) ctx.rotate(rot); ctx.globalAlpha = alpha > 1 ? 1 : alpha;
    ctx.drawImage(IMG, s[0], s[1], s[2], s[3], -r, -r, r * 2, r * 2); ctx.restore(); cnt++;
  }

  function spawnEmber(x, y, up, sway, life, size) {
    var q = null, k;
    for (k = 0; k < EM.length; k++) { var c = EM[(EMN + k) % EM.length]; if (!c.a) { q = c; EMN = (EMN + k + 1) % EM.length; break; } }
    if (!q) return;
    q.a = true; q.x = x; q.y = y; q.vx = (Math.random() - 0.5) * sway * 2; q.vy = up; q.t = q.m = life; q.sz = size; q.ph = Math.random() * TAU;
  }
  function stepEmbers() {
    for (var i = 0; i < EM.length; i++) { var q = EM[i]; if (!q.a) continue; q.t -= dt; if (q.t <= 0) { q.a = false; continue; } q.x += q.vx * dt; q.y += q.vy * dt; }
  }
  function drawEmbers(ctx, S, mul) {
    for (var i = 0; i < EM.length; i++) {
      var q = EM[i]; if (!q.a) continue; var u = q.t / q.m, a = (C.wreath.embers.alpha || 0.9) * Math.min(1, u * 2.2) * mul;
      var px = q.x + Math.sin(now * 5 + q.ph) * C.wreath.embers.sway * S * 0.25, py = q.y, z = q.sz * S * (0.55 + 0.45 * u);
      img(ctx, "flare", px, py, z * 2.6, z * 2.6, a);
    }
  }

  /* ---- state from the buff ---- */
  function update(state) {
    var pl = state.player, bs = pl.buffs, b = null;
    if (bs) for (var i = 0; i < bs.length; i++) if (bs[i].id === C.buffId && bs[i].remaining > 0) { b = bs[i]; break; }
    if (st.world !== state.world) { st.world = state.world; st.active = false; st.endT = -9; st.burstT = -9; st.lastRem = 0; }
    if (FORCE === true && !b) { st.rem = 99; if (!st.active) { st.active = true; st.t0 = now; st.burstT = now; stats.bursts++; } return; }
    if (b) {
      st.rem = b.remaining;
      if (!st.active) { st.active = true; st.t0 = now; if (b.remaining >= C.freshAbove) { st.burstT = now; stats.bursts++; } }
      else if (b.remaining > st.lastRem + 0.5) { st.burstT = now; st.t0 = now; stats.bursts++; }
      st.lastRem = b.remaining;
    } else if (st.active) { st.active = false; st.endT = now; st.lastRem = 0; stats.ends++; if (C.end && C.end.embers) endEmbers(); }
  }
  function endEmbers() { st.pendEnd = true; }

  /* ---- drawing ---- */
  function wreathAlpha() {
    var W = C.wreath, a = clamp01((now - st.t0) / (W.fadeIn || 0.3)); if (st.rem < 1e5) a *= clamp01(st.rem / (W.fadeLast || 1.2)); return a;
  }
  function tongues(ctx, state, lift, S, back) {
    var W = C.wreath, pl = state.player, al = wreathAlpha(); if (al <= 0.01) return;
    var low = lvl() === 1, list = W.tongues, n = low ? Math.min(C.low.tongues, list.length) : list.length;
    var feet = B.oy - (back ? st.lift : lift) * 0.5, A0 = back ? W.backAlpha : W.frontAlpha;
    var varStep = Math.floor(now / (W.variantEvery || 0.12));
    for (var i = 0; i < n; i++) {
      var T = list[i], an = T.ang * Math.PI / 180, dx = Math.cos(an) * T.rad, dy = Math.sin(an) * T.rad;
      var ox = B.ex * dx + B.fx * dy, oy = B.ey * dx + B.fy * dy, isBack = oy < 0;
      if (isBack !== back) continue;
      var f = Math.sin(now * W.rate + T.ph), f2 = Math.sin(now * W.rate * 1.7 + T.ph * 2.3);
      var hpx = T.h * S * (1 + W.flick * f * f2), wpx = T.w * S * (1 + 0.12 * f2), sk = W.sway * f;
      var nm = "flame" + (((varStep + i) % 4 + 4) % 4);
      tongue(ctx, nm, B.ox + ox, feet + oy, wpx, hpx, sk, A0 * al * W.alpha / 0.62 * (0.85 + 0.15 * f));
    }
  }
  function ground(ctx, g, s, state) {
    if (!state || !state.player || !state.world || FAILED || OFF) return;
    if (!C) { cfg() && (C = cfg(), init()); return; }
    var t = performance.now() / 1000; if (!last) last = t; dt = Math.min(0.1, Math.max(0, t - last)) * SCALE; last = t; now += dt;
    if (!on()) { if (st.active) { st.active = false; } return; }
    var t0 = performance.now(), op = ctx.globalCompositeOperation, a0 = ctx.globalAlpha; cnt = 0;
    try {
      update(state); basis(g, state.player.x, state.player.y); stepEmbers();
      var visible = st.active || now - st.endT < C.end.dur || now - st.burstT < C.burst.dur;
      if (visible) {
        ctx.globalCompositeOperation = "lighter";
        var W = C.wreath, low = lvl() === 1;
        if (st.active) {
          var al = wreathAlpha(), pulse = 1 + W.glow.pulse * Math.sin(now * W.glow.rate);
          floor(ctx, W.glow.sprite, W.glow.r * pulse, W.glow.alpha * al, 0);
          if (!low && C.low.groundRing !== false) floor(ctx, W.ringGlow.sprite, W.ringGlow.r, W.ringGlow.alpha * al, now * W.ringGlow.spin);
          tongues(ctx, state, 0, s, true);
        }
        var bu = (now - st.burstT) / C.burst.dur;
        if (bu >= 0 && bu < 1.3) {
          var sh = C.burst.shock, u1 = clamp01((bu * C.burst.dur - sh.delay) / C.burst.dur);
          if (u1 > 0 && u1 < 1) floor(ctx, sh.sprite || "shock", lerp(sh.r[0], sh.r[1], easeOut(u1)), sh.alpha * (1 - u1) * (1 - u1 * 0.3), 0);
          var s2 = C.burst.shock2, u2 = clamp01((bu * C.burst.dur - s2.delay) / C.burst.dur);
          if (u2 > 0 && u2 < 1 && !low) floor(ctx, s2.sprite || "ring", lerp(s2.r[0], s2.r[1], easeOut(u2)), s2.alpha * (1 - u2), u2 * 1.2);
        }
        var btp = now - st.burstT;
        if (btp >= 0 && btp < C.burst.dur * 1.3) { /* plume: behind the hero (floor pass) so the hero stays readable */
          var Bc = C.burst, S = s, low2 = low, feetY = B.oy - st.lift * 0.5;
          var PL = Bc.plume, nP = low ? C.low.plume : PL.n, pu = clamp01(btp / (Bc.dur * 1.1));
          if (pu < 1) for (var j = 0; j < nP; j++) {
            var off = (j - (nP - 1) / 2) * PL.spread * S, grow = easeOut(clamp01(pu * 1.6));
            tongue(ctx, "flame" + ((j + 1) & 3), B.ox + off, feetY, PL.w * S * (0.5 + 0.5 * grow) * (j === (nP - 1) / 2 ? 1.15 : 0.8), PL.h * S * grow * (j === (nP - 1) / 2 ? 1 : 0.78), off * 0.0015 + Math.sin(now * 14 + j) * 0.05, PL.alpha * (1 - Math.max(0, pu - 0.5) * 2) * (1 - 0.15 * Math.abs(j - (nP - 1) / 2)));
          }
        }
        var eu = (now - st.endT) / C.end.dur;
        if (eu >= 0 && eu < 1) { var es = C.end.shock; floor(ctx, "shock", lerp(es.r[0], es.r[1], easeOut(eu)), es.alpha * (1 - eu), 0); }
      }
    } catch (e) { stats.errs++; if (stats.errs < 3 && w.console) console.warn("kilnflame ground", e); try { ctx.restore(); } catch (_) {} }
    ctx.globalCompositeOperation = op; ctx.globalAlpha = a0;
    stats.last = performance.now() - t0; stats.drawImage += cnt;
  }
  function air(ctx, g, s, state, lift) {
    if (!state || !state.player || !state.world || !C || !on()) return;
    var t0 = performance.now(), op = ctx.globalCompositeOperation, a0 = ctx.globalAlpha; cnt = 0; lift = lift || 0;
    try {
      var visible = st.active || now - st.endT < C.end.dur || now - st.burstT < C.burst.dur;
      st.lift = lift; var low = lvl() === 1, S = s, feetY = B.oy - lift * 0.5, tiles = (w.abRealHeightTiles && w.abRealHeightTiles()) || 1.33;
      if (visible) {
        ctx.globalCompositeOperation = "lighter";
        if (st.active) {
          tongues(ctx, state, lift, S, false);
          if (!low && C.low.embers !== false) {
            var E = C.wreath.embers, al = wreathAlpha(); emAcc += dt * E.rate * al;
            while (emAcc >= 1) { emAcc -= 1; var a = Math.random() * TAU, r = Math.random() * E.spreadR; spawnEmber(B.ox + (B.ex * Math.cos(a) + B.fx * Math.sin(a)) * r, feetY + (B.ey * Math.cos(a) + B.fy * Math.sin(a)) * r - S * 0.15, -rr(E.rise) * S, E.sway * S, rr(E.life), rr(E.size)); }
          }
        }
        /* activation burst */
        var Bc = C.burst, bt = now - st.burstT;
        if (bt >= 0 && bt < Bc.dur * 1.3) {
          var bu = bt / Bc.dur, F = Bc.flash, fu = clamp01(bt / F.upto);
          if (fu < 1) { var fz = lerp(F.size[0], F.size[1], easeOut(fu)) * S; ctx.save(); ctx.translate(B.ox, feetY - F.chestY * tiles * S); ctx.rotate(bt * F.spin); img(ctx, F.sprite, 0, 0, fz, fz, F.alpha * (1 - fu)); ctx.restore(); }
          var TG = Bc.tongues, nT = low ? C.low.burstTongues : TG.n;
          for (var i = 0; i < nT; i++) {
            var an = (i / nT) * TAU + 0.3, uu = clamp01((bt - (i % 3) * TG.stagger * 0.5) / Bc.dur); if (uu <= 0 || uu >= 1) continue;
            var reach = TG.reach * (TG.ringStart + (1 - TG.ringStart) * easeOut(uu)), dx = Math.cos(an) * reach, dy = Math.sin(an) * reach;
            var hh = TG.h[0] + (TG.h[1] - TG.h[0]) * Math.sin(uu * Math.PI) * (0.8 + 0.2 * Math.sin(i * 2.1)), ww = TG.w * (0.6 + 0.5 * Math.sin(uu * Math.PI));
            var px = B.ox + B.ex * dx + B.fx * dy, py = feetY + B.ey * dx + B.fy * dy;
            tongue(ctx, "flame" + (i & 3), px, py, ww * S * 0.9, hh * S, Math.cos(an) * 0.22, TG.alpha * (1 - uu * uu));
          }
          if (!low && !st.embersDone) { st.embersDone = true; for (var k = 0; k < Bc.embers; k++) { var ak = Math.random() * TAU; spawnEmber(B.ox, feetY - S * 0.4, -S * (0.8 + Math.random() * 1.8), S * (0.6 + Math.random() * 1.2), 0.5 + Math.random() * 0.5, 0.08 + Math.random() * 0.1); } }
        } else st.embersDone = false;
        /* end puff */
        var et = now - st.endT;
        if (et >= 0 && et < C.end.dur) {
          var eu = et / C.end.dur, EN = C.end, nE = low ? 3 : EN.tongues;
          if (st.pendEnd) { st.pendEnd = false; if (!low) for (var m = 0; m < EN.embers; m++) spawnEmber(B.ox + (Math.random() - 0.5) * S * 0.5, feetY - S * 0.4, -S * (0.5 + Math.random()), S * 0.5, 0.4 + Math.random() * 0.4, 0.07 + Math.random() * 0.08); }
          for (var q = 0; q < nE; q++) {
            var an2 = q / nE * TAU + 0.5, r2 = 0.38, ddx = Math.cos(an2) * r2, ddy = Math.sin(an2) * r2;
            var h2 = (0.95 - 0.55 * eu) * S, rise = EN.rise * S * easeOut(eu);
            tongue(ctx, "flame" + (q & 3), B.ox + B.ex * ddx + B.fx * ddy, feetY + B.ey * ddx + B.fy * ddy - rise * 0.5, 0.4 * S * (1 - 0.5 * eu), h2, 0, EN.alpha * (1 - eu) * (1 - eu));
          }
        }
        drawEmbers(ctx, S, 1);
      }
    } catch (e) { stats.errs++; if (stats.errs < 3 && w.console) console.warn("kilnflame air", e); try { ctx.restore(); } catch (_) {} }
    ctx.globalCompositeOperation = op; ctx.globalAlpha = a0;
    stats.last += performance.now() - t0; stats.drawImage += cnt;
    if (st.active || now - st.endT < C.end.dur) { stats.frames++; stats.msSum += stats.last; if (stats.last > stats.msMax) stats.msMax = stats.last; }
  }
  function rr(v) { return Array.isArray(v) ? v[0] + Math.random() * (v[1] - v[0]) : v; }

  /* colours the tree code uses for the ult's own rings/particles (so they are blue too) */
  function color(k, dflt) { var c = cfg(); return (c && c.enabled !== false && !OFF && c.ringColors && c.ringColors[k]) || dflt; }

  load();
  w.ABKilnFlame = {
    ground: ground, air: air, color: color, on: on, cfg: cfg,
    slow: function (k) { SCALE = k == null ? 1 : Math.max(0, +k); },
    setOn: function (v) { OFF = !v; }, force: function (v) { FORCE = v; },
    stats: function () { return { frames: stats.frames, avgMs: stats.frames ? +(stats.msSum / stats.frames).toFixed(3) : 0, maxMs: +stats.msMax.toFixed(3), lastMs: +stats.last.toFixed(3), draws: stats.drawImage, bursts: stats.bursts, ends: stats.ends, errs: stats.errs, active: st.active, embers: EM.filter(function (e) { return e.a; }).length }; },
    resetStats: function () { stats.frames = 0; stats.msSum = 0; stats.msMax = 0; stats.drawImage = 0; },
    ready: function () { return OK; }
  };
})(window);
