(function () {
  'use strict';
  const { h } = DP;
  const E = window.TimeAuctionEngine;
  const NUM_BOTS = 5;

  const RULES = `
<p><strong>Goal:</strong> win as many <strong>victory tokens</strong> as you can by out-lasting everyone on a hidden button, without running your clock dry. You play against 5 bots. In a network game (Host / Join), other people take bot seats and everyone holds their own button at the same time.</p>
<h3>Setup</h3>
<ul>
<li>6 players. Each has a private <strong>time bank</strong>: 10:00 in <em>Show length</em> mode, or 2:00 in <em>Quick</em> mode.</li>
<li>There are <strong>19 rounds</strong>. Your bank must last the whole game, and nothing refills it.</li>
<li>Token counts are public. Everyone's remaining time is secret (you only see your own).</li>
</ul>
<h3>Each round</h3>
<ol>
<li><strong>Hands on.</strong> Press and hold the big button (touch, mouse, or hold <kbd>Space</kbd>).</li>
<li><strong>Hands-off window</strong> (5 s in Show mode, 3 s in Quick). If you don't want to bid this round, let go during the window. You spend nothing. You can also tap <em>Sit out</em> before pressing.</li>
<li><strong>The clock runs.</strong> When the window closes, your bank drains for as long as you keep holding. Let go whenever you like. If your bank hits 0:00 you are released automatically.</li>
<li>Whoever held the longest (spent the most time) wins <strong>1 victory token</strong>. <strong>Everyone pays the time they held, win or lose.</strong></li>
</ol>
<p>You never see when the others let go, so you can't tell whether you're already winning or just burning time.</p>
<h3>End of game</h3>
<ul>
<li>After round 19, the player with the <strong>most tokens wins the Piece</strong>, and the player with the <strong>fewest tokens is eliminated</strong>.</li>
<li>Ties on tokens are broken by <strong>more time remaining</strong>, so leftover time is worth something.</li>
<li>You <strong>win</strong> this game if you are not eliminated. Taking the Piece is the best result.</li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li>6 players instead of the show's larger group. Quick mode (2:00 bank, 3 s window) is an added option.</li>
<li>Bids are measured to 0.1 s. A hold shorter than 0.1 s counts as 0 and can't win.</li>
<li>If two or more players tie for the longest hold, <strong>nobody</strong> gets that round's token. If everyone sits out, nobody gets it either.</li>
<li>After each round you learn only <strong>how many players held</strong> and <strong>who won</strong>, not how long anyone held. All bids are revealed at the end.</li>
<li>If players are still tied on both tokens and time at the end, the order is decided by lot.</li>
<li>The clock starts once you press. Bots fix their holds in secret at the start of the round, so your timing can't influence them.</li>
</ul>`;

  const app = DP.mount({ id: 's2-time-auction', rules: RULES });

  // ---------- state ----------
  let st = null, mode = null, phase = 'setup';
  let secretBids = null;           // bots' hidden bids for the current round: kept in memory only, never in the DOM
  let holding = false, t0 = 0, raf = 0, windowTimer = 0, windowEnd = 0;
  let lastWinner = -1, gen = 0;
  let ui = {}, log = null;

  // ---------- network play (DPNet) ----------
  let room = null;                 // DPNet room, or null for single-device play
  let net = false;                 // true in a hosted or joined network game
  let seatIds = [];                // host: DPNet player id per seat ('host' = this device, null = bot)
  let meSeat = 0;                  // seat shown on this screen
  let remoteAsks = null;           // host: per-seat Promise of a remote player's secret bid this round
  let remoteDone = [];             // host: which remote seats have answered this round
  let clientAnswer = null;         // client: resolves the host's current 'bid' ask
  let gameNo = 0, clientGame = -1; // new-game detection for clients
  const isHost = () => net && room && room.role === 'host';
  const isClient = () => net && room && room.role === 'client';
  const remote = (i) => isHost() && !!seatIds[i] && seatIds[i] !== 'host';

  const me = () => st.players[meSeat];

  function start() {
    gen++;
    cancelTimers();
    phase = 'setup'; holding = false; st = null;
    DP.clear(app.main);
    const pick = (m) => () => begin(m);
    app.main.appendChild(h('div', { class: 'dp-stack' },
      h('div', { class: 'dp-card dp-stack' },
        h('h2', { style: { margin: 0 } }, '⏳ Time Auction'),
        h('p', { class: 'dp-muted', style: { margin: 0 } },
          '19 rounds. Hold the hidden button longer than everyone else to win a token. Every second you hold is gone for good, win or lose.'),
        isHost() ? h('p', { class: 'dp-pill accent', style: { margin: 0 } },
          Math.min(room.players.length, NUM_BOTS + 1) + ' players connected. Empty seats are bots. Pick a length to start.') : null,
        h('div', { class: 'ta-modes' },
          h('button', { class: 'dp-btn primary block', onclick: pick(E.MODES.quick) }, 'Quick game',
            h('small', null, '2:00 time bank · 3 s hands-off window · about 5 minutes')),
          h('button', { class: 'dp-btn block', onclick: pick(E.MODES.show) }, 'Show length',
            h('small', null, '10:00 time bank · 5 s hands-off window · 15+ minutes'))),
        h('button', { class: 'dp-btn ghost', onclick: () => app.showRules() }, 'Read the rules'))));
  }

  function begin(m) {
    mode = m;
    if (isHost()) {
      const humans = room.players.slice(0, NUM_BOTS + 1);
      seatIds = humans.map((p) => p.id);
      const names = humans.map((p) => p.name).concat(DP.botNames(NUM_BOTS + 1 - humans.length));
      while (seatIds.length < names.length) seatIds.push(null);
      meSeat = 0; gameNo++;
      st = E.newGame({ names, bank: m.bank, rounds: m.rounds, humans: seatIds.map((id) => !!id) });
    } else {
      st = E.newGame({ names: ['You'].concat(DP.botNames(NUM_BOTS)), bank: m.bank, rounds: m.rounds });
    }
    lastWinner = -1;
    buildLayout();
    if (isHost()) pushViews();
    pub('Game on: ' + st.players.length + ' players, ' + st.rounds + ' rounds, ' + E.fmt(st.bank) + ' each.');
    newRound();
  }

  /** Log a public line; in a hosted game it is mirrored to every client. */
  function pub(text) {
    log.add(text);
    if (isHost()) room.push('*', 'log', String(text));
  }

  function buildLayout() {
    DP.clear(app.main);

    ui.round = h('span', { class: 'dp-pill accent' });
    ui.bank = h('span', { class: 'dp-pill' });
    ui.tok = h('span', { class: 'dp-pill' });
    ui.board = h('div', { class: 'ta-board' });
    ui.msg = h('div', { class: 'ta-msg' });
    ui.clock = h('div', { class: 'ta-clock', 'aria-live': 'off' });
    ui.btnLabel = h('span', null, 'HOLD');
    ui.btnSub = h('small', null, '');
    ui.hold = h('button', { class: 'ta-hold', type: 'button', 'aria-label': 'Hold to bid time' }, ui.btnLabel, ui.btnSub);
    ui.sit = h('button', { class: 'dp-btn', onclick: () => { if (phase === 'ready') sitOut('You sat out.'); } }, 'Sit out this round');
    ui.actions = h('div', { class: 'ta-actions' }, ui.sit);

    ui.hold.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { ui.hold.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      press();
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => ui.hold.addEventListener(ev, release));
    ui.hold.addEventListener('contextmenu', (e) => e.preventDefault());

    const stage = h('div', { class: 'dp-card ta-stage' }, ui.msg, ui.clock, ui.hold, ui.actions);
    const logWrap = h('div');
    app.main.appendChild(h('div', { class: 'dp-stack' },
      h('div', { class: 'dp-status' }, ui.round, ui.bank, ui.tok),
      ui.board, stage, logWrap));
    log = DP.log(logWrap);
  }

  // ---------- rendering ----------
  function renderStatus(liveBank) {
    const bank = liveBank == null ? me().bank : liveBank;
    ui.round.textContent = 'Round ' + Math.min(st.round, st.rounds) + '/' + st.rounds;
    ui.bank.textContent = '⏳ ' + E.fmt(bank);
    ui.tok.textContent = '🏅 ' + me().tokens;
    ui.clock.textContent = E.fmt(bank);
    ui.clock.classList.toggle('low', bank < st.bank * 0.1);
  }

  function renderBoard() {
    DP.clear(ui.board);
    st.players.forEach((p, i) => {
      const mine = i === meSeat;
      ui.board.appendChild(h('div', { class: 'ta-player' + (mine ? ' me' : '') + (i === lastWinner ? ' won' : '') },
        h('div', { class: 'ta-name', style: { color: mine ? 'var(--info)' : null } }, p.name + (net && mine ? ' (you)' : '')),
        h('div', { class: 'ta-tok' }, '🏅 ' + p.tokens),
        h('div', { class: 'ta-time' }, mine && p.bank != null ? E.fmt(p.bank) : '⏳ ?')));
    });
  }

  function setButton(label, sub, opts) {
    ui.btnLabel.textContent = label;
    ui.btnSub.textContent = sub || '';
    ui.hold.disabled = !!(opts && opts.disabled);
    ui.hold.classList.toggle('pressed', !!(opts && opts.pressed));
    ui.hold.classList.toggle('live', !!(opts && opts.live));
  }

  // ---------- round flow ----------
  function newRound() {
    phase = 'ready';
    holding = false;
    secretBids = E.botBids(st);
    if (isHost()) {
      // Every remote player bids in parallel and in secret; a dropped player falls back to the bot's bid.
      remoteDone = st.players.map(() => false);
      remoteAsks = st.players.map((p, i) => {
        if (!remote(i)) return null;
        const pr = p.bank <= 0 ? Promise.resolve(0)
          : room.ask(seatIds[i], 'bid', viewFor(i), { fallback: () => E.botBid(st, i, Math.random) });
        return pr.then((b) => { remoteDone[i] = true; return E.legalBid(st, i, b); });
      });
      pushViews();
    }
    readyUI();
  }

  function readyUI() {
    renderStatus(); renderBoard();
    if (me().bank <= 0) {
      phase = 'auto';
      ui.msg.textContent = 'Round ' + st.round + ': your time bank is empty, so you sit out.';
      setButton('EMPTY', '0:00.0 left', { disabled: true });
      ui.sit.disabled = true;
      const g = gen;
      DP.sleep(900).then(() => { if (g === gen) resolve(0, 'Your bank is empty. You sat out.'); });
      return;
    }
    ui.sit.disabled = false;
    ui.msg.textContent = 'Round ' + st.round + ': press and hold to join. Let go during the window to pass.';
    setButton('HOLD', 'press & keep holding');
  }

  function press() {
    if (phase !== 'ready' || holding) return;
    holding = true;
    phase = 'window';
    ui.sit.disabled = true;
    windowEnd = performance.now() + mode.window * 1000;
    const tick = () => {
      if (phase !== 'window') return;
      const left = windowEnd - performance.now();
      if (left <= 0) { startClock(); return; }
      ui.msg.textContent = 'Hands-off window: let go now to pass this round.';
      setButton(String(Math.ceil(left / 1000)), 'let go to pass', { pressed: true });
      windowTimer = setTimeout(tick, 100);
    };
    tick();
  }

  function startClock() {
    phase = 'running';
    t0 = Math.min(windowEnd, performance.now()); // count from when the window closed, even if the tick ran late
    ui.msg.textContent = 'Your clock is running. Let go whenever you want to stop.';
    const frame = () => {
      if (phase !== 'running') return;
      const spent = Math.floor((performance.now() - t0) / 100);
      if (spent >= me().bank) { finish(me().bank); return; }
      renderStatus(me().bank - spent);
      setButton('HOLDING', 'spent ' + E.fmt(spent), { pressed: true, live: true });
      raf = requestAnimationFrame(frame);
    };
    frame();
  }

  function release() {
    if (!holding) return;
    holding = false;
    if (phase === 'window') {
      clearTimeout(windowTimer);
      sitOut('You let go during the window, so you passed.');
    } else if (phase === 'running') {
      finish(Math.floor((performance.now() - t0) / 100));
    }
  }

  function sitOut(note) {
    if (phase !== 'ready' && phase !== 'window') return;
    holding = false;
    resolve(0, note);
  }

  function finish(spent) {
    if (phase !== 'running') return;
    cancelAnimationFrame(raf);
    holding = false;
    const bid = E.legalBid(st, meSeat, spent);
    resolve(bid, bid > 0 ? 'You held for ' + E.fmt(bid) + (bid >= me().bank ? ' (your whole bank).' : '.') : 'You let go instantly (0.0 s).');
  }

  async function resolve(myBid, note) {
    phase = 'resolving';
    const g = gen;
    ui.sit.disabled = true;
    setButton('…', 'waiting for others', { disabled: true });
    ui.msg.textContent = 'Waiting for every hand to come off the buttons…';
    log.add('R' + st.round + ': ' + note);
    if (isClient()) {
      // The host referees: send my secret bid and wait for the round result.
      const a = clientAnswer; clientAnswer = null;
      if (a) a(myBid);
      return;
    }
    await DP.sleep(900);
    if (g !== gen) return;
    const bids = secretBids.slice();
    bids[0] = myBid;
    secretBids = null;
    if (isHost() && remoteAsks) {
      const waitingOn = () => st.players.filter((p, i) => remote(i) && !remoteDone[i]).map((p) => p.name);
      if (waitingOn().length) {
        ui.msg.textContent = 'Waiting for ' + waitingOn().join(', ') + ' to let go…';
        const tick = setInterval(() => { if (g === gen && phase === 'resolving' && waitingOn().length) ui.msg.textContent = 'Waiting for ' + waitingOn().join(', ') + ' to let go…'; }, 500);
        try { await Promise.all(remoteAsks.filter(Boolean)); } finally { clearInterval(tick); }
      }
      const rb = await Promise.all(remoteAsks.map((p) => p || Promise.resolve(null)));
      if (g !== gen) return;
      rb.forEach((b, i) => { if (remote(i)) bids[i] = b; });
      remoteAsks = null;
    }
    const r = E.resolveRound(st, bids);
    lastWinner = r.winner;
    const text = roundText(r);
    pub('R' + r.round + ': ' + text);
    ui.msg.textContent = text;
    DP.toast(r.winner === meSeat ? '🏅 You won round ' + r.round + '!' : 'Round ' + r.round + ': ' + (r.winner >= 0 ? st.players[r.winner].name + ' won' : 'no winner'));
    if (isHost()) { room.push('*', 'round', { round: r.round, winner: r.winner, text }); pushViews(); }
    renderStatus(); renderBoard();
    setButton('✓', 'round over', { disabled: true });
    await DP.sleep(1500);
    if (g !== gen) return;
    if (st.over) endGame(); else newRound();
  }

  function roundText(r) {
    if (r.participants === 0) return 'Nobody held on. No token awarded.';
    if (r.tie) return r.participants + ' held on, and the longest hold was a tie. No token awarded.';
    const local = !net && r.winner === 0;
    return r.participants + ' held on. 🏅 ' + st.players[r.winner].name + (local ? ' win' : ' wins') + ' the token.';
  }

  function cancelTimers() {
    clearTimeout(windowTimer);
    cancelAnimationFrame(raf);
  }

  // ---------- end ----------
  function historyTable() {
    const head = h('tr', null, h('th', null, 'Rd'), st.players.map((p) => h('th', null, p.name)));
    const rows = st.history.map((r) => h('tr', null, h('th', null, String(r.round)),
      r.bids.map((b, i) => h('td', { class: i === r.winner ? 'win' : b === 0 ? 'zero' : null }, b === 0 ? '·' : (b / 10).toFixed(1)))));
    const foot = h('tr', null, h('th', null, 'Left'), st.players.map((p) => h('td', null, E.fmt(p.bank))));
    return h('div', { class: 'dp-card dp-stack' },
      h('strong', null, 'All bids revealed (seconds held; gold = round winner)'),
      h('div', { class: 'ta-scroll' }, h('table', { class: 'ta-table' }, h('thead', null, head), h('tbody', null, rows, foot))));
  }

  async function endGame() {
    phase = 'over';
    const standing = E.standings(st);
    renderStatus(); renderBoard();
    ui.msg.textContent = 'Game over. Every bid is revealed below.';
    setButton('END', '', { disabled: true });
    app.main.firstChild.appendChild(historyTable());
    if (isHost()) { pushViews(); room.push('*', 'result', { standing }); }
    standing.forEach((s) => pub('#' + s.rank + ' ' + s.name + ': ' + s.tokens + ' tokens, ' + E.fmt(s.bank) + ' left' +
      (s.piece ? ' (wins the Piece)' : '') + (s.eliminated ? ' (ELIMINATED)' : '')));
    await DP.sleep(1200);
    showStanding(standing, start);
  }

  function showStanding(standing, onAgain) {
    const mine = standing.find((s) => s.index === meSeat);
    const list = '<ol>' + standing.map((s) => '<li>' + (s.index === meSeat ? '<strong>' : '') + DP.esc(s.name) + ': ' + s.tokens + ' 🏅, ' +
      E.fmt(s.bank) + ' left' + (s.piece ? ' 🧩' : '') + (s.eliminated ? ' ❌' : '') + (s.index === meSeat ? (net ? ' (you)' : '') + '</strong>' : '') + '</li>').join('') + '</ol>';
    const title = mine.piece ? 'You won the Piece!' : mine.eliminated ? 'Eliminated' : 'You survived';
    const lead = mine.piece ? 'Most tokens. The Piece is yours.' : mine.eliminated ? 'Fewest tokens. You are out.' : 'You finished #' + mine.rank + ' and avoided elimination.';
    DP.showResult({ win: !mine.eliminated, title, html: '<p>' + lead + '</p>' + list, onAgain });
  }

  // ---------- network: host side ----------
  function pushViews() {
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  /**
   * What seat i may see: public token counts and round outcomes, its own bank and its own past bids.
   * Other banks, bots' memory, secret bids and the winning hold length stay on the host until the game ends.
   */
  function viewFor(i) {
    const over = !!st.over;
    return {
      g: gameNo, me: i, window: mode.window, bank: st.bank, rounds: st.rounds, round: st.round, over, lastWinner,
      players: st.players.map((p, j) => ({ name: p.name, tokens: p.tokens, bank: (j === i || over) ? p.bank : null })),
      history: st.history.map((r) => over
        ? { round: r.round, bids: r.bids.slice(), winner: r.winner, tie: r.tie, participants: r.participants }
        : { round: r.round, winner: r.winner, tie: r.tie, participants: r.participants, mine: r.bids[i] }),
    };
  }

  // ---------- network: client side ----------
  function netClient() {
    net = true;
    phase = 'idle';
    DP.clear(app.main);
    const wait = h('div', { class: 'dp-card' });
    app.main.appendChild(h('div', { class: 'dp-stack' }, wait));
    DPNet.waiting(wait, 'Connected. Waiting for ' + room.hostName + ' to choose the game length and start…');

    const apply = (v) => {
      const fresh = v.g !== clientGame;
      meSeat = v.me; mode = { window: v.window }; lastWinner = v.lastWinner;
      st = { players: v.players, bank: v.bank, rounds: v.rounds, round: v.round, over: v.over, history: v.history };
      if (fresh) {
        clientGame = v.g;
        gen++; cancelTimers(); holding = false; clientAnswer = null; phase = 'idle';
        document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
        buildLayout();
        log.add('You are ' + me().name + ' (seat ' + (meSeat + 1) + ' of ' + st.players.length + '). ' + st.rounds + ' rounds, ' + E.fmt(st.bank) + ' each.');
        idleUI('Waiting for the first round…');
      }
    };
    const idleUI = (text) => {
      if (!ui.msg) return;
      renderStatus(); renderBoard();
      ui.sit.disabled = true;
      if (text) ui.msg.textContent = text;
      if (!st.over && me().bank <= 0) { ui.msg.textContent = 'Your time bank is empty, so you sit out the remaining rounds.'; setButton('EMPTY', '0:00.0 left', { disabled: true }); }
      else if (!text) setButton('…', 'waiting for the round', { disabled: true });
    };
    room.on('view', (v) => {
      apply(v);
      if (phase === 'ready' || phase === 'window' || phase === 'running' || phase === 'resolving') { renderBoard(); if (phase !== 'running') renderStatus(); }
      else idleUI(null);
    });
    room.on('log', (m) => { if (log) log.add(m); });
    room.on('round', (r) => {
      if (!ui.msg) return;
      phase = 'idle'; lastWinner = r.winner;
      ui.msg.textContent = r.text;
      setButton('✓', 'round over', { disabled: true });
      DP.toast(r.winner === meSeat ? '🏅 You won round ' + r.round + '!' : 'Round ' + r.round + ': ' + (r.winner >= 0 ? st.players[r.winner].name + ' won' : 'no winner'));
    });
    room.on('cancel', () => {
      if (!ui.msg) return;
      cancelTimers(); holding = false; clientAnswer = null; phase = 'idle';
      idleUI('Time ran out on this round, so a bot bid for you.');
      setButton('…', 'waiting for the round', { disabled: true });
    });
    room.on('result', (d) => {
      phase = 'over';
      cancelTimers();
      if (!ui.msg) return;
      renderStatus(); renderBoard();
      ui.msg.textContent = 'Game over. Every bid is revealed below.';
      setButton('END', '', { disabled: true });
      if (st.over && st.history.length && st.history[0].bids) app.main.firstChild.appendChild(historyTable());
      showStanding(d.standing, () => DP.toast('Waiting for ' + room.hostName + ' to start the next game…'));
    });
    room.onAsk('bid', (v) => {
      apply(v);
      return new Promise((res) => {
        clientAnswer = res;
        phase = 'ready';
        holding = false;
        readyUI();
      });
    });
  }

  // ---------- keyboard & focus ----------
  const modalOpen = () => !!document.querySelector('.dp-modal-backdrop');
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || modalOpen() || !st || phase === 'setup') return;
    e.preventDefault();
    if (e.repeat) return;
    press();
  });
  document.addEventListener('keyup', (e) => {
    if (e.code !== 'Space' || !st) return;
    e.preventDefault();
    release();
  });
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

  (async () => {
    const r = await DPNet.setup({ id: 's2-time-auction', min: 2, max: NUM_BOTS + 1 });
    if (!r) return start();          // unchanged single-device game
    room = r; net = true;
    if (room.role === 'host') start(); else netClient();
  })();
})();
