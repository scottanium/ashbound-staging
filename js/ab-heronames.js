/* TTPC-300 N-UniqueHeroDefaultNames (Scott Dec 22, t2084u): each playable class gets its own distinct default
   hero name on character creation instead of "Mara" for everyone. A name the player typed is always kept;
   only an empty field or an untouched default follows the selected class. A default that an existing saved
   hero already uses gets a numeral suffix (e.g. "Ashwyn II") so new heroes don't collide. SAVE_VERSION stays 9. */
(function (root) {
  "use strict";
  var DEFAULTS = {
    cinder_warden: "Ashwyn",
    salt_reaver: "Brakka",
    briar_stalker: "Thistle",
    reed_caller: "Mirelle",
    bell_chanter: "Solenne"
  };
  var ROMAN = ["", "", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI"];
  function base(cls) { return DEFAULTS[cls] || DEFAULTS.cinder_warden; }
  function savedNames(slots) {
    var out = [];
    (slots || []).forEach(function (s) { if (s && !s.empty && s.name) out.push(String(s.name).trim().toLowerCase()); });
    return out;
  }
  function forClass(cls, slots) {
    var b = base(cls), used = savedNames(slots);
    if (used.indexOf(b.toLowerCase()) < 0) return b;
    for (var i = 2; i < ROMAN.length; i++) {
      var c = b + " " + ROMAN[i];
      if (c.length <= 14 && used.indexOf(c.toLowerCase()) < 0) return c;
    }
    return b;
  }
  function isDefault(name) {
    var n = String(name == null ? "" : name).trim().toLowerCase();
    if (!n || n === "mara") return true;
    for (var k in DEFAULTS) {
      var b = DEFAULTS[k].toLowerCase();
      if (n === b) return true;
      if (n.indexOf(b + " ") === 0 && /^[ivx]+$/.test(n.slice(b.length + 1))) return true;
    }
    return false;
  }
  /* Name shown in the create screen field. */
  function createValue(draft, cls, slots) {
    if (draft != null && String(draft).trim() !== "" && !isDefault(draft)) return draft;
    return forClass(cls, slots);
  }
  root.ABHeroNames = { defaults: DEFAULTS, base: base, forClass: forClass, isDefault: isDefault, createValue: createValue };
})(typeof window !== "undefined" ? window : self);
