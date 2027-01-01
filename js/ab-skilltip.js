// v90e (TTPC-136): skill detail pane, stat help and tree detail window for the Skills / Character panels.
//
// Scott's rule (t1262u / t1263u): a window you open only to LOOK at info must fit the phone screen with no scrolling.
// Only working windows (skill tree, stat points, crafting, stash) may scroll.
//  * body()      builds the skill detail body: one description, number chips (cost, cooldown, damage ...) that show the
//                next-rank change right on the number, short notes, and only the lines of the next rank that change.
//  * after()     runs after every panel render (ABTree.layoutBoard calls it): picks the smallest density level at which
//                the skill pane (or the stat help box) fits with no scroll. Levels trim spacing, redundant tags and notes;
//                they never drop the description, the numbers, the rank line or the spend buttons.
//  * treeHtml()  the tree detail window: 9 nodes in a column with the per-point tree bonus between them, the 41-50 band
//                and the totals. Working-adjacent, so it may scroll; ABPanelScroll keeps its position.
// All numbers and texts live in data/skilltree-ui.json ("tip", "treeDetail"). tests/r90e_tooltips.py is the probe.
(function (root) {
  "use strict";
  var api = {}, CSS_ID = "ab-skilltip-css", CSS_KEY = "";

  function D() { return root.ASHBOUND_DATA || {}; }
  function UI() { return D().skillTreeUi || {}; }
  function C() { return UI().tip || {}; }
  function TD() { return UI().treeDetail || {}; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fill(s, v) { s = String(s || ""); Object.keys(v || {}).forEach(function (k) { s = s.split("{" + k + "}").join(String(v[k])); }); return s; }
  function T(k, v) { return fill((C().text || {})[k], v); }
  function TT(k, v) { return fill((TD().text || {})[k], v); }
  function enabled() { return C().enabled !== false; }
  function tdEnabled() { return TD().enabled !== false; }
  function num(x, d) { x = Number(x); return isFinite(x) ? x : d; }
  function rnd(x) { return Math.round(x * 10) / 10; }

  // ---- line classification ------------------------------------------------------------------------------------------
  var STAT_RE = /^([A-Za-z][A-Za-z' ]{1,24}?)\s+(\u00d7?[+\-]?\d[\d.,]*(?:\s?[\u2013\-]\s?\d[\d.,]*)?(?:%|s)?(?:\s[a-z]+)?)$/;
  var dropRes = null, dropKey = "";
  function dropper() {
    var a = C().dropLines || [], key = a.join("|");
    if (dropRes && dropKey === key) return dropRes;
    dropKey = key; dropRes = a.map(function (s) { try { return new RegExp(s); } catch (e) { return null; } }).filter(Boolean); return dropRes;
  }
  function dropped(l) { var r = dropper(); for (var i = 0; i < r.length; i++) if (r[i].test(l)) return true; return false; }
  function labelOf(l) { var m = (C().labels || {})[l]; return m || l; }
  function parseLines(lines) {
    var stats = [], prose = [];
    (lines || []).forEach(function (raw) {
      var l = String(raw == null ? "" : raw).trim(); if (!l || dropped(l)) return;
      var wm = /^Absorbs (\d+) damage \(([\d.]+)% of max life(, minimum)?\)$/.exec(l);
      if (wm) { stats.push({ k: "Absorbs", label: labelOf("Absorbs"), val: wm[1] + " damage", wardPct: wm[2] + "% of max life" + (wm[3] || "") }); return; }
      var m = l.length <= 34 && !/[.:]$/.test(l) ? STAT_RE.exec(l) : null;
      if (m) stats.push({ k: m[1], label: labelOf(m[1]), val: m[2] }); else prose.push(l);
    });
    return { stats: stats, prose: prose };
  }
  function tmpl(l) { return String(l).replace(/\d+(\.\d+)?/g, "#"); }
  function focusNum(tag) { var m = /([\d.]+)\s*Focus/.exec(tag || ""); return m ? m[1] : null; }

  // ---- v90g: hit headline + scaling kind (strings in data/skill-scaling.json "hit") ---------------------------------------------
  function HS() { return (D().skillScaling || {}).hit || {}; }
  function H(k, v) { return fill(HS()[k], v); }
  function compact(x) {
    x = Math.max(0, Number(x) || 0); var u = HS().units || { k: 1000, M: 1000000 };
    if (x >= u.M) return (x / u.M >= 100 ? Math.round(x / u.M) : Math.round(x / u.M * 10) / 10) + "M";
    if (x >= u.k) return (x / u.k >= 100 ? Math.round(x / u.k) : Math.round(x / u.k * 10) / 10) + "k";
    return String(Math.round(x));
  }
  // ctx for body(): { lo, hi, kind } or null. Uses ABHitEst (index.html), the same Ni / La math the skill casts with.
  function hitCtx(e, d, rank) {
    var est = root.ABHitEst;
    if (est && est.servant && d && d.type === "active" && d.behavior === "summon") { /* v90w: servant hit with the servant multiplier and the core step it gets */
      var sv; try { sv = est.servant(e, d, Math.max(1, rank || 1)); } catch (x) { sv = null; }
      if (!sv || !(sv[1] > 0)) return null;
      var bk = root.ABTree && root.ABTree.basicHitMul ? root.ABTree.basicHitMul(e) : 1, sm = (D().tune || {}).servantDmgMul || 1;
      var so = { lo: compact(sv[0] * bk), hi: compact(sv[1] * bk), kind: H("servant") || "Each servant hit", factors: [{ id: "servant", x: sm }] };
      /* v94b TTPC-252 (Scott t1922u): servants and hirelings inherit the player's Crit Chance and Crit Damage in full. The headline stays the
         non-crit hit (tooltip rule: excludes crits); this line shows the real crit chance and the real crit hit range. */
      var shC = e && e.sheet || {}, cc = Math.max(0, Math.min(100, +shC.crit || 0)), cm = +shC.critMult || 1.5;
      var rnd1 = function (x) { return String(Math.round(x * 10) / 10); };
      so.critLine = "Servants use your Crit: " + rnd1(cc) + "% chance, \u00d7" + (Math.round(cm * 100) / 100) + " damage (crit hit " + compact(sv[0] * bk * cm) + "\u2013" + compact(sv[1] * bk * cm) + ")";
      if (root.ABSummonDef && ABSummonDef.tipLine) { var gl = ABSummonDef.tipLine(d.id, d.params && d.params.minion); if (gl) so.guardLine = gl; } /* r330 TTPC-330: melee servant Rift guard, real numbers from data/summon-defense.json */
      return so;
    }
    if (!est || !d || d.type !== "active" || !(d.usesWeapon || d.damageKind === "spell")) return null;
    var r; try { r = est.skill(e, d, Math.max(1, rank || 1)); } catch (x) { return null; }
    if (!r || !(r[1] > 0)) return null;
    var pr = d.params || {}, T = (D().tune || {}), o = { lo: compact(r[0]), hi: compact(r[1]), kind: "" };
    /* TTPC-307 N-PoisonStackDamageAndRampTooWeak (Scott t2208u): unified poison skills (Needle, Spit, Miasma, Gall Shot ...) deal no direct hit;
       their old poison roll is discarded by ABPoison.add. The headline shows the real per-stack damage per second and duration instead. */
    if (pr.poison && !d.usesWeapon && root.ABPoison && ABPoison.unifiedSkill && ABPoison.unifiedSkill(d) && e && e.player) {
      var ps = ABPoison.stackDps(e) * (ABPoison.lowMul ? ABPoison.lowMul(1) : 1), ns = ABPoison.stacksFor(e, { skill: d.id }), du = ABPoison.duration(e, d.id);
      var pp = est.parts ? est.parts(e, d, Math.max(1, rank || 1)) : null;
      var dLo = pp ? ((pp.fire ? pp.fire[0] : 0) + (pp.cold ? pp.cold[0] : 0) + (pp.light ? pp.light[0] : 0)) : 0;
      var dHi = pp ? ((pp.fire ? pp.fire[1] : 0) + (pp.cold ? pp.cold[1] : 0) + (pp.light ? pp.light[1] : 0)) : 0;
      o.poisonStack = true; o.lo = (ps < 100 ? String(Math.round(ps * 10) / 10) : compact(ps)); o.hi = o.lo; o.stacks = ns; o.dur = fmtS(du);
      var dirTxt = dHi >= 1 ? ("+" + (compact(dLo) === compact(dHi) ? compact(dLo) : compact(dLo) + "–" + compact(dHi)) + " direct elemental hit · ") : "";
      o.kind = dirTxt + "Poison over time: " + ns + " stack" + (ns === 1 ? "" : "s") + " per hit, each lasting " + fmtS(du) + "s. Cannot crit.";
      o.factors = [];
      return o;
    }
    if (d.usesWeapon) {
      var pm = pr.physMult ? pr.physMult[0] + Math.max(0, rank - 1) * (pr.physMult[1] || 0) : 1;
      var csp = T.damageModel === "core" ? (root.ABTree && root.ABTree.coreSkillMul ? root.ABTree.coreSkillMul(e, d) : (T.coreSkillPct && T.coreSkillPct[d.id] > 0 ? T.coreSkillPct[d.id] / 100 : 1)) : 1; /* v90r core + r398 campaign blend */
      var fs = T.weaponSkillFlatMul == null ? 1 : T.weaponSkillFlatMul; /* v90w: the real share of gear fire a weapon skill gets */
      o.kind = H(T.weaponSkillFlatFull ? "weapon" : "weaponNoFire", { pct: Math.round(pm * csp * 100), fire: Math.round(pm * csp * fs * 100) });
    } else {
      var el = pr.fire ? "fire" : pr.cold ? "cold" : pr.light ? "light" : pr.poison ? "poison" : "";
      var sf = T.spellFlatMul == null ? 1 : T.spellFlatMul; /* r403: all gear fire/cold/lightning flat adds to every spell */
      var kn = +T.spellFlatKnee || 0, ab = T.spellFlatAbove == null ? 1 : +T.spellFlatAbove;
      if (kn > 0 && HS().spellKnee) {
        var sh = e && e.sheet || {}, gs = root.abSpellGear || function (g) { return g > kn ? kn + (g - kn) * ab : g; };
        var fLo = 0, fHi = 0, soe = T.spellOffElemShare == null ? 1 : +T.spellOffElemShare;
        var _ecT = sh._elemConv || null;
        ["fire", "cold", "light"].forEach(function (k) {
          var cap = k.charAt(0).toUpperCase() + k.slice(1), tf = +sh["tree" + cap + "Flat"] || 0, mul = (root.ABElemConv ? ABElemConv.isNativeSpell(pr, k, _ecT) : !!pr[k]) ? 1 : soe;
          fLo += Math.max(0, (+sh[k + "Min"] || 0) - tf) * sf * mul; fHi += Math.max(0, (+sh[k + "Max"] || 0) - tf) * sf * mul;
        });
        var uLo = gs(fLo), uHi = gs(fHi), over = fHi > kn;
        var kv = { elem: "elemental", share: Math.round(sf * 100), knee: compact(kn), above: rnd(ab * 100) };
        o.kind = H("spellKnee", kv);
        if (over) { kv.uLo = compact(uLo); kv.uHi = compact(uHi); kv.fLo = compact(fLo); kv.fHi = compact(fHi); o.kind = H(kv.uLo === kv.uHi ? "spellKneeOverOne" : "spellKneeOver", kv); }
      } else o.kind = el ? H("spell", { elem: "elemental", share: Math.round(sf * 100) }) : H("spellNone");
    }
    var _ppC = est.parts ? est.parts(e, d, Math.max(1, rank || 1)) : null;
    if (_ppC && _ppC._elemConv && _ppC._elemConv.converted && root.ABElemConv) {
      var _cNote = ABElemConv.CAPS[_ppC._elemConv.from] + " converted to " + ABElemConv.CAPS[_ppC._elemConv.to];
      o.kind = o.kind ? (o.kind + " \u00b7 " + _cNote) : _cNote;
    }
    o.factors = root.ABTree && root.ABTree.dmgFactors ? root.ABTree.dmgFactors(e, d) : [];
    return o;
  }
  /* v90w (Scott t1468u): every multiplier inside "Hits for", with its real size (data/skill-scaling.json hit.factors) */
  function fx(x) { return "\u00d7" + (Math.round(x * 100) / 100); }
  function factorText(f) {
    var F = HS().factors || {}, t = F[f.id]; if (t == null) return "";
    if (f.id === "tree" && f.band && Math.abs(f.band - 1) > 0.001 && F.treeBand != null) t = F.treeBand;
    return fill(t, { x: fx(f.x), band: fx(f.band || 1), name: f.name || "", pct: (f.id === "poolItem" || f.id === "poolNear") ? Math.round((f.x - 1) * 1000) / 10 : Math.round(f.x * 100), now: f.now != null ? Math.round(f.now) : "", full: f.full != null ? Math.round(f.full) : "", at: f.at != null ? Math.round(f.at) : "" });
  }
  /* v90w r97: conditional bonuses (Ashen slot powers) are not in Hits for; each is labeled with its real size */
  function condText(f) {
    var C = HS().cond || {}, sp = f.spec || {}, w = C[f.type] != null ? C[f.type] : (C._default || "{name}");
    var when = fill(w, { name: f.name || "", nearTiles: sp.nearTiles != null ? sp.nearTiles : 1.8, farTiles: sp.farTiles != null ? sp.farTiles : 5, hpPct: sp.hpPct != null ? sp.hpPct : 80, windowSec: sp.windowSec != null ? sp.windowSec : 3, max: f.maxPct != null ? Math.round(f.maxPct) : "" });
    return fill(C.item || "{when} +{pct}%", { when: when, pct: Math.round(f.pct * 10) / 10 });
  }
  function factorsHtml(h) {
    if (!h || !h.factors || !h.factors.length) return "";
    var parts = h.factors.filter(function (f) { return !f.cond; }).map(factorText).filter(Boolean);
    var conds = h.factors.filter(function (f) { return f.cond; }).map(condText).filter(Boolean);
    if (!parts.length && !conds.length) return "";
    var F = HS().factors || {}, C = HS().cond || {};
    var t = parts.length ? fill(F.head || "{list}", { list: parts.join(" \u00b7 ") }) : "";
    if (conds.length) t += (t ? " " : "") + fill(C.head || "Not in it: {list}", { list: conds.join(", ") });
    return '<p class="sk-math">' + esc(t) + "</p>";
  }
  function fmtS(x) { return String(Math.round((Number(x) || 0) * 10) / 10); }
  function hitHtml(h) {
    if (!h) return "";
    if (h.poisonStack) return '<div class="sk-hit sk-poison"><b>' + esc("Poison at 1 stack: " + h.lo + " damage per second") + "</b>" + (h.kind ? "<span>" + esc(h.kind) + "</span>" : "") + "</div>";
    var head = h.lo === h.hi ? H("headlineOne", { lo: h.lo }) : H("headline", { lo: h.lo, hi: h.hi });
    return '<div class="sk-hit"><b>' + esc(head) + "</b>" + (h.kind ? "<span>" + esc(h.kind) + "</span>" : "") + (h.critLine ? '<span class="sk-minion-crit">' + esc(h.critLine) + "</span>" : "") + (h.guardLine ? '<span class="sk-minion-guard">' + esc(h.guardLine) + "</span>" : "") + "</div>" + factorsHtml(h);
  }
  /* v90w: the "Weapon damage" chip shows the skill's real weapon % (core-only skill %, tune.coreSkillPct), the same number as the kind line */
  function applyPctChips(chips, d, e) {
    var T = (D().tune || {}), csp = d && T.damageModel === "core" ? (root.ABTree && root.ABTree.coreSkillMul ? root.ABTree.coreSkillMul(e, d) : (T.coreSkillPct && T.coreSkillPct[d.id] > 0 ? T.coreSkillPct[d.id] / 100 : 1)) : 1;
    if (csp === 1) return chips;
    (chips || []).forEach(function (c) { if (c.k === "Weapon damage") c.val = String(c.val).replace(/\d+(?:\.\d+)?/g, function (n) { return String(Math.round(+n * csp)); }); });
    return chips;
  }
  function rangeVal(lo, hi) {
    var a = compact(lo), b = compact(hi);
    return a === b ? H("elemChipOne", { lo: a }) : H("elemChip", { lo: a, hi: b });
  }
  // Rewrite Fire / Cold / Shock / Poison chips to the real element after every multiplier (ABHitEst.parts).
  // other is the paired rank's raw range, used so a next-rank arrow still shows when compact strings would collide.
  function elemVal(parts, key, other) {
    var r = parts && parts[key]; if (!r || !(r[1] > 0)) return null;
    var v = rangeVal(r[0], r[1]);
    if (other && other[1] > 0 && v === rangeVal(other[0], other[1]) && (r[0] !== other[0] || r[1] !== other[1])) {
      v = H("elemChip", { lo: String(Math.round(r[0])), hi: String(Math.round(r[1])) });
    }
    return v;
  }
  function applyElemChips(chips, parts, otherParts) {
    var map = HS().elemKeys || { Fire: "fire", Cold: "cold", Poison: "poison", Shock: "light", Lightning: "light" };
    var ec = parts && parts._elemConv && parts._elemConv.converted ? parts._elemConv : null;
    var toLabel = ec && root.ABElemConv ? ABElemConv.CAPS[ec.to] : null;
    var hasToChip = ec ? (chips || []).some(function (c) { return map[c.k] === ec.to; }) : false;
    var drop = [];
    (chips || []).forEach(function (c, idx) {
      var k = map[c.k]; if (!k) return;
      if (ec && k === ec.from) {
        if (hasToChip) { drop.push(idx); return; }
        c.k = toLabel || c.k; c.label = toLabel || c.label;
        var cv = elemVal(parts, ec.to, otherParts && otherParts[ec.to]);
        if (cv) c.val = cv;
        return;
      }
      var v = elemVal(parts, k, otherParts && otherParts[k]);
      if (k === "poison" && parts && parts.__poisonStack) v = parts.__poisonStack; /* TTPC-307: real per-stack DPS */
      if (v) c.val = v;
    });
    for (var di = drop.length - 1; di >= 0; di--) chips.splice(drop[di], 1);
    return chips;
  }
  function partsOf(e, d, rank) {
    var est = root.ABHitEst;
    if (!est || !est.parts || !e || !d) return null;
    try { return est.parts(e, d, Math.max(1, rank || 1)); } catch (x) { return null; }
  }

  // ---- skill detail body -----------------------------------------------------------------------------------------------
  // ctx: d, p, unlocked, rank, shown, nextRank (0 = none), nextIn (points), curLines, nextLines (rankLines, scale lines removed),
  //      genLines, scaleLines, sigLine, ultLine, paceBlock, gTag, gTagNext, cd, cdNext, node, tree, pts, isGen
  function chipList(side, ctx) {
    var out = [], ps = parseLines(side.lines);
    var f = focusNum(side.gTag);
    /* v91z: a worn class weapon / unique can change what the skill costs (ABTtpc.costMul): 0 = pays current life instead (Unspent Cut, Ember Tithe), else a Focus multiplier (The Unrung) */
    var A0 = root.ASHBOUND && root.ASHBOUND.state, cm = (!ctx.isGen && ctx.d && A0 && root.ABTtpc && ABTtpc.costMul) ? ABTtpc.costMul(A0, ctx.d.id) : 1;
    var lc0 = cm === 0 && ABTtpc.lifeCostOf ? ABTtpc.lifeCostOf(A0.player) : null;
    if (lc0) { out.push({ k: "Focus", label: T("costLabel"), val: T("lifeCostCurrent", { n: lc0.pct }) || (lc0.pct + "% current life") }); f = null; }
    else if (cm !== 1 && f != null) f = Math.round(+f * cm * 10) / 10;
    /* v90p: a skill that costs only life (no Focus, params.lifePct, e.g. Blood for Iron) shows its life price instead of "0 Focus" */
    var lp = ctx.d && ctx.d.params && ctx.d.params.lifePct, lifeOnly = (f == null || +f === 0) && !ctx.isGen && lp > 0; /* v91r: a flat-0 spender shows no number in its tag, so f is null */
    if (lc0) { /* shown above */ }
    else if (lifeOnly) out.push({ k: "Focus", label: T("costLabel"), val: T("lifeCost", { n: lp }) || (lp + "% life") });
    else if (f != null && (ctx.isGen || +f !== 0)) out.push({ k: "Focus", label: T(ctx.isGen ? "focusLabel" : "costLabel"), val: ctx.isGen ? T("focusGen", { n: f }) : f + " " + T("focusLabel") }); /* v91d: a zero cost says nothing, so no "Cost 0 Focus" chip */
    var hasCd = false;
    ps.stats.forEach(function (s) {
      if (f != null && (s.k === "Mana" || s.k === "Focus")) return; // Focus replaces the old mana line (v91g: the line now reads "Focus N")
      if ((s.k === "Mana" || s.k === "Focus") && ctx.isGen && /^0(\.0+)?$/.test(s.val)) return; // "Mana 0" says nothing
      if (s.k === "Cooldown") hasCd = true;
      out.push(s.wardPct ? { k: s.k, label: s.label, val: s.val, wardPct: s.wardPct } : { k: s.k, label: s.label, val: s.val });
    });
    if (!hasCd && side.cd) out.splice(f != null ? 1 : 0, 0, { k: "Cooldown", label: T("cooldownLabel"), val: side.cd + "s" });
    return { chips: out, prose: ps.prose };
  }
  function order(chips) {
    var rank = { Focus: 0, Mana: 0, Cooldown: 1, "Weapon damage": 2 };
    return chips.map(function (c, i) { return { c: c, i: i }; }).sort(function (a, b) {
      var ra = rank[a.c.k] == null ? 9 : rank[a.c.k], rb = rank[b.c.k] == null ? 9 : rank[b.c.k]; return ra - rb || a.i - b.i; }).map(function (x) { return x.c; });
  }
  // v91d tip audit: numbers in skill text come from data, never typed into the sentence. fillParams (ab-skilltree.js) fills {param}; the rest are filled here:
  //   {perRank.defense}  / {perRank.defense@now}   the per-rank stat of params.perRank, and that times the rank shown
  //   {sig.sec} {sig.max} {sig.maxWith} {sig.leech} {sig.mana} {sig.name} {sig.pct}   the skill's own tree mark (maxWith = max + this skill's sigBoost.stacks)
  //   {sigBoost.sec}     any nested param path (arrays: [lo,hi] shows "lo-hi", [base,step] is NOT scaled here, use {name} for that)
  //   {up.pull}          data/skilltrees-<class>.json upgrades[skill id]
  //   {num.slowPct}      data/skilltree-ui.json tip.numbers (game constants that live in code: foe slow, last-stand i-frames, dash i-frames)
  function tokNum(v, mul) {
    function one(x) { x = Number(x) * (mul || 1); return String(Math.round(x * 100) / 100); }
    if (Array.isArray(v)) return v.length > 1 && one(v[0]) !== one(v[1]) ? one(v[0]) + "\u2013" + one(v[1]) : one(v[0]);
    return one(v);
  }
  function tokPath(o, path) { var a = String(path).split("."); for (var i = 0; i < a.length && o != null; i++) o = o[a[i]]; return o; }
  function tokLine(ctx, line, rank) {
    if (typeof line !== "string" || line.indexOf("{") < 0 || !ctx.d) return line;
    var d = ctx.d, pr = d.params || {}, sg = (ctx.tree && ctx.tree.sig) || {};
    var dmgTot = null;
    if (line.indexOf("{dmg") >= 0) {
      var pe = partsOf(ctx.e, d, Math.max(1, rank || 1));
      dmgTot = pe && (pe.total && pe.total[1] > 0 ? pe.total : pe.light && pe.light[1] > 0 ? pe.light : null);
    }
    return line.replace(/\{dmg(?:\.([A-Za-z0-9_]+))?\}/g, function (m, key) {
      if (!key) return dmgTot ? rangeVal(dmgTot[0], dmgTot[1]) : m;
      var pct = pr[key];
      if (Array.isArray(pct)) pct = (pct[0] || 0) + Math.max(0, (rank || 1) - 1) * (pct[1] || 0);
      if (typeof pct !== "number") return m;
      return dmgTot ? rangeVal(dmgTot[0] * pct / 100, dmgTot[1] * pct / 100) : (pct + "% damage");
    }).replace(/\{([A-Za-z][A-Za-z0-9]*)\.([A-Za-z0-9_.]+?)(@now)?\}/g /* r422: namespaces may carry digits */, function (m, ns, path, now) {
      var v;
      if (ns === "sig") { v = path === "maxWith" ? (sg.max || 3) + ((pr.sigBoost && pr.sigBoost.stacks) || 0) : sg[path]; if (path === "leech" && typeof v === "number" && root.ABSustain && ABSustain.nonFlaskHealMult) { var _v466 = v * ABSustain.nonFlaskHealMult(); v = Math.round(_v466 * 100) / 100; if (_v466 > 0 && v === 0) v = Math.round(_v466 * 10000) / 10000; } /* r466 */ }
      else if (ns === "num") v = (C().numbers || {})[path];
      else if (ns === "up") { var all = ((D().skillTreesByClass || {})[ctx.p && ctx.p.classId] || {}).upgrades || {}; v = tokPath(all[d.id] || {}, path); }
      else v = tokPath(pr[ns], path);
      return v == null || typeof v === "object" && !Array.isArray(v) ? m : typeof v === "string" ? v : tokNum(v, now ? Math.max(0, rank || 0) : 1);
    }).replace(/\{([A-Za-z0-9_]+)(%?)\}/g, function (m, k, pc) { /* plain {param} left unfilled (skills.json skills do not go through fillParams): same rule as fillParams, [base, step] scales with the rank shown */
      var v = pr[k]; if (v == null) return m;
      if (Array.isArray(v)) v = (v[0] || 0) + Math.max(0, (rank || 1) - 1) * (v[1] || 0);
      if (typeof v !== "number") return m;
      if (/^(healPercent|rallyHealPct)$/.test(k) && root.ABSustain && ABSustain.nonFlaskHealMult) v = v * ABSustain.nonFlaskHealMult(); /* r463 N-GlobalHealCut */
      return String(Math.round((pc ? v * 100 : v) * 10) / 10);
    });
  }
  function tokLines(ctx, ls, rank) { return (ls || []).map(function (l) { return tokLine(ctx, l, rank); }); }
  function coreLines(ctx, ls) { var t = root.ABTree; return (ls && t && t.coreText && ctx.d) ? ls.map(function (l) { return t.coreText(ctx.d.id, l); }) : ls; }
  function body(ctx) {
    ctx.curLines = tokLines(ctx, coreLines(ctx, ctx.curLines), ctx.shown); ctx.nextLines = tokLines(ctx, coreLines(ctx, ctx.nextLines), ctx.nextRank); /* v90r core: payoff numbers from tune; v91d: data tokens */
    var cur = chipList({ lines: ctx.curLines, gTag: ctx.gTag, cd: ctx.cd }, ctx);
    var nxt = ctx.nextRank ? chipList({ lines: ctx.nextLines, gTag: ctx.gTagNext, cd: ctx.cdNext }, ctx) : null;
    if (ctx.unlocked) {
      var pe = partsOf(ctx.e, ctx.d, ctx.shown), pn = nxt ? partsOf(ctx.e, ctx.d, ctx.nextRank) : null;
      if (ctx.hit && ctx.hit.poisonStack) { if (pe) pe = Object.assign({}, pe, { __poisonStack: ctx.hit.lo + "/s per stack" }); if (pn) pn = Object.assign({}, pn, { __poisonStack: ctx.hit.lo + "/s per stack" }); }
      applyElemChips(cur.chips, pe, pn); if (nxt) applyElemChips(nxt.chips, pn, pe);
      applyPctChips(cur.chips, ctx.d, ctx.e); if (nxt) applyPctChips(nxt.chips, ctx.d, ctx.e);
      if (ctx.hit && (ctx.hit.factors || []).some(function (f) { return f.id === "impact"; })) { /* v90w: the Includes line already shows the spender impact */
        cur.chips = cur.chips.filter(function (c) { return c.k !== "Impact"; }); if (nxt) nxt.chips = nxt.chips.filter(function (c) { return c.k !== "Impact"; }); }
    }
    var arrow = T("arrow");
    // notes: description first, then numbered notes (tier 2), then notes without numbers (tier 3)
    var prose = cur.prose.slice(), desc = prose.shift() || "";
    var notes = prose.concat((ctx.scaleLines || []).filter(function (x) { return !dropped(x); }));
    var seen = {}; notes = notes.filter(function (l) { if (seen[l]) return false; seen[l] = 1; return true; });
    var chain = [], gp = parseLines(ctx.genLines);
    gp.stats.forEach(function (st) { if (!cur.chips.some(function (c) { return c.k === st.k; })) { cur.chips.push({ k: st.k, label: st.label, val: st.val }); if (nxt) { var gn = parseLines(ctx.genLinesNext).stats.filter(function (x) { return x.k === st.k; })[0]; if (gn) nxt.chips.push({ k: gn.k, label: gn.label, val: gn.val }); } } });
    gp.prose.forEach(function (l) { if (!seen[l]) { seen[l] = 1; chain.push(l); } });
    var chips = order(cur.chips).map(function (c) {
      var n = nxt && nxt.chips.filter(function (x) { return x.k === c.k; })[0];
      var delta = n && n.val !== c.val ? '<em class="sk-d">' + esc(arrow + " " + n.val) + "</em>" : "";
      if (c.wardPct) delta += ' <span class="sk-ward-pct">(' + esc(c.wardPct) + ')</span>';
      return '<span class="sk-chip' + (delta ? " has-d" : "") + '" data-k="' + esc(c.k) + '"><i>' + esc(c.label) + "</i><b>" + esc(c.val) + "</b>" + delta + "</span>";
    }).join("");
    var scaleSet = {}; (ctx.scaleLines || []).forEach(function (l) { scaleSet[l] = 1; });
    var chainSet = {}; chain.forEach(function (l) { chainSet[l] = 1; });
    var notesHtml = chain.concat(notes).map(function (l) { var tier = /\d/.test(l) ? 2 : 3, hp = chainSet[l] ? 1 : scaleSet[l] ? 3 : 2; return '<p class="sk-note t' + tier + '" data-hp="' + hp + '">' + esc(l) + "</p>"; }).join("");
    // next rank: only the prose lines that change
    var up = "";
    if (nxt) {
      var curT = {}; cur.prose.forEach(function (l) { curT[l] = 1; });
      var chg = nxt.prose.filter(function (l) { return !curT[l]; });
      if (chg.length) up = '<div class="sk-up"><h4>' + esc(T("rankUp", { next: ctx.nextRank })) + "</h4>" + chg.map(function (l) { return "<p>" + esc(l) + "</p>"; }).join("") + "</div>";
    }
    var rankLine;
    if (!ctx.unlocked) rankLine = T("locked", { at: ctx.node.at, tree: ctx.tree.name, points: ctx.node.at === 1 ? T("points") : T("pointsPlural") });
    else {
      rankLine = T("rankNow", { rank: ctx.rank });
      if (ctx.nextRank) rankLine += " \u00b7 " + (ctx.nextIn > 0 ? T("rankNext", { next: ctx.nextRank, n: ctx.nextIn, points: ctx.nextIn === 1 ? T("points") : T("pointsPlural") }) : T("rankNextGear", { next: ctx.nextRank }));
      else rankLine += " \u00b7 " + T("rankMax");
    }
    var ult = ctx.ultLine ? '<p class="sk-ult">' + esc(ctx.ultLine) + "</p>" : "";
    return '<p class="sk-rank ' + (ctx.unlocked ? "is-on" : "is-locked") + '">' + esc(rankLine) + "</p>" +
      (ctx.paceBlock || "") +
      (desc ? '<p class="sk-desc">' + esc(desc) + "</p>" : "") +
      /* r453 (Scott t2562u): the whole description reads top to bottom before the number boxes. Notes (including lines later
         reworks appended) and the tree mark line used to sit below the chips. The notes box is always present so lines that
         element swaps add to it later also land above the numbers. */
      (notesHtml ? '<div class="sk-notes sk-notes-top">' + notesHtml + "</div>" : '<div class="sk-notes sk-notes-top"></div>') +
      (ctx.sigLine ? '<p class="sk-sig">' + esc(ctx.sigLine) + "</p>" : "") +
      hitHtml(ctx.hit) +
      (chips ? '<div class="sk-chips">' + chips + "</div>" : "") +
      up + ult;
  }

  // The Add-to-chain row from js/ab-genspend.js, folded into a compact button at the right of the head (same data-act, full text kept in aria-label).
  function chainHtml(html) {
    if (!html) return "";
    var m = /<button([^>]*)>([^<]*)<\/button>/.exec(html); if (!m) return html;
    var attrs = m[1], inChain = !/\bprimary\b/.test(attrs), full = m[2];
    attrs = attrs.replace(/class="[^"]*"/, 'class="btn sk-chain' + (inChain ? "" : " primary") + '"');
    return '<button' + attrs + ' aria-label="' + esc(full) + '" title="' + esc(full) + '">' + esc(T(inChain ? "chainInShort" : "chainAddShort")) + "</button>";
  }

  // ---- CSS (numbers from data/skilltree-ui.json tip) ---------------------------------------------------------
  function css() {
    if (typeof document === "undefined" || !document.head) return;
    var c = C(), ty = c.type || {}, lv = c.levels || {}, key = JSON.stringify([ty, lv, c.hideDodgeWhilePanel]);
    var cur = document.getElementById(CSS_ID);
    if (cur && CSS_KEY === key) return;
    CSS_KEY = key;
    var q = "#panel #detail.sk-detail", o = [];
    o.push(q + " [data-sk-hid]{display:none !important}");
    /* TTPC-307: compression steps used instead of hiding notes (data-sk-cx 1..4) */
    var CX = { 1: [10, 1.12, 1, 2], 2: [9.5, 1.08, 1, 1], 3: [9, 1.05, 0, 1], 4: [8.5, 1.02, 0, 0], 5: [8, 1.0, 0, 0], 6: [7.5, 1.0, 0, 0] };
    var CXO = [];
    Object.keys(CX).forEach(function (k) { var c = CX[k], a = q + '[data-sk-cx="' + k + '"]';
      CXO.push(a + " .sk-desc," + a + " .sk-note," + a + " .sk-up p," + a + " .sk-up h4," + a + " .sk-rank," + a + " .sk-sig," + a + " .sk-math," + a + " .sk-hit span{font-size:" + c[0] + "px !important;line-height:" + c[1] + " !important}");
      CXO.push(a + " .sk-note{margin:0 0 " + c[3] + "px !important}" + a + " .sk-desc," + a + " .sk-notes," + a + " .sk-hit," + a + " .sk-chips," + a + " .sk-up{margin-top:" + c[2] + "px !important;margin-bottom:" + c[2] + "px !important}");
      CXO.push(a + " .sk-chip{padding:0 4px !important}" + a + " .sk-chip b{font-size:" + Math.max(10, c[0] + 1) + "px !important}" + a + " .detail-scroll{padding-top:" + c[2] + "px !important;padding-bottom:" + c[2] + "px !important;gap:" + c[2] + "px !important}");
    });
    ["5","6"].forEach(function (k) { var a = q + '[data-sk-cx="' + k + '"]';
      CXO.push(a + " .sk-hit b{font-size:" + (k === "5" ? 11 : 10.5) + "px !important;line-height:1.05 !important}");
      CXO.push(a + " .sk-chip{padding:0 3px !important}" + a + " .sk-chip b{font-size:9.5px !important}" + a + " .sk-chip i{font-size:8px !important}");
      CXO.push(a + " .sk-head{margin-bottom:1px !important}");
    });
    CXO.push(q + '[data-sk-fit="scroll"] .detail-scroll{overflow-y:auto !important}');
    var dp = num(ty.descPx, 12), lp = num(ty.chipLabelPx, 9.5), vp = num(ty.chipValuePx, 13), np = num(ty.notePx, 11), xp = num(ty.deltaPx, 11.5);
    o.push(q + " .tt-tip-wrap{flex:1 1 0;min-height:0}");
    o.push(q + " .tt-tip-fade{display:none !important}");
    o.push(q + " .sk-tip{display:block;gap:0;padding:0 2px 0 0;overflow-x:hidden}");
    o.push(q + " .sk-rank{margin:0 0 3px;font-size:" + np + "px;line-height:1.2;font-weight:700}");
    o.push(q + " .sk-rank.is-on{color:#8fe3a0}" + q + " .sk-rank.is-locked{color:#c9b98f}");
    o.push(q + " .sk-desc{margin:0 0 4px;font-size:" + dp + "px;line-height:var(--sk-lh,1.25);color:var(--text,#e8dccb)}");
    o.push(q + " .sk-hit{margin:0 0 4px;line-height:1.2}" + q + " .sk-hit b{display:block;font-size:" + num(ty.hitPx, 14) + "px;color:#ffd98a;font-weight:800}" + q + " .sk-hit span{display:block;font-size:" + num(ty.kindPx, 10.5) + "px;color:#b9d6a8}" + q + " .sk-math{margin:-2px 0 4px;font-size:" + num(ty.mathPx, 10.5) + "px;line-height:1.25;color:#d9c9a8}");
    o.push(q + " .sk-chips{display:flex;flex-wrap:wrap;gap:var(--sk-gap,4px) 5px;margin:0 0 4px}");
    o.push(q + " .sk-chip{display:inline-flex;align-items:baseline;gap:4px;padding:2px 6px;border:1px solid rgba(232,168,92,.28);border-radius:5px;background:rgba(0,0,0,.28);max-width:100%;font-size:" + dp + "px}");
    o.push(q + " .sk-chip i{font-style:normal;font-size:" + lp + "px;color:var(--muted,#b3a58f);letter-spacing:.02em}");
    o.push(q + " .sk-chip b{font-size:" + vp + "px;color:#ffe3b0;font-weight:800}");
    o.push(q + " .sk-chip[data-k=\'Absorbs\']{flex-wrap:wrap}" + q.slice(1) + " .sk-chip[data-k=\'Absorbs\'] b," + q.slice(1) + " .sk-chip[data-k=\'Absorbs\'] .sk-d{white-space:nowrap}"); /* r392: "83 damage" stays on one line */
    o.push(q + " .sk-chip .sk-d{font-style:normal;font-size:" + xp + "px;color:#8fe3a0;font-weight:700}");
    o.push(q + " .sk-sig{margin:0 0 3px;font-size:" + np + "px;line-height:1.2;color:#e8c36a}");
    o.push(q + " .sk-note{margin:0 0 3px !important;font-size:" + np + "px !important;line-height:var(--sk-lh,1.22) !important;color:var(--text-dim,#cdbfa9)}");
    o.push(q + " .sk-up{margin:3px 0 0;padding-top:3px;border-top:1px solid rgba(232,168,92,.2)}");
    o.push(q + " .sk-up h4{margin:0 0 1px !important;font-size:" + np + "px !important;color:#7dff9a}");
    o.push(q + " .sk-up p{margin:0 0 2px;font-size:" + np + "px;line-height:1.2;color:#cfeccf}");
    o.push(q + " .sk-ult{margin:3px 0 0;font-size:" + np + "px;line-height:1.2;color:#ffd27a}");
    o.push(q + " .sk-tip .tt-pace{margin:0 0 4px}");
    // head: icon left, name + meta right, chain row full width
    o.push(q + " .sk-head{display:grid;grid-template-columns:40px minmax(0,1fr) auto;grid-auto-rows:auto;column-gap:6px;row-gap:var(--sk-hgap,2px);align-items:center;margin:0 0 3px;padding:0;min-height:0}");
    o.push(q + " .sk-head .tt-dico{grid-row:1/3;grid-column:1;margin:0;width:40px;height:40px}");
    o.push(q + " .sk-head > .sk-chain{grid-column:3;grid-row:1/3;align-self:center;min-width:58px;min-height:44px;padding:2px 6px;font-size:11px;line-height:1.1;white-space:normal}");
    o.push(q + " .sk-head > strong{grid-column:2;grid-row:1;font-size:15px;line-height:1.15;margin:0;min-width:0}");
    o.push(q + " .sk-head .tt-head-meta{grid-column:2;grid-row:2;display:flex;flex-wrap:wrap;align-items:center;gap:0 6px;margin:0;line-height:1.15}");
    if (c.hideDodgeWhilePanel !== false) o.push("body.panel-open:has(.tt-wrap) #ab-dodge,body.panel-open:has(#detail.stat-help) #ab-dodge{visibility:hidden !important;pointer-events:none !important}");
    Object.keys(lv).forEach(function (k) {
      var n = +k, L = lv[k]; if (!isFinite(n) || !L || typeof L !== "object") return;
      var s = q + '[data-sk-d]';
      var gte = []; for (var i = n; i <= 9; i++) gte.push(q + '[data-sk-d="' + i + '"]');
      var sel = function (x) { return gte.map(function (g) { return g + " " + x; }).join(","); };
      var self = gte.join(",");
      if (L.gap != null) o.push(self + "{--sk-gap:" + L.gap + "px;--sk-lh:" + (L.lineHeight || 1.2) + ";--sk-hgap:" + (L.headGap == null ? 1 : L.headGap) + "px}");
      if (L.hideTier) o.push(sel(".sk-note.t" + L.hideTier) + "," + sel(".sk-scale-gone") + "{display:none !important}");
      /* v93z (Scott t1760u-t1764u): never hide .ab-scale-tag (keeps Energy tag visible & prevents flash) */
      if (L.hideSig) o.push(sel(".sk-sig") + "{display:none !important}");
      if (L.hideHint) o.push(sel(".tt-toolbar .tt-next") + "{display:none !important}");
      if (L.fontPx) o.push(sel(".sk-desc") + "," + sel(".sk-note") + "," + sel(".sk-up p") + "," + sel(".sk-rank") + "{font-size:" + L.fontPx + "px !important;line-height:1.12 !important}" + sel(".tt-pace p") + "{font-size:" + Math.max(8, L.fontPx - 2) + "px !important;line-height:1.05 !important;margin:0 !important}" + sel(".tt-pace") + "{margin:1px 0 1px !important;padding:1px 4px !important}");
      if (L.mathPx) o.push(sel(".sk-math") + "{font-size:" + L.mathPx + "px !important;line-height:" + (L.mathLineHeight || 1.15) + " !important}");
      if (L.chipPx) o.push(sel(".sk-chip") + "{padding:1px 5px}" + sel(".sk-chip b") + "{font-size:" + L.chipPx + "px}");
    });
    o = o.concat(CXO); /* TTPC-307: compression rules come last so they win over the density levels */
    var el = cur || document.createElement("style"); el.id = CSS_ID; el.textContent = o.join("\n");
    if (!cur) document.head.appendChild(el);
  }

  // ---- fit pass ---------------------------------------------------------------------------------------------------------
  function overflow(det) {
    var sc = det.querySelector(".detail-scroll");
    var a = sc ? sc.scrollHeight - sc.clientHeight : 0, b = det.scrollHeight - det.clientHeight;
    return Math.max(a, b);
  }
  function fitSkill(det) {
    var max = num(C().maxLevel, 4), lv;
    det.removeAttribute("data-sk-hidden");
    det.removeAttribute("data-sk-cx");
    [].forEach.call(det.querySelectorAll("[data-sk-hid]"), function (el) { el.removeAttribute("data-sk-hid"); });
    for (lv = 0; lv <= max; lv++) {
      if (lv) det.setAttribute("data-sk-d", String(lv)); else det.removeAttribute("data-sk-d");
      if (overflow(det) <= 1) { det.setAttribute("data-sk-fit", "1"); return lv; }
    }
    /* TTPC-307 N-SkillTipHidesPoisonBounceLines (Scott t2192u): never hide .sk-note lines on overflow. Compress text, line-height,
       spacing and padding step by step until the pane fits with 0 overflow; if it still cannot fit, allow this view-only pane to
       scroll (scroll position is never reset) rather than dropping a mechanic line. */
    [].forEach.call(det.querySelectorAll("[data-sk-hid]"), function (el) { el.removeAttribute("data-sk-hid"); });
    det.removeAttribute("data-sk-hidden");
    for (var cx = 1; cx <= 6; cx++) {
      det.setAttribute("data-sk-cx", String(cx));
      if (overflow(det) <= 1) { det.setAttribute("data-sk-fit", "1"); return max + cx; }
    }
    det.setAttribute("data-sk-fit", "scroll"); return max + 6;
    det.setAttribute("data-sk-fit", "0"); return max;
  }
  function fitPlain(det) {
    var lv; for (lv = 0; lv <= 2; lv++) {
      if (lv) det.setAttribute("data-sk-d", String(lv)); else det.removeAttribute("data-sk-d");
      if (overflow(det) <= 1) { det.setAttribute("data-sk-fit", "1"); return lv; }
    }
    det.setAttribute("data-sk-fit", "0"); return 2;
  }
  function statHelp(det) {
    var A = root.ASHBOUND, o = A && A.state, key = o && o.ui && o.ui.explain;
    if (!key || !root.ABCharSheet || !root.ABCharSheet.helpHtml) { fitPlain(det); return; }
    var sc = det.querySelector(".detail-scroll");
    if (sc && !det.hasAttribute("data-sh-done")) {
      var h = root.ABCharSheet.helpHtml(o, key);
      if (h) { sc.innerHTML = h; det.setAttribute("data-sh-done", "1"); }
    }
    fitPlain(det);
  }
  function after(rootNode) {
    if (!enabled() || typeof document === "undefined") return;
    var r = rootNode && rootNode.querySelector ? rootNode : document;
    css(); fullCss();
    var det = r.querySelector("#detail.sk-detail");
    if (det) { fitSkill(det); return; }
    var sh = r.querySelector("#detail.stat-help");
    if (sh) { sh.classList.add("sk-statpop"); statHelp(sh); }
  }

  // ---- tree detail window ---------------------------------------------------------------------------------------------
  function T0() { return root.ABTree; }
  function shortAbout(t) {          // first sentence, trimmed (data: treeDetail.aboutMax)
    t = String(t || "").replace(/\s+/g, " ").trim(); if (!t) return "";
    var m = /^(.+?[.!?])(\s|$)/.exec(t), r = m ? m[1] : t, mx = num(TD().aboutMax, 120);
    return r.length > mx ? r.slice(0, mx - 1).replace(/\s+\S*$/, "") + "\u2026" : r;
  }
  function treeHtml(e, ctx) {
    var tr = T0(), p = e.player, t = ctx.tree, pts = ctx.pts, max = ctx.max;
    var between = t.between || {}, dmgPer = num(between.damagePct, 0), areaPer2 = num(between.areaPctPer2, 0), st = between.stats || {};
    var bd = ctx.band || {}, bFrom = bd.from || 41, bTo = bd.to || 50, ult = ctx.ultAt;
    var sep = tr.bandSeparate && tr.bandSeparate();
    function plainOf(x) { return tr.betweenCount(x); }
    function partsFor(n) {          // n plain points -> "+12% damage, +6 Str, +18 attack"
      var a = [];
      if (dmgPer) a.push("+" + rnd(n * dmgPer) + "% " + (between.label || t.name) + " " + TT("damage"));
      Object.keys(st).forEach(function (k) { a.push(tr.statText(k, st[k] * n)); });
      return a.join(", ");
    }
    function eachParts() {
      var a = [];
      if (dmgPer) a.push(TT("eachDamage", { n: rnd(dmgPer) }));
      Object.keys(st).forEach(function (k) { a.push(tr.statText(k, st[k])); });
      return a.join(", ") + (areaPer2 ? "; " + TT("eachArea", { n: rnd(areaPer2) }) : "");
    }
    var rows = [], nodes = t.nodes;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i], d = ctx.skillDef(n.skill) || { name: n.skill, id: n.skill };
      var gearR = (e.sheet && e.sheet.ranks && e.sheet.ranks[n.skill]) || 0, unlocked = pts >= n.at || gearR > 0, rank = unlocked ? (gearR || tr.nodeRank(n, pts)) : 0;
      var state = unlocked ? TT("nodeRank", { rank: rank }) : TT("nodeLocked");
      var nxIn = 0; if (unlocked) { for (var qq = pts + 1; qq <= ult; qq++) { if (tr.nodeRank(n, qq) > tr.nodeRank(n, pts)) { nxIn = qq - pts; break; } } }
      var meta = TT("node", { at: n.at }) + " \u00b7 " + state + (unlocked && nxIn ? " \u00b7 " + TT("nextRankIn", { n: nxIn }) : "") + (!unlocked ? " \u00b7 " + TT("needMore", { n: n.at - pts }) : "");
      var hc = unlocked && ctx.hit ? ctx.hit(e, d, rank) : null;
      var hitTxt = hc ? (hc.lo === hc.hi ? H("headlineOne", { lo: hc.lo }) : H("headline", { lo: hc.lo, hi: hc.hi })) : "";
      var about = shortAbout(root.ABTree && ABTree.coreText ? ABTree.coreText(d.id, d.about) : d.about);
      rows.push('<button type="button" class="stw-node ' + (unlocked ? "st-on" : "st-off") + (n.ultimate ? " is-ult" : "") + '" data-act="tree-detail-pick" data-skill="' + esc(n.skill) + '" data-tree="' + esc(t.id) + '" aria-label="' + esc(d.name + ", " + TT("node", { at: n.at }) + ", " + state) + '">' +
        '<span class="stw-ico">' + ctx.skillIco(d) + "</span>" +
        '<span class="stw-txt"><b>' + esc(d.name) + (n.ultimate ? ' <em class="tt-ult">ULT</em>' : "") + "</b><span class=\"stw-meta\">" + esc(meta) + "</span>" +
        (about ? '<span class="stw-about">' + esc(about) + "</span>" : "") + (hitTxt ? '<span class="stw-hit">' + esc(hitTxt) + "</span>" : "") + "</span></button>");
      var nx = nodes[i + 1];
      if (nx) {
        var a = n.at, b = nx.at, lo = i === 0 && a === 1 ? 0 : a, first = lo === 0 ? 1 : a + 1; // point 1 is a plain point as well as the first unlock
        var plain = plainOf(b - 1) - plainOf(lo), have = Math.max(0, Math.min(plainOf(Math.min(pts, b - 1)) - plainOf(lo), plain));
        if (pts <= lo) have = 0;
        if (plain > 0) {
          rows.push('<div class="stw-between ' + (have >= plain ? "is-full" : have > 0 ? "is-part" : "") + '">' +
            '<p class="stw-bh">' + esc(TT("between", { a: first, b: b - 1, n: plain })) + " \u00b7 " + esc(TT("have", { have: have, n: plain })) + "</p>" +
            '<p class="stw-be">' + esc(TT("each")) + ": " + esc(eachParts()) + "</p>" +
            '<p class="stw-bt">' + esc(TT("total", { n: plain, parts: partsFor(plain) })) + "</p></div>");
        }
      }
    }
    // band 41-50
    var bn = bTo - bFrom + 1, bHave = Math.max(0, Math.min(pts, bTo) - (bFrom - 1)), per = ctx.bandPer;
    var bandRow;
    if (sep) {
      var cap = 1 + bn * per / 100, pl = root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.player, own = pl && pl.tree && pl.tree.pts ? (pl.tree.pts[t.id] || 0) : -1;
      var nowM = own === pts && tr.bandNow ? tr.bandNow(pl, t, pts) : tr.bandMul(pts); /* v90w: the multiplier really used now (tank side band) */
      if (own === pts && tr.bandBorrowed && tr.bandBorrowed(pl, t, pts)) bHave = Math.min(bn, Math.round((nowM - 1) * 100 / per));
      bandRow = '<p class="stw-be">' + esc(TT("bandEach", { per: rnd(per), tree: t.name })) + "</p><p class=\"stw-bt\">" + esc(TT("bandNow", { have: bHave, n: bn, now: ctx.fmtMul(nowM), cap: ctx.fmtMul(cap), b: bTo })) + "</p>";
    } else {
      bandRow = '<p class="stw-be">' + esc(TT("bandEachAdd", { per: rnd(per), tree: t.name })) + "</p><p class=\"stw-bt\">" + esc(TT("bandNowAdd", { have: bHave, n: bn, pct: rnd(bHave * per) })) + "</p>";
    }
    rows.push('<div class="stw-band ' + (bHave > 0 ? "is-part" : "") + '"><p class="stw-bh">' + esc(TT("bandHead", { a: bFrom, b: bTo })) + "</p>" + bandRow + '<p class="stw-note">' + esc(TT("stopNote", { at: ult })) + "</p></div>");
    var fullDmg = tr.damagePct(t, max), fullArea = tr.areaPct(t, max), fullMul = tr.bandMul(max);
    var nowLine = ctx.bonusLine(t, pts);
    var fullLine = "+" + fullDmg + "% " + TT("damage") + (fullArea ? ", +" + fullArea + "% " + TT("area") : "") + (fullMul > 1 ? ", \u00d7" + ctx.fmtMul(fullMul) : "");
    return '<div class="stw-rail"><div class="stw-head"><div class="stw-title"><strong>' + esc(TT("title", { tree: t.name })) + '</strong> <span class="small muted">' + esc(TT("points", { pts: pts, max: max })) + "</span></div>" +
      '<button type="button" class="btn stw-close" data-act="tree-detail-close" aria-label="' + esc(TT("close")) + '">\u00d7</button></div>' + (ctx.toolbar || "") +
      '<div class="stw-sum"><p><span class="muted">' + esc(TT("now")) + ":</span> " + nowLine + '</p><p><span class="muted">' + esc(TT("full")) + ":</span> " + esc(fullLine) + "</p></div></div>" +
      '<div class="tt-tip-wrap stw-main"><div class="detail-scroll stw-list" data-stw="1">' + rows.join("") + "</div></div>";
  }
  function fullCss() {   // v90i: the skills panel runs edge to edge inside the safe area (data/skilltree-ui.json "fullscreen")
    if (typeof document === "undefined" || !document.head || document.getElementById(CSS_ID + "-full")) return;
    var F = (UI().fullscreen) || {}; if (F.enabled === false) return;
    var P = F.panelPad || [3, 4, 3, 4], q = "#panel:has(.tt-wrap)", o = [];
    o.push(q + "{inset:var(--safe-t) var(--safe-r) var(--safe-b) var(--safe-l) !important;padding:" + P.map(function (v) { return num(v, 3) + "px"; }).join(" ") + " !important;gap:" + num(F.gap, 2) + "px !important}");
    if (F.headH) o.push(q + " .panel-head{min-height:0}" + q + " .panel-head h2{font-size:" + num(F.titlePx, 18) + "px}");
    var el = document.createElement("style"); el.id = CSS_ID + "-full"; el.textContent = o.join("\n"); document.head.appendChild(el);
  }
  function treeCss() {
    if (typeof document === "undefined" || !document.head || document.getElementById(CSS_ID + "-tree")) return;
    var px = num(TD().iconPx, 34), q = "#panel #detail.sk-treewin", o = [];
    var FS = TD().fullscreen || {};
    if (FS.enabled !== false) {   // v90i (Scott): the tree window covers the whole panel (edge to edge inside the safe area): left rail = spend buttons + totals, right = the scrolling node list
      var pd = num(FS.pad, 5), rail = num(FS.railPx, 232);
      o.push(q + "{position:absolute !important;grid-area:auto !important;inset:0 !important;z-index:30;display:grid !important;grid-template-columns:" + rail + "px minmax(0,1fr);gap:" + num(FS.gap, 6) + "px;padding:" + pd + "px !important;margin:0 !important;max-height:none !important;box-sizing:border-box;background:" + (FS.bg || "#120c09") + " !important;overflow:hidden}");
      o.push(q + " .stw-rail{display:flex;flex-direction:column;gap:4px;min-width:0;min-height:0;overflow:hidden}");
      o.push(q + " .stw-main{min-width:0;min-height:0;display:flex;flex-direction:column}");
      o.push(q + " .stw-rail .tt-toolbar{display:flex !important;flex-direction:column !important;flex-wrap:nowrap !important;align-items:stretch !important;gap:3px;margin:0 !important;min-height:0 !important}");
      o.push(q + " .stw-rail .tt-points{font-size:12px}" + q + " .stw-rail .tt-points b{font-size:22px}");
      o.push(q + " .stw-rail .tt-spend{display:grid;grid-template-columns:1fr 1fr;gap:4px}");
      o.push(q + " .stw-rail .tt-plus{grid-column:1/3;min-width:0}" + q + " .stw-rail .tt-undo,"+ q + " .stw-rail .hold-respec{min-width:0;min-height:40px}");
      o.push(q + " .stw-rail .tt-next{flex:none;font-size:10.5px}");
      o.push(q + " .stw-rail .stw-sum{font-size:11px;margin-top:auto}");
      o.push(q + " .stw-node{align-items:flex-start}" + q + " .stw-txt{flex:1 1 auto}");
      o.push(q + " .stw-meta{font-size:10.5px}" + q + " .stw-about{font-size:11px !important;color:var(--text,#e8dccb) !important;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}");
      o.push(q + " .stw-hit{font-size:11.5px !important;color:#ffd98a !important;font-weight:800}");
    }
    o.push(q + " .stw-head{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0 0 2px}");
    o.push(q + " .stw-title strong{font-size:16px}");
    o.push(q + " .stw-close{flex:none;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;font-size:22px}");
    o.push(q + " .stw-sum{font-size:11px;line-height:1.25;margin:0 0 3px}" + q + " .stw-sum p{margin:0 0 1px}");
    o.push(q + " .tt-tip-wrap{flex:1 1 0;min-height:0}" + q + " .tt-tip-fade{display:none !important}");
    o.push(q + " .stw-list{display:block;padding:0 3px 8px 0;overflow-y:auto}");
    o.push(q + " .stw-node{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;padding:3px 6px;margin:0;text-align:left;border:1px solid rgba(232,168,92,.3);border-radius:6px;background:rgba(0,0,0,.3);color:inherit;font:inherit}");
    o.push(q + " .stw-node.st-off{opacity:.62}" + q + " .stw-node.is-ult{border-color:#d7a64a}");
    o.push(q + " .stw-ico{flex:none;width:" + px + "px;height:" + px + "px;display:block}" + q + " .stw-ico .skill-ico,"+ q + " .stw-ico img{width:" + px + "px !important;height:" + px + "px !important}");
    o.push(q + " .stw-txt{display:flex;flex-direction:column;min-width:0;line-height:1.2}" + q + " .stw-txt b{font-size:13px}" + q + " .stw-txt span{font-size:10.5px;color:var(--muted,#b3a58f)}");
    o.push(q + " .stw-between,"+ q + " .stw-band{margin:2px 0 2px 16px;padding:2px 0 3px 8px;border-left:3px solid rgba(232,168,92,.25)}");
    o.push(q + " .stw-between.is-part,"+ q + " .stw-band.is-part{border-left-color:#e8a85c}" + q + " .stw-between.is-full{border-left-color:#8fe3a0}");
    o.push(q + " .stw-between p,"+ q + " .stw-band p{margin:0;font-size:11px;line-height:1.25}");
    o.push(q + " .stw-bh{font-weight:700;color:#ffe3b0}" + q + " .stw-be{color:#cdbfa9}" + q + " .stw-bt{color:#8fe3a0}" + q + " .stw-note{color:var(--muted,#b3a58f);font-size:10px !important}");
    var el = document.createElement("style"); el.id = CSS_ID + "-tree"; el.textContent = o.join("\n"); document.head.appendChild(el);
  }

  Object.assign(api, { hitCtx: hitCtx, compact: compact, partsOf: partsOf, applyElemChips: applyElemChips, enabled: enabled, tdEnabled: tdEnabled, body: body, chainHtml: chainHtml, after: after, css: css, treeCss: treeCss, treeHtml: treeHtml, parseLines: parseLines, fitSkill: fitSkill, cfg: C, tdCfg: TD, _chipList: chipList, tokLine: tokLine });
  root.ABSkillTip = api;
})(typeof window !== "undefined" ? window : this);
