// v84u zone keep: the zone you leave stays in memory for a while (data/pickup.json zoneKeep), so going back through a door shows the same
// ground loot, monsters and explored map instead of a new random zone. Memory only: never saved, so a reload starts clean.
// Hooks: index.html Xe() calls leave(state) before it replaces the world and reuse(zoneId, state) when it would build a fresh one.
(function (root) {
  function cfg() { var c = root.ASHBOUND_DATA && ASHBOUND_DATA.pickup; return (c && c.enabled !== false && c.zoneKeep && c.zoneKeep.enabled !== false) ? c.zoneKeep : null; }
  var kept = []; // newest last: { id, world, at, player, diff }
  function now() { return Date.now() / 1000; }
  function diffOf(s) { return (s.player && s.player.progress && s.player.progress.difficulty) || "normal"; }
  function purge(s) {
    var c = cfg(), t = now();
    if (!c) { kept.length = 0; return; }
    kept = kept.filter(function (k) { return k.player === (s && s.player) && t - k.at <= (c.ttlSec || 300); });
    var max = Math.max(0, c.maxZones == null ? 3 : c.maxZones);
    while (kept.length > max) kept.shift();
  }
  function leave(s, toId) {
    var c = cfg(), w = s && s.world; if (!c || !w || !w.id || w.id === toId) return false;
    if ((c.kinds || []).indexOf(w.kind) < 0 || w.kind === "rift") { purge(s); return false; }
    kept = kept.filter(function (k) { return k.id !== w.id; });
    kept.push({ id: w.id, world: w, at: now(), player: s.player, diff: diffOf(s) });
    purge(s); return true;
  }
  function reuse(id, s) {
    var c = cfg(); if (!c || !s) return null;
    purge(s);
    var i = -1; for (var j = 0; j < kept.length; j++) if (kept[j].id === id) i = j;
    if (i < 0) return null;
    var k = kept.splice(i, 1)[0];
    if (k.diff !== diffOf(s)) return null;
    if (c.keepMonsters === false) k.world.monsters = (k.world.monsters || []).filter(function (m) { return m.dead; });
    return k.world;
  }
  function drop(id) { kept = kept.filter(function (k) { return k.id !== id; }); }
  function clear() { kept.length = 0; }
  function info() { return kept.map(function (k) { return { id: k.id, age: now() - k.at, loots: (k.world.loots || []).length, monsters: (k.world.monsters || []).length }; }); }
  root.ABZoneKeep = { leave: leave, reuse: reuse, drop: drop, clear: clear, info: info, _age: function (id, sec) { kept.forEach(function (k) { if (k.id === id) k.at -= sec; }); } };
})(typeof window !== "undefined" ? window : globalThis);
