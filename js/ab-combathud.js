/* v88x HUD pass (TTPC-67). Compact rift/boss chrome from data/ui.json combatHud. */
(function (root) {
  "use strict";
  var CSS_ID = "ab-combat-css", metaEl = null, clockEl = null, ticking = false;
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return (D().ui || {}).combatHud || {}; }
  function strip() { var h = (D().questui || {}).hud || {}; return h.strip || {}; }
  function questHud() { return ((D().questui || {}).hud || {}).quest || {}; }
  function insets() {
    return (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0, bottom: 0 };
  }
  function st() { return root.ASHBOUND && ASHBOUND.state; }
  function world() { var s = st(); return s && s.world; }
  function isRift() { var w = world(); return !!(w && w.kind === "rift"); }
  function isBoss() { return !!(root.document && document.body && document.body.classList.contains("boss-up")); }
  function on() { var c = cfg(); return !!(c && c.enabled !== false); }
  function q(s) { return root.document && document.querySelector(s); }
  function vis(e) {
    if (!e) return false;
    var stl = getComputedStyle(e);
    if (stl.display === "none" || stl.visibility === "hidden" || e.hidden || e.classList.contains("hidden") || e.classList.contains("ab-combat-hide")) return false;
    var b = e.getBoundingClientRect();
    return b.width > 1 && b.height > 1;
  }
  function css() {
    if (!root.document || document.getElementById(CSS_ID)) return;
    var C = cfg(), B = C.boss || {}, T = C.toasts || {}, V = C.vignette || {};
    var s = document.createElement("style");
    s.id = CSS_ID;
    s.textContent = [
      "#quest-track.ab-combat-hide{display:none!important}",
      "body.combat-slim #hud::after{height:" + (V.top != null ? V.top : 44) + "px}",
      "body.combat-slim #hud::before{height:" + (V.bottom != null ? V.bottom : 64) + "px}",
      "body.combat-slim #bossbar{left:auto;transform:none;width:auto;background:" + (B.bg || "rgba(16,10,8,0.72)") + ";border:" + (B.border || "1px solid rgba(255,120,60,0.38)") + ";border-radius:" + (B.radius != null ? B.radius : 7) + "px;padding:" + (B.padY != null ? B.padY : 3) + "px " + (B.padX != null ? B.padX : 8) + "px;box-shadow:none;border-image:none}",
      "body.combat-slim #boss-name{font-size:" + (B.nameSize != null ? B.nameSize : 11) + "px;letter-spacing:.04em;line-height:1.2}",
      "body.combat-slim #bossbar .track{height:" + (B.trackH != null ? B.trackH : 6) + "px;margin-top:2px}",
      "#boss-meta{display:none;font-size:" + (B.metaSize != null ? B.metaSize : 9.5) + "px;color:rgba(236,222,200,0.8);letter-spacing:.02em;white-space:nowrap;margin-top:1px}",
      "body.combat-slim #bossbar:not(.hidden) #boss-meta{display:block}",
      "body.combat-slim #toasts{transform:none}",
      "body.combat-slim .toast{font-size:" + (T.font != null ? T.font : 10) + "px;padding:" + (T.padY != null ? T.padY : 2) + "px " + (T.padX != null ? T.padX : 6) + "px;border-radius:" + (T.radius != null ? T.radius : 6) + "px;line-height:1.25}",
      "#ab-rift-clock{font-size:" + (B.metaSize != null ? B.metaSize : 9.5) + "px;color:rgba(205,185,155,0.75);margin-left:6px;white-space:nowrap}",
      "body.boss-up #ab-rift-clock{display:none}"
    ].join("\n");
    document.head.appendChild(s);
  }
  function ensureMeta() {
    var bar = q("#bossbar");
    if (!bar) return;
    if (!metaEl) {
      metaEl = document.getElementById("boss-meta");
      if (!metaEl) {
        metaEl = document.createElement("div");
        metaEl.id = "boss-meta";
        bar.appendChild(metaEl);
      }
    } else if (metaEl.parentNode !== bar) bar.appendChild(metaEl);
  }
  function ensureClock() {
    var zone = q("#hud-zone");
    if (!zone) return;
    if (!clockEl) {
      clockEl = document.getElementById("ab-rift-clock");
      if (!clockEl) {
        clockEl = document.createElement("span");
        clockEl.id = "ab-rift-clock";
      }
    }
    if (clockEl.parentNode !== zone.parentNode && zone.parentNode) zone.parentNode.appendChild(clockEl);
  }
  function fmtMeta(w) {
    var C = cfg(), tpl = (C.boss && C.boss.meta) || "{n} left · {t}s";
    var n = 0, mons = (w && w.monsters) || [], i;
    for (i = 0; i < mons.length; i++) if (mons[i] && !mons[i].dead && !mons[i].friendly) n++;
    var t = Math.floor((w && w.riftTime) || 0);
    return tpl.split("{n}").join(String(n)).split("{t}").join(String(t));
  }
  function placeBox(el, left, top, width) {
    if (!el) return;
    el.style.left = Math.max(0, left) + "px";
    el.style.top = Math.max(0, top) + "px";
    el.style.right = "auto";
    el.style.transform = "none";
    if (width != null) el.style.width = width + "px";
  }
  function clearBox(el) {
    if (!el) return;
    el.style.left = el.style.top = el.style.right = el.style.width = el.style.transform = "";
  }
  function layout() {
    if (!on() || !root.document) return;
    css();
    var C = cfg(), S = strip(), Q = questHud(), ins = insets();
    var rift = isRift(), boss = isBoss();
    if (document.body) {
      document.body.classList.toggle("rift-up", rift);
      document.body.classList.toggle("combat-slim", rift || boss);
    }
    var qt = q("#quest-track");
    if (qt) {
      if (C.hideQuestTrackInRift && rift) qt.classList.add("ab-combat-hide");
      else qt.classList.remove("ab-combat-hide");
    }
    var topbar = q("#topbar"), map = q("#minimap"), mute = q("#btn-mute"), bossbar = q("#bossbar");
    var gap = (C.boss && C.boss.gap != null) ? C.boss.gap : 8;
    var mapGap = (C.boss && C.boss.minimapGap != null) ? C.boss.minimapGap : 8;
    var topY = (C.boss && C.boss.top != null) ? C.boss.top : 4;
    var stripRight = vis(topbar) ? topbar.getBoundingClientRect().right : (ins.left + (S.left || 8) + (S.width || 210));
    var stripBottom = vis(topbar) ? topbar.getBoundingClientRect().bottom : (ins.top + topY + 40);
    var questBottom = vis(qt) ? qt.getBoundingClientRect().bottom : stripBottom;
    var leftEdge = stripRight + gap;
    var rightLimit = innerWidth - ins.right - mapGap;
    if (vis(mute)) rightLimit = Math.min(rightLimit, mute.getBoundingClientRect().left - mapGap);
    else if (vis(map)) rightLimit = Math.min(rightLimit, map.getBoundingClientRect().left - mapGap);
    if (bossbar) {
      ensureMeta();
      if (vis(bossbar) || (boss && bossbar)) {
        var bTop = ins.top + topY;
        bossbar.style.left = Math.round(leftEdge) + "px";
        bossbar.style.right = Math.round(Math.max(0, innerWidth - rightLimit)) + "px";
        bossbar.style.width = "auto";
        bossbar.style.transform = "none";
        bossbar.style.top = Math.round(bTop) + "px";
        if (metaEl) {
          var w = world();
          metaEl.textContent = w && w.kind === "rift" ? fmtMeta(w) : "";
        }
      } else {
        bossbar.style.left = bossbar.style.right = bossbar.style.width = bossbar.style.transform = bossbar.style.top = "";
        if (metaEl) metaEl.textContent = "";
      }
    }
    if (rift) {
      ensureClock();
      if (clockEl) {
        var w2 = world();
        clockEl.textContent = w2 ? Math.floor(w2.riftTime || 0) + "s" : "";
        clockEl.hidden = boss || !w2;
      }
    } else if (clockEl) clockEl.hidden = true;

    var toastTop = (C.toasts && C.toasts.underStrip) ? (Math.max(stripBottom, questBottom) + ((C.toasts && C.toasts.gap) || 4)) : null;
    var toasts = q("#toasts");
    if (toasts && toastTop != null && (rift || boss)) {
      var tw = (C.toasts && C.toasts.maxWidth) || (S.width || 210);
      var tLeft = vis(topbar) ? topbar.getBoundingClientRect().left : (ins.left + (S.left || 8));
      placeBox(toasts, tLeft, toastTop, tw);
    } else if (toasts) clearBox(toasts);

    var chipGap = (C.chips && C.chips.gap) || 6;
    var hunger = document.getElementById("ab-hunger");
    var dur = document.getElementById("ab-durwarn");
    var attachX = leftEdge, attachY = ins.top + topY;
    if (vis(bossbar)) {
      var br = bossbar.getBoundingClientRect();
      attachX = br.right + chipGap;
      attachY = br.top;
    }
    function dockChip(el) {
      if (!el || el.hidden) return 0;
      el.style.left = Math.round(attachX) + "px";
      el.style.top = Math.round(attachY) + "px";
      el.style.transform = "none";
      el.style.right = "auto";
      var r = el.getBoundingClientRect();
      return r.width + chipGap;
    }
    if (rift || boss) {
      attachX += dockChip(hunger);
      dockChip(dur);
    } else {
      if (hunger) hunger.style.left = hunger.style.top = hunger.style.transform = "";
      if (dur) dur.style.left = dur.style.top = dur.style.transform = "";
    }
  }
  function tick() {
    ticking = true;
    try { layout(); } catch (e) {}
    if (root.requestAnimationFrame) requestAnimationFrame(tick);
    else setTimeout(tick, 250);
  }
  function boot() {
    if (!root.document) return;
    css();
    if (!ticking) tick();
    if (root.ABHudArc && ABHudArc.soon) { /* layout after the arc moves */ }
  }
  root.ABCombatHud = { layout: layout, cfg: cfg, isRift: isRift };
  if (root.document && document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else setTimeout(boot, 0);
})(typeof window !== "undefined" ? window : this);
