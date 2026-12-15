/* v92r1: viewport watcher (Scott pt1680u-pt1684u, brown strip across the bottom on some iPhone Home Screen launches).
   iOS 26 Home Screen web apps sometimes start with the page 62 px short (WebKit bug 323403) and a stale top safe-area inset
   (portrait status bar, 62 px, while in landscape), and do not always send a resize when that settles. Everything that sizes
   itself (safe-area insets, HUD arc, HUD editor layout, quest tracker, canvas) only re-measured on resize, so it kept the
   wrong numbers until an app switch made iOS fire one.
   This file:
   1. re-measures at boot, when the splash lifts, on resize / visualViewport resize / orientationchange / pageshow /
      visibilitychange (visible), plus a settle schedule after each (data/boot.json viewport.settleMs), and re-runs the same
      relayout a real resize does (safe-area refresh + a resize event) whenever the size or insets changed;
   2. if a Home Screen launch is still short, rewrites the viewport meta tag once and back (clears it per WebKit bug 322083);
   3. if it is still short after that, stretches the game to the screen height (viewport.fill), but only if the bottom strip
      can really be touched (hit test), else leaves the layout as is;
   4. caps the top safe-area inset in landscape (viewport.landscapeTopCap): a 62 px portrait status-bar inset in landscape is the bug.
   Knobs: data/boot.json "viewport". ABViewport.stats() for tests. */
(function (root) {
  "use strict";
  var DEF = {
    enabled: true,
    settleMs: [0, 60, 160, 350, 700, 1200, 2000, 3200, 5000],
    splashPollMs: 120,
    landscapeTopCap: 24,
    nudge: { enabled: true, standaloneOnly: true, minGapPx: 8, maxTries: 2, restoreMs: 80, content: "" },
    fill: { enabled: true, standaloneOnly: true, minGapPx: 8, maxGapPx: 120, hitTest: true, afterMs: 700 },
    log: 16
  };
  var st = { relayouts: 0, checks: 0, nudges: 0, fill: 0, fillH: 0, fillBlocked: "", lastSig: "", log: [], dispatching: false, timers: [], reasons: {} };
  function cfg() {
    var d = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.boot && root.ASHBOUND_DATA.boot.viewport) || null, o = {}, k;
    for (k in DEF) o[k] = DEF[k];
    if (d) for (k in d) {
      if (d[k] && typeof d[k] === "object" && !Array.isArray(d[k]) && DEF[k] && typeof DEF[k] === "object" && !Array.isArray(DEF[k])) {
        var m = {}, f; for (f in DEF[k]) m[f] = DEF[k][f]; for (f in d[k]) m[f] = d[k][f]; o[k] = m;
      } else o[k] = d[k];
    }
    return o;
  }
  function now() { return (root.performance && performance.now) ? Math.round(performance.now()) : Date.now(); }
  function note(s) { st.log.push(now() + " " + s); var n = +cfg().log || 16; while (st.log.length > n) st.log.shift(); }
  function standalone() {
    try { if (root.navigator.standalone === true) return true; } catch (e) {}
    try { return !!(root.matchMedia && (matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches)); } catch (e) { return false; }
  }
  function touch() { return (root.navigator.maxTouchPoints || 0) > 0 || ("ontouchstart" in root); }
  function landscape() { return root.innerWidth > root.innerHeight; }
  /* screen size in the current orientation (iOS screen.width/height never swap) */
  function screenWH() {
    var s = root.screen || {}, a = +s.width || 0, b = +s.height || 0, lo = Math.min(a, b), hi = Math.max(a, b);
    return landscape() ? { w: hi, h: lo } : { w: lo, h: hi };
  }
  /* how much shorter the page is than the screen, when the width matches (a Home Screen app owns the whole screen) */
  function gap() {
    var S = screenWH(); if (!S.h) return 0;
    if (Math.abs(S.w - root.innerWidth) > 2) return 0;
    return Math.max(0, S.h - root.innerHeight);
  }
  function eligible(c) { return touch() && (!c.standaloneOnly || standalone()); }
  function vv() { var v = root.visualViewport; return v ? Math.round(v.width) + "x" + Math.round(v.height) : "-"; }
  function env() { try { return root.ABSafeArea && ABSafeArea.envInsets ? ABSafeArea.envInsets() : null; } catch (e) { return null; } }
  function appRect() { var a = root.document.getElementById("app"); if (!a) return null; var r = a.getBoundingClientRect(); return Math.round(r.width) + "x" + Math.round(r.height); }
  function sig() {
    var e = env() || {};
    return [root.innerWidth, root.innerHeight, vv(), appRect(), e.left, e.right, e.top, e.bottom, st.fill ? st.fillH : 0].join("|");
  }

  /* ---- the relayout a real resize does ---- */
  function relayout(why) {
    st.relayouts++; st.lastSig = sig(); note("relayout " + why + " " + st.lastSig);
    try { if (root.ABSafeArea && ABSafeArea.refresh) ABSafeArea.refresh(); } catch (e) {}
    st.dispatching = true;
    try { var ev = new Event("resize"); ev.__ab = true; root.dispatchEvent(ev); } catch (e) {}
    st.dispatching = false;
  }

  /* ---- 2. viewport meta rewrite ---- */
  function nudge(why) {
    var c = cfg().nudge || {}, m = root.document.querySelector('meta[name="viewport"]');
    if (!m || c.enabled === false || !eligible(c) || st.nudgeTries >= (+c.maxTries || 0)) return false;
    var orig = m.getAttribute("content") || "";
    var alt = c.content || (orig.indexOf("viewport-fit=cover") >= 0 ? orig.replace("viewport-fit=cover", "viewport-fit=auto") : orig + ", viewport-fit=cover");
    st.nudgeTries = (st.nudgeTries || 0) + 1; st.nudges++; note("nudge " + why + " gap " + gap());
    m.setAttribute("content", alt);
    root.setTimeout(function () { m.setAttribute("content", orig); }, +c.restoreMs || 80);
    return true;
  }

  /* ---- 3. stretch to the screen height ---- */
  function setFill(h) {
    var de = root.document.documentElement;
    if (h > 0) { de.style.setProperty("--ab-fill-h", h + "px"); de.classList.add("ab-vp-fill"); st.fill = 1; st.fillH = h; }
    else { de.classList.remove("ab-vp-fill"); de.style.removeProperty("--ab-fill-h"); st.fill = 0; st.fillH = 0; }
  }
  function hitOk(h) {
    var x = Math.round(root.innerWidth / 2), y = h - 3, el = null;
    try { el = root.document.elementFromPoint(x, y); } catch (e) {}
    return !!(el && el !== root.document.documentElement && el !== root.document.body);
  }
  function maybeFill(why) {
    var c = cfg().fill || {}, g = gap(), S = screenWH(), key = root.innerWidth + "x" + root.innerHeight;
    if (st.fill) { /* drop the stretch once iOS reports the full height (or the screen turned) */
      if (g < (+c.minGapPx || 8) || S.h !== st.fillH) { setFill(0); note("fill off " + why); return true; }
      return false;
    }
    if (c.enabled === false || !eligible(c) || !landscape()) return false;
    if (g < (+c.minGapPx || 8) || g > (+c.maxGapPx || 120) || st.fillBlocked === key) return false;
    setFill(S.h);
    if (c.hitTest !== false && !hitOk(S.h)) { setFill(0); st.fillBlocked = key; note("fill blocked (strip not touchable) " + key); return false; }
    note("fill on " + why + " " + key + " -> " + S.h);
    return true;
  }

  /* ---- 1. check / settle ---- */
  function check(why, t) {
    st.checks++;
    var c = cfg(), g = gap(), changed = false;
    if (g >= (+(c.nudge || {}).minGapPx || 8) && landscape() && !st.fill) nudge(why);
    if (st.fill || t >= (+(c.fill || {}).afterMs || 0)) changed = maybeFill(why) || changed;
    var s = sig();
    if (changed || s !== st.lastSig) relayout(why);
  }
  function settle(why) {
    var c = cfg(); if (c.enabled === false) return;
    st.reasons[why] = (st.reasons[why] || 0) + 1;
    st.timers.forEach(function (t) { root.clearTimeout(t); }); st.timers = [];
    var ms = Array.isArray(c.settleMs) && c.settleMs.length ? c.settleMs : DEF.settleMs;
    ms.forEach(function (t, i) { st.timers.push(root.setTimeout(function () { check(why, +t || 0); }, +t || 0)); });
  }
  function onResize(e) { if (e && e.__ab) return; st.nudgeTries = 0; settle("resize"); }

  /* ---- 4. landscape top-inset cap (called by ab-safearea.js compute) ---- */
  function fixInsets(s) {
    var cap = cfg().landscapeTopCap;
    if (cap == null || cap === false || !touch() || !landscape()) return s;
    if (s.top > +cap) { if (!st.capped) note("top inset capped " + s.top + " -> " + cap); st.capped = (st.capped || 0) + 1; s.top = +cap; }
    return s;
  }
  function h() { return st.fill && st.fillH ? st.fillH : root.innerHeight; }

  function boot() {
    root.addEventListener("resize", onResize);
    root.addEventListener("orientationchange", function () { st.nudgeTries = 0; settle("orientation"); });
    root.addEventListener("pageshow", function () { st.nudgeTries = 0; settle("pageshow"); });
    root.document.addEventListener("visibilitychange", function () { if (root.document.visibilityState === "visible") { st.nudgeTries = 0; settle("visible"); } });
    if (root.visualViewport) root.visualViewport.addEventListener("resize", function () { settle("vv"); });
    if (root.ASHBOUND_DATA_READY && typeof root.ASHBOUND_DATA_READY.then === "function") root.ASHBOUND_DATA_READY.then(function () { settle("data"); });
    root.addEventListener("load", function () { settle("load"); });
    settle("boot");
    var t0 = now(), sp = root.setInterval(function () { /* splash lift (js/ab-boot.js) */
      var b = root.ABBoot && ABBoot.stats ? ABBoot.stats() : null;
      if ((b && b.lifted) || now() - t0 > 12000) { root.clearInterval(sp); if (b && b.lifted) settle("splash"); }
    }, +cfg().splashPollMs || 120);
  }
  if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", boot); else boot();
  root.ABViewport = {
    h: h, gap: gap, fixInsets: fixInsets, settle: settle, relayout: relayout,
    stats: function () { return { relayouts: st.relayouts, checks: st.checks, nudges: st.nudges, fill: st.fill, fillH: st.fillH, fillBlocked: st.fillBlocked, capped: st.capped || 0, gap: gap(), standalone: standalone(), sig: sig(), reasons: st.reasons, log: st.log.slice() }; }
  };
})(self);
