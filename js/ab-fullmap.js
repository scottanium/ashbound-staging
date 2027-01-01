/* v94b N-Map (Scott Dec 21, t1944u): tap the HUD mini map in any zone to open a full explored zone map
   overlay: zone name, explored terrain (same painted art as the mini map), you + facing, waypoints, quest/boss markers,
   portals / NPCs, and a distinct labelled EXIT marker (shown even before you have explored it, with an edge arrow when it
   falls outside the drawn area). Close: X button, tap outside the card, or Esc. Pure overlay; the mini map keeps drawing. */
(function (root) {
  "use strict";
  var doc = root.document; if (!doc) return;
  var box = null, cv = null, raf = 0, openWorld = null, closedAt = 0;
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function css() {
    if (doc.getElementById("ab-fullmap-style")) return;
    var s = doc.createElement("style"); s.id = "ab-fullmap-style";
    s.textContent = [
      "#hud #minimap, #minimap{cursor:pointer;pointer-events:auto !important}",
      "#ab-fullmap{position:fixed;inset:0;z-index:140;display:flex;align-items:center;justify-content:center;background:rgba(4,3,2,.62);padding:calc(var(--safe-t,0px) + 6px) calc(var(--safe-r,0px) + 8px) calc(var(--safe-b,0px) + 6px) calc(var(--safe-l,0px) + 8px);box-sizing:border-box}",
      "#ab-fullmap .fm-card{position:relative;display:flex;flex-direction:column;width:min(720px,100%);height:100%;max-height:100%;box-sizing:border-box;padding:6px 10px 6px;border-radius:10px;border:2px solid #b98a4a;background:radial-gradient(120% 90% at 50% 0%,#2a1c12,#120c08 60%,#0a0705);box-shadow:0 0 0 1px #3a2614,0 0 0 4px #1a110a,0 0 0 5px #7a5630,inset 0 1px 0 rgba(255,214,150,.28),inset 0 0 34px rgba(0,0,0,.75),0 14px 40px rgba(0,0,0,.8),inset 0 0 30px rgba(0,0,0,.7);color:#efe4cc}",
      "#ab-fullmap .fm-head{display:flex;align-items:center;gap:8px;min-height:30px;padding:0 0 4px;border-bottom:1px solid rgba(160,120,70,.35)}",
      "#ab-fullmap .fm-title{flex:1 1 auto;min-width:0;font:700 15px/1.2 'AB Cinzel',Georgia,serif;letter-spacing:.08em;color:#f0d9ae;text-shadow:0 1px 2px #000,0 0 10px rgba(255,140,60,.25);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#ab-fullmap .fm-title small{font:400 11px/1 'AB Marcellus',Georgia,serif;letter-spacing:.04em;color:#b9a485;margin-left:8px}",
      "#ab-fullmap .fm-x{flex:0 0 auto;width:30px;height:30px;min-height:0;padding:0;border-radius:50%;border:1.5px solid #c9975a;background:radial-gradient(circle at 35% 30%,#4a3320,#1a110a 75%);box-shadow:inset 0 1px 0 rgba(255,220,160,.35),0 2px 6px rgba(0,0,0,.6);color:#ffdca0;font:700 18px/1 'AB Cinzel',Georgia,serif;cursor:pointer}",
      "#ab-fullmap .fm-body{flex:1 1 auto;min-height:0;display:flex;gap:8px;padding-top:5px}",
      "#ab-fullmap .fm-map{flex:1 1 auto;min-width:0;position:relative;border:1px solid rgba(140,104,60,.55);border-radius:4px;background:#070605;box-shadow:inset 0 0 18px #000;overflow:hidden}",
      "#ab-fullmap .fm-map canvas{display:block;width:100%;height:100%}",
      "#ab-fullmap .fm-legend{flex:0 0 128px;display:flex;flex-direction:column;gap:3px;font:400 11.5px/1.2 'AB Marcellus',Georgia,serif;color:#d8c6a6;overflow:hidden}",
      "#ab-fullmap .fm-legend div{display:flex;align-items:center;gap:6px;white-space:nowrap}",
      "#ab-fullmap .fm-legend i{flex:0 0 14px;width:14px;height:14px;display:inline-grid;place-items:center;font-style:normal}",
      "#ab-fullmap .fm-legend .lg-exit{color:#ffe2a0;font-weight:700}",
      "@media (max-width:700px){#ab-fullmap .fm-legend{flex-basis:112px;font-size:11px}}"
    ].join("\n");
    (doc.head || doc.documentElement).appendChild(s);
  }
  function zoneName(w) { return (w && (w.name || w.title)) || "Zone"; }
  function exits(w) {
    var out = [], seen = {};
    (w.props || []).forEach(function (p) {
      if (!p || !(p.kind === "exit" || p.kind === "gate")) return;
      var k = Math.round(p.x) + "," + Math.round(p.y); if (seen[k]) return; seen[k] = 1;
      out.push({ x: p.x, y: p.y, back: !!(p.town || p.uid === "return" || p.side === "back"), name: p.name || "" });
    });
    if (!out.length && w.exit && isFinite(w.exit.x)) out.push({ x: w.exit.x, y: w.exit.y, back: false, name: "" });
    return out;
  }
  function build() {
    css();
    box = doc.createElement("div"); box.id = "ab-fullmap"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Zone map");
    box.innerHTML = '<div class="fm-card"><div class="fm-head"><div class="fm-title"></div><button type="button" class="fm-x" aria-label="Close map">\u00d7</button></div>' +
      '<div class="fm-body"><div class="fm-map"><canvas></canvas></div><div class="fm-legend">' +
      '<div><i><svg viewBox="0 0 14 14" width="14" height="14"><path d="M7 1l3 10-3-2.4L4 11z" fill="#fff4d6" stroke="#2a1506"/></svg></i>You</div>' +
      '<div class="lg-exit"><i><svg viewBox="0 0 14 14" width="14" height="14"><circle cx="7" cy="7" r="6" fill="none" stroke="#ffcf6a" stroke-width="1.6"/><path d="M7 3.2l3.4 3.8L7 10.8 3.6 7z" fill="#ffd36b" stroke="#3a1e06"/></svg></i>Zone exit</div>' +
      '<div><i><svg viewBox="0 0 14 14" width="14" height="14"><circle cx="7" cy="7" r="5" fill="none" stroke="#7fd0ff" stroke-width="2"/></svg></i>Waypoint</div>' +
      '<div><i><svg viewBox="0 0 14 14" width="14" height="14"><path d="M7 1l1.8 3.8 4.2.5-3.1 2.8.8 4.1L7 10.1l-3.7 2.1.8-4.1L1 5.3l4.2-.5z" fill="#ffe066" stroke="#3a2a06"/></svg></i>Quest</div>' +
      '<div><i><svg viewBox="0 0 14 14" width="14" height="14"><path d="M2 4l2.5 2L7 2.5 9.5 6 12 4l-1 7H3z" fill="#ff5a4a" stroke="#2a0606"/></svg></i>Boss</div>' +
      '<div><i><svg viewBox="0 0 14 14" width="14" height="14"><rect x="3" y="3" width="8" height="8" rx="1.5" fill="#c8a8ff" stroke="#1a0a2a"/></svg></i>Portal / NPC</div>' +
      '<div><i><svg viewBox="0 0 14 14" width="14" height="14"><rect x="1.5" y="2.5" width="11" height="9" fill="#0b0908" stroke="#5a4a38" stroke-dasharray="2 1.5"/></svg></i>Unexplored</div>' +
      '</div></div></div>';
    cv = box.querySelector("canvas");
    /* TTPC-294 N-MinimapCloseTapThroughAndReskin: close on pointerup / click, never on pointerdown. Closing on pointerdown hid the
       overlay before the finger lifted, so the click that followed landed on the HUD mini map underneath and reopened it. */
    var swallow = function (e) { e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); };
    var closeTap = function (e) { swallow(e); closedAt = Date.now(); close(); };
    box.addEventListener("pointerdown", function (e) {
      if (e.target === box || (e.target.closest && e.target.closest(".fm-x"))) swallow(e);
    });
    box.addEventListener("pointerup", function (e) {
      if (e.target === box || (e.target.closest && e.target.closest(".fm-x"))) closeTap(e);
    });
    box.addEventListener("click", function (e) {
      swallow(e);
      if (e.target === box || (e.target.closest && e.target.closest(".fm-x"))) { closedAt = Date.now(); close(); }
    });
    doc.body.appendChild(box);
  }
  function frame() {
    raf = 0; if (!box) return;
    var st = S(), w = st && st.world;
    if (!w || w !== openWorld || st.mode !== "play") { close(); return; }
    draw();
    raf = root.requestAnimationFrame(frame);
  }
  function draw() {
    var st = S(), w = st.world, MM = root.ABMinimap;
    var host = cv.parentElement, W = host.clientWidth, H = host.clientHeight; if (W < 4 || H < 4) return;
    var dpr = Math.max(1, Math.min(3, root.devicePixelRatio || 1));
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    var env = MM && MM.env ? MM.env() : null; if (env) env = { world: w, player: st.player, T: env.T, pal: env.pal, iso: env.iso };
    var ok = false;
    if (MM && MM.on() && env) { env.full = true; env.overlay = true; ok = MM.draw(cv, env); }
    var g = cv.getContext("2d");
    if (!ok) { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#0b0908"; g.fillRect(0, 0, cv.width, cv.height); }
    drawExits(g, w, st.player, env, dpr, !!(MM && MM.on() && env));
    if (ok && MM.redrawSideOverlay) MM.redrawSideOverlay();
  }
  /* project world -> overlay canvas exactly like ABMinimap full mode (fit whole zone, same iso turn) */
  function proj(w, env, dpr, painted) {
    var C = painted ? ABMinimap.cfg() : null, W = cv.width, H = cv.height;
    var M = painted && ABMinimap.matrix ? ABMinimap.matrix(env.iso, (C.full && C.full.squash)) : { a: 1, b: 0, c: 0, d: 1 };
    var mapW = W, legendW = 0;
    if (false) { legendW = Math.round(C.full.legendWidth * dpr); mapW = W - legendW; }
    var pad = (((C && C.full.padding) || 4)) * dpr, s;
    if (painted && ABMinimap.fitScale) s = ABMinimap.fitScale(M, w.w, w.h, mapW, H, pad);
    else { var ex = 0, ey = 0, pts = [[-w.w / 2, -w.h / 2], [w.w / 2, -w.h / 2], [w.w / 2, w.h / 2], [-w.w / 2, w.h / 2]]; for (var i = 0; i < 4; i++) { ex = Math.max(ex, Math.abs(M.a * pts[i][0] + M.c * pts[i][1])); ey = Math.max(ey, Math.abs(M.b * pts[i][0] + M.d * pts[i][1])); } s = Math.min((mapW / 2 - pad) / (ex || 1), (H / 2 - pad) / (ey || 1)); }
    var fx = w.w / 2, fy = w.h / 2, cx = mapW / 2, cy = H / 2;
    return { mapW: mapW, H: H, cx: cx, cy: cy, at: function (x, y) { var dx = x - fx, dy = y - fy; return [cx + (M.a * dx + M.c * dy) * s, cy + (M.b * dx + M.d * dy) * s]; } };
  }
  function drawExits(g, w, pl, env, dpr, painted) {
    var P = proj(w, env || {}, dpr, painted), list = exits(w), t = Date.now() / 1000, pulse = 0.5 + 0.5 * Math.sin(t * 3.6);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.rect(0, 0, P.mapW, P.H); g.clip();
    list.forEach(function (e) {
      var p = P.at(e.x, e.y), ins = 22 * dpr, x = p[0], y = p[1];
      var off = x < ins || x > P.mapW - ins || y < ins || y > P.H - ins;
      if (off) { x = Math.max(ins, Math.min(P.mapW - ins, x)); y = Math.max(ins, Math.min(P.H - ins, y)); }
      var R = 11 * dpr;
      g.save(); g.translate(x, y);
      g.shadowColor = "rgba(255,190,80,.9)"; g.shadowBlur = (6 + 8 * pulse) * dpr;
      g.lineWidth = 2.2 * dpr; g.strokeStyle = "#ffcf6a"; g.beginPath(); g.arc(0, 0, R + 2 * dpr * pulse, 0, Math.PI * 2); g.stroke();
      g.shadowBlur = 0;
      g.fillStyle = "rgba(20,10,4,.85)"; g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill();
      // arch / doorway glyph
      g.fillStyle = "#ffd98a"; g.strokeStyle = "#3a1e06"; g.lineWidth = 1.2 * dpr;
      g.beginPath(); g.moveTo(-4.5 * dpr, 6 * dpr); g.lineTo(-4.5 * dpr, -1 * dpr); g.arc(0, -1 * dpr, 4.5 * dpr, Math.PI, 0); g.lineTo(4.5 * dpr, 6 * dpr); g.closePath(); g.fill(); g.stroke();
      g.restore();
      var lab = e.back ? "EXIT (back)" : "EXIT";
      g.font = "700 " + Math.round(11 * dpr) + "px 'AB Cinzel',Georgia,serif"; g.textAlign = "center"; g.textBaseline = "middle";
      var tw = g.measureText(lab).width, ly = y + R + 9 * dpr; if (ly > P.H - 8 * dpr) ly = y - R - 9 * dpr;
      var lx = Math.max(tw / 2 + 5 * dpr, Math.min(P.mapW - tw / 2 - 5 * dpr, x));
      g.fillStyle = "rgba(10,6,3,.88)"; g.strokeStyle = "#c9974a"; g.lineWidth = dpr;
      g.beginPath(); g.rect(lx - tw / 2 - 4 * dpr, ly - 7 * dpr, tw + 8 * dpr, 14 * dpr); g.fill(); g.stroke();
      g.fillStyle = "#ffe2a0"; g.fillText(lab, lx, ly + 0.5 * dpr);
    });
    g.restore();
    box._exits = list.length;
  }
  function open() {
    var st = S(); if (!st || !st.world || st.mode !== "play") return false;
    if (!box) build();
    openWorld = st.world;
    box.querySelector(".fm-title").innerHTML = esc(zoneName(st.world)) + "<small>Zone map</small>";
    box.style.display = "flex";
    draw();
    if (!raf) raf = root.requestAnimationFrame(frame);
    return true;
  }
  function close() { if (box) box.style.display = "none"; openWorld = null; if (raf) { root.cancelAnimationFrame(raf); raf = 0; } }
  function isOpen() { return !!(box && box.style.display !== "none" && openWorld); }
  doc.addEventListener("click", function (e) {
    var t = e.target; if (!t || !t.closest) return;
    if (t.closest("#ab-fullmap")) return;
    if (Date.now() - closedAt < 450) { var mm0 = t.closest("#minimap"); if (mm0) { e.preventDefault(); e.stopPropagation(); } return; } /* TTPC-294: the tap that closed the map never reopens it */
    var mm = t.closest("#minimap"); if (!mm) return;
    if (doc.body.classList.contains("hud-editing") || doc.documentElement.classList.contains("hud-editing")) return;
    e.preventDefault(); e.stopPropagation(); open();
  }, true);
  doc.addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen()) { e.preventDefault(); e.stopPropagation(); close(); } }, true);
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", css); else css();
  root.ABFullMap = { open: open, close: close, isOpen: isOpen, exits: function () { var st = S(); return st && st.world ? exits(st.world) : []; } };
})(typeof window !== "undefined" ? window : globalThis);
