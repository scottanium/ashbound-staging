/* r448 (Scott t2484u): Distiller's Patchcoat, Bandolier of Steeping Bile and Lid of the Healing Still.
   Data: data/uniques-r448.json, data/distinct-effects.json. No internal cooldowns. */
(function (root) {
  "use strict";
  var A = "distillers_patchcoat", B = "steeping_bile_bandolier", C = "healing_still_lid";
  var stats = { flasks: 0, flaskDamage: 0, flaskHeal: 0, thorns: 0, thornDamage: 0, poisonHeal: 0 };
  function worn(p, id) {
    if (!p || !p.equipment || !root.ABDistinct) return null;
    var it = Object.keys(p.equipment).map(function (k) { return p.equipment[k]; }).find(function (x) { return x && x.uniqueId === id && x.identified !== false; });
    if (!it) return null;
    if (root.ABWear && ABWear.active && !ABWear.active(it)) return null;
    var D = root.ABDistinct, d = D.effDef(id), a = D.awDef(id), stage = 0, out = {};
    if (!d) return null;
    if (a && it.awaken && root.ABAwaken && ABAwaken.active) stage = ABAwaken.active(it) || 0;
    [1, 2, 3, 5].forEach(function (k) {
      var s = a && a["s" + k];
      if (s && stage >= k) out["s" + k] = D.scaled(s, it, 1);
    });
    return { item: it, n: D.scaled(d, it), a: out };
  }
  function any(p) {
    if (!p || !p.equipment) return false;
    for (var k in p.equipment) { var it = p.equipment[k]; if (it && (it.uniqueId === A || it.uniqueId === B || it.uniqueId === C)) return true; }
    return false;
  }
  function live(s) { return !!(s && s.player && !s.player.dead && s.player.hp > 0); }
  function alive(m) { return !!(m && !m.dead && m.hp > 0 && !m.friendly); }
  function foes(s, r) {
    var p = s.player;
    return ((s.world && s.world.monsters) || []).filter(function (m) { return alive(m) && Math.hypot(m.x - p.x, m.y - p.y) <= r + (m.radius || .3); });
  }
  function heal(s, amt) {
    if (!live(s) || !(amt > 0)) return 0;
    amt = amt * (root.ABSustain && ABSustain.nonFlaskHealMult ? ABSustain.nonFlaskHealMult() : 1); /* r463 N-GlobalHealCut */
    var p = s.player, before = p.hp;
    p.hp = Math.max(before, Math.min(s.sheet.life || before, before + amt));
    return p.hp - before;
  }
  function damage(s, m, amt, tag) {
    if (!alive(m) || !(amt > 0) || !root.ABEffects || !ABEffects.applyHit) return 0;
    var before = m.hp, em = (s.sheet && s.sheet.poisonMult) || 0;
    // Poison otherwise becomes damage over time; these effects deal their Poison damage immediately.
    ABEffects.applyHit(s, m, { kind: "effect", source: "player", canMiss: false, canCrit: false,
      canLeech: false, tag: tag, _rwExact: true, _rwOwn: true, _directPoison: true, poison: amt / (1 + em) });
    return Math.max(0, before - Math.max(0, m.hp));
  }
  function owns(id) { return id === A || id === B || id === C; }
  /* r450 N-PoisonFreeze: Mending Splash damage can make a Thorned enemy hit you back, which can splash again.
     Limit only that re-entry within one damage event; separate hits are never limited (no cooldown). */
  var lostDepth = 0;
  function lost(s, amount) {
    if (lostDepth >= 6) { stats.guardBlocked = (stats.guardBlocked || 0) + 1; return; }
    lostDepth++;
    try { lostInner(s, amount); } finally { lostDepth--; }
  }
  function lostInner(s, amount) {
    if (!live(s) || !(amount > 0) || !any(s.player)) return;
    var w = worn(s.player, A); if (!w) return;
    var p = s.player, L = s.sheet.life || 0; if (!(L > 0)) return;
    var threshold = w.a.s3 ? w.a.s3.lossPct : w.n.lossPct;
    var ac = (p._r448Loss || 0) + amount / L * 100;
    var splashGuard = 0;
    while (threshold > 0 && ac + 1e-9 >= threshold && live(s) && splashGuard++ < 1000) {
      ac = Math.max(0, ac - threshold);
      L = s.sheet.life || L;
      var radius = w.n.radius + (w.a.s1 ? w.a.s1.radiusAdd : 0);
      var low = w.a.s2 && p.hp < L * w.a.s2.below / 100;
      var targets = foes(s, radius);
      stats.flasks++;
      targets.forEach(function (m) { stats.flaskDamage += damage(s, m, L * w.n.pct / 100, w.n.name); });
      var hp = w.n.healPct + (low ? w.a.s2.healPct : 0);
      if (w.a.s5) hp += w.a.s5.healPct * Math.min(w.a.s5.maxFoes, targets.length);
      stats.flaskHeal += heal(s, L * hp / 100);
      if (root.ABDistinct && ABDistinct._h) ABDistinct._h.flash(s, p.x, p.y, w.n.flash, radius);
    }
    p._r448Loss = ac;
  }
  function struck(s, a, amount) {
    if (!live(s) || !any(s.player) || !a) return;
    var m = a.sourceRef;
    if (!alive(m) || a.source === "player" || !(a.kind === "attack" || a.kind === "spell")) return;
    var w = worn(s.player, B); if (!w) return;
    var L = s.sheet.life || 0, pct = w.n.pct;
    if (w.a.s2 && ((m.poison && m.poison.t > 0) || (m._abPs && m._abPs.length))) pct += w.a.s2.pct;
    var amt = L * pct / 100;
    if (w.a.s3) amt += Math.max(0, amount || 0) * w.a.s3.pct / 100;
    var strong = m.boss || m.elite || m.rank === "boss" || m.rank === "elite" || m.rank === "champion";
    stats.thorns++;
    stats.thornDamage += damage(s, m, amt, w.n.name);
    if (w.a.s1) foes(s, w.a.s1.radius).forEach(function (q) {
      if (q !== m) stats.thornDamage += damage(s, q, L * w.a.s1.splashPct / 100, w.n.name);
    });
    if (w.a.s5 && strong) heal(s, L * w.a.s5.healPct / 100);
  }
  function dot(s, m, dealt) {
    if (!live(s) || !m || !(dealt > 0) || !any(s.player)) return;
    var w = worn(s.player, C); if (!w) return;
    var p = s.player, L = s.sheet.life || 0, pct = w.n.leechPct;
    if (w.a.s1 && Math.hypot(m.x - p.x, m.y - p.y) <= w.a.s1.radius + (m.radius || .3)) pct += w.a.s1.leechPct;
    if (w.a.s2 && (m.boss || m.elite || m.rank === "boss" || m.rank === "elite" || m.rank === "champion")) pct += w.a.s2.leechPct;
    if (w.a.s5 && p.hp < L * w.a.s5.below / 100) pct += w.a.s5.leechPct;
    stats.poisonHeal += heal(s, dealt * pct / 100);
  }
  function cast(s, id) {
    if (id !== "antidote" || !live(s) || !any(s.player)) return;
    var w = worn(s.player, C);
    if (w && w.a.s3) heal(s, (s.sheet.life || 0) * w.a.s3.healPct / 100);
  }
  root.ABR448 = { worn: worn, owns: owns, lost: lost, struck: struck, dot: dot, cast: cast, stats: stats };
})(typeof window !== "undefined" ? window : globalThis);
