/* v88c in-town training dummy (Scott t932u/t933u). Data: data/dummy.json.
   Spawns on ABZones.onWorld (after the forge yard), one per town, idempotent.
   Never dies, never attacks. Meter listens on ABBus combat:struck so DoTs and
   unique effects are counted with skill hits. */
(function (root) {
  "use strict";

  var hooked = false, lastSkill = "", lastSkillAt = 0, sessionT0 = 0;
  var prefs = { mode: "tink", tier: 32, level: 54, lowHealth: false, open: false };
  var meter = freshMeter();
  var manaLog = { spent: 0, gained: 0, last: null };
  var panel = null, collapsed = { status: false, skills: false }, hosted = false;
  function setHosted(v) { hosted = !!v; if (panel && hosted) { panel.style.position = "relative"; panel.style.top = panel.style.left = panel.style.right = panel.style.bottom = panel.style.maxHeight = ""; } }
  function isVisible() { return visible(); }
  var evBound = false, raf = 0, lastHtml = "", pressing = 0, pressT = 0, lastPaintMs = 0;

  function data() { return root.ASHBOUND_DATA || {}; }
  function cfg() { return data().dummy || {}; }
  function T(k, fb) { var t = (cfg().text || {})[k]; return t == null ? (fb || k) : t; }
  function now() { return (root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.time) || 0; }
  function state() { return (root.ASHBOUND && ASHBOUND.state) || null; }

  function freshMeter() {
    return { hits: [], by: {}, biggest: 0, biggestSkill: "", crits: 0, strikes: 0, start: 0 };
  }

  function fill(s, bag) {
    s = String(s || "");
    Object.keys(bag || {}).forEach(function (k) { s = s.replace(new RegExp("\\{" + k + "\\}", "g"), bag[k]); });
    return s;
  }

  function riftTiers() {
    var n = root.ABPower && ABPower.riftTiers && ABPower.riftTiers();
    if (n) return n;
    var e = (data().power || {}).endgame || {};
    return e.riftTiers || 32;
  }
  function riftMlvl(T) {
    if (root.ABPower && ABPower.riftMlvl) return ABPower.riftMlvl(T);
    var r = ((data().power || {}).endgame || {}).riftMlvl || {};
    return Math.min(r.max || 54, (r.base == null ? 32 : r.base) + (r.perTier == null ? 3 : r.perTier) * Math.max(1, T || 1));
  }
  function clampTier(T) {
    var max = riftTiers(), min = (cfg().tier || {}).min || 1;
    return Math.max(min, Math.min(max, T == null ? max : T | 0));
  }
  function clampLevel(lv) {
    var cap = (((data().power || {}).endgame || {}).riftMlvl || {}).max || 54;
    return Math.max(1, Math.min(cap, lv == null ? cap : lv | 0));
  }

  function lowPct() {
    var n = cfg().lowHealthPct;
    if (n == null) n = 20;
    return Math.max(1, Math.min(29, n)) / 100;
  }
  function fillHp(m) {
    if (!m || !m.maxHp) return m;
    m.hp = prefs.lowHealth ? Math.max(1, m.maxHp * lowPct()) : m.maxHp;
    m.dead = false;
    m.deathT = 0;
    return m;
  }

  function monDef(id) {
    var list = data().monsters || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  function tierProfile(T, lv) {
    var tc = cfg().tier || {};
    var def = monDef(tc.monsterId) || {};
    var res = def.resist ? { fire: def.resist.fire || 0, cold: def.resist.cold || 0, lightning: def.resist.lightning || 0, poison: def.resist.poison || 0 } : Object.assign({}, tc.fallbackResist || {});
    return {
      defense: def.defense != null ? def.defense : (tc.fallbackDefense || 0),
      resist: res,
      mlvl: clampLevel(lv != null ? lv : riftMlvl(T)),
      mods: (tc.mods || []).slice(),
      shield: def.shield || 0,
      riftScale: false
    };
  }

  function tinkProfile() {
    var t = cfg().tink || {};
    return {
      defense: t.defense,
      resist: { fire: t.resist.fire, cold: t.resist.cold, lightning: t.resist.lightning, poison: t.resist.poison },
      mlvl: clampLevel(prefs.level),
      mods: (t.mods || []).slice(),
      shield: t.shield || 0,
      riftScale: t.riftScale === true,
      hp: t.hp != null ? t.hp : cfg().hp
    };
  }

  function activeProfile() {
    return prefs.mode === "tier" ? tierProfile(prefs.tier, prefs.level) : tinkProfile();
  }

  function isDummy(m) { return !!(m && (m.dummy || m.uid === (cfg().uid || "town-dummy"))); }

  function current(w) {
    w = w || (state() && state().world);
    if (!w || !w.monsters) return null;
    for (var i = 0; i < w.monsters.length; i++) if (isDummy(w.monsters[i])) return w.monsters[i];
    return null;
  }

  function solidAt(w, x, y) {
    if (!w) return true;
    if (root.ASHBOUND && typeof ASHBOUND.colBlocked === "function") {
      try { if (ASHBOUND.colBlocked(x, y, 0.3)) return true; } catch (e) {}
    }
    var tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 1 || ty < 1 || tx >= w.w - 1 || ty >= w.h - 1) return true;
    var t = w.tiles ? w.tiles[ty * w.w + tx] : 1;
    return t !== 0 && t !== 6;
  }

  function blockedBy(w, x, y, r) {
    var items = w.props || [], i, p;
    for (i = 0; i < items.length; i++) {
      p = items[i];
      if (!p || p.kind === "fence" || p.kind === "decor") continue;
      if (Math.hypot((p.x || 0) - x, (p.y || 0) - y) < r) return true;
    }
    return false;
  }

  function placeAt(w, want) {
    var r = cfg().clearOf || 1.15;
    if (want && !solidAt(w, want.x, want.y) && !blockedBy(w, want.x, want.y, r)) return { x: want.x, y: want.y };
    var cx = want ? want.x : w.w / 2, cy = want ? want.y : w.h / 2;
    var rad, a, x, y, step;
    for (rad = 0.5; rad <= 4.5; rad += 0.5) {
      for (a = 0; a < 16; a++) {
        step = (a / 16) * Math.PI * 2;
        x = cx + Math.cos(step) * rad;
        y = cy + Math.sin(step) * rad;
        if (!solidAt(w, x, y) && !blockedBy(w, x, y, r)) return { x: x, y: y };
      }
    }
    return want || { x: w.spawn.x + 2, y: w.spawn.y };
  }

  function pacify(m) {
    if (!m) return;
    m.dummy = true;
    m.friendly = false;
    m.move = 0;
    m.dmgMin = 0;
    m.dmgMax = 0;
    m.aggro = 0;
    m.leap = false;
    m.charge = false;
    m.kite = false;
    m.ranged = false;
    m.projectile = null;
    m.summonId = null;
    m.summonMax = 0;
    m.aura = null;
    m.thorns = 0;
    m.onHits = [];
    m.onDeath = null;
    m.lifeLeech = 0;
    m.enraged = false;
    m.state = "idle";
    m.attackCd = 999;
    m.dead = false;
    m.deathT = 0;
    if (m.homeX != null) { m.x = m.homeX; m.y = m.homeY; }
    fillHp(m);
  }

  function applyProfile(m, p) {
    var hp = (p.hp != null ? p.hp : cfg().hp) || 1e13;
    m.maxHp = hp;
    m.hp = hp;
    m.defense = p.defense || 0;
    m.resist = { fire: p.resist.fire || 0, cold: p.resist.cold || 0, lightning: p.resist.lightning || 0, poison: p.resist.poison || 0 };
    m.mods = (p.mods || []).slice();
    m.shield = p.shield || 0;
    m.mlvl = p.mlvl || clampLevel(prefs.level);
    m.dummyMode = prefs.mode;
    m.dummyTier = prefs.tier;
    m.dummyRiftScale = !!p.riftScale;
    pacify(m);
  }

  function makeDummy(w, pos) {
    var a = cfg().appearance || {}, p = activeProfile();
    var m = {
      uid: cfg().uid || "town-dummy",
      dummy: true,
      defId: "training_dummy",
      name: cfg().name || "Training Dummy",
      shape: a.shape || "golem",
      color: a.color || "#c4a070",
      accent: a.accent || "#6a3e22",
      x: pos.x, y: pos.y, homeX: pos.x, homeY: pos.y,
      radius: a.radius || 0.46,
      range: 0.2,
      aps: 1,
      attack: 0,
      xp: 0,
      rank: "elite",
      packId: "dummy",
      boss: false,
      facing: -Math.PI / 2,
      flash: 0,
      slowT: 0,
      poison: null,
      wanderT: 0,
      abilityCd: {},
      telegraph: null,
      summonedAdds: false
    };
    applyProfile(m, p);
    return m;
  }

  function addToWorld(w) {
    if (!cfg().enabled && cfg().enabled !== undefined) return 0;
    if (!w || w.kind !== "town") return 0;
    if (!prefs.touched) {   /* data is loaded now: the top rift tier / level are the defaults until the player picks one */
      prefs.tier = clampTier((cfg().tier || {}).defaultTier);
      prefs.level = clampLevel((cfg().tier || {}).defaultLevel);
    }
    w.monsters = (w.monsters || []).filter(function (m) { return !isDummy(m); });
    var want = (cfg().towns || {})[w.id];
    /* v88u: Test Grounds dummy lives in data/test-grounds.json layout.dummy so it stays clear of the spawn arena */
    if (w.id === "test_grounds") {
      var L = ((data().testGrounds || {}).layout || {}), d = L.dummy;
      if (d && d.length >= 2) want = { x: d[0], y: d[1] };
    }
    var pos = placeAt(w, want);
    clearDummyEngage();
    w.monsters.push(makeDummy(w, pos));
    return 1;
  }

  function skillName(id) {
    if (!id || id === "attack" || id === "auto") return T("auto", "Auto-attack");
    if (id === "effect") return T("effect", "Effect");
    if (id === "dot") return T("dot", "DoT");
    if (id === "execute") return T("execute", "Execute");
    try {
      var d = root.ABTree && ABTree.tools && ABTree.tools.skillDef && ABTree.tools.skillDef(id);
      if (d && d.name) return d.name;
      var Q = root.ASHBOUND && ASHBOUND.skill;
      if (typeof Q === "function") { var s = Q(id); if (s && s.name) return s.name; }
    } catch (e) {}
    return id;
  }

  function skillKey(p) {
    var kind = (p && p.kind) || "";
    if (p && (p.tag === "execute" || p.fx === "execute")) return "execute";
    if (p && p.target && p.target._abHitTag) {
      var tag = p.target._abHitTag;
      p.target._abHitTag = null;
      if (tag === "execute") return "execute";
      return tag;
    }
    var age = now() - lastSkillAt;
    if (kind === "dot") return (p.target && p.target._dummyDotSkill) || lastSkill || "dot";
    if (kind === "effect" || (p && p.tag && kind !== "attack" && kind !== "spell")) {
      if (lastSkill && age < 1.2) return lastSkill;
      return p.tag || "effect";
    }
    if (kind === "attack" && (!lastSkill || age > 0.6)) return "attack";
    if (lastSkill && age < 2.5) return lastSkill;
    if (kind === "attack") return "attack";
    if (kind === "spell") return lastSkill || "spell";
    return lastSkill || kind || "hit";
  }

  function record(p) {
    if (!p || p.source !== "player") return;
    var t = p.target;
    if (!isDummy(t)) return;
    var amt = p.amount || 0;
    if (!p.minion && amt > 0) { if (!ENG.on || ENG.world !== (state() && state().world)) engageDummy("hit"); else ENG.lastHit = now(); }
    if (amt < 1 && p.kind !== "dot") return;
    if (amt <= 0) return;
    var key = skillKey(p);
    if (p.kind !== "dot") t._dummyDotSkill = key;
    var rec = { t: now(), a: amt, c: !!p.crit, k: p.kind || "", sk: key };
    meter.hits.push(rec);
    if (meter.hits.length > 4000) meter.hits.splice(0, meter.hits.length - 3000);
    if (!meter.start) meter.start = rec.t;
    meter.strikes += 1;
    if (rec.c) meter.crits += 1;
    var b = meter.by[key] || (meter.by[key] = { id: key, name: skillName(key), total: 0, hits: 0, max: 0 });
    b.total += amt; b.hits += 1; if (amt > b.max) b.max = amt;
    if (amt > meter.biggest) { meter.biggest = amt; meter.biggestSkill = key; }
  }

  function onStruck(p) {
    if (!p || !isDummy(p.target)) return;
    var t = p.target;
    fillHp(t);
    t.state = "idle";
    record(p);
    /* D() may set state=chase after this handler; pacify on the next tick. */
  }

  function onKilled(p) {
    if (!p || !isDummy(p.target)) return;
    var t = p.target;
    fillHp(t);
    t.state = "idle";
    if (state() && state().world && state().world.loots) {
      /* drop nothing: strip any loot just spawned at the dummy */
      var w = state().world;
      w.loots = (w.loots || []).filter(function (l) {
        return Math.hypot((l.x || 0) - t.x, (l.y || 0) - t.y) > 0.6;
      });
    }
  }

  /* v94b N-DummyAggro (Scott Dec 21 t1991u): minions / servants / hirelings leave the Training Dummy alone until the player
     engages it. Engaged = the player hit it (a hit that is not from a minion) or tapped / locked it as the target. Cleared when the
     meter is reset, the dummy is reset or re-placed, the player walks more than leaveTiles away, combat ends (no player hit on it
     for idleSec), the player dies, or the world changes. Minion hits never engage it. */
  var ENG = { on: false, world: null, lastHit: 0, leaveTiles: 12, idleSec: 8 };
  function dummyEngaged(m) {
    var e = ENG, s = state(), w = s && s.world, pl = s && s.player;
    if (!e.on) return false;
    m = m || current(w);
    if (!m || !w || e.world !== w || !pl || pl.hp <= 0) { e.on = false; return false; }
    if (Math.hypot(pl.x - m.x, pl.y - m.y) > e.leaveTiles) { e.on = false; return false; }
    if (now() - e.lastHit > e.idleSec && pl.targetId !== m.uid) { e.on = false; return false; }
    return true;
  }
  function engageDummy(why) { var w = state() && state().world; ENG.on = true; ENG.world = w; ENG.lastHit = now(); ENG.why = why; }
  function clearDummyEngage() { ENG.on = false; }
  function minionSkips(m) { return isDummy(m) && !dummyEngaged(m); }
  function watchEngage() {
    var s = state(), pl = s && s.player, w = s && s.world; if (!pl || !w) return;
    var m = current(w); if (!m) return;
    if (ENG.on && ENG.world !== w) ENG.on = false;
    if (pl.targetId === m.uid && pl.hp > 0) { if (!ENG.on || ENG.world !== w) engageDummy("target"); }
    if (ENG.on) dummyEngaged(m);
  }
  setInterval(watchEngage, 120);
  function resetMeter() {
    clearDummyEngage(); /* v94b N-DummyAggro: Reset ends the engagement */
    meter = freshMeter();
    manaLog = { spent: 0, gained: 0, last: null };
    sessionT0 = now();
    paint();
  }
  function trackMana() {
    var s = state(), pl = s && s.player;
    if (!pl) { manaLog.last = null; return; }
    var cur = pl.mana;
    if (cur == null) return;
    if (manaLog.last == null) { manaLog.last = cur; return; }
    var d = cur - manaLog.last;
    if (d < -0.0001) manaLog.spent += -d;
    else if (d > 0.0001) manaLog.gained += d;
    manaLog.last = cur;
  }

  function setMode(mode, opts) {
    prefs.mode = mode === "tier" ? "tier" : "tink";
    if (opts && opts.tier != null) { prefs.tier = clampTier(opts.tier); prefs.touched = true; }
    if (opts && opts.level != null) { prefs.level = clampLevel(opts.level); prefs.touched = true; }
    var m = current();
    if (m) applyProfile(m, activeProfile());
    if (!(opts && opts.keepMeter)) resetMeter();
    else paint();
  }
  function setTier(T) { prefs.touched = true; prefs.tier = clampTier(T); if (prefs.mode !== "tier") prefs.mode = "tier"; setMode(prefs.mode); }
  function setLevel(lv) { prefs.touched = true; prefs.level = clampLevel(lv); setMode(prefs.mode); }
  function setLowHealth(on, opts) {
    prefs.lowHealth = !!on;
    var m = current();
    if (m) fillHp(m);
    if (!(opts && opts.keepMeter)) { /* keep the meter: this is a mid-test switch */ }
    paint();
  }

  function windowHits() {
    var t = now(), w = cfg().windowSec || 5;
    var i, h = meter.hits, sum = 0, n = 0;
    for (i = h.length - 1; i >= 0; i--) {
      if (t - h[i].t > w) break;
      sum += h[i].a; n += 1;
    }
    var span = Math.max(0.001, Math.min(w, t - (sessionT0 || meter.start || t)));
    /* DPS over the last 5s uses a full 5s window once the session is that long, else elapsed. */
    var elapsed = Math.max(0.001, t - (sessionT0 || meter.start || t));
    var win = elapsed >= w ? w : elapsed;
    return { sum5: sum, n5: n, win: win, all: h.reduce(function (a, x) { return a + x.a; }, 0), elapsed: elapsed };
  }

  function fmt(n) {
    n = Math.round(n || 0);
    if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 1 : 2) + "B";
    if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + "M";
    if (Math.abs(n) >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + "k";
    return String(n);
  }

  function fmtPct(a, b) {
    if (!b) return "0%";
    return Math.round(1000 * a / b) / 10 + "%";
  }

  function statuses(m) {
    var out = [], t;
    if (!m) return out;
    if (m.poison && m.poison.t > 0) out.push({ id: "poison", name: T("poison", "Poison"), stacks: 1, t: m.poison.t, extra: m.poison.dps ? fmt(m.poison.dps) + "/s" : "" });
    if (m._abVen && m._abVen.length) {
      t = 0; m._abVen.forEach(function (s) { if (s.t > t) t = s.t; });
      out.push({ id: "venom", name: T("venom", "Venom"), stacks: m._abVen.length, t: t });
    }
    if (m._abFrozenT > 0) out.push({ id: "freeze", name: T("freeze", "Freeze"), stacks: 1, t: m._abFrozenT });
    else if (m.slowT > 0) out.push({ id: "chill", name: T("chill", "Chill"), stacks: 1, t: m.slowT });
    if (m._abSilT > 0) out.push({ id: "silence", name: T("silence", "Silence"), stacks: 1, t: m._abSilT });
    if (m._fbT > 0) out.push({ id: "armorBreak", name: T("armorBreak", "Armor break"), stacks: 1, t: m._fbT });
    var brands = m._brands || {}, k, st;
    for (k in brands) if (Object.prototype.hasOwnProperty.call(brands, k) && brands[k] > 0) {
      out.push({ id: "brand:" + k, name: T("brand", "Brand"), stacks: brands[k], t: 0 });
    }
    /* generic leftover fields: *_T timers and stack arrays */
    var keys = Object.keys(m), i, id, v;
    for (i = 0; i < keys.length; i++) {
      id = keys[i];
      if (!/^_ab/.test(id) || /FrozenT$|SilT$|Ven$|KeepTick$|Stored$|dummy/.test(id)) continue;
      v = m[id];
      if (typeof v === "number" && v > 0 && /T$/.test(id)) out.push({ id: id, name: T("stack", id.replace(/^_ab/, "").replace(/T$/, "")), stacks: 1, t: v });
    }
    return out;
  }

  function skillRows() {
    var keys = Object.keys(meter.by), tot = 0, rows = [];
    keys.forEach(function (k) { tot += meter.by[k].total; });
    keys.sort(function (a, b) { return meter.by[b].total - meter.by[a].total; });
    keys.forEach(function (k) {
      var b = meter.by[k];
      rows.push({ id: b.id, name: b.name, total: b.total, hits: b.hits, max: b.max, share: tot ? b.total / tot : 0 });
    });
    return { rows: rows, total: tot };
  }

  function ensureStyle() {
    if (root.document.getElementById("ab-dummy-css")) return;
    var s = root.document.createElement("style");
    s.id = "ab-dummy-css";
    s.textContent =
      "#ab-dummy-panel{position:fixed;top:max(8px,var(--safe-t,0px));left:max(8px,var(--safe-l,0px));" +
      "z-index:36;max-width:268px;min-width:198px;box-sizing:border-box;padding:7px 8px 6px;" +
      "background:rgba(18,13,10,.86);border:1px solid #8d6840;border-radius:8px;color:#f4ecdf;" +
      "font:11px/1.25 var(--sans,system-ui,sans-serif);color-scheme:dark;pointer-events:auto;" +
      "box-shadow:0 2px 10px rgba(0,0,0,.45);user-select:none;-webkit-user-select:none;touch-action:pan-y;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}" +
      "#ab-dummy-panel.shut{min-width:0;padding:3px 6px}" +
      "#ab-dummy-panel.shut .d-hd{margin:0;gap:8px}" +
      "#ab-dummy-panel .d-state{color:#ffd7a8;font-weight:600;margin:0 0 4px}" +
      "body.left-hand #ab-dummy-panel{left:auto;right:max(8px,var(--safe-r,0px))}" +
      "#ab-dummy-panel .d-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px}" +
      "#ab-dummy-panel .d-title{font-weight:650;font-size:12px;letter-spacing:.02em;color:#ffb067}" +
      "#ab-dummy-panel button{appearance:none;background:#2a1d14;color:#f4ecdf;border:1px solid #8d6840;" +
      "border-radius:6px;padding:3px 8px;min-height:28px;font:11px var(--sans,system-ui,sans-serif);cursor:pointer}" +
      "#ab-dummy-panel button:active{background:#3a281c}" +
      "#ab-dummy-panel button.on{background:#5a3218;border-color:#e36a2d;color:#ffd7a8}" +
      "#ab-dummy-panel .d-modes{display:flex;gap:4px;margin:0 0 5px}" +
      "#ab-dummy-panel .d-modes button{flex:1}" +
      "#ab-dummy-panel .d-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:16px}" +
      "#ab-dummy-panel .d-k{color:#b6a48f}" +
      "#ab-dummy-panel .d-v{font-variant-numeric:tabular-nums;text-align:right}" +
      "#ab-dummy-panel .d-prof{color:#b6a48f;font-size:10px;margin:2px 0 4px}" +
      "#ab-dummy-panel .d-step{display:flex;align-items:center;gap:4px;margin:0 0 4px;flex-wrap:wrap}" +
      "#ab-dummy-panel .d-step .d-k{flex:1}" +
      "#ab-dummy-panel .d-step button{min-width:32px;padding:3px 0}" +
      "#ab-dummy-panel .d-sec{margin-top:4px;border-top:1px solid #4a382b;padding-top:3px}" +
      "#ab-dummy-panel .d-tog{display:flex;width:100%;justify-content:space-between;align-items:center;" +
      "background:transparent;border:0;color:#f4ecdf;min-height:26px;padding:0;text-align:left}" +
      "#ab-dummy-panel .d-tog .caret{color:#b6a48f;font-size:10px}" +
      "#ab-dummy-panel .d-list{max-height:88px;overflow:auto;margin:2px 0 0;padding-right:2px;overscroll-behavior:contain;touch-action:pan-y}" +
      "#ab-dummy-panel .d-empty{color:#b6a48f}" +
      "#ab-dummy-panel.hidden{display:none}";
    (root.document.head || root.document.documentElement).appendChild(s);
  }

  function nowMs() { return (root.performance && performance.now()) || Date.now(); }

  function el(tag, cls, text) {
    var n = root.document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function ensurePanel() {
    if (panel && panel.parentNode) return panel;
    ensureStyle();
    panel = el("div");
    panel.id = "ab-dummy-panel";
    panel.className = "hidden";
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-label", T("title", "Training Dummy"));
    root.document.body.appendChild(panel);
    panel.addEventListener("click", onPanelClick);
    /* A real touch is pointerdown ... pointerup ... click. If the panel markup is rebuilt in between, the tap lands on a
       dead node and never clicks (v88c bug: Rift tier / Low health / Reset did nothing on iPhone). Hold repaints while a finger is down. */
    panel.addEventListener("pointerdown", function () { pressing = 1; pressT = nowMs(); });
    var up = function () { pressing = 0; };
    /* A swipe on the panel must scroll the panel's own list at most, never the page: stop it at the edges (iOS chains the scroll to the document otherwise). */
    var ty = 0;
    panel.addEventListener("touchstart", function (ev) { ty = ev.touches && ev.touches[0] ? ev.touches[0].clientY : 0; }, { passive: true });
    panel.addEventListener("touchmove", function (ev) {
      var y = ev.touches && ev.touches[0] ? ev.touches[0].clientY : ty, dy = y - ty, n = ev.target;
      while (n && n !== panel && !(n.scrollHeight > n.clientHeight + 1 && /(auto|scroll)/.test(root.getComputedStyle(n).overflowY))) n = n.parentNode;
      if (!n || n === panel.parentNode) { ev.preventDefault(); return; }
      if (n === panel && !(panel.scrollHeight > panel.clientHeight + 1)) { ev.preventDefault(); return; }
      if ((dy > 0 && n.scrollTop <= 0) || (dy < 0 && n.scrollTop + n.clientHeight >= n.scrollHeight - 1)) ev.preventDefault();
    }, { passive: false });
    panel.addEventListener("pointerup", up);
    panel.addEventListener("pointercancel", up);
    panel.addEventListener("pointerleave", up);
    return panel;
  }

  function onPanelClick(ev) {
    var b = ev.target && ev.target.closest && ev.target.closest("[data-act]");
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    var act = b.getAttribute("data-act");
    var keep = { status: panel.querySelector('[data-list="status"]'), skills: panel.querySelector('[data-list="skills"]') };
    var st = keep.status ? keep.status.scrollTop : 0, sk = keep.skills ? keep.skills.scrollTop : 0;
    if (act === "reset") resetMeter();
    else if (act === "mode-tink") setMode("tink");
    else if (act === "mode-tier") setMode("tier", { keepMeter: false });
    else if (act === "tier-") setTier(prefs.tier - 1);
    else if (act === "tier+") setTier(prefs.tier + 1);
    else if (act === "lv-") setLevel(prefs.level - 1);
    else if (act === "lv+") setLevel(prefs.level + 1);
    else if (act === "lowhp") { setLowHealth(!prefs.lowHealth, { keepMeter: true }); return; }
    else if (act === "tog-panel") prefs.open = !prefs.open;
    else if (act === "tog-status") collapsed.status = !collapsed.status;
    else if (act === "tog-skills") collapsed.skills = !collapsed.skills;
    paint(true);
    var s2 = panel.querySelector('[data-list="status"]'), k2 = panel.querySelector('[data-list="skills"]');
    if (s2) s2.scrollTop = st;
    if (k2) k2.scrollTop = sk;
  }

  function row(k, v, id) {
    return '<div class="d-row"' + (id ? ' id="' + id + '"' : "") + '><span class="d-k">' + esc(k) + '</span><span class="d-v">' + esc(v) + "</span></div>";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function visible() {
    var s = state();
    if (!s || s.mode !== "play" || !s.world || s.world.kind !== "town") return false;
    if (s.ui && (s.ui.panel || s.ui.talk)) return false;
    var m = current(s.world);
    if (!m) return false;
    var pl = s.player, rad = ((cfg().panel || {}).showRadius) || 0;
    if (rad && pl && Math.hypot((pl.x || 0) - m.x, (pl.y || 0) - m.y) > rad) return false;
    return true;
  }

  function hpPct(m) {
    if (!m || !m.maxHp) return 100;
    return Math.round(m.hp / m.maxHp * 100);
  }

  function paint(force) {
    ensurePanel();
    if (hosted) {
      /* tray is showing the readout; keep painting into the mounted panel */
    } else if (root.ABTestTray && ABTestTray.want && ABTestTray.want()) {
      panel.classList.add("hidden"); lastHtml = ""; return;
    } else if (!visible()) { panel.classList.add("hidden"); lastHtml = ""; return; }
    if (!force && pressing && nowMs() - pressT < 2500) return;
    var wasHidden = panel.classList.contains("hidden");
    panel.classList.remove("hidden");
    var m = current(), p = activeProfile(), w = windowHits();
    var dps5 = w.sum5 / Math.max(w.win, 0.001);
    var dpsA = w.all / Math.max(w.elapsed, 0.001);
    var crit = meter.strikes ? fmtPct(meter.crits, meter.strikes) : "0%";
    var big = meter.biggest ? fmt(meter.biggest) + (meter.biggestSkill ? "  " + skillName(meter.biggestSkill) : "") : "—";
    var sts = statuses(m), sk = skillRows();
    var html = "";
    html += '<div class="d-hd"><span class="d-title">' + esc(T("title")) + (prefs.open ? "" : "  " + esc(fmt(dps5))) + '</span><span>' +
      (prefs.open ? '<button type="button" data-act="reset">' + esc(T("reset")) + "</button> " : "") +
      '<button type="button" data-act="tog-panel" id="ab-dummy-toggle" aria-expanded="' + (prefs.open ? "true" : "false") + '">' + esc(prefs.open ? T("close") : T("open")) + "</button></span></div>";
    panel.classList.toggle("shut", !prefs.open);
    if (!prefs.open) { commit(html, wasHidden); return; }
    html += '<div class="d-modes"><button type="button" data-act="mode-tink"' + (prefs.mode === "tink" ? ' class="on"' : "") + ">" + esc(T("tink")) + "</button>";
    html += '<button type="button" data-act="mode-tier"' + (prefs.mode === "tier" ? ' class="on"' : "") + ">" + esc(T("tier")) + "</button></div>";
    if (prefs.mode === "tier") {
      html += '<div class="d-step"><span class="d-k">' + esc(T("tier")) + " " + prefs.tier + '</span><button type="button" data-act="tier-">−</button><button type="button" data-act="tier+">+</button></div>';
      html += '<div class="d-step"><span class="d-k">' + esc(T("level")) + " " + prefs.level + '</span><button type="button" data-act="lv-">−</button><button type="button" data-act="lv+">+</button></div>';
    }
    html += '<div class="d-state" id="ab-dummy-state">' + esc(prefs.mode === "tier"
      ? fill(T("stateTier"), { tier: prefs.tier, level: prefs.level, hp: hpPct(m) })
      : fill(T("stateTink"), { hp: hpPct(m) })) + "</div>";
    html += '<div class="d-prof">' + esc(fill(T("defline"), { def: p.defense, fire: p.resist.fire, cold: p.resist.cold, light: p.resist.lightning, poison: p.resist.poison })) + "</div>";
    html += '<div class="d-modes" style="margin-bottom:5px"><button type="button" data-act="lowhp" id="ab-dummy-lowhp"' + (prefs.lowHealth ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + ">" + esc(prefs.lowHealth ? fill(T("lowHealthOn"), { pct: Math.round(lowPct() * 100) }) : T("lowHealth")) + "</button></div>";
    html += row(T("dps5"), fmt(dps5), "ab-dummy-dps5");
    html += row(T("dpsAll"), fmt(dpsA), "ab-dummy-dpsall");
    html += row(T("biggest"), big, "ab-dummy-biggest");
    html += row(T("crit"), crit + "  (" + meter.crits + "/" + meter.strikes + ")", "ab-dummy-crit");
    html += row(T("hits"), String(meter.strikes), "ab-dummy-hits");
    html += row(T("mana", "Focus in / out"), fmt(manaLog.gained) + " / " + fmt(manaLog.spent), "ab-dummy-mana");
    html += '<div class="d-sec"><button type="button" class="d-tog" data-act="tog-status"><span>' + esc(T("debuffs")) + (sts.length ? "  " + sts.length : "") + '</span><span class="caret">' + (collapsed.status ? "▸" : "▾") + "</span></button>";
    if (!collapsed.status) {
      html += '<div class="d-list" data-list="status">';
      if (!sts.length) html += '<div class="d-empty">' + esc(T("none")) + "</div>";
      else sts.forEach(function (s) {
        var line = s.name + (s.stacks > 1 ? " ×" + s.stacks : "") + (s.t > 0 ? "  " + (Math.round(s.t * 10) / 10) + "s" : "") + (s.extra ? "  " + s.extra : "");
        html += '<div class="d-row"><span class="d-k">' + esc(s.name) + '</span><span class="d-v">' + esc(line.replace(s.name, "").trim()) + "</span></div>";
      });
      html += "</div>";
    }
    html += '</div><div class="d-sec"><button type="button" class="d-tog" data-act="tog-skills"><span>' + esc(T("skills")) + '</span><span class="caret">' + (collapsed.skills ? "▸" : "▾") + "</span></button>";
    if (!collapsed.skills) {
      html += '<div class="d-list" data-list="skills">';
      if (!sk.rows.length) html += '<div class="d-empty">' + esc(T("none")) + "</div>";
      else sk.rows.forEach(function (r) {
        html += '<div class="d-row"><span class="d-k">' + esc(r.name) + '</span><span class="d-v">' + esc(r.hits + " " + T("skillHits", "hits") + "  " + fmt(r.total) + "  " + fmtPct(r.total, sk.total)) + "</span></div>";
      });
      html += "</div>";
    }
    html += "</div>";
    commit(html, wasHidden);
  }

  function commit(html, wasHidden) {
    if (!wasHidden && html === lastHtml) { layout(); return; }
    var ks = panel.querySelector('[data-list="status"]'), kk = panel.querySelector('[data-list="skills"]');
    var sTop = ks ? ks.scrollTop : 0, kTop = kk ? kk.scrollTop : 0, pTop = panel.scrollTop;
    lastHtml = html;
    var tmp = root.document.createElement("div");
    tmp.innerHTML = html;
    morph(panel, tmp);   /* patch in place: buttons keep their nodes, so a finger that is down on one still clicks it */
    var ks2 = panel.querySelector('[data-list="status"]'), kk2 = panel.querySelector('[data-list="skills"]');
    if (ks2) ks2.scrollTop = sTop;
    if (kk2) kk2.scrollTop = kTop;
    layout();
    panel.scrollTop = pTop;
  }

  function morph(a, b) {
    var i, n, x, y;
    if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.nodeType === 1) {
      var names = {};
      for (i = 0; i < b.attributes.length; i++) {
        names[b.attributes[i].name] = 1;
        if (a.getAttribute(b.attributes[i].name) !== b.attributes[i].value) a.setAttribute(b.attributes[i].name, b.attributes[i].value);
      }
      for (i = a.attributes.length - 1; i >= 0; i--) {
        var nm = a.attributes[i].name;
        if (!names[nm] && a !== panel) a.removeAttribute(nm);
        else if (!names[nm] && a === panel && nm !== "id" && nm !== "class" && nm !== "style" && nm !== "role" && nm !== "aria-label") a.removeAttribute(nm);
      }
    }
    var ac = a.childNodes, bc = b.childNodes;
    n = Math.min(ac.length, bc.length);
    for (i = 0; i < n; i++) {
      x = ac[i]; y = bc[i];
      if (x.nodeType === y.nodeType && x.nodeName === y.nodeName) morph(x, y);
      else a.replaceChild(y.cloneNode(true), x);
    }
    while (ac.length > bc.length) a.removeChild(a.lastChild);
    for (i = n; i < bc.length; i++) a.appendChild(bc[i].cloneNode(true));
  }

  function overlap(a, b, pad) {
    pad = pad || 0;
    return a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
  }

  function layout() {
    if (!panel || (panel.classList.contains("hidden") && !hosted)) return;
    if (hosted) {
      panel.style.top = panel.style.left = panel.style.right = panel.style.bottom = panel.style.maxHeight = "";
      panel.style.position = "relative";
      return;
    }
    var gap = ((cfg().panel || {}).gap) || 8;
    var clear = ((cfg().panel || {}).skillClear) || 12;
    var ins = (root.ABSafeArea && ABSafeArea.insets && ABSafeArea.insets()) || { left: 0, right: 0, top: 0, bottom: 0 };
    var leftHand = !!(root.document.body && root.document.body.classList.contains("left-hand"));
    var topPx = Math.max(gap, ins.top || 0);
    var qids = ["quest-track", "quest-banner", "tutor"], qi, qt, qr;
    for (qi = 0; !prefs.open && qi < qids.length; qi++) {
      qt = root.document.getElementById(qids[qi]); qr = qt && qt.getBoundingClientRect();
      if (qr && qr.width > 8 && qr.height > 8 && qr.bottom > 0 && qr.bottom < root.innerHeight * 0.6) topPx = Math.max(topPx, Math.ceil(qr.bottom) + 6);
    }
    panel.style.top = topPx + "px";
    panel.style.bottom = "auto";
    panel.style.overflow = "auto";
    if (leftHand) {
      panel.style.left = "auto";
      panel.style.right = Math.max(gap, ins.right || 0) + "px";
    } else {
      panel.style.right = "auto";
      panel.style.left = Math.max(gap, ins.left || 0) + "px";
    }
    /* If we still overlap a skill button, flip to the other top corner; then nudge up if needed. */
    var box = panel.getBoundingClientRect();
    var skillSel = "#skillbar, #btn-attack, #cast, [id^='skill-']";
    var capSel = "#dock, #joystick, #life-orb, #mana-orb, #btn-portal, #btn-panel-gear";
    var i, r, hit = false, dockTop = root.innerHeight, nodes;
    nodes = root.document.querySelectorAll(skillSel);
    for (i = 0; i < nodes.length; i++) {
      r = nodes[i].getBoundingClientRect();
      if (r.width < 8 || r.height < 8) continue;
      if (overlap(box, r, clear)) hit = true;
    }
    nodes = root.document.querySelectorAll(capSel);
    for (i = 0; i < nodes.length; i++) {
      r = nodes[i].getBoundingClientRect();
      if (r.width < 8 || r.height < 8) continue;
      if (r.top < dockTop) dockTop = r.top;
    }
    if (hit) {
      if (leftHand) {
        panel.style.right = "auto";
        panel.style.left = Math.max(gap, ins.left || 0) + "px";
      } else {
        panel.style.left = "auto";
        panel.style.right = Math.max(gap, ins.right || 0) + "px";
      }
    }
    box = panel.getBoundingClientRect();
    var maxB = Math.min(root.innerHeight - Math.max(gap, ins.bottom || 0), dockTop - clear);
    /* cap against the natural content height (scrollHeight) so repaints never reset the panel's own scroll */
    var natural = panel.scrollHeight + 2;
    var cap = Math.max(80, Math.min(natural, maxB - box.top));
    var capPx = Math.round(cap) + "px";
    if (panel.style.maxHeight !== capPx) panel.style.maxHeight = capPx;
  }

  function bindBus() {
    if (evBound || !root.ABBus) return;
    evBound = true;
    ABBus.on("combat:struck", onStruck);
    ABBus.on("combat:killed", onKilled);
  }

  function wrapCast() {
    var A = root.ASHBOUND;
    if (!A || !A.castSkill) { setTimeout(wrapCast, 40); return; }
    if (A.castSkill.__dummyWrapped) return;
    var orig = A.castSkill;
    A.castSkill = function (id) {
      lastSkill = id;
      lastSkillAt = now();
      return orig.apply(this, arguments);
    };
    A.castSkill.__dummyWrapped = true;
  }

  function wrapAI() {
    if (!root.ABAI || !ABAI.tick || ABAI.__dummyWrapped) {
      if (!root.ABAI) setTimeout(wrapAI, 40);
      return;
    }
    var orig = ABAI.tick;
    ABAI.tick = function (st, dt, freeze) {
      var r = orig.apply(this, arguments);
      var w = st && st.world, i, m;
      if (w && w.monsters) for (i = 0; i < w.monsters.length; i++) {
        m = w.monsters[i];
        if (isDummy(m)) pacify(m);
      }
      return r;
    };
    ABAI.__dummyWrapped = true;
  }

  function hookZones() {
    var Z = root.ABZones;
    if (!Z || !Z.onWorld) { setTimeout(hookZones, 40); return; }
    if (hooked) return;
    hooked = true;
    var ow = Z.onWorld;
    Z.onWorld = function (w, fresh) {
      var r = ow ? ow.apply(Z, arguments) : undefined;
      try { addToWorld(w); } catch (e) {}
      return r;
    };
    var w = state() && state().world;
    if (w && w.kind === "town") try { addToWorld(w); } catch (e) {}
  }

  /* The dummy never dies, so a sticky attack focus on it (set by auto-seek, or by a tap) would pull the hero toward it
     forever. Keep the focus only while the player deliberately holds Strike or is within reach / walking to it by a tap. */
  function releaseAuto(m) {
    var s = state(), pl = s && s.player;
    if (!pl || !m) return;
    var mine = pl.targetId === m.uid || (pl.walkTo && pl.walkTo.monsterUid === m.uid);
    if (!mine) return;
    var inp = s.input || {};
    if (inp.attack || inp.attackLatch) return;
    var ac = cfg().autoTarget || {};
    var wp = s.sheet && s.sheet.weapon, reach = wp && wp.ranged ? (wp.range || 6) : (ac.keepReach || 2.6);
    var d = Math.hypot(pl.x - m.x, pl.y - m.y);
    var tapWalk = pl.walkTo && pl.walkTo.monsterUid === m.uid && pl.focusAttack && d <= (ac.tapRange || 14);
    if (tapWalk || d <= reach + (m.radius || 0)) return;
    pl.focusAttack = false;
    pl.targetId = null;
    if (pl.walkTo && pl.walkTo.monsterUid === m.uid) pl.walkTo = null;
  }

  function restorePicker() {
    if (root.ABRiftPick && ABRiftPick.track) ABRiftPick.track("dummy", {
      read: function () { return { mode: prefs.mode, tier: prefs.tier, level: prefs.level, touched: !!prefs.touched }; },
      write: function (v) {
        if (!v) return;
        prefs.mode = v.mode === "tier" ? "tier" : "tink";
        prefs.tier = clampTier(v.tier); prefs.level = clampLevel(v.level); prefs.touched = !!v.touched;
        var m = current(); if (m) applyProfile(m, activeProfile());
      }
    });
  }
  function tick() {
    restorePicker();
    trackMana();
    var w = state() && state().world, m;
    if (w && w.kind === "town") {
      m = current(w);
      if (m) { pacify(m); releaseAuto(m); }
    }
    if (visible()) {
      var tms = nowMs();
      if (tms - lastPaintMs >= (((cfg().panel || {}).repaintMs) || 250)) { lastPaintMs = tms; paint(); }
    } else if (panel) { panel.classList.add("hidden"); lastHtml = ""; }
    raf = root.requestAnimationFrame ? requestAnimationFrame(tick) : setTimeout(tick, 80);
  }

  function boot() {
    prefs.mode = (cfg().defaultMode) || "tink";
    prefs.open = !!(cfg().panel || {}).startOpen;
    prefs.tier = clampTier((cfg().tier || {}).defaultTier);
    prefs.level = clampLevel((cfg().tier || {}).defaultLevel);
    hookZones();
    bindBus();
    wrapCast();
    wrapAI();
    if (root.document && (root.document.body || root.document.documentElement)) ensurePanel();
    else if (root.document) root.document.addEventListener("DOMContentLoaded", ensurePanel);
    if (!raf) tick();
  }

  if (root.document && root.document.readyState === "loading") {
    root.document.addEventListener("DOMContentLoaded", boot);
  } else {
    setTimeout(boot, 0);
  }

  root.ABDummy = { minionSkips: minionSkips, engaged: dummyEngaged, engage: engageDummy, disengage: clearDummyEngage,
    cfg: cfg, current: current, addToWorld: addToWorld, stats: function () { return { meter: meter, prefs: prefs, profile: activeProfile(), statuses: statuses(current()), skills: skillRows(), window: windowHits() }; },
    reset: resetMeter, setMode: setMode, setTier: setTier, setLevel: setLevel, setLowHealth: setLowHealth, setOpen: function (on) { prefs.open = !!on; paint(true); },
    prefs: function () { return prefs; }, fillHp: fillHp, lowPct: lowPct,
    pacify: pacify, layout: layout, refresh: function () { paint(true); }, paint: paint, releaseAuto: releaseAuto, isDummy: isDummy, profile: activeProfile,
    isVisible: isVisible, ensurePanel: ensurePanel, setHosted: setHosted
  };
})(typeof window !== "undefined" ? window : self);
