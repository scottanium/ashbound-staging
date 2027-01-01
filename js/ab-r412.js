/* r412 N-MoreNonAshenUniques batch 2: three mid/late non-Ashen uniques, each with an Ashen counterpart.
   Data: data/uniques-r412.json (rewardClasses on each def) and data/distinct-effects.json (dx_<id> text, capstones, armor Awaken ladders).
   - Thornroot Torc (Briar Stalker amulet, hallowed_torc, qlvl 40): Deepening Venom. For each second a foe has been poisoned without a
     break, you deal +4% damage to it, including poison ticks, up to +20%. Ashen The Deepening Thornroot: +5% per second, up to +25%.
     Capstone Rooted Grip: while a foe is at the maximum bonus, your hits on it grant a 5% max life ward for 3 s.
     Ashen capstone: 7% for 4 s, and the bonus builds twice as fast.
   - Brinewake Locket (Salt Reaver amulet, silver_locket, qlvl 38): Brinewake. Hitting a different foe or moving at least 3 tiles between hits
     grants a Wake stack for 5 s, up to 5; every 4th hit on the same boss also grants one. +4% damage per stack (Ashen The Low Tide: +5%).
     Capstone Brinewake Guard: gaining or renewing a Wake stack grants a 5% max life ward for 3 s.
     Ashen capstone: 7% for 4 s, and heals 1% of max life per stack gained.
   - Hymnbound Mail (Bell Chanter armor, burnished_mail, qlvl 42): Hymnbound Frost. Your skill hits chill the foe for 2 s. If the foe was
     already chilled, the hymn rings frost through it for 20% of the triggering hit as cold damage. Ashen The Frost Toll: 2.5 s, 25%, and
     foes within 2.4 tiles take 30% of that. Capstone Ringing Frost: each frost ring grants a 4% max life ward for 3 s.
     Ashen capstone: 6% for 4 s, and restores 0.5% of max Focus.
   Effect numbers follow the item-level scaling the card prints (ABDistinct.scaled). No internal cooldowns, no attack-speed penalties.
   Wards refresh on hits only (never per frame). */
(function (root) {
  "use strict";
  var PROC = { effect: 1, thorns: 1, dot: 1, lava: 1, explode: 1 };
  var DMG = ["phys", "fire", "cold", "light", "poison", "holy", "magic"];
  var BASE = { thornroot_torc: 1, brinewake_locket: 1, hymnbound_mail: 1 };
  var stats = { err: 0, ticks: 0, venom: 0, venomDot: 0, brine: 0, wake: 0, chills: 0, rings: 0, wards: 0, heals: 0 }, bound = false;
  function D() { return root.ASHBOUND_DATA || {}; }
  function now(s) { return (s && s.time) || 0; }
  function baseId(id) { if (!id) return null; if (BASE[id]) return id; if (id.indexOf("ashen_") === 0 && BASE[id.slice(6)]) return id.slice(6); return null; }
  function eff(id) { return ((D().distinctEffects || {}).effects || {})[id] || null; }
  function cap(id) { return ((D().distinctEffects || {}).capstones || {})[id] || null; }
  function scaled(n, it) { try { if (n && root.ABDistinct && ABDistinct.scaled) return ABDistinct.scaled(n, it); } catch (e) {} return n; }
  function isMyth(it) { if (!it) return false; if (it.tier === "mythical") return true; try { return !!(root.ABCraft && ABCraft.displayId && ABCraft.displayId(it) === "mythical"); } catch (e) { return false; } }
  function worn(p) {
    var out = {}, eq = (p && p.equipment) || {};
    for (var k in eq) {
      var it = eq[k]; if (!it || !it.uniqueId || it.identified === false) continue;
      var b = baseId(it.uniqueId); if (!b || out[b]) continue;
      if (root.ABWear && ABWear.active && !ABWear.active(it)) continue;
      var n = eff(it.uniqueId); if (!n) continue;
      var c = isMyth(it) ? cap(it.uniqueId) : null;
      out[b] = { id: it.uniqueId, item: it, ashen: it.uniqueId !== b, n: scaled(n, it), cap: c ? scaled(c, it) : null };
    }
    return out;
  }
  function sheet(s) { return (s && s.sheet) || {}; }
    function maxLife(s) { var sh = sheet(s); return Math.max(1, sh.life || (s.player && s.player.maxHp) || 100); }
  function maxMana(s) { var sh = sheet(s), p = s.player || {}; return Math.max(1, sh.mana || sh.maxMana || p.maxMana || p.maxMp || 100); }
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
  function foes(s) { return ((s.world && s.world.monsters) || []).filter(function (m) { return m && !m.dead && !m.friendly; }); }
  function near(s, at, r, skip) { return foes(s).filter(function (m) { return m !== skip && dist(m, at) <= r + (m.radius || 0.3); }); }
  function poisonStacks(t) { try { if (root.ABPoison && ABPoison.stacks) return ABPoison.stacks(t) || 0; } catch (e) {} return (t && t.poison && t.poison.stacks) || 0; }
  function poisoned(t) { return poisonStacks(t) > 0 || !!(t && t.poison && t.poison.t > 0); }
  function chilled(t) { return !!(t && t.slowT > 0); }
    function elemMult(s, el) { var sh = sheet(s); return (el === "cold" ? sh.coldMult : el === "light" ? sh.lightMult : el === "poison" ? sh.poisonMult : 0) || 0; }
  /* dealt = printed: divide out the element's % multiplier and procMul, as js/ab-distinct.js deal does */
  function deal(s, t, el, amt) {
    if (!t || t.dead || !(amt > 0) || !root.ABEffects || !ABEffects.applyHit) return;
    /* _rwExact: the ring lands during a spell hit, where coreFinal would use the spell stat instead of procMul's hit stat. */
    var pk = { kind: "effect", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: "r412", _rwExact: true, _rwOwn: true };
    var em = elemMult(s, el);
    pk[el] = amt / (1 + em);
    t._r412Proc = (t._r412Proc || 0) + 1;
    try { ABEffects.applyHit(s, t, pk); } finally { t._r412Proc--; }
  }
  function chill(t, dur) { if (t && dur > 0 && !t.dead) t.slowT = Math.max(t.slowT || 0, dur); }
  /* refresh, never stack: a new grant tops the ward back up to its amount and renews its duration */
  function ward(s, id, name, pct, dur) {
    var p = s.player; if (!p || !(pct > 0)) return;
    p.buffs = p.buffs || [];
    var amt = maxLife(s) * pct / 100;
    var b = p.buffs.find(function (x) { return x.id === id; });
    if (!b) { b = { id: id, name: name, remaining: dur, mods: {}, absorb: 0, absorbMax: amt }; p.buffs.push(b); }
    b.absorb = Math.max(b.absorb || 0, amt); b.absorbMax = Math.max(b.absorbMax || 0, amt); b.remaining = dur;
    stats.wards++;
  }
  function heal(s, pct) {
    var p = s.player; if (!p || !(pct > 0)) return;
    var ml = maxLife(s), amt = ml * pct / 100;
    if (root.ABSustain && ABSustain.applyLife) ABSustain.applyLife(s, amt, { kind: "heal" });
    else p.hp = Math.min(ml, (p.hp || 0) + amt * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1));
    stats.heals++;
  }
  function mana(s, pct) {
    var p = s.player; if (!p || !(pct > 0)) return;
    var mm = maxMana(s), amt = mm * pct / 100;
    if (root.ABGen && ABGen.give) amt = ABGen.give(s, amt, "effect");
    p.mana = Math.min(mm || p.mana || 0, (p.mana || 0) + amt);
  }

  /* ---------- Thornroot: how long a foe has been poisoned without a break ---------- */
  function trackPoison(s) {
    var tm = now(s), list = (s.world && s.world.monsters) || [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i]; if (!m) continue;
      if (!m.dead && poisoned(m)) { if (m._r412PsnSince == null) m._r412PsnSince = tm; }
      else if (m._r412PsnSince != null) delete m._r412PsnSince;
    }
  }
  function venomBonus(s, t, n, c, finalTick) {
    if (!poisoned(t)) {
      if (finalTick && t._r412PsnSince != null) return Math.min(n.maxPct || 20, (n.pct || 4) * Math.max(0, now(s) - t._r412PsnSince) * (c && c.buildRate || 1));
      if (t._r412PsnSince != null) delete t._r412PsnSince;
      return 0;
    }
    var tm = now(s);
    if (t._r412PsnSince == null) t._r412PsnSince = tm;
    var secs = Math.max(0, tm - t._r412PsnSince);
    return Math.min(n.maxPct || 20, (n.pct || 4) * secs * (c && c.buildRate || 1));
  }

  /* ---------- Brinewake: transient stacks, not saved ---------- */
  var wakes = new WeakMap();
  function wake(s, br) {
    var p = s.player, tm = now(s), st = wakes.get(p);
    if (!br) { if (st) wakes.delete(p); return null; }
    if (!st || st.item !== br.item || st.world !== s.world || tm < st.time) {
      st = { item: br.item, world: s.world, time: tm, stacks: [], last: null, x: p.x, y: p.y, same: 0 };
      wakes.set(p, st);
    }
    st.time = tm;
    while (st.stacks.length && st.stacks[0] <= tm) st.stacks.shift();
    return st;
  }
  function wakeCount(s) {
    if (!s || !s.player) return 0;
    var st = wake(s, worn(s.player).brinewake_locket);
    return st ? st.stacks.length : 0;
  }
  function brineBonus(s, n) {
    if (!s || !s.player) return 0;
    var st = wakes.get(s.player);
    if (!st || st.world !== s.world) return 0;
    var tm = now(s);
    return st.stacks.filter(function (end) { return end > tm; }).length * (n.pct || 0);
  }
  function wakeHit(s, t, br) {
    var p = s.player, st = wake(s, br), n = br.n, gain = false;
    if (st.last !== t) { gain = true; st.same = 1; }
    else {
      st.same++;
      gain = Math.hypot(p.x - st.x, p.y - st.y) >= (n.moveTiles || 3) - 1e-9;
      if ((t.boss || t.rank === "boss") && st.same % (n.bossEvery || 4) === 0) gain = true;
    }
    st.last = t; st.x = p.x; st.y = p.y;
    if (!gain) return;
    var max = n.maxStacks || 5;
    var fresh = st.stacks.length < max;
    if (!fresh) st.stacks.shift();
    st.stacks.push(now(s) + (n.dur || 5));
    stats.wake++;
    if (br.cap) {
      ward(s, "r412_brinewake", br.ashen ? "Low Tide Guard" : "Brinewake Guard", br.cap.wardPct || 5, br.cap.dur || 3);
      if (fresh && br.ashen && br.cap.healPct) heal(s, br.cap.healPct);
    }
  }

  /* Thornroot bonus for one poison tick. zi() in index.html applies it once to the tick packet's initial damage,
     because core damage processing restores the initial damage of damage-over-time packets. */
  function poisonDotMul(s, t) {
    try {
      if (!s || !s.player || !t || t === s.player || t.friendly) return 1;
      var th = worn(s.player).thornroot_torc; if (!th) return 1;
      var b = venomBonus(s, t, th.n, th.cap, true);
      if (b > 0) { stats.venomDot++; return 1 + b / 100; }
    } catch (e) { stats.err++; }
    return 1;
  }

  function wrapPre() {
    var T = root.ABTree;
    if (!T || typeof T.preDamage !== "function" || T.__r412) return false;
    var orig = T.preDamage;
    T.preDamage = function (e, target, a) {
      var r = orig.apply(this, arguments);
      try {
        if (!e || !e.player || !target || target === e.player || target.friendly || !a || a.source !== "player") return r;
        var w = worn(e.player); if (!w.thornroot_torc && !w.brinewake_locket) return r;
        if (PROC[a.kind]) return r;
        var mul = 1;
        if (w.thornroot_torc) { var vb = venomBonus(e, target, w.thornroot_torc.n, w.thornroot_torc.cap); if (vb > 0) { mul *= 1 + vb / 100; stats.venom++; } }
        if (w.brinewake_locket) { wake(e, w.brinewake_locket); var bb = brineBonus(e, w.brinewake_locket.n); if (bb > 0) { mul *= 1 + bb / 100; stats.brine++; } }
        if (mul !== 1) for (var i = 0; i < DMG.length; i++) if (typeof a[DMG[i]] === "number") a[DMG[i]] *= mul;
      } catch (err) { stats.err++; }
      return r;
    };
    T.__r412 = true;
    return true;
  }

  /* ---------- after a landed hit: capstone wards, Hymnbound frost ---------- */
  function onHit(ev) {
    var s = ev && ev.state; if (!s || !s.player || ev.source !== "player" || ev.minion || PROC[ev.kind]) return;
    var t = ev.target, amt = ev.amount || 0;
    if (!t || t.friendly || !(amt > 0) || t._r412Proc) return;
    var w = worn(s.player), p = s.player;
    var th = w.thornroot_torc;
    if (th && th.cap) {
      var vb = venomBonus(s, t, th.n, th.cap), mx = th.n.maxPct || 20;
      if (vb >= mx - 0.05) {
        ward(s, "r412_thornroot", th.ashen ? "Deepening Grip" : "Rooted Grip", th.cap.wardPct || 5, th.cap.dur || 3);
      }
    }
    if (w.brinewake_locket) wakeHit(s, t, w.brinewake_locket);
    var hm = w.hymnbound_mail;
    if (hm && ev.skill) {
      var was = chilled(t);
      if (was) {
        var ring = ABDistinct._h.hitBase(ev, s) * (hm.n.pct || 20) / 100;
        deal(s, t, "cold", ring);
        stats.rings++;
        if (hm.ashen) {
          var sp = ring * (hm.n.splashPct == null ? 30 : hm.n.splashPct) / 100;
          near(s, t, hm.n.radius || 2.4, t).forEach(function (m) { deal(s, m, "cold", sp); });
        }
        if (hm.cap) {
          ward(s, "r412_hymnbound", hm.ashen ? "Tolling Frost" : "Ringing Frost", hm.cap.wardPct || 4, hm.cap.dur || 3);
          if (hm.ashen && hm.cap.manaPct) mana(s, hm.cap.manaPct);
        }
      }
      chill(t, hm.n.chill || 2);
      stats.chills++;
    }
  }

  function wrapTick() {
    var X = root.ABDistinct;
    if (!X || typeof X.tick !== "function" || X.__r412) return false;
    var orig = X.tick;
    X.tick = function (s) {
      var r = orig.apply(this, arguments);
      try {
        if (arguments.length === 0) s = root.ASHBOUND && ASHBOUND.state;
        if (s && s.player) {
          stats.ticks++;
          var w = worn(s.player);
          if (s.world && w.thornroot_torc) trackPoison(s);
          wake(s, w.brinewake_locket);
        }
      } catch (e) { stats.err++; }
      return r;
    };
    X.__r412 = true;
    return true;
  }

  function bind() {
    if (bound || !root.ABBus) return;
    bound = true;
    ABBus.on("combat:hit", function (ev) { try { onHit(ev); } catch (e) { stats.err++; } });
    var tries = 0, iv = setInterval(function () { tries++; var a = wrapPre(), b = wrapTick(); if ((a && b) || tries > 200) clearInterval(iv); }, 50);
    wrapPre(); wrapTick();
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();
  }
  root.ABR412 = { worn: worn, stats: stats, bind: bind, wrapPre: wrapPre, wrapTick: wrapTick, venomBonus: venomBonus, brineBonus: brineBonus, poisonDotMul: poisonDotMul, wakeCount: wakeCount, trackPoison: trackPoison };
})(typeof window !== "undefined" ? window : globalThis);
