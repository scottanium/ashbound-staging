/* Keep scroll on every game panel and overlay when the DOM is rebuilt.
   v88l: the v87d helper only watched #panel. The bench (#ab-bench: Salvage, Forge,
   Awaken, Sockets, Ashmarks) is a separate overlay, so salvage/forge still jumped
   to the top after every action. This is still THE one shared helper.
   - Watch #panel, #ab-bench, the loot-filter sheet, and any [data-ab-scroll-root].
   - Remember scroll per view (panel+tab, or bench tab + sub + picker filter).
   - Click/focus can zero scrollTop before the render frame: arm a snapshot on
     pointerdown and reuse it if the live capture already jumped to the top.
   - A short confirm (or any re-render shorter than the saved offset) must not
     overwrite the remembered position with 0.
   - Only a fresh open (root was hidden, or a different panel / tab / filter)
     starts at the top.
   Coding rule (README / MASTER-LIST): never reset panel scroll after an action. */
(function (root) {
  var stores = {}, mo = {}, moPend = {}, bound = false, styled = false, applying = 0, bodyMo = null;

  function bind() {
    if (bound || !root.document) return;
    bound = true;
    style();
    root.document.addEventListener("pointerdown", onPointer, true);
    root.document.addEventListener("click", onPointer, true);
    root.document.addEventListener("scroll", onScroll, true);
    ["touchstart", "touchmove", "wheel", "keydown"].forEach(function (ty) { root.document.addEventListener(ty, noteUser, { capture: true, passive: true }); });
    /* scrollbar drags start on the scroller itself with the pointer outside its content box */
    root.document.addEventListener("pointerdown", function (e) {
      var t = e.target; if (!t || t.nodeType !== 1) return;
      try { var r = t.getBoundingClientRect(); if (e.clientX > r.left + t.clientWidth || e.clientY > r.top + t.clientHeight) noteUser(e); } catch (err) {}
    }, true);
    watchKnown();
    observeBody();
  }
  function store(id) {
    if (!stores[id]) stores[id] = { id: "", map: {}, lastHidden: true, armed: null };
    return stores[id];
  }
  function rootOf(el) {
    if (!el || !el.closest) return null;
    return el.closest("#panel, #ab-bench, .le-fsheet, #ab-dummy-panel, [data-ab-scroll-root]");
  }
  function rootId(el) {
    if (!el) return "panel";
    if (el.id === "ab-bench") return "bench";
    if (el.id === "panel") return "panel";
    if (el.id === "ab-dummy-panel") return "dummy";
    if (el.classList && el.classList.contains("le-fsheet")) return "lootfilter";
    return el.id || el.getAttribute("data-ab-scroll-root") || "other";
  }
  function ident(el) {
    var A = root.ASHBOUND, u = A && A.state && A.state.ui;
    var rid = rootId(el);
    if (rid === "bench") {
      var tab = (root.ABBench && ABBench.tab && ABBench.tab()) || (el && el.getAttribute("data-tab")) || "";
      var sub = (root.ABForgeUI && ABForgeUI.subView && ABForgeUI.subView()) || (el && el.getAttribute("data-bench-sub")) || "";
      if (!sub) {
        var on = el && el.querySelector && el.querySelector(".fsub button.on");
        if (on) sub = on.getAttribute("data-sub") || "";
      }
      var pf = root.ABForge && ABForge.pickFilter ? ABForge.pickFilter() : null;
      var flt = pf ? String(pf.g || "") + "-" + String(pf.r || 0) : "";
      return "bench|" + tab + "|" + sub + "|" + flt;
    }
    if (rid === "lootfilter") return "lootfilter";
    if (rid === "dummy") return "dummy";
    if (!u) return rid + "|";
    var tb = String(u.tab || "");
    /* r401: the vendor opens with ui.tab left over from the gear panel ("gear"); its Stall tab is shown for any tab except
       pack / gamble, and tapping Stall sets ui.tab = "shop". Key all of those as "shop" so that tap is not treated as a new view. */
    if (u.panel === "vendor" && tb !== "pack" && tb !== "gamble") tb = "shop";
    /* r401: same stale-tab case in the Journal: it shows Quests for any tab except codex / map (opening it from the gear
       panel leaves ui.tab = "gear"), and tapping Quests sets ui.tab = "quests". Key those as "quests". */
    if (u.panel === "journal" && tb !== "codex" && tb !== "map") tb = "quests";
    /* r401: the gear panel shows the Sheet for any tab other than pack / charms / stash / shared / loadouts; tapping Sheet sets "gear". */
    if ((u.panel === "gear" || !u.panel) && tb !== "pack" && tb !== "charms" && tb !== "stash" && tb !== "shared" && tb !== "loadouts") tb = "gear";
    return String(u.panel || "") + "|" + (u.panel === "gear" || u.panel === "journal" || u.panel === "vendor" || !u.panel ? tb : "") + "|" + (u.leFilter ? "lf" : "");
  }
  function selUid() { var A = root.ASHBOUND, u = A && A.state && A.state.ui; return (u && u.selected && u.selected.uid) || ""; }
  /* r462: selection changes before the panel redraws. The existing DOM still belongs to the item last restored.
     Record the item when each new render is restored, and use that owner for the next capture. */
  var rendered = typeof WeakMap === "function" ? new WeakMap() : null;
  function renderedSel(panel) {
    if (rendered && panel && rendered.has(panel)) return rendered.get(panel);
    return selUid();
  }
  function owns(k, m) { return k.indexOf("detail-scroll") < 0 || (m.sel || "") === selUid(); }
  function panelEl() { return root.document && root.document.getElementById("panel"); }

  function onScroll(e) {
    var el = e && e.target;
    if (applying || !el || el.nodeType !== 1) return;
    var box = rootOf(el);
    if (!box || (el !== box && !box.contains(el))) return;
    if (isHidden(box)) return;
    var st = store(rootId(box)), id = ident(box);
    if (st.id !== id) st.map = {}, st.id = id;
    var key = keyFor(el, box), prev = st.map[key];
    var top = el.scrollTop || 0, left = el.scrollLeft || 0;
    var seen = lastSeen.get ? lastSeen.get(el) : undefined;
    if (lastSeen.set) lastSeen.set(el, top);
    /* a confirm / short page clamps scroll to 0: do not forget the real place */
    if (prev && prev.top > 2 && top <= 1 && el.scrollHeight - el.clientHeight < prev.top - 2) return;
    /* v94b r224 (Scott pt1947u): a jump straight to 0 while the list can still hold the saved place, with no finger / wheel /
       key / scrollbar input just before it, is a layout clamp (a re-fit, a style rewrite), not the player. Keep the saved place. */
    if (prev && prev.top > 2 && top <= 1 && left <= 1 && el.scrollHeight - el.clientHeight >= prev.top - 2 && !userRecent(el)) return;
    /* r316: the old test also threw away a jump to 0 whenever the previous event was > 4 px down, even when the player did it,
       so scrolling an item card back to the top bounced it down again. With no recent finger / wheel / key input it is a clamp. */
    st.map[key] = { top: top, left: left, sel: selUid() };
  }

  var lastSeen = typeof WeakMap === "function" ? new WeakMap() : { get: function () { return undefined; }, set: function () {} };
  var lastUser = typeof WeakMap === "function" ? new WeakMap() : null, lastUserAny = -1e9;
  function now() { return root.performance ? performance.now() : Date.now(); }
  function noteUser(e) {
    var t = e && e.target, n = t && t.nodeType === 1 ? t : (t && t.parentElement);
    lastUserAny = now();
    if (!lastUser) return;
    while (n) { lastUser.set(n, now()); n = n.parentElement; }
  }
  function userRecent(el) {
    var t = now(), best = -1e9;
    if (lastUser) { var n = el; while (n) { var v = lastUser.get(n); if (v != null && v > best) best = v; n = n.parentElement; } }
    else best = lastUserAny;
    return t - best < 900;
  }
  function isHidden(el) {
    if (!el) return true;
    if (el.hidden || (el.classList && el.classList.contains("hidden"))) return true;
    if (el.getAttribute && el.getAttribute("hidden") != null && el.getAttribute("hidden") !== "false") return true;
    return false;
  }

  function putBack(box) {
    var st = store(rootId(box));
    if (!box || isHidden(box) || st.id !== ident(box)) return;
    applying++;
    try { putBackNow(box, st); } finally { applying = Math.max(0, applying - 1); }
  }
  function putBackNow(box, st) {
    for (var k in st.map) {
      var el = find(box, k), m = st.map[k]; if (!el || !owns(k, m)) continue;
      if (el.classList && el.classList.contains("rift-scroll") && root.ABRiftPick && ABRiftPick.restoreScroll) { ABRiftPick.restoreScroll(el); continue; }
      var max = Math.max(0, el.scrollHeight - el.clientHeight);
      /* r401: a list that got shorter (an item was salvaged near the bottom) can no longer reach the saved place.
         Stay at its new bottom instead of leaving the rebuilt list at the top. Only an empty / not yet laid out box waits. */
      if (m.top > 2 && max < m.top - 2 && max <= 2) continue;
      var want = m.top > max ? max : m.top;
      if (Math.abs((el.scrollTop || 0) - want) > 2) el.scrollTop = want;
      if (Math.abs((el.scrollLeft || 0) - m.left) > 2) el.scrollLeft = m.left;
    }
  }

  function watchKnown() {
    if (!root.document) return;
    var nodes = [];
    var p = root.document.getElementById("panel"); if (p) nodes.push(p);
    var b = root.document.getElementById("ab-bench"); if (b) nodes.push(b);
    var d = root.document.getElementById("ab-dummy-panel"); if (d) nodes.push(d);
    var sheets = root.document.querySelectorAll(".le-fsheet, [data-ab-scroll-root]");
    for (var i = 0; i < sheets.length; i++) nodes.push(sheets[i]);
    for (var j = 0; j < nodes.length; j++) observe(nodes[j]);
  }
  function observe(box) {
    if (!box || !root.MutationObserver) return;
    var id = rootId(box);
    if (mo[id]) return;
    mo[id] = new MutationObserver(function () {
      var st = store(id), hidden = isHidden(box);
      if (hidden) { st.lastHidden = true; return; }
      if (st.lastHidden || st.id !== ident(box)) {
        st.lastHidden = false;
        if (st.id !== ident(box)) { st.id = ident(box); st.map = {}; }
        return;
      }
      if (moPend[id]) return; moPend[id] = 1;
      putBack(box);
      (root.requestAnimationFrame || root.setTimeout)(function () { moPend[id] = 0; putBack(box); });
    });
    mo[id].observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden"] });
  }
  function observeBody() {
    if (bodyMo || !root.document || !root.document.body || !root.MutationObserver) return;
    bodyMo = new MutationObserver(function () { watchKnown(); });
    bodyMo.observe(root.document.body, { childList: true, subtree: true });
  }

  function style() {
    if (styled || !root.document) return;
    styled = true;
    var s = root.document.createElement("style");
    s.id = "ab-panelscroll-style";
    s.textContent = "#panel,#panel .panel-body,#panel .detail-scroll,#panel .craft-scroll,#panel .stack," +
      "#ab-bench,#ab-bench .bb,#ab-bench .fpl-list,#ab-bench .fpl-main,#ab-bench .salv-list,#ab-bench .salv-kept," +
      ".le-fsheet,#ab-dummy-panel,#ab-dummy-panel .ab-dummy-status,#ab-dummy-panel .ab-dummy-skills" +
      "{overflow-anchor:none;}";
    root.document.head.appendChild(s);
  }

  function onPointer(e) {
    if (!e || !e.target) return;
    var box = rootOf(e.target);
    if (!box || isHidden(box)) return;
    arm(box, e.target);
  }

  function focusKey(el, panel) {
    if (!el || !panel || !el.closest) return null;
    var hit = el.closest("[data-uid],[data-skill],[data-act],[data-tab],[data-panel],[data-bench-act],[data-bench-tab]");
    if (!hit || !panel.contains(hit)) return null;
    var parts = [], attrs = ["data-uid", "data-skill", "data-act", "data-bench-act", "data-tab", "data-slot", "data-index", "data-n", "data-sub"];
    for (var i = 0; i < attrs.length; i++) {
      if (hit.getAttribute(attrs[i])) parts.push("[" + attrs[i] + '="' + hit.getAttribute(attrs[i]) + '"]');
    }
    /* r387: all Swap Element buttons share one action; restore focus to the chosen button, not the first one. */
    var ba = hit.getAttribute("data-bench-act");
    if (ba === "swapelem" && hit.getAttribute("data-el")) parts.push('[data-el="' + hit.getAttribute("data-el") + '"]');
    if (ba === "swapline" && hit.getAttribute("data-line")) parts.push('[data-line="' + hit.getAttribute("data-line") + '"]');
    return parts.length ? parts.join("") : null;
  }

  function keyFor(el, panel) {
    if (!el || el === panel) return ":root";
    /* r316: #detail and #detail-compare both have a .detail-scroll, so the shared ".detail-scroll" key made scrolling the
       equipped compare card move the viewed card (and back). Key item-card scroll boxes by their card id. */
    if (el.classList && el.classList.contains("detail-scroll") && el.parentElement && el.parentElement.classList.contains("item-pop") && el.parentElement.id) return "#" + el.parentElement.id + " .detail-scroll";
    if (el.id) return "#" + el.id;
    if (el.getAttribute && el.getAttribute("data-keep")) return '[data-keep="' + el.getAttribute("data-keep") + '"]';
    if (el.classList) {
      if (el.classList.contains("panel-body")) return ".panel-body";
      if (el.classList.contains("detail-scroll")) return ".detail-scroll";
      if (el.classList.contains("tree-wrap")) return ".tree-wrap";
      if (el.classList.contains("craft-scroll")) return ".craft-scroll";
      if (el.classList.contains("stats-tab")) return ".stats-tab";
      if (el.classList.contains("stats-sets")) return ".stats-sets";
      if (el.classList.contains("fpl-list")) return ".fpl-list";
      if (el.classList.contains("fpl-main")) return ".fpl-main";
      if (el.classList.contains("salv-list")) return ".salv-list";
      if (el.classList.contains("salv-kept")) return ".salv-kept";
      if (el.classList.contains("bb")) return ".bb";
      if (el.classList.contains("grid") && el.closest && el.closest(".gear-bag")) return ".gear-bag .grid";
    }
    var tag = (el.tagName || "div").toLowerCase();
    var cls = el.classList && el.classList[0] ? "." + el.classList[0] : "";
    var i = 1, sib = el;
    while ((sib = sib.previousElementSibling)) {
      if (sib.tagName === el.tagName) i++;
    }
    return tag + cls + ":nth-of-type(" + i + ")";
  }

  function isScrollable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.scrollTop || el.scrollLeft) return true;
    var st;
    try { st = root.getComputedStyle(el); } catch (err) { return false; }
    if (!st) return false;
    var ox = st.overflowX, oy = st.overflowY;
    if (!/(auto|scroll|overlay)/.test(String(ox)) && !/(auto|scroll|overlay)/.test(String(oy))) return false;
    return el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
  }

  function snapshot(panel) {
    var page = { x: root.scrollX || 0, y: root.scrollY || 0 };
    var snaps = [];
    if (!panel) return { page: page, snaps: snaps };
    var nodes = [panel];
    if (panel.querySelectorAll) {
      var all = panel.querySelectorAll("*");
      for (var i = 0; i < all.length; i++) nodes.push(all[i]);
    }
    for (var j = 0; j < nodes.length; j++) {
      var el = nodes[j];
      if (!isScrollable(el)) continue;
      var snap = { key: keyFor(el, panel), top: el.scrollTop || 0, left: el.scrollLeft || 0 };
      if (snap.key.indexOf("detail-scroll") >= 0) snap.sel = renderedSel(panel);
      snaps.push(snap);
    }
    return { page: page, snaps: snaps };
  }

  function maxTop(shot) {
    var m = 0;
    var snaps = (shot && shot.snaps) || [];
    for (var i = 0; i < snaps.length; i++) {
      if ((snaps[i].top || 0) > m) m = snaps[i].top || 0;
      if ((snaps[i].left || 0) > m) m = snaps[i].left || 0;
    }
    if (shot && shot.page) {
      if ((shot.page.y || 0) > m) m = shot.page.y || 0;
      if ((shot.page.x || 0) > m) m = shot.page.x || 0;
    }
    return m;
  }

  function find(panel, key) {
    if (!panel || !key) return null;
    if (key === ":root") return panel;
    if (key.charAt(0) === "#" && panel.id === key.slice(1)) return panel;
    try { return panel.querySelector(key); } catch (err) { return null; }
  }

  function apply(panel, shot, later) {
    if (!shot) return;
    if (shot.page) {
      try { root.scrollTo(shot.page.x, shot.page.y); } catch (err) {}
    }
    if (!panel || !shot.snaps) return;
    for (var i = 0; i < shot.snaps.length; i++) {
      var s = shot.snaps[i];
      /* r462: a delayed restore belongs only to the item that was open when it was captured. */
      if (s.sel !== undefined && s.sel !== selUid()) continue;
      var el = find(panel, s.key);
      if (!el) continue;
      if (el.classList && el.classList.contains("rift-scroll") && root.ABRiftPick && ABRiftPick.restoreScroll) { ABRiftPick.restoreScroll(el); continue; }
      var max = Math.max(0, el.scrollHeight - el.clientHeight);
      if (s.top > 2 && max < s.top - 2 && max <= 2) continue; /* r401: not laid out yet; a shorter list goes to its bottom */
      /* v94m (r401 follow-up): on slow frames (WebKit) a delayed pass could land after the player had already scrolled
         on from the top, and put the list back at the top (Salvage list after changing the mass-salvage selector).
         A delayed pass never sends a box that now sits away from the top back to the top. */
      if (later && !(s.top > 1) && (el.scrollTop || 0) > 1) continue;
      el.scrollTop = s.top > max && max > 2 ? max : s.top;
      el.scrollLeft = s.left;
    }
  }

  function refocus(panel, key) {
    if (!panel || !key) return;
    var el = null;
    try { el = panel.querySelector(key); } catch (err) { el = null; }
    if (!el || !el.focus) return;
    try { el.focus({ preventScroll: true }); } catch (err) {
      try { el.focus(); } catch (e2) {}
    }
  }

  function arm(panel, target) {
    bind();
    if (!panel) return;
    var st = store(rootId(panel));
    st.armed = {
      shot: snapshot(panel),
      at: root.performance ? performance.now() : Date.now(),
      focus: focusKey(target, panel)
    };
  }

  function capture(panel) {
    bind();
    observe(panel);
    watchKnown();
    var st = store(rootId(panel)), id = ident(panel);
    if (!panel || st.lastHidden || isHidden(panel) || st.id !== id) {
      st.id = id; st.map = {}; st.armed = null; st.lastHidden = false;
      return { fresh: true, page: null, snaps: [] };
    }
    var live = snapshot(panel);
    if (st.armed && ((root.performance ? performance.now() : Date.now()) - st.armed.at) < 1200) {
      var armedMax = maxTop(st.armed.shot);
      var liveMax = maxTop(live);
      if (armedMax > 4 && armedMax >= liveMax) return st.armed.shot;
    }
    return live;
  }

  function restore(panel, shot) {
    bind();
    if (!shot) return;
    observe(panel);
    if (rendered && panel && panel.id === "panel") rendered.set(panel, selUid());
    var st = store(rootId(panel));
    var rp = panel && panel.querySelector && panel.querySelector(".rift-scroll");
    if (rp && root.ABRiftPick && ABRiftPick.restoreScroll) {
      ABRiftPick.restoreScroll(rp);
      var fixRift = function () { if (rp.isConnected) ABRiftPick.restoreScroll(rp); };
      if (root.requestAnimationFrame) root.requestAnimationFrame(function () {
        fixRift();
        root.requestAnimationFrame(function () { fixRift(); root.requestAnimationFrame(fixRift); });
      });
      if (root.setTimeout) root.setTimeout(fixRift, 60);
    }
    if (shot.fresh) { if (panel) panel.scrollTop = 0; return; }
    for (var k in st.map) {
      if (!owns(k, st.map[k])) continue;
      var hit = false;
      for (var q = 0; q < shot.snaps.length; q++) {
        if (shot.snaps[q].key === k) {
          if (k.indexOf("detail-scroll") >= 0 && shot.snaps[q].sel !== undefined && shot.snaps[q].sel !== selUid()) {
            shot.snaps[q].sel = st.map[k].sel || "";
            shot.snaps[q].top = st.map[k].top;
            shot.snaps[q].left = st.map[k].left;
          }
          hit = true;
          if (!shot.snaps[q].top && st.map[k].top) shot.snaps[q].top = st.map[k].top;
          if (!shot.snaps[q].left && st.map[k].left) shot.snaps[q].left = st.map[k].left;
        }
      }
      if (!hit) {
        var added = { key: k, top: st.map[k].top, left: st.map[k].left };
        if (k.indexOf("detail-scroll") >= 0) added.sel = st.map[k].sel || "";
        shot.snaps.push(added);
      }
    }
    applying++;
    apply(panel, shot);
    var focus = st.armed && st.armed.focus;
    refocus(panel, focus);
    var steps = 0;
    function again() {
      apply(panel, shot, true);
      refocus(panel, focus);
      steps++;
      if (steps < 3 && root.requestAnimationFrame) root.requestAnimationFrame(again);
      else applying = Math.max(0, applying - 1);
    }
    if (root.requestAnimationFrame) root.requestAnimationFrame(again);
    else applying = Math.max(0, applying - 1);
    if (root.setTimeout) {
      root.setTimeout(function () { apply(panel, shot, true); refocus(panel, focus); applying = Math.max(0, applying - 1); }, 40);
      applying++;
    }
  }

  bind();
  if (root.document && root.document.readyState === "loading") {
    root.document.addEventListener("DOMContentLoaded", function () { bind(); watchKnown(); });
  }
  root.ABPanelScroll = { capture: capture, restore: restore, arm: arm, snapshot: snapshot, ident: ident, watch: watchKnown,
    mem: function (el) { var st = store(rootId(el || panelEl())); return { id: st.id, map: st.map }; } };
})(typeof window !== "undefined" ? window : this);
