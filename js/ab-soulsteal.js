/* r331 (Scott Dec 17): Stage 5 Awaken choice. A Stage 5 item keeps its current Stage 5 (Mimic Strike, or the item's own
   TTPC-308 Stage 5) unless the player chooses Soul-steal at the Awaken bench: feed another unique from the bag, which is consumed,
   and its unique effect becomes this item's Stage 5 (in place of the current one, never on top of it). "Keep" switches back.
   item.awaken.soul = { id, name, src }  (src = the consumed unique's scaling fields, so the stolen effect keeps ITS real numbers).
   Absent = current behavior, so existing saves load and play unchanged. SAVE_VERSION stays 9. */
(function (root) {
  "use strict";
  var done = false, pick = {}, pend = null;
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function DX() { return root.ABDistinct; }
  function A() { return root.ABAwaken; }
  function soul(it) { var a = it && it.awaken; var so = a && a.soul && a.soul.id ? a.soul : null;
    /* r369: a legacy self-stolen soul (r366 flag-on saves) is read as Devoured, never as a stolen Stage 5 */
    if (so && it.uniqueId && so.id === it.uniqueId && selfDevourOn()) return null;
    return so; }
  function stage5(it) { return !!(it && A() && ABAwaken.active && ABAwaken.active(it) >= 5); }
  /* r369: a legacy self-stolen soul is the Devoured state, not a stolen Stage 5 */
  function selfSoul(it) { var so = soul(it); return !!(so && it.uniqueId && so.id === it.uniqueId && selfDevourOn()); }
  function stolen(it) { return !!(soul(it) && !selfSoul(it) && stage5(it) && (!root.ABWear || !ABWear.active || ABWear.active(it))); }
  function proxy(so) {
    var s = Object.assign({}, so.src || {});
    s.uniqueId = so.id; s.uid = "soul-" + so.id; s.name = so.name; s.identified = true;
    delete s.awaken; if (so.src && so.src.awaken) s.awaken = Object.assign({}, so.src.awaken);
    return s;
  }
  function isDx(id) { return !!(DX() && DX().effDef && DX().effDef(id)); }
  /* plain text of the stolen effect with the consumed unique's real numbers */
  function stolenText(so) {
    if (!so) return "";
    var pr = proxy(so);
    if (isDx(so.id)) { var d = DX().effDef(so.id); return (d.name ? d.name + " \u2014 " : "") + DX().fillText(d.text, DX().scaled(d, pr), S(), pr); }
    try {
      var E = root.ABEffects, h = E && E.tooltipHtml ? E.tooltipHtml(pr) : "";
      var box = document.createElement("div"); box.innerHTML = h;
      var sig = box.querySelector(".unique-sig:not(.capstone)");
      if (sig) { sig.querySelectorAll(".unique-sig-idle,.unique-sig-override").forEach(function (x) { x.remove(); }); return sig.textContent.trim(); }
    } catch (e) {}
    return so.name || so.id;
  }
  function hasEffect(it) {
    if (!it || !it.uniqueId || it.identified === false) return false;
    if (isDx(it.uniqueId)) return true;
    try { return !!(root.ABEffects && ABEffects.resolved && ABEffects.resolved(it)); } catch (e) { return false; }
  }
  /* r342: an equipped item is never a donor, even if a save somehow lists it in the bag too */
  function isWorn(p, x) {
    var eq = (p && p.equipment) || {};
    for (var k in eq) if (eq[k] && (eq[k] === x || (x.uid && eq[k].uid === x.uid))) return true;
    if (p && p.consume && (p.consume === x || (x.uid && p.consume.uid === x.uid))) return true;
    return false;
  }
  function isLocked(p, x) {
    if (!x) return false;
    if (x.locked || x.favorite) return true;
    try { if (root.ABForge && ABForge.isProtected && ABForge.isProtected(p, x) && !isWorn(p, x)) return true; } catch (e) {}
    return false;
  }
  function donors(p, host) {
    return ((p && p.inventory && p.inventory.items) || []).filter(function (x) { return x && x !== host && x.uid !== (host && host.uid) && !isWorn(p, x) && hasEffect(x); });
  }
  function currentS5(it) {
    try { if (DX() && DX().stageText && DX().awDef && DX().awDef(it.uniqueId)) { var t = DX().stageText(it, 5); if (t) return t; } } catch (e) {}
    try { return ABAwaken.rewardStat ? ABAwaken.rewardStat(it, 5) : "Mimic Strike"; } catch (e) { return "Mimic Strike"; }
  }
  function isMimicS5(it) { return !(DX() && DX().replacesStage5 && DX().replacesStage5(it)); }
  function snapshot(d) {
    var s = {};
    ["ilvl", "tier", "rarity", "ashen", "enchantLevel", "forgeRank", "effect", "slot", "consumeMul", "consumeLevel", "baseId"].forEach(function (k) { if (d[k] !== undefined) s[k] = JSON.parse(JSON.stringify(d[k])); });
    if (d.awaken) s.awaken = JSON.parse(JSON.stringify(d.awaken));
    if (s.awaken) { delete s.awaken.soul; delete s.awaken.devoured; }
    return s;
  }
  function recalc() { if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc(); var s = S(); if (s && s.ui) s.ui.rev++; }
  function findItem(p, uid) { return A() && ABAwaken.findItem ? ABAwaken.findItem(p, uid) : null; }

  function stashGrids(p) {
    var out = [], tabs = [];
    var st = p && p.stashTabs; if (st && Array.isArray(st.tabs)) tabs = st.tabs;
    tabs.forEach(function (t) { if (t && Array.isArray(t.items) && out.indexOf(t) < 0) out.push(t); });
    if (p && p.stash && Array.isArray(p.stash.items) && out.indexOf(p.stash) < 0) out.push(p.stash);
    return out;
  }
  function returnSocketable(p, f) {
    var put = root.ASHBOUND && ASHBOUND.putItem;
    if (put) {
      if (put(p.inventory, f)) return "bag";
      var grids = stashGrids(p);
      for (var g = 0; g < grids.length; g++) if (put(grids[g], f)) return "stash";
      var s = S();
      if (root.ASHBOUND && ASHBOUND.dropAt && s && s.player && s.world && s.mode === "play") { try { ASHBOUND.dropAt(f, s.player.x, s.player.y); return "ground"; } catch (e) {} }
    }
    if (root.ASHBOUND && ASHBOUND.give) { ASHBOUND.give(f); return "give"; }
    p.inventory.items.push(f); return "bag";
  }
  function soulSteal(p, host, donorUid) {
    if (!host || !host.awaken || (host.awaken.stage || 0) < 5) return { ok: false, reason: "Only a Stage 5 item can soul-steal." };
    var inv = (p.inventory && p.inventory.items) || [], d = inv.find(function (x) { return x && x.uid === donorUid; });
    if (host.uid && donorUid === host.uid) return { ok: false, reason: "An item cannot steal its own soul." };
    if (!d || d === host) {
      var eq = (p && p.equipment) || {};
      for (var ek in eq) if (eq[ek] && eq[ek].uid === donorUid) return { ok: false, reason: (eq[ek].name || "That item") + " is equipped. Unequip it first." };
      return { ok: false, reason: "That unique is not in your bag." };
    }
    if (isWorn(p, d)) return { ok: false, reason: (d.name || "That item") + " is equipped. Unequip it first." };
    if (!hasEffect(d)) return { ok: false, reason: "That item has no unique effect to steal." };
    var selfD = sameSoul(host, d);
    if (selfD && selfDevourOn()) {
      if (devoured(host)) return { ok: false, reason: "It has already devoured its twin." };
    } else if (!allowSelfSoul() && selfD) return { ok: false, reason: "It already has this soul." };
    if (isLocked(p, d)) return { ok: false, reason: (d.name || "That item") + " is locked." };
    var so = { id: d.uniqueId, name: d.name || d.uniqueId, src: snapshot(d) };
    var txt = stolenText(so);
    p.inventory.items = inv.filter(function (x) { return x !== d; });
    /* r342: socketed gems / runes come back exactly like salvage (bag, then every stash tab, else the ground by the hero) */
    var back = ((d.sockets) || []).filter(Boolean), where = [];
    back.forEach(function (f) { where.push(returnSocketable(p, f)); });
    if (back.length) d.sockets = d.sockets.map(function () { return null; });
    if (selfD && selfDevourOn()) {
      /* devour: no soul is stored, so the item keeps its own Stage 5 and nothing can fire twice */
      host.awaken.devoured = true;
      /* the soul is itself, so the item goes back to its own Stage 5 (a previously stolen foreign soul is dropped) */
      if (host.awaken.soul) delete host.awaken.soul;
      delete pick[host.uid];
      recalc();
      var mwd = root.ABRework && ABRework.moveWhileDevour ? ABRework.moveWhileDevour(host) : null;
      return { ok: true, devoured: true, toast: host.name + " devoured its twin! " + (mwd ? mwd.text : "Its unique effect grows stronger (+" + devourPct(host.uniqueId) + "%).") + (back.length ? " (" + back.length + (back.length === 1 ? " socketed gem or rune" : " socketed gems and runes") + " returned)" : "") };
    }
    host.awaken.soul = so;
    delete pick[host.uid];
    recalc();
    return { ok: true, toast: host.name + " steals " + so.name + "'s soul: " + txt + (back.length ? " (" + back.length + (back.length === 1 ? " socketed gem or rune" : " socketed gems and runes") + " returned" + (where.indexOf("ground") >= 0 ? " to the ground" : where.indexOf("stash") >= 0 ? ", some to your stash" : " to your bag") + ")" : "") };
  }
  function soulKeep(p, host) {
    if (!host || !host.awaken) return { ok: false, reason: "Item not found." };
    if (host.awaken.soul) { delete host.awaken.soul; recalc(); }
    delete pick[host.uid];
    return { ok: true, toast: host.name + " keeps " + (isMimicS5(host) ? "Mimic Strike" : "its own Stage 5") + "." };
  }

  /* ---------- combat ---------- */
  function wornSouls(p) {
    var out = [], eq = (p && p.equipment) || {};
    for (var k in eq) { var it = eq[k]; if (it && stolen(it)) out.push(it); }
    return out;
  }
  /* proxies for stolen legacy effects; the v88u best-copy rule only drops one when the same consumed unique is worn */
  function stolenLegacyProxies(p) {
    var out = [], wornIds = {}, eq = (p && p.equipment) || {};
    for (var k in eq) if (eq[k] && eq[k].uniqueId) wornIds[eq[k].uniqueId] = 1;
    wornSouls(p).forEach(function (it) {
      var so = soul(it); if (isDx(so.id) || wornIds[so.id]) return;
      if (selfDevourOn() && so.id === it.uniqueId) return;
      if (out.some(function (x) { return x.uniqueId === so.id; })) return;
      var pr = proxy(so); pr.soulHost = it.uid; pr.soulProxy = true; out.push(pr);
    });
    return out;
  }
  function stolenDistinct(p) {
    /* r366 (Scott t2323u): same dedupe as stolenLegacyProxies. A stolen distinct effect is skipped when any worn item already
       has that uniqueId (e.g. a Stage 5 Uncooled Fang that soul-stole another Uncooled Fang), and only one copy of each stolen id runs
       (two worn items that each stole the same distinct unique). */
    var out = [], wornIds = {}, eq = (p && p.equipment) || {};
    for (var k in eq) if (eq[k] && eq[k].uniqueId) wornIds[eq[k].uniqueId] = 1;
    wornSouls(p).forEach(function (it) {
      var so = soul(it); if (!isDx(so.id)) return;
      if (selfDevourOn() && so.id === it.uniqueId) return; /* r369: legacy self-stolen soul = Devoured, never a second copy */
      /* r369: the combat dedupe always applies now (a stolen effect never runs twice, whatever allowSelfSoul says) */
      if (wornIds[so.id]) return; if (out.some(function (x) { return x.id === so.id; })) return;
      var pr = proxy(so); out.push({ item: pr, id: so.id, d: DX().effDef(so.id), n: DX().scaled(DX().effDef(so.id), pr), soul: it.uid });
    });
    return out;
  }
  /* r366: data/unique-effects.json soulSteal.allowSelfSoul (default false). false = a host cannot soul-steal a copy of itself and stolen
     distinct effects are deduped (skipped if a worn item already has that uniqueId; one copy per stolen id). true = self-steal is allowed
     and a self-stolen / duplicate stolen distinct effect runs as an extra copy. */
  function allowSelfSoul() { var c = ((root.ASHBOUND_DATA || {}).uniqueEffects || {}).soulSteal || {}; return c.allowSelfSoul === true; }
  /* r366 (Scott t2323u): a host cannot soul-steal a donor that is the same unique as itself (it already has that effect). */
  /* r369 (Scott t2333u, N-SelfDevourCannibal): a Stage 5 unique that consumes a copy of ITSELF does not gain a second copy of its
     effect. It gains a hidden "Devoured" state: its own unique effect is empowered by a per-unique multiplier (never above 1.3x),
     and it keeps its own Stage 5 (the soul is itself). Stored as item.awaken.devoured = true (optional; missing = not devoured,
     SAVE_VERSION stays 9). data/unique-effects.json soulSteal.selfDevour.enabled (default true); false restores the r366 refusal. */
  function sdCfg() { return (((root.ASHBOUND_DATA || {}).uniqueEffects || {}).soulSteal || {}).selfDevour || {}; }
  function selfDevourOn() { return sdCfg().enabled === true; }
  function devourPct(id) {
    var c = sdCfg(), m = (c.pct || {})[id], v = typeof m === "number" ? m : (typeof c.defaultPct === "number" ? c.defaultPct : 20);
    var cap = typeof c.maxPct === "number" ? c.maxPct : 30;
    return Math.max(0, Math.min(cap, v));
  }
  /* legacy r366 saves: a self-stolen soul (soul.id === own uniqueId) reads as Devoured */
  function devoured(it) {
    if (!it || !it.awaken || !selfDevourOn()) return false;
    if (it.awaken.devoured === true) return true;
    var so = it.awaken.soul; return !!(so && so.id && it.uniqueId && so.id === it.uniqueId);
  }
  function devourMul(it) { return devoured(it) ? 1 + devourPct(it.uniqueId) / 100 : 1; }
  function devourLive(it) { return devoured(it) && stage5(it) && (!root.ABWear || !ABWear.active || ABWear.active(it)); }
  var devourReading = false;
  function devourText(it) {
    if (!it) return "";
    try {
      if (isDx(it.uniqueId)) { var d = DX().effDef(it.uniqueId); return (d.name ? d.name + " \u2014 " : "") + DX().fillText(d.text, DX().scaled(d, it), S(), it); }
      /* legacy: read the printed unique-effect line itself, so the Devoured line shows the same real numbers as the card */
      if (devourReading) return "";
      devourReading = true;
      var E = root.ABEffects, h = "";
      try { h = E && E.tooltipHtml ? E.tooltipHtml(it) : ""; } finally { devourReading = false; }
      var box = document.createElement("div"); box.innerHTML = h;
      var sig = box.querySelector(".unique-sig:not(.capstone):not(.dx-devoured)");
      if (sig) { sig.querySelectorAll(".unique-sig-idle,.unique-sig-override").forEach(function (x) { x.remove(); }); return sig.textContent.trim().replace(/\s+/g, " "); }
    } catch (e) {}
    return "";
  }
  function sameSoul(host, d) { return !!(host && d && host.uniqueId && d.uniqueId === host.uniqueId); }
  function patchEffects() {
    var E = root.ABEffects; if (!E || E.__soul) return;
    /* legacy engine: a stolen legacy effect runs from a proxy of the consumed unique (its own scaling), only while the host fights at Stage 5 */
    var tt = E.tooltipHtml;
    E.tooltipHtml = function (item) {
      var html = tt ? tt.apply(this, arguments) || "" : "";
      try { html = cardSoul(item, html); } catch (e) {}
      return html;
    };
    /* r369: legacy (non-distinct) unique effects are empowered through resolved(), which combat and the tooltip both read. */
    var rs0 = E.resolved;
    if (typeof rs0 === "function") E.resolved = function (item) {
      var r = rs0.apply(this, arguments);
      try {
        if (r && r.nums && !r.distinct && !r.runewordSig && !r.capstone && item && !item.soulProxy && devoured(item)) {
          var dm = devourMul(item), o = Object.assign({}, r.nums);
          for (var k in o) if (LEGACY_DEVOUR_KEYS.indexOf(k) >= 0 && typeof o[k] === "number") o[k] = Math.round(o[k] * dm * 10) / 10;
          /* r369b: an extra-projectile count is floored in combat, so a fractional boost would vanish: round it up */
          if (typeof o.projectiles === "number" && r.nums && typeof r.nums.projectiles === "number" && o.projectiles > r.nums.projectiles) o.projectiles = Math.ceil(o.projectiles - 1e-9);
          if (typeof o.jumps === "number" && typeof r.nums.jumps === "number" && o.jumps > r.nums.jumps) o.jumps = Math.ceil(o.jumps - 1e-9);
          /* r369b: hpPct is an "above X% life" threshold on these (raising it would weaken them): leave it */
          if (r.type && (r.type.id === "untouched_prey" || r.type.id === "unbroken_kiln") && r.nums && typeof r.nums.hpPct === "number") o.hpPct = r.nums.hpPct;
          o._devour = dm; r = Object.assign({}, r, { nums: o });
        }
      } catch (e) {}
      return r;
    };
    E.__soul = true;
  }
  var LEGACY_DEVOUR_KEYS = ["pct", "lifePct", "maxPct", "wardPct", "leechPct", "damage", "heal", "absorb", "absorbMax", "mana", "manaGain", "amount", "move", "ias", "fcr", "cdCut", "hpPct", "healPct", "manaPct", "splashPct", "pulsePct", "extraDmgPct", "sameTargetPct", "speedPct", "dr", "reducePct", "revengePct", "bankPct", "sharePct", "perStackPct", "breakBonusPct", "servantEchoPct", "playerEchoPct", "skillSpeedPct", "extraApsPct", "maxBonusPct", "crit", "duration", "extraDur", "extraDmgPct", "extraApsPct", "projectiles", "skillSpeedPct", "servantEchoPct", "playerEchoPct", "jumpPct", "lingerPct", "bitePct", "windowSec", "jumps", "lingerSec", "elemPenCap", "chillSec"];
  function score(fx) {
    var keys = ((((root.ASHBOUND_DATA || {}).uniqueEffects || {}).duplicates || {}).scoreKeys) || ["pct", "damage", "heal", "absorb", "mana", "amount", "move", "ias", "duration", "chance"], n = fx && fx.nums || {};
    for (var i = 0; i < keys.length; i++) if (typeof n[keys[i]] === "number") return n[keys[i]] * ((keys[i] === "damage" || keys[i] === "pct") && typeof n.chance === "number" ? n.chance / 100 : 1);
    return 0;
  }
  /* card: the Stage 5 line becomes the stolen effect (distinct items print Stage 5 in .dx-aw too) */
  function cardSoul(item, html) {
    try { html = cardDevour(item, html); } catch (e) {}
    var so = soul(item); if (!so || !root.document || (selfDevourOn() && so.id === item.uniqueId)) return html;
    var on5 = stage5(item), txt = stolenText(so);
    var box = document.createElement("div"); box.innerHTML = html;
    var line = '<span class="unique-sig-name">Soul-stolen from ' + esc(so.name) + ":</span> " + esc(txt) + (on5 ? "" : ' <span class="mut">(dormant: needs Stage 5 awake)</span>');
    var m = box.querySelector(".le-mimic, [data-aw-mimic]");
    var d5 = box.querySelector('[data-dx-aw="5"]');
    if (d5) { var h = d5.querySelector(".dx-aw-h"); d5.innerHTML = (h ? h.outerHTML : "") + " " + line; d5.setAttribute("data-soul", so.id); }
    if (m) { m.innerHTML = line; m.setAttribute("data-soul", so.id); }
    var foldPrints = false;
    try { foldPrints = !it_dx(item) && !!(A() && ABAwaken.cardFold && ABAwaken.cardFold(item)); } catch (e) { foldPrints = false; }
    if (!d5 && !m && !foldPrints && A() && ABAwaken.stage && ABAwaken.stage(item) >= 5) box.insertAdjacentHTML("beforeend", '<div class="unique-sig le-mimic" data-soul="' + esc(so.id) + '">' + line + "</div>");
    return box.innerHTML;
  }
  /* r369: card line, only once the item has devoured its twin (nothing hints at it before). Prints the empowered real numbers. */
  function cardDevour(item, html) {
    if (devourReading) return html;
    if (!devoured(item) || !root.document) return html;
    var box = document.createElement("div"); box.innerHTML = html;
    if (box.querySelector("[data-devoured]")) return html;
    var live = stage5(item);
    var mwd = root.ABRework && ABRework.moveWhileDevour ? ABRework.moveWhileDevour(item) : null;
    var line = mwd ? '<div class="unique-sig dx-devoured" data-devoured="1"><span class="unique-sig-name">Devoured its twin</span> ' + esc(mwd.text) + "</div>" : '<div class="unique-sig dx-devoured" data-devoured="1"><span class="unique-sig-name">Devoured its twin</span> Its unique effect is ' + devourPct(item.uniqueId) + '% stronger: ' + esc(devourText(item)) + "</div>";
    var sig = box.querySelector(".dx-sig") || box.querySelector(".unique-sig:not(.capstone)");
    if (sig) sig.insertAdjacentHTML("afterend", line); else box.insertAdjacentHTML("beforeend", line);
    return box.innerHTML;
  }
  function it_dx(e) { try { return !!(e && e.uniqueId && DX().awDef(e.uniqueId)); } catch (x) { return false; } }
  function patchAwaken() {
    var W = A(); if (!W || W.__soul) return;
    var tickSkip = function (it) { return !!soul(it); };
    /* Mimic Strike: skip when this item soul-stole (checked each frame through worn list) */
    var cf = W.cardFold;
    W.cardFold = function (e) {
      var r = cf.apply(this, arguments), so = soul(e);
      if (!so) return r;
      var mim = "Soul-stolen from " + so.name + ": " + stolenText(so) + (stage5(e) ? "" : " (dormant: needs Stage 5 awake)");
      if (!r) return mim ? { mimic: mim, affixes: (e.affixes || []).slice(), fixed: e.fixedMods ? { name: "", mods: e.fixedMods, _u: e } : null, extra: [], note: "" } : r;
      r = Object.assign({}, r); r.mimic = (DX() && DX().awDef && it_dx(e)) ? "" : mim; return r;
    };
    var rr = W.rewardRows;
    W.rewardRows = function (item, upTo) {
      var rows = rr.apply(this, arguments), so = soul(item);
      if (!so) return rows;
      return rows.map(function (r) { return r.n === 5 ? { n: 5, name: r.name, line: "Soul-stolen from " + so.name + ": " + stolenText(so), stat: "" } : r; });
    };
    var bl = W.block;
    if (typeof bl === "function") W.block = function (item) {
      var h = bl.apply(this, arguments), so = soul(item);
      if (!so || !h) return h;
      try {
        var box = document.createElement("div"); box.innerHTML = h;
        var ls = box.querySelectorAll(".aw-l");
        for (var i = 0; i < ls.length; i++) if (/^\u2726 Awaken 5|^Awaken 5|Mimic/.test(ls[i].textContent.trim()) && i === ls.length - 1 || /^[\u2726 ]*Awaken 5/.test(ls[i].textContent.trim())) { ls[i].textContent = "\u2726 Awaken 5: Soul-stolen from " + so.name + ": " + stolenText(so); }
        return box.innerHTML;
      } catch (e) { return h; }
    };
    var bh = null;
    W.__soul = true; W.__soulSkip = tickSkip;
  }

  /* ---------- bench UI ---------- */
  function benchSoul(p, it) {
    var so = soul(it), uid = esc(it.uid), cur = currentS5(it), keepName = isMimicS5(it) ? "Mimic Strike" : "its own Stage 5";
    var o = '<div class="aw-soul" data-soul-row="' + uid + '"><div class="aw-soul-h">Stage 5 choice</div>';
    o += '<div class="aw-l aw-soul-now">Now: ' + (so ? "Soul-stolen from " + esc(so.name) + ": " + esc(stolenText(so)) : esc(cur)) + "</div>";
    o += '<div class="aw-soul-btns"><button type="button" class="btn2' + (so ? "" : " pri") + '" data-bench-act="soul-keep" data-uid="' + uid + '">' + (so ? "Keep " + esc(keepName) + " instead" : "Keep " + esc(keepName)) + "</button>" +
      '<button type="button" class="btn2' + (pick[it.uid] ? " pri" : "") + '" data-bench-act="soul-open" data-uid="' + uid + '">' + (so ? "Soul-steal another unique\u2026" : "Soul-steal\u2026") + "</button></div>";
    if (pick[it.uid]) {
      var ds = donors(p, it);
      o += '<div class="aw-soul-list"><div class="mut">Feed one unique from your bag. It is consumed, and its unique effect becomes this item\'s Stage 5 in place of the current one.</div>';
      if (!ds.length) o += '<div class="mut">No unique with a unique effect in your bag.</div>';
      ds.forEach(function (d) {
        var pso = { id: d.uniqueId, name: d.name, src: snapshot(d) }, key = it.uid + "|" + d.uid;
        var armed = pend && pend.key === key && Date.now() - pend.t < 6000;
        o += '<div class="aw-soul-d"><div class="aw-l"><b>' + esc(d.name) + "</b>" + (isLocked(p, d) ? ' <span class="no">locked</span>' : "") + '</div><div class="aw-l">' + esc(stolenText(pso)) + "</div>" +
          '<button type="button" class="btn2" data-bench-act="soul-steal" data-uid="' + uid + '" data-donor="' + esc(d.uid) + '"' + (isLocked(p, d) || (sameSoul(it, d) && (selfDevourOn() ? devoured(it) : !allowSelfSoul())) ? " disabled" : "") + ">" + (armed ? "Tap again: consume " + esc(d.name) : "Steal its soul") + "</button>" +
          (sameSoul(it, d) && selfDevourOn() && devoured(it) ? '<div class="aw-l no" data-soul-same="1">It has already devoured its twin.</div>' : (!selfDevourOn() && !allowSelfSoul() && sameSoul(it, d) ? '<div class="aw-l no" data-soul-same="1">It already has this soul.</div>' : "")) + "</div>";
      });
      o += "</div>";
    }
    return o + "</div>";
  }
  function patchBench() {
    var W = A(); if (!W || W.__soulBench || !root.ABBench) return;
    /* wrap the registered tab by re-registering with wrapped html/onAct */
    var tabs = ABBench.tabs ? (typeof ABBench.tabs === "function" ? ABBench.tabs() : ABBench.tabs) : null;
    var tab = tabs && tabs.find ? tabs.find(function (t) { return t.id === "awaken"; }) : null;
    if (!tab) return;
    var h0 = tab.html, a0 = tab.onAct;
    tab.html = function (s, st) {
      var html = h0.apply(this, arguments);
      try {
        var box = document.createElement("div"); box.innerHTML = html;
        box.querySelectorAll("[data-aw-row]").forEach(function (row) {
          var it = findItem(s.player, row.getAttribute("data-aw-row"));
          if (it && it.awaken && (it.awaken.stage || 0) >= 5) {
            row.insertAdjacentHTML("beforeend", benchSoul(s.player, it));
            /* the bench prints its stage list from a private copy of rewardRows, so rewrite the Stage 5 row here with the same text */
            var rows = row.querySelectorAll(".aw-rw .aw-l"), ls = null;
            for (var i = 0; i < rows.length; i++) if (/^Stage 5\b/.test(rows[i].textContent.trim())) ls = rows[i];
            if (ls) {
              var r5 = null; try { r5 = ABAwaken.rewardRows(it, 5).find(function (x) { return x.n === 5; }); } catch (e) {}
              if (r5) ls.textContent = "Stage 5 \u00b7 " + r5.name + ": " + r5.line + (r5.stat ? " \u2192 " + r5.stat : "");
            }
          }
        });
        html = box.innerHTML;
      } catch (e) {}
      return html;
    };
    tab.onAct = function (act, el, s, st) {
      var uid = el.getAttribute("data-uid"), it = findItem(s.player, uid);
      if (act === "soul-open") { if (it) pick[uid] = !pick[uid]; pend = null; return { ok: true }; }
      if (act === "soul-keep") { pend = null; return it ? soulKeep(s.player, it) : { ok: false, toast: "Item not found." }; }
      if (act === "soul-steal") {
        var d = el.getAttribute("data-donor"), key = uid + "|" + d;
        if (!(pend && pend.key === key && Date.now() - pend.t < 6000)) { pend = { key: key, t: Date.now() }; var dn = it ? findItem(s.player, d) : null;
        if (it && dn && selfDevourOn() && sameSoul(it, dn)) return { ok: false, toast: "Tap again to consume that unique.", kind: "bad" };
        return { ok: false, toast: "Tap again to consume that unique. Its soul replaces this item's Stage 5.", kind: "bad" }; }
        pend = null; return soulSteal(s.player, it, d);
      }
      return a0.apply(this, arguments);
    };
    W.__soulBench = true;
  }
  function css() {
    if (!root.document || document.getElementById("ab-soul-style")) return;
    var st = document.createElement("style"); st.id = "ab-soul-style";
    st.textContent = ".aw-soul{margin-top:6px;padding:5px 7px;border:1px solid #5a3d6e;border-radius:8px;background:linear-gradient(180deg,rgba(58,30,70,.35),rgba(30,16,36,.35))}.aw-soul-h{font-weight:700;color:#d9a6ff;font-size:12px}.aw-soul .aw-l{font-size:11px;color:#d8c8ae;overflow-wrap:anywhere}.aw-soul-now{color:#ffcf7a!important}.aw-soul-btns{display:flex;gap:5px;flex-wrap:wrap;margin-top:4px}.aw-soul-list{margin-top:4px}.aw-soul-d{margin:4px 0;padding:3px 5px;border-top:1px solid rgba(160,110,190,.3)}.aw-soul-d .btn2{margin-top:2px}";
    (document.head || document.documentElement).appendChild(st);
  }

  /* Mimic Strike suppression: wrap the tick path by guarding mimic via replacesStage5-like check.
     ab-awaken tick calls ABDistinct.replacesStage5(it); extend it to also report a stolen soul. */
  function patchMimic() {
    if (!DX() || DX().__soulMimic || !DX().replacesStage5) return;
    var r0 = DX().replacesStage5;
    DX().replacesStage5 = function (it) { return r0.apply(this, arguments) || (!!soul(it) && !selfSoul(it)); };
    DX().__soulMimic = true;
  }
  function install() { css(); patchEffects(); patchAwaken(); patchMimic(); patchBench(); }
  install();
  if (root.document) { document.addEventListener("DOMContentLoaded", install); var n = 0, iv = setInterval(function () { install(); if (++n > 60) clearInterval(iv); }, 250); }
  root.ABSoulSteal = { install: install, soul: soul, stolen: stolen, stolenText: stolenText, stolenDistinct: stolenDistinct, stolenLegacyProxies: stolenLegacyProxies, soulSteal: soulSteal, allowSelfSoul: allowSelfSoul, selfDevourOn: selfDevourOn, devoured: devoured, devourMul: devourMul, devourPct: devourPct, devourText: devourText, soulKeep: soulKeep, donors: donors, proxy: proxy, currentS5: currentS5 };
})(typeof window !== "undefined" ? window : globalThis);
