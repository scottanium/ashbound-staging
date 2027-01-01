/* r389 (Scott t2375u / t2382u / t2383u / t2384u): dedicated regular Mythical uniques for the per-class reward pool.
   Data: data/uniques-r389.json (rewardClasses on each def) and data/distinct-effects.json (dx_<id> text, capstones, Awaken ladders).
   - Saltwake Targe (Salt Reaver, Dexterity shield): Brine Catch. Blocking a hit, or taking a hit from an elite or boss, stores a Catch
     (max 3); your next hit spends them, +45% damage per Catch (true multiplier). Ashen: up to 4, +55%, splashes 40% of the
     bonus within 2.4 tiles. Capstone: spending 2+ grants an 8% max life ward 3 s. Ashen capstone: 10% ward 4 s and stores 1 Catch.
   - Gallbriar Dirk (Briar Stalker, dagger): Gall Burden. Hits add 1 poison stack; hits on a poisoned foe deal 1.6% of the hit as physical
     damage per stack on it, up to 38% (works on a lone boss); a poisoned foe's death bursts 60% weapon hit physical within 2.2 tiles.
     Ashen: 2 stacks, 2.1% up to 50%, 80%, 2.6 tiles, burst adds 2 stacks. Capstone: poisoned death gives +12% attack speed 4 s and strikes
     the nearest foe within 5 tiles for 80% weapon hit physical. Ashen capstone: 16%, 6 tiles, 110%, and passes up to 10 of the dead foe's stacks on.
   - Reedglass Lens (Reed Caller): Servant's Mark. Servant hits mark a foe for 4 s; your hits on marked foes +30% (true multiplier).
     Ashen +36%, 5 s, servants +15% on foes you hit recently. Capstone: marked hits restore 2% max Focus, once per cast or attack. Ashen capstone: 2.5%, and
     servants +15% on marked foes.
   - Lowbell Staff (Bell Chanter): Answering Note. A skill hit hangs a note for 4 s; a different skill on that foe rings it for 60% of the
     hit as lightning. Ashen 75%, splash 30%. Capstone: a rung note echoes 1 s later for 50% of the ring. Ashen capstone: 70%, echo
     also hits foes within 2.2 tiles.
   - Cinderwake Maul (Cinder Warden): Buried Heat. Hits bury heat for 5 s; when that foe strikes you it bursts for 80% of your weapon hit
     as fire. Ashen 100%, bursts onto foes within 2.4 tiles for 40%. Capstone: a burst makes that foe take +20% damage from you for 4 s.
     Ashen capstone: +25% for 5 s, also foes within 2.4 tiles.
   Effect numbers follow the same item-level scaling the card prints (ABDistinct.scaled). No internal cooldowns, no attack-speed penalties. */
(function (root) {
  "use strict";
  var PROC = { effect: 1, thorns: 1, dot: 1, lava: 1, explode: 1 };
  var DMG = ["phys", "fire", "cold", "light", "poison", "holy", "magic"];
  var BASE = { saltwake_targe: 1, gallbriar_dirk: 1, reedglass_lens: 1, lowbell_staff: 1, cinderwake_maul: 1 };
  var stats = { err: 0 }, bound = false, delayed = [], poisonTickWrapped = false;
  /* Each cast keeps its own identity through projectiles, chains, delayed strikes and pools.
     Limits belong to one cast; every new cast can trigger again. No internal cooldowns. */
  var castSeq = 0, casts = new Map(), activeCast = 0, latestCast = {};
  function pruneCasts() {
    while (casts.size > 256) casts.delete(casts.keys().next().value);
  }
  function within(id, fn) {
    var prev = activeCast; activeCast = id || 0;
    try { return fn(); } finally { activeCast = prev; }
  }
  function currentCast(skill) {
    var c = casts.get(activeCast);
    return c && (!skill || c.skill === skill) ? activeCast : 0;
  }
  function cast(e, def, fn) {
    if (!e || !def) return fn();
    var id = ++castSeq;
    casts.set(id, { skill: def.id, rung: new WeakSet(), focus: false });
    latestCast[def.id] = id;
    pruneCasts();
    var before = new Set(e.projectiles || []);
    try { return within(id, fn); }
    finally {
      (e.projectiles || []).forEach(function (q) {
        if (q && q.owner === "player" && !before.has(q) && !q._r389Cast) {
          var sk = q.damage && q.damage.skill;
          q._r389Cast = !sk || sk === def.id ? id : (latestCast[sk] || 0);
        }
      });
    }
  }
  function castFor(a) {
    if (a._r389Cast && casts.has(a._r389Cast)) return a._r389Cast;
    var sk = a.skill || (root.ABTree && ABTree.curSkill) || null;
    var c = casts.get(activeCast);
    if (c) {
      if (!sk || c.skill === sk) return activeCast;
      /* derived chain hits inherit the cast that produced them */
      if (a.tag === "arc" || a._derived) return activeCast;
    }
    if (sk && latestCast[sk] && casts.has(latestCast[sk])) return latestCast[sk];
    return 0;
  }
  function gallBonus(gb, st) {
    if (!(st > 0)) return 0;
    var v = (gb.n.pct || 0) * st;
    return gb.n.maxPct > 0 ? Math.min(v, gb.n.maxPct) : v;
  }
  function D() { return root.ASHBOUND_DATA || {}; }
  function S() { return root.ASHBOUND && root.ASHBOUND.state; }
  function now(s) { return (s && s.time) || 0; }
  function baseId(id) { if (!id) return null; if (BASE[id]) return id; if (id.indexOf("ashen_") === 0 && BASE[id.slice(6)]) return id.slice(6); return null; }
  function eff(id) { var E = (D().distinctEffects || {}).effects || {}; return E[id] || null; }
  function cap(id) { var C = (D().distinctEffects || {}).capstones || {}; return C[id] || null; }
  function scaled(n, it) { try { if (n && root.ABDistinct && ABDistinct.scaled) return ABDistinct.scaled(n, it); } catch (e) {} return n; }
  function isMyth(it) { if (!it) return false; if (it.tier === "mythical") return true; try { return !!(root.ABCraft && ABCraft.displayId && ABCraft.displayId(it) === "mythical"); } catch (e) { return false; } }
  /* worn r389 items: base id -> { id, ashen, n, cap } (n and cap scaled like the card) */
  function worn(p) {
    var out = {}, eq = (p && p.equipment) || {};
    for (var k in eq) {
      var it = eq[k]; if (!it || !it.uniqueId || it.identified === false) continue;
      var b = baseId(it.uniqueId); if (!b || out[b]) continue;
      if (root.ABWear && ABWear.active && !ABWear.active(it)) continue;
      var n = eff(it.uniqueId); if (!n) continue;
      var c = isMyth(it) ? cap(it.uniqueId) : null;
      out[b] = { id: it.uniqueId, ashen: it.uniqueId !== b, n: scaled(n, it), cap: c ? scaled(c, it) : null };
    }
    return out;
  }
  function any(w) { for (var k in w) return true; return false; }
  function sheet(s) { return (s && s.sheet) || {}; }
  function weaponHit(s) {
    var sh = sheet(s), w = 0;
    ["phys", "fire", "cold", "light", "poison"].forEach(function (k) { w += ((+sh[k + "Min"] || 0) + (+sh[k + "Max"] || 0)) / 2; });
    return Math.max(1, w);
  }
  function procMul(s) { return root.ABTree && ABTree.procMul && s && s.player ? ABTree.procMul(s) : 1; }
  function maxLife(s) { var sh = sheet(s); return Math.max(1, sh.life || (s.player && s.player.maxHp) || 100); }
  function maxMana(s) { return Math.max(0, sheet(s).mana || 0); }
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
  function foes(s) { return ((s.world && s.world.monsters) || []).filter(function (m) { return m && !m.dead && !m.friendly; }); }
  function near(s, at, r, skip) { return foes(s).filter(function (m) { return m !== skip && dist(m, at) <= r + (m.radius || 0.3); }); }
  function nearest(s, at, r, skip) { var best = null, bd = 1e9; near(s, at, r, skip).forEach(function (m) { var d = dist(m, at); if (d < bd) { bd = d; best = m; } }); return best; }
  function isElite(t) { return !!(t && (t.rank === "elite" || t.rank === "champion" || t.elite || t.boss || t.rank === "boss")); }
  function poisonStacks(t) { try { if (root.ABPoison && ABPoison.stacks) return ABPoison.stacks(t) || 0; } catch (e) {} return (t && t.poison && t.poison.stacks) || 0; }
  function poisoned(t) { return poisonStacks(t) > 0 || !!(t && t.poison && t.poison.t > 0); }
  function addPoison(s, t, n) { if (!root.ABPoison || !ABPoison.add || !t || t.dead) return; for (var i = 0; i < (n || 1); i++) ABPoison.add(s, t, { source: "player", skill: "r389" }); }
  function addHitPoison(s, t, n) {
    n = n || 1;
    var whole = Math.floor(n + 1e-9), frac = n - whole;
    if (frac > 1e-9) {
      var acc = (s.player._r389GallFrac || 0) + frac;
      if (acc >= 1 - 1e-9) { whole += 1; acc -= 1; }
      s.player._r389GallFrac = Math.max(0, acc);
    }
    if (whole > 0) addPoison(s, t, whole);
  }
  function deal(s, t, el, amt, scalePoison) {
    if (!t || t.dead || !(amt > 0) || !root.ABEffects || !ABEffects.applyHit) return;
    var pk = { kind: "effect", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: "r389" };
    /* match the card: non-fire elements are divided by their % so the dealt amount equals the printed amount (as js/ab-distinct.js deal) */
    var sh = sheet(s), em = el === "cold" ? (sh.coldMult || 0) : (el === "light" ? (sh.lightMult || 0) : (el === "poison" ? (sh.poisonMult || 0) : 0));
    if (el === "poison") {
      pk._directPoison = true;
      if (scalePoison) amt *= 1 + Math.max(0, em);
    }
    var raw = em > 0 ? amt / (1 + em) : amt, pm = procMul(s);
    pk[el] = pm > 0 ? raw / pm : raw; /* procs are multiplied by procMul, so divide it out: dealt = printed */
    ABEffects.applyHit(s, t, pk);
  }
  function ward(s, id, name, pct, dur) {
    var p = s.player; if (!p || !(pct > 0)) return;
    p.buffs = p.buffs || [];
    var amt = maxLife(s) * pct / 100;
    var b = p.buffs.find(function (x) { return x.id === id; });
    if (!b) { b = { id: id, name: name, remaining: dur, mods: {}, absorb: 0, absorbMax: amt }; p.buffs.push(b); }
    b.absorb = Math.max(b.absorb || 0, amt); b.absorbMax = Math.max(b.absorbMax || 0, amt); b.remaining = dur;
  }
  function giveMana(s, pct) {
    var p = s.player; if (!p || !(pct > 0)) return;
    var amt = maxMana(s) * pct / 100;
    if (root.ABGen && ABGen.give) amt = ABGen.give(s, amt, "effect");
    p.mana = Math.min(maxMana(s) || p.mana || 0, (p.mana || 0) + amt);
  }
  function buffIas(s, id, name, ias, dur) {
    var p = s.player; if (!p || !(ias > 0)) return;
    p.buffs = (p.buffs || []).filter(function (b) { return b.id !== id; });
    p.buffs.push({ id: id, name: name, remaining: dur, mods: { ias: ias } });
    if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc();
  }
  /* true multiplier on this hit (not added into the Enhanced Damage pool, so the printed % is the real gain) */
  function trueMul(a, k) { if (!(k > 0) || k === 1) return; for (var i = 0; i < DMG.length; i++) if (typeof a[DMG[i]] === "number") a[DMG[i]] *= k; }

  function gbPercent(gb, t) { return gb ? gallBonus(gb, poisonStacks(t)) : 0; }
  /* ---------- outgoing: Brine Catch spend, Servant's Mark, Gall Burden, Woken Heat ---------- */
  function wrapPre() {
    var T = root.ABTree;
    if (!T || typeof T.preDamage !== "function" || T.__r389) return false;
    var orig = T.preDamage;
    T.preDamage = function (e, target, a) {
      var r = orig.apply(this, arguments);
      try {
        if (!e || !e.player || !target || target === e.player || target.friendly || !a || a.source !== "player" || PROC[a.kind]) return r;
        var w = worn(e.player); if (!any(w)) return r;
        var p = e.player, tm = now(e), mul = 1, addPoisonPct = 0;
        if (!a.minion && (w.gallbriar_dirk || w.reedglass_lens || w.lowbell_staff)) {
          var ci = castFor(a);
          if (ci) a._r389Cast = ci;
          a._r389Info = { cast: ci, gall: gbPercent(w.gallbriar_dirk, target) };
        } else delete a._r389Info;
        if (a.minion) {
          var rl = w.reedglass_lens;
          if (rl && rl.ashen && target._r389HeroHitUntil > tm) mul *= 1 + (rl.n.servantPct || 15) / 100;
          if (rl && rl.cap && rl.cap.servantPct && target._r389MarkUntil > tm) mul *= 1 + rl.cap.servantPct / 100;
        } else {
          var sw = w.saltwake_targe;
          if (sw && p._r389Catch > 0) {
            var c = p._r389Catch; p._r389Catch = 0;
            var bonus = (sw.n.pct || 45) / 100 * c;
            mul *= 1 + bonus;
            p._r389CatchSpent = { bonus: bonus, splash: sw.ashen ? (sw.n.splash || 40) : 0, radius: sw.n.radius || 2.4, cap: sw.cap, count: c, max: sw.n.max || 3 };
          }
          var rg = w.reedglass_lens;
          if (rg && target._r389MarkUntil > tm) mul *= 1 + (rg.n.pct || 30) / 100;
          var gb = w.gallbriar_dirk;
          if (gb) { var st = poisonStacks(target); if (st > 0) addPoisonPct = gallBonus(gb, st); }
          var cw = w.cinderwake_maul;
          if (cw && target._r389WokeUntil > tm) mul *= 1 + (target._r389WokePct || 20) / 100;
        }
        if (mul !== 1) trueMul(a, mul);
        if (addPoisonPct > 0) {
          var tot = 0; for (var i = 0; i < DMG.length; i++) tot += +a[DMG[i]] || 0;
          a._r389Gall = tot * addPoisonPct / 100;
        }
      } catch (err) { stats.err++; }
      return r;
    };
    T.__r389 = true;
    return true;
  }

  /* ---------- block: store a Brine Catch ---------- */
  function onBlock(ev) {
    var s = ev && ev.state; if (!s || !s.player) return;
    var w = worn(s.player).saltwake_targe; if (!w) return;
    s.player._r389Catch = Math.min(w.n.max || 3, (s.player._r389Catch || 0) + 1);
  }

  /* ---------- hits ---------- */
  function onHit(ev) {
    var s = ev && ev.state; if (!s || !s.player || ev.source !== "player" || PROC[ev.kind]) return;
    var t = ev.target, amt = ev.amount || 0;
    if (!t || t.friendly || !(amt > 0)) return;
    var p = s.player, w = worn(p); if (!any(w)) return;
    var tm = now(s);
    if (ev.minion) {
      var rg = w.reedglass_lens;
      if (rg) t._r389MarkUntil = tm + (rg.n.dur || 4);
      return;
    }
    /* Saltwake: splash of the spent Catch, capstone ward */
    var spent = p._r389CatchSpent;
    if (spent) {
      p._r389CatchSpent = null;
      if (spent.splash > 0) {
        var add = amt * (spent.bonus / (1 + spent.bonus)) * spent.splash / 100;
        near(s, t, spent.radius, t).forEach(function (m) { deal(s, m, "phys", add); });
      }
      if (spent.cap && spent.count >= (spent.cap.max || 2)) {
        ward(s, "r389_saltwake", "Saltwake Riposte", spent.cap.wardPct || 8, spent.cap.dur || 3);
        if (spent.cap.refund) p._r389Catch = Math.min(spent.max || 4, (p._r389Catch || 0) + spent.cap.refund);
      }
    }
    /* Gallbriar: add stacks, bonus poison per stack */
    var gb = w.gallbriar_dirk;
    if (gb && !t._r389GallProc) {
      var gp = ev.r389 ? ev.r389.gall : gallBonus(gb, poisonStacks(t));
      var gall = amt * gp / 100;
      if (gall > 0 && !t.dead) { t._r389GallProc = true; try { deal(s, t, "poison", gall); } finally { t._r389GallProc = false; } }
      addHitPoison(s, t, gb.n.stacks || 1);
    }
    /* Reedglass: hero hit marks for Ashen servant bonus; capstone Focus */
    var rl = w.reedglass_lens;
    if (rl) {
      t._r389HeroHitUntil = tm + (rl.n.dur || 4);
      if (rl.cap && t._r389MarkUntil > tm) {
        var fc = ev.r389 && casts.get(ev.r389.cast);
        var basicKey = tm + ":" + (ev.skill || "basic");
        var restored = fc ? fc.focus : p._r389BasicFocus === basicKey;
        if (!restored) {
          if (fc) fc.focus = true; else p._r389BasicFocus = basicKey;
          giveMana(s, rl.cap.manaPct || 2);
        }
      }
    }
    /* Lowbell: Answering Note */
    var lb = w.lowbell_staff;
    if (lb && ev.skill && !t._r389NoteProc) {
      var note = t._r389Note;
      var lc = ev.r389 && casts.get(ev.r389.cast);
      if (note && note.until > tm && note.skill !== ev.skill && lc && lc.rung.has(t)) {
        /* This cast already rang this foe's note; leave the current note for the next cast. */
      } else if (note && note.until > tm && note.skill !== ev.skill) {
        if (lc) lc.rung.add(t);
        t._r389Note = null;
        var ring = amt * (lb.n.pct || 60) / 100;
        t._r389NoteProc = true;
        try {
          deal(s, t, "light", ring);
          if (lb.ashen) { var sp = amt * (lb.n.splash || 30) / 100; near(s, t, lb.n.radius || 2.2, t).forEach(function (m) { deal(s, m, "light", sp); }); }
        } finally { t._r389NoteProc = false; }
        if (lb.cap) delayed.push({ at: tm + (lb.cap.delay || 1), t: t, amt: ring * (lb.cap.pct || 50) / 100, radius: lb.cap.radius || 0, s: s });
      } else {
        t._r389Note = { skill: ev.skill, until: tm + (lb.n.dur || 4) };
      }
    }
    /* Cinderwake: bury heat */
    var km = w.cinderwake_maul;
    if (km) t._r389HeatUntil = tm + (km.n.dur || 5);
  }

  /* ---------- hero hurt: Buried Heat bursts; elite/boss hits store a Brine Catch ---------- */
  function onHurt(ev) {
    var s = ev && ev.state; if (!s || !s.player || !(ev.amount > 0) || PROC[ev.kind]) return;
    var src = ev.source; if (!src || src === s.player || src.friendly) return;
    var w = worn(s.player), tm = now(s);
    var sw = w.saltwake_targe;
    if (sw && !ev.blocked && isElite(src)) s.player._r389Catch = Math.min(sw.n.max || 3, (s.player._r389Catch || 0) + 1);
    var km = w.cinderwake_maul; if (!km) return;
    if (!(src._r389HeatUntil > tm)) return;
    src._r389HeatUntil = 0;
    var burst = weaponHit(s) * procMul(s) * (km.n.pct || 80) / 100;
    deal(s, src, "fire", burst);
    var splashed = [];
    if (km.ashen) { var sp = burst * (km.n.splash || 40) / 100; splashed = near(s, src, km.n.radius || 2.4, src); splashed.forEach(function (m) { deal(s, m, "fire", sp); }); }
    if (km.cap) {
      var until = tm + (km.cap.dur || 4), pct = km.cap.pct || 20;
      src._r389WokeUntil = until; src._r389WokePct = pct;
      if (km.ashen) near(s, src, km.cap.radius || 2.4, src).forEach(function (m) { m._r389WokeUntil = until; m._r389WokePct = pct; });
    }
  }

  /* ---------- kills: Gallbriar poison-death burst and capstone ---------- */
  function onKilled(ev) {
    var s = ev && ev.state, t = ev && ev.target; if (!s || !s.player || !t || t.friendly) return;
    var w = worn(s.player).gallbriar_dirk; if (!w) return;
    var st = poisonStacks(t) || t._r389LastStacks || 0;
    if (!(st > 0) && !(t.poison && t.poison.stacks > 0)) return;
    var burst = weaponHit(s) * procMul(s) * (w.n.burstPct || 60) / 100;
    var list = near(s, t, w.n.radius || 2.2, t);
    list.forEach(function (m) { deal(s, m, "poison", burst); if (w.ashen && w.n.deathStacks) addPoison(s, m, w.n.deathStacks); });
    if (w.cap) {
      buffIas(s, "r389_gallbriar", "Gall Bloom", w.cap.ias || 12, w.cap.dur || 4);
      var nx = nearest(s, t, w.cap.radius || 5, t);
      if (nx) {
        deal(s, nx, "poison", weaponHit(s) * procMul(s) * (w.cap.pct || 80) / 100);
        if (w.ashen && st > 0) addPoison(s, nx, Math.min(st, 10));
      }
    }
  }

  /* ---------- delayed echoes (Lowbell capstone), driven by the poison frame tick ---------- */
  function flush(s) {
    if (!delayed.length) return;
    var tm = now(s);
    /* Echo hits emit combat:hit, which can call flush again; take due echoes out of the queue first. */
    var due = [];
    delayed = delayed.filter(function (q) { if (q.at > tm) return true; due.push(q); return false; });
    for (var i = due.length - 1; i >= 0; i--) {
      var q = due[i];
      if (!q.t || q.t.dead) continue;
      deal(s, q.t, "light", q.amt);
      if (q.radius > 0) near(s, q.t, q.radius, q.t).forEach(function (m) { deal(s, m, "light", q.amt); });
    }
  }
  function wrapPoisonTick() {
    if (poisonTickWrapped || !root.ABPoison || typeof ABPoison.tick !== "function") return;
    var orig = ABPoison.tick;
    ABPoison.tick = function (e) { var r = orig.apply(this, arguments); try { if (e && e.player) flush(e); } catch (x) { stats.err++; } return r; };
    poisonTickWrapped = true;
  }

  function bind() {
    if (bound || !root.ABBus) return;
    bound = true;
    ABBus.on("combat:block", function (ev) { try { onBlock(ev); } catch (e) { stats.err++; } });
    ABBus.on("combat:hit", function (ev) { try { onHit(ev); if (ev && ev.state) flush(ev.state); } catch (e) { stats.err++; } });
    ABBus.on("combat:playerHurt", function (ev) { try { onHurt(ev); } catch (e) { stats.err++; } });
    ABBus.on("combat:killed", function (ev) { try { onKilled(ev); } catch (e) { stats.err++; } });
    var tries = 0, iv = setInterval(function () { tries++; wrapPre(); wrapPoisonTick(); if ((wrapped() && poisonTickWrapped) || tries > 200) clearInterval(iv); }, 50);
    wrapPre(); wrapPoisonTick();
  }
  function wrapped() { return !!(root.ABTree && ABTree.__r389); }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();
  }
  root.ABR389 = { worn: worn, stats: stats, bind: bind, wrapPre: wrapPre, flush: flush, cast: cast, within: within, currentCast: currentCast };
})(typeof window !== "undefined" ? window : globalThis);
