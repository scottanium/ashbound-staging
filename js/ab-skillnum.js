/* r392 N-AllEffectsShowNumbers (Scott t2384u Dec 28: "wards and heals and buffs and damage all need to have the
   numbers on them to show how much of what they're giving").
   Tree-defined skills (data/skilltrees-*.json) show only their hand-written about/notes (js/ab-skilltree.js rankLines), so any
   damage / ward / heal / buff / debuff / resource number the text leaves out never reached the pane. This adds the missing
   live numbers, worked out with the same helpers the casts use (rank curves, ABHitEst hit estimate, ABWard.calc),
   and only when the text does not already state them. Skills are found from their params, never from a list of ids.
   Display only: nothing here changes combat. */
(function (root) {
  "use strict";
  function n1(v) { return String(Math.round((+v || 0) * 10) / 10); }
  function state() { return root.ASHBOUND && root.ASHBOUND.state; }
  function plain(s) { return String(s == null ? "" : s).replace(/\u2212/g, "-"); }
  function numsIn(text) {
    var out = [], re = /\d+(?:\.\d+)?/g, m, t = plain(text).replace(/,/g, "");
    while ((m = re.exec(t))) out.push(parseFloat(m[0]));
    return out;
  }
  function hasNum(text, v) {
    var ns = numsIn(text), x = Math.abs(+v || 0);
    for (var i = 0; i < ns.length; i++) if (Math.abs(ns[i] - x) < 0.051) return true;
    return false;
  }
  function hasRange(text, lo, hi) {
    var t = plain(text).replace(/,/g, ""), a = String(Math.round(lo)), b = String(Math.round(hi));
    if (new RegExp("(^|[^\\d.])" + a + "\\s*[\u2013-]\\s*" + b + "(?![\\d.])").test(t)) return true;
    return Math.round(lo) === Math.round(hi) && hasNum(t, lo);
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  var ELEM = { fire: "fire", cold: "cold", light: "lightning", poison: "poison", phys: "physical" };

  function elemLive(d, key, rank) {
    var A = state(), est = root.ABHitEst;
    if (!A || !est || !est.parts) return null;
    var parts; try { parts = est.parts(A, d, Math.max(1, rank || 1)); } catch (e) { return null; }
    var p = parts && parts[key];
    return Array.isArray(p) && p[1] > 0 ? p : null;
  }


  function rng(lo, hi) { var a = Math.round(lo), b = Math.round(hi); return a === b ? String(a) : a + "\u2013" + b; }
  function defOf(id) { try { return root.ABTree && ABTree.tools && ABTree.tools.skillDef(id); } catch (e) { return null; } }
  function rankOf(id) { var A = state(); return (A && A.sheet && A.sheet.ranks && A.sheet.ranks[id]) || 0; }
  function totalLive(d, rank) {
    var A = state(), est = root.ABHitEst;
    if (!A || !est || !est.parts || !d) return null;
    var parts; try { parts = est.parts(A, d, Math.max(1, rank || 1)); } catch (e) { return null; }
    return parts && Array.isArray(parts.total) && parts.total[1] > 0 ? parts.total : null;
  }

  function markName(d) {
    try {
      var A = state(), p = A && A.player, T = root.ABTree; if (!p || !T || !T.treeOfSkill) return null;
      var t = T.treeOfSkill(p, d.id); return (t && t.sig && t.sig.name) || null;
    } catch (e) { return null; }
  }

  /* Returns extra lines for this skill at this rank. existing = the lines the pane already has for it. */
  function lines(d, rank, existing) {
    var out = [];
    if (!d || !d.params) return out;
    var pr = d.params, r = Math.max(1, rank || 1), text = (existing || []).join(" \n ");

    // Death bursts from a tree mark (sigBoost.burst): combat scales them by min(1, 0.5 + 0.25 x stacks).
    var sb = pr.sigBoost && pr.sigBoost.burst;

    // Last-Ember style death burst: percent of the foe's max life, per stack, radius, rate cap.
    if (typeof pr.deathPctMaxHp === "number" && !hasNum(text, pr.deathPctMaxHp)) {
      var s = "A Kindled foe that dies within " + n1(pr.burnWindow || 2.5) + "s of burning bursts for " + n1(pr.deathPctMaxHp) + "% of its max life as fire within " + n1(pr.deathRadius || 1.5) + " tiles";
      if (pr.sigConsume) s += ", +" + n1(pr.sigConsume) + "% per Kindled stack";
      if (pr.deathCapPerSec) s += "; up to " + n1(pr.deathCapPerSec) + " bursts a second";
      out.push(s + ".");
    }
    if (sb && !hasNum(text, sb.pct) && text.indexOf("sigBoost.burst.pct") < 0) { /* the note may still hold the {sigBoost.burst.pct} token here; ab-skilltip.js fills it later */
      out.push((d.id === "ash_detonation" ? "When a marked foe dies, a separate burst deals " : "The burst deals ") + n1(sb.pct) + "% of the foe's max life as " + (ELEM[sb.el] || sb.el) + " within " + n1(sb.radius || 1.8) + " tiles.");
    }
    if (sb && !/75% of (that|the burst)/.test((existing || []).join(" ") + " " + out.join(" "))) {
      var mn = markName(d), one = mn ? "1 " + mn + (mn === "Brand" ? "" : " stack") : "1 stack";
      out.push("With " + one + " the burst deals 75% of that; with 2 or more it deals the full burst.");
    }

    // Element damage ranges on active tree skills whose pane shows no hit headline (e.g. the glass giant's slam).
    var A = state(), headline = false;
    if (A && root.ABSkillTip && ABSkillTip.hitCtx) { try { headline = !!ABSkillTip.hitCtx(A, d, r); } catch (e) { headline = false; } }
    var poisonSkill = !!(root.ABPoison && ABPoison.unifiedSkill && pr.poison && ABPoison.unifiedSkill(d));
    if (d.type === "active" && !headline && !poisonSkill) {
      ["fire", "cold", "light", "poison"].forEach(function (k) {
        if (!Array.isArray(pr[k])) return;
        var live = elemLive(d, k, r);
        if (!live) return; /* strict pass: never print the raw unscaled base when the live estimate is missing */
        if (hasRange(text, live[0], live[1])) return;
        var lo = live[0], hi = live[1];
        if (!(hi > 0)) return;
        out.push(cap(ELEM[k]) + " damage " + Math.round(lo) + "\u2013" + Math.round(hi));
      });
    }
    // r392 strict: a flurry's closing burst (burstFire) is its own damage component.
    if (Array.isArray(pr.burstFire) && pr.burstRadius) {
      var bd = Object.assign({}, d, { behavior: "nova", params: { radius: [pr.burstRadius, 0], fire: pr.burstFire } });
      var bl = totalLive(bd, r);
      if (bl && !hasRange(text, bl[0], bl[1])) out.push("The fire burst hits for " + rng(bl[0], bl[1]) + " within " + n1(pr.burstRadius) + " tiles.");
    }

    // r392 strict: Last Ember makes Ash Ward burst like Cinder Bloom when it breaks or runs out (freeBloom, radius x1).
    if (typeof pr.deathPctMaxHp === "number" && existing && /Ash Ward ends, it explodes/i.test(text)) {
      var bloom = defOf("cinder_bloom"), bRank = rankOf("cinder_bloom");
      var bname = (bloom && bloom.name) || "Cinder Bloom";
      var be = bloom && bRank > 0 ? totalLive(bloom, bRank) : null;
      var line = be ? "When Ash Ward breaks or runs out, it bursts like " + bname + " for " + rng(be[0], be[1]) + " fire (" + bname + " rank " + bRank + ")."
        : (bRank > 0 ? null : "When Ash Ward breaks or runs out, it bursts like " + bname + " once " + bname + " is learned.");
      if (line) {
        for (var i = 0; i < existing.length; i++) if (typeof existing[i] === "string" && /Ash Ward ends, it explodes/i.test(existing[i])) existing[i] = existing[i].replace(/\s*When Ash Ward ends, it explodes\.?/i, "").trim();
        out.push(line);
      }
    }

    // r392 strict: an ultimate whose cut "uses Salt Cut's damage" shows that live damage.
    if (/uses Salt Cut's damage/i.test(text)) {
      var cut = defOf("salt_cut"), cRank = rankOf("salt_cut"), cl = cut && cRank > 0 ? totalLive(cut, cRank) : null;
      if (cl && !hasRange(text, cl[0], cl[1])) out.push((cut.name || "Salt Cut") + " damage " + rng(cl[0], cl[1]) + " (rank " + cRank + ").");
    }

    // r392 strict: Resonance Chime's aura at this rank (base + (rank-1) x per rank, DR capped), as applyChimeAura computes it.
    if (typeof pr.speedPerRank === "number" && typeof pr.drPct === "number") {
      var sp = (pr.speedPct || 12) + (r - 1) * pr.speedPerRank;
      var dr = Math.min(pr.drCap || 16, pr.drPct + (r - 1) * (pr.drPerRank || 0));
      var pen = (pr.penPct || 10) + (r - 1) * (pr.penPerRank || 0);
      var aura = "Aura now (rank " + r + "): +" + n1(sp) + "% Attack & Cast Speed, +" + n1(dr) + "% Damage Reduction, +" + n1(pen) + "% Elemental Penetration.";
      var put = false;
      if (existing) for (var q = 0; q < existing.length; q++) if (!put && typeof existing[q] === "string" && /aura: \+\d/.test(existing[q])) {
        existing[q] = existing[q].replace(/aura: [\s\S]*?(?=Recast|$)/, "aura. " + aura + " ");
        put = true;
      }
      if (!put) out.push(aura);
    }

    // r392 strict: a vigil-style buff whose Defense is written per rank shows the Defense it gives at this rank (perRank x rank).
    if (d.behavior === "vigil" && pr.perRank && typeof pr.perRank.defense === "number" && /Each rank adds \+/.test(text)) {
      for (var j = 0; j < existing.length; j++) if (typeof existing[j] === "string" && /^Each rank adds \+/.test(existing[j]) && /defense/i.test(existing[j]))
        existing[j] = "+" + n1(pr.perRank.defense * r) + " Defense while it lasts (rank " + r + ", +" + n1(pr.perRank.defense) + " per rank).";
    }

    // r392 strict: "+4% ..., plus 1% per rank" becomes the total at this rank.
    if (typeof pr.kindledSpellPct === "number" && typeof pr.kindledSpellPctPerRank === "number" && existing) {
      for (var k2 = 0; k2 < existing.length; k2++) if (typeof existing[k2] === "string" && /plus (?:[\d.]+|\{kindledSpellPctPerRank\})% per rank/.test(existing[k2])) {
        var tot = pr.kindledSpellPct + (r - 1) * pr.kindledSpellPctPerRank;
        existing[k2] = existing[k2].replace(/\+(?:[\d.]+|\{kindledSpellPct\})% more damage from your spells, plus (?:[\d.]+|\{kindledSpellPctPerRank\})% per rank\./, "+" + n1(tot) + "% more damage from your spells at rank " + r + " (+" + n1(pr.kindledSpellPctPerRank) + "% per rank).");
      }
    }

    if (typeof pr.piercePerRank === "number" && pr.piercePerRank > 0 && existing) {
      for (var k3 = 0; k3 < existing.length; k3++) if (typeof existing[k3] === "string" && /passes through (?:[\d.]+|\{piercePerRank\}) extra foe per rank/.test(existing[k3]))
        existing[k3] = existing[k3].replace(/passes through (?:[\d.]+|\{piercePerRank\}) extra foe per rank\./, "passes through " + n1(pr.piercePerRank * r) + " extra foes at rank " + r + " (+" + n1(pr.piercePerRank) + " per rank).");
    }
    // r392 strict: a passive whose perRank flat damage is left out of its text (Deep Brand: +1-1 fire per rank) shows the total at this rank.
    if (d.behavior === "passive" && pr.perRank && existing) {
      var FLATDMG = { fireDamage: "fire", coldDamage: "cold", lightningDamage: "lightning", poisonDamage: "poison" };
      Object.keys(FLATDMG).forEach(function (k) {
        var v = pr.perRank[k]; if (v == null) return;
        var lo = (Array.isArray(v) ? v[0] : v) * r, hi = (Array.isArray(v) ? v[1] : v) * r;
        if (!(hi > 0)) return;
        var now = (existing || []).join(" \n ");
        if (new RegExp(FLATDMG[k] + " damage", "i").test(now) && hasRange(now, lo, hi)) return;
        if (new RegExp("Each rank adds [^+]*" + FLATDMG[k], "i").test(now)) return;
        var ln = "Rank " + r + ": +" + rng(lo, hi) + " " + FLATDMG[k] + " damage.";
        if (existing.indexOf(ln) < 0) existing.splice(Math.min(1, existing.length), 0, ln);
      });
    }

    return out;
  }

  root.ABSkillNum = { lines: lines, _hasNum: hasNum };
})(typeof window !== "undefined" ? window : globalThis);
