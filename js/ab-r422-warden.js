/* r422: Cinder Warden skills Kiln Hook and Coal Lance, built from r417-notes/PLAN.md (r421 design, 90765565).
   Kiln Hook (kiln_hook, Brand 10): the Warden throws a hooked chain up to 5 tiles down a straight 1.8-tile-wide lane.
   At 0.15 s every foe in the lane takes one hit and 1 Brand; from 0.15 s to 0.45 s surviving non-boss foes are reeled
   to about 0.95 tiles from the Warden. Bosses take the hit and the Brand but never move.
   Coal Lance (coal_lance, Ember 5): a molten lance drives up to 8 tiles through the target. At 0.12 s every foe in the
   thrust takes 100% and 1 Kindled. At 0.42 s a cross fissure opens across the target's recorded spot; foes there that
   this cast has not hit take 60% and 1 Kindled. Each foe takes at most one hit per cast.
   Ids, names, unlock points, behavior names (melee / projectile), costs and cooldowns are unchanged, so saves that have
   these skills slotted keep them. Only the raw cast of these two ids is swapped inside ABTree.wrapCast (the r415 approach),
   so tree multipliers, spender impact, conversion, crit, leech and sockets stay as they were. */
(function (root) {
  "use strict";
  const T = root.ABTree; if (!T || !T.tools || T.__r422) return;
  T.__r422 = true;
  const X = T.tools, H = () => X.hooks();
  const fx = [];
  const reels = [];
  const hostile = (m) => !!(m && !m.dead && !m.friendly && !m.ally && !(m.hp != null && m.hp <= 0));
  const isBoss = (m) => !!(m && (m.boss || m.rank === "boss"));
  const rr = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const P = {
    hook: { castRange: 5, nearTiles: 1.7, laneWidth: 1.8, lenMin: 2.2, lenMax: 5.5, flySec: 0.15, reelEnd: 0.45, fadeEnd: 0.6, endDist: 0.95, maxPull: 5, acquire: 7 },
    coal: { castRange: 7, beyond: 1, maxLen: 8, minLen: 3, width: 1.2, crossHalf: 2.4, crossDepth: 1.4, thrustSec: 0.12, splitSec: 0.42, fadeEnd: 0.75, fissurePct: 60 }
  };
  function push(f) { f.t0 = performance.now(); fx.push(f); if (fx.length > 24) fx.shift(); }
  function areaOf(e, id) {
    try { const t = X.treeOfSkill(e.player, id); const a = t ? X.treeMul(e.player, t).area : 1; return a > 0 ? a : 1; } catch (x) { return 1; }
  }
  // Wall / tree / rock / lava / building tiles (the engine's own line-of-sight blockers).
  function solid(w, x, y) {
    if (!w || !w.tiles) return false;
    const cx = Math.floor(x), cy = Math.floor(y);
    if (cx < 0 || cy < 0 || cx >= w.w || cy >= w.h) return true;
    const t = w.tiles[cy * w.w + cx];
    return t === 1 || t === 2 || t === 3 || t === 4 || t === 7;
  }
  function bodyBlocked(w, x, y, r) {
    try { if (root.ABCollide && ABCollide.on && ABCollide.on()) return !!ABCollide.blocked(w, x, y, r); } catch (e) {}
    return solid(w, x, y);
  }
  function los(w, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.ceil(Math.hypot(dx, dy) * 3); if (d <= 0) return true;
    for (let h = 1; h < d; h++) { const c = h / d, x = a.x + dx * c, y = a.y + dy * c; if (solid(w, x, y)) return Math.floor(x) === Math.floor(b.x) && Math.floor(y) === Math.floor(b.y); }
    return true;
  }
  // Distance along a ray from (ox,oy) before it meets a wall (sampled every 0.1 tile), capped at maxLen.
  function wallDist(w, ox, oy, ang, maxLen) {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    for (let s = 0.1; s <= maxLen + 1e-9; s += 0.1) if (solid(w, ox + dx * s, oy + dy * s)) return Math.max(0, s - 0.1);
    return maxLen;
  }
  const locked = (e) => { const m = root.ABTarget && ABTarget.lockedFoe ? ABTarget.lockedFoe(e) : null; return hostile(m) ? m : null; };
  const distP = (p, m) => Math.hypot(m.x - p.x, m.y - p.y);

  // Same packet the engine's melee cast builds (weapon damage x physMult, skill fire, weapon cold/light/poison, native elements, attack that can miss, crit and leech).
  function meleePacket(e, d2, rank) {
    const pr = d2.params || {}, h = H(), sh = e.sheet;
    const i = (pr.physMult ? h.J(pr.physMult, rank) : 0) || 1;
    const fm = pr.fire ? h.te(pr.fire, rank) : [0, 0];
    return { kind: "attack", source: "player", canMiss: true, canCrit: true, canLeech: true, attackRating: sh.attack, skill: d2.id,
      phys: rr(sh.physMin || 0, sh.physMax || 0) * i,
      fire: pr.fire ? h.fire(e, fm[0], fm[1], i) : 0,
      cold: root.abWeaponElem ? root.abWeaponElem(e, "cold", i) : 0,
      light: root.abWeaponElem ? root.abWeaponElem(e, "light", i) : 0,
      poison: root.abGearPoison ? root.abGearPoison(e) : 0,
      _native: root.abNativeEl ? root.abNativeEl(d2) : null, tag: "kiln_hook" };
  }
  // Same packet the engine's projectile cast builds (fire roll, gear elemental via abSpellOffElem, native fire, spell that can crit).
  function spellPacket(e, d2, rank) {
    const pr = d2.params || {}, h = H();
    const fm = pr.fire ? h.te(pr.fire, rank) : [0, 0];
    const a = { skill: d2.id, fire: pr.fire ? h.fire(e, fm[0], fm[1]) : 0, kind: "spell", source: "player", canMiss: false, canCrit: true, canLeech: true, tag: "coal_lance" };
    if (root.abSpellOffElem) root.abSpellOffElem(e, d2, a);
    return a;
  }
  function scale(a, k) { if (k === 1) return a; for (const el of ["phys", "fire", "cold", "light", "poison", "holy", "magic"]) if (a[el]) a[el] *= k; return a; }

  // ---- targeting -------------------------------------------------------------------------------------------
  // Kiln Hook: drag-locked foe wins. Else the nearest visible foe more than 1.7 and at most 5 tiles away (clear line);
  // if every foe within 5 is within 1.7, the nearest one. Foes 5..7 tiles away are walked to by the approach.
  function hookTarget(e) {
    const p = e.player, w = e.world, L = locked(e); if (L) return L;
    let far = null, fd = 1e9, near = null, nd = 1e9;
    for (const m of w.monsters || []) {
      if (!hostile(m)) continue;
      const d = distP(p, m); if (d > P.hook.castRange + (m.radius || 0.3)) continue;
      if (!los(w, p, m)) continue;
      if (d > P.hook.nearTiles) { if (d < fd) { fd = d; far = m; } }
      else if (d < nd) { nd = d; near = m; }
    }
    return far || near;
  }
  // Coal Lance: drag-locked foe wins, else the nearest visible hostile foe within 7 tiles.
  function coalTarget(e) {
    const p = e.player, w = e.world, L = locked(e); if (L) return L;
    let best = null, bd = 1e9;
    for (const m of w.monsters || []) {
      if (!hostile(m)) continue;
      const d = distP(p, m); if (d > P.coal.castRange + (m.radius || 0.3)) continue;
      if (!los(w, p, m)) continue;
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  }
  // Any living foe within the 7-tile acquire range (or a lock): the press may walk in, so do not refuse it here.
  function anyAcquire(e) {
    const p = e.player; if (locked(e)) return true;
    // r426: a foe behind a wall (no clear line) is never auto-selected, so it cannot start the approach walk either.
    for (const m of e.world.monsters || []) if (hostile(m) && distP(p, m) <= P.hook.acquire + (m.radius || 0.3) && los(e.world, p, m)) return true;
    return false;
  }

  // ---- Kiln Hook ---------------------------------------------------------------------------------------------
  function kilnHook(e, d2, rank) {
    const p = e.player, w0 = e.world, mul = T.curMul || 1;
    const tgt = hookTarget(e);
    if (!tgt) { T.r422HookNoTarget = (T.r422HookNoTarget || 0) + 1; return; }
    const ang = Math.atan2(tgt.y - p.y, tgt.x - p.x);
    p.facing = ang;
    const area = areaOf(e, "kiln_hook");
    const halfW = P.hook.laneWidth * area / 2;
    let len = clamp(distP(p, tgt) + (tgt.radius || 0.3), P.hook.lenMin, P.hook.lenMax);
    len = Math.min(len, Math.max(0.6, wallDist(w0, p.x, p.y, ang, len + 0.05)));
    const f = { kind: "hook", world: w0, px: p, x: p.x, y: p.y, ang, len, halfW, tgt, dur: 1.7, caught: [], boss: isBoss(tgt), trails: [] };
    push(f);
    T.r422HookCasts = (T.r422HookCasts || 0) + 1;
    p.swingT = root.ABFeel && ABFeel.skillSwing ? ABFeel.skillSwing() : p.swingT;
    X.pending.push({ t: P.hook.flySec, mul, skill: "kiln_hook", fn: () => {
      if (e.world !== w0 || !(p.hp > 0)) return;
      const dx = Math.cos(ang), dy = Math.sin(ang), ox = p.x, oy = p.y;
      // Lane from the Warden's current position along the fixed direction.
      f.x = ox; f.y = oy; f.bite = true; f.biteAt = performance.now();
      const caught = [];
      for (const m of (w0.monsters || []).slice()) {
        if (!hostile(m)) continue;
        const rx = m.x - ox, ry = m.y - oy, along = rx * dx + ry * dy, side = Math.abs(-rx * dy + ry * dx), mr = m.radius || 0.3;
        const inLane = along >= -mr && along <= len + mr && side <= halfW + mr;
        if (m !== tgt && !inLane) continue;
        if (m === tgt && !inLane && !(along >= -mr)) continue;
        caught.push(m);
      }
      if (caught.indexOf(tgt) < 0 && hostile(tgt) && w0.monsters.indexOf(tgt) >= 0 && los(w0, p, tgt)) caught.push(tgt);
      let n = 0;
      for (const m of caught) { H().apply(e, m, meleePacket(e, d2, rank)); n++; }
      T.r422HookHits = n;
      // Reel: surviving non-boss foes slide to their places around the Warden.
      const movers = caught.filter((m) => !m.dead && !isBoss(m) && !(m._abStillT > 0) && w0.monsters.indexOf(m) >= 0);
      const order = [];
      if (movers.indexOf(tgt) >= 0) order.push(tgt);
      movers.filter((m) => m !== tgt).sort((a, b) => distP(p, a) - distP(p, b)).forEach((m) => order.push(m));
      const slots = [0];
      for (let k = 1; slots.length < 9; k++) { const deg = Math.min(70, 20 * k); slots.push(deg, -deg); if (deg >= 70) break; }
      const list = order.map((m, i) => {
        const endD = Math.max(P.hook.endDist, (p.radius || 0.32) + (m.radius || 0.3) + 0.05);
        let sa;
        if (i < slots.length) sa = ang + slots[i] * Math.PI / 180;
        else sa = ang;
        const back = i >= slots.length ? 0.4 * (1 + Math.floor((i - slots.length) / 3)) : 0;
        const sideOff = i >= slots.length ? ((i - slots.length) % 3 - 1) * 0.5 : 0;
        return { m, endD: endD + back, sa, sideOff, moved: 0, x0: m.x, y0: m.y, done: false };
      });
      f.caught = caught.map((m) => ({ m, boss: isBoss(m) }));
      if (list.length) {
        const reel = { world: w0, list, f, mul, t0: X.now(), last: X.now() };
        reels.push(reel);
        const span = P.hook.reelEnd - P.hook.flySec;
        const step = () => {
          if (e.world !== w0 || !(p.hp > 0)) { drop(reel); return; }
          const now = X.now(), dt = Math.max(0, now - reel.last); reel.last = now;
          const age = now - reel.t0, u = clamp(age / span, 0, 1);
          for (const s of reel.list) {
            const m = s.m; if (s.done || m.dead || w0.monsters.indexOf(m) < 0) { s.done = true; continue; }
            const tx = p.x + Math.cos(s.sa) * s.endD - Math.sin(s.sa) * s.sideOff, ty = p.y + Math.sin(s.sa) * s.endD + Math.cos(s.sa) * s.sideOff;
            const dNow = Math.hypot(m.x - p.x, m.y - p.y);
            if (dNow <= s.endD + 0.02) { s.done = true; continue; } // never push a foe away
            const rx = tx - m.x, ry = ty - m.y, rd = Math.hypot(rx, ry);
            if (rd < 0.02) { s.done = true; continue; }
            const stepsLeft = Math.max(1, Math.ceil((span - age) / Math.max(dt, 1 / 120)) + 1);
            let stp = u >= 1 ? rd : rd / stepsLeft;
            stp = Math.min(stp, P.hook.maxPull - s.moved);
            const bx = m.x, by = m.y;
            if (stp > 0.001 && H().knock) H().knock(w0, m, rx / rd * stp, ry / rd * stp);
            // never pass through the Warden: keep at least the ending distance
            const dAfter = Math.hypot(m.x - p.x, m.y - p.y);
            if (dAfter < s.endD - 0.02 && dNow > 0) { const k = s.endD / dAfter; m.x = p.x + (m.x - p.x) * k; m.y = p.y + (m.y - p.y) * k; }
            const mv = Math.hypot(m.x - bx, m.y - by);
            s.moved += mv;
            if (mv > 0.001) f.trails.push({ x0: bx, y0: by, x1: m.x, y1: m.y });
            if (mv < stp * 0.25) s.done = true; // met a wall
            if (s.moved >= P.hook.maxPull - 1e-6) s.done = true;
          }
          if (u < 1 && reel.list.some((s) => !s.done)) X.pending.push({ t: 1 / 60, mul, skill: "kiln_hook", fn: step });
          else { drop(reel); f.reeled = true; T.r422HookPulled = reel.list.length; }
        };
        X.pending.push({ t: 1 / 60, mul, skill: "kiln_hook", fn: step });
      }
    } });
  }
  function drop(reel) { const i = reels.indexOf(reel); if (i >= 0) reels.splice(i, 1); }

  // ---- Coal Lance --------------------------------------------------------------------------------------------
  function coalLance(e, d2, rank) {
    const p = e.player, w0 = e.world, mul = T.curMul || 1;
    const tgt = coalTarget(e);
    if (!tgt) { T.r422CoalNoTarget = (T.r422CoalNoTarget || 0) + 1; return; }
    const ang = Math.atan2(tgt.y - p.y, tgt.x - p.x);
    p.facing = ang;
    const area = areaOf(e, "coal_lance");
    const tx = tgt.x, ty = tgt.y, ox = p.x, oy = p.y;
    const dt = Math.hypot(tx - ox, ty - oy);
    let len = clamp(dt + P.coal.beyond, P.coal.minLen, P.coal.maxLen);
    len = Math.min(len, Math.max(0.5, wallDist(w0, ox, oy, ang, len + 0.05)));
    const halfW = P.coal.width * area / 2;
    const px = -Math.sin(ang), py = Math.cos(ang);
    const crossHalf = P.coal.crossHalf * area, depth = P.coal.crossDepth * area;
    const sideL = Math.min(crossHalf, wallDist(w0, tx, ty, ang + Math.PI / 2, crossHalf + 0.05));
    const sideR = Math.min(crossHalf, wallDist(w0, tx, ty, ang - Math.PI / 2, crossHalf + 0.05));
    const f = { kind: "lance", world: w0, x: ox, y: oy, ang, len, halfW, tx, ty, sideL, sideR, depth, dur: P.coal.fadeEnd };
    push(f);
    T.r422CoalCasts = (T.r422CoalCasts || 0) + 1;
    p.swingT = root.ABFeel && ABFeel.skillSwing ? ABFeel.skillSwing() : p.swingT;
    const hit = new Set();
    const pk = () => spellPacket(e, d2, rank);
    X.pending.push({ t: P.coal.thrustSec, mul, skill: "coal_lance", fn: () => {
      if (e.world !== w0) return;
      f.thrust = true;
      const dx = Math.cos(ang), dy = Math.sin(ang); let n = 0;
      for (const m of (w0.monsters || []).slice()) {
        if (!hostile(m) || hit.has(m)) continue;
        const rx = m.x - ox, ry = m.y - oy, along = rx * dx + ry * dy, side = Math.abs(-rx * dy + ry * dx), mr = m.radius || 0.3;
        if (along < -mr || along > len + mr || side > halfW + mr) continue;
        if (!los(w0, { x: ox, y: oy }, m)) continue;
        hit.add(m); H().apply(e, m, pk()); n++;
      }
      T.r422CoalThrustHits = n;
    } });
    X.pending.push({ t: P.coal.splitSec, mul, skill: "coal_lance", fn: () => {
      if (e.world !== w0) return;
      f.split = true; f.splitAt = performance.now();
      const k = (d2.params && d2.params.fissurePct != null ? d2.params.fissurePct : P.coal.fissurePct) / 100;
      let n = 0;
      for (const m of (w0.monsters || []).slice()) {
        if (!hostile(m) || hit.has(m)) continue;
        const rx = m.x - tx, ry = m.y - ty, mr = m.radius || 0.3;
        const across = rx * px + ry * py;            // + = left side
        const along = rx * Math.cos(ang) + ry * Math.sin(ang);
        if (Math.abs(along) > depth / 2 + mr) continue;
        if (across > sideL + mr || -across > sideR + mr) continue;
        hit.add(m); H().apply(e, m, scale(pk(), k)); n++;
      }
      T.r422CoalFissureHits = n;
    } });
  }

  const wc = T.wrapCast;
  T.wrapCast = function (e, def, rank, raw) {
    if (def && (def.id === "kiln_hook" || def.id === "coal_lance") && typeof raw === "function") {
      const raw2 = function (e2, d2, rk) { if (def.id === "kiln_hook") kilnHook(e2, d2, rk); else coalLance(e2, d2, rk); };
      return wc.call(this, e, def, rank, raw2);
    }
    return wc.apply(this, arguments);
  };

  // Refuse a press that has no foe to aim at, before Focus or the cooldown is spent. A foe within the 7-tile
  // acquire range still lets the existing approach walk in.
  function hookCastSkill() {
    const A = root.ASHBOUND; if (!A || !A.castSkill || A.castSkill.__r422) return !!A;
    const orig = A.castSkill;
    A.castSkill = function (id) {
      try {
        const s = A.state;
        if ((id === "kiln_hook" || id === "coal_lance") && s && s.player && s.world && s.mode === "play") {
          const has = id === "kiln_hook" ? (hookTarget(s) || anyAcquire(s)) : (coalTarget(s) || anyAcquire(s));
          if (!has) { T.r422Refused = (T.r422Refused || 0) + 1; return { ok: false, reason: "No foe to aim at." }; }
        }
      } catch (x) {}
      return orig.apply(this, arguments);
    };
    A.castSkill.__r422 = true;
    return true;
  }
  if (!hookCastSkill()) { let tries = 0; const iv = setInterval(() => { if (hookCastSkill() || ++tries > 200) clearInterval(iv); }, 50); }

  // Tooltips: live lane, reach and fissure numbers.
  if (typeof T.rankLines === "function") {
    const rl = T.rankLines;
    T.rankLines = function (d, rank) {
      const lines = rl.apply(this, arguments);
      if (!d || (d.id !== "kiln_hook" && d.id !== "coal_lance")) return lines;
      const e = root.ASHBOUND && root.ASHBOUND.state;
      const n1 = (v) => String(Math.round(v * 10) / 10);
      const area = e && e.player ? areaOf(e, d.id) : 1;
      const fissure = () => {
        const parts = e && root.ABHitEst && root.ABHitEst.parts ? root.ABHitEst.parts(e, d, Math.max(1, rank || 1)) : null;
        if (!parts) return null;
        const k = ((d.params || {}).fissurePct != null ? d.params.fissurePct : P.coal.fissurePct) / 100;
        let lo = 0, hi = 0;
        for (const el of ["phys", "fire", "cold", "light", "poison", "holy", "magic"]) { const v = parts[el]; if (!Array.isArray(v) || !(v[1] > 0)) continue; lo += v[0] * k; hi += v[1] * k; }
        const fmt = (v) => v >= 10000 ? n1(v / 1000) + "k" : String(Math.round(v));
        lo = Math.round(lo); hi = Math.round(hi);
        return (lo === hi ? fmt(lo) : fmt(lo) + "\u2013" + fmt(hi)) + " damage";
      };
      return (lines || []).map((l) => typeof l !== "string" ? l : l.replace(/\{r422\.(reach|lane|lance|cross|delay|fissure)\}/g, (m, key) => {
        if (key === "reach") return n1(P.hook.castRange);
        if (key === "lane") return n1(P.hook.laneWidth * area);
        if (key === "end") return String(P.hook.endDist);
        if (key === "lance") return n1(P.coal.maxLen);
        if (key === "cross") return n1(P.coal.crossHalf * 2 * area);
        if (key === "delay") return n1(P.coal.splitSec - P.coal.thrustSec);
        if (key === "fissure") return fissure() || "60% damage";
        return m;
      }));
    };
  }

  // The skill detail panel builds its lines with the tree's internal rankLines, so live tooltip numbers are
  // exposed as params.r422.* and filled by the panel's own {ns.path} token pass.
  function liveTokens() {
    const D = root.ASHBOUND_DATA || {};
    const defs = [];
    for (const d of D.skills || []) if (d && (d.id === "kiln_hook" || d.id === "coal_lance")) defs.push(d);
    const by = D.skillTreesByClass || {};
    for (const c of Object.keys(by)) for (const t of by[c].trees || []) for (const n of t.nodes || []) if (n && n.skill && typeof n.skill === "object" && (n.skill.id === "kiln_hook" || n.skill.id === "coal_lance")) defs.push(n.skill);
    for (const d of defs) {
      d.params = d.params || {};
      if (d.params.r422 && d.params.r422.__live) continue;
      const e = () => root.ASHBOUND && root.ASHBOUND.state;
      const n1 = (v) => Math.round(v * 10) / 10;
      const obj = { __live: true };
      Object.defineProperties(obj, {
        reach: { enumerable: true, get: () => n1(P.hook.castRange) },
        end: { enumerable: true, get: () => P.hook.endDist },
        lane: { enumerable: true, get: () => { const s = e(); return n1(P.hook.laneWidth * (s && s.player ? areaOf(s, "kiln_hook") : 1)); } },
        lance: { enumerable: true, get: () => n1(P.coal.maxLen) },
        cross: { enumerable: true, get: () => { const s = e(); return n1(P.coal.crossHalf * 2 * (s && s.player ? areaOf(s, "coal_lance") : 1)); } },
        delay: { enumerable: true, get: () => n1(P.coal.splitSec - P.coal.thrustSec) },
        fissure: { enumerable: true, get: () => {
          const s = e(); const rank = s && s.sheet && s.sheet.ranks ? s.sheet.ranks.coal_lance : 1;
          const parts = s && root.ABHitEst && root.ABHitEst.parts ? root.ABHitEst.parts(s, d, Math.max(1, rank || 1)) : null;
          if (!parts) return "60% damage";
          const k = (d.params.fissurePct != null ? d.params.fissurePct : P.coal.fissurePct) / 100;
          let lo = 0, hi = 0;
          for (const el of ["phys", "fire", "cold", "light", "poison", "holy", "magic"]) { const v = parts[el]; if (!Array.isArray(v) || !(v[1] > 0)) continue; lo += v[0] * k; hi += v[1] * k; }
          const fmt = (v) => v >= 10000 ? n1(v / 1000) + "k" : String(Math.round(v));
          lo = Math.round(lo); hi = Math.round(hi);
          return (lo === hi ? fmt(lo) : fmt(lo) + "\u2013" + fmt(hi)) + " damage";
        } }
      });
      d.params.r422 = obj;
    }
    return defs.length;
  }
  if (!liveTokens()) { let lt = 0; const iv2 = setInterval(() => { if (liveTokens() || ++lt > 200) clearInterval(iv2); }, 50); }


  T.r422 = { fx, reels, P, hookTarget, coalTarget, clear() { fx.length = 0; reels.length = 0; } };
})(typeof window !== "undefined" ? window : globalThis);

/* r422 painted effects (assets/fx/r422-warden.webp, oil-painted sprites).
   Later pass (ABSkillVfx.air, above characters): Kiln Hook's glowing chain and black-iron hook; Coal Lance's molten lance and split iron jaws.
   Ground pass (ABSkillFx.ground, under characters, like Miasma): scorched drag streaks and the molten cross fissure. */
(function (root) {
  "use strict";
  const R = root.ABTree && root.ABTree.r422; if (!R) return;
  const RECT = { chain: [8, 8, 640, 85], lance: [8, 101, 760, 93], scorch: [8, 202, 640, 122], fissure: [8, 332, 640, 270], hook: [784, 8, 420, 252], jaws: [784, 328, 300, 162] };
  // The painted hook's eye (where the chain ties on) sits near its left edge, middle height.
  const HOOK_EYE = 0.06;
  let IMG = null, OK = false;
  try {
    if (!/(?:^|[?&])fxart=0(?:&|$)/.test(location.search || "")) {
      IMG = new Image(); IMG.decoding = "async"; IMG.onload = function () { OK = true; }; IMG.src = "assets/fx/r422-warden.webp";
    }
  } catch (e) {}
  function level() {
    const st = root.ASHBOUND && root.ASHBOUND.state, set = st && st.settings || {};
    return set.particles === "off" ? 0 : (set.particles === "low" ? 1 : 2);
  }
  function on() { return OK && level() > 0; }
  function spr(ctx, n, x, y, w, h) { const r = RECT[n]; ctx.drawImage(IMG, r[0], r[1], r[2], r[3], x, y, w, h); }
  const stats = { hook: 0, lance: 0, fissure: 0, scorch: 0, jaws: 0 };
  function basisOf(g, p) { const o = g(p.x, p.y), a = g(p.x + 1, p.y), b = g(p.x, p.y + 1); return { ex: a.x - o.x, ey: a.y - o.y, fx: b.x - o.x, fy: b.y - o.y, unit: Math.hypot(a.x - o.x, a.y - o.y) || 40 }; }
  function live(e) {
    const w = e.world, pn = performance.now(), out = [];
    for (let i = R.fx.length - 1; i >= 0; i--) { const f = R.fx[i]; if (f.world !== w || (pn - f.t0) / 1000 > f.dur + 0.05) { R.fx.splice(i, 1); continue; } out.push(f); }
    return out;
  }
  // Draw a sprite stretched along a world segment, in the ground plane. hTiles = painted height.
  function along(ctx, g, B, n, x0, y0, x1, y1, hTiles, alpha, lift) {
    const a = g(x0, y0), b = g(x1, y1), L = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(L > 1) || !(alpha > 0.01)) return;
    const r = RECT[n], H = hTiles * B.unit, W = L;
    ctx.save(); ctx.translate(a.x, a.y - (lift || 0) * B.unit); ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
    ctx.globalAlpha = alpha;
    spr(ctx, n, 0, -H / 2, W, H);
    ctx.restore();
  }
  function ground(ctx, g, s, e) {
    if (!on() || !e || !e.world || !e.player || !g) return;
    const B = basisOf(g, e.player), pn = performance.now();
    ctx.save();
    try {
      ctx.globalCompositeOperation = "source-over";
      for (const f of live(e)) {
        const age = (pn - f.t0) / 1000;
        if (f.kind === "hook") {
          if (!f.trails || !f.trails.length) continue;
          const fade = age > 0.45 ? Math.max(0, 1 - (age - 0.45) / 0.9) : 1;
          if (age > 1.35) continue;
          // one scorched streak per dragged foe, from where it was caught to where it is now
          const groups = f.streaks || (f.streaks = []);
          for (const t of f.trails) groups.push(t);
          f.trails = [];
          const fade2 = age > 0.6 ? Math.max(0, 1 - (age - 0.6) / 1.0) : 1;
          for (const t of groups) { along(ctx, g, B, "scorch", t.x0, t.y0, t.x1, t.y1, 0.8, 0.9 * fade2, 0); stats.scorch++; }
          if (f.streaks.length > 200) f.streaks.splice(0, f.streaks.length - 200);
        } else if (f.kind === "lance" && f.split) {
          const sa = (pn - f.splitAt) / 1000;
          const grow = Math.min(1, sa / 0.08), fade = age > 0.5 ? Math.max(0, 1 - (age - 0.5) / 0.25) : 1;
          const px = -Math.sin(f.ang), py = Math.cos(f.ang);
          const lL = f.sideL * grow, lR = f.sideR * grow;
          const hgt = Math.max(1.6, f.depth * 1.6);
          if (lL > 0.15) { along(ctx, g, B, "fissure", f.tx, f.ty, f.tx + px * lL, f.ty + py * lL, hgt, 0.96 * fade, 0); stats.fissure++; }
          if (lR > 0.15) { along(ctx, g, B, "fissure", f.tx, f.ty, f.tx - px * lR, f.ty - py * lR, hgt, 0.96 * fade, 0); stats.fissure++; }
        }
      }
    } finally { ctx.restore(); }
  }
  // Screen rects (CSS px) of the bottom-right combat controls, cached briefly.
  let hudCache = { t: -1e9, rects: [] };
  function hudRects(ctx) {
    const now = performance.now();
    if (now - hudCache.t < 500) return hudCache.rects;
    const rects = [];
    try {
      const cv = ctx.canvas, cr = cv.getBoundingClientRect();
      const ids = ["skillbar", "btn-attack", "skill-ult", "ab-dodge", "flask-life", "flask-mana", "dock-right", "skill-0", "skill-1", "skill-2", "skill-3"];
      for (const id of ids) {
        const el = document.getElementById(id); if (!el) continue;
        const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden") continue;
        const r = el.getBoundingClientRect(); if (r.width < 4 || r.height < 4) continue;
        rects.push([r.left - cr.left - 3, r.top - cr.top - 3, r.right - cr.left + 3, r.bottom - cr.top + 3]);
      }
      for (const el of document.querySelectorAll(".skill-btn, .flask")) {
        const r = el.getBoundingClientRect(); if (r.width < 4 || r.height < 4) continue;
        const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden") continue;
        rects.push([r.left - cr.left - 3, r.top - cr.top - 3, r.right - cr.left + 3, r.bottom - cr.top + 3]);
      }
    } catch (x) {}
    hudCache = { t: now, rects };
    return rects;
  }
  function late(ctx, g, s, e) {
    if (!on() || !e || !e.world || !e.player || !g) return;
    const B = basisOf(g, e.player), U = B.unit, pn = performance.now(), low = level() < 2;
    ctx.save();
    try {
      ctx.imageSmoothingEnabled = true;
      // r426: keep the Kiln Hook chain and hook off the bottom-right skill buttons and HUD (and the safe area they sit in).
      const hud = hudRects(ctx);
      for (const f of live(e)) {
        const age = (pn - f.t0) / 1000;
        if (f.kind === "hook") {
          ctx.save();
          if (hud.length) {
            const cv = ctx.canvas, t = ctx.getTransform(), k = t.a || 1;
            const cw = cv.clientWidth || cv.width / k, ch = cv.clientHeight || cv.height / k;
            ctx.beginPath(); ctx.rect(0, 0, cw, ch);
            for (const r of hud) ctx.rect(r[0], r[1], r[2] - r[0], r[3] - r[1]);
            ctx.clip("evenodd");
          }
          const p = f.px && !f.px.dead ? f.px : f;
          const dx = Math.cos(f.ang), dy = Math.sin(f.ang);
          let head; // distance of the hook head from the Warden
          if (age < 0.15) head = 0.5 + (f.len - 0.5) * (age / 0.15);
          else if (age < 0.45) head = f.len;
          else head = f.len * Math.max(0.12, 1 - (age - 0.45) / 0.15);
          const fade = age > 0.5 ? Math.max(0, 1 - (age - 0.5) / 0.1) : 1;
          const taut = age >= 0.15;
          const glow = taut && !low;
          // chain from the Warden's hand to the hook eye
          const hx = p.x + dx * head, hy = p.y + dy * head;
          const a = g(p.x, p.y), b = g(hx, hy);
          ctx.save();
          if (glow) { ctx.shadowColor = "rgba(255,170,40,0.85)"; ctx.shadowBlur = Math.max(3, U * 0.16); }
          along(ctx, g, B, "chain", p.x + dx * 0.25, p.y + dy * 0.25, hx, hy, taut ? 1.5 : 1.3, 1.0 * fade, 0.45);
          ctx.restore();
          // hook head: the painted hook, its eye at the chain end, curving forward
          const hookLen = 2.2, r = RECT.hook, hh = hookLen * r[3] / r[2];
          ctx.save(); ctx.translate(b.x, b.y - U * 0.45); ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
          ctx.globalAlpha = 0.98 * fade;
          if (glow) { ctx.shadowColor = "rgba(255,140,30,0.9)"; ctx.shadowBlur = Math.max(3, U * 0.2); }
          spr(ctx, "hook", -hookLen * HOOK_EYE * U, -hh * U * 0.5, hookLen * U, hh * U);
          ctx.restore();
          if (!low) {
            ctx.save(); ctx.globalCompositeOperation = "lighter";
            along(ctx, g, B, "chain", p.x + dx * 0.25, p.y + dy * 0.25, hx, hy, taut ? 1.5 : 1.3, 1.0 * fade, 0.45);
            ctx.restore();
          }
          stats.hook++; stats.lastHook = { age: +age.toFixed(2), head: +head.toFixed(2), len: +f.len.toFixed(2), a: [Math.round(a.x), Math.round(a.y)], b: [Math.round(b.x), Math.round(b.y)], U: +U.toFixed(1), fade, alpha: ctx.globalAlpha, comp: ctx.globalCompositeOperation };
          ctx.restore();
        } else if (f.kind === "lance") {
          const dx = Math.cos(f.ang), dy = Math.sin(f.ang);
          const tipMax = f.len;
          let tip;
          if (age < 0.12) tip = 0.6 + (tipMax - 0.6) * (age / 0.12);
          else tip = tipMax;
          const fade = age > 0.5 ? Math.max(0, 1 - (age - 0.5) / 0.25) : 1;
          const lanceLen = Math.min(3.2, Math.max(1.6, tip));
          const tail = Math.max(0, tip - lanceLen);
          const glowing = age >= 0.12 && age < 0.42;
          ctx.save();
          if (!low) { ctx.shadowColor = "rgba(255,150,40,0.8)"; ctx.shadowBlur = Math.max(3, U * (glowing ? 0.22 : 0.12)); }
          along(ctx, g, B, "lance", f.x + dx * tail, f.y + dy * tail, f.x + dx * tip, f.y + dy * tip, lanceLen * RECT.lance[3] / RECT.lance[2] * 3.2, 0.98 * fade, 0.42);
          ctx.restore();
          stats.lance++;
          if (age >= 0.2) {
            // the embedded head splits open into two broad iron jaws
            const u = Math.min(1, (age - 0.2) / 0.22);
            const size = (1.3 + 0.9 * u) * (f.split ? 1.15 : 1);
            const ex = f.x + dx * tip, ey = f.y + dy * tip;
            const o = g(ex, ey), q = g(ex + dx, ey + dy);
            const jf = age > 0.5 ? fade : 1;
            ctx.save(); ctx.translate(o.x, o.y - U * 0.35); ctx.rotate(Math.atan2(q.y - o.y, q.x - o.x));
            ctx.globalAlpha = 0.97 * jf * Math.min(1, u * 2 + 0.2);
            if (!low) { ctx.shadowColor = "rgba(255,190,60,0.85)"; ctx.shadowBlur = Math.max(3, U * 0.2); }
            const jw = size * U, jh = jw * RECT.jaws[3] / RECT.jaws[2];
            spr(ctx, "jaws", -jw * 0.5, -jh * 0.5, jw, jh);
            ctx.restore();
            stats.jaws++;
          }
        }
      }
    } finally { ctx.restore(); }
  }
  root.ABR422Fx = { ground, late, on, stats: function () { return Object.assign({ loaded: OK }, stats); } };
})(typeof window !== "undefined" ? window : globalThis);
