// Boss-fight sustain: cap on-hit heals and life steal so a Mythical kit can still drop.
(function (root) {
  var log = [], lastAllowed = 0;

  function rules() {
    return (root.ASHBOUND_DATA && ASHBOUND_DATA.sustain) || {
      bossHealPerSec: 0.01,
      bossLeechMul: 0.5,
      window: 1
    };
  }

  function nowT(state) {
    if (state && state.time != null) return state.time;
    if (state && state.t != null) return state.t;
    return 0;
  }

  function fightingBoss(state) {
    var list = state && state.world && state.world.monsters;
    if (!list) return false;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m && m.boss && !m.dead && (m.hp == null || m.hp > 0)) return true;
    }
    return false;
  }

  function prune(t, window) {
    var cut = t - (window || 1);
    var i = 0;
    while (i < log.length && log[i].t < cut) i++;
    if (i) log = log.slice(i);
  }

  function usedSince(t, window) {
    prune(t, window);
    var sum = 0, i;
    for (i = 0; i < log.length; i++) sum += log[i].amount || 0;
    return sum;
  }

  function capFor(state) {
    var sh = state && state.sheet;
    var life = (sh && sh.life) || (state && state.player && state.player.hp) || 0;
    return (rules().bossHealPerSec || 0.01) * life;
  }

  /* r463 N-GlobalHealCut: global multiplier for every non-flask heal (data/sustain.json nonFlaskHealMult). */
  function nonFlaskHealMult() {
    var m = rules().nonFlaskHealMult;
    return (typeof m === "number" && isFinite(m) && m >= 0) ? m : 1;
  }
  function scaleHeal(amount) { return (Number(amount) || 0) * nonFlaskHealMult(); }
  function applyLife(state, amount, opts) {
    opts = opts || {};
    lastAllowed = 0;
    amount = scaleHeal(amount);
    if (amount <= 0 || !state || !state.player) return 0;
    var p = state.player;
    var sh = state.sheet;
    var life = (sh && sh.life) || p.hp || 0;
    var t = nowT(state);
    var vsBoss = fightingBoss(state);
    /* r107 (owner decision): on-kill healing (unique life_on_kill and the affix Life per Kill, both kind "kill") skips the boss
       sustain cap and does not use up its budget. On-hit heals and leech keep the cap. data/sustain.json killSkipsBossCap. */
    var killSkip = opts.kind === "kill" && rules().killSkipsBossCap !== false;
    if (vsBoss && !killSkip) {
      if (opts.kind === "leech") amount *= (rules().bossLeechMul != null ? rules().bossLeechMul : 0.5);
      var window = rules().window || 1;
      var room = Math.max(0, capFor(state) - usedSince(t, window));
      amount = Math.min(amount, room);
    }
    lastAllowed = amount;
    if (amount > 0 && !killSkip) log.push({ t: t, amount: amount, kind: opts.kind || "heal" });
    var before = p.hp || 0;
    p.hp = Math.min(life, before + amount);
    if (before > 0 && root.ABRework && ABRework.onOverheal) {
      var overflow = Math.max(0, amount - Math.max(0, life - before));
      if (overflow > 0) ABRework.onOverheal(state, overflow);
    }
    return p.hp - before;
  }

  function reset() { log = []; }

  /* r107: player-facing note for the boss cap (data/sustain.json display). */
  function disp() { return rules().display || {}; }
  function bossCapNote() {
    var tpl = disp().bossCapNote || "{pct}%/s boss cap";
    var pct = Math.round((rules().bossHealPerSec || 0.04) * 1000) / 10;
    return String(tpl).split("{pct}").join(String(pct));
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  var NOTE_CLS = "ab-boss-cap-note";
  function noteHtml() { return '<span class="' + NOTE_CLS + '" data-boss-cap="1"> (' + esc(bossCapNote()) + ")</span>"; }
  function css() {
    if (!root.document || document.getElementById("ab-sustain-style")) return;
    var st = document.createElement("style"); st.id = "ab-sustain-style";
    st.textContent = "." + NOTE_CLS + "{font-weight:400;opacity:.8;font-size:.9em}";
    document.head.appendChild(st);
  }
  /* Item cards: abModLines (index.html Io) makes the stat lines. Append the note after a Life Stolen per Hit line. */
  /* mods = one affix's mods; base = the original line builder (index.html Io). */
  var HEAL_MOD_KEYS = ["lifeLeech", "lifeRegen", "lifeOnKill"];
  function r2(v) { var x = Math.round(v * 100) / 100; return (v > 0 && x === 0) ? Math.round(v * 10000) / 10000 : x; } /* r466: tiny cut heals keep decimals, never 0 */
  function scaleHealMods(mods) {
    var m = nonFlaskHealMult();
    if (!mods || m === 1 || typeof mods !== "object") return mods;
    var hit = HEAL_MOD_KEYS.some(function (k) { return mods[k] != null; });
    if (!hit) return mods;
    var o = Object.assign({}, mods);
    HEAL_MOD_KEYS.forEach(function (k) {
      var v = o[k];
      if (typeof v === "number") o[k] = r2(v * m);
      else if (Array.isArray(v)) o[k] = v.map(function (x) { return typeof x === "number" ? r2(x * m) : x; });
    });
    return o;
  }
  function modLines(mods, base) {
    mods = scaleHealMods(mods);
    var out = (base || root.abModLines)(mods);
    try {
      var keys = disp().itemModKeys || ["lifeLeech"];
      if (!mods || !Array.isArray(out)) return out;
      var hit = keys.some(function (k) { return mods[k] != null && (Array.isArray(mods[k]) ? mods[k][1] : mods[k]) > 0; });
      if (!hit) return out;
      return out.map(function (l) {
        if (typeof l !== "string" || !/Life Stolen per Hit/.test(l) || l.indexOf(NOTE_CLS) >= 0 || l.indexOf("(" + bossCapNote() + ")") >= 0) return l; /* r332: skip if abModLines already added the plain note */
        /* the card escapes each line (R(i)), so the note is plain text here */
        return l.replace(/\.?$/, "") + " (" + bossCapNote() + ")";
      });
    } catch (e) { return out; }
  }
  function wrapModLines() {
    if (typeof root.abModLines !== "function" || root.abModLines.__sustain) return;
    var orig = root.abModLines;
    var w = function (mods) {
      mods = scaleHealMods(mods);
      var args = Array.prototype.slice.call(arguments); args[0] = mods;
      var out = orig.apply(this, args);
      try {
        var keys = disp().itemModKeys || ["lifeLeech"];
        if (!mods || !Array.isArray(out)) return out;
        var hit = keys.some(function (k) { return mods[k] != null && (Array.isArray(mods[k]) ? mods[k][1] : mods[k]) > 0; });
        if (!hit) return out;
        /* r332: abModLines output is treated as plain text by most callers (Journal > Runewords, socket bench previews,
           rune codex, forge, shrine tips escape each line), so the note is plain text here, as in modLines() above. */
        return out.map(function (l) { return (typeof l === "string" && /Life Stolen per Hit/.test(l) && l.indexOf(NOTE_CLS) < 0 && l.indexOf("(" + bossCapNote() + ")") < 0) ? l + " (" + bossCapNote() + ")" : l; });
      } catch (e) { return out; }
    };
    w.__sustain = true; root.abModLines = w;
  }
  /* Unique life_on_hit (Warm Return) text. */
  function wrapEffects() {
    if (!root.ABEffects || !ABEffects.tooltipHtml || ABEffects.__sustainNote) return;
    ABEffects.__sustainNote = true;
    var orig = ABEffects.tooltipHtml;
    ABEffects.tooltipHtml = function (item) {
      var html = orig.apply(this, arguments) || "";
      try {
        var types = disp().uniqueEffectTypes || ["life_on_hit"];
        var has = false;
        [ABEffects.resolved && ABEffects.resolved(item), ABEffects.resolvedCapstone && ABEffects.resolvedCapstone(item),
          ABEffects.lockedCapstone && ABEffects.lockedCapstone(item)].forEach(function (r) { if (r && r.type && types.indexOf(r.type.id) >= 0) has = true; });
        if (has && html.indexOf(NOTE_CLS) < 0) {
          /* end of the sentence: "Hits restore X% of max life (Y life)." */
          var re = /(Hits restore[^<]*?life\))\.?(?=<|$)/;
          html = re.test(html) ? html.replace(re, "$1" + noteHtml()) : html;
        }
      } catch (e) {}
      return html;
    };
  }
  function installNotes() { css(); wrapModLines(); wrapEffects(); }
  if (root.document) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", installNotes); else installNotes();
    root.addEventListener && root.addEventListener("load", installNotes);
  }

  root.ABSustain = {
    applyLife: applyLife,
    lastAllowed: function () { return lastAllowed; },
    fightingBoss: fightingBoss,
    capFor: capFor,
    used: function (state) { return usedSince(nowT(state), (rules().window || 1)); },
    rules: rules,
    reset: reset,
    bossCapNote: bossCapNote,
    modLines: modLines,
    nonFlaskHealMult: nonFlaskHealMult,
    scaleHeal: scaleHeal,
    scaleHealMods: scaleHealMods
  };
})(typeof window !== "undefined" ? window : globalThis);
