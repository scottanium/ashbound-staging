/* Ashbound r15 skillfx: every active skill gets its own cast pose, VFX signature, impact and (for buffs) a hero aura,
   plus a buff row by the life orb, "use it now" cues on skill buttons, and enemy wind-up cues.
   All per-skill numbers and looks live in data/skill-fx.json; this file only knows how to draw shape kinds.
   Hooks (index.html): Hi -> pre/post, world draw -> ground()/air(), abPose -> pose(), gd -> heroLift(),
   combat:hit payload carries .fx, er() -> warnElite(), al() leap -> leapWind().
   Performance: fixed particle pool (cap from data, lower on low FX), pooled shape list with a cap, baked glow sprites,
   no per-frame allocation in the draw loops. Low FX: ASHBOUND_CONFIG.LOW_FX, ?lowfx=1, localStorage ashbound.lowfx=1,
   or Settings > Particles "low"; Particles "off" keeps shapes only. */
(function (w) {
  "use strict";
  var D = null, loadFailed = false, errs = 0;
  var FX = [], FXCAP = 48;
  var P = [], PCAP = 0, PI_ = 0;
  var now = 0, lastNow = 0, dt = 0, SCALE = 1, maxLive = 0;
  var lastCast = null;
  var hitBudget = 0;
  var glow = {};
  var B = { ox: 0, oy: 0, ex: 0, ey: 0, fx: 0, fy: 0, s: 1 };
  var CTX = null, G = null, S = 1, LIFT = 0, ST = null;
  var stats = { drawn: 0, projDrawn: 0, casts: 0, impacts: 0, spawned: 0, dropped: 0, poses: 0, ready: 0, auras: 0, wind: 0, lastFrameMs: 0 };
  var forcedLow = null, CUR = null, BYID = {};
  var TAU = Math.PI * 2;

  /* ---------- data ---------- */
  function load() {
    try {
      fetch("data/skill-fx.json").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (d) { D = d; FXCAP = (d.caps && d.caps.shapes) || 48; prewarm(); }).catch(function () { loadFailed = true; });
    } catch (e) { loadFailed = true; }
  }
  /* bake every palette's glow sprite while idle, so the first cast of a colour doesn't hitch mid-fight */
  function prewarm() {
    var go = function () { try { var ps = D.palettes || {}; for (var k in ps) { if (ps[k].glow) glowSprite(ps[k].glow); if (ps[k].main) glowSprite(ps[k].main); } } catch (e) {} };
    if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 3000 }); else setTimeout(go, 1500);
  }
  load();
  function ready() { return !!D; }
  function skillDef(id) { return D && D.skills ? D.skills[id] || null : null; }
  function pal(k) {
    if (!D) return null;
    if (k && typeof k === "object") return k;
    return (D.palettes && D.palettes[k]) || (D.palettes && D.palettes.steel) || { core: "#fff", main: "#ddd", edge: "#888", glow: "#fff" };
  }
  function col(p, c) { return !c ? p.main : (p[c] || c); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function rr(v, d) { return Array.isArray(v) ? rnd(v[0], v[1]) : (v == null ? d : v); }

  /* ---------- level: 2 full, 1 low, 0 shapes only ---------- */
  var LV = -1;
  function level() { if (LV < 0) LV = calcLevel(); return LV; }
  function calcLevel() {
    if (!D) return 0;
    var st = w.ASHBOUND && w.ASHBOUND.state, set = st && st.settings || {};
    if (set.particles === "off") return 0;
    if (forcedLow != null) return forcedLow ? 1 : 2;
    var C = w.ASHBOUND_CONFIG || {};
    if (C.LOW_FX) return 1;
    try { if (/(?:^|[?&])lowfx=1(?:&|$)/.test(location.search || "")) return 1; if (localStorage.getItem("ashbound.lowfx") === "1") return 1; } catch (e) {}
    if (set.lowFx || set.particles === "low") return 1;
    return 2;
  }
  function on() { return !!D && !loadFailed && errs < 25; }
  function caps() {
    var c = (D && D.caps) || {}, L = level();
    return { particles: L === 2 ? (c.particles || 180) : L === 1 ? (c.particlesLow || 60) : 0, shapes: L === 2 ? (c.shapes || 48) : (c.shapesLow || 20),
      impactsPerFrame: L === 2 ? (c.impactsPerFrame || 6) : (c.impactsPerFrameLow || 2) };
  }

  /* ---------- glow sprites (baked once per colour) ---------- */
  function glowSprite(color) {
    var g = glow[color]; if (g) return g;
    var c = document.createElement("canvas"); c.width = c.height = 64;
    var x = c.getContext("2d"), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, color); gr.addColorStop(0.3, color); gr.addColorStop(0.62, rgbaHex(color, 0.42)); gr.addColorStop(1, rgbaHex(color, 0)); /* r347 feathered falloff */
    x.globalAlpha = 1; x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    glow[color] = c; return c;
  }
  function drawGlow(ctx, sx, sy, rad, color, alpha) {
    if (level() < 2 || rad <= 0.5 || alpha <= 0.01) return;
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(glowSprite(color), sx - rad, sy - rad, rad * 2, rad * 2); ctx.restore();
  }

  /* ---------- r75 (TTPC-153) painted FX art ----------
     data/skill-fx-art.json lists skills whose code-drawn shapes/particles are swapped for soft-alpha painted sprites from one
     small webp atlas (assets/fx/ember-fx.webp). Per skill: "replace" (shape kind -> sprite layers), "add" (extra art-only
     shapes, same "at" rules as skill-fx.json), "impact" (art shapes at each hit), "kinds" (particle kind remap to painted
     particles), "proj" (painted projectile). Until the atlas loads, or with ?fxart=0, the old code shapes draw as before.
     Low FX (level 1) keeps the main sprites but drops afterimages and layers marked "fancy"; particles keep the same pool/cap. */
  var A = null, AIMG = null, AOK = false, artStats = { layers: 0, sprites: 0 }, lastAuraBox = null;
  function loadArt() {
    try {
      if (/(?:^|[?&])fxart=0(?:&|$)/.test(location.search || "")) return;
      fetch("data/skill-fx-art.json").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
        if (!d || d.enabled === false || !d.atlas || !d.sprites) return;
        A = d; var im = new Image(); im.decoding = "async"; im.onload = function () { AOK = true; }; im.src = d.atlas.src; AIMG = im;
        loadPlateArt(d);
      }).catch(function () {});
    } catch (e) {}
  }
  loadArt();
  function artSkill(id) { return AOK && id && A.skills ? A.skills[id] || null : null; }
  function sprRect(name, seed) {
    var S_ = A.sprites, r = S_[name]; if (r) return r;
    var v = A.variants && A.variants[name]; if (v && v.length) return S_[v[Math.abs(Math.floor(seed || 0)) % v.length]] || null;
    return null;
  }
  function artEnv(p, L) {
    var t0 = L.t ? L.t[0] : 0, t1 = L.t ? L.t[1] : 1; if (p < t0 || p > t1) return null;
    var q = (p - t0) / Math.max(1e-3, t1 - t0), fi = L.fadeIn == null ? 0.1 : L.fadeIn, fo = L.fadeOut == null ? 0.55 : L.fadeOut;
    var a = q < fi ? q / fi : q > fo ? Math.max(0, 1 - (q - fo) / Math.max(1e-3, 1 - fo)) : 1;
    return { q: q, a: a * (L.alpha == null ? 1 : L.alpha) };
  }
  function sweepClip(ctx, f, p, R, L) {
    var o = f.o, arc = (L && L.arc) || o.arc || 1.2, sw = o.sweep || 1, a0 = -arc / 2 * sw, head = a0 + arc * sw * ease(p / 0.42), tail = L && L.keepTail ? a0 : a0 + arc * sw * ease((p - 0.2) / 0.6);
    var lo = Math.min(head, tail) - 0.08, hi = Math.max(head, tail) + 0.08;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, lo, hi); ctx.closePath(); ctx.clip();
  }
  /* r399 finish: existing painted lightning, baked once and feathered to the skill's actual cone. */
  var coneCache = {};
  function coneArt(L, arc) {
    var key = L.sprite + "|" + arc.toFixed(3);
    if (coneCache[key]) return coneCache[key];
    var c = document.createElement("canvas"), cw = 384, ch = 512, Y = 0.75;
    c.width = cw; c.height = ch;
    var x = c.getContext("2d", { willReadFrequently: true });
    function ring(name, radius, alpha, rot, stops) {
      var rc = sprRect(name, 0); if (!rc) return;
      x.save(); x.setTransform(cw, 0, 0, ch / (2 * Y), 0, ch / 2); x.rotate(rot || 0);
      x.globalAlpha = alpha; x.globalCompositeOperation = "source-over";
      if (stops) x.drawImage(tintCanvas(AIMG, rc[0], rc[1], rc[2], rc[3], stops), -radius, -radius, 2 * radius, 2 * radius);
      else x.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], -radius, -radius, 2 * radius, 2 * radius);
      x.restore();
    }
    var violet = [[0, [95, 45, 190]], [0.45, [155, 80, 245]], [1, [218, 155, 255]]];
    var gold = [[0, [190, 105, 35]], [0.5, [255, 185, 65]], [1, [255, 235, 165]]];
            ring(L.sprite, 1.30, 1, 0, null);
    ring(L.sprite, 1.25, 0.8, -0.75, null);
    ring(L.sprite, 0.91, 0.95, -0.25, gold);
    ring(L.sprite, 0.65, 0.78, -0.45, null);
    ring(L.sprite, 0.39, 0.70, -0.20, gold);
    var id = x.getImageData(0, 0, cw, ch), dt2 = id.data, half = arc / 2;
    function sm(a, b, v) { var t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }
    for (var j = 0; j < ch; j++) for (var i = 0; i < cw; i++) {
      var k = (j * cw + i) * 4 + 3; if (!dt2[k]) continue;
      var px = (i + 0.5) / cw, py = ((j + 0.5) / ch * 2 - 1) * Y;
      var rr = Math.hypot(px, py), an = Math.abs(Math.atan2(py, px));
      dt2[k] *= (1 - sm(half * 0.70, half, an)) * (1 - sm(0.88, 0.99, rr)) * sm(0.04, 0.20, rr);
    }
    x.putImageData(id, 0, 0);
    return coneCache[key] = c;
  }

  function artLayer(ctx, f, L, p, aMul) {
    var e = artEnv(p, L); if (!e || e.a <= 0.01) return;
    var rc = sprRect(L.sprite, f.seed + (L.seedOff || 0)); if (!rc) return;
    var u = L.rel === false ? 1 : f.r, sz = L.size || [1, 1], g = L.grow ? L.grow[0] + (L.grow[1] - L.grow[0]) * ease(e.q / (L.growT || 1)) : 1;
    var wd = sz[0] * u * g, ht = sz[1] * u * g, age = Math.max(0, now - f.t0);
    ctx.save(); ctx.globalCompositeOperation = L.blend === "over" ? "source-over" : "lighter"; ctx.globalAlpha = Math.min(1, e.a * (aMul == null ? 1 : aMul));
    if ((L.plane || "ground") === "ground") {
      gBegin(ctx, f.x, f.y, (L.z || 0) * S); ctx.rotate((L.face === false ? 0 : f.ang) + (L.rot || 0) + (L.spin || 0) * age);
      if (L.coneMask) {
        var coneR = f.r * g;
        var coneImg = coneArt(L, f.o.arc || 1.4);
        ctx.drawImage(coneImg, 0, -0.75 * coneR, coneR, 1.5 * coneR);
        ctx.restore(); ctx.restore(); artStats.sprites++; return;
      }
      if (L.reveal === "sweep") sweepClip(ctx, f, p, u * 3, L);
      if (L.off) ctx.translate(L.off[0] * u, L.off[1] * u);
      if (L.imgRot) ctx.rotate(L.imgRot);
      if (L.flip && (f.o.sweep || 1) < 0) ctx.scale(-1, 1);
      ctx.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], -wd / 2, -ht / 2, wd, ht);
      ctx.restore(); /* gBegin's own save */
    } else {
      var pt;
      if (L.motion === "drop") { /* v91n: straight down onto the point (an anvil): height dropH tiles x (1 - q^2) over the first fallT share of the layer, then it sits */
        var dq = Math.min(1, e.q / (L.fallT || 0.4)); pt = scr(f.x, f.y, (L.z || 0) + (1 - dq * dq) * (L.dropH || 3.5));
        ctx.translate(pt.x, pt.y - LIFT * 0.35 - (L.bottom ? ht * S * 0.5 * L.bottom : 0)); ctx.rotate(L.rot || 0);
        if (L.landSq && dq >= 1) { var sk0 = Math.max(0, 1 - (e.q - (L.fallT || 0.4)) / 0.12); ctx.scale(1 + L.landSq * sk0 * 0.6, 1 - L.landSq * sk0); }
      } else if (L.motion === "fall") {
        var fa = Math.min(1, p / (L.fallT || 0.4)), a = scr(f.x - (1 - fa) * 1.2, f.y - (1 - fa) * 0.6, (1 - fa) * 6), b = scr(f.x, f.y, 0);
        pt = a; ctx.translate(pt.x, pt.y - LIFT); ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x) + (L.rot || 0));
      } else if (L.orient === "face") {
        /* upright crescent turned toward the swing: rotate in screen space, squash a little so it sits in the iso view */
        var sq = L.squash || 0.62, ca = Math.cos(f.ang), sa = Math.sin(f.ang), dx = ca * B.ex + sa * B.fx, dy = ca * B.ey + sa * B.fy;
        pt = scr(f.x, f.y, L.z || 0); ctx.translate(pt.x, pt.y - LIFT * 0.35); ctx.scale(1, sq); ctx.rotate(Math.atan2(dy / sq, dx) + (L.rot || 0));
        if (L.reveal === "sweep") sweepClip(ctx, f, p, u * 3 * S, L);
        if (L.off) ctx.translate(L.off[0] * u * S, L.off[1] * u * S);
        if (L.imgRot) ctx.rotate(L.imgRot);
        if (L.flip && (f.o.sweep || 1) < 0) ctx.scale(-1, 1);
      } else { pt = scr(f.x, f.y, L.z || 0); ctx.translate(pt.x, pt.y - LIFT * 0.35); ctx.rotate((L.rot || 0) + (L.spin || 0) * age); }
      var ax = L.ax == null ? 0.5 : L.ax, ay = L.ay == null ? 0.5 : L.ay;
      ctx.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], -wd * S * ax, -ht * S * ay, wd * S, ht * S);
    }
    ctx.restore(); artStats.sprites++;
  }
  /* draws the art layers of one shape for this pass ("g" ground, "a" air); afterimages trail behind at lower alpha */
  function drawArt(ctx, f, layers, p, pass) {
    var L2 = level();
    for (var i = 0; i < layers.length; i++) {
      var L = layers[i]; if ((L.pass || ((L.plane || "ground") === "screen" ? "a" : "g")) !== pass) continue;
      if (L.fancy && L2 < 2) continue;
      artStats.layers++;
      if (L.ghosts && L2 === 2) for (var gI = L.ghosts; gI >= 1; gI--) { var gp = p - gI * (L.ghostLag || 0.08); if (gp > 0) artLayer(ctx, f, L, gp, Math.pow(L.ghostFade || 0.45, gI)); }
      artLayer(ctx, f, L, p, 1);
    }
  }
  function drawArtProj(ctx, AP, b, sx, sy, ang, tr, R) {
    var rc = sprRect(AP.sprite, 0), tc = sprRect(AP.trail || "flare", 0), gc = sprRect(AP.glow || "flare", 0);
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    if (tc && tr.length >= 4) for (var j = 0; j < tr.length - 2; j += 2) { var a = j / tr.length, ts = R * (AP.trailSize || 2.4) * (0.35 + a * 0.65); ctx.globalAlpha = a * (AP.trailAlpha || 0.55); ctx.drawImage(AIMG, tc[0], tc[1], tc[2], tc[3], tr[j] - ts, tr[j + 1] - ts, ts * 2, ts * 2); }
    if (gc) { var gs = R * (AP.glowSize || 4.5) * (0.92 + Math.sin(now * 23 + b.x) * 0.08); ctx.globalAlpha = AP.glowAlpha || 0.6; ctx.drawImage(AIMG, gc[0], gc[1], gc[2], gc[3], sx - gs, sy - gs, gs * 2, gs * 2); }
    ctx.restore();
    if (rc) { var wd = R * (AP.size ? AP.size[0] : 6), ht = R * (AP.size ? AP.size[1] : 3); ctx.save(); ctx.globalCompositeOperation = AP.blend === "lighter" ? "lighter" : "source-over"; ctx.translate(sx, sy); ctx.rotate(ang); ctx.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], -wd * (AP.anchor || 0.78), -ht / 2, wd, ht); ctx.restore(); }
    artStats.sprites += 2;
  }
  /* v90j2: painted hero aura (Ash Ward dome). data/skill-fx-art.json "auras"[buffId]; returns false to fall back to the code-drawn shell.
     Sits in front of the hero, mostly transparent in the middle, glows at the rim; brightness follows the remaining absorb; level 1 (low fx) skips the shimmer layer. */
  function artAuraDraw(ctx, b, base, pulse) {
    var AU = AOK && A.auras ? A.auras[b.id] : null; if (!AU || level() < 1) return false;
    var rc = sprRect(AU.sprite, 0); if (!rc) return false;
    var frac = b.absorbMax ? Math.max(0, Math.min(1, b.absorb / b.absorbMax)) : 1, mf = AU.minFrac == null ? 0.5 : AU.minFrac;
    var al = (AU.alpha == null ? 0.6 : AU.alpha) * (mf + (1 - mf) * frac) * (0.88 + 0.12 * pulse);
    if (AU.lowFlickerBelow && frac < AU.lowFlickerBelow) al *= 0.7 + 0.3 * Math.sin(now * 17);
    var br = level() === 2 && AU.breathe ? 1 + Math.sin(now * (AU.breatheRate || 2.4)) * AU.breathe : 1;
    var wd, ht, cx = base.x, cy, footIn, tiles = null;
    if (AU.fromHero) {
      /* v90j3: size from the real hero's foot-to-crown (heightTiles), plus a little margin, feet inside the base */
      tiles = (w.abRealHeightTiles && w.abRealHeightTiles()) || AU.heroTiles || 1.33;
      ht = S * tiles * (AU.heightMul == null ? 1.22 : AU.heightMul) * br;
      wd = S * tiles * (AU.widthMul == null ? 1.28 : AU.widthMul) * br;
      footIn = S * (AU.footPad == null ? 0.12 : AU.footPad);
      if (AU.groundBelow != null) {
        /* v90o: anchor on the GROUND RING (base.y), not the lifted sprite: the dome's visible bottom sits groundBelow tiles under the ring centre
           (sprite padBottom = transparent share of the sprite under the rim), so the bubble wraps the feet and the ring */
        cy = base.y + S * AU.groundBelow + ht * (AU.padBottom || 0) - ht / 2;
      } else cy = base.y - ht / 2 + footIn - LIFT * 0.5;
    } else {
      wd = S * AU.size[0] * br; ht = S * AU.size[1] * br;
      cy = base.y - S * (AU.cy == null ? 0.58 : AU.cy) - LIFT * 0.5;
    }
    lastAuraBox = { id: b.id, x: cx - wd / 2, y: cy - ht / 2, w: wd, h: ht, tiles: tiles, S: S, head: tiles ? base.y - LIFT * 0.5 - tiles * S : null, feet: tiles ? base.y - LIFT * 0.5 : null, ground: base.y };
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = Math.min(1, al);
    ctx.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], cx - wd / 2, cy - ht / 2, wd, ht);
    var sh = AU.shimmer;
    if (sh && level() === 2) {
      var sy = Math.sin(now * (sh.rate || 3)), sc = sh.scale || 0.93;
      ctx.globalAlpha = Math.min(1, al * (sh.alpha || 0.3) * (0.6 + 0.4 * sy * sy));
      ctx.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], cx - wd * sc / 2, cy - ht * sc / 2 + sy * S * (sh.dy || 0.04), wd * sc, ht * sc);
    }
    ctx.restore(); artStats.sprites++; return true;
  }

  /* v91n: painted GROUND aura (Vigil's range ring that stays on the hero): data/skill-fx-art.json auras[buffId] {plane:"ground", sprite, fit, alpha, spin, fadeIn, fadeLast, fill:{rgb,alpha}}.
     R = the real gameplay radius in tiles, the sprite's outer line (0.97 of its half width) is fitted onto it (fit x R x 2 wide). Soft ash fill inside, never a hard disc. Returns false = caller draws the old code ring. */
  function artGroundAura(ctx, b, R, pulse, pl) {
    var AU = AOK && A.auras ? A.auras[b.id] : null; if (!AU || AU.plane !== "ground" || level() < 1) return false;
    var rc = sprRect(AU.sprite, 0); if (!rc) return false;
    if (b._fxT0 == null || b.remaining > (b._fxRem || 0) + 0.3) b._fxT0 = now; b._fxRem = b.remaining; /* a recast (remaining jumps up) restarts the fade-in */
    var age = now - b._fxT0, wd = 2 * R * (AU.fit == null ? 1 : AU.fit), fa = Math.min(1, b.remaining / (AU.fadeLast || 1)) * Math.min(1, age / (AU.fadeIn || 0.01));
    gBegin(ctx, pl.x, pl.y, 0); ctx.globalCompositeOperation = "lighter";
    if (AU.fill && level() === 2) {
      var g = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, R); g.addColorStop(0, "rgba(" + AU.fill.rgb + ",0)"); g.addColorStop(0.92, "rgba(" + AU.fill.rgb + "," + AU.fill.alpha + ")"); g.addColorStop(1, "rgba(" + AU.fill.rgb + ",0)");
      ctx.globalAlpha = fa * (0.85 + 0.15 * pulse); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
    }
    ctx.rotate(age * (AU.spin || 0)); ctx.globalAlpha = Math.min(1, (AU.alpha == null ? 0.6 : AU.alpha) * fa * (0.88 + 0.12 * pulse));
    ctx.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], -wd / 2, -wd / 2, wd, wd);
    ctx.restore(); artStats.sprites++; return true;
  }

  /* painted particles: soft sprites instead of square chips */
  function drawArtParticle(ctx, q, sx, sy, al, sz) {
    var k = q.k, rc, life = 1 - q.t / q.m;
    if (k === "art_flame") {
      rc = sprRect("flame", q.si); if (!rc) return; var h = sz * 5.2 * (1.1 - life * 0.6), wv = h * 0.62;
      ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = al; ctx.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], sx - wv / 2, sy - h * 0.8, wv, h);
    } else if (k === "art_smoke") {
      rc = sprRect("smoke", q.si); if (!rc) return; var sw2 = sz * (5 + life * 7), sh2 = sw2 * 0.7;
      ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = al * 0.5; ctx.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], sx - sw2 / 2, sy - sh2 / 2, sw2, sh2);
    } else if (k === "art_spark") {
      rc = sprRect("streak", 0); if (!rc) return; var vx = q.vx * S * 0.05, vy = q.vy * S * 0.03 - q.vz * S * 0.04, ln = Math.max(sz * 3, Math.hypot(vx, vy) * 1.6), th = Math.max(2, sz * 1.1);
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = al; ctx.translate(sx, sy); ctx.rotate(Math.atan2(vy, vx)); ctx.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], -ln, -th / 2, ln, th); ctx.restore();
    } else {
      rc = sprRect("flare", 0); if (!rc) return; var ms = sz * 3.4;
      ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = al; ctx.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], sx - ms / 2, sy - ms / 2, ms, ms);
    }
    ctx.globalCompositeOperation = "source-over"; artStats.sprites++;
  }

  /* ---------- particles (fixed pool) ---------- */
  function ensurePool() {
    var cap = caps().particles;
    if (cap === PCAP) return;
    PCAP = cap; P.length = 0;
    for (var i = 0; i < cap; i++) P.push({ a: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, m: 1, sz: 2, c: "#fff", k: "spark", gr: 0, dr: 0, lit: false, rot: 0, si: 0 });
    PI_ = 0;
  }
  var bodyFx = null;
  function emit(spec, x, y, z, ang, p, mul, eid) {
    if (!spec || !PCAP) return;
    var kind = spec.kind || "spark", AK = artSkill(eid || CUR); if (AK && AK.kinds && AK.kinds[kind]) kind = AK.kinds[kind];
    var n = Math.round(rr(spec.n, 6) * (mul || 1) * (level() === 1 ? 0.4 : 1));
    var spread = spec.spread == null ? TAU : spec.spread;
    for (var i = 0; i < n; i++) {
      var q = P[PI_]; PI_ = (PI_ + 1) % PCAP;
      if (q.a) stats.dropped++;
      var a = spread >= TAU ? Math.random() * TAU : (ang || 0) + (Math.random() - 0.5) * spread;
      var sp = rr(spec.speed, 2), ring = spec.ring ? rr(spec.ring, 0) : 0;
      q.a = true; q.x = x + Math.cos(a) * ring; q.y = y + Math.sin(a) * ring; q.z = (z || 0) + rr(spec.z, 0);
      q.vx = Math.cos(a) * sp; q.vy = Math.sin(a) * sp; q.vz = rr(spec.up, 0);
      q.m = q.t = rr(spec.life, 0.5); q.sz = rr(spec.size, 2.5);
      var cs = spec.colors || ["main"]; q.c = col(p, cs[(Math.random() * cs.length) | 0]);
      q.k = kind; q.si = (Math.random() * 4) | 0; q.gr = spec.gravity == null ? 0 : spec.gravity; q.dr = spec.drag == null ? 1.5 : spec.drag;
      q.lit = spec.lit !== false; q.rot = Math.random() * TAU; q.body = bodyFx;
      stats.spawned++;
    }
  }
  function stepParticles() {
    for (var i = 0; i < PCAP; i++) {
      var q = P[i]; if (!q.a) continue;
      q.t -= dt; if (q.t <= 0) { q.a = false; continue; }
      var f = Math.max(0, 1 - q.dr * dt);
      q.vx *= f; q.vy *= f; q.vz = q.vz * f - q.gr * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z = Math.max(0, q.z + q.vz * dt); q.rot += dt * 6;
    }
  }
  function drawParticles(ctx) {
    var lit = level() === 2;
    for (var i = 0; i < PCAP; i++) {
      var q = P[i]; if (!q.a) continue;
      var o = G(q.x, q.y), sx = o.x, sy = o.y - LIFT * 0.35 - q.z * S * 0.8 - (q.body && w.abEnemyLift ? w.abEnemyLift(q.body, S) : 0), al = Math.max(0, Math.min(1, q.t / q.m * 1.4)), sz = q.sz;
      ctx.globalAlpha = al;
      if (q.k.charCodeAt(0) === 97 && q.k.indexOf("art_") === 0) { if (AOK) drawArtParticle(ctx, q, sx, sy, al, sz); continue; }
      if (q.k === "ember" || q.k === "mote") {
        if (lit && q.lit) drawGlow(ctx, sx, sy, sz * 3.2, q.c, al * 0.7);
        ctx.fillStyle = q.c; ctx.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
      } else if (q.k === "spark") {
        var vx = q.vx * S * 0.05, vy = q.vy * S * 0.05 * 0.6 - q.vz * S * 0.04;
        ctx.strokeStyle = q.c; ctx.lineWidth = Math.max(1, sz * 0.5); ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - vx, sy - vy); ctx.stroke();
      } else if (q.k === "shard") {
        ctx.fillStyle = q.c; ctx.save(); ctx.translate(sx, sy); ctx.rotate(q.rot); ctx.beginPath();
        ctx.moveTo(0, -sz * 1.4); ctx.lineTo(sz * 0.5, 0); ctx.lineTo(0, sz * 1.4); ctx.lineTo(-sz * 0.5, 0); ctx.closePath(); ctx.fill(); ctx.restore();
      } else if (q.k === "note") {
        ctx.fillStyle = q.c; ctx.font = "700 " + Math.round(sz * 4) + "px Georgia, serif"; ctx.textAlign = "center"; ctx.fillText(q.rot % 2 < 1 ? "\u266A" : "\u266B", sx, sy);
      } else if (q.k === "puff") {
        ctx.globalAlpha = al * 0.35; ctx.fillStyle = q.c; ctx.beginPath(); ctx.arc(sx, sy, sz * (1.8 - al * 0.8), 0, TAU); ctx.fill();
      } else if (q.k === "drop") {
        ctx.fillStyle = q.c; ctx.beginPath(); ctx.arc(sx, sy, sz * 0.6, 0, TAU); ctx.fill();
      } else if (q.k === "thorn") {
        ctx.fillStyle = q.c; ctx.save(); ctx.translate(sx, sy); ctx.rotate(q.rot); ctx.beginPath(); ctx.moveTo(0, -sz * 1.6); ctx.lineTo(sz * 0.45, sz * 0.6); ctx.lineTo(-sz * 0.45, sz * 0.6); ctx.closePath(); ctx.fill(); ctx.restore();
      } else if (q.k === "zap") {
        ctx.strokeStyle = q.c; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(sx, sy);
        ctx.lineTo(sx + rnd(-1, 1) * sz * 2, sy + rnd(-1, 1) * sz * 2); ctx.lineTo(sx + rnd(-1, 1) * sz * 3, sy + rnd(-1, 1) * sz * 3); ctx.stroke();
      } else if (q.k === "flake") {
        ctx.fillStyle = q.c; ctx.save(); ctx.translate(sx, sy); ctx.rotate(q.rot); ctx.fillRect(-sz / 2, -sz / 2, sz, sz); ctx.restore();
      } else { ctx.fillStyle = q.c; ctx.fillRect(sx - sz / 2, sy - sz / 2, sz, sz); }
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- ground basis (exact projection of the world plane, ISO or flat) ---------- */
  function basis(g, s, st) {
    var px = st.player ? st.player.x : 0, py = st.player ? st.player.y : 0;
    var o = g(px, py), a = g(px + 1, py), b = g(px, py + 1);
    B.ex = a.x - o.x; B.ey = a.y - o.y; B.fx = b.x - o.x; B.fy = b.y - o.y; B.s = s;
  }
  function gBegin(ctx, x, y, zPx) {
    var o = G(x, y); ctx.save(); ctx.translate(o.x, o.y - (zPx || 0)); ctx.transform(B.ex, B.ey, B.fx, B.fy, 0, 0);
  }
  function scr(x, y, z) { var o = G(x, y); return { x: o.x, y: o.y - (z || 0) * S * 0.8 }; }

  /* ---------- shapes ---------- */
  function alloc() {
    var c = caps().shapes;
    if (FX.length >= c) { FX.shift(); stats.dropped++; }
    var f = { k: "", x: 0, y: 0, x2: 0, y2: 0, ang: 0, r: 1, t0: 0, dur: 0.4, p: null, o: null, seed: Math.random() * 1000, done: false, fol: false };
    FX.push(f); return f;
  }
  var FXSCALE = 1;
  function addShape(sh, x, y, ang, p, extra) {
    var f = alloc();
    f.k = sh.k; f.x = x; f.y = y; f.ang = ang + (sh.rot || 0); f.r = (sh.r == null ? 1 : sh.r) * (FXSCALE || 1); f.dur = sh.dur || 0.4; f.t0 = now + (sh.delay || 0);
    f.p = sh.pal ? pal(sh.pal) : p; f.o = sh; f.fol = !!sh.follow; f.x2 = extra && extra.x2 != null ? extra.x2 : x; f.y2 = extra && extra.y2 != null ? extra.y2 : y;
    f.emitted = false; f.id = CUR;
    return f;
  }
  var GROUND = { nova: 1, ripple: 1, zapring: 1, sigil: 1, scorch: 1, crack: 1, spin: 1, glyph: 1, plant: 1, cloud: 1, fan: 1, link: 1, shout: 1, streak: 1, cone: 1 };
  function ease(p) { return 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 3); }
  function band(ctx, r0, r1, a0, a1) {
    ctx.beginPath(); ctx.arc(0, 0, r1, a0, a1); ctx.arc(0, 0, Math.max(0.01, r0), a1, a0, true); ctx.closePath();
  }
  function jag(ctx, x0, y0, x1, y1, n, amp) {
    ctx.moveTo(x0, y0);
    for (var i = 1; i < n; i++) { var t = i / n; ctx.lineTo(x0 + (x1 - x0) * t + rnd(-amp, amp), y0 + (y1 - y0) * t + rnd(-amp * 0.4, amp * 0.4)); }
    ctx.lineTo(x1, y1);
  }
  function drawShape(ctx, f, layer) {
    var age = now - f.t0; if (age < 0) return;
    stats.drawn++; if (f.id) BYID[f.id] = (BYID[f.id] || 0) + 1;
    var p = Math.min(1, age / f.dur), o = f.o, pl = f.p, st = ST, hero = st.player;
    if (f.fol && hero) { f.x = hero.x; f.y = hero.y; }
    if (!f.emitted) {
      f.emitted = true;
      if (o.emit) emit(o.emit, o.emitAt === "end" ? f.x2 : f.x, o.emitAt === "end" ? f.y2 : f.y, o.emitZ || 0.3, f.ang, pl, 1, f.id);
      if (o.shake && st.settings && st.settings.shake !== false) st.shake = Math.min(6, (st.shake || 0) + o.shake * (level() === 2 ? 1 : 0.6));
    }
    if (f.k === "art") { if (AOK && o.layers) drawArt(ctx, f, o.layers, p, layer); return; }
    var AS = artSkill(f.id), AL = AS && AS.replace && AS.replace[f.k];
    if (AL) { drawArt(ctx, f, AL, p, layer); if (!(AS.keep && AS.keep[f.k])) return; }
    var isG = !!GROUND[f.k];
    if ((layer === "g") !== isG) return;
    if (f.k === "bloodplate") { if (titheCovers()) { titheHide.bloodplate++; return; } drawBloodPlate(ctx, f, p); return; } /* v93i */
    var fade = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3, k = f.k, r = f.r;
    if (f.id === "garden_of_thorns" && (k === "sigil" || k === "plant") && gardenArtOn()) return; /* r348: thin cast circles replaced by the painted Garden bloom */
    if (k === "slash" || k === "cleave" || k === "thrust") {
      var z = (o.z == null ? 0.45 : o.z) * S;
      gBegin(ctx, f.x, f.y, z); ctx.rotate(f.ang);
      if (k === "thrust") {
        var L = r * ease(p / 0.5), wd = (o.w || 0.3) * (1 - p * 0.6);
        ctx.globalAlpha = 0.85 * fade; ctx.fillStyle = col(pl, o.c || "main");
        ctx.beginPath(); ctx.moveTo(0.2, -wd); ctx.lineTo(L, 0); ctx.lineTo(0.2, wd); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = pl.core; ctx.lineWidth = 0.05; ctx.beginPath(); ctx.moveTo(0.25, 0); ctx.lineTo(L * 1.04, 0); ctx.stroke();
        if (o.rings) { for (var ri = 0; ri < o.rings; ri++) { var rp = (p * 1.6 - ri * 0.25); if (rp <= 0 || rp >= 1) continue; ctx.globalAlpha = (1 - rp) * 0.7; ctx.strokeStyle = col(pl, "edge"); ctx.lineWidth = 0.04; ctx.beginPath(); ctx.ellipse(L * rp, 0, 0.08, wd * 1.6 * (1 - rp * 0.5), 0, 0, TAU); ctx.stroke(); } }
      } else {
        var arc = o.arc || 1.2, sw = o.sweep || 1, a0 = -arc / 2 * sw, head = a0 + arc * sw * ease(p / 0.42), tail = a0 + arc * sw * ease((p - 0.2) / 0.6);
        var th = (o.w || 0.25), r1 = r, r0 = r - th;
        var lo = Math.min(head, tail), hi = Math.max(head, tail);
        ctx.globalAlpha = 0.75 * fade; ctx.fillStyle = col(pl, o.c || "main"); band(ctx, r0, r1, lo, hi); ctx.fill();
        if (k === "cleave") { ctx.globalAlpha = 0.45 * fade; ctx.fillStyle = col(pl, "edge"); band(ctx, r0 - th * 0.9, r0 - th * 0.15, lo, hi); ctx.fill(); }
        ctx.globalAlpha = fade; ctx.strokeStyle = pl.core; ctx.lineWidth = 0.045; ctx.beginPath(); ctx.arc(0, 0, r1, lo, hi); ctx.stroke();
        if (o.double) { ctx.globalAlpha = 0.6 * fade; ctx.beginPath(); ctx.arc(0, 0, r1 + 0.18, lo, hi); ctx.stroke(); }
      }
      ctx.restore();
      if (level() === 2 && p < 0.5) { var hs = scr(f.x + Math.cos(f.ang) * r * 0.7, f.y + Math.sin(f.ang) * r * 0.7, (o.z == null ? 0.45 : o.z)); drawGlow(ctx, hs.x, hs.y, S * r * 0.9, pl.glow, 0.45 * (1 - p * 2)); }
      return;
    }
    if (k === "spin") {
      gBegin(ctx, f.x, f.y, (o.z == null ? 0.3 : o.z) * S);
      var turns = o.turns || 1, hd = f.ang + TAU * turns * ease(p / 0.6), tl = hd - Math.min(TAU * 0.95, TAU * turns * 0.8);
      ctx.globalAlpha = 0.7 * fade; ctx.fillStyle = col(pl, o.c || "main"); band(ctx, r - (o.w || 0.3), r, tl, hd); ctx.fill();
      ctx.globalAlpha = 0.9 * fade; ctx.strokeStyle = pl.core; ctx.lineWidth = 0.05; ctx.beginPath(); ctx.arc(0, 0, r, tl, hd); ctx.stroke();
      if (o.ghost) { ctx.globalAlpha = 0.35 * fade; ctx.strokeStyle = col(pl, "edge"); ctx.lineWidth = 0.08; ctx.beginPath(); ctx.arc(0, 0, r * (0.7 + p * 0.5), 0, TAU); ctx.stroke(); }
      ctx.restore(); return;
    }
    if (k === "nova" || k === "zapring" || k === "ripple" || k === "shout" || k === "sigil") {
      gBegin(ctx, f.x, f.y, 0);
      var R = r * ease(p / (o.grow || 0.55));
      if (k === "nova") {
        ctx.globalAlpha = 0.45 * fade; ctx.fillStyle = col(pl, o.fill || "edge"); ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.arc(0, 0, Math.max(0.01, R * (0.55 + p * 0.4)), 0, TAU, true); ctx.fill();
        ctx.globalAlpha = 0.95 * fade; ctx.strokeStyle = col(pl, o.c || "main"); ctx.lineWidth = o.lw || 0.12; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
        if (o.petals) { ctx.fillStyle = pl.core; ctx.globalAlpha = 0.8 * fade; for (var i = 0; i < o.petals; i++) { var a = f.ang + i / o.petals * TAU + p; ctx.beginPath(); ctx.moveTo(Math.cos(a - 0.12) * R * 0.75, Math.sin(a - 0.12) * R * 0.75); ctx.lineTo(Math.cos(a) * (R + 0.35), Math.sin(a) * (R + 0.35)); ctx.lineTo(Math.cos(a + 0.12) * R * 0.75, Math.sin(a + 0.12) * R * 0.75); ctx.closePath(); ctx.fill(); } }
      } else if (k === "zapring") {
        ctx.strokeStyle = col(pl, o.c || "main"); ctx.lineWidth = o.lw || 0.07; ctx.globalAlpha = fade;
        var n = o.n || 28; ctx.beginPath();
        for (var j = 0; j <= n; j++) { var aa = j / n * TAU, rj = R * (j % 2 ? 1 + rnd(-0.12, 0.12) : 1); j ? ctx.lineTo(Math.cos(aa) * rj, Math.sin(aa) * rj) : ctx.moveTo(Math.cos(aa) * rj, Math.sin(aa) * rj); }
        ctx.stroke(); ctx.strokeStyle = pl.core; ctx.lineWidth = 0.03; ctx.stroke();
        if (o.spokes) { ctx.globalAlpha = 0.7 * fade; ctx.beginPath(); for (var sp = 0; sp < o.spokes; sp++) { var as = f.seed + sp / o.spokes * TAU; jag(ctx, Math.cos(as) * 0.3, Math.sin(as) * 0.3, Math.cos(as) * R, Math.sin(as) * R, 5, 0.18); } ctx.stroke(); }
      } else if (k === "ripple") {
        for (var q2 = 0; q2 < (o.rings || 3); q2++) { var pp = p * 1.4 - q2 * 0.18; if (pp <= 0 || pp >= 1) continue; ctx.globalAlpha = (1 - pp) * 0.9; ctx.strokeStyle = q2 ? col(pl, "edge") : col(pl, "main"); ctx.lineWidth = 0.09 * (1 - pp) + 0.02; ctx.beginPath(); ctx.arc(0, 0, r * ease(pp), 0, TAU); ctx.stroke(); }
        ctx.globalAlpha = 0.25 * fade; ctx.fillStyle = col(pl, "edge"); ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
      } else if (k === "shout") {
        ctx.rotate(f.ang); ctx.strokeStyle = col(pl, "main"); ctx.lineWidth = 0.1;
        for (var c3 = 0; c3 < 3; c3++) { var pc = p * 1.3 - c3 * 0.15; if (pc <= 0 || pc >= 1) continue; ctx.globalAlpha = 1 - pc; ctx.beginPath(); ctx.arc(0, 0, r * ease(pc), -0.9, 0.9); ctx.stroke(); }
        ctx.globalAlpha = 0.6 * fade; ctx.beginPath(); ctx.arc(0, 0, R * 0.5, 0, TAU); ctx.stroke();
      } else {
        ctx.rotate(f.ang + p * (o.spinRate || 1.5));
        ctx.globalAlpha = 0.85 * fade; ctx.strokeStyle = col(pl, o.c || "main"); ctx.lineWidth = 0.07; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
        ctx.lineWidth = 0.035; ctx.beginPath(); ctx.arc(0, 0, R * 0.82, 0, TAU); ctx.stroke();
        var tk = o.ticks || 12; ctx.lineWidth = 0.06; ctx.strokeStyle = pl.core; ctx.beginPath();
        for (var t2 = 0; t2 < tk; t2++) { var at = t2 / tk * TAU; ctx.moveTo(Math.cos(at) * R * 0.84, Math.sin(at) * R * 0.84); ctx.lineTo(Math.cos(at) * R * 0.98, Math.sin(at) * R * 0.98); }
        ctx.stroke();
        if (o.star) { ctx.globalAlpha = 0.5 * fade; ctx.beginPath(); for (var s3 = 0; s3 <= o.star; s3++) { var a3 = s3 * 2 * TAU / o.star * (o.star % 2 ? 1 : 0.5); s3 ? ctx.lineTo(Math.cos(a3) * R * 0.8, Math.sin(a3) * R * 0.8) : ctx.moveTo(Math.cos(a3) * R * 0.8, Math.sin(a3) * R * 0.8); } ctx.stroke(); }
      }
      ctx.restore(); return;
    }
    if (k === "crack") { /* v90u v3b: ground crack + dust where an overhead blow lands; every number is data (shape o.*), seeded so it never flickers */
      var nC = o.n || 6, Lc = r * ease(p / (o.grow || 0.22)), sdc = f.seed;
      function rc(i) { var v = Math.sin(sdc * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); }
      gBegin(ctx, f.x, f.y, 0);
      var fc = 1 - Math.pow(p, o.fadePow || 1.4);
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      for (var pass = 0; pass < 2; pass++) {
        ctx.globalAlpha = (pass ? 0.85 : 0.6) * fc; ctx.strokeStyle = pass ? col(pl, "core") : (o.dark || "rgba(20,12,8,1)"); ctx.lineWidth = pass ? 0.025 : 0.07; ctx.beginPath();
        for (var ci = 0; ci < nC; ci++) {
          var ac = (ci + (rc(ci) - 0.5) * 0.6) / nC * TAU, x0 = 0, y0 = 0, seg = 4;
          ctx.moveTo(0, 0);
          for (var sg = 1; sg <= seg; sg++) { ac += (rc(ci * 9 + sg) - 0.5) * 0.9; var rr = Lc * (0.35 + 0.65 * rc(ci + 40)) * sg / seg; ctx.lineTo(Math.cos(ac) * rr, Math.sin(ac) * rr); }
        }
        ctx.stroke();
      }
      var nD = level() === 2 ? (o.dust || 5) : Math.min(3, o.dust || 5);
      for (var di = 0; di < nD; di++) {
        var ad = rc(di + 80) * TAU, rd = Lc * (0.4 + 0.6 * rc(di + 90)) * 0.9, rad = r * (0.14 + 0.1 * rc(di + 100)) * (0.5 + p);
        ctx.globalAlpha = (o.dustAlpha || 0.32) * fc * (1 - p * 0.5); ctx.fillStyle = col(pl, "edge"); ctx.beginPath(); ctx.arc(Math.cos(ad) * rd, Math.sin(ad) * rd - p * 0.12, rad, 0, TAU); ctx.fill();
      }
      ctx.restore(); return;
    }
    if (k === "scorch") {
      gBegin(ctx, f.x, f.y, 0); ctx.globalAlpha = 0.5 * (1 - p); ctx.fillStyle = col(pl, o.c || "edge"); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.6 * (1 - p); ctx.strokeStyle = col(pl, "main"); ctx.lineWidth = 0.05; ctx.beginPath(); ctx.arc(0, 0, r * 0.98, 0, TAU); ctx.stroke(); ctx.restore(); return;
    }
    if (k === "cloud") {
      gBegin(ctx, f.x, f.y, 0); var Rc = r * ease(p / 0.5); ctx.globalAlpha = 0.32 * fade; ctx.fillStyle = col(pl, "edge");
      for (var c4 = 0; c4 < 7; c4++) { var ac = f.seed + c4 * 0.9, rc = Rc * (0.35 + (c4 % 3) * 0.25); ctx.beginPath(); ctx.arc(Math.cos(ac) * rc, Math.sin(ac) * rc, Rc * 0.42, 0, TAU); ctx.fill(); }
      ctx.globalAlpha = 0.8 * fade; ctx.strokeStyle = col(pl, "main"); ctx.lineWidth = 0.05; ctx.setLineDash && ctx.setLineDash([0.18, 0.12]); ctx.beginPath(); ctx.arc(0, 0, Rc, 0, TAU); ctx.stroke(); ctx.setLineDash && ctx.setLineDash([]);
      ctx.restore(); return;
    }
    if (k === "glyph" || k === "plant") {
      gBegin(ctx, f.x, f.y, 0); ctx.rotate(f.ang);
      var Rg = r * (k === "plant" ? ease(p / 0.3) : 1); ctx.globalAlpha = fade; ctx.strokeStyle = col(pl, "main"); ctx.lineWidth = 0.05;
      ctx.beginPath(); ctx.arc(0, 0, Rg, 0, TAU); ctx.stroke();
      var sp2 = o.spikes || 6; ctx.fillStyle = col(pl, "core");
      for (var i2 = 0; i2 < sp2; i2++) { var ag = i2 / sp2 * TAU; ctx.beginPath(); ctx.moveTo(Math.cos(ag - 0.2) * Rg * 0.4, Math.sin(ag - 0.2) * Rg * 0.4); ctx.lineTo(Math.cos(ag) * Rg * 1.15, Math.sin(ag) * Rg * 1.15); ctx.lineTo(Math.cos(ag + 0.2) * Rg * 0.4, Math.sin(ag + 0.2) * Rg * 0.4); ctx.closePath(); ctx.fill(); }
      ctx.restore(); return;
    }
    if (k === "fan" || k === "cone") {
      gBegin(ctx, f.x, f.y, 0.2 * S); ctx.rotate(f.ang); var sp3 = o.spread || 0.6, nr = o.n || 3, Lf = r * ease(p / 0.4);
      if (k === "cone") { ctx.globalAlpha = 0.35 * fade; ctx.fillStyle = col(pl, "edge"); ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, Lf, -sp3 / 2, sp3 / 2); ctx.closePath(); ctx.fill(); }
      ctx.globalAlpha = 0.9 * fade; ctx.strokeStyle = col(pl, "main"); ctx.lineWidth = 0.05; ctx.beginPath();
      for (var i3 = 0; i3 < nr; i3++) { var af = nr > 1 ? -sp3 / 2 + sp3 * i3 / (nr - 1) : 0; ctx.moveTo(Math.cos(af) * 0.3, Math.sin(af) * 0.3); ctx.lineTo(Math.cos(af) * Lf, Math.sin(af) * Lf); }
      ctx.stroke(); ctx.restore(); return;
    }
    if (k === "streak") {
      var a1 = G(f.x, f.y), b1 = G(f.x2, f.y2), zz = 0.5 * S * 0.8;
      ctx.save(); ctx.globalAlpha = 0.7 * (1 - p); ctx.strokeStyle = col(pl, "main"); ctx.lineCap = "round";
      ctx.lineWidth = S * (o.w || 0.35) * (1 - p * 0.7); ctx.beginPath(); ctx.moveTo(a1.x, a1.y - zz); ctx.lineTo(b1.x, b1.y - zz); ctx.stroke();
      ctx.strokeStyle = pl.core; ctx.lineWidth = Math.max(1.5, S * 0.06); ctx.stroke();
      var gh = level() === 2 ? (o.ghosts || 3) : 1;
      for (var g2 = 1; g2 <= gh; g2++) {
        var tg = g2 / (gh + 1), gx = a1.x + (b1.x - a1.x) * tg, gy = a1.y + (b1.y - a1.y) * tg;
        ctx.globalAlpha = 0.35 * (1 - p) * tg; ctx.fillStyle = col(pl, "edge"); ctx.beginPath(); ctx.ellipse(gx, gy - S * 0.55, S * 0.16, S * 0.5, 0, 0, TAU); ctx.fill();
      }
      ctx.restore(); return;
    }
    if (k === "link") {
      var tg2 = linkTargets(o.to, f), hs2 = scr(f.x, f.y, 0.6);
      ctx.save(); ctx.strokeStyle = col(pl, "main"); ctx.lineWidth = Math.max(1.5, S * 0.05); ctx.globalAlpha = 0.9 * fade; ctx.beginPath();
      for (var l = 0; l < tg2.length; l++) { var ts = scr(tg2[l].x, tg2[l].y, 0.4); var mx = hs2.x + (ts.x - hs2.x) * ease(p / 0.3), my = hs2.y + (ts.y - hs2.y) * ease(p / 0.3); o.jag ? jag(ctx, hs2.x, hs2.y, mx, my, 6, S * 0.12) : (ctx.moveTo(hs2.x, hs2.y), ctx.lineTo(mx, my)); }
      ctx.stroke(); ctx.restore();
      if (level() === 2) for (var l2 = 0; l2 < tg2.length; l2++) { var tp = scr(tg2[l2].x, tg2[l2].y, 0.4); drawGlow(ctx, tp.x, tp.y, S * 0.6, pl.glow, 0.6 * fade); }
      return;
    }
    if (k === "lbolt" || k === "bolt" || k === "meteor" || k === "pillar" || k === "dome" || k === "swirl" || k === "veil" || k === "burst" || k === "flash" || k === "glint") {
      var base = scr(f.x, f.y, 0);
      if (k === "lbolt") {
        var a0 = scr(f.x, f.y, 0.55), a1 = scr(f.x2, f.y2, 0.55);
        var al = Math.max(0, 1 - p);
        var dx = a1.x - a0.x, dy = a1.y - a0.y, distPx = Math.hypot(dx, dy);
        var ang = Math.atan2(dy, dx);
        var wScale = o.w || 1;
        var rcA = AOK ? (sprRect("light_arc_v", f.seed) || sprRect("light_arc", f.seed)) : null;
        if (rcA && distPx > 4) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.translate(a0.x, a0.y);
          ctx.rotate(ang);
          var bh = Math.max(22, Math.min(distPx * 0.55, S * 0.95 * wScale));
          ctx.globalAlpha = Math.min(1, al * 1.15);
          ctx.drawImage(AIMG, rcA[0], rcA[1], rcA[2], rcA[3], -distPx * 0.04, -bh * 0.5, distPx * 1.08, bh);
          ctx.globalAlpha = al * 0.55;
          ctx.drawImage(AIMG, rcA[0], rcA[1], rcA[2], rcA[3], 0, -bh * 0.28, distPx, bh * 0.56);
          ctx.restore();
          artStats.sprites += 2;
        } else {
          ctx.save();
          ctx.globalAlpha = al;
          ctx.strokeStyle = pl.glow; ctx.lineWidth = Math.max(4, S * 0.14 * wScale);
          ctx.beginPath(); jag(ctx, a0.x, a0.y, a1.x, a1.y, 7, S * 0.28); ctx.stroke();
          ctx.strokeStyle = pl.core; ctx.lineWidth = Math.max(1.5, S * 0.05 * wScale); ctx.stroke();
          ctx.restore();
        }
        drawGlow(ctx, a1.x, a1.y, S * 0.75 * wScale, pl.glow, al * 0.85);
        return;
      }
            if (k === "bolt") {
        if (p < 0.55) { var top = scr(f.x + rnd(-0.3, 0.3), f.y - 0.5, 7); ctx.save(); ctx.globalAlpha = 1 - p / 0.55; ctx.strokeStyle = pl.glow; ctx.lineWidth = Math.max(4, S * 0.18); ctx.beginPath(); jag(ctx, top.x, top.y, base.x, base.y, 9, S * 0.35); ctx.stroke(); ctx.strokeStyle = pl.core; ctx.lineWidth = Math.max(1.5, S * 0.05); ctx.stroke(); ctx.restore(); }
        drawGlow(ctx, base.x, base.y, S * r * 1.4, pl.glow, (1 - p) * 0.9);
      } else if (k === "meteor") {
        var fall = Math.min(1, p / 0.4), mz = (1 - fall) * 6, mp = scr(f.x - (1 - fall) * 1.2, f.y - (1 - fall) * 0.6, mz);
        if (fall < 1) { ctx.save(); ctx.fillStyle = pl.core; ctx.strokeStyle = col(pl, "main"); ctx.lineWidth = Math.max(3, S * 0.14); ctx.globalAlpha = 0.8; ctx.beginPath(); ctx.moveTo(mp.x - S * 0.9, mp.y - S * 0.6); ctx.lineTo(mp.x, mp.y); ctx.stroke(); ctx.beginPath(); ctx.arc(mp.x, mp.y, Math.max(3, S * 0.16), 0, TAU); ctx.fill(); ctx.restore(); drawGlow(ctx, mp.x, mp.y, S * 0.7, pl.glow, 0.8); }
        else drawGlow(ctx, base.x, base.y, S * r * 1.2, pl.glow, (1 - p) * 1.2);
      } else if (k === "pillar") {
        var hgt = S * (o.h || 2.4) * ease(p / 0.3), wid = S * (o.w || 0.45) * (1 - p * 0.5);
        ctx.save(); var gr = ctx.createLinearGradient(0, base.y - hgt, 0, base.y); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, pl.glow);
        ctx.globalAlpha = 0.85 * fade; ctx.fillStyle = gr; ctx.fillRect(base.x - wid / 2, base.y - hgt, wid, hgt);
        ctx.fillStyle = pl.core; ctx.fillRect(base.x - wid * 0.12, base.y - hgt, wid * 0.24, hgt); ctx.restore();
      } else if (k === "dome") {
        var rs = S * r * ease(p / 0.35); ctx.save(); ctx.globalAlpha = 0.25 * fade; ctx.fillStyle = col(pl, "edge");
        ctx.beginPath(); ctx.ellipse(base.x, base.y - rs * 0.55, rs, rs * 0.95, 0, 0, TAU); ctx.fill();
        ctx.globalAlpha = 0.9 * fade; ctx.strokeStyle = col(pl, "main"); ctx.lineWidth = Math.max(2, S * 0.06); ctx.stroke();
        ctx.strokeStyle = pl.core; ctx.lineWidth = Math.max(1.5, S * 0.04); ctx.beginPath(); ctx.ellipse(base.x, base.y - rs * 0.55, rs * 0.8, rs * 0.75, 0, -2.6, -1.4); ctx.stroke();
        if (o.hex) { ctx.globalAlpha = 0.5 * fade; ctx.beginPath(); for (var h = 0; h < 6; h++) { var ah = h / 6 * TAU + f.seed; ctx.moveTo(base.x, base.y - rs * 0.55); ctx.lineTo(base.x + Math.cos(ah) * rs, base.y - rs * 0.55 + Math.sin(ah) * rs * 0.95); } ctx.stroke(); }
        ctx.restore();
      } else if (k === "swirl" || k === "veil") {
        ctx.save(); var nn = k === "veil" ? 10 : 8;
        for (var v = 0; v < nn; v++) { var av = f.seed + v / nn * TAU + p * 7 * (k === "veil" ? -1 : 1), rv = S * r * (k === "veil" ? 0.6 + p * 0.6 : 0.8 - p * 0.4), hv = S * (0.2 + p * 1.3 + (v % 3) * 0.12);
          ctx.globalAlpha = (k === "veil" ? 0.5 : 0.85) * fade; ctx.fillStyle = v % 2 ? col(pl, "main") : col(pl, k === "veil" ? "edge" : "core");
          ctx.beginPath(); ctx.arc(base.x + Math.cos(av) * rv, base.y - hv + Math.sin(av) * rv * 0.35, Math.max(2, S * (k === "veil" ? 0.16 : 0.06)), 0, TAU); ctx.fill(); }
        ctx.restore();
      } else if (k === "glint") { /* v90u v3b: bright vertical blade-glint streak at the impact point, ~2 frames: o.h tiles tall, o.w wide */
        var hG = S * (o.h || 1.0) * (1 - p * 0.4), wG = Math.max(2, S * (o.w || 0.09)) * (1 - p * 0.5), aG = (1 - p * p);
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round";
        var gr = ctx.createLinearGradient(0, base.y, 0, base.y - hG); gr.addColorStop(0, "rgba(255,250,235," + aG.toFixed(3) + ")"); gr.addColorStop(1, "rgba(255,210,120,0)");
        ctx.strokeStyle = gr; ctx.lineWidth = wG * 2.2; ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(base.x, base.y - hG); ctx.stroke();
        ctx.lineWidth = wG * 0.8; ctx.globalAlpha = 1; ctx.stroke();
        ctx.restore(); drawGlow(ctx, base.x, base.y - S * 0.1, S * (o.flare || 0.45), "#fff2cf", 0.9 * aG);
      } else if (k === "burst") {
        ctx.save(); var nb = o.n || 10, Rb = S * r * ease(p / 0.35); ctx.strokeStyle = col(pl, "main"); ctx.lineWidth = Math.max(2, S * 0.06); ctx.globalAlpha = fade; ctx.beginPath();
        for (var bb = 0; bb < nb; bb++) { var ab = f.seed + bb / nb * TAU; ctx.moveTo(base.x + Math.cos(ab) * Rb * 0.3, base.y - S * 0.4 + Math.sin(ab) * Rb * 0.3 * 0.6); ctx.lineTo(base.x + Math.cos(ab) * Rb, base.y - S * 0.4 + Math.sin(ab) * Rb * 0.6); }
        ctx.stroke(); ctx.restore(); drawGlow(ctx, base.x, base.y - S * 0.4, S * r, pl.glow, 0.7 * (1 - p));
      } else {
        drawGlow(ctx, base.x, base.y - S * 0.5, S * r * 1.5, pl.glow, (1 - p) * 1.1);
      }
    }
  }
  /* ---------- r347 (Dec 27, Scott t2082u vibrant palette): painterly skill VFX polish ----------
     Draw-only. Runs right after each code-drawn shape (shapes swapped for painted atlas art are left alone) and adds
     layered feathered radial glows, hot cores, soft outer halos, tapered ribbon edges and spark/ember/mist flecks in the
     shape's own palette. Reads shape position/radius/progress only; never writes game state, radii, damage or timing.
     Low FX (level 1) keeps the soft glows but drops flecks; shapes-only (level 0) skips the additive glow layers. */
  var POLISH_FAM = { fire: "fire", kiln: "fire", slag: "fire", anvil: "fire", vigil: "fire", ash: "fire", kilnblue: "fire",
    bell: "lightning", storm: "lightning", hymn: "lightning", silence: "lightning", ironbell: "lightning", hush: "lightning",
    venom: "poison", spit: "poison", briar: "poison", miasma: "poison", wire: "poison", seed: "poison", herb: "poison",
    salt: "cold", brine: "cold", frost: "cold", still: "cold", pace: "cold",
    tide: "arcane", glass: "arcane", wisp: "arcane", lantern: "arcane" };
  var polishStats = { shapes: 0, flecks: 0, errors: 0 };
  function rgbaHex(hex, a) {
    if (!hex || hex[0] !== "#") return hex;
    var h = hex.slice(1); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16); return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + (Math.round(a * 1000) / 1000) + ")";
  }
  function famOfPal(pl) {
    if (!pl || !D || !D.palettes) return "phys";
    for (var k in POLISH_FAM) if (D.palettes[k] === pl) return POLISH_FAM[k];
    return "phys";
  }
  function prnd(seed, i) { var v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); }
  /* feathered multi-stop radial bloom in the current transform (ground plane or screen) */
  function bloom(ctx, x, y, rad, pl, alpha, squash) {
    if (rad <= 0.01 || alpha <= 0.01 || level() < 1) return;
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    ctx.translate(x, y); if (squash) ctx.scale(1, squash);
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, rad);
    g.addColorStop(0, rgbaHex(pl.core, 0.85 * alpha));
    g.addColorStop(0.18, rgbaHex(pl.core, 0.5 * alpha));
    g.addColorStop(0.42, rgbaHex(pl.glow || pl.main, 0.34 * alpha));
    g.addColorStop(0.72, rgbaHex(pl.main, 0.13 * alpha));
    g.addColorStop(1, rgbaHex(pl.edge || pl.main, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rad, 0, TAU); ctx.fill();
    ctx.restore();
  }
  /* soft halo hugging a ring: bright at radius R, feathering inward and outward */
  function ringHalo(ctx, R, w, pl, alpha) {
    if (R <= 0.02 || alpha <= 0.01 || level() < 1) return;
    var r0 = Math.max(0, R - w), r1 = R + w;
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    var g = ctx.createRadialGradient(0, 0, r0, 0, 0, r1);
    var m = (R - r0) / Math.max(1e-4, r1 - r0);
    g.addColorStop(0, rgbaHex(pl.main, 0));
    g.addColorStop(Math.max(0.01, m * 0.55), rgbaHex(pl.glow || pl.main, 0.22 * alpha));
    g.addColorStop(Math.min(0.98, m), rgbaHex(pl.core, 0.55 * alpha));
    g.addColorStop(Math.min(0.99, m + (1 - m) * 0.45), rgbaHex(pl.main, 0.2 * alpha));
    g.addColorStop(1, rgbaHex(pl.edge || pl.main, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r1, 0, TAU); ctx.arc(0, 0, r0, 0, TAU, true); ctx.fill();
    ctx.restore();
  }
  /* flecks: family-specific painted motes (embers, arc forks, venom droplets, frost shards, wisps) */
  function flecks(ctx, f, fam, pl, R, p, n, spread, alpha, upright) {
    if (level() < 2 || alpha <= 0.02) return;
    ctx.save();
    for (var i = 0; i < n; i++) {
      var a = f.seed + i * 2.399 + prnd(f.seed, i) * 0.8, d = R * (0.25 + spread * prnd(f.seed, i + 20)) * (0.55 + 0.6 * p);
      var x = Math.cos(a) * d, y = Math.sin(a) * d, sz = R * (0.035 + 0.035 * prnd(f.seed, i + 40));
      var life = Math.max(0, 1 - p * (0.6 + 0.4 * prnd(f.seed, i + 60)));
      ctx.globalAlpha = alpha * life;
      if (fam === "fire") { /* trailing cinders rising */
        var yy = y - p * R * (0.25 + 0.3 * prnd(f.seed, i + 5));
        var g = ctx.createRadialGradient(x, yy, 0, x, yy, sz * 2.2);
        g.addColorStop(0, rgbaHex(pl.core, 0.95)); g.addColorStop(0.4, rgbaHex(pl.main, 0.7)); g.addColorStop(1, rgbaHex(pl.edge, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, yy, sz * 2.2, 0, TAU); ctx.fill();
      } else if (fam === "lightning") { /* crackling arc forks */
        ctx.globalCompositeOperation = "lighter"; ctx.strokeStyle = rgbaHex(pl.core, 0.9); ctx.lineWidth = Math.max(0.012, sz * 0.55); ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + sz * 1.6, y - sz * 1.1); ctx.lineTo(x + sz * 2.2, y + sz * 0.6); ctx.lineTo(x + sz * 3.8, y - sz * 0.4); ctx.stroke();
        ctx.strokeStyle = rgbaHex(pl.glow || pl.main, 0.45); ctx.lineWidth = Math.max(0.03, sz * 1.6); ctx.stroke();
        ctx.globalCompositeOperation = "source-over";
      } else if (fam === "poison") { /* lingering venom droplets with a chartreuse glint */
        var yd = y + p * R * 0.12;
        var g2 = ctx.createRadialGradient(x - sz * 0.3, yd - sz * 0.3, 0, x, yd, sz * 1.6);
        g2.addColorStop(0, rgbaHex(pl.core, 0.95)); g2.addColorStop(0.45, rgbaHex(pl.main, 0.8)); g2.addColorStop(1, rgbaHex(pl.edge, 0.1));
        ctx.fillStyle = g2; ctx.beginPath(); ctx.ellipse(x, yd, sz * 1.1, sz * 1.5, 0, 0, TAU); ctx.fill();
      } else if (fam === "cold") { /* drifting frost shards */
        ctx.save(); ctx.translate(x, y - p * R * 0.1); ctx.rotate(a + p * 2);
        var g3 = ctx.createLinearGradient(-sz * 2, 0, sz * 2, 0); g3.addColorStop(0, rgbaHex(pl.main, 0)); g3.addColorStop(0.5, rgbaHex(pl.core, 0.95)); g3.addColorStop(1, rgbaHex(pl.main, 0.2));
        ctx.fillStyle = g3; ctx.beginPath(); ctx.moveTo(sz * 2.2, 0); ctx.lineTo(0, sz * 0.55); ctx.lineTo(-sz * 2.2, 0); ctx.lineTo(0, -sz * 0.55); ctx.closePath(); ctx.fill(); ctx.restore();
      } else if (fam === "arcane") { /* soft wisp motes, violet body with lantern-gold heart */
        var yw = y - p * R * 0.3;
        var g4 = ctx.createRadialGradient(x, yw, 0, x, yw, sz * 2.6);
        g4.addColorStop(0, rgbaHex(pl.core, 0.9)); g4.addColorStop(0.35, rgbaHex(pl.main, 0.55)); g4.addColorStop(1, rgbaHex(pl.edge, 0));
        ctx.fillStyle = g4; ctx.beginPath(); ctx.arc(x, yw, sz * 2.6, 0, TAU); ctx.fill();
      } else {
        ctx.fillStyle = rgbaHex(pl.spark || pl.core, 0.8); ctx.beginPath(); ctx.arc(x, y, sz, 0, TAU); ctx.fill();
      }
      polishStats.flecks++;
    }
    ctx.restore();
  }
  function polishShape(ctx, f, layer) {
    var age = now - f.t0; if (age < 0 || !f.o) return;
    if (f.id === "garden_of_thorns" && (f.k === "sigil" || f.k === "plant") && gardenArtOn()) return; /* r348 */
    var k = f.k; if (k === "art" || k === "bloodplate") return;
    var AS = artSkill(f.id); if (AS && AS.replace && AS.replace[k] && !(AS.keep && AS.keep[k])) return;
    var isG = !!GROUND[k]; if ((layer === "g") !== isG) return;
    var p = Math.min(1, age / f.dur), o = f.o, pl = f.p; if (!pl) return;
    var fade = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3, r = f.r, fam = famOfPal(pl);
    polishStats.shapes++;
    if (isG) {
      gBegin(ctx, f.x, f.y, 0);
      if (k === "nova" || k === "zapring" || k === "ripple" || k === "shout") {
        var R = r * ease(p / (o.grow || 0.55));
        ringHalo(ctx, R, Math.max(0.25, r * 0.28), pl, 0.9 * fade);
        bloom(ctx, 0, 0, Math.max(0.2, R * 0.55), pl, (k === "ripple" ? 0.35 : 0.5) * fade * (1 - p * 0.5), 0);
        if (k === "zapring" && fam !== "phys") { /* resonant golden-iron shockwave ring inside the crackle */
          ctx.save(); ctx.globalAlpha = 0.55 * fade; ctx.strokeStyle = fam === "lightning" ? "#ffd878" : pl.core; ctx.lineWidth = 0.035;
          ctx.beginPath(); ctx.arc(0, 0, Math.max(0.01, R * 0.82), 0, TAU); ctx.stroke(); ctx.restore();
        }
        flecks(ctx, f, fam, pl, Math.max(0.4, R), p, fam === "poison" ? 7 : 6, 0.85, 0.85 * fade);
      } else if (k === "sigil" || k === "glyph" || k === "plant") {
        var Rs = r * (k === "plant" ? ease(p / 0.3) : ease(p / (o.grow || 0.55)));
        ringHalo(ctx, Rs, Math.max(0.2, r * 0.22), pl, 0.75 * fade);
        bloom(ctx, 0, 0, Math.max(0.3, Rs * 0.8), pl, 0.42 * fade, 0);
        flecks(ctx, f, fam, pl, Math.max(0.4, Rs), p, 6, 0.7, 0.8 * fade);
      } else if (k === "cloud") { /* toxic mist: layered soft viridian puffs, no flat circles */
        var Rc = r * ease(p / 0.5);
        for (var c = 0; c < 6; c++) {
          var ac = f.seed + c * 1.05, rc = Rc * (0.2 + (c % 3) * 0.2);
          var px = Math.cos(ac) * rc, py = Math.sin(ac) * rc;
          var g = ctx.createRadialGradient(px, py, 0, px, py, Rc * 0.62);
          g.addColorStop(0, rgbaHex(pl.main, 0.34 * fade)); g.addColorStop(0.45, rgbaHex(pl.glow || pl.main, 0.2 * fade)); g.addColorStop(0.8, rgbaHex(pl.edge, 0.12 * fade)); g.addColorStop(1, rgbaHex(pl.edge, 0));
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, Rc * 0.62, 0, TAU); ctx.fill();
        }
        bloom(ctx, 0, 0, Rc * 0.5, pl, 0.35 * fade, 0);
        flecks(ctx, f, "poison", pl, Rc, p, 7, 0.8, 0.85 * fade);
      } else if (k === "scorch") {
        bloom(ctx, 0, 0, r * 0.9, pl, 0.45 * (1 - p), 0);
        flecks(ctx, f, fam, pl, r, p, 5, 0.7, 0.7 * (1 - p));
      } else if (k === "spin") {
        ringHalo(ctx, r, Math.max(0.2, r * 0.22), pl, 0.7 * fade);
        flecks(ctx, f, fam, pl, r, p, 6, 0.9, 0.8 * fade);
      } else if (k === "fan" || k === "cone") {
        ctx.rotate(f.ang);
        bloom(ctx, r * 0.5 * ease(p / 0.4), 0, r * 0.55, pl, 0.4 * fade, 0.6);
      } else if (k === "streak") {
        bloom(ctx, 0, 0, r * 0.6 + 0.4, pl, 0.45 * (1 - p), 0.6);
      }
      ctx.restore();
      return;
    }
    /* air-layer shapes */
    var z = (o.z == null ? 0.45 : o.z);
    if (k === "slash" || k === "cleave" || k === "thrust") {
      var base = scr(f.x, f.y, z);
      if (k === "thrust") {
        var L = r * ease(p / 0.5), tip = scr(f.x + Math.cos(f.ang) * L, f.y + Math.sin(f.ang) * L, z);
        bloom(ctx, tip.x, tip.y, S * 0.55, pl, 0.6 * fade, 0);
      } else {
        var arc = o.arc || 1.2, head = -arc / 2 * (o.sweep || 1) + arc * (o.sweep || 1) * ease(p / 0.42);
        var hp = scr(f.x + Math.cos(f.ang + head) * r, f.y + Math.sin(f.ang + head) * r, z);
        bloom(ctx, hp.x, hp.y, S * r * 0.5, pl, 0.6 * fade, 0);
        bloom(ctx, base.x, base.y, S * r * 0.8, pl, 0.22 * fade, 0);
      }
      if (level() === 2) { ctx.save(); ctx.translate(base.x, base.y); flecks(ctx, f, fam, pl, S * r * 0.8, p, 4, 0.8, 0.7 * fade); ctx.restore(); }
    } else if (k === "dome") {
      var b2 = scr(f.x, f.y, 0), rs = S * r * ease(p / 0.35);
      bloom(ctx, b2.x, b2.y - rs * 0.5, rs * 1.05, pl, 0.28 * fade, 0);
    } else if (k === "pillar") {
      var b3 = scr(f.x, f.y, 0);
      bloom(ctx, b3.x, b3.y - S * 0.2, S * r * 1.1, pl, 0.55 * fade, 0.5);
      if (level() === 2) { ctx.save(); ctx.translate(b3.x, b3.y - S * 0.6); flecks(ctx, f, fam, pl, S * 0.8, p, 5, 0.8, 0.8 * fade); ctx.restore(); }
    } else if (k === "bolt") {
      var b4 = scr(f.x, f.y, 0);
      bloom(ctx, b4.x, b4.y, S * r * 1.2, pl, 0.6 * (1 - p), 0.6);
    } else if (k === "burst" || k === "flash") {
      var b5 = scr(f.x, f.y, 0.4);
      bloom(ctx, b5.x, b5.y, S * r * 1.1, pl, 0.55 * (1 - p), 0);
      if (level() === 2) { ctx.save(); ctx.translate(b5.x, b5.y); flecks(ctx, f, fam, pl, S * r, p, 4, 0.9, 0.75 * (1 - p)); ctx.restore(); }
    } else if (k === "swirl" || k === "veil") {
      var b6 = scr(f.x, f.y, 0.6);
      bloom(ctx, b6.x, b6.y, S * r * 1.0, pl, 0.3 * fade, 0);
    }
  }
  function polishProjectiles(ctx) {
    if (level() < 1) return;
    var ps = ST.projectiles || [];
    for (var i = 0; i < ps.length; i++) {
      var b = ps[i]; if (!b.fx || b.owner !== "player" && b.owner !== "ally" && b.owner !== "friend") continue;
      var def = skillDef(b.fx); if (!def) continue;
      var pl = pal(def.pal), fam = famOfPal(pl), pr = def.proj || {}, R = Math.max(3, S * (pr.r || 0.12));
      var sp = G(b.x, b.y), sx = sp.x, sy = sp.y - LIFT;
      polishStats.projectiles = (polishStats.projectiles || 0) + 1;
      bloom(ctx, sx, sy, R * 4.2, pl, 0.55, 0);
      /* hot core glint */
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      var g = ctx.createRadialGradient(sx, sy, 0, sx, sy, R * 1.1);
      g.addColorStop(0, rgbaHex("#ffffff", 0.75)); g.addColorStop(0.35, rgbaHex(pl.core, 0.55)); g.addColorStop(1, rgbaHex(pl.core, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, R * 1.1, 0, TAU); ctx.fill(); ctx.restore();
      if (level() === 2 && b._tr && b._tr.length >= 6) { /* trailing flecks shed along the tapered trail */
        var tr = b._tr, n = tr.length / 2;
        for (var j = 1; j < n - 1; j += 2) {
          var t = j / n, side = ((j + ((b.x * 7) | 0)) % 2 ? 1 : -1), off = R * (0.6 + 0.8 * (1 - t)) * side;
          var fx = tr[j * 2] + off * 0.4, fy = tr[j * 2 + 1] + off * 0.5 + (fam === "fire" ? -(1 - t) * R * 0.6 : fam === "poison" ? (1 - t) * R * 0.5 : 0);
          var rr2 = R * (fam === "arcane" ? 0.9 : 0.55) * (0.4 + t * 0.6);
          var gg = ctx.createRadialGradient(fx, fy, 0, fx, fy, rr2 * 1.8);
          gg.addColorStop(0, rgbaHex(fam === "arcane" ? pl.core : pl.main, 0.7 * t)); gg.addColorStop(0.5, rgbaHex(pl.glow || pl.main, 0.35 * t)); gg.addColorStop(1, rgbaHex(pl.edge || pl.main, 0));
          ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(fx, fy, rr2 * 1.8, 0, TAU); ctx.fill();
        }
      }
    }
  }

  function linkTargets(to, f) {
    var st = ST, out = [];
    if (to === "friends") { var fr = st.world && st.world.friends || []; for (var i = 0; i < fr.length; i++) if (!fr[i].dead) out.push(fr[i]); }
    else if (to === "traps") { var tr = st.world && st.world.traps || []; for (var j = 0; j < tr.length; j++) out.push(tr[j]); if (!out.length && f._traps) out = f._traps; }
    else if (to === "foes") { var ms = st.world && st.world.monsters || [], hero = st.player; for (var k = 0; k < ms.length && out.length < 6; k++) if (!ms[k].dead && Math.hypot(ms[k].x - hero.x, ms[k].y - hero.y) < (f.r || 5)) out.push(ms[k]); }
    return out;
  }

  /* ---------- casting ---------- */
  function pre(e, sk) {
    if (!on() || !sk) return null;
    var pl = e.player, def = skillDef(sk.id);
    if (def) lastCast = { id: sk.id, t: now, win: def.window || 0.6 };
    return { r419Before: r419Hides(sk.id) ? (e.effects || []).slice() : null, r418Before: (sk.id === "salt_cut" || sk.id === "miasma") && r418On() ? (e.effects || []).slice() : null,
      n: (e.projectiles || []).length, x: pl.x, y: pl.y, face: pl.facing || 0, traps: (e.world && e.world.traps || []).map(function (t) { return { x: t.x, y: t.y }; }) };
  }
  function aimPoint(e, def, k) {
    var pl = e.player, rng = def.aim || 5, best = null, bd = 1e9, ms = e.world && e.world.monsters || [];
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i]; if (m.dead) continue;
      var dx = m.x - pl.x, dy = m.y - pl.y, d = Math.hypot(dx, dy); if (d > rng) continue;
      var da = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - pl.facing), Math.cos(Math.atan2(dy, dx) - pl.facing)));
      if (da > 1.0) continue; if (d < bd) { bd = d; best = m; }
    }
    if (best) return { x: best.x, y: best.y };
    return { x: pl.x + Math.cos(pl.facing) * Math.min(rng, 4), y: pl.y + Math.sin(pl.facing) * Math.min(rng, 4) };
  }
  function post(e, sk, rank, k) {
    if (!k || !on()) return;
    try {
      var def = skillDef(sk.id);
      if (!def) {
        /* Coal Lance previously used the legacy swing timer. Reuse the existing strike pose,
           synchronized to the same action window, without changing that gameplay timer. */
        if (sk.id === "coal_lance" && e.player.swingT > 0) {
          var lp = e.player;
          setPose(lp, "strike", lp.facing || 0);
          var lt = w.ABAnim && w.ABAnim.skillVisualStart ? w.ABAnim.skillVisualStart(lp, sk.id, sk.behavior, lp.fxPose ? lp.fxPose.dur : 0.22) : null;
          if (lt && lp.fxPose && lt.sec > 0) {
            var lf = lp.fxPose;
            lf.baseDur = lf.dur; lf.dur = lt.sec; lf.skill = sk.id; lf.animClock = lt.clock; lf.source = lt.source; lf.rate = lf.baseDur / lf.dur;
          }
        }
        return;
      }
      stats.casts++; CUR = sk.id;
      var fxSc = (sk && sk._fxScale) || 1; /* v90j3: free Cinder Bloom (Drowned Furnace) is 1.5x */
      var prevSc = FXSCALE; FXSCALE = fxSc;
      var pl = e.player, p = pal(def.pal), face = pl.facing || 0;
      var np = e.projectiles || [];
      for (var i = k.n; i < np.length; i++) { var b = np[i]; if (b && b.owner === "player" && !b.fx) { b.fx = sk.id; b._tr = []; if (b.damage) b.damage.fx = sk.id; } }
      setPose(pl, def.pose, face);
      var timing = w.ABAnim && w.ABAnim.skillVisualStart ? w.ABAnim.skillVisualStart(pl, sk.id, sk.behavior, pl.fxPose ? pl.fxPose.dur : 0.32) : null;
      if (timing && pl.fxPose && timing.sec > 0) {
        var fp = pl.fxPose, scale = timing.sec / fp.dur;
        fp.baseDur = fp.dur; fp.dur = timing.sec; fp.skill = sk.id; fp.animClock = timing.clock; fp.source = timing.source; fp.rate = scale > 0 ? 1 / scale : 1;
        if (PF) { PF.t0 = now + (PF.t0 - now) * scale; PF.t1 = now + (PF.t1 - now) * scale; PF.ramp *= scale; }
      }
      var aim = null;
      var shapes = def.shapes || [], AS0 = artSkill(sk.id);
      if (def.v90oShapes && plateOff(sk.id)) shapes = def.v90oShapes; /* v90p: plates.<id>.enabled false -> the v90o cast shapes */ if (AS0 && AS0.add) shapes = shapes.concat(AS0.add);
      if (sk.id === "tripwire" || sk.id === "bramble_bed" || sk.id === "seed_scatter") shapes = []; /* r414 draws its own painted effects */
      if (sk.id === "tide_ring" || sk.id === "ice_lance") shapes = []; /* r415 draws its own painted effects */
      if (sk.id === "kiln_hook" || sk.id === "coal_lance") shapes = []; /* r422 draws its own painted chain and lance */
      if (r418On() && (sk.id === "salt_cut" || sk.id === "miasma")) {
        shapes = []; r418Cast(e, sk, face, k); /* r418: painted Salt Cut and Miasma */
      }
      if (r419Hides(sk.id)) { shapes = []; r419Cast(e, sk, rank, face, k); }
      for (var j = 0; j < shapes.length; j++) {
        var sh = shapes[j], at = sh.at || "hero", x = pl.x, y = pl.y, ex = null;
        if (at === "aim") { aim = aim || aimPoint(e, def, k); x = aim.x; y = aim.y; }
        else if (at === "start") { x = k.x; y = k.y; }
        else if (at === "path") { x = k.x; y = k.y; ex = { x2: pl.x, y2: pl.y }; }
        else if (at === "ahead") { x = pl.x + Math.cos(face) * (sh.dist || 1); y = pl.y + Math.sin(face) * (sh.dist || 1); }
        else if (at === "friends") { var fr = e.world && e.world.friends || []; for (var q = 0; q < fr.length; q++) if (!fr[q].dead) addShape(sh, fr[q].x, fr[q].y, face, p); continue; }
        else if (at === "traps") { var tr = (e.world && e.world.traps && e.world.traps.length) ? e.world.traps : k.traps; for (var q2 = 0; q2 < tr.length; q2++) addShape(sh, tr[q2].x, tr[q2].y, face, p); continue; }
        else if (at === "arc") { var n = sh.n || 3, spr = sh.spread || 0.6; for (var q3 = 0; q3 < n; q3++) { var a = face - spr / 2 + spr * (n > 1 ? q3 / (n - 1) : 0.5); addShape(sh, pl.x + Math.cos(a) * (sh.dist || 2), pl.y + Math.sin(a) * (sh.dist || 2), a, p); } continue; }
        else if (at === "ring") { var n2 = sh.n || 8, rr2 = sh.dist || 2.3; for (var q4 = 0; q4 < n2; q4++) { var a2 = q4 / n2 * TAU; addShape(sh, pl.x + Math.cos(a2) * rr2, pl.y + Math.sin(a2) * rr2, a2, p); } continue; }
        if (AS0 && AS0.castRadiusFromAura && (sh.k === "sigil" || sh.k === "art")) { /* v91n: the cast ring is sized to the real aura radius (rank scaled), not a placeholder */
          var vb = null, vbs = pl.buffs || []; for (var vi = 0; vi < vbs.length; vi++) if (vbs[vi].id === sk.id && vbs[vi].aura && vbs[vi].aura.radius) vb = vbs[vi];
          if (vb) { var sh2 = {}, vk; for (vk in sh) sh2[vk] = sh[vk]; sh2.r = vb.aura.radius; sh = sh2; }
        }
        var f = addShape(sh, x, y, face, p, ex);
        if (f && sh.k === "link" && sh.to === "traps") f._traps = k.traps;
      }
      if (def.proj && def.proj.muzzle !== false && !(AS0 && AS0.noMuzzle)) addShape({ k: "flash", r: def.proj.muzzle || 0.45, dur: 0.18 }, pl.x + Math.cos(face) * 0.5, pl.y + Math.sin(face) * 0.5, face, p);
      if (def.castEmit) emit(def.castEmit, pl.x, pl.y, 0.6, face, p, 1, sk.id);
    } catch (err) { errs++; if (w.console) console.warn("skillfx post", err); }
    FXSCALE = 1; CUR = null;
  }
  function setPose(pl, name, face) {
    var ps = D.poses && D.poses[name || "strike"]; if (!ps) return;
    pl.fxPose = { n: name, anim: ps.anim, fb: ps.fb || "strike", t0: now, dur: ps.dur || 0.3, face: face, spin: ps.spin || 0, hop: ps.hop || 0, lean: ps.lean || 0, loops: ps.loops || 0, keys: ps.keys || null, xf: ps.xf || null, fbKeys: ps.fbKeys || null, fbXf: ps.fbXf || null, trail: ps.trail || null, blend: ps.blend || 0, blendAlpha: ps.blendAlpha || 0.7 }; /* v90u: keyed poses (data/skill-fx.json poses.heavy) */
    stats.poses++;
    var pf = ps.plateFade; PF = pf ? { t0: now + (pf.after || 0), t1: now + (pf.after || 0) + (pf.for || 0.45), a: pf.alpha == null ? 0.25 : pf.alpha, r: pf.radius || 1.8, ramp: pf.ramp || 0.06, hero: pf.hero !== false, x: pl.x + Math.cos(face) * (pf.dist || 0.7), y: pl.y + Math.sin(face) * (pf.dist || 0.7) } : null;
  }
  /* v90u v3c: opacity multiplier for the health bar / status icons of the hero and of foes near the blow, while an overhead blow lands (data poses.heavy.plateFade), so the ground crack shows */
  var PF = null;
  function plateAlpha(ent) {
    var f = PF; if (!f || !ent) return 1;
    if (now >= f.t1 + f.ramp) { PF = null; return 1; }
    if (now < f.t0 - f.ramp) return 1;
    var st = ST, hero = st && st.player;
    if (!(ent === hero ? f.hero : Math.hypot(ent.x - f.x, ent.y - f.y) <= f.r)) return 1;
    var k = now < f.t0 ? 1 - (f.t0 - now) / f.ramp : now > f.t1 ? (f.t1 + f.ramp - now) / f.ramp : 1;
    return 1 - (1 - f.a) * Math.max(0, Math.min(1, k));
  }
  function realHas(anim) { return !!(w.abRealOn && w.abRealOn() && w.abRealHas && w.abRealHas(anim)); }
  function poseProgress(f) {
    if (f.animClock != null && w.ABAnim && w.ABAnim.now) return (w.ABAnim.now() - f.animClock) / f.dur;
    return (now - f.t0) / f.dur;
  }
  function pose(ent, R) {
    var f = ent && ent.fxPose; if (!f || !on() || ent.dead) return R;
    var p = poseProgress(f); if (p < 0 || p >= 1) { if (p >= 1) ent.fxPose = null; return R; }
    var anim = realHas(f.anim) ? f.anim : f.fb, n = (w.abRealFrames && w.abRealFrames(anim)) || 4;
    if (anim === "strike") n = 4;
    var fr = f.loops ? Math.floor(p * n * f.loops) % n : Math.min(n - 1, Math.floor(p * n));
    var face = f.spin ? f.face + TAU * f.spin * p : R.face;
    if (f.keys) { /* v90u: grounded keyed swing, data-driven; the baked clip (f.anim) uses keys/xf, the fallback anim fbKeys/fbXf */
      var own = anim === f.anim, KK = own ? f.keys : f.fbKeys;
      if (KK) return keyedPose(f, p, face, KK, own ? f.xf : (f.fbXf || f.xf), anim, anim === "strike" ? 4 : n);
    }
    return { mode: anim, frame: fr, face: face, fx: f.n, fxp: p, fxLoops: f.loops || 0 }; /* v88: progress for js/ab-anim.js (cast pose + recoil) */
  }
  /* v90u: a keyed pose: keys [[t,frame]...] hold a baked frame until the next key; xf [[t,lunge,lean,sq]...] is smoothstep-interpolated;
     trail {from,to,fade,o} is the weapon smear window (o overrides data/anim.json melee.trail). No hop, no lift: the feet stay planted. */
  function keyedPose(f, p, face, K, X, mode, nfr) {
    var i = 0, j;
    for (j = 0; j < K.length; j++) if (p >= K[j][0]) i = j;
    var R = { mode: mode, frame: K[i][1], face: face, fx: f.n, fxp: p, fxLoops: 0, fxKeyed: 1, fxN: nfr || 4 };
    if (f.blend > 0 && i > 0) { var kk = (p - K[i][0]) / f.blend; if (kk < 1) R.fxPrev = { frame: K[i - 1][1], a: f.blendAlpha * (1 - kk) }; }
    if (X && X.length) {
      var a = X[0], b = X[X.length - 1];
      for (j = 0; j < X.length - 1; j++) if (p >= X[j][0] && p <= X[j + 1][0]) { a = X[j]; b = X[j + 1]; break; }
      var u = b[0] > a[0] ? Math.min(1, Math.max(0, (p - a[0]) / (b[0] - a[0]))) : 1; u = u * u * (3 - 2 * u);
      R.fxXf = { lunge: a[1] + (b[1] - a[1]) * u, lean: a[2] + (b[2] - a[2]) * u, sq: a[3] + (b[3] - a[3]) * u };
    }
    var T = f.trail;
    if (T && p >= T.from) {
      var life = (T.o && T.o.life) || 0.6, kt = p <= T.to ? (p - T.from) / Math.max(1e-3, T.to - T.from) : 1 + (p - T.to) / Math.max(1e-3, T.fade || 0.2) * life;
      R.fxTrail = { k: kt, ang: face, o: T.o || null };
    }
    return R;
  }
  function heroLift(s) {
    var pl = w.ASHBOUND && w.ASHBOUND.state && w.ASHBOUND.state.player, f = pl && pl.fxPose; if (!f || !f.hop || !on()) return 0;
    var p = poseProgress(f); if (p < 0 || p >= 1) return 0;
    return -Math.sin(Math.min(1, p / 0.7) * Math.PI) * f.hop * s;
  }

  /* ---------- impacts ---------- */
  function onHit(ev) {
    if (!on() || !ev || ev.source !== "player" || ev.kind === "dot" || ev.kind === "thorns") return;
    var id = ev.fx || (lastCast && now - lastCast.t <= lastCast.win ? lastCast.id : null); if (!id) return;
    var def = skillDef(id); if (!def || !def.impact) return;
    if (id === "tripwire" || id === "bramble_bed" || id === "seed_scatter") return;
    if (hitBudget <= 0) return; hitBudget--;
    stats.impacts++;
    var t = ev.target, im = def.impact, p = pal(im.pal || def.pal);
    var prevBody = bodyFx; bodyFx = t && t.defId ? t : null;
    try { emit(im.emit || { n: 6, kind: "spark", speed: [2, 5], life: [0.2, 0.4] }, t.x, t.y, 0.5, 0, p, ev.crit ? 1.5 : 1, id); }
    finally { bodyFx = prevBody; }
    var AI = artSkill(id);
    if (AI && AI.impact) { var c0 = CUR; CUR = id; for (var ai = 0; ai < AI.impact.length; ai++) if (level() > 0 || !AI.impact[ai].fancy) addShape(AI.impact[ai], t.x, t.y, Math.random() * TAU, p).body = t; CUR = c0; }
    else if (im.ring && level() > 0 && !r419Hides(id)) addShape({ k: "nova", r: im.ring, dur: 0.22, grow: 0.5, lw: 0.06 }, t.x, t.y, 0, p);
    if (im.shake && ev.amount >= (im.shakeMin || 0) && ST && ST.settings && ST.settings.shake !== false) ST.shake = Math.min(6, (ST.shake || 0) + im.shake);
    if (im.flash) t.flash = Math.max(t.flash || 0, im.flash);
  }

  /* ---------- auras on the hero while a buff runs ---------- */
  /* v90p (redo): Blood for Iron "pay in blood, armor comes back thicker". Everything is drawn ON the hero's own sprite (recorded by index.html as
     window.AB_HERO_SPR = {img, x, y, w, h, m}), so nothing floats beside the body. Knobs: data/skill-fx-art.json plates[skillId] (fallback PLATE_DEF).
     Cast (~0.45 s): 8 blood drops / short red streaks are pulled OUT of the chest, then snap back in and lock into angular dark-iron plate segments
     (shoulders, chest, waist) clipped to the sprite, with a quick white-hot flash on the lock and a small ground ring pulse.
     Hold: dark steel tint on the sprite + steel rim with a faint ember edge (no stripes).
     End / shield break: the plating cracks and 5-8 iron shards fall away with gravity. */
  var PLATE_DEF = {
    castDur: 0.45, outEnd: 0.45, snapEnd: 0.78, drops: 8, dropOut: 0.55, chest: [0.47, 0.36], dropSize: 0.075, streak: 0.22,
    blood: "#b3121c", bloodHi: "#e8443f", bloodDark: "#5e070c",
    steel: "#3b4048", steelTint: 0.42, rim: "#8d97a3", rimW: 2, ember: "#d8702c", emberAlpha: 0.55,
    flash: "#fff6ea", flashDur: 0.14,
    plates: [
      { pts: [[0.36, 0.20], [0.50, 0.17], [0.52, 0.27], [0.40, 0.31], [0.33, 0.27]], from: [-0.5, -0.3] },
      { pts: [[0.52, 0.17], [0.64, 0.22], [0.66, 0.30], [0.55, 0.29]], from: [0.5, -0.3] },
      { pts: [[0.39, 0.31], [0.56, 0.29], [0.62, 0.40], [0.50, 0.46], [0.37, 0.42]], from: [0, -0.1] },
      { pts: [[0.38, 0.43], [0.50, 0.47], [0.60, 0.42], [0.58, 0.54], [0.40, 0.55]], from: [0, 0.2] },
      { pts: [[0.39, 0.56], [0.58, 0.55], [0.56, 0.64], [0.41, 0.65]], from: [0, 0.4] }
    ],
    seam: "#0e0f12", plateHi: "#aab3bd",
    ring: { r: 0.42, alpha: 0.55, w: 0.05, color: "#3a3230", edge: "#ff7a3c", pulse: 0.35 },
    shatter: { n: 7, dur: 0.55, speed: [0.25, 0.7], up: [0.6, 1.6], gravity: 7, size: 0.11 }
  };
  function plateOff(id) { var c = A && A.plates && A.plates[id]; return !!(c && c.enabled === false); }
  function plateCfg(id) { var c = A && A.plates && A.plates[id]; if (!c) return PLATE_DEF; var o = {}, k; for (k in PLATE_DEF) o[k] = PLATE_DEF[k]; for (k in c) o[k] = c[k]; return o; }
  function heroTall() { return (w.abRealHeightTiles && w.abRealHeightTiles()) || 1.33; }
  /* sprite-derived masks, cached per sprite image (WeakMap: dropped frames free them) */
  var SPRC = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function mkc(wd, ht) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(wd)); c.height = Math.max(1, Math.ceil(ht)); return c; }
  function tintOf(img, col) {
    var c = mkc(img.width, img.height), g = c.getContext("2d"); g.drawImage(img, 0, 0); g.globalCompositeOperation = "source-in"; g.fillStyle = col; g.fillRect(0, 0, c.width, c.height); return c;
  }
  function flashOf(h, c) { var m = sprMasks(h, c); if (!m.flash || m.flashCol !== c.flash) { m.flash = tintOf(h.img, c.flash); m.flashCol = c.flash; } return m.flash; }
  /* soft sprite edges (supersampled bakes) leave partial alpha; force the dilated ring to full alpha so it reads as a solid rim, keeping its edge */
  function solidify(cv, col) {
    try { var g = cv.getContext("2d"), id = g.getImageData(0, 0, cv.width, cv.height), d = id.data, rgb = hexRgb(col);
      for (var i = 0; i < d.length; i += 4) { if (d[i + 3] > 12) { d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = Math.min(255, d[i + 3] * 3); } }
      g.putImageData(id, 0, 0); } catch (e) {}
  }
  function hexRgb(h) { h = String(h || "#888888").replace("#", ""); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; var n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function heroSpr() { var h = w.AB_HERO_SPR; if (!h || !h.img || !h.img.width) return null; if (performance.now() - h.t > 400) return null; return h; }
  function sprMasks(h, c) {
    var img = h.img, key = c.steel + "|" + c.rim + "|" + c.ember + "|" + c.rimW, m = SPRC && SPRC.get(img);
    if (m && m.key === key) return m;
    var pad = 4, W = img.width + pad * 2, H = img.height + pad * 2;
    var steel = tintOf(img, c.steel), rimC = tintOf(img, c.rim), embC = tintOf(img, c.ember);
    /* rim = dilated silhouette minus silhouette */
    function dil(src, r) {
      var d = mkc(W, H), g = d.getContext("2d");
      for (var a = 0; a < 16; a++) { var an = a / 16 * TAU; g.drawImage(src, pad + Math.cos(an) * r, pad + Math.sin(an) * r); }
      g.drawImage(src, pad, pad); return d;
    }
    var r1 = c.rimW || 2, outer = dil(embC, r1 + 1.5), inner = dil(rimC, r1);
    solidify(outer, c.ember); solidify(inner, c.rim);
    outer.getContext("2d").globalCompositeOperation = "destination-out"; for (var q3 = 0; q3 < 3; q3++) outer.getContext("2d").drawImage(img, pad, pad);
    inner.getContext("2d").globalCompositeOperation = "destination-out"; for (var q4 = 0; q4 < 3; q4++) inner.getContext("2d").drawImage(img, pad, pad);
    /* alpha bbox of the sprite (for placing drops at the chest) */
    var bb = [0, 0, img.width, img.height], tx = null;
    try { var dd = img.getContext ? null : null; var tc = mkc(img.width, img.height), tg = tc.getContext("2d"); tg.drawImage(img, 0, 0); var px = tg.getImageData(0, 0, img.width, img.height).data;
      var x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; for (var y = 0; y < img.height; y += 2) for (var x = 0; x < img.width; x += 2) if (px[(y * img.width + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 >= 0) bb = [x0, y0, x1, y1];
      /* torso column: per-row median of opaque x across the chest band (ignores a sword or raised arm) */
      var meds = [], yA = Math.floor(bb[1] + (bb[3] - bb[1]) * 0.3), yB = Math.floor(bb[1] + (bb[3] - bb[1]) * 0.5);
      for (var yy = yA; yy <= yB; yy += 2) { var xsR = []; for (var xx = 0; xx < img.width; xx++) if (px[(yy * img.width + xx) * 4 + 3] > 40) xsR.push(xx); if (xsR.length) meds.push(xsR[xsR.length >> 1]); }
      if (meds.length) { meds.sort(function (a, b) { return a - b; }); tx = meds[meds.length >> 1]; } } catch (e) {}
    m = { key: key, pad: pad, steel: steel, outer: outer, inner: inner, bb: bb, tx: tx };
    if (SPRC) SPRC.set(img, m);
    return m;
  }
  /* draw in the hero sprite's own transform: local units = sprite CSS units */
  function sprBegin(ctx, h) { ctx.save(); ctx.setTransform(h.m.a, h.m.b, h.m.c, h.m.d, h.m.e, h.m.f); }
  function drawSpriteOverlay(ctx, h, img, alpha, pad, comp) {
    if (alpha <= 0.01) return; var k = h.w / h.img.width; pad = pad || 0;
    ctx.globalCompositeOperation = comp || "source-over"; ctx.globalAlpha = alpha;
    ctx.drawImage(img, h.x - pad * k, h.y - pad * k, img.width * k, img.height * k);
  }
  /* angular plate segments clipped to the sprite; lock = 0..1 (plates fly in from their 'from' offset and seat) */
  /* v90p pass 3: armor pieces built AROUND the silhouette in chest-relative units (x, y in multiples of the sprite's body height, origin = chest).
     Each plate has layer "back" (drawn, then the hero sprite is redrawn over it so it sits behind) or "front" (over the sprite).
     Plates are near-black gunmetal with a thin warm rim light on their top edge; they stick out past the body outline as angled slabs. */
  function platePath(g, P, cp, s, sc) {
    var cx = 0, cy = 0, n = P.pts.length, q;
    for (q = 0; q < n; q++) { cx += P.pts[q][0]; cy += P.pts[q][1]; } cx /= n; cy /= n;
    g.beginPath();
    for (q = 0; q < n; q++) { var X = cp.x + (cx + (P.pts[q][0] - cx) * sc) * s, Y = cp.y + (cy + (P.pts[q][1] - cy) * sc) * s; if (q) g.lineTo(X, Y); else g.moveTo(X, Y); }
    g.closePath();
    return { x: cp.x + cx * s, y: cp.y + cy * s };
  }
  function plateCenter(P, cp, s) { var cx = 0, cy = 0; for (var q = 0; q < P.pts.length; q++) { cx += P.pts[q][0]; cy += P.pts[q][1]; } return { x: cp.x + cx / P.pts.length * s, y: cp.y + cy / P.pts.length * s }; }
  function lerpCol(a, b, t) { var A1 = hexRgb(a), B1 = hexRgb(b); return "rgb(" + Math.round(A1[0] + (B1[0] - A1[0]) * t) + "," + Math.round(A1[1] + (B1[1] - A1[1]) * t) + "," + Math.round(A1[2] + (B1[2] - A1[2]) * t) + ")"; }
  function drawOnePlate(ctx, P, cp, s, c, sc, heat, alpha) {
    if (alpha <= 0.01 || sc <= 0.01) return;
    ctx.save(); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = alpha;
    var dk = P.layer === "back";
    platePath(ctx, P, cp, s, sc);
    var xs = P.pts.map(function (t) { return cp.x + t[0] * s; }), ys = P.pts.map(function (t) { return cp.y + t[1] * s; });
    var grd = ctx.createLinearGradient(Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys));
    var hi = dk ? c.plateMid : c.plateHi, lo = c.plateDark;
    if (heat > 0) { hi = lerpCol(hi, c.bloodHi, heat); lo = lerpCol(lo, c.blood, heat); }
    grd.addColorStop(0, hi); grd.addColorStop(1, lo);
    ctx.fillStyle = grd; ctx.fill();
    ctx.lineJoin = "miter"; ctx.lineWidth = Math.max(1.2, s * (c.edgeW || 0.018)); ctx.strokeStyle = c.seam; ctx.stroke();
    /* warm rim light on the top edge (first two points of each plate are its top edge) */
    var rl = (c.rimLight == null ? 0.9 : c.rimLight) * (dk ? 0.55 : 1) * (1 - heat);
    if (rl > 0.02) {
      var cx = 0, cy = 0, n = P.pts.length; for (var q = 0; q < n; q++) { cx += P.pts[q][0]; cy += P.pts[q][1]; } cx /= n; cy /= n;
      var a0 = P.pts[0], a1 = P.pts[1];
      ctx.beginPath(); ctx.moveTo(cp.x + (cx + (a0[0] - cx) * sc) * s, cp.y + (cy + (a0[1] - cy) * sc) * s); ctx.lineTo(cp.x + (cx + (a1[0] - cx) * sc) * s, cp.y + (cy + (a1[1] - cy) * sc) * s);
      ctx.globalAlpha = alpha * rl; ctx.lineWidth = Math.max(1, s * (c.rimLightW || 0.014)); ctx.strokeStyle = c.ember; ctx.lineCap = "round"; ctx.stroke();
    }
    ctx.restore();
  }
  /* layer: "back" or "front"; prog(i) -> {sc, heat, alpha} per plate */
  function drawPlateLayer(ctx, h, c, cp, layer, prog) {
    var pls = c.plates || PLATE_DEF.plates, s = cp.bh;
    for (var i = 0; i < pls.length; i++) { var P = pls[i]; if ((P.layer || "front") !== layer) continue; var st = prog(i); if (st) drawOnePlate(ctx, P, cp, s, c, st.sc, st.heat || 0, st.alpha == null ? 1 : st.alpha); }
  }
  function redrawHero(ctx, h) { ctx.save(); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1; ctx.drawImage(h.img, h.x, h.y, h.w, h.h); ctx.restore(); }
  /* full set of plates around the hero: back plates, the hero redrawn over them, steel tint, then front plates */
  function drawArmor(ctx, h, c, prog, tint) {
    var cp = chestPt(h, c), m = sprMasks(h, c);
    drawPlateLayer(ctx, h, c, cp, "back", prog);
    redrawHero(ctx, h);
    if (tint > 0) drawSpriteOverlay(ctx, h, m.steel, tint);
    drawPlateLayer(ctx, h, c, cp, "front", prog);
    return cp;
  }
  function chestPt(h, c) { var m = sprMasks(h, c), bb = m.bb, ch = c.chest || [0.5, 0.36]; var k = h.w / h.img.width;
    return { x: h.x + (m.tx != null ? m.tx : (bb[0] + (bb[2] - bb[0]) * ch[0])) * k, y: h.y + (bb[1] + (bb[3] - bb[1]) * ch[1]) * k, bh: (bb[3] - bb[1]) * k }; }
  function drawDrop(ctx, x, y, ang, len, r, fill, edge, al) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.globalAlpha = al; ctx.globalCompositeOperation = "source-over";
    ctx.lineWidth = Math.max(1, r * 0.35); ctx.strokeStyle = edge;
    ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(len, 0); ctx.quadraticCurveTo(0, r, -r * 0.9, 0); ctx.quadraticCurveTo(0, -r, len, 0); ctx.closePath(); ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function easeIn(t) { return t * t * t; }
  /* cast: drops fly OUT of the chest (0..outEnd), then each one flies IN to its plate, shifting red -> dark iron, and grows into the plate (outEnd..snapEnd) */
  /* ---------- bfi-art: painted armor plates (TTPC-153 pipeline: painted texture -> tools/r86_bfi_atlas.py -> assets/fx/bfi-plates.webp) ----------
     Scott (pt1428u): "plates of armor forming in the air and then sticking to the character". Cast timeline (effect progress p, 0..1):
       0..outEnd        blood drops fly OUT of the chest (kept from pass 3)
       outEnd..formEnd  the drops fly to hover spots around the hero and gather into painted plates that solidify in the air
       formEnd..1       the painted plates fly IN and stick onto shoulders / chest / waist, lock flash at the end
     Hold: the painted plates stay on the body. Break: painted shards (same art) burst off, fall and bounce.
     Knobs: data/skill-fx-art.json plates.life_spite_bulwark.art (fallback ART_DEF). */
  var PIMG = null, POK = false;
  function loadPlateArt(d) { if (!d || !d.plateAtlas || PIMG) return; var im = new Image(); im.decoding = "async"; im.onload = function () { POK = true; }; im.src = d.plateAtlas.src; PIMG = im; }
  var ART_DEF = {
    enabled: true, formEnd: 0.62,
    pieces: [
      { name: "back pauldron", sprite: "bfi_pauldron_l", layer: "back", at: [-0.2, -0.17], air: [-0.4, -0.42], size: 0.26 },
      { name: "back plate", sprite: "bfi_back", layer: "back", at: [-0.17, 0.02], air: [-0.52, -0.04], size: 0.22 },
      { name: "back tasset", sprite: "bfi_tasset", layer: "back", at: [-0.15, 0.2], air: [-0.42, 0.4], size: 0.22 },
      { name: "front pauldron", sprite: "bfi_pauldron_r", layer: "front", at: [0.18, -0.15], air: [0.42, -0.42], size: 0.27 },
      { name: "chest", sprite: "bfi_chest", layer: "front", at: [0.13, 0.02], air: [0.52, -0.02], size: 0.26 },
      { name: "front tasset", sprite: "bfi_waist", layer: "front", at: [0.13, 0.2], air: [0.42, 0.4], size: 0.24 }
    ],
    shards: ["bfi_shard0", "bfi_shard1", "bfi_shard2"], shardScale: 1.6,
    airAlphaIn: 0.5, holdTint: 0.12
  };
  function artCfg(c) { var a = c.art || {}, o = {}, k; for (k in ART_DEF) o[k] = ART_DEF[k]; for (k in a) o[k] = a[k]; return o; }
  function artOn(c) { var ac = artCfg(c); return !!(ac.enabled !== false && POK && A && A.sprites); }
  function sprRectP(name) { return A && A.sprites ? A.sprites[name] : null; }
  /* draw a painted sprite centred at (x, y); size = height in sprite units; flip mirrors it */
  var PTINT = null;
  function drawPlateArt(ctx, name, x, y, size, rot, alpha, flip, tint, comp) {
    var rc = sprRectP(name); if (!rc || alpha <= 0.01) return;
    var ht = size, wd = size * rc[2] / rc[3];
    ctx.save(); ctx.globalCompositeOperation = comp || "source-over"; ctx.globalAlpha = alpha; ctx.translate(x, y); if (rot) ctx.rotate(rot); if (flip) ctx.scale(-1, 1);
    if (tint) { /* red-hot while forming: tint the plate toward blood. v91n: tinted on a scratch canvas (the old source-atop fill ran on the game canvas and left a red rectangle behind every forming piece) */
      var tc = PTINT || (PTINT = mkc(160, 160)), tg = tc.getContext("2d"), tw = Math.min(160, rc[2]), th = Math.min(160, rc[3]);
      tg.globalCompositeOperation = "source-over"; tg.globalAlpha = 1; tg.clearRect(0, 0, 160, 160); tg.drawImage(PIMG, rc[0], rc[1], rc[2], rc[3], 0, 0, tw, th);
      tg.globalCompositeOperation = "source-atop"; tg.globalAlpha = tint.a; tg.fillStyle = tint.c; tg.fillRect(0, 0, tw, th);
      ctx.drawImage(tc, 0, 0, tw, th, -wd / 2, -ht / 2, wd, ht);
    } else ctx.drawImage(PIMG, rc[0], rc[1], rc[2], rc[3], -wd / 2, -ht / 2, wd, ht);
    ctx.restore(); artStats.sprites++;
  }
  /* placement of plate i at cast progress p: returns {x, y, vis, form, rot} in sprite units (origin = chest) */
  function platePose(i, P, cp, s, p, c, ac) {
    var outEnd = c.outEnd, formEnd = ac.formEnd;
    var airX = cp.x + P.air[0] * s, airY = cp.y + P.air[1] * s, onX = cp.x + P.at[0] * s, onY = cp.y + P.at[1] * s;
    if (p < outEnd) return null;
    if (ac.slam && P.hit != null) { /* v91n slam: every piece hovers where it formed, then drops hard onto ITS OWN anchor at P.hit (staggered, one clang each) */
      var fall = P.fall || ac.fall || 0.1, t0 = P.hit - fall, ld = ac.landDur || 0.1;
      if (p < t0) { var f0 = Math.max(0, Math.min(1, (p - outEnd) / (Math.max(0.05, Math.min(formEnd, t0) - outEnd)) * 1)); return { x: airX, y: airY, form: easeOut(f0), fly: 0, hov: 1 }; }
      var tt = Math.max(0, Math.min(1, (p - t0) / fall)), ee = tt * tt, gh2 = [];
      for (var g2 = 1; g2 <= 3; g2++) { var e2 = Math.pow(Math.max(0, tt - g2 * 0.13), 2); gh2.push({ x: airX + (onX - airX) * e2, y: airY + (onY - airY) * e2 }); }
      return { x: airX + (onX - airX) * ee, y: airY + (onY - airY) * ee, form: 1, fly: tt, rot: (1 - ee) * (P.rotFrom || 0), land: p >= P.hit ? (p - P.hit) / ld : -1, ghosts: tt > 0.05 && tt < 1 ? gh2 : null };
    }
    if (p < formEnd) { /* forming in the air: appears at the hover spot */
      var f = (p - outEnd) / (formEnd - outEnd); f = Math.max(0, Math.min(1, (f - i * 0.05) / 0.7));
      return { x: airX, y: airY, form: easeOut(f), fly: 0 };
    }
    var t = (p - formEnd) / (1 - formEnd); t = Math.max(0, Math.min(1, (t - i * 0.03) / 0.85)); var e = easeIn(t);
    var gh = []; for (var gk = 1; gk <= 3; gk++) { var eg = easeIn(Math.max(0, t - gk * 0.09)); gh.push({ x: airX + (onX - airX) * eg, y: airY + (onY - airY) * eg }); }
    return { x: airX + (onX - airX) * e, y: airY + (onY - airY) * e, form: 1, fly: t, ghosts: t > 0.02 && t < 0.98 ? gh : null };
  }
  function drawArtPlates(ctx, h, c, layer, poseFn, extraAlpha) {
    var ac = artCfg(c), cp = chestPt(h, c), s = cp.bh, pcs = ac.pieces;
    for (var i = 0; i < pcs.length; i++) {
      var P = pcs[i]; if ((P.layer || "front") !== layer) continue;
      var st = poseFn(i, P); if (!st || st.form <= 0.01) continue;
      var al = (extraAlpha == null ? 1 : extraAlpha) * (ac.airAlphaIn + (1 - ac.airAlphaIn) * st.form);
      var sc = 0.55 + 0.45 * st.form, ld1 = st.land != null && st.land >= 0 && st.land < 1 ? st.land : -1;
      if (ld1 >= 0) sc *= 1 + (ac.punch == null ? 0.2 : ac.punch) * (1 - ld1) * (1 - ld1);
      if (st.ghosts) for (var gq = st.ghosts.length - 1; gq >= 0; gq--) drawPlateArt(ctx, P.sprite, st.ghosts[gq].x, st.ghosts[gq].y, s * P.size * sc, (P.rot || 0), al * (0.36 - gq * 0.1), !!P.flip, { c: c.blood, a: 0.8 });
      if (st.fly > 0 && st.fly < 1) { /* ember glow trailing the flying plate */ ctx.save(); ctx.globalCompositeOperation = "lighter"; var gr0 = s * P.size * 0.8, gg0 = ctx.createRadialGradient(st.x, st.y, 0, st.x, st.y, gr0); gg0.addColorStop(0, "rgba(255,130,50,0.5)"); gg0.addColorStop(1, "rgba(255,60,10,0)"); ctx.fillStyle = gg0; ctx.beginPath(); ctx.arc(st.x, st.y, gr0, 0, TAU); ctx.fill(); ctx.restore(); }
      drawPlateArt(ctx, P.sprite, st.x, st.y, s * P.size * sc, (P.rot || 0) + (st.rot || 0), al, !!P.flip, st.form < 1 ? { c: c.blood, a: (1 - st.form) * 0.7 } : null);
      if (ld1 >= 0) bfiClang(ctx, st.x, st.y, s * P.size, ld1, i, ac);
    }
  }
  /* v91n: the clang when a piece lands: a short white-orange flash and a few spark streaks thrown off the anchor (sprite space, additive) */
  function bfiClang(ctx, x, y, sz, l, i, ac) {
    var fa = 1 - l; ctx.save(); ctx.globalCompositeOperation = "lighter";
    var r0 = sz * (0.35 + 0.5 * easeOut(l)), g = ctx.createRadialGradient(x, y, 0, x, y, r0);
    g.addColorStop(0, "rgba(255,244,222," + (0.85 * fa * fa).toFixed(3) + ")"); g.addColorStop(0.5, "rgba(255,150,60," + (0.4 * fa).toFixed(3) + ")"); g.addColorStop(1, "rgba(255,70,10,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r0, 0, TAU); ctx.fill();
    if (level() > 1 || ac.sparksLow) { var ns = ac.clangSparks == null ? 7 : ac.clangSparks; ctx.lineCap = "round"; ctx.strokeStyle = "#ffd9a0"; ctx.lineWidth = Math.max(1, sz * 0.035);
      for (var k = 0; k < ns; k++) { var an = (k / ns) * TAU + i * 1.3 + (k % 2) * 0.25, d0 = sz * (0.3 + 0.55 * easeOut(l)), d1 = d0 + sz * 0.22 * fa; ctx.globalAlpha = fa;
        ctx.beginPath(); ctx.moveTo(x + Math.cos(an) * d0, y + Math.sin(an) * d0); ctx.lineTo(x + Math.cos(an) * d1, y + Math.sin(an) * d1); ctx.stroke(); } }
    ctx.restore();
  }
  /* ---------- v91n: Blood for Iron look option B: a painted iron-shell BUBBLE (art.style "bubble"; "pieces" = the armor set) ----------
     Eight curved iron lames slam onto an ellipse around the hero, bottom first, each with a clang flash; the inside is a faint blood-red wash. Thin, translucent, never covers the hero. */
  var BFI_STYLE = null;
  function bfiStyle(c) {
    /* v91p (Scott t1591u): default is art.style = bubble. The remembered choice lives under a new key (art.styleKey, ab_bfi_style_v91p),
       so an old v91n choice in ab_bfi_style no longer overrides the default. ?bfi=bubble|pieces still switches and is remembered. */
    if (BFI_STYLE == null) { var o = null, k = artCfg(c).styleKey || "ab_bfi_style_v91p"; try { var q = /[?&]bfi=(bubble|pieces)/.exec(w.location.search); if (q) { o = q[1]; w.localStorage.setItem(k, o); } else o = w.localStorage.getItem(k); } catch (e) {} BFI_STYLE = (o === "bubble" || o === "pieces") ? o : ""; }
    return BFI_STYLE || (artCfg(c).style === "bubble" ? "bubble" : "pieces");
  }
  var BUB_ORDER = [90, 135, 45, 180, 0, -135, -45, -90]; /* degrees on the ellipse, screen y down: feet first, then up the sides, crown last */
  function bubGeo(h, c, ac) { var cp = chestPt(h, c), b = ac.bubble || {}, s = cp.bh; return { cx: cp.x + (b.cx || 0) * s, cy: cp.y + (b.cy == null ? 0.13 : b.cy) * s, rx: (b.rx || 0.46) * s, ry: (b.ry || 0.6) * s, th: (b.th || 0.075), s: s, cp: cp }; }
  /* castP: cast progress (null in the hold). alpha: overall. */
  function drawBfiBubble(ctx, h, c, ac, castP, alpha) {
    var g = bubGeo(h, c, ac), b = ac.bubble || {}, n = BUB_ORDER.length, gap = (b.gap == null ? 0.05 : b.gap), hit0 = b.hit0 == null ? 0.4 : b.hit0, stg = b.stagger == null ? 0.05 : b.stagger, fall = b.fall || 0.1, ld = ac.landDur || 0.1;
    ctx.save(); ctx.globalCompositeOperation = "source-over";
    var lock = 1, i;
    /* faint blood-red wash inside, only once most lames are down */
    var done = castP == null ? 1 : Math.max(0, Math.min(1, (castP - (hit0 + stg * 3)) / (stg * 5)));
    if (done > 0.01) { ctx.save(); ctx.translate(g.cx, g.cy); ctx.scale(1, g.ry / g.rx); var rg = ctx.createRadialGradient(0, 0, g.rx * 0.2, 0, 0, g.rx);
      rg.addColorStop(0, "rgba(120,10,16,0)"); rg.addColorStop(0.72, "rgba(140,12,18," + (0.05 * done * alpha).toFixed(3) + ")"); rg.addColorStop(1, "rgba(179,18,28," + ((b.wash == null ? 0.26 : b.wash) * done * alpha).toFixed(3) + ")");
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(0, 0, g.rx, 0, TAU); ctx.fill(); ctx.restore(); }
    for (i = 0; i < n; i++) {
      var a0 = BUB_ORDER[i] * Math.PI / 180 - Math.PI / n + gap, a1 = BUB_ORDER[i] * Math.PI / 180 + Math.PI / n - gap, sc = 1, al = alpha, l = -1;
      if (castP != null) { var hit = hit0 + i * stg, t0 = hit - fall; if (castP < t0 - 0.05) continue; var tt = Math.max(0, Math.min(1, (castP - t0) / fall)); sc = 1 + (1 - tt * tt) * (b.from || 0.75); al = alpha * Math.min(1, (castP - (t0 - 0.05)) / 0.05); if (castP >= hit) l = (castP - hit) / ld; }
      var rx = g.rx * sc, ry = g.ry * sc, th = g.th * (l >= 0 && l < 1 ? 1 + 0.25 * (1 - l) : 1);
      ctx.beginPath(); ctx.ellipse(g.cx, g.cy, rx, ry, 0, a0, a1); ctx.ellipse(g.cx, g.cy, rx * (1 - th), ry * (1 - th), 0, a1, a0, true); ctx.closePath();
      var mx = g.cx + Math.cos((a0 + a1) / 2) * rx, my = g.cy + Math.sin((a0 + a1) / 2) * ry, gr = ctx.createLinearGradient(mx - rx * 0.1, my - ry * 0.12, mx + rx * 0.1, my + ry * 0.12);
      gr.addColorStop(0, c.plateHi); gr.addColorStop(0.5, c.plateMid); gr.addColorStop(1, c.plateDark);
      ctx.globalAlpha = al * (b.body == null ? 0.82 : b.body); ctx.fillStyle = gr; ctx.fill();
      ctx.globalAlpha = al * 0.9; ctx.lineJoin = "miter"; ctx.lineWidth = Math.max(1, g.s * 0.012); ctx.strokeStyle = c.seam; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(g.cx, g.cy, rx, ry, 0, a0 + 0.03, a1 - 0.03); ctx.globalAlpha = al * 0.75; ctx.lineWidth = Math.max(1, g.s * 0.012); ctx.strokeStyle = c.ember; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(g.cx, g.cy, rx * (1 - th * 0.55), ry * (1 - th * 0.55), 0, a0 + 0.1, a1 - 0.1); ctx.globalAlpha = al * 0.4; ctx.lineWidth = Math.max(1, g.s * 0.008); ctx.strokeStyle = c.blood; ctx.stroke();
      if (l >= 0 && l < 1) bfiClang(ctx, mx, my, g.s * 0.26, l, i, ac);
    }
    ctx.restore();
  }
  function drawArtArmorSet(ctx, h, c, poseFn, tint, alpha) {
    var m = sprMasks(h, c), ac = artCfg(c);
    drawArtPlates(ctx, h, c, "back", poseFn, alpha);
    redrawHero(ctx, h);
    if (tint > 0) drawSpriteOverlay(ctx, h, m.steel, tint);
    drawArtPlates(ctx, h, c, "front", poseFn, alpha);
  }
  /* bfi-art cast: blood out of the chest -> drops gather into painted plates hovering in the air -> plates fly in and stick -> lock */
  function drawBloodPlateArt(ctx, f, p, c, h, cp, s, nd) {
    var ac = artCfg(c), pcs = ac.pieces, np = pcs.length, outEnd = c.outEnd, formEnd = ac.formEnd;
    sprBegin(ctx, h);
    var landT = p <= formEnd ? 0 : Math.min(1, (p - formEnd) / (1 - formEnd));
    var bub = bfiStyle(c) === "bubble";
    if (bub) { drawBfiBubble(ctx, h, c, ac, p, 1); formEnd = (ac.bubble && ac.bubble.gatherEnd) || 0.34; } /* the drops only gather as far as the ring; the lames then slam */
    else drawArtArmorSet(ctx, h, c, function (i, P) { return platePose(i, P, cp, s, p, c, ac); }, (c.steelTint || 0) * landT, 1);
    ctx.globalCompositeOperation = "source-over";
    for (var i = 0; i < nd; i++) {
      var a = -Math.PI * 0.95 + (i / (nd - 1)) * Math.PI * 1.9 + (i % 2 ? 0.12 : -0.08);
      var far = (c.dropOut || 0.6) * s * (0.85 + 0.3 * ((i * 7) % 3) / 2);
      var ox = cp.x + Math.cos(a) * far * 1.15, oy = cp.y + Math.sin(a) * far * 0.8, r = s * c.dropSize * 0.5;
      if (p < outEnd) {
        var t = easeOut(p / outEnd);
        drawDrop(ctx, cp.x + (ox - cp.x) * t, cp.y + (oy - cp.y) * t, a, s * c.streak * (0.35 + 0.65 * t), r, c.blood, c.bloodDark, 1);
      } else if (p < formEnd) {
        var P = pcs[i % np], ax = cp.x + P.air[0] * s, ay = cp.y + P.air[1] * s;
        if (bub) { var bg = bubGeo(h, c, ac); ax = bg.cx + Math.cos(a) * bg.rx; ay = bg.cy + Math.sin(a) * bg.ry; }
        var u = (p - outEnd) / (formEnd - outEnd); u = Math.max(0, Math.min(1, (u - (i % np) * 0.03) / 0.6)); if (u >= 1) continue; var ue = easeIn(u * 0.8 + 0.2 * u);
        var x2 = ox + (ax - ox) * ue, y2 = oy + (ay - oy) * ue, ang = Math.atan2(ay - oy, ax - ox);
        drawDrop(ctx, x2, y2, ang, s * c.streak * (1 - 0.45 * ue), r * (1 + 0.3 * ue), lerpCol(c.blood, c.plateMid, ue * ue), lerpCol(c.bloodDark, c.seam, ue * ue), 1 - 0.2 * ue);
      }
    }
    /* forming glow: a blood-red / ember glow where each plate gathers, fading as it solidifies */
    if (!bub && p >= outEnd && p < formEnd + 0.12) {
      ctx.globalCompositeOperation = "lighter";
      for (var j = 0; j < np; j++) {
        var Q = pcs[j], pose = platePose(j, Q, cp, s, p, c, ac); if (!pose) continue; var g = pose.fly > 0 ? 0 : (1 - pose.form) * 0.9 + 0.1; if (pose.form <= 0) g = 0;
        if (g <= 0.02) continue; var gr = s * Q.size * 0.9, gg = ctx.createRadialGradient(pose.x, pose.y, 0, pose.x, pose.y, gr);
        gg.addColorStop(0, "rgba(255,120,50," + (0.55 * g).toFixed(3) + ")"); gg.addColorStop(1, "rgba(180,20,10,0)"); ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(pose.x, pose.y, gr, 0, TAU); ctx.fill();
      }
    }
    if (p >= (bub && ac.bubble && ac.bubble.lockAt ? ac.bubble.lockAt : (ac.lockAt || 0.9)) && !f.locked) { f.locked = true; plateLock[f.id || "life_spite_bulwark"] = now; }
    if (p >= 0.995) { var se = c.art && c.art.sparks; if (!f.sparks && se !== false) { f.sparks = true; emit({ n: 14, kind: "spark", speed: [1.2, 3.2], up: [0.4, 2.2], life: [0.25, 0.5], size: [2, 3.5], colors: ["core", "main"], gravity: 5 }, f.x, f.y, 0.55, 0, pal("bulwark"), 1, f.id); } }
    ctx.restore();
  }
  function drawBloodPlate(ctx, f, p) {
    var c = plateCfg(f.id || "life_spite_bulwark"), h = heroSpr(); if (!h) return;
    var cp = chestPt(h, c), s = cp.bh, pls = c.plates || PLATE_DEF.plates, nd = Math.max(pls.length, level() === 1 ? Math.ceil(c.drops * 0.75) : c.drops);
    var outEnd = c.outEnd, snapEnd = c.snapEnd;
    if (artOn(c)) { drawBloodPlateArt(ctx, f, p, c, h, cp, s, nd); return; }
    sprBegin(ctx, h);
    var lockT = p <= outEnd ? 0 : Math.min(1, (p - outEnd) / (snapEnd - outEnd));
    /* plates growing from the arriving drops */
    drawArmor(ctx, h, c, function (i) {
      var li = Math.max(0, Math.min(1, (lockT - i * 0.04) / 0.8)); if (li <= 0.55) return null; var g = (li - 0.55) / 0.45;
      return { sc: 0.35 + 0.65 * easeOut(g), heat: 1 - g, alpha: 1 };
    }, (c.steelTint || 0) * lockT);
    for (var i = 0; i < nd; i++) {
      var a = -Math.PI * 0.95 + (i / (nd - 1)) * Math.PI * 1.9 + (i % 2 ? 0.12 : -0.08);
      var far = (c.dropOut || 0.6) * s * (0.85 + 0.3 * ((i * 7) % 3) / 2);
      var ox = cp.x + Math.cos(a) * far * 1.15, oy = cp.y + Math.sin(a) * far * 0.8, r = s * c.dropSize * 0.5;
      if (p < outEnd) {
        var t = easeOut(p / outEnd), x = cp.x + (ox - cp.x) * t, y = cp.y + (oy - cp.y) * t;
        drawDrop(ctx, x, y, a, s * c.streak * (0.35 + 0.65 * t), r, c.blood, c.bloodDark, 1);
      } else {
        var li2 = Math.max(0, Math.min(1, (lockT - (i % pls.length) * 0.04) / 0.8)); if (li2 >= 0.7) continue;
        var tc = plateCenter(pls[i % pls.length], cp, s), u = easeIn(Math.min(1, li2 / 0.7));
        var x2 = ox + (tc.x - ox) * u, y2 = oy + (tc.y - oy) * u, ang = Math.atan2(tc.y - oy, tc.x - ox);
        drawDrop(ctx, x2, y2, ang, s * c.streak * (1 - 0.5 * u), r * (1 + 0.4 * u), lerpCol(c.blood, c.plateMid, u), lerpCol(c.bloodDark, c.seam, u), 1);
      }
    }
    if (p >= snapEnd && !f.locked) { f.locked = true; plateLock[f.id || "life_spite_bulwark"] = now; }
    ctx.restore();
  }
  var plateLive = {}, plateBreak = {}, plateLock = {};
  /* lock flash: white-hot flash on the sprite + bright orange-white ring burst around the body (lighter blend), flashDur seconds */
  /* v91n: final blood-iron sheen: a slanted glint band sweeps across the finished armor (left to right) with a faint blood-red wash; p = 0..1 over the lock flash */
  function bfiSheen(ctx, h, c, cp, s, p) {
    var ac = artCfg(c); if (ac.sheen === false) return;
    var u = Math.max(0, Math.min(1, p / (ac.sheenSpan || 0.85))), env = Math.sin(Math.min(1, u) * Math.PI); if (env <= 0.02) return;
    var bx = cp.x + (-0.5 + 1.0 * easeOut(u)) * s, wd = s * (ac.sheenW || 0.1), sk = s * 0.14, top = cp.y - 0.55 * s, bot = cp.y + 0.85 * s;
    ctx.save(); ctx.beginPath(); ctx.moveTo(bx - wd + sk, top); ctx.lineTo(bx + wd + sk, top); ctx.lineTo(bx + wd - sk, bot); ctx.lineTo(bx - wd - sk, bot); ctx.closePath(); ctx.clip();
    var A = ac.sheenAlpha == null ? 0.5 : ac.sheenAlpha;
    if (bfiStyle(c) === "bubble") { var g = bubGeo(h, c, ac); ctx.globalCompositeOperation = "lighter"; ctx.lineWidth = g.s * g.th * 1.3; ctx.strokeStyle = "rgba(255,170,110," + (A * env).toFixed(3) + ")"; ctx.beginPath(); ctx.ellipse(g.cx, g.cy, g.rx * (1 - g.th * 0.4), g.ry * (1 - g.th * 0.4), 0, 0, TAU); ctx.stroke(); }
    else {
      drawSpriteOverlay(ctx, h, flashOf(h, c), A * 0.35 * env, 0, "lighter");
      var pcs = ac.pieces; for (var i = 0; i < pcs.length; i++) { var P = pcs[i]; if ((P.layer || "front") !== "front") continue; drawPlateArt(ctx, P.sprite, cp.x + P.at[0] * s, cp.y + P.at[1] * s, s * P.size, P.rot || 0, A * env, !!P.flip, null, "lighter"); }
    }
    ctx.globalCompositeOperation = "lighter"; ctx.fillStyle = "rgba(190,30,30," + (0.08 * env).toFixed(3) + ")"; ctx.fillRect(bx - wd - sk * 2, top, wd * 2 + sk * 4, bot - top);
    ctx.restore();
  }
  function drawLockFlash(ctx, id, c) {
    var t0 = plateLock[id]; if (t0 == null) return; var fd = c.flashDur || 0.2, p = (now - t0) / fd; if (p >= 1 || p < 0) return;
    var h = heroSpr(); if (!h) return; var cp = chestPt(h, c), s = cp.bh;
    sprBegin(ctx, h);
    drawSpriteOverlay(ctx, h, flashOf(h, c), (c.flashAlpha == null ? 0.35 : c.flashAlpha) * (1 - p) * (1 - p), 0, "lighter");
    if (artOn(c) && bfiStyle(c) === "bubble") { /* ring glints are in the sheen below; no per-piece glows */ }
    else if (artOn(c)) { var acf = artCfg(c).pieces; ctx.globalCompositeOperation = "lighter"; for (var qi = 0; qi < acf.length; qi++) { var Pq = acf[qi], px = cp.x + Pq.at[0] * s, py = cp.y + Pq.at[1] * s, gr1 = s * Pq.size * (0.6 + 0.55 * easeOut(p)) * (c.lockGlowSize == null ? 1 : c.lockGlowSize), lga = (c.lockGlowAlpha == null ? 1 : c.lockGlowAlpha), g1 = ctx.createRadialGradient(px, py, 0, px, py, gr1); g1.addColorStop(0, "rgba(255,245,225," + (0.75 * lga * (1 - p)).toFixed(3) + ")"); g1.addColorStop(0.45, "rgba(255,130,40," + (0.45 * lga * (1 - p)).toFixed(3) + ")"); g1.addColorStop(1, "rgba(255,60,10,0)"); ctx.fillStyle = g1; ctx.beginPath(); ctx.arc(px, py, gr1, 0, TAU); ctx.fill(); } }
    if (artOn(c)) bfiSheen(ctx, h, c, cp, s, p);
    ctx.globalCompositeOperation = "lighter";
    var rr = s * ((c.flashStart || 0.2) + (c.flashRing || 0.6) * easeOut(p)), fade = (1 - p) * (1 - p);
    ctx.globalAlpha = fade * (c.flashGlow || 0.55);
    if (!artOn(c)) for (var gi = 3; gi >= 1; gi--) { ctx.fillStyle = gi === 1 ? c.flash : (c.flashWarm || "#ff8a2a"); ctx.beginPath(); ctx.arc(cp.x, cp.y, rr * (0.35 + 0.28 * gi), 0, TAU); ctx.globalAlpha = fade * (gi === 1 ? 0.25 : gi === 2 ? 0.14 : 0.06) * 2; ctx.fill(); }
    var lra = c.lockRingAlpha == null ? 1 : c.lockRingAlpha; ctx.globalAlpha = Math.min(1, fade * 1.4) * lra; ctx.lineWidth = Math.max(2.5, s * (c.flashRingW || 0.05) * (1 - 0.6 * p)); ctx.strokeStyle = c.flash;
    ctx.beginPath(); ctx.arc(cp.x, cp.y, rr, 0, TAU); ctx.stroke();
    ctx.globalAlpha = fade * lra; ctx.lineWidth = Math.max(1.5, s * 0.025); ctx.strokeStyle = c.flashWarm || "#ff8a2a";
    ctx.beginPath(); ctx.arc(cp.x, cp.y, rr * 1.18, 0, TAU); ctx.stroke();
    ctx.restore();
  }
  function plateShatter(id, pl) { plateBreak[id] = { t0: now, spr: heroSpr() }; }
  /* break: n heavy dark-iron shards burst off the plates, fall, bounce once on the ground and settle; a small dust puff where each lands */
  function drawShards(ctx, id, pl, c) {
    var br = plateBreak[id]; if (!br) return; var sh = c.shatter || PLATE_DEF.shatter, age = now - br.t0, life = sh.dur || 0.9, p = age / life;
    if (p >= 1) { delete plateBreak[id]; return; }
    var h = heroSpr() || br.spr; if (!h) return; var cp = chestPt(h, c), s = cp.bh, n = level() === 1 ? Math.ceil((sh.n || 12) * 0.7) : (sh.n || 12); stats.plateShards = (stats.plateShards || 0) + 1;
    var foot = h.y + h.h * (c.footShare == null ? 0.97 : c.footShare), G = sh.gravity * s, bounce = sh.bounce == null ? 0.35 : sh.bounce;
    sprBegin(ctx, h);
    var fadeA = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3, useArt = artOn(c);
    for (var i = 0; i < n; i++) {
      var sd = Math.sin(i * 12.9898 + 1.7) * 43758.5453; sd = sd - Math.floor(sd);
      var side = i % 2 ? 1 : -1, x0 = cp.x + side * s * (0.04 + 0.12 * sd), y0 = cp.y - s * 0.2 + s * 0.45 * (i / n);
      var vx = side * (sh.speed[0] + (sh.speed[1] - sh.speed[0]) * sd) * s, vy = -(sh.up[0] + (sh.up[1] - sh.up[0]) * (1 - sd)) * s;
      var sz = s * sh.size * (0.7 + 0.6 * sd), gy = foot - sz * 0.3 + s * 0.03 * ((i * 5) % 3);
      /* landing time: y0 + vy t + G t^2 / 2 = gy */
      var A2 = 0.5 * G, B2 = vy, C2 = y0 - gy, disc = B2 * B2 - 4 * A2 * C2, t1 = disc > 0 ? (-B2 + Math.sqrt(disc)) / (2 * A2) : 0;
      var x, y, rot, landed = age >= t1;
      if (!landed) { x = x0 + vx * age; y = y0 + vy * age + A2 * age * age; rot = age * (4 + 6 * sd) * side; }
      else {
        var vImp = vy + G * t1, v2 = -vImp * bounce, ta = age - t1, t2 = 2 * -v2 / G;
        var xl = x0 + vx * t1, rl = t1 * (4 + 6 * sd) * side;
        if (ta < t2) { x = xl + vx * 0.5 * ta; y = gy + v2 * ta + A2 * ta * ta; rot = rl + ta * 3 * side; }
        else { x = xl + vx * 0.5 * t2; y = gy; rot = rl + t2 * 3 * side; }
        /* dust puff at the first touch */
        var dp = ta / (sh.dustDur || 0.3);
        if (dp < 1) { ctx.save(); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = (sh.dustAlpha || 0.45) * (1 - dp) * fadeA; ctx.fillStyle = sh.dust || "#9a8b7a";
          for (var dq = -1; dq <= 1; dq++) { ctx.beginPath(); ctx.ellipse(xl + dq * sz * 0.6 * (0.5 + dp), gy + sz * 0.25, sz * (0.35 + 0.6 * dp), sz * (0.18 + 0.25 * dp), 0, 0, TAU); ctx.fill(); }
          ctx.restore(); }
      }
      if (useArt) { var ash = artCfg(c).shards, sn = ash[i % ash.length]; drawPlateArt(ctx, sn, x, y, sz * (artCfg(c).shardScale || 1.6), rot, fadeA, side < 0, null); continue; }
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = fadeA;
      ctx.beginPath(); ctx.moveTo(-sz * 0.6, -sz * 0.35); ctx.lineTo(sz * 0.2, -sz * 0.55); ctx.lineTo(sz * 0.65, -sz * 0.1); ctx.lineTo(sz * 0.35, sz * 0.45); ctx.lineTo(-sz * 0.5, sz * 0.35); ctx.closePath();
      var gg = ctx.createLinearGradient(-sz * 0.6, -sz * 0.55, sz * 0.6, sz * 0.45); gg.addColorStop(0, c.shardHi || c.plateMid); gg.addColorStop(1, c.shardFill || c.plateDark);
      ctx.fillStyle = gg; ctx.fill(); ctx.lineWidth = Math.max(1.2, sz * 0.1); ctx.strokeStyle = c.shardEdge || c.seam; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-sz * 0.5, -sz * 0.33); ctx.lineTo(sz * 0.18, -sz * 0.5); ctx.lineWidth = Math.max(1, sz * 0.08); ctx.strokeStyle = c.ember; ctx.globalAlpha = fadeA * 0.8; ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }
  /* v92t (Scott pt1685u): Iron Tithe shield on the hero. While the iron_tithe buff is up with absorb left, a translucent steel shell (painted Ash Ward dome
     recoloured to steel once into an offscreen canvas, cached) hugs the hero, with a steel rim and a thin arc on the rim that fills with the shield (absorb / cap).
     It gets stronger as the shield fills toward its cap, flashes when a cast tops it up, and cracks apart (short shard lines flying out) or fades when it breaks or runs out.
     Knobs: data/skill-fx-art.json titheShell. Drawing only: reads the buff, never changes it. */
  var TS_DEF = { enabled: true, id: "iron_tithe", sprite: "dome", tint: "#b9c9dc", tintMix: 0.82, rim: "#dfe9f5", rimDark: "#3a4656", arc: "#f3d59a",
    alphaMin: 0.3, alphaMax: 0.78, rimAlphaMin: 0.45, rimAlphaMax: 0.95, rimW: 2.2, arcW: 3.2,
    heightMul: 1.42, widthMul: 1.3, footPad: 0.14, groundBelow: 0.26, heroTiles: 1.33, breathe: 0.018, breatheRate: 2.2,
    flashMs: 320, flashAlpha: 0.6, breakMs: 460, breakShards: 9, breakDist: 0.55, fadeMs: 380, lowFlickerBelow: 0.2,
    legacyCastRing: false, hidePlateShields: true };
  var titheCv = null, titheCvKey = "", titheSt = { live: false, abs: 0, frac: 0, flashAt: -1e9, endAt: -1e9, endKind: "", endFrac: 0, frames: 0, drawn: 0, breaks: 0, fades: 0, flashes: 0 };
  function titheCfg() { var c = A && A.titheShell, o = {}, k; for (k in TS_DEF) o[k] = TS_DEF[k]; if (c) for (k in c) o[k] = c[k]; return o; }
  /* v93i (Scott pt1702u): while the painted Iron Tithe shell is up, the older Blood for Iron shield look (iron-lame bubble / armor plates,
     its cast animation, ground ring, lock flash and break shards) is not drawn over it; it comes back as soon as the Tithe shield ends.
     Drawing only. titheShell.hidePlateShields false = old behaviour. */
  var titheHide = { plate: 0, bloodplate: 0, shards: 0 };
  function titheCovers() {
    var st = ST || (w.ASHBOUND && w.ASHBOUND.state), pl = st && st.player; if (!pl || !on()) return false;
    var c = titheCfg(); if (c.enabled === false || c.hidePlateShields === false) return false;
    var bs = pl.buffs || []; for (var i = 0; i < bs.length; i++) if (bs[i].id === c.id && bs[i].remaining > 0 && bs[i].absorb > 0) return true;
    return false;
  }
  function tithePainted() { var c = titheCfg(); return !!(on() && c.enabled !== false && c.legacyCastRing === false); }
  function titheSprite(c) {
    var rc = AOK && AIMG ? sprRect(c.sprite, 0) : null; if (!rc) return null;
    var key = rc.join(",") + "|" + c.tint + "|" + c.tintMix;
    if (titheCv && titheCvKey === key) return titheCv;
    var cv = w.document.createElement("canvas"); cv.width = rc[2]; cv.height = rc[3];
    var g = cv.getContext("2d"); g.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], 0, 0, rc[2], rc[3]);
    g.globalCompositeOperation = "color"; g.globalAlpha = c.tintMix; g.fillStyle = c.tint; g.fillRect(0, 0, rc[2], rc[3]);
    g.globalAlpha = 1; g.globalCompositeOperation = "destination-in"; g.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], 0, 0, rc[2], rc[3]);
    titheCv = cv; titheCvKey = key; return cv;
  }
  function titheBox(c, base) {
    var tiles = (w.abRealHeightTiles && w.abRealHeightTiles()) || c.heroTiles || 1.33;
    var ht = S * tiles * c.heightMul, wd = S * tiles * c.widthMul, footIn = S * c.footPad;
    var cy = base.y + S * c.groundBelow + ht * 0.05 - ht / 2;
    return { x: base.x - wd / 2, y: cy - ht / 2, w: wd, h: ht, cx: base.x, cy: cy };
  }
  /* v93r (Scott t1719u / t1721u): "the small white bubble ... doesn't look like it belongs" = the Iron Tithe shield's flat pale-steel circle outline
     (titheShell rim #dfe9f5 + dark rim). New look: a warm ember energy dome hugging the hero. And "the big orange circle also needs some work" = the
     Vigil range ring (painted vigil_ring sprite: bright line + inner band, read as stacked rings). Knobs: data/skill-fx-art.json shieldFx. Drawing only. */
  var SF_TITHE_DEF = { id: "iron_tithe", widthMul: 1.18, heightMul: 1.36, groundBelow: 0.2, heroTiles: 1.33, groundRx: 1.0,
    fillRgb: "255,150,64", fillAlphaMin: 0.05, fillAlphaMax: 0.2, edgeRgb: "255,176,92", edgeAlphaMin: 0.12, edgeAlphaMax: 0.34,
    rimRgb: "255,206,140", rimHotRgb: "255,236,200", rimAlphaMin: 0.22, rimAlphaMax: 0.78, rimW: 2.0, rimTopFade: 0.85,
    innerGlowRgb: "255,170,90", innerGlowAlpha: 0.16, hexAlpha: 0.2, glowW: 5.0, glowAlpha: 0.22, groundRgb: "255,170,90", groundFillAlpha: 0.16, groundRimAlpha: 0.55, hexSize: 0.17, hexSpin: 0.05, pulse: 0.025, pulseRate: 2.0, alphaPulse: 0.08,
    flashMs: 420, flashAlpha: 0.55, hitMs: 460, hitAlpha: 0.7, breakMs: 560, breakShards: 12, breakDist: 0.6, fadeMs: 420, lowFlickerBelow: 0.2, fadeBelowSec: 0.35 };
  var SF_VIGIL_DEF = { id: "vigil", rgb: "236,184,104", alpha: 0.22, widthTiles: 0.045, glowRgb: "230,160,80", glowAlpha: 0.07, glowWidthTiles: 0.55,
    innerRgb: "226,170,96", innerAlpha: 0.05, castPulseSec: 0.55, castPulseAlpha: 0.3, fadeIn: 0.35, fadeLast: 1.0 };
  function shieldFxOn() { var F = A && A.shieldFx; return !!(F && F.enabled !== false); }
  function sfCfg(key, def) { var F = (A && A.shieldFx && A.shieldFx[key]) || {}, o = {}, k; for (k in def) o[k] = def[k]; for (k in F) o[k] = F[k]; return o; }
  function rgba(rgb, a) { return "rgba(" + rgb + "," + Math.max(0, Math.min(1, a)).toFixed(3) + ")"; }
  var domeSt = { live: false, abs: 0, frac: 0, rem: 0, flashAt: -1e9, hitAt: -1e9, hitAng: 0.6, endAt: -1e9, endKind: "", endFrac: 0, tracked: -1,
    drawn: 0, groundDrawn: 0, flashes: 0, hits: 0, breaks: 0, fades: 0, box: null, vigilDrawn: 0, vigilR: 0, vigilMaxR: 0 };
  function domeBox(c, pl, br) {
    var base = scr(pl.x, pl.y, 0), tiles = (w.abRealHeightTiles && w.abRealHeightTiles()) || c.heroTiles || 1.33;
    var ht = S * tiles * c.heightMul * br, wd = S * tiles * c.widthMul * br;
    var gy = base.y + S * c.groundBelow;           /* ground point under the feet = bottom of the dome */
    /* r189: a dome standing on the ground: equator at gy, top gy - ht. baseRy = iso squash of the ground circle. */
    var fl = c.baseFlatten;
    if (fl == null) { var L1 = Math.hypot(B.ex, B.fx), L2 = Math.hypot(B.ey, B.fy); fl = L1 && L2 ? L2 / L1 : 0.5; /* screen y/x extent of a ground circle */ }
    return { cx: base.x, cy: gy, rx: wd / 2, ry: ht, gy: gy, baseRy: wd / 2 * fl, tiles: tiles };
  }
  /* v93r: Shield Down (the Anvil Bash drawback) uses the same dome painter with its own state; domeSt points at the active one. */
  var titheSt_ = domeSt, sdMode = false;
  var sdSt = { live: false, abs: 0, frac: 1, rem: 0, maxRem: 0, flashAt: -1e9, hitAt: -1e9, hitAng: 0.6, endAt: -1e9, endKind: "fade", endFrac: 1, tracked: -1,
    drawn: 0, groundDrawn: 0, flashes: 0, hits: 0, breaks: 0, fades: 0, box: null };
  function domeBuff(pl, c) { var bs = pl.buffs || []; for (var i = 0; i < bs.length; i++) if (bs[i].id === c.id && bs[i].remaining > 0 && (sdMode || bs[i].absorb > 0)) return bs[i]; return null; }
  function sdCfg() { return sfCfg("shieldDown", SF_SD_DEF); }
  function sdTrack(pl, c) {
    if (sdSt.tracked === titheSt_.frameId) return; sdSt.tracked = titheSt_.frameId;
    var b = null, bs = pl.buffs || []; for (var i = 0; i < bs.length; i++) if (bs[i].id === c.id && bs[i].remaining > 0) b = bs[i];
    if (b) {
      if (!sdSt.live || b.remaining > sdSt.rem + 0.05) { sdSt.flashAt = now; sdSt.flashes++; sdSt.endAt = -1e9; sdSt.maxRem = b.remaining; }
      sdSt.maxRem = Math.max(sdSt.maxRem, b.remaining);
      sdSt.live = true; sdSt.rem = b.remaining;
      var life = Math.max(0, Math.min(1, b.remaining / Math.max(0.01, sdSt.maxRem)));
      sdSt.frac = c.lifeFade === false ? 1 : (c.lifeFloor == null ? 0.45 : c.lifeFloor) + (1 - (c.lifeFloor == null ? 0.45 : c.lifeFloor)) * life;
    } else if (sdSt.live) { sdSt.live = false; sdSt.endAt = now; sdSt.endFrac = sdSt.frac; sdSt.endKind = "break"; sdSt.breaks++; }
  }
  function domeTrack(pl, c) { /* once per frame (ground pass): apply / top-up flash, hit ripple, break / expire */
    if (domeSt.tracked === domeSt.frameId) return; domeSt.tracked = domeSt.frameId;
    var b = domeBuff(pl, c);
    if (b) {
      var frac = b.absorbMax > 0 ? Math.max(0, Math.min(1, b.absorb / b.absorbMax)) : 1;
      if (!domeSt.live) { domeSt.flashAt = now; domeSt.flashes++; domeSt.endAt = -1e9; }
      else if (b.absorb > domeSt.abs + 0.5) { domeSt.flashAt = now; domeSt.flashes++; }
      else if (b.absorb < domeSt.abs - 0.5) { domeSt.hitAt = now; domeSt.hits++; domeSt.hitAng = (domeSt.hits * 2.39996 + 0.5) % TAU; }
      domeSt.live = true; domeSt.abs = b.absorb; domeSt.rem = b.remaining; domeSt.frac = frac;
    } else if (domeSt.live) {
      domeSt.live = false; domeSt.endAt = now; domeSt.endFrac = domeSt.frac;
      domeSt.endKind = domeSt.rem > c.fadeBelowSec ? "break" : "fade"; if (domeSt.endKind === "break") domeSt.breaks++; else domeSt.fades++;
    }
  }
  function domeEndP(c) { var dur = (domeSt.endKind === "break" ? c.breakMs : c.fadeMs) / 1000, ep = (now - domeSt.endAt) / dur; return ep >= 0 && ep < 1 ? ep : -1; }
  function flash0(c, b) { var fp = (now - domeSt.flashAt) / (c.flashMs / 1000); return b && fp >= 0 && fp < 1 ? c.flashAlpha * (1 - fp) * 0.5 : 0; }
  function domeGround(ctx) { /* iso ground ellipse under the feet, drawn under the units */
    if (!shieldFxOn()) return;
    var st = ST, pl = st && st.player; if (!pl) return;
    if (!sdMode) { var tc = titheCfg(); if (tc.enabled === false) return; }
    var c = sdMode ? sdCfg() : sfCfg("tithe", SF_TITHE_DEF), b = domeBuff(pl, c); if (sdMode) sdTrack(pl, c); else domeTrack(pl, c);
    var a, grow = 1, frac = domeSt.frac;
    if (b) { a = (c.edgeAlphaMin + (c.edgeAlphaMax - c.edgeAlphaMin) * frac) * (1 + Math.sin(now * c.pulseRate) * c.alphaPulse); }
    else { var ep = domeEndP(c); if (ep < 0) return; a = (c.edgeAlphaMin + 0.1) * (1 - ep); grow = 1 + 0.3 * ep; frac = domeSt.endFrac; }
    var fp = (now - domeSt.flashAt) / (c.flashMs / 1000); if (b && fp >= 0 && fp < 1) a = Math.min(1, a + c.flashAlpha * (1 - fp) * 0.5);
    var tiles = (w.abRealHeightTiles && w.abRealHeightTiles()) || c.heroTiles || 1.33;
    var R = tiles * c.widthMul / 2 * c.groundRx * grow;  /* tiles */
    var ga = Math.min(1, a / Math.max(0.01, c.edgeAlphaMax));  /* 0..1 with shield fill */
    gBegin(ctx, pl.x, pl.y, 0);
    ctx.globalCompositeOperation = "lighter";
    var g = ctx.createRadialGradient(0, 0, R * 0.45, 0, 0, R * 1.12);
    g.addColorStop(0, rgba(c.groundRgb, 0)); g.addColorStop(0.78, rgba(c.groundRgb, c.groundFillAlpha * ga * 0.6)); g.addColorStop(0.92, rgba(c.groundRgb, c.groundFillAlpha * ga)); g.addColorStop(1, rgba(c.groundRgb, 0));
    ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 1.12, 0, TAU); ctx.fill();
    ctx.globalAlpha = Math.min(1, c.groundRimAlpha * ga + (flash0(c, b))); ctx.strokeStyle = "rgb(" + c.rimRgb + ")"; ctx.lineWidth = c.rimW * 0.8 / S; ctx.beginPath(); ctx.arc(0, 0, R * 0.92, 0, TAU); ctx.stroke();
    ctx.restore(); domeSt.groundDrawn++;
  }
  /* cached hex lattice: PAD px margin on every side so the slow drift never shows an edge. Cells fade toward the middle (none over the hero). */
  var hexCv = null, hexKey = "", HPAD = 24;
  function hexCanvas(bx, c, hs) {
    var rx = Math.round(bx.rx), ry = Math.round(bx.ry), key = rx + "|" + ry + "|" + hs.toFixed(1) + "|" + c.rimRgb;
    if (hexCv && hexKey === key) return hexCv;
    var cv = w.document.createElement("canvas"); cv.width = rx * 2 + HPAD * 2; cv.height = Math.round(ry * 1.5) + HPAD * 2;
    var g = cv.getContext("2d"), cx = rx + HPAD, cy = ry + HPAD;
    var rows = Math.ceil(cv.height / (hs * 0.866)) + 1, cols = Math.ceil(cv.width / (hs * 1.5)) + 2;
    g.lineWidth = 1;
    for (var r0 = 0; r0 < rows; r0++) for (var c0 = 0; c0 < cols; c0++) {
      var hx = c0 * hs * 1.5 - hs, hy = r0 * hs * 0.866 - hs + (c0 % 2 ? hs * 0.433 : 0);
      var d = Math.hypot((hx - cx) / rx, (hy - (cy - ry * 0.45)) / (ry * 0.75));
      var al = Math.max(0, Math.min(1, (d - (c.hexInner == null ? 0.62 : c.hexInner)) / 0.36));
      al *= Math.max(0.15, Math.min(1, (cy + HPAD * 0 - hy) / (ry * 0.9) + 0.35)); /* fainter toward the base clutter */
      if (al <= 0.02) continue; /* only near the rim */
      g.strokeStyle = rgba(c.rimRgb, al); g.beginPath();
      for (var v = 0; v < 6; v++) { var an = v / 6 * TAU, px_ = hx + Math.cos(an) * hs * 0.5, py_ = hy + Math.sin(an) * hs * 0.5; v ? g.lineTo(px_, py_) : g.moveTo(px_, py_); }
      g.closePath(); g.stroke();
    }
    hexCv = cv; hexKey = key; return cv;
  }
  /* silhouette: upper half-ellipse over the top + the FRONT half of the iso ground ellipse (the near rim), so it reads as a dome, not an egg */
  function domePath(ctx, bx, k) {
    k = k || 1; var rx = bx.rx * k, ry = bx.ry * k, by = bx.baseRy * k;
    ctx.beginPath();
    ctx.ellipse(bx.cx, bx.gy, rx, ry, 0, Math.PI, TAU, false);
    ctx.ellipse(bx.cx, bx.gy, rx, by, 0, 0, Math.PI, false);
    ctx.closePath();
  }
  function drawDome(ctx) {
    var st = ST, pl = st && st.player; if (!pl) return;
    var c = sdMode ? sdCfg() : sfCfg("tithe", SF_TITHE_DEF), low = level() < 2;
    var b = domeBuff(pl, c); if (sdMode) sdTrack(pl, c); else domeTrack(pl, c);
    var pulse = low ? 1 : 1 + Math.sin(now * c.pulseRate) * c.pulse;
    var bx = domeBox(c, pl, pulse); domeSt.box = bx;
    var frac = domeSt.frac, alphaK = 1, grow = 1;
    if (!b) {
      var ep = domeEndP(c); if (ep < 0) { domeSt.box = null; return; }
      if (domeSt.endKind === "break") { drawDomeBreak(ctx, bx, c, ep, low); return; }
      alphaK = 1 - ep; grow = 1 + 0.05 * ep; bx = domeBox(c, pl, pulse * grow);
    }
    if (b && c.lowFlickerBelow && frac < c.lowFlickerBelow) alphaK *= 0.7 + 0.3 * Math.sin(now * 17);
    var ap = low ? 1 : 1 + Math.sin(now * c.pulseRate) * c.alphaPulse;
    var fillA = (c.fillAlphaMin + (c.fillAlphaMax - c.fillAlphaMin) * frac) * alphaK * ap;
    var edgeA = (c.edgeAlphaMin + (c.edgeAlphaMax - c.edgeAlphaMin) * frac) * alphaK * ap;
    var rimA = (c.rimAlphaMin + (c.rimAlphaMax - c.rimAlphaMin) * frac) * alphaK * ap;
    var fp = (now - domeSt.flashAt) / (c.flashMs / 1000), flash = b && fp >= 0 && fp < 1 ? (1 - fp) : 0;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    /* dome fill: almost clear over the hero, warming toward the rim (bottom a little stronger, so it sits on the ground) */
    var gcy = bx.gy - bx.ry * 0.45;
    var g = ctx.createRadialGradient(bx.cx, gcy, bx.rx * 0.3, bx.cx, gcy, bx.rx * 1.05);
    var cA = (c.centerAlphaMin + (c.centerAlphaMax - c.centerAlphaMin) * frac) * alphaK * ap;
    g.addColorStop(0, rgba(c.fillRgb, cA)); g.addColorStop(0.62, rgba(c.fillRgb, cA + (fillA - cA) * 0.45)); g.addColorStop(0.9, rgba(c.edgeRgb, edgeA)); g.addColorStop(1, rgba(c.edgeRgb, edgeA * 0.5));
    ctx.save(); domePath(ctx, bx, 1); ctx.clip(); ctx.fillStyle = g; ctx.globalAlpha = 1;
    ctx.fillRect(bx.cx - bx.rx, bx.cy - bx.ry, bx.rx * 2, bx.ry * 2);
    var vg = ctx.createLinearGradient(0, bx.gy - bx.ry, 0, bx.gy + bx.baseRy); vg.addColorStop(0, rgba(c.fillRgb, 0)); vg.addColorStop(1, rgba(c.edgeRgb, edgeA * (c.bottomWarm == null ? 0.25 : c.bottomWarm) * alphaK));
    ctx.fillStyle = vg; ctx.fillRect(bx.cx - bx.rx, bx.cy - bx.ry, bx.rx * 2, bx.ry * 2); ctx.restore();
    /* soft inner glow low on the dome */
    if (!low) {
      var ig = ctx.createRadialGradient(bx.cx, bx.gy - bx.baseRy * 0.3, 0, bx.cx, bx.gy - bx.baseRy * 0.3, bx.rx * 0.9);
      ig.addColorStop(0, rgba(c.innerGlowRgb, c.innerGlowAlpha * (0.35 + 0.65 * frac) * alphaK)); ig.addColorStop(1, rgba(c.innerGlowRgb, 0));
      ctx.save(); domePath(ctx, bx, 0.98); ctx.clip(); ctx.fillStyle = ig; ctx.fillRect(bx.cx - bx.rx, bx.cy - bx.ry, bx.rx * 2, bx.ry * 2); ctx.restore();
    }
    /* faint hex cells on the shell, drifting slowly. Built once per size into a small cached canvas (perf), drawn clipped to the dome. */
    if (!low && c.hexAlpha > 0) {
      var hs = Math.max(5, bx.rx * c.hexSize * 2), per = hs * 1.5, dx = ((now * c.hexSpin * hs * 4) % per);
      var hc = hexCanvas(bx, c, hs), hrx = Math.round(bx.rx), hry = Math.round(bx.ry);
      var hp2 = (now - domeSt.hitAt) / (c.hitMs / 1000), hitK = b && hp2 >= 0 && hp2 < 1 ? (1 - hp2) * (c.hexHitBoost == null ? 2.5 : c.hexHitBoost) : 0;
      var shim = 0.75 + 0.25 * Math.sin(now * 2.3);
      ctx.save(); domePath(ctx, bx, 0.97); ctx.clip();
      ctx.globalAlpha = Math.min(1, c.hexAlpha * (0.4 + 0.6 * frac) * alphaK * shim * (1 + hitK));
      ctx.drawImage(hc, bx.cx - hrx - HPAD + dx - per, bx.gy - hry - HPAD);
      ctx.restore();
    }
    /* faint back half of the base ellipse, behind the hero's feet */
    if (c.baseBackAlpha > 0) { ctx.globalAlpha = rimA * c.baseBackAlpha; ctx.strokeStyle = "rgb(" + c.rimRgb + ")"; ctx.lineWidth = Math.max(1, c.rimW * 0.7);
      ctx.beginPath(); ctx.ellipse(bx.cx, bx.gy, bx.rx, bx.baseRy, 0, Math.PI, TAU, false); ctx.stroke(); ctx.globalAlpha = 1; }
    /* thin rim, bright low down and fading toward the top: no hard flat line */
    var lg = ctx.createLinearGradient(0, bx.gy - bx.ry, 0, bx.gy + bx.baseRy * 0.6);
    lg.addColorStop(0, rgba(c.rimRgb, rimA * (1 - c.rimTopFade))); lg.addColorStop(0.35, rgba(c.rimRgb, rimA * 0.12)); lg.addColorStop(0.7, rgba(c.rimRgb, rimA * 0.5)); lg.addColorStop(1, rgba(c.rimHotRgb, Math.min(1, rimA * 1.05)));
    ctx.globalAlpha = 1; ctx.strokeStyle = lg; ctx.lineWidth = c.rimW; domePath(ctx, bx, 1); ctx.stroke();
    if (!low) { ctx.globalAlpha = Math.min(1, rimA * c.glowAlpha / 0.22) * 0.9; ctx.strokeStyle = lg; ctx.lineWidth = c.glowW; domePath(ctx, bx, 1); ctx.stroke(); ctx.globalAlpha = 1; }
    /* apply / top-up: the dome lights up from the ground */
    if (flash > 0) {
      ctx.globalAlpha = c.flashAlpha * flash; ctx.strokeStyle = "rgb(" + c.rimHotRgb + ")"; ctx.lineWidth = c.rimW * (1.2 + 1.6 * (1 - flash)); domePath(ctx, bx, 1 + 0.06 * (1 - flash)); ctx.stroke();
      ctx.globalAlpha = c.flashAlpha * 0.35 * flash; domePath(ctx, bx, 0.98); ctx.fillStyle = rgba(c.rimHotRgb, 1); ctx.fill();
    }
    /* hit ripple: a bright arc spreading from the impact point on the shell */
    var hp = (now - domeSt.hitAt) / (c.hitMs / 1000);
    if (b && hp >= 0 && hp < 1) {
      ctx.globalAlpha = c.hitAlpha * (1 - hp); ctx.strokeStyle = "rgb(" + c.rimHotRgb + ")"; ctx.lineWidth = c.rimW * (1.8 - hp);
      var span = 0.35 + 0.9 * hp, ha = domeSt.hitAng; if (Math.sin(ha) > 0) ha = -ha; /* impacts show on the dome wall */
      ctx.beginPath(); ctx.ellipse(bx.cx, bx.gy, bx.rx * 1.01, bx.ry * 1.01, 0, ha - span, ha + span); ctx.stroke();
      if (!low) { var ix = bx.cx + Math.cos(ha) * bx.rx, iy = bx.gy + Math.sin(ha) * bx.ry, rr = bx.rx * (0.12 + 0.35 * hp);
        var hg = ctx.createRadialGradient(ix, iy, 0, ix, iy, rr); hg.addColorStop(0, rgba(c.rimHotRgb, 0.55 * (1 - hp))); hg.addColorStop(1, rgba(c.rimHotRgb, 0));
        ctx.globalAlpha = 1; ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(ix, iy, rr, 0, TAU); ctx.fill(); }
    }
    ctx.restore(); domeSt.drawn++;
  }
  function drawDomeBreak(ctx, bx, c, ep, low) {
    var n = low ? Math.ceil(c.breakShards / 2) : c.breakShards, fr = domeSt.endFrac;
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.35 * (1 - ep) * (0.4 + 0.6 * fr); ctx.fillStyle = rgba(c.edgeRgb, 1); domePath(ctx, bx, 1 + 0.12 * ep); ctx.fill();
    ctx.globalAlpha = 0.9 * (1 - ep); ctx.strokeStyle = "rgb(" + c.rimHotRgb + ")"; ctx.lineWidth = Math.max(1.2, c.rimW);
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var a0 = Math.PI + (i + 0.5) / n * Math.PI + 0.1, d0 = 1 + c.breakDist * ep, len = 0.2 * (1 - ep) + 0.04;
      var x0 = bx.cx + Math.cos(a0) * bx.rx * d0, y0 = bx.cy + Math.sin(a0) * bx.ry * d0 + ep * ep * S * 0.35;
      var x1 = bx.cx + Math.cos(a0) * bx.rx * (d0 + len), y1 = bx.cy + Math.sin(a0) * bx.ry * (d0 + len) + ep * ep * S * 0.35;
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
      if (!low && i % 2 === 0) { var a1 = a0 + 0.22; ctx.moveTo(bx.cx + Math.cos(a0) * bx.rx * (0.75 + 0.3 * ep), bx.cy + Math.sin(a0) * bx.ry * (0.75 + 0.3 * ep)); ctx.lineTo(bx.cx + Math.cos(a1) * bx.rx * (0.95 + 0.3 * ep), bx.cy + Math.sin(a1) * bx.ry * (0.95 + 0.3 * ep)); }
    }
    ctx.stroke();
    ctx.restore(); domeSt.drawn++;
  }
  /* Vigil: ONE faint thin ground ring exactly on the real aura radius, with a soft glow band just inside and a faint inner gradient; quick pulse on cast. */
  function vigilGround(ctx, b, R, pl) {
    var c = sfCfg("vigil", SF_VIGIL_DEF), low = level() < 2;
    if (b._fxT0 == null || b.remaining > (b._fxRem || 0) + 0.3) b._fxT0 = now; b._fxRem = b.remaining;
    var age = now - b._fxT0, fa = Math.min(1, b.remaining / c.fadeLast) * Math.min(1, age / Math.max(0.01, c.fadeIn));
    var cp = Math.max(0, 1 - age / Math.max(0.01, c.castPulseSec));
    gBegin(ctx, pl.x, pl.y, 0); ctx.globalCompositeOperation = "lighter";
    if (!low) {
      var g = ctx.createRadialGradient(0, 0, R * 0.3, 0, 0, R); g.addColorStop(0, rgba(c.innerRgb, 0)); g.addColorStop(1, rgba(c.innerRgb, c.innerAlpha * fa));
      ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
      ctx.globalAlpha = c.glowAlpha * fa; ctx.strokeStyle = "rgb(" + c.glowRgb + ")"; ctx.lineWidth = c.glowWidthTiles; ctx.beginPath(); ctx.arc(0, 0, R - c.glowWidthTiles * 0.5, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = Math.min(1, c.alpha * fa + c.castPulseAlpha * cp * cp); ctx.strokeStyle = "rgb(" + c.rgb + ")"; ctx.lineWidth = c.widthTiles * (1 + 0.8 * cp);
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
    if (cp > 0 && !low) { ctx.globalAlpha = c.castPulseAlpha * 0.6 * cp; ctx.lineWidth = c.widthTiles * 2; ctx.beginPath(); ctx.arc(0, 0, R * (1 - 0.12 * cp), 0, TAU); ctx.stroke(); }
    ctx.restore(); domeSt.vigilDrawn++; domeSt.vigilR = R; domeSt.vigilMaxR = R;
    return true;
  }
  /* v93r (parent design call 23:18): Shield Down is a DRAWBACK, so no bubble. Old thin white circle is skipped; instead:
     cast: a few small cracked shield-plate shards (dull iron, faint red-ember edge) break off and drift down around the hero;
     hold: 2-3 small fragments slowly orbit low near the ground, fading as the 3 s run out; end: they drop and fade.
     Ground: faint cracked dark-red iso mark under the feet, under the units, fading with time. Hero stays fully readable. */
  var SF_SD_DEF = { id: "shield_down", enabled: true, heroTiles: 1.33, groundBelow: 0.2,
    shardCount: 6, shardLowCount: 3, shardSec: 0.95, shardSize: 0.11, shardSpeed: 0.55, shardUp: 0.35, shardGravity: 1.6, shardAlpha: 0.85,
    orbitCount: 3, orbitLowCount: 2, orbitRx: 0.5, orbitRate: 0.9, orbitSize: 0.1, orbitAlpha: 0.75, orbitBob: 0.03,
    ironRgb: "92,88,86", ironDarkRgb: "48,44,44", edgeRgb: "214,84,52", edgeAlpha: 0.55,
    markRx: 0.62, markRgb: "150,40,30", markAlpha: 0.22, markCrackAlpha: 0.3, endSec: 0.35 };
  function sdCfg() { return sfCfg("shieldDown", SF_SD_DEF); }
  function sdOn() { return shieldFxOn() && sdCfg().enabled !== false; }
  function sdRnd(i, k) { var v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); }
  function sdHero(c) { var st = ST, pl = st && st.player; if (!pl) return null; var base = scr(pl.x, pl.y, 0);
    var tiles = (w.abRealHeightTiles && w.abRealHeightTiles()) || c.heroTiles || 1.33; return { pl: pl, x: base.x, gy: base.y + S * (c.groundBelow || 0), H: S * tiles }; }
  function sdPlate(ctx, x, y, sz, rot, a, c, crack) { /* small dull iron plate shard with a faint red-ember edge */
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalCompositeOperation = "source-over";
    ctx.beginPath(); ctx.moveTo(-sz * 0.55, -sz * 0.35); ctx.lineTo(sz * 0.15, -sz * 0.6); ctx.lineTo(sz * 0.6, -sz * 0.05); ctx.lineTo(sz * 0.3, sz * 0.55); ctx.lineTo(-sz * 0.45, sz * 0.4); ctx.closePath();
    ctx.globalAlpha = a; ctx.fillStyle = "rgb(" + c.ironRgb + ")"; ctx.fill();
    ctx.globalAlpha = a * 0.6; ctx.fillStyle = "rgb(" + c.ironDarkRgb + ")"; ctx.beginPath(); ctx.moveTo(-sz * 0.55, -sz * 0.35); ctx.lineTo(-sz * 0.45, sz * 0.4); ctx.lineTo(sz * 0.05, sz * 0.1); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = a * c.edgeAlpha; ctx.strokeStyle = "rgb(" + c.edgeRgb + ")"; ctx.lineWidth = Math.max(1, sz * 0.12); ctx.beginPath();
    ctx.moveTo(-sz * 0.55, -sz * 0.35); ctx.lineTo(sz * 0.15, -sz * 0.6); ctx.lineTo(sz * 0.6, -sz * 0.05); ctx.stroke();
    if (crack) { ctx.globalAlpha = a * 0.7; ctx.strokeStyle = "rgb(" + c.ironDarkRgb + ")"; ctx.lineWidth = Math.max(1, sz * 0.08); ctx.beginPath(); ctx.moveTo(-sz * 0.1, -sz * 0.45); ctx.lineTo(sz * 0.02, -sz * 0.05); ctx.lineTo(-sz * 0.12, sz * 0.35); ctx.stroke(); }
    ctx.restore();
  }
  function sdGround(ctx) {
    var st = ST, pl = st && st.player; if (!pl || !sdOn()) return;
    var c = sdCfg(); sdTrack(pl, c);
    var life = -1, endP = -1;
    if (sdSt.live) life = Math.max(0, Math.min(1, sdSt.rem / Math.max(0.01, sdSt.maxRem)));
    else { endP = (now - sdSt.endAt) / (c.endSec || 0.35); if (!(endP >= 0 && endP < 1)) return; life = 0; }
    var fade = sdSt.live ? 0.35 + 0.65 * life : (1 - endP) * 0.35;
    var tiles = (w.abRealHeightTiles && w.abRealHeightTiles()) || c.heroTiles || 1.33, R = tiles * c.markRx;
    gBegin(ctx, pl.x, pl.y, 0);
    ctx.globalCompositeOperation = "source-over";
    var g = ctx.createRadialGradient(0, 0, R * 0.1, 0, 0, R);
    g.addColorStop(0, rgba(c.markRgb, c.markAlpha * fade)); g.addColorStop(0.7, rgba(c.markRgb, c.markAlpha * 0.6 * fade)); g.addColorStop(1, rgba(c.markRgb, 0));
    ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
    ctx.globalAlpha = c.markCrackAlpha * fade; ctx.strokeStyle = "rgb(" + c.markRgb + ")"; ctx.lineWidth = 0.035; ctx.beginPath();
    for (var i = 0; i < 5; i++) { var a0 = i * 1.2566 + 0.4, r1 = R * (0.35 + 0.2 * sdRnd(i, 1)), r2 = R * (0.8 + 0.15 * sdRnd(i, 2));
      ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a0) * r1, Math.sin(a0) * r1); ctx.lineTo(Math.cos(a0 + 0.35) * r2, Math.sin(a0 + 0.35) * r2); }
    ctx.stroke(); ctx.restore(); sdSt.groundDrawn++;
  }
  function drawSdFx(ctx) {
    var st = ST, pl = st && st.player; if (!pl || !sdOn()) return;
    var c = sdCfg(), low = level() < 2; sdTrack(pl, c);
    var h = sdHero(c); if (!h) return;
    var castP = (now - sdSt.flashAt) / (c.shardSec || 0.95);
    var endP = sdSt.live ? -1 : (now - sdSt.endAt) / (c.endSec || 0.35);
    if (!sdSt.live && !(endP >= 0 && endP < 1) && !(castP >= 0 && castP < 1)) return;
    var life = sdSt.live ? Math.max(0, Math.min(1, sdSt.rem / Math.max(0.01, sdSt.maxRem))) : 0;
    ctx.save();
    /* cast: shards break off near the shield arm / waist and drift down to the ground */
    if (castP >= 0 && castP < 1) {
      var n = low ? c.shardLowCount : c.shardCount, t = castP * (c.shardSec || 0.95);
      for (var i = 0; i < n; i++) {
        var side = i % 2 ? 1 : -1, r1 = sdRnd(i, 3), r2 = sdRnd(i, 4);
        var x0 = h.x + side * h.H * (0.12 + 0.1 * r1), y0 = h.gy - h.H * (0.42 + 0.18 * r2);
        var vx = side * h.H * c.shardSpeed * (0.5 + 0.7 * r1), vy = -h.H * c.shardUp * (0.4 + 0.6 * r2), g = h.H * c.shardGravity;
        var x = x0 + vx * t * (1 - 0.4 * castP), y = y0 + vy * t + 0.5 * g * t * t;
        var floor = h.gy - h.H * 0.02; if (y > floor) y = floor;
        var a = c.shardAlpha * (castP < 0.6 ? 1 : 1 - (castP - 0.6) / 0.4);
        sdPlate(ctx, x, y, h.H * c.shardSize * (0.75 + 0.5 * r2), (r1 - 0.5) * 2 + t * side * (3 + 3 * r2), a, c, i % 2 === 0);
      }
      sdSt.shards = n;
    }
    /* hold: small fragments slowly orbit low near the ground, fading as the time runs out */
    if (sdSt.live || (endP >= 0 && endP < 1)) {
      var m = low ? c.orbitLowCount : c.orbitCount, rx = h.H * c.orbitRx, ry = rx * 0.5;
      var cy = h.gy - h.H * 0.04 + (endP >= 0 ? h.H * 0.05 * endP : 0);
      var a2 = c.orbitAlpha * (sdSt.live ? 0.25 + 0.75 * life : (1 - endP) * 0.25);
      var appear = Math.min(1, (now - sdSt.flashAt) / 0.35);
      for (var j = 0; j < m; j++) {
        var an = now * c.orbitRate * TAU * 0.25 + j / m * TAU + sdSt.flashes * 0.7;
        var ox = h.x + Math.cos(an) * rx, oy = cy + Math.sin(an) * ry + Math.sin(now * 2.1 + j) * h.H * c.orbitBob;
        sdPlate(ctx, ox, oy, h.H * c.orbitSize * (0.85 + 0.3 * sdRnd(j, 7)), an * 0.5 + j, a2 * appear, c, true);
      }
      sdSt.orbit = m;
    }
    ctx.restore(); sdSt.drawn++;
  }
  function drawTitheShell(ctx) {
    var st = ST, pl = st && st.player; if (!pl) return;
    if (shieldFxOn()) { try { drawDome(ctx); } catch (e) { errs++; } try { drawSdFx(ctx); } catch (e) { errs++; } return; } /* v93r ember dome */
    var c = titheCfg(); if (c.enabled === false) return;
    titheSt.frames++;
    var bs = pl.buffs || [], b = null, i;
    for (i = 0; i < bs.length; i++) if (bs[i].id === c.id && bs[i].remaining > 0 && bs[i].absorb > 0) { b = bs[i]; break; }
    var base = scr(pl.x, pl.y, 0), bx = titheBox(c, base), low = level() < 2;
    if (b) {
      var frac = b.absorbMax > 0 ? Math.max(0, Math.min(1, b.absorb / b.absorbMax)) : 1;
      if (titheSt.live && b.absorb > titheSt.abs + 0.5) { titheSt.flashAt = now; titheSt.flashes++; }
      if (!titheSt.live) { titheSt.flashAt = now; titheSt.flashes++; titheSt.endAt = -1e9; }
      titheSt.live = true; titheSt.abs = b.absorb; titheSt.rem = b.remaining; titheSt.frac = frac; titheSt.drawn++;
      var pulse = 0.92 + 0.08 * Math.sin(now * c.breatheRate * 2);
      if (c.lowFlickerBelow && frac < c.lowFlickerBelow) pulse *= 0.75 + 0.25 * Math.sin(now * 0.017);
      var al = (c.alphaMin + (c.alphaMax - c.alphaMin) * frac) * pulse;
      var br = low ? 1 : 1 + Math.sin(now * c.breatheRate) * c.breathe;
      var spr = titheSprite(c);
      ctx.save();
      if (spr) { ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = Math.min(1, al); ctx.drawImage(spr, bx.cx - bx.w * br / 2, bx.cy - bx.h * br / 2, bx.w * br, bx.h * br); }
      else { ctx.globalAlpha = al * 0.5; ctx.fillStyle = c.tint; ctx.beginPath(); ctx.ellipse(bx.cx, bx.cy, bx.w / 2, bx.h / 2, 0, 0, TAU); ctx.fill(); }
      /* steel rim + the shield-fill arc (clockwise from the top) */
      var rx = bx.w * 0.47, ry = bx.h * 0.47;
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = c.rimAlphaMin + (c.rimAlphaMax - c.rimAlphaMin) * frac;
      ctx.lineWidth = c.rimW + 1.2; ctx.strokeStyle = c.rimDark; ctx.beginPath(); ctx.ellipse(bx.cx, bx.cy, rx, ry, 0, 0, TAU); ctx.stroke();
      ctx.lineWidth = c.rimW; ctx.strokeStyle = c.rim; ctx.beginPath(); ctx.ellipse(bx.cx, bx.cy, rx, ry, 0, 0, TAU); ctx.stroke();
      ctx.lineWidth = c.arcW; ctx.strokeStyle = c.arc; ctx.lineCap = "round"; ctx.beginPath(); ctx.ellipse(bx.cx, bx.cy, rx * 1.06, ry * 1.05, 0, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0.001, frac)); ctx.stroke();
      var fp = (now - titheSt.flashAt) / (c.flashMs / 1000);
      if (fp >= 0 && fp < 1) { /* top-up flash: a bright rim that swells out and fades */
        ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = c.flashAlpha * (1 - fp);
        ctx.lineWidth = c.rimW * (1.5 + 2 * fp); ctx.strokeStyle = "#ffffff"; ctx.beginPath(); ctx.ellipse(bx.cx, bx.cy, rx * (1 + 0.12 * fp), ry * (1 + 0.12 * fp), 0, 0, TAU); ctx.stroke();
        if (spr && !low) { ctx.globalAlpha = c.flashAlpha * 0.7 * (1 - fp); ctx.drawImage(spr, bx.x, bx.y, bx.w, bx.h); }
      }
      ctx.restore();
      return;
    }
    if (titheSt.live) { /* the shield just ended: broke (absorb used up) or ran out of time */
      titheSt.live = false; titheSt.endAt = now; titheSt.endFrac = titheSt.frac;
      titheSt.endKind = titheSt.rem > (c.fadeBelowSec == null ? 0.35 : c.fadeBelowSec) ? "break" : "fade"; /* used up while time was left = broken; otherwise it ran out */ if (titheSt.endKind === "break") titheSt.breaks++; else titheSt.fades++;
    }
    var dur = (titheSt.endKind === "break" ? c.breakMs : c.fadeMs) / 1000, ep = (now - titheSt.endAt) / dur;
    if (!(ep >= 0 && ep < 1)) return;
    var spr2 = titheSprite(c), rx2 = bx.w * 0.47, ry2 = bx.h * 0.47;
    ctx.save();
    if (titheSt.endKind === "fade") {
      if (spr2) { ctx.globalAlpha = c.alphaMin * titheSt.endFrac * 0.6 * (1 - ep) + 0.1 * (1 - ep); ctx.drawImage(spr2, bx.x, bx.y - ep * S * 0.15, bx.w, bx.h); }
      ctx.globalAlpha = 0.6 * (1 - ep); ctx.lineWidth = c.rimW; ctx.strokeStyle = c.rim; ctx.beginPath(); ctx.ellipse(bx.cx, bx.cy, rx2 * (1 + 0.08 * ep), ry2 * (1 + 0.08 * ep), 0, 0, TAU); ctx.stroke();
    } else {
      if (spr2) { ctx.globalAlpha = 0.7 * (1 - ep); ctx.drawImage(spr2, bx.cx - bx.w * (1 + 0.1 * ep) / 2, bx.cy - bx.h * (1 + 0.1 * ep) / 2, bx.w * (1 + 0.1 * ep), bx.h * (1 + 0.1 * ep)); }
      var n = low ? Math.ceil(c.breakShards / 2) : c.breakShards;
      ctx.globalAlpha = 0.95 * (1 - ep); ctx.strokeStyle = c.rim; ctx.lineWidth = Math.max(1.5, c.rimW);
      ctx.beginPath();
      for (i = 0; i < n; i++) {
        var a0 = i / n * TAU + 0.35, d0 = 1 + c.breakDist * ep, d1 = d0 + 0.16 * (1 - ep) + 0.05;
        var x0 = bx.cx + Math.cos(a0) * rx2 * d0, y0 = bx.cy + Math.sin(a0) * ry2 * d0 + ep * ep * S * 0.25;
        var x1 = bx.cx + Math.cos(a0) * rx2 * d1, y1 = bx.cy + Math.sin(a0) * ry2 * d1 + ep * ep * S * 0.25;
        ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
        var am = a0 + 0.12; ctx.moveTo(bx.cx + Math.cos(a0) * rx2 * 0.6, bx.cy + Math.sin(a0) * ry2 * 0.6); ctx.lineTo(bx.cx + Math.cos(am) * rx2 * (0.8 + 0.2 * ep), bx.cy + Math.sin(am) * ry2 * (0.8 + 0.2 * ep));
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  /* ---------- r348 (Dec 27): Garden of Thorns ultimate, painterly VFX (drawing only) ----------
     The Briar Stalker ultimate used to read as thin green line circles: the dashed aura ring + ticks
     (auras.garden_of_thorns k "ring"), the cast sigil / plant circles, the cast ring effect pushed by
     js/ab-tree-stalker.js and the thin circle under each Garden snare (index.html Pd).
     While the painted texture assets/fx/garden-of-thorns.webp (emerald/viridian bloom baked from the painted
     ember bloom, painted smoke mist and the painted orchard briar thicket) is loaded, those thin rings are
     skipped and replaced by: the feathered painted ground bloom, layered drifting toxic mist (painted smoke
     sprites recoloured viridian), painted briar clumps at each Garden snare, and subtle floating venom motes.
     Reads buff / trap positions and the aura radius only; never writes game state, radii, damage or timing.
     If the texture fails to load, the old drawing stays exactly as before. */
  var GARDEN_IMG = null, GARDEN_OK = false, GARDEN_BR = null, GARDEN_BR_OK = false, gardenMist = null, gardenMote = null;
  var gardenStats = { ground: 0, snares: 0, motes: 0 };
  (function loadGardenArt() {
    try {
      if (/(?:^|[?&])fxart=0(?:&|$)/.test(location.search || "")) return;
      var im = new Image(); im.decoding = "async"; im.onload = function () { GARDEN_OK = true; }; im.src = "assets/fx/garden-of-thorns.webp"; GARDEN_IMG = im;
      var br = new Image(); br.decoding = "async"; br.onload = function () { GARDEN_BR_OK = true; }; br.src = "assets/zonegfx/orchard/briar.webp"; GARDEN_BR = br;
    } catch (e) {}
  })();
  function gardenArtOn() { return GARDEN_OK && level() > 0; }
  function tintCanvas(src, sx, sy, sw, sh, stops) {
    var c = document.createElement("canvas"); c.width = sw; c.height = sh;
    var x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
    var id = x.getImageData(0, 0, sw, sh), d = id.data, hi = 1, i, lum = new Float32Array(sw * sh);
    for (i = 0; i < sw * sh; i++) { lum[i] = (0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]) / 255; if (d[i * 4 + 3] > 12 && lum[i] > hi) hi = lum[i]; }
    for (i = 0; i < sw * sh; i++) {
      var t = Math.min(1, lum[i] / hi), s0 = 0;
      while (s0 < stops.length - 2 && t > stops[s0 + 1][0]) s0++;
      var A0 = stops[s0], A1 = stops[s0 + 1], u = Math.max(0, Math.min(1, (t - A0[0]) / Math.max(1e-4, A1[0] - A0[0])));
      d[i * 4] = A0[1][0] + (A1[1][0] - A0[1][0]) * u; d[i * 4 + 1] = A0[1][1] + (A1[1][1] - A0[1][1]) * u; d[i * 4 + 2] = A0[1][2] + (A1[1][2] - A0[1][2]) * u;
    }
    x.putImageData(id, 0, 0); return c;
  }
  function gardenMistSprites() {
    if (gardenMist || !AOK || !A.sprites) return gardenMist;
    try {
      var out = [], ks = ["smoke0", "smoke1", "smoke2", "smoke3"];
      for (var i = 0; i < ks.length; i++) { var rc = A.sprites[ks[i]]; if (rc) out.push(tintCanvas(AIMG, rc[0], rc[1], rc[2], rc[3], [[0, [8, 40, 30]], [0.4, [20, 104, 72]], [0.75, [70, 184, 116]], [1, [184, 246, 190]]])); }
      var fr = A.sprites.flare; gardenMote = fr ? tintCanvas(AIMG, fr[0], fr[1], fr[2], fr[3], [[0, [20, 90, 40]], [0.5, [110, 230, 90]], [1, [226, 255, 170]]]) : null;
      gardenMist = out.length ? out : null;
    } catch (e) { gardenMist = null; }
    return gardenMist;
  }
  function gardenBuff(pl) { var bs = pl.buffs || []; for (var i = 0; i < bs.length; i++) if (bs[i].id === "garden_of_thorns" && bs[i].remaining > 0) return bs[i]; return null; }
  function gardenGround(ctx, pl) {
    if (!gardenArtOn()) return;
    var b = gardenBuff(pl), traps = (ST.world && ST.world.traps) || [], i;
    if (b) {
      var a = D.auras && D.auras.garden_of_thorns, R = (a && a.r) || 2.3;
      if (b._gdT0 == null || b.remaining > (b._gdRem || 0) + 0.3) b._gdT0 = now; b._gdRem = b.remaining; /* draw-only clock; recast restarts fade-in */
      var age = now - b._gdT0, grow = 1 - Math.pow(1 - Math.min(1, age / 0.45), 3);
      var fade = Math.min(1, age / 0.25) * Math.min(1, b.remaining / 0.8);
      var breath = 0.92 + 0.08 * Math.sin(now * 1.7);
      var ext = R * 1.42 * (0.72 + 0.28 * grow); /* texture rim is feathered; the painted briars sit around the snare ring */
      gBegin(ctx, pl.x, pl.y, 0);
      /* feathered emerald ground bloom under everything */
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.55 * fade * breath;
      var gb = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.25);
      gb.addColorStop(0, "rgba(150,255,150,0.30)"); gb.addColorStop(0.45, "rgba(48,190,96,0.22)"); gb.addColorStop(0.8, "rgba(20,120,70,0.10)"); gb.addColorStop(1, "rgba(10,70,46,0)");
      ctx.fillStyle = gb; ctx.beginPath(); ctx.arc(0, 0, R * 1.25, 0, TAU); ctx.fill(); ctx.restore();
      /* painted garden: bloom + briar tendrils + baked mist */
      ctx.save(); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 0.95 * fade;
      ctx.rotate(now * 0.05); ctx.drawImage(GARDEN_IMG, -ext, -ext, ext * 2, ext * 2); ctx.restore();
      /* layered toxic mist: painted smoke puffs drifting slowly over the garden */
      var ms = gardenMistSprites();
      if (ms && level() === 2) {
        ctx.save(); ctx.globalCompositeOperation = "source-over";
        for (i = 0; i < 9; i++) {
          var sp = ms[i % ms.length], an = i * 2.399 + now * (0.10 + 0.03 * (i % 3)) * (i % 2 ? 1 : -1);
          var dd = R * (0.30 + 0.62 * prnd(3.7, i)) + Math.sin(now * 0.6 + i) * R * 0.05;
          var mx = Math.cos(an) * dd, my = Math.sin(an) * dd, mw = R * (0.95 + 0.35 * prnd(5.1, i)) * (1 + 0.06 * Math.sin(now * 1.3 + i * 2));
          var mh = mw * sp.height / sp.width;
          ctx.globalAlpha = (0.30 + 0.14 * Math.sin(now * 0.9 + i * 1.7)) * fade;
          ctx.save(); ctx.translate(mx, my); ctx.rotate(an * 0.5 + i); ctx.drawImage(sp, -mw / 2, -mh / 2, mw, mh); ctx.restore();
        }
        ctx.restore();
      }
      ctx.restore();
      gardenStats.ground++;
    }
    /* painted briar clumps where the Garden snares sit (replaces their thin circles) */
    if (GARDEN_BR_OK) {
      for (i = 0; i < traps.length; i++) {
        var t = traps[i]; if (!t || t.skillId !== "garden_of_thorns" || !(t.life > 0)) continue;
        var cs = 1.15, armed = !(t.arm > 0);
        gBegin(ctx, t.x, t.y, 0);
        ctx.save(); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = (armed ? 0.95 : 0.6) * Math.min(1, t.life / 0.5);
        ctx.rotate(i * 1.3 + t.x * 0.7); ctx.drawImage(GARDEN_BR, -cs / 2, -cs / 2, cs, cs); ctx.restore();
        if (armed) { ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.35 + 0.15 * Math.sin(now * 3 + i);
          var cg = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.55); cg.addColorStop(0, "rgba(190,255,130,0.55)"); cg.addColorStop(1, "rgba(60,190,80,0)");
          ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(0, 0, 0.55, 0, TAU); ctx.fill(); ctx.restore(); }
        ctx.restore(); gardenStats.snares++;
      }
    }
  }
  function gardenAir(ctx, pl) {
    if (!gardenArtOn() || level() < 2) return;
    var b = gardenBuff(pl); if (!b) return;
    var a = D.auras && D.auras.garden_of_thorns, R = (a && a.r) || 2.3;
    var fade = Math.min(1, b.remaining / 0.8);
    gardenMistSprites();
    var mote = gardenMote;
    ctx.save();
    for (var i = 0; i < 16; i++) {
      var cyc = 2.6 + 1.4 * prnd(9.3, i), ph = ((now / cyc) + prnd(2.2, i)) % 1;
      var an = prnd(4.4, i) * TAU + now * 0.25 * (i % 2 ? 1 : -1), dd = R * (0.2 + 0.95 * prnd(6.6, i));
      var wx = pl.x + Math.cos(an) * dd, wy = pl.y + Math.sin(an) * dd;
      var o = scr(wx, wy, 0), sx = o.x + Math.sin(now * 1.1 + i) * S * 0.08, sy = o.y - S * (0.05 + ph * 1.15);
      var al = Math.sin(ph * Math.PI) * 0.85 * fade, sz = S * (0.10 + 0.10 * prnd(8.8, i));
      if (al <= 0.02) continue;
      ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = al;
      if (mote) ctx.drawImage(mote, sx - sz, sy - sz, sz * 2, sz * 2);
      else { ctx.fillStyle = "#b8ff80"; ctx.beginPath(); ctx.arc(sx, sy, sz * 0.3, 0, TAU); ctx.fill(); }
      gardenStats.motes++;
    }
    ctx.restore();
  }

  function drawAuras(ctx, layer) {
    if (layer === "g") { try { domeGround(ctx); } catch (e) { errs++; } try { sdGround(ctx); } catch (e) { errs++; } } /* v93r dome ground ellipse under the units */
    if (layer === "a") { try { drawTitheShell(ctx); } catch (e) { errs++; } }
    var st = ST, pl = st.player; if (!pl || !D.auras) return;
    var bs = pl.buffs || [];
    if (layer === "a") { var hideSh = titheCovers(); for (var bid in plateBreak) { if (hideSh) { titheHide.shards++; var brs = plateBreak[bid], shs = plateCfg(bid).shatter || PLATE_DEF.shatter; if (now - brs.t0 >= (shs.dur || 0.9)) delete plateBreak[bid]; continue; } drawShards(ctx, bid, pl, plateCfg(bid)); } } /* v93i */
    if (layer === "g") { /* v90p: plate auras crack when they end or the shield breaks */
      for (var pid in plateLive) { var bb = null; for (var j = 0; j < bs.length; j++) if (bs[j].id === pid) bb = bs[j];
        var alive = bb && bb.remaining > 0 && !(bb.absorbMax && bb.absorb <= 0);
        if (!alive && plateLive[pid]) { plateLive[pid] = false; plateShatter(pid, pl); } }
    }
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i]; if (!(b.remaining > 0)) continue;
      var a = D.auras[b.id]; if (!a) continue;
      if (a.k === "plate" && plateOff(b.id)) { a = a.v90oAura; if (!a) continue; }
      if (layer === "g") stats.auras++;
      var p = pal(a.pal), k = a.k, base = scr(pl.x, pl.y, 0), pulse = 0.75 + Math.sin(now * (a.rate || 4)) * 0.25;
      if (a.flicker) pulse *= (Math.sin(now * a.flicker) * Math.sin(now * a.flicker * 0.41) > -0.25 ? 1 : 0.12); /* v90o-diag: cracked-shield flicker (Shield Down) */
      if (layer === "g") {
        if (k === "plate") { /* v90p: a dark iron ring on the ground under the feet anchors the plating; a pulse when the plates lock */
          if (titheCovers()) continue; /* v93i */
          var prc = plateCfg(b.id), rg = prc.ring || PLATE_DEF.ring; if (b.absorbMax && b.absorb <= 0) continue;
          gBegin(ctx, pl.x, pl.y, 0); ctx.globalAlpha = rg.alpha; ctx.strokeStyle = rg.color; ctx.lineWidth = rg.w * 2; ctx.beginPath(); ctx.arc(0, 0, rg.r, 0, TAU); ctx.stroke();
          ctx.globalAlpha = rg.alpha * 0.8; ctx.strokeStyle = rg.edge; ctx.lineWidth = rg.w * 0.6; ctx.beginPath(); ctx.arc(0, 0, rg.r + rg.w, 0, TAU); ctx.stroke();
          var lk = plateLock[b.id]; if (lk != null) { var lp = (now - lk) / (rg.pulse || 0.35); if (lp < 1) { ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = (rg.pulseAlpha || 1) * (1 - lp); ctx.strokeStyle = rg.pulseColor || "#ffd9a8"; ctx.lineWidth = rg.w * (rg.pulseW || 1.2) * (1 - 0.5 * lp); ctx.beginPath(); ctx.arc(0, 0, rg.r * (0.8 + lp * 1.1), 0, TAU); ctx.stroke(); } }
          ctx.restore();
          continue;
        }
        if (k === "ring" || k === "blood" || k === "calm") {
          var R = a.r === "aura" ? (b.aura && b.aura.radius || 4) : (a.r || 1);
          if (b.id === "garden_of_thorns" && gardenArtOn()) continue; /* r348: painted Garden bloom replaces the dashed ring + ticks */
          if (k === "ring" && b.id === "vigil" && shieldFxOn() && vigilGround(ctx, b, R, pl)) continue; /* v93r: one faint Vigil ring */
          if (k === "ring" && artGroundAura(ctx, b, R, pulse, pl)) continue; /* v91n painted Vigil ring */
          gBegin(ctx, pl.x, pl.y, 0); ctx.rotate(now * (a.spin || 0.4));
          ctx.globalAlpha = 0.18 * pulse; ctx.fillStyle = col(p, "edge"); ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.75; ctx.strokeStyle = col(p, "main"); ctx.lineWidth = 0.06; ctx.setLineDash && ctx.setLineDash(k === "calm" ? [] : [0.35, 0.2]); ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke(); ctx.setLineDash && ctx.setLineDash([]);
          if (a.ticks) { ctx.strokeStyle = p.core; ctx.lineWidth = 0.05; ctx.beginPath(); for (var t = 0; t < a.ticks; t++) { var at = t / a.ticks * TAU; ctx.moveTo(Math.cos(at) * R * 0.9, Math.sin(at) * R * 0.9); ctx.lineTo(Math.cos(at) * R * 1.04, Math.sin(at) * R * 1.04); } ctx.stroke(); }
          ctx.restore();
        } else {
          gBegin(ctx, pl.x, pl.y, 0); ctx.globalAlpha = 0.35 * pulse; ctx.fillStyle = col(p, "edge"); ctx.beginPath(); ctx.arc(0, 0, a.r || 0.8, 0, TAU); ctx.fill(); ctx.restore();
        }
        continue;
      }
      if (k === "plate") { /* hold: gunmetal armor pieces around the silhouette (back pieces behind the hero, front pieces over it) + dark steel tint; lock flash on top */
        var pc = plateCfg(b.id), pfrac = b.absorbMax ? Math.max(0, Math.min(1, b.absorb / b.absorbMax)) : 1;
        if (b.absorbMax && b.absorb <= 0) continue;
        plateLive[b.id] = true;
        if (titheCovers()) { titheHide.plate++; continue; } /* v93i: painted Iron Tithe shell is up */
        var hs = heroSpr();
        if (hs) {
          var mk = sprMasks(hs, pc), casting = false;
          for (var fi = 0; fi < FX.length; fi++) if (FX[fi].k === "bloodplate" && !FX[fi].done && now - FX[fi].t0 < FX[fi].dur) casting = true;
          var hp_ = (pc.holdPlates == null ? 1 : pc.holdPlates) * (0.5 + 0.5 * pfrac), tf = pc.steelTint * (0.55 + 0.45 * pfrac);
          if (!casting) {
            sprBegin(ctx, hs);
            if (artOn(pc)) {
              var acp = artCfg(pc), hs_ = hp_ * (0.5 + 0.5 * pfrac), cpp = chestPt(hs, pc);
              if (bfiStyle(pc) === "bubble") { var bpul = 0.9 + 0.1 * Math.sin(now * 2.2); drawBfiBubble(ctx, hs, pc, acp, null, Math.min(1, (hs_ + 0.3) * bpul)); }
              else drawArtArmorSet(ctx, hs, pc, function (i, P) { return { x: cpp.x + P.at[0] * cpp.bh, y: cpp.y + P.at[1] * cpp.bh, form: 1, fly: 1 }; }, (acp.holdTint == null ? 0.12 : acp.holdTint) * (0.55 + 0.45 * pfrac), Math.min(1, hs_ + 0.3));
            }
            else if (hp_ >= 0.98 && tf > 0.001) { drawArmor(ctx, hs, pc, function () { return { sc: 1, alpha: 1 }; }, tf); }
            else {
              drawPlateLayer(ctx, hs, pc, chestPt(hs, pc), "back", function () { return { sc: 1, alpha: hp_ }; });
              redrawHero(ctx, hs);
              drawSpriteOverlay(ctx, hs, mk.steel, tf);
              drawPlateLayer(ctx, hs, pc, chestPt(hs, pc), "front", function () { return { sc: 1, alpha: hp_ }; });
            }
            drawSpriteOverlay(ctx, hs, mk.outer, (pc.emberAlpha + (artOn(pc) ? (artCfg(pc).glow || 0.25) * (0.55 + 0.45 * Math.sin(now * 3.1)) : 0)) * (0.6 + 0.4 * pfrac), 2, "lighter");
            ctx.restore();
          }
          drawLockFlash(ctx, b.id, pc);
        }
        continue;
      }
      if (k === "shell" && b.id === "shield_down" && sdOn()) { sdSt.skippedOld = (sdSt.skippedOld || 0) + 1; continue; } /* v93r: old thin white Shield Down circle replaced by falling/orbiting cracked plate shards */
      if (k === "shell" && artAuraDraw(ctx, b, base, pulse)) continue;
      if (k === "shell") {
        var rs = S * (a.r || 0.75); ctx.save(); ctx.globalAlpha = 0.18 + 0.1 * pulse; ctx.fillStyle = col(p, "edge"); ctx.beginPath(); ctx.ellipse(base.x, base.y - S * 0.55, rs, rs * 1.05, 0, 0, TAU); ctx.fill();
        ctx.globalAlpha = 0.65; ctx.strokeStyle = col(p, "main"); ctx.lineWidth = Math.max(1.5, S * 0.04); ctx.stroke();
        var frac = b.absorbMax ? Math.max(0, Math.min(1, b.absorb / b.absorbMax)) : 1; ctx.globalAlpha = 0.95; ctx.strokeStyle = p.core; ctx.lineWidth = Math.max(2, S * 0.06);
        ctx.beginPath(); ctx.ellipse(base.x, base.y - S * 0.55, rs, rs * 1.05, 0, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.stroke();
        var cy = base.y - S * 0.55, pat = a.pat; ctx.strokeStyle = col(p, "main"); ctx.lineWidth = Math.max(1, S * 0.025); ctx.globalAlpha = 0.55 * pulse; ctx.beginPath();
        if (pat === "hex") { for (var h = 0; h < 6; h++) { var ah = h / 6 * TAU + now * 0.3; ctx.moveTo(base.x + Math.cos(ah) * rs, cy + Math.sin(ah) * rs * 1.05); ctx.lineTo(base.x + Math.cos(ah + TAU / 6) * rs, cy + Math.sin(ah + TAU / 6) * rs * 1.05); ctx.moveTo(base.x, cy); ctx.lineTo(base.x + Math.cos(ah) * rs, cy + Math.sin(ah) * rs * 1.05); } }
        else if (pat === "wave") { for (var wv = -1; wv <= 1; wv++) { var yy = cy + wv * rs * 0.4; ctx.moveTo(base.x - rs * 0.9, yy); for (var q = 1; q <= 12; q++) ctx.lineTo(base.x - rs * 0.9 + q / 12 * rs * 1.8, yy + Math.sin(q * 1.2 + now * 4 + wv) * rs * 0.08); } }
        else if (pat === "cracks") { for (var c2 = 0; c2 < 5; c2++) { var ac = c2 * 1.37 + 0.4; ctx.moveTo(base.x, cy); ctx.lineTo(base.x + Math.cos(ac) * rs * 0.5, cy + Math.sin(ac) * rs * 0.45); ctx.lineTo(base.x + Math.cos(ac + 0.3) * rs * 0.95, cy + Math.sin(ac + 0.3) * rs); } }
        else if (pat === "facets") { for (var fa = 0; fa < 8; fa++) { var af = fa / 8 * TAU + now * 0.8; ctx.moveTo(base.x + Math.cos(af) * rs * 0.55, cy + Math.sin(af) * rs * 0.55); ctx.lineTo(base.x + Math.cos(af) * rs, cy + Math.sin(af) * rs * 1.05); } }
        else if (pat === "bands") { for (var bd = -2; bd <= 2; bd++) { ctx.moveTo(base.x - rs * Math.sqrt(1 - bd * bd / 9), cy + bd * rs * 0.33); ctx.lineTo(base.x + rs * Math.sqrt(1 - bd * bd / 9), cy + bd * rs * 0.33); } }
        else if (pat === "leaves") { for (var lf = 0; lf < 6; lf++) { var al = lf / 6 * TAU + now * 1.2, lx = base.x + Math.cos(al) * rs * 0.85, ly = cy + Math.sin(al) * rs * 0.9; ctx.moveTo(lx + S * 0.07, ly); ctx.ellipse(lx, ly, S * 0.07, S * 0.035, al, 0, TAU); } }
        ctx.stroke(); ctx.restore();
      } else if (k === "flames") {
        drawGlow(ctx, base.x, base.y - S * 0.5, S * 1.3, p.glow, 0.5 * pulse);
        if (Math.random() < dt * (a.emitRate || 30)) emit({ n: 1, kind: "ember", speed: [0.2, 0.8], up: [1.5, 3], life: [0.4, 0.8], size: [2, 3.5], ring: [0.2, 0.5], colors: ["main", "core"], gravity: 0, drag: 1 }, pl.x, pl.y, 0.2, 0, p);
      } else if (k === "motes") {
        var n = a.stacksFrom ? (b.stacks || 0) : (a.n || 5); n = Math.min(n, 10);
        ctx.save(); ctx.fillStyle = col(p, "main");
        for (var m = 0; m < n; m++) { var am = now * 3 + m / Math.max(1, n) * TAU, mx = base.x + Math.cos(am) * S * 0.55, my = base.y - S * 0.6 + Math.sin(am) * S * 0.2;
          ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(mx, my, Math.max(2, S * 0.06), 0, TAU); ctx.fill(); drawGlow(ctx, mx, my, S * 0.22, p.glow, 0.6); }
        ctx.restore();
      } else if (k === "shadow") {
        ctx.save(); ctx.globalAlpha = 0.35 * pulse; ctx.fillStyle = col(p, "edge"); ctx.beginPath(); ctx.ellipse(base.x, base.y - S * 0.55, S * 0.55, S * 0.8, 0, 0, TAU); ctx.fill(); ctx.restore();
        if (Math.random() < dt * (a.emitRate || 14)) emit({ n: 1, kind: "puff", speed: [0.1, 0.4], up: [0.4, 1], life: [0.6, 1.1], size: [5, 9], ring: [0.1, 0.4], colors: ["edge", "main"], lit: false }, pl.x, pl.y, 0.3, 0, p);
      } else if (k === "storm") {
        if (Math.random() < dt * (a.emitRate || 30)) emit({ n: 1, kind: "flake", speed: [1.5, 3], up: [0.2, 0.8], life: [0.4, 0.7], size: [2, 3], ring: [0.5, 0.9], colors: ["main", "core"] }, pl.x, pl.y, 0.4, 0, p);
        drawGlow(ctx, base.x, base.y - S * 0.5, S * 1.0, p.glow, 0.35 * pulse);
      } else {
        drawGlow(ctx, base.x, base.y - S * 0.5, S * (a.r || 1), p.glow, 0.45 * pulse);
        if (a.emit && Math.random() < dt * (a.emitRate || 10)) emit(a.emit, pl.x, pl.y, 0.3, 0, p);
      }
    }
  }

  /* ---------- buff row by the life orb ---------- */
  var row = null, rowT = 0, rowSig = "";
  function iconUrl(id) { try { return w.ABSkillArt && w.ABSkillArt.url ? w.ABSkillArt.url(id) : null; } catch (e) { return null; } }
  var CSS = "#fx-buffs{position:fixed;z-index:30;transform:translateX(-50%);display:none;gap:4px;pointer-events:none}" +
    ".fxb{position:relative;width:26px;height:26px;border-radius:6px;border:1.5px solid var(--fxc);box-shadow:0 0 6px var(--fxc);background:#140e0c;overflow:hidden}" +
    ".fxb img{width:100%;height:100%;display:block}.fxb-l{display:block;text-align:center;font:700 14px/24px Georgia,serif;color:var(--fxc)}" +
    ".fxb-dr{position:absolute;inset:0}.fxb-t{position:absolute;left:0;right:0;bottom:-1px;font:700 11px/12px Georgia,serif;color:#fff;text-align:center;text-shadow:0 0 3px #000,0 0 2px #000,0 0 1px #000}" +
    ".fxb-low{animation:fxbBlink .35s infinite alternate}@keyframes fxbBlink{to{opacity:.45}}" +
    // v84l: the reskin's "html.ua-ready.rk .skill-btn" box-shadow !important out-ranked the glow, and an animation cannot
    // beat !important, so the ready glow never showed; match its specificity and pulse with filter instead.
    ".skill-btn.fx-ready,html.ua-ready.rk .skill-btn.fx-ready,html.ua-ready.rk #cast .skill-btn.fx-ready{box-shadow:0 0 0 2px var(--fxr),0 0 16px 5px var(--fxr),0 4px 10px rgba(0,0,0,.6)!important;animation:fxReady .9s ease-in-out infinite}" +
    "@keyframes fxReady{50%{filter:brightness(1.3) drop-shadow(0 0 6px var(--fxr))}}" +
    "body.fx-lowmotion .skill-btn.fx-ready{animation:none}";
  function css() { if (css.done || !document.head) return; css.done = true; var st = document.createElement("style"); st.id = "fx-style"; st.textContent = CSS; document.head.appendChild(st); }
  function updateRow(st) {
    if ((rowT -= dt) > 0) return; rowT = 0.2; css();
    if (st.ui && (st.ui.panel || st.ui.talk)) { if (row) row.style.display = "none"; return; }
    var hud = document.getElementById("hud"), orb = document.getElementById("life-orb");
    if (!hud || !orb || st.mode !== "play") { if (row) row.style.display = "none"; return; }
    if (!row) { row = document.createElement("div"); row.id = "fx-buffs"; row.setAttribute("aria-label", "Active effects"); document.body.appendChild(row); }
    var bs = (st.player.buffs || []).filter(function (b) { return b.remaining > 0 && b.remaining < 1e6 && (D.auras && D.auras[b.id] || skillDef(b.id) || (D.buffRow && D.buffRow.extra && D.buffRow.extra[b.id])); });
    if (!bs.length) { row.style.display = "none"; return; }
    var r = orb.getBoundingClientRect(), mo = document.getElementById("mana-orb"), r2 = mo ? mo.getBoundingClientRect() : r, sb = document.getElementById("stam-bar"), rs = sb ? sb.getBoundingClientRect() : null;
    var top = Math.min(r.top, rs && rs.height ? rs.top : r.top) - 30, cx = (r.left + r2.right) / 2;
    row.style.display = "flex"; row.style.top = Math.max(4, top) + "px"; row.style.left = cx + "px";
    var sig = bs.map(function (b) { return b.id; }).join(",");
    if (sig !== rowSig) {
      rowSig = sig;
      row.innerHTML = bs.map(function (b) {
        var u = iconUrl(b.id), def = skillDef(b.id) || {}, p = pal((D.auras && D.auras[b.id] && D.auras[b.id].pal) || def.pal || "steel");
        return '<div class="fxb" data-id="' + b.id + '" style="--fxc:' + p.main + '">' + (u ? '<img alt="" src="' + u + '">' : '<span class="fxb-l">' + String(b.name || b.id).charAt(0) + "</span>") + '<i class="fxb-dr"></i><b class="fxb-t"></b></div>';
      }).join("");
    }
    var els = row.children;
    for (var i = 0; i < bs.length && i < els.length; i++) {
      var b = bs[i], max = b._fxMax = Math.max(b._fxMax || 0, b.remaining), frac = Math.max(0, Math.min(1, b.remaining / (max || 1)));
      els[i].querySelector(".fxb-dr").style.background = "conic-gradient(rgba(0,0,0,0.62) " + Math.round((1 - frac) * 360) + "deg, rgba(0,0,0,0) 0)";
      els[i].querySelector(".fxb-t").textContent = b.remaining >= 9.5 ? Math.round(b.remaining) : b.remaining.toFixed(1);
      els[i].classList.toggle("fxb-low", b.remaining < 2);
      els[i].title = (b.name || b.id) + " " + Math.ceil(b.remaining) + "s";
    }
  }

  /* ---------- "use it now" cues on skill buttons + matching hero glow ---------- */
  var readyT = 0, readyIds = {}, readyColor = null, readyFlash = 0;
  function condOk(st, id, c) {
    var pl = st.player, w0 = st.world || {}, sheet = st.sheet || {};
    if (c.traps) { var n = (w0.traps || []).length; if (n < c.traps) return false; }
    if (c.friends) { var f = 0, fr = w0.friends || []; for (var i = 0; i < fr.length; i++) if (!fr[i].dead) f++; if (f < c.friends) return false; }
    if (c.foes) { var m = 0, ms = w0.monsters || [], R = c.r || 2.5; for (var j = 0; j < ms.length; j++) { var q = ms[j]; if (!q.dead && !q.friendly && Math.hypot(q.x - pl.x, q.y - pl.y) <= R + (q.radius || 0.3)) m++; } if (m < c.foes) return false; }
    if (c.lifeBelow != null) { var L = sheet.life || pl.maxHp || 1; if (pl.hp / L >= c.lifeBelow) return false; }
    if (c.manaBelow != null) { var M = sheet.mana || 1; if (pl.mana / M >= c.manaBelow) return false; }
    if (c.poisoned && !(pl.poison && pl.poison.t > 0)) return false;
    if (c.noBuff) { var bs = pl.buffs || []; for (var k = 0; k < bs.length; k++) if (bs[k].id === (c.noBuff === true ? id : c.noBuff) && bs[k].remaining > 0) return false; }
    if (c.stacks) { var bb = (pl.buffs || []).find(function (x) { return x.id === c.stacks[0]; }); if (!bb || (bb.stacks || 0) < c.stacks[1]) return false; }
    if (c.boss) { var hasB = (w0.monsters || []).some(function (x) { return x.boss && !x.dead && Math.hypot(x.x - pl.x, x.y - pl.y) < (c.r || 8); }); if (!hasB) return false; }
    return true;
  }
  function updateReady(st) {
    if ((readyT -= dt) > 0) return; readyT = 0.15;
    var pl = st.player, bar = pl.bar || [], any = null;
    for (var i = 0; i < 4; i++) {
      var id = bar[i], el = document.getElementById("skill-" + i); if (!el) continue;
      var def = id && skillDef(id), ok = false;
      if (def && def.ready && !((pl.cooldowns || {})[id] > 0) && st.mode === "play") {
        ok = condOk(st, id, def.ready);
        if (ok && def.ready.mana !== false && pl.mana < 1) ok = false;
      }
      var was = !!readyIds[i];
      if (ok !== was) {
        readyIds[i] = ok; el.classList.toggle("fx-ready", ok);
        if (ok) { el.style.setProperty("--fxr", pal(def.pal).main); readyFlash = 0.5; stats.ready++; }
      } else if (ok && !el.classList.contains("fx-ready")) { el.classList.add("fx-ready"); el.style.setProperty("--fxr", pal(def.pal).main); }
      if (ok && !any) any = pal(def.pal);
    }
    readyColor = any;
  }
  function drawReadyHero(ctx) {
    if (!readyColor) { readyFlash = 0; return; }
    var pl = ST.player, b = scr(pl.x, pl.y, 0), pulse = 0.6 + Math.sin(now * 5) * 0.25;
    var AR = AOK && level() > 0 && A.ready, arc_ = AR ? sprRect(AR.sprite, 0) : null;
    if (arc_) { /* v90j2: painted rune circle on the floor (data/skill-fx-art.json "ready") */
      var rs_ = AR.size * (1 + readyFlash * (AR.flashGrow || 0.5));
      gBegin(ctx, pl.x, pl.y, 0); ctx.rotate(now * (AR.spin || 0)); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = Math.min(1, AR.alpha * (0.6 + 0.8 * pulse) + readyFlash);
      ctx.drawImage(AIMG, arc_[0], arc_[1], arc_[2], arc_[3], -rs_ / 2, -rs_ / 2, rs_, rs_); ctx.restore(); artStats.sprites++;
    } else {
    gBegin(ctx, pl.x, pl.y, 0); ctx.globalAlpha = 0.55 * pulse + readyFlash; ctx.strokeStyle = readyColor.main; ctx.lineWidth = 0.07;
    ctx.beginPath(); ctx.arc(0, 0, 0.62 + readyFlash * 0.6, 0, TAU); ctx.stroke(); ctx.restore(); }
    drawGlow(ctx, b.x, b.y - S * 0.55, S * (0.9 + readyFlash), readyColor.glow, 0.35 * pulse + readyFlash);
    readyFlash = Math.max(0, readyFlash - dt * 1.2);
  }

  /* ---------- enemy wind-ups ---------- */
  function tcfg() { return (D && D.telegraph) || {}; }
  function warnElite(e, m, packet) {
    if (!on()) return false;
    var c = tcfg(); if (!c.eliteWarn) return false;
    if (!(m && (m.rank === "elite" || m.rank === "champion" || m.mini || m.boss))) return false;
    var L = Math.max(1, e.sheet && e.sheet.life || e.player.hp || 1), s = (packet.phys || 0) + (packet.fire || 0) + (packet.cold || 0) + (packet.light || 0);
    return s > L * (c.eliteWarnPct || 0.1);
  }
  function leapWind(m) { if (!on()) return 0; var c = tcfg(); stats.wind++; return m.charge ? (c.chargeWindup || 0) : (c.leapWindup || 0); }
  function drawWindups(ctx, layer) {
    var c = tcfg(), ms = ST.world && ST.world.monsters || [], boss = false;
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i]; if (m.dead) continue;
      var tl = m.telegraph, armed = m.leapArmed && m.leapCd > 0;
      if (!tl && !armed) continue;
      var big = m.boss || m.mini || m.rank === "elite" || m.rank === "champion";
      var prog = tl ? 1 - tl.t / (tl.max || 0.5) : 1 - m.leapCd / Math.max(0.05, (m.charge ? c.chargeWindup : c.leapWindup) || 0.35);
      prog = Math.max(0, Math.min(1, prog));
      var colr = m.boss ? (c.bossColor || "#ff3020") : big ? (c.eliteColor || "#ff7a20") : (c.color || "#ffb040");
      if (m.boss) boss = true;
      if (layer === "g") {
        if (armed) {
          gBegin(ctx, m.x, m.y, 0); ctx.rotate(m.leapDir || m.facing || 0); var L = c.leapLen || 2.2, wd = (m.radius || 0.35) + 0.15;
          ctx.globalAlpha = 0.28; ctx.fillStyle = colr; ctx.fillRect(0, -wd, L, wd * 2);
          ctx.globalAlpha = 0.6; ctx.fillRect(0, -wd, L * prog, wd * 2);
          ctx.globalAlpha = 0.95; ctx.strokeStyle = colr; ctx.lineWidth = 0.05; ctx.strokeRect(0, -wd, L, wd * 2);
          ctx.beginPath(); ctx.moveTo(L, -wd * 1.6); ctx.lineTo(L + 0.5, 0); ctx.lineTo(L, wd * 1.6); ctx.closePath(); ctx.fillStyle = colr; ctx.fill();
          ctx.restore();
        }
        if (tl && tl.type === "circle" && level() > 0) {
          gBegin(ctx, tl.x, tl.y, 0); ctx.globalAlpha = 0.5 + 0.4 * prog; ctx.strokeStyle = colr; ctx.lineWidth = 0.05 + prog * 0.05;
          ctx.beginPath(); ctx.arc(0, 0, (tl.radius || 1) * prog, 0, TAU); ctx.stroke(); ctx.restore();
        }
        continue;
      }
      var sp = scr(m.x, m.y, 0), H = S * (m.boss ? 2.4 : m.mini ? 1.9 : 1.35);
      if (w.abEnemyLift) sp = { x: sp.x, y: sp.y - w.abEnemyLift(m, S) };
      drawGlow(ctx, sp.x, sp.y - S * 0.5, S * (big ? 1.4 : 0.9) * (0.8 + prog * 0.6), colr, 0.35 + prog * 0.55);
      if (big || tl && tl.warn || armed) {
        var py = sp.y - H - Math.max(26, S * 0.62) - prog * 4, rad = Math.max(7, S * 0.2); /* above the name plate */
        ctx.save(); ctx.globalAlpha = 0.95; ctx.fillStyle = "#1a0c08"; ctx.strokeStyle = colr; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(sp.x, py - rad); ctx.lineTo(sp.x + rad, py); ctx.lineTo(sp.x, py + rad); ctx.lineTo(sp.x - rad, py); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = colr; ctx.font = "900 " + Math.round(rad * 1.3) + "px Georgia, serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(m.boss ? "!!" : "!", sp.x, py + 1); ctx.restore();
      }
    }
    if (layer === "a" && boss && c.bossEdge !== false && level() > 0) {
      var v = ST.view || {}, W = v.w || 800, Hh = v.h || 400, a = 0.22 + Math.sin(now * 14) * 0.08;
      ctx.save(); ctx.globalAlpha = a; var gr = ctx.createRadialGradient(W / 2, Hh / 2, Math.min(W, Hh) * 0.45, W / 2, Hh / 2, Math.max(W, Hh) * 0.65);
      gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, c.bossColor || "#ff3020"); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, Hh); ctx.restore();
    }
  }

  /* ---------- projectiles (skinned per skill) ---------- */
  function drawProjectiles(ctx) {
    var ps = ST.projectiles || [];
    for (var i = 0; i < ps.length; i++) {
      var b = ps[i]; if (!b.fx) continue; stats.projDrawn++; BYID[b.fx] = (BYID[b.fx] || 0) + 1;
      var def = skillDef(b.fx), pr = def && def.proj; if (!pr) { pr = { head: "orb" }; }
      var p = pal(def ? def.pal : "steel"), sp = G(b.x, b.y), sx = sp.x, sy = sp.y - LIFT, ang = Math.atan2((b.vx || 0) * B.ey + (b.vy || 0) * B.fy, (b.vx || 0) * B.ex + (b.vy || 0) * B.fx);
      var tr = b._tr || (b._tr = []); tr.push(sx, sy); if (tr.length > (level() === 2 ? 16 : 8)) tr.splice(0, 2);
      var APj = artSkill(b.fx), AP = APj && APj.proj;
      if (AP) { drawArtProj(ctx, AP, b, sx, sy, ang, tr, Math.max(3, S * (pr.r || 0.12))); if (pr.drip && level() === 2 && Math.random() < 0.35) emit(pr.drip, b.x, b.y, 0.5, 0, p, 1, b.fx); continue; }
      if (tr.length >= 4) {
        ctx.save(); ctx.lineCap = "round"; ctx.strokeStyle = col(p, pr.trail || "main");
        for (var j = 2; j < tr.length; j += 2) { var a = j / tr.length; ctx.globalAlpha = a * 0.8; ctx.lineWidth = Math.max(1, S * (pr.tw || 0.1) * a); ctx.beginPath(); ctx.moveTo(tr[j - 2], tr[j - 1] + (pr.wave ? Math.sin(now * 30 + j) * S * 0.06 : 0)); ctx.lineTo(tr[j], tr[j + 1]); ctx.stroke(); }
        ctx.restore();
      }
      var h = pr.head || "orb", R = Math.max(3, S * (pr.r || 0.12));
      drawGlow(ctx, sx, sy, R * 3.2, p.glow, 0.8);
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang); ctx.fillStyle = p.core; ctx.strokeStyle = col(p, "main"); ctx.lineWidth = Math.max(1.5, S * 0.035);
      ctx.beginPath();
      if (h === "shard") { ctx.moveTo(R * 2.2, 0); ctx.lineTo(0, R * 0.55); ctx.lineTo(-R * 1.4, 0); ctx.lineTo(0, -R * 0.55); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      else if (h === "needle") { ctx.moveTo(R * 2.6, 0); ctx.lineTo(-R * 1.6, R * 0.25); ctx.lineTo(-R * 1.6, -R * 0.25); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      else if (h === "note") { ctx.rotate(-ang); ctx.arc(0, 0, R, 0, TAU); ctx.fill(); ctx.stroke(); ctx.fillStyle = col(p, "edge"); ctx.font = "700 " + Math.round(R * 1.8) + "px Georgia, serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("\u266A", 0, 1); }
      else if (h === "ring") { ctx.rotate(-ang); ctx.lineWidth = Math.max(2, R * 0.45); ctx.arc(0, 0, R * (1.1 + Math.sin(now * 20) * 0.2), 0, TAU); ctx.stroke(); ctx.fillStyle = p.core; ctx.beginPath(); ctx.arc(0, 0, R * 0.4, 0, TAU); ctx.fill(); }
      else if (h === "glob") { ctx.ellipse(0, 0, R * 1.3, R * 0.95, 0, 0, TAU); ctx.fillStyle = col(p, "main"); ctx.fill(); ctx.fillStyle = p.core; ctx.beginPath(); ctx.arc(R * 0.35, -R * 0.3, R * 0.3, 0, TAU); ctx.fill(); }
      else if (h === "coal") { ctx.rotate(now * 9); ctx.moveTo(R, 0); for (var k2 = 1; k2 < 6; k2++) { var ak = k2 / 6 * TAU; ctx.lineTo(Math.cos(ak) * R * (k2 % 2 ? 0.75 : 1.1), Math.sin(ak) * R * (k2 % 2 ? 0.75 : 1.1)); } ctx.closePath(); ctx.fillStyle = col(p, "main"); ctx.fill(); ctx.fillStyle = p.core; ctx.beginPath(); ctx.arc(0, 0, R * 0.45, 0, TAU); ctx.fill(); }
      else if (h === "bolt") { ctx.moveTo(-R * 2, 0); ctx.lineTo(-R * 0.6, -R * 0.6); ctx.lineTo(R * 0.2, R * 0.4); ctx.lineTo(R * 2.2, 0); ctx.lineWidth = Math.max(2, S * 0.05); ctx.strokeStyle = p.core; ctx.stroke(); }
      else { ctx.arc(0, 0, R, 0, TAU); ctx.fill(); ctx.stroke(); }
      ctx.restore();
      if (pr.drip && level() === 2 && Math.random() < 0.35) emit(pr.drip, b.x, b.y, 0.5, 0, p, 1, b.fx);
    }
  }

  /* ---------- lingering ground pools from tree skills (slag, black ice) ---------- */
  function drawPools(ctx) {
    var ps = w.ABTree && w.ABTree._pools; if (!ps || !ps.length || !D.pools) return;
    for (var i = 0; i < ps.length; i++) {
      var q = ps[i], d = D.pools[q.tag] || D.pools[q.el]; if (!d) continue;
      if (q.tag === "black_ice" && r418On()) { r418PoolSeen(q); continue; } /* r418: painted sheet replaces the flat pool disc */
      var p = pal(d.pal), life = Math.max(0, Math.min(1, q.t / 0.6)), pulse = 0.8 + Math.sin(now * (d.rate || 6) + i) * 0.2;
      var APo = AOK && A.pools && (A.pools[q.tag] || A.pools[q.el]);
      if (APo) { /* r75: painted pool (cracked char + molten glow) */
        var sd = (q.x * 7.3 + q.y * 3.1) % 6.28, rcS = sprRect(APo.sprite || "scorch", 0), rcG = sprRect(APo.glow || "flare", 0), R2 = q.r * (APo.scale || 1.05);
        gBegin(ctx, q.x, q.y, 0); ctx.rotate(sd);
        if (rcG) { ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = (APo.glowAlpha || 0.4) * life * pulse; ctx.drawImage(AIMG, rcG[0], rcG[1], rcG[2], rcG[3], -R2 * 1.25, -R2 * 1.25, R2 * 2.5, R2 * 2.5); ctx.globalCompositeOperation = "source-over"; }
        if (rcS) { ctx.globalAlpha = (APo.alpha || 0.9) * life; ctx.drawImage(AIMG, rcS[0], rcS[1], rcS[2], rcS[3], -R2, -R2, R2 * 2, R2 * 2); }
        ctx.restore(); artStats.sprites += 2;
        if (d.emit && Math.random() < dt * (d.emitRate || 8)) { var ek = APo.emitKind ? { kind: APo.emitKind } : null, es = ek ? Object.assign({}, d.emit, ek) : d.emit; emit(es, q.x + rnd(-0.6, 0.6) * q.r, q.y + rnd(-0.6, 0.6) * q.r, 0, 0, p); }
        continue;
      }
      gBegin(ctx, q.x, q.y, 0);
      ctx.globalAlpha = 0.42 * life * pulse; ctx.fillStyle = col(p, "edge"); ctx.beginPath(); ctx.arc(0, 0, q.r, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.5 * life; ctx.fillStyle = col(p, "main"); ctx.beginPath(); ctx.arc(0, 0, q.r * 0.62, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.9 * life; ctx.strokeStyle = d.k === "ice" ? p.core : col(p, "main"); ctx.lineWidth = 0.04; ctx.beginPath();
      var seed = (q.x * 7.3 + q.y * 3.1) % 6.28, n = d.k === "ice" ? 7 : 5;
      for (var c = 0; c < n; c++) { var a = seed + c / n * TAU; ctx.moveTo(Math.cos(a) * q.r * 0.15, Math.sin(a) * q.r * 0.15); ctx.lineTo(Math.cos(a + 0.25) * q.r * 0.55, Math.sin(a + 0.25) * q.r * 0.55); ctx.lineTo(Math.cos(a - 0.1) * q.r * 0.95, Math.sin(a - 0.1) * q.r * 0.95); }
      ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, q.r, 0, TAU); ctx.stroke(); ctx.restore();
      if (d.emit && Math.random() < dt * (d.emitRate || 8)) emit(d.emit, q.x + rnd(-0.6, 0.6) * q.r, q.y + rnd(-0.6, 0.6) * q.r, 0, 0, p);
    }
  }

  /* ---------- frame entry points ---------- */
  function frame(st) {
    var t = performance.now() / 1000; if (!lastNow) lastNow = t;
    dt = Math.min(0.1, Math.max(0, t - lastNow)) * SCALE; lastNow = t; now = now ? now + dt : t;
    LV = -1; hitBudget = caps().impactsPerFrame;
    domeSt.frameId = (domeSt.frameId || 0) + 1;
  }

  /* r414: separate painted art for Tripwire (taut thorny vine), Bramble Bed (creeping teal thicket) and A Short Row (upright thorn spikes). */
  var R414_IMG = null, R414_OK = false;
  var R414_RECT = { wire: [8, 8, 446, 61], spike: [462, 8, 166, 308], bed: [636, 8, 368, 140] };
  (function () {
    try {
      if (/(?:^|[?&])fxart=0(?:&|$)/.test(location.search || "")) return;
      var im = new Image(); im.decoding = "async"; im.onload = function () { R414_OK = true; }; im.src = "assets/fx/snare-briars.webp"; R414_IMG = im;
    } catch (e) {}
  })();
  function r414Sprite(ctx, name, x, y, w, h) {
    var r = R414_RECT[name]; ctx.drawImage(R414_IMG, r[0], r[1], r[2], r[3], x, y, w, h);
  }
  function r414Ground(ctx) {
    var T = window.ABTree, R = T && T.r414, e = ST; if (!R || !e || !e.world || !R414_OK) return;
    var w = e.world, pn = performance.now();
    for (var j = R.bursts.length - 1; j >= 0; j--) {
      var q = R.bursts[j];
      if (pn - q.t0 > 720 || q.world !== w) R.bursts.splice(j, 1);
    }
    // Low, irregular rows of creeping painted briars distinguish the bed from the round Garden ultimate.
    for (var i = 0; i < R.beds.length; i++) {
      var Bd = R.beds[i]; if (Bd.world !== w || !(Bd.life > 0)) continue;
      var bf = Math.min(1, Bd.life / 0.6), pulse = Bd.lashAt ? Math.max(0, 1 - (pn - Bd.lashAt) / 260) : 0;
      gBegin(ctx, Bd.x, Bd.y, 0); ctx.rotate(Bd.ang || 0);
      ctx.save(); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 0.97 * bf;
      var rows = [[-0.56, -0.40, 1.15], [0.48, -0.43, 1.2], [-0.57, 0.40, 1.2], [0.50, 0.40, 1.15], [0, 0, 1.55]];
      for (var k = 0; k < rows.length; k++) {
        var row = rows[k], bw = Bd.r * row[2] * (1 + pulse * 0.06), bh = Bd.r * 0.92 * (1 + 0.07 * Math.sin(now * 3.2 + k * 1.7) + pulse * 0.12);
        ctx.save(); ctx.translate(row[0] * Bd.r, row[1] * Bd.r);
        ctx.rotate((k % 2 ? -1 : 1) * (0.06 + 0.04 * Math.sin(now * 2.4 + k)));
        if (k % 2) ctx.scale(-1, 1);
        r414Sprite(ctx, "bed", -bw / 2, -bh / 2, bw, bh);
        ctx.restore();
      }
      ctx.restore(); ctx.restore();
    }
  }
  function r414Air(ctx) {
    var T = window.ABTree, R = T && T.r414, e = ST; if (!R || !e || !e.world || !R414_OK || !G) return;
    var w = e.world, pn = performance.now(), unit = Math.hypot(B.ex, B.ey) || S;
    ctx.save();
    try {
      ctx.globalCompositeOperation = "source-over";
      for (var i = 0; i < R.wires.length; i++) {
        var Wi = R.wires[i]; if (Wi.world !== w) continue;
        var sa = Wi.snapped ? (pn - (Wi.snapAt || 0)) / 1000 : 0;
        if (Wi.snapped ? sa > 0.48 : !(Wi.life > 0)) continue;
        var fade = Wi.snapped ? Math.max(0, 1 - sa / 0.48) : Math.min(1, Wi.life / 0.6);
        var dx = Math.cos(Wi.ang) * Wi.half, dy = Math.sin(Wi.ang) * Wi.half;
        var A1 = G(Wi.x - dx, Wi.y - dy), A2 = G(Wi.x + dx, Wi.y + dy);
        var len = Math.hypot(A2.x - A1.x, A2.y - A1.y), ang = Math.atan2(A2.y - A1.y, A2.x - A1.x);
        var lift = unit * 0.12;
        ctx.save();
        ctx.translate(A1.x, A1.y - lift); ctx.rotate(ang);
        ctx.globalAlpha = (Wi.arm > 0 && !Wi.snapped ? 0.65 : 1) * fade;
        var th = Math.max(7, unit * (Wi.snapped ? 0.46 : 0.34));
        if (Wi.snapped) {
          // The cut vine recoils toward its two ends.
          var piece = len * (0.5 - 0.16 * Math.min(1, sa / 0.48)), r = R414_RECT.wire;
          ctx.save(); ctx.rotate(0.10 * Math.min(1, sa / 0.2));
          ctx.drawImage(R414_IMG, r[0], r[1], r[2] / 2, r[3], 0, -th / 2, piece, th); ctx.restore();
          ctx.save(); ctx.translate(len, 0); ctx.rotate(-0.10 * Math.min(1, sa / 0.2));
          ctx.drawImage(R414_IMG, r[0] + r[2] / 2, r[1], r[2] / 2, r[3], -piece, -th / 2, piece, th); ctx.restore();
        } else {
          ctx.shadowColor = "rgba(255,235,140,0.85)"; ctx.shadowBlur = Math.max(3, unit * 0.12);
          r414Sprite(ctx, "wire", 0, -th / 2, len, th);
          ctx.shadowBlur = 0;
          // Small painted anchors at both ends.
          var ah = unit * 0.38, aw = ah * 166 / 308;
          ctx.save(); ctx.translate(0, lift); ctx.rotate(-ang - 0.28); r414Sprite(ctx, "spike", -aw / 2, -ah, aw, ah); ctx.restore();
          ctx.save(); ctx.translate(len, lift); ctx.rotate(-ang + 0.28); r414Sprite(ctx, "spike", -aw / 2, -ah, aw, ah); ctx.restore();
        }
        ctx.restore();
      }
      var list = R.bursts.filter(function (q2) { return q2.world === w && pn - q2.t0 <= 720; }).slice();
      list.sort(function (x, y) { return G(x.x, x.y).y - G(y.x, y.y).y; });
      for (var bi = 0; bi < list.length; bi++) {
        var Bu = list[bi], age = Math.max(0, (pn - Bu.t0) / 1000), bp = Math.min(1, age / 0.72);
        var rise = 1 - Math.pow(1 - Math.min(1, age / 0.10 + 0.18), 3);
        var sink = bp > 0.68 ? (bp - 0.68) / 0.32 : 0;
        var alpha = 1 - sink, spread = Math.min(Bu.r, 2.2);
        var group = [[0, -0.30, 0.78], [-0.48, 0.02, 0.66], [0.46, 0.04, 0.70], [0, 0.27, 1]];
        var points = group.map(function (g4) { return { p: G(Bu.x + g4[0] * spread, Bu.y + g4[1] * spread), n: g4[2] }; });
        points.sort(function (x, y) { return x.p.y - y.p.y; });
        for (var gi = 0; gi < points.length; gi++) {
          var pt = points[gi], ht = unit * 1.65 * pt.n * rise * (1 - sink * 0.55), wd = ht * 166 / 308;
          ctx.globalAlpha = alpha;
          ctx.save(); ctx.translate(pt.p.x, pt.p.y);
          ctx.rotate(((gi + (Bu.i || 0)) % 2 ? -1 : 1) * 0.055);
          r414Sprite(ctx, "spike", -wd / 2, -ht, wd, ht); ctx.restore();
        }
      }
    } finally { ctx.restore(); }
  }



  /* r418: painted effects for three skills whose old looks were generic.
     Salt Cut (Salt Reaver): a crescent of crystallized salt and blood sweeps through the cut's arc.
     Black Glass (Reed Caller): a cracked black-glass sheet with cyan fractures lies on the sheet's hit area while it lasts.
     Miasma (Briar Stalker): a billowing painted venom cloud fills the nova around the hero. */
  var R418_IMG = null, R418_OK = false;
  var R418_RECT = { salt: [8, 8, 488, 482], glass: [504, 8, 529, 446], cloud: [8, 498, 814, 512] };
  var R418 = { fx: [], pools: [], drawn: { salt: 0, glass: 0, cloud: 0 }, last: {}, pending: false, lastCast: null };
  (function () {
    try {
      if (/(?:^|[?&])fxart=0(?:&|$)/.test(location.search || "")) return;
      var im = new Image(); im.decoding = "async"; im.onload = function () { R418_OK = true; }; im.src = "assets/fx/r418-skills.webp"; R418_IMG = im;
    } catch (e) {}
  })();
  function r418On() { return R418_OK && level() > 0; }
  function r418Sprite(ctx, name, x, y, w, h) {
    var r = R418_RECT[name]; ctx.drawImage(R418_IMG, r[0], r[1], r[2], r[3], x, y, w, h);
  }
  function r418Cast(e, sk, face, k) {
    var pl = e.player; if (!pl) return;
    var id = sk.id, pr = sk.params || {}, ef = e.effects || [], q = null;
    var type = id === "salt_cut" ? "arc" : "ring";
    // Use the actual, area-scaled extent recorded by this cast. Only mark its visual effect.
    for (var i = ef.length - 1; i >= 0; i--) {
      var candidate = ef[i];
      if (!candidate || (k && k.r418Before && k.r418Before.indexOf(candidate) >= 0)) continue;
      if (candidate.type === type && Math.abs(candidate.x - pl.x) < 0.05 && Math.abs(candidate.y - pl.y) < 0.05 &&
          (type !== "ring" || candidate.color === "#9dce6a" || candidate.max === 0.28)) { q = candidate; break; }
    }
    if (q) { q.r418Fx = true; q.r418Skill = id; }
    if (id === "miasma") R418.fx = R418.fx.filter(function (f) { return f.kind !== "cloud"; });
    if (R418.fx.length > 12) R418.fx.shift();
    var d = skillDef(id) || {};
    if (id === "salt_cut") {
      R418.fx.push({ kind: "salt", id: id, world: e.world, t0: now, dur: 0.42,
        x: q ? q.x : pl.x, y: q ? q.y : pl.y, ang: q && typeof q.angle === "number" ? q.angle : face,
        r: (q && +q.radius) || +pr.range || 1.35, arc: (q && +q.arc) || +pr.arc || 2.2,
        flip: (R418.saltFlip = -(R418.saltFlip || 1)) });
    } else {
      var rr = pr.radius;
      var rank = 1; try { rank = (e.sheet && e.sheet.ranks && e.sheet.ranks.miasma) || 1; } catch (e2) {}
      var rad = q && +q.radius || (Array.isArray(rr) ? rr[0] + (rr[1] || 0) * Math.max(0, rank - 1) : (+rr || 2.3)) * FXSCALE;
      var dur = d.shapes && d.shapes[0] && d.shapes[0].dur || 0.9;
      R418.fx.push({ kind: "cloud", id: id, world: e.world, t0: now, dur: dur, x: pl.x, y: pl.y, r: rad });
    }
    R418.lastCast = { id: id, casts: stats.casts };
  }
  function r418Glass(e, x, y, r) {
    var ef = e.effects || [];
    for (var i = ef.length - 1; i >= 0 && i >= ef.length - 4; i--) {
      var q = ef[i];
      if (q && q.type === "ring" && Math.abs(q.x - x) < 0.01 && Math.abs(q.y - y) < 0.01) { q.r418Fx = true; break; }
    }
    R418.pendingGlass = { x: x, y: y };
  }
  function r418PoolSeen(q) { q._r418 = true; }
  function r418Ground(ctx) {
    var e = ST; if (!e || !e.world || !r418On() || !G) return;
    var T = w.ABTree, ps = T && T._pools; if (!ps) return;
    var pn = performance.now();
    ctx.save();
    try {
      for (var i = 0; i < ps.length; i++) {
        var q = ps[i]; if (q.tag !== "black_ice" || !(q.t > 0)) continue;
        var total = q.dur || q.max || q.life0 || 5;
        var fadeIn = 1, fade = Math.min(1, q.t / 0.6);
        gBegin(ctx, q.x, q.y, 0);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 0.96 * fade;
        var R2 = q.r * 1.04;
        r418Sprite(ctx, "glass", -R2, -R2 * 0.92, R2 * 2, R2 * 1.84);
        ctx.restore();
        R418.drawn.glass++;
      }
    } finally { ctx.restore(); }
  }
  // The venom cloud lies on the ground layer, like the original Miasma, so the hero and foes remain readable.
  function r418Air(ctx, layer) {
    var e = ST; if (!e || !e.world || !G) return;
    if (!r418On()) {
      for (var j = R418.fx.length - 1; j >= 0; j--) if (R418.fx[j].world !== e.world || now - R418.fx[j].t0 > R418.fx[j].dur) R418.fx.splice(j, 1);
      return;
    }
    if (!R418.fx.length) return;
    var low = level() < 2;
    ctx.save();
    try {
      ctx.globalCompositeOperation = "source-over";
      ctx.filter = "none"; ctx.shadowBlur = 0; ctx.imageSmoothingEnabled = true;
      for (var i = R418.fx.length - 1; i >= 0; i--) {
        var f = R418.fx[i], age = Math.max(0, now - f.t0);
        if (layer && f.kind !== layer) continue;
        if (f.world !== e.world || age >= f.dur) { R418.fx.splice(i, 1); continue; }
        var u = age / f.dur;
        if (f.kind === "salt") {
          var ca = Math.cos(f.ang), sa = Math.sin(f.ang);
          var sdx = B.ex * ca + B.fx * sa, sdy = B.ey * ca + B.fy * sa;
          var sang = Math.atan2(sdy, sdx);
          var grow = 0.88 + 0.12 * Math.min(1, age / 0.05);
          var reach = Math.hypot(sdx, sdy) * f.r * grow;
          var P = G(f.x + ca * f.r * 0.48, f.y + sa * f.r * 0.48);
          var fade = u < 0.58 ? 1 : (1 - u) / 0.42;
          var sweep = (-0.22 + 0.44 * Math.min(1, age / 0.16)) * f.flip;
          ctx.save();
          ctx.translate(P.x, P.y - S * 0.5);
          ctx.rotate(sang + sweep);
          if (f.flip < 0) ctx.scale(1, -1);
          ctx.rotate(Math.PI); /* the painted crescent bulges to the left */
          var hh = reach * 1.45, ww = hh * 488 / 482;
          ctx.globalAlpha = Math.max(0, fade);
          if (!low) { ctx.shadowColor = "rgba(255,90,90,0.55)"; ctx.shadowBlur = Math.max(2, S * 0.10); }
          r418Sprite(ctx, "salt", -ww * 0.62, -hh / 2, ww, hh);
          ctx.restore();
          R418.drawn.salt++;
          R418.last.salt = { cx: P.x, cy: P.y, alpha: fade, age: age, r: f.r, layer: "ABSkillVfx" };
        } else if (f.kind === "cloud") {
          // Miasma is a self-centred nova. Project the current hero position with this frame's projection.
          var cx = e.player.x, cy = e.player.y, C = G(cx, cy);
          var rx = f.r * Math.hypot(B.ex, B.fx), ry = f.r * Math.hypot(B.ey, B.fy);
          var g2 = Math.min(1, age / 0.10), ease2 = 1 - Math.pow(1 - g2, 3);
          var sc = 0.78 + 0.22 * ease2;
          var fade2 = u < 0.76 ? 1 : (1 - u) / 0.24;
          var wid = rx * 2 * sc, hgt = ry * 2 * sc;
          ctx.save();
          if (!low) {
            // Fill the same footprint with the existing painted cloud; mirrored copies balance its drifting tail.
            var sides = [[-0.28, -0.08, 1, 0.72], [0.28, 0.08, -1, 0.70]];
            for (var ci = 0; ci < sides.length; ci++) {
              var side = sides[ci], sw = wid * 0.65, sh = hgt * 0.78;
              ctx.save(); ctx.translate(C.x + side[0] * wid, C.y + side[1] * hgt);
              if (side[2] < 0) ctx.scale(-1, 1);
              ctx.globalAlpha = side[3] * Math.max(0, fade2);
              r418Sprite(ctx, "cloud", -sw * 0.514, -sh * 0.493, sw, sh);
              ctx.restore();
            }
          }
          // The main painted mass is centred on the hero, below the hero and foe sprites.
          ctx.globalAlpha = 0.86 * Math.max(0, fade2);
          ctx.translate(C.x, C.y);
          r418Sprite(ctx, "cloud", -wid * 0.514, -hgt * 0.493, wid, hgt);
          ctx.restore();
          R418.drawn.cloud++;
          R418.last.cloud = { cx: C.x, cy: C.y, rx: rx * sc, ry: ry * sc, alpha: 0.86 * fade2, age: age, dur: f.dur, r: f.r };
        }
      }
    } finally { ctx.restore(); }
  }
  function r418Late(ctx, g, s, st) {
    if (!R418.pending || !st || !st.player || !st.world || !g) return;
    R418.pending = false;
    var oldG = G, oldS = S, oldST = ST, oldCtx = CTX;
    var oldB = { ox: B.ox, oy: B.oy, ex: B.ex, ey: B.ey, fx: B.fx, fy: B.fy, s: B.s };
    try {
      G = g; S = s; ST = st; CTX = ctx; basis(g, s, st);
      r418Air(ctx, "salt");
      try { r419Draw(ctx, "late"); } catch (e419) { errs++; if (w.console && errs < 4) console.warn("skillfx r419", e419); }
    } catch (err) { errs++; if (w.console && errs < 4) console.warn("skillfx r418", err); }
    finally { G = oldG; S = oldS; ST = oldST; CTX = oldCtx; Object.assign(B, oldB); }
  }
  function r418ArtOn() { return r418On(); }
  /* r419: painted Pyre Arc, Pull the Knot and The Slow Ring. Visual only. */
  var R419_IMG = null, R419_OK = false;
  var R419_KIND = { pyre_arc: "pyre", pull_the_knot: "knot", hush: "hush" };
  var R419_RECT = { pyre: [8, 8, 496, 496], knot: [520, 8, 496, 496], hush: [1032, 8, 496, 496] };
  var R419 = { fx: [], drawn: { pyre: 0, knot: 0, hush: 0 }, last: {}, lastCast: null };
  (function () {
    try {
      if (/(?:^|[?&])fxart=0(?:&|$)/.test(location.search || "")) return;
      var im = new Image(); im.decoding = "async"; im.onload = function () { R419_OK = true; }; im.src = "assets/fx/r419-skills.webp"; R419_IMG = im;
    } catch (e) {}
  })();
  function r419On() { return R419_OK && level() > 0; }
  function r419Has(id) { return !!id && Object.prototype.hasOwnProperty.call(R419_KIND, id); }
  function r419Hides(id) { return r419Has(id) && r419On(); }
  function r419Sprite(ctx, kind, x, y, w0, h0) {
    var r = R419_RECT[kind]; ctx.drawImage(R419_IMG, r[0], r[1], r[2], r[3], x, y, w0, h0);
  }
  function r419Cast(e, sk, rank, face, k) {
    var pl = e.player; if (!pl) return;
    var id = sk.id, kind = R419_KIND[id], pr = sk.params || {}, ef = e.effects || [], q = null;
    var type = kind === "pyre" ? "arc" : "ring";
    for (var i = ef.length - 1; i >= 0; i--) {
      var c = ef[i];
      if (!c || (k && k.r419Before && k.r419Before.indexOf(c) >= 0)) continue;
      if (c.type === type && Math.abs(c.x - pl.x) < 0.05 && Math.abs(c.y - pl.y) < 0.05) { q = c; break; }
    }
    if (q) q.r419Fx = id;
    var v = kind === "pyre" ? pr.range : pr.radius, rk = Math.max(1, +rank || 1);
    var fallback = Array.isArray(v) ? v[0] + (v[1] || 0) * (rk - 1) : (+v || 1.7);
    R419.fx = R419.fx.filter(function (f) { return f.id !== id && f.world === e.world; });
    R419.fx.push({ id: id, kind: kind, world: e.world, t0: now,
      dur: kind === "pyre" ? 0.46 : kind === "knot" ? 0.70 : 0.80,
      x: q ? q.x : pl.x, y: q ? q.y : pl.y,
      ang: q && typeof q.angle === "number" ? q.angle : face,
      r: (q && +q.radius) || fallback,
      arc: (q && +q.arc) || +pr.arc || 2.4 });
    if (kind === "pyre") r419Fire(R419.fx[R419.fx.length - 1].arc);
    R419.lastCast = { id: id, casts: stats.casts };
  }
  /* Bake the painted fire to the arc recorded by the cast; reuse it on later casts. */
  var R419_FIRE = {"env":[0.967,0.9614,0.9549,0.959,0.9569,0.9549,0.9415,0.9261,0.9202,0.9154,0.9048,0.8878,0.8612,0.8324,0.7727,0.6442,0.4306,0.1837,0.0404],"aspect":0.890295358649789,"tip":0.5142405063291139}, R419_FIRE_CACHE = {}, R419_FIRE_KEYS = [];
  function r419Fire(arc) {
    arc = Math.max(0.2, Math.min(arc, Math.PI * 2));
    var key = String(Math.round(arc * 1000));
    if (R419_FIRE_CACHE[key]) return R419_FIRE_CACHE[key];
    var half = arc / 2, N = 384;
    var minX = half >= Math.PI ? -1 : Math.min(0, Math.cos(half));
    var maxY = half >= Math.PI ? 1 : (half >= Math.PI / 2 ? 1 : Math.sin(half));
    var W = N, H = Math.max(1, Math.round(N * (2 * maxY) / (1 - minX)));
    if (H > 512) { W = Math.round(W * 512 / H); H = 512; }
    var rc = R419_RECT.pyre, src = document.createElement("canvas");
    src.width = rc[2]; src.height = rc[3];
    var sc = src.getContext("2d", { willReadFrequently: true });
    sc.drawImage(R419_IMG, rc[0], rc[1], rc[2], rc[3], 0, 0, rc[2], rc[3]);
    var sd = sc.getImageData(0, 0, rc[2], rc[3]).data;
    var out = document.createElement("canvas"); out.width = W; out.height = H;
    var oc = out.getContext("2d"), od = oc.createImageData(W, H), d = od.data;
    var m = R419_FIRE;
    for (var yy = 0; yy < H; yy++) {
      var Y = -maxY + (yy + 0.5) / H * 2 * maxY;
      for (var xx = 0; xx < W; xx++) {
        var X = minX + (xx + 0.5) / W * (1 - minX);
        var rho = Math.sqrt(X * X + Y * Y); if (rho >= 1.015 || rho < 0.04) continue;
        var th = Math.abs(Math.atan2(Y, X)); if (th > half) continue;
        // Spread the whole painted fan across the actual arc, keeping its textured outer flames.
        var q = th / half, ang = 0.86 * q;
        var en = 0.97 - 0.40 * Math.pow(q, 2.2);
        var sr = rho * en * 1.04;
        var fx0 = sr * Math.cos(ang) * (rc[2] - 1);
        var fy0 = (m.tip + (Y < 0 ? -1 : 1) * sr * Math.sin(ang) * m.aspect) * (rc[3] - 1);
        var x0 = Math.floor(fx0), y0 = Math.floor(fy0);
        if (x0 < 0 || y0 < 0 || x0 >= rc[2] - 1 || y0 >= rc[3] - 1) continue;
        var tx = fx0 - x0, ty = fy0 - y0;
        var i0 = (y0 * rc[2] + x0) * 4, i1 = i0 + 4, i2 = i0 + rc[2] * 4, i3 = i2 + 4;
        var w0 = (1-tx)*(1-ty)*sd[i0+3], w1 = tx*(1-ty)*sd[i1+3];
        var w2 = (1-tx)*ty*sd[i2+3], w3 = tx*ty*sd[i3+3], al = w0+w1+w2+w3;
        if (al <= 0) continue;
        var di = (yy * W + xx) * 4;
        var edge = Math.min(1, (half-th)/0.06, (1.015-rho)/0.045, (rho-0.04)/0.12);
        for (var ch=0; ch<3; ch++) d[di+ch]=(sd[i0+ch]*w0+sd[i1+ch]*w1+sd[i2+ch]*w2+sd[i3+ch]*w3)/al;
        d[di+3]=al*Math.max(0,edge);
      }
    }
    oc.putImageData(od, 0, 0);
    var result = { canvas: out, minX: minX, maxY: maxY };
    if (R419_FIRE_KEYS.length >= 3) delete R419_FIRE_CACHE[R419_FIRE_KEYS.shift()];
    R419_FIRE_KEYS.push(key); R419_FIRE_CACHE[key] = result;
    return result;
  }
  // Area effects lie beneath the characters so the hero and foes stay readable.
  function r419Draw(ctx, layer) {
    var e = ST; if (!e || !e.world || !G || !R419.fx.length) return;
    var low = level() < 2;
    for (var i = R419.fx.length - 1; i >= 0; i--) {
      var f = R419.fx[i], age = Math.max(0, now - f.t0);
      if (f.world !== e.world || age >= f.dur) { R419.fx.splice(i, 1); continue; }
      if ((layer === "ground") === (f.kind === "pyre")) continue;
      if (!r419On()) continue;
      var u = age / f.dur, g0 = Math.min(1, age / 0.07), en = 1 - Math.pow(1 - g0, 3);
      var fade = u < 0.60 ? 1 : Math.max(0, (1 - u) / 0.40);
      var scale = 1, alpha = 0.92 * fade, rot = 0;
      if (f.kind === "pyre") scale = 0.80 + 0.20 * en;
      else if (f.kind === "knot") {
        scale = u < 0.40 ? 1 : 1 - 0.42 * Math.pow((u - 0.40) / 0.60, 1.4);
        rot = f.ang - u * 1.65;
        alpha = 0.92 * fade;
      } else {
        scale = 0.62 + 0.38 * en;
        rot = f.ang + u * 0.24;
        alpha = 0.96 * fade;
      }
      var R = f.r * scale;
      ctx.save();
      try {
        ctx.globalCompositeOperation = "source-over";
        ctx.filter = "none"; ctx.shadowBlur = 0; ctx.imageSmoothingEnabled = true;
        var P = G(f.x, f.y);
        ctx.translate(P.x, P.y - (f.kind === "pyre" ? S * 0.16 : 0));
        ctx.transform(B.ex, B.ey, B.fx, B.fy, 0, 0);
        ctx.globalAlpha = alpha;
        if (f.kind === "pyre") {
          ctx.rotate(f.ang);
          var fire = r419Fire(f.arc);
          if (!low) { ctx.shadowColor = "rgba(255,110,20,0.55)"; ctx.shadowBlur = Math.max(2, S * 0.10); }
          ctx.drawImage(fire.canvas, fire.minX * R, -fire.maxY * R, (1 - fire.minX) * R, 2 * fire.maxY * R);
          ctx.shadowBlur = 0;
        } else {
          ctx.rotate(rot);
          if (!low) {
            ctx.shadowColor = f.kind === "knot" ? "rgba(20,220,210,0.45)" : "rgba(235,120,255,0.55)";
            ctx.shadowBlur = Math.max(2, S * 0.12);
          }
          r419Sprite(ctx, f.kind, -R, -R, 2 * R, 2 * R);
          ctx.shadowBlur = 0;
          if (!low) {
            ctx.rotate(f.kind === "knot" ? 0.7 - u * 1.2 : -0.4 - u * 0.55);
            var inner = f.kind === "knot" ? 0.55 : 0.58;
            ctx.globalAlpha = alpha * (f.kind === "knot" ? 0.32 : 0.38) * (1 - u * 0.5);
            r419Sprite(ctx, f.kind, -R * inner, -R * inner, 2 * R * inner, 2 * R * inner);
          }
        }
        R419.drawn[f.kind]++;
        R419.last[f.kind] = { id: f.id, cx: P.x, cy: P.y, x: f.x, y: f.y, r: f.r, scale: scale,
          ang: f.ang, arc: f.arc, alpha: alpha, age: age, dur: f.dur, low: low, layer: layer };
      } finally { ctx.restore(); }
    }
  }



  /* r415: painted Tide effects. Ice Lance: a black-ice spire bursts up under the target, then painted ice shards scatter outward.
     Tide Ring: a painted cold wave crest rolls forward from the hero. */
  var R415_IMG = null, R415_OK = false;
  var R415_RECT = { spire: [8, 8, 332, 420], burst: [348, 8, 363, 380], wave: [348, 396, 524, 300], surge: [8, 712, 560, 680] };
  (function () {
    try {
      if (/(?:^|[?&])fxart=0(?:&|$)/.test(location.search || "")) return;
      var im = new Image(); im.decoding = "async"; im.onload = function () { R415_OK = true; }; im.src = "assets/fx/tide-lance.webp"; R415_IMG = im;
    } catch (e) {}
  })();
  function r415Sprite(ctx, name, x, y, w, h) {
    var r = R415_RECT[name]; ctx.drawImage(R415_IMG, r[0], r[1], r[2], r[3], x, y, w, h);
  }
  function r415Air(ctx) {
    var T = window.ABTree, R = T && T.r415, e = ST; if (!R || !e || !e.world || !R415_OK || !G) return;
    var w = e.world, pn = performance.now(), unit = Math.hypot(B.ex, B.ey) || S;
    ctx.save();
    try {
      ctx.globalCompositeOperation = "source-over";
      for (var i = R.fx.length - 1; i >= 0; i--) {
        var f = R.fx[i], age = f.kind === "wave" ? f.age + (f.done ? (pn - f.doneAt) / 1000 : 0) : (pn - f.t0) / 1000;
        if (f.world !== w || age > f.dur) { R.fx.splice(i, 1); continue; }
        var u = Math.max(0, Math.min(1, age / f.dur));
        if (f.kind === "lance") {
          var tx = f.tx && !f.tx.dead ? f.tx.x : f.x, ty = f.tx && !f.tx.dead ? f.tx.y : f.y;
          var P0 = G(tx, ty);
          var rise = 1 - Math.pow(1 - Math.min(1, age / 0.09), 3);
          var fade = u > 0.62 ? 1 - (u - 0.62) / 0.38 : 1;
          var ht = unit * 2.3 * rise * (1 - (u > 0.62 ? (u - 0.62) * 0.6 : 0)), wd = ht * 332 / 420;
          ctx.save(); ctx.translate(P0.x, P0.y + unit * 0.08); ctx.globalAlpha = fade;
          ctx.shadowColor = "rgba(120,230,255,0.75)"; ctx.shadowBlur = Math.max(3, unit * 0.18);
          r415Sprite(ctx, "spire", -wd / 2, -ht, wd, ht);
          ctx.restore();
        } else if (f.kind === "shatter") {
          var fade2 = u > 0.5 ? 1 - (u - 0.5) / 0.5 : 1;
          var rise2 = 1 - Math.pow(1 - Math.min(1, age / 0.08), 3);
          var pts = [];
          for (var k = 0; k < 6; k++) {
            var a = k * 1.0472 + 0.35, d = f.r * (0.5 + 0.22 * u);
            pts.push({ x: f.x + Math.cos(a) * d, y: f.y + Math.sin(a) * d, n: 0.62 + 0.12 * (k % 3), k: k });
          }
          pts.sort(function (x, y) { return G(x.x, x.y).y - G(y.x, y.y).y; });
          for (var q = 0; q < pts.length; q++) {
            var Pq = pts[q], Q = G(Pq.x, Pq.y);
            var sh = unit * 1.25 * Pq.n * rise2 * (1 - (u > 0.5 ? (u - 0.5) * 0.7 : 0)), sw = sh * 332 / 420;
            ctx.save(); ctx.translate(Q.x, Q.y + unit * 0.05); ctx.rotate((Pq.k % 2 ? 1 : -1) * 0.12);
            if (Pq.k % 2) ctx.scale(-1, 1);
            ctx.globalAlpha = 0.95 * fade2;
            r415Sprite(ctx, "spire", -sw / 2, -sh, sw, sh);
            ctx.restore();
          }
        } else if (f.kind === "wave") {
          var head = f.head;
          var fade3 = age > f.travel ? Math.max(0, 1 - (age - f.travel) / (f.dur - f.travel)) : 1;
          var wdx = Math.cos(f.ang), wdy = Math.sin(f.ang);
          var Fx = B.ex * wdx + B.fx * wdy, Fy = B.ey * wdx + B.fy * wdy;
          var Lx = -B.ex * wdy + B.fx * wdx, Ly = -B.ey * wdy + B.fy * wdx;
          var H0 = G(f.x + wdx * head, f.y + wdy * head);
          var widthW = f.half * 2 + 0.8, depthW = 3.2, crest = 0.73;
          var R3 = R415_RECT.surge;
          ctx.save();
          // One coherent painted wave, projected along its travel direction in isometric space.
          // Lift it slightly so the curling crest covers the bodies of the foes it reaches.
          ctx.translate(H0.x, H0.y - unit * 0.38);
          ctx.transform(Fx * depthW, Fy * depthW, Lx * widthW, Ly * widthW, 0, 0);
          ctx.globalAlpha = fade3;
          ctx.shadowColor = "rgba(60,215,255,0.85)";
          ctx.shadowBlur = Math.max(4, unit * 0.18);
          ctx.drawImage(R415_IMG, R3[0], R3[1], R3[2], R3[3], -crest, -0.5, 1, 1);
          ctx.restore();
        }
      }
    } finally { ctx.restore(); }
  }

  function ground(ctx, g, s, st) {
    if (!on() || !st || !st.player || !st.world) return;
    var t0 = performance.now();
    try {
      frame(st); ensurePool(); CTX = ctx; G = g; S = s; ST = st; basis(g, s, st);
      stepParticles();
      for (var i = 0; i < FX.length; i++) { var f = FX[i]; if (now - f.t0 > f.dur) { f.done = true; continue; } drawShape(ctx, f, "g"); try { polishShape(ctx, f, "g"); } catch (ep) { polishStats.errors++; } }
      drawPools(ctx); try { gardenGround(ctx, st.player); } catch (eg) { errs++; } /* r348 */ try { r414Ground(ctx); } catch (e4) { errs++; }
      try { if (window.ABR422Fx && ABR422Fx.ground) ABR422Fx.ground(ctx, G, S, ST); } catch (e422) { errs++; } /* r422: scorched drag streaks and the molten cross fissure, under characters */
      try { r418Ground(ctx); } catch (e418) { errs++; } try { r419Draw(ctx, "ground"); } catch (e419g) { errs++; if (w.console && errs < 4) console.warn("skillfx r419", e419g); } try { r418Air(ctx, "cloud"); } catch (e418c) { errs++; }
      drawPools(ctx); drawFields(ctx); drawAuras(ctx, "g"); drawWindups(ctx, "g"); drawReadyHero(ctx);
    } catch (e) { errs++; if (w.console && errs < 4) console.warn("skillfx ground", e); try { ctx.restore(); } catch (_) {} }
    stats.lastFrameMs = performance.now() - t0;
  }
  function air(ctx, g, s, st, lift) {
    if (!on() || !st || !st.player || !st.world) return;
    var t0 = performance.now();
    try {
      CTX = ctx; G = g; S = s; ST = st; LIFT = lift || 0;
      for (var i = 0; i < FX.length; i++) {
        var f = FX[i]; if (f.done) continue;
        var bl = f.body && w.abEnemyLift ? w.abEnemyLift(f.body, s) : 0, prevB = bodyFx;
        if (bl) { ctx.save(); ctx.translate(0, -bl); bodyFx = f.body; }
        try { drawShape(ctx, f, "a"); try { polishShape(ctx, f, "a"); } catch (ep) { polishStats.errors++; } }
        finally { if (bl) { ctx.restore(); bodyFx = prevB; } }
      }
      var k = 0; for (var j = 0; j < FX.length; j++) if (!(FX[j].done || now - FX[j].t0 > FX[j].dur)) FX[k++] = FX[j]; FX.length = k; if (k > maxLive) maxLive = k;
      try { r414Air(ctx); } catch (e414) { errs++; } try { r415Air(ctx); } catch (e415) { errs++; } R418.pending = true;
      drawProjectiles(ctx); try { polishProjectiles(ctx); } catch (ep) { polishStats.errors++; } drawAuras(ctx, "a"); try { gardenAir(ctx, ST.player); } catch (eg) { errs++; } /* r348 */ drawParticles(ctx); drawWindups(ctx, "a");
      updateRow(st); updateReady(st);
    } catch (e) { errs++; if (w.console && errs < 4) console.warn("skillfx air", e); try { ctx.restore(); } catch (_) {} }
    stats.lastFrameMs += performance.now() - t0;
  }
  function liveParticles() { var n = 0; for (var i = 0; i < PCAP; i++) if (P[i].a) n++; return n; }

  var lastTargetedFx = [];
  function spawnTargetedFx(e, skillId, x, y, r) {
    if (!on() || !e || !e.player) return;
    var def = skillDef(skillId); if (!def) return;
    var list = def.targetedShapes || [], p = pal(def.pal), face = e.player.facing || 0;
    if (skillId === "black_ice" && r418On()) { list = []; r418Glass(e, x, y, r || 1.8); } /* r418 painted black glass sheet */
    var prevCur = CUR;
    CUR = skillId;
    try {
      for (var i = 0; i < list.length; i++) {
        var sh = Object.assign({}, list[i]);
        if (r != null && sh.r == null) sh.r = r;
        addShape(sh, x, y, face, p);
      }
      lastTargetedFx.push({ id: skillId, x: x, y: y, r: r || 1.7, t: now });
      if (lastTargetedFx.length > 24) lastTargetedFx.shift();
    } finally {
      CUR = prevCur;
    }
  }

  /* r399 correction: a placed field that stays painted for its whole duration (Slow Hymn). Recast replaces the previous field. */
  var fields = [];
  function spawnField(e, skillId, x, y, r, dur, seq) {
    if (!on() || !e) return;
    fields = fields.filter(function (q) { return q.id !== skillId; });
    fields.push({ id: skillId, x: x, y: y, r: r || 3, t0: now, dur: dur || 6, world: e.world, seq: seq });
  }
  function spawnCone(e, skillId, x, y, ang, r, arc) {
    if (!on() || !e || !e.player) return;
    var def = skillDef(skillId) || { pal: "bell" }, p = pal(def.pal), prevCur = CUR;
    CUR = skillId;
    try { var cone = { k: "cone", r: r || 5.5, arc: arc || 1.4, dur: 0.62 }; if (def.coneEmit) cone.emit = def.coneEmit; addShape(cone, x, y, ang, p); }
    finally { CUR = prevCur; }
  }
  function spawnPulse(e, skillId, x, y, r) {
    if (!on() || !e) return;
    var def = skillDef(skillId) || { pal: "storm" }, p = pal(def.pal), prevCur = CUR;
    CUR = skillId;
    try { addShape({ k: "zapring", r: r || 1, dur: 0.5 }, x, y, 0, p); }
    finally { CUR = prevCur; }
  }
  function drawFields(ctx) {
    if (!fields.length) return;
    var e = ST; if (!e) return;
    for (var i = fields.length - 1; i >= 0; i--) {
      var F = fields[i], age = now - F.t0;
      if (age >= F.dur || (F.world && e.world !== F.world)) { fields.splice(i, 1); continue; }
      var AS = artSkill(F.id), FL = AS && AS.field; if (!FL) continue;
      var fade = age < 0.25 ? age / 0.25 : (F.dur - age < 0.6 ? Math.max(0, (F.dur - age) / 0.6) : 1);
      var pulse = 0.86 + 0.14 * Math.sin(age * 5.2);
      for (var j = 0; j < FL.length; j++) {
        var L = FL[j], rc = sprRect(L.sprite, j); if (!rc) continue;
        var sz = L.size || [2, 2], g = 1 + (L.breathe || 0) * Math.sin(age * 3.1 + j);
        var wd = sz[0] * F.r * g, ht = sz[1] * F.r * g;
        ctx.save(); gBegin(ctx, F.x, F.y, 0); ctx.rotate((L.spin || 0) * age + (L.rot || 0));
        ctx.globalCompositeOperation = L.blend === "over" ? "source-over" : "lighter";
        ctx.globalAlpha = Math.min(1, (L.alpha == null ? 0.9 : L.alpha) * fade * pulse);
        ctx.drawImage(AIMG, rc[0], rc[1], rc[2], rc[3], -wd / 2, -ht / 2, wd, ht);
        ctx.restore();
        artStats.sprites++;
      }
    }
  }

  var lastBoltStrikes = [];
  function spawnBoltStrike(e, skillId, x, y, r, idx) {
    if (!on() || !e || !e.player) return;
    var def = skillDef(skillId) || { pal: "storm" }, p = pal(def.pal), face = e.player.facing || 0;
    var prevCur = CUR;
    CUR = skillId;
    try {
      addShape({ k: "bolt", r: r || 1.5, dur: 0.34, shake: (idx || 0) >= 2 ? 2.5 : 1.8 }, x, y, face, p);
      addShape({ k: "zapring", r: r || 1.5, dur: 0.42 }, x, y, face, p);
      emit({ n: 7, kind: "zap", speed: [1.2, 3.4], life: [0.14, 0.3], size: [3, 5], colors: ["core", "main"] }, x, y, 0.35, face, p, 1, skillId);
      lastBoltStrikes.push({ id: skillId, x: x, y: y, r: r || 1.5, i: idx || 0, t: now });
      if (lastBoltStrikes.length > 24) lastBoltStrikes.shift();
    } finally {
      CUR = prevCur;
    }
  }

  var lastArcs = [];
  function spawnLightningArc(e, skillId, x0, y0, x1, y1, opts) {
    if (!on() || !e) return;
    opts = opts || {};
    var def = skillDef(skillId) || { pal: "storm" }, p = pal(def.pal);
    var prevCur = CUR;
    CUR = skillId;
    try {
      addShape({ k: "lbolt", r: 0.9, dur: opts.dur || 0.26, w: opts.width || 1 }, x0, y0, Math.atan2(y1 - y0, x1 - x0), p, { x2: x1, y2: y1 });
      if (opts.impact) {
        addShape({ k: "flash", r: 0.55 * (opts.width || 1), dur: 0.2 }, x1, y1, 0, p);
        emit({ n: 5, kind: "zap", speed: [1, 3], life: [0.12, 0.26], size: [3, 5], colors: ["core", "main"] }, x1, y1, 0.3, 0, p, 1, skillId);
      }
      if (opts.echoCharge > 0) {
        addShape({ k: "zapring", r: opts.echoR || 2.0, dur: opts.echoCharge, lw: 0.05 }, x1, y1, 0, p);
      }
      lastArcs.push({ id: skillId, x0: x0, y0: y0, x1: x1, y1: y1, t: now });
      if (lastArcs.length > 32) lastArcs.shift();
    } finally {
      CUR = prevCur;
    }
  }
  function spawnEchoBurst(e, skillId, x, y, r) {
    if (!on() || !e) return;
    var def = skillDef(skillId) || { pal: "storm" }, p = pal(def.pal);
    var prevCur = CUR;
    CUR = skillId;
    try {
      addShape({ k: "bolt", r: r || 2.0, dur: 0.30, shake: 2.0 }, x, y, 0, p);
      addShape({ k: "zapring", r: r || 2.0, dur: 0.45 }, x, y, 0, p);
      emit({ n: 10, kind: "zap", speed: [1.5, 4.2], life: [0.15, 0.34], size: [3.5, 5.5], colors: ["core", "main"] }, x, y, 0.4, 0, p, 1, skillId);
    } finally {
      CUR = prevCur;
    }
  }

  function bind() {
    if (w.ABBus && !bind.done) { bind.done = true; w.ABBus.on("combat:hit", onHit); }
  }
  bind(); if (!bind.done) setTimeout(bind, 0);

  w.ABSkillFx = {
    plateAlpha: plateAlpha,
    ready: ready, on: on, pre: pre, post: post, pose: pose, heroLift: heroLift, ground: ground, air: air,
    warnElite: warnElite, leapWind: leapWind, level: level,
    setLow: function (v) { forcedLow = v == null ? null : !!v; PCAP = -1; LV = -1; },
    plateLocked: function () { var k = Object.keys(plateLock); return k.length ? Math.max.apply(null, k.map(function (q) { return plateLock[q]; })) : 0; }, /* v90p test hook: lock flash running */
    slow: function (k) { SCALE = k == null ? 1 : Math.max(0, +k); },
    def: skillDef, data: function () { return D; },
    readyOk: function (id) { var d = skillDef(id), st = w.ASHBOUND && w.ASHBOUND.state; return !!(d && d.ready && st && st.player && condOk(st, id, d.ready)); },
    drawnBy: function (id) { return id ? BYID[id] || 0 : BYID; },
    stats: function () { return { drawn: stats.drawn, projDrawn: stats.projDrawn, live: FX.length, maxLive: maxLive, particles: liveParticles(), cap: PCAP, level: level(), casts: stats.casts, impacts: stats.impacts, spawned: stats.spawned, dropped: stats.dropped, poses: stats.poses, ready: stats.ready, auras: stats.auras, wind: stats.wind, errors: errs, ms: +stats.lastFrameMs.toFixed(3), art: AOK, artLayers: artStats.layers, artSprites: artStats.sprites, plateShards: stats.plateShards || 0, polish: { shapes: polishStats.shapes, projectiles: polishStats.projectiles || 0, flecks: polishStats.flecks, errors: polishStats.errors } }; }, /* r347 polish counters (read-only) */
    r419Hides: r419Hides,
    r419CastId: function (casts) { return R419.lastCast && R419.lastCast.casts === casts ? R419.lastCast.id : null; },
    r419Stats: function () { return { loaded: R419_OK, on: r419On(), level: level(), live: R419.fx.length, drawn: Object.assign({}, R419.drawn), last: R419.last }; },
    gardenArtOn: function () { return gardenArtOn(); }, r418ArtOn: function () { return r418ArtOn(); }, r418Late: r418Late,
    r418CastId: function (casts) { return R418.lastCast && R418.lastCast.casts === casts ? R418.lastCast.id : null; },
    r418Stats: function () { return { loaded: R418_OK, on: r418On(), level: level(), live: R418.fx.length, drawn: R418.drawn, last: R418.last }; }, gardenStats: function () { return { ground: gardenStats.ground, snares: gardenStats.snares, motes: gardenStats.motes, loaded: GARDEN_OK, briar: GARDEN_BR_OK }; }, /* r348 */
    hasAuraArt: function (id) { return !!(AOK && level() > 0 && A.auras && A.auras[id]); }, /* v90j2: index.html hero draw skips its crisp ward circle when the painted dome is up */
    hidesNovaRing: function (id) { return !!(AOK && level() > 0 && id && A.skills && A.skills[id] && A.skills[id].replace && A.skills[id].replace.nova); }, /* v90j3: skip Fi's flat orange ring when the painted bloom is up */
    auraBox: function () { return lastAuraBox; },
    tithePainted: tithePainted, titheCovers: titheCovers, /* v93i */
    shieldFx: function () { return { on: shieldFxOn(), live: domeSt.live, frac: domeSt.frac, drawn: domeSt.drawn, groundDrawn: domeSt.groundDrawn, flashes: domeSt.flashes, hits: domeSt.hits, breaks: domeSt.breaks, fades: domeSt.fades, endKind: domeSt.endKind, box: domeSt.box, sd: { drawn: sdSt.drawn, groundDrawn: sdSt.groundDrawn, live: sdSt.live, frac: sdSt.frac, flashes: sdSt.flashes, breaks: sdSt.breaks, skippedOld: sdSt.skippedOld || 0 }, vigilDrawn: domeSt.vigilDrawn, vigilR: domeSt.vigilR, S: S, cfg: A && A.shieldFx }; }, /* v93r test hook */
    legacyVigilRing: function () { return !(shieldFxOn() && level() > 0); }, /* v93r: index.html skips its old vigil ellipse while the faint ring is on */
    titheHidden: function () { return { plate: titheHide.plate, bloodplate: titheHide.bloodplate, shards: titheHide.shards }; },
    tithe: function () { return { rem: titheSt.rem, live: titheSt.live, frac: titheSt.frac, drawn: titheSt.drawn, frames: titheSt.frames, flashes: titheSt.flashes, breaks: titheSt.breaks, fades: titheSt.fades, endKind: titheSt.endKind, ending: (now - titheSt.endAt) < 1 }; },
    spawnBoltStrike: spawnBoltStrike, spawnLightningArc: spawnLightningArc, spawnEchoBurst: spawnEchoBurst, lastBolts: function () { return lastBoltStrikes.slice(); }, lastArcs: function () { return lastArcs.slice(); }, spawnTargetedFx: spawnTargetedFx, spawnField: spawnField, spawnCone: spawnCone, spawnPulse: spawnPulse, fields: function () { return fields.slice(); }, drawFields: drawFields, lastTargetedFx: function () { return lastTargetedFx.slice(); },
    artReady: function () { return AOK; }, artData: function () { return A; },
    _clear: function () { R419.fx.length = 0; FX.length = 0; for (var i = 0; i < PCAP; i++) P[i].a = false; }
  };
})(window);
