// r15 loot picker. Data: data/lootpick.json (+ data/uniques-r15.json merged by js/ab-data.js).
// - pickBase: gear kind first (kindWeights), then a base of that kind near the best one the level allows.
//   The old [ilvl-10, ilvl] window collapsed to a few weapon bases at monster level 19-26 (Act 2).
// - pickUnique / pickSet: kind first, then a def of that kind. Uniques already found are weighted down, never locked out.
// - rollSetAffixes: set pieces get real affixes on top of their set stats, like a rare of the same item level.
// - migrateSave / migrateShared: fill-missing on load (no SAVE_VERSION bump, stays 7) seeds player.uniquesFound from owned uniques and tops up old set pieces.
(function (root) {
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return D().lootPick || {}; }
  function on() { var c = cfg(); return !!(c && c.enabled !== false && c.kindWeights); }
  function bases() { return D().itemBases || []; }
  function baseOf(id) { var b = bases(); for (var i = 0; i < b.length; i++) if (b[i].id === id) return b[i]; return null; }
  function kindW(kind) { var w = (cfg().kindWeights || {})[kind]; return (w == null ? 1 : w) * classKindW(kind); }
  /* r468 (Scott Jan 1 t2601u): unique rings felt under-represented (two ring slots). uniqueKindWeights overrides kindWeights
     for UNIQUE picks only (ring 1.5); normal gear and set pieces keep kindWeights. */
  function uniqueKindW(kind) {
    var u = cfg().uniqueKindWeights, w = u && u[kind] != null ? +u[kind] : null;
    if (w == null || !(w >= 0)) return kindW(kind);
    return w * classKindW(kind);
  }
  /* v94a gentle class-leaning smart loot (data/lootpick.json classLean): kind weight x the hero class's lean. */
  /* v94a TTPC-251 (Scott t1918u): campaign drops lean harder toward the hero's class (+50% class-specific share);
     Rift drops have no class lean at all (free-farm for any class / alt). data/lootpick.json classLean.campaignStrength / riftStrength.
     Only WHICH item is picked changes; how many items drop is decided elsewhere and is untouched. */
  function inRift() {
    var st = root.ASHBOUND && root.ASHBOUND.state, w = st && st.world;
    if (w && (w.kind === "rift" || w.id === "rift" || w.riftRun)) return true;
    if (st && st.mode === "dead" && st.ui && st.ui.deathRift) return true;
    return false;
  }
  function leanStrength() {
    var c = cfg().classLean; if (!c || c.enabled === false) return 0;
    var s = inRift() ? (c.riftStrength != null ? c.riftStrength : 1) : (c.campaignStrength != null ? c.campaignStrength : 1);
    return Math.max(0, +s || 0);
  }
  function scaleLean(w, s) { w = +w; return w >= 1 ? 1 + (w - 1) * s : Math.max(0.25, 1 - (1 - w) * s); /* off-class leans shrink but never below 0.25, so off-class finds keep dropping */ }
  function mainTreeOf(p) {
    var pts = p && p.tree && p.tree.pts;
    if (!pts || typeof pts !== "object") return null;
    var best = null, bestV = 0;
    for (var id in pts) {
      var v = +pts[id] || 0;
      if (v > bestV || (v === bestV && v > 0 && id === "hide")) { best = id; bestV = v; }
    }
    return bestV > 0 ? best : null;
  }
  function classKindW(kind) {
    var c = cfg().classLean; if (!c || c.enabled === false) return 1;
    var s = leanStrength(); if (!(s > 0)) return 1;
    var p = player(), row = p && c.byClass && c.byClass[p.classId], k = row && row.kinds;
    var mt = mainTreeOf(p), tk = mt && row && row.treeKinds && row.treeKinds[mt];
    var w = (tk && tk[kind] != null) ? tk[kind] : (k ? k[kind] : null);
    var out = w == null ? 1 : scaleLean(w, s);
    /* r385: additional Rift-only multiplier, so raising Rift shields leaves campaign unchanged. */
    var rk = inRift() && row && row.riftKinds ? row.riftKinds[kind] : null;
    return rk != null ? out * Math.max(0.25, +rk || 1) : out;
  }
  function weighted(rng, list, wf) {
    var tot = 0, ws = [];
    for (var i = 0; i < list.length; i++) { var w = Math.max(0, +wf(list[i]) || 0); ws.push(w); tot += w; }
    if (!list.length) return null;
    if (tot <= 0) return list[Math.floor(rng() * list.length)];
    var r = rng() * tot;
    for (var j = 0; j < list.length; j++) { r -= ws[j]; if (r < 0) return list[j]; }
    return list[list.length - 1];
  }
  function groupByKind(list, kindOf) {
    var g = {}, order = [];
    for (var i = 0; i < list.length; i++) { var k = kindOf(list[i]); if (!k) continue; if (!g[k]) { g[k] = []; order.push(k); } g[k].push(list[i]); }
    return { g: g, kinds: order };
  }
  /* r416: one reversible switch for every source of newly obtained gear. Never applied to owned items or saves. */
  function disabledKinds() { var d = cfg().disabledWeaponTypes; return Array.isArray(d) ? d : []; }
  function kindDisabled(k) { var d = disabledKinds(); return !!k && (d.indexOf(k) >= 0 || (k === "quiver" && d.indexOf("bow") >= 0)); }
  function gearDisabled(x) {
    if (!x || typeof x !== "object" || !disabledKinds().length) return false;
    var b = x.baseId ? baseOf(x.baseId) : x;
    if (b && (kindDisabled(b.kind) || kindDisabled(b.weaponKind) || kindDisabled(b.slot) || kindDisabled(b.requiresWeaponKind))) return true;
    return !!(x.baseId && (kindDisabled(x.kind) || kindDisabled(x.weaponKind) || kindDisabled(x.requiresWeaponKind)));
  }
  function available(list) {
    if (!Array.isArray(list) || !disabledKinds().length) return list;
    return list.filter(function (x) { return !gearDisabled(x); });
  }
  /* Transfer a disabled kind's weight to the other kinds of the same slot, preserving weapon share. */
  function redistributed(original, ko, gk, wf) {
    var direct = function (k) { return wf(k, gk.g[k]); };
    if (!disabledKinds().length || !original) return direct;
    var full = groupByKind(original, ko), removed = {}, remaining = {}, changed = false, i, k, s;
    function slot(x) { var b = x && x.baseId ? baseOf(x.baseId) : x; return (b && b.slot) || "other"; }
    for (i = 0; i < full.kinds.length; i++) {
      k = full.kinds[i];
      if (!gk.g[k]) {
        s = slot(full.g[k][0]);
        removed[s] = (removed[s] || 0) + Math.max(0, +wf(k, full.g[k]) || 0);
        changed = true;
      }
    }
    if (!changed) return direct;
    for (i = 0; i < gk.kinds.length; i++) {
      k = gk.kinds[i]; s = slot(gk.g[k][0]);
      remaining[s] = (remaining[s] || 0) + Math.max(0, +wf(k, gk.g[k]) || 0);
    }
    return function (kind) {
      var w = Math.max(0, +wf(kind, gk.g[kind]) || 0), s = slot(gk.g[kind][0]);
      return removed[s] && remaining[s] > 0 ? w * (1 + removed[s] / remaining[s]) : w;
    };
  }
  function rewardUniqueId(id) {
    var old = defById(id);
    if (!old || !gearDisabled(old)) return id;
    var U = available(D().uniques || []).filter(function (u) { return u && !u.disabled && !u.noDrop && !u.classWeapon && !u.riftOnly && !u.bossOnly; });
    var ob = baseOf(old.baseId);
    var tests = [
      function (u) { var b = baseOf(u.baseId); return !!u.ashen === !!old.ashen && b && ob && b.slot === ob.slot && (u.qlvl || 0) <= (old.qlvl || 0); },
      function (u) { var b = baseOf(u.baseId); return !!u.ashen === !!old.ashen && b && ob && b.slot === ob.slot; },
      function (u) { return !u.ashen; },
      function () { return true; }
    ];
    for (var i = 0; i < tests.length; i++) { var c = U.filter(tests[i]); if (c.length) return c[0].id; }
    return id;
  }
  function startingBase(id) {
    var b = baseOf(id);
    if (!b || !gearDisabled(b)) return id;
    var list = available(bases()).filter(function (x) { return !x.uniqueOnly && x.slot === b.slot; });
    list.sort(function (x, y) { return (x.ilvl || 0) - (y.ilvl || 0); });
    return list.length ? list[0].id : id;
  }
  // base for a drop at level e; opts.slot keeps the old slot filter. null = use the game's old picker.
  function pickBase(e, rng, opts) {
    if (!on()) return null;
    opts = opts || {};
    var lvl = Math.max(1, e | 0), win = cfg().baseWindow != null ? cfg().baseWindow : 10;
    var original = bases().filter(function (b) { return !b.uniqueOnly && b.ilvl <= lvl && (!opts.slot || b.slot === opts.slot); });
    if (!original.length) return null;
    var list = available(original);
    if (!list.length) {
      list = available(bases()).filter(function (b) { return !b.uniqueOnly && (!opts.slot || b.slot === opts.slot); });
      if (!list.length) list = available(bases()).filter(function (b) { return !b.uniqueOnly; });
      if (!list.length) return null;
    }
    var baseKindOf = function (b) { return b.kind; };
    var gk = groupByKind(list, baseKindOf);
    var kind = weighted(rng, gk.kinds, disabledKinds().length ? redistributed(original, baseKindOf, gk, kindW) : kindW);
    var ofKind = gk.g[kind], top = 0;
    for (var i = 0; i < ofKind.length; i++) top = Math.max(top, ofKind[i].ilvl);
    var near = ofKind.filter(function (b) { return b.ilvl >= top - win; });
    return near[Math.floor(rng() * near.length)];
  }
  function uniqueKind(def) { var b = baseOf(def.baseId); return b ? b.kind : null; }
  function foundBag(player) {
    if (!player) return null;
    if (!player.uniquesFound || typeof player.uniquesFound !== "object") player.uniquesFound = {};
    return player.uniquesFound;
  }
  function player() { return (root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.player) || null; }
  // pool = the game's eligible list (level, boss, rift gates already applied)
  function pickUnique(e, rng, pool, who, opts) {
    if (!on() || !pool || !pool.length) return null;
    if (disabledKinds().length && !available(pool).length) return null;
    var uc = cfg().unique || {};
    /* r391: choose the Ashen group or the plain-unique group first, with each group's weight taken as if nothing were found,
       then pick inside that group with duplicate protection. Duplicate drift in uniquesFound can no longer move the Ashen share. */
    if (uc.groupDupe !== false && !(opts && opts.noGroup)) {
      var ash = [], plain = [];
      for (var q = 0; q < pool.length; q++) (pool[q] && pool[q].ashen ? ash : plain).push(pool[q]);
      if (ash.length && plain.length) {
        var wa = groupMass(e, ash, who, opts), wp = groupMass(e, plain, who, opts);
        if (disabledKinds().length) {
          var ashOk = available(ash).length > 0, plainOk = available(plain).length > 0;
          if (!ashOk && plainOk) { return pickUnique(e, rng, plain, who, Object.assign({}, opts || {}, { noGroup: true })); }
          if (!plainOk && ashOk) { return pickUnique(e, rng, ash, who, Object.assign({}, opts || {}, { noGroup: true })); }
        }
        var tot = wa + wp, useAsh;
        if (tot > 0) useAsh = rng() * tot < wa; else useAsh = rng() * pool.length < ash.length;
        var sub = Object.assign({}, opts || {}, { noGroup: true });
        return pickUnique(e, rng, useAsh ? ash : plain, who, sub) || pickUnique(e, rng, useAsh ? plain : ash, who, sub);
      }
    }
    return pickUniqueIn(e, rng, pool, who, opts);
  }
  function groupMass(e, list, who, opts) {
    var uc = cfg().unique || {}, p = who || player();
    var gap = uc.oldGap != null ? uc.oldGap : 14, ow = uc.oldWeight != null ? uc.oldWeight : 0.5;
    var gk = groupByKind(list, uniqueKind), tot = 0;
    for (var i = 0; i < gk.kinds.length; i++) {
      var l = gk.g[gk.kinds[i]], best = 0;
      for (var j = 0; j < l.length; j++) {
        var u = l[j], w = (!(opts && opts.ignoreOldGap) && (u.qlvl || 0) < e - gap) ? ow : 1;
        var cm = ((((root.ASHBOUND_DATA || {}).power || {}).crafting || {}).uniqueDrops || {}).capstoneMythical || {};
        if (cm.enabled !== false && cm.dropWeight != null && (cm.ids || []).indexOf(u.id) >= 0) w *= cm.dropWeight;
        w *= uniqueClassW(u, p);
        best = Math.max(best, w);
      }
      tot += Math.max(0, uniqueKindW(gk.kinds[i])) * Math.min(1, best);
    }
    return tot;
  }
  function pickUniqueIn(e, rng, pool, who, opts) {
    if (!on() || !pool || !pool.length) return null;
    var uc = cfg().unique || {}, p = who || player(), found = (p && p.uniquesFound) || {};
    var dw = uc.dupeWeight != null ? uc.dupeWeight : 0.15, dx = uc.dupeWeightPerExtra != null ? uc.dupeWeightPerExtra : 0.5;
    var gap = uc.oldGap != null ? uc.oldGap : 14, ow = uc.oldWeight != null ? uc.oldWeight : 0.5;
    var original = pool;
    pool = available(pool);
    var gk = groupByKind(pool, uniqueKind);
    if (!gk.kinds.length) return null;
    function defW(u) {
      var w = (!(opts && opts.ignoreOldGap) && (u.qlvl || 0) < e - gap) ? ow : 1, n = found[u.id] || 0;
      /* v88k: capstone uniques use crafting.uniqueDrops.capstoneMythical.dropWeight (1 = as common as the rest) */
      var cm = ((((root.ASHBOUND_DATA || {}).power || {}).crafting || {}).uniqueDrops || {}).capstoneMythical || {};
      if (cm.enabled !== false && cm.dropWeight != null && (cm.ids || []).indexOf(u.id) >= 0) w *= cm.dropWeight;
      if (n > 0) w *= dw * Math.pow(dx, n - 1);
      w *= uniqueClassW(u, p); /* r385 */
      return w;
    }
    // a kind whose uniques are all found already gets a smaller share, so the next unique is more likely new
    var kind = weighted(rng, gk.kinds, redistributedUnique());
    function redistributedUnique() {
      var wf = function (k, list) {
        var best = 0;
        for (var i = 0; i < list.length; i++) best = Math.max(best, defW(list[i]));
        return uniqueKindW(k) * Math.min(1, best);
      };
      return redistributed(original, uniqueKind, gk, wf);
    }
    var def = weighted(rng, gk.g[kind], defW);
    return def;
  }

  /* r385 N-RiftGuaranteedUniquePool (Scott t2371u, Dec 28): the timed Rift guardian's guaranteed unique used to be one of
     the four rift-only uniques (Mawglass, Stillbell, Shadechord, Kilntooth), picked uniformly, with no duplicate protection
     and no found tracking. Since v93p every timed Rift has a guardian, so Stillbell (the only amulet of the four) kept
     dropping. White Ash: every clear gives a Mythical unique, mostly eligible Ashens (including rift-only Ashens the normal
     guardian roll allows), with capstoneShare of the 8 capstones. Below White Ash: regular uniques plus the four rift-only
     ones. Returns the unique def, or null so the caller falls back to the old Ms pick. */
  function riftGuarCfg() { return cfg().riftGuaranteed || {}; }
  function ceilingMythical() {
    var P = root.ABPower; if (!P || !P.dropCeiling) return false;
    try { return P.dropCeiling(root.ASHBOUND && root.ASHBOUND.state) === "mythical"; } catch (e) { return false; }
  }
  function riftEligible(mlvl) {
    var U = D().uniques || [], out = [];
    for (var i = 0; i < U.length; i++) {
      var a = U[i]; if (!a) continue;
      if (a.classWeapon && root.ABTtpc && ABTtpc.poolBlock && ABTtpc.poolBlock(a)) continue;
      var ok = a.ashen ? (typeof root.ABAshen !== "undefined" && ABAshen.canDrop(mlvl, true, a)) : ((a.qlvl || 0) <= mlvl && !a.riftOnly);
      if (ok) out.push(a);
    }
    return out;
  }
  function riftGuaranteedPool(mlvl) {
    var c = riftGuarCfg(), ids = c.riftOnlyIds || (D().randomNames || ["mawglass", "stillbell", "shadechord", "kilntooth"]);
    var pool = riftEligible(mlvl), have = {};
    pool.forEach(function (u) { have[u.id] = true; });
    var U = D().uniques || [];
    ids.forEach(function (id) { if (have[id]) return; for (var i = 0; i < U.length; i++) if (U[i] && U[i].id === id) { pool.push(U[i]); have[id] = true; } });
    return available(pool);
  }
  function riftMythicalPool(mlvl, broad) {
    var cm = ((((D().power || {}).crafting || {}).uniqueDrops || {}).capstoneMythical || {});
    var caps = cm.ids || ["sallow_crown", "unbanked_loop", "banked_coal", "pale_note", "mawglass", "stillbell", "shadechord", "kilntooth"];
    var out = broad.filter(function (u) { return u.ashen || caps.indexOf(u.id) >= 0; });
    var have = {}; out.forEach(function (u) { have[u.id] = true; });
    broad.forEach(function (u) { if (!have[u.id] && caps.indexOf(u.id) >= 0) { out.push(u); have[u.id] = true; } });
    return available(out);
  }
  function riftCaps() {
    var cm = ((((D().power || {}).crafting || {}).uniqueDrops || {}).capstoneMythical || {});
    return cm.ids || ["sallow_crown", "unbanked_loop", "banked_coal", "pale_note", "mawglass", "stillbell", "shadechord", "kilntooth"];
  }
  /* r391 N-RegularMythicalReward (Scott t2382u, Dec 28): the guaranteed White Ash reward is a regular (non-Ashen) Mythical
     unique beneficial to the class. Pool = the hero class's explicit list (data/lootpick.json mythicalReward.byClass) + any
     non-Ashen def whose rewardClasses names the class (dedicated uniques from r389). Never an Ashen or a class weapon. */
  function rewardCfg() { return cfg().mythicalReward || {}; }
  function defById(id) { var U = D().uniques || []; for (var i = 0; i < U.length; i++) if (U[i] && U[i].id === id) return U[i]; return null; }
  /* r464 N-UniqueRepeats: shared duplicate weights (data/lootpick.json unique). Unfound = 1. */
  function rewardDupeW(u, found) {
    var uc = cfg().unique || {}, n = found[u.id] || 0;
    var dw = uc.dupeWeight != null ? +uc.dupeWeight : 0.15, dx = uc.dupeWeightPerExtra != null ? +uc.dupeWeightPerExtra : 0.5;
    return n > 0 ? Math.max(Number.MIN_VALUE, dw * Math.pow(dx, n - 1)) : 1;
  }
  function isAshenDef(u) { return !!(u && (u.ashen || u.ashenOnly || u.ashenOf)); }
  function rewardOk(u) {
    if (!u || isAshenDef(u) || u.classWeapon || u.disabled || u.noDrop || u.retired || gearDisabled(u)) return false;
    if (root.ABTtpc && root.ABTtpc.poolBlock && root.ABTtpc.poolBlock(u)) return false;
    return true;
  }
  function classOf(who) { var p = who || player(); return (p && p.classId) || null; }
  function mythicalRewardPool(cls, allowRiftOnly) {
    var c = rewardCfg(), out = [], seen = {};
    function add(u) { if (!rewardOk(u) || seen[u.id]) return; if (!allowRiftOnly && u.riftOnly) return; seen[u.id] = true; out.push(u); }
    var lists = c.byClass || {};
    if (cls && lists[cls]) lists[cls].forEach(function (id) { add(defById(id)); });
    else if (!cls) Object.keys(lists).forEach(function (k) { (lists[k] || []).forEach(function (id) { add(defById(id)); }); });
    (D().uniques || []).forEach(function (u) {
      if (!u || u.ashen || !Array.isArray(u.rewardClasses)) return;
      if (!cls || u.rewardClasses.indexOf(cls) >= 0) add(u);
    });
    /* r464: White Ash Mael, every Mythical-capable unique this class can use well. Any regular unique is raised to Mythical as a reward. */
    if (cls && c.suited && c.suited.enabled !== false && c.suited.byClass && c.suited.byClass[cls]) {
      (D().uniques || []).forEach(function (u) { if (u && !u.legacy && classSuited(u, cls)) add(u); });
    }
    return out;
  }
  function classSuited(u, cls) {
    if (!rewardOk(u)) return false;
    var sc = rewardCfg().suited || {}, kinds = (sc.byClass || {})[cls];
    if (!kinds) return false;
    var b = baseOf(u.baseId); if (!b) return false;
    var kind = b.kind;
    if ((sc.sharedKinds || []).indexOf(kind) < 0 && kinds.indexOf(kind) < 0) return false;
    var defs = [u, b];
    for (var i = 0; i < defs.length; i++) {
      var x = defs[i];
      if (x.classId && x.classId !== cls) return false;
      if (Array.isArray(x.classes) && x.classes.length && x.classes.indexOf(cls) < 0) return false;
    }
    if (Array.isArray(u.rewardClasses) && u.rewardClasses.length) return u.rewardClasses.indexOf(cls) >= 0;
    var mods = u.mods || {}, sk = mods.skills, owned = false, known = false;
    if (sk && typeof sk === "object") Object.keys(sk).forEach(function (sid) {
      var oc = skillOwner(sid); if (!oc) return;
      known = true; if (oc === cls) owned = true;
    });
    if (known) return owned;
    var stats = (((cfg().classLean || {}).uniqueClass || {}).statClass) || {};
    var hasStat = false;
    for (var st in stats) {
      if (mods[st] == null) continue;
      hasStat = true;
      if ((stats[st] || []).indexOf(cls) >= 0) return true;
    }
    return !hasStat;
  }
  /* strong duplicate protection: while the class still has reward uniques this hero has never found, pick only among those. */
  function pickMythicalReward(cls, allowRiftOnly, rng, who) {
    var c = rewardCfg(), pool = mythicalRewardPool(cls, allowRiftOnly);
    var p = who || player(), found = (p && p.uniquesFound) || {};
    if (!pool.length) {
      (c.fallbackIds || ["unbanked_loop"]).forEach(function (id) { var u = defById(id); if (rewardOk(u) && (allowRiftOnly || !u.riftOnly)) pool.push(u); });
    }
    if (!pool.length) return null;
    var fresh = pool.filter(function (u) { return !(found[u.id] > 0); });
    var list = fresh.length ? fresh : pool;
    var ded = c.dedicatedWeight != null ? +c.dedicatedWeight : 1.5;
    return weighted(rng, list, function (u) {
      var w = Array.isArray(u.rewardClasses) ? ded : 1;
      var n = found[u.id] || 0;
      if (!fresh.length && n > 0) {
        if (c.suited && c.suited.enabled !== false) w *= rewardDupeW(u, found);
        else if (n > 1) w *= Math.pow(0.5, n - 1);
      }
      return w;
    });
  }
  /* r464 N-UniqueRepeats (Scott Jan 1): Rift guardian guaranteed unique comes from every droppable regular unique,
     regardless of the hero's class. The earned rarity is applied afterwards by the existing drop / mark path. Never Ashen.
     Class weapons keep their own rare drop rolls. */
  function riftAllRewardPool(mlvl) {
    var lvl = Math.max(1, mlvl | 0), out = [], seen = {}, ids = riftGuarCfg().riftOnlyIds || [];
    (D().uniques || []).forEach(function (u) {
      if (!rewardOk(u) || u.legacy || seen[u.id] || !baseOf(u.baseId)) return;
      /* Rift-only uniques were always included in the guardian pool; keep that exception. */
      if ((u.qlvl || 0) > lvl && ids.indexOf(u.id) < 0) return;
      seen[u.id] = true; out.push(u);
    });
    return available(out);
  }
  function pickRiftGuaranteed(mlvl, rng, who) {
    var c = riftGuarCfg();
    if (c.enabled === false || !on()) return null;
    rng = rng || Math.random;
    var lvl = Math.max(1, mlvl | 0);
    if (c.allUniques !== false && rewardCfg().enabled !== false) {
      var everyone = riftAllRewardPool(lvl), who2 = who || player(), bag = (who2 && who2.uniquesFound) || {};
      if (!everyone.length) everyone = available((D().uniques || []).filter(function (u) { return rewardOk(u) && !u.legacy && baseOf(u.baseId); }));
      if (!everyone.length) return null;
      return weighted(rng, everyone, function (u) { return rewardDupeW(u, bag); });
    }
    if (ceilingMythical() && rewardCfg().enabled !== false) {
      return pickMythicalReward(classOf(who), true, rng, who);
    }
    var broad = riftGuaranteedPool(lvl);
    if (!broad.length) return null;
    return pickUnique(lvl, rng, broad, who);
  }
  /* raise a reward unique to Mythical exactly as a capstone drop is raised (famApplyRank, drop:true). */
  function promoteRewardMythical(it) {
    if (!it || !it.uniqueId || it.ashen || it.classWeapon) return it;
    if (!ceilingMythical() || rewardCfg().enabled === false) return it;
    if (it.tier === "mythical") return it;
    if (root.ABForge && ABForge.famApplyRank) {
      try { ABForge.famApplyRank(it, "mythical", null, Math.random, { drop: true, rewardFill: true }); it.rewardMythical = true; } catch (e) {}
    }
    return it;
  }
  function markRiftGuaranteed(it) {
    if (!it) return it;
    it.riftGuaranteed = true;
    promoteRewardMythical(it); /* r391 */
    if (ceilingMythical() && rewardCfg().enabled !== false && root.ABElemConv && ABElemConv.rollReward) {
      if (riftGuarCfg().allUniques !== false && ABElemConv.rollOn) ABElemConv.rollOn(it, defById(it.uniqueId));
      else ABElemConv.rollReward(it, classOf(), Math.random);
    }
    if (ceilingMythical() && it.uniqueId && it.tier === "mythical") it.riftGuaranteedMythical = true;
    return it;
  }
  function noteRiftGuaranteed(list, who) {
    if (!Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it && it.riftGuaranteed) {
        /* the tracking marker is only needed while the drop is processed */
        delete it.riftGuaranteed;
        if (it.uniqueId) {
          var d = null, U = D().uniques || [];
          for (var j = 0; j < U.length; j++) if (U[j] && U[j].id === it.uniqueId) { d = U[j]; break; }
          noteFound(d || { id: it.uniqueId }, who);
        }
        return it;
      }
    }
    return null;
  }
  /* r385 N-SaltReaverShieldDrops (Scott t2370u, Dec 28): weight each unique for the hero's class by its own stats and +skill
     ownership (data/lootpick.json classLean.uniqueClass). Never blocks a unique (floor). Uses the same lean strength as kinds. */
  var skillOwnerCache = null;
  function skillOwner(id) {
    if (!skillOwnerCache) {
      skillOwnerCache = {};
      var by = D().skillTreesByClass || {};
      for (var cls in by) {
        var trees = (by[cls] && by[cls].trees) || [];
        for (var i = 0; i < trees.length; i++) {
          var t = trees[i] || {}, sk = t.skills || t.nodes || [];
          for (var j = 0; j < sk.length; j++) { var sid = typeof sk[j] === "string" ? sk[j] : (sk[j] && (sk[j].id || sk[j].skill)); if (sid && !skillOwnerCache[sid]) skillOwnerCache[sid] = cls; }
        }
        var ss = by[cls] && by[cls].skills;
        if (Array.isArray(ss)) ss.forEach(function (x) { var sid = typeof x === "string" ? x : x && x.id; if (sid && !skillOwnerCache[sid]) skillOwnerCache[sid] = cls; });
        else if (ss && typeof ss === "object") Object.keys(ss).forEach(function (sid) { if (!skillOwnerCache[sid]) skillOwnerCache[sid] = cls; });
      }
    }
    return skillOwnerCache[id] || null;
  }
  function uniqueClassW(u, who) {
    var c = cfg().classLean; if (!c || c.enabled === false) return 1;
    var uc = c.uniqueClass; if (!uc || uc.enabled === false || !u) return 1;
    var s = leanStrength(); if (!(s > 0)) return 1;
    var pl = who || player(), cls = pl && pl.classId; if (!cls) return 1;
    var w = 1, mods = u.mods || {};
    var sk = mods.skills;
    if (sk && typeof sk === "object") {
      var own = false, other = false;
      Object.keys(sk).forEach(function (sid) { var oc = skillOwner(sid); if (!oc) return; if (oc === cls) own = true; else other = true; });
      if (other && !own) w *= uc.otherClassSkill != null ? uc.otherClassSkill : 0.45;
      else if (own) w *= uc.ownClassSkill != null ? uc.ownClassSkill : 1.35;
    }
    if (u.classId && u.classId !== cls) w *= uc.otherClassSkill != null ? uc.otherClassSkill : 0.45;
    var sc = uc.statClass || {};
    for (var stat in sc) {
      if (mods[stat] == null) continue;
      var owners = sc[stat] || [];
      var mine = owners.indexOf(cls) >= 0;
      var hasMine = false;
      for (var st2 in sc) if (mods[st2] != null && (sc[st2] || []).indexOf(cls) >= 0) hasMine = true;
      var hideTankShield = cls === "briar_stalker" && mainTreeOf(pl) === "hide" && uniqueKind(u) === "shield" && stat === "strength";
      if (!mine && !hasMine && !hideTankShield) w *= uc.offStat != null ? uc.offStat : 0.7;
    }
    w = scaleLean(w, s);
    var fl = uc.floor != null ? uc.floor : 0.2;
    return Math.max(fl, w);
  }
  /* r468 bug (Scott Jan 1 t2603u): uniquesFound used to grow when a unique was ROLLED (drop, Mael reward, Rift guardian
     reward, Ashen-thinning replacement), so drops hidden by the ground filter counted as found and lowered the 'favor unfound'
     weight. unique.foundOn 'obtain' (default): the roll-time calls below do nothing, and a unique counts as found only when it
     enters the hero's bag, stash, cube or equipment (noteObtained, hooked on the grid insert in index.html). Each item counts
     once (item.uqFoundNoted). unique.foundOn 'roll' restores the old roll-time counting. */
  function foundOnObtain() { var uc = cfg().unique || {}; return uc.foundOn !== "roll"; }
  function noteFound(def, who) {
    if (foundOnObtain()) return;
    if (!def || cfg().unique && cfg().unique.trackFound === false) return;
    var bag = foundBag(who || player());
    if (bag) bag[def.id] = (bag[def.id] || 0) + 1;
  }
  function isUniqueItem(it) { return !!(it && typeof it === "object" && it.uniqueId && (it.rarity === "unique" || it.uniqueId)); }
  /* grid = the grid the item was just put into. Only the hero's own storage counts (not shops, mercs' gear moves count once). */
  function noteObtained(grid, it, who) {
    if (!foundOnObtain() || !isUniqueItem(it) || it.uqFoundNoted) return false;
    var uc = cfg().unique || {}; if (uc.trackFound === false) return false;
    var p = who || player(); if (!p) return false;
    if (grid) {
      var own = grid === p.inventory || grid === p.stash || grid === p.cube || grid === p.charms;
      if (!own && p.stashTabs && Array.isArray(p.stashTabs.tabs) && p.stashTabs.tabs.indexOf(grid) >= 0) own = true;
      if (!own) return false;
    }
    it.uqFoundNoted = 1;
    var bag = foundBag(p);
    if (bag) bag[it.uniqueId] = (bag[it.uniqueId] || 0) + 1;
    return true;
  }
  /* r468: optional one-time rebuild of uniquesFound from the uniques the hero actually owns (bag, stash, cube, equipment,
     mercs). NOT run automatically: Scott has not decided whether to reset existing found counts. To offer it later, call
     ABLootPick.rebuildFoundFromOwned(saveDto) once and set player.uniquesFoundRebuilt = 1. Ground loot is not counted. */
  function rebuildFoundFromOwned(dto) {
    if (!dto || !dto.player) return null;
    var bag = {}, t = dto.player;
    var lists = [t.inventory && t.inventory.items, t.stash && t.stash.items, t.cube && t.cube.items, t.belt];
    if (t.stashTabs && Array.isArray(t.stashTabs.tabs)) t.stashTabs.tabs.forEach(function (tab) { if (tab !== t.stash) lists.push(tab && tab.items); });
    var mark = function (it) { if (isUniqueItem(it)) { bag[it.uniqueId] = (bag[it.uniqueId] || 0) + 1; it.uqFoundNoted = 1; } };
    lists.forEach(function (l) { (l || []).forEach(mark); });
    Object.keys(t.equipment || {}).forEach(function (k) { mark(t.equipment[k]); });
    Object.keys((t.hireling && t.hireling.equipment) || {}).forEach(function (k) { mark(t.hireling.equipment[k]); });
    (t.companions || []).forEach(function (c) { Object.keys((c && c.equipment) || {}).forEach(function (k) { mark(c.equipment[k]); }); });
    t.uniquesFound = bag;
    return bag;
  }
  function pickSet(e, rng, pool) {
    if (!on() || !pool || !pool.length) return null;
    var original = pool;
    pool = available(pool);
    if (!pool.length) return null;
    var gk = groupByKind(pool, uniqueKind);
    if (!gk.kinds.length) return null;
    var kind = weighted(rng, gk.kinds, disabledKinds().length ? redistributed(original, uniqueKind, gk, kindW) : kindW);
    var list = gk.g[kind];
    return list[Math.floor(rng() * list.length)];
  }
  // affixes on set pieces: same pools and rules as a rare (level <= ilvl, slot match, one per group)
  function affixCountFor(item) {
    var t = cfg().setAffixes || {}, id = item.tier || "epic";
    return t[id] != null ? t[id] : 3;
  }
  function rollSetAffixes(item, rng) {
    if (!item || !on() || !(item.setId || item.setItemId)) return item;
    rng = rng || Math.random;
    var want = affixCountFor(item), have = item.affixes = Array.isArray(item.affixes) ? item.affixes : [];
    var used = {}, pre = D().prefixes || [], suf = D().suffixes || [];
    for (var i = 0; i < have.length; i++) {
      var g = findAffix(have[i].id); if (g) used[g.group] = 1;
    }
    var tries = 0;
    while (have.length < want && tries < 16) {
      tries++;
      var np = have.filter(function (a) { return a.prefix; }).length, ns = have.length - np;
      var first = np <= ns ? pre : suf, second = first === pre ? suf : pre;
      var a = rollOne(rng, first, item, used) || ((!root.ABAffix || ABAffix.sideRoom(item, second === pre, want)) ? rollOne(rng, second, item, used) : null); /* v87 split */
      if (!a) break;
      used[a.group] = 1;
      have.push({ id: a.id, name: a.name, mods: a.mods, prefix: pre.indexOf(a) >= 0, level: a.level || 1,
        tier: a.tier || (root.ABLeData && ABLeData.tierForLevel ? ABLeData.tierForLevel(a.level || 1) : 1) });
      if (root.ABTree && ABTree.freshSkillAffix) ABTree.freshSkillAffix(item, have[have.length - 1], rng);
      item.reqLevel = Math.max(item.reqLevel || 1, a.level || 1);
    }
    item.setRolled = cfg().setRollVersion || 1;
    return item;
  }
  function findAffix(id) {
    var all = (D().prefixes || []).concat(D().suffixes || []);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  function rollOne(rng, pool, item, used) {
    var hasDef = (item.affixes || []).some(function (x) { return x && x.mods && typeof x.mods.defense === "number"; }); /* TTPC-307: no second flat Defense affix */
    var ok = pool.filter(function (a) {
      if (hasDef && a && a.mods && typeof a.mods.defense === "number") return false;
      return (a.level || 1) <= (item.ilvl || 1) && !used[a.group] && a.slots && (root.ABAffix && ABAffix.allowed ? ABAffix.allowed(a, item) : (a.slots.indexOf(item.slot) >= 0 || a.slots.indexOf(item.kind) >= 0));
    }); /* v94a: retired / excluded affixes never roll */
    var sp = root.ABForge && ABForge.themeSplit && (item.setId || item.setItemId) ? ABForge.themeSplit(item, ok) : null; /* v88g: set lines lean toward the piece's theme */
    if (sp && ok.length) ok = ABForge.themeChoose(sp, rng, item);
    if (ok.length && root.ABAffix && ABAffix.tracing && ABAffix.tracing()) return ABAffix.traceDecision(item, ok, function (x) { return { d: x, pre: pool === (D().prefixes || []) }; }, function (x) { return ABAffix.traceEquiv(x, pool === (D().prefixes || [])); });
    return ok.length ? (root.ABAffix && ABAffix.pick ? (ABAffix.pickDrop || ABAffix.pick)(ok, item, rng) : ok[Math.floor(rng() * ok.length)]) : null; /* v87 weighted group pick */
  }
  /* v87h (Scott t841u): a dropped set piece rolls its rank like a normal item at the same drop (data/lootpick.json setTier).
     ctx = { mlvl, rng, opts } from index.html le(); P(grade) = the same p a normal item's top-grade roll uses (data/difficulty.json +
     data/power.json drops, ABPower.dropTable/dropAdj with the game state), normalized over Epic..Mythical. Never below baseRarity. */
  function topGradeOdds(mlvl, opts, state) {
    var st = cfg().setTier || {}, grades = st.grades || ["epic", "legendary", "fabled", "mythical"];
    var T = (D().difficulty && D().difficulty.drops) || null; if (!T || !T.base) return null;
    if (root.ABPower && ABPower.dropTable) T = ABPower.dropTable(T);
    opts = opts || {};
    var mf = ((state && state.sheet && state.sheet.mf) || 0) / 100, bump = opts.boss ? T.boss || {} : opts.elite ? T.elitePack || {} : opts.champion ? T.champion || {} : {};
    var out = {}, tot = 0, up = st.upMul || {};
    grades.forEach(function (g) {
      var p = (T.base || {})[g] || 0;
      if (T.magicFind && T.magicFind[g] != null) p += mf * (T.magicFind[g] || 0);
      if (bump[g] != null) p += bump[g];
      if (root.ABPower && ABPower.dropAdj) p = ABPower.dropAdj(T, g, p, mlvl, opts, state);
      if (g !== grades[0] && up[g] != null) p *= up[g];
      p = Math.max(0, p || 0); out[g] = p; tot += p;
    });
    if (!(tot > 0)) return null;
    for (var k in out) out[k] /= tot;
    return out;
  }
  function rankOf(id) { var R = (D().rarityTable && D().rarityTable.ranks) || (D().rarity && D().rarity.ranks) || []; for (var i = 0; i < R.length; i++) if (R[i].id === id) return R[i].rank || 0; return 0; }
  function rollSetTier(item, ctx) {
    var st = cfg().setTier || {};
    if (!item || !ctx || st.enabled === false || !(item.setId || item.setItemId)) return item;
    var state = (root.ASHBOUND && ASHBOUND.state) || null, odds = topGradeOdds(root.abPlayerDropCtx ? root.abPlayerDropCtx.gate : ctx.mlvl || item.ilvl || 1, ctx.opts, state);
    if (!odds) return item;
    var rng = ctx.rng || Math.random, r = rng(), pick = null;
    for (var g in odds) { r -= odds[g]; if (r < 0) { pick = g; break; } }
    if (!pick) pick = Object.keys(odds)[0];
    if (pick === "mythical" && st.mythicalToFabled !== false) pick = "fabled";
    var base = item.tier || "epic";
    /* v88m: a Mythical roll stays Mythical and is built like a Forge Rank Up (real Mythical, not a renamed Fabled). */
    if (pick === "mythical" && st.mythicalToFabled === false && st.mythicalApplyRank !== false && root.ABForge && ABForge.famApplyRank) {
      if (rankOf(pick) > rankOf(base)) item.tierRoll = { from: base, v: 1 };
      ABForge.famApplyRank(item, "mythical", null, rng, { drop: true });
      return item;
    }
    if (rankOf(pick) > rankOf(base)) { item.tierRoll = { from: base, v: 1 }; item.tier = pick; }
    return item;
  }
  // ---- save migration: fill-missing, idempotent, SAVE_VERSION stays 7 ----
  function hash(s) { var h = 2166136261 >>> 0; s = String(s || ""); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }
  function seeded(seed) { var t = seed >>> 0; return function () { t |= 0; t = t + 1831565813 | 0; var n = Math.imul(t ^ t >>> 15, 1 | t); n = n + Math.imul(n ^ n >>> 7, 61 | n) ^ n; return ((n ^ n >>> 14) >>> 0) / 4294967296; }; }
  function fixItem(it, found) {
    if (!it || typeof it !== "object") return;
    if (found && it.uniqueId && !it.ashen && (it.rarity === "unique" || it.uniqueId)) found[it.uniqueId] = Math.max(found[it.uniqueId] || 0, 1);
    if ((it.setId || it.setItemId) && it.rarity === "set" && !it.setRolled) {
      if (!it.slot) { var b = baseOf(it.baseId); if (b) { it.slot = b.slot; it.kind = it.kind || b.kind; } }
      rollSetAffixes(it, seeded(hash((it.uid || "") + "|" + (it.setItemId || "") + "|" + (it.ilvl || 1))));
    }
  }
  function stampOwnedNoted(dto) {
    var t = dto && dto.player; if (!t) return;
    var lists = [t.inventory && t.inventory.items, t.stash && t.stash.items, t.cube && t.cube.items, t.belt];
    if (t.stashTabs && Array.isArray(t.stashTabs.tabs)) t.stashTabs.tabs.forEach(function (tab) { if (tab !== t.stash) lists.push(tab && tab.items); });
    var mark = function (it) { if (isUniqueItem(it)) it.uqFoundNoted = 1; };
    lists.forEach(function (l) { (l || []).forEach(mark); });
    Object.keys(t.equipment || {}).forEach(function (k) { mark(t.equipment[k]); });
    Object.keys((t.hireling && t.hireling.equipment) || {}).forEach(function (k) { mark(t.hireling.equipment[k]); });
    (t.companions || []).forEach(function (c) { Object.keys((c && c.equipment) || {}).forEach(function (k) { mark(c.equipment[k]); }); });
  }
  function migrateSave(dto) {
    if (!dto || !dto.player || !on()) return dto;
    var had = dto.player.uniquesFound && typeof dto.player.uniquesFound === "object";
    var found = had ? null : (dto.player.uniquesFound = {});
    if (root.ABLeData && ABLeData.eachItem) ABLeData.eachItem(dto, function (it) { fixItem(it, found); });
    /* r468: uniques the hero already owns were counted before (or are being seeded now); moving them between bag and stash
       must not count them again. Ground loot is not stamped, so picking it up counts it. Existing counts are not reset. */
    if (foundOnObtain()) stampOwnedNoted(dto);
    /* r389: an older save already has uniquesFound, but uniques that arrived outside the picker (Rift guardian rewards before
       r385, Ashen-thinning replacements) were never recorded. Anything the hero owns now counts as found. */
    if (had && (cfg().unique || {}).topUpOwned !== false && root.ABLeData && ABLeData.eachItem) {
      var bag = dto.player.uniquesFound;
      ABLeData.eachItem(dto, function (it) { if (it && typeof it === "object" && it.uniqueId && (it.rarity === "unique" || it.uniqueId)) bag[it.uniqueId] = Math.max(bag[it.uniqueId] || 0, 1); });
    }
    return dto;
  }
  function migrateShared(s) {
    if (!s || !on()) return s;
    if (Array.isArray(s.items)) s.items.forEach(function (it) { fixItem(it, null); });
    if (Array.isArray(s.tabs)) s.tabs.forEach(function (t) { (t && t.items || []).forEach(function (it) { fixItem(it, null); }); });
    return s;
  }
  root.ABLootPick = { cfg: cfg, disabledKinds: disabledKinds, kindDisabled: kindDisabled, gearDisabled: gearDisabled, available: available, rewardUniqueId: rewardUniqueId, startingBase: startingBase, on: on, pickBase: pickBase, pickUnique: pickUnique, noteFound: noteFound, noteObtained: noteObtained, rebuildFoundFromOwned: rebuildFoundFromOwned, foundOnObtain: foundOnObtain, pickRiftGuaranteed: pickRiftGuaranteed, riftGuaranteedPool: function (mlvl) { var c = riftGuarCfg(); return c.allUniques !== false && rewardCfg().enabled !== false ? riftAllRewardPool(mlvl) : riftGuaranteedPool(mlvl); }, classSuited: classSuited, riftMythicalPool: riftMythicalPool, uniqueClassW: uniqueClassW, markRiftGuaranteed: markRiftGuaranteed, noteRiftGuaranteed: noteRiftGuaranteed, mythicalRewardPool: mythicalRewardPool, pickMythicalReward: pickMythicalReward, promoteRewardMythical: promoteRewardMythical, skillOwner: skillOwner, pickSet: pickSet,
    inRift: inRift, leanStrength: leanStrength, rollSetAffixes: rollSetAffixes, rollSetTier: rollSetTier, topGradeOdds: topGradeOdds, migrateSave: migrateSave, migrateShared: migrateShared };
})(typeof window !== "undefined" ? window : globalThis);
