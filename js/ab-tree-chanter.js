// v82s: Bell Chanter tree kit. Runs the Chanter's new tree skills (data/skilltrees-chanter.json); the tree math and UI are
// in js/ab-skilltree.js. Only active while a Chanter uses trees. No secrets here.
(function (root) {
  "use strict";
  const T = root.ABTree; if (!T || !T.kit) return;
  const X = T.tools, CLS = "bell_chanter";
  const silenced = new Set();
  let lastHigh = false;
  const H = () => X.hooks();
  const P = (id) => (X.skillDef(id) || { params: {} }).params;

  // Lightning jumps (Sympathy, Carillon). Jumps are tagged "arc" and never jump again.
  function* jumpSteps(e, from, amount, n, pct) {
    if (n <= 0 || !(amount > 0)) return 0;
    const r = P("sympathy").radius || 3, list = X.near(e, from.x, from.y, r, from).sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
    let k = 0;
    for (const m of list.slice(0, n)) {
      const sw = root.ABTreeElem && ABTreeElem.swapTree ? ABTreeElem.swapTree(e.player, "bell") : null;
      X.hit(e, m, "light", amount * pct / 100, "arc", sw ? { skill: "sympathy" } : undefined);
      yield;
      if (root.ABSkillFx && root.ABSkillFx.spawnLightningArc) {
        root.ABSkillFx.spawnLightningArc(e, "sympathy", from.x, from.y, m.x, m.y, { width: 0.85, dur: 0.24 });
      } else {
        e.effects.push({ type: "ring", x: m.x, y: m.y, radius: 0.45, t: 0.2, max: 0.2, color: "#c8b8ff" });
      }
      k++;
    }
    if (k) { H().particles(e, from.x, from.y, "#f3e6a0", 3, "holy"); T.arcs = (T.arcs || 0) + k; }
    return k;
  }
  function jump(e, from, amount, n, pct) {
    const it = jumpSteps(e, from, amount, n, pct);
    let r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  }
  function isFoe(m) { return !!(m && !m.dead && !m.friendly && (m.hp == null || m.hp > 0)); }
  function edgeDist(p, m) { return Math.max(0, Math.hypot(m.x - p.x, m.y - p.y) - (m.radius || 0.3)); }
  // r396: 360-degree Bell target picker measuring to foe body edge (never facing-dependent).
  // Priority: ABTarget locked foe (if in range) -> player.targetId (if in range) -> best foe in range (prefer Ringing stacks if requested, then nearest edge).
  function pickBellTarget(e, range, opts) {
    return X.pickTarget(e, range, opts && opts.preferRinging ? { preferSig: "bell" } : null);
  }
  // r443: Three Tolls picks like Parting Cut: a drag-locked foe wins, else the strongest foe in range in any direction
  // (boss > elite/champion > normal, then highest current life, then nearest body edge). Never facing- or sticky-target-dependent.
  function tollTier(m) { return (m.boss || m.rank === "boss") ? 2 : (m.rank === "elite" || m.rank === "champion" || m.elite) ? 1 : 0; }
  function pickTollTarget(e, range) {
    if (!e || !e.player || !e.world) return null;
    const p = e.player, r = range || 7;
    const lk = root.ABTarget && root.ABTarget.lockedFoe ? root.ABTarget.lockedFoe(e) : null;
    if (isFoe(lk) && edgeDist(p, lk) <= r) return lk;
    let best = null, bt = -1, bl = -1, bd = 1e9;
    for (const m of e.world.monsters || []) {
      if (!isFoe(m)) continue;
      const d = edgeDist(p, m); if (d > r) continue;
      const t = tollTier(m), l = m.hp == null ? (m.maxHp || 0) : m.hp;
      if (t > bt || (t === bt && (l > bl || (l === bl && d < bd)))) { best = m; bt = t; bl = l; bd = d; }
    }
    return best;
  }
  T.pickTollTarget = pickTollTarget;
  T.pickBellTarget = pickBellTarget;

  // r396: refuse Three Tolls if no foe is in range (and no locked foe to walk toward), so cooldown/Focus are never wasted.
  function installBellCastBlock() {
    const TT = root.ABTtpc; if (!TT || !TT.castBlock) return false; if (TT._bellTargetBlock) return true;
    const orig = TT.castBlock;
    TT.castBlock = function (e, id) {
      if ((id === "thunder_toll" || id === "overtone" || id === "counterpoint" || id === "peal" || id === "spent_breath") && e && e.player && e.world) {
        const def = X.skillDef(id), rng = (def && def.params && def.params.range) || 7;
        const lk = root.ABTarget && root.ABTarget.lockedFoe ? root.ABTarget.lockedFoe(e) : null;
        if (!lk && !(id === "thunder_toll" ? pickTollTarget(e, rng) : pickBellTarget(e, rng))) {
          if (e.toasts) e.toasts.push({ text: "No foe in range.", t: 1.0, kind: "bad" });
          return "No foe in range.";
        }
      }
      return orig.apply(this, arguments);
    };
    TT._bellTargetBlock = true;
    return true;
  }
  if (!installBellCastBlock()) {
    setTimeout(installBellCastBlock, 0);
    if (root.addEventListener) root.addEventListener("load", installBellCastBlock, { once: true });
  }

  function toll(e, d2, rank, mul) {
    const pr = d2.params, rng = pr.range || 7, rad = Array.isArray(pr.radius) ? pr.radius[0] : pr.radius || 1.5;
    let cur = pickTollTarget(e, rng);
    if (!cur) return;
    e.player.facing = Math.atan2(cur.y - e.player.y, cur.x - e.player.x);
    e.player.targetId = cur.uid;
    T.tollHits = T.tollHits || [];
    for (let i = 0; i < (pr.strikes || 3); i++) X.pending.push({ t: i * (pr.gap || 0.25), mul, skill: d2.id, fn: () => {
      if (!isFoe(cur)) cur = pickTollTarget(e, rng);
      if (!cur) return;
      const sx = cur.x, sy = cur.y;
      for (const m of X.near(e, sx, sy, rad)) X.hit(e, m, "light", H().light(e, pr.light, rank), "toll", { canCrit: true });
      if (root.ABSkillFx && root.ABSkillFx.spawnBoltStrike) {
        root.ABSkillFx.spawnBoltStrike(e, d2.id, sx, sy, rad, i);
      } else {
        e.effects.push({ type: "ring", x: sx, y: sy, radius: rad, t: 0.3, max: 0.3, color: "#c8b8ff" });
        H().particles(e, sx, sy, "#f6f0ff", 8, "holy");
      }
      T.tollStrikes = (T.tollStrikes || 0) + 1;
      T.tollHits.push({ x: sx, y: sy, uid: cur.uid, i });
      if (T.tollHits.length > 24) T.tollHits.shift();
    } });
  }
  // r396: Overtone — chain lightning that hits the target and jumps sequentially to up to N more foes, applying Ringing to each.
  function overtoneChain(e, d2, rank, mul) {
    const p = e.player, pr = d2.params || {}, rng = pr.range || 9;
    const first = pickBellTarget(e, rng, { preferRinging: false });
    if (!first) return;
    p.facing = Math.atan2(first.y - p.y, first.x - p.x);
    p.targetId = first.uid;
    const openTower = X.hasBuff(p, "carillon");
    const extraJumps = openTower ? (P("carillon").overtoneJumps || 2) : 0;
    const maxJumps = (pr.jumps || 3) + extraJumps;
    const jRad = (pr.jumpRadius || 4) + (openTower ? 1 : 0);
    const jPct = (pr.jumpPct || 75) / 100;
    const gap = pr.jumpGap || 0.065;
    const visited = new Set([first.uid]);
    T.overtoneCasts = (T.overtoneCasts || 0) + 1;
    T.overtoneLastChain = [first.uid];
    // Primary strike immediately
    const baseAmt = H().light(e, pr.light, rank);
    X.hit(e, first, "light", baseAmt, "overtone", { canCrit: true });
    if (root.ABSkillFx && root.ABSkillFx.spawnLightningArc) {
      root.ABSkillFx.spawnLightningArc(e, d2.id, p.x, p.y, first.x, first.y, { width: 1.15, dur: 0.28, impact: true });
    }
    // Sequential jumps
    let prev = first;
    for (let j = 1; j <= maxJumps; j++) {
      const stepIdx = j;
      X.pending.push({ t: stepIdx * gap, mul, skill: d2.id, fn: () => {
        if (!prev) return;
        const px = prev.x, py = prev.y;
        const cands = X.near(e, px, py, jRad).filter((m) => isFoe(m) && !visited.has(m.uid));
        if (!cands.length) { prev = null; return; }
        cands.sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py));
        const nxt = cands[0];
        visited.add(nxt.uid);
        const amt = H().light(e, pr.light, rank) * jPct;
        X.hit(e, nxt, "light", amt, "arc", { canCrit: true, _offScale: jPct });
        if (root.ABSkillFx && root.ABSkillFx.spawnLightningArc) {
          root.ABSkillFx.spawnLightningArc(e, d2.id, px, py, nxt.x, nxt.y, { width: 0.95, dur: 0.26, impact: true });
        }
        T.overtoneJumps = (T.overtoneJumps || 0) + 1;
        T.overtoneLastChain.push(nxt.uid);
        prev = nxt;
      } });
    }
  }

  // r396: Counterpoint — heavy lightning strike on target (2 Ringing stacks), then 0.6s later an echo bursts around that target (2-tile area).
  function counterpointEcho(e, d2, rank, mul) {
    const p = e.player, pr = d2.params || {}, rng = pr.range || 6.8;
    const tgt = pickBellTarget(e, rng, { preferRinging: false });
    if (!tgt) return;
    p.facing = Math.atan2(tgt.y - p.y, tgt.x - p.x);
    p.targetId = tgt.uid;
    const delay = pr.echoDelay || 0.6;
    const echoRad = Array.isArray(pr.echoRadius) ? pr.echoRadius[0] : (pr.echoRadius || 2.0);
    const strikePct = (pr.strikePct || 65) / 100;
    const echoPct = (pr.echoPct || 45) / 100;
    const openTower = X.hasBuff(p, "carillon");
    const echoes = openTower ? 2 : 1;
    T.counterpointCasts = (T.counterpointCasts || 0) + 1;
    // Heavy initial strike (applies sigApply: 2 Ringing stacks via curSkill = counterpoint)
    const strikeAmt = H().light(e, pr.light, rank) * strikePct;
    X.hit(e, tgt, "light", strikeAmt, "counterpoint", { canCrit: true, _offScale: strikePct });
    if (root.ABSkillFx && root.ABSkillFx.spawnLightningArc) {
      root.ABSkillFx.spawnLightningArc(e, d2.id, p.x, p.y, tgt.x, tgt.y, { width: 1.35, dur: 0.30, impact: true, echoCharge: delay, echoR: echoRad });
    }
    let lastX = tgt.x, lastY = tgt.y;
    for (let k = 0; k < echoes; k++) {
      const et = delay + k * 0.3;
      X.pending.push({ t: et, mul, skill: null, fn: () => {
        if (isFoe(tgt)) { lastX = tgt.x; lastY = tgt.y; }
        const amt = H().light(e, pr.light, rank) * echoPct;
        let hitN = 0;
        for (const m of X.near(e, lastX, lastY, echoRad)) {
          X.hit(e, m, "light", amt, "echo", { canCrit: true, skill: null });
          hitN++;
        }
        if (root.ABSkillFx && root.ABSkillFx.spawnEchoBurst) {
          root.ABSkillFx.spawnEchoBurst(e, d2.id, lastX, lastY, echoRad);
        } else {
          e.effects.push({ type: "ring", x: lastX, y: lastY, radius: echoRad, t: 0.35, max: 0.35, color: "#c8b8ff" });
        }
        T.counterpointEchoes = (T.counterpointEchoes || 0) + 1;
        T.counterpointLastEcho = { x: lastX, y: lastY, hits: hitN, r: echoRad };
      } });
    }
  }

  // r396 (t2393u): Peal — strikes every Ringing foe in range (up to maxTargets) where it stands;
  // if fewer than minTargets are Ringing, tops up with nearest unringed foes in range. Applies Ringing, never consumes it.
  function peal(e, d2, rank, mul) {
    const p = e.player, pr = d2.params || {}, rng = pr.range || 7;
    const maxT = pr.maxTargets || 6, minT = pr.minTargets || 2;
    const ms = (e.world && e.world.monsters) || [];
    const ringed = [], unringed = [];
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i]; if (!isFoe(m)) continue;
      const d = edgeDist(p, m); if (d > rng) continue;
      const rs = X.sigStacks(m, "bell");
      if (rs > 0) ringed.push({ m, rs, d });
      else unringed.push({ m, d });
    }
    ringed.sort((a, b) => (b.rs - a.rs) || (a.d - b.d));
    unringed.sort((a, b) => a.d - b.d);
    const picks = ringed.slice(0, maxT).map((x) => x.m);
    if (picks.length < minT) {
      for (const u of unringed) {
        if (picks.length >= minT) break;
        picks.push(u.m);
      }
    }
    if (!picks.length) return;
    p.facing = Math.atan2(picks[0].y - p.y, picks[0].x - p.x);
    p.targetId = picks[0].uid;
    T.pealCasts = (T.pealCasts || 0) + 1;
    T.pealLastTargets = picks.map((m) => m.uid);
    for (let i = 0; i < picks.length; i++) {
      const m = picks[i];
      X.hit(e, m, "light", H().light(e, pr.light, rank), "peal", { canCrit: true });
      if (root.ABSkillFx && root.ABSkillFx.spawnBoltStrike) {
        root.ABSkillFx.spawnBoltStrike(e, d2.id, m.x, m.y, 1.15, i);
      } else {
        e.effects.push({ type: "ring", x: m.x, y: m.y, radius: 1.15, t: 0.3, max: 0.3, color: "#c8b8ff" });
      }
    }
  }

  function carillon(e, d2) {
    const p = e.player, pr = d2.params;
    X.addBuff(p, { id: d2.id, name: d2.name, remaining: pr.duration || 10, mods: { fcr: pr.fcr || 30 } });
    e.toasts.push({ text: d2.name + "!", t: 1.6, kind: "good" });
    e.effects.push({ type: "ring", x: p.x, y: p.y, radius: 2.4, t: 0.6, max: 0.6, color: "#f3e6a0" });
    H().particles(e, p.x, p.y, "#f6eeb0", 16, "holy");
    T.carillonCasts = (T.carillonCasts || 0) + 1;
    H().recalc();
  }
  // r399: The Swell (Hymn node 1 generator) — sweeping sonic thunder cone that slows & Hushes foes ahead.
  function swell(e, d2, rank) {
    const p = e.player, pr = d2.params || {}, rng = pr.range || 5.5, halfArc = (pr.cone || 1.4) * 0.5;
    const tgt = pickBellTarget(e, rng);
    if (tgt) {
      p.facing = Math.atan2(tgt.y - p.y, tgt.x - p.x);
      p.targetId = tgt.uid;
    }
    const ms = (e.world && e.world.monsters) || [];
    let hits = 0;
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i]; if (!isFoe(m)) continue;
      const d = edgeDist(p, m); if (d > rng + 0.01) continue;
      if (m !== tgt && d > 1.2 && Math.abs(X.angTo(p, m)) > halfArc) continue; /* the picked foe is always struck */
      X.hit(e, m, "light", H().light(e, pr.light, rank), "swell", { canCrit: true });
      m.slowT = Math.max(m.slowT || 0, pr.slowSec || 1.5);
      hits++;
    }
    if (root.ABSkillFx && root.ABSkillFx.spawnCone) root.ABSkillFx.spawnCone(e, d2.id, p.x, p.y, p.facing, rng, pr.cone || 1.4);
    T.swellCasts = (T.swellCasts || 0) + 1;
    T.swellLastHits = hits;
  }
  function hush(e, d2, rank) {
    const p = e.player, pr = d2.params;
    H().nova(e, d2, rank);
    const rad = H().J(pr.radius, rank);
    let n = 0;
    for (const m of X.near(e, p.x, p.y, rad)) { m.slowT = Math.max(m.slowT || 0, pr.slowSec || 4); n++; }
    T.hushed = (T.hushed || 0) + n;
  }
  function silence(e, d2) {
    const p = e.player, pr = d2.params, rad = pr.radius || 5.5;
    let held = 0;
    for (const m of X.near(e, p.x, p.y, rad)) {
      if (X.still(m, pr.duration || 4)) { held++; m._abSilT = pr.duration || 4; m._abStored = 0; silenced.add(m); }
    }
    e.toasts.push({ text: d2.name + "\u2026", t: 1.8, kind: "good" });
    e.effects.push({ type: "ring", x: p.x, y: p.y, radius: rad, t: 0.8, max: 0.8, color: "#cfd8ff" });
    e.effects.push({ type: "ring", x: p.x, y: p.y, radius: rad * 0.6, t: 0.6, max: 0.6, color: "#f3e6a0" });
    T.silenceCasts = (T.silenceCasts || 0) + 1; T.silenceHeld = held;
  }
  // v92n: Quiet Room rings out every params.every s while its hymn lasts (lightning nova on every foe in it, keeps them slowed).
  // A recast starts a new hymn; pulses queued by the old one stop (castSeq). The Unrung (aura slow stripped) keeps the damage, not the slow.
  let quietSeq = 0;
  function quietPulses(e, def, d2, rank, mul) {
    const pr = d2.params || {}, every = pr.every, dur = pr.duration || 10, p = e.player;
    if (!(every > 0) || !pr.light) return;
    const b0 = X.getBuff(p, def.id); if (!b0) return;
    const seq = b0._quietSeq = ++quietSeq, n = Math.max(1, Math.floor(dur / every + 1e-6));
    for (let i = 0; i < n; i++) X.pending.push({ t: i * every, mul, fn: () => {
      const b = X.getBuff(e.player, def.id); if (!b || b._quietSeq !== seq) return;
      H().nova(e, d2, rank);
      if (b.aura && b.aura.slow > 0) { const q = e.player, rad = H().J(pr.radius, rank); for (const m of X.near(e, q.x, q.y, rad)) m.slowT = Math.max(m.slowT || 0, every + 0.25); }
      T.quietPulses = (T.quietPulses || 0) + 1;
    } });
  }
  // r399: Slow Hymn — placed resonant hymn field that corrals foes inward on cast and pulses lightning + slow + Hushed.
  let slowHymnSeq = 0;
  function slowHymn(e, d2, rank, mul) {
    const p = e.player, pr = d2.params || {}, rng = pr.range || 7;
    const rad = Array.isArray(pr.radius) ? pr.radius[0] : (pr.radius || 3.4);
    const dur = pr.duration || 6, every = pr.every || 1, pullDist = pr.pullDist || 1.1;
    const tgt = pickBellTarget(e, rng);
    const aim = tgt ? { x: tgt.x, y: tgt.y } : X.aimPoint(e, rng);
    if (tgt) p.facing = Math.atan2(aim.y - p.y, aim.x - p.x);
    const tx = aim.x, ty = aim.y, seq = ++slowHymnSeq, fieldWorld = e.world;
    // Initial pull + slow + Hushed
    let pulled = 0;
    for (const m of X.near(e, tx, ty, rad)) {
      if (m.rank !== "boss") {
        const dx = tx - m.x, dy = ty - m.y, dist = Math.hypot(dx, dy);
        if (dist > 0.35) {
          const step = Math.min(pullDist, dist - 0.3);
          if (H().knock) H().knock(e.world, m, (dx / dist) * step, (dy / dist) * step); /* wall-safe: stops at walls */
          if (m._abStillT > 0) { m._abStillX = m.x; m._abStillY = m.y; } /* a held foe stays where it was drawn */
          pulled++;
        }
      }
      m.slowT = Math.max(m.slowT || 0, pr.slowSec || 2.2);
      const _ht = X.treeOfSkill(e.player, d2.id); if (_ht) X.markFoe(e, m, _ht, pr.sigApply || 1);
    }
    if (root.ABSkillFx && root.ABSkillFx.spawnField) {
      root.ABSkillFx.spawnField(e, d2.id, tx, ty, rad, dur, seq);
    } else if (root.ABSkillFx && root.ABSkillFx.spawnTargetedFx) {
      root.ABSkillFx.spawnTargetedFx(e, d2.id, tx, ty, rad);
    } else {
      e.effects.push({ type: "ring", x: tx, y: ty, radius: rad, t: 0.55, max: 0.55, color: "#b6c8ff" });
    }
    const ticks = Math.max(1, Math.floor(dur / every + 1e-6));
    for (let i = 0; i < ticks; i++) {
      X.pending.push({ t: i * every + 0.15, mul, skill: d2.id, fn: () => {
        if (seq !== slowHymnSeq || e.world !== fieldWorld) return; // recast replaces previous field; never across zones
        let hitN = 0;
        for (const m of X.near(e, tx, ty, rad)) {
          X.hit(e, m, "light", H().light(e, pr.light, rank), "slow_hymn", { canCrit: true });
          m.slowT = Math.max(m.slowT || 0, every + 0.6);
          const _ht = X.treeOfSkill(e.player, d2.id); if (_ht) X.markFoe(e, m, _ht, pr.sigApply || 1);
          hitN++;
        }
        if (root.ABSkillFx && root.ABSkillFx.spawnPulse) {
          root.ABSkillFx.spawnPulse(e, d2.id, tx, ty, rad);
        }
        T.slowHymnPulses = (T.slowHymnPulses || 0) + 1;
        T.slowHymnLastHits = hitN;
      } });
    }
    T.slowHymnCasts = (T.slowHymnCasts || 0) + 1;
    T.slowHymnPulled = pulled;
    T.slowHymnPos = { x: tx, y: ty, r: rad };
  }

  // r399: Struck Bronze — piercing bronze lightning lance that hits every foe in a line, applies 2 Drained, and restores Focus per foe hit.
  function struckBronze(e, d2, rank) {
    const p = e.player, pr = d2.params || {}, rng = pr.range || 7.5, halfW = (pr.width || 1.1) * 0.5;
    const tgt = pickBellTarget(e, rng);
    if (tgt) {
      p.facing = Math.atan2(tgt.y - p.y, tgt.x - p.x);
      p.targetId = tgt.uid;
    }
    const ux = Math.cos(p.facing), uy = Math.sin(p.facing);
    const ex = p.x + ux * rng, ey = p.y + uy * rng;
    const ms = (e.world && e.world.monsters) || [];
    const hitList = [];
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i]; if (!isFoe(m)) continue;
      const dx = m.x - p.x, dy = m.y - p.y;
      const proj = dx * ux + dy * uy;
      const perp = Math.abs(dx * -uy + dy * ux);
      const inLine = proj >= -0.4 && proj <= rng + (m.radius || 0.3) && perp <= halfW + (m.radius || 0.3);
      if (inLine || (m === tgt && edgeDist(p, m) <= rng + 0.01)) hitList.push({ m, proj });
    }
    hitList.sort((a, b) => a.proj - b.proj);
    let gained = 0;
    const fpf = pr.focusPerFoe || 4;
    const castCost = root.ABGen && root.ABGen.cost ? root.ABGen.cost(X.skillDef(d2.id) || d2, rank, 15) : 15;
    const refundCap = Math.max(0, Math.floor(castCost * (pr.focusRefundCapPct == null ? 50 : pr.focusRefundCapPct) / 100)); /* total refund per cast stays well under what the cast cost, so it never nets Focus */
    for (let i = 0; i < hitList.length; i++) {
      const m = hitList[i].m;
      X.hit(e, m, "light", H().light(e, pr.light, rank), "struck_bronze", { canCrit: true });
      if (root.ABSkillFx && root.ABSkillFx.spawnPulse) {
        root.ABSkillFx.spawnPulse(e, d2.id, m.x, m.y, 0.8);
      }
      if (e.sheet) {
        const before = p.mana || 0;
        p.mana = Math.min(e.sheet.mana, before + Math.max(0, Math.min(fpf, refundCap - gained)));
        gained += p.mana - before;
      }
    }
    if (root.ABSkillFx && root.ABSkillFx.spawnLightningArc) {
      root.ABSkillFx.spawnLightningArc(e, d2.id, p.x, p.y, ex, ey, { width: 2.2, dur: 0.42, impact: true });
      for (let k = 1; k <= 3; k++) { /* overlapping painted arcs so the lance reads as one long bronze bolt */
        const a0 = (k - 1) / 3, a1 = Math.min(1, k / 3 + 0.12);
        root.ABSkillFx.spawnLightningArc(e, d2.id, p.x + ux * rng * a0, p.y + uy * rng * a0, p.x + ux * rng * a1, p.y + uy * rng * a1, { width: 1.6, dur: 0.42 });
      }
    } else {
      e.effects.push({ type: "ring", x: ex, y: ey, radius: 0.8, t: 0.3, max: 0.3, color: "#f3e6a0" });
    }
    T.struckBronzeCasts = (T.struckBronzeCasts || 0) + 1;
    T.struckBronzeHits = hitList.length;
    T.struckBronzeFocus = Math.round(gained * 10) / 10;
  }

  // r399: A Deep Breath — restores Focus + cast speed AND siphons lightning tethers from up to 4 nearby foes (damage + Drained + bonus Focus).
  function stillWater(e, d2, rank) {
    const p = e.player, pr = d2.params || {}, rng = pr.range || 6.5, maxT = pr.maxTargets || 4;
    const bonusPct = pr.bonusManaPct || 4;
    const ms = (e.world && e.world.monsters) || [];
    const cands = [];
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i]; if (!isFoe(m)) continue;
      const d = edgeDist(p, m); if (d <= rng) cands.push({ m, d });
    }
    cands.sort((a, b) => a.d - b.d);
    const picks = cands.slice(0, maxT).map((x) => x.m);
    for (let i = 0; i < picks.length; i++) {
      const m = picks[i];
      if (pr.light) X.hit(e, m, "light", H().light(e, pr.light, rank), "still_water", { canCrit: true });
      if (root.ABSkillFx && root.ABSkillFx.spawnLightningArc) {
        root.ABSkillFx.spawnLightningArc(e, d2.id, m.x, m.y, p.x, p.y, { width: 0.95, dur: 0.3 });
      }
    }
    const totalPct = (pr.manaPct || 25) + picks.length * bonusPct;
    if (e.sheet) p.mana = Math.min(e.sheet.mana, p.mana + e.sheet.mana * totalPct / 100);
    X.addBuff(p, { id: d2.id, name: d2.name, remaining: pr.duration || 6, mods: { fcr: pr.fcr || 25 } });
    e.effects.push({ type: "ring", x: p.x, y: p.y, radius: 1.4, t: 0.4, max: 0.4, color: "#9fd4ea" });
    T.stillWaterCasts = (T.stillWaterCasts || 0) + 1;
    T.stillWaterTethers = picks.length;
    H().recalc();
  }

  // r399: Spent Breath — ranged Focus-powered bronze discharge at a picked foe, spending Drained stacks (+14%/stack) + current Focus overcharge.
  function spentBreath(e, d2, rank) {
    const p = e.player, pr = d2.params || {}, rng = pr.range || 7.5;
    const rad = Array.isArray(pr.radius) ? pr.radius[0] : (pr.radius || 2.8);
    const tgt = pickBellTarget(e, rng, { preferSig: "keep" });
    if (!tgt) return;
    p.facing = Math.atan2(tgt.y - p.y, tgt.x - p.x);
    p.targetId = tgt.uid;
    const sbCost = root.ABGen && root.ABGen.cost ? root.ABGen.cost(X.skillDef(d2.id) || d2, rank, 20) : 20;
    const focusRatio = e.sheet && e.sheet.mana > 0 ? Math.max(0, Math.min(1, ((p.mana || 0) + sbCost) / e.sheet.mana)) : 0; /* Focus before this cast's own cost */
    T.spentBreathFocusPct = Math.round(focusRatio * 100);
    const focusMul = 1 + focusRatio * ((pr.focusDmgPct || 40) / 100);
    const hitList = X.near(e, tgt.x, tgt.y, rad);
    if (hitList.indexOf(tgt) < 0 && isFoe(tgt)) hitList.push(tgt);
    for (let i = 0; i < hitList.length; i++) {
      const m = hitList[i];
      const base = H().light(e, pr.light, rank) * focusMul;
      X.hit(e, m, "light", base, "spent_breath", { canCrit: true, _offScale: focusMul });
    }
    if (root.ABSkillFx && root.ABSkillFx.spawnTargetedFx) {
      root.ABSkillFx.spawnTargetedFx(e, d2.id, tgt.x, tgt.y, rad);
    } else {
      e.effects.push({ type: "ring", x: tgt.x, y: tgt.y, radius: rad, t: 0.45, max: 0.45, color: "#b6c8ff" });
    }
    T.spentBreathCasts = (T.spentBreathCasts || 0) + 1;
    T.spentBreathHits = hitList.length;
    T.spentBreathPos = { x: tgt.x, y: tgt.y, r: rad };
  }

  T.kit(CLS, {
    buffs: ["carillon", "still_water", "bell_resonance", "iron_hymn_hold"],
    postSheet(p, sheet) {
      installBellCastBlock();
      if (((sheet.ranks && sheet.ranks.bell_that_holds) || 0) > 0) {
        const add = (window.ABGen && ABGen.finalPool ? ABGen.finalPool(p, sheet) : (sheet.mana || 0)) * (window.ABUltToggle ? ABUltToggle.val("bell_that_holds", "manaToLightPct", P("bell_that_holds").manaToLightPct || 1.5) : (P("bell_that_holds").manaToLightPct || 1.5)) / 100;
        const sw = root.ABTreeElem && ABTreeElem.swapTree ? ABTreeElem.swapTree(p, "keep") : null;
        const el = sw ? sw.to : "light";
        sheet.bellLight = Math.round(add * 10) / 10;
        if (el === "phys") sheet.r442PhysFlat = (sheet.r442PhysFlat || 0) + add;
        else {
          sheet[el + "Min"] = (sheet[el + "Min"] || 0) + add; sheet[el + "Max"] = (sheet[el + "Max"] || 0) + add;
          const tk = { fire: "treeFireFlat", cold: "treeColdFlat", light: "treeLightFlat", poison: "treePoisonFlat" }[el];
          sheet[tk] = (sheet[tk] || 0) + add; /* tree flat, exempt from the spell flat-add rule */
        }
      }
    },
    behaviors: { tree_toll: toll, tree_overtone: overtoneChain, tree_counterpoint: counterpointEcho, tree_peal: peal, tree_carillon: carillon, tree_swell: swell, tree_hush: hush, tree_slow_hymn: slowHymn, tree_silence: silence, tree_struck_bronze: struckBronze, tree_still_water: stillWater, tree_spent_breath: spentBreath },
    afterCast(e, def, d2, t, rank, mul) {
      const p = e.player;
      if (def.id === "quiet_room") quietPulses(e, def, d2, rank, mul);
      if (def.id === "iron_hymn" && d2.params && d2.params.holdPct) { /* v92n: Iron Hymn's hold (its own buff, so it outlives a broken ward) */
        const pr = d2.params, at = (v) => Array.isArray(v) ? (v[0] || 0) + Math.max(0, rank - 1) * (v[1] || 0) : (v || 0);
        X.addBuff(p, { id: "iron_hymn_hold", name: def.name, remaining: pr.holdSec || pr.duration || 8, mods: {}, holdPct: at(pr.holdPct), holdSlowPct: Math.max(at(pr.holdPct), at(pr.holdSlowPct)) });
        T.ironHolds = (T.ironHolds || 0) + 1;
      }
      if (t.id === "bell" && def.behavior === "projectile" && X.hasBuff(p, "carillon")) {
        const pr = P("carillon"), f = p.facing;
        for (let i = 1; i <= (pr.fan || 2) / 2; i++) for (const s of [-1, 1]) { p.facing = f + s * i * (pr.spread || 0.22); H().melee(e, d2, rank); }
        p.facing = f; T.fanNotes = (T.fanNotes || 0) + (pr.fan || 2);
      }
    },
    preDamage(e, target, a) {
      const r = X.rankOf(e, "dirge_weight");
      if (r > 0 && target.slowT > 0) {
        const pr = P("dirge_weight"), pct = ((pr.pct || 25) + (pr.pctPerRank || 0) * (r - 1)) * (X.isStill(target) ? (pr.stillMul || 2) : 1);
        for (const el of ["phys", "fire", "cold", "light", "poison"]) if (a[el]) a[el] *= 1 + pct / 100;
        T.dirgeHits = (T.dirgeHits || 0) + 1; T.dirgeLastPct = pct;
      }
    },
    onHit(ev, e) {
      const m = ev.target; if (!m) return;
      if (m._abSilT > 0 && ev.tag !== "silence") { m._abStored = (m._abStored || 0) + (ev.amount || 0) * (P("grand_silence").storePct || 40) / 100; }
      if (ev.tag === "arc" || ev.tag === "silence") return;
      const nativeHit = !!(ev.element === "holy" || (ev.convElems && ev.convElems.holy));
      const TE = root.ABTreeElem;
      const jumpHit = TE && TE.hitMatches ? TE.hitMatches(ev, e, "bell", nativeHit) : nativeHit;
      // Carillon and Sympathy share the Bell tree; resolve each trigger by its own tree.
      const carHit = jumpHit;
      if (!jumpHit && !carHit) return;
      let n = 0, pct = 0;
      if (X.rankOf(e, "sympathy") > 0 && jumpHit) { n = P("sympathy").arcs || 1; pct = P("sympathy").pct || 40; }
      if (X.hasBuff(e.player, "carillon") && carHit) { n += P("carillon").arcs || 2; pct = Math.max(pct, P("carillon").arcPct || 50); }
      if (n > 0) {
        if (root.ABR423Q && ABR423Q.enabled()) root.ABR423Q.jump(e, m, ev.amount, n, pct, jump, jumpSteps); /* r423: queued, runs within the frame budget */
        else jump(e, m, ev.amount, n, pct);
      }
    },
    onHurt(ev, e) {
      const p = e.player; if (!(ev.amount > 0)) return;
      if (ev.kind === "dot") { T.hurtDot = (T.hurtDot || 0) + ev.amount; return; }
      let left = ev.amount;
      // v92n Iron Hymn: while the hold lasts every hit is cut by holdPct %, a slowed (or held) foe's hit by holdSlowPct % (paid back right away, before the death check). Hits with no source (ground attacks) count as not slowed.
      const hb = X.getBuff(p, "iron_hymn_hold"), src = ev.source;
      if (hb && hb.holdPct > 0) {
        const slowed = !!(src && src !== p && !src.friendly && ((src.slowT || 0) > 0 || X.isStill(src)));
        const back = left * Math.min(90, slowed ? hb.holdSlowPct : hb.holdPct) / 100;
        back = back * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1); /* r463 N-GlobalHealCut */ p.hp += back; left -= back; T.ironHeld = (T.ironHeld || 0) + back;
        const k = !src ? "hurtNoSrc" : slowed ? "hurtSlowed" : "hurtNotSlowed"; T[k] = (T[k] || 0) + ev.amount;
      } else T.hurtNoHold = (T.hurtNoHold || 0) + ev.amount;
      const r = X.rankOf(e, "mana_skin"); if (r <= 0 || !(left > 0)) return;
      const pct = X.rankOf(e, "bell_that_holds") > 0 ? (window.ABUltToggle ? ABUltToggle.val("bell_that_holds", "skinPct", P("bell_that_holds").skinPct || 50) : (P("bell_that_holds").skinPct || 50)) : (P("mana_skin").pct || 25);
      const per = P("mana_skin").manaPerLife || 1, want = left * pct / 100, take = Math.min(want, p.mana / per);
      if (take <= 0) return;
      p.mana -= take * per; p.hp += take * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1); /* r463 N-GlobalHealCut */ T.skinPaid = (T.skinPaid || 0) + take;
    },
    tick(e, dt, freeze) {
      const p = e.player;
      // Grand Silence: when the hold ends, the stored damage rings out once.
      for (const m of Array.from(silenced)) {
        if (m.dead) { silenced.delete(m); continue; }
        m._abSilT -= dt;
        if (m._abSilT > 0) continue;
        silenced.delete(m);
        const amt = m._abStored || 0; m._abStored = 0;
        if (amt >= 1) {
          X.hit(e, m, "light", amt, "silence");
          if (root.ABSkillFx && root.ABSkillFx.spawnBoltStrike) root.ABSkillFx.spawnBoltStrike(e, "grand_silence", m.x, m.y, 1.1, 2);
          e.effects.push({ type: "ring", x: m.x, y: m.y, radius: 0.9, t: 0.35, max: 0.35, color: "#f3e6a0" });
          H().particles(e, m.x, m.y, "#f6eeb0", 6, "holy");
          T.silenceTolls = (T.silenceTolls || 0) + 1; T.silenceStoredLast = amt;
        }
      }
      // The Bell That Holds: cast faster above half mana.
      const holds = X.rankOf(e, "bell_that_holds") > 0 && e.sheet;
      const high = !!(holds && p.mana >= e.sheet.mana * (P("bell_that_holds").highPct || 50) / 100);
      if (high !== lastHigh || (!high && X.getBuff(p, "bell_resonance"))) {
        lastHigh = high;
        p.buffs = (p.buffs || []).filter((b) => b.id !== "bell_resonance");
        if (high) p.buffs.push({ id: "bell_resonance", name: (X.skillDef("bell_that_holds") || {}).name || "The Live Bell", remaining: 1e9, mods: { fcr: (window.ABUltToggle ? ABUltToggle.val("bell_that_holds", "fcrHigh", P("bell_that_holds").fcrHigh || 30) : (P("bell_that_holds").fcrHigh || 30)) } });
        H().recalc();
      }
      if (!freeze && silenced.size) {
        T._silT = (T._silT || 0) - dt;
        if (T._silT <= 0) { T._silT = 0.5; for (const m of silenced) e.effects.push({ type: "ring", x: m.x, y: m.y, radius: (m.radius || 0.3) + 0.25, t: 0.45, max: 0.45, color: "#cfd8ff" }); }
      }
    },
    clear() { silenced.clear(); lastHigh = false; quietSeq = 0; slowHymnSeq++; } /* bump, never reset: old pulses can never match again */
  });
})(typeof window !== "undefined" ? window : self);
