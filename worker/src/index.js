/*
 * DSC Sync Worker — Cloudflare Worker + KV backend for Cybervlachos's
 * Combat Tracker. Implements the exact same REST contract as
 * server/sync-server.cjs, so the browser client (js/sync.js) works against
 * either backend by just changing the base URL.
 *
 * KV layout (per room code):
 *   meta:<ROOM>                → { key, createdAt }
 *   doc:<ROOM>:<coll>:<id>     → { updatedAt, rev, clientId, data }
 *   actions:<ROOM>             → JSON array, capped at 200
 *   peers:<ROOM>               → { clientId: { name, role, at } }
 *
 * Deploy: see worker/README.md.
 */

const CONTRACT = 1;
const MAX_BODY = 8 * 1024 * 1024;
const ACTION_CAP = 200;
const PEER_TTL_MS = 15000;

function normRoom(code) {
  const s = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return s || null;
}
function now() { return Date.now(); }
function randKey() {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return 'k-' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Key',
    'Cache-Control': 'no-store',
  };
}

function json(resBody, status) {
  return new Response(JSON.stringify(resBody), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders() },
  });
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}

// LWW merge — must stay identical to server/sync-server.cjs mergeDoc().
function mergeDoc(stored, inc, clientId) {
  if (!stored) return { accept: true, rev: 1 };
  const a = inc.updatedAt || 0, b = stored.updatedAt || 0;
  if (a > b) return { accept: true, rev: (stored.rev || 0) + 1 };
  if (a === b) {
    const ia = String(clientId || ''), ib = String(stored.clientId || '');
    if (ia > ib) return { accept: true, rev: (stored.rev || 0) + 1 };
    return { accept: false, rev: stored.rev || 1 };
  }
  return { accept: false, rev: stored.rev || 1 };
}

async function getMeta(env, room) {
  const raw = await env.SYNC_KV.get('meta:' + room);
  return raw ? JSON.parse(raw) : null;
}
async function putMeta(env, room, meta) {
  await env.SYNC_KV.put('meta:' + room, JSON.stringify(meta));
}
async function getDoc(env, room, coll, id) {
  const raw = await env.SYNC_KV.get('doc:' + room + ':' + coll + ':' + id);
  return raw ? JSON.parse(raw) : null;
}
async function putDoc(env, room, coll, id, doc) {
  await env.SYNC_KV.put('doc:' + room + ':' + coll + ':' + id, JSON.stringify(doc));
}

async function activePeers(env, room) {
  const raw = await env.SYNC_KV.get('peers:' + room);
  const peers = raw ? JSON.parse(raw) : {};
  const cutoff = now() - PEER_TTL_MS;
  const out = {};
  let changed = false;
  for (const [id, p] of Object.entries(peers)) {
    if ((p.at || 0) > cutoff) out[id] = p;
    else changed = true;
  }
  if (changed) await env.SYNC_KV.put('peers:' + room, JSON.stringify(out));
  return out;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    // Health — no auth.
    if (p === '/api/health' && request.method === 'GET') {
      return json({ ok: true, contract: CONTRACT, serverTime: now() });
    }

    const room = normRoom(url.searchParams.get('room'));
    const key = request.headers.get('X-Sync-Key') || url.searchParams.get('key');
    if (!room) return json({ ok: false, error: 'missing room' }, 400);

    let meta = await getMeta(env, room);

    // Session on a new room: first caller sets the key (cooperative server).
    if (!meta && p === '/api/session' && request.method === 'GET') {
      meta = { key: key || randKey(), createdAt: now() };
      await putMeta(env, room, meta);
    }
    if (!meta) return json({ ok: false, error: 'unknown room — ask the DM to start it' }, 404);
    if (!key || key !== meta.key) return json({ ok: false, error: 'bad sync key' }, 401);

    const clientId = url.searchParams.get('clientId') || '';

    if (p === '/api/session' && request.method === 'GET') {
      return json({ ok: true, contract: CONTRACT, room, key: meta.key, createdAt: meta.createdAt, serverTime: now(), peers: await activePeers(env, room) });
    }

    if (p === '/api/state' && request.method === 'GET') {
      const since = parseInt(url.searchParams.get('since') || '0', 10) || 0;
      const campaigns = [], diceHistory = [];
      for (const coll of ['campaigns', 'diceHistory']) {
        const list = await env.SYNC_KV.list({ prefix: 'doc:' + room + ':' + coll + ':' });
        const out = coll === 'campaigns' ? campaigns : diceHistory;
        for (const k of list.keys) {
          const id = k.name.slice(('doc:' + room + ':' + coll + ':').length);
          const d = await getDoc(env, room, coll, id);
          if (!d) continue;
          if (!since || (d.updatedAt || 0) > since) out.push({ id, updatedAt: d.updatedAt || 0, rev: d.rev || 1, data: d.data });
        }
      }
      const rawActions = await env.SYNC_KV.get('actions:' + room);
      const allActions = rawActions ? JSON.parse(rawActions) : [];
      const actions = allActions.filter(a => !since || (a.at || 0) > since).slice(-ACTION_CAP);
      return json({ ok: true, serverTime: now(), campaigns, diceHistory, actions, peers: await activePeers(env, room) });
    }

    if (p === '/api/push' && request.method === 'POST') {
      const body = await readJson(request);
      if (!body || !Array.isArray(body.docs)) return json({ ok: false, error: 'bad body' }, 400);
      const pushClient = body.clientId || clientId;
      const accepted = [], rejected = [];
      const writes = [];
      for (const doc of body.docs) {
        const coll = doc.collection === 'diceHistory' ? 'diceHistory' : 'campaigns';
        const id = String(doc.id || '').slice(0, 64);
        if (!id) { rejected.push(String(doc.collection || '?') + ':?'); continue; }
        const stored = await getDoc(env, room, coll, id);
        const m = mergeDoc(stored, doc, pushClient);
        if (m.accept) {
          const rec = { updatedAt: doc.updatedAt || now(), rev: m.rev, clientId: pushClient, data: doc.data };
          writes.push(putDoc(env, room, coll, id, rec));
          accepted.push(coll + ':' + id);
        } else {
          rejected.push(coll + ':' + id);
        }
      }
      await Promise.all(writes);
      return json({ ok: true, serverTime: now(), accepted, rejected });
    }

    if (p === '/api/action' && request.method === 'POST') {
      const body = await readJson(request);
      if (!body || !body.msg || typeof body.msg !== 'object') return json({ ok: false, error: 'bad body' }, 400);
      const msg = { ...body.msg, at: body.msg.at || now(), via: 'sync', clientId: body.clientId || clientId };
      const rawActions = await env.SYNC_KV.get('actions:' + room);
      const allActions = rawActions ? JSON.parse(rawActions) : [];
      allActions.push(msg);
      const capped = allActions.slice(-ACTION_CAP);
      await env.SYNC_KV.put('actions:' + room, JSON.stringify(capped));
      return json({ ok: true, at: msg.at });
    }

    if (p === '/api/ping' && request.method === 'POST') {
      const body = await readJson(request);
      const id = String((body && body.clientId) || clientId || 'anon').slice(0, 32);
      const raw = await env.SYNC_KV.get('peers:' + room);
      const peers = raw ? JSON.parse(raw) : {};
      peers[id] = {
        name: String((body && body.name) || '').slice(0, 40),
        role: String((body && body.role) || '').slice(0, 12),
        at: now(),
      };
      await env.SYNC_KV.put('peers:' + room, JSON.stringify(peers));
      return json({ ok: true, serverTime: now(), peers: await activePeers(env, room) });
    }

    if (p === '/api/room' && request.method === 'DELETE') {
      // Wipe docs + actions for the room (keys are namespaced, so list+delete).
      const prefixes = ['doc:' + room + ':campaigns:', 'doc:' + room + ':diceHistory:'];
      for (const prefix of prefixes) {
        let list;
        do {
          list = await env.SYNC_KV.list({ prefix });
          await Promise.all(list.keys.map(k => env.SYNC_KV.delete(k.name)));
        } while (list.truncated);
      }
      await env.SYNC_KV.delete('actions:' + room);
      await env.SYNC_KV.delete('peers:' + room);
      return json({ ok: true, serverTime: now() });
    }

    return json({ ok: false, error: 'not found' }, 404);
  },
};