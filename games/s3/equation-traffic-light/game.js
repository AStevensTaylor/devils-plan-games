(function () {
  'use strict';
  const { h } = DP;
  const E = window.EqTrafficEngine;

  const RULES = `
<p><b>Goal:</b> be the first to work out your opponent's <b>secret equation</b>.</p>
<h3>Setup</h3>
<ul>
<li>Both players secretly write a true equation of a fixed length (6, 7 or 8 symbols, chosen before the game). The symbols are <b>0–9 + − × ÷ =</b>, and each one takes up one box. Example (8 symbols): <span class="etl-code">12+35=47</span>.</li>
<li>Choose to play against an AI opponent (Easy, Normal or Hard), or pass-and-play with a friend on one device. In pass-and-play, each player enters their secret while the other looks away.</li>
</ul>
<h3>What counts as a valid equation</h3>
<ul>
<li>Exactly one <b>=</b>. The left side is a calculation with at least one operator. The right side is a single number (the answer).</li>
<li>× and ÷ are worked out before + and −, left to right. There are no brackets.</li>
<li>Every division must come out to a whole number. Results can't be negative, because the answer can't start with −.</li>
<li>No leading zeros (05 is not allowed), and no lone 0 as a number on the left side. The answer may be 0.</li>
<li>Your guesses must also be valid, true equations of the right length.</li>
</ul>
<h3>Turns</h3>
<ul>
<li>Players take turns guessing the other player's equation. Each guess is lit up like a traffic light:
  <ul>
  <li><span class="etl-sw g">G</span> <b>Green</b>: this symbol is in the right box.</li>
  <li><span class="etl-sw y">Y</span> <b>Yellow</b>: this symbol is in the equation, but in a different box.</li>
  <li><span class="etl-sw r">R</span> <b>Red</b>: this symbol is not in the equation, or there are no more copies of it.</li>
  </ul></li>
<li>Repeated symbols work like Wordle. If the secret contains one 1 and you guess two, only one of yours lights up (green first), and the other is red.</li>
<li>The keypad remembers the best colour each symbol has earned from your guesses.</li>
</ul>
<h3>Winning</h3>
<ul>
<li>A <b>round</b> is one guess by each player. If someone gets all boxes green, the game ends at the end of that round. The player who went second always gets the same number of guesses.</li>
<li>If exactly one player has solved it, that player wins. If both solve it in the same round, it's a <b>draw</b>.</li>
<li>If nobody has solved it after <b>8 rounds</b>, the player whose best guess had the most greens wins. Yellows break a tie, and if those are equal too, it's a draw.</li>
</ul>
<h3>House rules (filling gaps in the show's rules)</h3>
<ul>
<li>The fixed lengths, the symbol set, the validity rules above and the Wordle-style handling of repeated symbols.</li>
<li>The equal-turns rule, the 8-round limit and the "most greens" tiebreak.</li>
<li>A single game instead of the show's best-of-three final.</li>
</ul>
<h3>Controls</h3>
<p>Tap the keypad, or type on a keyboard: <b>0–9</b>, <b>+ - * /</b> (or <b>x</b> for ×), <b>=</b>, <b>Backspace</b> and <b>Enter</b>.</p>`;

  const app = DP.mount({ id: 's3-equation-traffic-light', rules: RULES });

  const SHOW = { '*': '×', '/': '÷', '-': '−' };
  const show = (c) => SHOW[c] || c;
  const showEq = (s) => s.split('').map(show).join('');
  const EMOJI = { g: '🟩', y: '🟨', r: '🟥' };
  const fbEmoji = (fb) => fb.split('').map((f) => EMOJI[f]).join('');

  const opts = { mode: 'ai', L: 8, level: 'normal', first: 'random' };
  let token = 0;
  let keyHandler = null;
  let G = null;          // engine state
  let names = ['You', 'Bot'];
  let bot = null;
  let input = '';
  let inputCtx = null;   // { player, onSubmit, rowEl }
  let ui = {};
  let log = null;
  // ---- network play (mode 'net') ----
  let room = null;       // DPNet room
  let seatIds = ['host', null];
  let me = 0;            // seat shown on this screen
  let netBot = null;     // host: bot that takes over seat 1 if its player drops
  let gameNo = 0;        // host: bumps per game; client: game the play screen was built for
  let entryRow = null;   // client: entry row currently on the board (kept across view re-renders)
  let pendingLogs = [];  // client: log lines that arrived before the play screen existed
  const net = () => opts.mode === 'net';
  const isHost = () => net() && room.role === 'host';
  const remote = (i) => isHost() && seatIds[i] !== 'host';
  const isMe = (i) => (opts.mode === 'ai' && i === 0) || (net() && i === me);

  function setKeyHandler(fn) {
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = fn;
    if (fn) document.addEventListener('keydown', fn);
  }

  // ---------- Setup ----------
  function segmented(label, key, items) {
    const row = h('div', { class: 'etl-seg', role: 'group', 'aria-label': label });
    const render = () => {
      DP.clear(row);
      items.forEach(([v, text]) => row.appendChild(h('button', {
        class: 'dp-btn' + (opts[key] === v ? ' primary' : ''), 'aria-pressed': String(opts[key] === v),
        onclick: () => { opts[key] = v; renderSetup(); },
      }, text)));
    };
    render();
    return h('div', { class: 'etl-field' }, h('div', { class: 'dp-small dp-muted' }, label), row);
  }

  function renderSetup() {
    token++;
    setKeyHandler(null);
    DP.clear(app.main);
    const firstItems = opts.mode === 'ai'
      ? [['you', 'You'], ['bot', 'AI'], ['random', 'Random']]
      : net() ? [['you', 'You'], ['bot', names[1]], ['random', 'Random']]
      : [['you', 'Player 1'], ['bot', 'Player 2'], ['random', 'Random']];
    app.main.appendChild(h('div', { class: 'dp-stack etl-setup' },
      h('div', { class: 'dp-card dp-stack' },
        h('div', null, h('strong', null, 'New game'),
          h('div', { class: 'dp-small dp-muted' }, 'Each side hides an equation. Crack the other one first. Green = right spot, yellow = wrong spot, red = not there.')),
        net() ? h('div', { class: 'dp-small' }, 'Online match: you vs ' + names[1] + '.') : segmented('Opponent', 'mode', [['ai', 'vs AI'], ['pnp', 'Pass & play']]),
        segmented('Equation length', 'L', [[6, '6 (mini)'], [7, '7'], [8, '8 (classic)']]),
        opts.mode === 'ai' ? segmented('AI strength', 'level', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]) : null,
        segmented('Who guesses first', 'first', firstItems),
        h('button', { class: 'dp-btn primary block', onclick: startGame }, 'Start'))));
  }

  // ---------- Tiles / keypad ----------
  function tileRow(L, text, fb, cls) {
    const row = h('div', { class: 'etl-row ' + (cls || ''), style: { gridTemplateColumns: 'repeat(' + L + ', 1fr)' } });
    for (let i = 0; i < L; i++) {
      const c = text ? text[i] : null;
      const f = fb ? fb[i] : null;
      row.appendChild(h('div', {
        class: 'etl-tile' + (f ? ' ' + f : '') + (c && !f ? ' filled' : ''),
        'aria-label': c ? show(c) + (f ? ' ' + ({ g: 'green', y: 'yellow', r: 'red' })[f] : '') : 'empty',
      }, c ? show(c) : ''));
    }
    return row;
  }

  function buildKeypad(onKey) {
    const key = (k, label, cls) => h('button', { class: 'dp-btn etl-key ' + (cls || ''), dataset: { k }, onclick: () => onKey(k), 'aria-label': label || show(k) }, label || show(k));
    const wrap = h('div', { class: 'etl-keypad' },
      h('div', { class: 'etl-krow five' }, ['1', '2', '3', '4', '5'].map((k) => key(k))),
      h('div', { class: 'etl-krow five' }, ['6', '7', '8', '9', '0'].map((k) => key(k))),
      h('div', { class: 'etl-krow six' }, ['+', '-', '*', '/', '='].map((k) => key(k)), key('back', '⌫', 'wide')),
      h('div', { class: 'etl-krow one' }, key('enter', 'Enter', 'primary')));
    return wrap;
  }

  function colorKeypad(pad, history) {
    const st = E.keyStatus(history || []);
    pad.querySelectorAll('.etl-key').forEach((b) => {
      b.classList.remove('g', 'y', 'r');
      const s = st[b.dataset.k];
      if (s) b.classList.add(s);
    });
  }

  function mapKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    const k = e.key;
    if (/^[0-9]$/.test(k)) return k;
    if (k === '+' || k === '-' || k === '*' || k === '/' || k === '=') return k;
    if (k === 'x' || k === 'X' || k === '×') return '*';
    if (k === '÷') return '/';
    if (k === 'Backspace') return 'back';
    if (k === 'Enter') return 'enter';
    return null;
  }

  // Generic entry: resolves with a valid equation string.
  function makeEntry(L, rowHost, onChange) {
    let value = '';
    let resolver = null;
    const redraw = () => { DP.clear(rowHost); rowHost.appendChild(tileRow(L, value.padEnd(L, ' ').split('').map((c) => (c === ' ' ? null : c)), null, 'input')); if (onChange) onChange(value); };
    const press = (k) => {
      if (!resolver) return;
      if (k === 'back') value = value.slice(0, -1);
      else if (k === 'enter') {
        if (value.length < L) { DP.toast('Fill all ' + L + ' boxes first'); return shake(rowHost); }
        const v = E.validate(value, L);
        if (!v.ok) { DP.toast('Not valid: ' + v.reason); return shake(rowHost); }
        const r = resolver; resolver = null; r(value); return;
      } else if (value.length < L) value += k;
      redraw();
    };
    redraw();
    return {
      press,
      set(v) { value = v; redraw(); },
      wait() { return new Promise((res) => { resolver = res; }); },
      clear() { value = ''; redraw(); },
    };
  }

  function shake(el) {
    el.classList.remove('etl-shake');
    void el.offsetWidth;
    el.classList.add('etl-shake');
  }

  function bindKeys(entry) {
    setKeyHandler((e) => {
      if (document.querySelector('.dp-modal-backdrop')) return;
      const k = mapKey(e);
      if (!k) return;
      e.preventDefault();
      entry.press(k);
    });
  }

  // ---------- Secret entry ----------
  async function enterSecret(who, my) {
    DP.clear(app.main);
    const L = opts.L;
    const rowHost = h('div', { class: 'etl-entry' });
    const entry = makeEntry(L, rowHost);
    const pad = buildKeypad((k) => entry.press(k));
    app.main.appendChild(h('div', { class: 'dp-stack' },
      h('div', { class: 'dp-status' }, h('span', { class: 'dp-pill accent' }, who), h('span', { class: 'dp-pill' }, L + ' symbols')),
      h('div', { class: 'dp-card dp-stack' },
        h('div', null, h('strong', null, 'Write your secret equation'),
          h('div', { class: 'dp-small dp-muted' }, 'It must be true, use exactly one =, and have a calculation on the left and a single number on the right. Example: ' + showEq(E.randomSecret(L)))),
        rowHost,
        h('div', { class: 'dp-row' },
          h('button', { class: 'dp-btn', onclick: () => entry.set(E.randomSecret(L)) }, '🎲 Random'),
          h('button', { class: 'dp-btn ghost', onclick: () => entry.clear() }, 'Clear'))),
      pad));
    bindKeys(entry);
    const v = await entry.wait();
    if (my !== token) return null;
    setKeyHandler(null);
    return v;
  }

  // ---------- Game ----------
  async function startGame() {
    const my = ++token;
    const L = opts.L;
    const firstIdx = opts.first === 'you' ? 0 : opts.first === 'bot' ? 1 : (Math.random() < 0.5 ? 0 : 1);
    let secrets;
    if (net()) {
      gameNo++;
      bot = null;
      netBot = E.createBot(L, 'normal', Math.random);
      const mine = enterSecret('Your secret', my).then((v) => {
        if (v != null && my === token) { DP.clear(app.main); app.main.appendChild(h('div', { class: 'dp-card dp-center dp-muted' }, 'Secret locked in. Waiting for ' + names[1] + ' to write theirs…')); }
        return v;
      });
      const theirs = room.ask(seatIds[1], 'secret', { L, names, me: 1, gameNo }, { fallback: () => E.randomSecret(L) })
        .then((v) => (typeof v === 'string' && E.validate(v, L).ok ? v : E.randomSecret(L)));
      const both = await Promise.all([mine, theirs]);
      if (my !== token || both[0] == null) return;
      secrets = both;
    } else if (opts.mode === 'ai') {
      names = ['You', DP.botNames(1)[0]];
      const s0 = await enterSecret('Your secret', my);
      if (s0 == null) return;
      secrets = [s0, E.randomSecret(L)];
      bot = E.createBot(L, opts.level, Math.random);
    } else {
      names = ['Player 1', 'Player 2'];
      bot = null;
      await DP.modal({ title: 'Player 1', html: '<p>Player 1, take the device. Player 2, look away while Player 1 writes a secret equation.</p>', dismissable: false, buttons: [{ label: "I'm Player 1", value: true, primary: true }] });
      if (my !== token) return;
      const s0 = await enterSecret('Player 1 secret', my);
      if (s0 == null) return;
      DP.clear(app.main);
      await DP.modal({ title: 'Pass to Player 2', html: '<p>Player 1\'s equation is locked in. Hand the device to Player 2.</p>', dismissable: false, buttons: [{ label: "I'm Player 2", value: true, primary: true }] });
      if (my !== token) return;
      const s1 = await enterSecret('Player 2 secret', my);
      if (s1 == null) return;
      DP.clear(app.main);
      secrets = [s0, s1];
      await DP.modal({ title: 'Both secrets locked', html: '<p>From now on the screen shows only guesses and colours, so you can both watch. ' + DP.esc(names[firstIdx]) + ' guesses first.</p>', dismissable: false, buttons: [{ label: 'Start guessing', value: true, primary: true }] });
      if (my !== token) return;
    }
    G = E.newGame({ L, maxRounds: 8, first: firstIdx, secrets });
    buildPlayScreen();
    log.add('New game: ' + L + '-symbol equations, 8 rounds. ' + names[firstIdx] + ' guesses first.');
    if (net()) DP.toast('Your secret: ' + showEq(secrets[0]), 3000);
    if (opts.mode === 'ai') log.add('Your secret: ' + showEq(secrets[0]) + '. ' + names[1] + ' (' + opts.level + ') has written theirs.');
    await loop(my);
  }

  function buildPlayScreen() {
    DP.clear(app.main);
    ui = {};
    ui.status = h('div', { class: 'dp-status' });
    ui.mainTitle = h('div', { class: 'etl-board-title' });
    ui.mainBoard = h('div', { class: 'etl-board' });
    ui.sideTitle = h('div', { class: 'etl-board-title' });
    ui.sideBoard = h('div', { class: 'etl-board small' });
    ui.padHost = h('div');
    const logHost = h('div');
    log = DP.log(logHost);
    if (isHost()) { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
    if (net() && room.role === 'client') { pendingLogs.forEach((m) => log.add(m)); pendingLogs = []; }
    app.main.appendChild(h('div', { class: 'dp-stack etl-play' },
      ui.status,
      h('div', { class: 'etl-boards' },
        h('div', { class: 'dp-card etl-main' }, ui.mainTitle, ui.mainBoard),
        h('div', { class: 'dp-card etl-side' }, ui.sideTitle, ui.sideBoard)),
      ui.padHost,
      logHost));
  }

  // viewer = player whose guesses are on the big board
  function render(viewer, entryRowHost, reveal) {
    const L = G.L;
    const other = 1 - viewer;
    const cur = G.over ? null : E.current(G);
    DP.clear(ui.status);
    ui.status.append(
      h('span', { class: 'dp-pill' }, 'Round ' + G.round + '/' + G.maxRounds),
      h('span', { class: 'dp-pill' + (cur != null ? ' accent' : '') }, G.over ? 'Game over' : (isMe(cur) ? 'Your turn' : names[cur] + "'s turn")),
      opts.mode === 'ai' ? h('span', { class: 'dp-pill' }, 'AI: ' + opts.level) : '',
      net() ? h('span', { class: 'dp-pill' }, 'You: ' + names[me]) : '');

    const possessive = (i) => (isMe(i) ? 'Your' : names[i] + "'s");
    const target = (i) => (isMe(i) ? 'your' : names[i] + "'s");
    // Main board: viewer's guesses at other's secret
    DP.clear(ui.mainTitle);
    ui.mainTitle.append(h('strong', null, possessive(viewer) + ' guesses'), h('span', { class: 'dp-muted dp-small' }, ' at ' + target(other) + ' equation'));
    DP.clear(ui.mainBoard);
    if (reveal) ui.mainBoard.appendChild(tileRow(L, G.secrets[other], null, 'secret'));
    drawRows(ui.mainBoard, G.history[viewer], L, entryRowHost);

    DP.clear(ui.sideTitle);
    ui.sideTitle.append(h('strong', null, possessive(other) + ' guesses'), h('span', { class: 'dp-muted dp-small' }, ' at ' + target(viewer) + ' equation'));
    DP.clear(ui.sideBoard);
    const showOwnSecret = (reveal || isMe(viewer)) && G.secrets[viewer];
    if (showOwnSecret) {
      ui.sideBoard.appendChild(h('div', { class: 'dp-small dp-muted' }, isMe(viewer) && !reveal ? 'Your secret:' : target(viewer).replace(/^./, (c) => c.toUpperCase()) + ' secret:'));
      ui.sideBoard.appendChild(tileRow(L, G.secrets[viewer], null, 'secret'));
    }
    drawRows(ui.sideBoard, G.history[other], L, null);
    if (isHost()) room.push(seatIds[1], 'view', viewFor(1));
  }

  function drawRows(board, hist, L, entryRowHost) {
    hist.forEach((r) => board.appendChild(tileRow(L, r.guess, r.fb)));
    if (entryRowHost) board.appendChild(entryRowHost);
    const shown = hist.length + (entryRowHost ? 1 : 0);
    if (board.classList.contains('small')) return;
    for (let i = shown; i < G.maxRounds; i++) board.appendChild(tileRow(L, null, null, 'empty'));
  }

  /** Shows the entry row and keypad for seat p and resolves with a valid guess (null if abandoned). */
  async function readGuess(p, my) {
    const rowHost = h('div', { class: 'etl-entry' });
    const entry = makeEntry(G.L, rowHost);
    render(p, rowHost, false);
    const pad = buildKeypad((k) => entry.press(k));
    colorKeypad(pad, G.history[p]);
    DP.clear(ui.padHost);
    ui.padHost.appendChild(pad);
    bindKeys(entry);
    entryRow = rowHost;
    const guess = await entry.wait();
    entryRow = null;
    if (my !== token) return null;
    setKeyHandler(null);
    DP.clear(ui.padHost);
    return guess;
  }

  async function humanTurn(p, my) {
    let guess;
    if (remote(p)) {
      DP.clear(ui.padHost);
      ui.padHost.appendChild(h('div', { class: 'dp-card dp-center dp-muted etl-thinking' }, names[p] + ' is thinking…'));
      render(me, null, false);
      const fallback = () => netBot.nextGuess();
      guess = await room.ask(seatIds[p], 'guess', viewFor(p), { fallback });
      if (my !== token) return;
      if (typeof guess !== 'string' || !E.validate(guess, G.L).ok) guess = netBot.nextGuess();
      DP.clear(ui.padHost);
    } else {
      guess = await readGuess(p, my);
      if (guess == null) return;
    }
    const res = E.applyGuess(G, guess);
    if (res.error) { DP.toast(res.error); return; }
    if (net() && p === 1) netBot.observe(guess, res.fb);
    log.add((opts.mode === 'ai' ? 'You' : names[p]) + ': ' + showEq(guess) + '  ' + fbEmoji(res.fb) + (res.solved ? '  Solved!' : ''));
    render(net() ? me : p, null, false);
    await DP.sleep(res.solved ? 900 : 500);
  }

  async function botTurn(my) {
    DP.clear(ui.padHost);
    ui.padHost.appendChild(h('div', { class: 'dp-card dp-center dp-muted etl-thinking' }, names[1] + ' is thinking…'));
    render(0, null, false);
    await DP.sleep(900 + Math.random() * 600);
    if (my !== token) return;
    const guess = bot.nextGuess();
    const res = E.applyGuess(G, guess);
    if (res.error) { log.add(names[1] + ' made an invalid guess (' + res.error + ').'); return; }
    bot.observe(guess, res.fb);
    log.add(names[1] + ': ' + showEq(guess) + '  ' + fbEmoji(res.fb) + (res.solved ? '  Solved!' : ''));
    DP.clear(ui.padHost);
    render(0, null, false);
    await DP.sleep(res.solved ? 900 : 400);
  }

  async function loop(my) {
    while (!G.over) {
      if (my !== token) return;
      const p = E.current(G);
      const roundBefore = G.round;
      if (opts.mode === 'ai' && p === 1) await botTurn(my);
      else await humanTurn(p, my);
      if (my !== token) return;
      if (!G.over && G.turnInRound === 1 && (G.solved[0] || G.solved[1])) {
        const s = G.solved[0] ? 0 : 1;
        const last = 1 - s;
        log.add((opts.mode === 'ai' && s === 0 ? 'You' : names[s]) + ' cracked it! ' + (opts.mode === 'ai' && last === 0 ? 'You get' : names[last] + ' gets') + ' one last guess to tie.');
        if (opts.mode === 'ai' && last === 0) DP.toast(names[1] + ' cracked your equation. Last chance to tie!', 3000);
      }
      if (!G.over && G.round !== roundBefore) log.add('— Round ' + G.round + ' —');
    }
    if (my !== token) return;
    finishGame();
  }

  async function finishGame() {
    setKeyHandler(null);
    DP.clear(ui.padHost);
    const viewer = opts.mode === 'ai' || net() ? me : (G.result.winner == null ? 0 : G.result.winner);
    render(viewer, null, true);
    const ai = opts.mode === 'ai';
    const r = G.result;
    log.add(names[0] + "'s equation: " + showEq(G.secrets[0]) + ' · ' + names[1] + "'s equation: " + showEq(G.secrets[1]));
    let title, text;
    if (r.winner == null) {
      title = 'Draw';
      text = r.reason === 'both' ? 'Both equations were cracked in the same round.' : 'Nobody cracked it, and both best guesses were equally close.';
    } else {
      const wn = ai && r.winner === 0 ? 'You' : names[r.winner];
      title = ai ? (r.winner === 0 ? 'You cracked it!' : names[1] + ' wins') : names[r.winner] + ' wins';
      text = r.reason === 'solved'
        ? wn + ' solved it in ' + G.history[r.winner].length + ' guesses.'
        : 'Nobody solved it in ' + G.maxRounds + ' rounds. ' + wn + ' had the closest guess (' + r.best[r.winner].g + ' green, ' + r.best[r.winner].y + ' yellow).';
    }
    log.add(title + '. ' + text);
    const html = '<p>' + DP.esc(text) + '</p><p class="dp-small">' + DP.esc(ai ? 'Your' : names[0] + "'s") + ' equation: <b class="etl-code">' + DP.esc(showEq(G.secrets[0])) + '</b><br>' +
      DP.esc(names[1]) + "'s equation: <b class=\"etl-code\">" + DP.esc(showEq(G.secrets[1])) + '</b></p>';
    const my = token;
    if (isHost()) room.push('*', 'result', { winner: r.winner, text, secrets: G.secrets.slice(), names, gameNo });
    await DP.sleep(1200);
    if (my !== token) return;
    if (net()) return showNetResult(r.winner, text, G.secrets);
    const res = { title, html, onAgain: renderSetup };
    if (ai && r.winner != null) res.win = r.winner === 0;
    DP.showResult(res);
  }

  // ---------- Network play ----------
  /** What seat i may see: both guess histories (public), its own secret only; both secrets once the game is over. */
  function viewFor(i) {
    return {
      gameNo, names, me: i,
      L: G.L, maxRounds: G.maxRounds, first: G.first, round: G.round, turnInRound: G.turnInRound,
      history: JSON.parse(JSON.stringify(G.history)), solved: G.solved.slice(), over: G.over,
      result: G.over ? JSON.parse(JSON.stringify(G.result)) : null,
      secrets: G.over ? G.secrets.slice() : G.secrets.map((x, j) => (j === i ? x : null)),
    };
  }

  function showNetResult(winner, text, secrets) {
    const html = '<p>' + DP.esc(text) + '</p><p class="dp-small">' +
      [0, 1].map((i) => DP.esc(i === me ? 'Your' : names[i] + "'s") + ' equation: <b class="etl-code">' + DP.esc(showEq(secrets[i] || '')) + '</b>').join('<br>') + '</p>';
    const again = () => { if (room.role === 'host') renderSetup(); else DP.toast('Waiting for the host to start the next game…'); };
    if (winner == null) return DP.showResult({ title: 'Draw', html, onAgain: again });
    DP.showResult({ win: winner === me, title: winner === me ? 'You win!' : names[winner] + ' wins', html, onAgain: again });
  }

  function netClient() {
    opts.mode = 'net';
    DP.clear(app.main);
    const wait = h('div', { class: 'dp-card' });
    app.main.appendChild(h('div', { class: 'dp-stack etl-play' }, wait));
    DPNet.waiting(wait, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => {
      names = v.names; me = v.me;
      G = { L: v.L, maxRounds: v.maxRounds, first: v.first, round: v.round, turnInRound: v.turnInRound,
        history: v.history, solved: v.solved, over: v.over, result: v.result, secrets: v.secrets };
      if (v.gameNo !== gameNo || !ui.status || !document.contains(ui.status)) { gameNo = v.gameNo; buildPlayScreen(); }
    };
    room.on('view', (v) => {
      apply(v);
      if (!entryRow) { DP.clear(ui.padHost); if (!G.over) ui.padHost.appendChild(h('div', { class: 'dp-card dp-center dp-muted etl-thinking' }, isMe(E.current(G)) ? 'Your turn…' : 'Waiting for ' + names[E.current(G)] + '…')); }
      render(me, entryRow, G.over);
    });
    room.on('log', (m) => { if (log && ui.status && document.contains(ui.status)) log.add(m); else pendingLogs.push(m); });
    room.on('result', (r) => { names = r.names; showNetResult(r.winner, r.text, r.secrets); });
    room.on('cancel', () => { token++; entryRow = null; setKeyHandler(null); if (G && ui.padHost) { DP.clear(ui.padHost); render(me, null, G.over); } });
    room.onAsk('secret', async (v) => {
      names = v.names; me = v.me; opts.L = v.L; pendingLogs = []; ui = {};
      const my = ++token;
      const s = await enterSecret('Your secret', my);
      if (s == null) return null;
      DP.clear(app.main);
      app.main.appendChild(h('div', { class: 'dp-card dp-center dp-muted' }, 'Secret locked in: ' + showEq(s) + '. Waiting for ' + names[0] + '…'));
      return s;
    });
    room.onAsk('guess', async (v) => {
      apply(v);
      const my = ++token;
      return readGuess(me, my);
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-equation-traffic-light', min: 2, max: 2 });
    if (!r) return renderSetup();
    room = r;
    if (room.role === 'host') {
      opts.mode = 'net';
      names = room.players.map((p) => p.name);
      seatIds = room.players.map((p) => p.id);
      me = 0;
      renderSetup();
    } else netClient();
  })();
})();
