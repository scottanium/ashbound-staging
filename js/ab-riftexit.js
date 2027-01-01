/* r381 N-RiftExitNoLostLoot (Scott Dec 28 t2361u, data/riftexit.json).
   1. exitProp(): the Leave the Rift exit spawns on open, reachable floor away from the guardian loot pile and the hero.
   2. While filter-visible loot remains in a cleared rift, every way out (exit portal, end card "Leave rift", Town portal
      button, Menu "Return to town") opens a separate confirm box that ignores input for confirm.ignoreSec; its Leave button
      sits away from the tapped spot and the Pick up button. With no visible loot, leaving is free after arm.sec.
   3. A cleared rift you left stays in memory with its loot until a new rift opens (or reload); the rift stone panel offers
      "Return to cleared Rift". Re-entry gives nothing new. Opening a new rift while unique/set/Ashen loot remains asks first.
   4. "Pick up all" button after the guardian dies: filter-visible loot, best first, through the normal pickup path. */
(function (root) {
  "use strict";
  var DEF = { enabled: true, portal: { minDist: 5, maxDist: 9, heroMin: 3, wallClear: 1.1, rings: 5, angles: 24 }, arm: { sec: 1 },
    confirm: { ignoreSec: 0.6, awayPx: 110 }, pickupAll: { enabled: true, reach: 4 }, reentry: { enabled: true }, text: {} };
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { var c = D().riftexit; if (!c) return DEF; return c; }
  function on() { var c = cfg(); return c.enabled !== false; }
  function sub(k) { var c = cfg()[k]; return c || DEF[k] || {}; }
  function num(v, d) { return typeof v === "number" && isFinite(v) ? v : d; }
  function T(k, d) { var t = cfg().text || {}; return t[k] != null ? t[k] : (DEF.text[k] != null ? DEF.text[k] : d); }
  function fill(s, o) { s = String(s); for (var k in o) s = s.split("{" + k + "}").join(String(o[k])); return s; }
  function st() { return root.ASHBOUND && ASHBOUND.state; }
  function nowMs() { return (root.performance && performance.now) ? performance.now() : Date.now(); }
  var stats = { placed: [], confirms: 0, blockedArm: 0, pickupAll: 0, reentries: 0, kept: 0, newWarn: 0 };

  // ---- loot visibility (ground filter + the player's Loot Filter rules) ----
  function hidden(it) { try { return !!(root.ABGround && ABGround.hidden && ABGround.hidden(it)); } catch (e) { return false; } }
  function visibleLoot(w) {
    return ((w && w.loots) || []).filter(function (l) { return l && l.item && l.item.rarity !== "gold" && !hidden(l.item); });
  }
  function cleared(w) { return !!(w && w.kind === "rift" && w.riftCleared && (w.props || []).some(function (p) { return p.uid === "rift-out"; })); }
  function levelsOf(w) { var r = w && w.riftRun; return (r && r.levels && r.levels.length) ? r.levels : (w ? [w] : []); }
  function visibleInRun(w) { var n = 0; levelsOf(w).forEach(function (lw) { n += visibleLoot(lw).length; }); return n; }
  function precious(w) {
    var out = [];
    levelsOf(w).forEach(function (lw) {
      visibleLoot(lw).forEach(function (l) { if (valuable(l.item)) out.push(l.item); });
    });
    return out;
  }

  // ---- valuable loot: one definition shared by leaving and opening a new rift ----
  function isGearItem(it) {
    if (root.ABGround && ABGround.isGear) return !!ABGround.isGear(it) || !!it.charm;
    return !!(it.slot || it.charm) && ["gold","potion","rune","gem","lens","mat","material","book","quest"].indexOf(it.rarity) < 0;
  }
  function valuable(it) {
    if (!it) return false;
    var c = cfg().valuable || {}, F = root.ABLeFilter || {};
    function enabled(k) { return c[k] !== false; }
    var cur = it.rarity === "rune" || it.rarity === "gem" || it.rarity === "gold" || it.rarity === "potion" || it.rarity === "mat" || it.rarity === "material" || it.rarity === "lens";
    if (it.rarity === "rune") {
      if (!enabled("highRunes")) return false;
      var d = (root.ABRunes && ABRunes.rune && it.runeId && ABRunes.rune(it.runeId)) || it;
      var band = d.tierBand || (d.elder || d.tier >= 9 ? "high" : d.tier >= 5 ? "mid" : "low");
      return (c.runeBands || ["high"]).indexOf(band) >= 0;
    }
    if (cur) return false;
    var ashen = F.isAshen ? F.isAshen(it) : !!it.ashen;
    var cw = F.isClassWeapon ? F.isClassWeapon(it) : !!(it.classWeapon || it.superUnique);
    var set = it.rarity === "set" || !!it.setId;
    var uniq = it.rarity === "unique" || !!it.uniqueId;
    if (ashen && enabled("ashen")) return true;
    if (cw && enabled("classWeapon")) return true;
    if (set && enabled("set")) return true;
    if (uniq && !ashen && !cw && enabled("unique")) return true;
    var grades = c.mythicalGrades || ["mythical"];
    if (enabled("mythical") && isGearItem(it) && grades.indexOf(it.tier || it.rarity) >= 0) return true;
    return false;
  }
  function itemNames(list) {
    if (!list.length) return "";
    var it = list[0], name = it.name || T("unnamed", "An item");
    if (it.rarity === "rune") name = fill(T("runeName", "{name} Rune"), { name: name });
    return name + (list.length > 1 ? fill(T("andMore", " and {n} more"), { n: list.length - 1 }) : "");
  }
  function countText(key, n, fallback) {
    var vars = { n: n };
    return fill(n === 1 ? T(key + "One", T(key, fallback)) : T(key, fallback), vars);
  }

  // ---- 1. exit placement ----
  function blocked(x, y, r) { try { return !!(root.ASHBOUND && ASHBOUND.colBlocked && ASHBOUND.colBlocked(x, y, r)); } catch (e) { return false; } }
  function openFloor(w, x, y, clear) {
    if (x < 2 || y < 2 || x > w.w - 2 || y > w.h - 2) return false;
    if (blocked(x, y, 0.45)) return false;
    for (var k = 0; k < 12; k++) { var a = k / 12 * Math.PI * 2; if (blocked(x + Math.cos(a) * clear, y + Math.sin(a) * clear, 0.3)) return false; }
    for (var k2 = 0; k2 < 6; k2++) { var a2 = k2 / 6 * Math.PI * 2; if (blocked(x + Math.cos(a2) * clear * 0.55, y + Math.sin(a2) * clear * 0.55, 0.3)) return false; }
    return true;
  }
  function reachable(w, a, b) {
    try { if (!root.ABMove || !ABMove.path) return true; var P = ABMove.path(w, a, b); return !!(P && (P.length > 1 || Math.hypot(a.x - b.x, a.y - b.y) < 1.5)); } catch (e) { return true; }
  }
  function pileCentre(w, p) {
    var ls = (w.loots || []).filter(function (l) { return l && l.item; });
    if (!ls.length) return { x: p.x, y: p.y, r: 0 };
    var cx = 0, cy = 0; ls.forEach(function (l) { cx += l.x; cy += l.y; }); cx /= ls.length; cy /= ls.length;
    var r = 0; ls.forEach(function (l) { r = Math.max(r, Math.hypot(l.x - cx, l.y - cy)); });
    return { x: cx, y: cy, r: r };
  }
  function chooseSpot(s, w) {
    var P = sub("portal"), p = s.player, c = pileCentre(w, p), clear = num(P.wallClear, 1.1);
    var d0 = num(P.minDist, 5) + Math.min(2, c.r * 0.5), d1 = Math.max(d0 + 1, num(P.maxDist, 9) + Math.min(2, c.r * 0.5));
    var rings = Math.max(1, num(P.rings, 5) | 0), angles = Math.max(8, num(P.angles, 24) | 0), heroMin = num(P.heroMin, 3);
    var best = null, bestScore = -1e9, fallback = null, fbScore = -1e9;
    for (var pass = 0; pass < 2; pass++) {
      for (var ri = 0; ri < rings; ri++) {
        var d = d0 + (d1 - d0) * (rings > 1 ? ri / (rings - 1) : 0);
        for (var k = 0; k < angles; k++) {
          var an = k / angles * Math.PI * 2 + ri * 0.26, x = c.x + Math.cos(an) * d, y = c.y + Math.sin(an) * d;
          if (!openFloor(w, x, y, clear)) continue;
          var dl = 1e9; (w.loots || []).forEach(function (l) { if (l && l.item) dl = Math.min(dl, Math.hypot(l.x - x, l.y - y)); });
          var dh = Math.hypot(p.x - x, p.y - y);
          if (!reachable(w, p, { x: x, y: y })) continue;
          var score = Math.min(dl, 12) * 2 + Math.min(dh, 8) - ri * 0.3;
          if (score > fbScore) { fbScore = score; fallback = { x: x, y: y, dl: dl, dh: dh }; }
          if (dl < num(P.minDist, 5) || dh < heroMin) continue;
          if (score > bestScore) { bestScore = score; best = { x: x, y: y, dl: dl, dh: dh }; }
        }
      }
      if (best || fallback) break;
      clear = clear * 0.6; // cramped floor: relax wall clearance, still never inside a wall
    }
    var pick = best || fallback;
    if (!pick) { // last resort: old spot if it is open, else the hero's spot
      var ox = p.x, oy = p.y + 0.8; if (blocked(ox, oy, 0.45)) oy = p.y;
      pick = { x: ox, y: oy, dl: -1, dh: Math.hypot(ox - p.x, oy - p.y), fallbackOld: true };
    }
    pick.pile = { x: +c.x.toFixed(2), y: +c.y.toFixed(2), r: +c.r.toFixed(2) };
    return pick;
  }
  var owners = new WeakMap();
  function markOwner(s, w) {
    if (!s || !s.player || !w || w.kind !== "rift") return;
    var own = owners.get(w);
    levelsOf(w).forEach(function (lw) {
      if (lw && !owners.has(lw)) owners.set(lw, own || { player: s.player, slot: s.slot });
    });
  }
  function owns(own, s) {
    return !!(own && s && s.player && own.player === s.player && (own.slot == null || s.slot == null || own.slot === s.slot) && s.mode !== "title" && s.mode !== "create");
  }
  function exitProp(s, w) {
    var base = { uid: "rift-out", kind: "exit", name: "Leave the Rift", town: true, x: s.player.x, y: s.player.y + 0.8, radius: 0.3 };
    markOwner(s, w);
    if (!on()) return base;
    try {
      var q = chooseSpot(s, w); base.x = q.x; base.y = q.y; base.riftExitPlaced = true;
      base.bornMs = nowMs();
      stats.placed.push({ x: +q.x.toFixed(2), y: +q.y.toFixed(2), lootDist: +(+q.dl).toFixed(2), heroDist: +(+q.dh).toFixed(2), pile: q.pile, old: !!q.fallbackOld });
      if (stats.placed.length > 20) stats.placed.shift();
    } catch (e) { stats.placeErr = String(e); }
    return base;
  }
  function armed(w) {
    var ex = (w.props || []).find(function (p) { return p.uid === "rift-out"; });
    if (!ex || ex.bornMs == null) return true;
    return nowMs() - ex.bornMs >= num(sub("arm").sec, 1) * 1000;
  }

  // ---- 2. leaving ----
  var lastTap = { x: null, y: null, t: 0 };
  if (root.document) {
    document.addEventListener("pointerdown", function (ev) { lastTap = { x: ev.clientX, y: ev.clientY, t: nowMs() }; }, true);
  }
  var box = null, pending = null, boxOwner = null;
  function rectOf(sel) { var e = document.querySelector(sel); if (!e) return null; var r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 ? r : null; }
  function closeBox() { if (box) { box.remove(); box = null; } pending = null; }
  function css() {
    if (document.getElementById("ab-riftexit-css")) return;
    var s = document.createElement("style"); s.id = "ab-riftexit-css";
    s.textContent = [
      "#ab-riftleave,#ab-riftleave *{pointer-events:auto}","#ab-riftleave{position:fixed;inset:0;z-index:60;background:rgba(6,4,3,0.45);pointer-events:auto}",
      "#ab-riftleave.arming .rx-card{opacity:.82}",
      "#ab-riftleave .rx-card{position:absolute;box-sizing:border-box;width:min(300px,72vw);padding:8px 12px 10px;background:rgba(18,12,10,0.95);border:1px solid #8d6840;border-radius:12px;color:#efe2cc;text-align:center;font-size:11.5px;line-height:1.35;box-shadow:0 8px 24px rgba(0,0,0,.6)}",
      "#ab-riftleave h3{margin:0 0 3px;font-family:var(--serif,serif);font-size:14px;color:#ffd08a;font-weight:600}",
      "#ab-riftleave p{margin:2px 0 6px}",
      "#ab-riftleave .rx-btns{display:flex;gap:10px;justify-content:center;align-items:center}",
      "#ab-riftleave button{min-height:36px;min-width:84px;padding:4px 14px;border-radius:8px;border:1px solid #c9842a;background:#2a1a10;color:#ffd08a;font:inherit;font-weight:700}",
      "#ab-riftleave .rx-leave{border-color:#6a5030;background:rgba(20,14,10,0.7);color:#cbb89a}",
      "#ab-riftleave.flip .rx-btns{flex-direction:row-reverse}",
      "#ab-pickupall{position:absolute;z-index:7;pointer-events:auto;min-height:34px;padding:4px 14px;border-radius:9px;border:1px solid #e0a24a;background:linear-gradient(#3a2414,#22140c);color:#ffd89a;font:700 12px var(--sans,sans-serif);box-shadow:0 3px 10px rgba(0,0,0,.55);white-space:nowrap}",
      ".rx-return{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;margin:2px 0 4px;min-height:32px;text-align:left;padding:2px 10px;border-color:#c9842a;color:#ffd08a;font-weight:700;flex:none}",
      ".card-head:has(.rx-return-head){display:flex;align-items:center;gap:8px;flex:none;padding:3px 0 6px;box-sizing:border-box}",
      ".card-head:has(.rx-return-head) h2{white-space:nowrap;flex:none;margin:0;min-width:0}",
      ".card-head:has(.rx-return-head) #btn-close{flex:none;margin:0}",
      ".card-head .rx-return-head{box-sizing:border-box;width:auto;min-width:0;flex:0 1 auto;margin:0;position:relative;top:auto;transform:none;min-height:32px;height:auto;padding:4px 10px;font-size:12px;line-height:1.15;white-space:nowrap;justify-content:center}",
      ".rift-card:has(.rx-return) > p{font-size:11px;line-height:1.25;margin:4px 0;flex:none}",
      ".rift-card:has(.rx-return) > [data-act=rift-noted]{min-height:26px;padding:2px 8px;flex:none}",
      ".rift-card:has(.rx-return) .rx-return-head{font-size:12px;padding:2px 10px;min-height:30px}",
      ".rx-return small{display:inline;font-weight:400;opacity:.75;font-size:10.5px}"
    ].join("\n");
    document.head.appendChild(s);
  }
  function openBox(opts) {
    css(); closeBox();
    var C = sub("confirm");
    box = document.createElement("div"); box.id = "ab-riftleave"; box.className = "arming";
    box.setAttribute("role", "dialog");
    var card = document.createElement("div"); card.className = "rx-card";
    var h = document.createElement("h3"); h.textContent = opts.title;
    var p = document.createElement("p"); p.textContent = opts.body;
    var btns = document.createElement("div"); btns.className = "rx-btns";
    var stay = document.createElement("button"); stay.type = "button"; stay.className = "rx-stay"; stay.textContent = opts.stay;
    var leave = document.createElement("button"); leave.type = "button"; leave.className = "rx-leave"; leave.textContent = opts.leave;
    btns.appendChild(stay); btns.appendChild(leave); card.appendChild(h); card.appendChild(p); card.appendChild(btns); box.appendChild(card);
    var armedAt = nowMs() + num(C.ignoreSec, 0.6) * 1000, live = false;
    function swallow(ev) { ev.stopPropagation(); if (!live) ev.preventDefault(); }
    ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup", "click"].forEach(function (t) { box.addEventListener(t, swallow); });
    stay.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); if (live) closeBox(); });
    leave.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); if (!live) return;
      var current = st();
      if (boxOwner && (!current || current.player !== boxOwner.player || current.world !== boxOwner.world)) { closeBox(); return; }
      var fn = opts.onLeave; closeBox(); try { fn && fn(); } catch (e) { stats.leaveErr = String(e); } });
    document.body.appendChild(box); /* #hud * is pointer-events:none */
    // place the card: Stay near the tapped spot is avoided; Leave must be far from the tap and from the Pick up button
    var W = innerWidth, H = innerHeight, tap = (lastTap.x != null && nowMs() - lastTap.t < 3000) ? lastTap : null;
    var pk = rectOf("#interact");
    var cw = card.offsetWidth, ch = card.offsetHeight;
    var cands = [];
    [0.04, 0.5, 0.96].forEach(function (fx) { [0.06, 0.5, 0.94].forEach(function (fy) { cands.push({ x: 6 + fx * (W - cw - 12), y: 6 + fy * (H - ch - 12) }); }); });
    function center(btn, c) { var br = btn.offsetLeft + btn.offsetWidth / 2, bt = btn.offsetTop + btn.offsetHeight / 2; return { x: c.x + br, y: c.y + bt }; }
    var bestC = null, bestS = -1e9, bestFlip = false;
    [false, true].forEach(function (flip) {
      box.classList.toggle("flip", flip);
      cands.forEach(function (c) {
        var L = center(leave, c), S = center(stay, c), sc = 0;
        if (tap) { var dl = Math.hypot(L.x - tap.x, L.y - tap.y); sc += Math.min(dl, 400); if (dl < num(C.awayPx, 110)) sc -= 1000; var ds = Math.hypot(S.x - tap.x, S.y - tap.y); if (ds < 50) sc -= 300; }
        if (pk) { var px = pk.left + pk.width / 2, py = pk.top + pk.height / 2; var dp = Math.hypot(L.x - px, L.y - py); sc += Math.min(dp, 300) * 0.5; if (dp < num(C.awayPx, 110)) sc -= 1000;
          // never cover the Pick up button
          if (c.x < pk.right + 6 && c.x + cw > pk.left - 6 && c.y < pk.bottom + 6 && c.y + ch > pk.top - 6) sc -= 800; }
        if (sc > bestS) { bestS = sc; bestC = c; bestFlip = flip; }
      });
    });
    box.classList.toggle("flip", bestFlip);
    card.style.left = Math.round(bestC.x) + "px"; card.style.top = Math.round(bestC.y) + "px";
    var thisBox = box, opened = st();
    boxOwner = opened ? { player: opened.player, world: opened.world } : null;
    setTimeout(function () { if (box === thisBox) { live = true; box.classList.remove("arming"); } }, Math.max(0, armedAt - nowMs()));
    stats.confirms++;
  }
  var pickupGuardUntil = -1e9, pickupWorld = null;
  function notePickup(e, l) {
    if (!on() || !e || !e.world || e.world.kind !== "rift" || !l || !l.item || l.item.rarity === "gold") return;
    pickupWorld = e.world;
    pickupGuardUntil = nowMs() + num(sub("arm").afterPickupSec, 1.0) * 1000;
  }
  function pickupGuarded(w) { return pickupWorld === w && nowMs() < pickupGuardUntil; }
  /* returns true if the leave was intercepted (confirm shown or not yet armed) */
  function gateLeave(w, proceed, src) {
    if (!on() || !cleared(w)) return false;
    if (box) return true; // already asking; repeat taps never confirm
    if (src === "portal" && pickupGuarded(w)) {
      // continuous spam on the button that just picked up an item must not turn into leaving
      pickupGuardUntil = nowMs() + num(sub("arm").afterPickupSec, 1.0) * 1000;
      stats.blockedArm++; stats.blockedPickup = (stats.blockedPickup || 0) + 1;
      return true;
    }
    var pr = precious(w);
    if (pr.length > 0) {
      var n = pr.length;
      openBox({ title: T("title", "Loot is still on the ground"),
        body: fill(n === 1 ? T("bodyOne", T("body", "{names} is still in this Rift.")) : T("body", "{names} are still in this Rift."), { n: n, names: itemNames(pr) }),
        leave: T("leave", "Leave"), stay: T("stay", "Stay and loot"), onLeave: proceed });
      return true;
    }
    if (!armed(w)) { stats.blockedArm++; return true; }
    return false;
  }
  function leaveToTown(w) {
    try { if (root.ABZones && ABZones._go && ABZones.riftReturn) { ABZones._go(ABZones.riftReturn("hearthveil"), "back"); return; } } catch (e) {}
    var b = document.getElementById("btn-portal"); if (b) b.click();
  }
  function hookZones() {
    var Z = root.ABZones; if (!Z || !Z.interact) { setTimeout(hookZones, 60); return; }
    if (Z.__riftExit) return; Z.__riftExit = true;
    var oi = Z.interact;
    Z.interact = function (e) {
      if (e && e.uid === "rift-reentry") { var s0 = st(); if (keptValid(s0)) reenter(); return true; }
      var s = st(), w = s && s.world;
      if (on() && e && e.kind === "exit" && w && w.kind === "rift" && !e.riftNext && cleared(w)) {
        if (gateLeave(w, function () { leaveToTown(w); }, "portal")) return true;
      }
      return oi.apply(Z, arguments);
    };
    if (Z.castPortal) {
      var oc = Z.castPortal;
      Z.castPortal = function () {
        var s = st(), w = s && s.world;
        if (on() && w && w.kind === "rift" && cleared(w)) {
          if (gateLeave(w, function () { leaveToTown(w); }, "town")) return { touch: false };
        }
        return oc.apply(Z, arguments);
      };
    }
  }
  hookZones();
  // end card "Leave rift" and any other click on it: capture before the card's own handler
  if (root.document) {
    document.addEventListener("click", function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest("#ab-riftend .rr-leave") : null; if (!t || !on()) return;
      var s = st(), w = s && s.world; if (!w || w.kind !== "rift") return;
      if (!cleared(w)) return;
      if (gateLeave(w, function () { leaveToTown(w); }, "card")) { ev.stopPropagation(); ev.preventDefault(); }
    }, true);
  }

  // ---- 3. keep a cleared rift for re-entry ----
  var keptRift = null; // { levels, world, x, y, town, player, tier, run }
  var RETURN_UID = "rift-reentry", portalWorlds = [];
  function reentryOn() { return on() && sub("reentry").enabled !== false; }
  function stripPortals(w) {
    if (w && Array.isArray(w.props) && w.props.some(function (q) { return q && q.uid === RETURN_UID; }))
      w.props = w.props.filter(function (q) { return !(q && q.uid === RETURN_UID); });
  }
  function clearPortals(except) {
    var s = st();
    portalWorlds.forEach(function (w) { if (w !== except) stripPortals(w); });
    if (s && s.world && s.world !== except) stripPortals(s.world);
    portalWorlds = portalWorlds.filter(function (w) { return w === except; });
  }
  function dropKept() {
    keptRift = null;
    clearPortals(null);
    if (root.document) document.querySelectorAll(".rx-return").forEach(function (b) { b.remove(); });
  }
  function belongs(w) {
    return !!(keptRift && w && (keptRift.world === w || keptRift.levels.indexOf(w) >= 0 || (keptRift.run && w.riftRun === keptRift.run)));
  }
  // Runs before transitions and on every tick. A different hero never inherits a kept rift.
  function syncOwner(s) {
    if (!s) return;
    if (box && boxOwner && (s.player !== boxOwner.player || s.world !== boxOwner.world || s.mode === "title" || s.mode === "create")) closeBox();
    if (keptRift && !owns(keptRift, s)) dropKept();
    else if (keptRift && s.world && s.world.kind === "rift" && !belongs(s.world)) dropKept(); // another rift was opened
    if (s.world && s.world.kind === "rift") markOwner(s, s.world);
  }
  function keptValid(s) {
    if (keptRift && (!owns(keptRift, s))) dropKept();
    return !!(keptRift && owns(keptRift, s));
  }
  function hookKeep() {
    var K = root.ABZoneKeep; if (!K || !K.leave) { setTimeout(hookKeep, 60); return; }
    if (K.__riftExit) return; K.__riftExit = true;
    var ol = K.leave;
    K.leave = function (s, toId) {
      try {
        var w = s && s.world;
        if (s) {
          // A confirmation belongs to the world and character that opened it.
          if (box) closeBox();
          if (keptRift && !owns(keptRift, s)) dropKept();
          if (w && w.kind === "rift" && w.riftCleared) {
            var own = owners.get(w);
            // Loading another character assigns the new player before leaving the previous world.
            if ((own && !owns(own, s)) || !s.player || s.mode === "title" || s.mode === "create") {
              dropKept();
            } else if (reentryOn() && !(keptRift && keptRift.world === w && keptRift.leaving)) {
              markOwner(s, w);
              clearPortals(null);
              keptRift = { levels: levelsOf(w).slice(), world: w, x: s.player.x, y: s.player.y, town: toId || null,
                player: s.player, slot: s.slot, tier: w.riftTier, run: w.riftRun || null,
                buffs: (s.player.buffs || []).filter(function (b) { return b.id === "rift_tax"; }) };
              stats.kept++;
            }
          } else if (w) {
            stripPortals(w);
            portalWorlds = portalWorlds.filter(function (x) { return x !== w; });
          }
        }
      } catch (e) { stats.keepErr = String(e); }
      return ol.apply(K, arguments);
    };
  }
  hookKeep();
  function townOk(s) {
    var w = s.world; if (!w || w.kind !== "town") return false;
    if (!keptRift.town) return true;
    try { if (root.ABZones && ABZones.groundsId && w.id === ABZones.groundsId()) return true; } catch (e) {}
    return w.id === keptRift.town;
  }
  /* the town you came back to gets a "Return to cleared Rift" portal by the arrival spot (the Rift stone only stands in
     Ashgate on White Ash and the Test Grounds). Reuses the exit portal prop look; uid rift-reentry. */
  function returnSpot(w, s) {
    var p = s.player, C = sub("reentry").placement || {};
    var A = root.ASHBOUND || {};
    // Project as if the camera has settled on the hero; arrival can happen before the camera snaps.
    var rawHero = null;
    try { rawHero = A.isoScreen && A.isoScreen(p.x, p.y); } catch (e) {}
    var camHero = null;
    try { if (s.camera) camHero = A.isoScreen(s.camera.x, s.camera.y); } catch (e) {}
    var shiftX = rawHero && camHero ? camHero.x - rawHero.x : 0;
    var shiftY = rawHero && camHero ? camHero.y - rawHero.y : 0;
    function screen(x, y) {
      try { var q = A.isoScreen && A.isoScreen(x, y); if (q && isFinite(q.x) && isFinite(q.y)) return { x: q.x + shiftX, y: q.y + shiftY }; } catch (e) {}
      return null;
    }
    var hud = [];
    if (root.document && root.innerWidth) {
      var sel = C.avoidHud || "#topbar,#minimap,#quest-track,#ab-side-track,#interact,#joystick,#skillbar,#skill-0,#skill-1,#skill-2,#skill-3,#btn-attack,#skill-ult,#life-orb,#mana-orb,#flask-life,#ab-pickupall,#point-hint,#btn-portal";
      try {
        document.querySelectorAll(sel).forEach(function (e) {
          var r = e.getBoundingClientRect(), cs = getComputedStyle(e);
          if (r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden" && +cs.opacity > 0.05) hud.push(r);
        });
      } catch (e) {}
    }
    if (root.innerWidth) (C.reservedScreen || []).forEach(function (a) {
      hud.push({ left: a[0] * innerWidth, top: a[1] * innerHeight, right: a[2] * innerWidth, bottom: a[3] * innerHeight });
    });
    var hero = screen(p.x, p.y), obstacles = (w.props || []).filter(function (q) { return q && q.uid !== RETURN_UID; });
    (w.friends || []).forEach(function (f) { if (f && !f.dead) obstacles.push({ kind: "friend", x: f.x, y: f.y }); });
    (w.loots || []).forEach(function (l) { if (l) obstacles.push({ kind: "loot", x: l.x, y: l.y }); });
    if (w.exit && isFinite(w.exit.x) && isFinite(w.exit.y)) obstacles.push({ kind: "exit", x: w.exit.x, y: w.exit.y });

    var scale = 1;
    if (hero) {
      var unit = screen(p.x + 1, p.y);
      if (unit) { var ux = Math.hypot(unit.x - hero.x, unit.y - hero.y); if (ux > 1) scale = ux / 33; }
    }
    function overlapBounds(a, q) {
      var ax0 = a.x - 34 * scale, ax1 = a.x + 34 * scale, ay0 = a.y - 96 * scale, ay1 = a.y + 16 * scale;
      var b = q._screen;
      if (!b) return 0;
      var x0, x1, y0;
      if (q._fp && (q.kind === "building" || q.kind === "setpiece" || q.kind === "fence")) {
        var fp = q._fp, cs = [screen(fp.x0, fp.y0), screen(fp.x0, fp.y1), screen(fp.x1, fp.y0), screen(fp.x1, fp.y1)];
        if (cs.every(function (c) { return !!c; })) {
          x0 = Math.min.apply(null, cs.map(function (c) { return c.x; }));
          x1 = Math.max.apply(null, cs.map(function (c) { return c.x; }));
          y0 = Math.min.apply(null, cs.map(function (c) { return c.y; })) - (q.kind === "fence" ? 30 : 90) * scale;
          // Reject area outside the isometric footprint's sides by sampling the portal.
          var hits = 0, total = 0;
          for (var gx = 0; gx < 3; gx++) for (var gy = 0; gy < 4; gy++) {
            total++;
            var sx = ax0 + (ax1 - ax0) * (gx + 0.5) / 3, sy = ay0 + (ay1 - ay0) * (gy + 0.5) / 4;
            if (sx < x0 || sx > x1 || sy < y0) continue;
            if (sy <= lowerEdge(cs, sx)) hits++;
          }
          return hits / total * (ax1 - ax0) * (ay1 - ay0);
        }
      }
      var bw = 26, bh = 65, bb = 12;
      var art = String(q.art || q.sprite || "");
      if (q.kind === "building" || q.kind === "setpiece") { bw = 88; bh = 120; bb = 30; }
      else if (q.kind === "fence") { bw = 35; bh = 30; }
      else if (q.kind === "waypoint") { bw = 36; bh = 22; bb = 18; }
      else if (q.kind === "decor") {
        bw = 16; bh = 35;
        if (/lamp|lantern|banner|post/.test(art)) { bw = 14; bh = 105; }
        if (/tree/.test(art)) { bw = 45; bh = 120; }
      }
      else if (q.kind === "fountain") { bw = 65; bh = 90; bb = 28; }
      else if (q.kind === "scenery") { bw = 19; bh = 105; bb = 8; }
      else if (q.kind === "tree") { bw = 43; bh = 120; bb = 12; }
      else if (q.kind === "forge" || q.kind === "npc") { bw = 27; bh = 85; bb = 12; }
      else if (q.kind === "loot") { bw = 18; bh = 20; }
      var ix = Math.max(0, Math.min(ax1, b.x + bw * scale) - Math.max(ax0, b.x - bw * scale));
      var iy = Math.max(0, Math.min(ay1, b.y + bb * scale) - Math.max(ay0, b.y - bh * scale));
      return ix * iy;
    }
    function lowerEdge(cs, sx) {
      var order = [cs[0], cs[1], cs[3], cs[2]], low = -1e9;
      for (var i = 0; i < 4; i++) {
        var a = order[i], b = order[(i + 1) % 4];
        if (sx < Math.min(a.x, b.x) - 0.01 || sx > Math.max(a.x, b.x) + 0.01) continue;
        var y = Math.abs(b.x - a.x) < 0.01 ? Math.max(a.y, b.y) : a.y + (b.y - a.y) * (sx - a.x) / (b.x - a.x);
        low = Math.max(low, y);
      }
      return low;
    }
    function visualOverlap(a, b, q) {
      return b ? overlapBounds(a, { kind: q.kind, art: q.art, sprite: q.sprite, _fp: q._fp, _screen: b }) : 0;
    }
    try {
      var scenery = root.ABZoneGfx && ABZoneGfx.decorations && ABZoneGfx.decorations(w);
      if (scenery) scenery.forEach(function (o) { if (Math.hypot(o.x - p.x, o.y - p.y) < 15) obstacles.push(o); });
    } catch (e) {}
    // Checked clearing near the usual arrival point in each of the main towns.
    var townSpots = (C.townSpots && C.townSpots[w.id]) || [];
    for (var ti = 0; ti < townSpots.length; ti++) {
      var ts = townSpots[ti], td = Math.hypot(ts.x - p.x, ts.y - p.y);
      if (td < num(C.minDist, 2.3) || td > num(C.townSpotMaxDist, 9)) continue;
      if (!openFloor(w, ts.x, ts.y, num(C.wallClear, 0.5))) continue;
      var occupied = obstacles.some(function (o) {
        var clear = o.kind === "scenery" || o.kind === "tree" ? 1.0 : num(C.propClear, 1.6);
        return Math.hypot(o.x - ts.x, o.y - ts.y) < clear;
      });
      if (occupied) continue;
      var tq = screen(ts.x, ts.y);
      if (tq && root.innerWidth && (tq.x < 45 || tq.x > innerWidth - 45 || tq.y < 100 || tq.y > innerHeight - 25)) continue;
      if (reachable(w, p, ts)) return { x: ts.x, y: ts.y };
    }
    var best = null, bestScore = -1e9;
    var maxR = num(C.maxDist, 8), minR = num(C.minDist, 2.3);
    var obstacleScreens = obstacles.map(function (o) { return screen(o.x, o.y); });
    for (var pass = 0; pass < 2 && !best; pass++) {
      var candidates = [];
      var step = num(C.step, 0.5);
      for (var gx = -maxR; gx <= maxR + 0.01; gx += step) {
        for (var gy = -maxR; gy <= maxR + 0.01; gy += step) {
          var rr = Math.hypot(gx, gy);
          if (rr >= minR && rr <= maxR + 0.01) candidates.push({ x: p.x + gx, y: p.y + gy, r: rr });
        }
      }
      candidates.forEach(function (c) {
        var x = c.x, y = c.y;
        if (!openFloor(w, x, y, pass === 0 ? num(C.wallClear, 0.75) : 0.25)) return;
        var q = screen(x, y), score = -c.r * 3;
        for (var i = 0; i < obstacles.length; i++) {
          var o = obstacles[i], building = o.kind === "building" || o.kind === "setpiece";
          var decorative = o.kind === "decor" || o.kind === "fence" || o.kind === "scenery" || o.kind === "tree";
          var d = Math.hypot(o.x - x, o.y - y), need = building ? num(C.buildingClear, 3.5) : decorative ? num(C.decorClear, 1.1) : num(C.propClear, 1.8);
          if (building && o._fp) {
            var bf = o._fp, bx = Math.max(bf.x0 - x, 0, x - bf.x1), by = Math.max(bf.y0 - y, 0, y - bf.y1);
            d = Math.hypot(bx, by); need = num(C.buildingEdgeClear, 1.0);
          }
          if (d < need) {
            if (pass === 0 || d < 0.9) return;
            score -= (need - d) * 30;
          }
          if (q) {
            var os = obstacleScreens[i];
            if (os) {
              var ov = visualOverlap(q, os, o);
              if (ov > 0) {
                var frac = ov / (68 * 112 * scale * scale);
                score -= (building ? 100 : 35) * Math.min(1, frac * 4) + frac * (building ? 550 : 300);
              }
            }
          }
        }
        if (q && root.innerWidth) {
          var x0 = q.x - 38, x1 = q.x + 38, y0 = q.y - 92, y1 = q.y + 20;
          if (x0 < 8 || x1 > innerWidth - 8 || y0 < 8 || y1 > innerHeight - 8) {
            if (pass === 0) return;
            score -= 150;
          }
          hud.forEach(function (h) {
            var ix = Math.max(0, Math.min(x1, h.right + 4) - Math.max(x0, h.left - 4));
            var iy = Math.max(0, Math.min(y1, h.bottom + 4) - Math.max(y0, h.top - 4));
            if (ix * iy > 0) score -= 120 + ix * iy / 100;
          });
          if (hero) {
            var ho = visualOverlap(q, hero, { kind: "hero" });
            if (ho > 0) score -= 140 + ho / 100;
          }
          // Prefer the open floor around the hero.
          var pref = C.preferredScreen || [0.35, 0.72];
          score -= Math.hypot(q.x / innerWidth - pref[0], q.y / innerHeight - pref[1]) * num(C.preferredWeight, 180);
        }
        // Penalize sites boxed in by walls or large town structures.
        if (score > bestScore) {
          var crowded = 0;
          for (var ck = 0; ck < 8; ck++) {
            var ca = ck * Math.PI / 4;
            if (blocked(x + Math.cos(ca) * 1.5, y + Math.sin(ca) * 1.5, 0.2)) crowded++;
          }
          score -= crowded * num(C.crowdedPenalty, 12);
        }
        if (score > bestScore) {
          if (!reachable(w, p, { x: x, y: y })) return;
          best = { x: x, y: y }; bestScore = score;
        }
      });
    }
    return best;
  }
  function drawGlow(ctx, g, x, y, t, col) {
    ctx.save(); var a = 0.5 + 0.25 * Math.sin(t * 3);
    ctx.beginPath(); for (var k = 0; k <= 24; k++) { var an = k / 24 * Math.PI * 2, q = g(x + Math.cos(an) * 0.8, y + Math.sin(an) * 0.8); if (k) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }
    ctx.fillStyle = "rgba(" + col + "," + (a * 0.35) + ")"; ctx.fill(); ctx.strokeStyle = "rgba(" + col + "," + a + ")"; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
  }
  function hookGround() {
    var R = root.ABRiftRun; if (!R || !R.ground) { setTimeout(hookGround, 80); return; }
    if (R.__riftExitGlow) return; R.__riftExitGlow = true;
    var og = R.ground;
    R.ground = function (ctx, g, sc, S) {
      var r = og.apply(R, arguments);
      try {
        var w = S && S.world; if (!w || typeof g !== "function" || !on()) return r;
        (w.props || []).forEach(function (p) {
          if (p.uid === RETURN_UID) drawGlow(ctx, g, p.x, p.y, S.time || 0, "170,120,255");
          else if (p.uid === "rift-out" && p.riftExitPlaced) drawGlow(ctx, g, p.x, p.y, S.time || 0, "120,200,255");
        });
      } catch (e) {}
      return r;
    };
  }
  hookGround();
  function returnPropTick() {
    var s = st(); if (!s) return;
    syncOwner(s);
    var w = s.world;
    if (!w) { clearPortals(null); return; }
    var want = reentryOn() && keptValid(s) && townOk(s) && w.kind === "town";
    clearPortals(want ? w : null);
    if (!want) { stripPortals(w); return; }
    if (!Array.isArray(w.props)) w.props = [];
    var existing = w.props.filter(function (q) { return q && q.uid === RETURN_UID; });
    var mine = existing.find(function (q) { return q._rxKept === keptRift; });
    if (existing.length !== (mine ? 1 : 0) || (existing.length && !mine)) {
      w.props = w.props.filter(function (q) { return !q || q.uid !== RETURN_UID || q === mine; });
    }
    if (mine) {
      if (portalWorlds.indexOf(w) < 0) portalWorlds.push(w);
      // Town scenery can finish loading just after arrival. Settle the portal once, before the hero walks away.
      var gfxReady = false;
      try { gfxReady = !!(root.ABZoneGfx && ABZoneGfx.decorations && ABZoneGfx.decorations(w)); } catch (e) {}
      if (!mine._rxPendingScenery || !gfxReady) return;
      mine._rxPendingScenery = false;
      if (Math.hypot(s.player.x - mine._rxStart.x, s.player.y - mine._rxStart.y) > 0.8) return;
      var settled = returnSpot(w, s);
      if (settled) { mine.x = settled.x; mine.y = settled.y; }
      return;
    }
    if (keptRift.noSpotWorld === w && nowMs() - keptRift.noSpotAt < 2000) return;
    var q = returnSpot(w, s);
    if (!q) { keptRift.noSpotWorld = w; keptRift.noSpotAt = nowMs(); return; } // the Rift stone panel still offers a return
    var prop = { uid: RETURN_UID, kind: "exit", name: fill(T("returnPortal", "Return to cleared Rift {tier}"), { tier: keptRift.tier }), town: true, riftReturnPortal: true, x: q.x, y: q.y, radius: 0.3 };
    Object.defineProperty(prop, "_rxKept", { value: keptRift, enumerable: false });
    var sceneryReady = false;
    try { sceneryReady = !!(root.ABZoneGfx && ABZoneGfx.decorations && ABZoneGfx.decorations(w)); } catch (e) {}
    Object.defineProperties(prop, {
      _rxPendingScenery: { value: !sceneryReady, writable: true, enumerable: false },
      _rxStart: { value: { x: s.player.x, y: s.player.y }, enumerable: false }
    });
    w.props.push(prop);
    portalWorlds.push(w);
  }
  function hookReturn() {
    var Z = root.ABZones; if (!Z || !Z.interact) { setTimeout(hookReturn, 80); return; }
    if (Z.__riftReturn) return; Z.__riftReturn = true;
    var oi = Z.interact;
    Z.interact = function (e) {
      if (e && e.uid === RETURN_UID) {
        var s = st();
        if (s && s.world && (s.world.props || []).indexOf(e) >= 0 && keptValid(s) && e._rxKept === keptRift) reenter();
        else if (s && s.world && e._rxKept !== keptRift) returnPropTick();
        return true;
      }
      return oi.apply(Z, arguments);
    };
    if (Z.label) {
      var olb = Z.label;
      Z.label = function (e) { if (e && e.uid === RETURN_UID) return fill(T("returnPortal", "Return to cleared Rift {tier}"), { tier: keptRift ? keptRift.tier : "" }); return olb.apply(Z, arguments); };
    }
  }
  hookReturn();
  function reenter() {
    var s = st(); if (!s) return false;
    syncOwner(s);
    if (!reentryOn() || !keptValid(s)) return false;
    var k = keptRift, w = k.world;
    if (!s.world || s.world.kind !== "town" || s.mode !== "play" || s.player.dead || s.player.hp <= 0) return false;
    if (!townOk(s) || s.ui.talk) return false;
    var from = s.world;
    if (root.ABZones && ABZones.rememberOrigin) { try { ABZones.rememberOrigin(); } catch (e) {} }
    // This visit starts from the current town; return there even if the original exit used another town.
    clearPortals(null);
    try { if (root.ABAutoMove && ABAutoMove.reset) ABAutoMove.reset(); } catch (e) {}

    // Only the remaining ground objects are restored. Never restore an item the hero already carries.
    var carried = new Set();
    function carry(it) {
      if (!it || typeof it !== "object") return;
      carried.add(it);
    }
    var inv = s.player.inventory;
    ((inv && inv.items) || []).forEach(carry);
    var eq = s.player.equipment || {};
    Object.keys(eq).forEach(function (key) { carry(eq[key]); });
    var seen = new Set();
    k.levels.forEach(function (lw) {
      if (!lw) return;
      lw.riftCleared = true;
      if (!Array.isArray(lw.loots)) lw.loots = [];
      lw.loots = lw.loots.filter(function (l) {
        if (!l || !l.item) return false;
        if (seen.has(l) || carried.has(l.item)) return false;
        seen.add(l);
        return true;
      });
    });
    if (k.run) { k.run.done = true; }

    s.world = w;
    s.projectiles = []; s.effects = []; s.telegraphs = [];
    if (s.floats) s.floats = [];
    s.player.x = isFinite(k.x) ? k.x : w.spawn.x;
    s.player.y = isFinite(k.y) ? k.y : w.spawn.y;
    if ((!isFinite(k.x) || !isFinite(k.y) || blocked(s.player.x, s.player.y, s.player.radius || 0.28)) && root.ABMove && ABMove.snapWalkable) {
      try {
        var safe = ABMove.snapWalkable(w, s.player.x, s.player.y);
        if (safe && isFinite(safe.x) && isFinite(safe.y)) { s.player.x = safe.x; s.player.y = safe.y; }
      } catch (e) {}
    }
    if (blocked(s.player.x, s.player.y, 0.28) && w.spawn) { s.player.x = w.spawn.x; s.player.y = w.spawn.y; }
    s.player.walkTo = null; s.player.targetId = null; s.player.channel = null; s.player.focusAttack = false;
    s.player.vx = 0; s.player.vy = 0;
    if (s.input) { s.input.x = 0; s.input.y = 0; s.input.attack = false; s.input.attackLatch = false; }
    // the rift's resist penalty comes back exactly as it was when you left (no new roll)
    s.player.buffs = (s.player.buffs || []).filter(function (b) { return b.id !== "rift_tax"; }).concat(k.buffs || []);
    w.props = w.props || [];
    if (!w.props.some(function (q) { return q && q.uid === "rift-out"; })) w.props.push(exitProp(s, w));
    var ex = w.props.find(function (q) { return q && q.uid === "rift-out"; });
    if (ex) ex.bornMs = nowMs();
    if (k.run && k.run.levels) { var li = k.run.levels.indexOf(w); if (li >= 0) k.run.cur = li; }
    if (root.ABRiftPick && ABRiftPick.started) ABRiftPick.started(k.tier || w.riftTier);
    s.ui.panel = null;
    if (s.camera) s.camera.snap = true;
    try { if (root.ASHBOUND.riftRestoreFriends) ASHBOUND.riftRestoreFriends(); } catch (e) { stats.friendsErr = String(e); }
    try { if (root.ABGrace && ABGrace.start) ABGrace.start(w); } catch (e) {}
    try { root.ASHBOUND.recalc && ASHBOUND.recalc(); } catch (e) {}
    try { root.ASHBOUND.refresh && ASHBOUND.refresh(); } catch (e) {}
    s.toasts.push({ text: fill(T("returned", "Back in the cleared Rift {tier}."), { tier: k.tier }), t: 2.4, kind: "good" });
    stats.reentries++;
    return true;
  }
  // rift stone panel: add the return button
  function panelTick() {
    if (!root.document) return;
    var s = st(); if (!s || !s.ui) return;
    syncOwner(s);
    var host = document.querySelector(".rift-card");
    var have = document.querySelector(".rx-return");
    var show = reentryOn() && keptValid(s) && s.ui.panel === "rift" && host && townOk(s);
    if (!show) { if (have) have.remove(); return; }
    if (have) return;
    css();
    var b = document.createElement("button"); b.type = "button"; b.className = "btn rx-return";
    b.innerHTML = ""; b.appendChild(document.createTextNode(fill(T("returnBtn", "Return to cleared Rift {tier}"), { tier: keptRift.tier })));
    var sm = document.createElement("small"); var n = visibleInRun(keptRift.world); sm.textContent = n > 0 ? countText("returnCount", n, "{n} items left") : T("returnNote", "");
    if (n > 0) b.title = sm.textContent;
    b.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); reenter(); });
    var anchor = host.querySelector(".rift-scroll"); /* keep the tier list and its scroll where they are */
    var hd = host.querySelector(".card-head"); if (hd) { b.classList.add("rx-return-head"); hd.insertBefore(b, hd.querySelector("#btn-close")); } else host.appendChild(b);
  }
  // opening a new rift: warn if precious loot would be lost
  var allowNew = false;
  if (root.document) {
    document.addEventListener("click", function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('[data-act="rift"]') : null; if (!t) return;
      var s = st();
      if (!reentryOn() || !keptValid(s)) return;
      if (allowNew) { allowNew = false; dropKept(); return; }
      var pr = precious(keptRift.world);
      if (!pr.length) { dropKept(); return; }
      ev.stopPropagation(); ev.preventDefault();
      stats.newWarn++;
      var names = itemNames(pr);
      var tier = t.dataset.tier;
      openBox({ title: T("newTitle", "Leave loot behind?"), body: fill(pr.length === 1 ? T("newBodyOne", T("newBody", "{names} is still on the ground in the cleared Rift {tier}.")) : T("newBody", "{names} are still on the ground in the cleared Rift {tier}."), { names: names, tier: keptRift.tier }),
        leave: T("newOpen", "Open new Rift"), stay: T("newBack", "Go back for it"),
        onLeave: function () { dropKept(); allowNew = true; t.click(); allowNew = false; } });
      var stayBtn = box && box.querySelector(".rx-stay");
      if (stayBtn) stayBtn.addEventListener("click", function () { setTimeout(function () { if (!box) reenter(); }, 0); });
    }, true);
  }

  // ---- 4. Pick up all ----
  var paBtn = null;
  function better(a, b) { try { if (root.ABInvPots && ABInvPots.better) return ABInvPots.better(a, 0, b, 0); } catch (e) {} return false; }
  function pickupAll() {
    var s = st(), w = s && s.world; if (!w || w.kind !== "rift" || !root.ASHBOUND.pickLoot) return 0;
    var list = visibleLoot(w).slice();
    list.sort(function (a, b) { return better(a, b) ? -1 : better(b, a) ? 1 : 0; });
    var n = 0, full = false;
    for (var i = 0; i < list.length; i++) {
      var l = list[i]; if (!w.loots.includes(l)) continue;
      var before = s.player.inventory && s.player.inventory.items ? s.player.inventory.items.length : 0;
      var ok = ASHBOUND.pickLoot(l);
      if (w.loots.includes(l)) {
        if (l.item.rarity === "potion") continue; // belt behavior: stays if it does not fit
        full = true; break;
      }
      n++;
    }
    s.toasts.push(full ? { text: countText("packFull", n, "Pack is full. {n} items picked up."), t: 2.4, kind: "bad" } : { text: countText("pickedAll", n, "Picked up {n} items."), t: 1.6, kind: "good" });
    stats.pickupAll++;
    return n;
  }
  function paTick() {
    if (!root.document) return;
    var s = st(), w = s && s.world, P = sub("pickupAll");
    var show = false;
    if (on() && P.enabled !== false && s && s.mode === "play" && w && cleared(w) && !box && !(s.ui && s.ui.panel)) {
      var p = s.player, r = num(P.reach, 4);
      show = visibleLoot(w).some(function (l) { return Math.hypot(l.x - p.x, l.y - p.y) <= r; });
    }
    if (!show) { if (paBtn) paBtn.style.display = "none"; return; }
    css();
    if (!paBtn) {
      paBtn = document.createElement("button"); paBtn.type = "button"; paBtn.id = "ab-pickupall";
      ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup"].forEach(function (t) { paBtn.addEventListener(t, function (ev) { ev.stopPropagation(); }); });
      paBtn.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); pickupAll(); });
      document.body.appendChild(paBtn);
    }
    paBtn.textContent = T("pickupAll", "Pick up all");
    paBtn.style.display = "";
    // left side, vertically centred: away from the Pick up button (bottom centre) and the exit
    var ins = (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0 };
    paBtn.style.left = Math.round((ins.left || 0) + 12) + "px";
    paBtn.style.top = Math.round(innerHeight * 0.42) + "px";
  }

  if (root.setInterval) setInterval(function () { try { returnPropTick(); panelTick(); paTick(); if (box) { var s = st(); if (!s || s.mode !== "play") closeBox(); } } catch (e) { stats.tickErr = String(e); } }, 150);

  // Keep the older press-again door warning for every other door, but don't repeat it for a cleared Rift.
  function replacesDoorGuard() {
    var s = st(), w = s && s.world;
    return !!(on() && w && w.kind === "rift" && w.riftCleared);
  }
  function worldEntered() {
    try { returnPropTick(); panelTick(); } catch (e) { stats.tickErr = String(e); }
  }
  root.ABRiftExit = { notePickup: notePickup, valuable: valuable, precious: precious, replacesDoorGuard: replacesDoorGuard, worldEntered: worldEntered, cfg: cfg, exitProp: exitProp, visibleLoot: visibleLoot, visibleInRun: visibleInRun, pickupAll: pickupAll, reenter: reenter,
    kept: function () { return keptRift ? { tier: keptRift.tier, town: keptRift.town, visible: visibleInRun(keptRift.world), precious: precious(keptRift.world).map(function (i) { return i.name; }), loots: levelsOf(keptRift.world).reduce(function (a, lw) { return a + (lw.loots || []).length; }, 0) } : null; },
    boxOpen: function () { return !!box; }, stats: stats, _dropKept: dropKept, _chooseSpot: chooseSpot };
})(typeof window !== "undefined" ? window : globalThis);
