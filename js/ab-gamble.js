// v94a (TTPC-230): Slot-targeted gambling at the town vendor.
// Single source of truth: odds() computes exact live drop chances for the chosen slot,
// displays them in the vendor UI, and drives the exact cumulative roll in roll().
(function (root) {
  var DEFAULT_CFG = {
  "version": 1,
  "about": "v94a (TTPC-230): Slot-targeted gambling at the town vendor. Pick a specific slot or weapon/off-hand kind. Gold cost scales by slot and hero level (+ Paragon surcharge) as a real endgame gold sink while monster/Rift drops stay better per hour. Live drop odds shown in the UI are computed from this table and drive the exact roll (zero hidden odds). Mythical normal drops are always 0%; Ashen uniques unlock ONLY at Level 50 + Paragon 100+.",
  "ashenGate": {
    "minLevel": 50,
    "minParagon": 100,
    "chance": 0.004,
    "lockNote": "Requires Lv 50 + Paragon 100"
  },
  "price": {
    "baseFlat": 120,
    "perLevel": 55,
    "curveFromLevel": 10,
    "curveExp": 2.15,
    "curveMul": 4.5,
    "paragonStep": 25,
    "paragonStepMul": 0.125,
    "paragonMaxExtraMul": 1.5
  },
  "odds": {
    "unique": 0.025,
    "set": 0.015,
    "fabled": {
      "normal": 0,
      "kindled": 0.015,
      "kindledMinLevel": 36,
      "whiteash": 0.035
    },
    "legendary": {
      "normal": 0.02,
      "normalMinLevel": 36,
      "kindled": 0.06,
      "whiteash": 0.12
    },
    "epic": {
      "normalHigh": 0.08,
      "normalHighMinLevel": 18,
      "normalLow": 0.04,
      "normalLowMinLevel": 12,
      "kindled": 0.16,
      "whiteash": 0.18
    },
    "elite": {
      "high": 0.14,
      "highMinLevel": 8,
      "low": 0.08
    },
    "rare": 0.26,
    "commonNonJewelry": 0.08
  },
  "categories": [
    {
      "id": "weapons",
      "label": "Weapons"
    },
    {
      "id": "offhand",
      "label": "Off-hand"
    },
    {
      "id": "armor",
      "label": "Armor"
    },
    {
      "id": "jewelry",
      "label": "Jewelry"
    }
  ],
  "slots": [
    {
      "id": "wand",
      "label": "Wand",
      "cat": "weapons",
      "slot": "weapon",
      "kinds": [
        "wand"
      ],
      "hands": 1,
      "priceMul": 1.55
    },
    {
      "id": "staff",
      "label": "Staff",
      "cat": "weapons",
      "slot": "weapon",
      "kinds": [
        "staff"
      ],
      "hands": 2,
      "priceMul": 1.75
    },
    {
      "id": "bow",
      "label": "Bow",
      "cat": "weapons",
      "slot": "weapon",
      "kinds": [
        "bow"
      ],
      "hands": 2,
      "priceMul": 1.75
    },
    {
      "id": "melee1h",
      "label": "1H Melee",
      "cat": "weapons",
      "slot": "weapon",
      "kinds": [
        "sword",
        "dagger"
      ],
      "hands": 1,
      "priceMul": 1.55
    },
    {
      "id": "melee2h",
      "label": "2H Melee",
      "cat": "weapons",
      "slot": "weapon",
      "kinds": [
        "mace"
      ],
      "hands": 2,
      "priceMul": 1.75
    },
    {
      "id": "focus",
      "label": "Focus / Orb",
      "cat": "offhand",
      "slot": "offhand",
      "kinds": [
        "focus"
      ],
      "priceMul": 1.35
    },
    {
      "id": "shield",
      "label": "Shield",
      "cat": "offhand",
      "slot": "offhand",
      "kinds": [
        "shield"
      ],
      "priceMul": 1.35
    },
    {
      "id": "helm",
      "label": "Helm",
      "cat": "armor",
      "slot": "helm",
      "kinds": [
        "helm"
      ],
      "priceMul": 1.05
    },
    {
      "id": "armor",
      "label": "Armor",
      "cat": "armor",
      "slot": "armor",
      "kinds": [
        "armor"
      ],
      "priceMul": 1.15
    },
    {
      "id": "gloves",
      "label": "Gloves",
      "cat": "armor",
      "slot": "gloves",
      "kinds": [
        "gloves"
      ],
      "priceMul": 1
    },
    {
      "id": "boots",
      "label": "Boots",
      "cat": "armor",
      "slot": "boots",
      "kinds": [
        "boots"
      ],
      "priceMul": 1
    },
    {
      "id": "belt",
      "label": "Belt",
      "cat": "armor",
      "slot": "belt",
      "kinds": [
        "belt"
      ],
      "priceMul": 1
    },
    {
      "id": "ring",
      "label": "Ring",
      "cat": "jewelry",
      "slot": "ring",
      "kinds": [
        "ring"
      ],
      "priceMul": 1.65
    },
    {
      "id": "amulet",
      "label": "Amulet",
      "cat": "jewelry",
      "slot": "amulet",
      "kinds": [
        "amulet"
      ],
      "priceMul": 1.85
    }
  ]
};

  function cfg() {
    var d = root.ASHBOUND_DATA && root.ASHBOUND_DATA.gamble;
    return (d && Array.isArray(d.slots) && d.slots.length) ? d : DEFAULT_CFG;
  }

  function slotDisabled(s) {
    var LP = root.ABLootPick;
    return !!(s && LP && LP.kindDisabled && Array.isArray(s.kinds) && s.kinds.length && s.kinds.every(function (k) { return LP.kindDisabled(k); }));
  }
  function slots() {
    var list = cfg().slots || [];
    return root.ABLootPick && root.ABLootPick.kindDisabled ? list.filter(function (s) { return !slotDisabled(s); }) : list;
  }
  function avail(list) { return root.ABLootPick && root.ABLootPick.available ? root.ABLootPick.available(list) : list; }

  function slotById(id) {
    var list = slots();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return list[0] || null;
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function fmtGold(n) {
    return Math.max(0, Math.round(Number(n) || 0)).toLocaleString("en-US");
  }

  function fmtPct(p) {
    var v = (Number(p) || 0) * 100;
    if (v <= 0) return "0%";
    if (v < 1) return v.toFixed(2).replace(/0$/, "") + "%";
    if (Math.abs(v - Math.round(v)) < 0.05) return Math.round(v) + "%";
    return v.toFixed(1) + "%";
  }

  function isAshenDef(u) {
    if (!u) return false;
    if (root.ABAshen && root.ABAshen.isAshen) return root.ABAshen.isAshen(u);
    if (u.ashen) return true;
    var id = u.id || u.uniqueId || "";
    return typeof id === "string" && id.indexOf("ashen_") === 0;
  }

  function baseMatchesSlot(base, def) {
    if (!base || !def) return false;
    if (base.slot !== def.slot) return false;
    if (Array.isArray(def.kinds) && def.kinds.length && def.kinds.indexOf(base.kind) < 0) return false;
    if (def.hands && (base.hands || 1) !== def.hands) return false;
    return true;
  }

  function getDeps(deps) {
    if (deps) return deps;
    if (typeof root.ABGambleDeps === "function") return root.ABGambleDeps();
    return null;
  }

  function ashenGate(player) {
    var g = cfg().ashenGate || {};
    var minL = g.minLevel != null ? g.minLevel : 50;
    var minP = g.minParagon != null ? g.minParagon : 100;
    var L = (player && player.level) || 1;
    var P = (player && player.paragonLevel) || 0;
    var unlocked = L >= minL && P >= minP;
    return {
      unlocked: unlocked,
      minLevel: minL,
      minParagon: minP,
      level: L,
      paragon: P,
      chance: g.chance != null ? g.chance : 0.004,
      lockNote: g.lockNote || ("Requires Lv " + minL + " + Paragon " + minP)
    };
  }

  function price(slotId, player) {
    var def = slotById(slotId);
    var p = cfg().price || {};
    var L = Math.max(1, (player && player.level) || 1);
    var P = Math.max(0, (player && player.paragonLevel) || 0);
    var flat = p.baseFlat != null ? p.baseFlat : 120;
    var perL = p.perLevel != null ? p.perLevel : 55;
    var cFrom = p.curveFromLevel != null ? p.curveFromLevel : 10;
    var cExp = p.curveExp != null ? p.curveExp : 2.15;
    var cMul = p.curveMul != null ? p.curveMul : 4.5;
    var base = flat + L * perL + Math.pow(Math.max(0, L - cFrom), cExp) * cMul;
    var pStep = p.paragonStep || 25;
    var pStepMul = p.paragonStepMul != null ? p.paragonStepMul : 0.125;
    var pMax = p.paragonMaxExtraMul != null ? p.paragonMaxExtraMul : 1.5;
    var paraMul = 1 + Math.min(pMax, Math.floor(P / pStep) * pStepMul);
    var slotMul = (def && def.priceMul) || 1;
    var raw = base * paraMul * slotMul;
    var step = raw >= 1000 ? 10 : 5;
    return Math.max(10, Math.round(raw / step) * step);
  }

  function pools(slotId, player, deps) {
    var def = slotById(slotId);
    var d = getDeps(deps);
    var L = Math.max(1, (player && player.level) || 1);
    var ilvl = Math.max(3, Math.min(50, L + 2));
    var allBases = d && d.bases ? d.bases() : ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.items && root.ASHBOUND_DATA.items.itemBases) || []);
    var allUniques = d && d.uniques ? d.uniques() : ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.uniques) || []);
    var allSets = d && d.sets ? d.sets() : ((root.ASHBOUND_DATA && root.ASHBOUND_DATA.items && root.ASHBOUND_DATA.items.setItems) || []);
    var baseMap = {};
    var slotBases = [];
    for (var i = 0; i < allBases.length; i++) {
      var b = allBases[i];
      if (!b) continue;
      baseMap[b.id] = b;
      if (baseMatchesSlot(b, def) && !(root.ABLootPick && root.ABLootPick.gearDisabled && root.ABLootPick.gearDisabled(b))) slotBases.push(b);
    }
    var eligibleBases = slotBases.filter(function (b) { return (b.ilvl || 1) <= ilvl; });
    if (!eligibleBases.length && slotBases.length) {
      slotBases.sort(function (a, b) { return (a.ilvl || 1) - (b.ilvl || 1); });
      eligibleBases = [slotBases[0]];
    }
    var jewelry = eligibleBases.length > 0 && !!eligibleBases[0].jewelry;
    var uniques = [];
    var ashen = [];
    for (var j = 0; j < allUniques.length; j++) {
      var u = allUniques[j];
      if (!u || !u.baseId) continue;
      var ub = baseMap[u.baseId];
      if (!baseMatchesSlot(ub, def) || (root.ABLootPick && root.ABLootPick.gearDisabled && root.ABLootPick.gearDisabled(u))) continue;
      if (isAshenDef(u)) {
        ashen.push(u);
      } else {
        if (u.riftOnly || u.bossOnly) continue;
        if ((u.qlvl || 0) <= ilvl) uniques.push(u);
      }
    }
    var sets = [];
    var diff = (player && player.progress && player.progress.difficulty) || "normal";
    for (var k = 0; k < allSets.length; k++) {
      var s = allSets[k];
      if (!s || s.legacy || !s.baseId) continue;
      var sb = baseMap[s.baseId];
      if (!baseMatchesSlot(sb, def) || (root.ABLootPick && root.ABLootPick.gearDisabled && root.ABLootPick.gearDisabled(s))) continue;
      if ((s.qlvl || 0) > ilvl) continue;
      // Never leak Fabled-floor sets in Normal difficulty
      if (diff === "normal" && (s.baseRarity === "fabled" || s.tier === "fabled")) continue;
      sets.push(s);
    }
    return {
      def: def,
      ilvl: ilvl,
      jewelry: jewelry,
      bases: eligibleBases,
      uniques: uniques,
      ashen: ashen,
      sets: sets
    };
  }

  function odds(slotId, player, deps) {
    var def = slotById(slotId);
    var p = pools(def ? def.id : slotId, player, deps);
    var o = cfg().odds || {};
    var ag = ashenGate(player);
    var L = Math.max(1, (player && player.level) || 1);
    var diff = (player && player.progress && player.progress.difficulty) || "normal";

    var pAshen = (ag.unlocked && p.ashen.length > 0) ? ag.chance : 0;
    var pUnique = p.uniques.length > 0 ? (o.unique != null ? o.unique : 0.025) : 0;
    var pSet = p.sets.length > 0 ? (o.set != null ? o.set : 0.015) : 0;

    var fb = o.fabled || {};
    var pFabled = 0;
    if (diff === "whiteash") pFabled = fb.whiteash != null ? fb.whiteash : 0.035;
    else if (diff === "kindled" && L >= (fb.kindledMinLevel || 36)) pFabled = fb.kindled != null ? fb.kindled : 0.015;

    var lg = o.legendary || {};
    var pLegendary = 0;
    if (diff === "whiteash") pLegendary = lg.whiteash != null ? lg.whiteash : 0.12;
    else if (diff === "kindled") pLegendary = lg.kindled != null ? lg.kindled : 0.06;
    else if (L >= (lg.normalMinLevel || 36)) pLegendary = lg.normal != null ? lg.normal : 0.02;

    var ep = o.epic || {};
    var pEpic = 0;
    if (diff === "whiteash") pEpic = ep.whiteash != null ? ep.whiteash : 0.18;
    else if (diff === "kindled") pEpic = ep.kindled != null ? ep.kindled : 0.16;
    else if (L >= (ep.normalHighMinLevel || 18)) pEpic = ep.normalHigh != null ? ep.normalHigh : 0.08;
    else if (L >= (ep.normalLowMinLevel || 12)) pEpic = ep.normalLow != null ? ep.normalLow : 0.04;

    var el = o.elite || {};
    var pElite = L >= (el.highMinLevel || 8) ? (el.high != null ? el.high : 0.14) : (el.low != null ? el.low : 0.08);
    var pRare = o.rare != null ? o.rare : 0.26;
    var pCommon = p.jewelry ? 0 : (o.commonNonJewelry != null ? o.commonNonJewelry : 0.08);

    var used = pAshen + pUnique + pSet + pFabled + pLegendary + pEpic + pElite + pRare + pCommon;
    var pMagic = Math.max(0, 1 - used);
    // Guard against floating point drift
    pMagic = Math.round(pMagic * 1000000) / 1000000;

    var rows = [
      { id: "common", label: "Normal", chance: pCommon, pct: fmtPct(pCommon), css: "r-common", locked: false, note: p.jewelry ? "Jewelry min Magic" : "" },
      { id: "magic", label: "Magic", chance: pMagic, pct: fmtPct(pMagic), css: "r-magic", locked: false, note: "" },
      { id: "rare", label: "Rare", chance: pRare, pct: fmtPct(pRare), css: "r-rare", locked: false, note: "" },
      { id: "elite", label: "Elite", chance: pElite, pct: fmtPct(pElite), css: "r-elite", locked: false, note: "" },
      { id: "epic", label: "Epic", chance: pEpic, pct: fmtPct(pEpic), css: "r-epic", locked: pEpic <= 0, note: pEpic <= 0 ? "Lv 12+" : "" },
      { id: "legendary", label: "Legendary", chance: pLegendary, pct: fmtPct(pLegendary), css: "r-legendary", locked: pLegendary <= 0, note: pLegendary <= 0 ? "Lv 36+ or Kindled" : "" },
      { id: "fabled", label: "Fabled", chance: pFabled, pct: fmtPct(pFabled), css: "r-fabled", locked: pFabled <= 0, note: pFabled <= 0 ? (diff === "normal" ? "Kindled Lv 36+ / White Ash" : "Lv 36+") : "" },
      { id: "set", label: "Set", chance: pSet, pct: fmtPct(pSet), css: "r-set", locked: pSet <= 0, note: pSet <= 0 ? (p.def && (p.def.slot === "weapon" || p.def.slot === "offhand") ? "No weapon/off-hand sets" : "None at this level") : "" },
      { id: "unique", label: "Unique", chance: pUnique, pct: fmtPct(pUnique), css: "r-unique", locked: pUnique <= 0, note: pUnique <= 0 ? "None at this level" : "" },
      {
        id: "ashen",
        label: "Ashen Unique",
        chance: pAshen,
        pct: fmtPct(pAshen),
        css: "r-mythical",
        locked: !ag.unlocked || p.ashen.length === 0,
        note: !ag.unlocked ? ag.lockNote : (p.ashen.length === 0 ? "None in slot pool" : "Unlocked")
      }
    ];

    var total = 0;
    for (var i = 0; i < rows.length; i++) total += rows[i].chance;
    return {
      slot: def,
      ilvl: p.ilvl,
      difficulty: diff,
      ashenUnlocked: ag.unlocked,
      ashenGate: ag,
      ashenPoolCount: p.ashen.length,
      uniquePoolCount: p.uniques.length,
      setPoolCount: p.sets.length,
      rows: rows,
      total: total
    };
  }

  function pickBase(bases, ilvl, rng) {
    if (!bases.length) return null;
    if (bases.length === 1) return bases[0];
    // Weight toward higher-ilvl bases near roll ilvl so endgame gambles roll endgame bases
    var weights = [], sum = 0;
    for (var i = 0; i < bases.length; i++) {
      var b = bases[i];
      var dist = Math.max(0, ilvl - (b.ilvl || 1));
      var w = 1 / (1 + dist * 0.12);
      weights.push(w);
      sum += w;
    }
    var r = rng() * sum;
    for (var j = 0; j < bases.length; j++) {
      r -= weights[j];
      if (r <= 0) return bases[j];
    }
    return bases[bases.length - 1];
  }

  function pickOne(arr, rng) {
    return arr[Math.floor(rng() * arr.length) % arr.length];
  }

  function roll(slotId, player, rng, deps) {
    rng = rng || Math.random;
    var d = getDeps(deps);
    if (!d) throw new Error("ABGambleDeps not attached");
    if ((cfg().slots || []).some(function (s) { return s.id === slotId && slotDisabled(s); })) slotId = selectedSlotId({ ui: {} });
    var def = slotById(slotId);
    var p = pools(def.id, player, d);
    var tbl = odds(def.id, player, d);

    // Roll grade directly from the exact shown odds table
    var rollVal = rng() * tbl.total;
    var acc = 0, grade = "magic";
    for (var i = 0; i < tbl.rows.length; i++) {
      var row = tbl.rows[i];
      if (!(row.chance > 0)) continue;
      acc += row.chance;
      if (rollVal < acc) { grade = row.id; break; }
    }

    // Build exact item for the targeted slot
    if (grade === "ashen" && tbl.ashenUnlocked && p.ashen.length > 0) {
      var au = pickOne(p.ashen, rng);
      var ad = d.makeBase(au.baseId, rng);
      ad.ilvl = Math.max(ad.ilvl, p.ilvl);
      d.applyUnique(ad, au);
      ad.ashen = true;
      ad.tier = au.tier || "mythical";
      if (d.uDrop) d.uDrop(ad, rng);
      return d.finish(ad, { gamble: true, gambleGrade: "ashen" });
    }

    if (grade === "unique" && p.uniques.length > 0) {
      var u = pickOne(p.uniques, rng);
      var ud = d.makeBase(u.baseId, rng);
      ud.ilvl = Math.max(ud.ilvl, p.ilvl);
      d.applyUnique(ud, u);
      // Never leak Mythical on non-Ashen gambled uniques
      if (ud.tier === "mythical" && !ud.ashen) ud.tier = "fabled";
      if (d.uDrop) d.uDrop(ud, rng);
      return d.finish(ud, { gamble: true, gambleGrade: "unique" });
    }

    if (grade === "set" && p.sets.length > 0) {
      var sp = pickOne(p.sets, rng);
      var sd = d.makeBase(sp.baseId, rng);
      sd.ilvl = Math.max(sd.ilvl, p.ilvl);
      if (d.applySet(sd, sp, { mlvl: p.ilvl, rng: rng, opts: { gamble: true } })) {
        if (sd.tier === "mythical") sd.tier = "fabled";
        if (tbl.difficulty === "normal" && sd.tier === "fabled") sd.tier = "epic";
        return d.finish(sd, { gamble: true, gambleGrade: "set" });
      }
      grade = "rare";
    }

    var base = pickBase(p.bases, p.ilvl, rng);
    if (!base) throw new Error("No base for gamble slot " + def.id);
    var it = d.makeBase(base.id, rng);
    it.ilvl = Math.max(it.ilvl, p.ilvl);

    if (grade === "elite" || grade === "epic" || grade === "legendary" || grade === "fabled") {
      d.addRare(it, rng);
      it.rarity = grade;
      it.tier = grade;
      if (root.ABPower && root.ABPower.fillAffixes) root.ABPower.fillAffixes(it, rng);
      d.addSockets(it, rng);
      if (root.ABCraft && root.ABCraft.stampTier) root.ABCraft.stampTier(it);
      return d.finish(it, { gamble: true, gambleGrade: grade });
    }

    if (grade === "rare") d.addRare(it, rng);
    else if (grade === "magic") d.addMagic(it, rng);
    d.addSockets(it, rng);
    if (root.ABCraft && root.ABCraft.stampTier) root.ABCraft.stampTier(it);
    return d.finish(it, { gamble: true, gambleGrade: grade });
  }

  function selectedSlotId(state) {
    var id = state && state.ui && state.ui.gambleSlot;
    var def = slotById(id);
    return def ? def.id : "wand";
  }

  function gamble(slotId, state, deps) {
    var st = state || (root.ASHBOUND && root.ASHBOUND.state);
    if (!st || !st.player) return { toast: "No hero loaded.", kind: "bad" };
    if (!st.world || st.world.kind !== "town") {
      return { toast: "Gambling is only at a town stall.", kind: "bad" };
    }
    if (slotId && (cfg().slots || []).some(function (s) { return s.id === slotId && slotDisabled(s); })) {
      st.ui.gambleSlot = selectedSlotId({ ui: {} });
      return { toast: "Pick a slot to gamble.", kind: "bad" };
    }
    var def = slotById(slotId || selectedSlotId(st));
    if (!def) return { toast: "Pick a slot to gamble.", kind: "bad" };
    st.ui.gambleSlot = def.id;
    var cost = price(def.id, st.player);
    if ((st.player.gold || 0) < cost) {
      return { toast: "Need " + fmtGold(cost) + " gold to gamble " + def.label + ".", kind: "bad" };
    }
    var d = getDeps(deps);
    var item = roll(def.id, st.player, Math.random, d);
    if (!d.addToInv(st.player.inventory, item)) {
      return { toast: "No room in the pack for " + def.label + ".", kind: "bad" };
    }
    st.player.gold -= cost;
    // Close any open item card cleanly (Scott's item-box rule)
    st.ui.selected = null;
    st.ui.lastGamble = {
      slotId: def.id,
      slotLabel: def.label,
      uid: item.uid,
      name: d.itemName ? d.itemName(item) : item.name,
      rarity: item.rarity,
      tier: item.tier || item.rarity,
      ashen: !!item.ashen,
      cost: cost
    };
    if (st.sfx) st.sfx.push("gamble");
    return { toast: "Gambled " + def.label + ": " + (d.itemName ? d.itemName(item) : item.name) + "." };
  }

  function injectCss() {
    if (!root.document || root.document.getElementById("ab-gamble-style")) return;
    var st = root.document.createElement("style");
    st.id = "ab-gamble-style";
    st.textContent = [
      ".ab-g-wrap{display:flex;flex-direction:column;gap:8px;max-width:100%;box-sizing:border-box;overflow-x:hidden}",
      ".ab-g-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;padding:7px 9px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09)}",
      ".ab-g-gold{font-size:12px;color:#f0d56a;font-weight:700}",
      ".ab-g-buy{min-height:36px;padding:6px 12px;font-weight:700}",
      ".ab-g-last{font-size:12px;padding:5px 8px;border-radius:6px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08);word-break:break-word}",
      ".ab-g-cat{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:rgba(230,222,206,.65);margin:4px 0 3px}",
      ".ab-g-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(94px,1fr));gap:5px;max-width:100%}",
      ".ab-g-slot{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:2px;padding:6px 7px;border-radius:7px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.035);color:#e6dece;cursor:pointer;text-align:left;min-width:0;max-width:100%;box-sizing:border-box}",
      ".ab-g-slot.is-sel{border-color:#f0d56a;background:rgba(240,213,106,.14);box-shadow:0 0 0 1px rgba(240,213,106,.35) inset}",
      ".ab-g-sname{font-size:12px;font-weight:700;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}",
      ".ab-g-sprice{font-size:11px;color:#f0d56a;opacity:.92}",
      ".ab-g-odds{padding:8px 9px;border-radius:8px;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.1);box-sizing:border-box;max-width:100%}",
      ".ab-g-odds-h{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px;margin-bottom:5px;font-size:12px;font-weight:700}",
      ".ab-g-odds-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px 10px}",
      ".ab-g-orow{display:flex;justify-content:space-between;align-items:baseline;gap:4px;font-size:11.5px;min-width:0}",
      ".ab-g-orow.is-locked{opacity:.55}",
      ".ab-g-oname{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".ab-g-opct{font-variant-numeric:tabular-nums;font-weight:700;white-space:nowrap}",
      ".ab-g-note{margin-top:5px;font-size:11px;color:rgba(230,222,206,.72);line-height:1.3}",
      ".ab-g-ashen-lock{color:#ff8ea8;font-weight:600}",
      ".ab-g-ashen-open{color:#fff1c0;font-weight:700}"
    ].join("");
    root.document.head.appendChild(st);
  }

  function render(state) {
    injectCss();
    var p = state && state.player;
    if (!p) return "";
    var selId = selectedSlotId(state);
    var def = slotById(selId);
    var cost = price(def.id, p);
    var canAfford = (p.gold || 0) >= cost;
    var tbl = odds(def.id, p);
    var cats = cfg().categories || [];
    var allSlots = slots();

    var catHtml = "";
    for (var c = 0; c < cats.length; c++) {
      var cat = cats[c];
      var items = allSlots.filter(function (s) { return s.cat === cat.id; });
      if (!items.length) continue;
      catHtml += '<div class="ab-g-cat">' + esc(cat.label) + '</div><div class="ab-g-grid">';
      for (var i = 0; i < items.length; i++) {
        var s = items[i];
        var sc = price(s.id, p);
        catHtml += '<button class="ab-g-slot' + (s.id === def.id ? " is-sel" : "") + '" data-act="gamble-slot" data-slot="' + esc(s.id) + '">'
          + '<span class="ab-g-sname">' + esc(s.label) + '</span>'
          + '<span class="ab-g-sprice">' + esc(fmtGold(sc)) + 'g</span>'
          + '</button>';
      }
      catHtml += '</div>';
    }

    var oddsRowsHtml = "";
    for (var r = 0; r < tbl.rows.length; r++) {
      var row = tbl.rows[r];
      if (row.id === "common" && row.chance <= 0) continue;
      var suffix = row.id === "ashen" && row.locked ? " (Locked)" : "";
      oddsRowsHtml += '<div class="ab-g-orow' + (row.locked ? " is-locked" : "") + '" data-odds-id="' + esc(row.id) + '">'
        + '<span class="ab-g-oname ' + esc(row.css) + '">' + esc(row.label) + '</span>'
        + '<span class="ab-g-opct">' + esc(row.pct) + esc(suffix) + '</span>'
        + '</div>';
    }

    var ashenNote = !tbl.ashenUnlocked
      ? '<span class="ab-g-ashen-lock">Ashen Uniques: ' + esc(tbl.ashenGate.lockNote) + '</span>'
      : (tbl.ashenPoolCount > 0
        ? '<span class="ab-g-ashen-open">Ashen Uniques unlocked (' + esc(fmtPct(tbl.ashenGate.chance)) + ' for ' + esc(def.label) + ')</span>'
        : '<span class="ab-g-ashen-lock">Ashen Uniques unlocked (0 ' + esc(def.label) + ' Ashen uniques in pool)</span>');

    var lastHtml = "";
    var lg = state.ui && state.ui.lastGamble;
    if (lg) {
      var rc = "r-" + (lg.ashen ? "mythical" : (lg.rarity === "unique" ? "unique" : (lg.rarity === "set" ? "set" : (lg.tier || lg.rarity || "common"))));
      lastHtml = '<div class="ab-g-last" id="ab-gamble-last">Last (' + esc(lg.slotLabel) + '): <strong class="' + esc(rc) + '">' + esc(lg.name) + '</strong></div>';
    }

    return '<div class="ab-g-wrap" id="ab-gamble-wrap">'
      + '<div class="ab-g-bar">'
      + '<div><div class="ab-g-gold" id="ab-gamble-gold">Gold: ' + esc(fmtGold(p.gold)) + 'g</div>'
      + '<div class="small muted">Target: <strong>' + esc(def.label) + '</strong> · iLvl ' + tbl.ilvl + '</div></div>'
      + '<button class="btn slim primary ab-g-buy" id="btn-gamble-roll" data-act="gamble" data-slot="' + esc(def.id) + '"' + (canAfford ? "" : " disabled") + '>'
      + (canAfford ? ('Gamble ' + esc(def.label) + ' (' + esc(fmtGold(cost)) + 'g)') : ('Need ' + esc(fmtGold(cost)) + 'g'))
      + '</button>'
      + '</div>'
      + lastHtml
      + '<div id="ab-gamble-slots">' + catHtml + '</div>'
      + '<div class="ab-g-odds" id="ab-gamble-odds">'
      + '<div class="ab-g-odds-h"><span>Live Odds · ' + esc(def.label) + '</span><span class="small muted">No Mythical normal drops</span></div>'
      + '<div class="ab-g-odds-grid">' + oddsRowsHtml + '</div>'
      + '<div class="ab-g-note" id="ab-gamble-ashen-note">' + ashenNote + ' · Monster &amp; Rift drops remain better loot per hour.</div>'
      + '</div>'
      + '</div>';
  }

  root.ABGamble = {
    cfg: cfg,
    slots: slots,
    slotById: slotById,
    ashenGate: ashenGate,
    price: price,
    pools: pools,
    odds: odds,
    roll: roll,
    gamble: gamble,
    selectedSlotId: selectedSlotId,
    render: render,
    baseMatchesSlot: baseMatchesSlot
  };
})(typeof window !== "undefined" ? window : globalThis);
