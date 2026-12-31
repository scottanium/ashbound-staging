/* r439: Cinder Warden boss tool, "Answered Steel" on Anvil Bash.
   Each boss wind-up (telegraph) that lands without hitting you counts as dodged and gives 1 Answered stack
   (up to params.r439.maxStacks, lasting params.r439.sec seconds; a new dodge refreshes the time).
   Anvil Bash spends every Answered stack: +params.r439.pctPerStack% damage to bosses per stack spent.
   Numbers live on Anvil Bash in data/skilltrees-warden.json (params.r439) and are printed in its tooltip.
   No internal cooldown: every dodged wind-up counts. */
(function (root) {
  "use strict";
  const T = root.ABTree; if (!T || T.__r439) return;
  T.__r439 = true;
  const DEF = { pctPerStack: 220, maxStacks: 3, sec: 6 };
  function cfg() {
    try {
      const D = root.ASHBOUND_DATA || {}, by = D.skillTreesByClass || {};
      for (const c of Object.keys(by)) for (const t of by[c].trees || []) for (const n of t.nodes || []) {
        const sk = n && n.skill; if (sk && typeof sk === "object" && sk.id === "anvil_bash" && sk.params && sk.params.r439) return Object.assign({}, DEF, sk.params.r439);
      }
      for (const d of D.skills || []) if (d && d.id === "anvil_bash" && d.params && d.params.r439) return Object.assign({}, DEF, d.params.r439);
    } catch (e) {}
    return DEF;
  }
  const stats = { dodged: 0, hit: 0, spent: 0, boosted: 0 };
  root.ABR439 = { stats, cfg, ironCfg: () => ironCfg(), stacks: (p) => live(p) };
  const isBoss = (m) => !!(m && (m.boss || m.rank === "boss"));
  function live(p) { if (!p || !p._r439) return 0; const s = root.ASHBOUND && root.ASHBOUND.state; const now = s ? s.time : 0; return p._r439.until > now ? p._r439.n : 0; }
  function inside(a, t) {
    const pr = a.radius || 0.34, d = Math.hypot(a.x - t.x, a.y - t.y);
    if (t.type === "circle") return d <= t.radius + pr;
    if (t.type === "cone") { if (d > t.range + pr) return false; let r = Math.atan2(a.y - t.y, a.x - t.x) - t.angle; while (r > Math.PI) r -= 2 * Math.PI; while (r < -Math.PI) r += 2 * Math.PI; return Math.abs(r) <= t.cone / 2; }
    if (t.type === "line") { const ca = Math.cos(t.angle || 0), sa = Math.sin(t.angle || 0), dx = a.x - t.x, dy = a.y - t.y, al = dx * ca + dy * sa, pe = Math.abs(-dx * sa + dy * ca); return al >= -pr && al <= (t.len || 4) + pr && pe <= (t.width || 1) / 2 + pr; }
    if (t.type === "ring") { if (root.ABBossPhases && ABBossPhases.hitRing) return !!ABBossPhases.hitRing(a, t); const rin = t.innerRadius || 0, rout = t.radius || 3.5; return !(d + pr < rin || d - pr > rout); }
    return false;
  }
  function onImpact(st, t) {
    try {
      if (!st || !t || !st.player) return;
      if (!(t.boss || (t.src && t.src.boss))) return;
      const p = st.player; if (p.classId !== "cinder_warden" || p.dead || p.hp <= 0) return;
      const hit = inside(p, t) && !(p.iframes > 0);
      if (hit) { stats.hit++; return; }
      const C = cfg(), now = st.time || 0;
      const cur = live(p);
      p._r439 = { n: Math.min(C.maxStacks, cur + 1), until: now + C.sec };
      stats.dodged++;
    } catch (e) {}
  }
  function wrapImpact() {
    const B = root.ABBossPhases; if (!B || typeof B.onTelegraphImpact !== "function" || B.__r439Impact === B.onTelegraphImpact) return;
    const orig = B.onTelegraphImpact;
    const w = function (st, t) { const r = orig.apply(this, arguments); onImpact(st, t); return r; };
    w.__r439 = true; B.onTelegraphImpact = w; B.__r439Impact = w;
  }
  /* r440: Iron Call bonus against bosses only. Spending Answered stacks with Anvil Bash tempers Iron Call for sec seconds. No internal cooldown. */
  const IRON_DEF = { bossPct: 150, temperedPct: 350, sec: 5 };
  function ironCfg() {
    try {
      const d = T.tools && T.tools.skillDef && T.tools.skillDef("iron_call");
      if (d && d.params && d.params.r440) return Object.assign({}, IRON_DEF, d.params.r440);
    } catch (e) {}
    return IRON_DEF;
  }
  const KEYS = ["phys", "fire", "cold", "light", "poison", "holy", "magic"];
  function wrapDamage() {
    if (typeof T.preDamage !== "function" || T.__r439Pre === T.preDamage) return;
    const inner = T.preDamage;
    const w = function (e, target, a) {
      const r = inner.apply(this, arguments);
      try {
        if (!e || !e.player || !a || a.source !== "player" || !isBoss(target)) return r;
        const p = e.player; if (p.classId !== "cinder_warden") return r;
        const sid = a.skill || T.curSkill;
        if (sid === "iron_call") { /* r440: Iron Call vs bosses */
          if (a._r440 || a.kind === "thorns" || a.kind === "dot" || a.kind === "effect" || a.minion || a.ttpc || a._derived || a._core === "proc" || a.tag === "splash" || a.tag === "execute" || a.tag === "sigburst") return r;
          a._r440 = 1;
          const C = ironCfg(), now = e.time || 0;
          const tempered = !!(p._r440 && p._r440 > now);
          const pct = tempered ? C.temperedPct : C.bossPct;
          if (pct > 0) { const k = 1 + pct / 100; for (const f of KEYS) if (typeof a[f] === "number") a[f] *= k; stats.ironHits = (stats.ironHits || 0) + 1; if (tempered) stats.ironTempered = (stats.ironTempered || 0) + 1; }
          return r;
        }
        if (sid !== "anvil_bash") return r;
        if (a.kind === "thorns" || a.kind === "dot" || a.minion || a._r439) return r;
        a._r439 = 1; /* one bonus per hit packet, even if preDamage runs twice on it */
        const now = e.time || 0;
        let n;
        const cur = live(p);
        if (cur > 0) { n = cur; p._r439cast = { t: now, n }; p._r439 = null; stats.spent += n; }
        else if (!p._r439 && p._r439cast && p._r439cast.n > 0 && now - p._r439cast.t < 0.05) n = p._r439cast.n; /* same cast, another boss */
        else n = 0;
        if (n > 0) { p._r440 = (e.time || 0) + ironCfg().sec; const k = 1 + cfg().pctPerStack * n / 100; for (const f of KEYS) if (typeof a[f] === "number") a[f] *= k; stats.boosted++; }
      } catch (err) {}
      return r;
    };
    w.__r439 = true; T.preDamage = w; T.__r439Pre = w;
  }
  function install() { wrapImpact(); wrapDamage(); }
  install();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install);
  root.addEventListener && root.addEventListener("load", install);
  setInterval(install, 1000);
})(typeof window !== "undefined" ? window : self);
