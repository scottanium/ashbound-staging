// v94b N-BossPhaseRework + N-VibrantColorPass: Data-driven multi-phase Act Boss encounters
// & Colossal Mael Phase 3 (Belial-inspired) climax.
// All tuning, thresholds, palettes, telegraph windows & damage scales live in data/boss-phases.json.
(function (root) {
  "use strict";

  var TAU = Math.PI * 2;
  var bossStates = new WeakMap(); // ent -> runtime encounter state
  var activeSweeps = [];          // { x, y, boss, bossId, angle0, angle1, t, dur, range, width, damage, tickCd, hitCd, world, rgb }
  var pendingSpawns = [];         // { delay, world, boss, fn }
  var phaseBanner = null;         // { text, sub, rgb, hot, t, dur, world }
  var host = { dealDamage: null, spawnAdd: null, randRange: null, moveEnt: null };

  var STATS = {
    phaseTransitions: 0,
    attacksFired: 0,
    colossalEntries: 0,
    fistSlams: 0,
    meteorBarrages: 0,
    sweepsStarted: 0,
    chimeHits: 0,
    meleeSwings: 0,
    telegraphStarts: 0,
    byBoss: {}
  };

  function attach(h) {
    if (!h) return;
    if (h.dealDamage) host.dealDamage = h.dealDamage;
    if (h.spawnAdd) host.spawnAdd = h.spawnAdd;
    if (h.randRange) host.randRange = h.randRange;
    if (h.moveEnt) host.moveEnt = h.moveEnt;
    if (h.meleeHit) host.meleeHit = h.meleeHit; if (h.bossTeleCap) host.bossTeleCap = h.bossTeleCap;
  }

  /* r420 N-ActBossesClunkyWeak: encounter pacing (data/boss-phases.json "encounter"). */
  function encCfg() {
    var b = root.ASHBOUND_DATA && root.ASHBOUND_DATA.bossPhases;
    var e = b && b.encounter;
    if (!e || e.enabled === false) return null;
    return e;
  }
  /* r433 N-BossTelegraphRework: wind-up pacing (encounter.telegraphPacing). */
  function paceCfg() {
    var e = encCfg();
    var p = e && e.telegraphPacing;
    return p && p.enabled !== false ? p : null;
  }
  function ownBusy(st, ent) {
    var tl = (st && st.telegraphs) || [];
    for (var i = 0; i < tl.length; i++) { var t = tl[i]; if (t && t.src === ent && t.t > 0 && t.type !== "hold") return true; }
    for (var j = 0; j < pendingSpawns.length; j++) if (pendingSpawns[j].boss === ent) return true;
    return false;
  }
  function markTele(ent, gap) {
    ent._tgGap = Math.max(ent._tgGap || 0, gap);
    STATS.telegraphStarts++;
  }

  function cfgFor(entOrId) {
    var id = typeof entOrId === "string" ? entOrId : (entOrId && (entOrId.defId || entOrId.bossId));
    if (!id) return null;
    var bp = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.bossPhases && root.ASHBOUND_DATA.bossPhases.bosses);
    return (bp && bp[id]) || null;
  }

  function totalPhases(entOrId) {
    var cfg = cfgFor(entOrId);
    return (cfg && cfg.phases && cfg.phases.length) ? cfg.phases.length : 1;
  }

  function perPhaseHpMul(entOrId) {
    var cfg = cfgFor(entOrId);
    if (!cfg || !cfg.fullBarPhases) return 1;
    var m = cfg.perPhaseHpMul;
    return (typeof m === "number" && m > 0) ? m : 1;
  }

  function phaseOf(ent) {
    if (!ent) return 1;
    var cfg = cfgFor(ent);
    if (cfg && cfg.fullBarPhases && cfg.phases && cfg.phases.length) {
      var cur = ent.bossPhase || 1;
      return Math.max(1, Math.min(cfg.phases.length, cur));
    }
    if (root.ABBossFx && root.ABBossFx.phaseOf) return root.ABBossFx.phaseOf(ent);
    if (!ent.maxHp) return 1;
    var pct = Math.max(0, Math.min(1, (ent.hp || 0) / Math.max(1, ent.maxHp)));
    if (cfg && cfg.phases) {
      for (var i = cfg.phases.length - 1; i >= 0; i--) {
        if (i === 0) return cfg.phases[0].phase || 1;
        if (pct <= cfg.phases[i - 1].minHpPct) return cfg.phases[i].phase || (i + 1);
      }
    }
    return 1;
  }

  function phaseObjOf(ent) {
    var cfg = cfgFor(ent);
    if (!cfg || !cfg.phases) return null;
    var ph = phaseOf(ent);
    return cfg.phases.find(function (p) { return p.phase === ph; }) || cfg.phases[0] || null;
  }

  function cleanseAll(ent) {
    if (!ent) return;
    ent._abPs = null;
    ent.poison = null;
    ent._abSpit = 0;
    ent.slowT = 0;
    ent.hexT = 0;
    ent.stunT = 0;
    ent.chillT = 0;
    ent.freezeT = 0;
    ent._abFrozenT = 0;
    ent._r442Bleed = null;
    ent.bleed = null;
    ent.burn = null;
    ent._abBurn = null;
    ent._abShock = 0;
    ent.shred = 0;
    ent._fbT = 0;
    ent._fbMul = 1;
    ent._abMarks = 0;
    ent.marks = 0;
    ent.tauntT = 0;
    ent._htTaunt = 0;
    ent._abCurse = null;
    ent._abVuln = 0;
    STATS.phaseCleanses = (STATS.phaseCleanses || 0) + 1;
  }

  function cancelBossHazards(st, ent) {
    if (!ent) return;
    ent.telegraph = null;
    ent.swing = 0;
    if (st && Array.isArray(st.telegraphs)) {
      for (var i = st.telegraphs.length - 1; i >= 0; i--) {
        if (st.telegraphs[i] && st.telegraphs[i].src === ent) st.telegraphs.splice(i, 1);
      }
    }
    for (var j = pendingSpawns.length - 1; j >= 0; j--) {
      if (pendingSpawns[j] && pendingSpawns[j].boss === ent) pendingSpawns.splice(j, 1);
    }
    for (var k = activeSweeps.length - 1; k >= 0; k--) {
      if (activeSweeps[k] && activeSweeps[k].boss === ent) activeSweeps.splice(k, 1);
    }
  }

  function baseDmg(ent, mul) {
    var lo = ent.dmgMin || 18, hi = ent.dmgMax || 30;
    var roll = host.randRange ? host.randRange(lo, hi) : (lo + Math.random() * (hi - lo));
    return Math.max(4, Math.round(roll * (mul || 1)));
  }

  function dmgPacket(ent, mul, element) {
    var tr = ent && ent.bossTeleRatio > 0 ? ent.bossTeleRatio : 1; /* r382: separate telegraph multiplier (spawned dmg carries the melee one) */
    var pObj = phaseObjOf(ent);
    var pm = (pObj && typeof pObj.dmgMul === "number" && pObj.dmgMul > 0) ? pObj.dmgMul : 1;
    var effMul = (mul || 1) * pm * (tr !== 1 ? tr : 1);
    var amt = baseDmg(ent, effMul);
    var pk = {};
    if (element === "fire") { pk.fire = Math.round(amt * 0.72); pk.phys = Math.round(amt * 0.28); }
    else if (element === "cold") { pk.cold = Math.round(amt * 0.72); pk.phys = Math.round(amt * 0.28); }
    else if (element === "poison") { pk.poison = Math.round(amt * 0.70); pk.phys = Math.round(amt * 0.30); }
    else if (element === "light") { pk.light = Math.round(amt * 0.75); pk.phys = Math.round(amt * 0.25); }
    else { pk.phys = amt; }
    return pk;
  }

  function ensureState(ent, cfg) {
    var bs = bossStates.get(ent);
    if (!bs) {
      bs = {
        phase: 1,
        cds: {},
        summoned: {},
        escortDone: false,
        colossalIdx: 0,
        slamVariant: 0,
        sweepDir: 1,
        cycleCd: 1.6,
        chimeAngle: 0,
        chimeHitCd: 0,
        baseMove: ent.move || 2.0,
        baseRadius: ent.radius || 1.0,
        pose: { kind: "idle", t: 0, dur: 0, side: "both", targetX: 12, targetY: 9 }
      };
      bossStates.set(ent, bs);
    }
    return bs;
  }

  function showBanner(st, text, sub, cfg) {
    if (!text) return;
    var pal = (cfg && cfg.palette) || {};
    phaseBanner = {
      text: text,
      sub: sub || "",
      rgb: pal.primary || "255,42,75",
      hot: pal.hot || "255,214,88",
      t: 0,
      dur: 2.6,
      world: st && st.world
    };
  }

  function addShake(st, amt) {
    if (!st || !amt) return;
    st.shake = Math.max(st.shake || 0, amt);
  }

  function applyDamage(st, target, pkt) {
    if (!st || !target) return;
    if (host.dealDamage) {
      host.dealDamage(st, target, pkt);
    } else if (root.ASHBOUND && root.ASHBOUND.dealDamage) {
      root.ASHBOUND.dealDamage(st, target, pkt);
    }
  }

  function spawnAdds(st, ent, spec) {
    if (!spec || !st || !st.world || !host.spawnAdd) return;
    var count = spec.count || 2;
    for (var i = 0; i < count; i++) {
      var a = (i / count) * TAU + 0.5;
      host.spawnAdd(st, ent, spec.id, ent.x + Math.cos(a) * 1.8, ent.y + Math.sin(a) * 1.8);
    }
    if (spec.toast && st.toasts) {
      st.toasts.push({ text: spec.toast, t: 2.4, kind: "bad" });
    }
  }

  function enterPhase(st, ent, cfg, bs, newPhase) {
    var pObj = (cfg.phases || []).find(function (p) { return p.phase === newPhase; });
    bs.phase = newPhase;
    ent.bossPhase = newPhase;
    STATS.phaseTransitions++;
    STATS.byBoss[cfg.id] = (STATS.byBoss[cfg.id] || 0) + 1;

    if (pObj && pObj.moveMul && !pObj.colossal) {
      ent.move = bs.baseMove * pObj.moveMul;
    }
    if (pObj && pObj.banner) {
      showBanner(st, pObj.banner, pObj.sublabel || "", cfg);
    }
    if (pObj && pObj.toast && st.toasts) {
      st.toasts.push({ text: pObj.toast, t: 2.8, kind: "bad" });
    }
    // TTPC-319 N-MaelFinalBossFightAndPhase2Underwhelming: purge runaway debuff/poison stacks on phase shift
    if (pObj && pObj.phasePurge) {
      if (ent._abSpit) ent._abSpit = 0;
      if (ent.slowT) ent.slowT = 0;
      if (ent.hexT) ent.hexT = 0;
      if (Array.isArray(ent._abPs) && ent._abPs.length > 0) {
        var keep = Math.max(0, Math.floor(ent._abPs.length * (pObj.keepPoisonFrac != null ? pObj.keepPoisonFrac : 0.35)));
        ent._abPs.length = keep;
      }
      if (ent.poison && ent.poison.dps) ent.poison.dps *= (pObj.keepPoisonFrac != null ? pObj.keepPoisonFrac : 0.35);
      STATS.phasePurges = (STATS.phasePurges || 0) + 1;
    }
    if (pObj && pObj.phaseBurst && st && st.telegraphs) {
      var pb = pObj.phaseBurst;
      var pw = Math.max(1.25, pb.windup || 1.25);
      /* r433: the phase burst is a wind-up too; it waits out the gap after the last one and starts a new gap */
      var pcB = paceCfg();
      var burstFn = function () {
      if (pcB) markTele(ent, pcB.gap || 5.5);
      st.telegraphs.push({
        type: "circle", boss: true, bossId: cfg.id, src: ent, name: pb.name || "Phase Nova",
        x: ent.x, y: ent.y, radius: pb.radius || 4.4,
        t: pw, max: pw,
        rgb: (cfg.palette && cfg.palette.secondary) || "194,77,255",
        hotRgb: (cfg.palette && cfg.palette.hot) || "255,214,88",
        damage: dmgPacket(ent, pb.dmgMul || 0.9, pb.element || "fire"),
        shake: pb.shake || 0.32,
        abKey: "phaseBurst"
      });
      };
      var burstWait = pcB ? Math.max(0, ent._tgGap || 0) : 0;
      if (burstWait > 0.05) pendingSpawns.push({ delay: burstWait, world: st.world, boss: ent, fn: burstFn }); else burstFn();
    }
    if (pObj && pObj.summonOnce && !bs.summoned[newPhase]) {
      bs.summoned[newPhase] = true;
      spawnAdds(st, ent, pObj.summonOnce);
    }
    if (root.ABBossFx && root.ABBossFx.checkPhase) {
      root.ABBossFx.checkPhase(ent, st);
    }
    addShake(st, pObj && pObj.colossal ? 0.52 : 0.30);
    /* r420: a phase change opens with the new phase's signature attack shortly after the shield beat */
    var encP = encCfg();
    if (encP && pObj && !pObj.colossal) {
      var open = encP.phaseOpen != null ? encP.phaseOpen : 0.45;
      var atks = pObj.attacks || [];
      for (var oi = 0; oi < atks.length; oi++) bs.cds[atks[oi]] = open + oi * 0.9;
      bs.strafeDir = bs.strafeDir || (Math.random() < 0.5 ? 1 : -1);
    }
    if (encP && root.ABBossFx && root.ABBossFx.triggerShockwave && root.ABBossFx.themeFor && !(pObj && pObj.colossal)) {
      try { root.ABBossFx.triggerShockwave(st, ent.x, ent.y, 4.6, 0.8, root.ABBossFx.themeFor(ent), 3, true); } catch (e) {}
    }

    // Phase 3 Colossal True Form (Mael, Belial-style)
    if (pObj && pObj.colossal) {
      ent.colossal = true;
      ent.telegraph = null;
      var anc = pObj.anchor || { x: 12.0, y: 4.2 };
      ent.colossalAnchor = { x: anc.x, y: anc.y };
      ent.x = anc.x;
      ent.y = anc.y;
      ent.radius = pObj.colossalRadius || 1.9;
      ent.facing = Math.PI * 0.5;
      bs.cycleCd = 1.1; // start first colossal attack promptly
      bs.colossalIdx = 0;
      bs.pose = { kind: "rise", t: 0, dur: 1.0, side: "both", targetX: anc.x, targetY: anc.y + 4 };
      STATS.colossalEntries++;
      // Ensure player is not stuck inside the colossal footprint
      if (st.player) {
        var dx = st.player.x - anc.x, dy = st.player.y - anc.y;
        var dist = Math.hypot(dx, dy);
        if (dist < ent.radius + 1.2) {
          st.player.y = Math.max(st.player.y, anc.y + ent.radius + 1.5);
        }
      }
      if (root.ABBossFx && root.ABBossFx.triggerShockwave) {
        var th = root.ABBossFx.themeFor(ent);
        root.ABBossFx.triggerShockwave(st, anc.x, anc.y, 6.2, 0.95, th, 3, true);
        root.ABBossFx.spawnSparks(st, anc.x, anc.y, 32, th, 1.7);
      }
    }
  }

  // ---- Ability launchers ----
  function fireAbility(st, ent, cfg, bs, abKey) {
    var ab = cfg.abilities && cfg.abilities[abKey];
    var p = st.player;
    if (!ab || !p) return false;
    var bossId = cfg.id;
    var ang = Math.atan2(p.y - ent.y, p.x - ent.x);
    ent.facing = ang;
    STATS.attacksFired++;

    if (ab.type === "line") {
      // Veyra Dash-Cleave: crisp ground lane, dashes on impact
      st.telegraphs.push({
        type: "line", boss: true, bossId: bossId, src: ent, name: (typeof ab !== "undefined" && ab && ab.name) || undefined,
        x: ent.x, y: ent.y, angle: ang,
        len: ab.len || 5.4, width: ab.width || 1.55,
        t: Math.max(1.25, ab.windup || 1.25), max: Math.max(1.25, ab.windup || 1.25),
        damage: dmgPacket(ent, ab.dmgMul, ab.element),
        dashDistance: ab.dashDistance || 0,
        shake: ab.shake || 0.22,
        abKey: abKey
      });
      return true;
    }

    if (ab.type === "circle") {
      var tx = abKey === "brineGeyser" ? p.x : ent.x;
      var ty = abKey === "brineGeyser" ? p.y : ent.y;
      st.telegraphs.push({
        type: "circle", boss: true, bossId: bossId, src: ent, name: (typeof ab !== "undefined" && ab && ab.name) || undefined,
        x: tx, y: ty, radius: ab.radius || 2.2,
        t: Math.max(1.25, ab.windup || 1.25), max: Math.max(1.25, ab.windup || 1.25),
        slow: ab.slow || 0,
        damage: dmgPacket(ent, ab.dmgMul, ab.element),
        shake: ab.shake || 0.22,
        abKey: abKey
      });
      return true;
    }

    if (ab.type === "cone") {
      st.telegraphs.push({
        type: "cone", boss: true, bossId: bossId, src: ent, name: (typeof ab !== "undefined" && ab && ab.name) || undefined,
        x: ent.x, y: ent.y, angle: ang,
        cone: ab.cone || 1.0, range: ab.range || 4.8,
        t: Math.max(1.25, ab.windup || 1.25), max: Math.max(1.25, ab.windup || 1.25),
        slow: ab.slow || 0,
        damage: dmgPacket(ent, ab.dmgMul, ab.element),
        shake: ab.shake || 0.20,
        abKey: abKey
      });
      return true;
    }

    if (ab.type === "cross") {
      // Morra Phase 2: Intersecting surge lines centered on player
      var cx = p.x, cy = p.y;
      var baseA = (Math.random() < 0.5 ? 0 : Math.PI * 0.25);
      var halfLen = (ab.len || 9.0) * 0.5;
      for (var ci = 0; ci < 2; ci++) {
        var la = baseA + ci * (Math.PI * 0.5);
        st.telegraphs.push({
          type: "line", boss: true, bossId: bossId, src: ent, name: (typeof ab !== "undefined" && ab && ab.name) || undefined,
          x: cx - Math.cos(la) * halfLen,
          y: cy - Math.sin(la) * halfLen,
          angle: la,
          len: ab.len || 9.0, width: ab.width || 1.35,
          t: Math.max(1.25, ab.windup || 1.25), max: Math.max(1.25, ab.windup || 1.25),
          damage: dmgPacket(ent, ab.dmgMul, ab.element),
          shake: ab.shake || 0.24,
          abKey: abKey
        });
      }
      return true;
    }

    if (ab.type === "ring") {
      if (Array.isArray(ab.rings) && ab.rings.length) {
        // Veyra Phase 2: Staggered expanding ember-bloom rings with safe gaps
        var gapA = ang + (Math.random() < 0.5 ? 0.55 : -0.55);
        ab.rings.forEach(function (rg, idx) {
          var spawnRing = function () {
            if (ent.dead) return;
            st.telegraphs.push({
              type: "ring", boss: true, bossId: bossId, src: ent, name: (typeof ab !== "undefined" && ab && ab.name) || undefined,
              x: ent.x, y: ent.y,
              innerRadius: rg.innerRadius || 1.3,
              radius: rg.outerRadius || 3.2,
              gapAngle: gapA + idx * 0.65,
              gapWidth: rg.gapWidth || 1.18,
              t: Math.max(1.25, rg.windup || 1.25), max: Math.max(1.25, rg.windup || 1.25),
              damage: dmgPacket(ent, ab.dmgMul, ab.element),
              shake: ab.shake || 0.22,
              abKey: abKey
            });
          };
          if (rg.delay && rg.delay > 0) {
            pendingSpawns.push({ delay: rg.delay, world: st.world, boss: ent, fn: spawnRing });
          } else {
            spawnRing();
          }
        });
      } else {
        // Sallow Resonance Ring / Harmonic Safe Dome / Mael Ascendant Ring
        var rx = ab.safeDome ? ent.x : ent.x;
        var ry = ab.safeDome ? ent.y : ent.y;
        st.telegraphs.push({
          type: "ring", boss: true, bossId: bossId, src: ent, name: (typeof ab !== "undefined" && ab && ab.name) || undefined,
          x: rx, y: ry,
          innerRadius: ab.innerRadius || 1.6,
          radius: ab.outerRadius || 4.2,
          safeDome: !!ab.safeDome,
          rgb: bossId === "mael" ? "194,77,255" : null,
          t: Math.max(1.25, ab.windup || 1.25), max: Math.max(1.25, ab.windup || 1.25),
          damage: dmgPacket(ent, ab.dmgMul, ab.element),
          shake: ab.shake || 0.25,
          abKey: abKey
        });
      }
      return true;
    }

    var ENC = encCfg();
    if (ab.type === "volley" && ENC && ENC.volleyRework !== false && bossId === "sallow") {
      /* r420: Sallow "Gilded Volley" -> "Gilded Chime March": five chime strikes march from Sallow
         through the hero's spot, one after another. Step out of the lane sideways. */
      var nC = ab.marchCount || 5, gapC = ab.marchGap || 1.45, radC = ab.marchRadius || 1.2;
      var stagC = ab.marchStagger || 0.26;
      var wC = Math.max(1.25, ab.windup || 1.25);
      for (var ci2 = 0; ci2 < nC; ci2++) {
        (function (idx) {
          var dist = 1.1 + idx * gapC;
          var fn = function () {
            if (ent.dead) return;
            st.telegraphs.push({
              type: "circle", boss: true, bossId: bossId, src: ent, name: ab.name || "Gilded Volley",
              x: ent.x + Math.cos(ang) * dist, y: ent.y + Math.sin(ang) * dist,
              radius: radC, t: wC, max: wC,
              rgb: "255,214,72", hotRgb: "255,248,196",
              damage: dmgPacket(ent, ab.dmgMul, ab.element),
              shake: 0.14, abKey: abKey, march: idx
            });
          };
          if (idx === 0) fn(); else pendingSpawns.push({ delay: idx * stagC, world: st.world, boss: ent, fn: fn });
        })(ci2);
      }
      return true;
    }
    if (ab.type === "volley" && ENC && ENC.volleyRework !== false && bossId === "mael") {
      /* r420: Mael "Orb Volley" -> "Crown of Cinders": a ring of fire erupts around the hero's spot with one
         safe opening, then the hero's own spot bursts a moment later. Step out through the opening. */
      var wM = Math.max(1.25, ab.windup || 1.25);
      var gapM = ang + Math.PI + (Math.random() < 0.5 ? 0.5 : -0.5);
      var pxM = p.x, pyM = p.y;
      st.telegraphs.push({
        type: "ring", boss: true, bossId: bossId, src: ent, name: ab.name || "Orb Volley",
        x: pxM, y: pyM, innerRadius: 1.25, radius: 3.3,
        gapAngle: gapM, gapWidth: 1.25,
        t: wM, max: wM,
        rgb: "214,96,255", hotRgb: "255,214,120",
        damage: dmgPacket(ent, ab.dmgMul, ab.element),
        shake: 0.22, abKey: abKey
      });
      pendingSpawns.push({ delay: 0.6, world: st.world, boss: ent, fn: function () {
        if (ent.dead) return;
        st.telegraphs.push({
          type: "circle", boss: true, bossId: bossId, src: ent, name: ab.name || "Orb Volley",
          x: pxM, y: pyM, radius: 1.35, t: wM, max: wM,
          rgb: "255,120,40", hotRgb: "255,226,120",
          damage: dmgPacket(ent, ab.dmgMul, ab.element),
          shake: 0.2, abKey: abKey
        });
      } });
      return true;
    }

    if (ab.type === "volley") {
      var cnt = ab.count || 3;
      var sp = ab.spread || 0.28;
      var spd = ab.speed || 5.6;
      var half = (cnt - 1) * 0.5;
      for (var vi = 0; vi < cnt; vi++) {
        var va = ang + (vi - half) * sp;
        st.projectiles.push({
          x: ent.x + Math.cos(va) * 0.6,
          y: ent.y + Math.sin(va) * 0.6,
          vx: Math.cos(va) * spd,
          vy: Math.sin(va) * spd,
          radius: 0.22,
          life: 2.2,
          color: ab.color || "#ffd84d",
          owner: "monster",
          sourceRef: ent,
          damage: Object.assign({ kind: "spell", source: "monster", sourceRef: ent, canMiss: false, canBlock: true }, dmgPacket(ent, ab.dmgMul, ab.element))
        });
      }
      return true;
    }

    // ---- Colossal Mael Phase 3 Attacks ----
    if (ab.type === "colossalSlam") {
      var variants = ["left", "right", "double"];
      var side = variants[bs.slamVariant % 3];
      bs.slamVariant++;
      STATS.fistSlams++;
      var wind = Math.max(1.25, ab.windup || 1.25);
      var px = Math.max(4.5, Math.min(19.5, p.x));
      var py = Math.max(6.4, Math.min(14.5, p.y));
      bs.pose = { kind: side === "left" ? "leftSlam" : side === "right" ? "rightSlam" : "doubleSlam", t: 0, dur: wind + 0.45, side: side, targetX: px, targetY: py };

      if (side === "double") {
        var offsets = [-2.2, 2.2];
        offsets.forEach(function (ox) {
          st.telegraphs.push({
            type: "circle", boss: true, bossId: bossId, src: ent, name: (typeof ab !== "undefined" && ab && ab.name) || undefined,
            x: Math.max(3.5, Math.min(20.5, px + ox)),
            y: py,
            radius: ab.radius || 2.35,
            t: wind, max: wind,
            rgb: "255,62,82", hotRgb: "255,222,92",
            damage: dmgPacket(ent, ab.dmgMul, ab.element),
            shake: ab.shake || 0.38,
            colossalAttack: "doubleSlam",
            abKey: abKey
          });
        });
      } else {
        st.telegraphs.push({
          type: "circle", boss: true, bossId: bossId, src: ent, name: (typeof ab !== "undefined" && ab && ab.name) || undefined,
          x: px, y: py,
          radius: ab.radius || 2.35,
          t: wind, max: wind,
          rgb: side === "left" ? "255,48,88" : "255,176,44",
          hotRgb: "255,232,118",
          damage: dmgPacket(ent, ab.dmgMul, ab.element),
          shake: ab.shake || 0.34,
          colossalAttack: side + "Slam",
          abKey: abKey
        });
      }
      return true;
    }

    if (ab.type === "meteorBarrage") {
      STATS.meteorBarrages++;
      var count = ab.count || 6;
      var stagger = ab.stagger || 0.28;
      var windM = Math.max(1.25, ab.windup || 1.25);
      var colors = ab.colors || ["22,235,128", "255,204,56", "255,46,84"];
      bs.pose = { kind: "meteor", t: 0, dur: count * stagger + windM, side: "both", targetX: p.x, targetY: p.y };

      for (var mi = 0; mi < count; mi++) {
        (function (idx) {
          var delay = idx * stagger;
          var rgb = colors[idx % colors.length];
          var spawnM = function () {
            if (ent.dead) return;
            var mx, my;
            if (idx === 0 || idx === 3) {
              mx = Math.max(3.5, Math.min(20.5, st.player.x + (Math.random() - 0.5) * 1.4));
              my = Math.max(6.2, Math.min(14.8, st.player.y + (Math.random() - 0.5) * 1.4));
            } else {
              mx = 5.0 + ((idx * 3.1 + Math.random() * 2.4) % 14.0);
              my = 6.6 + ((idx * 2.3 + Math.random() * 2.0) % 7.8);
            }
            st.telegraphs.push({
              type: "circle", boss: true, bossId: bossId, src: ent, name: (typeof ab !== "undefined" && ab && ab.name) || undefined,
              x: mx, y: my,
              radius: ab.radius || 1.65,
              t: windM, max: windM,
              rgb: rgb, hotRgb: "255,244,160",
              damage: dmgPacket(ent, ab.dmgMul, ab.element),
              shake: ab.shake || 0.22,
              colossalAttack: "meteor",
              abKey: abKey
            });
          };
          if (delay <= 0) spawnM();
          else pendingSpawns.push({ delay: delay, world: st.world, boss: ent, fn: spawnM });
        })(mi);
      }
      return true;
    }

    if (ab.type === "sweep") {
      STATS.sweepsStarted++;
      var dir = bs.sweepDir;
      bs.sweepDir = -bs.sweepDir;
      var a0 = dir > 0 ? (ab.arcStart || 0.52) : (ab.arcEnd || 2.62);
      var a1 = dir > 0 ? (ab.arcEnd || 2.62) : (ab.arcStart || 0.52);
      var windS = Math.max(1.25, ab.windup || 1.25);
      var durS = ab.sweepDur || 2.1;
      bs.pose = { kind: "breath", t: 0, dur: windS + durS, side: "both", targetX: p.x, targetY: p.y };

      st.telegraphs.push({
        type: "sweep", boss: true, bossId: bossId, src: ent, name: (typeof ab !== "undefined" && ab && ab.name) || undefined,
        x: ent.x, y: ent.y + 0.6,
        angle0: a0, angle1: a1,
        range: ab.range || 10.8,
        width: ab.width || 1.35,
        sweepDur: durS,
        tickCd: ab.tickCd || 0.45,
        t: windS, max: windS,
        rgb: "255,66,94", hotRgb: "255,230,104",
        damage: dmgPacket(ent, ab.dmgMul, ab.element),
        shake: ab.shake || 0.28,
        colossalAttack: "sweep",
        abKey: abKey
      });
      return true;
    }

    return false;
  }


  // ---- r461 N-BossPhases (Scott t2494u): full-bar multi-phase transforms + legacy HP gate ----
  function gateCfg() { var b = root.ASHBOUND_DATA && root.ASHBOUND_DATA.bossPhases; return (b && b.phaseGate) || { enabled: true, mode: "fullBar", sec: 2.0, transformSec: 2.0 }; }
  function gateActive(ent) { return !!(ent && (ent._pgT > 0 || ent._phaseTrans)); }
  function isTransforming(ent) { return !!(ent && ent._phaseTrans && ent._pgT > 0); }

  function startTransform(st, ent, cfg, nextPhase) {
    var g = gateCfg();
    var dur = Math.max(0.2, +(g.transformSec || g.sec) || 2.0);
    ent._pgT = dur;
    ent._pgPhase = nextPhase;
    ent._phaseTrans = { dur: dur, t: dur, nextPhase: nextPhase, sparkCd: 0 };
    cleanseAll(ent);
    cancelBossHazards(st, ent);
    STATS.phaseGates = (STATS.phaseGates || 0) + 1;
    var pObj = (cfg && cfg.phases) ? cfg.phases.find(function (p) { return p.phase === nextPhase; }) : null;
    if (st && pObj && pObj.banner) showBanner(st, pObj.banner, pObj.sublabel || "", cfg);
    if (st) addShake(st, pObj && pObj.colossal ? 0.45 : 0.28);
    if (st && root.ABBossFx && root.ABBossFx.themeFor) {
      var th = root.ABBossFx.themeFor(ent);
      try {
        if (root.ABBossFx.triggerShockwave) root.ABBossFx.triggerShockwave(st, ent.x, ent.y, 4.4, 0.85, th, 3, true);
        if (root.ABBossFx.spawnSparks) root.ABBossFx.spawnSparks(st, ent.x, ent.y, 18, th, 1.35);
      } catch (e) {}
    }
  }

  function tryPhaseTransform(st, ent) {
    if (!ent || ent.dead || ent.riftSig) return false;
    var cfg = cfgFor(ent);
    if (!cfg || !cfg.fullBarPhases || !cfg.phases || cfg.phases.length < 2) return false;
    var cur = phaseOf(ent);
    if (cur >= cfg.phases.length) return false;
    if (!ent._phaseTrans) startTransform(st || (root.ASHBOUND && root.ASHBOUND.state), ent, cfg, cur + 1);
    ent.hp = Math.max(1, ent.hp || 1);
    return true;
  }
  function takenMul(ent) {
    if (!ent || !ent.boss) return 1;
    var cfg = cfgFor(ent); if (!cfg || !cfg.phases) return 1;
    var ph = phaseOf(ent);
    var pObj = cfg.phases.find(function (p) { return p.phase === ph; });
    var dr = (pObj && typeof pObj.damageReduction === "number") ? pObj.damageReduction : 0;
    return Math.max(0.4, Math.min(1, 1 - dr));
  }
  /* called from index.html D() before HP is subtracted. Returns the damage allowed this hit. */
  function gateDamage(ent, dmg, st) {
    var g = gateCfg();
    if (!ent || g.enabled === false || !(dmg > 0) || ent.dead || ent.riftSig) return dmg;
    var cfg = cfgFor(ent); if (!cfg || !cfg.phases || cfg.phases.length < 2 || !(ent.maxHp > 0)) return dmg;
    if (ent._pgT > 0 || ent._phaseTrans) return 0;
    if (cfg.fullBarPhases) {
      var cur = phaseOf(ent);
      if (cur < cfg.phases.length && (ent.hp || 0) - dmg <= 0) {
        startTransform(st || (root.ASHBOUND && root.ASHBOUND.state), ent, cfg, cur + 1);
        return Math.max(0, (ent.hp || 0) - 1);
      }
      return dmg;
    }
    var done = ent._pgDone || (ent._pgDone = {});
    var hp = ent.hp || 0;
    /* TTPC-296: phase thresholds + optional extraGates (Mael 50%), checked from the highest HP fraction down */
    var list = [];
    for (var i = 0; i < cfg.phases.length - 1; i++) {
      if (cfg.phases[i].minHpPct != null) list.push({ key: i, th: cfg.phases[i].minHpPct, next: cfg.phases[i + 1].phase || (i + 2) });
    }
    var ex = cfg.extraGates || [];
    for (var e = 0; e < ex.length; e++) if (ex[e] > 0 && ex[e] < 1) list.push({ key: "x" + e, th: ex[e], next: null });
    list.sort(function (a, b) { return b.th - a.th; });
    for (var j = 0; j < list.length; j++) {
      var G = list[j];
      if (done[G.key]) continue;
      var thr = G.th * ent.maxHp;
      if (hp > thr + 1e-6 && hp - dmg <= thr + 1e-6) {
        done[G.key] = true;
        ent._pgT = Math.max(0.1, +g.sec || 1.25);
        if (G.next != null) ent._pgPhase = G.next;
        STATS.phaseGates = (STATS.phaseGates || 0) + 1;
        if (G.next == null) STATS.extraGates = (STATS.extraGates || 0) + 1;
        return Math.max(0, hp - thr);
      }
      if (hp <= thr + 1e-6) done[G.key] = true; /* already past it (e.g. loaded / test tools) */
    }
    return dmg;
  }

  // ---- Main boss AI tick (called from ll() in index.html) ----
  function tick(st, ent, dt) {
    if (!ent || ent.dead || ent.riftSig) return false;
    var cfg = cfgFor(ent);
    if (!cfg) return false;

    var bs = ensureState(ent, cfg);
    if (ent._pgT > 0) { /* shielded phase beat: hold still, no attacks (timer counts down in tickWorld) */
      if (bs.pose) bs.pose = { kind: "idle", t: 0, dur: 0, side: "both", targetX: ent.x, targetY: ent.y };
      if (ent._pgT > 0) return true;
      ent._pgT = 0;
    }
    var curPhase = phaseOf(ent);
    if (curPhase > bs.phase) {
      enterPhase(st, ent, cfg, bs, curPhase);
    } else if (curPhase < bs.phase) {
      // Boss reset/healed in testkit
      bs.phase = curPhase;
      ent.bossPhase = curPhase;
      var curPObjReset = cfg.phases.find(function (p) { return p.phase === curPhase; });
      if (!(curPObjReset && curPObjReset.colossal) && ent.colossal) {
        ent.colossal = false;
        ent.radius = bs.baseRadius;
      }
    }

    // Phase 1 escort wave (Mael <= 85% HP)
    var p1 = cfg.phases && cfg.phases[0];
    if (p1 && p1.escortHpPct && !bs.escortDone && (ent.hp / Math.max(1, ent.maxHp)) <= p1.escortHpPct) {
      bs.escortDone = true;
      if (p1.summonOnce) spawnAdds(st, ent, p1.summonOnce);
    }

    // Tick pose timer
    if (bs.pose && bs.pose.dur > 0) {
      bs.pose.t += dt;
      if (bs.pose.t >= bs.pose.dur) bs.pose = { kind: "idle", t: 0, dur: 0, side: "both", targetX: 12, targetY: 9 };
    }

    // Tick Sallow Phase 2 Orbiting Chimes
    var pObj = (cfg.phases || []).find(function (p) { return p.phase === bs.phase; });
    if (pObj && pObj.orbitChimes && st.player && !st.player.dead) {
      var oc = pObj.orbitChimes;
      bs.chimeAngle = (bs.chimeAngle + (oc.speed || 1.65) * dt) % TAU;
      bs.chimeHitCd = Math.max(0, (bs.chimeHitCd || 0) - dt);
      if (bs.chimeHitCd <= 0) {
        var cnt = oc.count || 3, rad = oc.radius || 2.35, hRad = (oc.hitRadius || 0.55) + (st.player.radius || 0.34);
        for (var ci = 0; ci < cnt; ci++) {
          var ca = bs.chimeAngle + (ci / cnt) * TAU;
          var cx = ent.x + Math.cos(ca) * rad;
          var cy = ent.y + Math.sin(ca) * rad;
          if (Math.hypot(st.player.x - cx, st.player.y - cy) <= hRad) {
            bs.chimeHitCd = oc.hitCd || 0.85;
            STATS.chimeHits++;
            applyDamage(st, st.player, Object.assign({ kind: "spell", source: "monster", sourceRef: ent, canMiss: false, canBlock: true }, dmgPacket(ent, oc.dmgMul || 0.55, "light")));
            break;
          }
        }
      }
    }

    // Colossal Mael Phase 3 anchored cycle
    if (ent.colossal) {
      if (ent.colossalAnchor) {
        ent.x = ent.colossalAnchor.x;
        ent.y = ent.colossalAnchor.y;
      }
      if (st.player) ent.facing = Math.atan2(st.player.y - ent.y, st.player.x - ent.x);
      bs.cycleCd -= dt;
      if (bs.cycleCd <= 0 && st.player && st.player.hp > 0 && !(paceCfg() && (ownBusy(st, ent) || (ent._tgGap || 0) > 0))) {
        var cycle = (pObj && pObj.attacks) || ["colossalFistSlam", "meteorBarrage", "radiantSweep"];
        var abKey = cycle[bs.colossalIdx % cycle.length];
        bs.colossalIdx++;
        fireAbility(st, ent, cfg, bs, abKey);
        bs.cycleCd = (pObj && pObj.cycleCd) || 3.3;
        if (abKey === "radiantSweep") bs.cycleCd += 0.9;
        if (abKey === "meteorBarrage") bs.cycleCd += 0.45;
        var pcC = paceCfg();
        if (pcC) { var cg = pcC.colossalGap || pcC.gap || 5.5; bs.cycleCd = Math.max(bs.cycleCd, cg); markTele(ent, cg); }
      }
      return true;
    }

    // r420: between attacks, circle the hero instead of standing still (planted during wind-ups by the cast root)
    var encM = encCfg();
    if (encM && encM.strafe > 0 && st.player && host.moveEnt && !(ent._pgT > 0)) {
      var busy = false, tgm = st.telegraphs || [];
      for (var bi = 0; bi < tgm.length; bi++) { if (tgm[bi] && tgm[bi].src === ent && tgm[bi].t > 0) { busy = true; break; } }
      var dM = Math.hypot(st.player.x - ent.x, st.player.y - ent.y);
      if (!busy && dM < (encM.strafeRange || 3.4) && dM > 0.2) {
        if (!bs.strafeDir) bs.strafeDir = Math.random() < 0.5 ? 1 : -1;
        bs.strafeT = (bs.strafeT || 0) + dt;
        if (bs.strafeT > 2.6) { bs.strafeT = 0; bs.strafeDir = -bs.strafeDir; }
        var toP = Math.atan2(st.player.y - ent.y, st.player.x - ent.x);
        var tang = toP + bs.strafeDir * Math.PI * 0.5;
        var spd = (ent.move || 2) * encM.strafe;
        var radial = dM > 2.3 ? 0.45 : (dM < 1.5 ? -0.35 : 0);
        /* r433: close in for the regular swing when it is nearly ready */
        var pcR = paceCfg();
        if (pcR && pcR.melee && (bs.meleeCd || 0) < 0.45 && dM > (ent.range || 1) + (st.player.radius || 0.34)) radial = 0.9;
        var vx = Math.cos(tang) * spd + Math.cos(toP) * spd * radial;
        var vy = Math.sin(tang) * spd + Math.sin(toP) * spd * radial;
        host.moveEnt(st.world, ent, vx * dt, vy * dt);
      }
    }

    // Standard multi-phase Act Boss cooldown & attack selection
    if (!st.player || st.player.hp <= 0) return true;
    var dist = Math.hypot(st.player.x - ent.x, st.player.y - ent.y);
    /* r433: between wind-ups the boss walks to the hero and uses its regular melee swing */
    var pc = paceCfg();
    var busyNow = pc ? ownBusy(st, ent) : false;
    if (pc && !(ent._pgT > 0)) {
      bs.meleeCd = Math.max(0, (bs.meleeCd == null ? 0.8 : bs.meleeCd) - dt);
      var reach = (ent.range || 1) + (st.player.radius || 0.34) + 0.2;
      if (!busyNow && pc.chase !== false && host.moveEnt && dist >= ((encM && encM.strafeRange) || 3.4)) {
        var toC = Math.atan2(st.player.y - ent.y, st.player.x - ent.x), spC = (ent.move || 2) * dt;
        host.moveEnt(st.world, ent, Math.cos(toC) * spC, Math.sin(toC) * spC);
        ent.facing = toC;
      }
      if (!busyNow && pc.melee && host.meleeHit && bs.meleeCd <= 0 && dist <= reach && !(ent.swing > 0)) {
        ent.facing = Math.atan2(st.player.y - ent.y, st.player.x - ent.x);
        var lo = ent.dmgMin || 10, hi = ent.dmgMax || lo;
        var roll = host.randRange ? host.randRange(lo, hi) : lo + Math.random() * (hi - lo);
        var pMeleeMul = (pObj && typeof pObj.dmgMul === "number" && pObj.dmgMul > 0) ? pObj.dmgMul : 1;
        host.meleeHit(st, ent, st.player, { phys: roll * pMeleeMul * (ent.enraged ? 1.2 : 1), kind: "attack", source: "monster", sourceRef: ent, canMiss: true, canBlock: true, attackRating: ent.attack, attackName: "Melee" });
        bs.meleeCd = 1 / Math.max(0.3, ent.aps || 0.8);
        STATS.meleeSwings++;
      }
    }
    var attacks = (pObj && pObj.attacks) || [];
    for (var k = 0; k < attacks.length; k++) {
      var ak = attacks[k];
      if (bs.cds[ak] === undefined) bs.cds[ak] = 1.4 + k * 1.1;
      bs.cds[ak] -= dt;
    }
    for (var j = 0; j < attacks.length; j++) {
      if (pc && ((ent._tgGap || 0) > 0 || busyNow)) break;
      var key = attacks[j];
      var ab = cfg.abilities && cfg.abilities[key];
      if (!ab || bs.cds[key] > 0) continue;
      if (ab.minRange && dist < ab.minRange) continue;
      if (ab.maxRange && dist > ab.maxRange) continue;
      if (fireAbility(st, ent, cfg, bs, key)) {
        var cd = (bs.phase >= 2 && ab.cdP2) ? ab.cdP2 : (ab.cdP1 || ab.cdP2 || 5.0);
        var encS = encCfg();
        if (encS && encS.cdMul > 0) cd *= encS.cdMul;
        var pCdMul = (pObj && typeof pObj.cdMul === "number" && pObj.cdMul > 0) ? pObj.cdMul : 1;
        var pGapMul = (pObj && typeof pObj.gapMul === "number" && pObj.gapMul > 0) ? pObj.gapMul : 1;
        if (pc && ab.teleCd > 0) cd = ab.teleCd * pCdMul;
        if (pc) markTele(ent, Math.max(4.0, (pc.gap || 5.5) * pGapMul));
        bs.cds[key] = cd;
        bs.lastFired = key;
        // Brief global stagger so attacks don't overlap unfairly on the same frame
        var stag = encS && encS.stagger > 0 ? encS.stagger : 1.35;
        for (var m = 0; m < attacks.length; m++) {
          if (attacks[m] !== key && bs.cds[attacks[m]] < stag) bs.cds[attacks[m]] = stag;
        }
        break;
      }
    }
    return true;
  }

  // ---- Telegraph impact hook (called from Ra() in index.html) ----
  function onTelegraphImpact(st, t) {
    if (!st || !t) return;
    if (t.shake) addShake(st, t.shake);
    /* r420: tighter chains. Once an attack lands and none of this boss's telegraphs are still winding up,
       the next ready attack comes within followUp seconds instead of waiting out its full cooldown. */
    var encF = encCfg();
    if (encF && !paceCfg() && t.boss && t.src && !t.src.colossal && encF.followUp > 0) {
      var bsF = bossStates.get(t.src);
      var live = false;
      var tl = st.telegraphs || [];
      for (var li = 0; li < tl.length; li++) { var lt = tl[li]; if (lt && lt !== t && lt.src === t.src && lt.t > 0) { live = true; break; } }
      var pend = false;
      for (var pi = 0; pi < pendingSpawns.length; pi++) { if (pendingSpawns[pi].boss === t.src) { pend = true; break; } }
      if (bsF && !live && !pend) {
        var cfgF = cfgFor(t.src);
        var pF = cfgF && (cfgF.phases || []).find(function (q) { return q.phase === bsF.phase; });
        var arr = (pF && pF.attacks) || [];
        for (var ai2 = 0; ai2 < arr.length; ai2++) {
          var kk = arr[ai2];
          if (kk !== bsF.lastFired && bsF.cds[kk] > encF.followUp) bsF.cds[kk] = encF.followUp;
        }
      }
    }

    // Veyra Dash-Cleave lunge along telegraph lane
    if (t.dashDistance && t.src && !t.src.dead && !t.src.colossal) {
      var steps = 8;
      var stepLen = t.dashDistance / steps;
      var dx = Math.cos(t.angle || 0) * stepLen;
      var dy = Math.sin(t.angle || 0) * stepLen;
      for (var i = 0; i < steps; i++) {
        if (host.moveEnt) host.moveEnt(st.world, t.src, dx, dy);
        else { t.src.x += dx; t.src.y += dy; }
      }
    }

    // Colossal Mael Sweeping Radiant Breath Beam transition from windup -> active sweep
    if (t.type === "sweep") {
      startSweep(st, t);
    }
  }

  function startSweep(st, t) {
    if (!st || !t) return;
    activeSweeps.push({
      x: t.x, y: t.y,
      boss: t.src || null,
      bossId: t.bossId || "mael",
      angle0: t.angle0 || 0.52,
      angle1: t.angle1 || 2.62,
      t: 0,
      dur: t.sweepDur || 2.1,
      range: t.range || 10.8,
      width: t.width || 1.35,
      damage: t.damage || { fire: 28 },
      tickCd: t.tickCd || 0.45,
      hitCd: 0,
      rgb: t.rgb || "255,66,94",
      hotRgb: t.hotRgb || "255,230,104",
      world: st.world
    });
  }

  // ---- Per-frame world tick (active sweeps, staggered spawns, phase banner) ----

  /* TTPC-294 N-CombatPopupsOverlapBossAndRiftBars: toasts, the durability warning, the quest banner and the phase banner get a
     lane that starts below the boss HP bar / Rift progress bar whenever one of them is on screen. */
  var laneLast = -1;
  function visRect(sel) {
    var el = document.querySelector(sel); if (!el || el.hidden) return null;
    var cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden") return null;
    var r = el.getBoundingClientRect(); return r.height > 0 && r.width > 0 ? r : null;
  }
  function hudLane() {
    if (typeof document === "undefined" || !document.body) return;
    var bottom = 0, bb = visRect("#bossbar"), rh = visRect("#ab-rifthud");
    if (bb) bottom = Math.max(bottom, bb.bottom);
    if (rh) bottom = Math.max(bottom, rh.bottom);
    var lane = bottom > 0 ? Math.ceil(bottom + 6) : 0;
    if (lane === laneLast) return;
    laneLast = lane;
    if (lane > 0) { document.body.classList.add("ab-topbars"); document.body.style.setProperty("--ab-topbar-bottom", lane + "px"); }
    else { document.body.classList.remove("ab-topbars"); document.body.style.removeProperty("--ab-topbar-bottom"); }
    if (!document.getElementById("ab-hudlane-css")) {
      var st = document.createElement("style"); st.id = "ab-hudlane-css";
      st.textContent = [
        "body.ab-topbars #hud #toasts, body.ab-topbars #toasts{top:max(var(--ab-topbar-bottom), 0px) !important}",
        "body.ab-topbars #ab-durwarn{top:var(--ab-topbar-bottom) !important}",
        "body.ab-topbars #quest-banner{top:max(var(--ab-topbar-bottom), 0px) !important}",
        "body.ab-topbars #hud #hint{margin-top:0}"
      ].join("\n");
      (document.head || document.documentElement).appendChild(st);
    }
  }
  function laneTop(viewH) {
    var lane = laneLast > 0 ? laneLast : 0;
    var cv = typeof document !== "undefined" ? document.getElementById("view") : null;
    if (lane && cv) { var cr = cv.getBoundingClientRect(); if (cr.height > 0) lane = lane * (viewH / cr.height) - cr.top * (viewH / cr.height); }
    var top = Math.max(Math.max(46, viewH * 0.14), lane + 4);
    if (encCfg()) top = Math.max(top, viewH * 0.27); /* r420: sit below the quest banner so phase banners are not covered */
    return top;
  }
  function tickWorld(st, dt) {
    if (!st || !st.world) return;
    /* r461: phase-transform timer, smooth full-heal refill, ailment cleanse & phase entry. */
    var mons = st.world.monsters || [];
    for (var gi = 0; gi < mons.length; gi++) {
      var gm = mons[gi];
      if (!gm || gm.dead) continue;
      if (gm._tgGap > 0) gm._tgGap = Math.max(0, gm._tgGap - dt);
      if (gm._pgT > 0) {
        gm._pgT = Math.max(0, gm._pgT - dt);
        if (gm._phaseTrans) {
          var tr = gm._phaseTrans;
          tr.t = gm._pgT;
          cleanseAll(gm);
          var frac = 1 - (gm._pgT / Math.max(0.01, tr.dur));
          gm.hp = Math.max(1, Math.min(gm.maxHp || 1, Math.round(1 + ((gm.maxHp || 1) - 1) * frac)));
          tr.sparkCd = (tr.sparkCd || 0) - dt;
          if (tr.sparkCd <= 0 && root.ABBossFx && root.ABBossFx.spawnSparks && root.ABBossFx.themeFor) {
            tr.sparkCd = 0.25;
            try { root.ABBossFx.spawnSparks(st, gm.x, gm.y, 6, root.ABBossFx.themeFor(gm), 1.1); } catch (e) {}
          }
          if (gm._pgT <= 0) {
            var nextPh = tr.nextPhase;
            gm._phaseTrans = null;
            gm.hp = gm.maxHp;
            cleanseAll(gm);
            var cfgT = cfgFor(gm);
            if (cfgT) {
              var bsT = ensureState(gm, cfgT);
              enterPhase(st, gm, cfgT, bsT, nextPh);
            }
          }
        }
      }
    }

    // 1. Staggered spawns (ember-bloom rings, meteor-crater barrage)
    for (var i = pendingSpawns.length - 1; i >= 0; i--) {
      var ps = pendingSpawns[i];
      if (ps.world !== st.world || (ps.boss && ps.boss.dead)) {
        pendingSpawns.splice(i, 1);
        continue;
      }
      ps.delay -= dt;
      if (ps.delay <= 0) {
        pendingSpawns.splice(i, 1);
        ps.fn();
      }
    }

    // 2. Active sweeping radiant breath beams
    var p = st.player;
    for (var j = activeSweeps.length - 1; j >= 0; j--) {
      var sw = activeSweeps[j];
      if (sw.world !== st.world || (sw.boss && sw.boss.dead)) {
        activeSweeps.splice(j, 1);
        continue;
      }
      sw.t += dt;
      sw.hitCd = Math.max(0, sw.hitCd - dt);
      if (sw.t >= sw.dur) {
        activeSweeps.splice(j, 1);
        continue;
      }
      if (p && p.hp > 0 && sw.hitCd <= 0) {
        var frac = sw.t / Math.max(0.01, sw.dur);
        var curA = sw.angle0 + (sw.angle1 - sw.angle0) * frac;
        var ca = Math.cos(curA), sa = Math.sin(curA);
        var dx = p.x - sw.x, dy = p.y - sw.y;
        var along = dx * ca + dy * sa;
        var perp = Math.abs(-dx * sa + dy * ca);
        var pr = p.radius || 0.34;
        if (along >= 0 && along <= sw.range + pr && perp <= (sw.width * 0.5) + pr) {
          sw.hitCd = sw.tickCd;
          var swPk = Object.assign({ kind: "spell", source: "monster", sourceRef: sw.boss, canMiss: false, canBlock: true }, sw.damage);
          if (host.bossTeleCap) host.bossTeleCap(st, { boss: true, bossId: sw.bossId, src: sw.boss }, swPk);
          applyDamage(st, p, swPk);
        }
      }
    }

    // 3. Phase banner timer
    if (phaseBanner) {
      phaseBanner.t += dt;
      if (phaseBanner.t >= phaseBanner.dur || phaseBanner.world !== st.world) {
        phaseBanner = null;
      }
    }
  }

  // ---- Ring telegraph hit test helper (used by Ra() in index.html) ----
  function hitRing(a, t) {
    var d = Math.hypot(a.x - t.x, a.y - t.y);
    var pr = a.radius || 0.34;
    var rin = t.innerRadius || 0;
    var rout = t.radius || 3.5;
    if (d + pr < rin || d - pr > rout) return false;
    // Safe inner dome: inside innerRadius is safe!
    if (t.safeDome && d <= rin) return false;
    // Safe gap wedge check (Veyra Ember Bloom)
    if (typeof t.gapWidth === "number" && t.gapWidth > 0.05) {
      var ang = Math.atan2(a.y - t.y, a.x - t.x) - (t.gapAngle || 0);
      while (ang > Math.PI) ang -= TAU;
      while (ang < -Math.PI) ang += TAU;
      if (Math.abs(ang) <= t.gapWidth * 0.5) return false;
    }
    return true;
  }

  // ---- Colossal Mael Phase 3 Renderer (Belial-inspired towering titan at north rim) ----
  function drawColossal(ctx, ent, tilePx, sizePx, st) {
    if (!ent || !ent.colossal) return false;
    var time = (st && st.time) || (performance.now() / 1000);
    var bs = bossStates.get(ent);
    var pose = (bs && bs.pose) || { kind: "idle", t: 0, dur: 0 };
    var scale = tilePx * 1.42;
    var breathe = Math.sin(time * 2.4) * scale * 0.04;
    var riseFrac = pose.kind === "rise" ? Math.min(1, pose.t / Math.max(0.1, pose.dur)) : 1;
    var yRise = (1 - riseFrac) * scale * 0.9;

    ctx.save();
    ctx.translate(0, yRise);

    // 1. Blazing kiln-rift pedestal under colossal torso
    var riftGrad = ctx.createRadialGradient(0, scale * 0.05, scale * 0.15, 0, scale * 0.05, scale * 1.45);
    riftGrad.addColorStop(0, "rgba(255,220,96,0.85)");
    riftGrad.addColorStop(0.38, "rgba(255,42,84,0.62)");
    riftGrad.addColorStop(0.72, "rgba(180,66,255,0.34)");
    riftGrad.addColorStop(1, "rgba(180,66,255,0)");
    ctx.fillStyle = riftGrad;
    ctx.beginPath();
    ctx.ellipse(0, scale * 0.06, scale * 1.45, scale * 0.55, 0, 0, TAU);
    ctx.fill();

    // 2. Massive radiant-crimson & obsidian armored torso
    var torsoTop = -scale * 1.75 + breathe;
    var torsoBot = scale * 0.10;
    var torsoGrad = ctx.createLinearGradient(0, torsoTop, 0, torsoBot);
    torsoGrad.addColorStop(0, "#ff3864");
    torsoGrad.addColorStop(0.42, "#c81848");
    torsoGrad.addColorStop(0.85, "#4a0c2e");
    torsoGrad.addColorStop(1, "#240618");
    ctx.fillStyle = torsoGrad;
    ctx.strokeStyle = "#ffd24a";
    ctx.lineWidth = Math.max(2.2, scale * 0.04);
    ctx.beginPath();
    ctx.moveTo(-scale * 0.92, torsoTop + scale * 0.48);
    ctx.quadraticCurveTo(-scale * 1.05, torsoTop + scale * 1.05, -scale * 0.68, torsoBot);
    ctx.lineTo(scale * 0.68, torsoBot);
    ctx.quadraticCurveTo(scale * 1.05, torsoTop + scale * 1.05, scale * 0.92, torsoTop + scale * 0.48);
    ctx.quadraticCurveTo(0, torsoTop + scale * 0.22, -scale * 0.92, torsoTop + scale * 0.48);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 3. Towering ornate molten-gold & amethyst shoulder pauldrons
    [-1, 1].forEach(function (side) {
      ctx.save();
      ctx.translate(side * scale * 0.95, torsoTop + scale * 0.55);
      var pGrad = ctx.createRadialGradient(0, -scale * 0.1, scale * 0.05, 0, 0, scale * 0.52);
      pGrad.addColorStop(0, "#ffe46b");
      pGrad.addColorStop(0.45, "#ff4d6d");
      pGrad.addColorStop(1, "#6b1894");
      ctx.fillStyle = pGrad;
      ctx.strokeStyle = "#ffe57f";
      ctx.lineWidth = Math.max(1.8, scale * 0.032);
      ctx.beginPath();
      ctx.moveTo(-side * scale * 0.35, -scale * 0.28);
      ctx.quadraticCurveTo(side * scale * 0.32, -scale * 0.48, side * scale * 0.42, scale * 0.12);
      ctx.quadraticCurveTo(side * scale * 0.15, scale * 0.38, -side * scale * 0.32, scale * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });

    // 4. Glowing royal-violet & molten-gold kiln heart core on chest
    var pulse = 0.85 + 0.18 * Math.sin(time * 6.5);
    var coreY = torsoTop + scale * 0.98;
    var coreGrad = ctx.createRadialGradient(0, coreY, 0, 0, coreY, scale * 0.44 * pulse);
    coreGrad.addColorStop(0, "#ffffff");
    coreGrad.addColorStop(0.28, "#ffe46b");
    coreGrad.addColorStop(0.60, "#d45eff");
    coreGrad.addColorStop(1, "rgba(194,77,255,0)");
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, coreY, scale * 0.44 * pulse, 0, TAU);
    ctx.fill();

    // 5. Colossal Head & Horned Molten-Gold Crown
    var headY = torsoTop + scale * 0.16;
    ctx.fillStyle = "#5c0f30";
    ctx.strokeStyle = "#ffd654";
    ctx.lineWidth = Math.max(2, scale * 0.032);
    ctx.beginPath();
    ctx.ellipse(0, headY, scale * 0.38, scale * 0.42, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();

    // Towering twin horns & crown spikes
    ctx.fillStyle = "#ffd24a";
    ctx.strokeStyle = "#ff4d6d";
    ctx.lineWidth = 1.6;
    [-1, 1].forEach(function (side) {
      ctx.beginPath();
      ctx.moveTo(side * scale * 0.24, headY - scale * 0.26);
      ctx.quadraticCurveTo(side * scale * 0.72, headY - scale * 0.62, side * scale * 0.52, headY - scale * 0.95);
      ctx.quadraticCurveTo(side * scale * 0.38, headY - scale * 0.52, side * scale * 0.10, headY - scale * 0.34);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });
    // Center crown spire
    ctx.beginPath();
    ctx.moveTo(-scale * 0.12, headY - scale * 0.36);
    ctx.lineTo(0, headY - scale * 0.88);
    ctx.lineTo(scale * 0.12, headY - scale * 0.36);
    ctx.closePath();
    ctx.fill();

    // Blazing eyes + glowing breath maw
    ctx.fillStyle = pose.kind === "breath" ? "#ffffff" : "#ffe866";
    ctx.shadowColor = "#ff4d6d";
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.ellipse(-scale * 0.13, headY - scale * 0.04, scale * 0.075, scale * 0.042, -0.2, 0, TAU);
    ctx.ellipse(scale * 0.13, headY - scale * 0.04, scale * 0.075, scale * 0.042, 0.2, 0, TAU);
    ctx.fill();
    if (pose.kind === "breath") {
      ctx.fillStyle = "#ffdf5c";
      ctx.beginPath();
      ctx.ellipse(0, headY + scale * 0.18, scale * 0.18, scale * 0.14 * pulse, 0, 0, TAU);
      ctx.fill();
    }
    ctx.shadowBlur = 0;

    // 6. Articulated Colossal Left & Right Gauntlets (wind up & slam!)
    [-1, 1].forEach(function (side) {
      var armLift = Math.sin(time * 2.4 + side) * scale * 0.06;
      var armOut = scale * 1.28;
      var armY = torsoTop + scale * 1.38 + armLift;
      var activeArm =
        (pose.kind === "leftSlam" && side === -1) ||
        (pose.kind === "rightSlam" && side === 1) ||
        pose.kind === "doubleSlam" ||
        pose.kind === "meteor";
      if (activeArm && pose.dur > 0) {
        var frac = Math.min(1, pose.t / pose.dur);
        if (frac < 0.72) {
          // Wind-up: raise fist high!
          armY -= (frac / 0.72) * scale * 0.85;
          armOut += (frac / 0.72) * scale * 0.18;
        } else {
          // Slam down!
          var sf = (frac - 0.72) / 0.28;
          armY += sf * scale * 0.55;
        }
      }
      ctx.save();
      ctx.translate(side * armOut, armY);
      var fGrad = ctx.createRadialGradient(0, -scale * 0.05, scale * 0.06, 0, 0, scale * 0.42);
      fGrad.addColorStop(0, "#ffe46b");
      fGrad.addColorStop(0.5, "#ff2e55");
      fGrad.addColorStop(1, "#520d36");
      ctx.fillStyle = fGrad;
      ctx.strokeStyle = "#ffd654";
      ctx.lineWidth = Math.max(2, scale * 0.035);
      ctx.beginPath();
      ctx.arc(0, 0, scale * 0.36, 0, TAU);
      ctx.fill();
      ctx.stroke();
      // Glowing knuckle runes
      ctx.fillStyle = "#fff4b8";
      for (var k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.arc(k * scale * 0.12, scale * 0.16, scale * 0.055, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    });

    // Hit flash tint when damaged
    if (ent.flash > 0) {
      ctx.fillStyle = "rgba(255,248,224,0.34)";
      ctx.beginPath();
      ctx.arc(0, torsoTop + scale * 0.85, scale * 1.15, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
    return true;
  }

  // ---- Ground pass: Sallow's Orbiting Chimes ground halos ----
  function drawGround(ctx, g, s, st) {
    if (!st || !st.world || !st.world.monsters) return;
    for (var i = 0; i < st.world.monsters.length; i++) {
      var m = st.world.monsters[i];
      if (!m.boss || m.dead || m.defId !== "sallow") continue;
      var bs = bossStates.get(m);
      if (!bs || bs.phase < 2) continue;
      var cfg = cfgFor(m);
      var p2 = cfg && cfg.phases && cfg.phases[1];
      var oc = (p2 && p2.orbitChimes) || { count: 3, radius: 2.35 };
      var cnt = oc.count || 3, rad = oc.radius || 2.35;
      for (var ci = 0; ci < cnt; ci++) {
        var ca = bs.chimeAngle + (ci / cnt) * TAU;
        var pt = g(m.x + Math.cos(ca) * rad, m.y + Math.sin(ca) * rad);
        var rPx = 0.55 * s;
        var cg = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, rPx);
        cg.addColorStop(0, "rgba(255,242,148,0.92)");
        cg.addColorStop(0.5, "rgba(180,76,255,0.62)");
        cg.addColorStop(1, "rgba(180,76,255,0)");
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rPx, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = "#ffe570";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rPx * 0.62, 0, TAU);
        ctx.stroke();
      }
    }
  }

  // ---- Overlay pass: Active Sweeping Radiant Breath Beam + Phase Transition Banner ----
  function drawOverlay(ctx, viewW, viewH, g, s, st) {
    if (!st || !st.world) return;
    var time = st.time || (performance.now() / 1000);

    // 0. Invulnerable transform shield ring (r461: clear readable cue using existing palette/canvas FX)
    var monsO = st.world.monsters || [];
    for (var ti = 0; ti < monsO.length; ti++) {
      var tm = monsO[ti];
      if (!tm || tm.dead || !(tm._pgT > 0) || !tm._phaseTrans) continue;
      var tCfg = cfgFor(tm);
      var tPal = (tCfg && tCfg.palette) || {};
      var tRgb = tPal.primary || "255,168,64";
      var tHot = tPal.hot || "255,244,180";
      var tp = g(tm.x, tm.y);
      var pulse = 1 + 0.10 * Math.sin(time * 16);
      var rPx = Math.max(18, ((tm.radius || 1.0) + 0.55) * s * pulse);
      ctx.save();
      var grad = ctx.createRadialGradient(tp.x, tp.y, rPx * 0.25, tp.x, tp.y, rPx * 1.2);
      grad.addColorStop(0, "rgba(" + tHot + ",0.28)");
      grad.addColorStop(0.7, "rgba(" + tRgb + ",0.36)");
      grad.addColorStop(1, "rgba(" + tRgb + ",0)");
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(tp.x, tp.y, rPx * 1.2, 0, TAU); ctx.fill();
      ctx.strokeStyle = "rgba(" + tHot + ",0.92)";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 5]);
      ctx.lineDashOffset = -time * 42;
      ctx.beginPath(); ctx.arc(tp.x, tp.y, rPx, 0, TAU); ctx.stroke();
      ctx.restore();
    }

    // 1. Active Sweeping Radiant Breath Beams
    for (var i = 0; i < activeSweeps.length; i++) {
      var sw = activeSweeps[i];
      if (sw.world !== st.world) continue;
      var frac = Math.min(1, sw.t / Math.max(0.01, sw.dur));
      var curA = sw.angle0 + (sw.angle1 - sw.angle0) * frac;
      var p0 = g(sw.x, sw.y);
      var p1 = g(sw.x + Math.cos(curA) * sw.range, sw.y + Math.sin(curA) * sw.range);
      var beamW = (sw.width || 1.35) * s;

      ctx.save();
      ctx.lineCap = "round";
      // Outer amethyst-crimson plasma glow
      ctx.strokeStyle = "rgba(194,77,255,0.42)";
      ctx.lineWidth = beamW * 1.38;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      // Radiant crimson-gold body
      ctx.strokeStyle = "rgba(255,56,92,0.82)";
      ctx.lineWidth = beamW * 0.85;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      // White-hot molten-gold core
      ctx.strokeStyle = "rgba(255,244,180,0.96)";
      ctx.lineWidth = beamW * 0.34 * (0.9 + 0.15 * Math.sin(time * 28));
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Dramatic Phase Transition Banner (compact, upper-mid canvas, auto-fading)
    if (phaseBanner && phaseBanner.world === st.world) {
      var bt = phaseBanner.t, bd = phaseBanner.dur;
      var alpha = bt < 0.25 ? (bt / 0.25) : (bt > bd - 0.55 ? Math.max(0, (bd - bt) / 0.55) : 1);
      if (alpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = alpha;
        var bw = Math.min(viewW * 0.66, 420);
        var bh = 38;
        var bx = (viewW - bw) * 0.5;
        var by = laneTop(viewH); /* TTPC-294: below the boss / rift bars */
        var bg = ctx.createLinearGradient(bx, by, bx + bw, by);
        bg.addColorStop(0, "rgba(18,8,20,0)");
        bg.addColorStop(0.18, "rgba(18,8,20,0.84)");
        bg.addColorStop(0.82, "rgba(18,8,20,0.84)");
        bg.addColorStop(1, "rgba(18,8,20,0)");
        ctx.fillStyle = bg;
        ctx.fillRect(bx, by, bw, bh);

        ctx.strokeStyle = "rgba(" + phaseBanner.rgb + ",0.85)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(bx + bw * 0.12, by);
        ctx.lineTo(bx + bw * 0.88, by);
        ctx.moveTo(bx + bw * 0.12, by + bh);
        ctx.lineTo(bx + bw * 0.88, by + bh);
        ctx.stroke();

        ctx.font = "700 13px Georgia, serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "rgb(" + phaseBanner.hot + ")";
        ctx.shadowColor = "rgba(" + phaseBanner.rgb + ",0.9)";
        ctx.shadowBlur = 8;
        ctx.fillText(phaseBanner.text, viewW * 0.5, by + bh * 0.5);
        ctx.restore();
      }
    }
  }

  // ---- TTPC-296 N-NoMoonwalkingCastAndTelegraphRoot (Scott t2175u) ----
  /* A boss / monster is planted while it winds up or fires a grounded attack: its own telegraph (cone frontal,
     heavy shot/strike warn), any live world telegraph it cast (boss phase cones, lines, circles, rings), the short
     swing after the blow, or a phase-gate shield beat. Dash / leap lunges are movement and are not rooted. */
  var ROOT_STATS = { monsterRoots: 0, held: 0 };
  function monsterRooted(st, m) {
    if (!m || m.dead) return false;
    if (m.leapArmed) return false;
    if (m._pgT > 0) return true;
    if (m.telegraph) return true;
    if (m.swing > 0) return true;
    var list = st && st.telegraphs;
    if (list && list.length) for (var i = 0; i < list.length; i++) { var t = list[i]; if (t && t.src === m && t.t > 0 && t.type !== "hold") return true; }
    return false;
  }
  function rootMonstersBegin(st) {
    var w = st && st.world; if (!w || !w.monsters) return;
    for (var i = 0; i < w.monsters.length; i++) {
      var m = w.monsters[i];
      if (monsterRooted(st, m)) {
        if (!m._castRoot) { m._castRoot = { x: m.x, y: m.y, f: m.facing }; ROOT_STATS.monsterRoots++; }
      } else if (m._castRoot) m._castRoot = null;
    }
  }
  function rootMonstersEnd(st) {
    var w = st && st.world; if (!w || !w.monsters) return;
    for (var i = 0; i < w.monsters.length; i++) {
      var m = w.monsters[i], r = m._castRoot;
      if (!r || m.dead) continue;
      if (!monsterRooted(st, m)) { m._castRoot = null; continue; }
      if (m.x !== r.x || m.y !== r.y) ROOT_STATS.held++;
      m.x = r.x; m.y = r.y; m.facing = r.f;
      if (m.vx != null) m.vx = 0; if (m.vy != null) m.vy = 0;
    }
  }
  function rootStats() { return { monsterRoots: ROOT_STATS.monsterRoots, held: ROOT_STATS.held }; }

  root.ABBossPhases = {
    attach: attach,
    cfgFor: cfgFor,
    phaseOf: phaseOf,
    gateDamage: gateDamage,
    gateActive: gateActive,
    isTransforming: isTransforming,
    totalPhases: totalPhases,
    perPhaseHpMul: perPhaseHpMul,
    cleanseAll: cleanseAll,
    tryPhaseTransform: tryPhaseTransform,
    takenMul: takenMul,
    monsterRooted: monsterRooted,
    rootMonstersBegin: rootMonstersBegin,
    rootMonstersEnd: rootMonstersEnd,
    rootStats: rootStats,
    tick: tick,
    tickWorld: tickWorld,
    onTelegraphImpact: onTelegraphImpact,
    startSweep: startSweep,
    hitRing: hitRing,
    drawColossal: drawColossal,
    drawGround: drawGround,
    drawOverlay: drawOverlay,
    triggerAttack: function (st, ent, abKey) {
      var cfg = cfgFor(ent);
      if (!cfg) return false;
      var bs = ensureState(ent, cfg);
      return fireAbility(st, ent, cfg, bs, abKey);
    },
    stateOf: function (ent) {
      return bossStates.get(ent) || null;
    },
    activeSweeps: function () { return activeSweeps.length; },
    banner: function () { return phaseBanner; },
    stats: function () { return Object.assign({}, STATS, { activeSweeps: activeSweeps.length, pendingSpawns: pendingSpawns.length }); }
  };
  if (typeof document !== "undefined" && root.setInterval) root.setInterval(hudLane, 150); /* TTPC-294 HUD lane for toasts / durability warning / banners */
})(typeof window !== "undefined" ? window : this);
