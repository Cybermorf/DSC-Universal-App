# DSC-Universal-App

A free Universal VTT created mainly for the Dark Sun Chronicles campaign setting.

One static, offline-first web app that merges the three apps of the DSC family —
the **Combat Tracker**, **DSCToolkt** (DM toolkit) and **DSCPlayer-Companion**
(player sheets) — into a single experience with a DM/Player role switch.

---

## Why this repo exists

The three sibling apps have drifted apart (duplicated data files, diverged
custom content, three storage schemas) while sharing most of their DNA. A full
integration analysis was performed on 2026-12-28; the working copy lives in
the Combat Tracker workspace (`analysis/UNIFIED-APP-ANALYSIS.md`). Key findings:

- Six core data files (`phb-data.js`, `bestiary-data.js`, `equipment-data.js`,
  `class-tables-data.js`, `extensions.js`, `data/srd-5.2.1-pack.json`) are
  **byte-identical** across all three apps.
- `spells-data.js` differs by only **4 lines**; `custom-content-data.js`
  (~3 MB each) has **structurally diverged** and needs a JSON-level union merge.
- All three already speak a shared **`characterId` upsert protocol**, so
  characters import/merge cleanly between them today.
- The Combat Tracker already contains the **player-role plumbing**
  (`?role=player`, VTT role, BroadcastChannel multi-window sync) — it is the
  natural base for the universal app.
- **DSCToolkt is the richest DM toolkit** (campaigns, full character sheets,
  DIE forces/factions, Umbrarian, bestiary, session log).
- **DSCPlayer-Companion** is a trimmed fork of DSCToolkt whose unique value is
  the **sheet-lock** DM→player handoff UI.

**Decision: Option B — one universal app** (Combat Tracker as the base), with
all integration work happening **here**, leaving the three original repos
untouched as reference/fallback.

Source repos (reference only):

- https://github.com/Cybermorf/Cybervlachos-s-Combat-Tracker
- https://github.com/Cybermorf/DSCToolkt
- https://github.com/Cybermorf/DSCPlayer-Companion

---

## UI design language — inspired by Aurora Builder

The visual direction follows the desktop **Aurora Builder** (the D&D 5e
character builder; community-continued as *Aurora Legacy*), analysed from its
installed build (WPF + MahApps.Metro + FirstFloor ModernUI, v1.0.82, 2020).
We adopt its **patterns and look**, not its code.

What Aurora's UI does well, and how it maps to this app:

| Aurora pattern (evidence) | Adoption in DSC-Universal-App |
|---|---|
| Custom **"Aurora Dark"** theme + accent brush system (MahApps `AccentBaseColor`/`AccentColor`/`HighlightBrush`/`IdealForeground` resources; extracted accent family **`#274546`** dark teal with `#CC/#99/#66` alpha variants) | Dark-first palette with a teal accent, defined once as CSS custom properties (`--accent`, `--accent-highlight`, `--accent-selection`); light mode optional later |
| **Tile-based navigation hub** (FirstFloor ModernUI) + **command buttons** with Title + Description + Icon + rounded corners | Tile dashboard as the app home; icon-rich sidebar nav (Material Design icon set) |
| **Expandable character panels** — `CharacterPanel{AbilityScores,Statistics,SavingThrows,Skills,QuickActions}Expanded` persisted settings | Character sheets as collapsible sections (Abilities / Stats / Saves / Skills / Quick Actions) with remembered expand/collapse state |
| **Selection expander grids** (`SelectionExpanderGridRowSize`, optional column headers) | Compact expandable grids for class / subclass / feature / equipment choices |
| **Quick search bar** (`QuickSearchBarEnabled`) | Global quick-search across spells, items, features, creatures |
| **Card-based sheet output** — spell / item / feature / attack "cards" with per-type page-break control, fillable form mode, bold-suffix formatting | Sheet preview rendered as cards; print stylesheet + "fillable" toggle for handouts |
| **Ability generation options** (method selector, base-score caps 3–30) | Roll / standard array / point-buy generator aligned with the existing CT & Toolkt logic |
| **Source restrictions** (`DefaultSourceRestrictions`, apply-on-new-character) | Source-tag filtering for compendium content (extends the bestiary source filter to all catalogs) |
| **Local content DB** (SQLite) + startup update/content checks | Maps to the existing IndexedDB compendium pattern; keep, add content-version stamp |
| **Runtime expression evaluation** (DynamicExpresso) for custom content | The existing `FEAT_MECHANICS` / economy engine covers this; note as the pattern for homebrew formulas |
| 1200×700 shell window default | Responsive layout baseline (desktop-first, tablet/mobile degrade) |

References (Aurora ecosystem):
- https://aurorabuilder.com/ (official site & documentation)
- https://github.com/Netrinil/Aurora (Aurora Legacy — content support for the desktop app)
- https://aurora-reborn.com/ (free offline 5e builder, Windows/Linux/Android)

---

## Roadmap

### Phase 0 — Data canonicalisation (safety first)

Goal: one canonical data layer, no drift, before any UI work.

1. Hash-audit and dedupe the six identical data files into a `core/` folder.
2. Merge `spells-data.js` (4-line divergence — take the Combat Tracker's
   repaired version as base, re-apply any Toolkt-only entries).
3. **Union-merge `custom-content-data.js`** as JSON with id/name-level dedup
   (the one genuinely fiddly task — a text merge would lose homebrew).
4. Promote Combat Tracker's extra modules into core: `feats-data.js`,
   `srd-5.2.1-feats-data.js`, `class-features-data.js`, `vtt-data.js`,
   `economy-fix.js`.
5. Port the 19-check regression harness; add checks for the merged data.

### Phase 1 — Feature unification (universal shell on the CT base)

1. Bring the Combat Tracker codebase in as the starting tree. **(Done in
   commit `28bfbe7`: app shell in, data scripts rewired to `core/js/`.)**
2. Port DSCToolkt sections as role-gated views: campaigns/session log/notes,
   full character sheets, villains, bestiary management, DIE forces/factions,
   Umbrarian tracking, compendium tools, CritterDB import tooling.
   **(Campaigns cluster — campaigns/overview/sessions — done in commit
   `3a17c25`: views and renderers restored verbatim from Toolkt, `setView`
   allowlist widened, leftover combat-tracker hide-rule selectors removed
   for the restored ids, and `load()` now bridges campaigns collected
   under `dsc_unified_v1`. Player mode keeps them hidden.)**
   **(Bestiary management — done in commit `4ec2e72`: `renderBestiary()`
   and its helpers, the filter bar, and the nav item restored verbatim
   from Toolkt, `setView` allowlist widened, `#view-bestiary` removed
   from the combat-tracker hide rule and added to the player-shell kill
   list. Player mode keeps it hidden.)**
   **(Umbrarian + DSC classes reference — done in commit `0b5b203`:
   `renderUmbrarians()` / `renderDscClasses()` and the `getPhbRaces()` /
   `getMoonPaths()` getters they call, nav items, and section markup
   restored verbatim from Toolkt, `setView` allowlist widened,
   `#view-umbrarians` / `#view-dsc-classes` removed from the
   combat-tracker hide rule and added to the player-shell kill list.
   Player mode keeps them hidden.)**
    **(Character sheets & party roster — done in commit `aa01509`:
    `renderParty()` / `promptCharacter()` and the full sheet machinery
    (sheet add/edit/view/print, level-up, ASI/feats/resources editors,
    spell prep & slot tracking, multiclass, umbrarian sheet blocks,
    villain prompt) restored verbatim from Toolkt — 114 functions, each
    verified single-def; `setView` allowlist widened with `party`, nav
    item and `#view-party` markup added, `#view-party` removed from the
    combat-tracker hide rule and added to the player-shell kill list.
    Player mode keeps it hidden.)**
    **(Dynamic influence engine — forces, factions, notes — done in
    commit `8703c7d`: `generateFaction()` / `generateForce()` /
    `normalizeForce()`, the influence math (`dominantInfluence`,
    `influenceReach`), the force-turn loop (`runForceTurn` /
    `forceTurn`, player disruption, goal retraction), and the
    `renderFactions()` / `renderForces()` / `renderNotes()`
    renderers restored verbatim from Toolkt — 17 functions, each
    verified single-def; `setView` allowlist widened with
    `factions`, `forces`, `notes`, nav items and section markup
    added, the three ids removed from the combat-tracker hide
    rule and added to the player-shell kill list. Player mode
    keeps them hidden.)**
    **(Compendium search + CritterDB mapper — done in commit
    `7875901`: `buildFeatureCompendiumEntries()` /
    `renderFeatureCompendium()` and `mapCritterDbCreature()`
    restored verbatim from Toolkt, plus the missing
    `stripHtmlTags` helper. Both call sites (Tools init render,
    CritterDB import paths) already existed, so this was a pure
    stub replacement — no nav/allowlist wiring needed.)**
3. Port DSCPlayer-Companion's **sheet-lock** UI (players edit only equipment,
   HP/conditions, level-ups, unclaimed ASI slots on locked sheets).
    **(Sheet-lock handoff — done in commit `beb2ab7`: first complete
    player-mode save asks to lock the sheet, then locked sheets disable
    identity/build fields — name, race, background, alignment, world,
    ability scores — while equipment, inventory, HP/conditions, death
    saves, inspiration, level-ups, multiclass rows, and unclaimed ASI
    slots stay editable; a skill unlock state machine
    (`getSkillUnlockState` / `applySkillUnlockFromClasses`, seeded from
    `window.__skillBaseline` at modal open) re-enables skill picks only
    when a new class arrives at level-up. `isPlayerApp()` now also
    honors the persisted player role — the missing activation, since
    the lock code had been inert since `aa01509`. Also defines
    `classLevelsSummary`, which party cards already referenced but
    nothing defined (card rendering crashed without it). Verified
    in-browser: player mode shows the lock banner, disabled fields,
    and locked skills; DM mode opens the same sheet fully editable
    with no lock prompt.)**
4. Role switch: extend the existing `isPlayerRole()` / `?role=player` /
   `getVttRole()` mechanism into a first-class DM/Player toggle; player mode
   hides DM-only sections. **(Done in commit `f9e83ee`: header toggle persists
   `dsc_unified_role`, reuses the `vtt-player` map-only shell + `setView()`,
   fully reversible via a `dsc-app-player` marker class.)**
5. Storage migration: one-time importer from `darkSunChronicles_v1` (Toolkt)
   and `darkSunChronicles_player_v1` (Companion) into a new `dsc_unified_v1`
   key, mapping campaigns/characters by `characterId`; legacy keys kept as
   untouched backups. Combat/map state nests under the campaign. **(Done in
   commit `9eb4874`: idempotent `migrateLegacyState()` runs before `load()`,
   merges campaigns by id and characters by `characterId`, legacy keys
   preserved.)**
6. Dedupe the dice roller (keep CT's), Open5e sync (CT's supersedes both),
   VTT I/O (Foundry/Roll20 — already in CT and Toolkt), custom-content pack
   I/O (CT's UI + Toolkt's `DSCToolkt-compendium-v2` format). **(Resolved in
   commit `0e9f1ab` after a dedupe audit: dice, Open5e sync and VTT I/O are
   each already single-sourced in the Combat Tracker base (git-blame
   verified), so only the content-pack path needed work — compendium storage
   dropped homebrew races/classes/subclasses/feats on every save/load
   round-trip, and the importer's `window` exposure sat after the IIFE
   close, silently disabling extensions.js pack imports until the manual
   import UI ran first.)**
7. Extend the regression suite to cover sheet mutation, role gating, and the
   storage migration. **(Done in commit `1b23d20`: three new checks in the
   one-button harness — HP/temp-HP mutation clamps, the DM/Player role toggle
   with sheet-lock and validator behaviour, and the legacy-state migration
   (merge, dedupe, idempotence). All checks run in the mute sandbox and
   snapshot/restore role and storage state; verified 22/22 in a browser.)**

### Phase 2 — Aurora-inspired UI overhaul

1. Dark theme + teal accent system as CSS custom properties (per the table
   above); consistent iconography. **(Done in commit `26e93d9`: the Aurora
   accent family — base/mid/highlight/bright shades plus RGB components so
   alpha tints compose from one source — plus bright-text and ink tokens now
   live in `:root`, and every recurring hardcoded color literal (139 hex
   sites, 79 rgba tints, 3 stale fallbacks, 2 selection rings) points at
   them; the two near-duplicate greens were folded in. Canvas paint
   colors stay literal since `var()` cannot reach them. Iconography
   lands with item 2's sidebar. The Emerald/Ember role split lands in
   `e7a8635`: `body.vtt-player` re-declares the accent family in Ember
   hues, so every shade and alpha tint in the Player-only shell re-hues
   together while DM and Combat keep Emerald; the two literals `var()`
   cannot reach — reaction-toast border and ally token ring — now
   resolve role-aware.)**
2. Tile-based home dashboard + icon sidebar navigation. **(Icon sidebar
   nav shipped earlier; the dashboard landed in commit `1f3dc8d`: Overview
   now opens with six at-a-glance tiles — encounter, party, sessions,
   factions & forces, world, open hooks — each reusing the sidebar icon
   language and doubling as a `setView()` quick-jump, with the campaign
   edit cards kept intact below.)**
3. Character sheets rebuilt as expandable panels with remembered state;
   selection expander grids for choices. **(Panel half shipped in commit
   `1ea8e5b`: every `.cs-panel` title on the sheet becomes a toggle with
   a ▾/▸ chevron, keyboard-accessible, and each category's open/closed
   choice persists across reloads in `dsc_cs_panel_state_v1` — global per
   section, not per character, so preferences follow the sheet layout.
   Print output stays fully expanded by design since it is a separate
   document. The expander-grid half shipped too: race selection and the
   level-up class picker are grouped tile grids over hidden mirror
   selects, so every existing change-listener keeps working unchanged.
   The multiclass editor rows and the equipment browser keep their
   current controls (search + list) since converting them would need
   deeper wiring rework; the feature-choice pickers arrive with the
   class feature/ASI editor work.)**
4. Global quick search across all catalogs. **Shipped: a Ctrl+K (or `/`)
   overlay indexes spells, equipment, feats, races, classes, subclasses,
   backgrounds, the bestiary, and the class-feature mechanics registry.
   Hits are scored by where the term lands (name-prefix > name-contains >
   meta > detail), grouped by catalog with per-group caps, and each row
   opens a detail modal whose confirm button jumps to the owning view
   (e.g. "Open in Bestiary"). DM-only: the player shell hides the button
   and the overlay refuses to open for players. The modal parks the
   overlay while open and restores it with the same query afterwards.**
5. Card-based sheet preview with print/fillable-sheet output. **Shipped:
   roster cards and the sheet toolbar gain a Preview button that opens a
   compact summary card (identity header with AC/HP/init/passive, ability
   scores, attack summary, resources, equipped gear) with an "Open Full
   Sheet" jump. The sheet's Print button now opens a three-way menu: the
   existing fully expanded sheet, an editable pre-filled A4 form (every
   value sits in an input you can tweak before printing), or a blank
   worksheet of empty boxes for handwriting a new character. The
   expanded-sheet print path is unchanged.**
6. Merge and modernise the three stylesheets (~200 KB total) into one theme
   layer; responsive breakpoints (desktop-first). **Shipped (dedupe pass):
   the three sources were already folded into one styles.css historically;
   this pass merged four provably disjoint duplicate rule blocks and dropped
   two exact duplicate media rules, proven cascade-identical across all
   1060 selector contexts by a postcss before/after diff. The 47 overlapping
   redefinitions stay as intentional later-wins override patches; breakpoint
   width normalisation and the !important audit remain optional follow-ups.**

### Phase 3 (optional, separate decision) — Sync backend

Only if the manual JSON export/import flow becomes the bottleneck: a small
server (e.g. Cloudflare Worker + KV) for live character-sheet sync, shared
combat state and sessions. Breaks the "pure static, no backend" property all
three source apps hold, so it is deferred until Phases 0–2 ship. **(Shipped
in `62a40c1`–`68d6d98`, both backends in one repo: one REST wire contract
implemented twice — a zero-dependency DM-run server (`server/sync-server.cjs`
with `--tunnel` for off-network access, no account needed) and a Cloudflare
Worker + KV variant (`worker/`, deploy steps in `worker/README.md`). The
browser client (`js/sync.js`) polls every 4 s, pushes debounced, and merges
campaigns and dice history with last-writer-wins; combat actions relay
through the existing player/DM handlers. The app stays deployable as pure
static GitHub Pages — sync only activates when a DM connects a room, and
BroadcastChannel same-browser sync keeps working either way. Map image/video
assets never cross the wire; remote fog/tokens travel as combat-state
messages, not assets.)**

### Phase 4 — the deferred "Later" bucket

The two items the analysis set aside as "Later", now promoted to a phase
with honest scope:

1. **Live Dungeon Alchemist sync.** Shipped. Dungeon Alchemist has no
   public API, so "live" is a DM-side watcher built into the sync server:
   run it with `--watch <export-folder>` and it watches for
   `.uvtt` / `.dd2vtt` / image / JSON exports; on change (800 ms debounce,
   SHA-256 dedupe) it copies the file into `server/data/files/` (served at
   `/files/<name>`) and relays a `da-map-update` action through the Phase 3
   room. Connected clients hot-swap the active map when the hash changes —
   the DM into the campaign, players in the map-only shell (verified
   live: image swap and UVTT grid change both applied on connected
   clients). The wire contract itself does not change: map updates ride
   the existing action fan-out, and only the local-server backend can
   serve the image bytes (a Worker cannot host static files), so on the
   Worker backend the `.uvtt` metadata (grid, doors, lights) syncs but the
   image stays a manual import.
2. **Foundry / Roll20 import.** Already shipped with Phase 1's VTT I/O
   consolidation (commit `0e9f1ab` audit): `importPartyRoster()` accepts
   Foundry actor lists and single dnd5e actors, and Roll20 flat attribute
   bags (best-effort mapping, since Roll20 has no character-create API),
   normalised by `core/js/vtt-data.js`; export runs both directions.
   Phase 4's job for this item was verification: the round-trip harness
   `core/tools/vtt-roundtrip.mjs` (Foundry list + single actor, Roll20
   payload + single character, re-import merge) — which found and fixed
   two gaps: exports now carry the tracker id so re-imports merge
   instead of duplicating, and Roll20 `npc_hp_max` is read back so hpMax
   survives the round trip.

---

## Sync — setup guide

Sync keeps every device on the same state: characters, combat, sessions,
dice history. It is opt-in — the app works fully offline (BroadcastChannel
same-browser sync + JSON export/import), and a room only activates when a
DM connects one.

### 1. Start the room (DM side)

From the repo folder:

```
node server/sync-server.cjs                 # auto room + key, this machine only
node server/sync-server.cjs --room MYROOM   # fixed room code
node server/sync-server.cjs --host 0.0.0.0  # LAN players can join
node server/sync-server.cjs --tunnel        # public URL, playable from anywhere
node server/sync-server.cjs --watch <dir>   # live Dungeon Alchemist map sync
```

Options: `--port` (default 8787), `--key <secret>` (else one is generated).
The server prints a **player link** (`…index.html?role=player&room=…&mapPopout=1&syncUrl=…&syncKey=…`)
— share it with your players; treat it like a Wi-Fi password. State persists
to `server/data/<ROOM>.json`; restarting reloads the room from disk.

### 2. Connect the DM workspace

Open the app, switch to DM, go to the **Sync** tab:

- **Server URL / Room / Key** — fill from the server banner (or just press
  *Copy command* and paste it into a terminal). *Connect* joins the room;
  status dot, peers online and pending pushes update live.
- **Push now / Reset room** — force an upload, or wipe the room and start clean.
- **Unlock / Re-lock player sheets** — relayed to connected players; unlocking
  allows full sheet edits until their next save.
- **DM passcode** — choose something players were never told and press *Set /
  change passcode*. Only a salted hash is stored, and it syncs with the
  campaign. Players use it to unlock the hidden DM switch (icon-only, right
  of the dice roller on the player page). Until a passcode exists anywhere,
  the first switch is free — that bootstrap lets the DM open a fresh install.

### 3. Players

- **Join link** (recommended): the player link above opens straight on the
  Player Companion page and auto-connects — nothing to type.
- **Manually**: player page → **CONNECT** tab → Server URL, Room, Key →
  *Connect*. After building a character, pick it in the dropdown and press
  **Send latest copy to roster** — your copy and the DM's copy are compared
  and the most recently updated version wins.

### 4. What crosses the wire

Everything merges with last-writer-wins, but DM-only campaign fields
(villains, factions, forces, sessions, notes) are withheld from player
clients by the server; the passcode hash does sync so players can verify it.
Map image/video assets never cross the wire — remote fog/tokens travel as
combat-state messages.

### Alternatives & troubleshooting

- **Off-network, no install**: `--tunnel` prints a public trycloudflare.com
  URL and an updated player link; same as LAN otherwise.
- **Cloudflare Worker + KV** (no Node server): see `worker/README.md` for
  deploy steps — same wire contract.
- **Players can't connect**: same Wi-Fi? Use `--host 0.0.0.0`. Behind a
  router? Use `--tunnel`. Check the *Last sync* / *Peers online* stats in the
  DM Sync tab.
- **Room gone wrong**: *Reset room* on the DM side, or delete
  `server/data/<ROOM>.json` and restart the server.

## Ground rules

- **Static & offline-first**: no build step required; vanilla JS; GitHub Pages
  deploy. Any backend (Phase 3) is opt-in and separate.
- **Conventional commits** (subject ≤ 72 chars); SRD 5.2.1 remains the
  authoritative rules source.
- **Licenses**: this repo's code is MIT (see `LICENSE`); bundled data keeps
  its SRD / Open5e / CC-BY-4.0 attributions.
- **Safety**: the three original repos stay untouched; this repo is where all
  integration work happens. Old apps remain deployable as fallback until the
  universal app passes its regression suite.

## Status

- [x] Integration analysis & roadmap (this README)
- [x] Phase 0 — data canonicalisation — canonical layer in `core/`, verified by
  `core/tools/audit-data.mjs` (report: `core/DATA-AUDIT.md`); the 19-check
  combat regression harness ports with the Phase 1 app shell
- [x] Phase 1 — feature unification
- [x] Phase 2 — Aurora-inspired UI
- [x] Phase 3 — sync backend (optional)
- [x] Phase 4 — Later bucket: live Dungeon Alchemist sync (shipped,
  `--watch` folder watcher); Foundry/Roll20 import verified by
  `core/tools/vtt-roundtrip.mjs`
