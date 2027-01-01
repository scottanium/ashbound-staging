/* Ashbound v89a: generator / spender combat loop (launch blocker, Scott Dec 3-4 2026). Settings: data/genspend.json.
   - The first skill of every combat tree (the 1-point signature node) is that tree's generator. Support trees
     (genspend.trees.<id>.support) have none.
   - The big button (#btn-attack) casts generators. The player picks which generators are in the chain, in order
     (player.genChain, chosen in the Skills window). Each press / auto-repeat casts the next link: A, B, C, A ...
     No generator learned (or only support trees) = the big button is plain Strike, exactly as before.
   - Generators cost nothing and build the resource (player.mana; shown with the resource name). Spenders (every other
     active, the ultimate included) cost it. Spender cooldowns / costs / impact come from genspend.spender.skills.
   - The internal pool is still player.mana / sheet.mana, so mana affixes, uniques and tree effects keep working
     against the same pool size. Passive regen is scaled down (resource.regenMul). No save change (SAVE_VERSION 9);
     a saved bar that holds a generator is cleaned on load (fillBar), player.genChain is optional.
   - Mana potions: genspend.potion.manaMode (off | refill | legacy). v89c default is off: the slot is hidden, potions do not drop or appear at vendors, and leftover pots convert to gold on load.
   index.html hooks: Bt (cost), Ys (cooldown), Qs (cast: not-enough text, generator gain), Ol (big button),
   Re (postSheet), be (potion kind), plus ABTree.wrapCast (castMul), ABSkillBar.fill (spenders only), ABFlasks.use. */
(function (root) {
  "use strict";
  var H = null;                 // hooks from index.html (attach)
  var chainIdx = 0, lastGenAt = -1e9, cur = null, clock = 0;
  var api = { finalPool: function (p, s) { return finalPool(p, s); }, gains: 0, casts: 0, lastGen: null, lastLink: null, log: [] };

  function D() { return (root.ASHBOUND_DATA && root.ASHBOUND_DATA.genspend) || null; }
  function on() { var d = D(); return !!(d && d.enabled !== false); }
  function G() { return (D() && D().generator) || {}; }
  function S() { return (D() && D().spender) || {}; }
  function P() { return (D() && D().potion) || {}; }
  function R() { return (D() && D().resource) || {}; }
  /* v91q prototype (Scott Dec 12: "everything may as well cost zero"): data/genspend.json "economy". enabled false = the v91o numbers exactly. */
  function EC() { var d = D(), x = d && d.economy; return x && x.enabled ? x : null; }
  function num(v, d) { v = +v; return isFinite(v) ? v : d; }
  function txt(k, vars) {
    var s = ((D() && D().text) || {})[k]; if (s == null) s = k;
    for (var n in (vars || {})) s = s.split("{" + n + "}").join(String(vars[n]));
    return s;
  }
  function state() { return root.ASHBOUND && root.ASHBOUND.state; }
  function skillDef(id) { var s = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.skills) || []; for (var i = 0; i < s.length; i++) if (s[i] && s[i].id === id) return s[i]; return null; }
  function trees() { return root.ABTree || null; }
  function classTrees(p) {
    var T = trees(); if (!p || !T || !T.active || !T.active(p)) return [];
    var all = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.skillTreesByClass) || {}, out = [];
    var slots = (p.tree && p.tree.slots) || [];
    for (var i = 0; i < slots.length; i++) {
      var t = null;
      for (var c in all) { var f = ((all[c] && all[c].trees) || []).find(function (x) { return x.id === slots[i]; }); if (f) { t = f; break; } }
      if (t) out.push(t);
    }
    return out;
  }
  function treeCfg(id) { var t = D() && D().trees; return (t && t[id]) || {}; }
  function genOfTree(t) {
    if (!t) return null;
    var c = treeCfg(t.id);
    if (c.support) return null;
    if (c.generator) return c.generator;
    var n = (t.nodes || []).find(function (x) { return x.at === 1; }) || (t.nodes || [])[0];
    var d = n && skillDef(n.skill);
    return d && d.type === "active" ? n.skill : null;
  }
  // every generator id any class has (so bar / tooltip code can ask without a player)
  var allGenCache = null, allGenKey = null;
  function allGens() {
    var all = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.skillTreesByClass) || {};
    if (allGenCache && allGenKey === all) return allGenCache;
    var set = {};
    for (var c in all) for (var t of ((all[c] && all[c].trees) || [])) { var g = genOfTree(t); if (g) set[g] = t.id; }
    allGenCache = set; allGenKey = all; return set;
  }
  function isGen(id) { return on() && !!id && !!allGens()[id]; }
  function rankOf(p, id) {
    var st = state(), sh = st && st.player === p ? st.sheet : null;
    if (p && root.ABTree && root.ABTree.gearBlocked && root.ABTree.gearBlocked(p, id)) return 0;
    var r = sh && sh.ranks ? sh.ranks[id] : null;
    if (r == null) r = (p && p.skills && p.skills[id]) || 0;
    return r || 0;
  }
  // learned generators of this hero, in tree order
  function owned(p) {
    var out = [];
    /* TTPC-294 N-PlusSkillGeneratorEquipBug: a generator unlocked only by +Specific Skill gear (0 hard points) counts as owned,
       the same rule the Skills window uses to show + Chain (sheet.ranks / rankOf). */
    for (var t of classTrees(p)) { var g = genOfTree(t); if (g && (((p.skills && p.skills[g]) || 0) > 0 || rankOf(p, g) > 0)) out.push(g); }
    return out;
  }
  function chainMax() { return Math.max(1, Math.floor(num(G().chainMax, 3))); }
  // The chain the big button runs. player.genChain = the player's picks in order (saved; optional). Without picks (or
  // when none of the picks are learned), the generator of the tree with the most points is used on its own.
  function chain(p) {
    if (!on() || !p) return [];
    var own = owned(p); if (!own.length) return [];
    var picks = Array.isArray(p.genChain) ? p.genChain.filter(function (id, i, a) { return own.indexOf(id) >= 0 && a.indexOf(id) === i; }) : [];
    if (picks.length) return picks.slice(0, chainMax());
    var best = null, bestPts = -1;
    var bestTree = null;
    for (var t of classTrees(p)) { var g = genOfTree(t); if (!g || own.indexOf(g) < 0) continue; var pts = (p.tree.pts[t.id] || 0); if (pts > bestPts) { best = g; bestPts = pts; bestTree = t; } }
    /* v92x: a tree that borrows another tree's generator at 10+ points in it (generator.borrowFrom) keeps that borrowed generator on the big button */
    var bw = bestTree && (G().borrowFrom || {})[bestTree.id];
    if (bw && bw.length) { var ob = null, obPts = -1;
      for (var t2 of classTrees(p)) { var g2 = genOfTree(t2); if (!g2 || t2 === bestTree || bw.indexOf(t2.id) < 0 || own.indexOf(g2) < 0) continue; var p2 = (p.tree.pts[t2.id] || 0); if (p2 > obPts) { ob = g2; obPts = p2; } }
      if (ob && obPts >= num((G().borrowMinPts || {})[bestTree.id], 10)) return [ob]; }
    return best ? [best] : [];
  }
  function picked(p) { return !!(p && Array.isArray(p.genChain) && p.genChain.length); }
  // tap in the Skills window: add a generator to the end of the chain, or take it off
  function toggle(p, id) {
    if (!on() || !p || !isGen(id)) return { ok: false, reason: "bad" };
    if (owned(p).indexOf(id) < 0) return { ok: false, reason: "locked" };
    var c = picked(p) ? chain(p).slice() : chain(p).slice();
    var i = c.indexOf(id);
    if (i >= 0) { if (c.length === 1) return { ok: false, reason: "last", toast: txt("chainSingle", { pct: Math.round((num(G().singleDmgMul, 1) - 1) * 100) }) }; c.splice(i, 1); }
    else { if (c.length >= chainMax()) return { ok: false, reason: "full", toast: txt("chainFull", { n: chainMax() }) }; c.push(id); }
    p.genChain = c; chainIdx = 0;
    return { ok: true, chain: c.slice(), added: i < 0 };
  }
  function setChain(p, ids) { if (!p) return []; p.genChain = (ids || []).slice(0, chainMax()); chainIdx = 0; return chain(p); }
  function next(p) {
    var c = chain(p); if (!c.length) return null;
    if (clock - lastGenAt > num(G().chainResetSec, 2.5)) chainIdx = 0;
    if (chainIdx >= c.length) chainIdx = 0;
    return { id: c[chainIdx], idx: chainIdx, len: c.length, chain: c };
  }

  // ---- costs / cooldowns -------------------------------------------------------------------------------------------
  function spCfg(id) { var s = S().skills || {}; return s[id] || {}; }
  function cost(def, rank, legacy) {
    if (!on() || !def) return legacy;
    if (isGen(def.id)) return 0;
    var xf = EC();
    if (xf && xf.flat && xf.flat.enabled) { /* v91r clean slate: flat per-skill costs, no legacy mana math. flat.skills[id] wins, else the tier by the skill's own cooldown */
      var fc = (xf.flat.skills || {})[def.id];
      if (fc == null) { var cd = baseCd(def), T = xf.flat.tiers || [[3.5, 25], [9, 40], [999, 60]]; for (var ti = 0; ti < T.length; ti++) if (cd <= T[ti][0]) { fc = T[ti][1]; break; } }
      return fc * num(spCfg(def.id).flatMul, 1);
    }
    var k = num(S().costMul, 1) * num(spCfg(def.id).costMul, 1);
    var c = spCfg(def.id).cost;
    if (Array.isArray(c)) legacy = Math.round((c[0] + Math.max(0, (rank || 1) - 1) * (c[1] || 0)) * 10) / 10;
    return Math.round(legacy * k * 10) / 10;
  }
  function baseCd(def) {
    if (!def) return 0.4;
    if (on()) { var c = spCfg(def.id).cooldown; if (c != null) return +c; }
    return def.cooldown || 0.4;
  }
  function impact(id) { if (!on() || isGen(id)) return 1; var x = EC(); return Math.round(num(spCfg(id).impact, 1) * (x ? num(x.impactMul, 1) * num((x.impactMulByClass || {})[(state() && state().player && state().player.classId) || ""], 1) : 1) * 1000) / 1000; }
  // per-cast damage multiplier (ABTree.wrapCast): generator scale + single / chain-complete bonus, or spender impact
  function castMul(e, def) {
    if (!on() || !def) return 1;
    if (!isGen(def.id)) return impact(def.id);
    var g = G(), m = baseMul(e && e.player, def.id);
    var link = cur && cur.id === def.id ? cur : null;
    var len = link ? link.len : chain(e && e.player).length;
    if (len <= 1) m *= num(g.singleDmgMul, 1);
    else if (link && link.idx === len - 1) m *= num(g.chainDoneDmgMul, 1);
    return m;
  }
  // generator base damage scale: a number, or a rank curve {"10":a,"17":b,"20":c} (piecewise linear by the
  // generator's rank, flat past the ends). Curves let a generator that a tree capstone supercharges stay in budget.
  function baseMul(p, id) {
    var v = (G().dmgMul || {})[id];
    if (v == null) return 1;
    if (typeof v !== "object") return num(v, 1);
    var r = rankOf(p, id) || 1, ks = Object.keys(v).map(Number).filter(isFinite).sort(function (a, b) { return a - b; });
    if (!ks.length) return 1;
    if (r <= ks[0]) return num(v[ks[0]], 1);
    for (var i = 1; i < ks.length; i++) if (r <= ks[i]) {
      var a = ks[i - 1], b = ks[i], t = (r - a) / (b - a);
      return num(v[a], 1) + (num(v[b], 1) - num(v[a], 1)) * t;
    }
    return num(v[ks[ks.length - 1]], 1);
  }
  /* v90w: the per-cast scale a skill gets at its own spot in the chain (for "Hits for" and the popup): generator scale x single /
     last-link bonus, or the spender impact. A generator that is not in the chain is treated as a middle link. */
  function castMulAt(e, def) {
    if (!on() || !def) return 1; if (!isGen(def.id)) return impact(def.id);
    var c = chain(e && e.player), i = c.indexOf(def.id);
    return castMulOf(e, def, { id: def.id, idx: i < 0 ? 0 : i, len: i < 0 ? Math.max(2, c.length) : c.length });
  }
  function castParts(e, def) {
    if (!on() || !def) return [];
    if (!isGen(def.id)) { var im = impact(def.id); return Math.abs(im - 1) > 0.001 ? [{ id: "impact", k: im }] : []; }
    var g = G(), o = [], b = baseMul(e && e.player, def.id), c = chain(e && e.player), i = c.indexOf(def.id), len = c.length;
    if (Math.abs(b - 1) > 0.001) o.push({ id: "genScale", k: b });
    if (len <= 1) { if (num(g.singleDmgMul, 1) !== 1) o.push({ id: "single", k: num(g.singleDmgMul, 1) }); }
    else if (i === len - 1 && num(g.chainDoneDmgMul, 1) !== 1) o.push({ id: "lastLink", k: num(g.chainDoneDmgMul, 1) });
    return o;
  }
  function castMulOf(e, def, lk) { var save = cur; cur = lk; try { return castMul(e, def); } finally { cur = save; } }
  function legacyCost(def, rank) { return def && def.mana ? Math.round((def.mana[0] + Math.max(0, rank - 1) * def.mana[1]) * 10) / 10 : 0; }
  // gain per generator cast = gain [base, perRank] at the generator's rank x gainMul x that generator's own gainMul
  function gainOfRank(def, rank) {
    var g = G(), gv = g.gain || [5, 0.25], r = Math.max(1, rank || 1);
    var n = (gv[0] + (r - 1) * (gv[1] || 0)) * num(g.gainMul, 2) * num((g.gainMulBy || {})[def.id], 1);
    var x = EC(), gx = x && x.gain, st = state(), ref = st && st.sheet ? st.sheet.manaRef : 0;
    /* v91q: with economy.gain on, one generator cast builds a share of the hero's average spender cost (sheet.manaRef): fracOfRefCost, or fracBy[id].
       Costs grow with rank and level, so generators keep pace with them and a spender always costs the same number of generator casts. */
    if (gx && gx.mode === "flat") n = num((gx.by || {})[def.id], num(gx.flat, 20)); /* v91r: one generator cast = a flat share of the pool (flat 20 of 100), the same at every level and attack speed */
    else if (gx && gx.mode === "demand" && st && st.sheet && st.sheet.manaDemand > 0) /* a cast builds ratio x (what the bar spends per second) x the seconds one cast takes: generators refill ratio of a full rotation, whatever the attack speed or level */
      n = num((gx.ratioBy || {})[def.id], num(gx.ratio, 0.9)) * st.sheet.manaDemand * period({ sheet: st.sheet }, def);
    else if (gx && ref > 0) n = ref * num((gx.fracBy || {})[def.id], num(gx.fracOfRefCost, 0.26));
    return Math.round(Math.max(num(g.gainMin, 0), n) * 10) / 10;
  }
  function gainOf(p, id, link) {
    var def = skillDef(id); if (!def) return 0;
    var g = G(), n = gainOfRank(def, rankOf(p, id));
    if (link && link.len > 1 && link.idx === link.len - 1) n *= num(g.chainDoneGainMul, 1);
    var x = EC(), lb = x && x.lowBoost, st = state();
    if (lb && st && st.sheet && st.player && (st.player.mana || 0) < num(lb.below, 0) * (st.sheet.mana || 1)) n *= num(lb.mul, 1);
    return Math.round(n * 10) / 10;
  }
  function foeNear(e) {
    var p = e.player, r = num(R().gainRange, 8);
    return ((e.world && e.world.monsters) || []).some(function (m) { return m && !m.dead && !m.friendly && Math.hypot(m.x - p.x, m.y - p.y) <= r + (m.radius || 0.3); });
  }
  function gain(e, id, link) {
    if (!on() || !e || !e.player || !e.sheet) return 0;
    if (!foeNear(e)) return 0;
    var p = e.player, n = gainOf(p, id, link), before = p.mana || 0, xg = EC();
    if (xg && xg.genCap) { var gg = Math.min(n, gbucket); gbucket -= gg; n = gg; } /* v91r option: generators together can build at most genCap.perSec Focus per second (burst = burstSec of it) */
    p.mana = Math.min(e.sheet.mana || 0, before + n);
    var got = p.mana - before; api.gains += got; api.gainsRaw = (api.gainsRaw || 0) + n; return got;
  }
  // Qs (a generator cast another way: tests, hotkeys) still builds the resource
  function afterCast(e, def) { if (on() && def && isGen(def.id) && !cur) gain(e, def.id, null); }

  // ---- big button ---------------------------------------------------------------------------------------------------
  function iasSpellGen(e, def) { var p = root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.player; return !!(p && p.classId === "briar_stalker" && def && !def.usesWeapon && (def.branch === "venom" || def.branch === "snare")); }
  function iasFactorOf(sh) { sh = sh || {}; var w = sh.weapon && +sh.weapon.aps > 0 ? +sh.weapon.aps : 1.15; var TU = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.tune) || {}, gm = +TU.playerApsMul > 0 ? +TU.playerApsMul : 1; return +sh.aps > 0 ? Math.max(0.05, +sh.aps / w / gm) : 1; }
  function period(e, def) {
    var g = G();
    var t = def.usesWeapon ? (root.ABFeel && ABFeel.attackPeriod ? ABFeel.attackPeriod(e.sheet.aps) : 1 / (e.sheet.aps || 1))
      : (iasSpellGen(e, def) ? Math.max(0.22, num(g.spellPeriod, 0.62) / iasFactorOf(e.sheet)) /* TTPC-295: Stalker Venom / Snare generators repeat at Attack Speed */
      : Math.max(0.22, num(g.spellPeriod, 0.62) * (100 / (100 + Math.max(0, e.sheet.fcr || 0) * 0.85))));
    return Math.max(num(g.minPeriod, 0.2), t);
  }
  function reachOf(e, def) {
    var pr = def.params || {};
    if (def.behavior === "melee" || def.behavior === "dash") return (pr.range || 1.3) + (def.behavior === "dash" ? (Array.isArray(pr.distance) ? pr.distance[0] : (pr.distance || 0)) : 0);
    if (def.behavior === "projectile") return pr.range || 7;
    var rb = (G().reach || {})[def.id]; if (rb > 0) return rb; /* v92x: a generator whose hit lands around its servants (Whistle) builds Focus out to this reach */
    if (pr.radius != null) return Array.isArray(pr.radius) ? pr.radius[0] : pr.radius;
    return pr.range || 3;
  }
  // v92a: reach of the generator the big button would cast next (tiles from the hero; melee flag), or null when no generator is learned. js/ab-automove.js uses it as "in range".
  function reachNow(e) {
    if (!on() || !H || !e || !e.player || !e.sheet) return null;
    var lk = next(e.player); if (!lk) return null;
    var def = H.skill(lk.id); if (!def) return null;
    var rank = (e.sheet.ranks && e.sheet.ranks[lk.id]) || 0; if (rank <= 0) return null;
    return { id: lk.id, reach: reachOf(e, def), melee: def.behavior === "melee", behavior: def.behavior };
  }
  /* r465: generator approaches started by the big button end when the stick is pushed, like Spit's queued approach (ABTarget.dropPend). */
  var genChases = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function steering(e) {
    var f = root.ABFeel && ABFeel.move ? ABFeel.move() : null, dz = (f && f.deadzone) || 0.18;
    return !!(e && e.input && Math.hypot(e.input.x || 0, e.input.y || 0) > dz);
  }
  function markChase(p) { if (genChases && p) genChases.set(p, p.targetId); }
  function ownsChase(p) { return !!(genChases && p && p.focusAttack && genChases.has(p)); }
  function clearChase(p) { if (genChases && p) genChases.delete(p); }
  function cancelChase(e) {
    var p = e && e.player; if (!p || !p.focusAttack) { clearChase(p); return false; }
    if (!ownsChase(p) || !steering(e)) return false;
    var uid = genChases.get(p);
    p.focusAttack = false;
    if (p.walkTo && p.walkTo.monsterUid != null && p.walkTo.monsterUid === uid) p.walkTo = null;
    clearChase(p);
    return true;
  }
  // true when the big button would attack now instead of walking toward a foe
  function firesInPlace(e) {
    if (!e || !e.player || !e.world) return false;
    var p = e.player;
    var g = reachNow(e);
    if (!g) return true;
    var def = H && H.skill(g.id); if (!def) return false;
    var reach = g.reach, mons = e.world.monsters || [];
    var LKf = root.ABTarget && ABTarget.lockedFoe ? ABTarget.lockedFoe(e) : null;
    function hit(m) { return !m.dead && !m.friendly && Math.hypot(m.x - p.x, m.y - p.y) <= reach + (m.radius || 0.3) && (!H.los || H.los(e.world, p, m)); }
    if (LKf) {
      if (hit(LKf)) return true;
      if (steering(e) && (e.input.attack || e.input.attackLatch)) return true;
      var trap = def.behavior === "trap" || def.behavior === "tree_tripwire" || def.behavior === "tree_bramble_bed";
      if (trap) return Math.hypot((e.input && e.input.x) || 0, (e.input && e.input.y) || 0) > 0.18 || Math.hypot(LKf.x - p.x, LKf.y - p.y) <= ((ABTarget.cfg().acquireTiles || 7) + (LKf.radius || 0.3));
      return false;
    }
    if (mons.some(hit)) return true;
    if (steering(e) && (e.input.attack || e.input.attackLatch)) return true;
    if (g.melee && H.near && H.near(num(G().chaseRange, 7.5))) return false;
    return !!(e.input.attack || e.input.attackLatch);
  }
  // called from Ol() once the attack timer is ready. Returns true when the big button is a generator button (handled).
  function strikeStep(e) {
    if (!on() || !H || !e || !e.player || !e.sheet) return false;
    var p = e.player, lk = next(p); if (!lk) return false;
    var def = H.skill(lk.id); if (!def) return false;
    var rank = (e.sheet.ranks && e.sheet.ranks[lk.id]) || 0; if (rank <= 0) return false;
    var reach = reachOf(e, def), melee = def.behavior === "melee";
    var mons = (e.world && e.world.monsters) || [];
    var inReach = mons.some(function (m) { return !m.dead && !m.friendly && Math.hypot(m.x - p.x, m.y - p.y) <= reach + (m.radius || 0.3) && (!H.los || H.los(e.world, p, m)); });
    var LKf = root.ABTarget && ABTarget.lockedFoe ? ABTarget.lockedFoe(e) : null;   // v93h: a drag-locked foe: hit it, or walk to it (never swing at a nearer one instead)
    if (LKf) {
      inReach = Math.hypot(LKf.x - p.x, LKf.y - p.y) <= reach + (LKf.radius || 0.3) && (!H.los || H.los(e.world, p, LKf));
      /* r337: a trap generator (Thorn Snare) drops its snare ON the locked foe (index.html r337 aim), so it places it from where you stand
         while you steer with the stick or the foe is within ABTarget acquireTiles, instead of walking / refusing to place while kiting. */
      var trapPlace = (def.behavior === "trap" || def.behavior === "tree_tripwire" || def.behavior === "tree_bramble_bed") && (Math.hypot((e.input && e.input.x) || 0, (e.input && e.input.y) || 0) > 0.18 || Math.hypot(LKf.x - p.x, LKf.y - p.y) <= ((ABTarget.cfg().acquireTiles || 7) + (LKf.radius || 0.3)));
      if (!inReach && !trapPlace && !(steering(e) && (e.input.attack || e.input.attackLatch))) { p.targetId = LKf.uid; p.focusAttack = true; markChase(p); p.walkTo || (p.walkTo = { x: LKf.x, y: LKf.y, monsterUid: LKf.uid }); p.attackTimer = 0.12; e.input.attackLatch = false; return true; }
    }
    if (!inReach && melee && !(steering(e) && (e.input.attack || e.input.attackLatch))) {
      var far = H.near ? H.near(num(G().chaseRange, 7.5)) : null;
      if (far) { p.targetId = far.uid; p.focusAttack = true; markChase(p); p.walkTo || (p.walkTo = { x: far.x, y: far.y, monsterUid: far.uid }); p.attackTimer = 0.18; e.input.attackLatch = false; return true; }
    }
    if (!(e.input.attack || e.input.attackLatch) && !inReach) { // tapped foe out of reach: keep walking, do not swing at air
      p.attackTimer = 0.12; return true;
    }
    if (H.aim) H.aim(e, def);
    cur = lk;
    try { H.cast(e, def, rank); } finally { cur = null; }
    if (inReach) gainAfter(e, lk); 
    api.casts++; api.lastGen = lk.id; api.lastLink = { idx: lk.idx, len: lk.len };
    api.log.push({ id: lk.id, idx: lk.idx, len: lk.len, mul: +castMulOf(e, def, lk).toFixed(3) }); if (api.log.length > 40) api.log.shift();
    lastGenAt = clock; chainIdx = (lk.idx + 1) % lk.len;
    p.attackTimer = period(e, def);
    e.input.attackLatch = false;
    if (p.progress && p.progress.seen) { p.progress.seen.steps = p.progress.seen.steps || {}; p.progress.seen.steps.strike = true; }
    var el = def.params && (def.params.light ? "holy" : def.params.poison ? "poison" : def.params.cold ? "cold" : def.params.fire ? "fire" : "phys");
    e.sfx && e.sfx.push(el || "phys");
    e.ui && (e.ui.rev += 1);
    return true;
  }
  // plain Strike (no generator learned, or only support trees): builds a little resource so a support-only build is
  // never stuck. strike.gain = [base, perRank] at the rank of your highest tree (round(min(pts,40)/2), like skill ranks).
  function strikeGainOf(p) {
    var st = G().strike || {}, gv = st.gain || [5, 0.25], hi = 0;
    if (p && p.tree && p.tree.pts) for (var k in p.tree.pts) hi = Math.max(hi, p.tree.pts[k] || 0);
    var rank = Math.max(1, Math.min(20, Math.round(Math.min(hi, 40) / 2)));
    var x2 = EC(), gx2 = x2 && x2.gain, s2 = state(), ref2 = s2 && s2.sheet ? s2.sheet.manaRef : 0;
    if (gx2 && gx2.mode === "flat") return num(gx2.flat, 20);
    if (gx2 && ref2 > 0) return Math.round(ref2 * num(gx2.fracOfRefCost, 0.26) * 10) / 10;
    return Math.round((gv[0] + (rank - 1) * (gv[1] || 0)) * num(st.gainMul, num(G().gainMul, 2)) * 10) / 10;
  }
  function strikeHit(e) {
    if (!on() || !e || !e.player || !e.sheet || chain(e.player).length) return 0;
    if (!foeNear(e)) return 0;
    var p = e.player, before = p.mana || 0;
    p.mana = Math.min(e.sheet.mana || 0, before + strikeGainOf(p));
    api.gains += p.mana - before; api.gainsRaw = (api.gainsRaw || 0) + strikeGainOf(p); return p.mana - before;
  }
  function gainAfter(e, lk) { var save = cur; cur = lk; try { gain(e, lk.id, lk); } finally { cur = save; } }
  function tick(dt) {
    clock += dt || 0;
    if (root.ABUltToggle && root.ABUltToggle.tick) root.ABUltToggle.tick(dt || 0); /* v91u: passive-ultimate toggle drain + ramp */
    var x = EC(); if (x && x.genCap) { var gc = num(x.genCap.perSec, 1e9); gbucket = Math.min(Math.max(0, num(x.genCap.burstSec, 1.5)) * gc, gbucket + gc * (dt || 0)); }
    if (x && x.other) { var cap = num(x.other.capPerSec, 1e9), burst = Math.max(0, num(x.other.burstSec, 3)) * cap; bucket = Math.min(burst, bucket + cap * (dt || 0)); }
  }
  /* v91q: every Focus inflow that is NOT a generator cast or passive regen (Heat Draw, Focus per kill, kindled / Kept Hum / sigil gains, Focus stolen per hit) goes through here.
     A token bucket (other.capPerSec, other.burstSec) means those sources together can never out-earn the generators; economy off = full amount. */
  var gbucket = 1e9, bucket = 1e9, otherGiven = 0, otherAsked = 0;
  function give(e, amount, src) {
    var x = EC(); amount = +amount || 0;
    if (!x || !x.other || amount <= 0) return amount;
    var mul = num((x.other.srcMul || {})[src], 1), ask = amount * mul, got = Math.min(ask, bucket);
    bucket -= got; otherAsked += ask; otherGiven += got; api.otherGiven = otherGiven; api.otherAsked = otherAsked;
    return got;
  }

  // ---- sheet / bar / potions ----------------------------------------------------------------------------------------
  function postSheet(p, sheet) {
    if (!on() || !sheet) return sheet;
    sheet.manaRegenRaw = sheet.manaRegen;
    sheet.manaRegen = (sheet.manaRegen || 0) * num(R().regenMul, 1);
    var x = EC();
    if (x) {
      /* v91q: Energy -> regen knob. The vanilla sheet adds ene x 0.03 Focus/s (before regenMul); regen.energyMul scales just that part (0 = Energy no longer regenerates Focus) */
      if (x.regen && x.regen.energyMul != null) {
        var ep = num(x.regen.energyPer, 0.03) * (sheet.ene || 0);
        sheet.manaRegen = Math.max(0, sheet.manaRegenRaw - ep * (1 - num(x.regen.energyMul, 1))) * num(R().regenMul, 1);
      }
      if (x.regen && x.regen.base != null) { /* v91r: regen = base + gear / tree "+Focus per second" (as printed) + Energy x energyPer x energyMul (0 = Energy gives none) */
        var rr = sheet.manaRegenRaw - 0.75 - 0.03 * (sheet.ene || 0), eg = num(x.regen.energyPer, 0.03) * (sheet.ene || 0) * num(x.regen.energyMul, 0);
        sheet.manaRegen = Math.max(0, num(x.regen.base, 0.3) + Math.max(0, rr) + eg) * num(R().regenMul, 1);
      }
      if (x.regen && x.regen.fixed != null) sheet.manaRegen = num(x.regen.fixed, 0);
      if (x.regenCapPerSec != null) sheet.manaRegen = Math.min(sheet.manaRegen, num(x.regenCapPerSec, 1e9));
      var pc = x.pool, ref = (pc || (x.gain && x.gain.mode === "demand")) ? refCost(p, sheet) : 0;
      sheet.manaRef = ref; if (x.gain && x.gain.mode === "demand") sheet.manaDemand = barDemand(p, sheet);
      if (pc && (ref > 0 || pc.mode === "fixed")) { /* pool = a band measured in casts of this hero's own spenders: raw Focus (Energy, level, gear) moves it inside the band only */
        var lo = num(pc.minCasts, 4) * ref, hi = num(pc.maxCasts, 7) * ref, raw = sheet.mana || 0;
        sheet.manaRaw = raw; sheet.manaRef = ref;
        if (x.gain && x.gain.mode === "demand") sheet.manaDemand = barDemand(p, sheet);
        sheet.mana = Math.round(raw <= lo ? lo : lo + (hi - lo) * (1 - Math.exp(-(raw - lo) / (num(pc.softCasts, 8) * ref))));
        /* v91q: mode "energy": the pool is minCasts of your own spenders plus up to (maxCasts - minCasts) more, earned only by Energy (casts = min + (max-min) x (1 - e^(-Energy / energyHalf))). Gear / tree flat Focus no longer sets the pool. */
        if (pc.mode === "fixed") { /* v91r: the pool is a flat number. Energy, level, paragon and %Focus do nothing; flat "+Focus" from gear and trees adds 1:1 up to gearCap */
          var gm = sheet.mods && sheet.mods.mana || 0;
          sheet.mana = Math.round(num(pc.fixed, 100) + Math.max(0, Math.min(num(pc.gearCap, 0), gm)));
        }
        if (pc.mode === "energy") { var f = 1 - Math.exp(-Math.max(0, sheet.ene || 0) / num(pc.energyHalf, 600)); sheet.mana = Math.round((num(pc.minCasts, 3) + (num(pc.maxCasts, 5) - num(pc.minCasts, 3)) * f) * ref); }
      }
    }
    sheet.genspend = true;
    return sheet;
  }
  /* v91u: the Focus pool the sheet will end up with. ABTree.postSheet (tree kits) runs BEFORE ABGen.postSheet, so a tree effect that scales with max Focus
     (The Live Bell) must ask here instead of reading the legacy Energy pool still on the sheet at that point. */
  function finalPool(p, sheet) {
    var x = EC(), pc = x && x.pool; if (!on() || !pc || pc.mode !== "fixed") return (sheet && sheet.mana) || 0;
    var gm = sheet && sheet.mods && sheet.mods.mana || 0;
    return Math.round(num(pc.fixed, 100) + Math.max(0, Math.min(num(pc.gearCap, 0), gm)));
  }
  // the average Focus cost of this hero's spenders (bar skills + the active ultimate): the yardstick for the pool band
  function refCost(p, sheet) {
    var ids = ((p && p.bar) || []).filter(Boolean).slice(), T = trees();
    if (T && T.ultOf) { var u = T.ultOf(p); if (u && ids.indexOf(u) < 0) ids.push(u); }
    var s = 0, n = 0;
    for (var i = 0; i < ids.length; i++) {
      var d = skillDef(ids[i]); if (!d || d.type !== "active" || isGen(d.id)) continue;
      var r = (sheet && sheet.ranks && sheet.ranks[d.id]) || (p.skills && p.skills[d.id]) || 1, c = cost(d, r, legacyCost(d, r));
      if (c > 0) { s += c; n++; }
    }
    return n ? s / n : 0;
  }
  // v91q: what this hero's spenders cost per second when every one is cast on cooldown: sum of cost / cooldown over the bar and the active ultimate
  function barDemand(p, sheet) {
    var ids = ((p && p.bar) || []).filter(Boolean).slice(), T = trees(), s = 0;
    if (T && T.ultOf) { var u = T.ultOf(p); if (u && ids.indexOf(u) < 0) ids.push(u); }
    var fcr = (sheet && sheet.fcr) || 0, cdr = (sheet && sheet.cdr) || 0;
    for (var i = 0; i < ids.length; i++) {
      var d = skillDef(ids[i]); if (!d || d.type !== "active" || isGen(d.id)) continue;
      var r = (sheet && sheet.ranks && sheet.ranks[d.id]) || (p.skills && p.skills[d.id]) || 1, c = cost(d, r, legacyCost(d, r));
      var cd = Math.max(0.5, baseCd(d) * (1 - Math.min(75, Math.max(0, cdr)) / 100)); /* v94b N-FcrSplit: CDR is universal; FCR no longer shrinks cooldowns */
      if (c > 0) s += c / cd;
    }
    return s;
  }
  /* v91r: Focus stolen per hit. Vanilla = damage x leech fraction (thousands of Focus on a 100 pool); with the economy on it is leech fraction x max Focus per hit (3% = 3 Focus), then shares the other-inflow cap */
  function leech(dmg, frac, sheet) { var x = EC(); if (!x || !x.leechOfMax) return (dmg || 0) * (frac || 0); return (frac || 0) * ((sheet && sheet.mana) || 0); }
  function barOk(id) { return !isGen(id); }
  function cleanBar(p) {
    if (!on() || !p) return false;
    var ch = false;
    if (Array.isArray(p.bar)) for (var i = 0; i < p.bar.length; i++) if (p.bar[i] && isGen(p.bar[i])) { p.bar[i] = null; ch = true; }
    if (Array.isArray(p.barMemory)) for (var j = 0; j < p.barMemory.length; j++) if (p.barMemory[j] && isGen(p.barMemory[j])) p.barMemory[j] = null;
    return ch;
  }
  function potMode() { return on() ? (P().manaMode || "refill") : "legacy"; }
  function manaPotsOn() { return potMode() !== "off"; }
  /* v89c: 'off' does not rewrite mana pots as health. Callers must skip a null kind (no drop, no vendor row). */
  function potionKind(kind) { return kind === "mana" && potMode() === "off" ? null : kind; }
  // ABFlasks.use for the blue potion; returns null to fall back to the legacy heal
  function potionUse(player, sheet, it, n, b, idx) {
    var m = potMode();
    if (m === "legacy") return null;
    if (m === "off") return { ok: false, reason: "off" };
    var cd = player.flaskCd || (player.flaskCd = { life: 0, mana: 0 });
    if (cd.mana > 0) return { ok: false, reason: "cooldown", left: cd.mana };
    var amt = Math.round((sheet.mana || 0) * num(P().refillPct, 0.6));
    var before = player.mana || 0;
    player.mana = Math.min(sheet.mana || 0, before + amt);
    if (player.flaskHot) player.flaskHot.mana = { left: 0, perSec: 0, overSec: 0 };
    cd.mana = num(P().cooldownSec, 20);
    it.charges = n - 1; if (it.charges <= 0) b[idx] = null;
    return { ok: true, kind: "mana", amount: Math.round(player.mana - before), instant: Math.round(player.mana - before), over: 0, overSec: 0, refill: true };
  }

  // ---- text ---------------------------------------------------------------------------------------------------------
  function resName() { return txt("resource"); }
  function headTag(def, rank, p) {
    if (!on() || !def || def.type !== "active") return null;
    if (isGen(def.id)) return txt("genTag") + " \u00b7 " + txt("genGain", { n: fmt(gainOf(p, def.id, null) || gainOfRank(def, rank)) });
    var cc = cost(def, rank, legacyCost(def, rank));
    return cc > 0 ? txt("spenderTag") + " \u00b7 " + txt("cost", { n: fmt(cc) }) : txt("spenderTag");
  }
  function fmt(n) { n = +n || 0; return String(n >= 10 ? Math.round(n) : Math.round(n * 10) / 10); } // v90g: whole numbers from 10 up (Focus +35, not +35.2)
  function lines(def, rank, p) {
    if (!on() || !def || def.type !== "active") return [];
    var out = [];
    if (isGen(def.id)) {
      var gl = txt("genLine", { n: fmt(gainOfRank(def, rank)) }); if (gl && gl !== "genLine") out.push(gl); /* v91r: the head tag already shows the Focus per hit, so genLine is empty */
      out.push(txt("chainSingle", { pct: Math.round((num(G().singleDmgMul, 1) - 1) * 100) }));
      out.push(txt("chainDone", { pct: Math.round((num(G().chainDoneDmgMul, 1) - 1) * 100), gain: Math.round((num(G().chainDoneGainMul, 1) - 1) * 100), n: fmt(gainOfRank(def, rank) * num(G().chainDoneGainMul, 1)) }));
    } else {
      var im = impact(def.id); if (Math.abs(im - 1) > 0.001) out.push(txt("impact", { x: fmt(im) }));
    }
    return out;
  }


  // ---- UI: big button, orb tint, Skills window chain controls -------------------------------------------------------
  var CSS_ID = "ab-genspend-css", atkOrig = null, atkKey = null;
  function U() { return (D() && D().ui) || {}; }
  function css() {
    if (typeof document === "undefined" || document.getElementById(CSS_ID)) return;
    var u = U(), st = document.createElement("style"); st.id = CSS_ID;
    var tint = u.orbFilter || "hue-rotate(190deg) saturate(1.25) brightness(1.08)";
    st.textContent =
      "#mana-orb.res-genspend,.flask.mana.res-genspend,#overhead-bars.res-genspend .oh-mp{filter:" + tint + "}" +
      "#btn-attack.gen-on{display:flex;align-items:center;justify-content:center;padding:0;overflow:visible}" +
      "#btn-attack.gen-on .gen-ico{display:block;width:" + (u.iconPct || 58) + "%;height:" + (u.iconPct || 58) + "%;pointer-events:none}" +
      "#btn-attack.gen-on .gen-ico .skill-ico,#btn-attack.gen-on .gen-ico img,#btn-attack.gen-on .gen-ico svg{width:100% !important;height:100% !important;margin:0 !important}" +
      "#btn-attack .gen-pips{position:absolute;left:50%;bottom:" + (u.pipBottom != null ? u.pipBottom : 6) + "px;transform:translateX(-50%);display:flex;gap:3px;pointer-events:none}" +
      "#btn-attack .gen-pips i{display:block;width:" + (u.pip || 6) + "px;height:" + (u.pip || 6) + "px;border-radius:50%;background:rgba(255,230,190,.35);box-shadow:0 0 0 1px rgba(0,0,0,.6)}" +
      "#btn-attack .gen-pips i.on{background:#ffd27a;box-shadow:0 0 4px #ffb347,0 0 0 1px rgba(0,0,0,.6)}" +
      "#skills-chain{display:inline-flex;align-items:center;gap:2px;height:36px;min-width:44px;padding:0 6px;margin-left:6px;flex:0 0 auto;border-radius:18px;touch-action:none}" +
      "#skills-chain .sc-ico{display:inline-block;width:20px;height:20px}" +
      "#skills-chain .sc-ico .skill-ico,#skills-chain .sc-ico img,#skills-chain .sc-ico svg{width:20px !important;height:20px !important;margin:0 !important}" +
      "#skills-chain .sc-arrow{opacity:.6;font-size:10px}" +
      "#skills-chain .sc-lab{font-size:11px;font-weight:700}" +
      "#skills-chain.is-on{box-shadow:inset 0 0 0 2px rgba(255,196,96,.95)}" +
      "#detail .gs-chain-row{display:flex;gap:6px;align-items:center;margin:4px 0 2px}" +
      "#detail .gs-chain-row .btn{min-height:36px;padding:0 10px;font-size:12px}";
    document.head.appendChild(st);
  }
  function ico(def) { var f = root.ABSkillIco; try { return f && def ? f(def) : ""; } catch (err) { return ""; } }
  function paint(T, p, sheet) {
    if (typeof document === "undefined") return;
    var doc = T && T.querySelector ? T : document;
    var mo = doc.querySelector("#mana-orb"), fl = doc.querySelector("#flask-mana"), oh = doc.querySelector("#overhead-bars");
    var live = on();
    if (live) css();
    var cls = (R().orbClass || "res-genspend");
    if (mo) { mo.classList.toggle(cls, live); if (live && mo.title !== resName()) mo.title = resName(); }
    if (oh) oh.classList.toggle(cls, live);
    if (fl) { fl.classList.toggle(cls, live && potMode() === "refill"); }
    var atk = doc.querySelector("#btn-attack"); if (!atk) return;
    if (atkOrig == null) atkOrig = atk.innerHTML;
    var c = live ? chain(p) : [];
    if (!c.length) {
      if (atkKey !== "strike") { atk.innerHTML = atkOrig; atk.classList.remove("gen-on"); atk.removeAttribute("data-gen"); atkKey = "strike"; }
      return;
    }
    var idx = (clock - lastGenAt > num(G().chainResetSec, 2.5)) ? 0 : (chainIdx % c.length);
    var key = c.join(",") + "|" + idx;
    if (atkKey === key) return;
    atkKey = key;
    var def = skillDef(c[idx]);
    var pips = c.length > 1 ? '<span class="gen-pips">' + c.map(function (_, i) { return "<i" + (i === idx ? ' class="on"' : "") + "></i>"; }).join("") + "</span>" : "";
    atk.innerHTML = '<span class="gen-ico">' + ico(def) + "</span>" + pips;
    atk.classList.add("gen-on");
    atk.setAttribute("data-gen", c[idx]);
    atk.setAttribute("aria-label", (def && def.name) || "Strike");
  }
  function chainHtml(e) {
    if (!on() || !e || !e.player) return "";
    css();
    var p = e.player, c = chain(p), own = owned(p), sel = e.ui && e.ui.skillId;
    if (!own.length) return "";
    var inner = c.map(function (id, i) { return (i ? '<span class="sc-arrow">\u203a</span>' : "") + '<span class="sc-ico">' + ico(skillDef(id)) + "</span>"; }).join("");
    var lab = txt("chainTitle") + ": " + c.map(function (id) { var d = skillDef(id); return (d && d.name) || id; }).join(" \u203a ");
    return '<button type="button" class="btn" id="skills-chain" data-act="gen-chain"' + (sel && isGen(sel) ? ' data-skill="' + sel + '"' : "") +
      ' aria-label="' + lab.replace(/"/g, "&quot;") + '" title="' + lab.replace(/"/g, "&quot;") + '"' + (sel && c.indexOf(sel) >= 0 ? ' data-in="1"' : "") + ">" + inner + "</button>";
  }
  function detailHtml(e, def, unlocked) {
    if (!on() || !e || !def) return "";
    if (!isGen(def.id)) return "";
    var p = e.player, c = chain(p), inC = c.indexOf(def.id) >= 0 && picked(p) ? true : c.indexOf(def.id) >= 0;
    var lab = inC ? txt("chainRemove") : txt("chainAdd");
    var pos = inC ? " (" + (c.indexOf(def.id) + 1) + "/" + c.length + ")" : "";
    return '<div class="gs-chain-row"><button type="button" class="btn' + (inC ? "" : " primary") + '" data-act="gen-chain" data-skill="' + def.id + '" data-gen-toggle="1"' + (unlocked ? "" : " disabled") + ">" + lab + "</button>" +
      '<span class="small muted">' + txt("chainTitle") + pos + "</span></div>";
  }
  // act "gen-chain" (Skills window): toggle the given / selected generator in the chain
  function chainAct(e, t) {
    var p = e && e.player; if (!p) return { touch: false };
    var id = (t && t.skill) || (e.ui && e.ui.skillId);
    if (!id || !isGen(id)) { e.toasts && e.toasts.push({ text: txt("chainHint"), t: 2.4 }); if (e.ui) e.ui.rev++; return { save: false }; }
    var r = toggle(p, id);
    var d = skillDef(id), nm = (d && d.name) || id;
    if (!r.ok) { e.toasts && e.toasts.push({ text: r.toast || (r.reason === "locked" ? "Learn it first." : txt("chainHint")), t: 2.2, kind: "bad" }); if (e.ui) e.ui.rev++; return { save: false }; }
    var c = r.chain.map(function (x) { var dd = skillDef(x); return (dd && dd.name) || x; }).join(" \u203a ");
    e.toasts && e.toasts.push({ text: txt("chainTitle") + ": " + c, t: 2.2, kind: "good" });
    atkKey = null; if (e.ui) e.ui.rev++;
    return { save: true };
  }

  function attach(h) { H = h || null; }
  Object.assign(api, {
    on: on, attach: attach, data: D, txt: txt, resName: resName,
    isGen: isGen, allGens: allGens, genOfTree: genOfTree, owned: owned, chain: chain, picked: picked, toggle: toggle, setChain: setChain, next: next,
    give: give, econ: EC, refCost: refCost, cost: cost, baseCd: baseCd, impact: impact, castMul: castMul, castMulAt: castMulAt, castParts: castParts, baseMul: baseMul, gainOf: gainOf, gain: gain, afterCast: afterCast, period: period,
    strikeStep: strikeStep, firesInPlace: firesInPlace, markChase: markChase, ownsChase: ownsChase, clearChase: clearChase, cancelChase: cancelChase, steering: steering, reachNow: reachNow, strikeHit: strikeHit, strikeGainOf: strikeGainOf, tick: tick, postSheet: postSheet, leech: leech, barOk: barOk, cleanBar: cleanBar,
    potMode: potMode, manaPotsOn: manaPotsOn, paint: paint, chainHtml: chainHtml, detailHtml: detailHtml, chainAct: chainAct, css: css, potionKind: potionKind, potionUse: potionUse, headTag: headTag, lines: lines, gainOfRank: gainOfRank, legacyCost: legacyCost,
    _reset: function () { chainIdx = 0; lastGenAt = -1e9; },
    get chainIdx() { return chainIdx; }
  });
  root.ABGen = api;
})(typeof window !== "undefined" ? window : self);
