/* r429 phase 1: skill tree element swaps (Scott t2433u-t2436u). Design: docs/r429-notes/DESIGN.md.
   A tree can be set to another element at the Forge "Tree Element" tab by spending one rare per-element material
   (Kiln / Rime / Storm / Gall / Whetstone Ember). The tree literally becomes that element (not damage conversion):
   its own skill damage of its native element is dealt as the new element, so the new element's % and resistance apply.
   State: player.tree.elem = { treeId: element }. Missing = every tree keeps its native element. SAVE_VERSION stays 9. */
(function (root) {
  "use strict";
  var ELS = ["phys", "fire", "cold", "light", "poison"];
  var NATIVE = { brand: "fire", ember: "fire", warden: "fire", call: "cold", tide: "cold", bond: "cold",
    bell: "light", hymn: "light", keep: "light", edge: "phys", tempo: "phys", vein: "phys", snare: "poison", venom: "poison", hide: "poison" };
  var DEFAULTS = {
    enabled: true,
    materials: {
      fire: { id: "kiln_ember", name: "Kiln Ember" },
      cold: { id: "rime_ember", name: "Rime Ember" },
      light: { id: "storm_ember", name: "Storm Ember" },
      poison: { id: "gall_ember", name: "Gall Ember" },
      phys: { id: "whet_ember", name: "Whetstone Ember" }
    },
    labels: { phys: "Physical", fire: "Fire", cold: "Cold", light: "Lightning", poison: "Poison" },
    drops: { minMlvl: 12, chance: { normal: 0.0015, champion: 0.005, elite: 0.01, boss: 0.04 }, diffMul: { normal: 1, kindled: 1.5, whiteash: 2 }, riftMul: 2 }
  };
  var stats = { swaps: 0, drops: 0, remaps: 0, err: 0, lastErr: null };
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { var c = D().treeElements || {}; var o = {}; for (var k in DEFAULTS) o[k] = c[k] != null ? c[k] : DEFAULTS[k]; return o; }
  function on() { return cfg().enabled !== false; }
  function S() { return root.ASHBOUND && root.ASHBOUND.state; }
  function T() { return root.ABTree; }
  function label(el) { return (cfg().labels || {})[el] || el; }
  function mat(el) { return (cfg().materials || {})[el] || null; }
  function treeBase(t) { return t ? (t.crownOf || t.id) : null; }
  function nativeOf(treeId) {
    if (!treeId) return null;
    if (NATIVE[treeId]) return NATIVE[treeId];
    var t = T() && T().treeDef ? T().treeDef(treeId) : null;
    if (t && t.crownOf && NATIVE[t.crownOf]) return NATIVE[t.crownOf];
    if (t && t.kitClass) { /* book trees: native = element most of its skills deal */ }
    return null;
  }
  function elemMap(p) { return p && p.tree && p.tree.elem && typeof p.tree.elem === "object" ? p.tree.elem : null; }
  function currentOf(p, treeId) {
    var nat = nativeOf(treeId), m = elemMap(p), v = m && m[treeId];
    return v && ELS.indexOf(v) >= 0 && v !== nat ? v : nat;
  }
  function swapOfTree(p, t) {
    if (!on() || !p || !t) return null;
    var id = t.id, nat = nativeOf(id) || nativeOf(treeBase(t)), m = elemMap(p);
    if (!nat || !m) return null;
    var v = m[id] || (t.crownOf && m[t.crownOf]);
    if (!v || ELS.indexOf(v) < 0 || v === nat) return null;
    return { from: nat, to: v, tree: id };
  }
  function treeForSkill(p, sid) {
    if (!sid || !T() || !T().treeOfSkill) return null;
    try { return T().treeOfSkill(p, sid); } catch (e) { return null; }
  }
  /* the swap that applies to a damage packet, or null */
  function swapForPacket(e, a) {
    var p = e && e.player; if (!on() || !p || !p.tree || !elemMap(p) || !a) return null;
    if (a.source !== "player") return null;
    if (a.kind === "effect" || a.kind === "thorns" || a.kind === "dot" || a.kind === "lava") { if (!(a.kind === "dot" && a._rwOwn)) return null; }
    var sid = a.skill || (T() && T().curSkill) || null;
    if (a._r429cast) return a._r429swap || null;
    if (a.minion) return minionSwap(p, a, e);
    if (!sid) return null;
    return swapOfTree(p, treeForSkill(p, sid));
  }
  var MINION_TREE = { glassling: "call", salt_wisp: "call", lantern_keeper: "bond", pyre_zombie: "call" };
  function minionTree(e, a) {
    var fr = e && e.world && e.world.friends, id = null;
    if (fr && a.minion && a.minion !== true) for (var i = 0; i < fr.length; i++) if (fr[i] && fr[i].uid === a.minion) { id = fr[i].minionId; break; }
    if (!id && typeof a.minion === "string" && MINION_TREE[a.minion]) id = a.minion;
    if (!id) return null;
    if (MINION_TREE[id]) return MINION_TREE[id];
    if (/glass|wisp|pyre/.test(id)) return "call";
    if (/lantern/.test(id)) return "bond";
    return null;
  }
  function minionSwap(p, a, e) {
    var tid = minionTree(e, a);
    if (tid) { var t = T().treeDef(tid); return t ? swapOfTree(p, t) : null; }
    var slots = (p.tree && p.tree.slots) || [], m = elemMap(p); if (!m) return null;
    var best = null;
    for (var i = 0; i < slots.length; i++) {
      var sw = swapOfTree(p, T().treeDef(slots[i])); if (!sw) continue;
      var key = sw.from === "light" ? "light" : sw.from;
      if ((a[key] || 0) > 0 || (sw.from === "phys" && (a.phys || 0) > 0)) { best = sw; break; }
    }
    return best;
  }

  function avgFlat(sh, el) {
    if (!sh || el === "phys") return 0;
    var lo = +sh[el + "Min"] || 0, hi = +sh[el + "Max"] || 0;
    var tree = el === "fire" ? (sh.treeFireFlat || 0) : el === "cold" ? (sh.treeColdFlat || 0) : el === "light" ? (sh.treeLightFlat || 0) : (sh.treePoisonFlat || 0);
    return Math.max(0, (lo + hi) / 2 - tree);
  }
  function elemMulOf(sh, el) {
    if (!sh) return 1;
    if (el === "fire") return 1 + Math.max(0, sh.fireMult || 0);
    return 1;
  }
  /* Minion hits already include a share of the minion element's gear flat. Swap that share to the new element's gear. */
  function minionGear(e, a, sw) {
    var sh = e.sheet || {}, share = 0.10;
    try { var tn = root.AB_TUNE || (D().tune) || {}; if (tn.minionElemFlatShare != null) share = tn.minionElemFlatShare; } catch (x) {}
    var from = sw.from, to = sw.to;
    if (!(a[from] > 0)) return;
    var oldShare = avgFlat(sh, from) * share * elemMulOf(sh, from);
    var newShare = avgFlat(sh, to) * share * elemMulOf(sh, to);
    a[from] = Math.max(0, (+a[from] || 0) - oldShare) + newShare;
  }
  function skillRank(e, sid) {
    var sh = e && e.sheet, p = e && e.player;
    var r = sh && sh.ranks && sh.ranks[sid];
    if (!(r > 0) && p && p.skills) r = p.skills[sid];
    return Math.max(1, r || 1);
  }
  function fireRange(pr, rank) {
    if (!pr) return [0, 0];
    var a = pr[0] || 0, b = pr[1] || 0, s = pr[2] || 0, r = pr[3] || 0, i = Math.max(0, rank - 1);
    return [Math.max(0, a + i * s), Math.max(0, b + i * r)];
  }
  /* Fire weapon skills fold gear fire into the fire number. Keep the gear share as fire; move only the skill share. */
  function weaponGearSplit(e, a, sw) {
    if (sw.from !== "fire" || a.minion || !(a.fire > 0)) return false;
    var sid = a.skill || (T() && T().curSkill) || null;
    var def = sid && T() && T().tools && T().tools.skillDef ? T().tools.skillDef(sid) : null;
    if (!def || !def.usesWeapon) return false;
    var sh = e.sheet || {}, fm = fireMul(e);
    var gear = avgFlat(sh, "fire");
    var pr = (def.params || {}).fire;
    var rk = skillRank(e, sid), fr = fireRange(pr, rk);
    var skillAvg = (fr[0] + fr[1]) / 2 + (sh.treeFireFlat || 0);
    var gearPart = gear * fm;
    var skillPart = Math.max(0, (+a.fire || 0) - gearPart);
    if (gear > 0 && skillAvg <= 0) { skillPart = 0; gearPart = +a.fire || 0; }
    if (gearPart > (+a.fire || 0)) { gearPart = +a.fire || 0; skillPart = 0; }
    a.fire = gearPart;
    if (skillPart > 0) {
      var raw = skillPart / fm;
      var out = sw.to === "fire" ? raw * fm : raw;
      a[sw.to] = (+a[sw.to] || 0) + out;
    }
    if (a._native && typeof a._native === "object") { a._native = Object.assign({}, a._native); a._native[sw.to] = 1; }
    return true;
  }

  function fireMul(e) { var sh = e && e.sheet; return 1 + Math.max(0, (sh && sh.fireMult) || 0); }
  /* move the native-element part to the new element. stage "pre": cold/light/poison % not yet applied, fire % already in.
     stage "est": every element % already applied (tooltip estimator). */
  function movePart(e, obj, sw, stage) {
    var track = stage === "pre" && sw.from === "poison" && sw.to !== "poison" && (+obj.poison || 0) > 0;
    var previous = track ? (+obj[sw.to] || 0) : 0;
    var moved = movePart0(e, obj, sw, stage);
    if (track && moved) {
      var total = +obj[sw.to] || 0;
      obj._r442PoisonShare = total > 0 ? Math.max(0, total - previous) / total : 0;
    }
    return moved;
  }
  function movePart0(e, obj, sw, stage) {
    var from = sw.from, to = sw.to, v = +obj[from] || 0;
    if (!(v > 0)) return false;
    var raw = from === "fire" ? v / fireMul(e) : v;
    var out;
    if (stage === "est") {
      var sh = e.sheet || {}, tm = to === "fire" ? (sh.fireMult || 0) : to === "cold" ? (sh.coldMult || 0) : to === "light" ? (sh.lightMult || 0) : to === "poison" ? (sh.poisonMult || 0) : 0;
      out = raw * (1 + Math.max(0, tm));
    } else out = to === "fire" ? raw * fireMul(e) : raw;
    obj[from] = 0;
    obj[to] = (+obj[to] || 0) + out;
    return true;
  }
  function remapPacket(e, target, a) {
    var sw0 = null;
    try { sw0 = target && target !== e.player && !target.friendly && a && !a._r429 ? swapForPacket(e, a) : null; } catch (x) {}
    remapPacket0(e, target, a);
    if (sw0 && sw0.from === "poison" && a._r429cast && !(a._r442PoisonShare > 0) && !a._r442DidPoison && (a[sw0.to] || 0) > 0) {
      var d = T().tools.skillDef(a.skill || sw0.skill || T().curSkill);
      if (d && d.params && d.params.poison) a._r442PoisonShare = 1;
    }
  }
  function remapPacket0(e, target, a) {
    try {
      if (!target || target === e.player || target.friendly) return;
      var sw = swapForPacket(e, a); if (!sw) return;
      if (a._r429) return;
      if (a._r429cast) {
        /* The spell was built with the new element. Any remaining old-element part still goes through the swap. */
        if (!a.minion && sw.from !== "phys") {
          movePart(e, a, sw, "pre");
          if (a._native && typeof a._native === "object" && a._native[sw.from]) {
            var nn = Object.assign({}, a._native); delete nn[sw.from]; nn[sw.to] = 1; a._native = nn;
          }
          a._r429 = sw.to;
        }
        return;
      }
      if (a.minion) minionGear(e, a, sw);
      if (weaponGearSplit(e, a, sw)) { a._r429 = sw.to; stats.remaps++; return; }
      if (movePart(e, a, sw, "pre")) {
        a._r429 = sw.to;
        if (a._native && typeof a._native === "object") { var n = {}; for (var k in a._native) n[k === sw.from ? sw.to : k] = 1; a._native = n; }
        stats.remaps++;
      } else if (!a.minion && !a._derived && a.skill && sw.from !== "poison" && (+a[sw.to] || 0) > 0) {
        var delayedDef = T().tools.skillDef(a.skill);
        /* Delayed spell hits reuse a packet that was already built with the new element. */
        if (delayedDef && !delayedDef.usesWeapon && sw.from !== "phys") a._r429 = sw.to;
      }
    } catch (err) { stats.err++; stats.lastErr = String(err && err.message || err); }
  }
  function hookPre() {
    var t = T(); if (!t || typeof t.preDamage !== "function" || t.__r429) return false;
    var orig = t.preDamage;
    t.preDamage = function (e, target, a) { remapPacket(e, target, a); var r = orig.apply(this, arguments); try { rimePhysHit(e, target, a); furnaceFollow(e, target, a); } catch (err) { stats.err++; } return r; };
    t.__r429 = true; return true;
  }

  /* Cast-time remap: a swapped tree's spell is cast with its element params moved to the new element, so the
     new element's gear flat is the native share (cold gear becomes the preferred gear). Weapon skills keep the
     packet remap, because the weapon path only reads params.fire. */
  var castStack = [];
  function spellSwapFor(p, def) {
    if (!on() || !p || !def || def.usesWeapon || !elemMap(p)) return null;
    return swapOfTree(p, treeForSkill(p, def.id));
  }
  function remapDef(def, sw) {
    var pr = Object.assign({}, def.params || {}), from = sw.from, to = sw.to;
    if (from === "phys") {
      if (to === "poison") { pr.poison = pr.phys || [1, 0]; delete pr.phys; }
      else pr[to] = pr[to] || pr.phys || [1, 0];
      return Object.assign({}, def, { params: pr, _r429: sw });
    }
    var v = pr[from];
    if (v == null && !(pr.phys)) return null;
    if (v != null) delete pr[from];
    if (v != null) pr[to] = pr[to] || v;
    if (from === "poison" && pr.poisonMul && to !== "poison") { /* trap detonation multiplier stays, it scales the stored hit */ }
    return Object.assign({}, def, { params: pr, _r429: sw });
  }
  function hookWrap() {
    var t = T(); if (!t || typeof t.wrapCast !== "function" || t.__r429w) return false;
    var orig = t.wrapCast;
    t.wrapCast = function (e, def, rank, raw) {
      var sw = null, d2 = def;
      try { sw = spellSwapFor(e && e.player, def); if (sw) { var r = remapDef(def, sw); if (r) d2 = r; else sw = null; } } catch (err) { stats.err++; sw = null; d2 = def; }
      if (!sw) return orig.call(this, e, def, rank, raw);
      sw = Object.assign({}, sw, { skill: def.id });
      castStack.push(sw);
      try { return orig.call(this, e, d2, rank, raw); } finally { castStack.pop(); }
    };
    t.__r429w = true; return true;
  }
  function hookApply() {
    var t = T(); if (!t || !t.tools || t.__r429a) return false;
    var H = t.tools.hooks && t.tools.hooks(); if (!H || typeof H.apply !== "function") return false;
    var orig = H.apply;
    H.apply = function (e, target, a) {
      if (castStack.length && a && !a._r429cast) {
        var csw = castStack[castStack.length - 1];
        a._r429cast = csw.to;
        if (!a.minion && !a._derived && (!a.skill || !csw.skill || a.skill === csw.skill)) a._r429swap = csw;
      }
      return orig.apply(this, arguments);
    };
    t.__r429a = true; return true;
  }

  /* Swapped spells ignore flat gear of the tree's old element. Tree-passive flat damage stays. */
  var estStack = [];
  function oldGearElement(d) {
    if (!on()) return null;
    var st = S(), p = st && st.player; if (!p || !elemMap(p)) return null;
    var sw = null;
    if (d && d._r429) sw = d._r429;
    else if (d && d.id) sw = spellSwapFor(p, d);
    else if (d && !d.id) return null;
    else if (estStack.length) sw = estStack[estStack.length - 1];
    else {
      var cur = T() && T().curSkill;
      var top = castStack.length ? castStack[castStack.length - 1] : null;
      if (cur) {
        if (top && top.skill === cur) sw = top;
        else {
          var def = T().tools && T().tools.skillDef ? T().tools.skillDef(cur) : null;
          sw = def ? spellSwapFor(p, def) : null;
        }
      } else sw = top;
    }
    return sw && sw.from !== "phys" ? sw.from : null;
  }

  function hookEst() {
    var E = root.ABHitEst; if (!E || typeof E.parts !== "function" || E.__r429) return false;
    var orig = E.parts;
    E.parts = function (e, d, rank) {
      var parts;
      var esw = null;
      try { var st0 = e && e.player; if (d && st0) esw = spellSwapFor(st0, d); } catch (err0) {}
      estStack.push(esw);
      try { parts = orig.apply(this, arguments); } finally { estStack.pop(); }
      try {
        var p = e && e.player; if (!on() || !p || !d || !parts || !elemMap(p)) return parts;
        var sw = swapOfTree(p, treeForSkill(p, d.id)); if (!sw) return parts;
        var o = {}, ks = ["total", "phys", "fire", "cold", "poison", "light"];
        for (var i = 0; i < ks.length; i++) o[ks[i]] = Array.isArray(parts[ks[i]]) ? parts[ks[i]].slice() : [0, 0];
        for (var k in parts) if (!(k in o)) o[k] = parts[k];
        var lo = {}, hi = {};
        ELS.forEach(function (x) { lo[x] = o[x][0]; hi[x] = o[x][1]; });
        var m1 = movePart(e, lo, sw, "est"), m2 = movePart(e, hi, sw, "est");
        if (m1 || m2) {
          ELS.forEach(function (x) { o[x] = [lo[x], hi[x]]; });
          o.total = [0, 0]; ELS.forEach(function (x) { o.total[0] += o[x][0]; o.total[1] += o[x][1]; });
          o._r429 = { from: sw.from, to: sw.to };
          if (sw.to === "phys" && sw.from !== "poison" && e.sheet && !d.usesWeapon && positive(o.phys)) {
            var B = T(), pv = B.curMul, ps = B.curSkill;
            try {
              if (B.active && B.active(p) && B.skillMul) B.curMul = (B.skillMul(p, d.id).mul || 1) * (typeof ABGen!="undefined" && ABGen.castMulAt ? ABGen.castMulAt(e, d) : 1);
              B.curSkill = d.id;
              var pf = e.sheet.r442PhysFlat > 0 && root.abR442PhysFlat ? root.abR442PhysFlat(e, d.id) : 0;
              var pm = 1 + Math.max(0, e.sheet.r442PhysMult || 0);
              for (var z = 0; z < 2; z++) {
                var oldPhys = o.phys[z];
                o.phys[z] = (oldPhys + pf) * pm;
                o.total[z] += o.phys[z] - oldPhys;
              }
            } finally { B.curMul = pv; B.curSkill = ps; }
          }
        }
        return o;
      } catch (err) { stats.err++; stats.lastErr = String(err && err.message || err); return parts; }
    };
    E.__r429 = true; return true;
  }
  var CHIP = { phys: "Physical", fire: "Fire", cold: "Cold", light: "Lightning", poison: "Poison" };
  /* r441: a swapped tree's skill card reads as if the skill natively dealt the new element. */
  var CHIP_EL = { Physical: "phys", Fire: "fire", Cold: "cold", Shock: "light", Lightning: "light", Poison: "poison",
    "Physical damage": "phys", "Fire damage": "fire", "Cold damage": "cold", "Shock damage": "light", "Lightning damage": "light", "Poison damage": "poison" };
  function positive(r) { return !!(r && +r[1] > 0); }
  function capFirst(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function escapeRe(s) { return String(s).replace(/[.*+?^$()|[\]\\{}]/g, "\\$&"); }
  function f1(v) { return String(Math.round((+v || 0) * 10) / 10); }
  var nameCache = null, nameCacheKey = null;
  function protectedNames() {
    var data = D(), skills = data.skills || [];
    if (nameCache && nameCacheKey === skills) return nameCache;
    var names = {};
    var words = /fire|flame|burn|cold|frost|freez|frozen|ice|icy|chill|lightning|shock|thunder|holy|poison|toxic|physical|coal/i;
    function add(n) { if (typeof n === "string" && n && words.test(n)) names[n] = 1; }
    skills.forEach(function (d) { if (d) add(d.name); });
    var all = data.skillTreesByClass || {};
    Object.keys(all).forEach(function (c) {
      (all[c].trees || []).forEach(function (t) {
        add(t.name);
        if (t.sig) add(t.sig.name);
        try { if (T() && T().allNodes) T().allNodes(t).forEach(function (n) { if (n) { add(n.name); var d = T().tools.skillDef(n.skill) || (root.ABBooks && root.ABBooks.displaySkill && root.ABBooks.displaySkill(n.skill)); if (d) add(d.name); } }); } catch (x) {}
      });
    });
    ["Venom", "Kindle", "Kindled", "Rimed", "Envenomed"].forEach(function (n) { names[n] = 1; });
    var list = Object.keys(names).sort(function (a, b) { return b.length - a.length; });
    nameCache = list.length ? new RegExp("\\b(?:" + list.map(escapeRe).join("|") + ")\\b", "g") : null;
    nameCacheKey = skills;
    return nameCache;
  }

  var currentSaved = null;
  function statusTip(sen, sw, d, keep, saved) {
    currentSaved = saved || [];
    var from = sw.from, to = sw.to, st = STATUS[to], low = CHIP[to].toLowerCase();
    var e = S(), q = sen.trim(), lead = sen.slice(0, sen.length - sen.trimStart().length);
    function done(s) { return lead + keep(s); }
    function adjFoes(m) { return (/^[A-Z]/.test(m) ? capFirst(st.adj) : st.adj) + " foes"; }
    if (/clears? poison from you/i.test(sen)) {
      sen = sen.replace(/clears? poison from you/ig, function (m) { return keep(m); });
    }
    if (from === "phys") {
      /* Physical-only wording changes only when it names physical damage. */
    }
    if (d && d.id === "heart_of_the_sunken_kiln" && from === "fire") {
      var hs = sen.match(/Fire crits deal ([\d.]+) times damage and ignore ([\d.]+)% of fire resist\./);
      if (hs) {
        var replacement = to === "phys"
          ? "Physical crits deal " + hs[1] + " times damage, and all physical damage is increased by " + hs[2] + "%."
          : capFirst(low) + " crits deal " + hs[1] + " times damage and ignore " + hs[2] + "% of " + low + " resist.";
        sen = sen.replace(hs[0], keep(replacement));
      }
    }
    if (from === "cold") {
      if (sw.tree === "tide" || (T() && T().treeDef(sw.tree) && T().treeDef(sw.tree).crownOf === "tide")) {
        sen = sen.replace(/(?:\uE000\d+\uE001|Rimed): slowed\b/g, function (m) {
          var mm = m.match(/^\uE000(\d+)\uE001/);
          var actual = mm && currentSaved ? currentSaved[+mm[1]] : m.split(":")[0];
          return actual === "Rimed" ? keep("Rimed: " + st.adj) : m;
        });
      }
      if (d && d.id === "glassmere_heart") {
        var gm = sen.match(/Every ([\d.]+) cold hits freeze a foe for ([\d.]+) seconds, or slow a boss\./);
        if (gm) {
          var g = to === "poison" ? "Every " + gm[1] + " " + low + " hit" + "s apply 1 poison stack to a foe." :
            to === "phys" ? "Every " + gm[1] + " physical hits make a foe Bleed for " + f1(Math.max(+gm[2], bleedDef().sec || 6)) + " seconds." :
            to === "fire" ? "Every " + gm[1] + " fire hits burn a foe for " + gm[2] + " seconds." :
            "Every " + gm[1] + " lightning hits shock a foe for " + gm[2] + " seconds.";
          sen = sen.replace(gm[0], keep(g));
        }
      }
      if (d && d.id === "cold_chorus") {
        sen = sen.replace(/\bchill for ([\d.]+)s\b/g, function (m, n) {
          return keep(to === "poison" ? "apply 1 poison stack" : to === "phys" ? "make foes Bleed for " + f1(Math.max(+n, bleedDef().sec || 6)) + "s" : (to === "fire" ? "burn" : "shock") + " foes for " + n + "s");
        });
        sen = sen.replace(/\bchilled foes\b/g, function () { return keep(st.adj + " foes"); });
      }
      if (d && d.id === "black_ice") {
        sen = sen.replace(/\bchills foes on it for ([\d.]+) seconds\b/g, function (m, n) {
          return keep(to === "poison" ? "applies poison stacks to foes on it" : to === "phys" ? "makes foes on it Bleed for " + f1(Math.max(+n, bleedDef().sec || 6)) + " seconds" : (to === "fire" ? "burns" : "shocks") + " foes on it for " + n + " seconds");
        });
      }
      sen = sen.replace(/\b(chilled|frozen)\s+(non-boss\s+)?foes\b/ig, function (m, w, nb) {
        if (nb && to === "phys") return keep((/^C|^F/.test(w) ? "Bleeding" : "Bleeding") + " non-boss foes");
        return keep((/^[A-Z]/.test(w) ? capFirst(st.adj) : st.adj) + " " + (nb || "") + "foes");
      });
      sen = sen.replace(/\bchill(?:s|ed|ing)?\b/ig, function (m) {
        var out = /^chilled$/i.test(m) ? st.adj : to === "poison" ? "poison" : to === "phys" ? "Bleed" : to === "fire" ? (/s$/i.test(m) ? "burns" : "burn") : (/s$/i.test(m) ? "shocks" : "shock");
        return keep(/^[A-Z]/.test(m) ? capFirst(out) : out);
      });
      sen = sen.replace(/\b(?:freeze|freezes|freezing|frozen)\s+(?:a |the )?foes?\b/ig, function (m) {
        return keep(to === "poison" ? "apply poison to foes" : to === "phys" ? "make foes Bleed" : (to === "fire" ? "burn" : "shock") + " foes");
      });
    }
    if (from === "fire") {
      sen = sen.replace(/\bwithin ([\d.]+s) of burning\b/ig, function (m, n) {
        return keep("within " + n + " of taking " + low + " damage");
      });
      sen = sen.replace(/\b(on every foe|every foe|each foe|any foe) it burns\b/ig, function (m, a) {
        return keep(a + " it hits");
      });
    }
    if (from === "poison" && d && e && root.ABPoison) {
      /* These secondary sentences are already included in the converted first sentence. */
      if ((d.id === "full_sacs" || d.id === "thousandfold_venom") &&
          /^(?:Stack cap [\d.]+\.|Every poison source stacks up to [\d.]+ stacks without it\.|Poisoned foes lose [\d.]+% Poison Resistance\.)$/.test(q)) return "";
      if (d.id === "long_bite" && /^Poison lasts /.test(q))
        return done(to === "phys" ? "Instant physical damage includes " + f1(ABPoison.durationFor(e, null, to)) + "s of converted damage." :
          capFirst(st.noun) + " lasts " + f1(ABPoison.durationFor(e, null, to)) + "s.");
      if (d.id === "full_sacs" && /^Each stack deals /.test(q)) {
        var fsc = ABPoison.config(), fsv = f1(rk(e, "full_sacs") * (fsc.fullSacsPctPerRank != null ? fsc.fullSacsPctPerRank : 2));
        return done(to === "phys" ? "Converted physical damage: +" + fsv + "%." :
          "Each " + st.noun + " stack deals +" + fsv + "% damage. Stack cap " + ABPoison.capFor(e, to) + ".");
      }
      if (d.id === "thousandfold_venom" && /^Each stack deals /.test(q)) {
        var tc = ABPoison.config(), trk = rk(e, "thousandfold_venom");
        var tv = f1((tc.eightfoldPct != null ? tc.eightfoldPct : 25) + (tc.eightfoldPctPerRank != null ? tc.eightfoldPctPerRank : 1.5) * Math.max(0, trk - 1));
        var ts = f1((tc.eightfoldShred != null ? tc.eightfoldShred : 10) + (tc.eightfoldShredPerRank != null ? tc.eightfoldShredPerRank : 0.5) * Math.max(0, trk - 1));
        if (to === "phys") return done("Converted physical damage: +" + tv + "% and another +" + ts + "%, all at once.");
        return done("Each stack deals +" + tv + "% damage and ticks every " + f1(trk > 0 ? (tc.eightfoldTick || 0.3) : 0.5) + "s. " +
          capFirst(st.adj) + " foes lose " + ts + "% " + capFirst(low) + " Resistance. Stack cap " + ABPoison.capFor(e, to) + ".");
      }
    }
    if (from === "poison") {
      var noun = to === "phys" ? "physical" : st.noun;
      if (/^Applies [\d.]+ poison stacks?(?: per needle)?\.$/i.test(q)) {
        if (to === "phys") return done("");
      }
      if (d && /^Applies ([\d.]+) poison stacks?/i.test(q)) {
        return done(sen.trim());
      }
      // Physical conversion of Venom modifiers.
      if (to === "phys" && d) {
        if (d.id === "virulence") {
          var vm = q.match(/When a poisoned foe dies, its poison stacks spread to foes within ([\d.]+) range and last ([\d.]+) seconds longer\./i);
          if (vm) sen = sen.replace(vm[0], keep("When a foe you hit dies, foes within " + vm[1] + " range take physical damage equal to its last hit from this tree, plus " + vm[2] + " extra seconds of damage."));
          sen = sen.replace(/\bPoisoned foes lose ([\d.]+)% Poison Resistance per rank of this skill\./ig, function (m, n) { return keep("Your physical hits from this tree deal +0.5% damage per rank.".replace("0.5", n)); });
          var vs = q.match(/^Shred: poisoned foes lose ([\d.]+)% Poison Resistance \(rank ([\d.]+)\)\./i);
          if (vs) return done("Converts to +" + vs[1] + "% physical damage (rank " + vs[2] + ").");
        }
        if (d.id === "long_bite") {
          sen = sen.replace(/Poison you inflict lasts longer\./g, keep("Your physical hits from this tree deal more damage for the longer duration."));
          sen = sen.replace(/\+([\d.]+) seconds to poison duration/ig, function (m, n) { return keep("+" + n + " seconds of instant physical damage"); });
          var lm = q.match(/^Poison lasts ([\d.]+)s\.$/);
          if (lm) return done("Instant physical damage includes " + lm[1] + "s of converted damage.");
        }
        if (d.id === "full_sacs") {
          sen = sen.replace(/Each poison stack deals \+([\d.]+)% damage per rank, and foes can carry more poison stacks \(\+([\d.]+) per ([\d.]+) ranks\)\./g,
            function (m, n) { return keep("Each hit from this tree deals +" + n + "% physical damage per rank, including all of its converted stacks."); });
          var fs = q.match(/^Each stack deals \+([\d.]+)% damage\./);
          if (fs) return done("Converted physical damage: +" + fs[1] + "%.");
        }
        if (d.id === "thousandfold_venom") {
          sen = sen.replace(/Every poison stack deals \+([\d.]+)% damage \(\+([\d.]+)% per rank\) and ticks every ([\d.]+) seconds\./g,
            function (m, n, r) { return keep("Each converted hit deals +" + n + "% physical damage (+" + r + "% per rank), all at once."); });
          sen = sen.replace(/Poisoned foes lose ([\d.]+)% Poison Resistance \(\+([\d.]+)% per rank\)\./g,
            function (m, n, r) { return keep("Converted physical damage gains another +" + n + "% (+" + r + "% per rank)."); });
          var th = q.match(/^Each stack deals \+([\d.]+)% damage and ticks every ([\d.]+)s\./);
          if (th) {
            var rr = q.match(/lose ([\d.]+)% Poison Resistance/);
            return done("Converted physical damage: +" + th[1] + "%" + (rr ? " and another +" + rr[1] + "%" : "") + ", all at once.");
          }
        }
      }
      sen = sen.replace(/Long Bite makes the poison last longer\./g, function () {
        return keep(to === "phys" ? "Long Bite adds physical damage." : "Long Bite makes " + noun + " last longer.");
      });
      sen = sen.replace(/\+?([\d.]+)s poison duration\b/ig, function (m, n) {
        return keep(to === "phys" ? "+" + n + "s worth of instant physical damage" : (m[0] === "+" ? "+" : "") + n + "s " + noun + " duration");
      });
      sen = sen.replace(/\bseconds to poison duration\b/ig, function () { return keep("seconds to " + noun + " duration"); });
      sen = sen.replace(/^Poison you inflict lasts longer\./, function () { return keep(capFirst(noun) + " you inflict lasts longer."); });
      sen = sen.replace(/^Poison lasts ([\d.]+)s\./, function (m, n) { return keep(capFirst(noun) + " lasts " + n + "s."); });
      sen = sen.replace(/\bunpoisoned foes first\b/ig, function () { return keep("foes without this " + (to === "phys" ? "physical effect" : noun) + " first"); });
      sen = sen.replace(/^(Shred: )?poisoned foes lose ([\d.]+)% Poison Resistance/ig, function (m, sh, n) {
        if (to === "phys") return keep("Converted physical damage gains +" + n + "%");
        return keep((sh || "") + (sh ? st.adj : capFirst(st.adj)) + " foes lose " + n + "% " + capFirst(low) + " Resistance");
      });
      sen = sen.replace(/\bPoisoned foes lose ([\d.]+)% Poison Resistance/g, function (m, n) {
        return keep(to === "phys" ? "Converted physical damage gains +" + n + "%" : capFirst(st.adj) + " foes lose " + n + "% " + capFirst(low) + " Resistance");
      });
      sen = sen.replace(/\bpoisoned foes lose ([\d.]+)% Poison Resistance/g, function (m, n) {
        return keep(to === "phys" ? "converted physical damage gains +" + n + "%" : st.adj + " foes lose " + n + "% " + capFirst(low) + " Resistance");
      });
      sen = sen.replace(/\b(?:Every|every) poison source stacks up to/g, function (m) { return keep((m[0] === "E" ? "Every" : "every") + " " + low + " source stacks up to"); });
      sen = sen.replace(/\bpoisoned foe\b/ig, function (m) {
        if (to === "phys") return keep((/^P/.test(m) ? "A foe" : "a foe") + " affected by physical conversion");
        return keep((/^P/.test(m) ? capFirst(st.adj) : st.adj) + " foe");
      });
      sen = sen.replace(/\bpoisoned foes\b/ig, function (m) {
        return keep(to === "phys" ? "foes hit by physical damage" : (/^P/.test(m) ? capFirst(st.adj) : st.adj) + " foes");
      });
      sen = sen.replace(/\bpoison stacks\b/ig, function (m) {
        return keep(to === "poison" ? m : to === "phys" ? ((/^P/.test(m) ? "P" : "p") + "hysical damage") : ((/^P/.test(m) ? capFirst(noun) : noun) + " stacks"));
      });
      sen = sen.replace(/\bpoison stack\b/ig, function (m) {
        return keep(to === "phys" ? "converted physical hit" : ((/^P/.test(m) ? capFirst(noun) : noun) + " stack"));
      });
      sen = sen.replace(/\bpoison hit on this foe\b/ig, function () { return keep(low + " hit on this foe"); });
      sen = sen.replace(/\bare poisoned\b/ig, function () {
        return keep(to === "phys" ? "take physical damage" : "are " + st.adj);
      });
      sen = sen.replace(/\bthat poison the foes around it\b/ig, function () {
        return keep(to === "phys" ? "that deal physical damage to the foes around it" : "that apply " + noun + " stacks to the foes around it");
      });
    }
    return sen;
  }

  function keepsPoisonStatus(d, sentence) {
    return /clears? poison from you/i.test(sentence) && false;
  }

  function rewriteElemText(text, sw, d, parts) {
    if (!text) return text;
    var from = sw.from, to = sw.to, low = CHIP[to].toLowerCase(), saved = [];
    if (root.ABPoison && ABPoison.htGenerated && ABPoison.htGenerated.has(String(text).trim())) return text;
    if (d && d.id === "barbed_coat" && /^\s*Enemies that hit you take /.test(String(text))) return text;
    function keep(s) { saved.push(s); return "\uE000" + (saved.length - 1) + "\uE001"; }
    var noPoison = from === "poison" && !(parts && (parts._directResidual || false));
    // Sentence-level removal of statuses that the swapped skill no longer applies.
    var sentences = String(text).match(/[^.!?]*(?:\.[\d][^.!?]*)*(?:[.!?]+|$)/g) || [String(text)];
    if (from === "poison") {
      var removed = false;
      sentences = sentences.filter(function (sen) {
        var q = sen.trim();
        var drop = /^Applies [\d.]+ poison stacks?(?: per needle)?\.$/i.test(q) ||
          /^(?:Each stack|1 stack): .*poison damage per second.*$/i.test(q) ||
          /^Total poison damage per second by stacks:/i.test(q) ||
          (/^\+\d+ extra stack per application while the foe has fewer than/.test(q)) ||
          /^Each stack\/s(?: at \d+\+ stacks)?:/i.test(q) ||
          (/^Venom ranks [\d.]+\.$/.test(q) && /Each stack\/s/.test(text)) ||
          (/^Cannot crit\.$/.test(q) && /Each stack\/s/.test(text)) ||
          ((d && d.type === "active") && /^(?:Shred: )?poisoned foes lose .*poison resist/i.test(q));
        if (drop) removed = true;
        return !drop;
      });
      if (removed) {
        text = sentences.join("").trim();
        if (!text) return "";
      }
    }

    var out = String(text).split(/(?<=[.!?])(?=\s)/).map(function (sen) {
      var names = protectedNames();
      if (names) sen = sen.replace(names, function (m) { return keep(m); });
      var special = statusTip(sen, sw, d, keep, saved);
      if (special !== sen && /^[\s]*\uE000[\d]+\uE001$/.test(special)) return special;
      sen = special;
      if (from === "poison") {

        sen = sen.replace(/\b(each snare['’]s) poison\b/gi, function (m, a) { return keep(a + " " + low + " damage"); });
      }
      if (from === "fire") {
        sen = sen.replace(/\bSplash fire hits\b/g, keep("Splash " + low + " damage hits"));
        sen = sen.replace(/\bFire bursts around you\b/g, keep(capFirst(low) + " damage bursts around you"));
      }
      if (from === "light") {
        sen = sen.replace(/\ba piercing lance of bronze lightning\b/gi, function () { return keep("a piercing bronze lance that deals " + low + " damage"); });
        sen = sen.replace(/\bBursts bronze lightning\b/g, function () { return keep("Bursts for " + low + " damage"); });
        sen = sen.replace(/\blightning jumps\b/gi, function (m) { return keep((m[0] === "L" ? capFirst(low) : low) + " damage jumps"); });
      }
      // Defensive and offensive resistance modifiers follow the tree's element.
      var resistWords = { fire: "fire|flames?", cold: "cold", light: "lightning|shock|holy", poison: "poison", phys: "physical" };
      sen = sen.replace(new RegExp("\\b(?:" + resistWords[from] + ")\\s+resist(?:ance|ances)?\\b", "gi"), function (m) {
        var word = m.split(/\s+/)[0];
        var suffix = m.slice(word.length).trim();
        var name = /^[A-Z]/.test(word) ? capFirst(low) : low;
        if (to === "phys") {
          var enemy = /\b(?:ignore|ignores|ignoring|lose|loses|shred|reduc\w*)\b/i.test(sen);
          if (!enemy) return keep((/^[A-Z]/.test(word) ? "P" : "p") + "hysical Damage Reduction".replace("Damage Reduction", /^[A-Z]/.test(word) ? "Damage Reduction" : "damage reduction"));
          return keep("physical damage");
        }
        return keep(name + " " + suffix);
      });
      if (from === "fire") {
        sen = sen.replace(/\bFires ([\d.]+) (coals?)\b/g, function (m, n, c) { return "Fires " + n + " " + low + " projectile" + (/s$/.test(c) ? "s" : ""); });
        if (d && d.id === "cinder_spark") sen = sen.replace(/\bcoals\b/g, "projectiles").replace(/\bcoal\b/g, "projectile");
        sen = sen.replace(/\b(on every foe|every foe|each foe|any foe) it burns\b/gi, to === "fire" ? "$&" : "$1 it hits");
        if (to !== "fire") {
          sen = sen.replace(/\bwithin ([\d.]+s) of burning\b/gi, "within " + "$1 of taking " + low + " damage");
          sen = sen.replace(/\b(?:and )?the ground stays burning\b/gi, function (m) {
            return (/^and /i.test(m) ? "and " : "") + "the ground keeps dealing " + low + " damage";
          });
          sen = sen.replace(/\bThe ground burns for\b/g, "The ground deals " + low + " damage for");
          sen = sen.replace(/\bburning\s+(sweep|wave|attack|strike|blast|cut)\b/gi, function (m, n) { return (m[0] === "B" ? capFirst(low) : low) + " " + n; });
          sen = sen.replace(/\bburns\b/g, "deals " + low + " damage to foes");
        }
      }
      if (from === "cold") {
        // Chill is a slow and freeze is a hold; both remain after a swap. Only change the damage element.
        sen = sen.replace(/\bshard of frozen reed\b/gi, function (m) { return keep("reed shard that deals " + low + " damage"); });
        sen = sen.replace(/\bfrozen reed\b/gi, "reed that deals " + low + " damage");
        sen = sen.replace(/\bblack ice\b/gi, keep(low + " damage"));
        sen = sen.replace(/\bfrosty?\s+(cleave|wave|burst|shards?|lance)\b/gi, function (m, n) { return (/^[A-Z]/.test(m) ? capFirst(low) : low) + " " + n; });
      }
      if (from === "light") {
        sen = sen.replace(/\bwave of thunder\b/gi, "wave of " + low + (to === "phys" ? " damage" : ""));
        sen = sen.replace(/\bshocks the foes\b/gi, function (m) { return (/^S/.test(m) ? "Deals " : "deals ") + low + " damage to the foes"; });
        sen = sen.replace(/\bshocks\b/gi, function () { return "deals " + low + " damage to"; });
      }
      if (from === "poison") {
        sen = sen.replace(/\bplus poison\b/gi, "plus " + low + " damage");
        sen = sen.replace(/\bThrow a poisoned splinter from a distance\b/gi, function (m) { return keep("From a distance, throw a splinter that deals " + low + " damage"); });
        sen = sen.replace(/\bpoisoned splinter\b/gi, "splinter that deals " + low + " damage");
        sen = sen.replace(/\bunpoisoned foes first\b/gi, function (m) { return keep(m); });
        sen = sen.replace(/\bare poisoned and\b/gi, "take " + low + " damage and are");
        sen = sen.replace(/\bare poisoned\b/gi, "take " + low + " damage");
        sen = sen.replace(/\bthat poison the foes around it\b/gi, "that deal " + low + " damage to the foes around it");
        sen = sen.replace(/\bpoisoned foes\b/gi, function (m) { return (/^P/.test(m) ? "F" : "f") + "oes hit by " + low + " damage"; });
        sen = sen.replace(/\bpoison stacks\b/gi, function (m) { return (/^P/.test(m) ? capFirst(low) : low) + " damage"; });
        sen = sen.replace(/\bpoison\b(?=\s+hits\b)/gi, low);
        sen = sen.replace(/\b(your snares deal more) poison\b/gi, "$1 " + low + " damage");
        sen = sen.replace(/\b(each snare['’]s) poison hits\b/gi, "$1 " + low + " damage hits");
      }
      var pats = {
        fire: /\b(?:fire|flames?|fiery)\b/gi,
        cold: /\b(?:cold)\b/gi,
        light: /\b(?:lightning|shock|holy)\b/gi,
        poison: /\bpoison(?:ous)?\b/gi,
        phys: /\bphysical\b/gi
      };
      sen = sen.replace(pats[from], function (m, off, whole) {
        var w = /^[A-Z]/.test(m) ? capFirst(low) : low;
        var rest = whole.slice(off + m.length);
        // "as fire within" and "Pulse cold around" need the noun "damage".
        var before = whole.slice(0, off);
        if (!/^\s+(?:damage|dmg|crits?|resist|%)/i.test(rest)) {
          if (/\b(?:as|with|of|into|throws?|pulse|slamming|rings with|bursts with|more|deals|add|adds|adds bonus|including)\s+$/i.test(before) &&
              /^(\s*(?:$|[.,;:!?()]|\d|within\b|around\b|toward\b|on\b|to\b|when\b|and\b|for\b|at\b|while\b|where\b|every\b|that\b|spreads\b|equal\b))/i.test(rest)) {
            if (!/^\s+(?:burst|bursts|wave|sweep|crits|skills|hits|tree)\b/i.test(rest)) return w + " damage";
          }
          if (/\d[\d.,]*\s*$/.test(before) && /^\s*(?:$|[.,;:!?()]|within\b|around\b|and\b)/i.test(rest)) return w + " damage";
        }
        return w;
      });
      return sen;
    }).join("");
    // Nested saved fragments are restored from the outside by repeating.
    for (var i = saved.length - 1; i >= 0; i--) out = out.split("\uE000" + i + "\uE001").join(saved[i]);
    return out;
  }

  function setChip(c, el, val) {
    c.setAttribute("data-k", CHIP[el]);
    c.setAttribute("data-r441", "1");
    var i = c.querySelector("i"), b = c.querySelector("b");
    if (i) i.textContent = CHIP[el];
    if (b) b.textContent = fmtRange(val);
  }
  function chipDelta(c, el, ctx, parts) {
    var em = c.querySelector(".sk-d");
    var K = root.ABSkillTip, e = ctx.e || S();
    if (!ctx.nextRank || !K || !K.partsOf) { if (em) em.remove(); c.classList.remove("has-d"); return; }
    var nx = K.partsOf(e, ctx.d, ctx.nextRank);
    var a = fmtRange(parts[el]), b = nx && positive(nx[el]) ? fmtRange(nx[el]) : a;
    if (a !== b) {
      if (!em) { em = root.document.createElement("em"); em.className = "sk-d"; c.appendChild(em); }
      var ui = ((D().skillTreeUi || {}).tip || {}).text || {};
      var prev = em.textContent || "";
      var arrow = typeof ui.arrow === "string" ? ui.arrow : (prev.trim().split(/\s/)[0] || "\u2192");
      em.textContent = arrow + " " + b;
      c.classList.add("has-d");
    } else { if (em) em.remove(); c.classList.remove("has-d"); }
  }

  function swappedHtml(html, ctx, sw) {
    if (!root.document || typeof html !== "string") return html;
    var K = root.ABSkillTip, e = ctx.e || S(), d = ctx.d;
    var parts = K && K.partsOf ? K.partsOf(e, d, ctx.shown || ctx.rank || 1) : null;
    var box = root.document.createElement("div");
    box.innerHTML = html;
    var handled = [];
    var from = sw.from, to = sw.to;
    if (parts && parts._r429) {
      var chips = Array.prototype.slice.call(box.querySelectorAll(".sk-chip"));
      var old = chips.filter(function (c) { return CHIP_EL[c.getAttribute("data-k")] === from; });
      var target = chips.filter(function (c) { return CHIP_EL[c.getAttribute("data-k")] === to; });
      var main = null;
      if (from !== "phys" && !old.length && !target.length && ctx.unlocked !== false && d.type === "active" &&
          d.params && Array.isArray(d.params[from]) && !box.querySelector(".sk-hit") && positive(parts[to])) {
        var restore = box.querySelector(".sk-chips");
        if (restore) {
          main = root.document.createElement("span"); main.className = "sk-chip"; main.innerHTML = "<i></i><b></b>";
          restore.appendChild(main);
          setChip(main, to, parts[to]); chipDelta(main, to, ctx, parts); handled.push(main);
        }
      }
      if (main && main.getAttribute("data-r441")) {
        /* restored above */
      } else if (from === "phys" || (!old.length && !target.length && from !== "phys" && false)) {
        if (target.length) main = target[0];
        else {
          var holder = box.querySelector(".sk-chips");
          if (holder) { main = root.document.createElement("span"); main.className = "sk-chip"; main.innerHTML = "<i></i><b></b>"; holder.insertBefore(main, holder.firstChild); }
        }
        old.forEach(function (c) { if (positive(parts[from])) { handled.push(c); } else c.remove(); });
      } else if (old.length || target.length) {
        main = target[0] || old.shift();
        old.forEach(function (c, idx) {
          if (c === main) return;
          if (idx === 0 && positive(parts[from]) && Math.round(parts[from][1]) > 0) {
            var b = c.querySelector("b"); if (b) b.textContent = fmtRange(parts[from]);
            var em = c.querySelector(".sk-d"); if (em) em.remove();
            handled.push(c);
          } else c.remove();
        });
      }
      if (main) {
        if (positive(parts[to])) {
          setChip(main, to, parts[to]);
          chipDelta(main, to, ctx, parts);
        }
        handled.push(main);
      }
    }

    var poisonHead = box.querySelector(".sk-hit.sk-poison");
    if (from === "poison" && parts && positive(parts[to])) {
      var head = box.querySelector(".sk-poison, .sk-hit");
      if (poisonHead || head) {
        var h = poisonHead || head;
        if (poisonHead) {
          var nd = root.document.createElement("div");
          nd.className = "sk-hit";
          var bb = root.document.createElement("b");
          bb.textContent = "Hits for ~" + fmtRange(parts[to]) + " " + CHIP[to].toLowerCase() + " damage";
          nd.appendChild(bb);
          h.replaceWith(nd);
        }
      } else {
        var nh = root.document.createElement("div");
        nh.className = "sk-hit";
        var nb = root.document.createElement("b");
        nb.textContent = "Hits for ~" + fmtRange(parts[to]) + " " + CHIP[to].toLowerCase() + " damage";
        nh.appendChild(nb);
        /* r453 (Scott t2562u): the hit headline is a number box, so it goes after the whole description (notes and mark line). */
        var chipsBox = box.querySelector(".sk-chips"), notesBox = box.querySelector(".sk-notes"), sigBox = box.querySelector(".sk-sig"), desc = box.querySelector(".sk-desc");
        if (chipsBox) chipsBox.before(nh);
        else if (sigBox) sigBox.after(nh);
        else if (notesBox) notesBox.after(nh);
        else if (desc) desc.after(nh); else box.appendChild(nh);
      }
      if (!box.querySelector('.sk-chip[data-k="' + CHIP[to] + '"]')) {
        var holder2 = box.querySelector(".sk-chips");
        if (holder2) {
          var nc = root.document.createElement("span"); nc.className = "sk-chip"; nc.innerHTML = "<i></i><b></b>";
          setChip(nc, to, parts[to]); holder2.insertBefore(nc, holder2.firstChild); handled.push(nc);
        }
      }
    }

    function skip(el) {
      if (!el) return true;
      if (el.closest("svg,button,script,style")) return true;
      for (var i = 0; i < handled.length; i++) if (handled[i].contains(el)) return true;
      return false;
    }
    var nodes = [], walker = root.document.createTreeWalker(box, 4), n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(function (node) {
      var parent = node.parentElement;
      if (skip(parent)) return;
      var before = node.nodeValue;
      var after = rewriteElemText(before, sw, d, parts);
      if (after !== before) {
        node.nodeValue = after;
        if (!after.trim() && parent && !parent.textContent.trim() && parent.matches("p,li,.small")) parent.remove();
      }
    });
    Array.prototype.forEach.call(box.querySelectorAll("[title],[aria-label]"), function (el) {
      if (skip(el)) return;
      ["title", "aria-label"].forEach(function (at) {
        if (el.hasAttribute(at)) el.setAttribute(at, rewriteElemText(el.getAttribute(at), sw, d, parts));
      });
    });

    // Poison skills carry their per-stack damage into the new element's status.
    var poisonSkill = from === "poison" && d && root.ABPoison && ABPoison.on(e) &&
      ((d.params && d.params.poison) || ["spring_jaw","fang_volley","seed_scatter","garden_of_thorns","twilight_veil","mark_quarry","pounce"].indexOf(d.id) >= 0);
    if (poisonSkill) {
      var PP = ABPoison, plr = ctx.p || e.player;
      var countId = d.id === "fang_volley" ? "needle" : (d.id === "seed_scatter" || d.id === "garden_of_thorns") ? "thorn_snare" : d.id;
      var pc = PP.stacksFor(e, { skill: countId });
      var pdur = PP.durationFor(e, d.id, to);
      var shownRank = Math.max(1, ctx.shown || ctx.rank || 1);
      if (d.params && d.params.poisonDur) {
        var actualRank = Math.max(1, rk(e, d.id));
        pdur += d.params.poisonDur * (shownRank - actualRank);
      }
      var pper = PP.partsFor(e, to).dps;
      if (to === "phys") {
        var pshred = PP.shredFor(e, null, "phys", (function () { var z = []; for (var j = 0; j < pc; j++) z.push({}); return z; })());
        pper *= 1 + pshred / 100;
      }
      var ptotal = pper * pc * pdur;
      var noun2 = STATUS[to].noun;
      var shownPc = pc + PP.rampExtra({ skill: countId }, 0);
      if (to === "phys") ptotal = pper * shownPc * PP.lowMul(shownPc) * pdur;
      else pper *= PP.lowMul(1);
      var headline = to === "phys" ? "Hits for ~" + f1(ptotal) + " physical damage" :
        capFirst(noun2) + " at 1 stack: " + f1(pper) + " " + CHIP[to].toLowerCase() + " damage per second";
      var detail = to === "phys" ? "Deals " + f1(pc) + " stack" + (pc === 1 ? "" : "s") + " worth of " + f1(pdur) + "s damage instantly." :
        capFirst(noun2) + " over time: " + f1(pc) + " stack" + (pc === 1 ? "" : "s") + (d.id === "fang_volley" ? " per needle" : " per hit") + ", each lasting " + f1(pdur) + "s.";
      var ph = box.querySelector(".sk-hit");
      if (ph) {
        ph.className = "sk-hit";
        ph.innerHTML = "<b>" + esc(headline) + "</b><span>" + esc(detail) + "</span>";
      }
      Array.prototype.forEach.call(box.querySelectorAll(".sk-chip"), function (ch) {
        if (CHIP_EL[ch.getAttribute("data-k")] === to) {
          var cb = ch.querySelector("b"), cd = ch.querySelector(".sk-d");
          if (cb) cb.textContent = to === "phys" ? f1(ptotal) : f1(pper) + "/s per stack";
          if (cd) cd.remove();
          ch.classList.remove("has-d");
        } else if (CHIP_EL[ch.getAttribute("data-k")] === "poison") ch.remove();
      });
      if (!ph) {
        var pn = root.document.createElement("p");
        pn.className = "sk-note t2";
        pn.textContent = headline + ". " + detail;
        (box.querySelector(".sk-notes") || box).appendChild(pn);
      }
      if (poisonSkill && to !== "phys") {
        var lowNote = root.document.createElement("p");
        lowNote.className = "sk-note t2";
        lowNote.textContent = PP.lowLine(e, to, d) + (PP.rampLine(d) ? " " + PP.rampLine(d) : "");
        (box.querySelector(".sk-notes") || box).appendChild(lowNote);
      } else if (poisonSkill && PP.rampLine(d)) {
        var physNote = root.document.createElement("p");
        physNote.className = "sk-note t2";
        physNote.textContent = PP.config().lowStack ? ("Includes +" + PP.config().lowStack.rampStacks + " extra stack.") : "";
        (box.querySelector(".sk-notes") || box).appendChild(physNote);
      }
      if (to !== "phys") {
        var baseShred = PP.config().shredPerStack != null ? PP.config().shredPerStack : 1;
        var extraShred = PP.venomElem(e) === to && rk(e, "virulence") > 0 ? rk(e, "virulence") * (PP.config().nextHostShredPerRank != null ? PP.config().nextHostShredPerRank : 0.5) : 0;
        var shredEl = root.document.createElement("p");
        shredEl.className = "sk-note t2";
        shredEl.textContent = capFirst(STATUS[to].adj) + " foes lose " + f1(baseShred) + "% " + CHIP[to] + " Resistance per stack" + (extraShred ? " plus " + f1(extraShred) + "% from The Next Host" : "") + ".";
        (box.querySelector(".sk-notes") || box).appendChild(shredEl);
      }
    }

    // Explain physical Bleeding whenever a cold control effect becomes Bleeding.
    if (from === "cold" && to === "phys" && d &&
        (["cold_chorus","black_ice","deep_cold","glassmere_heart"].indexOf(d.id) >= 0 || (sw.tree === "tide" && /Rimed: Bleeding/.test(box.textContent)))) {
      var bd = bleedDef(), bp = root.document.createElement("p");
      bp.className = "sk-note t2";
      bp.textContent = "Bleeding: +" + f1(bd.pct) + "% damage from you per stack (up to " + f1(bd.max) + "), and your hits heal you for " + f1(bd.leech) + "% of their damage per stack.";
      (box.querySelector(".sk-notes") || box).appendChild(bp);
    }

    // New statuses caused by the new element. Use the same values as the combat code.
    if (!poisonSkill && parts && parts._r429 && positive(parts[to])) {
      var status = "";
      if (to === "poison" && root.ABPoison && ABPoison.on(e)) {
        var count = ABPoison.stacksFor(e, { skill: d.id });
        status = "Applies " + f1(count) + " poison stack" + (count === 1 ? "" : "s") + " per hit. 1 stack: " + f1(ABPoison.stackDps(e) * ABPoison.lowMul(1)) + " poison damage per second for " + f1(ABPoison.duration(e, d.id)) + "s (before enemy resist). " + ABPoison.lowLine(e, "poison", d);
      } else if (to === "fire" && root.ABTree && ABTree.tools) {
        var ad = ABTree.tools.skillDef("ash_detonation");
        var ranks = (e && e.sheet && e.sheet.ranks) || {};
        if (ad && ranks.ash_detonation > 0) status = "Burns foes it hits for " + f1((ad.params || {}).burnWindow || 2.5) + "s, enabling Ash Detonation.";
      }
      if (to === "light") status = "Shocks foes it hits for 2s.";
      else if (to === "cold") status = "Chills foes it hits for 2s.";
      else if (to === "fire" && !status) status = "Burns foes it hits for " + f1(burnTime()) + "s.";
      if (status && box.textContent.indexOf(status) < 0) {
        var sp = root.document.createElement("p");
        sp.className = "sk-note t2";
        sp.textContent = status;
        var notes = box.querySelector(".sk-notes");
        if (notes) notes.appendChild(sp);
        else {
          var up = box.querySelector(".sk-up") || box.querySelector(".sk-ult");
          if (up) up.before(sp); else box.appendChild(sp);
        }
      }
    }
    return box.innerHTML;
  }

  function hookTip() {
    var K = root.ABSkillTip; if (!K || typeof K.body !== "function" || K.__r429) return false;
    var orig = K.body;
    K.body = function (ctx) {
      var html = orig.apply(this, arguments);
      try {
        var s = S(), p = (ctx && ctx.p) || (s && s.player), d = ctx && ctx.d; if (!on() || !p || !d || !elemMap(p)) return html;
        var t = treeForSkill(p, d.id), sw = swapOfTree(p, t); if (!sw) return html;
        return swappedHtml(html, ctx, sw);
      } catch (err) { stats.err++; stats.lastErr = String(err && err.message || err); }
      return html;
    };
    K.__r429 = true; return true;
  }
  function fmtRange(r) { if (!r) return "0"; var a = Math.round(r[0]), b = Math.round(r[1]); return a === b ? String(a) : a + "\u2013" + b; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  /* ---------- materials ---------- */
  function count(p, id) { return root.ABAwaken && ABAwaken.count ? ABAwaken.count(p, id) : ((p && p.craftMats && p.craftMats[id]) || 0); }
  function addMat(p, id, n) { if (root.ABAwaken && ABAwaken.addMat) return ABAwaken.addMat(p, id, n); p.craftMats = p.craftMats || {}; p.craftMats[id] = (p.craftMats[id] || 0) + (n || 1); }
  function spendMat(p, id, n) {
    n = n || 1; if (count(p, id) < n) return false;
    p.craftMats = p.craftMats || {};
    var w = Math.min(p.craftMats[id] || 0, n); p.craftMats[id] = (p.craftMats[id] || 0) - w; n -= w;
    if (n > 0 && root.ABCraft && ABCraft.spendMat) ABCraft.spendMat(p, id, n);
    return true;
  }
  function diffOf(p) { return (p && p.progress && p.progress.difficulty) || "normal"; }
  function dropChance(s, m) {
    var c = cfg().drops || DEFAULTS.drops, p = s.player;
    if ((m.mlvl || 1) < (c.minMlvl || 0)) return 0;
    var rank = m.boss || m.rank === "boss" ? "boss" : (m.rank === "elite" || m.mini ? "elite" : (m.rank === "champion" ? "champion" : "normal"));
    var ch = (c.chance || {})[rank] || 0;
    ch *= ((c.diffMul || {})[diffOf(p)] || 1);
    var w = s.world; if (w && (w.kind === "rift" || w.zoneKind === "rift")) ch *= c.riftMul || 1;
    return ch;
  }
  function onKilled(ev) {
    try {
      var s = ev && ev.state, m = ev && ev.target; if (!on() || !s || !s.player || !m || m === s.player || m.friendly) return;
      var ch = dropChance(s, m); if (!(ch > 0) || Math.random() >= ch) return;
      var el = ELS[Math.floor(Math.random() * ELS.length)], mt = mat(el); if (!mt) return;
      addMat(s.player, mt.id, 1); stats.drops++;
      s.toasts.push({ text: "+1 " + mt.name, t: 3, kind: "good" });
      s.pendingSave = true;
    } catch (err) { stats.err++; stats.lastErr = String(err && err.message || err); }
  }

  /* ---------- swap action ---------- */
  function heroTrees(p) {
    var out = [], slots = (p && p.tree && p.tree.slots) || [];
    for (var i = 0; i < slots.length; i++) { var t = T().treeDef(slots[i]); if (t && nativeOf(t.id)) out.push(t); }
    return out;
  }
  function setElement(p, treeId, el) {
    if (!on()) return { ok: false, toast: "Element swaps are off.", kind: "bad" };
    if (!p || !p.tree) return { ok: false, toast: "No skill trees.", kind: "bad" };
    if ((p.tree.slots || []).indexOf(treeId) < 0) return { ok: false, toast: "That tree is not yours.", kind: "bad" };
    var nat = nativeOf(treeId); if (!nat) return { ok: false, toast: "That tree has no element.", kind: "bad" };
    if (ELS.indexOf(el) < 0) return { ok: false, toast: "Unknown element.", kind: "bad" };
    var cur = currentOf(p, treeId);
    if (cur === el) return { ok: false, toast: treeName(treeId) + " is already " + label(el) + ".", kind: "bad" };
    var mt = mat(el); if (!mt || count(p, mt.id) < 1) return { ok: false, toast: "You need 1 " + (mt ? mt.name : el) + ".", kind: "bad" };
    spendMat(p, mt.id, 1);
    if (!p.tree.elem || typeof p.tree.elem !== "object") p.tree.elem = {};
    if (el === nat) delete p.tree.elem[treeId]; else p.tree.elem[treeId] = el;
    stats.swaps++;
    if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc();
    return { ok: true, toast: treeName(treeId) + " is now " + label(el) + ". 1 " + mt.name + " used.", kind: "good" };
  }
  function treeName(id) { var t = T() && T().treeDef(id); return (t && t.name) || id; }

  /* ---------- Forge tab ---------- */
  var registered = false;
  function tabHtml(s) {
    var p = s && s.player; if (!p) return "";
    var h = '<div class="r429-te"><p class="small">Change the element of a skill tree. The tree becomes that element, so that element\'s gear and bonuses become the ones that help it. Each change uses 1 ember of the new element. Going back to the original element also uses 1 ember.</p>';
    h += '<div class="r429-mats">' + ELS.map(function (el) { var mt = mat(el); return '<span class="chip" data-r429-mat="' + el + '">' + esc(mt.name) + " " + count(p, mt.id) + "</span>"; }).join("") + "</div>";
    heroTrees(p).forEach(function (t) {
      var nat = nativeOf(t.id), cur = currentOf(p, t.id);
      h += '<div class="card r429-tree" data-r429-tree="' + esc(t.id) + '"><div class="t"><b>' + esc(t.name) + '</b> <span class="mut">Now ' + label(cur) + (cur !== nat ? " (originally " + label(nat) + ")" : "") + "</span></div><div class=\"r429-btns\">";
      ELS.forEach(function (el) {
        if (el === cur) return;
        var mt = mat(el), have = count(p, mt.id) >= 1;
        var txt = el === nat ? "Back to " + label(el) : "Make " + label(el);
        h += '<button type="button" data-bench-act="r429-swap" data-tree="' + esc(t.id) + '" data-el="' + el + '"' + (have ? "" : " disabled") + ">" + esc(txt) + " (1 " + esc(mt.name) + ")</button>";
      });
      h += "</div></div>";
    });
    if (kitOn()) h += '<div class="r429-btns"><button type="button" data-bench-act="r429-embers">Test Kit: give 5 of each ember</button></div>';
    return h + "</div>";
  }
  function kitOn() { var t = ((D().forge || {}).testKit); return !!(t && t.enabled); }
  function giveEmbers(p) {
    ELS.forEach(function (el) { var mt = mat(el); if (mt) addMat(p, mt.id, 5); });
    return { ok: true, toast: "+5 of each element ember", kind: "good" };
  }
  function tabAct(act, el, s) {
    if (act === "r429-embers") return kitOn() ? giveEmbers(s.player) : null;
    if (act !== "r429-swap") return null;
    return setElement(s.player, el.getAttribute("data-tree"), el.getAttribute("data-el"));
  }
  function css() {
    if (!root.document || document.getElementById("ab-r429-css")) return;
    var st = document.createElement("style"); st.id = "ab-r429-css";
    st.textContent = "#ab-bench .r429-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}#ab-bench .r429-btns button{min-height:44px;padding:4px 10px;font-size:12px}#ab-bench .r429-tree{margin:6px 0;padding:6px 8px}#ab-bench .r429-mats{margin:4px 0 6px}";
    (document.head || document.documentElement).appendChild(st);
  }
  function register() {
    if (registered || !root.ABBench || !ABBench.register) return;
    registered = true; css();
    ABBench.register({ id: "treeelem", label: "Tree Element", order: 25, html: tabHtml, onAct: tabAct });
  }


  /* ---------- r442: statuses of a swapped tree ---------- */
  var STATUS = {
    fire: { noun: "burn", adj: "burning", verb: "burns", third: "burns" },
    cold: { noun: "chill", adj: "chilled", verb: "chill", third: "chills" },
    light: { noun: "shock", adj: "shocked", verb: "shock", third: "shocks" },
    poison: { noun: "poison", adj: "poisoned", verb: "poison", third: "poisons" },
    phys: { noun: "Bleed", adj: "Bleeding", verb: "make Bleeding", third: "makes Bleeding" }
  };
  function bleedDef() {
    var all = D().skillTreesByClass || {}, c = all.salt_reaver;
    if (c) for (var i = 0; i < (c.trees || []).length; i++) if (c.trees[i].id === "vein" && c.trees[i].sig) return c.trees[i].sig;
    return { pct: 3, max: 3, sec: 6, leech: 2 };
  }
  function hostile(e, m) { return !!(m && !m.dead && m !== (e && e.player) && !m.friendly); }
  function rk(e, id) {
    var r = e && e.sheet && e.sheet.ranks && e.sheet.ranks[id];
    return Math.max(0, r || 0, (e && e.player && e.player.skills && e.player.skills[id]) || 0);
  }
  function burnTime() {
    var d = T() && T().tools && T().tools.skillDef("ash_detonation");
    return (d && d.params && d.params.burnWindow) || 2.5;
  }
  function mark(e, m, el, sec) {
    if (!m) return;
    m._r442 = m._r442 || {};
    m._r442[el] = Math.max(m._r442[el] || 0, sec);
    if (el === "cold") m.slowT = Math.max(m.slowT || 0, sec);
    if (el === "fire" && T() && T().tools && T().tools.now) m._abBurnAt = T().tools.now();
  }
  function stacks(m, el) {
    if (!m) return [];
    if (el === "poison") return m._abPs || [];
    return (m._r442Stacks && m._r442Stacks[el]) || [];
  }
  function has(e, m, el) {
    if (!m) return false;
    if (el === "cold") return m.slowT > 0 || m._abFrozenT > 0;
    if (el === "fire" && m._abBurnAt != null && T() && T().tools && T().tools.now) {
      if (T().tools.now() - m._abBurnAt <= burnTime()) return true;
    }
    if (el === "poison" && (((m._abPs || []).length) || (m.poison && m.poison.t > 0))) return true;
    return !!((m._r442 && m._r442[el] > 0) || stacks(m, el).length);
  }
  function stackDmg(e, m, el) {
    var P = root.ABPoison; if (!P) return 0;
    var per = P.partsFor(e, el).dps;
    var pen = (e.sheet && e.sheet.elemPen) || 0;
    var list = stacks(m, el);
    var sh = P.shredFor(e, m, el, list);
    if (el === "phys") {
      /* Physical has no enemy resistance: the same number of percentage points becomes physical damage. */
      per *= 1 + sh / 100;
    } else {
      var key = el === "light" ? "lightning" : el;
      var res = ((m && m.resist && m.resist[key]) || 0) - pen - sh;
      per *= 1 - Math.min(75, Math.max(-100, res)) / 100;
    }
    return per * ((e.player && e.player.hexT > 0) ? 0.85 : 1);
  }
  function dealStatus(e, m, el, amount) {
    if (!hostile(e, m) || !(amount > 0)) return;
    var H = T() && T().tools && T().tools.hooks(); if (!H) return;
    /* Same damage packet as unified poison ticks: the value already includes element bonuses and resistance. */
    var pk = { phys: amount, kind: "dot", source: "player", canMiss: false, canCrit: false, canLeech: false, _r442Tick: el };
    if (root.ABPoison && ABPoison.htDot && ABPoison.barbedElem(e) === el) { if (el !== "poison") pk._r448Other = true; ABPoison.htDot(e, m, pk); }
    else H.apply(e, m, pk);
  }
  function trim(list, mx) {
    /* r450 N-PoisonFreeze: same result as the old loop, guarded and one-pass for long lists. */
    if (root.ABPoison && ABPoison.trimStacks) { ABPoison.trimStacks(list, mx); return; }
    mx = Math.floor(+mx); if (!(isFinite(mx) && mx >= 1)) mx = 1;
    var guard = 0;
    while (list.length > mx && guard++ < 20000) {
      var k = 0; for (var q = 1; q < list.length; q++) if (list[q].t < list[k].t) k = q;
      list.splice(k, 1);
    }
  }
  function addStacks(e, m, el, a, nOverride, durOverride) {
    if (!hostile(e, m) || !root.ABPoison || !ABPoison.on(e)) return 0;
    var P = ABPoison;
    var n = nOverride != null ? nOverride : P.stacksFor(e, a);
    var dur = durOverride != null ? durOverride : P.durationFor(e, a && a.skill, el);
    if (a && a.skill === "spit") {
      m._abSpit = (P.spitCfg().duration || 6);
      m._r442Spit = el;
    }
    if (P.spitOn(m) && (m._r442Spit || "poison") === el && nOverride == null) n += Math.max(0, P.spitCfg().extraStacks != null ? P.spitCfg().extraStacks : 1);
    if (el === "poison") {
      P.add(e, m, Object.assign({}, a || { source: "player" }, nOverride != null ? { _poisonStacks: nOverride } : {}));
      mark(e, m, "poison", dur);
      return 0;
    }
    if (el !== "phys") n += P.rampExtra(a, stacks(m, el).length);
    else n += P.rampExtra(a, 0);
    if (el === "phys") {
      var total = 0;
      m._r442Stacks = m._r442Stacks || {};
      var prev = m._r442Stacks.phys;
      n = P.safeN ? P.safeN(n) : n; /* r450 N-PoisonFreeze: finite, bounded stack count */
      if (!(n > 0)) n = 0;
      m._r442Stacks.phys = []; for (var j = 0; j < n; j++) m._r442Stacks.phys.push({ t: dur });
      total = stackDmg(e, m, "phys") * n * dur * (a && a._barbed ? 1 : P.lowMul(n, "phys"));
      m._r442Stacks.phys = prev || null;
      m._r442PhysDeath = total;
      mark(e, m, "phys", dur);
      return total;
    }
    m._r442Stacks = m._r442Stacks || {};
    var list = m._r442Stacks[el] || (m._r442Stacks[el] = []);
    n = P.safeN ? P.safeN(n) : n;
    /* r451 (Scott t2528u): refresh timer on all existing swapped-element stacks. */
    if (n > 0) { for (var ri = 0; ri < list.length; ri++) if (list[ri].t < dur) list[ri].t = dur; }
    for (var i = 0; i < n; i++) list.push(a && a._barbed ? { t: dur, barbed: 1, r445Ref: a._r445Ref || 0 } : { t: dur });
    trim(list, P.capFor(e, el));
    m._r442Ticks = m._r442Ticks || {};
    if (!(m._r442Ticks[el] > 0)) m._r442Ticks[el] = interval(e, el);
    mark(e, m, el, dur);
    return 0;
  }
  function extraStatus(e, m, el, a) {
    var amount = addStacks(e, m, el, a, el === "poison" ? 1 : null);
    if (el === "phys" && amount > 0) {
      /* Queue until the current damage call finishes, avoiding nested application to the same packet. */
      m._r442Acc = m._r442Acc || {};
      pendingPhysical.push({ e: e, m: m, amount: amount });
    }
  }
  var pendingPhysical = [];
  function interval(e, el) {
    var c = root.ABPoison ? ABPoison.config() : {};
    return root.ABPoison && ABPoison.venomElem(e) === el && rk(e, "thousandfold_venom") > 0 ? (c.eightfoldTick || 0.3) : 0.5;
  }
  /* One explicit status application from a tree ability (chill, freeze, ground effect, mark). */
  function applyStatus(e, m, sw, sec, strong) {
    if (!m || m.dead || m.friendly) return;
    if (!sw) {
      if (strong) { if (T().tools.still(m, sec)) m._abFrozenT = sec; else m._abFrozenT = sec; }
      else m.slowT = Math.max(m.slowT || 0, sec);
      return;
    }
    var to = sw.to;
    if (to === "cold") {
      mark(e, m, "cold", sec);
      return;
    }
    if (to === "fire" || to === "light") { mark(e, m, to, sec); return; }
    if (to === "poison") {
      if (root.ABPoison && ABPoison.on(e)) ABPoison.add(e, m, { source: "player", skill: null, _poisonStacks: 1 });
      mark(e, m, "poison", sec);
      return;
    }
    if (to === "phys") {
      /* The existing physical status is the Vein tree's Bleeding mark. Use its values. */
      var g = bleedDef();
      var cur = m._r442Bleed && m._r442Bleed.t > 0 ? m._r442Bleed.n : 0;
      m._r442Bleed = { n: Math.min(g.max || 3, cur + 1), t: Math.max(sec || 0, g.sec || 6) };
      mark(e, m, "phys", m._r442Bleed.t);
    }
  }

  function packetSwap(e, a) {
    var p = e && e.player; if (!p || !a || a.source !== "player" || !elemMap(p) || a._r442Tick) return null;
    return swapForPacket(e, a);
  }
  function hitMatches(ev, e, treeId, native) {
    var sw = swapTree(e && e.player, treeId);
    if (!sw) return native;
    var want = sw.to === "light" ? "holy" : sw.to;
    if (ev.element === want || (ev.convElems && ev.convElems[want])) return true;
    return !!(ev.r442 && ev.r442 === sw.to);
  }

  /* Called after resistance, immediately before the actual damage is dealt. */
  function beforeHit(e, t, a, vals) {
    if (!e || !t || !a || a.source !== "player" || t === e.player || t.friendly) return vals;
    if (a._r442Tick) return vals;
    var p = e.player;
    if (!elemMap(p) || a.kind === "dot" || a.kind === "thorns") return vals;
    var sw = packetSwap(e, a);
    if (sw && sw.from === "poison" && a._r442PoisonShare > 0 && root.ABPoison && ABPoison.on(e)) {
      var to = sw.to, removed = vals[to] * Math.min(1, a._r442PoisonShare);
      if (removed > 0 || a._r442PoisonShare > 0) {
        vals[to] = Math.max(0, vals[to] - removed);
        var n = ABPoison.stacksFor(e, a);
        if (to === "phys") {
          var amount = addStacks(e, t, "phys", a, null);
          vals.phys += Math.max(amount, removed);
        } else {
          addStacks(e, t, to, a, null);
          var lowN = n + ABPoison.rampExtra(a, 0);
          var total = stackDmg(e, t, to) * lowN * ABPoison.lowMul(lowN, "phys") * ABPoison.durationFor(e, a.skill, to);
          if (removed > total) vals[to] += removed - total;
          vals._status = Math.max(total, removed);
        }
        a._r442PoisonShare = 0;
        a._r442DidPoison = true;
      }
    }
    return vals;
  }

  function afterHit(e, t, a, vals) {
    if (pendingPhysical.length && a && !a._r442Tick) {
      var queued = pendingPhysical; pendingPhysical = [];
      queued.forEach(function (q) {
        if (q.m === t && !q.m.dead) {
          /* Add physical damage directly here; the caller has already totaled this hit.
             Apply it on the next status tick instead. */
          q.m._r442PhysPending = (q.m._r442PhysPending || 0) + q.amount;
        } else if (!q.m.dead) q.m._r442PhysPending = (q.m._r442PhysPending || 0) + q.amount;
      });
    }
    if (!e || !t || !a || a.source !== "player" || t.friendly || t === e.player || a._r442Tick) return;
    var p = e.player; if (!p) return;
    if (t._r442Bleed && t._r442Bleed.t > 0 && a.kind !== "dot") {
      var bg = bleedDef(), heal = ((vals.phys || 0) + (vals.fire || 0) + (vals.cold || 0) + (vals.light || 0)) * (bg.leech || 0) / 100 * t._r442Bleed.n;
      if (heal > 0 && e.sheet) p.hp = Math.min(e.sheet.life, (p.hp || 0) + heal * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1));
    }
    var sw = elemMap(p) ? packetSwap(e, a) : null;
    if (!elemMap(p)) return;
    if (a.kind === "thorns") return;
    var amounts = vals;
    if (sw) {
      var to = sw.to;
      if (to === "fire" || to === "light" || to === "cold" || to === "poison" || to === "phys") {
        if (amounts[to] > 0 || a._r442DidPoison) {
          var sec = to === "fire" ? burnTime() : 2;
          if (to === "phys") sec = 2;
          mark(e, t, to, sec);
        }
      }
      if (t.hp <= 0 && a._r442DidPoison) {
        /* Status remains on the corpse so death-spread passives can read it. */
      }
    }
    /* Borrowed or swapped trees can change the listener: record native element hits as well. */
    ["fire", "light", "cold", "poison", "phys"].forEach(function (el) {
      if (amounts[el] > 0) {
        t._r442 = t._r442 || {};
        var sec = el === "fire" ? burnTime() : 2;
        if (!(t._r442[el] > 0)) t._r442[el] = sec;
        else t._r442[el] = Math.max(t._r442[el], sec);
      }
    });
  }

  function statusTick(e, dt) {
    if (!e || !e.world || !(dt > 0)) return;
    var list = e.world.monsters || [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i]; if (!m) continue;
      if (m._r442Bleed) { m._r442Bleed.t -= dt; if (m._r442Bleed.t <= 0) m._r442Bleed = null; }
      if (m._r442) for (var k in m._r442) { m._r442[k] -= dt; if (m._r442[k] <= 0) delete m._r442[k]; }
      if (m._r442PhysPending > 0) { var pp = m._r442PhysPending; m._r442PhysPending = 0; dealStatus(e, m, "phys", pp); }
      if (!m._r442Stacks) continue;
      if (m.dead) continue;
      for (var el in m._r442Stacks) {
        if (el === "phys") continue;
        var st = m._r442Stacks[el]; if (!st || !st.length) continue;
        m._r442Ticks = m._r442Ticks || {};
        var iv = interval(e, el);
        var per = stackDmg(e, m, el);
        /* Deal exactly the remaining time of every stack, so expiring stacks lose no damage. */
        var amount = 0;
        m._r442Acc = m._r442Acc || {};
        for (var j = 0; j < st.length; j++) {
          var each = per * (root.ABPoison && root.ABPoison.lowMul ? root.ABPoison.lowMul(st.length, el) : 1);
          if (st[j].barbed && root.ABPoison && root.ABPoison.barbedDps) {
            var baseDps = ABPoison.partsFor(e, el).dps;
            each = baseDps > 0 ? per * (ABPoison.barbedDps(e, el) + (st[j].r445Ref || 0)) / baseDps : per;
          }
          amount += each * Math.min(dt, Math.max(0, st[j].t));
          st[j].t -= dt;
        }
        m._r442Acc[el] = (m._r442Acc[el] || 0) + amount;
        m._r442Stacks[el] = st.filter(function (s) { return s.t > 1e-9; });
        m._r442Ticks[el] = (m._r442Ticks[el] || iv) - dt;
        if (m._r442Ticks[el] <= 1e-9 || !m._r442Stacks[el].length) {
          m._r442Ticks[el] = iv;
          var pay = m._r442Acc[el]; m._r442Acc[el] = 0;
          dealStatus(e, m, el, pay);
          if (m.dead) break;
        }
      }
    }
  }

  function spread(e, t) {
    if (!e || !t || !root.ABPoison) return 0;
    var el = ABPoison.venomElem(e); if (el === "poison" || !(rk(e, "virulence") > 0)) return 0;
    var d = T().tools.skillDef("virulence"), pr = (d && d.params) || {}, n = 0;
    if (el === "phys") {
      if (!(t._r442PhysDeath > 0)) return 0;
      var amount = t._r442PhysDeath; t._r442PhysDeath = 0;
      T().tools.near(e, t.x, t.y, pr.radius || 2.5, t).forEach(function (m) {
        var lr = rk(e, "long_bite");
        var base = ABPoison.config().baseDuration || 5.5;
        var dur = ABPoison.durationFor(e, null, "phys");
        /* The extra seconds of Virulence become the same amount of immediate physical damage. */
        dealStatus(e, m, "phys", amount * (dur + (pr.extraSec || 2)) / dur);
        n++;
      });
      return n;
    }
    var src = stacks(t, el); if (!src.length) return 0;
    var pending = (t._r442Acc && t._r442Acc[el]) || 0;
    T().tools.near(e, t.x, t.y, pr.radius || 2.5, t).forEach(function (m) {
      m._r442Stacks = m._r442Stacks || {};
      var list = m._r442Stacks[el] || (m._r442Stacks[el] = []);
      src.forEach(function (s) { list.push({ t: s.t + (pr.extraSec || 2) }); });
      trim(list, ABPoison.capFor(e, el));
      m._r442Ticks = m._r442Ticks || {};
      if (!(m._r442Ticks[el] > 0)) m._r442Ticks[el] = interval(e, el);
      mark(e, m, el, Math.max.apply(null, list.map(function (s) { return s.t; })));
      n++;
    });
    return n;
  }
  function statusKilled(ev) {
    try {
      var e = ev && ev.state, t = ev && ev.target; if (!e || !t || t.friendly) return;
      spread(e, t);
      if (t._r442Spit && t._r442Spit !== "poison" && root.ABPoison && ABPoison.spitOn(t)) {
        var el = t._r442Spit, c = ABPoison.spitCfg(), src = stacks(t, el).slice();
        var give = src.length ? Math.max(1, Math.round(src.length * (c.spreadStackShare != null ? c.spreadStackShare : 0.5))) : 0;
        (e.world.monsters || []).forEach(function (m) {
          if (!hostile(e, m) || m === t || Math.hypot(m.x - t.x, m.y - t.y) > (c.spreadRadius || 3.8)) return;
          m._abSpit = c.duration || 6; m._r442Spit = el;
          if (el !== "phys" && give) {
            m._r442Stacks = m._r442Stacks || {};
            var list = m._r442Stacks[el] || (m._r442Stacks[el] = []);
            var g2 = Math.max(0, Math.min(give, src.length - list.length)); /* r467 N-PoisonPackStacking: bounded spread, never compounds */
            for (var k = 0; k < g2; k++) list.push({ t: src[k % src.length].t });
            trim(list, ABPoison.capFor(e, el));
            mark(e, m, el, c.duration || 6);
          }
        });
      }
    } catch (err) { stats.err++; stats.lastErr = String(err && err.stack || err); }
  }

  /* ---------- r442: every passive modifier follows the tree's actual element ---------- */
  var MOD_NAME = { phys: "physical", fire: "fire", cold: "cold", light: "lightning", poison: "poison" };
  var INTERNAL = { fire: { flat: 0, resist: "fres", mult: "fireMult" }, cold: { resist: "cres", mult: "coldMult" },
    light: { resist: "lres", mult: "lightMult" }, poison: { resist: "pres", mult: "poisonMult" },
    phys: { resist: "physDR", mult: "r442PhysMult" } };
  function swapSkill(p, id) {
    if (!on() || !p || !id || !elemMap(p)) return null;
    return swapOfTree(p, treeForSkill(p, id));
  }
  function swapTree(p, id) {
    if (!on() || !p || !id || !elemMap(p) || !T() || !T().treeDef) return null;
    return swapOfTree(p, T().treeDef(id));
  }
  function mods(p, d) {
    var pr = d && d.params && d.params.perRank; if (!pr) return pr;
    var sw = swapSkill(p, d.id); if (!sw) return pr;
    var out = null, from = MOD_NAME[sw.from], to = MOD_NAME[sw.to];
    ["Damage", "DamagePercent", "Resist"].forEach(function (suffix) {
      var k = from + suffix; if (!(k in pr)) return;
      out = out || Object.assign({}, pr);
      var v = out[k]; delete out[k];
      var dest = to + suffix;
      if (sw.to === "phys" && suffix === "Damage") dest = "r442PhysFlat";
      if (sw.to === "phys" && suffix === "DamagePercent") dest = "r442PhysMult";
      if (sw.to === "phys" && suffix === "Resist") dest = "physicalDamageReduction";
      if (Array.isArray(v)) {
        var old = out[dest];
        out[dest] = Array.isArray(old) ? [old[0] + v[0], old[1] + v[1]] : v.slice();
      } else out[dest] = (out[dest] || 0) + v;
    });
    return out || pr;
  }
  /* Active wards keep their stored values; the live sheet reads the current element, including after an old save loads. */
  function buffMods(p, b) {
    var sw = swapSkill(p, b && b.id); if (!sw || !b.mods) return b && b.mods;
    var d = T().tools.skillDef(b.id), pr = d && d.params && d.params.perRank; if (!pr) return b.mods;
    var out = null;
    function move(a, z, mult) {
      var v = b.mods[a] || 0; if (!v) return;
      out = out || Object.assign({}, b.mods);
      out[a] = 0; out[z] = (out[z] || 0) + v * (mult || 1);
    }
    var from = INTERNAL[sw.from], to = INTERNAL[sw.to];
    if (MOD_NAME[sw.from] + "Resist" in pr) {
      move(from.resist, to.resist);
      /* Saved or existing wards can carry the long-form resistance key. */
      move(MOD_NAME[sw.from] + "Resist", to.resist);
    }
    if (MOD_NAME[sw.from] + "DamagePercent" in pr) move(from.mult, to.mult);
    if (MOD_NAME[sw.from] + "Damage" in pr && sw.from !== "phys") {
      var lo = b.mods[sw.from + "Min"] || 0, hi = b.mods[sw.from + "Max"] || 0;
      if (lo || hi) {
        out = out || Object.assign({}, b.mods);
        out[sw.from + "Min"] = 0; out[sw.from + "Max"] = 0;
        if (sw.to === "phys") out.r442PhysFlat = (out.r442PhysFlat || 0) + (lo + hi) / 2;
        else { out[sw.to + "Min"] = (out[sw.to + "Min"] || 0) + lo; out[sw.to + "Max"] = (out[sw.to + "Max"] || 0) + hi; }
      }
    }
    return out || b.mods;
  }

  /* ---------- Barbed Coat retaliation ---------- */
  function barbedRetaliate(e, m, taken) {
    var P = root.ABPoison;
    if (!P || !P.on(e) || !hostile(e, m) || !(P.barbedRank(e) > 0)) return;
    var d = T() && T().tools && T().tools.skillDef("barbed_coat");
    var v = d && d.params && d.params.takenPoisonPct;
    var r = P.barbedRank(e);
    var pct = Array.isArray(v) ? v[0] + Math.max(0, r - 1) * v[1] : (+v || 0);
    var hitSt = P.htHitStacks ? P.htHitStacks(e, r) : 3;
    P.htApply(e, m, hitSt, e.player.classId === "briar_stalker" ? Math.max(0, taken || 0) * pct / 100 : 0);
  }

  /* ---------- element-named passives follow the tree swap ---------- */
  function rankOf(e, id) {
    var sh = e && e.sheet, p = e && e.player;
    var r = sh && sh.ranks && sh.ranks[id];
    if (!(r > 0) && p && p.skills) r = p.skills[id];
    return Math.max(0, r || 0);
  }
  function passiveFlat(id, rank) {
    var d = T() && T().tools && T().tools.skillDef ? T().tools.skillDef(id) : null;
    var pr = d && d.params && d.params.perRank;
    if (!pr || !(rank > 0)) return [0, 0];
    var v = pr.coldDamage || pr.fireDamage || pr.lightningDamage || pr.poisonDamage;
    if (!v) return [0, 0];
    if (Array.isArray(v)) return [(v[0] || 0) * rank, (v[1] != null ? v[1] : v[0] || 0) * rank];
    return [v * rank, v * rank];
  }
  function treeKey(el) { return el === "fire" ? "treeFireFlat" : el === "cold" ? "treeColdFlat" : el === "light" ? "treeLightFlat" : el === "poison" ? "treePoisonFlat" : null; }
  function adjustRime(e) {
    /* r442: all flat passive damage is redirected while the sheet is built. */
    var sh = e && e.sheet; if (sh) sh._r429rimePhys = 0;
  }
  function hookRecalc() {
    var A = root.ASHBOUND; if (!A || typeof A.recalc !== "function" || A.__r429r) return false;
    var orig = A.recalc;
    A.recalc = function () { var r = orig.apply(this, arguments); try { adjustRime(A.state || S()); } catch (err) { stats.err++; stats.lastErr = String(err && err.message || err); } return r; };
    A.__r429r = true; return true;
  }
  var restoreQ = [];
  function laterRestore(fn) { restoreQ.push(fn); if (restoreQ.length === 1) Promise.resolve().then(function () { var q = restoreQ; restoreQ = []; for (var i = q.length - 1; i >= 0; i--) try { q[i](); } catch (e) {} }); }
  function furnaceFollow(e, target, a) {
    /* r442: Heart of the Sunken Kiln is applied directly to the new element inside the damage function. */
  }

  function rimePhysHit(e, target, a) {
    var sh = e && e.sheet, p = e && e.player; if (!sh || !p || !a || a.source !== "player" || !(sh.r442PhysFlat > 0)) return;
    if (!target || target === p || target.friendly || a._r442PhysAdded) return;
    if (a.kind === "effect" || a.kind === "thorns" || a.kind === "dot" || a.kind === "lava") return;
    if (!(a.phys > 0 || a._r429 === "phys" || a._r429cast === "phys")) return;
    a._r442PhysAdded = true;
    var sid = a.skill || (T() && T().curSkill) || null;
    var flat = sh.r442PhysFlat;
    if (!a.minion && sid && root.abR442PhysFlat) flat = root.abR442PhysFlat(e, sid);
    a.phys = (+a.phys || 0) + flat;
  }

  function boot() {
    hookPre(); hookWrap(); hookApply(); hookEst(); hookTip(); hookRecalc(); register();
    if (root.ABBus && ABBus.on && !boot.bound) { boot.bound = true; ABBus.on("combat:killed", onKilled); ABBus.on("combat:killed", statusKilled); }
  }
  boot();
  if (root.document) { document.addEventListener("DOMContentLoaded", boot); }
  var tries = 0, iv = setInterval(function () { boot(); if (++tries > 40) clearInterval(iv); }, 250);

  root.ABTreeElem = { barbedRetaliate: barbedRetaliate, extraStatus: extraStatus, bleedDef: bleedDef, status: STATUS, mark: mark, hasStatus: has, addStacks: addStacks, applyStatus: applyStatus, statusStacks: stacks, stackDmg: stackDmg, beforeHit: beforeHit, afterHit: afterHit, statusTick: statusTick, hitMatches: hitMatches, packetSwap: packetSwap, mods: mods, buffMods: buffMods, swapSkill: swapSkill, swapTree: swapTree, swappedHtml: swappedHtml, oldGearElement: oldGearElement, cfg: cfg, on: on, elements: ELS, nativeOf: nativeOf, currentOf: currentOf, swapOfTree: swapOfTree, setElement: setElement, heroTrees: heroTrees,
    dropChance: dropChance, onKilled: onKilled, count: count, addMat: addMat, mat: mat, label: label, stats: stats, boot: boot, tabHtml: tabHtml };
})(typeof window !== "undefined" ? window : self);
