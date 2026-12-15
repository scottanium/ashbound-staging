// Ashbound staging build config. Not loaded by the live site.
// Live config.js is untouched (STAGING: false, VERSION: "v84k").
// Staging uses its own prefix so existing ashbound-staging: keys are left in place and unused.
// No secrets belong here.
// LOW_FX: true trims skill effects (fewer particles, no glow sprites) for slow phones; players can also pick Particles: Low.
// v92q2: staging hotfix on v92q (Scott pt1679u): attack button back to the 61 px he had after a resume on v92o (data/ui.json arc.strikeScale 1.22 -> 0.98). v92p kept measuring the untransformed HUD, so cold start, HUD editor and resume all show 61 px. Skill, ULT, potion and bottom-bar buttons unchanged. No stat or damage change. Saves and SAVE_VERSION 9 unchanged. Bumps the sw cache via config.js VERSION v92q2. Rollback: rollback-v92q.
self.ASHBOUND_CONFIG = { STAGING: true, VERSION: "v92q2", STORAGE_PREFIX: "ashbound-staging-v71:", LOW_FX: false };
