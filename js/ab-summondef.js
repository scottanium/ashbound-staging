/* r330 TTPC-330 N-CallerMeleeSummonT100Survivability (Scott Dec 22 t2111u / t2134u): Rift guard for Reed Caller melee servants.
   Problem: a T100 Rift monster hit is ~27,000 while a Glassling has ~800 life, so every melee servant is one-shot and a pack
   wipes them as fast as they are summoned. Fix (all values in data/summon-defense.json, printed on the summon tooltips):
     1. Rift damage reduction for melee servants, 0% at dr.tierStart rising to dr.maxPct at dr.tierFull.
     2. Per-hit cap: one hit removes at most hitCap.pctOfMaxLife % of the servant's max life.
     3. Per-second cap: all hits inside perSecondCap.windowSec together remove at most perSecondCap.pctOfMaxLife % of max life.
     4. Regen: regen.pctPerSec % of max life per second after regen.delayAfterHitSec s without being hit.
   Melee = minionId in meleeIds (or any future non-ranged, non-hireling combat servant). Ranged Salt Wisps, Resonance Chime and
   hirelings are untouched. Only active in Rifts (world.kind === 'rift') at tier >= minTier. */
(function (root) {
  "use strict";
  var stats = { hits: 0, cappedHit: 0, cappedSec: 0, reduced: 0, regen: 0 };
  function cfg() { return ((root.ASHBOUND_DATA || {}).summonDefense) || {}; }
  function on() { var c = cfg(); return c.enabled !== false && !!c.hitCap; }
  function isMelee(t) {
    if (!t || !t.friendly || !t.minionId || t.hireling || t._abNonCombat) return false;
    var ids = cfg().meleeIds || ["glassling", "lantern_keeper"];
    if (ids.indexOf(t.minionId) >= 0) return true;
    return !t.ranged && t.minionId !== "salt_wisp" && t.minionId !== "resonance_chime";
  }
  function tierOf(e) {
    var w = e && e.world; if (!w) return 0;
    var c = cfg();
    if (c.riftOnly !== false && w.kind !== "rift") return 0;
    var tier = +w.riftTier || 0;
    return tier >= (c.minTier || 1) ? tier : 0;
  }
  function drPct(tier) {
    var d = cfg().dr || {}, a = d.tierStart != null ? d.tierStart : 30, b = d.tierFull || 100, m = d.maxPct || 0;
    if (tier <= a) return 0;
    if (b <= a) return m;
    return m * Math.min(1, (tier - a) / (b - a));
  }
  function now(e) { return (e && typeof e.time === "number") ? e.time : 0; }
  // Called from dealDamage for a friendly target, after the TTPC-293 servant defense. parts = [phys, fire, cold, light]; returns the new total.
  function mitigate(e, t, parts, kind) {
    var u = parts[0] + parts[1] + parts[2] + parts[3];
    if (!on() || !(u > 0) || !isMelee(t)) return u;
    var tier = tierOf(e); if (!tier) return u;
    var c = cfg(), maxHp = t.maxHp || t.hp || 1, i;
    stats.hits++;
    var dr = drPct(tier) / 100;
    if (dr > 0) { for (i = 0; i < 4; i++) parts[i] *= 1 - dr; u *= 1 - dr; stats.reduced++; }
    var hc = c.hitCap || {};
    var capHit = maxHp * ((hc.pctOfMaxLife != null ? hc.pctOfMaxLife : 100) / 100);
    if (u > capHit) { var k = capHit / u; for (i = 0; i < 4; i++) parts[i] *= k; u = capHit; stats.cappedHit++; }
    var ps = c.perSecondCap || {}, win = ps.windowSec || 1, capSec = maxHp * ((ps.pctOfMaxLife != null ? ps.pctOfMaxLife : 100) / 100);
    var tm = now(e);
    if (t._sdWinT == null || tm - t._sdWinT >= win || tm < t._sdWinT) { t._sdWinT = tm; t._sdWinDmg = 0; }
    var left = Math.max(0, capSec - (t._sdWinDmg || 0));
    if (u > left) { var k2 = u > 0 ? left / u : 0; for (i = 0; i < 4; i++) parts[i] *= k2; u = left; stats.cappedSec++; }
    t._sdWinDmg = (t._sdWinDmg || 0) + u;
    if (u > 0) t._sdLastHitT = tm;
    return u;
  }
  // Called once per frame from the servant update. dt seconds.
  function tick(e, dt) {
    if (!on()) return;
    var w = e && e.world; if (!w || !w.friends) return;
    if (!tierOf(e)) return;
    var rg = cfg().regen || {}, pct = rg.pctPerSec || 0, delay = rg.delayAfterHitSec != null ? rg.delayAfterHitSec : 2;
    if (!(pct > 0)) return;
    var tm = now(e);
    for (var i = 0; i < w.friends.length; i++) {
      var f = w.friends[i];
      if (!f || f.dead || !(f.hp > 0) || !isMelee(f) || f.hp >= f.maxHp) continue;
      if (f._sdLastHitT != null && tm >= f._sdLastHitT && tm - f._sdLastHitT < delay) continue;
      var add = f.maxHp * pct / 100 * dt;
      f.hp = Math.min(f.maxHp, f.hp + add); stats.regen += add;
    }
  }
  // Tooltip line for a summon skill (null when the skill's servant is not a guarded melee servant).
  function tipLine(skillId, minionId) {
    if (!on()) return null;
    var c = cfg();
    var mid = minionId;
    if (!mid) { if (skillId === "glassling") mid = "glassling"; else if (skillId === "lantern_pact") mid = "lantern_keeper"; }
    if (!mid || !isMelee({ friendly: true, minionId: mid })) return null;
    var d = c.dr || {}, hc = c.hitCap || {}, ps = c.perSecondCap || {}, rg = c.regen || {};
    var r1 = function (x) { return String(Math.round((+x || 0) * 10) / 10); };
    var ex = [70, 85, 100].map(function (t) { return "T" + t + " " + r1(drPct(t)) + "%"; }).join(", ");
    return "Rift guard (melee servants): in Rifts they take up to " + r1(d.maxPct || 0) + "% less damage (" + ex + "), no single hit removes more than "
      + r1(hc.pctOfMaxLife) + "% of their life, all hits within " + r1(ps.windowSec || 1) + "s together remove at most " + r1(ps.pctOfMaxLife)
      + "% of their life, and they recover " + r1(rg.pctPerSec || 0) + "% life per second after " + r1(rg.delayAfterHitSec != null ? rg.delayAfterHitSec : 2) + "s without being hit.";
  }
  root.ABSummonDef = { mitigate: mitigate, tick: tick, tipLine: tipLine, isMelee: isMelee, drPct: drPct, cfg: cfg, stats: stats };
})(typeof window !== "undefined" ? window : globalThis);
