# assets/towngfx — painted town houses and town NPCs (v84v)
- **Houses** (`<zoneId>/{smith,inn,stall,house}.webp` for hearthveil, brinehollow, vesper_orchard, ashgate) and **town NPCs** (`npc/<uid>.webp`, the 12 standing town NPCs):
  generated with Grok Bot's image generator from text prompts written for this project, in the same painted style and magenta-backdrop pipeline as the zone art (`assets/zonegfx/CREDITS.md`),
  then processed by `tools/import_towngfx.py` (magenta key + despill from `tools/import_zonegfx.py`, rim defringe, trim, resize).
- Source images and prompts are kept outside the repo in `/workspace/ashbound-gfx/town-notes/gen-src/` and `town-notes/PROMPTS.md`.
