/* v84u: skill type + scaling labels. Kind and scale stats live on each skill
   (data/skills.json, data/skilltrees-*.json). Strings and colors live in
   data/skill-scaling.json. The label is built from those fields so it cannot
   invent a stat the calc does not use. */
(function (root) {
  "use strict";

  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return D().skillScaling || {}; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }
  function fill(t, vars) {
    return String(t || "").replace(/\{(\w+)\}/g, function (_, k) { return vars[k] != null ? vars[k] : ""; });
  }
  function clsOf(classId) {
    var list = D().classes || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === classId) return list[i];
    return list[0] || {};
  }
  function classIdFromState() {
    var A = root.ASHBOUND, s = A && A.state, p = s && s.player;
    return (p && p.classId) || null;
  }
  function rates() { return D().mainStatRates || {}; }

  function kindOf(sk) { return (sk && sk.damageKind) || ""; }
  function showTag(sk) {
    var k = kindOf(sk);
    if (k === "spell" || k === "attack" || k === "summon" || k === "ward") return true;
    return k === "buff" && (sk.scaleStats || []).length > 0;
  }

  function statShort(id) {
    var t = (cfg().tag || {}).stats || {};
    return t[id] || id;
  }
  function statFull(id) {
    var t = (cfg().tag || {}).statNames || {};
    return t[id] || {strength:"Strength",dexterity:"Dexterity",energy:"Energy",vitality:"Vitality"}[id] || id;
  }
  function kindLabel(id) {
    var t = (cfg().tag || {}).kinds || {};
    return t[id] || id;
  }
  function sep() { return ((cfg().tag || {}).sep) || " · "; }

  /* TTPC-295 N-SkillTagCoreStatMismatch: the pill shows the stat the live core damage math uses (ABTree.coreStatName):
     weapon / attack skills Strength, spells Energy, and Dexterity for every Briar Stalker / Salt Reaver skill. Wards keep their own stat. */
  function liveState() { return root.ASHBOUND && root.ASHBOUND.state; }
  function coreOn() { return (((root.ASHBOUND_DATA || {}).tune) || {}).damageModel === "core"; }
  function isWard(sk) { var v = sk.scaleVia || []; return kindOf(sk) === "ward" || v.indexOf("absorbPerEnergy") >= 0 || v.indexOf("vitality") >= 0; }
  function viaWeapon(sk) { return (sk.scaleVia || []).indexOf("weapon") >= 0 || !!sk.usesWeapon; }
  function dmgSkillOf(sk) { var via = sk.scaleVia || []; return via.indexOf("weapon") >= 0 || via.indexOf("skillMul") >= 0 || via.indexOf("tree.scaling") >= 0 || sk.usesWeapon || kindOf(sk) === "spell"; }
  function liveStats(sk) {
    var stats = sk.scaleStats || [];
    if (!sk || !coreOn() || isWard(sk) || !dmgSkillOf(sk)) return stats;
    var st = liveState(), spell = !sk.usesWeapon && kindOf(sk) !== "attack";
    if (root.ABTree && ABTree.coreStatName && st && st.player) return [ABTree.coreStatName(st, spell)];
    return [viaWeapon(sk) ? "strength" : "energy"];
  }
  /* Speed stat: Attack Speed for weapon skills; Cast Speed for spells, except Briar Stalker Venom / Snare skills (traps, darts) which use Attack Speed (D2 Trapsin style). */
  function iasSpell(sk) {
    if (!sk || sk.usesWeapon) return false;
    var st = liveState(), cid = st && st.player && st.player.classId;
    return cid === "briar_stalker" && (sk.branch === "venom" || sk.branch === "snare");
  }
  function speedStat(sk) {
    if (!sk || sk.type !== "active") return "";
    if (isWard(sk)) return "";
    if (sk.usesWeapon || kindOf(sk) === "attack") return "ias";
    return iasSpell(sk) ? "ias" : "fcr";
  }
  function tagColorKey(sk) {
    var stats = (sk && sk.scaleStats) || [];
    if (sk && stats[0]) { var lv = liveStats(sk); if (lv[0]) return lv[0]; }
    if (stats[0]) return stats[0];
    return kindOf(sk) || "buff";
  }
  function tagText(sk) {
    if (!sk || !showTag(sk)) return "";
    var parts = [kindLabel(kindOf(sk)).toUpperCase()];
    var stats = liveStats(sk);
    for (var i = 0; i < stats.length; i++) parts.push(statShort(stats[i]));
    var sp = speedStat(sk);
    if (sp) parts.push(sp === "ias" ? "Atk Spd" : "Cast Spd");
    return parts.join(sep());
  }
  function minPx() { return Math.max(11, +((cfg().minFontPx) || 11)); }

  function tagHtml(sk) {
    var text = tagText(sk);
    if (!text) return "";
    var key = tagColorKey(sk);
    var colors = cfg().colors || {};
    var col = colors[key] || colors[kindOf(sk)] || "#e8d7b0";
    return '<span class="ab-scale-tag is-' + esc(kindOf(sk)) + " is-" + esc(key) + '" style="color:' + esc(col) +
      ";border-color:" + esc(col) + '">' + esc(text) + "</span>";
  }

  function fmtPct(n) {
    var v = Number(n);
    if (!isFinite(v)) return "0";
    var s = v.toFixed(Math.abs(v - Math.round(v)) < 1e-6 ? 0 : (Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? 1 : 2));
    return s.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
  }

  function headerHtml(sk, classId) {
    var html = tagHtml(sk);
    var ls = lines(sk, classId);
    for (var i = 0; i < ls.length; i++) {
      html += '<div class="small ab-scale-line">' + esc(ls[i]) + "</div>";
    }
    return html;
  }

  function lines(sk, classId) {
    var out = [];
    if (!sk || !showTag(sk)) return out;
    var cls = clsOf(classId || classIdFromState());
    var L = cfg().lines || {};
    var via = sk.scaleVia || [];
    var stats = sk.scaleStats || [];
    var seen = {};
    var i, stat, name, pct;
    if (via.indexOf("weapon") >= 0) {
      out.push(L.usesWeapon || "Uses your weapon damage.");
      stat = cls.weaponStat || "strength";
      name = statFull(stat);
      pct = fmtPct((cls.weaponStatToDamage || cls.strengthToDamage || 0) * 100);
      out.push(fill(L.weaponPer || "+{pct}% weapon damage per point of {stat}.", { pct: pct, stat: name }));
      seen[stat] = true;
    }
    if (via.indexOf("skillMul") >= 0) {
      var R = rates();
      var bonuses = cls.mainBonuses || [];
      for (i = 0; i < stats.length; i++) {
        stat = stats[i];
        if (seen[stat]) continue;
        name = statFull(stat);
        if (bonuses.indexOf("spellDamage") >= 0 && stat === cls.mainStat) pct = fmtPct(R.spellDamagePerPoint || 0);
        else if (bonuses.indexOf("skillDamage") >= 0 && stat === cls.mainStat) pct = fmtPct(R.skillDamagePerPoint || 0);
        else continue;
        out.push(fill(L.skillPer || "+{pct}% damage per point of {stat}.", { pct: pct, stat: name }));
        seen[stat] = true;
      }
    }
    if (via.indexOf("tree.scaling") >= 0) {
      var pl = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.player;
      var sc = root.ABTree && root.ABTree.scalingOf && pl ? root.ABTree.scalingOf(pl, sk.id) : null;
      var tstat = stats[stats.length - 1];
      /* v90o-diag: weapon skills on a Strength / Dexterity tree no longer get the tree's per-point bonus (data/tune.json weaponSkillTreeStatMul);
         k 0 hides the line, 0 < k < 1 shows the scaled number. Spells (Iron Call, Vigil) keep the full line. */
      if (tstat && sc && sc.k === 0) { /* no tree stat bonus on this skill */ }
      else if (tstat && sc) out.push(fill(L.treeScalingPer || "+{pct}% damage per point of {stat}.", { pct: fmtPct(sc.pctPerPoint), stat: statFull(tstat) }));
      else if (tstat) out.push(fill(L.treeScalingGeneric || "Damage rises with {stat}.", { stat: statFull(tstat) }));
    }
    if (via.indexOf("absorbPerEnergy") >= 0) {
      out.push(fill(L.wardPer || "Shell grows with {stat}.", { stat: statFull("energy") }));
    }
    if (via.indexOf("vitality") >= 0) {
      out.push(fill(L.wardPer || "Shell grows with {stat}.", { stat: statFull("vitality") }));
    }
    if ((kindOf(sk) === "spell" || kindOf(sk) === "summon") && !stats.length) {
      out.push(L.noAttr || "Damage does not rise with Strength, Dexterity, or Energy.");
    }
    /* v90r core model (data/tune.json damageModel "core"): the stat lines above are gone from the math; one core line instead. */
    var TU = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.tune) || {};
    if (TU.damageModel === "core") {
      var dmgSkill = via.indexOf("weapon") >= 0 || via.indexOf("skillMul") >= 0 || via.indexOf("tree.scaling") >= 0 || sk.usesWeapon || kindOf(sk) === "spell";
      out = out.filter(function (x) { return !/per point of|Damage does not rise|Damage rises with/.test(x); });
      if (dmgSkill) {
        var cs = (via.indexOf("weapon") >= 0 || sk.usesWeapon) ? "strength" : "energy";
        var _st = root.ASHBOUND && root.ASHBOUND.state;
        if (root.ABTree && ABTree.coreStatName && _st && _st.player) cs = ABTree.coreStatName(_st, !sk.usesWeapon && kindOf(sk) !== "attack"); /* TTPC-295: Dex classes */
        var shc = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.sheet, cv = shc ? (cs === "dexterity" ? shc.dex : cs === "strength" ? shc.str : shc.ene) || 0 : 0, ck = TU.coreStatK || 0;
        /* v91c: classes in tune.coreCrossStatClasses (Warden) also count a share of the other stat; the total and the extra line use the same ABTree.coreStat the damage uses */
        var cf = (root.ABTree && ABTree.crossFrac && shc) ? ABTree.crossFrac(root.ASHBOUND.state) : 0, os = cs === "strength" ? "energy" : "strength", ov = shc ? (os === "strength" ? shc.str : shc.ene) || 0 : 0;
        /* v91d integration: the cross-stat share rides on the same line (one line, so the tip's fit pass keeps every number note): "(+x% per point; includes 50% of Energy)" */
        out.push(fill(cf > 0 ? (L.coreCrossLine || "+{tot}% damage from {stat} (+{pct}% per point; includes {share}% of your {other}).") : (L.coreLine || "+{tot}% damage from {stat} (+{pct}% per point)."), { tot: fmtPct((cv + Math.max(0, ov) * cf) * ck * 100), pct: fmtPct(ck * 100), stat: statFull(cs), share: fmtPct(cf * 100), other: statFull(os), bonus: fmtPct(Math.max(0, ov) * cf * ck * 100) }));
      }
    }
    var spd = speedStat(sk);
    if (spd) out.push(spd === "ias" ? (iasSpell(sk) ? "Cast and lay speed rises with Attack Speed." : "Attack speed rises with Attack Speed.") : "Cast speed rises with Cast Speed.");
    return out;
  }

  /* v86: the sheet line is built from the class's real numbers (data/skill-scaling.json sheet.about). Legacy fixed lines stay as fallbacks. */
  function joinList(arr, S) {
    if (arr.length <= 1) return arr.join("");
    return arr.slice(0, -1).join(S.join || ", ") + (S.joinLast || " and ") + arr[arr.length - 1];
  }
  function sheetParts(attrId, cls) {
    var bonuses = cls.mainBonuses || ["crit", "armorDefense"];
    var main = cls.mainStat || "dexterity";
    var wstat = cls.weaponStat || "strength";
    var list = [];
    if (attrId === "dexterity") list.push("attackRating");
    if (attrId === "energy") list.push("mana");
    if (attrId === "vitality") list.push("life");
    if (attrId === main) bonuses.forEach(function (b) { if (list.indexOf(b) < 0) list.push(b); });
    var lead = attrId === wstat ? "weapon" : (attrId === main && attrId === "energy" && bonuses.indexOf("spellDamage") >= 0 ? "spell" : null);
    var note = lead === "weapon" && attrId !== main && bonuses.indexOf("spellDamage") >= 0 ? main : null;
    return { lead: lead, list: list, note: note, main: main, wstat: wstat, bonuses: bonuses };
  }
  function sheetLine(attrId, classId) {
    var cls = clsOf(classId || classIdFromState());
    var S = cfg().sheet || {};
    if (S.compose && attrId !== "vitality" && ["strength", "dexterity", "energy"].indexOf(attrId) >= 0) {
      var q = sheetParts(attrId, cls), N = S.bonusNames || {}, stat = statFull(attrId), out = [];
      if (q.lead === "weapon") out.push(fill(S.weaponLead, { stat: stat }));
      if (q.lead === "spell") out.push(fill(S.spellLead, { stat: stat }));
      if (q.note) out.push(fill(S.mainWeaponNote, { main: statFull(q.note) }));
      var lst = q.list;
      if (((root.ASHBOUND_DATA || {}).tune || {}).damageModel === "core") { /* v90w: core model: crit comes only from Dexterity; main-stat spell / skill damage rows are 0 */
        lst = lst.filter(function (b) { return b !== "spellDamage" && b !== "skillDamage" && (b !== "crit" || attrId === "dexterity"); });
        if (attrId === "dexterity" && lst.indexOf("crit") < 0) lst = lst.concat(["crit"]);
        var _s2 = liveState(), _dx = !!(root.ABTree && ABTree.dexCore && _s2 && ABTree.dexCore(_s2));
        if (attrId === "energy" && !_dx) lst = lst.concat(["spellDamage"]); /* Energy is the core spell stat for every class except the Dex classes */
        if (attrId === "dexterity" && _dx && lst.indexOf("spellDamage") < 0) lst = lst.concat(["spellDamage"]); /* TTPC-295: Dexterity is the core damage stat for Briar Stalker / Salt Reaver */
      }
      var names = lst.map(function (b) { return N[b] || b; });
      if (names.length) out.push(fill(out.length ? S.also : S.raises, { stat: stat, list: joinList(names, S) }));
      else if (attrId === "strength" && !out.length) out.push(S.strengthArmor);
      return out.join(" ");
    }
    var bonuses = cls.mainBonuses || [];
    var main = cls.mainStat;
    var wstat = cls.weaponStat || "strength";
    if (attrId === "strength" && wstat !== "strength") return S.strengthArmor || S.strengthWeapon;
    if (attrId === "dexterity" && wstat === "dexterity") {
      if (bonuses.indexOf("skillDamage") >= 0 && main === "dexterity") return S.dexteritySkillWeapon || S.dexteritySkill;
      return S.dexterityWeapon || S.dexterityHit;
    }
    if (attrId === "strength") {
      if (bonuses.indexOf("spellDamage") >= 0) return S.strengthWeaponAndSpell || S.strengthWeapon;
      return S.strengthWeapon;
    }
    if (attrId === "dexterity") {
      if (bonuses.indexOf("skillDamage") >= 0 && main === "dexterity") return S.dexteritySkill;
      return S.dexterityHit;
    }
    if (attrId === "energy") {
      if (bonuses.indexOf("spellDamage") >= 0 && main === "energy") return S.energySpell;
      return S.energyMana;
    }
    if (attrId === "vitality") return S.vitalityLife;
    return "";
  }

  function css() {
    if (document.getElementById("ab-scale-css")) return;
    var c = cfg().colors || {};
    var px = minPx();
    var el = document.createElement("style");
    el.id = "ab-scale-css";
    el.textContent =
      ".ab-scale-tag{display:inline-block;margin:1px 0 0;padding:0 4px;border-radius:3px;border:1px solid;" +
      "font:700 " + px + "px/" + (px + 5) + "px var(--sans,sans-serif);letter-spacing:.02em;" +
      "background:rgba(18,12,8,.72);box-shadow:0 0 0 1px " + (c.edge || "rgba(0,0,0,.55)") + ";vertical-align:middle}" +
      ".ab-scale-tag + .ab-scale-tag{margin-left:6px}" +
      ".detail-head .ab-scale-tag,.tt-tip .ab-scale-tag,#ab-scale-tip .ab-scale-tag{margin-top:3px}#panel:has(.tt-tree) #detail .detail-head .tt-head-meta{display:flex;flex-wrap:wrap;align-items:center;column-gap:6px;row-gap:0;white-space:normal;overflow:visible;text-overflow:clip;min-width:0}#panel:has(.tt-tree) #detail .detail-head .tt-head-meta .ab-scale-tag{margin:0;flex:0 0 auto}#panel:has(.tt-tree) #detail .detail-head .tt-head-meta .tt-head-type{flex:0 1 auto;min-width:min-content;white-space:nowrap;overflow:visible;text-overflow:clip}@media (max-height:410px) and (min-aspect-ratio:1/1){#panel:has(.tt-tree) #detail .tt-toolbar .tt-next{display:none}}.detail-head .ab-scale-line{margin:3px 0 0;font-size:" + px + "px;line-height:1.35;color:#e8d2a8}" +
      ".cs-attr-detail .ab-scale-boost{margin-top:3px;font-size:" + px + "px;line-height:1.35;color:#d9c8a0}.cs-sheet .stat-card-attr>.ab-scale-boost{display:block;margin:2px 4px 0;font:400 11px/1.3 var(--sans,sans-serif);color:#d9c8a0}" +
      "#ab-scale-tip{display:none;position:fixed;z-index:80;max-width:min(320px,calc(100vw - 16px - var(--safe-l,0px) - var(--safe-r,0px)));" +
      "padding:8px 10px 9px;border:1px solid #9a7448;border-radius:8px;background:rgba(18,12,8,.94);" +
      "box-shadow:0 8px 24px rgba(0,0,0,.6),0 0 0 1px #000;color:#f0e2c4;pointer-events:none;" +
      "font-size:" + px + "px;line-height:1.35;left:0;top:0}" +
      "#ab-scale-tip .ab-scale-name{font:700 13px/1.2 var(--ua-title,Cinzel,serif);color:#f6ead0;margin:0 0 4px}" +
      "#ab-scale-tip p{margin:3px 0 0;font-size:" + px + "px;line-height:1.35}";
    document.head.appendChild(el);
  }

  var tipEl = null, tipTimer = null, tipHide = null;

  function tipNode() {
    if (tipEl) return tipEl;
    tipEl = document.createElement("div");
    tipEl.id = "ab-scale-tip";
    tipEl.setAttribute("role", "tooltip");
    document.body.appendChild(tipEl);
    return tipEl;
  }
  function insets() {
    var s = (root.ABSafeArea && root.ABSafeArea.insets && root.ABSafeArea.insets()) || {};
    return {
      l: Math.max(0, s.left || 0),
      r: Math.max(0, s.right || 0),
      t: Math.max(0, s.top || 0),
      b: Math.max(0, s.bottom || 0)
    };
  }
  function placeTip(anchor) {
    var el = tipNode(), ins = insets(), pad = 8;
    var ar = anchor.getBoundingClientRect();
    var tw = el.offsetWidth, th = el.offsetHeight;
    var minL = ins.l + pad, maxR = window.innerWidth - ins.r - pad;
    var minT = ins.t + pad, maxB = window.innerHeight - ins.b - pad;
    var x = ar.left + ar.width / 2 - tw / 2;
    var y = ar.top - th - 8;
    if (y < minT) y = Math.min(ar.bottom + 8, maxB - th);
    if (y + th > maxB) y = Math.max(minT, maxB - th);
    if (x < minL) x = minL;
    if (x + tw > maxR) x = Math.max(minL, maxR - tw);
    el.style.left = Math.round(x) + "px";
    el.style.top = Math.round(y) + "px";
  }
  function hideTip() {
    if (tipTimer) { clearTimeout(tipTimer); tipTimer = null; }
    if (tipHide) { clearTimeout(tipHide); tipHide = null; }
    if (tipEl) tipEl.style.display = "none";
  }
  function showTip(btn) {
    var slot = btn && btn.getAttribute("data-slot");
    var A = root.ASHBOUND, s = A && A.state, p = s && s.player, bar = (p && p.bar) || [];
    var id = bar[Number(slot)];
    var sk = id && (D().skills || []).find(function (x) { return x && x.id === id; });
    if (!sk) return;
    var rank = (p && p.skills && p.skills[sk.id]) || 1;
    var linesOut = [];
    if (root.ASHBOUND && root.ASHBOUND.skillText) {
      try { linesOut = root.ASHBOUND.skillText(sk.id, rank) || []; } catch (e) { linesOut = []; }
    }
    if (!linesOut.length) linesOut = [sk.about || ""].concat(lines(sk, p && p.classId));
    var html = '<div class="ab-scale-name">' + esc(sk.name) + "</div>" + tagHtml(sk);
    for (var i = 0; i < linesOut.length; i++) {
      if (!linesOut[i] || linesOut[i] === tagText(sk)) continue;
      html += "<p>" + esc(linesOut[i]) + "</p>";
    }
    var el = tipNode();
    el.innerHTML = html;
    el.style.display = "block";
    placeTip(btn);
  }
  function onBarDown(ev) {
    var btn = ev.target && ev.target.closest && ev.target.closest("#skillbar .skill-btn[data-act=cast], #cast #skill-ult");
    if (!btn || ev.button === 2) return;
    hideTip();
    var ms = Math.max(300, +(cfg().holdMs || 450));
    tipTimer = setTimeout(function () { tipTimer = null; showTip(btn); }, ms);
  }
  function onBarUp() {
    if (tipTimer) { clearTimeout(tipTimer); tipTimer = null; }
    if (tipEl && tipEl.style.display === "block") {
      tipHide = setTimeout(hideTip, 1600);
    }
  }
  function bindBar() {
    if (bindBar.ok) return;
    bindBar.ok = true;
    document.addEventListener("pointerdown", onBarDown, true);
    document.addEventListener("pointerup", onBarUp, true);
    document.addEventListener("pointercancel", onBarUp, true);
    document.addEventListener("blur", hideTip, true);
  }

  function boot() {
    css();
    bindBar();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  root.ABScale = {
    cfg: cfg, kindOf: kindOf, showTag: showTag, tagText: tagText, tagHtml: tagHtml, headerHtml: headerHtml,
    lines: lines, sheetLine: sheetLine, speedStat: speedStat, liveStats: liveStats, iasSpell: iasSpell, sheetParts: sheetParts, showTip: showTip, hideTip: hideTip, css: css
  };
})(typeof window !== "undefined" ? window : self);
