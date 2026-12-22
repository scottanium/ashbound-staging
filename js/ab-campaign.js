/* v94b Meaningful Campaign & Side Quest Expansion (TTPC-168):
   8 new Act 1-4 side quests (2 per Act, one for each of the 8 previously questless town NPCs:
   Pell, Lye, Nim, Lute, Hest, Sile, Nell, Ive) alongside the 4 existing merchant side quests.
   - Named-elite bounties tied to real zones & content.json namedSpawns (with auto-discovery if slain before talking).
   - Difficulty-gated slot-targeted gear, tier-gated runes & gems, crafting caches (never mythic_ember),
     and per-difficulty permanent milestones (+Skill Point, +Stat Points, +All Resistances, +Max Life).
   - Per-difficulty independence via player.progress.sides + ABDiffCamp (normal / kindled / whiteash).
   - Fill-missing migration on SAVE_VERSION 9 (player.questBoons, player.progress.sides). */
(function (root) {
  "use strict";

  var RANKS = ["common", "magic", "rare", "elite", "epic", "legendary", "fabled", "mythical"];
  var DIFF_NAMES = { normal: "Banked Fire", kindled: "Kindled", whiteash: "White Ash" };
  var DIFF_ADD = { normal: 0, kindled: 5, whiteash: 10 };
  var DIFF_MUL = { normal: 1, kindled: 1.5, whiteash: 2 };
  var SLOT_LABELS = { weapon: "Weapon", offhand: "Off-hand", helm: "Helm", armor: "Armor", gloves: "Gloves", boots: "Boots", belt: "Belt", ring: "Ring", amulet: "Amulet" };
  var RAR_LABELS = { common: "Common", magic: "Magic", rare: "Rare", elite: "Elite", epic: "Epic", legendary: "Legendary", fabled: "Fabled", mythical: "Mythical" };
  var MAT_LABELS = { ember_dust: "Ember Dust", cinder_glass: "Cinder Glass", ichor_shard: "Ichor Shard", rank_stone_1: "Rank Stone I", rank_stone_2: "Rank Stone II", rank_stone_3: "Rank Stone III" };
  var TOWN_NAMES = { hearthveil: "Hearthveil", brinehollow: "Brinehollow", vesper_orchard: "Vesper Orchard", ashgate: "Ashgate" };
  var NPC_TOWN = { senn: "hearthveil", lye: "hearthveil", pell: "hearthveil", brin: "brinehollow", lute: "brinehollow", nim: "brinehollow", vetch: "vesper_orchard", sile: "vesper_orchard", hest: "vesper_orchard", rook: "ashgate", ive: "ashgate", nell: "ashgate" };
  var NPC_NAMES = { senn: "Senn", lye: "Lye", pell: "Pell", brin: "Brin", lute: "Lute", nim: "Nim", vetch: "Vetch", sile: "Sile", hest: "Hest", rook: "Rook", ive: "Ive", nell: "Nell" };

  var filter = "all";
  var cssDone = false;
  var clickBound = false;
  var lastRenderFn = null;

  function D() { return root.ASHBOUND_DATA || {}; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function diffOf(p) {
    var d = p && p.progress && p.progress.difficulty;
    return d === "kindled" || d === "whiteash" ? d : "normal";
  }
  function quests() {
    var n = D().npcLines;
    return (n && Array.isArray(n.quests)) ? n.quests : [];
  }
  function zones() {
    return D().zones || (D().content && D().content.zones) || [];
  }
  function zoneOf(id) {
    var zs = zones();
    for (var i = 0; i < zs.length; i++) if (zs[i] && zs[i].id === id) return zs[i];
    return null;
  }
  function actOfQuest(q) {
    if (!q) return 1;
    if (q.act != null) return q.act | 0;
    if (q.need) {
      if (q.need.boss === true || q.need.boss === "veyra") return 1;
      if (q.need.boss === "morra") return 2;
      if (q.need.boss === "sallow") return 3;
      if (q.need.boss === "mael") return 4;
      if (q.need.waypoint) { var zw = zoneOf(q.need.waypoint); if (zw && zw.act) return zw.act | 0; }
    }
    if (q.zone) { var z = zoneOf(q.zone); if (z && z.act) return z.act | 0; }
    return 1;
  }
  function sideState(p, q) {
    p.progress = p.progress || {};
    var s = p.progress.sides || (p.progress.sides = {});
    if (!s[q.id]) s[q.id] = { step: 0, kills: 0 };
    return s[q.id];
  }
  function ensureBoons(p) {
    if (!p) return { allres: 0, life: 0 };
    if (!p.questBoons || typeof p.questBoons !== "object") p.questBoons = { allres: 0, life: 0 };
    if (typeof p.questBoons.allres !== "number" || !isFinite(p.questBoons.allres)) p.questBoons.allres = 0;
    if (typeof p.questBoons.life !== "number" || !isFinite(p.questBoons.life)) p.questBoons.life = 0;
    return p.questBoons;
  }

  /* Strict v94a difficulty rarity ceiling for side quests:
     - Normal: Acts 1-3 max Epic, Act 4 max Legendary (legendaryMinAct: 4; fabled/mythical forbidden)
     - Kindled: Acts 1-2 max Legendary, Acts 3-4 max Fabled (fabledMinAct: 3; mythical forbidden)
     - White Ash: Acts 1-4 max Fabled (mythical reserved for Rifts, raid boss, side areas, Act 4 Mael) */
  function maxRarity(diff, act) {
    var d = diff === "kindled" || diff === "whiteash" ? diff : "normal";
    var a = act | 0 || 1;
    if (d === "normal") return a >= 4 ? "legendary" : "epic";
    if (d === "kindled") return a >= 3 ? "fabled" : "legendary";
    return "fabled";
  }
  function legalRarity(diff, act, want) {
    var maxId = maxRarity(diff, act);
    var wIdx = RANKS.indexOf(want);
    var mIdx = RANKS.indexOf(maxId);
    if (wIdx < 0) wIdx = RANKS.indexOf("rare");
    return RANKS[Math.min(wIdx, mIdx)];
  }
  function rewardMlvl(q, diff) {
    var z = zoneOf(q.zone);
    var base = (z && Array.isArray(z.mlvl) && z.mlvl.length) ? z.mlvl[z.mlvl.length - 1] : (actOfQuest(q) * 12);
    return Math.max(1, base + (DIFF_ADD[diff] || 0));
  }
  function pickRune(band, mlvl, runes, rng) {
    var all = Array.isArray(runes) ? runes : (D().runes || []);
    var BF = ((((D().power || {}).runewords) || {}).bandDropFrom) || { low: 1, mid: 24, high: 42 };
    var legal = all.filter(function (r) { return r && mlvl >= (r.dropMinMlvl || 1) && (!r.dropBands || mlvl >= (BF[r.tierBand || "low"] != null ? BF[r.tierBand || "low"] : 1)); }); /* v94b: new flat runes follow their band gate */
    if (!legal.length) legal = all.slice(0, 1);
    var banded = band ? legal.filter(function (r) { return r.tierBand === band; }) : legal;
    var pool = banded.length ? banded : legal;
    var rfn = typeof rng === "function" ? rng : Math.random;
    return pool[Math.min(pool.length - 1, Math.floor(rfn() * pool.length))] || null;
  }

  function applyBoons(p, mods) {
    if (!p || !mods || !p.questBoons) return mods;
    var b = p.questBoons;
    if (b.allres) mods.allres = (mods.allres || 0) + b.allres;
    if (b.life) mods.life = (mods.life || 0) + b.life;
    return mods;
  }

  function talk(p, npcId, helpers) {
    var q = quests().find(function (x) { return x && x.npc === npcId; });
    if (!q || !p) return null;
    var st = sideState(p, q);
    var greetIdx = helpers && helpers.greetMap ? helpers.greetMap[npcId] : null;
    p.talk = p.talk || {};
    if (greetIdx && st.step === 0 && !p.talk["greet" + greetIdx]) {
      p.talk["greet" + greetIdx] = 1;
      return helpers.greetLine ? helpers.greetLine(p.classId, greetIdx) : null;
    }
    if (st.step === 0) {
      st.step = 1;
      return q.offer;
    }
    if (st.step === 1) {
      if ((st.kills || 0) < (q.need || 1)) {
        return String(q.waiting || "").replace("{n}", String(st.kills || 0));
      }
      st.step = 2;
      return q.thanks;
    }
    return null;
  }

  function giveItem(state, item, helpers) {
    if (!item || !state || !state.player) return;
    item.identified = true;
    var placed = helpers.putInv ? helpers.putInv(state.player.inventory, item) : false;
    if (!placed && helpers.dropGround) helpers.dropGround(state, state.player.x, state.player.y, item);
  }

  function pay(state, npcId, helpers) {
    if (!state || !state.player) return null;
    var q = quests().find(function (x) { return x && x.npc === npcId; });
    if (!q) return null;
    var p = state.player;
    var st = sideState(p, q);
    if (st.step !== 2 || st.paid) return null;
    st.paid = true;

    /* Legacy 4 merchant side quests: guaranteed named unique */
    if (q.reward && !q.rewards) {
      var uItem = helpers.makeUnique ? helpers.makeUnique(q.reward) : null;
      if (uItem) {
        giveItem(state, uItem, helpers);
        if (state.sfx) state.sfx.push("unique");
        if (helpers.toast) helpers.toast(uItem.name + " is yours.", "good");
        st.rewardSummary = uItem.name;
        return { items: [uItem], summary: uItem.name };
      }
      return null;
    }

    var rw = q.rewards || {};
    var diff = diffOf(p);
    var act = actOfQuest(q);
    var mlvl = rewardMlvl(q, diff);
    var mul = DIFF_MUL[diff] || 1;
    var rng = (helpers && helpers.rng) || Math.random;
    var parts = [];
    var out = { diff: diff, mlvl: mlvl, gold: 0, xp: 0, items: [], runes: [], gems: [], mats: {}, skillPoints: 0, statPoints: 0, boon: null };

    if (rw.gold) {
      var g = Math.round(rw.gold * mul);
      p.gold = (p.gold || 0) + g;
      out.gold = g;
      parts.push(g + "g");
    }
    if (rw.xp) {
      var xp = Math.round(rw.xp * mul);
      if (helpers.addXp) helpers.addXp(state, xp);
      out.xp = xp;
    }
    if (rw.gear && helpers.rollGear) {
      var wantRar = (rw.gear.byDiff && rw.gear.byDiff[diff]) || rw.gear.rarity || "rare";
      var rar = legalRarity(diff, act, wantRar);
      var mf = (state.sheet && state.sheet.mf) || 0;
      var gearItem = helpers.rollGear(mlvl, mf, rng, { slot: rw.gear.slot, rarity: rar });
      if (gearItem) {
        giveItem(state, gearItem, helpers);
        out.items.push(gearItem);
        parts.push((RAR_LABELS[gearItem.rarity] || gearItem.rarity) + " " + (SLOT_LABELS[gearItem.slot] || gearItem.slot));
      }
    }
    if (rw.rune && helpers.makeRune) {
      var rc = rw.rune.count || 1;
      for (var ri = 0; ri < rc; ri++) {
        var rDef = pickRune(rw.rune.band, mlvl, helpers.runes, rng);
        if (rDef) {
          var rItem = helpers.makeRune(rDef.id);
          if (rItem) {
            giveItem(state, rItem, helpers);
            out.runes.push(rItem);
            parts.push(rDef.name + " Rune");
          }
        }
      }
    }
    if (rw.gem && helpers.pickGem && helpers.makeGem) {
      var gc = rw.gem.count || 1;
      for (var gi = 0; gi < gc; gi++) {
        var gDef = helpers.pickGem(rng, mlvl);
        if (gDef) {
          var gItem = helpers.makeGem(gDef.id);
          if (gItem) {
            giveItem(state, gItem, helpers);
            out.gems.push(gItem);
            parts.push(gItem.name || gDef.name || "Gem");
          }
        }
      }
    }
    var matMap = (rw.matsByDiff && rw.matsByDiff[diff]) || rw.mats;
    if (matMap && root.ABAwaken && ABAwaken.addMat) {
      for (var mk in matMap) {
        if (!Object.prototype.hasOwnProperty.call(matMap, mk)) continue;
        if (mk === "mythic_ember") continue; /* v94a rule: Mythic Ember is strictly salvage-only */
        var mq = matMap[mk] | 0;
        if (mq > 0) {
          ABAwaken.addMat(p, mk, mq);
          out.mats[mk] = mq;
          parts.push(mq + " " + (MAT_LABELS[mk] || mk));
        }
      }
    }
    if (rw.skillPoints) {
      p.skillPoints = (p.skillPoints || 0) + (rw.skillPoints | 0);
      out.skillPoints = rw.skillPoints | 0;
      parts.push("+" + out.skillPoints + " Skill Pt");
    }
    if (rw.statPoints) {
      p.statPoints = (p.statPoints || 0) + (rw.statPoints | 0);
      out.statPoints = rw.statPoints | 0;
      parts.push("+" + out.statPoints + " Stat Pts");
    }
    if (rw.boon) {
      var boons = ensureBoons(p);
      out.boon = {};
      if (rw.boon.allres) {
        boons.allres += rw.boon.allres;
        out.boon.allres = rw.boon.allres;
        parts.push("+" + rw.boon.allres + "% All Res");
      }
      if (rw.boon.life) {
        boons.life += rw.boon.life;
        out.boon.life = rw.boon.life;
        parts.push("+" + rw.boon.life + " Max Life");
      }
      if (helpers.recalc) helpers.recalc();
    }

    st.rewardSummary = parts.join(" · ");
    if (state.sfx) state.sfx.push("unique");
    if (helpers.toast) helpers.toast(q.name + ": " + st.rewardSummary + ".", "good");
    state.pendingSave = true;
    return out;
  }

  function onKill(state, monster, helpers) {
    if (!state || !state.player || !monster || monster.summoner || !monster.xp) return false;
    var zoneId = state.world && state.world.id;
    if (!zoneId) return false;
    var qs = quests(), hit = false;
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i];
      if (!q || q.zone !== zoneId) continue;
      var st = sideState(state.player, q);
      if (st.step >= 2) continue;
      var need = q.need || 1;
      if (q.kind === "named") {
        var isTarget = (monster.packId === "named") || (q.targetName && monster.name === q.targetName);
        if (!isTarget) continue;
        if (st.kills >= need) continue;
        var discovered = st.step === 0;
        if (discovered) st.step = 1;
        st.kills = need;
        hit = true;
        var npcName = q.npcName || NPC_NAMES[q.npc] || q.npc;
        var townName = q.townName || TOWN_NAMES[q.town || NPC_TOWN[q.npc]] || "town";
        var msg = discovered
          ? "Bounty slain: " + (q.targetName || monster.name) + ". Report to " + npcName + " in " + townName + "."
          : q.name + " is done. Return to " + npcName + " in " + townName + ".";
        if (state.toasts) state.toasts.push({ text: msg, t: 3.2, kind: "good" });
        if (helpers && helpers.banner) helpers.banner(msg);
      } else {
        if (st.step !== 1 || st.kills >= need) continue;
        st.kills += 1;
        hit = true;
        if (st.kills >= need) {
          if (state.toasts) state.toasts.push({ text: q.name + ". Go back and tell them.", t: 2.6, kind: "good" });
          if (helpers && helpers.banner) helpers.banner(q.name + " is done. Go back and tell them.");
        } else if (helpers && helpers.banner) {
          helpers.banner(q.name + " " + st.kills + "/" + need);
        }
      }
    }
    return hit;
  }

  function hudEntry(p, world) {
    if (!p || !p.progress || !world) return null;
    var sides = p.progress.sides || {};
    var qs = quests();
    /* 1) In the target field/dungeon zone for an active side quest */
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i];
      if (!q || q.zone !== world.id) continue;
      var st = sides[q.id];
      if (!st || st.step !== 1) continue;
      var need = q.need || 1;
      var npcName = q.npcName || NPC_NAMES[q.npc] || q.npc;
      if ((st.kills || 0) >= need) {
        return { id: q.id, name: q.name, line: "Return to " + npcName, kind: "side" };
      }
      if (q.kind === "named") {
        return { id: q.id, name: q.name, line: "Slay " + (q.targetName || "bounty"), kind: "side" };
      }
      return { id: q.id, name: q.name, line: (st.kills || 0) + "/" + need + " down", kind: "side" };
    }
    /* 2) In town with a ready-to-turn-in side quest for an NPC in this town */
    if (world.kind === "town") {
      for (var j = 0; j < qs.length; j++) {
        var qt = qs[j];
        if (!qt) continue;
        var townId = qt.town || NPC_TOWN[qt.npc];
        if (townId !== world.id) continue;
        var stt = sides[qt.id];
        if (stt && stt.step === 1 && (stt.kills || 0) >= (qt.need || 1)) {
          var who = qt.npcName || NPC_NAMES[qt.npc] || qt.npc;
          return { id: qt.id, name: qt.name, line: "Turn in to " + who, kind: "side" };
        }
      }
    }
    return null;
  }

  function rewardPreview(q, diff) {
    if (!q) return "";
    if (q.reward && !q.rewards) return "Unique gear";
    var rw = q.rewards || {};
    var act = actOfQuest(q);
    var mul = DIFF_MUL[diff] || 1;
    var parts = [];
    if (rw.gear) {
      var rar = legalRarity(diff, act, (rw.gear.byDiff && rw.gear.byDiff[diff]) || rw.gear.rarity || "rare");
      parts.push((RAR_LABELS[rar] || rar) + " " + (SLOT_LABELS[rw.gear.slot] || rw.gear.slot));
    }
    if (rw.skillPoints) parts.push("+" + rw.skillPoints + " Skill Pt");
    if (rw.statPoints) parts.push("+" + rw.statPoints + " Stat Pts");
    if (rw.boon) {
      if (rw.boon.allres) parts.push("+" + rw.boon.allres + "% All Res");
      if (rw.boon.life) parts.push("+" + rw.boon.life + " Life");
    }
    if (rw.rune) {
      var b = rw.rune.band;
      parts.push((b === "high" ? "High" : b === "mid" ? "Mid" : "Low") + " Rune");
    }
    if (rw.gem) parts.push("Gem");
    var matMap = (rw.matsByDiff && rw.matsByDiff[diff]) || rw.mats;
    if (matMap) {
      var ks = Object.keys(matMap).filter(function (k) { return k !== "mythic_ember" && matMap[k] > 0; });
      if (ks.length) parts.push("Forge Cache");
    }
    if (rw.gold) parts.push(Math.round(rw.gold * mul) + "g");
    return parts.join(" · ");
  }

  function ensureCss() {
    if (cssDone || typeof document === "undefined") return;
    cssDone = true;
    var st = document.createElement("style");
    st.id = "ab-qlog-style";
    st.textContent = [
      ".ab-qsum{position:sticky;top:0;z-index:2;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin:0 0 8px;padding:6px 8px;border-radius:8px;background:rgba(20,14,10,0.94);border:1px solid rgba(255,210,150,0.18);box-sizing:border-box;max-width:100%}",
      ".ab-qsum-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:11px;color:#e6d7be;min-width:0}",
      ".ab-qpill{display:inline-block;padding:1px 6px;border-radius:99px;font-size:10px;font-weight:600;background:rgba(255,190,110,0.15);color:#ffd59a;white-space:nowrap}",
      ".ab-qpill.boon{background:rgba(95,210,175,0.16);color:#9bf2d6}",
      ".ab-qfilt{display:flex;flex-wrap:wrap;gap:4px}",
      ".ab-qfilt button{padding:3px 8px;font-size:11px;line-height:1.2;border-radius:6px;border:1px solid rgba(255,220,175,0.18);background:rgba(20,14,10,0.55);color:#d7c6ab;cursor:pointer}",
      ".ab-qfilt button.on{background:rgba(255,170,80,0.24);border-color:rgba(255,190,110,0.55);color:#fff2d6;font-weight:600}",
      ".ab-qcard{box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;word-break:break-word}",
      ".ab-qcard .ab-qhead{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 8px}",
      ".ab-qcard .ab-qtag{font-size:10px;font-weight:600;padding:1px 5px;border-radius:4px;background:rgba(255,255,255,0.08);color:#cdbda3;white-space:nowrap}",
      ".ab-qcard .ab-qtag.side{background:rgba(120,185,255,0.15);color:#a9d4ff}",
      ".ab-qcard .ab-qtag.ready{background:rgba(110,230,150,0.2);color:#9ef5bc}",
      ".ab-qcard .ab-qrew{margin:3px 0 0;font-size:11px;color:#e7c98b;line-height:1.25}"
    ].join("");
    document.head.appendChild(st);
  }

  function bindClicks() {
    if (clickBound || typeof document === "undefined") return;
    clickBound = true;
    document.addEventListener("click", function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-act="q-filter"]') : null;
      if (!btn) return;
      var f = btn.getAttribute("data-qfilter") || "all";
      if (f !== filter) {
        var pn = document.getElementById("panel");
        var sc = pn && (pn.querySelector(".panel-body") || pn);
        var prevTop = sc ? sc.scrollTop : 0;
        filter = f;
        if (typeof lastRenderFn === "function") lastRenderFn();
        var sc2 = pn && (pn.querySelector(".panel-body") || pn);
        if (sc2 && prevTop > 0) {
          sc2.scrollTop = Math.min(prevTop, Math.max(0, sc2.scrollHeight - sc2.clientHeight));
        }
      }
    });
  }

  function questLogHtml(p, mainList, helpers) {
    ensureCss();
    bindClicks();
    if (helpers && typeof helpers.renderPanel === "function") lastRenderFn = helpers.renderPanel;

    var diff = diffOf(p);
    var qs = quests();
    var boons = ensureBoons(p);
    var sideDone = 0;

    var sideRows = qs.map(function (q) {
      var st = sideState(p, q);
      var need = q.need || 1;
      var done = st.step >= 2;
      if (done) sideDone += 1;
      var ready = st.step === 1 && (st.kills || 0) >= need;
      var active = st.step === 1 && !ready;
      var npcName = q.npcName || NPC_NAMES[q.npc] || q.npc;
      var townName = q.townName || TOWN_NAMES[q.town || NPC_TOWN[q.npc]] || "town";
      var body = done
        ? ("Done." + (st.rewardSummary ? " Earned: " + st.rewardSummary + "." : ""))
        : ready
          ? ("Objective complete — return to " + npcName + " in " + townName + ".")
          : active
            ? (q.kind === "named" ? (q.text + " (0/1)") : (q.text + " " + (st.kills || 0) + " of " + need + "."))
            : (q.text + " Speak to " + npcName + " in " + townName + ".");
      return {
        id: q.id, name: q.name, text: body, done: done, current: active || ready, ready: ready,
        isSide: true, npcName: npcName, act: actOfQuest(q),
        rewardLine: done ? "" : rewardPreview(q, diff)
      };
    });

    var mainRows = (mainList || []).map(function (m) {
      return { id: m.id, name: m.name, text: m.text, done: !!m.done, current: false, ready: false, isSide: false, act: actOfQuest(m), rewardLine: "" };
    });
    var firstMain = mainRows.find(function (m) { return !m.done; });
    if (firstMain) firstMain.current = true;

    var boonParts = [];
    if (boons.allres) boonParts.push("+" + boons.allres + "% All Res");
    if (boons.life) boonParts.push("+" + boons.life + " Life");

    var html = '<div class="ab-qsum">'
      + '<div class="ab-qsum-meta">'
      + '<span class="ab-qpill">' + esc(DIFF_NAMES[diff] || diff) + '</span>'
      + '<span>Sides ' + sideDone + '/' + qs.length + '</span>'
      + (boonParts.length ? '<span class="ab-qpill boon">' + esc(boonParts.join(" · ")) + '</span>' : '')
      + '</div>'
      + '<div class="ab-qfilt" role="group" aria-label="Quest filter">'
      + '<button type="button" data-act="q-filter" data-qfilter="all" class="' + (filter === "all" ? "on" : "") + '">All</button>'
      + '<button type="button" data-act="q-filter" data-qfilter="side" class="' + (filter === "side" ? "on" : "") + '">Side (' + qs.length + ')</button>'
      + '<button type="button" data-act="q-filter" data-qfilter="main" class="' + (filter === "main" ? "on" : "") + '">Main</button>'
      + '</div></div>';

    for (var a = 1; a <= 4; a++) {
      var list = [];
      if (filter !== "side") list = list.concat(mainRows.filter(function (u) { return u.act === a; }));
      if (filter !== "main") list = list.concat(sideRows.filter(function (u) { return u.act === a; }));
      if (!list.length) continue;
      html += "<h3>Act " + a + "</h3>";
      html += list.map(function (u) {
        var prefix = u.done ? "Done · " : u.ready ? "Turn in · " : u.current ? "Now · " : "";
        var tag = u.isSide
          ? '<span class="ab-qtag ' + (u.ready ? "ready" : "side") + '">' + esc(u.ready ? "Ready" : "Side · " + u.npcName) + '</span>'
          : '<span class="ab-qtag">Main</span>';
        var rew = u.rewardLine ? '<div class="ab-qrew">Reward: ' + esc(u.rewardLine) + '</div>' : "";
        return '<article data-qkind="' + (u.isSide ? "side" : "main") + '" class="class-card ab-qcard ' + (u.done ? "is-done" : "") + " " + (u.current ? "is-now" : "") + '">'
          + '<div class="ab-qhead"><strong>' + esc(prefix + u.name) + '</strong>' + tag + '</div>'
          + '<p class="small">' + esc(u.text) + '</p>'
          + rew
          + '</article>';
      }).join("");
    }

    var seen = (p.progress && p.progress.seen) || {};
    var bosses = (p.progress && p.progress.bosses) || {};
    var story = (D().npcLines && D().npcLines.story) || {};
    var lore = [
      ["intro", !!seen], ["act2", !!seen.act2], ["act3", !!seen.act3], ["act4", !!seen.act4],
      ["act1end", !!(bosses.veyra || (p.progress && p.progress.bossDefeated))],
      ["act2end", !!bosses.morra], ["act3end", !!bosses.sallow], ["finale", !!bosses.mael]
    ].filter(function (x) { return x[1]; }).map(function (x) { return story[x[0]]; }).filter(Boolean);
    html += "<h3>Lore</h3>";
    html += lore.length
      ? lore.map(function (c) { return '<article data-qkind="lore" class="class-card ab-qcard"><strong>' + esc(c.title) + '</strong><p class="small">' + esc(c.lines[0]) + '</p></article>'; }).join("")
      : '<p class="small muted">Nothing written down yet.</p>';
    return html;
  }

  function migrateSave(dto) {
    if (!dto || !dto.player) return dto;
    var p = dto.player;
    p.progress = p.progress || {};
    if (!p.progress.sides || typeof p.progress.sides !== "object") p.progress.sides = {};
    ensureBoons(p);
    return dto;
  }

  root.ABCampaign = {
    quests: quests,
    legalRarity: legalRarity,
    maxRarity: maxRarity,
    rewardMlvl: rewardMlvl,
    rewardPreview: rewardPreview,
    pickRune: pickRune,
    applyBoons: applyBoons,
    talk: talk,
    pay: pay,
    onKill: onKill,
    hudEntry: hudEntry,
    questLogHtml: questLogHtml,
    migrateSave: migrateSave,
    setFilter: function (f) { filter = (f === "side" || f === "main") ? f : "all"; },
    getFilter: function () { return filter; }
  };
})(typeof window !== "undefined" ? window : self);
