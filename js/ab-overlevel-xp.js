/* r374: over-level campaign kill XP (data/overlevel-xp.json).
   Combat monster levels stay as they are; only XP uses the continuous XP levels here. */
(function (root) {
  "use strict";
  function cfg() { return (root.ASHBOUND_DATA && root.ASHBOUND_DATA.overlevelXp) || null; }
  function active() { var c = cfg(); return !!(c && c.enabled !== false); }
  function world() { return root.ASHBOUND && root.ASHBOUND.state && root.ASHBOUND.state.world; }
  function isRift(kind) {
    var w = world();
    return kind === "rift" || !!(kind !== "town" && w && (w.kind === "rift" || w.id === "rift" || w.riftRun));
  }
  function penalty(gap) {
    var c = cfg();
    if (!c) return 1;
    if (!(gap > c.freeLevels)) return 1;
    var g = Math.floor(gap);
    var v = c.byGap && c.byGap[String(g)];
    return typeof v === "number" ? v : c.floor;
  }
  /* Current zone's act entry and zone entry, if this is a mapped campaign zone. */
  function locate(diff) {
    var c = cfg(), w = world();
    if (!c || !w) return null;
    var acts = c.acts && c.acts[diff || "normal"];
    if (!acts) return null;
    var id = w.zoneId || w.id;
    for (var a in acts) {
      var z = acts[a].zones && acts[a].zones[id];
      if (z) return { act: acts[a], zone: z };
    }
    return null;
  }
  function xpLevel(mon, diff) {
    var ml = Number(mon && mon.mlvl) || 0;
    var loc = locate(diff);
    if (!loc) return ml;
    var z = loc.zone, a = z.mlvl[0], b = z.mlvl[1], lo = z.xpLevel[0], hi = z.xpLevel[1];
    var f = b > a ? (ml - a) / (b - a) : 1;
    f = Math.max(0, Math.min(1, f));
    return Math.round(lo + (hi - lo) * f);
  }
  function diffOf(p) { return (p && p.progress && p.progress.difficulty) || "normal"; }
  function applies(p, kind, maxLevel) {
    var c = cfg();
    if (!active() || !p) return false;
    if (kind === "town") return false;
    if (isRift(kind)) return false;
    if (c.preserveParagon && p.level >= maxLevel) return false;
    return true;
  }
  function info(p, mon, kind, maxLevel) {
    if (!applies(p, kind, maxLevel)) return null;
    var diff = diffOf(p), loc = locate(diff), lvl = xpLevel(mon, diff);
    var gap = (Number(p.level) || 1) - lvl;
    return { xpLevel: lvl, gap: gap, penalty: penalty(gap), align: loc ? loc.act.xpMul : 1 };
  }
  function range(diff) {
    var loc = locate(diff);
    return loc ? loc.zone.xpLevel.slice() : null;
  }
  /* Waypoint label for a campaign zone: the XP levels and the resulting share of full kill XP. */
  function waypoint(p, zone) {
    var c = cfg();
    if (!active() || !p || !zone) return "";
    var diff = diffOf(p), acts = c.acts && c.acts[diff], z = null;
    if (acts) for (var a in acts) if (acts[a].zones && acts[a].zones[zone.id]) z = acts[a].zones[zone.id];
    if (!z) return "";
    if (c.preserveParagon && root.ABProgress && p.level >= root.ABProgress.maxLevel()) return "";
    var lo = z.xpLevel[0], hi = z.xpLevel[1], hero = Number(p.level) || 1;
    var low = Math.round(penalty(hero - lo) * 100), high = Math.round(penalty(hero - hi) * 100);
    return " \xB7 XP level " + (lo === hi ? lo : lo + "–" + hi) + ": " + (low === high ? low : low + "–" + high) + "% XP";
  }
  root.ABOverlevelXp = { active: active, cfg: cfg, penalty: penalty, xpLevel: xpLevel, info: info, range: range, waypoint: waypoint, isRift: isRift };
})(typeof window !== "undefined" ? window : self);
