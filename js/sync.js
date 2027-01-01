/*
 * DSC Sync client — talks to either backend (server/sync-server.cjs locally,
 * worker/ on Cloudflare) over the same REST contract, v1.
 *
 * Responsibilities kept here: transport, polling, debounced pushes, LWW
 * stamp bookkeeping, peer/status reporting, offline fallback.
 * All app-internal mutations (campaign apply, dice merge, VTT action
 * dispatch) are delegated to handlers that js/app.js registers via
 * DSCSync.setHandlers() — this file never touches app state directly.
 *
 * Without a connection everything degrades silently: the existing
 * BroadcastChannel/localStorage sync in app.js keeps working unchanged.
 */
(function () {
  'use strict';

  const CFG_KEY = 'dsc_sync_cfg_v1';
  const STAMPS_KEY = 'dsc_sync_stamps_v1';
  const POLL_MS = 4000;
  const PUSH_DEBOUNCE_MS = 800;
  const FETCH_TIMEOUT_MS = 6000;
  const RECONNECT_BACKOFF_MS = 10000;

  const S = {
    cfg: null,            // { url, room, key }
    state: 'idle',        // idle | connecting | connected | error
    lastError: '',
    lastSyncAt: 0,        // server-clock high-water for /api/state?since=
    lastActionAt: 0,      // high-water for relayed VTT actions
    peers: [],
    pending: 0,
    handlers: null,
    stampTimer: null,
    queued: null,         // latest { campaigns, diceHistory } snapshot
    lastPushedJson: {},   // docKey → data JSON (skip unchanged re-pushes)
    lastAppliedJson: {},  // docKey → data JSON applied from server (skip echo pushes)
    stamps: {},           // docKey → updatedAt applied (persisted)
    statusCbs: [],
    pollTimer: null,
    failCount: 0,
    nextTryAt: 0,
  };

  // ─── Small utils ──────────────────────────────────────────────────────────
  function djb2(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  function docKey(coll, id) { return coll + ':' + id; }
  function clientId() {
    if (!window.__vttClientId) window.__vttClientId = 'c' + Math.random().toString(36).slice(2, 10);
    return window.__vttClientId;
  }
  function notifyStatus() {
    for (const cb of S.statusCbs) { try { cb(status()); } catch (e) {} }
  }
  function loadJson(key, dflt) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : dflt; } catch (e) { return dflt; }
  }
  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  async function api(path, opts) {
    const base = String((S.cfg && S.cfg.url) || '').replace(/\/+$/, '');
    if (!base) throw new Error('no sync server configured');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    const headers = Object.assign({ 'X-Sync-Key': (S.cfg && S.cfg.key) || '' }, (opts && opts.headers) || {});
    let res;
    try {
      res = await fetch(base + path, {
        method: (opts && opts.method) || 'GET',
        headers,
        body: opts && opts.body ? JSON.stringify(opts.body) : undefined,
        signal: ctrl.signal,
      });
    } finally { clearTimeout(t); }
    if (!res.ok) {
      let errBody = null;
      try { errBody = await res.json(); } catch (e) {}
      throw new Error((errBody && errBody.error) || ('HTTP ' + res.status));
    }
    return res.json();
  }

  // ─── Connection ───────────────────────────────────────────────────────────
  async function connect() {
    if (!S.cfg || !S.cfg.url || !S.cfg.room) { S.state = 'error'; S.lastError = 'missing url or room'; notifyStatus(); return false; }
    S.state = 'connecting'; S.lastError = ''; notifyStatus();
    try {
      const session = await api('/api/session?room=' + encodeURIComponent(S.cfg.room) + '&clientId=' + clientId());
      // First caller of a new room lets the server mint the key — adopt it
      // so later polls/pushes authenticate.
      if (!S.cfg.key && session.key) { S.cfg.key = session.key; saveJson(CFG_KEY, Object.assign({ autoConnect: true }, S.cfg)); }
      S.state = 'connected';
      S.failCount = 0;
      S.lastSyncAt = session.serverTime || Date.now();
      S.lastActionAt = session.serverTime || Date.now(); // don't replay stale actions
      S.peers = Object.values(session.peers || {}).map(p => ({ id: '', name: p.name || '', role: p.role || '' }));
      notifyStatus();
      startLoop();
      return true;
    } catch (e) {
      S.state = 'error';
      S.lastError = String(e.message || e);
      S.failCount++;
      S.nextTryAt = Date.now() + RECONNECT_BACKOFF_MS;
      notifyStatus();
      return false;
    }
  }

  function disconnect() {
    stopLoop();
    S.state = 'idle';
    S.lastError = '';
    S.peers = [];
    notifyStatus();
  }

  function startLoop() {
    if (S.pollTimer) return;
    S.pollTimer = setInterval(tick, POLL_MS);
  }
  function stopLoop() {
    if (S.pollTimer) { clearInterval(S.pollTimer); S.pollTimer = null; }
  }

  // Pull server state once and apply everything newer. Used by the poll
  // loop and by pullNow() — callers that need the freshest copy (e.g. the
  // player's "sync my character" flow) await pullNow() before comparing.
  //
  // Fetch with since=0 on purpose: the server filters campaign docs by
  // updatedAt, and connect() seeds the high-water at session time — so a
  // late joiner polling with since=<now> would never see documents the DM
  // pushed before it connected (the "join an in-progress session" case).
  // Staleness is deduplicated client-side instead: applyDoc() skips docs
  // whose stamp we already applied, and the action loop skips messages at
  // or below lastActionAt.
  async function pullNow() {
    if (S.state !== 'connected' || !S.cfg) return 0;
    try {
      const st = await api('/api/state?room=' + encodeURIComponent(S.cfg.room) +
        '&since=0&clientId=' + clientId() +
        '&role=' + encodeURIComponent(typeof window.DSCSyncRole === 'function' ? window.DSCSyncRole() : ''));
      if (st.serverTime) S.lastSyncAt = Math.max(S.lastSyncAt, st.serverTime);
      let applied = 0;
      for (const doc of st.campaigns || []) applied += applyDoc('campaigns', doc);
      for (const doc of st.diceHistory || []) applied += applyDoc('diceHistory', doc);
      for (const msg of st.actions || []) {
        if (!msg || !msg.at || msg.at <= S.lastActionAt) continue;
        if (msg.clientId && msg.clientId === clientId()) continue;
        dispatchAction(msg);
        S.lastActionAt = Math.max(S.lastActionAt, msg.at);
        applied++;
      }
      S.peers = Object.values(st.peers || {}).map(p => ({ id: '', name: p.name || '', role: p.role || '' }));
      if (applied > 0 && S.handlers && S.handlers.onApplied) { try { S.handlers.onApplied(); } catch (e) {} }
      notifyStatus();
      return applied;
    } catch (e) {
      S.state = 'error';
      S.lastError = String(e.message || e);
      S.failCount++;
      S.nextTryAt = Date.now() + RECONNECT_BACKOFF_MS;
      notifyStatus();
      return 0;
    }
  }

  async function tick() {
    if (S.state !== 'connected') {
      if (Date.now() < S.nextTryAt) return;
      await connect();
      return;
    }
    try {
      // Ping keeps the peer list fresh.
      await api('/api/ping?room=' + encodeURIComponent(S.cfg.room), {
        method: 'POST',
        body: { clientId: clientId(), name: '', role: typeof window.DSCSyncRole === 'function' ? window.DSCSyncRole() : '' },
      });
    } catch (e) { /* ping failure alone shouldn't drop us */ }
    await pullNow();
  }

  // ─── Apply (delegated to app handlers) ────────────────────────────────────
  function applyDoc(coll, doc) {
    const key = docKey(coll, doc.id);
    const known = S.stamps[key] || 0;
    const stamp = doc.updatedAt || 0;
    if (stamp && stamp <= known) return 0;
    if (!S.handlers || !S.handlers.applyCampaignDoc) return 0;
    const fn = coll === 'diceHistory' ? S.handlers.applyDiceDoc : S.handlers.applyCampaignDoc;
    if (typeof fn !== 'function') return 0;
    try {
      fn(doc);
      S.stamps[key] = stamp;
      S.lastAppliedJson[key] = JSON.stringify(doc.data || {});
      saveJson(STAMPS_KEY, S.stamps);
    } catch (e) {
      console.warn('sync apply failed', key, e);
      return 0;
    }
    return 1;
  }

  function dispatchAction(msg) {
    if (!S.handlers || typeof S.handlers.dispatchAction !== 'function') return;
    try { S.handlers.dispatchAction(msg); } catch (e) { console.warn('sync dispatch', e); }
  }

  // ─── Push (debounced, skip-unchanged) ─────────────────────────────────────
  function queueState(snapshot) {
    if (S.state !== 'connected' || !snapshot) return;
    S.queued = snapshot;
    if (S.stampTimer) return;
    S.stampTimer = setTimeout(() => { S.stampTimer = null; flushPush(); }, PUSH_DEBOUNCE_MS);
  }

  // Map image/video payloads stay local (IndexedDB, multi-MB); only the
  // lightweight map metadata crosses the wire.
  function stripMedia(c) {
    if (!c || !c.combatMap) return c;
    const m = Object.assign({}, c.combatMap);
    delete m.imageDataUrl;
    delete m.videoObjectUrl;
    return Object.assign({}, c, { combatMap: m });
  }

  function buildDocs() {
    const snap = S.queued;
    if (!snap) return [];
    const docs = [];
    const t = Date.now();
    for (const c of snap.campaigns || []) {
      if (!c || !c.id) continue;
      const stripped = stripMedia(c);
      const key = docKey('campaigns', String(c.id));
      const json = JSON.stringify(stripped);
      if (json === S.lastPushedJson[key] || json === S.lastAppliedJson[key]) continue;
      docs.push({ collection: 'campaigns', id: String(c.id), updatedAt: t, data: stripped });
    }
    for (const entry of snap.diceHistory || []) {
      const id = 'h' + djb2(JSON.stringify(entry));
      const key = docKey('diceHistory', id);
      const json = JSON.stringify(entry);
      if (json === S.lastPushedJson[key] || json === S.lastAppliedJson[key]) continue;
      docs.push({ collection: 'diceHistory', id, updatedAt: t, data: entry });
    }
    return docs;
  }

  async function flushPush() {
    const docs = buildDocs();
    S.queued = null;
    if (!docs.length) { notifyStatus(); return; }
    try {
      const res = await api('/api/push?room=' + encodeURIComponent(S.cfg.room), {
        method: 'POST',
        body: { clientId: clientId(), docs,
                role: typeof window.DSCSyncRole === 'function' ? window.DSCSyncRole() : '' },
      });
      if (res.serverTime) S.lastSyncAt = Math.max(S.lastSyncAt, res.serverTime);
      for (const ref of res.accepted || []) {
        const key = String(ref);
        const idx = key.indexOf(':');
        if (idx < 0) continue;
        const coll = key.slice(0, idx), id = key.slice(idx + 1);
        const dk = docKey(coll, id);
        // remember what the server now holds so we don't re-push it
        const d = docs.find(x => docKey(x.collection, String(x.id)) === dk);
        if (d) S.lastPushedJson[dk] = JSON.stringify(d.data);
        if (coll === 'campaigns') S.stamps[dk] = d ? d.updatedAt : Date.now();
      }
      saveJson(STAMPS_KEY, S.stamps);
      S.pending = Math.max(0, S.pending - (res.accepted || []).length);
      S.state = 'connected';
      S.failCount = 0;
      notifyStatus();
    } catch (e) {
      S.state = 'error';
      S.lastError = String(e.message || e);
      S.failCount++;
      S.nextTryAt = Date.now() + RECONNECT_BACKOFF_MS;
      S.pending += docs.length;
      notifyStatus();
    }
  }

  async function pushNow() {
    // Manual push: take a fresh snapshot from the app instead of waiting
    // for the next debounced queueState from save().
    if (S.handlers && typeof S.handlers.getSnapshot === 'function') {
      try { S.queued = S.handlers.getSnapshot(); } catch (e) {}
    }
    if (S.stampTimer) { clearTimeout(S.stampTimer); S.stampTimer = null; }
    await flushPush();
    return S.pending;
  }

  function relayAction(msg) {
    if (S.state !== 'connected' || !msg) return;
    api('/api/action?room=' + encodeURIComponent(S.cfg.room), {
      method: 'POST',
      body: { clientId: clientId(), msg },
    }).catch(() => {}); // fire-and-forget; same-browser path already ran
  }

  async function resetRoom() {
    await api('/api/room?room=' + encodeURIComponent(S.cfg.room), { method: 'DELETE' });
    S.stamps = {};
    S.lastPushedJson = {};
    S.lastAppliedJson = {};
    saveJson(STAMPS_KEY, S.stamps);
    notifyStatus();
  }

  // ─── Public API ───────────────────────────────────────────────────────────
  function status() {
    return {
      state: S.state,
      url: (S.cfg && S.cfg.url) || '',
      room: (S.cfg && S.cfg.room) || '',
      hasKey: !!(S.cfg && S.cfg.key),
      peers: S.peers.slice(0, 8),
      pending: S.pending,
      lastSyncAt: S.lastSyncAt,
      lastError: S.lastError,
      clientId: clientId(),
    };
  }

  function buildPlayerLink() {
    const base = location.origin + location.pathname;
    const u = new URL(base);
    u.searchParams.set('role', 'player');
    u.searchParams.set('mapPopout', '1');
    if (S.cfg && S.cfg.room) u.searchParams.set('room', S.cfg.room);
    if (S.cfg && S.cfg.url) u.searchParams.set('syncUrl', S.cfg.url);
    if (S.cfg && S.cfg.key) u.searchParams.set('syncKey', S.cfg.key);
    return u.toString();
  }

  function init() {
    // URL params win, then persisted config. Player join links carry
    // syncUrl/syncKey(/room); DM setups persist via the Sync panel.
    try {
      const q = new URLSearchParams(location.search);
      const urlParam = q.get('syncUrl');
      const keyParam = q.get('syncKey');
      const roomParam = q.get('room');
      const persisted = loadJson(CFG_KEY, null);
      const cfg = {
        url: urlParam || (persisted && persisted.url) || '',
        room: (roomParam || (persisted && persisted.room) || '').toUpperCase(),
        key: keyParam || (persisted && persisted.key) || '',
      };
      const changed = !persisted || persisted.url !== cfg.url || persisted.room !== cfg.room || persisted.key !== cfg.key;
      S.cfg = cfg.url && cfg.room ? cfg : null;
      if (S.cfg && changed) saveJson(CFG_KEY, S.cfg);
      S.stamps = loadJson(STAMPS_KEY, {});
      if (urlParam && keyParam && S.cfg) {
        // Fresh join link → connect automatically.
        connect();
      } else if (S.cfg && persisted && persisted.autoConnect !== false) {
        connect();
      }
    } catch (e) {
      console.warn('sync init', e);
    }
  }

  function setHandlers(h) {
    S.handlers = h || null;
  }

  function onStatusChange(cb) {
    if (typeof cb === 'function') S.statusCbs.push(cb);
  }

  function isActive() { return S.state === 'connected'; }

  function configure(url, room, key) {
    S.cfg = { url: String(url || '').trim().replace(/\/+$/, ''), room: String(room || '').toUpperCase().trim(), key: String(key || '').trim() };
    saveJson(CFG_KEY, Object.assign({ autoConnect: true }, S.cfg));
    return connect();
  }

  window.DSCSync = {
    init, setHandlers, connect, disconnect, configure,
    status, onStatusChange, isActive,
    queueState, pushNow, pullNow, relayAction, resetRoom, buildPlayerLink,
  };
})();