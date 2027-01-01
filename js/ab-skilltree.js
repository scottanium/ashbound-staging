// v82s: skill trees for every class. Shared point math lives in data/skilltrees-common.json; each class's three trees,
// between-point bonuses and new skills live in data/skilltrees-<cls>.json (Warden: skilltrees-warden.json).
// Points go into 3 trees. Every 5 points in a tree unlocks its next skill; the 8th (at 40) is the ultimate.
// Points between unlocks add that tree's bonus; points 41-50 are a separate multiplier when damageBand.mode is separate (x1.4 at 50). 70 points from level and Paragon plus 5 from side quests (75), never two trees at 40.
// Class mechanics are "kits": the Warden's is in this file, the other four register from js/ab-tree-<cls>.js.
// A class with no tree file (or the ?skilltrees=off fallback) keeps the old per-skill system. No secrets here.
(function (root) {
  "use strict";
  let H = null; // game hooks, set by attach()
  const api = { curMul: 1 };
  const extraTrees = {}; // spell-book hook: tree defs registered at runtime
  const kits = {}; // classId -> kit (cast/damage/tick hooks for that class's tree skills)
  let clock = 0;
  const pools = [];
  const pending = [];
  let strCls = null, lastBuffKey = "", lastWorld = null;

  function D() { return root.ASHBOUND_DATA || {}; }
  // data(cls): that class's merged tree data. data(): the shared math (common file; the Warden's merged data as a fallback).
  function data(cls) {
    if (cls) return (D().skillTreesByClass || {})[cls] || null;
    return D().skillTreeCommon || D().skillTrees || null;
  }
  function str(k, vars) {
    const d = (strCls && data(strCls)) || data(); let s = (d && d.strings && d.strings[k]) || k;
    for (const n of Object.keys(vars || {})) s = s.split("{" + n + "}").join(String(vars[n]));
    return s;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  let skillDefArr = null, skillDefMap = null, skillDefLen = -1;
  function skillDef(id) {
    const arr = D().skills || [];
    if (arr !== skillDefArr || !skillDefMap || skillDefLen !== arr.length) {
      skillDefArr = arr; skillDefLen = arr.length; skillDefMap = new Map();
      for (const s of arr) if (s && s.id != null && !skillDefMap.has(s.id)) skillDefMap.set(s.id, s);
    }
    return skillDefMap.get(id) || null;
  }

  // ---- trees and points -------------------------------------------------
  function treeDef(id) {
    if (extraTrees[id]) return extraTrees[id];
    const all = D().skillTreesByClass || {};
    for (const k of Object.keys(all)) { const t = (all[k].trees || []).find((x) => x.id === id); if (t) return t; }
    if (root.ABBooks && root.ABBooks.resolveTree) return root.ABBooks.resolveTree(id) || null; // v86 book / crowned trees
    return null;
  }
  function supports(classId) { const d = data(classId); return !!(d && d.enabled !== false && Array.isArray(d.trees)); }
  function active(p) { return !!(p && p.tree && p.tree.v && supports(p.classId)); }
  function fresh(classId) {
    if (!supports(classId)) return null;
    const d = data(classId), slots = (d.trees || []).map((t) => t.id), pts = {};
    for (const id of slots) pts[id] = 0;
    return { v: 1, slots, pts };
  }
  function slotTrees(p) { return (p.tree.slots || []).map(treeDef).filter(Boolean); }
  function totalPoints(p) {
    const d = data(); if (!d) return 0; const P = d.points || {};
    const L = Math.max(1, Math.min(P.maxLevel || 50, p.level || 1));
    const base = (P.atLevel1 == null ? 1 : P.atLevel1) + (L - 1) * (P.perLevel == null ? 1 : P.perLevel);
    const para = Math.min(P.paragonCap == null ? 20 : P.paragonCap, Math.floor((p.paragonLevel || 0) / (P.paragonEvery || 5)) * (P.paragonAmount == null ? 1 : P.paragonAmount));
    // testBonus: staging Test Tools "+ skill points" only (never set by play).
    // Side-quest skill points are extra, once per quest and difficulty, outside the level + Paragon cap of 70.
    const quest = root.ABCampaign && root.ABCampaign.questSkillPoints ? root.ABCampaign.questSkillPoints(p) : 0;
    return Math.min(P.total || 70, base + para) + ((p.tree && p.tree.testBonus) || 0) + quest;
  }
  function questNote(p) {
    const n = root.ABCampaign && root.ABCampaign.questSkillPoints ? root.ABCampaign.questSkillPoints(p) : 0;
    if (!n) return "";
    const max = root.ABCampaign.maxQuestSkillPoints ? root.ABCampaign.maxQuestSkillPoints() : n;
    return ' data-quest-points="' + n + '" title="Total includes ' + n + ' of ' + max + ' skill points from side quests"';
  }
  function spentPoints(p) { let s = 0; for (const k of Object.keys(p.tree.pts || {})) s += p.tree.pts[k] || 0; return s; }
  function freePoints(p) { return Math.max(0, totalPoints(p) - spentPoints(p)); }
  function ultAt() { const d = data(); return (d && d.ultimateAt) || 40; }
  function treeMax() { const d = data(); return (d && d.treeMax) || 50; }
  function betweenCount(pts) { const c = Math.min(pts, ultAt()), e = (data() && data().unlockEvery) || 5; return c - Math.floor(c / e); }
  function bandCfg() { return (data() && data().damageBand) || {}; }
  function bandPoints(pts) { const b = bandCfg(); return Math.max(0, Math.min(pts, b.to || 50) - ((b.from || 41) - 1)); }
  function bandSeparate() { return bandCfg().mode === "separate"; }
  function bandMorePer() { const b = bandCfg(); return bandSeparate() ? (b.morePctPerPoint || 0) : (b.pctPerPoint || 0); }
  function bandMul(pts) {
    if (!bandSeparate()) return 1;
    return 1 + bandPoints(pts) * (bandCfg().morePctPerPoint || 0) / 100;
  }
  function fmtMul(x) { return String(Math.round((x || 0) * 100) / 100); }
  function damagePct(tree, pts) {
    const b = bandCfg();
    const add = bandSeparate() ? 0 : bandPoints(pts) * (b.pctPerPoint || 0);
    return betweenCount(pts) * ((tree.between && tree.between.damagePct) || 0) + add;
  }
  function areaPct(tree, pts) { return Math.floor(betweenCount(pts) / 2) * ((tree.between && tree.between.areaPctPer2) || 0); }
  function statBonus(tree, pts) {
    const out = {}, st = (tree.between && tree.between.stats) || {}, n = betweenCount(pts);
    for (const k of Object.keys(st)) out[k] = st[k] * n;
    return out;
  }
  /* v92u class passives (Scott t1689u): a tree may name a classPassive skill in its data ({"classPassive":{"skill":id}}).
     It is owned from the tree's first point, is not a tile, and its rank grows with every point in that tree up to treeMax:
     rank = round(points / perRank), at least 1, at most max (data/skilltrees-common.json classPassive; 40 points = rank 20, 50 = rank 25). */
  function cpCfg() { return (data() && data().classPassive) || {}; }
  function cpNode(t) { const c = t && t.classPassive; if (!c) return null; const sk = typeof c === "string" ? c : c.skill; return sk ? { at: 1, skill: sk, classPassive: true } : null; }
  function allNodes(t) { const c = cpNode(t), n = (t && t.nodes) || []; return c ? [c].concat(n) : n; }
  function cpRank(pts) {
    if (!(pts >= 1)) return 0; const C = cpCfg(), R = (data() && data().rank) || {};
    const per = C.perRank || R.perRank || 2, max = C.max || 25;
    return Math.max(1, Math.min(max, Math.round(Math.min(pts, treeMax()) / per)));
  }
  function classPassiveOf(p, treeId) { const t = treeDef(treeId); const c = cpNode(t); if (!c) return null; const pts = (p && p.tree && p.tree.pts && p.tree.pts[treeId]) || 0; return { tree: treeId, skill: c.skill, pts, rank: cpRank(pts), next: pts >= treeMax() ? null : cpRank(pts + 1) > cpRank(pts) ? 1 : 2 }; }
  function nodeRank(node, pts) {
    if (node && node.classPassive) return cpRank(pts);
    if (pts < node.at) return 0;
    const R = (data() && data().rank) || {}, max = R.max || 20;
    const r = Math.max(1, Math.min(max, Math.round(Math.min(pts, ultAt()) / (R.perRank || 2))));
    const def = skillDef(node.skill);
    return Math.min(r, (def && def.maxRank) || max);
  }
  // v84n: trees are linear. No pick-1-of-2 pairs: every node a tree has reached is owned and levels with the tree.
  // isHeld stays (always true) so kit code that asked keeps working.
  function isHeld() { return true; }
  // Ultimate nodes ({ultimate:true, kind:"active"|"passive"}). One per tree today; a second (e.g. at 80) only needs a node.
  function ultKind(n) { if (n.kind) return n.kind; const d = skillDef(n.skill); return d && d.type === "passive" ? "passive" : "active"; }
  function isUltId(id) {
    if (!id) return false;
    const all = D().skillTreesByClass || {};
    for (const c of Object.keys(all)) for (const t of (all[c] && all[c].trees) || []) for (const n of t.nodes || []) if (n.ultimate && n.skill === id) return true;
    for (const k of Object.keys(extraTrees)) for (const n of extraTrees[k].nodes || []) if (n.ultimate && n.skill === id) return true;
    return false;
  }
  function ultNodes(p) {
    const out = [];
    if (!active(p)) return out;
    for (const t of slotTrees(p)) for (const n of t.nodes) if (n.ultimate) out.push({ tree: t.id, skill: n.skill, at: n.at, kind: ultKind(n), owned: ((p.skills && p.skills[n.skill]) || 0) > 0 });
    return out;
  }
  // The HUD ult button shows only an owned ACTIVE ultimate (a passive ult is always on and needs no button).
  function ultOf(p) { const u = ultNodes(p).filter((x) => x.owned && x.kind === "active").sort((a, b) => a.at - b.at)[0]; return u ? u.skill : null; }
  function treeOfSkill(p, id) {
    for (const t of slotTrees(p)) for (const n of allNodes(t)) if (n.skill === id) return t;
    return null;
  }
  // r395 N-GearSkillLevelGate: gear unlocks an uninvested node only once the hero has enough tree points to reach it.
  // Total points include Paragon and bonus (quest) points. Invested skills always keep their gear bonus.
  function gearNode(p, id) {
    if (!id) return null;
    let best = null;
    const scan = (trees) => {
      for (const t of trees || []) if (t) for (const n of allNodes(t)) if (n && n.skill === id && (!best || n.at < best.at)) best = { at: n.at, tree: t, skill: id };
    };
    if (p && p.tree && p.tree.slots) { scan(slotTrees(p)); if (best) return best; }
    if (p) { const d = data(p.classId); scan(d && d.trees); if (best) return best; }
    const all = D().skillTreesByClass || {};
    for (const c of Object.keys(all)) scan(all[c] && all[c].trees);
    if (!best) scan(Object.values(extraTrees));
    if (!best) { const d = skillDef(id); if (d && d.branch) scan([treeDef(d.branch)]); }
    return best;
  }
  function gearBlocked(p, id) {
    if (!active(p) || ((p.skills && p.skills[id]) || 0) > 0) return false;
    const n = gearNode(p, id);
    return !!n && !(totalPoints(p) >= n.at);
  }
  function gearLevel(p, id) {
    const n = gearNode(p, id); if (!n) return null;
    const P = (data() && data().points) || {}, max = P.maxLevel || 50;
    // Keep the hero's existing bonus points and find the first level that reaches the node.
    const base = Object.assign({}, p || {}, { paragonLevel: (p && p.paragonLevel) || 0 });
    for (let L = 1; L <= max; L++) { base.level = L; if (totalPoints(base) >= n.at) return L; }
    return null;
  }
  function gearNote(p, id) {
    if (!gearBlocked(p, id)) return "";
    const L = gearLevel(p, id), n = gearNode(p, id);
    return L != null ? "(from Lv " + L + ")" : "(from " + n.at + " tree points)";
  }
  const freshSkillItems = new WeakSet();
  function markFreshItem(it) { if (it) freshSkillItems.add(it); return it; }
  function itemRollLevel(it) {
    let L = Math.max(1, (it && (it.ilvl || it.reqLevel)) || 1);
    // Normal drops can have their equip requirement clamped below their item level.
    if (it && it.reqLevelRaw != null && it.reqLevel != null) L = Math.min(L, Math.max(1, it.reqLevel));
    else if (it && freshSkillItems.has(it) && root.ABPower && ABPower.skillDropLevel) {
      const drop = ABPower.skillDropLevel(it);
      if (drop != null) L = Math.min(L, Math.max(1, drop));
    }
    return L;
  }
  function itemSkillEligible(it, id) {
    const n = gearNode(null, id); if (!n) return true;
    const L = itemRollLevel(it);
    return totalPoints({ level: L, tree: null }) >= n.at;
  }
  function itemModsEligible(it, mods) {
    const sk = mods && mods.skills;
    if (!sk || typeof sk !== "object" || Array.isArray(sk)) return true;
    return Object.keys(sk).every((id) => itemSkillEligible(it, id));
  }
  function rerouteMods(it, mods, rng) {
    if (itemModsEligible(it, mods)) return mods;
    const out = Object.assign({}, mods), sk = {};
    rng = rng || Math.random;
    for (const id of Object.keys(mods.skills)) {
      let to = id;
      if (!itemSkillEligible(it, id)) {
        const n = gearNode(null, id);
        const eligible = (trees) => {
          const ids = [];
          for (const t of trees || []) if (t) for (const x of t.nodes || []) {
            if (!x.ultimate && !isUltId(x.skill) && itemSkillEligible(it, x.skill) && ids.indexOf(x.skill) < 0) ids.push(x.skill);
          }
          return ids;
        };
        let pool = eligible(n ? [n.tree] : []);
        if (!pool.length && n) { const c = ownerClass(n.tree), d = c && data(c); pool = eligible(d && d.trees); }
        const freshIds = pool.filter((x) => sk[x] == null && mods.skills[x] == null);
        if (freshIds.length) pool = freshIds;
        if (pool.length) to = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
      }
      sk[to] = sk[to] == null ? mods.skills[id] : sk[to] + mods.skills[id];
    }
    out.skills = sk;
    return out;
  }
  function rerouteAffix(it, a, rng) {
    if (a && a.mods && !itemModsEligible(it, a.mods)) a.mods = rerouteMods(it, a.mods, rng);
    return a;
  }
  // Runtime-only tracking: a newly rolled random line may still be rerouted if the new drop's equip level is clamped.
  // Saved items, fixed unique/set mods and transferred lines are never tracked or rewritten.
  const freshSkillAffixes = new WeakSet();
  function freshSkillAffix(it, a, rng) {
    if (!a || !a.mods || !a.mods.skills) return a;
    rerouteAffix(it, a, rng);
    freshSkillAffixes.add(a);
    return a;
  }
  function finishSkillRolls(it, skipCap) {
    if (!it) return it;
    const freshItem = freshSkillItems.has(it);
    freshSkillItems.delete(it);
    if (!Array.isArray(it.affixes)) return it;
    for (let i = 0; i < it.affixes.length; i++) {
      const a = it.affixes[i];
      if (a && (freshSkillAffixes.has(a) || (freshItem && a.mods && a.mods.skills && !a.fixed))) {
        freshSkillAffixes.delete(a); rerouteAffix(it, a);
      }
    }
    return it;
  }
  function canSpend(p, treeId) {
    strCls = p.classId;
    const t = treeDef(treeId); if (!t || (p.tree.slots || []).indexOf(treeId) < 0) return { ok: false, reason: "No such tree." };
    const pts = p.tree.pts[treeId] || 0;
    if (pts >= treeMax()) return { ok: false, reason: str("maxed") };
    if (freePoints(p) < 1) return { ok: false, reason: str("noPoints") };
    if (pts + 1 >= ultAt()) for (const o of p.tree.slots) if (o !== treeId && (p.tree.pts[o] || 0) >= ultAt()) return { ok: false, reason: str("oneUltimate") };
    return { ok: true };
  }
  // Rebuild the legacy rank store from the tree (only on spend/reset/migrate).
  function derive(p) {
    if (!active(p)) return;
    const cls = (D().classes || []).find((c) => c.id === p.classId);
    const sk = {};
    for (const id of (cls && cls.skills) || []) sk[id] = 0;
    for (const t of slotTrees(p)) { const pts = p.tree.pts[t.id] || 0; for (const n of allNodes(t)) sk[n.skill] = nodeRank(n, pts); }
    /* r443 N-HymnGeneratorFirst: a save written before The Swell moved to Hymn's 1-point node keeps The Slow Ring it had learned (points follow the skill). */
    if (p.tree.hymnKeepHush && (p.tree.pts.hymn || 0) >= 1 && !(sk.hush > 0)) sk.hush = nodeRank({ skill: "hush", at: 1 }, p.tree.pts.hymn || 0);
    p.skills = sk;
    // Bar slots 1-4 are for actives only; an ultimate lives on its own HUD button (ultOf), so it never sits here.
    if (Array.isArray(p.bar)) p.bar = p.bar.map((id) => { if (id && typeof id === "object") id = id.id || id.skill || id.skillId; /* r351: old saves with object bar slots keep their skill */ return (typeof id === "string" && id && sk[id] > 0 && !isUltId(id) ? id : null); });
    if (Array.isArray(p.barMemory)) p.barMemory = p.barMemory.map((id) => (id && !isUltId(id) ? id : null));
    p.skillPoints = freePoints(p);
  }
  function spend(p, treeId) {
    const c = canSpend(p, treeId); if (!c.ok) return c;
    const t = treeDef(treeId), before = p.tree.pts[treeId] || 0;
    p.tree.pts[treeId] = before + 1;
    derive(p);
    const node = t.nodes.find((n) => n.at === before + 1);
    return { ok: true, unlocked: node ? node.skill : null };
  }
  // Load: re-derive ranks from the tree. v84n: saves from the pick-pair builds (p.tree.picks) simply own every skill again
  // (the set-aside side comes back at the tree's rank) and an ultimate on bar slots 1-4 moves to the ult button.
  // Points never change, so SAVE_VERSION stays 7.
  function normalizePicks(p) {
    if (!active(p)) return false;
    if (p.tree.picks) delete p.tree.picks;
    derive(p);
    return true;
  }
  function unspend(p, treeId) {
    if (!(p.tree.pts[treeId] > 0)) return false;
    p.tree.pts[treeId] -= 1; derive(p); return true;
  }
  function resetFree(p) {
    if (!active(p)) return 0;
    const s = spentPoints(p);
    for (const k of Object.keys(p.tree.pts)) p.tree.pts[k] = 0;
    p.buffs = (p.buffs || []).filter((b) => !isTreeBuff(b.id));
    derive(p);
    return s;
  }
  // Spell-book hook (next phase): swap one tree slot for another tree and reset every point for free.
  function registerTree(def) { if (def && def.id && Array.isArray(def.nodes)) extraTrees[def.id] = def; return !!(def && extraTrees[def.id]); }
  function replaceTree(p, slotIndex, treeId) {
    if (!active(p) || !treeDef(treeId) || slotIndex < 0 || slotIndex >= p.tree.slots.length) return false;
    if (p.tree.slots.indexOf(treeId) >= 0 && p.tree.slots[slotIndex] !== treeId) return false;
    const old = p.tree.slots[slotIndex];
    delete p.tree.pts[old];
    p.tree.slots[slotIndex] = treeId;
    p.tree.pts[treeId] = 0;
    resetFree(p);
    p.bar = [null, null, null, null];
    return true;
  }

  // ---- kits ------------------------------------------------------------------
  // kit(classId, impl): impl may define buffs (tree buff ids), sheetMods(p,m), postSheet(p,sheet), castExtra(e,def,t),
  // behaviors {name: fn(e,d2,rank,mul,raw)}, afterCast(e,def,d2,t,rank,mul), preDamage(e,target,a), onHit(ev,e),
  // onHurt(ev,e), onKilled(ev,e), tick(e,dt,freeze), clear().
  function kit(classId, impl) { if (classId && impl) kits[classId] = impl; return !!kits[classId]; }
  function kitOf(p) { return (p && kits[p.classId]) || null; }
  // v86 skill books: a tree's kit is its own class's kit (a borrowed Grimoire tree runs its class's kit; book trees name kitClass).
  function ownerClass(t) {
    if (!t) return null; if (t.kitClass) return t.kitClass;
    const all = D().skillTreesByClass || {};
    for (const c of Object.keys(all)) if ((all[c].trees || []).some((x) => x.id === t.id)) return c;
    return null;
  }
  function kitFor(p, t) { const c = ownerClass(t); return (c && kits[c]) || kitOf(p); }
  // every kit with a say for this hero: their class's, plus the class of any borrowed tree in a slot
  function kitsOf(p) {
    const out = [], k0 = kitOf(p); if (k0) out.push(k0);
    if (p && p.tree && p.tree.slots) for (const t of slotTrees(p)) { const k = kitFor(p, t); if (k && out.indexOf(k) < 0) out.push(k); }
    return out;
  }
  function isTreeBuff(id) { for (const k of Object.keys(kits)) if ((kits[k].buffs || []).indexOf(id) >= 0) return true; return false; }

  // ---- sheet ---------------------------------------------------------------
  function sheetMods(p) {
    if (!active(p)) return null;
    const m = {};
    for (const t of slotTrees(p)) {
      const sb = statBonus(t, p.tree.pts[t.id] || 0);
      for (const k of Object.keys(sb)) m[k] = (m[k] || 0) + sb[k];
    }
    for (const k of kitsOf(p)) if (k.sheetMods) k.sheetMods(p, m);
    if (root.ABBooks && root.ABBooks.sheetMods) root.ABBooks.sheetMods(p, m); // v86: book tier bonuses + book passives
    return m;
  }
  function rankOf(state, id) { return (state.sheet && state.sheet.ranks && state.sheet.ranks[id]) || 0; }
  function postSheet(p, sheet) {
    if (!active(p) || !sheet) return sheet;
    sheet.gearSkillPoints = totalPoints(p);
    if (root.ABUltToggle) root.ABUltToggle.gate(p, sheet); /* v91u: a passive ultimate that is switched off reads rank 0 */
    p.skillPoints = freePoints(p);
    sheet.treeMul = {}; sheet.treeBandMul = {};
    for (const t of slotTrees(p)) {
      const pts = (p.tree && p.tree.pts && p.tree.pts[t.id]) || 0;
      const tm = treeMul(p, t);
      sheet.treeMul[t.id] = tm.mul;
      sheet.treeBandMul[t.id] = tm.bandMul;
    }
    sheet.coreFlatCut = 0; // v94d N-RemoveWeaponHitCap (Scott t2090u): flat elemental adds are no longer capped at the weapon hit

    if (coreOn() && T_().coreVitLifePct > 0 && sheet.life > 0) { const add = Math.round(sheet.life * (sheet.vit || 0) * T_().coreVitLifePct / 100); sheet.life += add; sheet.coreVitLife = add; }
    if (coreOn() && T_().coreTankBaseMul > 0 && T_().coreTankBaseMul !== 1 && p && p.tree && p.tree.pts) { /* v90r roles (Scott t1420u): tank heroes (Warden tree ahead of Brand / Ember) deal coreTankBaseMul of unconditional damage */
      const tp = p.tree.pts, w = tp.warden || 0;
      if (w > 0 && w >= (tp.brand || 0) && w >= (tp.ember || 0)) { sheet.coreRoleMul = T_().coreTankBaseMul; }
      else sheet.coreRoleMul = 1;
    } else sheet.coreRoleMul = 1;
    /* v92u: class passives with params.perRankPct raise a sheet total by pct x rank % (Iron Oath: Defense) */
    sheet.classPassivePct = {};
    for (const t of slotTrees(p)) { const c = cpNode(t); if (!c) continue; const d = skillDef(c.skill), pr = d && d.params && d.params.perRankPct; if (!pr) continue;
      const r = (sheet.ranks && sheet.ranks[c.skill]) || (p.skills && p.skills[c.skill]) || 0; if (!(r > 0)) continue;
      for (const k of Object.keys(pr)) if (typeof sheet[k] === "number") { const add = Math.round(sheet[k] * pr[k] * r / 100); sheet[k] += add; sheet.classPassivePct[k] = (sheet.classPassivePct[k] || 0) + add; } }
    /* v90w (Scott, Dec 8 2:35 PM): Blood for Iron gives +defensePct % of total Defense while up; when it ends, Iron Spent cuts Defense dropPct % for dropSec s */
    const bfi = getBuff(p, "life_spite_bulwark"), isp = getBuff(p, "iron_spent");
    sheet.bfiDefenseBase = sheet.defense;
    if (bfi && bfi.defensePct > 0) { const add = Math.round(sheet.defense * bfi.defensePct / 100); sheet.defense += add; sheet.bfiDefenseAdd = add; } else sheet.bfiDefenseAdd = 0;
    if (isp && isp.defensePct > 0) { const cut = Math.round(sheet.defense * isp.defensePct / 100); sheet.defense = Math.max(0, sheet.defense - cut); sheet.bfiDefenseCut = cut; } else sheet.bfiDefenseCut = 0;
    const sd = getBuff(p, "shield_down");
    if (sd) { // v90o-diag: Shield Down (Anvil Bash)
      if (sd.armorPct > 0) sheet.defense = Math.max(0, Math.round(sheet.defense * (1 - sd.armorPct / 100)));
      if (sd.noBlock) sheet.block = 0;
      sheet.shieldDown = { armorPct: sd.armorPct || 0, noBlock: !!sd.noBlock, remaining: sd.remaining };
    }
    for (const k of kitsOf(p)) if (k.postSheet) k.postSheet(p, sheet);
    if (root.ABPoison && root.ABPoison.htSheet) root.ABPoison.htSheet(p, sheet);
    return sheet;
  }

  // ---- casting ------------------------------------------------------------
  function scaleArr(a, k) { return Array.isArray(a) ? a.map((x) => x * k) : typeof a === "number" ? a * k : a; }
  function scaled(def, mul, area, extra) {
    const pr = Object.assign({}, def.params || {});
    if (pr.physMult) pr.physMult = scaleArr(pr.physMult, mul);
    if (pr.range != null && def.behavior !== "projectile") pr.range = pr.range * area;
    if (pr.radius != null && def.behavior !== "projectile") pr.radius = scaleArr(pr.radius, area);
    if (pr.arc != null) pr.arc = Math.min(Math.PI * 2, pr.arc * area);
    Object.assign(pr, extra || {});
    return Object.assign({}, def, { params: pr });
  }
  function hasBuff(p, id) { return (p.buffs || []).some((b) => b.id === id && b.remaining > 0); }
  function getBuff(p, id) { return (p.buffs || []).find((b) => b.id === id && b.remaining > 0) || null; }
  // v84u: a tree may scale all of its skills from a stat ({"scaling":{"stat":"ene","pctPerPoint":1}} in the tree data): +pctPerPoint % damage per
  // point of that stat on the live sheet, added to the tree's damage %. Ember (Warden) spells use Energy; Brand's weapon hits already scale from Strength.
  function scalePct(t, k) { const sc = t && t.scaling; if (!sc || !sc.stat) return 0; const A = root.ASHBOUND, sh = A && A.state && A.state.sheet; return ((sh && sh[sc.stat]) || 0) * (sc.pctPerPoint || 0) * (k == null ? 1 : k); }
  /* v90o-diag: k = the share of the tree stat term this skill really gets (weaponSkillTreeStatMul for weapon skills on a Str / Dex tree, else 1);
     pctPerPoint and pct are the effective numbers, basePctPerPoint is the tree's own. Tooltips hide the line when k is 0. */
  function scalingOf(p, id) { const t = treeOfSkill(p, id), sc = t && t.scaling; if (!(sc && sc.stat)) return null; const k = treeStatK(t, id); return { stat: sc.stat, k: k, basePctPerPoint: sc.pctPerPoint || 0, pctPerPoint: (sc.pctPerPoint || 0) * k, pct: scalePct(t, k), tree: t.id }; }
  /* v90t (Scott t1431u): a tank hero (Warden tree ahead of Brand / Ember) whose Warden tree reached the ultimate point keeps the 41-50 damage band on every tree it spends in:
     band points = total points spent (capped at the tree max) instead of the tree's own. Core model only, tune.coreTankSideBand (0 = off). */
  function tankSideBandPts(p, t, pts) {
    const T = T_();
    if (!(coreOn() && T.coreTankSideBand > 0 && p && p.tree && p.tree.pts && t)) return pts;
    const tp = p.tree.pts, w = tp.warden || 0;
    if (!(w >= ultAt() && w >= (tp.brand || 0) && w >= (tp.ember || 0))) return pts;
    if (T.coreTankSideBand === 2 && t.id === "warden") return pts; /* mode 2: only the side trees borrow the band, the Warden tree keeps its own points (the locked Warden boss numbers do not move) */
    return Math.max(pts, Math.min(treeMax(), spentPoints(p)));
  }
  function treeMul(p, t, k) { const pts0 = (p && p.tree && p.tree.pts && t) ? (p.tree.pts[t.id] || 0) : 0, pts = tankSideBandPts(p, t, pts0), ptsOwn = pts0; const bk = (root.ABBooks && root.ABBooks.treeDamagePct) ? root.ABBooks.treeDamagePct(p, t) : 0; return { mul: (coreOn() ? corePoolMul((damagePct(t, ptsOwn) + bk) / 100) : (1 + (damagePct(t, ptsOwn) + scalePct(t, k) + bk) / 100)) * bandMul(pts), area: 1 + (areaPct(t, ptsOwn) + gearArea()) / 100, bandMul: bandMul(pts) }; }
  /* v87: affix Skill Area (data/items.json areaOfEffect -> sheet.area, capped by affixPools.caps) */
  function gearArea() { const A = root.ASHBOUND, sh = A && A.state && A.state.sheet; return (sh && sh.area) || 0; }
  /* v90o-diag: a WEAPON skill already takes Strength / Dexterity through the weapon damage line ((1 + stat x rate + Enhanced Damage) in index.html Re),
     so a tree that also adds "+x% per point of Strength" on top (Warden: 1% per Strength) counted the same stat twice (Anvil Bash: weapon x6.7, tree x7.8).
     data/tune.json weaponSkillTreeStatMul scales that tree term for usesWeapon skills when the tree stat is str / dex (1 = old behaviour, 0 = none). Spells keep the full tree term. */
  /* v90r core damage model (data/tune.json damageModel "core", default off; docs/DAMAGE-BUDGET.md):
     no tree "+x% per point of a stat" term; the tree's own +% joins Enhanced Damage in ONE additive pool; one core-stat term
     final x (1 + stat x coreStatK) in preDamage (Strength for attacks / weapon skills, Energy for spells); Vitality adds % max life. */
  /* core: the tree +% sits in the same additive pool as Enhanced Damage: (1 + ED + tree) instead of (1 + ED) x (1 + tree).
     The weapon line / abSkillMul already apply (1 + ED), so the tree factor is (1 + ED + tree) / (1 + ED). */
  function corePoolMul(tr) { const A = root.ASHBOUND, sh = A && A.state && A.state.sheet, ed = Math.max(0, (sh && sh.edmg) || 0); return (1 + ed + tr) / (1 + ed); }
  const PROC_KINDS = { effect: 1, thorns: 1, dot: 1, lava: 1, explode: 1 };
  /* v90r core budget (data/tune.json damageModel "core"; docs/DAMAGE-BUDGET.md). Sources report into buckets with ABTree.bucket(a, b, k):
     "pool" = +% added into ONE pool with Enhanced Damage and the tree %, "pay" = stack payoffs (marks spent, Challenged, Kiln's Due) under ONE cap,
     "ult" = ultimate under ONE cap, "crit" = extra crit size (capped with critMult). With the model off, bucket() multiplies exactly like before.
     coreFinal runs once per hit as the OUTERMOST preDamage wrapper: hit x core stat x pool x capped pay x capped ult (x spell base).
     Procs never take skill multipliers, payoffs or crit: they are reset to their own base; a proc that is a % of a hit has that hit's payoff stripped. */
  function bucket(a, b, k) {
    if (!a || !(k > 0) || k === 1) return;
    if (!coreOn()) { for (const f of DMG_KEYS) if (typeof a[f] === "number") a[f] *= k; return; }
    const L = a._bk || (a._bk = { pool: 0, pay: 1, ult: 1, crit: 1 });
    if (b === "pool") L.pool += k - 1;
    else if (L[b] != null) L[b] *= k;
    else for (const f of DMG_KEYS) if (typeof a[f] === "number") a[f] *= k;
  }
  function isProcHit(a) { return !!(PROC_KINDS[a.kind] || a.ttpc || a._derived || (a.fx && !ownSkillFx(a)) || a.tag === "splash" || a.tag === "execute"); }
  /* v91c (Scott, Dec 9): projectile landings from spells. A player projectile carries its skill on a.skill, and js/ab-skillfx.js stamps
     a.fx = skill id on it for the trail. That stamp alone made isProcHit() true, so the landing went through the proc path (reset to raw,
     Strength stat, no skill multipliers) although it is the skill's own hit; the cast (api.curSkill) is over by then. When the fx stamp is
     just the hit's own skill, it is not a proc: the hit takes the normal skill path with its own skill's stat (spell = Energy + cross share). */
  function ownSkillFx(a) { return !!(a && a.fx && a.skill && a.fx === a.skill && !api.curSkill && !a.ttpc && !a._derived && !PROC_KINDS[a.kind] && !a.minion && skillDef(a.skill)); }
  function isDerivedHit(a) { return !!(a._derived || a.ttpc || a.tag === "splash"); }
  /* v91c (Scott Dec 9): cross-stat for the classes in tune.coreCrossStatClasses (Cinder Warden): an Energy spell counts ene + coreCrossStatPct % of str,
     a Strength attack / weapon skill counts str + coreCrossStatPct % of ene. Damage only: Ash Ward and Blood for Iron read their own numbers. */
  function crossFrac(e) { const T = T_(), cl = T.coreCrossStatClasses; return (cl && cl.indexOf(e && e.player && e.player.classId) >= 0) ? Math.max(0, T.coreCrossStatPct || 0) / 100 : 0; }
  /* TTPC-295 N-SkillTagCoreStatMismatch (Scott t2144u-t2148u): Dexterity classes (tune.coreDexStatClasses: Briar Stalker, Salt Reaver) use Dexterity as the ONE core stat for every skill in all 3 trees, attacks and spells alike. */
  function dexCore(e) { const cl = T_().coreDexStatClasses || ["briar_stalker", "salt_reaver"]; return cl.indexOf(e && e.player && e.player.classId) >= 0; }
  function coreStatName(e, spell) { return dexCore(e) ? "dexterity" : spell ? "energy" : "strength"; }
  function coreStat(e, spell) { const sh = e.sheet || {}; if (dexCore(e)) return Math.max(0, sh.dex || 0); const main = Math.max(0, (spell ? sh.ene : sh.str) || 0), other = Math.max(0, (spell ? sh.str : sh.ene) || 0); return main + other * crossFrac(e); }
  function coreStatMul(e, a, spell) { return 1 + coreStat(e, spell) * (T_().coreStatK || 0); }
  /* v91c: kill bursts (sigburst: Brandfall and the other signature bursts; detonation: Ash Detonation's death burst; kind explode: an item's explode-on-kill effect) deal tune.bossBurstMul of their damage to a boss, so a pack dying next to a boss cannot take a third of its life. Trash and elites are unchanged. */
  function bossBurstCut(target, a) {
    const k = T_().bossBurstMul; if (!(k > 0) || k >= 1 || !target || !target.boss || !a || (a.tag !== "sigburst" && a.tag !== "detonation" && a.kind !== "explode")) return;
    for (const f of DMG_KEYS) if (typeof a[f] === "number") a[f] *= k;
  }
  function coreFinal(e, target, a, raw) {
    const T = T_(), sh = e.sheet || {}, p = e.player, L = a._bk || { pool: 0, pay: 1, ult: 1, crit: 1 };
    const own = ownSkillFx(a) ? skillDef(a.skill) : null;
    const def = api.curSkill ? skillDef(api.curSkill) : own, spell = !!def && !def.usesWeapon && (own && !api.curSkill ? def.damageKind !== "attack" : a.kind !== "attack");
    const mulAll = (m) => { if (m !== 1) for (const f of DMG_KEYS) if (typeof a[f] === "number") a[f] *= m; };
    if (isProcHit(a)) {
      for (const f of DMG_KEYS) if (typeof raw[f] === "number") a[f] = raw[f];
      a.canCrit = false; a.forceCrit = false;
      if (a.kind === "thorns") return;
      if (isDerivedHit(a)) mulAll(api._lastStrip || 1);
      else if (!a._rwExact) mulAll(coreStatMul(e, a, spell) * (1 + L.pool));
      a._core = "proc"; return;
    }
    const H = coreHitMul(e, def, spell, L), m = H.m, B = H.B, fm = H.fm, pay = H.pay, ult = H.ult, crit = H.crit;
    for (const f of DMG_KEYS) if (typeof a[f] === "number") a[f] *= H.key(f);
    if (a.fireCritMult) a.fireCritMult = Math.min(a.fireCritMult, T.coreCritMultCap || 2);
    api._lastStrip = 1 / (pay * ult * crit);
    a._core = m; a._corePay = L.pay; a._corePool = L.pool; a._coreB = B; a._corePoolCap = H.poolCap; a._coreSpell = !!spell;
    if (root.__coreTrace) root.__coreTrace.push({ sk: api.curSkill || a.skill || null, kind: a.kind, statMul: +coreStatMul(e, a, spell).toFixed(3), pay: +L.pay.toFixed(3), payCapped: +pay.toFixed(3), pool: +L.pool.toFixed(3), B: +B.toFixed(3), fm: fm, crit: L.crit, pre: Math.round(DMG_KEYS.reduce((t, f) => t + (typeof a[f] === "number" ? a[f] : 0), 0)) }); /* diagnostics only (bench) */
  }
  /* v90r core: the per-hit multiplier for a skill hit (not a proc). L = the hit's bucket ledger ({pool, pay, ult, crit}).
     Shared by coreFinal (real hits) and coreEstimate (the "Hits for" tooltip, L empty = no stacks, no crit). */
  /* v90w (Scott, Dec 8 2:32 PM): The Wall That Burns damage bonus ramps with missing life instead of a flat x1.6 under 40% life.
     +coreTankMissingLifePct % damage per 1% of life missing, capped at the old full bonus (coreTankLowLifeDmgMul - 1, +60%), which is reached at
     lowLifePct (40%) life left. Needs the passive and the tank role (caller checks the role). Spiteplate x2 and double swing speed stay gated under 40%.
     Returns { now, full, at } in % or null. */
  function missingLifeBonus(e) {
    const T = T_(), full = ((T.coreTankLowLifeDmgMul || 1) - 1) * 100; if (!(full > 0) || !e || !e.player || !e.sheet) return null;
    const bd = skillDef("unbroken_bastion"), r = rankOf(e, "unbroken_bastion"); if (!bd || r <= 0) return null;
    const life = Math.max(1, e.sheet.life || 1), hp = Math.max(0, Math.min(life, e.player.hp || 0)), missing = (1 - hp / life) * 100;
    const per = T.coreTankMissingLifePct == null ? 1 : T.coreTankMissingLifePct;
    return { now: Math.round(Math.min(full, Math.max(0, missing * per)) * (window.ABUltToggle ? ABUltToggle.f("unbroken_bastion") : 1) * 10) / 10, full: Math.round(full), at: (bd.params && bd.params.lowLifePct) || 40 };
  }
  /* r398: phase in r341 endgame coreSkillPct buffs across the campaign (pre-r341 through Normal, blending to current coreSkillPct by level 50; Rifts and L50+ use exact current coreSkillPct). */
  function campaignSkillBlend(e, curve) {
    const st = e || (root.ASHBOUND && root.ASHBOUND.state) || null;
    const w = st && st.world;
    if (w && (w.kind === "rift" || w.id === "rift")) return 1;
    if (st && st.mode === "dead" && st.ui && st.ui.deathRift) return 1;
    const p = st && st.player;
    if (!p) return 1;
    if (p.paragon > 0) return 1;
    const lvl = Math.max(1, +p.level || 1);
    if (!Array.isArray(curve) || !curve.length) return lvl >= 50 ? 1 : lvl <= 25 ? 0 : (lvl - 25) / 25;
    if (lvl <= curve[0][0]) return curve[0][1];
    for (let i = 1; i < curve.length; i++) {
      const x0 = curve[i - 1][0], y0 = curve[i - 1][1], x1 = curve[i][0], y1 = curve[i][1];
      if (lvl <= x1) return x1 === x0 ? y1 : y0 + (y1 - y0) * ((lvl - x0) / (x1 - x0));
    }
    return curve[curve.length - 1][1];
  }
  function coreSkillPct(e, defOrId) {
    const T = T_(), id = typeof defOrId === "string" ? defOrId : (defOrId && defOrId.id);
    const cur = id && T.coreSkillPct && T.coreSkillPct[id] > 0 ? +T.coreSkillPct[id] : 0;
    if (!(cur > 0)) return 0;
    const cfg = T.coreSkillPctCampaign;
    if (!cfg || cfg.enabled === false) return cur;
    const base = cfg.base && Object.prototype.hasOwnProperty.call(cfg.base, id) ? +cfg.base[id] : 0;
    if (!(base > 0) || cur === base) return cur; /* r398 smoothing: blend also runs downward when r390 lowered cur below the campaign base (Rifts / L50+ still exactly cur) */
    const t = Math.max(0, Math.min(1, campaignSkillBlend(e, cfg.blendCurve)));
    return base + (cur - base) * t;
  }
  function coreSkillMul(e, defOrId) {
    const sp = coreSkillPct(e, defOrId);
    return sp > 0 ? sp / 100 : 1;
  }
  function coreHitMul(e, def, spell, L) {
    const T = T_(), sh = e.sheet || {}, p = e.player;
    const t = def ? treeOfSkill(p, def.id) : null, pts = t && p && p.tree && p.tree.pts ? (p.tree.pts[t.id] || 0) : 0;
    const bk = t && root.ABBooks && root.ABBooks.treeDamagePct ? root.ABBooks.treeDamagePct(p, t) : 0;
    const B = 1 + Math.max(0, sh.edmg || 0) + (t ? (damagePct(t, pts) + bk) / 100 : 0), fm = Math.max(0, sh.fireMult || 0), cm = Math.max(0, sh.coldMult || 0), lm = Math.max(0, sh.lightMult || 0);
    let pay = Math.min(T.corePayCap || 2, L.pay); const ult = Math.min(T.coreUltCap || 2, L.ult);
    const crit = L.crit > 1 ? Math.min(L.crit, Math.max(1, (T.coreCritMultCap || 2) / (sh.critMult || 1.5))) : 1;
    const rm0 = sh.coreRoleMul > 0 ? sh.coreRoleMul : 1; /* v90r roles (Scott t1420u): tank heroes, unconditional part */
    let rm = rm0;
    if (rm0 !== 1 && t && t.id !== "warden" && T.coreTankSideMul != null) { /* v90t: a tank's side-tree (Brand / Ember) skills use coreTankSideMul instead of the tank cut (a number, or {brand, ember} per tree) */
      const sm = typeof T.coreTankSideMul === "object" ? T.coreTankSideMul[t.id] : T.coreTankSideMul;
      if (sm > 0) rm = sm;
    }
    if (rm !== 1 && T.coreTankPayKeep > 0 && pay > 1) pay = Math.min(T.corePayCap || 2, 1 + (pay - 1) * T.coreTankPayKeep); /* keep the stacked payoff strong */
    let m = coreStatMul(e, null, spell) * pay * ult * crit * rm;
    const ll = rm0 !== 1 ? missingLifeBonus(e) : null; /* v90w (Scott, 2:32 PM): The Wall That Burns, tank role only: +1% damage per 1% life missing, full at 40% life */
    if (ll && ll.now > 0) m *= 1 + ll.now / 100;
    /* v90w (Scott t1468u): spells no longer take a hidden multiplier from the item power of the weapon / off-hand (was x itemMul^coreSpellPowerExp).
       Spell damage comes from the skill's own rank damage, the gear elemental damage share (printed on the item), elemental %, and the spell stat. */
    const sp = def ? coreSkillPct(e, def) : 0; if (sp > 0) m *= sp / 100; /* core-only skill % (r398: phased in from pre-r341 base during campaign) */
    const cap = 1 + (T.corePoolCap == null ? 99 : T.corePoolCap), pl = (x) => Math.min(cap, x); /* ONE pool, capped */
    /* r403 Part H: these fire spells keep their original coreSkillPct; compensate for the unified spell pool using the reference in tune.fireSpellPoolComp ("fireMult" = the player's own fire %; fixed references could not keep both campaign and T100 in range).
       The same factor applies to every portion of the hit, in real hits and in "Hits for". */
    let comp = 1;
    const refs = T.fireSpellPoolComp;
    if (spell && def && refs && Object.prototype.hasOwnProperty.call(refs, def.id)) {
      const r = Math.max(0, +(refs[def.id] === "fireMult" ? fm : refs[def.id]) || 0), now = pl(B + L.pool) / B;
      if (r > 0 && now > 0) comp = (pl(B + L.pool + r) / (B * (1 + r))) / now;
      m *= comp;
    }
    /* r403 Part C: unified elemental rule per skill type — spells multiply all elements outside corePoolCap; weapon skills pool all elements inside corePoolCap. */
    return { lowLife: ll ? { id: "lowLife", x: 1 + ll.now / 100, now: ll.now, full: ll.full, at: ll.at } : null, m: m, B: B, fm: fm, cm: cm, lm: lm, pay: pay, payRaw: L.pay, ult: ult, crit: crit, rm: rm, rm0: rm0, stat: coreStatMul(e, null, spell), sp: sp > 0 ? sp / 100 : 1, comp: comp, poolCap: cap, key: (f) => { if (spell) return m * (pl(B + L.pool) / B); const em = f === "fire" ? fm : f === "cold" ? cm : f === "light" ? lm : 0; return m * (em > 0 ? pl(B + L.pool + em) / (B * (1 + em)) : pl(B + L.pool) / B); } };
  }
  /* "Hits for" in core mode: the estimator's raw parts ({phys:[lo,hi], fire:..., total}) x the same core multiplier a real hit gets (no stacks, no crit). */
  /* v90w (Scott t1468u): the always-on outgoing multipliers (class weapon %, Kiln's Due x2, Open Palms) a real hit gets in preDamage, as a bucket ledger. */
  /* v90w r97: Ashen slot powers (js/ab-ashenslots.js outgoingPct) add to the hit's pool. The ones a hit of this skill always has count in
     "Hits for": Close Quarters on the top of every skill's range (a hit may or may not be near), Spoken Grip for skills, Plain Hand for the basic attack.
     The rest are conditional and only labeled with their size (slotConds). Procs never get them (noSlots). */
  function slotSplit(e, def) {
    const W = root.ABAshenSlots && root.ABAshenSlots.worn ? root.ABAshenSlots.worn(e.player) : {}, on = [], cond = [];
    for (const id in W) {
      const w = W[id]; if (!(w.pct > 0)) continue;
      const it = w.item || {}, name = it.name || id, sp = w.spec || {};
      const x = { id: id, name: name, pct: w.pct, maxPct: w.maxPct, spec: sp, bucket: "pool", k: 1 + w.pct / 100 };
      if (id === "close_quarters" && def) { x.near = true; on.push(x); } /* any skill hit can land inside or outside nearTiles (a spell from range, a melee hit on a big foe): counted on the top of the range only */
      else if (id === "spoken_grip" && def) on.push(x);
      else if (id === "plain_hand" && !def) on.push(x);
      else if (id === "spoken_grip" || id === "plain_hand") continue;
      else cond.push(x);
    }
    return { on: on, cond: cond };
  }
  function alwaysLedger(e, def, opt) {
    const L = { pool: 0, pay: 1, ult: 1, crit: 1 }, items = [];
    const A = def && root.ABTtpc && root.ABTtpc.alwaysOn ? root.ABTtpc.alwaysOn(e.player, def.id) : [];
    for (const x of A) { if (x.bucket === "pool") L.pool += x.k - 1; else L.pay *= x.k; items.push(x); }
    if (!(opt && opt.noSlots) && e && e.player) for (const x of slotSplit(e, def).on) { if (x.near && opt && opt.noNear) continue; L.pool += x.k - 1; items.push(x); }
    return { L: L, items: items };
  }
  /* v90w: every multiplier between the raw skill parts and the number a non-crit hit deals (no enemy debuffs), with its real size,
     for the skill popup. [{ id, x, name?, cond? }] in the order they apply. Labels: data/skill-scaling.json hit.factors */
  function dmgFactors(e, def) {
    const out = []; if (!e || !def || !e.player) return out;
    const p = e.player, t = treeOfSkill(p, def.id);
    if (t) { const tm = skillMul(p, def.id); if (Math.abs(tm.mul - 1) > 0.001) out.push({ id: "tree", x: tm.mul, name: t.name, band: tm.bandMul }); }
    if (root.ABGen && root.ABGen.castParts) for (const c of root.ABGen.castParts(e, def)) out.push({ id: c.id, x: c.k });
    const cls = root.ASHBOUND_DATA && (root.ASHBOUND_DATA.classes || {}).classes ? (root.ASHBOUND_DATA.classes.classes || []).find((c) => c.id === p.classId) : null;
    if (cls && cls.skillDamageMul && cls.skillDamageMul !== 1) out.push({ id: "classMul", x: cls.skillDamageMul, name: cls.name });
    if (!coreOn()) return out;
    const al = alwaysLedger(e, def), H = coreHitMul(e, def, !def.usesWeapon, al.L);
    if (H.rm !== 1) out.push({ id: H.rm !== H.rm0 ? "tankSide" : "tank", x: H.rm, name: t ? t.name : "" });
    if (H.sp * H.comp !== 1 && def.usesWeapon === false) out.push({ id: "skillPct", x: H.sp * H.comp, name: def.name }); /* v91c: a spell's own tune.coreSkillPct (weapon skills show it in the kind line) */
    for (const it of al.items) out.push({ id: it.bucket === "pay" ? "pay" : it.near ? "poolNear" : "poolItem", x: it.k, name: it.name });
    if (H.payRaw > H.pay + 1e-9) out.push({ id: "payCap", x: H.pay });
    const poolNow = H.B + al.L.pool + (def.usesWeapon ? Math.max(H.fm, H.cm || 0, H.lm || 0) : 0);
    if (poolNow > H.poolCap) out.push({ id: "poolCap", x: H.poolCap - 1 });
    if (H.lowLife) out.push(H.lowLife);
    for (const c of slotSplit(e, def).cond) out.push({ id: "slotCond", type: c.id, x: c.k, pct: c.pct, maxPct: c.maxPct, spec: c.spec, name: c.name, cond: true });
    return out;
  }
  /* v90w (Scott t1468u): what a proc really gets in coreFinal, so unique / awaken lines can print the real number.
     procMul: a proc that is not a % of a hit = raw x hit stat (Strength) x (1 + always-on pool). basicHitMul: a real non-crit basic attack hit / the sheet hit. */
  function procMul(e) {
    if (!coreOn() || !e || !e.player) return 1;
    return coreStatMul(e, null, false) * (1 + alwaysLedger(e, null, { noSlots: true }).L.pool);
  }
  /* the hit a "% of the hit" proc is shown on: the first generator in the chain (what the attack button casts), its non-crit average
     "Hits for" with its payoff stripped (coreFinal strips the source hit's payoff from derived procs). null = no chain (use the basic hit). */
  function procRefHit(e) {
    if (!coreOn() || !e || !e.player || !root.ABGen || !root.ABGen.chain || !root.ABHitEst) return null;
    const c = root.ABGen.chain(e.player) || [], id = c[0], d = id ? skillDef(id) : null; if (!d) return null;
    const r = (e.sheet && e.sheet.ranks && e.sheet.ranks[id]) || 1; let t;
    try { t = root.ABHitEst.parts(e, d, r).total; } catch (x) { return null; }
    const al = alwaysLedger(e, d), pay = Math.min(T_().corePayCap || 2, al.L.pay) * 1;
    return { name: d.name, avg: (t[0] + t[1]) / 2 / (pay > 0 ? pay : 1) };
  }
  function basicHitMul(e) {
    if (!coreOn() || !e || !e.player) return 1;
    const al = alwaysLedger(e, null), H = coreHitMul(e, null, false, al.L);
    return H.key("phys");
  }
  function coreEstimate(e, def, parts) {
    if (!coreOn() || !e || !def || !parts) return parts;
    const al = alwaysLedger(e, def), H = coreHitMul(e, def, !def.usesWeapon, al.L), o = { total: [0, 0] };
    /* v90w r97: Close Quarters only on the top of the range (a hit can land past its tiles) */
    const H0 = al.items.some((x) => x.near) ? coreHitMul(e, def, !def.usesWeapon, alwaysLedger(e, def, { noNear: true }).L) : H;
    for (const f in parts) { if (f === "total") continue; const r = parts[f] || [0, 0]; o[f] = [r[0] * H0.key(f), r[1] * H.key(f)]; o.total[0] += o[f][0]; o.total[1] += o[f][1]; }
    return o;
  }
  /* core text: payoff lines read the core number (data/tune.json coreSigConsume) instead of the baseline one. */
  function coreText(id, line) {
    if (!coreOn() || typeof line !== "string") return line;
    const v = T_().coreSigConsume && T_().coreSigConsume[id]; if (!(v > 0)) return line;
    const T = T_(), cap = T.corePayCap || 2, A = root.ASHBOUND, e = A && A.state, d = skillDef(id);
    /* v90w: the real gain at 4 stacks after the shared payoff cap, counting the always-on payoffs (Kiln's Due x2) this skill already has */
    const al = e && e.player && d ? alwaysLedger(e, d) : null, base = al ? al.L.pay : 1, pb = Math.min(cap, base);
    const maxPct = Math.round((Math.min(cap, base * (1 + 4 * v / 100)) / pb - 1) * 100);
    const why = al && base > 1 && maxPct < Math.round(4 * v) ? (hitTxt("payCapNote", { cap: fmtX(cap), name: al.items.filter((x) => x.bucket === "pay").map((x) => x.name).join(", ") }) || "") : "";
    return line.replace(/\+\d+(?:\.\d+)?% damage per (\w+ )?stack( spent)?/g, function (m0, w, sp) { return "+" + v + "% damage per " + (w || "") + "stack" + (sp || "") + " (+" + maxPct + "% at 4" + why + ")"; });
  }
  function hitTxt(k, v) { let t = (((D().skillScaling || {}).hit || {}).factors || {})[k]; if (t == null) return ""; for (const q in v || {}) t = String(t).split("{" + q + "}").join(String(v[q])); return t; }
  function fmtX(x) { return "\u00d7" + (Math.round(x * 100) / 100); }
  let coreDepth = 0;
  function coreWrap() {
    const inner = api.preDamage; if (!inner || inner.__coreFinal) return;
    const w = function (e, target, a) {
      if (coreDepth > 0 || !coreOn() || !a || a.source !== "player" || !target || !e || target === e.player || target.friendly) return inner.apply(this, arguments);
      if ((root.__benchLowLife || T_().coreBenchLowLife) && e.sheet && e.sheet.life > 0 && e.player.hp > e.sheet.life * 0.35) e.player.hp = e.sheet.life * 0.35; /* bench only */
      const raw = {}; for (const f of DMG_KEYS) if (typeof a[f] === "number") raw[f] = a[f];
      coreDepth++; let r; try { r = inner.apply(this, arguments); } finally { coreDepth--; }
      try { coreFinal(e, target, a, raw); } catch (err) { console.warn("ABTree core", err); }
      bossBurstCut(target, a);
      return r;
    };
    w.__coreFinal = true; api.preDamage = w;
  }
  function T_() { return (D().tune || root.AB_TUNE || {}); }
  function coreOn() { return T_().damageModel === "core"; }
  function weaponTreeStatK(id) {
    const T = (D().tune || root.AB_TUNE || {}), k = T.weaponSkillTreeStatMul; if (k == null || k === 1) return 1;
    const d = skillDef(id); return (d && d.usesWeapon) ? k : 1;
  }
  function treeStatK(t, id) { if (coreOn()) return 0; const sc = t && t.scaling; return (sc && (sc.stat === "str" || sc.stat === "dex")) ? weaponTreeStatK(id) : 1; }
  function skillMul(p, id) { const t = treeOfSkill(p, id); if (!t) return { mul: 1, area: 1 }; return treeMul(p, t, treeStatK(t, id)); }
  function withMul(mul, fn) { const prev = api.curMul; api.curMul = mul; try { return fn(); } finally { api.curMul = prev; } }
  // v84n: which skill is casting (tree marks read it). Queued hits (pending) remember the skill that queued them.
  function withSkill(id, fn) { const prev = api.curSkill; api.curSkill = id || null; try { return fn(); } finally { api.curSkill = prev; } }
  pending.push = function () { for (const q of arguments) if (q) { if (q.skill === undefined) q.skill = api.curSkill || null; if (root.ABRework && ABRework.currentAction) q._rwAction = ABRework.currentAction(); if (q._r389Cast === undefined && root.ABR389 && ABR389.currentCast) q._r389Cast = ABR389.currentCast(q.skill); } return Array.prototype.push.apply(this, arguments); };

  // v84u: a tree may add extra projectiles at point milestones (ember.volley). Cinder Spark fires a narrow fan,
  // still aimed along the current facing (the game already turns to the target). Each coal is a full Spark (Kindle, damage).
  // v84v: numbers from worn Ember uniques (data/unique-effects.json spark_coal / kindled_mana / slag_rock via ABEffects.passiveSum).
  function gearFx(p, type, key) { return (root.ABEffects && root.ABEffects.passiveSum && p) ? (root.ABEffects.passiveSum(p, type, key) || 0) : 0; }
  function gearFxMax(p, type, key) { return (root.ABEffects && root.ABEffects.passiveMax && p) ? root.ABEffects.passiveMax(p, type, key) : null; }
  function bloomAreaMul(p) { return 1 + gearFx(p, "kindled_mana", "bloomRadius") / 100; }
  function volleyOf(p, id) {
    const t = id ? treeOfSkill(p, id) : null;
    const v = (t && t.volley) || null;
    const skill = (v && v.skill) || "cinder_spark";
    const ms = (v && v.milestones) || (t && t.milestones) || [];
    const pts = (t && p && p.tree && p.tree.pts[t.id]) || 0;
    let extra = 0, next = null;
    if (id && id !== skill) return { n: 1, extra: 0, spread: 0, next: null, pts: pts, tree: t, skill: skill };
    for (const m of ms) {
      if (pts >= (m.pts || 0)) extra = Math.max(extra, m.projectiles || 0);
      else if (!next) next = m;
    }
    const deg = v && v.spreadDeg != null ? v.spreadDeg : 11;
    // v84v: a unique's extra coals (spark_coal) add on top of the milestone coals
    const gear = t ? Math.max(0, Math.floor(gearFx(p, "spark_coal", "projectiles"))) : 0;
    return { n: 1 + extra + gear, extra: extra + gear, treeExtra: extra, gear: gear, spread: deg * Math.PI / 180, next: next, pts: pts, tree: t, skill: skill };
  }
  function projectileCount(p, id) { return volleyOf(p, id).n; }
  function volleyLine(p, id) {
    const v = volleyOf(p, id);
    if (!v || !v.tree || id !== v.skill) return "";
    const noun = (n) => n === 1 ? "coal" : "coals";
    let s = "Fires " + v.n + " " + noun(v.n) + (v.gear ? (treeUiStr("gearCoals", { n: v.gear }) || " (" + v.gear + " from gear)") : "") + ".";
    if (v.next) {
      const more = (v.next.projectiles || 0) - (v.treeExtra != null ? v.treeExtra : v.extra);
      if (more > 0) s += " +" + more + " " + noun(more) + " at " + v.next.pts + " points in Ember.";
    }
    /* v91c: the same-foe rule with its real numbers (tree.volley.sameTargetPct: 2nd coal on one foe, 3rd, ...). One coal's hit is the "Hits for" range. */
    const tab = v.n > 1 && v.tree.volley && v.tree.volley.sameTargetPct;
    if (Array.isArray(tab) && tab.length) {
      const used = tab.slice(0, v.n - 1), rest = used.slice(1).every((x) => !(x > 0));
      const k = v.n === 2 ? "volleySameTwo" : rest ? "volleySame" : "volleySameAll";
      const t = treeUiStr(k, { a: Math.round(used[0] || 0), list: used.map((x) => Math.round(x || 0)).join("%, ") });
      if (t) s += " " + t;
    }
    return s;
  }
  function tagSparkPierce(e, def) {
    if (!def || def.id !== "cinder_spark" || !e || !e.projectiles || !e.projectiles.length) return;
    const r = (e.player && e.player.skills && e.player.skills.living_coal) || rankOf(e, "living_coal") || 0;
    if (r <= 0) return;
    const pr = ((skillDef("living_coal") || {}).params) || {};
    const n = Math.floor((pr.pierce || 0) + (pr.piercePerRank || 0) * r);
    if (n > 0) e.projectiles[e.projectiles.length - 1].pierce = n;
  }
  /* v92u: any projectile skill may pierce from its data (params.pierce = extra foes passed through) */
  function tagPierce(e, def, n0) {
    const n = Math.floor((def && def.params && def.params.pierce) || 0); if (!(n > 0) || !e || !e.projectiles) return;
    for (let i = n0; i < e.projectiles.length; i++) { const q = e.projectiles[i]; if (q && q.owner === "player") q.pierce = Math.max(q.pierce || 0, n); }
  }
  function tagVolleyHit(e, vol, volleyId) {
    const arr = e && e.projectiles; if (!arr || !arr.length) return;
    const last = arr[arr.length - 1], dmg = last.damage; if (!dmg) return;
    dmg.volleyId = volleyId;
    const v = (vol && vol.tree && vol.tree.volley) || (vol && vol.n ? vol : null);
    const tree = vol && vol.tree;
    const pct = (tree && tree.volley && tree.volley.sameTargetPct) || (v && v.sameTargetPct);
    if (pct != null) dmg.sameTargetPct = pct;
  }
  function wrapCast(e, def, rank, raw) {
    const p = e.player;
    if (!H || !active(p) || !def) return false;
    const t = treeOfSkill(p, def.id); if (!t) return false;
    const tm = treeMul(p, t, treeStatK(t, def.id)), mul = tm.mul * (root.ABGen && root.ABGen.castMul ? root.ABGen.castMul(e, def) : 1), area = tm.area, k = kitFor(p, t); // v89a: generator / spender per-cast scale
    const extra = k && k.castExtra ? k.castExtra(e, def, t) : null;
    const d2 = scaled(def, mul, area * (def.id === "cinder_bloom" ? bloomAreaMul(p) : 1), extra);
    withSkill(def.id, () => {
      withMul(mul, () => {
        const fn = (k && k.behaviors && k.behaviors[def.behavior]) || BEHAVIORS[def.behavior];
        const fire = () => { const n0 = (e.projectiles || []).length; if (fn) fn(e, d2, rank, mul, raw); else raw(e, d2, rank); tagSparkPierce(e, def); tagPierce(e, def, n0); };
        const vol = volleyOf(p, def.id);
        if (vol.n <= 1) fire();
        else {
          const facing = p.facing, range = (d2.params && d2.params.range) || 7.2;
          const primary = (e.world.monsters || []).find((m) => !m.dead && m.uid === p.targetId)
            || (function () { const ap = aimPoint(e, range, 0.7); return ap.target || null; })();
          const others = (e.world.monsters || []).filter((m) => !m.dead && m !== primary && Math.hypot(m.x - p.x, m.y - p.y) <= range + (m.radius || 0.3));
          others.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
          const volleyId = (api.volleySeq = (api.volleySeq || 0) + 1);
          let oi = 0;
          for (let i = 0; i < vol.n; i++) {
            const tgt = (i === 0 && primary) ? primary : (oi < others.length ? others[oi++] : null);
            p.facing = tgt ? Math.atan2(tgt.y - p.y, tgt.x - p.x) : facing + (i - (vol.n - 1) / 2) * vol.spread;
            fire();
            tagVolleyHit(e, vol, volleyId);
          }
          p.facing = facing;
        }
      });
      if (k && k.afterCast) withMul(mul, () => k.afterCast(e, def, d2, t, rank, mul));
      sigOnCast(e, def);
    });
    return true;
  }

  // ---- shared helpers for kits ---------------------------------------------
  function angTo(p, m) { let a = Math.atan2(m.y - p.y, m.x - p.x) - p.facing; while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
  // r399: 360-degree body-edge target picker (lockedFoe -> player.targetId -> best foe in range).
  function pickTarget(e, rng, opts) {
    if (!e || !e.player || !e.world) return null;
    const p = e.player, ms = e.world.monsters || [], r = rng || 7, prefSig = opts && opts.preferSig;
    const ok = (m) => !!(m && !m.dead && !m.friendly && (m.hp == null || m.hp > 0));
    const ed = (m) => Math.max(0, Math.hypot(m.x - p.x, m.y - p.y) - (m.radius || 0.3));
    const lk = root.ABTarget && root.ABTarget.lockedFoe ? root.ABTarget.lockedFoe(e) : null;
    if (ok(lk) && ed(lk) <= r) return lk;
    if (p.targetId != null) {
      const st = ms.find((m) => m && m.uid === p.targetId);
      if (ok(st) && ed(st) <= r) return st;
    }
    let best = null, bestSig = -1, bestD = 1e9;
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i]; if (!ok(m)) continue;
      const d = ed(m); if (d > r) continue;
      const sg = prefSig ? sigStacks(m, prefSig) : 0;
      if (sg > bestSig || (sg === bestSig && d < bestD)) { best = m; bestSig = sg; bestD = d; }
    }
    return best;
  }
  // Aim point: the nearest living foe in a narrow cone ahead within rng, else a point ahead.
  function aimPoint(e, rng, cone) {
    const p = e.player; let tx = p.x + Math.cos(p.facing) * rng * 0.7, ty = p.y + Math.sin(p.facing) * rng * 0.7, best = 1e9, hit = null;
    for (const m of e.world.monsters) {
      if (m.dead) continue;
      const dist = Math.hypot(m.x - p.x, m.y - p.y); if (dist > rng) continue;
      if (Math.abs(angTo(p, m)) < (cone || 0.6) && dist < best) { best = dist; tx = m.x; ty = m.y; hit = m; }
    }
    return { x: tx, y: ty, target: hit };
  }
  function near(e, x, y, r, skip) {
    const out = [];
    for (const m of e.world.monsters) if (!m.dead && m !== skip && Math.hypot(m.x - x, m.y - y) <= r + (m.radius || 0.3)) out.push(m);
    return out;
  }
  // One spell hit of element el ("fire","cold","light","poison","phys") on m.
  function hit(e, m, el, amt, tag, opts) {
    const a = Object.assign({ kind: "spell", source: "player", canMiss: false, canCrit: false, canLeech: true, skill: api.curSkill || null, tag }, opts || {});
    a[el] = amt;
    if (a.canCrit && !a._noOffElem && tag !== "colossus" && tag !== "echo" && root.abSpellOffElem) {
      const sd = a.skill ? skillDef(a.skill) : null;
      if (sd && !sd.usesWeapon) root.abSpellOffElem(e, sd, a, a._offScale == null ? 1 : a._offScale);
    }
    return H.apply(e, m, a);
  }
  function burst(e, x, y, r, el, amt, tag, color, opts) {
    let n = 0;
    for (const m of near(e, x, y, r)) { hit(e, m, el, amt, tag, opts); n++; }
    e.effects.push({ type: "ring", x, y, radius: r, t: 0.3, max: 0.3, color: color || "#fff6e0" });
    return n;
  }
  // v90o-diag (Scott t1381u design): a skill that spends signature stacks and carries params.shieldDownSec leaves the hero open afterward.
  // Shield Down lasts shieldDownSec seconds: -shieldDownArmorPctPerStack % armor per stack spent (all spends of one cast keep the largest) and,
  // with shieldDownNoBlock, no block. Spending 0 stacks does nothing. The effect itself is applied to the sheet in postSheet.
  function shieldDownPct(pr, n) { return Math.max(0, Math.min(100, (pr.shieldDownArmorPctPerStack || 0) * n)); }
  function applyShieldDown(e, pr, n) {
    const p = e.player; if (!p || !(n > 0) || !(pr.shieldDownSec > 0)) return;
    const cur = getBuff(p, "shield_down"), pct = Math.max(shieldDownPct(pr, n), cur ? cur.armorPct || 0 : 0);
    addBuff(p, { id: "shield_down", name: "Shield Down", remaining: pr.shieldDownSec, debuff: true, stacks: n, armorPct: pct, noBlock: !!pr.shieldDownNoBlock, mods: {} });
    api.shieldDowns = (api.shieldDowns || 0) + 1;
    e.toasts && e.toasts.push({ text: "Shield Down", t: 1.2, kind: "bad" });
    if (H && H.recalc) H.recalc();
  }
  function addBuff(p, b) { p.buffs = (p.buffs || []).filter((x) => x.id !== b.id); p.buffs.push(b); return b; }
  // "Still": a foe held in place (no moving, no swinging) for sec. Bosses are only slowed.
  function still(m, sec) {
    if (!m || m.dead) return false;
    m.slowT = Math.max(m.slowT || 0, sec);
    if (m.boss) return false;
    if (!(m._abStillT > 0)) { m._abStillX = m.x; m._abStillY = m.y; }
    m._abStillT = Math.max(m._abStillT || 0, sec);
    return true;
  }
  function isStill(m) { return !!(m && m._abStillT > 0); }
  function pool(q) { pools.push(Object.assign({ _rwAction: root.ABRework && ABRework.currentAction ? ABRework.currentAction() : null, skill: api.curSkill || null, _r389Cast: root.ABR389 && ABR389.currentCast ? ABR389.currentCast(q.skill || api.curSkill) : 0, tick: q.every || 0.5, every: 0.5, el: "fire", color: "#c8461e", spark: "#ff6a2a", kind: "fire", tag: "pool" }, q)); }

  // Shared tree behaviors any kit can use.
  const BEHAVIORS = {
    // N quick melee hits, then an optional burst (burstRadius + a burst element range).
    tree_flurry(e, d2, rank, mul) {
      const pr = d2.params, base = skillDef(d2.id), hitDef = Object.assign({}, d2, { behavior: "melee", params: { arc: pr.arc, range: pr.range, physMult: pr.physMult, fire: pr.fire } });
      const gap = pr.gap || 0.11;
      for (let i = 0; i < (pr.hits || 3); i++) pending.push({ t: i * gap, mul, fn: () => H.melee(e, hitDef, rank) });
      if (pr.burstRadius && pr.burstFire) {
        const area = pr.range / ((base && base.params && base.params.range) || pr.range || 1.5);
        const b = Object.assign({}, d2, { behavior: "nova", params: { radius: [(pr.burstRadius || 1.6) * area, 0], fire: pr.burstFire } });
        pending.push({ t: (pr.hits || 3) * gap + 0.05, mul, fn: () => H.nova(e, b, rank) });
      }
    }
  };

  // ---- v84n tree signatures --------------------------------------------------------------------------------------------
  // Each tree's level-1 active (its "signature" node) marks the foes it hits with the tree's mark (tree.sig in data:
  // id, name, pct = +% damage you deal to the foe per stack, max stacks, sec, plus optional slow / leech / mana / color).
  // Other skills build on it from data: params.sigApply (stacks added per hit), params.sigConsume (+% per stack on this hit,
  // then the mark is spent), and passives params.sigBoost {pct, stacks, sec, burst:{pct (of the foe's max life), radius, el}}.
  // A hit knows its skill from a.skill (projectiles and traps carry it) or from the cast in progress (api.curSkill).
  const DMG_KEYS = ["phys", "fire", "cold", "light", "poison", "holy", "magic"];
  function sigOf(t) { return (t && t.sig) || null; }
  function sigNodeOf(p, id) {
    for (const t of slotTrees(p)) for (const n of allNodes(t)) if (n.skill === id) return { t, n };
    return null;
  }
  function sigBoost(p, t) {
    const out = { pct: 0, stacks: 0, sec: 0, burst: null };
    const pts = p.tree.pts[t.id] || 0;
    const sRanks = (root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.sheet && root.ASHBOUND.state.sheet.ranks) || {};
    for (const n of allNodes(t)) {
      const r = (sRanks[n.skill] || 0) || (pts >= n.at ? ((p.skills && p.skills[n.skill]) || 0) : 0);
      if (r <= 0) continue;
      const d = skillDef(n.skill), b = d && d.params && d.params.sigBoost; if (!b) continue;
      out.pct += (b.pct || 0) + (b.pctPerRank || 0) * r; out.stacks += b.stacks || 0; out.sec += b.sec || 0;
      if (b.burst) out.burst = b.burst;
    }
    return out;
  }
  /* v91c: a mark's damage per stack. A sig with pctOther (the Brand: 9.5 for Brand-tree skills, 3.5 for every other tree's skills and skill-less hits) is a fixed pair from the data (no sigBoost added); other marks are pct + sigBoost. */
  function sigPer(p, t, g, a) {
    if (g.pctOther == null) return (g.pct || 0) + sigBoost(p, t).pct;
    const sid = (a && a.skill) || api.curSkill, st = sid ? treeOfSkill(p, sid) : null;
    return st && st.id === t.id ? (g.pct || 0) : g.pctOther;
  }
  function sigStacks(m, treeId) { const s = m && m._sigs && m._sigs[treeId]; return s && s.t > 0 ? s.n : 0; }
  function markFoe(e, m, t, add) {
    const g = sigOf(t); if (!g || !m || m.dead || m.friendly) return 0;
    const p = e.player, b = sigBoost(p, t), max = (g.max || 3) + b.stacks;
    m._sigs = m._sigs || {};
    const cur = m._sigs[t.id] && m._sigs[t.id].t > 0 ? m._sigs[t.id].n : 0;
    const n = Math.min(max, cur + (add || 1));
    m._sigs[t.id] = { n, t: (g.sec || 6) + b.sec, tree: t.id };
    const msw = g.slow && root.ABTreeElem && ABTreeElem.swapOfTree ? ABTreeElem.swapOfTree(p, t) : null;
    if (msw && msw.from === "cold") {
      if (msw.to === "poison" || msw.to === "phys") ABTreeElem.mark(e, m, msw.to, g.sec || 6);
      if (msw.to === "phys") ABTreeElem.applyStatus(e, m, msw, Math.min(1, g.sec || 1));
      else if (msw.to !== "poison") ABTreeElem.applyStatus(e, m, msw, Math.min(1, g.sec || 1));
    } else if (g.slow) m.slowT = Math.max(m.slowT || 0, Math.min(1, g.sec || 1));
    api.sigMarks = (api.sigMarks || 0) + 1;
    return n;
  }
  function sigPre(e, target, a) {
    const p = e.player; if (!active(p) || !a || a.source !== "player") return;
    // 1) bonus from every mark on the foe
    let pct = 0;
    if (target._sigs) for (const id of Object.keys(target._sigs)) {
      const s = target._sigs[id]; if (!(s.t > 0) || !(s.n > 0)) continue;
      const t = treeDef(id), g = sigOf(t); if (!g || (p.tree.slots || []).indexOf(id) < 0) continue;
      pct += sigPer(p, t, g, a) * s.n;
    }
    const markPct = pct;
    // 2) what this hit does to the mark
    const sid = a.skill || api.curSkill, hit = sid && sigNodeOf(p, sid);
    if (hit && isHeld(p, hit.t, hit.n, p.tree.pts[hit.t.id] || 0) && sigOf(hit.t)) {
      const d = skillDef(sid), pr = (d && d.params) || {};
      const apply = hit.n.signature ? (pr.sigApply || 1) : (pr.sigApply || 0);
      if (pr.sigConsume) { const n = sigStacks(target, hit.t.id); if (n > 0) { pct += ((coreOn() && T_().coreSigConsume && T_().coreSigConsume[sid]) || pr.sigConsume) * n; target._sigs[hit.t.id].t = 0; target._sigs[hit.t.id].n = 0; api.sigConsumed = (api.sigConsumed || 0) + n; if (pr.shieldDownSec > 0) applyShieldDown(e, pr, n); } }
      else if (pr.sigDetonate) { const n = sigStacks(target, hit.t.id); if (n > 0) { pct += pr.sigDetonate * n; api.sigDetonated = (api.sigDetonated || 0) + n; } }
      else if (apply > 0) markFoe(e, target, hit.t, apply);
    }
    if (pct > 0 && coreOn()) { bucket(a, "pool", 1 + markPct / 100); bucket(a, "pay", 1 + (pct - markPct) / 100); a.sigPct = pct; } /* v90r core: marks held = pool, spent = payoff */
    else if (pct > 0) { const k = 1 + pct / 100; for (const f of DMG_KEYS) if (typeof a[f] === "number") a[f] *= k; a.sigPct = pct; }
  }
  function sigHit(ev, e) {
    const p = e.player, m = ev.target; if (!m || !m._sigs || !(ev.amount > 0)) return;
    for (const id of Object.keys(m._sigs)) {
      const s = m._sigs[id]; if (!(s.t > 0)) continue; const g = sigOf(treeDef(id)); if (!g) continue;
      if (g.leech && e.sheet) { const h = ev.amount * g.leech / 100 * s.n; p.hp = Math.min(e.sheet.life, (p.hp || 0) + h * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)); }
      if (g.mana && e.sheet) p.mana = Math.min(e.sheet.mana, (p.mana || 0) + (root.ABGen && root.ABGen.give ? root.ABGen.give(e, g.mana * s.n, "sigil") : g.mana * s.n));
    }
  }
  function sigKilled(ev, e) {
    const m = ev.target, p = e.player; if (!m || !m._sigs) return;
    for (const id of Object.keys(m._sigs)) {
      const s = m._sigs[id]; if (!(s.t > 0)) continue; const t = treeDef(id); if (!sigOf(t)) continue;
      const b = sigBoost(p, t).burst; if (!b) continue;
      const amt = (m.maxHp || m.hp || 50) * (b.pct || 15) / 100 * Math.min(1, 0.5 + 0.25 * s.n);
      const bsw = root.ABTreeElem && ABTreeElem.swapOfTree ? ABTreeElem.swapOfTree(p, t) : null;
      const bel = bsw && bsw.from === (b.el || "fire") ? bsw.to : (b.el || "fire");
      let bamt = amt;
      if (bel !== (b.el || "fire")) {
        const fm = 1 + Math.max(0, (e.sheet && e.sheet.fireMult) || 0);
        if ((b.el || "fire") === "fire") bamt /= fm;
        if (bel === "fire") bamt *= fm;
      }
      if (root.ABR423Q && ABR423Q.enabled()) root.ABR423Q.burst(e, m.x, m.y, b.radius || 1.8, bel, bamt, "sigburst", (sigOf(t).color || "#ffb067"), { skill: null, canLeech: false }); /* r423: queued, runs within the frame budget */
      else {
        burst(e, m.x, m.y, b.radius || 1.8, bel, bamt, "sigburst", (sigOf(t).color || "#ffb067"), { skill: null, canLeech: false });
        api.sigBursts = (api.sigBursts || 0) + 1;
      }
    }
    m._sigs = null;
  }
  function sigTick(e, dt) {
    for (const m of (e.world && e.world.monsters) || []) {
      if (!m._sigs) continue;
      for (const id of Object.keys(m._sigs)) { const s = m._sigs[id]; s.t -= dt; if (s.t <= 0) delete m._sigs[id]; else {
          const g = sigOf(treeDef(id));
          const sw = g && g.slow && root.ABTreeElem && ABTreeElem.swapOfTree ? ABTreeElem.swapOfTree(e.player, treeDef(id)) : null;
          if (sw && sw.from === "cold") {
            if (sw.to === "fire" || sw.to === "light") ABTreeElem.mark(e, m, sw.to, 0.2);
          } else if (g && g.slow) m.slowT = Math.max(m.slowT || 0, 0.2);
        } }
      if (!Object.keys(m._sigs).length) m._sigs = null;
    }
  }
  // Signature A1s that don't hit (a summon, a circle) mark the foe they aim at when cast (params.sigOnCast = radius).
  function sigOnCast(e, def) {
    const p = e.player, r = def && def.params && def.params.sigOnCast; if (!r) return;
    const hit = sigNodeOf(p, def.id); if (!hit || !sigOf(hit.t)) return;
    const ap = aimPoint(e, def.params.sigRange || 7, 0.9);
    for (const m of near(e, ap.x, ap.y, r)) markFoe(e, m, hit.t, def.params.sigApply || 1);
  }

  // ---- damage hooks (called from the game's damage function) ----------------
  function preDamage(e, target, a) {
    const p = e.player;
    if (!active(p) || !a || a.source !== "player" || target === p || target.friendly) return;
    if (a.volleyId && target) {
      const map = api._volleyHits || (api._volleyHits = {});
      const hits = map[a.volleyId] || (map[a.volleyId] = {});
      const n = hits[target.uid] || 0;
      hits[target.uid] = n + 1;
      if (n > 0) {
        const tab = a.sameTargetPct;
        const pct = Array.isArray(tab) ? tab[Math.min(n - 1, tab.length - 1)] : (typeof tab === "number" ? tab : 15);
        const kmul = (pct || 0) / 100;
        for (const f of DMG_KEYS) if (typeof a[f] === "number") a[f] *= kmul;
      }
    }
    sigPre(e, target, a);
    for (const k of kitsOf(p)) if (k.preDamage) k.preDamage(e, target, a);
  }
  function onHit(ev) { const e = ev.state; if (!e || !active(e.player) || ev.source !== "player") return; if (ev.minion && !ev._forceMinionProc) { const rate = (root.ASHBOUND_DATA && ASHBOUND_DATA.tune && ASHBOUND_DATA.tune.minionOnHitProcRate != null) ? +ASHBOUND_DATA.tune.minionOnHitProcRate : 0.07; if (Math.random() >= rate) return; } sigHit(ev, e); for (const k of kitsOf(e.player)) if (k.onHit) k.onHit(ev, e); }
  function onHurt(ev) { const e = ev.state; if (!e || !active(e.player)) return; for (const k of kitsOf(e.player)) if (k.onHurt) k.onHurt(ev, e); }
  function onKilled(ev) { const e = ev.state, t = ev.target; if (!e || !t || !active(e.player) || t.friendly) return; for (const k of kitsOf(e.player)) if (k.onKilled) k.onKilled(ev, e); sigKilled(ev, e); }

  // ---- tick ---------------------------------------------------------------
  function tick(e, dt, freeze) {
    if (coreOn()) coreWrap();
    if (root.ABPoison && e && e.world && !freeze) ABPoison.tick(e, dt); /* TTPC-295 unified poison stacks age for every class */
    if (root.ABTreeElem && ABTreeElem.statusTick && e && e.world && !freeze) ABTreeElem.statusTick(e, dt);
    const p = e.player; if (!p) return;
    if (p.progress && p.progress.treeNotice === "pending" && e.mode === "play") {
      p.progress.treeNotice = "shown"; strCls = p.classId;
      e.toasts.push({ text: str("notice"), t: 6, kind: "good" });
      e.pendingSave = true;
    }
    if (e.ui && e.ui.panel !== "skills" && e.ui.treeUndo && e.ui.treeUndo.length) e.ui.treeUndo = []; if (e.ui && e.ui.panel !== "skills" && e.ui.treeDetail) e.ui.treeDetail = null;
    if (!active(p) || !H) return;
    // r395: leveling, Paragon or bonus points can switch dormant gear skills on without re-equipping.
    if (e.sheet && e.sheet.gearSkillPoints != null && e.sheet.gearSkillPoints !== totalPoints(p) && spentPoints(p) <= totalPoints(p)) {
      H.recalc(); if (e.ui) e.ui.rev = (e.ui.rev || 0) + 1;
    }
    // Level can only drop through staging Test Tools; if more points are spent than the hero has, refund the tree.
    if (spentPoints(p) > totalPoints(p)) { resetFree(p); H.recalc(); e.toasts.push({ text: "Tree points refunded (level went down).", t: 2.5, kind: "good" }); }
    clock += dt;
    // New zone (or a reload): drop pools, queued hits and kit bookkeeping from the old world.
    if (e.world !== lastWorld) { lastWorld = e.world; clearWorld(); }
    for (const k of kitsOf(p)) if (k.tick) k.tick(e, dt, freeze);
    // Recalc when one of our buffs ends on its own.
    const key = (p.buffs || []).filter((b) => isTreeBuff(b.id)).map((b) => b.id).sort().join(",");
    if (key !== lastBuffKey) { const had = lastBuffKey; lastBuffKey = key; if (had && had.length > key.length) H.recalc(); }
    // Held ("still") foes stay put and cannot swing.
    for (const m of (e.world && e.world.monsters) || []) {
      if (!(m._abStillT > 0)) continue;
      m._abStillT -= dt;
      if (m.dead) { m._abStillT = 0; continue; }
      m.x = m._abStillX; m.y = m._abStillY; m.attackCd = Math.max(m.attackCd || 0, 0.3);
    }
    if (freeze) return;
    sigTick(e, dt);
    for (let i = pending.length - 1; i >= 0; i--) {
      const q = pending[i]; q.t -= dt;
      if (q.t <= 0) { pending.splice(i, 1); try { withSkill(q.skill, () => withMul(q.mul || 1, () => { const run = () => root.ABRework && ABRework.runAction ? ABRework.runAction(e, q._rwAction || null, q.fn, null) : q.fn(); return root.ABR389 && ABR389.within ? ABR389.within(q._r389Cast, run) : run(); })); } catch (err) { console.warn("ABTree pending", err); } }
    }
    for (let i = pools.length - 1; i >= 0; i--) {
      const q = pools[i]; q.t -= dt; q.tick -= dt;
      if (q.tick <= 0) {
        q.tick += q.every;
        const rwPoolTick = () => { for (const m of e.world.monsters) {
          if (m.dead || Math.hypot(m.x - q.x, m.y - q.y) > q.r + (m.radius || 0.3)) continue;
          hit(e, m, q.el, q.dmg, q.tag, q.skill ? { skill: q.skill, canLeech: false, _r389Cast: q._r389Cast || 0 } : { canLeech: false });
          const psw = q.slow && q.el === "cold" && q.skill && root.ABTreeElem && ABTreeElem.swapSkill ? ABTreeElem.swapSkill(e.player, q.skill) : null;
          if (psw && psw.from === "cold") {
            /* The pool hit above applies the new element's normal status. */
            if (psw.to === "fire" || psw.to === "light" || psw.to === "cold") ABTreeElem.mark(e, m, psw.to, q.slow);
            else if (psw.to === "phys") ABTreeElem.applyStatus(e, m, psw, q.slow);
          } else if (q.slow) m.slowT = Math.max(m.slowT || 0, q.slow);
          api.poolTicks = (api.poolTicks || 0) + 1;
        } };
        if (root.ABRework && ABRework.runAction) ABRework.runAction(e, null, rwPoolTick, { id: q.skill }, q._rwAction); else rwPoolTick();
        e.effects.push({ type: "ring", x: q.x, y: q.y, radius: q.r, t: q.every * 0.9, max: q.every * 0.9, color: q.color });
        if (Math.random() < 0.7) H.particles(e, q.x + (Math.random() - 0.5) * q.r, q.y + (Math.random() - 0.5) * q.r, q.spark, 3, q.kind);
      }
      if (q.t <= 0) pools.splice(i, 1);
    }
  }
  function clearWorld() { pools.length = 0; pending.length = 0; for (const c of Object.keys(kits)) if (kits[c].clear) kits[c].clear(); }

  // ---- save migration -------------------------------------------------------
  // Old saves (no p.tree) for a tree class: every point back for free; level, paragon, gear, stash and story stay.
  function migratePlayer(p) {
    if (!p || p.tree || !supports(p.classId)) return false;
    p.tree = fresh(p.classId);
    p.skills = {};
    p.bar = [null, null, null, null];
    p.buffs = [];
    p.cooldowns = {};
    p.progress = p.progress || {};
    p.progress.treeNotice = "pending";
    derive(p);
    return true;
  }
  /* r443: detect a pre-swap Hymn save by its saved skill ranks (written by the old derive): The Slow Ring learned while The Swell was not.
     Runs before ranks are re-derived. Idempotent: the flag is saved with the tree. */
  function hymnFollowSkill(p) {
    if (!p || !p.tree || !p.tree.pts || p.classId !== "bell_chanter" || p.tree.hymnOrder === 443) return;
    const pts = p.tree.pts.hymn || 0, sk = p.skills || {};
    if (pts >= 1 && pts < 5 && (sk.hush || 0) > 0 && !((sk.swell || 0) > 0)) p.tree.hymnKeepHush = true;
    p.tree.hymnOrder = 443;
  }
  function migrateSave(dto) { if (dto && dto.player) { try { hymnFollowSkill(dto.player); } catch (x) {} } if (dto && dto.player && !migratePlayer(dto.player)) normalizePicks(dto.player); return dto; }

  // ---- actions ------------------------------------------------------------
  function treeDetailCfg() { return (treeUi().treeDetail) || ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.skillTreeUi) || {}).treeDetail || {}; }
  function treeDetailOn() { const c = treeDetailCfg(), tip = root.ABSkillTip; return c.enabled !== false && !!(tip && tip.enabled && tip.enabled() && tip.tdEnabled()); }
  // v90e: tree detail window state = e.ui.treeDetail { on, skill }. Closes when another skill is selected.
  function treeWinAct(name, t, e) {
    const p = e.player;
    if (name === "tree-detail") {
      const tr = (t && t.tree) || e.ui.treeTab; if (!treeDef(tr)) return { touch: false };
      const open = e.ui.treeDetail && e.ui.treeDetail.on && e.ui.treeTab === tr;
      if (open) { e.ui.treeDetail = null; return { save: false }; }
      e.ui.treeTab = tr; const cur = treeOfSkill(p, e.ui.skillId);
      if (!cur || cur.id !== tr) e.ui.skillId = treeDef(tr).nodes[0].skill;
      e.ui.treeDetail = { on: true, skill: e.ui.skillId }; return { save: false };
    }
    if (name === "tree-detail-close") { e.ui.treeDetail = null; return { save: false }; }
    if (name === "tree-detail-pick") { const id = t && t.skill; if (id && treeOfSkill(p, id)) { e.ui.skillId = id; e.ui.treeTab = treeOfSkill(p, id).id; } e.ui.treeDetail = null; return { save: false }; }
    return null;
  }
  function act(name, t, e) {
    const p = e.player; if (!active(p)) return { touch: false };
    if (name === "tree-detail" || name === "tree-detail-close" || name === "tree-detail-pick") { if (pvState(e)) return { save: false }; return treeWinAct(name, t, e); }
    const r = act0(name, t, e);
    const td = e.ui.treeDetail; if (td && td.on && (name === "tree-spend" || name === "tree-undo" || name === "tree-tab")) td.skill = e.ui.skillId;
    return r;
  }
  function act0(name, t, e) {
    const p = e.player; if (!active(p)) return { touch: false };
    if (pvState(e) || name === "tree-preview-close") { // v87b: preview is read-only
      if (name === "tree-preview-close") { previewClose(e); return { save: false }; }
      const V = pvView(e), tr = t && t.tree;
      if (name === "tree-tab" && tr && V.player.tree.slots.indexOf(tr) >= 0) { e.ui.treeTab = tr; e.ui.skillId = treeDef(tr).nodes[0].skill; return { save: false }; }
      return { toast: pvStr("treePreviewNote", null, "Read-only preview."), kind: "bad", save: false };
    }
    strCls = p.classId;
    const tree = (t && t.tree) || e.ui.treeTab;
    if (name === "tree-tab") { if (treeDef(tree)) e.ui.treeTab = tree; const n = treeDef(tree).nodes[0]; if (!treeOfSkill(p, e.ui.skillId) || treeOfSkill(p, e.ui.skillId).id !== tree) e.ui.skillId = n.skill; return { save: false }; }
    if (name === "tree-spend") {
      const r = spend(p, tree);
      if (!r.ok) return { toast: r.reason, kind: "bad", save: false };
      e.ui.treeTab = tree;
      e.ui.treeUndo = e.ui.treeUndo || []; e.ui.treeUndo.push(tree);
      if (p.progress && p.progress.seen) { p.progress.seen.skilled = true; p.progress.seen.steps = p.progress.seen.steps || {}; p.progress.seen.steps.point = true; if (r.unlocked) p.progress.seen.steps.skill = true; }
      if (r.unlocked) e.ui.skillId = r.unlocked;
      else if (!treeOfSkill(p, e.ui.skillId) || treeOfSkill(p, e.ui.skillId).id !== tree) e.ui.skillId = treeDef(tree).nodes[0].skill;
      H && H.recalc();
      e.sfx && e.sfx.push("ui");
      if (r.unlocked) { const d = skillDef(r.unlocked); const nm = d ? d.name : r.unlocked; return { toast: str("unlockedToast", { name: nm, skill: nm }), kind: "good" }; }
      return {};
    }
    if (name === "tree-undo") {
      const st = e.ui.treeUndo || []; const last = st.pop();
      if (!last || !unspend(p, last)) return { toast: "Nothing to undo.", kind: "bad", save: false };
      e.ui.treeTab = last; H && H.recalc(); return {};
    }
    return { touch: false };
  }

  // ---- UI -------------------------------------------------------------------

  /* v90w (Scott t1468u): the band multiplier the tree's skills really use now (a Warden tank's side trees borrow the band from all points spent) */
  function curPlayer() { const A = root.ASHBOUND; return A && A.state && A.state.player; }
  function bandNow(p, t, pts) { return bandMul(p ? tankSideBandPts(p, t, pts) : pts); }
  function bandBorrowed(p, t, pts) { return !!p && tankSideBandPts(p, t, pts) > pts && bandNow(p, t, pts) > bandMul(pts); }
  function bandLineVars(t, pts, bd, band) {
    const per = bandMorePer(), p = curPlayer();
    const capPts = (bd.to || 50) - ((bd.from || 41) - 1);
    const capMul = bandSeparate() ? (1 + capPts * per / 100) : 1;
    const nowMul = bandSeparate() ? bandNow(p, t, pts) : 1;
    return { per, mul: fmtMul(capMul), now: fmtMul(nowMul), pct: bandSeparate() ? 0 : band * per, tree: t.name, spent: p ? Math.min(treeMax(), spentPoints(p)) : pts };
  }
  function bonusLine(t, pts) {
    const parts = [], dmg = damagePct(t, pts), sb = statBonus(t, pts), ar = areaPct(t, pts);
    parts.push("+" + dmg + "% " + esc((t.between && t.between.label) || t.name) + " damage");
    { const p = curPlayer(), own = p && p.tree && p.tree.pts ? (p.tree.pts[t.id] || 0) : -1, bm = own === pts ? bandNow(p, t, pts) : bandMul(pts); if (bm > 1) parts.push("×" + fmtMul(bm) + " from 41–50" + (own === pts && bandBorrowed(p, t, pts) ? " " + str("bandTankNote", { spent: Math.min(treeMax(), spentPoints(p)) }) : "")); }
    const sp = scalePct(t);
    if (t && t.scaling && t.scaling.stat && sp) {
      const lab = t.scaling.label || STAT_NAMES[t.scaling.stat] || t.scaling.stat;
      parts.push("+" + (Math.round(sp * 10) / 10) + "% from " + esc(lab));
    }
    for (const k of Object.keys(sb)) parts.push(statText(k, sb[k]));
    parts.push("+" + ar + "% area");
    const vol = t && t.volley, ms = (vol && vol.milestones) || (t && t.milestones);
    if (ms && ms.length) {
      let extra = 0, next = null;
      for (const m of ms) { if (pts >= (m.pts || 0)) extra = Math.max(extra, m.projectiles || 0); else if (!next) next = m; }
      const n = 1 + extra;
      if (n > 1) parts.push(n + " coals");
      else if (next) parts.push("+1 coal at " + next.pts);
    }
    return parts.join(" \u00b7 ");
  }
  function nextNode(t, pts) { return t.nodes.find((n) => n.at > pts) || null; }
  const STAT_NAMES = { str: "Str", dex: "Dex", vit: "Vit", ene: "Energy", mana: "Focus", ar: "attack", defense: "armor", life: "life",
    manaRegen: "Focus/s", crit: "% crit", minionLife: "% servant life", ias: "% attack speed", fcr: "% cast speed", frw: "% move speed" };
  function statText(k, v) {
    const n = Math.round(v * 10) / 10, nm = STAT_NAMES[k] || k;
    return "+" + n + (nm.charAt(0) === "%" ? nm : " " + nm);
  }
  function treeUi() {
    const file = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.skillTreeUi) || {};
    const panel = ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}).skillTreePanel || {};
    return Object.assign({ enabled: true, direction: "down", layout: "forest", pack: "zigzag2", cols: 2, colsNarrow: 2, narrowMax: 520, tile: 56, tileDesktop: 64, tileShort: 56, nodeMinH: 56, tapMin: 44, gapX: 10, gapY: 8, nameSize: 9, lineWidth: 3, boardPad: 4, assignMin: 44, pointsSize: 28, text: {} }, file, panel, { enabled: file.enabled !== false && panel.enabled !== false });
  }
  function treeUiStr(key, fill) {
    const T = (treeUi().text || {});
    let s = T[key] || "";
    if (fill) Object.keys(fill).forEach((k) => { s = s.replace("{" + k + "}", String(fill[k])); });
    return s;
  }
  function skillIco(d) {
    const fn = (typeof ABSkillIco === "function" && ABSkillIco)
      || (root && root.ABSkillIco)
      || (typeof window !== "undefined" && window.ABSkillIco)
      || null;
    if (typeof fn === "function") {
      try { const html = fn(d); if (html) return html; } catch (err) { console.warn("skillIco", err); }
    }
    const ch = ((d && (d.name || d.id)) || "?").toString().charAt(0);
    return `<span class="tt-glyph" aria-hidden="true">${esc(ch)}</span>`;
  }
  // v84n: snake packing (data/skilltree-ui.json pack "snake3"): row 1 left to right, row 2 right to left, ... so the
  // path never crosses itself and each step is a neighbour.
  // Positions go out as CSS variables for the wide (cols) and narrow (colsNarrow, portrait) grids; the CSS picks one.
  function snakePos(i, U) {
    if ((U.pack || "") !== "snake3") return "";
    const one = (c) => { const r = Math.floor(i / c), k = i % c; return [r + 1, r % 2 ? c - k : k + 1]; };
    const w = one(U.cols || 3), n = one(U.colsNarrow || 2);
    return `--sr:${w[0]};--sc:${w[1]};--snr:${n[0]};--snc:${n[1]}`;
  }
  // v92t (Scott pt1685u): every tree tile says whether its skill is Active or Passive, from the skill's own type in the data
  // (ultimates use the tile's kind). Look and letters live in data/skilltree-ui.json kindBadge.
  function kindOf(n, d) { return n.ultimate ? ultKind(n) : ((d && d.type) || ""); }
  function kindBadge(n, d) {
    const K = treeUi().kindBadge || {}; if (K.enabled === false) return "";
    const kind = kindOf(n, d), kb = K[kind]; if (!kb) return "";
    return '<span class="tt-kind tt-kind-' + esc(kind) + '" aria-hidden="true" title="' + esc(kb.title || kind) + '" style="--kb:' + esc(kb.color || "#e8c890") + ';--kbg:' + esc(kb.bg || "rgba(10,7,5,.9)") + '">' + esc(kb.label || kind.charAt(0).toUpperCase()) + '</span>';
  }
  function nodeHtml(e, t, n, pts, nx, tab, pos) {
    const d = skillDef(n.skill) || { name: n.skill, type: "", id: n.skill };
    const gearRank = (e.sheet && e.sheet.ranks && e.sheet.ranks[n.skill]) || 0;
    const keptHush = n.skill === "hush" && !!(e.player.tree && e.player.tree.hymnKeepHush) && ((e.player.skills && e.player.skills.hush) || 0) > 0;
    const unlocked = pts >= n.at || keptHush || (gearRank > 0 && !gearBlocked(e.player, n.skill)), isNext = nx && nx.at === n.at;
    const rank = unlocked ? gearRank : 0, base = pts >= n.at ? nodeRank(n, pts) : keptHush ? ((e.player.skills && e.player.skills.hush) || 0) : 0;
    const shown = unlocked ? (rank || base) : 0;
    const st = unlocked ? "unlocked" : isNext ? "next" : "locked";
    const ico = skillIco(d);
    const rankMark = unlocked ? `<span class="tt-rank" title="Rank ${shown}">${shown}</span>` : "";
    const ult = n.ultimate ? `<em class="tt-ult">ULT</em>` : "";
    const sigMark = n.signature && t.sig ? `<em class="tt-sig" title="${esc(t.sig.name)}" style="--sig:${esc(t.sig.color || "#ffb067")}"></em>` : "";
    const eqOk = e.ui.equipSlot != null && unlocked && d.type === "active" && !n.ultimate;
    return `<button type="button" class="tt-node tt-tile st-${st} ${n.ultimate ? "is-ult" : ""} ${n.signature ? "is-sig" : ""} ${eqOk ? "is-equippable" : ""} ${e.ui.skillId === n.skill ? "is-sel" : ""}" data-act="select-skill" ${pos ? `style="${pos}"` : ""} data-skill="${n.skill}" data-at="${n.at}" data-tree="${t.id}" data-kind="${n.ultimate ? "ult-" + ultKind(n) : d.type}" aria-label="${esc(d.name)}${unlocked ? " rank " + shown : " locked until " + n.at}">
      <span class="tt-plate">${ico}${rankMark}${ult}${sigMark}${kindBadge(n, d)}<span class="tt-at">${n.at}</span></span>
      <span class="tt-nm">${esc(d.name)}</span>
    </button>`;
  }
  /* v92u: the tree's class passive is a banner under the tree header (not a tile): icon, CLASS PASSIVE tag, name, rank.
     Tap selects it, so the detail pane shows its live numbers. Owned from the first point. */
  function cpHtml(e, t, pts) {
    const c = cpNode(t); if (!c) return "";
    const d = skillDef(c.skill) || { name: c.skill, id: c.skill }, gearR = (e.sheet && e.sheet.ranks && e.sheet.ranks[c.skill]) || 0, on = pts >= 1 || gearR > 0, r = on ? Math.max(pts >= 1 ? cpRank(pts) : 0, gearR) : 0;
    const lab = treeUiStr("classPassive") || "Class passive";
    const st = on ? (treeUiStr("classPassiveRank", { rank: r }) || ("Rank " + r)) : (treeUiStr("classPassiveOff") || "1st point");
    return `<button type="button" class="tt-cp ${on ? "is-on" : "is-off"} ${e.ui.skillId === c.skill ? "is-sel" : ""}" data-act="select-skill" data-skill="${esc(c.skill)}" data-tree="${esc(t.id)}" data-kind="class-passive" aria-label="${esc(lab + ": " + d.name + ", " + st)}"><span class="tt-cp-ico">${skillIco(d)}${kindBadge(c, d)}</span><span class="tt-cp-txt"><em class="tt-cp-tag">${esc(lab)}</em><b class="tt-cp-nm">${esc(d.name)}</b></span><span class="tt-cp-rk">${esc(on ? String(r) : st)}</span></button>`;
  }
  if (typeof document !== "undefined" && document.head && !document.getElementById("tt-cp-css")) { const st = document.createElement("style"); st.id = "tt-cp-css";
    st.textContent = ".tt-cp{display:flex;align-items:center;gap:5px;width:100%;box-sizing:border-box;min-height:30px;margin:2px 0 3px;padding:2px 6px 2px 3px;border-radius:8px;border:1px solid rgba(255,190,110,.55);background:linear-gradient(90deg,rgba(120,52,14,.85),rgba(48,24,12,.85));color:#ffe2bf;font:inherit;text-align:left;cursor:pointer}.tt-cp.is-off{opacity:.55;border-style:dashed;filter:grayscale(.6)}.tt-cp.is-sel{box-shadow:0 0 0 2px #ffd28a inset}.tt-cp-ico{position:relative;overflow:visible!important;flex:0 0 24px;width:24px;height:24px;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:5px}.tt-cp-ico>*{max-width:24px;max-height:24px}.tt-cp-txt{display:flex;flex-direction:column;min-width:0;flex:1 1 auto;line-height:1.05}.tt-cp-tag{font-style:normal;font-size:8px;letter-spacing:.06em;text-transform:uppercase;color:#ffb067}.tt-cp-nm{font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tt-cp .tt-cp-ico .tt-kind{position:absolute;left:-3px;bottom:-3px;z-index:3;min-width:12px;height:12px;padding:0 1px;display:grid;place-items:center;font:700 8px/10px var(--sans);color:var(--kb);background:var(--kbg);border:1px solid var(--kb);border-radius:50%;box-shadow:0 1px 2px rgba(0,0,0,.7);pointer-events:none}.tt-cp-rk{flex:0 0 auto;min-width:18px;padding:1px 4px;border-radius:9px;background:#2a1408;border:1px solid #ffb067;font-size:10px;font-weight:700;text-align:center}";
    document.head.appendChild(st); }
  function elbowPath(a, b, br) {
    const acx = a.left + a.width / 2 - br.left, acy = a.top + a.height / 2 - br.top;
    const bcx = b.left + b.width / 2 - br.left, bcy = b.top + b.height / 2 - br.top;
    const sameRow = Math.abs(a.top - b.top) < Math.max(a.height, b.height) * 0.45;
    if (sameRow) {
      const toRight = bcx >= acx;
      const x1 = (toRight ? a.right : a.left) - br.left;
      const x2 = (toRight ? b.left : b.right) - br.left;
      const y = (acy + bcy) / 2;
      return "M" + x1.toFixed(1) + "," + y.toFixed(1) + " L" + x2.toFixed(1) + "," + y.toFixed(1);
    }
    const x1 = acx, y1 = a.bottom - br.top, x2 = bcx, y2 = b.top - br.top;
    const mx = (x1 + x2) / 2;
    return "M" + x1.toFixed(1) + "," + y1.toFixed(1) + " L" + mx.toFixed(1) + "," + y1.toFixed(1) + " L" + mx.toFixed(1) + "," + y2.toFixed(1) + " L" + x2.toFixed(1) + "," + y2.toFixed(1);
  }
  function paintBoard(board, U) {
    const spine = board.querySelector(".tt-spine") || board;
    const svg = board.querySelector("svg.tt-lines");
    const nodes = [...board.querySelectorAll(".tt-node")].sort((a, b) => (+a.dataset.at) - (+b.dataset.at));
    if (!svg || nodes.length < 2) return;
    const br = spine.getBoundingClientRect();
    const w = Math.max(1, spine.offsetWidth || br.width);
    const h = Math.max(1, spine.offsetHeight || br.height);
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.setAttribute("width", w);
    svg.setAttribute("height", h);
    let paths = "";
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i].getBoundingClientRect(), b = nodes[i + 1].getBoundingClientRect();
      const live = nodes[i].classList.contains("st-unlocked");
      paths += '<path class="tt-line ' + (live ? "is-on" : "is-off") + '" d="' + elbowPath(a, b, br) + '" />';
    }
    svg.innerHTML = paths;
    svg.style.strokeWidth = String(U.lineWidth || 3);
  }
  function syncTipFade(rootEl) {
    const tip = (rootEl || document).querySelector("#detail .detail-scroll");
    if (!tip) return;
    const over = tip.scrollHeight > tip.clientHeight + 2;
    const atEnd = tip.scrollTop + tip.clientHeight >= tip.scrollHeight - 2;
    tip.classList.toggle("is-overflow", over);
    tip.classList.toggle("is-at-end", atEnd);
    const wrap = tip.parentElement;
    if (wrap && wrap.classList.contains("tt-tip-wrap")) {
      wrap.classList.toggle("is-overflow", over);
      wrap.classList.toggle("is-at-end", atEnd);
    }
    if (!tip.dataset.fadeBound) {
      tip.dataset.fadeBound = "1";
      tip.addEventListener("scroll", function () { syncTipFade(rootEl); }, { passive: true });
    }
  }
  function layoutBoard(rootEl) {
    const rootNode = rootEl || document;
    const U = treeUi();
    const boards = [...rootNode.querySelectorAll(".tt-board")];
    if (!boards.length) {
      const one = rootNode.querySelector && rootNode.querySelector(".tt-board");
      if (one) boards.push(one);
    }
    boards.forEach((b) => paintBoard(b, U));
    syncTipFade(rootNode);
    if (root.ABSkillTip && root.ABSkillTip.after) root.ABSkillTip.after(rootNode); // v90e: fit pass for the skill pane / stat help
  }

  // v84n: the tree header is the main +1 control. Tap adds a point (when the tree can take one), hold repeats (see bindHold).
  /* ---- v87b: read-only book preview (state.ui.treePreview = {book, name, uid, slots, ret}) -------------------- */
  function pvStr(k, fill, dflt) { const S = (((root.ASHBOUND_DATA || {}).books || {}).strings) || {}; let s = S[k] || dflt || ""; Object.keys(fill || {}).forEach((q) => { s = s.split("{" + q + "}").join(String(fill[q])); }); return s; }
  function pvState(e) { const v = e && e.ui && e.ui.treePreview; return v && e.ui.panel === "skills" && Array.isArray(v.slots) && v.slots.length ? v : null; }
  function pvView(e) {
    const v = pvState(e); if (!v) return null; const p = e.player;
    const pv = Object.assign({}, p, { tree: Object.assign({}, p.tree, { slots: v.slots.slice(), pts: {}, books: {} }), skills: {}, bar: [null, null, null, null], __preview: true });
    v.slots.forEach((id) => { pv.tree.pts[id] = 0; });
    return { player: pv, sheet: Object.assign({}, e.sheet || {}, { ranks: {} }), ui: e.ui, toasts: e.toasts, sfx: null, __pv: v };
  }
  function previewOpen(e, v) {
    if (!e || !e.ui || !v || !Array.isArray(v.slots) || !v.slots.length) return false;
    v.ret = { panel: e.ui.panel, tab: e.ui.tab, selected: e.ui.selected, skillId: e.ui.skillId, treeTab: e.ui.treeTab, equipSlot: e.ui.equipSlot };
    e.ui.treePreview = v; e.ui.panel = "skills"; e.ui.equipSlot = null; e.ui.treeTab = v.slots[0];
    const t0 = treeDef(v.slots[0]); e.ui.skillId = v.focus || (t0 && t0.nodes[0].skill); e.ui.rev = (e.ui.rev || 0) + 1; return true;
  }
  function previewClose(e) {
    const v = e && e.ui && e.ui.treePreview; if (!v) return false; const r = v.ret || {};
    e.ui.treePreview = null; e.ui.panel = r.panel || "gear"; e.ui.tab = r.tab || "pack"; e.ui.selected = r.selected || null;
    e.ui.skillId = r.skillId; e.ui.treeTab = r.treeTab; e.ui.equipSlot = r.equipSlot == null ? null : r.equipSlot; e.ui.bookPreview = null; e.ui.rev = (e.ui.rev || 0) + 1; return true;
  }
  function pvBanner(v) {
    return `<div class="tt-head tt-toolbar tt-pv-bar" data-tree-preview="1">
      <p class="tt-points tt-pv-banner"><b>${esc(pvStr("treePreviewBanner", { book: v.name || "" }, "Preview: {book}"))}</b></p>
      <div class="tt-spend"><button type="button" class="btn primary tt-pv-back" data-act="tree-preview-close">${esc(pvStr("treePreviewBack", null, "Back to the book"))}</button></div>
      <span class="small tt-next tt-pv-note">${esc(pvStr("treePreviewNote", null, "Read-only. Nothing is learned until you Read the book."))}</span>
    </div>
    <div class="detail-head">`;
  }
  // preview look: no +1 chips on the tree headers; the banner wraps instead of clipping a long book name
  if (typeof document !== "undefined" && document.head && !document.getElementById("tt-pv-css")) { const st = document.createElement("style"); st.id = "tt-pv-css";
    st.textContent = ".tt-wrap.is-preview .tt-hplus{display:none!important}#detail .tt-toolbar .tt-pv-banner{white-space:normal;overflow:visible;flex-wrap:wrap;line-height:1.15}#detail .tt-pv-banner b{font-size:15px;line-height:1.15;margin:0}";
    document.head.appendChild(st); }
  // the panel's close (x) during a preview goes back to the book's card instead of closing everything
  if (typeof document !== "undefined") document.addEventListener("click", function (ev) {
    const b = ev.target && ev.target.closest && ev.target.closest('[data-act="close"]'); if (!b) return;
    const e = root.ASHBOUND && root.ASHBOUND.state; if (!pvState(e)) return;
    ev.preventDefault(); ev.stopPropagation(); previewClose(e); if (root.ASHBOUND.refresh) root.ASHBOUND.refresh();
  }, true);
  function hdrHtml(p, x, xp, tab, ult, U) {
    const hd = U.header || {}, nameTap = !p.__preview && treeDetailOn() && (treeDetailCfg().nameTap !== false), cs = p.__preview ? { ok: false, reason: pvStr("treePreviewNote", null, "Read-only preview.") } : canSpend(p, x.id), can = cs.ok && hd.spendOnTap !== false, full = xp >= treeMax();
    const chip = full ? (hd.maxText || "MAX") : (hd.plusText || "+1");
    const lab = x.name + " " + xp + ". " + (can ? str("spend", { tree: x.name }) : (cs.reason || ""));
    return `<button type="button" class="tt-tab tt-hdr ${can ? "can-spend" : "no-spend"} ${x.id === tab ? "is-on" : ""} ${ult ? "has-ult" : ""}" data-act="${can ? "tree-spend" : "tree-tab"}" data-tree="${x.id}" data-hdr="1"${can && hd.hold !== false ? ' data-hold="1"' : ""} aria-pressed="${x.id === tab}" aria-label="${esc(lab)}" style="min-height:${Math.max(44, hd.minH || 44)}px"><span class="tt-hname"${nameTap ? ` data-act="tree-detail" data-tree="${x.id}" data-hname="1"` : ""}>${esc(x.name)}</span> <b class="tt-hpts">${xp}</b><span class="tt-hplus ${can ? "is-can" : "is-not"}" aria-hidden="true">${esc(chip)}</span></button>`;
  }
  // Hold a header to keep adding points. A finished hold swallows the click that follows it.
  let holdT = 0, holdIv = 0, holdFired = 0;
  function holdStop() { clearTimeout(holdT); clearInterval(holdIv); holdT = holdIv = 0; }
  function bindHold() {
    if (api.holdBound || typeof document === "undefined") return; api.holdBound = true;
    document.addEventListener("pointerdown", function (ev) {
      const b = ev.target && ev.target.closest && ev.target.closest('.tt-hdr[data-hold="1"]'); if (!b) return;
      if (ev.target.closest('[data-hname="1"]')) return; // v90e: the tree name opens the tree detail window; only the +1 chip / points repeat
      const hd = treeUi().header || {}, tree = b.dataset.tree; holdStop(); holdFired = 0;
      holdT = setTimeout(function () {
        holdIv = setInterval(function () {
          const nb = document.querySelector('.tt-hdr[data-tree="' + tree + '"]');
          if (!nb || nb.dataset.act !== "tree-spend") { holdStop(); return; }
          holdFired++; nb.click();
        }, hd.holdEveryMs || 110);
      }, hd.holdDelayMs || 420);
    }, true);
    const end = function () { holdStop(); if (holdFired) { const n = holdFired; holdFired = 0; api._swallow = Date.now(); api._holdAdded = n; } };
    document.addEventListener("pointerup", end, true);
    document.addEventListener("pointercancel", end, true);
    document.addEventListener("click", function (ev) {
      if (api._swallow && Date.now() - api._swallow < 450 && ev.isTrusted && ev.target.closest && ev.target.closest(".tt-hdr")) { api._swallow = 0; ev.stopPropagation(); ev.preventDefault(); }
    }, true);
  }
  function panelHtml(e) {
    bindHold();
    if (!e.__pv) { const V = pvView(e); if (V) return panelHtml(V).replace('<div class="tree-wrap tt-wrap">', '<div class="tree-wrap tt-wrap is-preview" data-tree-preview="1">'); }
    const p = e.player, trees = slotTrees(p); strCls = p.classId;
    let tab = e.ui.treeTab; if (!trees.some((t) => t.id === tab)) { const ts = treeOfSkill(p, e.ui.skillId); tab = (ts || trees[0]).id; e.ui.treeTab = tab; }
    // Clicking a tile in another column selects that tree (D2-style forest).
    const cur = treeOfSkill(p, e.ui.skillId);
    if (cur && cur.id !== tab) { tab = cur.id; e.ui.treeTab = tab; }
    else if (!cur) e.ui.skillId = treeDef(tab).nodes[0].skill;
    const t = treeDef(tab), pts = p.tree.pts[tab] || 0, free = freePoints(p), cs = canSpend(p, tab), undo = (e.ui.treeUndo || []).length > 0;
    const nx = nextNode(t, pts), band = bandPoints(pts), bd = (data().damageBand || {});
    const U = treeUi();
    const nextTxt = pts >= treeMax() ? str("maxed") : nx ? str("next", { skill: esc((skillDef(nx.skill) || {}).name || nx.skill), at: nx.at, n: nx.at - pts }) : str("allUnlocked");
    const ptsLabel = treeUiStr("pointsTitle") || "Skill points";
    const tile = U.tile || 56;
    const forest = (U.layout || "forest") === "forest";
    const packCols = U.cols || 2;
    const styleVars = `--tt-cols:${packCols};--tt-cols-narrow:${U.colsNarrow || 2};--tt-gap-x:${U.gapX || 10}px;--tt-gap-y:${U.gapY || 8}px;--tt-node-h:${U.nodeMinH || tile}px;--tt-tile:${tile}px;--tt-tile-desktop:${U.tileDesktop || 64}px;--tt-tile-short:${U.tileShort || 56}px;--tt-line:${U.lineWidth || 3}px;--tt-points:${U.pointsSize || 28}px;--tt-pad:${U.boardPad || 4}px;--tt-name:${U.nameSize || 9}px;`;

    function colHtml(x) {
      const def = treeDef(x.id), xp = p.tree.pts[x.id] || 0, ult = xp >= ultAt();
      const nxCol = nextNode(def, xp);
      const nodes = def.nodes.map((n, i) => nodeHtml(e, def, n, xp, nxCol, tab, snakePos(i, U))).join("");
      return `<section class="tt-col ${x.id === tab ? "is-on" : ""} ${ult ? "has-ult" : ""}" data-tree="${x.id}">
        ${hdrHtml(p, x, xp, tab, ult, U)}
        ${cpHtml(e, def, xp)}
        <div class="tt-board" data-keep="tt-board-${x.id}"><div class="tt-spine"><svg class="tt-lines" aria-hidden="true"></svg><div class="tt-nodes">${nodes}</div></div></div>
      </section>`;
    }

    const pips = []; for (let i = (bd.from || 41); i <= (bd.to || 50); i++) pips.push(`<span class="tt-pip ${pts >= i ? "on" : ""}" title="${i}"></span>`);
    const fill = Math.min(100, pts / treeMax() * 100);
    const ticks = t.nodes.map((n) => `<span class="tt-tick ${pts >= n.at ? "on" : ""} ${n.ultimate ? "ult" : ""}" style="left:${n.at / treeMax() * 100}%"></span>`).join("");
    const bookExtra = root.ABSpellBooks && ABSpellBooks.extra ? ABSpellBooks.extra(p) : (p.tree.books && p.tree.books.extra);
    const shownTrees = trees.filter((x, i) => i < 3 || (bookExtra && bookExtra.tree === x.id));
    const hasBookTree = !!(bookExtra && shownTrees.some((x) => x.id === bookExtra.tree));
    const forestHtml = forest
      ? `<div class="tt-forest${hasBookTree ? " has-spellbook" : ""}" data-keep="tt-forest">${shownTrees.map(colHtml).join("")}</div>`
      : colHtml(t);

    return `<p class="tt-bonus" id="tt-bonus"><span class="muted">${esc(str("bonusTitle"))}:</span> ${bonusLine(t, pts)}</p>
    <div class="tree-wrap tt-wrap">
      <div class="tt-tree tt-forest-wrap" data-tree="${tab}" data-dir="${U.direction || "down"}" data-layout="${U.layout || "forest"}" data-pack="${U.pack || "zigzag2"}" style="${styleVars}">
        <div class="tt-track" aria-label="${pts} of ${treeMax()}"><span class="tt-fill" style="width:${fill}%"></span>${ticks}<span class="tt-bandzone" style="left:${ultAt() / treeMax() * 100}%"></span></div>
        ${forestHtml}
        <div class="tt-band ${band > 0 ? "is-on" : ""}" id="tt-band"${!e.__pv && treeDetailOn() && treeDetailCfg().bandTap !== false ? ` data-act="tree-detail" data-tree="${tab}" role="button"` : ""}><span class="small"><b>${esc(str("bandTitle"))}</b></span><span class="tt-pips">${pips.join("")}</span><span class="small tt-band-line">${esc(str(bandBorrowed(curPlayer(), t, pts) ? "bandLineTank" : "bandLine", bandLineVars(t, pts, bd, band)))}</span></div>
      </div>
    </div>`;
  }
  function scaleLine(p, id) {
    const sc = scalingOf(p, id);
    if (!sc || sc.k === 0) return ""; /* v90o-diag: weapon skill gets no tree stat bonus */
    const t = treeDef(sc.tree), lab = (t && t.scaling && t.scaling.label) || STAT_NAMES[sc.stat] || sc.stat;
    return "+" + (Math.round(sc.pct * 10) / 10) + "% " + ((t && t.name) || "tree") + " damage from " + lab + " (" + sc.pctPerPoint + "% per point).";
  }
  // v84v: worn Ember uniques that change a skill say so on its tip (texts in data/skilltree-ui.json strings, fallbacks here).
  function gearLine(p, id) {
    if (id === "slag_rain") {
      const n = Math.floor(gearFx(p, "slag_rock", "rocks")); if (n <= 0) return "";
      return (treeUiStr("gearRocks", { n: n }) || ("Your gear adds " + n + " more slag " + (n === 1 ? "rock" : "rocks") + " to each cast."));
    }
    if (id === "cinder_bloom") {
      const r = Math.round(gearFx(p, "kindled_mana", "bloomRadius")); if (r <= 0) return "";
      return (treeUiStr("gearBloom", { pct: r }) || ("Your gear makes the burst " + r + "% wider."));
    }
    return "";
  }
  // v90p: tree-skill notes may name their own params: {lifePct} = the number at this rank ([base, perRank] arrays via base + (rank-1) x perRank),
  // {shieldMul%} = that number x 100. Unknown names stay as written. Numbers come from data, never from the text.
  function fillParams(d, text, rank) {
    if (!text || text.indexOf("{") < 0 || !d || !d.params) return text;
    return String(text).replace(/\{([a-zA-Z0-9_.]+)(%?)\}/g, (m, k, pc) => {
      let v = k.indexOf(".") >= 0 ? k.split(".").reduce((o, s) => (o && typeof o === "object" ? o[s] : null), d.params) : d.params[k];
      if (v == null && k.indexOf(".") < 0 && typeof d[k] === "number") v = d[k]; /* v91w: top-level skill fields such as commitSec */ if (v == null) return m;
      if (Array.isArray(v)) v = (v[0] || 0) + Math.max(0, (rank || 1) - 1) * (v[1] || 0);
      if (typeof v !== "number") return m;
      if (/^(healPercent|rallyHealPct)$/.test(k) && root.ABSustain && ABSustain.nonFlaskHealMult) { v = v * ABSustain.nonFlaskHealMult(); var _v466 = Math.round(v * 100) / 100; v = (v > 0 && _v466 === 0) ? Math.round(v * 10000) / 10000 : _v466; } /* r463 N-GlobalHealCut; r466 tiny values keep decimals */
      if (pc) v *= 100;
      const r1 = Math.round(v * 10) / 10; return String(Math.abs(v - r1) > 1e-9 ? Math.round(v * 100) / 100 : r1); /* v91w: a value like 0.75 keeps its hundredths */
    }).replace(/\{shieldNow\}/g, () => { /* v90p: live shield of a life-paid skill = life paid (lifePct% of current life) x shieldMul */
      const A = root.ASHBOUND && root.ASHBOUND.state, pr = d.params; if (!A || !A.player || typeof pr.lifePct !== "number") return "";
      const hp = Math.max(0, A.player.hp || 0), paid = hp * pr.lifePct / 100; return String(Math.round(paid * (pr.shieldMul != null ? pr.shieldMul : 1)));
    }).replace(/\{titheNow\}/g, () => { /* v92b: Iron Tithe, live shield per cast = shieldPct% of max life */
      const A = root.ASHBOUND && root.ASHBOUND.state, pr = d.params || {}; if (!A || !A.sheet || typeof pr.shieldPct !== "number") return "";
      return String(Math.round(A.sheet.life * pr.shieldPct / 100));
    }).replace(/\{packSenseNow\}/g, () => { /* r343 t2136u: Pack Sense resummon chance at the rank shown = min(cap, base + (rank-1) x perRank) */
      const pr = d.params || {}, rr = Math.max(1, rank || 1);
      const v = Math.min(pr.resummonCapPct || 85, (pr.resummonBasePct || 30) + Math.max(0, rr - 1) * (pr.resummonPerRankPct || 1.5));
      return String(Math.round(v * 10) / 10);
    }).replace(/\{titheCapNow\}/g, () => { /* v92b: Iron Tithe, live shield cap = capPct% of max life */
      const A = root.ASHBOUND && root.ASHBOUND.state, pr = d.params || {}; if (!A || !A.sheet || typeof pr.capPct !== "number") return "";
      return String(Math.round(A.sheet.life * pr.capPct / 100));
    }).replace(/\{wallNow\}/g, () => { /* v90w r97: the Defense Blood for Iron adds also feeds The Wall That Burns (armorPct% of armor as weapon damage) */
      const A = root.ASHBOUND && root.ASHBOUND.state, sh = A && A.sheet, pr = d.params || {}, bd = skillDef("unbroken_bastion");
      if (!sh || !bd || !(sh.ranks && sh.ranks.unbroken_bastion > 0)) return "";
      const add = sh.bfiDefenseAdd > 0 ? sh.bfiDefenseAdd : (sh.bfiDefenseBase != null ? sh.bfiDefenseBase : sh.defense || 0) * (pr.defensePct || 0) / 100;
      const n = Math.round(add * (bd.params.armorPct || 0) / 100 / (bd.params.armorPerDamage || 10)); if (!(n > 0)) return "";
      return (str("bfiWall") || "; +{n} weapon damage via {wall}").replace("{n}", String(n)).replace("{wall}", bd.name).replace("{pct}", String(pr.defensePct || 0));
    }).replace(/\{defenseNow\}/g, () => { /* v90w: Defense Blood for Iron adds (now, or if cast now) */
      const A = root.ASHBOUND && root.ASHBOUND.state, sh = A && A.sheet, pr = d.params || {}; if (!sh) return "";
      if (sh.bfiDefenseAdd > 0) return String(sh.bfiDefenseAdd);
      return String(Math.round((sh.bfiDefenseBase != null ? sh.bfiDefenseBase : sh.defense || 0) * (pr.defensePct || 0) / 100));
    }).replace(/\{vigilAr\}/g, () => { /* v91c: Vigil's attack rating bonus at this rank (params.perRank.attackRating x rank) */
      const pr = d.params || {}; return String(Math.round(((pr.perRank && pr.perRank.attackRating) || 0) * (rank || 1)));
    }).replace(/\{bossBurstPct\}/g, () => String(Math.round((T_().bossBurstMul > 0 && T_().bossBurstMul < 1 ? T_().bossBurstMul : 1) * 100)))
      .replace(/\{missingNow\}/g, () => { const A = root.ASHBOUND && root.ASHBOUND.state, b = A ? missingLifeBonus(A) : null; return String(b ? Math.round(b.now) : 0); })
      .replace(/\{missingFull\}/g, () => String(Math.round(((T_().coreTankLowLifeDmgMul || 1) - 1) * 100)))
      .replace(/\{bastionNow\}/g, () => { /* v90w: the live flat weapon damage The Wall That Burns adds (sheet.bastionFlat) */
      const A = root.ASHBOUND && root.ASHBOUND.state; return String(Math.round((A && A.sheet && A.sheet.bastionFlat) || 0));
    }).replace(/\{pct(Now|Max)_([a-zA-Z]+)\}/g, (m, w, k) => { /* v92u class passive % per rank: {pctNow_defense} at this rank, {pctMax_defense} at the top rank */
      const v = ((d.params || {}).perRankPct || {})[k]; if (typeof v !== "number") return m;
      const r = w === "Max" ? (cpCfg().max || 25) : (rank || 1); return String(Math.round(v * r * 10) / 10);
    });
  }
  /* v91c: a tree mark's numbers in any skill text: {sigPct_brand} / {sigOther_brand} (data/skilltrees-*.json sig.pct / sig.pctOther) */
  function sigTokens(text) {
    if (!text || text.indexOf("{sig") < 0) return text;
    return String(text).replace(/\{sig(Pct|Other)_([a-z_]+)\}/g, (m, w, id) => { const sg = sigOf(treeDef(id)), v = sg ? (w === "Pct" ? sg.pct : sg.pctOther) : null; return v == null ? m : String(Math.round(v * 10) / 10); });
  }
  function rankLines(d, rank) {
    let lines = [];
    if (d.tree) {
      lines.push(fillParams(d, d.about || "", rank));
      const A0 = root.ASHBOUND && root.ASHBOUND.state;
      if (d.behavior === "ward" && d.params && d.params.absorbPct && root.ABWard) lines.push(root.ABWard.line(d, Math.max(1, rank || 1), A0 && A0.sheet));
      for (const n of d.notes || []) { const l = fillParams(d, (root.ABBooks && ABBooks.fillNote) ? ABBooks.fillNote(d, n, rank) : n, rank); lines.push(root.ABWard ? root.ABWard.notes(d, Math.max(1, rank || 1), A0 && A0.sheet, [l])[0] : l); }
    }
    else { try { lines = (H && H.describe ? H.describe(d, rank) : [d.about || ""]); } catch (err) { lines = [d.about || ""]; } lines = (lines || []).map((l) => (typeof l === "string" && /\{(duration|radius|vigilAr|every|holdSec|holdPct|holdSlowPct)\}/.test(l)) ? fillParams(d, l, rank) : l); }
    const p = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.player;
    if (p && d && d.id) {
      const v = volleyLine(p, d.id);
      if (v && (lines || []).indexOf(v) < 0) lines.splice(Math.min(1, lines.length), 0, v);
      const g = gearLine(p, d.id);
      if (g && (lines || []).indexOf(g) < 0) lines = (lines || []).concat([g]);
      const extra = scaleLine(p, d.id);
      if (extra && (lines || []).indexOf(extra) < 0) lines = (lines || []).concat([extra]);
    }
    if (d && root.ABSkillNum) { try { for (const xl of root.ABSkillNum.lines(d, Math.max(1, rank || 1), lines || [])) if ((lines || []).indexOf(xl) < 0) lines.push(xl); } catch (x) {} } /* r392: live numbers the hand-written tree text leaves out */
    if (d && d.classPassive) lines = cpLines(d, rank, lines || []);
    if (d && root.ABPoison && root.ABPoison.htTips) { const he = root.ASHBOUND && root.ASHBOUND.state; if (he && he.player && he.sheet) lines = root.ABPoison.htTips(he, d, rank, lines || []); }
    try { const pe = root.ASHBOUND && root.ASHBOUND.state; if (root.ABPoison && pe && pe.player) for (const pl of ABPoison.tipLines(pe, d, rank)) if (lines.indexOf(pl) < 0) lines.push(pl); } catch (x) {} /* TTPC-295 poison stack lines */
    return r441Lines(d, rank, r415TipLines(d, rank, snareTipLines(d, rank, (lines || []).filter(Boolean).map(sigTokens))));
  }
  // r441: readable final numbers and descriptions shared by the skill pane and next-rank preview.
  function r441Lines(d, rank, lines) {
    if (!d) return lines;
    const S0 = root.ASHBOUND && root.ASHBOUND.state, p = S0 && S0.player;
    const r = Math.max(1, rank || 1), pr = d.params || {};
    const n = v => String(Math.round((+v || 0) * 100) / 100);
    const range = (lo, hi) => n(lo) === n(hi) ? n(lo) : n(lo) + "–" + n(hi);
    const cur = id => (S0 && S0.sheet && S0.sheet.ranks && S0.sheet.ranks[id]) || 0;
    // A related passive that is not learned yet is shown at rank 1 and labelled as such.
    const related = id => { const q = skillDef(id), k = cur(id); return { d: q, pr: (q && q.params && q.params.perRank) || {}, r: k || 1, label: (q && q.name || id) + (k ? " (rank " + k + ")" : " (rank 1)") }; };
    const flat = (v, k) => Array.isArray(v) ? range(v[0] * k, v[1] * k) : n(v * k);
    let out = (lines || []).slice();

    if (d.behavior === "passive" && pr.perRank && Array.isArray(pr.perRank.poisonDamage) && pr.perRank.thorns != null) {
      const v = pr.perRank.poisonDamage;
      out = out.map(l => typeof l === "string" && /^Each rank adds \+.* thorns and .* poison damage\.$/.test(l)
        ? "Each rank adds +" + n(pr.perRank.thorns) + " thorns and +" + range(v[0], v[1]) + " poison damage." : l);
      out = out.filter((l, i) => out.indexOf(l) === i);
    }

    const replacements = [
      [/^Kindle increases all of your fire damage, including this skill\.$/, () => { const q=related("kindle"); return q.label + ": +" + n(q.pr.fireDamagePercent*q.r) + "% to all fire damage, including this skill."; }],
      [/^Kindle (?:also increases the fire damage on this sweep|increases the fire damage of this coal too|increases this burst the same way it increases your other fire damage|increases this fire too)\.$/, () => { const q=related("kindle"); return q.label + ": +" + n(q.pr.fireDamagePercent*q.r) + "% fire damage, including this skill."; }],
      [/^Second Voice increases minion damage and how many can be out at once\.$/, () => { const q=related("second_voice"); return q.label + ": +" + n(q.pr.minionDamagePercent*q.r) + "% servant damage, +" + n(q.pr.maxMinions) + " servant cap per rank."; }],
      [/^Second Voice increases its damage too\.$/, () => { const q=related("second_voice"); return q.label + ": +" + n(q.pr.minionDamagePercent*q.r) + "% servant damage."; }],
      [/^Undertow adds cold damage to the bolt and to Chorus\.$/, () => { const q=related("undertow"); return q.label + ": +" + flat(q.pr.coldDamage,q.r) + " cold damage to the bolt and to Chorus."; }],
      [/^Deep Rot and Long Bite increase the poison this sets off\.$/, () => { const a=related("deep_rot"),b=related("long_bite"); return a.label + ": +" + flat(a.pr.poisonDamage,a.r) + " poison damage. " + b.label + ": +" + flat(b.pr.poisonDamage,b.r) + " poison damage."; }],
      [/^Deep Rot adds poison damage\.$/, () => { const q=related("deep_rot"); return q.label + ": +" + flat(q.pr.poisonDamage,q.r) + " poison damage."; }],
      [/^Deep Rot increases the poison in the cloud\.$/, () => { const q=related("deep_rot"); return q.label + ": +" + flat(q.pr.poisonDamage,q.r) + " poison damage to the cloud."; }],
      [/^Quick Wrist makes the swing faster\.$/, () => { const q=related("quick_wrist"); return q.label + ": +" + n(q.pr.attackSpeed*q.r) + "% attack speed."; }],
      [/^Keen Edge (?:makes it more likely to crit and hit|can crit this skill|can crit the spin|can crit it)\.$/, () => { const q=related("keen_edge"); return q.label + ": +" + n(q.pr.critChance*q.r) + "% crit chance, +" + n(q.pr.attackRating*q.r) + " attack rating."; }],
      [/^Long Bite makes the poison last longer\.$/, () => { const q=related("long_bite"), note=(q.d.notes||[]).find(l=>/seconds to poison duration/.test(l))||"", m=note.match(/([\d.]+) seconds to poison duration/); if(!m)throw Error("no duration"); return q.label + ": +" + n((+m[1])*q.r) + "s poison duration."; }],
      [/^Blood Price steals life from (?:the damage it deals|it)\.$/, () => { const q=related("blood_price"); return q.label + ": " + n(q.pr.lifeLeech*q.r * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)) + "% life steal."; }],
    ];
    out = out.map(l => {
      if (typeof l !== "string") return l;
      // Only full sentences are replaced; preserve any surrounding sentences.
      return l.split(/(?<=\.)\s+(?=[A-Z])/).map(sentence => {
        for (const [re, fn] of replacements) if (re.test(sentence)) {
          try { const v=fn(); if (!/NaN|undefined/.test(v)) return v; } catch (e) {}
        }
        return sentence;
      }).join(" ");
    });

    if (d.id === "ash_detonation") {
      out = out.map(l => typeof l === "string" && /^The burst deals \d/.test(l) ? l.replace("The burst deals", "When a marked foe dies, a separate burst deals") : l);
    }
    // Show early references as well as learned ones.
    const estimate = (id, k) => {
      const q=skillDef(id); if (!q || !S0 || !root.ABHitEst || !root.ABHitEst.parts) return null;
      try { const z=root.ABHitEst.parts(S0,q,k); return z && Array.isArray(z.total) && z.total[1]>0 ? range(Math.round(z.total[0]),Math.round(z.total[1])) : null; } catch(e) {return null;}
    };
    out=out.map(l=>{
      if(typeof l!=="string")return l;
      if(/^When Ash Ward breaks or runs out, it bursts like Cinder Bloom once Cinder Bloom is learned\.$/.test(l)){
        const v=estimate("cinder_bloom",1);
        if(v)return "When Ash Ward breaks or runs out, it bursts like Cinder Bloom for " + v + " fire (Cinder Bloom rank 1; requires Cinder Bloom).";
      }
      return l;
    });
    if(out.some(l=>typeof l==="string" && /uses Salt Cut's damage/i.test(l)) && !out.some(l=>typeof l==="string" && /^Salt Cut damage \d/.test(l))){
      const v=estimate("salt_cut",cur("salt_cut")||1);
      if(v)out.push("Salt Cut damage " + v + " (rank " + (cur("salt_cut")||1) + ").");
    }
    if (d.id === "barbed_coat" && S0 && S0.player && root.ABPoison && root.ABPoison.barbedTip) {
      const bt = root.ABPoison.htTips ? null : root.ABPoison.barbedTip(S0, d, r);
      if (bt) {
        out = out.filter(l => typeof l !== "string" || !/^Each rank adds .* thorns and .*$/.test(l));
        const bi = out.indexOf(d.about);
        if (bi >= 0) out[bi] = bt; else out.unshift(bt);
      }
    }
    out=out.map(l=>typeof l==="string" ? l.replace(/\b(?:For a while you are the furnace\.)/, pr.duration || d.id==="avatar_of_the_kiln" ? "You become the furnace." : "For a while you are the furnace.").replace(/\b1 extra foes\b/g,"1 extra foe") : l);
    return out;
  }

  function r441SigLine(e, d, t, node, previous) {
    if (!t || !t.sig) return previous;
    const g = t.sig, pr = d.params || {}, p = e.player, b = sigBoost(p, t);
    const applies = !pr.sigConsume && !pr.sigDetonate && (node.signature || pr.sigApply > 0 || pr.sigOnCast);
    if (!applies && !pr.sigBoost && !previous) return previous;
    const n = v => String(Math.round((+v || 0) * 100) / 100);
    const max = (g.max || 3) + b.stacks, sec = (g.sec || 6) + b.sec;
    let damage = g.pctOther != null
      ? "+" + n(g.pct) + "% damage per stack for " + t.name + " abilities, +" + n(g.pctOther) + "% for other damage"
      : "+" + n((g.pct || 0) + b.pct) + "% damage from you per stack";
    let txt = g.name + ": " + damage + " (up to " + n(max) + " stacks), lasts " + n(sec) + "s.";
    if (g.leech) txt += " Heals you for " + n(g.leech * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)) + "% of damage dealt per stack.";
    if (g.mana) txt += " Restores " + n(g.mana) + " Focus per hit per stack.";
    return txt;
  }

  // r415: live shard damage, delay, radius and wave size for the reworked Tide skills.
  function r415TipLines(d, rank, lines) {
    if (!d || (d.id !== "ice_lance" && d.id !== "tide_ring")) return lines;
    const e = root.ASHBOUND && root.ASHBOUND.state;
    const r = Math.max(1, rank || 1), pr = d.params || {};
    const val = (v, dflt) => Array.isArray(v) ? (v[0] || 0) + (r - 1) * (v[1] || 0) : (v == null ? dflt : +v);
    const n1 = (v) => String(Math.round(v * 10) / 10);
    const fmt = (v) => v >= 1000000 ? n1(v / 1000000) + "M" : v >= 10000 ? n1(v / 1000) + "k" : n1(v);
    const range = (a, b) => { a = a < 10 ? Math.round(a * 10) / 10 : Math.round(a); b = b < 10 ? Math.round(b * 10) / 10 : Math.round(b); return a === b ? fmt(a) : fmt(a) + "\u2013" + fmt(b); };
    const shard = () => {
      const parts = e && root.ABHitEst && root.ABHitEst.parts ? root.ABHitEst.parts(e, d, r) : null;
      if (!parts) return null;
      const k = (pr.shatterPct == null ? 70 : pr.shatterPct) / 100;
      let lo = 0, hi = 0; const kinds = [];
      for (const el of ["phys", "fire", "cold", "light", "poison", "holy", "magic"]) { const v = parts[el]; if (!Array.isArray(v) || !(v[1] > 0)) continue; lo += v[0] * k; hi += v[1] * k; kinds.push(el); }
      const names = { phys: "physical", fire: "fire", cold: "cold", light: "lightning", poison: "poison", holy: "holy", magic: "magic" };
      return range(lo, hi) + " " + (kinds.length === 1 ? names[kinds[0]] + " damage" : "damage");
    };
    if (d.id === "tide_ring") lines = (lines || []).filter((l) => !(typeof l === "string" && /^Radius \d/.test(l.trim()))); // the old ring radius; the wave size line replaces it
    return (lines || []).map((l) => typeof l !== "string" ? l : l.replace(/\{r415\.(delay|radius|shard|waveLen|waveWide|push)\}/g, (m, key) => {
      if (key === "delay") return n1(pr.shatterDelay == null ? 0.32 : pr.shatterDelay);
      if (key === "radius") return n1(val(pr.shatterRadius, 2.2));
      if (key === "shard") return shard() || m;
      if (key === "waveLen") return n1(val(pr.waveLength, 5.6));
      if (key === "waveWide") return n1(val(pr.waveWidth, 3.4));
      if (key === "push") return n1(pr.pushDist == null ? 1.3 : pr.pushDist);
      return m;
    }));
  }
  // r414: live lengths, limits and per-hit damage for the reworked Snare skills.
  function snareTipLines(d, rank, lines) {
    if (!d || (d.behavior !== "tree_tripwire" && d.behavior !== "tree_bramble_bed" && d.behavior !== "tree_seed_scatter")) return lines;
    const e = root.ASHBOUND && root.ASHBOUND.state, p = e && e.player;
    if (!p || !e.sheet) return lines;
    const r = Math.max(1, rank || 1), pr = d.params || {}, wn = (e.sheet.ranks && e.sheet.ranks.wider_net) || 0;
    const val = (v) => Array.isArray(v) ? (v[0] || 0) + (r - 1) * (v[1] || 0) : (+v || 0);
    const n1 = (v) => String(Math.round(v * 10) / 10);
    const fmt = (v) => v >= 1000000 ? n1(v / 1000000) + "M" : v >= 10000 ? n1(v / 1000) + "k" : n1(v);
    const range = (a, b) => { a = a < 10 ? Math.round(a * 10) / 10 : Math.round(a); b = b < 10 ? Math.round(b * 10) / 10 : Math.round(b); return a === b ? fmt(a) : fmt(a) + "–" + fmt(b); };
    let src = d, k = 1;
    if (d.behavior === "tree_bramble_bed") k = (pr.lashPct == null ? 30 : pr.lashPct) / 100;
    if (d.behavior === "tree_seed_scatter") {
      const th = skillDef("thorn_snare"); if (th) src = Object.assign({}, th, { id: d.id, name: d.name });
      k = (pr.eruptPct == null ? 100 : pr.eruptPct) / 100;
    }
    let hitText = null;
    const damage = () => {
      if (hitText !== null) return hitText;
      const parts = root.ABHitEst && root.ABHitEst.parts ? root.ABHitEst.parts(e, src, r) : null;
      if (!parts) return null;
      const unified = !!(root.ABPoison && root.ABPoison.on(e) && src.params && src.params.poison); 
      const swappedAway = !!(parts && parts._r429 && parts._r429.from === "poison");
      let lo = 0, hi = 0; const kinds = [];
      for (const el of ["phys", "fire", "cold", "light", "poison", "holy", "magic"]) {
        const v = parts[el]; if (!Array.isArray(v) || !(v[1] > 0)) continue;
        if (el === "poison" && unified) continue;
        lo += v[0] * k; hi += v[1] * k; kinds.push(el);
      }
      const names = { phys: "physical", fire: "fire", cold: "cold", light: "lightning", poison: "poison", holy: "holy", magic: "magic" };
      const type = kinds.length === 1 ? names[kinds[0]] + " damage" : "direct damage";
      hitText = range(lo, hi) + " " + type + (unified && !swappedAway ? " plus poison" : "");
      return hitText;
    };
    const baseR = Array.isArray(pr.radius) ? pr.radius[0] : (+pr.radius || 1);
    const length = (pr.length || 4.4) + (pr.radius != null ? Math.max(0, val(pr.radius) - baseR) : 0) + wn * 0.08;
    const max = Math.max(1, Math.floor(val(pr.max) || 3)) + Math.floor(wn / 4);
    const out = [];
    for (let l of lines || []) {
      if (typeof l !== "string") { out.push(l); continue; }
      // The old trap summary describes a full hit; the per-hit line below replaces it.
      if ((d.behavior === "tree_bramble_bed" || d.behavior === "tree_seed_scatter") && /^(Poison|Physical|Fire|Cold|Shock) \d+(?:\.\d+)?(?:–\d+(?:\.\d+)?)?$/.test(l.trim())) continue;
      l = l.replace(/\{snare\.(wireLength|wireLimit|lash|row)\}/g, (m, key) => {
        if (key === "wireLength") return n1(length);
        if (key === "wireLimit") return String(max);
        return damage() || m;
      });
      out.push(l);
    }
    return out;
  }
  /* v92u: class passive text gives the totals at this rank ("+20-40 fire damage now") instead of a per-rank line. Labels: data/skilltrees-common.json classPassive.labels. */
  function cpLines(d, rank, lines) {
    const pr = (d.params && d.params.perRank) || null, L = cpCfg().labels || {}, r = Math.max(1, rank || 1); if (!pr) return lines;
    const parts = [];
    for (const k of Object.keys(pr)) { let v = pr[k]; const lb = L[k]; if (!lb) continue;
      if (k === "lifeLeech" && root.ABSustain && ABSustain.nonFlaskHealMult) { const hm = ABSustain.nonFlaskHealMult(); v = Array.isArray(v) ? v.map(x => x * hm) : v * hm; } /* r463 N-GlobalHealCut */
      if (Array.isArray(v)) parts.push("+" + Math.round(v[0] * r) + "–" + Math.round(v[1] * r) + " " + lb[0]);
      else parts.push("+" + (Math.round(v * r * 10) / 10) + (lb[1] || "") + " " + lb[0]); }
    if (!parts.length) return lines;
    if (d.id === "low_chord" && Array.isArray(pr.lightningDamage)) {
      const v = pr.lightningDamage;
      const dup = "Rank " + r + ": +" + Math.round(v[0] * r) + "–" + Math.round(v[1] * r) + " lightning damage.";
      lines = lines.filter(l => l !== dup);
    }
    const drop = cpCfg().dropPerRankLine || "^Each rank adds", re = new RegExp(drop);
    const out = lines.filter((l) => !(typeof l === "string" && re.test(l)));
    const line = (str("cpTotal") || "Rank {rank}: {parts}.").replace("{rank}", String(r)).replace("{parts}", parts.join(", "));
    const i = Math.max(0, out.indexOf(d.about)); out.splice(i + 1, 0, line); return out;
  }
  // v84k: each picker slot shows its number (1-4, left to right like the HUD) plus a small icon of the skill already in it;
  // the slot holding this skill is lit (is-on, aria-pressed). data/skillbar.json picker.showEquipped turns the icons off.
  // v84n: equip mode (opened from an empty HUD slot): the hint line and the target slot glow.
  function equipHint(slot) {
    const t = (((root.ASHBOUND_DATA || {}).skillbar || {}).picker || {}).equipHint || "Tap a skill to put it in slot {n}";
    return t.split("{n}").join(String(Number(slot) + 1));
  }
  function barSlotHtml(p, d, r, unlocked, slotLab, eqSlot) {
    const sbCfg = ((root.ASHBOUND_DATA || {}).skillbar || {}).picker || {};
    const cur = (p.bar || [])[r] || null, on = cur === d.id, cd = cur ? skillDef(cur) : null;
    const ico = sbCfg.showEquipped !== false && cd ? `<span class="bs-ico" aria-hidden="true">${skillIco(cd)}</span>` : "";
    const lab = slotLab(r) + (cd ? " \u00b7 " + (cd.name || cur) : "");
    const tgt = eqSlot != null && Number(eqSlot) === r;
    return `<button class="btn bar-slot${on ? " is-on" : ""}${cd ? " has-skill" : ""}${tgt ? " is-target" : ""}" data-act="assign" data-skill="${d.id}" data-slot="${r}" aria-pressed="${on}" aria-label="${esc(lab)}" title="${esc(lab)}" ${unlocked ? "" : "disabled"}><b class="bs-n">${r + 1}</b>${ico}</button>`;
  }
  function detailHtml(e) {
    if (!e.__pv) { const V = pvView(e); if (V) { const h = detailHtml(V), a = h.indexOf('<div class="tt-head tt-toolbar">'), hm = /<div class="detail-head[^"]*">/.exec(h), b = hm ? hm.index : -1; return a >= 0 && b > a ? h.slice(0, a) + pvBanner(V.__pv).replace('<div class="detail-head">', hm[0]) + h.slice(b + hm[0].length) : h; } }
    const p = e.player, id = e.ui.skillId, d = skillDef(id), t = treeOfSkill(p, id); strCls = p.classId;
    if (!d && t && root.ABBooks && root.ABBooks.displaySkill) {
      const bd = root.ABBooks.displaySkill(id), bn = allNodes(t).find((n) => n.skill === id);
      if (bd && bn) {
        // Retired book skills remain readable without registering or enabling them.
        return legacySwapHtml(e, Object.assign({ id: id }, bd), t, '<div class="detail" id="detail"><div class="detail-head"><strong>' + esc(bd.name) + '</strong></div><div class="detail-scroll"><p class="sk-desc">' + esc(fillParams(bd, bd.about || "", 1)) + '</p><p class="sk-note">' + esc(root.ABBooks.displayText(bd)) + '</p></div></div>', 1, 1);
      }
    }
    if (!d || !t) return "";
    const node = allNodes(t).find((n) => n.skill === id), pts = p.tree.pts[t.id] || 0;
    if (e.ui.treeDetail && (!e.ui.treeDetail.on || e.ui.treeDetail.skill !== id)) e.ui.treeDetail = null; // v90e: selecting another skill closes the tree window
    const gearRank = gearBlocked(p, id) ? 0 : ((e.sheet && e.sheet.ranks && e.sheet.ranks[id]) || 0);
    const unlocked = pts >= node.at || gearRank > 0;
    const baseRank = pts >= node.at ? nodeRank(node, pts) : 0;
    const rank = unlocked ? Math.max(gearRank, baseRank) : 0, shown = Math.max(1, rank);
    const scaleLines = (root.ABScale && root.ABScale.lines) ? root.ABScale.lines(d, p.classId) : [];
    /* v88x-pace: Unbroken Pace live overflow / cap / waste, compact for iPhone 17 landscape. */
    let paceBlock = "";
    if (d.id === "perfect_tempo" && root.ABReaver && ABReaver.paceLines) {
      const sh = e.sheet || (root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.sheet) || {};
      const lines = ABReaver.paceLines(ABReaver.paceFromIas((sh.mods && sh.mods.ias) || 0));
      paceBlock = `<div class="tt-pace" data-pace="1">${lines.map((r) => `<p class="small">${esc(r)}</p>`).join("")}</div>`;
    }

    const scaleSet = new Set(scaleLines);
    const curLines = rankLines(d, shown).filter((r) => !scaleSet.has(r));
    const genLines = (root.ABGen && root.ABGen.lines) ? root.ABGen.lines(d, shown, p) : []; // v89a
    const nextRank = unlocked ? rank + 1 : 1;
    const nextLines = rankLines(d, Math.max(1, nextRank)).filter((r) => !scaleSet.has(r));
    const gTag = root.ABGen && root.ABGen.headTag ? root.ABGen.headTag(d, shown, p) : null; // v89a: generator / spender + Focus
    const gTagNext = root.ABGen && root.ABGen.headTag ? root.ABGen.headTag(d, Math.max(1, nextRank), p) : null;
    const cdOf = (r) => { const v = root.ABGen && root.ABGen.on && root.ABGen.on() ? (root.ABGen.isGen(d.id) ? 0 : root.ABGen.baseCd(d)) : d.cooldown; if (!(d.type === "active" && v)) return null; const cdr = Math.min(75, Math.max(0, (e && e.sheet && e.sheet.cdr) || 0)); return Math.round(v * (1 - cdr / 100) * 10) / 10; };
    const sigLine = r441SigLine(e, d, t, node, node.signature && t.sig ? str(t.sig.pctOther != null ? "sigLineSplit" : "sigLine", { name: t.sig.name, pct: t.sig.pct, other: t.sig.pctOther, tree: t.name, max: t.sig.max || 3 }) : "");
    const ultLine = node.ultimate ? ((ultKind(node) !== "active" && root.ABUltToggle && root.ABUltToggle.tipLine(node.skill)) || str(ultKind(node) === "active" ? "ultButton" : "ultPassive")) : "";
    // v90e: points until the next rank (rank = round(points / 2), capped at 40 points and the skill's max rank)
    let nextIn = 0, hasNext = false;
    if (unlocked) { for (let q = pts + 1; q <= (node.classPassive ? treeMax() : ultAt()); q++) { if (nodeRank(node, q) > baseRank) { nextIn = q - pts; hasNext = true; break; } } }
    const onBar = treeUiStr("onBar") || "Put on the action bar";
    const slotLab = (n) => treeUiStr("slot", { n: n + 1 }) || ("Bar " + (n + 1));
    const free = freePoints(p), cs = canSpend(p, t.id), undo = (e.ui.treeUndo || []).length > 0;
    const nx = nextNode(t, pts);
    const nextTxt = pts >= treeMax() ? str("maxed") : nx ? str("next", { skill: esc((skillDef(nx.skill) || {}).name || nx.skill), at: nx.at, n: nx.at - pts }) : str("allUnlocked");
    const ptsLabel = treeUiStr("pointsTitle") || "Skill points";
    const toolbar = `<div class="tt-head tt-toolbar">
      <p class="tt-points" id="tt-points"${questNote(p)}><b>${free}</b> <span class="tt-points-lab">${esc(ptsLabel)}</span> ${esc(str("pointsLine", { free: "", used: spentPoints(p), total: totalPoints(p) }).replace(/^\s+/, ""))}</p>
      <div class="tt-spend">
        <button type="button" class="btn primary tt-plus" data-act="tree-spend" data-tree="${t.id}" ${cs.ok ? "" : "disabled"}>${esc(str("spend", { tree: t.name }))}</button>
        <button type="button" class="btn tt-undo" data-act="tree-undo" ${undo ? "" : "disabled"}>${esc(str("undo"))}</button>
        <button type="button" class="btn hold-respec" data-act="respec-arm" aria-label="Hold to respec"><span class="tt-respec-full">Hold to respec</span><span class="tt-respec-short">Respec</span></button>
      </div>
      ${e.ui.equipSlot != null ? `<span class="small tt-next tt-equiphint">${esc(equipHint(e.ui.equipSlot))}</span>` : `<span class="small tt-next">${cs.ok || pts >= treeMax() ? nextTxt : esc(cs.reason)}</span>`}
    </div>`;
    const tip = root.ABSkillTip;
    if (tip && tip.enabled() && tip.tdEnabled() && e.ui.treeDetail && e.ui.treeDetail.on && !e.__pv) { // v90e: tree detail window
      tip.treeCss();
      const bd = bandCfg();
      return `<div class="detail sk-treewin" id="detail">${tip.treeHtml(e, { tree: t, pts, max: treeMax(), ultAt: ultAt(), band: bd, bandPer: bandMorePer(), skillDef, skillIco, bonusLine, fmtMul, toolbar, hit: tip.hitCtx })}</div>`;
    }
    if (!tip || !tip.enabled()) return legacyDetail(e, d, t, node, pts, unlocked, rank, shown, scaleLines, paceBlock, curLines, nextLines, toolbar);
    const kindWord = gTag ? String(gTag).split(" \u00b7 ")[0] : d.type;
    const bodyHtml = tip.body({ e, d, p, unlocked, rank, shown, nextRank: unlocked && hasNext ? rank + 1 : 0, nextIn, needMore: unlocked ? 0 : node.at - pts, curLines, nextLines,
      hit: unlocked && tip.hitCtx ? tip.hitCtx(e, d, shown) : null, genLines, genLinesNext: (root.ABGen && root.ABGen.lines && unlocked && hasNext) ? root.ABGen.lines(d, rank + 1, p) : [], scaleLines, sigLine, ultLine, paceBlock, gTag, gTagNext, cd: cdOf(), cdNext: cdOf(), node, tree: t, pts, isGen: !!(root.ABGen && root.ABGen.isGen && root.ABGen.isGen(d.id)) });
    return `<div class="detail sk-detail" id="detail">
    ${toolbar}
    <div class="detail-head sk-head">
      <span class="tt-dico" data-skill="${d.id}" data-drag="skill">${skillIco(d)}</span>
      <strong>${esc(d.name)}${node.ultimate ? ` <span class="tt-ult">${esc(str("ultimate"))}</span>` : ""}</strong>
      <div class="small muted tt-head-meta">${root.ABScale && root.ABScale.tagHtml ? root.ABScale.tagHtml(d) : ""}<span class="tt-head-type">${esc(kindWord)}</span></div>
      ${root.ABGen && root.ABGen.detailHtml ? tip.chainHtml(root.ABGen.detailHtml(e, d, unlocked)) : ""}
    </div>
    <div class="tt-tip-wrap">
      <div class="detail-scroll tt-tip sk-tip">${bodyHtml}</div>
    </div>
  </div>`;
  }
  // The pre-v90e pane, kept behind data/skilltree-ui.json tip.enabled = false.
  function legacyDetail(e, d, t, node, pts, unlocked, rank, shown, scaleLines, paceBlock, curLines0, nextLines, toolbar) {
    const h = legacyDetailBase(e, d, t, node, pts, unlocked, rank, shown, scaleLines, paceBlock, curLines0, nextLines, toolbar);
    return legacySwapHtml(e, d, t, h, rank, shown);
  }
  function legacySwapHtml(e, d, t, h, rank, shown) {
    const sw = root.ABTreeElem && root.ABTreeElem.swapOfTree(e.player, t);
    if (!sw || !h) return h;
    const box = document.createElement("div"); box.innerHTML = h;
    const inner = box.querySelector(".detail-scroll");
    if (!inner) return h;
    inner.innerHTML = root.ABTreeElem.swappedHtml(inner.innerHTML, { e: e, d: d, p: e.player, rank: rank, shown: shown, nextRank: 0 }, sw);
    return box.innerHTML;
  }
  function legacyDetailBase(e, d, t, node, pts, unlocked, rank, shown, scaleLines, paceBlock, curLines0, nextLines, toolbar) {
    const p = e.player, curLines = curLines0.slice();
    if (root.ABGen && root.ABGen.lines) for (const gl of root.ABGen.lines(d, shown, p)) curLines.unshift(gl);
    const nextRank = unlocked ? rank + 1 : 1;
    const gTag = root.ABGen && root.ABGen.headTag ? root.ABGen.headTag(d, shown, p) : null;
    const mana = gTag ? ` \u00b7 ${gTag}` : d.type === "active" && H && H.mana && H.mana(d, shown) > 0 ? ` \u00b7 Focus ${H.mana(d, shown)}` : "";
    const cdv0 = root.ABGen && root.ABGen.on && root.ABGen.on() ? (root.ABGen.isGen(d.id) ? 0 : root.ABGen.baseCd(d)) : d.cooldown; const cdv = cdv0 ? Math.round(cdv0 * (1 - Math.min(75, Math.max(0, (e && e.sheet && e.sheet.cdr) || 0)) / 100) * 10) / 10 : 0;
    const cd = d.type === "active" && cdv ? ` \u00b7 ${cdv}s` : "";
    const head = unlocked ? str("detailUnlocked", { rank, pts, tree: t.name }) : str("detailLocked", { at: node.at, tree: t.name });
    const sigLine = r441SigLine(e, d, t, node, node.signature && t.sig ? str(t.sig.pctOther != null ? "sigLineSplit" : "sigLine", { name: t.sig.name, pct: t.sig.pct, other: t.sig.pctOther, tree: t.name, max: t.sig.max || 3 }) : "");
    const ultLine = node.ultimate ? str(ultKind(node) === "active" ? "ultButton" : "ultPassive") : "";
    const dmg = damagePct(t, pts), ar = areaPct(t, pts), bm = bandMul(pts);
    if (unlocked && (dmg || ar || bm > 1)) curLines.push(`${str("bonusTitle")}: +${dmg}% damage` + (ar ? `, +${ar}% area` : "") + (bm > 1 ? `, \u00d7${fmtMul(bm)} from 41\u201350` : "") + (pts >= ultAt() ? " (rank and area stop at 40)" : ""));
    const curLab = treeUiStr("currentRank", { rank: unlocked ? rank : 0 }) || ("Rank " + (unlocked ? rank : 0));
    const nextLab = unlocked ? (treeUiStr("nextRank", { rank: nextRank }) || ("Next rank " + nextRank)) : (treeUiStr("nextUnlock", { at: node.at }) || str("detailLocked", { at: node.at, tree: t.name }));
    return `<div class="detail" id="detail">
    ${toolbar}
    <div class="detail-head">
      <span class="tt-dico" data-skill="${d.id}" data-drag="skill">${skillIco(d)}</span>
      <strong>${esc(d.name)}${node.ultimate ? ` <span class="tt-ult">${esc(str("ultimate"))}</span>` : ""}</strong>
      <div class="small muted tt-head-meta">${root.ABScale && root.ABScale.tagHtml ? root.ABScale.tagHtml(d) : ""}<span class="tt-head-type">${esc(d.type)}${mana}${cd}</span></div>
      <div class="small ${unlocked ? "good" : "muted"}">${esc(head)}</div>
      ${root.ABGen && root.ABGen.detailHtml ? root.ABGen.detailHtml(e, d, unlocked) : ""}
    </div>
    <div class="tt-tip-wrap">
      <div class="detail-scroll tt-tip">
      ${paceBlock}${scaleLines.map((r) => `<p class="small ab-scale-line">${esc(r)}</p>`).join("")}
      ${sigLine ? `<div class="small tt-sigline">${esc(sigLine)}</div>` : ""}
        <div class="tt-tip-cur"><h4>${esc(curLab)}</h4>${curLines.map((r) => `<p class="small">${esc(r)}</p>`).join("")}</div>
        <div class="tt-tip-next"><h4>${esc(nextLab)}</h4>${nextLines.map((r) => `<p class="small">${esc(r)}</p>`).join("")}</div>
      </div>
      <div class="tt-tip-fade" aria-hidden="true"></div>
    </div>
    ${ultLine ? `<div class="small tt-ultline tt-ult-note">${esc(ultLine)}</div>` : ""}
  </div>`;
  }

  function attach(hooks) {
    H = hooks || null;
    if (!H || api.bound || typeof root.ABBus === "undefined") return;
    api.bound = true;
    root.ABBus.on("combat:hit", onHit);
    root.ABBus.on("combat:playerHurt", onHurt);
    root.ABBus.on("combat:killed", onKilled);
  }
  function hooks() { return H; }
  function now() { return clock; }

  Object.assign(api, {
    data, supports, active, fresh, totalPoints, spentPoints, freePoints, canSpend, spend, unspend, resetFree, derive,
    markFreshItem, gearNode, gearBlocked, gearLevel, gearNote, itemRollLevel, itemSkillEligible, itemModsEligible, rerouteMods, rerouteAffix, freshSkillAffix, finishSkillRolls,
    nodeRank, isHeld, isUltId, ultNodes, ultOf, ultKind, normalizePicks, markFoe, sigStacks, sigBoost, damagePct, areaPct, statBonus, betweenCount, bandPoints, bandMul, bandSeparate, treeDef, treeOfSkill,
    registerTree, replaceTree, sheetMods, postSheet, dexCore, coreStatName, wrapCast, scalingOf, treeMul, skillMul, volleyOf, projectileCount, preDamage, tick, clearWorld,
    migratePlayer, migrateSave, act, panelHtml, detailHtml, layoutBoard, previewOpen, previewClose, previewState: pvState, attach, kit, kitOf, kitFor, kitsOf, ownerClass,
    // kit tools
    tools: { hooks, now, str, skillDef, rankOf, hasBuff, getBuff, addBuff, treeOfSkill, treeMul, skillMul, scaled, withMul,
      angTo, aimPoint, pickTarget, near, hit, burst, still, isStill, pool, pending, pools, behaviors: BEHAVIORS, withSkill, markFoe, sigStacks, fillParams },
    _pools: pools, _pending: pending, _kits: kits
  });
  Object.assign(api, { coreHitMul, bucket, coreOn, coreStatMul, coreStat, crossFrac, coreEstimate, coreText, dmgFactors, alwaysLedger, bandNow, bandBorrowed, procMul, basicHitMul, procRefHit, missingLifeBonus, slotSplit, coreSkillPct, coreSkillMul, campaignSkillBlend });
  Object.assign(api, { cpNode, cpRank, allNodes, classPassiveOf }); // v92u class passives
  Object.assign(api, { bonusLine, statText, bandLineVars, nextNode, fmtMul, rankLines }); // v90e: used by js/ab-skilltip.js (v92b: rankLines also for tests)
  root.ABTree = api;

  // ---- Cinder Warden kit (v81t behavior, unchanged) --------------------------
  (function () {
    let fbCount = 0, heartCount = 0, deathTokens = 6, lastBastion = false;
    const replyAt = new WeakMap();
    function hookPull(e, d2) {
      const up = (data("cinder_warden").upgrades || {}).kiln_hook; if (!up || !H.knock) return;
      const p = e.player, rng = d2.params.range || 1.7, arc = d2.params.arc || 1;
      for (const m of e.world.monsters) {
        if (m.dead || m.boss) continue;
        const dist = Math.hypot(m.x - p.x, m.y - p.y); if (dist > rng + (m.radius || 0.3) || dist < 0.6) continue;
        if (Math.abs(angTo(p, m)) > arc / 2) continue;
        const k = Math.min(up.pull || 0.9, dist - 0.55);
        H.knock(e.world, m, -(m.x - p.x) / dist * k, -(m.y - p.y) / dist * k);
      }
    }
    function avatar(e, d2) {
      const p = e.player, pr = d2.params;
      addBuff(p, { id: d2.id, name: d2.name, remaining: pr.duration || 12, mods: { ias: pr.ias || 40 } });
      e.toasts.push({ text: d2.name + "!", t: 1.6, kind: "good" });
      const KF = window.ABKilnFlame; /* v92e: blue when the Kilnborn flame art is on (colours only, in data/kilnflame.json ringColors) */
      e.effects.push({ type: "ring", x: p.x, y: p.y, radius: 2.4, t: 0.6, max: 0.6, color: KF ? KF.color("outer", "#ff7a2a") : "#ff7a2a" });
      e.effects.push({ type: "ring", x: p.x, y: p.y, radius: 1.4, t: 0.45, max: 0.45, color: KF ? KF.color("inner", "#ffd27a") : "#ffd27a" });
      H.particles(e, p.x, p.y, KF ? KF.color("particle", "#ff8a3d") : "#ff8a3d", 18, "fire");
      api.avatarCasts = (api.avatarCasts || 0) + 1;
      H.recalc();
    }
    function slag(e, d2, rank) {
      const pr = d2.params, tgt = pickTarget(e, pr.range || 7.5), aim = tgt ? { x: tgt.x, y: tgt.y, target: tgt } : aimPoint(e, pr.range || 7.5), tx = aim.x, ty = aim.y;
      if (tgt) e.player.facing = Math.atan2(ty - e.player.y, tx - e.player.x);
      const rad = Array.isArray(pr.radius) ? pr.radius[0] : pr.radius || 1.7;
      const [lo, hi] = H.te(pr.fire, rank);
      const rock = (x, y, k) => {
        let sum = 0, n = 0;
        for (const m of near(e, x, y, rad)) {
          const f = H.fire(e, lo, hi) * k; sum += f; n++;
          const spkt = { fire: f, kind: "spell", source: "player", canMiss: false, canCrit: true, canLeech: true, skill: api.curSkill || null, tag: "slag" };
          H.apply(e, m, root.abSpellOffElem ? root.abSpellOffElem(e, d2, spkt, k) : spkt);
        }
        const avg = n ? sum / n : H.fire(e, lo, hi) * k;
        pool({ x: x, y: y, r: rad, t: pr.poolSeconds || 4, every: pr.poolTick || 0.5, tick: pr.poolTick || 0.5, dmg: avg * (pr.poolPct || 25) / 100, el: "fire", tag: "slag" });
        e.effects.push({ type: "ring", x: x, y: y, radius: rad, t: 0.4, max: 0.4, color: "#ff6a2a" });
        if (root.ABSkillFx && root.ABSkillFx.spawnTargetedFx) root.ABSkillFx.spawnTargetedFx(e, "slag_rain", x, y, rad);
        H.particles(e, x, y, "#ff7a3c", 14, "fire");
        api.slagRocks = (api.slagRocks || 0) + 1;
      };
      rock(tx, ty, 1);
      // v84v: a unique's extra rocks (slag_rock) land on the nearest other foes outside the first burst, else on the same spot
      // for sameTargetPct % damage (data/unique-effects.json via the item's effect numbers).
      const more = Math.max(0, Math.floor(gearFx(e.player, "slag_rock", "rocks")));
      if (more > 0) {
        const p = e.player, rng = pr.range || 7.5, same = gearFxMax(p, "slag_rock", "sameTargetPct");
        const used = [[tx, ty]];
        for (let i = 0; i < more; i++) {
          const cand = (e.world.monsters || []).filter((m) => !m.dead && !m.friendly && Math.hypot(m.x - p.x, m.y - p.y) <= rng + (m.radius || 0.3)
            && used.every(([ux, uy]) => Math.hypot(m.x - ux, m.y - uy) > rad))
            .sort((a, b) => Math.hypot(a.x - tx, a.y - ty) - Math.hypot(b.x - tx, b.y - ty));
          if (cand.length) { rock(cand[0].x, cand[0].y, 1); used.push([cand[0].x, cand[0].y]); api.slagSpread = (api.slagSpread || 0) + 1; }
          else { rock(tx, ty, (same != null ? same : 50) / 100); api.slagSame = (api.slagSame || 0) + 1; }
        }
      }
      api.slagCasts = (api.slagCasts || 0) + 1;
    }
    function bulwark(e, d2, rank) {
      const p = e.player, pr = d2.params, cost = Math.max(0, Math.min(p.hp - 1, p.hp * (pr.lifePct || 20) / 100));
      p.hp -= cost;
      const shield = cost * (pr.shieldMul != null ? pr.shieldMul : 1); /* v90w: shield = life paid (shieldMul 1) */
      p.buffs = (p.buffs || []).filter((b) => b.id !== "iron_spent"); /* v90w: casting again clears Iron Spent */
      addBuff(p, { id: d2.id, name: d2.name, remaining: pr.duration || 8, absorb: shield, absorbMax: shield, defensePct: pr.defensePct || 0, mods: {} });
      api._bfiUp = true;
      e.toasts.push({ text: d2.name + " " + Math.round(shield), t: 1.4, kind: "good" });
      /* v90p: the flat orange cast ring only without skill fx; the blood-to-plate effect (js/ab-skillfx.js bloodplate) replaces it */
      if (!(root.ABSkillFx && root.ABSkillFx.ready && root.ABSkillFx.ready())) e.effects.push({ type: "ring", x: p.x, y: p.y, radius: 1.2, t: 0.4, max: 0.4, color: "#ffb36b" });
      H.recalc();
    }
    // v92b (Scott pt1640u): Iron Tithe. Each cast adds shieldPct% of max life to one shield (up to capPct%) and renews its duration; the Focus cost is
    // in data/genspend.json (economy.flat.skills.iron_tithe), no cooldown. A cast while the shield is already full is refused before it costs anything.
    function titheCap(e, pr) { return ((e.sheet && e.sheet.life) || e.player.hp || 0) * (pr.capPct || 24) / 100; }
    function tithe(e, d2) {
      const p = e.player, pr = d2.params || {}, life = (e.sheet && e.sheet.life) || p.hp || 0;
      const add = life * (pr.shieldPct || 6) / 100, cap = titheCap(e, pr), b = getBuff(p, d2.id), now = b && b.absorb > 0 ? b.absorb : 0, nv = Math.min(cap, now + add);
      if (b) { b.absorb = nv; b.absorbMax = cap; b.remaining = pr.duration || 6; }
      else addBuff(p, { id: d2.id, name: d2.name, remaining: pr.duration || 6, absorb: nv, absorbMax: cap, mods: {} });
      api.titheCasts = (api.titheCasts || 0) + 1; api.titheGranted = (api.titheGranted || 0) + (nv - now);
      e.toasts.push({ text: d2.name + " " + Math.round(nv), t: 1.0, kind: "good" });
      /* v93i (Scott pt1702u): the flat legacy cast ring stacked up on every recast around the painted shell; skipped while the painted shell is on (titheShell.legacyCastRing) */
      if (!(root.ABSkillFx && root.ABSkillFx.tithePainted && root.ABSkillFx.tithePainted())) e.effects.push({ type: "ring", x: p.x, y: p.y, radius: 1.0, t: 0.35, max: 0.35, color: "#e8c890" });
      if (H.recalc) H.recalc();
    }
    function titheFull(e) {
      const d2 = skillDef("iron_tithe"), b = d2 && getBuff(e.player, "iron_tithe"); if (!d2 || !b || !e.sheet) return false;
      return b.absorb >= titheCap(e, d2.params || {}) - 0.5;
    }
    api.titheFull = titheFull;
    // the cast gate lives in ab-ttpc.js (castBlock); wrapped here at runtime so that file is untouched
    function installTitheBlock() {
      const T = root.ABTtpc; if (!T || !T.castBlock) return false; if (T._titheBlock) return true;
      const orig = T.castBlock;
      T.castBlock = function (e, id) {
        if (id === "iron_tithe" && e && e.player && titheFull(e)) return ((skillDef("iron_tithe") || {}).params || {}).fullText || "Shield full.";
        return orig.apply(this, arguments);
      };
      T._titheBlock = true; return true;
    }
    if (!installTitheBlock() && root.addEventListener) root.addEventListener("load", installTitheBlock);
    api.installTitheBlock = installTitheBlock;
    function freeBloom(e, radiusMul, why) {
      // r15 (v84n: no pick pairs now, both are owned): the free blooms (Last Ember, Drowned Furnace) still use its tree rank.
      const p = e.player, bloom = skillDef("cinder_bloom"), t = treeOfSkill(p, "cinder_bloom");
      const r = rankOf(e, "cinder_bloom") || (t ? nodeRank(t.nodes.find((n) => n.skill === "cinder_bloom"), p.tree.pts[t.id] || 0) : 0);
      if (!bloom || r <= 0 || !t) return;
      const { mul, area } = treeMul(p, t);
      const d2 = scaled(bloom, mul, area * radiusMul * bloomAreaMul(p));
      /* v90j3: free bloom (Drowned Furnace / Last Ember) used to call H.nova only, which draws Fi's flat orange ring
         and skips ABSkillFx. Pass _fxScale so the painted Cinder Bloom art is used at freeBloomRadiusMul (1.5). */
      d2._fxScale = radiusMul;
      const F = (typeof window !== "undefined") && window.ABSkillFx;
      const k0 = F && F.pre && F.pre(e, d2);
      try { withMul(mul, () => H.nova(e, d2, r)); }
      finally { if (k0 && F && F.post) F.post(e, d2, r, k0); }
      api.freeBlooms = (api.freeBlooms || 0) + 1;
      if (why === "heart") api.heartBlooms = (api.heartBlooms || 0) + 1;
    }
    function bastionLow(e) {
      const r = rankOf(e, "unbroken_bastion"); if (r <= 0 || !e.sheet) return false;
      return e.player.hp > 0 && e.player.hp / Math.max(1, e.sheet.life) < skillDef("unbroken_bastion").params.lowLifePct / 100;
    }
    api.bastionLow = bastionLow;

    function ashWard(e, d2, rank) {
      const p = e.player, pr = d2.params || {}, sh = e.sheet || {};
      const wc = root.ABWard && pr.absorbPct ? root.ABWard.calc(d2, rank, sh) : null;
      const shield = wc ? wc.amount : (H.J ? H.J(pr.absorb, rank) : (pr.absorb && pr.absorb[0] || 14)) + (sh.ene || 0) * (pr.absorbPerEnergy || 0);
      const resist = ((pr.perRank && pr.perRank.fireResist) || 0) * rank;
      addBuff(p, { id: d2.id, name: d2.name, remaining: pr.duration || 8, absorb: shield, absorbMax: shield, mods: resist ? { fres: resist } : {} });
      e.toasts.push({ text: d2.name + " " + Math.round(shield), t: 1.4, kind: "good" });
      e.effects.push({ type: "ring", x: p.x, y: p.y, radius: 1.2, t: 0.4, max: 0.4, color: "#ffb36b" });
      if (H.recalc) H.recalc();
    }
    kit("cinder_warden", {
      buffs: ["avatar_of_the_kiln", "life_spite_bulwark", "bastion_rage", "shield_down", "iron_spent", "iron_tithe"],
      sheetMods(p, m) {
        const up = (data("cinder_warden").upgrades || {}).ash_skin;
        const r = (p.skills && p.skills.ash_skin) || 0;
        if (up && r > 0) m.allres = (m.allres || 0) + r * (up.allResPerRank || 0);
      },
      postSheet(p, sheet) {
        const bast = skillDef("unbroken_bastion"), r = (sheet.ranks && sheet.ranks.unbroken_bastion) || 0;
        if (bast && r > 0) {
          const pr = bast.params, flat = (sheet.defense || 0) * ((window.ABUltToggle ? ABUltToggle.val("unbroken_bastion", "armorPct", pr.armorPct) : pr.armorPct) / 100) / (pr.armorPerDamage || 10);
          sheet.physMin += flat; sheet.physMax += flat; sheet.bastionFlat = Math.round(flat);
        }
      },
      castExtra(e, def, t) { return (t.id === "brand" && def.behavior === "melee" && hasBuff(e.player, "avatar_of_the_kiln")) ? { arc: Math.PI * 2 } : null; },
      behaviors: {
        tree_avatar: avatar, tree_slag: slag, tree_bulwark: bulwark, tree_tithe: tithe,
        ward(e, d2, rank, mul, raw) {
          if (d2.id !== "ash_ward") { if (raw) raw(e, d2, rank); return; }
          ashWard(e, d2, rank);
        }
      },
      afterCast(e, def, d2, t) {
        if (def.id === "kiln_hook" && !(root.ABTree && ABTree.r422)) hookPull(e, d2); /* r422: the new Kiln Hook reels foes itself */
        if (t.id === "ember" && def.type === "active" && def.id !== "ash_ward") {
          const b = getBuff(e.player, "ash_ward"), pr = ((skillDef("ash_ward") || {}).params) || {};
          if (b && b.absorbMax && (pr.refreshOnCastPct || 0) > 0) {
            b.absorb = Math.min(b.absorbMax, (b.absorb || 0) + b.absorbMax * pr.refreshOnCastPct / 100);
            api.wardRefreshes = (api.wardRefreshes || 0) + 1;
          }
        }
        if (t.id === "ember" && def.type === "active" && rankOf(e, "heart_of_the_sunken_kiln") > 0) {
          const hp = skillDef("heart_of_the_sunken_kiln").params;
          // v90n: generator casts (Cinder Spark and any genspend generator) do not count toward everyNthCast; params.generatorsCount true = old rule.
          if (hp.generatorsCount === false && root.ABGen && root.ABGen.isGen && root.ABGen.isGen(def.id)) return;
          heartCount += 1;
          if (heartCount % (hp.everyNthCast || 3) === 0) freeBloom(e, window.ABUltToggle ? ABUltToggle.val("heart_of_the_sunken_kiln", "freeBloomRadiusMul", hp.freeBloomRadiusMul || 1.5) : (hp.freeBloomRadiusMul || 1.5), "heart");
        }
      },
      preDamage(e, target, a) {
        if (a.fire > 0 || (e.sheet && e.sheet._elemConv && e.sheet._elemConv.to === "fire" && a[e.sheet._elemConv.from] > 0)) target._abBurnAt = clock;
        const emberSw = root.ABTreeElem && ABTreeElem.swapTree ? ABTreeElem.swapTree(e.player, "ember") : null;
        if (emberSw) {
          const es = emberSw.to, ed = skillDef("ash_detonation");
          const windowSec = (ed && ed.params && ed.params.burnWindow) || 2.5;
          if (a[es] > 0 && !a._r442Tick && a.kind !== "dot" && a.kind !== "thorns") {
            /* All damage converted from this tree, plus any other damage of its new element, enables Ash Detonation. */
            target._r442Ash = { el: es, at: clock, sec: windowSec };
          }
        }
        if (a.kind === "attack" && rankOf(e, "forgebreaker") > 0) {
          const fp = skillDef("forgebreaker").params;
          fbCount += 1;
          if (fbCount % (fp.everyNth || 4) === 0) { a.forceCrit = true; api.forgeCrits = (api.forgeCrits || 0) + 1; }
          target._fbT = fp.armorBreakSec || 4; target._fbMul = 1 - (fp.armorBreakPct || 15) / 100;
        }
        if (rankOf(e, "heart_of_the_sunken_kiln") > 0) {
          const hp = skillDef("heart_of_the_sunken_kiln").params;
          const hk = (window.ABUltToggle ? ABUltToggle.f("heart_of_the_sunken_kiln") : 1), hfc = hp.fireCritMult || 1.75; const hfrom = Math.min(hfc, (e.sheet && e.sheet.critMult) || 1.5); a.fireCritMult = hk >= 1 ? hfc : hfrom + (hfc - hfrom) * hk; /* ramps from the hero's own crit multiplier up to the printed one */ a.fireResIgnore = (hp.fireResistIgnore || 25) * hk;
        }
        const lc = rankOf(e, "living_coal");
        if (lc > 0 && a.kind === "spell" && sigStacks(target, "ember") > 0) {
          const lcp = ((skillDef("living_coal") || {}).params) || {};
          const pct = (lcp.kindledSpellPct || 0) + (lcp.kindledSpellPctPerRank || 0) * lc;
          if (pct > 0) bucket(a, "pool", 1 + pct / 100); /* v90r: Living Coal kindled % (pool in the core model, same multiply otherwise) */
        }
      },
      onHit(ev, e) {
        const hdr = rankOf(e, "heat_draw");
        if (hdr > 0 && ev.kind === "spell" && ev.amount > 0 && ev.target && e.sheet) {
          const stacks = sigStacks(ev.target, "ember");
          if (stacks > 0) {
            const hp = ((skillDef("heat_draw") || {}).params) || {};
            const mana = (hp.manaOnKindled || 0) + (hp.manaOnKindledPerStack || 0) * stacks + (hp.manaOnKindledPerRank || 0) * hdr;
            if (mana > 0) { const gm = root.ABGen && root.ABGen.give ? root.ABGen.give(e, mana, "heat") : mana; e.player.mana = Math.min(e.sheet.mana, (e.player.mana || 0) + gm); api.heatDrawMana = (api.heatDrawMana || 0) + gm; }
          }
        }
        if (ev.kind === "attack" && hasBuff(e.player, "avatar_of_the_kiln")) {
          const pr = skillDef("avatar_of_the_kiln").params, t = ev.target, amt = ev.amount * (pr.splashPct || 35) / 100 / (coreOn() && ev.crit ? ((e.sheet && e.sheet.critMult) || 1) : 1);
          if (!t || amt < 1) return;
          for (const m of near(e, t.x, t.y, pr.splashRadius || 1.6, t)) H.apply(e, m, root.ABTreeElem && ABTreeElem.swapSkill && ABTreeElem.swapSkill(e.player, "avatar_of_the_kiln") ? { fire: amt, kind: "spell", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: "splash", skill: "avatar_of_the_kiln" } : { fire: amt, kind: "spell", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: "splash" });
          api.splashes = (api.splashes || 0) + 1;
          H.particles(e, t.x, t.y, "#ffa04a", 4, "fire");
        }
      },
      onHurt(ev, e) {
        const src = ev.source, r = rankOf(e, "iron_reply");
        if (r <= 0 || !src || src.dead || ev.kind !== "attack" || !(ev.amount > 0) || src === e.player) return;
        const pr = skillDef("iron_reply").params, last = replyAt.get(src);
        if (last != null && clock - last < (pr.icd || 0.35)) return;
        replyAt.set(src, clock);
        const mul = skillMul(e.player, "iron_reply").mul;
        const pct = (pr.armorPct || 12) + (pr.armorPctPerRank || 0) * (r - 1);
        let dmg = (e.sheet.defense || 0) * pct / 100 * mul;
        if (bastionLow(e)) dmg *= (window.ABUltToggle ? ABUltToggle.val("unbroken_bastion", "lowLifeReplyMul", skillDef("unbroken_bastion").params.lowLifeReplyMul || 2) : (skillDef("unbroken_bastion").params.lowLifeReplyMul || 2));
        if (dmg < 1) return;
        H.apply(e, src, { phys: dmg, kind: "thorns", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: "iron_reply" });
        api.replies = (api.replies || 0) + 1;
      },
      onKilled(ev, e) {
        const t = ev.target, r = rankOf(e, "ash_detonation"); if (r <= 0) return;
        const pr = skillDef("ash_detonation").params;
        const ashSw = root.ABTreeElem && ABTreeElem.swapTree ? ABTreeElem.swapTree(e.player, "ember") : null;
        if (ashSw) {
          const ash = t._r442Ash, el = ashSw.to;
          const recent = ash && ash.el === el && clock - ash.at <= (pr.burnWindow || 2.5);
          if (!(recent || ABTreeElem.hasStatus(e, t, el)) || deathTokens < 1) return;
        } else if (t._abBurnAt == null || clock - t._abBurnAt > (pr.burnWindow || 2.5) || deathTokens < 1) return;
        deathTokens -= 1;
        const mul = skillMul(e.player, "ash_detonation").mul;
        const stacks = sigStacks(t, "ember"), consume = (pr.sigConsume || 0) * stacks;
        const dmg = (t.maxHp || 30) * (pr.deathPctMaxHp || 12) / 100 * mul * (1 + consume / 100), rad = pr.deathRadius || 1.5;
        for (const m of near(e, t.x, t.y, rad, t)) H.apply(e, m, ashSw ? { [ashSw.from]: dmg, kind: "spell", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: "detonation", skill: "ash_detonation" } : { fire: dmg, kind: "spell", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: "detonation" });
        e.effects.push({ type: "ring", x: t.x, y: t.y, radius: rad, t: 0.3, max: 0.3, color: "#ff8a3d" });
        H.particles(e, t.x, t.y, "#ff8a3d", 8, "fire");
        api.detonations = (api.detonations || 0) + 1;
      },
      tick(e, dt, freeze) {
        const p = e.player, adp = (skillDef("ash_detonation") || { params: {} }).params.deathCapPerSec || 6;
        deathTokens = Math.min(adp, deathTokens + dt * adp);
        for (const m of (e.world && e.world.monsters) || []) if (m._fbT > 0) m._fbT -= dt;
        // Last Ember: Ash Ward bursts when it breaks or runs out (checked before buffs expire).
        if (rankOf(e, "ash_detonation") > 0) for (const b of p.buffs || []) {
          if (b.id !== "ash_ward" || b._abBurst) continue;
          if ((b.absorb != null && b.absorb <= 0) || b.remaining - dt <= 0) { b._abBurst = true; freeBloom(e, 1, "ward"); api.wardBursts = (api.wardBursts || 0) + 1; }
        }
        // v90w: Blood for Iron ended (time or shield broken): Iron Spent, -dropPct % Defense for dropSec s. A new cast clears it.
        if (api._bfiUp && !getBuff(p, "life_spite_bulwark")) {
          api._bfiUp = false; const bp = (skillDef("life_spite_bulwark") || { params: {} }).params;
          if (bp.dropPct > 0 && bp.dropSec > 0) { addBuff(p, { id: "iron_spent", name: str("ironSpent") || "Iron Spent", remaining: bp.dropSec, debuff: true, defensePct: bp.dropPct, mods: {} }); api.ironSpents = (api.ironSpents || 0) + 1; }
          H.recalc();
        }
        // The Wall That Burns: low-life rage.
        if (coreOn() && (root.__benchLowLife || T_().coreBenchLowLife) && e.sheet && e.sheet.life > 0) { /* bench only: pin life under 40% (The Wall That Burns) even in god mode */
          if (p.hp > e.sheet.life * 0.35) p.hp = e.sheet.life * 0.35;
        }
        const low = bastionLow(e);
        if (low !== lastBastion) {
          lastBastion = low;
          p.buffs = (p.buffs || []).filter((b) => b.id !== "bastion_rage");
          if (low) { const bd = skillDef("unbroken_bastion"); p.buffs.push({ id: "bastion_rage", name: (bd && bd.name) || "The Wall That Burns", remaining: 1e9, mods: { ias: (window.ABUltToggle ? ABUltToggle.val("unbroken_bastion", "lowLifeIas", (bd && bd.params && bd.params.lowLifeIas) || 100) : ((bd && bd.params && bd.params.lowLifeIas) || 100)) } }); }
          H.recalc();
        }
        if (!freeze && hasBuff(p, "avatar_of_the_kiln")) {
          api._auraT = (api._auraT || 0) - dt;
          if (api._auraT <= 0) { api._auraT = 0.45; const KF = window.ABKilnFlame; e.effects.push({ type: "ring", x: p.x, y: p.y, radius: 0.95, t: 0.4, max: 0.4, color: KF ? KF.color("outer", "#ff8a3d") : "#ff8a3d" }); H.particles(e, p.x, p.y, KF ? KF.color("particle", "#ffb067") : "#ffb067", 3, "fire"); }
        }
      }
    });
  })();
})(typeof window !== "undefined" ? window : self);
