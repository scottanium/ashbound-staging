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
