// v88x-uniques (Scott approved Dec 4 2026, t1143u): the TTPC-120 batch.
// 5 class weapons (Kiln's Due, Mereheart, Rowmother, The Unspent Cut, The Unrung) and 10 regular uniques
// (Echo Palms, Sunderwrists, Waker's Wraps, Open Palms, Firstblow Targe, The Standing Tower, Feintboard,
// Graven Debt, Splitreed, Deferred Coil). Definitions + every tuning number: data/uniques-ttpc120.json.
//
// Hooks (small patches in index.html call into here):
//   nn()                 poolBlock: class weapons never join a normal unique pool
//   es()                 copies classWeapon / classId / powerBudgetExempt / reqStr / reqDex onto the item
//   rift boss death      convertBossDrops: T30+ rift bosses, convertPct % of their uniques -> class weapon
//   Wl()                 onProjectileHit: Splitreed
//   Di()                 blocksCheat: always false since r339 (Kiln's Due no longer blocks cheat-death)
//   pa() / abEquipWhy()  classWhy: class requirement (holds even with "ignore requirements")
//   ct()                 dropSfx: class weapon drop sound
//   Cl()                 stunned: Graven Debt overflow
//   Qs()                 castBlock: stunned, life tithe, skill speed, dash/step windows
// js/ab-tree-stalker.js asks noVanish / noHideStrike (Rowmother). js/ab-flasks.js asks flaskMul.
(function (root) {
  "use strict";

  var CW = ["kilns_due", "mereheart", "rowmother", "unspent_cut", "unrung"];
  var REG = ["echo_palms", "sunderwrists", "wakers_wraps", "open_palms", "firstblow_targe", "standing_tower", "feintboard", "graven_debt", "splitreed", "deferred_coil", "ashen_ember_tithe"];
  var ALL = CW.concat(REG);
  var DMG = ["phys", "fire", "cold", "light", "poison", "holy", "magic"];
  var PROC = { effect: 1, thorns: 1, dot: 1, lava: 1, explode: 1 };
  var DASH = { sear_step: 1, glass_step: 1, salt_feint: 1, vanish: 1 };

  var dbg = { hits: 0, err: null };
  var stats = { echoes: 0, bites: 0, shreds: 0, breaks: 0, wakes: 0, slams: 0, firstblows: 0, revenges: 0, feints: 0, dumps: 0, stuns: 0, deferred: 0, splits: 0, servantEchoes: 0, lightning: 0, converted: 0, tithes: 0, cheatBlocked: 0, castBlocked: 0, dealtBoosts: 0, takenExtra: 0,
    /* v90d capstones */ coalWards: 0, coalSoaked: 0, mereKeeps: 0, snares: 0, snareSaved: 0, veinCloses: 0, humMana: 0, kdCleaves: 0, kdCleaveDmg: 0 };
  var S = {
    pending: [],      // delayed effects {t, fn}
    pools: [],        // rowmother ground {x,y,r,t,tick,every,dmg}
    deferred: [],     // deferred coil {left, perSec}
    bites: [],        // rowmother bites {t, target, dmg}
    lastWorld: null,
    still: 0,
    lastPos: null,
    fightLast: -1e9,
    firstblowArmed: true,
    stepT: 0,         // Waker's Wraps window
    feintT: 0,        // Feintboard window
    swingCount: 0,
    dumpCount: 0,
    bank: 0,
    stunT: 0,
    palmsSpentT: 0,
    wakeConsumed: false,
    wardAmt: 0,       // v90d Banked Coal ward left
    wardT: 0,
    coalCd: 0
  };

  function D() { return root.ASHBOUND_DATA || {}; }
  function data() { return D().ttpc || {}; }
  function R() { return data().rules || {}; }
  /* r369b: "Devoured its twin" reaches the TTPC-120 class weapons and regulars, whose combat reads these rules (not the item's
     resolved numbers). While the worn item of that id is Devoured, its own effect's strength numbers are multiplied by its
     devour multiplier (costs are divided, so a cost gets lighter). Raw rules when nothing is devoured. */
  var DEV_UP = ["skillSpeedPct", "jumpPct", "lingerPct", "servantEchoPct", "playerEchoPct", "bitePct", "groundTickPct", "cleavePct",
    "perStackPct", "breakBonusPct", "maxBonusPct", "perDefensePct", "slamPct", "reducePct", "revengePct", "cutPct", "bankPct", "splitPct", "sharePct",
    "linkCutSec", "critMult", "windowSec", "lingerSec", "briarSec", "jumps", "slamDefensePct", "redirectPct"];
  var DEV_DOWN = ["lifeCostPct", "lifeTithePct"];
  function wornDevourMul(id) {
    try {
      var SS = root.ABSoulSteal; if (!SS || !SS.devourMul) return 1;
      var st = root.ASHBOUND && root.ASHBOUND.state, p = st && st.player; if (!p) return 1;
      var it = W(p)[id]; if (!it || it.uniqueId !== id) return 1;
      var m = SS.devourMul(it); return m > 1 ? m : 1;
    } catch (e) { return 1; }
  }
  function T(id, item) {
    var c = ((R().items || {})[id]) || {};
    var m = 1;
    if (item) { try { var SS = root.ABSoulSteal; if (SS && SS.devourMul && item.uniqueId === id && !item.soulProxy) m = SS.devourMul(item); } catch (e) { m = 1; } }
    else m = wornDevourMul(id);
    if (!(m > 1)) return c;
    var o = Object.assign({}, c), r1 = function (v) { return Math.round(v * 10) / 10; };
    DEV_UP.forEach(function (k) { if (typeof o[k] === "number") o[k] = r1(o[k] * m); });
    DEV_DOWN.forEach(function (k) { if (typeof o[k] === "number") o[k] = r1(o[k] / m); });
    /* lightning jumps whole foes only (loop j < jumps): print and run the same whole count */
    if (typeof o.jumps === "number") o.jumps = Math.ceil(o.jumps);
    o._devour = m;
    return o;
  }
  function TX() { return R().text || {}; }
  function on() { return R().enabled !== false && !!data().uniques; }
  function state() { return root.ASHBOUND && root.ASHBOUND.state || null; }
  function defs() { return data().uniques || []; }
  function defOf(id) { var l = D().uniques || []; for (var i = 0; i < l.length; i++) if (l[i] && l[i].id === id) return l[i]; return null; }
  function isClassWeaponId(id) { return CW.indexOf(id) >= 0; }
  function isClassWeaponItem(it) {
    if (!it) return false;
    if (it.classWeapon) return true;
    var d = it.uniqueId ? defOf(it.uniqueId) : null;
    return !!(d && d.classWeapon);
  }

  // ---- worn items ---------------------------------------------------------
  /* v90n: an item only counts when it is ACTIVE: the sheet leaves a worn item out when its level / Strength / Dexterity
     requirement is not met (index.html Re), and sheet.activeUids lists the ones it kept. Worn-but-inactive class weapons give
     no bonus and no cost. Knob: data/uniques-ttpc120.json rules.requireActive (default true). Without a sheet list (virtual players) everything worn counts. */
  function isActive(p, it) {
    var st = root.ASHBOUND && root.ASHBOUND.state, sh = st && st.player === p ? st.sheet : null;
    if (!sh || !Array.isArray(sh.activeUids) || R().requireActive === false) return true;
    return sh.activeUids.indexOf(it.uid) >= 0;
  }
  function worn(p) {
    var out = {}, eq = (p && p.equipment) || {}, k, it;
    for (k in eq) { it = eq[k]; if (it && it.uniqueId && ALL.indexOf(it.uniqueId) >= 0 && isActive(p, it)) { out[it.uniqueId] = it; } }
    return out;
  }
  var wornCache = { p: null, t: -1, map: {} };
  function W(p) {
    // No cache: equipping happens between frames and a stale map would hide a newly worn item.
    return worn(p);
  }
  function has(p, id) { return !!W(p)[id]; }

  // ---- v90d (TTPC-148): class weapon capstones -------------------------------------------------
  // Each class weapon carries a fixed named capstone (uniques[].capstone in data/uniques-ttpc120.json; card text from the
  // cw_* types in data/unique-effects.json, which ABEffects shows like an Ashen capstone but never fires). The mechanics are here:
  //   Banked Coal (Kiln's Due)      onHurt: below lowLifePct life -> a ward soaks wardPct of max life for wardSec, cdSec cooldown
  //   The Mere Keeps (Mereheart)    combat:friendlyHit that drops a servant: you heal healPct of max life, other servants servantHealPct
  //   Bramble Hold (Rowmother)      a bite bursting snares the foe for snareSec: slowed, and it deals lessDmgPct less damage to you
  //   Close the Vein (Unspent Cut)  combat:killed: heal healPct of max life, cdCutSec off every skill cooldown
  //   The Kept Hum (The Unrung)     each foe the Unrung lightning hits restores manaPct of max mana
  function capOf(id) { var d = defOf(id); return (d && d.capstone) || null; }
  function cwCap(p, id) { var w = W(p)[id]; if (!w || R().capstones === false) return null; var c = capOf(id); return c && (w.tier === "mythical" || !w.tier) ? c : null; }
  function maxLife(e) { return (e && e.sheet && e.sheet.life) || (e && e.player && e.player.hp) || 0; }
  function heal(e, amt, color) {
    var p = e.player, L = maxLife(e); if (!(amt > 0) || !p || p.hp <= 0) return 0;
    amt = amt * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1); /* r463 N-GlobalHealCut */
    var got = Math.max(0, Math.min(L, p.hp + amt) - p.hp); p.hp += got;
    if (got >= 1) floats(e, p.x, p.y, "+" + Math.round(got), color || "#9ddea0");
    return got;
  }

  // ---- percent scaling (v88v blend) ------------------------------------------
  function pctRule(type) {
    var pb = D().powerBudget || {}, sig = pb.signatureEffects || {}, pc = sig.percent || {};
    if (pc.enabled === false) return null;
    return (pc.types || {})[type] || null;
  }
  function ilvlMul(ilvl) {
    var pb = D().powerBudget || {}, pc = ((pb.signatureEffects || {}).percent) || {};
    var lo = pc.lowIlvl == null ? 1 : pc.lowIlvl, hi = pc.fullIlvl == null ? 50 : pc.fullIlvl, low = pc.lowMul == null ? 0.35 : pc.lowMul, l = ilvl || 1, t;
    if (hi <= lo) t = l >= hi ? 1 : 0; else t = Math.max(0, Math.min(1, (l - lo) / (hi - lo)));
    return low + (1 - low) * t;
  }
  // Scaled percent for a worn TTPC item. Falls back to the fallback when the type has no percent rule.
  function pctOf(item, type, fallback) {
    var rule = pctRule(type), base = rule && typeof rule.pct === "number" ? rule.pct : fallback;
    var pb = D().powerBudget || {}, pc = ((pb.signatureEffects || {}).percent) || {};
    var fam = (pc.familyMul || {})[item && item.ashen ? "ashen" : "unique"]; if (fam == null) fam = 1;
    var v = base * fam * ilvlMul(item && item.ilvl);
    if (pc.maxPct != null) v = Math.min(v, pc.maxPct);
    /* r369b: Devoured its twin empowers the item's own effect in combat too (pctOf reads the budget rule, not resolved numbers) */
    try { var dm = item && !item.soulProxy && root.ABSoulSteal && ABSoulSteal.devourMul ? ABSoulSteal.devourMul(item) : 1; if (dm > 1) v = Math.round(v * dm * 10) / 10; } catch (e) {}
    return v;
  }
  function weaponHit(e) {
    var sh = (e && e.sheet) || {}, w = ((+sh.physMin || 0) + (+sh.physMax || 0)) / 2;
    w += ((+sh.fireMin || 0) + (+sh.fireMax || 0)) / 2 + ((+sh.coldMin || 0) + (+sh.coldMax || 0)) / 2 + ((+sh.lightMin || 0) + (+sh.lightMax || 0)) / 2 + ((+sh.poisonMin || 0) + (+sh.poisonMax || 0)) / 2;
    return Math.max(0, w);
  }

  // ---- damage helpers ---------------------------------------------------------
  function deal(e, m, packet) {
    if (!e || !m || m.dead || m.hp <= 0) return 0;
    var A = root.ASHBOUND; if (!A || !A.dealDamage) return 0;
    var r = A.dealDamage(e, m, packet);
    return (r && r.amount) || 0;
  }
  function procPacket(el, amt, tag) {
    var a = { kind: "effect", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: tag || "ttpc", ttpc: 1 };
    a[el || "phys"] = amt;
    return a;
  }
  /* r458: Rowmother bites and thorns deal their full amount as poison. */
  function rowmotherPacket(e, amt) {
    var pm = Math.max(0, (e.sheet && e.sheet.poisonMult) || 0);
    var a = procPacket("poison", amt / (1 + pm), "rowmother");
    a._directPoison = true;
    return a;
  }
  function ring(e, x, y, r, color) {
    if (e && e.effects) e.effects.push({ type: "ring", x: x, y: y, radius: r, t: 0.3, max: 0.3, color: color || "#fff6e0" });
  }
  function floats(e, x, y, text, color) {
    if (e && e.floats) e.floats.push({ x: x, y: y - 1, t: 0.9, text: text, color: color || "#fff" });
  }
  function near(e, x, y, r) {
    var out = [], ms = (e.world && e.world.monsters) || [];
    for (var i = 0; i < ms.length; i++) { var m = ms[i]; if (!m.dead && m.hp > 0 && Math.hypot(m.x - x, m.y - y) <= r + (m.radius || 0.3)) out.push(m); }
    return out;
  }
  function slam(e, x, y, r, dmg, tag, color) {
    var list = near(e, x, y, r), n = 0;
    for (var i = 0; i < list.length; i++) { deal(e, list[i], procPacket("phys", dmg, tag)); n++; }
    ring(e, x, y, r, color);
    stats.slams++;
    return n;
  }
  function later(t, fn) { S.pending.push({ t: t, fn: fn }); }

  // skill id of a hit: explicit a.skill, else the cast in progress
  function skillOf(a) { return (a && a.skill) || (root.ABTree && root.ABTree.curSkill) || null; }
  function allTrees() {
    var by = D().skillTreesByClass || {}, out = [], c;
    for (c in by) { var ts = (by[c] && by[c].trees) || []; for (var i = 0; i < ts.length; i++) out.push(ts[i]); }
    return out;
  }
  var treeMap = null;
  function treeOf(skill) {
    if (!treeMap) {
      treeMap = {};
      var trees = allTrees();
        for (var i = 0; i < trees.length; i++) {
          var nodes = (trees[i].nodes || []).concat((function(t){var c=t&&t.classPassive;return c?[{skill:(typeof c==='string'?c:c.skill),classPassive:true}]:[]})(trees[i])); /* v92u class passive */
          for (var j = 0; j < nodes.length; j++) if (nodes[j] && nodes[j].skill) treeMap[nodes[j].skill] = trees[i].id;
        }
    }
    return treeMap[skill] || null;
  }

  // ---- index.html hooks -------------------------------------------------------
  function poolBlock(def) { return on() && !!(def && (def.classWeapon || isClassWeaponId(def.id))); }

  function classWhy(player, it) {
    if (!on() || !it || !player) return "";
    var cid = it.classId, d = it.uniqueId ? defOf(it.uniqueId) : null;
    if (!cid && d) cid = d.classId;
    if (!cid || !(it.classWeapon || (d && d.classWeapon))) return "";
    if (player.classId === cid) return "";
    var names = R().classNames || {};
    return String(TX().classReqBad || "Only a {class} can wield this.").replace("{class}", names[cid] || cid);
  }

  // r339 (TTPC-339, Scott t2288u Dec 24 2026): class weapons never block death saves / cheat-death any more.
  // Kiln's Due used to stop Last Coal and the other "Last ..." passives; that Cost is removed. Kept as a
  // no-op so the death hook in index.html (Di) and older tests keep working.
  function blocksCheat(e) {
    return false;
  }

  function stunned(p) { return !!(p && S.stunT > 0); }

  function skillList(id) {
    var t = T(id), out = (t.extraSkills || []).slice(), trees = t.skillTrees || [], all = t.skills;
    if (all) return all.slice();
    var ts = allTrees();
      for (var i = 0; i < ts.length; i++) {
        if (trees.indexOf(ts[i].id) < 0) continue;
        var nodes = (ts[i].nodes || []).concat((function(t){var c=t&&t.classPassive;return c?[{skill:(typeof c==='string'?c:c.skill),classPassive:true}]:[]})(ts[i])); /* v92u class passive */
        for (var j = 0; j < nodes.length; j++) if (nodes[j] && nodes[j].skill && out.indexOf(nodes[j].skill) < 0) out.push(nodes[j].skill);
      }
    return out;
  }

  // Qs(): before a skill is cast. Returns a reason string to refuse, or "".
  function castBlock(e, skillId) {
    if (!on() || !e || !e.player) return "";
    var p = e.player;
    if (S.stunT > 0) { stats.castBlocked++; return "Stunned."; }
    return "";
  }

  // ---- v91z (Scott pt1636u): class weapon utility effects + life cost ----------------------
  function skillById(id) { var l = (root.ASHBOUND_DATA && ASHBOUND_DATA.skills) || []; for (var i = 0; i < l.length; i++) if (l[i] && l[i].id === id) return l[i]; return null; }
  function isGenSkill(id) { return !!(id && root.ABGen && ABGen.isGen && ABGen.isGen(id)); }
  /* life cost: rules.items[id].lifeCost = { pct, of: "current" | "max", focusFree } on any worn ttpc item (Unspent Cut, Ember Tithe).
     Every non-generator skill cast pays pct% of current life, never below 1 life; focusFree skills cost no Focus (costMul). */
  function lifeCostOf(p) { var w = W(p), best = null; for (var id in w) { var t0 = T(id), pc = +t0.lifeCostPct || 0; if (pc > 0 && (!best || pc > best.pct)) best = { pct: pc, of: t0.lifeCostOf || "current", focusFree: t0.lifeCostFocusFree !== false }; } return best; }
  /* v93l (Scott pt1708u): a worn item's rule for the toggle ultimate (Ember Tithe: skills cost life, so all Focus went to the toggle ult and it never ran out).
     rules.items[id]: ultMaxOnSec = it switches itself off after that many seconds on; ultRelockSec = wait after any switch-off (by hand, by Focus or by this limit).
     Read by js/ab-ulttoggle.js (tick, setOn, tipLine). null = no worn item has one. */
  function ultRule(p) { if (!on() || !p) return null; var w = W(p); for (var id in w) { var t = T(id), o = +t.ultMaxOnSec || 0, l = +t.ultRelockSec || 0; if (o > 0 || l > 0) return { onSec: o, lockSec: l, id: id, name: (w[id] && w[id].name) || id }; } return null; }
  function lifeCostApplies(id) { if (!id || isGenSkill(id)) return false; var d = skillById(id); return !(d && d.params && d.params.lifePct > 0); }
  function costMul(e, id) {
    var p = e && e.player; if (!on() || !p) return 1;
    var c = lifeCostOf(p); if (c && c.focusFree && lifeCostApplies(id)) return 0;
    var m = 1; if (has(p, "unrung") && !isGenSkill(id)) { var fp = +T("unrung").focusCostPct || 0; if (fp) m *= 1 + fp / 100; }
    return m;
  }
  function foesNear(e, x, y, r) { return ((e.world && e.world.monsters) || []).filter(function (m) { return m && !m.dead && m.hp > 0 && !m.friendly && Math.hypot(m.x - x, m.y - y) <= r; }); }
  function onCast(e, skillId) {
    dbg.casts = (dbg.casts || 0) + 1;
    var p = e.player, w = W(p), def = null;
    try { def = root.ABTree && ABTree.skillDef ? ABTree.skillDef(skillId) : null; } catch (x) { def = null; }
    var isDash = !!DASH[skillId] || !!(def && def.behavior === "dash");
    // v91z life cost (Unspent Cut, Ember Tithe)
    var lcs = lifeCostOf(p);
    if (lcs && lifeCostApplies(skillId)) {
      var lb = lcs.of === "max" ? maxLife(e) : p.hp, lc = lb * lcs.pct / 100;
      if (lc > 0 && p.hp > 1) { p.hp = Math.max(1, p.hp - lc); stats.lifeCostPaid = (stats.lifeCostPaid || 0) + lc; floats(e, p.x, p.y, "-" + Math.round(lc), "#d86a5a"); }
    }
    // v91z Kiln's Due: listed skills pull non-boss foes toward you
    if (w.kilns_due) {
      var kc = T("kilns_due");
      if ((kc.pullSkills || []).indexOf(skillId) >= 0 && kc.pullDist > 0) {
        var now0 = e.time || 0, fs0 = foesNear(e, p.x, p.y, kc.pullRadius || 6);
        for (var q = 0; q < fs0.length; q++) { var fm = fs0[q]; if (fm.boss || (fm._cwPullT != null && now0 - fm._cwPullT < (kc.pullIcdSec || 4))) continue;
          var dx = p.x - fm.x, dy = p.y - fm.y, dd = Math.hypot(dx, dy); if (dd < 1.2) continue; var mv = Math.min(kc.pullDist, dd - 1); fm.x += dx / dd * mv; fm.y += dy / dd * mv; fm._cwPullT = now0; stats.pulls = (stats.pulls || 0) + 1; }
        if (fs0.length) ring(e, p.x, p.y, kc.pullRadius || 6, "#ff9a4a");
      }
    }
    // v91z Rowmother: a dash leaves briars that slow foes (monster slowT: the engine's fixed slow, data slowPct names it)
    if (w.rowmother && isDash) { var rc0 = T("rowmother"); if (rc0.briarSec > 0) { S.briars = S.briars || []; S.briars.push({ x: p.x, y: p.y, t: rc0.briarSec, r: rc0.briarRadius || 1.3 }); ring(e, p.x, p.y, rc0.briarRadius || 1.3, "#7fae5a"); } }
    // v91z The Unrung: Ward and Hymn shorten each other's cooldowns
    if (w.unrung) {
      var uc = T("unrung"), cut = +uc.linkCutSec || 0, cds = p.cooldowns || {}, other = null;
      if ((uc.linkWards || []).indexOf(skillId) >= 0) other = uc.linkHymns; else if ((uc.linkHymns || []).indexOf(skillId) >= 0) other = uc.linkWards;
      if (other && cut > 0) for (var o2 = 0; o2 < other.length; o2++) if (cds[other[o2]] > 0) { cds[other[o2]] = Math.max(0, cds[other[o2]] - cut); stats.linkCuts = (stats.linkCuts || 0) + 1; }
    }
    if (isDash) {
      if (w.wakers_wraps) S.stepT = T("wakers_wraps").windowSec || 4;
      if (w.feintboard) S.feintT = T("feintboard").windowSec || 3;
    }
    // Kiln's Due life tithe: each Brand / spark / challenge spender costs a share of max life (never below 1).
    // Generators are skipped when lifeTitheSkipGenerators is set (default true): v89a made those the basic attack, and
    // tithing every generator swing made life regeneration worthless and bricked Warden (Scott t1210u).
    if (w.kilns_due) {
      var list = skillList("kilns_due");
      var skipGen = T("kilns_due").lifeTitheSkipGenerators !== false;
      var isGen = skipGen && root.ABGen && ABGen.isGen && ABGen.isGen(skillId);
      if (list.indexOf(skillId) >= 0 && !isGen) {
        var pct = T("kilns_due").lifeTithePct || 0, life = (e.sheet && e.sheet.life) || p.hp;
        var cost = life * pct / 100;
        if (cost > 0 && p.hp > 1) { p.hp = Math.max(1, p.hp - cost); stats.tithes++; floats(e, p.x, p.y, "-" + Math.round(cost), "#d86a5a"); }
      }
    }
    // The Unrung: notes / hymns / wards become jumping lingering lightning.
    if (w.unrung) {
      var us = T("unrung").skills || [];
      if (us.indexOf(skillId) >= 0) later(0.02, function () { unrungLightning(e, skillId); });
    }
  }

  function unrungLightning(e, skillId) {
    var p = e.player, c = T("unrung");
    var list = (e.world && e.world.monsters || []).filter(function (m) { return !m.dead && m.hp > 0; });
    if (!list.length) return;
    list.sort(function (a, b) { return Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y); });
    var first = list[0];
    if (Math.hypot(first.x - p.x, first.y - p.y) > 9) return;
    var base = weaponHit(e) * (c.jumpPct || 45) / 100;
    var hitSet = {}, cur = first, jumps = c.jumps || 3;
    for (var j = 0; j < jumps && cur; j++) {
      hitSet[cur.uid] = 1;
      deal(e, cur, procPacket("light", base, "unrung"));
      ring(e, cur.x, cur.y, 0.8, "#c8d8ff");
      var kh = cwCap(p, "unrung"); /* v90d The Kept Hum */
      if (kh) { var mm = (e.sheet && e.sheet.mana) || 0, add = mm * (kh.manaPct || 1) / 100, before = p.mana || 0; if (window.ABGen && ABGen.give) add = ABGen.give(e, add, "hum"); p.mana = Math.min(mm, before + add); stats.humMana += p.mana - before; }
      stats.lightning++;
      // linger
      S.pools.push({ x: cur.x, y: cur.y, r: c.lingerRadius || 1.3, t: c.lingerSec || 3, tick: 0.05, every: c.lingerEvery || 0.6, dmg: base * (c.lingerPct || 15) / 100 * ((c.lingerEvery || 0.6) / 1), el: "light", color: "#a8c4ff", tag: "unrung" });
      var nx = null, bd = c.jumpRadius || 4;
      for (var i = 0; i < list.length; i++) { var m = list[i]; if (hitSet[m.uid] || m.dead) continue; var d = Math.hypot(m.x - cur.x, m.y - cur.y); if (d <= bd) { bd = d; nx = m; } }
      cur = nx;
    }
  }

  function dropSfx(it) {
    if (isClassWeaponItem(it)) return (R().sound || {}).id || "classweapon";
    return it.runeword || it.riftOnly ? "orange" : it.rarity;
  }

  // ---- v90t: class weapons are always Mythical, vendor only at the top base -------------------------
  /* Scott pt1429u: "The class weapon should never be able to drop as less than mythical ... I should not be able to buy it
     from vender for anything less than its maximum base" (item level 80 Mythical). Data: rules.classWeapon.minRarity / vendorIlvl.
     lockClassWeapon runs on every created unique (ABForge.uniqueDrop, called by abUDrop and abDropUnique in index.html) and on
     every saved item (ABCraft.migrateItem). A copy below minRarity is rebuilt exactly like a fresh drop of minRarity: the
     tier is set and the rank-based line floors are rolled again, so it is not a lower-rank item with a Mythical label. */
  function cwRules() { return R().classWeapon || {}; }
  function rankTable() { return ((D().rarityTable || D().rarity || {}).ranks) || []; }
  function rankOf(id) { var t = rankTable(), i; for (i = 0; i < t.length; i++) if (t[i].id === id) return t[i].rank || 0; return 0; }
  function itemRankId(it) { return root.ABCraft && ABCraft.displayId ? ABCraft.displayId(it) : (it.tier || it.rarity); }
  function clearRankFill(it) { delete it.lineFloor; delete it.forgeRank; delete it.spawnTier; delete it.ashenFillV; delete it.lineLiftV; }
  /* v90t (Scott, reinforced): a class weapon ONLY ever exists at max base = item level 80 (rules.classWeapon.ilvl) Mythical
     (minRarity), from every source: random drops, the bad-luck guarantee, vendors, old saves, test kit spawns, debug/console.
     Enforced centrally: index.html es() (every unique is stamped there: Lt, le, abDropUnique, giveUnique) and again at the end of
     abDropUnique (after its spawn-rarity override), plus ABCraft.migrateItem for saved copies.
     A copy below Mythical is rebuilt like a fresh Mythical drop of the same rolls: the rank-based line floors are cleared and
     rolled again at Mythical. An item level other than 80 is set to 80 and the line floors are rolled again at 80. */
  var LOCKING = false;
  function cwIlvl() { var v = cwRules().ilvl != null ? cwRules().ilvl : cwRules().vendorIlvl; return v || 80; }
  function lockClassWeapon(it, rg) {
    var c = cwRules(), min, top, cur, changed = false;
    if (!it || LOCKING || c.enabled === false || !isClassWeaponItem(it)) return it;
    min = c.minRarity || "mythical";
    top = cwIlvl();
    cur = itemRankId(it);
    it.classWeapon = true;
    if (rankOf(cur) < rankOf(min) || (it.spawnTier && it.spawnTier !== min)) {
      it.tier = min;
      clearRankFill(it);
      changed = true;
    } else if (it.spawnTier) delete it.spawnTier;
    if ((it.ilvl || 0) !== top) {
      it.ilvl = top;
      clearRankFill(it);
      changed = true;
    }
    if (changed) {
      LOCKING = true;
      try {
        if (root.ABForge && ABForge.uniqueDrop) ABForge.uniqueDrop(it, rg || Math.random);
        if (root.ABCraft && ABCraft.scaleUnique) ABCraft.scaleUnique(it);
      } finally { LOCKING = false; }
      it.tier = min;
      stats.cwLocked = (stats.cwLocked || 0) + 1;
    }
    return it;
  }
  function vendorClassWeapon(it) { return lockClassWeapon(it); }

  // ---- drops: class weapon per-kill roll + Ashen thinning (v90t) ------------------------------------
  /* index.html abOnCombatKilled calls convertBossDrops(e, monster, list, Lt) for EVERY monster kill, after the rift boss's
     guaranteed rift unique is added and before the loot is put on the ground. Name kept for that hook. */
  function sourceOf(e, m) {
    var w = (e && e.world) || {}, rift = w.kind === "rift" || w.id === "rift" || !!(m && m.riftDrop);
    var boss = !!(m && (m.riftDrop || m.rank === "boss" || m.boss));
    if (rift) return boss ? "riftBoss" : "riftMob";
    return boss ? "boss" : "monster";
  }
  function tierOfKill(e, m) { var w = (e && e.world) || {}; return (m && m.riftTier) || w.riftTier || 0; }
  function sourceValue(table, src, tier, key) {
    var v = table ? table[src] : null, i;
    if (v == null) return null;
    if (typeof v === "number") return v;
    if (Array.isArray(v)) {
      for (i = 0; i < v.length; i++) if ((tier || 0) >= (v[i].minTier || 0)) return v[i][key] == null ? null : v[i][key];
    }
    return null;
  }
  function isUniqIt(it) { return !!(it && (it.uniqueId || it.rarity === "unique")); }
  function isAshenIt(it) {
    if (!it) return false;
    if (it.ashen) return true;
    var d = it.uniqueId ? defOf(it.uniqueId) : null;
    return !!(d && d.ashen);
  }
  function baseKind(it) { var b = ((D().itemBases || []).filter(function (x) { return x.id === it.baseId; })[0]); return b ? b.kind : null; }
  /* a non-Ashen, non-class-weapon unique that could drop here (same gear kind when possible) */
  function plainUniqueFor(it, Lt) {
    var source = D().uniques || [];
    if (root.ABLootPick && root.ABLootPick.available) source = root.ABLootPick.available(source);
    var pool = source.filter(function (u) { return u && !u.ashen && !u.classWeapon && !u.riftOnly && (u.qlvl || 0) <= (it.ilvl || 1); });
    if (!pool.length) pool = source.filter(function (u) { return u && !u.ashen && !u.classWeapon && !u.riftOnly; });
    if (!pool.length) return null;
    var k = baseKind(it), same = pool.filter(function (u) { var b = ((D().itemBases || []).filter(function (x) { return x.id === u.baseId; })[0]); return b && b.kind === k; });
    var pick = (same.length ? same : pool), def = null;
    /* r389: the replacement goes through the unique picker (duplicate protection, class weighting) and is recorded as found. */
    var LP = root.ABLootPick, st = root.ASHBOUND && root.ASHBOUND.state;
    if (LP && LP.on && LP.on() && LP.pickUnique) { try { def = LP.pickUnique(it.ilvl || 1, Math.random, pick, st && st.player); } catch (x) { def = null; } }
    if (!def) def = pick[Math.floor(Math.random() * pick.length)];
    if (LP && LP.noteFound) { try { LP.noteFound(def, st && st.player); } catch (x) {} }
    var made = Lt(def.id);
    if (!made) return null;
    made.ilvl = Math.max(made.ilvl || 1, it.ilvl || 1);
    made.identified = it.identified;
    if (root.ABForge && ABForge.uniqueDrop) ABForge.uniqueDrop(made, Math.random);
    return made;
  }
  function makeClassWeapon(e, Lt, like, forceOwn) {
    var p = e && e.player, cls = p && p.classId, dr = R().drops || {};
    var pick = null;
    if (forceOwn) { var own = classWeaponsFor(cls); if (own.length) pick = own[Math.floor(Math.random() * own.length)]; }
    if (!pick) pick = pickClassWeapon(cls, dr.ownClassPct == null ? 80 : dr.ownClassPct);
    var made;
    if (!pick) return null;
    made = Lt(pick);
    if (!made) return null;
    if (like) { made.ilvl = Math.max(made.ilvl || 1, like.ilvl || 1); made.identified = like.identified; }
    if (root.ABForge && ABForge.uniqueDrop) ABForge.uniqueDrop(made, Math.random);
    lockClassWeapon(made);
    return made;
  }
  function isOwnClassWeapon(it, p) {
    if (!isClassWeaponItem(it) || !p) return false;
    var d = it.uniqueId ? defOf(it.uniqueId) : null, cid = (d && d.classId) || it.classId;
    return !!cid && cid === p.classId;
  }
  /* token / purchase hook (later): a purchase of the character's own class weapon resets the bad-luck counter. */
  function resetClassWeaponPity(p) { pitySet(p || (state() && state().player), 0); }
  // ---- bad-luck protection (per character) ----
  function pityCfg() { return cwRules().pity || {}; }
  function pityKey() { return pityCfg().saveKey || "classWeaponPity"; }
  function pityGet(p) { var k = pityKey(); return (p && p.progress && +p.progress[k]) || 0; }
  function pitySet(p, n) { if (!p) return; p.progress = p.progress || {}; p.progress[pityKey()] = Math.max(0, n | 0); }
  /* r468 (Scott Jan 1 t2596u): class weapons start at Rift rules.classWeapon.drop.riftMinTier (70). */
  function cwRiftMinTier() { var d = cwRules().drop || {}; return d.riftMinTier > 0 ? +d.riftMinTier : 0; }
  /* r468 high-Rift Ashen curve (rules.ashenDrop.riftHighCurve). */
  function ashenHighCfg() { return (R().ashenDrop || {}).riftHighCurve || null; }
  function smooth01(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
  function ashenKeepRift(keep, src, tier) {
    var c = ashenHighCfg();
    if (!c || c.enabled === false || (src !== "riftBoss" && src !== "riftMob")) return keep;
    var from = c.ashenFromTier == null ? 50 : +c.ashenFromTier, to = c.toTier == null ? 100 : +c.toTier, T = tier || 0;
    if (T < from) return 0;
    /* the old keep is a stepped table (T50 / T70 / T90 for guardians); start from its Rift-50 value so the climb has no steps */
    var k0 = sourceValue(((R().ashenDrop || {}).sources), src, from, "keep");
    keep = k0 == null ? (keep == null ? 1 : keep) : k0;
    var mul = c.ashenMulAt100 == null ? 3 : +c.ashenMulAt100;
    var f = to > from ? (T - from) / (to - from) : 1;
    return Math.min(1, keep * (1 + (mul - 1) * smooth01(f)));
  }
  function pityEligible(src, tier) { var c = pityCfg(); return c.enabled !== false && src === "riftBoss" && (tier || 0) >= Math.max(c.eligibleMinTier || 32, cwRiftMinTier()); }
  /* chance for this eligible kill given the counter AFTER counting it */
  function pityChance(base, n) {
    var c = pityCfg(), s = c.rampStartKills || 1500, g = c.guaranteeKills || 3000;
    if (c.enabled === false || n < s) return base;
    if (n >= g) return 1;
    var t = (n - s) / Math.max(1, g - s), pw = c.rampPower == null ? 1 : +c.rampPower;
    return base + (1 - base) * Math.pow(t, pw > 0 ? pw : 1);
  }
  function carryRiftGuaranteed(from, to) {
    if (from && to && from.actBossGuaranteed) to.actBossGuaranteed = from.actBossGuaranteed;
    if (from && to && from.riftGuaranteed) to.riftGuaranteed = true;
    return to;
  }
  /* r391: remember which items already went through Ashen thinning on this kill, so the guardian bonus rolls that
     ABRiftRun.drops appends afterwards (they used to skip thinning entirely) can be thinned too. */
  var thinSeen = typeof WeakSet !== "undefined" ? new WeakSet() : null;
  function markThinSeen(list) { if (thinSeen && Array.isArray(list)) for (var i = 0; i < list.length; i++) if (list[i] && typeof list[i] === "object") thinSeen.add(list[i]); return list; }
  function thinAppendedAshen(e, m, list, Lt) {
    if (!on() || !m || !Array.isArray(list) || !thinSeen) return list;
    var a = R().ashenDrop || {};
    if (a.enabled === false || a.appendedThin === false) return list;
    var src = sourceOf(e, m), tier = tierOfKill(e, m);
    var keep = ashenKeepRift(sourceValue(a.sources, src, tier, "keep"), src, tier);
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || thinSeen.has(it)) continue;
      thinSeen.add(it);
      if (keep == null || keep >= 1) continue;
      if (!isUniqIt(it) || isClassWeaponItem(it) || !isAshenIt(it)) continue;
      if (root.ABAshen && root.ABAshen.keepGuaranteedReward && root.ABAshen.keepGuaranteedReward(it)) continue;
      if (Math.random() < keep) continue;
      var rep = plainUniqueFor(it, Lt);
      if (rep) { list[i] = carryRiftGuaranteed(it, rep); stats.ashenThinned = (stats.ashenThinned || 0) + 1; stats.ashenThinnedAppended = (stats.ashenThinnedAppended || 0) + 1; }
    }
    return list;
  }
  function convertBossDrops(e, m, list, Lt) {
    if (!on() || !m || !Array.isArray(list)) return list;
    var c = cwRules(), src = sourceOf(e, m), tier = tierOfKill(e, m), dr = R().drops || {}, i, it;
    // every class weapon in the loot is Mythical
    for (i = 0; i < list.length; i++) if (isClassWeaponItem(list[i])) lockClassWeapon(list[i]);
    var hasCw = list.some(isClassWeaponItem);
    if (c.drop && c.drop.mode === "perUnique") {
      // old behaviour (before v90t), kept as a data switch
      if (m.riftDrop && tier >= (dr.minRiftTier || 30)) {
        var p0 = e.player, cls0 = p0 && p0.classId;
        for (i = 0; i < list.length; i++) {
          it = list[i];
          if (!isUniqIt(it) || isClassWeaponItem(it)) continue;
          if (root.ABAshen && root.ABAshen.keepMaelReward && root.ABAshen.keepMaelReward(it)) continue;
          if (Math.random() * 100 >= (dr.convertPct == null ? 13.5 : dr.convertPct)) continue;
          var made0 = makeClassWeapon(e, Lt, it);
          if (made0) { list[i] = carryRiftGuaranteed(list[i], made0); stats.converted++; hasCw = true; }
        }
      }
    } else {
      var base = sourceValue((c.drop || {}).sources, src, tier, "chance") || 0;
      if ((src === "riftBoss" || src === "riftMob") && cwRiftMinTier() && (tier || 0) < cwRiftMinTier()) base = 0; /* r468 */
      var elig = pityEligible(src, tier), p = e && e.player, n = pityGet(p), chance = base, pc = pityCfg();
      if (elig) { n += 1; chance = pityChance(base, n); }
      var forced = elig && n >= (pc.guaranteeKills || 3000);
      /* a class weapon already in this loot (should not happen: they are out of every pool) */
      var ownHere = list.some(function (x) { return isOwnClassWeapon(x, p); });
      if (!hasCw && (forced || (chance > 0 && Math.random() < chance))) {
        var made = makeClassWeapon(e, Lt, null, forced && pc.pityOwnClassOnly !== false);
        if (made) {
          var ui = -1;
          for (i = 0; i < list.length; i++) if (isUniqIt(list[i]) && !isClassWeaponItem(list[i]) && !(root.ABAshen && root.ABAshen.keepMaelReward && root.ABAshen.keepMaelReward(list[i]))) { ui = i; break; }
          if (ui >= 0 && m.riftDrop) list[ui] = carryRiftGuaranteed(list[ui], made); else list.push(made);
          stats.converted++; hasCw = true;
          if (forced) stats.pityDrops = (stats.pityDrops || 0) + 1;
        }
      }
      var ownDrop = ownHere || list.some(function (x) { return isOwnClassWeapon(x, p); });
      /* only the character's OWN class weapon resets the counter; an off-class class weapon leaves it alone */
      if (p && elig) pitySet(p, ownDrop ? 0 : n);
      else if (p && ownDrop) pitySet(p, 0);
    }
    // Ashen thinning
    var a = R().ashenDrop || {};
    if (a.enabled !== false) {
      var keep = ashenKeepRift(sourceValue(a.sources, src, tier, "keep"), src, tier);
      if (keep != null && keep < 1) {
        for (i = 0; i < list.length; i++) {
          it = list[i];
          if (!isUniqIt(it) || isClassWeaponItem(it) || !isAshenIt(it)) continue;
          /* r379 / r385: the guaranteed White Ash Mael and Rift rewards keep their Mythical unique. */
          if (root.ABAshen && (root.ABAshen.keepGuaranteedReward ? root.ABAshen.keepGuaranteedReward(it) : root.ABAshen.keepMaelReward && root.ABAshen.keepMaelReward(it))) continue;
          if (Math.random() < keep) continue;
          var rep = plainUniqueFor(it, Lt);
          if (rep) { list[i] = carryRiftGuaranteed(it, rep); stats.ashenThinned = (stats.ashenThinned || 0) + 1; }
        }
      }
    }
    return markThinSeen(list);
  }
  function classWeaponEnabled(u) { return !!u && !(root.ABLootPick && root.ABLootPick.gearDisabled && root.ABLootPick.gearDisabled(u)); }
  function classWeaponsFor(cls) {
    return defs().filter(function (u) { return u.classWeapon && u.classId === cls && classWeaponEnabled(u); }).map(function (u) { return u.id; });
  }
  function pickClassWeapon(cls, ownPct) {
    var own = classWeaponsFor(cls);
    var others = CW.filter(function (id) { var d = defOf(id); return d && d.classId !== cls && classWeaponEnabled(d); });
    if (own.length && (Math.random() * 100 < ownPct || !others.length)) return own[Math.floor(Math.random() * own.length)];
    if (others.length) return others[Math.floor(Math.random() * others.length)];
    return own[0] || null;
  }

  /* v91c (Scott t1551u): Kiln's Due's multiplier per skill, from data (rules.items.kilns_due): skillMul for Brand and Ember skills; wardenSkillMul for the extraSkills (Iron Call, Anvil Bash);
     tankSkillMul for every listed skill while tanking (Warden tree points >= both other trees, the same test as the core tank role). 0 = the skill is not on the list. */
  function tankRole(p) { var pt = p && p.tree && p.tree.pts; if (!pt) return false; var w = pt.warden || 0; return w > 0 && w >= (pt.brand || 0) && w >= (pt.ember || 0); }
  function kdMul(p, sid) {
    if (!sid || skillList("kilns_due").indexOf(sid) < 0) return 0;
    var c = T("kilns_due"), base = c.skillMul || 2, m = base;
    if (tankRole(p) && c.tankSkillMul > 0) m = c.tankSkillMul;
    else if ((c.extraSkills || []).indexOf(sid) >= 0 && c.wardenSkillMul > 0) m = c.wardenSkillMul;
    return m > 1 ? m : 0; /* v91c: a multiplier of 1 or less is off (no bucket entry, no popup line, no item text) */
  }
  // ---- preDamage (outgoing player damage) -------------------------------------
  function preDamage(e, target, a) {
    if (!on() || !e || !e.player || !a || a.source !== "player" || target === e.player || target.friendly) return;
    var p = e.player, w = W(p), proc = !!PROC[a.kind] || !!a.ttpc;
    var sid = skillOf(a);

    // Class weapon bonus (v89e): the paired 'you deal X% more damage'. Our own derived procs (a.ttpc) already come from a boosted hit.
    if (!a.ttpc) { var dp = dealtPctOf(p); if (dp > 0) { bk(a, "pool", 1 + dp / 100); stats.dealtBoosts++; } }

    // Kiln's Due: Brand / spark / challenge skill hits at pre-fix Fang height
    if (w.kilns_due && sid && !proc) {
      var kdm = kdMul(p, sid); if (kdm > 0) bk(a, "pay", kdm);
    }
    // Sunderwrists: armor shred stacks (the shred from earlier hits)
    if (target._ttpcShred && target._ttpcShredT > 0 && !a.minion) {
      var sw = T("sunderwrists"), bonus = (target._ttpcShred || 0) * (sw.perStackPct || 4) + (target._ttpcBreakT > 0 ? (sw.breakBonusPct || 20) : 0);
      if (bonus > 0) bk(a, "pool", 1 + bonus / 100);
    }
    if (w.sunderwrists && !proc) {
      var c = T("sunderwrists");
      target._ttpcShred = Math.min(c.breakStacks || 5, (target._ttpcShredT > 0 ? target._ttpcShred || 0 : 0) + 1);
      target._ttpcShredT = 6;
      stats.shreds++;
      if (target._ttpcShred >= (c.breakStacks || 5) && !(target._ttpcBreakT > 0)) { target._ttpcBreakT = c.breakSec || 5; stats.breaks++; ring(e, target.x, target.y, 0.9, "#d8b070"); }
    }
    // Waker's Wraps: after a dash/step, next hit cannot miss and is a heavy crit
    if (w.wakers_wraps && S.stepT > 0 && !proc && !a.minion) {
      S.stepT = 0;
      a.canMiss = false;
      a.canCrit = true; /* the damage core only rolls crits when canCrit is set */
      a.forceCrit = true;
      var cm = T("wakers_wraps").critMult || 2.2, base = (e.sheet && e.sheet.critMult) || 1.5;
      if (cm > base) bk(a, "crit", cm / base);
      stats.wakes++;
    }
    // Open Palms: swings scale with shield defense
    if (w.open_palms && !proc && !a.minion && (a.kind === "attack" || sid)) {
      var off = p.equipment && p.equipment.offhand;
      var sd = shieldDefense(off);
      if (sd > 0) {
        var oc = T("open_palms"), bonus = Math.min(oc.maxBonusPct || 60, sd * (oc.perDefensePct || 0.08));
        if (S.palmsSpentT > 0) bonus *= 1 - (oc.spendPct || 50) / 100;
        bk(a, "pool", 1 + bonus / 100);
        S.swingCount++;
        if (S.swingCount >= (oc.slamEvery || 4)) {
          S.swingCount = 0;
          var spent = sd * (S.palmsSpentT > 0 ? 1 - (oc.spendPct || 50) / 100 : 1);
          var dmg = spent * (oc.slamDefensePct || 300) / 100;
          S.palmsSpentT = oc.spendSec || 4;
          later(0.01, function () { slam(e, target.x, target.y, oc.slamRadius || 2.2, dmg, "open_palms", "#e8d8a0"); });
        }
      }
    }
  }
  /* v90w (Scott t1468u): the always-on outgoing multipliers preDamage adds for a skill hit, so the skill popup can show them and
     "Hits for" can include them. [{ id, name, bucket: "pool" | "pay", k }] (k = the multiplier, e.g. 2 for Kiln's Due). */
  function alwaysOn(p, sid) {
    var out = []; if (!on() || !p) return out; var w = W(p);
    var dp = dealtPctOf(p); if (dp > 0) out.push({ id: "dealt", name: (TX().dealtName || "Class weapon"), bucket: "pool", k: 1 + dp / 100 });
    var kdk = w.kilns_due && sid ? kdMul(p, sid) : 0;
    if (kdk > 0) out.push({ id: "kilns_due", name: ((defOf("kilns_due") || {}).name) || "Kiln's Due", bucket: "pay", k: kdk });
    if (w.open_palms) { var sd = shieldDefense(p.equipment && p.equipment.offhand); if (sd > 0) { var oc = T("open_palms"), b = Math.min(oc.maxBonusPct || 60, sd * (oc.perDefensePct || 0.08)); if (S.palmsSpentT > 0) b *= 1 - (oc.spendPct || 50) / 100; out.push({ id: "open_palms", name: ((defOf("open_palms") || {}).name) || "Open Palms", bucket: "pool", k: 1 + b / 100 }); } }
    return out;
  }
  function bk(a, b, k) { var TR = root.ABTree; if (TR && TR.bucket) TR.bucket(a, b, k); else mulAll(a, k); } /* v90r core budget buckets */
  function mulAll(a, k) { for (var i = 0; i < DMG.length; i++) if (typeof a[DMG[i]] === "number") a[DMG[i]] *= k; }
  function shieldDefense(off) {
    if (!off) return 0;
    var base = null, bs = D().itemBases || (D().items && D().items.itemBases) || [];
    for (var i = 0; i < bs.length; i++) if (bs[i].id === off.baseId) { base = bs[i]; break; }
    if (!base || base.kind !== "shield") return 0;
    var d = off.defense;
    if (d == null && base.defense) d = Array.isArray(base.defense) ? (base.defense[0] + base.defense[1]) / 2 : base.defense;
    var mods = 0;
    if (off.fixedMods && off.fixedMods.defense) mods = +off.fixedMods.defense || 0;
    return Math.max(0, (+d || 0) + mods);
  }

  // ---- combat:hit (after damage) ------------------------------------------------
  function onHit(ev) {
    var e = ev.state; if (!on() || !e || !e.player || ev.source !== "player") return;
    dbg.hits++;
    if (PROC[ev.kind]) return;
    var p = e.player, w = W(p), t = ev.target, amt = ev.amount || 0;
    if (!t || t.friendly || !(amt > 0)) return;
    var minion = false;
    // servant hits are tagged minion on the packet; combat:hit does not carry it, so detect by the flag we set in preDamage
    if (t._ttpcMinionHit || ev.minion) { minion = true; t._ttpcMinionHit = false; }
    if (minion && !ev._forceMinionProc) {
      var mRate = (root.ASHBOUND_DATA && ASHBOUND_DATA.tune && ASHBOUND_DATA.tune.minionOnHitProcRate != null) ? +ASHBOUND_DATA.tune.minionOnHitProcRate : 0.07;
      if (Math.random() >= mRate) return;
    }

    // Echo Palms: delayed physical echo
    if (w.echo_palms && !minion) {
      var pct = pctOf(w.echo_palms, "delayed_echo", 35);
      later(T("echo_palms").delaySec || 0.8, function () { if (!t.dead) { deal(e, t, procPacket("phys", amt * pct / 100, "echo_palms")); ring(e, t.x, t.y, 0.7, "#e0c8a0"); stats.echoes++; } });
    }
    // Rowmother: delayed bite + ground
    if (w.rowmother && !minion) {
      var rc = T("rowmother"), rp = pctOf(w.rowmother, "rowmother", rc.bitePct || 70);
      if (S.bites.length < (rc.maxBites || 40)) S.bites.push({ t: rc.delaySec || 1.2, target: t, dmg: amt * rp / 100 });
      S.pools.push({ x: t.x, y: t.y, r: rc.groundRadius || 1.1, t: rc.groundSec || 3, tick: rc.groundEvery || 0.5, every: rc.groundEvery || 0.5, dmg: amt * (rc.groundTickPct || 15) / 100, el: "poison", color: "#7fa050", tag: "rowmother" });
    }
    // Mereheart: player hit -> servant echo; servant hit -> player echo
    if (w.mereheart) {
      var mc = T("mereheart"), friends = ((e.world && e.world.friends) || []).filter(function (f) { return !f.dead; });
      if (friends.length) {
        if (!minion) later(0.05, function () { if (!t.dead) { deal(e, t, procPacket((ev.element === "cold" || (ev.convElems && ev.convElems.cold)) ? "cold" : "phys", amt * (mc.servantEchoPct || 50) / 100, "mereheart")); stats.servantEchoes++; } });
        else later(0.05, function () { if (!t.dead) { deal(e, t, procPacket("phys", weaponHit(e) * (mc.playerEchoPct || 50) / 100, "mereheart")); stats.servantEchoes++; } });
      }
    }
    // v91k Kiln's Due cleave (Scott: pack clearing close to Dawnkiln Brand's): a direct hit (basic attack or skill, not a proc, burn or
    // ground effect) also strikes every other foe within cleaveRadius tiles of the target for cleavePct% of the damage the hit dealt,
    // as fire. data/uniques-ttpc120.json rules.items.kilns_due cleavePct / cleaveRadius (0 = off). Not scaled by item level.
    if (w.kilns_due && !minion) {
      var kc = T("kilns_due"), kp = +kc.cleavePct || 0, kr = +kc.cleaveRadius || 0;
      if (kp > 0 && kr > 0) {
        var others = near(e, t.x, t.y, kr).filter(function (m) { return m !== t && !m.friendly; });
        if (others.length) {
          var cd = amt * kp / 100;
          for (var ci = 0; ci < others.length; ci++) { stats.kdCleaveDmg += deal(e, others[ci], procPacket("fire", cd, "kilns_cleave")); }
          stats.kdCleaves++;
          ring(e, t.x, t.y, kr, "#ff9a4a");
        }
      }
    }
    // Graven Debt: every Nth hit dumps the bank
    if (w.graven_debt && !minion && S.bank > 0) {
      var gc = T("graven_debt");
      S.dumpCount++;
      if (S.dumpCount >= (gc.dumpEvery || 5)) {
        S.dumpCount = 0;
        var d = S.bank * (gc.dumpPct || 100) / 100; S.bank = 0;
        slam(e, p.x, p.y, gc.dumpRadius || 2.4, d, "graven_debt", "#b0a0d0");
        stats.dumps++;
      }
    }
  }

  // Mark servant hits in preDamage (a.minion), read on combat:hit.
  function markMinion(e, target, a) { if (a && a.minion && target) target._ttpcMinionHit = true; }

  // ---- combat:playerHurt --------------------------------------------------------
  function onHurt(ev) {
    var e = ev.state; if (!on() || !e || !e.player) return;
    var p = e.player, w = W(p), amt = ev.amount || 0;
    if (!(amt > 0)) return;
    var now = e.time || 0, src = ev.source || null;
    var refund = 0, deferredShare = 0; /* r463 */

    // Firstblow Targe: first hit of a fight does nothing, returned as a slam
    if (w.firstblow_targe) {
      var gap = T("firstblow_targe").fightGapSec || 6;
      if (now - S.fightLast > gap) {
        refund += amt;
        var fp = pctOf(w.firstblow_targe, "firstblow", T("firstblow_targe").slamPct || 100);
        if (src && !src.dead) deal(e, src, procPacket("phys", amt * fp / 100, "firstblow"));
        ring(e, p.x, p.y, T("firstblow_targe").slamRadius || 2.4, "#f0e0a0");
        stats.firstblows++;
      }
    }
    S.fightLast = now;

    // Feintboard: after a dodge/step, next hit negated and cut back
    if (w.feintboard && S.feintT > 0) {
      S.feintT = 0;
      var left = amt - refund;
      refund += left;
      var cp = pctOf(w.feintboard, "feintboard", T("feintboard").cutPct || 80);
      if (src && !src.dead) deal(e, src, procPacket("phys", amt * cp / 100, "feintboard"));
      ring(e, p.x, p.y, 1.2, "#d0f0e0");
      stats.feints++;
    }

    // v90d Bramble Hold (Rowmother capstone): a snared foe deals less damage to you
    var bhc = cwCap(p, "rowmother");
    if (bhc && src && src._cwSnareT > 0) {
      var cut = Math.max(0, amt - refund) * (bhc.lessDmgPct || 25) / 100;
      if (cut > 0) { refund += cut; stats.snareSaved += cut; }
    }

    // The Standing Tower: standing still
    if (w.standing_tower && isStill()) {
      var sc = T("standing_tower");
      refund += (amt - refund) * (sc.reducePct || 30) / 100;
      if (src && !src.dead) { deal(e, src, procPacket("phys", amt * (sc.revengePct || 40) / 100 * (sc.revengeMul || 1), "standing_tower")); stats.revenges++; }
    }

    // Graven Debt: bank a share
    if (w.graven_debt) {
      var gd = T("graven_debt"), life = (e.sheet && e.sheet.life) || p.hp, cap = life * (gd.capPctLife || 30) / 100;
      var add = (amt - refund) * (gd.bankPct || 40) / 100;
      refund += add;
      S.bank += add;
      if (S.bank > cap) {
        S.bank = cap;
        S.stunT = gd.stunSec || 1.5;
        stats.stuns++;
        e.toasts && e.toasts.push({ text: String(TX().stunned || "Graven Debt overflows: stunned.").replace("{s}", S.stunT), t: 1.8, kind: "bad" });
      }
    }

    // Deferred Coil: postpone a share
    if (w.deferred_coil) {
      var dc = T("deferred_coil"), share = (amt - refund) * (dc.sharePct || 30) / 100;
      if (share > 0) {
        refund += share; deferredShare += share;
        S.deferred.push({ left: share, perSec: share / (dc.overSec || 4) });
        stats.deferred++;
      }
    }

    // v91z Mereheart: a share of the damage you take goes to your nearest servant (not the hireling) instead
    if (w.mereheart) {
      var mc = T("mereheart"), rp = +mc.redirectPct || 0, fr = ((e.world && e.world.friends) || []).filter(function (f) { return f && !f.dead && f.hp > 0 && !f.hireling; });
      if (rp > 0 && fr.length) {
        fr.sort(function (a, b) { return Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y); });
        var share = Math.max(0, amt - refund) * rp / 100;
        if (share > 0) { refund += share; stats.redirected = (stats.redirected || 0) + share;
          if (root.ASHBOUND && ASHBOUND.dealDamage) ASHBOUND.dealDamage(e, fr[0], { phys: share, kind: "attack", source: "monster", sourceRef: src, canMiss: false, canCrit: false, canBlock: false, canLeech: false, cwRedirect: true }); else fr[0].hp -= share; }
      }
    }

    if (refund > 0) {
      var life2 = (e.sheet && e.sheet.life) || Infinity;
      /* r463 N-GlobalHealCut: permanent refunds x nonFlaskHealMult; Deferred Coil postponement unchanged (paid back later). */
      var applied = deferredShare + (refund - deferredShare) * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1);
      p.hp = Math.min(life2, p.hp + applied);
    }

    // Class weapon Cost (v89e): you take X% more damage. The extra comes off life right here, before the death check that follows
    // the playerHurt event, on the part of the hit that was not negated above. It lowers no sheet stat and no heal.
    var tk = takenPctOf(p);
    if (tk > 0) {
      var extra = Math.max(0, amt - refund) * tk / 100;
      if (extra > 0) { p.hp -= extra; stats.takenExtra += extra; }
    }

    // v90d Banked Coal (Kiln's Due capstone): an active ward soaks what got through; dropping low raises a new ward.
    var bc = cwCap(p, "kilns_due");
    if (bc && p.hp > 0) {
      var L = maxLife(e), net = Math.max(0, amt - refund) * (1 + tk / 100);
      if (S.wardAmt > 0 && S.wardT > 0 && net > 0) {
        var soak = Math.min(S.wardAmt, net, Math.max(0, L - p.hp));
        if (soak > 0) { p.hp += soak; S.wardAmt -= soak; stats.coalSoaked += soak; }
      }
      if (S.coalCd <= 0 && p.hp < L * (bc.lowLifePct || 30) / 100) {
        S.wardAmt = L * (bc.wardPct || 20) / 100; S.wardT = bc.wardSec || 4; S.coalCd = bc.cdSec || 20;
        stats.coalWards++;
        ring(e, p.x, p.y, 1.4, "#ffb060");
        floats(e, p.x, p.y, TX().wardUp || "Banked Coal", "#ffb060");
      }
    }
  }
  function isStill() { return S.still >= (T("standing_tower").stillSec || 0.6); }

  // v90d The Mere Keeps (Mereheart capstone): the hit that drops a servant (not the hireling) heals you and the other servants.
  function onFriendHit(ev) {
    var e = ev.state, t = ev.target; if (!on() || !e || !e.player || !t || t.hireling || t._cwFell || t.hp > 0) return;
    var pm = e.player, sdc = has(pm, "mereheart") ? +T("mereheart").servantDeathLifePct || 0 : 0; /* v91z cost: a servant falling costs current life */
    if (sdc > 0 && !t._cwPaid && pm.hp > 1 && !cwCap(pm, "mereheart")) {   /* v94d: never charge life while The Mere Keeps heals on a servant fall */ t._cwPaid = true; var lost = pm.hp * sdc / 100; pm.hp = Math.max(1, pm.hp - lost); stats.servantCost = (stats.servantCost || 0) + lost; floats(e, pm.x, pm.y, "-" + Math.round(lost), "#d86a5a"); }
    var mk = cwCap(e.player, "mereheart"); if (!mk) return;
    t._cwFell = true;
    heal(e, maxLife(e) * (mk.healPct || 8) / 100, "#9ad8ff");
    var fs = (e.world && e.world.friends) || [];
    for (var i = 0; i < fs.length; i++) { var f = fs[i]; if (f === t || f.dead || f.hp <= 0) continue; var mx = f.maxHp || f.hp; f.hp = Math.min(mx, f.hp + mx * (mk.servantHealPct || 30) / 100); }
    ring(e, e.player.x, e.player.y, 1.2, "#9ad8ff");
    stats.mereKeeps++;
  }
  // v90d Close the Vein (Unspent Cut capstone): kills heal and shave every skill cooldown.
  function onKilled(ev) {
    var e = ev.state, t = ev.target; if (!on() || !e || !e.player || !t || t.friendly) return;
    var cv = cwCap(e.player, "unspent_cut"); if (!cv) return;
    heal(e, maxLife(e) * (cv.healPct || 3) / 100, "#e07070");
    var cd = e.player.cooldowns || {}, cut = cv.cdCutSec || 0.5;
    for (var k in cd) if (cd[k] > 0) cd[k] = Math.max(0, cd[k] - cut);
    stats.veinCloses++;
  }

  // ---- tick ---------------------------------------------------------------------
  function tick(e, dt) {
    if (!on() || !e || !e.player || !(dt > 0)) return;
    var p = e.player;
    if (e.world !== S.lastWorld) { S.lastWorld = e.world; S.pending.length = 0; S.pools.length = 0; S.bites.length = 0; S.deferred.length = 0; S.bank = 0; S.lastPos = null; }
    var i;
    if (S.briars && S.briars.length) { for (i = S.briars.length - 1; i >= 0; i--) { var br = S.briars[i]; br.t -= dt; if (br.t <= 0) { S.briars.splice(i, 1); continue; }
        var bf = foesNear(e, br.x, br.y, br.r); for (var bi = 0; bi < bf.length; bi++) bf[bi].slowT = Math.max(bf[bi].slowT || 0, 0.25); } }
    // standing still
    if (S.lastPos) { var moved = Math.hypot(p.x - S.lastPos.x, p.y - S.lastPos.y); S.still = moved < 0.02 ? S.still + dt : 0; }
    S.lastPos = { x: p.x, y: p.y };
    if (S.stepT > 0) S.stepT -= dt;
    if (S.feintT > 0) S.feintT -= dt;
    if (S.stunT > 0) S.stunT -= dt;
    if (S.palmsSpentT > 0) S.palmsSpentT -= dt;
    if (S.coalCd > 0) S.coalCd -= dt;
    if (S.wardT > 0) { S.wardT -= dt; if (S.wardT <= 0) S.wardAmt = 0; }
    for (var m of (e.world && e.world.monsters) || []) {
      if (m._cwSnareT > 0) m._cwSnareT -= dt;
      if (m._ttpcShredT > 0) { m._ttpcShredT -= dt; if (m._ttpcShredT <= 0) m._ttpcShred = 0; }
      if (m._ttpcBreakT > 0) m._ttpcBreakT -= dt;
    }
    // delayed
    for (i = S.pending.length - 1; i >= 0; i--) { var q = S.pending[i]; q.t -= dt; if (q.t <= 0) { S.pending.splice(i, 1); try { q.fn(); } catch (err) { console.warn("ABTtpc pending", err); } } }
    // rowmother bites
    for (i = S.bites.length - 1; i >= 0; i--) {
      var b = S.bites[i]; b.t -= dt;
      if (b.t <= 0) { S.bites.splice(i, 1); if (b.target && !b.target.dead) { deal(e, b.target, rowmotherPacket(e, b.dmg)) /* direct poison: the bite is one burst */; ring(e, b.target.x, b.target.y, 0.8, "#9dce6a"); stats.bites++;
          var bh = cwCap(p, "rowmother"); /* v90d Bramble Hold */
          if (bh && !b.target.dead) { var sn = bh.snareSec || 2; b.target._cwSnareT = sn; b.target.slowT = Math.max(b.target.slowT || 0, sn); stats.snares++; } } }
    }
    // ground pools (rowmother thorns, unrung linger)
    for (i = S.pools.length - 1; i >= 0; i--) {
      var g = S.pools[i]; g.t -= dt; g.tick -= dt;
      if (g.tick <= 0) {
        g.tick += g.every;
        var list = near(e, g.x, g.y, g.r);
        for (var k = 0; k < list.length; k++) deal(e, list[k], g.tag === "rowmother" ? rowmotherPacket(e, g.dmg) : procPacket(g.el, g.dmg, g.tag));
        ring(e, g.x, g.y, g.r, g.color);
      }
      if (g.t <= 0) S.pools.splice(i, 1);
    }
    // deferred coil: pay back over time (can kill; it is damage that was already taken)
    for (i = S.deferred.length - 1; i >= 0; i--) {
      var d = S.deferred[i], give = Math.min(d.left, d.perSec * dt);
      d.left -= give;
      if (p.hp > 0) p.hp -= give;
      if (d.left <= 1e-6) S.deferred.splice(i, 1);
    }
    // life halved (Mereheart) clamp
    if (has(p, "mereheart") && e.sheet && p.hp > e.sheet.life) p.hp = e.sheet.life;
    // Unrung: strip slow aura / shield absorb from disabled hymns
    if (has(p, "unrung")) {
      var uc = T("unrung"), slow = uc.disableSlowHymns || [], shield = uc.disableShieldHymns || [];
      for (var bi = 0; bi < (p.buffs || []).length; bi++) {
        var bf = p.buffs[bi];
        if (bf.aura && slow.indexOf(bf.id) >= 0) bf.aura.slow = 0;
        if (shield.indexOf(bf.id) >= 0 && bf.absorb) { bf.absorb = 0; bf.absorbMax = 0; }
      }
    }
    // Unspent Cut: no Vein overflow shield
    if (has(p, "unspent_cut") && T("unspent_cut").noVeinOverflow === true) {
      for (var bj = (p.buffs || []).length - 1; bj >= 0; bj--) if (p.buffs[bj].id === "brine_shield") p.buffs.splice(bj, 1);
    }
  }

  // ---- projectile split (Splitreed) -----------------------------------------------
  function onProjectileHit(e, n, target) {
    if (!on() || !e || !e.player || !n || n.owner !== "player" || n._ttpcSplit || n._ttpcChild) return;
    if (n.damage && n.damage.minion) return;
    if (!has(e.player, "splitreed")) return;
    n._ttpcSplit = true;
    var c = T("splitreed"), pct = pctOf(W(e.player).splitreed, "splitreed", c.splitPct || 60), ang = (c.angleDeg || 22) * Math.PI / 180;
    var sp = Math.hypot(n.vx, n.vy) || 10, base = Math.atan2(n.vy, n.vx);
    [-1, 1].forEach(function (sgn) {
      var a2 = base + sgn * ang, dmg = Object.assign({}, n.damage, { kind: "effect", ttpc: 1 });
      for (var i = 0; i < DMG.length; i++) if (typeof dmg[DMG[i]] === "number") dmg[DMG[i]] *= pct / 100;
      var hu = {}; hu[target.uid] = 1;
      e.projectiles.push({ x: n.x, y: n.y, vx: Math.cos(a2) * sp, vy: Math.sin(a2) * sp, radius: n.radius, life: c.childLifeSec || 0.7, color: n.color, owner: "player", damage: dmg, hitUids: hu, _ttpcChild: true });
    });
    stats.splits++;
  }

  // ---- class weapon Cost / bonus: damage taken and damage dealt -------------------------------------
  // v89e (Scott): a class weapon Cost never lowers a sheet stat that skills scale from (defense, resists, move speed) and never lowers
  // healing or resource generation. The stat penalties of v89d are gone; the Cost is "you take X% more damage" paired with
  // "you deal X% more damage". Data: rules.items[id].penalty.damageTakenPct and rules.items[id].bonus.damageDealtPct.
  // Nothing here touches e.sheet, so armor-scaling skills (Iron Reply, Unbroken Bastion) keep every point of armor.
  function takenPctOf(p) {
    var t = 0;
    for (var i = 0; i < CW.length; i++) if (has(p, CW[i])) t += +((T(CW[i]).penalty || {}).damageTakenPct) || 0;
    return t;
  }
  function dealtPctOf(p) {
    var t = 0;
    for (var i = 0; i < CW.length; i++) if (has(p, CW[i])) t += +((T(CW[i]).bonus || {}).damageDealtPct) || 0;
    return t;
  }
  function penaltyOf(id) { return T(id).penalty || null; }
  function bonusOf(id) { return T(id).bonus || null; }
  function postSheet(p, sheet) {
    if (!on() || !p || !sheet) return sheet;
    return sheet;
  }

  // ---- flasks / sustain -------------------------------------------------------------
  function flaskMul() {
    var e = state(), p = e && e.player; if (!on() || !p) return 1;
    var w = W(p), m = 1;
    if (w.kilns_due) m *= (T("kilns_due").flaskMul == null ? 1 : T("kilns_due").flaskMul);
    if (w.unspent_cut) m *= (T("unspent_cut").flaskMul == null ? 1 : T("unspent_cut").flaskMul);
    return m;
  }
  function wrapSustain() {
    if (!root.ABSustain || !ABSustain.applyLife || ABSustain.__ttpc) return;
    ABSustain.__ttpc = true;
    var orig = ABSustain.applyLife;
    ABSustain.applyLife = function (st, amount, opts) {
      var p = st && st.player, kind = opts && opts.kind;
      if (on() && p && has(p, "unspent_cut")) {
        var c = T("unspent_cut");
        if (kind === "leech" && c.noLeech === true) return 0; /* v89d: off unless data says so; class weapon Costs never cut healing */
        if (kind === "hit" && c.noLifeOnHit === true) return 0;
      }
      return orig.apply(this, arguments);
    };
  }

  // ---- stalker queries --------------------------------------------------------------
  function noVanish(e) { var p = e && e.player; return !!(on() && p && has(p, "rowmother") && T("rowmother").blockVanish !== false); }
  function noHideStrike(e) { var p = e && e.player; return !!(on() && p && has(p, "rowmother") && T("rowmother").blockFirstStrike !== false); }

  // ---- ground beam ------------------------------------------------------------------
  function wrapBeam() {
    if (!root.ABGroundType || !ABGroundType.beam || ABGroundType.__ttpc) return;
    ABGroundType.__ttpc = true;
    var orig = ABGroundType.beam;
    ABGroundType.beam = function (ctx, it, x, y, n, loot, time) {
      if (on() && isClassWeaponItem(it)) {
        var b = R().beam || {}, hm = b.heightMul || 1.9, h = n * 2.2 * hm / 1.9 * 1.0, w = b.widthPx || 12;
        var pulse = 0.75 + 0.25 * Math.sin((time || 0) * (2 * Math.PI / (b.pulseS || 1.4)));
        var col = b.color || "#ff5fd2", core = b.core || "#fff0fb", a0 = ctx.globalAlpha;
        var g = ctx.createLinearGradient(x, y, x, y - h);
        g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = a0 * 0.6 * pulse; ctx.fillStyle = g; ctx.fillRect(x - w, y - h, w * 2, h);
        ctx.globalAlpha = a0 * 0.95 * pulse; ctx.fillStyle = core; ctx.fillRect(x - w / 6, y - h * 0.85, w / 3, h * 0.85);
        ctx.globalAlpha = a0 * 0.6; ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y + 2, n * 0.5, n * 0.18, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = a0;
        return true;
      }
      return orig.apply(this, arguments);
    };
  }

  // ---- skill speed / cast hooks (Qs wrap is not available; use ABTree.wrapCast? no) ---------
  // Unspent Cut skill speed: scale the cooldown the cast just set. Qs sets cooldowns before Hi; we wrap Qs via index patch? We added castBlock only.
  // So wrap the cooldown after the fact in tick: detect a cooldown that was just set. Simpler: patch nothing; scale in ABTree? Use skill cast event? Not available.
  // Approach: monkeypatch is impossible for local Qs. Instead reduce remaining cooldown each frame? That changes speed too.
  // We'll scale freshly-set cooldowns: watch cooldowns map each tick; if a value increased since last tick, scale the new value.
  // The Unspent Cut: skills are skillSpeedPct % faster (cooldown shorter). Called from Qs() when it sets the cooldown.
  function cdMul(e) {
    var p = e && e.player;
    if (!on() || !p || !has(p, "unspent_cut")) return 1;
    var pct = T("unspent_cut").skillSpeedPct || 0;
    return pct > 0 ? 1 / (1 + pct / 100) : 1;
  }

  // ---- tooltips -------------------------------------------------------------------------
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fmtNum(v) { var r = Math.round(v * 10) / 10; return String(r); }
  function fillVars(text, item) {
    var id = item.uniqueId, c = T(id, item);
    return String(text).replace(/\{(\w+)\}/g, function (_, k) {
      if (k === "skillMulText" || k === "wardenMulText" || k === "tankMulText") { /* v89f: plain wording from the multiplier (2 = double damage); data rules.text.mulWords / mulFormat. v91c: Kiln's Due's warden / tank numbers */
        var mul = k === "wardenMulText" ? (c.wardenSkillMul || c.skillMul) : k === "tankMulText" ? (c.tankSkillMul || c.skillMul) : c.skillMul, tx0 = TX(), words = tx0.mulWords || {}, key = String(mul);
        return words[key] || fmtTx(tx0.mulFormat || "{n}x damage", { n: String(Math.round(mul * 100) / 100) }); /* v91c: two decimals so 1.35 / 1.25 print as written */
      }
      if (k === "pct") {
        var type = { rowmother: "rowmother", echo_palms: "delayed_echo", splitreed: "splitreed", firstblow_targe: "firstblow", feintboard: "feintboard" }[id];
        return type ? fmtNum(pctOf(item, type, c.bitePct || c.splitPct || 50)) : "";
      }
      return c[k] != null ? fmtNum(c[k]) : "";
    });
  }
  function extraTooltip(item) {
    if (!on() || !item || !item.uniqueId || ALL.indexOf(item.uniqueId) < 0) return "";
    var id = item.uniqueId, d = defOf(id) || {}, h = "";
    if (d.classWeapon && d.classId) {
      /* v89g t1266u: the class name lives on the small requirements line, not a separate Requires class block. */
      h += '<div class="ttpc-tag" data-ttpc-tag="1">' + esc(TX().classTag || "Class weapon \u00b7 Ashen and above \u00b7 T30+ Ember Rift bosses only") + "</div>";
    }
    var bl = bonusLines(id);
    if (bl.length) h += '<div class="ttpc-bonus" data-ttpc-bonus="1"><span class="ttpc-cost-head">' + esc(TX().bonusHead || "Bonus") + ":</span> " + esc(bl.join(" ")) + "</div>";
    var costs = costLines(id);
    if (costs && costs.length) {
      h += '<div class="ttpc-cost" data-ttpc-cost="1"><span class="ttpc-cost-head">' + esc(TX().costHead || "Cost") + ":</span> " + esc(costs.join(" ")) + "</div>";
    }
    return h;
  }
  /* v89d: Cost lines come from data (rules.items[id].costLines) plus the numbers in rules.items[id].penalty, so the card always matches the tuning.
     Old built-in lines stay only for the regular uniques that have a Cost line. */
  var COSTS = {
    open_palms: ["Every 4th swing spends half your shield defense for 4s."],
    standing_tower: ["Only while you stand still; it fades when you step."],
    graven_debt: ["When the bank overflows its cap, you are stunned for 1.5s."],
    deferred_coil: ["The postponed damage is still paid, over the next 4s."]
  };
  function fmtTx(t, o) { return String(t || "").replace(/\{(\w+)\}/g, function (_, k) { return o[k] != null ? o[k] : ""; }); }
  function penaltyLines(id) {
    var pen = T(id).penalty, tx = TX(), out = [];
    if (!pen) return out;
    if (pen.damageTakenPct) out.push(fmtTx(tx.penaltyDamageTaken || "You take {n}% more damage.", { n: pen.damageTakenPct }));
    return out;
  }
  function bonusLines(id) {
    var b = T(id).bonus, tx = TX(), out = [];
    if (!b) return out;
    if (b.damageDealtPct) out.push(fmtTx(tx.bonusDamageDealt || "You deal {n}% more damage.", { n: b.damageDealtPct }));
    return out;
  }
  function costLines(id) {
    var c = T(id);
    if (c.costLines || c.penalty) return (c.costLines || []).map(function (l) { return fmtTx(l, c); }).concat(penaltyLines(id));
    return COSTS[id];
  }


  function wrapTooltip() {
    if (!root.ABEffects || !ABEffects.tooltipHtml || ABEffects.__ttpc) return;
    ABEffects.__ttpc = true;
    var orig = ABEffects.tooltipHtml;
    ABEffects.tooltipHtml = function (item) {
      /* v89f: the base card fills {vars} only from the effect spec; lend it the rules numbers and the plain-words multiplier for this call only */
      var lent = [], spec = null;
      try {
        if (item && item.uniqueId && ALL.indexOf(item.uniqueId) >= 0) {
          spec = item.effect || (defOf(item.uniqueId) || {}).effect || null;
          var rc = T(item.uniqueId, item);
          if (spec && rc) {
            Object.keys(rc).forEach(function (k) { if ((typeof rc[k] === "number") && spec[k] == null) { spec[k] = rc[k]; lent.push(k); } });
            if (rc.skillMul != null && spec.skillMulText == null) { spec.skillMulText = fillVars("{skillMulText}", item); lent.push("skillMulText"); }
            if (rc.skillMul != null && spec.wardenMulText == null) { spec.wardenMulText = fillVars("{wardenMulText}", item); lent.push("wardenMulText"); }
            if (rc.skillMul != null && spec.tankMulText == null) { spec.tankMulText = fillVars("{tankMulText}", item); lent.push("tankMulText"); }
          }
        }
      } catch (err0) { /* card still renders */ }
      var a;
      try { a = orig.apply(this, arguments) || ""; } finally { if (spec) lent.forEach(function (k) { delete spec[k]; }); }
      try {
        if (item && item.uniqueId && ALL.indexOf(item.uniqueId) >= 0) {
          a = a.replace(/>([^<]*\{\w+\}[^<]*)</g, function (m0, body) { return ">" + fillVars(body, item) + "<"; });
          a += extraTooltip(item);
        }
      } catch (err) { /* keep base tooltip */ }
      return a;
    };
  }
  function ensureStyle() {
    if (!root.document || document.getElementById("ab-ttpc-style")) return;
    var st = document.createElement("style"); st.id = "ab-ttpc-style";
    st.textContent = ".ttpc-class{display:block;width:100%;box-sizing:border-box;color:#bfae92;font-weight:400;font-size:11px;line-height:1.25;letter-spacing:normal;white-space:nowrap;margin:2px 0}.ttpc-class.is-miss,.ttpc-class[data-ttpc-class-miss]{color:#ff3b3b}.ttpc-tag{display:block;color:#ffb6e8;font-size:.9em;opacity:.9}.ttpc-cost{display:block;color:#ff8a7a;margin:3px 0 2px;line-height:1.3}.ttpc-cost-head{font-weight:700}.ttpc-bonus{display:block;color:#9be08f;margin:3px 0 2px;line-height:1.3}";
    document.head.appendChild(st);
  }

  // ---- TEST tools: All new uniques ---------------------------------------------------------
  function allNewUniques() {
    var B = root.ABSTG_BRIDGE, e = state(); if (!B || !e || !e.player) return null;
    var cfg = R().allNew || {}, ilvl = cfg.ilvl || 80, tier = cfg.tier || "mythical";
    var bag = 0, stash = 0, skip = 0, list = [];
    for (var i = 0; i < ALL.length; i++) {
      var it = B.dropUnique ? B.dropUnique(ALL[i], ilvl, tier) : null;
      if (!it) { skip++; continue; }
      it.identified = true;
      var where = giveOverflow(B, e.player, it);
      if (where === "bag") bag++; else if (where === "stash") stash++; else skip++;
      list.push({ id: ALL[i], name: it.name, ilvl: it.ilvl, tier: it.tier, where: where, classWeapon: !!it.classWeapon, ashen: !!it.ashen });
    }
    var tx = TX(), tpl = skip ? (tx.allNewToastSkip || "") : (tx.allNewToast || "");
    var msg = tpl.replace("{bag}", bag).replace("{stash}", stash).replace("{skip}", skip);
    if (B.toast && msg) B.toast(msg, "good");
    if (B.refresh) B.refresh();
    return { bag: bag, stash: stash, skip: skip, list: list };
  }
  function giveOverflow(B, p, it) {
    if (B.q(p.inventory, it)) return "bag";
    var L = root.ABLeData, tabs = (L && L.ensureTabs) ? (L.tabs(p) || []) : (p.stash ? [p.stash] : []);
    for (var i = 0; i < tabs.length; i++) if (tabs[i] && B.q(tabs[i], it)) return "stash";
    return null;
  }
  function buttonHtml() {
    var tx = TX();
    return '<button class="btn primary" data-act="tt-allnew" data-ttpc-allnew="1">' + esc(tx.allNewButton || "All new uniques") + "</button>" +
      '<p class="small muted">' + esc(tx.allNewHelp || "") + "</p>";
  }
  function wrapTestTools() {
    var G = root.ABSTG;
    if (!G || G.__ttpc) return;
    if (G.render) {
      var r0 = G.render;
      G.render = function () {
        var html = r0.apply(this, arguments);
        if (typeof html === "string" && html.indexOf("tt-alluniques") >= 0 && html.indexOf("tt-allnew") < 0) {
          html = html.replace(/(<button class="btn" data-act="tt-alluniques">[^<]*<\/button>)/, "$1" + buttonHtml());
        }
        return html;
      };
    }
    if (G.act) {
      var a0 = G.act;
      G.act = function (act) {
        if (act === "tt-allnew") { allNewUniques(); return; }
        return a0.apply(this, arguments);
      };
    }
    G.__ttpc = true;
  }

  // ---- wrapping core hooks -------------------------------------------------------------------
  function wrapTree() {
    if (!root.ABTree || ABTree.__ttpc) return;
    ABTree.__ttpc = true;
    var pre = ABTree.preDamage;
    ABTree.preDamage = function (e, t, a) { var r = pre.apply(this, arguments); try { markMinion(e, t, a); preDamage(e, t, a); } catch (err) { console.warn("ABTtpc pre", err); } return r; };
    var post = ABTree.postSheet;
    ABTree.postSheet = function (p, sheet) { var r = post.apply(this, arguments); try { return postSheet(p, r || sheet); } catch (err) { return r; } };
    var tk = ABTree.tick;
    ABTree.tick = function (e, dt, freeze) { var r = tk.apply(this, arguments); try { if (!freeze) { tick(e, dt); } } catch (err) { console.warn("ABTtpc tick", err); } return r; };
    var wc = ABTree.wrapCast;
    ABTree.wrapCast = function (e, def) { var r = wc.apply(this, arguments); try { if (def) onCast(e, def.id); } catch (err) { console.warn("ABTtpc cast", err); } return r; };
  }
  // Skills outside trees run through abHiRaw; detect casts by cooldown changes in skillSpeed, and dash windows there.
  function bindBus() {
    if (!root.ABBus || bindBus.done) return;
    bindBus.done = true;
    ABBus.on("combat:hit", function (ev) { try { onHit(ev); } catch (err) { console.warn("ABTtpc hit", err); } });
    ABBus.on("combat:playerHurt", function (ev) { try { onHurt(ev); } catch (err) { console.warn("ABTtpc hurt", err); } });
    ABBus.on("combat:friendlyHit", function (ev) { try { onFriendHit(ev); } catch (err) { console.warn("ABTtpc friend", err); } });
    ABBus.on("combat:killed", function (ev) { try { onKilled(ev); } catch (err) { console.warn("ABTtpc killed", err); } });
  }
  function install() {
    wrapTree(); wrapSustain(); wrapBeam(); wrapTooltip(); wrapTestTools(); bindBus(); ensureStyle();
  }
  var tries = 0;
  var timer = setInterval(function () { install(); if (++tries > 40) clearInterval(timer); }, 250);
  if (root.document) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install); else install();
  }

  root.ABTtpc = {
    ALL: ALL, CLASS_WEAPONS: CW, REGULARS: REG,
    poolBlock: poolBlock, classWhy: classWhy, blocksCheat: blocksCheat, stunned: stunned, castBlock: castBlock,
    dropSfx: dropSfx, convertBossDrops: convertBossDrops, thinAppendedAshen: thinAppendedAshen, pickClassWeapon: pickClassWeapon,
    lockClassWeapon: lockClassWeapon, vendorClassWeapon: vendorClassWeapon, sourceOf: sourceOf, pityChance: pityChance, pityGet: pityGet, resetClassWeaponPity: resetClassWeaponPity, isOwnClassWeapon: isOwnClassWeapon, cwIlvl: cwIlvl, onProjectileHit: onProjectileHit,
    costMul: costMul, lifeCostOf: lifeCostOf, ultRule: ultRule, noVanish: noVanish, noHideStrike: noHideStrike, penaltyLines: penaltyLines, bonusLines: bonusLines, costLines: costLines, penaltyOf: penaltyOf, bonusOf: bonusOf, takenPctOf: takenPctOf, dealtPctOf: dealtPctOf, alwaysOn: alwaysOn, flaskMul: flaskMul, allNewUniques: allNewUniques, cdMul: cdMul,
    isClassWeaponItem: isClassWeaponItem, pctOf: pctOf, stats: stats, S: S, install: install, dbg: dbg,
    // test hook: record non-tree casts (called by skillSpeed detection)
    onCast: onCast
  };
})(typeof window !== "undefined" ? window : globalThis);
