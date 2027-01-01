/* r376 (Scott Dec 28, t2353u): Truly distinct unique effects — Batch 1.
   Each reworked unique has its own build-defining mechanic, item-specific Awaken ladder (S1/S2/S3/S5),
   and Mythical capstone that develops that same signature mechanic.
   Also handles on-theme self-devour movement bonuses for The Gale-Woven Treads, The Quicksilver Signet,
   and The Unbroken Stride.
   Zero offensive ICDs, zero attack-speed penalties, zero death-save disablement. SAVE_VERSION 9. */
(function (root) {
  "use strict";

  var stats = {};
  function bump(k) { stats[k] = (stats[k] || 0) + 1; }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function DX() { return root.ABDistinct; }
  function H() { return DX() && DX()._h; }
  function SS() { return root.ABSoulSteal; }
  function now(s) { s = s || S(); return (s && (s.time != null ? s.time : s.t)) || 0; }
  function mem(p) {
    if (!p._rw) Object.defineProperty(p, "_rw", { value: {}, writable: true, configurable: true, enumerable: false });
    else if (Object.prototype.propertyIsEnumerable.call(p, "_rw")) Object.defineProperty(p, "_rw", { value: p._rw, writable: true, configurable: true, enumerable: false });
    return p._rw;
  }
  var current = null;
  var PROC = { effect: 1, thorns: 1, dot: 1, lava: 1, explode: 1 };
  /* Damage derived from an already-resolved hit, remaining enemy life, or damage taken: deliver that amount once.
     Weapon-based procs still use ABTree.procMul, which does not depend on attack speed. */
  function exact(s, t, el, amt, tag) { var h = H(); return h ? h.deal(s, t, el, amt, tag, true) : 0; }
  function weaponProc(s) { var h = H(); return h.weaponHit(s) * h.procMul(s); }

  /* ---------- Move-while-attacking Ashen self-devour bonuses ---------- */
  var MOVE_WHILE_DEVOUR = {
    ashen_gale_woven_treads: {
      move: 15, ias: 12,
      text: "While moving, gain +15% move speed and +12% attack speed."
    },
    ashen_quicksilver_signet: {
      move: 15, fcr: 14,
      text: "While moving, gain +15% move speed and +14% cast speed."
    },
    ashen_unbroken_stride: {
      move: 15, ias: 10, fcr: 10,
      text: "While moving, gain +15% move speed, +10% attack speed, and +10% cast speed."
    }
  };

  function moveWhileDevour(item) {
    if (!item || !item.uniqueId) return null;
    return MOVE_WHILE_DEVOUR[item.uniqueId] || null;
  }

  /* ---------- Helper: collect worn rw_* entries ---------- */
  /* r376b cleanup: allWorn is called from per-frame paths (regen overflow, tick). Cache the built list and
     rebuild only when the worn gear, its Awaken state, souls, or the clock second changes (ilvl scaling is stable). */
  var wornCache = { p: null, sig: null, list: null, at: -1 };
  function wornSig(s, p) {
    var eq = p.equipment || {}, out = "";
    for (var k in eq) {
      var it = eq[k]; if (!it) continue;
      var aw = it.awaken;
      out += k + ":" + (it.uid || "") + ":" + (it.uniqueId || "") + ":" + (it.identified === false ? 0 : 1) + ":" + (it.ilvl || 0) + ":" + (it.tier || "") +
        (aw ? ":" + (aw.stage || 0) + ":" + (aw.active == null ? "" : aw.active) + ":" + ((aw.soul && aw.soul.id) || "") + ":" + (aw.devoured ? 1 : 0) : "") + "|";
    }
    return out + "#" + Math.floor(now(s)) + "#" + (p.level || 0);
  }
  function allWorn(p) {
    if (!DX() || !p) return [];
    var s0 = S(), sig = wornSig(s0, p);
    if (wornCache.list && wornCache.p === p && wornCache.sig === sig) return wornCache.list;
    var fx = (DX().wornList ? DX().wornList(p) : []).map(function (w) { return Object.assign({}, w, { _role: "fx" }); });
    var cap = (DX().wornCapstones ? DX().wornCapstones(p) : []).map(function (w) { return Object.assign({}, w, { _role: "cap" }); });
    var aw = (DX().wornAwaken ? DX().wornAwaken(p) : []).map(function (w) { return Object.assign({}, w, { _role: "s" + w.stage }); });
    var built = fx.concat(cap, aw);
    wornCache = { p: p, sig: sig, list: built, at: now(s0) };
    return built;
  }
  function hasRework(list) {
    for (var i = 0; i < list.length; i++) { var mc = list[i].n && list[i].n.mech; if (typeof mc === "string" && mc.indexOf("rw_") === 0) return true; }
    return false;
  }
  function findMech(list, mech) {
    for (var i = 0; i < list.length; i++) if (list[i].n && list[i].n.mech === mech) return list[i];
    return null;
  }
  function isBoss(t) { return !!(t && (t.rank === "boss" || t.boss)); }
  function isElite(t) { return !!(t && (t.rank === "elite" || t.rank === "champion" || t.elite || isBoss(t))); }
  function lifeFrac(t) { if (!t) return 1; var mx = t.maxHp || t.hpMax || t.hp || 1; return Math.max(0, (t.hp || 0) / mx); }
  function isSkill(ev) { return !!((ev && (ev.skill || ev.kind === "spell")) || (root.ABTree && ABTree.curSkill)); }
  function poisoned(t) {
    if (!t) return false;
    try { if (root.ABPoison && ABPoison.stacks && ABPoison.stacks(t) > 0) return true; } catch (e) {}
    return !!(t.poison && t.poison.t > 0);
  }
  function getWardAbsorb(p, id) {
    if (!p || !p.buffs) return 0;
    for (var i = 0; i < p.buffs.length; i++) {
      var b = p.buffs[i];
      if (b && b.id === id && (b.remaining == null || b.remaining > 0)) return b.absorb || 0;
    }
    return 0;
  }

  /* ---------- Widow Grip overheal helper ---------- */
  function applyWidowOverheal(s, p, list, overhealAmt, fromRegen) {
    if (!(overhealAmt > 0)) return;
    var h = H(); if (!h) return;
    var w = findMech(list, "rw_widow_overflow"); if (!w || !(p.hp > 0)) return;
    var s1 = findMech(list, "rw_widow_s1");
    var s2 = findMech(list, "rw_widow_s2");
    var cap = findMech(list, "rw_widow_cap");
    var maxHp = h.maxLife(s);
    var conv = overhealAmt * ((w.n.pct || 60) / 100);
    var capPct = (w.n.maxPct || 25) + (s1 ? (s1.n.capAdd || 0) : 0);
    var capAmt = maxHp * capPct / 100;
    var dur = (w.n.dur || 6) + (s2 ? (s2.n.durAdd || 0) : 0);
    var before = getWardAbsorb(p, "dx-w-widow");
    var prevBuff = (p.buffs || []).find(function (b) { return b && b.id === "dx-w-widow" && b.remaining > 0; });
    var prevRem = prevBuff ? prevBuff.remaining : null;
    h.ward(s, "dx-w-widow", w.d.name || "Dawnwarm Barrier", conv, dur, capAmt);
    if (fromRegen && prevRem != null) {
      var nb = (p.buffs || []).find(function (b) { return b && b.id === "dx-w-widow"; });
      if (nb) nb.remaining = prevRem;
      bump("widow:regenNoRefresh");
    }
    bump("widow:barrier");
    if (cap && before >= capAmt * 0.5) {
      var excess = Math.max(0, before + conv - capAmt);
      if (excess > 0) {
        var gain = Math.min(h.maxMana(s) * 0.15, excess * ((cap.n.manaPct || 20) / 100));
        if (gain > 0) { h.mana(s, gain); bump("widow:cap"); if (h.logCapFire) h.logCapFire(cap, "cap"); }
      }
    }
  }

  function addPoison(s, t) {
    if (t && !t.dead && root.ABPoison && ABPoison.on(s)) ABPoison.add(s, t, { source: "player", kind: "effect" }, 0, 3);
  }
  /* ---------- Needle Wrap stitch snap helper ---------- */
  /* r458: deliver the whole stored Stitch as direct poison damage. */
  function needlePoison(s, t, amount, tag) {
    if (!t || t.dead || !(amount > 0) || !root.ABEffects || !ABEffects.applyHit) return 0;
    var pm = (s.sheet && s.sheet.poisonMult) || 0;
    return ABEffects.applyHit(s, t, { kind: "effect", source: "player", canMiss: false, canCrit: false, canLeech: false,
      tag: tag || "distinct", _rwExact: true, _rwOwn: true, _directPoison: true, poison: amount / (1 + pm) }) ;
  }
  function snapStitch(s, p, m, list, w, st, fallbackTarget) {
    var h = H(); if (!h || !st || !(st.stored > 0)) return;
    var tgt = (st.target && !st.target.dead) ? st.target : fallbackTarget;
    if (!tgt || tgt.dead) return;
    var s3 = findMech(list, "rw_needle_s3");
    var dmg = st.stored;
    needlePoison(s, tgt, dmg, w.d.name || "Stitch");
    addPoison(s, tgt);
    if (w.n.splashRadius) {
      h.near(s, tgt.x, tgt.y, w.n.splashRadius, tgt).forEach(function (q) {
        needlePoison(s, q, dmg * 0.75, w.d.name || "Stitch");
        addPoison(s, q);
      });
    }
    if (s3) {
      h.chill(tgt, s3.n.chill || 2.5);
      tgt._rwNeedleMark = now(s) + 5;
      bump("needle:s3");
    }
    h.flash(s, tgt.x, tgt.y, w.d.flash || "#6ee05a", w.n.splashRadius || 1.6);
    bump("needle:snap");
  }

  /* ---------- Actions: one cast, swing, projectile fan, or pool tick ---------- */
  function delayedArrays(s) { return [s.projectiles || [], (s.world && s.world.traps) || []]; }
  function setAction(o, a) { o._rwAction = a; return o; }
  function makeAction(skill) { return { skill: skill || null, primary: null, queue: [], decided: false, blood: 0 }; }
  function beginAction(s, def, resume, parent) {
    if (!s || !s.player) return null;
    var a = resume;
    if (!a) {
      a = makeAction(def && def.id);
      if (parent) a.blood = parent.blood || 0;
      else if (def && current && current.skill === def.id) a.blood = current.blood || 0;
      var m = mem(s.player);
      if (def && m.jawPaid && m.jawPaid.id === def.id) { a.blood = m.jawPaid.pct; m.jawPaid = null; }
    }
    flushDelayed();
    a.open = (a.open || 0) + 1;
    var ctx = { a: a, prev: current, before: delayedArrays(s).map(function (arr) { return new Set(arr); }) };
    current = a;
    return ctx;
  }
  function endAction(s, ctx) {
    if (!ctx) return;
    var a = ctx.a;
    try {
      try { var lock = root.ABTarget && ABTarget.lockedFoe ? ABTarget.lockedFoe(s) : null; if (lock) a.primary = lock; } catch (e) {}
      delayedArrays(s).forEach(function (arr, k) {
        for (var i = 0; i < arr.length; i++) {
          var o = arr[i];
          if (!o || ctx.before[k].has(o) || (k === 0 && o.owner !== "player")) continue;
          setAction(o, a);
          if (o.damage && typeof o.damage === "object" && !o.damage._rwAction) setAction(o.damage, a);
        }
      });
      current = a;
      a.open = Math.max(0, (a.open || 1) - 1);
      flushNeedle(s, a);
    } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
    finally { current = ctx.prev; }
  }
  function runAction(s, a, fn, def, parent) {
    var ctx = beginAction(s, def || (a ? { id: a.skill } : null), a, parent);
    try { return fn(); } finally { endAction(s, ctx); }
  }
  function currentAction() { return current; }
  function tagPacket(s, t, a) {
    if (!a || a.source !== "player" || a.minion) return;
    if (!a._rwAction && current) setAction(a, current);
    /* A miss against the stitched foe does not mean the player chose another target. */
    if (a._rwAction && t && a.kind !== "effect" && a.kind !== "dot") {
      var tried = a._rwAction.attempted || (a._rwAction.attempted = []);
      if (tried.indexOf(t) < 0) tried.push(t);
    }
  }

  function liveStitches(s, m) {
    var world = s.world;
    m.stitches = (m.stitches || []).filter(function (x) {
      return x && x.target && !x.target.dead && x.stored > 0 && (!world || !world.monsters || world.monsters.indexOf(x.target) >= 0);
    });
    return m.stitches;
  }
  function findStitch(m, t) {
    for (var i = 0; i < (m.stitches || []).length; i++) if (m.stitches[i].target === t) return m.stitches[i];
    return null;
  }
  function queueNeedle(s, ev, t) {
    var a = ev.rwAction;
    if (a) {
      a.queue.push({ t: t, ev: ev });
      if (!a.open) {
        if (!delayedNeedle.some(function (x) { return x.a === a; })) delayedNeedle.push({ s: s, a: a });
        if (!delayedScheduled) { delayedScheduled = true; Promise.resolve().then(flushDelayed); }
      }
      return;
    }
    var m = mem(s.player);
    a = makeAction(ev.skill || null);
    if (!ev.skill) { a.queue.push({ t: t, ev: ev }); flushNeedle(s, a); return; }
    if (m._implicit && m._implicit.skill === ev.skill && !m._implicit.closed) {
      m._implicit.queue.push({ t: t, ev: ev }); return;
    }
    a.queue.push({ t: t, ev: ev });
    m._implicit = a;
    Promise.resolve().then(function () {
      a.closed = true;
      try { flushNeedle(s, a); } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
    });
  }
  var delayedNeedle = [], delayedScheduled = false;
  function flushDelayed() {
    delayedScheduled = false;
    var todo = delayedNeedle; delayedNeedle = [];
    todo.forEach(function (x) {
      try { flushNeedle(x.s, x.a); } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
    });
  }
  function flushNeedle(s, a) {
    if (!a || !a.queue.length || !s || !s.player) return;
    var p = s.player, m = mem(p), h = H(); if (!h) return;
    var q = a.queue; a.queue = [];
    var list = allWorn(p), w = findMech(list, "rw_needle_stitch"); if (!w) return;
    var s1 = findMech(list, "rw_needle_s1"), s5 = findMech(list, "rw_needle_s5");
    var recPct = (w.n.pct || 28) + (s1 ? (s1.n.addPct || 0) : 0);
    var maxFoes = w.n.maxFoes || 1;
    var capDmg = weaponProc(s) * (w.n.capMult || 3.5);
    liveStitches(s, m);
    var targets = [];
    q.forEach(function (x) { if (!x.t.dead && targets.indexOf(x.t) < 0) targets.push(x.t); });
    if (!targets.length) return;
    var preferred = a.primary && targets.indexOf(a.primary) >= 0 ? a.primary : targets[0];
    var kept = m.stitches.some(function (st) { return targets.indexOf(st.target) >= 0 || (a.attempted && a.attempted.length > 1 && a.attempted.indexOf(st.target) >= 0); });

    if (kept || m.stitches.length < maxFoes) {
      var order = [preferred].concat(targets.filter(function (t) { return t !== preferred; }));
      /* Fill unused threads only when starting a new action or when the action still includes a stitched foe. */
      for (var i = 0; i < order.length && m.stitches.length < maxFoes; i++) {
        if (!order[i].dead && !findStitch(m, order[i])) m.stitches.push({ target: order[i], stored: 0 });
      }
    } else if (!a.decided) {
      /* Switching happens at most once per action. */
      var old = m.stitches.shift();
      snapStitch(s, p, m, list, w, old, null);
      if (!preferred.dead && !findStitch(m, preferred)) m.stitches.push({ target: preferred, stored: 0 });
    }
    a.decided = true;

    q.forEach(function (x) {
      var t = x.t, ev = x.ev;
      if (t.dead) return;
      var cur = findStitch(m, t), secondary = false;
      if (!cur) {
        for (var j = m.stitches.length - 1; j >= 0; j--) if (!m.stitches[j].target.dead) { cur = m.stitches[j]; break; }
        secondary = true;
      }
      if (!cur || cur.target.dead) return;
      cur.stored = Math.min(capDmg, cur.stored + ev.amount * (recPct / 100));
      bump("needle:record");
      if (s5 && poisoned(t) && !secondary && cur.stored > 0) {
        needlePoison(s, t, cur.stored * ((s5.n.critPull || 35) / 100), s5.d.name || "Needle Pull");
        bump("needle:s5pull");
      }
    });
    m.stitches = (m.stitches || []).filter(function (st) { return st.target && !st.target.dead && st.stored > 0; });
  }

  /* ---------- 1. Outgoing damage bonuses (called from ABDistinct.outgoing) ---------- */
  function outgoing(s, t, a) {
    if (!s || !s.player) return 0;
    var p = s.player, m = mem(p), tm = now(s), pct = 0;
    var list = allWorn(p);
    if (!list.length) return 0;

    /* Widow Grip Ashen: bonus damage while Dawnwarm Barrier is active */
    var wWidow = findMech(list, "rw_widow_overflow");
    if (wWidow && wWidow.n.bonusPct && getWardAbsorb(p, "dx-w-widow") > 0) {
      pct += wWidow.n.bonusPct;
      bump("widow:ashenDmg");
    }

    /* Needle Wrap S3: next hit on a snapped foe deals +nextPct% */
    var s3Needle = findMech(list, "rw_needle_s3");
    if (s3Needle && t && t._rwNeedleMark > tm) {
      pct += s3Needle.n.nextPct || 0;
      if (a) a._rwMark = true;
      bump("needle:s3Hit");
    }

    /* Senn's Measure: active Measure damage bonus (+ Double Measure + Capstone stacks) */
    var wSenn = findMech(list, "rw_senns_ledger");
    if (wSenn && m.sennUntil > tm) {
      var baseSenn = (m.sennDouble && wSenn.n.doublePct) ? wSenn.n.doublePct : (wSenn.n.pct || 0);
      var capSenn = findMech(list, "rw_senns_cap");
      var stackAdd = (capSenn && m.sennStacks > 0) ? m.sennStacks * (capSenn.n.stackPct || 0) : 0;
      pct += baseSenn + stackAdd;
      bump("senn:dmg");
    }

    /* Jaw Cord: boss low-life damage + S3 + S5 Blood-Snap */
    var wJaw = findMech(list, "rw_jaw_clamp");
    if (wJaw && t && isBoss(t) && lifeFrac(t) * 100 <= (wJaw.n.bossPct || 35)) {
      var s3Jaw = findMech(list, "rw_jaw_s3");
      pct += (wJaw.n.bossDmgPct || 0) + (s3Jaw ? (s3Jaw.n.bossAdd || 0) : 0);
      bump("jaw:bossDmg");
    }
    var s5Jaw = findMech(list, "rw_jaw_s5");
    var action = a && (a._rwAction || current);
    if (s5Jaw && action && action.blood > 0) {
      pct += action.blood;
      bump("jaw:s5Snap");
    }

    /* Garnet Loop: Heat stacks skill damage + S5 max Heat penetration */
    var wGarnet = findMech(list, "rw_garnet_heat");
    if (wGarnet && isSkill(a) && (m.garnetStacks || 0) > 0 && m.garnetUntil > tm) {
      pct += m.garnetStacks * (wGarnet.n.dmgPerStack || 0);
      var s1G = findMech(list, "rw_garnet_s1");
      var s5G = findMech(list, "rw_garnet_s5");
      var maxS = (wGarnet.n.maxStacks || 8) + (s1G ? (s1G.n.stackAdd || 0) : 0);
      if (s5G && m.garnetStacks >= maxS) {
        pct += s5G.n.penPct || 0;
        bump("garnet:s5");
      }
      bump("garnet:dmg");
    }

    /* Vigil Hood Ashen: bonus damage while Vigil Pool holds deferred damage */
    var wVigil = findMech(list, "rw_vigil_stagger");
    if (wVigil && wVigil.n.bonusPct && (m.vigilPool || 0) > 1) {
      pct += wVigil.n.bonusPct;
      bump("vigil:ashenDmg");
    }

    return pct;
  }

  /* Poison ticks and summoned servants share the general damage bonuses, without multiplying item procs again. */
  function secondary(s, t, a) {
    if (!s || !s.player || !a) return;
    var p = s.player, m = mem(p), tm = now(s), list = allWorn(p), pct = 0;
    if (!list.length) return;
    var w = findMech(list, "rw_widow_overflow");
    if (w && w.n.bonusPct && getWardAbsorb(p, "dx-w-widow") > 0) pct += w.n.bonusPct;
    var sn = findMech(list, "rw_senns_ledger");
    if (sn && m.sennUntil > tm) {
      pct += (m.sennDouble && sn.n.doublePct) ? sn.n.doublePct : (sn.n.pct || 0);
      var cs = findMech(list, "rw_senns_cap");
      if (cs && m.sennStacks > 0) pct += m.sennStacks * (cs.n.stackPct || 0);
    }
    var j = findMech(list, "rw_jaw_clamp");
    if (j && isBoss(t) && lifeFrac(t) * 100 <= (j.n.bossPct || 35)) {
      var j3 = findMech(list, "rw_jaw_s3");
      pct += (j.n.bossDmgPct || 0) + (j3 ? (j3.n.bossAdd || 0) : 0);
    }
    var v = findMech(list, "rw_vigil_stagger");
    if (v && v.n.bonusPct && (m.vigilPool || 0) > 1) pct += v.n.bonusPct;
    if (pct > 0) a._rwSecondaryMul = 1 + pct / 100;
  }

  /* ---------- 2. preDamage hook (additive crit chance; critical damage only on a critical hit) ---------- */
  function preDamage(s, target, a) {
    if (!s || !s.player || !a || a.source !== "player" || a.minion) return;
    var p = s.player, m = mem(p), tm = now(s);
    var list = allWorn(p);

    /* Walking movement is sampled by the tick; catch the stop if the hero attacks before the next tick. */
    var wCrouch = findMech(list, "rw_crouch_ambush");
    if (wCrouch) crouchUpdate(s, list);
    if (wCrouch && m.crouchAmbushUntil > tm && a.canCrit) {
      var frac = m.crouchAmbushFrac || 1;
      if (m.crouchFirstCrit) {
        a.forceCrit = true;
        a._rwFirstAmbush = true;
        bump("crouch:firstCrit");
      } else {
        a.rwCrit = (wCrouch.n.pct || 0) * frac;
        bump("crouch:crit");
      }
      if (wCrouch.n.critDmg) {
        a.rwCritDmg = (wCrouch.n.critDmg || 0) * frac / 100;
        bump("crouch:critDmg");
      }
    }

    /* Garnet Loop S5: fireResIgnore at max Heat, in resistance percentage points */
    var s5G = findMech(list, "rw_garnet_s5");
    if (s5G && isSkill(a) && (m.garnetStacks || 0) > 0 && m.garnetUntil > tm) {
      var wG = findMech(list, "rw_garnet_heat");
      var s1G = findMech(list, "rw_garnet_s1");
      var maxS = ((wG && wG.n.maxStacks) || 8) + (s1G ? (s1G.n.stackAdd || 0) : 0);
      if (m.garnetStacks >= maxS) a.fireResIgnore = Math.max(a.fireResIgnore || 0, s5G.n.penPct || 15);
    }
  }

  /* ---------- 3. Incoming hurt reduction & stagger ---------- */
  function barrierBreak(s, b, absorbed) {
    if (!s || !s.player) return;
    var m = mem(s.player);
    m.widowBroken = (m.widowBroken || 0) + absorbed;
  }
  function afterPlayerHit(s) {
    if (!s || !s.player || !s.player._rw) return;
    var p = s.player, m = p._rw, h = H();
    var broken = m.widowBroken || 0;
    m.widowBroken = 0;
    if (!(broken > 0) || !h) return;
    var list = allWorn(p), s5Widow = findMech(list, "rw_widow_s5");
    if (!s5Widow) return;
    var shatter = broken * ((s5Widow.n.shatterPct || 120) / 100);
    var rad = s5Widow.n.radius || 3.0;
    h.near(s, p.x, p.y, rad, null).forEach(function (q) {
      exact(s, q, "fire", shatter, s5Widow.d.name || "Dawnwarm Shatter");
    });
    h.flash(s, p.x, p.y, "#ff9944", rad);
    bump("widow:s5shatter");
  }
  function onHurtReduce(ev) {
    var s = ev && ev.state; if (!s || !s.player) return;
    var amt = ev.amount || 0; if (!(amt > 0)) return;
    var p = s.player, m = mem(p), tm = now(s), h = H(); if (!h) return;
    var list = allWorn(p);

    /* Senn's Measure S2: damage reduction while Measure is active */
    var s2Senn = findMech(list, "rw_senns_s2");
    if (s2Senn && m.sennUntil > tm && s2Senn.n.drPct > 0) {
      var saved = amt * (s2Senn.n.drPct / 100);
      p.hp = Math.min(h.maxLife(s), (p.hp || 0) + saved * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)); /* r463 N-GlobalHealCut */
      amt = Math.max(0, amt - saved);
      bump("senn:s2dr");
    }

    /* Vigil Hood: defer pct% of incoming damage into Vigil Pool */
    var wVigil = findMech(list, "rw_vigil_stagger");
    c3Graft(ev);
    try { c4MarshGuard(ev); } catch (eC4) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(eC4 && eC4.stack || eC4); }
    var c3g = m.c3 && m.c3.graftEvent === ev ? m.c3.graftAbsorbed : 0;
    amt = Math.max(0, amt - c3g);
    var graceH = false;
    try { graceH = !!(root.ABGrace && ABGrace.blockDamage && ABGrace.blockDamage()); } catch (eG) {}
    if (wVigil && amt > 0 && !graceH && p.hp > 0 && s.mode !== "dead") {
      var s1V = findMech(list, "rw_vigil_s1");
      var s2V = findMech(list, "rw_vigil_s2");
      var deferPct = Math.min(60, (wVigil.n.pct || 25) + (s1V ? (s1V.n.pctAdd || 0) : 0));
      var before = p.hp || 0;
      p.hp = Math.min(h.maxLife(s), before + amt * (deferPct / 100));
      var defer = Math.max(0, p.hp - before);
      m.vigilPool = (m.vigilPool || 0) + defer;
      m.vigilDur = (wVigil.n.dur || 5) + (s2V ? (s2V.n.durAdd || 0) : 0);
      m.vigilEnd = tm + m.vigilDur;
      bump("vigil:stagger");
    }
  }

  /* ---------- 4. Combat events (hit / kill / hurt) ---------- */
  function onEvent(kind, ev, s) {
    if (!s || !s.player) return;
    var p = s.player, m = mem(p), tm = now(s), h = H(); if (!h) return;
    var list = allWorn(p);
    if (!list.length) return;
    var t = ev.target;
    try { if (hasRework(list)) batch2Event(kind, ev, s, list); } catch (eB2) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(eB2 && eB2.stack || eB2); }

    if (kind === "hit") {
      var dotOnly = !!ev._dot;
      if (ev.rwMark && t) t._rwNeedleMark = 0;
      if (!dotOnly && ev.source === "player" && !ev.minion && m.crouchFirstCrit && ev.crit && m.crouchAmbushUntil > tm) {
        var wcFirst = findMech(list, "rw_crouch_ambush");
        m.crouchFirstCrit = false;
        if (wcFirst && wcFirst.n.chill && t && !t.dead) h.chill(t, wcFirst.n.chill);
      }

      /* Needle Wrap: collect every direct hit of this action, then decide once whether the target changed. */
      var wNeedle = dotOnly ? null : findMech(list, "rw_needle_stitch");
      if (wNeedle && t && !t.dead && t.hp > 0 && t !== p && !t.friendly && ev.source === "player" && !ev.minion && ev.amount > 0) {
        queueNeedle(s, ev, t);
      } else if (wNeedle && t && !t.dead && t.hp > 0 && !t.friendly && ev.minion && ev.amount > 0) {
        storeSecondary(s, m, list, wNeedle, ev, t);
      }

      /* Jaw Cord: true execute check on non-boss foes (works for player, minion & poison hits!) */
      var wJaw = findMech(list, "rw_jaw_clamp");
      if (wJaw && t && !t.dead && t !== p && !t.friendly && !isBoss(t) && !t._rwExecuting) {
        var s1J = findMech(list, "rw_jaw_s1");
        var s2J = findMech(list, "rw_jaw_s2");
        var s5J = findMech(list, "rw_jaw_s5");
        var capJ = findMech(list, "rw_jaw_cap");
        var baseTh = (isElite(t) ? (wJaw.n.elitePct || 8) : (wJaw.n.execPct || 14)) + (s1J ? (s1J.n.execAdd || 0) : 0);
        if (capJ && t._rwJawCascade > tm) baseTh += (capJ.n.chainAdd || 0);
        if (lifeFrac(t) * 100 <= baseTh && t.hp > 0) {
          t._rwExecuting = true;
          var remHp = t.hp;
          exact(s, t, "phys", remHp * 2 + 10, wJaw.d.name || "Jaw Clamp");
          if (wJaw.n.pct && wJaw.n.radius) {
            var shock = Math.min(h.weaponHit(s) * h.procMul(s) * 2.5, remHp * (wJaw.n.pct / 100));
            h.near(s, t.x, t.y, wJaw.n.radius, t).forEach(function (q) {
              exact(s, q, "phys", shock, wJaw.d.name || "Snapword");
            });
          }
          if (s2J && s2J.n.cdCut) { h.shave(p, s2J.n.cdCut); bump("jaw:s2"); }
          if (s5J) { m.jawBloodSnapUntil = tm + (s5J.n.buffSec || 4); bump("jaw:s5arm"); }
          if (capJ) {
            h.near(s, t.x, t.y, capJ.n.radius || 3.2, t).forEach(function (q) {
              if (poisoned(q) || (q.slowT && q.slowT > 0)) q._rwJawCascade = tm + (capJ.n.dur || 5);
            });
            bump("jaw:cap"); if (h.logCapFire) h.logCapFire(capJ, "cap");
          }
          h.flash(s, t.x, t.y, wJaw.d.flash || "#e05544", wJaw.n.radius || 1.8);
          bump("jaw:execute");
        }
      }

      /* Crouch Tread: S5 crit splash during Ambush (first-hit chill is handled above) */
      var s5C = findMech(list, "rw_crouch_s5");
      if (s5C && ev.crit && m.crouchAmbushUntil > tm && t && ev.source === "player" && !ev.minion) {
        var sp = ev.amount * ((s5C.n.critEcho || 35) / 100);
        h.near(s, t.x, t.y, s5C.n.radius || 2.4, t).forEach(function (q) {
          exact(s, q, "phys", sp, s5C.d.name || "Ambush Cleave");
        });
        bump("crouch:s5");
      }
    }

    if (kind === "kill") {
      if (!t || t === p || t.friendly) return;

      /* Needle Wrap: death snap to nearest living foe + Capstone carry-over */
      var wNeedleK = findMech(list, "rw_needle_stitch");
      if (wNeedleK && m.stitches && m.stitches.length) {
        for (var j = m.stitches.length - 1; j >= 0; j--) {
          if (m.stitches[j].target === t) {
            var st = m.stitches.splice(j, 1)[0];
            var s2N = findMech(list, "rw_needle_s2");
            var capN = findMech(list, "rw_needle_cap");
            var reach = (wNeedleK.n.radius || 3.6) + (s2N ? (s2N.n.radAdd || 0) : 0);
            var nearFoes = h.near(s, t.x, t.y, reach, t).sort(function (a, b) {
              return Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y);
            });
            if (nearFoes.length) {
              snapStitch(s, p, m, list, wNeedleK, st, nearFoes[0]);
              if (capN && !nearFoes[0].dead) {
                var carry = st.stored * ((capN.n.carryPct || 50) / 100);
                if (carry > 0) {
                  var dest = nearFoes[0], existing = findStitch(m, dest);
                  if (existing) existing.stored += carry;
                  else {
                    while (m.stitches.length >= (wNeedleK.n.maxFoes || 1)) m.stitches.shift();
                    m.stitches.push({ target: dest, stored: carry });
                  }
                  bump("needle:cap"); if (h.logCapFire) h.logCapFire(capN, "cap");
                }
              }
            }
          }
        }
      }

      /* Senn's Measure: kill tally -> cut the Healing Potion cooldown + S5 extend */
      var wSennK = findMech(list, "rw_senns_ledger");
      if (wSennK) {
        var s3S = findMech(list, "rw_senns_s3");
        var s5S = findMech(list, "rw_senns_s5");
        var needKills = Math.max(3, (wSennK.n.kills || 5) - (s3S ? (s3S.n.killCut || 1) : 0));
        var pcd = p.flaskCd;
        if (pcd && pcd.life > 0) {
          m.sennKills = (m.sennKills || 0) + 1;
          if (m.sennKills >= needKills) {
            m.sennKills = 0;
            pcd.life = Math.max(0, pcd.life - (wSennK.n.potionCut || 3));
            h.flash(s, p.x, p.y, "#ffd34d", 1.5);
            bump("senn:cooldown");
            try {
              if (root.document && root.ABFlasks && ABFlasks.paint) {
                var fb = root.document.getElementById("flask-life");
                if (fb) {
                  var left = pcd.life, total = p.potionCdTotal || 8;
                  var sw = fb.querySelector(".pot-sweep"), secs = fb.querySelector(".pot-secs");
                  if (sw) { sw.style.display = left > 0 ? "" : "none"; sw.style.setProperty("--pot-left", String((left / total) * 360) + "deg"); }
                  if (secs) secs.textContent = left > 0 ? String(Math.ceil(left)) : "";
                  fb.classList.toggle("is-cd", left > 0);
                  fb.classList.toggle("is-ready", !(left > 0));
                  fb.setAttribute("data-cd", left.toFixed(2));
                }
              }
            } catch (ePaint) {}
          }
        }
        if (s5S && m.sennUntil > tm) {
          m.sennUntil = Math.max(m.sennUntil, Math.min(tm + (s5S.n.maxDur || 7), m.sennUntil + (s5S.n.extSec || 0.4)));
          var pace = (p.buffs || []).find(function (b) { return b.id === "dx-b-senn-s2"; });
          if (pace) pace.remaining = m.sennUntil - tm;
          bump("senn:s5ext");
        }
      }

      /* Vigil Hood: kills erase clearPct% of Vigil Pool + Capstone fire blast */
      var wVigilK = findMech(list, "rw_vigil_stagger");
      if (wVigilK && (m.vigilPool || 0) > 0.5) {
        var erased = m.vigilPool * ((wVigilK.n.clearPct || 40) / 100);
        m.vigilPool = Math.max(0, m.vigilPool - erased);
        bump("vigil:clear");
        var capV = findMech(list, "rw_vigil_cap");
        if (capV && erased > 1) {
          var blast = Math.min(h.weaponHit(s) * h.procMul(s) * 2.5, erased * ((capV.n.reflectPct || 120) / 100));
          var vRad = capV.n.radius || 3.0;
          h.near(s, p.x, p.y, vRad, null).forEach(function (q) {
            exact(s, q, "fire", blast, capV.d.name || "Vigil's Reckoning");
          });
          h.flash(s, p.x, p.y, "#ff7832", vRad);
          bump("vigil:cap"); if (h.logCapFire) h.logCapFire(capV, "cap");
        }
      }

      /* Crouch Tread Capstone: kills during Ambush extend window + speed burst */
      var capC = findMech(list, "rw_crouch_cap");
      if (capC && m.crouchAmbushUntil > tm) {
        m.crouchAmbushUntil = Math.min(tm + 8, m.crouchAmbushUntil + (capC.n.extSec || 1.5));
        h.buff(s, "dx-b-crouch-cap", capC.d.name || "Unseen Step", 2.5, { frw: capC.n.moveCap || 18 });
        bump("crouch:cap"); if (h.logCapFire) h.logCapFire(capC, "cap");
      }
    }
  }

  function canDrinkAtFullLife(p) {
    if (!p) return false;
    var list = allWorn(p);
    return !!(findMech(list, "rw_senns_ledger") || findMech(list, "rw_widow_overflow") ||
      findMech(list, "rw_vigil_s5") || veinBanked(p));
  }
  function onOverheal(s, amount) {
    if (!s || !s.player || !(s.player.hp > 0) || !(amount > 0)) return;
    try {
      var list = allWorn(s.player);
      if (!hasRework(list)) return;
      if (findMech(list, "rw_widow_overflow")) applyWidowOverheal(s, s.player, list, amount, false);
    } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
  }
  /* r376b cleanup: regen overflow arrives every frame. Batch it into ~0.5 s lumps so the barrier work runs rarely,
     and never let that trickle refresh an existing barrier's duration (it would otherwise stay up forever). */
  function onRegen(s, amount) {
    if (!s || !s.player || !(s.player.hp > 0) || !(amount > 0)) return;
    try {
      var p = s.player, m = mem(p), tm = now(s);
      m.regenOver = (m.regenOver || 0) + amount;
      if (m.regenAt == null || tm < m.regenAt) m.regenAt = tm;
      if (tm - m.regenAt < 0.5) return;
      var amt = m.regenOver; m.regenOver = 0; m.regenAt = tm;
      var list = allWorn(p);
      if (!hasRework(list)) return;
      if (findMech(list, "rw_widow_overflow")) applyWidowOverheal(s, p, list, amt, true);
    } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
  }

  /* ---------- 5. Flask drink hook ---------- */
  function onFlask(s, p, res, beforeHp) {
    if (!s || !p || !res || !res.ok || res.kind !== "life") return;
    var m = mem(p), tm = now(s), h = H(); if (!h) return;
    var list = allWorn(p);
    var maxHp = h.maxLife(s);
    var before = typeof beforeHp === "number" ? beforeHp : p.hp;

    /* Widow Grip: Healing Potion overheal -> Dawnwarm Barrier */
    if (res.amount > 0) {
      var missing = Math.max(0, maxHp - before);
      var instant = res.instant != null ? res.instant : res.amount;
      var over = Math.max(0, instant - missing);
      if (over > 0) applyWidowOverheal(s, p, list, over);
    }

    /* Senn's Measure: Measure (+ Double Measure only when already at full life before drinking) */
    var wSenn = findMech(list, "rw_senns_ledger");
    if (wSenn) {
      var s1S = findMech(list, "rw_senns_s1");
      var s2S = findMech(list, "rw_senns_s2");
      var capS = findMech(list, "rw_senns_cap");
      var dur = (wSenn.n.dur || 5) + (s1S ? (s1S.n.durAdd || 0) : 0);
      m.sennDouble = !!(wSenn.n.doublePct && before >= maxHp);
      if (capS && m.sennUntil && tm <= m.sennUntil + (capS.n.grace || 3)) {
        m.sennStacks = Math.min(capS.n.maxStacks || 2, (m.sennStacks || 0) + 1);
        bump("senn:cap"); if (h.logCapFire) h.logCapFire(capS, "cap");
      } else {
        m.sennStacks = 0;
      }
      m.sennUntil = tm + dur;
      if (s2S && s2S.n.move) h.buff(s, "dx-b-senn-s2", s2S.d.name || "Senn's Pace", dur, { frw: s2S.n.move });
      h.flash(s, p.x, p.y, "#ffd34d", 1.6);
      bump("senn:drink");
    }

    try { veinDrink(s, p, list); } catch (eB2) { stats.err = (stats.err || 0) + 1; }

    /* Vigil Hood S5: drinking the Healing Potion purges part of the pool into a ward */
    var s5V = findMech(list, "rw_vigil_s5");
    if (s5V && (m.vigilPool || 0) > 1) {
      var purged = m.vigilPool * ((s5V.n.flaskClear || 60) / 100);
      m.vigilPool = Math.max(0, m.vigilPool - purged);
      var capWard = h.maxLife(s) * 0.35;
      var existingWard = getWardAbsorb(p, "dx-w-vigil-s5");
      h.ward(s, "dx-w-vigil-s5", s5V.d.name || "Vigil Ward", purged, s5V.n.wardDur || 5, Math.max(capWard, existingWard));
      h.flash(s, p.x, p.y, "#a8d8ff", 1.8);
      bump("vigil:s5purge");
    }
  }

  function storeSecondary(s, m, list, w, ev, t) {
    var cur = findStitch(m, t), h = H();
    if (!cur || !h || !(ev.amount > 0)) return;
    var s1 = findMech(list, "rw_needle_s1");
    var capDmg = weaponProc(s) * (w.n.capMult || 3.5);
    cur.stored = Math.min(capDmg, cur.stored + ev.amount * ((w.n.pct || 28) + (s1 ? (s1.n.addPct || 0) : 0)) / 100);
  }
  function onDot(ev, s) {
    if (!s || !s.player || !ev || !ev.target) return;
    var t = ev.target, p = s.player, m = mem(p), list = allWorn(p);
    if (!list.length || t === p || t.friendly || ev.source !== "player") return;
    var w = findMech(list, "rw_needle_stitch");
    if (w && !t.dead && t.hp > 0) storeSecondary(s, m, list, w, ev, t);
    if (!t.dead && t.hp > 0 && findMech(list, "rw_jaw_clamp")) {
      /* Reuse the same execution rules for damage-over-time without treating it as a direct hit. */
      jawDot = true;
      try { onEvent("hit", { state: s, target: t, amount: ev.amount, crit: false, source: "player", kind: "dot", minion: ev.minion, _dot: true }, s); }
      finally { jawDot = false; }
    }
  }
  var jawDot = false;

  function freeCast(s, def, cost) {
    if (!s || !s.player || !def || !(cost > 0)) return false;
    var m = mem(s.player);
    return !!(m.jawBloodSnapUntil > now(s) && findMech(allWorn(s.player), "rw_jaw_s5"));
  }
  function payCast(s, def, id, cost) {
    var p = s.player, m = mem(p);
    m.jawPaid = null;
    if (freeCast(s, def, cost)) {
      var s5 = findMech(allWorn(p), "rw_jaw_s5");
      m.jawBloodSnapUntil = 0;
      m.jawPaid = { id: def.id, pct: s5.n.nextPct || 0 };
      bump("jaw:free");
      return 0;
    }
    var before = p.mana || 0;
    p.mana -= cost;
    var spent = Math.max(0, before - (p.mana || 0));
    if (spent > 0) onFocusSpent(s, spent);
    return cost;
  }
  function coolGarnet(s, list) {
    var p = s.player, m = mem(p), h = H();
    if ((m.garnetStacks || 0) > 0 && m.garnetUntil <= now(s)) {
      var capG = findMech(list, "rw_garnet_cap");
      if (capG && h && p.hp > 0) {
        var restore = h.maxMana(s) * ((capG.n.manaPct || 4) * m.garnetStacks) / 100;
        if (restore > 0) { h.mana(s, restore); h.flash(s, p.x, p.y, "#ffaa44", 2.0); bump("garnet:cap"); if (h.logCapFire) h.logCapFire(capG, "cap"); }
      }
      m.garnetStacks = 0;
    }
  }
  function onFocusSpent(s, spent) {
    try { c4Spent(s, spent); } catch (eC4) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(eC4 && eC4.stack || eC4); }
    if (!s || !s.player || !(spent > 0)) return;
    var p = s.player, m = mem(p), h = H(); if (!h) return;
    var list = allWorn(p), w = findMech(list, "rw_garnet_heat");
    if (!w) return;
    coolGarnet(s, list);
    var step = w.n.focusStep || 12;
    var s1 = findMech(list, "rw_garnet_s1"), s2 = findMech(list, "rw_garnet_s2");
    var maxS = (w.n.maxStacks || 8) + (s1 ? (s1.n.stackAdd || 0) : 0);
    var dur = (w.n.dur || 5) + (s2 ? (s2.n.durAdd || 0) : 0);
    m.garnetSpent = (m.garnetSpent || 0) + spent;
    while (m.garnetSpent + 1e-9 >= step) {
      m.garnetSpent = Math.max(0, m.garnetSpent - step);
      var wasMax = (m.garnetStacks || 0) >= maxS;
      m.garnetStacks = Math.min(maxS, (m.garnetStacks || 0) + 1);
      m.garnetUntil = now(s) + dur;
      bump("garnet:stack");
      var extraBurn = w.n.costPerStack == null ? 1 : w.n.costPerStack;
      if (extraBurn > 0 && p.mana > 0) p.mana = Math.max(0, p.mana - extraBurn);
      if (w.n.pct && w.n.radius && (wasMax || m.garnetStacks >= maxS)) {
        var ringDmg = weaponProc(s) * (w.n.pct / 100);
        h.near(s, p.x, p.y, w.n.radius, null).forEach(function (q) {
          exact(s, q, "fire", ringDmg, w.d.name || "Heartgarnet");
        });
        h.flash(s, p.x, p.y, "#ff7832", w.n.radius);
        bump("garnet:ring");
      }
    }
    garnetTempo(s, list);
  }
  function garnetTempo(s, list) {
    var p = s.player, m = mem(p), h = H(), s3 = findMech(list, "rw_garnet_s3");
    if (s3 && h && (m.garnetStacks || 0) >= 5 && m.garnetUntil > now(s)) {
      h.buff(s, "dx-b-garnet-s3", s3.d.name || "Garnet Tempo", 0.35, { fcr: s3.n.fcr || 10, ias: s3.n.ias || 10 });
    }
  }
  function removeBuff(s, id) {
    var p = s.player, bs = p.buffs || [];
    if (bs.some(function (b) { return b && b.id === id; })) {
      p.buffs = bs.filter(function (b) { return !b || b.id !== id; });
      if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc();
    }
  }
  function openAmbush(s, list, w, frac) {
    var p = s.player, m = mem(p), s1 = findMech(list, "rw_crouch_s1");
    m.crouchAmbushFrac = Math.max(0, Math.min(1, frac));
    m.crouchAmbushUntil = now(s) + (w.n.dur || 3.5) + (s1 ? (s1.n.durAdd || 0) : 0);
    m.crouchFirstCrit = !!w.n.firstCrit;
    m.crouchStride = 0;
    m.crouchWasMoving = false;
  }
  function isDodging() { return !!(root.ABCombat && ABCombat.dodgeState && ABCombat.dodgeState().active); }
  function crouchUpdate(s, list) {
    var p = s.player, m = mem(p), h = H(), w = findMech(list, "rw_crouch_ambush");
    if (!w || !h) return;
    var s2 = findMech(list, "rw_crouch_s2");
    var maxT = w.n.maxTiles || 4;
    if (m.crouchDodge) {
      /* The dodge itself granted a full Ambush. Ignore its displacement and any stop at its end. */
      if (isDodging()) { m._prevX = p.x || 0; m._prevY = p.y || 0; return; }
      m.crouchDodge = false;
      m._prevX = p.x || 0; m._prevY = p.y || 0;
      if (!p.moving) return;
    }
    if (m._prevX != null && m._prevY != null) {
      var dMove = Math.hypot((p.x || 0) - m._prevX, (p.y || 0) - m._prevY);
      if (dMove >= 4 || (m._moveWorld && m._moveWorld !== s.world)) {
        m.crouchStride = 0; m.crouchWasMoving = false;
      } else if (p.moving && dMove > 0.01) {
        m.crouchStride = Math.min(maxT, (m.crouchStride || 0) + dMove);
        m.crouchWasMoving = true;
        if (s2) h.buff(s, "dx-b-crouch-s2", s2.d.name || "Quiet Stride", 0.35, { frw: s2.n.move || 12 });
      } else if (m.crouchWasMoving && !p.moving) {
        if ((m.crouchStride || 0) >= 0.4) {
          openAmbush(s, list, w, m.crouchStride / maxT);
          bump("crouch:ambush");
        } else {
          m.crouchStride = 0; m.crouchWasMoving = false;
        }
      }
      /* While moving, retain the last position only if movement was recorded; positional sampling is continuous. */
    }
    if (!p.moving) removeBuff(s, "dx-b-crouch-s2");
    m._prevX = p.x || 0; m._prevY = p.y || 0;
    m._moveWorld = s.world;
  }
  function onDodge(s) {
    if (!s || !s.player) return;
    var p = s.player, m = mem(p), list = allWorn(p);
    try { if (hasRework(list)) tempoDodge(s, list); } catch (eT) { stats.err = (stats.err || 0) + 1; }
    var s3V = findMech(list, "rw_vigil_s3");
    if (s3V && (m.vigilPool || 0) > 0) {
      m.vigilPool *= (1 - (s3V.n.dodgeClear || 30) / 100);
      bump("vigil:s3dodge");
    }
    var w = findMech(list, "rw_crouch_ambush"), s3C = findMech(list, "rw_crouch_s3");
    if (w && s3C) {
      openAmbush(s, list, w, 1);
      m.crouchDodge = true;
      m._prevX = p.x || 0; m._prevY = p.y || 0;
      bump("crouch:s3dodge");
    }
  }

  /* ---------- 6. Periodic tick (called from ABDistinct.tick ~10Hz) ---------- */
  function tick(s) {
    if (!s || !s.player) return;
    var p = s.player, m = mem(p), tm = now(s), h = H(); if (!h) return;
    var elapsed = m._lastT == null ? 0 : tm - m._lastT;
    var dt = elapsed < 0 ? 0 : elapsed;
    m._lastT = tm;

    /* r376b cleanup: clear the Vigil Pool on death and in town (the distinct tick skips town, so remember the last world). */
    var wid = s.world ? (s.world.id || s.world) : null;
    var inTown = !!(s.world && s.world.kind === "town" && s.world.id !== "test_grounds");
    if (m._rwWorld !== undefined && m._rwWorld !== wid) m.vigilPool = 0;
    m._rwWorld = wid;
    if (inTown) m.vigilPool = 0;
    if (inTown || (m._rwWorldB2 !== undefined && m._rwWorldB2 !== wid)) { m.maws = []; m.b2later = []; m.tempoBeats = 0; }
    m._rwWorldB2 = wid;
    if (!(p.hp > 0) || s.mode === "dead") {
      m.c3 = null;
      m.vigilPool = 0; m.stitches = []; m.sennUntil = 0; m.sennStacks = 0;
      m.garnetStacks = 0; m.garnetSpent = 0; m.crouchAmbushUntil = 0;
      m.crouchStride = 0; m.crouchWasMoving = false; m.jawBloodSnapUntil = 0;
      m.tempoBeats = 0; m.maws = []; m.b2later = []; m.veinBank = 0; m.refrainSkill = null;
      return;
    }

    /* Move-while-attacking self-devour moving buffs */
    var moved = m._devourX != null && Math.hypot((p.x || 0) - m._devourX, (p.y || 0) - m._devourY) > 0.01;
    m._devourX = p.x || 0; m._devourY = p.y || 0;
    if (SS() && SS().devoured) {
      var activeMove = {}, eq = p.equipment || {};
      for (var k in eq) {
        var it = eq[k];
        if (!it || !it.uniqueId || !MOVE_WHILE_DEVOUR[it.uniqueId]) continue;
        var live = SS().devourLive ? SS().devourLive(it) : SS().devoured(it);
        if (!live || it.identified === false) continue;
        if (root.ABWear && ABWear.active && !ABWear.active(it)) continue;
        if (p.moving) {
          var cfg = MOVE_WHILE_DEVOUR[it.uniqueId];
          var mods = { frw: cfg.move };
          if (cfg.ias) mods.ias = cfg.ias;
          if (cfg.fcr) mods.fcr = cfg.fcr;
          var bid = "dx-mwd-" + it.uniqueId;
          activeMove[bid] = 1;
          var existingBuff = (p.buffs || []).find(function (b) { return b.id === bid && b.remaining > 0; });
          if (existingBuff) existingBuff.remaining = 0.35;
          else h.buff(s, bid, it.name + " (Devoured)", 0.35, mods);
          bump("mwd:" + it.uniqueId);
        }
      }
      Object.keys(MOVE_WHILE_DEVOUR).forEach(function (id) {
        if (!activeMove["dx-mwd-" + id]) removeBuff(s, "dx-mwd-" + id);
      });
    }

    var list = allWorn(p);

    /* Vigil Hood: deferred damage goes through the engine's normal death check, including death saves. */
    var graceOn = false;
    try { graceOn = !!(root.ABGrace && ABGrace.blockDamage && ABGrace.blockDamage()); } catch (eG) {}
    if (graceOn && (m.vigilPool || 0) > 0) { m.vigilPool = 0; bump("vigil:graceClear"); }
    if ((m.vigilPool || 0) > 0.05 && dt > 0) {
      if (m.vigilEnd == null) m.vigilEnd = tm + (m.vigilDur || 5);
      var leftTime = m.vigilEnd - (tm - dt);
      var drain = leftTime <= dt ? m.vigilPool : m.vigilPool * Math.max(0, dt) / Math.max(0.0001, leftTime);
      drain = Math.min(m.vigilPool, drain);
      m.vigilPool = Math.max(0, m.vigilPool - drain);
      if (drain > 0) {
        var vitalBefore = p.hp;
        if (root.ASHBOUND && ASHBOUND.dealDamage) {
          ASHBOUND.dealDamage(s, p, { phys: drain, kind: "dot", source: "world", canMiss: false, canCrit: false, rwVigilDrain: true, attackName: "Vigil Pool" });
        } else {
          p.hp = vitalBefore;
        }
        if (p.hp < vitalBefore - drain - 0.01 || s.mode === "dead" || p.hp <= 0) m.vigilPool = 0;
        if (vitalBefore - drain <= 0) m.vigilPool = 0;
      }
    }

    try { c3Tick(s, dt); } catch (eC3) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(eC3 && eC3.stack || eC3); }
    try { c4Tick(s, dt); } catch (eC4) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(eC4 && eC4.stack || eC4); }
    if (!list.length) {
      clearSenn(s);
      return;
    }

    /* Clear item-specific persistent buffs when the item is removed. */
    if (!findMech(list, "rw_senns_ledger")) { m.sennUntil = 0; m.sennStacks = 0; m.sennDouble = false; removeBuff(s, "dx-b-senn-s2"); }
    if (!findMech(list, "rw_widow_overflow")) removeBuff(s, "dx-w-widow");
    if (!findMech(list, "rw_needle_stitch") && m.stitches) m.stitches = [];

    /* Widow Grip: S3 buff while barrier is active; healing itself is observed at the sustain and regeneration sources. */
    var wWidow = findMech(list, "rw_widow_overflow");
    if (wWidow) {
      var curAbs = getWardAbsorb(p, "dx-w-widow");
      var s3W = findMech(list, "rw_widow_s3");
      if (s3W && curAbs > 0) {
        var haste = (p.buffs || []).find(function (b) { return b.id === "dx-b-widow-s3" && b.remaining > 0; });
        if (haste) haste.remaining = 0.35;
        else h.buff(s, "dx-b-widow-s3", s3W.d.name || "Dawnwarm Haste", 0.35, { ias: s3W.n.ias || 8, fcr: s3W.n.fcr || 8 });
      } else removeBuff(s, "dx-b-widow-s3");
    } else removeBuff(s, "dx-b-widow-s3");

    /* Garnet Loop: spending is recorded by payCast; the tick only cools Heat and maintains tempo. */
    var wGarnet = findMech(list, "rw_garnet_heat");
    if (wGarnet) {
      coolGarnet(s, list);
      garnetTempo(s, list);
      if (!((m.garnetStacks || 0) >= 5 && m.garnetUntil > tm)) removeBuff(s, "dx-b-garnet-s3");
    }

    /* Crouch Tread: movement Stride -> stop/dodge Ambush Window */
    if (findMech(list, "rw_crouch_ambush")) crouchUpdate(s, list);    try { batch2Tick(s, list); } catch (eB2) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(eB2 && eB2.stack || eB2); }
  }
  function clearSenn(s) {
    var m = mem(s.player);
    m.sennUntil = 0; m.sennStacks = 0; m.sennDouble = false;
    removeBuff(s, "dx-b-senn-s2");
    removeBuff(s, "dx-w-widow");
    removeBuff(s, "dx-b-widow-s3");
    m.stitches = [];
  }

  /* ---------- 7. Block listener for Vigil Hood S3 ---------- */
  function bindBlock() {
    if (!root.ABBus || bindBlock._done) return;
    bindBlock._done = true;
    ABBus.on("combat:block", function (ev) {
      var s = (ev && ev.state) || S(); if (!s || !s.player) return;
      var p = s.player, m = mem(p), list = allWorn(p);
      var s3V = findMech(list, "rw_vigil_s3");
      if (s3V && (m.vigilPool || 0) > 0) {
        m.vigilPool *= (1 - (s3V.n.dodgeClear || 30) / 100);
        bump("vigil:s3block");
      }
    });
  }


  /* ======================= r376b Batch 2 ======================= */
  function heroFrac(s) { var h = H(), p = s.player; return Math.max(0, (p.hp || 0) / Math.max(1, h.maxLife(s))); }
  function servantsOf(s) { return ((s.world && s.world.friends) || []).filter(function (f) { return f && !f.dead && !f.hireling && f.minionId; }); }
  function dist2(a, b) { return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0)); }
  function later(m, at, fn) { m.b2later = m.b2later || []; m.b2later.push({ at: at, fn: fn }); }
  /* r376b tuning: the hit a "% of your hit" effect is scaled and printed from (same reference the card text uses). */
  function refHit(s) {
    var T = root.ABTree, ref = null;
    try { ref = T && T.procRefHit && s && s.player ? T.procRefHit(s) : null; } catch (e) { ref = null; }
    if (ref && ref.avg > 0) return ref.avg;
    var bm = 1;
    try { bm = T && T.basicHitMul && s && s.player ? T.basicHitMul(s) : 1; } catch (e2) { bm = 1; }
    return Math.max(1, H().weaponHit(s) * bm);
  }
  function pathClear(s, x0, y0, x1, y1, rad) {
    var w = s.world;
    if (!w || !root.ABCollide || !ABCollide.blocked) return true;
    var n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.15));
    for (var k = 1; k <= n; k++) {
      var t = k / n;
      try { if (ABCollide.blocked(w, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, rad || 0.25)) return false; } catch (e) { return true; }
    }
    return true;
  }

  /* ---- Tempo Wraps: Stillbeat (hits keep the beat; no standing still, so fast and dashing builds are not penalized) ---- */
  function tempoPulse(s, list, w, beats, echo) {
    var p = s.player, h = H();
    var dmg = refHit(s) * ((w.n.pct || 8) / 100) * beats * (echo || 1);
    if (!(dmg > 0)) return 0;
    var hitN = 0;
    h.near(s, p.x, p.y, w.n.radius || 2.6, null).forEach(function (q) { exact(s, q, "phys", dmg, w.d.name || "Stillbeat"); hitN++; });
    h.flash(s, p.x, p.y, echo ? "#f2e2b8" : "#e8cfa0", w.n.radius || 2.6);
    bump(echo ? "tempo:echo" : "tempo:release");
    return hitN;
  }
  function tempoRelease(s, list, w, beats) {
    var m = mem(s.player), tm = now(s);
    if (!(beats > 0)) return;
    tempoPulse(s, list, w, beats, 0);
    var cap = findMech(list, "rw_tempo_cap");
    if (cap) later(m, tm + (cap.n.delay || 0.6), function () { tempoPulse(s, allWorn(s.player), w, beats, (cap.n.pct || 50) / 100); if (H() && H().logCapFire) H().logCapFire(cap, "cap"); });
  }
  function tempoHit(s, ev, list) {
    var w = findMech(list, "rw_tempo_stillbeat"); if (!w) return;
    if (ev.kind === "effect" || ev.kind === "dot" || ev.kind === "thorns" || !(ev.amount > 0)) return;
    var a = ev.rwAction || current;
    if (a && a._rwTempoDone) return;
    if (a) a._rwTempoDone = true;
    var m = mem(s.player), maxB = w.n.maxBeats || 5;
    m.tempoBeats = (m.tempoBeats || 0) + 1;
    bump("tempo:beat");
    if (m.tempoBeats >= maxB) { var b = m.tempoBeats; m.tempoBeats = 0; tempoRelease(s, list, w, b); }
  }
  function tempoDodge(s, list) {
    var w = findMech(list, "rw_tempo_stillbeat"); if (!w) return;
    var m = mem(s.player);
    if ((m.tempoBeats || 0) > 0) { var b = m.tempoBeats; m.tempoBeats = 0; tempoRelease(s, list, w, b); bump("tempo:dodge"); }
  }
  function tempoUpdate(s, list) {
    var m = mem(s.player);
    if (!findMech(list, "rw_tempo_stillbeat")) m.tempoBeats = 0;
  }

  /* ---- Sear Cuff: Returned Sear ---- */
  /* Debt is stored as damage taken; the payout converts it (as a share of max life) into a share of your own hit. */
  function searPayout(s, w, debt, hitAmt) {
    var h = H(), share = debt / Math.max(1, h.maxLife(s)) * 100;
    var frac = (w.n.pct || 110) / 100 * share / (w.n.refPct || 0.5);
    frac = Math.min(frac, (w.n.maxHitPct || 220) / 100);
    return hitAmt * frac;
  }
  function searHurt(s, ev, list) {
    var w = findMech(list, "rw_sear_debt"); if (!w) return;
    var src = ev.source;
    if (!src || typeof src !== "object" || src === s.player || src.friendly || src.dead || !(ev.amount > 0)) return;
    var h = H(), cap = h.maxLife(s) * ((w.n.maxPct || 30) / 100);
    src._rwSearDebt = Math.min(cap, (src._rwSearDebt || 0) + ev.amount);
    bump("sear:debt");
  }
  function searBurst(s, t, x, y, dmg, radius, tag, skip) {
    var h = H();
    h.near(s, x, y, radius, skip || t).forEach(function (q) { exact(s, q, "fire", dmg, tag); });
  }
  function searHit(s, t, ev, list) {
    var w = findMech(list, "rw_sear_debt"); if (!w || !t || !(t._rwSearDebt > 0)) return;
    var debt = t._rwSearDebt; t._rwSearDebt = 0;
    var dying = !!(t.dead || t.hp <= 0);
    t._rwSearSpent = dying ? debt : 0;
    var dmg = searPayout(s, w, debt, ev.amount > 0 ? ev.amount : refHit(s));
    var h = H(), tag = w.d.name || "Returned Sear";
    if (!dying) exact(s, t, "fire", dmg, tag);
    var tx = t.x, ty = t.y;
    if (w.n.splashPct) searBurst(s, t, tx, ty, dmg * w.n.splashPct / 100, w.n.radius || 2.4, tag);
    var cap = findMech(list, "rw_sear_cap");
    /* Capstone: a debt returned by the killing blow (which normally clears it) bursts onto nearby foes. */
    if (cap && dying) { searBurst(s, t, tx, ty, dmg * ((cap.n.splashPct || 60) / 100), cap.n.radius || 3, cap.d.name || "Sear's Passing"); bump("sear:cap"); if (h.logCapFire) h.logCapFire(cap, "cap"); }
    h.flash(s, tx, ty, "#ff7832", (w.n.splashPct || (cap && dying)) ? (w.n.radius || 2.4) : 1.2);
    bump("sear:return");
    if (dying) searKill(s, t, list);
  }
  function searKill(s, t, list) {
    var cap = findMech(list, "rw_sear_cap"); if (!cap || !t || !((t._rwSearDebt || 0) + (t._rwSearSpent || 0) > 0)) return;
    var h = H(), debt = (t._rwSearDebt || 0) + (t._rwSearSpent || 0); t._rwSearDebt = 0; t._rwSearSpent = 0;
    var near = h.near(s, t.x, t.y, cap.n.passRadius || 4, t).sort(function (a, b) { return dist2(a, t) - dist2(b, t); });
    if (near.length) { near[0]._rwSearDebt = (near[0]._rwSearDebt || 0) + debt; bump("sear:pass"); if (h.logCapFire) h.logCapFire(cap, "cap"); }
  }

  /* ---- Caller's Cord: Forward Relay ---- */
  function callerHit(s, t, ev, list) {
    var w = findMech(list, "rw_caller_relay"); if (!w || !t || t.dead || !(ev.amount > 0)) return;
    var p = s.player, h = H();
    var dp = dist2(p, t);
    var fwd = servantsOf(s).filter(function (f) { return dist2(f, t) < dp; }).length;
    if (!fwd) return;
    var n = w.n.perServant ? Math.min(w.n.maxServants || 3, fwd) : 1;
    var relay = ev.amount * ((w.n.pct || 18) / 100) * n;
    exact(s, t, "cold", relay, w.d.name || "Forward Relay");
    var cap = findMech(list, "rw_caller_cap");
    if (cap) {
      var splash = relay * ((cap.n.pct || 50) / 100);
      h.near(s, t.x, t.y, cap.n.radius || 2.2, t).forEach(function (q) { exact(s, q, "cold", splash, cap.d.name || "Caller's Chorus"); });
      if (h.logCapFire) h.logCapFire(cap, "cap");
    }
    h.flash(s, t.x, t.y, "#76d4ff", cap ? (cap.n.radius || 2.2) : 1.2);
    bump("caller:relay");
  }

  /* ---- Mawglass: Corpse Maw ---- */
  function mawOpen(s, x, y, w, list) {
    var m = mem(s.player), tm = now(s), maxM = w.n.maxMaws || 6;
    m.maws = (m.maws || []).filter(function (z) { return z.until > tm; });
    if (m.maws.length >= maxM) mawClose(s, m.maws.shift(), list);
    m.maws.push({ x: x, y: y, until: tm + (w.n.dur || 3), next: tm + (w.n.tickEvery || 0.5) });
    H().flash(s, x, y, "#ff7832", w.n.radius || 2.2);
    bump("maw:open");
  }
  function mawClose(s, z, list) {
    var cap = findMech(list || allWorn(s.player), "rw_maw_cap"); if (!cap || !z) return;
    var h = H(), dmg = refHit(s) * ((cap.n.pct || 60) / 100);
    h.near(s, z.x, z.y, cap.n.radius || 2.6, null).forEach(function (q) { exact(s, q, "fire", dmg, cap.d.name || "Mawglass Eruption"); });
    h.flash(s, z.x, z.y, "#ffb040", cap.n.radius || 2.6);
    bump("maw:cap"); if (h.logCapFire) h.logCapFire(cap, "cap");
  }
  function mawKill(s, t, list) {
    var w = findMech(list, "rw_maw_corpse"); if (!w || !t) return;
    mawOpen(s, t.x, t.y, w, list);
    /* Kill-only opening bite: corpse maws pay out to the survivors right away, which pack fights need. */
    if (w.n.openPct) {
      var h = H(), dmg = refHit(s) * (w.n.openPct / 100);
      h.near(s, t.x, t.y, w.n.radius || 2.2, t).forEach(function (q) { exact(s, q, "fire", dmg, w.d.name || "Corpse Maw"); });
      bump("maw:openbite");
    }
  }
  /* Boss/elite trigger without a cooldown: every time your damage to one elite or boss adds up to thresholdHits of your hit, a maw opens under it. */
  function mawHit(s, t, ev, list) {
    var w = findMech(list, "rw_maw_corpse"); if (!w || !t || !(ev.amount > 0)) return;
    if (!isElite(t) || ev.kind === "effect" || ev.kind === "dot" || ev.kind === "thorns") return;
    var need = refHit(s) * (w.n.thresholdHits || 3);
    t._rwMawDmg = (t._rwMawDmg || 0) + ev.amount;
    var guard = 0;
    while (t._rwMawDmg >= need && guard++ < 4) {
      t._rwMawDmg -= need;
      mawOpen(s, t.x, t.y, w, list);
      bump("maw:elite");
    }
  }
  function mawTick(s, list) {
    var p = s.player, m = mem(p), tm = now(s), h = H();
    var w = findMech(list, "rw_maw_corpse");
    if (!w) { m.maws = []; return; }
    if (!m.maws || !m.maws.length) return;
    var keep = [];
    m.maws.forEach(function (z) {
      var guard = 0;
      while (z.next <= tm + 1e-9 && z.next <= z.until + 1e-9 && guard++ < 10) {
        z.next += (w.n.tickEvery || 0.5);
        var dmg = refHit(s) * ((w.n.pct || 28) / 100);
        h.near(s, z.x, z.y, w.n.radius || 2.2, null).forEach(function (q) {
          exact(s, q, "fire", dmg, w.d.name || "Corpse Maw");
          if (w.n.pull && !q.dead && !isBoss(q)) {
            var dx = z.x - q.x, dy = z.y - q.y, dd = Math.hypot(dx, dy);
            if (dd > 0.3) {
              var step = Math.min(w.n.pull, dd - 0.2), nx = q.x + dx / dd * step, ny = q.y + dy / dd * step;
              if (pathClear(s, q.x, q.y, nx, ny, Math.min(q.radius || 0.3, 0.3))) { q.x = nx; q.y = ny; }
            }
          }
        });
        bump("maw:bite");
      }
      if (z.until > tm - 1e-9) keep.push(z); else mawClose(s, z, list);
    });
    m.maws = keep;
  }

  /* ---- Cinder Refrain: Repeated Phrase ---- */
  function refrainHit(s, t, ev, list) {
    var w = findMech(list, "rw_refrain_echo"); if (!w || !t) return;
    var p = s.player, m = mem(p), tm = now(s);
    if (!ev.skill || ev.kind === "effect" || ev.kind === "dot" || ev.kind === "thorns") return;
    var a = ev.rwAction || current;
    if (a && a._rwRefrainDone) return;
    if (a) a._rwRefrainDone = true;
    var prev = m.refrainSkill;
    m.refrainSkill = ev.skill;
    if (prev !== ev.skill || !(ev.amount > 0)) return;
    var amt = ev.amount * ((w.n.pct || 16) / 100);
    var tx = t.x, ty = t.y;
    later(m, tm + (w.n.delay || 0.5), function () {
      var h = H(); if (!h) return;
      if (!t.dead) exact(s, t, "fire", amt, w.d.name || "Repeated Phrase");
      if (w.n.splashPct) h.near(s, t.dead ? tx : t.x, t.dead ? ty : t.y, w.n.radius || 2.2, t).forEach(function (q) { exact(s, q, "fire", amt * w.n.splashPct / 100, w.d.name || "Repeated Phrase"); });
      var cap = findMech(list, "rw_refrain_cap");
      if (cap) { h.mana(s, h.maxMana(s) * ((cap.n.manaPct || 1) / 100)); if (h.logCapFire) h.logCapFire(cap, "cap"); }
      h.flash(s, t.dead ? tx : t.x, t.dead ? ty : t.y, "#ff9a3c", w.n.splashPct ? (w.n.radius || 2.2) : 1.2);
      bump("refrain:echo");
    });
  }

  /* ---- Vein Belt: Vein Bank ---- */
  function veinCapAmt(s, w) { return refHit(s) * (w.n.capHits || 2); }
  function veinAdd(s, w, amt) {
    var m = mem(s.player);
    m.veinBank = Math.min(veinCapAmt(s, w), (m.veinBank || 0) + amt);
    bump("vein:bank");
  }
  function veinHit(s, ev, list) {
    var w = findMech(list, "rw_vein_bank"); if (!w || !(ev.amount > 0)) return;
    if (ev.kind === "effect" || ev.kind === "dot" || ev.kind === "thorns") return;
    if (heroFrac(s) * 100 >= (w.n.below || 75)) return;
    veinAdd(s, w, ev.amount * ((w.n.pct || 25) / 100));
  }
  /* Damage taken also feeds the bank, converted from a share of max life into a share of your hit. */
  function veinHurt(s, ev, list) {
    var w = findMech(list, "rw_vein_bank"); if (!w || !(ev.amount > 0) || !(w.n.hurtHits > 0)) return;
    var share = ev.amount / Math.max(1, H().maxLife(s));
    veinAdd(s, w, share * w.n.hurtHits * refHit(s));
  }
  function veinDrink(s, p, list) {
    var w = findMech(list, "rw_vein_bank"); if (!w) return;
    var m = mem(p), h = H(), bank = m.veinBank || 0;
    if (!(bank > 0)) return;
    m.veinBank = 0;
    h.near(s, p.x, p.y, w.n.radius || 3, null).forEach(function (q) { exact(s, q, "phys", bank, w.d.name || "Vein Bank"); });
    var cap = findMech(list, "rw_vein_cap");
    if (cap) h.ward(s, "dx-w-vein-cap", cap.d.name || "Vein Ward", h.maxLife(s) * ((cap.n.wardPct || 12) / 100), cap.n.dur || 4, h.maxLife(s) * ((cap.n.wardPct || 12) / 100));
    h.flash(s, p.x, p.y, "#d84a5a", w.n.radius || 3);
    bump("vein:release");
  }
  function veinBanked(p) {
    try {
      var list = allWorn(p);
      return !!(findMech(list, "rw_vein_bank") && p._rw && p._rw.veinBank > 0);
    } catch (e) { return false; }
  }

  function batch2Event(kind, ev, s, list) {
    c3Event(kind, ev, s, list);
    try { c4Event(kind, ev, s, list); } catch (eC4) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(eC4 && eC4.stack || eC4); }
    var t = ev && ev.target;
    if (kind === "hurt") { searHurt(s, ev, list); veinHurt(s, ev, list); return; }
    if (!t) return;
    if (kind === "hit") {
      if (ev.source && ev.source !== "player") return;
      searHit(s, t, ev, list);
      if (!t.dead && !ev.minion) callerHit(s, t, ev, list);
      if (!ev.minion) veinHit(s, ev, list);
      if (!ev.minion) refrainHit(s, t, ev, list);
      if (!ev.minion) tempoHit(s, ev, list);
      if (!ev.minion) mawHit(s, t, ev, list);
    } else if (kind === "kill") {
      if (t === s.player || t.friendly) return;
      searKill(s, t, list);
      mawKill(s, t, list);
    }
  }
  function batch2Tick(s, list) {
    var p = s.player, m = mem(p), tm = now(s);
    if (m.b2later && m.b2later.length) {
      var due = m.b2later.filter(function (x) { return x.at <= tm + 1e-9; });
      m.b2later = m.b2later.filter(function (x) { return x.at > tm + 1e-9; });
      due.forEach(function (x) { try { x.fn(); } catch (e) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(e && e.stack || e); } });
    }
    tempoUpdate(s, list);
    mawTick(s, list);
    if (!findMech(list, "rw_vein_bank")) m.veinBank = 0;
  }
  /* ===================== end r376b Batch 2 ===================== */

  /* ======================= r376c Batch 2 remainder ======================= */
  var C3_MECHS = { rw_cinder_channel: 1, rw_hush_frost: 1, rw_sap_amber: 1, rw_graft_roots: 1, rw_keeper_lantern: 1 };
  function c3Active(list) {
    if (list.__c3 === undefined) {
      var yes = false;
      for (var i = 0; i < list.length; i++) if (list[i].n && C3_MECHS[list[i].n.mech]) { yes = true; break; }
      list.__c3 = yes;
    }
    return list.__c3;
  }
  function c3(s) {
    var m = mem(s.player);
    if (!m.c3 || m.c3.world !== s.world) m.c3 = { world: s.world, amber: 0, amberEnd: 0, roots: 0, rootsEnd: 0 };
    return m.c3;
  }
  function c3Alive(t) { return !!(t && !t.dead && t.hp > 0 && !t.friendly && !t.npc); }
  function c3EnemyHurt(s, ev) {
    var src = ev && ev.source;
    if (!src || typeof src !== "object" || src === s.player || src.friendly || src.minionId) return false;
    var grace = false;
    try { grace = !!(root.ABGrace && ABGrace.blockDamage && ABGrace.blockDamage()); } catch (e) {}
    return !grace;
  }
  function c3Visual(s, x, y, color, radius) {
    var c = c3(s), tm = now(s);
    /* Visual coalescing only; damage is never limited. */
    if (c.visualAt != null && tm - c.visualAt < 0.12 && tm >= c.visualAt) return;
    c.visualAt = tm;
    H().flash(s, x, y, color, radius);
  }
  function c3NearestList(s, t, radius) {
    var out = [];
    if (c3Alive(t)) out.push(t);
    var ms = (s.world && s.world.monsters) || [];
    for (var i = 0; i < ms.length; i++) {
      var q = ms[i];
      if (q !== t && c3Alive(q) && dist2(q, t) <= radius + (q.radius || 0.3)) out.push(q);
    }
    return out;
  }

  function c3Graft(ev) {
    var s = ev.state, p = s.player, list = allWorn(p);
    if (!c3Active(list) || !c3EnemyHurt(s, ev)) return;
    var w = findMech(list, "rw_graft_roots"); if (!w) return;
    var h = H(), c = c3(s), amt = ev.amount || 0;
    c.graftAbsorbed = 0; c.graftEvent = ev;
    if (!(amt > 0) || !(p.mana > 0)) return;
    var life = h.maxLife(s), mana = h.maxMana(s);
    var want = amt * Math.min(90, w.n.lessPct || 0) / 100;
    var costRate = w.n.focusPerLife > 0 ? (w.n.focusPerLife * mana / Math.max(1, life)) : 0;
    /* Only Focus above the floor can be spent, so skills keep a reserve. */
    var spendable = Math.max(0, p.mana - mana * (w.n.floorPct || 0) / 100);
    var absorbed = costRate > 0 ? Math.min(want, spendable / costRate) : want;
    if (!(absorbed > 0)) return;
    p.mana = Math.max(0, p.mana - absorbed * costRate);
    p.hp = Math.min(life, p.hp + absorbed * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)); /* r463 N-GlobalHealCut */
    /* Twin Roots twist: the absorbed damage is also stored and returns as life over dur seconds. */
    c.roots = Math.min(life * 0.3, (c.roots || 0) + absorbed);
    c.rootsEnd = now(s) + (w.n.dur || 2);
    c.graftAbsorbed = absorbed;
    c3Visual(s, p.x, p.y, w.d.flash || "#8ee65a", 1.2);
  }

  function c3Hurt(s, ev, list) {
    if (!c3EnemyHurt(s, ev) || !(ev.amount > 0)) return;
    var p = s.player, h = H(), c = c3(s), tm = now(s);
    var sap = findMech(list, "rw_sap_amber");
    if (sap && p.hp > 0) {
      var limit = h.maxLife(s) * (sap.n.maxPct || 0) / 100;
      c.amber = Math.max(c.amber, Math.min(limit, c.amber + ev.amount * (sap.n.pct || 0) / 100));
      c.amberEnd = tm + (sap.n.dur || 3);
    }
    var cap = findMech(list, "rw_graft_roots_cap");
    if (cap && findMech(list, "rw_graft_roots") && c.graftEvent === ev && c.graftAbsorbed > 0) {
      var absorbed = c.graftAbsorbed;
      c.graftAbsorbed = 0; c.graftEvent = null;
      var share = absorbed / h.maxLife(s) * 100;
      var pct = Math.min(cap.n.capPct * (cap.n._mul || 1), share * cap.n.pct);
      if (c3Alive(ev.source)) exact(s, ev.source, "poison", refHit(s) * pct / 100, cap.d.name);
      if (h.logCapFire) h.logCapFire(cap, "cap");
    }
  }

  function c3Hit(s, ev, list) {
    var t = ev.target, p = s.player, h = H();
    if (!t || t === p || t.friendly) return;
    if (ev.minion) { c3ServantHit(s, ev, list); return; }
    if (ev.source !== "player" || !(ev.amount > 0) || ev._dot) return;
    if (PROC[ev.kind] || ev.kind === "thorns") return;

    var ch = findMech(list, "rw_cinder_channel");
    if (ch) {
      var cc = findMech(list, "rw_cinder_channel_cap");
      var dx = t.x - p.x, dy = t.y - p.y, len = Math.hypot(dx, dy);
      if (len > 0.001) { dx /= len; dy /= len; }
      else { dx = Math.cos(p.facing || 0); dy = Math.sin(p.facing || 0); }
      var end = len + (ch.n.reach || 3), ms = (s.world && s.world.monsters) || [], line = [];
      for (var i = 0; i < ms.length; i++) {
        var q = ms[i]; if (q === t || !c3Alive(q)) continue;
        var qx = q.x - p.x, qy = q.y - p.y, along = qx * dx + qy * dy;
        if (along < 0 || along > end + (q.radius || 0.3)) continue;
        var off = Math.abs(qx * dy - qy * dx);
        if (off <= (ch.n.width || 0.7) + (q.radius || 0.3)) line.push({ q: q, along: along });
      }
      line.sort(function (a, b) { return a.along - b.along; });
      var count = (ch.n.targets || 2) + (cc ? (cc.n.extra || 0) : 0);
      var dmg = ev.amount * ch.n.pct / 100;
      if (c3Alive(t)) {
        exact(s, t, "light", dmg, ch.d.name);
        }
      for (var j = 0; j < line.length && j < count; j++) exact(s, line[j].q, "light", dmg * (ch.n.splashPct || 100) / 100, ch.d.name);
      if (cc) { h.shave(p, cc.n.cdCut || 0, cc.n); if (h.logCapFire) h.logCapFire(cc, "cap"); }
      c3Visual(s, t.x, t.y, ch.d.flash || "#ffe45c", 1.3);
    }

    var hu = findMech(list, "rw_hush_frost");
    if (hu) {
      if (c3Alive(t)) h.chill(t, hu.n.chill || 2);
      var hc = findMech(list, "rw_hush_frost_cap");
      var nearH = c3NearestList(s, t, hu.n.radius || 3), low = null;
      for (var hi = 0; hi < nearH.length; hi++) if (!low || nearH[hi].hp < low.hp) low = nearH[hi];
      if (low) {
        exact(s, low, "cold", ev.amount * hu.n.pct / 100, hu.d.name);
        h.chill(c3Alive(low) ? low : null, hu.n.chill || 2);
        c3Visual(s, low.x, low.y, hu.d.flash || "#76d4ff", 1.3);
      }
      if (hc) {
        var hs = c3NearestList(s, t, hc.n.radius || 3), high = null;
        for (var hj = 0; hj < hs.length; hj++) if (hs[hj] !== low && (!high || hs[hj].hp > high.hp)) high = hs[hj];
        if (!high && c3Alive(low)) high = low;
        if (high) exact(s, high, "cold", ev.amount * hc.n.pct / 100, hc.d.name);
        if (h.logCapFire) h.logCapFire(hc, "cap");
      }
    }

    var sc = findMech(list, "rw_sap_amber_cap");
    if (sc && findMech(list, "rw_sap_amber") && c3(s).amber > 0 && c3Alive(t)) {
      exact(s, t, "poison", ev.amount * sc.n.pct / 100, sc.d.name);
      if (h.logCapFire) h.logCapFire(sc, "cap");
    }

    var ke = findMech(list, "rw_keeper_lantern");
    if (ke && !ev.minion && c3Alive(t) && !c3HasServant(s)) {
      h.heal(s, ev.amount * (ke.n.healPct || 0) / 100);
    }
  }
  function c3HasServant(s) {
    var fr = (s.world && s.world.friends) || [];
    for (var f = 0; f < fr.length; f++) if (fr[f] && !fr[f].dead && !fr[f].hireling && fr[f].minionId) return true;
    return false;
  }
  function c3ServantHit(s, ev, list) {
    if (!ev.minion || !(ev.amount > 0) || ev._dot) return;
    var t = ev.target, p = s.player;
    if (!t || t === p || t.friendly || !(p.hp > 0)) return;
    var ke = findMech(list, "rw_keeper_lantern"); if (!ke) return;
    var kc = findMech(list, "rw_keeper_lantern_cap");
    var pct = (ke.n.pct || 0) + (kc ? (kc.n.pct || 0) : 0);
    H().heal(s, ev.amount * pct / 100);
  }

  function c3Event(kind, ev, s, list) {
    if (!ev || !c3Active(list)) return;
    if (kind === "hurt") c3Hurt(s, ev, list);
    else if (kind === "hit") c3Hit(s, ev, list);
    else if (kind === "kill") {
      var sap = findMech(list, "rw_sap_amber"), t = ev.target, p = s.player;
      if (sap && sap.n.healPct > 0 && t && t !== p && !t.friendly && p.hp > 0) {
        var c = c3(s), life = H().maxLife(s);
        c.amber = Math.max(c.amber, Math.min(life * sap.n.maxPct / 100, c.amber + life * sap.n.healPct / 100));
        c.amberEnd = now(s) + (sap.n.dur || 2);
      }
      var kl = findMech(list, "rw_keeper_lantern_cap");
      if (kl && findMech(list, "rw_keeper_lantern") && ev.minion && t && t !== p && !t.friendly && p.hp > 0) {
        H().heal(s, H().maxLife(s) * (kl.n.healPct || 0) / 100);
      }
    }
  }
  function c3Tick(s, dt) {
    var p = s.player, m = mem(p);
    if (!m.c3) {
      /* Most heroes wear none of these items; only initialize state on demand. */
      return;
    }
    var c = m.c3, list = allWorn(p), h = H();
    if (c.world !== s.world || !(p.hp > 0) || s.mode === "dead" ||
        (s.world && s.world.kind === "town" && s.world.id !== "test_grounds") || !c3Active(list)) {
      m.c3 = null; return;
    }
    if (c.roots > 0 && dt > 0 && p.hp > 0) {
      if (!findMech(list, "rw_graft_roots")) c.roots = 0;
      else {
        var rl = c.rootsEnd - (now(s) - dt);
        var ra = rl <= dt ? c.roots : c.roots * Math.min(1, dt / rl);
        ra = Math.min(c.roots, Math.max(0, ra));
        c.roots -= ra; if (c.roots < 0.001) c.roots = 0;
        if (ra > 0) h.heal(s, ra);
      }
    }
    if (!findMech(list, "rw_sap_amber")) { c.amber = 0; return; }
    if (!(c.amber > 0) || !(dt > 0)) return;
    var tm = now(s), left = c.amberEnd - (tm - dt);
    var amount = left <= dt ? c.amber : c.amber * Math.min(1, dt / left);
    amount = Math.min(c.amber, Math.max(0, amount));
    c.amber -= amount;
    if (c.amber < 0.001) c.amber = 0;
    if (amount > 0) h.heal(s, amount);
  }
  /* ===================== end r376c ===================== */


  /* ======================= r376d Batch 2 end + Batch 3 start ======================= */
  var C4_MECHS = { rw_wayfarer_road: 1, rw_marsh_lantern: 1, rw_bronze_clapper: 1, rw_bell_answer: 1, rw_hearth_stone: 1 };
  function c4Active(list) {
    if (list.__c4 === undefined) {
      var yes = false;
      for (var i = 0; i < list.length; i++) if (list[i].n && C4_MECHS[list[i].n.mech]) { yes = true; break; }
      list.__c4 = yes;
    }
    return list.__c4;
  }
  function c4(s) {
    var m = mem(s.player);
    if (!m.c4 || m.c4.world !== s.world) m.c4 = { world: s.world, road: 0, roadBuff: null, lantern: 0, lanternFlow: 0, lanternEnd: 0, charge: 0, chargeRef: 0, hearths: [] };
    return m.c4;
  }
  function c4Direct(s, ev) {
    var t = ev.target;
    return !!(t && t !== s.player && !t.friendly && !ev.minion && ev.source === "player" && ev.amount > 0 && !ev._dot && !PROC[ev.kind] && ev.kind !== "thorns");
  }
  function c4Skill(ev) { return !!(ev && (ev.skill || ev.kind === "spell")); }

  /* Wayfarer's Loop: Open Road. Distance walked builds the road; standing still lets it fade. */
  function c4RoadTick(s, list, dt) {
    var p = s.player, c = c4(s), h = H(), w = findMech(list, "rw_wayfarer_road");
    if (!w) { if (c.roadBuff) { removeBuff(s, "dx-b-wayfarer"); c.roadBuff = null; } c.road = 0; c.roadX = null; return; }
    var x = p.x || 0, y = p.y || 0, maxTiles = w.n.maxTiles || 8;
    var capRoad = findMech(list, "rw_wayfarer_road_cap");
    if (c.roadX != null) {
      var d = Math.hypot(x - c.roadX, y - c.roadY);
      if (d >= 4) d = 0;
      if (p.moving && d > 0.005) {
        c.road = Math.min(maxTiles, c.road + d * (capRoad ? (capRoad.n.buildMul || 2) : 1));
        c.roadStill = 0;
      } else if (!p.moving && dt > 0) {
        var hold = capRoad ? (capRoad.n.holdSec || 2) : (w.n.holdSec || 1);
        var fade = capRoad ? (capRoad.n.fadeSec || 4) : (w.n.fadeSec || 3);
        var before = c.roadStill || 0;
        c.roadStill = before + dt;
        var fadeDt = Math.max(0, c.roadStill - Math.max(before, hold));
        if (fadeDt > 0) c.road = Math.max(0, c.road - maxTiles * fadeDt / fade);
      }
    }
    c.roadX = x; c.roadY = y;
    var frac = c.road / (w.n.maxTiles || 8);
    var mv = Math.round(frac * (w.n.move || 0) * 2) / 2;
    if (mv >= 0.5) {
      var key = mv;
      var b = (p.buffs || []).find(function (q) { return q && q.id === "dx-b-wayfarer"; });
      if (!b || c.roadBuff !== key) {
        var f = mv / Math.max(0.01, w.n.move || 1);
        h.buff(s, "dx-b-wayfarer", w.d.name || "Open Road", 9999, { frw: mv, ias: Math.round((w.n.ias || 0) * f * 10) / 10, fcr: Math.round((w.n.fcr || 0) * f * 10) / 10 });
        c.roadBuff = key;
      } else b.remaining = 9999;
    } else if (c.roadBuff) { removeBuff(s, "dx-b-wayfarer"); c.roadBuff = null; }
  }

  /* Marsh Lantern Ring: Lantern Reserve. */
  function c4Spent(s, spent) {
    if (!s || !s.player || !(spent > 0)) return;
    var p = s.player, list = allWorn(p); if (!c4Active(list)) return;
    var h = H(), mana = h.maxMana(s); if (!(mana > 0)) return;
    var c = c4(s);
    var ml = findMech(list, "rw_marsh_lantern");
    if (ml) {
      var before = ((p.mana || 0) + spent) / mana * 100;
      if (before > (ml.n.above || 70)) {
        c.lantern = Math.min(mana * (ml.n.maxPct || 25) / 100, c.lantern + spent * (ml.n.pct || 30) / 100);
        if (c.lanternFlow > 0) c.lanternFlow = c.lantern;
      }
      if ((p.mana || 0) / mana * 100 <= (ml.n.below || 40) && c.lantern > 0 && !(c.lanternFlow > 0)) {
        c.lanternFlow = c.lantern; c.lanternEnd = now(s) + (ml.n.dur || 2);
        c3Visual(s, p.x, p.y, ml.d.flash || "#9fe8c8", 1.4);
      }
    }
    var bh = findMech(list, "rw_bronze_clapper");
    if (bh && (p.mana || 0) / mana * 100 < (bh.n.below || 40)) {
      var back = spent * (bh.n.pct || 30) / 100;
      var got = h.mana(s, back);
      var cap = findMech(list, "rw_bronze_clapper_cap");
      if (cap && back > 0 && p.hp > 0) {
        h.heal(s, h.maxLife(s) * (back / mana) * (cap.n.pct || 100) / 100);
        if (h.logCapFire) h.logCapFire(cap, "cap");
      }
      if (got > 0) c3Visual(s, p.x, p.y, bh.d.flash || "#e8cfa0", 1.1);
    }
  }

  function c4Event(kind, ev, s, list) {
    if (!ev || !c4Active(list)) return;
    var p = s.player, h = H(), c = c4(s), t = ev.target;
    if (kind === "hit") {
      if (!c4Direct(s, ev)) return;
      var mlan = findMech(list, "rw_marsh_lantern");
      if (mlan && mlan.n.pct2 > 0) {
        var maxM = h.maxMana(s);
        if (maxM > 0 && (p.mana || 0) / maxM * 100 > (mlan.n.above || 70)) {
          c.lantern = Math.min(maxM * (mlan.n.maxPct || 35) / 100, c.lantern + maxM * mlan.n.pct2 / 100);
          if (c.lanternFlow > 0) c.lanternFlow = c.lantern;
        }
      }
      var bell = findMech(list, "rw_bell_answer");
      if (bell) {
        var skillHit = c4Skill(ev);
        if (skillHit) {
          if (c.charge > 0) {
            var bc = findMech(list, "rw_bell_answer_cap");
            var total = c.charge * (1 + (bc ? (bc.n.pct || 0) : 0) / 100);
            c.charge = 0;
            var foes = c3NearestList(s, t, bell.n.radius || 2.6);
            var mainFoe = foes.length ? foes[0] : null;
            for (var i = 0; i < foes.length; i++) exact(s, foes[i], "light", foes[i] === mainFoe ? total : total * (bell.n.splash != null ? bell.n.splash : 50) / 100, bell.d.name);
            if (bc) { h.mana(s, h.maxMana(s) * (bc.n.manaPct || 0) / 100); if (h.logCapFire) h.logCapFire(bc, "cap"); }
            c3Visual(s, t.x, t.y, bell.d.flash || "#ffe268", bell.n.radius || 2.6);
          }
        }
        if (!skillHit || bell.n.skillCharge) {
          var cap = (c.chargeRef || ev.amount) * (bell.n.maxHitPct || 60) / 100;
          c.chargeRef = Math.max(c.chargeRef || 0, ev.amount);
          c.charge = Math.min(Math.max(cap, c.charge), c.charge + ev.amount * (bell.n.pct || 14) / 100);
        }
      }
    } else if (kind === "kill") {
      if (!t || t === p || t.friendly) return;
      var wf = findMech(list, "rw_wayfarer_road");
      if (wf && p.hp > 0 && c.road > 0 && (p.buffs || []).some(function (b) { return b && b.id === "dx-b-wayfarer" && b.remaining > 0; })) {
        h.heal(s, h.maxLife(s) * (wf.n.healPct || 0) / 100);
      }
      var hs = findMech(list, "rw_hearth_stone");
      if (hs) {
        c.hearths.push({ x: t.x, y: t.y, end: now(s) + (hs.n.dur || 6) });
        if (c.hearths.length > 6) c.hearths.shift();
        h.flash(s, t.x, t.y, hs.d.flash || "#8edfff", hs.n.radius || 2.4);
      }
    }
  }

  function c4Tick(s, dt) {
    var p = s.player, m = mem(p);
    var list = allWorn(p);
    if (!m.c4 && !c4Active(list)) return;
    var c = c4(s), h = H();
    if (c.world !== s.world || !(p.hp > 0) || s.mode === "dead" ||
        (s.world && s.world.kind === "town" && s.world.id !== "test_grounds") || !c4Active(list)) {
      if (c.roadBuff) removeBuff(s, "dx-b-wayfarer");
      m.c4 = null; return;
    }
    c4RoadTick(s, list, dt);
    var ml = findMech(list, "rw_marsh_lantern");
    if (!ml) { c.lantern = 0; c.lanternFlow = 0; }
    else if (c.lanternFlow > 0 && dt > 0) {
      var left = c.lanternEnd - (now(s) - dt);
      var amt = left <= dt ? c.lanternFlow : c.lanternFlow * Math.min(1, dt / left);
      amt = Math.min(c.lanternFlow, Math.max(0, amt));
      c.lanternFlow -= amt; c.lantern -= amt;
      if (c.lanternFlow < 0.001) { c.lanternFlow = 0; c.lantern = Math.max(0, c.lantern); }
      if (amt > 0) h.mana(s, amt);
    }
    var hs = findMech(list, "rw_hearth_stone");
    if (!hs) { c.hearths = []; return; }
    if (!c.hearths.length || !(dt > 0)) return;
    var tm = now(s), hc = findMech(list, "rw_hearth_stone_cap");
    c.hearths = c.hearths.filter(function (q) { return q.end > tm; });
    var rad = (hs.n.radius || 2.4) + (hc ? (hc.n.radiusAdd || 0) : 0), inside = false;
    for (var i = 0; i < c.hearths.length; i++) if (Math.hypot(p.x - c.hearths[i].x, p.y - c.hearths[i].y) <= rad) { inside = true; break; }
    if (!inside) return;
    var mul = 1 + (hc ? (hc.n.pct || 0) : 0) / 100;
    h.heal(s, h.maxLife(s) * (hs.n.healPct || 0) / 100 * dt * mul);
    h.mana(s, h.maxMana(s) * (hs.n.manaPct || 0) / 100 * dt * mul);
    if (hc && hc.n.chill) {
      var ms = (s.world && s.world.monsters) || [];
      for (var j = 0; j < ms.length; j++) {
        var q = ms[j]; if (!c3Alive(q)) continue;
        for (var k = 0; k < c.hearths.length; k++) if (Math.hypot(q.x - c.hearths[k].x, q.y - c.hearths[k].y) <= rad + (q.radius || 0.3)) { h.chill(q, hc.n.chill); break; }
      }
    }
  }
  function c4MarshGuard(ev) {
    var s = ev && ev.state; if (!s || !s.player || !(ev.amount > 0)) return;
    var p = s.player, m = mem(p); if (!m.c4) return;
    var list = allWorn(p), cap = findMech(list, "rw_marsh_lantern_cap");
    var src = ev.source && typeof ev.source === "object" ? ev.source : ev.sourceRef;
    var enemy = !!(src && typeof src === "object" && src !== p && !src.friendly && !src.minionId);
    if (!cap || !findMech(list, "rw_marsh_lantern") || !(m.c4.lantern > 0) || !enemy) return;
    var h = H();
    p.hp = Math.min(h.maxLife(s), p.hp + ev.amount * Math.min(60, cap.n.pct || 0) / 100 * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)); /* r463 N-GlobalHealCut */
    if (h.logCapFire) h.logCapFire(cap, "cap");
  }
  /* ===================== end r376d ===================== */

  /* ---------- 8. fillText token extension ---------- */
  function fillTokens(o, n, s) {
    var h = H(); if (!h) return;
    if (n.capAdd != null) o.capAddAmt = Math.round(h.maxLife(s) * n.capAdd / 100);
    if (n.maxPct != null) o.maxAmt = Math.round(h.maxLife(s) * n.maxPct / 100);
    if (n.manaPct != null) o.manaAmt = Math.round(h.maxMana(s) * n.manaPct / 100);
    /* r376b tuning: offense-scaled caps print as a real number. */
    if (n.openPct != null) o.openAmt = Math.round(refHit(s) * n.openPct / 100);
    if (n.capHits != null) o.maxAmt = Math.round(refHit(s) * n.capHits);
    if (n.maxHitPct != null) o.maxDamage = Math.round(refHit(s) * n.maxHitPct / 100);
    if (n.maxPct != null && n.mech === "rw_marsh_lantern") o.maxManaAmt = Math.round(h.maxMana(s) * n.maxPct / 100);
    if (n.mech === "rw_bronze_clapper_cap") {
      o.manaAmt = r1c(h.maxMana(s) * 0.1);
      o.bronzeLifePct = r1c((n.pct || 0) * 0.1);
      o.healAmt = r1c(h.maxLife(s) * 0.1 * (n.pct || 0) / 100);
    }
    if (n.mech === "rw_marsh_lantern") o.hitManaAmt = r1c(h.maxMana(s) * (n.pct2 || 0) / 100);
    if (n.mech === "rw_bell_answer") o.nearDamage = Math.round(refHit(s) * (n.pct || 0) / 100 * (n.splash || 50) / 100);
    if (n.mech === "rw_graft_roots") {
      o.graftLife = r1c(h.maxLife(s) / 100);
      o.graftFocus = r1c(h.maxMana(s) * n.focusPerLife / 100);
    }
    if (n.mech === "rw_graft_roots_cap") {
      o.graftCapPct = r1c(n.capPct * (n._mul || 1));
      o.graftMax = Math.round(refHit(s) * n.capPct * (n._mul || 1) / 100);
    }
  }

  function r1c(v) { return Math.round(v * 10) / 10; }
  /* ---------- 9. Flask wrapper ---------- */
  var flaskDone = false, drinkDepth = 0;
  function wrapFlasks() {
    var F = root.ABFlasks; if (!F || flaskDone) return;
    ["use", "applyDrink"].forEach(function (fn) {
      var orig = F[fn]; if (typeof orig !== "function") return;
      F[fn] = function (player) {
        var s0 = S(), pl0 = (player && player.buffs !== undefined) ? player : (s0 && s0.player);
        var beforeHp = pl0 ? pl0.hp : 0;
        var r;
        drinkDepth++;
        try { r = orig.apply(this, arguments); }
        finally { drinkDepth--; }
        try {
          if (drinkDepth === 0 && r && r.ok) {
            var s = S(), pl = pl0 || (s && s.player);
            if (s && pl) onFlask(s, pl, r, beforeHp);
          }
        } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
        return r;
      };
    });
    flaskDone = true;
  }

  function install() { bindBlock(); wrapFlasks(); }
  install();
  if (root.document) {
    document.addEventListener("DOMContentLoaded", install);
    var tries = 0, iv = setInterval(function () { install(); if ((bindBlock._done && flaskDone) || ++tries > 40) clearInterval(iv); }, 250);
  }

  root.ABRework = {
    canDrinkAtFullLife: canDrinkAtFullLife,
    onOverheal: onOverheal,
    onRegen: onRegen,
    beginAction: beginAction,
    endAction: endAction,
    runAction: runAction,
    currentAction: currentAction,
    tagPacket: tagPacket,
    freeCast: freeCast,
    payCast: payCast,
    onFocusSpent: onFocusSpent,
    onDodge: onDodge,
    onDot: onDot,
    secondary: secondary,
    barrierBreak: barrierBreak,
    afterPlayerHit: afterPlayerHit,
    install: install,
    stats: stats,
    outgoing: outgoing,
    preDamage: preDamage,
    onHurtReduce: onHurtReduce,
    onEvent: onEvent,
    onFlask: onFlask,
    tick: tick,
    fillTokens: fillTokens,
    moveWhileDevour: moveWhileDevour,
    MOVE_WHILE_DEVOUR: MOVE_WHILE_DEVOUR
  };
})(typeof window !== "undefined" ? window : globalThis);
