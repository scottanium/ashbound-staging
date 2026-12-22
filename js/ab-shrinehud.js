/* v94b TTPC-267 (MASTER-LIST LATER, Dec 1): Shrine buff HUD icons.
   Active shrine buffs (player.buffs entries whose id is a shrine in data/content.json "shrines" or an event shrine
   bargain in "bargains": Ember / Warden / Fortune Shrine, Ash Bargain, Quiet Glass, Sweet Sap, Uncut Name) get a
   compact painted dark-fantasy badge tucked on the left HUD edge, under the quest tracker, clear of the minimap,
   minion count chips (right edge), joystick and skill buttons.
   Each badge: its own painted icon, crisp dark rim, live countdown seconds, and a radial duration sweep that drains
   as the buff runs out. Tap / hover shows a tooltip with the shrine name, the exact stat lines the buff gives
   (window.abModLines, the same formatter item cards use) and the seconds left. Badges are removed as soon as the
   buff expires. DOM only, updated from the HUD refresh (ABMinionHud.update hook) plus a light 250 ms timer while
   any shrine buff is up; the sweep is a CSS conic-gradient driven by a custom property. No canvas work. */
(function (root) {
  "use strict";
  var CSS_ID = "ab-shrinehud-css", EL_ID = "ab-shrine-hud", TIP_ID = "ab-shrine-tip";
  var peaks = {}, tipFor = null, tipTimer = 0, lastSig = "", poll = 0, hooked = false;

  function D() { return root.ASHBOUND_DATA || {}; }
  function defs() {
    var m = {}, d = D(), i, a = d.shrines || [], b = d.bargains || [];
    for (i = 0; i < a.length; i++) if (a[i] && a[i].id) m[a[i].id] = a[i];
    for (i = 0; i < b.length; i++) if (b[i] && b[i].id) m[b[i].id] = b[i];
    return m;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); }

  /* painted icons (inline SVG, one per shrine type) */
  var ART = {
    ember_shrine: '<defs><radialGradient id="shE" cx="50%" cy="62%" r="55%"><stop offset="0" stop-color="#fff3b0"/><stop offset=".45" stop-color="#ff9a2e"/><stop offset="1" stop-color="#a3260a"/></radialGradient></defs>' +
      '<path d="M16 3.5c1.2 4.2 6.4 6.3 6.4 12.4A6.6 6.6 0 0 1 16 22.6a6.6 6.6 0 0 1-6.4-6.7c0-3.6 2.2-5.2 3.1-8.3.9 2 1.4 3.2 2.6 4.1C15.6 9.4 15.2 6.3 16 3.5z" fill="url(#shE)" stroke="#2a0d04" stroke-width="1.1"/>' +
      '<path d="M16 12.2c.6 2 2.8 3 2.8 5.3A2.9 2.9 0 0 1 16 20.4a2.9 2.9 0 0 1-2.8-2.9c0-2 1.6-2.8 2.8-5.3z" fill="#fff6cf" opacity=".9"/>' +
      '<path d="M9.5 25.5h13" stroke="#6b4a2c" stroke-width="2" stroke-linecap="round"/>',
    warden_shrine: '<defs><linearGradient id="shW" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1dcae"/><stop offset=".55" stop-color="#b08a52"/><stop offset="1" stop-color="#5a4024"/></linearGradient></defs>' +
      '<path d="M16 3.6l9 3v7.2c0 5.6-3.8 9.6-9 11.6-5.2-2-9-6-9-11.6V6.6z" fill="url(#shW)" stroke="#1a100a" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<path d="M16 6.4l6.4 2.2v5.1c0 4-2.6 7-6.4 8.6-3.8-1.6-6.4-4.6-6.4-8.6V8.6z" fill="none" stroke="#3b2916" stroke-width=".9" opacity=".8"/>' +
      '<path d="M16 9v10.5M12.3 12.6h7.4" stroke="#fff1cc" stroke-width="1.8" stroke-linecap="round"/>',
    fortune_shrine: '<defs><radialGradient id="shF" cx="40%" cy="35%" r="65%"><stop offset="0" stop-color="#fff4b8"/><stop offset=".6" stop-color="#e2b23c"/><stop offset="1" stop-color="#8a5c12"/></radialGradient></defs>' +
      '<ellipse cx="16" cy="17.5" rx="9.2" ry="8.4" fill="#6e470e"/>' +
      '<circle cx="16" cy="15.6" r="9" fill="url(#shF)" stroke="#2a1a06" stroke-width="1.1"/>' +
      '<circle cx="16" cy="15.6" r="6.2" fill="none" stroke="#8a5c12" stroke-width=".9"/>' +
      '<path d="M16 11.2l1.4 2.9 3.2.4-2.3 2.2.6 3.2-2.9-1.6-2.9 1.6.6-3.2-2.3-2.2 3.2-.4z" fill="#fff3b0" stroke="#7a4e0c" stroke-width=".5"/>',
    ash_bargain: '<defs><radialGradient id="shA" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#ffb27a"/><stop offset=".6" stop-color="#b8341a"/><stop offset="1" stop-color="#3a0c08"/></radialGradient></defs>' +
      '<path d="M16 4.2c3.8 5.2 7 8.4 7 12.6A7 7 0 0 1 16 24a7 7 0 0 1-7-7.2c0-4.2 3.2-7.4 7-12.6z" fill="url(#shA)" stroke="#1c0604" stroke-width="1.1"/>' +
      '<path d="M15.2 8.5l-1.6 4.6 2.6 1.6-2 4.6 2.4 3.2" fill="none" stroke="#ffd9a8" stroke-width="1.1" stroke-linejoin="round"/>' +
      '<path d="M6.5 26.5c3-1.4 6.3-1.4 9.5 0s6.3 1.4 9.5 0" fill="none" stroke="#7a6a5c" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>',
    glass_quiet: '<defs><linearGradient id="shG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e6fbff"/><stop offset=".5" stop-color="#8fd3e6"/><stop offset="1" stop-color="#2f6f8a"/></linearGradient></defs>' +
      '<path d="M17.5 3.5l6 8.5-4.2 13.5h-7.4L8.5 12.8z" fill="url(#shG)" stroke="#0a1c24" stroke-width="1.1" stroke-linejoin="round"/>' +
      '<path d="M17.5 3.5l-1.8 9.3-3.8 12.7M15.7 12.8l7.8-.8" fill="none" stroke="#f4feff" stroke-width=".8" opacity=".85"/>' +
      '<path d="M11.5 17.5c1.6-1 3-.9 4.5 0s2.9 1 4.5 0" fill="none" stroke="#d8f6ff" stroke-width="1" opacity=".8"/>',
    sap_sweet: '<defs><linearGradient id="shS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3e08a"/><stop offset=".55" stop-color="#c79a2c"/><stop offset="1" stop-color="#6a4a10"/></linearGradient></defs>' +
      '<path d="M16 3.8c2.6 4.6 6.2 7.8 6.2 12.2A6.2 6.2 0 0 1 16 22.4a6.2 6.2 0 0 1-6.2-6.4C9.8 11.6 13.4 8.4 16 3.8z" fill="url(#shS)" stroke="#241804" stroke-width="1.1"/>' +
      '<ellipse cx="13.8" cy="14.8" rx="1.5" ry="2.6" fill="#fff6c8" opacity=".8" transform="rotate(18 13.8 14.8)"/>' +
      '<path d="M16 22.4c0 2 .8 3.2.8 4.4" stroke="#c79a2c" stroke-width="1.6" stroke-linecap="round"/>',
    pale_name: '<defs><linearGradient id="shP" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ece6da"/><stop offset="1" stop-color="#8e887c"/></linearGradient></defs>' +
      '<path d="M8 5.5c2.6-1.2 5.2-1.2 8 0s5.4 1.2 8 0v19.2c-2.6 1.2-5.2 1.2-8 0s-5.4-1.2-8 0z" fill="url(#shP)" stroke="#1c1a16" stroke-width="1.1" stroke-linejoin="round"/>' +
      '<path d="M11.5 11h9M11.5 15h6.5M11.5 19h8" stroke="#5a554c" stroke-width="1.2" stroke-linecap="round" opacity=".75"/>' +
      '<path d="M18.5 13.5l2.5 3-2.5 3" fill="none" stroke="#b8341a" stroke-width="1.1" opacity=".0"/>'
  };
  var FALLBACK = '<circle cx="16" cy="15" r="9" fill="#c9a36a" stroke="#1a100a" stroke-width="1.2"/><path d="M16 9v12M10 15h12" stroke="#fff1cc" stroke-width="1.8"/>';
  function svg(id) {
    return '<svg viewBox="0 0 32 30" width="100%" height="100%" aria-hidden="true" focusable="false">' + (ART[id] || FALLBACK) + "</svg>";
  }

  function ensureCss() {
    if (document.getElementById(CSS_ID)) return;
    var s = document.createElement("style");
    s.id = CSS_ID;
    s.textContent = [
      "#" + EL_ID + "{position:absolute;left:calc(4px + var(--safe-l, 0px));top:calc(92px + var(--safe-t, 0px));z-index:5;display:flex;flex-direction:column;gap:5px;pointer-events:none}",
      "#" + EL_ID + ".sh-row{flex-direction:row;gap:5px}",
      "#" + EL_ID + ".sh-grid{display:grid;grid-template-columns:repeat(2,auto);gap:5px 3px}",
      "#" + EL_ID + ".hidden,body.panel-open #" + EL_ID + ",body.scene-card #" + EL_ID + "{display:none!important}",
      "#" + EL_ID + " .sh-badge{position:relative;width:32px;height:32px;border-radius:50%;pointer-events:auto;cursor:pointer;touch-action:manipulation;" +
        "background:conic-gradient(var(--sh-col,#ffb067) calc(var(--sh-p,1) * 360deg),rgba(40,28,18,.85) 0);" +
        "box-shadow:0 0 0 1.5px #070403,0 2px 6px rgba(0,0,0,.7),0 0 7px var(--sh-glow,rgba(255,150,60,.35));-webkit-tap-highlight-color:transparent}",
      "#" + EL_ID + " .sh-core{position:absolute;inset:3px;border-radius:50%;overflow:hidden;display:flex;align-items:center;justify-content:center;" +
        "background:radial-gradient(circle at 42% 34%,#3a2a1c 0,#1c130c 62%,#0c0805 100%);box-shadow:inset 0 0 0 1px #070403,inset 0 0 6px rgba(0,0,0,.85)}",
      "#" + EL_ID + " .sh-core svg{width:88%;height:88%;display:block;filter:drop-shadow(0.8px 0 0 #050302) drop-shadow(-0.8px 0 0 #050302) drop-shadow(0 0.8px 0 #050302) drop-shadow(0 -0.8px 0 #050302)}",
      "#" + EL_ID + " .sh-sec{position:absolute;left:50%;bottom:-3px;transform:translateX(-50%);min-width:16px;padding:0 3px;border-radius:6px;background:rgba(10,6,4,.92);border:1px solid #070403;" +
        "color:#ffe9c2;font:700 9px/11px 'AB Cinzel',Georgia,serif;text-align:center;font-variant-numeric:tabular-nums;text-shadow:0 1px 1px #000;white-space:nowrap}",
      "#" + EL_ID + " .sh-badge.sh-low .sh-sec{color:#ff9a6a}",
      "#" + EL_ID + " .sh-badge.sh-new{animation:abShPop .45s ease-out}",
      "@keyframes abShPop{0%{transform:scale(.6);opacity:0}60%{transform:scale(1.12)}100%{transform:scale(1);opacity:1}}",
      "body.ab-lu-low #" + EL_ID + " .sh-badge.sh-new{animation:none}",
      "@media (prefers-reduced-motion:reduce){#" + EL_ID + " .sh-badge.sh-new{animation:none}}",
      "#" + TIP_ID + "{position:absolute;z-index:40;max-width:210px;padding:6px 9px 7px;border-radius:7px;background:linear-gradient(180deg,rgba(30,20,12,.97),rgba(14,9,6,.97));" +
        "border:1px solid #070403;outline:1px solid rgba(217,178,94,.7);box-shadow:0 3px 12px rgba(0,0,0,.75);color:#f3e6cc;font:600 11px/1.35 Georgia,serif;pointer-events:none}",
      "#" + TIP_ID + ".hidden{display:none}",
      "#" + TIP_ID + " b{display:block;color:#ffd08a;font:700 12px/1.3 'AB Cinzel',Georgia,serif;margin-bottom:2px}",
      "#" + TIP_ID + " span{display:block}",
      "#" + TIP_ID + " span.sh-neg{color:#ff9a7a}",
      "#" + TIP_ID + " em{display:block;margin-top:3px;font-style:normal;color:#cbb998;font-size:10px}",
      "@media (max-height:420px){#" + EL_ID + "{gap:4px}#" + EL_ID + " .sh-badge{width:31px;height:31px}}"
    ].join("");
    document.head.appendChild(s);
  }
  function ensureEl() {
    var el = document.getElementById(EL_ID);
    if (el) return el;
    var hud = document.getElementById("hud");
    if (!hud) return null;
    ensureCss();
    el = document.createElement("div");
    el.id = EL_ID;
    el.className = "hidden";
    el.setAttribute("aria-label", "Active shrine buffs");
    hud.appendChild(el);
    el.addEventListener("click", function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest(".sh-badge") : null;
      if (!b) return;
      ev.stopPropagation();
      if (tipFor === b.getAttribute("data-shrine")) hideTip(); else showTip(b);
    });
    el.addEventListener("pointerover", function (ev) {
      if (ev.pointerType && ev.pointerType !== "mouse") return;
      var b = ev.target && ev.target.closest ? ev.target.closest(".sh-badge") : null;
      if (b) showTip(b, true);
    });
    el.addEventListener("pointerout", function (ev) {
      if (ev.pointerType && ev.pointerType !== "mouse") return;
      hideTip();
    });
    document.addEventListener("pointerdown", function (ev) {
      if (!tipFor) return;
      if (el.contains(ev.target)) return;
      hideTip();
    }, true);
    return el;
  }
  function tipEl() {
    var t = document.getElementById(TIP_ID);
    if (t) return t;
    var hud = document.getElementById("hud");
    if (!hud) return null;
    t = document.createElement("div");
    t.id = TIP_ID;
    t.className = "hidden";
    t.setAttribute("role", "tooltip");
    hud.appendChild(t);
    return t;
  }

  function active(state) {
    var p = state && state.player, out = [], m = defs();
    var bs = (p && p.buffs) || [];
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (!b || !m[b.id] || !(b.remaining > 0)) continue;
      out.push({ id: b.id, def: m[b.id], name: b.name || m[b.id].name || b.id, remaining: b.remaining, mods: b.mods || m[b.id].mods || {}, duration: m[b.id].duration || 0 });
    }
    return out;
  }
  function lines(mods) {
    try { if (typeof root.abModLines === "function") return root.abModLines(mods) || []; } catch (e) {}
    var out = [];
    for (var k in mods) out.push(k + " " + mods[k]);
    return out;
  }
  function secs(t) { return Math.max(0, Math.ceil(t - 1e-6)); }

  var STEP = 37;
  function vis(e) {
    if (!e) return null;
    var cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity || "1") === 0 || e.classList.contains("hidden") || e.classList.contains("ab-combat-hide")) return null;
    var r = e.getBoundingClientRect();
    return (r.width > 1 && r.height > 1) ? r : null;
  }
  function hits(a, b, pad) { pad = pad || 3; return !(a.right + pad <= b.left || b.right + pad <= a.left || a.bottom + pad <= b.top || b.bottom + pad <= a.top); }
  /* Candidate anchors, in priority order: left edge under the quest tracker / tutor, left edge higher up, a row along the top
     right of the hero strip, a row under the minimap (left of the minion chips). First candidate whose badges hit nothing wins. */
  function place() {
    var el = document.getElementById(EL_ID);
    if (!el) return;
    var n = el.children.length || 1;
    var W = innerWidth, H = innerHeight;
    var obs = [];
    var sel = ["#topbar", "#quest-track", "#tutor", "#minimap", "#bossbar", "#staging-badge", "#toasts", "#hint", "#joystick", "#cast", "#skillbar",
      "#btn-attack", "#skill-ult", "#ab-dodge", "#dock-left", "#dock-right", "#belt-left", "#belt-right", "#life-orb", "#mana-orb", "#stam-bar", "#interact", "#ab-minion-hud",
      "#point-hint", "#quest-banner", "#channel", "#mod-note", ".flask", "[id^='skill-']"];
    for (var i = 0; i < sel.length; i++) {
      var list;
      try { list = document.querySelectorAll(sel[i]); } catch (e) { continue; }
      for (var j = 0; j < list.length; j++) {
        var e2 = list[j];
        if ((e2.id === "hint" || e2.id === "toasts" || e2.id === "mod-note") && !String(e2.textContent || "").trim() && !e2.children.length) continue; /* empty containers keep a box but draw nothing */
        var r = vis(e2); if (r) obs.push(r);
      }
    }
    var safeL = 0, safeT = 0;
    try { var cs = getComputedStyle(document.documentElement); safeL = parseFloat(cs.getPropertyValue("--safe-l")) || 0; safeT = parseFloat(cs.getPropertyValue("--safe-t")) || 0; } catch (e) {}
    var tb = vis(document.getElementById("topbar")), qt = vis(document.getElementById("quest-track")), tu = vis(document.getElementById("tutor")), mm = vis(document.getElementById("minimap"));
    var safeL = 0, safeT = 0, safeR = 0;
    try { var cs = getComputedStyle(document.documentElement); safeL = parseFloat(cs.getPropertyValue("--safe-l")) || 0; safeT = parseFloat(cs.getPropertyValue("--safe-t")) || 0; safeR = parseFloat(cs.getPropertyValue("--safe-r")) || 0; } catch (e) {}
    var tb = vis(document.getElementById("topbar")), qt = vis(document.getElementById("quest-track")), tu = vis(document.getElementById("tutor")), mm = vis(document.getElementById("minimap"));
    var hn = document.getElementById("hint"), hint = hn && String(hn.textContent || "").trim() ? vis(hn) : null;
    var leftX = Math.round(3 + safeL);
    var belowLeft = 0;
    [tb, qt, tu, hint].forEach(function (r) { if (r && r.left < 160) belowLeft = Math.max(belowLeft, r.bottom); });
    var size = el.firstElementChild ? el.firstElementChild.getBoundingClientRect().width || 32 : 32;
    var gap = STEP - size;
    var colH = n * size + (n - 1) * gap + 4, rowW = n * size + (n - 1) * gap;
    var js = vis(document.getElementById("joystick"));
    var cands = [];
    /* A: vertical column hugging the left edge (safe area), under the quest tracker / tutor / hint cards */
    cands.push({ col: true, x: leftX, y: Math.ceil(belowLeft + 8) });
    /* B: same left column, allowed to run beside the joystick if it stays left of it */
    /* B: two slim columns on the left edge when one column would run past the bottom */
    var gridH = Math.ceil(n / 2) * size + (Math.ceil(n / 2) - 1) * gap + 4;
    if (n > 3) cands.push({ col: true, grid: true, x: leftX, y: Math.ceil(belowLeft + 8) });
    /* C: vertical column hugging the right edge under the minimap (below the minion chips when they show) */
    if (mm) {
      var ry = Math.ceil(mm.bottom + 6), mh = vis(document.getElementById("ab-minion-hud"));
      if (mh) ry = Math.max(ry, Math.ceil(mh.bottom + 6));
      cands.push({ col: true, x: Math.round(mm.right - size), y: ry });
    }
    /* D: horizontal row along the top edge, right of the hero strip */
    cands.push({ col: false, x: Math.ceil((tb ? tb.right : 280) + 10), y: Math.round(4 + safeT) });
    /* E: left column starting just under the top bar (quest tracker hidden) */
    cands.push({ col: true, x: leftX, y: Math.ceil((tb ? tb.bottom : 48) + 6) });
    var best = null, bestScore = 1e9;
    for (var c = 0; c < cands.length; c++) {
      var cd = cands[c];
      var w = cd.grid ? size * 2 + gap : cd.col ? size : rowW, h = cd.grid ? gridH : cd.col ? colH : size + 4;
      var box = { left: cd.x, top: cd.y, right: cd.x + w, bottom: cd.y + h };
      var score = 0;
      if (box.right > W - 2 - safeR || box.bottom > H - 2 || box.left < 0 || box.top < 0) score += 100;
      for (var k = 0; k < obs.length; k++) if (hits(box, obs[k])) score++;
      if (score === 0) { best = cd; break; }
      if (score < bestScore) { bestScore = score; best = cd; }
    }
    el.classList.toggle("sh-row", !best.col);
    el.classList.toggle("sh-grid", !!best.grid);
    el.style.left = best.x + "px";
    el.style.top = best.y + "px";
    el.style.right = "auto";
  }

  function showTip(b, hover) {
    var t = tipEl();
    if (!t || !b) return;
    var id = b.getAttribute("data-shrine");
    var st = root.ASHBOUND && ASHBOUND.state;
    var a = active(st).filter(function (x) { return x.id === id; })[0];
    if (!a) { hideTip(); return; }
    var ls = lines(a.mods);
    t.innerHTML = "<b>" + esc(a.name) + "</b>" + ls.map(function (l) {
      l = String(l).replace(/\+\s*-\s*/g, "-");
      var neg = /(^|\s)-\s*\d/.test(l);
      return '<span' + (neg ? ' class="sh-neg"' : "") + ">" + esc(l) + "</span>";
    }).join("") + "<em>" + secs(a.remaining) + "s left</em>";
    t.classList.remove("hidden");
    var hr = (document.getElementById("hud") || document.body).getBoundingClientRect();
    var r = b.getBoundingClientRect();
    var row = document.getElementById(EL_ID) && document.getElementById(EL_ID).classList.contains("sh-row");
    t.style.left = Math.round(row ? Math.max(4, Math.min(r.left - hr.left, innerWidth - t.getBoundingClientRect().width - 4)) : r.right - hr.left + 8) + "px";
    if (row) { t.style.top = Math.round(r.bottom - hr.top + 6) + "px"; t.setAttribute("data-row", "1"); } else t.removeAttribute("data-row");
    var th = t.getBoundingClientRect().height;
    if (!row) t.style.top = Math.round(Math.max(4, Math.min(r.top - hr.top - 2, innerHeight - th - 4))) + "px";
    tipFor = id;
    clearTimeout(tipTimer);
    if (!hover) tipTimer = setTimeout(hideTip, 4000);
  }
  function hideTip() {
    tipFor = null;
    clearTimeout(tipTimer);
    var t = document.getElementById(TIP_ID);
    if (t) t.classList.add("hidden");
  }

  var COL = { ember_shrine: "#ff8a3c", warden_shrine: "#e8c890", fortune_shrine: "#ffd75a", ash_bargain: "#e0563a", glass_quiet: "#8fd3e6", sap_sweet: "#d8b84a", pale_name: "#d8d2c4" };

  function update(state) {
    state = state || (root.ASHBOUND && ASHBOUND.state);
    var el = ensureEl();
    if (!el) return;
    if (!state || state.mode !== "play" || !state.world || !state.player) {
      if (lastSig !== "") { el.classList.add("hidden"); el.innerHTML = ""; lastSig = ""; hideTip(); }
      peaks = {};
      stopPoll();
      return;
    }
    var list = active(state);
    if (!list.length) {
      if (lastSig !== "") { el.classList.add("hidden"); el.innerHTML = ""; lastSig = ""; }
      if (tipFor) hideTip();
      peaks = {};
      stopPoll();
      return;
    }
    startPoll();
    var seen = {}, sig = [];
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      seen[a.id] = true;
      var pk = Math.max(peaks[a.id] || 0, a.duration || 0, a.remaining);
      peaks[a.id] = pk;
      var badge = el.querySelector('.sh-badge[data-shrine="' + a.id + '"]');
      if (!badge) {
        badge = document.createElement("div");
        badge.className = "sh-badge sh-new";
        badge.setAttribute("data-shrine", a.id);
        badge.setAttribute("role", "button");
        badge.style.setProperty("--sh-col", COL[a.id] || "#ffb067");
        badge.innerHTML = '<span class="sh-core">' + svg(a.id) + '</span><span class="sh-sec"></span>';
        el.appendChild(badge);
      }
      var frac = pk > 0 ? Math.max(0, Math.min(1, a.remaining / pk)) : 0;
      badge.style.setProperty("--sh-p", frac.toFixed(3));
      var sc = String(secs(a.remaining));
      var secEl = badge.querySelector(".sh-sec");
      if (secEl && secEl.textContent !== sc) secEl.textContent = sc;
      badge.classList.toggle("sh-low", a.remaining <= 5);
      var lab = a.name + ": " + lines(a.mods).join(", ") + " (" + sc + "s left)";
      if (badge.getAttribute("aria-label") !== lab) { badge.setAttribute("aria-label", lab); badge.title = lab; }
      sig.push(a.id);
    }
    for (var k in peaks) if (!seen[k]) delete peaks[k];
    var kids = el.querySelectorAll(".sh-badge");
    for (var j = 0; j < kids.length; j++) if (!seen[kids[j].getAttribute("data-shrine")]) kids[j].remove();
    /* keep DOM order = buff order */
    for (var q = 0; q < list.length; q++) {
      var bb = el.querySelector('.sh-badge[data-shrine="' + list[q].id + '"]');
      if (bb && el.children[q] !== bb) el.insertBefore(bb, el.children[q] || null);
    }
    lastSig = sig.join("|");
    el.classList.remove("hidden");
    place();
    if (tipFor) {
      if (!seen[tipFor]) hideTip();
      else { var tb2 = el.querySelector('.sh-badge[data-shrine="' + tipFor + '"]'); var t = document.getElementById(TIP_ID); if (tb2 && t) { var em = t.querySelector("em"); var a2 = list.filter(function (x) { return x.id === tipFor; })[0]; if (em && a2) em.textContent = secs(a2.remaining) + "s left"; } }
    }
  }
  function startPoll() { if (!poll && root.setInterval) poll = root.setInterval(function () { try { update(); } catch (e) {} }, 250); }
  function stopPoll() { if (poll) { clearInterval(poll); poll = 0; } }

  function hook() {
    if (hooked) return;
    if (root.ABMinionHud && typeof ABMinionHud.update === "function") {
      var prev = ABMinionHud.update;
      ABMinionHud.update = function (st) { var r = prev.apply(this, arguments); try { update(st); } catch (e) {} return r; };
      hooked = true;
    }
  }
  hook();
  if (root.document) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { hook(); ensureEl(); });
    else { hook(); }
    root.addEventListener("load", function () { hook(); });
    root.addEventListener("resize", function () { try { place(); } catch (e) {} });
  }

  root.ABShrineHud = { update: update, active: active, lines: lines, hideTip: hideTip, ids: function () { return Object.keys(defs()); } };
})(typeof window !== "undefined" ? window : globalThis);
