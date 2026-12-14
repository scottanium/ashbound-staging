/* v91y (Scott, Dec 13 8:06 PM): iPhone long-press on skill / attack buttons opened the iOS callout / magnifier / selection.
   Fix + hold-to-repeat. All knobs in data/touch-hold.json.
   1) CSS: -webkit-touch-callout none, user-select none, tap highlight transparent on the app and HUD; HUD controls touch-action none.
      Real text inputs (input, textarea, contenteditable) keep selection and the callout.
   2) contextmenu is prevented outside text inputs; touchstart is prevented on HUD controls only when the browser allows it
      (cancelable) - pointerdown still fires, so taps and holds keep working.
   3) Hold-to-repeat: after a skill button press (data-act="cast"), while the pointer stays down past delayMs, the same slot is
      pressed again every everyMs through ABActions, so the game's own cooldown, cost and failure rules apply. Release, cancel,
      leaving the button, a panel, or the page hiding stops it. The ultimate slot (4) never repeats: toggle ultimates would
      flip on/off. While a commitSec root is active no repeat cast is sent (blockWhileRooted). */
(function () {
  "use strict";
  var CFG = { css: { on: true, touchCallout: "none", userSelect: "none", tapHighlight: "transparent", hudTouchAction: "none" },
              holdRepeat: { on: true, delayMs: 250, everyMs: 100, blockWhileRooted: true } };
  var HUD = "#btn-attack,#skillbar,#cast .skill-btn,#ab-dodge,#belt-left,#belt-right,#dock,.skill-btn,.hud-btn";
  function isText(el) { if (!el || !el.closest) return false; return !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'); }
  function state() { return window.ASHBOUND && window.ASHBOUND.state; }
  function addCss() {
    var C = CFG.css; if (!C || C.on === false || document.getElementById("ab-touch-hold-style")) return;
    var sel = "html, body, #app, #ui, canvas, button, .btn, .skill-btn";
    var css = sel + "{-webkit-touch-callout:" + (C.touchCallout || "none") + ";-webkit-user-select:" + (C.userSelect || "none") + ";user-select:" + (C.userSelect || "none") + ";-webkit-tap-highlight-color:" + (C.tapHighlight || "transparent") + "}" +
      HUD + "{touch-action:" + (C.hudTouchAction || "none") + ";-webkit-touch-callout:none}" +
      HUD + " *{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}" +
      'input, textarea, select, [contenteditable=""], [contenteditable="true"]{-webkit-user-select:text;user-select:text;-webkit-touch-callout:default}';
    var st = document.createElement("style"); st.id = "ab-touch-hold-style"; st.textContent = css; document.head.appendChild(st);
  }
  document.addEventListener("contextmenu", function (e) { if (!isText(e.target)) e.preventDefault(); }, { capture: true });
  document.addEventListener("touchstart", function (e) {
    var t = e.target; if (!t || !t.closest || isText(t)) return;
    if (t.closest(HUD) && e.cancelable) e.preventDefault();
  }, { capture: true, passive: false });
  document.addEventListener("selectstart", function (e) { var t = e.target; if (t && t.closest && t.closest(HUD)) e.preventDefault(); }, { capture: true });

  /* hold-to-repeat */
  var hold = null, stats = { repeats: 0, holds: 0, blockedRoot: 0, skippedUlt: 0 };
  function stop() { if (hold && hold.timer) clearInterval(hold.timer); hold = null; }
  function rooted() {
    var s = state(), H = CFG.holdRepeat; if (!H.blockWhileRooted || !s || !s.player) return false;
    return !!(window.ABAnim && ABAnim.rooted && ABAnim.rooted(s.player));
  }
  function tick() {
    if (!hold) return;
    var s = state();
    if (!s || s.mode !== "play" || (s.ui && (s.ui.panel || s.ui.talk)) || !hold.el.isConnected) { stop(); return; }
    if (performance.now() - hold.t0 < (CFG.holdRepeat.delayMs || 250)) return;
    if (rooted()) { stats.blockedRoot++; return; }
    stats.repeats++;
    try { if (window.ABActions) ABActions.fire(ABActions.slotAction(hold.slot), true, "hold"); } catch (e) {}
  }
  document.addEventListener("pointerdown", function (e) {
    var H = CFG.holdRepeat; if (!H || H.on === false) return;
    var b = e.target && e.target.closest ? e.target.closest('[data-act="cast"]') : null; if (!b) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    stop();
    var slot = Number(b.dataset.slot);
    if (!(slot >= 0 && slot < 4)) { stats.skippedUlt++; return; }   /* ultimate (slot 4): never repeats */
    hold = { el: b, slot: slot, id: e.pointerId, t0: performance.now(), timer: null };
    stats.holds++;
    hold.timer = setInterval(tick, Math.max(30, H.everyMs || 100));
  }, { capture: true });
  /* A press held longer than the game's 900 ms dedupe window let the click on release cast again (a toggle ult flipped back off).
     On release / cancel of a cast button, refresh that press stamp so the release click is still treated as the same press. */
  var down = null;
  document.addEventListener("pointerdown", function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-act="cast"]') : null;
    down = b ? { slot: String(b.dataset.slot || ""), id: e.pointerId } : null;
  }, { capture: true });
  function keepPress(e) {
    if (!down || (e && e.pointerId != null && e.pointerId !== down.id)) return;
    if (CFG.holdRepeat && CFG.holdRepeat.keepPressOnRelease === false) { down = null; return; }
    var fz = window.__abFast;
    if (fz && fz.act === "cast" && String(fz.slot) === down.slot) fz.t = performance.now();
    down = null;
  }
  window.addEventListener("pointerup", keepPress, { capture: true });
  window.addEventListener("pointercancel", keepPress, { capture: true });
  function end(e) { if (hold && (e.pointerId == null || e.pointerId === hold.id)) stop(); }
  window.addEventListener("pointerup", end, { capture: true });
  window.addEventListener("pointercancel", end, { capture: true });
  document.addEventListener("pointerout", function (e) { if (hold && e.target === hold.el && e.pointerId === hold.id) stop(); }, { capture: true });
  window.addEventListener("blur", stop);
  document.addEventListener("visibilitychange", function () { if (document.hidden) stop(); });

  function boot(d) {
    if (d && d.touchHold) { var t = d.touchHold; if (t.css) CFG.css = Object.assign({}, CFG.css, t.css); if (t.holdRepeat) CFG.holdRepeat = Object.assign({}, CFG.holdRepeat, t.holdRepeat); }
    addCss();
  }
  if (window.ASHBOUND_DATA) boot(window.ASHBOUND_DATA);
  else if (window.ASHBOUND_DATA_READY && window.ASHBOUND_DATA_READY.then) window.ASHBOUND_DATA_READY.then(function () { boot(window.ASHBOUND_DATA); }, function () { boot(null); });
  else document.addEventListener("DOMContentLoaded", function () { boot(window.ASHBOUND_DATA); });
  window.ABTouchHold = { cfg: function () { return CFG; }, stats: function () { return Object.assign({}, stats); }, holding: function () { return hold ? hold.slot : null; }, stop: stop };
})();
