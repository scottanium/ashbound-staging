/* v84q Awaken / Suppress / Hunger (power-notes/DESIGN.md 2b). Numbers: data/power.json "awaken"; art: data/awaken-art.json.
   item.awaken = {stage, active (null = follows stage; lower = Suppressed), ichor, hunger, starved, asleep}
   - Main slots only (weapon, armor, helm, offhand). Max stage by rarity (Elite/Epic 1, Legendary 2, Fabled 3, Mythical 5);
     runeword items use max(rarity stages, runewordMaxStage (3)). Item Power reads the active stage (js/ab-power.js).
   - Ichor: worn items earn it from kills; reaching the next threshold awakens the item automatically, with no material, gold or
     crafting-level cost. Crafting materials sit in player.craftMats (no bag space).
   - Hunger from stage 3: drains in combat, fills on kills; at 0 the item is Starved (bites 1% max life/s, never lethal,
     fights one stage lower). Suppress is free; raising it again needs combatWindowSec + raiseDelaySec out of combat.
   - Stage unlocks: 1 best affix +20%; 2 themed hidden affix; 3 signature +50% (ABPower.effectMul); 5 Mimic Strike.
   - Folds the old Consume slot: SAVE_VERSION 9 migration puts the consumed item back on the hero at stage
     floor(consumeLevel / 4) (capped by rarity); Remnants stay. Stage 5 items can be put to Sleep for a Remnant. */
(function (root) {
  "use strict";
  var lastCombat = -1e9, lastMimicCombat = -1e9, mimicFired = 0, mimicT = {}, cssDone = false, bound = false;
  function D() { return root.ASHBOUND_DATA || {}; }
  function P() { return D().power || {}; }
  function C() { return P().awaken || {}; }
  function on() { return !!(root.ABPower && ABPower.on() && P().awaken); }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }
  /* ---------- materials wallet ---------- */
  function wallet(p) { if (!p.craftMats || typeof p.craftMats !== "object") p.craftMats = {}; return p.craftMats; }
  function matName(id) {
    var n = (C().gateMatNames || {})[id]; if (n) return n;
    var cm = (P().crafting || {}).materials || {}; if (cm[id]) return cm[id].name;
    var m = ((D().consume || {}).materials || {})[id]; return m ? m.name : id;
  }
  function count(p, id) {
    if (id === "gold") return p.gold || 0;
    var n = wallet(p)[id] || 0;
    if (root.ABCraft && ABCraft.countMat) n += ABCraft.countMat(p, id);
    return n;
  }
  function canPay(p, cost) { for (var k in cost || {}) if (count(p, k) < cost[k]) return false; return true; }
  function pay(p, cost) {
    if (!canPay(p, cost)) return false;
    for (var k in cost) {
      var need = cost[k];
      if (k === "gold") { p.gold -= need; continue; }
      var w = wallet(p), take = Math.min(w[k] || 0, need); w[k] = (w[k] || 0) - take; if (!w[k]) delete w[k]; need -= take;
      if (need > 0 && root.ABCraft && ABCraft.spendMat) ABCraft.spendMat(p, k, need, root.ASHBOUND && ASHBOUND.removeHook ? { remove: ASHBOUND.removeHook } : null);
    }
    return true;
  }
  function retired(id) { var r = C().retiredMats; return !!(r && Object.prototype.hasOwnProperty.call(r, id)); }
  function addMat(p, id, n) {
    var w = wallet(p);
    if (on() && retired(id)) { w.ichor_shard = (w.ichor_shard || 0) + (n || 1) * C().retiredMats[id]; return 0; }
    w[id] = (w[id] || 0) + (n || 1); return w[id];
  }
  function costText(p, cost) {
    var out = []; for (var k in cost || {}) { var have = count(p, k), ok = have >= cost[k];
      out.push('<span class="' + (ok ? "ok" : "no") + '">' + (k === "gold" ? fmt(cost[k]) + " gold" : cost[k] + " " + esc(matName(k))) + " (" + fmt(have) + ")</span>"); }
    return out.join(" \u00b7 ") || '<span class="ok">free</span>';
  }
  function walletText(p) {
    var w = wallet(p), parts = [];
    var order = (on() ? [] : ["wake_oil", "heart_cinder", "mimic_heart"]).concat(Object.keys(((P().crafting || {}).materials) || {}));
    order.forEach(function (k) { var n = count(p, k); if (n) parts.push(esc(matName(k)) + " " + fmt(n)); });
    parts.push(fmt(p.gold || 0) + " gold");
    return parts.join(" \u00b7 ");
  }
  /* ---------- items ---------- */
  function tierOf(item) { return root.ABPower ? ABPower.tierOf(item) : (item.tier || item.rarity); }
  function mainSlot(item) { return !!(item && ((C().slots || []).indexOf(item.slot) >= 0 || item.uniqueId === "steeping_bile_bandolier")); }
  /* v84w: rarityMax = the rank's cap (power.json maxStageByRarity); maxStage also applies the item level cap (js/ab-budget.js).
     Ichor keeps filling to the rank's cap, so nothing earned is lost when the item level is the limit. */
  function maxStage(item) { var m = rarityMax(item); return root.ABBudget ? ABBudget.capStage(item, m) : m; }
  function ilvlBlocks(item, s) { return !!(root.ABBudget && s <= rarityMax(item) && s > ABBudget.levelStage(item)); }
  function rarityMax(item) {
    if (!on() || !mainSlot(item)) return 0;
    if (item.awaken && item.awaken.asleep) return 0;
    var m = (C().maxStageByRarity || {})[tierOf(item)] || 0;
    /* r462: a runeword never lowers the base rarity stages. Lower ranks, including normal bases, get the runeword cap. */
    if (item.runeword) m = Math.max(m, C().runewordMaxStage != null ? C().runewordMaxStage : 3);
    return m;
  }
  function eligible(item) { return rarityMax(item) > 0; }
  function ensure(item) { if (!item.awaken) item.awaken = { stage: 0, active: null, ichor: 0, hunger: 100, autoCurve: 2 }; return item.awaken; }
  function stage(item) { return item && item.awaken ? item.awaken.stage || 0 : 0; }
  function active(item) { return root.ABPower ? ABPower.activeStage(item) : stage(item); }
  function held(item) { var a = item && item.awaken; if (!a) return 0; var h = a.active == null ? a.stage || 0 : Math.min(a.stage || 0, a.active); return root.ABBudget ? ABBudget.capStage(item, h) : h; }
  function need(s) { var t = C().ichorToStage || []; return t[s] != null ? t[s] : Infinity; }
  function ready(item) { var a = item && item.awaken; return !!(a && eligible(item) && (a.stage || 0) < maxStage(item) && (a.ichor || 0) >= need((a.stage || 0) + 1)); }
  function gate(s) { return (C().gateMats || [])[s] || {}; }
  function worn(p) { var out = []; var eq = (p && p.equipment) || {}; for (var k in eq) { var it = eq[k]; if (it && eligible(it)) out.push(it); } return out; }
  function nowT() { var s = S(); return (s && s.time) || 0; }
  function inCombat() { return nowT() - lastCombat < (C().combatWindowSec || 4); }
  /* v93x TTPC-244 (Scott t1744u/t1746u/t1747u): Mimic Strike has its own combat clock. Root cause of "it never fires": its 8 s timer only
     ran while inCombat() (4 s window, hits only, not in Test Grounds, not on the dummy), so a few swings then standing in a pack (block,
     dodge, shields or iframes = no playerHurt) froze the timer at about 4 s and it never reached 8. Now the timer runs while a hit landed
     either way within mimicStrike.combatWindowSec (Test Grounds and the dummy count; plain town never does) OR a live awake foe is within
     range; hunger still uses inCombat() only, so Test Grounds and the dummy never drain or starve. */
  function groundsWorld(s) { var w = s && s.world, g = (root.ASHBOUND_DATA || {}).testGrounds || {}; return !!(w && w.id === (g.id || "test_grounds")); }
  function mimicFight(s) {
    var ms = C().mimicStrike || {}, w = s && s.world; if (!w || !s.player) return false;
    if (w.kind === "town" && !groundsWorld(s)) return false;
    if (nowT() - lastMimicCombat < (ms.combatWindowSec || 10)) return true;
    if (ms.nearFoeCounts === false) return false;
    var p = s.player, r = ms.range || 4.5, list = w.monsters || [];
    worn(p).forEach(function (it) { if (active(it) >= 5) { var vr = (mimicCfg(it).range || 0); if (vr > r) r = vr; } });
    for (var i = 0; i < list.length; i++) { var m = list[i]; if (!m || m.dead || m.dummy || m.npc) continue; if ((m.state === "chase" || m.state === "attack" || m.aggro) && Math.hypot(m.x - p.x, m.y - p.y) < r) return true; }
    return false;
  }
  function canAwaken(p, item) {
    if (!eligible(item)) return { ok: false, reason: "Only a weapon, body armor, helm or shield of Elite rank or better can awaken." };
    var a = ensure(item), s = (a.stage || 0) + 1;
    if (ilvlBlocks(item, s)) { var nl = ABBudget.ilvlForStage(s); return { ok: false, reason: ((C().stageNames || [])[s] || "That stage") + " unlocks at hero level " + nl + ".", ilvl: nl }; }
    if (s > maxStage(item)) return { ok: false, reason: "Fully awake for its rank." };
    if ((a.ichor || 0) < need(s)) return { ok: false, reason: "Needs " + fmt(need(s)) + " Ichor (has " + fmt(a.ichor || 0) + "). Wear it and kill." };
    return { ok: true, stage: s, cost: {} };
  }
  function recalc() { if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc(); var s = S(); if (s && s.ui) s.ui.rev++; }
  function craftXp(p, n) { if (p && n > 0 && root.ABForge) ABForge.addXp(p, ((P().crafting || {}).awakenXp || 8) * n); }
  function raise(p, item, to) {
    var a = ensure(item), from = a.stage || 0;
    if (to <= from) return;
    a.stage = to; a.hunger = (C().hunger || {}).max || 100; a.starved = false;
    /* a deliberate Suppress stays: only an unsuppressed item (active == null) follows the new stage */
    craftXp(p, to - from);
  }

  /* ---------- automatic awakening (Scott t2369u, Dec 28 2026) ---------- */
  var OLD_CURVE = [0, 400, 1200, 3200, 8000, 20000];
  function rescaleIchor(x) {
    x = Number(x) || 0; if (!(x > 0)) return 0;
    var o = C().legacyIchorToStage || OLD_CURVE, n = C().ichorToStage || o;
    for (var i = 1; i < o.length; i++) {
      if (x === o[i]) return n[i];
      if (x < o[i]) return n[i - 1] + (x - o[i - 1]) / (o[i] - o[i - 1]) * (n[i] - n[i - 1]);
    }
    var l = o.length - 1;
    return n[l] + (x - o[l]) * n[l] / o[l];
  }
  function migrateItem(it) {
    var a = it && it.awaken;
    if (!on() || !a || typeof a !== "object" || a.autoCurve === 2) return false;
    if (a.ichor != null) a.ichor = rescaleIchor(a.ichor);
    a.autoCurve = 2;
    return true;
  }
  function autoAdvance(p, it, changes) {
    var a = it && it.awaken;
    if (!a || typeof a !== "object") return false;
    if (a.autoCurve !== 2) migrateItem(it);
    if (a.asleep) return false;
    var st = a.stage || 0, t = C().ichorToStage || [];
    if (st + 1 >= t.length || (a.ichor || 0) < t[st + 1] || !eligible(it)) return false;
    var m = Math.min(maxStage(it), t.length - 1), to = st;
    while (to < m && (a.ichor || 0) >= t[to + 1]) to++;
    if (to === st) return false;
    raise(p, it, to);
    changes.push({ uid: it.uid || it.name, name: it.name || "Item", stage: to });
    return true;
  }

  /* Visit owned items. Ground loot is visited separately: it is not the player's until picked up. */
  function eachList(list, fn) { if (Array.isArray(list)) { for (var i = 0; i < list.length; i++) if (list[i] && typeof list[i] === "object") fn(list[i], list, i); } }
  function eachBag(bag, fn) {
    if (!bag || typeof bag !== "object") return;
    if (Array.isArray(bag)) { eachList(bag, fn); return; }
    if (Array.isArray(bag.items)) { eachList(bag.items, fn); return; }
    for (var k in bag) if (bag[k] && typeof bag[k] === "object") fn(bag[k], null, k);
  }
  function eachOwned(p, fn) {
    if (!p) return;
    eachBag(p.equipment, fn); eachBag(p.inventory, fn); eachBag(p.stash, fn);
    var tabs = p.stashTabs && p.stashTabs.tabs;
    if (Array.isArray(tabs)) for (var i = 0; i < tabs.length; i++) if (tabs[i] && tabs[i] !== p.stash) eachBag(tabs[i], fn);
    eachBag(p.cube, fn); eachBag(p.belt, fn);
    if (p.consume) fn(p.consume, null, "consume");
    eachList(p.consumeReturned, fn);
    if (p.hireling && p.hireling.equipment) eachBag(p.hireling.equipment, fn);
    if (Array.isArray(p.companions)) for (var j = 0; j < p.companions.length; j++) { var c = p.companions[j]; if (c && c.equipment) eachBag(c.equipment, fn); }
  }

  function worldLoots(world, fn) {
    if (!world) return;
    var seen = [];
    function one(w) {
      if (!w || seen.indexOf(w) >= 0) return; seen.push(w);
      if (Array.isArray(w.loots)) w.loots.forEach(function (L) { if (L && L.item) fn(L.item); });
      var levels = w.riftRun && w.riftRun.levels;
      if (Array.isArray(levels)) levels.forEach(one);
    }
    one(world);
  }

  var notices = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  var lastToast = null;
  function queueNotice(p, changes, shards, s) {
    if (!p || (!(changes && changes.length) && !shards)) return;
    var q = notices && notices.get(p);
    if (!q) { q = { items: [], shards: 0 }; if (notices) notices.set(p, q); }
    (changes || []).forEach(function (c) {
      for (var i = 0; i < q.items.length; i++) if (q.items[i].uid === c.uid) { q.items[i].stage = c.stage; return; }
      q.items.push(c);
    });
    q.shards += shards || 0;
  }
  function flushNotice(s) {
    if (!s || !s.player || !notices) return;
    var q = notices.get(s.player); if (!q) return;
    notices.delete(s.player);
    if (!Array.isArray(s.toasts)) s.toasts = [];
    var prev = lastToast && lastToast.p === s.player && s.toasts.indexOf(lastToast.toast) >= 0 && lastToast.toast.t > 1.5 ? lastToast : null;
    if (prev) {
      var merged = prev.q;
      q.items.forEach(function (c) {
        for (var i = 0; i < merged.items.length; i++) if (merged.items[i].uid === c.uid) { merged.items[i].stage = c.stage; return; }
        merged.items.push(c);
      });
      merged.shards += q.shards; q = merged;
    }
    var parts = [];
    if (q.items.length === 1) parts.push(ctext("toast", { item: q.items[0].name, stage: q.items[0].stage }, q.items[0].name + " awakened: Stage " + q.items[0].stage + "."));
    else if (q.items.length > 1) parts.push(q.items.length + " items awakened.");
    if (q.shards) parts.push("Old Awaken materials traded for " + fmt(q.shards) + " Ichor Shards.");
    if (prev) { prev.toast.text = parts.join(" "); prev.toast.t = 2.8; }
    else { var toast = { text: parts.join(" "), t: 2.8, kind: "good" }; s.toasts.push(toast); lastToast = { p: s.player, toast: toast, q: q }; }
  }

  function convertMaterials(p, extraLists) {
    if (!p || !on() || !C().retiredMats) return 0;
    var rates = C().retiredMats, w = p.craftMats, shards = 0, found = false;
    if (w && typeof w === "object") for (var id in rates) {
      if (!Object.prototype.hasOwnProperty.call(w, id)) continue;
      var n = Number(w[id]) || 0;
      if (n > 0) shards += n * rates[id];
      delete w[id]; found = true;
    }
    var removals = [], paid = [];
    function take(it, list) {
      if (!it || !it.matId || !retired(it.matId) || !list) return;
      var dup = paid.indexOf(it) >= 0;
      if (!dup) {
        paid.push(it);
        var amount = it.amount == null ? 1 : Number(it.amount) || 0;
        if (amount > 0) shards += amount * rates[it.matId];
      }
      removals.push([list, it]); found = true;
    }
    eachOwned(p, take);
    (extraLists || []).forEach(function (l) { eachList(l, take); });
    removals.forEach(function (r) { var i = r[0].indexOf(r[1]); if (i >= 0) r[0].splice(i, 1); });
    if (shards) { w = wallet(p); w.ichor_shard = (w.ichor_shard || 0) + shards; }
    if (found) p.awakenMatsConverted = 2;
    return shards;
  }

  /* Runs before the character sheet is built, so a raised rank or item level awakens the item in the same recalculation.
     Never calls recalc itself. */
  function syncPlayer(p) {
    if (!p || !on()) return false;
    if (root.ABBudget && ABBudget.withHero) return ABBudget.withHero(p, function () { return syncPlayer0(p); });
    return syncPlayer0(p);
  }
  function syncPlayer0(p) {
    if (!p || !on()) return false;
    var changes = [], mats = false;
    eachOwned(p, function (it) {
      if (it.matId && retired(it.matId)) mats = true;
      var a = it.awaken;
      if (a && typeof a === "object") autoAdvance(p, it, changes);
    });
    if (p.craftMats && !mats) for (var id in C().retiredMats || {}) if (Object.prototype.hasOwnProperty.call(p.craftMats, id)) { mats = true; break; }
    var shards = mats ? convertMaterials(p) : 0;
    if (changes.length || shards) {
      queueNotice(p, changes, shards);
      var s = S(); if (s && s.player === p) s.pendingSave = true;
    }
    return changes.length > 0;
  }

  function awaken(p, item, opts) {
    if (!(opts && opts.force)) migrateItem(item);
    var c = (opts && opts.force) ? { ok: true, stage: stage(item) + 1, cost: {} } : canAwaken(p, item);
    if (!c.ok) return c;
    if (item.awaken && item.awaken.asleep) return { ok: false, reason: "This item is asleep." };
    if (opts && opts.force) { var fa = ensure(item); fa.stage = c.stage; fa.hunger = (C().hunger || {}).max || 100; fa.starved = false; }
    else raise(p, item, c.stage);
    recalc();
    var nm = (C().stageNames || [])[item.awaken.stage] || ("Stage " + item.awaken.stage);
    return { ok: true, stage: item.awaken.stage, toast: (item.name || "It") + " awakens: " + nm + "." };
  }
  function suppress(p, item, level) {
    var a = item && item.awaken; if (!a || !a.stage) return { ok: false, reason: "Nothing to suppress." };
    level = Math.max(0, Math.min(a.stage, level | 0));
    var cur = held(item);
    if (level > cur) {
      var sp = C().suppress || {}, wait = (C().combatWindowSec || 4) + (sp.raiseDelaySec || 0);
      if (sp.outOfCombatToRaise !== false && nowT() - lastCombat < wait) return { ok: false, reason: "It has to wake up: " + Math.ceil(wait - (nowT() - lastCombat)) + "s out of combat." };
    }
    a.active = level >= a.stage ? null : level;
    if (a.active != null && a.active < ((C().hunger || {}).fromStage || 3)) a.starved = false;
    recalc();
    return { ok: true, toast: level >= a.stage ? (item.name + " is fully awake.") : (item.name + " held at " + ((C().stageNames || [])[level] || level) + ".") };
  }
  function sleep(p, item) {
    var a = item && item.awaken, from = (C().sleep || {}).fromStage || 5;
    if (!a || (a.stage || 0) < from) return { ok: false, reason: "Only a fully awake item can be put to sleep." };
    if (!item.uniqueId) return { ok: false, reason: "Only uniques leave a Remnant." };
    var rem = root.ABCraft && ABCraft.buildRemnant ? ABCraft.buildRemnant(item) : null;
    if (rem) { if (root.ABCraft.ensurePlayer) ABCraft.ensurePlayer(p); var ex = (p.remnants || []).find(function (r) { return r.uniqueId === rem.uniqueId; }); if (ex) { ex.mods = rem.mods; ex.on = true; } else p.remnants.push(rem); }
    a.stage = 0; a.active = null; a.ichor = 0; a.asleep = true; a.starved = false; a.autoCurve = 2;
    recalc();
    return { ok: true, toast: item.name + " sleeps. Its Remnant stays with you." };
  }
  /* ---------- stats: stage unlocks + Leashed bonus (called from index.html ua) ---------- */
  function theme(item) {
    var m = Object.assign({}, item.fixedMods || {}); (item.affixes || []).forEach(function (a) { for (var k in a.mods || {}) m[k] = 1; });
    if (m.fireDamage || m.fireDamagePercent || (item.effect && item.effect.element === "fire")) return "fire";
    if (m.coldDamage || (item.effect && item.effect.element === "cold")) return "cold";
    if (m.lightningDamage || (item.effect && item.effect.element === "lightning")) return "lightning";
    if (m.poisonDamage || (item.effect && item.effect.element === "poison")) return "poison";
    return "phys";
  }
  function themeMods(item) {
    var t = C().themeAffix || {}, id = item && item.uniqueId;
    /* v89g: per-item override first so a class weapon can have a Stage 2 line that fits its class. */
    if (id && t.items && t.items[id]) return t.items[id];
    var bag = item && item.slot === "weapon" ? t.weapon : t["default"];
    return (bag || {})[theme(item)] || null;
  }
  function bestAffix(item) {
    var best = null, bt = -1; (item.affixes || []).forEach(function (a) { var t = a.tier || 1; if (t > bt) { bt = t; best = a; } });
    if (!best && item.fixedMods) return { mods: item.fixedMods, unique: true };
    return best;
  }
  /* the Stage 1 bonus: the item's best affix grows by bestAffixBonus (a partial mods object, unscaled) */
  function bestPart(e) {
    var b = bestAffix(e), k = C().bestAffixBonus || 0.2; if (!b || !b.mods) return null;
    var mods = (root.ABFeel && ABFeel.affixMods && !b.unique ? ABFeel.affixMods(b, e.slot) : null) || b.mods, part = {};
    for (var key in mods) { if (key === "skills" || key === "treeSkills") continue; var v = mods[key]; part[key] = Array.isArray(v) ? v.map(function (x) { return x * k; }) : (typeof v === "number" ? v * k : v); }
    return part;
  }
  /* v88f (Scott pt982u): what a stage reward is worth on THIS item, scaled the way the sheet scales it at that stage (item power x stage power, attribute factor).
     Returns plain stat lines ("Adds 12-24 Fire Damage"); stage 4's reward is the item-power jump, shown as a ratio. Text templates: data/power.json awaken.clarity.reward* */
  function atStage(item, n) { return Object.assign({}, item, { awaken: Object.assign({}, item.awaken || {}, { stage: n, active: null, starved: false }) }); }
  function rewardStat(item, n) {
    if (!on() || !item || !root.ABPower) return "";
    var sc = function (m) { return ABPower.scaleMods(atStage(item, n), m); }, mods = null;
    if (n === 1) mods = bestPart(item);
    else if (n === 2) { mods = themeMods(item); sc = function (m) { return ABPower.scaleMods(atStage(item, 0), m); }; } /* v88g: the themed affix scales like a stage-0 rolled affix */
    else if (n === 4) {
      var from = ABPower.stagePowerAt ? ABPower.stagePowerAt(item, 3) : ((C().stagePower || [])[3] || 1), to = ABPower.stagePowerAt ? ABPower.stagePowerAt(item, 4) : ((C().stagePower || [])[4] || 1);
      return ctext("rewardPower", { ratio: String(Math.round(to / from * 100) / 100), from: from, to: to }, "all its lines grow x" + (to / from).toFixed(2) + " (item power x" + from + " to x" + to + ")");
    }
    if (n === 5) return mimicLine(item);
    if (!mods || !root.abModLines) return "";
    var l = root.abModLines(sc(mods)); return Array.isArray(l) ? l.join(", ") : "";
  }
  function rewardRows(item, upTo) {
    var names = C().stageNames || [], lines = C().stageLines || [], m = Math.min(upTo, lines.length - 1), o = [];
    for (var i = 1; i <= m; i++) if (lines[i]) o.push({ n: i, name: names[i] || "", line: lines[i], stat: rewardStat(item, i) });
    return o;
  }
  function bagExtra(e, t, Z, V) {
    if (!on() || !e || !e.awaken || !mainSlot(e)) return;
    var s = active(e), a = e.awaken, sc = function (m) { return root.ABPower ? ABPower.scaleMods(e, m) : m; };
    if (s >= 1) { var bp = bestPart(e); if (bp) V(t, Z(sc(bp))); }
    if (s >= 2) { var tm = themeMods(e); if (tm) V(t, Z(root.ABPower ? ABPower.scaleMods(atStage(e, 0), tm) : tm)); } /* v88g (Scott t1014u): no stage power on the themed affix: it is worth one rolled affix on this item */
    var heldBack = (a.stage || 0) - held(e);
    if (heldBack > 0) { var lb = ((C().suppress || {}).leashBonusPerStageSuppressed) || {}, lm = {}; for (var q in lb) lm[q] = lb[q] * heldBack; V(t, Z(lm)); }
  }
  /* v90w (Scott t1468u): the item card prints what combat uses. cardFold returns the card's affix / unique blocks with the Stage 1
     best-line +bestAffixBonus and the Stage 2 themed affix already added (scaled exactly like bagExtra), plus the suppress leash bonus.
     Entries carry pre: true (already scaled; Hn must not scale them again). null = nothing to fold. Text: data/power.json awaken.clarity.cardFold */
  function rnd(v) { return Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10; }
  function addMods(a, b, keys) {
    var o = Object.assign({}, a || {});
    for (var k in b || {}) {
      if (k === "skills" || k === "treeSkills") continue;
      var v = b[k], c = o[k];
      if (keys) keys[k] = (keys[k] || 0) | (addMods.flag || 1);
      if (typeof v === "number") o[k] = rnd((typeof c === "number" ? c : 0) + v);
      else if (Array.isArray(v)) o[k] = v.map(function (x, i) { var y = Array.isArray(c) ? (c[i] || 0) : 0; return typeof x === "number" ? rnd(y + x) : x; });
    }
    return o;
  }
  function shares(a, b) { for (var k in b || {}) if (a && a[k] != null && k !== "skills" && k !== "treeSkills") return true; return false; }
  /* v90w (Scott t1468u): Mimic Strike (Stage 5) on the card with its % and the real number it hits for now (no crit, no enemy debuffs):
     weaponPct x the sheet's average weapon damage, then the proc multiplier the core model gives it (Strength, always-on damage %). */
  /* v90w r97: the number is what THIS item's Mimic Strike deals: when the item is not worn, the sheet is built as if it replaced
     the worn piece in its slot (ASHBOUND.sheetOf on a swapped copy of the equipment), so a bag / compare card does not show the worn weapon. */
  function slotKey(p, it) {
    var eq = (p && p.equipment) || {}, sl = it && it.slot; if (!sl) return null;
    if (sl === "ring") return eq.ring1 && !eq.ring2 ? "ring2" : "ring1";
    return Object.prototype.hasOwnProperty.call(eq, sl) ? sl : null;
  }
  /* v94b N-MimicRework: Stage 5 awakenings adapt to item archetype/slot (caster wand/staff, summoner, ranged bow, melee weapon, armor/helm/offhand). */
  function itemBase(it) {
    if (!it || !it.baseId) return null;
    var list = D().itemBases || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === it.baseId) return list[i];
    return null;
  }
  function itemHasMod(it, keys) {
    if (!it) return false;
    var check = function (m) { if (!m) return false; for (var i = 0; i < keys.length; i++) if (m[keys[i]]) return true; return false; };
    if (check(it.fixedMods)) return true;
    var af = it.affixes || [];
    for (var j = 0; j < af.length; j++) if (check(af[j] && af[j].mods)) return true;
    return false;
  }
  function mimicVariant(it) {
    if (!it) return "melee";
    var isSummon = itemHasMod(it, ["minionDamagePercent", "minionLife", "maxMinions"]) || it.uniqueId === "mereheart" || it.classId === "caller";
    if (it.slot !== "weapon") return isSummon ? "summon" : "ward";
    if (isSummon) return "summon";
    var b = itemBase(it), kind = (b && b.kind) || it.weaponKind || "";
    if (kind === "wand" || kind === "staff") return "caster";
    if (kind === "bow" || it.ranged) return "ranged";
    if (itemHasMod(it, ["castSpeed", "energy", "elementalDamagePercent"]) && !itemHasMod(it, ["enhancedDamage", "attackSpeed"])) return "caster";
    return "melee";
  }
  function mimicCfg(it) {
    var v = mimicVariant(it), mv = C().mimicVariants || {}, ms = C().mimicStrike || {};
    return Object.assign({}, ms, mv[v] || {});
  }
  function elemMultFor(sh, el) {
    if (!sh) return 0;
    if (el === "fire") return sh.fireMult || 0;
    if (el === "cold") return sh.coldMult || 0;
    if (el === "lightning" || el === "light") return sh.lightMult || 0;
    if (el === "poison") return sh.poisonMult || 0;
    return 0;
  }
  function mimicElem(it, sh, variant) {
    var th = theme(it);
    if (th === "fire" || th === "cold" || th === "lightning" || th === "poison") return th;
    if (sh) {
      var best = variant === "summon" ? "cold" : "fire", bv = -1;
      var pairs = [["fire", sh.fireMult || 0], ["cold", sh.coldMult || 0], ["lightning", sh.lightMult || 0], ["poison", sh.poisonMult || 0]];
      for (var i = 0; i < pairs.length; i++) if (pairs[i][1] > bv) { bv = pairs[i][1]; best = pairs[i][0]; }
      if (bv > 0) return best;
    }
    return variant === "summon" ? "cold" : "fire";
  }
  function mimicCalc(it, sh, st) {
    sh = sh || {};
    var v = mimicVariant(it), cfg = mimicCfg(it), el = mimicElem(it, sh, v);
    var lvl = (st && st.player && st.player.level) || (it && it.ilvl) || 1;
    var energy = sh.energy || (sh.stats && sh.stats.energy) || 0;
    var allSk = sh.allSkills || (sh.mods && sh.mods.allSkills) || 0;
    var spellBase = (22 + lvl * 4.5 + energy * 1.1) * (1 + allSk * 0.12);
    var avg = ((sh.physMin || 1) + (sh.physMax || 3)) / 2;
    var k = root.ABTree && root.ABTree.procMul && st ? root.ABTree.procMul(st) : 1;
    var em = elemMultFor(sh, el);
    var raw = 1, ward = 0;
    if (v === "caster") {
      raw = Math.max(1, Math.round(Math.max(avg * (cfg.weaponPct || 2.3), spellBase * (cfg.spellMul || 5.5)) + spellBase * 0.85));
    } else if (v === "summon") {
      var minMul = Math.min(2.2, 1 + ((sh.mods && sh.mods.minionDmg) || sh.minionDmg || 0));
      raw = Math.max(1, Math.round(Math.max(avg * (cfg.weaponPct || 1.9), spellBase * (cfg.spellMul || 4.5)) * minMul));
    } else if (v === "ranged") {
      raw = Math.max(1, Math.round(avg * (cfg.weaponPct || 2.8)));
    } else if (v === "ward") {
      var life = sh.life || (st && st.player && st.player.maxHp) || 100;
      ward = Math.max(1, Math.round(life * (cfg.wardPct || 12) / 100));
      raw = Math.max(1, Math.round(Math.max(avg * (cfg.weaponPct || 2.0), life * (cfg.lifeDmgPct || 8) / 100 + spellBase * (cfg.spellMul || 1.4))));
    } else {
      raw = Math.max(1, Math.round(avg * (cfg.weaponPct || 3.2)));
    }
    var shown = Math.max(1, Math.round(raw * k * (1 + em)));
    return { variant: v, cfg: cfg, el: el, raw: raw, shown: shown, ward: ward, em: em };
  }
  function mimicStats(it) {
    var A = root.ASHBOUND, st = A && A.state, p = st && st.player;
    var worn0 = !!(p && it && Object.keys(p.equipment || {}).some(function (k) { return p.equipment[k] === it || (p.equipment[k] && it.uid && p.equipment[k].uid === it.uid); }));
    if (worn0 || !p || !root.abSheetOf) return mimicCalc(it, (st && st.sheet) || {}, st);
    var key = slotKey(p, it); if (!key) return mimicCalc(it, (st && st.sheet) || {}, st);
    var eq0 = p.equipment, hp0 = p.hp, mp0 = p.mana, out;
    try {
      p.equipment = Object.assign({}, eq0); p.equipment[key] = it; if (it.hands === 2) p.equipment.offhand = null;
      var sh = root.abSheetOf(p), e2 = Object.assign({}, st, { sheet: sh });
      out = mimicCalc(it, sh, e2);
    } catch (x) { out = mimicCalc(it, (st && st.sheet) || {}, st); }
    finally { p.equipment = eq0; p.hp = hp0; p.mana = mp0; }
    return out;
  }
  function mimicNow(it) { return mimicStats(it).shown; }
  function mimicLine(it) {
    var st = mimicStats(it), cfg = st.cfg, v = st.variant;
    var tok = {
      every: cfg.everySec || 8,
      range: cfg.range || 5,
      splash: cfg.splash || 1.8,
      targets: cfg.targets || 2,
      pct: Math.round((cfg.weaponPct || 3.2) * 100),
      n: fmt(st.shown),
      ward: fmt(st.ward),
      wardDur: cfg.wardDur || 4,
      rallyPct: Math.round((cfg.rallyDmg || 0.2) * 100),
      rallyDur: cfg.rallyDur || 3,
      element: st.el
    };
    if (v === "caster") return ctext("cardMimicCaster", tok, "Mimic Echo: every " + tok.every + "s, ranged bolt (" + tok.range + "t, " + tok.splash + "t splash) for " + tok.n + " " + tok.element + ".");
    if (v === "summon") return ctext("cardMimicSummon", tok, "Mimic Rally: every " + tok.every + "s, " + tok.n + " " + tok.element + " pulse (" + tok.range + "t) & minions +" + tok.rallyPct + "% dmg/spd (" + tok.rallyDur + "s).");
    if (v === "ranged") return ctext("cardMimicRanged", tok, "Mimic Volley: every " + tok.every + "s, hits " + tok.targets + " foes (" + tok.range + "t) for " + tok.pct + "% weapon dmg (" + tok.n + " " + tok.element + ").");
    if (v === "ward") return ctext("cardMimicWard", tok, "Mimic Aegis: every " + tok.every + "s, +" + tok.ward + " ward (" + tok.wardDur + "s) & " + tok.n + " " + tok.element + " nova (" + tok.range + "t).");
    return ctext("cardMimic", tok, "Mimic Strike: every " + tok.every + "s, cleaves (" + tok.range + "t) for " + tok.pct + "% weapon dmg (" + tok.n + " " + tok.element + ").");
  }
  function cardFold(e) {
    if (!on() || !e || !e.awaken || !mainSlot(e) || !root.ABPower) return null;
    var s = active(e), heldBack = ((e.awaken && e.awaken.stage) || 0) - held(e);
    if (s < 1 && !(heldBack > 0)) return null;
    var sc = function (m) { return ABPower.scaleMods(e, m); }, b = bestAffix(e), part = s >= 1 ? bestPart(e) : null;
    var tm = s >= 2 ? themeMods(e) : null, tms = tm ? ABPower.scaleMods(atStage(e, 0), tm) : null;
    var affixes = (e.affixes || []).map(function (a) { return a; }), fixed = e.fixedMods ? { name: "", mods: e.fixedMods, _u: e } : null, extra = [], notes = [];
    var bi = b && !b.unique ? affixes.indexOf(b) : -1, target = null, fk = {};
    if (part && b) {
      var baseMods = b.unique ? e.fixedMods : ((root.ABFeel && ABFeel.affixMods ? ABFeel.affixMods(b, e.slot) : null) || b.mods);
      addMods.flag = 1; target = Object.assign({}, b.unique ? fixed : b, { mods: addMods(sc(baseMods), sc(part), fk), pre: true, foldKeys: fk });
      if (b.unique) fixed = target; else affixes[bi] = target;
      notes.push(ctext("cardFoldBest", { pct: Math.round((C().bestAffixBonus || 0.2) * 100) }, "best line +" + Math.round((C().bestAffixBonus || 0.2) * 100) + "%"));
    }
    if (tms) {
      var names = C().themeNames || {}, th = names[theme(e)] || theme(e);
      addMods.flag = 2;
      if (target && shares(target.mods, tms)) target.mods = addMods(target.mods, tms, fk);
      else if (fixed && shares(fixed.mods, tms)) { var fk2 = fixed.foldKeys || {}; fixed = Object.assign({}, fixed, { mods: addMods(fixed.pre ? fixed.mods : sc(fixed.mods), tms, fk2), pre: true, foldKeys: fk2 }); }
      else { extra.push({ name: "", mods: tms, pre: true, foldKeys: (function () { var q = {}; for (var k in tms) q[k] = 2; return q; })() }); }
      notes.push(ctext("cardFoldTheme", { theme: th }, th + " line"));
    }
    if (heldBack > 0) { var lb = ((C().suppress || {}).leashBonusPerStageSuppressed) || {}, lm = {}; for (var q in lb) lm[q] = lb[q] * heldBack; if (Object.keys(lm).length) { extra.push({ name: "", mods: lm, pre: true }); notes.push(ctext("cardFoldLeash", { n: heldBack }, "held back " + heldBack)); } }
    addMods.flag = 1;
    /* v90w fit: each grown line carries a small tag instead of a separate note line (phone no-scroll rule); the note stays only for held-back stages */
    var pct0 = Math.round((C().bestAffixBonus || 0.2) * 100), thn = tms ? ((C().themeNames || {})[theme(e)] || theme(e)) : "";
    var tagOf = function (f) { return f === 3 ? ctext("cardFoldTagBoth", { pct: pct0, theme: thn }, "awake +" + pct0 + "%, " + thn) : f === 2 ? ctext("cardFoldTagTheme", { theme: thn }, "awake " + thn) : ctext("cardFoldTagBest", { pct: pct0 }, "awake +" + pct0 + "%"); };
    [target, fixed].concat(extra).forEach(function (x) { if (x && x.foldKeys) { var t = {}; for (var k in x.foldKeys) t[k] = tagOf(x.foldKeys[k]); x.foldTags = t; } });
    if (!(heldBack > 0)) notes = [];
    var mim = s >= 5 ? mimicLine(e) : "";
    if (!notes.length && !mim && !target && !tms) return null;
    return { mimic: mim, affixes: affixes, fixed: fixed, extra: extra, note: !notes.length ? "" : ctext("cardFold", { list: notes.join(", ") }, "Awake bonus included: " + notes.join(", ")) };
  }
  /* ---------- combat hooks ---------- */
  function onKill(pl) {
    if (!on() || !pl || !pl.state || !pl.target) return;
    var s = pl.state, p = s.player, m = pl.target; if (!p || m === p) return;
    if (m.dummy) return;   /* v88e: the training dummy neither feeds nor counts as combat */
    lastCombat = s.time || 0;
    var ip = C().ichorPerKill || {}, rank = m.boss || m.rank === "boss" ? "boss" : (m.rank === "elite" || m.mini ? "elite" : (m.rank === "champion" ? "champion" : "normal"));
    var gain = (ip[rank] || 1) * (1 + (ip.levelBonusPer10 || 0) * Math.floor((m.mlvl || 1) / 10));
    var h = C().hunger || {}, fed = rank === "normal" ? (h.perKill || 4) : (h.perEliteKill || 15);
    var changes = [], fedChanged = false, seen = [];
    worn(p).forEach(function (it) {
      if (seen.indexOf(it) >= 0) return; seen.push(it);
      var a = ensure(it);
      migrateItem(it);
      if ((a.stage || 0) < rarityMax(it)) {
        a.ichor = Math.max(a.ichor || 0, Math.min(need(rarityMax(it)), (a.ichor || 0) + gain));
      }
      if (a.hunger != null && a.hunger < (h.max || 100)) { a.hunger = Math.min(h.max || 100, a.hunger + fed); if (a.starved && a.hunger > 0) { a.starved = false; fedChanged = true; s.toasts.push({ text: it.name + " is fed.", t: 2.5 }); } }
      autoAdvance(p, it, changes);
    });
    matDrops(s, p, m, rank);
    if (changes.length) {
      queueNotice(p, changes, 0);
      syncPlayer(p);
      s.pendingSave = true;
    }
    if (changes.length || fedChanged) recalc();
    if (changes.length) flushNotice(s);
  }
  function matDrops(s, p, m, rank) {
    var md = C().matDrops || {};
    for (var id in md) {
      if (retired(id)) continue;
      var d = md[id]; if ((m.mlvl || 1) < (d.minMlvl || 0)) continue;
      var ch = d[rank] || 0; if (!ch) continue;
      var w = s.world || {}, rt = w.kind === "rift" ? (w.riftTier || 0) : 0;
      if (d.eliteRiftFrom && rank !== "boss" && rt < d.eliteRiftFrom) continue;
      if (rt && d.riftPerTier) ch += d.riftPerTier * rt;
      if (Math.random() < ch) { addMat(p, id, 1); s.toasts.push({ text: "+1 " + matName(id), t: 2.5, kind: "good" }); }
    }
  }
  function onCombat(pl) {
    if (!pl || !pl.state) return;
    if (!(pl.state.world && pl.state.world.kind === "town") || groundsWorld(pl.state)) lastMimicCombat = pl.state.time || 0; /* v93x: Mimic clock (Test Grounds + dummy count) */
    if (pl.target && pl.target.dummy) return;                       /* v88e: hitting the unkillable training dummy is not combat (it can never feed) */
    if (pl.state.world && pl.state.world.kind === "town") return;   /* v88e: nothing hungers in town */
    lastCombat = pl.state.time || 0;
  }
  var seenPlayer = null, seenLevel = null;
  function tick(dt, s) {
    if (!on() || !s || !s.player || s.mode !== "play") return;
    flushNotice(s);
    var p = s.player;
    var levelChanged = false;
    if (seenPlayer !== p || seenLevel !== p.level) {
      seenPlayer = p; seenLevel = p.level;
      levelChanged = syncPlayer(p);
    }
    var h = C().hunger || {}, inTown = !!(s.world && s.world.kind === "town"), fight = inCombat() && !inTown, mf = mimicFight(s), changed = false;
    worn(p).forEach(function (it) {
      var a = it.awaken; if (!a) return;
      var hs = held(it);
      if (hs >= (h.fromStage || 3)) {
        if (a.hunger == null) a.hunger = h.max || 100;
        if (fight) a.hunger = Math.max(0, a.hunger - ((h.drainPerSecInCombat || [])[hs] || 0) * dt);
        if (a.hunger <= 0 && !a.starved && !inTown) { a.starved = true; changed = true; s.toasts.push({ text: it.name + " is starving. Feed it kills.", t: 3, kind: "bad" }); }
        if (a.starved && !inTown) {   /* v88e: no bite in town; a starved item stays starved until a kill feeds it */
          var life = (s.sheet && s.sheet.life) || 100, bite = life * ((h.starved || {}).selfDamagePctPerSec || 1) / 100 * dt;
          p.hp = h.lethal ? p.hp - bite : Math.max(1, p.hp - bite);
        }
      } else if (a.starved) { a.starved = false; changed = true; }
      if (active(it) >= 5 && !(root.ABDistinct && ABDistinct.replacesStage5 && ABDistinct.replacesStage5(it))) mimic(s, it, dt, mf); /* TTPC-308: item-specific Stage 5 */
    });
    if (changed || levelChanged) recalc();
    hud(s);
  }
  function mimic(s, it, dt, fight) { /* v94b N-MimicRework: archetype & slot-aware Stage 5 signature */
    var info = mimicCalc(it, s.sheet || {}, s), cfg = info.cfg, v = info.variant;
    if (cfg.inCombatOnly !== false && !fight) return;
    var k = it.uid; mimicT[k] = (mimicT[k] || 0) + dt; if (mimicT[k] < (cfg.everySec || 8)) return;
    var p = s.player, list = (s.world && s.world.monsters) || [], maxR = cfg.range || 5;
    var inRange = [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i]; if (!m || m.dead) continue;
      var d = Math.hypot(m.x - p.x, m.y - p.y);
      if (d <= maxR) inRange.push({ m: m, d: d });
    }
    inRange.sort(function (a, b) { return a.d - b.d; });
    if (!inRange.length && v !== "ward") return;
    if (!root.ABEffects || !ABEffects.applyHit) return;
    mimicT[k] = 0;
    /* Fire isn't multiplied by fireMult inside D(), while cold/light/poison are; align packet so dealt == mimicNow (before resist/crit). */
    var pktDmg = info.el === "fire" ? Math.round(info.raw * (1 + info.em)) : info.raw;
    var tag = cfg.name || cfg.tag || "Mimic Strike";
    var mkPkt = function () {
      var pk = ABEffects.elemPacket ? ABEffects.elemPacket(info.el, pktDmg) : { amount: pktDmg };
      pk.tag = tag; pk.kind = "effect";
      return pk;
    };
    var fx = cfg.fx || {};
    if (v === "ward") {
      if (info.ward > 0) {
        p.buffs = (p.buffs || []).filter(function (b) { return b.id !== "aw-mimic-ward-" + it.uid; });
        p.buffs.push({ id: "aw-mimic-ward-" + it.uid, name: tag, remaining: cfg.wardDur || 4, mods: {}, absorb: info.ward, absorbMax: info.ward });
        recalc();
      }
      for (var w = 0; w < inRange.length; w++) ABEffects.applyHit(s, inRange[w].m, mkPkt());
      if (s.effects) s.effects.push({ type: "ring", x: p.x, y: p.y, radius: fx.radius || 2.2, t: fx.t || 0.45, max: fx.t || 0.45, color: fx.color || "#d7b4ff" });
    } else if (v === "ranged") {
      var lim = Math.min(cfg.targets || 2, inRange.length);
      for (var r = 0; r < lim; r++) {
        var rt = inRange[r].m;
        ABEffects.applyHit(s, rt, mkPkt());
        if (s.effects) s.effects.push({ type: "ring", x: rt.x, y: rt.y, radius: fx.radius || 1.1, t: fx.t || 0.4, max: fx.t || 0.4, color: fx.color || "#ffd166" });
      }
    } else if (v === "summon") {
      var servs = (s.world && s.world.servants) || [], liveServs = servs.filter(function (u) { return u && !u.dead; });
      liveServs.forEach(function (u) {
        u.frenzyT = Math.max(u.frenzyT || 0, cfg.rallyDur || 3);
        u.frenzyDmg = Math.max(u.frenzyDmg || 0, cfg.rallyDmg || 0.2);
        u.frenzyAps = Math.max(u.frenzyAps || 0, cfg.rallyAps || 0.2);
      });
      var best = inRange[0].m, spR = cfg.splash || 2.2;
      ABEffects.applyHit(s, best, mkPkt());
      for (var si = 0; si < list.length; si++) {
        var sm = list[si]; if (!sm || sm.dead || sm === best) continue;
        if (Math.hypot(sm.x - best.x, sm.y - best.y) <= spR) ABEffects.applyHit(s, sm, mkPkt());
      }
      if (s.effects) s.effects.push({ type: "ring", x: best.x, y: best.y, radius: fx.radius || 2.0, t: fx.t || 0.45, max: fx.t || 0.45, color: fx.color || "#7ee8b2" });
    } else {
      /* caster (ranged bolt + splash) or melee (close cleave + splash) */
      var tgt = inRange[0].m, sp = cfg.splash || (v === "caster" ? 1.8 : 1.5);
      ABEffects.applyHit(s, tgt, mkPkt());
      for (var ci = 0; ci < list.length; ci++) {
        var cm = list[ci]; if (!cm || cm.dead || cm === tgt) continue;
        if (Math.hypot(cm.x - tgt.x, cm.y - tgt.y) <= sp) ABEffects.applyHit(s, cm, mkPkt());
      }
      if (s.effects) s.effects.push({ type: "ring", x: tgt.x, y: tgt.y, radius: fx.radius || 1.5, t: fx.t || 0.4, max: fx.t || 0.4, color: fx.color || "#ff6a3c" });
    }
    mimicFired++;
  }
  /* ---------- HUD hunger chip (only when an item hungers) ---------- */
  function hud(s) {
    if (!root.document) return;
    var el = document.getElementById("ab-hunger"), p = s.player, h = C().hunger || {};
    var list = worn(p).filter(function (it) { return held(it) >= (h.fromStage || 3); });
    var rdy = worn(p).filter(function (it) { return ready(it); }).slice(0, CL().chipMax || 2);   /* v88f: a stage is full and waits for the Bench */
    if ((!list.length && !rdy.length) || (s.ui && s.ui.panel)) { if (el) el.hidden = true; return; }
    css();
    if (!el) { el = document.createElement("div"); el.id = "ab-hunger"; document.body.appendChild(el); }
    el.hidden = false;
    var html = (list.length ? '<span class="hl">Hunger</span>' + list.map(function (it) { var a = it.awaken, pct = Math.round(100 * (a.hunger || 0) / (h.max || 100));
      return '<span class="hg' + (a.starved ? " st" : "") + '" title="' + esc(it.name) + '"><b style="width:' + pct + '%"></b></span>'; }).join("") : "") +
      rdy.map(function (it) { return '<span class="rdy" title="' + esc(it.name) + '">' + esc(ctext("chip", { item: it.name, stage: ((it.awaken && it.awaken.stage) || 0) + 1 }, it.name + ": ready")) + "</span>"; }).join("");
    if (el.__h !== html) { el.innerHTML = html; el.__h = html; }
  }
  function css() {
    if (cssDone || !root.document) return; cssDone = true;
    var st = document.createElement("style"); st.id = "ab-awaken-style";
    st.textContent = [
      "#ab-hunger{position:fixed;z-index:20;top:calc(var(--safe-t,0px) + 4px);left:50%;transform:translateX(-50%);display:flex;gap:4px;align-items:center;pointer-events:none;background:rgba(20,12,8,.55);border-radius:8px;padding:2px 6px}",
      "body:has(#panel:not(.hidden)) #ab-hunger,body:has(#ab-bench:not([hidden])) #ab-hunger,#ab-hunger[hidden]{display:none!important}",
      "#ab-hunger .rdy{font-size:10px;color:#ffd27a;white-space:nowrap}",
      "#ab-hunger .hl{font-size:9px;color:#e9a07a;letter-spacing:.05em;text-transform:uppercase}",
      "#ab-hunger .hg{display:inline-block;width:34px;height:6px;border-radius:3px;background:#3a1f18;overflow:hidden}#ab-hunger .hg b{display:block;height:100%;background:#e0603c}",
      "#ab-hunger .hg.st{outline:1px solid #ff4a3d;animation:abHg 0.6s infinite alternate}@keyframes abHg{to{opacity:.4}}",
      ".aw-card-line{display:block;float:none;margin:2px 0 0;padding:0;border:0;background:none;font-size:11px;font-weight:400;line-height:1.25;color:#8f806a;text-align:center}",
      ".aw-block{margin:5px 0 3px;padding:5px 7px;border:1px solid #6b3a26;border-radius:8px;background:rgba(80,30,18,.25)}",
      ".aw-block.dorm{margin:2px 0;padding:0 2px;border:0;background:none}.aw-block.dorm .aw-h{font-size:12px}[data-le-fit='4'] .aw-block.dorm,[data-le-fit='5'] .aw-block.dorm{margin:0;padding:0}[data-le-fit='4'] .aw-block.dorm *,[data-le-fit='5'] .aw-block.dorm *{font-size:10px;line-height:1.1}[data-le-fit='5'] .aw-block.dorm{float:right;margin-left:6px}.aw-block .aw-h{font-weight:700;color:#ff9a6a}.aw-block .aw-pips{letter-spacing:2px;color:#ff7a4a}.aw-block .aw-l{font-size:11px;color:#d8c8ae}",
      ".aw-segs{display:flex;gap:3px;margin:3px 0}.aw-segs i{flex:1;height:6px;border-radius:3px;background:#3a2c20;overflow:hidden;display:block}.aw-segs i b{display:block;height:100%;background:#8a5a2a}.aw-segs i.full b{background:#d9772e}.aw-segs i.rdy{outline:1px solid #ffd27a}.aw-segs i.rdy b{background:#ffd27a}.aw-l.aw-rdy{color:#ffd27a;font-weight:700}",
      ".aw-block .aw-bar{height:5px;border-radius:3px;background:#3a2c20;overflow:hidden;margin:3px 0}.aw-block .aw-bar i{display:block;height:100%;background:#d9772e}",
      ".aw-block .aw-bar.hu i{background:#e0603c}.aw-block .aw-btns{display:flex;gap:5px;margin-top:4px;flex-wrap:wrap}",
      ".aw-badge{position:absolute;right:-2px;bottom:-2px;min-width:13px;height:13px;border-radius:7px;background:#b8341c;color:#fff;font:700 9px/13px system-ui;text-align:center;padding:0 2px;box-shadow:0 0 4px #ff6a3c;pointer-events:none}",
      ".aw-badge.st{background:#6b0d0d}",
      ".aw-art{max-width:100%;max-height:100%;object-fit:contain}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(st);
  }
  /* ---------- tooltip block (wraps ABEffects.tooltipHtml) ---------- */
  /* ---------- v88f clarity (data power.json awaken.clarity) ---------- */
  function CL() { return C().clarity || {}; }
  function ctext(k, v, d) { var t = CL()[k]; t = t == null ? (d || "") : t; for (var q in v || {}) t = t.split("{" + q + "}").join(v[q]); return t; }
  function nextInfo(item) {
    var a = ensure(item), s = a.stage || 0, m = maxStage(item); if (s >= m) return null;
    var n = s + 1, nd = need(n), names = C().stageNames || [];
    return { stage: n, name: names[n] || ("Stage " + n), ready: ready(item), togo: Math.max(0, Math.ceil(nd - (a.ichor || 0))), blocked: ilvlBlocks(item, n) };
  }
  function nextLine(item, bench) {
    var x = nextInfo(item); if (!x) return ilvlBlocks(item, (item.awaken && item.awaken.stage || 0) + 1) ? "" : ctext("full", {}, "Fully awake for its rank");
    if (x.ready) return ctext(bench ? "readyBench" : "ready", { stage: x.stage, name: x.name }, "Stage " + x.stage + " ready");
    return ctext("toGo", { n: fmt(x.togo), stage: x.stage, name: x.name }, fmt(x.togo) + " Ichor to Stage " + x.stage);
  }
  function segs(item) {
    var a = ensure(item), s = a.stage || 0, m = rarityMax(item), names = C().stageNames || [], o = "";
    for (var i = 1; i <= m; i++) {
      var lo = need(i - 1) || 0, hi = need(i), f = i <= s ? 1 : Math.max(0, Math.min(1, ((a.ichor || 0) - lo) / Math.max(1, hi - lo)));
      var cls = i <= s ? "full" : (i === s + 1 && ready(item) ? "rdy" : (f > 0 ? "fill" : ""));
      o += '<i class="' + cls + '" title="Stage ' + i + " " + esc(names[i] || "") + '"><b style="width:' + Math.round(f * 100) + '%"></b></i>';
    }
    return '<div class="aw-segs" aria-label="' + esc(ctext("stages", {}, "Stages")) + '">' + o + "</div>";
  }
  function pips(item) { var m = rarityMax(item), s = stage(item), h = held(item), out = ""; for (var i = 1; i <= m; i++) out += i <= h ? "\u25cf" : (i <= s ? "\u25d0" : "\u25cb"); return out; }
  function block(item) {
    if (!on() || !eligible(item)) return "";
    css();
    var a = ensure(item), s = a.stage || 0, m = maxStage(item), names = C().stageNames || [], lines = C().stageLines || [], h = C().hunger || {};
    var o = '<div class="aw-block" data-aw-uid="' + esc(item.uid) + '"><div class="aw-h">' + esc(names[held(item)] || "") + ' <span class="aw-pips">' + pips(item) + "</span>" +
      (held(item) < s ? ' <span class="aw-l">(held back from ' + esc(names[s]) + (ilvlBlocks(item, s) ? ", hero level " + ABBudget.ilvlForStage(s) : "") + ")</span>" : "") + "</div>";
    if (s === 0 && !ready(item)) return o.replace('<div class="aw-block"', '<div class="aw-block dorm"').replace(/<\/div>$/, "") + ' <span class="aw-l">\u00b7 ' + (ilvlBlocks(item, 1) ? "Stirring unlocks at hero level " + ABBudget.ilvlForStage(1) : nextLine(item)) + "</span></div></div>"; // dormant: one line, keeps the compare card short
    if (s < m) { var nl = nextLine(item); o += '<div class="aw-l' + (ready(item) ? " aw-rdy" : "") + '">' + esc(nl) + "</div>" + segs(item); }
    if (held(item) >= (h.fromStage || 3)) o += '<div class="aw-l">' + (a.starved ? "Starved: it bites and fights a stage lower" : "Hunger " + Math.round(a.hunger == null ? 100 : a.hunger)) + '</div><div class="aw-bar hu"><i style="width:' + Math.round(a.hunger == null ? 100 : a.hunger) + '%"></i></div>';
    for (var i = 1; i <= Math.min(held(item), lines.length - 1); i++) if (lines[i]) { var dxL = root.ABDistinct && ABDistinct.blockLine ? ABDistinct.blockLine(item, i) : null; if (dxL != null) { o += '<div class="aw-l">✦ ' + esc(dxL) + "</div>"; continue; } var rs = rewardStat(item, i); o += '<div class="aw-l">\u2726 ' + esc(lines[i]) + (i === 2 ? " (" + esc((C().themeNames || {})[theme(item)] || "") + ")" : "") + (rs ? ' <b class="aw-st">' + esc(ctext("rewardStat", { stat: rs }, "\u2192 " + rs)) + "</b>" : "") + "</div>"; }
    o += '<div class="aw-btns">' + (root.ABBench && ABBench.gateBtn ? ABBench.gateBtn("awaken", item.uid, "Awaken info\u2026") : '<button type="button" class="btn slim" data-bench-open="awaken" data-uid="' + esc(item.uid) + '">Awaken info\u2026</button>');
    if (s > 0) o += '<button type="button" class="btn slim" data-aw-act="down" data-uid="' + esc(item.uid) + '">Suppress \u2212</button><button type="button" class="btn slim" data-aw-act="up" data-uid="' + esc(item.uid) + '">Wake +</button>';
    return o + "</div></div>";
  }
  function findItem(p, uid) { if (!p || !uid) return null; var l = [].concat(p.inventory && p.inventory.items || [], p.stash && p.stash.items || [], Object.values(p.equipment || {})); return l.find(function (x) { return x && x.uid === uid; }) || null; }
  if (root.document) document.addEventListener("click", function (ev) {
    var t = ev.target.closest && ev.target.closest("[data-aw-act]"); if (!t) return;
    ev.preventDefault(); ev.stopPropagation();
    var s = S(), it = findItem(s && s.player, t.getAttribute("data-uid")); if (!it) return;
    var r = suppress(s.player, it, held(it) + (t.getAttribute("data-aw-act") === "up" ? 1 : -1));
    s.toasts.push({ text: r.toast || r.reason, t: 2.5, kind: r.ok ? "good" : "bad" }); s.pendingSave = true;
  }, true);
  /* ---------- art hook: stage art from data/awaken-art.json, else the normal icon; a small stage badge ---------- */
  // stage shown = held awaken stage on a main-slot item, else 0 (inanimate); missing stage -> highest lower stage -> null (normal icon)
  function artStage(item) { return item && item.awaken && eligible(item) ? held(item) : 0; }
  /* v87h (Scott t864u/t865u): an Ashen unique shows its original unique's art (awakenArt.ashenUseOriginal), tinted and badged by js/ab-ashenmark.js */
  function artKey(item) {
    var a = D().awakenArt || {}, items = a.items || {}, id = item.uniqueId;
    if (item.twinRuneword || id === "ashen_twinrune_crown") return "ashen_twinrune_crown";
    if (id && a.ashenUseOriginal !== false && (item.ashen || String(id).indexOf("ashen_") === 0)) { var o = item.ashenOf || String(id).replace(/^ashen_/, ""); if (items[o]) return o; }
    return id || item.baseId;
  }
  function artPath(item, st) { var a = D().awakenArt || {}, items = a.items || {}, e = items[artKey(item)]; if (!e) return null;
    for (var k = Math.max(0, st | 0); k >= 0; k--) if (e[String(k)]) return e[String(k)]; return null; }
  function badge(item) { if (!on() || !item || !item.awaken || !(item.awaken.stage > 0)) return ""; var cfgA = (D().awakenArt || {}).badge || {}; if (cfgA.show === false) return ""; css();
    return '<span class="aw-badge' + (item.awaken.starved ? " st" : "") + '" title="Awaken stage">' + held(item) + "</span>"; }
  function wrapArt() {
    if (root.ABUiArt && !ABUiArt.__aw) { var orig = ABUiArt.itemHtml; ABUiArt.__aw = true;
      ABUiArt.itemHtml = function (item, cls) { var base = orig.apply(this, arguments); if (!on() || !item) return base;
        var st = artStage(item), pth = artPath(item, st);
        // same classes as the atlas icon (item-ico art) so the rarity glow CSS still draws on top; atlas icon kept hidden as the onerror fallback
        if (pth) base = '<img class="item-ico art aw-art ' + esc(cls || "") + '" data-art="' + esc((ABUiArt.itemArtId && ABUiArt.itemArtId(item)) || "") + '" data-aw-stage="' + st + '" alt="" draggable="false" src="' + esc(pth) +
          '" onerror="var n=this.nextElementSibling;if(n){n.hidden=false;n.outerHTML=n.innerHTML}this.remove()"><span class="aw-fallback" hidden>' + base + "</span>";
        return base + badge(item); }; }
  }
  function pipRow(item) {
    var m = rarityMax(item), s = stage(item), h = held(item), out = "", i;
    for (i = 1; i <= m; i++) {
      var cls = i <= h ? "on" : (i <= s ? "half" : "off");
      out += '<i class="aw-pip ' + cls + '" aria-hidden="true"></i>';
    }
    return '<span class="aw-pips" aria-label="Awaken ' + h + ' of ' + m + '">' + out + "</span>";
  }
  /* v89g (Scott, after stage-5 shot): card shows only the pip row, the stage word, and a small muted Ichor line.
     Per-stage reward text stays on the Bench. Awakened effects already appear in the stats / signature. */
  function cardLine(item) {
    if (!on() || !eligible(item)) return "";
    css();
    var a = ensure(item), s = a.stage || 0, m = maxStage(item), names = C().stageNames || [];
    var word = names[held(item)] || names[s] || "";
    var tok = { stage: String(s + 1), max: String(m), n: "", ilvl: "" };
    var detail = "";
    if (s >= m) detail = ctext("cardFull", { stage: String(s), max: String(m) }, "");
    else if (ready(item)) detail = ctext("cardReady", tok, "awakening automatically");
    else if (ilvlBlocks(item, s + 1) && root.ABBudget && ABBudget.ilvlForStage) {
      tok.ilvl = String(ABBudget.ilvlForStage(s + 1));
      detail = ctext("cardIlvl", tok, "needs hero level " + tok.ilvl);
    } else {
      tok.n = fmt(Math.max(0, Math.ceil(need(s + 1) - (a.ichor || 0))));
      detail = ctext("cardLine", tok, tok.n + " Ichor to Stage " + tok.stage);
    }
    var o = '<div class="aw-card-line" data-aw-card="1"><div class="aw-h">' + esc(word) + " " + pipRow(item) + "</div>";
    if (detail) o += '<div class="aw-ichor">' + esc(detail) + "</div>";
    return o + "</div>";
  }
  /* Do not append the full awaken block to the unique-effect tooltip. */
  if (root.ABEffects && !ABEffects.__aw) { var t0 = ABEffects.tooltipHtml; ABEffects.__aw = true;
    ABEffects.tooltipHtml = function (item) { return t0 ? t0.apply(this, arguments) : ""; }; }
  /* ---------- Bench tab ---------- */
  function icon(it) {
    try { if (root.ABIcons && ABIcons.ready && ABIcons.ready()) { var h = ABIcons.html(it, root.ABCraft && ABCraft.displayId ? ABCraft.displayId(it) : it.tier); if (h) return h; } } catch (e) {}
    try { return (root.ABUiArt && ABUiArt.itemHtml(it)) || ""; } catch (e) { return ""; }
  }
  function benchList(p) {
    var out = [], seen = {}; worn(p).forEach(function (it) { out.push({ it: it, where: "Worn" }); seen[it.uid] = 1; });
    (p.inventory && p.inventory.items || []).forEach(function (it) { if (it && !seen[it.uid] && eligible(it)) out.push({ it: it, where: "Bag" }); });
    return out;
  }
  function benchHtml(s, st) {
    css(); var p = s.player, list = benchList(p), names = C().stageNames || [];
    if (!list.length) return '<div class="card mut">No item can awaken yet. Awaken needs a weapon, body armor, helm or shield of Elite rank or better.</div>';
    if (st.uid) list.sort(function (a, b) { return (b.it.uid === st.uid) - (a.it.uid === st.uid); });
    return '<div class="mut" style="margin-bottom:6px">' + esc(ctext("help", {}, "Wear an item to feed it Ichor from kills. When the bar fills, it awakens automatically.")) + '</div>' + list.map(function (row) {
      var it = row.it, a = ensure(it), s0 = a.stage || 0, m = maxStage(it);
      var nxt = s0 < m ? '<div class="' + (ready(it) ? "ok" : "") + '"><b>' + esc(nextLine(it, true)) + '</b></div>' + segs(it) + '<div class="mut">Ichor ' + fmt(a.ichor || 0) + "</div>" : (ilvlBlocks(it, s0 + 1) ? '<div class="mut">Next: <b>' + esc(names[s0 + 1]) + "</b> unlocks at hero level " + ABBudget.ilvlForStage(s0 + 1) + ". Ichor " + fmt(a.ichor || 0) + " / " + fmt(need(s0 + 1)) + " kept.</div>" : '<div class="ok">' + esc(ctext("full", {}, "Fully awake for its rank")) + ".</div>");
      nxt += '<div class="aw-rw"><div class="mut">' + esc(ctext("rewardHead", {}, "What each stage gives on this item")) + "</div>" + rewardRows(it, m).map(function (r) {
        return '<div class="aw-l' + (r.n <= s0 ? " ok" : "") + '">' + esc(ctext("rewardRow", { n: r.n, name: r.name, line: r.line }, "Stage " + r.n + " \u00b7 " + r.name + ": " + r.line)) + (r.stat ? ' <b class="aw-st">' + esc(ctext("rewardStat", { stat: r.stat }, "\u2192 " + r.stat)) + "</b>" : "") + "</div>"; }).join("") + "</div>";
      var btns =
        (s0 > 0 ? '<button type="button" class="btn2" data-bench-act="sup-down" data-uid="' + esc(it.uid) + '">' + esc(confirmLabel("sup-down", it.uid, "Suppress \u2212")) + '</button><button type="button" class="btn2" data-bench-act="sup-up" data-uid="' + esc(it.uid) + '">Wake +</button>' : "") +
        (testMaxCfg() && (s0 < m || (a.ichor || 0) < need(m) || a.starved || it.dormant) ? '<button type="button" class="btn2" data-bench-act="test-max" data-uid="' + esc(it.uid) + '">' + esc(testMaxCfg().label || "Max awaken (test)") + "</button>" : "") +
        (s0 >= ((C().sleep || {}).fromStage || 5) && it.uniqueId ? '<button type="button" class="btn2" data-bench-act="sleep" data-uid="' + esc(it.uid) + '">' + esc(confirmLabel("sleep", it.uid, "Sleep (Remnant)")) + "</button>" : "");
      var mul = root.ABPower ? ABPower.stagePower(it) : 1;
      return '<div class="card" data-aw-row="' + esc(it.uid) + '"><div class="row">' + (root.ABBench && ABBench.icoWrap ? ABBench.icoWrap(icon(it), it) : '<div class="ico">' + icon(it) + '</div>') + '<div style="flex:1;min-width:0"><div class="nm">' + esc(it.name) + ' <span class="mut">' + esc(row.where) + " \u00b7 " + esc((root.ABCraft && ABCraft.rankLabel ? ABCraft.rankLabel(it) : tierOf(it))) + '</span></div><div>' + esc(names[held(it)]) + ' <span style="color:#ff7a4a;letter-spacing:2px">' + pips(it) + '</span> <span class="mut">item power x' + mul.toFixed(1) + "</span>" + (a.starved ? ' <span class="no">Starved</span>' : "") + "</div>" + nxt +
        '</div><div style="display:flex;flex-direction:column;gap:4px">' + btns + "</div></div>" + "</div>";
    }).join("");
  }
  /* v88f (Scott pt982u): STAGING-only test control. Sets an item's awaken stage to its max with full Ichor and Hunger. Needs a STAGING build AND forge.json testKit.enabled; data in power.json awaken.testMax */
  function testMaxCfg() {
    var t = C().testMax, f = ((root.ASHBOUND_DATA || {}).forge || {}).testKit;
    return t && t.enabled !== false && root.ASHBOUND_CONFIG && ASHBOUND_CONFIG.STAGING === true && f && f.enabled ? t : null;
  }
  function testMax(p, it) {
    var t = testMaxCfg(); if (!t) return { ok: false, toast: "Test control is off.", kind: "bad" };
    var a = ensure(it), a0 = a.stage || 0; migrateItem(it); a.asleep = false;
    var m = maxStage(it); if (!(m > 0)) return { ok: false, toast: String(t.none || "{name} cannot awaken.").split("{name}").join(it.name || "It"), kind: "bad" };
    a.stage = Math.max(a0, m); a.ichor = Math.max(a.ichor || 0, need(m)); a.hunger = (C().hunger || {}).max || 100; a.starved = false; a.active = a.active == null ? null : a.active;
    if (it.dormant) it.dormant = false;
    if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc();
    return { ok: true, toast: String(t.toast || "{name}: stage {stage} (max), Ichor full, fed.").split("{name}").join(it.name || "It").split("{stage}").join(String(a.stage)) };
  }
  /* v88f: Awaken and Sleep need a second tap (data power.json awaken.confirm); Suppress / Wake + stay one tap */
  var pend = null;
  function confirmCfg() { var c = C().confirm; return c && c.enabled !== false ? c : null; }
  function pending(act, uid) { var c = confirmCfg(); return !!(c && pend && pend.act === act && pend.uid === uid && Date.now() - pend.t < (c.windowSec || 6) * 1000); }
  function confirmLabel(act, uid, label) { var c = confirmCfg(); return pending(act, uid) && c[act] && c[act].label ? c[act].label : label; }
  function benchAct(act, el, s) {
    var p = s.player, it = findItem(p, el.getAttribute("data-uid")); if (!it) return { ok: false, toast: "Item not found.", kind: "bad" };
    var cc = confirmCfg();
    if (cc && cc[act] && typeof cc[act] === "object") {
      if (!pending(act, it.uid)) {
        var ck = act === "awaken" ? canAwaken(p, it) : { ok: true };
        if (!ck.ok) return { ok: false, toast: ck.reason, kind: "bad" };
        pend = { act: act, uid: it.uid, t: Date.now() };
        return { ok: false, toast: String(cc[act].toast || "").split("{name}").join(it.name || "It").split("{cost}").join(act === "awaken" ? costText(p, ck.cost).replace(/<[^>]*>/g, "") : ""), kind: "bad" };
      }
      pend = null;
    } else pend = null;
    var r = act === "awaken" ? { ok: false, reason: "Items awaken automatically from Ichor earned by kills." } : act === "test-max" ? testMax(p, it) : act === "sup-down" ? suppress(p, it, held(it) - 1) : act === "sup-up" ? suppress(p, it, held(it) + 1) : act === "sleep" ? sleep(p, it) : null;
    if (r && !r.ok && !r.toast) r.toast = r.reason;
    return r;
  }

  /* Repair items mutated or wiped during a 1H<->2H swap (or an older save). Never lowers a saved value.
     Every saved item, whatever its stage, uses the same one-time Ichor migration and automatic awakening.
     If base weapon dmg/aps were wiped below the item base, restore the base. */
  function baseOf(it) {
    var id = it && it.baseId, D = root.ASHBOUND_DATA || {}, list = D.itemBases || [];
    if (!id) return null;
    if (Array.isArray(list)) { for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i]; return null; }
    return list[id] || null;
  }
  function repairSavedItem(it) {
    if (!it) return false;
    var changed = false, b = baseOf(it);
    if (b && b.dmg) {
      if ((it.dmgMin || 0) < b.dmg[0]) { it.dmgMin = b.dmg[0]; changed = true; }
      if ((it.dmgMax || 0) < b.dmg[1]) { it.dmgMax = b.dmg[1]; changed = true; }
    }
    if (b && b.aps && (it.aps || 0) < b.aps) { it.aps = b.aps; changed = true; }
    if (migrateItem(it)) changed = true;
    return changed;
  }
  function walkRepair(bag) {
    if (!bag) return;
    if (Array.isArray(bag)) { bag.forEach(repairSavedItem); return; }
    if (bag.items) { walkRepair(bag.items); return; }
    Object.keys(bag).forEach(function (k) { if (bag[k] && typeof bag[k] === "object") repairSavedItem(bag[k]); });
  }
  function repairPlayer(p, world) {
    if (!p) return p;
    if (root.ABBudget && ABBudget.withHero) return ABBudget.withHero(p, function () { return repairPlayer0(p, world); });
    return repairPlayer0(p, world);
  }
  function repairPlayer0(p, world) {
    if (!p) return p;
    walkRepair(p.equipment);
    walkRepair(p.inventory);
    walkRepair(p.stash);
    if (p.stashTabs && Array.isArray(p.stashTabs.tabs)) p.stashTabs.tabs.forEach(function (t) { if (t && t !== p.stash) walkRepair(t); });
    walkRepair(p.cube);
    walkRepair(p.belt);
    if (p.consume) repairSavedItem(p.consume);
    if (p.hireling && p.hireling.equipment) walkRepair(p.hireling.equipment);
    if (p.companions) p.companions.forEach(function (c) { if (c && c.equipment) walkRepair(c.equipment); });
    worldLoots(world, repairSavedItem);
    if (!on()) return p;

    /* Other saved pockets (overflow, returned items, shared-stash caches). Only run this full walk when a save loads. */
    var seen = new Set();
    (function scan(o, depth) {
      if (!o || typeof o !== "object" || depth > 8 || seen.has(o)) return;
      seen.add(o);
      if (!Array.isArray(o) && o.awaken && typeof o.awaken === "object" && (o.uid || o.baseId || o.slot)) { migrateItem(o); return; }
      for (var k in o) {
        if (k.charAt(0) === "_") continue;
        var v = o[k];
        if (v && typeof v === "object" && !ArrayBuffer.isView(v)) scan(v, depth + 1);
      }
    })(p, 0);

    var changes = [];
    eachOwned(p, function (it) { autoAdvance(p, it, changes); });
    var extraLists = p.charms && Array.isArray(p.charms.items) ? [p.charms.items] : [];
    var shards = convertMaterials(p, extraLists);
    p.awakenMatsConverted = 2;
    queueNotice(p, changes, shards);
    return p;
  }

  /* ---------- save: SAVE_VERSION 9 (fold the Consume slot) ---------- */
  function migratePlayer(p) {
    if (!p) return p;
    wallet(p);
    var c = p.consume;
    if (c && typeof c === "object") {
      var lv = c.consumeLevel || 0, per = (C().consumeFold || {}).levelsPerStage || 4;
      delete c.dormant; c.consumeMul = 1;
      var a = ensure(c), mx = (C().maxStageByRarity || {})[tierOf(c)] || 0;
      a.stage = Math.min(mx, Math.floor(lv / per)); a.ichor = a.stage ? need(a.stage) : 0; a.autoCurve = 2; a.hunger = (C().hunger || {}).max || 100;
      var slot = c.slot; p.equipment = p.equipment || {};
      if (slot && p.equipment[slot] == null && (C().slots || []).indexOf(slot) >= 0) p.equipment[slot] = c;
      else { p.consumeReturned = p.consumeReturned || []; p.consumeReturned.push(c); }
      p.consume = null;
    }
    var all = [].concat(p.inventory && p.inventory.items || [], p.stash && p.stash.items || [], Object.values(p.equipment || {}));
    all.forEach(function (it) { if (it && it.awaken && typeof it.awaken !== "object") delete it.awaken; });
    return p;
  }
  function migrateSave(dto) { if (dto && dto.player) { migratePlayer(dto.player); repairPlayer(dto.player, dto.world); } return dto; }
  /* items the migration could not place in a gear slot go to the bag (or stash) once the game is running */
  function placeReturned(p) {
    if (!p || !p.consumeReturned || !p.consumeReturned.length || !root.ASHBOUND || !ASHBOUND.give) return;
    var l = p.consumeReturned.slice(); p.consumeReturned = []; l.forEach(function (it) { ASHBOUND.give(it); });
  }
  function bind() {
    if (bound || !root.ABBus) return; bound = true;
    ABBus.on("combat:killed", onKill); ABBus.on("combat:hit", onCombat); ABBus.on("combat:struck", onCombat); ABBus.on("combat:playerHurt", onCombat);
  }
  /* v84q1: ground drops show stage art when cheap — lazy-load the file, bake a small canvas, cache per path; until ready the normal icon stays */
  var gCache = Object.create(null);
  function groundOn() { return on() && C().groundArt !== false; }
  function groundCanvas(item) {
    if (!groundOn() || !item || !root.document) return null;
    var pth = artPath(item, artStage(item)); if (!pth) return null;
    var c = gCache[pth]; if (c && c !== "loading" && c !== "fail") return c;
    if (!c) {
      gCache[pth] = "loading";
      var im = new Image();
      im.onload = function () {
        var max = C().groundMaxPx || 64, sc = max / Math.max(1, im.naturalWidth, im.naturalHeight);
        var w = Math.max(1, Math.round(im.naturalWidth * sc)), h = Math.max(1, Math.round(im.naturalHeight * sc));
        var cv = document.createElement("canvas"); cv.width = w; cv.height = h;
        cv.getContext("2d").drawImage(im, 0, 0, w, h);
        gCache[pth] = cv;
      };
      im.onerror = function () { gCache[pth] = "fail"; };
      im.src = pth;
    }
    return null;
  }
  function wrapCanvas() {
    if (!root.ABIcons || ABIcons.__aw || !ABIcons.canvas) return;
    var orig = ABIcons.canvas; ABIcons.__aw = true;
    ABIcons.canvas = function (item) { return groundCanvas(item) || orig.apply(this, arguments); };
  }
  function init() {
    bind(); wrapArt(); wrapCanvas();
    if (root.ABBench) ABBench.register({ id: "awaken", label: "Awaken", order: 10, html: benchHtml, onAct: benchAct });
  }
  if (root.document) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init(); }
  if (root.ASHBOUND_DATA_READY && root.ASHBOUND_DATA_READY.then) root.ASHBOUND_DATA_READY.then(function () { wrapArt(); wrapCanvas(); });
  root.ABAwaken = {
    isRetiredMat: function (id) { return on() && retired(id); },
    sharedMaterialValue: function (sh) {
      if (!on() || !sh || !Array.isArray(sh.items)) return 0;
      var n = 0; sh.items.forEach(function (it) { if (it && retired(it.matId)) { var q = it.amount == null ? 1 : Number(it.amount) || 0; if (q > 0) n += q * C().retiredMats[it.matId]; } }); return n;
    },
    sharedMaterialPay: function (p, n) { var w = wallet(p); w.ichor_shard = (w.ichor_shard || 0) + n; p.awakenMatsConverted = 2; queueNotice(p, [], n); var s = S(); if (s && s.player === p) s.pendingSave = true; },
    syncPlayer: syncPlayer, migrateItem: migrateItem, rescaleIchor: rescaleIchor,
    migrateShared: function (sh) {
      if (!sh || !on()) return sh;
      (sh.items || []).forEach(migrateItem);
      (sh.tabs || []).forEach(function (t) { (t && t.items || []).forEach(migrateItem); });
      return sh;
    }, rarityMax: rarityMax, rewardStat: rewardStat, rewardRows: rewardRows, on: on, eligible: eligible, maxStage: maxStage, ensure: ensure, stage: stage, held: held, active: active, need: need, ready: ready, gate: gate, testMax: testMax, cardLine: cardLine,
    canAwaken: canAwaken, awaken: awaken, suppress: suppress, sleep: sleep, bagExtra: bagExtra, cardFold: cardFold, mimicNow: mimicNow, mimicVariant: mimicVariant, mimicStats: mimicStats, onKill: onKill, tick: tick, inCombat: inCombat,
    markCombat: function (t) { lastCombat = t == null ? nowT() : t; }, mimicFight: mimicFight, mimicFired: function () { return mimicFired; }, mimicNow: mimicNow, mimicTimer: function () { return mimicT; }, theme: theme, block: block, badge: badge, artPath: artPath, artStage: artStage, wallet: wallet, count: count, canPay: canPay, pay: pay,
    addMat: addMat, matName: matName, costText: costText, walletText: walletText, migrateSave: migrateSave, migratePlayer: migratePlayer, repairSavedItem: repairSavedItem, repairPlayer: repairPlayer, placeReturned: placeReturned, icon: icon, findItem: findItem, wrapArt: wrapArt, groundCanvas: groundCanvas, groundCache: function () { return gCache; } };
})(typeof window !== "undefined" ? window : self);
