/* v90q (Scott t1402u): status icons for monsters and for the hero.
   Monsters: a small row under the health bar (bigger on elites and bosses; the boss row is mirrored under the top boss bar).
   Hero: a compact row above the life and mana orbs (or under the feet, data ui.json debuffIcons.player.placement).
   Everything is drawn on the game canvas. No DOM per monster, no allocation per frame (trackers and readings are pooled),
   icon bodies are pre-rendered sprites. The one central list of monster debuffs and every number live in data/ui.json "debuffIcons".
   Hooks (index.html): mo() calls ABDebuffUI.drawMon after the health bar; the world render calls ABDebuffUI.drawScreen after the vignette;
   the Options act "debuff-mon" / "debuff-plr" calls toggle(). No secrets here. */
(function (root) {
  "use strict";
  var PA = 1; /* v90u v3c: plate alpha while an overhead blow lands (ABSkillFx.plateAlpha, data poses.heavy.plateFade) */
  var D = null, defs = [], defById = {}, glyphs = {}, sprites = {}, trackers = new WeakMap(), frameNo = 0, R = [], nR = 0;
  var rectCache = { at: 0, boss: null, life: null, mana: null }, perf = { n: 0, ms: 0, on: false };
  var NOW = function () { return (root.performance && performance.now) ? performance.now() : Date.now(); };

  function cfg() {
    if (D) return D;
    var u = (root.ASHBOUND_DATA || {}).ui;
    if (!u || !u.debuffIcons) return null;
    D = u.debuffIcons; build();
    return D;
  }
  function build() {
    defs = (D.monsters || []).slice(); defById = {};
    for (var i = 0; i < defs.length; i++) { defs[i].order = i; defById[defs[i].id] = defs[i]; }
    glyphs = {};
    for (var k in (D.glyphs || {})) { try { glyphs[k] = { p: new Path2D(D.glyphs[k].d), rule: D.glyphs[k].rule || "nonzero" }; } catch (e) {} }
    if (root.document && !root.document.getElementById("ab-dbf-css") && root.document.head) {
      var st = root.document.createElement("style"); st.id = "ab-dbf-css";
      st.textContent = "body.ab-dbf-plr #fx-buffs{display:none!important}"; /* the hero icon row replaces the older timed-buff row while it is on */
      root.document.head.appendChild(st);
    }
    for (i = 0; i < 40; i++) R.push({ def: null, key: "", n: 0, t: 0, absorb: -1, name: "", color: "", glyph: "", short: "", bad: false, order: 0, noTimer: false });
  }
  function S() { var s = root.ASHBOUND && root.ASHBOUND.state; return s || null; }
  function flag(which) {
    var c = cfg(); if (!c || c.enabled === false) return false;
    var s = S(), st = s && s.settings, v = st ? st[which === "monster" ? c.monsterKey : c.playerKey] : null;
    return v == null ? c.defaultOn[which] !== false : !!v;
  }

  /* ---------- readings: what is on an entity right now ---------- */
  function slot() { var r = R[nR++]; if (!r) { r = { def: null, key: "", n: 0, t: 0, absorb: -1, name: "", color: "", glyph: "", short: "", bad: false, order: 0, noTimer: false }; R.push(r); } return r; }
  function put(def, key, n, t, name, color, glyph, short, bad, order) {
    var r = slot(); r.def = def; r.key = key; r.n = n; r.t = t; r.absorb = -1; r.name = name; r.color = color; r.glyph = glyph; r.short = short; r.bad = bad; r.order = order; r.noTimer = !(t > 0); r.art = ""; r.initials = "";
    return r;
  }
  function have(id) { for (var i = 0; i < nR; i++) if (R[i].key === id) return true; return false; }
  function collectMonster(m) {
    nR = 0;
    var st = S(), tools = root.ABTree && ABTree.tools, T = root.ABTree, i, d, src, n, t, v;
    for (i = 0; i < defs.length; i++) {
      d = defs[i]; src = d.src; n = 0; t = 0;
      switch (src.kind) {
        case "sig":
          if (m._sigs) { v = m._sigs[src.tree]; if (v && v.t > 0 && v.n > 0) { n = v.n; t = v.t; } }
          break;
        case "timer":
          v = m[src.field]; if (v > (src.min || 0)) { n = 1; t = v; }
          break;
        case "stackTimer":
          if (m[src.timer] > 0 && m[src.count] > 0) { n = m[src.count]; t = m[src.timer]; }
          break;
        case "poison":
          if (m.poison && m.poison.t > 0) { n = 1; t = m.poison.t; }
          break;
        case "list":
          v = m[src.field]; if (v && v.length) { n = v.length; for (var j = 0; j < v.length; j++) if (v[j].t > t) t = v[j].t; }
          break;
        case "marks":
          if (T && T.marksOf) { v = T.marksOf(m); if (v > 0 && !(m._abFrozenT > 0)) n = v; }
          break;
        case "burnWindow":
          if (m[src.field] != null && tools && st) {
            var rk = tools.rankOf(st, src.skill);
            if (rk > 0) { var sd = tools.skillDef(src.skill), w = (sd && sd.params && sd.params[src.param]) || src.fallback || 2.5, left = w - (tools.now() - m[src.field]); if (left > 0) { n = 1; t = left; } }
          }
          break;
        case "brands":
          if (m._brands) { for (var k in m._brands) if (m._brands[k] > 0) n += m._brands[k]; }
          break;
      }
      if (n > 0) {
        if (d.unless) { var skip = false; for (var q = 0; q < d.unless.length; q++) if (have(d.unless[q])) { skip = true; break; } if (skip) continue; }
        put(d, d.id, n, t, d.name, d.color, d.glyph, d.short, true, d.order);
      }
    }
    return nR;
  }
  var artImgs = {};
  function artUrl(id) { try { return (root.ABSkillArt && ABSkillArt.url && ABSkillArt.url(id)) || ""; } catch (e) { return ""; } }
  // v91i: a buff style with preferGlyph (ui.json debuffIcons.playerBuffs.byId.<id>) draws its own glyph even when the skill has art
  // (Shield Down's skill-art entry is a placeholder that borrows the Anvil Bash picture).
  function artImg(u) { var im = artImgs[u]; if (!im) { im = artImgs[u] = new Image(); im.src = u; } return (im.complete && im.naturalWidth) ? im : null; }
  function resolveBuff(b) {
    var pb = D.playerBuffs || {}, o = (pb.byId || {})[b.id];
    if (!o && pb.byPrefix) for (var p in pb.byPrefix) if (b.id && b.id.indexOf(p) === 0) { o = pb.byPrefix[p]; break; }
    return o || null;
  }
  function initials(name) {
    var w = String(name || "?").replace(/[0-9]+/g, "").trim().split(/\s+/), s = "";
    for (var i = 0; i < w.length && s.length < 2; i++) if (w[i] && !/^(of|the|a|an|for)$/i.test(w[i])) s += w[i][0];
    return s || String(name || "?")[0];
  }
  function collectPlayer(p) {
    nR = 0; var pb = D.playerBuffs || {}, i, b, o, r, bad, dflt = pb["default"] || {}, dd = pb.debuffDefault || {};
    var arr = p.buffs || [];
    for (i = 0; i < arr.length; i++) {
      b = arr[i]; if (!b || !(b.remaining > 0)) continue;
      o = resolveBuff(b); if (o && o.hide) continue;
      bad = !!(o && o.debuff);
      var perm = b.remaining > 1e6, nn = b.stacks > 1 ? b.stacks : 1;
      r = put(null, "b:" + b.id, nn, perm ? 0 : b.remaining, b.name || b.id, (o && o.color) || (bad ? dd.color : dflt.color), (o && o.glyph) || null, (o && o.short) || "", bad, 100 + i);
      r.art = (D.player.useSkillArt === false || (o && o.preferGlyph && o.glyph)) ? "" : artUrl(b.id); r.initials = ((o && o.glyph) || r.art) ? "" : initials(b.name || b.id);
      r.absorb = (b.absorbMax > 0) ? Math.max(0, Math.min(1, b.absorb / b.absorbMax)) : -1;
      r.amt = (o && o.showAmount && b.absorb > 0) ? Math.round(b.absorb) : -1; /* v92t: shield amount printed on the icon (playerBuffs.byId.<id>.showAmount) */
    }
    var pd = D.playerDebuffs || [];
    for (i = 0; i < pd.length; i++) {
      var d = pd[i], s = d.src, t = 0;
      if (s.kind === "poison") { if (p.poison && p.poison.t > 0) t = p.poison.t; } else if (p[s.field] > (s.min || 0)) t = p[s.field];
      if (t > 0) { r = put(d, "d:" + d.id, 1, t, d.name, d.color, d.glyph, d.short, true, i); r.initials = ""; }
    }
    return nR;
  }

  /* ---------- trackers: pop on gain, flash when a stack is consumed, ghost of a spent icon ---------- */
  function newItem(key) { return { amt: -1, key: key, def: null, n: 0, t: 0, peak: 0, lastN: 0, lastT: 0, live: false, popAt: 0, popAmt: 0, ghostAt: 0, ghostN: 0, color: "", glyph: "", short: "", name: "", bad: false, order: 0, absorb: -1, initials: "", noTimer: true, art: "" }; }
  function trackerFor(ent, create) {
    var tr = trackers.get(ent);
    if (!tr && create) { tr = { items: [], frame: -1, seen: 0 }; trackers.set(ent, tr); }
    return tr;
  }
  function update(tr, now) {
    if (tr.frame === frameNo) return;
    tr.frame = frameNo;
    var L = D.look, items = tr.items, i, j, it, r;
    if (tr.seen && now - tr.seen > L.staleMs) { items.length = 0; }   // not drawn for a while: start fresh (no false flashes)
    tr.seen = now;
    for (i = 0; i < items.length; i++) items[i].live = false;
    for (j = 0; j < nR; j++) {
      r = R[j]; it = null;
      for (i = 0; i < items.length; i++) if (items[i].key === r.key) { it = items[i]; break; }
      if (!it) {
        it = newItem(r.key); items.push(it);
        var k = items.length - 1; while (k > 0 && items[k - 1].order > r.order) { items[k] = items[k - 1]; k--; } items[k] = it;
        it.popAt = now; it.popAmt = L.gainPop; it.flash = false;
      }
      if (r.n > it.lastN && it.lastN > 0) { it.popAt = now; it.popAmt = L.gainPop; it.flash = false; }
      else if (r.n < it.lastN) { it.popAt = now; it.popAmt = L.consumePop; it.flash = true; }
      if (r.t > it.lastT + 0.05 || it.lastN === 0) it.peak = r.t;
      if (r.t > it.peak) it.peak = r.t;
      it.n = r.n; it.t = r.t; it.live = true; it.ghostAt = 0;
      it.def = r.def; it.color = r.color; it.glyph = r.glyph; it.short = r.short; it.name = r.name; it.bad = r.bad; it.order = r.order; it.absorb = r.absorb; it.amt = r.amt == null ? -1 : r.amt; it.initials = r.initials || ""; it.noTimer = r.noTimer; it.art = r.art || "";
      it.lastN = r.n; it.lastT = r.t;
    }
    for (i = items.length - 1; i >= 0; i--) {
      it = items[i];
      if (it.live) continue;
      if (it.ghostAt === 0 && it.lastN > 0) {
        // gone this frame: a stack that still had time on it was spent, one about to run out just expired
        if (it.noTimer || it.lastT - ((it.def && it.def.src && it.def.src.min) || 0) > L.expireEps) { it.ghostAt = now; it.ghostN = it.lastN; it.flash = true; it.popAt = now; it.popAmt = L.consumePop; }
        else { items.splice(i, 1); continue; }
        it.lastN = 0; it.n = 0; it.lastT = 0;
      }
      if (it.ghostAt && now - it.ghostAt > L.ghostMs) items.splice(i, 1);
    }
  }

  /* ---------- drawing ---------- */
  function sprite(it, size) {
    var im = it.art ? artImg(it.art) : null, dpr = Math.max(1, Math.min(3, root.devicePixelRatio || 1)), key = (it.def ? it.def.id : it.key) + "|" + (im ? "img" + it.art : (it.glyph || it.initials)) + "|" + it.color + "|" + (it.bad ? 1 : 0) + "|" + size + "|" + dpr;
    var c = sprites[key]; if (c) return c;
    var L = D.look, px = Math.ceil(size * dpr), cv = root.document.createElement("canvas"); cv.width = cv.height = px;
    var g = cv.getContext("2d"), r = Math.max(2, size * 0.2) * dpr, bw = Math.max(1, size * 0.1) * dpr;
    g.fillStyle = L.bg; rr(g, 0, 0, px, px, r); g.fill();
    g.lineWidth = bw; g.strokeStyle = it.bad ? L.debuffFrame : L.buffFrame; if (it.color && !it.bad) g.strokeStyle = it.color; else if (it.bad) g.strokeStyle = it.color || L.debuffFrame;
    rr(g, bw / 2, bw / 2, px - bw, px - bw, r); g.stroke();
    var gl = it.glyph && glyphs[it.glyph], pad = size * 0.16 * dpr;
    g.fillStyle = it.color || "#fff";
    if (im) { g.save(); rr(g, bw, bw, px - 2 * bw, px - 2 * bw, Math.max(1, r - bw)); g.clip(); g.drawImage(im, bw, bw, px - 2 * bw, px - 2 * bw); g.restore(); g.lineWidth = bw; g.strokeStyle = it.color || L.buffFrame; rr(g, bw / 2, bw / 2, px - bw, px - bw, r); g.stroke(); }
    else if (gl) { g.save(); g.translate(pad, pad); var sc = (px - 2 * pad) / 16; g.scale(sc, sc); g.fill(gl.p, gl.rule); if (gl.rule === "evenodd" && it.glyph === "drain") { g.lineWidth = 1.4; g.strokeStyle = L.bg; } g.restore(); }
    else { g.font = "800 " + Math.round(px * 0.5) + "px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(it.initials || "?", px / 2, px / 2 + px * 0.04); }
    sprites[key] = cv; return cv;
  }
  // number badges ("3", "+5") are pre-rendered once per text/size: fillText every frame for dozens of icons is the slow part on phones
  var numCache = {};
  function numSprite(txt, px, fill) {
    var dpr = Math.max(1, Math.min(3, root.devicePixelRatio || 1)), key = txt + "|" + px + "|" + dpr + "|" + fill, c = numCache[key]; if (c) return c;
    var L = D.look, cv = root.document.createElement("canvas"), g = cv.getContext("2d"), lw = Math.max(2, px * 0.28), f = "800 " + Math.round(px * dpr) + "px sans-serif";
    g.font = f; var w = Math.ceil(g.measureText(txt).width + lw * dpr * 2), h = Math.ceil(px * dpr * 1.25 + lw * dpr * 2);
    cv.width = w; cv.height = h; g.font = f; g.textBaseline = "alphabetic"; g.textAlign = "left"; g.lineJoin = "round";
    g.lineWidth = lw * dpr; g.strokeStyle = L.count.stroke; g.fillStyle = fill;
    var x = lw * dpr, y = lw * dpr + px * dpr; g.strokeText(txt, x, y); g.fillText(txt, x, y);
    c = numCache[key] = { c: cv, w: w / dpr, h: h / dpr, padX: lw, baseY: y / dpr }; return c;
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function icon(e, it, x, y, size, now) {
    var L = D.look, age = now - it.popAt, k = 1, ghost = it.ghostAt > 0;
    if (age < L.popMs) k = 1 + it.popAmt * (1 - age / L.popMs);
    var spr = sprite(it, size), cx = x + size / 2, cy = y + size / 2;
    if (ghost) { var ga = 1 - (now - it.ghostAt) / L.ghostMs; e.globalAlpha = PA * Math.max(0, ga) * 0.95; }
    if (k !== 1) { e.save(); e.translate(cx, cy); e.scale(k, k); e.drawImage(spr, -size / 2, -size / 2, size, size); e.restore(); }
    else e.drawImage(spr, x, y, size, size);
    if (it.flash && age < L.popMs * 1.2) {
      e.globalAlpha = PA * (ghost ? Math.max(0, 1 - (now - it.ghostAt) / L.ghostMs) : 1) * Math.max(0, 0.85 * (1 - age / (L.popMs * 1.2)));
      e.fillStyle = L.flash; e.fillRect(x, y, size, size);
    }
    e.globalAlpha = PA * (ghost ? Math.max(0, 1 - (now - it.ghostAt) / L.ghostMs) : 1);
    var bh = Math.max(1.5, size * L.bar.height);
    if (!ghost && it.t > 0 && it.peak > 0) {
      var f = Math.max(0, Math.min(1, it.t / it.peak));
      e.fillStyle = L.bar.bg; e.fillRect(x, y + size + 1, size, bh + 1);
      e.fillStyle = it.color; e.fillRect(x + 0.5, y + size + 1.5, (size - 1) * f, bh);
    }
    if (!ghost && it.absorb >= 0) {
      var ah = Math.max(1.5, size * L.bar.absorbHeight);
      e.fillStyle = L.bar.bg; e.fillRect(x + 1, y + 1, size - 2, ah);
      e.fillStyle = L.bar.absorb; e.fillRect(x + 1, y + 1, (size - 2) * it.absorb, ah);
    }
    if (!ghost && it.amt >= 0) { /* v92t (Scott pt1685u): the shield amount, e.g. Iron Tithe, under the icon (below the time bar) */
      var SA = (D.playerBuffs || {}).amount || {}, apx = Math.max(8, Math.round(size * (SA.px || 0.58)));
      var as_ = numSprite(String(it.amt), apx, SA.fill || "#bfe6ff");
      e.drawImage(as_.c, x + size / 2 - as_.w / 2, y + size + 1 + bh + 1);
      if (it.t > 0 && SA.showSeconds !== false) {
        var spx = Math.max(7, Math.round(size * (SA.secPx || 0.5))), ss = numSprite(String(Math.ceil(it.t)), spx, SA.secFill || "#ffffff");
        e.drawImage(ss.c, x + size - 0.5 - (ss.w - ss.padX), y + size * 0.62 - ss.baseY, ss.w, ss.h);
      }
    }
    var n = ghost ? it.ghostN : it.n;
    if (n > 1) {
      var px = Math.max(7, Math.round(size * L.count.px)), ns = numSprite(String(n), px, L.count.fill);
      e.drawImage(ns.c, x + size - 0.5 - (ns.w - ns.padX), y + size * 0.62 - ns.baseY, ns.w, ns.h);
    }
    e.globalAlpha = 1;
  }
  // counts how many items would be drawn (live or still ghosting)
  function shown(tr) { var c = 0, it, i; for (i = 0; i < tr.items.length; i++) { it = tr.items[i]; if (it.live || it.ghostAt) c++; } return c; }
  function row(e, tr, cx, y, size, gap, max, plusPx, now, align, labelPx) {
    var total = shown(tr); if (!total) return 0;
    var n = Math.min(total, max), extra = total - n, w = n * size + (n - 1) * gap, i, it, x, drawn = 0;
    var plusW = extra > 0 ? plusPx * 2.1 : 0, x0 = align === "left" ? cx : cx - (w + plusW) / 2;
    x = x0;
    for (i = 0; i < tr.items.length && drawn < n; i++) {
      it = tr.items[i]; if (!it.live && !it.ghostAt) continue;
      icon(e, it, x, y, size, now);
      if (labelPx > 0) { e.font = "700 " + labelPx + "px sans-serif"; e.textAlign = "center"; e.textBaseline = "top"; e.lineWidth = 2.5; e.strokeStyle = "rgba(0,0,0,0.9)"; e.fillStyle = "#f4ecdf"; var lb = it.short || it.name; e.strokeText(lb, x + size / 2, y + size + 1); e.fillText(lb, x + size / 2, y + size + 1); }
      x += size + gap; drawn++;
    }
    if (extra > 0) {
      var ps = numSprite("+" + extra, plusPx, "#ffffff");
      e.drawImage(ps.c, x + 1 - ps.padX, y + size / 2 - ps.baseY + plusPx * 0.36, ps.w, ps.h);
    }
    return drawn;
  }

  /* TTPC-307 N-ShowPoisonStackCounterOnEnemies (Scott t2204u): vibrant green poison stack badge beside the enemy's overhead
     health bar (and on the top boss bar), showing the live unified stack count (ABPoison.stacks). Canvas UI pill + droplet. */
  var badgeStats = { drawn: 0, last: null };
  function poisonStacks(m) { try { return root.ABPoison && ABPoison.stacks ? ABPoison.stacks(m) : ((m && m._abPs) || []).length; } catch (x) { return 0; } }
  function drawPoisonBadge(e, cx, cy, h, n) {
    if (!(n > 0)) return;
    var txt = "\u00d7" + n, fs = Math.max(9, Math.round(h * 0.95));
    e.save();
    e.font = "800 " + fs + "px system-ui, -apple-system, Segoe UI, sans-serif";
    e.textBaseline = "middle"; e.textAlign = "left";
    var tw = e.measureText(txt).width, drop = h * 0.42, padX = Math.max(3, h * 0.28);
    var w = padX + drop * 2 + 2 + tw + padX, x = cx, y = cy - h / 2, r = h / 2;
    e.shadowColor = "rgba(90,255,110,0.85)"; e.shadowBlur = Math.max(4, h * 0.45);
    e.fillStyle = "rgba(8,28,10,0.92)";
    e.beginPath(); e.moveTo(x + r, y); e.lineTo(x + w - r, y); e.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2); e.lineTo(x + r, y + h); e.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5); e.closePath(); e.fill();
    e.shadowBlur = 0;
    e.lineWidth = Math.max(1, h * 0.1); e.strokeStyle = "#7dff6a"; e.stroke();
    // droplet
    var dx = x + padX + drop, dy = y + h / 2;
    e.fillStyle = "#5cff4d";
    e.beginPath(); e.moveTo(dx, dy - drop * 1.05); e.quadraticCurveTo(dx + drop * 1.05, dy + drop * 0.25, dx, dy + drop * 0.95); e.quadraticCurveTo(dx - drop * 1.05, dy + drop * 0.25, dx, dy - drop * 1.05); e.closePath(); e.fill();
    e.fillStyle = "#d9ffd0"; e.beginPath(); e.arc(dx - drop * 0.3, dy + drop * 0.15, drop * 0.25, 0, Math.PI * 2); e.fill();
    e.fillStyle = "#eaffdf"; e.fillText(txt, dx + drop + 2, dy + 0.5);
    e.restore();
    badgeStats.drawn++; badgeStats.last = n; root.__poisonBadge = badgeStats;
  }

  /* monster hook: the context is translated to the monster's feet, same numbers as the health bar (abHp). */
  function drawMon(e, m, n, sc) {
    if (!D && !cfg()) return;
    if (!flag("monster") || m.dead || m.friendly) return;
    var psN = poisonStacks(m);
    if (psN > 0) {
      var bh = Math.max(3, Math.round(n * 0.075)), by = -n * (m.mini ? 1.45 : 1.05) * Math.min(1.5, sc) - bh;
      var bw = Math.max(18, n * 0.62 * Math.min(1.6, sc));
      var hasBar = !m.boss && m.maxHp && m.hp < m.maxHp && m.hp > 0;
      e.save(); drawPoisonBadge(e, bw / 2 + 4, hasBar ? by + bh / 2 : by - Math.max(9, bh * 2.6) / 2 - 1, Math.max(11, bh * 2.8), psN); e.restore();
    }
    var t0 = perf.on ? NOW() : 0, c = D.monster, tr = trackerFor(m, false);
    var cnt = collectMonster(m);
    if (!cnt && !tr) { if (perf.on) { perf.ms += NOW() - t0; perf.n++; } return; }
    var now = NOW(); PA = root.ABSkillFx && root.ABSkillFx.plateAlpha ? root.ABSkillFx.plateAlpha(m) : 1;
    if (!tr) tr = trackerFor(m, true);
    update(tr, now);
    if (!tr.items.length) { PA = 1; return; }
    var size = m.boss ? c.size.boss : (m.rank === "elite" || m.rank === "champion" || m.mini) ? c.size.elite : c.size.normal;
    var max = m.boss ? c.max.boss : (m.rank === "elite" || m.rank === "champion" || m.mini) ? c.max.elite : c.max.normal;
    var h = Math.max(3, Math.round(n * 0.075)), y = -n * (m.mini ? 1.45 : 1.05) * Math.min(1.5, sc) - h;
    row(e, tr, 0, y + h + c.drop, size, c.gap, max, c.plusPx, now, "center", 0);
    PA = 1;
    if (perf.on) { perf.ms += NOW() - t0; perf.n++; }
  }

  /* screen hook: hero row and boss mirror, drawn once per frame after the world. */
  function rects(now) {
    if (now - rectCache.at < 350) return rectCache;
    rectCache.at = now;
    var P = D.player, doc = root.document;
    var l = doc.querySelector(P.orb.lifeSelector), mm = doc.querySelector(P.orb.manaSelector), b = doc.querySelector(D.monster.bossBar.selector);
    var sb = doc.getElementById("stam-bar"); rectCache.stam = sb && !sb.classList.contains("hidden") && sb.offsetParent !== null ? sb.getBoundingClientRect() : null;
    rectCache.life = l ? l.getBoundingClientRect() : null; rectCache.mana = mm ? mm.getBoundingClientRect() : null;
    rectCache.boss = (b && !b.classList.contains("hidden") && doc.body.classList.contains("boss-up")) ? b.getBoundingClientRect() : null;
    var v = doc.getElementById("view"), vr = v && v.getBoundingClientRect(); rectCache.view = vr || null;
    return rectCache;
  }
  var lastG = null, lastView = null;
  function drawScreen(e, g, s, W, H, o) {
    frameNo++; lastG = g; lastView = { w: W, h: H };
    if (!D && !cfg()) return;
    if (!o || o.mode !== "play" || !o.player) return;
    var t0 = NOW(), P = D.player, cr = null, tS = perf.on ? t0 : 0;
    var plrOn = flag("player"), bcl = root.document.body.classList;
    if (P.replaceFxRow !== false && bcl.contains("ab-dbf-plr") !== plrOn) bcl.toggle("ab-dbf-plr", plrOn);
    if (plrOn) {
      var cnt = collectPlayer(o.player), tr = trackerFor(o.player, false);
      if (cnt || tr) {
        if (!tr) tr = trackerFor(o.player, true);
        update(tr, t0);
        if (tr.items.length) {
          var size = P.size, y, cx;
          if (P.placement === "feet") { var f = g(o.player.x, o.player.y); cx = f.x; y = f.y + P.feet.drop; }
          else {
            cr = rects(t0); var vr = cr.view || { left: 0, top: 0, width: W, height: H }, kx = W / Math.max(1, vr.width), ky = H / Math.max(1, vr.height);
            if (cr.life && cr.mana) { cx = ((cr.life.left + cr.mana.right) / 2 - vr.left) * kx; y = (Math.min(cr.life.top, cr.mana.top) - vr.top) * ky - P.orb.lift - size; }
            if (P.orb.aboveStamina !== false && cr.stam && cr.stam.height > 0 && cr.stam.width > 0) { /* v92t: the stamina bar sits where the buff icons were drawn and hid them */
              var syTop = (cr.stam.top - vr.top) * ky, sx0 = (cr.stam.left - vr.left) * kx, sx1 = (cr.stam.right - vr.left) * kx;
              var ext = size + 2 + Math.max(1.5, size * D.look.bar.height) + 1 + Math.round(size * (((D.playerBuffs || {}).amount || {}).px || 0.58)) * 1.3;
              if (cx + 60 > sx0 && cx - 60 < sx1 && y + ext > syTop - 2 && y < (cr.stam.bottom - vr.top) * ky + 2) y = syTop - 3 - ext;
            }
            else { cx = W / 2; y = H - 90; }
          }
          PA = root.ABSkillFx && root.ABSkillFx.plateAlpha ? root.ABSkillFx.plateAlpha(o.player) : 1;
          row(e, tr, cx, y, size, P.gap, P.max, P.plusPx, t0, "center", P.labelPx);
          PA = 1;
        }
      }
    }
    var bb = D.monster.bossBar;
    if (bb.enabled && flag("monster")) {
      cr = rects(t0);
      if (cr.boss) {
        var boss = null, ms = (o.world && o.world.monsters) || [], i;
        for (i = 0; i < ms.length; i++) if (ms[i].boss && !ms[i].dead) { boss = ms[i]; break; }
        if (boss) {
          var bps = poisonStacks(boss);
          if (bps > 0) {
            var vb = cr.view || { left: 0, top: 0, width: W, height: H }, kxB = W / Math.max(1, vb.width), kyB = H / Math.max(1, vb.height);
            var bhh = Math.max(15, Math.min(20, bb.size * 0.95));
            drawPoisonBadge(e, (cr.boss.right - vb.left) * kxB - 52, (cr.boss.bottom - vb.top) * kyB + bb.drop + bhh * 0.5, bhh, bps);
          }
          var bt = trackerFor(boss, false); collectMonster(boss); if (!bt && nR) bt = trackerFor(boss, true);
          if (bt) {
            update(bt, t0);
            var vr2 = cr.view || { left: 0, top: 0, width: W, height: H }, kx2 = W / Math.max(1, vr2.width), ky2 = H / Math.max(1, vr2.height);
            row(e, bt, (cr.boss.left - vr2.left) * kx2 + 2, (cr.boss.bottom - vr2.top) * ky2 + bb.drop, bb.size, bb.gap, bb.max, bb.labelPx + 2, t0, "left", 0);
          }
        }
      }
    }
    if (perf.on) { perf.ms += NOW() - tS; perf.n++; }
  }

  /* ---------- Options toggles ---------- */
  function val(s, which) { var c = cfg(); if (!c) return false; var v = s && s[which === "monster" ? c.monsterKey : c.playerKey]; return v == null ? c.defaultOn[which] !== false : !!v; }
  function button(s, which) {
    var c = cfg(); if (!c || c.enabled === false) return "";
    var L = c.labels;
    return '<button class="btn" data-act="debuff-' + (which === "monster" ? "mon" : "plr") + '">' + (which === "monster" ? L.monsterButton : L.playerButton) + ": " + (val(s, which) ? L.on : L.off) + "</button>";
  }
  function buttons(s) { return button(s, "monster") + button(s, "player"); }
  function toggle(which, s) {
    var c = cfg(), key = which === "monster" ? c.monsterKey : c.playerKey, v = !val(s, which); s[key] = v;
    var L = c.labels; return which === "monster" ? (v ? L.monsterToastOn : L.monsterToastOff) : (v ? L.playerToastOn : L.playerToastOff);
  }

  /* ---------- test / debug access ---------- */
  function stateOf(ent) {
    var tr = trackers.get(ent); if (!tr) return [];
    var out = [], i, it; for (i = 0; i < tr.items.length; i++) { it = tr.items[i]; out.push({ amt: it.amt, key: it.key, id: it.def ? it.def.id : it.key, n: it.n, t: it.t, peak: it.peak, live: it.live, ghost: !!it.ghostAt, ghostN: it.ghostN, flash: !!it.flash }); }
    return out;
  }
  function peek(ent) { // readings only, no tracker side effects: what the icons would show right now
    if (!cfg()) return []; var c = ent && ent.buffs !== undefined && ent.classId ? collectPlayer(ent) : collectMonster(ent), out = [];
    for (var i = 0; i < c; i++) out.push({ id: R[i].key, name: R[i].name, n: R[i].n, t: R[i].t });
    return out;
  }
  function screenOf(m) { // test helper: the monster's feet in CSS px on the page
    if (!lastG) return null; var P = lastG(m.x, m.y), v = root.document.getElementById("view").getBoundingClientRect();
    return { x: v.left + P.x * v.width / lastView.w, y: v.top + P.y * v.height / lastView.h };
  }
  function perfStats() { var r = { frames: perf.n, ms: perf.ms }; return r; }
  function perfReset(on) { perf.n = 0; perf.ms = 0; perf.on = !!on; }
  root.ABDebuffUI = { cfg: cfg, drawMon: drawMon, drawScreen: drawScreen, button: button, buttons: buttons, toggle: toggle, value: val, on: flag, stateOf: stateOf, screenOf: screenOf, peek: peek, defs: function () { cfg(); return defs; }, perf: perfStats, perfReset: perfReset, rects: function () { return rects(NOW()); }, resetSprites: function () { sprites = {}; } };
})(typeof window !== "undefined" ? window : self);
