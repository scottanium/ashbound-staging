/* Ashbound quest indicator. Objective copy, a path-aware edge compass with a
   distance or "here" label, a ground beacon on the target, and a minimap pip.
   Copy, sizes, and the compass pointer shape live in data/questui.json. Hooks from index.html call ABQuestUi. */
(function (root) {
  "use strict";

  var CSS_ID = "ab-questui-css";
  var ready = false;

  function cfg() {
    var d = (root.ASHBOUND_DATA || {}).questUi || {};
    return d;
  }
  // v86b: data/ui.json questArrow.showLabel. false hides the area-name pill; the arrow stays. Default true if the flag is missing.
  function showLabel() {
    var u = ((root.ASHBOUND_DATA || {}).ui || {}).questArrow || {};
    return u.showLabel !== false;
  }
  function state() {
    return (root.ASHBOUND && root.ASHBOUND.state) || null;
  }
  function zones() {
    var A = root.ASHBOUND || {}, D = root.ASHBOUND_DATA || {};
    return A.zones || D.zones || [];
  }
  function zoneById(id) {
    if (!id) return null;
    var list = zones();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function zoneName(id) {
    var z = zoneById(id);
    return (z && z.name) || "the next road";
  }
  function isoScr(x, y) {
    if (root.ASHBOUND && typeof root.ASHBOUND.isoScreen === "function") return root.ASHBOUND.isoScreen(x, y);
    return { x: x, y: y };
  }
  function fmt(t, bag) {
    t = String(t || "");
    Object.keys(bag || {}).forEach(function (k) {
      t = t.split("{" + k + "}").join(bag[k] == null ? "" : String(bag[k]));
    });
    return t;
  }
  function hypot(ax, ay, bx, by) {
    return Math.hypot(ax - bx, ay - by);
  }
  function origin(el) {
    var n = el || (state() && state().ui && document.getElementById("ui")) || document.body;
    var r = n.getBoundingClientRect ? n.getBoundingClientRect() : { left: 0, top: 0 };
    return { left: r.left || 0, top: r.top || 0 };
  }

  // v84m2: slim top-left HUD (hero strip + quest tracker); every value comes from data/questui.json "hud"
  var HUD_ID = "ab-hudstyle-css";
  function hudCss() {
    if (typeof document === "undefined" || document.getElementById(HUD_ID)) return;
    var H = cfg().hud; if (!H || !H.strip || !document.head) return;
    var S = H.strip, Q = H.quest || {}, px = function (v) { return (+v || 0) + "px"; }, B = "html body #hud ";
    var stripH = S.padY * 2 + Math.ceil(S.nameSize * 1.2) + Math.ceil(S.zoneSize * 1.25) + (S.xpGap || 0) + S.xpHeight + 2;
    var el = document.createElement("style"); el.id = HUD_ID;
    el.textContent = [
      B + "#topbar{left:calc(" + px(S.left) + " + var(--safe-l));top:calc(" + px(S.top) + " + var(--safe-t));transform:none;width:" + px(S.width) + ";padding:" + px(S.padY) + " " + px(S.padX) + ";border-radius:" + px(S.radius) + ";background:" + S.bg + ";border:" + S.border + ";border-image:none;box-shadow:none;display:grid;grid-template-columns:auto 1fr;align-items:baseline;column-gap:" + px(S.goldGap) + ";row-gap:0;font-size:" + px(S.nameSize) + ";text-shadow:" + S.shadow + ";}",
      B + "#topbar .who{font-size:" + px(S.nameSize) + ";letter-spacing:.02em;line-height:1.2;font-variant:normal;text-transform:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      B + "#topbar #hud-level," + B + "#topbar #hud-name{font-variant:normal;text-transform:none;}",
      B + "#hud-gold{font-family:" + (S.goldFont || "inherit") + ";font-size:" + px(S.goldSize) + ";text-align:left;justify-self:start;font-variant:normal;text-transform:none;white-space:nowrap;}",
      B + "#hud-zone{font-family:" + (S.zoneFont || "inherit") + ";grid-column:1/-1;font-size:" + px(S.zoneSize) + ";line-height:1.25;color:" + S.zoneColor + ";font-variant:normal;text-transform:none;letter-spacing:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      B + "#hud-zone .hz-n{font-size:" + px(S.countSize) + ";color:" + S.countColor + ";}",
      B + "#topbar .bar.xp{grid-column:1/-1;height:" + px(S.xpHeight) + ";margin-top:" + px(S.xpGap) + ";border:0;box-shadow:none;border-radius:" + px(S.xpHeight) + ";background:" + S.xpBg + ";}",
      B + "#quest-track{left:calc(" + px(S.left) + " + var(--safe-l));top:calc(" + px(S.top + stripH + (Q.gap || 0)) + " + var(--safe-t));transform:none;width:" + px(Q.width || S.width) + ";padding:" + px(Q.padY) + " " + px(Q.padX) + ";min-height:" + px(Q.minHeight) + ";border-radius:" + px(Q.radius) + ";background:" + Q.bg + ";border:" + Q.border + ";border-image:none;box-shadow:none;overflow:visible;}",
      B + "#quest-track::before{content:'';position:absolute;inset:-" + px(Q.hit) + ";}",
      B + "#quest-track #quest-kicker{font-size:" + px(Q.kickerSize) + ";line-height:1.2;margin:0;letter-spacing:.12em;}",
      B + "#quest-track #hud-goal{font-size:" + px(Q.goalSize) + ";line-height:" + (Q.lineHeight || 1.2) + ";-webkit-line-clamp:" + (Q.lines || 2) + ";max-height:" + (Q.goalSize * (Q.lineHeight || 1.2) * (Q.lines || 2) + 1).toFixed(1) + "px;}"
    ].map(function (r) { return r.replace(/;(?=[^{}]*})/g, " !important;").replace(/([^;{])}$/, "$1 !important}"); }).join("\n"); // beats the reskin plate (also !important) by specificity
    document.head.appendChild(el);
  }
  function ensureCss() {
    hudCss();
    if (document.getElementById(CSS_ID)) return;
    var s = document.createElement("style");
    s.id = CSS_ID;
    s.textContent = [
      "#obj-arrow{position:absolute;z-index:var(--quest-z,1);pointer-events:none;width:auto;height:auto;margin:0;border:none;border-radius:0;background:transparent;box-shadow:none;animation:none;display:flex;flex-direction:column;align-items:center;gap:5px;}",
      "#obj-arrow.hidden{display:none;}",
      "#obj-arrow[data-edge=left]{flex-direction:row;align-items:center;}",
      "#obj-arrow[data-edge=right]{flex-direction:row-reverse;align-items:center;}",
      "#obj-arrow[data-edge=top]{flex-direction:column;}",
      "#obj-arrow[data-edge=bottom]{flex-direction:column-reverse;}",
      "#obj-arrow .obj-ptr{display:block;flex:none;width:var(--quest-ptr-l,28px);height:var(--quest-ptr-w,12px);overflow:visible;border:none;background:transparent;filter:drop-shadow(0 0 3px #000) drop-shadow(0 0 8px var(--quest-ptr-glow,rgba(255,176,80,.95)));transform-origin:50% 50%;color:var(--quest-ptr-fill,#ffb067);}",
      "#obj-arrow .obj-ptr polygon{fill:currentColor;stroke:var(--quest-ptr-stroke,#3a1408);stroke-width:var(--quest-ptr-sw,1.4);stroke-linejoin:round;}",
      "#obj-arrow.on-target .obj-ptr{color:var(--quest-ptr-fill-on,#ffe7b0);}",
      "#obj-arrow .obj-lab{pointer-events:none;white-space:nowrap;font:700 12px/1.15 system-ui,sans-serif;letter-spacing:.02em;color:#fff3d2;text-shadow:0 1px 2px #000,0 0 8px #000,0 0 2px #000;padding:3px 8px;border-radius:999px;background:rgba(28,16,10,.82);border:1px solid rgba(255,200,120,.65);box-shadow:0 0 10px rgba(255,160,60,.35);}",
      "#obj-arrow.on-target .obj-lab{border-color:#ffe7b0;background:rgba(40,22,10,.9);}",
      "#obj-arrow.no-label{gap:0;}",
      "#obj-arrow.no-label .obj-lab{display:none;}",
      "#obj-arrow::after{content:none;display:none;}"
    ].join("\n");
    document.head.appendChild(s);
  }

  function ptrCfg() {
    var p = (cfg().pointer) || {};
    return {
      kind: p.kind || "arrow",
      length: p.length || 28,
      width: p.width || 12,
      head: p.head || 14,
      tailW: p.tailW || 3.5,
      stroke: p.stroke == null ? 1.4 : p.stroke,
      fill: p.fill || "#ffb067",
      fillOnTarget: p.fillOnTarget || "#ffe7b0",
      strokeColor: p.strokeColor || "#3a1408",
      glow: p.glow || "rgba(255,176,80,.95)"
    };
  }

  function layerCfg() {
    var L = (cfg().layer) || {};
    return {
      zIndex: L.zIndex == null ? 1 : +L.zIndex,
      pointerEvents: L.pointerEvents || "none"
    };
  }

  function applyPtrVars(el) {
    var p = ptrCfg();
    var L = layerCfg();
    var host = el || document.documentElement;
    host.style.setProperty("--quest-ptr-l", p.length + "px");
    host.style.setProperty("--quest-ptr-w", p.width + "px");
    host.style.setProperty("--quest-ptr-fill", p.fill);
    host.style.setProperty("--quest-ptr-fill-on", p.fillOnTarget);
    host.style.setProperty("--quest-ptr-stroke", p.strokeColor);
    host.style.setProperty("--quest-ptr-sw", String(p.stroke));
    host.style.setProperty("--quest-ptr-glow", p.glow);
    host.style.setProperty("--quest-z", String(L.zIndex));
    if (el) {
      el.style.zIndex = String(L.zIndex);
      el.style.pointerEvents = L.pointerEvents;
    }
  }

  function makePtrSvg() {
    var p = ptrCfg();
    var L = p.length, W = p.width, H = Math.min(p.head || 14, L), tw = Math.min(p.tailW || 3.5, W - 0.5);
    var mid = W / 2;
    var shaft = Math.max(0, L - H);
    var y1 = mid - tw / 2, y2 = mid + tw / 2;
    var raw = [0, y1, shaft, y1, shaft, 0, L, mid, shaft, W, shaft, y2, 0, y2];
    var pts = [];
    var i;
    for (i = 0; i < raw.length; i += 2) pts.push(raw[i].toFixed(2) + "," + raw[i + 1].toFixed(2));
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "obj-ptr");
    svg.setAttribute("viewBox", "0 0 " + L + " " + W);
    svg.setAttribute("width", String(L));
    svg.setAttribute("height", String(W));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    var poly = document.createElementNS(ns, "polygon");
    poly.setAttribute("points", pts.join(" "));
    svg.appendChild(poly);
    return svg;
  }

  function ensureDom() {
    var el = document.getElementById("obj-arrow");
    if (!el) return null;
    ensureCss();
    applyPtrVars(el);
    if (showLabel()) el.classList.remove("no-label");
    else el.classList.add("no-label");
    var ptr = el.querySelector(".obj-ptr");
    var isSvg = ptr && ptr.tagName && ptr.tagName.toLowerCase() === "svg" && ptr.querySelector("polygon");
    if (!isSvg) {
      if (ptr && ptr.parentNode) ptr.parentNode.removeChild(ptr);
      ptr = makePtrSvg();
      var lab = el.querySelector(".obj-lab");
      if (lab) el.insertBefore(ptr, lab);
      else el.appendChild(ptr);
    }
    if (!el.querySelector(".obj-lab")) {
      var lab2 = document.createElement("span");
      lab2.className = "obj-lab";
      el.appendChild(lab2);
    }
    return el;
  }

  function forwardExit(world) {
    if (!world) return null;
    var props = world.props || [];
    var i, p;
    if (world.exit) {
      for (i = 0; i < props.length; i++) {
        p = props[i];
        if (p.kind === "exit" && !p.town && Math.hypot((p.x || 0) - world.exit.x, (p.y || 0) - world.exit.y) < 1.2) {
          return p;
        }
      }
    }
    for (i = 0; i < props.length; i++) {
      p = props[i];
      if (p.kind === "exit" && !p.town) return p;
    }
    var gate = null;
    for (i = 0; i < props.length; i++) if (props[i].kind === "gate") { gate = props[i]; break; }
    if (gate) return gate;
    if (world.exit) return { kind: "exit", name: "Far Arch", x: world.exit.x, y: world.exit.y };
    return null;
  }

  /* v93q (Tink: Scott ran the line to the arrow in bigger zones too): the quest pointer (edge compass, ground beacon, minimap star)
     waits pointerDelay.sec seconds of play in a new wild zone or dungeon before it shows, so the zone is explored first.
     It shows at once when the far arch has been seen (explored) or the zone was already passed (its next zone is open). */
  function held(world) {
    var o = state(), w = world || (o && o.world), pl = o && o.player, d = cfg().pointerDelay;
    if (!w || !pl || !d || d.enabled === false) return false;
    if ((d.kinds || ["wild", "dungeon"]).indexOf(w.kind) < 0) return false;
    var now = pl.playSeconds || 0;
    if (w.qT0 == null || w.qT0 > now) w.qT0 = now;
    if (now - w.qT0 >= (d.sec || 0)) return false;
    if (d.liftOnExitSeen !== false && w.explored && w.exit && w.explored[Math.floor(w.exit.y) * w.w + Math.floor(w.exit.x)]) return false;
    var here = zoneById(w.id), wp = (pl.progress && pl.progress.waypoints) || {};
    if (d.liftIfPassed !== false && here && here.unlocks && wp[here.unlocks]) return false;
    return true;
  }
  function heldLeft() { var o = state(), w = o && o.world, d = cfg().pointerDelay; if (!held()) return 0; return Math.max(0, (d.sec || 0) - ((o.player.playSeconds || 0) - w.qT0)); }

  function target(quest) {
    var o = state();
    if (!o || !o.world || !o.player) return null;
    if (held(o.world)) return null;
    var w = o.world, pl = o.player, a = quest;
    /* TTPC-318: side quests have their own teal pointer; the gold pointer keeps the main story quest. */
    if (a && a.kind === "side" && sideCfg().enabled !== false) { a = mainQuest(); if (a && a.kind === "side") return null; }
    if (!a || a.ui) return null;
    var props = w.props || [], n, i;
    if (a.target) {
      for (i = 0; i < props.length; i++) if (props[i].kind === a.target) return { x: props[i].x, y: props[i].y, name: props[i].name, kind: props[i].kind, prop: props[i] };
    }
    if (a.kind === "side") {
      n = (w.monsters || []).filter(function (s) { return !s.dead; }).sort(function (s, r) { return hypot(s.x, s.y, pl.x, pl.y) - hypot(r.x, r.y, pl.x, pl.y); });
      if (n[0]) return { x: n[0].x, y: n[0].y, name: n[0].name, kind: "monster" };
    }
    var need = (a.quest && a.quest.need) || a.need || {};
    if (need.boss) {
      n = (w.monsters || []).find(function (s) { return s.boss && !s.dead; });
      if (n) return { x: n.x, y: n.y, name: n.name, kind: "boss" };
    }
    var ex = forwardExit(w);
    return ex ? { x: ex.x, y: ex.y, name: ex.name, kind: ex.kind, prop: ex } : null;
  }

  function line(quest) {
    if (typeof document !== "undefined") hudCss();
    var L = (cfg().lines) || {};
    if (!quest) return L.keep || "Keep going";
    var need = quest.need || {};
    var world = state() && state().world;
    var here = world ? zoneById(world.id) : null;
    if (need.boss) {
      var key = String(need.boss);
      var names = cfg().bossNames || {};
      return fmt(L.kill || "Kill {name}", { name: names[key] || names[key.toLowerCase()] || "the keeper" });
    }
    if (need.waypoint) {
      var dest = zoneName(need.waypoint);
      if (here && here.unlocks === need.waypoint) {
        var ex = forwardExit(world);
        var exitName = (ex && ex.name) || "exit";
        return fmt(L.through || "Go through the {exit} to the {zone}", { exit: exitName, zone: dest });
      }
      return fmt(L.reach || "Go to the {zone}", { zone: dest });
    }
    var track = (quest.track || "").replace(/\.$/, "");
    if (track && track.length <= 52) return track;
    return quest.name || L.keep || "Keep going";
  }

  function interact(prop) {
    var I = (cfg().interact) || {};
    if (!prop) return I.archFallback || "Take the arch";
    if (prop.kind === "exit" && prop.town) {
      var town = "town";
      try { town = (root.ASHBOUND && typeof root.Pr === "function") ? root.Pr() : town; } catch (e) {}
      return fmt(I.exitTown || "Return to {town}", { town: town });
    }
    if (prop.kind === "exit" || prop.kind === "gate") {
      return fmt(I.exit || "Take the {exit}", { exit: prop.name || "arch" });
    }
    return I.archFallback || "Take the arch";
  }

  function pathInfo(from, dest) {
    var o = state();
    var info = { hint: dest, final: dest, path: null, pathLen: 0, euclid: 0, corners: 0 };
    if (!from || !dest) return info;
    info.euclid = hypot(from.x, from.y, dest.x, dest.y);
    var pts = null;
    if (root.ABMove && typeof root.ABMove.path === "function" && o && o.world) {
      pts = root.ABMove.path(o.world, from, dest);
    }
    info.path = pts;
    if (!pts || !pts.length) {
      info.hint = dest;
      info.pathLen = info.euclid;
      return info;
    }
    var len = 0, i;
    for (i = 1; i < pts.length; i++) len += hypot(pts[i].x, pts[i].y, pts[i - 1].x, pts[i - 1].y);
    info.pathLen = len;
    var look = (cfg().lookAhead) || 5;
    var hint = pts[Math.min(pts.length - 1, 1)];
    var prevDx = 0, prevDy = 0;
    for (i = 1; i < pts.length; i++) {
      var d = hypot(pts[i].x, pts[i].y, from.x, from.y);
      var dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
      hint = pts[i];
      if (i > 1 && d >= 2) {
        var turn = Math.abs(dx * prevDy - dy * prevDx);
        if (turn > 0.15 && d >= 2.2) { info.corners++; break; }
      }
      if (d >= look) break;
      prevDx = dx; prevDy = dy;
    }
    // If the remaining path is short, steer at the destination itself.
    if (len <= look * 0.7) hint = dest;
    info.hint = hint;
    return info;
  }

  var HBC = null; /* v90v-perf: HUD node rects are re-read at most every arrow.dodgeEveryMs (data/questui.json); hudBoxes(true) forces a fresh read */
  function hudBoxes(fresh) {
    var ttl = ((cfg().arrow || {}).dodgeEveryMs);
    var tn = (root.performance && performance.now) ? performance.now() : Date.now();
    if (!fresh && HBC && ttl > 0 && tn - HBC.t < ttl) return HBC.v;
    var v = hudBoxes0(); HBC = { t: tn, v: v }; return v;
  }
  function hudBoxes0() {
    var ids = ["#btn-mute", "#life-orb", "#mana-orb", "#stam-bar", "#skill-0", "#skill-1", "#skill-2", "#skill-3", "#skill-ult", "#btn-attack", "#belt-left", "#belt-right", "#joystick", "#dock", "#minimap", "#quest-track", "#topbar", "#toasts", "#hint", "#tutor", "#act-banner", "#quest-banner"];
    var out = [];
    for (var i = 0; i < ids.length; i++) {
      var el = document.querySelector(ids[i]);
      if (!el || !el.getBoundingClientRect || el.offsetParent === null) continue;
      if (el.classList && el.classList.contains("hidden")) continue;
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, id: ids[i] });
    }
    return out;
  }
  function overlaps(x, y, r, boxes) {
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      if (x + r > b.left && x - r < b.right && y + r > b.top && y - r < b.bottom) return b;
    }
    return null;
  }

  // Sit the compass on a true screen edge, never on the hero in the middle.
  function placeOnEdge(cx, cy, hx, hy, vw, vh, originPt) {
    var e = cfg().edge || {};
    var pad = e.pad || 20, top = e.top || 86, bottom = e.bottom || 150, side = e.side || 18;
    var s = (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0, bottom: 0 };
    top += s.top; bottom += s.bottom; side = side; // side is applied per-edge below
    var dx = hx - cx, dy = hy - cy;
    if (!dx && !dy) { dx = 0; dy = 1; }
    var absx = Math.abs(dx), absy = Math.abs(dy);
    var boxes = hudBoxes();
    var x0 = originPt.left, y0 = originPt.top;
    var left = x0 + side + s.left, right = x0 + vw - side - s.right, up = y0 + top, down = y0 + vh - bottom;
    // Prefer left/right when the bottom band is the HUD (phone landscape).
    var edge;
    if (absy >= absx * 1.15 && dy > 0) edge = dx >= 0 ? "right" : "left";
    else if (absy >= absx && dy < 0) edge = "top";
    else if (absx >= absy && dx > 0) edge = "right";
    else if (absx >= absy && dx < 0) edge = "left";
    else edge = dy > 0 ? (dx >= 0 ? "right" : "left") : "top";

    var x, y;
    if (edge === "left" || edge === "right") {
      x = edge === "left" ? left : right;
      var t = dx ? ((x - x0 - cx) / dx) : 0;
      y = y0 + cy + dy * Math.max(t, 0);
      y = Math.max(up, Math.min(down, y));
    } else {
      y = edge === "top" ? up : down;
      var t2 = dy ? ((y - y0 - cy) / dy) : 0;
      x = x0 + cx + dx * Math.max(t2, 0);
      x = Math.max(left, Math.min(right, x));
    }
    // Slide along the edge if we landed on a HUD box; if the edge is packed, step inward.
    var rad = 36, hit, guard = 0, step = 16;
    while ((hit = overlaps(x, y, rad, boxes)) && guard++ < 28) {
      if (edge === "left" || edge === "right") {
        var midY = (hit.top + hit.bottom) / 2;
        var ny = y + (y <= midY ? -step : step);
        if (ny >= up && ny <= down) y = ny;
        else x += (edge === "left" ? step : -step);
      } else {
        var midX = (hit.left + hit.right) / 2;
        var nx = x + (x <= midX ? -step : step);
        if (nx >= left && nx <= right) x = nx;
        else y += (edge === "top" ? step : -step);
      }
    }
    // Still covered (toasts + tutor stacking on a phone): nudge toward the playfield.
    guard = 0;
    while ((hit = overlaps(x, y, rad, boxes)) && guard++ < 16) {
      if (edge === "left") x += step;
      else if (edge === "right") x -= step;
      else if (edge === "top") y += step;
      else y -= step;
    }
    return { x: x - x0, y: y - y0, edge: edge, ang: Math.atan2(dy, dx) };
  }

  var ADJ = null, HOC = null;
  function hostOrg() { // v90v-perf: the HUD layer's origin only moves with a resize / safe-area change, so it is read with the HUD boxes' cadence
    var ttl = ((cfg().arrow || {}).dodgeEveryMs), tn = (root.performance && performance.now) ? performance.now() : Date.now();
    if (HOC && ttl > 0 && tn - HOC.t < ttl) return HOC.v;
    var host = document.getElementById("hud") || document.getElementById("ui") || document.body, hr = host.getBoundingClientRect();
    HOC = { t: tn, v: { left: hr.left, top: hr.top } }; return HOC.v;
  }
  function placeArrow(quest, tgt) {
    var el = ensureDom();
    if (!el) return;
    var o = state();
    var play = o && o.mode === "play" && o.player && o.world && !o.ui.panel && !o.ui.talk;
    var a = play ? (tgt || target(quest)) : null;
    if (!a) { el.classList.add("hidden"); lastDebug = { mode: "hidden" }; separateSideArrow(); return; }
    var pl = o.player, vw = o.view.w, vh = o.view.h;
    var route = pathInfo(pl, a);
    var hereR = (cfg().hereTiles) || 1.2;
    var dist = route.pathLen || route.euclid;
    var near = hypot(pl.x, pl.y, a.x, a.y) <= hereR;
    var A = (cfg().arrow) || {};
    var exitName = a.name || A.objective || "Objective";
    var lab = el.querySelector(".obj-lab");
    var ptr = el.querySelector(".obj-ptr");
    var scrFinal = isoScr(a.x, a.y);
    var scrHint = isoScr(route.hint.x, route.hint.y);
    var pad = (cfg().edge) || {};
    var inward = 28, topM = pad.top || 86, botM = pad.bottom || 150, sideM = pad.side || 18;
    var sA = (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0, bottom: 0 };
    topM += sA.top; botM += sA.bottom;
    var onScreen = scrFinal.x > sideM + sA.left && scrFinal.x < vw - sideM - sA.right && scrFinal.y > topM && scrFinal.y < vh - botM;
    var label, ang, px, py, mode, placedEdge = "";
    if (near || onScreen) {
      mode = near ? "here" : "on-target";
      el.classList.add("on-target");
      px = scrFinal.x;
      py = Math.max(topM, scrFinal.y - 10);
      ang = Math.PI / 2;
      label = near ? fmt(A.take || "Take the {exit}", { exit: exitName }) : (fmt(A.here || "Here", {}) + " · " + exitName);
    } else {
      mode = "edge";
      el.classList.remove("on-target");
      var org = hostOrg();
      var placed = placeOnEdge(vw / 2, vh / 2, scrHint.x, scrHint.y, vw, vh, org);
      px = placed.x; py = placed.y; ang = placed.ang; placedEdge = placed.edge;
      var tiles = Math.max(1, Math.round(dist));
      label = exitName + " · " + fmt(A.tiles || "{n} tiles", { n: tiles });
    }
    if (lab) lab.textContent = label;
    if (ptr) ptr.style.transform = "rotate(" + ang + "rad)";
    el.classList.remove("hidden");
    var edge = (mode === "edge" && placedEdge) ? placedEdge : "";
    if (edge) el.setAttribute("data-edge", edge);
    else el.removeAttribute("data-edge");
    var shift = "translate(-50%,-50%)";
    if (mode === "here" || mode === "on-target") shift = "translate(-50%,-100%)";
    else if (edge === "left") shift = "translate(0,-50%)";
    else if (edge === "right") shift = "translate(-100%,-50%)";
    else if (edge === "top") shift = "translate(-50%,0)";
    else if (edge === "bottom") shift = "translate(-50%,-100%)";
    el.style.left = px + "px";
    el.style.top = py + "px";
    el.style.transform = shift;
    // The label is wider than the pointer: if the real box still lands on a HUD control
    // (e.g. Gear/dock in the bottom band on a phone), slide it off along the edge.
    /* v90v-perf: the HUD-dodge below reads layout (getBoundingClientRect on ~20 HUD nodes + the pill) after the style writes above, which forces a
       reflow every frame. The nudge it finds is the same for a few frames, so it is measured every data/questui.json arrow.dodgeEveryMs (default 120 ms)
       and re-applied as an offset on the frames between; a new edge or a >36 px move of the base position measures again. 0 = every frame (old). */
    var dodgeMs = A.dodgeEveryMs != null ? +A.dodgeEveryMs : 120, nowT = (root.performance && performance.now) ? performance.now() : Date.now();
    if (mode === "edge" && dodgeMs > 0 && ADJ && ADJ.edge === edge && nowT - ADJ.t < dodgeMs && Math.abs(px - ADJ.bx) < 36 && Math.abs(py - ADJ.by) < 36) {
      px += ADJ.dx; py += ADJ.dy; el.style.left = px + "px"; el.style.top = py + "px";
    } else if (mode === "edge") {
      var bx0 = px, by0 = py;
      var hb = hudBoxes(true), g;
      for (g = 0; g < 8; g++) {
        var r = el.getBoundingClientRect(), hit = null, k;
        for (k = 0; k < hb.length; k++) {
          var b = hb[k];
          if (r.right > b.left + 2 && r.left < b.right - 2 && r.bottom > b.top + 2 && r.top < b.bottom - 2) { hit = b; break; }
        }
        if (!hit) break;
        if (edge === "left" || edge === "right") {
          py += (r.top + r.bottom) / 2 <= (hit.top + hit.bottom) / 2 ? -(r.bottom - hit.top + 4) : (hit.bottom - r.top + 4);
          py = Math.max(r.height / 2 + 4, Math.min(vh - r.height / 2 - 4, py));
          el.style.top = py + "px";
        } else {
          px += (r.left + r.right) / 2 <= (hit.left + hit.right) / 2 ? -(r.right - hit.left + 4) : (hit.right - r.left + 4);
          px = Math.max(r.width / 2 + 4, Math.min(vw - r.width / 2 - 4, px));
          el.style.left = px + "px";
        }
      }
      // v84i: a top/bottom edge label is centred on the pointer, so near a corner half of it could hang off the screen
      // (seen as "Way Down · 79 tiles" cut at the right edge). Keep the whole box inside the safe area.
      var si = (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0, bottom: 0 };
      var rb = el.getBoundingClientRect(), lo = (si.left || 0) + 4, hi = vw - (si.right || 0) - 4;
      if (rb.width && rb.right > hi) { px -= rb.right - hi; el.style.left = px + "px"; }
      else if (rb.width && rb.left < lo) { px += lo - rb.left; el.style.left = px + "px"; }
      var tp = (si.top || 0) + 4, bt = vh - (si.bottom || 0) - 4;
      if (rb.height && rb.bottom > bt) { py -= rb.bottom - bt; el.style.top = py + "px"; }
      else if (rb.height && rb.top < tp) { py += tp - rb.top; el.style.top = py + "px"; }
      ADJ = { edge: edge, t: nowT, bx: bx0, by: by0, dx: px - bx0, dy: py - by0 };
    } else ADJ = null;
    lastDebug = {
      mode: mode, label: label, target: { x: a.x, y: a.y, name: a.name, kind: a.kind },
      hint: { x: route.hint.x, y: route.hint.y }, pathLen: +((route.pathLen || 0).toFixed(2)),
      euclid: +((route.euclid || 0).toFixed(2)), pathTiles: route.path ? route.path.length : 0,
      arrow: { x: px, y: py, ang: ang, edge: edge }, onScreen: onScreen, near: near, dist: dist,
      pointer: { kind: ptrCfg().kind, length: ptrCfg().length, width: ptrCfg().width },
      layer: { zIndex: layerCfg().zIndex, pointerEvents: layerCfg().pointerEvents },
      showLabel: showLabel()
    };
    separateSideArrow();
  }

  function glow(ctx, world, project, tile) {
    if (!ctx || !project) return;
    var o = state();
    if (!o || !o.player || (o.ui && o.ui.panel)) return;
    var a = target(null);
    // target() needs the current quest; index.html passes it when hooked, but
    // we also accept a stashed last target from placeArrow / a live lookup.
    if (typeof arguments[4] === "object" && arguments[4] && arguments[4].x != null) a = arguments[4];
    else {
      // When called as glow(ctx,world,project,tile) the hook should pass the target as 5th arg.
    }
    if (!a) return;
    var P = project(a.x, a.y);
    var t = (o.time || 0), k = 0.5 + 0.5 * Math.sin(t * 3.2);
    var r = tile * (1.15 + 0.22 * k);
    ctx.save();
    ctx.translate(P.x, P.y);
    // Ground ring, squashed in iso.
    ctx.save();
    ctx.scale(1, (root.ISO && root.ISO.on) ? 0.55 : 0.6);
    var G = ctx.createRadialGradient(0, 0, r * 0.12, 0, 0, r);
    G.addColorStop(0, "rgba(255,210,110," + (0.42 + 0.25 * k) + ")");
    G.addColorStop(0.55, "rgba(255,150,40," + (0.2 + 0.14 * k) + ")");
    G.addColorStop(1, "rgba(255,120,30,0)");
    ctx.fillStyle = G;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1.6, tile * 0.07);
    ctx.strokeStyle = "rgba(255,220,150," + (0.6 + 0.35 * k) + ")";
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // Vertical beacon shaft so the target reads as a place, not a floor stain.
    var h = tile * (2.4 + 0.5 * k);
    var shaft = ctx.createLinearGradient(0, 0, 0, -h);
    shaft.addColorStop(0, "rgba(255,200,90," + (0.55 + 0.2 * k) + ")");
    shaft.addColorStop(0.55, "rgba(255,170,60," + (0.22 + 0.12 * k) + ")");
    shaft.addColorStop(1, "rgba(255,180,80,0)");
    ctx.fillStyle = shaft;
    ctx.beginPath();
    ctx.moveTo(-tile * 0.18, 0);
    ctx.lineTo(tile * 0.18, 0);
    ctx.lineTo(tile * 0.05, -h);
    ctx.lineTo(-tile * 0.05, -h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(255,230,160," + (0.55 + 0.35 * k) + ")";
    ctx.beginPath();
    ctx.ellipse(0, -h, tile * 0.16, tile * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }


  /* ---------- TTPC-318 side quest pointer (teal), separate from the gold main story pointer ---------- */
  function sideCfg() { return cfg().sidePointer || {}; }
  function mainQuest() {
    var o = state(), pl = o && o.player; if (!pl || !pl.progress) return null;
    var D = root.ASHBOUND_DATA || {}, list = (D.quests || (D.content && D.content.quests) || []);
    if (!list.length) return null;
    var pr = pl.progress, bs = pr.bosses || {};
    function done(t) {
      var nd = t.need || {};
      if (nd.boss === true) return !!(pr.bossDefeated || bs.veyra);
      if (typeof nd.boss === "string") return !!bs[nd.boss];
      if (nd.enter) return !!((pr.seen && pr.seen.entered && pr.seen.entered[nd.enter]) || (nd.orWaypoint && pr.waypoints && pr.waypoints[nd.orWaypoint]));
      if (nd.waypoint) return !!(pr.waypoints && pr.waypoints[nd.waypoint]);
      return false;
    }
    var arr = list.map(function (t) { var c = {}; for (var k in t) c[k] = t[k]; c.done = done(t); return c; });
    var n = arr.find(function (t) { return !t.done; });
    if (n && pickHere) n = pickHere(arr, n, o.world);
    return n ? { id: n.id, name: n.name, quest: n, need: n.need, kind: "main" } : null;
  }
  function sideEntry() {
    var o = state(); if (!o || !o.player || !o.world || sideCfg().enabled === false) return null;
    return root.ABCampaign && ABCampaign.pointerSide ? ABCampaign.pointerSide(o.player, o.world) : null;
  }
  function sideValid(p) { return p && typeof p.x === "number" && typeof p.y === "number" && isFinite(p.x) && isFinite(p.y); }
  function sideRoute(sq, w, pl) {
    var routes = root.ABZones && root.ABZones.sideRoutes ? root.ABZones.sideRoutes() : {};
    var r = routes[sq.destination];
    if (!r || !sideValid(r.prop)) return null;
    var pr = r.prop;
    var bossBlocks = r.blocked || (w.kind === "boss" && pr.kind === "exit" && (w.monsters || []).some(function (m) { return m && m.boss && !m.dead; }));
    if (bossBlocks) {
      var boss = (w.monsters || []).find(function (m) { return m && m.boss && !m.dead && sideValid(m); });
      if (boss) return { x: boss.x, y: boss.y, name: boss.name, kind: "boss", side: true, ready: sq.ready };
    }
    return { x: pr.x, y: pr.y, name: sq.ready ? "Return to " + sq.npcName : zoneName(sq.destination),
      kind: pr.kind, prop: pr, side: true, ready: sq.ready, via: r.next };
  }
  /* r457: an accepted side quest shows its teal guide at once. The exploration delay still applies to the gold main pointer. */
  function sideTarget() {
    var o = state(); if (!o || !o.world || !o.player) return null;
    var sq = sideEntry(); if (!sq) return null;
    var t = sideResolve(sq, o.world, o.player);
    if (t) { t.questId = sq.id; t.destination = sq.destination; }
    return t;
  }
  function sideResolve(sq, w, pl) {
    var ms, i, best = null, bd = Infinity, m;
    if (sq.inTown) {
      var props = w.props || [];
      var npc = props.find(function (p) { return sideValid(p) && p.kind === "npc" && p.uid === sq.npc; }) ||
                props.find(function (p) { return sideValid(p) && p.kind === "npc" && p.name === sq.npcName; });
      return npc ? { x: npc.x, y: npc.y, name: sq.npcName, kind: "npc", side: true, ready: true } : null;
    }
    if (sq.ready || w.kind === "rift" || w.id !== sq.destination) return sideRoute(sq, w, pl);
    /* only enemies whose death advances this quest (ABCampaign.onKill) */
    ms = (w.monsters || []).filter(function (s) { return sideValid(s) && !s.dead && !s.friendly && !s.summoner && !!s.xp; });
    var label = sq.named && sq.targetName ? sq.targetName : sq.name;
    if (sq.named && sq.targetName) {
      var exact = ms.filter(function (s) { return s.name === sq.targetName; });
      ms = exact.length ? exact : ms.filter(function (s) { return s.packId === "named"; });
    }
    for (i = 0; i < ms.length; i++) { m = ms[i]; var d = hypot(m.x, m.y, pl.x, pl.y); if (d < bd) { bd = d; best = m; } }
    if (best) return { x: best.x, y: best.y, name: label, kind: "monster", side: true };
    /* nothing left here that counts: lead out of the zone */
    var out = sideRoute({ ready: true, destination: sq.town, npcName: sq.npcName }, w, pl);
    if (out) { out.name = label; out.ready = false; }
    return out;
  }
  var sideDebug = null;
  function ensureSideDom() {
    var main = document.getElementById("obj-arrow"); if (!main || !main.parentNode) return null;
    var el = document.getElementById("obj-arrow-side");
    if (!el) {
      el = document.createElement("div"); el.id = "obj-arrow-side"; el.className = "obj-arrow-side hidden"; el.setAttribute("aria-hidden", "true");
      el.appendChild(makePtrSvg());
      var lab = document.createElement("span"); lab.className = "obj-lab"; el.appendChild(lab);
      main.parentNode.appendChild(el);
      var C = sideCfg(), st = document.getElementById("ab-sideptr-css");
      if (!st) {
        st = document.createElement("style"); st.id = "ab-sideptr-css";
        st.textContent = "#obj-arrow-side{position:absolute;z-index:var(--quest-z,1);pointer-events:none;display:flex;gap:4px;align-items:center;color:" + (C.color || "#6fe3e0") + ";}" +
          "#obj-arrow-side.hidden{display:none;}" +
          "#obj-arrow-side[data-edge=left]{flex-direction:row;}#obj-arrow-side[data-edge=right]{flex-direction:row-reverse;}#obj-arrow-side[data-edge=top]{flex-direction:column;}#obj-arrow-side[data-edge=bottom]{flex-direction:column-reverse;}" +
          "#obj-arrow-side .obj-ptr{display:block;flex:none;width:var(--quest-ptr-l,28px);height:var(--quest-ptr-w,12px);overflow:visible;filter:drop-shadow(0 0 3px #000) drop-shadow(0 0 5px " + (C.color || "#6fe3e0") + ");}" +
          "#obj-arrow-side .obj-ptr polygon{fill:currentColor;stroke:" + (C.stroke || "#0b2f33") + ";stroke-width:1.4;stroke-linejoin:round;}" +
          "#obj-arrow-side .obj-lab{pointer-events:none;white-space:nowrap;font:700 11px/1.15 system-ui,sans-serif;color:" + (C.label || "#e3fbff") + ";text-shadow:0 1px 2px #000;padding:1px 5px;border-radius:6px;border:1px solid " + (C.labelBorder || "rgba(111,227,224,.75)") + ";background:" + (C.labelBg || "rgba(8,30,34,.88)") + ";}" +
          "#obj-arrow-side.no-label .obj-lab{display:none;} body.panel-open #obj-arrow-side{display:none;}";
        document.head.appendChild(st);
      }
    }
    applyPtrVars(el);
    el.classList.toggle("no-label", !showLabel());
    return el;
  }
  function placeSideArrow() {
    if (typeof document === "undefined") return;
    var el = ensureSideDom(); if (!el) return;
    var o = state();
    var play = o && o.mode === "play" && o.player && o.world && !o.ui.panel && !o.ui.talk;
    var a = play ? sideTarget() : null;
    if (!a) { el.classList.add("hidden"); sideDebug = null; return; }
    var pl = o.player, vw = o.view.w, vh = o.view.h;
    var route = pathInfo(pl, a);
    var hereR = cfg().hereTiles || 1.2;
    var dist = route.pathLen || route.euclid;
    var near = hypot(pl.x, pl.y, a.x, a.y) <= hereR;
    var pad = cfg().edge || {}, A = cfg().arrow || {};
    var topM = pad.top || 86, botM = pad.bottom || 150, sideM = pad.side || 18;
    var sA = (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0, bottom: 0 };
    topM += sA.top; botM += sA.bottom;
    var scrFinal = isoScr(a.x, a.y), scrHint = isoScr(route.hint.x, route.hint.y);
    var onScreen = scrFinal.x > sideM + sA.left && scrFinal.x < vw - sideM - sA.right && scrFinal.y > topM && scrFinal.y < vh - botM;
    var px, py, ang, edge = "", mode;
    var pre = (sideCfg().prefix || "Side") + " \u00b7 ";
    var label;
    if (near || onScreen) {
      mode = near ? "here" : "on-target"; el.classList.add("on-target");
      px = scrFinal.x; py = Math.max(topM, scrFinal.y - 34);
      ang = Math.PI / 2;
      label = pre + (a.name || "Objective");
    } else {
      mode = "edge"; el.classList.remove("on-target");
      var placed = placeOnEdge(vw / 2, vh / 2, scrHint.x, scrHint.y, vw, vh, hostOrg());
      px = placed.x; py = placed.y; ang = placed.ang; edge = placed.edge || "";
      label = pre + (a.name || "Objective") + " \u00b7 " + fmt(A.tiles || "{n} tiles", { n: Math.max(1, Math.round(dist)) });
    }
    var lab = el.querySelector(".obj-lab"); if (lab) lab.textContent = label;
    var ptr = el.querySelector(".obj-ptr"); if (ptr) ptr.style.transform = "rotate(" + ang + "rad)";
    if (edge) el.setAttribute("data-edge", edge); else el.removeAttribute("data-edge");
    var shift = "translate(-50%,-50%)";
    if (mode !== "edge") shift = "translate(-50%,-100%)";
    else if (edge === "left") shift = "translate(0,-50%)";
    else if (edge === "right") shift = "translate(-100%,-50%)";
    else if (edge === "top") shift = "translate(-50%,0)";
    else if (edge === "bottom") shift = "translate(-50%,-100%)";
    el.style.left = px + "px"; el.style.top = py + "px"; el.style.transform = shift;
    el.classList.remove("hidden");
    sideDebug = { mode: mode, label: label, target: { x: a.x, y: a.y, name: a.name, kind: a.kind, ready: !!a.ready, questId: a.questId, destination: a.destination }, arrow: { x: px, y: py }, base: { x: px, y: py } };
    separateSideArrow();
  }
  /* if the teal pointer lands on the gold one, stack it just above / below it so both stay readable */
  function separateSideArrow() {
    var el = document.getElementById("obj-arrow-side"), main = document.getElementById("obj-arrow");
    if (!el || !sideDebug || !sideDebug.base || el.classList.contains("hidden")) return;
    var px = sideDebug.base.x, py = sideDebug.base.y;
    if (main && !main.classList.contains("hidden")) {
      var mx = parseFloat(main.style.left), my = parseFloat(main.style.top);
      if (isFinite(mx) && isFinite(my) && Math.abs(mx - px) < 70 && Math.abs(my - py) < 26) {
        var o = state(), vh = (o && o.view && o.view.h) || 390;
        var up = my - 32, down = my + 32;
        if (el.getAttribute("data-edge") === "top") py = down;
        else if (el.getAttribute("data-edge") === "bottom") py = up;
        else py = up >= 60 ? up : Math.min(vh - 40, down);
      }
    }
    el.style.top = py + "px";
    sideDebug.arrow.y = py;
  }
  function sideGlow(ctx, project, tile) {
    try {
      var o = state(); if (!ctx || !project || !o || !o.player || (o.ui && o.ui.panel) || o.mode !== "play") return;
      var a = sideTarget(); if (!a) return;
      var P = project(a.x, a.y), t = o.time || 0, k = 0.5 + 0.5 * Math.sin(t * 3.2), r = tile * (0.95 + 0.18 * k);
      var c = sideCfg().beacon || "111,227,224";
      ctx.save(); ctx.translate(P.x, P.y); ctx.scale(1, (root.ISO && root.ISO.on) ? 0.55 : 0.6);
      var G = ctx.createRadialGradient(0, 0, r * 0.12, 0, 0, r);
      G.addColorStop(0, "rgba(" + c + "," + (0.4 + 0.22 * k) + ")"); G.addColorStop(1, "rgba(" + c + ",0)");
      ctx.fillStyle = G; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = Math.max(1.4, tile * 0.06); ctx.strokeStyle = "rgba(" + c + "," + (0.6 + 0.3 * k) + ")";
      ctx.setLineDash([tile * 0.18, tile * 0.12]);
      ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    } catch (e) {}
  }

  // v91j: the vector mini map (js/ab-minimap.js) asks for the target here and draws its own quest star / edge arrow.
  function minimapTarget() {
    var a = lastDebug && lastDebug.target;
    if (!a && state()) a = target(null);
    return a || null;
  }

  function drawMinimap(ctx, world, map) {
    if (!ctx || !world || !map) return;
    var a = lastDebug && lastDebug.target;
    if (!a && state()) a = target(null);
    if (!a) return;
    var ox = map.ox || 0, oy = map.oy || 0, tw = map.tw || 1, th = map.th || 1;
    var x = (a.x - ox) * tw, y = (a.y - oy) * th;
    var mm = cfg().minimap || {};
    var sz = mm.size || 8;
    var t = (state() && state().time) || 0;
    var pulse = 0.75 + 0.25 * Math.sin(t * 4);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(pulse, pulse);
    ctx.beginPath();
    ctx.moveTo(0, -sz);
    ctx.lineTo(sz * 0.65, 0);
    ctx.lineTo(0, sz);
    ctx.lineTo(-sz * 0.65, 0);
    ctx.closePath();
    ctx.fillStyle = mm.fill || "#ffe08a";
    ctx.strokeStyle = mm.stroke || "#3a1408";
    ctx.lineWidth = 1.4;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  var lastDebug = { mode: "init" };
  function debug() { return lastDebug; }

  // v84m2: the tracker follows where the hero actually is. If the hero stands in a later act than the first open main
  // step (a staging test jump, or TEST tools > Go to zone), show the first open step of that act instead, skipping
  // "reach the act town" when already out in that act's wild zones. In order play this never changes the step.
  function questAct(list, k) {
    for (var i = k; i >= 0; i--) {
      var nd = list[i].need || {}, z = zoneById(nd.waypoint || nd.enter);
      if (z && z.act) return z.act;
    }
    return 1;
  }
  function pickHere(list, n, world) {
    if (!n || !world || !list || !list.length) return n;
    var here = zoneById(world.id), A = (here && here.act) || world.act; if (!A) return n;
    var k = list.indexOf(n); if (k < 0 || questAct(list, k) >= A) return n;
    for (var i = k + 1; i < list.length; i++) {
      var q = list[i]; if (q.done || questAct(list, i) !== A) continue;
      var tz = zoneById((q.need || {}).waypoint || (q.need || {}).enter);
      if (tz && tz.kind === "town" && here && here.kind !== "town") continue;
      return q;
    }
    return n;
  }
  root.ABQuestUi = {
    pickHere: pickHere,
    held: held,
    heldLeft: heldLeft,
    hudCss: hudCss,
    cfg: cfg,
    showLabel: showLabel,
    layerCfg: layerCfg,
    line: line,
    target: target,
    placeArrow: placeArrow,
    glow: glow,
    drawMinimap: drawMinimap,
    minimapTarget: minimapTarget,
    interact: interact,
    pathInfo: pathInfo,
    forwardExit: forwardExit,
    debug: debug,
    mainQuest: mainQuest,
    sideTarget: sideTarget,
    sideEntry: sideEntry,
    placeSideArrow: placeSideArrow,
    sideGlow: sideGlow,
    sideDebug: function () { return sideDebug; }
  };
})(self);
