/* v88x (Scott t1144u): one Test chip/tray for every testKit / Test Grounds extra menu.
   Spawn, Clear Ground, Clear Mobs, Kill All, dummy readout, TEST tools and Test Vendor
   open from this tray. Closed by default; state is remembered. Data: data/test-grounds.json hud. */
(function (root) {
  "use strict";
  var el = null, CSS_ID = "ab-testtray-css", lastKey = "", loaded = false;
  function D() { return root.ASHBOUND_DATA || {}; }
  function G() { return D().testGrounds || {}; }
  function H() { return G().hud || {}; }
  function st() { return root.ASHBOUND && ASHBOUND.state; }
  function onKit() {
    return !!(root.ASHBOUND_CONFIG && ASHBOUND_CONFIG.STAGING === true && ((D().forge || {}).testKit || {}).enabled);
  }
  function inGrounds() {
    var s = st();
    return !!(s && s.world && s.world.id === (G().id || "test_grounds"));
  }
  function dummyVisible() {
    return !!(root.ABDummy && ABDummy.isVisible && ABDummy.isVisible());
  }
  function want() {
    if (!st() || st().mode !== "play") return false;
    if (st().ui && (st().ui.panel || st().ui.talk)) return false;
    /* v88y-station polish (MASTER-LIST): also hide while any other full overlay is up (Forge bench, item box pop, loot-filter sheet). */
    if (overlayOpen()) return false;
    /* live builds keep dummy's own readout; the Test tray is staging/testKit only */
    if (!onKit() && !inGrounds()) return false;
    return inGrounds() || dummyVisible() || (st().world && st().world.kind === "town");
  }
  function overlayOpen() {
    if (!root.document) return false;
    if (H().hideOverOverlays === false) return false;
    var sels = H().overlaySelectors || ["#panel:not(.hidden)", "#ab-bench:not([hidden])", "#say:not(.hidden)", ".detail.item-pop", ".le-fsheet"];
    for (var i = 0; i < sels.length; i++) {
      var n;
      try { n = document.querySelector(sels[i]); } catch (e) { n = null; }
      if (!n) continue;
      var cs = root.getComputedStyle ? getComputedStyle(n) : null;
      if (cs && (cs.display === "none" || cs.visibility === "hidden")) continue;
      var r = n.getBoundingClientRect();
      if (r.width > 2 && r.height > 2) return true;
    }
    return false;
  }
  function insets() {
    return (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0, bottom: 0 };
  }
  function storeKey() {
    var p = (root.ASHBOUND_CONFIG && ASHBOUND_CONFIG.STORAGE_PREFIX) || "ashbound:";
    return p + (H().storageKey || "testTray");
  }
  function loadState() {
    if (loaded) return;
    loaded = true;
    if (H().remember === false) { root.__abTrayOpen = H().defaultOpen === true; return; }
    try {
      var j = JSON.parse(localStorage.getItem(storeKey()) || "null");
      if (j && typeof j.open === "boolean") { root.__abTrayOpen = j.open; return; }
    } catch (e) {}
    root.__abTrayOpen = H().defaultOpen === true;
  }
  function saveState() {
    if (H().remember === false) return;
    try { localStorage.setItem(storeKey(), JSON.stringify({ open: !!root.__abTrayOpen })); } catch (e) {}
  }
  function isOpen() { loadState(); return !!root.__abTrayOpen; }
  function setOpen(v) {
    root.__abTrayOpen = !!v;
    saveState();
    if (root.ABTestKit && ABTestKit.setHudOpen) ABTestKit.setHudOpen(!!v);
    paint(true);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function css() {
    if (!root.document || document.getElementById(CSS_ID)) return;
    var z = H().z || 37, maxW = H().maxWidth || 260, skill = H().skillClear || 120, btn = H().btnMin || 44;
    var s = document.createElement("style");
    s.id = CSS_ID;
    s.textContent = [
      "#ab-arena-hud.ab-test-tray{position:fixed;z-index:" + z + ";display:flex;flex-direction:column;gap:4px;width:max-content;max-width:min(var(--tt-max-w," + maxW + "px),calc(100vw - 24px - var(--safe-l,0px) - var(--safe-r,0px)));max-height:calc(100dvh - " + skill + "px - var(--safe-t,0px) - var(--safe-b,0px));overflow:auto;overscroll-behavior:contain;pointer-events:auto;touch-action:manipulation;-webkit-user-select:none}",
      "#ab-arena-hud.ab-test-tray.hidden{display:none}",
      "#ab-arena-hud.ab-test-tray.is-open{padding:6px 8px;background:rgba(18,13,10,.72);border:1px solid rgba(141,104,64,.85);border-radius:10px;box-shadow:0 2px 10px rgba(0,0,0,.4);backdrop-filter:blur(4px)}",
      "#ab-arena-hud.ab-test-tray .tt-chip-row{display:flex;gap:6px;align-items:center}",
      "#ab-arena-hud.ab-test-tray .tt-chip{min-height:" + btn + "px;min-width:" + btn + "px;font-weight:700;padding:0 12px}",
      "#ab-arena-hud.ab-test-tray .tt-x{flex:0 0 " + btn + "px;min-width:" + btn + "px;padding:0;font-size:20px;line-height:1}",
      "#ab-arena-hud.ab-test-tray .tt-body{display:flex;flex-direction:column;gap:6px}",
      "#ab-arena-hud.ab-test-tray .tt-sec{display:flex;flex-direction:column;gap:4px}",
      "#ab-arena-hud.ab-test-tray .tt-lab{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#e0b15a;margin:2px 0 0}",
      "#ab-arena-hud.ab-test-tray .tt-tools{display:flex;flex-wrap:wrap;gap:6px}",
      "#ab-arena-hud.ab-test-tray .tt-tools .btn{min-height:" + btn + "px;flex:1 1 120px}",
      "#ab-arena-hud.ab-test-tray .ah-spawn{position:static;transform:none;left:auto;top:auto;width:auto;max-width:none;max-height:none;padding:0;background:transparent;border:0;box-shadow:none;overflow:visible}",
      "#ab-arena-hud.ab-test-tray .ah-spawn .ah-chip{display:none}",
      "#ab-arena-hud.ab-test-tray #ab-dummy-panel{position:relative!important;left:auto!important;right:auto!important;top:auto!important;bottom:auto!important;transform:none!important;max-height:none;max-width:100%;min-width:0;width:auto;box-shadow:none;z-index:auto}",
      "#ab-arena-hud.ab-test-tray #ab-dummy-panel.hidden{display:block}",
      "#ab-arena-hud.ab-test-tray .ah-row{flex-wrap:wrap;gap:4px;margin:0}",
      "#ab-arena-hud.ab-test-tray .ah-row .btn{min-height:44px}",
      "#ab-arena-hud.ab-test-tray .ah-row .tt-in{min-height:36px}",
      "#ab-arena-hud.ab-test-tray .ah-head{display:none}",
      "#ab-arena-hud.ab-test-tray .ah-lab{display:none}",
      "#ab-arena-hud.ab-test-tray .tt-lab{display:none}",
      "#ab-arena-hud.ab-test-tray .ah-clear{flex-wrap:nowrap}",
      "#ab-arena-hud.ab-test-tray .ah-clear .btn{flex:1 1 0;min-width:0;padding:0 6px;font-size:12px}",
      "#ab-arena-hud.ab-test-tray .ah-row .tt-in{flex:1 1 70px;min-width:70px}",
      "#ab-arena-hud.ab-test-tray{scrollbar-width:thin}"
    ].join("\n");
    document.head.appendChild(s);
  }
  function ensure() {
    css();
    if (el && el.parentNode) return el;
    el = document.getElementById("ab-arena-hud");
    if (!el) {
      el = document.createElement("div");
      el.id = "ab-arena-hud";
      document.body.appendChild(el);
    }
    el.classList.add("ab-test-tray");
    el.setAttribute("data-ab-scroll-root", "testtray");
    if (!el._trayBound) {
      el._trayBound = true;
      el.addEventListener("pointerup", onAct);
      el.addEventListener("click", onAct);
    }
    return el;
  }
  var lastAct = 0, lastActName = "", swallowClickUntil = 0;
  function onAct(ev) {
    var btn = ev.target && ev.target.closest && ev.target.closest("[data-act]");
    if (!btn || !el.contains(btn)) return;
    ev.preventDefault(); ev.stopPropagation();
    /* v88x merge (keeps v88w1): iOS can fire a compatibility click well after pointerup. Swallow that click so an action does not run twice. */
    if (ev.type === "click" && Date.now() < swallowClickUntil) return;
    if (ev.type === "pointerup") swallowClickUntil = Date.now() + 800;
    var now = Date.now();
    var actName = btn.getAttribute("data-act");
    /* debounce per button only: opening the tray then tapping Spawn straight away must still work */
    if (actName === lastActName && now - lastAct < 400) return;
    lastAct = now;
    lastActName = actName;
    var act = btn.getAttribute("data-act");
    if (act === "tt-tray-open" || act === "tt-ar-open") { setOpen(true); return; }
    if (act === "tt-tray-close" || act === "tt-ar-close") { setOpen(false); return; }
    if (root.ABTestKit && ABTestKit.act) ABTestKit.act(act, { id: btn.getAttribute("data-id"), n: btn.getAttribute("data-n"), cat: btn.getAttribute("data-cat") });
    if (root.ASHBOUND && ASHBOUND.refresh) ASHBOUND.refresh();
    paint(false);
  }
  function chipLabel() { return H().chip || "Test"; }
  function html() {
    var open = isOpen();
    var h = [];
    h.push('<div class="tt-chip-row">');
    /* v88x merge (keeps v88w1, Scott t1149u): the chip only opens. A delayed iOS click used to hit the chip after it flipped to close and shut the tray. Close with X. */
    h.push('<button type="button" class="btn primary tt-chip ah-chip-btn" data-act="tt-ar-open" aria-expanded="' + (open ? "true" : "false") + '">' + esc(chipLabel()) + "</button>");
    if (open) h.push('<button type="button" class="btn tt-x" data-act="tt-ar-close" aria-label="Close">×</button>');
    h.push("</div>");
    if (open) {
      h.push('<div class="tt-body">');
      /* v90j3: dummy readout first so DPS stays on screen while the tray is open (spawn/tools can scroll). */
      if (dummyVisible() || (st() && st().world && st().world.kind === "town")) h.push('<div class="tt-sec" data-tray="dummy"><div class="tt-lab">Dummy</div><div class="tt-dummy-host"></div></div>');
      if (onKit() && inGrounds()) h.push('<div class="tt-sec" data-tray="spawn"><div class="tt-lab">Spawn</div><div class="tt-spawn-host"></div></div>');
      if (onKit()) {
        h.push('<div class="tt-sec" data-tray="tools"><div class="tt-lab">Tools</div><div class="tt-tools">');
        h.push('<button type="button" class="btn" data-act="tt-open">TEST tools</button>');
        h.push('<button type="button" class="btn" data-act="tt-tv-open">Test Vendor</button>');
        if (root.ABTestStation && ABTestStation.on && ABTestStation.on()) h.push('<button type="button" class="btn primary" data-act="tt-st-open">' + esc((ABTestStation.trayLabel && ABTestStation.trayLabel()) || "Build station") + "</button>");
        if (!inGrounds()) h.push('<button type="button" class="btn" data-act="tt-grounds">Test Grounds</button>');
        h.push("</div></div>");
      }
      h.push("</div>");
    }
    return h.join("");
  }
  function mountSpawn() {
    if (!el || !isOpen() || !root.ABTestKit || !ABTestKit.paintArenaBody) return;
    var host = el.querySelector(".tt-spawn-host");
    if (!host) return;
    ABTestKit.paintArenaBody(host);
  }
  function mountDummy() {
    if (!el || !isOpen() || !root.ABDummy) return;
    var host = el.querySelector(".tt-dummy-host");
    if (!host) return;
    var panel = document.getElementById("ab-dummy-panel");
    if (!panel && ABDummy.ensurePanel) panel = ABDummy.ensurePanel();
    if (!panel) return;
    if (panel.parentNode !== host) host.appendChild(panel);
    panel.classList.remove("hidden");
    if (ABDummy.setHosted) ABDummy.setHosted(true);
    if (ABDummy.paint) ABDummy.paint(true);
  }
  function unmount() {
    if (!isOpen()) parkDummy();
  }
  function parkDummy() {
    var panel = document.getElementById("ab-dummy-panel");
    if (panel && el && el.contains(panel)) document.body.appendChild(panel);
    if (root.ABDummy && ABDummy.setHosted) ABDummy.setHosted(false);
    if (panel) panel.classList.add("hidden");
  }
  function place() {
    if (!el || el.classList.contains("hidden")) return;
    var ins = insets(), gap = H().gap || 8;
    var topbar = document.getElementById("topbar");
    var joy = document.getElementById("joystick");
    var open = isOpen();
    function boxOf(id) {
      var n = document.getElementById(id);
      if (!n || n.classList.contains("hidden") || n.classList.contains("ab-combat-hide") || n.hidden) return null;
      var r = n.getBoundingClientRect();
      return (r.width > 2 && r.height > 2) ? r : null;
    }
    function bottomOf(id) { var r = boxOf(id); return r ? r.bottom : 0; }
    var top = Math.max(ins.top + gap, bottomOf("topbar"), bottomOf("quest-track"), bottomOf("bossbar")) + gap;
    /* closed chip sits under the left-thumb hint so it does not cover the text */
    if (!open) top = Math.max(top, bottomOf("hint") + gap);
    /* v90j3: dock the open tray to a screen edge (left under the Test chip, or right if that covers
       less of the playfield). Never shift toward the center over the hero — the old "right of joystick"
       rule put a 300px panel over mid-screen on 844x390. */
    var leftEdge = ins.left + gap;
    if (topbar) {
      var tr = topbar.getBoundingClientRect();
      if (tr.width > 2) leftEdge = tr.left;
    }
    var maxW = H().maxWidth || 260;
    var rightEdge = innerWidth - ins.right - gap;
    var dock = (H().dock || "left");
    if (dock === "under-strip") dock = "left";
    if (dock === "auto" || (open && dock === "left")) {
      var mid0 = innerWidth * 0.35, mid1 = innerWidth * 0.65;
      var leftOverlap = Math.max(0, Math.min(leftEdge + maxW, mid1) - Math.max(leftEdge, mid0));
      var rightLeft = rightEdge - maxW;
      var rightOverlap = Math.max(0, Math.min(rightEdge, mid1) - Math.max(rightLeft, mid0));
      if (dock === "auto") dock = (rightOverlap < leftOverlap) ? "right" : "left";
    }
    if (!open) dock = "left"; /* closed chip stays under the top-left Test / topbar */
    el.classList.toggle("is-dock-right", open && dock === "right");
    el.style.setProperty("--tt-max-w", (H().maxWidth || 260) + "px");
    el.style.top = Math.round(top) + "px";
    el.style.bottom = "auto";
    el.style.transform = "none";
    if (open && dock === "right") {
      el.style.left = "auto";
      el.style.right = Math.round(ins.right + gap) + "px";
    } else {
      el.style.right = "auto";
      el.style.left = Math.round(leftEdge) + "px";
    }
    var box = el.getBoundingClientRect();
    if (dock !== "right" && box.left < ins.left) el.style.left = ins.left + gap + "px";
    if (dock !== "right" && box.right > innerWidth - ins.right) {
      /* only clamp toward the same edge; do not jump the open tray into the middle */
      el.style.left = Math.max(ins.left + gap, innerWidth - ins.right - gap - box.width) + "px";
    }
    var maxB = innerHeight - Math.max(ins.bottom, gap) - 8;
    ["life-orb", "mana-orb", "stam-bar", "dock", "btn-panel-skills", "btn-attack", "skill-0", "skill-1"].forEach(function (id) {
      var r = boxOf(id);
      if (r && r.top < maxB && r.left < (el.getBoundingClientRect().right + 8) && r.right > el.getBoundingClientRect().left - 8) {
        maxB = Math.min(maxB, r.top - gap);
      }
    });
    if ((!open || dock !== "right") && joy) {
      var j2 = joy.getBoundingClientRect();
      if (j2.width > 8 && j2.top < maxB && j2.left < (el.getBoundingClientRect().right + 8)) maxB = Math.min(maxB, j2.top - gap);
    }
    var cap = Math.max(44, maxB - el.getBoundingClientRect().top);
    el.style.maxHeight = Math.round(cap) + "px";
  }
  function paint(force) {
    loadState();
    css();
    if (!want()) {
      parkDummy();
      if (el) el.classList.add("hidden");
      lastKey = "";
      return;
    }
    ensure();
    el.classList.remove("hidden");
    el.classList.toggle("is-open", isOpen());
    var key = [isOpen() ? 1 : 0, inGrounds() ? 1 : 0, onKit() ? 1 : 0, dummyVisible() ? 1 : 0, (root.ABTestStation && ABTestStation.on && ABTestStation.on()) ? 1 : 0].join("|");
    if (force || lastKey !== key || !el.firstChild) {
      var y = el.scrollTop;
      lastKey = key;
      parkDummy();
      el.innerHTML = html();
      el.scrollTop = y;
    }
    if (isOpen()) { mountSpawn(); mountDummy(); }
    else unmount();
    place();
  }
  function tick() {
    try { paint(false); } catch (e) {}
    if (root.requestAnimationFrame) requestAnimationFrame(tick);
    else setTimeout(tick, 200);
  }
  root.ABTestTray = {
    paint: paint, isOpen: isOpen, setOpen: setOpen, want: want, el: function () { return el; },
    soon: function () { paint(false); }
  };
  if (root.document && document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { loadState(); tick(); });
  else { loadState(); setTimeout(tick, 0); }
})(typeof window !== "undefined" ? window : this);
