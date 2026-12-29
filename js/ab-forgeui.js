/* v84v Forge screen (forge-notes/DESIGN.md 2.3). The Bench overlay (js/ab-bench.js) becomes "The Forge" when data/forge.json is on:
   - medieval-arcane skin (painted panel frame, title plaque, iron/ember tab plates, slot wells) from the chrome atlas
     (js/ab-uiart.js --ua-* vars, only under html.ua-ready; otherwise the old colours stay);
   - Crucible tab = Salvage + Smelt (forge.json smelt.recipes) and a confirm with Cancel before salvaging anything at or
     above salvageConfirm.minRank, a unique, a set piece or a socketed item (Cancel and closing change nothing);
   - Box tab: what the transmute box does and a button that opens it (the old Bench panel);
   - Ashmarks tab: bind one affix from a normal bag item into an empty Ashmark of a unique or set piece (forge.json ashmarks).
     Bound affixes live on item.ashBound [{id,name,mods,prefix,tier,level,from}], count in the stat bag (ABAwaken.bagExtra
     chain, scaled by Item Power like any affix) and show on the tooltip (ABLeData.forgeHtml chain).
   Old saves: no player.forge / item.ashBound = nothing bound; nothing else changes. */
(function (root) {
  "use strict";
  var pend = null, sub = "salvage", am = { host: null, pend: null }, cssDone = false, wrappedSalv = false, chained = false;
  function D() { return root.ASHBOUND_DATA || {}; }
  function F() {
    var f = D().forge; if (!f || f.enabled === false) return null;
    try { if (/(?:^|[?&])forge=0(?:&|$)/.test(location.search || "")) return null; } catch (e) {}
    return f;
  }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function W() { return root.ABAwaken; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }
  function T(k, d) { var t = (F() || {}).text || {}; return t[k] != null ? t[k] : d; }
  function fill(s, o) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : m; }); }
  function ranks() { return (((D().power || {}).crafting || {}).ranks) || ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"]; }
  function rankLabel(it) { return root.ABCraft && ABCraft.rankLabel ? ABCraft.rankLabel(it) : (it.rarity || ""); }
  function recalc() { if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc(); var s = S(); if (s && s.ui) s.ui.rev++; if (s) s.pendingSave = true; }
  function costText(p, c) { return W() ? W().costText(p, c) : ""; }
  function btn(act, label, ok, extra, pri) { return '<button type="button" class="btn2' + (ok && pri !== false ? " pri" : "") + '" data-bench-act="' + act + '"' + (extra || "") + (ok ? "" : " disabled") + ">" + esc(label) + "</button>"; }
  function isUniqOrSet(it) { return !!(it && (it.rarity === "unique" || it.uniqueId || it.rarity === "set" || it.setId)); }
  function icoBox(it) { var ic = W().icon(it); return root.ABBench && ABBench.icoWrap ? ABBench.icoWrap(ic, it) : '<div class="ico">' + ic + "</div>"; }
  /* ---------- Smelt ---------- */
  function recipes() { return ((F() || {}).smelt || {}).recipes || []; }
  function smeltCost(r) { var c = {}; for (var k in r.from) c[k] = r.from[k]; if (r.gold) c.gold = r.gold; return c; }
  function canSmelt(p, id) {
    var r = recipes().find(function (x) { return x.id === id; }); if (!r) return { ok: false, reason: T("smeltUnknown", "Unknown recipe.") };
    var c = smeltCost(r); if (!W().canPay(p, c)) return { ok: false, reason: T("missing", "Missing materials."), cost: c, r: r };
    return { ok: true, cost: c, r: r };
  }
  function smelt(p, id) {
    var c = canSmelt(p, id); if (!c.ok) return c;
    W().pay(p, c.cost); var got = [];
    for (var k in c.r.to) { W().addMat(p, k, c.r.to[k]); got.push("+" + c.r.to[k] + " " + W().matName(k)); }
    if (root.ABForge) ABForge.addXp(p, ((F().smelt || {}).xp) || 1); recalc();
    return { ok: true, toast: fill(T("smeltToast", "Smelted: {got}."), { got: got.join(", ") }) };
  }
  function matsText(o) { return Object.keys(o).map(function (k) { return o[k] + " " + esc(W().matName(k)); }).join(" + "); }
  function smeltHtml(p) {
    var rs = recipes(); if (!rs.length) return "";
    return '<div class="fsec"><div class="mut" style="margin-bottom:4px">' + esc(T("smeltAbout", "Refine materials up, or break them down.")) + '</div><div class="fsm">' + rs.map(function (r) {
      var c = canSmelt(p, r.id);
      return '<div class="card fsr" data-smelt="' + esc(r.id) + '"><div class="t"><b>' + matsText(r.from) + " \u2192 " + matsText(r.to) + '</b><div class="mut">' + costText(p, smeltCost(r)) + "</div></div>" + btn("smelt", T("smeltBtn", "Smelt"), c.ok, ' data-r="' + esc(r.id) + '"') + "</div>";
    }).join("") + "</div></div>";
  }
  /* ---------- Salvage confirm ---------- */
  function needsConfirm(it) {
    var c = (F() || {}).salvageConfirm; if (!c || !it) return false;
    if (c.unique && (it.rarity === "unique" || it.uniqueId)) return true;
    if (c.set && (it.rarity === "set" || it.setId)) return true;
    if (c.socketed && ((it.sockets || []).some(Boolean) || it.runeword)) return true;
    if (c.awakened && it.awaken && ((it.awaken.stage || 0) > 0 || (it.awaken.ichor || 0) > 0)) return true;   /* v88f: never salvage an awakened item without asking */
    var R = ranks(), ri = R.indexOf(it.tier || it.rarity), mi = R.indexOf(c.minRank);
    return mi >= 0 && ri >= mi;
  }
  function yieldText(it) {
    var y = root.ABForge ? ABForge.salvageYield(it) : {};
    return Object.keys(y).map(function (k) { return y[k][0] + (y[k][1] > y[k][0] ? "\u2013" + y[k][1] : "") + " " + esc(W().matName(k)); }).join(", ");
  }
  function confirmHtml(p, it) {
    var p0 = S() && S().player, worn = !!(p0 && root.ABForge && ABForge.wornUids && ABForge.wornUids(p0)[it.uid]);
    var ask = worn ? T("salvAskWorn", "Are you sure? Salvage {name}?") : T("salvAsk", "Salvage {name}?");
    return '<div class="card fconf" data-salv-confirm="' + esc(it.uid) + '"><div class="row">' + icoBox(it) + '<div style="flex:1;min-width:0"><div class="nm">' + esc(fill(ask, { name: it.name })) + ' <span class="mut">' + esc(rankLabel(it)) + "</span></div>" +
      '<div class="mut">' + esc(T("salvWarn", "It will be destroyed. Runes in its sockets come back.")) + "</div><div>" + esc(T("salvGet", "You get:")) + " " + yieldText(it) + "</div></div></div>" +
      '<div class="fbtns">' + btn("salv-yes", T("salvYes", "Salvage it"), true) + btn("salv-no", T("cancel", "Cancel"), true, "", false) + "</div></div>";
  }
  function wrapSalvage() {
    if (wrappedSalv || !root.ABBench || !F()) return;
    var t = ABBench.tabs().find(function (x) { return x.id === "salvage"; }); if (!t) return; wrappedSalv = true;
    var oh = t.html, oa = t.onAct;
    ABBench.register({ id: "salvage", label: t.label, order: t.order, onClose: function () { pend = null; sub = "salvage"; },
      html: function (s, st) {
        css(); var p = s.player, it = pend && W().findItem(p, pend);
        if (pend && !it) pend = null;
        if (it) return confirmHtml(p, it);
        var sw = recipes().length ? '<div class="fsub">' + ["salvage", "smelt"].map(function (k) { return '<button type="button" data-bench-act="sub" data-sub="' + k + '" class="' + (sub === k ? "on" : "") + '">' + esc(k === "smelt" ? T("smeltTitle", "Smelt") : T("salvTitle", "Salvage")) + "</button>"; }).join("") + "</div>" : "";
        return sw + (sub === "smelt" ? smeltHtml(p) : oh(s, st));
      },
      onAct: function (act, el, s, st) {
        var p = s.player;
        if (act === "sub") { sub = el.getAttribute("data-sub") === "smelt" ? "smelt" : "salvage"; pend = null; return null; }
        if (act === "smelt") { var r = smelt(p, el.getAttribute("data-r")); if (!r.ok && !r.toast) r.toast = r.reason; return r; }
        if (act === "salv-no") { pend = null; return { ok: true, toast: T("salvKept", "Kept."), kind: "good" }; }
        if (act === "salv-yes") { var u = pend; pend = null; var it2 = u && W().findItem(p, u); if (!it2) return { ok: false, toast: T("notFound", "Item not found.") }; var fake = { getAttribute: function (k) { return k === "data-uid" ? u : null; } }; return oa("salvage", fake, s, st); }
        if (act === "salvage") { var it = W().findItem(p, el.getAttribute("data-uid")); if (it && needsConfirm(it) && root.ABForge && ABForge.canSalvage(p, it).ok) { pend = it.uid; return null; } }
        return oa(act, el, s, st);
      } });
  }
  /* ---------- Box ---------- */
  function boxHtml() {
    css(); var L = T("boxLines", ["Wake a socket: a Dor rune and a piece that can take a socket.", "Temper the roll: a gem and a magic item rerolls its affixes.", "Press a mote: a gem and 40 gold make a small charm.", "Stack three runes: three of one rune make the next rune.", "Bind as a set piece: a normal item whose base belongs to a set."]);
    var o = S(), cube = (o && o.player && o.player.cube && o.player.cube.items) || [], names;
    names = cube.length ? cube.map(function (it) { return esc((it && it.name) || "Item"); }).join(", ") : esc(T("boxEmpty", "The box is empty."));
    return '<div class="card"><div class="nm">' + esc(T("boxTitle", "The transmute box")) + '</div><div class="mut" style="margin:2px 0 6px">' + esc(T("boxAbout", "On a pack or stash item, tap Put in the box, then Transmute here.")) + '</div><p class="mut" style="margin:0 0 8px"><strong>' + esc(T("boxNow", "In the box:")) + "</strong> " + names + "</p><ul class=\"fbox\">" + L.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul>" +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' + btn("transmute", T("boxTransmute", "Transmute"), true) + (root.ABForge && ABForge.poolButton && root.ASHBOUND && ASHBOUND.boxAffixTarget && ASHBOUND.boxAffixTarget() ? ABForge.poolButton("box") : "") + btn("box-open", T("boxOpen", "Open the box"), false) + "</div></div>";
  }
  // the old box panel opens through the game's own #ui click handler (data-act="panel"), after the Forge closes
  function openBox() {
    if (root.ABBench) ABBench.close();
    var ui = document.getElementById("ui"); if (!ui) return;
    var b = document.createElement("button"); b.type = "button"; b.setAttribute("data-act", "panel"); b.setAttribute("data-panel", "craft"); b.style.display = "none";
    ui.appendChild(b); try { b.click(); } finally { b.remove(); }
  }
  /* ---------- Ashmarks ---------- */
  function amCfg() { return (F() || {}).ashmarks || {}; }
  function ashOn() { return amCfg().enabled !== false; }

  function bound(it) { return Array.isArray(it && it.ashBound) ? it.ashBound : []; }
  function freeMarks(it) { return Math.max(0, (it && it.ashPot || 0) - bound(it).length); }
  function hosts(p) {
    if (!ashOn()) return [];
    var out = [], seen = {}, eq = p.equipment || {};
    Object.keys(eq).forEach(function (k) { var it = eq[k]; if (it && isUniqOrSet(it) && (it.ashPot || 0) > 0) { out.push({ it: it, worn: true }); seen[it.uid] = 1; } });
    (p.inventory.items || []).forEach(function (it) { if (isUniqOrSet(it) && (it.ashPot || 0) > 0 && !seen[it.uid]) out.push({ it: it, worn: false }); });
    return out;
  }
  function donors(p) {
    var prot = root.ABForge && ABForge.protectedUids ? ABForge.protectedUids(p) : {};
    return (p.inventory.items || []).filter(function (it) { return root.ABForge && ABForge.isNormal(it) && (it.affixes || []).length && !it.locked && !it.favorite && !prot[it.uid]; });
  }
  function amCost(a) { var c = amCfg(), t = Math.max(1, a.tier || 1), o = {}; o.ichor_shard = Math.ceil(t / 2) * (c.ichorPerTwoTiers == null ? 1 : c.ichorPerTwoTiers); o.gold = t * (c.goldPerTier == null ? 500 : c.goldPerTier); return o; }
  function canBind(p, host, donor, i) {
    if (!ashOn()) return { ok: false, reason: T("amOff", "Ashmarks are off for now.") };
    if (!host || !isUniqOrSet(host)) return { ok: false, reason: T("amHost", "Pick a unique or set piece.") };
    if (!freeMarks(host)) return { ok: false, reason: T("amFull", "No empty Ashmark left.") };
    if (!donor || !(root.ABForge && ABForge.isNormal(donor))) return { ok: false, reason: T("amDonor", "Only normal gear can give an affix.") };
    if (!(p.inventory.items || []).some(function (x) { return x.uid === donor.uid; })) return { ok: false, reason: T("amBag", "The donor must be in your bag.") };
    if (root.ABForge && ABForge.wornUids && ABForge.wornUids(p)[donor.uid]) return { ok: false, reason: T("wornOff", "Take it off first.") };
    if (((p.charms && p.charms.items) || []).some(function (x) { return x && x.uid === donor.uid; })) return { ok: false, reason: T("inPouch", "It's in your charm pouch.") };
    if (donor.locked || donor.favorite) return { ok: false, reason: T("locked", "It's locked.") };
    var a = (donor.affixes || [])[i]; if (!a) return { ok: false, reason: T("amNoAffix", "No such affix.") };
    if (bound(host).some(function (b) { return b.id === a.id; })) return { ok: false, reason: T("amSame", "That affix is already bound here.") };
    var c = amCost(a); if (!W().canPay(p, c)) return { ok: false, reason: T("missing", "Missing materials."), cost: c };
    return { ok: true, cost: c, a: a };
  }
  function bind(p, host, donor, i) {
    var c = canBind(p, host, donor, i); if (!c.ok) return c;
    W().pay(p, c.cost); var a = c.a;
    if (!Array.isArray(host.ashBound)) host.ashBound = [];
    host.ashBound.push({ id: a.id, name: a.name, mods: JSON.parse(JSON.stringify(a.mods || {})), prefix: !!a.prefix, tier: a.tier || 1, level: a.level || 1, from: donor.name || "" });
    p.inventory.items = p.inventory.items.filter(function (x) { return x.uid !== donor.uid; });
    (donor.sockets || []).filter(Boolean).forEach(function (ru) { if (root.ASHBOUND && ASHBOUND.give) ASHBOUND.give(ru); });
    if (root.ABForge) ABForge.addXp(p, amCfg().xp || 6); recalc();
    return { ok: true, toast: fill(T("amToast", "{affix} is bound into {host}."), { affix: a.name || a.id, host: host.name }) };
  }
  function modText(it, mods) { var m = root.ABPower && it ? ABPower.scaleMods(it, mods) : mods; try { if (root.abModLines) return root.abModLines(m).join(", "); } catch (e) {} return Object.keys(m || {}).map(function (k) { return k + " " + JSON.stringify(m[k]); }).join(", "); }
  function amHtml(s) {
    css(); var p = s.player, hs = hosts(p);
    if (!hs.length) return '<div class="card mut">' + esc(T("amNone", "No unique or set piece with an Ashmark. Uniques and set pieces roll 0-4 empty Ashmarks when they drop.")) + "</div>";
    if (!am.host || !hs.some(function (h) { return h.it.uid === am.host; })) am.host = hs[0].it.uid;
    var host = hs.find(function (h) { return h.it.uid === am.host; }).it;
    if (am.pend) {
      var d = W().findItem(p, am.pend.donor), a = d && (d.affixes || [])[am.pend.i], cb = d && canBind(p, host, d, am.pend.i);
      if (!a) am.pend = null;
      else return '<div class="card fconf" data-am-confirm="1"><div class="nm">' + esc(fill(T("amAsk", "Bind {affix} into {host}?"), { affix: a.name || a.id, host: host.name })) + '</div><div class="mut">' + esc(fill(T("amWarn", "{donor} will be consumed."), { donor: d.name })) + "</div>" +
        '<div><span class="tchip">T' + (a.tier || 1) + "</span>" + esc(modText(host, a.mods)) + '</div><div class="mut">' + costText(p, amCost(a)) + "</div>" +
        '<div class="fbtns">' + btn("am-yes", T("amYes", "Bind it"), cb.ok) + btn("am-no", T("cancel", "Cancel"), true, "", false) + "</div></div>";
    }
    var h = '<div class="mut" style="margin-bottom:4px">' + esc(T("amAbout", "Bind one affix from a normal item in your bag into an empty Ashmark. The donor is consumed.")) + "</div>";
    if (hs.length > 1) h += '<div class="fpick">' + hs.map(function (r) { return '<button type="button" data-bench-act="am-host" data-uid="' + esc(r.it.uid) + '" class="' + (root.ABBench && ABBench.pickCls ? ABBench.pickCls(r.it, r.it.uid === am.host ? "on" : "") : "") + '" style="' + (root.ABBench && ABBench.iconStyle ? ABBench.iconStyle(r.it, "pick") : "") + '" title="' + esc(r.it.name) + '">' + (r.worn ? '<span class="w">' + esc(T("worn", "worn")) + "</span>" : "") + W().icon(r.it) + "</button>"; }).join("") + "</div>";
    h += '<div class="card" data-am-host="' + esc(host.uid) + '"><div class="nm">' + esc(host.name) + ' <span class="mut">' + esc(rankLabel(host)) + " \u00b7 " + esc(fill(T("amMarks", "Ashmarks {used} / {max}"), { used: bound(host).length, max: host.ashPot || 0 })) + "</span></div>" +
      bound(host).map(function (b) { return '<div class="fa"><div class="t"><span class="tchip">T' + (b.tier || 1) + "</span>" + esc(modText(host, b.mods)) + ' <span class="mut">' + esc(fill(T("amFrom", "from {donor}"), { donor: b.from || "" })) + "</span></div></div>"; }).join("") +
      new Array(freeMarks(host) + 1).join('<div class="fa fempty"><div class="t mut">\u25c7 ' + esc(T("amEmpty", "Empty Ashmark")) + "</div></div>") + "</div>";
    var ds = donors(p);
    if (!freeMarks(host)) return h + '<div class="card mut">' + esc(T("amFull", "No empty Ashmark left.")) + "</div>";
    if (!ds.length) return h + '<div class="card mut">' + esc(T("amNoDonor", "No normal gear in your bag to take an affix from.")) + "</div>";
    return h + ds.map(function (d) {
      return '<div class="card" data-am-donor="' + esc(d.uid) + '"><div class="nm">' + esc(d.name) + ' <span class="mut">' + esc(rankLabel(d)) + "</span></div>" + d.affixes.map(function (a, i) {
        var c = canBind(p, host, d, i);
        return '<div class="fa" data-am-affix="' + i + '"><div class="t"><span class="tchip">T' + (a.tier || 1) + "</span>" + esc(modText(host, a.mods)) + '<div class="c">' + costText(p, amCost(a)) + (c.ok || c.reason === T("missing", "Missing materials.") ? "" : " \u00b7 " + esc(c.reason)) + "</div></div>" + btn("am-pick", T("amBtn", "Bind"), c.ok, ' data-uid="' + esc(d.uid) + '" data-i="' + i + '"') + "</div>";
      }).join("") + "</div>";
    }).join("");
  }
  function amAct(act, el, s) {
    var p = s.player;
    if (act === "am-host") { am.host = el.getAttribute("data-uid"); am.pend = null; return null; }
    if (act === "am-pick") { am.pend = { donor: el.getAttribute("data-uid"), i: +el.getAttribute("data-i") }; return null; }
    if (act === "am-no") { am.pend = null; return { ok: true, toast: T("amKept", "Nothing was bound."), kind: "good" }; }
    if (act === "am-yes") { var q = am.pend; am.pend = null; if (!q) return null; var host = W().findItem(p, am.host), d = W().findItem(p, q.donor); var r = bind(p, host, d, q.i); if (!r.ok && !r.toast) r.toast = r.reason; return r; }
    return null;
  }
  /* ---------- stat bag + tooltip chains ---------- */
  function chain() {
    if (chained) return;
    if (root.ABAwaken && ABAwaken.bagExtra) {
      chained = true;
      var ob = ABAwaken.bagExtra;
      ABAwaken.bagExtra = function (e, t, Z, V) {
        ob.apply(this, arguments);
        if (!ashOn() || !e || !Array.isArray(e.ashBound) || !e.ashBound.length) return;
        e.ashBound.forEach(function (b) {
          var mods = (root.ABFeel && ABFeel.affixMods ? ABFeel.affixMods(b, e.slot) : null) || b.mods;
          V(t, Z(root.ABPower ? ABPower.scaleMods(e, mods) : mods));
        });
      };
    }
    if (root.ABLeData && ABLeData.forgeHtml) {
      var of = ABLeData.forgeHtml;
      ABLeData.forgeHtml = function (it) {
        var h = of.apply(this, arguments);
        if (!ashOn() || !it || !Array.isArray(it.ashBound) || !it.ashBound.length) return h;
        return h + it.ashBound.map(function (b) { return '<span class="le-ashb" data-ash-bound="' + esc(b.id) + '">\u2726 ' + esc(modText(it, b.mods)) + "</span>"; }).join("");
      };
    }
  }
  /* ---------- skin ---------- */
  function css() {
    var A = root.ABUiArt && ABUiArt.data && ABUiArt.data();
    if (!root.document || (cssDone && (cssDone === 2 || !A))) return; cssDone = A ? 2 : 1;
    A = A || { chrome: { nine: {}, three: {} } };
    var old = document.getElementById("ab-forgeui-style"); if (old) old.remove();
    var nine = function (k, d) { return ((A.chrome || {}).nine || {})[k] || d; }, three = function (k, d) { return ((A.chrome || {}).three || {})[k] || d; };
    var F0 = "#ab-bench.forge", v = function (k) { return "var(--ua-" + k.replace(/_/g, "-") + ")"; }, P = "html.ua-ready #ab-bench.forge", pf = nine("panel_frame", 86), sw = nine("slot_well", 17), hn = nine("hud_frame", 26), bt = three("btn_iron", 65), tp = three("title_plaque", 100);
    var IRON = "background:none !important;border-color:transparent !important;box-shadow:0 2px 4px rgba(0,0,0,.45) !important;border-image:" + v("btn_iron") + " 0 " + bt + " fill / 0 14px stretch;font-family:var(--ua-label);letter-spacing:.02em;color:#d6c09c;text-shadow:0 1px 1px #000;border-radius:0 !important";
    var s = document.createElement("style"); s.id = "ab-forgeui-style";
    s.textContent = [
      "#ab-bench .fsec{margin-bottom:6px}#ab-bench .fsh{font-weight:700;margin:2px 0 4px;color:#ffcf96}#ab-bench .fsh .mut{font-weight:400}",
      "#ab-bench .fsm{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:6px}#ab-bench .fsm .card{margin:0;display:flex;align-items:center;gap:6px}#ab-bench .fsm .t{flex:1 1 auto;min-width:0}",
      "#ab-bench .fsub{display:flex;gap:6px;margin:0 0 6px}#ab-bench .fsub button{border:1px solid #6b5536;border-radius:12px;padding:3px 14px;font-size:12px;background:#2a1f17;color:#efe4d2;min-height:26px}#ab-bench .fsub button.on{background:#d9772e;color:#1b0f06;font-weight:700}",
      P + " .fsub button{" + "background:none;border-color:transparent;border-image:" + "var(--ua-btn-iron) 0 " + bt + " fill / 0 12px stretch;color:#d6c09c;font-family:var(--ua-label);border-radius:0}", P + " .fsub button.on{border-image-source:var(--ua-btn-ember);color:#ffeccc;font-weight:400}",
      "#ab-bench .fconf{border-color:#ffb060}#ab-bench .fbtns{display:flex;gap:8px;margin-top:8px;justify-content:flex-end}#ab-bench .fbtns .btn2{min-width:96px;min-height:32px}",
      "#ab-bench .fempty .t{color:#9a8468;font-style:italic}#ab-bench .fa{display:flex;align-items:center;gap:6px;padding:3px 0}#ab-bench .fa .t{flex:1 1 auto;min-width:0}",
      "#ab-bench .fbox{margin:0 0 8px 16px;padding:0;color:#d8c8b0;font-size:12px}#ab-bench .fbox li{margin:2px 0}",
      ".le-ashb{display:inline-block;font-size:10.5px;color:#f0b86a;margin-left:6px;white-space:nowrap}",
      // painted skin (decoration only; layout boxes unchanged)
      P + "{background:linear-gradient(180deg,rgba(40,22,12,.55),rgba(10,8,7,0) 90px),linear-gradient(rgba(13,10,9,.86),rgba(9,7,6,.93))," + v("panel_bg") + ";background-size:auto,auto,192px 192px;border-color:transparent;border-radius:4px}",
      P + "::before{content:'';position:absolute;inset:0;z-index:-1;pointer-events:none;border:26px solid transparent;border-image:" + v("panel_frame") + " " + pf + " / 26px stretch}",
      P + " .bh{padding:5px 10px 2px 12px}", P + " .wallet{padding:1px 14px 3px;line-height:1.4}", P + " .bb{padding:3px 12px 8px}",
      P + " .bh h2{font-family:var(--ua-title);font-weight:700;letter-spacing:.1em;font-size:15px;line-height:26px;color:#ecd6b0;text-shadow:0 1px 2px #000,0 0 10px rgba(255,140,60,.25);padding:0 16px;border:0 solid transparent;border-image:" + v("title_plaque") + " 0 " + tp + " fill / 0 15px stretch;white-space:nowrap}",
      P + " .bt button{" + IRON + ";padding:3px 11px;min-height:28px;font-size:12px}",
      P + " .bt button.on{border-image-source:" + v("btn_ember") + " !important;color:#ffeccc !important;font-weight:400}",
      P + " .btn2{" + IRON + ";padding:3px 12px;min-height:26px}", P + " .btn2.pri{border-image-source:" + v("btn_ember") + ";color:#ffe9c8;font-weight:400}",
      P + " .btn2[disabled]{filter:grayscale(.7) brightness(.75);opacity:.7}",
      P + " .bx{border-color:transparent;background:none;border-image:" + v("slot_well") + " " + sw + " fill / 8px;font-size:0;position:relative;width:32px;height:32px}",
      P + " .bx::after{content:'';position:absolute;inset:26%;background:" + v("g_close") + " center/contain no-repeat}",
      P + " .card{background:radial-gradient(circle at 50% 0,rgba(60,36,20,.35),rgba(0,0,0,0) 70%),rgba(16,11,8,.88);border-color:transparent;border-radius:2px;border-style:solid;border-image:" + v("hud_frame") + " " + hn + " / 9px / 1px stretch}",
      P + " .fconf{box-shadow:0 0 14px rgba(255,140,60,.35)}",
      P + " .fpick button{background:radial-gradient(circle at 50% 42%,rgba(60,36,20,.55),rgba(0,0,0,0) 70%);border-color:transparent;border-radius:2px;border-image:" + v("slot_well") + " " + sw + " fill / 6px}",
      P + " .fpick button.on{box-shadow:0 0 0 2px #ffb060 inset,0 0 10px rgba(255,150,60,.5)}",
      P + " .nm," + P + " .fsh{font-family:var(--ua-title);letter-spacing:.03em;color:#ecd6b0}",
      // test kit buttons in the wallet line (data/forge.json testKit)
      /* v87d (Scott: the test buttons were in the way of crafting): one small chip at the right end of the wallet line (a row no forge control
         uses), collapsed by default; tapping it shows the three test buttons in that same row, never over a crafting / forge control */
      "#ab-bench .wallet{position:relative}#ab-bench:has(.ftests) .wallet{min-height:34px;margin-top:4px;box-sizing:border-box;display:flex;align-items:center}",
      "#ab-bench .ftests{position:absolute;top:50%;right:6px;transform:translateY(-50%);display:flex;flex-direction:row-reverse;align-items:center;gap:6px;z-index:5}",
      "#ab-bench .ftests:not(.open) .ftest:not(.fchip){display:none}",
      "#ab-bench .ftest.fchip{min-width:0;min-height:32px;height:32px;padding:0 8px;font-size:10px;background:rgba(127,208,160,.22);color:#bfe8cf;border-color:rgba(127,208,160,.6)}",
      "#ab-bench .ftests .ftest:not(.fchip){min-height:32px;height:32px;min-width:0;font-size:10px}",
      P + ":has(.ftests) .wallet{padding-right:70px !important}",
      "#ab-bench .ftest{box-sizing:border-box;min-height:32px;min-width:72px;padding:0 10px;font:700 11px/1 sans-serif;letter-spacing:.04em;text-transform:uppercase;color:#1b0f06;background:#7fd0a0;border:1px solid #2e6b48;border-radius:8px}#ab-bench .ftest.t2{background:#9ec8ff;border-color:#36557e}#ab-bench .ftest.t3{background:#e8c07a;border-color:#8a6230}",
      // forge tier skins (decoration only: box-shadows, backgrounds and absolutely placed ornaments; no layout box changes)
      F0 + "[data-ft='2'] .bh{background:linear-gradient(180deg,rgba(110,60,28,.32),rgba(0,0,0,0))}",
      F0 + "[data-ft='3']::before{filter:sepia(.35) saturate(1.45) brightness(1.1)}",
      F0 + "[data-ft='3'] .bh{background:linear-gradient(180deg,rgba(150,105,45,.34),rgba(60,40,18,.12) 70%,rgba(0,0,0,0))}",
      F0 + "[data-ft='4']::before{filter:sepia(.85) saturate(2.3) hue-rotate(-8deg) brightness(1.32) drop-shadow(0 0 4px rgba(255,170,70,.55))}",
      F0 + "[data-ft='4'] .bh{background:linear-gradient(180deg,rgba(200,140,50,.36),rgba(110,70,20,.14) 70%,rgba(0,0,0,0))}",
      F0 + "[data-ft='5']::before{filter:sepia(.9) saturate(2.7) hue-rotate(-12deg) brightness(1.45) drop-shadow(0 0 7px rgba(255,140,40,.85))}",
      F0 + "[data-ft='5'] .bh{background:linear-gradient(180deg,rgba(255,150,50,.38),rgba(150,70,20,.16) 70%,rgba(0,0,0,0))}",
      F0 + "[data-ft='4']::after," + F0 + "[data-ft='5']::after{content:'';position:absolute;inset:3px;pointer-events:none;z-index:-1;background:" +
        ["top left", "top right", "bottom left", "bottom right"].map(function (c) { return "radial-gradient(circle at 50% 50%,#fff0c0 0 2px,#f0b050 3px,rgba(240,150,60,.55) 4.5px,rgba(0,0,0,0) 10px) " + c + "/20px 20px no-repeat"; }).join(",") + "}",
      F0 + "[data-ft='5']::after{background:" + ["top left", "top right", "bottom left", "bottom right"].map(function (c) { return "radial-gradient(circle at 50% 50%,#fff6d8 0 3px,#ffb040 4px,rgba(255,120,40,.6) 6px,rgba(0,0,0,0) 14px) " + c + "/28px 28px no-repeat"; }).join(",") + "}",
      F0 + "[data-ft='2']{box-shadow:inset 0 0 0 1px rgba(150,110,70,.55),0 0 10px rgba(0,0,0,.6)}",
      F0 + "[data-ft='2'] .bh h2{text-shadow:0 1px 2px #000,0 0 12px rgba(255,140,60,.45)}",
      F0 + "[data-ft='3']{box-shadow:inset 0 0 0 2px rgba(176,132,62,.8),inset 0 0 0 4px rgba(40,26,14,.9),inset 0 0 0 5px rgba(176,132,62,.45),0 0 12px rgba(255,140,60,.18)}",
      F0 + "[data-ft='3'] .bh,", F0 + "[data-ft='4'] .bh,", F0 + "[data-ft='5'] .bh{position:relative}",
      F0 + "[data-ft='3'] .bh::after{content:'';position:absolute;left:14px;right:14px;bottom:-1px;height:2px;pointer-events:none;background:linear-gradient(90deg,rgba(176,132,62,0),#b0843e 20%,#e0b060 50%,#b0843e 80%,rgba(176,132,62,0))}",
      F0 + "[data-ft='3'] .bh h2{color:#f0d6a0;text-shadow:0 1px 2px #000,0 0 12px rgba(255,170,80,.5)}",
      F0 + "[data-ft='4']{box-shadow:inset 0 0 0 2px #d8a84a,inset 0 0 0 4px rgba(30,18,8,.9),inset 0 0 0 6px rgba(216,168,74,.6),inset 0 0 26px rgba(255,140,50,.18),0 0 16px rgba(255,150,60,.32)}",
      F0 + "[data-ft='4'] .bh::after," + F0 + "[data-ft='5'] .bh::after{content:'';position:absolute;left:10px;right:10px;bottom:-3px;height:7px;pointer-events:none;background:radial-gradient(circle at 50% 50%,#ffe6a8 0 2px,#e0a040 3px,rgba(224,160,64,0) 4.5px) center/14px 7px no-repeat,linear-gradient(90deg,rgba(216,168,74,0),#d8a84a 15%,#ffe0a0 50%,#d8a84a 85%,rgba(216,168,74,0)) center/100% 2px no-repeat}",
      F0 + "[data-ft='4'] .bh h2," + F0 + "[data-ft='5'] .bh h2{color:#ffe2a6;text-shadow:0 1px 2px #000,0 0 10px rgba(255,190,90,.7),0 0 20px rgba(255,120,40,.35)}",
      F0 + "[data-ft='4'] .bt button.on," + F0 + "[data-ft='5'] .bt button.on{box-shadow:0 0 10px rgba(255,170,70,.55) !important}",
      F0 + "[data-ft='4'] .wallet .clv," + F0 + "[data-ft='5'] .wallet .clv{color:#ffe0a0;text-shadow:0 0 6px rgba(255,170,70,.6)}",
      F0 + "[data-ft='5']{background-image:radial-gradient(ellipse 40% 60px at 50% 0,rgba(255,120,40,.22),rgba(0,0,0,0)),radial-gradient(circle at 0 0,rgba(255,140,50,.25),rgba(0,0,0,0) 90px),radial-gradient(circle at 100% 0,rgba(255,140,50,.25),rgba(0,0,0,0) 90px),linear-gradient(rgba(13,10,9,.86),rgba(9,7,6,.93)),var(--ua-panel-bg,none) !important;background-size:auto,auto,auto,auto,192px 192px !important;box-shadow:inset 0 0 0 2px #ffcf70,inset 0 0 0 4px rgba(40,14,4,.9),inset 0 0 0 6px rgba(255,170,70,.7),inset 0 0 34px rgba(255,110,30,.28),0 0 22px rgba(255,130,40,.45);animation:ftglow 3.2s ease-in-out infinite}",
      F0 + "[data-ft='5'] .bh::before{content:'';position:absolute;left:50%;top:-6px;width:120px;height:10px;margin-left:-60px;pointer-events:none;background:radial-gradient(ellipse 50% 50% at 50% 50%,rgba(255,200,110,.9),rgba(255,120,40,0) 70%)}",
      "@keyframes ftglow{0%,100%{box-shadow:inset 0 0 0 2px #ffcf70,inset 0 0 0 4px rgba(40,14,4,.9),inset 0 0 0 6px rgba(255,170,70,.7),inset 0 0 34px rgba(255,110,30,.28),0 0 18px rgba(255,130,40,.38)}50%{box-shadow:inset 0 0 0 2px #ffe0a0,inset 0 0 0 4px rgba(40,14,4,.9),inset 0 0 0 6px rgba(255,190,90,.85),inset 0 0 44px rgba(255,120,40,.4),0 0 26px rgba(255,150,60,.6)}}",
      "@media (prefers-reduced-motion: reduce){" + F0 + "[data-ft='5']{animation:none}}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(s);
  }

  /* ---------- test kit (data/forge.json testKit; Scott's crafting test button; enabled:false for live) ---------- */
  function TK() { var t = (F() || {}).testKit; return t && t.enabled ? t : null; }
  var tkOpen = false; // v87d: collapsed by default (this session only)
  function testHtml() {
    var t = TK(); if (!t) return "";
    var y = t.tierButton !== false && root.ABForgeYard;
    return '<div class="ftests' + (tkOpen ? " open" : "") + '">' +
      '<button type="button" class="ftest fchip" data-forge-test="toggle" aria-expanded="' + (tkOpen ? "true" : "false") + '">' + esc(tkOpen ? T("testChipOpen", "Test \u25b8") : T("testChip", "Test \u25c2")) + "</button>" +
      '<button type="button" class="ftest" data-forge-test="kit">' + esc(T("testKit", "Test kit")) + "</button>" +
      ((t.feed && t.feed.enabled) ? '<button type="button" class="ftest" data-forge-test="feed">' + esc(T("testFeed", "Feed gear")) + "</button>" : "") +
      (y ? '<button type="button" class="ftest t2" data-forge-test="tier">' + esc(T("testTier", "Tier +")) + "</button>" : "") +
      (y ? '<button type="button" class="ftest t3" data-forge-test="reset">' + esc(T("testReset", "Reset")) + "</button>" : "") +
      "</div>";
  }
  function test(kind) {
    var t = TK(), s = root.ASHBOUND && ASHBOUND.state, p = s && s.player; if (!t || !p) return { ok: false, toast: "Test kit is off.", kind: "bad" };
    if (kind === "toggle") { tkOpen = !tkOpen; return null; }
    if (kind === "kit") {
      var got = [];
      Object.keys(t.mats || {}).forEach(function (id) { W().addMat(p, id, t.mats[id]); got.push(t.mats[id] + " " + W().matName(id)); });
      if (t.gold) { p.gold = (p.gold || 0) + t.gold; got.push(t.gold.toLocaleString("en-US") + " gold"); }
      return { ok: true, toast: fill(T("testKitToast", "Test kit: {got}."), { got: got.join(", ") }) };
    }
    if (kind === "feed") {   /* v88e/v88f (Scott pt957u/pt982u): staging only. Refill Hunger on every awakened item; raise the item worn in each main slot to at least that slot's saved stage / Ichor (never lowers) */
      var fd = t.feed || {}; if (!fd.enabled) return null;
      var aw = (((root.ASHBOUND_DATA || {}).power || {}).awaken || {}), mx = (aw.hunger && aw.hunger.max) || 100, itc = aw.ichorToStage || [];
      var eq = p.equipment || {}, all = [].concat(Object.values(eq), (p.inventory && p.inventory.items) || [], (p.stash && p.stash.items) || []), fed = [], rest = [], worn = {};
      Object.keys(eq).forEach(function (k) { if (eq[k]) worn[eq[k].uid] = k; });
      all.forEach(function (it) {
        if (!it || !it.awaken || typeof it.awaken !== "object") return;
        var a = it.awaken, slot = worn[it.uid], snap = slot ? (fd.restore || []).find(function (r) { return r.slot === slot; }) : null;
        if (snap) {
          a.asleep = false;   /* a slept item reads max stage 0, so clear it before the cap is read */
          var st0 = a.stage || 0, ic0 = a.ichor || 0, cap = root.ABAwaken && ABAwaken.eligible(it) ? ABAwaken.maxStage(it) : st0;
          var top = itc.length ? itc[itc.length - 1] : 1e9;
          a.stage = Math.max(st0, Math.min(snap.stage || 0, cap)); a.ichor = Math.max(ic0, Math.min(snap.ichor || 0, top));
          if (a.stage !== st0 || a.ichor !== ic0) { rest.push(it.name + " " + (a.stage || 0)); a.active = null; }
        }
        if (snap || (a.stage || 0) >= 1) { a.hunger = mx; a.starved = false; a.asleep = false; if (it.dormant) it.dormant = false; fed.push(it.name); }
      });
      if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc();
      return { ok: true, toast: fill(T("testFeedToast", "Fed: {fed}. Restored: {rest}."), { fed: fed.join(", ") || "none", rest: rest.join(", ") || "none needed" }) };
    }
    if (kind === "reset") {
      var Y = root.ABForgeYard; if (!Y) return null;
      p.craftXp = 0; p.craftingLevel = 1; Y.checkTier(p, true);
      return { ok: true, toast: T("testTierReset", "Test: forge back to tier 1.") };
    }
    if (kind === "tier") {
      var Y = root.ABForgeYard, L = (((F() || {}).tiers || {}).levels || []).slice().sort(function (a, b) { return a.tier - b.tier; }); if (!Y || !L.length) return null;
      var cur = Y.tier(p), nx = L.find(function (x) { return x.tier > cur; }), xpT = ((((root.ASHBOUND_DATA || {}).power || {}).crafting || {}).level || {}).xpToLevel || [];
      if (!nx) { var top = Y.tierInfo(cur); return { ok: true, toast: fill(T("testTierMax", "Already at {name} (tier {tier}). Use Reset to go back."), { name: top.name, tier: top.tier }) }; }
      p.craftXp = Math.max(p.craftXp || 0, xpT[nx.level] || 0); p.craftingLevel = Math.max(p.craftingLevel || 1, nx.level);
      Y.checkTier(p);
      var i = Y.tierInfo(Y.tier(p));
      return { ok: true, toast: fill(T("testTierToast", "Test: crafting level {level}, forge tier {tier} ({name})."), { level: ABForge.craftLevel(p), tier: i.tier, name: i.name }) };
    }
    return null;
  }
  var inited = false;
  function init() {
    if (inited || !F() || !root.ABBench) return; inited = true;
    css(); chain(); wrapSalvage();
    function doTransmute() {
      var ui = document.getElementById("ui") || document.body;
      var b = document.createElement("button");
      b.type = "button"; b.setAttribute("data-act", "transmute"); b.style.display = "none";
      ui.appendChild(b);
      try { b.click(); } finally { b.remove(); }
      return { ok: true };
    }
    ABBench.register({ id: "box", label: "Box", order: 60, html: function (s) { var h = boxHtml(); return h + (root.ABForge && ABForge.poolViewHtml && s ? ABForge.poolViewHtml(s.player) : ""); }, onClose: function () { if (root.ABForge && ABForge.poolClose) ABForge.poolClose(); }, onAct: function (act, el, s) {
    if (act.indexOf("pool-") === 0 && root.ABForge) return ABForge.poolAct(act, el, s);
    if (root.ABForge && ABForge.poolClose) ABForge.poolClose();
      if (act === "box-open") openBox();
      if (act === "transmute") return doTransmute();
      return null;
    } });
    ABBench.register({ id: "ashmarks", label: "Ashmarks", order: 50, html: amHtml, onAct: amAct, onClose: function () { am.pend = null; } });
  }
  function boot() { if (root.document && document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init(); }
  if (root.ASHBOUND_DATA_READY && root.ASHBOUND_DATA_READY.then) root.ASHBOUND_DATA_READY.then(boot, function () {}); else boot();
  if (root.addEventListener) root.addEventListener("ab-uiart", function (e) { if (e.detail && e.detail.ready && inited) css(); });
  root.ABForgeUI = { init: init, smelt: smelt, canSmelt: canSmelt, needsConfirm: needsConfirm, canBind: canBind, bind: bind, amCost: amCost, freeMarks: freeMarks, hosts: hosts, donors: donors,
    testHtml: testHtml, test: test, subView: function () { return sub; }, pending: function () { return { salvage: pend, ashmark: am.pend, host: am.host }; } };
})(typeof window !== "undefined" ? window : self);
