/* r450 N-PoisonFreeze: lightweight in-game watchdog. Measures each animation frame (simulation + draw) and each direct simulation step; a step over slowMs is logged
   (console warning plus a small ring buffer at ABFreezeWatch.log) with monster/loot counts and the poison/save guard
   counters. It never stops or changes the game. ABFreezeWatch.report() returns the log. */
(function (root) {
  "use strict";
  var SLOW_MS = 1000, MAX_LOG = 20, installed = false;
  var log = [], stats = { steps: 0, slow: 0, maxMs: 0 };
  function now() { return root.performance && performance.now ? performance.now() : Date.now(); }
  function snapshot(s) {
    var out = {};
    try {
      var w = s && s.world;
      out.mons = w && w.monsters ? w.monsters.length : 0;
      out.loots = w && w.loots ? w.loots.length : 0;
      out.zone = w ? (w.id || w.name) : null;
      if (root.ABPoison && ABPoison.guardStats) out.poisonGuards = JSON.parse(JSON.stringify(ABPoison.guardStats));
      if (root.ABSaveStore && ABSaveStore.health) out.save = ABSaveStore.health();
    } catch (e) {}
    return out;
  }
  function note(ms, s) {
    stats.steps++;
    if (ms > stats.maxMs) stats.maxMs = ms;
    if (!(ms > SLOW_MS)) return;
    stats.slow++;
    var entry = { at: Date.now(), ms: Math.round(ms), info: snapshot(s) };
    log.push(entry); if (log.length > MAX_LOG) log.shift();
    try { if (root.console && console.warn) console.warn("ABFreezeWatch: slow step " + entry.ms + " ms", entry.info); } catch (e) {}
  }
  function install() {
    if (installed) return true;
    var A = root.ASHBOUND;
    if (!A || typeof A.step !== "function") return false;
    var orig = A.step;
    A.step = function () {
      var t0 = now();
      try { return orig.apply(this, arguments); }
      finally { try { note(now() - t0, A.state); } catch (e) {} }
    };
    installed = true;
    return true;
  }
  /* The real-time loop calls the step function directly, so also time every animation-frame callback (simulation + draw). */
  if (typeof root.requestAnimationFrame === "function") {
    var raf = root.requestAnimationFrame.bind(root);
    root.requestAnimationFrame = function (cb) {
      if (typeof cb !== "function") return raf(cb);
      return raf(function (ts) {
        var t0 = now();
        try { return cb(ts); }
        finally { try { var A = root.ASHBOUND; note(now() - t0, A && A.state); } catch (e) {} }
      });
    };
  }
  if (!install() && root.document) {
    var tries = 0, iv = setInterval(function () { if (install() || ++tries > 200) clearInterval(iv); }, 250);
    root.document.addEventListener("DOMContentLoaded", install);
  }
  root.ABFreezeWatch = { install: install, log: log, stats: stats, slowMs: function (v) { if (v > 0) SLOW_MS = v; return SLOW_MS; },
    report: function () { return { stats: JSON.parse(JSON.stringify(stats)), log: log.slice() }; } };
})(typeof window !== "undefined" ? window : self);
