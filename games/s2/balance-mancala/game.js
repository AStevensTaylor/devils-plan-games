(function () {
  'use strict';
  const { h } = DP;
  const E = window.BalanceMancalaEngine;

  const CNAME = ['Red', 'Blue', 'Gold'];
  const CSYM = ['●', '▲', '★'];
  const QUOTA = 8;
  const START_PIECES = 10;

  const RULES = `
<p><strong>Goal:</strong> finish with the highest <em>Balance score</em>. You earn points in three colours
(<span style="color:var(--p1)">● Red</span>, <span style="color:var(--p2)">▲ Blue</span>, <span style="color:var(--gold)">★ Gold</span>),
and your Balance score is your <strong>lowest</strong> of the three. Piling up one colour is worthless; you have to keep all three growing.</p>

<h3>Setup</h3>
<ul>
  <li>4 players: you and 3 bots. In LAN play, friends take over bot seats (2 to 4 people).</li>
  <li>A ring of 12 pits. Each pit has a fixed colour (4 Red, 4 Blue, 4 Gold, shuffled each game) and starts with 4 stones (48 stones in total).</li>
  <li>A random player goes first. Turn order then runs around the table.</li>
</ul>

<h3>Your turn</h3>
<ol>
  <li>Choose any pit that has stones in it. The pits are shared, so there are no "your side" pits.</li>
  <li>Scoop up all its stones and sow them <strong>clockwise</strong>, one stone into each following pit. If you hold 12 or more stones, skip the pit you started from.</li>
  <li><strong>The pit where your last stone lands is the one you score.</strong> Take every stone in it, including the one you just dropped. You score 1 point per stone in that pit's colour.</li>
</ol>
<p>Tap a pit to preview it: the path is highlighted, the landing pit is ringed, and the centre shows what you would score. Tap it again, or press <em>Sow</em>, to confirm.
On a keyboard, use ← / → to choose a pit and Enter to sow.</p>

<h3>Rounds and end</h3>
<ul>
  <li>A round is one turn for each player. The game lasts <strong>6 rounds</strong> (24 turns).</li>
  <li>House rule: at the end of each round (except the last), the bank drops <strong>1 new stone into every pit</strong>, so the board doesn't run dry.</li>
  <li>The game also ends if the board is ever completely empty.</li>
</ul>

<h3>Scoring and result</h3>
<ul>
  <li>Highest Balance score (your lowest colour) wins. Ties are broken by total points. If players are still tied, they share the place.</li>
  <li>You <strong>win</strong> if you finish in 1st place, including a shared 1st.</li>
  <li>Pieces (from the show, flavour only): everyone starts with ${START_PIECES} Pieces. House rule: the show had a points threshold, and here the quota is a <strong>Balance score of ${QUOTA}</strong>. If nobody reaches it, every player loses half their Pieces (rounded down). Then the last-place player gives 4 Pieces (or as many as they have left) to the 1st-place player.</li>
</ul>

<h3>House rules (gaps filled for this version)</h3>
<ul>
  <li>The ring size, colour layout, starting stones, the 6-round length, the end-of-round refill, and the ${QUOTA}-point quota were all chosen for this adaptation.</li>
  <li>Sowing skips the origin pit, and the landing pit is always collected, even if it was empty before your last stone (you score 1).</li>
</ul>`;

  const app = DP.mount({ id: 's2-balance-mancala', rules: RULES });

  let gameToken = 0;
  let level = 1;
  let state, names, log, refs, sel = -1, humanResolve = null, busy = false;

  // ---------- network play (host-authoritative; see docs/ARCHITECTURE.md) ----------
  let mode = 'local';   // 'local' | 'net'
  let room = null;      // DPNet room when mode === 'net'
  let seatIds = [];     // net host: DPNet player id per seat, null = bot
  let me = 0;           // seat shown on this screen (local game: seat 0 is "You")
  let gid = 0;          // net: game number, so clients rebuild the board for a new game
  let seq = 0;          // net host: ordering counter for views / animations
  const isNet = () => mode === 'net';
  const isClient = () => isNet() && room.role === 'client';
  const isHost = () => isNet() && room.role === 'host';
  const remote = (p) => isHost() && !!seatIds[p] && seatIds[p] !== 'host';
  const isLocalHuman = (p) => (isNet() ? isHost() && seatIds[p] === 'host' : p === 0);
  const label = (p) => names[p] + (isNet() && p === me ? ' (you)' : '');
  const botCount = () => (isNet() ? Math.max(0, 4 - room.players.length) : 3);
  const botFallback = () => E.botMove(state, { level });

  /** What seat p may see. Balance Mancala is perfect information: the board and all scores are public.
   *  The engine state holds no RNG or hidden draws (the colour layout is already public), so a plain clone is safe. */
  function viewFor(p) {
    return { s: E.clone(state), names: names.slice(), me: p, gid, seq, level, bots: botCount() };
  }
  function pushViews() {
    if (!isHost() || !state) return;
    seq++;
    seatIds.forEach((id, p) => { if (remote(p)) room.push(id, 'view', viewFor(p)); });
  }

  function setup() {
    gameToken++;
    if (isHost()) room.cancelAsks();
    DP.clear(app.main);
    if (isNet() && botCount() === 0) { start(); return; }
    const pick = (lv) => { level = lv; start(); };
    app.main.appendChild(h('div', { class: 'dp-stack bm' },
      h('div', { class: 'dp-card dp-stack' },
        h('h2', { style: { margin: 0 } }, 'Balance Mancala'),
        h('p', { class: 'dp-muted', style: { margin: 0 } },
          'Sow stones around a shared ring. The pit your last stone lands in is yours to collect. Your score is your weakest colour, so keep Red, Blue and Gold balanced.'),
        isNet() ? h('p', { class: 'dp-small', style: { margin: 0 } },
          room.players.length + ' players in the room. ' + botCount() + (botCount() === 1 ? ' bot fills' : ' bots fill') + ' the empty seat' + (botCount() === 1 ? '.' : 's.')) : null,
        h('div', { class: 'dp-small dp-muted' }, 'Bot strength:'),
        h('div', { class: 'bm-diff' },
          h('button', { class: 'dp-btn', onclick: () => pick(0) }, 'Easy'),
          h('button', { class: 'dp-btn primary', onclick: () => pick(1) }, 'Normal'),
          h('button', { class: 'dp-btn', onclick: () => pick(2) }, 'Hard')),
        h('button', { class: 'dp-btn ghost', onclick: () => app.showRules() }, 'Read the rules'))));
  }

  function start() {
    const token = ++gameToken;
    sel = -1; humanResolve = null; busy = false;
    if (isNet()) {
      seatIds = room.players.map((p) => p.id);
      names = room.players.map((p) => p.name).concat(DP.botNames(botCount()));
      while (seatIds.length < 4) seatIds.push(null);
      me = 0; gid++;
    } else {
      names = ['You'].concat(DP.botNames(3));
    }
    state = E.newGame({ players: 4 });
    buildBoard();
    if (isHost()) { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
    renderAll();
    log.add('Game start. ' + names[state.first] + ' goes first.' + (botCount() ? ' Bots: ' + ['Easy', 'Normal', 'Hard'][level] + '.' : ''));
    loop(token);
  }

  /** Builds the board DOM for the current state (pit colours) and resets the log. */
  function buildBoard() {
    DP.clear(app.main);
    const status = h('div', { class: 'dp-status' });
    const scoreTable = h('table', { class: 'bm-scores' });
    const ring = h('div', { class: 'bm-ring', role: 'group', 'aria-label': 'Mancala ring, sown clockwise' });
    const center = h('div', { class: 'bm-center', 'aria-live': 'polite' });
    ring.appendChild(center);
    const pits = state.pits.map((p, i) => {
      // pit 0 at top, going clockwise
      const ang = (i / E.PITS) * 2 * Math.PI - Math.PI / 2;
      const r = 40;
      const b = h('button', {
        class: 'bm-pit bm-c' + p.color,
        style: { left: (50 + r * Math.cos(ang)) + '%', top: (50 + r * Math.sin(ang)) + '%' },
        onclick: () => onPit(i),
      }, h('span', { class: 'n' }, '0'), h('span', { class: 's' }, CSYM[p.color]));
      ring.appendChild(b);
      return b;
    });
    const sowBtn = h('button', { class: 'dp-btn primary', disabled: true, onclick: () => confirmSel() }, 'Sow');
    const actions = h('div', { class: 'bm-actions' }, sowBtn,
      isClient() ? null : h('button', { class: 'dp-btn ghost', onclick: () => restartAsk() }, 'New game'));
    const wrap = h('div', { class: 'dp-stack bm' }, status, h('div', { class: 'dp-card', style: { padding: '8px' } }, scoreTable), ring, actions);
    app.main.appendChild(wrap);
    log = DP.log(wrap);
    refs = { status, scoreTable, ring, center, pits, sowBtn };
  }

  async function restartAsk() {
    const ok = await DP.confirm('New game?', '<p>Abandon this game and go back to the start screen?</p>');
    if (ok) setup();
  }

  // ---------- rendering ----------
  function renderStatus() {
    const s = state;
    const cur = E.current(s);
    DP.clear(refs.status).append(
      h('span', { class: 'dp-pill' }, 'Round ' + Math.min(E.round(s), s.rounds) + '/' + s.rounds),
      h('span', { class: 'dp-pill' + (cur === me && !s.over ? ' accent' : '') }, s.over ? 'Game over' : (cur === me ? 'Your turn' : names[cur] + '’s turn')),
      h('span', { class: 'dp-pill' }, 'Stones ' + E.boardStones(s)),
      h('span', { class: 'dp-pill' }, 'Quota ' + QUOTA));
  }

  function renderScores() {
    const s = state;
    const cur = E.current(s);
    const head = h('tr', null, h('th', null, 'Player'),
      CSYM.map((sym, c) => h('th', { class: 'bm-c' + c }, h('span', { class: 'bm-sym', 'aria-label': CNAME[c], title: CNAME[c] }, sym))),
      h('th', null, 'Bal'));
    const rows = s.scores.map((sc, p) => {
      const bal = E.balance(sc);
      return h('tr', { class: p === cur && !s.over ? 'cur' : '' },
        h('td', null, label(p)),
        sc.map((v, c) => h('td', { class: 'bm-c' + c + (v === bal ? ' low' : '') }, String(v))),
        h('td', { class: 'bal' }, String(bal)));
    });
    DP.clear(refs.scoreTable).append(h('thead', null, head), h('tbody', null, rows));
  }

  /** May this screen pick a pit right now? (Client: only while the host is asking us.) */
  function canAct() {
    return !state.over && E.current(state) === me && !busy && (!isClient() || !!humanResolve);
  }

  function renderPits(counts) {
    const s = state;
    const humanTurn = canAct();
    refs.pits.forEach((b, i) => {
      const n = counts ? counts[i] : s.pits[i].n;
      b.querySelector('.n').textContent = String(n);
      b.classList.toggle('empty', n === 0);
      b.classList.toggle('can', humanTurn && n > 0);
      b.disabled = !(humanTurn && n > 0);
      b.setAttribute('aria-label', CNAME[s.pits[i].color] + ' pit, ' + n + ' stone' + (n === 1 ? '' : 's'));
    });
  }

  function clearMarks() {
    refs.pits.forEach((b) => b.classList.remove('sel', 'path', 'land', 'drop'));
  }

  function setCenter(title, body, big) {
    DP.clear(refs.center).append(h('strong', null, title), big ? h('div', { class: 'big' }, big) : '', body ? h('div', null, body) : '');
  }

  function renderAll() {
    renderStatus();
    renderScores();
    renderPits();
    refs.sowBtn.disabled = !(sel >= 0 && !busy);
    if (sel < 0 && !busy) {
      if (!state.over && E.current(state) === me) {
        if (!isClient() || humanResolve) setCenter('Your turn', 'Tap a pit to preview the sow. ↻ clockwise');
        else setCenter('Your turn', 'Get ready…');
      } else if (!state.over) setCenter(names[E.current(state)] + ' is thinking…', '↻ clockwise');
    }
    pushViews();
  }

  // ---------- human input ----------
  function onPit(i) {
    if (!canAct() || state.pits[i].n === 0) return;
    if (sel === i) { confirmSel(); return; }
    select(i);
  }

  function select(i) {
    sel = i;
    clearMarks();
    const pv = E.preview(state, i);
    pv.path.forEach((j) => refs.pits[j].classList.add('path'));
    refs.pits[i].classList.add('sel');
    refs.pits[pv.land].classList.add('land');
    const after = state.scores[me].slice(); after[pv.color] += pv.gain;
    const balBefore = E.balance(state.scores[me]), balAfter = E.balance(after);
    setCenter('Sow ' + state.pits[i].n + ' stone' + (state.pits[i].n === 1 ? '' : 's'),
      'Your balance ' + balBefore + ' → ' + balAfter,
      '+' + pv.gain + ' ' + CSYM[pv.color] + ' ' + CNAME[pv.color]);
    refs.sowBtn.disabled = false;
    refs.sowBtn.textContent = 'Sow (+' + pv.gain + ' ' + CNAME[pv.color] + ')';
  }

  function confirmSel() {
    if (sel < 0 || busy || !humanResolve) return;
    const m = sel;
    const r = humanResolve; humanResolve = null;
    r(m);
  }

  document.addEventListener('keydown', (e) => {
    if (!state || !refs || !canAct() || !humanResolve) return;
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (e.target && e.target.tagName === 'BUTTON' && !e.target.classList.contains('bm-pit')) return;
    const legal = E.legalMoves(state);
    if (!legal.length) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      let i = sel < 0 ? (dir > 0 ? -1 : E.PITS) : sel;
      for (let k = 0; k < E.PITS; k++) {
        i = (i + dir + E.PITS) % E.PITS;
        if (state.pits[i].n > 0) { select(i); refs.pits[i].focus(); break; }
      }
    } else if ((e.key === 'Enter' || e.key === ' ') && sel >= 0) {
      e.preventDefault();
      confirmSel();
    }
  });

  // ---------- turn loop ----------
  async function animate(res, token) {
    const before = state.pits.map((p) => p.n);
    const counts = before.slice();
    clearMarks();
    refs.pits[res.from].classList.add('sel');
    counts[res.from] = 0;
    renderPits(counts);
    const step = res.path.length > 10 ? 70 : 140;
    for (const j of res.path) {
      await DP.sleep(step);
      if (token !== gameToken) return false;
      counts[j]++;
      refs.pits[j].classList.add('path', 'drop');
      renderPits(counts);
      setTimeout(() => refs.pits[j] && refs.pits[j].classList.remove('drop'), step);
    }
    refs.pits[res.land].classList.add('land');
    setCenter(res.player === me ? 'You collect' : names[res.player] + ' collects', CNAME[res.color] + ' pit', '+' + res.gain + ' ' + CSYM[res.color]);
    await DP.sleep(650);
    return token === gameToken;
  }

  async function loop(token) {
    while (token === gameToken && !state.over) {
      const p = E.current(state);
      let m;
      if (isLocalHuman(p)) {
        sel = -1; busy = false;
        refs.sowBtn.textContent = 'Sow';
        clearMarks();
        renderAll();
        m = await new Promise((res) => { humanResolve = res; });
        if (token !== gameToken) return;
      } else if (remote(p)) {
        busy = true; sel = -1;
        clearMarks();
        renderAll();
        setCenter(names[p] + ' is thinking…', '↻ clockwise');
        m = await room.ask(seatIds[p], 'move', viewFor(p), { fallback: botFallback });
        if (token !== gameToken) return;
        m = Number(m);
        if (!(m >= 0 && m < E.PITS) || state.pits[m].n <= 0) m = botFallback(); // never trust a client's answer
      } else {
        busy = true; sel = -1;
        clearMarks();
        renderAll();
        setCenter(names[p] + ' is thinking…', '↻ clockwise');
        await DP.sleep(650);
        if (token !== gameToken) return;
        m = E.botMove(state, { level: level });
      }
      busy = true; sel = -1;
      refs.sowBtn.disabled = true;
      refs.sowBtn.textContent = 'Sow';
      const res = E.play(state, m);
      if (isHost()) {
        seq++;
        room.push('*', 'anim', { gid, seq, s: E.clone(state),
          res: { from: res.from, path: res.path, land: res.land, player: res.player, color: res.color, gain: res.gain } });
      }
      const ok = await animate(res, token);
      if (!ok) return;
      const prevBal = E.balance(state.scores[res.player]);
      state = res.state;
      const newBal = E.balance(state.scores[res.player]);
      const you = !isNet() && res.player === 0;
      log.add((you ? 'You sow ' : names[res.player] + ' sows ') + res.stones + ' from a ' + CNAME[state.pits[res.from].color] +
        ' pit → lands on ' + CNAME[res.color] + ', +' + res.gain + ' ' + CSYM[res.color] +
        (newBal > prevBal ? ' (balance ' + prevBal + '→' + newBal + ')' : '') + '.');
      if (res.refill) {
        log.add('— End of round ' + (state.turn / state.players) + ': the bank adds 1 stone to every pit. —');
      }
      busy = false;
      clearMarks();
      renderAll();
      if (res.refill) {
        DP.toast('Round ' + E.round(state) + ': +1 stone in every pit');
        await DP.sleep(500);
        if (token !== gameToken) return;
      }
    }
    if (token === gameToken) finish();
  }

  const ord = (n) => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

  function finish() {
    busy = false;
    renderAll();
    clearMarks();
    const rk = E.ranking(state);
    const quotaHit = rk[0].balance >= QUOTA;

    // Pieces flavour
    const pieces = names.map(() => START_PIECES);
    if (!quotaHit) pieces.forEach((v, i) => { pieces[i] = Math.floor(v / 2); });
    const top = rk[0].player;
    const bottom = rk[rk.length - 1].player;
    const lastRank = rk[rk.length - 1].rank;
    let transfer = 0;
    if (lastRank !== 1) {
      transfer = Math.min(4, pieces[bottom]);
      pieces[bottom] -= transfer; pieces[top] += transfer;
    }

    log.add('Final: ' + rk.map((r) => names[r.player] + ' ' + r.balance).join(', ') + '.');
    if (!quotaHit) log.add('Nobody reached the quota of ' + QUOTA + '. Everyone loses half their Pieces.');
    if (transfer) log.add(names[bottom] + ' (last) gives ' + transfer + ' Pieces to ' + names[top] + '.');

    const d = { gid, rk, scores: state.scores, names: names.slice(), pieces, quotaHit, transfer, top, bottom };
    if (isHost()) room.push('*', 'result', d);
    showResultFor(d);
  }

  /** Result dialog from this screen's point of view (seat `me`). */
  function showResultFor(d) {
    const nm = d.names;
    const mine = d.rk.find((r) => r.player === me);
    const win = mine.rank === 1;
    setCenter('Game over', d.quotaHit ? 'Quota reached' : 'Nobody reached the quota', 'You: ' + mine.balance);
    const rows = d.rk.map((r) => {
      const sc = d.scores[r.player];
      return '<tr><td>' + ord(r.rank) + '</td><td>' + DP.esc(nm[r.player]) + (isNet() && r.player === me ? ' (you)' : '') + '</td><td>' +
        sc.map((v, c) => '<span class="bm-c' + c + '"><span class="bm-sym">' + CSYM[c] + '</span>' + v + '</span>').join(' ') +
        '</td><td><strong>' + r.balance + '</strong></td><td>' + d.pieces[r.player] + '</td></tr>';
    }).join('');
    const html = '<p>' + (win ? 'You have the best-balanced haul.' : 'Your weakest colour held you back.') + '</p>' +
      '<div class="bm"><table class="bm-scores"><thead><tr><th>#</th><th>Player</th><th>Colours</th><th>Bal</th><th>Pieces</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="dp-small dp-muted">' + (d.quotaHit ? 'The quota of ' + QUOTA + ' was reached.' : 'Nobody reached the quota of ' + QUOTA + ', so every player lost half their Pieces.') +
      (d.transfer ? ' ' + DP.esc(nm[d.bottom]) + ' paid ' + d.transfer + ' Pieces to ' + DP.esc(nm[d.top]) + '.' : '') + '</p>';
    const onAgain = isClient() ? () => DP.toast('Waiting for the host to start the next game…') : setup;
    DP.showResult({ win, title: win ? 'You win!' : 'You finished ' + ord(mine.rank), html, onAgain });
  }

  // ---------- LAN client: render the host's views, animate its moves, answer its asks ----------
  function netClient() {
    mode = 'net';
    DP.clear(app.main);
    app.main.appendChild(h('div', { class: 'dp-stack bm' }, h('div', { class: 'dp-card dp-stack' },
      h('h2', { style: { margin: 0 } }, 'Balance Mancala'),
      h('p', { class: 'dp-muted', style: { margin: 0 } }, 'Connected to ' + room.hostName + '. Waiting for the host to start…'))));
    let lastSeq = -1;
    let queued = null;   // a view that arrived while an animation was playing
    let animP = null;    // promise of the running animation
    let shownGid = -1;   // result already shown for this game (pushes are replayed on reconnect)

    const apply = (v) => {
      if (v.seq < lastSeq) return;
      lastSeq = v.seq;
      const fresh = v.gid !== gid || !refs;
      gid = v.gid; names = v.names; me = v.me; level = v.level; state = v.s;
      if (fresh) {
        gameToken++; humanResolve = null; sel = -1; busy = false;
        document.querySelectorAll('.dp-modal-backdrop').forEach((el) => el.remove()); // close the last result dialog
        buildBoard();
      }
    };
    const settle = () => (animP || Promise.resolve());

    room.on('view', (v) => {
      if (animP) { queued = v; return; }
      apply(v);
      if (sel < 0) clearMarks();
      renderAll();
    });
    room.on('anim', (a) => {
      if (a.gid !== gid || a.seq < lastSeq || !refs) return;
      const run = async () => {
        lastSeq = a.seq; state = a.s; busy = true; sel = -1; humanResolve = null;
        refs.sowBtn.disabled = true; refs.sowBtn.textContent = 'Sow';
        const tk = gameToken;
        await animate(a.res, tk);
        busy = false;
        if (tk !== gameToken) return;
        clearMarks();
        if (queued) { const q = queued; queued = null; apply(q); }
        renderAll();
      };
      animP = settle().then(run).finally(() => { animP = null; });
    });
    room.on('log', (m) => { if (log) log.add(m); });
    room.on('cancel', () => { humanResolve = null; sel = -1; if (refs) { clearMarks(); renderAll(); } });
    room.on('result', async (d) => {
      await settle();
      if (d.gid !== gid || d.gid === shownGid) return;
      shownGid = d.gid;
      if (queued) { const q = queued; queued = null; apply(q); }
      busy = false; clearMarks(); renderAll();
      showResultFor(d);
    });
    room.onAsk('move', async (v, ask) => {
      await settle();
      if (ask.cancelled) return null;
      if (queued) { const q = queued; queued = null; apply(q); }
      apply(v);
      sel = -1; busy = false; clearMarks();
      refs.sowBtn.textContent = 'Sow';
      return new Promise((resolve) => {
        humanResolve = (m) => { sel = -1; clearMarks(); renderAll(); resolve(m); };
        renderAll();
      });
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's2-balance-mancala', min: 2, max: 4 });
    if (!r) return setup();   // unchanged local game
    room = r;
    mode = 'net';
    if (room.role === 'host') setup(); else netClient();
  })();
})();
