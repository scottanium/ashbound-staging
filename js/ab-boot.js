/* v92p boot splash + update gate (Scott Dec 14: after an update, or opening the game after a while, the old UI skins showed
   first and then the new ones; cold-start HUD sizes differed from after a resume).
   1. Splash: #ab-boot-splash is in index.html from the first byte, so nothing unskinned is ever painted. It lifts only when
      the data files are in, the UI skins are on (html.hs, html.ua-ready, html.rk, dodge art), fonts are ready, the title or
      game screen exists, and the HUD layout has settled (HUD editor pass + arc layout done, boxes unchanged for settleFrames).
      splash.maxWaitMs caps the wait so the game can never hang on the splash.
   2. Update: the service worker is registered with updateViaCache 'none'. When this page is controlled by a worker and a new
      one is installing, the splash says "Updating…" and waits for it to activate; if the new worker precached a different
      VERSION than the one this page runs, the page reloads once (sessionStorage guard, update.reloadGuardMs) into the new
      version, still behind the splash. Settings and text: data/boot.json. */
(function () {
  "use strict";
  var DEF = {
    splash: { enabled: true, maxWaitMs: 12000, minShowMs: 1500, fadeMs: 160, settleFrames: 2, title: "ASHBOUND", loadingText: "Loading\u2026", updatingText: "Updating\u2026" },
    update: { enabled: true, checkTimeoutMs: 2500, activateTimeoutMs: 8000, reloadGuardMs: 20000, lateCheckMs: 15000 },
    hudLayout: { measureUntransformed: true }
  };
  var cfg = JSON.parse(JSON.stringify(DEF));
  window.ABBootData = cfg;
  var st = { t0: performance.now(), lifted: false, why: "", updating: false, reloaded: false, updateChecked: false, waits: {} };
  var splash = document.getElementById("ab-boot-splash");
  var GUARD = "ab-boot-reloaded";
  // v92p: remember a controller change from the very start (a late update check can run after the new worker already activated).
  try { if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("controllerchange", function () { st.ctrlChanged = true; }); } catch (e) {}
  function now() { return performance.now(); }
  function setText(t) { var el = splash && splash.querySelector(".ab-boot-msg"); if (el && el.textContent !== t) el.textContent = t; }
  function lift(why) {
    if (st.lifted) return;
    st.lifted = true; st.why = why; st.liftAt = Math.round(now() - st.t0);
    if (!splash) return;
    var fade = +cfg.splash.fadeMs || 0;
    splash.style.transition = fade ? "opacity " + fade + "ms linear" : "";
    splash.style.opacity = "0";
    splash.style.pointerEvents = "none";
    setTimeout(function () { splash.hidden = true; splash.style.display = "none"; }, fade + 20);
  }
  if (!splash || cfg.splash.enabled === false) { if (splash) { splash.hidden = true; } }

  // ---- data/boot.json (small, fetched early; defaults above if it fails) ----
  var cfgReady = fetch("data/boot.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    if (j) ["splash", "update", "hudLayout"].forEach(function (k) { if (j[k]) for (var f in j[k]) cfg[k][f] = j[k][f]; });
    var t = splash && splash.querySelector(".ab-boot-title"); if (t && cfg.splash.title) t.textContent = cfg.splash.title;
    if (!st.updating) setText(cfg.splash.loadingText);
  }).catch(function () {});

  // ---- update gate ----
  function guardRecent() {
    try { var t = +sessionStorage.getItem(GUARD) || 0; return t && Date.now() - t < (+cfg.update.reloadGuardMs || 20000); } catch (e) { return false; }
  }
  function cachedVersion() {
    if (!window.caches) return Promise.resolve(null);
    return caches.keys().then(function (keys) {
      var C = window.ASHBOUND_CONFIG || {}, fam = C.STAGING ? "ashbound-staging-" : "ashbound-pages-";
      var mine = keys.filter(function (k) { return k.indexOf(fam) === 0; });
      return mine.length ? mine[0].slice(fam.length) : null;
    }).catch(function () { return null; });
  }
  function reloadOnce() {
    if (guardRecent()) return false; // already reloaded for an update a moment ago: never loop
    try { sessionStorage.setItem(GUARD, String(Date.now())); } catch (e) {}
    st.reloaded = true;
    location.reload();
    return true;
  }
  function updating(on) { st.updating = on; setText(on ? cfg.splash.updatingText : cfg.splash.loadingText); if (splash) splash.classList.toggle("ab-boot-updating", on); }
  function waitFor(worker, ms) {
    return new Promise(function (res) {
      var done = false, to = setTimeout(function () { if (!done) { done = true; res(false); } }, ms);
      function chk() { if (worker.state === "activated" || worker.state === "redundant") { if (!done) { done = true; clearTimeout(to); res(worker.state === "activated"); } } }
      worker.addEventListener("statechange", chk); chk();
    });
  }
  function updateGate() {
    if (!("serviceWorker" in navigator) || cfg.update.enabled === false) { st.updateChecked = true; return Promise.resolve(); }
    var sw = navigator.serviceWorker;
    var regP = sw.register("./sw.js", { scope: "./", updateViaCache: "none" }).catch(function () { return null; });
    // v92p: on a repeat visit the browser's register() can take seconds; don't hold the splash for it. After checkTimeoutMs the
    // gate reports "checked" and the registration result is handled as a late check (late = true).
    var timedOut = false;
    var gate = regP.then(function (reg) { return checkReg(reg, timedOut); }).then(function () { st.updateChecked = true; }, function () { st.updateChecked = true; });
    return new Promise(function (res) {
      gate.then(res, res);
      setTimeout(function () { if (!st.updateChecked) { timedOut = true; st.updateChecked = true; res(); } }, +cfg.update.checkTimeoutMs || 800);
    });
  }
  function checkReg(reg, late) {
    {
      var sw = navigator.serviceWorker;
      if (!reg) return;
      var hadController = !!sw.controller;
      var found = reg.installing || reg.waiting;
      if (late && hadController) return lateUpdate(reg, found);
      // v92p: also when the registration itself was slow: keep watching in the background (the late path only acts if the
      // page runs an older VERSION than the new worker's cache).
      if (hadController && !late) setTimeout(function () { if (!st.lateStarted) lateUpdate(reg, reg.installing || reg.waiting); }, 0);
      if (found || !hadController) {
        return decide(reg, hadController, found);
      }
      // ask the browser to look for a new sw.js now; give it checkTimeoutMs to show up
      // A slow check (the browser can take seconds to fetch sw.js) must not hold the splash: after checkTimeoutMs the splash may
      // lift, and the check continues in the background (late check, up to lateCheckMs) - see lateUpdate().
      var upd = reg.update().catch(function () {});
      var slow = false;
      upd.then(function () { if (slow) lateUpdate(reg); });
      if (late) { slow = true; }
      return new Promise(function (res) {
        var fin = false;
        function done() { if (fin) return; fin = true; res(); }
        reg.addEventListener("updatefound", function () { setTimeout(done, 0); });
        upd.then(function () { setTimeout(done, 50); });
        setTimeout(function () { slow = true; done(); }, +cfg.update.checkTimeoutMs || 800);
      }).then(function () { return decide(reg, hadController, reg.installing || reg.waiting); });
    }
  }
  function lateUpdate(reg, worker) {
    worker = worker || reg.installing || reg.waiting;
    if (st.lateStarted) return;
    st.lateStarted = true;
    var t0 = now();
    // v92p: the new worker can finish activating before this poll runs (updatefound is not replayed to late listeners).
    // controllerchange is watched from the very start (see above), so a finished update is not missed.
    var changed = false;
    (function poll() {
      worker = reg.installing || reg.waiting;
      if (!worker && st.ctrlChanged && !changed) {
        // already activated: compare the cache VERSION with this page's VERSION
        changed = true;
        var A0 = window.ASHBOUND, m0 = A0 && A0.state && A0.state.mode;
        if (!A0 || !A0.state || m0 !== "title" || A0.state.ui.panel) { if (now() - t0 < (+cfg.update.lateCheckMs || 15000)) { changed = false; setTimeout(poll, 250); } return; }
        st.late = true;
        cachedVersion().then(function (v) {
          var mine = (window.ASHBOUND_CONFIG || {}).VERSION || null;
          if (!(v && mine && v !== mine)) { st.lateSame = true; return; }
          st.newVersion = v; st.pageVersion = mine;
          if (splash) { splash.hidden = false; splash.style.display = "flex"; splash.style.opacity = "1"; splash.style.pointerEvents = "auto"; }
          updating(true);
          setTimeout(function () { if (!reloadOnce()) { updating(false); st.lifted = false; lift("late-guard"); } }, 300);
        });
        return;
      }
      if (!worker) { if (now() - t0 < (+cfg.update.lateCheckMs || 15000)) setTimeout(poll, 150); return; }
      var A = window.ASHBOUND, m = A && A.state && A.state.mode;
      var busy = !A || !A.state || m !== "title" || A.state.ui.panel;
      if (busy) { if (now() - t0 < (+cfg.update.lateCheckMs || 15000)) setTimeout(poll, 250); return; } // never reload out of a game in progress
      st.late = true;
      // Already running the newest files (the worker revalidates past the HTTP cache): nothing to reload, don't cover the title again.
      cachedVersion().then(function (v) {
        var mine = (window.ASHBOUND_CONFIG || {}).VERSION || null;
        if (worker.state !== "activated" && worker.state !== "redundant") { worker.addEventListener("statechange", function () { if (worker.state === "activated" || worker.state === "redundant") poll(); }); return; }
        if (!(v && mine && v !== mine)) { st.lateSame = true; return; }
        lateShow(reg, worker);
      });
    })();
  }
  function lateShow(reg, worker) {
      if (splash) { splash.hidden = false; splash.style.display = "flex"; splash.style.opacity = "1"; splash.style.pointerEvents = "auto"; }
      Promise.resolve(decide(reg, true, worker)).then(function () { if (splash && !st.reloaded) { st.lifted = false; lift("late-same"); } });
  }
  function decide(reg, hadController, worker) {
    if (!worker || !hadController) return; // first install: nothing old to replace
    updating(true);
    return waitFor(worker, +cfg.update.activateTimeoutMs || 8000).then(function () {
      return cachedVersion();
    }).then(function (v) {
      var mine = (window.ASHBOUND_CONFIG || {}).VERSION || null;
      st.newVersion = v; st.pageVersion = mine;
      if (v && mine && v !== mine) { if (reloadOnce()) return new Promise(function () {}); }
      updating(false);
    });
  }

  // ---- readiness ----
  var dataReady = false;
  function watchData() {
    if (window.ASHBOUND_DATA_READY) window.ASHBOUND_DATA_READY.then(function () { dataReady = true; }, function () { dataReady = true; });
    else setTimeout(watchData, 20);
  }
  watchData();
  function skinsReady() {
    var h = document.documentElement.classList;
    if (!dataReady) return false;
    var D = window.ASHBOUND_DATA || {};
    if (D.hudskin && D.hudskin.enabled !== false && !h.contains("hs")) return false;
    if (D.hudskin && D.hudskin.dodge && D.hudskin.dodge.art && !h.contains("hs-dodge-art") && !(window.ABHudSkin && ABHudSkin.stats && ABHudSkin.stats.dodgeArt === "failed")) return false;
    if (window.ABUiArt && !ABUiArt.ready() && !ABUiArt.failed()) return false;
    if (window.ABUiArt && ABUiArt.ready() && !h.contains("ua-ready")) return false;
    if (h.contains("ua-ready") && window.ABReskin && !ABReskin.on()) return false;
    if (!window.ABUiArt && !h.contains("ua-ready")) return false;
    // r375: on the title screen also wait for the painted title kiln, so the title never appears with the old pixel kiln.
    if (window.ABTitleArt && ABTitleArt.settled && !ABTitleArt.settled()) return false;
    return true;
  }
  var fontsReady = !(document.fonts && document.fonts.ready);
  if (!fontsReady) document.fonts.ready.then(function () { fontsReady = true; });
  function screenReady() {
    var A = window.ASHBOUND;
    if (!A || !A.state) return false;
    var m = A.state.mode;
    if (m === "title") return !!document.querySelector("#screen-title");
    return !!document.querySelector("#hud");
  }
  var lastSig = "", sameCount = 0;
  function hudSig() {
    var ids = ["#btn-attack", "#skill-0", "#skill-1", "#skill-2", "#skill-3", "#skill-ult", "#ab-dodge", "#joystick", "#btn-portal", "#btn-panel-gear", "#btn-panel-stats", "#btn-panel-menu", "#btn-panel-skills", "#btn-panel-journal", "#life-orb", "#mana-orb", "#flask-life", "#minimap", "#quest-track"];
    var out = [], ed = window.ABHudEdit;
    for (var i = 0; i < ids.length; i++) {
      var e = document.querySelector(ids[i]); if (!e) continue;
      var r = e.getBoundingClientRect();
      out.push(Math.round(r.left) + "," + Math.round(r.top) + "," + Math.round(r.width) + "," + Math.round(r.height) + "," + (e.style.scale || "") + "," + (e.getAttribute("style") || "").length);
    }
    return out.join(";") + "|" + innerWidth + "x" + innerHeight;
  }
  function layoutSettled() {
    if (!window.ABHudEdit || !window.ABHudArc) return false;
    var sig = hudSig();
    if (sig === lastSig) sameCount++; else { sameCount = 0; lastSig = sig; }
    return sameCount >= (+cfg.splash.settleFrames || 2);
  }

  // v92p: the settings fetch can stall while a new service worker precaches; start the update gate after at most 400 ms with defaults.
  var cfgWait = Promise.race([cfgReady, new Promise(function (res) { setTimeout(res, 400); })]);
  var updateP = cfgWait.then(updateGate);
  function tick() {
    if (st.lifted) return;
    var el = now() - st.t0;
    if (splash && cfg.splash.enabled === false) { lift("disabled"); return; }
    if (el > (+cfg.splash.maxWaitMs || 6000)) { lift("timeout"); return; }
    var minShow = (+cfg.splash.minShowMs || 0);
    try { if (navigator.webdriver && !/(?:^|[?&])loadscreen=1(?:&|$)/.test(location.search || "") && !window.__AB_LOADSCREEN_REAL) minShow = 0; } catch (eW) {}
    var ok = st.updateChecked && skinsReady() && fontsReady && screenReady() && layoutSettled() && el >= minShow;
    st.waits = { update: st.updateChecked, skins: skinsReady(), fonts: fontsReady, screen: screenReady(), layout: sameCount };
    if (ok) { lift("ready"); return; }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  window.ABBoot = { stats: function () { return { lifted: st.lifted, why: st.why, liftAt: st.liftAt, updating: st.updating, reloaded: st.reloaded, newVersion: st.newVersion, pageVersion: st.pageVersion, waits: st.waits }; }, cfg: cfg };
})();
