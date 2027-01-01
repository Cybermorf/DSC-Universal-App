# TODO

Open queue for the Universal App. Shipped work lives in the README roadmap and
status checklist; this file tracks what is still pending.

## Done

4. **Hide the DM section from players** — server withholds DM-only campaign
   sections (`villains`, `factions`, `forces`, `sessions`, `notes`) from
   player pulls and preserves them across player pushes; the client clamps
   `setView` so players never land on DM views. Note: roles are
   self-declared over a shared sync key — this keeps the app from carrying
   DM data for normal players, not secrecy against hand-crafted requests.
   Bundled reference data (bestiary/umbrarians) is UI-gated, not sync-gated.

## Pending

1. **Persistent DM navigation tabs** — the DM top tab bar should keep its
   active tab and layout across view switches and page reloads: persist the
   selected tab and restore it on boot.

2. **Umbrarian template gating** — hide the Umbrarians section by default and
   reveal it only after the DM enables it remotely through the sync room.

3. **D20 dice-roller icon** — reshape the dice-roller icon into a D20
   silhouette.
