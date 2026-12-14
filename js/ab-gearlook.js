/* v90l TTPC-155 (Scott pt1302u): worn gear art. Ashen uniques, class weapons and sets show their own
   look on the hero. Data: data/gear-look.json (which item uses which art, glow, embers per awaken stage).
   - js/ab-heroreal.js asks ABGearLook.worn() for the player's worn gear art, draws the baked weapon
     overlay layer (assets/gear/<class>/<variant>/, same rig/camera/facings as the hero atlases) after the
     helm, uses the set's dye, and asks ABGearLook.glowCanvas() for the glow source of each composite.
   - index.html Dn calls ABGearLook.fx() right after drawing the player frame: additive glow (pulsing),
     a heat aura at the top stage, and rising embers. Off with gear-look.json enabled false or ?gear=0.
   Staging test hook: ?gearstage=0..5 forces the awaken stage of the worn gear art (look only). */
(function (w) {
  "use strict";
  function D() { return w.ASHBOUND_DATA || {}; }
  function G() { return D().gearLook || null; }
  function qs() { try { return new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(); } }
  var Q = qs();
  function on() { var g = G(); return !!(g && g.enabled !== false && Q.get("gear") !== "0"); }
  /* v90l2 (Scott's middle path): 2x bakes only for the stage 4-5 looks (variant.hdPath) and the full Sentinel set (layer.hiPath, from layer.hiFromPieces pieces).
     Only the worn layer's sheets are ever requested. data gear-look.json hd:false or ?hd=0 -> the 1x layers (also the fallback if a 2x sheet fails). */
  function hdOn() { var g = G(); return !!(g && g.hd !== false && Q.get("hd") !== "0"); }
  function lowFx() { var C = w.ASHBOUND_CONFIG || {}; return !!C.LOW_FX; }
  function forcedStage() {
    var C = w.ASHBOUND_CONFIG || {}, s = Q.get("gearstage");
    if (s == null || !C.STAGING) return null;
    var n = +s; return isFinite(n) ? Math.max(0, Math.min(5, n | 0)) : null;
  }
  function activeStage(it) {
    var f = forcedStage(); if (f != null) return f;
    var a = it && it.awaken; if (!a || typeof a !== "object") return 0;
    var s = a.stage || 0; return Math.max(0, Math.min(5, a.active == null ? s : Math.min(s, a.active)));
  }
  function itemId(it) { return it && (it.uniqueId || it.id || it.baseId); }
  /* v90v: an item's look entry: its own id (uniques) first, then its base (data/gear-look.json bases.<baseId>, e.g. the plain Cinder Staff) */
  function cfgOf(g, it) { return g && it && ((g.items && g.items[itemId(it)]) || (g.bases && it.baseId && g.bases[it.baseId]) || null); }
  function hex(h) { h = String(h || "#ff6a1a").replace("#", ""); if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2]; return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)]; }
  function byCount(map, n) { var best = 0, k; for (k in map || {}) if (+k <= n && map[k] != null) best = +map[k]; return best; }

  var lastSig = null, lastWorn = null;
  var EQUIP_KEY = { weapon: "weapon", chest: "armor", helm: "helm", offhand: "offhand", gloves: "gloves", boots: "boots", belt: "belt" };
  var ROLE_ORDER = ["boots", "set", "chest", "belt", "gloves", "helm", "weapon"]; /* draw order, must match js/ab-heroreal.js GEAR_ROLES */
  /* An item layer: items.<id>.slot picks the role (weapon / chest / helm / gloves / boots / belt); variants[] map awaken stages to baked layers;
     glow / embers / aura are read at the item's active stage, so armor grows exactly like a weapon. */
  function itemLayer(cfg, it, role) {
    var st = activeStage(it), v = (cfg.variants || []).find(function (x) { return (x.stages || []).indexOf(st) >= 0; }) || (cfg.variants || [])[0];
    if (!v) return null;
    var gl = cfg.glow || {}, em = cfg.embers || {};
    var hd = hdOn() && v.hdPath;
    return { role: role, id: itemId(it), bodyLook: cfg.bodyLook || null, hideBaseHelm: !!cfg.hideBaseHelm, stage: st, hd: !!hd, path1x: v.path, shield1x: v.shieldPath || null, path: hd ? v.hdPath : v.path, shieldPath: hd ? (v.hdShieldPath || v.shieldPath || null) : (v.shieldPath || null), glow: +((gl.byStage || [])[st] || 0), glowCfg: gl,
      embers: +((em.perSecByStage || [])[st] || 0), emCfg: em, aura: (cfg.aura && st >= (cfg.aura.fromStage || 9)) ? cfg.aura : null };
  }
  /* t = hero type (warden, ...); P = player; returns null or {key, byRole, layers, weapon, set} */
  function worn(t, P) {
    if (!on() || !P || !P.equipment) return null;
    var eq = P.equipment, g = G(), fs = forcedStage(), sig = t + "|" + fs + "|" + (hdOn() ? "hd" : "sd"), setCount = {};
    Object.keys(eq).forEach(function (k) {
      var it = eq[k]; if (!it) return;
      if (it.setId) setCount[it.setId] = (setCount[it.setId] || 0) + 1;
      var c = cfgOf(g, it);
      if (c && EQUIP_KEY[c.slot || "weapon"] === k) sig += "|" + k + ":" + itemId(it) + ":" + (it.baseId || "") + ":" + activeStage(it);
    });
    sig += "|" + Object.keys(setCount).sort().map(function (k) { return k + ":" + setCount[k]; }).join(",");
    if (sig === lastSig) return lastWorn;
    lastSig = sig;
    var out = { key: "", byRole: {}, layers: [], weapon: null, set: null };
    Object.keys(eq).forEach(function (k) {
      var it = eq[k], c = it && cfgOf(g, it);
      if (!c || (c.class && c.class !== t)) return;
      var role = c.slot || "weapon"; if (EQUIP_KEY[role] !== k || out.byRole[role]) return;
      var L = itemLayer(c, it, role); if (!L) return;
      out.byRole[role] = L; if (role === "weapon") out.weapon = L;
    });
    var best = null;
    Object.keys(setCount).forEach(function (sid) {
      var sc = g.sets && g.sets[sid]; if (!sc || (sc.class && sc.class !== t)) return;
      var n = setCount[sid]; if (n < (sc.minPieces || 2)) return;
      if (!best || n > best.pieces) best = { id: sid, pieces: n, cfg: sc };
    });
    if (best) {
      var tg = best.cfg.trimGlow || {};
      best.glow = byCount(tg.byPieces, best.pieces);
      best.embers = byCount((best.cfg.embers || {}).perSecByPieces, best.pieces);
      best.dye = best.cfg.dye ? "gear:" + best.id : null;
      var ly = best.cfg.layer;
      best.layer = (ly && ly.path && best.pieces >= (ly.fromPieces || best.cfg.minPieces || 2)) ? { path: ly.path, shieldPath: ly.shieldPath || null, hd: false } : null;
      if (best.layer && ly.hiPath && hdOn() && best.pieces >= (ly.hiFromPieces || 99)) best.layer = { path: ly.hiPath, shieldPath: ly.hiShieldPath || ly.shieldPath || null, hd: true };
      out.set = best;
      if (best.layer) out.byRole.set = { role: "set", hd: best.layer.hd, path1x: ly.path, shield1x: ly.shieldPath || null, path: best.layer.path, shieldPath: best.layer.shieldPath, glow: best.glow, glowCfg: tg, embers: best.embers, emCfg: best.cfg.embersCfg || {}, aura: null };
    }
    ROLE_ORDER.forEach(function (r) { var L = out.byRole[r]; if (L) { out.layers.push(L); out.key += r + ":" + L.path + ";"; } });
    if (best) out.key += "s:" + best.id + (best.glow > 0 ? "+g" : "") + ";";
    lastWorn = (out.layers.length || out.set) ? out : null;
    return lastWorn;
  }
  function dye(name) {
    if (!name || name.indexOf("gear:") !== 0) return null;
    var g = G(), s = g && g.sets && g.sets[name.slice(5)];
    return (s && s.dye) || null;
  }

  /* Glow source for one composite. srcs = {role: {img, sx, sy, w, h, x, y}} (each layer's cell and where it sits in the
     W x H composite). Built once per composite (cached by the caller). Returns {role: {c, pts}}. */
  var scratch = null;
  function pick(src, fn) {
    var c = scratch || (scratch = document.createElement("canvas"));
    if (c.width < src.w) c.width = src.w; if (c.height < src.h) c.height = src.h;
    var g = c.getContext("2d", { willReadFrequently: true });
    g.clearRect(0, 0, src.w, src.h);
    g.drawImage(src.img, src.sx, src.sy, src.w, src.h, 0, 0, src.w, src.h);
    var d = g.getImageData(0, 0, src.w, src.h);
    var out = g.createImageData(src.w, src.h), od = out.data, dd = d.data, pts = [];
    for (var i = 0, n = dd.length; i < n; i += 4) {
      var a = fn(dd[i], dd[i + 1], dd[i + 2], dd[i + 3]);
      if (a > 0) { od[i] = 255; od[i + 1] = 255; od[i + 2] = 255; od[i + 3] = a; if ((i & 28) === 0) pts.push([(i >> 2) % src.w, ((i >> 2) / src.w) | 0]); }
    }
    return { data: out, pts: pts };
  }
  function glowCanvas(W, H, pad, srcs, worn) {
    if (!worn || !srcs) return null;
    var res = {};
    (worn.layers || []).forEach(function (Ly) {
      var src = srcs[Ly.role]; if (!src) return;
      var gc = Ly.glowCfg || {}, pk = gc.pick || {}, mR = pk.minR || 170, mRB = pk.minRminusB || 90;
      var p = pick(src, function (r, g, b, a) { return (a > 40 && r >= mR && r - b >= mRB && g < r) ? Math.min(255, a) : 0; });
      var c = document.createElement("canvas"); c.width = W; c.height = H;
      var g2 = c.getContext("2d");
      var t = document.createElement("canvas"); t.width = src.w; t.height = src.h;
      var tg2 = t.getContext("2d"); tg2.putImageData(p.data, 0, 0);
      tg2.globalCompositeOperation = "source-in"; tg2.fillStyle = gc.color || "#ff6a1a"; tg2.fillRect(0, 0, t.width, t.height);
      if (Ly.role !== "weapon") { /* layers drawn after this one cover it: no glow underneath */
        var order = ROLE_ORDER.indexOf(Ly.role);
        tg2.globalCompositeOperation = "destination-out";
        ROLE_ORDER.forEach(function (r2, i2) {
          var o = srcs[r2]; if (!o || i2 <= order) return;
          tg2.drawImage(o.img, o.sx, o.sy, o.w, o.h, o.x - src.x, o.y - src.y, o.w, o.h);
          tg2.drawImage(o.img, o.sx, o.sy, o.w, o.h, o.x - src.x - 1, o.y - src.y - 1, o.w + 2, o.h + 2);
        });
      }
      var s = Math.max(2, (gc.spreadPx || 5) | 0), sm = document.createElement("canvas");
      sm.width = Math.max(1, Math.round(t.width / s)); sm.height = Math.max(1, Math.round(t.height / s));
      var sg = sm.getContext("2d"); sg.imageSmoothingEnabled = true; sg.drawImage(t, 0, 0, sm.width, sm.height);
      g2.imageSmoothingEnabled = true;
      var x = src.x + pad, y = src.y + pad;
      g2.drawImage(sm, x - s, y - s, t.width + 2 * s, t.height + 2 * s);
      g2.drawImage(sm, x, y, t.width, t.height);
      g2.globalAlpha = 0.9; g2.drawImage(t, x, y);
      res[Ly.role] = { c: c, pts: p.pts.map(function (q) { return [q[0] + x, q[1] + y]; }) };
    });
    return res;
  }

  /* ---- live fx, drawn right after the player frame (Dn) ---- */
  var parts = [], lastT = 0, acc = {}, lastFx = null;
  function rnd(a) { return a[0] + Math.random() * (a[1] - a[0]); }
  function fx(e, F, X, Y, Wc, Hc) {
    var gr = F && F.gear; if (!gr || !gr.worn) return;
    var wr = lastWorn || gr.worn, now = performance.now() / 1000, dt = lastT ? Math.min(0.1, now - lastT) : 0; lastT = now;
    var cw = gr.w, ch = gr.h, kx = Wc / cw, ky = Hc / ch, low = lowFx(), counts = {};
    e.save();
    e.globalCompositeOperation = "lighter";
    (wr.layers || []).forEach(function (Ly) {
      var src = gr.g[Ly.role]; if (!src) return;
      counts[Ly.role] = src.pts.length;
      var gc = Ly.glowCfg || {}, pu = low ? 0 : (gc.pulse || 0) * Math.sin(now * 2 * Math.PI / (gc.pulseS || 1.6));
      var a = Math.max(0, Ly.glow * (1 + pu));
      if (Ly.aura && src.pts.length) {
        var c0 = src.pts[(src.pts.length / 2) | 0], ax = X + c0[0] * kx, ay = Y + c0[1] * ky, R = Ly.aura.radiusPx || 22;
        var rg = e.createRadialGradient(ax, ay, 0, ax, ay, R), col = hex(Ly.aura.color);
        rg.addColorStop(0, "rgba(" + col + "," + ((Ly.aura.alpha || 0.15) * (1 + pu)).toFixed(3) + ")"); rg.addColorStop(1, "rgba(" + col + ",0)");
        e.fillStyle = rg; e.fillRect(ax - R, ay - R, 2 * R, 2 * R);
      }
      while (a > 0.001) { e.globalAlpha = Math.min(1, a); e.drawImage(src.c, X, Y, Wc, Hc); a -= 1; }
      if (!low && dt > 0 && Ly.embers > 0 && src.pts.length) {
        var cfg = Ly.emCfg || {}, cols = cfg.colors || ["#ffd27a", "#ff8a2a", "#ff4a10"];
        acc[Ly.role] = (acc[Ly.role] || 0) + Ly.embers * dt;
        while (acc[Ly.role] >= 1 && parts.length < 60) {
          acc[Ly.role] -= 1;
          var q = src.pts[(Math.random() * src.pts.length) | 0];
          parts.push({ x: X + q[0] * kx, y: Y + q[1] * ky, vx: (Math.random() - 0.5) * 8, vy: -rnd(cfg.risePx || [10, 22]), t: 0, life: rnd(cfg.lifeS || [0.5, 1.0]), s: rnd(cfg.sizePx || [0.8, 1.7]), c: cols[(Math.random() * cols.length) | 0] });
        }
        if (acc[Ly.role] > 3) acc[Ly.role] = 0;
      }
    });
    lastFx = { w: counts.weapon || 0, s: counts.set || 0, chest: counts.chest || 0, helm: counts.helm || 0, at: Date.now() };
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i]; p.t += dt;
      if (p.t >= p.life) { parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.97;
      var f = 1 - p.t / p.life;
      e.globalAlpha = Math.min(1, f * 1.4); e.fillStyle = p.c;
      e.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    e.restore();
  }
  function stats() {
    var wn = lastWorn;
    return { on: on(), particles: parts.length, fx: lastFx, worn: wn ? { key: wn.key,
      weapon: wn.weapon && { id: wn.weapon.id, stage: wn.weapon.stage, path: wn.weapon.path, glow: wn.weapon.glow, embers: wn.weapon.embers },
      layers: wn.layers.map(function (L) { return { role: L.role, id: L.id, stage: L.stage, hd: !!L.hd, path: L.path, glow: L.glow, embers: L.embers, aura: !!L.aura }; }),
      set: wn.set && { id: wn.set.id, pieces: wn.set.pieces, glow: wn.set.glow } } : null };
  }
  w.ABGearLook = { on: on, hdOn: hdOn, worn: worn, dye: dye, glowCanvas: glowCanvas, fx: fx, stats: stats, activeStage: activeStage };
})(window);
