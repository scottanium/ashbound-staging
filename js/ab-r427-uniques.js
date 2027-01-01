/* r427 (TTPC-376, Scott Dec 28 t2353u): distinct unique effects for the held Batch 3 amulets and boots,
   built from r376-notes/PLAN.md (r421 design, 90765565):
     Mere Pearl (Mirror Mere)          cold mirror pool that destroys enemy projectiles
     Unbanked Loop (Open Kiln)         lightning when a skill finishes recharging
     Banked Coal (Kept Coal)           absorb charge for heavy hits, refilled by dodging
     Stillbell (Strung Note)           lightning thread between separated foes
     Bitterheart Torc (Bitter Oath)    two bound foes; hits on one deal poison damage to the other
     Chorus Cord (Voices Between)      lightning lines from the hero to servants
     Black Glass Pendant (Black Mirror) crits leave mirrors that shatter later
     Salt March (Salt Ridge)           salt ridges while walking
     Brinestitch March (Brine Seam)    Ashen Salt March with brine seams, no cooldown reduction
   Numbers are fixed printed values (keys are not in ABDistinct PCT_KEYS, so no item-level or Ashen multiplier).
   No internal cooldowns, no attack-speed penalties, no cooldown reduction. Awakens stay reserved (amulets/boots cannot Awaken).
   Visuals reuse the existing painted-style ring flash. SAVE_VERSION 9. */
(function (root) {
  "use strict";
  var stats = {};
  function bump(k) { stats[k] = (stats[k] || 0) + 1; }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function DX() { return root.ABDistinct; }
  function H() { return DX() && DX()._h; }
  function RW() { return root.ABRework; }
  function now(s) { s = s || S(); return (s && (s.time != null ? s.time : s.t)) || 0; }
  function mem(p) {
    if (!p._rw) Object.defineProperty(p, "_rw", { value: {}, writable: true, configurable: true, enumerable: false });
    return p._rw;
  }
  var PROC = { effect: 1, thorns: 1, dot: 1, lava: 1, explode: 1 };

  var FX = {
    mere_pearl: "rw_mirror_mere", ashen_mere_pearl: "rw_mirror_mere",
    unbanked_loop: "rw_open_kiln", ashen_unbanked_loop: "rw_open_kiln",
    banked_coal: "rw_kept_coal", ashen_banked_coal: "rw_kept_coal",
    stillbell: "rw_strung_note", ashen_stillbell: "rw_strung_note",
    slagheart_torc: "rw_bitter_oath", ashen_slagheart_torc: "rw_bitter_oath",
    chorus_cord: "rw_voices_between",
    black_glass_pendant: "rw_black_mirror",
    salt_march: "rw_salt_ridge", ashen_salt_march: "rw_salt_ridge"
  };
  var CAP = {
    mere_pearl: 1, ashen_mere_pearl: 1, unbanked_loop: 1, ashen_unbanked_loop: 1, banked_coal: 1, ashen_banked_coal: 1,
    stillbell: 1, ashen_stillbell: 1, slagheart_torc: 1, ashen_slagheart_torc: 1, chorus_cord: 1, black_glass_pendant: 1,
    salt_march: 1, ashen_salt_march: 1
  };

  function alive(t) { return !!(t && !t.dead && t.hp > 0 && !t.friendly && !t.npc); }
  function isBoss(t) { return !!(t && (t.rank === "boss" || t.boss)); }
  function mons(s) { return ((s.world && s.world.monsters) || []).filter(alive); }
  function dist(a, b) { return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0)); }
  function inTown(s) { return !!(s.world && s.world.kind === "town" && s.world.id !== "test_grounds"); }
  function solid(w, x, y) {
    if (!w || !w.tiles) return false;
    var cx = Math.floor(x), cy = Math.floor(y);
    if (cx < 0 || cy < 0 || cx >= w.w || cy >= w.h) return true;
    var t = w.tiles[cy * w.w + cx];
    return t === 1 || t === 2 || t === 3 || t === 4 || t === 7;
  }
  function los(w, a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, d = Math.ceil(Math.hypot(dx, dy) * 3); if (d <= 0) return true;
    for (var h = 1; h < d; h++) { var c = h / d, x = a.x + dx * c, y = a.y + dy * c; if (solid(w, x, y)) return Math.floor(x) === Math.floor(b.x) && Math.floor(y) === Math.floor(b.y); }
    return true;
  }
  function segDist(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    var t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
  }
  function servants(s) { return ((s.world && s.world.friends) || []).filter(function (f) { return f && !f.dead && !f.hireling && f.minionId; }); }
  function isMyth(it) { if (!it) return false; if (it.tier === "mythical") return true; try { return !!(root.ABCraft && ABCraft.displayId && ABCraft.displayId(it) === "mythical"); } catch (e) { return false; } }
  function flash(s, x, y, color, r) { var h = H(); if (h && h.flash) h.flash(s, x, y, color, r); }
  function exact(s, t, el, amt, tag) { var h = H(); if (!h || !alive(t) || !(amt > 0)) return 0; return h.deal(s, t, el, amt, tag, true); }
  /* Bitter Oath poison is direct poison damage: it lands at once and adds no poison stacks (plan rule). */
  function directPoison(s, t, amt, tag) {
    if (!alive(t) || !(amt > 0) || !root.ABEffects || !ABEffects.applyHit) return 0;
    var h = H(), em = 0;
    try { em = (s.sheet && s.sheet.poisonMult) || 0; } catch (e) { em = 0; }
    var pk = { kind: "effect", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: tag || "distinct", _rwExact: true, _rwOwn: true, _directPoison: true, poison: amt / (1 + em) };
    ABEffects.applyHit(s, t, pk);
    return amt;
  }
  function refHit(s) {
    var T = root.ABTree, ref = null;
    try { ref = T && T.procRefHit && s && s.player ? T.procRefHit(s) : null; } catch (e) { ref = null; }
    if (ref && ref.avg > 0) return ref.avg;
    var h = H(); return Math.max(1, h ? h.weaponHit(s) : 1);
  }
  function maxLife(s) { var h = H(); return h ? h.maxLife(s) : (s.sheet && s.sheet.life) || 1; }
  function maxMana(s) { var h = H(); return h ? h.maxMana(s) : (s.sheet && s.sheet.mana) || 1; }

  /* worn r427 items: id -> {n, d, ashen, myth, item} */
  function worn(p) {
    var out = {}, dx = DX(); if (!dx || !p) return out;
    var eq = p.equipment || {};
    for (var k in eq) {
      var it = eq[k]; if (!it || !it.uniqueId || it.identified === false || !FX[it.uniqueId]) continue;
      if (root.ABWear && ABWear.active && !ABWear.active(it)) continue;
      var d = dx.effDef(it.uniqueId); if (!d || d.mech !== FX[it.uniqueId]) continue;
      out[FX[it.uniqueId]] = { id: it.uniqueId, n: d, d: d, ashen: it.uniqueId.indexOf("ashen_") === 0, myth: isMyth(it), item: it };
    }
    /* Stage 5 soul-steal of one of these uniques runs its effect too (dedupe: a worn copy wins). */
    try {
      if (root.ABSoulSteal && ABSoulSteal.stolenDistinct) ABSoulSteal.stolenDistinct(p).forEach(function (x) {
        var id = x && (x.id || (x.item && x.item.uniqueId)); if (!id || !FX[id] || out[FX[id]]) return;
        var d = dx.effDef(id); if (d && d.mech === FX[id]) out[FX[id]] = { id: id, n: d, d: d, ashen: id.indexOf("ashen_") === 0, myth: false, item: x.item };
      });
    } catch (e) {}
    return out;
  }
  function capOf(p, w) {
    if (!w || !w.myth) return null;
    var dx = DX(), c = dx && dx.capDef ? dx.capDef(w.id) : null;
    return c && CAP[w.id] ? c : null;
  }

  function st(s) {
    var p = s.player, m = mem(p);
    if (!m.r427 || m.r427.world !== s.world) {
      m.r427 = { world: s.world, lastHit: null, pools: [], threads: [], mirrors: [], ridges: [], seams: [], oath: null,
        coals: null, coalMax: 1, cds: null, cdPlayer: null, dist: 0, lx: null, ly: null, pendingChorus: null, inRidge: {}, combatUntil: 0 };
    }
    return m.r427;
  }
  function recent(s, t) {
    var x = st(s).lastHit; if (!x) return 0;
    return (t.t - x.t) <= 5 ? x.amt : 0;
  }
  function direct(s, ev) {
    var t = ev.target;
    return !!(t && t !== s.player && !t.friendly && ev.source === "player" && !ev.minion && ev.amount > 0 && !ev._dot && !PROC[ev.kind]);
  }
  function inCombat(s, t) {
    if (inTown(s)) return false;
    var x = st(s); if (x.combatUntil > t) return true;
    var p = s.player, ms = mons(s);
    for (var i = 0; i < ms.length; i++) if (dist(ms[i], p) <= 12) return true;
    return false;
  }

  /* ---------- Focus-spending casts ---------- */
  var castSeq = 0;
  /* payCast runs before the cast's action begins, so the cast waits for the next action that starts. */
  function onCast(s, id, cost) {
    if (!s || !s.player || !(cost > 0)) return;
    var p = s.player, W = worn(p); if (!Object.keys(W).length) return;
    var x = st(s), t = now(s);
    var c = { seq: ++castSeq, a: null, skill: id || null, t: t, first: null, done: {} };
    x.cast = c;
    x.unbound = c;
    if (W.rw_voices_between) chorusCast(s, W, c);
  }
  function bindAction(a) {
    var s = S(); if (!s || !s.player || !a) return;
    var m = mem(s.player), x = m.r427; if (!x || !x.unbound) return;
    var c = x.unbound;
    if (a._r427Cast) return;
    if (c.skill && a.skill && a.skill !== c.skill) return;
    a._r427Cast = c; c.a = a; x.unbound = null;
  }
  function castOf(ev) {
    var a = ev.rwAction;
    if (a && a._r427Cast) return a._r427Cast;
    var s = S(), m = s && s.player && mem(s.player), x = m && m.r427;
    if (a && x && x.unbound && (!x.unbound.skill || !a.skill || a.skill === x.unbound.skill)) { bindAction(a); return a._r427Cast || null; }
    return null;
  }

  /* ---------- 1. Mere Pearl: Mirror Mere ---------- */
  function poolHit(s, pool, q) {
    if (pool.hit.indexOf(q) >= 0) return;
    pool.hit.push(q);
    exact(s, q, "cold", pool.dmg, pool.name);
    bump("mere:hit");
  }
  function openPool(s, W, foe, hitAmt) {
    var w = W.rw_mirror_mere, n = w.n, x = st(s), t = now(s), cap = capOf(s.player, w);
    var max = 1;
    var pool = { x: foe.x, y: foe.y, follow: cap ? foe : null, r: n.radius || 1.8, end: t + (n.dur || 3), dmg: hitAmt * (n.dmgPct || 35) / 100,
      hit: [], name: w.d.name || "Mirror Mere", ate: false, born: hitAmt, color: "#5fe3e0" };
    x.pools.push(pool);
    while (x.pools.length > max) x.pools.shift();
    mons(s).forEach(function (q) { if (dist(q, pool) <= pool.r + (q.radius || 0.3)) poolHit(s, pool, q); });
    flash(s, pool.x, pool.y, pool.color, pool.r);
    bump("mere:pool");
  }
  function poolTick(s, W, dt) {
    var x = st(s), t = now(s), w = W.rw_mirror_mere;
    if (!w) { x.pools = []; return; }
    x.pools = x.pools.filter(function (pl) { return pl.end > t; });
    var ps = s.projectiles || [];
    for (var i = 0; i < x.pools.length; i++) {
      var pl = x.pools[i];
      if (pl.follow) { if (!pl.follow.dead && pl.follow.hp > 0) { pl.x = pl.follow.x; pl.y = pl.follow.y; } else pl.follow = null; }
      mons(s).forEach(function (q) { if (dist(q, pl) <= pl.r + (q.radius || 0.3)) poolHit(s, pl, q); });
      for (var j = 0; j < ps.length; j++) {
        var pr = ps[j];
        if (!pr || !(pr.life > 0) || pr.owner === "player") continue;
        if (!(pr.owner === "monster" || pr.fromMonster || pr.hostile)) continue;
        var px = pr._r427px == null ? pr.x : pr._r427px, py = pr._r427py == null ? pr.y : pr._r427py;
        if (segDist(pl.x, pl.y, px, py, pr.x, pr.y) <= pl.r + (pr.radius || 0.16)) {
          pr.life = 0; pr._r427Eaten = true;
          flash(s, pr.x, pr.y, "#9ff0ff", 0.5);
          bump("mere:eat");
          if (w.ashen && !pl.ate && w.n.focusPct) { H().mana(s, maxMana(s) * w.n.focusPct / 100); }
          pl.ate = true;
        }
      }
    }
    ps.forEach(function (pr) { if (pr) { pr._r427px = pr.x; pr._r427py = pr.y; } });
  }

  /* ---------- 2. Unbanked Loop: Open Kiln ---------- */
  function kilnTick(s, W) {
    var x = st(s), p = s.player, t = now(s), w = W.rw_open_kiln;
    var cds = p.cooldowns || {};
    if (!w) { x.cds = null; return; }
    if (!x.cds || x.cdPlayer !== p) {
      x.cds = {}; for (var k0 in cds) x.cds[k0] = cds[k0]; x.cdPlayer = p; return;
    }
    var done = [];
    for (var k in x.cds) if (x.cds[k] > 0 && !(cds[k] > 0)) done.push(k);
    var snap = {}; for (var k2 in cds) snap[k2] = cds[k2];
    x.cds = snap;
    if (!done.length || !inCombat(s, t)) return;
    var cap = capOf(p, w);
    done.forEach(function (id) {
      var best = null, bd = Infinity;
      mons(s).forEach(function (q) { var d = dist(q, p); if (d <= (w.n.range || 6) + (q.radius || 0.3) && d < bd) { bd = d; best = q; } });
      bump("kiln:ready");
      if (!best) { bump("kiln:lost"); return; }
      var dmg = recent(s, { t: t }) * (w.n.dmgPct || 50) / 100;
      var list = [best];
      if (w.ashen && w.n.jump) {
        var nb = null, nd = Infinity;
        mons(s).forEach(function (q) { if (q !== best) { var d = dist(q, best); if (d <= (w.n.jumpRange || 3) + (q.radius || 0.3) && d < nd) { nd = d; nb = q; } } });
        if (nb) list.push(nb);
      }
      var baseCd = 0;
      try { var def = root.ABTree && ABTree.tools && ABTree.tools.skillDef ? ABTree.tools.skillDef(id) : null; baseCd = def && def.cooldown || 0; } catch (e) {}
      if (!baseCd) { try { var dd = root.ASHBOUND && ASHBOUND.skillDef ? ASHBOUND.skillDef(id) : null; baseCd = dd && dd.cooldown || 0; } catch (e2) {} }
      if (cap && baseCd >= (cap.cdMin || 5)) {
        mons(s).forEach(function (q) { if (q !== best && dist(q, best) <= (cap.radius || 1.5) + (q.radius || 0.3) && list.indexOf(q) < 0) list.push(q); });
      }
      list.forEach(function (q) { exact(s, q, "light", dmg, w.d.name || "Open Kiln"); flash(s, q.x, q.y, "#c9a0ff", 0.9); });
      flash(s, p.x, p.y, "#ffd76a", 0.6);
      bump("kiln:strike");
    });
  }

  /* ---------- 3. Banked Coal: Kept Coal ---------- */
  function coalMax(W) { var w = W.rw_kept_coal; return w && capOf(null, w) ? 2 : 1; }
  function coalHurt(ev) {
    var s = ev && ev.state; if (!s || !s.player || !(ev.amount > 0)) return;
    if (ev.kind === "dot" || ev.kind === "lava" || PROC[ev.kind]) return;
    var p = s.player, W = worn(p), w = W.rw_kept_coal; if (!w) return;
    var src = ev.source;
    if (src === "world" || src === "player") return;
    var x = st(s), t = now(s), ml = maxLife(s);
    var mx = coalMax(W); x.coalMax = mx;
    if (x.coals == null) x.coals = mx;
    if (x.coals > mx) x.coals = mx;
    if (!(x.coals > 0)) return;
    if (ev.amount < ml * (w.n.thresholdPct || 10) / 100) return;
    var prevent = Math.min(ev.amount, ml * (w.n.absorbPct || 15) / 100);
    x.coals--;
    p.hp = Math.min(ml, (p.hp || 0) + prevent * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)); /* r463 N-GlobalHealCut */
    bump("coal:spend");
    var att = ev.sourceRef || (src && typeof src === "object" ? src : null);
    var dmg = recent(s, { t: t }) * (w.n.retalPct || 80) / 100;
    if (att && alive(att)) {
      exact(s, att, "phys", dmg, w.d.name || "Kept Coal");
      if (w.ashen && w.n.splashRadius) mons(s).forEach(function (q) { if (q !== att && dist(q, att) <= w.n.splashRadius + (q.radius || 0.3)) exact(s, q, "phys", dmg, w.d.name); });
      flash(s, att.x, att.y, "#ffb15a", 1.0);
    }
    flash(s, p.x, p.y, "#ffd9a0", 0.8);
  }
  function coalDodge(s) {
    var p = s.player, W = worn(p), w = W.rw_kept_coal; if (!w) return;
    var x = st(s), mx = coalMax(W);
    if (x.coals == null) x.coals = mx;
    if (x.coals < mx) { x.coals++; bump("coal:restore"); flash(s, p.x, p.y, "#ffb15a", 0.7); }
  }

  /* ---------- 4. Stillbell: Strung Note ---------- */
  function threadSegs(th) {
    var pts = th.ends.filter(function (e) { return e && (e.hero || (!e.dead && e.hp > 0)); });
    if (pts.length !== th.ends.length) return null;
    var segs = [];
    if (pts.length === 2) segs.push([pts[0], pts[1]]);
    else if (pts.length === 3) { segs.push([pts[0], pts[1]]); segs.push([pts[1], pts[2]]); segs.push([pts[2], pts[0]]); }
    return segs;
  }
  function threadTouch(s, th, segs) {
    var half = (th.width || 1) / 2;
    mons(s).forEach(function (q) {
      if (th.hit.indexOf(q) >= 0) return;
      for (var i = 0; i < segs.length; i++) {
        var a = segs[i][0], b = segs[i][1];
        var pa = a.hero ? s.player : a, pb = b.hero ? s.player : b;
        if (segDist(q.x, q.y, pa.x, pa.y, pb.x, pb.y) <= half + (q.radius || 0.3)) {
          th.hit.push(q);
          exact(s, q, "light", th.dmg, th.name);
          if (th.slow && !isBoss(q)) q.slowT = Math.max(q.slowT || 0, th.slowDur || 1);
          bump("bell:hit");
          return;
        }
      }
    });
  }
  function openThread(s, W, first, hitAmt) {
    var w = W.rw_strung_note, n = w.n, p = s.player, x = st(s), t = now(s), cap = capOf(p, w);
    var far = null, fd = -1;
    mons(s).forEach(function (q) { if (q !== first && dist(q, p) <= (n.range || 6) + (q.radius || 0.3)) { var d = dist(q, first); if (d > fd) { fd = d; far = q; } } });
    var ends = far ? [first, far] : [{ hero: true }, first];
    if (cap && far) {
      var mx = (first.x + far.x) / 2, my = (first.y + far.y) / 2, third = null, td = -1;
      mons(s).forEach(function (q) {
        if (q === first || q === far || dist(q, p) > (n.range || 6) + (q.radius || 0.3)) return;
        var d = Math.hypot(q.x - mx, q.y - my); if (d > td) { td = d; third = q; }
      });
      if (third) ends.push(third);
    }
    var th = { ends: ends, end: t + (n.dur || 2), width: n.width || 1, dmg: hitAmt * (n.dmgPct || 40) / 100, hit: [], name: w.d.name || "Strung Note",
      slow: !!w.ashen && !!n.slow, slowDur: n.slowDur || 1 };
    x.threads = [th];
    var segs = threadSegs(th); if (segs) threadTouch(s, th, segs);
    bump("bell:thread");
  }
  function threadTick(s, W) {
    var x = st(s), t = now(s);
    if (!W.rw_strung_note) { x.threads = []; return; }
    x.threads = x.threads.filter(function (th) {
      if (!(th.end > t)) return false;
      var segs = threadSegs(th); if (!segs) return false;
      threadTouch(s, th, segs);
      return true;
    });
  }

  /* ---------- 5. Bitterheart Torc: Bitter Oath ---------- */
  function oathAlive(o) { return o && o.members.filter(alive); }
  function openOath(s, W, first) {
    var w = W.rw_bitter_oath, n = w.n, x = st(s), t = now(s);
    var others = mons(s).filter(function (q) { return q !== first && dist(q, first) <= (n.range || 4) + (q.radius || 0.3); });
    others.sort(function (a, b) { return (b.hp || 0) - (a.hp || 0); });
    var want = w.ashen ? 2 : 1;
    var members = [first].concat(others.slice(0, want));
    x.oath = { members: members, lone: members.length === 1, end: t + (n.dur || 4), born: true, name: w.d.name || "Bitter Oath" };
    members.forEach(function (q) { flash(s, q.x, q.y, "#d65fd0", 0.8); });
    bump(members.length === 1 ? "oath:lone" : "oath:bind");
  }
  function oathHit(s, W, ev, c) {
    var w = W.rw_bitter_oath, n = w.n, x = st(s), o = x.oath, t = ev.target;
    if (!o || !(o.end > now(s))) return;
    if (o.skip) { o.skip = null; return; } /* the hit that created the oath does not transfer */
    var amt = ev.amount;
    if (o.lone) {
      var f = o.members[0]; if (f !== t || !alive(f)) return;
      var pct = w.ashen ? (n.lonePct || 18) : (n.lonePct || 15);
      var d = amt * pct / 100;
      directPoison(s, f, d, o.name);
      mons(s).forEach(function (q) { if (q !== f && dist(q, f) <= (n.loneRadius || 1.8) + (q.radius || 0.3)) directPoison(s, q, d, o.name); });
      bump("oath:loneHit");
      return;
    }
    if (o.members.indexOf(t) < 0) return;
    o.members.forEach(function (q) { if (q !== t && alive(q)) directPoison(s, q, amt * (n.dmgPct || 25) / 100, o.name); });
    bump("oath:transfer");
  }
  function oathKill(s, W, ev) {
    var w = W.rw_bitter_oath, x = st(s), o = x.oath, t = ev.target, cap = capOf(s.player, w);
    if (!o || !cap || o.members.indexOf(t) < 0 || !(o.end > now(s))) return;
    var next = null, nd = Infinity;
    mons(s).forEach(function (q) { if (o.members.indexOf(q) < 0 && dist(q, t) <= (cap.range || 4) + (q.radius || 0.3)) { var d = dist(q, t); if (d < nd) { nd = d; next = q; } } });
    if (!next) return;
    o.members = o.members.map(function (q) { return q === t ? next : q; });
    o.lone = false;
    if (direct(s, ev) || (ev.source === "player" && !ev.minion && ev.amount > 0)) directPoison(s, next, ev.amount * (cap.dmgPct || 60) / 100, cap.name || o.name);
    flash(s, next.x, next.y, "#d65fd0", 0.8);
    bump("oath:pass");
  }

  /* ---------- 6. Chorus Cord: Voices Between ---------- */
  function clipEnd(w, a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (len <= 0) return { x: b.x, y: b.y };
    for (var s = 0.1; s <= len; s += 0.1) { var x = a.x + dx * s / len, y = a.y + dy * s / len; if (solid(w, x, y)) return { x: a.x + dx * (s - 0.1) / len, y: a.y + dy * (s - 0.1) / len }; }
    return { x: b.x, y: b.y };
  }
  function chorusFire(s, W, c, hitAmt) {
    var w = W.rw_voices_between, n = w.n, p = s.player, cap = capOf(p, w);
    var sv = servants(s).filter(function (f) { return dist(f, p) <= (n.range || 6); }).sort(function (a, b) { return dist(a, p) - dist(b, p); }).slice(0, n.servants || 4);
    var lines = [], dmg, width = n.width || 1;
    if (sv.length) {
      sv.forEach(function (f) { lines.push([p, clipEnd(s.world, p, f)]); });
      if (cap && sv.length > 1) {
        var face = p.facing || 0, order = sv.slice().sort(function (a, b) {
          var aa = Math.atan2(a.y - p.y, a.x - p.x) - face, bb = Math.atan2(b.y - p.y, b.x - p.x) - face;
          return Math.atan2(Math.sin(aa), Math.cos(aa)) - Math.atan2(Math.sin(bb), Math.cos(bb));
        });
        for (var i = 0; i + 1 < order.length; i++) lines.push([order[i], clipEnd(s.world, order[i], order[i + 1])]);
      }
      dmg = hitAmt * (n.dmgPct || 35) / 100;
    } else {
      var tg = null;
      try { tg = root.ABTarget && ABTarget.lockedFoe ? ABTarget.lockedFoe(s) : null; } catch (e) {}
      if (!alive(tg)) { var bd = Infinity; mons(s).forEach(function (q) { var d = dist(q, p); if (d < bd) { bd = d; tg = q; } }); }
      if (!alive(tg)) return;
      var ang = Math.atan2(tg.y - p.y, tg.x - p.x), len = n.soloLen || 6;
      var end = clipEnd(s.world, p, { x: p.x + Math.cos(ang) * len, y: p.y + Math.sin(ang) * len });
      lines.push([p, end]);
      if (cap) width = cap.soloWidth || 2;
      dmg = hitAmt * (n.soloPct || 25) / 100;
    }
    var half = width / 2;
    mons(s).forEach(function (q) {
      for (var i = 0; i < lines.length; i++) {
        var a = lines[i][0], b = lines[i][1];
        if (segDist(q.x, q.y, a.x, a.y, b.x, b.y) <= half + (q.radius || 0.3)) { exact(s, q, "light", dmg, w.d.name || "Voices Between"); bump("chorus:hit"); return; }
      }
    });
    lines.forEach(function (l) { flash(s, (l[0].x + l[1].x) / 2, (l[0].y + l[1].y) / 2, "#5fe0d0", 0.6); });
    bump("chorus:cast");
  }
  function chorusCast(s, W, c) {
    var x = st(s), t = now(s);
    var r = recent(s, { t: t });
    if (r > 0) chorusFire(s, W, c, r);
    else x.pendingChorus = c;
  }

  /* ---------- 7. Black Glass Pendant: Black Mirror ---------- */
  function shatter(s, W, m) {
    var w = W.rw_black_mirror, cap = capOf(s.player, w);
    if (m.done) return; m.done = true;
    mons(s).forEach(function (q) { if (dist(q, m) <= m.r + (q.radius || 0.3)) { exact(s, q, "cold", m.dmg, m.name); bump("mirror:hit"); } });
    flash(s, m.x, m.y, "#b48cff", m.r);
    if (cap) {
      var best = null, bd = Infinity;
      mons(s).forEach(function (q) { var d = dist(q, m); if (d > m.r + (q.radius || 0.3) && d <= (cap.range || 4) && d < bd) { bd = d; best = q; } });
      if (best) { exact(s, best, "cold", m.dmg, cap.name || m.name); flash(s, best.x, best.y, "#b48cff", 0.6); bump("mirror:shard"); }
    }
    bump("mirror:shatter");
  }
  function mirrorCrit(s, W, ev) {
    var w = W.rw_black_mirror, n = w.n, x = st(s), t = now(s), q = ev.target;
    var m = { x: q.x, y: q.y, r: n.radius || 1.2, end: t + (n.dur || 2), dmg: ev.amount * (n.dmgPct || 30) / 100, name: w.d.name || "Black Mirror" };
    x.mirrors.push(m);
    var max = n.max || 4;
    while (x.mirrors.length > max) { var old = x.mirrors.shift(); shatter(s, W, old); }
    flash(s, m.x, m.y, "#8f7bff", m.r);
    bump("mirror:create");
  }
  function mirrorTick(s, W) {
    var x = st(s), t = now(s);
    if (!W.rw_black_mirror) { x.mirrors = []; return; }
    var keep = [];
    x.mirrors.forEach(function (m) { if (m.end > t) keep.push(m); else shatter(s, W, m); });
    x.mirrors = keep;
  }

  /* ---------- 8/9. Salt March / Brinestitch March ---------- */
  function ridgeTouch(s, W, r) {
    var half = (r.depth || 0.8) / 2;
    mons(s).forEach(function (q) {
      if (r.hit.indexOf(q) >= 0) return;
      if (segDist(q.x, q.y, r.ax, r.ay, r.bx, r.by) <= half + (q.radius || 0.3)) {
        r.hit.push(q);
        exact(s, q, "cold", r.dmg, r.name);
        if (!isBoss(q)) q.slowT = Math.max(q.slowT || 0, r.slowDur || 1.5);
        bump("salt:hit");
      }
    });
  }
  function seamTouch(s, sm) {
    var half = (sm.width || 0.8) / 2;
    mons(s).forEach(function (q) {
      if (sm.hit.indexOf(q) >= 0) return;
      if (segDist(q.x, q.y, sm.ax, sm.ay, sm.bx, sm.by) <= half + (q.radius || 0.3) && los(s.world, { x: (sm.ax + sm.bx) / 2, y: (sm.ay + sm.by) / 2 }, q)) {
        sm.hit.push(q); exact(s, q, "cold", sm.dmg, sm.name); bump("salt:seamHit");
      }
    });
  }
  function clipRidge(w, cx, cy, nx, ny, halfLen) {
    var a = halfLen, b = halfLen;
    for (var s = 0.1; s <= halfLen; s += 0.1) { if (a === halfLen && solid(w, cx + nx * s, cy + ny * s)) a = s - 0.1; }
    for (var u = 0.1; u <= halfLen; u += 0.1) { if (b === halfLen && solid(w, cx - nx * u, cy - ny * u)) b = u - 0.1; }
    return [a, b];
  }
  function raiseRidge(s, W, dx, dy) {
    var w = W.rw_salt_ridge, n = w.n, p = s.player, x = st(s), t = now(s), ashen = w.ashen;
    var len = Math.hypot(dx, dy); if (!(len > 0)) { dx = Math.cos(p.facing || 0); dy = Math.sin(p.facing || 0); len = 1; }
    var fx = dx / len, fy = dy / len, nx = -fy, ny = fx;
    var L = (n.length || 3) / 2;
    var c = clipRidge(s.world, p.x, p.y, nx, ny, L);
    var r = { cx: p.x, cy: p.y, ax: p.x + nx * c[0], ay: p.y + ny * c[0], bx: p.x - nx * c[1], by: p.y - ny * c[1], depth: n.depth || 0.8,
      end: t + (n.dur || 3), dmg: recent(s, { t: t }) * (n.dmgPct || 30) / 100, hit: [], name: w.d.name || "Salt Ridge", slowDur: n.slowDur || 1.5, risen: false, seams: [] };
    var prev = x.ridges.length ? x.ridges[x.ridges.length - 1] : null;
    x.ridges.push(r);
    var max = n.max || 3;
    while (x.ridges.length > max) { var old = x.ridges.shift(); x.seams = x.seams.filter(function (sm) { return sm.a !== old && sm.b !== old; }); }
    if (ashen && prev && x.ridges.indexOf(prev) >= 0 && Math.hypot(prev.cx - r.cx, prev.cy - r.cy) <= (n.seamRange || 5)) {
      /* join the nearest ends of the two ridges */
      var pairs = [[prev.ax, prev.ay, r.ax, r.ay], [prev.ax, prev.ay, r.bx, r.by], [prev.bx, prev.by, r.ax, r.ay], [prev.bx, prev.by, r.bx, r.by]];
      pairs.sort(function (u, v) { return Math.hypot(u[0] - u[2], u[1] - u[3]) - Math.hypot(v[0] - v[2], v[1] - v[3]); });
      var bp = pairs[0];
      var sm = { ax: bp[0], ay: bp[1], bx: bp[2], by: bp[3], width: n.seamWidth || 0.8, a: prev, b: r, hit: [], dmg: recent(s, { t: t }) * (n.seamPct || 20) / 100, name: "Brine Seam" };
      x.seams.push(sm);
      while (x.seams.length > (n.maxSeams || 2)) x.seams.shift();
      seamTouch(s, sm);
    }
    ridgeTouch(s, W, r);
    flash(s, r.cx, r.cy, "#dff6ff", L);
    bump("salt:ridge");
  }
  function saltTick(s, W, dt) {
    var x = st(s), p = s.player, t = now(s), w = W.rw_salt_ridge;
    if (!w) { x.ridges = []; x.seams = []; x.dist = 0; x.lx = null; return; }
    if (x.lx != null && dt >= 0) {
      var d = Math.hypot((p.x || 0) - x.lx, (p.y || 0) - x.ly);
      if (d < 4 && d > 0.001 && inCombat(s, t)) {
        var ddx = p.x - x.lx, ddy = p.y - x.ly;
        x.dist += d;
        var guard = 0;
        while (x.dist >= (w.n.step || 3) && guard++ < 5) { x.dist -= (w.n.step || 3); raiseRidge(s, W, ddx, ddy); }
        x.ldx = ddx; x.ldy = ddy;
      }
    }
    x.lx = p.x; x.ly = p.y;
    x.ridges = x.ridges.filter(function (r) { return r.end > t; });
    x.seams = x.seams.filter(function (sm) { return x.ridges.indexOf(sm.a) >= 0 && x.ridges.indexOf(sm.b) >= 0 && sm.a.end > t && sm.b.end > t; });
    var cap = capOf(p, w);
    x.ridges.forEach(function (r) {
      ridgeTouch(s, W, r);
      if (cap) {
        var inside = segDist(p.x, p.y, r.ax, r.ay, r.bx, r.by) <= (r.depth || 0.8) / 2 + (p.radius || 0.3);
        var was = !!x.inRidge[r.cx + "," + r.cy + "," + r.end0];
        var key = r;
        if (inside && !r._heroIn && !r.risen) {
          r.risen = true; r.end = t + (w.n.dur || 3); r.hit = [];
          bump("salt:rise");
        }
        r._heroIn = inside;
      }
    });
    x.seams.forEach(function (sm) { seamTouch(s, sm); });
  }

  /* ---------- events ---------- */
  function onEvent(kind, ev, s) {
    if (!s || !s.player || !ev) return;
    var p = s.player, W = worn(p); if (!Object.keys(W).length) return;
    var x = st(s), t = now(s);
    if (kind === "hit") {
      if (!direct(s, ev)) return;
      x.lastHit = { amt: ev.amount, t: t };
      x.combatUntil = t + 5;
      var c = castOf(ev);
      if (c && !c.first) {
        c.first = ev.target;
        if (W.rw_mirror_mere && alive(ev.target)) openPool(s, W, ev.target, ev.amount);
        if (W.rw_strung_note && alive(ev.target)) openThread(s, W, ev.target, ev.amount);
        if (W.rw_bitter_oath && alive(ev.target)) { openOath(s, W, ev.target); if (x.oath) x.oath.skip = true; }
      }
      if (x.pendingChorus && c === x.pendingChorus && W.rw_voices_between) { var pc = x.pendingChorus; x.pendingChorus = null; chorusFire(s, W, pc, ev.amount); }
      if (W.rw_bitter_oath) oathHit(s, W, ev, c);
      if (W.rw_black_mirror && ev.crit && alive(ev.target)) mirrorCrit(s, W, ev);
    } else if (kind === "kill") {
      if (W.rw_bitter_oath && ev.target) oathKill(s, W, ev);
    } else if (kind === "hurt") {
      x.combatUntil = t + 5;
    }
  }

  var lastT = null;
  function tick(s) {
    if (!s || !s.player) return;
    var p = s.player, m = mem(p);
    var W = worn(p);
    if (!Object.keys(W).length && !m.r427) return;
    var x = st(s), t = now(s);
    var dt = x.lastT == null ? 0 : Math.max(0, Math.min(0.5, t - x.lastT));
    x.lastT = t;
    if (!(p.hp > 0) || s.mode === "dead" || inTown(s)) {
      x.pools = []; x.threads = []; x.mirrors = []; x.ridges = []; x.seams = []; x.oath = null; x.pendingChorus = null; x.dist = 0; x.lx = null; x.cds = null;
      if (W.rw_kept_coal) x.coals = coalMax(W);
      return;
    }
    if (!Object.keys(W).length) { m.r427 = null; return; }
    poolTick(s, W, dt);
    kilnTick(s, W);
    threadTick(s, W);
    mirrorTick(s, W);
    saltTick(s, W, dt);
    if (x.oath && !(x.oath.end > t)) x.oath = null;
    if (x.pendingChorus && t - x.pendingChorus.t > 5) x.pendingChorus = null;
    if (W.rw_kept_coal) { var mx = coalMax(W); if (x.coals == null) x.coals = mx; if (x.coals > mx) x.coals = mx; } else x.coals = null;
  }

  /* ---------- tooltips ---------- */
  function fillTokens(o, n, s) {
    if (!n || typeof n.mech !== "string" || n.mech.indexOf("rw_") !== 0) return;
    var ref = refHit(s), ml = maxLife(s);
    if (n.dmgPct != null && o.damage == null) o.damage = Math.round(ref * n.dmgPct / 100);
    if (n.retalPct != null) o.damage = Math.round(ref * n.retalPct / 100);
    if (n.lonePct != null) o.loneDamage = Math.round(ref * n.lonePct / 100);
    if (n.soloPct != null) o.soloDamage = Math.round(ref * n.soloPct / 100);
    if (n.seamPct != null) o.seamDamage = Math.round(ref * n.seamPct / 100);
    if (n.thresholdPct != null) o.threshold = Math.round(ml * n.thresholdPct / 100);
    if (n.absorbPct != null) o.amount = Math.round(ml * n.absorbPct / 100);
    if (n.focusPct != null) o.manaAmt = Math.round(maxMana(s) * n.focusPct / 100);
    if (n.manaPct != null && o.manaAmt == null) o.manaAmt = Math.round(maxMana(s) * n.manaPct / 100);
    if (n.dmgPct != null && n.mech === "rw_bitter_oath_cap") o.damage = Math.round(ref * n.dmgPct / 100);
  }

  /* ---------- install wrappers on ABRework ---------- */
  var installed = false;
  function install() {
    var R = RW(); if (!R || installed) return;
    installed = true;
    ["onEvent", "tick", "onDodge", "onHurtReduce", "payCast", "fillTokens", "beginAction"].forEach(function (k) {
      var orig = R[k];
      R[k] = function () {
        var r = typeof orig === "function" ? orig.apply(this, arguments) : undefined;
        try {
          if (k === "onEvent") onEvent(arguments[0], arguments[1], arguments[2]);
          else if (k === "tick") tick(arguments[0]);
          else if (k === "onDodge") { if (arguments[0] && arguments[0].player) coalDodge(arguments[0]); }
          else if (k === "onHurtReduce") coalHurt(arguments[0]);
          else if (k === "payCast") onCast(arguments[0], arguments[2], arguments[3]);
          else if (k === "beginAction") bindAction(r && r.a);
          else if (k === "fillTokens") fillTokens(arguments[0], arguments[1], arguments[2]);
        } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
        return r;
      };
    });
  }
  install();
  if (root.document) {
    document.addEventListener("DOMContentLoaded", install);
    var tries = 0, iv = setInterval(function () { install(); if (installed || ++tries > 40) clearInterval(iv); }, 250);
  }

  root.ABR427 = { stats: stats, state: function () { var s = S(); return s && s.player ? st(s) : null; }, worn: function () { var s = S(); return s && s.player ? worn(s.player) : {}; }, install: install };
})(typeof window !== "undefined" ? window : globalThis);
