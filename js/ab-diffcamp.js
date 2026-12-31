/* v94a per-difficulty campaign progress (Scott t1907u-t1908u): Normal (Banked Fire), Kindled and White Ash each keep their own
   campaign, so every difficulty can be replayed from Act 1 on its own.
   The live campaign state stays where every reader already looks (player.progress.waypoints / wps / bosses / bossDefeated / sides / claimed,
   player.progress.seen.entered and the seen warn_* flags). player.diffProgress = { normal: snap, kindled: snap, whiteash: snap } holds the
   saved copy of each difficulty; the current difficulty's live state is copied into its slot on every save (ABSave.toDTO) and on every switch.
   player.diffUnlocks = { kindled, whiteash } keeps difficulty unlocks character-wide: once open, switching never re-locks a difficulty.
   Migration (SAVE_VERSION stays 9, fill-missing, nothing deleted): a save without diffProgress gets its flat progress copied into "normal",
   and also into its current difficulty when that is Kindled or White Ash (its active progress is kept as it is).
   Switch (Waypoint panel difficulty buttons -> index.html gm): save outgoing, load incoming (fresh Act 1 start the first time), go to that
   difficulty's Act 1 town, keep the Waypoint panel open and refresh it. */
(function (root) {
  "use strict";
  var DIFFS = ["normal", "kindled", "whiteash"];
  var START_WP = { hearthveil: true, cinderwood: true };
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function curOf(p) { var d = p && p.progress && p.progress.difficulty; return DIFFS.indexOf(d) >= 0 ? d : "normal"; }
  function groundsId() { var g = (root.ASHBOUND_DATA || {}).testGrounds || {}; return g.id || "test_grounds"; }

  function fresh() {
    return { waypoints: clone(START_WP), wps: { hearthveil: true }, bosses: { veyra: false, morra: false, sallow: false, mael: false },
      bossDefeated: false, sides: {}, claimed: {}, entered: {}, warns: {} };
  }
  function capture(p) {
    var pr = (p && p.progress) || {}, seen = pr.seen || {}, warns = {}, k;
    for (k in seen) if (k.indexOf("warn_") === 0) warns[k] = seen[k];
    return { waypoints: clone(isObj(pr.waypoints) ? pr.waypoints : START_WP), wps: clone(isObj(pr.wps) ? pr.wps : { hearthveil: true }),
      bosses: clone(isObj(pr.bosses) ? pr.bosses : { veyra: !!pr.bossDefeated }), bossDefeated: !!pr.bossDefeated,
      sides: clone(isObj(pr.sides) ? pr.sides : {}), claimed: clone(isObj(pr.claimed) ? pr.claimed : {}),
      entered: clone(isObj(seen.entered) ? seen.entered : {}), warns: warns };
  }
  function apply(p, snap) {
    var pr = p.progress = p.progress || {}, s = isObj(snap) ? snap : fresh(), seen = pr.seen = isObj(pr.seen) ? pr.seen : {}, k;
    var gid = groundsId();
    pr.waypoints = clone(isObj(s.waypoints) ? s.waypoints : START_WP);
    pr.waypoints.hearthveil = true; pr.waypoints.cinderwood = true;
    pr.wps = clone(isObj(s.wps) ? s.wps : { hearthveil: true });
    pr.wps.hearthveil = true;
    if (pr.wps[gid] || pr.waypoints[gid]) { pr.wps[gid] = true; pr.waypoints[gid] = true; }
    pr.bosses = clone(isObj(s.bosses) ? s.bosses : {});
    ["veyra", "morra", "sallow", "mael"].forEach(function (b) { if (pr.bosses[b] == null) pr.bosses[b] = false; });
    pr.bossDefeated = !!s.bossDefeated;
    if (pr.bossDefeated) pr.bosses.veyra = true;
    pr.sides = clone(isObj(s.sides) ? s.sides : {});
    pr.claimed = clone(isObj(s.claimed) ? s.claimed : {});
    seen.entered = clone(isObj(s.entered) ? s.entered : {});
    for (k in seen) if (k.indexOf("warn_") === 0) delete seen[k];
    if (isObj(s.warns)) for (k in s.warns) seen[k] = s.warns[k];
    if (root.ABZones && ABZones.grantGrounds) ABZones.grantGrounds(p);
    return pr;
  }

  /* difficulty unlocks: union of the stored flags, the live bosses and every saved difficulty's bosses. Only ever grows. */
  function refreshUnlocks(p) {
    if (!p) return null;
    var u = isObj(p.diffUnlocks) ? p.diffUnlocks : (p.diffUnlocks = {});
    var books = [p.progress && p.progress.bosses], dp = p.diffProgress, i;
    if (isObj(dp)) for (i = 0; i < DIFFS.length; i++) if (isObj(dp[DIFFS[i]])) books.push(dp[DIFFS[i]].bosses);
    if (p.progress && p.progress.bossDefeated) u.kindled = true;
    for (i = 0; i < books.length; i++) {
      var b = books[i]; if (!isObj(b)) continue;
      if (b.veyra) u.kindled = true;
      if (b.morra) u.whiteash = true;
    }
    if (u.kindled == null) u.kindled = false;
    if (u.whiteash == null) u.whiteash = false;
    return u;
  }
  function unlockAfterFinal(p) {
    if (!p) return;
    var u = refreshUnlocks(p), c = curOf(p);
    if (c === "normal") u.kindled = true;
    else if (c === "kindled") u.whiteash = true;
  }
  function unlocked(p, id) {
    if (id === "normal") return true;
    var u = refreshUnlocks(p) || {};
    return !!u[id];
  }

  function ensureMap(p) {
    if (!p) return null;
    var cur = curOf(p);
    if (!isObj(p.diffProgress)) {
      var snap = capture(p);
      p.diffProgress = { normal: clone(snap) };
      if (cur !== "normal") p.diffProgress[cur] = clone(snap);
      p.diffProgressFrom = cur;
    }
    p.diffProgress[cur] = capture(p);
    refreshUnlocks(p);
    return p.diffProgress;
  }
  function migrateSave(e) {
    var p = e && e.player; if (!p) return e;
    p.progress = p.progress || {};
    ensureMap(p);
    return e;
  }
  /* called by ABSave.toDTO before snapshotting: keep the current difficulty's slot current */
  function syncForSave(p) { if (p && p.progress) ensureMap(p); return p; }

  function townFor(p) { return "hearthveil"; }

  /* state = game state (index.html o). Returns the toast result, or null when the id is unknown. */
  function switchTo(state, id, hooks) {
    hooks = hooks || {};
    var p = state && state.player; if (!p) return null;
    p.progress = p.progress || {};
    if (DIFFS.indexOf(id) < 0) return null;
    ensureMap(p);
    var from = curOf(p);
    if (id === from) return { same: true };
    p.diffProgress[from] = capture(p);
    var freshStart = !isObj(p.diffProgress[id]);
    p.progress.difficulty = id;
    apply(p, freshStart ? fresh() : p.diffProgress[id]);
    p.diffProgress[id] = capture(p);
    refreshUnlocks(p);
    // stale cross-difficulty state: open town portal, kept zones
    p.tp = null;
    if (root.ABZoneKeep && ABZoneKeep.clear) ABZoneKeep.clear();
    if (hooks.goTown) hooks.goTown(townFor(p));
    p.diffProgress[id] = capture(p);
    return { from: from, to: id, fresh: freshStart };
  }

  root.ABDiffCamp = { DIFFS: DIFFS, fresh: fresh, capture: capture, apply: apply, ensureMap: ensureMap, migrateSave: migrateSave,
    syncForSave: syncForSave, refreshUnlocks: refreshUnlocks, unlockAfterFinal: unlockAfterFinal, unlocked: unlocked, switchTo: switchTo, curOf: curOf };
})(typeof window !== "undefined" ? window : self);
