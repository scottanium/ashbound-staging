/* v89a: Ashbound named input actions.
 * Every combat input goes through a named action so touch, keyboard and (later) mouse/gamepad
 * all share one path. Touch: #btn-attack fires 'generator' (down/up), skill bubbles fire
 * 'spender1'..'spender5', #ab-dodge fires 'dodge'. Keyboard keys map to the same names via
 * data/actions.json "keys". Game logic (ABGen chain, spender casts, ABCombat.dodge) never looks
 * at the device, only at the action. index.html registers the real handlers with
 * ABActions.register({hold, slot}). Dodge is resolved to ABCombat.dodge when no handler is registered.
 */
(function () {
  "use strict";
  var FALLBACK = {
    actions: { generator: { hold: true }, spender1: { slot: 0 }, spender2: { slot: 1 }, spender3: { slot: 2 },
      spender4: { slot: 3 }, spender5: { slot: 4, alias: "ultimate" }, dodge: { tap: true } },
    keys: { Space: "generator", KeyJ: "generator", Digit1: "spender1", Digit2: "spender2",
      Digit3: "spender3", Digit4: "spender4", Digit5: "spender5", ShiftLeft: "dodge", ShiftRight: "dodge" }
  };
  var H = null, log = [];
  function cfg() { return (window.ASHBOUND_DATA && window.ASHBOUND_DATA.actions) || FALLBACK; }
  function resolve(name) {
    var a = cfg().actions || {};
    if (a[name]) return { name: name, def: a[name] };
    for (var k in a) if (a[k] && a[k].alias === name) return { name: k, def: a[k] };
    return null;
  }
  // fire(name, down, src): down=true press, false release (only matters for hold actions).
  function fire(name, down, src) {
    var r = resolve(name);
    if (!r) return false;
    if (down === undefined) down = true;
    log.push({ a: r.name, down: !!down, src: src || "api", t: Date.now() });
    if (log.length > 40) log.shift();
    if (r.def.hold) { if (!H) return false; H.hold && H.hold(!!down); return true; }
    if (r.def.slot != null) { if (!H) return false; if (down) H.slot && H.slot(r.def.slot); return true; }
    // tap actions (dodge): fire on press only. Prefer a registered handler, then ABCombat.dodge.
    if (down) {
      if (H && H[r.name]) return !!H[r.name]();
      if (H && H.act) return !!H.act(r.name, src);
      if (r.name === "dodge" && window.ABCombat && ABCombat.dodge) return !!ABCombat.dodge();
      return false;
    }
    return true;
  }
  function keyAction(code) { var k = cfg().keys || {}; return k[code] || null; }
  // Convenience for UI code: slot index -> action name.
  function slotAction(i) { return "spender" + (Number(i) + 1); }
  window.ABActions = {
    register: function (h) { H = h || null; },
    fire: fire, keyAction: keyAction, slotAction: slotAction,
    names: function () { return Object.keys(cfg().actions || {}); },
    get log() { return log.slice(); }
  };
})();
