// Load tuning, content and text from data/*.json before the game boots.
// No secrets. These files are the source of truth; edit them, then reload.
(function () {
  const files = [
    ["tune", "data/tune.json"],
    ["models", "data/models.json"],
    ["modelsHD", "data/models-hd.json", true],
    ["classes", "data/classes.json"],
    ["skills", "data/skills.json"],
    ["content", "data/content.json"],
    ["monsters", "data/monsters.json"],
    ["bossPhases", "data/boss-phases.json", true],
    ["items", "data/items.json"],
    ["rarity", "data/rarity.json"],
    ["telling", "data/telling.json"],
    ["characters", "data/characters.json"],
    ["npcLines", "data/npc-lines.json"],
    ["campaignDifficulty", "data/difficulty.json"],
    ["inventoryLayout", "data/inventory-layout.json"],
    ["townLayout", "data/town-layout.json", true],
    ["camera", "data/camera.json"],
    ["icons", "data/icons.json", true],
    ["props3d", "data/props3d.json", true],
    ["collision", "data/collision.json", true],
    ["zonesCfg", "data/zones.json", true],
    ["ui", "data/ui.json", true],
    ["books", "data/books.json", true],
    // r429: skill tree element swaps (js/ab-treeelem.js). Optional: missing = built-in defaults.
    ["treeElements", "data/tree-elements.json", true],
    ["uiArt", "data/ui-art.json", true],
    ["reskin", "data/reskin.json", true],
    ["audio", "data/audio.json", true],
    ["spawns", "data/spawns.json", true],
    // v94b TTPC-269: elite & champion combat modifiers (js/ab-elitemods.js). Optional: missing = built-in defaults.
    ["eliteMods", "data/elite-mods.json", true],
    // r330 TTPC-330: melee servant Rift guard (js/ab-summondef.js). Optional: missing = guard off.
    ["summonDefense", "data/summon-defense.json", true],
    ["stashCfg", "data/stash.json", true],
    // v84v: charm pouch grid, locked cells, text (js/ab-charms.js). Optional: missing = a 6x4 pouch with the default text.
    ["charms", "data/charms.json", true],
    ["lootFilter", "data/lootfilter.json", true],
    ["gamble", "data/gamble.json", true],
    ["stats", "data/stats.json", true],
    ["skillTreeUi", "data/skilltree-ui.json", true],
    ["skillArt", "data/skill-art.json", true],
    ["guide", "data/guide.json", true],
    ["questUi", "data/questui.json", true],
    ["minimap", "data/minimap.json", true],
    ["skillbar", "data/skillbar.json", true],
    // v91m: HUD reskin (js/ab-hudskin.js). Optional: missing = the v91k look.
    ["hudskin", "data/hudskin.json", true],
    // v91n: painted title-screen kiln (js/ab-titleart.js). Optional: missing = the old pixel kiln.
    ["title", "data/title.json", true],
    // v91n: character select (js/ab-charsel.js). Optional: missing = the old title buttons.
    ["charsel", "data/charsel.json", true],
    ["skillScaling", "data/skill-scaling.json", true],
    ["poisonStacks", "data/poison-stacks.json", true],
    ["feel", "data/feel.json"],
    ["progress", "data/progress.json"],
    ["overlevelXp", "data/overlevel-xp.json"],
    ["uniqueEffects", "data/unique-effects.json"],
    ["milestoneCurve", "data/milestone-curve.json"],
    ["milestones", "data/milestones.json"],
    ["consume", "data/consume.json"],
    ["sets", "data/sets.json"],
    ["sustain", "data/sustain.json"],
    ["uniquesAshen", "data/uniques-ashen.json"],
    // v84q: item power, awaken, crafting, runewords, rift ladder (js/ab-power.js ...). Optional: missing = the old flat numbers.
    ["power", "data/power.json", true],
    ["awakenArt", "data/awaken-art.json", true],
    // v84w: power budget caps (js/ab-budget.js). Optional: missing = no caps (the v84v numbers).
    ["powerBudget", "data/power-budget.json", true],
    // r15: loot picker config and extra campaign uniques (js/ab-lootpick.js). Optional: missing = old drop picker.
    ["lootPick", "data/lootpick.json", true],
    ["uniquesR15", "data/uniques-r15.json", true],
    // v84v: gear for each skill tree (data/uniques-trees.json), same shape as the r15 file
    ["uniquesTrees", "data/uniques-trees.json", true],
    // v88x: TTPC-120 batch (5 class weapons + 10 regular uniques), data/uniques-ttpc120.json; behaviour in js/ab-ttpc.js
    ["uniquesTtpc", "data/uniques-ttpc120.json", true],
    // r389: dedicated regular Mythical uniques for the per-class reward pool (rewardClasses), plus their Ashen counterparts
    ["uniquesR389", "data/uniques-r389.json", true],
    ["uniquesR405", "data/uniques-r405.json", true],
    // r410: Dexterity unique shields for Salt Reaver and Briar Stalker, plus their Ashen counterparts
    ["uniquesR410", "data/uniques-r410.json", true],
    // r412: non-Ashen uniques batch 2 (Briar Stalker and Salt Reaver amulets, Bell Chanter armor), plus their Ashen counterparts
    ["uniquesR412", "data/uniques-r412.json", true],
    ["uniquesR448", "data/uniques-r448.json", true],
    ["distinctEffects", "data/distinct-effects.json", true],
    // v90l TTPC-155: worn gear art (js/ab-gearlook.js). Optional: missing = no gear layers.
    ["gearLook", "data/gear-look.json", true],
    // v84u: pickup labels, tap boxes, door guard, zone keep (js/ab-pickup.js, js/ab-zonekeep.js). Optional: missing = the old behaviour.
    ["pickup", "data/pickup.json", true],
    // v88: shared animation system (js/ab-anim.js). Optional: missing = built-in defaults.
    ["anim", "data/anim.json", true],
    // v88: hit feedback (js/ab-hitfx.js). Optional: missing = built-in defaults.
    ["hitfx", "data/hitfx.json", true],
    // v90a: monster death look (js/ab-deathfx.js). Optional.
    ["deathfx", "data/deathfx.json", true],
    // v93f: default cooldown potion (js/ab-flasks.js). Optional: missing = the v93e belt potions.
    ["potion", "data/potion.json", true],
    // v93m: unique flasks + flask slot (js/ab-flaskslot.js). Optional: missing = default potion only.
    ["flasks", "data/flasks.json", true],
    // v93u: saved loadouts (js/ab-loadouts.js). Optional: missing = built-in text.
    ["loadouts", "data/loadouts.json", true],
    // v93o: open rift floors (js/ab-riftfloor.js). Optional: missing = the v93n floors.
    ["riftfloor", "data/riftfloor.json", true], ["riftrun", "data/riftrun.json", true], ["riftexit", "data/riftexit.json", true],
    // v93q: branching campaign zones (js/ab-zoneshape.js). Optional: missing = the v93p zones.
    ["zoneshape", "data/zoneshape.json", true],
    // r411: early-act zone objectives (js/ab-zoneobj.js). Optional: missing = exits as before.
    ["zoneobj", "data/zoneobj.json", true],
    // v93r: hero slide / shove past monsters, smooth monster crowd (js/ab-slide.js). Optional: missing = v93p collision.
    ["movement", "data/movement.json", true],
    // v93g: ward number + white aura on the health orb (js/ab-wardhud.js). Optional.
    ["wardhud", "data/wardhud.json", true],
    // v90a: ground marks where hits land (js/ab-impactfx.js). Optional.
    ["impactfx", "data/impactfx.json", true],
    // v92e: Kilnborn blue flame (js/ab-kilnflame.js). Optional.
    ["kilnflame", "data/kilnflame.json", true],
    // v88b: build share codes (js/ab-buildcode.js). Optional: missing = built-in text.
    ["buildCode", "data/buildcode.json", true],
    // v88c: in-town training dummy (js/ab-dummy.js). Optional: missing = no dummy.
    ["dummy", "data/dummy.json", true],
    // v84v: Diablo-style item cells (js/ab-itemlook.js). Optional: missing = the painted rarity frames stay.
    ["itemlook", "data/itemlook.json", true],
    // v84v: the forge yard + Forge screen (js/ab-forgeyard.js, js/ab-forgeui.js). Optional: missing = no yard, the old Bench.
    ["forge", "data/forge.json", true],
    // v88n: Salvage all protections + charm dust yields (js/ab-forge.js, js/ab-bagclear.js).
    ["salvageProtect", "data/salvage-protect.json", true],
    // v88o: Quick build presets + Test Vendor categories (js/ab-testkit.js).
    ["testkitPresets", "data/testkit-presets.json", true],
    // v88o: Test Grounds zone, compact layout, NPCs (js/ab-testkit.js, js/ab-zones.js).
    ["testGrounds", "data/test-grounds.json", true],
    ["testkitLoadouts", "data/testkit-loadouts.json", true],
    ["whatsnew", "data/whatsnew.json", true],
    // v88y-station: Test Grounds one-stop build station (js/ab-teststation.js). Optional.
    ["testStation", "data/test-station.json", true],
    // v88x: combat depth first slice: telegraphed heavies, Dodge button, enemy roles (js/ab-combat.js).
    ["combat", "data/combat.json", true],
    // v89a: generator / spender combat loop (js/ab-genspend.js).
    ["genspend", "data/genspend.json", true],
    ["ultToggle", "data/ult-toggle.json", true],
    // v89a: named input actions (js/ab-actions.js) so touch and later PC bindings share one path.
    ["actions", "data/actions.json", true],
    ["touchHold", "data/touch-hold.json", true],
    ["boot", "data/boot.json", true], // v92p: splash / update settings (js/ab-boot.js) // v91y: iPhone long-press fix + hold-to-repeat (js/ab-touch-hold.js)
    ["automove", "data/automove.json", true],
    ["target", "data/target.json", true], // v93h: skills walk into range + drag-to-target lock (js/ab-target.js)
    ["tokenMerchant", "data/token-merchant.json", true],
    ["socketing", "data/socketing.json", true], // v92s: socket button / gem picker / Cube station (js/ab-socket.js) // v92q: class weapon token merchant (js/ab-tokens.js) // v92a: generator button auto-moves to the nearest foe (js/ab-automove.js)
    ["eventsCfg", "data/events.json", true], // v85 TTPC-84: cursed chest names by level
    // v82s: skill trees. Shared math in skilltrees-common.json, one file per class. All optional: a class with no file
    // (or the staging/test fallback ?skilltrees=off) keeps the old per-skill system.
    ["skillTreeCommon", "data/skilltrees-common.json", true],
    ["skillTrees_warden", "data/skilltrees-warden.json", true],
    ["skillTrees_reaver", "data/skilltrees-reaver.json", true],
    ["skillTrees_chanter", "data/skilltrees-chanter.json", true],
    ["skillTrees_caller", "data/skilltrees-caller.json", true],
    ["skillTrees_stalker", "data/skilltrees-stalker.json", true],
  ];
  const treesOff = (() => { try { return /(?:^|[?&])skilltrees=off(?:&|$)/.test(location.search || ""); } catch (e) { return false; } })();
  window.ASHBOUND_DATA_READY = Promise.all(
    files.map(([key, path, optional]) =>
      (treesOff && /^skillTree/.test(key)) ? Promise.resolve([key, null]) : fetch(path).then((res) => {
        if (!res.ok) throw new Error("Could not load " + path + " (" + res.status + ")");
        return res.json().then((data) => [key, data]);
      }).catch((err) => {
        if (optional) return [key, null]; // optional art data: the game falls back to its old drawing
        throw err;
      })
    )
  ).then((pairs) => {
    const bag = Object.fromEntries(pairs);
    if (bag.modelsHD && bag.models) { Object.assign(bag.models.types, bag.modelsHD.types || {}); bag.models.hd = bag.modelsHD; Object.assign(bag.models.materials, bag.modelsHD.materials || {}); }
    const D = Object.assign(
      { tune: bag.tune, models: bag.models, skills: bag.skills },
      bag.classes,
      bag.content,
      bag.monsters,
      bag.items
    );
    D.telling = bag.telling;
    D.characters = bag.characters;
    D.npcLines = bag.npcLines;
    D.rarityTable = bag.rarity;
    D.camera = bag.camera || {};
    D.icons = bag.icons || null;
    D.uiArt = bag.uiArt || null;
    D.reskin = bag.reskin || null;
    D.audio = bag.audio || null; // v84j: sound off by default (data/audio.json)
    D.spawns = bag.spawns || null; // spawnspread: monster spread along each zone (data/spawns.json)
    D.eliteMods = bag.eliteMods || null; // v94b TTPC-269 elite & champion combat modifiers
    D.summonDefense = bag.summonDefense || null; // r330 TTPC-330 melee servant Rift guard
    D.skillArt = bag.skillArt || null; // r14: painted skill icons (optional)
    D.stashCfg = bag.stashCfg || null;
    D.charmsCfg = bag.charms || null;
    D.lootFilter = bag.lootFilter || null;
    D.props3d = bag.props3d || null;
    D.collision = bag.collision || null; // r15 wallfix: colliders match the drawn obstacles (data/collision.json)
    D.zonesCfg = bag.zonesCfg || null;
    D.ui = bag.ui || null;
    D.guide = bag.guide || null;
    D.questUi = bag.questUi || null;
    D.minimap = bag.minimap || null; // v91j: vector mini map (js/ab-minimap.js)
    D.feel = bag.feel || null;
    D.progress = bag.progress || {};
    D.overlevelXp = bag.overlevelXp;
    D.uniqueEffects = bag.uniqueEffects || {};
    D.distinctEffects = bag.distinctEffects || null;
    D.treeElements = bag.treeElements || null;
    D.milestoneCurve = bag.milestoneCurve || {};
    D.milestones = bag.milestones || bag.milestoneCurve || {};
    if (D.milestones && D.milestones.weights) {
      D.milestoneCurve = Object.assign({}, D.milestoneCurve, {
        weights: D.milestones.weights,
        betweenShare: D.milestones.betweenShare,
        spikeShare: D.milestones.spikeShare,
        consumeCap: D.milestones.consumeCap,
        package: D.milestones.package
      });
    }
    D.consume = bag.consume || {};
    D.power = bag.power || null;
    D.bossPhases = bag.bossPhases || null;
    D.eventsCfg = bag.eventsCfg || null; // v85: data/events.json (cursed chests)
    D.powerBudget = bag.powerBudget || null; // v84w: item-level caps on every power system (js/ab-budget.js)
    D.awakenArt = bag.awakenArt || null; // v84q: per-item awaken stage art (data/awaken-art.json), missing = normal icon
    D.setDefs = bag.sets || {};
    if (bag.sets && bag.sets.sets) {
      const table = bag.sets.sets;
      const items = Array.isArray(D.setItems) ? D.setItems.slice() : [];
      const have = new Set(items.map((x) => x && x.id));
      D.setBonuses = D.setBonuses || {};
      for (const sid of Object.keys(table)) {
        const def = table[sid];
        if (!def) continue;
        const prev = D.setBonuses[sid] || {};
        D.setBonuses[sid] = Object.assign({}, prev, {
          name: def.name || prev.name,
          baseRarity: def.baseRarity || prev.baseRarity,
          consumePiece: def.consumePiece,
          consumeSlot: def.consumeSlot,
          bonuses: def.bonuses || prev.bonuses
        });
        const extra = def.newPieces || [];
        for (let i = 0; i < extra.length; i++) {
          const piece = extra[i];
          if (!piece || !piece.id || have.has(piece.id)) continue;
          items.push(Object.assign({ setId: sid }, piece));
          have.add(piece.id);
        }
        const leg = def.legacyPieces || [];
        for (let i = 0; i < leg.length; i++) {
          const piece = leg[i];
          if (!piece || !piece.id || have.has(piece.id)) continue;
          items.push(Object.assign({ setId: sid, legacy: true }, piece));
          have.add(piece.id);
        }
      }
      D.setItems = items;
    }
    D.sustain = bag.sustain || {};
    // v84n: skillbar.json and skilltree-ui.json were fetched but never exposed (code ran on built-in copies of the same values).
    D.skillbar = bag.skillbar || null;
    D.hudskin = bag.hudskin || null; // v91m
    D.title = bag.title || null; // v91n
    D.charsel = bag.charsel || null; // v91n
    D.skillScaling = bag.skillScaling || null;
    D.poisonStacks = bag.poisonStacks || null; // TTPC-295
    D.skillTreeUi = bag.skillTreeUi || null;
    // r15: campaign uniques from data/uniques-r15.json join the original list (before the Ashen twins).
    D.lootPick = bag.lootPick || null;
    D.pickup = bag.pickup || null;
    D.anim = bag.anim || null; // v88: data/anim.json (js/ab-anim.js)
    D.hitfx = bag.hitfx || null; // v88: data/hitfx.json (js/ab-hitfx.js)
    D.deathfx = bag.deathfx || null; // v90a: data/deathfx.json (js/ab-deathfx.js)
    D.potion = bag.potion || null; // v93f: data/potion.json (js/ab-flasks.js)
    D.flasks = bag.flasks || null;
    D.loadouts = bag.loadouts || null; // v93u: data/loadouts.json (js/ab-loadouts.js) // v93m: data/flasks.json (js/ab-flaskslot.js)
    D.riftfloor = bag.riftfloor || null; D.riftrun = bag.riftrun || null; D.riftexit = bag.riftexit || null; D.zoneshape = bag.zoneshape || null; D.zoneobj = bag.zoneobj || null; D.movement = bag.movement || null; // v93q: data/zoneshape.json (js/ab-zoneshape.js) // v93r: data/movement.json (js/ab-slide.js) // v93o: data/riftfloor.json (js/ab-riftfloor.js)
    D.wardhud = bag.wardhud || null; // v93g // v90a: data/deathfx.json (js/ab-deathfx.js)
    D.impactfx = bag.impactfx || null; // v90a: data/impactfx.json (js/ab-impactfx.js)
    D.kilnflame = bag.kilnflame || null; // v92e: data/kilnflame.json (js/ab-kilnflame.js)
    D.gearLook = bag.gearLook || null; // v90l TTPC-155: data/gear-look.json (js/ab-gearlook.js)
    D.buildCode = bag.buildCode || null; // v88b: data/buildcode.json (js/ab-buildcode.js)
    D.testkitPresets = bag.testkitPresets || null; // v88o
    D.testGrounds = bag.testGrounds || null; // v88o
    D.testkitLoadouts = bag.testkitLoadouts || null; // v88o
    D.whatsnew = bag.whatsnew || null; // v88o
    D.testStation = bag.testStation || null; // v88y-station
    D.combat = bag.combat || null; // v88x
    D.genspend = bag.genspend || null; // v89a
    D.ultToggle = bag.ultToggle || null; // v91u: data/ult-toggle.json (js/ab-ulttoggle.js)
    D.actions = bag.actions || null; // v89a
    D.touchHold = bag.touchHold || null; // v91y
    D.automove = bag.automove || null; // v92a
    D.target = bag.target || null; // v93h
    D.tokenMerchant = bag.tokenMerchant || null;
    D.socketing = bag.socketing || null; // v92s // v92q
    D.dummy = bag.dummy || null; // v88c: data/dummy.json (js/ab-dummy.js)
    D.itemlook = bag.itemlook || null; // v84v: Diablo-style item cells (data/itemlook.json)
    D.forge = bag.forge || null; // v84v forge yard + Forge screen (data/forge.json)
    D.salvageProtect = bag.salvageProtect || null; // v88n TTPC-123 protections + charm yields
    if (bag.uniquesR15 && Array.isArray(bag.uniquesR15.uniques)) {
      const list = Array.isArray(D.uniques) ? D.uniques.slice() : [];
      const have = {};
      for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
      for (const u of bag.uniquesR15.uniques) if (u && u.id && !have[u.id]) { list.push(u); have[u.id] = true; }
      D.uniques = list;
      D.uniquesR15 = bag.uniquesR15.uniques;
    }
    if (bag.uniquesTrees && Array.isArray(bag.uniquesTrees.uniques)) {
      const list = Array.isArray(D.uniques) ? D.uniques.slice() : [];
      const have = {};
      for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
      for (const u of bag.uniquesTrees.uniques) if (u && u.id && !have[u.id]) { list.push(u); have[u.id] = true; }
      D.uniques = list;
      D.uniquesTrees = bag.uniquesTrees.uniques;
    }
    if (bag.uniquesTtpc && Array.isArray(bag.uniquesTtpc.uniques)) {
      const list = Array.isArray(D.uniques) ? D.uniques.slice() : [];
      const have = {};
      for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
      for (const u of bag.uniquesTtpc.uniques) if (u && u.id && !have[u.id]) { list.push(u); have[u.id] = true; }
      D.uniques = list;
      D.ttpc = bag.uniquesTtpc;
    }
    if (bag.uniquesR389 && Array.isArray(bag.uniquesR389.uniques)) {
      const list = Array.isArray(D.uniques) ? D.uniques.slice() : [];
      const have = {};
      for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
      for (const u of bag.uniquesR389.uniques) if (u && u.id && !have[u.id]) { list.push(u); have[u.id] = true; }
      D.uniques = list;
      D.uniquesR389 = bag.uniquesR389.uniques;
    }
    if (bag.uniquesR405 && Array.isArray(bag.uniquesR405.uniques)) {
      const list = Array.isArray(D.uniques) ? D.uniques.slice() : [];
      const have = {};
      for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
      for (const u of bag.uniquesR405.uniques) if (u && u.id && !have[u.id]) { list.push(u); have[u.id] = true; }
      D.uniques = list;
      D.uniquesR405 = bag.uniquesR405.uniques;
    }
    if (bag.uniquesR410 && Array.isArray(bag.uniquesR410.uniques)) {
      const list = Array.isArray(D.uniques) ? D.uniques.slice() : [];
      const have = {};
      for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
      for (const u of bag.uniquesR410.uniques) if (u && u.id && !have[u.id]) { list.push(u); have[u.id] = true; }
      D.uniques = list;
      D.uniquesR410 = bag.uniquesR410.uniques;
    }
    if (bag.uniquesR412 && Array.isArray(bag.uniquesR412.uniques)) {
      const list = Array.isArray(D.uniques) ? D.uniques.slice() : [];
      const have = {};
      for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
      for (const u of bag.uniquesR412.uniques) if (u && u.id && !have[u.id]) { list.push(u); have[u.id] = true; }
      D.uniques = list;
      D.uniquesR412 = bag.uniquesR412.uniques;
    }
    if (bag.uniquesR448 && Array.isArray(bag.uniquesR448.uniques)) {
      const list = Array.isArray(D.uniques) ? D.uniques.slice() : [];
      const have = {};
      for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
      for (const u of bag.uniquesR448.uniques) if (u && u.id && !have[u.id]) { list.push(u); have[u.id] = true; }
      D.uniques = list;
      D.uniquesR448 = bag.uniquesR448.uniques;
    }
    if (bag.uniquesAshen) {
      if (typeof ABAshen !== "undefined" && ABAshen.merge) ABAshen.merge(D, bag.uniquesAshen);
      else {
        D.ashen = bag.uniquesAshen;
        const extra = (bag.uniquesAshen && bag.uniquesAshen.uniques) || [];
        D.ashenUniques = extra;
        const list = Array.isArray(D.uniques) ? D.uniques : [];
        const have = {};
        for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
        for (let i = 0; i < extra.length; i++) {
          const u = extra[i];
          if (u && u.id && !have[u.id]) { list.push(u); have[u.id] = true; }
        }
        D.uniques = list;
      }
    }
    // v82s: skill trees (optional, per class). Each class file is merged over skilltrees-common.json (class keys win;
    // strings merge key by key). A tree class's new skills join D.skills and its class skill list. A missing or
    // disabled file leaves that class on the old per-skill system.
    D.skillTrees = null;
    D.skillTreesByClass = {};
    D.skillTreeCommon = bag.skillTreeCommon || null;
    const common = bag.skillTreeCommon || {};
    for (const key of Object.keys(bag)) {
      if (!/^skillTrees_/.test(key)) continue;
      const raw = bag[key];
      if (!raw || raw.enabled === false || !Array.isArray(raw.trees) || !raw.classId) continue;
      const st = Object.assign({}, common, raw, { strings: Object.assign({}, common.strings || {}, raw.strings || {}) });
      const list = Array.isArray(D.skills) ? D.skills : [];
      const have = {};
      for (let i = 0; i < list.length; i++) if (list[i] && list[i].id) have[list[i].id] = true;
      const extra = st.skills || [];
      for (let i = 0; i < extra.length; i++) if (extra[i] && extra[i].id && !have[extra[i].id]) { list.push(Object.assign({ tree: true }, extra[i])); have[extra[i].id] = true; }
      D.skills = list;
      const cls = (D.classes || []).find((c) => c && c.id === st.classId);
      if (cls) {
        const ids = (cls.skills || []).slice();
        for (let i = 0; i < extra.length; i++) if (extra[i] && ids.indexOf(extra[i].id) < 0) ids.push(extra[i].id);
        cls.skills = ids;
      }
      D.skillTreesByClass[st.classId] = st;
    }
    // Back-compat: D.skillTrees is the Warden's merged data (r9 tests and tools read it).
    D.skillTrees = D.skillTreesByClass.cinder_warden || null;
    // v86: skill books (data/books.json, js/ab-books.js). Book-only skills copy a base skill (behavior, art, scaling) and replace the listed fields.
    D.books = bag.books || null;
    if (treesOff && D.books) D.books = Object.assign({}, D.books, { enabled: false }); // old per-skill system: no books
    if (D.books && D.books.enabled !== false && D.books.skills && Array.isArray(D.books.skills.list)) {
      const list = Array.isArray(D.skills) ? D.skills : [];
      for (const b of D.books.skills.list) {
        if (!b || !b.id || list.some((x) => x && x.id === b.id)) continue;
        const base = list.find((x) => x && x.id === b.base) || {};
        const sk = Object.assign(JSON.parse(JSON.stringify(base)), { tree: true, book: true, reqLevel: 1 }, JSON.parse(JSON.stringify(b)));
        delete sk.v84nOldName; delete sk.kotoPolish;
        list.push(sk);
      }
      D.skills = list;
    }
    D.inventoryLayout = bag.inventoryLayout || {};
    D.townLayout = bag.townLayout || {};
    D.difficulty = bag.campaignDifficulty || {};
    D.campaignIntro = (bag.campaignDifficulty && bag.campaignDifficulty.campaignIntro) || bag.campaignDifficulty || {};
    window.ASHBOUND_DATA = D;
    return D;
  });
})();
