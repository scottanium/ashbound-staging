/* v93o (rift ladder to 100): Rift stone tier picker in bands. data/ui.json riftPanel.bands (size 10, label "{a}-{b}").
   index.html sc() asks ABRiftPick.range(openMax) for the tiers to list and puts ABRiftPick.bandsHtml(openMax) above them.
   r452 (Scott Dec 31, t2560u): player.riftPick remembers, per character, the last rift run, the picked band and each band's
   scroll position. Only a character with no history opens on the highest open tier. SAVE_VERSION 9. */
(function (root) {
  "use strict";
  function U() { var d = root.ASHBOUND_DATA || {}; return ((d.ui || {}).riftPanel || {}).bands || {}; }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function N() { return root.ABPower && ABPower.riftTiers ? ABPower.riftTiers() : 12; }
  function size() { var b = U(); return b.enabled === false ? N() : Math.max(1, (b.size | 0) || 10); }
  function count() { return Math.max(1, Math.ceil(N() / size())); }
  function curBand(openMax) { return Math.floor((Math.max(1, Math.min(N(), openMax || 1)) - 1) / size()); }
  function validTier(t) { t = Number(t); return isFinite(t) && t >= 1 ? Math.min(N(), Math.floor(t)) : null; }
  function bandOf(t) { return Math.floor((t - 1) / size()); }
  function memory(create) {
    var s = S(), p = s && s.player;
    if (!p) return null;
    var m = p.riftPick;
    if (m && typeof m === "object" && !Array.isArray(m)) {
      if (!m.scroll || typeof m.scroll !== "object" || Array.isArray(m.scroll)) m.scroll = {};
      return m;
    }
    /* heroes saved inside a rift before this change: world.name keeps the tier */
    var w = s.world, legacy = null;
    if (w && w.kind === "rift") {
      legacy = validTier(w.riftTier);
      if (!legacy && typeof w.name === "string") { var mm = /([0-9]+)$/.exec(w.name); if (mm) legacy = validTier(mm[1]); }
    }
    if (!create && !legacy) return null;
    m = p.riftPick = { last: legacy, band: legacy ? bandOf(legacy) : null, scroll: {}, reveal: !!legacy };
    return m;
  }
  function band(openMax) {
    var m = memory(false), k = m ? m.band : null;
    if (k == null || !(k >= 0) || k >= count()) k = m && validTier(m.last) ? bandOf(validTier(m.last)) : curBand(openMax);
    return k;
  }
  function selected(t) { var m = memory(false); return !!m && validTier(m.last) === Number(t); }

  function range(openMax) {
    if (count() <= 1) return [1, N()];
    var a = band(openMax) * size() + 1;
    return [a, Math.min(N(), a + size() - 1)];
  }
  function fill(t, o) { return String(t).replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : m; }); }
  function bandsHtml(openMax) {
    if (count() <= 1) return "";
    var k = band(openMax), cur = curBand(openMax), out = [], lab = U().label || "{a}-{b}";
    for (var i = 0; i < count(); i++) {
      var a = i * size() + 1, b = Math.min(N(), a + size() - 1);
      out.push('<button class="rift-band' + (i === k ? " is-sel" : "") + (a > openMax ? " is-locked" : "") + (i === cur ? " is-cur" : "") + '" type="button" data-act="rift-band" data-band="' + i + '" aria-pressed="' + (i === k) + '">' + fill(lab, { a: a, b: b }) + "</button>");
    }
    return '<div class="rift-bands" role="group" aria-label="' + (U().aria || "Tier bands") + '">' + out.join("") + "</div>";
  }
  var owners = typeof WeakMap === "function" ? new WeakMap() : null;
  var dirty = false, lastInput = -1e9;
  function time() { return root.performance ? performance.now() : Date.now(); }
  function list() {
    var d = root.document; if (!d) return null;
    var panel = d.getElementById("panel");
    if (!panel || panel.classList.contains("hidden")) return null;
    return panel.querySelector(".rift-scroll");
  }
  function save() {
    if (!dirty) return;
    dirty = false;
    try { if (root.ASHBOUND && ASHBOUND.save) ASHBOUND.save(); } catch (e) { dirty = true; }
  }
  function live(el) {
    var s = S();
    return !!el && el.isConnected && !!s && !!s.player && !!s.ui && s.ui.panel === "rift" &&
      (!owners || owners.get(el) === s.player);
  }
  function record(el) {
    if (!live(el)) return;
    var k = Number(el.getAttribute("data-rift-band"));
    if (!isFinite(k)) return;
    var m = memory(true);
    m.band = k;
    m.scroll[String(k)] = Math.max(0, el.scrollTop || 0);
    dirty = true;
  }
  function pick(k) {
    var s = S(); if (!s || !s.ui) return { save: false };
    k = Math.max(0, Math.min(count() - 1, Number(k) || 0));
    var el = list(), previous = el ? el.scrollTop || 0 : 0;
    var m = memory(true);
    if (el) {
      var old = Number(el.getAttribute("data-rift-band"));
      m.scroll[String(old)] = previous;
    }
    m.band = k;
    /* a tab not visited before keeps the current place in the list */
    if (typeof m.scroll[String(k)] !== "number") m.scroll[String(k)] = previous;
    s.ui.riftBand = k;
    dirty = true;
    return { save: false };
  }
  function visible(el, row) {
    if (!el || !row) return false;
    var a = el.getBoundingClientRect(), b = row.getBoundingClientRect();
    return b.top >= a.top - 1 && b.bottom <= a.bottom + 1;
  }
  function started(tier) {
    var s = S(), t = validTier(tier);
    if (!s || !s.player || !t) return;
    var m = memory(true), k = bandOf(t), el = list();
    m.last = t;
    m.band = k;
    m.reveal = false;
    if (el && Number(el.getAttribute("data-rift-band")) === k) {
      m.scroll[String(k)] = Math.max(0, el.scrollTop || 0);
      var row = el.querySelector('.rift-tier[data-tier="' + t + '"]');
      if (!visible(el, row)) m.reveal = true;
    } else m.reveal = true;
    if (s.ui) s.ui.riftBand = k;
    dirty = true;
    setTimeout(save, 0);
  }
  function restoreScroll(el) {
    if (!el) el = list();
    if (!el) return;
    var s = S(); if (!s || !s.player) return;
    var m = memory(false);
    if (!m) {
      if (owners) owners.set(el, s.player);
      return;
    }
    if (owners) {
      var owner = owners.get(el);
      if (owner && owner !== s.player) return;
      owners.set(el, s.player);
    }
    var k = Number(el.getAttribute("data-rift-band"));
    var want = m.scroll[String(k)];
    if (m.reveal && validTier(m.last) && bandOf(validTier(m.last)) === k) {
      var row = el.querySelector('.rift-tier[data-tier="' + Number(m.last) + '"]');
      if (row && el.clientHeight > 0) {
        if (typeof want === "number") el.scrollTop = want;
        if (!visible(el, row)) {
          var a = el.getBoundingClientRect(), b = row.getBoundingClientRect();
          el.scrollTop = Math.max(0, el.scrollTop + (b.top - a.top) - (el.clientHeight - b.height) / 2);
        }
        want = m.scroll[String(k)] = el.scrollTop;
        m.reveal = false;
        dirty = true;
      }
    }
    if (typeof want === "number" && isFinite(want)) {
      if (el.clientHeight > 0 || want === 0) {
        var max = Math.max(0, el.scrollHeight - el.clientHeight);
        var top = Math.min(want, max);
        if (Math.abs(el.scrollTop - top) > 1) el.scrollTop = top;
      }
    }
  }
  if (root.document) {
    var d = root.document;
    ["touchstart", "touchmove", "wheel", "pointerdown", "keydown"].forEach(function (type) {
      d.addEventListener(type, function (e) {
        var el = list();
        if (el && e.target && (el === e.target || el.contains(e.target))) lastInput = time();
      }, { capture: true, passive: true });
    });
    d.addEventListener("scroll", function (e) {
      var el = e.target;
      if (!el || !el.classList || !el.classList.contains("rift-scroll") || !live(el)) return;
      var m = memory(false), k = el.getAttribute("data-rift-band");
      var prev = m && m.scroll ? m.scroll[k] : undefined;
      var top = el.scrollTop || 0;
      if (typeof prev === "number" && Math.abs(prev - top) <= 1) return;
      var recent = time() - lastInput < 1200;
      if (!recent && typeof prev === "number") {
        /* layout or a rebuild moved the list: put the player's place back */
        restoreScroll(el);
        return;
      }
      if (!m && !recent) return;
      record(el);
    }, { capture: true, passive: true });
    root.addEventListener("pagehide", function () {
      var el = list();
      if (live(el) && time() - lastInput < 1200) record(el);
      save();
    });
  }
  setInterval(function () {
    var s = S();
    if (dirty && s && s.player && (!s.ui || s.ui.panel !== "rift")) save();
  }, 400);
  if (root.document) {
    var st = document.createElement("style");
    st.textContent = ".rift-bands{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:4px;margin:2px 0 6px;flex:none}" +
      ".rift-band{min-height:32px;padding:2px 0;font-size:11px;font-weight:600;line-height:1.1;letter-spacing:0;color:var(--ink,#e9dcc4);background:rgba(40,28,22,.72);border:1px solid rgba(182,164,143,.35);border-radius:6px;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;cursor:pointer}" +
      ".rift-band.is-sel{border-color:var(--ember-2,#e9a25a);color:#fff3df;background:rgba(120,52,24,.8);box-shadow:inset 0 0 0 1px rgba(233,162,90,.45)}" +
      ".rift-band.is-locked{opacity:.45}" +
      ".rift-band.is-cur:not(.is-sel){border-color:rgba(233,162,90,.6)}" +
      ".rift-tier.is-sel{border-color:var(--ember-2,#e9a25a)!important;background:rgba(120,52,24,.8)!important;box-shadow:inset 0 0 0 2px rgba(233,162,90,.85)!important;color:#fff3df}";
    (document.head || document.documentElement).appendChild(st);
  }
  /* r452: remember the other Test Grounds pickers per character, including across reloads. */
  var trackers = {}, trackerTimer = null;
  function cp(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function syncTracker(name, tr) {
    var s = S(), pl = s && s.player;
    if (!pl || s.mode === "title" || s.mode === "create") return;
    if (tr.owner !== pl) {
      if (tr.owner) tr.flush(tr.owner);
      var had = !!tr.owner;
      tr.owner = pl;
      var saved = pl.testPickers && pl.testPickers[name];
      if (saved && typeof saved === "object") tr.def.write(cp(saved));
      else if (had) tr.def.write(cp(tr.defaults));
      tr.last = JSON.stringify(tr.def.read());
      return;
    }
    tr.flush(pl);
  }
  function trackPicker(name, def) {
    if (trackers[name]) { syncTracker(name, trackers[name]); return; }
    var tr = trackers[name] = { def: def, owner: null, defaults: cp(def.read()), last: null };
    tr.flush = function (pl) {
      var now = def.read(), txt = JSON.stringify(now);
      if (txt === tr.last) return;
      tr.last = txt;
      if (!pl.testPickers || typeof pl.testPickers !== "object" || Array.isArray(pl.testPickers)) pl.testPickers = {};
      pl.testPickers[name] = cp(now);
      if (pl === (S() && S().player)) {
        clearTimeout(trackerTimer);
        trackerTimer = setTimeout(function () {
          try { if (root.ASHBOUND && ASHBOUND.save) ASHBOUND.save(); } catch (e) {}
        }, 800);
      }
    };
    syncTracker(name, tr);
  }
  function fields(obj, keys) {
    return {
      read: function () { var o = {}; keys.forEach(function (k) { if (obj[k] !== undefined) o[k] = obj[k]; }); return o; },
      write: function (o) { keys.forEach(function (k) { if (o && Object.prototype.hasOwnProperty.call(o, k)) obj[k] = cp(o[k]); else delete obj[k]; }); }
    };
  }
  function trackFields(name, obj, keys) {
    if (trackers[name]) { syncTracker(name, trackers[name]); return; }
    trackPicker(name, fields(obj, keys));
  }
  function syncOthers() {
    Object.keys(trackers).forEach(function (name) {
      try { syncTracker(name, trackers[name]); } catch (e) {}
    });
  }
  setInterval(syncOthers, 400);
  if (root.addEventListener) root.addEventListener("pagehide", syncOthers);

  root.ABRiftPick = { track: trackPicker, trackFields: trackFields, syncOthers: syncOthers, range: range, bandsHtml: bandsHtml, pick: pick, band: band, size: size, count: count,
    selected: selected, started: started, restoreScroll: restoreScroll };
})(typeof window !== "undefined" ? window : self);
