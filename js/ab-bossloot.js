/* v86 boss drops (Scott t796u): the guaranteed unique/set is for the first kill only, per hero per boss.
   Numbers: data/difficulty.json "bosses". Kills are kept in player.progress.bossLoot = {bossDefId: kills} (saved with the
   player; old saves are filled from progress.bosses by migrateSave, nothing else changes).
   index.html ds() asks plan(monster) once per boss kill; Vo() asks repeatP() for the unique/set chance on repeat kills. */
(function (root) {
  "use strict";
  var stats = { first: 0, repeat: 0, forced: 0 };
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { var d = D().difficulty || {}; return d.bosses || null; }
  function st() { return root.ASHBOUND && root.ASHBOUND.state; }
  function book(p) { if (!p) return null; p.progress = p.progress || {}; if (!p.progress.bossLoot || typeof p.progress.bossLoot !== "object") p.progress.bossLoot = {}; return p.progress.bossLoot; }
  function idOf(m) { return m && (m.defId || m.bossId) || null; }
  /* one call per boss kill: {first, id} and the kill is recorded; null = not a named boss (old behaviour) */
  function plan(m, s) {
    var c = cfg(); s = s || st();
    if (!c || !m || m.rank !== "boss") return null;
    var id = idOf(m); if (!id || !s || !s.player) return null;
    var w = s.world || {}, rift = w.kind === "rift" || w.id === "rift" || !!m.riftDrop;
    var b = book(s.player), first = !(b[id] > 0) && c.firstKillGuarantee !== false && !(rift && c.campaignOnly !== false);
    if (!rift) b[id] = (b[id] || 0) + 1;
    if (first) stats.first++; else stats.repeat++;
    return { first: first, id: id, rift: rift };
  }
  /* which grade the first-kill roll is forced to */
  function firstGrade(rng) {
    var g = (cfg() || {}).firstKillGrades || { unique: 0.6, set: 0.4 }, u = +g.unique || 0, t = u + (+g.set || 0);
    return (rng || Math.random)() * (t || 1) < u ? "unique" : "set";
  }
  /* roll the boss's first gear piece so it is a unique or a set; roll(rarity) = index.html le with that rarity */
  function forceRoll(roll, rng) {
    var a = firstGrade(rng), b = a === "unique" ? "set" : "unique", it = roll(a);
    if (!isUS(it)) it = roll(b);
    if (isUS(it)) stats.forced++;
    return it;
  }
  function isUS(it) { return !!(it && (it.uniqueId || it.setId || it.setItemId)); }
  /* repeat kill: unique/set chance = (base + MF part) x mul; the boss bump is not added. Other grades: p + bump. */
  function repeatP(g, p, bump) {
    var c = cfg() || {};
    if (g === "unique") return p * (c.repeatUniqueMul == null ? 3 : +c.repeatUniqueMul);
    if (g === "set") return p * (c.repeatSetMul == null ? (c.repeatUniqueMul == null ? 3 : +c.repeatUniqueMul) : +c.repeatSetMul);
    return p + (bump || 0);
  }
  /* saves from before v86: bosses already beaten count as looted (fill-missing, idempotent, no version bump) */
  function migrateSave(e) {
    var p = e && e.player; if (!p || !p.progress) return e;
    if (p.progress.bossLoot && typeof p.progress.bossLoot === "object") return e;
    var b = {}, c = cfg() || {}, bo = p.progress.bosses || {};
    if (c.seedFromProgress !== false) for (var k in bo) if (bo[k] === true) b[k] = 1;
    p.progress.bossLoot = b;
    return e;
  }
  root.ABBossLoot = { cfg: cfg, plan: plan, firstGrade: firstGrade, forceRoll: forceRoll, repeatP: repeatP, migrateSave: migrateSave, isUS: isUS, stats: stats };
})(typeof window !== "undefined" ? window : self);
