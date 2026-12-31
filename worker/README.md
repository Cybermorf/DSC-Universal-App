# DSC Sync Worker (Cloudflare Workers + KV)

Cloud-hosted backend for the Combat Tracker's session sync. Implements the
exact same REST contract as `server/sync-server.cjs`, so the app's Sync panel
works against it unchanged — paste the Worker URL into the panel instead of a
local server URL. Use it when players are **not** on your network and you
don't want to run a tunnel.

## Deploy (one time)

```powershell
npx wrangler login                      # opens browser; needs a Cloudflare account
npx wrangler kv namespace create SYNC_KV
# → copy the printed "id" into wrangler.toml (kv_namespaces → SYNC_KV → id)
npx wrangler deploy                     # first deploy prints your workers.dev URL
```

The Worker URL looks like `https://dsc-sync.<your-subdomain>.workers.dev`.

## Use

1. Deploy, then open the app → **Sync** (DM side).
2. Server URL: the workers.dev URL. Room: any code (e.g. `JGLE3E`). Key:
   anything you invent — the first connect creates the room with that key.
3. Connect, then share the generated player link (it embeds the Worker URL,
   room and key).

## Notes

- KV free tier: 1000 writes/day is plenty for tabletop sync (pushes are
  debounced and skipped when nothing changed; the action log caps at 200).
- Rooms persist in KV indefinitely. To wipe one, use the panel's Reset room
  (DELETE /api/room) — it clears documents, actions and peers.
- The contract is v1: `/api/health`, `/api/session`, `/api/state`,
  `/api/push`, `/api/action`, `/api/ping`, `DELETE /api/room`, all keyed by
  `room` + `X-Sync-Key`. Both backends keep last-writer-wins merge logic
  byte-identical on purpose — change one, change the other.