/* r375 N-LoadingScreensTooBrief (Scott Dec 28 t2348u): "I almost never see loading screens anymore or they pretty
   much never stay up as long as they should."
   Entering the game (Continue, new hero, character select, imports), difficulty switches, respawn, waypoint travel and
   rift entry show #ab-load-screen (the boot splash look + the painted title kiln). The browser gets two animation frames
   to paint it, and only then does the WHOLE user action run. Doors, town exits, town portals / channels, rift floor
   portals and rift exits stay instant. Low-level transition functions stay synchronous.
   Only one transition can be pending: while the screen is up, further transition requests are ignored.
   The screen stays until the destination has been drawn and its art is ready, for at least minShowMs, and never longer
   than maxShowMs; a watchdog hides it even if animation frames stop. While it is up the game loop skips simulation
   (index.html Fn), so nothing acts.
   Automated runs (navigator.webdriver) keep the old synchronous behaviour so suites are not slowed; ?loadscreen=1 or
   window.__AB_LOADSCREEN_REAL forces the real behaviour (used by tests/r375_loading_screens.py). Settings: data/boot.json loadingScreen. */
(function (root) {
  "use strict";
  var cfg = { enabled: true, minShowMs: 1500, maxShowMs: 9000, paintFrames: 2, readyFrames: 2, artWaitMaxMs: 2500, fadeMs: 180 };
  var st = { active: false, phase: "idle", shownAt: 0, workAt: 0, doneAt: 0, hiddenAt: 0, job: null, running: false, log: [], frames: 0, label: "", ignored: 0, token: 0, watchdog: 0 };
  var el = null, kilnImg = null;

  function now() { return (root.performance && performance.now()) || Date.now(); }
  function param(name) { try { return new RegExp("(?:^|[?&])" + name + "=([^&]*)").exec(location.search || ""); } catch (e) { return null; } }
  function realForced() { var m = param("loadscreen"); if (m) return m[1] !== "0"; return !!root.__AB_LOADSCREEN_REAL; }
  function automated() { try { return !!(root.navigator && navigator.webdriver) && !realForced(); } catch (e) { return false; } }
  function syncMode() { if (cfg.enabled === false) return true; var m = param("loadscreen"); if (m && m[1] === "0") return true; return automated(); }

  fetch("data/boot.json").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    if (j && j.loadingScreen) for (var k in j.loadingScreen) cfg[k] = j.loadingScreen[k];
  }).catch(function () {});

  function kilnSrc() { var t = (root.ASHBOUND_DATA || {}).title; return (t && t.kiln && t.kiln.src) || "assets/title/kiln.webp"; }
  function ensureEl() {
    if (el || !root.document) return el;
    el = document.createElement("div");
    el.id = "ab-load-screen";
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = "position:fixed;inset:0;z-index:2147482000;background:#0b0806;display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:#e8c48a;font-family:'Iowan Old Style',Palatino,Georgia,serif;opacity:1;touch-action:none";
    var img = document.createElement("img");
    img.className = "ab-load-kiln"; img.alt = ""; img.draggable = false;
    img.style.cssText = "height:96px;width:auto;display:none;filter:drop-shadow(0 0 18px rgba(255,120,40,.35))";
    img.onload = function () { img.style.display = "block"; };
    img.onerror = function () { img.style.display = "none"; };
    var title = document.createElement("div");
    title.className = "ab-load-title";
    title.style.cssText = "font-size:34px;letter-spacing:.22em;text-indent:.22em;color:#f2b25c";
    title.textContent = "ASHBOUND";
    var msg = document.createElement("div");
    msg.className = "ab-load-msg";
    msg.style.cssText = "font-size:14px;letter-spacing:.12em;color:#b6a48f;font-family:system-ui,sans-serif";
    msg.textContent = "Loading\u2026";
    el.appendChild(img); el.appendChild(title); el.appendChild(msg);
    ["pointerdown", "pointerup", "click", "touchstart", "touchend", "mousedown"].forEach(function (t) {
      el.addEventListener(t, function (e) { e.preventDefault(); e.stopPropagation(); }, { passive: false });
    });
    document.body.appendChild(el);
    kilnImg = img;
    return el;
  }
  function show(label) {
    ensureEl();
    if (!el) return;
    if (kilnImg && !kilnImg.getAttribute("src")) kilnImg.src = kilnSrc();
    if (kilnImg && kilnImg.complete && kilnImg.naturalWidth > 0) kilnImg.style.display = "block";
    var m = el.querySelector(".ab-load-msg"); if (m) m.textContent = label || "Loading\u2026";
    el.style.transition = ""; el.style.opacity = "1"; el.style.display = "flex";
    st.active = true; st.shownAt = now(); st.label = label || "";
    st.log.push({ label: label || "", shownAt: Math.round(st.shownAt) });
    if (st.log.length > 40) st.log.shift();
  }
  function finish(why) {
    if (el) { el.style.display = "none"; el.style.transition = ""; el.style.opacity = "1"; }
    st.active = false; st.phase = "idle"; st.job = null; st.hiddenAt = now();
    if (st.watchdog) { clearTimeout(st.watchdog); st.watchdog = 0; }
    var L = st.log[st.log.length - 1]; if (L && L.hiddenAt == null) { L.hiddenAt = Math.round(st.hiddenAt); L.visibleMs = Math.round(st.hiddenAt - L.shownAt); L.why = why || st.why; }
  }
  function hide(tok) {
    if (tok !== st.token) return;
    st.phase = "fading";
    var fade = +cfg.fadeMs || 0;
    if (el) { el.style.transition = fade ? "opacity " + fade + "ms linear" : ""; el.style.opacity = "0"; }
    setTimeout(function () { if (tok === st.token) finish(st.why); }, fade + 20);
  }
  // Never let the overlay stick: whatever happens (a stalled animation frame, a hidden tab, an error), it is gone
  // maxShowMs + fade + 2.5 s after it appeared at the latest.
  function armWatchdog(tok) {
    if (st.watchdog) clearTimeout(st.watchdog);
    var lim = (+cfg.maxShowMs || 9000) + (+cfg.fadeMs || 0) + 2500;
    st.watchdog = setTimeout(function () {
      if (tok !== st.token || !st.active) return;
      var job = st.job; st.job = null;
      if (job && !st.running) { st.running = true; try { job.fn(); } catch (e) { setTimeout(function () { throw e; }, 0); } st.running = false; }
      st.why = "watchdog"; finish("watchdog");
    }, lim);
  }

  function artReady() {
    // Hero / enemy frame loaders report "pending" as a sticky flag from their last draw (it stays true in town),
    // so readiness = the destination has been drawn for a few frames and its zone art set is loaded (capped by artWaitMaxMs).
    try {
      var A = root.ASHBOUND, w = A && A.state && A.state.world;
      if (w && root.ABZoneGfx && ABZoneGfx.stats) { var s = ABZoneGfx.stats(); if (s && s.ready && s.set && s.ready.indexOf(s.set) < 0 && now() - st.workAt < (+cfg.artWaitMaxMs || 2500)) return false; }
    } catch (e) {}
    return true;
  }
  function afterWork(tok) {
    if (tok !== st.token) return;
    st.phase = "waiting";
    st.frames = 0;
    var ended = false;
    function check() {
      if (ended || tok !== st.token || st.phase !== "waiting") return;
      var t = now(), minOk = t - st.shownAt >= (+cfg.minShowMs || 0);
      var timeout = t - st.shownAt >= (+cfg.maxShowMs || 9000);
      st.frames++;
      var drawn = st.frames >= (+cfg.readyFrames || 2) + 1; // frames that ran after the work: the destination has been drawn
      if (timeout || (minOk && drawn && artReady())) { ended = true; st.why = timeout ? "timeout" : "ready"; st.doneAt = t; hide(tok); return; }
      requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
    // timer fallback: keeps polling if animation frames stop (background tab, stalled compositor)
    (function timer() { setTimeout(function () { if (ended || tok !== st.token || st.phase !== "waiting") return; check(); timer(); }, 120); })();
  }
  function runJob(tok) {
    var left = +cfg.paintFrames || 2;
    var started = false;
    function go() {
      if (started || tok !== st.token) return;
      started = true;
      var job = st.job; st.job = null;
      if (!job) { st.why = "empty"; hide(tok); return; }
      st.phase = "working";
      st.running = true; st.workAt = now();
      var L = st.log[st.log.length - 1]; if (L) L.workAt = Math.round(st.workAt);
      try { job.fn(); } catch (e) { L && (L.error = String(e && e.message || e)); setTimeout(function () { throw e; }, 0); }
      st.running = false;
      afterWork(tok);
    }
    function step() {
      if (started || tok !== st.token) return;
      if (left-- > 0) { requestAnimationFrame(step); return; }
      // one more task turn so the frame that drew the overlay is actually on screen
      setTimeout(go, 0);
    }
    requestAnimationFrame(step);
    // if animation frames never come, run the action anyway shortly after
    setTimeout(go, 400);
  }

  /* Defer a WHOLE user action. Returns true when the caller must return without doing the work:
       - the action was scheduled behind the loading screen, or
       - another transition is already pending (the duplicate is ignored).
     Returns false when the caller should run the work now, synchronously: automated runs, loading screen disabled,
     or the call happens inside an action that is already running behind the screen. */
  function later(fn, label) {
    if (typeof fn !== "function") return false;
    if (st.running || syncMode()) return false;
    if (st.active) { st.ignored++; var L = st.log[st.log.length - 1]; if (L) L.ignored = (L.ignored || 0) + 1; return true; }
    st.token++;
    st.job = { fn: fn, label: label };
    show(label);
    st.phase = "painting";
    armWatchdog(st.token);
    runJob(st.token);
    return true;
  }

  // Prepare the overlay and its painted kiln before the first transition, while the overlay is still hidden.
  function prepare() {
    if (syncMode() || !root.document || !document.body) return;
    ensureEl();
    if (kilnImg && !kilnImg.getAttribute("src")) kilnImg.src = kilnSrc();
  }
  function prepareLater() { setTimeout(prepare, 0); }
  if (root.document) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", prepareLater, { once: true });
    else prepareLater();
  }

  root.ABLoadScreen = {
    later: later,
    defer: later, // old name; same one-at-a-time behaviour
    active: function () { return st.active; },
    busy: function () { return st.active && !st.running; },
    syncMode: syncMode,
    cfg: cfg,
    stats: function () { return { active: st.active, phase: st.phase, pending: st.job ? 1 : 0, ignored: st.ignored, sync: syncMode(), log: st.log.slice() }; }
  };
})(typeof window !== "undefined" ? window : this);
