(function () {
  'use strict';
  const { h } = DP;
  const E = window.BigSmallEngine;

  const RULES = `
<p><strong>Goal:</strong> finish with more chips than your opponent. Read the dealer's card, work out the odds from the cards your opponent has already shown, and bet on whether their hidden card is <strong>Big</strong> or <strong>Small</strong>.</p>
<h3>Setup</h3>
<ul>
  <li>Two players. Each has <strong>20 chips</strong> and a personal deck of ten cards numbered <strong>1 to 10</strong>, shuffled face down.</li>
  <li>The dealer has a separate 1 to 10 deck, also shuffled.</li>
  <li>The game lasts <strong>10 rounds</strong>. Each round one player is the <strong>Drawer</strong> and the other is the <strong>Predictor</strong>. The roles swap every round, so each player draws 5 times.</li>
</ul>
<h3>Each round</h3>
<ol>
  <li><strong>Dealer card:</strong> the dealer flips one card face up.</li>
  <li><strong>Draw:</strong> the Drawer draws the top card of their own deck face down. The Predictor never sees it, but the Drawer may look at it.</li>
  <li><strong>Bet:</strong> the Predictor bets <strong>1 to 5 chips</strong> on <strong>Big</strong> (higher than the dealer's card) or <strong>Small</strong> (lower).</li>
  <li><strong>Respond:</strong> the Drawer, who knows the card, either <strong>accepts</strong> the bet or <strong>raises</strong>, doubling the stake.</li>
  <li><strong>Call or fold:</strong> after a raise, the Predictor either <strong>calls</strong> and plays for the doubled stake, or <strong>folds</strong> and pays the original bet to the Drawer. On a fold the card is discarded <em>face down</em>, so it stays secret.</li>
  <li><strong>Reveal:</strong> otherwise the card is flipped. A correct prediction wins the stake from the Drawer. A wrong one pays the stake to the Drawer. If the card <strong>equals</strong> the dealer's card, the round is a push and no chips move.</li>
</ol>
<h3>Deduction</h3>
<p>Every revealed card is public. The tracker shows which of each player's numbers are still unaccounted for, and the odds line shows how many of those are Big, Small or equal for the current dealer card. Folded cards stay hidden, so they still count as "unknown".</p>
<h3>End of the game</h3>
<ul>
  <li>The game ends after 10 rounds, or as soon as a player has no chips left.</li>
  <li>Most chips wins. If chips are tied, the player with more correct predictions wins. If that is also tied, the game is a draw.</li>
</ul>
<h3>House rules</h3>
<p>The show only describes the core: a face-up dealer card, a face-down card from the player's own deck, and a chip bet on Big or Small. To make this a playable 1-on-1 game, these details were added:</p>
<ul>
  <li>Starting stacks of 20 chips, a 1 to 5 chip bet limit, and 10 alternating rounds.</li>
  <li>The Drawer's raise and the Predictor's call/fold, so the Drawer also has a decision to make and can bluff.</li>
  <li>A tie with the dealer card is a push.</li>
  <li>Bets and raises are capped so nobody can lose more chips than they hold.</li>
</ul>
<h3>Modes and controls</h3>
<ul>
  <li><strong>vs AI:</strong> you play against a bot that counts cards, sizes its bets by the odds, and sometimes bluffs. Its hidden card is never shown until the reveal.</li>
  <li><strong>Pass and play:</strong> two people share one device. When the Drawer has to decide, hand them the device and they tap to peek at their card.</li>
  <li>Keyboard: <kbd>B</kbd> Big, <kbd>S</kbd> Small, <kbd>←</kbd>/<kbd>→</kbd> or <kbd>1</kbd> to <kbd>5</kbd> set the bet, <kbd>A</kbd> accept, <kbd>R</kbd> raise, <kbd>C</kbd> call, <kbd>F</kbd> fold, <kbd>Enter</kbd> continue.</li>
</ul>`;

  const app = DP.mount({ id: 's2-big-small', rules: RULES });

  let s = null;          // engine state
  let mode = 'ai';       // 'ai' | 'pnp' | 'net'
  let room = null;       // DPNet room when mode === 'net'
  let seatIds = [null, null]; // net: DPNet player id per seat ('host' = this device on the host)
  let me = 0;            // seat index of the person looking at this screen
  const remote = (i) => mode === 'net' && room.role === 'host' && seatIds[i] !== 'host';
  let names = ['You', 'Bot'];
  let isHuman = [true, false];
  let model = null;      // bot's model of the human
  let log = null;
  let token = 0;         // bumps on restart to cancel stale async loops
  let pending = null;    // { kind, resolve }
  let betAmt = 2;
  let peeked = false;    // pass-and-play: drawer revealed their card on screen
  const els = {};

  const sideLabel = (side) => (side === 'big' ? 'Big ▲' : 'Small ▼');

  // ---------- Start screen ----------
  function start() {
    token++;
    pending = null;
    DP.clear(app.main);
    app.main.appendChild(h('div', { class: 'bs-modes' },
      h('h2', null, 'Big Small'),
      h('p', { class: 'dp-muted' }, 'Bet whether a hidden card beats the dealer. Ten rounds, roles alternate.'),
      h('button', { class: 'dp-btn primary block', onclick: () => newGame('ai') }, 'Play vs AI'),
      h('button', { class: 'dp-btn block', onclick: () => newGame('pnp') }, 'Pass and play (2 players)'),
      h('button', { class: 'dp-btn ghost block', onclick: () => app.showRules() }, 'How to play')));
  }

  function newGame(m) {
    mode = m;
    token++;
    const my = token;
    if (mode === 'ai') { names = ['You', DP.botNames(1)[0]]; isHuman = [true, false]; }
    else if (mode === 'net') { names = room.players.map((p) => p.name); seatIds = room.players.map((p) => p.id); isHuman = [true, true]; me = 0; }
    else { names = ['Player 1', 'Player 2']; isHuman = [true, true]; }
    model = E.newModel();
    s = E.createGame({ names, firstDrawer: Math.random() < 0.5 ? 0 : 1 });
    buildLayout();
    log.add('New game: ' + names[0] + ' vs ' + names[1] + '. 20 chips each.');
    loop(my);
  }

  function restart() { if (s) newGame(mode); else start(); }

  // ---------- Layout ----------
  function buildLayout() {
    DP.clear(app.main);
    els.status = h('div', { class: 'dp-status dp-row' });
    els.table = h('div', { class: 'bs-table' });
    els.trackers = h('div', { class: 'bs-trackers' });
    els.controls = h('div', { class: 'bs-controls' });
    const wrap = h('div', { class: 'bs-wrap' }, els.status, els.table, els.controls, els.trackers);
    app.main.appendChild(wrap);
    log = DP.log(wrap);
    if (mode === 'net' && room.role === 'host') { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  function pill(text, cls) { return h('span', { class: 'dp-pill' + (cls ? ' ' + cls : '') }, text); }

  function render() {
    if (!s) return;
    const d = s.drawer, p = 1 - d;
    // status
    DP.clear(els.status);
    els.status.appendChild(pill('Round ' + Math.max(1, s.round) + '/' + s.cfg.rounds));
    [0, 1].forEach((i) => {
      els.status.appendChild(pill(names[i] + ': ' + s.chips[i] + ' 🪙', s.phase !== 'over' && s.phase !== 'idle' && i === p ? 'bs-pill-turn' : ''));
    });

    // table
    DP.clear(els.table);
    const dealerFace = s.dealerCard != null ? h('div', { class: 'dp-cardface' }, String(s.dealerCard)) : h('div', { class: 'dp-cardface back' }, '?');
    let drawerFace;
    const res = s.phase === 'reveal' ? s.last : null;
    if (res && !res.folded) drawerFace = h('div', { class: 'dp-cardface bs-flip' }, String(res.card));
    else if (res && res.folded) drawerFace = h('div', { class: 'dp-cardface back', 'aria-label': 'Folded, face down' }, '?');
    else if (s.card != null && canSeeCard()) drawerFace = h('div', { class: 'dp-cardface red', 'aria-label': 'Your secret card' }, String(s.card));
    else drawerFace = h('div', { class: 'dp-cardface back', 'aria-label': 'Hidden card' }, '?');
    els.table.appendChild(h('div', { class: 'bs-slot' }, h('span', { class: 'bs-label' }, 'Dealer'), dealerFace));
    els.table.appendChild(h('div', { class: 'bs-vs' }, 'vs'));
    els.table.appendChild(h('div', { class: 'bs-slot' }, h('span', { class: 'bs-label' }, names[d] + ' (Drawer)'), drawerFace));
    let line = '';
    if (s.bet) {
      line = h('span', null, names[p] + ' bets ', h('span', { class: s.bet.side }, sideLabel(s.bet.side)), ' for ' + (s.bet.raisedTo || s.bet.amount) + ' 🪙' + (s.bet.raisedTo ? ' (raised)' : ''));
    } else if (s.phase === 'bet') {
      line = names[p] + ' is predicting…';
    }
    els.table.appendChild(h('div', { class: 'bs-betline' }, line));

    // trackers
    DP.clear(els.trackers);
    [d, p].forEach((i) => {
      const pool = E.unknownPool(s, i);
      const nums = h('div', { class: 'bs-nums' });
      for (let v = 1; v <= 10; v++) {
        const out = pool.indexOf(v) < 0;
        let cls = 'bs-num' + (out ? ' out' : '');
        if (!out && s.dealerCard != null && i === d && s.phase !== 'over') cls += v > s.dealerCard ? ' hi' : v < s.dealerCard ? ' lo' : ' eq';
        nums.appendChild(h('div', { class: cls }, String(v)));
      }
      const box = h('div', { class: 'bs-tracker' },
        h('span', { class: 'bs-label' }, names[i] + "'s unseen cards" + (s.hiddenOut[i] ? ' (' + s.hiddenOut[i] + ' folded face down)' : '')), nums);
      if (i === d && s.dealerCard != null && (s.phase === 'bet' || s.phase === 'respond' || s.phase === 'call')) {
        let big = 0, small = 0, same = 0;
        pool.forEach((v) => { if (v > s.dealerCard) big++; else if (v < s.dealerCard) small++; else same++; });
        box.appendChild(h('div', { class: 'bs-odds' }, 'Of ' + pool.length + ' unseen: ' + big + ' Big · ' + small + ' Small · ' + same + ' equal'));
      }
      els.trackers.appendChild(box);
    });

    renderControls();
    if (mode === 'net' && room.role === 'host') seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  /** Everything seat i may see. The drawer's card is only included while that seat is the drawer and deciding. */
  function viewFor(i) {
    const v = JSON.parse(JSON.stringify(Object.assign({}, s, { rng: null, decks: null, dealerDeck: null, history: null })));
    if (!(s.drawer === i && (s.phase === 'bet' || s.phase === 'respond' || s.phase === 'call'))) v.card = null;
    return { s: v, names, me: i };
  }

  function canSeeCard() {
    // Only a human Drawer may see their own card, and only while deciding.
    if (!isHuman[s.drawer]) return false;
    if (mode === 'net') return s.drawer === me && s.card != null && (s.phase === 'bet' || s.phase === 'respond' || s.phase === 'call');
    if (mode === 'ai') return s.phase === 'bet' || s.phase === 'respond' || s.phase === 'call';
    return peeked && s.phase === 'respond';
  }

  // ---------- Controls ----------
  function wait(kind) {
    return new Promise((resolve) => { pending = { kind, resolve }; render(); });
  }
  function act(value) {
    if (!pending) return;
    const r = pending.resolve; pending = null; r(value);
  }

  function renderControls() {
    DP.clear(els.controls);
    const c = els.controls;
    const kind = pending ? pending.kind : null;
    const d = s.drawer, p = 1 - d;
    if (kind === 'bet') {
      const mb = E.maxBet(s);
      betAmt = DP.clamp(betAmt, 1, mb);
      const amtEl = h('span', { class: 'bs-amt', 'aria-live': 'polite' }, String(betAmt));
      c.appendChild(h('div', { class: 'bs-prompt' }, (mode === 'pnp' ? names[p] + ': ' : '') + 'Is ' + names[d] + "'s card Big or Small vs " + s.dealerCard + '?'));
      c.appendChild(h('div', { class: 'bs-stepper' },
        h('button', { class: 'dp-btn', 'aria-label': 'Decrease bet', onclick: () => { betAmt = Math.max(1, betAmt - 1); amtEl.textContent = betAmt; } }, '−'),
        amtEl,
        h('button', { class: 'dp-btn', 'aria-label': 'Increase bet', onclick: () => { betAmt = Math.min(mb, betAmt + 1); amtEl.textContent = betAmt; } }, '+'),
        h('span', { class: 'dp-muted dp-small' }, 'max ' + mb)));
      c.appendChild(h('div', { class: 'bs-actions' },
        h('button', { class: 'dp-btn bs-btn-small', onclick: () => act({ side: 'small', amount: betAmt }) }, 'Small ▼'),
        h('button', { class: 'dp-btn bs-btn-big', onclick: () => act({ side: 'big', amount: betAmt }) }, 'Big ▲')));
    } else if (kind === 'peek') {
      c.appendChild(h('div', { class: 'bs-prompt' }, 'Pass the device to ' + names[d] + ' (Drawer). ' + names[p] + ', look away!'));
      c.appendChild(h('button', { class: 'dp-btn primary block', onclick: () => act(true) }, names[d] + ': peek at my card'));
    } else if (kind === 'respond') {
      const rt = E.raiseTarget(s);
      const can = E.canRaise(s);
      c.appendChild(h('div', { class: 'bs-prompt' }, (mode === 'pnp' ? names[d] + ': ' : '') + 'Your card is ' + s.card + '. Accept the bet, or raise?'));
      c.appendChild(h('div', { class: 'bs-actions' },
        h('button', { class: 'dp-btn', onclick: () => act(false) }, 'Accept (' + s.bet.amount + ')'),
        h('button', { class: 'dp-btn primary', disabled: !can, onclick: () => act(true) }, can ? 'Raise to ' + rt : 'Can’t raise')));
    } else if (kind === 'call') {
      c.appendChild(h('div', { class: 'bs-prompt' }, (mode === 'pnp' ? names[p] + ': ' : '') + names[d] + ' raised to ' + s.bet.raisedTo + '. Call or fold?'));
      c.appendChild(h('div', { class: 'bs-actions' },
        h('button', { class: 'dp-btn', onclick: () => act(false) }, 'Fold (lose ' + s.bet.amount + ')'),
        h('button', { class: 'dp-btn primary', onclick: () => act(true) }, 'Call ' + s.bet.raisedTo)));
    } else if (kind === 'next') {
      c.appendChild(h('div', { class: 'bs-prompt' }, summary(s.last)));
      c.appendChild(h('button', { class: 'dp-btn primary block', onclick: () => act(true) },
        s.round >= s.cfg.rounds || s.chips.includes(0) ? 'See result' : 'Next round'));
    } else {
      c.appendChild(h('div', { class: 'bs-prompt dp-muted' }, s.phase === 'over' ? 'Game over.' : 'Waiting for ' + names[s.phase === 'respond' ? d : p] + '…'));
    }
  }

  function summary(r) {
    if (!r) return '';
    if (r.folded) return names[r.predictor] + ' folded and paid ' + r.amount + ' to ' + names[r.drawer] + '.';
    if (r.winner == null) return 'Card ' + r.card + ' equals the dealer’s ' + r.dealerCard + '. Push.';
    return 'Card ' + r.card + ' vs ' + r.dealerCard + ' is ' + (r.outcome === 'big' ? 'Big' : 'Small') + '. ' + names[r.winner] + ' wins ' + r.amount + '.';
  }

  document.addEventListener('keydown', (e) => {
    if (!pending || document.querySelector('.dp-modal-backdrop')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const kind = pending.kind;
    if (kind === 'bet') {
      const mb = E.maxBet(s);
      if (k === 'b') act({ side: 'big', amount: betAmt });
      else if (k === 's') act({ side: 'small', amount: betAmt });
      else if (k === 'arrowleft' || k === '-') { betAmt = Math.max(1, betAmt - 1); render(); }
      else if (k === 'arrowright' || k === '+' || k === '=') { betAmt = Math.min(mb, betAmt + 1); render(); }
      else if (/^[1-9]$/.test(k) && +k <= mb) { betAmt = +k; render(); }
      else return;
    } else if (kind === 'respond') {
      if (k === 'a') act(false);
      else if (k === 'r' && E.canRaise(s)) act(true);
      else return;
    } else if (kind === 'call') {
      if (k === 'c') act(true);
      else if (k === 'f') act(false);
      else return;
    } else if ((kind === 'next' || kind === 'peek') && k === 'enter') {
      // let a focused button handle Enter itself
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
      act(true);
    } else return;
    e.preventDefault();
  });

  /** One decision for seat i: local tap, remote player's device (bot takes over if they drop), or bot. */
  async function decide(i, kind, bot, botDelay) {
    if (remote(i)) return room.ask(seatIds[i], kind, viewFor(i), { fallback: bot });
    if (isHuman[i]) return wait(kind);
    await DP.sleep(botDelay); return bot();
  }

  // ---------- Game loop ----------
  async function loop(my) {
    const alive = () => my === token;
    while (alive() && E.startRound(s)) {
      const d = s.drawer, p = 1 - d;
      peeked = false;
      log.add('— Round ' + s.round + ': dealer shows ' + s.dealerCard + '. ' + names[d] + ' draws, ' + names[p] + ' predicts.');
      render();
      await DP.sleep(500);
      if (!alive()) return;

      // Predictor bets
      let bet;
      bet = await decide(p, 'bet', () => E.botBet(s), 900);
      if (!alive()) return;
      E.placeBet(s, bet.side, bet.amount);
      log.add(names[p] + ' bets ' + bet.amount + ' on ' + sideLabel(bet.side) + '.');
      render();

      // Drawer responds
      let raise;
      if (mode === 'pnp') { await wait('peek'); if (!alive()) return; peeked = true; }
      raise = await decide(d, 'respond', () => E.botRespond(s, model), 1000);
      if (!alive()) return;
      peeked = false;
      let res = E.respond(s, raise);
      if (raise) {
        log.add(names[d] + ' raises to ' + s.bet.raisedTo + '!');
        render();
        let call;
        call = await decide(p, 'call', () => E.botCall(s, model), 1000);
        if (!alive()) return;
        log.add(names[p] + (call ? ' calls.' : ' folds.'));
        res = E.answerRaise(s, call);
      } else {
        log.add(names[d] + ' accepts.');
      }
      if (mode === 'ai') E.observe(model, res, 0);
      log.add(summary(res) + ' Chips: ' + names[0] + ' ' + s.chips[0] + ', ' + names[1] + ' ' + s.chips[1] + '.');
      render();
      if (isHuman[0] || isHuman[1]) await wait('next'); // net: only the host paces rounds
      if (!alive()) return;
    }
    if (!alive()) return;
    render();
    finish();
  }

  function finish() {
    const r = E.result(s);
    const tail = names[0] + ' ' + s.chips[0] + ' chips, ' + names[1] + ' ' + s.chips[1] + ' chips' +
      (r.reason === 'correct' ? ' (tie broken by correct predictions: ' + s.correct[0] + ' to ' + s.correct[1] + ')' : '') + '.';
    log.add('Game over. ' + tail);
    if (mode === 'net') {
      room.push('*', 'result', { winner: r.winner, tail });
      return showNetResult(r.winner, tail);
    }
    if (mode === 'ai') {
      if (r.winner == null) DP.showResult({ title: 'Draw', text: 'Dead even. ' + tail, onAgain: restart });
      else DP.showResult({ win: r.winner === 0, text: (r.winner === 0 ? 'You out-read ' + names[1] + '. ' : names[1] + ' takes the final. ') + tail, onAgain: restart });
    } else {
      DP.showResult({ title: r.winner == null ? 'Draw' : names[r.winner] + ' wins!', text: tail, onAgain: restart });
    }
  }

  function showNetResult(winner, tail) {
    if (winner == null) return DP.showResult({ title: 'Draw', text: 'Dead even. ' + tail, onAgain: netAgain });
    DP.showResult({ win: winner === me, text: (winner === me ? 'You win! ' : names[winner] + ' wins. ') + tail, onAgain: netAgain });
  }
  function netAgain() {
    if (room.role === 'host') newGame('net');
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- LAN client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    buildLayout();
    DPNet.waiting(els.controls, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => { s = v.s; names = v.names; me = v.me; isHuman = [true, true]; };
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (m) => log.add(m));
    room.on('result', (r) => showNetResult(r.winner, r.tail));
    room.on('cancel', () => { pending = null; if (s) render(); });
    ['bet', 'respond', 'call'].forEach((kind) => room.onAsk(kind, (v) => { apply(v); return wait(kind); }));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's2-big-small', min: 2, max: 2 });
    if (!r) return start();
    room = r;
    if (room.role === 'host') newGame('net'); else netClient();
  })();
})();
