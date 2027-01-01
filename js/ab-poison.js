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
  var FALLBACK_MAIN_STAT = { cinder_warden: "strength", reed_caller: "energy", briar_stalker: "dexterity", salt_reaver: "dexterity", bell_chanter: "energy" };
  function mainStatInfo(e) {
    var p = (e && e.player) || {}, sh = (e && e.sheet) || {}, cid = p.classId || "";
    var stat = null, list = D().classes;
    if (Array.isArray(list)) {
      for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === cid && list[i].mainStat) { stat = list[i].mainStat; break; }
    } else if (list && list[cid] && list[cid].mainStat) {
      stat = list[cid].mainStat;
    }
    stat = stat || FALLBACK_MAIN_STAT[cid] || "dexterity";
    if (stat === "strength") return { stat: "strength", key: "str", label: "Strength", val: Math.max(0, sh.str || 0) };
    if (stat === "energy") return { stat: "energy", key: "ene", label: "Energy", val: Math.max(0, sh.ene || 0) };
    return { stat: "dexterity", key: "dex", label: "Dexterity", val: Math.max(0, sh.dex || 0) };
  }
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
    /* r451 (Scott t2534u-t2535u): poison scales with each class's own main stat at coreStatK. */
    var ms = mainStatInfo(e);
    var dexCore = ms.val * num(TU.coreStatK, 0.001);
    var pct = Math.max(0, sh[el === "fire" ? "fireMult" : el === "cold" ? "coldMult" : el === "light" ? "lightMult" : el === "phys" ? "r442PhysMult" : "poisonMult"] || 0);
    var venomBonus = treeFlat * num(c.treeFlatShare, 0.5) / 100 + (isStalker(e) ? vrk("deep_rot") * num(c.deepRotPctPerRank, 1.5) / 100 : 0);
    var perStackBonus = 0;
    if (isStalker(e)) {
      perStackBonus += vrk("full_sacs") * num(c.fullSacsPctPerRank, 2) / 100;
      if (vrk("thousandfold_venom") > 0) perStackBonus += (num(c.eightfoldPct, 25) + num(c.eightfoldPctPerRank, 1.5) * (vrk("thousandfold_venom") - 1)) / 100;
    }
    /* r451 (Scott t2521u, t2527u): Hide Vitality bonus and Bitter Brew self-poison bonus on poison ticks. */
    var vitBonus = 0, selfBonus = 0;
    if (htOn(e)) {
      var sr = htRank(e, "soft_step"), sp = htP("soft_step");
      if (sr > 0 && sp.vitPoisonPerPt) vitBonus = Math.max(0, sh.vit || 0) * htV(sp.vitPoisonPerPt, sr) / 100;
      selfBonus = htSelfPoisonBonus(e);
    }
    /* vr remains the character's learned Venom ranks, as before. */
    var hideMul = 1;
    if (htOn(e) && htRank(e, "mark_quarry") > 0) hideMul = num(htP("mark_quarry").hidePoisonMul, 1);
    var dps = (base + flat + (barbedFlat || 0)) * (1 + dexCore) * (1 + pct) * (1 + venomBonus) * (1 + perStackBonus) * (1 + vitBonus) * (1 + selfBonus) * hideMul;
    return { base: base, flat: flat, venomRanks: vr, dexCore: dexCore, coreStatName: ms.label, pct: pct, venomBonus: venomBonus, perStackBonus: perStackBonus, vitBonus: vitBonus, selfBonus: selfBonus, dps: dps };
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
    var per = partsFor(e, el).dps;
    var c = C(), mx = capFor(e, el);
    var marks = [1, 100, mx];
    var vals = marks.map(function (n) {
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
    var c = C(), d = num(c.baseDuration, 5.5) + (own ? treeRank(e, "long_bite") : 0) * 0.22;
    var sd = skillId && def(skillId), r = skillId ? Math.max(1, treeRank(e, skillId)) : 1;
    if (sd && sd.params && sd.params.poisonDur) d += sd.params.poisonDur * (r - 1);
    d += Math.max(0, ((e.sheet || {}).poisonDur || 0));
    return d;
  }
  function duration(e, skillId) { return durationFor(e, skillId, "poison"); }
  function capFor(e, el) {
    var c = C(), n = num(c.cap, 500);
    if (isStalker(e) && venomElem(e) === (el || "poison")) n += treeRank(e, "full_sacs") * num(c.fullSacsCapPerRank, 5) | 0;
    return Math.max(1, n);
  }
  function cap(e) { return capFor(e, "poison"); }

  function extraStackChance(e) {
    var c = C(), sh = (e && e.sheet) || {};
    var pct = Math.max(0, num(sh.poisonExtraStackChance, 0));
    if (isStalker(e)) {
      pct += treeRank(e, "deep_rot") * num(c.deepRotExtraStackChancePerRank, 2);
      pct += treeRank(e, "barbs") * num(c.barbsExtraStackChancePerRank, 3);
    }
    return pct;
  }
  function rollExtraStacks(e, a) {
    if (!a || a._barbed || a.source === "world" || a._poisonStacks > 0) return 0;
    var pct = extraStackChance(e);
    if (!(pct > 0)) return 0;
    var whole = Math.floor(pct / 100);
    var rem = pct - whole * 100;
    return whole + (rem > 0 && Math.random() * 100 < rem ? 1 : 0);
  }

  function stalkerSustainPct(e) {
    var sc = C().stalkerSustain || {};
    if (sc.enabled === false || !isStalker(e)) return 0;
    if (htRank(e, "soft_step") > 0) return 0; // Separate from Hide tank's poison heal
    if (!(treeRank(e, "deep_rot") > 0 || treeRank(e, "wider_net") > 0)) return 0;
    return Math.max(0, num(sc.pctPerStack, 0.05));
  }
  function stalkerSustainHeal(e, a, n) {
    if (!(n > 0) || !a || a._barbed || a.source === "world") return 0;
    var pct = stalkerSustainPct(e);
    if (!(pct > 0)) return 0;
    var p = e && e.player, life = (e && e.sheet && e.sheet.life) || 0;
    if (!p || p.dead || !(p.hp > 0) || !(life > 0)) return 0;
    var raw = life * (pct / 100) * n * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1); /* r463 N-GlobalHealCut */
    var before = p.hp;
    p.hp = Math.min(life, before + raw);
    var got = Math.max(0, p.hp - before);
    if (got > 0) root.ABPoison.stats.sustainHealed = (root.ABPoison.stats.sustainHealed || 0) + got;
    return got;
  }

  // stacks one application adds (before random extra-stack chance & Blighted debuff)
  function stacksFor(e, a) {
    var c = C(), id = a && (a.skill || null), base = 1;
    if (a && a._poisonStacks > 0) {
      base = a._poisonStacks;
    } else if (!id) {
      base = num(c.weaponStacks, 3);
    } else {
      var sd = def(id), r = Math.max(1, treeRank(e, id));
      if (sd && sd.params && sd.params.poisonStacks) {
        var ps = sd.params.poisonStacks;
        base = Math.max(1, Math.floor(ps[0] + (r - 1) * (ps[1] || 0)));
      } else {
        base = num(c.weaponStacks, 3);
      }
    }
    if (a && !a._barbed && a.source !== "world" && !(a._poisonStacks > 0)) {
      var addGear = Math.max(0, Math.floor(num((e && e.sheet && e.sheet.poisonStacksAdd), 0)));
      base += addGear;
    }
    if (a && a._poisonMul > 0 && a._poisonMul !== 1) {
      base = Math.max(1, Math.round(base * a._poisonMul));
    }
    return Math.max(1, base);
  }

  function aggCount(list) {
    if (!list) return 0;
    if (list._agg) return list.n || 0;
    return list.length || 0;
  }
  function getAgg(m) {
    if (!m || !m._abPs) return null;
    if (m._abPs._agg) return m._abPs;
    /* Legacy array shim (if an external test pushes a raw array onto m._abPs) */
    var arr = m._abPs, b = 0, refSum = 0, tmax = 0;
    for (var i = 0; i < arr.length; i++) {
      var s = arr[i]; if (!s) continue;
      if (s.barbed) { b++; refSum += s.r445Ref || 0; }
      if (s.t > tmax) tmax = s.t;
    }
    var ag = { _agg: 1, n: arr.length, length: arr.length, barbed: b, r445RefSum: refSum, t: tmax || 5.5 };
    m._abPs = ag;
    return ag;
  }
  function makeAgg(n, barbed, refSum, t) {
    n = Math.max(0, Math.floor(n));
    barbed = Math.max(0, Math.min(n, Math.floor(barbed || 0)));
    var ag = {
      _agg: 1, n: n, length: n, barbed: barbed,
      r445RefSum: barbed > 0 ? Math.max(0, refSum || 0) : 0,
      t: Math.max(0, t || 0),
      every: function (fn) { return this.n === 0 ? true : !!fn({ t: this.t, barbed: this.barbed > 0 ? 1 : 0 }, 0, this); },
      map: function (fn) { var out = []; for (var i = 0; i < this.n; i++) out.push(fn({ t: this.t }, i, this)); return out; }
    };
    Object.defineProperty(ag, "0", { get: function () { return this.n > 0 ? { t: this.t } : undefined; }, enumerable: false });
    return ag;
  }
  function capAgg(ag, mx) {
    mx = safeCap(mx);
    if (!ag || !(ag.n > mx)) return;
    if (ag.barbed > 0) {
      var ratio = mx / ag.n;
      var newB = Math.min(mx, Math.round(ag.barbed * ratio));
      ag.r445RefSum = ag.barbed > 0 ? ag.r445RefSum * (newB / ag.barbed) : 0;
      ag.barbed = newB;
    }
    ag.n = mx;
    ag.length = mx;
  }

  // resist shred: % poison resistance removed from the foe (0.3%/stack, cap 60 at 200 stacks)
  function shredFor(e, m, el, list) {
    el = el || "poison";
    var c = C(), n = aggCount(list || (m && m._abPs)), s = n * num(c.shredPerStack, 0.3);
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

  /* r450 N-PoisonFreeze: safe stack caps and counts. */
  var STACK_HARD_MAX = 10000;
  function safeCap(mx) { mx = Math.floor(+mx); return isFinite(mx) && mx >= 1 ? mx : 1; }
  function safeN(n) { n = +n; if (!isFinite(n)) return n > 0 ? STACK_HARD_MAX : 0; return Math.min(n, STACK_HARD_MAX); }
  function trimStacks(list, mx) {
    mx = safeCap(mx);
    if (!list) return;
    if (list._agg) { capAgg(list, mx); return; }
    if (!(list.length > mx)) return;
    if (list.length - mx === 1 || list.length <= 64) {
      var guard = 0;
      while (list.length > mx && guard++ < STACK_HARD_MAX * 2) {
        var k = 0; for (var q = 1; q < list.length; q++) if (list[q].t < list[k].t) k = q; list.splice(k, 1);
      }
      return;
    }
    var idx = [];
    for (var i = 0; i < list.length; i++) idx.push(i);
    idx.sort(function (a, b) { var d = list[a].t - list[b].t; if (d < 0) return -1; if (d > 0) return 1; return a - b; });
    var drop = {};
    for (var j = 0; j < list.length - mx; j++) drop[idx[j]] = 1;
    var keep = [];
    for (var z = 0; z < list.length; z++) if (!drop[z]) keep.push(list[z]);
    list.length = 0;
    for (var y = 0; y < keep.length; y++) list.push(keep[y]);
  }
  function refresh(e, m) {
    var ag = getAgg(m);
    if (!ag || !(ag.n > 0) || !(ag.t > 0)) { m._abPs = null; if (m.poison && m.poison.stacks) m.poison = null; return; }
    var low = lowMul(ag.n, "poison");
    var rm = resistMul(e, m) * ((e.player && e.player.hexT > 0) ? 0.85 : 1);
    var per = stackDps(e) * low * rm;
    var offN = Math.max(0, ag.n - ag.barbed);
    var sum = offN * per;
    if (ag.barbed > 0) {
      sum += (ag.barbed * barbedDps(e, "poison") + ag.r445RefSum) * rm;
    }
    var old = m.poison && m.poison.t > 0 ? m.poison : null;
    var iv = tickIv(e);
    m.poison = { dps: sum, t: ag.t, tick: old && old.tick > 0 ? Math.min(old.tick, iv) : Math.min(0.4, iv), iv: iv, stacks: ag.n, per: per };
    m._abPsOwner = e;
  }
  function spitExtraStacks(e) {
    var sc = spitCfg(), base = Math.max(0, num(sc.extraStacks, 3));
    var perR = num(sc.extraStacksPerRank, 0.15);
    var r = e ? Math.max(1, treeRank(e, "spit")) : 1;
    return base + Math.floor((r - 1) * perR);
  }
  function add(e, m, a, legacyDps, legacyDur) {
    if (m && m.boss && root.ABBossPhases && root.ABBossPhases.gateActive && root.ABBossPhases.gateActive(m)) return;
    if (!m || m.dead) return;
    var ag = getAgg(m);
    if (!ag) { ag = makeAgg(0, 0, 0, 0); m._abPs = ag; }
    if (a && a.skill === "spit" && a.source !== "world") { spitApply(m); m._r442Spit = null; }
    var n = stacksFor(e, a), dur = duration(e, a && a.skill), mx = safeCap(cap(e));
    n += rampExtra(a, ag.n);
    n += rollExtraStacks(e, a);
    if (spitOn(m) && (!m._r442Spit || m._r442Spit === "poison")) {
      var ex = spitExtraStacks(e);
      n += ex;
      root.ABPoison.stats.spitBonus += ex;
    }
    n = safeN(n);
    if (n > 0) {
      /* r451/r460 (Scott t2528u): every new stack refreshes the shared timer on all existing stacks. */
      if (ag.t < dur) ag.t = dur;
      ag.n += n;
      ag.length = ag.n;
      if (a && a._barbed) {
        ag.barbed += n;
        ag.r445RefSum += n * (a._r445Ref || 0);
      }
    }
    capAgg(ag, mx);
    refresh(e, m);
    if (n > 0) stalkerSustainHeal(e, a, n);
    root.ABPoison.stats.applied += n;
    root.ABPoison.stats.maxStacks = Math.max(root.ABPoison.stats.maxStacks, ag.n);
  }
  function copyStacks(e, from, to, extra) {
    if (to && to.boss && root.ABBossPhases && root.ABBossPhases.gateActive && root.ABBossPhases.gateActive(to)) return;
    var src = getAgg(from); if (!src || !(src.n > 0) || !to || to.dead) return 0;
    var dst = getAgg(to); if (!dst) { dst = makeAgg(0, 0, 0, 0); to._abPs = dst; }
    var mx = safeCap(cap(e)), nt = src.t + (extra || 0);
    if (dst.t < nt) dst.t = nt;
    /* r467 N-PoisonPackStacking: a spread raises the neighbour up to the dead foe's stacks (bounded copy),
       never adds the full count on top, so deaths in a pack cannot compound stacks past what was applied. */
    var before = dst.n, addN = Math.max(0, src.n - dst.n);
    dst.n = before + addN;
    dst.length = dst.n;
    if (addN > 0 && src.n > 0) {
      var wantB = Math.round(src.barbed * (dst.n / src.n));
      if (wantB > dst.barbed) { dst.r445RefSum += src.barbed > 0 ? src.r445RefSum * ((wantB - dst.barbed) / src.barbed) : 0; dst.barbed = Math.min(dst.n, wantB); }
    }
    if (!(dst.barbed > 0)) dst.r445RefSum = 0;
    capAgg(dst, mx);
    refresh(e, to);
    return src.n;
  }
  // ---- TTPC-318 Spit: Blighted debuff (data/poison-stacks.json spitDebuff) ----
  function spitCfg() { return C().spitDebuff || {}; }
  function spitEnabled() { return C().enabled !== false && spitCfg().enabled !== false; }
  function spitOn(m) { return !!(spitEnabled() && m && m._abSpit > 0); }
  function spitApply(m) {
    if (m && m.boss && root.ABBossPhases && root.ABBossPhases.gateActive && root.ABBossPhases.gateActive(m)) return;
    if (!spitEnabled() || !m || m.dead) return false;
    m._abSpit = num(spitCfg().duration, 6); root.ABPoison.stats.spitApplied++;
    return true;
  }
  var guardStats = { spreadBlocked: 0, lostDepthBlocked: 0 };
  var spitSpreading = typeof Set !== "undefined" ? new Set() : null;
  function spitSpread(e, t) {
    if (!spitOn(t) || !e || !e.world) return 0;
    if (spitSpreading && spitSpreading.has(t)) { guardStats.spreadBlocked++; return 0; }
    if (spitSpreading) spitSpreading.add(t);
    try { return spitSpreadInner(e, t); } finally { if (spitSpreading) spitSpreading.delete(t); }
  }
  function spitSpreadInner(e, t) {
    if (!spitOn(t) || !e || !e.world) return 0;
    if (t._r442Spit && t._r442Spit !== "poison") { t._abSpit = 0; t._r442Spit = null; return 0; }
    var c = spitCfg(), R = num(c.spreadRadius, 3.8), share = num(c.spreadStackShare, 0.5);
    var src = getAgg(t);
    var srcN = src ? src.n : 0;
    var give = srcN ? safeN(Math.max(1, Math.round(srcN * share))) : 0, n = 0;
    var giveB = (srcN && src.barbed > 0) ? Math.min(give, Math.round(src.barbed * (give / srcN))) : 0;
    var giveRef = (src && src.barbed > 0 && giveB > 0) ? src.r445RefSum * (giveB / src.barbed) : 0;
    var mx = safeCap(cap(e));
    for (var i = 0; i < e.world.monsters.length; i++) {
      var m = e.world.monsters[i]; if (!m || m.dead || m === t || m.friendly) continue;
      if (Math.hypot(m.x - t.x, m.y - t.y) > R) continue;
      m._abSpit = num(c.duration, 6);
      if (give) {
        var dst = getAgg(m); if (!dst) { dst = makeAgg(0, 0, 0, 0); m._abPs = dst; }
        if (dst.t < src.t) dst.t = src.t;
        /* r467 N-PoisonPackStacking: Blight spread adds its share only up to the dying foe's stack count (bounded, never compounds). */
        var g2 = Math.max(0, Math.min(give, srcN - dst.n));
        if (g2 > 0) {
          dst.n += g2;
          dst.length = dst.n;
          if (give > 0) { dst.barbed = Math.min(dst.n, dst.barbed + giveB * (g2 / give)); dst.r445RefSum += giveRef * (g2 / give); }
        }
        capAgg(dst, mx);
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
      var ag = getAgg(m);
      ag.t -= dt;
      if (ag.t <= 0) { m._abPs = null; if (m.poison && m.poison.stacks) m.poison = null; continue; }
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
  function fmtH(v) { var t = fmt(v); if (v > 0 && Number(t) === 0) t = (Math.round(v * 10000) / 10000).toString(); return t; } /* r463: a cut heal must never display as 0 */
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
      if (P.dexCore > 0) fx.push((P.coreStatName || "Dexterity") + " x" + fmt(1 + P.dexCore));
      if (P.pct > 0) fx.push("poison % x" + fmt(1 + P.pct));
      if (P.venomBonus > 0) fx.push("Venom tree x" + fmt(1 + P.venomBonus));
      if (P.perStackBonus > 0) fx.push("per-stack x" + fmt(1 + P.perStackBonus));
      if (P.vitBonus > 0) fx.push("Vitality x" + fmt(1 + P.vitBonus));
      if (P.selfBonus > 0) fx.push("Bitter Brew x" + fmt(1 + P.selfBonus));
      var ec = extraStackChance(e);
      if (ec > 0) out.push("+" + fmt(ec) + "% chance for an extra poison stack per application.");
      out.push("Each stack/s: " + fmt(P.base) + " base + " + fmt(P.flat) + " flat poison" + (fx.length ? ", " + fx.join(", ") : "") + ". Venom ranks " + P.venomRanks + ". Cannot crit.");
    }
    if (id === "spit" && spitEnabled()) {
      var sc = spitCfg(), ex = spitExtraStacks(e);
      out.push((sc.name || "Blighted") + " for " + fmt(num(sc.duration, 6)) + "s: every poison hit on this foe adds " + ex + " extra stack" + (ex === 1 ? "" : "s") + ".");
      out.push("When a " + (sc.name || "Blighted") + " foe dies, the " + (sc.name || "Blighted").replace(/ed$/, "") + " spreads to foes within " + fmt(num(sc.spreadRadius, 3.8)) + " tiles with " + Math.round(num(sc.spreadStackShare, 0.5) * 100) + "% of its poison stacks.");
    }
    if (id === "needle") { var b = bouncesFor(r); out.push("Bounces to " + b + " more foe" + (b === 1 ? "" : "s") + " nearby, unpoisoned foes first (+1 bounce every 6 ranks)."); }
    if (id === "needle" || id === "spit" || id === "miasma" || id === "gall_shot") out.push("Poisoned foes lose " + fmt(num(C().shredPerStack, 0.3)) + "% Poison Resistance per stack (up to " + fmt(num(C().shredCap, 60)) + "%)" + (isStalker(e) && treeRank(e, "virulence") ? " plus " + fmt(treeRank(e, "virulence") * num(C().nextHostShredPerRank, 0.5)) + "% from The Next Host" : "") + ".");
    if (id === "virulence") out.push("Shred: poisoned foes lose " + fmt(treeRank(e, "virulence") * num(C().nextHostShredPerRank, 0.5)) + "% Poison Resistance (rank " + treeRank(e, "virulence") + ").");
    var ve = venomElem(e);
    var vi = ve === "poison" ? tickIv(e) : (isStalker(e) && treeRank(e, "thousandfold_venom") > 0 ? num(C().eightfoldTick, 0.3) : 0.5);
    if (id === "full_sacs") out.push("Each stack deals +" + fmt(treeRank(e, "full_sacs") * num(C().fullSacsPctPerRank, 2)) + "% damage. Stack cap " + capFor(e, ve) + ".");
    if (id === "thousandfold_venom") { var tr = treeRank(e, "thousandfold_venom"); out.push("Each stack deals +" + fmt(num(C().eightfoldPct, 25) + num(C().eightfoldPctPerRank, 1.5) * Math.max(0, tr - 1)) + "% damage and ticks every " + fmt(vi) + "s. Poisoned foes lose " + fmt(num(C().eightfoldShred, 10) + num(C().eightfoldShredPerRank, 0.5) * Math.max(0, tr - 1)) + "% Poison Resistance. Every poison source stacks up to " + capFor(e, ve) + " stacks without it."); }
    if (id === "long_bite") out.push("Poison lasts " + fmt(durationFor(e, null, ve)) + "s.");
    if (id === "deep_rot") {
      out.push("+" + fmt(treeRank(e, "deep_rot") * num(C().deepRotExtraStackChancePerRank, 2)) + "% chance for an extra poison stack per application.");
      var hmS = (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1); /* r463 N-GlobalHealCut */
      var spPct = num((C().stalkerSustain || {}).pctPerStack, 0.05), sLife = (e.sheet && e.sheet.life) || 0;
      if (spPct > 0 && !(htRank(e, "soft_step") > 0)) out.push("Heals " + fmtH(sLife * spPct * hmS / 100) + " life (" + fmtH(spPct * hmS) + "% of max life) per poison stack you apply.");
    }
    if (id === "wider_net") {
      var hmS = (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1); /* r463 N-GlobalHealCut */
      var wnPct = num((C().stalkerSustain || {}).pctPerStack, 0.05), wLife = (e.sheet && e.sheet.life) || 0;
      if (wnPct > 0 && !(htRank(e, "soft_step") > 0)) out.push("Heals " + fmtH(wLife * wnPct * hmS / 100) + " life (" + fmtH(wnPct * hmS) + "% of max life) per poison stack you apply.");
    }
    if (id === "barbs") out.push("+" + fmt(treeRank(e, "barbs") * num(C().barbsExtraStackChancePerRank, 3)) + "% chance for an extra poison stack per application.");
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
  var htStats = { healed: 0, bursts: 0, surges: 0, pulses: 0, pulls: 0, auraTicks: 0, brewCasts: 0, selfDrain: 0, cheatDeaths: 0, clubHeals: 0, draughtCasts: 0 };
  function htLifeBonus(e, r) {
    var rank = r == null ? barbedRank(e) : r;
    return htOn(e) && rank > 0 ? Math.max(0, e.sheet.life || 0) * htV(htP("barbed_coat").lifePoisonPct, rank) / 100 : 0;
  }
  function htHitStacks(e, r) {
    var rank = r == null ? barbedRank(e) : r;
    if (!(rank > 0)) return 1;
    var pr = htP("barbed_coat");
    return Math.max(1, Math.floor(htV(pr.hitStacks || [3, 0.15], rank)));
  }
  function htBurstStacks(e, r) {
    var rank = r == null ? barbedRank(e) : r;
    var b = htP("barbed_coat").burst || {};
    return Math.max(1, Math.floor(htV(b.stacks != null ? b.stacks : [4, 0.15], Math.max(1, rank))));
  }
  function htFoes(e, radius, cx, cy) {
    var p = e && e.player, w = e && e.world;
    if (!p || !w) return [];
    var ox = cx != null ? cx : p.x, oy = cy != null ? cy : p.y;
    return (w.monsters || []).filter(function (m) {
      return m && !m.dead && !m.friendly && !(m.hp != null && m.hp <= 0) &&
        Math.hypot(m.x - ox, m.y - oy) <= radius + (m.radius || 0.3);
    });
  }
  function htAffected(e, m) {
    var el = barbedElem(e);
    if (el === "poison") return !!((m._abPs && m._abPs.length) || (m.poison && m.poison.t > 0));
    return !!((m._r442Stacks && m._r442Stacks[el] && m._r442Stacks[el].length) || (m._r442 && m._r442[el] > 0));
  }
  function htEnemyStacks(e, m) {
    var el = barbedElem(e);
    if (el === "poison") return (m && m._abPs) ? m._abPs.length : (m && m.poison && m.poison.t > 0 ? 1 : 0);
    if (m && m._r442Stacks && m._r442Stacks[el]) return m._r442Stacks[el].length;
    return (m && m._r442 && m._r442[el] > 0) ? 1 : 0;
  }
  /* r451 (Scott t2517u): core alchemist healing based on nearby poison stacks, boosted substantially vs 1 enemy. */
  function htStackHealInfo(e, radius, perStackPct, singleMul, capPct) {
    var foes = htFoes(e, radius), stacks = 0, affected = 0;
    for (var i = 0; i < foes.length; i++) {
      var n = htEnemyStacks(e, foes[i]);
      if (n > 0) { affected++; stacks += n; }
    }
    var counted = Math.min(100, stacks);
    var single = foes.length === 1 && affected === 1;
    var rawPct = counted * (perStackPct || 0) * (single ? (singleMul || 2.5) : 1);
    var pct = capPct > 0 ? Math.min(capPct, rawPct) : rawPct;
    var life = (e && e.sheet && e.sheet.life) || 0;
    return { foes: foes.length, affected: affected, stacks: stacks, counted: counted, single: single, pct: pct, amount: life * pct / 100 };
  }
  /* r451 (Scott t2527u): Bitter Brew self-poison state and bonuses. */
  function htSelfStacks(e) {
    var sp = e && e.player && e.player._htSelfPoison;
    return (sp && sp.t > 0 && sp.stacks > 0) ? sp.stacks : 0;
  }
  /* r463 (Scott t2589u): no stack cap, but buffs count at most bonusStackCap stacks so unlimited stacks cannot snowball. */
  function htSelfBonusStacks(e) {
    var n = htSelfStacks(e); if (!(n > 0)) return 0;
    var cap = num(htP("from_the_dark").bonusStackCap, 10);
    return cap > 0 ? Math.min(n, cap) : n;
  }
  function htSelfPoisonBonus(e) {
    var n = htSelfBonusStacks(e); if (!(n > 0)) return 0;
    var r = htRank(e, "from_the_dark"); if (!(r > 0)) return 0;
    return n * htV(htP("from_the_dark").poisonPctPerStack, r) / 100;
  }
  function htSelfThornsMul(e) {
    var n = htSelfBonusStacks(e); if (!(n > 0)) return 1;
    var r = htRank(e, "from_the_dark"); if (!(r > 0)) return 1;
    return 1 + n * htV(htP("from_the_dark").thornsPctPerStack, r) / 100;
  }
  function htSelfReduce(e) {
    var n = htSelfBonusStacks(e); if (!(n > 0)) return 0;
    var r = htRank(e, "from_the_dark"); if (!(r > 0)) return 0;
    return n * htV(htP("from_the_dark").reducePctPerStack, r);
  }
  function htSyncSelfBuff(e) {
    var p = e && e.player; if (!p) return;
    var sp = p._htSelfPoison;
    p.buffs = (p.buffs || []).filter(function (b) { return b && b.id !== "self_poison"; });
    if (sp && sp.t > 0 && sp.stacks > 0) {
      p.buffs.push({ id: "self_poison", name: "Bitter Brew (" + sp.stacks + ")", remaining: sp.t, stacks: sp.stacks, mods: {} });
    }
  }
  function htQuaffBrew(e, rank) {
    if (!htOn(e)) return 0;
    var p = e.player, pr = htP("from_the_dark");
    var addN = num(pr.addStacks, 3), dur = num(pr.duration, 8);
    var gate = num(pr.gainGateSec, 0.5), perWin = num(pr.maxGainPerSec, 2), win = num(pr.gainWindowSec, 1);
    var now = htNow(e), cur = htSelfStacks(e);
    var sp0 = p._htSelfPoison || {};
    /* r463 (Scott t2589u): no stack cap. Stack gain has a gate (gainGateSec) and a rate limit (maxGainPerSec per gainWindowSec).
       A quaff blocked by the gate or the rate adds no stacks but still refreshes the duration. */
    var log = (sp0.gains || []).filter(function (g) { return now - g.t < win - 1e-9; });
    var gained = log.reduce(function (a, g) { return a + g.n; }, 0);
    var add = addN;
    if (sp0.lastGain != null && now - sp0.lastGain < gate - 1e-9) add = 0;
    if (perWin > 0) add = Math.min(add, Math.max(0, perWin - gained));
    add = Math.max(0, Math.floor(add));
    var next = cur + add;
    if (add > 0) { log.push({ t: now, n: add }); }
    p._htSelfPoison = { stacks: next, t: dur, gains: log, lastGain: add > 0 ? now : sp0.lastGain };
    htSyncSelfBuff(e);
    htStats.brewCasts++;
    htRing(e, 1.6);
    return next;
  }
  function htCastDraught(e, rank) {
    if (!htOn(e)) return 0;
    var p = e.player, pr = htP("vanish"), r = rank || htRank(e, "vanish") || 1;
    var dur = num(pr.duration, 4), life = (e.sheet && e.sheet.life) || 0;
    var baseAmt = life * htV(pr.healPct, r) / 100;
    var st = htStackHealInfo(e, num(pr.stackHealRadius, 5), htV(pr.stackHealPct, r), num(pr.stackHealSingleMul, 2.5), num(pr.stackHealCapPct, 30));
    var total = baseAmt + st.amount;
    p._htDraught = { remaining: total, sec: dur, until: htNow(e) + dur };
    p.buffs = (p.buffs || []).filter(function (b) { return b && b.id !== "vanish"; });
    p.buffs.push({ id: "vanish", name: (htDef("vanish") || {}).name || "Mending Draught", remaining: dur, mods: {} });
    htStats.draughtCasts++;
    htRing(e, 2.0);
    return total;
  }
  function htClubHit(e, hitCount, rank) {
    if (!htOn(e) || !(hitCount > 0)) return 0;
    var pr = htP("mark_quarry"), r = rank || htRank(e, "mark_quarry") || 1;
    var life = (e.sheet && e.sheet.life) || 0;
    var perHit = life * htV(pr.hitHealPct, r) / 100 * Math.min(num(pr.hitHealMaxFoes, 5), hitCount);
    var st = htStackHealInfo(e, num(pr.stackHealRadius, 4.5), htV(pr.stackHealPct, r), num(pr.stackHealSingleMul, 2.5), num(pr.stackHealCapPct, 8));
    var healed = htHeal(e, perHit + st.amount);
    if (healed > 0) htStats.clubHeals++;
    return healed;
  }
  function htCheatDeath(e) {
    if (!htOn(e)) return false;
    var p = e.player, r = htRank(e, "last_briar");
    if (!(r > 0)) return false;
    p.cooldowns = p.cooldowns || {};
    if ((p.cooldowns.last_briar || 0) > 0) return false;
    var pr = htP("last_briar"), life = (e.sheet && e.sheet.life) || 1;
    var surv = num(pr.survivePct, 12), hotPct = htV(pr.hotPct || [24, 1.2], r), hotSec = num(pr.hotSec, 4);
    var cd = Math.max(30, htV(pr.cooldown || [75, -1], r));
    p.hp = Math.max(1, life * surv / 100);
    p.iframes = Math.max(p.iframes || 0, num(pr.iframes, 1.2));
    p._htSecondBreath = { remaining: life * hotPct / 100, sec: hotSec };
    p.cooldowns.last_briar = cd;
    p.buffs = (p.buffs || []).filter(function (b) { return b && b.id !== "last_briar"; });
    p.buffs.push({ id: "last_briar", name: (htDef("last_briar") || {}).name || "Second Breath", remaining: hotSec, mods: {} });
    htStats.cheatDeaths++;
    if (e.toasts) e.toasts.push({ text: ((htDef("last_briar") || {}).name || "Second Breath") + " keeps you on your feet.", t: 2.6, kind: "good" });
    if (e.sfx) e.sfx.push("shrine");
    htRing(e, 2.4);
    return true;
  }
  function htNow(e) { return +e.time || 0; }
  function htRing(e, radius, cx, cy, color) {
    e.effects = e.effects || [];
    e.effects.push({ type: "ring", x: cx != null ? cx : e.player.x, y: cy != null ? cy : e.player.y, radius: radius, t: 0.3, max: 0.3, color: color || "#b6e35a" });
  }
  function htHeal(e, amount) {
    var p = e && e.player;
    if (!p || p.dead || !(p.hp > 0) || !(amount > 0)) return 0;
    amount = amount * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1); /* r463 N-GlobalHealCut: every Hide heal passes here */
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
    /* r451 round 2: real per-second cap shared by the tank's DoT self-heals. Excess above the cap is discarded, not paid at 25%. */
    var give = Math.min(raw, Math.max(0, cap - used));
    if (!(give > 0)) return 0;
    var got = htHeal(e, give);
    h.push({ t: now, v: got });
    return got;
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
    var raw = base + (sh.life || 0) * htV(pr.lifeThornsPct, r) / 100 + Math.max(0, taken || 0) * htV(pr.takenThornsPct, r) / 100;
    return raw * htSelfThornsMul(e);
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
    var amount = (e.sheet.life || 0) * htV(pr.lifePct, r) / 100 * htSelfThornsMul(e);
    var stacksN = htBurstStacks(e, r);
    var H = root.ABTree && ABTree.tools && ABTree.tools.hooks();
    htStats.bursts++;
    htRing(e, pr.radius);
    htFoes(e, pr.radius).forEach(function (m) {
      /* Send the immediate poison burst as a reflected hit, without applying an extra stack or triggering on-hit procs. */
      if (H && H.apply && amount > 0) H.apply(e, m, { phys: amount, kind: "thorns", source: "player", canMiss: false, canCrit: false, canLeech: false });
      if (!m.dead && m.hp > 0) htApply(e, m, stacksN, 0);
    });
  }
  /* r450 N-PoisonFreeze: life-loss triggers may re-enter only a few levels deep within one damage event
     (a burst or flask that makes an enemy hurt you again). Separate hits start at depth 0, so no proc is skipped
     across hits and there is no cooldown. */
  var htLostDepth = 0, LOST_DEPTH_MAX = 6, guardStats = { lostBlocked: 0, lostCapped: 0, spreadBlocked: 0 };
  function htLost(e, lost) {
    if (htLostDepth >= LOST_DEPTH_MAX) { guardStats.lostBlocked++; return; }
    htLostDepth++;
    try { htLostInner(e, lost); } finally { htLostDepth--; }
  }
  function htLostInner(e, lost) {
    if (!htOn(e) || !(lost > 0)) return;
    var p = e.player, max = e.sheet.life || 0;
    if (!(max > 0) || p.dead || !(p.hp > 0)) return;
    var ac = p._r445Loss || (p._r445Loss = {});
    [["barbed_coat", "burst"], ["ambusher", "surge"], ["antidote", "pulse"]].forEach(function (pair) {
      var id = pair[0], pr = htP(id)[pair[1]], r = htRank(e, id);
      if (!pr || !(r > 0)) { ac[id] = 0; return; }
      ac[id] = (ac[id] || 0) + lost / max * 100;
      var n = Math.floor((ac[id] + 1e-9) / pr.lossPct);
      if (!(n > 0)) return;
      if (n > 1000) { n = 1000; guardStats.lostCapped++; }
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
    var sum = 0, r = htRank(e, "ambusher"), ar = htRank(e, "antidote"), vr = htRank(e, "vanish");
    if (r > 0) {
      var pr = htP("ambusher");
      var n = htFoes(e, pr.radius).filter(function (m) { return htAffected(e, m); }).length;
      sum += Math.min(pr.maxFoes, n) * htV(pr.reducePerFoe, r);
    }
    if (ar > 0 && e.player._r445Guard > htNow(e)) sum += htV(htP("antidote").pulse.reducePct, ar);
    if (vr > 0 && e.player._htDraught && e.player._htDraught.sec > 0) sum += htV(htP("vanish").reducePct, vr);
    sum += htSelfReduce(e);
    return Math.min(60, sum);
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
  function htTickHot(e, key, dt) {
    var p = e.player, s = p[key];
    if (!s) return;
    if (p.dead || !(p.hp > 0)) { p[key] = null; return; }
    var step = Math.min(dt, s.sec), amount = s.sec > 0 ? s.remaining * step / s.sec : s.remaining;
    if (key === "_r445Surge") htSoftHeal(e, amount); else htHeal(e, amount);
    s.remaining -= amount; s.sec -= step;
    if (s.sec <= 1e-9) p[key] = null;
  }
  function htTick(e, dt) {
    var p = e && e.player;
    if (!p || !(dt > 0)) return;
    htTickHot(e, "_r445Surge", dt);
    htTickHot(e, "_htDraught", dt);
    htTickHot(e, "_htSecondBreath", dt);
    if (!htOn(e) || p.dead || !(p.hp > 0)) {
      if (p && p._htSelfPoison && (p.dead || !(p.hp > 0))) { p._htSelfPoison = null; htSyncSelfBuff(e); }
      return;
    }
    /* r451 (Scott t2527u): Bitter Brew self-poison drain (smooth, never kills instantly — clamps at 1 HP). */
    var sp = p._htSelfPoison;
    if (sp && sp.t > 0 && sp.stacks > 0) {
      var step = Math.min(dt, sp.t);
      var brewP = htP("from_the_dark");
      var drainPct = num(brewP.drainPctPerStack, 0.75);
      var floor = (e.sheet.life || 0) * num(brewP.drainFloorPct, 5) / 100; /* r463 (Scott t2588u): self-drain stops at 5% of max life */
      var drain = (e.sheet.life || 0) * drainPct / 100 * sp.stacks * step;
      if (drain > 0 && p.hp > floor) {
        var before = p.hp;
        p.hp = Math.max(floor, p.hp - drain);
        htStats.selfDrain += before - p.hp;
      }
      /* r463 (Scott t2589u): at the floor, clear all stacks and every Bitter Brew bonus. */
      if (p.hp <= floor + 1e-6) { p._htSelfPoison = null; htStats.brewFloorClears = (htStats.brewFloorClears || 0) + 1; sp = null; }
      if (sp) {
        sp.t -= step;
        if (sp.t <= 1e-9) p._htSelfPoison = null;
      }
      htSyncSelfBuff(e);
    }
    /* r451 (Scott t2524u): Toxic Aura on Numbing Vapors (ambusher). */
    var ar = htRank(e, "ambusher"), aura = htP("ambusher").aura;
    if (ar > 0 && aura) {
      p._htAuraT = (p._htAuraT || 0) + dt;
      var tickSec = num(aura.tick, 1.0);
      if (p._htAuraT >= tickSec - 1e-9) {
        p._htAuraT -= tickSec;
        var foes = htFoes(e, num(aura.radius, 3.2));
        if (foes.length) {
          var H = root.ABTree && ABTree.tools && ABTree.tools.hooks();
          var thDmg = htThorns(e, 0) * htV(aura.thornsPct, ar) / 100;
          var stN = Math.max(1, Math.floor(num(aura.stacks, 1)));
          htStats.auraTicks++;
          htRing(e, num(aura.radius, 3.2));
          for (var fi = 0; fi < foes.length; fi++) {
            var m = foes[fi];
            if (H && H.apply && thDmg > 0) H.apply(e, m, { phys: thDmg, kind: "thorns", source: "player", canMiss: false, canCrit: false, canLeech: false });
            if (!m.dead && m.hp > 0) htApply(e, m, stN, 0);
          }
          var shInfo = htStackHealInfo(e, num(aura.radius, 3.2), htV(aura.stackHealPct, ar), num(aura.stackHealSingleMul, 2.5), num(aura.stackHealCapPct, 6));
          if (shInfo.amount > 0) htSoftHeal(e, shInfo.amount);
        }
      }
    }
  }
  /* r451 (Scott t2537u): compute Dodge % from sheet.defense via data/combat.json hitCurve against a level-matched enemy AR. */
  function htDodgePct(p, sheet) {
    var defV = Math.max(0, (sheet && sheet.defense) || 0);
    var lvl = Math.max(1, (p && p.level) || 1);
    var ar = 55 + 14 * (lvl - 1);
    var hc = ((D().combat || {}).hitCurve) || {};
    var floor = hc.floor == null ? 0.2 : +hc.floor;
    var knee = hc.knee == null ? 0.5 : +hc.knee;
    var top = hc.top == null ? 0.94 : +hc.top;
    var k = hc.k == null ? 3.2 : +hc.k;
    var raw = 0.55 + (ar - defV) / (ar + defV + 120);
    var hit = raw >= knee ? Math.min(top, raw) : floor + (knee - floor) * Math.exp(-k * (knee - raw));
    var dodge = Math.max(0, Math.min(100 * (1 - floor), (1 - hit) * 100));
    return Math.round(dodge);
  }
  function htSheet(p, sheet) {
    if (!p || p.classId !== "briar_stalker" || !sheet) return;
    var r = Math.max(0, (sheet.ranks && sheet.ranks.soft_step) || (p.skills && p.skills.soft_step) || 0);
    if (!(r > 0)) { sheet.noBlockDodge = false; sheet.htConvert = null; return; }
    var pr = htP("soft_step");
    var perPct = num(pr.convertLifePerPct, 2);
    var basePerRank = num(pr.baseLifePerRank, 2);
    var blockPct = Math.max(0, Math.min(75, Math.round((sheet.block || 0) * 10) / 10));
    var dodgePct = htDodgePct(p, sheet);
    var convertLifePct = (blockPct + dodgePct) * perPct;
    var baseLifePct = basePerRank * r;
    var totalLifePct = baseLifePct + convertLifePct;
    var baseLife = sheet.life || 0;
    sheet.noBlockDodge = true;
    sheet.htConvert = { blockPct: blockPct, dodgePct: dodgePct, perPct: perPct, baseLifePct: baseLifePct, convertLifePct: convertLifePct, totalLifePct: totalLifePct, baseLife: baseLife };
    sheet.life = Math.round(baseLife * (1 + totalLifePct / 100));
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
    var HIDE_IDS = ["soft_step", "mark_quarry", "pounce", "vanish", "ambusher", "antidote", "barbed_coat", "from_the_dark", "last_briar", "twilight_veil"];
    if (HIDE_IDS.indexOf(id) < 0) return lines;
    var r = Math.max(1, rank || 1), pr = d.params || {}, sh = e.sheet, el = barbedElem(e);
    var N = { poison: ["poison", "poisoned", "poison"], fire: ["fire", "burning", "burn"], cold: ["cold", "chilled", "chill"],
      light: ["lightning", "shocked", "shock"], phys: ["physical", "Bleeding", "Bleed"] }[el];
    var f = function (v) { return String(Math.round((+v || 0) * 100) / 100); };
    var hm = (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1); /* r463 N-GlobalHealCut: show real heal numbers */
    var life = sh.life || 0, cur = htRank(e, id), out = [];
    if (id === "soft_step") {
      var perPct = num(pr.convertLifePerPct, 2), basePer = num(pr.baseLifePerRank, 2);
      var cv = sh.htConvert || { blockPct: Math.max(0, Math.min(75, Math.round((sh.block || 0) * 10) / 10)), dodgePct: htDodgePct(e.player, sh), baseLife: life };
      var convPct = (cv.blockPct + cv.dodgePct) * perPct;
      var basePct = basePer * r, totPct = basePct + convPct;
      var baseLife = cv.baseLife != null ? cv.baseLife : life / Math.max(1, 1 + (basePer * cur + convPct) / 100);
      var vp = pr.vitPoisonPerPt ? htV(pr.vitPoisonPerPt, r) : 0;
      var vitNow = Math.max(0, sh.vit || 0);
      out.push("You can never block or dodge. Every 1% Block and Dodge grants +" + f(perPct) + "% max life (Block " + f(cv.blockPct) + "% and Dodge " + f(cv.dodgePct) + "% → +" + f(convPct) + "% max life).");
      out.push("Rank " + r + ": +" + f(basePct) + "% base max life (total +" + f(totPct) + "% max life, +" + f(Math.round(baseLife * totPct / 100)) + ").");
      if (vp > 0) out.push("Vitality empowers your " + N[0] + ": +" + f(vp) + "% " + N[0] + " tick damage per Vitality (+" + f(vitNow * vp) + "% now).");
      out.push("Feed on your own brew: your " + N[0] + " damage over time heals you for " + f(htV(pr.poisonHeal, r) * hm) + "% of the damage dealt.");
      if (num(pr.healExcessPct, 0) > 0) out.push("Healing from this and Ironbark Tincture above " + f(pr.healSoftCapPct * hm) + "% of max life (" + f(Math.round(life * pr.healSoftCapPct * hm / 100)) + ") per second is reduced to " + f(pr.healExcessPct) + "%.");
      else out.push("Healing from Elixir of Vitality, Ironbark Tincture, Numbing Vapors and Plague Cauldron together cannot exceed " + f(pr.healSoftCapPct * hm) + "% of max life (" + f(Math.round(life * pr.healSoftCapPct * hm / 100)) + ") per second."); /* r453: plain wording; excess is discarded (r451) */
      return out;
    }
    if (id === "mark_quarry") {
      var pm = htV(pr.physMult, r) * 100, stN = Math.max(1, Math.floor(htV(pr.poisonStacks, r)));
      var hh = htV(pr.hitHealPct, r), shP = htV(pr.stackHealPct, r);
      out.push("Frontal melee cleave (" + f(pr.range) + " tiles): deals " + f(pm) + "% weapon damage, marks Quarry, and applies " + stN + " " + N[2] + " stacks.");
      out.push("Heals " + f(hh * hm) + "% of max life (" + f(Math.round(life * hh * hm / 100)) + ") per enemy hit (up to " + f(pr.hitHealMaxFoes) + "), plus " + f(shP * hm) + "% (" + f(Math.round(life * shP * hm / 100)) + ") per " + N[2] + " stack within " + f(pr.stackHealRadius) + " tiles (up to " + f(pr.stackHealCapPct * hm) + "%).");
      out.push("Stack heal is " + f(pr.stackHealSingleMul) + "x stronger when only 1 enemy is nearby.");
      return out;
    }
    if (id === "pounce") {
      var pm2 = htV(pr.physMult, r) * 100, ld = htV(pr.lifeDmgPct, r);
      var stN2 = Math.max(1, Math.floor(htV(pr.poisonStacks, r))), pudN = Math.max(1, Math.floor(htV(pr.puddleStacks, r)));
      out.push("Ground slam (" + f(pr.radius) + " tiles): pulls non-boss enemies in, taunts all enemies for " + f(pr.tauntSec) + "s, deals " + f(pm2) + "% weapon damage plus " + f(ld) + "% of max life (" + f(Math.round(life * ld / 100)) + "), and applies " + stN2 + " " + N[2] + " stacks.");
      out.push("Leaves a " + f(pr.puddleRadius) + "-tile " + N[0] + " puddle for " + f(pr.puddleDur) + "s that applies " + pudN + " " + N[2] + " stack" + (pudN === 1 ? "" : "s") + " every " + f(pr.puddleTick) + "s.");
      return out;
    }
    if (id === "vanish") {
      var hp2 = htV(pr.healPct, r), shP2 = htV(pr.stackHealPct, r), red = htV(pr.reducePct, r);
      out.push("Heals " + f(hp2 * hm) + "% of max life (" + f(Math.round(life * hp2 * hm / 100)) + ") over " + f(pr.duration) + "s.");
      out.push("Bonus heal: +" + f(shP2 * hm) + "% of max life (" + f(Math.round(life * shP2 * hm / 100)) + ") per " + N[2] + " stack within " + f(pr.stackHealRadius) + " tiles (up to +" + f(pr.stackHealCapPct * hm) + "%), " + f(pr.stackHealSingleMul) + "x stronger against 1 enemy.");
      out.push("While active, take " + f(red) + "% less damage (boss wind-ups are not reduced).");
      return out;
    }
    if (id === "barbed_coat") {
      var th = Math.max(0, (sh.thorns || 0) + (r - cur) * ((pr.perRank && pr.perRank.thorns) || 0));
      var lifeT = htV(pr.lifeThornsPct, r), takenT = htV(pr.takenThornsPct, r);
      var y = barbedDps(e, el, r), sec = durationFor(e, "barbed_coat", el);
      var lp2 = htV(pr.lifePoisonPct, r), tp = htV(pr.takenPoisonPct, r);
      var hs = htHitStacks(e, r), bs = htBurstStacks(e, r);
      out.push((el === "poison" ? "Your toxic coating" : "Your alchemical coating") + " deals " + f(Math.round((th + life * lifeT / 100) * 10) / 10) + " thorns damage to enemies that hit you (" + f(Math.round(th * 10) / 10) + " + " + f(lifeT) + "% of max life), plus " + f(takenT) + "% of the life that hit took from you.");
      if (el === "phys") {
        var mul = (1 + shredFor(e, null, "phys", [{}]) / 100) * sec;
        out.push("The salve also deals " + f(Math.round(y * mul * hs)) + " physical damage (" + hs + " applications, including " + f(lp2) + "% of max life per second over " + f(sec) + "s), plus " + f(tp * mul) + "% of the life that hit took from you.");
      } else {
        out.push("The salve applies " + hs + " " + N[2] + " stacks for " + f(sec) + "s, each dealing " + f(Math.round(y * 10) / 10) + " " + N[0] + " damage per second (including " + f(lp2) + "% of max life per second), plus " + f(tp) + "% of the life that hit took from you per second.");
      }
      var b = pr.burst, bp = htV(b.lifePct, r);
      out.push("Every " + f(b.lossPct) + "% of max life lost: splash a " + N[0] + " flask. Enemies within " + f(b.radius) + " tiles take " + f(Math.round(life * bp / 100)) + " thorns damage (" + f(bp) + "% of max life) and receive " + bs + " " + N[2] + (Number(bs) === 1 ? " stack." : " stacks.")); /* r463: 1 stack reads singular */
      out.push("Quarry lasts " + f(pr.sigBoost.sec) + " seconds longer.");
      return out;
    }
    if (id === "ambusher") {
      var per = htV(pr.reducePerFoe, r), au = pr.aura || {};
      var auTh = htV(au.thornsPct || [25, 1.5], r), auHeal = htV(au.stackHealPct || [0.08, 0.005], r);
      out.push("Numbing vapors: take " + f(per) + "% less damage for each " + N[1] + " enemy within " + f(pr.radius) + " tiles, up to " + f(pr.maxFoes) + " enemies (" + f(per * pr.maxFoes) + "%). Boss wind-ups are not reduced.");
      out.push("Toxic aura: every " + f(au.tick || 1) + "s, enemies within " + f(au.radius || 3.2) + " tiles take " + f(auTh) + "% of your thorns damage (" + f(Math.round(htThorns(e, 0) * auTh / 100)) + ") and gain " + f(au.stacks || 1) + " " + N[2] + " stack.");
      out.push("Each aura pulse heals " + f(auHeal * hm) + "% of max life (" + f(Math.round(life * auHeal * hm / 100)) + ") per nearby " + N[2] + " stack (" + f(au.stackHealSingleMul || 2.5) + "x vs 1 enemy, up to " + f((au.stackHealCapPct || 6) * hm) + "%).");
      out.push("Every " + f(pr.surge.lossPct) + "% of max life lost: recover " + f(pr.surge.healPct * hm) + "% of max life (" + f(Math.round(life * pr.surge.healPct * hm / 100)) + ") over " + f(pr.surge.sec) + "s.");
      return out;
    }
    if (id === "from_the_dark") {
      var thP = htV(pr.thornsPctPerStack, r), poP = htV(pr.poisonPctPerStack, r), rdP = htV(pr.reducePctPerStack, r);
      var drP = num(pr.drainPctPerStack, 0.75);
      var bCap = num(pr.bonusStackCap, 10);
      out.push("Quaff toxic brew to gain " + f(pr.addStacks) + " self-poison stacks for " + f(pr.duration) + "s, refreshing all self-stacks. No stack cap.");
      out.push("You can gain at most " + f(num(pr.maxGainPerSec, 2)) + " self-poison stacks per " + f(num(pr.gainWindowSec, 1)) + "s, and not twice within " + f(num(pr.gainGateSec, 0.5)) + "s.");
      out.push("Per self-stack: +" + f(thP) + "% thorns, +" + f(poP) + "% " + N[0] + " tick damage, and +" + f(rdP) + "% damage reduction. Bonuses count up to " + f(bCap) + " stacks (+" + f(thP * bCap) + "% thorns, +" + f(poP * bCap) + "% " + N[0] + " tick damage, +" + f(rdP * bCap) + "% damage reduction).");
      out.push("Self-drain: loses " + f(drP) + "% of max life (" + f(Math.round(life * drP / 100)) + ") per second per stack. Self-drain stops at " + f(num(pr.drainFloorPct, 5)) + "% of max life (" + f(Math.round(life * num(pr.drainFloorPct, 5) / 100)) + "), and then all self-poison stacks and their bonuses are cleared.");
      return out;
    }
    if (id === "last_briar") {
      var surv = num(pr.survivePct, 12), hotP = htV(pr.hotPct || [24, 1.2], r), hotS = num(pr.hotSec, 4);
      var cd = Math.max(30, htV(pr.cooldown || [75, -1], r));
      out.push("A killing blow instead leaves you at " + f(surv) + "% of max life (" + f(Math.round(life * surv / 100)) + ") with " + f(pr.iframes || 1.2) + "s of protection.");
      out.push("Restores " + f(hotP * hm) + "% of max life (" + f(Math.round(life * hotP * hm / 100)) + ") over " + f(hotS) + "s. Skill cooldown: " + f(cd) + "s.");
      return out;
    }
    if (id === "twilight_veil") {
      var hp3 = htV(pr.healPct, r), th3 = htV(pr.thornsPct, r), st3 = Math.max(1, Math.floor(htV(pr.poisonStacks, r)));
      out.push("Set down a bubbling cauldron for " + f(pr.duration) + "s (" + f(pr.radius) + "-tile radius). Pulses every " + f(pr.tick) + "s.");
      out.push("Each pulse heals you for " + f(hp3 * hm) + "% of max life (" + f(Math.round(life * hp3 * hm / 100)) + "), deals " + f(th3) + "% of your thorns damage (" + f(Math.round(htThorns(e, 0) * th3 / 100)) + "), and applies " + st3 + " " + N[2] + " stacks.");
      out.push("Pulls non-boss enemies toward the cauldron and taunts all enemies in range for " + f(pr.tauntSec) + "s.");
      return out;
    }
    var a = pr.hidePull, p = pr.pulse, hp = htV(a.healPct, r);
    return (lines || []).concat([
      "Release a pungent vapor that pulls non-boss enemies within " + f(a.radius) + " tiles to you and taunts all enemies in that area for " + f(a.tauntSec) + "s.",
      "The tonic heals " + f(hp * hm) + "% of max life (" + f(Math.round(life * hp * hm / 100)) + ") for each " + N[1] + " enemy in that area, up to " + f(a.maxFoes) + " enemies.",
      "Every " + f(p.lossPct) + "% of max life lost: quaff a fortifying tincture. Its pulse taunts enemies within " + f(p.radius) + " tiles, and you take " + f(htV(p.reducePct, r)) + "% less damage for " + f(p.sec) + "s. Boss wind-ups are not reduced."
    ]);
  }

  root.ABPoison = { guardStats: guardStats, trimStacks: trimStacks, safeCap: safeCap, safeN: safeN, lowMul: lowMul, rampExtra: rampExtra, lowLine: lowLine, rampLine: rampLine, mainStatInfo: mainStatInfo, htThorns: htThorns, htHitStacks: htHitStacks, htBurstStacks: htBurstStacks, htStackHealInfo: htStackHealInfo, htSelfStacks: htSelfStacks, htSelfPoisonBonus: htSelfPoisonBonus, htSelfThornsMul: htSelfThornsMul, htSelfReduce: htSelfReduce, htQuaffBrew: htQuaffBrew, htCastDraught: htCastDraught, htClubHit: htClubHit, htCheatDeath: htCheatDeath, htTaunt: htTaunt, htFoes: htFoes, htHeal: htHeal, htSoftHeal: htSoftHeal, htRing: htRing, htRetalKind: htRetalKind, htApply: htApply, htLost: htLost, htReduce: htReduce, htCast: htCast, htDodgePct: htDodgePct, htSheet: htSheet, htTips: htTips, htGenerated: htGenerated, htDot: htDot, htIsTaunted: htIsTaunted, htAffected: htAffected, htStats: htStats, barbedRank: barbedRank, barbedElem: barbedElem, barbedDps: barbedDps, barbedTip: barbedTip, venomElem: venomElem, partsFor: partsFor, durationFor: durationFor, capFor: capFor, shredFor: shredFor, config: C, on: on, add: add, tick: tick, frame: frame, bounce: bounce, bouncesFor: bouncesFor, parts: parts, stackDps: stackDps, duration: duration, cap: cap,
    stacksFor: stacksFor, shredOf: shredOf, copyStacks: copyStacks, refresh: refresh, tipLines: tipLines, venomRanks: venomRanks,
    stacks: function (m) { return aggCount(m && m._abPs); }, extraStackChance: extraStackChance, spitExtraStacks: spitExtraStacks, stalkerSustainPct: stalkerSustainPct,
    spitOn: spitOn, spitApply: spitApply, spitSpread: spitSpread, spitCfg: spitCfg,
    unifiedSkill: function (d) { return !!(d && d.params && d.params.poison && C().enabled !== false); }, stats: { applied: 0, maxStacks: 0, bounces: 0, spitApplied: 0, spitBonus: 0, spitSpreads: 0, sustainHealed: 0 } };
})(typeof window !== "undefined" ? window : self);
