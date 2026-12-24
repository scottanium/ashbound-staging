/* TTPC-295 N-StalkerVenomTreeProgressionAndPoisonStack. Scott t2171u-t2172u + t2174u (LOCKED DESIGN):
   unified per-stack poison. Every player poison application on a foe (any skill, trap, or weapon hit) adds stack(s);
   every stack deals the SAME damage per second, whatever applied it:
     stackDps = (baseStackDpsFromCharAndVenomRanks + flatPoisonBonus) x (1 + dexCoreScale) x (1 + poison/elemental %) x (1 + venom tree poison %)
                x per-stack damage bonuses (Full Sacs, Eightfold Rot) x foe poison resist (after shred)
   Skill ranks change stacks applied per hit, bounces (Needle), duration, area, resist shred.
   Numbers: data/poison-stacks.json. No secrets here. */
(function (root) {
  "use strict";
  function D() { return root.ASHBOUND_DATA || {}; }
  function C() { return D().poisonStacks || {}; }
  function num(v, d) { return typeof v === "number" && isFinite(v) ? v : d; }
  function on(e) { return C().enabled !== false && !!(e && e.player); }
  function isStalker(e) { return !!(e && e.player && e.player.classId === "briar_stalker"); }
  function ranks(e) { return (e && e.sheet && e.sheet.ranks) || {}; }
  function def(id) { var L = D().skills || []; for (var i = 0; i < L.length; i++) if (L[i] && L[i].id === id) return L[i]; return null; }
  function treeRank(e, id) { return Math.max(0, ranks(e)[id] || 0, ((e.player && e.player.skills) || {})[id] || 0); }

  // ---- venom tree ranks: sum of the learned ranks of every Venom tree skill (incl. the Deep Rot class passive) ----
  function venomIds() {
    var out = [], all = D().skillTreesByClass || {}, st = all.briar_stalker;
    if (st) (st.trees || []).forEach(function (t) { if (t.id === "venom") { (t.nodes || []).forEach(function (n) { out.push(n.skill); }); if (t.classPassive) out.push(t.classPassive.skill); } });
    return out.length ? out : ["needle", "gall_shot", "spit", "long_bite", "miasma", "full_sacs", "fang_volley", "virulence", "thousandfold_venom", "deep_rot"];
  }
  function venomRanks(e) { var s = 0; venomIds().forEach(function (id) { s += treeRank(e, id); }); return s; }

  // ---- the unified stack ----
  function parts(e) {
    var c = C(), sh = (e && e.sheet) || {}, p = (e && e.player) || {}, TU = D().tune || {};
    var vr = isStalker(e) ? venomRanks(e) : 0;
    var base = num(c.baseDps, 5) + num(c.perLevel, 1.1) * Math.max(0, (p.level || 1) - 1) + num(c.perVenomRank, 0.6) * vr;
    var flatAvg = ((sh.poisonMin || 0) + Math.max(sh.poisonMin || 0, sh.poisonMax || 0)) / 2;
    var treeFlat = Math.min(flatAvg, sh.treePoisonFlat || 0);
    var flat = Math.max(0, flatAvg - treeFlat) * num(c.flatShare, 1);
    var dexCore = (isStalker(e) || p.classId === "salt_reaver") ? Math.max(0, sh.dex || 0) * num(TU.coreStatK, 0.001) : 0;
    var pct = Math.max(0, sh.poisonMult || 0);
    var venomBonus = treeFlat * num(c.treeFlatShare, 0.5) / 100 + (isStalker(e) ? treeRank(e, "deep_rot") * num(c.deepRotPctPerRank, 1.5) / 100 : 0);
    var perStackBonus = 0;
    if (isStalker(e)) {
      perStackBonus += treeRank(e, "full_sacs") * num(c.fullSacsPctPerRank, 2) / 100;
      if (treeRank(e, "thousandfold_venom") > 0) perStackBonus += (num(c.eightfoldPct, 25) + num(c.eightfoldPctPerRank, 1.5) * (treeRank(e, "thousandfold_venom") - 1)) / 100;
    }
    var dps = (base + flat) * (1 + dexCore) * (1 + pct) * (1 + venomBonus) * (1 + perStackBonus);
    return { base: base, flat: flat, venomRanks: vr, dexCore: dexCore, pct: pct, venomBonus: venomBonus, perStackBonus: perStackBonus, dps: dps };
  }
  function stackDps(e) { return parts(e).dps; }
  function duration(e, skillId) {
    var c = C(), d = num(c.baseDuration, 5.5) + treeRank(e, "long_bite") * 0.22; /* TTPC-307: 3 s -> 5.5 s (data baseDuration) */
    var sd = skillId && def(skillId), r = skillId ? Math.max(1, treeRank(e, skillId)) : 1;
    if (sd && sd.params && sd.params.poisonDur) d += sd.params.poisonDur * (r - 1);
    d += Math.max(0, ((e.sheet || {}).poisonDur || 0));
    return d;
  }
  function cap(e) { var c = C(), n = num(c.cap, 30); if (isStalker(e)) n += treeRank(e, "full_sacs") * num(c.fullSacsCapPerRank, 0.5) | 0; return Math.max(1, n); }
  // stacks one application adds
  function stacksFor(e, a) {
    var c = C(), id = a && (a.skill || null);
    if (a && a._poisonStacks > 0) return a._poisonStacks;
    if (!id) return num(c.weaponStacks, 1); // weapon hit / basic attack with poison
    var sd = def(id), r = Math.max(1, treeRank(e, id));
    if (sd && sd.params && sd.params.poisonStacks) { var ps = sd.params.poisonStacks; return Math.max(1, Math.floor(ps[0] + (r - 1) * (ps[1] || 0))); }
    return 1;
  }
  // resist shred: % poison resistance removed from the foe
  function shredOf(e, m) {
    var c = C(), n = ((m && m._abPs) || []).length, s = n * num(c.shredPerStack, 1);
    if (isStalker(e)) {
      s += treeRank(e, "virulence") * num(c.nextHostShredPerRank, 0.5);
      if (treeRank(e, "thousandfold_venom") > 0) s += num(c.eightfoldShred, 10) + num(c.eightfoldShredPerRank, 0.5) * (treeRank(e, "thousandfold_venom") - 1);
    }
    return Math.min(num(c.shredCap, 60), s);
  }
  function resistMul(e, m) {
    var pen = (e.sheet && e.sheet.elemPen) || 0;
    var res = ((m && m.resist && m.resist.poison) || 0) - pen - shredOf(e, m);
    res = Math.min(75, Math.max(-100, res));
    return 1 - res / 100;
  }
  function tickIv(e) { return isStalker(e) && treeRank(e, "thousandfold_venom") > 0 ? num(C().eightfoldTick, 0.3) : 0.5; }

  function refresh(e, m) {
    var list = m._abPs || [];
    if (!list.length) { m._abPs = null; if (m.poison && m.poison.stacks) m.poison = null; return; }
    var per = stackDps(e) * resistMul(e, m) * ((e.player && e.player.hexT > 0) ? 0.85 : 1);
    var sum = 0, tmax = 0;
    for (var i = 0; i < list.length; i++) { list[i].dps = per; sum += per; tmax = Math.max(tmax, list[i].t); }
    var old = m.poison && m.poison.t > 0 ? m.poison : null;
    var iv = tickIv(e);
    m.poison = { dps: sum, t: tmax, tick: old && old.tick > 0 ? Math.min(old.tick, iv) : Math.min(0.4, iv), iv: iv, stacks: list.length, per: per };
    m._abPsOwner = e;
  }
  function add(e, m, a, legacyDps, legacyDur) {
    if (!m || m.dead) return;
    var list = m._abPs || (m._abPs = []);
    if (a && a.skill === "spit" && a.source !== "world") spitApply(m);
    var n = stacksFor(e, a), dur = duration(e, a && a.skill), mx = cap(e);
    /* TTPC-318: a Blighted foe takes extraStacks more poison stacks from every application */
    if (spitOn(m)) { n += Math.max(0, num(spitCfg().extraStacks, 1)); root.ABPoison.stats.spitBonus += Math.max(0, num(spitCfg().extraStacks, 1)); }
    for (var i = 0; i < n; i++) list.push({ t: dur });
    while (list.length > mx) { // over the cap: the stack closest to expiring goes
      var k = 0; for (var q = 1; q < list.length; q++) if (list[q].t < list[k].t) k = q; list.splice(k, 1);
    }
    refresh(e, m);
    root.ABPoison.stats.applied += n; root.ABPoison.stats.maxStacks = Math.max(root.ABPoison.stats.maxStacks, list.length);
  }
  function copyStacks(e, from, to, extra) {
    var src = (from && from._abPs) || []; if (!src.length || !to || to.dead) return 0;
    var list = to._abPs || (to._abPs = []), mx = cap(e);
    src.forEach(function (s) { list.push({ t: s.t + (extra || 0) }); });
    while (list.length > mx) { var k = 0; for (var q = 1; q < list.length; q++) if (list[q].t < list[k].t) k = q; list.splice(k, 1); }
    refresh(e, to);
    return src.length;
  }
  // ---- TTPC-318 Spit: Blighted debuff (data/poison-stacks.json spitDebuff) ----
  function spitCfg() { return C().spitDebuff || {}; }
  function spitEnabled() { return C().enabled !== false && spitCfg().enabled !== false; }
  function spitOn(m) { return !!(spitEnabled() && m && m._abSpit > 0); }
  function spitApply(m) {
    if (!spitEnabled() || !m || m.dead) return false;
    m._abSpit = num(spitCfg().duration, 6); root.ABPoison.stats.spitApplied++;
    return true;
  }
  function spitSpread(e, t) {
    if (!spitOn(t) || !e || !e.world) return 0;
    var c = spitCfg(), R = num(c.spreadRadius, 3.8), share = num(c.spreadStackShare, 0.5);
    var src = (t._abPs || []).slice(), give = src.length ? Math.max(1, Math.round(src.length * share)) : 0, n = 0;
    for (var i = 0; i < e.world.monsters.length; i++) {
      var m = e.world.monsters[i]; if (!m || m.dead || m === t || m.friendly) continue;
      if (Math.hypot(m.x - t.x, m.y - t.y) > R) continue;
      m._abSpit = num(c.duration, 6);
      if (give) {
        var list = m._abPs || (m._abPs = []), mx = cap(e);
        for (var k = 0; k < give; k++) list.push({ t: src[k % src.length].t });
        while (list.length > mx) { var q0 = 0; for (var q = 1; q < list.length; q++) if (list[q].t < list[q0].t) q0 = q; list.splice(q0, 1); }
        refresh(e, m);
      }
      n++;
    }
    t._abSpit = 0;
    if (n) { (e.effects || (e.effects = [])).push({ type: "ring", x: t.x, y: t.y, radius: R, t: 0.4, max: 0.4, color: "#b6e35a" }); root.ABPoison.stats.spitSpreads += n; }
    return n;
  }
  function onKilled(ev) {
    try {
      var e = ev && ev.state, t = ev && ev.target; if (!e || !e.player || !t || t.friendly) return;
      if (!on(e)) return;
      spitSpread(e, t);
    } catch (x) { /* never break the kill path */ }
  }
  var spitBound = false;
  function bindSpit() { if (spitBound || !root.ABBus || !root.ABBus.on) return; spitBound = true; root.ABBus.on("combat:killed", onKilled); }
  if (root.document) { if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", bindSpit); else bindSpit(); }
  bindSpit();

  function tick(e, dt) {
    var w = e && e.world; if (!w || !on(e)) return;
    for (var i = 0; i < w.monsters.length; i++) {
      var m = w.monsters[i];
      if (m._abSpit > 0) { if (m.dead) m._abSpit = 0; else { m._abSpit -= dt; if (m._abSpit <= 0) m._abSpit = 0; } }
      if (!m._abPs) continue;
      if (m.dead) { m._abPs = null; continue; }
      for (var j = 0; j < m._abPs.length; j++) m._abPs[j].t -= dt;
      m._abPs = m._abPs.filter(function (s) { return s.t > 0; });
      refresh(e, m);
    }
  }
  // keep stacks ticking down even when the stalker kit is not the one ticking: hook the game loop via ABTree tick
  var lastT = null;
  function frame(e) {
    var now = (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000;
    var dt = lastT == null ? 0 : Math.min(0.25, now - lastT); lastT = now;
    if (dt > 0) tick(e, dt);
  }

  // ---- Needle bounce (Scott t2165u): rank 1 bounces to 1 nearby foe, +1 bounce every 6 ranks; unpoisoned foes first ----
  function bouncesFor(rank) { var c = C().needleBounce || {}; return num(c.base, 1) + Math.floor(Math.max(0, (rank || 1) - 1) / num(c.everyRanks, 6)); }
  function bounce(e, n, hit) {
    if (!n || !n.damage || n.damage.skill !== "needle" || !e || !e.world) return false;
    var c = C().needleBounce || {}, r = Math.max(1, treeRank(e, "needle"));
    if (n._nb == null) n._nb = bouncesFor(r);
    if (!(n._nb > 0)) return false;
    n.hitUids = n.hitUids || {}; n.hitUids[hit.uid] = 1;
    var R = num(c.radius, 5.5), best = null, bestScore = Infinity;
    for (var i = 0; i < e.world.monsters.length; i++) {
      var m = e.world.monsters[i]; if (!m || m.dead || m === hit || n.hitUids[m.uid] || m.friendly) continue;
      var dx = m.x - hit.x, dy = m.y - hit.y, d = Math.hypot(dx, dy); if (d > R) continue;
      var poisoned = !!(m._abPs && m._abPs.length) || !!(m.poison && m.poison.t > 0);
      var score = d + (poisoned ? 100 : 0);
      if (score < bestScore) { bestScore = score; best = m; }
    }
    if (!best) return false;
    n._nb--;
    var sp = Math.hypot(n.vx, n.vy) || 11, ang = Math.atan2(best.y - n.y, best.x - n.x);
    n.vx = Math.cos(ang) * sp; n.vy = Math.sin(ang) * sp;
    n.x += Math.cos(ang) * (hit.radius + n.radius + 0.05); n.y += Math.sin(ang) * (hit.radius + n.radius + 0.05);
    n.life = Math.max(n.life, (Math.hypot(best.x - n.x, best.y - n.y) + 1.5) / sp);
    root.ABPoison.stats.bounces++;
    return true;
  }

  // ---- tooltip lines (real numbers from the same functions the combat uses) ----
  function fmt(v) { return v >= 100 ? String(Math.round(v)) : (Math.round(v * 10) / 10).toString(); }
  function tipLines(e, d, rank) {
    if (!e || !d || !on(e)) return [];
    var out = [], id = d.id, pr = d.params || {}, r = Math.max(1, rank || 1), venomSkill = d.branch === "venom" || d.branch === "snare";
    var applies = !!(pr.poison) || id === "spring_jaw" || id === "fang_volley" || id === "seed_scatter" || id === "garden_of_thorns" || id === "twilight_veil";
    var P = parts(e), per = P.dps;
    if (applies) {
      var n = stacksFor(e, { skill: id === "fang_volley" || id === "seed_scatter" || id === "garden_of_thorns" ? (id === "fang_volley" ? "needle" : "thorn_snare") : id });
      if (id === "fang_volley") n = n; // per needle
      out.push("Applies " + n + " poison stack" + (n === 1 ? "" : "s") + (id === "fang_volley" ? " per needle" : "") + ". Each stack: " + fmt(per) + " poison damage per second for " + fmt(duration(e, id)) + "s (before enemy resist).");
      /* TTPC-307: compact breakdown (same real factors) so the phone pane fits without hiding lines */
      var fx = [];
      if (P.dexCore > 0) fx.push("Dexterity x" + fmt(1 + P.dexCore));
      if (P.pct > 0) fx.push("poison % x" + fmt(1 + P.pct));
      if (P.venomBonus > 0) fx.push("Venom tree x" + fmt(1 + P.venomBonus));
      if (P.perStackBonus > 0) fx.push("per-stack x" + fmt(1 + P.perStackBonus));
      out.push("Each stack/s: " + fmt(P.base) + " base + " + fmt(P.flat) + " flat poison" + (fx.length ? ", " + fx.join(", ") : "") + ". Venom ranks " + P.venomRanks + ". Cannot crit.");
    }
    if (id === "spit" && spitEnabled()) {
      var sc = spitCfg(), ex = Math.max(0, num(sc.extraStacks, 1));
      out.push((sc.name || "Blighted") + " for " + fmt(num(sc.duration, 6)) + "s: every poison hit on this foe adds " + ex + " extra stack" + (ex === 1 ? "" : "s") + ".");
      out.push("When a " + (sc.name || "Blighted") + " foe dies, the " + (sc.name || "Blighted").replace(/ed$/, "") + " spreads to foes within " + fmt(num(sc.spreadRadius, 3.8)) + " tiles with " + Math.round(num(sc.spreadStackShare, 0.5) * 100) + "% of its poison stacks.");
    }
    if (id === "needle") { var b = bouncesFor(r); out.push("Bounces to " + b + " more foe" + (b === 1 ? "" : "s") + " nearby, unpoisoned foes first (+1 bounce every 6 ranks)."); }
    if (id === "needle" || id === "spit" || id === "miasma" || id === "gall_shot") out.push("Poisoned foes lose " + fmt(num(C().shredPerStack, 1)) + "% Poison Resistance per stack" + (isStalker(e) && treeRank(e, "virulence") ? " plus " + fmt(treeRank(e, "virulence") * num(C().nextHostShredPerRank, 0.5)) + "% from The Next Host" : "") + ".");
    if (id === "virulence") out.push("Shred: poisoned foes lose " + fmt(treeRank(e, "virulence") * num(C().nextHostShredPerRank, 0.5)) + "% Poison Resistance (rank " + treeRank(e, "virulence") + ").");
    if (id === "full_sacs") out.push("Each stack deals +" + fmt(treeRank(e, "full_sacs") * num(C().fullSacsPctPerRank, 2)) + "% damage. Stack cap " + cap(e) + ".");
    if (id === "thousandfold_venom") { var tr = treeRank(e, "thousandfold_venom"); out.push("Each stack deals +" + fmt(num(C().eightfoldPct, 25) + num(C().eightfoldPctPerRank, 1.5) * Math.max(0, tr - 1)) + "% damage and ticks every " + fmt(tickIv(e)) + "s. Poisoned foes lose " + fmt(num(C().eightfoldShred, 10) + num(C().eightfoldShredPerRank, 0.5) * Math.max(0, tr - 1)) + "% Poison Resistance. Every poison source stacks up to " + cap(e) + " stacks without it."); }
    if (id === "long_bite") out.push("Poison lasts " + fmt(duration(e, null)) + "s.");
    return out;
  }

  root.ABPoison = { on: on, add: add, tick: tick, frame: frame, bounce: bounce, bouncesFor: bouncesFor, parts: parts, stackDps: stackDps, duration: duration, cap: cap,
    stacksFor: stacksFor, shredOf: shredOf, copyStacks: copyStacks, refresh: refresh, tipLines: tipLines, venomRanks: venomRanks,
    stacks: function (m) { return ((m && m._abPs) || []).length; },
    spitOn: spitOn, spitApply: spitApply, spitSpread: spitSpread, spitCfg: spitCfg,
    unifiedSkill: function (d) { return !!(d && d.params && d.params.poison && C().enabled !== false); }, stats: { applied: 0, maxStacks: 0, bounces: 0, spitApplied: 0, spitBonus: 0, spitSpreads: 0 } };
})(typeof window !== "undefined" ? window : self);
