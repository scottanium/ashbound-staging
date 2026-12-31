/* v93m (TTPC-181 rest): unique flasks + one flask slot. Data: data/flasks.json.
   Empty slot (player.equipment.flask null/missing) = the v93f default potion, unchanged.
   An equipped unique flask replaces the default potion on the same HUD button (#flask-life) and cooldown sweep.
   Hooks into js/ab-flasks.js (use / paint / tooltip) and index.html (doll slot, equip allow-list, boss drops, item card). */
(function (root) {
  "use strict";
  function D() { return (root.ASHBOUND_DATA && root.ASHBOUND_DATA.flasks) || null; }
  function on() { var d = D(); return !!(d && d.enabled !== false && root.ABFlasks && ABFlasks.cooldownOn && ABFlasks.cooldownOn()); }
  function num(v, d) { v = +v; return isFinite(v) ? v : d; }
  function defs() { return (D() && D().flasks) || []; }
  function defOf(id) { var l = defs(); for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function isFlask(it) { return !!(it && it.flaskUnique && defOf(it.flaskId || it.uniqueId)); }
  function state() { return root.ASHBOUND && root.ASHBOUND.state; }
  function equipped(player) {
    if (!on() || !player || !player.equipment) return null;
    var it = player.equipment.flask;
    return isFlask(it) ? defOf(it.flaskId || it.uniqueId) : null;
  }
  function pct(v) { v = num(v, 0); return v > 1 ? v / 100 : v; }
  function flaskMul() { try { return root.ABTtpc && ABTtpc.flaskMul ? (+ABTtpc.flaskMul() || 0) : 1; } catch (e) { return 1; } }
  function healAmt(def, sheet) { return Math.max(0, Math.round(pct(def.healPct) * ((sheet && sheet.life) || 0) * flaskMul())); }
  function wardAmt(def, sheet) { return Math.max(0, Math.round(pct(def.wardPct) * ((sheet && sheet.life) || 0))); }
  function focusAmt(def, sheet) { return Math.max(0, Math.round(pct(def.focusPct) * ((sheet && sheet.mana) || 0))); }
  function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function fmtPct(p) { return String(Math.round(pct(p) * 1000) / 10); }
  function fill(tpl, map) { return String(tpl || "").replace(/\{(\w+)\}/g, function (_, k) { return map[k] != null ? map[k] : ""; }); }

  function uid() { return "fl" + Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36); }
  function make(id, ilvl) {
    var d = defOf(id); if (!d) return null;
    return { uid: uid(), flaskUnique: true, flaskId: d.id, uniqueId: d.id, name: d.name, rarity: "unique", tier: "legendary",
      slot: "flask", kind: "flask", baseId: null, w: 1, h: 2, ilvl: Math.max(d.qlvl || 1, ilvl || 0), reqLevel: d.qlvl || 1,
      reqStr: 0, reqDex: 0, hands: 1, dmgMin: 0, dmgMax: 0, defense: 0, dur: 0, durMax: 0, block: 0, sockets: [], socketMax: 0,
      affixes: [], fixedMods: null, setId: null, setItemId: null, runeword: null, flavor: d.flavor || "", identified: true, price: 400 + (d.qlvl || 1) * 20 };
  }

  // ---- use -------------------------------------------------------------------------------------------
  function buff(player, id, name, sec, mods, absorb) {
    player.buffs = (player.buffs || []).filter(function (b) { return b.id !== id; });
    var b = { id: id, name: name, remaining: sec, mods: mods || {} };
    if (absorb) { b.absorb = absorb; b.absorbMax = absorb; }
    player.buffs.push(b);
  }
  function debuffed(p) { return !!(p.poison && p.poison.t > 0) || p.slowT > 0 || p.hexT > 0; }
  function use(player, sheet) {
    var def = equipped(player); if (!def) return null;
    if (!player || !sheet || !(player.hp > 0)) return { ok: false };
    var F = root.ABFlasks, t = (D() && D().text) || {};
    var cd = player.flaskCd || (player.flaskCd = { life: 0, mana: 0 });
    var P = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.potion) || {};
    if (cd.life > 0) return { ok: false, reason: "cooldown", left: cd.life, toast: fill((P.text || {}).notReady || "Potion ready in {s} s.", { s: Math.ceil(cd.life) }) };
    var full = player.hp >= sheet.life;
    if (full && P.drinkAtFullLife === false && !(root.ABRework && ABRework.canDrinkAtFullLife(player))) {
      var useful = (def.effect === "focus" && player.mana < sheet.mana) || (def.effect === "ward") || (def.effect === "dr") ||
        (def.effect === "fleet" && (debuffed(player) || true));
      if (!useful || t.useAtFull === false) return { ok: false, reason: "full", toast: (P.text || {}).fullLife || "Life is already full." };
    }
    var before = player.hp, amt = healAmt(def, sheet), S = state();
    if (def.effect === "hot" && def.overSec > 0) {
      player.flaskHot = player.flaskHot || {};
      player.flaskHot.life = { left: amt, perSec: amt / def.overSec, overSec: def.overSec };
    } else {
      player.hp = Math.min(sheet.life, player.hp + amt);
      if (player.flaskHot) player.flaskHot.life = { left: 0, perSec: 0, overSec: 0 };
    }
    var extra = "";
    if (def.effect === "dr") buff(player, "flask_dr", def.name, num(def.drSec, 4), { dr: num(def.drPct, 0) });
    if (def.effect === "ward") { var w = wardAmt(def, sheet); buff(player, "flask_ward", def.name, num(def.wardSec, 5), {}, w); extra = "ward " + fmt(w); }
    if (def.effect === "focus") { var f0 = player.mana || 0; player.mana = Math.min(sheet.mana, f0 + focusAmt(def, sheet)); extra = "+" + fmt(player.mana - f0) + " Focus"; }
    if (def.effect === "fleet") {
      if (def.cleanse) { player.poison = null; player.slowT = 0; player.hexT = 0; }
      buff(player, "flask_fleet", def.name, num(def.moveSec, 3), { frw: num(def.movePct, 0) });
    }
    cd.life = Math.max(0.5, num(def.cooldownSec, 8));
    player.potionCdTotal = cd.life;
    return { ok: true, kind: "life", amount: amt, healed: Math.round(player.hp - before), instant: def.effect === "hot" ? 0 : amt, over: def.effect === "hot" ? amt : 0,
      overSec: def.overSec || 0, cooldown: true, flask: def.id, extra: extra };
  }

  // ---- text ------------------------------------------------------------------------------------------
  function lines(def, sheet) {
    var map = { heal: fmtPct(def.healPct * flaskMul()), healAmt: fmt(healAmt(def, sheet)), over: def.overSec, cd: def.cooldownSec,
      dr: def.drPct, drSec: def.drSec, ward: fmtPct(def.wardPct), wardAmt: fmt(wardAmt(def, sheet)), wardSec: def.wardSec,
      focus: fmtPct(def.focusPct), focusAmt: fmt(focusAmt(def, sheet)), move: def.movePct, moveSec: def.moveSec };
    return (def.lines || []).map(function (l) { return fill(l, map); });
  }
  function cardHtml(it) {
    if (!isFlask(it)) return "";
    var def = defOf(it.flaskId || it.uniqueId), S = state(), sheet = S && S.sheet;
    var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
    return '<div class="flask-card" data-flask="' + def.id + '">' + lines(def, sheet).map(function (l) { return '<div class="le-base flask-line">' + esc(l) + "</div>"; }).join("") + "</div>";
  }
  function tipLines(player, sheet) { var def = equipped(player); return def ? lines(def, sheet) : null; }

  // ---- icon ------------------------------------------------------------------------------------------
  function iconFor(def, rank) {
    try {
      if (root.ABIcons && ABIcons.url && ABIcons.ready()) {
        var u = ABIcons.url({ rarity: "potion", kind: "life", flaskPal: def.icon || null }, rank || "legendary");
        if (u) return '<img class="item-ico pic flask-ico" alt="" draggable="false" src="' + u + '">';
      }
    } catch (e) {}
    return "";
  }

  // ---- drops: bosses and rift bosses only ------------------------------------------------------------
  function source(e, m) {
    var w = (e && e.world) || {}, rift = w.kind === "rift" || w.id === "rift" || !!(m && m.riftDrop);
    var boss = !!(m && (m.riftDrop || m.rank === "boss" || m.boss));
    return boss ? (rift ? "riftBoss" : "boss") : null;
  }
  var stats = { rolls: 0, drops: 0 };
  function bossDrop(e, m, list, rng) {
    if (!on() || !m || !Array.isArray(list)) return null;
    var src = source(e, m); if (!src) return null;
    var dr = (D() && D().drops) || {};
    var chance = src === "riftBoss" ? num(dr.riftBossChancePct, num(dr.chancePct, 5)) : num(dr.chancePct, 5);
    rng = rng || Math.random;
    stats.rolls++;
    if (rng() * 100 >= chance) return null;
    var ml = (e.player && e.player.level) || m.mlvl || 1;
    if (root.abPlayerDropCtx) ml = root.abPlayerDropCtx.level;
    var pool = defs().filter(function (d) { return (d.qlvl || 1) <= ml; });
    if (!pool.length) return null;
    var it = make(pool[Math.floor(rng() * pool.length)].id, ml);
    if (it) { list.push(it); stats.drops++; }
    return it;
  }

  // ---- old saves: make sure the slot key exists (empty) ----------------------------------------------
  function ensureSlot(player) { if (player && player.equipment && player.equipment.flask === undefined) player.equipment.flask = null; }


  // ---- doll slot placement ---------------------------------------------------------------------
  // Landscape paper doll: bottom centre cell holds the name plate (name / class / gold). The Flask slot (44x56) takes the
  // cell's right part; the name plate moves to its left part and stacks its three short lines.
  function style() {
    if (typeof document === "undefined" || document.getElementById("ab-flaskslot-css")) return;
    var P = "html.ua-ready body[data-inv-profile=phoneLandscape] #panel ";
    var css = ".doll-compact .flask{grid-column:2;grid-row:5}" +
      P + ".doll-compact:has(.flask) .doll-name{grid-area:5 / 2;justify-self:start;width:90px;padding-right:1px}" +
      P + ".doll-compact:has(.flask) .doll-name b{font-size:11px;letter-spacing:.08em;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      P + ".doll-compact:has(.flask) .doll-name span{font-size:8.8px;white-space:nowrap}" +
      P + ".doll-compact .flask{grid-area:5 / 2;justify-self:end;width:40px;height:56px}" +
      "#panel .doll-compact .flask{grid-area:5 / 2}" +
      ".doll-compact .flask .slot-ico img,.doll-compact .flask .slot-ico svg{max-width:100%;max-height:100%}" +
      ".flask-card{display:block;width:100%}.flask-card .flask-line{display:block;color:#f0c98a}";
    var st = document.createElement("style"); st.id = "ab-flaskslot-css"; st.textContent = css; document.head.appendChild(st);
  }
  if (typeof document !== "undefined") { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", style); else style(); }
  root.ABFlaskSlot = { on: on, defs: defs, defOf: defOf, isFlask: isFlask, equipped: equipped, make: make, use: use, lines: lines,
    cardHtml: cardHtml, tipLines: tipLines, iconFor: iconFor, bossDrop: bossDrop, ensureSlot: ensureSlot, stats: stats, healAmt: healAmt };
})(typeof window !== "undefined" ? window : globalThis);
