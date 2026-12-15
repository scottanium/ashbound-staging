// Ashbound staging build config. Not loaded by the live site.
// Live config.js is untouched (STAGING: false, VERSION: "v84k").
// Staging uses its own prefix so existing ashbound-staging: keys are left in place and unused.
// No secrets belong here.
// LOW_FX: true trims skill effects (fewer particles, no glow sprites) for slow phones; players can also pick Particles: Low.
// v92r1: staging fix on v92r (Scott pt1680u-pt1684u): brown strip across the bottom on some iPhone Home Screen launches (iOS starts the page 62 px short with a stale top inset, WebKit bug 323403). js/ab-viewport.js re-measures at boot, splash lift, resize, pageshow and coming back, re-runs the HUD layout when the size changes, nudges the viewport tag, stretches to full height when it can, caps the landscape top inset; quest tracker kept below the hero panel. Knobs in data/boot.json viewport. No stat, damage or save change. SAVE_VERSION 9. Bumps the sw cache via config.js VERSION v92r1. Rollback: rollback-v92r.
self.ASHBOUND_CONFIG = { STAGING: true, VERSION: "v92r1", STORAGE_PREFIX: "ashbound-staging-v71:", LOW_FX: false };
// v92q2: staging hotfix on v92q (Scott pt1679u): attack button back to the 61 px he had after a resume on v92o (data/ui.json arc.strikeScale 1.22 -> 0.98). v92p kept measuring the untransformed HUD, so cold start, HUD editor and resume all show 61 px. Skill, ULT, potion and bottom-bar buttons unchanged. No stat or damage change. Saves and SAVE_VERSION 9 unchanged. Bumps the sw cache via config.js VERSION v92q2. Rollback: rollback-v92q.
