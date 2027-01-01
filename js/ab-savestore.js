/* v92l hero save slots 3 -> 15 (Scott pt1653u) + hero saves move to IndexedDB.
   Why IndexedDB: a heavy late-game save (full bag + 12 full stash tabs) serializes to ~0.86M characters; 15 of those
   cannot fit in iOS Safari localStorage (~5 MB per origin, UTF-16 = ~2.5M characters). See docs/SLOTS-v92l.md.

   How it works (the game's save code is synchronous, IndexedDB is not):
   - Every hero save ("ashbound.save.<n>", hero slots and imported test heroes) is kept in a memory mirror. Reads and
     writes hit the mirror synchronously, so the rest of the game is unchanged.
   - Writes also go to IndexedDB (async, one transaction per write). Boot waits for IndexedDB to load into the mirror
     before the title screen lists heroes (index.html calls ABSaveStore.boot(Rr)).
   - One-time migration: every ashbound.save.<n> found in localStorage is copied into the mirror/IndexedDB (the newer
     savedAt wins if both exist). The localStorage copies are KEPT as a rollback backup for older builds, which only read
     localStorage. Copies are only removed to make room when localStorage is full.
   - Unload safety: iOS can kill a hidden Home Screen app before an IndexedDB write commits, so every save is also
     mirrored synchronously to localStorage (its own key). If localStorage is full, older rollback copies are dropped
     first (never the key being written). If it still fails, the newest save goes to one journal key
     (ashbound.savejournal) after dropping rollback copies; boot replays the journal when it is newer.
   - Imported test heroes move from slots 10-14 to 100-104 (data/buildcode.json) so they no longer collide with hero
     slots 10-14. Old copies in 10-14 stay in localStorage for rollback; a marker key records the move so a hero later
     saved in slot 10-14 is never mistaken for an import.
   - If IndexedDB is unavailable, blocked or too slow, hero saves stay in localStorage exactly as before.
   - navigator.storage.persist() is requested where supported.
   - A save that cannot be stored anywhere shows a clear message (banner) instead of failing silently; the previous
     stored copy is never removed by a failed write.
   Settings, shared stash, ladder and test-kit keys stay in localStorage. SAVE_VERSION stays 9.
   Values: data/charsel.json "storage" and "slots"; import slot range: data/buildcode.json. ?savestore=local forces the old localStorage path. */
(function (root) {
  "use strict";
  var SAVE_PREFIX = "ashbound.save.";
  var DEF = {
    indexedDB: true, dbName: "ashbound-saves", storeName: "saves", journalKey: "ashbound.savejournal",
    movedKey: "ashbound.imports.moved", bootTimeoutMs: 4000, requestPersist: true,
    legacyImportBase: 10, legacyImportCount: 5, warnEveryMs: 15000,
    // v93z: IDB writes not confirmed within this long after the synchronous mirror also failed count as failed (banner)
    idbConfirmMs: 8000, reopenDelayMs: 400, reopenMaxMs: 8000, statusEveryMs: 1000,
    text: {
      saveFailed: "Could not save: this phone's storage is full or blocked. Your last saved progress is safe. Free space or export your save from Settings.",
      idbFailed: "Could not save to this phone's storage. Your last saved progress is safe. Export your save from Settings.",
      notSaving: "Could not save. NOT SAVING: this phone's storage is not keeping your progress. Your last saved progress is safe. Export your save from Settings before closing the game.",
      recovered: "Saves are working again.",
      statusOk: "Saves: {store} · last saved {t}",
      statusNone: "Saves: {store} · not saved yet",
      statusBad: "NOT SAVING · last saved {t}",
      storeIdb: "phone storage", storeLocal: "browser storage",
      justNow: "just now", secsAgo: "{n} s ago", minsAgo: "{n} min ago"
    }
  };
  var cfgCache = null;
  function cfg() {
    var d = (((root.ASHBOUND_DATA || {}).charsel) || {}).storage || {}, out = {}, k;
    for (k in DEF) out[k] = d[k] != null ? d[k] : DEF[k];
    out.text = {}; for (k in DEF.text) out.text[k] = (d.text && d.text[k]) || DEF.text[k];
    return out;
  }
  function heroSlots() { var n = (((root.ASHBOUND_DATA || {}).charsel) || {}).slots; return (n | 0) > 0 ? (n | 0) : 3; }
  function prefix() { var C = root.ASHBOUND_CONFIG || {}; return C.STAGING ? (C.STORAGE_PREFIX || "ashbound-staging:") : ""; }
  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function lsGet(k) { var s = ls(); try { return s ? s.getItem(prefix() + k) : null; } catch (e) { return null; } }
  function lsDel(k) { var s = ls(); try { if (s) s.removeItem(prefix() + k); return true; } catch (e) { return false; } }
  function isQuota(e) { return !!e && (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" || e.code === 22 || e.code === 1014); }
  // localStorage write; on quota, drop rollback copies (never the key being written), oldest first
  function lsPut(k, v) {
    var s = ls(); if (!s) return false;
    try { s.setItem(prefix() + k, v); return true; } catch (e) {
      if (!isQuota(e)) return false;
      var victims = rollbackCopies(k);
      for (var i = 0; i < victims.length; i++) {
        lsDel(victims[i]);
        try { s.setItem(prefix() + k, v); stats.evicted++; return true; } catch (e2) { if (!isQuota(e2)) return false; }
      }
      return false;
    }
  }
  function lsKeys() {
    var s = ls(), out = []; if (!s) return out;
    try { for (var i = 0; i < s.length; i++) { var k = s.key(i); if (k && k.indexOf(prefix()) === 0) out.push(k.slice(prefix().length)); } } catch (e) {}
    return out;
  }
  function slotOf(k) { if (typeof k !== "string" || k.indexOf(SAVE_PREFIX) !== 0) return null; var n = k.slice(SAVE_PREFIX.length); return /^\d+$/.test(n) ? Number(n) : null; }
  function isSaveKey(k) { return slotOf(k) != null; }
  function savedAt(v) { try { var a = JSON.parse(v); return (a && a.savedAt) || 0; } catch (e) { return 0; } }
  function isImportedRaw(v) { try { var a = JSON.parse(v); return !!(a && (a.imported || (a.player && a.player.imported))); } catch (e) { return false; } }
  function bc() { return ((root.ASHBOUND_DATA || {}).buildCode) || {}; }
  function importBase() { return bc().importSlotBase != null ? (bc().importSlotBase | 0) : 10; }
  function importCount() { return bc().importSlotCount != null ? (bc().importSlotCount | 0) : 5; }
  function isLegacyImportSlot(n) { var c = cfg(); return n >= c.legacyImportBase && n < c.legacyImportBase + c.legacyImportCount && !(n >= importBase() && n < importBase() + importCount()); }

  var mem = new Map();          // key -> string (null = deleted)
  var mode = "pending";         // pending | idb | local
  var db = null;
  var moved = false;            // legacy imports already moved
  var stats = { writes: 0, idbWrites: 0, idbErrors: 0, lsMirrorFails: 0, journalWrites: 0, evicted: 0, migrated: 0, importsMoved: 0, failures: 0, lastError: null, bootMs: 0,
    reopens: 0, reopenFails: 0, queuedWrites: 0, recovered: 0, unconfirmed: 0, journalReplayed: 0, lateMerges: 0, conflictsKept: 0, idbUnconfirmedFails: 0 };
  // v93z save reliability state
  var queue = {};               // key -> latest value (null = delete) not yet confirmed written to IndexedDB
  var sent = {};                // key -> value handed to an IndexedDB transaction that has not completed yet
  var reopening = false, reopenDelay = 0, reopenTimer = null, connClosed = false;
  var confirmed = {};           // key -> value known to be stored durably (IndexedDB commit, or localStorage mirror)
  var unconfirmed = {};         // key -> { v, at } writes that reached neither localStorage nor the journal; waiting on IndexedDB
  var failing = false, failSince = 0, lastDurableAt = 0, lateIdb = false, bootedLocalWhy = null;
  function now() { return Date.now(); }

  var booted = false, lastWarn = 0;

  // rollback copies = localStorage save keys whose content is also safely in the mirror (so dropping them loses nothing in this build)
  function rollbackCopies(except) {
    var out = [];
    lsKeys().forEach(function (k) {
      if (!isSaveKey(k) || k === except) return;
      var v = lsGet(k); if (v == null) return;
      if (mem.has(k) && (mem.get(k) === v || savedAt(mem.get(k)) >= savedAt(v))) out.push(k);
      else if (isLegacyImportSlot(slotOf(k)) && moved && isImportedRaw(v)) out.push(k);
    });
    out.sort(function (a, b) { return savedAt(lsGet(a)) - savedAt(lsGet(b)); });
    return out;
  }

  function dbName() { return cfg().dbName + ":" + (prefix() || "live"); }
  function openDb() {
    return new Promise(function (resolve, reject) {
      var idb = root.indexedDB; if (!idb) return reject(new Error("no IndexedDB"));
      var c = cfg(), req;
      try { req = idb.open(dbName(), 1); } catch (e) { return reject(e); }
      req.onupgradeneeded = function () { var d = req.result; if (!d.objectStoreNames.contains(c.storeName)) d.createObjectStore(c.storeName); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error("IndexedDB open failed")); };
      req.onblocked = function () { reject(new Error("IndexedDB blocked")); };
    });
  }
  // v93z: watch the connection. iOS WebKit can close an IndexedDB connection while the Home Screen app is backgrounded
  // (storage pressure, process suspension). Before, the closed handle stayed in `db`, every later write threw
  // InvalidStateError and was dropped. Now the handle is dropped, reopened, and queued writes are replayed.
  function attachDb(d) {
    db = d; connClosed = false;
    try {
      d.onversionchange = function () { try { d.close(); } catch (e) {} if (db === d) { db = null; connClosed = true; scheduleReopen(); } };
      d.onclose = function () { if (db === d) { db = null; inflight = {}; connClosed = true; stats.connClosed = (stats.connClosed || 0) + 1; scheduleReopen(); } };
    } catch (e) {}
  }
  function scheduleReopen() {
    if (reopening || reopenTimer || mode !== "idb") return;
    var c = cfg();
    reopenDelay = reopenDelay ? Math.min(c.reopenMaxMs, reopenDelay * 2) : c.reopenDelayMs;
    reopenTimer = setTimeout(function () { reopenTimer = null; reopen(); }, reopenDelay);
  }
  function reopen() {
    if (mode !== "idb" || db) return;
    reopening = true;
    openDb().then(function (d) {
      reopening = false;
      if (mode !== "idb") { try { d.close(); } catch (e) {} return; }
      attachDb(d); stats.reopens++; reopenDelay = 0;
      // other tabs may have written meanwhile: fold in anything newer, then replay our unconfirmed writes
      return dbAll().then(function (all) {
        for (var k in all) {
          if (queue.hasOwnProperty(k)) continue;
          var cur = mem.has(k) ? mem.get(k) : null;
          if (all[k] != null && (cur == null || savedAt(all[k]) > savedAt(cur))) mem.set(k, all[k]);
        }
        flushQueue();
      }, function () { flushQueue(); });
    }).catch(function (e) {
      reopening = false; stats.reopenFails++; stats.lastError = String(e && e.message || e);
      scheduleReopen();
    });
  }
  function flushQueue() {
    if (!db) return;
    var ks = Object.keys(queue);
    for (var i = 0; i < ks.length; i++) dbPut(ks[i], queue[ks[i]], true);
  }
  function dbAll() {
    return new Promise(function (resolve, reject) {
      var c = cfg(), tx = db.transaction(c.storeName, "readonly"), st = tx.objectStore(c.storeName);
      var kk = st.getAllKeys(), vv = st.getAll();
      tx.oncomplete = function () { var out = {}; (kk.result || []).forEach(function (k, i) { out[k] = vv.result[i]; }); resolve(out); };
      tx.onerror = function () { reject(tx.error); }; tx.onabort = function () { reject(tx.error); };
    });
  }
  /* r450 N-PoisonFreeze: every kill asks for a save, and each save opened its own IndexedDB write transaction.
     When kills come faster than IndexedDB commits (poison builds killing whole packs), hundreds of write
     transactions pile up, each holding a full serialized save (which includes ground loot), until the tab runs
     out of memory and the game freezes. Now only one write per key is in flight; newer saves replace the queued
     value and the newest one is written as soon as the in-flight write finishes. Nothing is dropped: the last
     save always lands. */
  var inflight = {};            // key -> value of the write transaction currently running
  function dbPut(k, v, fromQueue) {
    queue[k] = v; if (!fromQueue) stats.queuedWrites++;
    if (!db) { if (mode === "idb") { if (connClosed || !reopening) scheduleReopen(); } return; }
    if (inflight.hasOwnProperty(k) && !fromQueue) { stats.coalesced = (stats.coalesced || 0) + 1; return; }
    if (inflight.hasOwnProperty(k) && fromQueue && inflight[k] === v) return;
    try {
      var tx = db.transaction(cfg().storeName, "readwrite"), st = tx.objectStore(cfg().storeName);
      if (v == null) st.delete(k); else st.put(v, k);
      sent[k] = v;
      inflight[k] = v;
      var settled = false;
      tx.oncomplete = function () {
        stats.idbWrites++;
        if (!settled) { settled = true; if (inflight[k] === v) delete inflight[k]; }
        if (sent[k] === v) delete sent[k];
        if (queue[k] === v) delete queue[k];
        if (v != null) durable(k, v);
        if (db && queue.hasOwnProperty(k) && !inflight.hasOwnProperty(k)) dbPut(k, queue[k], true);
      };
      tx.onerror = tx.onabort = function () {
        stats.idbErrors++; stats.lastError = String((tx.error && tx.error.name) || "idb write");
        if (!settled) { settled = true; if (inflight[k] === v) delete inflight[k]; }
        if (sent[k] === v) delete sent[k];
        idbWriteFailed(k);
      };
    } catch (e) {
      stats.idbErrors++; stats.lastError = String(e && e.name || e);
      // InvalidStateError: the connection was closed under us (iOS). Drop it, reopen, replay the queue.
      var nm = String(e && e.name || "");
      if (nm === "InvalidStateError" || nm === "InvalidAccessError" || nm === "TransactionInactiveError" || nm === "UnknownError" || nm === "AbortError") {
        try { db.close(); } catch (e2) {}
        db = null; connClosed = true; scheduleReopen();
      }
      idbWriteFailed(k);
    }
  }
  // an IndexedDB write failed: make sure the localStorage mirror / journal holds it, else warn
  function idbWriteFailed(k) {
    var v = mem.get(k); if (v == null) { if (queue[k] == null) delete queue[k]; return; }
    if (lsGet(k) === v) { durable(k, v); return; }
    if (lsPut(k, v)) { durable(k, v); return; }
    var c = cfg();
    try { var j = lsGet(c.journalKey); if (j) { var o = JSON.parse(j); if (o && o.k === k && o.v === v) { durable(k, v); return; } } } catch (e) {}
    if (lsPut(c.journalKey, JSON.stringify({ k: k, v: v, at: Date.now() }))) { durable(k, v); return; }
    fail(c.text.notSaving);
  }

  // ---- v93z: durable tracking + persistent warning ----
  function durable(k, v) {
    confirmed[k] = v; lastDurableAt = now();
    if (unconfirmed[k]) delete unconfirmed[k]; // a newer save of this slot is now stored durably
    if (failing && !Object.keys(unconfirmed).length) recover();
    paintStatus();
  }
  function fail(msg) {
    stats.failures++;
    if (!failing) { failing = true; failSince = now(); }
    showBanner(msg || cfg().text.notSaving, true);
    paintStatus();
  }
  function recover() {
    failing = false; stats.recovered++;
    hideBanner();
  }
  function banner() {
    var el = root.document.getElementById("ab-save-warn");
    if (!el) {
      el = root.document.createElement("div"); el.id = "ab-save-warn"; el.setAttribute("role", "alert");
      el.style.cssText = "position:fixed;left:50%;top:calc(6px + var(--safe-t,0px));transform:translateX(-50%);z-index:9999;max-width:86vw;padding:7px 12px;background:rgba(120,14,8,.97);color:#fff1e8;border:2px solid #ff8a5a;border-radius:8px;font:13px var(--serif,serif);text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.6)";
      el.hidden = true;
      root.document.body.appendChild(el);
    }
    return el;
  }
  // persistent: stays until a later save is stored durably (old banner hid itself after 6 s)
  function showBanner(msg, sticky) {
    try {
      var el = banner();
      el.textContent = msg; el.hidden = false; el.dataset.sticky = sticky ? "1" : "";
      clearTimeout(el._t);
      if (!sticky) el._t = setTimeout(function () { if (!failing) el.hidden = true; }, 6000);
    } catch (e) {}
  }
  function hideBanner() { try { var el = root.document.getElementById("ab-save-warn"); if (el) { clearTimeout(el._t); el.hidden = true; } } catch (e) {} }
  function warn(msg) { // legacy entry point: now persistent while saves are failing
    var t = Date.now(); if (!failing && t - lastWarn < cfg().warnEveryMs) { lastWarn = t; }
    lastWarn = t; fail(msg);
  }
  // writes that reached neither localStorage nor the journal wait for the IndexedDB commit; if it does not come, warn
  function checkUnconfirmed() {
    var c = cfg(), t = now(), bad = false;
    for (var k in unconfirmed) {
      var u = unconfirmed[k];
      if (confirmed[k] === u.v) { delete unconfirmed[k]; continue; }
      if (t - u.at >= c.idbConfirmMs) { bad = true; }
    }
    if (bad && !failing) { stats.idbUnconfirmedFails++; fail(c.text.notSaving); }
    // queued IndexedDB writes stuck for a long time while the mirror holds them: keep retrying quietly
    if (mode === "idb" && !db && Object.keys(queue).length) scheduleReopen();
    paintStatus();
  }
  function ago(t) {
    var c = cfg(), d = Math.max(0, now() - t) / 1000;
    if (d < 10) return c.text.justNow;
    if (d < 90) return c.text.secsAgo.replace("{n}", Math.round(d));
    return c.text.minsAgo.replace("{n}", Math.round(d / 60));
  }
  function statusText() {
    var c = cfg(), store = mode === "idb" ? c.text.storeIdb : c.text.storeLocal;
    if (failing) return c.text.statusBad.replace("{t}", lastDurableAt ? ago(lastDurableAt) : "never");
    if (!lastDurableAt) return c.text.statusNone.replace("{store}", store);
    return c.text.statusOk.replace("{store}", store).replace("{t}", ago(lastDurableAt));
  }
  function paintStatus() {
    try {
      var els = root.document.querySelectorAll("[data-ab-save-status]");
      if (!els.length) return;
      var txt = statusText();
      for (var i = 0; i < els.length; i++) { if (els[i].textContent !== txt) els[i].textContent = txt; els[i].style.color = failing ? "#ff8a7a" : ""; }
    } catch (e) {}
  }
  // page going away: (re)issue every unconfirmed IndexedDB write now, while the page can still run
  function flush() {
    try {
      if (mode === "idb") {
        if (!db) { if (reopenTimer) { clearTimeout(reopenTimer); reopenTimer = null; } reopen(); }
        for (var k in sent) { if (!queue.hasOwnProperty(k)) queue[k] = sent[k]; }
        flushQueue();
      }
    } catch (e) {}
    checkUnconfirmed();
  }
  function warn(msg) {
    stats.failures++;
    var now = Date.now(); if (now - lastWarn < cfg().warnEveryMs) return; lastWarn = now;
    try {
      var el = root.document.getElementById("ab-save-warn");
      if (!el) { el = root.document.createElement("div"); el.id = "ab-save-warn"; el.setAttribute("role", "alert");
        el.style.cssText = "position:fixed;left:50%;top:calc(8px + var(--safe-t,0px));transform:translateX(-50%);z-index:9999;max-width:80vw;padding:8px 14px;background:rgba(60,10,6,.95);color:#ffd9c8;border:1px solid #ff8a5a;border-radius:8px;font:14px var(--serif,serif);text-align:center";
        root.document.body.appendChild(el); }
      el.textContent = msg; el.hidden = false;
      clearTimeout(el._t); el._t = setTimeout(function () { el.hidden = true; }, 6000);
    } catch (e) {}
  }

  // ---- migration ----
  function mergeLocal() {
    var c = cfg();
    moved = lsGet(c.movedKey) === "1" || importBase() === c.legacyImportBase;
    lsKeys().forEach(function (k) {
      if (!isSaveKey(k)) return;
      var n = slotOf(k), v = lsGet(k); if (v == null) return;
      if (isLegacyImportSlot(n) && isImportedRaw(v)) return; // handled by moveImports
      var cur = mem.get(k);
      if (cur == null || savedAt(v) > savedAt(cur)) { mem.set(k, v); if (mode === "idb") dbPut(k, v); stats.migrated++; }
    });
    moveImports();
    // journal: newest save written when localStorage was full
    var j = lsGet(c.journalKey);
    if (j) {
      try { var o = JSON.parse(j); if (o && isSaveKey(o.k) && typeof o.v === "string") { var cur2 = mem.get(o.k); if (cur2 == null || savedAt(o.v) > savedAt(cur2)) { mem.set(o.k, o.v); if (mode === "idb") dbPut(o.k, o.v); } } } catch (e) {}
    }
  }
  function moveImports() {
    var c = cfg();
    if (importBase() === c.legacyImportBase) return;
    var nb = importBase(), nc = importCount(), i, n, v, target;
    for (i = 0; i < c.legacyImportCount; i++) {
      n = c.legacyImportBase + i;
      var k = SAVE_PREFIX + n;
      v = lsGet(k);
      var mv = mem.get(k);
      // source: memory (already in IndexedDB from an earlier run) or the localStorage backup
      var src = null;
      if (mv != null && isImportedRaw(mv)) src = mv;
      else if (mv == null && v != null && isImportedRaw(v) && !moved) src = v;
      if (src == null) continue;
      target = null;
      var same = SAVE_PREFIX + (nb + Math.min(i, nc - 1));
      if (mem.get(same) == null) target = same;
      else if (mem.get(same) === src) target = null; // already moved
      else { for (var t = 0; t < nc; t++) { if (mem.get(SAVE_PREFIX + (nb + t)) == null) { target = SAVE_PREFIX + (nb + t); break; } } }
      if (mem.get(same) === src) { if (mv != null) { mem.set(k, null); if (mode === "idb") dbPut(k, null); } continue; }
      if (!target) continue; // no free import slot: leave it where it is (still listed as an import)
      mem.set(target, src); if (mode === "idb") dbPut(target, src);
      if (mv != null) { mem.set(k, null); if (mode === "idb") dbPut(k, null); }
      stats.importsMoved++;
    }
    if (!moved) { moved = true; lsPut(c.movedKey, "1"); }
  }

  // localStorage mode: move imported test heroes 10-14 -> 100-104 inside localStorage (copy first, then drop the old key)
  // v93z: the journal holds the newest save written when localStorage was full. The IndexedDB boot replays it (mergeLocal),
  // but the localStorage fallback never did, so that save was invisible (and could be overwritten) after an IDB timeout.
  function replayJournalLocal() {
    var c = cfg(), j = lsGet(c.journalKey);
    if (!j) return;
    try {
      var o = JSON.parse(j);
      if (!o || !isSaveKey(o.k) || typeof o.v !== "string") return;
      var cur = lsGet(o.k);
      if (cur != null && savedAt(o.v) <= savedAt(cur)) return;
      mem.set(o.k, o.v); // readable even if localStorage cannot take it (getItem falls back to mem)
      lsPut(o.k, o.v);
      stats.journalReplayed++;
    } catch (e) {}
  }
  function startLocal(why) {
    mode = "local"; stats.localWhy = why;
    try { moveImportsLocal(); } catch (e) { stats.lastError = String(e && e.message || e); }
    try { replayJournalLocal(); } catch (e) { stats.lastError = String(e && e.message || e); }
  }
  function moveImportsLocal() {
    var c = cfg();
    if (importBase() === c.legacyImportBase) return;
    var nb = importBase(), nc = importCount();
    for (var i = 0; i < c.legacyImportCount; i++) {
      var n = c.legacyImportBase + i, k = SAVE_PREFIX + n, v = lsGet(k);
      if (v == null || !isImportedRaw(v)) continue;
      if (n >= heroSlots()) continue; // hero slots do not reach here: no collision, leave it
      var target = null;
      for (var t = 0; t < nc; t++) { var tk = SAVE_PREFIX + (nb + ((i + t) % nc)); if (lsGet(tk) == null) { target = tk; break; } }
      if (!target) continue;
      if (!lsPut(target, v)) continue;       // no room: keep the old copy untouched
      if (lsGet(target) !== v) continue;
      stats.importsMoved++; // old key kept: hidden from hero slots, still a rollback backup
    }
    lsPut(c.movedKey, "1"); moved = true;
  }
  function boot(cb) {
    if (booted) { cb(); return; }
    var t0 = Date.now(), done = false, c = cfg();
    function finish(why) {
      if (done) return; done = true; booted = true; stats.bootMs = Date.now() - t0; stats.bootWhy = why;
      try { cb(); } catch (e) { setTimeout(function () { throw e; }, 0); }
      flushReady();
      startWatch();
    }
    var forceLocal = false; try { forceLocal = /(?:^|[?&])savestore=local(?:&|$)/.test(root.location.search || ""); } catch (e) {}
    if (!c.indexedDB || forceLocal || !root.indexedDB) { startLocal("local"); finish("local"); return; }
    var timer = setTimeout(function () { if (!done) { lateIdb = true; startLocal("timeout"); finish("timeout"); } }, c.bootTimeoutMs);
    openDb().then(function (d) {
      attachDb(d);
      return dbAll();
    }).then(function (all) {
      clearTimeout(timer);
      if (done) { lateArrive(all); return; }
      mode = "idb";
      for (var k2 in all) mem.set(k2, all[k2]);
      mergeLocal();
      if (c.requestPersist && root.navigator && navigator.storage && navigator.storage.persist) {
        try { navigator.storage.persist().then(function (p) { stats.persisted = !!p; }, function () {}); } catch (e) {}
      }
      finish("idb");
    }).catch(function (e) {
      clearTimeout(timer); stats.lastError = String(e && e.message || e);
      if (db) { try { db.close(); } catch (e3) {} db = null; }
      lateIdb = false;
      if (!done) { startLocal("idb-unavailable"); finish("idb-unavailable"); }
    });
  }

  // v93z: IndexedDB finished opening after the boot timeout (slow iOS cold wake). Saves that live only in IndexedDB were
  // missing from the hero list, and a new hero could be started in their slot. Fold them in, protect any slot written
  // meanwhile (keep the displaced copy in a free slot or a backup key, never drop it), then refresh the hero list.
  function lateArrive(all) {
    lateIdb = false; stats.lateMerges++;
    mode = "idb";
    for (var k in all) {
      var idbv = all[k]; if (idbv == null) continue;
      var wrote = memWrites.hasOwnProperty(k);
      var cur = wrote ? memWrites[k] : (mem.has(k) && mem.get(k) != null ? mem.get(k) : lsGet(k));
      if (wrote && cur == null) { // deleted during the fallback
        if (!isImportedRaw(idbv)) keepAside(k, idbv);
        mem.set(k, null); dbPut(k, null); continue;
      }
      if (cur == null) { mem.set(k, idbv); continue; }
      if (cur === idbv) { mem.set(k, cur); continue; }
      if (savedAt(idbv) > savedAt(cur)) {
        if (wrote && !sameHero(cur, idbv)) keepAside(k, cur);
        mem.set(k, idbv);
      } else {
        if (!sameHero(cur, idbv)) keepAside(k, idbv);
        mem.set(k, cur); dbPut(k, cur);
      }
    }
    // local-mode writes to slots IndexedDB never had
    for (var wk in memWrites) {
      if (all.hasOwnProperty(wk) && all[wk] != null) continue;
      if (memWrites[wk] == null) continue;
      mem.set(wk, memWrites[wk]); dbPut(wk, memWrites[wk]);
    }
    mergeLocal();
    flushQueue();
    notifyChange();
  }
  var memWrites = {};
  function sameHero(a, b) {
    try { var x = JSON.parse(a), y = JSON.parse(b); return !!x && !!y && !!x.player && !!y.player && x.player.name === y.player.name && (x.player.classId || "") === (y.player.classId || ""); } catch (e) { return false; }
  }
  function keepAside(k, v) {
    var n = heroSlots();
    for (var i = 0; i < n; i++) {
      var fk = SAVE_PREFIX + i;
      if (fk === k) continue;
      var mv = mem.has(fk) ? mem.get(fk) : null, lv = lsGet(fk);
      if (mv == null && lv == null && queue[fk] == null && !memWrites.hasOwnProperty(fk)) {
        mem.set(fk, v); dbPut(fk, v); lsPut(fk, v); stats.conflictsKept++;
        return fk;
      }
    }
    var bk = "ashbound.recovered." + slotOf(k) + "." + Date.now();
    dbPut(bk, v); stats.conflictsKept++;
    return bk;
  }
  function notifyChange() {
    try { root.dispatchEvent(new CustomEvent("ab-saves-changed")); } catch (e) { try { var ev = root.document.createEvent("Event"); ev.initEvent("ab-saves-changed", false, false); root.dispatchEvent(ev); } catch (e2) {} }
  }
  var watching = false;
  function startWatch() {
    if (watching) return; watching = true;
    try {
      setInterval(checkUnconfirmed, cfg().statusEveryMs);
      root.addEventListener("pagehide", flush);
      root.document.addEventListener("visibilitychange", function () {
        if (root.document.visibilityState === "hidden") flush();
        else if (mode === "idb" && !db) { if (reopenTimer) { clearTimeout(reopenTimer); reopenTimer = null; } reopen(); }
      });
      root.addEventListener("pageshow", function () { if (mode === "idb" && !db) reopen(); });
    } catch (e) {}
  }

  // ---- sync API used by the game's storage wrapper ----
  function active() { return mode === "idb" || mode === "local"; }
  function getItem(k) {
    if (!active()) return undefined; // caller falls back to localStorage
    if (!isSaveKey(k)) return undefined;
    var n = slotOf(k);
    if (mem.has(k)) { var v = mem.get(k); return v == null ? null : v; }
    if (mode === "idb") {
      if (isLegacyImportSlot(n) && moved) { var lv = lsGet(k); return lv != null && isImportedRaw(lv) ? null : lv; }
      return lsGet(k);
    }
    // localStorage mode: a moved import's backup copy left in 10-14 is not a hero
    if (mem.has(k) && mem.get(k) != null) {
      var mv = mem.get(k), lv0 = lsGet(k);
      if (lv0 == null || savedAt(mv) > savedAt(lv0)) return mv;
    }
    var l2 = lsGet(k);
    if (l2 != null && isLegacyImportSlot(n) && moved && isImportedRaw(l2) && n < heroSlots()) return null;
    return l2;
  }
  function setItem(k, v) {
    v = String(v);
    if (!active() || !isSaveKey(k)) return false; // not handled
    stats.writes++;
    if (mode === "local") {
      memWrites[k] = v;
      if (lsPut(k, v)) { mem.set(k, v); durable(k, v); return true; }
      // v93z: localStorage full. Keep the newest save in the journal (replayed on the next boot) before giving up.
      var cj = cfg(), jok0 = false;
      try { jok0 = lsPut(cj.journalKey, JSON.stringify({ k: k, v: v, at: Date.now() })); } catch (e) { jok0 = false; }
      mem.set(k, v);
      if (jok0) { stats.journalWrites++; durable(k, v); return true; }
      stats.lsMirrorFails++; fail(cj.text.notSaving);
      var qe = new Error(cj.text.saveFailed); qe.name = "QuotaExceededError"; qe.abHandled = true; throw qe;
    }
    mem.set(k, v);
    dbPut(k, v);
    // synchronous mirror for unload safety + rollback backup
    if (lsPut(k, v)) { durable(k, v); return true; }
    stats.lsMirrorFails++;
    var c = cfg(), jok = false;
    try { jok = lsPut(c.journalKey, JSON.stringify({ k: k, v: v, at: Date.now() })); } catch (e) { jok = false; }
    if (jok) { stats.journalWrites++; durable(k, v); return true; }
    // v93z: neither localStorage nor the journal holds it. Only the IndexedDB commit can keep it; wait for that commit
    // and warn if it does not arrive (before, this branch read an undefined `prev` and only warned when `db` was null).
    unconfirmed[k] = { v: v, at: now() }; stats.unconfirmed++;
    if (!db) scheduleReopen();
    return true;
  }
  function removeItem(k) {
    if (!active() || !isSaveKey(k)) return false;
    mem.set(k, null); if (mode === "idb") dbPut(k, null); else mem.delete(k);
    delete confirmed[k]; delete unconfirmed[k]; delete memWrites[k]; lsDel(k);
    return true;
  }

  // legacy import slots that could not be moved (no free 100-104 slot) are still listed as imports
  function legacyImportSlots() {
    var c = cfg(), out = [];
    if (importBase() === c.legacyImportBase) return out;
    for (var i = 0; i < c.legacyImportCount; i++) {
      var n = c.legacyImportBase + i, k = SAVE_PREFIX + n, v = mem.has(k) ? mem.get(k) : null;
      if (v != null && isImportedRaw(v)) out.push(n);
    }
    return out;
  }

  // v92l: the frame loop draws the title before boot's callback runs, so index.html starts the loop only once the saves are loaded
  var readyQ = [];
  function whenReady(fn) { if (booted) { fn(); return; } readyQ.push(fn); }
  var finishBoot = null;
  function flushReady() { var q = readyQ; readyQ = []; q.forEach(function (fn) { try { fn(); } catch (e) { setTimeout(function () { throw e; }, 0); } }); }

  root.ABSaveStore = {
    boot: boot, waitingForLate: function () { return !!lateIdb; }, whenReady: whenReady, active: active, isSaveKey: isSaveKey, getItem: getItem, setItem: setItem, removeItem: removeItem,
    heroSlots: heroSlots, legacyImportSlots: legacyImportSlots,
    mode: function () { return mode; }, flush: flush, failing: function () { return failing; }, statusText: statusText,
    health: function () { return { mode: mode, failing: failing, lastDurableAt: lastDurableAt, queued: Object.keys(queue).length, unconfirmed: Object.keys(unconfirmed).length, dbOpen: !!db, lateIdb: lateIdb }; },
    stats: function () { var o = {}; for (var k in stats) o[k] = stats[k]; o.mode = mode; o.keys = Array.from(mem.keys()).filter(function (k) { return mem.get(k) != null; }); return o; },
    _mem: mem
  };
})(typeof window !== "undefined" ? window : globalThis);
