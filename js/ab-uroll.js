/* v84o (TTPC-51): D2-style stat ranges on uniques. Each unique def may carry "ranges" ({stat: [min, max]}, or for damage adds
   {stat: [[loMin, loMax], [hiMin, hiMax]]}) next to its "mods". A new drop rolls each ranged stat inside its range and keeps the
   rolls on the item as item.uniqueRoll; the item's stats are def.mods with the rolls laid over, then the usual tier / enchant /
   consume scaling (js/ab-craft.js scaleUnique). Items saved before v84o have no uniqueRoll and keep def.mods: their current
   values, which sit inside every range, so they count as already rolled. No SAVE_VERSION change.
   Tooltip: the rolled line gets its range, muted, e.g. "+72% Enhanced Damage (60-80)", scaled the same way as the stat, and a
   perfect roll (every part at max) gets a small mark. Labels / colours: data/ui.json "uniqueRanges". */
(function (root) {
  function cfg() { var u = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}; return u.uniqueRanges || {}; }
  function defOf(item) {
    var D = root.ASHBOUND_DATA || {}, l = D.uniques || [], id = item && item.uniqueId;
    if (!id) return null;
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }
  function minimum(lo, hi, f) {
    if (!(f > 0) || typeof lo !== "number" || typeof hi !== "number" || hi <= lo) return lo;
    var v = lo + (hi - lo) * f;
    if (Math.floor(lo) === lo && Math.floor(hi) === hi) return Math.min(hi, Math.ceil(v - 1e-9));
    return Math.min(hi, Math.ceil(v * 10 - 1e-9) / 10);
  }
  function pick(lo, hi, rng) {
    var r = (rng || Math.random)();
    if (Math.floor(lo) === lo && Math.floor(hi) === hi) return lo + Math.floor(r * (hi - lo + 1));
    return Math.round((lo + r * (hi - lo)) * 10) / 10;
  }
  function roll(def, rng, floor) {
    if (floor > 0) {
      var src = rng || Math.random;
      rng = function () { return floor + (1 - floor) * src(); };
    }
    if (!def || !def.ranges || cfg().enabled === false) return null;
    var out = {}, any = false;
    for (var k in def.ranges) {
      var r = def.ranges[k];
      if (!Array.isArray(r)) continue;
      if (Array.isArray(r[0])) {
        var a = pick(r[0][0], r[0][1], rng), b = pick(r[1][0], r[1][1], rng);
        if (a > b) { var t = a; a = b; b = t; }
        out[k] = [a, b];
        if (floor > 0) out[k] = lift(out[k], r, floor);
      } else {
        out[k] = pick(r[0], r[1], rng);
        if (floor > 0) out[k] = lift(out[k], r, floor);
      }
      any = true;
    }
    return any ? out : null;
  }
  function lift(v, r, f) {
    if (Array.isArray(v) && Array.isArray(r[0])) return v.map(function (x, i) { return typeof x === "number" && r[i] ? Math.max(x, minimum(r[i][0], r[i][1], f)) : x; });
    return typeof v === "number" ? Math.max(v, minimum(r[0], r[1], f)) : v;
  }
  function floorItem(item, f) {
    if (!item || !item.uniqueRoll || (item.uniqueRollFloor || 0) >= f) return;
    var d = defOf(item); if (!d || !d.ranges) return;
    var prev = item.uniqueRollFloor || 0, out = Object.assign({}, item.uniqueRoll);
    function remap(v, r) {
      if (typeof v !== "number" || !Array.isArray(r) || !(r[1] > r[0])) return v;
      var x = Math.max(0, Math.min(1, (v - r[0]) / (r[1] - r[0])));
      x = prev < 1 ? Math.max(0, (x - prev) / (1 - prev)) : 0;
      var n = r[0] + (r[1] - r[0]) * (f + (1 - f) * x);
      n = Number.isInteger(r[0]) && Number.isInteger(r[1]) ? Math.round(n) : Math.round(n * 10) / 10;
      return Math.min(r[1], Math.max(v, minimum(r[0], r[1], f), n));
    }
    for (var k in out) {
      var r = d.ranges[k], v = out[k]; if (!Array.isArray(r)) continue;
      if (Array.isArray(v) && Array.isArray(r[0])) out[k] = v.map(function (x, i) { return remap(x, r[i]); });
      else out[k] = remap(v, r);
    }
    item.uniqueRoll = out; item.uniqueRollFloor = f;
    if (root.ABCraft && ABCraft.scaleUnique) ABCraft.scaleUnique(item);
  }
  /* the unscaled stats of this copy: def.mods with its rolls laid over */
  function base(item, mods) {
    var roll0 = item && item.uniqueRoll;
    if (!roll0 || !mods) return mods;
    var o = {};
    for (var k in mods) o[k] = Object.prototype.hasOwnProperty.call(roll0, k) ? roll0[k] : mods[k];
    return o;
  }
  function scaled(item, v, key) {
    var mul = item && item.uniqueStatMul, cm = item && item.consumeMul;
    var o = { x: v };
    var lf = item && item.lineFloor && key ? item.lineFloor[key] : 0; /* v87f: Forge rank-up floor (js/ab-forge.js) */
    var rl = function (x) { return Math.round(x) === x ? Math.round(x * lf) : Math.round(x * lf * 10) / 10; };
    if (lf > 1) o.x = Array.isArray(v) ? v.map(function (x) { return typeof x === "number" ? rl(x) : x; }) : (typeof v === "number" ? rl(v) : v);
    var ldef = key ? defOf(item) : null, lt = ldef && ldef.lineTrim && ldef.lineTrim[key];
    if (lt > 0) { var cut = function (x) { return typeof x === "number" ? Math.round(x * lt * 10) / 10 : x; }; o.x = Array.isArray(o.x) ? o.x.map(cut) : cut(o.x); }
    if (root.ABCraft && ABCraft.rankSteps447 && key !== "skills" && key !== "treeSkills" && key !== "allSkills") {
      var steps447 = ABCraft.rankSteps447(item);
      if (steps447) o.x = Array.isArray(o.x) ? o.x.map(function (x) { return ABCraft.rankBoost447(x, steps447); }) : ABCraft.rankBoost447(o.x, steps447);
    }
    if (root.ABEffects && ABEffects.scaleMods) {
      if (mul != null && mul !== 1) o = ABEffects.scaleMods(o, mul);
      if (cm != null && cm !== 1) o = ABEffects.scaleMods(o, cm);
    }
    if (root.ABPower && ABPower.on()) { var q = {}; q[key || "x"] = o.x; return ABPower.scaleMods(item, q)[key || "x"]; }
    return o.x;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fmt(n) { return (Math.round(n * 10) / 10).toString(); }
  /* muted range (+ perfect mark) for one printed stat line of a unique; "" when the stat has no range */
  function mark(item, key) {
    var c = cfg();
    if (c.enabled === false || !key) return "";
    /* v90d: item box Ranges button (ABItemBox.rangesOn) overrides uniqueRanges.show; default stays on. */
    if (root.ABItemBox && ABItemBox.rangesOn) { if (!ABItemBox.rangesOn()) return ""; }
    else if (c.show === false) return "";
    css();
    var def = defOf(item), r = def && def.ranges && def.ranges[key];
    if (!r) return "";
    var dash = c.dash || "\u2013", txt, perfect;
    var cur = item.uniqueRoll && Object.prototype.hasOwnProperty.call(item.uniqueRoll, key) ? item.uniqueRoll[key] : def.mods[key];
    if (Array.isArray(r[0])) {
      txt = fmt(scaled(item, r[0][0], key)) + dash + fmt(scaled(item, r[0][1], key)) + (c.pairJoin || " to ") + fmt(scaled(item, r[1][0], key)) + dash + fmt(scaled(item, r[1][1], key));
      perfect = Array.isArray(cur) && cur[0] >= r[0][1] && cur[1] >= r[1][1];
    } else {
      txt = fmt(scaled(item, r[0], key)) + dash + fmt(scaled(item, r[1], key));
      perfect = typeof cur === "number" && cur >= r[1];
    }
    return '<span class="u-range" data-range="' + esc(key) + '">(' + esc(txt) + ")</span>" +
      (perfect ? '<span class="u-perfect" title="' + esc(c.perfectTitle || "Perfect roll") + '" aria-label="' + esc(c.perfectTitle || "Perfect roll") + '">' + esc(c.perfectMark || "\u2605") + "</span>" : "");
  }
  /* every ranged stat at its max (used by the glow's maxed-mythical hook) */
  function isPerfect(item) {
    var def = defOf(item);
    if (!def || !def.ranges || !item.uniqueRoll) return false;
    for (var k in def.ranges) {
      var r = def.ranges[k], v = item.uniqueRoll[k];
      if (v == null) return false;
      if (Array.isArray(r[0]) ? !(v[0] >= r[0][1] && v[1] >= r[1][1]) : !(v >= r[1])) return false;
    }
    return true;
  }
  function css() {
    if (!root.document || root.document.getElementById("ab-uroll-style")) return;
    var c = cfg(), s = root.document.createElement("style"); s.id = "ab-uroll-style";
    s.textContent = ".detail .u-range{margin-left:5px;color:" + (c.mutedColor || "#9a8f80") + " !important;font-size:.88em;font-weight:400;white-space:nowrap}" +
      ".detail .u-perfect{margin-left:4px;color:" + (c.perfectColor || "#ffd27a") + " !important;font-size:.9em;text-shadow:0 0 6px " + (c.perfectGlow || "rgba(255,190,80,.8)") + "}";
    (root.document.head || root.document.documentElement).appendChild(s);
  }
  root.ABURoll = { floorItem: floorItem, roll: roll, base: base, scaled: scaled, fmt: fmt, mark: mark, isPerfect: isPerfect, defOf: defOf, cfg: cfg };
})(typeof window !== "undefined" ? window : self);
