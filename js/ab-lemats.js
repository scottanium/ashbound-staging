/* le-ui (v85) step 16: makings. "Stow makings" (Koto) moves gems, runes and lenses out of the pack into counts
   (player.mats {"rune:an":3, ...}); tapping a count puts one back in the pack. player.matsProto keeps one copy of each
   kind (minus uid/x/y) so a taken-out item is the same item that went in. Items already in the cube or the stash are
   left alone, so the cube still finds every rune it is given; stowed ones are taken out first. Old saves: no mats = {}. */
(function (root) {
  "use strict";
  var KINDS = ["gem", "rune", "lens"], seq = 0;
  function key(it) {
    if (!it || KINDS.indexOf(it.rarity) < 0 || (it.w || 1) !== 1 || (it.h || 1) !== 1 || (it.sockets && it.sockets.length)) return null;
    var id = it.gemId || it.runeId || it.lensId || it.baseId || it.name; return id ? it.rarity + ":" + id : null;
  }
  function proto(it) { var c = JSON.parse(JSON.stringify(it)); delete c.uid; delete c.x; delete c.y; delete c.fresh; delete c.isNew; return c; }
  function ensure(p) { if (!p.mats || typeof p.mats !== "object") p.mats = {}; if (!p.matsProto || typeof p.matsProto !== "object") p.matsProto = {}; return p.mats; }
  function cfg() { return (root.ABLeData && ABLeData.stashCfg && ABLeData.stashCfg().mats) || {}; }
  function stow(H) {
    var p = H.o.player, m = ensure(p), n = 0, sel = H.o.ui.selected;
    p.inventory.items.slice().forEach(function (it) {
      var k = key(it); if (!k) return;
      H.X(p.inventory, it.uid); m[k] = (m[k] || 0) + 1; if (!p.matsProto[k]) p.matsProto[k] = proto(it); n++;
      if (sel && sel.uid === it.uid) H.o.ui.selected = null;
    });
    return n;
  }
  function take(H, k) {
    var p = H.o.player, m = ensure(p); if (!(m[k] > 0) || !p.matsProto[k]) return { toast: "None left.", kind: "bad", save: false };
    var it = JSON.parse(JSON.stringify(p.matsProto[k])); it.uid = "mk" + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 5);
    it.w = it.w || 1; it.h = it.h || 1;
    if (!H.q(p.inventory, it)) return { toast: "No room.", kind: "bad", save: false };
    if (--m[k] <= 0) delete m[k];
    return { le: "mat-take", uid: it.uid };
  }
  function total(p) { var m = (p && p.mats) || {}; return Object.keys(m).reduce(function (s, k) { return s + (m[k] || 0); }, 0); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  /* v94b N-Makings (Scott Dec 21, t1950u): the overflowing bottom chip strip is replaced by a Makings button in the Pack row
     that opens a Makings window grouped into Gems (5 families x Shard/Cut/Flawless/Radiant), Runes (all 34) and Materials
     (Ash Lens + crafting materials). Tap a stowed gem / rune / lens to put one back in the pack. The window's scroll position
     is kept across re-renders and ticks (absolute scroll rule). */
  var win = null, tab = "gems", keepTop = 0;
  function data() { return root.ASHBOUND_DATA || {}; }
  function html() {
    var H = root.ABLeHost; if (!H || !H.o || !H.o.player) return "";
    var p = H.o.player, c = cfg();
    var any = p.inventory.items.some(function (it) { return !!key(it); });
    var n = total(p);
    return '<button class="btn slim le-btn le-stow" data-act="le-mats-stow" title="' + esc(c.about || "") + '"' + (any ? "" : " disabled") + ">" + esc(c.label || "Stow makings") + "</button>" +
      '<button class="btn slim le-btn le-makings-open" type="button" data-act="le-makings-open" aria-haspopup="dialog">' + esc(c.title || "Makings") + (n ? " (" + n + ")" : "") + "</button>";
  }
  function cell(k, name, n, col, pr, kind, full) {
    var ico = ""; if (pr) { try { ico = root.ABLeHost && ABLeHost.bt ? ABLeHost.bt(pr) : ""; } catch (e) { ico = ""; } }
    var canTake = n > 0 && !!pr && kind !== "mat";
    return '<button type="button" class="mk-cell mk-' + kind + (n > 0 ? " has" : " none") + '" data-mk-k="' + esc(k) + '"' + (canTake ? ' data-act="le-mat-take"' : " disabled") + ' data-k="' + esc(k) + '" title="' + esc(full || name) + '" aria-label="' + esc((full || name) + ", " + n) + '" style="--mc:' + esc(col) + '">' +
      '<span class="mk-ico">' + (ico || '<i class="mk-dot"></i>') + '</span><span class="mk-nm">' + esc(name) + '</span><b class="mk-n">' + n + "</b></button>";
  }
  function gemsHtml(p, m) {
    var defs = data().shards || [], fams = [], byFam = {};
    defs.forEach(function (d) { var f = d.family || d.id; if (!byFam[f]) { byFam[f] = []; fams.push(f); } byFam[f].push(d); });
    var tiers = ["Shard", "Cut", "Flawless", "Radiant"];
    var h = '<div class="mk-gems"><div class="mk-gh"></div>' + tiers.map(function (t) { return '<div class="mk-gh">' + t + "</div>"; }).join("");
    fams.forEach(function (f) {
      var list = byFam[f].slice().sort(function (a, b) { return (a.tier || 0) - (b.tier || 0); });
      var base = (data().materials || {})[f];
      h += '<div class="mk-fl" style="--mc:' + esc((list[0] && list[0].color) || "#bfae92") + '">' + esc(base && base.name ? base.name.replace(/ Mote$/, "") : f) + "</div>";
      list.forEach(function (d) { var k = "gem:" + d.id; h += cell(k, d.tierName || d.name, m[k] || 0, d.color || "#bfae92", p.matsProto[k], "gem", d.name); });
    });
    return h + "</div>";
  }
  function runesHtml(p, m) {
    var rs = (data().runes || []).slice().sort(function (a, b) { return (a.tier || 0) - (b.tier || 0); });
    return '<div class="mk-grid mk-runes">' + rs.map(function (r) {
      var k = "rune:" + r.id, pr = p.matsProto[k];
      return cell(k, r.name, m[k] || 0, (pr && pr.color) || "#ff8a4a", pr, "rune");
    }).join("") + "</div>";
  }
  function matsHtml(p, m) {
    var lk = Object.keys(m).filter(function (k) { return k.indexOf("lens:") === 0 && m[k] > 0; });
    if (!lk.length) lk = ["lens:Ash Lens"];
    var h = '<div class="mk-sub">Stowed</div><div class="mk-grid mk-mats">' + lk.map(function (k) { var pr = p.matsProto[k] || {}; return cell(k, pr.name || k.split(":")[1] || "Ash Lens", m[k] || 0, pr.color || "#bfc8d8", p.matsProto[k], "lens"); }).join("") + "</div>";
    var cm = ((data().power || {}).crafting) || {}, M = cm.materials || {}, order = cm.matOrder || Object.keys(M), w = p.craftMats || {};
    h += '<div class="mk-sub">Crafting materials</div><div class="mk-grid mk-mats">' + order.map(function (id) {
      var d = M[id] || {}; return '<div class="mk-cell mk-mat' + ((w[id] || 0) > 0 ? " has" : " none") + '" title="' + esc(d.about || "") + '"><span class="mk-ico"><i class="mk-dot mk-matdot"></i></span><span class="mk-nm">' + esc(d.name || id) + '</span><b class="mk-n">' + (w[id] || 0) + "</b></div>";
    }).join("") + "</div>";
    return h;
  }
  function bodyHtml() {
    var H = root.ABLeHost, p = H.o.player, m = ensure(p);
    if (tab === "runes") return runesHtml(p, m);
    if (tab === "mats") return matsHtml(p, m);
    return gemsHtml(p, m);
  }
  var doc = root.document;
  function buildWin() {
    win = doc.createElement("div"); win.id = "ab-makings"; win.setAttribute("role", "dialog"); win.setAttribute("aria-label", "Makings");
    win.innerHTML = '<div class="mk-card"><div class="mk-head"><div class="mk-title">Makings</div><div class="mk-tabs" role="tablist">' +
      [["gems", "Gems"], ["runes", "Runes"], ["mats", "Materials"]].map(function (t) { return '<button type="button" class="mk-tab" role="tab" data-mk-tab="' + t[0] + '">' + t[1] + "</button>"; }).join("") +
      '</div><button type="button" class="mk-x" aria-label="Close Makings">\u00d7</button></div>' +
      '<div class="mk-body" data-ab-scroll-root="makings"></div><div class="mk-foot">Tap a stowed gem, rune or lens to put one back in the pack.</div></div>';
    var body = win.querySelector(".mk-body");
    body.addEventListener("scroll", function () { if (winOpen()) keepTop = body.scrollTop; }, { passive: true });
    win.addEventListener("pointerdown", function (e) {
      var t = e.target;
      if (t === win || (t.closest && t.closest(".mk-x"))) { e.preventDefault(); e.stopPropagation(); closeWin(); return; }
      var tk = t.closest && t.closest('[data-act="le-mat-take"]');
      if (tk && win.contains(tk)) { /* the game's data-act handler only listens inside #panel; run the same take here */
        e.preventDefault(); e.stopPropagation();
        var H = root.ABLeHost, res = take(H, tk.getAttribute("data-k"));
        try { if (res && res.toast && H.z) H.z(res.toast, res.kind); } catch (err) {}
        try { H.o.ui.rev++; if (H.U) H.U(); } catch (err) {}
        render(false); return;
      }
      var tb = t.closest && t.closest("[data-mk-tab]");
      if (tb) { e.preventDefault(); e.stopPropagation(); tab = tb.getAttribute("data-mk-tab"); keepTop = 0; render(true); }
    });
    doc.body.appendChild(win);
  }
  function render(resetTab) {
    if (!win) return;
    var body = win.querySelector(".mk-body"), top = resetTab ? 0 : keepTop;
    win.querySelectorAll("[data-mk-tab]").forEach(function (b) { var on = b.getAttribute("data-mk-tab") === tab; b.classList.toggle("is-on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
    var h = bodyHtml();
    if (body._mkHtml !== h) { body.innerHTML = h; body._mkHtml = h; }
    if (body.scrollTop !== top) body.scrollTop = top;
    keepTop = Math.max(body.scrollTop, 0) === 0 && top > 0 ? top : body.scrollTop;
  }
  function openWin() { if (!doc) return; css(); if (!win) buildWin(); win.style.display = "flex"; render(false); }
  function closeWin() { if (win) { keepTop = win.querySelector(".mk-body").scrollTop || keepTop; win.style.display = "none"; } }
  function winOpen() { return !!(win && win.style.display !== "none"); }
  function tick() {
    if (winOpen()) { var H = root.ABLeHost; if (!H || !H.o || !H.o.ui || H.o.ui.panel !== "gear") closeWin(); else render(false); }
    root.setTimeout(tick, 250);
  }
  if (doc) root.setTimeout(tick, 500);
  if (doc) {
    doc.addEventListener("click", function (e) {
      var t = e.target; if (!t || !t.closest) return;
      if (t.closest('[data-act="le-makings-open"]')) { e.preventDefault(); e.stopPropagation(); openWin(); }
    }, true);
    doc.addEventListener("keydown", function (e) { if (e.key === "Escape" && winOpen()) { e.preventDefault(); e.stopPropagation(); closeWin(); } }, true);
  }
  function install() {
    if (!root.ABLeGame || ABLeGame.ACTS["le-mats-stow"]) return;
    ABLeGame.ACTS["le-makings-open"] = function () { openWin(); return { save: false }; };
    ABLeGame.ACTS["le-mats-stow"] = function (H) { var n = stow(H); return n ? { toast: "Stowed " + n + ".", le: "stow", n: n } : { toast: "No makings in the pack.", save: false }; };
    ABLeGame.ACTS["le-mat-take"] = function (H, d) { return take(H, d.k); };
  }
  function css() {
    if (!root.document || root.document.getElementById("ab-lemats-style")) return;
    var s = root.document.createElement("style"); s.id = "ab-lemats-style";
    s.textContent = [
      ".le-stow{white-space:nowrap}",
      ".le-stow[disabled]{opacity:.45}",
      ".le-mats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;width:100%}",
      ".le-mat{position:relative;display:flex;align-items:center;justify-content:center;gap:3px;min-height:36px;padding:0 3px;border:1px solid color-mix(in srgb,var(--mc,#bfae92) 45%,#3a2c1f);border-radius:4px;background:rgba(0,0,0,.4);color:#efe4cc;font-size:12px}",
      ".le-mat-i{display:inline-grid;place-items:center;width:22px;height:22px;overflow:hidden}",
      ".le-mat-i > *{max-width:22px;max-height:22px}",
      ".le-mat-dot{display:block;width:12px;height:12px;border-radius:50%;background:var(--mc,#bfae92);box-shadow:0 0 6px var(--mc,#bfae92)}",
      ".le-mat b{font-weight:700;min-width:12px;text-align:left}",
      ".le-makings-open{white-space:nowrap}",
      "#ab-makings{position:fixed;inset:0;z-index:135;display:flex;align-items:center;justify-content:center;background:rgba(4,3,2,.6);padding:calc(var(--safe-t,0px) + 6px) calc(var(--safe-r,0px) + 8px) calc(var(--safe-b,0px) + 6px) calc(var(--safe-l,0px) + 8px);box-sizing:border-box}",
      "#ab-makings .mk-card{display:flex;flex-direction:column;width:min(700px,100%);height:100%;box-sizing:border-box;padding:6px 10px;border-radius:6px;border:1px solid #8a6a3c;background:linear-gradient(180deg,#1d140d,#0c0907 70%);box-shadow:0 0 0 2px #2a1c10,0 0 0 3px #6b4d2a,0 14px 40px rgba(0,0,0,.8);color:#efe4cc}",
      "#ab-makings .mk-head{display:flex;align-items:center;gap:8px;padding-bottom:4px;border-bottom:1px solid rgba(160,120,70,.35)}",
      "#ab-makings .mk-title{font:700 15px/1.2 'AB Cinzel',Georgia,serif;letter-spacing:.08em;color:#f0d9ae;margin-right:auto}",
      "#ab-makings .mk-tabs{display:flex;gap:4px}",
      "#ab-makings .mk-tab{min-height:28px;padding:0 14px;border-radius:4px;border:1px solid #6b4d2a;background:linear-gradient(#2e2117,#1a120c);color:#cdb898;font:400 12.5px/1 'AB Marcellus',Georgia,serif;letter-spacing:.04em;cursor:pointer}",
      "#ab-makings .mk-tab.is-on{border-color:#d0904a;background:linear-gradient(#6a3a18,#3a2010);color:#ffe9c8;box-shadow:0 0 8px rgba(255,140,60,.25)}",
      "#ab-makings .mk-x{width:32px;height:28px;min-height:0;padding:0;border-radius:4px;border:1px solid #7a5a34;background:linear-gradient(#3a2a1c,#1c130c);color:#f0d9ae;font:700 18px/1 'AB Cinzel',Georgia,serif;cursor:pointer}",
      "#ab-makings .mk-body{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;padding:6px 2px 2px;overscroll-behavior:contain}",
      "#ab-makings .mk-foot{font-size:10.5px;color:#a8977c;text-align:center;padding-top:3px}",
      "#ab-makings .mk-gems{display:grid;grid-template-columns:minmax(64px,0.9fr) repeat(4,minmax(0,1fr));gap:4px;align-items:stretch}",
      "#ab-makings .mk-gh{font:400 11px/1.4 'AB Marcellus',Georgia,serif;letter-spacing:.06em;color:#c9a46a;text-align:center;text-transform:uppercase}",
      "#ab-makings .mk-fl{display:flex;align-items:center;font:400 12px/1.2 'AB Marcellus',Georgia,serif;color:var(--mc,#d8c6a6);padding-left:4px}",
      "#ab-makings .mk-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px}",
      "#ab-makings .mk-runes{grid-template-columns:repeat(7,minmax(0,1fr))}",
      "#ab-makings .mk-cell{position:relative;display:flex;align-items:center;gap:4px;min-height:34px;min-width:0;padding:2px 5px;border-radius:4px;border:1px solid color-mix(in srgb,var(--mc,#bfae92) 40%,#3a2c1f);background:linear-gradient(180deg,rgba(40,28,18,.75),rgba(10,7,5,.85));color:#efe4cc;font:400 11.5px/1.15 'AB Marcellus',Georgia,serif;text-align:left;box-shadow:inset 0 0 8px rgba(0,0,0,.6)}",
      "#ab-makings .mk-cell.none{opacity:.48}",
      "#ab-makings .mk-cell.has{box-shadow:inset 0 0 8px rgba(0,0,0,.6),0 0 6px color-mix(in srgb,var(--mc,#bfae92) 35%,transparent)}",
      "#ab-makings .mk-cell[disabled]{cursor:default}",
      "#ab-makings .mk-ico{flex:0 0 20px;width:20px;height:20px;display:inline-grid;place-items:center;overflow:hidden}",
      "#ab-makings .mk-ico > *{max-width:20px;max-height:20px}",
      "#ab-makings .mk-dot{display:block;width:11px;height:11px;transform:rotate(45deg);background:var(--mc,#bfae92);box-shadow:0 0 5px var(--mc,#bfae92)}",
      "#ab-makings .mk-matdot{transform:none;border-radius:50%;background:#d8b27a;box-shadow:none}",
      "#ab-makings .mk-nm{flex:1 1 auto;min-width:0;white-space:normal;overflow-wrap:anywhere;line-height:1.1}",
      "#ab-makings .mk-n{flex:0 0 auto;font-weight:700;color:#ffe2a0}",
      "#ab-makings .mk-sub{font:400 11px/1.4 'AB Marcellus',Georgia,serif;letter-spacing:.08em;text-transform:uppercase;color:#c9a46a;margin:4px 0 3px}"
    ].join("");
    (root.document.head || root.document.documentElement).appendChild(s);
  }
  if (root.document) { if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", css); else css(); }
  install();
  root.ABLeMats = { key: key, stow: stow, take: take, total: total, html: html, install: install, open: openWin, close: closeWin, isOpen: winOpen };
})(typeof window !== "undefined" ? window : globalThis);
