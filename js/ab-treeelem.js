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
        }
        return o;
      } catch (err) { stats.err++; stats.lastErr = String(err && err.message || err); return parts; }
    };
    E.__r429 = true; return true;
  }
  var CHIP = { phys: "Physical", fire: "Fire", cold: "Cold", light: "Lightning", poison: "Poison" };
  function hookTip() {
    var K = root.ABSkillTip; if (!K || typeof K.body !== "function" || K.__r429) return false;
    var orig = K.body;
    K.body = function (ctx) {
      var html = orig.apply(this, arguments);
      try {
        var s = S(), p = s && s.player, d = ctx && ctx.d; if (!on() || !p || !d || !elemMap(p)) return html;
        var t = treeForSkill(p, d.id), sw = swapOfTree(p, t); if (!sw) return html;
        var parts = K.partsOf ? K.partsOf(ctx.e || s, d, ctx.shown || ctx.rank || 1) : null;
        var fromL = CHIP[sw.from], toL = CHIP[sw.to];
        if (parts && parts._r429) {
          var re = new RegExp('<span class="sk-chip([^"]*)" data-k="' + fromL + '"><i>([^<]*)</i><b>([^<]*)</b>', "g");
          var hasTo = html.indexOf('data-k="' + toL + '"') >= 0;
          if (sw.from === "phys") {
            html = html.replace(/(<div class="sk-chips">)/, '$1<span class="sk-chip" data-k="' + toL + '" data-r429="1"><i>' + toL + '</i><b>' + fmtRange(parts[sw.to]) + "</b></span>");
          } else if (hasTo) {
            html = html.replace(re, "");
          } else {
            html = html.replace(re, function (m, cls, lab, val) { return '<span class="sk-chip' + cls + '" data-k="' + toL + '" data-r429="1"><i>' + toL + "</i><b>" + fmtRange(parts[sw.to]) + "</b>"; });
          }
        }
        html += '<p class="sk-note t2" data-r429="elem">' + esc(t.name) + " is now " + label(sw.to) + " (element swap). " + label(sw.to) + " damage bonuses and resistance apply.</p>";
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
    var p = e && e.player, sh = e && e.sheet; if (!on() || !p || !sh || !elemMap(p)) { if (sh) sh._r429rimePhys = 0; return; }
    var sw = swapOfTree(p, T().treeDef("tide"));
    var rk = rankOf(e, "rime");
    sh._r429rimePhys = 0;
    if (!sw || !(rk > 0) || sw.from !== "cold") return;
    var fl = passiveFlat("rime", rk);
    sh.coldMin = Math.max(0, (sh.coldMin || 0) - fl[0]);
    sh.coldMax = Math.max(0, (sh.coldMax || 0) - fl[1]);
    sh.treeColdFlat = Math.max(0, (sh.treeColdFlat || 0) - (fl[0] + fl[1]) / 2);
    if (sw.to === "phys") { sh._r429rimePhys = (fl[0] + fl[1]) / 2; return; }
    sh[sw.to + "Min"] = (sh[sw.to + "Min"] || 0) + fl[0];
    sh[sw.to + "Max"] = (sh[sw.to + "Max"] || 0) + fl[1];
    var tk = treeKey(sw.to); if (tk) sh[tk] = (sh[tk] || 0) + (fl[0] + fl[1]) / 2;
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
    var p = e && e.player; if (!on() || !p || !elemMap(p) || !a || a.source !== "player") return;
    var sw = swapOfTree(p, T().treeDef("ember")); if (!sw || sw.from !== "fire") return;
    if (!(rankOf(e, "heart_of_the_sunken_kiln") > 0)) return;
    var to = sw.to, sh = e.sheet; if (!sh) return;
    if (a.fireCritMult && to !== "phys") {
      var want = a.fireCritMult, prev = sh.critMult;
      if (!(prev >= want)) {
        sh.critMult = want;
        laterRestore(function () { sh.critMult = prev; });
      }
    }
    var ign = +a.fireResIgnore || 0;
    if (ign > 0 && target && target.resist && to !== "phys") {
      var key = to === "light" ? "lightning" : to;
      var prevR = target.resist[key] || 0;
      target.resist[key] = prevR - ign;
      laterRestore(function () { target.resist[key] = prevR; });
    }
  }
  function rimePhysHit(e, target, a) {
    var sh = e && e.sheet, p = e && e.player; if (!sh || !(sh._r429rimePhys > 0) || !a || a.source !== "player") return;
    var sid = a.skill || (T() && T().curSkill) || null; if (!sid) return;
    var t = treeForSkill(p, sid); if (!t || (t.id !== "tide" && t.crownOf !== "tide")) return;
    if (a.phys > 0 || a._r429 === "phys" || a._r429cast === "phys") a.phys = (+a.phys || 0) + sh._r429rimePhys;
  }

  function boot() {
    hookPre(); hookWrap(); hookApply(); hookEst(); hookTip(); hookRecalc(); register();
    if (root.ABBus && ABBus.on && !boot.bound) { boot.bound = true; ABBus.on("combat:killed", onKilled); }
  }
  boot();
  if (root.document) { document.addEventListener("DOMContentLoaded", boot); }
  var tries = 0, iv = setInterval(function () { boot(); if (++tries > 40) clearInterval(iv); }, 250);

  root.ABTreeElem = { oldGearElement: oldGearElement, cfg: cfg, on: on, elements: ELS, nativeOf: nativeOf, currentOf: currentOf, swapOfTree: swapOfTree, setElement: setElement, heroTrees: heroTrees,
    dropChance: dropChance, onKilled: onKilled, count: count, addMat: addMat, mat: mat, label: label, stats: stats, boot: boot, tabHtml: tabHtml };
})(typeof window !== "undefined" ? window : self);
