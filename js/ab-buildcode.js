/* v88b TTPC-115: compact shareable build codes (Settings / Menu).
   Export serializes the worn loadout (class, level, paragon, allocated stats, skill trees /
   books / points, skill bar, equipped gear + charm pouch) as AB1: + base64url(JSON).
   Import writes a separate test slot (10-14), named "Imported: <name>", and never writes slots 0-2.
   Text and slot counts live in data/buildcode.json (ASHBOUND_DATA.buildCode). */
(function (root) {
  "use strict";
  var DEF = {
    prefix: "AB1:",
    version: 1,
    importSlotBase: 10,
    importSlotCount: 5,
    title: "Build code",
    blurb: "Share the hero you're wearing. Import opens a separate test hero and never changes your own save.",
    export: "Export build",
    import: "Import build",
    placeholder: "Paste a build code here, or export yours to copy it.",
    copied: "Build code copied. It's also in the box if your phone blocks the clipboard.",
    exported: "Build code is in the box. Select it to copy.",
    needHero: "Load a hero first, then export the build.",
    imported: "Opened as a test hero. Your own save is unchanged.",
    importedPrefix: "Imported: ",
    errEmpty: "Paste a build code first.",
    errPrefix: "That is not an Ashbound build code. It should start with AB1:",
    errDecode: "Could not read that build code.",
    errShape: "That build code is missing the hero's class or gear.",
    errClass: "That build code is for a class this build does not know.",
    errVersion: "That build code is from a newer version of Ashbound.",
    errGeneric: "That build code could not be loaded.",
    continueImported: "Continue {name}"
  };
  var KEYS = ["name", "classId", "level", "xp", "paragonLevel", "paragonXp",
    "statPoints", "skillPoints", "base", "skills", "bar", "tree", "equipment", "charms"];
  var ACTS = { "export-build": 1, "import-build": 1 };

  function cfg() {
    var d = ((root.ASHBOUND_DATA || {}).buildCode) || {};
    var out = {};
    for (var k in DEF) out[k] = d[k] != null ? d[k] : DEF[k];
    for (var k in d) if (out[k] == null && k && k.charAt(0) !== "_") out[k] = d[k];
    return out;
  }
  function str(k) { return cfg()[k] != null ? String(cfg()[k]) : (DEF[k] || k); }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function clone(v, fb) {
    if (v == null) return fb;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return fb; }
  }

  function pack(player) {
    if (!player) return null;
    var o = { v: cfg().version || 1 };
    for (var i = 0; i < KEYS.length; i++) {
      var k = KEYS[i];
      if (player[k] != null) o[k] = clone(player[k], player[k]);
    }
    /* r373: keep the skill points earned from side quests so an imported build can spend what it shows. */
    if (root.ABCampaign && root.ABCampaign.questSkillPoints) {
      var qp = root.ABCampaign.questSkillPoints(player);
      if (qp > 0) o.questSkillPoints = qp;
    }
    if (o.tree && o.tree.testBonus) {
      o.tree = clone(o.tree, o.tree);
      delete o.tree.testBonus;
    }
    return o;
  }

  function toBase64Url(bytes) {
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    var b64 = (root.btoa ? root.btoa(bin) : "") || "";
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function fromBase64Url(s) {
    var pad = s.length % 4 === 0 ? "" : "====".slice(s.length % 4);
    var b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
    var bin = root.atob ? root.atob(b64) : "";
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function utf8Bytes(str) {
    if (root.TextEncoder) return new root.TextEncoder().encode(str);
    var u = unescape(encodeURIComponent(str)), out = new Uint8Array(u.length);
    for (var i = 0; i < u.length; i++) out[i] = u.charCodeAt(i);
    return out;
  }
  function utf8String(bytes) {
    if (root.TextDecoder) return new root.TextDecoder("utf-8").decode(bytes);
    var u = "";
    for (var i = 0; i < bytes.length; i++) u += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(u));
  }

  function encode(player) {
    var p = pack(player);
    if (!p || !p.classId) return { ok: false, error: str("needHero") };
    var body = toBase64Url(utf8Bytes(JSON.stringify(p)));
    return { ok: true, code: (cfg().prefix || "AB1:") + body, build: p };
  }

  function decode(text) {
    var C = cfg();
    var raw = String(text || "").replace(/^\s+|\s+$/g, "");
    if (!raw) return { ok: false, error: str("errEmpty") };
    var pre = C.prefix || "AB1:";
    if (raw.indexOf(pre) !== 0) {
      if (/^AB\d+:/.test(raw)) return { ok: false, error: str("errVersion") };
      return { ok: false, error: str("errPrefix") };
    }
    var body = raw.slice(pre.length).replace(/\s+/g, "");
    var json;
    try { json = utf8String(fromBase64Url(body)); } catch (e) { return { ok: false, error: str("errDecode") }; }
    var data;
    try { data = JSON.parse(json); } catch (e) { return { ok: false, error: str("errDecode") }; }
    if (!data || typeof data !== "object") return { ok: false, error: str("errShape") };
    if (data.v != null && typeof data.v === "number" && data.v > (C.version || 1) + 8) {
      return { ok: false, error: str("errVersion") };
    }
    if (!data.classId) return { ok: false, error: str("errShape") };
    var known = knownClass(data.classId);
    if (!known) return { ok: false, error: str("errClass") };
    return { ok: true, build: data };
  }

  function knownClass(id) {
    var list = ((root.ASHBOUND_DATA || {}).classes) || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return true;
    return false;
  }

  function importedName(name) {
    var pre = str("importedPrefix");
    var n = String(name || "Warden").replace(/^\s+|\s+$/g, "") || "Warden";
    if (n.indexOf(pre) === 0) return n;
    return pre + n;
  }

  function emptyBag(w, h) { return { w: w || 10, h: h || 6, items: [] }; }

  function applyBuild(fresh, build) {
    var b = clone(build, {}) || {};
    var p = fresh;
    p.name = importedName(b.name);
    p.classId = b.classId;
    p.imported = true;
    if (b.level != null) p.level = b.level;
    if (b.xp != null) p.xp = b.xp;
    if (b.paragonLevel != null) p.paragonLevel = b.paragonLevel;
    if (b.paragonXp != null) p.paragonXp = b.paragonXp;
    if (b.statPoints != null) p.statPoints = b.statPoints;
    if (b.skillPoints != null) p.skillPoints = b.skillPoints;
    if (Number(b.questSkillPoints) > 0) {
      p.questRewards = { v: 1, granted: {}, importedSkillPoints: Math.min(root.ABCampaign && root.ABCampaign.maxQuestSkillPoints ? root.ABCampaign.maxQuestSkillPoints() : 5, Math.floor(Number(b.questSkillPoints))) };
    }
    if (b.base && typeof b.base === "object") p.base = clone(b.base, p.base);
    if (b.skills && typeof b.skills === "object") p.skills = clone(b.skills, {});
    if (Array.isArray(b.bar)) {
      var bar = b.bar.slice(0, 4);
      while (bar.length < 4) bar.push(null);
      p.bar = bar;
    }
    if (b.tree && typeof b.tree === "object") {
      p.tree = clone(b.tree, p.tree);
      if (p.tree && p.tree.testBonus) delete p.tree.testBonus;
    }
    p.equipment = clone(b.equipment, {}) || {};
    var slots = ["weapon", "offhand", "helm", "armor", "gloves", "boots", "belt", "ring1", "ring2", "amulet"];
    for (var i = 0; i < slots.length; i++) if (p.equipment[slots[i]] === undefined) p.equipment[slots[i]] = null;
    if (b.charms && typeof b.charms === "object") p.charms = clone(b.charms, p.charms);
    p.inventory = emptyBag(10, 6);
    p.stash = emptyBag(10, 8);
    p.cube = emptyBag(4, 3);
    p.gold = 0;
    return p;
  }

  function migrateItems(player) {
    var Craft = root.ABCraft;
    function one(it) { if (it && Craft && Craft.migrateItem) Craft.migrateItem(it); }
    var eq = player.equipment || {};
    for (var k in eq) one(eq[k]);
    var ch = player.charms && player.charms.items || [];
    for (var i = 0; i < ch.length; i++) one(ch[i]);
  }

  function canonical(player) {
    return pack(player);
  }

  function sameBuild(a, b) {
    var pa = typeof a === "object" && a && a.classId && !a.v ? pack(a) : clone(a, a);
    var pb = typeof b === "object" && b && b.classId && !(b.tree || b.equipment) === false && b.v ? clone(b, b) : (b && b.classId ? pack(b) : clone(b, b));
    if (!pa || !pb) return false;
    function stripName(x) {
      var y = clone(x, x) || {};
      var pre = str("importedPrefix");
      if (y.name && String(y.name).indexOf(pre) === 0) y.name = String(y.name).slice(pre.length);
      return y;
    }
    return JSON.stringify(stripName(pa)) === JSON.stringify(stripName(pb));
  }

  function copyText(text) {
    var s = String(text || "");
    function fallback() {
      try {
        var ta = document.createElement("textarea");
        ta.value = s;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.01;";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        if (ta.setSelectionRange) ta.setSelectionRange(0, s.length);
        var ok = false;
        try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        return ok;
      } catch (e) { return false; }
    }
    if (root.navigator && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(s).then(function () { return true; }).catch(function () { return fallback(); });
    }
    return Promise.resolve(fallback());
  }

  function uiState(o) {
    return (o && o.ui) || {};
  }
  function readBox(o) {
    var el = typeof document !== "undefined" && document.getElementById("build-code-text");
    if (el && typeof el.value === "string") return el.value;
    return (uiState(o).buildCode) || "";
  }

  function panelHtml(o) {
    var C = cfg();
    var ui = uiState(o);
    var code = ui.buildCode || "";
    var msg = ui.buildCodeMsg || "";
    var bad = !!ui.buildCodeErr;
    return '<div class="ab-buildcode" id="ab-buildcode">' +
      "<h3>" + esc(C.title) + "</h3>" +
      '<p class="small muted">' + esc(C.blurb) + "</p>" +
      '<div class="row ab-buildcode-actions">' +
        '<button class="btn" type="button" data-act="export-build" id="btn-export-build">' + esc(C.export) + "</button>" +
        '<button class="btn" type="button" data-act="import-build" id="btn-import-build">' + esc(C.import) + "</button>" +
      "</div>" +
      '<textarea id="build-code-text" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="' + esc(C.placeholder) + '">' + esc(code) + "</textarea>" +
      (msg ? '<p class="small ab-buildcode-msg' + (bad ? " is-bad" : "") + '" id="build-code-msg">' + esc(msg) + "</p>" : "") +
      "</div>";
  }

  function setMsg(o, msg, err, code) {
    o.ui = o.ui || {};
    o.ui.buildCodeMsg = msg || "";
    o.ui.buildCodeErr = !!err;
    if (code != null) o.ui.buildCode = code;
    o.ui.rev = (o.ui.rev || 0) + 1;
  }

  function doExport(host) {
    var o = host.o;
    if (!o || !o.player) {
      setMsg(o, str("needHero"), true);
      return { save: false, toast: str("needHero"), kind: "bad" };
    }
    var r = encode(o.player);
    if (!r.ok) {
      setMsg(o, r.error, true);
      return { save: false, toast: r.error, kind: "bad" };
    }
    setMsg(o, str("copied"), false, r.code);
    copyText(r.code);
    return { save: false, toast: str("copied"), kind: "good" };
  }

  function isImportSlot(n) {
    var C = cfg();
    var b = C.importSlotBase | 0, c = C.importSlotCount | 0;
    if (n >= b && n < b + c) return true;
    // v92l: an old import (slots 10-14) that could not be moved is still an import, never a hero
    var L = root.ABSaveStore && ABSaveStore.legacyImportSlots ? ABSaveStore.legacyImportSlots() : [];
    return L.indexOf(Number(n)) >= 0;
  }
  function heroSlotCount() { return root.ABSaveStore && ABSaveStore.heroSlots ? ABSaveStore.heroSlots() : 3; }

  function peekSlot(host, n) {
    try {
      if (host.peekSlot) return host.peekSlot(n);
      var raw = host.store && host.store().getItem(host.key(n));
      if (!raw) return { slot: n, empty: true };
      var a = JSON.parse(raw);
      return { slot: n, empty: !a || !a.player, name: a && a.player && a.player.name, savedAt: a && a.savedAt, imported: !!(a && (a.imported || (a.player && a.player.imported))) };
    } catch (e) {
      return { slot: n, empty: true, broken: true };
    }
  }

  function allocSlot(host) {
    var C = cfg();
    var b = C.importSlotBase | 0, c = C.importSlotCount | 0;
    var oldest = b, oldestAt = Infinity;
    for (var i = 0; i < c; i++) {
      var s = peekSlot(host, b + i);
      if (s.empty) return b + i;
      var at = s.savedAt || 0;
      if (at < oldestAt) { oldestAt = at; oldest = b + i; }
    }
    return oldest;
  }

  function listImportSlots(hostOrUl) {
    var C = cfg();
    var b = C.importSlotBase | 0, c = C.importSlotCount | 0;
    var out = [];
    var ul = typeof hostOrUl === "function" ? hostOrUl : (hostOrUl && hostOrUl.listOne);
    for (var i = 0; i < c; i++) {
      var n = b + i;
      var s = ul ? ul(n) : peekSlot({ peekSlot: null, store: function () { return null; }, key: function (x) { return x; } }, n);
      if (!s || s.empty) continue;
      s.imported = true;
      s.slot = n;
      out.push(s);
    }
    var L = root.ABSaveStore && ABSaveStore.legacyImportSlots ? ABSaveStore.legacyImportSlots() : [];
    for (i = 0; i < L.length; i++) {
      n = L[i];
      s = ul ? ul(n) : null;
      if (!s || s.empty) continue;
      s.imported = true;
      s.slot = n;
      out.push(s);
    }
    return out;
  }

  function slotLabel(s) {
    var pre = str("importedPrefix");
    var n = (s && s.name) || "Warden";
    if (s && (s.imported || isImportSlot(s.slot))) {
      if (String(n).indexOf(pre) !== 0) n = pre + String(n).replace(/^\s+/, "");
    }
    return n;
  }

  function doImport(host) {
    var o = host.o;
    var text = readBox(o);
    if (o && o.ui) o.ui.buildCode = text;
    var r = decode(text);
    if (!r.ok) {
      setMsg(o, r.error, true, text);
      return { save: false, toast: r.error, kind: "bad" };
    }
    if (typeof host.flush === "function" && o && o.player && o.slot != null && o.slot >= 0 && (o.slot < heroSlotCount() || isImportSlot(o.slot)) && (o.mode === "play" || o.mode === "dead")) {
      try { host.flush(); } catch (e) {}
    }
    var originSlot = o && o.slot;
    var fresh = host.fresh ? host.fresh(r.build.name || "Warden", r.build.classId) : { name: r.build.name, classId: r.build.classId, equipment: {}, inventory: emptyBag(10, 6), stash: emptyBag(10, 8), cube: emptyBag(4, 3), bar: [null, null, null, null], skills: {}, base: {} };
    var player = applyBuild(fresh, r.build);
    if (host.hydrate) host.hydrate(player);
    migrateItems(player);
    if (root.ABProgress && ABProgress.ensure) ABProgress.ensure(player);
    if (root.ABCharms && ABCharms.ensure) ABCharms.ensure(player);
    if (root.ABTree && ABTree.derive) try { ABTree.derive(player); } catch (e) {}
    var slot = allocSlot(host);
    if (!isImportSlot(slot)) {
      setMsg(o, str("errGeneric"), true, text);
      return { save: false, toast: str("errGeneric"), kind: "bad" };
    }
    var dto = { player: player, imported: true };
    if (host.writeSlot) host.writeSlot(slot, dto);
    if (host.migrate) {
      try {
        var written = host.readSlot ? host.readSlot(slot) : dto;
        if (written && !written.error) host.migrate(written);
      } catch (e) {}
    }
    if (host.loadSlot) host.loadSlot(slot);
    if (o) {
      o.ui = o.ui || {};
      o.ui.buildCode = text;
      o.ui.buildCodeMsg = str("imported");
      o.ui.buildCodeErr = false;
      o.ui.panel = null;
      o.ui.rev = (o.ui.rev || 0) + 1;
    }
    if (host.refreshSlots) host.refreshSlots();
    return { save: false, toast: str("imported"), kind: "good", slot: slot, originSlot: originSlot };
  }

  function act(e, t, host) {
    if (!ACTS[e] || !host) return null;
    if (e === "export-build") return doExport(host);
    if (e === "import-build") return doImport(host);
    return null;
  }

  function injectCss() {
    if (typeof document === "undefined" || document.getElementById("ab-buildcode-style")) return;
    var s = document.createElement("style");
    s.id = "ab-buildcode-style";
    s.textContent = [
      "#panel .ab-buildcode{margin:8px 0 4px;}",
      "#panel .ab-buildcode h3{margin:8px 0 4px;}",
      "#panel .ab-buildcode .ab-buildcode-actions{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 8px;}",
      "#panel .ab-buildcode .ab-buildcode-actions .btn{flex:1 1 40%;min-height:44px;}",
      "#panel #build-code-text{font-size:16px;line-height:1.35;min-height:96px;word-break:break-all;}",
      "#panel .ab-buildcode-msg{margin:6px 0 0;}",
      "#panel .ab-buildcode-msg.is-bad{color:#e8a090;}"
    ].join("");
    document.head.appendChild(s);
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", injectCss);
    else injectCss();
  }

  root.ABBuildCode = {
    cfg: cfg, str: str, pack: pack, encode: encode, decode: decode,
    applyBuild: applyBuild, sameBuild: sameBuild, canonical: canonical,
    importedName: importedName, isImportSlot: isImportSlot,
    listImportSlots: listImportSlots, slotLabel: slotLabel, allocSlot: allocSlot,
    panelHtml: panelHtml, act: act, copyText: copyText, keys: KEYS,
    prefix: function () { return cfg().prefix; }
  };
})(typeof window !== "undefined" ? window : self);
