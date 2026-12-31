/* v93h (Scott Dec 15 2026): "Attack and spell abilities should also move you into range of the nearest enemy unless you target something specific.
   Also add a drag and target system similar to Wild Rift that you can drag from your generator to target and highlight a specific monster."
   All knobs: data/target.json. Parts:
   1) APPROACH. index.html Qs() (every skill cast) asks approach(e, def, id, rank) right before it spends Focus / starts the cooldown. If the skill's
      behavior walks in (data approach) and the locked target, or else the nearest living foe within acquireTiles, is out of the skill's range, the
      hero gets an auto walk (player.walkTo, the same pathing the generator auto-move uses) and the cast is held here (nothing spent). tick() casts it
      the frame the foe is in range (ranged: rangedStopFrac of max range + a clear line). Stick, dodge, a stall or pendingMaxSec drop it.
   2) LOCK. Drag from the generator button (#btn-attack, wherever the HUD editor put it): past drag.deadPx a ring snaps to the foe nearest the drag
      direction / length, with a faint aim line. Release = lock + one generator press (ABAutoMove walks to the lock). Release over the button = cancel.
      Plain taps never reach this code path (no drag). The lock clears on death, distance > lockLoseTiles, a tap on empty ground, or a new drag lock.
      ABAutoMove, ABGen.strikeStep and abSkillAim all prefer lockedFoe().
   3) HOLD for recovery cancel (data/anim.json attackCommit perSkill.<id>.recover): a skill pressed during Iron Call / Anvil Bash before the blow has
      landed is held and cast the frame the window opens; after that a skill press, dodge or the stick ends the recovery (ABAnim.recoverCancel). */
(function (root) {
  "use strict";
  var CFG = { on: true, acquireTiles: 7, lockLoseTiles: 10, arriveInsideTiles: 0.25, rangedStopFrac: 0.95, pendingMaxSec: 3, holdMaxSec: 0.5, includeDummies: true,
    stall: { sec: 0.9, minGainTiles: 0.08 }, approach: { melee: true, projectile: true, nova: true }, skill: {}, facesLock: ["melee", "dash", "projectile", "nova"],
    drag: { on: true, deadPx: 18, maxPx: 120, coneRad: 1.0, distWeight: 0.6, cancelPadPx: 6, rangeTiles: 8 }, tapClear: { on: true, maxMs: 300, slopPx: 12 },
    look: { ring: { color: "#e8b454", glow: "rgba(255,138,48,0.28)", dark: "rgba(40,18,6,0.55)", widthTiles: 0.05, padTiles: 0.18, notches: 4, notchSpin: 0.6, alpha: 0.95 },
      aimRing: { color: "#ffd98a", glow: "rgba(255,160,70,0.35)", pulseHz: 3, alpha: 0.9 }, aim: { color: "rgba(255,214,140,0.45)", widthTiles: 0.035, dashTiles: 0.22, gapTiles: 0.16 },
      cancel: { color: "rgba(200,190,170,0.35)" } } };
  var host = { cast: null, los: null };
  var T = { lock: null, pend: null, hold: null, casting: false, clock: 0, drag: null, view: null, tap: null };
  var stats = { approaches: 0, approachCasts: 0, inPlace: 0, stickCancels: 0, dodgeCancels: 0, stalls: 0, timeouts: 0, lostTarget: 0, locks: 0, lockClears: {},
    holds: 0, holdCasts: 0, holdDrops: 0, recoverCancels: 0, drags: 0, dragCancels: 0, dragNoTarget: 0, draws: 0, lastCast: null };

  function S() { return root.ASHBOUND && root.ASHBOUND.state; }
  function on() { return CFG.on !== false; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function alive(m) { return !!(m && !m.dead && !m.friendly && (m.hp == null || m.hp > 0)); }
  function ok(m) { return alive(m) && !(m.dummy && CFG.includeDummies === false); }
  function find(s, uid) { var ms = (s.world && s.world.monsters) || []; for (var i = 0; i < ms.length; i++) if (ms[i].uid === uid) return ms[i]; return null; }
  function stickMag(s) { var i = s.input || {}; return Math.hypot(i.x || 0, i.y || 0); }
  function deadzone() { var m = root.ABFeel && ABFeel.move ? ABFeel.move() : null; return (m && m.deadzone) || 0.18; }
  function los(s, a, b) { return host.los ? !!host.los(s.world, a, b) : true; }
  function num(v, d) { return v == null || isNaN(+v) ? d : +v; }
  function rankVal(v, rank) { if (Array.isArray(v)) return num(v[0], 0) + num(v[1], 0) * Math.max(0, (rank || 1) - 1); return num(v, 0); }

  /* ---------- per skill: walks in?  range? ---------- */
  function approachOf(def) {
    if (!def) return false;
    var o = CFG.skill && CFG.skill[def.id];
    if (o && o.approach != null) return !!o.approach;
    return !!(CFG.approach && CFG.approach[def.behavior]);
  }
  function rangeOf(def, rank) {
    var o = CFG.skill && CFG.skill[def.id]; if (o && o.range > 0) return o.range;
    var pr = def.params || {};
    if (def.behavior === "melee") return num(pr.range, 1.3);
    if (def.behavior === "projectile") return num(pr.range, 7);
    if (def.id === "tide_ring" && pr.waveLength != null) return Math.max(num(pr.waveLength, 5.6), pr.radius != null ? rankVal(pr.radius, rank) : 0); /* Tide Surge: cast from anywhere its wave reaches */
    if (def.behavior === "nova") return pr.radius != null ? rankVal(pr.radius, rank) : num(pr.range, 2.2);
    return num(pr.range, 0);
  }
  function ranged(def) { return def && def.behavior === "projectile"; }

  /* ---------- lock ---------- */
  function clearLock(why) { if (T.lock != null) { stats.lockClears[why || "?"] = (stats.lockClears[why || "?"] || 0) + 1; T.lock = null; T.lockWhy = why || null; } }
  function lockedFoe(s) {
    s = s || S(); if (T.lock == null || !s || !s.world || !s.player) return null;
    var m = find(s, T.lock);
    if (!alive(m)) { clearLock("dead"); return null; }
    if (dist(s.player, m) > num(CFG.lockLoseTiles, 10)) { clearLock("far"); return null; }
    return m;
  }
  function setLock(m) { if (!m) return; T.lock = m.uid; T.lockAt = T.clock; stats.locks++; var s = S(); if (s && s.player) s.player.targetId = m.uid; }
  function nearest(s, lim) {
    var p = s.player, ms = (s.world && s.world.monsters) || [], best = null, bd = 1e9;
    for (var i = 0; i < ms.length; i++) { var m = ms[i]; if (!ok(m)) continue; var d = dist(p, m); if (d <= lim && d < bd) { bd = d; best = m; } }
    return best;
  }
  function chooseFoe(s, def) { return lockedFoe(s) || pickFor(s, def) || nearest(s, num(CFG.acquireTiles, 7)); }
  /* r383 (Scott Dec 28 t2365u): per-skill pick "strongest" (data/target.json skill.<id>.pick): boss > elite/champion > normal, then highest max life
     (abPickTarget "highest"), then nearest, among living foes within pickTiles. A drag-locked foe still wins (chooseFoe).
     r438: currentLife ranks by highest current life instead. */
  function skillOpt(def) { return (def && CFG.skill && CFG.skill[def.id]) || null; }
  function tierOf(m) { if (m.boss || m.rank === "boss") return 2; if (m.rank === "elite" || m.rank === "champion" || m.elite) return 1; return 0; }
  function strongest(s, lim, currentLife) {
    var p = s.player, ms = (s.world && s.world.monsters) || [], best = null, bt = -1, bl = -1, bd = 1e9;
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i]; if (!ok(m)) continue;
      var d = dist(p, m); if (d > lim + (m.radius || 0)) continue;
      var t = tierOf(m), l = currentLife ? num(m.hp, num(m.maxHp, 0)) : num(m.maxHp, num(m.hp, 0));
      if (currentLife ? (t > bt || (t === bt && (l > bl || (l === bl && d < bd)))) :
          (t > bt || (t === bt && (l > bl * 1.0001 || (Math.abs(l - bl) <= bl * 0.0001 && d < bd))))) { best = m; bt = t; bl = l; bd = d; }
    }
    return best;
  }
  function pickFor(s, def) { var o = skillOpt(def); if (!o || o.pick !== "strongest") return null; return strongest(s, num(o.pickTiles, 5), !!o.currentLife); }
  function forceAimOf(def) { var o = skillOpt(def); return !!(o && o.forceAim); }
  /* the foe a forceAim skill committed to on this cast (read by index.html abSkillAim so aim assist cannot swap it) */
  function aimFoe(s, def) {
    if (!on() || !forceAimOf(def)) return null;
    s = s || S(); if (!s || !s.player) return null;
    var L = lockedFoe(s); if (L) return L;
    var m = T.aim && T.aim.id === def.id && T.clock - T.aim.t < 0.5 ? find(s, T.aim.uid) : null;
    if (!ok(m)) m = pickFor(s, def);
    return ok(m) ? m : null;
  }
  function commitAim(s, def, m) { if (m && forceAimOf(def)) { T.aim = { id: def.id, uid: m.uid, t: T.clock }; s.player.targetId = m.uid; s.player.facing = Math.atan2(m.y - s.player.y, m.x - s.player.x); } }
  function facesLock(b) { return (CFG.facesLock || []).indexOf(b) >= 0; }

  /* ---------- approach ---------- */
  function inRange(s, m, P) {
    var p = s.player, d = dist(p, m), lim = P.R + (m.radius || 0);
    if (P.walking) lim = P.ranged ? P.R * num(CFG.rangedStopFrac, 0.95) + (m.radius || 0) : lim - num(CFG.arriveInsideTiles, 0.25);
    if (d > lim) return false;
    return !P.ranged || los(s, p, m);
  }
  function blocked(s) { return !s || !s.player || !s.world || s.mode !== "play" || (s.ui && (s.ui.panel || s.ui.talk)) || s.player.hp <= 0; }
  function approach(e, def, id, rank) {
    if (!on() || T.casting || !def || blocked(e)) return false;
    if (!approachOf(def)) { stats.inPlace++; return false; }
    var R = rangeOf(def, rank); if (!(R > 0)) return false;
    var o = skillOpt(def), held = stickMag(e) > deadzone();
    if (held && !(o && o.ignoreHeldStick)) return false;              /* steering yourself: cast where you stand */
    if (o && o.currentLife && o.pick === "strongest" && !lockedFoe(e) && !pickFor(e, def)) T.aim = null;
    var m = chooseFoe(e, def); if (!m) return false;                   /* nobody near: cast in place, as before */
    var P = { id: id || def.id, uid: m.uid, R: R, ranged: ranged(def), t0: T.clock, best: dist(e.player, m), bestT: T.clock, walking: false, locked: T.lock === m.uid,
      strong: !!(o && o.pick === "strongest"), force: forceAimOf(def), holdStick: held, stickSeen: held };
    if (inRange(e, m, P)) { if (P.locked || facesLock(def.behavior)) { e.player.targetId = m.uid; } commitAim(e, def, m); return false; }
    commitAim(e, def, m);
    if (root.ABAnim && ABAnim.recoverCancel) ABAnim.recoverCancel(e.player, "skill");
    P.walking = true; T.pend = P; stats.approaches++;
    walkTo(e, m); e.player.targetId = m.uid;
    return true;
  }
  function walkTo(s, m) {
    var p = s.player, w = T.pend && T.pend.walk;
    if (!w || p.walkTo !== w) { w = { x: m.x, y: m.y, monsterUid: m.uid, _auto: true, _tgt: true }; p.walkTo = w; if (T.pend) T.pend.walk = w; }
    else { w.x = m.x; w.y = m.y; w.monsterUid = m.uid; }
  }
  function dropPend(s, why) {
    var P = T.pend; if (!P) return; T.pend = null;
    if (s && s.player && P.walk && s.player.walkTo === P.walk) s.player.walkTo = null;
    if (why) T.pendWhy = why;
  }
  function castNow(s, id, src) {
    if (!host.cast) return null;
    T.casting = true; var r = null;
    try { r = host.cast(s, id); } finally { T.casting = false; }
    stats.lastCast = { id: id, src: src, at: +T.clock.toFixed(4), ok: !!(r && r.ok) };
    return r;
  }
  /* index.html Qs() start: hold a press during a heavy swing until its recovery window opens */
  function preCast(e, id) {
    if (!on() || T.casting || !e || !e.player || !root.ABAnim || !ABAnim.recoverWindow) return null;
    var w = ABAnim.recoverWindow(e.player); if (!w || w.open || w.id === id) return null;
    T.hold = { id: id, t: T.clock }; stats.holds++;
    return { ok: true, held: true };
  }
  /* index.html Qs(), right before Focus is spent: the cast really happens now -> end a heavy's recovery */
  function onCast(e, def) {
    if (!e || !e.player || !root.ABAnim || !ABAnim.recoverCancel) return;
    if (ABAnim.recoverCancel(e.player, "skill")) stats.recoverCancels++;
    if (T.pend && def && T.pend.id === def.id && !T.casting) dropPend(e, "recast");
  }

  function tick(s, dt) {
    T.clock += dt || 0;
    if (!s || !s.player || !s.world) return;
    var p = s.player;
    lockedFoe(s);
    if (blocked(s)) { if (T.pend) dropPend(s, "blocked"); T.hold = null; return; }
    var stick = stickMag(s) > deadzone();
    var ds = root.ABCombat && ABCombat.dodgeState ? ABCombat.dodgeState() : null, dodging = !!(ds && ds.active);
    if (root.ABAnim && ABAnim.recoverCancel) {
      if (stick && ABAnim.recoverCancel(p, "stick")) stats.recoverCancels++;
      if (dodging && ABAnim.recoverCancel(p, "dodge")) stats.recoverCancels++;
    }
    if (T.hold) {
      var w = root.ABAnim && ABAnim.recoverWindow ? ABAnim.recoverWindow(p) : null;
      if (T.clock - T.hold.t > num(CFG.holdMaxSec, 0.5)) { T.hold = null; stats.holdDrops++; }
      else if (!w || w.open) { var hid = T.hold.id; T.hold = null; stats.holdCasts++; castNow(s, hid, "hold"); }
    }
    if (T.lock != null && !T.pend) { var L = lockedFoe(s); if (L && !(p.walkTo && !p.walkTo._auto)) p.targetId = L.uid; }
    var P = T.pend; if (!P) return;
    if (P.holdStick) {
      /* r383: the stick was already held when this skill was pressed (skill opts in with ignoreHeldStick): that hold does not cancel.
         Once released, the next fresh push cancels like any other skill. */
      if (!stick) P.holdStick = false;
    } else if (stick) { stats.stickCancels++; dropPend(s, "stick"); return; }
    if (dodging) { stats.dodgeCancels++; dropPend(s, "dodge"); return; }
    if (P.walk && p.walkTo !== P.walk && !(p.walkTo == null)) { dropPend(s, "replaced"); return; }   /* the player tapped a foe / loot / ground */
    if (T.clock - P.t0 > num(CFG.pendingMaxSec, 3)) { stats.timeouts++; dropPend(s, "timeout"); return; }
    var m = find(s, P.uid);
    if (!alive(m)) {
      m = P.strong ? chooseFoe(s, { id: P.id }) : chooseFoe(s);
      if (!m) { stats.lostTarget++; dropPend(s, "lost"); return; }
      P.uid = m.uid; P.best = dist(p, m); P.bestT = T.clock;
    }
    if (root.ABAnim && ABAnim.rooted && ABAnim.rooted(p)) return;
    if (inRange(s, m, P)) {
      dropPend(s, null); p.targetId = m.uid;
      if (P.force) { T.aim = { id: P.id, uid: m.uid, t: T.clock }; p.facing = Math.atan2(m.y - p.y, m.x - p.x); }
      if (P.ranged || P.R > 2) p.facing = Math.atan2(m.y - p.y, m.x - p.x);
      stats.approachCasts++; castNow(s, P.id, "approach"); return;
    }
    var d = dist(p, m), St = CFG.stall || {};
    if (d < P.best - num(St.minGainTiles, 0.08)) { P.best = d; P.bestT = T.clock; }
    else if (T.clock - P.bestT > num(St.sec, 0.9)) { stats.stalls++; dropPend(s, "stall"); return; }
    walkTo(s, m); p.targetId = m.uid;
  }

  /* ---------- drag from the generator ---------- */
  function btn() { return document.getElementById("btn-attack"); }
  function onBtn(t) { var a = btn(); return !!(a && t && (t === a || (a.contains && a.contains(t)))); }
  function editing() { return !!((root.ABHudEdit && ABHudEdit.editing && ABHudEdit.editing()) || (document.body && document.body.classList.contains("hud-editing"))); }
  function inRect(r, x, y, pad) { return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad; }
  /* candidate in screen space: the drag direction vs each foe's on-screen direction from the hero; drag length (0..maxPx) vs foe distance (0..rangeTiles) */
  function pickByDrag(s, dx, dy) {
    var V = T.view, D = CFG.drag || {}; if (!V || !s || !s.player) return null;
    var len = Math.hypot(dx, dy); if (len < 1e-3) return null;
    var ang = Math.atan2(dy, dx), f = Math.min(1, len / num(D.maxPx, 120)), lim = num(D.rangeTiles, 8), p = s.player;
    var ms = (s.world && s.world.monsters) || [], best = null, bs = 1e9;
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i]; if (!ok(m)) continue;
      var wx = m.x - p.x, wy = m.y - p.y, d = Math.hypot(wx, wy); if (d > lim) continue;
      var sx = wx * V.ex.x + wy * V.ey.x, sy = wx * V.ex.y + wy * V.ey.y;
      var da = Math.abs(Math.atan2(Math.sin(Math.atan2(sy, sx) - ang), Math.cos(Math.atan2(sy, sx) - ang)));
      if (da > num(D.coneRad, 1.0)) continue;
      var sc = da + num(D.distWeight, 0.6) * Math.abs(d / lim - f);
      if (sc < bs) { bs = sc; best = m; }
    }
    return best;
  }
  function dragDown(e) {
    if (!on() || !(CFG.drag && CFG.drag.on !== false) || !onBtn(e.target) || editing()) return;
    var s = S(); if (blocked(s)) return;
    var b = btn(), r = b.getBoundingClientRect();
    T.drag = { pid: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, active: false, cand: null, cancel: false, rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom } };
    try { if (b.setPointerCapture) b.setPointerCapture(e.pointerId); } catch (err) {}
  }
  function dragMove(e) {
    var d = T.drag; if (!d || e.pointerId !== d.pid) return;
    d.x = e.clientX; d.y = e.clientY;
    var dx = d.x - d.x0, dy = d.y - d.y0, s = S();
    if (!d.active) {
      if (Math.hypot(dx, dy) < num(CFG.drag.deadPx, 18)) return;
      d.active = true; stats.drags++;
      /* the press already latched one normal generator swing; stop the hold so the hero does not keep swinging / chasing the nearest foe while aiming */
      try { if (root.ABActions) ABActions.fire("generator", false, "drag"); else if (s) s.input.attack = false; } catch (err) {}
      if (s && s.input) s.input.attackLatch = false;
      if (root.ABAutoMove && ABAutoMove.reset) ABAutoMove.reset();
    }
    d.cancel = inRect(d.rect, d.x, d.y, num(CFG.drag.cancelPadPx, 6));
    d.cand = d.cancel ? null : pickByDrag(s, dx, dy);
  }
  function dragUp(e) {
    var d = T.drag; if (!d || e.pointerId !== d.pid) return;
    T.drag = null;
    if (!d.active) return;                                             /* a plain tap: the button's own handlers did everything, as before */
    if (e.type === "pointercancel" || d.cancel) { stats.dragCancels++; return; }
    var s = S(); if (blocked(s)) return;
    var m = d.cand && alive(d.cand) ? d.cand : null;
    if (!m) { stats.dragNoTarget++; return; }
    setLock(m);
    if (T.pend) dropPend(s, "lock");
    try { if (root.ABActions) { ABActions.fire("generator", true, "drag"); ABActions.fire("generator", false, "drag"); } } catch (err) {}
    if (s && s.input) s.input.attackLatch = true;                      /* one generator press, whatever the press-latch setting */
  }
  /* tap on empty ground clears the lock */
  function worldDown(e) {
    if (!CFG.tapClear || CFG.tapClear.on === false || T.lock == null) return;
    var t = e.target; if (!t || t.tagName !== "CANVAS" || t.id !== "view") return;
    T.tap = { pid: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
  }
  function worldUp(e) {
    var q = T.tap; if (!q || e.pointerId !== q.pid) return; T.tap = null;
    if (performance.now() - q.t > num(CFG.tapClear.maxMs, 300) || Math.hypot(e.clientX - q.x, e.clientY - q.y) > num(CFG.tapClear.slopPx, 12)) return;
    setTimeout(function () { var s = S(), p = s && s.player; if (!p) return; var w = p.walkTo; if (w && w.monsterUid != null && !w._auto) return; clearLock("tap"); }, 0);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("pointerdown", dragDown, { capture: true });
    document.addEventListener("pointerdown", worldDown, { capture: true });
    window.addEventListener("pointermove", dragMove, { capture: true });
    window.addEventListener("pointerup", dragUp, { capture: true });
    window.addEventListener("pointercancel", dragUp, { capture: true });
    window.addEventListener("pointerup", worldUp, { capture: true });
  }

  /* ---------- drawing (index.html ground pass, under the sprites; g = world -> screen, s = tile px) ---------- */
  function ringAt(ctx, g, m, R, kind, t) {
    var V = T.view, P = g(m.x, m.y), Lk = CFG.look || {}, rr = (m.radius || 0.4) + num(R.padTiles, 0.18);
    ctx.save(); ctx.translate(P.x, P.y); ctx.transform(V.ex.x, V.ex.y, V.ey.x, V.ey.y, 0, 0);
    var w = num(R.widthTiles, 0.05), a = num(R.alpha, 0.9);
    if (kind === "aim") { var pu = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * num(Lk.aimRing && Lk.aimRing.pulseHz, 3)); a *= 0.75 + 0.25 * pu; rr *= 1 + 0.05 * pu; }
    ctx.globalAlpha = a;
    ctx.lineWidth = w * 3.2; ctx.strokeStyle = R.glow || "rgba(255,138,48,0.28)"; ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = w * 1.8; ctx.strokeStyle = (Lk.ring && Lk.ring.dark) || "rgba(40,18,6,0.55)"; ctx.beginPath(); ctx.arc(0, 0, rr + w * 0.4, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = w; ctx.strokeStyle = R.color || "#e8b454"; ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
    var n = num((Lk.ring || {}).notches, 4), sp = num((Lk.ring || {}).notchSpin, 0.6) * (kind === "aim" ? 2 : 1);
    ctx.fillStyle = R.color || "#e8b454";
    for (var i = 0; i < n; i++) {   /* small ember notches pointing in, slowly turning */
      var an = t * sp + i * Math.PI * 2 / n, c = Math.cos(an), s2 = Math.sin(an);
      ctx.beginPath(); ctx.moveTo(c * (rr + w * 1.6), s2 * (rr + w * 1.6)); ctx.lineTo(c * (rr - w * 2.6) - s2 * w * 1.3, s2 * (rr - w * 2.6) + c * w * 1.3); ctx.lineTo(c * (rr - w * 2.6) + s2 * w * 1.3, s2 * (rr - w * 2.6) - c * w * 1.3); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  function ground(ctx, g, s, st) {
    if (!on() || !st || !st.player || !st.world || typeof g !== "function") return;
    var p = st.player, H = g(p.x, p.y), X = g(p.x + 1, p.y), Y = g(p.x, p.y + 1);
    T.view = { hx: H.x, hy: H.y, ex: { x: X.x - H.x, y: X.y - H.y }, ey: { x: Y.x - H.x, y: Y.y - H.y }, w: st.view && st.view.w, canvas: ctx.canvas };
    var Lk = CFG.look || {}, t = T.clock, L = lockedFoe(st), d = T.drag, did = false;
    if (L && !(d && d.active && d.cand && d.cand.uid === L.uid)) { ringAt(ctx, g, L, Lk.ring || {}, "lock", t); did = true; }
    if (d && d.active) {
      var A = Lk.aim || {}, V = T.view, end = null;
      if (d.cand) { ringAt(ctx, g, d.cand, Object.assign({}, Lk.ring || {}, Lk.aimRing || {}), "aim", t); end = g(d.cand.x, d.cand.y); }
      else if (!d.cancel) {   /* no foe in that direction: the line follows the drag on the ground, length by drag length */
        var cw = d.canvas || ctx.canvas, rect = cw && cw.getBoundingClientRect ? cw.getBoundingClientRect() : null, k = rect && V.w ? V.w / rect.width : 1;
        var sx = (d.x - d.x0) * k, sy = (d.y - d.y0) * k, det = V.ex.x * V.ey.y - V.ey.x * V.ex.y;
        if (Math.abs(det) > 1e-6) {
          var wx = (sx * V.ey.y - sy * V.ey.x) / det, wy = (V.ex.x * sy - V.ex.y * sx) / det, wl = Math.hypot(wx, wy) || 1, f = Math.min(1, Math.hypot(d.x - d.x0, d.y - d.y0) / num(CFG.drag.maxPx, 120)) * num(CFG.drag.rangeTiles, 8);
          end = g(p.x + wx / wl * f, p.y + wy / wl * f);
        }
      }
      if (end) {
        var tl = Math.hypot(V.ex.x, V.ex.y) || 1;
        ctx.save(); ctx.lineCap = "round"; ctx.strokeStyle = d.cand ? (A.color || "rgba(255,214,140,0.45)") : ((Lk.cancel && Lk.cancel.color) || "rgba(200,190,170,0.35)");
        ctx.lineWidth = Math.max(1, num(A.widthTiles, 0.035) * tl); ctx.setLineDash([num(A.dashTiles, 0.22) * tl, num(A.gapTiles, 0.16) * tl]); ctx.lineDashOffset = -t * tl * 0.8;
        var gx = H.x, gy = H.y; ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(end.x, end.y); ctx.stroke(); ctx.restore();
      }
      did = true;
    }
    if (did) stats.draws++;
  }

  function attach(h) { if (h) for (var k in h) if (typeof h[k] === "function") host[k] = h[k]; }
  function boot(D) {
    var c = D && D.target; if (!c) return;
    for (var k in c) { if (k === "about" || /About$/.test(k)) continue; if (c[k] && typeof c[k] === "object" && !Array.isArray(c[k]) && CFG[k] && typeof CFG[k] === "object" && !Array.isArray(CFG[k])) CFG[k] = Object.assign({}, CFG[k], c[k]); else CFG[k] = c[k]; }
  }
  if (root.ASHBOUND_DATA) boot(root.ASHBOUND_DATA);
  else if (root.ASHBOUND_DATA_READY && root.ASHBOUND_DATA_READY.then) root.ASHBOUND_DATA_READY.then(function () { boot(root.ASHBOUND_DATA); }, function () {});
  root.ABTarget = { cfg: function () { return CFG; }, attach: attach, tick: tick, approach: approach, preCast: preCast, onCast: onCast, ground: ground,
    lockedFoe: lockedFoe, holdStickWalk: function () { return !!(T.pend && T.pend.holdStick && T.pend.walk); }, aimFoe: aimFoe, strongest: function (lim) { var s = S(), o = CFG.skill && CFG.skill.parting_cut; return s ? strongest(s, num(lim, 5), !!(o && o.currentLife)) : null; }, setLock: function (uid) { var s = S(); setLock(s && find(s, uid)); }, clearLock: clearLock, facesLock: facesLock, rangeOf: rangeOf, approachOf: approachOf,
    pickByDrag: function (dx, dy) { var m = pickByDrag(S(), dx, dy); return m ? m.uid : null; }, casting: function () { return T.casting; },
    state: function () { var d = T.drag; return { lock: T.lock, lockWhy: T.lockWhy || null, pend: T.pend ? { id: T.pend.id, uid: T.pend.uid, R: T.pend.R } : null, pendWhy: T.pendWhy || null,
      hold: T.hold ? { id: T.hold.id } : null, drag: d ? { active: d.active, cand: d.cand ? d.cand.uid : null, cancel: d.cancel } : null, view: T.view ? { hx: T.view.hx, hy: T.view.hy, ex: T.view.ex, ey: T.view.ey } : null }; },
    stats: function () { return JSON.parse(JSON.stringify(stats)); } };
})(typeof window !== "undefined" ? window : globalThis);
