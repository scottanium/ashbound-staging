/* v84v forge yard (forge-notes/DESIGN.md 2.1-2.2). Data: data/forge.json (towns, stations, art, kit). Art: assets/forge/*.webp
   (tools/import_forgegfx.py, painted like the zonegfx sets).
   - Adds props of kind "forge" to town worlds through ABZones.onWorld (idempotent: old forge props are dropped first, so a saved
     town snapshot or a kept zone gets the current layout). Only open FLOOR tiles are touched: the hall's footprint becomes
     BUILDING so it blocks like a house. Houses, NPCs, the town builder and town-layout.json are not changed.
   - Interaction and labels go through ABZones.interact / ABZones.label (wrapped here): a station opens the Forge screen
     (ABBench) on its tab; the smith talks (one line, "The forge" button) and gives the starter kit once (player.forge.kit).
   - Drawing: index.html wraps isoProp3 so kind "forge" props call ABForgeYard.draw (painted sprite, ember glow, name plate for
     the smith and the hall). Gameplay never reads the art; if it has not loaded the prop is simply not drawn yet.
   Off: data/forge.json enabled:false or ?forge=0. */
(function (root) {
  "use strict";
  var imgs = {}, loading = false, wrapped = false, smithTalk = false, glowC = {};
  function D() { return root.ASHBOUND_DATA || {}; }
  function F() { return D().forge || null; }
  function on() {
    var f = F(); if (!f || f.enabled === false) return false;
    try { if (/(?:^|[?&])forge=0(?:&|$)/.test(location.search || "")) return false; } catch (e) {}
    return true;
  }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function st(id) { return ((F() || {}).stations || {})[id] || {}; }
  function txt(k, d) { var t = (F() || {}).text || {}; return t[k] != null ? t[k] : d; }
  function art() {
    if (loading || !F()) return; loading = true;
    var a = F().art || {}, dir = a.dir || "assets/forge";
    Object.keys(a.sprites || {}).forEach(function (k) {
      var im = new Image(); im.decoding = "async"; im.onload = function () { imgs[k] = im; }; im.src = dir + "/" + k + ".webp";
    });
  }
  function townCfg(id) { var t = ((F() || {}).towns || {})[id]; return t && Array.isArray(t.props) ? t : null; }
  /* ---------- world ---------- */
  function addProps(w) {
    if (!on() || !w || w.kind !== "town" || !Array.isArray(w.props)) return 0;
    var tc = townCfg(w.id); if (!tc) return 0;
    art();
    w.props = w.props.filter(function (p) { return p.kind !== "forge"; });
    (tc.solid || []).forEach(function (q) { var i = q[0], j = q[1]; if (i > 0 && j > 0 && i < w.w - 1 && j < w.h - 1 && w.tiles[j * w.w + i] === 0) w.tiles[j * w.w + i] = 7; });
    tc.props.forEach(function (q) {
      var d = st(q.st);
      if ((q.st === "markstone" || d.tab === "ashmarks" || d.learn === "ashmarks") && ((F() || {}).ashmarks || {}).enabled === false) return;
      w.props.push({ uid: "forge_" + q.st, kind: "forge", st: q.st, name: d.name || q.st, title: d.title || "", tab: d.tab || null, talk: !!d.talk, x: q.x, y: q.y, radius: q.st === "hall" ? .5 : .3 });
    });
    // tier decor (banners, braziers): kind "decor" (never the action target, never blocks); drawn only from its tier (see draw)
    w.props = w.props.filter(function (p) { return !p.forgeDeco; });
    (tc.decor || []).forEach(function (q) {
      w.props.push({ uid: "forgedeco_" + q.id, kind: "decor", forgeDeco: true, art: q.art, from: q.from || 1, x: q.x, y: q.y, radius: .1 });
    });
    return tc.props.length;
  }

  /* ---------- tiers (data/forge.json tiers; forge-notes/DESIGN-tiers.md) ---------- */
  function T() { return (F() || {}).tiers || null; }
  function P0() { var s = S(); return s && s.player; }
  function clvl(p) { return root.ABForge && ABForge.craftLevel ? ABForge.craftLevel(p) : 1; }
  function tierFor(level) { var L = (T() || {}).levels || [], t = 1; L.forEach(function (x) { if (level >= x.level) t = Math.max(t, x.tier); }); return t; }
  function tier(p) { p = p || P0(); return p && T() ? tierFor(clvl(p)) : 1; }
  function tierInfo(t) { var L = (T() || {}).levels || []; return L.find(function (x) { return x.tier === t; }) || { tier: t, level: 1, name: "Forge" }; }
  function owned(p) { return [].concat(p.inventory && p.inventory.items || [], p.stash && p.stash.items || [], Object.values(p.equipment || {})).filter(Boolean); }
  var LEARN = {
    runewords: function (p, l) { return l.some(function (it) { return it.runeId || it.runeword || (Array.isArray(it.sockets) && it.sockets.some(function (x) { return x && (x.runeId || x.rune || typeof x === "string"); })); }); },
    awaken: function (p, l) { return l.some(function (it) { var a = it.awaken; if (!a) return false; if ((a.stage || 0) >= 1) return true; try { return root.ABAwaken && ABAwaken.need && (a.ichor || 0) >= ABAwaken.need(1); } catch (e) { return false; } }); },
    ashmarks: function (p, l) { if (!(((F() || {}).ashmarks || {}).enabled !== false)) return false; return l.some(function (it) { return (it.ashPot || 0) > 0 || (Array.isArray(it.ashBound) && it.ashBound.length); }); }
  };
  // crafts found so far (stay found: player.forge.learned)
  function learned(p) {
    p = p || P0(); if (!p) return {}; var f = forgeState(p), L = f.learned || (f.learned = {}), cfg = (T() || {}).learn || {}, l = null;
    Object.keys(LEARN).forEach(function (k) { if (cfg[k] === false || L[k]) return; l = l || owned(p); try { if (LEARN[k](p, l)) L[k] = true; } catch (e) {} });
    return L;
  }
  // sprite key for a station at the player's tier: plinth (craft not found) | <st> | <st>_fine | <st>_grand
  function look(st, p) {
    p = p || P0(); var t = T(); if (!t || !p) return { key: st, look: "base" };
    var tr = tier(p);
    if (st === "hall") { var h = (t.hall || {})[String(tr)] || {}; return { key: h.art || "hall", look: "t" + tr, hall: h }; }
    if (st === "smith") return { key: "smith", look: "base" };
    var sc = (t.stations || {})[st] || {};
    if (sc.learn && !learned(p)[sc.learn]) return { key: t.plinth || "plinth", look: "plinth" };
    var lk = (t.look || {})[String(tr)] || "base", ml = sc.minLevel || {}, lv = clvl(p);
    if (lk === "grand" && ml.grand && lv < ml.grand) lk = "fine";
    if (lk === "fine" && ml.fine && lv < ml.fine) lk = "base";
    var key = lk === "base" ? st : st + "_" + lk; if (!imgs[key] && !(((F() || {}).art || {}).sprites || {})[key]) key = st;
    return { key: key, look: lk };
  }
  var flash = { t0: -1, pending: false };
  function now() { var s = S(); return (s && s.time) || 0; }
  // tier change: toast + flash in the yard (pending until a yard is drawn). Old saves (no forge.tier yet) take their tier silently.
  function checkTier(p, quiet) {
    p = p || P0(); if (!p || !T() || !on()) return 0; var f = forgeState(p), tr = tier(p);
    if (f.tier == null || quiet) { f.tier = tr; return 0; }
    if (tr === f.tier) return 0;
    var up = tr > f.tier; f.tier = tr; var s = S();
    if (up && s) { var i = tierInfo(tr); s.toasts.push({ text: txt("tierToast", "The forge grows: {name} (tier {tier}).").replace("{name}", i.name).replace("{tier}", tr), t: 4, kind: "good" }); if (s.sfx) s.sfx.push("story"); flash.pending = true; flash.t0 = -1; s.pendingSave = true; }
    return up ? tr : -tr;
  }
  function wrapXp() {
    if (!root.ABForge || ABForge._tierWrapped) return; ABForge._tierWrapped = true;
    var ox = ABForge.addXp; ABForge.addXp = function (p) { var r = ox.apply(ABForge, arguments); try { checkTier(p); } catch (e) {} return r; };
  }
  /* ---------- smith ---------- */
  function forgeState(p) { if (!p.forge || typeof p.forge !== "object") p.forge = {}; return p.forge; }
  function giveKit(p) {
    var f = forgeState(p), k = (F() || {}).kit || {}; if (f.kit || !k.mats || !root.ABAwaken) return null;
    f.kit = true; var got = [];
    Object.keys(k.mats).forEach(function (id) { ABAwaken.addMat(p, id, k.mats[id]); got.push(k.mats[id] + " " + ABAwaken.matName(id)); });
    var s = S(); if (s) { s.pendingSave = true; s.toasts.push({ text: txt("kitToast", "The smith hands you a kit: {got}.").replace("{got}", got.join(", ")), t: 3.5, kind: "good" }); }
    return got;
  }
  function smithLine(p) {
    var lines = ((F() || {}).text || {}).smithLines || ["Bring me iron and I'll make it sing."];
    var f = forgeState(p); if (!f.kit) return txt("smithFirst", lines[0]);
    f.talk = (f.talk || 0) + 1; return lines[f.talk % lines.length];
  }
  function talk(b) {
    var s = S(); if (!s || !s.player) return;
    var line = smithLine(s.player); giveKit(s.player);
    s.ui.talk = { id: "forge_smith", name: b.name, shape: "smith", color: "#ff8a3c", accent: "#ff8a3c", fill: "#5a3824", text: line, from: s.time || 0, done: false, goLabel: txt("smithGo", "The forge") };
    s.ui.panel = null; if (s.sfx) s.sfx.push("story"); smithTalk = true;
  }
  /* ---------- interaction / labels ---------- */
  function interact(e) {
    if (!e || e.kind !== "forge" || !on()) return false;
    if (e.talk) { talk(e); return true; }
    if (root.ABBench) ABBench.open(e.tab || "forge", { station: e.st });
    return true;
  }
  function label(e) {
    if (!e || e.kind !== "forge" || !on()) return "";
    var d = st(e.st); if (e.talk) return txt("speak", "Speak with") + " " + e.name;
    if (look(e.st).look === "plinth") return txt("plinthLabel", "{name} (not built yet)").replace("{name}", e.name);
    return (d.verb || "Use the") + " " + e.name;
  }
  /* v94b (Scott Dec 21): the Test Grounds "Forge" is the old town bench prop (kind "bench", data/test-grounds.json town.bench),
     and the game's bench handler opens the Cube panel (panel "craft"). Test Grounds has no forge-yard entry in forge.json towns,
     so nothing there opened the real Forge. Tapping that bench now opens the Forge screen (ABBench) directly. */
  function groundsId() { var g = D().testGrounds || {}; return g.id || "test_grounds"; }
  function groundsForge(e) {
    if (!e || e.kind !== "bench" || e.uid !== "bench" || !on()) return false;
    var s = S(); return !!(s && s.world && s.world.id === groundsId());
  }
  function openGroundsForge() { if (root.ABBench) ABBench.open("salvage", { station: "hall" }); return true; }
  function wrap() {
    if (wrapped || !root.ABZones) return; wrapped = true;
    var Z = root.ABZones, ow = Z.onWorld, oi = Z.interact, ol = Z.label;
    Z.onWorld = function (w, fresh) { var r = ow ? ow.apply(Z, arguments) : undefined; try { addProps(w); } catch (e) {} return r; };
    Z.interact = function (e) { if (e && e.kind === "forge") return interact(e); if (groundsForge(e)) return openGroundsForge(); return oi ? oi.apply(Z, arguments) : false; };
    Z.label = function (e) { if (e && e.kind === "forge") return label(e); return ol ? ol.apply(Z, arguments) : ""; };
  }
  // "The forge" on the smith's line opens the Forge screen (capture: runs before the game's say-go, which only closes the talk)
  if (root.document) document.addEventListener("click", function (ev) {
    var t = ev.target && ev.target.closest && ev.target.closest("#say-go"); if (!t) return;
    var s = S(), k = s && s.ui && s.ui.talk; if (!smithTalk || (k && k.id !== "forge_smith")) { smithTalk = false; return; }
    smithTalk = false; ev.preventDefault(); ev.stopPropagation(); if (s) s.ui.talk = null;
    if (root.ABBench) ABBench.open("salvage", { station: "smith" });
  }, true);
  /* ---------- drawing ---------- */
  function stamp(col) {
    if (glowC[col]) return glowC[col];
    var c = document.createElement("canvas"); c.width = c.height = 64; var x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return (glowC[col] = c);
  }
  function heroBehind(P, x0, y0, wd, hgt) {
    try { var s = S(), p = s.player, H = ASHBOUND.isoScreen ? ASHBOUND.isoScreen(p.x, p.y) : null; if (!H) return false;
      return H.y < P.y - hgt * .08 && H.y > y0 && H.x > x0 && H.x < x0 + wd; } catch (e) { return false; }
  }
  function embers(e, x, y, w, h, time, al) { // tier-5 hall: sparks rising from the roof, deterministic per frame
    e.save(); e.globalCompositeOperation = "lighter";
    for (var i = 0; i < 14; i++) { var ph = (time * (.18 + (i % 5) * .04) + i * .137) % 1, px = x + w * (.3 + .4 * ((i * 37) % 11) / 11) + Math.sin(time * 2 + i) * w * .03, py = y + h * (.35 - ph * .45);
      e.globalAlpha = al * (1 - ph) * .9; e.fillStyle = i % 3 ? "#ffb35a" : "#ffe2a0"; var r = Math.max(1, h * .008 * (1.4 - ph)); e.fillRect(px - r, py - r, r * 2, r * 2); }
    e.restore();
  }
  // e: canvas ctx, b: prop, P: screen point of the prop, s: tile size px, time, Xa: the game's HUD fade (x,y) -> alpha, Ae: name plate
  function draw(e, b, P, s, time, Xa, Ae) {
    if (!on()) return false;
    var a = F().art || {}, t = T(), p = P0(), tr = t && p ? tier(p) : 1, tc = townCfg((S() && S().world || {}).id) || {}, sc = tc.scale || 1;
    if (b.forgeDeco) { // banners / braziers from their tier; the grand version from tiers.decorGrandFrom
      if (!t || tr < (b.from || 1)) return true;
      var dk = tr >= (t.decorGrandFrom || 99) && (t.grand || {})[b.art] ? t.grand[b.art] : b.art, dim = imgs[dk], dd = (a.draw || {})[b.art] || {};
      if (!dim) { art(); return true; }
      var dh = s * (dd.h || 1.5) * sc * (dk !== b.art ? 1.12 : 1), dw = dh * dim.width / dim.height, dal = Xa ? Xa(P.x, P.y) : 1;
      e.save(); e.globalAlpha = dal; e.drawImage(dim, P.x - dw / 2, P.y - dh * (dd.ay || .95), dw, dh); e.restore();
      var DG = dd.glow; if (DG) { var dr = DG[2] * s * sc * (1 + Math.sin(time * 6 + b.x * 3) * (DG[4] || 0)); e.save(); e.globalCompositeOperation = "lighter"; e.globalAlpha = dal * (DG[5] || .5); e.drawImage(stamp(DG[3]), P.x + DG[0] * s - dr, P.y - DG[1] * s * sc * (dk !== b.art ? 1.12 : 1) - dr, dr * 2, dr * 2); e.restore(); }
      return true;
    }
    var lk = look(b.st, p), key = lk.key, df = (a.draw || {})[b.st] || {}, im = imgs[key] || imgs[b.st];
    if (!im) { art(); return true; }
    if (b.st === "hall" && !(p && p.forge && p.forge.tier != null)) checkTier(p);
    var mul = lk.look === "plinth" ? 1 : ((t || {}).drawScale || {})[lk.look] || 1, hd = lk.hall, hgt, wd, ay;
    if (lk.look === "plinth") df = (a.draw || {}).plinth || { h: .75, ay: .8 };
    if (hd && hd.w) { wd = s * hd.w; hgt = wd * im.height / im.width; ay = hd.ay != null ? hd.ay : .9; }  // hall: fixed width = fixed footprint
    else { hgt = s * (df.h || 1) * mul * (b.st === "smith" ? 1 : sc); wd = hgt * im.width / im.height; ay = df.ay != null ? df.ay : .95; }
    var x0 = P.x - wd / 2, y0 = P.y - hgt * ay;
    var al = Xa ? Xa(P.x, P.y) : 1; if (b.st === "hall" && heroBehind(P, x0, y0, wd, hgt)) al = Math.min(al, .45);
    e.save(); e.globalAlpha = al; e.imageSmoothingEnabled = true; e.drawImage(im, x0, y0, wd, hgt); e.restore();
    var G = lk.look === "plinth" ? null : df.glow, gm = t ? ((t.glow || {})[String(tr)] || 1) : 1, anim = hd && hd.animate;
    if (G) { var pu = 1 + Math.sin(time * (anim ? 3 : 5) + b.x) * ((G[4] || 0) + (anim ? .25 : 0)), gx = P.x + G[0] * s, gy = P.y - G[1] * s * (hd ? hgt / (s * 4.4) : mul * sc), r = G[2] * s * pu * (hd ? 1 + (tr - 1) * .18 : sc);
      e.save(); e.globalCompositeOperation = "lighter"; e.globalAlpha = Math.min(1, al * (G[5] || .5) * gm); e.drawImage(stamp(G[3]), gx - r, gy - r, r * 2, r * 2); e.restore(); }
    if (anim) embers(e, x0, y0, wd, hgt, time, al);
    if (b.st === "hall" || (b.st === "anvil" && !tc.solid)) drawFlash(e, P, s, time);
    if ((b.st === "smith" || b.st === "hall") && Ae && b.name) {
      var ly = P.y - hgt * (df.labelAt != null ? df.labelAt : .98) - s * .1;
      try { Ae(e, b.name, P.x, ly, b.st === "smith" ? "#f4ecdf" : "#ffd7a8", s); } catch (er) {}
    }
    return true;
  }
  // tier-up flash: a bright ember bloom over the yard for tiers.flash.sec (starts on the first yard frame after the tier-up)
  function drawFlash(e, P, s, time) {
    var fc = (T() || {}).flash || {}; if (flash.pending) { flash.pending = false; flash.t0 = time; }
    if (flash.t0 < 0) return; var k = (time - flash.t0) / (fc.sec || 2.4); if (k < 0 || k > 1) { if (k > 1) flash.t0 = -1; return; }
    var R = s * (fc.radius || 4.5) * (.6 + k * .7), A = Math.sin(Math.PI * Math.min(1, k * 1.6)) * (1 - k * .5);
    e.save(); e.globalCompositeOperation = "lighter"; e.globalAlpha = Math.max(0, A); e.drawImage(stamp(fc.color || "#ffb060"), P.x - R, P.y - s * 1.6 - R, R * 2, R * 2);
    e.globalAlpha = Math.max(0, A) * .7; e.strokeStyle = "#ffe0a0"; e.lineWidth = Math.max(2, s * .06); e.beginPath(); e.ellipse(P.x, P.y + s * .2, R * .9 * k + s * .3, (R * .9 * k + s * .3) * .5, 0, 0, Math.PI * 2); e.stroke(); e.restore();
  }
  function init() { wrap(); wrapXp(); if (on()) art(); }
  if (root.document) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init(); }
  wrap();
  root.ABForgeYard = { on: on, addProps: addProps, interact: interact, label: label, draw: draw, talk: talk, giveKit: giveKit, townCfg: townCfg,
    tier: tier, tierFor: tierFor, tierInfo: tierInfo, look: look, learned: learned, checkTier: checkTier, flashState: function () { return { t0: flash.t0, pending: flash.pending }; }, loaded: function (k) { return !!imgs[k]; },
    ready: function () { var a = (F() || {}).art || {}; return Object.keys(a.sprites || {}).every(function (k) { return !!imgs[k]; }); }, art: art };
})(typeof window !== "undefined" ? window : self);
