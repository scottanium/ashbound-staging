/* Ashbound v84g + invpots + v88j + v88n: health and mana potions each sit on one HUD icon with a charge count.
   belt[0] = health stack, belt[2] = mana stack (belt[1] and belt[3] stay null; the second mana slot is retired).
   The equipped belt's rank sets how many charges each stack holds (data/ui.json flasks.beltCaps / noBelt /
   uniqueMin / setMin). Over-cap charges (after swapping to a smaller belt) are kept until drunk, never dropped.
   v88n: potions never enter the bag. Walk-over and tap pickup go through takeLoot() (belt if there is room;
   a health potion is drunk on the spot if the belt is full and life is missing; mana potions are never auto-consumed
   and stay on the ground when the mana stack is full). Saved bag potions migrate into the belt; surplus is discarded.
   Values live in data/ui.json flasks (autoPickup, autoPickupRadius, magnetRadius, healthDrinkWhenMissing,
   manaAutoConsume, missingMin, migrateBag, bagNever). Vendor buy and Fill belt still go through add() / fill().
   v88j: use() heals max(flat, pct of max life/mana) from data/ui.json flasks.heal; a small instant share, the rest over overSec; cooldownSec per type.
   v89c: when genspend.potion.manaMode is off, the mana slot is hidden, mana potions are cashed for their sell value on load, and they no longer drop. */
(function (root) {
  "use strict";
  var LIFE = 0, SKIP = 1, MANA0 = 2, MANA1 = 3;
  var RANKS = ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"];

  function fcfg() {
    var u = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {};
    return u.flasks || {};
  }
  function healCfg() { return fcfg().heal || {}; }
  function manaPotsOn() { return !(root.ABGen && ABGen.manaPotsOn) || ABGen.manaPotsOn(); }
  function isManaPot(it) { return !!(it && it.rarity === "potion" && it.kind === "mana"); }
  function sellGold(it) {
    var price = (it && it.price != null) ? +it.price : 20;
    if (!(price > 0)) price = 20;
    var unit = (typeof root.ma === "function") ? root.ma(it) : Math.max(1, Math.floor(price * 0.35));
    if (!(unit > 0)) unit = 1;
    var n = countOf(it);
    if (n < 1) n = 1;
    return unit * n;
  }
  function cashList(list, into) {
    if (!list || !list.length) return 0;
    var gold = 0, i, it, keep = [];
    for (i = 0; i < list.length; i++) {
      it = list[i];
      if (isManaPot(it)) { gold += sellGold(it); }
      else keep.push(it);
    }
    if (keep.length === list.length) return 0;
    list.length = 0;
    for (i = 0; i < keep.length; i++) list.push(keep[i]);
    return gold;
  }
  function cashMana(player, world) {
    if (manaPotsOn() || !player) return { gold: 0, count: 0 };
    var before = player.gold || 0, gold = 0, i, it, b;
    b = ensure(player);
    for (i = 0; i < b.length; i++) {
      it = b[i];
      if (isManaPot(it)) { gold += sellGold(it); b[i] = null; }
    }
    if (player.inventory && player.inventory.items) gold += cashList(player.inventory.items);
    if (player.stash && player.stash.items) gold += cashList(player.stash.items);
    if (player.stashTabs && Array.isArray(player.stashTabs.tabs)) {
      player.stashTabs.tabs.forEach(function (tab) {
        if (tab && tab.items && tab !== player.stash) gold += cashList(tab.items);
      });
    }
    if (player.cube && player.cube.items) gold += cashList(player.cube.items);
    if (world && Array.isArray(world.loots)) {
      var keep = [];
      for (i = 0; i < world.loots.length; i++) {
        it = world.loots[i] && world.loots[i].item;
        if (isManaPot(it)) gold += sellGold(it);
        else keep.push(world.loots[i]);
      }
      world.loots = keep;
    }
    if (gold) player.gold = (player.gold || 0) + gold;
    return { gold: gold, count: gold ? 1 : 0, total: player.gold || 0, before: before };
  }
  function tiers() {
    return (healCfg().tiers || []).slice().sort(function (a, b) { return (a.minLevel || 1) - (b.minLevel || 1); });
  }
  function tierForLevel(level) {
    var list = tiers(), t = list[0] || null, lv = +level || 1, i;
    for (i = 0; i < list.length; i++) if (lv >= (list[i].minLevel || 1)) t = list[i];
    return t;
  }
  function tierOf(it) {
    var list = tiers(), i, nm, amt;
    if (!list.length) return null;
    if (it && it.flaskTier) {
      for (i = 0; i < list.length; i++) if (list[i].id === it.flaskTier) return list[i];
    }
    if (it && it.name) {
      nm = String(it.name);
      for (i = list.length - 1; i >= 0; i--) if (list[i].name && nm.indexOf(list[i].name) === 0) return list[i];
    }
    if (it && it.amount != null) {
      amt = +it.amount;
      for (i = 0; i < list.length; i++) if (amt === list[i].lifeFlat || amt === list[i].manaFlat) return list[i];
    }
    return list[0];
  }
  function capOf(sheet, kind) {
    return kind === "mana" ? ((sheet && sheet.mana) || 0) : ((sheet && sheet.life) || 0);
  }
  function healTotal(it, sheet, kind) {
    kind = kind || (it && it.kind) || "life";
    var t = tierOf(it) || {}, h = healCfg();
    var pct = kind === "mana" ? (+t.manaPct || 0) : (+t.lifePct || 0);
    var flat = kind === "mana" ? (+t.manaFlat || 0) : (+t.lifeFlat || 0);
    if (!(flat > 0) && it && it.amount != null) flat = +it.amount || 0;
    var fromPct = Math.round(pct * capOf(sheet, kind));
    var blend = h.blend || "maxFlatOrPct";
    if (blend === "pctOnly") return fromPct;
    var base = blend === "flatOnly" ? flat : Math.max(flat, fromPct);
    if (kind !== "mana" && root.ABTtpc && ABTtpc.flaskMul) base *= ABTtpc.flaskMul(); /* v88x: Kiln's Due / The Unspent Cut weaker flasks */
    return base;
  }
  function fmtPct(p) {
    var n = Math.round((+p || 0) * 1000) / 10;
    if (Math.abs(n - Math.round(n)) < 1e-6) return String(Math.round(n)) + "%";
    return String(n) + "%";
  }
  function fmtAmt(n) {
    n = Math.round(n);
    var neg = n < 0; n = Math.abs(n);
    var s = String(n);
    if (s.length <= 3) return (neg ? "-" : "") + s;
    return (neg ? "-" : "") + s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function fillTpl(tpl, map) {
    return String(tpl || "").replace(/\{(\w+)\}/g, function (_, k) { return map[k] != null ? map[k] : ""; });
  }
  function cardText(it, sheet) {
    var h = healCfg(), kind = (it && it.kind) || "life";
    var t = tierOf(it) || {};
    var pct = kind === "mana" ? t.manaPct : t.lifePct;
    var flat = kind === "mana" ? t.manaFlat : t.lifeFlat;
    var stat = kind === "mana" ? "Focus" : "life";
    var card = h.card || {};
    var map = { pct: fmtPct(pct), flat: fmtAmt(flat || (it && it.amount) || 0), stat: stat, amount: "" };
    if (sheet) {
      var total = healTotal(it, sheet, kind);
      map.amount = fmtAmt(total);
      var fromPct = Math.round((pct || 0) * capOf(sheet, kind));
      if (fromPct > (flat || 0) && card.knownPct) return fillTpl(card.knownPct, map);
      if (card.known) return fillTpl(card.known, map);
    }
    return fillTpl(card.generic || card.known || "Restores {pct} of your {stat}.", map);
  }
  function ready(player, kind) {
    if (!player) return false;
    var cd = player.flaskCd || {};
    return !(cd[kind] > 0);
  }
  function tick(player, sheet, dt) {
    if (!player || !(dt > 0)) return;
    var cd = player.flaskCd || (player.flaskCd = { life: 0, mana: 0 });
    if (cd.life > 0) cd.life = Math.max(0, cd.life - dt);
    if (cd.mana > 0) cd.mana = Math.max(0, cd.mana - dt);
    var hot = player.flaskHot;
    if (!hot || !sheet) return;
    function apply(kind) {
      var h = hot[kind];
      if (!h || !(h.left > 0)) return;
      var give = Math.min(h.left, (h.perSec || 0) * dt);
      h.left -= give;
      if (kind === "mana") player.mana = Math.min(sheet.mana, (player.mana || 0) + give);
      else if (player.hp > 0) player.hp = Math.min(sheet.life, (player.hp || 0) + give);
    }
    apply("life");
    apply("mana");
  }

  function cfg() {
    var f = fcfg();
    var n = f.noBelt != null ? +f.noBelt : f.lifeCharges != null ? +f.lifeCharges : 2;
    if (!isFinite(n) || n < 1) n = 2;
    return { lifeCharges: Math.floor(n) };
  }
  /* v91c: town stall health flasks (data/ui.json flasks.shop). index.html cs() / im() / rc() read these. */
  function shopCfg() {
    var c = fcfg().shop || {};
    return { lifeRows: c.lifeRows != null ? Math.max(0, Math.floor(+c.lifeRows)) : 4, restock: c.restock !== false, priceLevelPct: +c.priceLevelPct || 0 };
  }
  function shopPrice(level, tierPrice) {
    var c = shopCfg(), t = tierForLevel(level), lv = Math.max(0, (+level || 1) - ((t && t.minLevel) || 1));
    return Math.max(1, Math.round((+tierPrice || (t && t.price) || 20) * (1 + c.priceLevelPct / 100 * lv)));
  }
  function family(it) {
    if (!it) return "normal";
    if (root.ABCraft && root.ABCraft.family) { try { return root.ABCraft.family(it); } catch (e) { /* fall through */ } }
    if (it.uniqueId || it.rarity === "unique") return "unique";
    if (it.setId || it.setItemId || it.rarity === "set") return "set";
    return "normal";
  }
  function beltRank(it) {
    if (!it) return null;
    if (RANKS.indexOf(it.tier) >= 0) return it.tier;
    if (RANKS.indexOf(it.rarity) >= 0) return it.rarity;
    return "common";
  }
  // charges per potion type for a belt item (null = no belt)
  function capForBelt(it) {
    var f = fcfg(), base = cfg().lifeCharges;
    if (!it) return base;
    var caps = f.beltCaps || {};
    var c = +caps[beltRank(it)];
    if (!isFinite(c) || c < 1) c = base;
    var fam = family(it);
    if (fam === "unique" && f.uniqueMin) c = Math.max(c, +f.uniqueMin);
    if (fam === "set" && f.setMin) c = Math.max(c, +f.setMin);
    return Math.floor(c);
  }
  function max(player) {
    var p = player || (root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.player);
    var belt = p && p.equipment ? p.equipment.belt : null;
    return capForBelt(belt);
  }
  function ensure(player) {
    if (!player) return [];
    if (!Array.isArray(player.belt)) player.belt = [null, null, null, null];
    while (player.belt.length < 4) player.belt.push(null);
    return player.belt;
  }
  function countOf(it) {
    if (!it || (it.kind !== "life" && it.kind !== "mana")) return 0;
    var c = it.charges != null ? +it.charges : 1;
    return isFinite(c) && c > 0 ? Math.floor(c) : 0;
  }
  function slotOf(kind) { return kind === "mana" ? MANA0 : LIFE; }
  function count(player, kind) {
    var b = player && player.belt;
    return b ? countOf(b[slotOf(kind || "life")]) : 0;
  }
  function stash(player, item) {
    if (!item || !player) return;
    var inv = player.inventory;
    if (!inv || !inv.items) return;
    if (typeof root.q === "function") { root.q(inv, item); return; }
    if (inv.items.some(function (x) { return x && x.uid === item.uid; })) return;
    inv.items.push(item);
  }
  // merge every life / mana potion in the belt into its stack; nothing is clamped or lost
  function merge(list) {
    var keep = null, acc = 0;
    list.forEach(function (pot) {
      var c = pot.charges != null ? countOf(pot) : 1;
      if (c < 1) return;
      if (!keep) { keep = pot; acc = c; } else acc += c;
    });
    if (keep) keep.charges = acc;
    return keep;
  }
  function migrate(player) {
    if (!player) return player;
    if (!manaPotsOn()) cashMana(player);
    var b = ensure(player);
    var lifeItems = [], manaItems = [], extras = [];
    for (var i = 0; i < b.length; i++) {
      var it = b[i];
      if (!it) continue;
      if (it.kind === "life") lifeItems.push(it);
      else if (it.kind === "mana") manaItems.push(it);
      else extras.push(it);
    }
    b[LIFE] = merge(lifeItems);
    b[SKIP] = null;
    b[MANA0] = merge(manaItems);
    b[MANA1] = null;
    b.length = 4;
    extras.forEach(function (x) { stash(player, x); });
    return player;
  }
  function room(player, potion) {
    if (!player || !potion || potion.rarity !== "potion") return 0;
    if (potion.kind !== "life" && potion.kind !== "mana") return 0;
    return Math.max(0, max(player) - count(player, potion.kind));
  }
  function add(player, potion) {
    if (!player || !potion || potion.rarity !== "potion") return false;
    if (potion.kind !== "life" && potion.kind !== "mana") return false;
    if (potion.kind === "mana" && !manaPotsOn()) return false;
    migrate(player);
    var b = ensure(player), idx = slotOf(potion.kind);
    var free = room(player, potion);
    if (free < 1) return false;
    var inc = potion.charges != null ? countOf(potion) : 1;
    if (inc < 1) inc = 1;
    var take = Math.min(free, inc);
    if (!b[idx]) {
      potion.charges = take;
      b[idx] = potion;
    } else {
      b[idx].charges = countOf(b[idx]) + take;
    }
    return true;
  }
  function use(player, sheet, index) {
    if (!player || !sheet) return { ok: false };
    migrate(player);
    var b = ensure(player);
    var kind = (index === 2 || index === 3 || index === "2" || index === "3" || index === "mana") ? "mana" : "life";
    var idx = slotOf(kind), it = b[idx], n = countOf(it);
    if (!it || n < 1) return { ok: false };
    var cd = player.flaskCd || (player.flaskCd = { life: 0, mana: 0 });
    if (kind === "mana" && root.ABGen && root.ABGen.potionUse) { var gr = root.ABGen.potionUse(player, sheet, it, n, b, idx); if (gr) return gr; } // v89a: Focus refill / off
    if (cd[kind] > 0) return { ok: false, reason: "cooldown", left: cd[kind] };
    var h = healCfg();
    var amt = healTotal(it, sheet, kind);
    if (!(amt > 0)) amt = it.amount || 0;
    var share = h.instantShare != null ? +h.instantShare : 0.2;
    if (!(share >= 0) || share > 1) share = 0.2;
    var overSec = h.overSec != null ? +h.overSec : 2;
    if (!(overSec > 0)) overSec = 2;
    var instant = Math.round(amt * share);
    if (instant < 0) instant = 0;
    if (instant > amt) instant = amt;
    var rest = amt - instant;
    if (kind === "mana") player.mana = Math.min(sheet.mana, (player.mana || 0) + instant);
    else player.hp = Math.min(sheet.life, (player.hp || 0) + instant);
    var hot = player.flaskHot || (player.flaskHot = {});
    if (rest > 0) hot[kind] = { left: rest, perSec: rest / overSec, overSec: overSec };
    else hot[kind] = { left: 0, perSec: 0, overSec: 0 };
    var cdSec = h.cooldownSec != null ? +h.cooldownSec : 0;
    if (cdSec > 0) cd[kind] = cdSec;
    it.charges = n - 1;
    if (it.charges <= 0) b[idx] = null;
    return { ok: true, kind: kind, amount: amt, instant: instant, over: rest, overSec: overSec };
  }
  function fill(player, take) {
    if (!player) return { toast: "No flasks in the pack.", filled: 0 };
    migrate(player);
    var filled = 0;
    function inv() { return (player.inventory && player.inventory.items) || []; }
    function pull(kind) {
      var a = inv().find(function (n) { return n && n.rarity === "potion" && n.kind === kind; });
      if (!a) return null;
      if (typeof take === "function") take(player.inventory, a.uid);
      else {
        var items = inv();
        var i = items.findIndex(function (n) { return n && n.uid === a.uid; });
        if (i >= 0) items.splice(i, 1);
      }
      return a;
    }
    (manaPotsOn() ? ["life", "mana"] : ["life"]).forEach(function (kind) {
      while (count(player, kind) < max(player)) {
        var pot = pull(kind);
        if (!pot) break;
        var c = pot.charges != null ? countOf(pot) : 1, free = max(player) - count(player, kind);
        if (c > free) {
          // only part of a stacked pack potion fits: split it, the rest stays in the pack
          var rest = Object.assign({}, pot, { charges: c - free });
          pot = Object.assign({}, pot, { uid: (pot.uid || "po") + "-f" + Date.now().toString(36), charges: free });
          stash(player, rest);
        }
        add(player, pot);
        filled += 1;
      }
    });
    return { toast: filled ? "Belt filled." : "No flasks in the pack.", filled: filled };
  }
  function fresh(make) {
    var pot = make("life", 1);
    pot.charges = cfg().lifeCharges;
    var mana = manaPotsOn() ? make("mana", 1) : null;
    if (mana) mana.charges = 1;
    return [pot, null, mana, null];
  }
  function dummy(kind) {
    return { rarity: "potion", kind: kind, name: kind === "mana" ? "Focus flask" : "Life flask" };
  }
  function paintStack(btn, it, n, kind, icon, title, cap, player) {
    var cdLeft = 0;
    if (player && player.flaskCd && player.flaskCd[kind] != null) cdLeft = player.flaskCd[kind] || 0;
    btn.className = "flask " + kind + " rar-potion" + (n ? "" : " is-empty") + (cdLeft > 0 ? " is-cd" : "");
    btn.innerHTML = icon(it || dummy(kind)) + '<span class="flask-count">' + n + "</span>";
    btn.title = n ? title(it) + " (" + n + " / " + cap + ")" : (kind === "mana" ? "Empty Focus potion" : "Empty health potion");
    btn.setAttribute("data-charges", String(n));
    btn.setAttribute("data-cap", String(cap));
    btn.setAttribute("data-kind", kind);
    btn.setAttribute("data-cd", cdLeft > 0 ? String(+cdLeft.toFixed(2)) : "0");
    btn.setAttribute("data-index", kind === "mana" ? String(MANA0) : "0");
  }
  function paint(rootEl, player, hooks) {
    if (!rootEl || !player) return;
    migrate(player);
    hooks = hooks || {};
    var icon = hooks.icon || function () { return ""; };
    var title = hooks.title || function (it) { return (it && it.name) || ""; };
    var cap = max(player);
    var lifeBtn = rootEl.querySelector("#flask-life") || rootEl.querySelector("#belt-left .flask");
    if (lifeBtn) paintStack(lifeBtn, player.belt[LIFE], count(player, "life"), "life", icon, title, cap, player);
    var manaBtns = rootEl.querySelectorAll("#belt-right button.flask:not(#flask-life)");
    var hideMana = !manaPotsOn();
    if (document.body) document.body.classList.toggle("mana-pots-off", hideMana);
    if (hideMana) {
      for (var i = 0; i < manaBtns.length; i++) {
        if (!manaBtns[i].id && i === 0) manaBtns[i].id = "flask-mana";
        manaBtns[i].className = "flask hidden mana";
        manaBtns[i].innerHTML = "";
        manaBtns[i].title = "";
        manaBtns[i].style.display = "none";
        manaBtns[i].setAttribute("data-index", String(i === 0 ? MANA0 : MANA1));
      }
    } else {
      if (manaBtns[0]) {
        if (!manaBtns[0].id) manaBtns[0].id = "flask-mana";
        manaBtns[0].style.display = "";
        paintStack(manaBtns[0], player.belt[MANA0], count(player, "mana"), "mana", icon, title, cap, player);
      }
      for (var j = 1; j < manaBtns.length; j++) {
        manaBtns[j].className = "flask hidden";
        manaBtns[j].innerHTML = "";
        manaBtns[j].title = "";
        manaBtns[j].style.display = "";
        manaBtns[j].setAttribute("data-index", String(MANA1));
      }
    }
  }


  function isPot(it) { return !!(it && it.rarity === "potion" && (it.kind === "life" || it.kind === "mana")); }
  function autoRadius() { var n = +fcfg().autoPickupRadius; return n > 0 ? n : 0.72; }
  function magnetRadius() { var n = +fcfg().magnetRadius; return n > 0 ? n : 2.6; }
  function missingAmt(player, sheet, kind) {
    if (!player || !sheet) return false;
    var min = fcfg().missingMin != null ? +fcfg().missingMin : 1;
    if (!(min >= 0)) min = 1;
    if (kind === "mana") return (player.mana || 0) < ((sheet.mana || 0) - min);
    return (player.hp || 0) < ((sheet.life || 0) - min);
  }
  function shouldAutoPick(player, sheet, it) {
    if (fcfg().autoPickup === false) return false;
    if (!isPot(it)) return false;
    if (room(player, it) > 0) return true;
    if (it.kind === "mana") return false;
    if (fcfg().healthDrinkWhenMissing === false) return false;
    return missingAmt(player, sheet, "life");
  }
  function applyDrink(player, sheet, it) {
    if (!player || !sheet || !isPot(it)) return { ok: false };
    var kind = it.kind || "life";
    var h = healCfg();
    var amt = healTotal(it, sheet, kind);
    if (!(amt > 0)) amt = it.amount || 0;
    var share = h.instantShare != null ? +h.instantShare : 0.2;
    if (!(share >= 0) || share > 1) share = 0.2;
    var overSec = h.overSec != null ? +h.overSec : 2;
    if (!(overSec > 0)) overSec = 2;
    var instant = Math.round(amt * share);
    if (instant < 0) instant = 0;
    if (instant > amt) instant = amt;
    var rest = amt - instant;
    if (kind === "mana") player.mana = Math.min(sheet.mana, (player.mana || 0) + instant);
    else player.hp = Math.min(sheet.life, (player.hp || 0) + instant);
    var hot = player.flaskHot || (player.flaskHot = {});
    if (rest > 0) hot[kind] = { left: rest, perSec: rest / overSec, overSec: overSec };
    else hot[kind] = { left: 0, perSec: 0, overSec: 0 };
    var cd = player.flaskCd || (player.flaskCd = { life: 0, mana: 0 });
    var cdSec = h.cooldownSec != null ? +h.cooldownSec : 0;
    if (cdSec > 0) cd[kind] = cdSec;
    return { ok: true, kind: kind, amount: amt, instant: instant, over: rest, overSec: overSec };
  }
  function takeLoot(player, sheet, it) {
    if (!isPot(it)) return { ok: false };
    if (isManaPot(it) && !manaPotsOn()) {
      var g = sellGold(it);
      player.gold = (player.gold || 0) + g;
      return { ok: true, how: "gold", gold: g, toast: "Sold for " + g + " gold." };
    }
    migrate(player);
    if (room(player, it) > 0 && add(player, it)) return { ok: true, how: "belt" };
    if (it.kind === "life" && fcfg().healthDrinkWhenMissing !== false && missingAmt(player, sheet, "life")) {
      var r = applyDrink(player, sheet, it);
      if (r.ok) return { ok: true, how: "drink", toast: "Drank " + (it.name || "a potion") + ".", drink: r };
    }
    return { ok: false, how: "leave", toast: "Belt is full." };
  }
  function vacuumBag(player) {
    if (!player || fcfg().migrateBag === false) return { moved: 0, dropped: 0 };
    var inv = player.inventory && player.inventory.items;
    if (!inv || !inv.length) return { moved: 0, dropped: 0 };
    var pots = [], rest = [], i, it, moved = 0, dropped = 0;
    for (i = 0; i < inv.length; i++) {
      it = inv[i];
      if (isPot(it)) pots.push(it);
      else rest.push(it);
    }
    if (!pots.length) return { moved: 0, dropped: 0 };
    inv.length = 0;
    for (i = 0; i < rest.length; i++) inv.push(rest[i]);
    for (i = 0; i < pots.length; i++) {
      it = pots[i];
      if (isManaPot(it) && !manaPotsOn()) {
        player.gold = (player.gold || 0) + sellGold(it);
        dropped += 1;
        continue;
      }
      if (room(player, it) > 0 && add(player, it)) moved += 1;
      else dropped += 1;
    }
    return { moved: moved, dropped: dropped };
  }

  root.ABFlasks = {
    max: max, capForBelt: capForBelt, count: count, room: room, migrate: migrate, add: add, use: use, fill: fill,
    cashMana: cashMana, sellGold: sellGold, manaPotsOn: manaPotsOn,
    isPot: isPot, autoRadius: autoRadius, magnetRadius: magnetRadius, missingAmt: missingAmt,
    shouldAutoPick: shouldAutoPick, takeLoot: takeLoot, vacuumBag: vacuumBag, applyDrink: applyDrink,
    fresh: fresh, paint: paint, LIFE: LIFE, MANA: [MANA0], MANA_SLOT: MANA0,
    healCfg: healCfg, tierForLevel: tierForLevel, tierOf: tierOf, healTotal: healTotal, cardText: cardText,
    shopCfg: shopCfg, shopPrice: shopPrice,
    tick: tick, ready: ready
  };
})(typeof window !== "undefined" ? window : globalThis);

/* ===== v93f (TTPC-181): Diablo 3 style default cooldown potion. Data: data/potion.json. =====
   When data/potion.json is present and enabled, the one HUD potion button (#flask-life) is a cooldown potion:
   tap = heal healPct of max life at once, then cooldownSec cooldown (player.flaskCd.life, saved as before) with a clock sweep.
   No charges: be() in index.html asks dropOff() and makes no potions, so nothing drops and stalls sell none; add() refuses potions.
   Old saved potions are cashed for their sell value (belt, pack, stash, stash tabs, cube, shop, ground, shared stash).
   Unique flasks (later): flaskSlot in data/potion.json; slotEffect() is the one place a flask can replace the default heal. */
(function (root) {
  "use strict";
  var F = root.ABFlasks;
  if (!F) return;
  function P() { return (root.ASHBOUND_DATA && root.ASHBOUND_DATA.potion) || null; }
  function on() { var p = P(); return !!(p && p.enabled !== false); }
  function num(v, d) { v = +v; return isFinite(v) ? v : d; }
  function healPct() { var v = num(P() && P().healPct, 0.4); return v > 1 ? v / 100 : v; }
  function cdSec() { return Math.max(0.5, num(P() && P().cooldownSec, 30)); }
  function flaskMul() { try { return root.ABTtpc && ABTtpc.flaskMul ? (+ABTtpc.flaskMul() || 0) : 1; } catch (e) { return 1; } }
  /* later unique flasks: returns the equipped flask's effect, or null for the default heal */
  function slotEffect(player) {
    var fs = P() && P().flaskSlot;
    if (!fs || !fs.enabled) return null;
    var id = (player && player.flaskSlot) || fs.default || null;
    return id && fs.flasks && fs.flasks[id] ? fs.flasks[id] : null;
  }
  function healAmount(player, sheet) {
    var fx = slotEffect(player);
    var pct = fx && fx.healPct != null ? num(fx.healPct, healPct()) : healPct();
    if (pct > 1) pct /= 100;
    return Math.max(0, Math.round(pct * ((sheet && sheet.life) || 0) * flaskMul()));
  }
  function cdLeft(player) { return player && player.flaskCd && player.flaskCd.life > 0 ? player.flaskCd.life : 0; }
  function fmtAmt(n) { n = Math.round(n); return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function fmtPct(p) { var n = Math.round(p * 1000) / 10; return String(n); }
  function fill(tpl, map) { return String(tpl || "").replace(/\{(\w+)\}/g, function (_, k) { return map[k] != null ? map[k] : ""; }); }
  function txt(k, map) { var t = (P() && P().text) || {}; return fill(t[k] || "", map || {}); }

  var orig = { use: F.use, paint: F.paint, migrate: F.migrate, add: F.add, takeLoot: F.takeLoot, fresh: F.fresh,
    shouldAutoPick: F.shouldAutoPick, vacuumBag: F.vacuumBag, fillBelt: F.fill, room: F.room, cashMana: F.cashMana };

  function cdUse(player, sheet) {
    if (root.ABFlaskSlot && ABFlaskSlot.equipped && ABFlaskSlot.equipped(player)) { var fr = ABFlaskSlot.use(player, sheet); if (fr) return fr; } // v93m: equipped unique flask
    if (!player || !sheet || !(player.hp > 0)) return { ok: false };
    var cd = player.flaskCd || (player.flaskCd = { life: 0, mana: 0 });
    if (cd.life > 0) return { ok: false, reason: "cooldown", left: cd.life, toast: txt("notReady", { s: Math.ceil(cd.life) }) };
    if (P().drinkAtFullLife === false && player.hp >= sheet.life && !(root.ABRework && ABRework.canDrinkAtFullLife(player))) return { ok: false, reason: "full", toast: txt("fullLife") };
    var amt = healAmount(player, sheet);
    var before = player.hp;
    player.hp = Math.min(sheet.life, player.hp + amt);
    if (player.flaskHot) player.flaskHot.life = { left: 0, perSec: 0, overSec: 0 };
    cd.life = cdSec();
    player.potionCdTotal = cd.life;
    return { ok: true, kind: "life", amount: amt, healed: Math.round(player.hp - before), instant: amt, over: 0, overSec: 0, cooldown: true };
  }
  F.use = function (player, sheet, index) {
    if (!on()) return orig.use.apply(this, arguments);
    var mana = (index === 2 || index === 3 || index === "2" || index === "3" || index === "mana");
    if (mana) return { ok: false, reason: "off" };
    return cdUse(player, sheet);
  };

  // ---- old potions -> sell value -------------------------------------------------------------------------------------
  function isPot(it) { return !!(it && it.rarity === "potion"); }
  function cashList(list) {
    if (!Array.isArray(list)) return 0;
    var gold = 0, keep = [], i;
    for (i = 0; i < list.length; i++) { if (isPot(list[i])) gold += F.sellGold(list[i]); else keep.push(list[i]); }
    if (keep.length !== list.length) { list.length = 0; for (i = 0; i < keep.length; i++) list.push(keep[i]); }
    return gold;
  }
  function cashOld(player, world) {
    if (!on() || !player) return { gold: 0 };
    var gold = 0, i;
    if (Array.isArray(player.belt)) for (i = 0; i < player.belt.length; i++) {
      if (isPot(player.belt[i])) { gold += F.sellGold(player.belt[i]); player.belt[i] = null; }
    }
    if (player.inventory) gold += cashList(player.inventory.items);
    if (player.stash) gold += cashList(player.stash.items);
    if (player.stashTabs && Array.isArray(player.stashTabs.tabs)) player.stashTabs.tabs.forEach(function (tab) { if (tab && tab !== player.stash) gold += cashList(tab.items); });
    if (player.cube) gold += cashList(player.cube.items);
    if (Array.isArray(player.shop)) {
      var keep = [];
      for (i = 0; i < player.shop.length; i++) { var row = player.shop[i]; if (row && isPot(row.item)) continue; keep.push(row); }
      player.shop = keep;
    }
    if (world && Array.isArray(world.loots)) {
      var kl = [];
      for (i = 0; i < world.loots.length; i++) { if (world.loots[i] && isPot(world.loots[i].item)) continue; kl.push(world.loots[i]); }
      world.loots = kl;
    }
    if (gold > 0) player.gold = (player.gold || 0) + gold;
    return { gold: gold };
  }
  F.cashOld = cashOld;
  F.migrate = function (player) {
    var r = orig.migrate.apply(this, arguments);
    if (on()) cashOld(player, null);
    return r;
  };
  F.cashMana = function (player, world) {
    var r = orig.cashMana.apply(this, arguments);
    if (on()) cashOld(player, world);
    return r;
  };
  F.vacuumBag = function (player) {
    if (!on()) return orig.vacuumBag.apply(this, arguments);
    var c = cashOld(player, null);
    return { moved: 0, dropped: 0, sold: c.gold };
  };
  /* shared stash (account-wide, its own store): potions there become gold for the hero that loads next */
  function cashShared(sh) {
    try {
      var cfg = P() && P().oldPotions;
      if (!on() || !sh || !Array.isArray(sh.items) || (cfg && cfg.sharedStash === false)) return sh;
      var gold = 0, keep = [];
      sh.items.forEach(function (it) { if (isPot(it)) gold += F.sellGold(it); else keep.push(it); });
      if (keep.length !== sh.items.length) {
        sh.items = keep;
        var pl = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.player;
        if (gold > 0 && pl) pl.gold = (pl.gold || 0) + gold;
        else if (gold > 0) sh.potionGoldOwed = (sh.potionGoldOwed || 0) + gold;
      }
      if (sh.potionGoldOwed > 0) {
        var p2 = root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.player;
        if (p2) { p2.gold = (p2.gold || 0) + sh.potionGoldOwed; delete sh.potionGoldOwed; }
      }
    } catch (e) { /* never break loading */ }
    return sh;
  }
  F.cashShared = cashShared;
  if (root.ABLeData && root.ABLeData.migrateShared && !root.ABLeData.__potion93f) {
    var om = root.ABLeData.migrateShared;
    root.ABLeData.migrateShared = function (sh) { var r = om.apply(this, arguments); return cashShared(r || sh); };
    root.ABLeData.__potion93f = true;
  }

  F.add = function (player, potion) { if (on() && isPot(potion)) return false; return orig.add.apply(this, arguments); };
  F.room = function (player, potion) { if (on() && isPot(potion)) return 0; return orig.room.apply(this, arguments); };
  F.shouldAutoPick = function (player, sheet, it) { if (on() && isPot(it)) return false; return orig.shouldAutoPick.apply(this, arguments); };
  F.takeLoot = function (player, sheet, it) { if (on() && isPot(it)) return { ok: false, how: "gone" }; return orig.takeLoot.apply(this, arguments); };
  F.fill = function (player, take) { if (on()) { cashOld(player, null); return { toast: "", filled: 0 }; } return orig.fillBelt.apply(this, arguments); };
  F.fresh = function (make) { if (on()) return [null, null, null, null]; return orig.fresh.apply(this, arguments); };
  F.dropOff = function () { return on(); };
  F.cooldownOn = on;

  // ---- HUD paint: clock sweep + seconds, no charge count ---------------------------------------------------------------
  var styled = false;
  function style() {
    if (styled || typeof document === "undefined") return;
    styled = true;
    var sw = (P() && P().sweep) || {};
    var css = "body.potion-cd #flask-life{overflow:visible}" +
      "body.potion-cd #flask-life .flask-count{display:none !important}" +
      "body.potion-cd #flask-life .pot-sweep{position:absolute;inset:0;border-radius:50%;pointer-events:none;z-index:3;overflow:hidden;" +
      "-webkit-mask:radial-gradient(circle,#000 98%,transparent 100%);mask:radial-gradient(circle,#000 98%,transparent 100%)}" +
      "body.potion-cd #flask-life .pot-sweep i{position:absolute;inset:0;display:block;background:conic-gradient(from 0deg," + (sw.shade || "rgba(6,4,3,.66)") + " 0 var(--pot-left,0deg),transparent var(--pot-left,0deg) 360deg)}" +
      "body.potion-cd #flask-life .pot-sweep b{position:absolute;left:50%;top:50%;width:2px;height:50%;margin-left:-1px;transform-origin:50% 0;background:" + (sw.edge || "rgba(255,214,150,.85)") + ";transform:rotate(var(--pot-edge,0deg));opacity:.9}" +
      "body.potion-cd #flask-life .pot-secs{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;z-index:4;pointer-events:none;" +
      "font:700 15px/1 var(--ua-title),Georgia,serif;color:#fff3dc;text-shadow:0 1px 2px #000,0 0 4px #000,0 0 2px #000}" +
      "body.potion-cd #flask-life.is-ready .item-ico{filter:drop-shadow(0 0 5px rgba(255,110,70,.55)) drop-shadow(0 1px 1px #000)}" +
      "#pot-tip{position:fixed;z-index:60;pointer-events:none;max-width:260px;padding:6px 10px 7px;border-radius:6px;white-space:nowrap;" +
      "background:linear-gradient(#2a1a10,#140b07);border:1px solid #9a7040;box-shadow:0 3px 10px rgba(0,0,0,.7),inset 0 1px 0 rgba(255,220,160,.18);" +
      "font:500 12px/1.35 Georgia,serif;color:#f1e2c6;text-align:center}" +
      "#pot-tip .pt-name{font:700 13px/1.3 var(--ua-title),Georgia,serif;color:#ffd9a0;margin-bottom:1px}" +
      "#pot-tip .pt-state{color:#c9b48c;font-size:11px}";
    var st = document.createElement("style"); st.id = "ab-potion-css"; st.textContent = css;
    document.head.appendChild(st);
  }
  function paintCd(btn, player) {
    style();
    var left = cdLeft(player), total = (player && player.potionCdTotal) || cdSec();
    if (!(total > 0)) total = cdSec();
    var frac = left > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
    var cnt = btn.querySelector(".flask-count"); if (cnt) cnt.textContent = "";
    var sweep = btn.querySelector(".pot-sweep");
    if (!sweep) {
      sweep = document.createElement("span"); sweep.className = "pot-sweep"; sweep.innerHTML = "<i></i><b></b>";
      btn.appendChild(sweep);
      var secs = document.createElement("span"); secs.className = "pot-secs"; btn.appendChild(secs);
    }
    var secEl = btn.querySelector(".pot-secs");
    sweep.style.display = left > 0 ? "" : "none";
    sweep.style.setProperty("--pot-left", (frac * 360).toFixed(1) + "deg");
    sweep.style.setProperty("--pot-edge", (frac * 360).toFixed(1) + "deg");
    var showSecs = !P().sweep || P().sweep.seconds !== false;
    secEl.textContent = left > 0 && showSecs ? String(Math.ceil(left)) : "";
    btn.classList.toggle("is-cd", left > 0);
    btn.classList.toggle("is-ready", !(left > 0));
    btn.classList.remove("is-empty");
    btn.setAttribute("data-cd", left > 0 ? left.toFixed(2) : "0");
    btn.setAttribute("data-charges", "");
    btn.setAttribute("data-potion", "cooldown");
    btn.title = tipText(player, root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.sheet);
  }
  F.paint = function (rootEl, player, hooks) {
    orig.paint.apply(this, arguments);
    if (!on() || !rootEl || !player) return;
    if (document.body) document.body.classList.add("potion-cd");
    var btn = rootEl.querySelector("#flask-life") || rootEl.querySelector("#belt-right .flask.life");
    if (btn) paintCd(btn, player);
    if (btn && root.ABFlaskSlot && ABFlaskSlot.equipped) { // v93m: HUD button shows the equipped flask's icon
      var fd = ABFlaskSlot.equipped(player), fh = fd ? ABFlaskSlot.iconFor(fd) : "";
      if (fd && fh) { var ic = btn.querySelector(".item-ico"); if (!ic || ic.getAttribute("data-flask") !== fd.id) { var tmp = document.createElement("span"); tmp.innerHTML = fh; var ni = tmp.firstChild; ni.setAttribute("data-flask", fd.id); if (ic) ic.replaceWith(ni); else btn.insertBefore(ni, btn.firstChild); } btn.setAttribute("data-flask", fd.id); }
      else btn.removeAttribute("data-flask");
    }
  };

  function tipText(player, sheet) {
    var t = (P() && P().tip) || {};
    var amt = healAmount(player, sheet), mul = flaskMul();
    var fx = slotEffect(player);
    var pct = fx && fx.healPct != null ? num(fx.healPct, healPct()) : healPct();
    if (pct > 1) pct /= 100;
    var map = { pct: fmtPct(pct * mul), amount: fmtAmt(amt), cd: String(cdSec()), mul: fmtPct(mul) };
    return fill(mul !== 1 && t.lineMul ? t.lineMul : (t.line || "Heals {pct}% of max life ({amount}). {cd} s cooldown."), map);
  }
  F.tipText = tipText;
  F.healAmount = healAmount;
  F.cdLeft = cdLeft;
  F.cdSec = cdSec;

  // ---- tooltip on press-and-hold (a tap still drinks on finger-down, as before) ---------------------------------------
  var tipEl = null, holdT = 0, hideT = 0, downAt = null;
  function hideTip() { if (tipEl) tipEl.style.display = "none"; clearTimeout(hideT); }
  function showTip(btn) {
    var S = root.ASHBOUND && root.ASHBOUND.state; if (!S || !S.player) return;
    style();
    if (!tipEl) { tipEl = document.createElement("div"); tipEl.id = "pot-tip"; document.body.appendChild(tipEl); }
    var t = (P() && P().tip) || {};
    var left = cdLeft(S.player);
    var state = left > 0 ? fill(t.cdLine || "Ready in {s} s.", { s: Math.ceil(left) }) : (t.readyLine || "Ready.");
    tipEl.innerHTML = '<div class="pt-name">' + (t.name || "Healing Potion") + '</div><div class="pt-line"></div><div class="pt-state"></div>';
    var fl = root.ABFlaskSlot && ABFlaskSlot.equipped && ABFlaskSlot.equipped(S.player) ? ABFlaskSlot.tipLines(S.player, S.sheet) : null; // v93m
    if (fl) { tipEl.querySelector(".pt-name").textContent = ABFlaskSlot.equipped(S.player).name; tipEl.querySelector(".pt-line").innerHTML = fl.map(function (x) { var d = document.createElement("div"); d.textContent = x; return d.outerHTML; }).join(""); }
    else tipEl.querySelector(".pt-line").textContent = tipText(S.player, S.sheet);
    tipEl.querySelector(".pt-state").textContent = state;
    tipEl.style.display = "block"; tipEl.style.visibility = "hidden";
    var r = btn.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    var x = Math.min(window.innerWidth - w - 6, Math.max(6, r.right - w));
    var y = r.top - h - 8; if (y < 4) y = r.bottom + 8;
    tipEl.style.left = Math.round(x) + "px"; tipEl.style.top = Math.round(y) + "px";
    tipEl.style.visibility = "";
    clearTimeout(hideT); hideT = setTimeout(hideTip, num(t.showMs, 3600));
  }
  F.showTip = showTip; F.hideTip = hideTip;
  if (typeof document !== "undefined") {
    document.addEventListener("pointerdown", function (e) {
      if (!on()) return;
      var btn = e.target && e.target.closest && e.target.closest("#flask-life");
      hideTip();
      if (!btn) return;
      downAt = [e.clientX, e.clientY];
      clearTimeout(holdT);
      holdT = setTimeout(function () { showTip(btn); }, num(P().tip && P().tip.holdMs, 420));
    }, true);
    document.addEventListener("pointermove", function (e) {
      if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 12) { clearTimeout(holdT); downAt = null; }
    }, true);
    var end = function () { clearTimeout(holdT); downAt = null; };
    document.addEventListener("pointerup", end, true);
    document.addEventListener("pointercancel", end, true);
  }
})(typeof window !== "undefined" ? window : globalThis);
