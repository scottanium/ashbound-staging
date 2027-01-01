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

  /* r373 N-Diff2SkillPointReward: character-wide ledger of permanent side-quest rewards, once per difficulty and quest.
     Optional field on SAVE_VERSION 9. The skill tree reads its quest points from here; before r373 the turn-in only added to
     p.skillPoints, which the tree overwrote on the next recalculation. */
  var REWARD_DIFFS = ["normal", "kindled", "whiteash"];
  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  /* N-QuestSkillPoints122 (Scott t2345u): skill points depend on difficulty: Banked Fire 1, Kindled 2, White Ash 2 (5 total). */
  function skillReward(q, diff) {
    var rw = q && q.rewards;
    if (!rw) return 0;
    var by = rw.skillPointsByDiff;
    if (isObj(by)) return Math.max(0, (by[diff] != null ? by[diff] : by.normal) | 0);
    return Math.max(0, rw.skillPoints | 0);
  }
  function skillLabel(n) { return "+" + n + (n === 1 ? " Skill Pt" : " Skill Pts"); }
  function maxQuestSkillPoints() {
    var n = 0;
    quests().forEach(function (q) { REWARD_DIFFS.forEach(function (d) { n += skillReward(q, d); }); });
    return n;
  }
  function earnedSummary(p, diff, q, st) {
    var had = st && st.rewardSummary ? String(st.rewardSummary) : "";
    var g = grantedAt(p, diff, q.id);
    if (!g) return had;
    var n = Math.max(0, Number(g.skillPoints) || 0);
    var parts = had ? had.split(" · ") : [], idx = -1;
    for (var i = 0; i < parts.length; i++) if (/^\+\d+ Skill Pts?$/.test(parts[i])) { idx = i; break; }
    if (idx >= 0) {
      if (n) parts[idx] = skillLabel(n); else parts.splice(idx, 1);
    } else if (n) parts.push(skillLabel(n));
    return parts.join(" · ");
  }
  function permanentOf(q, diff) {
    var rw = q && q.rewards;
    if (!rw) return null;
    var b = rw.boon || {}, r = {}, any = false;
    function add(k, v) { v = Math.max(0, Number(v) || 0); if (v) { r[k] = v; any = true; } }
    add("skillPoints", skillReward(q, diff || "normal"));
    add("statPoints", rw.statPoints | 0);
    add("allres", b.allres);
    add("life", b.life);
    return any ? r : null;
  }
  function hasLedger(p) { return !!(p && isObj(p.questRewards) && isObj(p.questRewards.granted)); }
  function ledger(p) {
    if (hasLedger(p)) return p.questRewards;
    if (!isObj(p.questRewards)) p.questRewards = {};
    p.questRewards.v = 1;
    p.questRewards.granted = {};
    return p.questRewards;
  }
  function grantedAt(p, diff, id) {
    if (!hasLedger(p)) return null;
    var g = p.questRewards.granted[diff];
    return isObj(g) && g[id] ? g[id] : null;
  }
  function recordGrant(p, diff, id, r) {
    var L = ledger(p);
    if (!isObj(L.granted[diff])) L.granted[diff] = {};
    L.granted[diff][id] = r;
  }
  function ledgerTotals(p) {
    var t = { skillPoints: 0, statPoints: 0, allres: 0, life: 0 };
    if (!p || !isObj(p.questRewards)) return t;
    var L = p.questRewards;
    if (isObj(L.granted)) Object.keys(L.granted).forEach(function (d) {
      var g = L.granted[d];
      if (!isObj(g)) return;
      Object.keys(g).forEach(function (id) {
        var r = g[id];
        if (!isObj(r)) return;
        Object.keys(t).forEach(function (k) { t[k] += Math.max(0, Number(r[k]) || 0); });
      });
    });
    return t;
  }
  function questSkillPoints(p) {
    var imported = p && isObj(p.questRewards) ? Math.max(0, Number(p.questRewards.importedSkillPoints) || 0) : 0;
    return ledgerTotals(p).skillPoints + imported;
  }
  function sideStates(p, d) {
    if (d === diffOf(p)) return p.progress && p.progress.sides;
    var snap = p.diffProgress && p.diffProgress[d];
    return snap && snap.sides;
  }
  function treeActive(p) { return !!(root.ABTree && root.ABTree.active && root.ABTree.active(p)); }
  function addRestored(L, restored) {
    var any = Object.keys(restored).some(function (k) { return restored[k] > 0; });
    if (!any) return;
    var pending = isObj(L.pendingRestore) ? L.pendingRestore : (L.pendingRestore = {});
    Object.keys(restored).forEach(function (k) {
      if (restored[k] > 0) pending[k] = (pending[k] || 0) + restored[k];
    });
  }

  function repairPermanent(p, skip) {
    if (!p) return null;
    var qs = quests();
    if (!qs.length) return null; /* data not ready: leave the save untouched for a later load */
    var restored = { skillPoints: 0, statPoints: 0, allres: 0, life: 0 };
    var tree = treeActive(p), changed = false, adjusted = false, reduced = false;
    /* Stat points and boons were already granted correctly by older turn-ins. Only their skill points were lost on tree heroes.
       A completed quest that was never paid gets every permanent reward. */
    REWARD_DIFFS.forEach(function (d) {
      var sides = sideStates(p, d);
      if (!isObj(sides)) return;
      qs.forEach(function (q) {
        var r = q && permanentOf(q, d);
        if (!r) return;
        var st = sides[q.id];
        if (!isObj(st) || st === skip || !(st.paid || (st.step | 0) >= 2)) return;
        var previous = grantedAt(p, d, q.id);
        if (previous) {
          var was = Math.max(0, Number(previous.skillPoints) || 0), now = r.skillPoints || 0;
          if (was !== now) {
            if (now) previous.skillPoints = now; else delete previous.skillPoints;
            adjusted = true;
            if (!tree && !(p.tree && p.tree.v)) p.skillPoints = Math.max(0, (p.skillPoints || 0) + now - was);
            else if (now > was) restored.skillPoints += now - was;
            if (now < was) reduced = true;
          }
          return;
        }
        recordGrant(p, d, q.id, r);
        changed = true;
        if (!st.paid) {
          p.statPoints = (p.statPoints || 0) + (r.statPoints || 0);
          restored.statPoints += r.statPoints || 0;
          if (r.skillPoints) {
            restored.skillPoints += r.skillPoints;
            if (!tree) p.skillPoints = (p.skillPoints || 0) + r.skillPoints;
          }
          if (r.allres || r.life) {
            var b = ensureBoons(p);
            b.allres += r.allres || 0; b.life += r.life || 0;
            restored.allres += r.allres || 0; restored.life += r.life || 0;
          }
        } else if (r.skillPoints && (tree || (p.tree && p.tree.v))) {
          restored.skillPoints += r.skillPoints;
        }
      });
    });
    if (hasLedger(p)) {
      /* Resistance and life live only in questBoons: top up a shortfall, never reduce a larger saved value. */
      var totals = ledgerTotals(p);
      ["allres", "life"].forEach(function (k) {
        var have = isObj(p.questBoons) && isFinite(p.questBoons[k]) ? Number(p.questBoons[k]) : 0;
        if (changed && totals[k] > have) {
          ensureBoons(p)[k] = totals[k];
          restored[k] += totals[k] - have;
          changed = true;
        }
      });
      if ((p.questRewards.importedSkillPoints || 0) > maxQuestSkillPoints()) {
        p.questRewards.importedSkillPoints = maxQuestSkillPoints();
        reduced = true;
      }
      if (reduced && tree && root.ABTree.spentPoints(p) > root.ABTree.totalPoints(p)) {
        root.ABTree.resetFree(p);
        restored.refundedTree = 1;
      }
      if (changed || adjusted || reduced) addRestored(p.questRewards, restored);
    }
    if (tree && hasLedger(p)) p.skillPoints = root.ABTree.freePoints(p);
    return restored;
  }

  function showRestored() {
    var S = root.ASHBOUND && root.ASHBOUND.state;
    if (!S || S.mode !== "play" || !S.player || !Array.isArray(S.toasts)) return;
    var L = S.player.questRewards;
    if (!isObj(L) || !isObj(L.pendingRestore)) return;
    var r = L.pendingRestore, parts = [];
    if (r.skillPoints) parts.push("+" + r.skillPoints + " skill point" + (r.skillPoints === 1 ? "" : "s"));
    if (r.statPoints) parts.push("+" + r.statPoints + " stat point" + (r.statPoints === 1 ? "" : "s"));
    if (r.allres) parts.push("+" + r.allres + "% All Res");
    if (r.life) parts.push("+" + r.life + " Max Life");
    if (r.refundedTree) S.toasts.push({ text: "Skill points changed. Your tree points were refunded.", t: 5, kind: "good" });
    delete L.pendingRestore;
    S.pendingSave = true;
    if (parts.length) S.toasts.push({ text: "Restored side-quest rewards: " + parts.join(", ") + ".", t: 5, kind: "good" });
  }

  function applyBoons(p, mods) {
    if (!p || !mods || !p.questBoons) return mods;
    var b = p.questBoons;
    if (b.allres) mods.allres = (mods.allres || 0) + b.allres;
    if (b.life) mods.life = (mods.life || 0) + b.life;
    return mods;
  }

  /* TTPC-300 N-SideQuestTrackerAndCompletionToast: clear side-quest announcements.
     "ready" = objective done, go turn in; "done" = turned in (with the reward). Shown as a dedicated
     toast card (#ab-sq-toast) placed in the TTPC-294 lane below the boss HP / Rift bars, plus the quest banner. */
  var announceQueue = [];
  function npcOf(q) { return q.npcName || NPC_NAMES[q.npc] || q.npc; }
  function townOf(q) { return q.townName || TOWN_NAMES[q.town || NPC_TOWN[q.npc]] || "town"; }
  function zoneNameOf(id) { var z = zoneOf(id); return (z && z.name) || id || ""; }
  function announce(state, kind, q, title, text) {
    var a = { kind: kind, id: q && q.id, name: q && q.name, title: title, text: text, at: Date.now() };
    announceQueue.push(a);
    if (announceQueue.length > 8) announceQueue.shift();
    if (state && state.ui) state.ui.qNote = { text: title + " " + text, until: (state.time || 0) + 5 };
    showAnnounce(a);
    return a;
  }
  var annEl = null, annTimer = null;
  function ensureAnnCss() {
    if (typeof document === "undefined" || document.getElementById("ab-sq-toast-css")) return;
    var st = document.createElement("style");
    st.id = "ab-sq-toast-css";
    st.textContent = [
      "#ab-sq-toast{position:fixed;left:50%;transform:translateX(-50%);top:calc(112px + var(--safe-t, 0px));z-index:60;pointer-events:none;box-sizing:border-box;"
        + "width:min(420px, calc(100vw - 250px));min-width:240px;padding:6px 12px 7px;border-radius:12px;text-align:center;"
        + "background:linear-gradient(180deg, rgba(46,30,16,0.97), rgba(22,14,9,0.97));border:1px solid #f0b85a;box-shadow:0 0 0 2px #1a1410, 0 0 18px rgba(255,170,60,0.45), 0 10px 24px rgba(0,0,0,0.5);"
        + "color:#fff1d6;font-family:var(--sans, sans-serif);opacity:0;transition:opacity .18s ease}",
      "#ab-sq-toast.on{opacity:1}",
      "#ab-sq-toast.done{border-color:#8ff0b0;box-shadow:0 0 0 2px #1a1410, 0 0 18px rgba(110,230,150,0.45), 0 10px 24px rgba(0,0,0,0.5)}",
      "#ab-sq-toast .sq-k{font-size:10px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:#ffc76a;line-height:1.2}",
      "#ab-sq-toast.done .sq-k{color:#9ef5bc}",
      "#ab-sq-toast .sq-n{font-family:var(--serif, serif);font-size:15px;font-weight:700;line-height:1.2;color:#fff6e4}",
      "#ab-sq-toast .sq-t{font-size:12px;line-height:1.25;color:#f1dfbf;margin-top:1px}",
      "body.ab-topbars #ab-sq-toast{top:var(--ab-topbar-bottom) !important}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(st);
  }
  function placeAnnounce() {
    if (!annEl) return;
    /* stay clear of the left quest tracker column and the minimap: centre in the free middle band */
    var vw = window.innerWidth || 800, left = 8, right = vw - 8;
    var qt = document.getElementById("quest-track");
    if (qt && qt.offsetParent !== null) { var qr = qt.getBoundingClientRect(); if (qr.width > 0 && qr.left < vw / 2) left = Math.max(left, qr.right + 6); }
    var mm = document.getElementById("minimap");
    if (mm && mm.offsetParent !== null) { var mr = mm.getBoundingClientRect(); if (mr.width > 0 && mr.left > vw / 2) right = Math.min(right, mr.left - 6); }
    var w = Math.max(200, Math.min(420, right - left));
    annEl.style.width = w + "px";
    annEl.style.left = Math.round((left + right) / 2) + "px";
  }
  function showAnnounce(a) {
    if (typeof document === "undefined" || !document.body) return;
    ensureAnnCss();
    if (!annEl || !annEl.isConnected) {
      annEl = document.createElement("div");
      annEl.id = "ab-sq-toast";
      annEl.setAttribute("role", "status");
      annEl.setAttribute("aria-live", "polite");
      document.body.appendChild(annEl);
    }
    annEl.className = a.kind === "done" ? "done" : "ready";
    annEl.setAttribute("data-kind", a.kind);
    annEl.setAttribute("data-quest", a.id || "");
    annEl.innerHTML = '<div class="sq-k">' + esc(a.title) + '</div><div class="sq-n">' + esc(a.name || "") + '</div><div class="sq-t">' + esc(a.text) + '</div>';
    placeAnnounce();
    void annEl.offsetWidth;
    annEl.classList.add("on");
    if (annTimer) clearTimeout(annTimer);
    annTimer = setTimeout(function () { if (annEl) annEl.classList.remove("on"); }, 4600);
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
      var readyNow = (st.kills || 0) >= (q.need || 1);
      announce(helpers && helpers.state, readyNow ? "ready" : "accepted", q,
        readyNow ? "Side quest ready to turn in" : "Side quest accepted",
        readyNow ? ("Return to " + npcOf(q) + " in " + townOf(q) + ".")
          : (q.kind === "named" ? ("Slay " + (q.targetName || "the bounty") + " in " + zoneNameOf(q.zone) + ".") : ("Defeat " + (q.need || 1) + " in " + zoneNameOf(q.zone) + ".")));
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

  /* r455: a new quest-reward unique takes the hero's level at turn-in. Class weapons retain their fixed item level 80. */
  function levelQuestItem(state, item) {
    var l = state && state.player && state.player.level;
    if (!item || !(item.uniqueId || item.rarity === "unique") || l == null || !Number.isFinite(+l) || +l < 1) return;
    l = Math.floor(+l);
    if (root.abFinishPlayerDrop) root.abFinishPlayerDrop(item, { level: l, gate: l });
    else if (!item.classWeapon) item.ilvl = l;
  }
  function giveItem(state, item, helpers, q) {
    if (!item || !state || !state.player) return;
    item.identified = true;
    levelQuestItem(state, item);
    if (root.ABPower && ABPower.capDropItem) ABPower.capDropItem(item, null, state, { curveDrop: true, quest: true, questZone: q && q.zone, questId: q && q.reward && !q.rewards ? q.id : null }); /* TTPC-294 difficulty ceiling (named-unique quest rewards too) */
    levelQuestItem(state, item);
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
    if (!hasLedger(p)) repairPermanent(p, st); /* the quest being turned in now is paid below */
    st.paid = true;

    /* Legacy 4 merchant side quests: guaranteed named unique */
    if (q.reward && !q.rewards) {
      var makeReward = function () { return helpers.makeUnique ? helpers.makeUnique(q.reward) : null; };
      var uItem = helpers.withPlayerDrops && p.level ? helpers.withPlayerDrops(p.level, makeReward, state) : makeReward();
      if (uItem) {
        giveItem(state, uItem, helpers, q);
        if (state.sfx) state.sfx.push("unique");
        if (helpers.toast && !helpers.quiet) helpers.toast(uItem.name + " is yours.", "good");
        st.rewardSummary = uItem.name;
        if (!helpers.quiet) announce(state, "done", q, "Side quest complete", "Reward: " + uItem.name + ".");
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
      var rollQuestGear = function () { return helpers.rollGear(helpers.withPlayerDrops && p.level ? p.level : mlvl, mf, rng, { slot: rw.gear.slot, rarity: rar }); };
      var gearItem = helpers.withPlayerDrops ? helpers.withPlayerDrops(mlvl, rollQuestGear, state) : rollQuestGear();
      if (gearItem) {
        giveItem(state, gearItem, helpers, q);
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
    var permanent = permanentOf(q, diff);
    if (permanent && !grantedAt(p, diff, q.id)) {
      recordGrant(p, diff, q.id, permanent);
      if (permanent.skillPoints) {
        out.skillPoints = permanent.skillPoints;
        if (treeActive(p)) p.skillPoints = root.ABTree.freePoints(p);
        else p.skillPoints = (p.skillPoints || 0) + permanent.skillPoints;
        parts.push(skillLabel(out.skillPoints));
      }
      if (permanent.statPoints) {
        p.statPoints = (p.statPoints || 0) + permanent.statPoints;
        out.statPoints = permanent.statPoints;
        parts.push("+" + out.statPoints + " Stat Pts");
      }
      if (permanent.allres || permanent.life) {
        var boons = ensureBoons(p);
        out.boon = {};
        if (permanent.allres) {
          boons.allres += permanent.allres;
          out.boon.allres = permanent.allres;
          parts.push("+" + permanent.allres + "% All Res");
        }
        if (permanent.life) {
          boons.life += permanent.life;
          out.boon.life = permanent.life;
          parts.push("+" + permanent.life + " Max Life");
        }
      }
    }
    if (permanent && helpers.recalc) helpers.recalc();

    st.rewardSummary = parts.join(" · ");
    if (state.sfx) state.sfx.push("unique");
    if (helpers.toast && !helpers.quiet) helpers.toast(q.name + ": " + st.rewardSummary + ".", "good");
    if (!helpers.quiet) announce(state, "done", q, "Side quest complete", st.rewardSummary ? "Reward: " + st.rewardSummary + "." : "Turned in.");
    state.pendingSave = true;
    return out;
  }

  /* TTPC-306 N-TestToolsFinishAllSideQuests (Scott Dec 23, t2188u): TEST tools "Finish all side quests".
     Turns in every side quest of the CURRENT difficulty's campaign (sides are per difficulty via ABDiffCamp) through the same
     pay() path a normal turn-in uses, so rewards (named uniques, gear, runes, gems, mats, gold, XP, skill/stat points, boons)
     are the real ones. Idempotent: a quest already turned in (step >= 2 or paid) is skipped, so a second click grants nothing. */
  function finishAllSides(state, helpers) {
    helpers = helpers || {};
    var res = { total: 0, finished: 0, already: 0, names: [] };
    if (!state || !state.player) return res;
    var p = state.player, qs = quests();
    res.total = qs.length;
    var h = {}, k;
    for (k in helpers) if (Object.prototype.hasOwnProperty.call(helpers, k)) h[k] = helpers[k];
    h.quiet = true;
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i];
      if (!q || !q.id) continue;
      var st = sideState(p, q);
      if (st.paid || (st.step | 0) >= 2) { res.already += 1; continue; }
      st.step = 2;
      st.kills = Math.max(st.kills || 0, q.need || 1);
      var out = pay(state, q.npc, h);
      if (!st.paid) st.paid = true;
      if (!out && !st.rewardSummary) st.rewardSummary = "";
      res.finished += 1;
      res.names.push(q.name);
    }
    if (res.finished) {
      var txt = res.finished + (res.finished === 1 ? " side quest" : " side quests") + " finished and turned in" + (res.already ? " (" + res.already + " already done)" : "") + ".";
      announce(state, "done", null, "Side quests complete", txt);
      state.pendingSave = true;
    }
    return res;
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
        announce(state, "ready", q, "Side quest ready to turn in",
          (discovered ? "Bounty slain: " + (q.targetName || monster.name) + ". " : "") + "Return to " + npcName + " in " + townName + ".");
      } else {
        if (st.step !== 1 || st.kills >= need) continue;
        st.kills += 1;
        hit = true;
        if (st.kills >= need) {
          announce(state, "ready", q, "Side quest ready to turn in",
            "Return to " + (q.npcName || NPC_NAMES[q.npc] || q.npc) + " in " + (q.townName || TOWN_NAMES[q.town || NPC_TOWN[q.npc]] || "town") + ".");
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

  /* TTPC-318 / r457: the side quest the separate teal side pointer should guide, in every zone.
     Local unfinished objective first, then a turn-in in this town, then a finished quest in its objective zone,
     otherwise the active side quest whose current destination is the shortest route away. */
  function pointerSide(p, world) {
    if (!p || !p.progress || !world) return null;
    var sides = p.progress.sides || {}, qs = quests(), active = [], i, q, st;
    for (i = 0; i < qs.length; i++) {
      q = qs[i]; if (!q) continue;
      st = sides[q.id]; if (!st || st.paid || Number(st.step) !== 1) continue;
      var town = q.town || NPC_TOWN[q.npc] || null;
      var ready = Number(st.kills || 0) >= (q.need || 1);
      var e = { id: q.id, q: q, kind: "side", step: 1, done: Number(st.kills || 0), need: q.need || 1, ready: ready,
        named: q.kind === "named", targetName: q.targetName || null, npc: q.npc, npcName: q.npcName || NPC_NAMES[q.npc] || q.npc,
        town: town, name: q.name, destination: ready ? town : q.zone };
      if (ready && world.id === town) e.inTown = true;
      active.push(e);
    }
    if (!active.length) return null;
    var local;
    if (world.kind !== "rift") {
      local = active.find(function (e) { return !e.ready && e.destination === world.id; });
      if (local) return local;
      local = active.find(function (e) { return e.inTown; });
      if (local) return local;
      local = active.find(function (e) { return e.ready && e.q.zone === world.id; });
      if (local) return local;
    }
    if (active.length === 1) return active[0];
    var routes = root.ABZones && root.ABZones.sideRoutes ? root.ABZones.sideRoutes() : {};
    var best = active[0], bestCost = routes[best.destination] ? routes[best.destination].cost : Infinity;
    for (i = 1; i < active.length; i++) {
      var rr = routes[active[i].destination], cost = rr ? rr.cost : Infinity;
      if (cost < bestCost) { best = active[i]; bestCost = cost; }
    }
    return best;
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
    var skillAmount = skillReward(q, diff || "normal");
    if (skillAmount) parts.push(skillLabel(skillAmount));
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
      ".ab-qcard .ab-qrew{margin:3px 0 0;font-size:11px;color:#e7c98b;line-height:1.25}",
      /* TTPC-300 N-QuestScreenClarity: compact journal, clear Main / Side sections and Act groups */
      "#panel .panel-body:has(.ab-qsum){gap:4px;padding-bottom:4px}",
      "#panel .ab-qcard{padding:5px 8px !important;margin:0 0 4px !important;border-radius:9px}",
      "#panel .ab-qcard strong{font-size:14px !important;line-height:1.2}",
      "#panel .ab-qcard p.small{margin:1px 0 0 !important;font-size:12px;line-height:1.25}",
      "#panel .ab-qcard p.ab-qturnin{color:#9ef5bc;font-weight:600}",
      "#panel .ab-qcard .ab-qrew{margin:1px 0 0}",
      "#panel .ab-qsum{margin:0 0 4px;padding:4px 6px;gap:4px}",
      "#panel h3.ab-qsec{display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin:6px 0 2px !important;padding:2px 6px;border-radius:6px;font-size:13px !important;letter-spacing:.08em;text-transform:uppercase}",
      "#panel h3.ab-qsec.main{color:#ffd08a;background:linear-gradient(90deg, rgba(255,170,70,0.22), rgba(255,170,70,0.02));border-left:3px solid #ffb454}",
      "#panel h3.ab-qsec.side{color:#a9d4ff;background:linear-gradient(90deg, rgba(110,175,255,0.22), rgba(110,175,255,0.02));border-left:3px solid #7db8ff}",
      "#panel h3.ab-qsec .ab-qsec-n{font-size:10.5px;letter-spacing:.02em;text-transform:none;color:#d9ccb4;font-weight:600}",
      "#panel h4.ab-qact{display:flex;justify-content:space-between;margin:3px 0 2px !important;padding:0 2px 0 6px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#c9b695}",
      "#panel h4.ab-qact span{font-weight:600;color:#a89880}",
      "#panel .ab-qcard .ab-qstat{font-size:9.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;padding:0 5px;border-radius:4px;white-space:nowrap;margin-left:auto}",
      "#panel .ab-qcard .ab-qstat.now{background:rgba(255,180,80,0.25);color:#ffd9a0}",
      "#panel .ab-qcard .ab-qstat.ready{background:rgba(110,230,150,0.25);color:#9ef5bc}",
      "#panel .ab-qcard .ab-qstat.done{background:rgba(255,255,255,0.08);color:#b9ad98}",
      "#panel .ab-qcard .ab-qstat.todo{background:rgba(255,210,74,0.16);color:#ffd978}",
      "#panel .ab-qcard .ab-qstat.later{background:rgba(255,255,255,0.06);color:#a89c88}",
      "#panel .ab-qcard[data-qkind=side]{border-left:2px solid rgba(125,184,255,0.55)}",
      "#panel .ab-qcard[data-qkind=main]{border-left:2px solid rgba(255,180,84,0.55)}",
      "#panel .ab-qcard[data-qstatus=ready]{border-left-color:#7dff9e}"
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
        ? ("Done." + (earnedSummary(p, diff, q, st) ? " Earned: " + earnedSummary(p, diff, q, st) + "." : ""))
        : ready
          ? ("Objective complete. Turn in to " + npcName + " in " + townName + ".")
          : active
            ? (q.kind === "named" ? ("Slay " + (q.targetName || "the bounty") + " in " + zoneNameOf(q.zone) + " (0/1).") : ("Objective: " + (st.kills || 0) + " of " + need + " defeated in " + zoneNameOf(q.zone) + "."))
            : (st.kills || 0) >= need
              ? ("Already done. Talk to " + npcName + " in " + townName + " to turn it in.")
              : (q.text + " Start it with " + npcName + " in " + townName + ".");
      return {
        id: q.id, name: q.name, text: body, done: done, current: active || ready, ready: ready, step: st.step | 0,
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
    var earnedSkills = questSkillPoints(p);
    if (earnedSkills) boonParts.push("Skill points " + earnedSkills + "/" + maxQuestSkillPoints());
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

    /* TTPC-300 N-QuestScreenClarity: Main and Side quests in separate, labelled sections, each grouped by Act,
       with a clear status chip and objective / turn-in line on every card. Compact spacing for phone landscape. */
    var ACT_TOWN = { 1: "Hearthveil", 2: "Brinehollow", 3: "Vesper Orchard", 4: "Ashgate" };
    function card(u) {
      var status, scls;
      if (u.done) { status = "Done"; scls = "done"; }
      else if (u.ready) { status = "Turn in"; scls = "ready"; }
      else if (u.current) { status = u.isSide ? "In progress" : "Now"; scls = "now"; }
      else if (u.isSide && u.step === 0) { status = "Not started"; scls = "todo"; }
      else { status = "Later"; scls = "later"; }
      var tag = u.isSide
        ? '<span class="ab-qtag side">Side / ' + esc(u.npcName) + '</span>'
        : '<span class="ab-qtag">Main</span>';
      var rew = u.rewardLine ? '<div class="ab-qrew">Reward: ' + esc(u.rewardLine) + '</div>' : "";
      return '<article data-qkind="' + (u.isSide ? "side" : "main") + '" data-qstatus="' + scls + '" class="class-card ab-qcard ' + (u.done ? "is-done" : "") + " " + (u.current || u.ready ? "is-now" : "") + '">'
        + '<div class="ab-qhead"><strong>' + esc(u.name) + '</strong><span class="ab-qstat ' + scls + '">' + status + '</span>' + tag + '</div>'
        + '<p class="small' + (u.ready ? " ab-qturnin" : "") + '">' + esc(u.text) + '</p>'
        + rew
        + '</article>';
    }
    function section(kind, title, rows, countText) {
      var out = '<h3 class="ab-qsec ' + kind + '" data-qsec="' + kind + '">' + title + '<span class="ab-qsec-n">' + esc(countText) + '</span></h3>';
      var any = false;
      for (var a = 1; a <= 4; a++) {
        var list = rows.filter(function (u) { return u.act === a; });
        if (!list.length) continue;
        any = true;
        var dn = list.filter(function (u) { return u.done; }).length;
        out += '<h4 class="ab-qact">Act ' + a + ' / ' + ACT_TOWN[a] + '<span>' + dn + '/' + list.length + '</span></h4>';
        out += list.map(card).join("");
      }
      if (!any) out += '<p class="small muted">None yet.</p>';
      return out;
    }
    var mainDone = mainRows.filter(function (m) { return m.done; }).length;
    if (filter !== "side") html += section("main", "Main quest", mainRows, mainDone + "/" + mainRows.length + " done");
    if (filter !== "main") html += section("side", "Side quests", sideRows, sideDone + "/" + sideRows.length + " done");

    var seen = (p.progress && p.progress.seen) || {};
    var bosses = (p.progress && p.progress.bosses) || {};
    var story = (D().npcLines && D().npcLines.story) || {};
    var lore = [
      ["intro", !!seen], ["act2", !!seen.act2], ["act3", !!seen.act3], ["act4", !!seen.act4],
      ["act1end", !!(bosses.veyra || (p.progress && p.progress.bossDefeated))],
      ["act2end", !!bosses.morra], ["act3end", !!bosses.sallow], ["finale", !!bosses.mael]
    ].filter(function (x) { return x[1]; }).map(function (x) { return story[x[0]]; }).filter(Boolean);
    html += '<h3 class="ab-qsec lore">Lore</h3>';
    html += lore.length
      ? lore.map(function (c) { return '<article data-qkind="lore" class="class-card ab-qcard"><strong>' + esc(c.title) + '</strong><p class="small">' + esc(c.lines[0]) + '</p></article>'; }).join("")
      : '<p class="small muted">Nothing written down yet.</p>';
    return html;
  }

  /* TTPC-300 N-SideQuestTrackerAndCompletionToast: HUD side-quest list + town NPC ! / ? markers. */
  function sideInfo(p, q) {
    var sides = (p.progress && p.progress.sides) || {};
    var st = sides[q.id] || { step: 0, kills: 0 };
    var need = q.need || 1;
    var ready = st.step === 1 && (st.kills || 0) >= need;
    var active = st.step === 1 && !ready;
    var line;
    if (ready) line = "Turn in to " + npcOf(q) + " in " + townOf(q);
    else if (q.kind === "named") line = "Slay " + (q.targetName || "the bounty") + " in " + zoneNameOf(q.zone);
    else line = (st.kills || 0) + "/" + need + " in " + zoneNameOf(q.zone);
    return { id: q.id, name: q.name, line: line, kind: "side", ready: ready, active: active, fresh: st.step === 0 && (st.kills || 0) >= need,
      step: st.step | 0, act: actOfQuest(q), npc: q.npc, zone: q.zone };
  }
  function currentAct(p, world) {
    var z = world && zoneOf(world.id);
    return (z && z.act) ? (z.act | 0) : 1;
  }
  function hudSides(p, world, max) {
    if (!p || !p.progress) return [];
    max = max || 2;
    var wid = world && world.id, inTown = world && world.kind === "town";
    var qs = quests().filter(Boolean);
    var byId = {};
    qs.forEach(function (q) { byId[q.id] = q; });
    var rows = qs.map(function (q) { return sideInfo(p, q); });
    var act = currentAct(p, world);
    var pick = rows.filter(function (r) { return r.ready || r.active; });
    function townFor(r) { var q = byId[r.id] || {}; return q.town || NPC_TOWN[q.npc]; }
    function score(r) {
      var sc = 0;
      if (r.ready) sc -= 100;
      if (r.zone === wid) sc -= 40;
      if (inTown && townFor(r) === wid) sc -= 20;
      sc += Math.abs(r.act - act);
      return sc;
    }
    pick.sort(function (a, b) { return score(a) - score(b); });
    if (inTown) {
      /* in town also point at side quests waiting to be picked up here */
      var fresh = rows.filter(function (r) { return r.step === 0 && townFor(r) === wid; });
      fresh.forEach(function (r) {
        var who = npcOf(byId[r.id]);
        if (r.fresh) { r.line = "Turn in to " + who; r.ready = true; }
        else { r.line = "Ask " + who + " in " + townOf(byId[r.id]); r.available = true; }
      });
      pick = pick.concat(fresh);
    }
    pick.total = pick.length;
    return max >= 99 ? pick : pick.slice(0, max);
  }
  function npcMark(p, npcId) {
    if (!p || !p.progress || !npcId) return null;
    var q = quests().find(function (x) { return x && x.npc === npcId; });
    if (!q) return null;
    var sides = p.progress.sides || {}, st = sides[q.id] || { step: 0, kills: 0 }, need = q.need || 1;
    if (st.step >= 2 || st.paid) return null;
    if (st.step === 0) return (st.kills || 0) >= need ? "?" : "!";
    if ((st.kills || 0) >= need) return "?";
    return "progress";
  }
  function drawNpcMark(e, t, a, n) {
    try {
      var A = root.ASHBOUND, p = A && A.state && A.state.player;
      if (!e || !t || !a || !p) return;
      var m = npcMark(p, t.uid);
      if (!m) return;
      var time = (A.state.time || 0);
      var bob = Math.sin(time * 3) * 2;
      var size = Math.max(16, Math.min(24, (n || 60) * 0.34));
      var x = a.x, y = a.y - (n || 60) * 1.62 - size * 1.25 + bob;
      e.save();
      e.textAlign = "center"; e.textBaseline = "middle";
      e.font = "900 " + Math.round(size * 1.25) + "px Georgia, serif";
      e.lineWidth = 4; e.lineJoin = "round"; e.strokeStyle = "rgba(20,10,4,0.9)";
      var glyph = m === "progress" ? "?" : m;
      var col = m === "!" ? "#ffd24a" : m === "?" ? "#7dff9e" : "#b9c4cc";
      e.shadowColor = col; e.shadowBlur = m === "progress" ? 0 : 10;
      e.globalAlpha = m === "progress" ? 0.75 : 1;
      e.strokeText(glyph, x, y);
      e.shadowBlur = 0;
      e.fillStyle = col;
      e.fillText(glyph, x, y);
      e.restore();
    } catch (err) {}
  }

  function mainDoneQ(p, t) {
    var pr = p.progress || {}, need = t.need || {};
    if (need.boss === true) return !!(pr.bossDefeated || (pr.bosses && pr.bosses.veyra));
    if (typeof need.boss === "string") return !!(pr.bosses && pr.bosses[need.boss]);
    if (need.enter) return !!((pr.seen && pr.seen.entered && pr.seen.entered[need.enter]) || (need.orWaypoint && pr.waypoints && pr.waypoints[need.orWaypoint]));
    if (need.waypoint) return !!(pr.waypoints && pr.waypoints[need.waypoint]);
    return false;
  }
  function mainNow(p) {
    var mains = D().quests || [];
    for (var i = 0; i < mains.length; i++) {
      var t = mains[i];
      if (t && !mainDoneQ(p, t)) return { name: t.name, line: (t.track || t.text || "").replace(/\.$/, "") };
    }
    return { name: "The march", line: "The rift stone in Ashgate is warm" };
  }
  var trkEl = null, trkSig = "";
  function ensureTrkCss() {
    if (typeof document === "undefined" || document.getElementById("ab-sq-track-css")) return;
    var st = document.createElement("style");
    st.id = "ab-sq-track-css";
    st.textContent = [
      "#ab-side-track{display:flex;flex-direction:column;gap:1px;margin-top:2px;padding-top:2px;border-top:1px solid rgba(140,190,255,0.28);pointer-events:none;text-align:left}",
      "#ab-side-track .sq-row{display:flex;flex-direction:column;line-height:1.15;min-width:0}",
      "#ab-side-track .sq-h{font-size:9px;letter-spacing:.08em;text-transform:uppercase;font-weight:700;color:#9cc8ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#ab-side-track .sq-h.ready{color:#8ff0b0}",
      "#ab-side-track .sq-h.avail{color:#ffd24a}",
      "#ab-side-track .sq-h.main{color:#ffc76a}",
      "#ab-side-track .sq-l{font-size:10.5px;color:#e8dcc6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#ab-side-track .sq-more{font-size:9.5px;color:#b9c4cc}",
      "#ab-side-track .sq-h{letter-spacing:.03em}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(st);
  }
  function paintTracker() {
    if (typeof document === "undefined") return;
    var qt = document.getElementById("quest-track");
    var A = root.ASHBOUND, S = A && A.state;
    if (!qt || !S || !S.player) return;
    ensureTrkCss();
    if (!trkEl || !trkEl.isConnected || trkEl.parentNode !== qt) {
      trkEl = document.getElementById("ab-side-track") || document.createElement("span");
      trkEl.id = "ab-side-track";
      qt.appendChild(trkEl);
    }
    var show = S.mode === "play" && S.world && S.world.kind !== "rift";
    var all = show ? hudSides(S.player, S.world, 99) : [];
    /* r362 (Scott Dec 28, t2301u): all 3 side quests of the current act show on the HUD tracker, never behind "+N more in Journal".
       Carried-over side quests from other acts fill up to 4 side entries in total; any left over keep the "+N more in Journal" line. */
    var kick = document.getElementById("quest-kicker"), goal = document.getElementById("hud-goal");
    var head = kick ? (kick.textContent || "").trim().toLowerCase() : "";
    var headSide = all.find(function (r) { return r.name.toLowerCase() === head; }) || quests().find(function (q) { return q && q.name.toLowerCase() === head; });
    /* the headline already shows a side quest while you stand in its zone / town: don't repeat it below */
    var pool = headSide ? all.filter(function (r) { return r.name.toLowerCase() !== head; }) : all;
    var total = pool.length;
    var mainLine = null;
    if (headSide) {
      var mq = mainNow(S.player);
      if (mq) mainLine = mq;
    }
    var act = currentAct(S.player, S.world);
    var here = pool.filter(function (r) { return (r.act | 0) === (act | 0); });
    var carried = pool.filter(function (r) { return (r.act | 0) !== (act | 0); });
    var SIDE_CAP = 4;
    var room = Math.max(0, SIDE_CAP - (headSide ? 1 : 0) - here.length);
    var rows = here.concat(carried.slice(0, room));
    rows.sort(function (a, b) { return pool.indexOf(a) - pool.indexOf(b); });
    var sig = (mainLine ? "M:" + mainLine.name + ":" + mainLine.line + "|" : "") + rows.map(function (r) { return r.id + ":" + r.line + ":" + (r.ready ? 1 : 0) + (r.available ? "a" : ""); }).join("|") + "#" + total;
    if (sig === trkSig && trkEl.getAttribute("data-sig") === sig) return;
    trkSig = sig;
    trkEl.setAttribute("data-sig", sig);
    if (!rows.length && !mainLine) { trkEl.style.display = "none"; trkEl.innerHTML = ""; return; }
    trkEl.style.display = "";
    trkEl.innerHTML = (mainLine ? '<span class="sq-row" data-main="1"><span class="sq-h main">Main \u00b7 ' + esc(mainLine.name) + '</span><span class="sq-l">' + esc(mainLine.line) + '</span></span>' : "") + rows.map(function (r) {
      var cls = r.ready ? "ready" : r.available ? "avail" : "";
      var tag = r.ready ? "Side \u00b7 Turn in" : r.available ? "Side \u00b7 New" : "Side";
      return '<span class="sq-row" data-side="' + esc(r.id) + '"><span class="sq-h ' + cls + '">' + esc(tag + " \u00b7 " + r.name) + '</span><span class="sq-l">' + esc(r.line) + '</span></span>';
    }).join("") + (total > rows.length ? '<span class="sq-more">+' + (total - rows.length) + ' more in Journal</span>' : "");
  }
  if (typeof document !== "undefined" && root.setInterval) root.setInterval(function () { paintTracker(); showRestored(); }, 200);

  function migrateSave(dto) {
    if (!dto || !dto.player) return dto;
    var p = dto.player;
    p.progress = p.progress || {};
    if (!p.progress.sides || typeof p.progress.sides !== "object") p.progress.sides = {};
    ensureBoons(p);
    repairPermanent(p);
    return dto;
  }


  /* r363 (Scott Dec 28, t2303u): side-quest pickup / turn-in should not force the NPC's dialogue + service menu.
     Talking to an NPC that has a side quest to offer (step 0) or ready to turn in (objective done) opens this
     crisp prompt instead. Accept / Turn In applies the quest and closes straight back to the game.
     A small secondary button opens that NPC's normal menu only if the player wants it. */
  var promptEl = null, promptCtx = null;
  function sidePending(p, npcId) {
    if (!p || !npcId) return null;
    var q = quests().find(function (x) { return x && x.npc === npcId; });
    if (!q) return null;
    var sides = (p.progress && p.progress.sides) || {}, st = sides[q.id] || { step: 0, kills: 0 };
    if (st.paid || st.step >= 2) return null;
    if (st.step === 0) return { mode: (st.kills || 0) >= (q.need || 1) ? "offer" : "offer", q: q, st: st };
    if (st.step === 1 && (st.kills || 0) >= (q.need || 1)) return { mode: "turnin", q: q, st: st };
    return null;
  }
  function objectiveText(q) {
    return q.kind === "named" ? ("Slay " + (q.targetName || "the bounty") + " in " + zoneNameOf(q.zone) + ".")
      : ("Defeat " + (q.need || 1) + " in " + zoneNameOf(q.zone) + ".");
  }
  function ensurePromptCss() {
    if (typeof document === "undefined" || document.getElementById("ab-sqp-css")) return;
    var st = document.createElement("style");
    st.id = "ab-sqp-css";
    st.textContent = [
      "#ab-sq-prompt{position:fixed;inset:0;z-index:70;display:flex;align-items:center;justify-content:center;background:rgba(6,4,2,.45);padding:calc(8px + var(--safe-t,0px)) 10px 8px;box-sizing:border-box}",
      "#ab-sq-prompt .sqp-card{position:relative;box-sizing:border-box;width:min(460px, calc(100vw - 24px));max-height:calc(100vh - 20px);padding:10px 14px 10px;border-radius:12px;color:#fff1d6;font-family:var(--sans, sans-serif);"
        + "background:linear-gradient(180deg, rgba(52,33,17,.98), rgba(24,15,9,.98));border:1px solid #e0a452;box-shadow:0 0 0 2px #1a1410, 0 0 0 3px #6b4322, 0 0 22px rgba(255,160,60,.35), 0 14px 30px rgba(0,0,0,.55)}",
      "#ab-sq-prompt .sqp-k{font-size:10px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:#ffc76a;line-height:1.2}",
      "#ab-sq-prompt.turnin .sqp-k{color:#9ef5bc}",
      "#ab-sq-prompt .sqp-n{font-family:var(--serif, serif);font-size:17px;font-weight:700;line-height:1.2;color:#fff6e4;margin-top:1px}",
      "#ab-sq-prompt .sqp-by{font-size:11px;color:#e8c99a;margin-top:1px}",
      "#ab-sq-prompt .sqp-t{font-size:12.5px;line-height:1.3;color:#f3e2c4;margin:5px 0 0}",
      "#ab-sq-prompt .sqp-o{font-size:12px;line-height:1.3;color:#ffe2a8;margin:4px 0 0}",
      "#ab-sq-prompt .sqp-r{font-size:12px;line-height:1.3;color:#ffd59a;margin:2px 0 0}",
      "#ab-sq-prompt .sqp-b{display:flex;align-items:center;gap:8px;margin-top:9px}",
      "#ab-sq-prompt button{font:700 13px/1 var(--sans, sans-serif);border-radius:9px;padding:8px 14px;min-height:34px;cursor:pointer}",
      "#ab-sq-prompt .sqp-main{flex:1 1 auto;color:#2a1606;border:1px solid #ffd58a;background:linear-gradient(180deg,#ffc766,#e08a2c);box-shadow:0 2px 0 #6b3a10, inset 0 1px 0 rgba(255,255,255,.35)}",
      "#ab-sq-prompt.turnin .sqp-main{color:#06240f;border-color:#b6f5cc;background:linear-gradient(180deg,#9ff0b8,#3fb56a);box-shadow:0 2px 0 #1d5a32, inset 0 1px 0 rgba(255,255,255,.35)}",
      "#ab-sq-prompt .sqp-side{flex:0 0 auto;font-weight:600;font-size:12px;color:#f1dcb8;border:1px solid rgba(224,164,82,.6);background:rgba(30,19,11,.9)}",
      "#ab-sq-prompt .sqp-x{position:absolute;top:4px;right:6px;min-height:26px;padding:2px 8px;font-size:16px;line-height:1;color:#e8c99a;border:0;background:transparent}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(st);
  }
  function closeSidePrompt() {
    promptCtx = null;
    if (promptEl && promptEl.parentNode) promptEl.parentNode.removeChild(promptEl);
    promptEl = null;
  }
  function sidePromptOpen() { return !!(promptEl && promptEl.isConnected); }
  function renderSidePrompt(state, npc, pend, ctx) {
    ensurePromptCss();
    if (!promptEl || !promptEl.isConnected) {
      promptEl = document.createElement("div");
      promptEl.id = "ab-sq-prompt";
      promptEl.setAttribute("role", "dialog");
      document.body.appendChild(promptEl);
    }
    var q = pend.q, turnin = pend.mode === "turnin";
    promptEl.className = turnin ? "turnin" : "offer";
    promptEl.setAttribute("data-mode", pend.mode);
    promptEl.setAttribute("data-quest", q.id);
    promptEl.setAttribute("data-npc", npc.uid);
    var reward = rewardPreview(q, diffOf(state.player));
    var svc = ctx && ctx.serviceLabel;
    promptEl.innerHTML = '<div class="sqp-card">'
      + '<button type="button" class="sqp-x" data-sqp="close" aria-label="Close">\u00d7</button>'
      + '<div class="sqp-k">' + (turnin ? "Side quest ready to turn in" : "Side quest") + '</div>'
      + '<div class="sqp-n">' + esc(q.name) + '</div>'
      + '<div class="sqp-by">' + esc(npc.name || npcOf(q)) + '</div>'
      + '<p class="sqp-t">' + esc(turnin ? (q.thanks || "") : (q.offer || q.text || "")) + '</p>'
      + (turnin ? '' : '<div class="sqp-o">Objective: ' + esc(objectiveText(q)) + '</div>')
      + (reward ? '<div class="sqp-r">Reward: ' + esc(reward) + '</div>' : '')
      + '<div class="sqp-b"><button type="button" class="sqp-main" data-sqp="main">' + (turnin ? "Turn In" : "Accept Quest") + '</button>'
      + (svc ? '<button type="button" class="sqp-side" data-sqp="service">' + esc(svc) + '</button>' : '')
      + '</div></div>';
    promptCtx = { state: state, npc: npc, ctx: ctx, mode: pend.mode, id: q.id };
  }
  function onPromptClick(ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest("[data-sqp]") : null;
    if (!promptCtx) return;
    if (!b) { if (ev.target === promptEl) { ev.preventDefault(); ev.stopPropagation(); closeSidePrompt(); } return; }
    ev.preventDefault(); ev.stopPropagation();
    var pc = promptCtx, state = pc.state, npc = pc.npc, ctx = pc.ctx || {}, act = b.getAttribute("data-sqp");
    if (act === "close") { closeSidePrompt(); return; }
    if (act === "service") { closeSidePrompt(); if (ctx.openService) ctx.openService(npc); return; }
    if (act !== "main") return;
    var p = state.player;
    var q = quests().find(function (x) { return x && x.id === pc.id; });
    if (!q) { closeSidePrompt(); return; }
    var st = sideState(p, q);
    if (pc.mode === "offer") {
      if (st.step === 0) {
        st.step = 1;
        var readyNow = (st.kills || 0) >= (q.need || 1);
        announce(state, readyNow ? "ready" : "accepted", q,
          readyNow ? "Side quest ready to turn in" : "Side quest accepted",
          readyNow ? ("Return to " + npcOf(q) + " in " + townOf(q) + ".") : objectiveText(q));
        state.pendingSave = true;
      }
    } else {
      if (st.step === 1 && (st.kills || 0) >= (q.need || 1)) st.step = 2;
      if (st.step === 2 && !st.paid && ctx.pay) ctx.pay(npc.uid);
      state.pendingSave = true;
    }
    /* same NPC has another ready offer / turn-in? show it next; otherwise close cleanly back to the game */
    var next = sidePending(p, npc.uid);
    if (next && next.q.id !== pc.id) { renderSidePrompt(state, npc, next, ctx); return; }
    if (pc.mode === "offer" && next && next.mode === "turnin") { renderSidePrompt(state, npc, next, ctx); return; }
    closeSidePrompt();
    if (state.ui) state.ui.rev = (state.ui.rev || 0) + 1;
  }
  function bindPromptClicks() {
    if (typeof document === "undefined" || bindPromptClicks.done) return;
    bindPromptClicks.done = true;
    document.addEventListener("click", function (ev) { if (sidePromptOpen() && promptEl.contains(ev.target)) onPromptClick(ev); }, true);
    document.addEventListener("pointerdown", function (ev) { if (sidePromptOpen() && promptEl.contains(ev.target)) ev.stopPropagation(); }, true);
  }
  /* Called from the NPC interaction. Returns true when it opened the quest prompt (caller must not open the normal menu). */
  function offerSidePrompt(state, npc, ctx) {
    if (!state || !state.player || !npc || typeof document === "undefined") return false;
    var pend = sidePending(state.player, npc.uid);
    if (!pend) return false;
    bindPromptClicks();
    state.ui.talk = null;
    renderSidePrompt(state, npc, pend, ctx || {});
    if (state.sfx) state.sfx.push("story");
    return true;
  }

  root.ABCampaign = {
    quests: quests,
    questSkillPoints: questSkillPoints,
    skillReward: skillReward,
    maxQuestSkillPoints: maxQuestSkillPoints,
    repairPermanent: function (p) { return repairPermanent(p); },
    legalRarity: legalRarity,
    maxRarity: maxRarity,
    rewardMlvl: rewardMlvl,
    rewardPreview: rewardPreview,
    pickRune: pickRune,
    applyBoons: applyBoons,
    talk: talk,
    sidePending: sidePending,
    offerSidePrompt: offerSidePrompt,
    closeSidePrompt: closeSidePrompt,
    sidePromptOpen: sidePromptOpen,
    pay: pay,
    finishAllSides: finishAllSides,
    onKill: onKill,
    hudEntry: hudEntry,
    pointerSide: pointerSide,
    hudSides: hudSides,
    npcMark: npcMark,
    drawNpcMark: drawNpcMark,
    announcements: function () { return announceQueue.slice(); },
    questLogHtml: questLogHtml,
    migrateSave: migrateSave,
    setFilter: function (f) { filter = (f === "side" || f === "main") ? f : "all"; },
    getFilter: function () { return filter; }
  };
})(typeof window !== "undefined" ? window : self);
