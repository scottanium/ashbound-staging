/* v94b TTPC-155: Cached offscreen worn-gear visuals for all 5 Class Weapons, Uniques,
   Ashen Uniques, and Sets. Baked ONCE per hero composite in js/ab-heroreal.js (0 per-frame
   re-bakes), with pre-cached ground/body set auras and subtle prismatic/ember glints in Dn0. */
(function (w) {
  "use strict";

  var CLASS_WEAPONS = {
    kilns_due: {
      id: "kilns_due", name: "Kiln's Due", style: "kilns_due", elem: "fire",
      c1: "#ff4e14", c2: "#ffb84d", c3: "#fff3cc", metal: "#3d3330", glint: "#ff9b42"
    },
    mereheart: {
      id: "mereheart", name: "Mereheart", style: "mereheart", elem: "cold",
      c1: "#4ec8f5", c2: "#a8ecff", c3: "#f4fdff", metal: "#6a7b8c", glint: "#9ae8ff"
    },
    rowmother: {
      id: "rowmother", name: "Rowmother", style: "rowmother", elem: "poison",
      c1: "#25b854", c2: "#7cf080", c3: "#e4ffcf", metal: "#2d382c", glint: "#68f084"
    },
    unspent_cut: {
      id: "unspent_cut", name: "The Unspent Cut", style: "unspent_cut", elem: "blood",
      c1: "#c81e34", c2: "#ff5c6c", c3: "#ffd8dc", metal: "#464d56", glint: "#ff6676"
    },
    unrung: {
      id: "unrung", name: "The Unrung", style: "unrung", elem: "lightning",
      c1: "#4a8ef5", c2: "#9cd4ff", c3: "#f2faff", metal: "#7a6646", glint: "#88c8ff"
    }
  };

  var SET_THEMES = {
    ashmarch_sentinel: { primary: "#2fd68a", accent: "#ff9442", glow: "47,214,138" },
    saltglass_pair:    { primary: "#2cd8a4", accent: "#7ceeff", glow: "44,216,164" },
    briar_three:       { primary: "#28c864", accent: "#a4ff78", glow: "40,200,100" },
    march_pair:        { primary: "#38cc84", accent: "#e8be68", glow: "56,204,132" },
    orchard_lamp:      { primary: "#36d47e", accent: "#ffbe52", glow: "54,212,126" },
    wrapped_bells:     { primary: "#40d0a8", accent: "#84c4ff", glow: "64,208,168" },
    pale_watch:        { primary: "#52e0b4", accent: "#c8f2ff", glow: "82,224,180" },
    name_oath:         { primary: "#34d28a", accent: "#f09a68", glow: "52,210,138" },
    _default:          { primary: "#32d488", accent: "#b8ffd8", glow: "50,212,136" }
  };

  var ELEM_COLORS = {
    fire:      { c1: "#ff5a18", c2: "#ffc05c", c3: "#fff2cc" },
    cold:      { c1: "#48b8f0", c2: "#a8e8ff", c3: "#eefbff" },
    lightning: { c1: "#5c92ff", c2: "#b4d6ff", c3: "#f2f8ff" },
    poison:    { c1: "#2ec458", c2: "#88f288", c3: "#e4ffd8" },
    blood:     { c1: "#cc2238", c2: "#ff6678", c3: "#ffd8dc" },
    ashen:     { c1: "#e87020", c2: "#ffc868", c3: "#fff0c8" },
    unique:    { c1: "#c8963e", c2: "#f5d482", c3: "#fff5d4" }
  };

  var SLOTS = ["weapon", "offhand", "armor", "helm", "gloves", "boots", "belt", "amulet", "ring1", "ring2"];
  var auraCache = new Map();
  var glintSprite = null;
  var lastDesc = null;
  var lastDescSig = "";
  var paintCalls = 0;

  function lowFx() {
    var C = w.ASHBOUND_CONFIG || {};
    if (C.LOW_FX) return true;
    try {
      if (w.matchMedia && w.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
    } catch (e) {}
    return false;
  }

  function itemUid(it) {
    return (it && (it.uniqueId || it.id || it.baseId)) || "";
  }

  function isAshen(it) {
    if (!it) return false;
    var id = itemUid(it);
    return !!(it.ashen || it.isAshen || it.rarity === "ashen" || /^ashen_/i.test(id));
  }

  function isClassWeapon(it) {
    if (!it) return false;
    var id = itemUid(it);
    return !!(CLASS_WEAPONS[id] || it.classWeapon || it.rarity === "classweapon");
  }

  function isUnique(it) {
    if (!it) return false;
    return !!(it.uniqueId || it.rarity === "unique" || it.rarity === "mythic" || it.rarity === "ashen" || isAshen(it) || isClassWeapon(it));
  }

  function isSetItem(it) {
    return !!(it && (it.setId || it.rarity === "set"));
  }

  function inferElem(it) {
    if (!it) return null;
    var id = itemUid(it);
    if (CLASS_WEAPONS[id]) return CLASS_WEAPONS[id].elem;
    if (it.elem && ELEM_COLORS[it.elem]) return it.elem;
    if (it.element && ELEM_COLORS[it.element]) return it.element;
    var blob = ((it.name || "") + " " + id + " " + (it.baseId || "")).toLowerCase();
    if (/kiln|ember|cinder|flame|fire|coal|hearth|ash|burn|pyre|sun/.test(blob)) return "fire";
    if (/frost|ice|cold|mere|glacial|rime|winter|pale|snow/.test(blob)) return "cold";
    if (/storm|bell|spark|bolt|thunder|lightning|arc|unrung|choir/.test(blob)) return "lightning";
    if (/briar|venom|poison|blight|thorn|rot|spore|rowmother/.test(blob)) return "poison";
    if (/blood|crimson|cut|fang|bleed|reaver|gore/.test(blob)) return "blood";
    return null;
  }

  function weaponKind(it) {
    if (!it) return "sword";
    var id = itemUid(it);
    if (CLASS_WEAPONS[id]) return CLASS_WEAPONS[id].style;
    var k = (it.kind || "").toLowerCase();
    var b = (it.baseId || "").toLowerCase();
    if (k === "wand" || /wand/.test(b)) return "wand";
    if (k === "staff" || /staff|stave/.test(b)) return "staff";
    if (k === "dagger" || /dirk|knife|dagger|fang|tooth|cut/.test(b)) return "dagger";
    if (k === "mace" || /maul|mallet|mace|hammer/.test(b)) return "mace";
    if (k === "bow" || /bow/.test(b)) return "bow";
    return "sword";
  }

  function offhandKind(it) {
    if (!it) return null;
    var k = (it.kind || "").toLowerCase();
    var b = (it.baseId || "").toLowerCase();
    if (k === "shield" || /shield|buckler|aegis|bulwark|door/.test(b)) return "shield";
    if (k === "focus" || k === "orb" || /orb|focus|lantern|lamp|censer|tome|charm/.test(b)) return "orb";
    return "orb";
  }

  function describe(heroType, player) {
    if (!player || !player.equipment) return null;
    var eq = player.equipment;
    var sigParts = [heroType || "warden"];
    var setCounts = {};
    var ashenCount = 0;
    var uniqueCount = 0;
    var setPieces = 0;

    for (var i = 0; i < SLOTS.length; i++) {
      var sl = SLOTS[i], it = eq[sl];
      if (!it) continue;
      var uid = itemUid(it);
      var rar = it.rarity || "";
      var ash = isAshen(it) ? 1 : 0;
      var sid = it.setId || "";
      var stg = (it.awaken && typeof it.awaken === "object") ? (it.awaken.stage || 0) : 0;
      sigParts.push(sl + ":" + uid + ":" + rar + ":" + ash + ":" + sid + ":" + stg);
      if (sid) { setCounts[sid] = (setCounts[sid] || 0) + 1; setPieces++; }
      if (ash) ashenCount++;
      if (isUnique(it)) uniqueCount++;
    }

    var sig = sigParts.join("|");
    if (sig === lastDescSig && lastDesc) return lastDesc;

    var wpn = eq.weapon || null;
    var off = eq.offhand || null;
    var arm = eq.armor || null;
    var hlm = eq.helm || null;

    var cw = wpn && CLASS_WEAPONS[itemUid(wpn)] ? CLASS_WEAPONS[itemUid(wpn)] : null;
    var wpnVis = null;
    if (wpn && (cw || isUnique(wpn) || isSetItem(wpn))) {
      var wAsh = isAshen(wpn);
      var wSet = isSetItem(wpn);
      var wElem = inferElem(wpn) || (wAsh ? "ashen" : (wSet ? null : "unique"));
      var pal = cw || (wSet ? {
        c1: (SET_THEMES[wpn.setId] || SET_THEMES._default).primary,
        c2: (SET_THEMES[wpn.setId] || SET_THEMES._default).accent,
        c3: "#e8fff4", metal: "#3c4b44"
      } : Object.assign({ metal: wAsh ? "#362c28" : "#564c3e" }, ELEM_COLORS[wElem] || ELEM_COLORS.unique));
      wpnVis = {
        id: itemUid(wpn),
        kind: weaponKind(wpn),
        isClassWeapon: !!cw,
        isAshen: wAsh,
        isSet: wSet,
        isUnique: isUnique(wpn),
        elem: wElem,
        pal: pal
      };
    }

    var offVis = null;
    if (off && (isUnique(off) || isSetItem(off))) {
      var oAsh = isAshen(off);
      var oSet = isSetItem(off);
      var oElem = inferElem(off) || (oAsh ? "ashen" : "unique");
      var oPal = oSet
        ? { c1: (SET_THEMES[off.setId] || SET_THEMES._default).primary, c2: (SET_THEMES[off.setId] || SET_THEMES._default).accent, c3: "#e8fff4" }
        : (ELEM_COLORS[oElem] || ELEM_COLORS.unique);
      offVis = {
        id: itemUid(off),
        kind: offhandKind(off),
        isAshen: oAsh,
        isSet: oSet,
        elem: oElem,
        pal: oPal
      };
    }

    var bestSet = null;
    var setIds = Object.keys(setCounts).sort();
    for (var j = 0; j < setIds.length; j++) {
      var sKey = setIds[j], cnt = setCounts[sKey];
      if (!bestSet || cnt > bestSet.count) {
        bestSet = { id: sKey, count: cnt, theme: SET_THEMES[sKey] || SET_THEMES._default };
      }
    }

    var armorVis = null;
    if (arm && (isAshen(arm) || isSetItem(arm) || isUnique(arm))) {
      armorVis = {
        id: itemUid(arm),
        isAshen: isAshen(arm),
        isSet: isSetItem(arm),
        setId: arm.setId || null,
        elem: inferElem(arm)
      };
    }

    var helmVis = null;
    if (hlm && (isAshen(hlm) || isSetItem(hlm) || isUnique(hlm))) {
      helmVis = {
        id: itemUid(hlm),
        isAshen: isAshen(hlm),
        isSet: isSetItem(hlm),
        setId: hlm.setId || null,
        elem: inferElem(hlm)
      };
    }

    var hasAny = !!(wpnVis || offVis || armorVis || helmVis || ashenCount > 0 || setPieces > 0);
    var desc = {
      key: hasAny ? sig : "-",
      active: hasAny,
      weapon: wpnVis,
      offhand: offVis,
      armor: armorVis,
      helm: helmVis,
      ashenCount: ashenCount,
      uniqueCount: uniqueCount,
      setPieces: setPieces,
      bestSet: bestSet,
      auraTier: bestSet ? (bestSet.count >= 4 ? 2 : (bestSet.count >= 2 ? 1 : 0)) : 0
    };
    lastDescSig = sig;
    lastDesc = desc;
    return desc;
  }

  /* Compute 1x hero-space anchors from dir (0=down, CCW), anim, fr */
  function anchors(info) {
    var ang = Math.PI / 2 - info.dir * (Math.PI / 4);
    var fx = Math.cos(ang), fy = Math.sin(ang);
    var rx = -fy, ry = fx; /* hero's right hand side */
    var ch = info.charH || 148;
    var footX = info.footX, footY = info.footY;
    var phase = (info.frames > 1) ? (info.fr / info.frames) * Math.PI * 2 : 0;
    var bob = (info.anim === "walk" || info.anim === "run") ? Math.sin(phase) * 2.2 : Math.sin(phase) * 0.7;
    var swing = (info.anim === "strike" || info.anim === "heavy" || info.anim === "slam" || info.anim === "cast")
      ? Math.sin(phase) * 0.75 : 0;

    var waistY = footY - ch * 0.44 + bob;
    var chestY = footY - ch * 0.62 + bob;
    var headY  = footY - ch * 0.84 + bob;

    /* Weapon hand (right side + slight forward reach) */
    var handX = footX + rx * 20 + fx * (10 + swing * 12);
    var handY = waistY + ry * 7 + fy * (5 + swing * 5);

    /* Offhand (left side + slight forward) */
    var offX = footX - rx * 19 + fx * 8;
    var offY = waistY - ry * 6 + fy * 4;

    /* Weapon blade orientation: angled naturally outward & slightly upward in idle, pitched in strike */
    var wAngle = Math.atan2(-0.85 + fy * 0.35 + swing * 0.55, rx * 0.72 + fx * 0.55);

    return {
      fx: fx, fy: fy, rx: rx, ry: ry, ch: ch,
      footX: footX, footY: footY, waistY: waistY, chestY: chestY, headY: headY,
      handX: handX, handY: handY, offX: offX, offY: offY,
      wAngle: wAngle, bob: bob, swing: swing,
      weaponInFront: (fy >= -0.35 || rx * rx > 0.35),
      offInFront: (fy >= -0.25)
    };
  }

  function strokeLine(g, x1, y1, x2, y2, wPx, col) {
    g.strokeStyle = col; g.lineWidth = wPx; g.lineCap = "round"; g.lineJoin = "round";
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }

  /* ---- Signature Class Weapon Renderers (in local hand space, +Y is down, -Y is blade tip) ---- */
  function drawKilnsDue(g, pal) {
    /* Pommel & wrapped grip */
    strokeLine(g, 0, 12, 0, -2, 3.6, "#2a1f1c");
    g.fillStyle = "#c88642";
    g.beginPath(); g.arc(0, 13.5, 3.2, 0, Math.PI * 2); g.fill();
    /* Heavy flanged iron crossguard with ember rivets */
    g.fillStyle = "#3a302d";
    g.beginPath();
    g.moveTo(-11, -1); g.lineTo(-4, -4); g.lineTo(4, -4); g.lineTo(11, -1);
    g.lineTo(9, 2.5); g.lineTo(-9, 2.5); g.closePath(); g.fill();
    g.fillStyle = pal.c2;
    g.beginPath(); g.arc(-6.5, -0.5, 1.4, 0, Math.PI * 2); g.arc(6.5, -0.5, 1.4, 0, Math.PI * 2); g.fill();
    /* Broad ember-forged greatsword blade */
    var bg = g.createLinearGradient(-7, -56, 7, -4);
    bg.addColorStop(0, "#5c4e4a"); bg.addColorStop(0.45, "#2f2624"); bg.addColorStop(1, "#4e413c");
    g.fillStyle = bg;
    g.beginPath();
    g.moveTo(-6.2, -3); g.lineTo(-5.4, -44); g.lineTo(0, -58); g.lineTo(5.4, -44); g.lineTo(6.2, -3);
    g.closePath(); g.fill();
    /* Glowing kiln fuller down the center */
    var fg = g.createLinearGradient(0, -50, 0, -6);
    fg.addColorStop(0, pal.c3); fg.addColorStop(0.4, pal.c2); fg.addColorStop(1, pal.c1);
    strokeLine(g, 0, -7, 0, -47, 3.4, pal.c1);
    strokeLine(g, 0, -9, 0, -45, 1.7, fg);
    /* Hot edge bevel highlight */
    strokeLine(g, -4.6, -12, -4.0, -42, 1.0, "rgba(255,214,150,0.65)");
  }

  function drawMereheart(g, pal) {
    /* 1-handed crystalline spire wand: slender slate shaft + reed-teal cord wrap */
    var sg = g.createLinearGradient(-2, 10, 2, -26);
    sg.addColorStop(0, "#3b4852"); sg.addColorStop(0.5, "#6f8290"); sg.addColorStop(1, "#a4bcc8");
    strokeLine(g, 0, 10, 0, -25, 3.2, sg);
    /* Reed-teal grip wraps */
    strokeLine(g, -2.2, 5, 2.2, 3, 1.5, "#2c8a7c");
    strokeLine(g, -2.2, 0, 2.2, -2, 1.5, "#2c8a7c");
    /* Silver prong cradle */
    g.strokeStyle = "#b8d4e0"; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(-4.5, -24); g.quadraticCurveTo(0, -20, 4.5, -24); g.stroke();
    /* Faceted pale-frost crystalline spire */
    var cg = g.createLinearGradient(-5, -48, 5, -24);
    cg.addColorStop(0, pal.c3); cg.addColorStop(0.45, pal.c2); cg.addColorStop(1, pal.c1);
    g.fillStyle = cg;
    g.beginPath();
    g.moveTo(0, -48); g.lineTo(5.6, -33); g.lineTo(3.2, -24); g.lineTo(-3.2, -24); g.lineTo(-5.6, -33);
    g.closePath(); g.fill();
    /* Inner frost facet highlight */
    g.fillStyle = "rgba(255,255,255,0.8)";
    g.beginPath(); g.moveTo(0, -46); g.lineTo(2.1, -33); g.lineTo(0, -26); g.lineTo(-1.4, -33); g.closePath(); g.fill();
    /* Twin floating frost shards */
    g.fillStyle = pal.c2;
    g.beginPath(); g.moveTo(-8.5, -36); g.lineTo(-6.5, -39); g.lineTo(-5.5, -35); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(8.5, -34); g.lineTo(6.5, -37); g.lineTo(5.5, -33); g.closePath(); g.fill();
  }

  function drawRowmother(g, pal) {
    /* Briar-wrapped grip & thorny vine crossguard */
    strokeLine(g, 0, 9, 0, -2, 3.2, "#2c241b");
    g.strokeStyle = "#3c5e2c"; g.lineWidth = 2.0;
    g.beginPath(); g.moveTo(-7, -2); g.quadraticCurveTo(0, -6, 8, -1); g.stroke();
    /* Curved crescent poison blade */
    var bg = g.createLinearGradient(-6, -38, 8, -3);
    bg.addColorStop(0, "#1f2e22"); bg.addColorStop(0.55, "#364c38"); bg.addColorStop(1, "#1e2a20");
    g.fillStyle = bg;
    g.beginPath();
    g.moveTo(-3.5, -3);
    g.quadraticCurveTo(-7.5, -20, 4.5, -38);
    g.quadraticCurveTo(3.5, -20, 4.2, -3);
    g.closePath(); g.fill();
    /* Glowing briar-venom veins & poisoned outer edge */
    g.strokeStyle = pal.c1; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(-2.2, -6); g.quadraticCurveTo(-5.2, -20, 3.6, -35); g.stroke();
    g.strokeStyle = pal.c2; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-1.0, -9); g.quadraticCurveTo(-2.5, -20, 3.0, -33); g.stroke();
    /* Venom tip bead */
    g.fillStyle = pal.c3;
    g.beginPath(); g.arc(4.2, -37, 1.8, 0, Math.PI * 2); g.fill();
  }

  function drawUnspentCut(g, pal) {
    /* Hooked knuckle-guard & grip */
    strokeLine(g, 0, 10, 0, -2, 3.2, "#2b2226");
    g.strokeStyle = "#626a74"; g.lineWidth = 2.1;
    g.beginPath(); g.moveTo(-7, -1); g.lineTo(7, -2); g.quadraticCurveTo(9, 4, 4, 9); g.stroke();
    /* Serrated reaver dagger blade */
    g.fillStyle = "#48505a";
    g.beginPath();
    g.moveTo(-4.0, -2);
    g.lineTo(-4.5, -10); g.lineTo(-2.2, -13);
    g.lineTo(-4.6, -18); g.lineTo(-2.0, -21);
    g.lineTo(-4.2, -27); g.lineTo(-1.5, -30);
    g.lineTo(0.8, -39);
    g.lineTo(4.6, -24); g.lineTo(4.2, -2);
    g.closePath(); g.fill();
    /* Crimson bloodline vein */
    strokeLine(g, 0.8, -5, 0.8, -34, 2.3, pal.c1);
    strokeLine(g, 0.8, -7, 0.8, -32, 1.1, pal.c2);
    g.fillStyle = pal.c3;
    g.beginPath(); g.arc(0.8, -36, 1.5, 0, Math.PI * 2); g.fill();
  }

  function drawUnrung(g, pal) {
    /* Tall bronze-and-obsidian stave */
    var sg = g.createLinearGradient(-2, 24, 2, -34);
    sg.addColorStop(0, "#3b3022"); sg.addColorStop(0.5, "#7d6442"); sg.addColorStop(1, "#bfa06a");
    strokeLine(g, 0, 22, 0, -32, 3.6, sg);
    /* Twin-prong lightning tuning fork */
    g.strokeStyle = "#b89658"; g.lineWidth = 2.6; g.lineCap = "round";
    g.beginPath();
    g.moveTo(0, -31); g.quadraticCurveTo(-9, -36, -8, -54);
    g.moveTo(0, -31); g.quadraticCurveTo(9, -36, 8, -54);
    g.stroke();
    /* Suspended cracked storm-bell between prongs */
    var bellG = g.createLinearGradient(-4, -46, 4, -36);
    bellG.addColorStop(0, "#d8b872"); bellG.addColorStop(1, "#6b5028");
    g.fillStyle = bellG;
    g.beginPath();
    g.moveTo(-2.5, -45); g.lineTo(2.5, -45); g.lineTo(4.6, -37); g.lineTo(-4.6, -37); g.closePath(); g.fill();
    /* Crackling arc-lightning across the fork tips */
    g.strokeStyle = pal.c1; g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(-8, -51); g.lineTo(-3, -47); g.lineTo(2, -53); g.lineTo(8, -50); g.stroke();
    g.strokeStyle = pal.c3; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-8, -51); g.lineTo(-3, -47); g.lineTo(2, -53); g.lineTo(8, -50); g.stroke();
  }

  function drawGenericWeapon(g, wv) {
    var pal = wv.pal;
    var k = wv.kind;
    if (k === "staff") {
      strokeLine(g, 0, 20, 0, -40, 3.4, pal.metal || "#4d3e34");
      g.fillStyle = pal.c1;
      g.beginPath(); g.arc(0, -44, 6.0, 0, Math.PI * 2); g.fill();
      g.fillStyle = pal.c2;
      g.beginPath(); g.arc(-1, -45, 3.6, 0, Math.PI * 2); g.fill();
      g.fillStyle = pal.c3;
      g.beginPath(); g.arc(-1.5, -46, 1.6, 0, Math.PI * 2); g.fill();
    } else if (k === "wand") {
      strokeLine(g, 0, 9, 0, -24, 2.8, pal.metal || "#5a4d42");
      g.fillStyle = pal.c1;
      g.beginPath(); g.moveTo(0, -38); g.lineTo(4.5, -26); g.lineTo(0, -21); g.lineTo(-4.5, -26); g.closePath(); g.fill();
      g.fillStyle = pal.c3;
      g.beginPath(); g.arc(0, -29, 1.8, 0, Math.PI * 2); g.fill();
    } else if (k === "dagger") {
      strokeLine(g, 0, 8, 0, -2, 2.8, "#2c2420");
      strokeLine(g, -5.5, -2, 5.5, -2, 2.2, pal.c1);
      g.fillStyle = pal.metal || "#4a4e56";
      g.beginPath(); g.moveTo(-3.4, -2); g.lineTo(0, -33); g.lineTo(3.4, -2); g.closePath(); g.fill();
      strokeLine(g, 0, -5, 0, -29, 1.6, pal.c2);
    } else if (k === "mace") {
      strokeLine(g, 0, 14, 0, -32, 3.4, "#3b2c24");
      g.fillStyle = pal.metal || "#4a423e";
      g.beginPath(); g.roundRect(-8, -44, 16, 14, 3); g.fill();
      g.strokeStyle = pal.c2; g.lineWidth = 1.6;
      g.strokeRect(-7.5, -43.5, 15, 13);
      strokeLine(g, -5, -37, 5, -37, 2.2, pal.c1);
    } else if (k === "bow") {
      g.strokeStyle = pal.c1; g.lineWidth = 3.0;
      g.beginPath(); g.arc(-6, -12, 24, -Math.PI * 0.42, Math.PI * 0.42); g.stroke();
      g.strokeStyle = pal.c3; g.lineWidth = 1.0;
      g.beginPath(); g.moveTo(0, -35); g.lineTo(0, 11); g.stroke();
    } else {
      /* Sword / saber */
      strokeLine(g, 0, 10, 0, -2, 3.0, "#2c221e");
      strokeLine(g, -8, -2, 8, -2, 2.6, pal.c1);
      g.fillStyle = pal.metal || "#555a62";
      g.beginPath(); g.moveTo(-4.4, -3); g.lineTo(-3.4, -38); g.lineTo(0, -48); g.lineTo(3.4, -38); g.lineTo(4.4, -3); g.closePath(); g.fill();
      strokeLine(g, 0, -6, 0, -42, 1.9, pal.c2);
    }
    /* Ashen unique warm ash-gold ember edge glow */
    if (wv.isAshen) {
      g.strokeStyle = "rgba(255,196,96,0.85)";
      g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(-2.5, -8); g.lineTo(0, -36); g.lineTo(2.5, -8); g.stroke();
    }
  }

  function drawOffhand(g, ov, ax, ay) {
    g.save();
    g.translate(ax, ay);
    var pal = ov.pal;
    if (ov.kind === "shield") {
      g.fillStyle = ov.isAshen ? "#2e2420" : "#303a38";
      g.beginPath();
      g.moveTo(0, -13); g.lineTo(10, -8); g.lineTo(8, 7); g.lineTo(0, 14); g.lineTo(-8, 7); g.lineTo(-10, -8);
      g.closePath(); g.fill();
      g.strokeStyle = pal.c2; g.lineWidth = 2.2; g.stroke();
      g.fillStyle = pal.c1;
      g.beginPath(); g.arc(0, 0, 3.6, 0, Math.PI * 2); g.fill();
      g.fillStyle = pal.c3;
      g.beginPath(); g.arc(-0.8, -0.8, 1.5, 0, Math.PI * 2); g.fill();
    } else {
      /* Caster focus / orb */
      var rg = g.createRadialGradient(-2, -2, 1, 0, 0, 8.5);
      rg.addColorStop(0, pal.c3); rg.addColorStop(0.5, pal.c2); rg.addColorStop(1, pal.c1);
      g.fillStyle = rg;
      g.beginPath(); g.arc(0, 0, 7.2, 0, Math.PI * 2); g.fill();
      g.strokeStyle = ov.isAshen ? "#ffd07a" : pal.c3; g.lineWidth = 1.2;
      g.beginPath(); g.arc(0, 0, 8.4, 0, Math.PI * 2); g.stroke();
    }
    g.restore();
  }

  /* Paint subtle armor trim, shoulder pauldrons, and helm crest accents onto the hero composite */
  function drawBodyAccents(g, anc, worn) {
    var setTheme = worn.bestSet ? worn.bestSet.theme : null;
    var hasSetTrim = !!(setTheme && (worn.setPieces >= 1 || (worn.armor && worn.armor.isSet) || (worn.helm && worn.helm.isSet)));
    var hasAshenTrim = !!(worn.ashenCount > 0 || (worn.armor && worn.armor.isAshen) || (worn.helm && worn.helm.isAshen));
    var hasUniqueArmor = !!(worn.armor && !worn.armor.isSet && !worn.armor.isAshen);

    var trimCol = hasSetTrim ? setTheme.primary : (hasAshenTrim ? "#ff9a3c" : (hasUniqueArmor ? "#e5be6a" : null));
    var hiCol   = hasSetTrim ? setTheme.accent  : (hasAshenTrim ? "#ffe090" : (hasUniqueArmor ? "#fff0be" : null));
    if (!trimCol) return;

    /* 1. Masked subtle tint along hero's existing torso silhouette (source-atop keeps it cleanly inside sprite!) */
    g.save();
    g.globalCompositeOperation = "source-atop";
    var torsoG = g.createLinearGradient(anc.footX - 24, anc.chestY - 12, anc.footX + 24, anc.waistY + 18);
    torsoG.addColorStop(0, trimCol);
    torsoG.addColorStop(0.5, hiCol);
    torsoG.addColorStop(1, "rgba(0,0,0,0)");
    g.globalAlpha = hasSetTrim ? 0.28 : (hasAshenTrim ? 0.26 : 0.18);
    g.fillStyle = torsoG;
    g.fillRect(anc.footX - 28, anc.chestY - 14, 56, 48);
    g.restore();

    /* 2. Sculpted angled shoulder armor caps & chest trim chevron */
    var sLx = anc.footX - anc.rx * 15, sLy = anc.chestY - anc.ry * 3 - 6;
    var sRx = anc.footX + anc.rx * 15, sRy = anc.chestY + anc.ry * 3 - 6;
    g.save();
    [ [sLx, sLy, -1], [sRx, sRy, 1] ].forEach(function (pt) {
      var sx = pt[0], sy = pt[1], side = pt[2];
      g.fillStyle = hasAshenTrim ? "#362720" : "#20322a";
      g.beginPath();
      g.moveTo(sx - side * 5, sy - 3);
      g.quadraticCurveTo(sx + side * 4, sy - 6, sx + side * 8, sy + 2);
      g.quadraticCurveTo(sx + side * 2, sy + 5, sx - side * 5, sy + 2);
      g.closePath();
      g.fill();
      g.strokeStyle = trimCol; g.lineWidth = 1.7; g.stroke();
      /* Subtle upper bevel ridge */
      g.strokeStyle = hiCol; g.lineWidth = 1.1; g.globalAlpha = 0.8;
      g.beginPath();
      g.moveTo(sx - side * 3, sy - 2.5);
      g.quadraticCurveTo(sx + side * 3, sy - 4.2, sx + side * 6, sy + 0.5);
      g.stroke();
      g.globalAlpha = 1;
    });
    /* Chest/cloak emerald or ash-gold trim clasp */
    g.strokeStyle = trimCol; g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(anc.footX - 8, anc.chestY + 2);
    g.lineTo(anc.footX, anc.chestY + 11);
    g.lineTo(anc.footX + 8, anc.chestY + 2);
    g.stroke();

    /* 3. Helm crest / crown accent when wearing unique, ashen, or set helm (or 2+ set) */
    if (worn.helm || (worn.bestSet && worn.bestSet.count >= 2)) {
      var hCol = (worn.helm && worn.helm.isAshen) ? "#ffb85c" : (setTheme ? setTheme.primary : hiCol);
      var hHi  = (worn.helm && worn.helm.isAshen) ? "#fff0c4" : (setTheme ? setTheme.accent  : "#fff6d6");
      g.fillStyle = hCol;
      g.beginPath();
      g.moveTo(anc.footX - 7, anc.headY - 2);
      g.lineTo(anc.footX, anc.headY - 11);
      g.lineTo(anc.footX + 7, anc.headY - 2);
      g.lineTo(anc.footX, anc.headY - 5);
      g.closePath(); g.fill();
      g.fillStyle = hHi;
      g.beginPath(); g.arc(anc.footX, anc.headY - 7.5, 1.9, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }

  /* Main composite bake entry point (called ONCE per cached composite in js/ab-heroreal.js) */
  function paintComposite(g, c, info) {
    var worn = info && info.worn;
    if (!worn || !worn.active) return;
    paintCalls++;
    var P = info.px || 1;
    var anc = anchors(info);

    g.save();
    if (P !== 1) g.scale(P, P);

    /* Body / armor / shoulder / helm accents */
    if (!info.hasBakedSet) {
      drawBodyAccents(g, anc, worn);
    }

    /* Offhand unique / set visual */
    if (worn.offhand) {
      drawOffhand(g, worn.offhand, anc.offX, anc.offY);
    }

    /* Weapon visual: always draw our signature weapon unless Warden already has a baked Blender layer for kilns_due */
    if (worn.weapon && !(info.hasBakedWeapon && worn.weapon.id === "kilns_due")) {
      g.save();
      g.translate(anc.handX, anc.handY);
      g.rotate(anc.wAngle);
      var st = worn.weapon.kind;
      if (st === "kilns_due")        drawKilnsDue(g, worn.weapon.pal);
      else if (st === "mereheart")   drawMereheart(g, worn.weapon.pal);
      else if (st === "rowmother")   drawRowmother(g, worn.weapon.pal);
      else if (st === "unspent_cut") drawUnspentCut(g, worn.weapon.pal);
      else if (st === "unrung")      drawUnrung(g, worn.weapon.pal);
      else                           drawGenericWeapon(g, worn.weapon);
      g.restore();
    }

    g.restore();
  }

  /* Pre-baked cached set aura ring canvas (0 per-frame re-bakes!) */
  function getAuraRing(setId, tier, theme) {
    var key = setId + ":" + tier;
    if (auraCache.has(key)) return auraCache.get(key);
    var S = 160, cx = S / 2, cy = S / 2;
    var cv = document.createElement("canvas");
    cv.width = S; cv.height = S;
    var g = cv.getContext("2d");
    var rgb = theme.glow || "50,212,136";
    var R = tier >= 2 ? 64 : 52;

    /* Soft radial ground glow */
    var rg = g.createRadialGradient(cx, cy, R * 0.25, cx, cy, R + 12);
    rg.addColorStop(0, "rgba(" + rgb + "," + (tier >= 2 ? "0.24" : "0.14") + ")");
    rg.addColorStop(0.7, "rgba(" + rgb + "," + (tier >= 2 ? "0.14" : "0.08") + ")");
    rg.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = rg;
    g.beginPath(); g.arc(cx, cy, R + 12, 0, Math.PI * 2); g.fill();

    /* Crisp rune perimeter ring */
    g.strokeStyle = theme.primary;
    g.globalAlpha = tier >= 2 ? 0.78 : 0.55;
    g.lineWidth = tier >= 2 ? 2.6 : 2.0;
    g.beginPath(); g.arc(cx, cy, R * 0.86, 0, Math.PI * 2); g.stroke();

    if (tier >= 2) {
      g.strokeStyle = theme.accent;
      g.globalAlpha = 0.65;
      g.lineWidth = 1.6;
      g.setLineDash([7, 6]);
      g.beginPath(); g.arc(cx, cy, R * 0.68, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
    }

    /* Cardinal rune ticks */
    var ticks = tier >= 2 ? 12 : 8;
    g.strokeStyle = theme.accent;
    g.globalAlpha = tier >= 2 ? 0.85 : 0.62;
    g.lineWidth = 2.0;
    for (var i = 0; i < ticks; i++) {
      var a = (i / ticks) * Math.PI * 2;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * (R * 0.78), cy + Math.sin(a) * (R * 0.78));
      g.lineTo(cx + Math.cos(a) * (R * 0.94), cy + Math.sin(a) * (R * 0.94));
      g.stroke();
    }
    auraCache.set(key, cv);
    return cv;
  }

  function getGlintSprite() {
    if (glintSprite) return glintSprite;
    var S = 48, cx = S / 2, cy = S / 2;
    var cv = document.createElement("canvas");
    cv.width = S; cv.height = S;
    var g = cv.getContext("2d");
    var rg = g.createRadialGradient(cx, cy, 0, cx, cy, 20);
    rg.addColorStop(0, "rgba(255,255,255,0.95)");
    rg.addColorStop(0.35, "rgba(255,245,215,0.45)");
    rg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = rg;
    g.fillRect(0, 0, S, S);
    g.strokeStyle = "rgba(255,255,255,0.9)";
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(cx - 14, cy); g.lineTo(cx + 14, cy);
    g.moveTo(cx, cy - 14); g.lineTo(cx, cy + 14);
    g.stroke();
    glintSprite = cv;
    return cv;
  }

  /* Live ground aura under hero feet (called in Dn0 right before drawing hero sprite) */
  function drawUnder(e, F, X, Y, Wc, Hc) {
    var worn = F && F.worn;
    if (!worn || !worn.bestSet || worn.auraTier <= 0) return;
    var ring = getAuraRing(worn.bestSet.id, worn.auraTier, worn.bestSet.theme);
    var low = lowFx();
    var now = performance.now() / 1000;
    var pulse = low ? 1 : (0.94 + 0.08 * Math.sin(now * 2.4));
    var rx = Math.max(24, Wc * 0.42) * pulse;
    var ry = rx * 0.44;
    e.save();
    e.globalCompositeOperation = "lighter";
    e.globalAlpha = worn.auraTier >= 2 ? 0.82 : 0.62;
    e.translate(0, 0);
    e.scale(1, ry / rx);
    if (!low) e.rotate(now * (worn.auraTier >= 2 ? 0.45 : 0.25));
    e.drawImage(ring, -rx, -rx, rx * 2, rx * 2);
    e.restore();
  }

  /* Live subtle prismatic/elemental glint & Ashen ember sheen (called in Dn0 right after hero sprite) */
  function drawOver(e, F, X, Y, Wc, Hc) {
    var worn = F && F.worn;
    if (!worn || !worn.active || lowFx()) return;
    var now = performance.now() / 1000;
    var gs = getGlintSprite();

    e.save();
    e.globalCompositeOperation = "lighter";

    /* Class weapon subtle prismatic/elemental star glint */
    if (worn.weapon && worn.weapon.isClassWeapon) {
      var a = 0.28 + 0.24 * (0.5 + 0.5 * Math.sin(now * 3.2));
      var gx = X + Wc * 0.34;
      var gy = Y + Hc * 0.66;
      var sz = Math.max(11, Wc * 0.17);
      e.globalAlpha = a;
      e.drawImage(gs, gx - sz * 0.5, gy - sz * 0.5, sz, sz);
    }

    /* Ashen unique subtle warm ash-gold ember motes */
    if (worn.ashenCount > 0) {
      var n = Math.min(4, worn.ashenCount + 1);
      for (var i = 0; i < n; i++) {
        var t = ((now * 0.75 + i * 0.27) % 1);
        var mx = X + Wc * (0.34 + 0.32 * ((Math.sin(i * 4.1 + now * 1.1) + 1) * 0.5));
        var my = Y + Hc * (0.78 - t * 0.48);
        e.globalAlpha = (1 - t) * 0.55;
        e.fillStyle = (i & 1) ? "#ffd27a" : "#ff8830";
        e.fillRect(mx - 1.2, my - 1.2, 2.4, 2.4);
      }
    }

    /* 4+ Set piece subtle rising emerald/themed body motes */
    if (worn.auraTier >= 2 && worn.bestSet) {
      var th = worn.bestSet.theme;
      for (var j = 0; j < 4; j++) {
        var s = ((now * 0.6 + j * 0.25) % 1);
        var sx = X + Wc * (0.28 + 0.44 * ((Math.cos(j * 2.9 + now * 0.9) + 1) * 0.5));
        var sy = Y + Hc * (0.86 - s * 0.62);
        e.globalAlpha = (1 - s) * 0.52;
        e.fillStyle = (j & 1) ? th.accent : th.primary;
        e.fillRect(sx - 1.3, sy - 1.3, 2.6, 2.6);
      }
    }

    e.restore();
  }

  function stats() {
    return {
      paintCalls: paintCalls,
      auraCacheSize: auraCache.size,
      key: lastDesc ? lastDesc.key : "-",
      active: !!(lastDesc && lastDesc.active),
      weapon: lastDesc && lastDesc.weapon ? { id: lastDesc.weapon.id, kind: lastDesc.weapon.kind, isClassWeapon: lastDesc.weapon.isClassWeapon, isAshen: lastDesc.weapon.isAshen } : null,
      offhand: lastDesc && lastDesc.offhand ? { id: lastDesc.offhand.id, kind: lastDesc.offhand.kind, isAshen: lastDesc.offhand.isAshen } : null,
      ashenCount: lastDesc ? lastDesc.ashenCount : 0,
      setPieces: lastDesc ? lastDesc.setPieces : 0,
      bestSet: lastDesc && lastDesc.bestSet ? { id: lastDesc.bestSet.id, count: lastDesc.bestSet.count } : null,
      auraTier: lastDesc ? lastDesc.auraTier : 0
    };
  }

  w.ABWornGear = {
    CLASS_WEAPONS: CLASS_WEAPONS,
    SET_THEMES: SET_THEMES,
    describe: describe,
    paintComposite: paintComposite,
    drawUnder: drawUnder,
    drawOver: drawOver,
    stats: stats
  };
})(window);
