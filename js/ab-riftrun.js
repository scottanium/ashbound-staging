/* v93p timed progress rifts (data/riftrun.json). Scott chose the 6-minute timer.
   A rift = cfg.levels worlds built by index.html Hs() (each cfg.level.size tiles square, denser packs), linked by a portal on each
   level's far arch. One run object is shared by every level: timer, progress bar, the pre-built rift guardian and loot tallies.
   Kills fill the bar (rank weights); at 100% the guardian spawns near the hero (open, reachable floor, short telegraph) on whatever
   level the hero is on. Guardian dead = rift complete: index.html Hl() asks beat() to decide tier-up / ladder time, then finish()
   shows the end card. Only the guardian drops items; trash gives health orbs and auto-picked gold. enabled:false = v93o rifts. */
(function (root) {
  "use strict";
  var DEF = { enabled: false, timeLimit: 360, levels: 2, level: { size: 28, packMul: 1, packSize: [2, 4] }, progress: { weights: { normal: 1, champion: 4, elite: 7 }, fullClear: 1.2 },
    boss: { telegraph: 1.4, near: [3, 5.5] }, fastClear: { steps: [] }, loot: { trashItems: false, goldMul: 1, orbChance: { normal: 0.05, champion: 0.3, elite: 0.6 }, orbHeal: 0.18, orbPull: 1.4, orbLife: 45, bossCache: 0, overTimeLootMul: 0.5 },
    hud: { widthPct: 0.36, maxW: 300, minW: 170, top: 2, warnAt: 60 }, text: {} };
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { var c = D().riftrun; if (!c) return DEF; return c; }
  function on() { var c = D().riftrun; return !!(c && c.enabled); }
  function num(v, d) { return typeof v === "number" && isFinite(v) ? v : d; }
  function T(k, d) { var t = cfg().text || {}; return t[k] != null ? t[k] : d; }
  function fill(s, o) { s = String(s); for (var k in o) s = s.split("{" + k + "}").join(String(o[k])); return s; }
  function fmt(sec) { sec = Math.max(0, Math.floor(sec)); var m = Math.floor(sec / 60), s = sec % 60; return m + ":" + (s < 10 ? "0" : "") + s; }
  function st() { return root.ASHBOUND && ASHBOUND.state; }
  function weight(m) { var w = (cfg().progress || {}).weights || {}; var r = m.mini ? "elite" : (m.rank || "normal"); return num(w[r], num(w.normal, 1)); }

  /* ---- build: called by index.html Hs() for the floor spec, and um()/colRift() once per rift ---- */
  function spec() { var L = cfg().level || {}; return { size: num(L.size, 28) | 0, packMul: num(L.packMul, 1), packSize: L.packSize || [2, 4] }; }
  function bossTiers() { return [4, 8, 12]; }
  function setup(w1, makeLevel) {
    var C = cfg(), n = Math.max(1, num(C.levels, 2) | 0), lv = [w1], i;
    for (i = 1; i < n; i++) lv.push(makeLevel(i));
    var run = { levels: lv, cur: 0, t: 0, limit: num(C.timeLimit, 360), prog: 0, got: 0, need: 1, boss: null, bossState: "wait", bossAt: 0, bossSpot: null,
      gold: 0, items: 0, orbs: 0, kills: 0, beat: null, done: false, tier: w1.riftTier, endShown: false };
    run.boss = w1.riftRunBoss || null;
    var total = 0, count = 0;
    lv.forEach(function (w, k) {
      w.riftRun = run; w.riftLevel = k; w.riftOrbs = [];
      if (k > 0) { w.riftModName = w1.riftModName; w.riftPen = w1.riftPen; }
      w.monsters.forEach(function (m) { if (!m.boss && !m.friendly) { m.rp = weight(m); total += m.rp; count++; } });
      /* portal: the far arch of every level but the last */
      var ex = (w.props || []).find(function (p) { return p.kind === "exit" && !p.town; });
      if (k < n - 1) {
        if (!ex) { ex = { uid: "rift-next-" + k, kind: "exit", x: w.exit.x, y: w.exit.y, radius: 0.3 }; w.props.push(ex); }
        ex.riftNext = true; ex.name = T("portalName", "Rift Portal");
      } else if (ex) { w.props.splice(w.props.indexOf(ex), 1); }
    });
    run.total = total; run.count = count; run.need = Math.max(1, total / num((C.progress || {}).fullClear, 1.2));
    return w1;
  }
  function runOf(w) { return w && w.kind === "rift" && w.riftRun ? w.riftRun : null; }

  /* v94c N-RiftTierLootScaling (Scott t2054u/t2058u): +bossCachePerStep guardian bonus rolls per bossCacheEveryTiers tiers past bossCacheFromTier. */
  function bossCacheFor(tier) {
    var L = cfg().loot || {}, base = num(L.bossCache, 0) | 0;
    var from = num(L.bossCacheFromTier, 30), every = num(L.bossCacheEveryTiers, 5), step = num(L.bossCachePerStep, 1);
    if (!(every > 0)) return base;
    tier = num(+tier, 1);
    return base + Math.floor(Math.max(0, tier - from) / every) * step;
  }

  /* ---- kills: called from index.html abOnCombatKilled with the drop list (a) before it hits the floor ---- */
  function drops(s, m, a, roll) {
    var w = s.world, run = runOf(w); if (!run || !on()) return a;
    var L = cfg().loot || {};
    if (m.boss && m === run.boss) {
      var out = a.slice(), k = bossCacheFor(w.riftTier || run.tier || 1) | 0, j; /* v94c: scales with rift tier past T30 */
      for (j = 0; j < k; j++) { var r = roll ? roll("elite") : []; for (var q = 0; q < r.length; q++) if (r[q] && r[q].rarity !== "gold" && r[q].rarity !== "potion") out.push(r[q]); }
      if (run.t > run.limit) { /* over time: keep half the item rolls (gold kept) */
        var keep = num(L.overTimeLootMul, 0.5), items = out.filter(function (x) { return x && x.rarity !== "gold"; }), goldx = out.filter(function (x) { return x && x.rarity === "gold"; });
        var nk = Math.max(1, Math.round(items.length * keep)); out = items.slice(0, nk).concat(goldx);
      }
      run.items += out.filter(function (x) { return x && x.rarity !== "gold"; }).length;
      return out;
    }
    if (m.boss) return a;
    /* trash: no items; gold auto-picked; maybe a health orb */
    var g = 0;
    for (var i = 0; i < a.length; i++) if (a[i] && a[i].rarity === "gold") g += a[i].amount || 0;
    if (L.trashItems) { a = a.filter(function (x) { return x.rarity !== "gold"; }); run.items += a.length; } else a = [];
    g = g > 0 ? Math.max(1, Math.round(g * num(L.goldMul, 1))) : 0;
    if (g) { s.player.gold += g; run.gold += g; if (!s._rrGoldSfx || (s.time || 0) - s._rrGoldSfx > 0.35) { s.sfx.push("gold"); s._rrGoldSfx = s.time || 0; } }
    var oc = L.orbChance || {}, rk = m.mini ? "elite" : (m.rank || "normal");
    if (Math.random() < num(oc[rk], 0)) (w.riftOrbs = w.riftOrbs || []).push({ x: m.x, y: m.y, age: 0 });
    return a;
  }
  /* v94a (Scott t1910u): the instant the Rift boss dies, kill/clear all remaining enemies and hostile projectiles cleanly (no extra loot spam). */
  function clearRemaining(s, w) {
    var run = runOf(w || (s && s.world)); if (!run) return 0;
    var cleared = 0, lvls = run.levels || (w ? [w] : []);
    for (var i = 0; i < lvls.length; i++) {
      var lw = lvls[i]; if (!lw) continue;
      var ms = lw.monsters || [];
      for (var j = 0; j < ms.length; j++) {
        var e = ms[j];
        if (!e || e.dead || e.friendly || e === run.boss) continue;
        e.hp = 0; e.dead = true; e.aggro = false; e.rp = 0; e.bossCleared = true; cleared++;
      }
      if (Array.isArray(lw.projectiles) && lw.projectiles.length) {
        lw.projectiles = lw.projectiles.filter(function (pr) { return pr && !(pr.fromMonster || pr.hostile || pr.team === "enemy" || pr.owner === "monster"); });
      }
    }
    return cleared;
  }
  /* v94d N-RiftBossSpawnClearsTrash (Scott t2107u): the instant the Rift bar fills (guardian coming) and again when the
     guardian arrives, remove every remaining non-boss Rift monster on every level quietly: no combat:killed event, so no volatile /
     frost-death / exploder bursts, no loot, no orbs, no progress. Also drop enemy projectiles, non-boss telegraphs, monster warn
     telegraphs and elite-mod ground hazards, so the guardian fight is a clean arena (like D3 Greater Rifts). data/riftrun.json bossClear. */
  var clearStats = { runs: 0, mobs: 0, projectiles: 0, telegraphs: 0 };
  function isEnemyProj(pr) { return !!(pr && (pr.owner === "monster" || pr.fromMonster || pr.hostile || pr.team === "enemy")); }
  function clearForGuardian(s, w) {
    var run = runOf(w || (s && s.world)); if (!run || !s) return 0;
    var C = cfg().bossClear || {}; if (C.enabled === false) return 0;
    var cleared = 0, lvls = run.levels || (w ? [w] : []);
    for (var i = 0; i < lvls.length; i++) {
      var lw = lvls[i]; if (!lw) continue;
      var ms = lw.monsters || [], keep = [];
      for (var j = 0; j < ms.length; j++) {
        var e = ms[j];
        if (!e || e.friendly || e.boss || e === run.boss || e.hireling) { keep.push(e); continue; }
        if (e.dead) { if (C.despawn === false) keep.push(e); continue; }
        e.hp = 0; e.dead = true; e.aggro = false; e.rp = 0; e.bossCleared = true; e.riftClearedQuiet = true;
        e.telegraph = null; e._cdHeavy = null;
        cleared++;
        if (C.despawn === false) keep.push(e);
      }
      lw.monsters = keep;
      if (Array.isArray(lw.projectiles) && lw.projectiles.length) lw.projectiles = lw.projectiles.filter(function (pr) { return !isEnemyProj(pr); });
    }
    if (Array.isArray(s.projectiles)) {
      var n0 = s.projectiles.length;
      s.projectiles = s.projectiles.filter(function (pr) { return !isEnemyProj(pr); });
      clearStats.projectiles += n0 - s.projectiles.length;
    }
    if (Array.isArray(s.telegraphs)) {
      var t0 = s.telegraphs.length;
      s.telegraphs = s.telegraphs.filter(function (t) { if (!t) return false; var src = t.src || t.sourceRef; return !!(t.boss || (src && src.boss) || (src && src === run.boss)); });
      clearStats.telegraphs += t0 - s.telegraphs.length;
    }
    try { if (root.ABEliteMods && ABEliteMods.clear) ABEliteMods.clear(); } catch (err) {}
    run.guardianCleared = (run.guardianCleared || 0) + cleared;
    clearStats.runs++; clearStats.mobs += cleared;
    return cleared;
  }
  function onKill(s, m) {
    var run = runOf(s.world); if (!run || !on() || run.done) return;
    run.kills++;
    if (m.rp) { run.got += m.rp; m.rp = 0; run.prog = run.got / run.need; }
    if (m && m.boss && m === run.boss) clearRemaining(s, s.world);
  }

  /* ---- per frame (index.html Hl) ---- */
  function walkable(w, x, y) {
    try { if (ASHBOUND.colBlocked && ASHBOUND.colBlocked(x, y, 0.45)) return false; } catch (e) {}
    if (x < 1.5 || y < 1.5 || x > w.w - 1.5 || y > w.h - 1.5) return false;
    return true;
  }
  function reach(w, a, b) { try { if (!root.ABMove || !ABMove.path) return true; var P = ABMove.path(w, a, b); return !!(P && (P.length > 1 || Math.hypot(a.x - b.x, a.y - b.y) < 1.5)); } catch (e) { return true; } }
  function spot(s) {
    var w = s.world, p = s.player, B = cfg().boss || {}, nr = B.near || [3, 5.5], best = null;
    for (var ring = 0; ring < 6 && !best; ring++) {
      var d = nr[0] + (nr[1] - nr[0]) * (ring / 5);
      for (var k = 0; k < 16; k++) {
        var an = (k / 16) * Math.PI * 2 + ring * 0.37, x = p.x + Math.cos(an) * d, y = p.y + Math.sin(an) * d;
        if (walkable(w, x, y) && reach(w, p, { x: x, y: y })) { best = { x: x, y: y }; break; }
      }
    }
    return best || { x: p.x + 0.8, y: p.y + 0.8 };
  }
  function tick(s, w, dt) {
    var run = runOf(w); if (!run || run.done) return;
    run.t += dt; w.riftTime = run.t;
    /* orbs */
    var L = cfg().loot || {}, orbs = w.riftOrbs || [], p = s.player;
    for (var i = orbs.length - 1; i >= 0; i--) {
      var o = orbs[i]; o.age += dt;
      var d = Math.hypot(o.x - p.x, o.y - p.y), pull = num(L.orbPull, 1.4);
      if (d < pull && d > 0.05) { var sp = Math.min(d, dt * 7); o.x += (p.x - o.x) / d * sp; o.y += (p.y - o.y) / d * sp; }
      if (d < 0.5) { var life = (s.sheet && s.sheet.life) || p.hp; if (!p.dead) { p.hp = Math.min(life, p.hp + life * num(L.orbHeal, 0.18) * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)); run.orbs++; s.sfx.push("potion"); } orbs.splice(i, 1); continue; }
      if (o.age > num(L.orbLife, 45)) orbs.splice(i, 1);
    }
    /* guardian */
    if (run.bossState === "wait" && run.prog >= 1 && run.boss) {
      run.bossState = "tele"; run.bossAt = run.t + num((cfg().boss || {}).telegraph, 1.4); run.bossSpot = spot(s); run.bossWorld = w;
      s.toasts.push({ text: T("bossComing", "The rift guardian is coming!"), t: 2.2, kind: "bad" });
      if ((cfg().bossClear || {}).onComing !== false) clearForGuardian(s, w);
    }
    if (run.bossState === "tele" && run.bossWorld !== w) { run.bossSpot = spot(s); run.bossWorld = w; run.bossAt = Math.max(run.bossAt, run.t + 0.6); }
    if (run.bossState === "tele" && run.t >= run.bossAt) {
      var b = run.boss; b.x = run.bossSpot.x; b.y = run.bossSpot.y; b.dead = false; if (root.ABMonGuard) ABMonGuard.add(w, b); else w.monsters.push(b); run.bossState = "up"; run.bossLevel = run.cur;
      if (b.aggro !== undefined) b.aggro = true;
      s.toasts.push({ text: fill(T("bossHere", "{name} has arrived."), { name: b.name || "The guardian" }), t: 2, kind: "bad" });
      clearForGuardian(s, w);
      try { s.camera && (s.camera.shake = Math.max(s.camera.shake || 0, 0.25)); } catch (e) {}
    }
  }
  function done(w) { var run = runOf(w); return !!(run && run.boss && run.bossState === "up" && run.boss.dead); }
  function beat(w) { var run = runOf(w); return !!(run && run.t <= run.limit); }
  function finish(s, w, info) {
    var run = runOf(w); if (!run) return;
    clearRemaining(s, w);
    run.done = true; run.beat = !!info.beat; run.fk = info.fk || 0; run.endShown = true; run.best = info.best;
    var tier = run.tier, msg = run.beat ? fill(T("beat", "Beat the timer: {time} of {limit}"), { time: fmt(run.t), limit: fmt(run.limit) }) : fill(T("over", "Over time: {time} (limit {limit})"), { time: fmt(run.t), limit: fmt(run.limit) });
    s.toasts.push({ text: fill(T("endTitle", "Rift {tier} complete"), { tier: tier }) + ". " + msg, t: 3, kind: run.beat ? "good" : "bad" });
    endCard(run);
  }
  /* portal: index.html interact() asks first; true = handled */
  function interact(e) {
    if (!e || !e.riftNext) return false;
    var s = st(), run = runOf(s && s.world); if (!run) return false;
    return usePortal();
  }
  function usePortal() {
    var s = st(), run = runOf(s && s.world); if (!run || run.cur >= run.levels.length - 1) return false;
    var nw = run.levels[run.cur + 1]; run.cur++; nw.riftTime = run.t;
    if (ASHBOUND.riftGo) ASHBOUND.riftGo(nw); else s.world = nw;
    s.toasts.push({ text: fill(T("level", "Level {a}/{b}"), { a: run.cur + 1, b: run.levels.length }), t: 1.6, kind: "" });
    return true;
  }

  /* ---- ground: orbs, the portal glow and the guardian telegraph (index.html ground pass; g = world -> screen) ---- */
  function ring(ctx, g, x, y, r, col, lw, fillCol) {
    ctx.beginPath(); for (var k = 0; k <= 24; k++) { var an = k / 24 * Math.PI * 2, q = g(x + Math.cos(an) * r, y + Math.sin(an) * r); if (k) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }
    if (fillCol) { ctx.fillStyle = fillCol; ctx.fill(); } if (col) { ctx.strokeStyle = col; ctx.lineWidth = lw || 2; ctx.stroke(); }
  }
  function ground(ctx, g, s, S) {
    var w = S && S.world, run = runOf(w); if (!run || typeof g !== "function") return;
    var t = (S.time || 0); ctx.save();
    (w.riftOrbs || []).forEach(function (o) {
      var c = g(o.x, o.y), r = Math.max(3, s * 0.16), bob = Math.sin(t * 4 + o.x) * r * 0.25;
      ring(ctx, g, o.x, o.y, 0.22, null, 0, "rgba(0,0,0,0.28)");
      var gr = ctx.createRadialGradient(c.x, c.y - r - bob, 1, c.x, c.y - r - bob, r * 1.8); gr.addColorStop(0, "#ffd0c0"); gr.addColorStop(0.35, "#e0302a"); gr.addColorStop(1, "rgba(160,20,20,0)");
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(c.x, c.y - r - bob, r * 1.8, 0, Math.PI * 2); ctx.fill();
    });
    (w.props || []).forEach(function (p) { if (p.riftNext) { var a = 0.45 + 0.25 * Math.sin(t * 3); ring(ctx, g, p.x, p.y, 0.75, "rgba(170,120,255," + a + ")", Math.max(1.5, s * 0.05), "rgba(120,70,220," + (a * 0.35) + ")"); } });
    if (run.bossState === "tele" && run.bossSpot && run.bossWorld === w) {
      var left = Math.max(0, run.bossAt - run.t), tot = num((cfg().boss || {}).telegraph, 1.4), f = 1 - left / Math.max(0.1, tot);
      ring(ctx, g, run.bossSpot.x, run.bossSpot.y, 1.3, "rgba(255,90,40,0.85)", Math.max(2, s * 0.06), "rgba(255,60,20," + (0.12 + 0.25 * f) + ")");
      ring(ctx, g, run.bossSpot.x, run.bossSpot.y, 1.3 * f, "rgba(255,200,120,0.9)", Math.max(1.5, s * 0.04));
    }
    ctx.restore();
  }

  /* ---- HUD strip + end card (DOM) ---- */
  var hudEl = null, endEl = null, CSS_ID = "ab-riftrun-css";
  function css() {
    if (document.getElementById(CSS_ID)) return;
    var s = document.createElement("style"); s.id = CSS_ID;
    s.textContent = [
      "#ab-rifthud{position:absolute;z-index:4;pointer-events:none;box-sizing:border-box;display:flex;align-items:center;gap:6px;padding:2px 7px;height:18px;background:rgba(16,10,8,0.72);border:1px solid rgba(170,120,255,0.42);border-radius:7px;font-size:10px;line-height:1;color:#efe2cc;text-shadow:0 1px 2px #000;white-space:nowrap}",
      "#ab-rifthud .rr-time{font-variant-numeric:tabular-nums;font-weight:700;min-width:30px;color:#efe2cc}",
      "#ab-rifthud.warn .rr-time{color:#ffb44a}#ab-rifthud.over .rr-time{color:#ff5a4a}",
      "#ab-rifthud .rr-track{flex:1 1 auto;height:5px;background:#24162e;border-radius:99px;overflow:hidden;min-width:40px}",
      "#ab-rifthud .rr-track span{display:block;height:100%;width:0;background:linear-gradient(90deg,#7a4ae0,#c69cff);transition:width .12s linear}",
      "#ab-rifthud.full .rr-track span{background:linear-gradient(90deg,#ff7a2a,#ffd27a)}",
      "#ab-rifthud .rr-pct{font-variant-numeric:tabular-nums;min-width:28px;text-align:right;color:#d8c8ff}",
      "#ab-rifthud .rr-lv{color:rgba(236,222,200,0.7);font-size:9px}",
      "body.boss-up #ab-rifthud{display:none}",
      "body.riftrun-up #staging-badge{visibility:hidden!important}",
      "#ab-riftend{position:absolute;z-index:8;pointer-events:auto;}#ab-riftend{left:50%;top:calc(24px + var(--safe-t,0px));transform:translateX(-50%);width:min(280px,70vw);max-height:calc(100% - 96px);box-sizing:border-box;padding:5px 30px 6px 12px;background:rgba(18,12,10,0.94);border:1px solid #8d6840;border-radius:12px;color:#efe2cc;text-align:center;font-size:11.5px;line-height:1.35;box-shadow:0 8px 24px rgba(0,0,0,.6)}",
      "#ab-riftend *{pointer-events:auto}",
      "#ab-riftend h3{margin:0 0 3px;font-family:var(--serif,serif);font-size:14px;color:#ffd08a;font-weight:600}",
      "#ab-riftend .rr-x{position:absolute;right:3px;top:2px;width:28px;height:28px;min-height:28px;margin:0;padding:0;border:0;background:none;color:#cbb89a;font-size:18px;line-height:28px;font-weight:700}",
      "#ab-riftend .rr-btns{display:flex;gap:8px;justify-content:center;align-items:center;margin-top:5px}",
      "#ab-riftend .rr-btns button{margin-top:0}",
      "#ab-riftend .rr-leave{border-color:#6a5030;background:rgba(20,14,10,0.6);color:#cbb89a;font-weight:600;font-size:10.5px;padding:4px 10px}",
      "#ab-riftend .rr-hint{color:rgba(236,222,200,0.6);font-size:10px}",
      "#ab-riftend .rr-res{font-weight:700;font-size:12px;margin:1px 0 2px}#ab-riftend.beat .rr-res{color:#8be08a}#ab-riftend.over .rr-res{color:#ff7a5a}",
      "#ab-riftend p{margin:1px 0}#ab-riftend .rr-sub{color:rgba(236,222,200,0.78)}",
      "#ab-riftend button{margin-top:5px;min-height:30px;padding:4px 18px;border-radius:8px;border:1px solid #c9842a;background:#2a1a10;color:#ffd08a;font:inherit;font-weight:700}"
    ].join("\n");
    document.head.appendChild(s);
  }
  function rect(sel) { var e = document.querySelector(sel); if (!e) return null; var cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden" || e.classList.contains("hidden")) return null; var r = e.getBoundingClientRect(); return r.width > 1 ? r : null; }
  function hud() {
    if (!root.document || !document.body) return;
    var s = st(), w = s && s.world, run = runOf(w);
    var upNow = !!(run && on() && s.mode === "play" && !run.done); if (document.body.classList.contains("riftrun-up") !== upNow) document.body.classList.toggle("riftrun-up", upNow); /* the strip takes the staging badge slot, like the boss bar */
    if (!run || !on() || s.mode !== "play") { if (hudEl) hudEl.style.display = "none"; if (endEl && !runOf(w)) closeCard(); return; }
    css();
    var host = document.getElementById("hud") || document.body;
    if (!hudEl) { hudEl = document.createElement("div"); hudEl.id = "ab-rifthud"; hudEl.setAttribute("aria-label", "Rift timer and progress"); hudEl.innerHTML = '<span class="rr-time"></span><span class="rr-track"><span></span></span><span class="rr-pct"></span><span class="rr-lv"></span>'; }
    if (hudEl.parentNode !== host) host.appendChild(hudEl);
    hudEl.style.display = run.done ? "none" : "";
    var H = cfg().hud || {}, ins = (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0 };
    var tb = rect("#topbar"), mm = rect("#btn-mute") || rect("#minimap");
    var L = (tb ? tb.right : ins.left + 220) + 8, R = (mm ? mm.left : innerWidth - ins.right - 110) - 8;
    var wd = Math.max(num(H.minW, 170), Math.min(num(H.maxW, 300), innerWidth * num(H.widthPct, 0.36), R - L));
    hudEl.style.left = Math.round((L + R) / 2 - wd / 2) + "px"; hudEl.style.width = Math.round(wd) + "px"; hudEl.style.top = Math.round((ins.top || 0) + num(H.top, 2)) + "px";
    var left = run.limit - run.t, over = left < 0;
    hudEl.classList.toggle("over", over); hudEl.classList.toggle("warn", !over && left <= num(H.warnAt, 60)); hudEl.classList.toggle("full", run.prog >= 1);
    hudEl.children[0].textContent = over ? "+" + fmt(-left) : fmt(left);
    hudEl.children[1].firstChild.style.width = Math.min(100, run.prog * 100).toFixed(1) + "%";
    hudEl.children[2].textContent = Math.floor(run.prog * 100) + "%";
    hudEl.children[3].textContent = run.levels.length > 1 ? (run.cur + 1) + "/" + run.levels.length : "";
  }
  function metaText(w) { var run = runOf(w); if (!run) return null; var left = run.limit - run.t; return left >= 0 ? fill(T("meta", "{left} left"), { left: fmt(left) }) : fill(T("metaOver", "+{over} over"), { over: fmt(-left) }); }
  /* v93p1: the end card only reports the result. Got it, the X or a tap outside closes it and leaves the hero in the rift
     with the guardian pile on the ground; leaving is the Leave the Rift exit, the Town portal button, or the card's Leave rift. */
  var closedRun = null, outsideArm = null;
  function closeCard() {
    if (endEl) { closedRun = endEl._run || closedRun; endEl.remove(); endEl = null; }
    if (outsideArm) { document.removeEventListener("pointerdown", outsideArm, true); outsideArm = null; }
  }
  function leaveRift() {
    closeCard();
    /* same as stepping on the Leave the Rift exit (instant), not the Town portal's 2.3 s channel that a hit cancels */
    var w = st() && st().world; if (!w || w.kind !== "rift") return;
    var ex = (w.props || []).find(function (q) { return q.uid === "rift-out"; });
    try { if (ex && root.ABZones && ABZones._go && ABZones.riftReturn) { ABZones._go(ABZones.riftReturn("hearthveil"), "back"); return; } } catch (e) {}
    var b = document.getElementById("btn-portal"); if (b) b.click();
  }
  function endCard(run) {
    if (!root.document) return; css();
    closeCard();
    endEl = document.createElement("div"); endEl._run = run; endEl.id = "ab-riftend"; endEl.className = run.beat ? "beat" : "over";
    var lines = [];
    if (run.beat) {
      lines.push(run.fk > 1 ? fill(T("beatFast", "Fast clear: +{n} tiers unlocked"), { n: run.fk }) : fill(T("beatTier", "Tier {next} unlocked"), { next: run.tier + 1 }));
      lines.push(T("beatBest", "Ladder time saved"));
    } else { lines.push(T("overNo", "No tier-up, no ladder time")); lines.push(T("overLoot", "Guardian loot halved")); }
    var res = run.beat ? fill(T("beat", "Beat the timer: {time} of {limit}"), { time: fmt(run.t), limit: fmt(run.limit) }) : fill(T("over", "Over time: {time} (limit {limit})"), { time: fmt(run.t), limit: fmt(run.limit) });
    endEl.innerHTML = "<h3></h3><p class=rr-res></p>" + lines.map(function () { return "<p></p>"; }).join("") + "<p class=rr-sub></p><p class=rr-hint></p><div class=rr-btns><button type=button class=rr-ok></button><button type=button class=rr-leave></button></div><button type=button class=rr-x aria-label=Close></button>";
    endEl.querySelector("h3").textContent = fill(T("endTitle", "Rift {tier} complete"), { tier: run.tier });
    endEl.querySelector(".rr-res").textContent = res;
    var ps = endEl.querySelectorAll("p:not(.rr-res):not(.rr-sub)"); lines.forEach(function (l, i) { ps[i].textContent = l; });
    endEl.querySelector(".rr-sub").textContent = fill(T("gold", "Gold +{g}"), { g: run.gold }) + " \u00b7 " + fill(T("items", "Items {n}"), { n: run.items });
    var hint = endEl.querySelector(".rr-hint"); hint.textContent = T("lootHint", "Your loot is on the ground. Pick it up, then leave.");
    var bt = endEl.querySelector(".rr-ok"); bt.textContent = T("ok", "Got it");
    var lv = endEl.querySelector(".rr-leave"); lv.textContent = T("leave", "Leave rift");
    var xb = endEl.querySelector(".rr-x"); xb.textContent = "\u00d7";
    function swallow(ev) { ev.stopPropagation(); }
    ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup"].forEach(function (t) { endEl.addEventListener(t, swallow); });
    bt.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); closeCard(); });
    xb.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); closeCard(); });
    lv.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); leaveRift(); });
    outsideArm = function (ev) { if (endEl && !endEl.contains(ev.target)) closeCard(); };
    setTimeout(function () { if (outsideArm && endEl) document.addEventListener("pointerdown", outsideArm, true); }, 0);
    (document.getElementById("hud") || document.body).appendChild(endEl);
  }
  function fastClear() { return on() ? (cfg().fastClear || null) : null; }
  if (root.setInterval) setInterval(function () { try { hud(); } catch (e) {} }, 100);
  root.ABRiftRun = { on: on, cfg: cfg, spec: spec, setup: setup, runOf: runOf, drops: drops, bossCacheFor: bossCacheFor, onKill: onKill, clearRemaining: clearRemaining, clearForGuardian: clearForGuardian, clearStats: function () { return JSON.parse(JSON.stringify(clearStats)); }, tick: tick, done: done, beat: beat, finish: finish,
    interact: interact, usePortal: usePortal, ground: ground, hud: hud, metaText: metaText, fastClear: fastClear, fmt: fmt, bossTiers: bossTiers, endCard: endCard };
})(typeof window !== "undefined" ? window : this);
