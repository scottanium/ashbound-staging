/* TTPC-295 N-StalkerVenomTreeProgressionAndPoisonStack. Scott t2171u-t2172u + t2174u (LOCKED DESIGN):
   unified per-stack poison. Every player poison application on a foe (any skill, trap, or weapon hit) adds stack(s);
   every offensive stack deals the SAME damage per second, whatever applied it, adjusted for the current stack count:
     stackDps = (baseStackDpsFromCharAndVenomRanks + flatPoisonBonus) x (1 + dexCoreScale) x (1 + poison/elemental %) x (1 + venom tree poison %)
                x per-stack damage bonuses (Full Sacs, Eightfold Rot) x foe poison resist (after shred)
   Skill ranks change stacks applied per hit, bounces (Needle), duration, area, resist shred.
   r449: offensive poison below 30 stacks receives lowStack bonus; see data/poison-stacks.json. No secrets here. */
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
  function venomElem(e) {
    var TE = root.ABTreeElem, p = e && e.player;
    if (TE && TE.swapTree && p && p.tree && p.tree.elem) { var sw = TE.swapTree(p, "venom"); if (sw) return sw.to; }
    return "poison";
  }

  // ---- venom tree ranks: sum of the learned ranks of every Venom tree skill (incl. the Deep Rot class passive) ----
  function venomIds() {
    var out = [], all = D().skillTreesByClass || {}, st = all.briar_stalker;
    if (st) (st.trees || []).forEach(function (t) { if (t.id === "venom") { (t.nodes || []).forEach(function (n) { out.push(n.skill); }); if (t.classPassive) out.push(t.classPassive.skill); } });
    return out.length ? out : ["needle", "gall_shot", "spit", "long_bite", "miasma", "full_sacs", "fang_volley", "virulence", "thousandfold_venom", "deep_rot"];
  }
  function venomRanks(e) { var s = 0; venomIds().forEach(function (id) { s += treeRank(e, id); }); return s; }

  // ---- the unified stack ----
  function partsFor(e, el, barbedFlat) {
    var c = C(), sh = (e && e.sheet) || {}, p = (e && e.player) || {}, TU = D().tune || {};
    el = el || "poison";
    var mine = venomElem(e) === el;
    function vrk(id) { return mine ? treeRank(e, id) : 0; }
    var vr = isStalker(e) ? venomRanks(e) : 0;
    var base = num(c.baseDps, 5) + num(c.perLevel, 1.1) * Math.max(0, (p.level || 1) - 1) + num(c.perVenomRank, 0.6) * vr;
    var flatAvg = ((sh[el + "Min"] || 0) + Math.max(sh[el + "Min"] || 0, sh[el + "Max"] || 0)) / 2;
    var treeFlat = el === "phys" ? Math.min(flatAvg, sh.r442PhysFlat || 0) : Math.min(flatAvg, sh[el === "fire" ? "treeFireFlat" : el === "cold" ? "treeColdFlat" : el === "light" ? "treeLightFlat" : "treePoisonFlat"] || 0);
    if (el === "phys") { treeFlat = sh.r442PhysFlat || 0; }
    var flat = el === "phys" ? 0 : Math.max(0, flatAvg - treeFlat) * num(c.flatShare, 1);
    var dexCore = (isStalker(e) || p.classId === "salt_reaver") ? Math.max(0, sh.dex || 0) * num(TU.coreStatK, 0.001) : 0;
    var pct = Math.max(0, sh[el === "fire" ? "fireMult" : el === "cold" ? "coldMult" : el === "light" ? "lightMult" : el === "phys" ? "r442PhysMult" : "poisonMult"] || 0);
    var venomBonus = treeFlat * num(c.treeFlatShare, 0.5) / 100 + (isStalker(e) ? vrk("deep_rot") * num(c.deepRotPctPerRank, 1.5) / 100 : 0);
    var perStackBonus = 0;
    if (isStalker(e)) {
      perStackBonus += vrk("full_sacs") * num(c.fullSacsPctPerRank, 2) / 100;
      if (vrk("thousandfold_venom") > 0) perStackBonus += (num(c.eightfoldPct, 25) + num(c.eightfoldPctPerRank, 1.5) * (vrk("thousandfold_venom") - 1)) / 100;
    }
    /* vr remains the character's learned Venom ranks, as before. */
    var dps = (base + flat + (barbedFlat || 0)) * (1 + dexCore) * (1 + pct) * (1 + venomBonus) * (1 + perStackBonus);
    return { base: base, flat: flat, venomRanks: vr, dexCore: dexCore, pct: pct, venomBonus: venomBonus, perStackBonus: perStackBonus, dps: dps };
  }
  function parts(e) { return partsFor(e, "poison"); }
  /* Barbed Coat's poison belongs only to retaliation stacks, never to the player's own hits. */
  function barbedRank(e) {
    if (!e || !e.player) return 0;
    var sh = e.sheet;
    if (sh && sh.ranks) return Math.max(0, sh.ranks.barbed_coat || 0);
    return Math.max(0, (e.player.skills || {}).barbed_coat || 0);
  }
  function barbedElem(e) {
    var TE = root.ABTreeElem, p = e && e.player;
    var sw = TE && TE.swapSkill && p ? TE.swapSkill(p, "barbed_coat") : null;
    return sw ? sw.to : "poison";
  }
  function barbedFlat(e, rank) {
    var d = root.ABTree && ABTree.tools && ABTree.tools.skillDef ? ABTree.tools.skillDef("barbed_coat") : def("barbed_coat");
    d = d || def("barbed_coat");
    var v = d && d.params && d.params.retaliationPoison;
    if (!v || !(rank > 0)) return 0;
    return (Array.isArray(v) ? ((v[0] || 0) + (v[1] != null ? v[1] : v[0] || 0)) / 2 : v) * rank;
  }
  function barbedDps(e, el, rank) {
    var r = rank == null ? barbedRank(e) : rank;
    return partsFor(e, el || barbedElem(e), barbedFlat(e, r)).dps + htLifeBonus(e, r);
  }
  function barbedTip(e, d, rank) {
    if (!e || !e.sheet) return null;
    var r = Math.max(1, rank || 1), current = barbedRank(e), el = barbedElem(e);
    var th = Math.max(0, (e.sheet.thorns || 0) + (r - current) * (d.params.perRank.thorns || 0));
    var y = barbedDps(e, el, r), sec = durationFor(e, "barbed_coat", el);
    if (el === "phys") {
      y *= 1 + shredFor(e, null, "phys", [{}]) / 100;
      return "Enemies that hit you take " + fmt(th) + " thorns damage plus " + fmt(y * sec) + " physical damage.";
    }
    if (el === "poison") return "Enemies that hit you take " + fmt(th) + " thorns damage and are poisoned for " + fmt(y) + " poison damage per second for " + fmt(sec) + "s.";
    var name = { fire: "fire", cold: "cold", light: "lightning" }[el];
    return "Enemies that hit you take " + fmt(th) + " thorns damage and " + fmt(y) + " " + name + " damage per second for " + fmt(sec) + "s.";
  }
  // r449: stronger low stacks, unchanged at 30+. Every additional stack still increases total damage.
  function lowMul(n, el) {
    var L = C().lowStack;
    if (!L || n <= 0) return 1;
    var end = num(L.end, 30);
    if (n >= end) return 1;
    var w = num(L.weight, 0), x = n / end;
    var effective = (1 - w) * n + w * end * (1 - Math.pow(1 - x, num(L.power, 3)));
    return effective / n;
  }
  function rampExtra(a, count) {
    var L = C().lowStack;
    if (!L || !a || a._barbed || a._poisonStacks > 0 || a.source === "world") return 0;
    if ((L.rampSkills || []).indexOf(a.skill) < 0 || count >= num(L.rampBelow, 10)) return 0;
    return num(L.rampStacks, 0);
  }
  function lowLine(e, el, d) {
    var L = C().lowStack;
    if (!L) return "";
    var per = partsFor(e, el).dps;
    var vals = [1, 5, 10, num(L.end, 30)].map(function (n) {
      return n + (n === 1 ? " stack " : " stacks ") + fmt(per * n * lowMul(n, el));
    });
    return "Total " + ({poison:"poison",fire:"fire",cold:"cold",light:"lightning"}[el] || el) + " damage per second by stacks: " + vals.join(", ") + " (before enemy resist).";
  }
  function rampLine(d) {
    var L = C().lowStack;
    if (!L || !d || (L.rampSkills || []).indexOf(d.id) < 0) return "";
    return "+" + num(L.rampStacks, 0) + " extra stack per application while the foe has fewer than " + num(L.rampBelow, 10) + " stacks.";
  }

  function stackDps(e) { return parts(e).dps; }
  function durationFor(e, skillId, el) {
    var own = venomElem(e) === (el || "poison");
    var c = C(), d = num(c.baseDuration, 5.5) + (own ? treeRank(e, "long_bite") : 0) * 0.22; /* TTPC-307: 3 s -> 5.5 s (data baseDuration) */
    var sd = skillId && def(skillId), r = skillId ? Math.max(1, treeRank(e, skillId)) : 1;
    if (sd && sd.params && sd.params.poisonDur) d += sd.params.poisonDur * (r - 1);
    d += Math.max(0, ((e.sheet || {}).poisonDur || 0));
    return d;
  }
  function duration(e, skillId) { return durationFor(e, skillId, "poison"); }
  function capFor(e, el) { var c = C(), n = num(c.cap, 30); if (isStalker(e) && venomElem(e) === (el || "poison")) n += treeRank(e, "full_sacs") * num(c.fullSacsCapPerRank, 0.5) | 0; return Math.max(1, n); }
  function cap(e) { return capFor(e, "poison"); }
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
  function shredFor(e, m, el, list) {
    el = el || "poison";
    var c = C(), n = (list || (m && m._abPs) || []).length, s = n * num(c.shredPerStack, 1);
    if (isStalker(e) && venomElem(e) === el) {
      s += treeRank(e, "virulence") * num(c.nextHostShredPerRank, 0.5);
      if (treeRank(e, "thousandfold_venom") > 0) s += num(c.eightfoldShred, 10) + num(c.eightfoldShredPerRank, 0.5) * (treeRank(e, "thousandfold_venom") - 1);
    }
    return Math.min(num(c.shredCap, 60), s);
  }
  function shredOf(e, m) { return shredFor(e, m, "poison", null); }
  function resistMul(e, m) {
    var pen = (e.sheet && e.sheet.elemPen) || 0;
    var res = ((m && m.resist && m.resist.poison) || 0) - pen - shredOf(e, m);
    res = Math.min(75, Math.max(-100, res));
    return 1 - res / 100;
  }
  function tickIv(e) { return isStalker(e) && venomElem(e) === "poison" && treeRank(e, "thousandfold_venom") > 0 ? num(C().eightfoldTick, 0.3) : 0.5; }

  function refresh(e, m) {
    var list = m._abPs || [];
    if (!list.length) { m._abPs = null; if (m.poison && m.poison.stacks) m.poison = null; return; }
    var low = lowMul(list.length, "poison");
    var per = stackDps(e) * low * resistMul(e, m) * ((e.player && e.player.hexT > 0) ? 0.85 : 1);
    var sum = 0, tmax = 0;
    for (var i = 0; i < list.length; i++) {
      list[i].dps = list[i].barbed ? (barbedDps(e, "poison") + (list[i].r445Ref || 0)) * resistMul(e, m) * ((e.player && e.player.hexT > 0) ? 0.85 : 1) : per;
      sum += list[i].dps; tmax = Math.max(tmax, list[i].t);
    }
    var old = m.poison && m.poison.t > 0 ? m.poison : null;
    var iv = tickIv(e);
    m.poison = { dps: sum, t: tmax, tick: old && old.tick > 0 ? Math.min(old.tick, iv) : Math.min(0.4, iv), iv: iv, stacks: list.length, per: per };
    m._abPsOwner = e;
  }
  function add(e, m, a, legacyDps, legacyDur) {
    if (!m || m.dead) return;
    var list = m._abPs || (m._abPs = []);
    if (a && a.skill === "spit" && a.source !== "world") { spitApply(m); m._r442Spit = null; }
    var n = stacksFor(e, a), dur = duration(e, a && a.skill), mx = cap(e);
    /* TTPC-318: a Blighted foe takes extraStacks more poison stacks from every application */
    n += rampExtra(a, list.length);
    if (spitOn(m) && (!m._r442Spit || m._r442Spit === "poison")) { n += Math.max(0, num(spitCfg().extraStacks, 1)); root.ABPoison.stats.spitBonus += Math.max(0, num(spitCfg().extraStacks, 1)); }
    for (var i = 0; i < n; i++) list.push(a && a._barbed ? { t: dur, barbed: 1, r445Ref: a._r445Ref || 0 } : { t: dur });
    while (list.length > mx) { // over the cap: the stack closest to expiring goes
      var k = 0; for (var q = 1; q < list.length; q++) if (list[q].t < list[k].t) k = q; list.splice(k, 1);
    }
    refresh(e, m);
    root.ABPoison.stats.applied += n; root.ABPoison.stats.maxStacks = Math.max(root.ABPoison.stats.maxStacks, list.length);
  }
  function copyStacks(e, from, to, extra) {
    var src = (from && from._abPs) || []; if (!src.length || !to || to.dead) return 0;
    var list = to._abPs || (to._abPs = []), mx = cap(e);
    src.forEach(function (s) { list.push(s.barbed ? { t: s.t + (extra || 0), barbed: 1, r445Ref: s.r445Ref || 0 } : { t: s.t + (extra || 0) }); });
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
    if (t._r442Spit && t._r442Spit !== "poison") { t._abSpit = 0; t._r442Spit = null; return 0; }
    var c = spitCfg(), R = num(c.spreadRadius, 3.8), share = num(c.spreadStackShare, 0.5);
    var src = (t._abPs || []).slice(), give = src.length ? Math.max(1, Math.round(src.length * share)) : 0, n = 0;
    for (var i = 0; i < e.world.monsters.length; i++) {
      var m = e.world.monsters[i]; if (!m || m.dead || m === t || m.friendly) continue;
      if (Math.hypot(m.x - t.x, m.y - t.y) > R) continue;
      m._abSpit = num(c.duration, 6);
      if (give) {
        var list = m._abPs || (m._abPs = []), mx = cap(e);
        for (var k = 0; k < give; k++) list.push(src[k % src.length].barbed ? { t: src[k % src.length].t, barbed: 1, r445Ref: src[k % src.length].r445Ref || 0 } : { t: src[k % src.length].t });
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
      if (t._r442Spit && t._r442Spit !== "poison") return;
      spitSpread(e, t);
    } catch (x) { /* never break the kill path */ }
  }
  var spitBound = false;
  function bindSpit() { if (spitBound || !root.ABBus || !root.ABBus.on) return; spitBound = true; root.ABBus.on("combat:killed", onKilled); }
  if (root.document) { if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", bindSpit); else bindSpit(); }
  bindSpit();

  function tick(e, dt) {
    var w = e && e.world; if (!w || !on(e)) return;
    htTick(e, dt);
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
      var nsw = root.ABTreeElem && ABTreeElem.swapSkill ? ABTreeElem.swapSkill(e.player, "needle") : null;
      if (nsw) poisoned = ABTreeElem.hasStatus(e, m, nsw.to);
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
      out.push("Applies " + n + " poison stack" + (n === 1 ? "" : "s") + (id === "fang_volley" ? " per needle" : "") + ". 1 stack: " + fmt(per * lowMul(1)) + " poison damage per second for " + fmt(duration(e, id)) + "s (before enemy resist).");
      out.push(lowLine(e, "poison", d));
      if (rampLine(d)) out.push(rampLine(d));
      /* TTPC-307: compact breakdown (same real factors) so the phone pane fits without hiding lines */
      var fx = [];
      if (P.dexCore > 0) fx.push("Dexterity x" + fmt(1 + P.dexCore));
      if (P.pct > 0) fx.push("poison % x" + fmt(1 + P.pct));
      if (P.venomBonus > 0) fx.push("Venom tree x" + fmt(1 + P.venomBonus));
      if (P.perStackBonus > 0) fx.push("per-stack x" + fmt(1 + P.perStackBonus));
      out.push("Each stack/s at 30+ stacks: " + fmt(P.base) + " base + " + fmt(P.flat) + " flat poison" + (fx.length ? ", " + fx.join(", ") : "") + ". Venom ranks " + P.venomRanks + ". Cannot crit.");
    }
    if (id === "spit" && spitEnabled()) {
      var sc = spitCfg(), ex = Math.max(0, num(sc.extraStacks, 1));
      out.push((sc.name || "Blighted") + " for " + fmt(num(sc.duration, 6)) + "s: every poison hit on this foe adds " + ex + " extra stack" + (ex === 1 ? "" : "s") + ".");
      out.push("When a " + (sc.name || "Blighted") + " foe dies, the " + (sc.name || "Blighted").replace(/ed$/, "") + " spreads to foes within " + fmt(num(sc.spreadRadius, 3.8)) + " tiles with " + Math.round(num(sc.spreadStackShare, 0.5) * 100) + "% of its poison stacks.");
    }
    if (id === "needle") { var b = bouncesFor(r); out.push("Bounces to " + b + " more foe" + (b === 1 ? "" : "s") + " nearby, unpoisoned foes first (+1 bounce every 6 ranks)."); }
    if (id === "needle" || id === "spit" || id === "miasma" || id === "gall_shot") out.push("Poisoned foes lose " + fmt(num(C().shredPerStack, 1)) + "% Poison Resistance per stack" + (isStalker(e) && treeRank(e, "virulence") ? " plus " + fmt(treeRank(e, "virulence") * num(C().nextHostShredPerRank, 0.5)) + "% from The Next Host" : "") + ".");
    if (id === "virulence") out.push("Shred: poisoned foes lose " + fmt(treeRank(e, "virulence") * num(C().nextHostShredPerRank, 0.5)) + "% Poison Resistance (rank " + treeRank(e, "virulence") + ").");
    var ve = venomElem(e);
    var vi = ve === "poison" ? tickIv(e) : (isStalker(e) && treeRank(e, "thousandfold_venom") > 0 ? num(C().eightfoldTick, 0.3) : 0.5);
    if (id === "full_sacs") out.push("Each stack deals +" + fmt(treeRank(e, "full_sacs") * num(C().fullSacsPctPerRank, 2)) + "% damage. Stack cap " + capFor(e, ve) + ".");
    if (id === "thousandfold_venom") { var tr = treeRank(e, "thousandfold_venom"); out.push("Each stack deals +" + fmt(num(C().eightfoldPct, 25) + num(C().eightfoldPctPerRank, 1.5) * Math.max(0, tr - 1)) + "% damage and ticks every " + fmt(vi) + "s. Poisoned foes lose " + fmt(num(C().eightfoldShred, 10) + num(C().eightfoldShredPerRank, 0.5) * Math.max(0, tr - 1)) + "% Poison Resistance. Every poison source stacks up to " + capFor(e, ve) + " stacks without it."); }
    if (id === "long_bite") out.push("Poison lasts " + fmt(durationFor(e, null, ve)) + "s.");
    return out;
  }


  /* ---------- r445 Hide heal tank ---------- */
  function htDef(id) {
    var d = root.ABTree && ABTree.tools && ABTree.tools.skillDef ? ABTree.tools.skillDef(id) : null;
    return d || def(id);
  }
  function htP(id) { var d = htDef(id); return (d && d.params) || {}; }
  function htRank(e, id) {
    if (!e || !e.player) return 0;
    if (e.sheet && e.sheet.ranks) return Math.max(0, e.sheet.ranks[id] || 0);
    return Math.max(0, (e.player.skills || {})[id] || 0);
  }
  function htV(v, r) { return Array.isArray(v) ? (v[0] || 0) + Math.max(0, r - 1) * (v[1] || 0) : (+v || 0); }
  function htOn(e) { return !!(e && e.player && e.sheet && e.player.classId === "briar_stalker"); }
  var htStats = { healed: 0, bursts: 0, surges: 0, pulses: 0, pulls: 0 };
  function htLifeBonus(e, r) {
    var rank = r == null ? barbedRank(e) : r;
    return htOn(e) && rank > 0 ? Math.max(0, e.sheet.life || 0) * htV(htP("barbed_coat").lifePoisonPct, rank) / 100 : 0;
  }
  function htFoes(e, radius) {
    var p = e && e.player, w = e && e.world;
    if (!p || !w) return [];
    return (w.monsters || []).filter(function (m) {
      return m && !m.dead && !m.friendly && !(m.hp != null && m.hp <= 0) &&
        Math.hypot(m.x - p.x, m.y - p.y) <= radius + (m.radius || 0.3);
    });
  }
  function htAffected(e, m) {
    var el = barbedElem(e);
    if (el === "poison") return !!((m._abPs && m._abPs.length) || (m.poison && m.poison.t > 0));
    return !!((m._r442Stacks && m._r442Stacks[el] && m._r442Stacks[el].length) || (m._r442 && m._r442[el] > 0));
  }
  function htNow(e) { return +e.time || 0; }
  function htRing(e, radius) {
    e.effects = e.effects || [];
    e.effects.push({ type: "ring", x: e.player.x, y: e.player.y, radius: radius, t: 0.3, max: 0.3, color: "#b6e35a" });
  }
  function htHeal(e, amount) {
    var p = e && e.player;
    if (!p || p.dead || !(p.hp > 0) || !(amount > 0)) return 0;
    var before = p.hp;
    p.hp = Math.max(before, Math.min((e.sheet && e.sheet.life) || before, before + amount));
    htStats.healed += p.hp - before;
    return p.hp - before;
  }
  function htSoftHeal(e, raw) {
    if (!(raw > 0)) return 0;
    var p = e.player, pr = htP("soft_step"), now = htNow(e);
    var h = p._r445Heal || (p._r445Heal = []);
    h = p._r445Heal = h.filter(function (x) { return now >= x.t && now - x.t < 1 - 1e-9; });
    var used = h.reduce(function (s, x) { return s + x.v; }, 0);
    var cap = (e.sheet.life || 0) * num(pr.healSoftCapPct, 10) / 100;
    var full = Math.min(raw, Math.max(0, cap - used));
    h.push({ t: now, v: raw });
    return htHeal(e, full + (raw - full) * num(pr.healExcessPct, 25) / 100);
  }
  function htDot(e, m, packet) {
    var before = m.hp, H = root.ABTree && ABTree.tools && ABTree.tools.hooks();
    if (!H || !H.apply) return;
    H.apply(e, m, packet);
    if (root.ABR448 && m !== e.player) {
      var r448Poison = !(root.ABTreeElem && packet && packet._r448Other);
      if (r448Poison) root.ABR448.dot(e, m, Math.max(0, before - Math.max(0, m.hp)));
    }
    if (!htOn(e)) return;
    var r = htRank(e, "soft_step");
    if (r > 0) {
      var dealt = Math.max(0, before - Math.max(0, m.hp));
      htSoftHeal(e, dealt * htV(htP("soft_step").poisonHeal, r) / 100);
    }
  }
  function htThorns(e, taken) {
    var sh = e.sheet || {}, base = Math.max(0, sh.thorns || 0), r = htOn(e) ? barbedRank(e) : 0;
    if (!(r > 0)) return base;
    var pr = htP("barbed_coat");
    return base + (sh.life || 0) * htV(pr.lifeThornsPct, r) / 100 + Math.max(0, taken || 0) * htV(pr.takenThornsPct, r) / 100;
  }
  function htRetalKind(a) {
    return !!(a && a.sourceRef && a.source !== "player" && !a.sourceRef.friendly && (a.kind === "attack" || a.kind === "spell"));
  }
  function htTaunt(e, m, sec) {
    m._r445Taunt = htNow(e) + sec;
    m.state = "chase";
    m.aggro = Math.max(m.aggro || 0, 30);
  }
  function htIsTaunted(e, m) {
    return !!(m && m._r445Taunt != null && m._r445Taunt > htNow(e) && e.player && !e.player.dead && e.player.hp > 0);
  }
  function htApply(e, m, n, reflected) {
    var el = barbedElem(e), a = { source: "player", kind: "thorns", skill: "barbed_coat", _barbed: 1, _poisonStacks: n, _r445Ref: reflected || 0 };
    if (el === "poison") { add(e, m, a); return; }
    var TE = root.ABTreeElem; if (!TE) return;
    if (el === "phys") {
      var sec = durationFor(e, "barbed_coat", "phys"), sh = shredFor(e, m, "phys", [{}]);
      m._r442PhysPending = (m._r442PhysPending || 0) + (barbedDps(e, "phys") + (reflected || 0)) * (1 + sh / 100) * sec * n;
      TE.mark(e, m, "phys", sec);
      return;
    }
    TE.addStacks(e, m, el, a, n);
  }
  function htBurst(e) {
    var r = barbedRank(e), pr = htP("barbed_coat").burst;
    if (!r || !pr) return;
    var amount = (e.sheet.life || 0) * htV(pr.lifePct, r) / 100;
    var H = root.ABTree && ABTree.tools && ABTree.tools.hooks();
    htStats.bursts++;
    htRing(e, pr.radius);
    htFoes(e, pr.radius).forEach(function (m) {
      /* Send the immediate poison burst as a reflected hit, without applying an extra stack or triggering on-hit procs. */
      if (H && H.apply && amount > 0) H.apply(e, m, { phys: amount, kind: "thorns", source: "player", canMiss: false, canCrit: false, canLeech: false });
      if (!m.dead && m.hp > 0) htApply(e, m, pr.stacks || 1, 0);
    });
  }
  function htLost(e, lost) {
    if (!htOn(e) || !(lost > 0)) return;
    var p = e.player, max = e.sheet.life || 0;
    if (!(max > 0) || p.dead || !(p.hp > 0)) return;
    var ac = p._r445Loss || (p._r445Loss = {});
    [["barbed_coat", "burst"], ["ambusher", "surge"], ["antidote", "pulse"]].forEach(function (pair) {
      var id = pair[0], pr = htP(id)[pair[1]], r = htRank(e, id);
      if (!pr || !(r > 0)) { ac[id] = 0; return; }
      ac[id] = (ac[id] || 0) + lost / max * 100;
      var n = Math.floor((ac[id] + 1e-9) / pr.lossPct);
      if (n <= 0) return;
      ac[id] = Math.max(0, ac[id] - n * pr.lossPct);
      for (var k = 0; k < n && !p.dead && p.hp > 0; k++) {
        if (id === "barbed_coat") htBurst(e);
        else if (id === "ambusher") {
          htStats.surges++;
          p._r445Surge = { remaining: (p._r445Surge ? p._r445Surge.remaining : 0) + max * pr.healPct / 100, sec: pr.sec };
        } else {
          htStats.pulses++;
          htFoes(e, pr.radius).forEach(function (m) { htTaunt(e, m, pr.sec); });
          p._r445Guard = htNow(e) + pr.sec;
          htRing(e, pr.radius);
        }
      }
    });
  }
  function htReduce(e, a) {
    if (!htOn(e) || (a && a.bossTeleCap > 0)) return 0;
    var sum = 0, r = htRank(e, "ambusher"), ar = htRank(e, "antidote");
    if (r > 0) {
      var pr = htP("ambusher");
      var n = htFoes(e, pr.radius).filter(function (m) { return htAffected(e, m); }).length;
      sum += Math.min(pr.maxFoes, n) * htV(pr.reducePerFoe, r);
    }
    if (ar > 0 && e.player._r445Guard > htNow(e)) sum += htV(htP("antidote").pulse.reducePct, ar);
    return Math.min(50, sum);
  }
  function htCast(e, id, rank) {
    if (root.ABR448 && e) root.ABR448.cast(e, id);
    if (id !== "antidote" || !htOn(e)) return;
    var r = rank || htRank(e, id) || 1, pr = htP("antidote").hidePull, p = e.player;
    if (!pr) return;
    var H = root.ABTree && ABTree.tools && ABTree.tools.hooks(), affected = 0;
    htStats.pulls++;
    htFoes(e, pr.radius).forEach(function (m) {
      if (htAffected(e, m)) affected++;
      htTaunt(e, m, pr.tauntSec);
      var dx = p.x - m.x, dy = p.y - m.y, dist = Math.hypot(dx, dy);
      if (!m.boss && m.rank !== "boss" && dist > pr.stop && H && H.knock) {
        var step = dist - pr.stop;
        H.knock(e.world, m, dx / dist * step, dy / dist * step);
      }
    });
    htSoftHeal(e, (e.sheet.life || 0) * htV(pr.healPct, r) / 100 * Math.min(pr.maxFoes, affected));
    htRing(e, pr.radius);
  }
  function htTick(e, dt) {
    var p = e && e.player, s = p && p._r445Surge;
    if (!s || !(dt > 0)) return;
    if (p.dead || !(p.hp > 0)) { p._r445Surge = null; return; }
    var step = Math.min(dt, s.sec), amount = s.sec > 0 ? s.remaining * step / s.sec : s.remaining;
    htHeal(e, amount);
    s.remaining -= amount; s.sec -= step;
    if (s.sec <= 1e-9) p._r445Surge = null;
  }
  function htSheet(p, sheet) {
    if (!p || p.classId !== "briar_stalker" || !sheet) return;
    var r = Math.max(0, (sheet.ranks && sheet.ranks.soft_step) || (p.skills && p.skills.soft_step) || 0);
    var tr = htP("soft_step").trade;
    if (!(r > 0) || !tr) return;
    sheet.defense = Math.max(0, Math.round((sheet.defense || 0) * (1 - Math.min(90, tr.defensePerRank * r) / 100)));
    sheet.life = Math.round((sheet.life || 0) * (1 + tr.lifePerRank * r / 100));
  }
  var htGenerated = new Set();
  function htTips(e, d, rank, lines) {
    var result = htTips0(e, d, rank, lines);
    if (result !== lines && result) {
      if (htGenerated.size > 2000) htGenerated.clear();
      for (var gi = 0; gi < result.length; gi++) if (typeof result[gi] === "string") htGenerated.add(result[gi]);
    }
    return result;
  }
  function htTips0(e, d, rank, lines) {
    if (!e || !e.player || !e.sheet || !d) return lines;
    var id = d.id;
    if (["soft_step", "barbed_coat", "ambusher", "antidote"].indexOf(id) < 0) return lines;
    var r = Math.max(1, rank || 1), pr = d.params || {}, sh = e.sheet, el = barbedElem(e);
    var N = { poison: ["poison", "poisoned", "poison"], fire: ["fire", "burning", "burn"], cold: ["cold", "chilled", "chill"],
      light: ["lightning", "shocked", "shock"], phys: ["physical", "Bleeding", "Bleed"] }[el];
    var f = function (v) { return String(Math.round((+v || 0) * 100) / 100); };
    var life = sh.life || 0, cur = htRank(e, id), out = [];
    if (id === "soft_step") {
      var tr = pr.trade;
      var baseLife = life / (1 + tr.lifePerRank * cur / 100);
      var baseDef = (sh.defense || 0) / Math.max(0.1, 1 - Math.min(90, tr.defensePerRank * cur) / 100);
      var dp = Math.min(90, tr.defensePerRank * r), lp = tr.lifePerRank * r;
      out.push("Bitter vitality elixir, each rank: -" + f(tr.defensePerRank) + "% Defense and +" + f(tr.lifePerRank) + "% max life.");
      out.push("Rank " + r + ": -" + f(dp) + "% Defense (-" + f(Math.round(baseDef * dp / 100)) + ") and +" + f(lp) + "% max life (+" + f(Math.round(baseLife * lp / 100)) + ").");
      out.push("Feed on your own brew: your " + N[0] + " damage over time heals you for " + f(htV(pr.poisonHeal, r)) + "% of the damage dealt.");
      out.push("Healing from this and Ironbark Tincture above " + f(pr.healSoftCapPct) + "% of max life (" + f(Math.round(life * pr.healSoftCapPct / 100)) + ") per second is reduced to " + f(pr.healExcessPct) + "%.");
      return out;
    }
    if (id === "barbed_coat") {
      var th = Math.max(0, (sh.thorns || 0) + (r - cur) * ((pr.perRank && pr.perRank.thorns) || 0));
      var lifeT = htV(pr.lifeThornsPct, r), takenT = htV(pr.takenThornsPct, r);
      var y = barbedDps(e, el, r), sec = durationFor(e, "barbed_coat", el);
      var lp2 = htV(pr.lifePoisonPct, r), tp = htV(pr.takenPoisonPct, r);
      out.push((el === "poison" ? "Your toxic coating" : "Your alchemical coating") + " deals " + f(Math.round((th + life * lifeT / 100) * 10) / 10) + " thorns damage to enemies that hit you (" + f(Math.round(th * 10) / 10) + " + " + f(lifeT) + "% of max life), plus " + f(takenT) + "% of the life that hit took from you.");
      if (el === "phys") {
        var mul = (1 + shredFor(e, null, "phys", [{}]) / 100) * sec;
        out.push("The salve also deals " + f(Math.round(y * mul)) + " physical damage (including " + f(lp2) + "% of max life per second over " + f(sec) + "s), plus " + f(tp * mul) + "% of the life that hit took from you.");
      } else {
        out.push("The salve applies 1 " + N[2] + " stack for " + f(sec) + "s dealing " + f(Math.round(y * 10) / 10) + " " + N[0] + " damage per second (including " + f(lp2) + "% of max life per second), plus " + f(tp) + "% of the life that hit took from you per second.");
      }
      var b = pr.burst, bp = htV(b.lifePct, r);
      out.push("Every " + f(b.lossPct) + "% of max life lost: splash a " + N[0] + " flask. Enemies within " + f(b.radius) + " tiles take " + f(Math.round(life * bp / 100)) + " thorns damage (" + f(bp) + "% of max life) and receive " + f(b.stacks) + " " + N[2] + " stacks.");
      out.push("Quarry lasts " + f(pr.sigBoost.sec) + " seconds longer.");
      return out;
    }
    if (id === "ambusher") {
      var per = htV(pr.reducePerFoe, r);
      out.push("Numbing vapors: take " + f(per) + "% less damage for each " + N[1] + " enemy within " + f(pr.radius) + " tiles, up to " + f(pr.maxFoes) + " enemies (" + f(per * pr.maxFoes) + "%).");
      out.push("Boss wind-ups are not reduced.");
      out.push("Every " + f(pr.surge.lossPct) + "% of max life lost: quaff a healing draught to recover " + f(pr.surge.healPct) + "% of max life (" + f(Math.round(life * pr.surge.healPct / 100)) + ") over " + f(pr.surge.sec) + "s.");
      return out;
    }
    var a = pr.hidePull, p = pr.pulse, hp = htV(a.healPct, r);
    return (lines || []).concat([
      "Release a pungent vapor that pulls non-boss enemies within " + f(a.radius) + " tiles to you and taunts all enemies in that area for " + f(a.tauntSec) + "s.",
      "The tonic heals " + f(hp) + "% of max life (" + f(Math.round(life * hp / 100)) + ") for each " + N[1] + " enemy in that area, up to " + f(a.maxFoes) + " enemies.",
      "Every " + f(p.lossPct) + "% of max life lost: quaff a fortifying tincture. Its pulse taunts enemies within " + f(p.radius) + " tiles, and you take " + f(htV(p.reducePct, r)) + "% less damage for " + f(p.sec) + "s. Boss wind-ups are not reduced."
    ]);
  }

  root.ABPoison = { lowMul: lowMul, rampExtra: rampExtra, lowLine: lowLine, rampLine: rampLine, htThorns: htThorns, htRetalKind: htRetalKind, htApply: htApply, htLost: htLost, htReduce: htReduce, htCast: htCast, htSheet: htSheet, htTips: htTips, htGenerated: htGenerated, htDot: htDot, htIsTaunted: htIsTaunted, htAffected: htAffected, htStats: htStats, barbedRank: barbedRank, barbedElem: barbedElem, barbedDps: barbedDps, barbedTip: barbedTip, venomElem: venomElem, partsFor: partsFor, durationFor: durationFor, capFor: capFor, shredFor: shredFor, config: C, on: on, add: add, tick: tick, frame: frame, bounce: bounce, bouncesFor: bouncesFor, parts: parts, stackDps: stackDps, duration: duration, cap: cap,
    stacksFor: stacksFor, shredOf: shredOf, copyStacks: copyStacks, refresh: refresh, tipLines: tipLines, venomRanks: venomRanks,
    stacks: function (m) { return ((m && m._abPs) || []).length; },
    spitOn: spitOn, spitApply: spitApply, spitSpread: spitSpread, spitCfg: spitCfg,
    unifiedSkill: function (d) { return !!(d && d.params && d.params.poison && C().enabled !== false); }, stats: { applied: 0, maxStacks: 0, bounces: 0, spitApplied: 0, spitBonus: 0, spitSpreads: 0 } };
})(typeof window !== "undefined" ? window : self);
