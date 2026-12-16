/* v93r (Scott pt1712u): hero slides along monsters and pushes trash aside; monsters never snap or moonwalk.
   data/movement.json. Talks to the game through attach({ blocked, move }). on:false (or missing data) = v93p. */
(function (root) {
  "use strict";
  let blocked = function () { return false; };
  let move = function (w, e, dx, dy) { e.x += dx; e.y += dy; };
  function attach(api) {
    if (!api) return;
    if (typeof api.blocked === "function") blocked = api.blocked;
    if (typeof api.move === "function") move = api.move;
  }
  function cfg() { const d = root.ASHBOUND_DATA; return d && d.movement && d.movement.on !== false ? d.movement : null; }
  function on() { return !!cfg(); }
  const num = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);

  function isHard(m, H) {
    const h = H.hard || {};
    if (m.boss) return h.boss !== false;
    if (m.mini) return h.mini !== false;
    const ranks = h.bigRanks || ["elite"];
    if (ranks.includes(m.rank)) {
      if ((m.radius || 0.3) >= num(h.bigRadius, 0.6)) return true;
      if ((h.bigShapes || []).includes(m.shape)) return true;
    }
    return false;
  }
  function heroR(p, H) { return (p.radius || 0.34) * num(H.heroRadiusMul, 0.8); }
  function bodyR(p, m, H) {
    return heroR(p, H) + (isHard(m, H) ? (m.radius || 0.3) : (m.radius || 0.3) * num(H.softRadiusMul, 0.85)) + num(H.pad, 0);
  }
  function near(e, p, H, extra) {
    const out = [];
    for (const m of e.monsters || []) {
      if (m.dead || m.friendly) continue;
      const R = bodyR(p, m, H) + (extra || 0);
      const dx = p.x - m.x, dy = p.y - m.y;
      if (dx * dx + dy * dy < R * R) out.push(m);
    }
    return out;
  }
  // free distance a monster can move along (ux,uy) before a wall, up to max
  function room(w, m, ux, uy, max) {
    const r = m.radius || 0.3;
    if (!blocked(w, m.x + ux * max, m.y + uy * max, r)) return max;
    let lo = 0, hi = max;
    for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2; if (!blocked(w, m.x + ux * mid, m.y + uy * mid, r)) lo = mid; else hi = mid; }
    return lo;
  }

  // true if (tx,ty) is inside a blocking body and closer to it than (p.x,p.y) is
  function deeper(list, p, tx, ty, H, squeezing) {
    for (const m of list) {
      const hard = isHard(m, H);
      if (!hard && squeezing) continue;
      const R = bodyR(p, m, H);
      const d1 = Math.hypot(tx - m.x, ty - m.y);
      if (d1 >= R - 1e-6) continue;
      const d0 = Math.hypot(p.x - m.x, p.y - m.y);
      if (d1 < Math.min(d0, R) - 1e-4) return true;
    }
    return false;
  }

  /* Hero step vs monster bodies. Called where abPlayerResolve ran: the hero has already moved x0,y0 -> p.x,p.y through walls. */
  function heroResolve(e, p, x0, y0, dt) {
    const C = cfg(); if (!C || !e || !p) return false;
    const H = C.hero || {}; const w = e;
    dt = dt > 0 ? dt : 1 / 60;
    p._slideOut = false;
    const dx = p.x - x0, dy = p.y - y0, want = Math.hypot(dx, dy);
    const sq = H.squeeze || {};
    const squeezing = !!p._sqzOn;
    // bodies that matter: anything the step could touch
    const list = [];
    for (const m of e.monsters || []) {
      if (m.dead || m.friendly) continue;
      if (Math.abs(m.x - p.x) > 3 || Math.abs(m.y - p.y) > 3) continue;
      list.push(m);
    }
    if (want > 1e-6) {
      const ux = dx / want, uy = dy / want;
      // sub-steps so a fast step cannot tunnel
      const n = Math.max(1, Math.ceil(want / 0.12));
      p.x = x0; p.y = y0;
      let held = false;
      for (let s = 0; s < n; s++) {
        let sx = dx / n, sy = dy / n;
        for (let it = 0; it < 3; it++) {
          // find the blocking body most against the step
          let worst = null, wn = 0, wnx = 0, wny = 0;
          for (const m of list) {
            const hard = isHard(m, H);
            if (!hard && squeezing) continue;
            const R = bodyR(p, m, H);
            const tx = p.x + sx, ty = p.y + sy;
            const ex = tx - m.x, ey = ty - m.y, d1 = Math.hypot(ex, ey);
            if (d1 >= R) continue;
            const d0 = Math.hypot(p.x - m.x, p.y - m.y);
            if (d1 >= d0 - 1e-9 && d0 < R) continue; // already overlapping and not going deeper: allow out
            if (d0 >= R - 1e-9 || d0 < 1e-6) {
              // contact normal from the current position (or from the monster if on top)
              let nx, ny;
              if (d0 < 1e-6) { nx = -ux; ny = -uy; } else { nx = (p.x - m.x) / d0; ny = (p.y - m.y) / d0; }
              const into = sx * nx + sy * ny;
              if (into >= 0) continue;
              if (!worst || into < wn) { worst = m; wn = into; wnx = nx; wny = ny; }
            } else {
              // started inside: normal from current pos
              const nx = (p.x - m.x) / (d0 || 1e-6), ny = (p.y - m.y) / (d0 || 1e-6);
              const into = sx * nx + sy * ny;
              if (into >= 0) continue;
              if (!worst || into < wn) { worst = m; wn = into; wnx = nx; wny = ny; }
            }
          }
          if (!worst) break;
          held = true;
          // slide: drop the part of the step pointing into the body
          sx -= wn * wnx; sy -= wn * wny;
          if (!isHard(worst, H)) {
            // shove the trash aside along the normal (away from the hero), limited by speed and by the room behind it
            const push = Math.min(-wn, num(H.shoveSpeed, 3.2) * dt / n + 1e-6);
            const rm = room(w, worst, -wnx, -wny, push / Math.max(0.05, num(H.shoveRoomFrac, 0.6)));
            const k = Math.min(push, rm * num(H.shoveRoomFrac, 0.6));
            if (k > 1e-5) move(w, worst, -wnx * k, -wny * k);
          }
        }
        // apply the sub-step if the end point is not inside a wall
        let tx = p.x + sx, ty = p.y + sy;
        if (deeper(list, p, tx, ty, H, squeezing)) {
          // try the slide result scaled down, else stay
          let ok = false;
          for (const f of [0.5, 0.25]) { if (!deeper(list, p, p.x + sx * f, p.y + sy * f, H, squeezing)) { tx = p.x + sx * f; ty = p.y + sy * f; ok = true; break; } }
          if (!ok) { tx = p.x; ty = p.y; }
        }
        if (!blocked(w, tx, ty, p.radius || 0.34)) { p.x = tx; p.y = ty; }
        else if (!blocked(w, tx, p.y, p.radius || 0.34)) p.x = tx;
        else if (!blocked(w, p.x, ty, p.radius || 0.34)) p.y = ty;
      }
      // squeeze bookkeeping
      if (sq.on !== false) {
        const got = Math.hypot(p.x - x0, p.y - y0);
        if (held && got < num(sq.stuckFrac, 0.35) * want) {
          p._sqzT = (p._sqzT || 0) + dt; p._sqzFree = 0;
          if (p._sqzT >= num(sq.squeezeAfterSec, 0.18)) p._sqzOn = true;
        } else {
          p._sqzFree = (p._sqzFree || 0) + dt;
          if (p._sqzFree >= num(sq.releaseSec, 0.25)) { p._sqzT = 0; p._sqzOn = false; }
        }
        if (p._sqzOn && squeezing) {
          // while squeezing, slow the hero a bit
          const k = num(sq.squeezeSpeedMul, 0.6);
          p.x = x0 + (p.x - x0) * k; p.y = y0 + (p.y - y0) * k;
          // never end inside a hard body
          for (const m of list) if (isHard(m, H)) {
            const R = bodyR(p, m, H), d = Math.hypot(p.x - m.x, p.y - m.y);
            if (d < R && d < Math.hypot(x0 - m.x, y0 - m.y)) { p.x = x0; p.y = y0; break; }
          }
        }
        p._slideOut = !!p._sqzOn;
      }
    } else {
      p._sqzFree = (p._sqzFree || 0) + dt;
      if (p._sqzFree >= num(sq.releaseSec, 0.25)) { p._sqzT = 0; p._sqzOn = false; }
    }
    // ease leftover overlap with soft bodies apart (monster gives way first), never a snap
    const po = num(H.pushOutSpeed, 1.5) * dt;
    if (po > 0 && !p._sqzOn) {
      for (const m of list) {
        if (isHard(m, H)) continue;
        const R = bodyR(p, m, H);
        let d = Math.hypot(p.x - m.x, p.y - m.y);
        if (d >= R - 1e-6) continue;
        let nx, ny;
        if (d < 1e-6) { nx = 1; ny = 0; d = 0; } else { nx = (p.x - m.x) / d; ny = (p.y - m.y) / d; }
        const need = Math.min(R - d, po);
        const rm = room(w, m, -nx, -ny, need);
        const k = Math.min(need, rm);
        if (k > 1e-5) move(w, m, -nx * k, -ny * k);
      }
    }
    return true;
  }

  /* Monster vs hero: a monster that ends the frame inside the hero's body is eased out (monster moves, capped per frame), also while the hero
     squeezes through (_slideOut used to switch this off, which let monsters stand on the hero). Hard bodies push the hero out instead, gently. */
  function separateHero(e, p, dt) {
    const C = cfg(); if (!C || !e || !p || p.dead) return;
    const H = C.hero || {}, M = C.monster || {};
    dt = dt > 0 ? dt : 1 / 60;
    const cap = num(M.heroPushCap, 0.06), frac = num(M.heroPushFrac, 0.5);
    for (const m of e.monsters || []) {
      if (m.dead || m.friendly) continue;
      const hard = isHard(m, H);
      const R = (p.radius || 0.34) * num(H.visualSepMul, 0.9) + (m.radius || 0.3) * (hard ? 1 : num(H.softRadiusMul, 0.85));
      let d = Math.hypot(p.x - m.x, p.y - m.y);
      if (d >= R - 1e-6) continue;
      let nx, ny;
      if (d < 1e-6) { const a = (Math.abs(m.x * 7.3 + m.y * 3.1) % 6.283); nx = Math.cos(a); ny = Math.sin(a); d = 0; } else { nx = (m.x - p.x) / d; ny = (m.y - p.y) / d; }
      const need = (R - d) * frac;
      if (hard) {
        // boss / big elite: the hero gives way, capped
        const k = Math.min(need, cap);
        const tx = p.x - nx * k, ty = p.y - ny * k;
        if (!blocked(e, tx, ty, p.radius || 0.34)) { p.x = tx; p.y = ty; }
        continue;
      }
      // v93q1: soft body sunk deep inside the hero (below monster.softDeepFrac of the radii sum): ease it out at the full v93q cap so nothing stacks on the hero
      let capS = cap;
      if (!hard && M.softDeepFrac != null && d < num(M.softDeepFrac, 0.7) * ((p.radius || 0.34) + (m.radius || 0.3))) capS = Math.max(cap, num(M.heroPushCapDeep, 0.06));
      let k = Math.min(need, capS);
      const rm = room(e, m, nx, ny, k);
      const km = Math.min(k, rm);
      if (km > 1e-5) move(e, m, nx * km, ny * km);
      const rest = k - km;
      if (rest > 1e-4 && !p._sqzOn) {
        const tx = p.x - nx * rest, ty = p.y - ny * rest;
        if (!blocked(e, tx, ty, p.radius || 0.34)) { p.x = tx; p.y = ty; }
      }
    }
  }

  /* Monster crowd: called after separation. Caps nothing here; smoothing lives in ABPhysics via tune hooks below. */
  function monsterTune() { const C = cfg(); return C ? (C.monster || {}) : null; }

  /* After all monster movement this frame: blocked hold + face the way it moves. */
  function monsterFrame(e, p, dt) {
    const C = cfg(); if (!C || !e) return;
    const M = C.monster || {}, B = M.blocked || {};
    for (const m of e.monsters || []) {
      if (m.dead) { m._slX = null; continue; }
      if (m._slX == null) { m._slX = m.x; m._slY = m.y; continue; }
      const mx = m.x - m._slX, my = m.y - m._slY, md = Math.hypot(mx, my);
      m._slX = m.x; m._slY = m.y;
      if (m.friendly) continue;
      if (M.faceMove !== false && md > 0.004 && m.state === "chase") {
        const fx = Math.cos(m.facing || 0), fy = Math.sin(m.facing || 0);
        const back = (mx * fx + my * fy) / md;
        if (back < -0.35) m.facing = Math.atan2(my, mx); // ranged kiting back included: it faces the way it drifts
      }
    }
  }
  function monsterBegin(e) {
    const C = cfg(); if (!C || !e) return;
    for (const m of e.monsters || []) { if (!m.dead) { m._slX = m.x; m._slY = m.y; } }
  }

  /* Melee reach fairness: a melee monster's attack range (start + hit) is capped at bodies-touching + slack, so it cannot hit
     across a visible gap. base = the v93p reach. Damage numbers unchanged. */
  function meleeReach(m, p, base) {
    const C = cfg(); if (!C || !m || !p || m.ranged) return base;
    const R = C.meleeReach; if (!R || R.on === false) return base;
    const cap = (m.radius || 0.3) * num(R.monsterRadiusMul, 1) + (p.radius || 0.34) + num(R.slack, 0.3);
    const floor = (m.radius || 0.3) + (p.radius || 0.34) + num(R.minSlack, 0.12);
    return Math.min(base, Math.max(cap, floor));
  }

  root.ABSlide = { meleeReach, attach, on, cfg, isHard: function (m) { const C = cfg(); return C ? isHard(m, C.hero || {}) : false; }, heroResolve, separateHero, monsterBegin, monsterFrame, monsterTune, bodyR: function (p, m) { const C = cfg(); return C ? bodyR(p, m, C.hero || {}) : 0; } };
})(typeof window !== "undefined" ? window : self);
