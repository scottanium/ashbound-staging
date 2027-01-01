/* v94c 129-runeword & UX overhaul (TTPC-321). Data: data/content.json runes / runewords (129 words across all elements,
   2/3/4 socket tiers, and all 5 classes), data/power.json "runewords" (codex labels, signatures, drops, first-word quest, socket tab).
   - Codex: Journal tab "Runewords" with multi-axis filters (Availability: All / Ready / Have Runes / Missing 1 / Pinned / Runes;
     Slot: All / Weapon / Offhand / Armor / Helm; Sockets: All / 2 / 3 / 4; Element/Class: All / My Class / Class Only / Fire /
     Cold / Lightning / Poison / Physical / Utility), multi-pin tracker strip, matching bag/equipped/stash gear status, and
     guided one-tap "Socket into [Item]" with inline confirmation.
   - Scroll rule: never snaps or resets .panel-body scrollTop on live ticks, Pin toggles, or inline socket actions.
   - Bench "Sockets" tab: pick a socketed item, see its sockets and what it is spelling, put runes in / take runes out any time.
   - Exact printed stats (zero hidden host multipliers); SAVE_VERSION 9 compatible (player.progress.rwPins + rwPin sync). */
(function (root) {
  "use strict";
  var st = {
    filter: "all",
    slot: "all",
    sockets: "all",
    elem: "all",
    sel: null,
    preview: null,
    confirm: null,
    itemPick: {}
  }, cssDone = false;

  function D() { return root.ASHBOUND_DATA || {}; }
  function C() { return ((D().power || {}).runewords) || {}; }
  function on() { return !!(root.ABPower && ABPower.on() && (D().power || {}).runewords); }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function runes() { return D().runes || []; }
  function words() { return D().runewords || []; }
  function rune(id) { return runes().find(function (r) { return r.id === id; }) || null; }
  function word(id) { return words().find(function (w) { return w.id === id; }) || null; }
  function isElder(id) { var w = word(id); return !!(w && w.elder); }
  function wordMods(e, a) { return a.mods; }
  function isTwin(it) { return !!(it && (it.twinRuneword || it.uniqueId === "ashen_twinrune_crown")); }
  function itemWords(it) {
    if (!it) return [];
    if (isTwin(it) && Array.isArray(it.runewords)) return it.runewords.filter(Boolean);
    return it.runeword ? [it.runeword] : [];
  }
  function pairWord(it, pIdx) {
    if (!it) return null;
    if (!isTwin(it)) return pIdx === 0 ? (it.runeword || null) : null;
    return (Array.isArray(it.runewords) && it.runewords[pIdx]) || null;
  }
  function signatureById(wid) { if (!on() || !wid) return null; return (C().signatures || {})[wid] || null; }
  function signature(item) { var ids = itemWords(item); return ids.length ? signatureById(ids[0]) : null; }
  function modLines(m) { try { if (root.abModLines) return root.abModLines(m); } catch (e) {} var o = []; for (var k in m || {}) o.push(k + " " + JSON.stringify(m[k])); return o; }
  function recalc() { if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc(); var s = S(); if (s && s.ui) s.ui.rev++; if (s) s.pendingSave = true; }

  var ELEM_LABELS = { fire: "Fire", cold: "Cold", lightning: "Lightning", poison: "Poison", physical: "Physical", utility: "Utility" };
  function classLabel(cid) {
    if (!cid) return "";
    var list = (D().classes && D().classes.classes) || D().classes || [];
    if (Array.isArray(list)) {
      var found = list.find(function (c) { return c && c.id === cid; });
      if (found && found.name) return found.name;
    }
    return String(cid).replace(/_/g, " ").replace(/\b\w/g, function (m) { return m.toUpperCase(); });
  }
  function wordElement(w) {
    if (!w) return "utility";
    if (w.element) return w.element;
    var m = w.mods || {};
    if (m.fireDamagePercent || m.fireDamage) return "fire";
    if (m.coldDamagePercent || m.coldDamage) return "cold";
    if (m.lightningDamagePercent || m.lightningDamage) return "lightning";
    if (m.poisonDamagePercent || m.poisonDamage) return "poison";
    if (m.enhancedDamage || m.physicalDamage) return "physical";
    return "utility";
  }

  /* ---------- what the hero holds ---------- */
  /* r332 (Scott t2269u): every grid that can hold a rune or a socketed item: bag, cube, shared stash, and ALL stash tabs
     (player.stash is only the active tab). */
  function storageGrids(p) {
    if (!p) return [];
    var grids = [], seen = [];
    function add(g, loc) { if (!g || !Array.isArray(g.items) || seen.indexOf(g) >= 0) return; seen.push(g); grids.push({ grid: g, loc: loc }); }
    add(p.inventory, "Bag");
    add(p.stash, "Stash");
    try { if (root.ABLeData && ABLeData.tabs) (ABLeData.tabs(p) || []).forEach(function (t) { add(t, "Stash"); }); } catch (e) {}
    if (p.stashTabs && Array.isArray(p.stashTabs.tabs)) p.stashTabs.tabs.forEach(function (t) { add(t, "Stash"); });
    else if (Array.isArray(p.stashTabs)) p.stashTabs.forEach(function (t) { add(t, "Stash"); });
    add(p.shared, "Shared stash");
    if (p.sharedTabs && Array.isArray(p.sharedTabs.tabs)) p.sharedTabs.tabs.forEach(function (t) { add(t, "Shared stash"); });
    else if (Array.isArray(p.sharedTabs)) p.sharedTabs.forEach(function (t) { add(t, "Shared stash"); });
    add(p.cube, "Cube");
    return grids;
  }
  function bagItems(p) {
    if (!p) return [];
    var out = [];
    storageGrids(p).forEach(function (g) { out = out.concat(g.grid.items); });
    return out;
  }
  function allGearLocated(p) {
    var out = [], seen = {};
    if (!p) return out;
    var eq = p.equipment || {};
    Object.keys(eq).forEach(function (k) {
      var it = eq[k];
      if (it && !seen[it.uid]) { seen[it.uid] = 1; out.push({ item: it, loc: "Equipped" }); }
    });
    (p.inventory && p.inventory.items || []).forEach(function (it) {
      if (it && !seen[it.uid]) { seen[it.uid] = 1; out.push({ item: it, loc: "Bag" }); }
    });
    storageGrids(p).forEach(function (g) {
      if (g.loc === "Bag") return;
      g.grid.items.forEach(function (it) {
        if (it && !seen[it.uid]) { seen[it.uid] = 1; out.push({ item: it, loc: g.loc }); }
      });
    });
    return out;
  }
  function allGear(p) { return allGearLocated(p).map(function (x) { return x.item; }); }

  function owned(p) {
    var c = {};
    bagItems(p).forEach(function (it) { if (it && it.rarity === "rune" && it.runeId) c[it.runeId] = (c[it.runeId] || 0) + 1; });
    /* v94b (Scott Dec 21): stowed runes ("Stow makings", player.mats {"rune:<id>": n}, js/ab-lemats.js) count too */
    var m = (p && p.mats) || {};
    for (var k in m) { if (k.indexOf("rune:") !== 0) continue; var id = k.slice(5), n = m[k] | 0; if (id && n > 0) c[id] = (c[id] || 0) + n; }
    return c;
  }

  /* v94a TTPC-111: rune tiers (Low / Mid / High · Elder) with level gating + D4-style runewords on any socketed rarity. */
  function runeReqLevel(r) { var d = typeof r === "string" ? rune(r) : (r && r.runeId ? (rune(r.runeId) || r) : r); return (d && d.reqLevel) || 1; }
  function runeBandKey(r) { var d = typeof r === "string" ? rune(r) : (r && r.runeId ? (rune(r.runeId) || r) : r); if (!d) return "low"; return d.tierBand || (d.elder || d.tier >= 9 ? "high" : d.tier >= 5 ? "mid" : "low"); }
  function runeBand(r) { var k = runeBandKey(r), L = C().tierLabels || { low: "Low", mid: "Mid", high: "High \u00b7 Elder" }; return L[k] || k; }
  function wordReqLevel(w) { if (!w || !w.runes) return 1; return w.runes.reduce(function (m, id) { return Math.max(m, runeReqLevel(id)); }, 1); }
  function fits(w, it) {
    if (!it || !it.slot || w.slots.indexOf(it.slot) < 0) return false;
    if (root.ABSocket && ABSocket.isJewel && ABSocket.isJewel(it)) return false;
    if (root.ABSocket && ABSocket.wordHost && !ABSocket.wordHost(it)) return false;
    return true;
  }
  function maxSock(it) {
    if (root.ABForge && ABForge.maxSockets) return ABForge.maxSockets(it);
    var b = (D().itemBases || []).find(function (x) { return x.id === it.baseId; });
    return (b && b.maxSockets) || 0;
  }
  function twinEligiblePair(it, w) {
    if (!isTwin(it) || !w || !w.runes || w.runes.length !== 2 || !fits(w, it)) return -1;
    if (itemWords(it).indexOf(w.id) >= 0) return -1;
    var socks = it.sockets || [], partial = -1, empty = -1;
    for (var p = 0; p < 2; p++) {
      if (pairWord(it, p)) continue;
      var s0 = socks[p * 2], s1 = socks[p * 2 + 1];
      if (!s0 && !s1) { if (empty < 0) empty = p; }
      else if (s0 && !s1 && s0.runeId === w.runes[0]) { if (partial < 0) partial = p; }
    }
    return partial >= 0 ? partial : empty;
  }
  function bases(p, w) {
    var exact = [], punch = [], exactLoc = [], punchLoc = [];
    allGearLocated(p).forEach(function (entry) {
      var it = entry.item;
      if (!fits(w, it)) return;
      if (isTwin(it)) {
        if (twinEligiblePair(it, w) >= 0) { exact.push(it); exactLoc.push(entry); }
        return;
      }
      if (it.runeword) return;
      var filled = (it.sockets || []).filter(Boolean);
      var prefixOk = filled.every(function (r, i) { return r.runeId === w.runes[i]; });
      if ((it.socketMax || 0) === w.runes.length && prefixOk) {
        exact.push(it);
        exactLoc.push(entry);
      } else if (!filled.length && maxSock(it) >= w.runes.length && (it.socketMax || 0) < w.runes.length) {
        punch.push(it);
        punchLoc.push(entry);
      }
    });
    return { exact: exact, punch: punch, exactLoc: exactLoc, punchLoc: punchLoc };
  }
  function status(p, w) {
    var ow = owned(p);
    var c = Object.assign({}, ow);
    var have = w.runes.map(function (id) { if (c[id] > 0) { c[id]--; return true; } return false; });
    var miss = have.filter(function (x) { return !x; }).length;
    var b = bases(p, w);
    var haveCount = w.runes.length - miss;
    return {
      ownedMap: ow,
      have: have,
      haveCount: haveCount,
      missing: miss,
      bases: b,
      haveRunes: miss === 0,
      canMake: miss === 0 && b.exact.length > 0,
      close: miss <= 1
    };
  }

  /* ---------- Multi-Pin / Track (SAVE_VERSION 9 compatible via player.progress.rwPins + rwPin) ---------- */
  function pins(p) {
    if (!p) return [];
    var pr = p.progress || {};
    var arr = Array.isArray(pr.rwPins) ? pr.rwPins.filter(function (id) { return !!word(id); }) : [];
    if (!arr.length && pr.rwPin && word(pr.rwPin)) arr = [pr.rwPin];
    return arr;
  }
  function pinned(p) {
    var arr = pins(p);
    return arr.length ? arr[0] : null;
  }
  function isPinned(p, id) { return pins(p).indexOf(id) >= 0; }
  function setPin(p, id) {
    if (!p || !id) return;
    p.progress = p.progress || {};
    var arr = pins(p).slice();
    var idx = arr.indexOf(id);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.unshift(id);
    p.progress.rwPins = arr;
    p.progress.rwPin = arr.length ? arr[0] : null;
  }

  /* ---------- signature text ---------- */
  function sigText(item, spec) {
    if (!spec) return "";
    var typ = ((D().uniqueEffects || {}).types || []).find(function (t) { return t.id === spec.type; }); if (!typ) return spec.name || "";
    var nums = { _type: spec.type, _rw: true }; for (var k in spec) if (k !== "type" && k !== "name") nums[k] = spec[k];
    /* r332: show the same resolved runeword signature numbers the item card effect line and combat use
       (percent-of-hit signatures carry _pctMode / pct), so Journal, socket bench and card block agree. */
    try {
      if (item && item.runeword && root.ABEffects) {
        var rr = null;
        if (ABEffects.resolvedRuneword) rr = ABEffects.resolvedRuneword(item);
        if (!rr && ABEffects.resolved) { var r0 = ABEffects.resolved(item); if (r0 && r0.runewordSig) rr = r0; }
        if (rr && rr.nums && rr.type && rr.type.id === spec.type) { for (var rk in rr.nums) nums[rk] = rr.nums[rk]; }
      }
    } catch (e) {}
    /* v94b standing socket rule: never apply hidden host multipliers (ABPower.effectMul) to runeword signatures. */
    if (root.ABEffects && ABEffects.shownNums) nums = ABEffects.shownNums(nums, item) || nums;
    var text = (nums._pctMode && typ.textPct) ? typ.textPct : (typ.text || "");
    if (nums._type === "rw_chain_pulse" && nums.cdText == null) nums.cdText = nums.cdCut ? (" & -" + nums.cdCut + "s CD") : "";
    if (!nums.element) nums.element = "adaptive";
    return (spec.name || typ.name) + ": " + String(text || typ.text || "").replace(/\{(\w+)\}(st|nd|rd|th)?/g, function (m, k, suf) { if (nums[k] == null) return ""; if (!suf || !isFinite(Number(nums[k]))) return String(nums[k]) + (suf || ""); var n = Math.abs(Number(nums[k])), a = n % 100, b = a % 10; return String(nums[k]) + ((a >= 11 && a <= 13) ? "th" : b === 1 ? "st" : b === 2 ? "nd" : b === 3 ? "rd" : "th"); });
  }

  /* ---------- preview: the word's stats on a base at the hero's level ---------- */
  function previewItem(p, w) {
    var b = bases(p, w).exact[0];
    var it = b ? JSON.parse(JSON.stringify(b)) : { ilvl: (p && p.level) || 1, rarity: w.elder ? "mythical" : "rare", tier: w.elder ? "mythical" : "rare", slot: w.slots[0] };
    it.runeword = w.id; return it;
  }
  function previewLines(p, w) { /* v94a socket exact: runeword bonuses print their own numbers on every base */ return modLines(w.mods); }

  /* ---------- One-Tap Guided Socket Flow ---------- */
  var rwSeq = 0;
  function makeRuneItemFromDef(p, runeId) {
    var key = "rune:" + runeId;
    if (p && p.matsProto && p.matsProto[key]) {
      var c = JSON.parse(JSON.stringify(p.matsProto[key]));
      c.uid = "rw" + Date.now().toString(36) + (rwSeq++).toString(36) + Math.random().toString(36).slice(2, 5);
      c.w = c.w || 1; c.h = c.h || 1;
      return c;
    }
    var rd = rune(runeId);
    if (!rd) return null;
    return {
      uid: "rw" + Date.now().toString(36) + (rwSeq++).toString(36) + Math.random().toString(36).slice(2, 5),
      rarity: "rune",
      runeId: rd.id,
      name: rd.name,
      tier: rd.tier || 1,
      reqLevel: rd.reqLevel || 1,
      mods: rd.mods ? JSON.parse(JSON.stringify(rd.mods)) : {},
      w: 1,
      h: 1
    };
  }

  function pullOneRune(p, runeId) {
    var bags = storageGrids(p);
    for (var b = 0; b < bags.length; b++) {
      var g = bags[b].grid;
      var idx = g.items.findIndex(function (x) { return x && x.rarity === "rune" && x.runeId === runeId; });
      if (idx >= 0) {
        var it = g.items.splice(idx, 1)[0];
        return { item: it, from: bags[b].loc.toLowerCase(), grid: g };
      }
    }
    var key = "rune:" + runeId;
    if (p.mats && (p.mats[key] | 0) > 0) {
      var made = makeRuneItemFromDef(p, runeId);
      if (made) {
        p.mats[key] = (p.mats[key] | 0) - 1;
        if (p.mats[key] <= 0) delete p.mats[key];
        return { item: made, from: "mats", key: key };
      }
    }
    return null;
  }

  function restorePulled(p, pulled) {
    for (var i = pulled.length - 1; i >= 0; i--) {
      var rec = pulled[i];
      if (rec.from === "mats") {
        p.mats = p.mats || {};
        p.mats[rec.key] = (p.mats[rec.key] | 0) + 1;
      } else if (rec.grid && Array.isArray(rec.grid.items)) {
        rec.grid.items.push(rec.item);
      }
    }
  }

  function socketWord(p, wordId, itemUid, pairIdx) {
    var k = sock();
    if (!k) return { ok: false, toast: "Sockets are not ready.", kind: "bad" };
    var w = word(wordId);
    if (!w) return { ok: false, toast: "Runeword not found.", kind: "bad" };
    var entry = allGearLocated(p).find(function (e) { return e.item && e.item.uid === itemUid; });
    var it = entry && entry.item;
    if (!it) return { ok: false, toast: "Item not found.", kind: "bad" };
    if (isTwin(it)) {
      if (!fits(w, it) || w.runes.length !== 2) return { ok: false, toast: "Only 2-rune helm runewords fit in " + (it.name || "this helm") + ".", kind: "bad" };
      if (itemWords(it).indexOf(w.id) >= 0) return { ok: false, toast: "Each pair must hold a different runeword (" + w.name + " is already socketed).", kind: "bad" };
      var pair = (pairIdx === 0 || pairIdx === 1) ? pairIdx : twinEligiblePair(it, w);
      if (pair < 0) return { ok: false, toast: "No open socket pair can hold " + w.name + ".", kind: "bad" };
      var base = pair * 2, socks = it.sockets || [];
      var s0 = socks[base], s1 = socks[base + 1];
      if (s0 && s1) return { ok: false, toast: "Pair " + (pair + 1) + " is already full.", kind: "bad" };
      if (s0 && s0.runeId !== w.runes[0]) return { ok: false, toast: "Existing rune in Pair " + (pair + 1) + " does not match " + w.name + ".", kind: "bad" };
      if (!s0 && s1 && s1.runeId !== w.runes[1]) return { ok: false, toast: "Existing rune in Pair " + (pair + 1) + " does not match " + w.name + ".", kind: "bad" };
      var slotsToFill = [];
      if (!s0) slotsToFill.push({ idx: base, runeId: w.runes[0] });
      if (!s1) slotsToFill.push({ idx: base + 1, runeId: w.runes[1] });
      var pulledT = [];
      for (var ti = 0; ti < slotsToFill.length; ti++) {
        var gotT = pullOneRune(p, slotsToFill[ti].runeId);
        if (!gotT) { restorePulled(p, pulledT); return { ok: false, toast: "Missing rune: " + ((rune(slotsToFill[ti].runeId) || {}).name || slotsToFill[ti].runeId) + ".", kind: "bad" }; }
        pulledT.push({ got: gotT, idx: slotsToFill[ti].idx });
      }
      var putT = [];
      for (var tj = 0; tj < pulledT.length; tj++) {
        var resT = k.put(it, pulledT[tj].got.item, pulledT[tj].idx);
        if (!resT || !resT.ok) {
          for (var tu = putT.length - 1; tu >= 0; tu--) k.take(it, putT[tu]);
          restorePulled(p, pulledT.map(function (x) { return x.got; }));
          return { ok: false, toast: (resT && resT.reason) || "Could not socket rune.", kind: "bad" };
        }
        putT.push(pulledT[tj].idx);
      }
      recalc();
      if (pairWord(it, pair)) onWord(p, it);
      return { ok: true, toast: w.name + "! Socketed into Pair " + (pair + 1) + " of " + (it.name || "item") + ".", kind: "good" };
    }
    if (!fits(w, it) || it.runeword || (it.socketMax || 0) !== w.runes.length) {
      return { ok: false, toast: "That item cannot hold " + w.name + ".", kind: "bad" };
    }
    var filled = (it.sockets || []).filter(Boolean);
    if (!filled.every(function (r, i) { return r.runeId === w.runes[i]; })) {
      return { ok: false, toast: "Existing socketed runes do not match " + w.name + ".", kind: "bad" };
    }
    var needed = w.runes.slice(filled.length);
    var pulled = [];
    for (var i = 0; i < needed.length; i++) {
      var got = pullOneRune(p, needed[i]);
      if (!got) {
        restorePulled(p, pulled);
        return { ok: false, toast: "Missing rune: " + ((rune(needed[i]) || {}).name || needed[i]) + ".", kind: "bad" };
      }
      pulled.push(got);
    }
    var putCount = 0;
    for (var j = 0; j < pulled.length; j++) {
      var res = k.put(it, pulled[j].item);
      if (!res || !res.ok) {
        // Roll back any runes we just put in
        for (var u = putCount - 1; u >= 0; u--) {
          k.take(it, filled.length + u);
        }
        restorePulled(p, pulled);
        return { ok: false, toast: (res && res.reason) || "Could not socket rune.", kind: "bad" };
      }
      putCount++;
    }
    recalc();
    if (it.runeword) onWord(p, it);
    return { ok: true, toast: w.name + "! Socketed into " + (it.name || "item") + ".", kind: "good" };
  }

  /* r332: one confirmation box used by the list card and the Tracked strip. */
  function confirmHtml(p, w, sx, src) {
    var pickUid = st.itemPick[w.id];
    if (!pickUid || !sx.bases.exact.some(function (x) { return x.uid === pickUid; })) pickUid = sx.bases.exact[0] ? sx.bases.exact[0].uid : null;
    var pickedEntry = sx.bases.exactLoc.find(function (e) { return e.item.uid === pickUid; }) || sx.bases.exactLoc[0] || null;
    var cEntry = sx.bases.exactLoc.find(function (e) { return e.item.uid === (st.confirm && st.confirm.uid); }) || pickedEntry;
    if (!cEntry) return "";
    var seqNames = w.runes.map(function (id) { return (rune(id) || {}).name || id; }).join(" \u2192 ");
    var diffCls = w.classId && p && w.classId !== p.classId;
    var picker = "";
    if (src === "pinned" && sx.bases.exactLoc.length > 1) {
      picker = '<select class="rw-itemsel" data-rw-itempick="' + esc(w.id) + '" aria-label="Choose target item">' + sx.bases.exactLoc.map(function (e) {
        return '<option value="' + esc(e.item.uid) + '"' + (e.item.uid === cEntry.item.uid ? " selected" : "") + ">" + esc(e.item.name) + " (" + esc(e.loc) + ")</option>";
      }).join("") + "</select>";
    }
    return '<div class="rw-confirm" data-rw-confirm="' + esc(w.id) + '" data-rw-confirm-src="' + src + '">' +
      "<div>Socket <b>" + esc(seqNames) + "</b> in order into <b>" + esc(cEntry.item.name) + "</b> (" + esc(cEntry.loc) + ") to form <b>" + esc(w.name) + "</b>?</div>" +
      picker +
      (diffCls ? '<div class="warn">Note: Class runeword for ' + esc(classLabel(w.classId)) + ".</div>" : "") +
      '<div class="rw-confirm-acts"><button type="button" class="rw-sockbtn" data-rw-act="sock-confirm" data-w="' + esc(w.id) + '" data-uid="' + esc(cEntry.item.uid) + '">Confirm Socket</button>' +
      '<button type="button" class="rw-reset" data-rw-act="sock-cancel">Cancel</button></div></div>';
  }

  /* ---------- codex (Journal tab) ---------- */
  function css() {
    if (cssDone || !root.document) return; cssDone = true;
    var s = document.createElement("style"); s.id = "ab-runes-style";
    s.textContent = [
      ".rw-how{font-size:11.5px;color:#c9b79c;margin:0 0 6px;line-height:1.3}",
      ".rw-bar{display:flex;flex-direction:column;gap:5px;margin-bottom:8px;padding:6px 7px;border:1px solid #4a3a28;border-radius:9px;background:#1a130e}",
      ".rw-filters{display:flex;flex-wrap:wrap;gap:4px;align-items:center}",
      ".rw-filters button{border:1px solid #6b5536;border-radius:12px;padding:2px 9px;background:#2a1f17;color:#efe4d2;font-size:11.5px;cursor:pointer}",
      ".rw-filters button.on{background:#d9772e;color:#1b0f06;font-weight:700;border-color:#ffb060}",
      ".rw-selects{display:flex;flex-wrap:wrap;gap:5px;align-items:center}",
      ".rw-selects select{border:1px solid #6b5536;border-radius:8px;padding:2px 6px;background:#241a13;color:#efe4d2;font-size:11.5px}",
      ".rw-count{font-size:11px;color:#b8a58c;margin-left:auto}",
      ".rw-reset{border:1px solid #6b5536;border-radius:8px;padding:2px 7px;background:#2a1f17;color:#ffcf96;font-size:11px;cursor:pointer}",
      ".rw-tracker{border:1px solid #8c5c28;border-radius:9px;background:linear-gradient(180deg,rgba(90,48,14,.32),rgba(28,19,12,.75));padding:6px 8px;margin-bottom:8px}",
      ".rw-tracker-hd{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#ffcf96;margin-bottom:4px}",
      ".rw-tr-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:3px 0;border-top:1px solid rgba(140,92,40,.28);font-size:11.5px}",
      ".rw-tr-row:first-of-type{border-top:0;padding-top:0}",
      ".rw-tr-nm{font-weight:700;color:#ffe3a3}",
      ".rw-tr-pill{font-size:11px;padding:1px 6px;border-radius:8px;border:1px solid #5a4630;color:#d6c6b0}",
      ".rw-tr-pill.ok{color:#9be8a3;border-color:#3f7a46;background:rgba(46,110,56,.22)}",
      ".rw-tr-pill.warn{color:#ffd27d;border-color:#8a6328;background:rgba(138,99,40,.2)}",
      ".rw-card{border:1px solid #4a3a28;border-radius:10px;background:#211812;padding:7px 9px;margin-bottom:7px}",
      ".rw-card.pin{border-color:#ffb060;box-shadow:0 0 0 1px rgba(255,176,96,.65) inset}",
      ".rw-card.ready{border-color:#4e9a58}",
      ".rw-card .rw-top{display:flex;align-items:center;flex-wrap:wrap;gap:5px}",
      ".rw-card .rw-nm{font:700 14.5px Georgia,serif;color:#e8c77a}",
      ".rw-badges{display:flex;flex-wrap:wrap;gap:4px;align-items:center;flex:1 1 auto}",
      ".rw-tag{font-size:10px;border-radius:7px;padding:1px 6px;border:1px solid #5a4630;color:#d9cbb6;background:#2b2017;white-space:nowrap}",
      ".rw-tag.eld{border-color:#c98cff;color:#e2c2ff;background:rgba(110,55,155,.25)}",
      ".rw-tag.cls{border-color:#6ca6e8;color:#b8dcff;background:rgba(40,85,140,.28)}",
      ".rw-tag.cls.mine{border-color:#6fdc7a;color:#c0f7c6;background:rgba(40,120,55,.28)}",
      ".rw-tag.el-fire{border-color:#e06a38;color:#ffb48a;background:rgba(170,58,20,.25)}",
      ".rw-tag.el-cold{border-color:#58a8e0;color:#a8dcff;background:rgba(30,90,145,.25)}",
      ".rw-tag.el-lightning{border-color:#d6b842;color:#ffe985;background:rgba(140,115,20,.25)}",
      ".rw-tag.el-poison{border-color:#62b84a;color:#a6f092;background:rgba(45,110,30,.25)}",
      ".rw-tag.el-physical{border-color:#b89a7a;color:#ead9c4;background:rgba(110,85,60,.25)}",
      ".rw-tag.el-utility{border-color:#9e88c8;color:#d8c8f5;background:rgba(85,65,125,.25)}",
      ".rw-runes{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin:4px 0}",
      ".rw-rune{border:1px solid #5a4630;border-radius:7px;padding:1px 7px;font-size:11.5px;background:#19120d}",
      ".rw-rune.ok{color:#9be8a3;border-color:#3f7a46;background:rgba(46,110,56,.22)}",
      ".rw-rune.no{color:#ff9a8a;border-color:#7a3f3a;opacity:.82}",
      ".rw-rune small{color:#a89a86;margin-left:3px;font-size:10px}",
      ".rw-l{font-size:11.5px;color:#c9b79c}.rw-l .ok{color:#9be8a3}.rw-l .no{color:#ff9a8a}.rw-l .warn{color:#ffd27d}",
      ".rw-stats{display:flex;flex-wrap:wrap;gap:2px 10px;font-size:11.5px;color:#8fb4ff;margin-top:3px}",
      ".rw-sig{font-size:11.5px;color:#ffd34d;margin-top:3px}",
      ".rw-acts{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:5px}",
      ".rw-pinbtn{border:1px solid #ffb060;border-radius:8px;padding:2px 9px;background:#3a2414;color:#ffcf96;font-size:11.5px;cursor:pointer}",
      ".rw-pinbtn.on{background:#d9772e;color:#1b0f06;font-weight:700}",
      ".rw-sockbtn{border:1px solid #5ec96a;border-radius:8px;padding:3px 10px;background:#1f4d26;color:#d6ffda;font-size:11.5px;font-weight:700;cursor:pointer}",
      ".rw-sockbtn:hover{background:#296632}",
      ".rw-itemsel{border:1px solid #6b5536;border-radius:7px;padding:2px 6px;background:#1a130e;color:#efe4d2;font-size:11px;max-width:190px}",
      ".rw-confirm{margin-top:6px;padding:6px 8px;border:1px solid #ffb060;border-radius:8px;background:#2a1c11;font-size:11.5px;color:#f5e6cf}",
      ".rw-confirm-acts{display:flex;gap:6px;margin-top:5px}",
      ".rw-mark{position:absolute;right:1px;top:1px;width:9px;height:9px;border-radius:50%;background:#ffb060;box-shadow:0 0 4px #ffb060;pointer-events:none}",
      ".rw-sockline{margin:4px 0 2px;font-size:12px;color:#c9b79c;display:flex;align-items:center;gap:6px;flex-wrap:wrap}",
      ".rw-sockline .pips{letter-spacing:2px;color:#ffcf96}",
      "#ab-bench .sk-row{display:flex;gap:6px;align-items:center;margin:6px 0}",
      "#ab-bench .sk{width:38px;height:38px;border-radius:50%;border:2px solid #6b5536;display:flex;align-items:center;justify-content:center;font-size:11px;background:#140e0a;position:relative}",
      "#ab-bench .sk.full{border-color:#ffb060;color:#ffcf96}#ab-bench .sk button{position:absolute;right:-6px;top:-6px;width:18px;height:18px;border-radius:50%;border:1px solid #ff9a8a;background:#3a1a14;color:#ff9a8a;font-size:11px;line-height:14px;padding:0}",
      "#ab-bench .rw-runelist{display:flex;flex-wrap:wrap;gap:6px}",
      "#ab-bench .rw-runelist .card{flex:1 1 180px;margin:0;display:flex;align-items:center;gap:6px}",
      "#ab-bench .rw-cmp{display:grid;grid-template-columns:max-content max-content max-content;gap:1px 10px;font-size:12px;margin:4px 0}",
      "#ab-bench .rw-cmp .up{color:#6fdc7a}#ab-bench .rw-cmp .dn{color:#ff6a5a}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(s);
  }

  function whereText(r) { var w = C().where || {}; return (w[String(r.tier)] || "") + (r.tier > 1 && w.upgrade ? " " + w.upgrade : ""); }
  function runeChip(id, ok, ownedCnt) {
    var r = rune(id) || { name: id };
    var cntHtml = typeof ownedCnt === "number" ? "<small>\u00d7" + ownedCnt + "</small>" : (r.tier ? "<small>T" + r.tier + "</small>" : "");
    return '<span class="rw-rune ' + (ok ? "ok" : "no") + '" title="' + esc(r ? whereText(r) : "") + '">' + esc(r.name) + cntHtml + "</span>";
  }

  function slotLabel(slots) {
    var sn = D().slotNames || {};
    return slots.map(function (s) {
      var n = sn[s] || s;
      return n.charAt(0).toUpperCase() + n.slice(1);
    }).join(" / ");
  }

  function progressPill(w, sx) {
    var runeTxt = sx.haveCount + "/" + w.runes.length + " runes";
    if (sx.canMake) return { cls: "ok", text: runeTxt + " \u00b7 " + sx.bases.exact.length + " item" + (sx.bases.exact.length > 1 ? "s" : "") + " ready" };
    if (sx.haveRunes && sx.bases.punch.length) {
      var it = sx.bases.punch[0], need = w.runes.length - (it.socketMax || 0);
      return { cls: "warn", text: runeTxt + " \u00b7 Punch " + need + " socket" + (need > 1 ? "s" : "") + " at Forge" };
    }
    if (sx.haveRunes) return { cls: "warn", text: runeTxt + " \u00b7 Needs base (" + slotLabel(w.slots) + ")" };
    if (sx.bases.exact.length) return { cls: "", text: runeTxt + " \u00b7 " + sx.bases.exact.length + " base ready" };
    if (sx.bases.punch.length) {
      var it2 = sx.bases.punch[0], need2 = w.runes.length - (it2.socketMax || 0);
      return { cls: "", text: runeTxt + " \u00b7 Punch " + need2 + " socket" + (need2 > 1 ? "s" : "") + " at Forge" };
    }
    return { cls: "", text: runeTxt + " \u00b7 No base yet" };
  }

  function baseLine(p, w, sx) {
    var b = sx.bases;
    if (b.exactLoc.length) {
      var shown = b.exactLoc.slice(0, 2).map(function (e) {
        return esc(e.item.name) + " [" + e.item.socketMax + "] (" + esc(e.loc) + ")";
      }).join(", ");
      var more = b.exactLoc.length > 2 ? " +" + (b.exactLoc.length - 2) + " more" : "";
      return '<span class="ok">Ready base: ' + shown + more + "</span>";
    }
    if (b.punchLoc.length) {
      var e0 = b.punchLoc[0], it = e0.item, need = w.runes.length - (it.socketMax || 0);
      return '<span class="warn">Needs ' + need + " socket" + (need > 1 ? "s" : "") + " (Punch at Forge): " + esc(it.name) + " [" + (it.socketMax || 0) + "/" + maxSock(it) + "] (" + esc(e0.loc) + ")</span>";
    }
    return '<span class="no">No eligible ' + esc(slotLabel(w.slots)) + " base (" + w.runes.length + "S) in gear/bag/stash</span>";
  }

  function matchesFilters(p, w, sx, pinSet) {
    if (st.filter === "ready" && !sx.canMake) return false;
    if (st.filter === "have_runes" && !sx.haveRunes) return false;
    if (st.filter === "missing_1" && !sx.close) return false;
    if (st.filter === "pinned" && !pinSet[w.id]) return false;
    if (st.slot !== "all" && w.slots.indexOf(st.slot) < 0) return false;
    if (st.sockets !== "all" && w.runes.length !== Number(st.sockets)) return false;
    if (st.elem === "my_class") {
      if (w.classId && w.classId !== (p && p.classId)) return false;
    } else if (st.elem === "class_only") {
      if (!w.classId || w.classId !== (p && p.classId)) return false;
    } else if (st.elem !== "all") {
      if (wordElement(w) !== st.elem) return false;
    }
    return true;
  }

  function codexHtml() {
    css();
    var s = S(), p = s.player, cf = C();
    var allW = words();
    var pinList = pins(p), pinSet = {};
    pinList.forEach(function (id) { pinSet[id] = 1; });

    var availBtns = [
      ["all", "All"],
      ["ready", "Ready"],
      ["have_runes", "Have Runes"],
      ["missing_1", "Missing 1"],
      ["pinned", "Pinned" + (pinList.length ? " (" + pinList.length + ")" : "")],
      ["runes", "Runes (" + runes().length + ")"]
    ];

    var hasNarrow = st.filter !== "all" || st.slot !== "all" || st.sockets !== "all" || st.elem !== "all";
    var statusMap = {};
    allW.forEach(function (w) { statusMap[w.id] = status(p, w); });

    var list = st.filter === "runes" ? [] : allW.filter(function (w) { return matchesFilters(p, w, statusMap[w.id], pinSet); });

    var h = '<div class="rw-codex" data-rw-codex="1">';
    h += '<p class="rw-how">' + esc(cf.how || "") + "</p>";
    h += '<div class="rw-bar">';
    h += '<div class="rw-filters">' + availBtns.map(function (f) {
      return '<button type="button" data-rw-act="filter" data-f="' + esc(f[0]) + '" class="' + (st.filter === f[0] ? "on" : "") + '">' + esc(f[1]) + "</button>";
    }).join("") + "</div>";

    if (st.filter !== "runes") {
      h += '<div class="rw-selects">';
      h += '<select data-rw-select="slot" aria-label="Filter by slot">' +
        [["all", "All Slots"], ["weapon", "Weapon"], ["offhand", "Offhand"], ["armor", "Armor"], ["helm", "Helm"]].map(function (o) {
          return '<option value="' + o[0] + '"' + (st.slot === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
        }).join("") + "</select>";
      h += '<select data-rw-select="sockets" aria-label="Filter by sockets">' +
        [["all", "All Sockets"], ["2", "2 Sockets"], ["3", "3 Sockets"], ["4", "4 Sockets"]].map(function (o) {
          return '<option value="' + o[0] + '"' + (st.sockets === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
        }).join("") + "</select>";
      h += '<select data-rw-select="elem" aria-label="Filter by element or class">' +
        [["all", "All Elements"], ["my_class", "My Class"], ["class_only", "Class Only"], ["fire", "Fire"], ["cold", "Cold"], ["lightning", "Lightning"], ["poison", "Poison"], ["physical", "Physical"], ["utility", "Utility"]].map(function (o) {
          return '<option value="' + o[0] + '"' + (st.elem === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
        }).join("") + "</select>";
      h += '<span class="rw-count" data-rw-count="' + list.length + '">' + list.length + " / " + allW.length + "</span>";
      if (hasNarrow) h += '<button type="button" class="rw-reset" data-rw-act="reset">Reset</button>';
      h += "</div>";
    }
    h += "</div>";

    if (st.filter === "runes") {
      var c = owned(p);
      return h + runes().map(function (r) {
        var rl = runeReqLevel(r);
        return '<div class="rw-card" data-rw-rune="' + esc(r.id) + '"><div class="rw-top"><span class="rw-nm">' + esc(r.name) + ' <small class="rw-l">T' + r.tier + " \u00b7 " + esc(runeBand(r)) + " \u00b7 Req Lv " + rl + '</small></span><span class="rw-l ' + (c[r.id] ? "ok" : "") + '">Owned: ' + (c[r.id] || 0) + '</span></div><div class="rw-stats">' + modLines(r.mods).map(esc).join(" \u00b7 ") + '</div><div class="rw-l">' + esc(whereText(r)) + "</div></div>";
      }).join("") + "</div>";
    }

    // Pinned Tracker Strip (visible whenever 1+ runeword is pinned)
    if (pinList.length) {
      h += '<div class="rw-tracker" data-rw-tracker="1"><div class="rw-tracker-hd">\u2605 Tracked Runewords (' + pinList.length + ")</div>";
      pinList.forEach(function (pid) {
        var pw = word(pid); if (!pw) return;
        var psx = statusMap[pid] || status(p, pw);
        var pill = progressPill(pw, psx);
        var bestIt = psx.bases.exact[0];
        h += '<div class="rw-tr-row" data-rw-tracked="' + esc(pid) + '"><span class="rw-tr-nm">\u2605 ' + esc(pw.name) + "</span>" +
          '<span class="rw-tr-pill ' + pill.cls + '">' + esc(pill.text) + "</span>" +
          (psx.canMake && bestIt ? '<button type="button" class="rw-sockbtn" data-rw-act="sock-start" data-src="pinned" data-w="' + esc(pid) + '" data-uid="' + esc(bestIt.uid) + '">Socket into ' + esc(bestIt.name) + "</button>" : "") +
          '<button type="button" class="rw-reset" data-rw-act="pin" data-w="' + esc(pid) + '" title="Unpin">\u00d7</button></div>';
        /* r332 (Scott t2269u): a Socket into tapped in the Tracked strip confirms right here, not down in the list card. */
        if (st.confirm && st.confirm.wordId === pid && st.confirm.source === "pinned") {
          var pHtml = confirmHtml(p, pw, psx, "pinned");
          if (pHtml) h += '<div class="rw-tr-confirm" data-rw-tr-confirm="' + esc(pid) + '">' + pHtml + "</div>";
        }
      });
      h += "</div>";
    }

    if (!list.length) {
      h += '<div class="rw-card rw-l">No runewords match these filters. <button type="button" class="rw-reset" data-rw-act="reset" style="margin-left:6px">Show All</button></div></div>';
      return h;
    }

    // Sort: Pinned first, then Ready, then Have Runes, then Req Level ascending
    list.sort(function (a, b) {
      var pa = pinSet[a.id] ? 1 : 0, pb = pinSet[b.id] ? 1 : 0;
      if (pb !== pa) return pb - pa;
      var sa = statusMap[a.id], sb = statusMap[b.id];
      if (sb.canMake !== sa.canMake) return (sb.canMake ? 1 : 0) - (sa.canMake ? 1 : 0);
      if (sb.haveRunes !== sa.haveRunes) return (sb.haveRunes ? 1 : 0) - (sa.haveRunes ? 1 : 0);
      var la = wordReqLevel(a), lb = wordReqLevel(b);
      if (la !== lb) return la - lb;
      return a.name.localeCompare(b.name);
    });

    h += list.map(function (w) {
      var sx = statusMap[w.id], sig = (cf.signatures || {})[w.id], pi = previewItem(p, w);
      var wrl = wordReqLevel(w), el = wordElement(w), isPin = !!pinSet[w.id];
      var pill = progressPill(w, sx);
      var clsMine = w.classId && p && w.classId === p.classId;

      var pickUid = st.itemPick[w.id];
      if (!pickUid || !sx.bases.exact.some(function (x) { return x.uid === pickUid; })) {
        pickUid = sx.bases.exact[0] ? sx.bases.exact[0].uid : null;
      }
      var pickedEntry = sx.bases.exactLoc.find(function (e) { return e.item.uid === pickUid; }) || sx.bases.exactLoc[0] || null;
      var confirming = st.confirm && st.confirm.wordId === w.id && st.confirm.source !== "pinned";

      var card = '<div class="rw-card' + (isPin ? " pin" : "") + (sx.canMake ? " ready" : "") + '" data-rw-word="' + esc(w.id) + '" data-rw-elem="' + esc(el) + '" data-rw-socks="' + w.runes.length + '"' + (w.classId ? ' data-rw-class="' + esc(w.classId) + '"' : "") + ">";
      card += '<div class="rw-top">';
      card += '<span class="rw-nm">' + esc(w.name) + "</span>";
      card += '<div class="rw-badges">';
      card += '<span class="rw-tag">' + esc(slotLabel(w.slots)) + " \u00b7 " + w.runes.length + "S</span>";
      card += '<span class="rw-tag el-' + esc(el) + '">' + esc(ELEM_LABELS[el] || el) + "</span>";
      if (w.classId) card += '<span class="rw-tag cls' + (clsMine ? " mine" : "") + '">' + esc(classLabel(w.classId)) + "</span>";
      if (w.elder) card += '<span class="rw-tag eld">' + esc(cf.elderLabel || "Elder") + "</span>";
      card += '<span class="rw-l">Lv ' + wrl + "</span>";
      card += "</div>";
      card += '<button type="button" class="rw-pinbtn' + (isPin ? " on" : "") + '" data-rw-act="pin" data-w="' + esc(w.id) + '">' + (isPin ? "\u2605 Tracked" : "\u2606 Track") + "</button>";
      card += "</div>";

      card += '<div class="rw-runes">' + w.runes.map(function (id, i) {
        return runeChip(id, sx.have[i], sx.ownedMap[id] || 0);
      }).join('<span class="rw-l">\u2192</span>') + '<span class="rw-tr-pill ' + pill.cls + '" style="margin-left:auto">' + esc(pill.text) + "</span></div>";

      card += '<div class="rw-l">' + baseLine(p, w, sx) + "</div>";
      card += '<div class="rw-stats">' + previewLines(p, w).map(esc).join(" \u00b7 ") + "</div>";
      if (sig) card += '<div class="rw-sig">\u2726 ' + esc(sigText(pi, sig)) + "</div>";

      // Direct one-tap Socket into [Item] action row
      if (sx.canMake && pickedEntry) {
        card += '<div class="rw-acts">';
        if (sx.bases.exactLoc.length > 1) {
          card += '<select class="rw-itemsel" data-rw-itempick="' + esc(w.id) + '" aria-label="Choose target item">' + sx.bases.exactLoc.map(function (e) {
            return '<option value="' + esc(e.item.uid) + '"' + (e.item.uid === pickedEntry.item.uid ? " selected" : "") + ">" + esc(e.item.name) + " (" + esc(e.loc) + ")</option>";
          }).join("") + "</select>";
        }
        card += '<button type="button" class="rw-sockbtn" data-rw-act="sock-start" data-src="card" data-w="' + esc(w.id) + '" data-uid="' + esc(pickedEntry.item.uid) + '">Socket into ' + esc(pickedEntry.item.name) + "</button>";
        card += "</div>";
      }

      // Inline quick confirmation box
      if (confirming) card += confirmHtml(p, w, sx, "card");

      card += "</div>";
      return card;
    }).join("");

    return h + "</div>";
  }

  function tabLabel() { return C().tabLabel || "Runewords"; }

  /* ---------- Sockets tab (Bench) ---------- */
  function socketed(p) {
    var out = [], seen = {}, eq = p.equipment || {};
    Object.keys(eq).forEach(function (k) { var it = eq[k]; if (it && it.socketMax > 0) { out.push({ it: it, worn: true }); seen[it.uid] = 1; } });
    (p.inventory.items || []).forEach(function (it) { if (it && it.socketMax > 0 && !seen[it.uid] && it.rarity !== "rune") out.push({ it: it, worn: false }); });
    return out;
  }
  function spelling(it) {
    var filled = (it.sockets || []).map(function (x) { return x && x.runeId || null; }), n = filled.filter(Boolean).length;
    var cand = words().filter(function (w) { return w.runes.length === (it.socketMax || 0) && fits(w, it) && (!root.ABSocket || !ABSocket.wordHost || ABSocket.wordHost(it)) && filled.every(function (r, i) { return !r || r === w.runes[i]; }) && filled.slice(0, n).every(Boolean); });
    return { n: n, cand: cand, done: it.runeword ? word(it.runeword) : null, gap: filled.slice(0, n).some(function (x) { return !x; }) };
  }
  function nextIndex(it) { return (it.sockets || []).findIndex(function (x) { return !x; }); }
  function sheetSnap() { var sh = (S() || {}).sheet || {}; return { "Damage": ((sh.physMin || 0) + (sh.physMax || 0)) / 2, "Fire": ((sh.fireMin || 0) + (sh.fireMax || 0)) / 2, "Life": sh.life || 0, "Defense": sh.defense || 0, "Attack": sh.attack || 0, "Crit %": sh.crit || 0, "Attack speed": sh.aps || 0 }; }
  function sock() { return root.abSock || null; }
  function putRune(p, it, ru, dry) {
    var k = sock(); if (!k) return { ok: false, reason: "Sockets are not ready." };
    var before = dry ? sheetSnap() : null;
    p.inventory.items = p.inventory.items.filter(function (x) { return x.uid !== ru.uid; });
    var r = k.put(it, ru);
    if (!r.ok) { p.inventory.items.push(ru); return r; }
    if (dry) {
      if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc(); var after = sheetSnap(), word0 = it.runeword;
      var back = k.take(it, r.index); p.inventory.items.push(back); if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc();
      return { ok: true, before: before, after: after, word: word0 };
    }
    recalc();
    if (it.runeword) onWord(p, it);
    return { ok: true, toast: it.runeword ? (word(it.runeword).name + "! The runeword wakes.") : ru.name + " set in " + (it.name || "the item") + "." };
  }
  function takeRune(p, it, i) {
    var k = sock(); if (!k) return { ok: false, reason: "Sockets are not ready." };
    var ru = k.take(it, i); if (!ru) return { ok: false, reason: "That socket is empty." };
    if (root.ASHBOUND && ASHBOUND.give) ASHBOUND.give(ru); else p.inventory.items.push(ru);
    recalc(); return { ok: true, toast: ru.name + " back in your bag." };
  }
  function socketsHtml(s, bst) {
    css(); var p = s.player, l = socketed(p), cf = C().socketTab || {};
    if (bst && bst.uid && l.some(function (r) { return r.it.uid === bst.uid; })) { st.sel = bst.uid; bst.uid = null; st.preview = null; }
    if (!l.length) return '<div class="card mut">No socketed items. Punch a socket at the Forge, or find a base with sockets ("[3]" on the ground).</div>';
    if (!st.sel || !l.some(function (r) { return r.it.uid === st.sel; })) st.sel = l[0].it.uid;
    var it = l.find(function (r) { return r.it.uid === st.sel; }).it, sp = spelling(it);
    var h = '<div class="card"><div class="rw-l" style="margin-bottom:4px">' + esc(cf.pick || "Pick a socketed item") + '</div><div class="row">';
    h += l.map(function (r) { return '<button type="button" class="btn2' + (r.it.uid === st.sel ? " pri" : "") + '" data-bench-act="sk-pick" data-uid="' + esc(r.it.uid) + '">' + esc(r.it.name) + " [" + (r.it.sockets || []).filter(Boolean).length + "/" + r.it.socketMax + "]" + (r.worn ? " (worn)" : "") + "</button>"; }).join("");
    h += "</div></div>";
    h += '<div class="card"><div><b>' + esc(it.name) + '</b> <span class="mut">' + esc(it.slot) + " \u00b7 " + (it.socketMax || 0) + " sockets</span></div>";
    h += '<div class="sk-row">' + (it.sockets || []).map(function (r, i) {
      return '<div class="sk' + (r ? " full" : "") + '">' + (r ? esc(r.name) + '<button type="button" data-bench-act="sk-take" data-i="' + i + '" title="Take out">\u00d7</button>' : (i + 1)) + "</div>";
    }).join("") + "</div>";
    if (sp.done) h += '<div class="rw-sig">\u2726 ' + esc(sp.done.name) + ": " + esc(sigText(it, signature(it))) + "</div>";
    else if (sp.gap) h += '<div class="mut">Take a rune out so they sit in order from slot 1.</div>';
    else if (sp.cand.length) h += '<div>' + sp.cand.slice(0, 4).map(function (w) { return 'Spelling <b>' + esc(w.name) + "</b>: " + sp.n + " of " + w.runes.length + (sp.n < w.runes.length ? ", next rune <b>" + esc((rune(w.runes[sp.n]) || {}).name || w.runes[sp.n]) + "</b>" : ""); }).join("<br>") + "</div>";
    else h += '<div class="mut">No runeword uses ' + (it.socketMax || 0) + " sockets in a " + esc(it.slot) + ". Runes still add their own stats.</div>";
    if (st.preview) {
      var pv = st.preview, keys = Object.keys(pv.after).filter(function (k) { return Math.abs(pv.after[k] - pv.before[k]) > 0.05; });
      h += '<div class="card" data-sk-preview style="border-color:#ffb060"><b>' + esc(pv.word ? "Completes " + word(pv.word).name : "Preview") + "</b>" + (keys.length ? '<div class="rw-cmp">' + keys.map(function (k) { var d = pv.after[k] - pv.before[k]; return "<span>" + esc(k) + "</span><span>" + fmt1(pv.before[k]) + " \u2192 " + fmt1(pv.after[k]) + '</span><span class="' + (d > 0 ? "up" : "dn") + '">' + (d > 0 ? "+" : "") + fmt1(d) + "</span>"; }).join("") + "</div>" : (pv.word ? '<div class="rw-stats">' + modLines(word(pv.word).mods).map(esc).join(" \u00b7 ") + "</div>" : "")) +
        '<div style="display:flex;gap:6px;margin-top:4px"><button type="button" class="btn2 pri" data-bench-act="sk-confirm">Put it in</button><button type="button" class="btn2" data-bench-act="sk-cancel">Not yet</button></div></div>';
    }
    h += "</div>";
    var bag = (p.inventory.items || []).filter(function (x) { return x && x.rarity === "rune"; });
    if (nextIndex(it) < 0) return h + '<div class="mut">Every socket is full.</div>';
    if (!bag.length) return h + '<div class="mut">No runes in your bag.</div>';
    var nextIds = {}, doneIds = {}; sp.cand.forEach(function (w) { var id = w.runes[sp.n]; if (id) { nextIds[id] = 1; if (sp.n === w.runes.length - 1) doneIds[id] = w.id; } });
    bag.sort(function (a, b) { return ((doneIds[b.runeId] ? 2 : nextIds[b.runeId] ? 1 : 0) - (doneIds[a.runeId] ? 2 : nextIds[a.runeId] ? 1 : 0)) || (a.tier || 0) - (b.tier || 0); });
    h += '<div class="rw-runelist">' + bag.map(function (r) {
      var d = doneIds[r.runeId], nx = nextIds[r.runeId];
      return '<div class="card"><div style="flex:1 1 auto"><b>' + esc(r.name) + '</b> <span class="mut">T' + (r.tier || 1) + (d ? " \u00b7 completes " + esc(word(d).name) : nx ? " \u00b7 next rune" : "") + '</span><div class="rw-l">' + modLines(r.mods).map(esc).join(" \u00b7 ") + '</div></div><button type="button" class="btn2' + (d || nx ? " pri" : "") + '" data-bench-act="sk-put" data-uid="' + esc(r.uid) + '">Put in</button></div>';
    }).join("") + "</div>";
    return h;
  }
  function fmt1(n) { return Math.abs(n) >= 100 ? Math.round(n).toLocaleString("en-US") : (Math.round(n * 10) / 10).toString(); }
  function socketsAct(act, el, s) {
    var p = s.player, it = root.ABAwaken ? ABAwaken.findItem(p, st.sel) : null;
    if (act === "sk-pick") { st.sel = el.getAttribute("data-uid"); st.preview = null; return null; }
    if (!it) return { ok: false, toast: "Pick an item.", kind: "bad" };
    if (act === "sk-take") { st.preview = null; return takeRune(p, it, +el.getAttribute("data-i")); }
    if (act === "sk-cancel") { st.preview = null; return null; }
    if (act === "sk-put" || act === "sk-confirm") {
      var uid = act === "sk-confirm" ? st.preview && st.preview.uid : el.getAttribute("data-uid"), ru = (p.inventory.items || []).find(function (x) { return x.uid === uid; });
      if (!ru) { st.preview = null; return { ok: false, toast: "Rune not found.", kind: "bad" }; }
      if (act === "sk-put") {
        var completes = nextIndex(it) === (it.socketMax || 0) - 1;
        if (completes) { var d = putRune(p, it, ru, true); if (!d.ok) return { ok: false, toast: d.reason, kind: "bad" }; st.preview = { uid: uid, before: d.before, after: d.after, word: d.word }; return null; }
      }
      st.preview = null; var r = putRune(p, it, ru, false); if (!r.ok && !r.toast) r.toast = r.reason; return r;
    }
    return null;
  }

  /* ---------- first runeword (Act 1, Lye) ---------- */
  function fw() { return C().firstWord || null; }
  function fwState(p) { p.progress = p.progress || {}; return p.progress.rwFirst || null; }
  function lyeHtml() {
    if (!on() || !fw()) return ""; css();
    var s = S(), p = s.player, f = fw(), q = fwState(p);
    if (!q) { if ((p.level || 1) < (f.minLevel || 1)) return ""; return '<div class="rw-card" data-rw-first="offer"><div class="rw-nm">' + esc(f.title) + '</div><div class="rw-l">' + esc(f.offer) + '</div><button type="button" class="rw-pinbtn on" data-rw-act="first-take" style="margin-top:5px">' + esc(f.take) + "</button></div>"; }
    if (q === "taken") return '<div class="rw-card" data-rw-first="taken"><div class="rw-nm">' + esc(f.title) + '</div><div class="rw-l">' + esc(f.track) + '</div><div style="margin-top:5px">' + (root.ABBench && ABBench.gateBtn ? ABBench.gateBtn("sockets", null, "Open Sockets", "rw-pinbtn") : '<button type="button" class="rw-pinbtn" data-bench-open="sockets">Open Sockets</button>') + '</div></div>';
    return '<div class="rw-card" data-rw-first="done"><div class="rw-nm">' + esc(f.title) + ' <span class="rw-l ok">Done</span></div><div class="rw-l">' + esc(f.done) + "</div></div>";
  }
  function firstTake(p) {
    var f = fw(); if (!f || fwState(p)) return { ok: false };
    (f.runes || []).forEach(function (id) { if (ASHBOUND.giveRune) ASHBOUND.giveRune(id); });
    if (ASHBOUND.giveSocketed) ASHBOUND.giveSocketed(f.base, f.sockets || 2);
    p.progress.rwFirst = "taken";
    if (!isPinned(p, f.word)) setPin(p, f.word);
    recalc(); return { ok: true, toast: "Lye gives you two runes and a knife. " + (f.track || "") };
  }
  function onWord(p, it) {
    if (root.ABAwaken && ABAwaken.syncPlayer && p && it && it.awaken) ABAwaken.syncPlayer(p);
    p.progress = p.progress || {};
    var q = p.progress.rwFirst, s = S();
    if (q !== "done") { p.progress.rwFirst = "done"; var g = (fw() || {}).rewardGold || 0; if (g) p.gold = (p.gold || 0) + g; if (s) s.toasts.push({ text: "First runeword! " + (g ? "+" + g + " gold. " : "") + ((fw() || {}).done || ""), t: 4, kind: "good" }); }
    if (isPinned(p, it.runeword)) setPin(p, it.runeword);
  }

  /* ---------- drops (index.html ds) ---------- */
  function pick(rng, list, mlvl) {
    var p = (S() || {}).player, pinWords = pins(p).map(word).filter(Boolean), mn = C().elderMinMlvl || 40, wt = (C().drop || {}).pinnedWeight || 2;
    var lv = mlvl || 1;
    var l = list.filter(function (r) { return (!r.elder || lv >= mn) && lv >= (r.dropMinMlvl || 1); });
    l = bandGate(l, lv);
    if (!l.length) l = list.filter(function (r) { return !r.elder; });
    if (!l.length) l = list;
    var pinRuneSet = {};
    pinWords.forEach(function (w) { (w.runes || []).forEach(function (id) { pinRuneSet[id] = 1; }); });
    var tot = 0, ws = l.map(function (r) { var x = (r.dropWeight > 0 ? r.dropWeight : 1) * (pinRuneSet[r.id] ? wt : 1); tot += x; return x; }), x = rng() * tot;
    for (var i = 0; i < l.length; i++) { x -= ws[i]; if (x < 0) return l[i]; }
    return l[l.length - 1];
  }
  function bandGate(l, lv) {
    var F = C().bandDropFrom || { low: 1, mid: 24, high: 42 };
    return l.filter(function (r) { if (!r.dropBands) return true; var b = r.tierBand || "low"; return lv >= (F[b] != null ? F[b] : 1); });
  }
  function upgradeOf(id) { var r = rune(id); if (!r) return null; if ("upgradeTo" in r) return r.upgradeTo ? rune(r.upgradeTo) : null; var all = runes(), i = all.findIndex(function (x) { return x.id === id; }); return i >= 0 && i < all.length - 1 ? all[i + 1] : null; }
  function bossRunes(rng, mlvl) {
    var d = C().drop || {}, SD = (((D().difficulty || {}).drops) || {}).socketables || {};
    var n = SD.bossRunes != null ? SD.bossRunes : (d.bossRunes || 1), out = [], base = runes().filter(function (r) { return r.tier <= (d.bossMaxTier || 6); });
    for (var i = 0; i < n; i++) { var br = pick(rng, base, mlvl); if (br && br.id) out.push(br.id); }
    if ((mlvl || 0) >= (d.bossElderFromMlvl || 99) && rng() < (SD.bossElderChance != null ? SD.bossElderChance : (d.bossElderChance || 0))) { var er = pick(rng, runes().filter(function (r) { return r.elder; }), mlvl); if (er && er.id) out.push(er.id); }
    return out;
  }
  function dropChance() { return (C().drop || {}).normal || 0.04; }

  /* ---------- bag marks, tooltip socket line, first-full-set toast ---------- */
  function marks(item) {
    var p = (S() || {}).player, pws = pins(p).map(word).filter(Boolean);
    if (!pws.length || !item) return false;
    return pws.some(function (w) {
      if (item.rarity === "rune") return w.runes.indexOf(item.runeId) >= 0;
      return !item.runeword && fits(w, item) && ((item.socketMax || 0) === w.runes.length || maxSock(item) >= w.runes.length);
    });
  }
  function sockLine(item) {
    if (!on() || !item || !(item.socketMax > 0) || item.rarity === "rune") return "";
    var filled = (item.sockets || []).some(Boolean);
    if (!filled && !item.runeword && (C().sockLineWhen || "spelling") === "spelling") return "";
    css(); var sp = spelling(item), pips = (item.sockets || []).map(function (x) { return x ? "\u25cf" : "\u25cb"; }).join("");
    var txt = sp.done ? "" : sp.cand.length ? "Spelling " + sp.cand[0].name + " " + sp.n + "/" + sp.cand[0].runes.length : "";
    return '<div class="rw-sockline"><span class="pips">' + pips + "</span>" + esc(txt) + '' + (root.ABBench && ABBench.gateBtn ? ABBench.gateBtn("sockets", item.uid, "Sockets\u2026") : '<button type="button" class="btn slim" data-bench-open="sockets" data-uid="' + esc(item.uid) + '">Sockets\u2026</button>') + '</div>';
  }
  function wrap() {
    if (root.ABUiArt && !ABUiArt.__rw) { var o = ABUiArt.itemHtml; ABUiArt.__rw = true; ABUiArt.itemHtml = function (item) { var b = o.apply(this, arguments); return on() && marks(item) ? b + '<span class="rw-mark" title="Tracked runeword"></span>' : b; }; }
    if (root.ABEffects && !ABEffects.__rw) { var t = ABEffects.tooltipHtml; ABEffects.__rw = true; ABEffects.tooltipHtml = function (item) { return (t ? t.apply(this, arguments) || "" : "") + sockLine(item); }; }
  }
  function scan() {
    var s = S(); if (!on() || !s || s.mode !== "play" || !s.player) return;
    var p = s.player, c = owned(p); p.progress = p.progress || {}; var seen = p.progress.rwSetSeen = p.progress.rwSetSeen || {};
    words().forEach(function (w) {
      if (seen[w.id]) return; var cc = Object.assign({}, c);
      if (w.runes.every(function (id) { if (cc[id] > 0) { cc[id]--; return true; } return false; })) { seen[w.id] = 1; s.toasts.push({ text: String(C().firstSetToast || "").replace("{word}", w.name), t: 4, kind: "good" }); }
    });
  }

  /* ---------- Scroll-safe Refresh Helper (Absolute Scroll Rule) ---------- */
  /* r329: also write the kept position into ABPanelScroll's remembered map, so a later putBack /
     restore (mutation observer, next render) can never pull the list back to an older stored place (e.g. 0). */
  function rememberInPanelScroll(pb, top) {
    try {
      if (!root.ABPanelScroll || !ABPanelScroll.mem || !pb) return;
      var m = ABPanelScroll.mem(pb);
      if (!m || !m.map) return;
      var prev = m.map[".panel-body"];
      m.map[".panel-body"] = { top: top, left: pb.scrollLeft || 0, sel: (prev && prev.sel) || "" };
    } catch (e) {}
  }
  function refreshKeepScroll(preserveScroll) {
    var pb = root.document && document.querySelector("#panel .panel-body");
    var prevTop = (preserveScroll && pb) ? pb.scrollTop : null;
    if (prevTop != null) rememberInPanelScroll(pb, prevTop);
    if (root.ASHBOUND && ASHBOUND.refresh) ASHBOUND.refresh();
    if (prevTop != null) {
      var put = function () {
        var pb2 = document.querySelector("#panel .panel-body");
        if (!pb2) return;
        if (Math.abs(pb2.scrollTop - prevTop) > 1) pb2.scrollTop = prevTop;
        rememberInPanelScroll(pb2, pb2.scrollTop);
      };
      put();
      if (root.requestAnimationFrame) requestAnimationFrame(function () { put(); requestAnimationFrame(put); });
    }
  }

  function onDoc(ev) {
    var t = ev.target.closest && ev.target.closest("[data-rw-act]"); if (!t) return;
    ev.preventDefault(); ev.stopPropagation();
    var s = S(), p = s && s.player, a = t.getAttribute("data-rw-act"), r = null; if (!p) return;
    var preserveScroll = false;
    if (a === "filter") {
      st.filter = t.getAttribute("data-f");
      st.confirm = null;
    } else if (a === "reset") {
      st.filter = "all"; st.slot = "all"; st.sockets = "all"; st.elem = "all"; st.confirm = null;
    } else if (a === "pin") {
      setPin(p, t.getAttribute("data-w"));
      preserveScroll = true;
    } else if (a === "sock-start") {
      st.confirm = { wordId: t.getAttribute("data-w"), uid: t.getAttribute("data-uid"), source: t.getAttribute("data-src") === "pinned" ? "pinned" : "card" };
      preserveScroll = true;
    } else if (a === "sock-cancel") {
      st.confirm = null;
      preserveScroll = true;
    } else if (a === "sock-confirm") {
      var wid = t.getAttribute("data-w"), uid = t.getAttribute("data-uid");
      st.confirm = null;
      r = socketWord(p, wid, uid);
      preserveScroll = true;
    } else if (a === "first-take") {
      r = firstTake(p);
    }
    if (r && r.toast) s.toasts.push({ text: r.toast, t: 4, kind: r.kind || "good" });
    s.pendingSave = true; if (s.ui) s.ui.rev++;
    refreshKeepScroll(preserveScroll);
  }

  function onChange(ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) return;
    var selKey = el.getAttribute("data-rw-select");
    if (selKey) {
      st[selKey] = el.value;
      st.confirm = null;
      var s = S(); if (s && s.ui) s.ui.rev++;
      refreshKeepScroll(false);
      return;
    }
    var pickWord = el.getAttribute("data-rw-itempick");
    if (pickWord) {
      st.itemPick[pickWord] = el.value;
      if (st.confirm && st.confirm.wordId === pickWord) st.confirm.uid = el.value;
      var s2 = S(); if (s2 && s2.ui) s2.ui.rev++;
      refreshKeepScroll(true);
    }
  }

  function init() {
    wrap();
    if (root.document) {
      document.addEventListener("click", onDoc, true);
      document.addEventListener("change", onChange, true);
    }
    if (root.ABBench) ABBench.register({ id: "sockets", label: (C().socketTab || {}).label || "Sockets", order: 15, html: socketsHtml, onAct: socketsAct });
    if (root.setInterval) setInterval(function () { try { scan(); } catch (e) {} }, 2000);
  }
  if (root.document) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init(); }
  if (root.ASHBOUND_DATA_READY && root.ASHBOUND_DATA_READY.then) root.ASHBOUND_DATA_READY.then(wrap);

  /* ---------- v94c TTPC-301 N-RunewordItemCardClarity + TTPC-316 scroll fix ---------- */
  function findUid(uid) {
    var s = S(), p = s && s.player; if (!p || !uid) return null;
    var eq = p.equipment || {}, k;
    for (k in eq) if (eq[k] && eq[k].uid === uid) return eq[k];
    if (p.consume && p.consume.uid === uid) return p.consume;
    var grids = [p.inventory, p.stash, p.shared, p.cube].concat(p.stashTabs || [], p.sharedTabs || []);
    try { if (root.ABLeData && ABLeData.tabs) grids = grids.concat(ABLeData.tabs(p) || []); } catch (e) {}
    for (var i = 0; i < grids.length; i++) { var g = grids[i], f = g && (g.items || []).find(function (x) { return x && x.uid === uid; }); if (f) return f; }
    if (root.ABSocket && ABSocket.locate) { try { var l = ABSocket.locate(uid); if (l && l.item) return l.item; } catch (e) {} }
    return null;
  }
  function cardItem(box) {
    var s = S(); if (!s || !s.ui) return null;
    var row = box.querySelector("[data-abs-row]"); var uid = row && row.getAttribute("data-abs-row");
    if (!uid) { var u = box.querySelector("[data-uid]"); uid = u && u.getAttribute("data-uid"); }
    if (!uid && box.id !== "detail-compare" && s.ui.selected) uid = s.ui.selected.uid;
    if (!uid && box.id === "detail-compare") { try { var peer = root.ABCompare && ABCompare.peerOf ? ABCompare.peerOf() : null; uid = peer && peer.uid; } catch (e) {} }
    var it = uid ? findUid(uid) : null;
    if (!it && box.id === "detail-compare" && s.ui.selected) { try { var c = root.__abCmpCard; if (c && c.ctx && c.ctx.peer) it = c.ctx.peer; } catch (e) {} }
    return it;
  }
  function runeName(id) { var r = rune(id); return r ? r.name : id; }
  function blockHtmlOne(it, wid, pairIdx) {
    var w = word(wid); if (!w) return "";
    var rawSocks = isTwin(it) && pairIdx != null ? (it.sockets || []).slice(pairIdx * 2, pairIdx * 2 + 2) : (it.sockets || []);
    var seq = rawSocks.filter(Boolean).map(function (x) { return x.name || runeName(x.runeId); });
    if (!seq.length) seq = w.runes.map(runeName);
    var sig = signatureById(wid), sigLine = "";
    if (sig) { var t = sigText(it, sig); var nm = sig.name || ""; if (nm && t.indexOf(nm + ": ") === 0) t = t.slice(nm.length + 2); sigLine = '<div class="rw-block-sig">' + (nm ? '<b>' + esc(nm) + "</b> " : "") + esc(t) + "</div>"; }
    var stats = modLines(w.mods).map(function (x) { var d = document.createElement("div"); d.innerHTML = String(x); return (d.textContent || "").replace(/\s+/g, " ").trim(); }).filter(Boolean);
    var tag = (pairIdx != null ? ("Pair " + (pairIdx + 1) + " · ") : "") + (w.elder ? "Elder Runeword" : "Runeword");
    var twinHead = pairIdx != null;
    var head = twinHead
      ? '<span class="rw-block-k">' + esc("Pair " + (pairIdx + 1)) + '</span> <b class="rw-block-nm">' + esc(w.name) + "</b>"
      : '<span class="rw-block-k">' + esc(tag) + '</span> <b class="rw-block-nm">' + esc(w.name) + '</b><span class="rw-block-seq">' + esc(seq.join(" + ")) + "</span>";
    if (twinHead && sig && sig.name === w.name) sigLine = '<div class="rw-block-sig">' + esc((function () { var t0 = sigText(it, sig); return t0.indexOf(w.name + ": ") === 0 ? t0.slice(w.name.length + 2) : t0; })()) + "</div>";
    return '<div class="rw-block-entry" data-rw-pair="' + (pairIdx != null ? pairIdx : 0) + '" data-rw-id="' + esc(w.id) + '"><div class="rw-block-head">' + head + "</div>" +
      sigLine + (stats.length ? '<div class="rw-block-stats">' + stats.map(function (x) { return '<div class="rw-block-stat">' + esc(x) + "</div>"; }).join("") + "</div>" : "") + "</div>";
  }
  function blockHtml(it) {
    if (isTwin(it)) {
      var parts = [];
      for (var p = 0; p < 2; p++) { var wid = pairWord(it, p); if (wid) parts.push(blockHtmlOne(it, wid, p)); }
      return parts.join('<div class="rw-block-sep"></div>');
    }
    return it && it.runeword ? blockHtmlOne(it, it.runeword, null) : "";
  }
  function hideEl(e) { if (e && !e.classList.contains("rw-folded")) e.classList.add("rw-folded"); }
  function foldCard(box) {
    var scroll = box.querySelector(".detail-scroll"); if (!scroll) return;
    var it = cardItem(box);
    var old = scroll.querySelector(":scope > .rw-block");
    var wids = itemWords(it).filter(function (id) { return !!word(id); });
    if (!on() || !it || !wids.length) { if (old) old.remove(); [].slice.call(scroll.querySelectorAll(".rw-folded")).forEach(function (e) { e.classList.remove("rw-folded"); }); return; }
    css(); blockCss();
    var html = blockHtml(it);
    var firstNmEl = null;
    wids.forEach(function (wid) {
      var w = word(wid), sig = signatureById(wid);
      [].slice.call(scroll.querySelectorAll(":scope > .rar-runeword")).forEach(function (e) {
        if (e.textContent.trim() === w.name) {
          if (!firstNmEl) firstNmEl = e;
          hideEl(e);
          var n = e.nextElementSibling; while (n && n.classList.contains("affix")) { hideEl(n); n = n.nextElementSibling; }
        }
      });
      if (sig) {
        var snm = sig.name || "";
        [].slice.call(scroll.querySelectorAll(":scope > .unique-sig")).forEach(function (e) {
          if (e.classList.contains("capstone")) return;
          var ne = e.querySelector(".unique-sig-name");
          if (ne && ne.textContent.trim() === snm) hideEl(e);
        });
      }
      if (it.flavor && w.flavor && it.flavor === w.flavor) [].slice.call(scroll.querySelectorAll(":scope > .le-flavor")).forEach(function (e) { if (e.textContent.trim() === w.flavor) hideEl(e); });
    });
    var socks = scroll.querySelector(":scope > .abs-socks");
    if (!old) {
      old = document.createElement("div"); old.className = "rw-block";
      if (socks) socks.parentNode.insertBefore(old, socks.nextSibling);
      else if (firstNmEl) firstNmEl.parentNode.insertBefore(old, firstNmEl);
      else scroll.appendChild(old);
    } else if (socks && socks.nextSibling !== old) socks.parentNode.insertBefore(old, socks.nextSibling);
    if (old.getAttribute("data-rw-sig") !== html) { old.innerHTML = html; old.setAttribute("data-rw-sig", html); old.setAttribute("data-rw-word", wids.join("+"));
      try { if (root.ABItemBox && ABItemBox.fitActive) { var sc = scroll; if (ABItemBox.refreshReadable && ABItemBox.refreshReadable()) return; if (sc.scrollHeight > sc.clientHeight) { ABItemBox.fitActive(); if (ABItemBox.layout) ABItemBox.layout(); } } } catch (e) {} }
  }
  var blockCssDone = false;
  function blockCss() {
    if (blockCssDone || !root.document) return; blockCssDone = true;
    var s = document.createElement("style"); s.id = "ab-rwblock-style";
    s.textContent = [
      "html.ua-ready :is(#panel,body) .detail.item-pop .detail-scroll .rw-folded,html.ua-ready :is(#panel,body) .detail.item-pop .detail-scroll .affix.rw-folded,.detail .rw-folded{display:none !important}",
      ".detail .detail-scroll > .rw-block{display:block;margin:3px auto 2px;padding:3px 7px 3px;max-width:96%;box-sizing:border-box;border:1px solid #e0a24a;border-radius:6px;background:linear-gradient(180deg,rgba(120,62,18,.42),rgba(48,24,10,.55));box-shadow:0 0 8px rgba(255,150,60,.22), inset 0 0 10px rgba(0,0,0,.35);text-align:center}",
      ".detail .rw-block .rw-block-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:center;gap:2px 7px;line-height:1.15}",
      ".detail .rw-block .rw-block-k{font-size:.82em;letter-spacing:.09em;text-transform:uppercase;color:#ffbf6a}",
      ".detail .rw-block .rw-block-nm{font-family:Georgia,serif;color:#ffe3a3;font-size:1.08em;letter-spacing:.03em}",
      ".detail .rw-block .rw-block-seq{color:#ffd08a;font-size:.92em;border-left:1px solid rgba(224,162,74,.6);padding-left:7px}",
      ".detail .rw-block .rw-block-sig{color:#ffd34d;line-height:1.15;margin-top:1px}",
      ".detail .rw-block .rw-block-sig b{color:#ffe79a}",
      ".detail .rw-block .rw-block-stat{color:#9fc0ff;line-height:1.15}",
      "html.ua-ready :is(#panel,body) .detail.item-pop .detail-scroll .abs-socks:has(+ .rw-block) .abs-line{align-self:stretch;width:100%;box-sizing:border-box}",
      ".detail .detail-scroll > .rw-block{padding:2px 6px;margin:2px auto 1px}",
      ".detail .rw-block .rw-block-sep{border-top:1px solid rgba(224,162,74,.45);margin:3px 0 2px}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(s);
  }
  var blockPend = 0;
  function foldAll() { if (!root.document) return; [].slice.call(document.querySelectorAll(".detail.item-pop")).forEach(function (b) { try { foldCard(b); } catch (e) { if (root.console) console.warn("rwblock", e); } }); }
  function scheduleFold() { if (blockPend) return; blockPend = setTimeout(function () { blockPend = 0; foldAll(); }, 0); }
  function initFold() { if (!root.document || !root.MutationObserver) return; new MutationObserver(scheduleFold).observe(document.body, { childList: true, subtree: true }); scheduleFold(); }
  if (root.document) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initFold); else initFold(); }

  /* ---------- r356 (Scott Dec 28, t2295u): a runeword made in a unique item keeps the unique's own name ----------
     The core display name (Ee in index.html) titles a runeword item with the runeword's name. That stays for non-unique
     items (common / magic / rare bases and set pieces). A unique (uniqueId / rarity unique, Ashen uniques, class weapons,
     Mythical uniques) keeps its own name as the title; the runeword's name stays visible in the card's runeword block
     header ("Runeword <name>") and the socket toast. Forming a runeword never wrote item.name, but if a saved unique
     ever carries the runeword's name in item.name, repairUniqueName puts the unique's definition name back (no
     SAVE_VERSION change; idempotent). */
  function isSetPiece(it) { return !!(it && (it.setId || it.setItemId || it.rarity === "set")); }
  function isUniqueHost(it) {
    if (!it) return false;
    if (it.uniqueId || it.rarity === "unique" || it.ashen || it.classWeapon || it.rarity === "ashen") return true;
    if (isSetPiece(it)) return false;
    try { if (root.ABCraft && ABCraft.isUnique && ABCraft.isUnique(it)) return true; } catch (e) {}
    return false;
  }
  function keepsOwnName(it) { return !!(it && it.runeword && isUniqueHost(it)); }
  function uniqueDefName(it) {
    if (!it || !it.uniqueId) return null;
    var list = D().uniques || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === it.uniqueId && list[i].name) return list[i].name;
    var extra = [].concat(D().ashenUniques || [], D().ashenSlotUniques || []);
    for (var j = 0; j < extra.length; j++) if (extra[j] && extra[j].id === it.uniqueId && extra[j].name) return extra[j].name;
    return null;
  }
  function wordNames() { var o = {}; words().forEach(function (w) { if (w && w.name) o[w.name] = 1; }); return o; }
  /* the unique's own name for display: the definition name when the stored name is missing or is a runeword's name */
  function ownName(it) {
    if (!it) return "";
    var def = uniqueDefName(it);
    if (def && (!it.name || (it.name !== def && wordNames()[it.name]))) return def;
    return it.name || def || "";
  }
  function repairUniqueName(it) {
    if (isTwin(it)) {
      it.twinRuneword = true;
      if ((it.socketMax || 0) < 4) it.socketMax = 4;
      if (!Array.isArray(it.sockets)) it.sockets = [];
      while (it.sockets.length < 4) it.sockets.push(null);
      if (!Array.isArray(it.runewords) || it.runewords.length !== 2) {
        var rws = [null, null];
        for (var p = 0; p < 2; p++) {
          var r0 = it.sockets[p * 2] && it.sockets[p * 2].runeId, r1 = it.sockets[p * 2 + 1] && it.sockets[p * 2 + 1].runeId;
          if (r0 && r1) {
            var mw = words().find(function (w) { return w.runes.length === 2 && w.slots.indexOf(it.slot) >= 0 && w.runes[0] === r0 && w.runes[1] === r1; });
            if (mw) rws[p] = mw.id;
          }
        }
        if (rws[0] && rws[1] && rws[0] === rws[1]) rws[1] = null;
        it.runewords = rws;
        it.runeword = rws[0] || rws[1] || null;
      }
    }
    if (!keepsOwnName(it)) return false;
    var def = uniqueDefName(it);
    if (!def || it.name === def) return false;
    if (!it.name || wordNames()[it.name]) { it.name = def; return true; }
    return false;
  }
  function repairSave(dto) {
    if (!dto || !dto.player) return dto;
    var t = dto.player, lists = [t.inventory && t.inventory.items, t.stash && t.stash.items, t.cube && t.cube.items, t.belt];
    if (t.stashTabs && Array.isArray(t.stashTabs.tabs)) t.stashTabs.tabs.forEach(function (tab) { if (tab && tab !== t.stash) lists.push(tab.items); });
    if (t.charms && Array.isArray(t.charms.items)) lists.push(t.charms.items);
    lists.forEach(function (l) { (l || []).forEach(repairUniqueName); });
    Object.keys(t.equipment || {}).forEach(function (k) { repairUniqueName(t.equipment[k]); });
    Object.keys((t.hireling && t.hireling.equipment) || {}).forEach(function (k) { repairUniqueName(t.hireling.equipment[k]); });
    (t.companions || []).forEach(function (c) { Object.keys((c && c.equipment) || {}).forEach(function (k) { repairUniqueName(c.equipment[k]); }); });
    if (t.consume) repairUniqueName(t.consume);
    ((dto.world && dto.world.loots) || []).forEach(function (l) { if (l) repairUniqueName(l.item || l); });
    return dto;
  }

  root.ABRunes = {
    on: on, rune: rune, word: word, isElder: isElder, wordMods: wordMods, signature: signature,
    runeReqLevel: runeReqLevel, runeBand: runeBand, wordReqLevel: wordReqLevel,
    owned: owned, bases: bases, status: status,
    pinned: pinned, pins: pins, isPinned: isPinned, setPin: setPin,
    sigText: sigText, codexHtml: codexHtml, tabLabel: tabLabel,
    spelling: spelling, putRune: putRune, takeRune: takeRune, socketWord: socketWord,
    lyeHtml: lyeHtml, firstTake: firstTake, onWord: onWord,
    pick: pick, bossRunes: bossRunes, dropChance: dropChance,
    marks: marks, sockLine: sockLine, foldAll: foldAll, blockHtml: blockHtml,
    upgradeOf: upgradeOf, bandGate: bandGate, scan: scan, wrap: wrap,
    isTwin: isTwin, itemWords: itemWords, pairWord: pairWord, signatureById: signatureById, twinEligiblePair: twinEligiblePair,
    isUniqueHost: isUniqueHost, keepsOwnName: keepsOwnName, ownName: ownName, repairUniqueName: repairUniqueName, repairSave: repairSave,
    _st: st
  };
})(typeof window !== "undefined" ? window : self);
