// v84g Diablo 2-style character sheet. Labels: data/stats.json. Layout: data/ui.json characterSheet.
(function (root) {
  "use strict";
  var api = {};
  var holdTimer = null;
  var blockClick = false;
  var listening = false;

  function data() { return root.ASHBOUND_DATA || {}; }
  function layout() {
    var d = (data().ui || {}).characterSheet || {};
    return {
      enabled: d.enabled !== false,
      panel: d.panel || "stats",
      maxW: d.maxW != null ? +d.maxW : 720,
      pad: d.pad != null ? +d.pad : 12,
      plus: d.plus != null ? +d.plus : 44,
      previewHoldMs: d.previewHoldMs != null ? +d.previewHoldMs : 350,
      xpH: d.xpH != null ? +d.xpH : 8,
      colMin: d.colMin != null ? +d.colMin : 240,
      gap: d.gap != null ? +d.gap : 12
    };
  }
  // v91d: hold + to add fast, and the +N button. Timings: data/ui.json characterSheet.statHold. Labels: data/stats.json text.
  function statBulk() {
    var d = ((data().ui || {}).characterSheet || {}).statHold || {}, T = labels().text || {};
    return {
      delayMs: d.delayMs != null ? +d.delayMs : 300,
      startGapMs: d.startGapMs != null ? +d.startGapMs : 150,
      minGapMs: d.minGapMs != null ? +d.minGapMs : 50,
      accel: d.accel != null ? +d.accel : 0.8,
      bulkN: d.bulkN != null ? +d.bulkN : 10,
      slopPx: d.slopPx != null ? +d.slopPx : 12,
      plusN: T.plusN || "+{n}",
      plusNAria: T.plusNAria || "Add {n} to {stat}"
    };
  }
  function labels() {
    var file = data().stats || {}, tab = (data().ui || {}).statsTab || {};
    return Object.assign({}, tab, file);
  }
  function enabled() {
    var u = data().ui || {}, tab = u.statsTab || {}, cs = u.characterSheet || {};
    return tab.enabled !== false && cs.enabled !== false;
  }
  function attach(next) { api = next || api; return root.ABCharSheet; }
  function esc(s) { return api.esc ? api.esc(s) : String(s == null ? "" : s); }
  function fmt(v, dp) { return api.fmt ? api.fmt(v, dp) : String(v); }

  function setPreview(stat) {
    var A = root.ASHBOUND, o = A && A.state;
    if (!o || !o.ui) return;
    o.ui.statPreview = stat || null;
    o.ui.rev++;
  }
  // v91d: hold-to-add-fast state. One pointer at a time.
  var rep = null;          // { id, el, stat, timer, gap, added, x, y, left }
  var swallowClick = false, swallowTimer = null;
  var bulkPress = null;    // press on a +N button, consumed by its click

  function pointsLeft() {
    var o = root.ASHBOUND && root.ASHBOUND.state;
    return o && o.player ? (o.player.statPoints || 0) : 0;
  }
  function addPoints(stat, n) {
    n = Math.min(n, pointsLeft());
    if (n < 1 || !api.act) return 0;
    for (var i = 0; i < n; i++) api.act("stat", { stat: stat });
    return n;
  }
  function stepBtn(ev) {
    var t = ev.target && ev.target.closest && ev.target.closest(".cs-sheet .plus, .cs-sheet .cs-plusn");
    if (!t) return null;
    if (t.getAttribute("data-act") === "statbulk") return t;
    if (t.getAttribute("data-act") === "stat" && t.getAttribute("data-stat")) return t;
    return null;
  }
  // The panel re-renders after every point, so the pressed button may be a detached node: find its replacement.
  function liveEl(r) {
    if (r.el && r.el.isConnected) return r.el;
    var sel = (r.bulk ? '.cs-sheet .cs-plusn[data-stat="' + r.stat + '"]' : '.cs-sheet .plus[data-stat="' + r.stat + '"]');
    var el = document.querySelector(sel);
    if (el) r.el = el;
    return el;
  }
  function inside(el, x, y, slop) {
    if (!el || !el.isConnected) return false;
    var r = el.getBoundingClientRect();
    return x >= r.left - slop && x <= r.right + slop && y >= r.top - slop && y <= r.bottom + slop;
  }
  function swallow() {
    swallowClick = true;
    clearTimeout(swallowTimer);
    swallowTimer = setTimeout(function () { swallowClick = false; }, 700);
  }
  function stopRepeat() {
    if (!rep) return;
    clearTimeout(rep.timer);
    if (rep.added > 0) swallow();
    rep = null;
  }
  function tick() {
    if (!rep) return;
    var mine = rep;
    var SB = statBulk();
    liveEl(rep);
    if (!inside(rep.el, rep.x, rep.y, SB.slopPx) || pointsLeft() < 1) { stopRepeat(); return; }
    rep.added += addPoints(rep.stat, 1);
    if (rep !== mine) return; // released (or cancelled) while this step was adding
    rep.gap = Math.max(SB.minGapMs, rep.gap * SB.accel);
    rep.timer = setTimeout(tick, rep.gap);
  }
  function onDown(ev) {
    if (!enabled()) return;
    if (rep) stopRepeat();
    var sb = stepBtn(ev);
    if (sb) {
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      var SB = statBulk();
      if (sb.getAttribute("data-act") === "statbulk") {
        // +N: adds on release (its click), never repeats. Remember the press so a ghost click can't add again.
        bulkPress = { id: ev.pointerId, el: sb, stat: sb.getAttribute("data-stat"), bulk: true };
        return;
      }
      rep = { id: ev.pointerId, el: sb, stat: sb.getAttribute("data-stat"), added: 0, gap: SB.startGapMs, x: ev.clientX, y: ev.clientY, timer: null };
      rep.timer = setTimeout(function () { tick(); }, SB.delayMs);
      return;
    }
    // Hold-to-preview moved off the + button: hold the stat name / card instead.
    var t = ev.target && ev.target.closest && ev.target.closest(".cs-sheet [data-act=stat][data-stat]");
    if (!t) return;
    var L = layout(), stat = t.getAttribute("data-stat");
    blockClick = false;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(function () {
      blockClick = true;
      setPreview(stat);
    }, L.previewHoldMs);
  }
  function onMove(ev) {
    if (!rep || ev.pointerId !== rep.id) return;
    rep.x = ev.clientX; rep.y = ev.clientY;
    if (!inside(liveEl(rep), rep.x, rep.y, statBulk().slopPx)) { rep.left = true; stopRepeat(); }
  }
  function onUp(ev) {
    if (rep && (ev.pointerId == null || ev.pointerId === rep.id)) {
      var out = rep.left || ev.type === "pointercancel" || !inside(liveEl(rep), ev.clientX, ev.clientY, statBulk().slopPx);
      var added = rep.added;
      stopRepeat();
      // Released outside the + (or cancelled): the browser sends no click for this press, so don't keep a swallow
      // pending that would eat the player's next tap.
      if (out && added > 0) { swallowClick = false; clearTimeout(swallowTimer); }
    }
    if (bulkPress && (ev.pointerId == null || ev.pointerId === bulkPress.id)) {
      if (ev.type === "pointercancel" || !inside(liveEl(bulkPress), ev.clientX, ev.clientY, statBulk().slopPx)) bulkPress = null;
    }
    clearTimeout(holdTimer);
    holdTimer = null;
    if (blockClick) setPreview(null);
  }
  function onClick(ev) {
    var t = ev.target;
    var bulk = t && t.closest && t.closest('.cs-sheet [data-act="statbulk"]');
    if (bulk) {
      ev.preventDefault();
      ev.stopPropagation();
      var bp = bulkPress; bulkPress = null;
      swallowClick = false; clearTimeout(swallowTimer);
      if (!bp) return; // no matching press on this +N (e.g. a ghost click): ignore
      addPoints(bulk.getAttribute("data-stat"), Math.max(1, +bulk.getAttribute("data-n") || statBulk().bulkN));
      return;
    }
    if (swallowClick) {
      swallowClick = false;
      clearTimeout(swallowTimer);
      ev.preventDefault();
      ev.stopPropagation();
      blockClick = false;
      return;
    }
    if (!blockClick) return;
    ev.preventDefault();
    ev.stopPropagation();
    blockClick = false;
  }
  function bind() {
    if (listening) return;
    listening = true;
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointermove", onMove, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onUp, true);
    root.addEventListener("blur", function () { stopRepeat(); });
    document.addEventListener("click", onClick, true);
  }

  function met(name, sheet) {
    var f = api.met && api.met[name];
    return f ? f(sheet) : null;
  }
  function mainBonusRows(attrId, o) {
    if (api.mainBonus) return api.mainBonus(attrId, o);
    return [];
  }

  function previewSheet(o, stat) {
    if (!stat || !api.sheetOf || !o.player) return null;
    var b2 = Object.assign({}, o.player.base);
    b2[stat] = (b2[stat] || 0) + 1;
    return api.sheetOf(Object.assign({}, o.player, { base: b2 }));
  }

  function fmtVal(r, v, sheet) {
    var txt;
    if (r.range && api.met) {
      var lo = api.met[r.range[0]](sheet), hi = api.met[r.range[1]](sheet);
      txt = fmt(lo, r.dp) + "\u2013" + fmt(hi, r.dp);
    } else {
      txt = fmt(v, r.dp);
    }
    if (r.hideZero && !Number(fmt(v, r.dp))) return null;
    txt += r.unit || "";
    var cap = r.cap; if (r.capTune && ((data().tune || {}).damageModel === "core") && (data().tune || {})[r.capTune] != null) cap = (data().tune || {})[r.capTune] * (r.capK || 1); /* v90w: core caps (crit damage) */
    if (cap != null && v >= cap - 1e-6) txt += " (" + esc((labels().text || {}).cap || "cap") + ")";
    if (r.metric === "block" && sheet && sheet.noBlockDodge) txt += " (converted)";
    return txt;
  }

  function f0(r, t) { var f = api.met && api.met[r.metric]; try { return f ? Number(f(t)) || 0 : 0; } catch (e) { return 0; } }
  function derivedLine(r, t, t2, T) {
    var f = api.met && api.met[r.metric];
    if (!f) return "";
    var v = f(t);
    /* r463 N-GlobalHealCut: show the real (multiplied) life steal / regen / life per kill. */
    var hm463 = (r.metric === "leech" || r.metric === "lifeRegen" || r.metric === "lifeOnKill") && root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1;
    if (hm463 !== 1 && typeof v === "number") v = v * hm463;
    var now = fmtVal(r, v, t);
    if (now == null) return "";
    var cls = "stat-line small", body = "<span>" + esc(r.label) + "</span><strong>" + now + "</strong>";
    if (t2) {
      var v2 = f(t2); if (hm463 !== 1 && typeof v2 === "number") v2 = v2 * hm463; var next = fmtVal(r, v2, t2);
      if (next != null && next !== now) {
        cls += " cs-preview";
        body = "<span>" + esc(r.label) + "</span><strong>" + now + " " + esc((T.previewArrow || "\u2192")) + " " + next + "</strong>";
      }
    }
    return '<div class="' + cls + '">' + body + "</div>";
  }

  function attrCard(a, o, e, t, T) {
    var br = api.brk ? api.brk(a.id) : { base: 0, gear: 0, bonus: 0, total: 0 };
    var rows = (a.perPoint || []).concat(mainBonusRows(a.id, o));
    var pp = api.perPoint ? api.perPoint(a.id, rows) : [];
    var live = e.statPoints > 0;
    var plus = live
      ? '<span class="plus live" data-act="stat" data-stat="' + a.id + '" aria-label="Add ' + esc(a.label) + '">+</span>'
      : "";
    var SB = statBulk(), plusN = "";
    if (live && SB.bulkN > 1) {
      var nAdd = Math.min(SB.bulkN, e.statPoints || 0);
      plusN = '<button type="button" class="cs-plusn live" data-act="statbulk" data-stat="' + a.id + '" data-n="' + nAdd + '" aria-label="'
        + esc(SB.plusNAria.split("{n}").join(String(nAdd)).split("{stat}").join(a.label)) + '">'
        + esc(SB.plusN.split("{n}").join(String(nAdd))) + "</button>";
    }
    var act = live ? ' data-act="stat" data-stat="' + a.id + '"' : ' data-act="explain" data-key="' + a.id + '"';
    var h = [];
    h.push('<section class="stat-card stat-card-attr' + (live ? " live" : "") + '"' + (live ? ' data-act="stat" data-stat="' + a.id + '"' : "") + ">");
    h.push("<h3>");
    h.push('<div class="stat-row">');
    h.push('<button type="button" class="stat' + (live ? " live" : "") + (o.ui.explain === a.id ? " is-sel" : "") + '"' + act + ' aria-label="' + (live ? "Add " : "") + esc(a.label) + '">');
    h.push('<span class="stat-name"><span>' + esc(a.label) + "</span><strong>" + br.total + "</strong></span>");
    h.push("</button>");
    h.push(plus);
    h.push(plusN);
    h.push("</div></h3>");
    var boost = (root.ABScale && root.ABScale.sheetLine) ? root.ABScale.sheetLine(a.id) : "";
    if (boost) h.push('<div class="small ab-scale-boost">' + esc(boost) + "</div>");
    h.push('<div class="cs-attr-detail">');
    h.push('<div class="small muted">' + esc(T.base || "Base") + " " + br.base + " \xB7 " + esc(T.gear || "Gear") + " " + (br.gear >= 0 ? "+" : "") + br.gear + " \xB7 " + esc(T.bonus || "Bonus") + " " + (br.bonus >= 0 ? "+" : "") + br.bonus + "</div>");
    h.push('<div class="small muted">' + esc(T.perPoint || "Each point gives:") + "</div>");
    pp.forEach(function (x) {
      h.push('<div class="small pp"><strong>' + esc(x.text) + "</strong> " + esc(x.label) + "</div>");
    });
    h.push("</div></section>");
    return h.join("");
  }

  // v90e: body of the stat help box (view-only, must fit with no scrolling): plain-English text, the live total with its
  // base / gear / bonus split, and the numbers each point gives (the attribute cards hide those on short screens).
  function helpHtml(o, key) {
    var h = (data().statHelp || {})[key]; if (!h) return null;
    var c = labels(), T = c.text || {}, e = o.player, a = (c.attributes || []).filter(function (x) { return x.id === key; })[0];
    var out = ['<div class="stat-help-head"><strong>' + esc(h.title)];
    var br = a && api.brk ? api.brk(a.id) : null;
    if (br) out.push(' <span class="sh-total">' + br.total + "</span>");
    out.push('</strong><button type="button" class="btn icon-x" id="stat-help-close" data-act="deselect" aria-label="Close help">\xD7</button></div>');
    var core = ((data().tune || {}).damageModel === "core") && h.coreText; /* v90w: the core damage model's real rule (data/content.json statHelp.*.coreText) */
    var tu = data().tune || {}, tx = core ? String(h.coreText).split("{statPct}").join(String(Math.round((tu.coreStatK || 0) * 1000) / 10)).split("{critPerDex}").join(String(tu.coreCritPerDex || 0)).split("{critCap}").join(String(tu.coreCritCap || 0)).split("{dmgMul}").join(String(tu.playerDmgMul || 1)) : h.text;
    out.push('<p class="sh-text">' + esc(tx) + "</p>");
    /* v91c: Warden cross-stat line (data/tune.json coreCrossStatClasses / coreCrossStatPct), same numbers the damage uses */
    var cfx = (core && h.coreCrossText && window.ABTree && ABTree.crossFrac) ? ABTree.crossFrac(o) : 0;
    if (cfx > 0) {
      var cst = (o.sheet && (key === "strength" ? o.sheet.str : o.sheet.ene)) || 0, cxn = "";
      { var cdef = ((data().classes && (data().classes.classes || data().classes)) || []).filter(function (x) { return x && e && x.id === e.classId; })[0]; cxn = cdef ? String(cdef.name).replace(/^Cinder\s+/, "") : ""; }
      out.push('<p class="sh-text">' + esc(String(h.coreCrossText).split("{cls}").join(cxn).split("{crossPct}").join(String(Math.round(cfx * 100))).split("{crossDmg}").join(String(Math.round(Math.max(0, cst) * cfx * (tu.coreStatK || 0) * 1000) / 10))) + "</p>");
    }
    if (br) {
      out.push('<div class="small muted sh-break">' + esc(T.base || "Base") + " " + br.base + " \xB7 " + esc(T.gear || "Gear") + " " + (br.gear >= 0 ? "+" : "") + br.gear + " \xB7 " + esc(T.bonus || "Bonus") + " " + (br.bonus >= 0 ? "+" : "") + br.bonus + "</div>");
      var rows = (a.perPoint || []).concat(mainBonusRows(a.id, o));
      var pp = api.perPoint ? api.perPoint(a.id, rows) : [];
      if (pp.length) {
        out.push('<div class="small muted sh-each">' + esc(T.perPoint || "Each point gives:") + "</div>");
        pp.forEach(function (x) { out.push('<div class="small pp"><strong>' + esc(x.text) + "</strong> " + esc(x.label) + "</div>"); });
      }
    }
    return out.join("");
  }

  function groupCard(g, t, t2, T) {
    var rows = [], r, mo, i, v, txt, name;
    for (i = 0; i < (g.rows || []).length; i++) {
      r = g.rows[i];
      if (r.metric === "hit") {
        (r.monsters || []).forEach(function (m) {
          mo = ((data().monsters) || []).find(function (x) { return x.id === m; });
          if (!mo) return;
          name = mo.name;
          var hv = api.hitChance ? api.hitChance(typeof window.abEarlySheetAR==="function"?window.abEarlySheetAR(mo):mo.attack, t.defense) : 0;
          txt = Math.round(100 * hv) + "%";
          /* v93y TTPC-71: same line shows the real Dodge (miss) chance = 100% - chance to be hit; Dodge cap from data/combat.json hitCurve.floor */
          var hc = ((data().combat || {}).hitCurve) || {}, dcap = Math.round(100 * (1 - (hc.floor == null ? 0.2 : +hc.floor))), dv = Math.round(100 * (1 - hv));
          var conv = !!(t && t.noBlockDodge);
          rows.push('<div class="stat-line small" data-dodge="1"><span>' + esc(name) + "</span><strong>" + (conv ? "100%" : txt) + ' <span class="muted">\u00b7</span> ' + esc(r.dodgeLabel || "Dodge") + " " + dv + "%" + (conv ? " (converted)" : (dv >= dcap ? " (cap)" : "")) + "</strong></div>");
        });
        continue;
      }
      rows.push(derivedLine(r, t, t2, T));
      /* r107: the boss sustain cap, with its real number, under Life stolen per hit (data/sustain.json display). */
      var sm = (((data().sustain || {}).display || {}).sheetMetrics) || [];
      if (sm.indexOf(r.metric) >= 0 && root.ABSustain && ABSustain.bossCapNote && f0(r, t) > 0) {
        rows.push('<div class="stat-line small ab-boss-cap-note" data-boss-cap="1"><span>' + esc(r.label + ": " + ABSustain.bossCapNote()) + "</span></div>");
      }
    }
    return '<section class="stat-card"><h3>' + esc(g.title) + "</h3>"
      + (g.note ? '<div class="small muted">' + esc(g.note) + "</div>" : "")
      + rows.join("") + "</section>";
  }

  function setsCard(e, t, cfg) {
    var worn = {}, it, sid, def, total, n, body = "", pieceOf, det, text, on, piece, b;
    for (it of Object.values(e.equipment || {})) if (it && it.setId) {
      worn[it.setId] = worn[it.setId] || [];
      worn[it.setId].push(it.setItemId);
    }
    if (e.consume && e.consume.setId) {
      worn[e.consume.setId] = worn[e.consume.setId] || [];
      worn[e.consume.setId].push(e.consume.setItemId);
    }
    var ids = Object.keys(worn);
    if (!ids.length) body = '<div class="small muted">' + esc(cfg.empty || "No set pieces worn.") + "</div>";
    else {
      var items = api.setItems || [];
      var defs = api.setDefs || {};
      ids.forEach(function (sid) {
        def = defs[sid];
        if (!def) return;
        total = items.filter(function (x) { return x.setId === sid && (!x.legacy || worn[sid].includes(x.id)); }).length;
        n = [...new Set(worn[sid])].length;
        pieceOf = cfg.pieces || "{n} of {m} pieces worn";
        body += '<div class="stats-set"><div class="stats-set-head"><div class="rar-set">' + esc(def.name) + '</div><div class="small">' + esc(pieceOf.replace("{n}", String(n)).replace("{m}", String(total))) + "</div></div>";
        items.filter(function (x) { return x.setId === sid && (!x.legacy || worn[sid].includes(x.id)); }).forEach(function (piece) {
          body += '<div class="small ' + (worn[sid].includes(piece.id) ? "rar-set" : "muted") + '">' + esc(piece.name) + "</div>";
        });
        (def.bonuses || []).forEach(function (b) {
          det = (t.setDetail || []).find(function (x) { return x.setId === sid && x.count === b.count; });
          text = det && det.text ? det.text : (b.count + " pieces: " + b.text);
          on = !!(det && det.active);
          body += '<div class="small ' + (on ? "rar-set" : "muted") + '">' + esc(text) + "</div>";
        });
        body += "</div>";
      });
    }
    return '<section class="stat-card stats-sets"><h3>' + esc(cfg.title || "Sets") + "</h3>" + body + "</section>";
  }

  function panelHtml(o) {
    if (!enabled()) return '<p class="small muted">Character stats</p>';
    var c = labels(), L = layout(), e = o.player, t = o.sheet, T = c.text || {};
    var preview = o.ui && o.ui.statPreview, t2 = preview ? previewSheet(o, preview) : null;
    var cls = api.classOf ? api.classOf(e.classId) : null;
    var xpV = api.xpValue ? api.xpValue(e) : (e.xp || 0);
    var xpD = api.xpDenom ? api.xpDenom(e) : 1;
    var xpPct = Math.max(0, Math.min(100, 100 * (xpV / (xpD || 1))));
    var pts = e.statPoints || 0;
    var ptsText = (T.pointsLeft || "{n} to spend").replace("{n}", String(pts));
    var para = (api.maxLevel != null && e.level >= api.maxLevel) || e.paragonLevel
      ? " \xB7 Paragon " + (e.paragonLevel || 0) : "";
    var h = [];
    h.push('<div class="cs-sheet" id="char-sheet" style="--cs-max:' + L.maxW + "px;--cs-pad:" + L.pad + "px;--cs-plus:" + L.plus + "px;--cs-xp:" + L.xpH + "px;--cs-col:" + L.colMin + "px;--cs-gap:" + L.gap + 'px">');
    h.push('<div class="cs-head"><div class="cs-who">' + esc(e.name) + (cls && cls.name ? " \xB7 " + esc(cls.name) : "") + '</div><div class="small">' + esc(T.level || "Level") + " " + e.level + para + "</div></div>");
    h.push('<div class="cs-xp" role="meter" aria-label="' + esc(T.xp || "Experience") + '" aria-valuenow="' + xpV + '" aria-valuemax="' + xpD + '"><span style="width:' + xpPct + '%"></span></div>');
    h.push('<div class="small muted">' + esc(T.xp || "Experience") + " " + Math.floor(xpV) + " / " + Math.floor(xpD) + "</div>");
    if (pts) h.push('<p class="cs-points">' + esc(ptsText) + "</p>");
    if (pts && T.previewHold) h.push('<p class="cs-hint small muted">' + esc(T.previewHold) + "</p>");
    h.push('<div class="cs-cols stats-tab">');
    h.push('<div class="cs-col cs-attrs">');
    (c.attributes || []).forEach(function (a) { h.push(attrCard(a, o, e, t, T)); });
    h.push("</div><div class=\"cs-col cs-derived\">");
    var eq = e.equipment || {}, wpn = eq.weapon, bw = ((data().ui || {}).brokenWeapon) || {}, pct = bw.lowPct != null ? bw.lowPct : 0.2;
    if (wpn && wpn.durMax && wpn.dur <= 0) h.push('<div class="small bad cs-broken" data-broken-weapon="1">' + esc(bw.sheet || bw.item || "Broken: half damage") + "</div>");
    else if (wpn && wpn.durMax && wpn.dur > 0 && wpn.dur <= wpn.durMax * pct) h.push('<div class="small bad cs-lowdur" data-low-durability="1">' + esc(bw.lowSheet || bw.lowItem || "Low durability") + "</div>");
    Object.keys(eq).forEach(function (k) {
      var it = eq[k];
      if (!it || !it.durMax || it === wpn) return;
      if (it.dur <= 0) h.push('<div class="small bad cs-broken" data-dur-warn="broke">' + esc((bw.brokeToastOther || "{name} broke.").split("{name}").join(it.name || "Item")) + "</div>");
      else if (it.dur <= it.durMax * pct) h.push('<div class="small bad cs-lowdur" data-dur-warn="low">' + esc((bw.hudLow || "Low durability: {name}").split("{name}").join(it.name || "Item")) + "</div>");
    });
    (c.groups || []).forEach(function (g) { h.push(groupCard(g, t, t2, T)); });
    h.push(setsCard(e, t, c.sets || {}));
    h.push("</div></div></div>");
    return h.join("");
  }

  function syncDock() {
    var btn = document.getElementById("btn-panel-stats");
    if (!btn) return;
    var on = enabled();
    btn.hidden = !on;
    btn.setAttribute("aria-hidden", on ? "false" : "true");
    if (!on) btn.setAttribute("tabindex", "-1");
    else btn.removeAttribute("tabindex");
  }

  root.ABCharSheet = { attach: attach, panelHtml: panelHtml, helpHtml: helpHtml, bind: bind, enabled: enabled, syncDock: syncDock, layout: layout, labels: labels, _api: function () { return api; } }; // v86: _api for tests (r48_stattext)
})(window);
