#!/usr/bin/env node
/*
 * DSC Sync Server — zero-dependency relay for Cybervlachos's Combat Tracker.
 *
 * One REST contract (same as worker/src/index.js), three jobs:
 *   1. Hold the authoritative campaign + dice-history documents per room.
 *   2. Relay VTT action messages (player → DM combat patches, dice, claims).
 *   3. Track live peers so the DM panel can show who is connected.
 *
 * Usage:
 *   node server/sync-server.cjs                 # auto room + key, localhost only
 *   node server/sync-server.cjs --room JGLE3E   # fixed room code
 *   node server/sync-server.cjs --key mysecret  # fixed sync key (else generated)
 *   node server/sync-server.cjs --host 0.0.0.0  # allow LAN players
 *   node server/sync-server.cjs --tunnel        # public trycloudflare.com URL
 *   node server/sync-server.cjs --watch <dir>   # live Dungeon Alchemist sync:
 *                                               # watch an export folder and
 *                                               # push .uvtt/.dd2vtt/images
 *
 * Data persists to server/data/<ROOM>.json. The sync key is the only secret;
 * treat printed connection strings as you would a Wi-Fi password.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PAGES_URL = 'https://cybermorf.github.io/DSC-Universal-App/';
const CONTRACT = 1;
const MAX_BODY = 8 * 1024 * 1024; // 8 MB — campaigns with stripped media fit easily
const ACTION_CAP = 200;
const PEER_TTL_MS = 15000;
const SAVE_DEBOUNCE_MS = 120;

// ─── Args ───────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
function argVal(name, dflt) {
  const i = args.indexOf('--' + name);
  if (i === -1) return dflt;
  const v = args[i + 1];
  return (v === undefined || v.startsWith('--')) ? true : v;
}
const PORT = parseInt(argVal('port', '8787'), 10) || 8787;
const HOST = String(argVal('host', '127.0.0.1'));
const ROOM_ARG = String(argVal('room', '')).toUpperCase();
const KEY_ARG = String(argVal('key', ''));
const DATA_DIR = path.join(__dirname, 'data');
const FILES_DIR = path.join(DATA_DIR, 'files'); // DA-synced map media, served at /files/
const TUNNEL = !!argVal('tunnel', false);
const LAN = HOST !== '127.0.0.1';
const WATCH_DIR = String(argVal('watch', ''));
const WATCH_EXT = /\.(uvtt|dd2vtt|png|jpe?g|webp|json)$/i;
const MAX_WATCH_FILE = 25 * 1024 * 1024; // 25 MB — DA maps stay well under this
const WATCH_DEBOUNCE_MS = 800;

// ─── Helpers ────────────────────────────────────────────────────────────────
function normRoom(code) {
  const s = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return s || null;
}
function randKey() {
  return 'k-' + crypto.randomBytes(8).toString('hex');
}
function now() { return Date.now(); }

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Key',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, cb) {
  let len = 0;
  const chunks = [];
  req.on('data', (c) => {
    len += c.length;
    if (len > MAX_BODY) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    let obj = null;
    try { obj = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { obj = null; }
    cb(obj);
  });
  req.on('error', () => cb(null));
}

// ─── Room store ─────────────────────────────────────────────────────────────
const rooms = new Map();      // CODE → room object
const dirtyRooms = new Set(); // CODE → pending persist
let saveTimer = null;

function roomFile(code) {
  return path.join(DATA_DIR, code + '.json');
}

function loadRoom(code) {
  if (rooms.has(code)) return rooms.get(code);
  const file = roomFile(code);
  let room = null;
  try {
    if (fs.existsSync(file)) {
      room = JSON.parse(fs.readFileSync(file, 'utf8'));
      room.room = room.room || code;
      room.docs = room.docs || { campaigns: {}, diceHistory: {} };
      room.docs.campaigns = room.docs.campaigns || {};
      room.docs.diceHistory = room.docs.diceHistory || {};
      room.actions = room.actions || [];
      room.peers = room.peers || {};
      room.watchFiles = room.watchFiles || {}; // served name → last hash
      room.createdAt = room.createdAt || now();
    }
  } catch (e) {
    console.warn('could not read room file for', code, '— starting empty:', e.message);
    room = null;
  }
  if (!room) {
    room = {
      room: code,
      key: KEY_ARG || randKey(),
      createdAt: now(),
      docs: { campaigns: {}, diceHistory: {} },
      actions: [],
      peers: {},
      watchFiles: {},
      lastPushAt: 0,
    };
  }
  rooms.set(code, room);
  return room;
}

function persistRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  dirtyRooms.add(code);
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const list = [...dirtyRooms];
    dirtyRooms.clear();
    for (const c of list) {
      const r = rooms.get(c);
      if (!r) continue;
      try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        const tmp = roomFile(c) + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(r));
        fs.renameSync(tmp, roomFile(c));
      } catch (e) {
        console.warn('persist failed for', c, e.message);
      }
    }
  }, SAVE_DEBOUNCE_MS);
}

function persistAllSync() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  for (const code of [...rooms.keys()]) {
    const r = rooms.get(code);
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = roomFile(code) + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(r));
      fs.renameSync(tmp, roomFile(code));
    } catch (e) { /* best effort on exit */ }
  }
}

// ─── LWW merge (must stay identical to worker/src/index.js) ─────────────────
// Accept an incoming doc when its updatedAt is newer, or when equal and the
// incoming clientId sorts after the stored one. Bump rev on accept.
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

// ─── Player-scoped campaign data (role-aware sync) ──────────────────────────
// Campaign sections that are DM-only. Player clients pull a redacted campaign
// (these keys are stripped server-side) and their pushes are merged so a player
// can never overwrite the DM's copy of these sections. Bundled reference data
// (bestiary, umbrarians, DSC classes, spells/equipment) ships inside the client
// bundle and is not campaign data — sync cannot withhold it; hiding those views
// is client-side. Mirror this list and these helpers if a Cloudflare worker
// backend is added, so both backends enforce the same policy.
const DM_ONLY_CAMPAIGN_FIELDS = ['villains', 'factions', 'forces', 'sessions', 'notes'];

function redactCampaignData(data) {
  if (!data || typeof data !== 'object') return data;
  const out = Object.assign({}, data);
  for (const f of DM_ONLY_CAMPAIGN_FIELDS) delete out[f];
  return out;
}

// A player's campaign push carries only player-visible sections (the DM-only
// ones were redacted when they pulled). Restore the DM-only sections from the
// stored DM-owned copy so a player push cannot erase DM data.
function mergePlayerCampaign(storedData, incomingData) {
  const out = Object.assign({}, incomingData || {});
  const src = storedData || {};
  for (const f of DM_ONLY_CAMPAIGN_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(src, f)) out[f] = src[f];
    else delete out[f];
  }
  return out;
}

function activePeers(room) {
  const cutoff = now() - PEER_TTL_MS;
  const out = {};
  for (const [id, p] of Object.entries(room.peers || {})) {
    if ((p.at || 0) > cutoff) out[id] = p;
  }
  room.peers = out;
  return out;
}

// ─── Dungeon Alchemist live sync (--watch) ───────────────────────────────────
// Watches a folder for map exports. On change: copy into data/files/,
// relay a da-map-update action so connected clients hot-swap the map.
// Dedupe is by content hash (persisted on the room), so restarting the
// server does not re-push unchanged files.
const watchTimers = new Map(); // source path → pending timer

function safeServeName(srcPath) {
  const base = path.basename(srcPath);
  const clean = base.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);
  return clean || 'map';
}

function processWatchFile(room, srcPath) {
  try {
    const st = fs.statSync(srcPath);
    if (!st.isFile() || st.size === 0 || st.size > MAX_WATCH_FILE) return;
    if (!WATCH_EXT.test(srcPath)) return;
    const buf = fs.readFileSync(srcPath);
    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
    const name = safeServeName(srcPath);
    if (room.watchFiles[name] === hash) return; // unchanged since last push
    fs.mkdirSync(FILES_DIR, { recursive: true });
    const tmp = path.join(FILES_DIR, name + '.tmp');
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, path.join(FILES_DIR, name));
    room.watchFiles[name] = hash;
    const kind = /\.(uvtt|dd2vtt|json)$/i.test(name) ? 'mapdata' : 'image';
    const msg = {
      type: 'da-map-update',
      file: name,
      source: path.basename(srcPath),
      hash,
      size: st.size,
      kind,
      updatedAt: now(),
    };
    room.actions.push({ ...msg, at: now(), via: 'sync', clientId: 'da-watch' });
    if (room.actions.length > ACTION_CAP) room.actions = room.actions.slice(-ACTION_CAP);
    persistRoom(room.room);
    console.log('  [da-watch] pushed ' + name + ' (' + kind + ', ' + Math.round(st.size / 1024) + ' KB)');
  } catch (e) {
    // File locked mid-write, vanished, or unreadable — skip this round;
    // the next filesystem event will retry.
    console.warn('  [da-watch] skipped ' + srcPath + ': ' + e.message);
  }
}

function scheduleWatch(room, srcPath) {
  const t = watchTimers.get(srcPath);
  if (t) clearTimeout(t);
  watchTimers.set(srcPath, setTimeout(() => {
    watchTimers.delete(srcPath);
    processWatchFile(room, srcPath);
  }, WATCH_DEBOUNCE_MS));
}

function walkWatchDir(room, dir, out) {
  let entries = null;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkWatchDir(room, full, out);
    else if (WATCH_EXT.test(ent.name)) out.push(full);
  }
  return out;
}

function startWatch(room) {
  if (!WATCH_DIR) return;
  const dir = path.resolve(WATCH_DIR);
  try {
    fs.mkdirSync(dir, { recursive: true }); // friendlier than bailing on a fresh folder
  } catch (e) {
    console.warn('  --watch directory not usable (' + dir + '): ' + e.message + ' — continuing without DA sync');
    return;
  }
  try {
    // Initial scan: push what is already there (hash dedupe skips repeats).
    const files = walkWatchDir(room, dir, []);
    for (const f of files) processWatchFile(room, f);
    if (files.length) console.log('  [da-watch] initial scan: ' + files.length + ' map file(s) in ' + dir);
    fs.watch(dir, { recursive: true }, (_evt, filename) => {
      if (!filename) return;
      const full = path.join(dir, filename);
      if (WATCH_EXT.test(full)) scheduleWatch(room, full);
    });
    console.log('  [da-watch] watching ' + dir + ' for .uvtt/.dd2vtt/.png/.jpg/.webp/.json');
  } catch (e) {
    console.warn('  --watch failed to start: ' + e.message);
  }
}

// ─── HTTP server ────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const p = u.pathname;
  const q = u.searchParams;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Key',
    });
    res.end();
    return;
  }

  // Health — no auth, used by the Sync panel status dot.
  if (p === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, { ok: true, contract: CONTRACT, serverTime: now(), rooms: [...rooms.keys()] });
    return;
  }

  // Map media served to clients (DA live sync). No auth by design: players'
  // <img>/fetch cannot send X-Sync-Key, and map images are not secret.
  // Names are basename-sanitised, so no path traversal is possible.
  if (p.startsWith('/files/') && req.method === 'GET') {
    const name = path.basename(p.slice('/files/'.length));
    if (!name || name === '.' || name === '..' || /[\\/:*?"<>|]/.test(name)) {
      sendJson(res, 404, { ok: false, error: 'bad file name' });
      return;
    }
    const file = path.join(FILES_DIR, name);
    let st = null;
    try { st = fs.statSync(file); } catch (e) {}
    if (!st || !st.isFile()) { sendJson(res, 404, { ok: false, error: 'no such file' }); return; }
    const mime = /\.(png)$/i.test(name) ? 'image/png'
      : /\.(jpe?g)$/i.test(name) ? 'image/jpeg'
      : /\.webp$/i.test(name) ? 'image/webp'
      : 'application/json';
    res.writeHead(200, {
      'Content-Type': mime + '; charset=utf-8',
      'Content-Length': st.size,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(file).pipe(res);
    return;
  }

  // All other endpoints need room + key.
  const roomCode = normRoom(q.get('room') || (req.bodyRoom || ''));
  const key = req.headers['x-sync-key'] || q.get('key');
  if (!roomCode) { sendJson(res, 400, { ok: false, error: 'missing room' }); return; }

  let room = rooms.get(roomCode);
  if (!room && p === '/api/session' && req.method === 'GET') {
    // First caller of a new room code sets its key (cooperative local server).
    room = loadRoom(roomCode);
    if (key && key !== room.key) room.key = key; // explicit key wins on create
    persistRoom(roomCode);
  }
  if (!room) { sendJson(res, 404, { ok: false, error: 'unknown room — ask the DM to start it' }); return; }
  if (!key || key !== room.key) { sendJson(res, 401, { ok: false, error: 'bad sync key' }); return; }

  const clientId = q.get('clientId') || '';

  if (p === '/api/session' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true, contract: CONTRACT, room: room.room, key: room.key,
      createdAt: room.createdAt, serverTime: now(), peers: activePeers(room),
    });
    return;
  }

  if (p === '/api/state' && req.method === 'GET') {
    const since = parseInt(q.get('since') || '0', 10) || 0;
    // Player clients pull a redacted campaign: DM-only sections are withheld.
    // Role is self-declared (query param, else the peer registry recorded at
    // ping) — correct for the app's player join links, not secrecy against a
    // hand-rolled client holding the shared sync key.
    const peerRole = String((room.peers[clientId] || {}).role || '');
    const asPlayer = q.get('role') === 'player' || q.get('as') === 'player' || peerRole === 'player';
    const campaigns = [], diceHistory = [];
    for (const [id, d] of Object.entries(room.docs.campaigns)) {
      if (!since || (d.updatedAt || 0) > since) {
        const data = asPlayer ? redactCampaignData(d.data) : d.data;
        campaigns.push({ id, updatedAt: d.updatedAt || 0, rev: d.rev || 1, data });
      }
    }
    for (const [id, d] of Object.entries(room.docs.diceHistory)) {
      if (!since || (d.updatedAt || 0) > since) diceHistory.push({ id, updatedAt: d.updatedAt || 0, rev: d.rev || 1, data: d.data });
    }
    const actions = room.actions.filter(a => !since || (a.at || 0) > since).slice(-ACTION_CAP);
    sendJson(res, 200, { ok: true, serverTime: now(), campaigns, diceHistory, actions, peers: activePeers(room) });
    persistRoom(roomCode); // peer pruning persists
    return;
  }

  if (p === '/api/push' && req.method === 'POST') {
    readBody(req, (body) => {
      if (!body || !Array.isArray(body.docs)) { sendJson(res, 400, { ok: false, error: 'bad body' }); return; }
      const pushClient = body.clientId || clientId;
      // A player's campaign push must not overwrite DM-only sections. Detect the
      // pusher's role (declared on the request, else the peer registry from ping)
      // and merge the DM fields back from the stored copy for player pushes.
      const pushRole = String(body.role || '') || String((room.peers[pushClient] || {}).role || '');
      const isPlayerPush = pushRole === 'player';
      const accepted = [], rejected = [];
      for (const doc of body.docs) {
        const coll = doc.collection === 'diceHistory' ? 'diceHistory' : 'campaigns';
        const id = String(doc.id || '').slice(0, 64);
        if (!id) { rejected.push(String(doc.collection || '?') + ':?'); continue; }
        const stored = room.docs[coll][id];
        const m = mergeDoc(stored, doc, pushClient);
        if (m.accept) {
          const data = (isPlayerPush && coll === 'campaigns')
            ? mergePlayerCampaign(stored && stored.data, doc.data)
            : doc.data;
          room.docs[coll][id] = { updatedAt: doc.updatedAt || now(), rev: m.rev, clientId: pushClient, data };
          accepted.push(coll + ':' + id);
        } else {
          rejected.push(coll + ':' + id);
        }
      }
      room.lastPushAt = now();
      persistRoom(roomCode);
      sendJson(res, 200, { ok: true, serverTime: now(), accepted, rejected });
    });
    return;
  }

  if (p === '/api/action' && req.method === 'POST') {
    readBody(req, (body) => {
      if (!body || !body.msg || typeof body.msg !== 'object') { sendJson(res, 400, { ok: false, error: 'bad body' }); return; }
      const msg = { ...body.msg, at: body.msg.at || now(), via: 'sync', clientId: body.clientId || clientId };
      room.actions.push(msg);
      if (room.actions.length > ACTION_CAP) room.actions = room.actions.slice(-ACTION_CAP);
      persistRoom(roomCode);
      sendJson(res, 200, { ok: true, at: msg.at });
    });
    return;
  }

  if (p === '/api/ping' && req.method === 'POST') {
    readBody(req, (body) => {
      const id = String((body && body.clientId) || clientId || 'anon').slice(0, 32);
      room.peers[id] = {
        name: String((body && body.name) || '').slice(0, 40),
        role: String((body && body.role) || '').slice(0, 12),
        at: now(),
      };
      sendJson(res, 200, { ok: true, serverTime: now(), peers: activePeers(room) });
    });
    return;
  }

  if (p === '/api/room' && req.method === 'DELETE') {
    room.docs = { campaigns: {}, diceHistory: {} };
    room.actions = [];
    room.peers = {};
    room.watchFiles = {};
    try { fs.rmSync(FILES_DIR, { recursive: true, force: true }); } catch (e) {}
    persistRoom(roomCode);
    sendJson(res, 200, { ok: true, serverTime: now() });
    return;
  }

  sendJson(res, 404, { ok: false, error: 'not found' });
});

// ─── Tunnel (optional public URL) ───────────────────────────────────────────
function startTunnel(port, room, key, onUrl) {
  let cp;
  try {
    cp = spawn('cloudflared', ['tunnel', '--url', 'http://127.0.0.1:' + port, '--no-autoupdate'], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    console.warn('cloudflared not found — install it from https://github.com/cloudflare/cloudflared/releases for internet players. Continuing LAN-only.');
    return null;
  }
  const re = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/g;
  let seen = false;
  const feed = (buf) => {
    const s = String(buf);
    const m = s.match(re);
    if (m && !seen) { seen = true; onUrl(m[0]); }
  };
  cp.stdout.on('data', feed);
  cp.stderr.on('data', feed);
  cp.on('exit', (code) => {
    console.warn('cloudflared exited (' + code + ') — server continues on ' + HOST + ':' + port);
  });
  return cp;
}

// ─── Boot ───────────────────────────────────────────────────────────────────
const room = loadRoom(ROOM_ARG || normRoom('DSC' + crypto.randomBytes(3).toString('hex').toUpperCase()));
persistRoom(room.room);

server.listen(PORT, HOST, () => {
  const localUrl = 'http://' + HOST + ':' + PORT;
  console.log('');
  console.log('  DSC Sync Server — contract v' + CONTRACT);
  console.log('  ─────────────────────────────────────────────');
  console.log('  Room   : ' + room.room);
  console.log('  Key    : ' + room.key);
  console.log('  Listen : ' + HOST + ':' + PORT + (LAN ? '  (LAN — players on your network can join)' : '  (this machine only)'));
  console.log('  Data   : ' + path.join(DATA_DIR, room.room + '.json'));
  console.log('  DA sync: ' + (WATCH_DIR ? path.resolve(WATCH_DIR) + '  (live map updates on)' : 'off (start with --watch <dir> to enable)'));
  console.log('');
  const playerLink = PAGES_URL + '?role=player&room=' + room.room + '&mapPopout=1' +
    '&syncUrl=' + encodeURIComponent(localUrl) + '&syncKey=' + encodeURIComponent(room.key);
  console.log('  Player link (share with players):');
  console.log('  ' + playerLink);
  console.log('');
  console.log('  Stop with Ctrl+C. Restarting reloads the room from disk.');
  console.log('');
  startWatch(room); // after the banner so its logs stay below

  if (TUNNEL) {
    startTunnel(PORT, room.room, room.key, (url) => {
      const publicLink = PAGES_URL + '?role=player&room=' + room.room + '&mapPopout=1' +
        '&syncUrl=' + encodeURIComponent(url) + '&syncKey=' + encodeURIComponent(room.key);
      console.log('  ── PUBLIC TUNNEL UP ─────────────────────────────────────');
      console.log('  Sync URL : ' + url);
      console.log('  Player link (works from anywhere):');
      console.log('  ' + publicLink);
      console.log('  ─────────────────────────────────────────────────────────');
    });
  }
});

process.on('SIGINT', () => { persistAllSync(); process.exit(0); });
process.on('SIGTERM', () => { persistAllSync(); process.exit(0); });