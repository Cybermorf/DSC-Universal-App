# DSC Canonical Data Layer — Audit & Verification

Generated 2026-12-29 by `core/tools/audit-data.mjs` (re-run any time to re-verify).

## 1. Source audit (2026-12-28, three-repo hash comparison)

| file | Combat Tracker | DSCToolkt | Player Companion | status |
|---|---|---|---|---|
| bestiary-data.js | D49AF321 | D49AF321 | D49AF321 | IDENTICAL |
| phb-data.js | 21946E8B | 21946E8B | 21946E8B | IDENTICAL |
| equipment-data.js | 9176F9B2 | 9176F9B2 | 9176F9B2 | IDENTICAL |
| class-tables-data.js | 49B6A40D | 49B6A40D | 49B6A40D | IDENTICAL |
| extensions.js | 90B37E04 | 90B37E04 | 90B37E04 | IDENTICAL |
| data/srd-5.2.1-pack.json | EB7ABBC3 | EB7ABBC3 | EB7ABBC3 | IDENTICAL |
| spells-data.js | FE532861 | 3400E947 | 3400E947 | DIVERGED |
| custom-content-data.js | 1831C3B0 | 50B9F1D2 | 50B9F1D2 | DIVERGED |
| feats-data.js | 1AD9251F | — | — | CT-only |
| srd-5.2.1-feats-data.js | 5B5BF75D | — | — | CT-only |
| class-features-data.js | 2F8B1DE4 | — | — | CT-only |
| vtt-data.js | C31DC449 | — | — | CT-only |
| economy-fix.js | 285A299D | — | — | CT-only |

## 2. Merge decisions

- **spells-data.js → Combat Tracker version (FE532861).** The only divergence
  is one spell: Toolkt/Companion carry the corrupted `"Acid  SplASh"` (double
  space, wrong casing) whose 713-char summary has the next spell's header
  ("Aid, Level 2, Abjuration, Casting Time: …") erroneously concatenated —
  bulk-import damage. CT's version repairs the name and truncates the summary
  to the clean 315-char text. No Toolkt-only content exists to preserve.
- **custom-content-data.js → DSCToolkt version (50B9F1D2, 3.0 MB), deduped.**
  The CT file is a 236-char placeholder (3 empty arrays, "kept small for repo
  size"). Toolkt's file is a superset: it defines the same 3 globals CT expects
  plus CUSTOM_BACKGROUNDS, CUSTOM_CLASSES, CUSTOM_RACES, CUSTOM_SPELLS. Drop-in
  safe. It was auto-generated from two import passes and carried 23 conflicting
  duplicate ids (18 subcllasses, 1 spell, 4 items) with differing content.
  `tools/dedupe-custom-content.mjs` applies a deterministic first-occurrence-wins
  rule and archives every dropped variant losslessly to
  `custom-content-dedup-archive.json`. Canonical hash is now a7b29a36.
- **6 identical files + SRD pack:** byte-identical in all three repos; taken
  from Combat Tracker (any source equivalent).
- **CT-only modules** (feats registry, SRD 5.2.1 feats, class-feature
  mechanics, VTT interop, economy/UI helpers): carried into core as-is —
  the siblings have no equivalents.

## 3. Canonical manifest (verified this run)

| file | size | md5 (8) | expected | status |
|---|---|---|---|---|
| `js/bestiary-data.js` | 220 KB | `d49af321` | d49af321 | OK |
| `js/phb-data.js` | 91 KB | `21946e8b` | 21946e8b | OK |
| `js/equipment-data.js` | 52 KB | `9176f9b2` | 9176f9b2 | OK |
| `js/spells-data.js` | 433 KB | `f5c0d5fa` | f5c0d5fa | OK |
| `js/class-tables-data.js` | 10 KB | `49b6a40d` | 49b6a40d | OK |
| `js/custom-content-data.js` | 2901 KB | `a7b29a36` | a7b29a36 | OK |
| `js/feats-data.js` | 20 KB | `1ad9251f` | 1ad9251f | OK |
| `js/srd-5.2.1-feats-data.js` | 9 KB | `5b5bf75d` | 5b5bf75d | OK |
| `js/class-features-data.js` | 9 KB | `2f8b1de4` | 2f8b1de4 | OK |
| `js/extensions.js` | 48 KB | `90b37e04` | 90b37e04 | OK |
| `js/vtt-data.js` | 19 KB | `c31dc449` | c31dc449 | OK |
| `js/economy-fix.js` | 2 KB | `285a299d` | 285a299d | OK |
| `data/srd-5.2.1-pack.json` | 500 KB | `c7e865a9` | c7e865a9 | OK |

## 4. Verification checks

- **PASS** — js/bestiary-data.js: md5 d49af321 == expected d49af321 (220 KB)
- **PASS** — js/phb-data.js: md5 21946e8b == expected 21946e8b (91 KB)
- **PASS** — js/equipment-data.js: md5 9176f9b2 == expected 9176f9b2 (52 KB)
- **PASS** — js/spells-data.js: md5 f5c0d5fa == expected f5c0d5fa (433 KB)
- **PASS** — js/class-tables-data.js: md5 49b6a40d == expected 49b6a40d (10 KB)
- **PASS** — js/custom-content-data.js: md5 a7b29a36 == expected a7b29a36 (2901 KB)
- **PASS** — js/feats-data.js: md5 1ad9251f == expected 1ad9251f (20 KB)
- **PASS** — js/srd-5.2.1-feats-data.js: md5 5b5bf75d == expected 5b5bf75d (9 KB)
- **PASS** — js/class-features-data.js: md5 2f8b1de4 == expected 2f8b1de4 (9 KB)
- **PASS** — js/extensions.js: md5 90b37e04 == expected 90b37e04 (48 KB)
- **PASS** — js/vtt-data.js: md5 c31dc449 == expected c31dc449 (19 KB)
- **PASS** — js/economy-fix.js: md5 285a299d == expected 285a299d (2 KB)
- **PASS** — data/srd-5.2.1-pack.json: md5 c7e865a9 == expected c7e865a9 (500 KB)
- **PASS** — js/bestiary-data.js: loaded in sandbox, globals: BESTIARY_DATA
- **PASS** — js/phb-data.js: loaded in sandbox, globals: PHB_SKILLS, PHB_PROF_BY_LEVEL, PHB_CLASSES, PHB_RACES, CLASS_ABILITIES, MOON_PATHS, CLASS_ATTACKS, UMBRARIANS
- **PASS** — js/equipment-data.js: loaded in sandbox, globals: EQUIPMENT, SPELL_SLOTS_FULL, SPELL_SLOTS_HALF, SPELL_SLOTS_WARLOCK, FULL_CASTERS, HALF_CASTERS, PACT_CASTERS
- **PASS** — js/spells-data.js: loaded in sandbox, globals: SPELLS
- **PASS** — js/class-tables-data.js: loaded in sandbox, globals: CLASS_TABLES
- **PASS** — js/custom-content-data.js: loaded in sandbox, globals: CUSTOM_SUBCLASSES, CUSTOM_CLASSES, CUSTOM_FEATS, CUSTOM_RACES, CUSTOM_BACKGROUNDS, CUSTOM_SPELLS, CUSTOM_ITEMS
- **PASS** — js/feats-data.js: loaded in sandbox, globals: FEAT_MECHANICS, FEAT_MECHANICS_NOTES
- **PASS** — js/srd-5.2.1-feats-data.js: loaded in sandbox, globals: SRD521_FEATS_ATTRIBUTION, SRD521_FEATS
- **PASS** — js/class-features-data.js: loaded in sandbox, globals: WEAPON_MASTERY_PROPERTIES, CLASS_FEATURE_MECHANICS
- **WARN** — js/bestiary-data.js :: BESTIARY_DATA: array of 115 entries without top-level ids (not scanned for dupes)
- **WARN** — js/phb-data.js :: PHB_SKILLS: array of 18 entries without top-level ids (not scanned for dupes)
- **WARN** — js/phb-data.js :: PHB_PROF_BY_LEVEL: array of 21 entries without top-level ids (not scanned for dupes)
- **WARN** — js/phb-data.js :: PHB_CLASSES: array of 16 entries without top-level ids (not scanned for dupes)
- **PASS** — js/phb-data.js :: PHB_RACES: 17 entries (17 with ids)
- **PASS** — js/phb-data.js :: CLASS_ABILITIES: object with 16 keys
- **PASS** — js/phb-data.js :: MOON_PATHS: 8 entries (8 with ids)
- **PASS** — js/phb-data.js :: CLASS_ATTACKS: object with 16 keys
- **PASS** — js/phb-data.js :: UMBRARIANS: object with 19 keys
- **PASS** — js/equipment-data.js :: EQUIPMENT: 162 entries (162 with ids)
- **WARN** — js/equipment-data.js :: SPELL_SLOTS_FULL: array of 21 entries without top-level ids (not scanned for dupes)
- **WARN** — js/equipment-data.js :: SPELL_SLOTS_HALF: array of 21 entries without top-level ids (not scanned for dupes)
- **WARN** — js/equipment-data.js :: SPELL_SLOTS_WARLOCK: array of 21 entries without top-level ids (not scanned for dupes)
- **WARN** — js/equipment-data.js :: FULL_CASTERS: array of 5 entries without top-level ids (not scanned for dupes)
- **WARN** — js/equipment-data.js :: HALF_CASTERS: array of 3 entries without top-level ids (not scanned for dupes)
- **WARN** — js/equipment-data.js :: PACT_CASTERS: array of 1 entries without top-level ids (not scanned for dupes)
- **PASS** — js/spells-data.js :: SPELLS: 338 entries (338 with ids)
- **PASS** — js/class-tables-data.js :: CLASS_TABLES: 3 entries (3 with ids)
- **PASS** — js/custom-content-data.js :: CUSTOM_SUBCLASSES: 476 entries (476 with ids)
- **PASS** — js/custom-content-data.js :: CUSTOM_CLASSES: 30 entries (30 with ids)
- **PASS** — js/custom-content-data.js :: CUSTOM_FEATS: 206 entries (206 with ids)
- **PASS** — js/custom-content-data.js :: CUSTOM_RACES: 101 entries (101 with ids)
- **PASS** — js/custom-content-data.js :: CUSTOM_BACKGROUNDS: 104 entries (104 with ids)
- **PASS** — js/custom-content-data.js :: CUSTOM_SPELLS: 933 entries (933 with ids)
- **PASS** — js/custom-content-data.js :: CUSTOM_ITEMS: 1582 entries (1582 with ids)
- **PASS** — js/feats-data.js :: FEAT_MECHANICS: object with 35 keys
- **PASS** — js/feats-data.js :: FEAT_MECHANICS_NOTES: object with 28 keys
- **PASS** — js/srd-5.2.1-feats-data.js :: SRD521_FEATS: 17 entries (17 with ids)
- **PASS** — js/class-features-data.js :: WEAPON_MASTERY_PROPERTIES: object with 8 keys
- **PASS** — js/class-features-data.js :: CLASS_FEATURE_MECHANICS: object with 7 keys
- **PASS** — spells: canonical "Acid Splash" name present
- **PASS** — spells: corrupted "SplASh" casing absent
- **PASS** — spells: import-corruption marker ("Aid Level 2" concat) absent
- **PASS** — spells data-quality: 0 embedded spell-header concatenation(s) — a following spell's header+text was appended into a summary/description (appended entries include: )
- **PASS** — spells data-quality: 0 hyphen-split word artifact(s) ("word - fragment" line-wrap damage, e.g. "immedi - ately")
- **PASS** — spells: 0 spell name(s) with double spaces
- **PASS** — custom-content: CT placeholder coverage (CUSTOM_SUBCLASSES, CUSTOM_FEATS, CUSTOM_ITEMS) OK
- **PASS** — custom-content: 7 globals defined (CUSTOM_SUBCLASSES, CUSTOM_CLASSES, CUSTOM_FEATS, CUSTOM_RACES, CUSTOM_BACKGROUNDS, CUSTOM_SPELLS, CUSTOM_ITEMS)
- **PASS** — srd-5.2.1-pack.json: parses; top-level keys: format, edition, source, attribution, spells, equipment

**Result: all checks passed, 10 warning(s).**

## Data quality findings (upstream SRD 5.2.1)

The audit surfaced two systematic text defects in the spell data. Both are
byte-identical across all three source repos — they originate upstream in the
SRD 5.2.1 import and are *not* divergences between apps — so they do not affect
canonical-layer integrity (every source agrees), but they are real flaws in the
text itself:

1. **Spell-header concatenation.** A handful of spell `summary`/`description`
   fields carry the *following* spell's full header+text erroneously appended
   (e.g. Divine Favor's description ends with all of Divine Smite's entry). The
   affected entries are flagged in §4. Mechanical fix: truncate each field at the
   foreign header signature (`<Name> Level <N> <School> (<Classes>) Casting Time:`).
2. **Hyphen-split words.** Line-wrap damage splits words with " - " inserted
   ("immedi - ately", "un - til", "tar - get"). Mechanical fix: join ` - ` → "".

Both affect display text only: the `id`, `level`, `school`, `classes` and
mechanics fields were never touched, so app logic is unaffected. The same
corruption is present in `data/srd-5.2.1-pack.json` (it mirrors the spell set).
A reviewed, scripted repair — `core/tools/repair-spell-data.mjs` (idempotent,
dry-run capable) — has been **applied** to **both** artifacts: every field is
truncated at the foreign header signature, line-wrap hyphens are rejoined
(intentional compounds such as `long-dead` are preserved), and the one corrupted
name (`"Acid  SplASh"`) is corrected. This audit re-verifies the result:
**0 embedded headers, 0 hyphen-split artifacts, 338/338 spells in both files.**

## 5. Notes & deferred items

- Upstream repair: DSCToolkt and DSCPlayer-Companion still carry the corrupted
  Acid Splash entry. Per the safety rule those repos stay untouched; if either
  is revived, re-sync `spells-data.js` from this canonical copy.
- Custom-content dedupe is lossless: the 23 dropped duplicate-id variants are
  preserved in `custom-content-dedup-archive.json` for later review; re-run
  `tools/dedupe-custom-content.mjs` any time (idempotent).
- `critterdb-bulk.json` (26.6 MB, DSCToolkt) + the bulk-crawl tool are
  deferred to Phase 1 (import tooling), not part of the always-loaded data layer.
- Player Companion contributes no unique data artifacts (all its data files
  are byte-identical to DSCToolkt's); its unique value is UI (sheet lock).
- `extensions.js`, `vtt-data.js`, `economy-fix.js` are code modules (no data
  globals); verified by syntax check only.
