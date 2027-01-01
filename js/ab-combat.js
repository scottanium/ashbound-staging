/* Ashbound v88x: combat depth, first slice (Scott Nov 30 t767u/t768u: the game feels too simple,
   "just walking and spamming abilities mindlessly"). Numbers live in data/combat.json.
   1) heavy: telegraphed heavy attacks. A bruiser / caster / charger winds up and paints a ground marker
      (circle / cone / line). When the windup ends the heavy lands only if you are still in the marker.
      Markers are entries in state.telegraphs (type circle | cone | line), so the engine resolves the hit
      (block, damage reduction, i-frames) and draws circle / cone itself; this file draws the dark backing outline,
      the growing fill for cone / line, the line arrow and the exploder pulse, on the ground plane after the engine's own draw.
   2) dodge: a Dodge button (position in data/combat.json dodge.button) that rolls in the joystick
      direction with brief i-frames (player.iframes, the engine's own i-frame field).
   3) roles: kiter / caster / charger / exploder assigned per monster id in data/combat.json roles.assign.
   Hooks: wraps ABAI.tick (monster AI); index.html calls ABCombat.drawGround after its telegraph layer
   (inside the ground transform) and asks ABCombat.replacesEmber before the instant ash-moth burst.
   Nothing here is saved. */
(function (root) {
  "use strict";
  var TAU = Math.PI * 2;
  var stats = { heavies: 0, heavyHits: 0, heavyMiss: 0, dodges: 0, dodgeDenied: 0, explosions: 0, roles: {}, frames: 0 };
  var lastWorld = null, lastGap = -99, clock = 0;
  var dodge = { active: false, t: 0, dx: 0, dy: 0, cd: 0, moved: 0 };
  var btn = null, btnCdEl = null, btnState = "", btnAnchor = "";

  function data() { return (root.ASHBOUND_DATA && root.ASHBOUND_DATA.combat) || null; }
  function on() { var d = data(); return !!(d && d.enabled !== false); }
  function sect(name) { var d = data(); var s = d && d[name]; return s && s.enabled !== false ? s : null; }
  function state() { return root.ASHBOUND && root.ASHBOUND.state; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function lerpLevel(level, early, full, earlyVal, fullVal) {
    if (level <= early) return earlyVal;
    if (level >= full) return fullVal;
    return earlyVal + (fullVal - earlyVal) * (level - early) / Math.max(1, full - early);
  }
  function isTown(w) {
    if (!w) return true;
    if (w.kind !== "town") return false;
    var ex = ((data() || {}).dodge || {}).townExceptions || [];
    return ex.indexOf(w.id) < 0;
  }

  /* ======================= 1) telegraphed heavy attacks ======================= */
  function heavyShapeFor(m) {
    var H = sect("heavy"); if (!H) return null;
    if (m.boss || m.dummy || m.friendly) return null;
    /* v94d N-RiftTelegraphSpamToneDown: heavies only for champions / elites (never normal trash) */
    var w = state() && state().world, ranks = (w && w.kind === "rift" && H.riftRanks) ? H.riftRanks : H.ranks;
    if (ranks && ranks.indexOf(m.mini ? "elite" : (m.rank || "normal")) < 0) return null;
    var s = (H.monsters || {})[m.defId];
    return s || null;
  }
  function activeMarkers(st) {
    var n = 0, list = st.telegraphs || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].cd) n++;
    return n;
  }
  function isRiftWorld(st) {
    var w = st && st.world;
    return !!(w && (w.kind === "rift" || w.riftRun));
  }
  function heavyDamage(st, m, shape) {
    var H = sect("heavy"), life = Math.max(1, (st.sheet && st.sheet.life) || st.player.hp || 1);
    var rs = isRiftWorld(st) && H.riftScale && H.riftScale.enabled !== false ? H.riftScale : null;
    if (rs) {
      var avg = ((m.dmgMin || 0) + (m.dmgMax || 0)) / 2;
      var mul = (rs.mul || {})[shape] || 0.42;
      var flr = life * ((rs.floorPctLife || {})[shape] || 0.15);
      return Math.max(flr, avg * mul);
    }
    var pct = (H.damagePctLife || {})[shape] || 0.12;
    var lvl = st.player.level || 1;
    pct *= lerpLevel(lvl, H.earlyLevel || 5, H.fullLevel || 25, H.earlyDamageMul || 0.6, 1);
    pct *= (H.rankMul || {})[m.rank] || 1;
    return life * pct;
  }
  function los(w, a, b) {
    try { if (root.ABMove && ABMove.los) return ABMove.los(w, a, b); } catch (e) {}
    return true;
  }
  function startHeavy(st, m, shape) {
    var H = sect("heavy"), p = st.player, S = (H.shapes || {})[shape] || {};
    var ang = Math.atan2(p.y - m.y, p.x - m.x);
    var wind = (H.windup || 1) * lerpLevel(p.level || 1, H.earlyLevel || 5, H.fullLevel || 25, H.windupEarlyMul || 1.25, 1);
    if (H.windupFloor > 0 && wind < H.windupFloor) wind = H.windupFloor; /* v94d: never below the fair floor */
    var tg = { cd: true, heavy: true, type: shape, t: wind, max: wind, angle: ang, src: m,
      damage: { phys: heavyDamage(st, m, shape) }, source: "monster", look: H.look || {} };
    if (shape === "circle") { tg.x = p.x; tg.y = p.y; tg.radius = S.radius || 1.6; }
    else if (shape === "cone") { tg.x = m.x; tg.y = m.y; tg.range = S.range || 5.2; tg.cone = (S.angleDeg || 46) * Math.PI / 180; }
    else { tg.x = m.x; tg.y = m.y; tg.len = S.len || 6.4; tg.width = S.width || 1.15; }
    tg.name = ((H.names || {})[shape]) || (shape === "cone" ? "Heavy Sweep" : shape === "line" ? "Charge" : "Heavy Slam");
    st.telegraphs.push(tg);
    m._cdHeavy = tg; m.facing = ang;
    /* hold: the engine skips a monster that carries a telegraph; "hold" is not drawn or resolved by it */
    m.telegraph = { type: "hold", t: 1e9, max: 1e9, cdHold: true };
    m.leapArmed = 0;
    m.path = null;
    stats.heavies++;
    lastGap = clock;
  }
  function endHold(m, H) {
    if (m.telegraph && m.telegraph.cdHold) m.telegraph = null;
    m._cdHeavy = null;
    m._cdRecover = (H && H.recover) || 0.5;
    if (m._cdRecover > 0) holdMonster(m);
    m.attackCd = Math.max(m.attackCd || 0, 0.6);
  }
  function holdMonster(m) {
    if (!m.telegraph) m.telegraph = { type: "hold", t: 1e9, max: 1e9, cdHold: true };
  }
  function releaseMonster(m) {
    if (m.telegraph && m.telegraph.cdHold) m.telegraph = null;
  }
  /* v94d: at most maxConcurrent non-boss heavy markers at once; maxConcurrentWithBoss while a boss / guardian is alive */
  function heavyCap(st, H) {
    var cap = H.maxConcurrent || 1, ms = (st.world && st.world.monsters) || [];
    if (H.maxConcurrentWithBoss) for (var i = 0; i < ms.length; i++) if (ms[i] && ms[i].boss && !ms[i].dead) return Math.max(cap, H.maxConcurrentWithBoss);
    return cap;
  }
  function heavyTick(st, dt, freeze) {
    var H = sect("heavy"); if (!H) return;
    var w = st.world, p = st.player;
    if (!w || !p || isTown(w)) return;
    if (w !== lastWorld) { lastWorld = w; lastGap = clock - 99; }
    var ms = w.monsters || [];
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i];
      if (m.dead) {
        if (m._cdHeavy) { var k = st.telegraphs.indexOf(m._cdHeavy); if (k >= 0 && !m._cdHeavy.explode) st.telegraphs.splice(k, 1); m._cdHeavy = null; }
        if (m.telegraph && m.telegraph.cdHold) m.telegraph = null;
        continue;
      }
      var shape = heavyShapeFor(m);
      if (!shape) continue;
      if (m._cdHeavy) {
        var tg = m._cdHeavy;
        var live = (st.telegraphs || []).indexOf(tg) >= 0;
        if (live) {
          /* cone / line follow the monster if it is shoved; the aim stays locked */
          if (tg.type !== "circle") { tg.x = m.x; tg.y = m.y; }
          m.facing = tg.angle;
          holdMonster(m);
        } else {
          /* resolved by the engine this frame */
          endHold(m, H);
          if (tg.type === "line") startDash(m, tg);
        }
        continue;
      }
      if (m._cdRecover > 0) {
        m._cdRecover -= dt;
        if (m._cdRecover > 0) { holdMonster(m); continue; }
        releaseMonster(m);
      }
      if (freeze || m.telegraph || m.state !== "chase" || m._active === false || m.leapArmed) continue;
      if (m._cdNext == null) { var fd = H.firstDelay || [2, 4]; m._cdNext = clock + rnd(fd[0], fd[1]); continue; }
      if (clock < m._cdNext) continue;
      var S = (H.shapes || {})[shape] || {};
      var d = dist(m, p);
      if (d < (S.triggerMin || 0) || d > (S.triggerMax || 3)) continue;
      if (activeMarkers(st) >= heavyCap(st, H)) continue;
      if (clock - lastGap < (H.globalGap || 1)) continue;
      if (!los(w, m, p)) continue;
      startHeavy(st, m, shape);
      var cd = H.cooldown || [7, 10];
      m._cdNext = clock + rnd(cd[0], cd[1]);
    }
  }

  /* ======================= 3) enemy roles ======================= */
  function roleOf(m) {
    var R = sect("roles"); if (!R || !m) return null;
    if (m.boss || m.dummy) return null;
    return (R.assign || {})[m.defId] || null;
  }
  function wallBlocked(w, x, y, r) {
    try { if (root.ABCollide && ABCollide.blocked) return !!ABCollide.blocked(w, x, y, r); } catch (e) {}
    return false;
  }
  function moveEnt(w, m, dx, dy) {
    if (root.ABMove && ABMove.slide) ABMove.slide(w, m, dx, dy);
    else { m.x += dx; m.y += dy; }
  }
  function startDash(m, tg) {
    var R = sect("roles"); if (!R) return;
    if (roleOf(m) !== "charger") return;
    var C = ((sect("roles") || {}).charger) || {};
    m._cdDash = { angle: tg.angle, left: (tg.len || 6) + (C.dashPast || 0) };
    m.leapCd = Math.max(m.leapCd || 0, 3.5);
    m.leapArmed = 0;
    holdMonster(m);
  }
  function dashTick(st, m, dt) {
    var R = sect("roles"), C = (R && R.charger) || {};
    var D = m._cdDash, w = st.world;
    var step = Math.min(D.left, (C.dashSpeed || 13) * dt);
    var x0 = m.x, y0 = m.y;
    moveEnt(w, m, Math.cos(D.angle) * step, Math.sin(D.angle) * step);
    var got = Math.hypot(m.x - x0, m.y - y0);
    D.left -= step;
    m.facing = D.angle;
    /* body separation (abSeparate) pushes a monster back out of the player, so a dash that runs into you
       stalls. Keep the dash going through you: carry it along the line unless a wall stopped it. */
    var p = st.player;
    if (got < step * 0.3 && p && dist(m, p) < (m.radius || 0.3) + (p.radius || 0.34) + 0.3) {
      var nx = x0 + Math.cos(D.angle) * step, ny = y0 + Math.sin(D.angle) * step;
      if (!wallBlocked(w, nx, ny, m.radius || 0.3)) { m.x = nx; m.y = ny; got = step; }
    }
    if (D.left <= 0.01 || got < step * 0.3) { m._cdDash = null; releaseMonster(m); m.attackCd = Math.max(m.attackCd || 0, 0.5); }
  }
  /* charger too close to charge: step back until there is room for a readable line */
  function chargerBackOff(st, m, dt, C, H) {
    var p = st.player, S = ((H || {}).shapes || {}).line || {};
    var d = dist(m, p);
    var want = C.backOffDist || 3.4;
    if (m._cdBack == null) {
      if (d >= (S.triggerMin || 2.6)) return false;
      if (m._cdNext != null && clock < m._cdNext) return false;
      m._cdBack = 0;
    }
    m._cdBack += dt;
    if (d >= want || m._cdBack > (C.backOffMax || 1.6)) { m._cdBack = null; m._cdNext = Math.min(m._cdNext == null ? clock : m._cdNext, clock); return false; }
    var a = Math.atan2(m.y - p.y, m.x - p.x);
    var sp = (m.move || 2.8) * (C.backOffSpeed || 1.15) * dt;
    moveEnt(st.world, m, Math.cos(a) * sp, Math.sin(a) * sp);
    m.facing = a + Math.PI;
    return true;
  }
  function rolesTick(st, dt, freeze) {
    var R = sect("roles"); if (!R || freeze) return;
    var w = st.world, p = st.player; if (!w || !p) return;
    var ms = w.monsters || [];
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i]; if (m.dead) continue;
      var role = roleOf(m);
      if (!role) continue;
      if (m._cdDash) { dashTick(st, m, dt); continue; }
      if (m._cdHeavy || (m.telegraph && m.telegraph.cdHold) || m.state !== "chase") continue;
      if (role === "kiter") kiterStep(st, m, dt, R.kiter || {});
      else if (role === "caster") casterStep(st, m, dt, R.caster || {});
      else if (role === "charger" && sect("heavy") && heavyShapeFor(m) === "line") {
        /* the telegraphed line charge replaces the old untelegraphed leap for chargers */
        m.leapCd = Math.max(m.leapCd || 0, 1.0); m.leapArmed = 0;
        chargerBackOff(st, m, dt, R.charger || {}, sect("heavy"));
      }
    }
  }
  function kiterStep(st, m, dt, K) {
    var p = st.player, d = dist(m, p);
    var range = m.range || 6;
    if (d > range * 1.05 || d < 0.2) return;
    if (m._cdStrafeT == null || (m._cdStrafeT -= dt) <= 0) {
      var f = K.flipEvery || [1.4, 2.4];
      m._cdStrafeT = rnd(f[0], f[1]);
      m._cdStrafeDir = m._cdStrafeDir ? -m._cdStrafeDir : (Math.random() < 0.5 ? 1 : -1);
    }
    var a = Math.atan2(m.y - p.y, m.x - p.x) + (m._cdStrafeDir || 1) * Math.PI / 2;
    var sp = (m.move || 2.8) * (K.strafeSpeed || 0.55) * dt;
    moveEnt(st.world, m, Math.cos(a) * sp, Math.sin(a) * sp);
  }
  function casterStep(st, m, dt, C) {
    var p = st.player, w = st.world, best = null, bd = C.searchRadius || 7;
    var ms = w.monsters || [];
    for (var i = 0; i < ms.length; i++) {
      var o = ms[i];
      if (o === m || o.dead || o.ranged || o.dummy) continue;
      var dd = dist(o, m);
      if (dd < bd) { bd = dd; best = o; }
    }
    if (!best) return;
    /* stand behind the melee ally: on the line player -> ally, past the ally */
    var a = Math.atan2(best.y - p.y, best.x - p.x);
    var tx = best.x + Math.cos(a) * (C.behind || 2.4), ty = best.y + Math.sin(a) * (C.behind || 2.4);
    var dx = tx - m.x, dy = ty - m.y, dd2 = Math.hypot(dx, dy);
    if (dd2 < 0.35) return;
    var sp = Math.min(dd2, (m.move || 2.4) * (C.speed || 0.9) * dt);
    moveEnt(w, m, dx / dd2 * sp, dy / dd2 * sp);
  }

  function replacesEmber(m) {
    var R = sect("roles"); if (!R) return false;
    return roleOf(m) === "exploder" && !!((R.exploder || {}).replaceInstantEmber);
  }

  /* exploders: warning ring on death (replaces the instant ash-moth ember burst when configured) */
  function onKilled(ev) {
    var R = sect("roles"); if (!R) return;
    var st = ev && ev.state, m = ev && ev.target;
    if (!st || !m || roleOf(m) !== "exploder") return;
    var E = R.exploder || {};
    if (m._cdExploded) return;
    m._cdExploded = true;
    var life = Math.max(1, (st.sheet && st.sheet.life) || 1);
    var warn = Math.max(1.3, E.warn || 1.3);
    var rs = isRiftWorld(st) && E.riftScale && E.riftScale.enabled !== false ? E.riftScale : null;
    var dmgPkt;
    if (rs) {
      var avg = ((m.dmgMin || 0) + (m.dmgMax || 0)) / 2;
      var tot = Math.max(life * (rs.floorPctLife || 0.14), avg * (rs.mul || 1.15));
      var ef = rs.elemFrac != null ? rs.elemFrac : 0.75;
      dmgPkt = { fire: tot * ef, phys: tot * (1 - ef) };
    } else {
      var pct = (E.damagePctLife || 0.1) * lerpLevel(st.player.level || 1, ((data().heavy) || {}).earlyLevel || 5, ((data().heavy) || {}).fullLevel || 25, E.earlyDamageMul || 0.6, 1);
      dmgPkt = { fire: life * pct };
    }
    st.telegraphs = st.telegraphs || [];
    st.telegraphs.push({ cd: true, explode: true, type: "circle", x: m.x, y: m.y, radius: E.radius || 1.7, t: warn, max: warn,
      damage: dmgPkt, source: "monster", name: E.name || "Corpse Burst", src: m, color: E.color || "#ff5a2a", look: Object.assign({}, ((data().heavy) || {}).look || {}, { color: E.color || "#ff5a2a" }) });
    stats.explosions++;
  }

  /* ======================= 2) dodge ======================= */
  function dodgeCfg() { return sect("dodge"); }
  function dodgeAllowed(st) {
    var D = dodgeCfg(); if (!D || !st || !st.player || st.mode !== "play") return false;
    var w = st.world; if (!w) return false;
    if (st.ui && (st.ui.panel || st.ui.talk)) return false;
    if (st.player.hp <= 0) return false;
    if (isTown(w)) return false;
    return true;
  }
  function dodgeDir(st) {
    var inp = st.input || {}, x = inp.x || 0, y = inp.y || 0;
    if (Math.hypot(x, y) > 0.12 && root.ASHBOUND && ASHBOUND.isoDv) {
      var v = ASHBOUND.isoDv(x, y); var l = Math.hypot(v.x, v.y) || 1;
      return { x: v.x / l, y: v.y / l };
    }
    var f = st.player.facing || 0;
    return { x: Math.cos(f), y: Math.sin(f) };
  }
  function tryDodge() {
    var st = state(), D = dodgeCfg();
    if (!D || !dodgeAllowed(st)) { stats.dodgeDenied++; return false; }
    if (root.ABAnim && ABAnim.rooted && ABAnim.rooted(st.player)) {   /* v91w: a commitSec root; v92m: dodge.breaksRoot lets the dodge break it */
      if (D.breaksRoot && ABAnim.rootCancel) { ABAnim.rootCancel(st.player); stats.rootBreaks = (stats.rootBreaks || 0) + 1; }
      else { stats.dodgeDenied++; return false; }
    }
    if (dodge.cd > 0 || dodge.active) { stats.dodgeDenied++; return false; }
    var d = dodgeDir(st);
    dodge.active = true; dodge.t = 0; dodge.dx = d.x; dodge.dy = d.y; dodge.moved = 0;
    dodge.cd = D.cooldown || 1.4;
    if (root.ABAnim && ABAnim.commitCancel) ABAnim.commitCancel(st.player);   /* v90k: a dodge cancels the attack-commit slow */
    if (root.ABAnim && ABAnim.recoverCancel) ABAnim.recoverCancel(st.player, "dodge");   /* v93h: after the blow lands, a dodge also ends a heavy swing recovery (Iron Call / Anvil Bash) */
    if (root.ABAnim && ABAnim.castStopCancel) ABAnim.castStopCancel(st.player, "dodge");   /* v94c N-GeneratorCastStop: a dodge ends the generator stop at once */
    st.player.iframes = Math.max(st.player.iframes || 0, D.iframes || 0.32);
    st.player.walkTo = null;
    stats.dodges++;
    return true;
  }
  function dodgeTick(st, dt) {
    if (dodge.cd > 0) dodge.cd = Math.max(0, dodge.cd - dt);
    if (!dodge.active) return;
    var D = dodgeCfg() || {}, p = st.player;
    if (root.ABAnim && ABAnim.rooted && ABAnim.rooted(p)) { dodge.active = false; return; }   /* v91w: a root that starts mid-roll stops the roll */
    var dur = D.duration || 0.2, distTot = D.distance || 2.6;
    /* ease-out: fast start, soft stop */
    var t0 = dodge.t / dur, t1 = Math.min(1, (dodge.t + dt) / dur);
    var e0 = 1 - Math.pow(1 - t0, 2), e1 = 1 - Math.pow(1 - t1, 2);
    var step = distTot * (e1 - e0);
    var x0 = p.x, y0 = p.y;
    moveEnt(st.world, p, dodge.dx * step, dodge.dy * step);
    dodge.moved += Math.hypot(p.x - x0, p.y - y0);
    p.vx = 0; p.vy = 0;
    dodge.t += dt;
    if (dodge.t >= dur) dodge.active = false;
  }

  /* dodge button */
  function ensureButton() {
    if (btn && btn.isConnected) return btn;
    var hud = document.getElementById("hud"); if (!hud) return null;
    btn = document.createElement("button");
    btn.id = "ab-dodge"; btn.type = "button"; btn.setAttribute("aria-label", "Dodge");
    btn.innerHTML = '<span class="abd-ring"></span><span class="abd-ico" aria-hidden="true"></span><span class="abd-lbl"></span><span class="abd-cd"></span>';
    var css = document.createElement("style"); css.id = "ab-dodge-style";
    css.textContent = [
      "#ab-dodge{position:absolute;z-index:6;border-radius:50%;pointer-events:auto!important;touch-action:none;-webkit-user-select:none;user-select:none;",
      "border:2px solid rgba(150,214,255,.85);background:radial-gradient(circle at 50% 38%,rgba(60,110,150,.92),rgba(14,28,44,.94));",
      "box-shadow:0 2px 10px rgba(0,0,0,.5),inset 0 0 0 2px rgba(255,255,255,.08);color:#eaf6ff;padding:0;display:flex;align-items:center;justify-content:center;overflow:hidden}",
      "#ab-dodge .abd-ico{position:absolute;left:50%;top:44%;width:42%;height:42%;transform:translate(-50%,-50%);",
      "background:no-repeat center/contain url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 12a9 9 0 1 0 3-6.7' fill='none' stroke='%23eaf6ff' stroke-width='3' stroke-linecap='round'/><path d='M3 3v5h5' fill='none' stroke='%23eaf6ff' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/></svg>\")}",
      "#ab-dodge .abd-lbl{position:absolute;left:0;right:0;bottom:9%;text-align:center;font:800 9px/1 Georgia,serif;letter-spacing:.06em;text-shadow:0 1px 2px #000}",
      "#ab-dodge .abd-cd{position:absolute;inset:0;border-radius:50%;pointer-events:none;background:conic-gradient(rgba(0,0,0,.62) 0deg,transparent 0deg)}",
      "#ab-dodge.is-cd{filter:saturate(.5) brightness(.8)}",
      "#ab-dodge.is-roll{box-shadow:0 0 16px rgba(150,214,255,.9),inset 0 0 0 2px rgba(255,255,255,.25)}",
      "#ab-dodge.is-idle{filter:saturate(.7) brightness(.9)}"
    ].join("");
    document.head.appendChild(css);
    hud.appendChild(btn);
    btnCdEl = btn.querySelector(".abd-cd");
    btn.querySelector(".abd-lbl").textContent = (dodgeCfg() || {}).label || "DODGE";
    var fire = function (e) { e.preventDefault(); e.stopPropagation(); if (root.ABActions && ABActions.fire("dodge", true, "touch")) return; tryDodge(); };
    btn.addEventListener("pointerdown", fire);
    return btn;
  }
  function placeButton() {
    var st = state(), D = dodgeCfg();
    var b = ensureButton(); if (!b) return;
    /* v89c: stay visible in play, including towns and before combat. Dim in town; still tappable but the roll stays off. */
    var show = !!(D && st && st.mode === "play" && dodgeAllowedForShow(st));
    var hud = document.getElementById("hud");
    if (hud && hud.classList.contains("hidden")) show = false;
    b.style.display = show ? "flex" : "none";
    if (!show) return;
    var idle = (D.idleOpacity != null) ? D.idleOpacity : 0.55;
    var dim = !!(st.world && isTown(st.world));
    b.style.opacity = dim ? String(idle) : "";
    b.classList.toggle("is-idle", dim);
    var B = D.button || {}, size = B.size || 62;
    var lh = document.body.classList.contains("left-hand");
    /* HUD pass (r60-hud) reserves a dodge slot next to Strike and exposes ABHudArc.dodgeSlot().
       Use it when present (anchor "hudSlot", the default); otherwise fall back to our own data position. */
    var slot = null;
    if ((B.anchor || "hudSlot") === "hudSlot" && root.ABHudArc && ABHudArc.dodgeSlot) {
      try { slot = ABHudArc.dodgeSlot(); } catch (e) { slot = null; }
    }
    if (slot && slot.cx != null) {
      size = slot.size || size;
      b.style.width = size + "px"; b.style.height = size + "px";
      b.style.left = Math.round(slot.cx - size / 2 + (B.slotDx || 0)) + "px";
      b.style.top = Math.round(slot.cy - size / 2 + (B.slotDy || 0)) + "px";
      b.style.right = "auto"; b.style.bottom = "auto";
      if (btnAnchor !== "hudSlot") { btnAnchor = "hudSlot"; }
      updateCooldownRing(b, D);
      return;
    }
    if (btnAnchor !== "fallback") { btnAnchor = "fallback"; }
    b.style.width = size + "px"; b.style.height = size + "px";
    if ((B.anchor || "hudSlot") !== "screen") {
      var j = document.getElementById("joystick");
      if (j) {
        var jr = j.getBoundingClientRect();
        var cx = jr.left + jr.width / 2 + (lh ? -1 : 1) * (B.dx || 0);
        var top = jr.top - (B.gap == null ? 12 : B.gap) - size + (B.dy || 0);
        b.style.left = Math.round(cx - size / 2) + "px"; b.style.top = Math.round(top) + "px";
        b.style.right = "auto"; b.style.bottom = "auto";
      }
    } else {
      var x = B.x || 0, y = B.y || 0;
      if (lh) { b.style.right = x + "px"; b.style.left = "auto"; } else { b.style.left = x + "px"; b.style.right = "auto"; }
      b.style.top = y + "px";
    }
    updateCooldownRing(b, D);
  }
  function updateCooldownRing(b, D) {
    var D2 = D.cooldown || 1.4, frac = Math.max(0, Math.min(1, dodge.cd / D2));
    var s = frac > 0 ? "is-cd" : dodge.active ? "is-roll" : "ready";
    if (s !== btnState) { btn.classList.toggle("is-cd", s === "is-cd"); btn.classList.toggle("is-roll", s === "is-roll"); btnState = s; }
    if (btnCdEl) btnCdEl.style.background = "conic-gradient(rgba(0,0,0,.62) " + Math.round(frac * 360) + "deg, transparent 0deg)";
  }
  function dodgeAllowedForShow(st) {
    var D = dodgeCfg(); if (!D) return false;
    if (!st || !st.world) return false;
    /* v89c: visible in town (dimmed) and before combat. hideInTown only hides when the flag is turned back on. */
    if (D.hideInTown && isTown(st.world)) return false;
    return true;
  }
  function onKey(e) {
    /* v89b: when the named-action map owns this key (ShiftLeft/ShiftRight -> 'dodge'),
       the central ABActions dispatcher in index.html fires it; do not also tryDodge here. */
    if (root.ABActions && ABActions.keyAction && ABActions.keyAction(e.code)) return;
    var D = dodgeCfg(); if (!D || !D.key) return;
    if (e.key === D.key || e.code === "ShiftLeft" && D.key === "Shift") {
      var t = e.target; if (t && /input|textarea/i.test(t.tagName || "")) return;
      if (tryDodge()) e.preventDefault();
    }
  }

  /* ======================= drawing (ground plane, after the engine's telegraph draw) ======================= */
  /* Called by index.html inside the engine's ground transform. G maps tiles -> that space (x * s).
     The engine already draws circle / cone outlines; this adds the dark backing outline, the growing
     fill for cones / lines, the line arrow and the exploder pulse, for markers flagged cd. */
  function drawGround(ctx, G, s, st) {
    if (!st || !on() || st.mode !== "play") return;
    if (root.ABHudSkin && ABHudSkin.markersOn && ABHudSkin.markersOn()) return; /* v91m: the painted marker skin draws these (js/ab-hudskin.js) */
    var list = st.telegraphs || [];
    var look = ((data() || {}).heavy || {}).look || {};
    for (var i = 0; i < list.length; i++) {
      var tg = list[i];
      if (!tg || !tg.cd) continue;
      var prog = tg.max ? 1 - tg.t / tg.max : 0.5; prog = Math.max(0, Math.min(1, prog));
      var col = tg.color || (tg.src && (tg.src.rank === "elite" || tg.src.rank === "champion") ? look.eliteColor : look.color) || "#ffb040";
      var o = G(tg.x, tg.y);
      ctx.save();
      ctx.translate(o.x, o.y);
      if (tg.type !== "circle") ctx.rotate(tg.angle || 0);
      var lw = look.outlinePx || 3.5, dw = look.outlineDarkPx || 6.5;
      ctx.lineJoin = "round";
      /* growing fill for cone / line (circle already has the engine's inner progress ring) */
      if (tg.type !== "circle") {
        ctx.save(); ctx.beginPath();
        if (tg.type === "cone") { ctx.moveTo(0, 0); ctx.arc(0, 0, (tg.range || 5) * s * Math.max(0.05, prog), -(tg.cone || 0.8) / 2, (tg.cone || 0.8) / 2); ctx.closePath(); }
        else { var w2 = (tg.width || 1.1) * s / 2; ctx.rect(0, -w2, (tg.len || 6) * s * Math.max(0.03, prog), w2 * 2); }
        ctx.globalAlpha = look.fillGrowAlpha == null ? 0.3 : look.fillGrowAlpha; ctx.fillStyle = col; ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = look.dark || "rgba(20,6,2,0.75)"; ctx.lineWidth = dw; shapePath(ctx, tg, s); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = lw; shapePath(ctx, tg, s); ctx.stroke();
      if (tg.type === "line") {
        var L = (tg.len || 6) * s, wd2 = (tg.width || 1.1) * s / 2;
        ctx.beginPath(); ctx.moveTo(L - 0.55 * s, -wd2 - 0.25 * s); ctx.lineTo(L + 0.25 * s, 0); ctx.lineTo(L - 0.55 * s, wd2 + 0.25 * s); ctx.closePath();
        ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = look.dark || "#000"; ctx.lineWidth = lw * 0.6; ctx.stroke();
      }
      if (tg.explode) {
        var pulse = 0.5 + 0.5 * Math.sin(clock * 18);
        ctx.globalAlpha = 0.35 + 0.45 * pulse; ctx.strokeStyle = "#fff1c0"; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.arc(0, 0, (tg.radius || 1.7) * s * (0.5 + 0.45 * pulse), 0, TAU); ctx.stroke();
      }
      ctx.restore();
    }
  }
  function shapePath(ctx, tg, s) {
    ctx.beginPath();
    if (tg.type === "circle") ctx.arc(0, 0, (tg.radius || 1.5) * s, 0, TAU);
    else if (tg.type === "cone") { ctx.moveTo(0, 0); ctx.arc(0, 0, (tg.range || 5) * s, -(tg.cone || 0.8) / 2, (tg.cone || 0.8) / 2); ctx.closePath(); }
    else if (tg.type === "line") { var wd = (tg.width || 1.1) * s / 2; ctx.rect(0, -wd, (tg.len || 6) * s, wd * 2); }
  }

  /* ======================= main tick ======================= */
  function wrapAI() {
    if (!root.ABAI || ABAI.__cdWrapped) return;
    var orig = ABAI.tick;
    ABAI.tick = function (st, dt, freeze) {
      if (on()) {
        clock += dt;
        try { dodgeTick(st, dt); } catch (e) { err("dodge", e); }
        try { heavyTick(st, dt, freeze); } catch (e) { err("heavy", e); }
      }
      orig.call(this, st, dt, freeze);
      if (on()) { try { rolesTick(st, dt, freeze); } catch (e) { err("roles", e); } }
      if (root.ABSlide && ABSlide.on && ABSlide.on() && st && st.world) { try { ABSlide.monsterFrame(st.world, st.player, dt); } catch (e) { err("slide", e); } } // v93r: facing follows role moves (kiter strafe / caster reposition) that run after the AI
    };
    ABAI.__cdWrapped = true;
  }
  var errs = 0;
  function err(where, e) { if (errs++ < 5 && root.console) console.warn("ABCombat " + where, e); }

  function boot() {
    wrapAI();
    if (root.ABBus) ABBus.on("combat:killed", onKilled);
    root.addEventListener("keydown", onKey);
    var loop = function () { try { placeButton(); } catch (e) { err("ui", e); } root.requestAnimationFrame(loop); };
    root.requestAnimationFrame(loop);
  }


  /* r466 N-TankStillOvertuned (Scott t2592u): wind-up buff, data/combat.json windupBuff. Scales a telegraph once,
     in place, so the drawn warning and the hit test (both read the same fields) grow together. */
  var WU_AREA_KEYS = ["radius", "innerRadius", "outerRadius", "len", "width", "range"];
  var WU_DMG_KEYS = ["phys", "fire", "cold", "light", "lightning", "poison"];
  function windupCfg() { var c = sect("windupBuff"); return c && c.enabled !== false ? c : null; }
  function windupScale(t) {
    if (!t || t._r466wu || t.type === "hold" || t.cdHold) return t;
    var c = windupCfg(); if (!c) return t;
    t._r466wu = true;
    var a = c.areaMul > 0 ? c.areaMul : 1, d = c.damageMul > 0 ? c.damageMul : 1;
    for (var i = 0; i < WU_AREA_KEYS.length; i++) { var k = WU_AREA_KEYS[i]; if (typeof t[k] === "number") t[k] = t[k] * a; }
    var pk = t.damage;
    if (pk && typeof pk === "object") for (var j = 0; j < WU_DMG_KEYS.length; j++) { var q = WU_DMG_KEYS[j]; if (typeof pk[q] === "number") pk[q] = pk[q] * d; }
    if (t.packet && typeof t.packet === "object" && t.packet !== pk) for (var j2 = 0; j2 < WU_DMG_KEYS.length; j2++) { var q2 = WU_DMG_KEYS[j2]; if (typeof t.packet[q2] === "number") t.packet[q2] = t.packet[q2] * d; }
    return t;
  }
  function windupScan(st) {
    try {
      if (!st || !windupCfg()) return;
      var list = st.telegraphs, i;
      if (Array.isArray(list)) for (i = 0; i < list.length; i++) windupScale(list[i]);
      var ms = st.world && st.world.monsters;
      if (Array.isArray(ms)) for (i = 0; i < ms.length; i++) { var m = ms[i]; if (m && m.telegraph) windupScale(m.telegraph); }
    } catch (e) {}
  }
  function windupMul(which) { var c = windupCfg(); if (!c) return 1; var v = which === "area" ? c.areaMul : c.damageMul; return v > 0 ? v : 1; }
  root.ABCombat = {
    stats: stats,
    dodge: tryDodge,
    dodgeState: function () { return { active: dodge.active, cd: dodge.cd, moved: dodge.moved }; },
    roleOf: roleOf,
    button: function () { return btn; },
    buttonAnchor: function () { return btnAnchor; },
    drawGround: drawGround,
    replacesEmber: replacesEmber,
    windupScale: windupScale,
    windupScan: windupScan,
    windupMul: windupMul
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})(typeof window !== "undefined" ? window : self);
