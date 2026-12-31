/* v84n (TTPC-49): per-line item compare. When a bag item opens next to the equipped item, each stat line on the bag
   item shows its difference against the worn item (green better, red worse), the base Damage / Defense lines do the
   same, and stats only the worn item has are listed as red "lose" lines. Totals add every mod list on the item:
   implicit, boot implicit, affixes, fixed (unique) mods, socketed runes and (v90x) the awaken / bound bonuses from ABAwaken.bagExtra. Colours and labels: data/ui.json "compare".
   v84x (TTPC-77): ABCompare.blockHtml lays the Compared to equipped list out as a two-column grid (layout in that same block).
   v86b (Scott t812u): dual slots (rings) get one compare block per slot, including an empty slot; blocksHtml lays them side by side.
   v88h: DPS uses dpsOf (dummy-combat estimate in data/ui.json compare.dps), not mid * APS. */
(function (root) {
  var cssDone = false;
  function cfg() { var u = (root.ASHBOUND_DATA && root.ASHBOUND_DATA.ui) || {}; return u.compare || {}; }
  function css() {
    if (cssDone || !root.document) return; cssDone = true;
    var c = cfg(), col = c.colors || {}, g = col.better || "#6fdc7a", b = col.worse || "#ff6a5a", L = c.layout || {};
    var cols = L.columns || 2, padX = L.padX != null ? L.padX : 6, padY = L.padY != null ? L.padY : 3;
    var gapX = L.gapX != null ? L.gapX : 10, gapY = L.gapY != null ? L.gapY : 1, cellGap = L.cellGap != null ? L.cellGap : 4;
    var fs = L.fontSize != null ? L.fontSize : 11, lh = L.lineHeight != null ? L.lineHeight : 15;
    var DL = c.dualLayout || {}, dualCols = DL.columns || 2, dualGap = DL.gap != null ? DL.gap : 6;
    var s = root.document.createElement("style"); s.id = "ab-compare-style";
    s.textContent = [
      ".detail .cmp-d{display:inline-block;margin-left:6px;font-weight:700;font-size:.92em;white-space:nowrap}",
      ".detail .cmp-d.up{color:" + g + " !important}", ".detail .cmp-d.down{color:" + b + " !important}",
      ".detail .affix.cmp-lost,html .detail .detail-scroll .affix.cmp-lost{color:" + b + " !important}",
      ".detail .cmp-gain-tag,html .detail .detail-scroll .cmp-gain-tag{display:inline-block;margin-right:5px;padding:0 4px;border:1px solid " + g + ";border-radius:2px;font-size:.78em;letter-spacing:.04em;text-transform:uppercase;vertical-align:1px;color:" + g + " !important;font-weight:700}",
      ".detail .affix.cmp-gain,html .detail .detail-scroll .affix.cmp-gain{color:" + g + " !important}",
      ".detail .cmp-lost-tag{display:inline-block;margin-right:5px;padding:0 4px;border:1px solid " + b + ";border-radius:2px;font-size:.78em;letter-spacing:.04em;text-transform:uppercase;vertical-align:1px}",
      ".detail .compare .le-delta.good{color:" + g + "}", ".detail .compare .le-delta.bad{color:" + b + "}",
      /* v84x (TTPC-77): two-column compare grid; sizes from data/ui.json compare.layout */
      ".detail .compare{display:flex;flex-direction:column;align-items:stretch;gap:" + gapY + "px;padding:" + padY + "px " + padX + "px;min-width:0;box-sizing:border-box;max-height:none;overflow:visible}",
      ".detail .compare-head{display:flex;justify-content:center;align-items:baseline;gap:" + cellGap + "px;width:100%;flex:0 0 auto;flex-wrap:wrap}",
      ".detail .compare-head-text{min-width:0;flex:1 1 auto;overflow-wrap:break-word}",
      ".detail .compare-head:has(.le-delta){justify-content:space-between}",
      ".detail .compare-grid{display:grid;grid-template-columns:minmax(0,1fr);row-gap:" + gapY + "px;width:100%;min-width:0}",
      ".detail .compare .le-delta{display:grid;grid-template-columns:auto minmax(0,1fr) minmax(0,auto);column-gap:" + cellGap + "px;align-items:baseline;min-width:0;max-width:100%;margin:0;padding:0;font-size:" + fs + "px;line-height:" + lh + "px;font-weight:700;white-space:normal}",
      ".detail .compare-head .le-delta{display:inline-flex;align-items:center;gap:3px;width:auto;max-width:100%;white-space:nowrap}",
      ".detail .compare .le-delta-name{grid-column:2;min-width:0;text-align:left;font-weight:600;overflow-wrap:break-word}",
      ".detail .compare .le-delta-val{grid-column:3;min-width:0;text-align:right;font-variant-numeric:tabular-nums;overflow-wrap:break-word}",
      ".detail .compare .le-nochange{display:block;width:100%;text-align:center;font-weight:600}",
      ".detail .compare .le-nochange::before{display:none;content:none;border:0}",
      /* v86b: two slot compare blocks side by side (phone landscape) */
      ".detail .compare-dual{display:grid;grid-template-columns:repeat(" + dualCols + ",minmax(0,1fr));gap:" + dualGap + "px;width:100%;min-width:0;align-items:start}",
      ".detail .compare-dual .compare{min-width:0;height:100%}",
      ".detail .compare-dual .le-delta{grid-template-columns:auto max-content minmax(0,auto)}",
      ".detail .compare-dual .le-delta-name{overflow-wrap:normal;word-break:normal;hyphens:manual}"
    ].join("\n");
    (root.document.head || root.document.documentElement).appendChild(s);
  }
  function add(T, k, v) {
    if (typeof v === "number") T[k] = (T[k] || 0) + v;
    else if (Array.isArray(v) && v.length === 2) { var o = T[k] || [0, 0]; T[k] = [o[0] + (+v[0] || 0), o[1] + (+v[1] || 0)]; }
  }
  function addMods(T, m) {
    if (!m) return;
    for (var k in m) {
      if (k === "skills" && m.skills && typeof m.skills === "object") { for (var id in m.skills) add(T, "skills:" + id, +m.skills[id] || 0); }
      else if (k === "treeSkills" && m.treeSkills && typeof m.treeSkills === "object") { for (var tid in m.treeSkills) add(T, "treeSkills:" + tid, +m.treeSkills[tid] || 0); }
      else add(T, k, m[k]);
    }
  }
  function totals(it) {
    var T = {};
    if (!it) return T;
    try { var bi = root.ABFeel && ABFeel.bootImplicitAffix && ABFeel.bootImplicitAffix(it); (bi || []).forEach(function (a) { addMods(T, a && a.mods); }); } catch (e) {}
    /* v84q: lines compare at Item Power (js/ab-power.js), the same numbers the tooltip and the stat sheet use */
    var P = root.ABPower && ABPower.on() ? function (m) { return ABPower.scaleMods(it, m); } : function (m) { return m; };
    var N = root.ABPower && ABPower.on() ? function (k, v) { return ABPower.num(it, k, v); } : function (k, v) { return v; };
    addMods(T, P(it.implicit));
    (it.affixes || []).forEach(function (a) { addMods(T, P(a && a.mods)); });
    addMods(T, P(it.fixedMods));
    /* v94a (Scott, Dec 18 2026): socketed gems / runes compare at their printed numbers (a socket holds the gem / rune item
       itself, which carries gemId / runeId, not mods), and the runeword bonus too, with no host item power. */
    (it.sockets || []).forEach(function (s) { if (!s) return; var fm = null;
      if (s.gemId) { var g = ((root.ASHBOUND_DATA || {}).shards || []).find(function (x) { return x.id === s.gemId; }); var n = g && g.modsBySlot || {}; fm = g ? (n[it.slot] || n["default"] || null) : null; }
      else if (s.runeId) { var r = ((root.ASHBOUND_DATA || {}).runes || []).find(function (x) { return x.id === s.runeId; }); fm = r ? r.mods : null; }
      else fm = s.mods || s.fixedMods;
      addMods(T, fm); });
    var _wids = (root.ABRunes && ABRunes.itemWords) ? ABRunes.itemWords(it) : ((it.twinRuneword || it.uniqueId === "ashen_twinrune_crown") && Array.isArray(it.runewords) ? it.runewords.filter(Boolean) : (it.runeword ? [it.runeword] : []));
    _wids.forEach(function (wid) { var wd = ((root.ASHBOUND_DATA || {}).runewords || []).find(function (x) { return x.id === wid; }); if (wd) addMods(T, root.ABRunes && ABRunes.wordMods ? ABRunes.wordMods(it, wd) : wd.mods); });
    /* v90x (Scott t1474u): compare adds the awaken Stage 1 best-line +20%, the Stage 2 theme line, the held-back leash bonus and bound affixes
       exactly like combat (ABAwaken.bagExtra), so a stat reads the same on the card, in the compare and on the sheet. */
    try { if (root.ABAwaken && ABAwaken.bagExtra) ABAwaken.bagExtra(it, T, function (m) { return m; }, function (t, m) { addMods(t, m); }); } catch (e) {}
    if (it.dmgMax) T["@dmg"] = [N("dmg", it.dmgMin || 0), N("dmg", it.dmgMax || 0)];
    if (it.defense) T["@def"] = N("defense", it.defense);
    return T;
  }
  /* keys in the same order Io() prints the lines (skills first, then the rest) */
  function keys(m) {
    if (!m) return [];
    var out = [];
    if (m.skills) for (var id in m.skills) out.push("skills:" + id);
    for (var k in m) { if (k === "skills") continue; if (k === "treeSkills" && m.treeSkills && typeof m.treeSkills === "object") { for (var tid in m.treeSkills) out.push("treeSkills:" + tid); continue; } out.push(k); }
    return out;
  }
  /* r434: display-only pre-Awaken copy. The saved item and its combat values are never changed. */
  var awCssDone=false;
  function hasAwaken(it) { return !!(it && it.awaken && (it.awaken.stage || 0) > 0 && (!root.ABPower || ABPower.on())); }
  function baseItem(it) {
    if (!hasAwaken(it)) return it;
    var b=Object.assign({},it);
    b.awaken=Object.assign({},it.awaken,{stage:0,active:null,starved:false,asleep:false});
    delete b.awaken.soul;
    return b;
  }
  function awCss() {
    if(awCssDone || !root.document)return;
    awCssDone=true;
    var st=root.document.createElement("style");st.id="ab-awaken-compare-style";
    var g=(cfg().colors||{}).better||"#6fdc7a";
    st.textContent=".aw-value{display:inline;font-family:inherit;font-weight:600;color:"+g+";white-space:nowrap}";
    (root.document.head||root.document.documentElement).appendChild(st);
  }
  var numRe=/[+−-]?(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?(?:%|s\b)?/g;
  function groups(text) {
    var out=[],m,prev=0;numRe.lastIndex=0;
    while((m=numRe.exec(text))) {
      var start=m.index,t=m[0];
      if(/^[−-]/.test(t)&&start>0&&/\d/.test(text.charAt(start-1))){start++;t=t.slice(1);}
      var end=m.index+m[0].length;
      var last=out[out.length-1];
      if(last&&/^\s*[–—-]\s*$/.test(text.slice(last.end,start))){last.end=end;last.text=text.slice(last.start,end);}
      else out.push({start:start,end:end,text:t});
    }
    numRe.lastIndex=0;
    return out;
  }
  function numberInfo(t){
    var m=/^([+−-]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(.*)$/.exec(t);
    if(!m)return null;
    var v=parseFloat(m[2].replace(/,/g,"")+(m[3]?"."+m[3]:""));
    return {v:m[1]==="-"||m[1]==="−"?-v:v,dec:m[3]?m[3].length:0,unit:m[4],comma:m[2].indexOf(",")>=0};
  }
  function added(a,b){
    var re=function(t){return String(t).match(new RegExp(numRe.source,"g"))||[];};
    var A=re(a.text).map(numberInfo),B=re(b.text).map(numberInfo);
    if(!A.length||A.length!==B.length||A.some(function(x){return !x;})||B.some(function(x){return !x;}))return null;
    var ds=A.map(function(x,i){
      var y=B[i],dec=Math.max(x.dec,y.dec),d=Number((y.v-x.v).toFixed(dec));
      var text=String(Math.abs(d));
      if(x.comma||y.comma){
        var sp=text.split(".");
        text=sp[0].replace(/\B(?=(\d{3})+(?!\d))/g,",")+(sp.length>1?"."+sp[1]:"");
      }
      return {d:d,text:text};
    });
    if(ds.every(function(x){return x.d===0;}))return "";
    var unit=B[B.length-1].unit||A[A.length-1].unit||"";
    var signed=function(x){return (x.d<0?"−":"+")+x.text;};
    if(ds.length===1)return signed(ds[0])+unit;
    if(ds.every(function(x){return x.d>=0;}))return "+"+ds.map(function(x){return x.text;}).join("–")+unit;
    if(ds.every(function(x){return x.d<=0;}))return "−"+ds.map(function(x){return x.text;}).join("–")+unit;
    return ds.map(signed).join(" to ")+unit;
  }
  function bonusHtml(text){
    awCss();
    var g=(cfg().colors||{}).better||"#6fdc7a";
    return '<span class="aw-value aw-bonus" style="color:'+esc(g)+' !important">'+'['+esc(text)+']'+'</span>';
  }
  /* r434: base stat followed by only the amount awakening adds. */
  function pair(base,current,multi) {
    base=String(base==null?"":base);current=String(current==null?"":current);
    if(base===current)return esc(current);
    var A=groups(base),B=groups(current),changed=[];
    if(A.length!==B.length||!A.length)return esc(current);
    var ok=true;
    A.forEach(function(x,i){
      if(x.text===B[i].text)return;
      var d=added(x,B[i]);
      if(d==null){ok=false;return;}
      if(d)changed.push({i:i,text:d});
    });
    if(!ok)return esc(current);
    if(!changed.length)return esc(base);
    if(!multi && changed.length===1)return esc(base)+" "+bonusHtml(changed[0].text);
    var out="",pos=0;
    changed.forEach(function(x){
      var a=A[x.i];
      out+=esc(base.slice(pos,a.end))+" "+bonusHtml(x.text);
      pos=a.end;
    });
    return out+esc(base.slice(pos));
  }
  function single(k,v) {
    var m={};
    if(k.indexOf("skills:")===0){m.skills={};m.skills[k.slice(7)]=v;}
    else if(k.indexOf("treeSkills:")===0){m.treeSkills={};m.treeSkills[k.slice(11)]=v;}
    else m[k]=v;
    return m;
  }
  function flat(m) {
    var o={};if(!m)return o;
    for(var k in m){
      if((k==="skills"||k==="treeSkills")&&m[k]&&typeof m[k]==="object"){
        for(var id in m[k])o[k+":"+id]=m[k][id];
      }else o[k]=m[k];
    }
    return o;
  }
  function zero(v){return Array.isArray(v)?v.map(function(x){return typeof x==="number"?0:x;}):(typeof v==="number"?0:v);}
  function statLines(n,printedLines,base,scale,IoFn) {
    if(!base||!n||!n.mods)return null;
    var current=flat(n._ab434current||n.mods);
    var shown=flat(n._ab434shown||n.mods);
    var raw=n._ab434?(n._ab434.extra?{}:n._ab434.mods):n.mods;
    var bm=raw||{};
    if(!(n._ab434&&n._ab434.extra))bm=scale(base,bm,n.sys)||{};
    var bf=flat(bm),ks=keys(n.mods),out=[];
    var aligned=ks.length===printedLines.length;
    for(var i=0;i<printedLines.length;i++){
      var cur=String(printedLines[i]);
      var k=aligned?ks[i]:null;
      if(k==null){out.push(esc(cur));continue;}
      var bmod;
      if(Object.prototype.hasOwnProperty.call(bf,k))bmod=single(k,bf[k]);
      else {
        if(!(n._ab434&&n._ab434.extra)){out.push(esc(cur));continue;}
        bmod=single(k,zero(shown[k]));
      }
      var bl=root.ABSustain&&ABSustain.modLines?ABSustain.modLines(bmod,IoFn):IoFn(bmod);
      var bt=bl&&bl.length?String(bl[0]):"";
      if(!bt) {
        var gs=groups(cur);
        if(gs.length&&n._ab434&&n._ab434.extra)bt=cur.slice(0,gs[0].start)+(Array.isArray(shown[k])?"0–0":"0")+cur.slice(gs[0].end);
        else {out.push(esc(cur));continue;}
      }
      out.push(pair(bt,cur,false));
    }
    return out;
  }

  /* Comparison uses the normal rows for current effective values. */
  function mergeRows(baseRows,currentRows){return currentRows;}
  function ctx(item, peer) {
    if (!item || !peer || peer.uid === item.uid) return null;
    css();
    var mine = totals(item), other = totals(peer), p = root.ASHBOUND && ASHBOUND.state && ASHBOUND.state.player;
    if (p && root.ABTree && ABTree.gearBlocked) {
      [mine, other].forEach(function (T) { for (var k in T) if (k.indexOf("skills:") === 0 && ABTree.gearBlocked(p, k.slice(7))) delete T[k]; });
    }
    return { mine: mine, peer: other, shown: {} };
  }
  function val(v) { return Array.isArray(v) ? (v[0] + v[1]) / 2 : (v || 0); }
  function num(d) { var a = Math.abs(d); return (a >= 10 || Math.abs(a - Math.round(a)) < 0.05) ? String(Math.round(a)) : (Math.round(a * 10) / 10).toFixed(1); }
  function lowerBetter(k) { return (cfg().lowerIsBetter || []).indexOf(k) >= 0; }
  function span(c, k, d, text) {
    if (Math.abs(d) < 0.05) return "";
    var good = lowerBetter(k) ? d < 0 : d > 0;
    return '<span class="cmp-d ' + (good ? "up" : "down") + '" data-cmp="' + k + '" data-delta="' + Math.round(d * 100) / 100 + '">' + text + "</span>";
  }
  function fmt(d) { var c = cfg(); return (d > 0 ? (c.plus || "+") : (c.minus || "\u2212")) + num(d); }
  /* v90d: a min-max delta used to read "\u22122951\u2013\u22125902". Template compare.rangeDelta keeps both signs and the word "to". */
  function rangeText(d0, d1) {
    var tpl = cfg().rangeDelta || "({lo} to {hi})";
    return String(tpl).split("{lo}").join(fmt(d0)).split("{hi}").join(fmt(d1));
  }
  /* delta for one printed stat line; each stat shows once (its first line) */
  /* v94b N-CompareGains (Scott Dec 21): stats only the viewed item has (the worn item has none of it) get a green GAIN tag,
     the mirror of the red LOSE tag on stats only the worn item has, so brand-new stats read as gains at a glance. */
  function gainTag() { var t = cfg().gainTag || "Gain"; return '<span class="cmp-gain-tag" data-cmp-gain="1">' + esc(t) + "</span>"; }
  function isNew(c, k) {
    if (!c || !k || cfg().gainTagOn === false) return false;
    var a = c.mine[k], b = c.peer[k];
    return Math.abs(val(a)) >= 0.05 && (b == null || Math.abs(val(b)) < 0.05) && (lowerBetter(k) ? val(a) < 0 : val(a) > 0);
  }
  function mark(c, k) {
    if (!c || !k || c.shown[k]) return "";
    c.shown[k] = 1;
    var g = isNew(c, k) ? gainTag() : "";
    var a = c.mine[k], b = c.peer[k];
    if (Array.isArray(a) || Array.isArray(b)) {
      var A = Array.isArray(a) ? a : [0, 0], B = Array.isArray(b) ? b : [0, 0], d0 = A[0] - B[0], d1 = A[1] - B[1];
      if (Math.abs(d0) < 0.05 && Math.abs(d1) < 0.05) return g;
      return g + span(c, k, (d0 + d1) / 2, (d0 === d1 ? fmt(d0) : rangeText(d0, d1)));
    }
    var d = (a || 0) - (b || 0);
    return g + span(c, k, d, fmt(d));
  }
  /* v90x: Lose lines round like the awake card lines do (ABAwaken rnd: whole number from 10 up, one decimal below), so Lose +13% matches the +13% the worn card prints */
  function cardRound(v) { if (Array.isArray(v)) return v.map(cardRound); if (typeof v !== "number") return v; return Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10; }
  /* stats only the worn item has: [{key, mods}] for the page to print with its own line text */
  function lost(c) {
    if (!c) return [];
    var out = [];
    for (var k in c.peer) {
      if (k.charAt(0) === "@" || c.shown[k] || c.mine[k] != null) continue;
      if (Math.abs(val(c.peer[k])) < 0.05) continue;
      var m = {}, pv = cardRound(c.peer[k]);
      if (k.indexOf("skills:") === 0) { m.skills = {}; m.skills[k.slice(7)] = pv; } else if (k.indexOf("treeSkills:") === 0) { m.treeSkills = {}; m.treeSkills[k.slice(11)] = pv; } else m[k] = pv;
      out.push({ key: k, mods: m });
    }
    return out;
  }
  function lostTag() { return cfg().lostTag || "Lose"; }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); }
  function valueOf(u) {
    if (u.value != null) return u.value;
    var t = String(u.text || ""), lab = String(u.label || "");
    if (lab && t.length > lab.length && t.slice(-lab.length) === lab) return t.slice(0, t.length - lab.length).trim();
    return t;
  }
  function rowHtml(u) {
    var cls = "small le-delta " + (u.delta > 0 ? "good up" : "bad down");
    var attrs = ' data-delta="' + (Math.round(u.delta * 100) / 100) + '" data-stat="' + esc(u.label) + '"';
    var inner;
    if (u.label === "DPS") inner = esc(u.text);
    else inner = '<span class="le-delta-name">' + esc(u.label) + '</span><span class="le-delta-val">' + esc(valueOf(u)) + "</span>";
    return '<div class="' + cls + '"' + attrs + ">" + inner + "</div>";
  }
  /* v84x (TTPC-77): Compared to equipped block. DPS stays first in the DOM (in the head) so existing tests still see it first; other stats go in a two-column grid. */
  function blockHtml(rows, labels) {
    css();
    var L = cfg(), head = esc((labels && labels.head) || L.head || "Compared to equipped");
    var list = rows || [], dps = [], rest = [];
    list.forEach(function (u) { (u.label === "DPS" ? dps : rest).push(u); });
    var h = '<div class="compare"><div class="compare-head"><span class="compare-head-text">' + head + "</span>" + (dps[0] ? rowHtml(dps[0]) : "") + "</div>";
    if (!list.length) h += '<div class="small muted le-delta le-nochange" data-delta="0">' + esc((labels && labels.noChange) || L.noChange || "No change") + "</div>";
    else if (rest.length) h += '<div class="compare-grid">' + rest.map(rowHtml).join("") + "</div>";
    return h + "</div>";
  }

  function dualSlots(slot) {
    var m = cfg().dualSlots || {};
    var list = slot && m[slot];
    return (list && list.length) ? list : null;
  }
  function slotName(slot) {
    var n = (cfg().slotNames || {})[slot];
    return n || slot || "";
  }
  function fmtTpl(s, bag) {
    s = String(s || "");
    Object.keys(bag || {}).forEach(function (k) {
      s = s.split("{" + k + "}").join(bag[k] == null ? "" : String(bag[k]));
    });
    return s;
  }
  function dualHead(slot, item) {
    var L = cfg(), name = slotName(slot), empty = L.dualEmpty || "empty";
    if (!item) return fmtTpl(L.dualHeadEmpty || "Compared to {slot} ({empty})", { slot: name, name: "", empty: empty });
    if (item.name) return fmtTpl(L.dualHeadNamed || L.dualHead || "Compared to {slot}", { slot: name, name: item.name, empty: empty });
    return fmtTpl(L.dualHead || "Compared to {slot}", { slot: name, name: "", empty: empty });
  }
  /* v86b: one compare block per dual slot, laid out side by side so both fit a phone in landscape. */
  function blocksHtml(blocks) {
    css();
    var list = blocks || [];
    if (!list.length) return "";
    if (list.length === 1) return '<div class="compare-dual" data-slots="1">' + blockHtml(list[0].rows, list[0].labels) + "</div>";
    var inner = list.map(function (b) {
      var h = blockHtml(b.rows, b.labels);
      return '<div class="compare-slot" data-compare-slot="' + esc(b.slot || "") + '" data-empty="' + (b.occupied ? "0" : "1") + '">' + h + "</div>";
    }).join("");
    return '<div class="compare-dual" data-slots="' + list.length + '">' + inner + "</div>";
  }

  /* v88h: compare DPS is an estimate of dummy / combat DPS (data/ui.json compare.dps), not mid * APS. */
  function midDmg(s) {
    if (!s) return 0;
    var n = (s.physMin || 0) + (s.physMax || 0);
    var C = (cfg().dps || {});
    if (C.includeElem !== false) n += (s.fireMin || 0) + (s.fireMax || 0) + (s.coldMin || 0) + (s.coldMax || 0) + (s.lightMin || 0) + (s.lightMax || 0) + (s.poisonMin || 0) + (s.poisonMax || 0);
    return n / 2;
  }
  function critFactor(s) {
    var C = (cfg().dps || {});
    if (C.includeCrit === false) return 1;
    return 1 + ((s && s.crit) || 0) / 100 * (((s && s.critMult) || 1.5) - 1);
  }
  function dpsOf(s) {
    if (!s) return 0;
    var C = (cfg().dps || {}), mid = midDmg(s);
    var skill = C.skillHitMul != null ? C.skillHitMul : 3, apsW = C.apsWeight || 0;
    return mid * critFactor(s) * (skill + apsW * (s.aps || 1));
  }
  function dpsDelta(h, c, e) {
    if (!e || (e.slot !== "weapon" && e.slot !== "offhand") || !h || !c) return null;
    var d = dpsOf(c) - dpsOf(h);
    if (Math.abs(d) < 0.05) return null;
    var v = (Math.round(d * 10) / 10).toFixed(1);
    return { label: "DPS", delta: d, value: (d > 0 ? "+" : "") + v, text: (d > 0 ? "+" : "") + v + " DPS" };
  }

  root.ABCompare = { hasAwaken: hasAwaken, baseItem: baseItem, pair: pair, statLines: statLines, mergeRows: mergeRows,  totals: totals, keys: keys, ctx: ctx, mark: mark, lost: lost, lostTag: lostTag, cfg: cfg, blockHtml: blockHtml, dualSlots: dualSlots, slotName: slotName, dualHead: dualHead, blocksHtml: blocksHtml, gainTag: gainTag, isNew: isNew, dpsOf: dpsOf, dpsDelta: dpsDelta, midDmg: midDmg };
})(typeof window !== "undefined" ? window : self);
