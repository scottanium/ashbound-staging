/* r410 N-DexShieldUniques: two mid/late Dexterity unique shields, each with an Ashen counterpart.
   Data: data/uniques-r410.json (rewardClasses on each def) and data/distinct-effects.json (dx_<id> text, capstones, Awaken ladders).
   - Keelbite Targe (Salt Reaver, banded_targe, qlvl 38, reqDex 80): Crosscurrent. Your critical hits arc lightning to the nearest
     other foe within 5 tiles for 50% of the pre-crit hit. With no other foe in range the crit instead deals 30% of the pre-crit hit as lightning to
     the same foe, so it works on a lone boss. Ashen The Keelstorm: arcs to up to 2 foes, 60%, lone 36%, 5.5 tiles.
     Capstone Crosscurrent Chill: arcs and lone hits chill the foes they strike for 1.5 s. Ashen capstone: 2 s, and chilled foes take +12%.
   - Briarhook Board (Briar Stalker, banded_targe, qlvl 36, reqDex 75): Briar Bite. When a foe strikes you it gains 1 poison stack;
     if it was already poisoned, the briars bite it for 60% of your weapon hit as poison. Ashen The Briarhook Snare: 2 stacks, 80%,
     bites other poisoned foes within 2.4 tiles for 40%. Capstone Hooked Guard: each bite grants a 6% max life ward for 3 s.
     Ashen capstone: 8% for 4 s, and the bitten foe takes +15% from your hits for 4 s.
   Effect numbers follow the item-level scaling the card prints (ABDistinct.scaled). No internal cooldowns, no attack-speed penalties. */
(function (root) {
  "use strict";
  var PROC = { effect: 1, thorns: 1, dot: 1, lava: 1, explode: 1 };
  var DMG = ["phys", "fire", "cold", "light", "poison", "holy", "magic"];
  var BASE = { keelbite_targe: 1, briarhook_board: 1 };
  var stats = { err: 0, arcs: 0, lone: 0, bites: 0, hooks: 0 }, bound = false;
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
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
  function foes(s) { return ((s.world && s.world.monsters) || []).filter(function (m) { return m && !m.dead && !m.friendly; }); }
  function near(s, at, r, skip) { return foes(s).filter(function (m) { return m !== skip && dist(m, at) <= r + (m.radius || 0.3); }); }
  function poisonStacks(t) { try { if (root.ABPoison && ABPoison.stacks) return ABPoison.stacks(t) || 0; } catch (e) {} return (t && t.poison && t.poison.stacks) || 0; }
  function poisoned(t) { return poisonStacks(t) > 0 || !!(t && t.poison && t.poison.t > 0); }
  function addPoison(s, t, n) { if (!root.ABPoison || !ABPoison.add || !t || t.dead) return; for (var i = 0; i < (n || 1); i++) ABPoison.add(s, t, { source: "player", skill: "r410" }); }
  function elemMult(s, el) { var sh = sheet(s); return (el === "cold" ? sh.coldMult : el === "light" ? sh.lightMult : el === "poison" ? sh.poisonMult : 0) || 0; }
  /* dealt = printed: divide out the element's % multiplier and procMul, as js/ab-distinct.js deal does */
  function deal(s, t, el, amt) {
    if (!t || t.dead || !(amt > 0) || !root.ABEffects || !ABEffects.applyHit) return;
    var pk = { kind: "effect", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: "r410" };
    var em = elemMult(s, el), raw = amt / (1 + em), pm = procMul(s);
    pk[el] = pm > 0 ? raw / pm : raw;
    t._r410Proc = (t._r410Proc || 0) + 1;
    try { ABEffects.applyHit(s, t, pk); } finally { t._r410Proc--; }
  }
  function chill(t, dur) { if (t && dur > 0 && !t.dead) t.slowT = Math.max(t.slowT || 0, dur); }
  function ward(s, id, name, pct, dur) {
    var p = s.player; if (!p || !(pct > 0)) return;
    p.buffs = p.buffs || [];
    var amt = maxLife(s) * pct / 100;
    var b = p.buffs.find(function (x) { return x.id === id; });
    if (!b) { b = { id: id, name: name, remaining: dur, mods: {}, absorb: 0, absorbMax: amt }; p.buffs.push(b); }
    b.absorb = Math.max(b.absorb || 0, amt); b.absorbMax = Math.max(b.absorbMax || 0, amt); b.remaining = dur;
  }

  /* ---------- Keelbite: critical hits arc lightning ---------- */
  function onHit(ev) {
    var s = ev && ev.state; if (!s || !s.player || ev.source !== "player" || ev.minion || PROC[ev.kind]) return;
    var t = ev.target, amt = ev.amount || 0;
    if (!t || t.friendly || !(amt > 0) || !ev.crit || t._r410Proc) return;
    var kb = worn(s.player).keelbite_targe; if (!kb) return;
    amt = ABDistinct._h.hitBase(ev, s);
    var r = kb.n.radius || 5, list = near(s, t, r, t);
    list.sort(function (a, b) { return dist(a, t) - dist(b, t); });
    var struck = [];
    if (list.length) {
      var n = kb.ashen ? (kb.n.targets || 2) : 1;
      var arc = amt * (kb.n.pct || 50) / 100;
      list.slice(0, n).forEach(function (m) { deal(s, m, "light", arc); struck.push(m); });
      stats.arcs++;
    } else {
      deal(s, t, "light", amt * (kb.n.pct2 || 30) / 100); struck.push(t);
      stats.lone++;
    }
    if (kb.cap) struck.forEach(function (m) {
      chill(m, kb.cap.chill || 1.5);
      if (kb.ashen && kb.cap.takenPct && !m.dead && m.slowT > 0) {
        m._r410ChillVuln = kb.cap.takenPct;
        m._r410ChillUntil = now(s) + (kb.cap.chill || 1.5);
      }
    });
  }

  /* ---------- Briarhook: foes that strike you are hooked ---------- */
  function onHurt(ev) {
    var s = ev && ev.state; if (!s || !s.player || PROC[ev.kind]) return;
    var src = ev.source; if (!src || src === s.player || src.friendly || src.dead) return;
    if (!(ev.amount > 0) && !ev.blocked) return;
    var bh = worn(s.player).briarhook_board; if (!bh || src._r410Proc) return;
    var tm = now(s), was = poisoned(src);
    stats.hooks++;
    if (was) {
      var bite = weaponHit(s) * procMul(s) * (bh.n.pct || 60) / 100;
      deal(s, src, "poison", bite);
      stats.bites++;
      if (bh.ashen) {
        var sp = bite * (bh.n.splash == null ? 40 : bh.n.splash) / 100;
        near(s, src, bh.n.radius || 2.4, src).forEach(function (m) { if (poisoned(m)) deal(s, m, "poison", sp); });
      }
      if (bh.cap) {
        ward(s, "r410_briarhook", bh.ashen ? "Snare Guard" : "Hooked Guard", bh.cap.wardPct || 6, bh.cap.dur || 3);
        if (bh.ashen && bh.cap.takenPct) { src._r410BiteUntil = tm + (bh.cap.takenDur || 4); src._r410BitePct = bh.cap.takenPct; }
      }
    }
    addPoison(s, src, bh.n.stacks || 1);
  }

  /* ---------- vulnerability from Ashen capstones ---------- */
  function clearExpired(s, t) {
    if (t && t._r410ChillVuln != null && (t.dead || !(t.slowT > 0) || !(t._r410ChillUntil > now(s) - 1e-9))) {
      delete t._r410ChillVuln; delete t._r410ChillUntil;
    }
  }
  function tick(s) {
    if (!s || !s.world) return;
    var list = s.world.monsters || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i]._r410ChillVuln != null) clearExpired(s, list[i]);
  }

  function wrapPre() {
    var T = root.ABTree;
    if (!T || typeof T.preDamage !== "function" || T.__r410) return false;
    var orig = T.preDamage;
    T.preDamage = function (e, target, a) {
      var r = orig.apply(this, arguments);
      try {
        clearExpired(e, target);
        if (!e || !e.player || !target || target === e.player || target.friendly || !a || a.source !== "player" || PROC[a.kind]) return r;
        if (!(target._r410ChillVuln > 0) && !(target._r410BiteUntil > 0)) return r;
        var w = worn(e.player), tm = now(e), mul = 1;
        var kb = w.keelbite_targe;
        if (kb && kb.ashen && kb.cap && target._r410ChillVuln > 0 && target.slowT > 0 && target._r410ChillUntil > tm) mul *= 1 + target._r410ChillVuln / 100;
        var bh = w.briarhook_board;
        if (bh && bh.ashen && bh.cap && target._r410BiteUntil > tm) mul *= 1 + (target._r410BitePct || 15) / 100;
        if (mul !== 1) for (var i = 0; i < DMG.length; i++) if (typeof a[DMG[i]] === "number") a[DMG[i]] *= mul;
      } catch (err) { stats.err++; }
      return r;
    };
    T.__r410 = true;
    return true;
  }

  function bind() {
    if (bound || !root.ABBus) return;
    bound = true;
    ABBus.on("combat:hit", function (ev) { try { onHit(ev); } catch (e) { stats.err++; } });
    ABBus.on("combat:playerHurt", function (ev) { try { onHurt(ev); } catch (e) { stats.err++; } });
    var tries = 0, iv = setInterval(function () { tries++; if (wrapPre() || tries > 200) clearInterval(iv); }, 50);
    wrapPre();
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();
  }
  root.ABR410 = { tick: tick, worn: worn, stats: stats, bind: bind, wrapPre: wrapPre };
})(typeof window !== "undefined" ? window : globalThis);
