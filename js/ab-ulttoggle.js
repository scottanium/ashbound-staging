/* Ashbound v91u: passive ultimates as toggles (Scott Dec 12). Numbers: data/ult-toggle.json.
   - The 7 passive ultimates listed in ult-toggle.json "ults" are switched on / off with the ULT button.
   - While ON an ult drains Focus every second (never life). Its effect ramps from startPct to 100% over rampSec seconds in whole-second steps, then holds.
     Switching it off (by hand, or by itself when Focus drops under offBelowFocus) resets the ramp.
   - OFF = the passive's rank reads 0 on the sheet (gate(), top of ABTree.postSheet), so everything that asks for the rank stops; perfect_tempo also asks live().
   - Effect numbers: consumers call val(id, name, full[, from]); that is from + (full - from) x ramp. Ramp 1 (or toggle disabled) = the number in the skill's own data.
   - Saved as player.ultOn (optional; missing = defaultOn). SAVE_VERSION unchanged. enabled false = v91r behaviour.
   Hooks: ABTree.postSheet -> gate; ABGen.tick -> tick; index.html Je(4) -> press; ab-skillbar button; ab-skilltree detail line. */
(function (root) {
  "use strict";
  var run = { t: 0, step: -1, id: null, auto: null, spent: 0, last: 0, ons: 0, onSec: 0 };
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
    p.ultOn = !!v; run.t = 0; run.step = -1; run.auto = why || null; run.id = o.id; if (v) run.ons++;
    if (e.ui) e.ui.rev = (e.ui.rev || 0) + 1;
    recalc(); refreshBuffs(p);
    return true;
  }
  function press(e) { // the ULT button on a passive ultimate
    var p = e && e.player, o = owned(p); if (!o) return false;
    var nm = nameOf(o.id), d = D();
    if (isOn(p)) { setOn(e, false, "player"); say(e, txt("toastOff", { name: nm }), "good"); return true; }
    var min = num(d.startMinFocus, 20);
    if ((p.mana || 0) < min) { say(e, txt("toastCant", { min: min })); return true; }
    setOn(e, true, "player"); say(e, txt("toastOn", { name: nm }), "good"); return true;
  }
  function tick(dt) {
    var e = st(); if (!on() || !e || !e.player || !e.sheet || !(dt > 0)) return;
    var p = e.player, o = owned(p), d = D();
    if (!o) { run.t = 0; run.step = -1; return; }
    if (!isOn(p)) { run.t = 0; run.step = -1; return; }
    if (e.mode && e.mode !== "play") return;
    run.t += dt; run.onSec += dt;
    var q = Math.max(0.05, num(d.stepSec, 1)), step = Math.floor(run.t / q + 1e-9), maxStep = Math.ceil(num(d.rampSec, 10) / q);
    if (step !== run.step) { var capped = Math.min(step, maxStep); if (capped !== Math.min(run.step, maxStep)) { recalc(); refreshBuffs(p); } run.step = step; }
    var per = num(o.cfg.drain, 0); run.last = per;
    var cost = per * dt;
    if ((p.mana || 0) - cost <= num(d.offBelowFocus, 4)) { setOn(e, false, "focus"); say(e, txt("toastAuto", { name: nameOf(o.id) })); return; }
    p.mana -= cost; run.spent += cost;
  }
  function pct(p) { return Math.round(100 * (isOn(p) ? rampAt(run.t) : 0)); }
  function fmt(n) { n = +n || 0; return String(Math.round(n * 10) / 10); }
  // detail-window line for a toggleable ult id (real numbers), or "" when the toggle does not apply
  function tipLine(id) {
    var d = D(), c = cfgOf(id); if (!on() || !c) return "";
    return txt("tipLine", { drain: fmt(c.drain), start: fmt(d.startPct), ramp: fmt(d.rampSec) }) + " " + txt("tipAuto", { off: fmt(d.offBelowFocus) });
  }
  // ULT button view for the hero's owned toggle ult, or null
  function view(p) {
    var o = owned(p); if (!o) return null; var d = D(), onn = isOn(p);
    var vals = { name: nameOf(o.id), pct: pct(p), drain: fmt(o.cfg.drain), ramp: fmt(d.rampSec) };
    return { id: o.id, on: onn, pct: onn ? pct(p) : 0, label: txt(onn ? "on" : "off"), title: txt(onn ? "btnOn" : "btnOff", vals), key: (onn ? "1" : "0") + ":" + (onn ? Math.round(pct(p) / 10) : 0) };
  }
  root.ABUltToggle = { on: on, owned: owned, isOn: isOn, press: press, tick: tick, gate: gate, f: f, live: live, val: val, tipLine: tipLine, view: view, setOn: setOn, txt: txt, run: run, rampAt: rampAt, refreshBuffs: refreshBuffs };
})(typeof window !== "undefined" ? window : self);
