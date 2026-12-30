/* r405 (N-DamageConversionUnique): Elemental damage conversion uniques & mechanic.
   Items: data/uniques-r405.json (temper_sash belt, turn_treads boots, prism_grips gloves).
   Rules:
   - Each item rolls one of the 6 conversions between fire, cold and lightning at drop time (item.elemConv = { from, to }),
     fixed on that item and persisted in SAVE_VERSION 9 saves.
   - Only one conversion is active at a time (deterministic slot order: belt -> boots -> gloves -> other).
   - Converted damage counts as BOTH source and target elements for the player's own bonuses and triggers (Drowned Furnace,
     The Answer, Glassmere Heart, cold chill, burn tag), each individual bonus applying once.
   - Universal % elemental applies once; if source and target multipliers differ, uses the higher one (never loses damage).
   - Gear flat converted into a spell's native element counts as native (full share); native flat converted away stays native.
   - The converted portion uses the lower of the foe's resistances to the two elements, after penetration; pre-resistance damage is always >= unconverted.
   - Summons (a.minion) are untouched. With no conversion item worn, fast-path returns immediately. */
(function (root) {
  "use strict";

  var PAIRS = [
    ["fire", "cold"], ["fire", "light"],
    ["cold", "fire"], ["cold", "light"],
    ["light", "fire"], ["light", "cold"]
  ];
  var NAMES = { fire: "fire", cold: "cold", light: "lightning" };
  var CAPS = { fire: "Fire", cold: "Cold", light: "Lightning" };
  var HIT_EL = { fire: "fire", cold: "cold", light: "holy" };
  var SLOT_ORDER = ["belt", "boots", "gloves", "weapon", "offhand", "helm", "armor", "ring1", "ring2", "amulet"];
  var IDS = { temper_sash: 1, turn_treads: 1, prism_grips: 1 };
  var bound = false, wrappedFx = false;
  var stats = { hits: 0, crits: 0, temperProcs: 0, strideProcs: 0, prismWards: 0 };

  function D() { return root.ASHBOUND_DATA || {}; }
  function S() { return root.ASHBOUND && ASHBOUND.state; }
  function T_() { return D().tune || root.AB_TUNE || {}; }
  function coreOn() { return T_().damageModel === "core"; }

  function validConv(c) {
    return !!(c && NAMES[c.from] && NAMES[c.to] && c.from !== c.to);
  }

  function rollPair(rng) {
    var r = typeof rng === "function" ? rng() : Math.random();
    var idx = Math.floor(Math.max(0, Math.min(0.999999, r)) * PAIRS.length);
    return { from: PAIRS[idx][0], to: PAIRS[idx][1] };
  }

  function isConvDef(def, item) {
    if (def && def.elemConv) return true;
    var id = item && item.uniqueId;
    return !!(id && IDS[id]);
  }

  function rollOn(item, def, rng) {
    if (!item || !isConvDef(def, item)) return null;
    if (!validConv(item.elemConv)) item.elemConv = rollPair(rng);
    return item.elemConv;
  }

  /* Guaranteed Mythical rewards: one of the two elements is the class's main element. */
  var REWARD_MAIN = { cinder_warden: "fire", bell_chanter: "light", reed_caller: "cold" };
  function rollReward(item, cls, rng) {
    if (!item || !IDS[item.uniqueId]) return null;
    var main = REWARD_MAIN[cls];
    if (!main) return item.elemConv || null;
    var pairs = PAIRS.filter(function (q) { return q[0] === main || q[1] === main; });
    var r = typeof rng === "function" ? rng() : Math.random();
    var q = pairs[Math.floor(Math.max(0, Math.min(0.999999, r)) * pairs.length)];
    item.elemConv = { from: q[0], to: q[1] };
    return item.elemConv;
  }

  function isMythical(item) {
    if (!item) return false;
    if (item.tier === "mythical") return true;
    return !!(root.ABCraft && ABCraft.displayId && ABCraft.displayId(item) === "mythical");
  }

  /* Scan worn equipment in deterministic order; only the first conversion item is active. */
  function active(player) {
    var eq = player && player.equipment;
    if (!eq) return null;
    var seen = {};
    for (var i = 0; i < SLOT_ORDER.length; i++) {
      var sl = SLOT_ORDER[i], it = eq[sl];
      seen[sl] = 1;
      if (!it) continue;
      if (IDS[it.uniqueId] && !validConv(it.elemConv)) rollOn(it);
      if (validConv(it.elemConv)) {
        return { from: it.elemConv.from, to: it.elemConv.to, item: it, slot: sl, mythical: isMythical(it) };
      }
    }
    for (var k in eq) {
      if (seen[k]) continue;
      var it2 = eq[k];
      if (!it2) continue;
      if (IDS[it2.uniqueId] && !validConv(it2.elemConv)) rollOn(it2);
      if (validConv(it2.elemConv)) {
        return { from: it2.elemConv.from, to: it2.elemConv.to, item: it2, slot: k, mythical: isMythical(it2) };
      }
    }
    return null;
  }

  function idlePeer(item, player) {
    if (!item || !player || !player.equipment) return null;
    if (IDS[item.uniqueId] && !validConv(item.elemConv)) rollOn(item);
    if (!validConv(item.elemConv)) return null;
    var worn = false;
    for (var sl in player.equipment) if (player.equipment[sl] === item) { worn = true; break; }
    if (!worn) return null;
    var act = active(player);
    if (!act || act.item === item) return null;
    return act.item;
  }

  /* Spell native element check: gear flat converted into the skill's native element counts as native;
     native flat converted away never drops to the off-element share. */
  function isNativeSpell(pr, el, conv) {
    if (!pr || !el) return true;
    if (pr[el]) return true;
    if (conv && el === conv.from && pr[conv.to]) return true;
    return false;
  }

  function multOf(sh, el) {
    if (!sh) return 0;
    if (el === "fire") return Math.max(0, sh.fireMult || 0);
    if (el === "cold") return Math.max(0, sh.coldMult || 0);
    if (el === "light") return Math.max(0, sh.lightMult || 0);
    return 0;
  }

  /* Compute pre-resistance multiplier upgrade if target element multiplier exceeds source element multiplier.
     Always >= 1 so converting never loses pre-resistance damage and universal % elemental applies once. */
  function upgradeFactor(sh, from, to, coreMeta) {
    var emFrom = multOf(sh, from), emTo = multOf(sh, to);
    if (!(emTo > emFrom)) return 1;
    if (coreMeta && coreMeta.pooled && coreMeta.B > 0) {
      var cap = coreMeta.cap || 100, base = coreMeta.B + (coreMeta.pool || 0);
      var pFrom = Math.min(cap, base + emFrom), pTo = Math.min(cap, base + emTo);
      return pFrom > 0 ? Math.max(1, pTo / pFrom) : 1;
    }
    return (1 + emTo) / (1 + emFrom);
  }

  function capSpec(item) {
    if (!item || !item.uniqueId || !isMythical(item)) return null;
    var dx = D().distinctEffects;
    var spec = dx && dx.capstones && dx.capstones[item.uniqueId];
    if (!spec) return null;
    if (root.ABDistinct && ABDistinct.scaled) return ABDistinct.scaled(spec, item);
    return spec;
  }

  /* Called inside D() after crit & element multipliers, right before resistance.
     vals = { fire: l, cold: m, light: d }. Mutates vals in place and returns conv info or null. */
  function applyInD(e, target, a, vals, ctx) {
    if (!e || !a || a.source !== "player" || ctx.isPlayer || a.minion || (target && target.friendly) || a.kind === "thorns") return null;
    var sh = e.sheet;
    var conv = sh && sh._elemConv;
    if (!conv) return null;
    var from = conv.from, to = conv.to;
    var amt = vals[from] || 0;
    if (!(amt > 0)) return null;

    var pooled = !!(coreOn() && a._core && a._core !== "proc" && !a._coreSpell && a._coreB > 0);
    var fac = upgradeFactor(sh, from, to, pooled ? { pooled: true, B: a._coreB, pool: a._corePool || 0, cap: a._corePoolCap || 100 } : null);
    if (fac !== 1) amt *= fac;

    /* Drowned Furnace (fireCritMult): when converting INTO fire on a crit, apply fireCritMult if higher than critMult.
       (When converting AWAY from fire, fireCritMult already applied to l before applyInD.) */
    if (to === "fire" && ctx.crit && a.fireCritMult) {
      var effFc = ctx.rwCd > 0 ? Math.max(a.fireCritMult, Math.min(ctx.critCap, a.fireCritMult + ctx.rwCd)) : a.fireCritMult;
      if (effFc > ctx.critMult && ctx.critMult > 0) amt *= effFc / ctx.critMult;
    }

    vals[from] = 0;
    vals[to] = (vals[to] || 0) + amt;

    /* Resistance ignore for the converted portion:
       - Drowned Furnace fireResIgnore follows converted fire damage.
       - Prismstitch Grips Mythical capstone ignores pen% of target's converted element resistance. */
    var resIgnoreTo = 0, seamPen = 0;
    if (from === "fire" && a.fireResIgnore > 0) resIgnoreTo += a.fireResIgnore;
    if (conv.mythical && conv.item && conv.item.uniqueId === "prism_grips") {
      var cs = capSpec(conv.item);
      if (cs && cs.pen > 0) { seamPen = cs.pen; resIgnoreTo += cs.pen; }
    }

    stats.hits++;
    if (ctx.crit) stats.crits++;
    return { from: from, to: to, amt: amt, resIgnoreTo: resIgnoreTo, seamPen: seamPen, item: conv.item, mythical: conv.mythical };
  }

  /* Apply conversion to abHitParts() output so skill tooltips / "Hits for" show the converted element and real number. */
  function convertParts(e, def, parts) {
    if (!e || !parts) return parts;
    var sh = e.sheet, conv = sh && sh._elemConv;
    if (!conv) return parts;
    var from = conv.from, to = conv.to;
    var r = parts[from];
    if (!r || !(r[1] > 0)) return parts;

    var fac = 1;
    if (coreOn() && def && def.usesWeapon && root.ABTree && ABTree.coreHitMul && ABTree.alwaysLedger) {
      var al = ABTree.alwaysLedger(e, def);
      var H = ABTree.coreHitMul(e, def, false, al.L);
      fac = upgradeFactor(sh, from, to, { pooled: true, B: H.B, pool: al.L.pool || 0, cap: H.poolCap || 100 });
    } else {
      fac = upgradeFactor(sh, from, to, null);
    }

    var addLo = r[0] * fac, addHi = r[1] * fac;
    parts[from] = [0, 0];
    parts[to] = [(parts[to] ? parts[to][0] : 0) + addLo, (parts[to] ? parts[to][1] : 0) + addHi];
    var ks = ["phys", "fire", "cold", "poison", "light"], t0 = 0, t1 = 0;
    for (var i = 0; i < ks.length; i++) {
      var p = parts[ks[i]];
      if (p) { t0 += p[0] || 0; t1 += p[1] || 0; }
    }
    parts.total = [t0, t1];
    parts._elemConv = { from: from, to: to, converted: true };
    return parts;
  }

  /* Format {from}, {to}, {From}, {To}, {maxPct}, {ward} placeholders for conversion item cards & capstones. */
  function fillText(tpl, item, nums) {
    var c = item && validConv(item.elemConv) ? item.elemConv : null;
    var fromName = c ? NAMES[c.from] : "one element's";
    var toName = c ? NAMES[c.to] : "another element's";
    var FromName = c ? CAPS[c.from] : "Source";
    var ToName = c ? CAPS[c.to] : "Target";
    var out = String(tpl || "")
      .replace(/\{from\}/g, fromName)
      .replace(/\{to\}/g, toName)
      .replace(/\{From\}/g, FromName)
      .replace(/\{To\}/g, ToName);
    if (nums) {
      if (nums.pct != null && nums.max != null && nums.maxPct == null) {
        out = out.replace(/\{maxPct\}/g, String(Math.round(nums.pct * nums.max * 10) / 10));
      }
      if (nums.wardPct != null) {
        var st = S(), life = (st && st.sheet && st.sheet.life) || 0;
        var wardAmt = life > 0 ? Math.round(life * nums.wardPct / 100) : 0;
        out = out.replace(/\{ward\}/g, wardAmt > 0 ? String(wardAmt) : (nums.wardPct + "% life"));
      }
    }
    return out;
  }

  /* Wrap ABEffects.tooltipHtml or ABEffects.resolved so our 3 items render their rolled pair and idle state cleanly. */
  function wrapEffects() {
    if (wrappedFx || !root.ABEffects) return;
    var E = root.ABEffects;
    if (!E.resolved || !E.resolvedCapstone) return;
    wrappedFx = true;

    function patchRes(res, item) {
      if (!res || !item || !IDS[item.uniqueId]) return res;
      if (!validConv(item.elemConv)) rollOn(item);
      var typ = Object.assign({}, res.type);
      typ.text = fillText(typ.text, item, res.nums);
      var out = Object.assign({}, res, { type: typ });
      return out;
    }

    var origRes = E.resolved;
    E.resolved = function (item) {
      return patchRes(origRes.apply(this, arguments), item);
    };
    var origCap = E.resolvedCapstone;
    E.resolvedCapstone = function (item) {
      return patchRes(origCap.apply(this, arguments), item);
    };
    if (E.lockedCapstone) {
      var origLock = E.lockedCapstone;
      E.lockedCapstone = function (item) {
        return patchRes(origLock.apply(this, arguments), item);
      };
    }
    if (E.tooltipHtml) {
      var origTip = E.tooltipHtml;
      E.tooltipHtml = function (item) {
        var html = origTip.apply(this, arguments);
        if (!html || !item || !IDS[item.uniqueId]) return html;
        var st = S(), peer = st && st.player ? idlePeer(item, st.player) : null;
        if (peer && html.indexOf("data-fx-idle") < 0) {
          var note = ' <span class="unique-sig-idle" data-fx-idle="1">Not active: only one conversion works at a time (' + String(peer.name || "another item").replace(/[<>&"]/g, "") + ' is active).</span>';
          html = html.replace(/(<div class="unique-sig[^"]*"[^>]*>)([\s\S]*?)(<\/div>)/, function (m, a, b, c) {
            return a.replace(/class="(unique-sig[^"]*)"/, 'class="$1 is-idle"') + b + note + c;
          });
        }
        return html;
      };
    }
  }

  /* Mythical capstone triggers on combat:hit (no ICDs, no attack-speed penalties). */
  function onHit(ev) {
    if (!ev || ev.source !== "player" || ev.minion || !(ev.convAmt > 0)) return;
    var s = ev.state || S();
    if (!s || !s.player || !s.sheet || !s.sheet._elemConv) return;
    var conv = s.sheet._elemConv;
    if (!conv.mythical || !conv.item) return;
    var id = conv.item.uniqueId, cs = capSpec(conv.item);
    if (!cs) return;
    var p = s.player;
    p.buffs = p.buffs || [];

    if (id === "temper_sash") {
      var maxS = cs.max || 5, pct = cs.pct || 4, dur = cs.dur || 4;
      var b = p.buffs.find(function (x) { return x.id === "r405_temper_flow"; });
      var nextS = Math.min(maxS, (b ? (b.stacks || 1) : 0) + 1);
      if (!b) {
        b = { id: "r405_temper_flow", name: cs.name || "Tempered Flow", remaining: dur, stacks: nextS, mods: { elementalDamagePercent: Math.round(nextS * pct * 10) / 10 } };
        p.buffs.push(b);
      } else {
        b.stacks = nextS;
        b.remaining = dur;
        b.mods = { elementalDamagePercent: Math.round(nextS * pct * 10) / 10 };
      }
      stats.temperProcs++;
      if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc();
    } else if (id === "turn_treads" && ev.crit) {
      var durT = cs.dur || 4, ms = cs.ms || 12, as = cs.as || 10;
      p.buffs = p.buffs.filter(function (x) { return x.id !== "r405_turn_stride"; });
      p.buffs.push({ id: "r405_turn_stride", name: cs.name || "Refracted Stride", remaining: durT, mods: { moveSpeed: ms, attackSpeed: as, castSpeed: as } });
      stats.strideProcs++;
      if (root.ASHBOUND && ASHBOUND.recalc) ASHBOUND.recalc();
    } else if (id === "prism_grips" && ev.crit) {
      var durP = cs.dur || 3, wp = cs.wardPct || 6, life = (s.sheet && s.sheet.life) || p.maxHp || 100;
      var amt = Math.round(life * wp / 100);
      if (amt > 0) {
        var bw = p.buffs.find(function (x) { return x.id === "r405_prism_ward"; });
        if (!bw) {
          bw = { id: "r405_prism_ward", name: cs.name || "Split Seam", remaining: durP, mods: {}, absorb: amt, absorbMax: amt };
          p.buffs.push(bw);
        } else {
          bw.absorb = Math.max(bw.absorb || 0, amt);
          bw.absorbMax = Math.max(bw.absorbMax || 0, amt);
          bw.remaining = durP;
        }
        stats.prismWards++;
      }
    }
  }

  function bind() {
    wrapEffects();
    if (bound || !root.ABBus || !ABBus.on) return;
    bound = true;
    ABBus.on("combat:hit", onHit);
  }

  /* Helper to check if a combat:hit event counts as an element (post-conversion OR pre-conversion). */
  function hasElem(ev, el) {
    if (!ev) return false;
    if (ev.element === el) return true;
    return !!(ev.convElems && ev.convElems[el]);
  }

  root.ABElemConv = {
    PAIRS: PAIRS,
    NAMES: NAMES,
    CAPS: CAPS,
    HIT_EL: HIT_EL,
    IDS: IDS,
    validConv: validConv,
    rollPair: rollPair,
    rollOn: rollOn,
    rollReward: rollReward,
    active: active,
    idlePeer: idlePeer,
    isNativeSpell: isNativeSpell,
    upgradeFactor: upgradeFactor,
    applyInD: applyInD,
    convertParts: convertParts,
    fillText: fillText,
    hasElem: hasElem,
    bind: bind,
    stats: stats
  };

  if (root.setTimeout) {
    var tries = 0;
    (function poll() {
      bind();
      if ((!bound || !wrappedFx) && tries++ < 80) root.setTimeout(poll, 50);
    })();
  }
})(typeof window !== "undefined" ? window : self);
