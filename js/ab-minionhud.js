/* v94b N-MinionHudCounts (Scott Dec 21 t2002u): compact edge-hugging HUD minion count icons per active summon type.
   Hugs right edge below the minimap, out of the playfield, updates live on summon/death/zone change, hides when 0 minions are up. */
(function (root) {
  "use strict";
  var CSS_ID = "ab-minionhud-css";
  var EL_ID = "ab-minion-hud";
  var lastKey = "";

  function ensureCss() {
    if (document.getElementById(CSS_ID)) return;
    var s = document.createElement("style");
    s.id = CSS_ID;
    s.textContent = [
      "#" + EL_ID + "{position:absolute;top:calc(86px + var(--safe-t));right:calc(8px + var(--safe-r));z-index:4;display:flex;flex-direction:column;align-items:flex-end;gap:4px;pointer-events:none;max-width:110px}",
      "#" + EL_ID + ".hidden,body.panel-open #" + EL_ID + "{display:none!important}",
      "#" + EL_ID + " .mh-chip{display:inline-flex;align-items:center;gap:5px;padding:2px 7px 2px 3px;border-radius:14px;background:rgba(18,11,6,0.84);border:1px solid rgba(217,178,94,0.55);box-shadow:0 2px 6px rgba(0,0,0,0.65),inset 0 1px 0 rgba(255,220,160,0.16);color:#f3e6cc;font:700 11px/1 'AB Cinzel',Georgia,serif;letter-spacing:.02em;white-space:nowrap}",
      "#" + EL_ID + " .mh-ico{width:20px;height:20px;border-radius:50%;overflow:hidden;flex:0 0 20px;display:flex;align-items:center;justify-content:center;background:#1d140e;border:1px solid rgba(232,195,90,0.65);box-shadow:inset 0 0 4px rgba(0,0,0,0.7)}",
      "#" + EL_ID + " .mh-ico img{width:100%;height:100%;object-fit:cover;display:block}",
      "#" + EL_ID + " .mh-dot{width:10px;height:10px;border-radius:50%;display:block;box-shadow:0 0 5px currentColor}",
      "#" + EL_ID + " .mh-cnt{font-variant-numeric:tabular-nums;text-shadow:0 1px 2px rgba(0,0,0,0.9)}",
      "@media (max-height:420px){#" + EL_ID + "{top:calc(84px + var(--safe-t));gap:3px}#" + EL_ID + " .mh-chip{padding:1.5px 6px 1.5px 2.5px;font-size:10.5px}#" + EL_ID + " .mh-ico{width:18px;height:18px;flex-basis:18px}}"
    ].join("");
    document.head.appendChild(s);
  }

  function ensureEl() {
    var el = document.getElementById(EL_ID);
    if (el) return el;
    var hud = document.getElementById("hud");
    if (!hud) return null;
    ensureCss();
    el = document.createElement("div");
    el.id = EL_ID;
    el.className = "hidden";
    el.setAttribute("aria-label", "Active minions");
    hud.appendChild(el);
    return el;
  }

  var SPECIAL_MINION_SKILL = {
    resonance_chime: { skillId: "chorus", max: 1 },
    glass_shard: { skillId: "whistle", max: 4 },
    glass_amalgam: { skillId: "whistle", max: 1 },
    mere_colossus: { skillId: "mere_colossus", max: 1 }
  };

  function summonSkillFor(minionId) {
    var skills = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.skills) || [];
    var sp = SPECIAL_MINION_SKILL[minionId];
    if (sp) {
      for (var j = 0; j < skills.length; j++) if (skills[j] && skills[j].id === sp.skillId) return skills[j];
      return { id: sp.skillId, params: { max: sp.max } };
    }
    for (var i = 0; i < skills.length; i++) {
      var d = skills[i];
      if (d && d.behavior === "summon" && d.params && d.params.minion === minionId) return d;
    }
    return null;
  }

  function skillIconUrl(skillId) {
    if (!skillId) return null;
    var art = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.skillArt) || null;
    if (art && art.icons && art.icons[skillId]) return art.icons[skillId];
    if (root.ABSkillArt && typeof root.ABSkillArt.url === "function") return root.ABSkillArt.url(skillId);
    return null;
  }

  function maxFor(state, sk, minionId) {
    if (minionId && SPECIAL_MINION_SKILL[minionId]) return SPECIAL_MINION_SKILL[minionId].max;
    if (!sk || !sk.params || sk.params.max == null) return 0;
    var m = sk.params.max;
    var rank = (state.sheet && state.sheet.ranks && state.sheet.ranks[sk.id]) ||
               (state.player && state.player.skills && state.player.skills[sk.id]) || 1;
    var base = Array.isArray(m) ? Math.floor((m[0] || 0) + (m[1] || 0) * Math.max(0, rank - 1)) : Math.floor(+m || 0);
    var bonus = (state.sheet && state.sheet.mods && state.sheet.mods.maxMinions) || 0;
    var cap = Math.floor(base + bonus);
    return cap > 0 && cap < 50 ? cap : 0;
  }

  function esc(s) {
    return String(s || "").replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  function collect(state) {
    var friends = (state && state.world && state.world.friends) || [];
    var byId = Object.create(null);
    var order = [];
    for (var i = 0; i < friends.length; i++) {
      var f = friends[i];
      if (!f || f.dead || !(f.hp > 0) || f.hireling) continue;
      var id = f._abColossus ? "mere_colossus" : (f.minionId || f.name || "minion");
      if (!byId[id]) {
        var sk = summonSkillFor(id);
        byId[id] = {
          id: id,
          name: f.name || (sk && sk.name) || id,
          count: 0,
          max: maxFor(state, sk, id),
          skillId: sk ? sk.id : null,
          color: f.accent || f.color || "#7fd6ff"
        };
        order.push(id);
      }
      byId[id].count++;
    }
    return order.map(function (id) { return byId[id]; });
  }

  function update(state) {
    var el = ensureEl();
    if (!el) return;
    if (!state || state.mode !== "play" || !state.world) {
      if (lastKey !== "") { el.classList.add("hidden"); el.innerHTML = ""; lastKey = ""; }
      return;
    }
    var groups = collect(state);
    if (!groups.length) {
      if (lastKey !== "") { el.classList.add("hidden"); el.innerHTML = ""; lastKey = ""; }
      return;
    }
    var key = groups.map(function (g) { return g.id + ":" + g.count + "/" + g.max; }).join("|");
    if (key === lastKey) return;
    lastKey = key;
    el.innerHTML = groups.map(function (g) {
      var url = skillIconUrl(g.skillId);
      var ico = url
        ? '<img src="' + esc(url) + '" alt="" loading="eager">'
        : '<i class="mh-dot" style="background:' + esc(g.color) + ';color:' + esc(g.color) + '"></i>';
      var txt = g.max > 0 ? (g.count + "/" + g.max) : String(g.count);
      var lab = g.name + ": " + txt;
      return '<div class="mh-chip" data-minion="' + esc(g.id) + '" title="' + esc(lab) + '" aria-label="' + esc(lab) + '">' +
        '<span class="mh-ico">' + ico + '</span>' +
        '<span class="mh-cnt">' + esc(txt) + '</span>' +
      '</div>';
    }).join("");
    var mm = document.getElementById("minimap");
    if (mm) { var mr = mm.getBoundingClientRect(); if (mr.height > 0) el.style.top = Math.ceil(mr.bottom + 6) + "px"; }
    el.classList.remove("hidden");
  }

  root.ABMinionHud = { update: update, collect: collect };
})(typeof window !== "undefined" ? window : globalThis);
