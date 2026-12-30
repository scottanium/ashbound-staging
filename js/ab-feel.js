/* Ashbound v94b (TTPC-238): Diablo Immortal-style Smooth Phone ARPG Gameplay Feel + v72 core feel.
   Preserves all v72 ABFeel APIs (data/feel.json) and adds:
   1) 180ms Skill & Dash Input Buffering (no silently dropped phone taps during cast/swing lock or final 180ms of CD).
   2) Crisp Dash-Cancel out of attack/cast recovery frames.
   3) Smooth Multi-Angle Obstacle Corner-Sliding (walls, trees, rocks, ravine banks).
   4) Gentle Phone Target Assist (~35 deg forward cone, respects explicit lock & N-DummyAggro).
   5) Punchy Combat Juice (70ms white/amber hit-flash, directional recoil micro-jolt, crit/heavy micro-shake,
      and fanned-out upward-arc floating damage numbers with gold/ember crit scale-pop; respects LOW_FX & reduced motion). */
(function (root) {
  "use strict";
  var DEF = {
    attack: { swingMin: 0.08, swingMax: 0.18, swingApsRef: 0.28, skillSwing: 0.11, autoSwing: 0.12, windup: 0, recoveryMul: 1, strikeAnimRef: 0.18, strikeAnimRate: 22, pressLatch: true, strikeOverHit: true },
    hit: { stop: 0.07, stopCrit: 0.11, stopKill: 0.13, stopHurt: 0.055, hurtThreshold: 16, flashHit: 0.18, flashHurt: 0.18, flashFriendly: 0.14, shakeHit: 1.8, shakeCrit: 2.8, shakeHitCap: 3.6, shakeCritCap: 5.2, shakeHurtMul: 0.1, shakeHurtAddCap: 2.4, shakeCap: 4.5, impactRing: 0.16, impactRingCrit: 0.22, impactRadius: 0.55, impactRadiusCrit: 0.85, knock: 0, knockCrit: 0, knockBoss: 0 },
    movement: { runMul: 0.85, walkMul: 0.4, walkStick: 0.62, deadzone: 0.18, accel: 120, decel: 200, turnSnap: true, wallBleed: false, pathLos: true, slowMul: 0.72, channelMul: 0.5, runAnimSpeed: 3.05, idleSpeed: 0.25 },
    stamina: { maxBase: 200, perVitality: 6.25, drainPerSec: 16, regenWalk: 55, regenIdle: 90, resumeFrac: 0.28, bar: { width: 72, height: 8, gapAboveOrb: 6 } },
    bootMove: { common: 5, magic: 8, rare: 12, elite: 16, epic: 22, legendary: 28, fabled: 34, mythical: 40 },
    affix: { fleetBoots: 8, fleetRing: 5, ofThePath: 15, frwFloor: -20, frwCap: 80 }
  };

  var FEEL = {
    bufferSec: 0.18,
    coneDeg: 35,
    flashSec: 0.075,
    flashCritSec: 0.11,
    recoilSec: 0.095,
    recoilPx: 4.5,
    recoilCritPx: 7.5,
    shakeCritAdd: 2.2,
    shakeCritCap: 4.4,
    shakeHeavyAdd: 1.6,
    shakeHeavyCap: 3.4,
    floatMax: 18,
    fanLanes: [-1.0, 1.0, -0.52, 0.52, -1.42, 1.42],
    fanStepTiles: 0.58
  };

  var buf = { kind: null, skillId: null, expiresAt: 0, queuedAt: 0, flushing: false };
  var clock = 0;
  var fanSeq = new WeakMap();
  var fStats = {
    skillBuffered: 0, skillFired: 0, skillExpired: 0,
    dashBuffered: 0, dashFired: 0, dashExpired: 0,
    dashCancels: 0, cornerSlides: 0, targetAssists: 0,
    hitFlashes: 0, recoils: 0, critShakes: 0, floatsStaged: 0, critFloats: 0
  };

  function src() { return (root.ASHBOUND_DATA && root.ASHBOUND_DATA.feel) || {}; }
  function merge(base, over) {
    var o = {};
    for (var k in base) o[k] = base[k];
    if (over) for (var k2 in over) {
      if (over[k2] && typeof over[k2] === "object" && !Array.isArray(over[k2]) && typeof o[k2] === "object") o[k2] = merge(o[k2] || {}, over[k2]);
      else if (over[k2] != null) o[k2] = over[k2];
    }
    return o;
  }
  var cfgSrc = null, cfgOut = null;
  function cfg() { var s = src(); if (cfgOut && s === cfgSrc) return cfgOut; cfgSrc = s; return (cfgOut = merge(DEF, s)); }
  function attack() { return cfg().attack; }
  function hit() { return cfg().hit; }
  function move() { return cfg().movement; }
  function stamina() { return cfg().stamina; }
  function bootMove() { return cfg().bootMove; }
  function affix() { return cfg().affix; }

  var lowFxMQ = null;
  function lowFx() {
    var C = root.ASHBOUND_CONFIG;
    if (C && C.LOW_FX) return true;
    var st = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.settings;
    if (st && (st.gfx === "low" || st.particles === "low" || st.particles === "off" || st.reducedMotion)) return true;
    try {
      if (root.matchMedia) {
        if (!lowFxMQ) lowFxMQ = root.matchMedia("(prefers-reduced-motion: reduce)");
        if (lowFxMQ && lowFxMQ.matches) return true;
      }
    } catch (e) {}
    return false;
  }

  function swingTime(aps) {
    var a = attack();
    return Math.max(a.swingMin, Math.min(a.swingMax, a.swingApsRef / (aps || 1)));
  }
  function skillSwing(fcr) { var base = attack().skillSwing, f = fcr != null ? +fcr : ((root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.sheet && ASHBOUND.state.sheet.fcr) || 0); return f > 0 ? Math.max(0.04, base / (1 + Math.min(200, f) / 100)) : base; }
  function recoveryMul() { return attack().recoveryMul; }
  function pressLatch() { return attack().pressLatch !== false; }
  function strikeOverHit() { return attack().strikeOverHit !== false; }
  function attackPeriod(aps) { return (1 / (aps || 1)) * (recoveryMul() || 1); }
  function strikeFrame(swingT, swing) {
    var a = attack();
    var ref = a.strikeAnimRef, rate = a.strikeAnimRate;
    return Math.min(3, Math.floor((ref - (swingT || swing || 0)) * rate));
  }

  function hitStopFor(kind, crit) {
    var h = hit();
    if (kind === "kill") return h.stopKill;
    if (kind === "hurt") return h.stopHurt;
    return crit ? h.stopCrit : h.stop;
  }

  function itemRank(item) {
    if (!item) return "common";
    var r = item.tier || item.rarity || "common";
    if (r === "unique" || r === "set") r = item.tier || item.baseRarity || "epic";
    return r;
  }
  function bootPct(item) {
    if (!item || (item.slot !== "boots" && item.kind !== "boots")) return 0;
    var table = bootMove();
    var r = itemRank(item);
    var n = table[r];
    return n != null ? n : 0;
  }
  function bootImplicitAffix(item) {
    var n = bootPct(item);
    return n ? [{ name: "Built-in", mods: { moveSpeed: n } }] : [];
  }
  function affixMods(aff, slot) {
    if (!aff) return null;
    if (aff.damageSwap && aff.mods && Array.isArray(aff.mods[aff.damageSwap.currentKey])) return aff.mods; /* r387: converted damage line keeps its converted value */
    var bag = ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.prefixes) || []).concat((root.ASHBOUND_DATA && root.ASHBOUND_DATA.suffixes) || []);
    var def = null;
    for (var i = 0; i < bag.length; i++) if (bag[i] && bag[i].id === aff.id) { def = bag[i]; break; }
    def = def || aff;
    var m = (def.slotMods && slot && def.slotMods[slot]) || def.mods || aff.mods;
    if (aff.doubleSlot || (aff.doubleSlotMul > 0 && aff.doubleSlotMul !== 1)) {
      if (!(aff.honeMul > 0 && aff.honeMul !== 1)) return aff.mods || m;
      var dm = (aff.doubleSlotMul || 1) * (aff.honeMul || 1);
      if (root.ABAffix && ABAffix.scaleHeavyMods) return ABAffix.scaleHeavyMods(m, dm, aff.roll || 1);
      return aff.mods || m;
    }
    if (aff.roll > 0 && aff.roll !== 1 && m && !(aff.honeMul > 0 && aff.honeMul !== 1)) return root.ABPower && ABPower.scaleRolled ? ABPower.scaleRolled(m, aff.roll) : aff.mods;
    if (aff.honeMul > 0 && aff.honeMul !== 1 && m) { var hk = aff.honeMul * (aff.roll || 1), o = {}; for (var k in m) { var v = m[k]; o[k] = k === "skills" ? v : Array.isArray(v) ? v.map(function (x) { return Math.round(x * hk); }) : (typeof v === "number" ? Math.round(v * hk * 10) / 10 : v); } return o; }
    return m;
  }
  function hasteBuffFrw(player) {
    var pre = affix().frwBuffIdPrefixes || ["fx-haste-"], sum = 0;
    ((player && player.buffs) || []).forEach(function (b) {
      if (!b || !b.mods || !(b.mods.frw > 0) || !(b.remaining > 0)) return;
      if (pre.some(function (x) { return String(b.id || "").indexOf(x) === 0; })) sum += b.mods.frw;
    });
    return sum;
  }
  var lastFrw = { gear: 0, buff: 0, total: 0 };
  function frwClamp(v, player) {
    var a = affix();
    var lo = a.frwFloor, hi = a.frwCap;
    var buff = player && a.frwBuffCap != null ? hasteBuffFrw(player) : 0;
    var gearOnly = (Number(v) || 0) - buff; if (gearOnly < lo) gearOnly = lo; if (gearOnly > hi) gearOnly = hi;
    if (player) { lastFrw.gear = gearOnly; lastFrw.buff = buff; }
    if (buff > 0) {
      var gear = (Number(v) || 0) - buff;
      if (gear < lo) gear = lo;
      if (gear > hi) gear = hi;
      var tot = Math.min(a.frwBuffCap, gear + buff);
      if (player) lastFrw.total = Math.max(lo, tot);
      return Math.max(lo, tot);
    }
    if (player) lastFrw.total = Math.max(lo, Math.min(hi, Number(v) || 0));
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
  }
  function frwInfo() { return { gear: lastFrw.gear, buff: lastFrw.buff, total: lastFrw.total }; }
  function hasteGain(player, movePct) {
    var a = affix();
    var gear = lastFrw.gear, cur = hasteBuffFrw(player);
    var cap = a.frwBuffCap == null ? 1e9 : a.frwBuffCap;
    var before = cur > 0 ? Math.max(a.frwFloor, Math.min(cap, gear + cur)) : gear;
    var after = Math.max(a.frwFloor, Math.min(cap, gear + cur + (Number(movePct) || 0)));
    return Math.max(0, Math.round(after - before));
  }
  function stamMax(vit) {
    var s = stamina();
    return s.maxBase + (Number(vit) || 0) * s.perVitality;
  }
  function ensure(player, sheet) {
    if (!player) return player;
    var max = stamMax(sheet && sheet.vit);
    if (player.stamMax == null || player.stamMax !== max) {
      var prev = player.stamMax;
      if (player.stamina == null) player.stamina = max;
      else if (prev > 0) player.stamina = player.stamina * (max / prev);
      player.stamMax = max;
    }
    if (player.stamina > player.stamMax) player.stamina = player.stamMax;
    if (player.stamina < 0) player.stamina = 0;
    if (player.stamLock == null) player.stamLock = false;
    if (player.vx == null) player.vx = 0;
    if (player.vy == null) player.vy = 0;
    if (!player.gait) player.gait = "idle";
    return player;
  }
  function tickStamina(dt, player, sheet, world, running) {
    if (!player || dt <= 0) return player;
    ensure(player, sheet);
    var s = stamina();
    var town = world && world.kind === "town";
    if (town) {
      player.stamina = Math.min(player.stamMax, player.stamina + s.regenIdle * dt);
    } else if (running && !player.stamLock) {
      player.stamina = Math.max(0, player.stamina - s.drainPerSec * dt);
      if (player.stamina <= 0) { player.stamina = 0; player.stamLock = true; }
    } else if (player.gait === "walk" || player.moving) {
      player.stamina = Math.min(player.stamMax, player.stamina + s.regenWalk * dt);
    } else {
      player.stamina = Math.min(player.stamMax, player.stamina + s.regenIdle * dt);
    }
    if (player.stamLock && player.stamina >= player.stamMax * s.resumeFrac) player.stamLock = false;
    return player;
  }

  function topSpeed(moveSpeed, player) {
    var m = move();
    var e = (moveSpeed || 0) * m.runMul;
    if (player && player.slowT > 0) e *= m.slowMul;
    if (player && player.channel) e *= m.channelMul;
    if (player && typeof ABAnim !== "undefined" && ABAnim.commitMul) e *= ABAnim.commitMul(player);
    return e;
  }
  function speeds(state) {
    var sheet = state && state.sheet, player = state && state.player;
    var run = topSpeed(sheet && sheet.moveSpeed, player);
    var m = move();
    return { run: run, walk: run * m.walkMul, move: sheet && sheet.moveSpeed, runMul: m.runMul, walkMul: m.walkMul };
  }
  function approach(vx, vy, tx, ty, dt) {
    var gp = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.player;
    if (gp && typeof ABAnim !== "undefined" && ABAnim.rooted && ABAnim.rooted(gp)) return { vx: 0, vy: 0 };
    var m = move();
    var sp = Math.hypot(vx, vy), ts = Math.hypot(tx, ty);
    var rate = ts > sp ? m.accel : m.decel;
    if (m.turnSnap && ts > 1e-6) {
      var ns = sp < ts ? Math.min(ts, sp + m.accel * dt) : Math.max(ts, sp - m.decel * dt);
      return { vx: tx / ts * ns, vy: ty / ts * ns };
    }
    var dx = tx - vx, dy = ty - vy, d = Math.hypot(dx, dy);
    if (d <= rate * dt || d < 1e-6) return { vx: tx, vy: ty };
    return { vx: vx + dx / d * rate * dt, vy: vy + dy / d * rate * dt };
  }
  function gaitFromSpeed(ent, speed) {
    if (ent && ent.gait) return ent.gait;
    var m = move();
    var D = root.ASHBOUND_DATA, G = D && D.anim && D.anim.locomotion && D.anim.locomotion.gait, prev = ent && ent._gaitM;
    var idle = (m.idleSpeed || 0.25) * (G && prev && prev !== "idle" ? 1 - (G.idleHyst || 0) : 1);
    var run = (m.runAnimSpeed || 3.4) * (G && prev === "run" ? 1 - (G.runHyst || 0) : 1);
    var out = !(speed > idle) ? "idle" : speed > run ? "run" : "walk";
    if (G && ent && typeof ent === "object") ent._gaitM = out;
    return out;
  }

  /* ============================================================================
     1) SKILL & DASH INPUT BUFFERING (~180ms)
     ============================================================================ */
  function isDodgeActive() {
    var ds = root.ABCombat && root.ABCombat.dodgeState ? root.ABCombat.dodgeState() : null;
    return !!(ds && ds.active);
  }
  function dodgeCooldown() {
    var ds = root.ABCombat && root.ABCombat.dodgeState ? root.ABCombat.dodgeState() : null;
    return ds ? (ds.cd || 0) : 0;
  }
  function isCastLocked(st) {
    if (!st || !st.player) return false;
    var p = st.player;
    if ((p.swingT || 0) > 0.001) return true;
    if (root.ABAnim && ABAnim.rooted && ABAnim.rooted(p)) return true;
    if (isDodgeActive()) return true;
    if (root.ABSaltLeap && ABSaltLeap.active && ABSaltLeap.active()) return true;
    return false;
  }

  function queueInput(kind, skillId) {
    buf.kind = kind;
    buf.skillId = skillId || null;
    buf.queuedAt = clock;
    buf.expiresAt = clock + FEEL.bufferSec;
    if (kind === "skill") fStats.skillBuffered++;
    else if (kind === "dash") fStats.dashBuffered++;
  }

  function clearBuffer() {
    buf.kind = null;
    buf.skillId = null;
    buf.expiresAt = 0;
  }

  function tryBufferSkill(st, skillId) {
    if (buf.flushing || !st || !st.player || !skillId) return null;
    var p = st.player;
    var ranks = st.sheet && st.sheet.ranks;
    if (!ranks || !(ranks[skillId] > 0)) return null;
    var cd = (p.cooldowns && p.cooldowns[skillId]) || 0;
    var locked = isCastLocked(st);
    // Buffer if currently in cast/swing lock OR within 180ms of cooldown completing
    if (locked || (cd > 0 && cd <= FEEL.bufferSec)) {
      queueInput("skill", skillId);
      return { ok: true, buffered: true, skillId: skillId, windowMs: Math.round(FEEL.bufferSec * 1000) };
    }
    return null;
  }

  /* ============================================================================
     2) CRISP DASH-CANCEL OUT OF RECOVERY FRAMES
     ============================================================================ */
  function dashCancelRecovery(st) {
    if (!st || !st.player) return false;
    var p = st.player;
    var cancelled = false;
    if ((p.swingT || 0) > 0) {
      p.swingT = 0;
      cancelled = true;
    }
    if (p.channel) {
      p.channel = null;
      cancelled = true;
    }
    if (root.ABAnim) {
      if (ABAnim.commitCancel) { ABAnim.commitCancel(p); }
      if (ABAnim.recoverCancel && ABAnim.recoverCancel(p, "dodge")) cancelled = true;
      if (ABAnim.rooted && ABAnim.rooted(p) && ABAnim.rootCancel) {
        ABAnim.rootCancel(p);
        cancelled = true;
      }
      // If a deferred swing is past its windup or in recovery, cancel any leftover lock
      if (ABAnim.pending && ABAnim.pending() && ABAnim.cancel) {
        var pend = ABAnim.pending();
        var elapsed = (ABAnim.now ? ABAnim.now() : clock) - (pend.t0 || 0);
        if (elapsed >= 0.02) {
          ABAnim.cancel();
          cancelled = true;
        }
      }
    }
    if (cancelled) fStats.dashCancels++;
    return cancelled;
  }

  var origDodge = null;
  function tryDash(st) {
    st = st || (root.ASHBOUND && root.ASHBOUND.state);
    if (!st || !st.player || !root.ABCombat) return false;
    var cd = dodgeCooldown();
    var active = isDodgeActive();
    // If dash is off cooldown and not currently mid-roll, cancel recovery frames & dash immediately
    if (cd <= 0 && !active) {
      var didCancel = dashCancelRecovery(st);
      var fn = origDodge || root.ABCombat.dodge;
      var ok = fn ? fn.call(root.ABCombat) : false;
      if (ok) {
        if (buf.kind === "dash") clearBuffer();
        return true;
      }
      // If dodge was briefly denied while in play, buffer it for 180ms
      if (!didCancel && st.mode === "play") queueInput("dash", null);
      return false;
    }
    // If dash is finishing its roll or within 180ms of coming off cooldown, queue it!
    if (active || (cd > 0 && cd <= FEEL.bufferSec)) {
      queueInput("dash", null);
      return true;
    }
    return false;
  }

  function hookDodge() {
    if (!root.ABCombat || !root.ABCombat.dodge || root.ABCombat.__feelWrapped) return;
    origDodge = root.ABCombat.dodge;
    root.ABCombat.dodge = function () {
      return tryDash(root.ASHBOUND && root.ASHBOUND.state);
    };
    root.ABCombat.__feelWrapped = true;
  }

  /* ============================================================================
     3) SMOOTH OBSTACLE CORNER-SLIDING
     ============================================================================ */
  function reachVec(world, px, py, dx, dy, r, blockedFn) {
    if (!blockedFn(world, px + dx, py + dy, r)) return { x: px + dx, y: py + dy };
    var lo = 0, hi = 1;
    for (var i = 0; i < 8; i++) {
      var mid = (lo + hi) * 0.5;
      if (!blockedFn(world, px + dx * mid, py + dy * mid, r)) lo = mid;
      else hi = mid;
    }
    return { x: px + dx * lo, y: py + dy * lo };
  }

  function slideStep(world, ent, dx, dy, blockedFn, baseSlideFn) {
    if (!ent || !world) return ent;
    var L = Math.hypot(dx, dy);
    if (L < 1e-7) return ent;
    var x0 = ent.x, y0 = ent.y;
    var r = ent.radius || 0.32;

    // Fast path: unblocked direct move
    if (blockedFn && !blockedFn(world, x0 + dx, y0 + dy, r)) {
      ent.x = x0 + dx;
      ent.y = y0 + dy;
      return ent;
    }

    // Run standard slide first
    if (baseSlideFn) {
      baseSlideFn(world, ent, dx, dy);
    } else if (blockedFn) {
      if (!blockedFn(world, x0 + dx, y0, r)) ent.x = x0 + dx;
      if (!blockedFn(world, ent.x, y0 + dy, r)) ent.y = y0 + dy;
    }

    if (!blockedFn) return ent;
    var moved = Math.hypot(ent.x - x0, ent.y - y0);
    // If we made good progress along the intended move, we're smooth already
    if (moved >= L * 0.42) return ent;

    // Multi-angle tangent probe + corner-nudge to eliminate 1px corner snags
    var baseAng = Math.atan2(dy, dx);
    var bestX = ent.x, bestY = ent.y, bestScore = moved * 0.85;
    var angles = [0.38, -0.38, 0.78, -0.78, 1.15, -1.15, 1.42, -1.42]; // ~22, 45, 66, 81 deg
    for (var i = 0; i < angles.length; i++) {
      var a = baseAng + angles[i];
      var tx = Math.cos(a) * L, ty = Math.sin(a) * L;
      var p = reachVec(world, x0, y0, tx, ty, r, blockedFn);
      var d = Math.hypot(p.x - x0, p.y - y0);
      if (d > 1e-4) {
        // Favor forward alignment + total slide distance
        var dot = ((p.x - x0) * dx + (p.y - y0) * dy) / (L * d);
        var sc = d * (0.55 + 0.45 * Math.max(0, dot));
        if (sc > bestScore) { bestScore = sc; bestX = p.x; bestY = p.y; }
      }
    }

    // If still snagged right on a sharp tile/ravine corner, test a gentle perpendicular nudge
    if (bestScore < L * 0.25) {
      var nx = -dy / L, ny = dx / L;
      var nudges = [0.07, -0.07, 0.14, -0.14];
      for (var j = 0; j < nudges.length; j++) {
        var sx = x0 + nx * nudges[j], sy = y0 + ny * nudges[j];
        if (blockedFn(world, sx, sy, r)) continue;
        var p2 = reachVec(world, sx, sy, dx, dy, r, blockedFn);
        var prog = ((p2.x - x0) * dx + (p2.y - y0) * dy) / L;
        if (prog > bestScore) {
          bestScore = prog;
          bestX = p2.x;
          bestY = p2.y;
        }
      }
    }

    if (Math.hypot(bestX - x0, bestY - y0) > moved + 1e-4) {
      ent.x = bestX;
      ent.y = bestY;
      fStats.cornerSlides++;
    }
    return ent;
  }

  /* ============================================================================
     4) GENTLE PHONE TARGET ASSIST (~35 deg forward cone, respects lock & N-DummyAggro)
     ============================================================================ */
  function wrapPi(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function targetAssist(st, skill, losFn) {
    if (!st || !st.world || !st.player || !skill) return false;
    var b = skill.behavior;
    if (b !== "melee" && b !== "dash" && b !== "projectile" && b !== "cone" && b !== "line") return false;

    // Never override an explicit drag/tap-locked target
    if (root.ABTarget && root.ABTarget.lockedFoe && root.ABTarget.lockedFoe(st)) return false;

    var p = st.player;
    var inp = st.input || {};
    var aimAng = p.facing || 0;
    var stickMag = Math.hypot(inp.x || 0, inp.y || 0);
    if (stickMag > (move().deadzone || 0.18) && root.ASHBOUND && ASHBOUND.isoDv) {
      var dv = ASHBOUND.isoDv(inp.x, inp.y);
      if (Math.hypot(dv.x, dv.y) > 1e-4) aimAng = Math.atan2(dv.y, dv.x);
    }

    var range = (skill.params && (skill.params.range || skill.params.distance)) ||
      (st.sheet && st.sheet.weapon && st.sheet.weapon.ranged ? st.sheet.weapon.range : 5.5) || 5.5;
    var coneRad = (FEEL.coneDeg * Math.PI) / 180;
    var monsters = st.world.monsters || [];
    var best = null, bestScore = 1e9;

    for (var i = 0; i < monsters.length; i++) {
      var m = monsters[i];
      if (!m || m.dead || m.friendly || (m.hp != null && m.hp <= 0)) continue;
      var dx = m.x - p.x, dy = m.y - p.y;
      var dist = Math.hypot(dx, dy);
      if (dist > range + (m.radius || 0.35) || dist < 0.05) continue;
      var ang = Math.atan2(dy, dx);
      var diff = Math.abs(wrapPi(ang - aimAng));
      if (diff > coneRad) continue;
      // Respect N-DummyAggro: don't snap to an unengaged Training Dummy unless aimed almost dead-on (<14 deg)
      if (m.dummy) {
        var engaged = !!(m._playerEngaged || m._engaged || (m.maxHp && m.hp < m.maxHp) || p.targetId === m.uid);
        if (!engaged && diff > (14 * Math.PI) / 180) continue;
      }
      if (losFn && !losFn(st.world, p, m)) continue;
      // Weighted score: prioritize angular alignment inside cone, then closeness
      var sc = diff * 2.4 + (dist / Math.max(1, range));
      if (sc < bestScore) { bestScore = sc; best = m; }
    }

    if (best) {
      p.facing = Math.atan2(best.y - p.y, best.x - p.x);
      p.targetId = best.uid;
      fStats.targetAssists++;
      return true;
    }
    return false;
  }

  /* ============================================================================
     5) PUNCHY COMBAT JUICE (Hit-Flash, Recoil Micro-Jolt, Crit Micro-Shake, Fanned Floats)
     ============================================================================ */
  function onStruck(ev) {
    if (!ev || !ev.target || ev.kind === "dot") return;
    var t = ev.target;
    if (t.dead || t.friendly) return;
    var crit = !!ev.crit;
    var dur = crit ? FEEL.flashCritSec : FEEL.flashSec;
    t._feelFlashT = dur;
    t._feelFlashMax = dur;
    t._feelFlashCrit = crit;
    fStats.hitFlashes++;

    // Subtle directional recoil micro-jolt (gated off when LOW_FX or reduced motion is active)
    if (!lowFx()) {
      var st = ev.state || (root.ASHBOUND && root.ASHBOUND.state);
      var srcEnt = ev.attacker || (st && st.player);
      var rx = 1, ry = 0;
      if (srcEnt && (t.x !== srcEnt.x || t.y !== srcEnt.y)) {
        var ddx = t.x - srcEnt.x, ddy = t.y - srcEnt.y;
        // Convert world direction to isometric screen direction
        var sx = ddx - ddy, sy = (ddx + ddy) * 0.55;
        var sl = Math.hypot(sx, sy) || 1;
        rx = sx / sl; ry = sy / sl;
      }
      var mag = (crit ? FEEL.recoilCritPx : FEEL.recoilPx) * (t.boss ? 0.4 : 1.0);
      t._feelRecoilX = rx * mag;
      t._feelRecoilY = ry * mag;
      t._feelRecoilT = FEEL.recoilSec;
      t._feelRecoilMax = FEEL.recoilSec;
      fStats.recoils++;
    }
  }

  function onHit(ev) {
    if (!ev || !ev.state || !ev.target) return;
    var st = ev.state;
    if (lowFx() || (st.settings && st.settings.shake === false)) return;
    var crit = !!ev.crit;
    var heavy = !!(ev.target.maxHp && (ev.amount || 0) >= ev.target.maxHp * 0.2);
    if (crit) {
      st.shake = Math.min(FEEL.shakeCritCap, (st.shake || 0) + FEEL.shakeCritAdd);
      fStats.critShakes++;
    } else if (heavy) {
      st.shake = Math.min(FEEL.shakeHeavyCap, (st.shake || 0) + FEEL.shakeHeavyAdd);
      fStats.critShakes++;
    }
  }

  function recoilOffset(ent, tilePx) {
    if (!ent || !(ent._feelRecoilT > 0) || lowFx()) return null;
    var frac = Math.max(0, Math.min(1, ent._feelRecoilT / (ent._feelRecoilMax || FEEL.recoilSec)));
    var ease = frac * frac;
    var sc = Math.max(0.75, Math.min(1.35, (tilePx || 44) / 44));
    return { x: (ent._feelRecoilX || 0) * ease * sc, y: (ent._feelRecoilY || 0) * ease * sc };
  }

  function drawHitFlash(ctx, ent, tilePx, scale) {
    if (!ctx || !ent || ent.dead || !(ent._feelFlashT > 0)) return;
    var frac = Math.max(0, Math.min(1, ent._feelFlashT / (ent._feelFlashMax || FEEL.flashSec)));
    var r = (tilePx || 44) * (scale || 1);
    var rx = Math.max(10, r * 0.34);
    var ry = Math.max(14, r * 0.48);
    var cy = -r * 0.44;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    var g = ctx.createRadialGradient(0, cy, rx * 0.1, 0, cy, ry * 1.05);
    if (ent._feelFlashCrit) {
      g.addColorStop(0, "rgba(255, 250, 210, " + (0.78 * frac).toFixed(3) + ")");
      g.addColorStop(0.55, "rgba(255, 198, 92, " + (0.45 * frac).toFixed(3) + ")");
      g.addColorStop(1, "rgba(255, 140, 40, 0)");
    } else {
      g.addColorStop(0, "rgba(255, 248, 236, " + (0.68 * frac).toFixed(3) + ")");
      g.addColorStop(0.6, "rgba(255, 214, 154, " + (0.32 * frac).toFixed(3) + ")");
      g.addColorStop(1, "rgba(255, 180, 110, 0)");
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, cy, rx * 1.1, ry * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /* ---------- Fanned-out Upward-Arc Floating Damage Numbers ---------- */
  function stageFloat(st, target, text) {
    if (!st || !st.floats || !st.floats.length || !target || !text) return;
    var f = st.floats[st.floats.length - 1];
    if (!f || f._feelStaged) return;
    var hero = target === st.player;
    var seq = (fanSeq.get(target) || 0);
    fanSeq.set(target, (seq + 1) % FEEL.fanLanes.length);
    var lane = hero ? 0 : FEEL.fanLanes[seq];
    var jitter = hero ? 0 : ((seq % 2 === 0 ? 1 : -1) * 0.06);

    f._feelStaged = true;
    f._feelHero = hero;
    f._feelLane = lane;
    f._feelFanX = (lane + jitter) * FEEL.fanStepTiles; // screen-horizontal fan offset in tiles
    f._feelArc = lowFx() ? 0.16 : (f.big ? 0.52 : 0.34);
    f._feelRise = hero ? 0.65 : (f.big ? 1.15 : 0.92);
    f._feelBaseX = target.x;
    f._feelBaseY = target.y - (hero ? 1.85 : Math.max(1.35, (target.radius || 0.4) + 1.25));
    if (f.big) {
      f.color = "#ffe45e";
      f.max = f.t = Math.max(f.max || 0.9, 0.95);
      fStats.critFloats++;
    } else {
      f.max = f.t = Math.max(f.max || 0.72, 0.72);
    }
    fStats.floatsStaged++;

    while (st.floats.length > FEEL.floatMax) st.floats.shift();
  }

  function floatPos(b) {
    if (!b || !b._feelStaged) return null;
    return {
      x: b._feelBaseX != null ? b._feelBaseX : b.x,
      y: b._feelBaseY != null ? b._feelBaseY : b.y
    };
  }

  function drawFloat(ctx, b, tilePx, x, y) {
    if (!ctx || !b || !b._feelStaged) return false;
    if (root.ABHitFx && ABHitFx.floatSkip && ABHitFx.floatSkip()) return true;
    var age = Math.max(0, Math.min(1, 1 - (b.t || 0) / Math.max(0.01, b.max || 1)));
    var mode = (root.ABHitFx && ABHitFx.numMode) ? ABHitFx.numMode() : "small";
    var modeMul = mode === "full" ? 1.0 : (b.big ? 0.84 : 0.68);
    if (b._feelHero) modeMul *= 0.82;

    var basePx = Math.max(19, (tilePx || 44) * 0.48) * (b.big ? 1.38 : 1.0) * modeMul;
    // Punchy scale-pop on critical strikes (gated softer in LOW_FX)
    var popDur = b.big ? 0.16 : 0.10;
    var popPeak = lowFx() ? (b.big ? 1.18 : 1.06) : (b.big ? 1.58 : 1.22);
    var settle = b.big ? 1.14 : 1.0;
    var sc = age < popDur ? (popPeak - (popPeak - settle) * (age / popDur)) : settle;
    var px = Math.round(basePx * sc);

    var alpha = age <= 0.55 ? 1 : Math.max(0, 1 - (age - 0.55) / 0.45);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '800 ' + px + 'px "Iowan Old Style", Palatino, Georgia, serif';
    ctx.textAlign = "center";
    ctx.lineJoin = "round";

    // Screen-space horizontal fan-out + gentle parabolic upward arc (zero overlap on rapid multi-hits)
    var fanEase = 0.55 + 0.45 * (1 - Math.pow(1 - Math.min(1, age * 1.5), 2));
    var lane = b._feelLane || 0;
    var fanPx = lane * Math.max(44, (tilePx || 44) * 1.15) * fanEase;
    var risePx = ((b._feelRise || 0.95) * age + (b._feelArc || 0.36) * Math.sin(age * Math.PI)) * (tilePx || 44);
    var staggerY = (lane < 0 ? 12 : -8) * Math.min(1.4, Math.abs(lane));
    var fx = x + fanPx;
    var fy = y - risePx + staggerY;

    // Clamp cleanly inside screen bounds
    var w = ctx.measureText(b.text).width;
    var W = root.innerWidth || (ctx.canvas ? ctx.canvas.width / (root.devicePixelRatio || 1) : 874);
    var cx = Math.max(8 + w / 2, Math.min(W - 8 - w / 2, fx));
    var cy = Math.max(px + 6, fy);

    if (b.big && !lowFx()) {
      ctx.shadowColor = "rgba(255, 136, 24, 0.72)";
      ctx.shadowBlur = 8;
    }
    ctx.lineWidth = b.big ? 5.2 : 3.6;
    ctx.strokeStyle = b.big ? "rgba(42, 14, 4, 0.94)" : "rgba(0, 0, 0, 0.88)";
    ctx.strokeText(b.text, cx, cy);
    ctx.fillStyle = b.color || "#f6f0e4";
    ctx.fillText(b.text, cx, cy);
    ctx.restore();
    return true;
  }

  /* ============================================================================
     FRAME TICK: flush 180ms buffer on first open frame + decay hit-flash & recoil
     ============================================================================ */
  function tick(st, dt, castFn) {
    if (!dt || dt <= 0) return;
    clock += dt;
    hookDodge();
    if (!st || !st.world) return;

    // 1. Decay hit-flash & directional recoil on monsters
    var ms = st.world.monsters || [];
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i];
      if (!m) continue;
      if (m._feelFlashT > 0) m._feelFlashT = Math.max(0, m._feelFlashT - dt);
      if (m._feelRecoilT > 0) m._feelRecoilT = Math.max(0, m._feelRecoilT - dt);
    }

    // 2. Process 180ms input buffer
    if (!buf.kind) return;
    if (clock > buf.expiresAt) {
      if (buf.kind === "skill") fStats.skillExpired++;
      else if (buf.kind === "dash") fStats.dashExpired++;
      clearBuffer();
      return;
    }
    if (st.mode !== "play" || (st.ui && (st.ui.panel || st.ui.talk)) || !st.player || st.player.hp <= 0) {
      clearBuffer();
      return;
    }

    if (buf.kind === "dash") {
      if (dodgeCooldown() <= 0 && !isDodgeActive()) {
        clearBuffer();
        dashCancelRecovery(st);
        var fn = origDodge || (root.ABCombat && root.ABCombat.dodge);
        if (fn && fn.call(root.ABCombat)) fStats.dashFired++;
      }
      return;
    }

    if (buf.kind === "skill" && buf.skillId && castFn) {
      var cd = (st.player.cooldowns && st.player.cooldowns[buf.skillId]) || 0;
      if (!isCastLocked(st) && cd <= 0) {
        var sid = buf.skillId;
        clearBuffer();
        buf.flushing = true;
        try {
          var res = castFn(st, sid);
          if (res && res.ok) fStats.skillFired++;
        } finally {
          buf.flushing = false;
        }
      }
    }
  }

  function bufferState() {
    return {
      kind: buf.kind,
      skillId: buf.skillId,
      remainingMs: buf.kind ? Math.max(0, Math.round((buf.expiresAt - clock) * 1000)) : 0,
      windowMs: Math.round(FEEL.bufferSec * 1000)
    };
  }
  function stats() {
    var out = {};
    for (var k in fStats) out[k] = fStats[k];
    return out;
  }
  function resetStats() {
    for (var k in fStats) fStats[k] = 0;
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hookDodge);
    else setTimeout(hookDodge, 0);
  }

  root.ABFeel = {
    cfg: cfg, attack: attack, hit: hit, move: move, stamina: stamina, bootMove: bootMove, affix: affix,
    swingTime: swingTime, skillSwing: skillSwing, recoveryMul: recoveryMul, pressLatch: pressLatch, strikeOverHit: strikeOverHit, attackPeriod: attackPeriod, strikeFrame: strikeFrame, hitStopFor: hitStopFor,
    itemRank: itemRank, bootPct: bootPct, bootImplicitAffix: bootImplicitAffix, affixMods: affixMods, frwClamp: frwClamp, frwInfo: frwInfo, hasteGain: hasteGain,
    stamMax: stamMax, ensure: ensure, tickStamina: tickStamina,
    topSpeed: topSpeed, speeds: speeds, approach: approach, gaitFromSpeed: gaitFromSpeed,
    /* v94b TTPC-238 smooth phone ARPG gameplay feel */
    lowFx: lowFx,
    tryBufferSkill: tryBufferSkill,
    tryDash: tryDash,
    dashCancelRecovery: dashCancelRecovery,
    clearBuffer: clearBuffer,
    bufferState: bufferState,
    slideStep: slideStep,
    targetAssist: targetAssist,
    onStruck: onStruck,
    onHit: onHit,
    recoilOffset: recoilOffset,
    drawHitFlash: drawHitFlash,
    stageFloat: stageFloat,
    floatPos: floatPos,
    drawFloat: drawFloat,
    tick: tick,
    stats: stats,
    resetStats: resetStats,
    FEEL: FEEL
  };
})(typeof window !== "undefined" ? window : self);
