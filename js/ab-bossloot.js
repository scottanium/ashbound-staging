/* v95g: every campaign act boss gives one set item and one unique on the first kill only, per hero per boss per difficulty (actBosses in data/difficulty.json).
   The original v86 rule below remains for other named bosses.
   v86 boss drops (Scott t796u): the guaranteed unique/set is for the first kill only, per hero per boss.
   Numbers: data/difficulty.json "bosses". Kills are kept in player.progress.bossLoot = {bossDefId: kills} (saved with the
   player; old saves are filled from progress.bosses by migrateSave, nothing else changes).
   index.html ds() asks plan(monster) once per boss kill; Vo() asks repeatP() for the unique/set chance on repeat kills.
   v87c: if both forced grades fail at this monster level (no unique or set with qlvl <= mlvl), roll the nearest level
   that can drop one and console.warn (nearestFallback, nearestMaxDelta). */
(function (root) {
  "use strict";
  var stats = { first: 0, repeat: 0, forced: 0, fallback: 0 };
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { var d = D().difficulty || {}; return d.bosses || null; }
  function st() { return root.ASHBOUND && root.ASHBOUND.state; }
  /* v87b TTPC-98: per difficulty. bossLoot = {difficultyId: {bossId: kills}} when cfg().perDifficulty; flat {bossId: kills} otherwise. */
  function perDiff() { var c = cfg(); return !!(c && c.perDifficulty); }
  function baseDiff() { var c = cfg() || {}; return c.baseDifficulty || "normal"; }
  function diffOf(p) { return (p && p.progress && p.progress.difficulty) || baseDiff(); }
  /* flat numeric entries move into the base difficulty (fill-missing, the larger count wins); buckets stay. Idempotent. */
  function nest(bl) {
    if (!bl || typeof bl !== "object") return {};
    var base = baseDiff(), flat = {}, has = false, k;
    for (k in bl) if (typeof bl[k] === "number") { flat[k] = bl[k]; has = true; }
    if (!has) return bl;
    var bucket = (bl[base] && typeof bl[base] === "object") ? bl[base] : {};
    for (k in flat) { if (!(bucket[k] >= flat[k])) bucket[k] = flat[k]; delete bl[k]; }
    bl[base] = bucket; return bl;
  }
  function root0(p) { if (!p) return null; p.progress = p.progress || {}; if (!p.progress.bossLoot || typeof p.progress.bossLoot !== "object") p.progress.bossLoot = {}; if (perDiff()) nest(p.progress.bossLoot); return p.progress.bossLoot; }
  function book(p, diff) {
    var r = root0(p); if (!r || !perDiff()) return r;
    var dk = diff || diffOf(p); if (!r[dk] || typeof r[dk] !== "object") r[dk] = {}; return r[dk];
  }
  function kills(p, id, diff) { var b = book(p, diff); return (b && b[id]) || 0; }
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
    return { first: first, id: id, rift: rift, diff: perDiff() ? diffOf(s.player) : null };
  }
  /* which grade the first-kill roll is forced to */
  function firstGrade(rng) {
    var g = (cfg() || {}).firstKillGrades || { unique: 0.6, set: 0.4 }, u = +g.unique || 0, t = u + (+g.set || 0);
    return (rng || Math.random)() * (t || 1) < u ? "unique" : "set";
  }
  function rollAt(ml, grade, rng) {
    var A = root.ASHBOUND;
    if (!A || typeof A.rollItem !== "function") return null;
    return A.rollItem(ml, 0, rng || Math.random, { boss: true, rarity: grade });
  }
  /* current level already failed; walk mlvl+d then mlvl-d until a unique or set lands */
  function nearestUS(mlvl, rng) {
    var c = cfg() || {}, cap = c.nearestMaxDelta == null ? 80 : +c.nearestMaxDelta;
    mlvl = Math.max(1, +mlvl || 1);
    var d, sides, i, lv, a, b, it;
    for (d = 1; d <= cap; d++) {
      sides = [mlvl + d];
      if (mlvl - d >= 1) sides.push(mlvl - d);
      for (i = 0; i < sides.length; i++) {
        lv = sides[i];
        a = firstGrade(rng);
        b = a === "unique" ? "set" : "unique";
        it = rollAt(lv, a, rng);
        if (!isUS(it)) it = rollAt(lv, b, rng);
        if (isUS(it)) return { it: it, mlvl: lv };
      }
    }
    return null;
  }
  function warn(msg) {
    if (typeof console !== "undefined" && console.warn) console.warn(msg);
  }
  /* roll the boss's first gear piece so it is a unique or a set; roll(rarity) = index.html le with that rarity */
  function forceRoll(roll, rng, opts) {
    var a = firstGrade(rng), b = a === "unique" ? "set" : "unique", it = roll(a);
    if (!isUS(it)) it = roll(b);
    if (!isUS(it) && (cfg() || {}).nearestFallback !== false) {
      var ml = opts && opts.mlvl != null ? opts.mlvl : (it && it.ilvl) || 1;
      var found = nearestUS(ml, rng);
      if (found) {
        stats.fallback++;
        warn("ABBossLoot: first-kill unique/set missing at mlvl " + ml + ", used nearest level " + found.mlvl);
        it = found.it;
      } else {
        warn("ABBossLoot: first-kill guarantee could not produce a unique or set at mlvl " + ml);
      }
    }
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
  /* saves from before v86: bosses already beaten count as looted (fill-missing, idempotent, no version bump).
     v87b perDifficulty: the seed and any old flat book go to baseDifficulty only; other difficulties start fresh. */
  function migrateSave(e) {
    var p = e && e.player; if (!p || !p.progress) return e;
    if (p.progress.bossLoot && typeof p.progress.bossLoot === "object") { if (perDiff()) nest(p.progress.bossLoot); return e; }
    var b = {}, c = cfg() || {}, bo = p.progress.bosses || {};
    if (c.seedFromProgress !== false) for (var k in bo) if (bo[k] === true) b[k] = 1;
    p.progress.bossLoot = perDiff() ? nest(b) : b;
    if (perDiff() && !p.progress.bossLoot[baseDiff()]) p.progress.bossLoot[baseDiff()] = {};
    return e;
  }
  /* r444 N-BossGuaranteedDrops; v95g Scott t2479u: first kill only. White Ash Mael separately keeps his Mythical unique on every kill. */
  function actBoss(m, pl) {
    var c = cfg();
    if (!c || !m || m.rank !== "boss" || !pl || pl.rift) return false;
    return (c.actBosses || ["veyra", "morra", "sallow", "mael"]).indexOf(pl.id) >= 0;
  }
  function isKind(it, kind) {
    if (!it || !it.slot) return false;
    var lp = root.ABLootPick;
    if (lp && lp.gearDisabled && lp.gearDisabled(it)) return false;
    if (kind === "unique") return !!it.uniqueId && !it.setId && !it.setItemId;
    return !it.uniqueId && !!(it.setId || it.setItemId);
  }
  function guaranteedKind(kind, ml, roll, rng) {
    var it = roll(ml, kind), c = cfg() || {};
    if (isKind(it, kind)) { it.actBossGuaranteed = kind; stats.forced++; return it; }
    var cap = c.nearestMaxDelta == null ? 80 : +c.nearestMaxDelta;
    for (var d = 1; d <= cap; d++) {
      var levels = [ml + d];
      if (ml - d >= 1) levels.push(ml - d);
      for (var j = 0; j < levels.length; j++) {
        it = roll(levels[j], kind);
        if (isKind(it, kind)) {
          stats.fallback++; stats.forced++;
          it.actBossGuaranteed = kind;
          warn("ABBossLoot: guaranteed " + kind + " missing at mlvl " + ml + ", used nearest level " + levels[j]);
          return it;
        }
      }
    }
    /* Last resort: only a level outside the configured search distance has one. */
    var defs = D()[kind === "unique" ? "uniques" : "setItems"] || [];
    var levels = defs.map(function (x) { return +x.qlvl || 1; }).filter(function (v, i, a) { return v > ml + cap && a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
    for (var k = 0; k < levels.length; k++) {
      it = roll(levels[k], kind);
      if (isKind(it, kind)) { stats.fallback++; stats.forced++; it.actBossGuaranteed = kind; return it; }
    }
    warn("ABBossLoot: no eligible " + kind + " for guaranteed act boss drop at mlvl " + ml);
    return null;
  }
  function actRewards(existing, ml, roll, rng) {
    var out = [];
    var myth = (existing || []).filter(function (x) { return x && x.maelGuaranteed && x.uniqueId; })[0];
    ["set", "unique"].forEach(function (kind) {
      if (kind === "unique" && myth) { myth.actBossGuaranteed = "unique"; return; }
      var it = guaranteedKind(kind, ml, roll, rng);
      if (it) out.push(it);
    });
    return out;
  }

  root.ABBossLoot = { actBoss: actBoss, actRewards: actRewards, isKind: isKind, cfg: cfg, book: book, kills: kills, nest: nest, diffOf: diffOf, perDifficulty: perDiff, plan: plan, firstGrade: firstGrade, forceRoll: forceRoll, nearestUS: nearestUS, repeatP: repeatP, migrateSave: migrateSave, isUS: isUS, stats: stats };
})(typeof window !== "undefined" ? window : self);
