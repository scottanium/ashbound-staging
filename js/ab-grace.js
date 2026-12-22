/* v94b N-SpawnGrace (Scott Dec 21 t1992u): zone-in grace. Entering any combat zone (wild, dungeon, boss) or Rift floor
   (including the next Rift level) makes the hero immune to damage, and monsters do not notice, chase or attack the hero, until the hero
   moves (walks more than moveTiles from where it landed), attacks or casts a skill, or graceSec seconds pass. A small "Safe Ns" pill
   under the zone banner shows while it lasts. Towns never get it. Knobs: data/spawns.json "zoneGrace". */
(function (root) {
  "use strict";
  var DEF = { enabled: true, graceSec: 10, moveTiles: 0.45, label: "Safe {s}s", labelAbout: "" };
  function cfg() { var c = ((root.ASHBOUND_DATA || {}).spawns || {}).zoneGrace || {}; var o = {}, k; for (k in DEF) o[k] = DEF[k]; for (k in c) o[k] = c[k]; return o; }
  function S() { return root.ASHBOUND && root.ASHBOUND.state; }
  var G = { on: false, world: null, until: 0, x: 0, y: 0, why: null, started: 0, ends: 0 };
  function combatWorld(w) { return !!(w && w.kind && w.kind !== "town"); }
  function pill() {
    var d = root.document; if (!d) return null;
    var el = d.getElementById("ab-grace-pill");
    if (!el) {
      el = d.createElement("div"); el.id = "ab-grace-pill"; el.setAttribute("aria-hidden", "true");
      el.style.cssText = "position:fixed;left:50%;top:54px;transform:translateX(-50%);z-index:40;pointer-events:none;padding:1px 9px;border-radius:9px;border:1px solid rgba(150,215,255,.55);background:rgba(8,16,26,.62);color:#bfe6ff;font:700 11px/16px 'Noto Sans',system-ui,sans-serif;letter-spacing:.04em;text-shadow:0 1px 2px #000;display:none";
      (d.body || d.documentElement).appendChild(el);
    }
    return el;
  }
  function paint() {
    var el = pill(); if (!el) return;
    if (!G.on) { if (el.style.display !== "none") el.style.display = "none"; return; }
    var s = S(), left = Math.max(0, G.until - ((s && s.time) || 0));
    var txt = String(cfg().label || "Safe {s}s").split("{s}").join(String(Math.ceil(left)));
    if (el.textContent !== txt) el.textContent = txt;
    if (el.style.display !== "block") el.style.display = "block";
  }
  function end(why) { if (G.on) { G.on = false; G.why = why || "end"; G.ends++; } paint(); }
  function start(w) {
    var c = cfg(), s = S();
    if (c.enabled === false || !s || !s.player || !combatWorld(w)) { G.on = false; paint(); return false; }
    G.on = true; G.world = w; G.started = s.time || 0; G.until = G.started + (+c.graceSec || 10);
    G.x = s.player.x; G.y = s.player.y; G.why = null;
    paint();
    return true;
  }
  function active() {
    var s = S();
    if (!G.on) return false;
    if (!s || !s.player || s.world !== G.world || s.mode !== "play" && s.mode !== "paused") { end("world"); return false; }
    if ((s.time || 0) >= G.until) { end("timer"); return false; }
    return true;
  }
  /* called once per frame from index.html $l */
  function tick() {
    if (!active()) { paint(); return; }
    var s = S(), p = s.player, c = cfg();
    if (p.hp <= 0) { end("dead"); return; }
    if (Math.hypot(p.x - G.x, p.y - G.y) > (+c.moveTiles || 0.45)) { end("moved"); return; }
    paint();
  }
  function acted() { if (G.on) end("acted"); }
  function blockDamage() { return active(); }
  function blockAggro() { return active(); }
  function info() { var s = S(); return { on: active(), left: G.on ? Math.max(0, G.until - ((s && s.time) || 0)) : 0, why: G.why, started: G.started, ends: G.ends, world: G.world && G.world.id }; }
  root.ABGrace = { start: start, tick: tick, acted: acted, end: end, active: active, blockDamage: blockDamage, blockAggro: blockAggro, info: info, cfg: cfg };
})(typeof window !== "undefined" ? window : self);
