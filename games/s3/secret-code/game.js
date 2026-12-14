(function () {
  'use strict';
  const { h } = DP;
  const E = window.SecretCodeEngine;

  const RULES = `
<p><strong>Goal:</strong> crack the secret 4-card code before the other players do. Each round, the first player to buzz in with the correct code is <strong>safe</strong>. After 3 rounds, the one player who never got safe is <strong>eliminated</strong>. Get safe in any round and you win.</p>
<h3>Setup</h3>
<ul>
<li>4 players: You and 3 bots.</li>
<li><strong>Multiplayer:</strong> 2–4 people can play on their own devices (Host game / Join with code). Bots fill any empty seats. Everybody races on the same clues; the host's device is the referee. A player who gets safe watches the remaining rounds.</li>
<li>26 cards are laid out face up. Each card has a <strong>number</strong> (1–26), a <strong>letter</strong> (A–Z, scrambled so letters don't match numbers), a <strong>shape</strong> (● circle, ▲ triangle, ■ square, ★ star) and a <strong>colour</strong> (red, blue, green, yellow).</li>
<li>Each round uses a fresh layout and a fresh set of 5–6 clues.</li>
</ul>
<h3>The code</h3>
<ul>
<li>The code is a set of 4 different cards, always read from <strong>lowest number to highest</strong>. "1st card" means the lowest-numbered card in your set, "4th card" the highest.</li>
<li>The code must satisfy <strong>every</strong> clue. Exactly one set of 4 cards does.</li>
</ul>
<h3>A round</h3>
<ul>
<li>Everyone works on the same clues at the same time. The round clock runs until someone buzzes in correctly.</li>
<li>Tap cards to choose 4 of them (they sort themselves into 1st–4th), then press <strong>Buzz in</strong>.</li>
<li>Correct: you are safe and the round ends. Wrong: you hear only "wrong" and are locked out for 15 seconds.</li>
<li>Bots think at their own speed and can buzz in wrong too. Their attempts are announced in the log.</li>
<li>When a bot gets the code, it's safe and leaves. The answer is revealed and the next round starts with the remaining players.</li>
</ul>
<h3>End</h3>
<ul>
<li>Rounds 1–3 each save one player. After round 3, the last player left is eliminated.</li>
<li>You win if you get safe in any round. You lose if you're the one left after round 3.</li>
</ul>
<h3>Controls</h3>
<ul>
<li><strong>Cross-out mode:</strong> tap cards to grey them out as notes. This doesn't affect your answer.</li>
<li>Tap a clue to tick it off as a note to yourself.</li>
<li>Keyboard: type a card's <strong>letter</strong> to toggle it, <strong>Backspace</strong> removes your last pick, and <strong>Enter</strong> buzzes in.</li>
</ul>
<h3>House rules</h3>
<ul>
<li>The show's exact clues aren't public, so clues are generated from a fixed pool: colours and shapes at a position, counts, sums, number ranges, odd/even, vowels, letter order and so on. Every puzzle has exactly one answer, and every clue is needed to reach it.</li>
<li>The 15-second lockout after a wrong buzz, the 4-player table, and the bot speed settings (Relaxed, Normal, Sharp) are house rules.</li>
<li>The round clock pauses while a dialog (such as these rules) is open.</li>
</ul>`;

  const app = DP.mount({ id: 's3-secret-code', rules: RULES });

  let S = null;          // current game state
  let ticker = null;
  let keyHandler = null;

  // ---------- Network play ----------
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room when mode === 'net'
  let me = 0;            // seat index shown on this screen (net only; the host is seat 0)
  let gameNo = 0;
  const isHost = () => mode === 'net' && room.role === 'host';
  const isClient = () => mode === 'net' && room.role === 'client';

  function stopTicker() { if (ticker) { clearInterval(ticker); ticker = null; } }

  // ---------- Setup screen ----------
  function start() {
    stopTicker();
    DP.clear(app.main);
    let difficulty = 'normal';
    const diffBtns = {};
    const row = h('div', { class: 'dp-row sc-diff' },
      Object.keys(E.DIFFICULTY).map((k) => (diffBtns[k] = h('button', {
        class: 'dp-btn' + (k === difficulty ? ' primary' : ''),
        onclick: () => { difficulty = k; Object.keys(diffBtns).forEach((j) => diffBtns[j].classList.toggle('primary', j === k)); },
      }, E.DIFFICULTY[k].label))));
    app.main.appendChild(h('div', { class: 'dp-stack' },
      h('div', { class: 'dp-card dp-stack' },
        h('h2', null, 'Secret Code'),
        h('p', { class: 'dp-muted' }, 'Four players race to find the one 4-card code that fits every clue. Each round, the first correct buzz is safe. Whoever is left after 3 rounds is out.'),
        isHost() ? h('p', null, 'Room ' + room.code + ': ' + room.players.slice(0, 4).map((p) => p.name).join(', ') +
          (room.players.length < 4 ? ' + ' + (4 - room.players.length) + ' bot' + (room.players.length === 3 ? '' : 's') : '') + '.') : null,
        h('div', null, h('strong', null, 'Bot speed')),
        row,
        h('button', { class: 'dp-btn primary block', onclick: () => newGame(difficulty) }, 'Start game'))));
  }

  function newGame(difficulty) {
    if (mode === 'net') return netNewGame(difficulty);
    S = {
      difficulty,
      bots: E.makeBots(DP.botNames(3)),
      round: 0,
      log: null,
    };
    nextRound();
  }

  // ---------- Round ----------
  function nextRound() {
    stopTicker();
    S.round++;
    DP.clear(app.main);
    app.main.appendChild(h('div', { class: 'dp-card dp-center sc-loading' }, 'Shuffling cards and writing clues…'));
    setTimeout(() => {
      S.puzzle = E.generatePuzzle(Math.random);
      S.picks = [];
      S.crossed = new Set();
      S.ticked = new Set();
      S.crossMode = false;
      S.elapsed = 0;
      S.lockUntil = 0;
      S.over = false;
      S.busy = false;
      S.revealed = false;
      S.phase = 'play';
      if (S.net) S.seats.forEach((st) => { st.lockUntil = 0; });
      S.plans = E.planBots(S.bots, S.puzzle, S.difficulty);
      S.queue = [];
      S.plans.forEach((p) => p.events.forEach((ev) => S.queue.push({ bot: p.bot, t: ev.t, kind: ev.kind })));
      S.queue.sort((a, b) => a.t - b.t);
      render();
      if (S.net) {
        const active = S.seats.filter((st) => !st.safe).map((st) => st.name);
        addLog('Round ' + S.round + ' of ' + E.ROUNDS + ': ' + active.join(', ') + ' are still in. ' + S.puzzle.clues.length + ' clues. Go!');
      } else {
        const active = S.bots.filter((b) => !b.safe).map((b) => b.name);
        addLog('Round ' + S.round + ' of ' + E.ROUNDS + ': You, ' + active.join(', ') + ' are still in. ' + S.puzzle.clues.length + ' clues. Go!');
      }
      let last = performance.now();
      let lastClock = 0;
      ticker = setInterval(() => {
        const now = performance.now();
        const dt = (now - last) / 1000; last = now;
        if (S.over || S.busy) return;
        if (!S.net && document.querySelector('.dp-modal-backdrop')) return; // paused while a dialog is open (local only: a race can't pause)
        S.elapsed += Math.min(dt, 1);
        updateStatus();
        if (S.net && S.elapsed - lastClock >= 1) { lastClock = S.elapsed; room.push('*', 'clock', { game: S.game, round: S.round, elapsed: S.elapsed }); }
        processBots();
      }, 200);
    }, 30);
  }

  const fmt = (sec) => { const s = Math.floor(sec); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  function cardEl(i, onclick) {
    const c = S.puzzle.deck[i];
    return h('button', {
      class: 'sc-card sc-' + c.color,
      'aria-label': c.n + ' ' + c.letter + ' ' + c.color + ' ' + c.shape,
      onclick,
    },
      h('span', { class: 'sc-num' }, String(c.n)),
      h('span', { class: 'sc-glyph', 'aria-hidden': 'true' }, E.SHAPE_GLYPH[c.shape]),
      h('span', { class: 'sc-letter' }, c.letter));
  }

  function render() {
    DP.clear(app.main);
    const ui = S.ui = {};
    ui.roundPill = h('span', { class: 'dp-pill accent' }, 'Round ' + S.round + '/' + E.ROUNDS);
    ui.clock = h('span', { class: 'dp-pill' }, '⏱ 0:00');
    ui.lock = h('span', { class: 'dp-pill bad dp-hidden' }, '');
    ui.players = h('span', { class: 'dp-pill' + (S.net ? ' dp-hidden' : '') }, '');
    const status = h('div', { class: 'dp-status' }, ui.roundPill, ui.clock, ui.lock, ui.players);
    ui.seats = S.net ? h('div', { class: 'sc-seats' }) : null;
    ui.banner = S.net ? h('div', { class: 'sc-banner dp-hidden' }) : null;
    ui.seatSig = '';

    ui.clues = h('ol', { class: 'sc-clues' });
    S.puzzle.clues.forEach((cl) => {
      const li = h('li', { class: 'sc-clue', tabindex: '0', role: 'button', 'aria-pressed': 'false' }, cl.text);
      const toggle = () => {
        if (S.ticked.has(cl.id)) S.ticked.delete(cl.id); else S.ticked.add(cl.id);
        li.classList.toggle('ticked', S.ticked.has(cl.id));
        li.setAttribute('aria-pressed', String(S.ticked.has(cl.id)));
      };
      li.addEventListener('click', toggle);
      li.addEventListener('keydown', (e) => { if (e.key === ' ') { e.preventDefault(); toggle(); } });
      ui.clues.appendChild(li);
    });
    const clueCard = h('div', { class: 'dp-card sc-cluecard' }, h('div', { class: 'sc-head' }, 'Clues'), ui.clues);

    ui.slots = h('div', { class: 'sc-slots' });
    ui.grid = h('div', { class: 'sc-grid' });
    ui.cards = S.puzzle.deck.map((_, i) => {
      const el = cardEl(i, () => onCard(i));
      ui.grid.appendChild(el);
      return el;
    });

    ui.clear = h('button', { class: 'dp-btn', onclick: () => { S.picks = []; refresh(); } }, 'Clear');
    ui.cross = h('button', { class: 'dp-btn', 'aria-pressed': 'false', onclick: () => { S.crossMode = !S.crossMode; refresh(); } }, '✏️ Cross out');
    ui.buzz = h('button', { class: 'dp-btn primary sc-buzz', onclick: buzz }, '🔔 Buzz in');
    const actions = h('div', { class: 'dp-row sc-actions' }, ui.clear, ui.cross, ui.buzz);

    const logWrap = h('div');
    S.log = DP.log(logWrap);
    if (S.history) S.history.forEach((m) => S.log.add(m));

    app.main.appendChild(h('div', { class: 'dp-stack' }, status, ui.seats, ui.banner, clueCard, ui.slots, actions, ui.grid, logWrap));
    bindKeys();
    refresh();
    updateStatus();
    if (S.revealed) revealSolution();
    pushViews();
  }

  function addLog(msg) {
    S.history = S.history || [];
    S.history.push(msg);
    if (S.history.length > 60) S.history.shift();
    if (S.log) S.log.add(msg);
    if (isHost()) room.push('*', 'log', msg);
  }

  function refresh() {
    const ui = S.ui;
    const sorted = S.picks.slice().sort((a, b) => a - b);
    DP.clear(ui.slots);
    for (let k = 0; k < 4; k++) {
      const i = sorted[k];
      ui.slots.appendChild(h('div', { class: 'sc-slot' },
        h('small', null, E.ORD_SHORT[k]),
        i == null ? h('div', { class: 'sc-empty' }, '?') : cardEl(i, () => onCard(i, true))));
    }
    ui.cards.forEach((el, i) => {
      el.classList.toggle('picked', S.picks.includes(i));
      el.classList.toggle('crossed', S.crossed.has(i));
    });
    ui.cross.classList.toggle('primary', S.crossMode);
    ui.cross.setAttribute('aria-pressed', String(S.crossMode));
    ui.grid.classList.toggle('crossmode', S.crossMode);
    const locked = S.lockUntil > S.elapsed;
    ui.buzz.disabled = S.over || S.picks.length !== 4 || locked || mySafe() || !!S.busy;
    ui.clear.disabled = S.over || S.picks.length === 0;
    if (S.net) ui.buzz.textContent = mySafe() ? '✅ You are safe' : S.busy && !S.over ? 'Checking…' : '🔔 Buzz in';
  }
  const mySafe = () => !!(S && S.net && S.seats[me] && S.seats[me].safe);

  function updateStatus() {
    const ui = S.ui;
    if (!ui) return;
    ui.clock.textContent = '⏱ ' + fmt(S.elapsed);
    const locked = S.lockUntil > S.elapsed;
    ui.lock.classList.toggle('dp-hidden', !locked);
    if (locked) ui.lock.textContent = '🔒 ' + Math.ceil(S.lockUntil - S.elapsed) + 's';
    const wasDisabled = ui.buzz.disabled;
    const shouldDisable = S.over || S.picks.length !== 4 || locked || mySafe() || !!S.busy;
    if (wasDisabled !== shouldDisable) ui.buzz.disabled = shouldDisable;
    if (S.net) { updateSeats(); return; }
    const safe = S.bots.filter((b) => b.safe).map((b) => b.name);
    ui.players.textContent = safe.length ? '✅ Safe: ' + safe.join(', ') : 'Nobody safe yet';
  }

  /** Net: one pill per seat (you marked), plus a banner for spectators / between rounds. */
  function updateSeats() {
    const ui = S.ui;
    const banner = mySafe() ? 'You are safe (round ' + S.seats[me].safeRound + '). Watching the others race…'
      : S.phase === 'between' ? 'Round over. The next round starts in a few seconds…'
        : S.phase === 'done' ? 'Game over.' : '';
    const online = (st) => (isHost() ? !st.id || room.isOnline(st.id) : st.online !== false);
    const sig = JSON.stringify([S.seats.map((st) => [st.name, st.safe, online(st)]), me, banner]);
    if (sig === ui.seatSig) return;
    ui.seatSig = sig;
    DP.clear(ui.seats);
    S.seats.forEach((st, i) => ui.seats.appendChild(h('span', { class: 'dp-pill' + (i === me ? ' accent' : '') + (st.safe ? ' good' : '') + (online(st) ? '' : ' bad') },
      (st.safe ? '✅ ' : st.bot ? '🤖 ' : '👤 ') + st.name + (i === me ? ' (you)' : ''))));
    ui.banner.textContent = banner;
    ui.banner.classList.toggle('dp-hidden', !banner);
  }

  function onCard(i, fromSlot) {
    if (S.over || (mySafe() && !S.crossMode)) return;
    if (S.crossMode && !fromSlot) {
      if (S.crossed.has(i)) S.crossed.delete(i); else S.crossed.add(i);
      refresh();
      return;
    }
    const at = S.picks.indexOf(i);
    if (at >= 0) S.picks.splice(at, 1);
    else if (S.picks.length < 4) S.picks.push(i);
    else DP.toast('You already have 4 cards. Tap one to remove it.');
    refresh();
  }

  function bindKeys() {
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = (e) => {
      if (!S || !S.ui || S.over || S.busy) return;
      if (document.querySelector('.dp-modal-backdrop')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === 'Enter') {
        if (t && t.tagName === 'BUTTON') return; // let the focused button handle Enter
        e.preventDefault(); buzz(); return;
      }
      if (e.key === 'Backspace') { e.preventDefault(); S.picks.pop(); refresh(); return; }
      if (/^[a-zA-Z]$/.test(e.key)) {
        const L = e.key.toUpperCase();
        const i = S.puzzle.deck.findIndex((c) => c.letter === L);
        if (i >= 0) { const was = S.crossMode; S.crossMode = false; onCard(i); S.crossMode = was; refresh(); }
      }
    };
    document.addEventListener('keydown', keyHandler);
  }

  const codeStr = (idx) => idx.slice().sort((a, b) => a - b).map((i) => {
    const c = S.puzzle.deck[i];
    return c.n + c.letter;
  }).join(' · ');

  // ---------- Buzzing ----------
  async function buzz() {
    if (S.over || S.busy) return;
    if (mySafe()) { DP.toast('You are already safe.'); return; }
    if (S.picks.length !== 4) { DP.toast('Pick exactly 4 cards first.'); return; }
    if (S.lockUntil > S.elapsed) { DP.toast('Locked out for ' + Math.ceil(S.lockUntil - S.elapsed) + 's.'); return; }
    if (isClient()) return clientBuzz();
    if (S.net) return judge(0, S.picks.slice());
    const res = E.checkGuess(S.puzzle, S.picks);
    if (res.ok) {
      S.over = true;
      stopTicker();
      addLog('🔔 You buzz in: ' + codeStr(S.picks) + '. Correct! You are safe.');
      revealSolution();
      refresh();
      await DP.sleep(900);
      finishWin();
    } else {
      S.lockUntil = S.elapsed + E.LOCKOUT;
      addLog('🔔 You buzz in: ' + codeStr(S.picks) + '. Wrong! Locked out ' + E.LOCKOUT + 's.');
      DP.toast('❌ Wrong code. Locked out ' + E.LOCKOUT + 's.');
      refresh();
      updateStatus();
    }
  }

  async function processBots() {
    while (!S.over && S.queue.length && S.queue[0].t <= S.elapsed) {
      const ev = S.queue.shift();
      if (ev.bot.safe) continue;
      if (ev.kind === 'wrong') {
        const guess = E.nearMiss(S.puzzle);
        addLog('🔔 ' + ev.bot.name + ' buzzes in: ' + codeStr(guess) + '. Wrong! Locked out ' + E.LOCKOUT + 's.');
        DP.toast(ev.bot.name + ' buzzed in… wrong!');
      } else if (S.net) {
        await netSafe(ev.bot.seat);
        return;
      } else {
        S.over = true;
        S.busy = true;
        stopTicker();
        ev.bot.safe = true;
        addLog('🔔 ' + ev.bot.name + ' buzzes in at ' + fmt(S.elapsed) + '…');
        DP.toast(ev.bot.name + ' buzzes in…');
        await DP.sleep(1200);
        addLog('✅ Correct! ' + ev.bot.name + ' is safe. The code was ' + codeStr(S.puzzle.solution) + '.');
        revealSolution();
        refresh();
        updateStatus();
        await DP.sleep(800);
        await afterBotWin(ev.bot);
      }
    }
  }

  function revealSolution() {
    // Only now does the answer touch the DOM (and, in net play, only now is it sent to clients).
    S.revealed = true;
    if (S.puzzle.solution && S.ui) S.puzzle.solution.forEach((i) => S.ui.cards[i].classList.add('solution'));
  }

  async function afterBotWin(bot) {
    if (S.round >= E.ROUNDS) {
      addLog('💀 Round ' + E.ROUNDS + ' is over and you never got safe. You are eliminated.');
      await DP.sleep(600);
      DP.showResult({
        win: false,
        title: 'Eliminated',
        text: 'All three safe spots went to ' + S.bots.map((b) => b.name).join(', ') + '. The last code was ' + codeStr(S.puzzle.solution) + '.',
        onAgain: start,
      });
      return;
    }
    await DP.modal({
      title: bot.name + ' is safe',
      html: '<p>The code was <strong>' + DP.esc(codeStr(S.puzzle.solution)) + '</strong>.</p><p>' +
        (E.ROUNDS - S.round) + ' round' + (E.ROUNDS - S.round === 1 ? '' : 's') + ' left. Get safe before the last one ends!</p>',
      buttons: [{ label: 'Next round', value: true, primary: true }],
      dismissable: false,
    });
    nextRound();
  }

  function finishWin() {
    // Quickly settle who would have gone out among the remaining bots (skill-weighted).
    const left = S.bots.filter((b) => !b.safe);
    let out = '';
    if (left.length) {
      const weights = left.map((b) => b.skill);
      let r = Math.random() * weights.reduce((a, b) => a + b, 0);
      let loser = left[0];
      for (let k = 0; k < left.length; k++) { r -= weights[k]; if (r <= 0) { loser = left[k]; break; } }
      out = left.length > 1 ? ' The remaining rounds play out without you, and ' + loser.name + ' ends up eliminated.' : ' ' + loser.name + ' is the one left out and is eliminated.';
    }
    DP.showResult({
      win: true,
      title: 'Safe!',
      text: 'You cracked round ' + S.round + "'s code in " + fmt(S.elapsed) + '.' + out,
      onAgain: start,
    });
  }


  // =====================================================================
  // Network play. The host runs the clock, the bots and the referee; clients get the same
  // public board (deck + clue texts) and send buzzes. The solution leaves the host only after
  // the round is over.
  // =====================================================================
  function netNewGame(difficulty) {
    stopTicker();
    const humans = room.players.slice(0, 4);
    const seats = humans.map((p) => ({ name: p.name, id: p.id, bot: null, safe: false, safeRound: 0, lockUntil: 0 }));
    const bots = E.makeBots(DP.botNames(4 - seats.length));
    bots.forEach((b) => { b.seat = seats.length; seats.push({ name: b.name, id: null, bot: b, safe: false, safeRound: 0, lockUntil: 0 }); });
    me = 0;
    S = { difficulty, bots, seats, net: true, game: ++gameNo, round: 0, log: null, history: [] };
    nextRound();
  }

  /** Redacted snapshot for one seat: public board, public seat list, only this seat's own lockout. */
  function viewFor(i) {
    return {
      game: S.game, round: S.round, me: i, phase: S.phase || 'play', over: !!S.over,
      elapsed: S.elapsed || 0,
      lockUntil: S.seats[i].lockUntil || 0,
      seats: S.seats.map((st) => ({ name: st.name, bot: !!st.bot, safe: st.safe, safeRound: st.safeRound, online: st.id && st.id !== 'host' ? room.isOnline(st.id) : true })),
      deck: S.puzzle ? S.puzzle.deck.map((c) => ({ n: c.n, letter: c.letter, shape: c.shape, color: c.color })) : [],
      clues: S.puzzle ? S.puzzle.clues.map((c) => ({ id: c.id, text: c.text })) : [],
      solution: S.revealed ? S.puzzle.solution.slice() : null, // never before the round is decided
    };
  }

  function pushViews() {
    if (!isHost() || !S || !S.puzzle) return;
    S.seats.forEach((st, i) => { if (i > 0 && st.id) room.push(st.id, 'view', viewFor(i)); });
  }

  /** Host referee: seat i buzzes with picks. */
  function judge(i, picks) {
    const st = S.seats[i];
    const reply = (r) => { if (i > 0 && st.id) room.push(st.id, 'buzzResult', Object.assign({ game: S.game, round: S.round }, r)); };
    if (S.over || S.busy || st.safe || st.bot) return reply({ msg: S.over ? 'Too late, the round is over.' : 'You cannot buzz now.' });
    if (st.lockUntil > S.elapsed) return reply({ msg: 'Locked out for ' + Math.ceil(st.lockUntil - S.elapsed) + 's.', lockUntil: st.lockUntil });
    const res = E.checkGuess(S.puzzle, picks);
    if (res.invalid) return reply({ msg: 'Pick exactly 4 different cards.' });
    if (res.ok) { reply({ ok: true }); netSafe(i); return; }
    st.lockUntil = S.elapsed + E.LOCKOUT;
    if (i === 0) {
      S.lockUntil = st.lockUntil;
      DP.toast('❌ Wrong code. Locked out ' + E.LOCKOUT + 's.');
    } else {
      DP.toast(st.name + ' buzzed in… wrong!');
    }
    reply({ ok: false, lockUntil: st.lockUntil });
    // Human guesses stay private: only the fact that the buzz was wrong is announced.
    addLog('🔔 ' + st.name + ' buzzes in… Wrong! Locked out ' + E.LOCKOUT + 's.');
    refresh();
    updateStatus();
    pushViews();
  }

  async function netSafe(i) {
    const st = S.seats[i];
    S.over = true;
    S.busy = true;
    stopTicker();
    st.safe = true;
    st.safeRound = S.round;
    if (st.bot) st.bot.safe = true;
    addLog('🔔 ' + st.name + ' buzzes in at ' + fmt(S.elapsed) + '…');
    if (i !== 0) DP.toast(st.name + ' buzzes in…');
    refresh();
    pushViews();
    await DP.sleep(1200);
    addLog('✅ Correct! ' + st.name + ' is safe. The code was ' + codeStr(S.puzzle.solution) + '.');
    revealSolution();
    refresh();
    updateStatus();
    pushViews();
    await DP.sleep(800);
    const humansLeft = S.seats.some((x) => !x.safe && !x.bot);
    if (S.round >= E.ROUNDS || !humansLeft) return netFinish();
    S.phase = 'between';
    updateStatus();
    pushViews();
    await DP.sleep(5000);
    nextRound();
  }

  function netFinish() {
    const left = S.seats.map((x, i) => i).filter((i) => !S.seats[i].safe);
    let elim = left[0];
    if (left.length > 1) {
      // Only bots are left: settle who goes out (slower bots more likely), as in the local game.
      const weights = left.map((i) => (S.seats[i].bot ? S.seats[i].bot.skill : 1));
      let r = Math.random() * weights.reduce((a, b) => a + b, 0);
      for (let k = 0; k < left.length; k++) { r -= weights[k]; if (r <= 0) { elim = left[k]; break; } }
    }
    S.phase = 'done';
    updateStatus();
    pushViews();
    const res = {
      game: S.game, elim, early: left.length > 1, round: S.round,
      seats: S.seats.map((x) => ({ name: x.name, safeRound: x.safeRound })),
      code: codeStr(S.puzzle.solution),
    };
    addLog('💀 ' + S.seats[elim].name + ' is eliminated.');
    room.push('*', 'result', res);
    showNetResult(res);
  }

  function showNetResult(r) {
    const mine = r.seats[me];
    const order = r.seats.map((x, i) => ({ x, i })).filter((o) => o.x.safeRound).sort((a, b) => a.x.safeRound - b.x.safeRound)
      .map((o) => 'Round ' + o.x.safeRound + ': ' + o.x.name + (o.i === me ? ' (you)' : '')).join('; ');
    const tail = ' Safe: ' + (order || 'nobody') + '. Eliminated: ' + r.seats[r.elim].name + (r.elim === me ? ' (you)' : '') +
      (r.early ? ' (the remaining rounds played out among the bots)' : '') + '.';
    const win = r.elim !== me;
    if (S) S.resultShown = r.game;
    DP.showResult({
      win,
      title: win ? 'Safe!' : 'Eliminated',
      text: (win ? 'You got safe in round ' + mine.safeRound + '.' : 'You never got safe. The last code was ' + r.code + '.') + tail,
      onAgain: netAgain,
    });
  }

  function netAgain() {
    if (room.role === 'host') newGame(S ? S.difficulty : 'normal');
    else DP.toast('Waiting for ' + room.hostName + ' to start the next game…');
  }

  function clientBuzz() {
    S.busy = true;
    const token = S.buzzToken = (S.buzzToken || 0) + 1;
    room.send('buzz', { game: S.game, round: S.round, picks: S.picks.slice() });
    refresh();
    // If the reply is lost (reconnect), don't keep the button stuck.
    setTimeout(() => { if (S && S.buzzToken === token && S.busy && !S.over) { S.busy = false; refresh(); } }, 6000);
  }

  function onRemoteBuzz(fromId, d) {
    if (!S || !S.net || !S.puzzle || !d) return;
    const i = S.seats.findIndex((st) => st.id === fromId);
    if (i <= 0) return;
    if (d.game !== S.game || d.round !== S.round) { room.push(fromId, 'buzzResult', { game: d.game, round: d.round, msg: 'Too late, the round is over.' }); return; }
    judge(i, Array.isArray(d.picks) ? d.picks.map(Number) : []);
  }

  function startClientTicker() {
    stopTicker();
    let last = performance.now();
    ticker = setInterval(() => {
      const now = performance.now();
      const dt = (now - last) / 1000; last = now;
      if (!S || S.over || S.phase !== 'play') return;
      S.elapsed += Math.min(dt, 1);
      updateStatus();
    }, 200);
  }

  function netClient() {
    mode = 'net';
    DP.clear(app.main);
    app.main.appendChild(h('div', { class: 'dp-card dp-center sc-loading' }, 'Connected to ' + room.hostName + '. Waiting for the host to start…'));
    room.on('view', (v) => {
      const fresh = !S || S.game !== v.game || S.round !== v.round;
      if (S && S.game !== v.game) {
        // Host started a new game: close our old result dialog.
        if (S.resultShown) document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
        S = null;
      }
      if (!S) S = { net: true, history: [], log: null };
      me = v.me;
      Object.assign(S, { game: v.game, round: v.round, phase: v.phase, over: v.over, seats: v.seats, elapsed: v.elapsed, lockUntil: v.lockUntil });
      if (fresh) {
        S.puzzle = { deck: v.deck, clues: v.clues, solution: v.solution };
        S.picks = []; S.crossed = new Set(); S.ticked = new Set(); S.crossMode = false; S.busy = false; S.revealed = false;
        render();
        startClientTicker();
      } else {
        S.puzzle.solution = v.solution;
        if (S.over) S.busy = false;
        refresh();
        updateStatus();
      }
      if (v.solution) revealSolution();
    });
    room.on('clock', (c) => {
      if (!S || c.game !== S.game || c.round !== S.round || S.over) return;
      S.elapsed = c.elapsed;
      if (S.ui) updateStatus();
    });
    room.on('log', (m) => { if (!S) S = { net: true, history: [], log: null }; addLog(m); });
    room.on('buzzResult', (r) => {
      if (!S || !S.busy || r.game !== S.game || r.round !== S.round) return;
      S.busy = false;
      if (r.ok === false && r.lockUntil) { S.lockUntil = r.lockUntil; DP.toast('❌ Wrong code. Locked out ' + E.LOCKOUT + 's.'); }
      else if (r.ok) DP.toast('✅ Correct!');
      else if (r.msg) DP.toast(r.msg);
      if (r.lockUntil) S.lockUntil = r.lockUntil;
      refresh();
      updateStatus();
    });
    room.on('result', (r) => { if (S && S.resultShown === r.game) return; stopTicker(); showNetResult(r); });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-secret-code', min: 2, max: 4 });
    if (!r) return start(); // unchanged single-device game
    room = r;
    mode = 'net';
    if (room.role === 'host') {
      room.on('buzz', onRemoteBuzz);
      room.onPeer(() => { if (S && S.ui && S.net) { updateStatus(); pushViews(); } });
      start(); // host picks bot speed, then starts
    } else netClient();
  })();
})();
