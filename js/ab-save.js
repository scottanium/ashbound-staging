// Narrow save DTO. Combat/AI live objects are not snapshotted by reference.
// On-disk shape is SAVE_VERSION 8 (v8 invpots: compact item sizes, stacked mana potions; v85 le-ui: affix tiers, stash tabs, Temper/Ashmarks, makings, loot filter; v6 v81s: player.tree for the Warden skill trees). v1–v6 still load; items are mapped to the
// eight ranks, and an old Warden gets every skill point back for free on a fresh tree (level, paragon, gear, stash, story kept).
(function (root) {
  const VERSION = 9;
  const SUPPORTED = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const OMIT_PLAYER = { flash: 1, moving: 1, swingT: 1 };

  function cloneJson(value, fallback) {
    if (value == null) return fallback;
    try { return JSON.parse(JSON.stringify(value)); }
    catch { return fallback; }
  }

  // v71: render caches hang off props (e.g. building._isoC, a canvas with back-references). They made JSON.stringify throw,
  // so every save since the iso camera (v68) stored props: [] and a town reloaded with no houses, people or gate.
  // Drop render-only keys (leading _iso/_p3/_ab, canvases) when snapshotting props. The save format is unchanged.
  function propReplacer(k, v) {
    if (typeof k === "string" && /^_(iso|p3|ab)/.test(k)) return undefined;
    if (typeof HTMLCanvasElement !== "undefined" && v instanceof HTMLCanvasElement) return undefined;
    if (typeof OffscreenCanvas !== "undefined" && v instanceof OffscreenCanvas) return undefined;
    return v;
  }
  function cloneProps(list) {
    try { return JSON.parse(JSON.stringify(list || [], propReplacer)); }
    catch { return (list || []).map((b) => { try { return JSON.parse(JSON.stringify(b, propReplacer)); } catch { return null; } }).filter(Boolean); }
  }

  function snapshotMonster(e) {
    if (!e) return null;
    return {
      uid: e.uid, defId: e.defId, name: e.name, x: e.x, y: e.y,
      homeX: e.homeX, homeY: e.homeY, hp: e.hp, maxHp: e.maxHp,
      dmgMin: e.dmgMin, dmgMax: e.dmgMax, defense: e.defense, attack: e.attack,
      aps: e.aps, move: e.move, xp: e.xp, radius: e.radius, aggro: e.aggro,
      range: e.range, ranged: e.ranged, rank: e.rank, mods: e.mods, packId: e.packId,
      mlvl: e.mlvl, resist: e.resist, boss: e.boss,
      state: e.state === "chase" ? "chase" : "idle",
      color: e.color, accent: e.accent, shape: e.shape,
      summonedAdds: e.summonedAdds, enraged: e.enraged,
      ...(e.r411Champion ? { r411Champion: true, r411Obj: true } : {})
    };
  }

  function packExplored(e) {
    if (!e) return "";
    let t = "";
    for (let a = 0; a < e.length; a++) t += e[a] ? "1" : "0";
    return t;
  }

  function snapshotPlayer(p) {
    if (!p) return null;
    const out = {};
    for (const k of Object.keys(p)) {
      if (OMIT_PLAYER[k]) continue;
      const v = p[k];
      if (typeof v === "function") continue;
      out[k] = v;
    }
    if (root.ABLeData && root.ABLeData.snapshotStash) root.ABLeData.snapshotStash(p, out);
    return cloneJson(out, null);
  }

  function snapshotWorld(t) {
    if (!t) return null;
    return {
      id: t.id, name: t.name, seed: t.seed, kind: t.kind,
      spawn: cloneJson(t.spawn, null), exit: cloneJson(t.exit, null),
      monsters: (t.monsters || []).filter((a) => !a.dead).map(snapshotMonster),
      loots: cloneJson(t.loots || [], []),
      props: cloneProps((t.props || []).filter(function (q) { return !(q && q.uid === "rift-reentry"); })),
      explored: packExplored(t.explored)
    };
  }

  function toDTO(state) {
    if (root.ABRiftPick && root.ABRiftPick.syncOthers && state && root.ASHBOUND && state === root.ASHBOUND.state) root.ABRiftPick.syncOthers();
    if (root.ABLeFilter && root.ABLeFilter.forSave && state) root.ABLeFilter.forSave(state);
    // v94a per-difficulty campaign: copy the live campaign state into its difficulty slot (js/ab-diffcamp.js)
    if (typeof root.ABDiffCamp !== "undefined" && root.ABDiffCamp.syncForSave && state) root.ABDiffCamp.syncForSave(state.player);
    return {
      v: VERSION,
      savedAt: Date.now(),
      player: snapshotPlayer(state && state.player),
      world: snapshotWorld(state && state.world)
    };
  }

  function migrate(e) {
    if (!e || !e.player) return e;
    let t = e.player;
    // v7: relink player.stash to the active stash tab first, so the older steps below see the real items
    if (typeof root.ABLeData !== "undefined" && root.ABLeData.ensureTabs) root.ABLeData.ensureTabs(t);
    t.progress = t.progress || { waypoints: { hearthveil: true, cinderwood: true }, bossDefeated: false };
    t.progress.waypoints = t.progress.waypoints || { hearthveil: true, cinderwood: true };
    t.progress.bosses = t.progress.bosses || { veyra: !!t.progress.bossDefeated, morra: false, sallow: false };
    if (t.progress.bosses.sallow == null) t.progress.bosses.sallow = false;
    if (t.progress.bosses.mael == null) t.progress.bosses.mael = false;
    if (t.progress.bosses.morra == null) t.progress.bosses.morra = false;
    if (t.season == null) t.season = 0;
    if (t.progress.bossDefeated) t.progress.bosses.veyra = true;
    if (!t.progress.difficulty) t.progress.difficulty = "normal";
    if (t.hireling === void 0) t.hireling = null;
    if (!t.companions) t.companions = [];
    if (!t.cube || !Array.isArray(t.cube.items)) t.cube = { w: 4, h: 3, items: [] };
    if (t.hireling && t.hireling.equipment && t.hireling.equipment.armor === void 0) t.hireling.equipment.armor = null;
    t.progress.seen = t.progress.seen || {};
    t.progress.seen.fresh = Array.isArray(t.progress.seen.fresh) ? t.progress.seen.fresh : [];
    t.progress.sides = t.progress.sides || {};
    if (t.progress.bosses.veyra) {
      t.progress.waypoints.brinehollow = true;
      t.progress.waypoints.reed_marsh = true;
    }
    if (t.progress.bosses.morra) {
      t.progress.waypoints.vesper_orchard = true;
      t.progress.waypoints.briar_rows = true;
    }
    if (t.progress.bosses.sallow) {
      t.progress.waypoints.ashgate = true;
      t.progress.waypoints.pale_steps = true;
    }
    // v71: identify is gone. Every item an old save holds is named on load (inventory, stash, cube, gear, belt, hireling, ground).
    let a = (n) => { n && (n.identified = true); };
    for (let n of t.cube && t.cube.items || []) a(n);
    for (let n of Object.values(t.hireling && t.hireling.equipment || {})) a(n);
    for (let l of e.world && e.world.loots || []) a(l && l.item);
    for (let n of t.inventory && t.inventory.items || []) a(n);
    for (let n of t.stash && t.stash.items || []) a(n);
    for (let n of Object.values(t.equipment || {})) a(n);
    for (let n of t.belt || []) a(n);
    if (typeof root.ABCraft !== "undefined" && root.ABCraft.migrateSave) {
      root.ABCraft.migrateSave(e);
    } else {
      e.v = 5;
    }
    if (typeof root.ABProgress !== "undefined" && root.ABProgress.migrateSave) {
      root.ABProgress.migrateSave(e);
    }
    // v6 (v81s): Warden skill trees. Old Warden saves: free refund, empty bar, one-time "The trees have shifted. Your points wait in the ash." notice.
    if (typeof root.ABTree !== "undefined" && root.ABTree.migrateSave) {
      root.ABTree.migrateSave(e);
    }
    // v7 (v85 le-ui): affix tiers, stash tabs, Temper, Ashmarks, makings, loot filter — fill-missing only (js/ab-ledata.js)
    if (typeof root.ABLeData !== "undefined" && root.ABLeData.migrateSave) {
      root.ABLeData.migrateSave(e);
    }
    // r15 uniquefix: player.uniquesFound seeded from owned uniques (dupe weighting), old set pieces get their rolled affixes (js/ab-lootpick.js). Fill-missing and idempotent (setRolled flag), so no version bump
    if (typeof root.ABLootPick !== "undefined" && root.ABLootPick.migrateSave) {
      root.ABLootPick.migrateSave(e);
    }
    // zones (v84i): waypoints found = player.progress.wps, filled once from zones already reached (fill-missing, no version bump)
    if (typeof root.ABZones !== "undefined" && root.ABZones.migrateSave) {
      root.ABZones.migrateSave(e);
    }
    // v8 (invpots): compact item sizes (re-pack, nothing lost) and stacked mana potions in the belt. Idempotent, so it also
    // runs on v8 saves; other branches may bump SAVE_VERSION too (merge to the highest number and keep every step).
    if (typeof root.ABInvPots !== "undefined" && root.ABInvPots.migrateSave) {
      root.ABInvPots.migrateSave(e);
    }
    // v89c: cash leftover mana/Focus potions to gold sell value before belt/bag migration (manaMode off).
    if (typeof root.ABFlasks !== "undefined" && root.ABFlasks.cashMana) root.ABFlasks.cashMana(t, e.world);
    if (typeof root.ABFlasks !== "undefined" && root.ABFlasks.migrate) root.ABFlasks.migrate(t);
    // v88n: potions never live in the bag; fill the belt from saved pack potions, discard leftover charges.
    if (typeof root.ABFlasks !== "undefined" && root.ABFlasks.vacuumBag) root.ABFlasks.vacuumBag(t);
    // v9 (v84q): the Consume slot folds into Awaken; the consumed item goes back on the hero at stage consumeLevel/4, Remnants stay (js/ab-awaken.js). Idempotent.
    if (typeof root.ABAwaken !== "undefined" && root.ABAwaken.migrateSave) root.ABAwaken.migrateSave(e);
    // v86: player.progress.bossLoot (first-kill boss guarantee, js/ab-bossloot.js), filled from bosses already beaten. Fill-missing, idempotent.
    if (typeof root.ABBossLoot !== "undefined" && root.ABBossLoot.migrateSave) root.ABBossLoot.migrateSave(e);
    // v94a (t1907u-t1908u): per-difficulty campaign progress, player.diffProgress + player.diffUnlocks (js/ab-diffcamp.js). Fill-missing, idempotent, SAVE_VERSION 9.
    if (typeof root.ABDiffCamp !== "undefined" && root.ABDiffCamp.migrateSave) root.ABDiffCamp.migrateSave(e);
    // v94b (TTPC-168): campaign side quests + permanent quest boons (js/ab-campaign.js). Fill-missing, idempotent, SAVE_VERSION 9.
    if (typeof root.ABCampaign !== "undefined" && root.ABCampaign.migrateSave) root.ABCampaign.migrateSave(e);
    // v86: skill books, player.tree.books (fill-missing); a slot whose book tree no longer resolves goes back to its class tree. Idempotent.
    if (typeof root.ABBooks !== "undefined" && root.ABBooks.migrateSave) root.ABBooks.migrateSave(e);
    // r356 (Scott Dec 28 t2295u): a unique holding a runeword keeps its own name; restore it if a saved copy carries the runeword name. No SAVE_VERSION change.
    if (typeof root.ABRunes !== "undefined" && root.ABRunes.repairSave) { try { root.ABRunes.repairSave(e); } catch (x) {} }
    e.v = VERSION;
    return e;
  }

  function supported(v) {
    return SUPPORTED.indexOf(v) >= 0;
  }

  root.ABSave = {
    VERSION, supported, toDTO, migrate,
    snapshotMonster, snapshotPlayer, snapshotWorld, packExplored
  };
})(typeof window !== "undefined" ? window : self);
