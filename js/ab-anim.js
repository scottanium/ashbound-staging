/* Ashbound v88: ONE animation system for every moving model (hero classes, enemies, hirelings, walking NPCs).
   Scott t769u ("too samey, no windups, just a fast hit box"), t771u/t772u (walking choppy: more frames, smooth blending),
   t832u (hits should feel like an actual attack), t833u (better movement in everything).
   All numbers live in data/anim.json. index.html hooks:
     abPose()  -> ABAnim.pose(ent, R, motion, cycleTiles)   state machine: idle/walk/run/windup/attack/recover/hit/death/cast
     Dn()      -> ABAnim.xform(pose, px, screenAngle)        lean / lunge / bob / squash, drawn around the sprite
                  ABAnim.partner(pose, G)                    the blend partner (next frame or the old pose of a transition)
                  ABAnim.trail(ctx, pose, px, screenAngle)   weapon trail on the strike
     Cr()      -> ABAnim.tick(dt, freeze)                    the anim clock (paused during hitstop) + deferred attack damage
     gn(), abMeleeSwing() -> ABAnim.defer(...)               the hero's basic attack lands on the strike frame, not at the press */
(function (root) {
  "use strict";
  var DEF = {
    enabled: true, pauseOnHitstop: true,
    blend: { "default": { start: 0.5, max: 0.55, min: 0.06 } },
    transition: { dur: 0.12, alpha: 0.75, min: 0.05, instant: ["hit", "death"] },
    states: {
      idle: { cycle: 1.5, breathe: 0.018 }, walk: { bob: 0.045, lean: 0.05, leanSpeed: 3 }, run: { bob: 0.06, lean: 0.09, leanSpeed: 5 },
      windup: { ease: 1.9, leanBack: 0.14, pull: 0.07, squash: 0.05 }, attack: { lunge: 0.16, lean: 0.12, stretch: 0.06, ease: 2.2 },
      recover: { ease: 1.6 }, hit: { dur: 0.22, recoil: 0.12, tilt: 0.16, squash: 0.08 }, death: { dur: 0.57 },
      cast: { lift: 0.06, lean: -0.08, release: 0.42, recoil: 0.1, recoilTilt: 0.1, squash: 0.05 }
    },
    melee: { on: true, windupFrac: 0.3, windupMin: 0.07, windupMax: 0.17, strikeFrac: 0.16, strikeMin: 0.05, strikeMax: 0.1, recoverFrac: 0.3, recoverMin: 0.08, recoverMax: 0.22, maxOfPeriod: 0.8, cancelOnMove: false, trail: { on: true } },
    ranged: { on: true, windupFrac: 0.26, windupMin: 0.06, windupMax: 0.14, strikeFrac: 0.14, strikeMin: 0.04, strikeMax: 0.08, recoverFrac: 0.25, recoverMin: 0.06, recoverMax: 0.18, maxOfPeriod: 0.8, cancelOnMove: false, trail: { on: false } },
    strikeSeq: { "default": { order: [0, 1, 2, 3], impact: 2 } },
    enemy: { windup: true, lead: 0.24, reachSlack: 0.6, impactFrac: 0.5, cycleMul: 1, cycleByDef: {} },
    /* v90k (TTPC-154): fluid movement. All off-by-default numbers here are overridden by data/anim.json "locomotion". */
    locomotion: {
      face: { on: true, k: 16, hero: 22, mob: 12, strikeHero: 60, strikeMob: 30 },
      heading: { on: true, tau: 0.07, minSpeed: 0.3, speedTau: 0.03 },
      dt: { on: true, alpha: 0.35, maxSmooth: 0.04 },
      gait: { idleHyst: 0.4, runHyst: 0.12 },
      dir: { on: true, hold: 12, holdHero: 3 },
      attackCommit: { on: true, dur: 0.25, speedMul: 0.35, ease: 0.04, basic: 0.35, basicRanged: 0.5,
        perBehavior: { dash: 1, projectile: 0.5 }, perSkill: {}, exempt: [] },
      bob: { shape: "smooth", phase: 0.4, speedFloor: 0.35 }
    }
  };
  var GF = { idle: 4, walk: 8, run: 8, strike: 4, hit: 1, death: 4 };   /* game frame counts (old integer pose.frame) */
  var TAU = Math.PI * 2;
  var C = 0;                 /* anim clock, seconds; stops during hitstop */
  var ST = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  var pend = null, firing = false;
  var stats = { poses: 0, blends: 0, trans: 0, defers: 0, fires: 0, cancels: 0, early: 0, trails: 0, lastReq: null, lastFire: null, lastDelay: null };
  var CK = null, CV = null;

  function src() { return (root.ASHBOUND_DATA && root.ASHBOUND_DATA.anim) || null; }
  function merge(base, over) {
    var o = {}, k;
    for (k in base) o[k] = base[k];
    if (over) for (k in over) {
      if (over[k] && typeof over[k] === "object" && !Array.isArray(over[k]) && o[k] && typeof o[k] === "object" && !Array.isArray(o[k])) o[k] = merge(o[k], over[k]);
      else if (over[k] != null) o[k] = over[k];
    }
    return o;
  }
  function cfg() { var s = src(); if (s !== CK || !CV) { CK = s; CV = merge(DEF, s || {}); } return CV; }
  function on() { return cfg().enabled !== false; }
  function st(ent) {
    var S = ST && ST.get(ent);
    if (!S) { S = { name: null, mode: null, phase: 0, seq: null, loop: false, since: C, prev: null, off: Math.random(), flash: 0, hitAt: -9, swMax: 0, swLast: 0, atk: null }; ST && ST.set(ent, S); }
    return S;
  }
  function game() { return root.ASHBOUND && root.ASHBOUND.state; }
  function isPlayer(ent) { var g = game(); return !!(g && ent === g.player); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function easeIn(k, p) { return Math.pow(clamp(k, 0, 1), p || 2); }
  function easeOut(k, p) { return 1 - Math.pow(1 - clamp(k, 0, 1), p || 2); }

  /* ---------- timing (attack speed scales it) ---------- */
  function timing(period, T) {
    var w = clamp(period * T.windupFrac, T.windupMin, T.windupMax);
    var s = clamp(period * T.strikeFrac, T.strikeMin, T.strikeMax);
    var r = clamp(period * T.recoverFrac, T.recoverMin, T.recoverMax);
    var cap = period * (T.maxOfPeriod || 0.8);
    if (w + s > cap && w + s > 0) { var k = cap / (w + s); w *= k; s *= k; }
    r = Math.min(r, Math.max(0.02, period - w - s));
    return { w: w, s: s, r: r };
  }
  function seqFor(ent) {
    var S = cfg().strikeSeq || {}, d = S["default"] || { order: [0, 1, 2, 3], impact: 2 };
    var q = (ent && ent.classId && S[ent.classId]) || d;
    return { order: q.order || d.order, impact: q.impact != null ? q.impact : d.impact };
  }
  function periodFor(g) {
    var aps = (g && g.sheet && g.sheet.aps) || 1;
    return root.ABFeel && ABFeel.attackPeriod ? ABFeel.attackPeriod(aps) : 1 / aps;
  }

  /* ---------- the hero's basic attack lands on the strike frame ---------- */
  function defer(g, target, fn, kind) {
    var c = cfg();
    if (firing || !on() || !g || !g.player || typeof fn !== "function") return false;
    var ranged = !!(g.sheet && g.sheet.weapon && g.sheet.weapon.ranged), T = ranged ? c.ranged : c.melee;
    if (!T || T.on === false) return false;
    if (pend) { stats.early++; fireNow(); }
    var pl = g.player, tm = timing(periodFor(g), T);
    if (target && target.x != null && target.y != null) pl.facing = Math.atan2(target.y - pl.y, target.x - pl.x);
    pend = { fn: fn, g: g, t: target, kind: kind, at: C + tm.w, t0: C, pl: pl };
    var S = st(pl); S.skillVisual = false;
    pl.fxPose = null;
    /* Keep the existing damage windup. The visual follow-through fills the remaining attack cycle. */
    var basicDur = actionTiming(pl, ranged ? "basic_ranged" : "basic");
    if (basicDur && basicDur.sec > tm.w) {
      var remain = basicDur.sec - tm.w, oldRemain = tm.s + tm.r;
      tm = { w: tm.w, s: remain * tm.s / oldRemain, r: remain * tm.r / oldRemain };
    }
    S.atk = { t0: C, w: tm.w, s: tm.s, r: tm.r, ranged: ranged, seq: seqFor(pl), trail: !ranged && T.trail && T.trail.on !== false, fired: null };
    stats.defers++; stats.lastReq = C;
    commitStart(pl, ranged ? "basic_ranged" : "basic", ranged ? "projectile" : "melee");
    return true;
  }
  function fireNow() {
    var p = pend; if (!p) return false; pend = null;
    firing = true;
    try { p.fn(p.g, p.t, true); } finally { firing = false; }
    var S = st(p.pl); if (S.atk && S.atk.t0 === p.t0) S.atk.fired = C;
    stats.fires++; stats.lastFire = C; stats.lastDelay = +(C - p.t0).toFixed(4);
    return true;
  }
  function cancel() {
    if (!pend) return false; var S = st(pend.pl); S.atk = null; pend = null; stats.cancels++; return true;
  }
  function tick(dt, freeze) {
    var c = cfg();
    if (!(freeze && c.pauseOnHitstop !== false)) C += Math.max(0, dt || 0);
    if (!pend) return;
    var g = game();
    if (!g || g.mode !== "play" || !g.player || g.player !== pend.pl || g.player.dead || g.player.hp <= 0) { cancel(); return; }
    var T = pend.g.sheet && pend.g.sheet.weapon && pend.g.sheet.weapon.ranged ? c.ranged : c.melee;
    if (T && T.cancelOnMove) { var mv = g.input && Math.hypot(g.input.x || 0, g.input.y || 0) > 0.3; if (mv) { cancel(); g.player.attackTimer = 0; return; } }
    if (C >= pend.at - 1e-9) fireNow();
  }

  /* ---------- v90k locomotion helpers ---------- */
  function L() { return cfg().locomotion || {}; }
  function wrapPi(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
  /* walk / run bob: a smooth two-bumps-per-stride curve (no cusp at the footfall), phase-aligned with the baked frames,
     and scaled down while the gait is still ramping so a half-tilt stick does not bounce at full height. */
  function bobOf(phase, W, ls) {
    var B = L().bob || {}, amp = W.bob * (B.speedFloor != null ? B.speedFloor + (1 - B.speedFloor) * ls : 1);
    if (B.shape === "abs") return -Math.abs(Math.sin(phase * TAU)) * amp;
    var ph0 = B.phase != null ? B.phase : 0.4;
    return -amp * 0.5 * (1 + Math.cos(2 * TAU * (phase - ph0)));
  }
  /* v94c N-FlowyMoveAnims (Scott t2079u/t2080u): hero-only longer, calmer stride. Returns the cycle length in tiles the
     hero's walk / run phase advances over (data/anim.json locomotion.stride). Visual only: movement speed is never touched. */
  /* The soft cap needs the hero's real speed in tiles per GAME second. mot.speed is distance / wall-clock frame time, which drifts
     from game speed whenever frames are slow or the game clock is scaled, so use the hero's own velocity (vx, vy: tiles per game second). */
  function strideSpeed(ent, mot, pl, speed) {
    if (pl && ent && isFinite(ent.vx) && isFinite(ent.vy)) return Math.hypot(ent.vx, ent.vy);
    return speed;
  }
  function strideCy(cy, pl, speed) {
    var ST = L().stride; if (!pl || !ST || ST.on === false) return cy;
    var m = ST.cycleMul > 0 ? ST.cycleMul : 1, SC = ST.softCap;
    if (SC && SC.refSpeed > 0 && speed > SC.refSpeed) {
      var ex = 1 + (SC.k != null ? SC.k : 0.4) * (speed / SC.refSpeed - 1);
      m *= Math.min(SC.maxMul != null ? SC.maxMul : 1.45, ex);
    }
    stats.strideMul = m;
    return cy * m;
  }
  /* facing: exponential approach with a turn-rate cap per second, so the sprite turns through the in-between directions */
  function faceFor(S, pl, face, strike) {
    var F = L().face; if (!F || F.on === false || face == null || !isFinite(face)) return face;
    if (S.fa == null || C - S.fT > 0.4) { S.fa = face; S.fT = C; return face; }
    var dt = C - S.fT; if (dt <= 1e-6) return S.fa;
    S.fT = C;
    var cap = (strike ? (pl ? F.strikeHero : F.strikeMob) : (pl ? F.hero : F.mob)) * dt;
    var d = wrapPi(face - S.fa), step = d * (1 - Math.exp(-dt * (F.k || 16)));
    if (step > cap) step = cap; else if (step < -cap) step = -cap;
    S.fa = wrapPi(S.fa + step);
    return S.fa;
  }
  /* real sprites are 8-way baked rows picked by rounding the facing; a facing that hovers on a 22.5 degree boundary (a crowd jostling)
     would flip the row back and forth. holdDir keeps an entity's current row until the facing is more than `hold` degrees past the
     boundary, then returns that row's centre angle (the real-sprite pickers round it back to the same row). */
  var DH = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function holdDir(ent, face) {
    var D = L().dir; if (!D || D.on === false || !DH || !ent || face == null || !isFinite(face)) return face;
    var q = Math.PI / 4, k = DH.get(ent), g = game(), hero = !!(g && g.player === ent), h = hero ? (D.holdHero != null ? D.holdHero : 3) : (D.hold != null ? D.hold : 12);
    if (k != null && Math.abs(wrapPi(face - (Math.PI / 2 - k * q))) < q / 2 + h * Math.PI / 180) return Math.PI / 2 - k * q;
    k = Math.round((Math.PI / 2 - face) / q); DH.set(ent, k); return Math.PI / 2 - k * q;
  }
  /* v90k attack commit: each attack (basic swing, skill cast) slows the player for `dur` seconds (wind-up through hit) to a fraction of top speed,
     so kiting in and out is not free. A soft slow, never a root: the stick keeps moving you. perSkill > perBehavior > the basic / default numbers
     (a number is a speed multiplier, {speedMul,dur} also sets the duration; 1 or more = exempt). Dodge cancels it (commitCancel). All in data/anim.json. */
  var CM = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  /* v91w heavy-skill commitment: a skill with "commitSec" (seconds) in its skill data roots the hero for that long from cast start.
     While rooted, movement input is ignored and leftover speed is zeroed (no slide).
     v92m (Tink, Dec 14): a dodge BREAKS this root when data/combat.json dodge.breaksRoot is true (rootCancel), then rolls as normal;
     breaksRoot false = the v91w rule (dodge refused while rooted). Dodge also cancels the v90k soft attack slow (commitCancel). The skill's own effects apply at cast start as before.
     Visual: the hero stops and leans back (roar skyward) over the commit; the skill's own fx (Blood for Iron: bloodplate) forms the shield. */
  var RC = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function commitSecOf(id) {
    var D = root.ASHBOUND_DATA, L2 = D && D.skills; if (!id || !Array.isArray(L2)) return 0;
    for (var i = 0; i < L2.length; i++) if (L2[i] && L2[i].id === id) { var v = L2[i].commitSec; return (typeof v === "number" && v > 0) ? v : 0; }
    return 0;
  }
  function rootStart(pl, id) {
    var sec = commitSecOf(id); if (!(sec > 0) || !RC || !pl) return;
    var fcr = (root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.sheet && ASHBOUND.state.sheet.fcr) || 0;
    if (iasSpellId(id)) { var fi = iasFactor(ASHBOUND.state.sheet); if (fi > 0) sec = Math.max(0.06, sec / fi); } /* TTPC-295: Stalker Venom / Snare cast-locks follow Attack Speed */
    else if (fcr > 0) sec = Math.max(0.06, sec / (1 + Math.min(200, fcr) / 100)); /* v94b N-FcrSplit: FCR speeds up cast-lock animations */
    RC.set(pl, { t0: C, until: C + sec, sec: sec, id: id });
    pl.vx = 0; pl.vy = 0;
  }
  function rooted(pl) {
    if (!RC || !pl) return false;
    var r = RC.get(pl); if (!r) return false;
    if (C >= r.until || pl.hp <= 0) { RC.delete(pl); return false; }
    pl.vx = 0; pl.vy = 0;
    return true;
  }
  function rootCancel(pl) { if (RC && pl) RC.delete(pl); }
  function rootInfo(pl) { var r = RC && pl && RC.get(pl); if (!r || C >= r.until) return null; return { id: r.id, sec: r.sec, left: r.until - C, frac: (C - r.t0) / r.sec }; }
  var START_TIMING = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function commitStart(pl, id, behavior) {
    castRootStart(pl, id, behavior);   /* TTPC-296 */
    if (pl) {
      var A0 = L().attackCommit || {}, P0 = A0.plantNear || {}, ex0 = A0.exempt || [];
      var v0 = A0.perSkill && id != null ? A0.perSkill[id] : null;
      if (v0 == null && A0.perBehavior && behavior != null) v0 = A0.perBehavior[behavior];
      if (v0 != null && typeof v0 === "object") v0 = v0.speedMul;
      var isEx = (id && ex0.indexOf(id) >= 0) || (v0 != null && !(v0 < 1));
      var basic = id === "basic" || id === "basic_ranged";
      // an exempt movement skill keeps the plant off for plantNear.exemptHold s, even if basic swings restart meanwhile
      if (isEx) EXEMPT_UNTIL = C + (P0.exemptHold != null ? +P0.exemptHold : 0.6);
      if (!(basic && C < EXEMPT_UNTIL)) LASTC = { pl: pl, id: id, behavior: behavior, ex: isEx };
      PLANT_OFF = false;
    }   /* v93q1 attack plant: a new attack re-arms the plant after a dodge */
    rootStart(pl, id);
    if (behavior === "dash" || csIsMove(id, behavior)) { castStopCancel(pl, "dash"); HOLD_OFF = true; } else castStopStart(pl, id, behavior);   /* v94c N-GeneratorCastStop; v94d dead-stop: movement skills end the stop and the held plant */
    if (START_TIMING && pl && id !== "basic" && id !== "basic_ranged" && isPlayer(pl)) {
      var started = actionTiming(pl, id, behavior, 1);
      if (started) START_TIMING.set(pl, { id: id, clock: C, t: started });
    }
    var A = L().attackCommit; if (!A || A.on === false || !CM || !pl) return;
    var ex = A.exempt || []; if (id && ex.indexOf(id) >= 0) return;
    var v = A.perSkill && id != null ? A.perSkill[id] : null;
    if (v == null && id === "basic") v = A.basic; else if (v == null && id === "basic_ranged") v = A.basicRanged;
    if (v == null && A.perBehavior && behavior != null) v = A.perBehavior[behavior];
    var mul = A.speedMul, dur = A.dur, lock = false;
    if (v != null) { if (typeof v === "object") { if (v.speedMul != null) mul = v.speedMul; if (v.dur != null) dur = v.dur; if (v.lockFacing) lock = true; } else mul = v; }
    var rcv = (v && typeof v === "object" && v.recover) || null;   /* v93h recovery cancel (data perSkill.<id>.recover) */
    if (RX) { if (rcv && rcv.after != null) RX.set(pl, { id: id, t0: C, open: C + (+rcv.after || 0), until: C + (+rcv.until || dur), blend: rcv.blend != null ? +rcv.blend : 0.06, by: rcv.by || ["skill", "dodge", "stick"] }); else RX.delete(pl); }
    if (!(mul < 1) || !(dur > 0)) return;
    CM.set(pl, { t0: C, until: C + dur, mul: mul, id: id, lock: lock });
  }
  /* TTPC-296 N-NoMoonwalkingCastAndTelegraphRoot (Scott t2175u): brief grounded cast / swing commitment.
     Every grounded attack or spell sets player.castRootT (swingRootT mirrors it) to 0.24 s / speed factor
     (IAS for weapon swings, 1 + FCR/100 for spells), clamped to 0.16..0.28 s, and remembers where the feet were planted.
     While it runs, castRootTick (end of the monster/separation step in index.html) puts the hero back on that spot,
     so separation pushes and knockback cannot slide the hero mid-cast. Movement skills (dash / vault / step),
     instant self buffs (ward / vigil / last_coal) and passives never root. The v94d dead-stop (castStopHolds) is unchanged. */
  var CR_BUFFS = ["ward", "vigil", "last_coal", "passive", "buff", "aura", "toggle"];
  var crStats = { starts: 0, skips: 0, pinned: 0, last: null };
  function castRootStart(pl, id, behavior) {
    if (!pl) return;
    if (behavior === "dash" || csIsMove(id, behavior)) { pl.castRootT = 0; pl.swingRootT = 0; crStats.skips++; return; }
    var def = (id === "basic" || id === "basic_ranged") ? null : csDef(id);
    if (def && (def.type === "passive" || CR_BUFFS.indexOf(def.behavior) >= 0)) { crStats.skips++; return; }
    var spell = csSpell(id, def);
    var g = game(), sh = (g && g.sheet) || {}, f = 1;
    if (spell) f = 1 + Math.max(0, +sh.fcr || 0) / 100;
    else {
      var w = sh.weapon && +sh.weapon.aps > 0 ? +sh.weapon.aps : 1.15;
      var TU = root.AB_TUNE || (root.ASHBOUND_DATA && root.ASHBOUND_DATA.tune) || {}, gm = +TU.playerApsMul > 0 ? +TU.playerApsMul : 1;
      f = +sh.aps > 0 ? +sh.aps / w / gm : 1;
    }
    if (!(f > 0.05)) f = 0.05;
    var sec = Math.min(0.28, Math.max(0.16, 0.24 / f));
    pl.castRootT = sec; pl.swingRootT = sec; pl.castRootSec = sec;
    pl._crX = pl.x; pl._crY = pl.y;
    crStats.starts++; crStats.last = { id: id, sec: +sec.toFixed(3), spell: spell };
  }
  function castRootTick(st, dt, freeze) {
    var pl = st && st.player; if (!pl) return;
    if (!(pl.castRootT > 0)) { pl.swingRootT = 0; return; }
    var ds = root.ABCombat && ABCombat.dodgeState ? ABCombat.dodgeState() : null; var dodging = !!(ds && ds.active) || pl.dashT > 0;
    if (dodging || pl.hp <= 0) { pl.castRootT = 0; pl.swingRootT = 0; return; }
    if (pl._crX != null && (pl.x !== pl._crX || pl.y !== pl._crY)) { pl.x = pl._crX; pl.y = pl._crY; crStats.pinned++; }
    pl.vx = 0; pl.vy = 0;
    if (!freeze) { pl.castRootT = Math.max(0, pl.castRootT - (dt || 0)); pl.swingRootT = pl.castRootT; }
  }
  function castRootInfo(pl) { return { left: pl ? +(pl.castRootT || 0).toFixed(3) : 0, sec: pl ? pl.castRootSec || 0 : 0, stats: JSON.parse(JSON.stringify(crStats)) }; }

  /* v93h recovery cancel: Iron Call / Anvil Bash keep their full swing and hit timing, but once the blow has landed (recover.after) another skill,
     a dodge or the stick ends the settle/recover at once (slow + facing lock off, swing pose cross-fades out over recover.blend s). */
  var RX = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  var rstats = { cancels: 0, by: {}, last: null };
  function recoverWindow(pl) {
    var r = RX && pl && RX.get(pl); if (!r) return null;
    if (C >= r.until || pl.hp <= 0) { RX.delete(pl); return null; }
    return { id: r.id, open: C >= r.open - 1e-9, openIn: Math.max(0, r.open - C), left: r.until - C, since: C - r.t0, by: r.by.slice() };
  }
  function recoverCancel(pl, why) {
    var r = RX && pl && RX.get(pl); if (!r) return false;
    if (C >= r.until) { RX.delete(pl); return false; }
    if (C < r.open - 1e-9 || (why && r.by.indexOf(why) < 0)) return false;
    RX.delete(pl); if (CM) CM.delete(pl);
    pl._cutBlend = r.blend; if (pl.fxPose) pl.fxPose = null;
    rstats.cancels++; rstats.by[why || "?"] = (rstats.by[why || "?"] || 0) + 1; rstats.last = { id: r.id, why: why || null, at: +(C - r.t0).toFixed(4) };
    return true;
  }
  /* v93q1 attack plant (data/anim.json locomotion.attackCommit.plantNear): holding attack with a hostile in reach plants the feet
     (speedMul, default 0), like the v93p1 body block that stopped the hero between swings next to a monster. Pushing the stick away from
     every hostile in reach still walks off at the normal attack-slow speed. Dodge lifts it until the next attack; exempt movement skills
     (attackCommit.exempt, or a skill whose multiplier is 1 or more) never plant. */
  var LASTC = null, PLANT_OFF = false, EXEMPT_UNTIL = -1;
  function plantMul(pl) {
    var A = L().attackCommit, P = A && A.plantNear; if (!P || P.on === false || !pl || PLANT_OFF) return 1;
    var g = game(); if (!g || g.player !== pl || !g.world || pl.dead || pl.hp <= 0) return 1;
    var inp = g.input || {};
    var held = !!(inp.attack || inp.attackLatch || pl.focusAttack);
    var c = CM && CM.get(pl), swing = !!(c && C < c.until);
    if (P.holdBetweenSwings === false ? !swing : !(held || swing)) return 1;
    if (C < EXEMPT_UNTIL) return 1;
    if (LASTC && LASTC.pl === pl) {
      if (LASTC.ex) return 1;
      var ex = A.exempt || []; if (LASTC.id && ex.indexOf(LASTC.id) >= 0) return 1;
      var v = A.perSkill && LASTC.id != null ? A.perSkill[LASTC.id] : null;
      if (v == null && A.perBehavior && LASTC.behavior != null) v = A.perBehavior[LASTC.behavior];
      if (v != null && typeof v === "object") v = v.speedMul;
      if (v != null && !(v < 1)) return 1;
    }
    var sh = g.sheet || {}, wr = (sh.weapon && sh.weapon.range) || 1.15, ranged = !!(sh.weapon && sh.weapon.ranged);
    var tune = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.tune) || {};
    // v93q1: reachMode "melee" (default) = always melee reach, even with a ranged weapon, so archers / casters are not planted at shooting range
    var meleeOnly = (P.reachMode || "melee") === "melee";
    if (ranged && meleeOnly) wr = P.meleeRange != null ? +P.meleeRange : 1.15;
    var reach = (ranged && !meleeOnly) ? wr + 0.05 : (wr + 0.05) * (tune.meleeReach || 1);
    var margin = P.margin != null ? +P.margin : 0.35;
    /* v93w1 (Scott pt1736u: the v93q1 plant stopped the walk-up, froze the hero between swings and stalled the first swing ~0.33 s):
       mode "contact" (data/anim.json plantNear.mode) holds the feet only while a monster is actually touching the hero
       (hero radius + monster radius + contactGap), like the v93p1 body block. No reach margin, no hold while walking up to a target. */
    var contact = (P.mode || "reach") === "contact", gap = P.contactGap != null ? +P.contactGap : 0.08, pr = pl.radius || 0.34;
    if (contact && pl.walkTo && pl.walkTo.monsterUid != null) return 1;
    var near = [];
    var ms = g.world.monsters || [];
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i]; if (!m || m.dead || m.friendly) continue;
      var dx = m.x - pl.x, dy = m.y - pl.y, d = Math.hypot(dx, dy);
      if (contact ? d <= pr + (m.radius || 0.3) + gap : d <= reach + (m.radius || 0.3) + margin) near.push([dx, dy, d]);
    }
    if (!near.length) return 1;
    var ix = inp.x || 0, iy = inp.y || 0;
    /* v93w1 contact mode: any stick input walks you (at the normal attack slow), so a ring of trash never traps a hero who holds attack;
       the hold is only for auto-attack with the stick at rest, which is what the v93p1 body block felt like */
    if (contact && Math.hypot(ix, iy) > 0.12) return 1;
    if (Math.hypot(ix, iy) > 0.12) {
      var w = root.ASHBOUND && root.ASHBOUND.isoDv ? root.ASHBOUND.isoDv(ix, iy) : { x: ix, y: iy };
      var wl = Math.hypot(w.x, w.y) || 1, awayAll = true;
      var thr = P.awayDot != null ? +P.awayDot : 0.3;
      for (var k = 0; k < near.length; k++) {
        var n = near[k]; if (n[2] < 1e-6) { awayAll = false; break; }
        // stick points away from this monster when its direction opposes the direction to the monster
        if ((w.x * n[0] + w.y * n[1]) / (wl * n[2]) > -thr) { awayAll = false; break; }
      }
      if (awayAll) return 1;

    }
    return P.speedMul != null ? +P.speedMul : 0;
  }
  function commitMul(pl) {
    var pm = plantMul(pl);
    var A = L().attackCommit; if (!A || A.on === false || !CM || !pl) return pm;
    var c = CM.get(pl); if (!c) return pm;
    if (C >= c.until) { CM.delete(pl); return pm; }
    var e = A.ease != null ? A.ease : 0.04, f = e > 0 ? Math.min(1, (C - c.t0) / e + 0.5, (c.until - C) / e) : 1;   /* soft edges: 50% in at once, easing out */
    if (f < 0) f = 0;
    var DS = L().deadStop;
    if (DS && DS.on !== false && DS.softSlow === false) return pm;   /* v94d N-ForceStopDeadStopFix: no partial-speed slide; the dead-stop (castStopHolds) plants the feet instead */
    return Math.min(pm, 1 - (1 - c.mul) * f);
  }
  function commitCancel(pl) { if (CM && pl) CM.delete(pl); PLANT_OFF = true; HOLD_OFF = true; }   /* v94d dead-stop: a dodge also lifts the held-attack plant until the next attack */   /* v93q1: a dodge also lifts the attack plant until the next attack */

  /* v94c N-GeneratorCastStop (Scott t2075u): every generator cast (the big button: any class's generator, and plain Strike when no generator is
     learned) plants the hero's feet for a brief moment, so holding move while firing no longer kites at full speed.
     Duration = baseSec / speed factor, never below minSec:
       attack generators (usesWeapon: Searing Brand, Salt Cut, Red Line, Open Vein, plain Strike) -> factor = Attack Speed multiplier
         = sheet.aps / weapon aps (1 + IAS/100 before the aps clamps);
       spell generators (Cinder Spark, Iron Call, Fracture Whistle, Reed Bolt, Binding Shard, Thorn Snare, Needle, Mark the Quarry,
         Bell Note, The Swell, Draining Toll) -> factor = 1 + FCR/100.
     While it runs the hero does not move (index.html Cl asks castStopHolds); the stick still turns / aims the hero and held input is kept,
     so movement resumes on its own when the stop ends. A dodge (ABCombat.dodge) or any dash / movement skill ends it at once.
     Future hook for N-MoveWhileCastingChase (t2077u): sheet.moveWhileAttacking (attack generators) / sheet.moveWhileCasting (spell generators),
     or sheet.moveWhileCastingAll for both, skip the stop. Also read from player.* and sheet.mods.*.
     Numbers: data/anim.json locomotion.castStop. Timed on the anim clock (pauses with hitstop, like the swing). */
  var CS = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  var csStats = { starts: 0, bypass: 0, cancels: {}, last: null };
  function csCfg() { var A = L().castStop; return A && A.on !== false ? A : null; }
  function csDef(id) {
    try { if (root.ABTree && ABTree.skillDef) { var d = ABTree.skillDef(id); if (d) return d; } } catch (e) {}
    var L2 = root.ASHBOUND_DATA && root.ASHBOUND_DATA.skills;
    if (Array.isArray(L2)) for (var i = 0; i < L2.length; i++) if (L2[i] && L2[i].id === id) return L2[i];
    return null;
  }
  function csIsGen(id, A) {
    if (id === "basic" || id === "basic_ranged") return A.includeStrike !== false;
    try { return !!(root.ABGen && ABGen.isGen && ABGen.isGen(id)); } catch (e) { return false; }
  }
  /* TTPC-295 N-SkillTagCoreStatMismatch: Briar Stalker Venom / Snare skills cast and lay at Attack Speed (D2 Trapsin style), not Faster Cast Rate. */
  function iasSpellId(id, def) {
    try { var g = game(); if (!g || !g.player || g.player.classId !== "briar_stalker") return false; def = def || csDef(id); return !!def && !def.usesWeapon && (def.branch === "venom" || def.branch === "snare" || def.branch === "hide"); } catch (e) { return false; }
  }
  function iasFactor(sh) {
    sh = sh || {};
    var w = sh.weapon && +sh.weapon.aps > 0 ? +sh.weapon.aps : 1.15;
    var TU = root.AB_TUNE || (root.ASHBOUND_DATA && root.ASHBOUND_DATA.tune) || {}, gm = +TU.playerApsMul > 0 ? +TU.playerApsMul : 1;
    return +sh.aps > 0 ? +sh.aps / w / gm : 1;
  }
  function csSpell(id, def) {
    if (id === "basic" || id === "basic_ranged") return false;
    if (iasSpellId(id, def)) return false;
    if (!def) return true;
    if (def.usesWeapon) return false;
    return def.damageKind !== "attack";
  }
  function csFlag(pl, names) {
    var g = game(), sh = g && g.player === pl ? g.sheet : null;
    for (var i = 0; i < names.length; i++) {
      var n = names[i];
      if (pl && pl[n]) return true;
      if (sh && (sh[n] || (sh.mods && sh.mods[n]))) return true;
    }
    return false;
  }
  function csBypass(pl, spell) { return csFlag(pl, [spell ? "moveWhileCasting" : "moveWhileAttacking", "moveWhileCastingAll"]); }
  function csDuration(pl, id, spell, A) {
    var g = game(), sh = (g && g.sheet) || {}, base = A.baseSec != null ? +A.baseSec : 0.2, floor = A.minSec != null ? +A.minSec : 0.07, f = 1;
    if (spell) f = 1 + Math.max(0, +sh.fcr || 0) / 100;
    else {
      var w = sh.weapon && +sh.weapon.aps > 0 ? +sh.weapon.aps : 1.15;
      var TU = root.AB_TUNE || (root.ASHBOUND_DATA && root.ASHBOUND_DATA.tune) || {}, gm = +TU.playerApsMul > 0 ? +TU.playerApsMul : 1;   /* global tune multiplier is not IAS */
      f = +sh.aps > 0 ? +sh.aps / w / gm : 1;
    }
    if (!(f > 0.05)) f = 0.05;
    return { sec: Math.max(floor, base / f), factor: f, base: base, floor: floor };
  }
  function castStopStart(pl, id, behavior) {
    var A = csCfg(); if (!A || !CS || !pl) return null;
    var gen = csIsGen(id, A), DS = dsCfg();
    if (!gen && !DS) return null;                                   /* v94d dead-stop off: generators only (v94c) */
    var def = (id === "basic" || id === "basic_ranged") ? null : csDef(id);
    if (!gen && def && def.type === "passive") return null;
    if (csIsMove(id, behavior)) return null;
    var spell = csSpell(id, def);
    HOLD_OFF = false; LASTSTOP = { pl: pl, spell: spell, id: id };
    if (csBypass(pl, spell)) { CS.delete(pl); csStats.bypass++; return null; }
    var d = gen || !DS ? csDuration(pl, id, spell, A) : csSkillDuration(pl, id, spell, DS);
    var prev = CS.get(pl);
    if (prev && C < prev.until && prev.until > C + d.sec && DS && DS.keepLonger !== false) { prev.spell = spell; return csStats.last; }   /* a quick follow-up never cuts a longer running stop short */
    CS.set(pl, { t0: C, until: C + d.sec, sec: d.sec, id: id, spell: spell, factor: d.factor });
    csStats.starts++; csStats.last = { id: id, spell: spell, sec: +d.sec.toFixed(4), factor: +d.factor.toFixed(4), at: +C.toFixed(3) };
    return csStats.last;
  }
  function castStopCancel(pl, why) {
    if (!CS || !pl) return false;
    var r = CS.get(pl); if (!r) return false;
    CS.delete(pl); if (C < r.until) { var k = why || "?"; csStats.cancels[k] = (csStats.cancels[k] || 0) + 1; }
    return C < r.until;
  }
  function castStopLeft(pl) {
    if (!CS || !pl) return 0;
    var r = CS.get(pl); if (!r) return 0;
    if (C >= r.until || pl.hp <= 0) { CS.delete(pl); return 0; }
    if (csBypass(pl, r.spell)) { CS.delete(pl); return 0; }
    return r.until - C;
  }
  /* v94d N-ForceStopDeadStopFix (Scott t2114u): real ARPG dead-stop.
     - every attack / spell / spender / summon (not only generators) plants the feet for its swing / cast window
       (data/anim.json locomotion.deadStop: skill pose duration x windowFrac, split by IAS for weapon skills / FCR for spells);
     - while the attack button (or a skill button via hold-to-repeat) is held after an attack, the hero stays planted between
       swings, unless it is walking to a tapped target (walkTo) - the stick still turns / aims the hero;
     - releasing the button, a dodge or a movement skill frees the feet at once;
     - the old attackCommit soft slowdown (partial speed = moonwalk) is off (deadStop.softSlow false);
     - the r258 chase uniques (moveWhileAttacking / moveWhileCasting / moveWhileCastingAll) still skip the stop. */
  var HOLD_OFF = false, LASTSTOP = null;
  var holdStats = { frames: 0 };
  function dsCfg() { var A = csCfg(); if (!A) return null; var D = L().deadStop; return D && D.on !== false ? D : null; }
  function csIsMove(id, behavior) {
    if (behavior === "dash") return true;
    var D = L().deadStop || {}, mv = D.moveSkills || [];
    if (id && mv.indexOf(id) >= 0) return true;
    var mb = D.moveBehaviors || ["dash"];
    return !!(behavior && mb.indexOf(behavior) >= 0);
  }
  function csSkillDuration(pl, id, spell, D) {
    var sec = D.skillSec != null ? +D.skillSec : 0.34, pose = null;
    try {
      var FX = root.ABSkillFx, fd = FX && FX.data && FX.data();
      var sk = fd && fd.skills && fd.skills[id], ps = sk && fd.poses && fd.poses[sk.pose];
      if (ps && ps.dur > 0) { pose = ps.dur; sec = ps.strikeAt > 0 ? ps.dur * ps.strikeAt + 0.06 : ps.dur * (D.windowFrac != null ? +D.windowFrac : 0.75); }
    } catch (e) {}
    var g = game(), sh = (g && g.sheet) || {}, f = 1;
    var def = csDef(id);
    if (spell) f = 1 + Math.max(0, +sh.fcr || 0) / 100;
    else {
      var w = sh.weapon && +sh.weapon.aps > 0 ? +sh.weapon.aps : 1.15;
      var TU = root.AB_TUNE || (root.ASHBOUND_DATA && root.ASHBOUND_DATA.tune) || {}, gm = +TU.playerApsMul > 0 ? +TU.playerApsMul : 1;
      f = +sh.aps > 0 ? +sh.aps / w / gm : 1;
    }
    if (!(f > 0.05)) f = 0.05;
    var lo = D.minSec != null ? +D.minSec : 0.16, hi = D.maxSec != null ? +D.maxSec : 0.6;
    var per = D.perSkill && D.perSkill[id]; if (per > 0) sec = +per;
    return { sec: Math.min(hi, Math.max(lo, sec / f)), factor: f, pose: pose, def: def };
  }
  function heldAttack(pl) {
    var g = game(); if (!g || g.player !== pl) return false;
    var inp = g.input || {};
    if (inp.attack) return true;
    try { var TH = root.ABTouchHold; if (TH && TH.attackHeld && TH.attackHeld()) return true; if (TH && TH.holding && TH.holding() != null) return true; } catch (e) {}
    return false;
  }
  function holdPlant(pl) {
    var D = dsCfg(); if (!D || D.holdPlant === false || !pl || !LASTSTOP || LASTSTOP.pl !== pl) return false;
    if (pl.hp <= 0 || pl.dead) return false;
    if (!heldAttack(pl)) { HOLD_OFF = false; return false; }
    if (HOLD_OFF) return false;
    /* TTPC-314 N-GeneratorMatchSpitOrbWalk (Scott t2212u-t2215u): orb-walking / attack-moving. While the stick is pushed, a held
       generator or skill no longer plants the feet between shots; only the brief cast-stop of each shot holds them, then the hero
       walks on. With the stick at rest the held plant is unchanged (stand and fire). */
    { var gi = game(), ip = (gi && gi.input) || {}; if (Math.hypot(ip.x || 0, ip.y || 0) > 0.12) return false; }
    if (pl.walkTo && D.holdAllowsWalkTo !== false) return false;   /* walking up to a tapped foe keeps walking */
    if (csBypass(pl, LASTSTOP.spell)) return false;
    holdStats.frames++;
    return true;
  }
  /* TTPC-314 N-GeneratorMatchSpitOrbWalk (Scott t2212u-t2215u): the TTPC-307 latchPending plant (feet held for the whole generator
     period while a latched press waited) bricked orb-walking and is removed. A generator now stops the feet only for its brief
     cast-stop, exactly like a Spit cast; between shots the stick moves the hero. */
  function castStopHolds(pl) { if (!csCfg()) return false; if (castStopLeft(pl) > 0) return true; return holdPlant(pl); }
  function deadStopInfo(pl) { return { on: !!dsCfg(), holdOff: HOLD_OFF, held: heldAttack(pl), holdPlant: holdPlant(pl), last: LASTSTOP ? { id: LASTSTOP.id, spell: LASTSTOP.spell } : null, holdFrames: holdStats.frames, commitMul: commitMul(pl), cfg: L().deadStop || null }; }
  function castStopInfo(pl) {
    var r = CS && pl && CS.get(pl), left = castStopLeft(pl);
    return { active: left > 0, left: +left.toFixed(4), id: r ? r.id : null, spell: r ? r.spell : null, sec: r ? +r.sec.toFixed(4) : null,
      stats: JSON.parse(JSON.stringify(csStats)), cfg: L().castStop || null };
  }
  /* N-AnimMatchAttackSpeed: visual-only duration. Skills end with the same committed window
     that already controls their movement; no movement, damage or repeat timer is changed here. */
  function actionTiming(pl, id, behavior, baseDur) {
    var g = game(); if (!g || !pl || g.player !== pl) return null;
    var basic = id === "basic" || id === "basic_ranged";
    var def = basic ? null : csDef(id);
    behavior = behavior || (def && def.behavior);
    var spell = csSpell(id, def), sh = g.sheet || {};
    var factor = spell ? 1 + Math.max(0, +sh.fcr || 0) / 100 : iasFactor(sh);
    if (!(factor > 0.05)) factor = 0.05;
    var A = csCfg() || L().castStop || {}, DS = dsCfg() || (L().deadStop) || {};
    var gen = basic || csIsGen(id, A);
    var sec, source;
    if (basic) {
      sec = periodFor(g); source = "attack period"; factor = iasFactor(sh);
    } else if (csIsMove(id, behavior)) {
      var leap = root.ABSaltLeap && root.ABSaltLeap.active ? root.ABSaltLeap.active() : null;
      if (leap && id === "salt_spray" && leap.dur > 0) { sec = Math.max(0.001, leap.dur * (1 - (leap.k || 0))); source = "leap"; }
      else { sec = (baseDur || 0.32) / factor; source = "mobile skill"; }
    } else if (commitSecOf(id) > 0 && rootInfo(pl) && rootInfo(pl).id === id) {
      sec = rootInfo(pl).sec; source = "heavy skill";
    } else {
      var d = gen || !dsCfg() ? csDuration(pl, id, spell, A) : csSkillDuration(pl, id, spell, DS);
      sec = d.sec; factor = d.factor; source = gen ? "generator action" : "skill action";
    }
    return { sec: sec, factor: factor, spell: spell, source: source, clock: C };
  }
  function skillVisualStart(pl, id, behavior, baseDur) {
    var t = actionTiming(pl, id, behavior, baseDur); if (!t || !on()) return null;
    var start = START_TIMING && pl && START_TIMING.get(pl);
    if (start && start.id === id && start.clock === C && t.source !== "leap") {
      t = start.t;
      if (t.source === "mobile skill") t = { sec: (baseDur || 0.32) / t.factor, factor: t.factor, spell: t.spell, source: t.source, clock: C };
    }
    if (START_TIMING && pl) START_TIMING.delete(pl);
    var S = st(pl);
    /* A previous completed basic strike must not reappear after this skill ends.
       Pending basic damage keeps its existing timing and cancellation rules. */
    if (S.atk && !(pend && pend.pl === pl)) S.atk = null;
    S.skillVisual = true;
    return t;
  }
  function castStopDurationFor(id) {
    var A = csCfg() || L().castStop || {}; var g = game();
    var def = (id === "basic" || id === "basic_ranged") ? null : csDef(id), spell = csSpell(id, def);
    var d = csDuration(g && g.player, id, spell, A); return { id: id, spell: spell, gen: csIsGen(id, A), sec: +d.sec.toFixed(4), factor: +d.factor.toFixed(4) };
  }
  /* v90v: true while a commit with lockFacing (data/anim.json perSkill.<id>.lockFacing) is running. The stick then no longer re-aims the hero every frame,
     so a planted heavy (Iron Call) keeps facing the way it was cast instead of turning to the stick while the feet stay put. */
  function facingLocked(pl) { if (!CM || !pl) return false; var c = CM.get(pl); return !!(c && c.lock && C < c.until); }
  /* heading from motion: a low-passed velocity vector instead of the last single-frame step, so a 0.003-tile shove from a
     neighbour no longer flips the sprite round. Returns an angle, or null when the body is effectively still. Also keeps
     the speed estimate frame-rate independent. p is the abPose motion record {x,y,dist,speed,hx,hy}. */
  function heading(p, dx, dy, dt, dis) {
    var H = L().heading;
    if (!H || H.on === false) return dis > 0.002 ? Math.atan2(dy, dx) : null;
    var kv = 1 - Math.exp(-dt / (H.tau || 0.07)), ks = 1 - Math.exp(-dt / (H.speedTau || 0.03));
    p.hx = (p.hx || 0) + (dx / dt - (p.hx || 0)) * kv; p.hy = (p.hy || 0) + (dy / dt - (p.hy || 0)) * kv;
    p.speed = (p.speed || 0) + (dis / dt - (p.speed || 0)) * ks;
    return Math.hypot(p.hx, p.hy) > (H.minSpeed || 0.3) ? Math.atan2(p.hy, p.hx) : null;
  }
  /* frame time smoothing: a bounded exponential average of the rAF delta, so one late frame does not become one big step */
  var SD = null;
  function smoothDt(raw) {
    var D = L().dt; if (!D || D.on === false || !(raw > 0)) return raw;
    if (raw >= (D.maxSmooth || 0.04)) return raw;
    if (SD == null) SD = raw; else SD += (raw - SD) * (D.alpha || 0.35);
    return SD;
  }

  /* ---------- pose: the state machine ---------- */
  function pose(ent, R, mot, cyc) {
    if (!R || !ent || !on()) return R;
    var c = cfg(), S = st(ent), pl = isPlayer(ent), mode = R.mode, X = c.states;
    stats.poses++;
    var out = { cls: ent.classId || null, mode: mode, frame: R.frame, face: R.face, fx: R.fx, st: null, phase: null, loop: false, seq: null, xf: null, prev: null, trail: null };
    var fl = ent.flash || 0; if (fl > S.flash + 0.005) { S.hitAt = C; var gp0 = game(), pp0 = gp0 && gp0.player; if (pp0 && !pl) { S.hx = ent.x - pp0.x; S.hy = ent.y - pp0.y; } }
    S.flash = fl;
    var speed = (mot && mot.speed) || 0, name, phase = null, loop = false, seq = null, xf = null;
    if (pl && S.skillVisual && !R.fx && mode === "strike" && !S.atk) {
      mode = ent.dead ? "death" : ent.flash > 0 ? "hit" : (root.ABFeel && ABFeel.gaitFromSpeed ? ABFeel.gaitFromSpeed(ent, speed) : (ent.gait || "idle"));
    }
    var a = pl ? S.atk : null, ael = a ? C - a.t0 : 0;
    if (a && (ael > a.w + a.s + a.r || ael >= a.w + a.s + a.r - 1e-9)) { S.atk = a = null; }
    if (mode === "death") {
      name = "death"; phase = Math.min(0.999, (ent.deathT || 0) / (X.death.dur || 0.57));
    } else if (R.fx) {
      name = "cast"; mode = R.mode;
      if (R.fxKeyed) { /* v90u keyed pose: exact baked frame, data xf, no next-frame blend, optional smear trail */
        phase = (R.frame + 0.5) / (R.fxN || GF[mode] || 4); xf = R.fxXf || null; out.nb = true; if (R.fxTrail) out.trail = R.fxTrail;
      } else {
      if (R.fxp != null && !(R.fxLoops > 1)) phase = Math.min(0.999, R.fxp);
      xf = castXf(X.cast, R.fxp || 0);
      }
    } else if (a) {
      seq = a.seq; mode = "strike"; var L = seq.order.length, imp = seq.impact;
      if (ael < a.w) {
        name = "windup"; var kw = ael / Math.max(1e-4, a.w);
        phase = Math.min((imp - 0.001) / L, easeIn(kw, X.windup.ease) * imp / L);
        xf = { lunge: -X.windup.pull * easeOut(kw), lean: -X.windup.leanBack * easeOut(kw), sq: X.windup.squash * easeOut(kw) };
      } else if (ael < a.w + a.s) {
        name = "attack"; var ks = (ael - a.w) / Math.max(1e-4, a.s);
        phase = Math.min(0.999, (imp + ks * Math.max(0.999, L - imp)) / L);
        var e = 1 - easeOut(ks, X.attack.ease) * 0.35;
        xf = { lunge: X.attack.lunge * e, lean: X.attack.lean * e, sq: -X.attack.stretch * e };
        if (a.trail) out.trail = { k: ks, ang: ent.facing || 0 };
      } else {
        name = "recover"; var kr = (ael - a.w - a.s) / Math.max(1e-4, a.r), e2 = (1 - easeOut(kr, X.recover.ease)) * 0.65;
        phase = 0.999;
        xf = { lunge: X.attack.lunge * e2, lean: X.attack.lean * e2, sq: -X.attack.stretch * e2 };
        if (X.attack.follow) { var sf = Math.sin(Math.min(1, kr) * Math.PI); xf.lean -= X.attack.follow * sf; xf.sq += X.attack.follow * 0.5 * sf; xf.lunge += (X.attack.followLunge || 0) * sf; }
        if (a.trail && kr < 0.5) out.trail = { k: 1 + kr, ang: ent.facing || 0 };
      }
    } else if (mode === "strike") {
      var sw = pl ? (ent.swingT || 0) : (ent.swing || 0);
      if (sw > S.swLast + 1e-4) S.swMax = sw; S.swLast = sw;
      var kp = S.swMax > 0 ? clamp(1 - sw / S.swMax, 0, 1) : 1;
      if (pl) { seq = seqFor(ent); var Lp = seq.order.length; phase = Math.min(0.999, (seq.impact + kp * Math.max(0.999, Lp - seq.impact)) / Lp); }
      else { var f0 = c.enemy.impactFrac || 0.5; phase = Math.min(0.999, f0 + kp * (1 - f0)); }
      name = sw > 0 ? (kp < 0.55 ? "attack" : "recover") : "attack";
      var e3 = 1 - easeOut(kp, X.attack.ease) * 0.8;
      xf = { lunge: X.attack.lunge * e3, lean: X.attack.lean * e3, sq: -X.attack.stretch * e3 };
      if (X.attack.follow && kp > 0.55) { var fk3 = (kp - 0.55) / 0.45; xf.lean -= X.attack.follow * Math.sin(Math.min(1, fk3) * Math.PI); xf.sq += X.attack.follow * 0.5 * Math.sin(Math.min(1, fk3) * Math.PI); }
    } else if (mode === "hit") {
      name = "hit"; phase = 0;
    } else if (mode === "walk" || mode === "run") {
      name = mode; loop = true;
      var dist = (mot && mot.dist) || 0, cy = cyc || 2, EC = c.enemy || {};
      if (!pl) cy *= (ent.defId && EC.cycleByDef && EC.cycleByDef[ent.defId]) || EC.cycleMul || 1;
      cy = strideCy(cy, pl, strideSpeed(ent, mot, pl, speed));
      phase = ((dist / cy) % 1 + 1) % 1;
      footfall(ent, S, phase, pl, speed);
      var W = X[mode], ls = clamp(speed / (W.leanSpeed || 3), 0, 1);
      xf = { bob: bobOf(phase, W, ls), lean: W.lean * ls };
    } else if (mode === "idle") {
      var wu = pl ? null : enemyWindup(ent, c);
      if (wu != null) {
        name = "windup"; mode = "strike"; var fi = c.enemy.impactFrac || 0.5;
        phase = Math.min(fi - 0.001, easeIn(wu, X.windup.ease) * fi);
        xf = { lunge: -X.windup.pull * easeOut(wu), lean: -X.windup.leanBack * easeOut(wu), sq: X.windup.squash * easeOut(wu) };
      } else {
        name = "idle"; loop = true;
        phase = ((C / (X.idle.cycle || 1.5)) + S.off) % 1;
        xf = { sq: Math.sin((C / (X.idle.cycle || 1.5) + S.off) * TAU) * (X.idle.breathe || 0) };
      }
    } else {
      name = mode;    /* any other baked pose: keep its frame */
    }
    if ((mode === "walk" || mode === "run") && !pl) {
      var wu2 = enemyWindup(ent, c);
      if (wu2 != null && speed < 1.2) {
        name = "windup"; mode = "strike"; loop = false; var fi2 = c.enemy.impactFrac || 0.5;
        phase = Math.min(fi2 - 0.001, easeIn(wu2, X.windup.ease) * fi2);
        xf = { lunge: -X.windup.pull * easeOut(wu2), lean: -X.windup.leanBack * easeOut(wu2), sq: X.windup.squash * easeOut(wu2) };
      }
    }
    /* v90v moveStrike: a basic swing or a plain strike-pose skill (ash_strike) used while the stick is held. The baked strike frames have no walking
       legs, so playing them whole while the body travels reads as a moonwalk. While moving, only the `keep` stages (basic: the blow itself) or the
       fxKeep window of a pose (fraction of its length) use the strike frames; every other moment plays the walk / run frames on the real stride
       (same distance phase as plain walking, so the feet keep stepping into and out of the blow) with the swing's lunge / lean scaled by xfScale on top.
       Speeds, stages and scales: data/anim.json locomotion.moveStrike. Standing still, Iron Call and keyed poses are untouched. */
    var msFace = null, msG = null, msLegs = null;
    var MSK = (c.locomotion || {}).moveStrike;
    if (pl && MSK && MSK.on !== false && mode === "strike" && (a || (R.fx && !R.fxKeyed)) && (ent.gait === "walk" || ent.gait === "run") && speed >= (MSK.minSpeed != null ? MSK.minSpeed : 1)) {
      var mkeep = a ? (MSK.keep || []).indexOf(name) >= 0 : (R.fxp != null && R.fxp >= (MSK.fxKeep || [0.3, 0.7])[0] && R.fxp <= (MSK.fxKeep || [0.3, 0.7])[1]);
      if (!mkeep) {
        var gm = ent.gait, Wm = X[gm], lsm = clamp(speed / (Wm.leanSpeed || 3), 0, 1), xs = MSK.xfScale != null ? MSK.xfScale : 0.6;
        msG = { phase: phase, seq: seq, k: a ? clamp(ael / Math.max(1e-3, a.w + a.s + a.r), 0, 1) : (R.fxp != null ? R.fxp : 0) };   /* the strike pose, kept for the ghost read below */
        var GL = MSK.legs, inLegs = GL && GL.on !== false && msG.k >= (GL.win || [0.1, 0.9])[0] && msG.k <= (GL.win || [0.1, 0.9])[1];
        if (inLegs) {   /* blow window: keep the baked swing body, then lay the stepping run legs over its lower part (below) */
          msLegs = { mode: gm, phase: ((((mot && mot.dist) || 0) / strideCy(cyc || 2, pl, strideSpeed(ent, mot, pl, speed))) % 1 + 1) % 1, from: GL.from != null ? GL.from : 0.58, mask: GL.mask || null };
          xf = { bob: (xf && xf.bob) || 0, lean: ((xf && xf.lean) || 0) * (GL.xfScale != null ? GL.xfScale : 1), lunge: ((xf && xf.lunge) || 0) * (GL.xfScale != null ? GL.xfScale : 1), sq: ((xf && xf.sq) || 0) * (GL.xfScale != null ? GL.xfScale : 1) };
          stats.moveStrike = (stats.moveStrike || 0) + 1;
          if (MSK.faceTravel !== false && mot && mot.face != null && isFinite(mot.face)) msFace = mot.face;
        } else {
        phase = ((((mot && mot.dist) || 0) / strideCy(cyc || 2, pl, strideSpeed(ent, mot, pl, speed))) % 1 + 1) % 1; mode = gm; loop = true; seq = null; out.trail = a ? out.trail : null;
        xf = { bob: bobOf(phase, Wm, lsm), lean: Wm.lean * lsm + ((xf && xf.lean) || 0) * xs, lunge: ((xf && xf.lunge) || 0) * xs, sq: ((xf && xf.sq) || 0) * xs };
        stats.moveStrike = (stats.moveStrike || 0) + 1;
        if (MSK.faceTravel !== false && mot && mot.face != null && isFinite(mot.face)) msFace = mot.face;   /* a stepping body faces the way it travels; the blow's arc is still aimed by the logic facing */
        }
      }
    }
    /* hit flinch rides on top of whatever the body is doing */
    var hk = (C - S.hitAt) / (X.hit.dur || 0.22);
    if (hk >= 0 && hk < 1 && name !== "death") {
      var amp = (1 - hk) * (ent.hitK != null ? ent.hitK : 1), wob = Math.sin(hk * Math.PI);
      xf = xf || {};
      xf.lunge = (xf.lunge || 0) - X.hit.recoil * amp;
      xf.lean = (xf.lean || 0) - X.hit.tilt * amp;
      xf.sq = (xf.sq || 0) + X.hit.squash * wob * amp;
      /* v90b: the body also jerks away from whoever hit it (screen-space), sharper on crits (hitK), visual only */
      if (X.hit.away && !pl && (S.hx || S.hy)) {
        var ax = S.hx - S.hy, ay = (S.hx + S.hy) * 0.5, al = Math.hypot(ax, ay) || 1, kk = X.hit.away * amp * (1 - hk * 0.4);
        xf.kx = ax / al * kk; xf.ky = ay / al * kk; xf.sq += (X.hit.pop || 0) * Math.sin(Math.min(1, hk * 3) * Math.PI) * amp;
      }
    }
    /* v90k: smoothed facing, so a one-frame direction blip or a turn of the target never snaps the 8-way sprite */
    var FACE = faceFor(S, pl, msFace != null ? msFace : R.face, name === "windup" || name === "attack" || name === "recover" || name === "cast");
    out.face = FACE;
    /* transitions */
    if (S.name && name !== S.name) {
      var inst = (c.transition.instant || []).indexOf(name) >= 0, same = S.mode === mode && mode === "strike";
      if (!inst && !same && S.phase != null && S.mode && GF[S.mode] != null) { S.prev = { mode: S.mode, phase: S.phase, seq: S.seq, loop: S.loop, at: C, face: FACE, dur: (pl && ent._cutBlend > 0) ? ent._cutBlend : null }; }
      if (pl && ent._cutBlend) ent._cutBlend = 0;
      else S.prev = null;
      S.since = C;
    }
    S.legs = msLegs ? msLegs.mode : null; S.name = name; S.mode = mode; S.phase = phase; S.seq = seq; S.loop = loop; S.xf = xf;
    if (S.prev) {
      var ta = c.transition.alpha * (1 - (C - S.prev.at) / Math.max(1e-3, S.prev.dur || c.transition.dur));
      if (ta > (c.transition.min || 0.05)) out.prev = { pose: { mode: S.prev.mode, phase: S.prev.phase, seq: S.prev.seq, loop: S.prev.loop, face: FACE, frame: frameOf(S.prev.mode, S.prev.phase, S.prev.loop), ghost: true }, a: ta };
      else S.prev = null;
    }
    /* v90v moveStrike ghost: the swing read while the legs step. The baked strike pose is laid over the stepping body at part opacity for the
       blow window (data moveStrike.ghost: alpha, win [from,to] of the swing, ramp), so the weapon arc shows without swapping the legs to a planted pose. */
    if (msLegs) out.prev = { pose: { mode: msLegs.mode, phase: msLegs.phase, loop: true, face: FACE, frame: frameOf(msLegs.mode, msLegs.phase, true), ghost: true }, a: 1, lo: msLegs.from, mask: msLegs.mask };
    else if (msG && MSK && MSK.ghost && MSK.ghost.on !== false) {
      var GHs = MSK.ghost, w0 = (GHs.win || [0.2, 0.8])[0], w1 = (GHs.win || [0.2, 0.8])[1], rp = GHs.ramp || 0.1;
      var gk = Math.min(1, (msG.k - w0) / rp, (w1 - msG.k) / rp), gal = (GHs.alpha != null ? GHs.alpha : 0.5) * (gk > 0 ? Math.min(1, gk) : 0);
      if (gal > 0.03) out.prev = { pose: { mode: "strike", phase: msG.phase, seq: msG.seq, loop: false, face: FACE, frame: frameOf("strike", msG.phase, false, msG.seq ? msG.seq.order : null), ghost: true }, a: gal, hi: GHs.upper || 0 };
    }
    if (R.fxKeyed && R.fxPrev && !out.prev) out.prev = { pose: { mode: mode, phase: (R.fxPrev.frame + 0.5) / (R.fxN || GF[mode] || 4), frame: R.fxPrev.frame, face: FACE, ghost: true }, a: R.fxPrev.a };
    if (pl && rooted(ent)) { /* v91w: committed hero stops and leans back (roar skyward), easing in over the first 20% and out over the last 20% */
      var RI = rootInfo(ent), RP = ((cfg().locomotion || {}).skillCommitPose) || {} /* v91y: L is shadowed by a local "var L" inside pose(), so L() threw and the hero + later sprites were not drawn */, rl = RP.lean != null ? RP.lean : -0.22, rf = RI ? RI.frac : 1;
      var rk = Math.max(0, Math.min(1, rf / 0.2, (1 - rf) / 0.2));
      xf = { lean: rl * rk, lift: (RP.lift != null ? RP.lift : 0.05) * rk, sq: -(RP.stretch != null ? RP.stretch : 0.04) * rk }; out.nb = true;
    }
    out.mode = mode; out.st = name; out.phase = phase; out.loop = loop; out.seq = seq ? seq.order : null; out.xf = xf;
    if (phase != null && GF[mode] != null) out.frame = frameOf(mode, phase, loop, seq ? seq.order : null);
    return out;
  }
  function frameOf(mode, phase, loop, order) {
    var n = GF[mode] || 4, i = Math.floor((phase || 0) * n);
    i = loop ? ((i % n) + n) % n : clamp(i, 0, n - 1);
    return order && order.length === n ? order[i] : i;
  }
  function enemyWindup(ent, c) {
    var E = c.enemy; if (!E || !E.windup || ent.dead || ent.friendly || ent.ally) return null;
    if (ent.state !== "chase" || !(ent.attackCd > 0) || ent.attackCd >= E.lead || ent.projectile) return null;
    var g = game(), p = g && g.player; if (!p) return null;
    var d = Math.hypot(p.x - ent.x, p.y - ent.y); if (d > (ent.range || 1) + (p.radius || 0.34) + (E.reachSlack || 0.6)) return null;
    return clamp(1 - ent.attackCd / E.lead, 0, 1);
  }
  function castXf(K, p) {
    var rel = K.release || 0.42;
    if (p < rel) { var k = p / rel; return { lift: K.lift * Math.sin(k * Math.PI * 0.5), lean: K.lean * k, sq: -K.squash * k }; }
    var k2 = (p - rel) / Math.max(1e-3, 1 - rel), d = 1 - easeOut(k2, 2);
    return { lift: K.lift * d, lunge: -K.recoil * Math.sin(Math.min(1, k2 * 2.2) * Math.PI) * 0.8, lean: -K.recoilTilt * d, sq: K.squash * d * 0.6 };
  }

  /* ---------- draw helpers for Dn ---------- */
  function xform(P, px, ang) {
    var x = P && P.xf; if (!x) return null;
    var cs = Math.cos(ang || 0), sn = Math.sin(ang || 0), side = cs >= 0 ? 1 : -1;
    var L = (x.lunge || 0) * px, dx = cs * L + (x.kx || 0) * px, dy = sn * L * 0.5 + ((x.bob || 0) - (x.lift || 0) + (x.ky || 0)) * px;
    var rot = (x.lean || 0) * side, q = x.sq || 0;
    if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05 && Math.abs(rot) < 0.002 && Math.abs(q) < 0.002) return null;
    return { dx: dx, dy: dy, rot: rot, sx: 1 + q, sy: 1 - q };
  }
  function partner(P, G) {
    if (!P || !G || !on()) return null;
    var c = cfg();
    if (P.prev && G.fn > 1) { stats.trans++; return { pose: P.prev.pose, a: P.prev.a, lo: P.prev.lo, hi: P.prev.hi, mask: P.prev.mask, kind: "trans" }; }
    if (P.nb) return null; /* v90u keyed pose: no sequential next-frame blend */
    if (P.phase == null || !(G.fn > 1)) return null;
    var B = (c.blend && (c.blend[P.st] || c.blend["default"])) || null; if (!B || !(B.max > 0)) return null;
    var n = G.fn, pos = P.phase * n, i = Math.floor(pos), f = pos - i;
    if (f < B.start) return null;
    var al = (f - B.start) / Math.max(1e-3, 1 - B.start) * B.max; if (al < (B.min || 0.05)) return null;
    var nx = i + 1; if (nx >= n) { if (!P.loop) return null; nx = 0; }
    stats.blends++;
    return { pose: { mode: P.mode, phase: (nx + 0.5) / n, seq: P.seq, loop: P.loop, face: P.face, frame: frameOf(P.mode, (nx + 0.5) / n, P.loop, P.seq), ghost: true }, a: al, kind: "next" };
  }
  /* sprite frame index for a phase (used by js/ab-heroreal.js and js/ab-enemyreal.js with the atlas's own frame count) */
  function atlasFrame(P, n, fallback) {
    if (!P || P.phase == null || !(n > 0)) return fallback;
    var i = Math.floor(P.phase * n);
    i = P.loop ? ((i % n) + n) % n : clamp(i, 0, n - 1);
    return P.seq && P.seq.length === n ? P.seq[i] : i;
  }
  function lowFx() {
    var C0 = root.ASHBOUND_CONFIG || {}; if (C0.LOW_FX) return true;
    var s0 = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.settings;
    return !!(s0 && (s0.gfx === "low" || s0.particles === "low" || s0.particles === "off"));
  }
  function trail(ctx, P, px, ang) {
    var T = P && P.trail; if (!T) return;
    var c = cfg(), M = c.melee.trail || {}; if (M.on === false) return;
    if (T.o) M = merge(M, T.o); /* v90u per-pose trail overrides */
    var life = M.life || 0.6, k = T.k; if (k > 1 + life) return;
    var arc = M.arc || 2.3, R = (M.radius || 0.95) * px, wd = (M.width || 0.16) * px, low = lowFx(), n = low ? (M.lowSteps || 6) : (M.steps || 14);
    var head = Math.min(1, k), tail = k <= 1 ? Math.max(0, k - 0.55) : Math.min(1, 0.45 + (k - 1) / life * 0.55);
    var a0 = -arc / 2, fade = k > 1 ? 1 - (k - 1) / life : 1; if (fade <= 0) return;
    var side = Math.cos(ang || 0) >= 0 ? 1 : -1;
    var CC = (M.byClass && P.cls && M.byClass[P.cls]) || null, colA = (CC && CC.color) || M.color || "255,244,214", colG = (CC && CC.glow) || M.glow || "255,180,90";
    var taper = M.taper != null ? M.taper : 0, lift = M.lift != null ? M.lift : 0.45;
    /* v90u: plane "vertical" = an overhead chop smear: the arc stands up in the facing direction (starts overhead, ends low in front) instead of lying on the ground */
    var VT = M.plane === "vertical", vs = M.start != null ? M.start : -0.4, fx = Math.cos(ang || 0), fy = Math.sin(ang || 0) * 0.5;
    /* v90u v3: plane "chop" = the blade tip's real path in the hero's facing plane, from overhead (pivot + reach) down to the
       ground point `dist` tiles ahead (where the Iron Call burst lands), projected with the iso pitch; `bow` bends it toward the
       sword arm so it still reads as an arc when the hero faces the camera. Lengths in tiles (px), angles from straight up. */
    var CH = M.plane === "chop";
    if (CH) {
      var cxA = Math.cos(ang || 0), cyA = Math.sin(ang || 0), ip = M.isoP || 0.574, vsU = M.isoUp || 0.82;
      var kk = 1 / Math.sqrt(cxA * cxA + cyA * cyA / (ip * ip)), fX = cxA * kk, fY = cyA * kk;
      var H0 = (M.pivot != null ? M.pivot : 0.9) * px, D0 = (M.dist != null ? M.dist : 0.5) * px, R0 = (M.reach != null ? M.reach : 0.7) * px;
      var R1 = Math.sqrt(D0 * D0 + H0 * H0), th0 = M.start != null ? M.start : -0.35, th1 = Math.atan2(D0, -H0);
      var bw = (M.bow || 0) * px * Math.abs(cyA), bX = -cyA, bY = cxA;
    }
    function PT(u) { if (CH) { var th = th0 + (th1 - th0) * u, rr = R0 + (R1 - R0) * u, hh = rr * Math.sin(th), zz = H0 + rr * Math.cos(th), bo = bw * Math.sin(Math.PI * u); return [fX * hh + bX * bo, fY * hh - zz * vsU + bY * bo]; } if (VT) { var th = vs + arc * u; return [fx * R * Math.sin(th), fy * R * Math.sin(th) - R * Math.cos(th)]; } var an = (ang || 0) + side * (a0 + arc * u); return [Math.cos(an) * R, Math.sin(an) * R * 0.55]; }
    ctx.save();
    if (!CH) ctx.translate(0, -px * lift);
    ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round";
    var passes = low ? 1 : 2;
    for (var pass = 0; pass < passes; pass++) {
      var w0 = pass ? wd * 0.45 : wd, col = pass ? colA : colG, al0 = (M.alpha || 0.85) * fade * (pass ? 1 : 0.45);
      if (!taper) {
        ctx.beginPath();
        for (var j = 0; j <= n; j++) { var q = PT(tail + (head - tail) * j / n), x = q[0], y = q[1]; j ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
        ctx.lineWidth = w0; ctx.strokeStyle = "rgba(" + col + "," + al0.toFixed(3) + ")"; ctx.stroke();
      } else {
        var px0 = 0, py0 = 0;
        for (var j2 = 0; j2 <= n; j2++) {
          var q2 = PT(tail + (head - tail) * j2 / n), x2 = q2[0], y2 = q2[1];
          if (j2) { var f = j2 / n; ctx.beginPath(); ctx.moveTo(px0, py0); ctx.lineTo(x2, y2); ctx.lineWidth = w0 * (taper + (1 - taper) * f) * (1 + (M.headBoost || 0) * f * f); ctx.strokeStyle = "rgba(" + col + "," + (al0 * (0.15 + 0.85 * f)).toFixed(3) + ")"; ctx.stroke(); }
          px0 = x2; py0 = y2;
        }
      }
    }
    ctx.restore();
    stats.trails++;
  }

  function peek(ent) {
    var S = ST && ST.get(ent); if (!S) return null;
    return { state: S.name, mode: S.mode, legs: S.legs || null, face: S.fa, phase: S.phase, frame: S.phase != null && GF[S.mode] != null ? frameOf(S.mode, S.phase, S.loop, S.seq ? S.seq.order : null) : null, blend: 0, prev: !!S.prev, xf: S.xf || null, atk: S.atk ? { t0: S.atk.t0, w: S.atk.w, s: S.atk.s, r: S.atk.r, fired: S.atk.fired } : null };
  }
  /* v91s grounding (Scott pt1618u: hero and monsters 'on top of' the map). The old contact shadow (index.html Cn) was two flat,
     hard-edged ellipses drawn 3-5 px BELOW the feet, so sprites read as hovering over a dark disc. This draws one soft shadow
     centred on the feet (a cached radial gradient, scaled to the sprite) plus a tight dark contact core where the feet meet the
     ground. Numbers: data/anim.json grounding.shadow. Low FX (Options gfx low) draws a flat ellipse, no gradient.
     grounding.on / shadow.on false = the old Cn shadow. */
  /* v91s footstep dust: a small ash puff at each footfall of the walk / run cycle (phases grounding.dust.at, the stride is
     already distance-locked: phase = distance walked / cycle tiles, so puffs land where the feet do). World coords, drawn on
     the floor under everyone by drawDust (index.html fo0, after the ground fx). Capped (dust.max), skipped on Low FX.
     Visual only. grounding.dust.on:false = off. */
  var DUST = [];
  function dcfg() { var a = src(), G = a && a.grounding; return G && G.on !== false && G.dust && G.dust.on !== false ? G.dust : null; }
  function lowFx() { var st = root.ASHBOUND && root.ASHBOUND.state; return !!(st && st.settings && (st.settings.gfx === "low" || st.settings.particles === "off")); }
  function footfall(ent, S, ph, pl, speed) {
    var D = dcfg(); if (!D || lowFx()) { S.dph = ph; return; }
    var prev = S.dph; S.dph = ph; if (prev == null || speed < (D.minSpeed || 1.2)) return;
    if (!pl && D.mobs === false) return;
    var at = D.at || [0.15, 0.65], hit = false;
    for (var i = 0; i < at.length; i++) { var f = at[i]; if (prev <= ph ? (prev < f && ph >= f) : (prev < f || ph >= f)) hit = true; }
    if (!hit) return;
    if (!pl && Math.random() > (D.mobChance != null ? D.mobChance : 0.5)) return;
    var max = D.max || 24; if (DUST.length >= max) DUST.shift();
    var hx = Math.cos(ent.facing || 0), hy = Math.sin(ent.facing || 0), side = (S.dside = -(S.dside || 1));
    DUST.push({ x: (ent.x || 0) - hx * 0.12 - hy * side * 0.08, y: (ent.y || 0) - hy * 0.12 + hx * side * 0.08, t0: C, life: D.life || 0.45, k: pl ? 1 : (D.mobSize || 0.8) });
  }
  function drawDust(g, map, s) {
    var D = dcfg(); if (!D || !DUST.length) return;
    var col = D.color || "120,104,92", a0 = D.alpha != null ? D.alpha : 0.32, r0 = D.r0 || 0.06, r1 = D.r1 || 0.2, keep = [];
    for (var i = 0; i < DUST.length; i++) {
      var p = DUST[i], k = (C - p.t0) / p.life; if (k < 0 || k >= 1) continue; keep.push(p);
      var P = map(p.x, p.y), r = (r0 + (r1 - r0) * Math.sqrt(k)) * s * p.k, al = a0 * (1 - k) * (1 - k);
      g.fillStyle = "rgba(" + col + "," + al.toFixed(3) + ")"; g.beginPath(); g.ellipse(P.x, P.y - k * s * 0.05, r, r * 0.45, 0, 0, Math.PI * 2); g.fill();
    }
    DUST = keep;
  }

  var GSH = null;
  function gcfg() { var a = src(), G = a && a.grounding; return G && G.on !== false && G.shadow && G.shadow.on !== false ? G.shadow : null; }
  function gsprite(S) {
    if (GSH && GSH.k === S.stops) return GSH.c;
    var c = document.createElement("canvas"); c.width = c.height = 64; var x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    var st = S.stops || [[0, 1], [0.45, 0.7], [0.75, 0.28], [1, 0]];
    for (var i = 0; i < st.length; i++) g.addColorStop(st[i][0], "rgba(0,0,0," + st[i][1] + ")");
    x.fillStyle = g; x.fillRect(0, 0, 64, 64); GSH = { k: S.stops, c: c }; return c;
  }
  function groundShadow(g, t) {
    var S = gcfg(); if (!S) return false;
    var st = root.ASHBOUND && root.ASHBOUND.state, low = !!(st && st.settings && st.settings.gfx === "low");
    var rx = Math.max(S.minRx || 6, t * (S.rx || 0.42)), ry = Math.max(S.minRy || 2.5, rx * (S.squash || 0.34)), dy = S.dy || 0;
    var a0 = g.globalAlpha;
    if (low) {
      g.fillStyle = "rgba(0,0,0," + (S.lowAlpha || 0.3) + ")"; g.beginPath(); g.ellipse(0, dy, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2); g.fill();
    } else {
      var c = gsprite(S);
      var DO = S.dirOffset;
      if (DO && (S.dirAlpha || 0) > 0) {
        g.globalAlpha = a0 * S.dirAlpha;
        g.drawImage(c, -rx * 1.08 + rx * DO[0], dy - ry * 0.92 + rx * DO[1], rx * 2.16, ry * 1.84);
      }
      g.globalAlpha = a0 * (S.alpha != null ? S.alpha : 0.68); g.drawImage(c, -rx, dy - ry, rx * 2, ry * 2);
      var K = S.core; if (K && K.alpha) { g.globalAlpha = a0 * K.alpha; g.drawImage(c, -rx * K.rx, dy - ry * K.rx, rx * K.rx * 2, ry * K.rx * 2); }
      g.globalAlpha = a0;
    }
    return true;
  }

  root.ABAnim = {
    heroRing: function () { var a = src(), G = a && a.grounding, R = G && G.heroRing; return R && R.on !== false ? R : null; },
    groundShadow: groundShadow, drawDust: drawDust, dustCount: function () { return DUST.length; },
    cfg: cfg, on: on, pose: pose, tick: tick, defer: defer, fireNow: fireNow, cancel: cancel, pending: function () { return pend ? { at: pend.at, t0: pend.t0, kind: pend.kind } : null; },
    timing: function (aps, ranged) { var c = cfg(); return timing(root.ABFeel ? ABFeel.attackPeriod(aps) : 1 / aps, ranged ? c.ranged : c.melee); },
    actionTiming: actionTiming, skillVisualStart: skillVisualStart, heading: heading, holdDir: holdDir, commitStart: commitStart, rooted: rooted, rootCancel: rootCancel, rootInfo: rootInfo, commitSecOf: commitSecOf, commitMul: commitMul, commitCancel: commitCancel, castStopStart: castStopStart, castStopCancel: castStopCancel, castStopLeft: castStopLeft, castRootStart: castRootStart, castRootTick: castRootTick, castRootInfo: castRootInfo, castStopHolds: castStopHolds, deadStopInfo: deadStopInfo, castStopInfo: castStopInfo, castStopDurationFor: castStopDurationFor, recoverWindow: recoverWindow, recoverCancel: recoverCancel, recoverStats: function () { return JSON.parse(JSON.stringify(rstats)); }, facingLocked: facingLocked, smoothDt: smoothDt, bobOf: bobOf, xform: xform, partner: partner, atlasFrame: atlasFrame, trail: trail, peek: peek, now: function () { return C; },
    stats: function () { var o = {}; for (var k in stats) o[k] = stats[k]; o.clock = C; o.pending = !!pend; return o; },
    reload: function () { CK = null; CV = null; return cfg(); }
  };
})(typeof window !== "undefined" ? window : this);
