/* Ashbound v92i: repair button + "Auto-repair in town" checkbox on the worn-gear doll (Scott Dec 14, pt1651u).
   - A small anvil button sits in the empty top-left corner of the equipment doll (Sheet, Pack and Stash tabs), with the gold cost
     beside it. It repairs every equipped item for gold, the same cost and the same items as the vendor's Repair (index.html lm/da).
     It works only in town; it is greyed outside town, when nothing needs repair, or when gold is short, with a short reason.
   - The checkbox under it turns auto-repair on / off (default OFF). When on, equipped gear is repaired on entering town if the
     whole cost is affordable (never a partial repair, never gold below 0).
   - Saved as player.autoRepair (optional; missing = default, off). SAVE_VERSION unchanged (9).
   - Text, cost numbers and settings: data/ui.json "repair". enabled false = v92g behaviour (no button, no auto-repair).
   - Self-contained: injects its own DOM after each panel render (MutationObserver) and polls for town entry, so index.html
     only gains the <script> tag. */
(function (root) {
  "use strict";
  var DEF = {
    enabled: true,
    autoDefault: false,
    cost: { base: 0.6, perIlvl: 0.15, maxGoldMul: 4, min: 1 },
    text: {
      button: "Repair", cost: "{n} g", auto: "Auto-repair in town",
      notTown: "Town only", nothing: "Nothing to repair", short: "Need {n} more g",
      done: "Repaired for {n} gold.", autoDone: "Auto-repaired for {n} gold.", autoShort: "Auto-repair needs {n} gold."
    },
    ui: { left: 3, top: 3, width: 94, btnH: 28, iconPx: 16, fontPx: 11, checkPx: 13, reasonPx: 8.5, pollMs: 250 }
  };
  function D() {
    var d = ((root.ASHBOUND_DATA || {}).ui || {}).repair || {};
    return {
      enabled: d.enabled !== false && DEF.enabled,
      autoDefault: d.autoDefault != null ? !!d.autoDefault : DEF.autoDefault,
      cost: Object.assign({}, DEF.cost, d.cost || {}),
      text: Object.assign({}, DEF.text, d.text || {}),
      ui: Object.assign({}, DEF.ui, d.ui || {})
    };
  }
  function txt(k, v) { var s = D().text[k]; s = s == null ? k : String(s); for (var n in (v || {})) s = s.split("{" + n + "}").join(String(v[n])); return s; }
  function st() { return root.ASHBOUND && root.ASHBOUND.state; }
  function fmtGold(n) { try { return Number(n).toLocaleString("en-US"); } catch (e) { return String(n); } }

  // same formula as index.html da(): per missing durability point (base + ilvl*perIlvl) x item gold multiplier (capped)
  function itemCost(it) {
    if (!it || !it.durMax) return 0;
    var t = Math.max(0, it.durMax - it.dur); if (!t) return 0;
    var c = D().cost, a = root.ABCraft && ABCraft.goldMul ? ABCraft.goldMul(it) : 1;
    return Math.max(c.min, Math.ceil(t * (c.base + (it.ilvl || 0) * c.perIlvl) * Math.min(a, c.maxGoldMul)));
  }
  function cost(p) { var e = 0, eq = (p && p.equipment) || {}; Object.keys(eq).forEach(function (k) { if (eq[k]) e += itemCost(eq[k]); }); return e; }
  function inTown(o) { return !!(o && o.world && o.world.kind === "town"); }
  function autoOn(p) { var d = D(); return p && p.autoRepair != null ? !!p.autoRepair : d.autoDefault; }

  // why the button is greyed, or "" when it can be used
  function status(o) {
    var p = o && o.player, c = cost(p);
    if (!inTown(o)) return { cost: c, why: "notTown", reason: txt("notTown") };
    if (!c) return { cost: 0, why: "nothing", reason: txt("nothing") };
    if ((p.gold || 0) < c) return { cost: c, why: "short", reason: txt("short", { n: fmtGold(c - (p.gold || 0)) }) };
    return { cost: c, why: "", reason: "" };
  }
  function repairNow(o, auto) {
    var p = o.player, c = cost(p);
    if (!c || (p.gold || 0) < c) return 0;
    p.gold -= c;
    Object.keys(p.equipment || {}).forEach(function (k) { var it = p.equipment[k]; if (it && it.durMax) it.dur = it.durMax; });
    o.toasts.push({ text: txt(auto ? "autoDone" : "done", { n: fmtGold(c) }), t: 2.4, kind: "good" });
    o.sfx && o.sfx.push && o.sfx.push("gold");
    try { root.ASHBOUND.recalc ? root.ASHBOUND.recalc() : root.ASHBOUND.refresh(); } catch (e) { }
    try { root.ASHBOUND.save && root.ASHBOUND.save(); } catch (e) { }
    o.pendingSave = true;
    return c;
  }
  function press() {
    var o = st(); if (!o || !o.player) return { ok: false };
    var s = status(o);
    if (s.why) { o.toasts.push({ text: s.reason, t: 1.8, kind: "bad" }); o.ui.rev++; return { ok: false, why: s.why }; }
    return { ok: true, paid: repairNow(o, false) };
  }
  function setAuto(v) {
    var o = st(); if (!o || !o.player) return;
    o.player.autoRepair = !!v;
    try { root.ASHBOUND.save && root.ASHBOUND.save(); } catch (e) { }
    o.pendingSave = true;
    if (v && inTown(o)) autoRun(o); // switched on while standing in town: repair now if affordable
    sync();
  }

  // ---- auto-repair on entering town ----
  var lastPlayer = null, lastTown = null, shortSaid = null;
  function autoRun(o) {
    var p = o.player; if (!autoOn(p)) return;
    var c = cost(p); if (!c) return;
    if ((p.gold || 0) < c) {
      var key = p.name || "p";
      if (shortSaid !== key + ":" + c) { shortSaid = key + ":" + c; o.toasts.push({ text: txt("autoShort", { n: fmtGold(c) }), t: 2.4, kind: "bad" }); o.ui.rev++; }
      return;
    }
    shortSaid = null;
    repairNow(o, true);
  }
  function poll() {
    var o = st(); if (!D().enabled || !o) return;
    if (o.mode !== "play" || !o.player) { lastPlayer = null; lastTown = null; return; }
    var town = inTown(o);
    if (town && (lastPlayer !== o.player || lastTown === false)) autoRun(o);
    lastPlayer = o.player; lastTown = town;
    sync();
  }

  // ---- DOM ----
  var ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 8.2h11.2c.2 2.3 1.9 3.6 4.3 3.9l2.5.3v-2.1c-1.9-.2-3.1-1-3.4-2.1H21V6H3z" fill="#d9dde3" stroke="#3a3128" stroke-width=".8"/><path d="M9.2 12.1h4.2l1 4.2H8.2z" fill="#b9bec6" stroke="#3a3128" stroke-width=".8"/><path d="M5.2 16.3h12.2v2.6H5.2z" fill="#cdd2d9" stroke="#3a3128" stroke-width=".8"/></svg>';
  function css() {
    if (document.getElementById("ab-repair-css")) return;
    var u = D().ui, s = document.createElement("style"); s.id = "ab-repair-css";
    s.textContent = [
      ".doll-compact .ab-repair{position:absolute;left:" + u.left + "px;top:" + u.top + "px;width:" + u.width + "px;z-index:6;display:flex;flex-direction:column;align-items:stretch;gap:2px;pointer-events:auto;font-family:var(--ua-label,inherit)}",
      ".doll-compact .ab-repair-btn{display:flex;align-items:center;justify-content:center;gap:4px;height:" + u.btnH + "px;min-height:" + u.btnH + "px;padding:0 4px;border-radius:4px;border:1px solid rgba(184,150,96,.85);background:linear-gradient(#3a2a1c,#1c130c);color:#f0cf7a;font-size:" + u.fontPx + "px;font-weight:600;line-height:1;white-space:nowrap;cursor:pointer;box-shadow:0 1px 3px #000}",
      ".doll-compact .ab-repair-btn svg{width:" + u.iconPx + "px;height:" + u.iconPx + "px;flex:none}",
      ".doll-compact .ab-repair-txt{display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.05;min-width:0}",
      ".doll-compact .ab-repair-btn.is-off{opacity:.6;filter:grayscale(.8);cursor:default;color:#b9a98c}",
      ".doll-compact .ab-repair-auto{display:flex;align-items:center;gap:3px;margin:0;padding:2px 3px;border-radius:3px;background:rgba(10,7,5,.72);color:#d8c7a6;font-size:" + (u.fontPx - 2.5) + "px;line-height:1;white-space:nowrap;cursor:pointer;letter-spacing:0}",
      ".doll-compact .ab-repair-auto span{white-space:nowrap}",
      ".doll-compact .ab-repair-auto input{width:" + u.checkPx + "px;height:" + u.checkPx + "px;margin:0;flex:none;accent-color:#d8a24a}",
      ".doll-compact .ab-repair-why{font-size:" + u.reasonPx + "px;line-height:1.05;color:#e8a878;white-space:nowrap;font-weight:500}",
      ".doll-compact .ab-repair-why:empty{display:none}"
    ].join("\n");
    document.head.appendChild(s);
  }
  function html() {
    return '<button type="button" class="ab-repair-btn" data-ab-repair="1" aria-label="' + txt("button") + '">' + ICON + '<span class="ab-repair-txt"><span class="ab-repair-cost"></span><span class="ab-repair-why" data-ab-repair-why="1"></span></span></button>'
      + '<label class="ab-repair-auto"><input type="checkbox" data-ab-repair-auto="1"><span>' + txt("auto") + "</span></label>";
  }
  function sync() {
    var o = st(); if (!o || !o.player || !D().enabled) return;
    var boxes = document.querySelectorAll("#panel .doll-compact");
    if (!boxes.length) return;
    css();
    var s = status(o), on = autoOn(o.player);
    for (var i = 0; i < boxes.length; i++) {
      var box = boxes[i], el = box.querySelector(":scope > .ab-repair");
      if (!el) { el = document.createElement("div"); el.className = "ab-repair"; el.setAttribute("data-ab-repair-box", "1"); el.innerHTML = html(); box.appendChild(el); }
      var b = el.querySelector(".ab-repair-btn"), c = el.querySelector(".ab-repair-cost"), w = el.querySelector(".ab-repair-why"), cb = el.querySelector("input");
      var costTxt = s.cost ? txt("cost", { n: fmtGold(s.cost) }) : txt("button");
      if (c.textContent !== costTxt) c.textContent = costTxt;
      var off = !!s.why;
      b.classList.toggle("is-off", off);
      b.setAttribute("aria-disabled", off ? "true" : "false");
      var lab = txt("button") + (s.cost ? " " + txt("cost", { n: fmtGold(s.cost) }) : "") + (off ? ". " + s.reason : "");
      if (b.getAttribute("aria-label") !== lab) b.setAttribute("aria-label", lab);
      if (w.textContent !== s.reason) w.textContent = s.reason;
      if (cb.checked !== on) cb.checked = on;
    }
  }
  function bind() {
    document.addEventListener("click", function (ev) {
      var t = ev.target && ev.target.closest && ev.target.closest("[data-ab-repair]");
      if (!t) return;
      ev.preventDefault(); ev.stopPropagation();
      press(); sync();
    }, true);
    document.addEventListener("change", function (ev) {
      var t = ev.target;
      if (!t || !t.matches || !t.matches("input[data-ab-repair-auto]")) return;
      ev.stopPropagation();
      setAuto(t.checked);
    }, true);
    // keep the panel's own pointer handlers (drag, deselect) away from the controls
    document.addEventListener("pointerdown", function (ev) {
      var t = ev.target && ev.target.closest && ev.target.closest(".ab-repair");
      if (t) ev.stopPropagation();
    }, true);
  }
  function start() {
    if (!D().enabled) return;
    bind();
    var ui = document.getElementById("ui") || document.body;
    var pend = false;
    new MutationObserver(function () { if (pend) return; pend = true; requestAnimationFrame(function () { pend = false; sync(); }); }).observe(ui, { childList: true, subtree: true });
    setInterval(poll, Math.max(100, D().ui.pollMs));
    sync();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();

  root.ABRepair = { cost: cost, itemCost: itemCost, status: function () { return status(st()); }, press: press, setAuto: setAuto, autoOn: function () { var o = st(); return autoOn(o && o.player); }, sync: sync, poll: poll, cfg: D };
})(window);
