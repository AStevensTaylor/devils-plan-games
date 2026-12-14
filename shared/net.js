/*
 * net.js: LAN/online multiplayer for every game, browser-only.
 *
 * Transport: WebRTC data channels via PeerJS. The public PeerJS broker (0.peerjs.com) is used only to
 * swap the initial handshake for a 4-letter room code. Game traffic then flows device-to-device.
 * The PeerJS library is loaded on demand, so single-device play never touches the network.
 *
 * Model: HOST-AUTHORITATIVE. The host's browser runs the engine and bots exactly as in local play.
 * Remote humans replace bot seats. The host sends each client only what that seat may see.
 *
 *   const room = await DPNet.setup({ id: 's1-zoo', min: 2, max: 6 });
 *   if (!room)                      -> local play (unchanged single-device game)
 *   else if (room.role === 'host')  -> room.players = [{id, name, isHost}], fixed at start, host first
 *   else                            -> room.role === 'client'
 *
 * HOST API
 *   room.push(to, kind, data)               to: player id or '*' (all clients). Latest push per kind is replayed on reconnect.
 *   room.ask(to, kind, data, {fallback, graceMs}) -> Promise<answer>
 *       Asks a client to decide something. If the client is offline (or drops while thinking) for longer
 *       than graceMs (default 20000), resolves with await fallback() (e.g. the bot's move).
 *   room.cancelAsks(to?)                    cancels pending asks (client UI is told via 'cancel').
 *   room.on(kind, (fromId, data) => {})     messages a client sent with room.send (real-time input, chat…).
 *   room.onPeer(fn)                         fn({type: 'leave'|'rejoin', id, name}).
 *   room.isOnline(id), room.nameOf(id), room.close()
 *
 * CLIENT API
 *   room.me = {id, name}; room.hostName
 *   room.on(kind, (data) => {})             host pushes (buffered until a handler is registered).
 *   room.onAsk(kind, async (data, ask) => answer)   answer the host's ask (buffered until registered).
 *       ask.cancelled is set if the host withdrew it; room.on('cancel') also fires.
 *   room.send(kind, data)                   message to host.
 *   room.onClosed(fn)                       host left / connection lost for good (default: modal → game list).
 */
(function () {
  'use strict';
  const PEERJS_URL = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
  const PREFIX = 'plangames-v1-';
  const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const h = (...a) => DP.h(...a);

  const DPNet = {};
  let libPromise = null;
  function loadLib() {
    if (window.Peer) return Promise.resolve();
    if (!libPromise) libPromise = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = PEERJS_URL; s.onload = () => res(); s.onerror = () => { libPromise = null; rej(new Error('Could not load the networking library. Are you online?')); };
      document.head.appendChild(s);
    });
    return libPromise;
  }
  const rndCode = () => Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
  const rndId = () => Math.random().toString(36).slice(2, 10);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    sget(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } },
    sset(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };
  DPNet.getName = () => store.get('dp-name', '');
  DPNet.setName = (n) => store.set('dp-name', n);
  const gamePath = (id) => { const g = DP.findGame(id); return g ? g.path : null; };
  const rootPrefix = () => { const s = document.querySelector('script[src$="shared/dp.js"]'); return s ? s.getAttribute('src').replace(/shared\/dp\.js$/, '') : ''; };

  function newPeer(id) {
    return new Promise((res, rej) => {
      const p = id ? new window.Peer(id, { debug: 0 }) : new window.Peer({ debug: 0 });
      const fail = (e) => { p.off('open', ok); rej(e); };
      const ok = () => { p.off('error', fail); res(p); };
      p.once('open', ok); p.once('error', fail);
    });
  }

  // ---------------- modal helpers ----------------
  function sheet(title) {
    const body = h('div', { class: 'dp-stack' });
    const actions = h('div', { class: 'dp-modal-actions' });
    const dialog = h('div', { class: 'dp-modal dp-pop', role: 'dialog', 'aria-modal': 'true' }, h('h2', null, title), body, actions);
    const backdrop = h('div', { class: 'dp-modal-backdrop' }, dialog);
    document.body.appendChild(backdrop);
    return { body, actions, close: () => backdrop.remove(), setTitle: (t) => { dialog.querySelector('h2').textContent = t; } };
  }
  function nameInput() {
    const inp = h('input', { class: 'dp-input', maxlength: 20, placeholder: 'Your name', value: DPNet.getName(), autocomplete: 'nickname', style: { width: '100%' } });
    return inp;
  }
  const cleanName = (s) => (s || '').trim().slice(0, 20) || 'Player';

  // ---------------- setup entry ----------------
  DPNet.setup = async function setup(opts) {
    const min = opts.min || 2, max = opts.max || 2;
    const params = new URLSearchParams(location.search);
    const joinCode = (params.get('join') || '').toUpperCase();
    const saved = store.sget('dp-net:' + opts.id);
    if (joinCode) return joinFlow(opts, joinCode);
    if (saved && saved.code && saved.role === 'client') {
      const again = await DP.modal({ title: 'Rejoin game?', html: '<p>You were in LAN room <b>' + DP.esc(saved.code) + '</b>.</p>', buttons: [{ label: 'No', value: false }, { label: 'Rejoin', value: true, primary: true }] });
      if (again) return joinFlow(opts, saved.code);
      store.sset('dp-net:' + opts.id, null);
    }
    for (;;) {
      const choice = await DP.modal({
        title: 'How do you want to play?',
        html: '<p>Play here against bots, or play with friends on other phones or computers. Each person uses their own device. LAN play needs an internet connection to connect, then runs device to device.</p>',
        dismissable: false,
        buttons: [{ label: 'Join with code', value: 'join' }, { label: 'Host game (' + min + (max > min ? '–' + max : '') + ' players)', value: 'host' }, { label: 'Play on this device', value: 'local', primary: true }],
      });
      if (choice === 'local') return null;
      const room = choice === 'host' ? await hostFlow(opts, min, max) : await joinFlow(opts, null);
      if (room) return room;
    }
  };

  // ---------------- HOST ----------------
  async function hostFlow(opts, min, max) {
    const s = sheet('Host a game');
    const inp = nameInput();
    const status = h('p', { class: 'dp-muted dp-small' }, 'Connecting…');
    s.body.append(h('label', { class: 'dp-small dp-muted' }, 'Your name'), inp, status);
    let peer;
    try {
      await loadLib();
      for (let i = 0; i < 5 && !peer; i++) {
        const code = rndCode();
        try { peer = await newPeer(PREFIX + code); peer._code = code; } catch (e) { if (e.type !== 'unavailable-id') throw e; }
      }
      if (!peer) throw new Error('Could not reserve a room code.');
    } catch (e) {
      s.close(); await DP.alert('Could not host', '<p>' + DP.esc(e.message || e.type || 'Network error') + '</p>'); return null;
    }
    const code = peer._code;
    const host = { id: 'host', name: cleanName(inp.value) };
    const members = new Map(); // id -> {id, name, token, conn, online, lastSeen}
    let started = false;

    const link = location.origin + location.pathname + '?join=' + code;
    const rosterEl = h('div', { class: 'dp-stack' });
    const startBtn = h('button', { class: 'dp-btn primary' }, 'Start');
    const cancelBtn = h('button', { class: 'dp-btn' }, 'Cancel');
    DP.clear(s.body);
    s.setTitle('Room ' + code);
    s.body.append(
      h('div', { class: 'dp-center', style: { fontSize: '44px', fontWeight: 800, letterSpacing: '0.18em', fontFamily: 'var(--mono)' } }, code),
      h('p', { class: 'dp-small dp-muted' }, 'Friends open this site and tap "Join with code", or open this link:'),
      h('div', { class: 'dp-row' }, h('input', { class: 'dp-input dp-grow dp-small', readonly: true, value: link, onclick: (e) => e.target.select() }),
        navigator.share ? h('button', { class: 'dp-btn small', onclick: () => navigator.share({ title: 'Join my game', url: link }).catch(() => {}) }, 'Share') :
          h('button', { class: 'dp-btn small', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(link); DP.toast('Link copied'); } }, 'Copy')),
      h('label', { class: 'dp-small dp-muted' }, 'Your name'), inp,
      h('div', { class: 'dp-small dp-muted' }, 'Players (' + min + '–' + max + '). Empty seats are filled by bots where the game allows.'),
      rosterEl);
    s.actions.append(cancelBtn, startBtn);

    const renderRoster = () => {
      DP.clear(rosterEl);
      rosterEl.append(h('div', { class: 'dp-pill accent' }, '★ ' + cleanName(inp.value) + ' (you, host)'));
      for (const m of members.values()) rosterEl.append(h('div', { class: 'dp-row' },
        h('span', { class: 'dp-pill' + (m.online ? '' : ' bad') }, (m.online ? '● ' : '○ ') + m.name),
        h('button', { class: 'dp-btn small ghost', onclick: () => { send(m, { t: 'closed', reason: 'Removed by host.' }); members.delete(m.id); try { m.conn.close(); } catch (e) {} renderRoster(); } }, 'Remove')));
      const n = 1 + members.size;
      startBtn.disabled = n < min;
      startBtn.textContent = n < min ? 'Waiting for players…' : 'Start with ' + n + ' player' + (n > 1 ? 's' : '');
    };
    inp.addEventListener('input', renderRoster);

    function send(m, msg) { if (m && m.conn && m.conn.open) { try { m.conn.send(msg); } catch (e) {} } }

    // ---- room object (filled after start) ----
    const listeners = {}; const peerFns = []; const pending = new Map(); const lastPush = new Map();
    const room = {
      role: 'host', code, me: host, players: [],
      isOnline: (id) => id === 'host' || !!(members.get(id) && members.get(id).online),
      nameOf: (id) => id === 'host' ? host.name : (members.get(id) || {}).name,
      on(kind, fn) { listeners[kind] = fn; return room; },
      onPeer(fn) { peerFns.push(fn); return room; },
      push(to, kind, data) {
        const targets = to === '*' ? [...members.values()] : [members.get(to)].filter(Boolean);
        for (const m of targets) {
          if (!lastPush.has(m.id)) lastPush.set(m.id, new Map());
          lastPush.get(m.id).set(kind, data);
          send(m, { t: 'push', kind, data });
        }
      },
      ask(to, kind, data, o) {
        o = o || {};
        const m = members.get(to);
        const fallback = o.fallback || (() => null);
        if (!m) return Promise.resolve(fallback());
        const rid = rndId();
        return new Promise((resolve) => {
          const p = { rid, to, kind, data, resolve, timer: null, graceMs: o.graceMs == null ? 20000 : o.graceMs, fallback };
          pending.set(rid, p);
          const arm = () => { clearTimeout(p.timer); p.timer = setTimeout(async () => { if (!pending.has(rid)) return; pending.delete(rid); send(m, { t: 'cancel', rid }); resolve(await fallback()); }, p.graceMs); };
          p.arm = arm;
          if (!m.online) arm();
          send(m, { t: 'ask', rid, kind, data });
        });
      },
      cancelAsks(to) {
        for (const p of [...pending.values()]) if (!to || p.to === to) { clearTimeout(p.timer); pending.delete(p.rid); send(members.get(p.to), { t: 'cancel', rid: p.rid }); }
      },
      close() { started = false; for (const m of members.values()) send(m, { t: 'closed', reason: 'The host ended the game.' }); setTimeout(() => peer.destroy(), 300); },
    };

    const setOnline = (m, online) => {
      if (m.online === online) return; m.online = online;
      if (!started) { renderRoster(); return; }
      for (const p of pending.values()) if (p.to === m.id) { if (online) { clearTimeout(p.timer); send(m, { t: 'ask', rid: p.rid, kind: p.kind, data: p.data }); } else p.arm(); }
      if (online) { const lp = lastPush.get(m.id); if (lp) for (const [kind, data] of lp) send(m, { t: 'push', kind, data }); }
      DP.toast(m.name + (online ? ' reconnected' : ' disconnected'));
      peerFns.forEach((f) => f({ type: online ? 'rejoin' : 'leave', id: m.id, name: m.name }));
    };

    peer.on('connection', (conn) => {
      conn.on('open', () => {
        const meta = conn.metadata || {};
        if (meta.game !== opts.id) { conn.send({ t: 'redirect', game: opts.id }); setTimeout(() => conn.close(), 500); return; }
        let m = meta.token && [...members.values()].find((x) => x.token === meta.token);
        if (!m) {
          if (started) { conn.send({ t: 'closed', reason: 'That game has already started.' }); setTimeout(() => conn.close(), 500); return; }
          if (1 + members.size >= max) { conn.send({ t: 'closed', reason: 'That room is full.' }); setTimeout(() => conn.close(), 500); return; }
          m = { id: rndId(), name: cleanName(meta.name), token: rndId() + rndId(), conn: null, online: false };
          members.set(m.id, m);
        } else if (m.conn && m.conn !== conn) { try { m.conn.close(); } catch (e) {} }
        m.conn = conn; m.lastSeen = Date.now();
        conn.send({ t: 'welcome', id: m.id, name: m.name, token: m.token, host: host.name, started, players: started ? room.players : null });
        setOnline(m, true);
        conn.on('data', (msg) => {
          m.lastSeen = Date.now();
          if (!msg || typeof msg !== 'object') return;
          if (msg.t === 'answer') { const p = pending.get(msg.rid); if (p) { clearTimeout(p.timer); pending.delete(msg.rid); p.resolve(msg.value); } }
          else if (msg.t === 'msg') { const f = listeners[msg.kind]; if (f) f(m.id, msg.data); }
        });
        conn.on('close', () => { if (m.conn === conn) setOnline(m, false); });
        conn.on('error', () => { if (m.conn === conn) setOnline(m, false); });
      });
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} }); // broker lost; data channels survive
    // Heartbeat: phones that sleep stop answering.
    const hb = setInterval(() => {
      if (peer.destroyed) { clearInterval(hb); return; }
      for (const m of members.values()) { send(m, { t: 'ping' }); if (m.online && Date.now() - m.lastSeen > 15000) setOnline(m, false); }
    }, 4000);
    window.addEventListener('beforeunload', () => room.close());

    renderRoster();
    const ok = await new Promise((res) => { startBtn.onclick = () => res(true); cancelBtn.onclick = () => res(false); });
    if (!ok) { room.close(); s.close(); return null; }
    host.name = cleanName(inp.value); DPNet.setName(host.name);
    started = true;
    room.players = [{ id: 'host', name: host.name, isHost: true }, ...[...members.values()].map((m) => ({ id: m.id, name: m.name, isHost: false }))];
    for (const m of members.values()) send(m, { t: 'start', players: room.players });
    s.close();
    return room;
  }

  // ---------------- CLIENT ----------------
  async function joinFlow(opts, code) {
    const saved = store.sget('dp-net:' + opts.id);
    const s = sheet('Join a game');
    const inp = nameInput();
    const codeInp = h('input', { class: 'dp-input', maxlength: 4, placeholder: 'ABCD', value: code || '', autocapitalize: 'characters', style: { width: '100%', fontFamily: 'var(--mono)', fontSize: '24px', letterSpacing: '.2em', textTransform: 'uppercase' } });
    const status = h('p', { class: 'dp-small dp-muted' });
    s.body.append(h('label', { class: 'dp-small dp-muted' }, 'Room code'), codeInp, h('label', { class: 'dp-small dp-muted' }, 'Your name'), inp, status);
    const go = h('button', { class: 'dp-btn primary' }, 'Join');
    const cancel = h('button', { class: 'dp-btn' }, 'Back');
    s.actions.append(cancel, go);

    for (;;) {
      const act = await new Promise((res) => { go.onclick = () => res('go'); cancel.onclick = () => res('back'); codeInp.onkeydown = inp.onkeydown = (e) => { if (e.key === 'Enter') res('go'); }; });
      if (act === 'back') { s.close(); if (code) history.replaceState(null, '', location.pathname); return null; }
      const c = codeInp.value.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(c)) { status.textContent = 'Enter the 4-letter code shown on the host’s screen.'; continue; }
      const name = cleanName(inp.value); DPNet.setName(name);
      go.disabled = true; status.textContent = 'Connecting…';
      try {
        const room = await connectClient(opts, c, name, saved && saved.code === c ? saved.token : null, (t) => { status.textContent = t; });
        s.close();
        return room;
      } catch (e) {
        go.disabled = false;
        if (e.redirect) { const p = gamePath(e.redirect); if (p) { status.textContent = 'Opening the right game…'; location.href = rootPrefix() + p + '?join=' + c; return new Promise(() => {}); } }
        status.textContent = e.message || 'Could not connect.';
      }
    }
  }
  DPNet.joinFromHome = async function () { return joinFlow({ id: '' }, null); };

  async function connectClient(opts, code, name, token, onStatus) {
    await loadLib();
    const peer = await newPeer(null).catch((e) => { throw new Error('Could not reach the matchmaking service (' + (e.type || e.message) + ').'); });
    const handlers = {}, askHandlers = {}, buffered = [], closedFns = [];
    let me = null, hostName = '', closed = false, conn = null, startedPlayers = null, startWaiters = [];
    const asks = new Map();

    const room = {
      role: 'client', code, get me() { return me; }, get hostName() { return hostName; }, get players() { return startedPlayers; },
      on(kind, fn) { handlers[kind] = fn; flush(); return room; },
      onAsk(kind, fn) { askHandlers[kind] = fn; flush(); return room; },
      send(kind, data) { if (conn && conn.open) conn.send({ t: 'msg', kind, data }); },
      onClosed(fn) { closedFns.push(fn); return room; },
      leave() { closed = true; store.sset('dp-net:' + opts.id, null); try { peer.destroy(); } catch (e) {} },
    };
    function flush() {
      for (let i = 0; i < buffered.length; i++) {
        const msg = buffered[i];
        if (msg.t === 'push' && handlers[msg.kind]) { buffered.splice(i--, 1); handlers[msg.kind](msg.data); }
        else if (msg.t === 'ask' && askHandlers[msg.kind]) { buffered.splice(i--, 1); runAsk(msg); }
      }
    }
    async function runAsk(msg) {
      if (asks.has(msg.rid)) return; // re-sent after reconnect while already answering
      const ask = { rid: msg.rid, cancelled: false };
      asks.set(msg.rid, ask);
      let value;
      try { value = await askHandlers[msg.kind](msg.data, ask); } catch (e) { console.error(e); value = null; }
      asks.delete(msg.rid);
      if (!ask.cancelled && conn && conn.open) conn.send({ t: 'answer', rid: msg.rid, value });
    }
    function handle(msg) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'push' || msg.t === 'ask') { buffered.push(msg); flush(); }
      else if (msg.t === 'cancel') { const a = asks.get(msg.rid); if (a) a.cancelled = true; const i = buffered.findIndex((b) => b.rid === msg.rid); if (i >= 0) buffered.splice(i, 1); if (handlers.cancel) handlers.cancel({ rid: msg.rid }); }
      else if (msg.t === 'start') { startedPlayers = msg.players; startWaiters.forEach((f) => f()); }
      else if (msg.t === 'closed') { end(msg.reason); }
    }
    function end(reason) {
      if (closed) return; closed = true;
      store.sset('dp-net:' + opts.id, null);
      try { peer.destroy(); } catch (e) {}
      if (closedFns.length) closedFns.forEach((f) => f(reason));
      else DP.modal({ title: 'Game over', html: '<p>' + DP.esc(reason || 'Disconnected from the host.') + '</p>', dismissable: false, buttons: [{ label: 'Game list', value: 1, primary: true }] }).then(() => { location.href = rootPrefix() + 'index.html'; });
    }

    function open(first) {
      return new Promise((resolve, reject) => {
        const c = peer.connect(PREFIX + code, { reliable: true, metadata: { game: opts.id, name, token } });
        let settled = false;
        const timer = setTimeout(() => { if (!settled) { settled = true; try { c.close(); } catch (e) {} reject(new Error(first ? 'No game found with that code.' : 'Reconnect timed out.')); } }, 10000);
        const onPeerErr = (e) => { if (!settled && e.type === 'peer-unavailable') { settled = true; clearTimeout(timer); reject(new Error('No game found with that code.')); } };
        peer.on('error', onPeerErr);
        c.on('data', (msg) => {
          lastHost = Date.now();
          if (msg && msg.t === 'ping') { c.send({ t: 'pong' }); return; }
          if (!settled) {
            if (msg.t === 'redirect') { settled = true; clearTimeout(timer); const e = new Error('Different game'); e.redirect = msg.game; reject(e); return; }
            if (msg.t === 'closed') { settled = true; clearTimeout(timer); reject(new Error(msg.reason)); return; }
            if (msg.t === 'welcome') {
              settled = true; clearTimeout(timer); peer.off('error', onPeerErr);
              conn = c; me = { id: msg.id, name: msg.name }; hostName = msg.host; token = msg.token;
              if (msg.started && msg.players) startedPlayers = msg.players;
              store.sset('dp-net:' + opts.id, { code, token, role: 'client' });
              resolve(); return;
            }
          }
          handle(msg);
        });
        c.on('close', () => { if (conn === c && !closed) reconnect(); });
        c.on('error', () => {});
      });
    }
    let reconnecting = false;
    async function reconnect() {
      if (reconnecting || closed) return; reconnecting = true; conn = null;
      DP.toast('Connection lost. Reconnecting…');
      for (let i = 0; i < 30 && !closed; i++) {
        try { if (peer.disconnected) peer.reconnect(); await open(false); reconnecting = false; DP.toast('Reconnected'); return; } catch (e) { await DP.sleep(2000); }
      }
      reconnecting = false; end('Lost connection to the host.');
    }
    let lastHost = Date.now();
    setInterval(() => { if (conn && !closed && Date.now() - lastHost > 15000) { lastHost = Date.now(); try { conn.close(); } catch (e) {} reconnect(); } }, 4000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !conn && !closed) reconnect(); });

    await open(true);
    if (!startedPlayers) {
      onStatus('Connected to ' + hostName + '. Waiting for the host to start…');
      await new Promise((res) => startWaiters.push(res));
    }
    return room;
  }

  // ---------------- client UI helper ----------------
  /** Shows a "waiting for others" line inside el. Games may use this while no ask is pending. */
  DPNet.waiting = (el, text) => { DP.clear(el); el.append(h('p', { class: 'dp-muted' }, text || 'Waiting for other players…')); };

  window.DPNet = DPNet;
})();
