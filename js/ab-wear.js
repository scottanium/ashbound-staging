/* v86 unwearable gear (Scott t794u). Numbers and text: data/ui.json "wear".
   An item the hero can't equip right now (level / Strength / Dexterity; the same rule as Equip in index.html abEquipWhy)
   gets a red tint + lock badge in item cells (bag, stash, shared stash, charms, shop, Anvil list), red requirement lines in
   the card, and a small red marker on its ground label. Always computed from the live player + sheet, so it clears the
   moment the hero levels or spends points. */
(function (root) {
  "use strict";
  var cssDone = false;
  var stats = { cells: 0, ground: 0, cards: 0 };
  function D() { return root.ASHBOUND_DATA || {}; }
  function cfg() { var u = D().ui || {}; return u.wear || {}; }
  function on() { return cfg().enabled !== false && !!cfg().text; }
  function st() { return root.ASHBOUND && root.ASHBOUND.state; }
  function ign() { var c = root.ASHBOUND_CONFIG; return !!(c && c.STAGING === true && root.ABSTG_IGNORE === true); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fill(t, n) { return String(t || "").replace("{n}", n); }
  /* requirement rows for a gear item: [{kind, need, have, ok, text}] */
  function reqs(it, s) {
    s = s || st(); var out = [], T = cfg().text || {};
    if (!it || !it.slot || !s || !s.player) return out;
    var p = s.player, sh = s.sheet || {};
    if ((it.reqLevel || 1) > 1 || it.reqStr || it.reqDex) out.push({ kind: "level", need: it.reqLevel || 1, have: p.level || 1, text: fill(T.level, it.reqLevel || 1) });
    if (it.reqStr) out.push({ kind: "strength", need: it.reqStr, have: sh.str || 0, text: fill(T.strength, it.reqStr) });
    if (it.reqDex) out.push({ kind: "dexterity", need: it.reqDex, have: sh.dex || 0, text: fill(T.dexterity, it.reqDex) });
    out.forEach(function (r) { r.ok = ign() || r.have >= r.need; });
    return out;
  }
  function unmet(it, s) { return reqs(it, s).filter(function (r) { return !r.ok; }); }
  function blocked(it, s) { return on() && unmet(it, s).length > 0; }
  /* the Equip refusal for requirements, in data text ("Requires Level 25"), or "" */
  function why(it, s) { var u = unmet(it, s); return u.length ? u[0].text + "." : ""; }
  function css() {
    if (cssDone || typeof document === "undefined") return; cssDone = true;
    var c = cfg(), L = c.lock || {}, C = c.card || {};
    var el = document.createElement("style"); el.id = "ab-wear-css";
    el.textContent =
      "#ab-bench .fpl-ico{position:relative}.wr-x{position:absolute;inset:0;pointer-events:none;z-index:3;border-radius:inherit;background:" + (c.tint || "rgba(200,24,24,.3)") + ";box-shadow:inset 0 0 0 " + (c.borderPx || 1.5) + "px " + (c.border || "#ff4a4a") + "}" +
      ".wr-x>b{position:absolute;right:" + (L.insetPx || 1) + "px;bottom:" + (L.insetPx || 1) + "px;width:" + (L.px || 11) + "px;height:" + (L.px || 11) + "px;border-radius:3px;background:" + (L.bg || "rgba(20,4,4,.85)") + "}" +
      /* the lock: shackle (::before) + body (::after) */
      ".wr-x>b::before{content:'';position:absolute;left:28%;top:10%;width:44%;height:42%;box-sizing:border-box;border:1.4px solid " + (L.color || "#ff5a4a") + ";border-bottom:0;border-radius:40% 40% 0 0}" +
      ".wr-x>b::after{content:'';position:absolute;left:18%;top:44%;width:64%;height:44%;border-radius:1.5px;background:" + (L.color || "#ff5a4a") + "}" +
      ".detail .wr-req,.detail-scroll .le-req.wr-req{display:block;margin-top:3px;margin-right:0;text-align:center;font-size:9.5px;font-weight:400;line-height:1.2;color:" + (C.ok || "#8a7a64") + "}" +
      ".detail .wr-req .bad,.detail-scroll .le-req.wr-req .bad{color:" + (C.bad || "#ff5c4a") + ";font-weight:700}" +
      ".detail .wr-req .wr-class{font-size:9.5px !important;font-weight:400}" +
      ".detail .wr-req .wr-class.ok{color:" + (C.classOk || "#6fdc7a") + " !important}" +
      ".detail .wr-req .wr-class.miss{color:" + (C.classMiss || "#ff3b3b") + " !important}";
    (document.head || document.documentElement).appendChild(el);
  }
  /* overlay for an item cell; "" when wearable */
  function cellHtml(it) {
    if (!it || !it.slot || !blocked(it)) return "";
    css(); stats.cells++;
    var T = cfg().text || {};
    return '<i class="wr-x" aria-label="' + esc(T.lockLabel || "") + '" title="' + esc(why(it)) + '"><b></b></i>';
  }
  /* card requirement lines (replaces the single v85 "Requires level ..." line) */
  function classNames() {
    var d = D(), rules = (d.ttpc && d.ttpc.rules) || {};
    return rules.classNames || {};
  }
  /* class-weapon name for the compact requirements line; null when the item is not a class weapon */
  function classBit(it, s) {
    s = s || st();
    if (!it || !it.classWeapon) return null;
    var cid = it.classId;
    if (!cid && it.uniqueId) {
      var list = ((D().ttpc || {}).uniques) || D().uniques || [];
      for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === it.uniqueId) { cid = list[i].classId; break; }
    }
    if (!cid) return null;
    var mine = (s && s.player && s.player.classId) || "";
    return { id: cid, name: classNames()[cid] || cid, ok: !mine || mine === cid };
  }
  function cardReq(it) {
    var r = reqs(it), cls = classBit(it);
    if (!r.length && !cls) return "";
    css(); stats.cards++;
    var T = cfg().text || {}, parts = r.map(function (x) {
      var label = x.kind === "level" ? fill(T.level || "Requires Level {n}", x.need)
        : x.kind === "strength" ? fill(T.strShort || "{n} Str", x.need)
        : fill(T.dexShort || "{n} Dex", x.need);
      return '<span data-wr="' + x.kind + '"' + (x.ok ? "" : ' class="bad"') + ">" + esc(label) + "</span>";
    });
    if (cls) {
      parts.push('<span data-wr="class" class="wr-class ' + (cls.ok ? "ok" : "miss") + (cls.ok ? "" : " is-miss") + '" data-ttpc-class-seg="1">' + esc(cls.name) + "</span>");
    }
    return '<div class="small le-req wr-req wr-req-line">' + parts.join(esc(T.join || " \u00b7 ")) + "</div>";
  }
    /* ground label marker: a small red lock-dot left of the label rect r={x,y,w,h} */
  function groundMark(ctx, it, r) {
    if (!ctx || !r || !it || !it.slot || !blocked(it)) return false;
    var g = cfg().ground || {}, px = g.px || 4, x = r.x - (g.gapPx || 3) - px, y = r.y + r.h / 2;
    ctx.save(); ctx.fillStyle = g.color || "#ff4a3a"; ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(x, y + px * 0.25, px * 0.8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = g.color || "#ff4a3a"; ctx.lineWidth = Math.max(1, px * 0.35);
    ctx.beginPath(); ctx.arc(x, y - px * 0.35, px * 0.5, Math.PI, 0); ctx.stroke();
    ctx.restore(); stats.ground++;
    return true;
  }
  root.ABWear = { cfg: cfg, on: on, reqs: reqs, unmet: unmet, blocked: blocked, why: why, cellHtml: cellHtml, cardReq: cardReq, groundMark: groundMark, stats: stats };
})(typeof window !== "undefined" ? window : self);
