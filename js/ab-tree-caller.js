// v82s + v94b (N-CallTreeDiversity): Reed Caller tree kit. Runs the Caller's tree skills (data/skilltrees-caller.json);
// the tree math and UI are in js/ab-skilltree.js. Only active while a Caller uses trees.
// v94b additions (Scott t2026u):
//   - chorus ("Resonance Chime"): pure buff-bot non-attacking spectral support summon + recast-to-sacrifice synergy
//   - whistle ("Fracture Whistle"): Call Focus generator + 8s Fracture (split into Glass Shards) & Fold (merge into Glass Amalgam)
//   - pack_sense ("Pack Sense"): % chance to auto-resummon any fallen non-ultimate core summon with a 4s haste surge
//   - cold_chorus ("Last Breath"): Death & Sacrifice Overcharge (+dmg, +aps, heal, +5s temporary summon duration extension)
//   - kill-fed temporary summon timers (+1.5s Shards/Amalgam, +1.0s Chime per kill)
(function (root) {
  "use strict";
  const T = root.ABTree; if (!T || !T.kit) return;
  const X = T.tools, CLS = "reed_caller";
  let seen = new Map(); // servant uid -> {minionId, maxHp, x, y, colossus, temp, nonCombat}
  const offered = new Set(); // uids shattered/sacrificed on purpose this frame
  const reform = []; // {t, minionId, packHaste}
  const marks = new WeakMap();
  function glassmereElem(ev, e) {
    var want = "cold";
    try {
      var TE = window.ABTreeElem, p = e && e.player;
      if (TE && TE.swapOfTree && p) { var sw = TE.swapOfTree(p, ABTree.treeDef("tide")); if (sw) want = sw.to === "light" ? "holy" : sw.to; }
    } catch (x) {}
    if (want === "cold") return ev.element === "cold" || (ev.convElems && ev.convElems.cold);
    return ev.element === want || ev.r442 === (want === "holy" ? "light" : want);
  }

  let fractureCd = 0;
  let lastKills = -1;
  let chimeAuraTick = 0;
  let uidSeq = 1;
  const H = () => X.hooks();
  const P = (id) => (X.skillDef(id) || { params: {} }).params;
  const friends = (e) => ((e.world && e.world.friends) || []).filter((f) => !f.dead && !f.hireling && f.minionId);
  const coreFriends = (e) => friends(e).filter((f) => !f._abColossus && !f._abNonCombat && !f._abShard && !f._abAmalgam && (f.minionId === "glassling" || f.minionId === "salt_wisp"));

  function tempDurBonus(e) {
    const r = X.rankOf(e, "third_voice");
    if (r <= 0) return 0;
    const per = P("third_voice").tempDurPerRank;
    return r * (typeof per === "number" ? per : 0.2);
  }

  function summonSkillFor(minionId) {
    const c = ((root.ASHBOUND_DATA || {}).classes || []).find((x) => x.id === CLS);
    for (const id of (c && c.skills) || []) { const d = X.skillDef(id); if (d && d.behavior === "summon" && d.params && d.params.minion === minionId) return d; }
    return null;
  }
  /* r343 (Scott t2136u): Pack Sense covers ALL non-ultimate core summons, read from data instead of a hardcoded
     Glassling / Salt Wisp list. A core summon is a servant whose minion id is called by a Reed Caller skill with
     behavior "summon" that is not an ultimate. Glassling (and its Pyre Zombie form), Salt Wisp and Lantern Keeper
     qualify today, and any future non-ultimate core summon skill qualifies automatically. Ultimate summons (The Mere
     Giant), hirelings and temporary / proc servants (Glass Shards, Glass Amalgam, Resonance Chime) never qualify. */
  function packSenseCoreSkillFor(minionId) {
    if (!minionId) return null;
    const c = ((root.ASHBOUND_DATA || {}).classes || []).find((x) => x.id === CLS);
    const ids = new Set((c && c.skills) || []);
    for (const d of ((root.ASHBOUND_DATA || {}).skills || [])) {
      if (!d || !ids.has(d.id) || d.behavior !== "summon" || !d.params || d.params.minion !== minionId) continue;
      if (d.ultimate || d.type === "ultimate") continue;
      return d;
    }
    return null;
  }
  function packSenseEligible(f) {
    if (!f || !f.minionId || f.hireling) return false;
    if (f._abColossus || f._abUlt || f._abNonCombat || f._abShard || f._abAmalgam || f._abChime || f._abTemp) return false;
    return !!packSenseCoreSkillFor(f.minionId);
  }
  function packSenseChance(rank) {
    const pr = P("pack_sense");
    return Math.min(pr.resummonCapPct || 85, (pr.resummonBasePct || 30) + Math.max(0, rank - 1) * (pr.resummonPerRankPct || 1.5));
  }
  function burstMul(e) { return X.rankOf(e, "endless_chorus") > 0 ? (window.ABUltToggle ? ABUltToggle.val("endless_chorus", "burstMul", P("endless_chorus").burstMul || 2) : (P("endless_chorus").burstMul || 2)) : 1; }
  // A servant breaks: cold burst scaled by its max life (Bond tree damage applies).
  function servantBurst(e, f, pct, radius, why) {
    const mul = X.skillMul(e.player, "glass_offering").mul * burstMul(e);
    const amt = (f.maxHp || 20) * pct / 100 * mul;
    const sw = root.ABTreeElem && ABTreeElem.swapTree ? ABTreeElem.swapTree(e.player, "bond") : null;
    const n = X.burst(e, f.x, f.y, radius, "cold", amt, "shatter_" + why, "#cfefff", sw ? { skill: "shatter_bond" } : undefined);
    H().particles(e, f.x, f.y, "#d7f4ff", 10, "cold");
    T.servantBursts = (T.servantBursts || 0) + 1; T.servantBurstLast = amt;
    return n;
  }
  function queueReform(e, f) {
    if (X.rankOf(e, "endless_chorus") <= 0 || f._abColossus || f._abNonCombat || f._abShard || f._abAmalgam) return;
    reform.push({ t: (window.ABUltToggle ? ABUltToggle.val("endless_chorus", "reformSec", P("endless_chorus").reformSec || 1.5) : (P("endless_chorus").reformSec || 1.5)), minionId: f.minionId, source: "endless" });
    return true;
  }
  // TTPC-309: returns true when They Come Back queued the re-form for this death.
  function maybePackResummon(e, f, endlessQueued) {
    if (!packSenseEligible(f)) return; /* r343 t2136u: every non-ultimate core summon, from data */
    const r = X.rankOf(e, "pack_sense");
    if (r <= 0) return;
    const pr = P("pack_sense");
    const pct = packSenseChance(r);
    if (Math.random() * 100 < pct) {
      if (endlessQueued) {
        /* TTPC-309: one death brings back one servant. While They Come Back already re-forms this servant, a successful
           Pack Sense roll does not add a second copy; it rides on that re-form as the Pack Sense haste surge. */
        const q = reform[reform.length - 1];
        if (q && q.source === "endless") { q.packHaste = true; q.hasteAps = pr.hasteApsPct || 35; q.hasteDur = pr.hasteDurSec || 4; }
        T.packResummons = (T.packResummons || 0) + 1; T.packMerged = (T.packMerged || 0) + 1;
        return;
      }
      reform.push({ t: pr.resummonDelaySec || 0.6, minionId: f.minionId, source: "pack", hasteAps: pr.hasteApsPct || 35, hasteDur: pr.hasteDurSec || 4 });
      T.packResummons = (T.packResummons || 0) + 1;
    }
  }

  // Last Breath (cold_chorus) + Chime Sacrifice Overcharge: boosts surviving minions and extends temporary timers
  function triggerOvercharge(e, opts) {
    const r = X.rankOf(e, "cold_chorus");
    const forced = !!(opts && opts.force);
    if (r <= 0 && !forced) return 0;
    const pr = P("cold_chorus");
    const dur = pr.overchargeDurSec || 5;
    const dmgPct = (pr.overchargeDmgBasePct || 18) + Math.max(0, Math.max(1, r) - 1) * (pr.overchargeDmgPerRankPct || 0.5);
    const apsPct = pr.overchargeApsPct || 18;
    const healPct = pr.overchargeHealPct || 20;
    const ext = (opts && opts.extendSec != null) ? opts.extendSec : (pr.extendSec || 5);
    let count = 0, extended = 0;
    for (const f of friends(e)) {
      if (f.dead || f.hp <= 0) continue;
      f.hp = Math.min(f.maxHp, f.hp + Math.round((f.maxHp || 20) * healPct / 100));
      if (!f._abNonCombat) {
        f.frenzyT = Math.max(f.frenzyT || 0, dur);
        f.frenzyDmg = Math.max(f.frenzyDmg || 0, dmgPct);
        f.frenzyAps = Math.max(f.frenzyAps || 0, apsPct);
      }
      f._abOverchargedT = Math.max(f._abOverchargedT || 0, dur);
      if (f._abTempT > 0) {
        const cap = f._abTempMax || (f._abTempT + 8);
        f._abTempT = Math.min(cap, f._abTempT + ext);
        extended++;
      }
      if (f._abColossus && f._abColT > 0) {
        f._abColT = Math.min(35, f._abColT + ext);
        extended++;
      }
      e.effects.push({ type: "ring", x: f.x, y: f.y, radius: f._abColossus ? 1.5 : 0.75, t: 0.4, max: 0.4, color: "#ffd88a" });
      count++;
    }
    if (count > 0) {
      T.overcharges = (T.overcharges || 0) + 1;
      T.durationExtended = (T.durationExtended || 0) + extended;
    }
    return count;
  }

  // Fracture Whistle (whistle afterCast): split core summons into fast Glass Shards, or fold 3+ Shards into an Overcharged Amalgam
  function fractureOrFold(e, d2) {
    if (fractureCd > 0) return;
    const w = e.world; if (!w || !w.friends) return;
    const pr = (d2 && d2.params) || P("whistle");
    const shards = friends(e).filter((f) => f._abShard);
    const cores = coreFriends(e);
    const durBonus = tempDurBonus(e);

    // Fold (Merge) if 3+ Glass Shards are active
    if (shards.length >= (pr.mergeNeed || 3)) {
      let cx = 0, cy = 0, avgHp = 0, avgMin = 0, avgMax = 0, baseAps = 1.1;
      for (const s of shards) {
        cx += s.x; cy += s.y;
        avgHp += s.maxHp || 40;
        avgMin += s.dmgMin || 8;
        avgMax += s.dmgMax || 12;
        baseAps = Math.max(baseAps, s.aps || 1.1);
        offered.add(s.uid);
        s.hp = 0; s.dead = true;
      }
      const n = shards.length;
      cx /= n; cy /= n; avgHp /= n; avgMin /= n; avgMax /= n;
      const dur = (pr.amalgamDur || 7) + durBonus;
      const dmgMul = 1 + (pr.amalgamDmgPct || 65) / 100;
      const apsMul = 1 + (pr.amalgamApsPct || 25) / 100;
      const am = {
        uid: "am_" + (uidSeq++),
        friendly: true, hireling: false, minionId: "glass_amalgam", element: "cold",
        name: "Glass Amalgam", shape: "golem", color: "#9ee8ff", accent: "#ffe49e",
        x: cx, y: cy, hp: Math.round(avgHp * 2.2), maxHp: Math.round(avgHp * 2.2),
        dmgMin: Math.max(2, Math.round(avgMin * dmgMul * 1.4)),
        dmgMax: Math.max(3, Math.round(avgMax * dmgMul * 1.4)),
        radius: 0.44, range: 1.0, ranged: false, move: 3.6, aps: baseAps * apsMul,
        attackCd: 0.1, swing: 0, dead: false,
        _abAmalgam: true, _abTempT: dur, _abTempMax: dur + 8, _abCleaveR: pr.amalgamCleaveR || 1.8
      };
      w.friends.push(am);
      fractureCd = pr.fractureCd || 8;
      e.effects.push({ type: "ring", x: cx, y: cy, radius: 1.8, t: 0.55, max: 0.55, color: "#9ee8ff" });
      H().particles(e, cx, cy, "#d7f4ff", 16, "cold");
      if (root.ABSummonFx && root.ABSummonFx.onRally) root.ABSummonFx.onRally(e, am);
      e.toasts.push({ text: "Shards fold into a Glass Amalgam!", t: 1.6, kind: "good" });
      T.foldMerges = (T.foldMerges || 0) + 1;
      return;
    }

    // Fracture (Split) up to 2 core summons into temporary Glass Shards (cap 4 active shards)
    if (!cores.length || shards.length >= 4) return;
    const toSplit = Math.min(pr.splitMax || 2, cores.length, 4 - shards.length);
    const dur = (pr.shardDur || 7) + durBonus;
    const lifeMul = (pr.shardLifePct || 50) / 100;
    const dmgMul = (pr.shardDmgPct || 75) / 100;
    const apsMul = 1 + (pr.shardApsPct || 35) / 100;
    let spawned = 0;
    for (let i = 0; i < toSplit; i++) {
      const host = cores[i];
      const ang = (i * 2.1) + Math.random() * 0.8;
      const sx = host.x + Math.cos(ang) * 0.65;
      const sy = host.y + Math.sin(ang) * 0.65;
      const sh = {
        uid: "sh_" + (uidSeq++),
        friendly: true, hireling: false, minionId: "glass_shard", element: host.element || "cold",
        name: "Glass Shard", shape: host.shape || "imp", color: "#b6f4ff", accent: "#e8fcff",
        x: sx, y: sy,
        hp: Math.max(10, Math.round((host.maxHp || 30) * lifeMul)),
        maxHp: Math.max(10, Math.round((host.maxHp || 30) * lifeMul)),
        dmgMin: Math.max(1, Math.round((host.dmgMin || 6) * dmgMul)),
        dmgMax: Math.max(2, Math.round((host.dmgMax || 9) * dmgMul)),
        radius: 0.24, range: host.ranged ? (host.range || 5.5) : 0.8,
        ranged: !!host.ranged, projectile: host.projectile || (host.ranged ? "glass" : null),
        move: (host.move || 3.4) * 1.18, aps: (host.aps || 1.1) * apsMul,
        attackCd: 0.1, swing: 0, dead: false,
        _abShard: true, _abTempT: dur, _abTempMax: dur + 8
      };
      w.friends.push(sh);
      e.effects.push({ type: "ring", x: sx, y: sy, radius: 0.7, t: 0.35, max: 0.35, color: "#b6f4ff" });
      H().particles(e, sx, sy, "#d7f4ff", 7, "cold");
      spawned++;
    }
    if (spawned > 0) {
      fractureCd = pr.fractureCd || 8;
      T.fractureSplits = (T.fractureSplits || 0) + spawned;
    }
  }

  // Resonance Chime (chorus): pure buff-bot non-attacking spectral support summon + recast-to-sacrifice
  function summonChime(e, d2, rank) {
    const p = e.player, pr = (d2 && d2.params) || P("chorus"), w = e.world;
    if (!w || !w.friends) return;
    const existing = friends(e).find((f) => f._abChime);
    const cores = coreFriends(e);

    // Recast while Chime is active + core combat summon exists -> Sacrifice lowest-HP summon to overcharge & extend!
    if (existing && cores.length > 0) {
      cores.sort((a, b) => (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp)));
      const vic = cores[0];
      offered.add(vic.uid);
      vic.hp = 0; vic.dead = true;
      p.companions = (p.companions || []).filter((c) => c.uid !== vic.uid);
      existing.hp = existing.maxHp;
      H().particles(e, vic.x, vic.y, "#ffd88a", 14, "cold");
      e.effects.push({ type: "ring", x: vic.x, y: vic.y, radius: 1.4, t: 0.45, max: 0.45, color: "#ffd88a" });
      triggerOvercharge(e, { force: true, extendSec: pr.sacExtendSec || 5 });
      e.toasts.push({ text: "Sacrificed " + vic.name + " to overcharge your army!", t: 1.7, kind: "good" });
      T.chimeSacrifices = (T.chimeSacrifices || 0) + 1;
      return;
    }

    // Remove any previous Chime
    for (const f of friends(e)) if (f._abChime) { offered.add(f.uid); f.hp = 0; f.dead = true; }

    const dur = (pr.duration || 16) + tempDurBonus(e);
    const baseHp = Math.max(80, Math.round(((e.sheet && e.sheet.life) || 120) * 0.65));
    const chime = {
      uid: "ch_" + (uidSeq++),
      friendly: true, hireling: false, minionId: "resonance_chime", element: "cold",
      name: "Resonance Chime", shape: "wisp", color: "#ffe296", accent: "#9feaff",
      x: p.x + 1.1, y: p.y - 0.5, hp: baseHp, maxHp: baseHp,
      dmgMin: 0, dmgMax: 0, radius: 0.3, range: 0, ranged: false,
      move: 4.0, aps: 0.1, attackCd: 99, swing: 0, dead: false,
      _abChime: true, _abNonCombat: true, _abChimeRank: rank || 1,
      _abTempT: dur, _abTempMax: dur + 8
    };
    w.friends.push(chime);
    applyChimeAura(e, chime);
    e.effects.push({ type: "ring", x: chime.x, y: chime.y, radius: 2.2, t: 0.55, max: 0.55, color: "#ffe296" });
    H().particles(e, chime.x, chime.y, "#ffe296", 14, "cold");
    if (root.ABSummonFx && root.ABSummonFx.onSpawn) root.ABSummonFx.onSpawn(e, chime);
    e.toasts.push({ text: "Resonance Chime rings out!", t: 1.5, kind: "good" });
    T.chimeCasts = (T.chimeCasts || 0) + 1;
  }

  function applyChimeAura(e, chime) {
    const p = e.player, pr = P("chorus");
    const r = Math.max(1, chime._abChimeRank || X.rankOf(e, "chorus") || 1);
    const rad = pr.radius || 6.5;
    const speedPct = (pr.speedPct || 12) + (r - 1) * (pr.speedPerRank || 0.4);
    const drPct = Math.min(pr.drCap || 16, (pr.drPct || 10) + (r - 1) * (pr.drPerRank || 0.3));
    const penPct = (pr.penPct || 10) + (r - 1) * (pr.penPerRank || 0.4);

    if (Math.hypot(p.x - chime.x, p.y - chime.y) <= rad) {
      const had = X.hasBuff(p, "chime_aura");
      X.addBuff(p, { id: "chime_aura", name: "Resonance Chime", remaining: 1.2, max: 1.2, speedPct: speedPct, drPct: drPct, penPct: penPct });
      if (!had && H().recalc) H().recalc();
    }
    for (const f of friends(e)) {
      if (f._abNonCombat || f.dead) continue;
      if (Math.hypot(f.x - chime.x, f.y - chime.y) <= rad) {
        f.frenzyT = Math.max(f.frenzyT || 0, 1.2);
        f.frenzyAps = Math.max(f.frenzyAps || 0, speedPct);
        f._abChimeDr = drPct;
      }
    }
    T.chimeAuraTicks = (T.chimeAuraTicks || 0) + 1;
  }

  function rally(e, d2) {
    const pr = d2.params;
    let n = 0;
    for (const f of friends(e)) {
      if (f._abNonCombat) continue;
      let best = null, bd = pr.range || 9;
      for (const m of e.world.monsters) { if (m.dead) continue; const k = Math.hypot(m.x - f.x, m.y - f.y); if (k < bd) { bd = k; best = m; } }
      if (best) { const a = Math.atan2(f.y - best.y, f.x - best.x); f.x = best.x + Math.cos(a) * ((best.radius || 0.3) + (f.radius || 0.3) + 0.1); f.y = best.y + Math.sin(a) * ((best.radius || 0.3) + (f.radius || 0.3) + 0.1); }
      if (!(f._abRallyT > 0)) { f._abApsBase = f.aps || 1; f.aps = f._abApsBase * (1 + (pr.apsPct || 60) / 100); }
      f._abRallyT = pr.duration || 6; n++;
      e.effects.push({ type: "ring", x: f.x, y: f.y, radius: 0.6, t: 0.3, max: 0.3, color: "#d7f4ff" });
      if (root.ABSummonFx) root.ABSummonFx.onRally(e, f);
    }
    if (!n) e.toasts.push({ text: "No servants to rally.", t: 1.2 });
    T.rallied = (T.rallied || 0) + n;
  }

  function colossus(e, d2, rank, mul) {
    const p = e.player, pr = d2.params, w = e.world;
    for (const f of friends(e)) if (f._abColossus) { offered.add(f.uid); f.hp = 0; f.dead = true; }
    const before = new Set((w.friends || []).map((f) => f.uid));
    const call = { id: "glassling", name: d2.name, type: "active", behavior: "summon", params: { minion: "glassling", max: [99, 0] } };
    const nT = e.toasts.length;
    H().melee(e, call, rank);
    e.toasts.length = nT;
    const f = (w.friends || []).find((x) => !before.has(x.uid));
    if (!f) return;
    p.companions = (p.companions || []).filter((c) => c.uid !== f.uid); // never saved: it fades on its own
    f._abColossus = true; f._abColT = (pr.duration || 20) + tempDurBonus(e); f._abSlamT = pr.slamEvery || 2.5; f._abRank = rank; f._abMul = mul;
    f.name = d2.name; f.hp = f.maxHp = f.maxHp * (pr.lifeMul || 8); f.dmgMin *= pr.dmgMul || 4; f.dmgMax *= pr.dmgMul || 4; f.radius = (f.radius || 0.32) * (pr.sizeMul || 1.8);
    e.toasts.push({ text: d2.name + " rises!", t: 1.8, kind: "good" });
    e.effects.push({ type: "ring", x: f.x, y: f.y, radius: 2.6, t: 0.7, max: 0.7, color: "#9fd4ea" });
    if (root.ABSummonFx) root.ABSummonFx.onColossusSpawn(e, f);
    H().particles(e, f.x, f.y, "#d7f4ff", 20, "cold");
    T.colossusCasts = (T.colossusCasts || 0) + 1; T.colossusUid = f.uid;
  }

  function blackIce(e, d2, rank) {
    const pr = d2.params, tgt = X.pickTarget(e, pr.range || 7), aim = tgt ? { x: tgt.x, y: tgt.y, target: tgt } : X.aimPoint(e, pr.range || 7), rad = Array.isArray(pr.radius) ? pr.radius[0] : pr.radius || 1.8;
    if (tgt) e.player.facing = Math.atan2(aim.y - e.player.y, aim.x - e.player.x);
    let sum = 0, n = 0;
    for (const m of X.near(e, aim.x, aim.y, rad)) { const c = H().cold(e, pr.cold, rank); sum += c; n++; X.hit(e, m, "cold", c, "black_ice", { canCrit: true }); }
    const avg = n ? sum / n : H().cold(e, pr.cold, rank);
    X.pool({ x: aim.x, y: aim.y, r: rad, t: pr.poolSeconds || 5, every: pr.poolTick || 0.5, tick: pr.poolTick || 0.5, dmg: avg * (pr.poolPct || 22) / 100, el: "cold", slow: pr.chill || 1, color: "#7fb8d6", spark: "#d7f4ff", kind: "cold", tag: "black_ice" });
    e.effects.push({ type: "ring", x: aim.x, y: aim.y, radius: rad, t: 0.4, max: 0.4, color: "#9fd4ea" });
    if (root.ABSkillFx && root.ABSkillFx.spawnTargetedFx) root.ABSkillFx.spawnTargetedFx(e, "black_ice", aim.x, aim.y, rad);
    H().particles(e, aim.x, aim.y, "#d7f4ff", 12, "cold");
    T.blackIceCasts = (T.blackIceCasts || 0) + 1;
  }

  function offering(e, d2) {
    const p = e.player, pr = d2.params;
    const list = friends(e).filter((f) => !f._abColossus && !f._abNonCombat);
    if (!list.length) { e.toasts.push({ text: "No servants to shatter.", t: 1.2 }); return; }
    for (const f of list) {
      offered.add(f.uid);
      servantBurst(e, f, pr.burstPct || 40, pr.burstRadius || 2.2, "offering");
      f.hp = 0; f.dead = true;
      p.companions = (p.companions || []).filter((c) => c.uid !== f.uid);
      queueReform(e, f);
    }
    triggerOvercharge(e);
    T.offered = (T.offered || 0) + list.length;
  }


  // ===================== r415 Tide creativity pass =====================
  // Ice Lance (was a piercing Reed Bolt): a lance of black ice erupts from the ground under the target and impales it,
  // then shatters, and the shards hit the other foes around it.
  // Tide Ring (was a self nova): a cold wave rolls forward from you toward the target, hits each foe in its path once
  // and pushes non-boss foes back.
  const r415Fx = [];
  const r415Hostile = (m) => !!(m && !m.dead && !m.friendly && !m.ally && !(m.hp != null && m.hp <= 0));
  const r415Num = (v, rank, d) => Array.isArray(v) ? H().J(v, rank) : (v == null ? d : +v);
  // Same packet the engine builds for a projectile / nova cast of this skill (cold roll, gear elemental via abSpellOffElem,
  // native-element data, spell that can crit). Tree multiplier, core and generator/spender scale apply at hit time.
  function r415Packet(e, d2, rank, tag) {
    const pr = d2.params || {};
    const a = { skill: d2.id, fire: pr.fire ? (Array.isArray(pr.fire) ? H().fire(e, ...H().te(pr.fire, rank), null, pr) : H().fire(e, pr.fire, rank, null, pr)) : 0 /* r429: a cold/other spell swapped to fire passes its range array */, cold: pr.cold ? H().cold(e, pr.cold, rank) : 0,
      poison: pr.poison ? H().poison(e, pr.poison, rank) : 0, light: pr.light ? H().light(e, pr.light, rank) : 0,
      kind: "spell", source: "player", canMiss: false, canCrit: true, canLeech: true, tag };
    if (d2._r429 && d2._r429.to === "phys" && pr.phys) {
      /* r429: this custom packet has no native physical spell roll; keep the original spell's scaled damage. */
      const from = d2._r429.from;
      const calc = from === "cold" ? () => H().cold(e, pr.phys, rank)
        : from === "light" ? () => H().light(e, pr.phys, rank)
        : from === "poison" ? () => H().poison(e, pr.phys, rank)
        : from === "fire" ? () => H().fire(e, ...H().te(pr.phys, rank), null, pr) / (1 + Math.max(0, e.sheet.fireMult || 0))
        : null;
      if (calc) a.phys = calc();
    }
    if (root.abSpellOffElem) root.abSpellOffElem(e, d2, a);
    return a;
  }
  function r415Hit(e, m, pk, k) {
    if (!r415Hostile(m)) return false;
    const a = Object.assign({}, pk);
    if (k !== 1) for (const el of ["phys", "fire", "cold", "light", "poison"]) if (a[el]) a[el] *= k;
    H().apply(e, m, a);
    return true;
  }
  function r415FxPush(f) { f.t0 = performance.now(); r415Fx.push(f); if (r415Fx.length > 16) r415Fx.shift(); }

  function iceLance(e, d2, rank, mul) {
    const p = e.player, pr = d2.params || {}, rng = pr.range || 8;
    const tgt = X.pickTarget(e, rng);
    if (tgt) p.facing = Math.atan2(tgt.y - p.y, tgt.x - p.x);
    const aim = tgt ? { x: tgt.x, y: tgt.y } : X.aimPoint(e, rng);
    const pk = r415Packet(e, d2, rank, "ice_lance");
    const rad = r415Num(pr.shatterRadius, rank, 2.2), k = (pr.shatterPct == null ? 70 : pr.shatterPct) / 100;
    const hit = new Set();
    if (tgt && r415Hostile(tgt)) { r415Hit(e, tgt, pk, 1); hit.add(tgt); }
    else for (const m of X.near(e, aim.x, aim.y, 0.9)) if (r415Hostile(m) && !hit.has(m)) { r415Hit(e, m, pk, 1); hit.add(m); }
    r415FxPush({ kind: "lance", world: e.world, x: aim.x, y: aim.y, tx: tgt || null, dur: 0.55 });
    T.r415LanceCasts = (T.r415LanceCasts || 0) + 1;
    const w0 = e.world, ax = aim.x, ay = aim.y;
    X.pending.push({ t: pr.shatterDelay == null ? 0.32 : pr.shatterDelay, mul, skill: d2.id, fn: () => {
      if (e.world !== w0) return;
      const cx = tgt && !tgt.dead && e.world.monsters.indexOf(tgt) >= 0 ? tgt.x : ax, cy = tgt && !tgt.dead && e.world.monsters.indexOf(tgt) >= 0 ? tgt.y : ay;
      let n = 0;
      for (const m of X.near(e, cx, cy, rad)) { if (hit.has(m) || !r415Hostile(m)) continue; if (r415Hit(e, m, pk, k)) { hit.add(m); n++; } }
      r415FxPush({ kind: "shatter", world: e.world, x: cx, y: cy, r: rad, dur: 0.5 });
      T.r415ShatterHits = (T.r415ShatterHits || 0) + n;
    } });
  }

  function tideWave(e, d2, rank) {
    const p = e.player, pr = d2.params || {}, w0 = e.world;
    const baseLen = r415Num(pr.waveLength, rank, 5.6), half = r415Num(pr.waveWidth, rank, 3.4) / 2;
    // Use the foe the real cast path aimed at. While steering, a locked foe can be beyond normal cast range.
    const AT = root.ABTarget, cfg = AT && AT.cfg ? AT.cfg() : {};
    const dist = (m) => Math.hypot(m.x - p.x, m.y - p.y);
    const locked = AT && AT.lockedFoe ? AT.lockedFoe(e) : null;
    const selected = (w0.monsters || []).find((m) => m && m.uid === p.targetId);
    const castR = AT && AT.rangeOf ? AT.rangeOf(X.skillDef(d2.id) || d2, rank) : baseLen;
    const reach = Math.max(baseLen, castR, r415Num(pr.radius, rank, 0), cfg.acquireTiles || 7);
    let tgt = r415Hostile(locked) ? locked : null;
    if (!tgt && r415Hostile(selected) && dist(selected) <= reach + (selected.radius || 0.3) + 1e-6) tgt = selected;
    if (!tgt) tgt = X.pickTarget(e, reach);
    if (tgt && dist(tgt) > 1e-6) p.facing = Math.atan2(tgt.y - p.y, tgt.x - p.x);
    const ang = p.facing || 0, dx = Math.cos(ang), dy = Math.sin(ang);
    // The crest itself rolls through the target, with a little room beyond its center.
    const len = tgt && dist(tgt) > baseLen - 0.35 ? Math.max(baseLen, dist(tgt) + 0.35) : baseLen;
    const pk = r415Packet(e, d2, rank, "tide_ring");
    const push = pr.pushDist == null ? 1.3 : pr.pushDist;
    const mul = T.curMul || 1, ox = p.x, oy = p.y;
    const travel = 0.48 * Math.max(1, len / baseLen);
    const hit = new Set((w0.monsters || []).filter((m) => m && (m.friendly || m.ally)));
    const f = { kind: "wave", world: w0, x: ox, y: oy, ang, len, half, head: 0, age: 0, travel, dur: travel + 0.26, done: false, doneAt: 0 };
    r415FxPush(f);
    T.r415WaveCasts = (T.r415WaveCasts || 0) + 1; T.r415WaveHits = 0; T.r415WavePushed = 0;
    let n = 0, pushed = 0, last = X.now();
    const step = () => {
      if (e.world !== w0) return;
      const now = X.now(); f.age += Math.max(0, now - last); last = now;
      const u = Math.min(1, f.age / travel);
      f.head = len * u;
      for (const m of (w0.monsters || []).slice()) {
        if (hit.has(m) || !r415Hostile(m)) continue;
        const rx = m.x - ox, ry = m.y - oy, along = rx * dx + ry * dy, side = Math.abs(-rx * dy + ry * dx), mr = m.radius || 0.3;
        if (along < -0.6 - mr || along > len + mr) continue;
        const close = Math.hypot(rx, ry) <= 1.0 + mr;
        if (!(side <= half + mr || close)) continue;
        // The leading body of the crest reaches the foe's near edge.
        if (u < 1 && f.head < along - Math.min(mr, 0.35) && !(close && along <= 0.35)) continue;
        hit.add(m);
        if (!r415Hit(e, m, pk, 1)) continue;
        n++;
        if (m.rank !== "boss" && !m.boss && push > 0 && !m.dead && H().knock) {
          H().knock(w0, m, dx * push, dy * push); /* wall-safe: stops at walls */
          if (m._abStillT > 0) { m._abStillX = m.x; m._abStillY = m.y; }
          pushed++;
        }
        T.r415WaveHits = n; T.r415WavePushed = pushed;
      }
      if (u < 1) X.pending.push({ t: 0, mul, skill: d2.id, fn: step });
      else { f.done = true; f.doneAt = performance.now(); f.head = len; }
    };
    X.pending.push({ t: 0, mul, skill: d2.id, fn: step });
  }

  // Keep the old behavior names (projectile / nova) so targeting, approach range and cast animation stay the same;
  // only the two Tide skills swap their raw engine cast for the new one. Book skills copied from Tide Ring keep their own ids.
  if (!T.__r415) {
    T.__r415 = true;
    const wc = T.wrapCast;
    T.wrapCast = function (e, def, rank, raw) {
      if (def && (def.id === "ice_lance" || def.id === "tide_ring") && typeof raw === "function") {
        const raw2 = function (e2, d2, rk) { if (def.id === "ice_lance") iceLance(e2, d2, rk); else tideWave(e2, d2, rk); };
        return wc.call(this, e, def, rank, raw2);
      }
      return wc.apply(this, arguments);
    };
  }
  T.r415 = { fx: r415Fx };

  T.kit(CLS, {
    buffs: ["chime_aura"],
    sheetMods(p, m) {
      const b = X.getBuff(p, "chime_aura");
      if (b) {
        m.ias = (m.ias || 0) + (b.speedPct || 18);
        m.fcr = (m.fcr || 0) + (b.speedPct || 18);
        m.dr = (m.dr || 0) + (b.drPct || 14);
        m.elemPen = (m.elemPen || 0) + (b.penPct || 15);
      }
    },
    behaviors: { tree_rally: rally, tree_colossus: colossus, tree_black_ice: blackIce, tree_offering: offering, tree_chime: summonChime },
    afterCast(e, def, d2) {
      if (def && def.id === "whistle") fractureOrFold(e, d2);
    },
    preDamage(e, target, a) {
      const TE = root.ABTreeElem;
      const callSw = TE && TE.swapTree ? TE.swapTree(e.player, "call") : null;
      const tideSw = TE && TE.swapTree ? TE.swapTree(e.player, "tide") : null;
      if (a.minion && X.rankOf(e, "cold_chorus") > 0) {
        const pr = P("cold_chorus");
        const chorusEl = callSw ? callSw.to : "cold";
        if (a.phys > 0 && chorusEl !== "phys") {
          let moved = a.phys;
          if (chorusEl === "fire") moved *= 1 + Math.max(0, (e.sheet && e.sheet.fireMult) || 0);
          a[chorusEl] = (a[chorusEl] || 0) + moved; a.phys = 0;
        }
        if (callSw ? TE.hasStatus(e, target, callSw.to) : target.slowT > 0) {
          const k = 1 + (pr.pct || 25) / 100;
          for (const el of ["phys", "fire", "cold", "light", "poison"]) if (a[el]) a[el] *= k;
          T.chorusBonusHits = (T.chorusBonusHits || 0) + 1;
        }
        if (!callSw) target.slowT = Math.max(target.slowT || 0, pr.chillSec || 2);
        else if (callSw.from === "cold") {
          if (callSw.to === "poison") {
            /* The converted hit already adds a poison stack. Do not add a second one. */
            if (!(a.poison > 1)) TE.applyStatus(e, target, callSw, pr.chillSec || 2);
          } else TE.applyStatus(e, target, callSw, pr.chillSec || 2);
        }
      }
      if ((tideSw ? TE.hasStatus(e, target, tideSw.to) : target._abFrozenT > 0) && X.rankOf(e, "glassmere_heart") > 0) {
        const k = 1 + (window.ABUltToggle ? ABUltToggle.val("glassmere_heart", "pct", P("glassmere_heart").pct || 30) : (P("glassmere_heart").pct || 30)) / 100;
        for (const el of ["phys", "fire", "cold", "light", "poison"]) if (a[el]) a[el] *= k;
        T.frozenHits = (T.frozenHits || 0) + 1;
      }
    },
    onHit(ev, e) {
      const m = ev.target; if (!m || m.dead) return;
      if ((glassmereElem(ev, e)) && X.rankOf(e, "glassmere_heart") > 0 && !(m._abFrozenT > 0)) {
        const n = (marks.get(m) || 0) + 1;
        if (n >= (P("glassmere_heart").marks || 5)) {
          marks.set(m, 0); const sec = (window.ABUltToggle ? ABUltToggle.val("glassmere_heart", "freezeSec", P("glassmere_heart").freezeSec || 2) : (P("glassmere_heart").freezeSec || 2));
          const gs = root.ABTreeElem && ABTreeElem.swapTree ? ABTreeElem.swapTree(e.player, "tide") : null;
          if (!gs) { X.still(m, sec); m._abFrozenT = sec; }
          else {
            ABTreeElem.applyStatus(e, m, gs, sec, false);
            if (gs.to !== "phys") ABTreeElem.mark(e, m, gs.to, sec);
          }
          e.effects.push({ type: "ring", x: m.x, y: m.y, radius: (m.radius || 0.3) + 0.3, t: 0.4, max: 0.4, color: "#d7f4ff" });
          T.freezes = (T.freezes || 0) + 1;
        } else marks.set(m, n);
      }
      const tideHit = root.ABTreeElem && ABTreeElem.swapTree ? ABTreeElem.swapTree(e.player, "tide") : null;
      if (X.rankOf(e, "deep_cold") > 0 && !m.boss && (tideHit ? ABTreeElem.hasStatus(e, m, tideHit.to) : m.slowT > 0) && m.hp > 0 && m.hp < (m.maxHp || 1) * (P("deep_cold").execPct || 15) / 100 && !/^shatter/.test(ev.tag || "")) {
        X.hit(e, m, "cold", Math.max(m.maxHp || 0, m.hp * 4), "shatter", tideHit ? { skill: "deep_cold" } : undefined);
        H().particles(e, m.x, m.y, "#e8f8ff", 10, "cold");
        T.shatters = (T.shatters || 0) + 1;
      }
      // Amalgam frost cleave on minion hit
      if (ev.minion && !/^amalgam/.test(ev.tag || "")) {
        const am = friends(e).find((f) => f._abAmalgam && Math.hypot(f.x - m.x, f.y - m.y) <= 2.0);
        if (am && !(am._abCleaveCd > 0)) {
          am._abCleaveCd = 0.65;
          const cleaveDmg = ((am.dmgMin || 10) + (am.dmgMax || 15)) * 0.35;
          const csw = root.ABTreeElem && ABTreeElem.swapTree ? ABTreeElem.swapTree(e.player, "call") : null;
          X.burst(e, m.x, m.y, am._abCleaveR || 1.8, "cold", cleaveDmg, "amalgam_cleave", "#9ee8ff", csw ? { skill: "whistle" } : undefined);
        }
      }
    },
    tick(e, dt, freeze) {
      const p = e.player, list = friends(e), now = new Map();
      if (fractureCd > 0) fractureCd = Math.max(0, fractureCd - dt);

      // Kill-fed temporary summon timer extensions
      const kNow = e.kills || 0;
      if (lastKills < 0) lastKills = kNow;
      if (kNow > lastKills) {
        const dk = kNow - lastKills;
        lastKills = kNow;
        const wExt = (P("whistle").killExtSec || 1.5) * dk;
        const cExt = (P("chorus").killExtSec || 1.0) * dk;
        for (const f of list) {
          if ((f._abShard || f._abAmalgam) && f._abTempT > 0) f._abTempT = Math.min(f._abTempMax || 15, f._abTempT + wExt);
          else if (f._abChime && f._abTempT > 0) f._abTempT = Math.min(f._abTempMax || 24, f._abTempT + cExt);
        }
      }

      for (const f of list) now.set(f.uid, { minionId: f.minionId, maxHp: f.maxHp, x: f.x, y: f.y, _abColossus: !!f._abColossus, _abNonCombat: !!f._abNonCombat, _abShard: !!f._abShard, _abAmalgam: !!f._abAmalgam,
        _abChime: !!f._abChime, _abUlt: !!f._abUlt, _abTemp: f._abTempT > 0, hireling: !!f.hireling }); /* r343: keep the temporary / ultimate / hireling marks so a dead servant is judged as it was while alive */
      // Servants that died since last frame (not offered/expired on purpose)
      let anyDied = false;
      for (const [uid, f] of seen) {
        if (now.has(uid) || offered.has(uid)) continue;
        if (f._abColossus || f._abNonCombat) continue;
        anyDied = true;
        if (X.rankOf(e, "shatter_bond") > 0) servantBurst(e, f, P("shatter_bond").burstPct || 25, P("shatter_bond").burstRadius || 1.8, "echo");
        const endlessQueued = queueReform(e, f);
        maybePackResummon(e, f, endlessQueued);
      }
      if (anyDied) triggerOvercharge(e);
      seen = now; offered.clear();

      for (let i = reform.length - 1; i >= 0; i--) {
        const q = reform[i]; q.t -= dt; if (q.t > 0) continue;
        reform.splice(i, 1);
        const d = summonSkillFor(q.minionId), r = d ? X.rankOf(e, d.id) : 0;
        if (!d || r <= 0) continue;
        if (q.source === "endless" && X.rankOf(e, "endless_chorus") <= 0) { if (!q.packHaste) continue; q.source = "pack"; } /* TTPC-309: ult ended first: the merged Pack Sense roll still brings it back */
        const before = new Set(((e.world && e.world.friends) || []).map((x) => x.uid));
        const { mul } = X.skillMul(p, d.id), nT = e.toasts.length;
        X.withMul(mul, () => H().melee(e, d, r));
        e.toasts.length = nT;
        if (q.source === "pack" || q.packHaste) {
          const nf = ((e.world && e.world.friends) || []).find((x) => !before.has(x.uid));
          if (nf) {
            nf.frenzyT = Math.max(nf.frenzyT || 0, q.hasteDur || 4);
            nf.frenzyAps = Math.max(nf.frenzyAps || 0, q.hasteAps || 35);
            e.effects.push({ type: "ring", x: nf.x, y: nf.y, radius: 0.75, t: 0.35, max: 0.35, color: "#9ee8ff" });
          }
        }
        T.reformed = (T.reformed || 0) + 1;
      }

      chimeAuraTick -= dt;
      for (const f of list) {
        if (f._abRallyT > 0) { f._abRallyT -= dt; if (f._abRallyT <= 0) f.aps = f._abApsBase || f.aps; }
        if (f._abOverchargedT > 0) f._abOverchargedT = Math.max(0, f._abOverchargedT - dt);
        if (f._abCleaveCd > 0) f._abCleaveCd = Math.max(0, f._abCleaveCd - dt);
        if (f._abChime && chimeAuraTick <= 0 && !freeze) {
          applyChimeAura(e, f);
        }
        if (f._abTempT > 0) {
          f._abTempT -= dt;
          if (f._abTempT <= 0) {
            offered.add(f.uid); // expired naturally, not killed by enemy
            f.hp = 0; f.dead = true;
            e.effects.push({ type: "ring", x: f.x, y: f.y, radius: 0.85, t: 0.35, max: 0.35, color: f._abChime ? "#ffe296" : "#9fd4ea" });
            continue;
          }
        }
        if (f._abColossus) {
          f._abColT -= dt;
          if (f._abColT <= 0) { offered.add(f.uid); f.hp = 0; f.dead = true; e.effects.push({ type: "ring", x: f.x, y: f.y, radius: 1.6, t: 0.5, max: 0.5, color: "#9fd4ea" }); continue; }
          f._abSlamT -= dt;
          if (f._abSlamT <= 0 && !freeze) {
            const pr = P("mere_colossus"); f._abSlamT = pr.slamEvery || 2.5;
            const amt = X.withMul(f._abMul || 1, () => H().cold(e, pr.cold, f._abRank || 1));
            X.burst(e, f.x, f.y, pr.slamRadius || 2.2, "cold", amt, "colossus", "#9fd4ea", root.ABTreeElem && ABTreeElem.swapTree && ABTreeElem.swapSkill(e.player, "mere_colossus") ? { canCrit: true, skill: "mere_colossus" } : { canCrit: true });
            H().particles(e, f.x, f.y, "#d7f4ff", 12, "cold");
            if (root.ABSummonFx) root.ABSummonFx.onColossusSlam(e, f, pr.slamRadius || 2.2);
            T.colossusSlams = (T.colossusSlams || 0) + 1;
          }
        }
      }
      if (chimeAuraTick <= 0) chimeAuraTick = 0.5;
      for (const m of (e.world && e.world.monsters) || []) if (m._abFrozenT > 0) m._abFrozenT -= dt;
    },
    clear() { seen = new Map(); offered.clear(); reform.length = 0; fractureCd = 0; lastKills = -1; chimeAuraTick = 0; r415Fx.length = 0; }
  });
  T.marksOf = (m) => marks.get(m) || 0;
  T.packSenseEligible = (f) => packSenseEligible(f); // r343: data-driven Pack Sense rule (tests)
  T.packSenseCoreSkillFor = (minionId) => packSenseCoreSkillFor(minionId);
  T.packSenseChance = (rank) => packSenseChance(rank);
  T.resetFractureCd = () => { fractureCd = 0; };
})(typeof window !== "undefined" ? window : self);
