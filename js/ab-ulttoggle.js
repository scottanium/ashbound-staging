/* Ashbound v91u: passive ultimates as toggles (Scott Dec 12). Numbers: data/ult-toggle.json.
   - The 7 passive ultimates listed in ult-toggle.json "ults" are switched on / off with the ULT button.
   - While ON an ult drains Focus every second (never life). Its effect ramps from startPct to 100% over rampSec seconds in whole-second steps, then holds.
     Switching it off (by hand, or by itself when Focus drops under offBelowFocus) resets the ramp.
   - OFF = the passive's rank reads 0 on the sheet (gate(), top of ABTree.postSheet), so everything that asks for the rank stops; perfect_tempo also asks live().
   - Effect numbers: consumers call val(id, name, full[, from]); that is from + (full - from) x ramp. Ramp 1 (or toggle disabled) = the number in the skill's own data.
   - v92b (Scott pt1640u): an ult entry may carry drainRamp {per, everySec, max} (the drain climbs while it stays on), startMinFocus (its own switch-on threshold) and relockSec
     (seconds after it turns off, by hand or by itself, before it can be switched on again; the ULT button counts it down). Missing = the global numbers. run.lock is runtime only.
   - Saved as player.ultOn (optional; missing = defaultOn). SAVE_VERSION unchanged. enabled false = v91r behaviour.
   - v94c (Scott t2053u, t2056u): a per-ult onSec makes the ult a free timed ultimate: it switches itself off after onSec seconds on, then waits
     its relockSec (cooldown). An ult whose drain is 0 never switches itself off for low Focus. Text: tipTimed / btn*Timed / toastTimedEnd.
   Hooks: ABTree.postSheet -> gate; ABGen.tick -> tick; index.html Je(4) -> press; ab-skillbar button; ab-skilltree detail line. */
(function (root) {
  "use strict";
  var run = { t: 0, step: -1, id: null, auto: null, spent: 0, last: 0, ons: 0, onSec: 0, lock: 0, lockMax: 0 };
  function D() { return (root.ASHBOUND_DATA && root.ASHBOUND_DATA.ultToggle) || null; }
  function on() { var d = D(); return !!(d && d.enabled); }
  function num(v, d) { v = +v; return isFinite(v) ? v : d; }
  function st() { return root.ASHBOUND && root.ASHBOUND.state; }
  function skillDef(id) { var T = root.ABTree; try { return T && T.tools && T.tools.skillDef ? T.tools.skillDef(id) : null; } catch (x) { return null; } }
  function txt(k, v) { var s = ((D() && D().text) || {})[k]; if (s == null) s = k; for (var n in (v || {})) s = s.split("{" + n + "}").join(String(v[n])); return s; }
  function nameOf(id) { var d = skillDef(id); return (d && d.name) || id; }
  function cfgOf(id) { var d = D(); return d && d.ults && d.ults[id] || null; }
  // the hero's owned passive ultimate this feature controls, or null
  function owned(p) {
    var T = root.ABTree; if (!on() || !p || !T || !T.active || !T.active(p) || !T.ultNodes) return null;
    var list = T.ultNodes(p) || [];
    for (var i = 0; i < list.length; i++) { var u = list[i]; if (u.owned && u.kind === "passive" && cfgOf(u.skill)) return { id: u.skill, cfg: cfgOf(u.skill) }; }
    return null;
  }
  // v92b: per-ult overrides (data ults.<id>.startMinFocus / relockSec / drainRamp), else the global numbers
  function minOf(c) { var d = D(); return num(c && c.startMinFocus, num(d && d.startMinFocus, 20)); }
  function lockOf(c) { var d = D(); return Math.max(0, num(c && c.relockSec, num(d && d.relockSec, 0))); }
  function drainAt(c, t) { // Focus per second after t seconds on
    var base = num(c && c.drain, 0), r = c && c.drainRamp; if (!r) return base;
    return Math.min(num(r.max, base), base + num(r.per, 0) * Math.floor(Math.max(0, t) / Math.max(0.1, num(r.everySec, 5)) + 1e-9));
  }
  /* v93l: a worn item's toggle-ult rule (ABTtpc.ultRule: Ember Tithe): onSec = switches off after that long on, lockSec = wait after any switch-off. null = none */
  function extra(p) { return root.ABTtpc && root.ABTtpc.ultRule ? root.ABTtpc.ultRule(p) : null; }
  /* TTPC-293 N-TheyComeBackUltTuning (Scott t2140u): Cooldown Reduction applies to ultimate relocks, using the same CDR the sheet already caps (cooldownReduction cap). */
  function cdrMul() {
    var e = st(), cdr = e && e.sheet ? +e.sheet.cdr || 0 : 0;
    return 1 - Math.min(75, Math.max(0, cdr)) / 100;
  }
  function lockFor(c, p) { var x = extra(p); return Math.round(Math.max(lockOf(c), x ? x.lockSec : 0) * cdrMul() * 10) / 10; }
  function lockBase(c, p) { var x = extra(p); return Math.max(lockOf(c), x ? x.lockSec : 0); }
  function onSecOf(c) { return Math.max(0, num(c && c.onSec, 0)); } /* v94c: per-ult active window (0 = none) */
  function timed(c) { return onSecOf(c) > 0; }
  function leftOn(c) { return Math.max(0, Math.ceil(onSecOf(c) - run.t - 1e-9)); }
  function isOn(p) { var d = D(); if (p && p.ultOn != null) return !!p.ultOn; return !!(d && d.defaultOn !== false); }
  // ramp at t seconds on: startPct .. 100 in stepSec steps over rampSec
  function rampAt(t) {
    var d = D(), s = num(d && d.startPct, 10) / 100, r = Math.max(0.1, num(d && d.rampSec, 10)), q = Math.max(0.05, num(d && d.stepSec, 1));
    return Math.min(1, s + (1 - s) * Math.min(1, Math.floor(t / q + 1e-9) * q / r));
  }
  // ramp factor for a passive ult id: 1 when the toggle does not apply to this hero (or is disabled)
  function f(id) {
    if (!on()) return 1; var e = st(), p = e && e.player; if (!p) return 1;
    var o = owned(p); if (!o || o.id !== id) return 1;
    return isOn(p) ? rampAt(run.t) : 0;
  }
  function live(id) { if (!on()) return true; var e = st(), p = e && e.player; if (!p) return true; var o = owned(p); if (!o || o.id !== id) return true; return isOn(p); }
  // the number a consumer uses: from + (full - from) x ramp. from = data "ramp" entry (or the 4th argument)
  function val(id, name, full, fromOverride) {
    if (!on()) return full; var c = cfgOf(id); var k = f(id); if (k >= 1) return full;
    var from = fromOverride != null ? fromOverride : (c && c.ramp && c.ramp[name] != null ? c.ramp[name] : null);
    if (from == null) return full;
    return from + (full - from) * k;
  }
  function gate(p, sheet) { // top of ABTree.postSheet: OFF = rank 0 on the sheet
    var o = owned(p); if (!o || !sheet || !sheet.ranks) return;
    if (!isOn(p)) sheet.ranks[o.id] = 0;
  }
  function say(e, text, kind) { if (e && e.toasts) e.toasts.push({ text: text, t: 1.8, kind: kind || "bad" }); }
  function recalc() { if (root.ASHBOUND && root.ASHBOUND.recalc) root.ASHBOUND.recalc(); }
  // buffs that carry a ramped number from the moment they were pushed: refresh them on every ramp step
  function refreshBuffs(p) {
    var T = root.ABTree, bs = (p && p.buffs) || [], i, b, d, pr;
    for (i = 0; i < bs.length; i++) {
      b = bs[i];
      if (b.id === "bastion_rage" && b.mods) { d = skillDef("unbroken_bastion"); pr = d && d.params || {}; b.mods.ias = val("unbroken_bastion", "lowLifeIas", pr.lowLifeIas || 100); }
      if (b.id === "bell_resonance" && b.mods) { d = skillDef("bell_that_holds"); pr = d && d.params || {}; b.mods.fcr = val("bell_that_holds", "fcrHigh", pr.fcrHigh || 30); }
    }
  }
  function setOn(e, v, why) {
    var p = e.player, o = owned(p); if (!o) return false;
    var was = isOn(p);
    if (v && !was && run.lock > 0 && why !== "force") return false; /* v92b: still waiting after the last switch-off */
    if (!v && was) { run.lock = lockFor(o.cfg, p); run.lockMax = run.lock; } else if (v) { run.lock = 0; run.lockMax = 0; }
    p.ultOn = !!v; run.t = 0; run.step = -1; run.auto = why || null; run.id = o.id; if (v) run.ons++;
    if (e.ui) e.ui.rev = (e.ui.rev || 0) + 1;
    recalc(); refreshBuffs(p);
    return true;
  }
  function press(e) { // the ULT button on a passive ultimate
    var p = e && e.player, o = owned(p); if (!o) return false;
    var nm = nameOf(o.id), d = D();
    if (isOn(p)) { setOn(e, false, "player"); say(e, txt("toastOff", { name: nm }), "good"); return true; }
    if (run.lock > 0) { say(e, txt("toastLock", { name: nm, lock: Math.ceil(run.lock) })); return true; } /* v92b */
    var min = minOf(o.cfg);
    if ((p.mana || 0) < min) { say(e, txt("toastCant", { min: min })); return true; }
    setOn(e, true, "player"); say(e, txt("toastOn", { name: nm }), "good"); return true;
  }
  function tick(dt) {
    var e = st(); if (!on() || !e || !e.player || !e.sheet || !(dt > 0)) return;
    var p = e.player, o = owned(p), d = D();
    if (!o) { run.t = 0; run.step = -1; run.lock = 0; return; }
    if (run.lock > 0 && (!e.mode || e.mode === "play")) run.lock = Math.max(0, run.lock - dt); /* v92b: the wait counts down in play */
    if (!isOn(p)) { run.t = 0; run.step = -1; return; }
    if (e.mode && e.mode !== "play") return;
    run.t += dt; run.onSec += dt;
    var own = onSecOf(o.cfg); /* v94c: the ult's own active window */
    if (own > 0 && run.t >= own) { setOn(e, false, "timer"); say(e, txt("toastTimedEnd", { name: nameOf(o.id), lock: fmt(lockFor(o.cfg, p)) }), "good"); return; }
    var lim = extra(p); if (lim && lim.onSec > 0 && run.t >= lim.onSec) { setOn(e, false, "limit"); say(e, txt("toastLimit", { name: nameOf(o.id), item: lim.name, on: fmt(lim.onSec) })); return; } /* v93l */
    var q = Math.max(0.05, num(d.stepSec, 1)), step = Math.floor(run.t / q + 1e-9), maxStep = Math.ceil(num(d.rampSec, 10) / q);
    if (step !== run.step) { var capped = Math.min(step, maxStep); if (capped !== Math.min(run.step, maxStep)) { recalc(); refreshBuffs(p); } run.step = step; }
    var per = drainAt(o.cfg, run.t); run.last = per; /* v92b: climbs while it stays on */
    var cost = per * dt;
    if (num(o.cfg.drain, 0) > 0 && (p.mana || 0) - cost <= num(d.offBelowFocus, 4)) { /* v94c: a 0-drain ult never fades for low Focus */ setOn(e, false, "focus"); say(e, txt("toastAuto", { name: nameOf(o.id) })); return; }
    p.mana -= cost; run.spent += cost; if (window.ABRework && ABRework.onFocusSpent) ABRework.onFocusSpent(e, cost);
  }
  function pct(p) { return Math.round(100 * (isOn(p) ? rampAt(run.t) : 0)); }
  function fmt(n) { n = +n || 0; return String(Math.round(n * 10) / 10); }
  // detail-window line for a toggleable ult id (real numbers), or "" when the toggle does not apply
  function tipLine(id) {
    var d = D(), c = cfgOf(id); if (!on() || !c) return "";
    var e = st(), p0 = e && e.player, rp = c.drainRamp, lk = lockFor(c, p0), x = extra(p0); /* v93l: a worn item's limit and its wait, with real numbers */
    if (timed(c)) return txt("tipTimed", { on: fmt(onSecOf(c)), lock: fmt(lockFor(c, p0)) }); /* v94c: free timed ultimate */
    var head = rp ? txt("tipLineRamp", { min: fmt(minOf(c)), drain: fmt(c.drain), per: fmt(rp.per), every: fmt(rp.everySec), max: fmt(rp.max), start: fmt(d.startPct), ramp: fmt(d.rampSec) }) : txt("tipLine", { drain: fmt(c.drain), start: fmt(d.startPct), ramp: fmt(d.rampSec) });
    return head + " " + txt("tipAuto", { off: fmt(d.offBelowFocus) }) + (x && x.onSec > 0 ? " " + txt("tipLimit", { item: x.name, on: fmt(x.onSec), lock: fmt(lk) }) : lk > 0 ? " " + txt("tipLock", { lock: fmt(lk) }) : ""); /* v93l: one line for the limit and its wait (shorter than the plain wait line) */
  }
  // ULT button view for the hero's owned toggle ult, or null
  function view(p) {
    var o = owned(p); if (!o) return null; var d = D(), onn = isOn(p);
    var c = o.cfg, rp = c.drainRamp, now = drainAt(c, onn ? run.t : 0), lk = !onn && run.lock > 0 ? Math.ceil(run.lock) : 0;
    var vals = { name: nameOf(o.id), pct: pct(p), drain: fmt(onn ? now : c.drain), ramp: fmt(d.rampSec), min: fmt(minOf(c)), lock: lk, per: fmt(rp && rp.per), every: fmt(rp && rp.everySec), max: fmt(rp && rp.max) };
    var tkey = lk > 0 ? "btnLock" : onn ? (rp ? "btnOnRamp" : "btnOn") : (rp ? "btnOffRamp" : "btnOff");
    var tm = timed(c), label = lk > 0 ? String(lk) : txt(onn ? "on" : "off"), pc = onn ? pct(p) : 0;
    if (tm) { /* v94c: free timed ultimate: button counts the active window down, then the cooldown */
      vals.on = fmt(onSecOf(c)); vals.left = leftOn(c); if (!lk) vals.lock = fmt(lockFor(c, p)); /* ready: the full cooldown; cooling down: seconds left */
      tkey = lk > 0 ? "btnTimedLock" : onn ? "btnTimedOn" : "btnTimedOff";
      if (onn) { label = String(leftOn(c)); pc = Math.round(100 * Math.max(0, onSecOf(c) - run.t) / onSecOf(c)); }
    }
    return { id: o.id, on: onn, pct: pc, lock: lk, lockPct: lk > 0 && run.lockMax > 0 ? Math.round(100 * run.lock / run.lockMax) : 0, label: label, title: txt(tkey, vals),
      key: (onn ? "1" : "0") + ":" + (onn ? Math.round(pct(p) / 10) + ":" + fmt(now) : 0) + (lk > 0 ? ":L" + lk : "") + (tm && onn ? ":T" + label : "") };
  }
  root.ABUltToggle = { on: on, owned: owned, isOn: isOn, press: press, tick: tick, gate: gate, f: f, live: live, val: val, tipLine: tipLine, view: view, setOn: setOn, txt: txt, run: run, rampAt: rampAt, refreshBuffs: refreshBuffs, drainAt: drainAt, minOf: minOf, lockOf: lockOf, lockFor: lockFor };
})(typeof window !== "undefined" ? window : self);
