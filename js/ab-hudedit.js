/* v88y HUD editor (TTPC-67, Scott t1191u / t1192u / t1194u): "Edit HUD" in the Menu pauses the game and lets every HUD
   control be dragged and resized (pinch, or - / + on the slim toolbar). Snap guides favour the safe-area edges and corners
   and line up with other controls. The Dynamic Island / safe-area insets are a hard keep-out and controls never overlap.
   The central playfield band is only a soft rule: a control dropped there gets a gentle warning tint.
   Layouts are saved per landscape orientation (island left / island right / no island) and per hand in local device settings
   (staging-prefixed like the other settings), never in the save file, so SAVE_VERSION stays 9.
   Copy layout / Paste layout move a compact code string (centres as % of the safe area, scale per control, viewport).
   Positions ride on the CSS `translate` / `scale` properties, which compose with each element's own `transform`, and they are
   re-applied every animation frame after the HUD layout modules (arc, dodge button) have placed things.
   All numbers and strings: data/ui.json "hudEditor". */
(function (root) {
  "use strict";
  function abVH() { return window.ABViewport && ABViewport.h ? ABViewport.h() : window.innerHeight; } // v92r1: page height incl. the iOS short-launch stretch (js/ab-viewport.js)
  var DEF = {
    enabled: true,
    storageKey: "ashbound.hudLayout",
    pausePanel: "hudedit",
    controls: [],
    scale: { min: 0.6, max: 1.8, step: 0.1 },
    snap: { grid: 10, dist: 7, edgeDist: 12 },
    overlapGap: 2,
    playfield: { x0: 0.3, x1: 0.7, y0: 0.18, y1: 0.66 },
    pinchMinPx: 24,
    toolbar: { hideMs: 3500, top: 4 },
    idleOpacity: { steps: [100, 70, 50], default: 100 },
    defaultLayout: null,
    labels: {}
  };
  var L = {
    menuButton: "Edit HUD", title: "Edit HUD", smaller: "\u2212", bigger: "+", reset: "Reset", copy: "Copy", paste: "Paste",
    cancel: "Cancel", save: "Save", idle: "Fade", show: "Edit HUD", paused: "Paused",
    saved: "HUD layout saved", cancelled: "Edit cancelled", resetDone: "Default layout (tap Save to keep)",
    copied: "Layout copied", copyFail: "Copy failed", pasted: "Layout pasted", pasteBad: "That is not a HUD layout code",
    pasteTitle: "Paste layout code", pasteOk: "Apply", centre: "Centre", overlaps: "Overlaps"
  };
  var st = {
    editing: false, sel: null, draft: null, savedSnap: null, prevPanel: null, side: null,
    ptrs: {}, drag: null, pinch: null, toolbarHidden: false, toolbarTimer: 0, pausedApplied: false,
    lastSig: "", base: {}, boxes: {}, raf: 0, toastT: 0, touched: {}
  };

  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() {
    var h = (D().ui || {}).hudEditor || {}, o = {};
    for (var k in DEF) o[k] = h[k] != null ? h[k] : DEF[k];
    return o;
  }
  function lab(k) { var l = cfg().labels || {}; return l[k] != null ? l[k] : L[k]; }
  function state() { return root.ASHBOUND && ASHBOUND.state; }
  function q(s) { try { return document.querySelector(s); } catch (e) { return null; } }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function r1(v) { return Math.round(v * 10) / 10; }
  function r3(v) { return Math.round(v * 1000) / 1000; }

  /* ---------- storage (device settings, staging prefix) ---------- */
  function store() {
    var C = root.ASHBOUND_CONFIG || {};
    try {
      if (!root.localStorage) return null;
      if (!C.STAGING) return localStorage;
      var P = C.STORAGE_PREFIX || "ashbound-staging:";
      return { getItem: function (k) { return localStorage.getItem(P + k); }, setItem: function (k, v) { localStorage.setItem(P + k, v); } };
    } catch (e) { return null; }
  }
  function loadSaved() {
    var s = store(); if (!s) return { v: 1, idle: null, sides: {} };
    try { var j = JSON.parse(s.getItem(cfg().storageKey) || "null"); if (j && typeof j === "object") { j.sides = j.sides || {}; return j; } } catch (e) {}
    return { v: 1, idle: null, sides: {} };
  }
  function writeSaved(j) {
    var s = store(); if (!s) return false;
    try { s.setItem(cfg().storageKey, JSON.stringify(j)); return true; } catch (e) { return false; }
  }
  var saved = null;
  function savedData() { if (!saved) saved = loadSaved(); return saved; }

  /* ---------- geometry ---------- */
  function insets() { return (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0, bottom: 0 }; }
  function safeRect() {
    var s = insets(), vw = innerWidth, vh = abVH();
    return { l: s.left || 0, t: s.top || 0, r: vw - (s.right || 0), b: vh - (s.bottom || 0), w: vw - (s.left || 0) - (s.right || 0), h: vh - (s.top || 0) - (s.bottom || 0) };
  }
  function sideKey() {
    var s = insets(), o = (s.left || 0) - (s.right || 0);
    var side = o > 1 ? "islandLeft" : o < -1 ? "islandRight" : "none";
    var lh = document.body.classList.contains("left-hand");
    return side + (lh ? "-leftHand" : "");
  }
  function vis(e) {
    if (!e || !e.isConnected) return false;
    var cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    if (e.classList.contains("hidden") && !document.body.classList.contains("hud-editing")) return false;
    var r = e.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  }
  function controls() { return cfg().controls || []; }
  function ctlDef(id) { var c = controls(); for (var i = 0; i < c.length; i++) if (c[i].id === id) return c[i]; return null; }
  function elOf(c) { var e = q(c.sel); return e && vis(e) ? e : null; }
  function rectOf(e) { var r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }
  function clearT(e) { if (e.style.translate) e.style.translate = ""; if (e.style.scale) e.style.scale = ""; e.removeAttribute("data-hud-moved"); }
  function curT(e) {
    var t = (e.style.translate || "").trim().split(/\s+/);
    return { x: parseFloat(t[0]) || 0, y: parseFloat(t[1]) || 0, s: parseFloat(e.style.scale) || 1 };
  }

  /* r362: the staging Test chip is pinned by the default HUD layout to a fixed spot that the side-quest rows of the
     quest tracker now reach, so the closed chip is pushed down to sit just under the tracker instead of covering it. */
  function keepTestBelowQuest(e) {
    if (!e || e.classList.contains("is-open") || !vis(e)) return;
    var qt = document.getElementById("quest-track");
    if (!qt || !vis(qt)) return;
    var qr = qt.getBoundingClientRect(), er = e.getBoundingClientRect(), gap = 6;
    if (er.right <= qr.left || er.left >= qr.right) return;
    if (er.top >= qr.bottom + gap || er.bottom <= qr.top) return;
    var t = curT(e), dy = qr.bottom + gap - er.top;
    var S = safeRect();
    var maxTop = S.b - er.height - 2;
    if (er.top + dy > maxTop) dy = Math.max(0, maxTop - er.top);
    if (dy > 0.05) { e.style.translate = r1(t.x) + "px " + r1(t.y + dy) + "px"; e.setAttribute("data-hud-moved", "1"); }
  }

  /* active layout = draft while editing, else saved for this side */
  /* v89f: the default layout (data/ui.json hudEditor.defaultLayout, Scott's own export) for any side the player has not saved */
  function defaultLay() {
    var d = cfg().defaultLayout, out = {};
    if (!d || d.enabled === false || !d.c) return out;
    var SC = cfg().scale || DEF.scale;
    for (var id in d.c) {
      var a = d.c[id]; if (!ctlDef(id) || !Array.isArray(a) || a.length < 2) continue;
      var x = +a[0], y = +a[1], s = a.length > 2 ? +a[2] : 1;
      if (isFinite(x) && isFinite(y) && isFinite(s)) out[id] = { x: x, y: y, s: r3(clamp(s, SC.min || 0.6, SC.max || 1.8)) };
    }
    return out;
  }
  /* v90o: a saved layout whose four skill buttons still sit exactly on the old v89f default spots (4 3 2 1 from bottom-left) is shown
     in the fixed 1 2 3 4 order. Layouts where any skill button was moved are untouched. Data: ui.json hudEditor.defaultLayout.legacySkillOrder. */
  function fixLegacySkills(sv) {
    var L = (cfg().defaultLayout || {}).legacySkillOrder, ids = ["skill1", "skill2", "skill3", "skill4"], i, a, b, out, tol;
    if (!L || L.enabled === false || !L.c || !sv) return sv;
    tol = +L.tol || 0.35;
    for (i = 0; i < 4; i++) { a = sv[ids[i]]; b = L.c[ids[i]]; if (!a || !b || Math.abs(a.x - b[0]) > tol || Math.abs(a.y - b[1]) > tol) return sv; }
    out = {}; for (i in sv) out[i] = sv[i];
    for (i = 0; i < 4; i++) { a = sv[ids[3 - i]]; out[ids[i]] = { x: a.x, y: a.y, s: a.s }; }
    return out;
  }
  function sideLay(side) { var sv = savedData().sides[side]; return sv && Object.keys(sv).length ? fixLegacySkills(sv) : defaultLay(); }
  function activeSide() { return st.editing && st.draft ? st.draft : sideLay(sideKey()); }
  function entry(id) { var a = activeSide(); return a && a[id] ? a[id] : null; }

  function toSafe(cx, cy, S) { return { x: r1((cx - S.l) / S.w * 100), y: r1((cy - S.t) / S.h * 100) }; }
  function fromSafe(x, y, S) { return { cx: S.l + x / 100 * S.w, cy: S.t + y / 100 * S.h }; }

  /* box of a control if its centre were (cx, cy) at scale s, given its current transform */
  function boxAt(e, cx, cy, s) {
    var r = rectOf(e), t = curT(e), bw = r.w / t.s, bh = r.h / t.s;
    var w = bw * s, h = bh * s;
    return { l: cx - w / 2, t: cy - h / 2, r: cx + w / 2, b: cy + h / 2, w: w, h: h, cx: cx, cy: cy };
  }
  function baseBox(e) { var r = rectOf(e), t = curT(e); var w = r.w / t.s, h = r.h / t.s; return { cx: r.cx - t.x, cy: r.cy - t.y, w: w, h: h }; }

  function applyEntry(e, en, S) {
    var s = en && en.s ? +en.s : 1;
    var t = curT(e);
    if (!en) { clearT(e); return; }
    var bb = baseBox(e);
    var p = fromSafe(+en.x, +en.y, S);
    var dx = p.cx - bb.cx, dy = p.cy - bb.cy;
    // keep inside the safe area (the island / edges are a hard keep-out)
    var hw = bb.w * s / 2, hh = bb.h * s / 2;
    var cx = clamp(bb.cx + dx, S.l + hw, S.r - hw), cy = clamp(bb.cy + dy, S.t + hh, S.b - hh);
    // v92r1: the quest tracker never sits on the hero panel (a short page used to pull it up onto #topbar); data/ui.json hudEditor.keepBelow overrides
    var kb = cfg().keepBelow || { "quest-track": { sel: "#topbar", gap: 4 } }, kbe = kb[e.id], tb = kbe && q(kbe.sel);
    if (tb && vis(tb)) { var tr = tb.getBoundingClientRect(); if (tr.right > cx - hw && tr.left < cx + hw) cy = Math.max(cy, Math.min(S.b - hh, tr.bottom + (+kbe.gap || 0) + hh)); }
    dx = cx - bb.cx; dy = cy - bb.cy;
    if (Math.abs(dx - t.x) > 0.05 || Math.abs(dy - t.y) > 0.05) e.style.translate = r1(dx) + "px " + r1(dy) + "px";
    if (Math.abs(s - t.s) > 0.001) e.style.scale = s === 1 ? "" : String(r3(s));
    if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05 || s !== 1) e.setAttribute("data-hud-moved", "1"); else e.removeAttribute("data-hud-moved");
  }

  /* idle fade */
  function idleValue() {
    var I = cfg().idleOpacity || {}, v = st.editing && st.idleDraft != null ? st.idleDraft : savedData().idle;
    if (v == null) { var dl = cfg().defaultLayout; v = dl && dl.enabled !== false && dl.idle != null ? dl.idle : I.default; }
    return v == null ? 100 : v;
  }
  function applyIdle() {
    var v = idleValue(), on = v < 100 && !st.editing;
    document.documentElement.style.setProperty("--hud-idle", String(v / 100));
    document.body.classList.toggle("hud-idle-on", on);
  }

  var lastTickT = 0;
  function tick() {
    st.raf = 0;
    try {
      var C = cfg();
      /* v90v-perf: outside the editor the saved layout only needs re-applying when a control appears or moves, so the pass (getComputedStyle + rect reads on every
         control, each forcing a reflow after the frame's other style writes) runs every data/ui.json hudEditor.tickMs (default 100 ms) instead of every frame; editing stays per-frame. 0 = old. */
      var tms = C.tickMs != null ? +C.tickMs : 100, tn = (root.performance && performance.now) ? performance.now() : Date.now();
      if (!st.editing && tms > 0 && lastTickT && tn - lastTickT < tms) { st.raf = requestAnimationFrame(tick); return; }
      lastTickT = tn;
      if (C.enabled !== false) {
        var S = safeRect(), side = sideKey();
        if (st.side && st.side !== side && st.editing) { /* orientation flipped mid-edit: park this side's draft, pick up the other side's */
          st.drafts[st.side] = clone(st.draft || {});
          st.draft = st.drafts[side] ? clone(st.drafts[side]) : clone(sideLay(side));
          st.sel = null; st.lastSig = "";
        }
        st.side = side;
        var lay = activeSide();
        controls().forEach(function (c) {
          var e = q(c.sel); if (!e) return;
          var en = lay[c.id];
          if (!en) { if (e.hasAttribute("data-hud-moved") || e.style.translate || e.style.scale) clearT(e); return; }
          if (!vis(e)) return;
          applyEntry(e, en, S);
          if (c.id === "testTray" && !st.editing) keepTestBelowQuest(e);
        });
        if (st.editing) { drawOutlines(); keepPaused(); }
      }
    } catch (err) { if (!st.errLogged) { st.errLogged = 1; console.warn("ABHudEdit", err); } }
    st.raf = requestAnimationFrame(tick);
  }

  function clone(o) { return JSON.parse(JSON.stringify(o || {})); }

  /* ---------- pause ---------- */
  function keepPaused() {
    var s = state(); if (!s || !s.ui) return;
    var pp = cfg().pausePanel || "hudedit";
    if (s.ui.panel !== pp) { s.ui.panel = pp; s.ui.rev = (s.ui.rev || 0) + 1; }
  }

  /* ---------- CSS ---------- */
  function css() {
    if (document.getElementById("ab-hudedit-css")) return;
    var s = document.createElement("style"); s.id = "ab-hudedit-css";
    var hideHud = ["#joystick", "#cast", "#belt-left", "#belt-right", "#dock", "#dock-left", "#dock-right", "#life-orb", "#mana-orb", "#stam-bar", "#interact", "#mod-note", "#quest-track", "#obj-arrow", "#act-banner"];
    s.textContent = [
      "body.hud-editing #panel{display:none!important}",
      /* v90q (Scott): in the Menu header the Edit HUD button always sits to the RIGHT of the close X; both keep a 44px tap target */
      "#panel .panel-head>.icon-x{order:1;flex:0 0 auto}#panel .panel-head>[data-hudedit-open]{order:2;flex:0 0 auto;min-height:44px;min-width:44px;margin-left:0;white-space:nowrap}",
      "body.hud-editing.panel-open " + hideHud.join(",body.hud-editing.panel-open ") + "{visibility:visible!important}",
      "body.hud-editing.panel-open #belt-left,body.hud-editing.panel-open #belt-right{opacity:1!important}",
      "body.hud-editing #hud{pointer-events:none}",
      "body.hud-editing #ab-dodge{display:flex!important}",
      "body.hud-editing.panel-open #ab-dodge{visibility:visible!important;pointer-events:auto!important;display:flex!important}",
      "body.hud-editing #bossbar,body.hud-editing #bossbar.hidden{display:flex!important}",
      "body.hud-editing.panel-open #cast #skill-ult{visibility:visible!important}",
      "body.hud-editing #ab-arena-hud.ab-test-tray.hidden{display:flex!important}",
      "body.hud-editing #tutor,body.hud-editing #point-hint,body.hud-editing #hint,body.hud-editing #toasts{visibility:hidden!important}",
      "body.hud-editing #staging-badge{visibility:hidden!important}",
      "#ab-hudedit-layer{position:fixed;inset:0;z-index:80;touch-action:none;pointer-events:auto;-webkit-user-select:none;user-select:none;background:rgba(0,0,0,.10)}",
      "#ab-hudedit-layer .he-ko{position:absolute;background:repeating-linear-gradient(45deg,rgba(220,60,40,.34) 0 6px,rgba(220,60,40,.12) 6px 12px);pointer-events:none}",
      "#ab-hudedit-layer .he-ko.isl{box-shadow:inset 0 0 0 2px rgba(255,90,60,.75)}",
      "#ab-hudedit-layer .he-safe{position:absolute;border:1px dashed rgba(255,120,90,.55);box-sizing:border-box;pointer-events:none}",
            "#ab-hudedit-layer .he-pf{position:absolute;border:1px dashed rgba(255,220,150,.28);border-radius:10px;pointer-events:none}",
      "#ab-hudedit-layer .he-pf span{position:absolute;left:50%;top:4px;transform:translateX(-50%);font:700 10px/1 Georgia,serif;color:rgba(255,225,170,.5);letter-spacing:.08em;white-space:nowrap}",
      "#ab-hudedit-layer .he-grid{position:absolute;pointer-events:none;background:rgba(255,255,255,.55)}",
      "#ab-hudedit-layer .he-grid.snap{background:#7fe3ff;box-shadow:0 0 6px #7fe3ff}",
      "#ab-hudedit-layer .he-box{position:absolute;border:2px solid rgba(255,214,120,.9);border-radius:10px;box-sizing:border-box;pointer-events:none}",
      "#ab-hudedit-layer .he-box.sel{border-color:#7fe3ff;box-shadow:0 0 0 2px rgba(127,227,255,.45),0 0 14px rgba(127,227,255,.6)}",
      "#ab-hudedit-layer .he-box.warn{border-color:#ffb347;background:rgba(255,170,60,.16)}",
      "#ab-hudedit-layer .he-box.bad{border-color:#ff5a46;background:rgba(255,70,50,.22)}",
      "#ab-hudedit-layer .he-lab{position:absolute;left:50%;bottom:calc(100% + 2px);transform:translateX(-50%);font:800 10px/1.1 Georgia,serif;color:#fff6e0;background:rgba(20,12,8,.78);border:1px solid rgba(255,214,120,.7);border-radius:6px;padding:2px 5px;white-space:nowrap;pointer-events:none;text-shadow:0 1px 1px #000}",
      "#ab-hudedit-layer .he-box.sel .he-lab{border-color:#7fe3ff;color:#e8fbff}",
      "#ab-hudedit-layer .he-lab.below{bottom:auto;top:calc(100% + 2px)}",
      "#ab-hudedit-more{position:absolute;top:calc(100% + 4px);right:0;display:flex;flex-direction:column;gap:4px;padding:4px;border-radius:12px;background:rgba(18,12,9,.94);border:1px solid rgba(200,160,100,.7);box-shadow:0 2px 10px rgba(0,0,0,.5)}",
      "#ab-hudedit-more[hidden]{display:none}",
      "#ab-hudedit-bar{position:fixed;z-index:82;left:50%;translate:-50% 0;display:flex;align-items:center;gap:4px;padding:3px 5px;border-radius:12px;background:rgba(18,12,9,.88);border:1px solid rgba(200,160,100,.7);box-shadow:0 2px 10px rgba(0,0,0,.5);touch-action:none;transition:opacity .25s,transform .25s}",
      "#ab-hudedit-bar.hide{opacity:0;pointer-events:none;translate:-50% -140%}",
      "#ab-hudedit-bar button,#ab-hudedit-show,#ab-hudedit-paste button{min-width:44px;min-height:44px;padding:0 9px;border-radius:9px;border:1px solid rgba(200,160,100,.65);background:rgba(46,32,22,.95);color:#f6ead2;font:700 14px/1 Georgia,serif;touch-action:none}",
      "#ab-hudedit-bar button.pri{background:linear-gradient(#d98a3a,#a8541c);color:#1c0e06;border-color:#f0b060}",
      "#ab-hudedit-bar button:disabled{opacity:.4}",
      "#ab-hudedit-bar .he-size{min-width:74px;text-align:center;font:700 12px/1.1 Georgia,serif;color:#ffe6b8;padding:0 2px;white-space:nowrap}",
      "#ab-hudedit-bar .he-sep{width:1px;height:28px;background:rgba(200,160,100,.4)}",
      "#ab-hudedit-show{position:fixed;z-index:82;min-width:44px;padding:0 10px;border-radius:10px;opacity:.85}",
      "#ab-hudedit-toast{position:fixed;z-index:84;left:50%;transform:translateX(-50%);padding:8px 14px;border-radius:10px;background:rgba(18,12,9,.92);border:1px solid rgba(200,160,100,.7);color:#f6ead2;font:700 14px/1.2 Georgia,serif;pointer-events:none;transition:opacity .2s}",
      "#ab-hudedit-toast.hidden{opacity:0}",
      "#ab-hudedit-paste{position:fixed;z-index:83;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:12px;background:rgba(18,12,9,.96);border:1px solid rgba(200,160,100,.8);color:#f6ead2;font:700 14px Georgia,serif;width:min(520px,80vw)}",
      "#ab-hudedit-paste textarea{width:100%;height:64px;font:12px/1.3 monospace;background:#0e0a08;color:#f6ead2;border:1px solid #6a5030;border-radius:8px;box-sizing:border-box}",
      "#ab-hudedit-paste .row{display:flex;gap:6px;justify-content:flex-end}",
      "body.hud-idle-on #hud [data-hud-ctl]:not(.hud-touched){opacity:var(--hud-idle,1);transition:opacity .35s}",
      "#hud [data-hud-ctl]{transition:opacity .2s}"
    ].join("\n");
    document.head.appendChild(s);
  }

  /* ---------- edit mode ---------- */
  function layer() { return document.getElementById("ab-hudedit-layer"); }
  function bar() { return document.getElementById("ab-hudedit-bar"); }

  function enter() {
    var C = cfg(); if (C.enabled === false || st.editing) return;
    var s = state(); if (!s || s.mode !== "play") return;
    css();
    st.prevPanel = s.ui.panel || null;
    st.side = sideKey();
    st.drafts = {};
    st.draft = clone(sideLay(st.side));
    st.sel = null;
    st.editing = true;
    document.body.classList.add("hud-editing");
    var bb = document.getElementById("bossbar");
    if (bb && (bb.classList.contains("hidden") || getComputedStyle(bb).display === "none")) {
      bb.setAttribute("data-hudedit-preview", "1");
      bb.classList.remove("hidden");
      var nm = document.getElementById("boss-name");
      if (nm && !nm.textContent) nm.textContent = "Boss";
    }
    keepPaused();
    buildLayer();
    buildBar();
    showToolbar();
    applyIdle();
  }
  function exit(commit) {
    if (!st.editing) return;
    var sd = savedData();
    if (commit) {
      st.drafts[st.side] = clone(st.draft || {});
      for (var k in st.drafts) {
        sd.sides[k] = clone(st.drafts[k]);
        if (!Object.keys(sd.sides[k]).length) delete sd.sides[k];
      }
      if (st.idleDraft != null) sd.idle = st.idleDraft;
      writeSaved(sd);
    }
    st.idleDraft = null;
    st.editing = false; st.draft = null; st.sel = null; st.drag = null; st.pinch = null; st.ptrs = {};
    document.body.classList.remove("hud-editing");
    var bb2 = document.getElementById("bossbar");
    if (bb2 && bb2.getAttribute("data-hudedit-preview")) {
      bb2.removeAttribute("data-hudedit-preview");
      var live = document.body.classList.contains("boss-up");
      if (!live) {
        bb2.classList.add("hidden");
        var nm2 = document.getElementById("boss-name");
        if (nm2 && nm2.textContent === "Boss") nm2.textContent = "";
      }
    }
    ["ab-hudedit-layer", "ab-hudedit-bar", "ab-hudedit-show", "ab-hudedit-paste"].forEach(function (id) { var e = document.getElementById(id); if (e) e.remove(); });
    var s = state();
    if (s && s.ui) { s.ui.panel = st.prevPanel || null; s.ui.rev = (s.ui.rev || 0) + 1; }
    applyIdle();
    if (commit) toast(lab("saved"));
    else toast(lab("cancelled"));
  }

  function buildLayer() {
    var l = document.createElement("div"); l.id = "ab-hudedit-layer";
    l.innerHTML = '<div class="he-ko l"></div><div class="he-ko r"></div><div class="he-ko t"></div><div class="he-ko b"></div><div class="he-pf"><span></span></div><div class="he-guides"></div><div class="he-boxes"></div>';
    l.querySelector(".he-pf span").textContent = lab("centre");
    document.body.appendChild(l);
    l.addEventListener("pointerdown", onDown);
    l.addEventListener("pointermove", onMove);
    l.addEventListener("pointerup", onUp);
    l.addEventListener("pointercancel", onUp);
  }
  function buildBar() {
    var b = document.createElement("div"); b.id = "ab-hudedit-bar";
    var idle = idleValue();
    b.innerHTML = '<span class="he-size" id="he-size"></span>' +
      '<button type="button" data-he="smaller" aria-label="Smaller">' + lab("smaller") + '</button>' +
      '<button type="button" data-he="bigger" aria-label="Bigger">' + lab("bigger") + '</button>' +
      '<span class="he-sep"></span>' +
      '<button type="button" data-he="cancel">' + lab("cancel") + '</button>' +
      '<button type="button" data-he="save" class="pri">' + lab("save") + '</button>' +
      '<button type="button" data-he="more" aria-label="More">' + lab("more") + '</button>' +
      '<div id="ab-hudedit-more" hidden>' +
      '<button type="button" data-he="idle">' + lab("idle") + ' ' + idle + '%</button>' +
      '<button type="button" data-he="copy">' + lab("copy") + '</button>' +
      '<button type="button" data-he="paste">' + lab("paste") + '</button>' +
      '<button type="button" data-he="reset">' + lab("reset") + '</button>' +
      '</div>';
    document.body.appendChild(b);
    var sh = document.createElement("button"); sh.id = "ab-hudedit-show"; sh.type = "button"; sh.textContent = lab("show"); sh.hidden = true;
    document.body.appendChild(sh);
    placeBar();
    b.addEventListener("pointerdown", function (e) { e.stopPropagation(); showToolbar(); });
    b.addEventListener("click", onBarClick);
    sh.addEventListener("click", function (e) { e.stopPropagation(); showToolbar(); });
  }
  function placeBar() {
    var b = bar(); if (!b) return;
    var S = safeRect(), T = cfg().toolbar || {};
    var top = S.t + (T.top == null ? 4 : T.top);
    b.style.top = top + "px";
    var bw = b.offsetWidth || 300, bh = b.offsetHeight || 50;
    var lo = S.l + 4, hi = S.r - 4;
    ["#topbar", "#quest-track"].forEach(function (sel) { var e = q(sel); if (e && vis(e)) { var r = e.getBoundingClientRect(); if (r.top < top + bh && r.bottom > top) lo = Math.max(lo, r.right + 6); } });
    ["#btn-mute", "#minimap"].forEach(function (sel) { var e = q(sel); if (e && vis(e)) { var r = e.getBoundingClientRect(); if (r.top < top + bh && r.bottom > top) hi = Math.min(hi, r.left - 6); } });
    var cx = hi - lo >= bw ? (lo + hi) / 2 : (S.l + S.r) / 2;
    b.style.left = Math.round(cx) + "px";
    var sh = document.getElementById("ab-hudedit-show");
    if (sh) { sh.style.top = b.style.top; sh.style.left = Math.round(cx) + "px"; sh.style.transform = "translateX(-50%)"; }
    var to = document.getElementById("ab-hudedit-toast");
    if (to) to.style.bottom = (abVH() - S.b + 8) + "px";
  }
  function showToolbar() {
    var b = bar(); if (!b) return;
    b.classList.remove("hide"); st.toolbarHidden = false;
    var sh = document.getElementById("ab-hudedit-show"); if (sh) sh.hidden = true;
    clearTimeout(st.toolbarTimer);
    var ms = (cfg().toolbar || {}).hideMs || 3500;
    st.toolbarTimer = setTimeout(function () {
      if (!st.editing || st.drag || st.pinch || document.getElementById("ab-hudedit-paste")) return;
      b.classList.add("hide"); st.toolbarHidden = true;
      if (sh) sh.hidden = false;
    }, ms);
  }
  function hideToolbarNow() {
    var b = bar(); if (!b) return;
    b.classList.add("hide"); st.toolbarHidden = true;
    var sh = document.getElementById("ab-hudedit-show"); if (sh) sh.hidden = true;
  }

  function toast(msg) {
    var t = document.getElementById("ab-hudedit-toast");
    if (!t) { t = document.createElement("div"); t.id = "ab-hudedit-toast"; document.body.appendChild(t); }
    t.textContent = msg; t.classList.remove("hidden");
    var S = safeRect(); t.style.bottom = (abVH() - S.b + 8) + "px";
    clearTimeout(st.toastT);
    st.toastT = setTimeout(function () { t.classList.add("hidden"); setTimeout(function () { if (t.classList.contains("hidden")) t.remove(); }, 300); }, 1800);
  }

  function onBarClick(e) {
    var btn = e.target.closest("[data-he]"); if (!btn) return;
    e.preventDefault(); e.stopPropagation();
    var a = btn.getAttribute("data-he");
    if (a === "smaller" || a === "bigger") resizeSel(a === "bigger" ? 1 : -1);
    else if (a === "save") exit(true);
    else if (a === "cancel") exit(false);
    else if (a === "reset") { st.draft = clone(defaultLay()); st.sel = null; toast(lab("resetDone")); }
    else if (a === "copy") copyLayout();
    else if (a === "paste") openPaste();
    else if (a === "idle") cycleIdle(btn);
    else if (a === "more") { var m = document.getElementById("ab-hudedit-more"); if (m) m.hidden = !m.hidden; }
    if (a !== "more") { var mm = document.getElementById("ab-hudedit-more"); if (mm) mm.hidden = true; }
    showToolbar();
  }
  function cycleIdle(btn) {
    var steps = (cfg().idleOpacity || {}).steps || [100, 70, 50];
    var cur = idleValue(), i = steps.indexOf(cur);
    var next = steps[(i + 1) % steps.length];
    if (st.editing) st.idleDraft = next; else { savedData().idle = next; writeSaved(savedData()); }
    btn.textContent = lab("idle") + " " + next + "%";
    applyIdle();
  }

  /* ---------- outlines / guides ---------- */
  function visibleControls() {
    var out = [];
    controls().forEach(function (c) { var e = elOf(c); if (e) out.push({ c: c, e: e, r: rectOf(e) }); });
    return out;
  }
  function pfRect(S) {
    var P = cfg().playfield || DEF.playfield;
    return { l: S.l + P.x0 * S.w, r: S.l + P.x1 * S.w, t: S.t + P.y0 * S.h, b: S.t + P.y1 * S.h };
  }
  function overlapsBox(a, b, gap) {
    gap = gap || 0;
    return a.l < b.r + gap - 0.5 && b.l < a.r + gap - 0.5 && a.t < b.b + gap - 0.5 && b.t < a.b + gap - 0.5;
  }
  function inKeepOut(bx, S) { return bx.l < S.l - 0.5 || bx.r > S.r + 0.5 || bx.t < S.t - 0.5 || bx.b > S.b + 0.5; }
  function inPlayfield(bx, S) { var P = pfRect(S); return bx.cx > P.l && bx.cx < P.r && bx.cy > P.t && bx.cy < P.b; }

  function drawOutlines() {
    var l = layer(); if (!l) return;
    var S = safeRect(), s = insets(), vw = innerWidth, vh = abVH();
    var ko = { l: l.querySelector(".he-ko.l"), r: l.querySelector(".he-ko.r"), t: l.querySelector(".he-ko.t"), b: l.querySelector(".he-ko.b") };
    setBox(ko.l, 0, 0, s.left || 0, vh); setBox(ko.r, vw - (s.right || 0), 0, s.right || 0, vh);
    setBox(ko.t, 0, 0, vw, s.top || 0); setBox(ko.b, 0, vh - (s.bottom || 0), vw, s.bottom || 0);
    ko.l.classList.toggle("isl", (s.left || 0) > 1); ko.r.classList.toggle("isl", (s.right || 0) > 1);
    var sb = l.querySelector(".he-safe");
    if (!sb) { sb = document.createElement("div"); sb.className = "he-safe"; l.insertBefore(sb, l.firstChild); }
    setBox(sb, S.l, S.t, S.w, S.h);
    var P = pfRect(S); setBox(l.querySelector(".he-pf"), P.l, P.t, P.r - P.l, P.b - P.t);
    var host = l.querySelector(".he-boxes"), list = visibleControls();
    var sig = list.map(function (x) { return x.c.id + ":" + Math.round(x.r.l) + "," + Math.round(x.r.t) + "," + Math.round(x.r.w) + "," + Math.round(x.r.h); }).join("|") + "|" + st.sel + "|" + Math.round(S.l);
    if (sig === st.lastSig) return;
    st.lastSig = sig;
    var gap = cfg().overlapGap || 0;
    host.innerHTML = "";
    list.forEach(function (x) {
      var d = document.createElement("div"); d.className = "he-box" + (x.c.round ? " round" : "");
      d.setAttribute("data-he-id", x.c.id);
      if (x.c.round) d.style.borderRadius = "50%";
      setBox(d, x.r.l, x.r.t, x.r.w, x.r.h);
      var bad = inKeepOut(x.r, S) || list.some(function (y) { return y !== x && hits(x.r, y.r, -gap, !!x.c.round, !!y.c.round); });
      if (bad) d.classList.add("bad"); else if (inPlayfield(x.r, S)) d.classList.add("warn");
      if (st.sel === x.c.id) d.classList.add("sel");
      var lb = document.createElement("span"); lb.className = "he-lab";
      var en = st.draft && st.draft[x.c.id];
      lb.textContent = (x.c.label || x.c.id) + (en && en.s && en.s !== 1 ? " " + Math.round(en.s * 100) + "%" : "");
      if (x.r.t - 20 < S.t + ((cfg().toolbar || {}).labelTopBand == null ? 96 : cfg().toolbar.labelTopBand)) lb.classList.add("below");
      d.appendChild(lb);
      host.appendChild(d);
    });
    updateSizeLabel();
    placeBar();
  }
  function setBox(e, l, t, w, h) { if (!e) return; e.style.left = l + "px"; e.style.top = t + "px"; e.style.width = Math.max(0, w) + "px"; e.style.height = Math.max(0, h) + "px"; }

  function updateSizeLabel() {
    var el = document.getElementById("he-size"); if (!el) return;
    if (!st.sel) { el.textContent = lab("title"); return; }
    var c = ctlDef(st.sel), en = st.draft[st.sel];
    el.textContent = (c && c.label || st.sel) + " " + Math.round(((en && en.s) || 1) * 100) + "%";
  }

  function drawGuides(gx, gy) {
    var l = layer(); if (!l) return;
    var g = l.querySelector(".he-guides"); g.innerHTML = "";
    (gx || []).forEach(function (x) { var d = document.createElement("div"); d.className = "he-grid snap"; setBox(d, x - 0.5, 0, 1.5, abVH()); g.appendChild(d); });
    (gy || []).forEach(function (y) { var d = document.createElement("div"); d.className = "he-grid snap"; setBox(d, 0, y - 0.5, innerWidth, 1.5); g.appendChild(d); });
  }

  /* ---------- pointer handling ---------- */
  function hitControl(x, y) {
    var list = visibleControls(), best = null, bestA = Infinity;
    list.forEach(function (it) {
      var r = it.r, pad = Math.max(0, (44 - Math.min(r.w, r.h)) / 2);
      if (x >= r.l - pad && x <= r.r + pad && y >= r.t - pad && y <= r.b + pad) {
        var a = r.w * r.h; if (a < bestA) { bestA = a; best = it; }
      }
    });
    return best;
  }
  function onDown(e) {
    if (!st.editing) return;
    e.preventDefault(); e.stopPropagation();
    try { layer().setPointerCapture(e.pointerId); } catch (err) {}
    st.ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
    var n = Object.keys(st.ptrs).length;
    if (n === 1) {
      if (st.toolbarHidden && !hitControl(e.clientX, e.clientY)) { showToolbar(); st.tapEmpty = true; return; }
      st.tapEmpty = false;
      var hit = hitControl(e.clientX, e.clientY);
      if (!hit) { st.sel = null; st.drag = null; st.lastSig = ""; return; }
      st.sel = hit.c.id; st.lastSig = "";
      var r = hit.r, en = st.draft[hit.c.id];
      st.drag = { id: hit.c.id, e: hit.e, px: e.clientX, py: e.clientY, cx: r.cx, cy: r.cy, moved: false, s: (en && en.s) || 1, last: { cx: r.cx, cy: r.cy } };
      hideToolbarNow();
    } else if (n === 2) {
      var ids = Object.keys(st.ptrs);
      var a = st.ptrs[ids[0]], b = st.ptrs[ids[1]];
      if (!st.sel) { var h = hitControl((a.x + b.x) / 2, (a.y + b.y) / 2); if (h) st.sel = h.c.id; }
      if (st.sel) {
        var c = ctlDef(st.sel), el = c && elOf(c);
        if (el) {
          var en2 = st.draft[st.sel];
          st.pinch = { id: st.sel, e: el, d0: Math.hypot(a.x - b.x, a.y - b.y), s0: (en2 && en2.s) || 1 };
          st.drag = null;
        }
      }
    }
  }
  function onMove(e) {
    if (!st.editing || !st.ptrs[e.pointerId]) return;
    e.preventDefault(); e.stopPropagation();
    st.ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (st.pinch) {
      var ids = Object.keys(st.ptrs); if (ids.length < 2) return;
      var a = st.ptrs[ids[0]], b = st.ptrs[ids[1]];
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      if (st.pinch.d0 >= (cfg().pinchMinPx || 24)) setScale(st.pinch.id, st.pinch.e, st.pinch.s0 * d / st.pinch.d0);
      return;
    }
    if (st.drag) {
      var dx = e.clientX - st.drag.px, dy = e.clientY - st.drag.py;
      if (!st.drag.moved && Math.hypot(dx, dy) < 4) return;
      st.drag.moved = true;
      moveTo(st.drag.id, st.drag.e, st.drag.cx + dx, st.drag.cy + dy, st.drag.s, true);
    }
  }
  function onUp(e) {
    if (!st.editing) return;
    e.stopPropagation();
    delete st.ptrs[e.pointerId];
    if (Object.keys(st.ptrs).length < 2) st.pinch = null;
    if (Object.keys(st.ptrs).length === 0) { st.drag = null; drawGuides([], []); showToolbar(); }
  }

  /* ---------- moving with constraints ---------- */
  function others(id) {
    return visibleControls().filter(function (x) { return x.c.id !== id; }).map(function (x) { x.round = !!x.c.round; return x; });
  }
  /* overlap test: circle-circle when both are round buttons, else boxes */
  function hits(a, b, gap, aRound, bRound) {
    if (aRound && bRound) {
      var ra = Math.min(a.r - a.l, a.b - a.t) / 2, rb = Math.min(b.r - b.l, b.b - b.t) / 2;
      var acx = (a.l + a.r) / 2, acy = (a.t + a.b) / 2, bcx = (b.l + b.r) / 2, bcy = (b.t + b.b) / 2;
      return Math.hypot(acx - bcx, acy - bcy) < ra + rb + gap - 0.5;
    }
    return overlapsBox(a, b, gap);
  }
  function isRound(id) { var c = ctlDef(id); return !!(c && c.round); }
  function clampSafe(bx, S) {
    var hw = bx.w / 2, hh = bx.h / 2;
    var cx = S.r - S.l >= bx.w ? clamp(bx.cx, S.l + hw, S.r - hw) : (S.l + S.r) / 2;
    var cy = S.b - S.t >= bx.h ? clamp(bx.cy, S.t + hh, S.b - hh) : (S.t + S.b) / 2;
    return { cx: cx, cy: cy };
  }
  function resolveOverlaps(id, bx, S, gap) {
    var oth = others(id), cx = bx.cx, cy = bx.cy;
    for (var it = 0; it < 8; it++) {
      var moved = false;
      for (var i = 0; i < oth.length; i++) {
        var o = oth[i].r, me = { l: cx - bx.w / 2, r: cx + bx.w / 2, t: cy - bx.h / 2, b: cy + bx.h / 2 };
        if (!hits(me, o, gap, isRound(id), o.round)) continue;
        // push out along the axis of least penetration
        var pushL = o.l - gap - me.r, pushR = o.r + gap - me.l, pushU = o.t - gap - me.b, pushD = o.b + gap - me.t;
        var cands = [{ dx: pushL, dy: 0 }, { dx: pushR, dy: 0 }, { dx: 0, dy: pushU }, { dx: 0, dy: pushD }];
        cands.sort(function (a, b) { return (Math.abs(a.dx) + Math.abs(a.dy)) - (Math.abs(b.dx) + Math.abs(b.dy)); });
        var done = false;
        for (var k = 0; k < cands.length; k++) {
          var nx = cx + cands[k].dx, ny = cy + cands[k].dy;
          var c2 = clampSafe({ cx: nx, cy: ny, w: bx.w, h: bx.h }, S);
          if (Math.abs(c2.cx - nx) > 0.5 || Math.abs(c2.cy - ny) > 0.5) continue; // would leave the safe area
          cx = nx; cy = ny; done = true; moved = true; break;
        }
        if (!done) return null;
      }
      if (!moved) break;
    }
    // final check
    var fin = { l: cx - bx.w / 2, r: cx + bx.w / 2, t: cy - bx.h / 2, b: cy + bx.h / 2 };
    for (var j = 0; j < oth.length; j++) if (hits(fin, oth[j].r, gap, isRound(id), oth[j].round)) return null;
    return { cx: cx, cy: cy };
  }

  function snapTargets(id, bx, S) {
    var SN = cfg().snap || DEF.snap, g = SN.grid || 10;
    var xs = [], ys = [];
    // edges and corners of the safe area first (priority 0)
    xs.push({ edge: S.l, kind: "l", pri: 0 }, { edge: S.r, kind: "r", pri: 0 });
    ys.push({ edge: S.t, kind: "t", pri: 0 }, { edge: S.b, kind: "b", pri: 0 });
    // align with other controls: same edges, same centres
    others(id).forEach(function (o) {
      var r = o.r;
      xs.push({ edge: r.l, kind: "l", pri: 1 }, { edge: r.r, kind: "r", pri: 1 }, { edge: r.cx, kind: "c", pri: 1 });
      ys.push({ edge: r.t, kind: "t", pri: 1 }, { edge: r.b, kind: "b", pri: 1 }, { edge: r.cy, kind: "c", pri: 1 });
    });
    // grid measured from the safe-area origin
    for (var x = S.l; x <= S.r + 0.1; x += g) xs.push({ edge: x, kind: "c", pri: 2 });
    for (var y = S.t; y <= S.b + 0.1; y += g) ys.push({ edge: y, kind: "c", pri: 2 });
    return { xs: xs, ys: ys };
  }
  function snapAxis(cands, bx, axis, SN) {
    var best = null;
    cands.forEach(function (c) {
      var myEdge = axis === "x"
        ? (c.kind === "l" ? bx.l : c.kind === "r" ? bx.r : bx.cx)
        : (c.kind === "t" ? bx.t : c.kind === "b" ? bx.b : bx.cy);
      var d = c.edge - myEdge, ad = Math.abs(d);
      var lim = c.pri === 0 ? (SN.edgeDist || 12) : (SN.dist || 7);
      if (ad > lim) return;
      var score = c.pri * 100 + ad;
      if (!best || score < best.score) best = { d: d, score: score, line: c.edge, pri: c.pri };
    });
    return best;
  }

  function moveTo(id, e, cx, cy, s, doSnap) {
    var S = safeRect(), gap = cfg().overlapGap || 0, SN = cfg().snap || DEF.snap;
    var bx = boxAt(e, cx, cy, s);
    var c1 = clampSafe(bx, S); bx = boxAt(e, c1.cx, c1.cy, s);
    var gx = [], gy = [];
    if (doSnap) {
      var T = snapTargets(id, bx, S);
      var sx = snapAxis(T.xs, bx, "x", SN), sy = snapAxis(T.ys, bx, "y", SN);
      var nx = bx.cx + (sx ? sx.d : 0), ny = bx.cy + (sy ? sy.d : 0);
      var sb = boxAt(e, nx, ny, s);
      var c2 = clampSafe(sb, S);
      if (sx && Math.abs(c2.cx - nx) < 0.5) { gx.push(sx.line); } else nx = bx.cx;
      if (sy && Math.abs(c2.cy - ny) < 0.5) { gy.push(sy.line); } else ny = bx.cy;
      bx = boxAt(e, nx, ny, s);
    }
    var res = resolveOverlaps(id, bx, S, gap);
    if (!res) {
      // cannot fit here: slide back toward the last good spot
      var last = st.drag && st.drag.last ? st.drag.last : null;
      if (last) {
        for (var k = 1; k <= 6 && !res; k++) {
          var t = k / 6;
          var mx = bx.cx + (last.cx - bx.cx) * t, my = bx.cy + (last.cy - bx.cy) * t;
          res = resolveOverlaps(id, boxAt(e, mx, my, s), S, gap);
        }
      }
      gx = []; gy = [];
    }
    if (!res) return false;
    if (st.drag) st.drag.last = { cx: res.cx, cy: res.cy };
    commitPos(id, e, res.cx, res.cy, s, S);
    drawGuides(gx, gy);
    return true;
  }
  function commitPos(id, e, cx, cy, s, S) {
    var p = toSafe(cx, cy, S);
    var en = st.draft[id] || {};
    en.x = p.x; en.y = p.y; en.s = r3(s || 1);
    // if it is exactly the default (no move, scale 1) drop the entry so defaults stay live
    var bb = baseBox(e);
    var bp = toSafe(bb.cx, bb.cy, S);
    if (Math.abs(bp.x - en.x) < 0.15 && Math.abs(bp.y - en.y) < 0.15 && Math.abs(en.s - 1) < 0.001) delete st.draft[id];
    else st.draft[id] = en;
    applyEntry(e, st.draft[id], S);
    st.lastSig = "";
  }
  function setScale(id, e, s) {
    var SC = cfg().scale || DEF.scale, S = safeRect();
    s = clamp(s, SC.min || 0.6, SC.max || 1.8);
    var r = rectOf(e);
    var bx = boxAt(e, r.cx, r.cy, s);
    var c = clampSafe(bx, S); bx = boxAt(e, c.cx, c.cy, s);
    var res = resolveOverlaps(id, bx, S, cfg().overlapGap || 0);
    if (!res) return false;
    commitPos(id, e, res.cx, res.cy, s, S);
    updateSizeLabel();
    return true;
  }
  function resizeSel(dir) {
    if (!st.sel) return;
    var c = ctlDef(st.sel), e = c && elOf(c); if (!e) return;
    var SC = cfg().scale || DEF.scale, en = st.draft[st.sel];
    var cur = (en && en.s) || 1;
    var next = Math.round((cur + dir * (SC.step || 0.1)) * 100) / 100;
    setScale(st.sel, e, next);
  }

  /* ---------- copy / paste ---------- */
  function exportCode() {
    var S = safeRect(), s = insets(), lay = activeSide(), out = {};
    visibleControls().forEach(function (x) {
      var p = toSafe(x.r.cx, x.r.cy, S), en = lay[x.c.id];
      out[x.c.id] = [p.x, p.y, r3((en && en.s) || 1)];
    });
    var code = { ab: "hud", v: 1, side: sideKey(), vp: [innerWidth, abVH()], safe: [s.left || 0, s.right || 0, s.top || 0, s.bottom || 0], idle: idleValue(), c: out };
    return "ABHUD1:" + JSON.stringify(code);
  }
  function copyLayout() {
    var txt = exportCode();
    st.lastCopy = txt;
    var ok = function () { toast(lab("copied")); }, fail = function () {
      var done = false;
      try {
        var ta = document.createElement("textarea"); ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select(); done = document.execCommand("copy"); ta.remove();
      } catch (e) { done = false; }
      if (done) toast(lab("copied")); else showCopyBox(txt);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, fail); else fail();
    return txt;
  }
  function parseCode(txt) {
    txt = String(txt || "").trim();
    var i = txt.indexOf("ABHUD1:");
    if (i < 0) return null;
    try {
      var j = JSON.parse(txt.slice(i + 7));
      if (!j || j.ab !== "hud" || !j.c || typeof j.c !== "object") return null;
      var lay = {};
      for (var id in j.c) {
        if (!ctlDef(id)) continue;
        var a = j.c[id]; if (!Array.isArray(a) || a.length < 2) continue;
        var x = +a[0], y = +a[1], s = a.length > 2 ? +a[2] : 1;
        if (!isFinite(x) || !isFinite(y) || !isFinite(s)) continue;
        var SC = cfg().scale || DEF.scale;
        lay[id] = { x: clamp(x, -20, 120), y: clamp(y, -20, 120), s: r3(clamp(s, SC.min || 0.6, SC.max || 1.8)) };
      }
      return { side: j.side || sideKey(), lay: lay, idle: j.idle };
    } catch (e) { return null; }
  }
  /* Drop entries that sit exactly on the default spot at scale 1, so defaults stay live. */
  function pruneDefaults(lay) {
    var S = safeRect();
    for (var id in lay) {
      var c = ctlDef(id), e = c && elOf(c); if (!e) continue;
      var bb = baseBox(e), bp = toSafe(bb.cx, bb.cy, S), en = lay[id];
      if (Math.abs(bp.x - en.x) < 0.15 && Math.abs(bp.y - en.y) < 0.15 && Math.abs((en.s || 1) - 1) < 0.001) delete lay[id];
    }
    return lay;
  }
  function importCode(txt) {
    var p = parseCode(txt);
    if (p) pruneDefaults(p.lay);
    if (!p) { toast(lab("pasteBad")); return false; }
    if (st.editing) {
      if (p.side === st.side) st.draft = p.lay;
      else { st.drafts[p.side] = p.lay; } // another orientation: kept as a draft, saved with Save, applied when the phone is turned
    }
    if (p.idle != null && ((cfg().idleOpacity || {}).steps || []).indexOf(+p.idle) >= 0) {
      if (st.editing) st.idleDraft = +p.idle; else { savedData().idle = +p.idle; writeSaved(savedData()); }
    }
    st.lastSig = "";
    toast(lab("pasted"));
    return true;
  }
  /* Clipboard blocked (some in-app browsers): show the code selected so it can be copied by hand. */
  function showCopyBox(txt) {
    openPaste(lab("copyTitle"));
    var ta = document.getElementById("he-paste-text");
    if (ta) { ta.value = txt; ta.focus(); try { ta.select(); } catch (e) {} }
  }
  function openPaste(title) {
    if (document.getElementById("ab-hudedit-paste")) return;
    var d = document.createElement("div"); d.id = "ab-hudedit-paste";
    d.innerHTML = '<div>' + (title || lab("pasteTitle")) + '</div><textarea id="he-paste-text" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea><div class="row"><button type="button" data-he-p="cancel">' + lab("cancel") + '</button><button type="button" data-he-p="ok">' + lab("pasteOk") + '</button></div>';
    document.body.appendChild(d);
    d.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    d.addEventListener("click", function (e) {
      var b = e.target.closest("[data-he-p]"); if (!b) return;
      e.stopPropagation();
      if (b.getAttribute("data-he-p") === "ok") importCode(d.querySelector("textarea").value);
      d.remove(); showToolbar();
    });
    var ta = d.querySelector("textarea");
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(function (t) { if (t && t.indexOf("ABHUD1:") >= 0 && !ta.value) ta.value = t.trim(); }, function () {});
    }
  }

  /* ---------- menu entry ---------- */
  function injectMenu() {
    var s = state(); if (!s || !s.ui || s.ui.panel !== "menu" || cfg().enabled === false) return;
    var panel = document.getElementById("panel"); if (!panel || panel.querySelector("[data-hudedit-open]")) return;
    var resume = panel.querySelector('[data-act="close"]');
    var host = resume ? resume.parentElement : panel.querySelector(".stack");
    if (!host) return;
    var b = document.createElement("button");
    b.type = "button"; b.className = "btn"; b.setAttribute("data-hudedit-open", "1"); b.textContent = lab("menuButton");
    if (resume && resume.parentElement === host) resume.insertAdjacentElement("afterend", b); else host.appendChild(b);
  }

  /* ---------- idle fade touch tracking ---------- */
  var touchTimers = {};
  function markTouch(e, on) {
    var t = e.target; if (!t || !t.closest) return;
    var ms = (cfg().idleOpacity || {}).releaseMs || 0;
    controls().forEach(function (c) {
      var el = q(c.sel); if (!el) return;
      if (!(el === t || el.contains(t))) return;
      clearTimeout(touchTimers[c.id]);
      if (on) el.classList.add("hud-touched");
      else touchTimers[c.id] = setTimeout(function () { el.classList.remove("hud-touched"); }, ms);
    });
  }
  function tagControls() {
    controls().forEach(function (c) { var el = q(c.sel); if (el && el.getAttribute("data-hud-ctl") !== c.id) el.setAttribute("data-hud-ctl", c.id); });
  }

  function boot() {
    css();
    saved = loadSaved();
    applyIdle();
    document.addEventListener("click", function (e) {
      var b = e.target && e.target.closest && e.target.closest("[data-hudedit-open]");
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      enter();
    }, true);
    document.addEventListener("pointerdown", function (e) { markTouch(e, true); }, true);
    ["pointerup", "pointercancel"].forEach(function (ev) { document.addEventListener(ev, function (e) { markTouch(e, false); }, true); });
    addEventListener("keydown", function (e) { if (st.editing && e.key === "Escape") { e.preventDefault(); exit(false); } }, true);
    new MutationObserver(function () { injectMenu(); tagControls(); }).observe(document.body, { childList: true, subtree: true });
    injectMenu(); tagControls();
    st.raf = requestAnimationFrame(tick);
  }

  root.ABHudEdit = {
    enter: enter, exit: exit, editing: function () { return st.editing; },
    select: function (id) { st.sel = id; st.lastSig = ""; },
    exportCode: exportCode, importCode: importCode, side: sideKey,
    saved: function () { return clone(savedData()); },
    draft: function () { return clone(st.draft || {}); },
    idle: idleValue,
    boxes: function () {
      var S = safeRect();
      return visibleControls().map(function (x) { return { id: x.c.id, l: r1(x.r.l), t: r1(x.r.t), r: r1(x.r.r), b: r1(x.r.b), cx: r1(x.r.cx), cy: r1(x.r.cy), w: r1(x.r.w), h: r1(x.r.h), centre: inPlayfield(x.r, S), keepOut: inKeepOut(x.r, S) }; });
    },
    safe: safeRect
  };
  if (root.ASHBOUND_DATA_READY) root.ASHBOUND_DATA_READY.then(boot, boot); else addEventListener("load", boot);
})(window);
