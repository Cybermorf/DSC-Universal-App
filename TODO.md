# TODO

Open queue for the Universal App. Shipped work lives in the README roadmap and
status checklist; this file tracks what is still pending.

## Done

1. **Persistent DM navigation tabs** — the selected DM tab is saved on every
   switch (`dsc_last_view`) and restored on boot; invalid or campaign-less
   views self-heal. Players and the map pop-out keep their own landing views.

2. **Umbrarian template gating** — the Umbrarians tab/view stay hidden until
   the DM checks "Show Umbrarians reference" in Campaign Overview. The flag
   lives on the (synced) campaign, so remote clients pick it up and the gate
   re-applies on sync.

3. **D20 dice-roller icon** — the header dice button now draws a D20
   silhouette (hexagon + central diamond face + facet lines) instead of a d6.

4. **Hide the DM section from players** — server withholds DM-only campaign
   sections (`villains`, `factions`, `forces`, `sessions`, `notes`) from
   player pulls and preserves them across player pushes; the client clamps
   `setView` so players never land on DM views. Note: roles are
   self-declared over a shared sync key — this keeps the app from carrying
   DM data for normal players, not secrecy against hand-crafted requests.
   Bundled reference data (bestiary/umbrarians) is UI-gated, not sync-gated.
