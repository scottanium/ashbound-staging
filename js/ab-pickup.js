// v84u pickup. Data: data/pickup.json (ASHBOUND_DATA.pickup). Fixes "the pickup popup goes away and won't come back" (see the data file's about).
// Hooks live in index.html (Md, _d, Ae, Vl, Er, Hr, Oa, Et, Cl, the pointerdown handler) and js/ab-zones.js (door guard).
(function (root) {
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return D().pickup || null; }
  function on() { var c = cfg(); return !!(c && c.enabled !== false); }
  function sub(k) { var c = cfg(); return (c && c[k]) || {}; }
  function now() { return (root.performance && performance.now ? performance.now() : Date.now()) / 1000; }
  function st() { return root.ASHBOUND && ASHBOUND.state; }
  function rankIdx(it) {
    var o = sub("labels").rankOrder || [], r = it && (it.tier || it.rarity), i = o.indexOf(r);
    if (i < 0 && it && it.rarity) i = o.indexOf(it.rarity);
    if (i < 0 && it && (it.rarity === "set" || it.rarity === "unique" || it.uniqueId || it.setId)) i = o.length;
    return i;
  }
  // name stays on the ground: magic and up, runewords, rift-only
  function persist(it) {
    if (!on() || !it || it.rarity === "gold") return false;
    if (it.runeword || it.riftOnly) return true;
    var from = (sub("labels").rankOrder || []).indexOf(sub("labels").persistFrom || "magic");
    var i = rankIdx(it);
    return from >= 0 && i >= from;
  }
  function beamBig(it) {
    if (!on() || !it || it.rarity === "gold") return false;
    var bf = (root.ABGround && ABGround.beamFrom()) || sub("labels").beamFrom || "rare"; /* v85: the ground filter mode sets the beam rank */
    var from = (sub("labels").rankOrder || []).indexOf(bf);
    return from >= 0 && rankIdx(it) >= from;
  }
  function near(loot) {
    var s = st(), p = s && s.player; if (!on() || !p || !loot) return false;
    return Math.hypot(p.x - loot.x, p.y - loot.y) <= (sub("labels").nearRadius || 2.4);
  }
  function labelKeep(it, loot) { return persist(it) || near(loot); }

  // ---- screen boxes of what was drawn, from the last frame ----
  var cur = {};
  function frame() { cur = {}; }
  function ent(loot) { var k = loot.uid || loot.item && loot.item.uid; if (!k) return null; return cur[k] || (cur[k] = { loot: loot, r: [] }); }
  function icon(loot, x, y, dim) {
    if (!on()) return; var e = ent(loot); if (!e) return;
    var w = dim ? dim.w : 18, h = dim ? dim.h : 18, up = dim ? dim.up : -h - 3;
    e.r.push({ x: x - w / 2, y: y + up, w: w, h: h });
  }
  function label(loot, r, isLayer) {
    if (!on() || !r) return; var e = ent(loot); if (!e) return;
    e.r.push({ x: r.x, y: r.y, w: r.w, h: r.h, lab: !!isLayer }); /* v87c: isLayer = a box from the label layer (js/ab-groundlabels.js) */
  }
  function inRect(r, sx, sy, pad, minPx) {
    var w = Math.max(r.w + pad * 2, minPx), h = Math.max(r.h + pad * 2, minPx);
    var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    return sx >= cx - w / 2 && sx <= cx + w / 2 && sy >= cy - h / 2 && sy <= cy + h / 2;
  }
  // loot under a screen point. padded hits (finger slop) only count when no monster is under the tap (monsterHit)
  function tap(sx, sy, monsterHit) {
    var s = st(); if (!on() || !s || !s.world) return null;
    var T = sub("tap"), pad = T.padPx == null ? 12 : T.padPx, minPx = T.minPx || 44;
    var best = null, bs = null, alive = {}, bt = 9;
    (s.world.loots || []).forEach(function (l) { alive[l.uid || (l.item && l.item.uid)] = l; });
    /* v87c: a label-layer box under the finger wins outright (the boxes never overlap), gold included */
    var lk = Object.keys(cur), q;
    for (q = 0; q < lk.length; q++) { var le = cur[lk[q]], ll = alive[lk[q]]; if (!ll) continue; for (var ri = 0; ri < le.r.length; ri++) if (le.r[ri].lab && inRect(le.r[ri], sx, sy, 0, 0)) return ll; }
    Object.keys(cur).forEach(function (k) {
      var e = cur[k], l = alive[k]; if (!l || l.item.rarity === "gold") return;
      var tight = false, padded = false, d = 1e9;
      e.r.forEach(function (r) {
        if (inRect(r, sx, sy, 0, 0)) tight = true;
        if (inRect(r, sx, sy, pad, minPx)) padded = true;
        d = Math.min(d, Math.hypot(sx - (r.x + r.w / 2), sy - (r.y + r.h / 2)));
      });
      if (!(tight || (padded && !(monsterHit && T.monsterWinsPadded !== false)))) return;
      /* v87c: what is under the finger first (tight before padded), then the nearest; the better item only breaks a tie */
      var tier = tight ? 0 : 1;
      var ok = !best || tier < bt || (tier === bt && (Math.abs(d - bs) > 2 ? d < bs : (root.ABInvPots ? ABInvPots.better(l, d, best, bs) : d < bs)));
      if (ok) { best = l; bs = d; bt = tier; }
    });
    return best;
  }
  function inView() { return cur; }

  // ---- prompt / E key ----
  function reach() { return sub("prompt").reach || 1.15; }
  function lootFirst() { return on() && sub("prompt").lootFirst !== false; }
  function pickable(l) { return !(l._fullAt && now() - l._fullAt < (sub("pack").fullIgnoreSec || 20)); }
  function nearLoot(loots, x, y, skipGold) {
    if (!on()) return null;
    var list = (loots || []).filter(function (l) { return l && l.item && !(root.ABGround && ABGround.hidden(l.item)); }); /* v85: hidden drops never take the pickup */
    if (root.ABInvPots) return ABInvPots.pickBest(list, x, y, reach(), skipGold !== false);
    var b = null, bd = reach();
    list.forEach(function (l) { if (skipGold !== false && l.item.rarity === "gold") return; var d = Math.hypot(l.x - x, l.y - y); if (d < bd) { b = l; bd = d; } });
    return b;
  }
  // ---- door guard (js/ab-zones.js interact) ----
  var lastGuard = -1e9;
  function guardDoor() {
    var s = st(), c = sub("door"); if (!on() || c.guard === false || !s || !s.world || !s.player) return false;
    var p = s.player, r = c.radius || 2.2, hit = null;
    (s.world.loots || []).forEach(function (l) { if (!hit && l.item && l.item.rarity !== "gold" && pickable(l) && !(root.ABGround && ABGround.hidden(l.item)) && Math.hypot(l.x - p.x, l.y - p.y) <= r) hit = l; });
    if (!hit) return false;
    var t = now();
    if (t - lastGuard <= (c.confirmSec || 1.8)) { lastGuard = -1e9; return false; }
    lastGuard = t;
    if (s.toasts) s.toasts.push({ text: c.text || "Something is on the ground here.", t: 2.2, kind: "bad" });
    return true;
  }
  // ---- pickup failure messages ----
  function nag(loot) {
    var c = sub("pack"), t = now();
    if (loot) loot._fullAt = t;
    if (!on()) { if (loot && !loot.nagged) { loot.nagged = true; return true; } return false; }
    if (loot && loot._nagAt != null && t - loot._nagAt < (c.nagGapSec || 1.6)) return false;
    if (loot) loot._nagAt = t;
    return true;
  }
  function filterBlocks() { return !on() || sub("filter").blocksManual === true; }
  // ---- walk to loot that cannot be reached closely ----
  function stuck(w, l, dt) {
    if (!on() || !w || !w.lootUid) return false;
    var T = sub("tap");
    if (w._best == null || l < w._best - 0.02) { w._best = l; w._t = 0; return false; }
    w._t = (w._t || 0) + dt;
    return w._t >= (T.stallSec || 0.45) && l <= (T.stallReach || 1.15);
  }
  function stopDist() { return on() ? (sub("tap").stopDist || 0.65) : 0.65; }

  /* r468 (Scott Jan 1 t2599u): picking up one rune picks up every other rune on the ground in the visible screen area.
     A rune counts as on screen when its drawn icon/name box (recorded last frame) overlaps the canvas; if nothing was drawn
     yet, its ground position projected with screenOf is used. Hidden runes are skipped. Returns the other rune loots. */
  function runeAllCfg() { var c = cfg(); return (c && c.runePickupAll) || {}; }
  function screenRunes(loot, screenOf, view) {
    var s = st(), rc = runeAllCfg();
    if (!on() || rc.enabled === false || !s || !s.world || !loot || !loot.item || loot.item.rarity !== "rune") return [];
    var W = view && view.w || 0, H = view && view.h || 0, out = [];
    (s.world.loots || []).forEach(function (l) {
      if (!l || l === loot || l.uid === loot.uid || !l.item || l.item.rarity !== "rune") return;
      if (root.ABGround && ABGround.hidden && ABGround.hidden(l.item)) return;
      var onScreen = false, e = cur[l.uid || (l.item && l.item.uid)];
      if (e && e.r.length && W && H) {
        onScreen = e.r.some(function (r) { return r.x + r.w >= 0 && r.x <= W && r.y + r.h >= 0 && r.y <= H; });
      } else if (screenOf) {
        var q = screenOf(l.x, l.y);
        onScreen = !W || !H || (q && q.x >= 0 && q.x <= W && q.y >= 0 && q.y <= H);
      }
      if (onScreen) out.push(l);
    });
    return out;
  }

  root.ABPickup = { screenRunes: screenRunes, cfg: cfg, on: on, persist: persist, beamBig: beamBig, near: near, labelKeep: labelKeep, frame: frame, icon: icon, label: label,
    tap: tap, view: inView, reach: reach, lootFirst: lootFirst, nearLoot: nearLoot, guardDoor: guardDoor, nag: nag, filterBlocks: filterBlocks, stuck: stuck, stopDist: stopDist, rankIdx: rankIdx };
})(typeof window !== "undefined" ? window : globalThis);
