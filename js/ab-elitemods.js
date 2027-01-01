/* Ashbound v94b (TTPC-269): Elite & Champion combat modifiers.
   Six telegraphed dark-fantasy modifiers for champions, elites, named elites and mini-bosses, layered ON TOP of the existing
   stat affixes (data/monsters.json monsterAffixes -> m.mods). New modifiers live on m.emods. All values: data/elite-mods.json.
     Ember Trail   smoldering cinder patches dropped behind the elite every 1.2s, 3.5s life, modest DoT tick, capped pool
     Frost Death   on death, a glacial ring expands for 1.1s, then bursts for moderate cold damage + brief chill
     Cinder Orbit  2 ember orbs circling at 1.6 tiles, 0.8s hit cooldown per orb
     Bulwark       golden-iron shield: -35% damage taken for 3.0s every 9.0s (never immune)
     Ash Step      dark-ember sigil beside the hero for 0.65s, then the elite blinks there (every 7.5s, respects At() collision)
     Hasted        +22% move, +20% attack speed, wind-ash trailing aura
   Scaling: Normal Act 1 = none (gentle), Normal Acts 2-4 elites 1; Nightmare elites 1, champions/named 1-2;
   White Ash & Ember Rifts elites 2 non-conflicting, champions 1-2. Dummy / town / friendly / summons never roll.
   Zone-in grace (ABGrace) blocks every modifier damage event and pauses Ash Step / Bulwark / trail triggers.
   Hooks (index.html): frame tick after ABGrace.tick -> ABEliteMods.tick(state, dt, freeze); ground pass -> ground(ctx, g, s, st);
     air pass -> air(ctx, g, s, st); mo() after ABDebuffUI.drawMon -> drawMon(ctx, m, n, sc); D() monster branch -> takenMul(t).
   Death: listens to ABBus "combat:killed". Damage goes through ASHBOUND.dealDamage so resists / DR / grace apply.
   Rendering: stamps baked once into offscreen canvases; steady-state frames only drawImage / strokes (0 re-bakes). */
(function (root) {
  "use strict";
  var TAU = Math.PI * 2;
  var IDS = ["ember_trail", "frost_death", "cinder_orbit", "bulwark", "ash_step", "hasted"];
  var stats = { bakes: 0, frames: 0, tags: 0, patches: 0, patchesDropped: 0, trailTicks: 0, trailDmg: 0, frostRings: 0, frostBursts: 0, frostHits: 0, frostDmg: 0,
    orbitHits: 0, orbitDmg: 0, bulwarkUps: 0, bulwarkBlocked: 0, ashSteps: 0, ashStepBlocked: 0, graceBlocked: 0, assigned: 0, rolls: {}, errors: 0, maxPatchPool: 0 };
  var CACHE = {};
  var PATCH = [], RINGS = [], SIGILS = [], FX = [];
  var world = null, lastT = null, clock = 0, scanT = 0, seedN = 1;
  var RM = null;

  function S() { return root.ASHBOUND && root.ASHBOUND.state; }
  function cfg() { return ((root.ASHBOUND_DATA || {}).eliteMods) || {}; }
  function md(id) { return ((cfg().mods || {})[id]) || {}; }
  function on() { return cfg().enabled !== false && root.AB_ELITEMODS_OFF !== true; }
  function lowFx() {
    var C = root.ASHBOUND_CONFIG || {}; if (C.LOW_FX) return true;
    var st = S(), s = st && st.settings;
    if (s && (s.gfx === "low" || s.particles === "low" || s.particles === "off")) return true;
    try { if (/(?:^|[?&])lowfx=1(?:&|$)/.test(location.search || "") || localStorage.getItem("ashbound.lowfx") === "1") return true; } catch (e) {}
    if (RM == null) { try { RM = !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { RM = false; } }
    return RM;
  }
  function grace() { try { return !!(root.ABGrace && root.ABGrace.active && root.ABGrace.active()); } catch (e) { return false; } }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function hash(str) { var h = 2166136261; str = String(str); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { var t = seed >>> 0; return function () { t |= 0; t = t + 1831565813 | 0; var n = Math.imul(t ^ t >>> 15, 1 | t); n = n + Math.imul(n ^ n >>> 7, 61 | n) ^ n; return ((n ^ n >>> 14) >>> 0) / 4294967296; }; }

  /* ---------- who rolls what ---------- */
  function difficultyOf(st) { return (st.player && st.player.progress && st.player.progress.difficulty) || "normal"; }
  function tierKey(st, w) { if (w && w.kind === "rift") return "rift"; var d = difficultyOf(st); return d === "kindled" || d === "whiteash" ? d : "normal"; }
  function kindOf(m) {
    if (!m || m.dummy || m.friendly || m.boss || m.npc || m.town) return null;
    if (m.rank === "elite") return (m.packId === "named" || m.packId === "mini" || m.mini || m.blurb) ? "named" : "elite";
    if (m.rank === "champion") return "champion";
    return null;
  }
  function excluded(m, w) { return !w || w.kind === "town" || !m || m.dummy || m.friendly || m.boss; }
  function countFor(st, w, kind, r) {
    var C = (cfg().counts || {}), key = tierKey(st, w), c = C[key] || C.normal || {};
    var n = c[kind] != null ? c[kind] : (c.elite || 0), mx = c[kind + "Max"];
    if (key === "normal" && (w.act || 1) <= 1 && w.kind !== "rift") n = kind === "champion" ? 0 : (c.act1Elite || 0);
    if (mx && mx > n && r() < 0.5) n = mx;
    return n | 0;
  }
  function conflicts(a, b) { var L = cfg().conflicts || []; for (var i = 0; i < L.length; i++) if ((L[i][0] === a && L[i][1] === b) || (L[i][0] === b && L[i][1] === a)) return true; return false; }
  function roll(st, w, m, force) {
    var kind = kindOf(m); if (!kind || excluded(m, w)) { m.emods = []; m._emRolled = true; return []; }
    var key = (w.id || w.zoneId || "") + "|" + (m.packId || "") + "|" + (m.packId && m.packId !== "named" && m.packId !== "mini" ? "" : m.uid) + "|" + tierKey(st, w);
    var r = rng(hash(key) ^ 0x9e3779b9);
    var n = force != null ? force : countFor(st, w, kind, r);
    var pool = IDS.slice();
    if (tierKey(st, w) === "normal" && (w.act || 1) <= 1 && w.kind !== "rift") pool = (cfg().act1SoftPool || ["hasted", "bulwark"]).slice();
    var out = [];
    while (out.length < n && pool.length) {
      var pick = pool.splice(Math.floor(r() * pool.length), 1)[0], ok = true;
      for (var i = 0; i < out.length; i++) if (conflicts(pick, out[i])) ok = false;
      if (ok) out.push(pick);
    }
    assign(m, out);
    return out;
  }
  function assign(m, ids) {
    ids = (ids || []).filter(function (x) { return IDS.indexOf(x) >= 0; });
    if (m._emHaste && ids.indexOf("hasted") < 0) { m.move = m._emBaseMove; m.aps = m._emBaseAps; m._emHaste = false; }
    if (m._em && m._em.step && m._em.step.sig) { var si = SIGILS.indexOf(m._em.step.sig); if (si >= 0) SIGILS.splice(si, 1); }
    m.emods = ids.slice(); m._emRolled = true; m._em = m._em || {};
    var E = m._em; E.trailT = 0.6 + (hash(m.uid) % 60) / 100; E.orbA = (hash(m.uid) % 628) / 100; E.orbCd = [0, 0];
    E.bwT = md("bulwark").firstAt != null ? md("bulwark").firstAt : 4; E.bwUp = 0; E.stepT = md("ash_step").firstAt != null ? md("ash_step").firstAt : 3.5; E.step = null;
    E.lx = m.x; E.ly = m.y;
    if (ids.indexOf("hasted") >= 0 && !m._emHaste) { var H = md("hasted"); m._emBaseMove = m.move; m._emBaseAps = m.aps; m.move = m.move * (H.moveMul || 1.22); m.aps = m.aps * (H.apsMul || 1.2); m._emHaste = true; }
    stats.assigned++; ids.forEach(function (x) { stats.rolls[x] = (stats.rolls[x] || 0) + 1; });
  }
  function has(m, id) { return !!(m && m.emods && m.emods.indexOf(id) >= 0); }
  function scan(st, w) {
    var ms = w.monsters || [];
    for (var i = 0; i < ms.length; i++) { var m = ms[i]; if (!m._emRolled) { if (on()) roll(st, w, m); else { m.emods = []; m._emRolled = true; } } }
  }

  /* ---------- damage ---------- */
  function dmgMulFor(st, w) {
    var mul = 1;
    try {
      var A = root.ASHBOUND, d = difficultyOf(st);
      var diffs = A && A.difficulties, dd = null;
      if (Array.isArray(diffs)) { for (var i = 0; i < diffs.length; i++) if (diffs[i] && diffs[i].id === d) dd = diffs[i]; }
      if (dd && dd.dmgMul) mul *= dd.dmgMul;
    } catch (e) {}
    return mul;
  }
  function modDamage(st, w, m, id) {
    var D = md(id).dmg || {}, avg = ((m.dmgMin || 0) + (m.dmgMax || 0)) / 2;
    var v = Math.max((D.base || 0) + (D.perMlvl || 0) * (m.mlvl || 1), (D.ofEliteHit || 0) * avg); /* elite dmgMin/Max already carry difficulty + rift damage multipliers */
    var dm = cfg().damage || {}, inRift = !!(w && (w.kind === "rift" || w.riftRun));
    var cap;
    if (inRift) {
      cap = id === "ember_trail" ? (dm.riftTrailCapLifeFrac || 0.45) : id === "cinder_orbit" ? (dm.riftOrbitCapLifeFrac || 1.1) : (dm.riftCapLifeFrac || 1.8);
    } else {
      cap = dm[id === "ember_trail" ? "trailCapLifeFrac" : "capLifeFrac"] || (id === "ember_trail" ? 0.03 : 0.12);
    }
    var life = (st.sheet && st.sheet.life) || (st.player && st.player.maxHp) || 100;
    return Math.max(1, Math.min(v, life * cap));
  }
  function hurt(st, m, id, packet) {
    if (grace()) { stats.graceBlocked++; return 0; }
    var p = st.player; if (!p || p.hp <= 0 || p.dead) return 0;
    var A = root.ASHBOUND; if (!A || !A.dealDamage) return 0;
    packet.source = "monster"; packet.sourceRef = m; packet.canMiss = false; packet.canCrit = false; packet.canLeech = false; packet.eliteMod = id; packet.attackName = (md(id) || {}).name || id; /* v94d Death Recount name */
    var before = p.hp;
    try { A.dealDamage(st, p, packet); } catch (e) { stats.errors++; }
    return Math.max(0, before - p.hp);
  }
  function takenMul(t) {
    if (!t || !t._em || !(t._em.bwUp > 0)) return 1;
    var red = md("bulwark").reduction != null ? md("bulwark").reduction : 0.35;
    stats.bulwarkBlocked++;
    return 1 - Math.min(0.8, red);
  }

  /* ---------- helpers ---------- */
  function blocked(w, x, y, r) { try { return !!(root.ASHBOUND && root.ASHBOUND.colBlocked && root.ASHBOUND.colBlocked(x, y, r)); } catch (e) { return false; } }
  function pushFx(o) { if (FX.length > 40) FX.shift(); FX.push(o); }

  /* ---------- per-elite behaviour ---------- */
  function dropPatch(w, m) {
    var M = md("ember_trail"), cap = M.maxPatches || 28, per = M.maxPerElite || 6, mine = 0, oldest = -1;
    for (var i = 0; i < PATCH.length; i++) if (PATCH[i].src === m.uid) { mine++; if (oldest < 0) oldest = i; }
    if (mine >= per && oldest >= 0) PATCH.splice(oldest, 1);
    if (PATCH.length >= cap) PATCH.shift();
    PATCH.push({ x: m.x, y: m.y, t: M.life || 3.5, max: M.life || 3.5, r: M.radius || 0.78, src: m.uid, m: m, tick: 0.15, seed: (seedN++ * 0.618) % 1 * TAU });
    stats.patchesDropped++; if (PATCH.length > stats.maxPatchPool) stats.maxPatchPool = PATCH.length;
  }
  function tickElite(st, w, m, dt, p, g) {
    var E = m._em || (m._em = {});
    if (has(m, "ember_trail")) {
      E.trailT -= dt;
      var moved = Math.hypot(m.x - (E.lx != null ? E.lx : m.x), m.y - (E.ly != null ? E.ly : m.y));
      if (E.trailT <= 0 && !g && (m.state === "chase" || moved > 0.05) && dist(m, p) < 14) { dropPatch(w, m); E.trailT = md("ember_trail").dropEvery || 1.2; }
      else if (E.trailT <= 0) E.trailT = 0.2;
    }
    E.lx = m.x; E.ly = m.y;
    if (has(m, "cinder_orbit")) {
      var O = md("cinder_orbit"), n = O.orbs || 2;
      E.orbA = (E.orbA || 0) + (lowFx() ? 0.7 : 1) * (O.spinRadPerSec || 1.05) * dt;
      for (var k = 0; k < n; k++) {
        E.orbCd[k] = Math.max(0, (E.orbCd[k] || 0) - dt);
        var a = E.orbA + k * TAU / n, ox = m.x + Math.cos(a) * (O.radius || 1.6), oy = m.y + Math.sin(a) * (O.radius || 1.6);
        if (E.orbCd[k] <= 0 && Math.hypot(p.x - ox, p.y - oy) <= (O.orbRadius || 0.36) + (p.radius || 0.34)) {
          E.orbCd[k] = O.hitCd || 0.8;
          var d = modDamage(st, w, m, "cinder_orbit");
          var got = hurt(st, m, "cinder_orbit", { fire: d, kind: "spell" });
          if (got > 0) { stats.orbitHits++; stats.orbitDmg += got; pushFx({ kind: "orbitHit", x: ox, y: oy, t: 0.3, max: 0.3 }); }
        }
      }
    }
    if (has(m, "bulwark")) {
      var B = md("bulwark");
      if (E.bwUp > 0) { E.bwUp -= dt; if (E.bwUp <= 0) { E.bwUp = 0; E.bwT = (B.period || 9) - (B.duration || 3); } }
      else if (!g) { E.bwT -= dt; if (E.bwT <= 0 && dist(m, p) < 12) { E.bwUp = B.duration || 3; stats.bulwarkUps++; pushFx({ kind: "bwUp", m: m, t: 0.45, max: 0.45 }); } }
    }
    if (has(m, "ash_step")) {
      var A = md("ash_step");
      if (E.step) {
        E.step.t -= dt;
        if (E.step.t <= 0) {
          var s = E.step; E.step = null; E.stepT = A.period || 7.5;
          var idx = SIGILS.indexOf(s.sig); if (idx >= 0) SIGILS.splice(idx, 1);
          if (!g && !blocked(w, s.x, s.y, m.radius || 0.35)) {
            pushFx({ kind: "blink", x: m.x, y: m.y, t: 0.4, max: 0.4, body: m });
            if (root.ABMonGuard) ABMonGuard.teleport(w, m, s.x, s.y); else { m.x = s.x; m.y = s.y; } m.path = null; m.facing = Math.atan2(p.y - m.y, p.x - m.x); m.state = "chase";
            pushFx({ kind: "blink", x: m.x, y: m.y, t: 0.4, max: 0.4, body: m }); stats.ashSteps++;
          } else stats.ashStepBlocked++;
        }
      } else if (!g) {
        E.stepT -= dt;
        var dd = dist(m, p);
        if (E.stepT <= 0 && m.state === "chase" && dd <= (A.triggerRange || 8) && dd >= (A.minRange || 0)) {
          var spot = null, base = Math.atan2(m.y - p.y, m.x - p.x), rr = (A.besideTiles || 1.15) + (m.radius || 0.35);
          for (var q = 0; q < 8 && !spot; q++) { var ang = base + (q % 2 ? 1 : -1) * Math.ceil(q / 2) * 0.7, sx = p.x + Math.cos(ang) * rr, sy = p.y + Math.sin(ang) * rr; if (!blocked(w, sx, sy, m.radius || 0.35)) spot = { x: sx, y: sy }; }
          if (spot) { var sig = { x: spot.x, y: spot.y, t: Math.max(1.0, A.telegraph || 1.0), max: Math.max(1.0, A.telegraph || 1.0), m: m }; SIGILS.push(sig); E.step = { x: spot.x, y: spot.y, t: Math.max(1.0, A.telegraph || 1.0), sig: sig }; }
          else { E.stepT = 1.0; stats.ashStepBlocked++; }
        } else if (E.stepT <= 0) E.stepT = 0.5;
      }
    }
  }

  function onKilled(ev) {
    try {
      var st = ev && ev.state, m = ev && ev.target; if (!st || !m || !has(m, "frost_death")) return;
      var F = md("frost_death");
      RINGS.push({ x: m.x, y: m.y, t: Math.max(1.3, F.telegraph || 1.3), max: Math.max(1.3, F.telegraph || 1.3), r: (F.radius || 2.7) * (root.ABCombat && ABCombat.windupMul ? ABCombat.windupMul("area") : 1), m: m, world: st.world, burst: 0 }); /* r466 wind-up area */
      stats.frostRings++;
    } catch (e) { stats.errors++; }
  }
  var bound = false;
  function bind() { if (!bound && root.ABBus && root.ABBus.on) { bound = true; root.ABBus.on("combat:killed", onKilled); } }

  function clearAll() { PATCH.length = 0; RINGS.length = 0; SIGILS.length = 0; FX.length = 0; }

  function tick(st, dt, freeze) {
    try {
      bind();
      st = st || S(); if (!st || !st.world || !st.player) return;
      var w = st.world;
      if (w !== world) { world = w; clearAll(); scanT = 0; }
      if (!(dt > 0)) dt = 0; if (dt > 0.1) dt = 0.1;
      scanT -= dt; if (scanT <= 0) { scan(st, w); scanT = 0.25; }
      if (freeze || st.mode !== "play") return;
      var p = st.player, g = grace(), ms = w.monsters || [], i;
      for (i = 0; i < ms.length; i++) { var m = ms[i]; if (m.dead || !m.emods || !m.emods.length || excluded(m, w)) continue; tickElite(st, w, m, dt, p, g); }
      var M = md("ember_trail");
      for (i = PATCH.length - 1; i >= 0; i--) {
        var P = PATCH[i]; P.t -= dt; if (P.t <= 0) { PATCH.splice(i, 1); continue; }
        P.tick -= dt;
        if (P.tick <= 0) {
          P.tick += M.tickEvery || 0.5;
          if (Math.hypot(p.x - P.x, p.y - P.y) <= P.r + (p.radius || 0.34) * 0.5) {
            var d = modDamage(st, w, P.m, "ember_trail");
            var got = hurt(st, P.m, "ember_trail", { fire: d, kind: "dot" });
            if (got > 0) { stats.trailTicks++; stats.trailDmg += got; }
          }
        }
      }
      for (i = RINGS.length - 1; i >= 0; i--) {
        var R = RINGS[i];
        if (R.world !== w) { RINGS.splice(i, 1); continue; }
        if (R.burst > 0) { R.burst -= dt; if (R.burst <= 0) RINGS.splice(i, 1); continue; }
        R.t -= dt;
        if (R.t <= 0) {
          R.burst = 0.45; stats.frostBursts++;
          if (Math.hypot(p.x - R.x, p.y - R.y) <= R.r + (p.radius || 0.34) * 0.5) {
            var fd = modDamage(st, w, R.m, "frost_death") * (root.ABCombat && ABCombat.windupMul ? ABCombat.windupMul("damage") : 1); /* r466 wind-up damage */
            var fg = hurt(st, R.m, "frost_death", { cold: fd, kind: "spell" });
            if (fg > 0) { stats.frostHits++; stats.frostDmg += fg; var ch = md("frost_death").chillSec || 1.6; p.slowT = Math.max(p.slowT || 0, ch); }
          }
        }
      }
      for (i = SIGILS.length - 1; i >= 0; i--) { SIGILS[i].t -= dt; if (SIGILS[i].t <= -0.05 || (SIGILS[i].m && SIGILS[i].m.dead)) SIGILS.splice(i, 1); }
      for (i = FX.length - 1; i >= 0; i--) { FX[i].t -= dt; if (FX[i].t <= 0) FX.splice(i, 1); }
    } catch (e) { stats.errors++; }
  }

  /* ---------- cached stamps ---------- */
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); stats.bakes++; return c; }
  function cached(key, fn) { var c = CACHE[key]; if (!c) c = CACHE[key] = fn(); return c; }
  function patchStamp() {
    return cached("patch", function () {
      var R = 64, c = mk(R * 2, R * 2), x = c.getContext("2d");
      var g = x.createRadialGradient(R, R, 2, R, R, R);
      g.addColorStop(0, "rgba(255,196,96,0.85)"); g.addColorStop(0.35, "rgba(232,96,28,0.62)"); g.addColorStop(0.72, "rgba(120,36,14,0.45)"); g.addColorStop(1, "rgba(30,12,6,0)");
      x.fillStyle = g; x.beginPath(); x.arc(R, R, R, 0, TAU); x.fill();
      x.fillStyle = "rgba(255,226,150,0.9)";
      for (var i = 0; i < 9; i++) { var a = i * 2.4, r = R * (0.15 + 0.55 * ((i * 37) % 10) / 10); x.beginPath(); x.arc(R + Math.cos(a) * r, R + Math.sin(a) * r, 2.2 + (i % 3), 0, TAU); x.fill(); }
      x.strokeStyle = "rgba(20,8,4,0.85)"; x.lineWidth = 3; x.beginPath(); x.arc(R, R, R * 0.86, 0, TAU); x.stroke();
      x.strokeStyle = "rgba(255,150,60,0.9)"; x.lineWidth = 1.6; x.beginPath(); x.arc(R, R, R * 0.86, 0, TAU); x.stroke();
      return c;
    });
  }
  function orbStamp() {
    return cached("orb", function () {
      var R = 32, c = mk(R * 2, R * 2), x = c.getContext("2d");
      var g = x.createRadialGradient(R, R, 1, R, R, R);
      g.addColorStop(0, "rgba(255,240,190,1)"); g.addColorStop(0.3, "rgba(255,150,50,0.95)"); g.addColorStop(0.62, "rgba(190,60,16,0.7)"); g.addColorStop(1, "rgba(60,20,8,0)");
      x.fillStyle = g; x.beginPath(); x.arc(R, R, R, 0, TAU); x.fill();
      x.strokeStyle = "rgba(18,8,4,0.95)"; x.lineWidth = 3; x.beginPath(); x.arc(R, R, R * 0.42, 0, TAU); x.stroke();
      x.fillStyle = "#ffd27a"; x.beginPath(); x.arc(R, R, R * 0.36, 0, TAU); x.fill();
      x.fillStyle = "#fff6d8"; x.beginPath(); x.arc(R - 3, R - 3, R * 0.14, 0, TAU); x.fill();
      return c;
    });
  }
  function frostStamp() {
    return cached("frost", function () {
      var R = 96, c = mk(R * 2, R * 2), x = c.getContext("2d");
      var g = x.createRadialGradient(R, R, R * 0.2, R, R, R);
      g.addColorStop(0, "rgba(190,226,250,0.0)"); g.addColorStop(0.7, "rgba(170,214,244,0.28)"); g.addColorStop(1, "rgba(220,242,255,0.55)");
      x.fillStyle = g; x.beginPath(); x.arc(R, R, R, 0, TAU); x.fill();
      x.strokeStyle = "rgba(12,22,34,0.85)"; x.lineWidth = 5; x.beginPath(); x.arc(R, R, R * 0.94, 0, TAU); x.stroke();
      x.strokeStyle = "rgba(226,244,255,0.95)"; x.lineWidth = 2.5; x.beginPath(); x.arc(R, R, R * 0.94, 0, TAU); x.stroke();
      x.strokeStyle = "rgba(200,232,252,0.8)"; x.lineWidth = 2;
      for (var i = 0; i < 12; i++) { var a = i * TAU / 12; x.beginPath(); x.moveTo(R + Math.cos(a) * R * 0.62, R + Math.sin(a) * R * 0.62); x.lineTo(R + Math.cos(a) * R * 0.92, R + Math.sin(a) * R * 0.92); x.moveTo(R + Math.cos(a) * R * 0.78, R + Math.sin(a) * R * 0.78); x.lineTo(R + Math.cos(a + 0.12) * R * 0.86, R + Math.sin(a + 0.12) * R * 0.86); x.stroke(); }
      return c;
    });
  }
  function sigilStamp() {
    return cached("sigil", function () {
      var R = 48, c = mk(R * 2, R * 2), x = c.getContext("2d");
      var g = x.createRadialGradient(R, R, 2, R, R, R);
      g.addColorStop(0, "rgba(40,10,6,0.75)"); g.addColorStop(0.75, "rgba(90,26,12,0.55)"); g.addColorStop(1, "rgba(30,10,6,0)");
      x.fillStyle = g; x.beginPath(); x.arc(R, R, R, 0, TAU); x.fill();
      x.strokeStyle = "rgba(14,6,4,0.95)"; x.lineWidth = 6; x.beginPath(); x.arc(R, R, R * 0.8, 0, TAU); x.stroke();
      x.strokeStyle = "rgba(224,104,52,0.95)"; x.lineWidth = 2.6; x.beginPath(); x.arc(R, R, R * 0.8, 0, TAU); x.stroke();
      x.strokeStyle = "rgba(255,170,90,0.9)"; x.lineWidth = 2;
      x.beginPath(); for (var i = 0; i < 6; i++) { var a = -Math.PI / 2 + i * TAU / 6; var px = R + Math.cos(a) * R * 0.56, py = R + Math.sin(a) * R * 0.56; if (i) x.lineTo(px, py); else x.moveTo(px, py); } x.closePath(); x.stroke();
      x.beginPath(); x.moveTo(R, R - R * 0.56); x.lineTo(R, R + R * 0.56); x.moveTo(R - R * 0.48, R); x.lineTo(R + R * 0.48, R); x.stroke();
      return c;
    });
  }
  function tagStamp(text, col) {
    return cached("tag:" + text, function () {
      var T = cfg().tags || {}, size = T.size || 10, font = "700 " + size + "px " + (T.font || "\"AB Cinzel\", Cinzel, serif");
      var meas = mk(4, 4).getContext("2d"); meas.font = font;
      var w = Math.ceil(meas.measureText(text).width) + 12, h = size + 7, k = 2;
      var c = mk(w * k, h * k), x = c.getContext("2d"); x.scale(k, k);
      x.fillStyle = "rgba(10,6,5,0.82)"; x.strokeStyle = "rgba(0,0,0,0.95)"; x.lineWidth = 2;
      var r = h / 2; x.beginPath(); x.moveTo(r, 1); x.lineTo(w - r, 1); x.quadraticCurveTo(w - 1, 1, w - 1, r); x.lineTo(w - 1, h - r); x.quadraticCurveTo(w - 1, h - 1, w - r, h - 1); x.lineTo(r, h - 1); x.quadraticCurveTo(1, h - 1, 1, h - r); x.lineTo(1, r); x.quadraticCurveTo(1, 1, r, 1); x.closePath(); x.fill();
      x.strokeStyle = "rgba(150,110,60,0.75)"; x.lineWidth = 1; x.stroke();
      x.font = font; x.textAlign = "center"; x.textBaseline = "middle";
      x.lineWidth = 3; x.strokeStyle = "rgba(0,0,0,0.9)"; x.strokeText(text, w / 2, h / 2 + 0.5);
      x.fillStyle = col || "#ffd9a8"; x.fillText(text, w / 2, h / 2 + 0.5);
      c._w = w; c._h = h; return c;
    });
  }
  function tagFor(m) {
    var names = m.emods.map(function (id) { return md(id).name || id; });
    var col = m.rank === "champion" ? "#cfe4ff" : "#ffd9a8";
    return tagStamp(names.join(" \u00B7 "), col);
  }

  /* ---------- drawing ---------- */
  function ground(e, g, s, st) {
    try {
      st = st || S(); if (!st || !st.world || st.world !== world) return;
      stats.frames++;
      var low = lowFx(), t = st.time || 0, i, a0 = e.globalAlpha;
      var ms = st.world.monsters || [];
      // elite ground auras (orbit ring, bulwark hex, haste swirl, frost-death hint)
      for (i = 0; i < ms.length; i++) {
        var m = ms[i]; if (m.dead || !m.emods || !m.emods.length) continue;
        var P = g(m.x, m.y), E = m._em || {};
        if (has(m, "cinder_orbit")) {
          var O = md("cinder_orbit"), rr = (O.radius || 1.6) * s;
          e.save(); e.globalAlpha = 0.55; e.strokeStyle = "rgba(20,8,4,0.8)"; e.lineWidth = 3.5; e.setLineDash([s * 0.18, s * 0.16]);
          e.beginPath(); e.ellipse(P.x, P.y, rr, rr * 0.5, 0, 0, TAU); e.stroke();
          e.globalAlpha = 0.7; e.strokeStyle = "rgba(255,140,50,0.85)"; e.lineWidth = 1.4; e.beginPath(); e.ellipse(P.x, P.y, rr, rr * 0.5, 0, 0, TAU); e.stroke(); e.restore();
        }
        if (has(m, "bulwark") && E.bwUp > 0) {
          var B = md("bulwark"), br = s * 0.95, fade = Math.min(1, E.bwUp / 0.35), pulse = low ? 1 : 1 + 0.04 * Math.sin(t * 7);
          e.save(); e.translate(P.x, P.y - s * 0.05);
          e.globalAlpha = 0.22 * fade; e.fillStyle = "#f0d58a"; e.beginPath(); e.ellipse(0, 0, br * 1.05, br * 0.55, 0, 0, TAU); e.fill();
          e.beginPath(); for (var h = 0; h < 6; h++) { var an = Math.PI / 6 + h * TAU / 6, hx = Math.cos(an) * br * 1.15 * pulse, hy = Math.sin(an) * br * 0.62 * pulse - s * 0.35; if (h) e.lineTo(hx, hy); else e.moveTo(hx, hy); } e.closePath();
          e.globalAlpha = 0.9 * fade; e.strokeStyle = "rgba(12,8,4,0.9)"; e.lineWidth = 4; e.stroke();
          e.strokeStyle = "#f4dc92"; e.lineWidth = 2; e.stroke();
          e.globalAlpha = 0.55 * fade; e.strokeStyle = "#fff4cc"; e.lineWidth = 1; e.beginPath(); e.ellipse(0, 0, br * 1.25, br * 0.64, 0, 0, TAU); e.stroke();
          e.restore();
        }
        if (has(m, "frost_death")) {
          e.save(); e.globalAlpha = 0.6; e.strokeStyle = "rgba(12,22,34,0.8)"; e.lineWidth = 3; e.beginPath(); e.ellipse(P.x, P.y, s * 0.62, s * 0.31, 0, 0, TAU); e.stroke();
          e.strokeStyle = "rgba(190,228,250,0.85)"; e.lineWidth = 1.4; e.setLineDash([s * 0.1, s * 0.08]); e.beginPath(); e.ellipse(P.x, P.y, s * 0.62, s * 0.31, 0, 0, TAU); e.stroke(); e.restore();
        }
      }
      var ps = patchStamp();
      for (i = 0; i < PATCH.length; i++) {
        var Q = PATCH[i], PP = g(Q.x, Q.y), u = Q.t / Q.max, fade2 = Math.min(1, (1 - u) * 6) * Math.min(1, u * 4 + 0.15), flick = low ? 1 : 0.88 + 0.12 * Math.sin(t * 9 + Q.seed);
        var pr = Q.r * s * 1.25;
        e.globalAlpha = a0 * 0.95 * fade2 * flick; e.drawImage(ps, PP.x - pr, PP.y - pr * 0.5, pr * 2, pr);
        stats.patches++;
      }
      var fs = frostStamp();
      for (i = 0; i < RINGS.length; i++) {
        var R = RINGS[i], RP = g(R.x, R.y), prog = R.burst > 0 ? 1 : 1 - R.t / R.max, rad = R.r * s * (0.25 + 0.75 * prog);
        if (R.burst > 0) { e.globalAlpha = a0 * (R.burst / 0.45); rad = R.r * s * (1 + 0.08 * (1 - R.burst / 0.45)); }
        else e.globalAlpha = a0 * (0.55 + 0.4 * prog);
        e.drawImage(fs, RP.x - rad, RP.y - rad * 0.5, rad * 2, rad);
        if (R.burst <= 0) { // shrinking safe-time ring: bright edge shows where the blast ends
          e.globalAlpha = a0 * 0.85; e.strokeStyle = "rgba(236,248,255,0.95)"; e.lineWidth = 2; e.beginPath(); e.ellipse(RP.x, RP.y, R.r * s, R.r * s * 0.5, 0, 0, TAU); e.stroke();
          e.strokeStyle = "rgba(10,20,32,0.8)"; e.lineWidth = 1; e.beginPath(); e.ellipse(RP.x, RP.y, R.r * s + 2, R.r * s * 0.5 + 1, 0, 0, TAU); e.stroke();
        }
      }
      var ss = sigilStamp();
      for (i = 0; i < SIGILS.length; i++) {
        var G = SIGILS[i], GP = g(G.x, G.y), sp = 1 - Math.max(0, G.t) / G.max, sr = s * (0.95 - 0.15 * sp);
        e.save(); e.translate(GP.x, GP.y); if (!low) e.rotate(sp * 1.2);
        e.globalAlpha = a0 * (0.6 + 0.4 * sp); e.drawImage(ss, -sr, -sr * 0.5, sr * 2, sr); e.restore();
        e.globalAlpha = a0 * 0.9; e.strokeStyle = "#ffb070"; e.lineWidth = 2; e.beginPath(); e.ellipse(GP.x, GP.y, s * 0.8 * (1 - sp) + 2, (s * 0.8 * (1 - sp) + 2) * 0.5, 0, 0, TAU); e.stroke();
      }
      e.globalAlpha = a0;
    } catch (err) { stats.errors++; }
  }

  function air(e, g, s, st) {
    try {
      st = st || S(); if (!st || !st.world || st.world !== world) return;
      var low = lowFx(), t = st.time || 0, a0 = e.globalAlpha, ms = st.world.monsters || [], i, k;
      var os = orbStamp();
      for (i = 0; i < ms.length; i++) {
        var m = ms[i]; if (m.dead || !m.emods || !m.emods.length) continue;
        var E = m._em || {}, P = g(m.x, m.y);
        if (has(m, "cinder_orbit")) {
          var O = md("cinder_orbit"), n = O.orbs || 2;
          for (k = 0; k < n; k++) {
            var a = (E.orbA || 0) + k * TAU / n;
            if (!low) for (var tr = 3; tr >= 1; tr--) { var ta = a - tr * 0.16, tx = m.x + Math.cos(ta) * (O.radius || 1.6), ty = m.y + Math.sin(ta) * (O.radius || 1.6), TP = g(tx, ty), tsr = s * 0.2 * (1 - tr * 0.2); e.globalAlpha = a0 * (0.32 - tr * 0.08); e.drawImage(os, TP.x - tsr, TP.y - s * 0.45 - tsr, tsr * 2, tsr * 2); }
            var ox = m.x + Math.cos(a) * (O.radius || 1.6), oy = m.y + Math.sin(a) * (O.radius || 1.6), OP = g(ox, oy), orr = s * ((O.orbRadius || 0.36) + 0.22);
            e.globalAlpha = a0 * (E.orbCd && E.orbCd[k] > 0 ? 0.7 : 1); e.drawImage(os, OP.x - orr, OP.y - s * 0.45 - orr, orr * 2, orr * 2);
          }
        }
        if (has(m, "hasted")) {
          var back = (m.facing || 0) + Math.PI, cnt = low ? 2 : 5;
          for (k = 0; k < cnt; k++) {
            var ph = ((low ? 0.3 : t * 1.6) + k / cnt) % 1, dd = 0.25 + ph * 0.9, side = Math.sin(k * 2.1 + (low ? 0 : t * 5)) * 0.22;
            var wx = m.x + Math.cos(back) * dd + Math.cos(back + Math.PI / 2) * side, wy = m.y + Math.sin(back) * dd + Math.sin(back + Math.PI / 2) * side, WP = g(wx, wy);
            e.globalAlpha = a0 * 0.55 * (1 - ph); e.fillStyle = k % 2 ? "#d8cdb4" : "#f0e8d4";
            e.beginPath(); e.ellipse(WP.x, WP.y - s * (0.25 + ph * 0.35), s * (0.12 + ph * 0.1), s * 0.05, 0, 0, TAU); e.fill();
          }
          e.globalAlpha = a0 * 0.5; e.strokeStyle = "#efe6cc"; e.lineWidth = 1.2; e.beginPath(); e.ellipse(P.x, P.y, s * 0.5, s * 0.25, 0, 0, TAU); e.stroke();
        }
      }
      for (i = 0; i < FX.length; i++) {
        var F = FX[i], u = F.t / F.max;
        if (F.kind === "blink") { var BP = g(F.x, F.y); if (F.body && root.abEnemyLift) BP = { x: BP.x, y: BP.y - root.abEnemyLift(F.body, s) }; e.globalAlpha = a0 * 0.8 * u; e.strokeStyle = "#e0804a"; e.lineWidth = 2.5; e.beginPath(); e.ellipse(BP.x, BP.y - s * 0.4, s * (0.3 + 0.5 * (1 - u)), s * (0.6 + 0.5 * (1 - u)), 0, 0, TAU); e.stroke(); }
        else if (F.kind === "orbitHit") { var HP = g(F.x, F.y); e.globalAlpha = a0 * u; e.fillStyle = "#ffd27a"; e.beginPath(); e.arc(HP.x, HP.y - s * 0.45, s * 0.3 * (1.4 - u), 0, TAU); e.fill(); }
      }
      e.globalAlpha = a0;
    } catch (err) { stats.errors++; }
  }

  /* monster hook: context translated to the monster's feet (same space as abHp / ABDebuffUI.drawMon). */
  function drawMon(e, m, n, sc) {
    try {
      if (!m || m.dead || !m.emods || !m.emods.length) return;
      var st = S(); if (!st) return;
      var h = Math.max(3, Math.round(n * 0.075)), y = -n * (m.mini ? 1.45 : 1.05) * Math.min(1.5, sc || 1) - h;
      var top = y + h + 3;
      if (m.hp < m.maxHp) top += 0; // bar shares this band; tag sits just beneath it either way
      top += 3;
      try { if (root.ABDebuffUI && root.ABDebuffUI.rects) { /* debuff icon row sits right under the bar when present */ } } catch (e) {}
      if (m._dbfRow || (m.slowT > 0) || m.poison || (m.debuffs && m.debuffs.length)) top += 11;
      var img = tagFor(m), T = cfg().tags || {}, maxW = T.maxWidth || 150, w = img._w, hh = img._h, k = w > maxW ? maxW / w : 1;
      var a0 = e.globalAlpha;
      e.globalAlpha = a0 * (st.player && root.ABSkillFx && root.ABSkillFx.plateAlpha ? Math.max(0.55, root.ABSkillFx.plateAlpha(m)) : 1);
      e.drawImage(img, -w * k / 2, top, w * k, hh * k);
      e.globalAlpha = a0;
      stats.tags++;
      m._emTagBox = { y: top, h: hh * k, w: w * k };
    } catch (err) { stats.errors++; }
  }

  /* top nameplate: existing stat affix names + new modifier names */
  function plateExtra(m) { try { return m && m.emods && m.emods.length ? m.emods.map(function (id) { return md(id).name || id; }) : []; } catch (e) { return []; } }

  function setMods(uid, ids) { var st = S(); if (!st || !st.world) return null; var m = (st.world.monsters || []).find(function (x) { return x.uid === uid; }); if (!m) return null; assign(m, ids); return m.emods.slice(); }
  function rescan() { var st = S(); if (st && st.world) { (st.world.monsters || []).forEach(function (m) { m._emRolled = false; }); scan(st, st.world); } }
  function info() {
    var st = S(), w = st && st.world; if (!w) return null;
    return { world: w.id, kind: w.kind, act: w.act, tier: tierKey(st, w), grace: grace(), patches: PATCH.length, rings: RINGS.map(function (r) { return { x: r.x, y: r.y, t: r.t, burst: r.burst, r: r.r }; }), sigils: SIGILS.length,
      elites: (w.monsters || []).filter(function (m) { return kindOf(m); }).map(function (m) { return { uid: m.uid, name: m.name, rank: m.rank, kind: kindOf(m), pack: m.packId, mods: m.mods, emods: m.emods || null, dead: !!m.dead, x: m.x, y: m.y, hp: m.hp, maxHp: m.maxHp, move: m.move, aps: m.aps, bw: m._em ? m._em.bwUp : 0, step: m._em && m._em.step ? { x: m._em.step.x, y: m._em.step.y } : null, dummy: !!m.dummy, mlvl: m.mlvl, dmg: [m.dmgMin, m.dmgMax], tag: m._emTagBox || null }; }) };
  }

  root.ABEliteMods = { sigils: function () { return SIGILS.map(function (g) { return { x: g.x, y: g.y, t: g.t }; }); }, tick: tick, ground: ground, air: air, drawMon: drawMon, takenMul: takenMul, plateExtra: plateExtra, setMods: setMods, rescan: rescan, info: info,
    stats: function () { return JSON.parse(JSON.stringify(stats)); }, resetStats: function () { for (var k in stats) { if (typeof stats[k] === "number") stats[k] = 0; else if (k === "rolls") stats[k] = {}; } },
    clear: clearAll, ids: function () { return IDS.slice(); }, cfg: cfg, lowFx: lowFx, damageOf: function (m, id) { var st = S(); return modDamage(st, st.world, m, id); }, kindOf: kindOf,
    patches: function () { return PATCH.map(function (p) { return { x: p.x, y: p.y, t: p.t, r: p.r }; }); }, cacheSize: function () { return Object.keys(CACHE).length; } };
})(typeof window !== "undefined" ? window : self);
