/* v93n (Scott pt1710u / pt1711u): "+X% max life" (mod lifePct) for gems, socketed runes, set bonuses and tree
   between-points, replacing their flat +life. Text and switches: data/lifepct.json (fetched here).
   - Applied after ABTree.postSheet (and its ttpc wrapper) and after the Vitality % inside it, then ABGen.postSheet runs:
     sheet.life = round(sheet.life x (1 + mods.lifePct / 100)). The Vitality % never multiplies the % life a second time.
   - Lines read "+3% max life (+1,760)" with this source's real share of the current hero's max life.
   - Set bonus rows on the item box show the scaled bonus (item level / rank, awakened x4) like the character sheet. */
(function (root) {
  "use strict";
  var C = { enabled: true, text: { line: "+{pct}% max life", lineReal: "+{pct}% max life (+{amount})", treeName: "% max life" } };
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function on() { return C.enabled !== false; }
  function fill(s, o) { return String(s == null ? "" : s).replace(/\{(\w+)\}/g, function (m, k) { return o && o[k] != null ? o[k] : m; }); }
  function fmtPct(v) { return String(Math.round((+v || 0) * 10) / 10); }
  function fmtNum(v) { return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function totalPct() { var s = S(); return (s && s.sheet && s.sheet.mods && +s.sheet.mods.lifePct) || 0; }
  function amount(pct, included) {
    var s = S(); if (!s || !s.sheet || !(s.sheet.life > 0) || !(pct > 0)) return null;
    var L = s.sheet.life;
    return included ? L * pct / (100 + totalPct()) : L * pct / 100;
  }
  function lineFor(pct, included) {
    var a = amount(pct, included), t = C.text || {};
    if (a == null || a < 0.5) return fill(t.line || "+{pct}% max life", { pct: fmtPct(pct) });
    return fill(t.lineReal || "+{pct}% max life (+{amount})", { pct: fmtPct(pct), amount: fmtNum(a) });
  }

  /* ---------- stat sheet ---------- */
  function apply(sheet) {
    if (!on() || !sheet) return sheet;
    var p = sheet.mods && +sheet.mods.lifePct || 0;
    sheet.lifePct = p;
    if (p > 0 && sheet.life > 0) { var before = sheet.life; sheet.life = Math.max(1, Math.round(before * (1 + p / 100))); sheet.lifePctAdd = sheet.life - before; }
    else sheet.lifePctAdd = 0;
    if (Array.isArray(sheet.setDetail) && sheet.life > 0) {
      var L = sheet.life, t = C.text || {};
      for (var i = 0; i < sheet.setDetail.length; i++) {
        var d = sheet.setDetail[i], pct = d && d.mods && +d.mods.lifePct || 0;
        if (pct > 0 && d.text) {
          var a = d.active ? L * pct / (100 + p) : L * pct / 100;
          var rep = a >= 0.5 ? fill(t.lineReal || "+{pct}% max life (+{amount})", { pct: fmtPct(pct), amount: fmtNum(a) }) : fill(t.line || "+{pct}% max life", { pct: fmtPct(pct) });
          d.text = d.text.replace(/\+\d+(?:\.\d+)?% max life(?: \(\+[\d,]+\))?/, rep);
        }
      }
    }
    return sheet;
  }
  function wrapTree() {
    if (!root.ABTree || !ABTree.postSheet || ABTree.__lifePct) return false;
    if (!ABTree.__ttpc) return false; /* wait for the ttpc wrapper so % life is the last tree-side step */
    ABTree.__lifePct = true;
    var post = ABTree.postSheet;
    ABTree.postSheet = function () { var r = post.apply(this, arguments); try { return apply(r || arguments[1]); } catch (e) { return r; } };
    return true;
  }

  /* ---------- which item a line belongs to, and whether it is worn ---------- */
  var tipItem = null;
  function findItem(uid) {
    var s = S(), p = s && s.player; if (!p || !uid) return null;
    var eq = p.equipment || {}, k;
    for (k in eq) if (eq[k] && eq[k].uid === uid) return eq[k];
    if (p.consume && p.consume.uid === uid) return p.consume;
    var grids = [p.inventory, p.stash, p.shared, p.cube].concat(p.stashTabs || [], p.sharedTabs || []);
    try { if (root.ABLeData && ABLeData.tabs) grids = grids.concat(ABLeData.tabs(p) || []); } catch (e) {}
    for (var i = 0; i < grids.length; i++) { var g = grids[i], f = g && (g.items || []).find(function (x) { return x && x.uid === uid; }); if (f) return f; }
    if (root.ABSocket && ABSocket.locate) { try { var l = ABSocket.locate(uid); if (l && l.item) return l.item; } catch (e) {} }
    return null;
  }
  function worn(it) {
    var s = S(), p = s && s.player; if (!p || !it) return false;
    var eq = p.equipment || {};
    for (var k in eq) if (eq[k] && (eq[k] === it || (it.uid && eq[k].uid === it.uid))) return true;
    if (p.consume && (p.consume === it || (it.uid && p.consume.uid === it.uid))) return true;
    return false;
  }
  function tipIncluded() {
    if (tipItem) return worn(tipItem);
    var ctx = root.ABPower && ABPower.tipItem ? ABPower.tipItem() : null;
    return ctx ? worn(ctx) : false;
  }
  function wrapLines() {
    if (typeof root.abModLines !== "function" || root.abModLines.__lifePct) return;
    var orig = root.abModLines;
    var f = function (m) {
      var out = orig.apply(this, arguments);
      try {
        if (on() && m && +m.lifePct > 0 && Array.isArray(out)) {
          var pct = +m.lifePct, txt = lineFor(pct, tipIncluded()), done = false;
          out = out.map(function (x) {
            var plain = String(x).replace(/<[^>]*>/g, "").trim();
            if (!done && (/^lifePct /.test(plain) || plain === "+" + fmtPct(pct) + "% max life")) { done = true; return txt; }
            return x;
          });
          if (!done) out.push(txt);
          /* v94c TTPC-301: when the base line is already worded "+% max life", the rewrite above and the push both
             produced the same text, so socket lines printed the Bri-style life line twice. Keep one copy. */
          var seenLp = false;
          out = out.filter(function (x) { if (String(x).replace(/<[^>]*>/g, "").trim() !== txt) return true; if (seenLp) return false; seenLp = true; return true; });
        }
      } catch (e) {}
      return out;
    };
    f.__lifePct = true;
    root.abModLines = f;
  }
  function wrapTip() {
    if (!root.ABPower || !ABPower.withTip || ABPower.withTip.__lifePct) return;
    var orig = ABPower.withTip;
    var f = function (item) { var prev = tipItem; tipItem = item || null; try { return orig.apply(this, arguments); } finally { tipItem = prev; } };
    f.__lifePct = true;
    ABPower.withTip = f;
  }
  /* socket lines (gem / rune in a host) are drawn by ABSocket.effectText(host, fill): track the host so a worn host counts as worn */
  function wrapSock() {
    if (!root.ABSocket || !ABSocket.effectText || ABSocket.effectText.__lifePct) return;
    var orig = ABSocket.effectText;
    var f = function (it) { var prev = tipItem; if (it) tipItem = it; try { return orig.apply(this, arguments); } finally { tipItem = prev; } };
    f.__lifePct = true;
    ABSocket.effectText = f;
  }

  /* ---------- set bonuses on the item box: show the scaled rows (same text as the character sheet) ---------- */
  function setRows(it) {
    var s = S(); if (!s || !s.player || !root.ABCraft || !ABCraft.setBonuses) return null;
    var p = s.player, eq = {}, k;
    for (k in (p.equipment || {})) eq[k] = p.equipment[k];
    if (!worn(it)) {
      var slot = it.slot === "ring" ? (eq.ring1 ? (eq.ring2 ? "ring1" : "ring2") : "ring1") : it.slot;
      if (!slot) return null;
      eq[slot] = it;
      if (it.hands === 2) eq.offhand = null;
    }
    try { var r = ABCraft.setBonuses(eq, p, { zero: function () { return {}; }, add: function () {}, fromMods: function (m) { return m || {}; } }); return r && r.detail; } catch (e) { return null; }
  }
  function fixSetBox() {
    if (!on() || !root.document) return;
    var boxes = document.querySelectorAll(".detail .item-set");
    for (var b = 0; b < boxes.length; b++) {
      var box = boxes[b], host = box.closest(".detail"); if (!host) continue;
      var u = host.querySelector("[data-uid]"), uid = u && u.getAttribute("data-uid");
      var it = uid ? findItem(uid) : null; if (!it || !it.setId) continue;
      var det = setRows(it); if (!det) continue;
      var rows = det.filter(function (x) { return x.setId === it.setId; });
      var lines = box.querySelectorAll(".item-set-bonus");
      for (var i = 0; i < lines.length && i < rows.length; i++) {
        /* keep the item box's own short wording (v93m fit without scroll); only swap the flat life token for the scaled % life */
        var pct = rows[i].mods && +rows[i].mods.lifePct || 0;
        var el = lines[i];
        /* v94b r224: the line now carries a remove button; read / rewrite only its text, never the button */
        if (el.__lpOrig == null) el.__lpOrig = lpText(el);
        var orig = el.__lpOrig;
        var re = /\+\d+(\.\d+)? life\b(?! ?stolen)|\+\d+(\.\d+)?% max life(?! \()/;
        if (!(pct > 0) || !re.test(orig)) continue;
        var txt = orig.replace(re, function () { return lineFor(pct, !!rows[i].active); });
        if (lpText(el) !== txt && el.querySelector(".item-set-stat")) {
          var walker = root.document.createTreeWalker(el, 4), nd, changed = false;
          while ((nd = walker.nextNode())) {
            if (nd.parentElement && nd.parentElement.closest(".abs-unsock")) continue;
            if (re.test(nd.nodeValue)) { nd.nodeValue = nd.nodeValue.replace(re, function () { return lineFor(pct, !!rows[i].active); }); changed = true; break; }
          }
          if (!changed) lpSet(el, txt);
        } else if (lpText(el) !== txt) lpSet(el, txt);
      }
    }
  }
  /* socket lines on the item box: the host uid is on .abs-row[data-abs-row]; a worn host's gem/rune % is already in the hero's life */
  function lpText(el) { var t = ""; for (var n = el.firstChild; n; n = n.nextSibling) { if (n.nodeType === 1 && n.classList && n.classList.contains("abs-unsock")) continue; t += n.textContent; } return t; }
  function lpSet(el, txt) {
    var btn = el.querySelector(".abs-unsock"), kids = [].slice.call(el.childNodes), done = false;
    kids.forEach(function (n) {
      if (n === btn) return;
      if (n.nodeType === 3 && !done) { n.nodeValue = txt; done = true; return; }
      if (n.nodeType === 3 || (n.nodeType === 1 && /^(B|SPAN)$/.test(n.tagName))) el.removeChild(n);
    });
    if (!done) el.insertBefore(document.createTextNode(txt), btn || null);
  }
  function fixSockLines() {
    if (!on() || !root.document) return;
    var rows = document.querySelectorAll(".detail .abs-row[data-abs-row]");
    for (var r = 0; r < rows.length; r++) {
      var host = findItem(rows[r].getAttribute("data-abs-row")); if (!host) continue;
      var inc = worn(host), socks = host.sockets || [];
      var cont = rows[r].parentNode, lines = cont ? cont.querySelectorAll(".abs-line[data-abs-fill]") : [];
      for (var i = 0; i < lines.length; i++) {
        var el = lines[i], g = socks[+el.getAttribute("data-abs-fill")]; if (!g) continue;
        /* v94b r224: the line now carries a remove button; read / rewrite only its text, never the button */
        if (el.__lpOrig == null) el.__lpOrig = lpText(el);
        var orig = el.__lpOrig, re = /\+(\d+(?:\.\d+)?)% max life(?: \(\+[\d,]+\))?/;
        var mm = re.exec(orig); if (!mm) continue;
        var txt = orig.replace(re, function () { return lineFor(+mm[1], inc); });
        if (lpText(el) !== txt) lpSet(el, txt);
      }
    }
  }
  function fixTreeText() {
    if (!on() || !root.document) return;
    var panel = document.getElementById("panel"); if (!panel) return;
    var all = panel.querySelectorAll("*"), nodes = [];
    for (var j = 0; j < all.length; j++) { var tn = all[j].childNodes; for (var q = 0; q < tn.length; q++) if (tn[q].nodeType === 3 && tn[q].nodeValue.indexOf("lifePct") >= 0) nodes.push(tn[q]); }
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var t = n.nodeValue;
      if (t && t.indexOf("lifePct") >= 0) n.nodeValue = t.replace(/\+?([\d.]+) lifePct/g, function (m, v) { return lineFor(+v, true); });
    }
  }
  var pend = 0;
  function schedule() { if (pend) return; pend = setTimeout(function () { pend = 0; try { fixSetBox(); fixSockLines(); fixTreeText(); } catch (e) {} }, 30); }
  function hooks() { wrapTree(); wrapLines(); wrapTip(); wrapSock(); }
  function init() {
    hooks();
    fetch("data/lifepct.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j) C = j;
      var s = S(); if (s && s.player && root.ASHBOUND.recalc) { try { ASHBOUND.recalc(); } catch (e) {} }
      schedule();
    }).catch(function () {});
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
    var tries = 0, iv = setInterval(function () { tries++; hooks(); if (tries > 100) clearInterval(iv); }, 50);
  }
  if (root.document) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init(); }
  root.ABLifePct = { apply: apply, amount: amount, lineFor: lineFor, cfg: function () { return C; }, setRows: setRows, hooks: hooks };
})(typeof window !== "undefined" ? window : self);
