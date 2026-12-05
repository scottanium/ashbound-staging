/* Ashbound v84u-skilldetail: compact 4-slot action bar in the Skills window header.
   Settings: data/skillbar.json headerBar. Drag a tree node or the detail icon onto a
   slot to assign (drop on an occupied slot swaps). Drag a slot onto another to reorder,
   or off the strip to clear. A short hold (tree nodes) or a small move (header / detail
   icon) starts the drag so tree scrolling and tap-to-select still work. Tapping a slot
   while a skill is selected still assigns (data-act="assign"). Ultimates stay on the
   5th HUD button and are refused here. */
(function (root) {
  "use strict";
  var CSS_ID = "ab-skillhead-css";
  var TOKEN = "__empty__";

  function D() { return (root.ASHBOUND_DATA && root.ASHBOUND_DATA.skillbar) || {}; }
  function HB() {
    var d = D().headerBar || {};
    return {
      enabled: d.enabled !== false,
      slotMin: d.slotMin != null ? +d.slotMin : 36,
      slotSize: d.slotSize != null ? +d.slotSize : 36,
      gap: d.gap != null ? +d.gap : 4,
      holdMs: d.holdMs != null ? +d.holdMs : 220,
      movePx: d.movePx != null ? +d.movePx : 12,
      slotHoldMs: d.slotHoldMs != null ? +d.slotHoldMs : 80,
      clearOnDropOff: d.clearOnDropOff !== false,
      swapOnDrop: d.swapOnDrop !== false,
      label: d.label || "Action bar",
      emptyLabel: d.emptyLabel || "Empty slot {n}",
      ghostZ: d.ghostZ != null ? +d.ghostZ : 80,
      keepEmptyToken: d.keepEmptyToken || TOKEN
    };
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }
  function skillOf(id) {
    if (root.ABTree && ABTree.tools && ABTree.tools.skillDef) return ABTree.tools.skillDef(id);
    var list = (root.ASHBOUND && root.ASHBOUND.skillList) || (root.ASHBOUND_DATA && root.ASHBOUND_DATA.skills) || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }
  function skillIco(d) {
    var fn = (typeof root.ABSkillIco === "function" && root.ABSkillIco) || null;
    if (typeof fn === "function") {
      try { var html = fn(d); if (html) return html; } catch (err) { console.warn("skillIco", err); }
    }
    var ch = ((d && (d.name || d.id)) || "?").toString().charAt(0);
    return '<span class="tt-glyph" aria-hidden="true">' + esc(ch) + "</span>";
  }
  function isUlt(id) { return !!(root.ABTree && ABTree.isUltId && ABTree.isUltId(id)); }
  function token() { return HB().keepEmptyToken || TOKEN; }

  function markEmpty(p, i, on) {
    if (!p) return;
    var tok = token();
    if (!Array.isArray(p.barMemory)) p.barMemory = [null, null, null, null];
    while (p.barMemory.length < 4) p.barMemory.push(null);
    if (on) p.barMemory[i] = tok;
    else if (p.barMemory[i] === tok) p.barMemory[i] = null;
    if (p.barMemory.every(function (x) { return !x; })) delete p.barMemory;
  }

  function css() {
    if (typeof document === "undefined" || document.getElementById(CSS_ID)) return;
    var c = HB(), st = document.createElement("style");
    st.id = CSS_ID;
    st.textContent =
      "#panel:has(#skills-bar) .panel-head{display:flex;align-items:center;gap:8px;min-width:0}" +
      "#panel:has(#skills-bar) .panel-head h2{flex:0 0 auto;margin-right:0 !important}" +
      "#skills-bar{display:flex;align-items:center;gap:" + c.gap + "px;flex:0 1 auto;min-width:0;margin-right:auto}" +
      "#panel:has(#skills-bar) .panel-head .icon-x{margin-left:0;flex:0 0 auto}" +
      "#skills-bar .bar-slot{position:relative;display:inline-flex;align-items:center;justify-content:center;" +
        "width:" + c.slotSize + "px;height:" + c.slotSize + "px;" +
        "min-width:" + c.slotMin + "px !important;min-height:" + c.slotMin + "px !important;" +
        "padding:0;flex:0 0 auto;font-size:13px;font-weight:700;line-height:1;overflow:hidden;" +
        "touch-action:none;-webkit-user-drag:none}" +
      "#skills-bar .bar-slot .bs-n{position:relative;z-index:1;line-height:1}" +
      "#skills-bar .bar-slot .bs-ico{position:absolute;right:1px;bottom:1px;width:16px;height:16px;pointer-events:none;opacity:.95}" +
      "#skills-bar .bar-slot .bs-ico .skill-ico,#skills-bar .bar-slot .bs-ico img,#skills-bar .bar-slot .bs-ico svg{width:16px !important;height:16px !important;margin:0 !important}" +
      "#skills-bar .bar-slot.has-skill .bs-n{transform:translate(-4px,-4px);font-size:11px}" +
      "#skills-bar .bar-slot.is-on{box-shadow:inset 0 0 0 2px rgba(255,196,96,.95)}" +
      "#skills-bar .bar-slot.is-target,#skills-bar .bar-slot.is-drop{box-shadow:inset 0 0 0 2px rgba(255,196,96,.95),0 0 10px rgba(255,150,60,.7) !important}" +
      "#skills-drag-ghost{position:fixed;pointer-events:none;width:44px;height:44px;margin:-22px 0 0 -22px;" +
        "display:flex;align-items:center;justify-content:center;z-index:" + c.ghostZ + ";" +
        "border-radius:8px;background:rgba(28,22,18,.92);border:1px solid rgba(255,196,96,.85);" +
        "box-shadow:0 4px 16px rgba(0,0,0,.55);opacity:.95}" +
      "#skills-drag-ghost .skill-ico,#skills-drag-ghost img,#skills-drag-ghost svg{width:32px !important;height:32px !important}" +
      "body.is-skill-dragging{cursor:grabbing}" +
      "body.is-skill-dragging .tt-board,body.is-skill-dragging .panel-body{overflow:hidden !important}" +
      ".tt-node.tt-tile,.tt-dico{-webkit-user-drag:none}" +
      "#detail .tt-dico{cursor:grab}" +
      /* reclaim the detail column now that the 1-4 row is gone (undoes the v84k 36px/28px tip minimum) */ +
      "@media (max-height: 500px) and (min-aspect-ratio: 1/1){" +
        "#panel:has(.tt-tree) #detail .tt-tip-wrap{flex:1 1 0;min-height:120px}" +
      "}" +
      "@media (max-height: 340px) and (min-aspect-ratio: 1/1){" +
        "#panel:has(.tt-tree) #detail .tt-tip-wrap{min-height:88px}" +
      "}";
    document.head.appendChild(st);
  }

  function slotHtml(p, r, sel, eqSlot) {
    var c = HB(), cur = (p.bar || [])[r] || null, cd = cur ? skillOf(cur) : null;
    var on = !!(sel && cur === sel);
    var tgt = eqSlot != null && Number(eqSlot) === r;
    var ico = cd ? '<span class="bs-ico" aria-hidden="true">' + skillIco(cd) + "</span>" : "";
    var lab = cd ? ((cd.name || cur) + " · " + (r + 1)) : (c.emptyLabel.split("{n}").join(String(r + 1)));
    return '<button type="button" class="btn bar-slot' + (on ? " is-on" : "") + (cd ? " has-skill" : "") + (tgt ? " is-target" : "") +
      '" data-act="assign" data-slot="' + r + '" data-bar-slot="' + r + '"' +
      (cur ? ' data-held="' + esc(cur) + '"' : "") +
      ' role="listitem" aria-pressed="' + (on ? "true" : "false") + '" aria-label="' + esc(lab) + '" title="' + esc(lab) + '">' +
      '<b class="bs-n">' + (r + 1) + "</b>" + ico + "</button>";
  }

  function html(e) {
    css();
    if (!e || !e.player || HB().enabled === false) return "";
    var p = e.player, sel = e.ui && e.ui.skillId, eq = e.ui && e.ui.equipSlot;
    var slots = [0, 1, 2, 3].map(function (i) { return slotHtml(p, i, sel, eq); }).join("");
    var gch = root.ABGen && root.ABGen.chainHtml ? root.ABGen.chainHtml(e) : ""; // v89a: Strike chain pill (generators)
    return '<div id="skills-bar" class="skills-bar" role="list" aria-label="' + esc(HB().label) + '">' + slots + gch + "</div>";
  }

  function refresh() {
    var A = root.ASHBOUND;
    if (A && A.state && A.state.ui) A.state.ui.rev = (A.state.ui.rev || 0) + 1;
    if (A && A.refresh) A.refresh();
  }
  function toastOf(r) {
    if (!r) return r;
    var A = root.ASHBOUND;
    if (r.toast && A && A.state && A.state.toasts) {
      /* act() path already toasts; direct calls may need a nudge */
    }
    return r;
  }
  function pushToast(text, kind) {
    var A = root.ASHBOUND, s = A && A.state;
    if (!s || !text) return;
    s.toasts = s.toasts || [];
    s.sfx = s.sfx || [];
    s.toasts.push({ text: text, t: 2, kind: kind || "" });
    s.sfx.push("ui");
  }
  function assignSkill(p, skill, slot) {
    if (!p || !skill) return { touch: false };
    slot = +slot;
    if (slot < 0 || slot > 3) return { touch: false };
    if (isUlt(skill)) {
      var msg = (((D().ult || {}).barRefuse) || "Ultimates go on their own button (5), not slots 1-4.");
      return { toast: msg, kind: "bad" };
    }
    if (root.ABGen && root.ABGen.isGen && root.ABGen.isGen(skill)) return { toast: root.ABGen.txt("barRefuse"), kind: "bad" }; // v89a
    var d = skillOf(skill);
    if (!d || d.type !== "active") return { toast: "Only active skills can go on the bar.", kind: "bad" };
    if (!((p.skills || {})[skill] > 0)) return { toast: "Learn it first.", kind: "bad" };
    var existing = (p.bar || []).indexOf(skill);
    if (existing >= 0 && existing !== slot && HB().swapOnDrop) return swapSlots(p, existing, slot);
    while (!p.bar) p.bar = [null, null, null, null];
    while (p.bar.length < 4) p.bar.push(null);
    p.bar = p.bar.map(function (n) { return n === skill ? null : n; });
    p.bar[slot] = skill;
    markEmpty(p, slot, false);
    return { toast: (d.name || skill) + " set to slot " + (slot + 1) + ".", save: true };
  }
  function applyDrop(src, dest) {
    var A = root.ASHBOUND, p = A && A.state && A.state.player, r = null;
    if (!p || !src) return false;
    if (dest === -2) { // v89a: a generator dropped on the chain pill toggles it in the chain
      if (src.skill && root.ABGen && root.ABGen.chainAct) { var st = A.state, rr = root.ABGen.chainAct(st, { skill: src.skill }); if (rr && rr.save) refresh(); return !!(rr && rr.save); }
      return false;
    }
    if (dest >= 0) {
      if (src.kind === "slot") {
        if (src.slot === dest) return false;
        r = swapSlots(p, src.slot, dest);
      } else if (src.skill) {
        r = assignSkill(p, src.skill, dest);
      }
    } else if (src.kind === "slot" && HB().clearOnDropOff) {
      r = clearSlot(p, src.slot);
    }
    if (r && r.kind === "bad") { pushToast(r.toast, "bad"); return false; }
    if (r && r.save) { if (r.toast) pushToast(r.toast, r.kind || "good"); refresh(); return true; }
    return false;
  }

  /* ---- bar mutations (also used by tests) --------------------------------- */
  function swapSlots(p, a, b) {
    if (!p || !Array.isArray(p.bar)) return { touch: false };
    a = +a; b = +b;
    if (a < 0 || a > 3 || b < 0 || b > 3 || a === b) return { touch: false };
    while (p.bar.length < 4) p.bar.push(null);
    var tmp = p.bar[a]; p.bar[a] = p.bar[b]; p.bar[b] = tmp;
    markEmpty(p, a, !p.bar[a]); markEmpty(p, b, !p.bar[b]);
    return { toast: "Slots swapped.", save: true };
  }
  function clearSlot(p, i) {
    if (!p || !Array.isArray(p.bar)) return { touch: false };
    i = +i; if (i < 0 || i > 3) return { touch: false };
    while (p.bar.length < 4) p.bar.push(null);
    if (!p.bar[i]) return { touch: false };
    var d = skillOf(p.bar[i]), name = d ? d.name : p.bar[i];
    p.bar[i] = null;
    markEmpty(p, i, true);
    return { toast: (name || "Skill") + " cleared from slot " + (i + 1) + ".", save: true };
  }
  function placeOn(p, skill, slot) {
    /* swap if the skill is already on the bar; otherwise assign (am-style) */
    if (!p) return { touch: false };
    slot = +slot;
    var from = (p.bar || []).indexOf(skill);
    if (from >= 0 && from !== slot && HB().swapOnDrop) return swapSlots(p, from, slot);
    markEmpty(p, slot, false);
    return null; /* caller runs assign */
  }

  function swapAct(t, e) {
    var r = swapSlots(e.player, t && t.from, t && (t.slot != null ? t.slot : t.to));
    if (r && r.save) refresh();
    return r;
  }
  function clearAct(t, e) {
    var r = clearSlot(e.player, t && t.slot);
    if (r && r.save) refresh();
    return r;
  }

  /* ---- drag --------------------------------------------------------------- */
  var drag = null, bound = false;

  function slotAt(x, y) {
    var el = document.elementFromPoint(x, y);
    if (el && el.closest && el.closest("#skills-chain")) return -2; // v89a: dropped on the Strike chain pill
    var s = el && el.closest && el.closest("#skills-bar .bar-slot");
    return s ? +s.getAttribute("data-slot") : -1;
  }
  function sourceFrom(el) {
    if (!el || !el.closest) return null;
    var slot = el.closest("#skills-bar .bar-slot");
    if (slot) {
      return { kind: "slot", el: slot, slot: +slot.getAttribute("data-slot"), skill: slot.getAttribute("data-held") || null };
    }
    var node = el.closest(".tt-node.tt-tile");
    if (node) {
      return { kind: "node", el: node, skill: node.getAttribute("data-skill") || null, slot: -1 };
    }
    var ico = el.closest("#detail .tt-dico, .tt-dico[data-skill]");
    if (ico) {
      return { kind: "icon", el: ico, skill: ico.getAttribute("data-skill") || (root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.ui && ASHBOUND.state.ui.skillId) || null, slot: -1 };
    }
    return null;
  }
  function ghostFor(src, x, y) {
    var g = document.getElementById("skills-drag-ghost");
    if (!g) { g = document.createElement("div"); g.id = "skills-drag-ghost"; document.body.appendChild(g); }
    var d = src.skill ? skillOf(src.skill) : null;
    g.innerHTML = d ? skillIco(d) : (src.slot >= 0 ? '<b>' + (src.slot + 1) + "</b>" : "");
    g.style.left = x + "px"; g.style.top = y + "px";
    g.hidden = false;
    return g;
  }
  function moveGhost(x, y) {
    var g = document.getElementById("skills-drag-ghost");
    if (g) { g.style.left = x + "px"; g.style.top = y + "px"; }
  }
  function dropGlow(slot) {
    var bar = document.getElementById("skills-bar");
    if (!bar) return;
    [].forEach.call(bar.querySelectorAll(".bar-slot"), function (b) {
      b.classList.toggle("is-drop", slot >= 0 && +b.getAttribute("data-slot") === slot);
    });
  }
  function endGhost() {
    var g = document.getElementById("skills-drag-ghost");
    if (g) g.remove();
    dropGlow(-1);
    if (document.body) document.body.classList.remove("is-skill-dragging");
  }
  function beginDrag(src, x, y, ev) {
    if (!src) return;
    drag.live = true;
    drag.src = src;
    if (document.body) document.body.classList.add("is-skill-dragging");
    ghostFor(src, x, y);
    dropGlow(slotAt(x, y));
    try { if (ev && ev.target && ev.target.setPointerCapture && ev.pointerId != null) ev.target.setPointerCapture(ev.pointerId); } catch (err) {}
    api.drags = (api.drags || 0) + 1;
  }
  function finishDrag(x, y) {
    if (!drag || !drag.live) return false;
    var src = drag.src, dest = slotAt(x, y), did = false;
    drag.live = false;
    drag.just = Date.now();
    endGhost();
    did = applyDrop(src, dest);
    api.lastDrop = { src: src && { kind: src.kind, skill: src.skill, slot: src.slot }, dest: dest, did: did };
    return did;
  }

  function onDown(ev) {
    if (ev.button != null && ev.button !== 0) return;
    var panel = document.getElementById("panel");
    if (!panel || panel.classList.contains("hidden")) return;
    if (!document.getElementById("skills-bar")) return;
    var src = sourceFrom(ev.target);
    if (!src) return;
    var c = HB();
    if (drag && drag.timer) { clearTimeout(drag.timer); drag.timer = 0; }
    drag = { sx: ev.clientX, sy: ev.clientY, lx: ev.clientX, ly: ev.clientY, src: src, live: false, timer: 0, just: 0, pid: ev.pointerId };
    var delay = src.kind === "node" ? c.holdMs : c.slotHoldMs;
    drag.timer = setTimeout(function () {
      drag.timer = 0;
      if (drag && !drag.live && drag.src) beginDrag(drag.src, drag.lx, drag.ly, ev);
    }, delay);
  }
  function onMove(ev) {
    if (!drag) return;
    drag.lx = ev.clientX; drag.ly = ev.clientY;
    var dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy, dist = Math.hypot(dx, dy);
    var c = HB();
    if (!drag.live) {
      if (dist > c.movePx) {
        if (drag.src && drag.src.kind === "node" && drag.timer) {
          /* moved before the hold — this is a scroll or a swipe, not a drag */
          clearTimeout(drag.timer); drag.timer = 0; drag = null;
          return;
        }
        if (drag.timer) { clearTimeout(drag.timer); drag.timer = 0; }
        if (drag.src) beginDrag(drag.src, ev.clientX, ev.clientY, ev);
      }
      return;
    }
    if (ev.cancelable) ev.preventDefault();
    moveGhost(ev.clientX, ev.clientY);
    dropGlow(slotAt(ev.clientX, ev.clientY));
  }
  function pt(ev) {
    if (ev && ev.clientX != null) return { x: ev.clientX, y: ev.clientY };
    var t = ev && ev.changedTouches && ev.changedTouches[0];
    return t ? { x: t.clientX, y: t.clientY } : { x: (drag && drag.lx) || 0, y: (drag && drag.ly) || 0 };
  }
  function onUp(ev) {
    if (!drag) return;
    if (drag.timer) { clearTimeout(drag.timer); drag.timer = 0; }
    var live = drag.live, pt0 = pt(ev);
    if (live) {
      if (ev.cancelable) ev.preventDefault();
      finishDrag(pt0.x, pt0.y);
    }
    drag = live ? { just: Date.now(), live: false, src: null, timer: 0 } : null;
  }
  function onClick(ev) {
    if (drag && drag.just && Date.now() - drag.just < 450) {
      ev.preventDefault(); ev.stopPropagation();
      drag.just = 0;
    }
  }

  function bind() {
    if (bound || typeof document === "undefined") return;
    bound = true;
    css();
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointermove", onMove, { capture: true, passive: false });
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onUp, true);
    document.addEventListener("mouseup", onUp, true);
    document.addEventListener("touchend", onUp, { capture: true, passive: false });
    document.addEventListener("click", onClick, true);
  }

  var api = {
    html: html, bind: bind, cfg: HB, css: css,
    swapAct: swapAct, clearAct: clearAct, swapSlots: swapSlots, clearSlot: clearSlot,
    markEmpty: markEmpty, token: token, slotAt: slotAt
  };
  root.ABSkillHead = api;
  if (root.ASHBOUND_DATA_READY) root.ASHBOUND_DATA_READY.then(bind, bind);
  else if (root.addEventListener) root.addEventListener("load", bind);
})(typeof window !== "undefined" ? window : this);
