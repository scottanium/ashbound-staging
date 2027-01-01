/* TTPC-308 (Scott Dec 22, t2117u): every unique item gets its own distinct unique effect, and every awakenable unique
   gets Awaken stages built for that item. Data: data/distinct-effects.json.
   - Effects: data/distinct-effects.json effects[uniqueId] = { name, text, mech, ...numbers }. The effect resolves from the live
     data by uniqueId (legacy saves included) and replaces the shared template on that item. Type id is "dx_<uniqueId>", so the
     v88u duplicate rule never merges two different uniques.
   - Numbers: pct values are the Epic-base percent; they scale by the v88v item-level blend (and x1.2 for Ashen), exactly like
     the other signature effects. Damage = pct of the real (pre-crit) hit, or of your weapon hit for on-hurt / timed procs.
     Heals / wards = pct of max life. Focus = pct of max Focus. The card prints the real numbers (ABTree.procRefHit for "% of
     the hit", procMul for weapon-hit procs).
   - Proc damage (kind effect / thorns / dot / lava / explode) never triggers these, and these never chain into each other.
   - Awaken: awaken[uniqueId] = { s1, s2, s3, s5 }. For a listed unique, Stage 1 / 2 replace the generic "best affix +20%" /
     "themed hidden affix", Stage 3 adds an item-specific bonus on top of the signature +50%, Stage 5 replaces the generic
     Mimic Strike. Non-unique items keep the old ladder. */
(function (root) {
  "use strict";
  var PROC = { effect: 1, thorns: 1, dot: 1, lava: 1, explode: 1 };
  var DMG_KEYS = ["phys", "fire", "cold", "light", "poison", "holy", "magic"];
  var stats = {}, delayed = [], bound = false, wrappedFx = false, wrappedAw = false, wrappedPre = false, typesAdded = false;
  function bump(k) { stats[k] = (stats[k] || 0) + 1; }
  function D() { return root.ASHBOUND_DATA || {}; }
  function CFG() { return D().distinctEffects || { effects: {}, awaken: {}, capstones: {} }; }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function now(s) { s = s || S(); return (s && (s.time != null ? s.time : s.t)) || 0; }
  function mem(p) { return p._dx || (p._dx = {}); }
  function on() { return CFG().enabled !== false; }

  /* ---------- data ---------- */
  function allUniques() { return D().uniques || []; }
  var defCache = null, defCacheFor = null;
  function defOf(id) {
    var l = allUniques();
    if (defCacheFor !== l) { defCache = {}; for (var i = 0; i < l.length; i++) defCache[l[i].id] = l[i]; defCacheFor = l; }
    return defCache[id] || null;
  }
  function isAshenId(id) { var d = defOf(id); return !!(d && d.ashen); }
  function effDef(id) { var e = CFG().effects || {}; return id && e[id] ? e[id] : null; }
  function awDef(id) { var a = CFG().awaken || {}; return id && a[id] ? a[id] : null; }
  function capDef(id) { var c = CFG().capstones || {}; return id && c[id] ? c[id] : null; }
  function isMythical(item) { if (!item) return false; if (item.tier === "mythical") return true; return !!(root.ABCraft && ABCraft.displayId && ABCraft.displayId(item) === "mythical"); }

  function pctCfg() { var b = D().powerBudget || {}; return (b.signatureEffects || {}).percent || {}; }
  function ilvlBlend(ilvl) {
    var c = pctCfg(), lo = c.lowIlvl == null ? 1 : c.lowIlvl, hi = c.fullIlvl == null ? 50 : c.fullIlvl;
    var lowMul = c.lowMul == null ? 0.35 : c.lowMul, l = ilvl || 1, t;
    if (hi <= lo) t = l >= hi ? 1 : 0; else t = Math.max(0, Math.min(1, (l - lo) / (hi - lo)));
    return lowMul + (1 - lowMul) * t;
  }
  function r1(v) { return Math.round(v * 10) / 10; }
  function ord(n) { n = Math.round(+n || 0); var t = n % 100; if (t >= 11 && t <= 13) return n + "th"; return n + ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th"); }
  var PCT_KEYS = ["pct", "pct2", "maxPct", "healPct", "manaPct", "wardPct", "splashPct", "bonusPct", "takenPct", "lessPct", "leechPct", "openPct"];
  /* scale a spec's pct values for this item */
  /* TTPC-308: awaken-stage procs grow with the awaken stage the item fights at (data/power.json awaken.stagePowerBySlot),
     the same growth the old signature ladder used; the card prints the grown number. */
  function stageGrow(item) {
    try {
      if (!item || !item.awaken || !root.ABPower || !ABAwaken || !ABAwaken.active) return 1;
      var s = ABAwaken.active(item); if (!(s >= 1)) return 1;
      var a = ((D().power || {}).awaken) || {}, by = a.stagePowerBySlot;
      var c = by ? ((item.slot === "weapon" ? by.weapon : by["default"]) || by["default"]) : null; c = c || a.stagePower;
      if (!c || !c.length) return 1;
      var v = c[Math.min(s, c.length - 1)]; return v > 0 ? v : 1;
    } catch (e) { return 1; }
  }
  // v95i: Forge rank steps apply to the strength of unique effects and capstones, never to costs or trigger requirements.
  var RANK447_KEYS = ["pct","pct2","maxPct","healPct","manaPct","wardPct","splashPct","bonusPct","takenPct","lessPct","leechPct","openPct","dmgPct","maxHitPct","clearPct","critDmg","dmgPerStack","reducePct","execPct","elitePct","bossPct","bossDmgPct","soloPct","absorbPct","retalPct","lonePct","seamPct","focusPct","doublePct","servantPct","burstPct","stackPct","reflectPct","carryPct","chainAdd","shieldPct","damage","heal","absorb","mana","amount","move","ias","fcr","perServant","storePct","keepPct","ms","as","moveCap"];
  var RANK447_FALLBACK = ["chill","dur","radius","cdCut","range","soloWidth"];
  function scaled(spec, item, stageMul) {
    var o = scaledBase447(spec, item, stageMul);
    if (!item || !on() || !item.uniqueId) return o;
    var id = item.uniqueId;
    // Awaken bonuses keep their own item-specific values.
    if (stageMul != null || (spec !== effDef(id) && spec !== capDef(id))) return o;
    var C0 = ((D().power || {}).crafting) || {}, F = (C0.rankUpFamily || {}).effectMul || {};
    var tier = root.ABPower && ABPower.tierOf ? ABPower.tierOf(item) : item.tier;
    var fe = +F[tier] || 1;
    if (fe <= 1) return o;
    var ashen = !!(item.ashen || isAshenId(id));
    if (!ashen && !item.forgeRank) return o;
    var keys = RANK447_KEYS.filter(function (k) { return typeof o[k] === "number" && o[k] > 0; });
    if (!keys.length) {
      for (var j = 0; j < RANK447_FALLBACK.length; j++) {
        var fk = RANK447_FALLBACK[j];
        if (typeof o[fk] === "number" && o[fk] > 0) { keys = [fk]; break; }
      }
    }
    var prep = ((C0.uniqueDrops || {}).ashen || {}).premium || 1;
    var def = ashen ? defOf(id) : null;
    var original = null;
    if (ashen && def && def.ashenOf) {
      original = spec === capDef(id) ? capDef(def.ashenOf) : effDef(def.ashenOf);
    }
    keys.forEach(function (k) {
      var v = o[k], mul = fe, y;
      if (ashen) {
        // Existing Ashen percentages already include the Ashen family premium.
        var af = (pctCfg().familyMul || {}).ashen || 1.2;
        mul = PCT_KEYS.indexOf(k) >= 0 && !(k === "healPct" && spec.fixedHealPct != null) ? Math.max(1, fe * prep / af) : fe;
      }
      y = v * mul;
      if (ashen && original && original.mech === spec.mech && PCT_KEYS.indexOf(k) >= 0 && typeof original[k] === "number" && original[k] > 0) {
        var om = ilvlBlend(item.ilvl), cap = pctCfg().maxPct || 250;
        var ov = spec === capDef(id) && original.fixedHealPct != null && k === "healPct" ? original.fixedHealPct : Math.min(cap, r1(original[k] * om));
        if (k === "healPct" && original.fixedHealPct != null) ov = original.fixedHealPct;
        y = Math.max(y, ov * fe);
      }
      if ((k === "reducePct" || k === "lessPct" || k === "keepPct") && v <= 100) y = Math.min(100, y);
      var places = Math.abs(y) < 5 ? 100 : 10;
      o[k] = Math.round(y * places) / places;
    });
    return o;
  }
  function scaledBase447(spec, item, stageMul) {
    var o = {}, fam = item && (item.ashen || isAshenId(item.uniqueId)) ? ((pctCfg().familyMul || {}).ashen || 1.2) : 1;
    var m = ilvlBlend(item && item.ilvl) * fam * (stageMul || 1) * (stageMul ? stageGrow(item) : 1), cap = pctCfg().maxPct || 250;
    for (var k in spec) {
      var v = spec[k];
      o[k] = PCT_KEYS.indexOf(k) >= 0 && typeof v === "number" ? Math.min(cap, r1(v * m)) : v;
    }
    if (spec.gall) {
      o.pct = Math.min(cap, Math.round(spec.pct * m * 100) / 100);
      o.maxPct = Math.min(cap, r1(spec.maxPct * m));
    }
    if (spec.fixedHealPct != null) o.healPct = spec.fixedHealPct;
    o._mul = m;
    /* r369 (Scott t2333u): "Devoured its twin". A Stage 5 unique that consumed a copy of itself has its own distinct effect
       empowered by its per-unique multiplier (data/unique-effects.json soulSteal.selfDevour). Only the base effect spec is
       empowered (not Awaken stages or the capstone); chance, radius, counts and timings are untouched. */
    try {
      if (item && spec === effDef(item.uniqueId) && root.ABSoulSteal && ABSoulSteal.devourMul) {
        var dm = ABSoulSteal.devourMul(item);
        if (dm > 1) {
          for (var dk in o) if (DEVOUR_KEYS.indexOf(dk) >= 0 && typeof o[dk] === "number") o[dk] = (dk === "cdCut" || dk === "cdCutSec") ? Math.round(o[dk] * dm * 10000) / 10000 : (PCT_KEYS.indexOf(dk) >= 0 ? Math.min(cap * dm, r1(o[dk] * dm)) : r1(o[dk] * dm));
          var hasStr = DEVOUR_KEYS.some(function (k) { return typeof spec[k] === "number" && spec[k] !== 0; });
          if (!hasStr) {
            DEVOUR_CHILL_KEYS.forEach(function (k) { if (typeof o[k] === "number") o[k] = r1(o[k] * dm); });
            if (typeof o.chance === "number") o.chance = Math.min(100, r1(o.chance * dm));
          }
          if (spec.mech === "first_negate") o.window = r1(6 / dm);
          o._devour = dm;
        }
      }
    } catch (e) {}
    return o;
  }
  var DEVOUR_KEYS = ["pct", "pct2", "maxPct", "healPct", "manaPct", "wardPct", "splashPct", "bonusPct", "takenPct", "lessPct", "leechPct", "shieldPct", "damage", "heal", "absorb", "mana", "amount", "move", "ias", "fcr", "cdCut", "perServant", "doublePct", "execPct", "elitePct", "bossDmgPct", "dmgPerStack", "clearPct", "critDmg", "openPct"];
  /* r369b: effects whose whole strength is a chill (duration / chance) had no scaled field and gained nothing. */
  var DEVOUR_CHILL_KEYS = ["dur", "chill"];

  /* register one type per distinct effect so ABEffects resolves and prints it */
  function ensureTypes() {
    var t = D().uniqueEffects; if (!t) return false;
    t.types = t.types || [];
    if (typesAdded && t.types.__dx) return true;
    var have = {}; t.types.forEach(function (x) { have[x.id] = 1; });
    var E = CFG().effects || {};
    for (var id in E) {
      var tid = "dx_" + id; if (have[tid]) continue;
      t.types.push({ id: tid, name: E[id].name, text: E[id].text, trigger: "distinct", scale: [], distinct: true, flash: E[id].flash });
    }
    var C = CFG().capstones || {};
    for (var cid in C) {
      var ctid = "dxcap_" + cid; if (have[ctid]) continue;
      t.types.push({ id: ctid, name: C[cid].name, text: C[cid].text, trigger: "distinct_capstone", scale: [], distinct: true, capstone: true, flash: C[cid].flash });
    }
    t.types.__dx = true; typesAdded = true;
    return true;
  }

  /* ---------- sheet helpers ---------- */
  function sheet(s) { s = s || S(); return (s && s.sheet) || {}; }
  function weaponHit(s) {
    var sh = sheet(s), w = ((+sh.physMin || 0) + (+sh.physMax || 0)) / 2;
    w += ((+sh.fireMin || 0) + (+sh.fireMax || 0)) / 2 + ((+sh.coldMin || 0) + (+sh.coldMax || 0)) / 2 + ((+sh.lightMin || 0) + (+sh.lightMax || 0)) / 2 + ((+sh.poisonMin || 0) + (+sh.poisonMax || 0)) / 2;
    return Math.max(0, w);
  }
  function maxLife(s) { s = s || S(); var sh = sheet(s); return Math.max(1, sh.life || (s && s.player && s.player.maxHp) || 100); }
  function maxMana(s) { var sh = sheet(s); return Math.max(0, sh.mana || 0); }
  function procMul(s) { return root.ABTree && ABTree.procMul && s && s.player ? ABTree.procMul(s) : 1; }
  function elemMult(s, el) {
    var sh = sheet(s);
    if (el === "fire") return sh.fireMult || 0;
    if (el === "cold") return sh.coldMult || 0;
    if (el === "light" || el === "lightning") return sh.lightMult || 0;
    if (el === "poison") return sh.poisonMult || 0;
    return 0;
  }
  function heal(s, amt) {
    if (!(amt > 0)) return 0;
    if (root.ABSustain && ABSustain.applyLife) return ABSustain.applyLife(s, amt, { kind: "heal" });
    amt = amt * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1); /* r463 N-GlobalHealCut fallback */
    var p = s.player, before = p.hp || 0; p.hp = Math.min(maxLife(s), before + amt); return p.hp - before;
  }
  function mana(s, amt) {
    var p = s.player; if (!(amt > 0) || !p) return 0;
    if (root.ABGen && ABGen.give) amt = ABGen.give(s, amt, "effect");
    var cap = maxMana(s) || p.mana || 0, before = p.mana || 0; p.mana = Math.min(cap, before + amt); return p.mana - before;
  }
  function ward(s, id, name, amt, dur, cap) {
    var p = s.player; if (!p || !(amt > 0)) return 0;
    p.buffs = p.buffs || [];
    var b = p.buffs.find(function (x) { return x.id === id; });
    if (!b) { b = { id: id, name: name, remaining: dur, mods: {}, absorb: 0, absorbMax: cap || amt }; p.buffs.push(b); }
    b.absorb = Math.min(cap || amt, (b.absorb || 0) + amt); b.absorbMax = Math.max(b.absorbMax || 0, cap || amt); b.remaining = dur;
    return b.absorb;
  }
  function buff(s, id, name, dur, mods) {
    var p = s.player; if (!p) return;
    p.buffs = (p.buffs || []).filter(function (b) { return b.id !== id; });
    p.buffs.push({ id: id, name: name, remaining: dur, mods: mods || {} });
    if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc();
  }
  function hasBuff(s, id) { var p = s && s.player; return !!(p && (p.buffs || []).some(function (b) { return b.id === id && (b.remaining == null || b.remaining > 0); })); }
  function chill(t, dur) { if (t && dur > 0) t.slowT = Math.max(t.slowT || 0, dur); }
  function chilled(t) { return !!(t && t.slowT > 0); }
  function cd(key, s, sec) { var m = mem(s.player), t = now(s); if ((m[key] || 0) > t) return true; m[key] = t + (sec || 0); return false; }
  function shave(p, sec, spec) {
    /* Once per attack: a hit-triggered flat cooldown refund applies at most once per effect for one attack, cast, swing, volley or chain. Kills, hurt and dodge are not gated. */
    if (spec && spec.cdrNth && p) {
      var nk = "cdrNth:" + (refundHit && refundHit.key ? refundHit.key : "x");
      var nm = p._cdrNth || (p._cdrNth = {});
      nm[nk] = (nm[nk] || 0) + 1;
      if (nm[nk] % spec.cdrNth !== 0) return 0;
    }
    if (spec && spec.cdrOnce && refundHit && refundHit.kind === "hit" && p) {
      var key = refundHit.key;
      var act = refundHit.action;
      if (act) {
        var seen = act._cdrOnce || (act._cdrOnce = {});
        if (seen[key]) return 0;
        seen[key] = 1;
      } else {
        var fr = p._cdrFrame;
        var fk = refundHit.frame;
        if (!fr || fr.f !== fk) { fr = p._cdrFrame = { f: fk, seen: {} }; }
        if (fr.seen[key]) return 0;
        fr.seen[key] = 1;
      }
    }
    var c = p.cooldowns || {}, n = 0; for (var k in c) if (c[k] > 0) { c[k] = Math.max(0, c[k] - sec); n++; } return n;
  }
  var refundHit = null;
  var refundFrameSeq = 0;
  function attackAction(ev) {
    if (!ev) return null;
    if (ev.rwAction) return ev.rwAction;
    return null;
  }
  function dist(a, b) { if (!a || !b) return Infinity; return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0)); }
  function mons(s) { return ((s.world && s.world.monsters) || []).filter(function (m) { return m && !m.dead && !m.npc; }); }
  function near(s, x, y, r, except) { return mons(s).filter(function (m) { return m !== except && Math.hypot((m.x || 0) - x, (m.y || 0) - y) <= r + (m.radius || 0.3); }); }
  function foesNear(s, r) { var p = s.player; return mons(s).filter(function (m) { return dist(m, p) <= r + (m.radius || 0.3); }).length; }
  function behind(p, t) {
    if (!p || !t || t.facing == null) return false;
    var ang = Math.atan2((p.y || 0) - (t.y || 0), (p.x || 0) - (t.x || 0)) - t.facing;
    while (ang > Math.PI) ang -= Math.PI * 2; while (ang < -Math.PI) ang += Math.PI * 2;
    return Math.abs(ang) > Math.PI - ((t._dxArc || 120) * Math.PI / 360);
  }
  function servantsNear(s, r, at, r2) {
    var c = at || s.player, rr = at ? r2 : r;
    return servants(s).filter(function (f) { return dist(f, c) <= rr + (f.radius || 0.3); }).length;
  }
  function servants(s) { return ((s.world && s.world.friends) || []).filter(function (f) { return f && !f.dead && !f.hireling && f.minionId; }); }
  function isBoss(t) { return !!(t && (t.rank === "boss" || t.boss)); }
  function isElite(t) { return !!(t && (t.rank === "elite" || t.rank === "champion" || t.elite || isBoss(t))); }
  function lifeFrac(t) { if (!t) return 1; var mx = t.maxHp || t.hpMax || t.hp || 1; return Math.max(0, (t.hp || 0) / mx); }
  function heroFrac(s) { var p = s.player; return Math.max(0, (p.hp || 0) / maxLife(s)); }
  function focusFrac(s) { var p = s.player, mm = maxMana(s); return mm > 0 ? (p.mana || 0) / mm : 1; }
  function isSkill(ev) { return !!((ev && (ev.skill || ev.kind === "spell")) || (root.ABTree && ABTree.curSkill)); }
  /* packet: fire is not multiplied by fireMult in the damage function, the others are; pre-divide so the dealt amount is pct. */
  /* r428 (port of held r390 correction): a proc that deals "% of the (pre-crit) hit" is a derived hit. It already carries the
     triggering hit's core stat, pool and payoffs, so it is marked _derived and coreFinal strips the payoff bucket
     instead of multiplying by core stat x pool again. Weapon-hit procs (which include procMul) are unchanged. */
  function dealH(s, t, el, amt, tag) { return deal(s, t, el, amt, tag, "derived"); }
  var splashDepth = 0; /* r467 N-PoisonPackStacking */
  function asSplash(fn) { splashDepth++; try { return fn(); } finally { splashDepth--; } }
  function deal(s, t, el, amt, tag, exact) {
    if (!t || t.dead || !(amt > 0) || !root.ABEffects || !ABEffects.applyHit) return 0;
    el = el || "fire";
    var em = elemMult(s, el), raw = el === "fire" ? amt : amt / (1 + em);
    var pk = { kind: "effect", source: "player", canMiss: false, canCrit: false, canLeech: false, tag: tag || "distinct" };
    if (exact === "derived") pk._derived = true;
    else if (exact) { pk._rwExact = true; pk._rwOwn = true; }
    pk[el === "lightning" ? "light" : el] = raw;
    if (splashDepth > 0) pk._r467Splash = 1; /* r467 N-PoisonPackStacking: splash damage never applies poison stacks */
    ABEffects.applyHit(s, t, pk);
    return amt;
  }
  function elemName(el) { return el === "light" ? "lightning" : (el || "fire"); }
  function flash(s, x, y, color, r) { if (s && s.effects) s.effects.push({ type: "ring", x: x, y: y, radius: r || 1.2, t: 0.35, max: 0.35, color: color || "#ffd34d" }); }
  function preCrit(amount, payload, s) {
    if (!payload || !payload.crit) return amount;
    var m = payload.critApplied; if (!(m > 1)) m = (sheet(s).critMult) || 1.5;
    return m > 1 ? amount / m : amount;
  }
  function chance(pct, payload) { return payload && payload.force ? true : Math.random() * 100 < pct; }

  /* ---------- worn distinct effects ---------- */
  function wornItems(p) {
    var out = [], eq = (p && p.equipment) || {};
    for (var k in eq) { var it = eq[k]; if (it && it.uniqueId && it.identified !== false) out.push(it); }
    return out;
  }
  function wornList(p) {
    var out = [];
    if (!on() || !p) return out;
    var seenFx = {};
    wornItems(p).forEach(function (it) {
      var d = effDef(it.uniqueId); if (!d) return;
      if (root.ABWear && ABWear.active && !ABWear.active(it)) return;
      /* r365: two copies of the same unique (dual-wield main hand + offhand) count once, like wornCapstones and ABEffects.equippedUniques. */
      if (seenFx[it.uniqueId]) return;
      seenFx[it.uniqueId] = 1;
      out.push({ item: it, id: it.uniqueId, d: d, n: scaled(d, it) });
    });
    /* r342 Stage 5 soul-steal: a worn item fighting at Stage 5 that stole a distinct unique's soul runs that effect,
       scaled from the consumed unique's own snapshot (its real numbers). */
    if (root.ABSoulSteal && ABSoulSteal.stolenDistinct) try { ABSoulSteal.stolenDistinct(p).forEach(function (x) { out.push(x); }); } catch (e) { stats.err = (stats.err || 0) + 1; }
    return out;
  }
  function wornCapstones(p) {
    var out = [], seen = {};
    if (!on() || !p) return out;
    wornItems(p).forEach(function (it) {
      if (!isMythical(it)) return;
      var d = capDef(it.uniqueId); if (!d) return;
      if (root.ABWear && ABWear.active && !ABWear.active(it)) return;
      if (seen[it.uniqueId]) return;
      seen[it.uniqueId] = 1;
      out.push({ item: it, id: it.uniqueId, d: d, n: scaled(d, it) });
    });
    return out;
  }
  function logCapFire(w, key) {
    if (key === "cap" && root.ABEffects && ABEffects.recordFired) {
      ABEffects.recordFired({ type: "dxcap_" + w.id, name: w.d && w.d.name, item: w.id, capstone: true, nums: w.n });
    }
  }
  /* awaken stage bonuses active on worn items */
  function stageOf(it) { return root.ABAwaken && ABAwaken.active ? ABAwaken.active(it) : (it.awaken && it.awaken.stage) || 0; }
  function wornAwaken(p) {
    var out = [];
    if (!on() || !p || !root.ABAwaken || !ABAwaken.on || !ABAwaken.on()) return out;
    var bestAw = {}, orderAw = [];
    wornItems(p).forEach(function (it) {
      var a = awDef(it.uniqueId); if (!a) return;
      if (root.ABAwaken.eligible && !ABAwaken.eligible(it)) return;
      if (root.ABWear && ABWear.active && !ABWear.active(it)) return;
      var st = stageOf(it); if (st < 1) return;
      /* r365: duplicate copies of one unique (dual-wield) run their Awaken stages once, from the copy with the higher stage. */
      if (bestAw[it.uniqueId]) { if (st > bestAw[it.uniqueId].st) bestAw[it.uniqueId] = { it: it, a: a, st: st }; return; }
      bestAw[it.uniqueId] = { it: it, a: a, st: st }; orderAw.push(it.uniqueId);
    });
    orderAw.forEach(function (uid) {
      var it = bestAw[uid].it, a = bestAw[uid].a, st = bestAw[uid].st;
      ["s1", "s2", "s3", "s5"].forEach(function (k, i) {
        var need = [1, 2, 3, 5][i];
        if (need === 5 && it.awaken && it.awaken.soul && it.awaken.soul.id && !(it.awaken.soul.id === it.uniqueId && root.ABSoulSteal && ABSoulSteal.selfDevourOn && ABSoulSteal.selfDevourOn())) return; /* r342: a soul-stolen Stage 5 replaces the item's own Stage 5; r369: a legacy self-stolen soul is Devoured and keeps its own Stage 5 */
        if (a[k] && st >= need) out.push({ item: it, id: it.uniqueId, stage: need, d: a[k], n: scaled(a[k], it, 1) });
      });
    });
    return out;
  }

  /* ---------- condition checks (outgoing) ---------- */
  function condOk(c, s, p, t, a, payload, n, m) {
    var tm = now(s);
    switch (c) {
      case "always": return true;
      case "twin": return twinBoth(n._item);
      case "still": return !p.moving;
      case "moving": return !!p.moving;
      case "far": return dist(p, t) >= (n.tiles || 5);
      case "near": return dist(p, t) <= (n.tiles || 1.8);
      case "fullTarget": return lifeFrac(t) >= 0.999;
      case "healthyTarget": return lifeFrac(t) > (n.above || 50) / 100;
      case "lowTarget": return lifeFrac(t) < (n.below || 35) / 100;
      case "chilled": return chilled(t);
      case "poisoned": return !!(t && ((root.ABPoison && ABPoison.stacks && ABPoison.stacks(t) > 0) || (t.poison && (t.poison.stacks > 0 || t.poison.t > 0))));
      case "notChilled": return !chilled(t);
      case "boss": return isBoss(t);
      case "elite": return isElite(t);
      case "skill": return isSkill(payload || a);
      case "basic": return !isSkill(payload || a);
      case "crit": return !!(payload && payload.crit);
      case "lowLife": return heroFrac(s) < (n.below || 50) / 100;
      case "highLife": return heroFrac(s) > (n.above || 80) / 100;
      case "surrounded": return foesNear(s, n.radius || 3) >= (n.count || 3);
      case "alone": return foesNear(s, n.radius || 4) <= 1;
      case "focusHigh": return focusFrac(s) > (n.above || 70) / 100;
      case "focusLow": return focusFrac(s) < (n.below || 30) / 100;
      case "afterKill": return m.killUntil > tm;
      case "afterHurt": return m.hurtUntil > tm;
      case "streak": return t && m.streakUid === t.uid && (m.streak || 0) >= (n.hits || 3);
      case "servants": return servants(s).length >= (n.count || 1);
      case "warded": return (p.buffs || []).some(function (b) { return (b.absorb || 0) > 0; });
      case "firstOnTarget": return t && !(t._dxSeen && t._dxSeen[n._id]);
      case "switched": return !!(t && m.prevTarget && m.prevTarget !== t.uid);
      case "behind": return behind(p, t);
      case "unstruck": return !((m.lastHurtT || -999) > tm - (n.window || 4));
      case "afterFlask": return m.flaskUntil > tm;
      case "afterBlock": return m.blockUntil > tm;
      case "noServants": return servants(s).length === 0;
      case "loneFoe": return !!(t && near(s, t.x, t.y, n.radius || 3, t).length === 0);
      case "crowdTarget": return !!(t && near(s, t.x, t.y, n.radius || 3, t).length >= (n.count || 2));
      case "surroundedServants": return servantsNear(s, n.radius || 5) >= (n.count || 1);
      case "targetServant": return !!(t && servantsNear(s, 99, t, n.radius || 3) >= 1);
      default: return false;
    }
  }

  /* outgoing multiplier from bonus-type effects (preDamage) */
  function outgoing(s, t, a) {
    var p = s.player, m = mem(p), pct = 0;
    function one(n, id, key) {
      if (n.mech !== "bonus") return;
      var nn = Object.assign({}, n, { _id: id + key });
      if (!condOk(n.cond || "always", s, p, t, a, a, nn, m)) return;
      var add = n.pct || 0;
      if (n.cond === "streak" && n.perHit) add = Math.min(n.maxPct || add, add * Math.floor((m.streak || 0) / (n.hits || 3)));
      if (n.cond === "surrounded" && n.perFoe) add = Math.min(n.maxPct || add * 3, add * foesNear(s, n.radius || 3));
      if (n.cond === "servants" && n.perServant) add = Math.min(n.maxPct || add * 3, add * servants(s).length);
      if (n.cond === "surroundedServants" && n.perServant) add = Math.min(n.maxPct || add * 3, add * servantsNear(s, n.radius || 5));
      if (n.cond === "crowdTarget" && n.perFoe) add = Math.min(n.maxPct || add * 3, add * (t ? near(s, t.x, t.y, n.radius || 3, t).length : 0));
      if (n.scaleMissing) add = add * Math.max(0, 1 - focusFrac(s));
      if (n.scaleFocus) add = add * Math.max(0, Math.min(1, focusFrac(s)));
      if (n.scaleUnstruck) { var since = m.lastHurtT == null ? 99 : tm - m.lastHurtT; add = add * Math.max(0, Math.min(1, since / (n.fullSec || 5))); }
      pct += add; bump(id + ":" + key);
    }
    wornList(p).forEach(function (w) { one(w.n, w.id, "fx"); });
    wornCapstones(p).forEach(function (w) { var before = pct; one(w.n, w.id, "cap"); if (pct > before) logCapFire(w, "cap"); });
    wornAwaken(p).forEach(function (w) { one(w.n, w.id, "s" + w.stage); });
    pct += stackBonus(s);
    pct += spectrumBonus(s, a);
    pct += answerBonus(s);
    pct += undertowBonus(s);
    pct += r353Bonus(s, t, a);
    if (root.ABRework && ABRework.outgoing) pct += ABRework.outgoing(s, t, a) || 0;
    return pct;
  }
  function wrapPre() {
    var T = root.ABTree;
    if (!T || typeof T.preDamage !== "function" || T.__dx) return false;
    var orig = T.preDamage;
    T.preDamage = function (e, target, a) {
      var r = orig.apply(this, arguments);
      try {
        if (e && e.player && target && target !== e.player && !target.friendly && a && a.source === "player" && !a.minion && !PROC[a.kind]) {
          /* mark "first hit on this foe" before damage resolves */
          var pct = outgoing(e, target, a);
          if (pct > 0) { var k = 1 + pct / 100; if (T.bucket) T.bucket(a, "pool", k); else for (var i = 0; i < DMG_KEYS.length; i++) if (typeof a[DMG_KEYS[i]] === "number") a[DMG_KEYS[i]] *= k; a.dxPct = Math.round(pct * 10) / 10; }
          if (root.ABRework && ABRework.preDamage) ABRework.preDamage(e, target, a);
          markSeen(e.player, target);
        } else if (e && e.player && target && target !== e.player && !target.friendly && a && a.source === "player" && (a.minion || (a.kind === "dot" && !a._rwOwn)) && root.ABRework && ABRework.secondary) {
          ABRework.secondary(e, target, a);
        }
      } catch (err) { stats.err = (stats.err || 0) + 1; }
      return r;
    };
    T.__dx = true; wrappedPre = true;
    return true;
  }
  function markSeen(p, t) {
    if (!t) return;
    t._dxSeen = t._dxSeen || {};
    wornList(p).forEach(function (w) { if (w.d.cond === "firstOnTarget") t._dxSeen[w.id + "fx"] = 1; });
    wornCapstones(p).forEach(function (w) { if (w.d.cond === "firstOnTarget") t._dxSeen[w.id + "cap"] = 1; });
  }

  /* ---------- action helpers for event mechanics ---------- */
  function hitBase(ev, s) { return Math.max(0, preCrit(ev.amount || 0, ev, s)); }
  function rider(s, n, t, id, name) {
    var prevKey = refundHit && refundHit.key;
    if (refundHit) refundHit.key = id || prevKey || "rider";
    var p = s.player;
    if (n.chill) chill(t, n.chill);
    if (n.healPct) heal(s, maxLife(s) * n.healPct / 100);
    if (n.manaPct) mana(s, maxMana(s) * n.manaPct / 100);
    if (n.cdCut) shave(p, n.cdCut, n);
    if (n.wardPct) ward(s, "dx-w-" + id, name, maxLife(s) * n.wardPct / 100, n.dur || 4, maxLife(s) * (n.maxPct || n.wardPct * 3) / 100);
    if (refundHit) refundHit.key = prevKey;
  }
  
  /* TTPC-308 awaken riders: a short speed buff, and a chill on the struck foe */
  function rider2(s, n, t, id, name) {
    if (n.buffSec && n.mech !== "kill" && n.mech !== "hit_buff") { var mods = {}; if (n.move) mods.frw = n.move; if (n.ias) mods.ias = n.ias; if (n.fcr) mods.fcr = n.fcr; buff(s, "dx-b-" + id, name, n.buffSec, mods); }
    if (n.freeze && t) chill(t, n.freeze);
  }
  function splashAround(s, t, r, el, amt, tag) { near(s, t.x, t.y, r, t).forEach(function (m) { asSplash(function () { deal(s, m, el, amt, tag); }); }); }
  function splashH(s, t, r, el, amt, tag) { near(s, t.x, t.y, r, t).forEach(function (m) { asSplash(function () { dealH(s, m, el, amt, tag); }); }); }

  /* run one mechanic for event ev of kind "hit" | "kill" | "hurt" */
  /* r406: Crown of Twin Oaths. Holding two runewords is its main effect. */
  function twinBoth(it) {
    var w = it && it.runewords;
    return !!(w && w[0] && w[1] && w[0] !== w[1]);
  }
  function twinWord(it, wordId, s) {
    if (!on() || !s || !s.player || !twinBoth(it)) return;
    var p = s.player;
    if (p.equipment.helm !== it || it.identified === false) return;
    var pair = it.runewords.indexOf(wordId); if (pair < 0) return;
    wornAll(p).forEach(function (w) {
      if (w.item !== it || w.n.mech !== "twin_word") return;
      var n = w.n, id = w.id + ":" + w.key;
      if (n.pair != null && n.pair !== pair) return;
      if (n.wardPct) {
        var cap = maxLife(s) * (n.maxPct || n.wardPct) / 100;
        var old = (p.buffs || []).find(function (b) { return b.id === "dx-w-" + id; });
        if (old) old.absorbMax = cap;
        ward(s, "dx-w-" + id, w.d.name, maxLife(s) * n.wardPct / 100, n.dur || 4, cap);
      }
      if (n.manaPct) mana(s, maxMana(s) * n.manaPct / 100);
      if (n.healPct) heal(s, maxLife(s) * n.healPct / 100);
      if (n.buffSec) buff(s, "dx-b-" + id, w.d.name, n.buffSec, { frw: n.move || 0, ias: n.ias || 0 });
      bump(id); if (w.key === "cap") logCapFire(w, "cap");
    });
  }
  function run(w, kind, ev, s, key) {
    var n = w.n, d = w.d, p = s.player, m = mem(p), t = ev.target, tm = now(s), id = w.id + ":" + key, name = d.name || "Awaken";
    var el = n.element || "fire", M = n.mech, base;
    var mine = kind === "hit" ? (ev.source === "player" && !ev.minion) : true;
    if (!mine) return;
    if (kind === "kill" && (!t || t === p || t.friendly)) return;
    switch (M) {
      case "bonus": return; /* handled in preDamage */
      case "twin_passive": return;
      case "twin_word": return;
      case "twin_crit": {
        if (kind !== "hit" || !t || !ev.crit || !twinBoth(w.item)) return;
        var targets = [t].concat(near(s, t.x, t.y, n.radius || 2.5, t).sort(function (a, b) { return dist(a, t) - dist(b, t); }));
        targets = targets.slice(0, n.count || 2);
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        targets.forEach(function (q) { if (q === t) dealH(s, q, n.element || "lightning", base, name); else asSplash(function () { dealH(s, q, n.element || "lightning", base, name); }); });
        flash(s, t.x, t.y, d.flash || "#8fd8ff", n.radius || 2.5); bump(id); return;
      }
      case "chance_burst":
        if (kind !== "hit" || !t) return;
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        if (!chance(n.chance == null ? 25 : n.chance, ev)) return;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, el, base, name); if (n.radius) splashH(s, t, n.radius, el, base * (n.splashPct == null ? 100 : n.splashPct) / 100, name);
        rider(s, n, t, id, name); rider2(s, n, t, id, name); flash(s, t.x, t.y, d.flash, n.radius); bump(id); return;
      case "nth":
        if (kind !== "hit" || !t) return;
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        m[id] = (m[id] || 0) + 1; if (m[id] < (n.every || 4)) return; m[id] = 0;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        if (n.onTarget !== false) dealH(s, t, el, base, name);
        if (n.chains) {
          near(s, t.x, t.y, n.radius || 4, t).sort(function (x, y) { return dist(x, t) - dist(y, t); }).slice(0, n.chains).forEach(function (q) { asSplash(function () { dealH(s, q, el, base, name); }); });
        } else if (n.radius) splashH(s, t, n.radius, el, base, name);
        if (n.chill) { chill(t, n.chill); if (n.radius) near(s, t.x, t.y, n.radius, t).forEach(function (q) { chill(q, n.chill); }); }
        rider2(s, n, t, id, name);
        rider(s, n, t, id, name); flash(s, t.x, t.y, d.flash, n.radius); bump(id); return;
      case "stacks":
        if (kind !== "hit" || !t) return;
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        t._dxStacks = t._dxStacks || {};
        var c = (t._dxStacks[id] || 0) + 1;
        if (c >= (n.stacks || 4)) {
          t._dxStacks[id] = 0;
          base = hitBase(ev, s) * (n.pct || 0) / 100;
          dealH(s, t, el, base, name); if (n.radius) splashH(s, t, n.radius, el, base * (n.splashPct == null ? 100 : n.splashPct) / 100, name);
          if (n.chill) near(s, t.x, t.y, n.radius || 2.4, null).forEach(function (q) { chill(q, n.chill); });
          rider(s, n, t, id, name); flash(s, t.x, t.y, d.flash, n.radius); bump(id);
          rider2(s, n, t, id, name);
        } else t._dxStacks[id] = c;
        if (n.slowEach) chill(t, n.slowEach);
        return;
      case "every_target": /* hit a foe for the first time / each new foe */
        if (kind !== "hit" || !t) return;
        t._dxSeen = t._dxSeen || {}; if (t._dxSeen[id]) return;
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        t._dxSeen[id] = 1;
        rider2(s, n, t, id, name);
        base = hitBase(ev, s) * (n.pct || 0) / 100; dealH(s, t, el, base, name); rider(s, n, t, id, name); bump(id); return;
      case "delay":
        if (kind !== "hit" || !t) return;
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        delayed.push({ fromHit: true, at: tm + (n.delay || 1), t: t, el: el, amt: hitBase(ev, s) * (n.pct || 0) / 100, tag: name, id: id, radius: n.radius, s: s, n: n, cdrAction: ev && ev.rwAction, cdrFrame: s.time || 0 });
        bump(id + ":queued"); return;
      case "leech":
        if (kind !== "hit") return;
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        if (n.to === "mana") mana(s, hitBase(ev, s) * (n.pct || 0) / 100); else heal(s, hitBase(ev, s) * (n.pct || 0) / 100);
        rider(s, { cdCut: n.cdCut, wardPct: n.wardPct, dur: n.dur, maxPct: n.maxPct }, t, id, name); rider2(s, n, t, id, name);
        bump(id); return;
      case "hit_ward":
        if (kind !== "hit") return;
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        if (n.every) { m[id] = (m[id] || 0) + 1; if (m[id] < n.every) return; m[id] = 0; }
        ward(s, "dx-w-" + id, name, maxLife(s) * (n.pct || 0) / 100, n.dur || 5, maxLife(s) * (n.maxPct || 15) / 100);
        rider2(s, n, t, id, name);
        rider(s, { manaPct: n.manaPct, cdCut: n.cdCut }, t, id, name); bump(id); return;
      case "hit_mana":
        if (kind !== "hit") return;
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        mana(s, maxMana(s) * (n.pct || 0) / 100); rider(s, { healPct: n.healPct, cdCut: n.cdCut, wardPct: n.wardPct, dur: n.dur, maxPct: n.maxPct }, t, id, name); rider2(s, n, t, id, name); bump(id); return;
      case "hit_chill":
        if (kind !== "hit" || !t) return;
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        if (n.chance != null && !chance(n.chance, ev)) return;
        if (!n.shatter) {
          chill(t, n.dur || 2);
          if (n.radius) near(s, t.x, t.y, n.radius, t).forEach(function (q) { chill(q, n.dur || 2); });
        } else if (!chilled(t)) return;
        if (n.pct && chilled(t) && n.shatter && !cd(id, s, n.cooldown || 1)) { base = hitBase(ev, s) * n.pct / 100; splashH(s, t, n.radius || 1.8, "cold", base, name); dealH(s, t, "cold", base, name); }
        rider(s, { healPct: n.healPct, manaPct: n.manaPct, cdCut: n.cdCut, wardPct: n.wardPct, dur: n.dur, maxPct: n.maxPct }, t, id, name); rider2(s, n, t, id, name);
        bump(id); return;
      case "hit_buff":
        if (kind !== "hit") return;
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        m[id] = Math.min(n.maxStacks || 5, (m[id + "t"] > tm ? m[id] || 0 : 0) + 1); m[id + "t"] = tm + (n.dur || 4);
        rider(s, { healPct: n.healPct, manaPct: n.manaPct, cdCut: n.cdCut, wardPct: n.wardPct, maxPct: n.maxPct }, t, id, name); rider2(s, n, t, id, name); bump(id); return;
      case "streak_track": return;
      case "kill":
        if (kind !== "kill") return;
        if (n.chance != null && !chance(n.chance, ev)) return;
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        if (n.pct) { base = weaponHit(s) * procMul(s) * n.pct / 100; if (n.lifePct) base = Math.max(base, (t.maxHp || 0) * n.lifePct / 100); splashAround(s, t, n.radius || 2, el, base, name); flash(s, t.x, t.y, d.flash, n.radius || 2); }
        rider(s, n, t, id, name);
        rider2(s, n, t, id, name);
        if (n.chill) near(s, t.x, t.y, n.radius || 2.5, null).forEach(function (q) { chill(q, n.chill); });
        if (n.buffSec) { var mods = {}; if (n.move) mods.frw = n.move; if (n.ias) mods.ias = n.ias; if (n.fcr) mods.fcr = n.fcr; buff(s, "dx-b-" + id, name, n.buffSec, mods); }
        m.killUntil = tm + (n.window || 3);
        bump(id); return;
      case "hurt":
        if (kind !== "hurt") return;
        m.lastHurt = tm; m.hurtUntil = tm + (n.window || 3);
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        if (n.below != null && heroFrac(s) >= n.below / 100) return;
        if (n.needFoes && foesNear(s, n.foeRadius || 3) < n.needFoes) return;
        if (n.stillOnly && p.moving) return;
        var src = ev.source;
        if (n.pct) {
          base = weaponHit(s) * procMul(s) * n.pct / 100;
          if (src && src !== p && !src.dead && src.hp != null) deal(s, src, el, base, name);
          if (n.radius) near(s, p.x, p.y, n.radius, src).forEach(function (q) { asSplash(function () { deal(s, q, el, base, name); }); if (n.chill) chill(q, n.chill); });
          flash(s, p.x, p.y, d.flash, n.radius || 1.5);
        } else if (n.chill) { if (src && src !== p) chill(src, n.chill); if (n.radius) near(s, p.x, p.y, n.radius, null).forEach(function (q) { chill(q, n.chill); }); }
        if (n.wardPct || n.below != null && n.shieldPct) ward(s, "dx-w-" + id, name, maxLife(s) * (n.wardPct || n.shieldPct) / 100, n.dur || 4, maxLife(s) * (n.wardPct || n.shieldPct) / 100);
        rider(s, { healPct: n.healPct, manaPct: n.manaPct, cdCut: n.cdCut }, t, id, name);
        rider2(s, n, t, id, name);
        bump(id); return;
      case "periodic": return; /* tick */
      default: return;
    }
  }

  function track(kind, ev, s) {
    var p = s.player, m = mem(p), t = ev.target, tm = now(s);
    if (kind === "hit" && ev.source === "player" && !ev.minion && t) {
      if (m.streakUid === t.uid) m.streak = (m.streak || 0) + 1; else { m.streakUid = t.uid; m.streak = 1; }
      m.lastTarget = t.uid;
    }
    if (kind === "kill") m.killUntil = Math.max(m.killUntil || 0, tm + 3);
    if (kind === "hit" && ev.source === "player" && !ev.minion && t) { m.prevTarget = m.curTarget; m.curTarget = t.uid; }
    if (kind === "hurt") { m.lastHurtT = tm; m.lastHurt = tm; m.hurtUntil = Math.max(m.hurtUntil || 0, tm + 3); }
  }
  /* hurt mechanics with reducePct refund part of the hit (damage reduction), before the death check */
  function onHurtReduce(ev) {
    var s = ev && ev.state; if (!s || !s.player || !on()) return;
    if ((ev.kind === "dot" || ev.kind === "lava") && root.ABRework && ABRework.onHurtReduce) { ABRework.onHurtReduce(ev); return; }
    if (PROC[ev.kind]) return;
    var amt = ev.amount || 0; if (!(amt > 0)) return;
    var p = s.player, red = 0, m = mem(p), tm = now(s);
    var all = wornList(p).concat(wornCapstones(p).map(function (w) { w._isCap = true; return w; })).concat(wornAwaken(p));
    var negGap = 6;
    /* r369b: Nave Ward's whole effect is the first-hit negate; Devoured its twin shortens the quiet time before it re-arms (6s / multiplier) */
    try { all.forEach(function (w) { if (w.n.mech === "first_negate" && w.n._devour > 1) negGap = Math.min(negGap, 6 / w.n._devour); }); } catch (eN) {}
    if (!(m.lastHurtAny > tm - negGap)) {
      all.forEach(function (w) { if (w.n.mech === "first_negate") { red += 100; bump(w.id + ":first"); } });
    }
    m.lastHurtAny = tm;
    all.forEach(function (w) {
      var n = w.n; if (n.mech !== "guard") return;
      if (n.cond === "still" && p.moving) return;
      if (n.below != null && heroFrac(s) >= n.below / 100) return;
      if (n.aboveLife != null && heroFrac(s) <= n.aboveLife / 100) return;
      red += n.pct || 0; bump(w.id + (w._isCap ? ":cap" : ":guard")); if (w._isCap) logCapFire(w, "cap");
    });
    red = Math.min(100, red);
    if (red > 0) p.hp = Math.min(maxLife(s), (p.hp || 0) + amt * red / 100 * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1)); /* r463 N-GlobalHealCut */
    if (root.ABRework && ABRework.onHurtReduce) ABRework.onHurtReduce(ev);
  }

  /* ---------- r346 TTPC-131: six new endgame Ashen slot uniques, each with its own mechanic ----------
     alt_elem      (Rimewake Circlet): skill hits alternate a cold wake (chill) and a lightning wake (Focus).
     servant_strike(Lantern Vigil): hits landed by your servants make the lantern answer around that foe, with a ward.
     store_hurt    (Bellowplate): damage you take is stored (capped) and released by your next hit.
     seep          (Blightcarapace): hits on poisoned foes add seeps; at {stacks} seeps the rot bursts.
     flask_dodge   (Flaskroad Girdle): after a flask, your next dodge bursts around you and quickens you.
     skill_cycle   (Prism Cadence): skill hits cycle fire, cold, lightning; every {every}th releases that element.
     Capstones: crit_split, servant_hurt, hurt_answer, poison_kill, dodge_reward, spectrum.
     All pct values scale like the other distinct effects; damage is pct of the real pre-crit hit or of your weapon hit. */
  var NEW_MECH = { alt_elem: 1, servant_strike: 1, store_hurt: 1, seep: 1, flask_dodge: 1, skill_cycle: 1,
    crit_split: 1, servant_hurt: 1, hurt_answer: 1, poison_kill: 1, dodge_reward: 1, spectrum: 1,
    /* r352 */ arc_conduit: 1, riposte_flurry: 1, spore_trail: 1, pack_rally: 1, rime_shell: 1, tide_pendulum: 1,
    overcharge_chain: 1, salt_bleed: 1, venom_tempo: 1, shepherd_mark: 1, deep_freeze_burst: 1, cinder_undertow: 1,
    /* r353 */ cinder_brand: 1, hearth_surge: 1, brine_parry: 1, razor_wake: 1, thorn_leach: 1,
    blight_pulse: 1, helm_lunge: 1, cutwater_crit: 1, pyre_halo: 1, ember_zenith: 1 };
  function hasWard(p) { return !!(p && (p.buffs || []).some(function (b) { return (b.absorb || 0) > 0 && (b.remaining == null || b.remaining > 0); })); }
  var CYCLE = ["fire", "cold", "light"];
  function poisoned(t) {
    if (!t) return false;
    try { if (root.ABPoison && ABPoison.stacks && ABPoison.stacks(t) > 0) return true; } catch (e) {}
    return !!(t.poison && t.poison.t > 0);
  }
  function wornAll(p) {
    return wornList(p).map(function (w) { w.key = "fx"; return w; })
      .concat(wornCapstones(p).map(function (w) { w.key = "cap"; return w; }))
      .concat(wornAwaken(p).map(function (w) { w.key = "s" + w.stage; return w; }));
  }
  function newRun(w, kind, ev, s) {
    var n = w.n, d = w.d, p = s.player, m = mem(p), t = ev.target, tm = now(s), id = w.id + ":" + w.key, name = d.name || "Awaken";
    var M = n.mech, base;
    if (kind === "hit") {
      var servantHit = ev.source === "player" && !!ev.minion;
      var ownHit = ev.source === "player" && !ev.minion;
      if (M === "servant_strike") {
        if (!servantHit || !t) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        base = weaponHit(s) * procMul(s) * (n.pct || 0) / 100;
        deal(s, t, n.element || "fire", base, name);
        if (n.radius) splashAround(s, t, n.radius, n.element || "fire", base, name);
        rider(s, n, t, id, name); flash(s, t.x, t.y, d.flash, n.radius); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "pack_rally") {
        if (!servantHit || !t) return;
        var prc = (m[id + "pr"] || 0) + 1;
        if (prc < (n.every || 4)) { m[id + "pr"] = prc; return; }
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        m[id + "pr"] = 0;
        base = weaponHit(s) * procMul(s) * (n.pct || 0) / 100;
        near(s, p.x, p.y, n.radius || 3.6, null).forEach(function (q) { asSplash(function () { deal(s, q, n.element || "cold", base, name); }); });
        if (n.wardPct) ward(s, "dx-w-" + id, name, maxLife(s) * n.wardPct / 100, n.dur || 4, maxLife(s) * (n.maxPct || 12) / 100);
        flash(s, p.x, p.y, d.flash, n.radius || 3.6); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "shepherd_mark" && servantHit && t) {
        if (!(t._dxShep > tm)) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        base = weaponHit(s) * procMul(s) * (n.pct || 0) / 100;
        deal(s, t, n.element || "fire", base, name);
        if (n.manaPct) mana(s, maxMana(s) * n.manaPct / 100);
        flash(s, t.x, t.y, d.flash, 1.4); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (!ownHit || !t) return;
      if (M === "alt_elem") {
        if (n.cond && !condOk(n.cond, s, p, t, ev, ev, Object.assign({}, n, { _id: id }), m)) return;
        var k = m[id + "alt"] || 0; m[id + "alt"] = k + 1;
        var el = (k % 2 === 0) ? (n.elemA || "cold") : (n.elemB || "light");
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, el, base, name);
        if (el === "cold" && n.chill) chill(t, n.chill);
        if (el !== "cold" && n.manaPct) mana(s, maxMana(s) * n.manaPct / 100);
        flash(s, t.x, t.y, el === "cold" ? "#7fd8ff" : "#c9a6ff", 1.2); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "store_hurt") {
        var st = m[id + "store"] || 0; if (!(st > 0)) return;
        m[id + "store"] = 0;
        base = st * (n.pct || 100) / 100;
        deal(s, t, n.element || "phys", base, name);
        if (n.radius) splashAround(s, t, n.radius, n.element || "phys", base, name);
        flash(s, t.x, t.y, d.flash, n.radius); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "seep") {
        if (!poisoned(t)) return;
        t._dxStacks = t._dxStacks || {};
        var c = (t._dxStacks[id] || 0) + 1;
        if (c >= (n.stacks || 4)) {
          t._dxStacks[id] = 0;
          base = hitBase(ev, s) * (n.pct || 0) / 100;
          dealH(s, t, "poison", base, name);
          if (n.radius) splashH(s, t, n.radius, "poison", base, name);
          rider(s, n, t, id, name); flash(s, t.x, t.y, d.flash, n.radius); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        } else t._dxStacks[id] = c;
        return;
      }
      if (M === "hurt_answer") {
        if (!(m[id + "ans"] > tm)) return;
        m[id + "ans"] = 0;
        if (n.ias && n.buffSec) buff(s, "dx-b-" + id, name, n.buffSec, { ias: n.ias });
        bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "skill_cycle") {
        if (!isSkill(ev)) return;
        var every = n.every || 3;
        var ci = m[id + "cyc"] || 0; m[id + "cyc"] = ci + 1;
        if ((ci + 1) % every !== 0) return;
        var cel = CYCLE[(Math.floor(ci / every)) % 3];
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, cel, base, name);
        if (n.radius) splashH(s, t, n.radius, cel, base, name);
        if (cel === "cold" && n.chill) { chill(t, n.chill); if (n.radius) near(s, t.x, t.y, n.radius, t).forEach(function (q) { chill(q, n.chill); }); }
        flash(s, t.x, t.y, cel === "fire" ? "#ff7a3d" : cel === "cold" ? "#7fd8ff" : "#c9a6ff", n.radius); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "spectrum") {
        if (!isSkill(ev)) return;
        if (m[id + "ready"]) {
          m[id + "ready"] = 0;
          if (n.manaPct) mana(s, maxMana(s) * n.manaPct / 100);
          bump(id + ":spend");
        }
        var sc = (m[id + "n"] || 0) + 1;
        if (sc >= (n.every || 3)) { sc = 0; m[id + "ready"] = 1; bump(id); if (w.key === "cap") logCapFire(w, "cap"); }
        m[id + "n"] = sc;
        return;
      }
      if (M === "crit_split") {
        if (!ev.crit) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, "cold", base / 2, name); dealH(s, t, "light", base / 2, name);
        if (n.radius) near(s, t.x, t.y, n.radius, t).forEach(function (q) { asSplash(function () { dealH(s, q, "cold", base / 2, name); }); asSplash(function () { dealH(s, q, "light", base / 2, name); }); if (n.chill) chill(q, n.chill); });
        if (n.chill) chill(t, n.chill);
        flash(s, t.x, t.y, d.flash, n.radius); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "arc_conduit") {
        if (!isSkill(ev)) return;
        var prevUid = m[id + "tag"], prevT = m[id + "tagT"] || 0, prevRef = m[id + "tagRef"];
        var canArc = prevUid != null && prevT > tm && (prevUid !== t.uid || foesNear(s, 5) <= 1);
        if (canArc && !(n.cooldown && cd(id, s, n.cooldown))) {
          base = hitBase(ev, s) * (n.pct || 0) / 100;
          dealH(s, t, n.element || "light", base, name);
          if (prevRef && prevRef !== t && !prevRef.dead) dealH(s, prevRef, n.element || "light", base, name);
          if (n.manaPct) mana(s, maxMana(s) * n.manaPct / 100);
          m[id + "tag"] = t.uid; m[id + "tagT"] = tm + (n.dur || 4); m[id + "tagRef"] = t;
          flash(s, t.x, t.y, d.flash, 1.8); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        } else {
          m[id + "tag"] = t.uid; m[id + "tagT"] = tm + (n.dur || 4); m[id + "tagRef"] = t;
        }
        return;
      }
      if (M === "overcharge_chain") {
        if (!isSkill(ev)) return;
        var chg = (m[id + "chg"] || 0) + 1;
        if (chg < (n.stacks || 4)) { m[id + "chg"] = chg; return; }
        m[id + "chg"] = 0;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, n.element || "light", base, name);
        if (n.chill) chill(t, n.chill);
        var others = near(s, t.x, t.y, n.radius || 4.2, t).slice(0, n.chains || 3);
        others.forEach(function (q) { asSplash(function () { dealH(s, q, n.element || "light", base, name); }); if (n.chill) chill(q, n.chill); });
        flash(s, t.x, t.y, d.flash, n.radius || 4.2); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "riposte_flurry") {
        if (dist(p, t) > (n.range || 2.6) + (t.radius || 0.3)) return;
        var moved = p.moving || (m.lastMoveT > tm - 2) || (m.lastDodgeT > tm - 2);
        if (!moved) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, n.element || "phys", base, name);
        if (n.wardPct) ward(s, "dx-w-" + id, name, maxLife(s) * n.wardPct / 100, n.dur || 4, maxLife(s) * (n.maxPct || 10) / 100);
        flash(s, t.x, t.y, d.flash, 1.5); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "salt_bleed") {
        if (!ev.crit) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        delayed.push({ fromHit: true, at: tm + (n.delay || 0.6), t: t, el: n.element || "phys", amt: base, tag: name, radius: n.radius || 2.2, n: { healPct: n.healPct }, id: id });
        bump(id + ":armed"); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "venom_tempo") {
        if (!poisoned(t)) return;
        var prevPt = m[id + "pt"] || 0; m[id + "pt"] = tm;
        if (!(prevPt > 0 && tm - prevPt <= (n.dur || 1.5))) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, "poison", base, name);
        if (n.radius) splashH(s, t, n.radius, "poison", base, name);
        if (n.cdCut) shave(p, n.cdCut, n);
        flash(s, t.x, t.y, d.flash, n.radius || 2.4); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "shepherd_mark") {
        if (!isSkill(ev)) return;
        t._dxShep = tm + (n.dur || 4);
        bump(id + ":mark");
        return;
      }
      if (M === "deep_freeze_burst") {
        if (!chilled(t) || !hasWard(p)) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, "cold", base, name);
        if (n.radius) splashH(s, t, n.radius, "cold", base, name);
        if (n.healPct) heal(s, maxLife(s) * n.healPct / 100);
      if (n.buffSec) buff(s, "dx-b-" + id, w.d.name, n.buffSec, { frw: n.move || 0, ias: n.ias || 0 });
        flash(s, t.x, t.y, d.flash, n.radius || 2.6); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "tide_pendulum") {
        var sk = isSkill(ev) ? 1 : 0, prevSk = m[id + "lastSk"];
        m[id + "lastSk"] = sk;
        if (prevSk == null || prevSk === sk) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, n.element || "fire", base, name);
        if (n.radius) splashH(s, t, n.radius, n.element || "fire", base, name);
        if (n.healPct) heal(s, maxLife(s) * n.healPct / 100);
      if (n.buffSec) buff(s, "dx-b-" + id, w.d.name, n.buffSec, { frw: n.move || 0, ias: n.ias || 0 });
        flash(s, t.x, t.y, d.flash, n.radius || 2.5); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "cinder_undertow") {
        if (m[id + "emp"] > tm) { m[id + "emp"] = 0; bump(id + ":spend"); }
        return;
      }
      if (M === "cinder_brand") {
        if (!isSkill(ev)) return;
        var wasBranded = (t._dxCinderT || 0) > tm;
        t._dxCinderT = tm + (n.dur || 5);
        if (!wasBranded) { t._dxCinderN = 1; return; }
        var cb = (t._dxCinderN || 0) + 1;
        if (cb < (n.every || 3)) { t._dxCinderN = cb; return; }
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        t._dxCinderN = 0;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, "fire", base, name);
        if (n.radius) splashH(s, t, n.radius, "fire", base, name);
        if (n.manaPct) mana(s, maxMana(s) * n.manaPct / 100);
        flash(s, t.x, t.y, d.flash, n.radius || 2.6); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "hearth_surge") {
        if (!isSkill(ev)) return;
        if ((m[id + "h"] || 0) > 0 && (m[id + "ht"] || 0) > tm) {
          m[id + "h"] -= 1; bump(id + ":spend");
        }
        if (ev.crit && !(n.cooldown && cd(id, s, n.cooldown))) {
          m[id + "h"] = n.hits || 2; m[id + "ht"] = tm + (n.dur || 4);
          if (n.healPct) heal(s, maxLife(s) * n.healPct / 100);
      if (n.buffSec) buff(s, "dx-b-" + id, w.d.name, n.buffSec, { frw: n.move || 0, ias: n.ias || 0 });
          flash(s, p.x, p.y, d.flash, 1.5); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        }
        return;
      }
      if (M === "brine_parry") {
        if (dist(p, t) > (n.range || 2.8) + (t.radius || 0.3)) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        if (n.wardPct) ward(s, "dx-w-" + id, name, maxLife(s) * n.wardPct / 100, n.dur || 4, maxLife(s) * (n.maxPct || 14) / 100);
        flash(s, p.x, p.y, d.flash, 1.4); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "razor_wake") {
        if (!hasWard(p)) return;
        var rw = (m[id + "rw"] || 0) + 1;
        if (rw < (n.every || 4)) { m[id + "rw"] = rw; return; }
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        m[id + "rw"] = 0;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, "phys", base, name);
        if (n.radius) splashH(s, t, n.radius, "phys", base, name);
        if (n.healPct) heal(s, maxLife(s) * n.healPct / 100);
      if (n.buffSec) buff(s, "dx-b-" + id, w.d.name, n.buffSec, { frw: n.move || 0, ias: n.ias || 0 });
        flash(s, t.x, t.y, d.flash, n.radius || 2.8); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "thorn_leach") {
        if (!poisoned(t)) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        m[id + "tl"] = tm + (n.dur || 4);
        if (n.healPct) heal(s, maxLife(s) * n.healPct / 100);
      if (n.buffSec) buff(s, "dx-b-" + id, w.d.name, n.buffSec, { frw: n.move || 0, ias: n.ias || 0 });
        flash(s, t.x, t.y, d.flash, 1.3); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "blight_pulse") {
        if (!poisoned(t)) return;
        var bp = (m[id + "bp"] || 0) + 1;
        if (bp < (n.every || 4)) { m[id + "bp"] = bp; return; }
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        m[id + "bp"] = 0;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, "poison", base, name);
        if (n.radius) splashH(s, t, n.radius, "poison", base, name);
        if (n.cdCut) shave(p, n.cdCut, n);
        flash(s, t.x, t.y, d.flash, n.radius || 3.0); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "helm_lunge") {
        t._dxLunged = t._dxLunged || {};
        var first = !t._dxLunged[id];
        var movedFar = m[id + "lx"] != null && Math.hypot((p.x || 0) - m[id + "lx"], (p.y || 0) - m[id + "ly"]) >= (n.tiles || 2.5);
        if (!first && !movedFar) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        t._dxLunged[id] = 1; m[id + "lx"] = p.x || 0; m[id + "ly"] = p.y || 0;
        base = weaponHit(s) * procMul(s) * (n.pct || 0) / 100;
        deal(s, t, "phys", base, name);
        if (n.ias && n.buffSec) buff(s, "dx-b-" + id, name, n.buffSec, { ias: n.ias });
        flash(s, t.x, t.y, d.flash, 1.5); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "cutwater_crit") {
        if (!ev.crit) return;
        if (dist(p, t) > (n.range || 2.8) + (t.radius || 0.3)) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, "phys", base, name);
        if (n.radius) splashH(s, t, n.radius, "phys", base, name);
        if (n.manaPct) mana(s, maxMana(s) * n.manaPct / 100);
        flash(s, t.x, t.y, d.flash, n.radius || 2.4); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "ember_zenith") {
        var haloOn = (m[w.id + ":fxhalo"] || 0) > tm;
        var healthy = heroFrac(s) > (n.above || 70) / 100;
        if (!haloOn && !healthy) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        base = hitBase(ev, s) * (n.pct || 0) / 100;
        dealH(s, t, "fire", base, name);
        if (n.radius) splashH(s, t, n.radius, "fire", base, name);
        if (n.wardPct) ward(s, "dx-w-" + id, name, maxLife(s) * n.wardPct / 100, n.dur || 4, maxLife(s) * (n.maxPct || 14) / 100);
        flash(s, t.x, t.y, d.flash, n.radius || 2.5); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      return;
    }
    if (kind === "hurt") {
      if (M === "store_hurt") {
        var cap = maxLife(s) * (n.maxPct || 20) / 100;
        m[id + "store"] = Math.min(cap, (m[id + "store"] || 0) + (ev.amount || 0));
        bump(id + ":stored"); return;
      }
      if (M === "servant_hurt") {
        if (servants(s).length < (n.count || 1)) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        if (n.wardPct) ward(s, "dx-w-" + id, name, maxLife(s) * n.wardPct / 100, n.dur || 4, maxLife(s) * (n.maxPct || n.wardPct * 3) / 100);
        if (n.healPct) heal(s, maxLife(s) * n.healPct / 100);
      if (n.buffSec) buff(s, "dx-b-" + id, w.d.name, n.buffSec, { frw: n.move || 0, ias: n.ias || 0 });
        bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "hurt_answer") { m[id + "ans"] = tm + (n.window || 3); bump(id + ":armed"); return; }
      if (M === "rime_shell") {
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        if (n.wardPct) ward(s, "dx-w-" + id, name, maxLife(s) * n.wardPct / 100, n.dur || 4, maxLife(s) * (n.maxPct || 16) / 100);
        base = weaponHit(s) * procMul(s) * (n.pct || 0) / 100;
        near(s, p.x, p.y, n.radius || 3.2, null).forEach(function (q) { asSplash(function () { deal(s, q, "cold", base, name); }); if (n.chill) chill(q, n.chill); });
        flash(s, p.x, p.y, d.flash, n.radius || 3.2); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      if (M === "pyre_halo") {
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        m[id + "halo"] = tm + (n.dur || 4.5);
        base = weaponHit(s) * procMul(s) * (n.pct || 0) / 100;
        near(s, p.x, p.y, n.radius || 3.0, null).forEach(function (q) { asSplash(function () { deal(s, q, "fire", base, name); }); });
        flash(s, p.x, p.y, d.flash, n.radius || 3.0); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      return;
    }
    if (kind === "kill") {
      if (M === "poison_kill") {
        if (!t || t === p || t.friendly || !poisoned(t)) return;
        base = weaponHit(s) * procMul(s) * (n.pct || 0) / 100;
        splashAround(s, t, n.radius || 2.5, "poison", base, name);
        rider(s, n, t, id, name); flash(s, t.x, t.y, d.flash, n.radius || 2.5); bump(id); if (w.key === "cap") logCapFire(w, "cap");
      }
      if (M === "cinder_undertow") {
        if (!t || t === p || t.friendly) return;
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        base = weaponHit(s) * procMul(s) * (n.pct || 0) / 100;
        splashAround(s, t, n.radius || 3.4, n.element || "fire", base, name);
        m[id + "emp"] = tm + (n.dur || 4);
        flash(s, t.x, t.y, d.flash, n.radius || 3.4); bump(id); if (w.key === "cap") logCapFire(w, "cap");
        return;
      }
      return;
    }
  }
  function onNewEvent(kind, ev) {
    var s = ev && ev.state; if (!s || !s.player || !on()) return;
    if (PROC[ev.kind] && !(kind === "kill" && ev.kind === "dot")) return;
    var prevRefundN = refundHit;
    if (kind === "hit") refundHit = { kind: "hit", action: attackAction(ev), key: "hit", frame: (s.time || 0) };
    else refundHit = null;
    try {
      wornAll(s.player).forEach(function (w) { if (NEW_MECH[w.n.mech]) newRun(w, kind, ev, s); });
    } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
    finally { refundHit = prevRefundN; }
  }
  /* spectrum: the skill hit after every {every}th skill hit deals +pct% */
  function spectrumBonus(s, a) {
    var p = s.player, m = mem(p), pct = 0;
    if (!isSkill(a)) return 0;
    wornAll(p).forEach(function (w) {
      if (w.n.mech !== "spectrum") return;
      var id = w.id + ":" + w.key;
      if (m[id + "ready"]) { pct += w.n.pct || 0; bump(id + ":bonus"); }
    });
    return pct;
  }
  /* hurt_answer: the next hit inside the window deals +pct% */
  function answerBonus(s) {
    var p = s.player, m = mem(p), tm = now(s), pct = 0;
    wornAll(p).forEach(function (w) {
      if (w.n.mech !== "hurt_answer") return;
      var id = w.id + ":" + w.key;
      if (m[id + "ans"] > tm) { pct += w.n.pct || 0; bump(id + ":bonus"); }
    });
    return pct;
  }
  /* r352 cinder_undertow: next hit within window after a kill deals +bonusPct% */
  function undertowBonus(s) {
    var p = s.player, m = mem(p), tm = now(s), pct = 0;
    wornAll(p).forEach(function (w) {
      if (w.n.mech !== "cinder_undertow") return;
      var id = w.id + ":" + w.key;
      if (m[id + "emp"] > tm) { pct += w.n.bonusPct || 0; bump(id + ":bonus"); }
    });
    return pct;
  }
  /* r353 outgoing damage bonuses: hearth_surge, brine_parry, thorn_leach, pyre_halo */
  function r353Bonus(s, t, a) {
    var p = s.player, m = mem(p), tm = now(s), pct = 0;
    wornAll(p).forEach(function (w) {
      var n = w.n, M = n.mech, id = w.id + ":" + w.key;
      if (M === "hearth_surge" && isSkill(a) && (m[id + "h"] || 0) > 0 && (m[id + "ht"] || 0) > tm) {
        pct += n.bonusPct || 0; bump(id + ":bonus");
      } else if (M === "brine_parry" && hasWard(p) && t && dist(p, t) <= (n.range || 2.8) + (t.radius || 0.3)) {
        pct += n.bonusPct || 0; bump(id + ":bonus");
      } else if (M === "thorn_leach" && t && poisoned(t) && (m[id + "tl"] || 0) > tm) {
        pct += n.bonusPct || 0; bump(id + ":bonus");
      } else if (M === "pyre_halo" && (m[id + "halo"] || 0) > tm) {
        pct += n.bonusPct || 0; bump(id + ":bonus");
      }
    });
    return pct;
  }
  /* dodge-triggered mechanics, polled from the tick (dodge start = rising edge of ABCombat.dodgeState().active) */
  function dodgeTickNew(s) {
    var p = s.player, m = mem(p), tm = now(s);
    if (p.moving) m.lastMoveT = tm;
    if (!m.dxDodge) return; m.dxDodge = 0; m.lastDodgeT = tm;
    wornAll(p).forEach(function (w) {
      var n = w.n, id = w.id + ":" + w.key, name = w.d.name || "Awaken";
      if (n.mech === "flask_dodge") {
        if (!(m.flaskUntil > tm)) return;
        m.flaskUntil = 0;
        var base = weaponHit(s) * procMul(s) * (n.pct || 0) / 100;
        /* The roll has already carried the hero away by the next tick, so the burst covers both where the dodge began and where it landed. */
        var seen = [], ox = m.dxDodgeX == null ? p.x : m.dxDodgeX, oy = m.dxDodgeY == null ? p.y : m.dxDodgeY;
        near(s, ox, oy, n.radius || 2.5, null).concat(near(s, p.x, p.y, n.radius || 2.5, null)).forEach(function (q) { if (seen.indexOf(q) < 0) seen.push(q); });
        seen.forEach(function (q) { asSplash(function () { deal(s, q, n.element || "phys", base, name); }); });
        if (n.move && n.buffSec) buff(s, "dx-b-" + id, name, n.buffSec, { frw: n.move });
        flash(s, p.x, p.y, w.d.flash, n.radius || 2.5); bump(id);
      } else if (n.mech === "dodge_reward") {
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        if (n.manaPct) mana(s, maxMana(s) * n.manaPct / 100);
        if (n.cdCut) shave(p, n.cdCut, n);
        if (n.move && n.buffSec) buff(s, "dx-b-" + id, name, n.buffSec, { frw: n.move });
        bump(id); if (w.key === "cap") logCapFire(w, "cap");
      } else if (n.mech === "spore_trail") {
        if (n.cooldown && cd(id, s, n.cooldown)) return;
        var sbase = weaponHit(s) * procMul(s) * (n.pct || 0) / 100;
        var sx = m.dxDodgeX == null ? p.x : m.dxDodgeX, sy = m.dxDodgeY == null ? p.y : m.dxDodgeY;
        near(s, sx, sy, n.radius || 2.8, null).forEach(function (q) { asSplash(function () { deal(s, q, "poison", sbase, name); }); });
        if (n.healPct) heal(s, maxLife(s) * n.healPct / 100);
      if (n.buffSec) buff(s, "dx-b-" + id, w.d.name, n.buffSec, { frw: n.move || 0, ias: n.ias || 0 });
        flash(s, sx, sy, w.d.flash, n.radius || 2.8); bump(id); if (w.key === "cap") logCapFire(w, "cap");
      }
    });
  }
  function onEvent(kind, ev) {
    var s = ev && ev.state; if (!s || !s.player || !on()) return;
    if (PROC[ev.kind] && !(kind === "kill" && ev.kind === "dot")) {
      /* r376: enemies killed by a reworked unique's own burst or execution are still kills for those items. */
      if (kind === "kill" && root.ABRework && ABRework.onEvent && (ev.kind === "effect" || ev.kind === "explode" || ev.kind === "thorns")) {
        try { ABRework.onEvent(kind, ev, s); } catch (errRw) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(errRw && errRw.stack || errRw); }
      }
      /* proc kills still count for tracking windows, but never trigger. TTPC-318: poison / DoT kills are normal kills. */
      return;
    }
    try {
      track(kind, ev, s);
      var p = s.player;
      var prevRefund = refundHit;
      if (kind === "hit") {
        var act = attackAction(ev);
        refundHit = { kind: "hit", action: act, key: "hit", frame: (s.time || 0) };
      } else refundHit = null;
      wornList(p).forEach(function (w) { run(w, kind, ev, s, "fx"); });
      wornCapstones(p).forEach(function (w) { var b0 = stats[w.id + ":cap"] || 0; run(w, kind, ev, s, "cap"); if ((stats[w.id + ":cap"] || 0) > b0) logCapFire(w, "cap"); });
      wornAwaken(p).forEach(function (w) { run(w, kind, ev, s, "s" + w.stage); });
      if (root.ABRework && ABRework.onEvent) ABRework.onEvent(kind, ev, s);
    } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
    finally { if (typeof prevRefund !== "undefined") refundHit = prevRefund; }
  }

  /* periodic mechanics + delayed echoes, driven by the awaken tick (every frame) */
  var lastTick = null;
  function tick() {
    var s = S(); if (!s || !s.player || !on()) return;
    install();
    var tm = now(s), p = s.player;
    try {
      for (var i = delayed.length - 1; i >= 0; i--) {
        var q = delayed[i]; if (q.at > tm) continue; delayed.splice(i, 1);
        if (q.t && !q.t.dead) { deal(s, q.t, q.el, q.amt, q.tag, q.fromHit ? "derived" : false); if (q.radius) (q.fromHit ? splashH : splashAround)(s, q.t, q.radius, q.el, q.amt, q.tag); if (q.n) { var prevDR = refundHit; if (q.n.cdrOnce) refundHit = { kind: "hit", action: q.cdrAction || null, key: q.id || "delay", frame: q.cdrFrame || 0 }; rider(s, q.n, q.t, q.id, q.tag); rider2(s, q.n, q.t, q.id, q.tag); refundHit = prevDR; } flash(s, q.t.x, q.t.y, "#ffd34d", q.radius); bump(q.id); }
      }
      if (s.mode && s.mode !== "play") return;
      if (s.world && s.world.kind === "town" && s.world.id !== "test_grounds") return;
      var all = wornList(p).map(function (w) { w.key = "fx"; return w; }).concat(wornCapstones(p).map(function (w) { w.key = "cap"; return w; })).concat(wornAwaken(p).map(function (w) { w.key = "s" + w.stage; return w; }));
      all.forEach(function (w) {
        var n = w.n; if (n.mech !== "periodic") return;
        var id = w.id + ":" + w.key, mm = mem(p);
        mm[id + "p"] = (mm[id + "p"] || 0);
        if (mm[id + "last"] == null) mm[id + "last"] = tm;
        mm[id + "p"] += Math.max(0, Math.min(0.5, tm - mm[id + "last"])); mm[id + "last"] = tm;
        if (mm[id + "p"] < (n.every || 6)) return;
        if (n.cond && !condOk(n.cond, s, p, null, null, null, Object.assign({}, n, { _id: id }), mm)) { mm[id + "p"] = 0; return; }
        var list = near(s, p.x, p.y, n.radius || 4, null);
        if (n.at === "servants") { var sv = servants(s), l2 = []; sv.forEach(function (f) { near(s, f.x, f.y, n.radius || 3, null).forEach(function (q) { if (l2.indexOf(q) < 0) l2.push(q); }); }); list = l2; }
        if (!list.length) return;
        mm[id + "p"] = 0;
        var base = weaponHit(s) * procMul(s) * (n.pct || 0) / 100;
        if (n.targets) { list.sort(function (a, b) { return dist(a, p) - dist(b, p); }); list = list.slice(0, n.targets); }
        if (n.pct) list.forEach(function (q) { asSplash(function () { deal(s, q, n.element || "fire", base, w.d.name); }); if (n.chill) chill(q, n.chill); });
        else if (n.chill) list.forEach(function (q) { chill(q, n.chill); });
        rider(s, { healPct: n.healPct, manaPct: n.manaPct, cdCut: n.cdCut, wardPct: n.wardPct, dur: n.dur, maxPct: n.maxPct }, null, id, w.d.name);
        flash(s, p.x, p.y, w.d.flash, n.radius || 4); bump(id); if (w.key === "cap") logCapFire(w, "cap");
      });
      dodgeTickNew(s); /* r346 */
      if (root.ABRework && ABRework.tick) ABRework.tick(s);
    } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
  }

  /* hit_buff: stacking outgoing bonus tracked as a buff on the hero */
  function stackBonus(s) {
    var p = s.player, m = mem(p), tm = now(s), pct = 0;
    wornList(p).concat(wornCapstones(p).map(function (w) { w.key = "cap"; return w; })).concat(wornAwaken(p).map(function (w) { w.key = "s" + w.stage; return w; })).forEach(function (w) {
      var n = w.n; if (n.mech !== "hit_buff") return;
      var id = w.id + ":" + (w.key || "fx");
      if (m[id + "t"] > tm) pct += (m[id] || 0) * (n.pct || 0);
    });
    return pct;
  }

  /* ---------- card text ---------- */
  /* r463 N-GlobalHealCut: card text shows the multiplied heal (combat applies the same multiplier in ABSustain.applyLife). */
  function healShown(n) {
    var m = (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1);
    if (!n || m === 1) return n;
    var o = Object.assign({}, n), r2 = function (v) { var x = Math.round(v * m * 100) / 100; return (v > 0 && x === 0) ? Math.round(v * m * 10000) / 10000 : x; }; /* r466 */
    ["healPct", "fixedHealPct", "heal", "leechPct", "healCapPct"].forEach(function (k) { if (typeof o[k] === "number") o[k] = r2(o[k]); });
    if (o.mech === "leech" && o.to !== "mana" && typeof o.pct === "number") o.pct = r2(o.pct);
    return o;
  }
  function fillText(text, n, s, item) {
    n = healShown(n);
    var o = Object.assign({}, n), T = root.ABTree;
    var ref = T && T.procRefHit && s && s.player ? T.procRefHit(s) : null;
    var refAvg = ref && ref.avg > 0 ? ref.avg : weaponHit(s) * (T && T.basicHitMul && s && s.player ? T.basicHitMul(s) : 1);
    var pm = procMul(s);
    if (n.pct != null) {
      var of = n.of || "hit";
      if (of === "hit" || of === "kill") o.damage = Math.round(refAvg * n.pct / 100);
      else if (of === "weapon") o.damage = Math.round(weaponHit(s) * pm * n.pct / 100);
      else if (of === "life") o.lifeAmt = Math.round(maxLife(s) * n.pct / 100);
      else if (of === "mana") o.manaAmt = Math.round(maxMana(s) * n.pct / 100);
    }
    if (n.healPct != null) o.healAmt = Math.round(maxLife(s) * n.healPct / 100);
    if (n.wardPct != null) o.wardAmt = Math.round(maxLife(s) * n.wardPct / 100);
    if (n.shieldPct != null) o.wardAmt = Math.round(maxLife(s) * n.shieldPct / 100);
    if (n.mech === "hit_ward" && o.wardAmt == null && n.pct != null) o.wardAmt = Math.round(maxLife(s) * n.pct / 100);
    if (n.manaPct != null) o.manaAmt = Math.round(maxMana(s) * n.manaPct / 100);
    if (n.maxPct != null) o.maxAmt = Math.round(maxLife(s) * n.maxPct / 100);
    if (n.splashPct != null && o.damage != null) o.splashAmt = Math.round(o.damage * n.splashPct / 100);
    /* r389: splash given as a % of the hit or of the burst, and burst % of weapon hit */
    if (n.trigger === "r410" && n.pct2 != null) o.splashAmt = Math.round(refAvg * n.pct2 / 100);
    if (n.splashOf === "bite" && n.splash != null && o.damage != null) o.splashAmt = Math.round(weaponHit(s) * pm * n.pct / 100 * n.splash / 100);
    if (n.splash != null && o.splashAmt == null) {
      var sbase = n.splashOf === "burst" && n.pct != null ? weaponHit(s) * pm * n.pct / 100 : refAvg;
      o.splashAmt = Math.round(sbase * n.splash / 100);
    }
    if (n.burstPct != null) o.burstAmt = Math.round(weaponHit(s) * pm * n.burstPct / 100);
    if (n.echoOf != null && n.pct != null) o.damage = Math.round(refAvg * n.echoOf / 100 * n.pct / 100);
    if (n.gall && n.maxPct != null) o.maxAmt = Math.round(refAvg * n.maxPct / 100);
    /* r408: fill display tokens from the same values the combat mechanics use. */
    if (o.manaAmt == null && n.pct != null) {
      if (n.mech === "leech" && n.to === "mana") {
        var manaSource = n.of === "weapon" ? weaponHit(s) * pm : n.of === "life" ? maxLife(s) : n.of === "mana" ? maxMana(s) : refAvg;
        o.manaAmt = Math.round(manaSource * n.pct / 100);
      } else if (n.mech === "hit_mana") o.manaAmt = Math.round(maxMana(s) * n.pct / 100);
    }
    if (n.mech === "first_negate" && o.window == null) o.window = 6;
    if (n.mech === "guard" && o.reducePct == null) o.reducePct = n.pct || 0;
    if (n.cond === "surrounded" && o.needFoes == null) o.needFoes = n.count || 3;
    o.element = elemName(n.element);
    if (root.ABRework && ABRework.fillTokens) ABRework.fillTokens(o, n, s, item);
    if (n.mech === "r448_aw_splash") o.splashLife = Math.round(maxLife(s) * n.splashPct / 100);
    /* r389: singular only for exactly 1; fractions and other counts take the plural. */
    if (n.mech === "r389") {
      text = String(text || "").replace(/\{(\w+)\}\s+(poison stacks?|Brine Catch(?:es)?|tiles?|hits?|foes?)/g, function (mm, k, noun) {
        if (typeof o[k] !== "number") return mm;
        var one = +o[k] === 1;
        if (/stack/.test(noun)) noun = one ? "poison stack" : "poison stacks";
        else if (/Brine/.test(noun)) noun = one ? "Brine Catch" : "Brine Catches";
        else if (/tile/.test(noun)) noun = one ? "tile" : "tiles";
        else if (/hit/.test(noun)) noun = one ? "hit" : "hits";
        else if (/foe/.test(noun)) noun = one ? "foe" : "foes";
        return "{" + k + "} " + noun;
      });
    }
    if (item && root.ABElemConv && ABElemConv.IDS && ABElemConv.IDS[item.uniqueId]) { ABElemConv.rollOn(item); text = ABElemConv.fillText(text, item, o); }
    return String(text || "").replace(/\{(\w+)\}(th|st|nd|rd)?/g, function (mm, k, suf) { if (o[k] == null) return ""; return suf && typeof o[k] === "number" ? ord(o[k]) : String(o[k]); });
  }
  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function effectLine(item) {
    var d = item && item.uniqueId ? effDef(item.uniqueId) : null; if (!d || item.identified === false) return "";
    var n = scaled(d, item);
    var lineText = esc(fillText(d.text, n, S(), item));
    if (root.ABElemConv && ABElemConv.IDS[item.uniqueId]) lineText = lineText.replace(/\n/g, "<br>");
    return '<div class="unique-sig dx-sig" data-dx="' + esc(item.uniqueId) + '"><span class="unique-sig-name">' + esc(d.name) + "</span> " + lineText + "</div>";
  }
  function capstoneLine(item) {
    var d = item && item.uniqueId ? capDef(item.uniqueId) : null; if (!d || item.identified === false || !isMythical(item)) return "";
    var n = scaled(d, item);
    return '<div class="unique-sig capstone dx-cap" data-dx-cap="' + esc(item.uniqueId) + '"><span class="unique-sig-name">' + esc(d.name) + "</span> " + esc(fillText(d.text, n, S(), item)) + "</div>";
  }
  function lockedCapstoneLine(item) {
    var d = item && item.uniqueId ? capDef(item.uniqueId) : null; if (!d || item.identified === false || isMythical(item)) return "";
    var c = ((D().affixPools || {}).uniqueCard) || {}; if (c.enabled === false) return "";
    var at = Object.assign({}, item, { tier: "mythical" });
    if (!item.ashen && !isAshenId(item.uniqueId) && c.previewForged !== false) at.forgeRank = item.forgeRank || { from: item.tier || "fabled" };
    var n = scaled(d, at);
    return '<div class="unique-sig capstone is-locked dx-cap-locked" data-capstone-locked="1" data-dx-cap="' + esc(item.uniqueId) + '"><span class="unique-sig-lock">' + esc(c.lockedHead || "Capstone \u00b7 locked until Mythical") +
      '</span> <b class="unique-sig-lockname">' + esc(d.name) + "</b> " + esc(fillText(d.text, n, S(), at)) +
      (c.lockedHint ? '<span class="unique-sig-lockhint" data-capstone-hint="1">' + esc(c.lockedHint) + "</span>" : "") + "</div>";
  }
  /* awaken lines for the card: reached stages in full colour, later ones dimmed as a preview */
  function awakenLines(item) {
    var a = item && item.uniqueId ? awDef(item.uniqueId) : null; if (!a || !root.ABAwaken || !ABAwaken.on || !ABAwaken.on()) return "";
    if (ABAwaken.eligible && !ABAwaken.eligible(item) && !(ABAwaken.maxStage && ABAwaken.maxStage(item))) {
      if (!(item.awaken && item.awaken.stage)) { /* still show preview if the item could awaken by rank */ }
    }
    var st = stageOf(item), mx = ABAwaken.rarityMax ? ABAwaken.rarityMax(item) : 5;
    if (ABAwaken.maxStage) mx = Math.max(mx || 0, ABAwaken.maxStage(item) || 0);
    var names = (((D().power || {}).awaken || {}).stageNames) || [], out = "";
    [["s1", 1], ["s2", 2], ["s3", 3], ["s5", 5]].forEach(function (pr) {
      var k = pr[0], need = pr[1], d = a[k]; if (!d || (mx && mx < need)) return;
      var reached = st >= need;
      out += '<div class="dx-aw' + (reached ? " on" : "") + '" data-dx-aw="' + need + '"><span class="dx-aw-h">Awaken ' + need + (names[need] ? " \u00b7 " + esc(names[need]) : "") + (reached ? "" : " (locked)") + ":</span> " +
        esc((d.name ? d.name + " \u2014 " : "") + fillText(d.text, scaled(d, item, d.mech && d.mech !== "mods" ? 1 : 0), S(), item)) + "</div>";
    });
    return out ? '<div class="dx-aw-box">' + out + "</div>" : "";
  }
  function css() {
    if (!root.document || document.getElementById("ab-dx-style")) return;
    var st = document.createElement("style"); st.id = "ab-dx-style";
    st.textContent = ".dx-aw-box{margin:3px 0 2px;line-height:1.3}.dx-aw{font-size:.92em;color:#9d917c;margin:1px 0;overflow-wrap:anywhere}.dx-aw.on{color:#ffcf7a;font-weight:600}.dx-aw-h{font-weight:700;font-size:1em}/* TTPC-318: Awaken stage headers stay the same size as the lines around them */.dx-sig{overflow-wrap:anywhere}";
    document.head.appendChild(st);
  }

  /* Is this resolved effect the unique's own signature (not a runeword signature)? */
  function replaces(item) { return !!(item && item.uniqueId && effDef(item.uniqueId) && item.identified !== false); }
  function replacesCap(item) { return !!(item && item.uniqueId && capDef(item.uniqueId) && item.identified !== false); }

  function wrapEffects() {
    var E = root.ABEffects; if (!E || wrappedFx) return !!E;
    ensureTypes();
    var r0 = E.resolved;
    E.resolved = function (item) {
      var r = r0.apply(this, arguments);
      if (replaces(item) && !(r && r.runewordSig)) {
        ensureTypes();
        var d = effDef(item.uniqueId), typ = E.typeDef("dx_" + item.uniqueId) || { id: "dx_" + item.uniqueId, name: d.name, text: d.text };
        return { type: typ, nums: scaled(d, item), spec: { type: typ.id, name: d.name }, capstone: false, distinct: true };
      }
      return r;
    };
    var rc0 = E.resolvedCapstone;
    E.resolvedCapstone = function (item) {
      if (replacesCap(item) && isMythical(item)) {
        ensureTypes();
        var d = capDef(item.uniqueId), typ = E.typeDef("dxcap_" + item.uniqueId) || { id: "dxcap_" + item.uniqueId, name: d.name, text: d.text };
        return { type: typ, nums: scaled(d, item), spec: { type: typ.id, name: d.name }, capstone: true, distinct: true };
      }
      return rc0 ? rc0.apply(this, arguments) : null;
    };
    var lc0 = E.lockedCapstone;
    E.lockedCapstone = function (item) {
      if (replacesCap(item) && !isMythical(item)) {
        var uc = ((D().affixPools || {}).uniqueCard) || {};
        if (uc.enabled === false) return null;
        ensureTypes();
        var d = capDef(item.uniqueId), typ = E.typeDef("dxcap_" + item.uniqueId) || { id: "dxcap_" + item.uniqueId, name: d.name, text: d.text };
        var at = Object.assign({}, item, { tier: "mythical" });
        if (!item.ashen && !isAshenId(item.uniqueId) && uc.previewForged !== false) at.forgeRank = item.forgeRank || { from: item.tier || "fabled" };
        return { type: typ, nums: scaled(d, at), spec: { type: typ.id, name: d.name }, capstone: true, locked: true, distinct: true };
      }
      return lc0 ? lc0.apply(this, arguments) : null;
    };
    var t0 = E.tooltipHtml;
    E.tooltipHtml = function (item) {
      var html = t0 ? t0.apply(this, arguments) || "" : "";
      try {
        css();
        if (replaces(item) || replacesCap(item)) {
          var holder = document.createElement("div"); holder.innerHTML = html;
          if (replaces(item)) {
            var sig = holder.querySelector(".unique-sig:not(.capstone)");
            if (sig) sig.outerHTML = effectLine(item); else holder.insertAdjacentHTML("afterbegin", effectLine(item));
          }
          if (replacesCap(item)) {
            if (isMythical(item)) {
              var capEl = holder.querySelector(".unique-sig.capstone:not(.is-locked)");
              if (capEl) capEl.outerHTML = capstoneLine(item); else holder.insertAdjacentHTML("beforeend", capstoneLine(item));
            } else {
              var lockEl = holder.querySelector(".unique-sig.capstone.is-locked");
              if (lockEl) lockEl.outerHTML = lockedCapstoneLine(item);
            }
          }
          html = holder.innerHTML;
        }
        html += awakenLines(item);
      } catch (err) { stats.err = (stats.err || 0) + 1; }
      return html;
    };
    wrappedFx = true; return true;
  }

  /* ---------- awaken integration ---------- */
  function isDistinctAw(item) { return !!(item && item.uniqueId && awDef(item.uniqueId)); }
  function stageMods(item, n) {
    var a = awDef(item.uniqueId), k = n === 1 ? "s1" : n === 2 ? "s2" : n === 3 ? "s3" : null;
    return a && k && a[k] && a[k].mods ? a[k].mods : null;
  }
  function stageText(item, n) {
    var a = awDef(item.uniqueId), k = n === 1 ? "s1" : n === 2 ? "s2" : n === 3 ? "s3" : n === 5 ? "s5" : null;
    if (!a || !k || !a[k]) return null;
    var d = a[k]; return (d.name ? d.name + " \u2014 " : "") + fillText(d.text, scaled(d, item, d.mech && d.mech !== "mods" ? 1 : 0), S(), item);
  }
  function wrapAwaken() {
    var W = root.ABAwaken; if (!W || wrappedAw) return !!W;
    var be = W.bagExtra;
    W.bagExtra = function (e, t, Z, V) {
      if (!isDistinctAw(e) || !e.awaken) return be.apply(this, arguments);
      var s = W.active(e), a = e.awaken;
      if (s >= 1) { var m1 = stageMods(e, 1); if (m1) V(t, Z(m1)); }
      if (s >= 2) { var m2 = stageMods(e, 2); if (m2) V(t, Z(m2)); }
      if (s >= 3) { var m3 = stageMods(e, 3); if (m3) V(t, Z(m3)); }
      var heldBack = (a.stage || 0) - W.held(e);
      if (heldBack > 0) { var lb = ((((D().power || {}).awaken || {}).suppress || {}).leashBonusPerStageSuppressed) || {}, lm = {}; for (var q in lb) lm[q] = lb[q] * heldBack; V(t, Z(lm)); }
    };
    var rs = W.rewardStat;
    W.rewardStat = function (item, n) {
      if (isDistinctAw(item)) { var tx = stageText(item, n); if (tx != null) return tx; }
      return rs.apply(this, arguments);
    };
    var rr = W.rewardRows;
    W.rewardRows = function (item, upTo) {
      var rows = rr.apply(this, arguments);
      if (!isDistinctAw(item)) return rows;
      return rows.map(function (r) {
        var tx = stageText(item, r.n); if (tx == null) return r;
        var line = tx;
        return { n: r.n, name: r.name, line: line, stat: "" };
      });
    };
    var cf = W.cardFold;
    W.cardFold = function (e) {
      if (!isDistinctAw(e)) return cf.apply(this, arguments);
      if (!e.awaken || !root.ABPower) return null;
      var s = W.active(e), heldBack = (e.awaken.stage || 0) - W.held(e);
      if (s < 1 && !(heldBack > 0)) return null;
      var extra = [], add = function (m) { if (m) extra.push({ name: "", mods: ABPower.scaleMods(e, m), pre: true }); };
      if (s >= 1) add(stageMods(e, 1));
      if (s >= 2) add(stageMods(e, 2));
      if (s >= 3) add(stageMods(e, 3));
      var notes = [];
      if (heldBack > 0) { var lb = ((((D().power || {}).awaken || {}).suppress || {}).leashBonusPerStageSuppressed) || {}, lm = {}; for (var q in lb) lm[q] = lb[q] * heldBack; if (Object.keys(lm).length) { extra.push({ name: "", mods: lm, pre: true }); notes.push("held back " + heldBack); } }
      var a5 = awDef(e.uniqueId).s5;
      /* r346: Stage 5 is already printed once in the item's own Awaken list (.dx-aw), so the fold line stays blank instead of repeating it above the unique effect (r342 soul-steal already blanks it for distinct items). */
      var mim = "";
      return { mimic: mim, affixes: (e.affixes || []).map(function (x) { return x; }), fixed: e.fixedMods ? { name: "", mods: e.fixedMods, _u: e } : null, extra: extra, note: notes.length ? "Awake bonus included: " + notes.join(", ") : "" };
    };
    /* TTPC-308: the generic Stage 3 "signature 50% stronger" ladder step is replaced by the item's own Stage 3 */
    var P = root.ABPower;
    if (P && typeof P.effectMul === "function" && !P.__dx) {
      var em = P.effectMul;
      P.effectMul = function (item) {
        var m = em.apply(this, arguments);
        try {
          var ec = (((D().power || {}).effect) || {});
          if (item && isDistinctAw(item) && ec.sigBonusFromStage != null && stageOf(item) >= ec.sigBonusFromStage && ec.sigBonus > 0) m /= ec.sigBonus;
        } catch (err) { stats.err = (stats.err || 0) + 1; }
        return m;
      };
      P.__dx = true;
    }
    W.distinctStage5 = function (it) { return isDistinctAw(it) && !!awDef(it.uniqueId).s5; };
    wrappedAw = true; return true;
  }

  var dodgeWrapped = false;
  function wrapDodge() {
    var C = root.ABCombat; if (!C || dodgeWrapped || typeof C.dodge !== "function") return !!dodgeWrapped;
    var orig = C.dodge;
    C.dodge = function () {
      var s0 = S(), x0 = s0 && s0.player ? s0.player.x : null, y0 = s0 && s0.player ? s0.player.y : null;
      var r = orig.apply(this, arguments);
      try { if (r) { var s = S(); if (s && s.player) { var mm = mem(s.player); mm.dxDodge = 1; if (on() && root.ABRework && ABRework.onDodge) ABRework.onDodge(s); mm.dxDodgeX = x0 == null ? s.player.x : x0; mm.dxDodgeY = y0 == null ? s.player.y : y0; } } } catch (err) { stats.err = (stats.err || 0) + 1; }
      return r;
    };
    dodgeWrapped = true; return true;
  }
  function install() { wrapEffects(); wrapAwaken(); wrapPre(); bind(); wrapFlasks(); wrapDodge(); }
  function bind() {
    if (bound || !root.ABBus) return; bound = true;
    ABBus.on("combat:hit", function (ev) { onEvent("hit", ev); onNewEvent("hit", ev); });
    ABBus.on("combat:struck", function (ev) {
      var s = ev && ev.state;
      if (on() && s && s.player && ev.kind === "dot" && ev.source === "player" && root.ABRework && ABRework.onDot) {
        try { ABRework.onDot(ev, s); } catch (err) { stats.err = (stats.err || 0) + 1; stats.lastErr = String(err && err.stack || err); }
      }
    });
    ABBus.on("combat:killed", function (ev) { onEvent("kill", ev); onNewEvent("kill", ev); });
    ABBus.on("combat:playerHurt", function (ev) { try { onHurtReduce(ev); } catch (err) { stats.err = (stats.err || 0) + 1; } onEvent("hurt", ev); onNewEvent("hurt", ev); });
    ABBus.on("combat:block", function (ev) { try { var s = (ev && ev.state) || S(); if (s && s.player) mem(s.player).blockUntil = now(s) + 4; } catch (err) { stats.err = (stats.err || 0) + 1; } });
  }
  var flaskWrapped = false;
  function wrapFlasks() {
    var F = root.ABFlasks; if (!F || flaskWrapped) return !!F;
    ["use", "applyDrink"].forEach(function (fn) {
      var orig = F[fn]; if (typeof orig !== "function") return;
      F[fn] = function (player) {
        var r = orig.apply(this, arguments);
        try { if (r && r.ok) { var s = S(), pl = (player && player.buffs !== undefined) ? player : (s && s.player); if (pl) mem(pl).flaskUntil = now(s) + 5; } } catch (err) { stats.err = (stats.err || 0) + 1; }
        return r;
      };
    });
    flaskWrapped = true; return true;
  }
  install();
  if (root.document) {
    document.addEventListener("DOMContentLoaded", install);
    var tries = 0, iv = setInterval(function () { install(); if ((wrappedFx && wrappedAw && wrappedPre) || ++tries > 40) clearInterval(iv); }, 250);
    var raf = function () { if (root.ABDistinct && typeof root.ABDistinct.tick === "function") root.ABDistinct.tick(); else tick(); wrapFlasks(); setTimeout(raf, 100); }; setTimeout(raf, 100);
  }

  function blockLine(item, n) {
    if (!isDistinctAw(item)) return null;
    var tx = stageText(item, n); if (tx == null) return null;
    return "Awaken " + n + ": " + tx;
  }
  function replacesStage5(it) { return isDistinctAw(it) && !!awDef(it.uniqueId).s5; }
  root.ABDistinct = { twinWord: twinWord, blockLine: blockLine, replacesStage5: replacesStage5,
    install: install, stats: stats, effects: function () { return CFG().effects || {}; }, awakens: function () { return CFG().awaken || {}; },
    capstones: function () { return CFG().capstones || {}; }, capDef: capDef, wornCapstones: wornCapstones, capstoneLine: capstoneLine, lockedCapstoneLine: lockedCapstoneLine,
    effDef: effDef, awDef: awDef, scaled: scaled, effectLine: effectLine, awakenLines: awakenLines, wornList: wornList, wornAwaken: wornAwaken,
    stageText: stageText, tick: tick, fillText: fillText,
    _h: { hitBase: hitBase, deal: deal, heal: heal, mana: mana, ward: ward, buff: buff, chill: chill, shave: shave, flash: flash, maxLife: maxLife, maxMana: maxMana, weaponHit: weaponHit, procMul: procMul, near: near, mem: mem, now: now, bump: bump, logCapFire: logCapFire }
  };
})(typeof window !== "undefined" ? window : globalThis);
