/* r423 N-LightningLagBuildup: Cracked Bell death bursts chain through a packed group in one
   synchronous cascade. Every hit in that cascade pushes a small impact ring (#fff6e0), so one frame
   could hold thousands of rings and then draw each one. Ground loot from those wipes also rebuilt a
   radial glow and a linear beam gradient for every drop on every frame.
   This file only limits decorative rings and reuses cached glow/beam sprites. It does not touch damage,
   procs, cooldowns, or which loot stays on the ground. */
(function (root) {
  "use strict";
  var HIT_RING = "#fff6e0";
  var HIT_RING_CAP = 96;
  var EFFECT_CAP = 280;
  var stats = { trimmed: 0, peakBefore: 0, peakAfter: 0, glowSprites: 0, beamSprites: 0 };

  function isHitRing(b) {
    return b && b.type === "ring" && b.color === HIT_RING;
  }

  function trimEffects(state) {
    try { trimEffectsNow(state); } catch (e) { stats.trimErrors = (stats.trimErrors || 0) + 1; } /* r430: never throw into the draw */
  }
  function trimEffectsNow(state) {
    var fx = state && state.effects;
    if (!fx || fx.length <= HIT_RING_CAP) {
      if (fx && fx.length > stats.peakAfter) stats.peakAfter = fx.length;
      return;
    }
    if (fx.length > stats.peakBefore) stats.peakBefore = fx.length;
    var rings = 0, i;
    for (i = 0; i < fx.length; i++) if (isHitRing(fx[i])) rings++;
    var dropRings = rings > HIT_RING_CAP ? rings - HIT_RING_CAP : 0;
    var dropAny = fx.length - dropRings > EFFECT_CAP ? fx.length - dropRings - EFFECT_CAP : 0;
    if (dropRings <= 0 && dropAny <= 0) {
      if (fx.length > stats.peakAfter) stats.peakAfter = fx.length;
      return;
    }
    var keep = [];
    for (i = 0; i < fx.length; i++) {
      var b = fx[i];
      if (dropRings > 0 && isHitRing(b)) { dropRings--; stats.trimmed++; continue; }
      if (dropAny > 0 && b && b.type === "ring" && !isHitRing(b)) { dropAny--; stats.trimmed++; continue; }
      keep.push(b);
    }
    /* If non-hit rings were not enough to reach the total cap, drop oldest remaining rings. */
    if (dropAny > 0) {
      var keep2 = [];
      for (i = 0; i < keep.length; i++) {
        if (dropAny > 0 && keep[i] && keep[i].type === "ring") { dropAny--; stats.trimmed++; continue; }
        keep2.push(keep[i]);
      }
      keep = keep2;
    }
    state.effects = keep;
    if (keep.length > stats.peakAfter) stats.peakAfter = keep.length;
  }

  var glowCache = new Map(); /* r430: was "glow", which overwrote the glow() function below (var and function share one binding) */
  function glowSprite(color, rad) {
    var key = color + "|" + (Math.round(rad * 4) / 4);
    var c = glowCache.get(key);
    if (c) return c;
    var R = Math.ceil(rad) + 2;
    c = root.document.createElement("canvas");
    c.width = R * 2;
    c.height = R * 2;
    var x = c.getContext("2d");
    var g = x.createRadialGradient(R, R, 1, R, R, rad);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g;
    x.beginPath();
    x.arc(R, R, rad, 0, Math.PI * 2);
    x.fill();
    c._cx = R;
    glowCache.set(key, c);
    stats.glowSprites = glowCache.size;
    return c;
  }
  function glow(ctx, color, y0, rad) {
    try { return glowDraw(ctx, color, y0, rad); } catch (e) { stats.glowErrors = (stats.glowErrors || 0) + 1; return false; } /* r430: a glow failure falls back to the plain gradient */
  }
  function glowDraw(ctx, color, y0, rad) {
    if (!ctx || !(rad > 0) || !root.document) return false;
    var sp = glowSprite(color, rad);
    var R = sp._cx;
    ctx.drawImage(sp, -R, y0 - R);
    return true;
  }

  var beams = new Map();
  function beamSprite(color, h) {
    var hh = Math.max(1, Math.round(h * 2) / 2);
    var key = color + "|" + hh;
    var c = beams.get(key);
    if (c) return c;
    var H = Math.max(1, Math.ceil(hh));
    c = root.document.createElement("canvas");
    c.width = 24;
    c.height = H;
    var x = c.getContext("2d");
    var g = x.createLinearGradient(12, H, 12, H - hh);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 24, hh);
    c._h = hh;
    beams.set(key, c);
    stats.beamSprites = beams.size;
    return c;
  }
  function beam(ctx, color, x, m, h) {
    try { return beamDraw(ctx, color, x, m, h); } catch (e) { stats.beamErrors = (stats.beamErrors || 0) + 1; return false; } /* r430 */
  }
  function beamDraw(ctx, color, x, m, h) {
    if (!ctx || !(h > 0) || !root.document) return false;
    var sp = beamSprite(color, h);
    ctx.drawImage(sp, x - 12, m - h, 24, h);
    return true;
  }

  root.ABR423 = { trimEffects: trimEffects, glow: glow, beam: beam, stats: stats, HIT_RING_CAP: HIT_RING_CAP, EFFECT_CAP: EFFECT_CAP };
})(typeof window !== "undefined" ? window : self);


/* r423 N-LightningLagBuildup: FIFO queue for Cracked Bell death bursts and Sympathy chain jumps.
   Before, a death burst hit every foe in its radius inside the kill that caused it, and each of those
   hits could kill another Ringing foe (another burst) and set off Sympathy jumps, all in one
   synchronous cascade: thousands of hits in a single frame.
   Now sigKilled queues the burst and the Chanter's onHit queues the jump. Each frame, after the game
   update, the queue runs in FIFO order for about 5 ms and carries the rest to the next frames.
   A burst picks its targets with the same near() rule when it starts. Reactions caused by each hit
   run before that burst hits its next target, with the same damage math. Each kill queues its burst exactly once, as before.
   No cooldowns, no damage changes, no dropped bursts. */
(function (root) {
  "use strict";
  var BUDGET_MS = 5;
  var q = [];
  var head = 0;
  var draining = false;
  var stats = { queued: 0, bursts: 0, jumps: 0, steps: 0, drains: 0, maxQueue: 0, maxDrainMs: 0, errors: 0, lastError: null, heldFrames: 0 };

  function now() { return root.performance && performance.now ? performance.now() : Date.now(); }
  function size() { return q.length - head; }

  /* Insertion point for reactions queued while a queued job runs. They belong right after the job that
     caused them (depth-first, same order as the old synchronous cascade), ahead of later sibling jobs. */
  var running = 0, insertAt = -1;
  function push(job) {
    if (running > 0 && insertAt >= 0) {
      if (head > 0) { q.splice(0, head); insertAt -= head; head = 0; }
      q.splice(insertAt, 0, job);
      insertAt++;
    } else q.push(job);
    stats.queued++;
    if (size() > stats.maxQueue) stats.maxQueue = size();
  }

  function burst(e, x, y, r, el, amt, tag, color, opts) {
    var T = root.ABTree;
    install();
    push(capture({ kind: "burst", e: e, world: e.world, x: x, y: y, r: r, el: el, amt: amt, tag: tag, color: color, opts: opts }));
    stats.bursts++;
  }

  function jump(e, from, amount, n, pct, run, steps) {
    var T = root.ABTree;
    install();
    push(capture({ kind: "jump", e: e, world: e.world, from: from, amount: amount, n: n, pct: pct, run: run, steps: steps }));
    stats.jumps++;
  }

  function capture(job) {
    var T = root.ABTree;
    job.mul = T ? T.curMul : 1;
    job.skill = T ? T.curSkill : null;
    job.rw = root.ABRework && ABRework.currentAction ? ABRework.currentAction() : null;
    job.cast = root.ABR389 && ABR389.currentCast ? ABR389.currentCast() : 0;
    return job;
  }
  function withCtx(job, fn) {
    var T = root.ABTree;
    var run = function () {
      if (!T) return fn();
      var pm = T.curMul, ps = T.curSkill;
      T.curMul = job.mul; T.curSkill = job.skill;
      try { return fn(); } finally { T.curMul = pm; T.curSkill = ps; }
    };
    var run2 = function () {
      return root.ABR389 && ABR389.within && job.cast ? ABR389.within(job.cast, run) : run();
    };
    if (root.ABRework && ABRework.runAction && job.rw) return ABRework.runAction(job.e, job.rw, run2, null);
    return run2();
  }

  function startBurst(job) {
    var e = job.e, X = root.ABTree.tools;
    if (e.world !== job.world) return;
    /* Pick targets once when the burst starts, as the synchronous burst does. After a hit queues reactions,
       suspend this burst until those reactions (and theirs) finish, exactly like the old depth-first cascade.
       The world is held while the queue drains, so pausing between hits does not let monsters move or marks expire. */
    if (!job.done) {
      var suspended = false;
      withCtx(job, function () {
        if (!job.list) { job.list = X.near(e, job.x, job.y, job.r); job.i = 0; }
        while (job.i < job.list.length) {
          var before = stats.queued;
          var m = job.list[job.i++];
          X.hit(e, m, job.el, job.amt, job.tag, job.opts);
          if (stats.queued !== before) { suspended = true; break; }
        }
      });
      job.done = job.i >= job.list.length;
      if (suspended || !job.done) { push(job); return; }
    }
    e.effects.push({ type: "ring", x: job.x, y: job.y, radius: job.r, t: 0.3, max: 0.3, color: job.color || "#fff6e0" });
    root.ABTree.sigBursts = (root.ABTree.sigBursts || 0) + 1;
  }

  var origHit = null;
  function install() {
    var X = root.ABTree && root.ABTree.tools;
    if (!X || X.__r423hit || typeof X.hit !== "function") return;
    origHit = X.hit;
    X.hit = function (e, m, el, amt, tag, opts) {
      /* A later hit from the same cast must wait behind reactions already queued by earlier hits,
         otherwise the cast's next target is struck before those reactions land (order parity). */
      if (enabled && !draining && size() > 0) {
        push(capture({ kind: "hit", e: e, world: e.world, m: m, el: el, amt: amt, tag: tag, opts: opts, args: arguments }));
        stats.deferredHits = (stats.deferredHits || 0) + 1;
        return 0;
      }
      return origHit.apply(this, arguments);
    };
    X.__r423hit = true;
  }

  function step(job) {
    if (job.kind === "burst") startBurst(job);
    else if (job.kind === "jump") {
      if (job.e.world === job.world) {
        if (job.steps && job.n > 1) {
          var more = false;
          withCtx(job, function () {
            if (!job.it) job.it = job.steps(job.e, job.from, job.amount, job.n, job.pct);
            while (true) {
              var before = stats.queued, r = job.it.next();
              if (r.done) break;
              if (stats.queued !== before) { more = true; break; }
            }
          });
          if (more) push(job);
        } else withCtx(job, function () { job.run(job.e, job.from, job.amount, job.n, job.pct); });
      }
    } else if (job.kind === "hit") {
      if (job.e.world === job.world && origHit) withCtx(job, function () { origHit.call(root.ABTree.tools, job.e, job.m, job.el, job.amt, job.tag, job.opts); });
    } else job.run();
  }

  function drain() {
    if (draining || !size()) return;
    draining = true;
    stats.drains++;
    var t0 = now(), end = t0 + BUDGET_MS, n = 0;
    try {
      while (size()) {
        if (n > 0 && now() >= end) break;
        var job = q[head++];
        n++;
        stats.steps++;
        running++;
        insertAt = head;
        try { step(job); }
        catch (err) { stats.errors++; stats.lastError = String(err && err.stack || err).slice(0, 400); if (root.console) console.error("ABR423Q", err); }
        finally { running--; }
      }
    } finally {
      draining = false;
      if (head > 0 && (head === q.length || head > 512)) { q.splice(0, head); head = 0; }
      var d = now() - t0;
      if (d > stats.maxDrainMs) stats.maxDrainMs = d;
    }
  }

  /* While updates are held the effect list would never age, so rings pile up to the visual cap and cost draw time.
     Age and expire effects exactly as the update does; nothing else in the world moves. */
  function ageFx(e, dt) {
    if (!e || !e.effects || !(dt > 0)) return;
    for (var i = 0; i < e.effects.length; i++) e.effects[i].t -= dt;
    e.effects = e.effects.filter(function (n) { return n.t > 0; });
  }

  var enabled = true;
  root.ABR423Q = { enabled: function (v) { if (v !== undefined) enabled = !!v; return enabled; }, ageFx: ageFx, burst: burst, jump: jump, drain: drain, size: size, stats: stats,
    budget: function (ms) { if (ms > 0) BUDGET_MS = ms; return BUDGET_MS; } };
})(typeof window !== "undefined" ? window : self);
