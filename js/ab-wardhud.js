/* v93g (Scott Dec 15): ward on the health orb. Data: data/wardhud.json.
   Ward = sum of player.buffs[].absorb still above 0 (Ash Ward, Brine Ward, Blood for Iron bulwark, Iron Tithe shields ...: whatever the damage
   code spends first). Shows the amount inside #life-orb under #life-text and adds class ab-ward-on to #life-orb for the soft white aura.
   Reads only; no gameplay change. Runs on its own timer (pollMs) so it follows any HUD layout. */
(function (root) {
  "use strict";
  var stats = { updates: 0, ward: 0, on: false }, lastTxt = null, lastOn = null, styled = false;
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return D().wardhud || {}; }
  function lowFx() { var C = root.ASHBOUND_CONFIG || {}; return !!C.LOW_FX; }
  function num(v, d) { return v == null || isNaN(+v) ? d : +v; }
  function wardOf(p) {
    var w = 0; if (!p || !p.buffs) return 0;
    for (var i = 0; i < p.buffs.length; i++) { var b = p.buffs[i]; if (b && b.absorb > 0 && !(b.remaining <= 0)) w += b.absorb; }
    return w;
  }
  function rgba(c, a) { var m = /rgba?\(([^)]+)\)/.exec(c || ""); if (!m) return c; var p = m[1].split(",").map(function (x) { return x.trim(); }); return "rgba(" + p[0] + "," + p[1] + "," + p[2] + "," + a + ")"; }
  function style() {
    if (styled || !root.document) return; styled = true;
    var c = cfg(), A = c.aura || {}, N = c.number || {}, col = A.color || "rgba(255,255,255,0.85)";
    var pulse = A.pulse !== false && !(lowFx() && A.lowFxPulse === false);
    var css = "#life-orb{transition:box-shadow " + num(A.fadeMs, 220) + "ms ease}" +
      "#life-orb.ab-ward-on{box-shadow:0 0 0 " + num(A.ringPx, 1.5) + "px " + col + ",0 0 " + num(A.glowPx, 12) + "px " + num(A.glowSpreadPx, 2) + "px " + rgba(col, 0.6) + ",0 0 " + num(A.outerPx, 22) + "px " + rgba(col, num(A.outerAlpha, 0.35)) + " !important}" +
      (pulse ? "@keyframes abWardPulse{0%,100%{filter:none}50%{filter:drop-shadow(0 0 4px " + rgba(col, 1 - num(A.pulseMin, 0.72) + 0.3) + ")}}#life-orb.ab-ward-on{animation:abWardPulse " + num(A.pulseS, 2.2) + "s ease-in-out infinite}" : "") +
      "#ab-ward-text{position:absolute;left:50%;top:50%;transform:translate(-50%,calc(-50% + " + num(N.offsetPx, 11) + "px));pointer-events:none;z-index:2;white-space:nowrap;font-family:var(--ua-title,var(--serif));font-weight:" + num(N.weight, 700) + ";font-size:" + num(N.fontPx, 9) + "px;line-height:1;color:" + (N.color || "#eaf6ff") + ";text-shadow:" + (N.shadow || "0 0 3px #000,0 1px 2px #000") + ";display:none}" +
      "#life-orb.ab-ward-on #life-text{transform:translateY(" + num(N.lifeShiftPx, -4) + "px)}";
    var s = document.createElement("style"); s.id = "ab-wardhud-css"; s.textContent = css; document.head.appendChild(s);
  }
  function update() {
    var c = cfg(); if (c.enabled === false || !root.document) return;
    var s = root.ASHBOUND && ASHBOUND.state, orb = document.getElementById("life-orb"); if (!orb) return;
    style();
    var el = document.getElementById("ab-ward-text");
    if (!el) { el = document.createElement("span"); el.id = "ab-ward-text"; orb.appendChild(el); }
    var w = s && s.player && s.mode !== "dead" ? wardOf(s.player) : 0;
    var on = w > 0.5, txt = on ? String((c.number || {}).prefix || "") + Math.ceil(w - 1e-6) : "";
    /* compare against the DOM itself: if the HUD ever rebuilds the orb, the new node gets the number and aura again */
    if (el.textContent !== txt || (el.style.display === "block") !== on) { el.textContent = txt; el.style.display = on ? "block" : "none"; }
    if (orb.classList.contains("ab-ward-on") !== on) orb.classList.toggle("ab-ward-on", on);
    lastTxt = txt; lastOn = on;
    stats.updates++; stats.ward = w; stats.on = on;
  }
  function start() { update(); setInterval(update, num(cfg().pollMs, 100)); }
  if (root.document) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start(); }
  root.ABWardHud = { ward: function () { var s = root.ASHBOUND && ASHBOUND.state; return s && s.player ? wardOf(s.player) : 0; }, update: update, stats: stats, cfg: cfg };
})(typeof window !== "undefined" ? window : globalThis);
