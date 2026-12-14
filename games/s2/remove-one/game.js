(function () {
  'use strict';
  const { h } = DP;
  const E = window.RemoveOneEngine;

  const RULES = `
<p><strong>Goal:</strong> don't finish last. Win rounds by playing the <strong>lowest number that nobody else played</strong>. Lead the table at a checkpoint to escape early. Otherwise, survive to the final three and avoid the bottom spot.</p>
<h3>Setup</h3>
<ul>
  <li>7 players: You and 6 bots. Each player holds a deck of cards numbered <strong>1 to 8</strong>.</li>
  <li>The match lasts <strong>18 rounds</strong>. Every player gets a <strong>fresh 1 to 8 deck</strong> at the start of rounds 1, 7 and 13.</li>
</ul>
<h3>Each round</h3>
<ol>
  <li><strong>Show two:</strong> everyone secretly picks two of their usable cards. All pairs are revealed at the same time.</li>
  <li><strong>Remove one:</strong> after seeing every pair, everyone secretly submits <em>one</em> of their two cards. Submissions are revealed at the same time.</li>
  <li><strong>Lowest unique wins:</strong> of all submitted numbers that only <em>one</em> player played, the lowest one wins. Its player scores points equal to the card and takes 1 victory token. If every number was duplicated, nobody scores.</li>
  <li>Submitted cards are discarded. The card you showed but did not submit goes back to your hand, but it is <strong>locked</strong> 🔒 for the next round. You can't show it again until the round after.</li>
</ol>
<p>Discarded cards are public, so the table shows which cards each player still holds.</p>
<h3>Checkpoints (exemption)</h3>
<ul>
  <li>After rounds <strong>3, 6, 9 and 12</strong>, the player with the most points is <strong>exempt</strong>: they leave the match safely. If you are exempt, you win.</li>
  <li>No exemptions happen in the last six rounds (13 to 18). By then, three players remain.</li>
  <li>Tie-breaks, in order: most points, then most victory tokens, then whoever won a round most recently.</li>
</ul>
<h3>End of the match</h3>
<ul>
  <li>After round 18, the player with the most points among the final three earns a <strong>Piece</strong>. The player with the fewest points is <strong>eliminated</strong>. Ties are broken the same way.</li>
  <li><strong>You win</strong> if you are exempt or you are not eliminated. Earning the Piece is the best result.</li>
</ul>
<h3>House rules</h3>
<ul>
  <li>Points are cumulative over the whole match. Exempt players take their points with them.</li>
  <li>A fresh deck clears every lock.</li>
  <li>If players are still tied after every tie-break, lots drawn secretly at the start decide.</li>
  <li>7 players, so exactly three remain for the final six rounds.</li>
</ul>
<h3>Controls</h3>
<p>Tap cards to select them. Then press the main button. On a keyboard, keys <kbd>1</kbd> to <kbd>8</kbd> select cards and <kbd>Enter</kbd> confirms.</p>`;

  const app = DP.mount({ id: 's2-remove-one', rules: RULES });

  let game, names, phase, selected, shownPairs, shownSubs, lastSummary, log, resolver, token = 0;
  const els = {};
  // ---- Network play (host-authoritative). mode 'local' keeps the original single-device game.
  let mode = 'local';
  let room = null;       // DPNet room when mode === 'net'
  let seatIds = [];      // net: DPNet player id per seat ('host' = this device on the host), null = bot
  let me = 0;            // seat shown on this screen
  let ready = {};        // net: seats that have locked in their secret choice this phase
  let leader = null;     // client: leader id computed by the host (lots stay secret)
  const remote = (i) => mode === 'net' && room.role === 'host' && seatIds[i] != null && seatIds[i] !== 'host';
  const isClient = () => mode === 'net' && room.role === 'client';
  // Can this screen act right now? Local play always can; in net play only while asked.
  const awaiting = () => mode === 'local' || !!resolver;

  function colorOf(id) { return DP.COLORS[id % DP.COLORS.length]; }

  function start() {
    mode = 'local'; me = 0;
    token++;
    DP.clear(app.main);
    names = ['You'].concat(DP.botNames(6));
    game = E.createGame({ names });
    phase = 'pair'; selected = []; shownPairs = null; shownSubs = null; lastSummary = null;
    els.status = h('div', { class: 'dp-status' });
    els.table = h('div', { class: 'ro-table' });
    els.panel = h('div', { class: 'dp-card ro-panel' });
    const wrap = h('div', { class: 'dp-stack' }, els.status, els.table, els.panel);
    app.main.appendChild(wrap);
    log = DP.log(wrap);
    log.add('Fresh decks dealt. Lowest unique number wins each round.');
    loop(token);
  }

  // Wait for the human's action (resolved by the action button or Enter).
  function waitAction() { return new Promise((r) => { resolver = r; }); }
  function act(v) { if (resolver) { const r = resolver; resolver = null; r(v); if (mode === 'net' && game) render(); } }

  // ---------------------------------------------------------------- Network host
  function newNetGame() {
    mode = 'net'; me = 0;
    token++;
    resolver = null;
    DP.clear(app.main);
    const humans = room.players.slice(0, E.NUM_PLAYERS);
    seatIds = humans.map((p) => p.id);
    while (seatIds.length < E.NUM_PLAYERS) seatIds.push(null);
    names = humans.map((p) => p.name).concat(DP.botNames(E.NUM_PLAYERS - humans.length));
    game = E.createGame({ names, humanFirst: false });
    game.players.forEach((p, i) => { p.isHuman = seatIds[i] != null; });
    phase = 'pair'; selected = []; shownPairs = null; shownSubs = null; lastSummary = null; ready = {};
    buildNetLayout();
    log.add('Fresh decks dealt. ' + humans.length + ' human' + (humans.length > 1 ? 's' : '') + ' and ' + (E.NUM_PLAYERS - humans.length) + ' bots. Lowest unique number wins each round.');
    netLoop(token);
  }

  function buildNetLayout() {
    DP.clear(app.main);
    els.status = h('div', { class: 'dp-status' });
    els.table = h('div', { class: 'ro-table' });
    els.panel = h('div', { class: 'dp-card ro-panel' });
    const wrap = h('div', { class: 'dp-stack' }, els.status, els.table, els.panel);
    app.main.appendChild(wrap);
    log = DP.log(wrap);
    if (room.role === 'host') { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  /** Everything seat i may see: public hands/locks/scores, and pairs/submissions only once revealed to all. */
  function viewFor(i) {
    const rank = E.ranking(E.active(game));
    return {
      me: i,
      names: names.slice(),
      humans: seatIds.map((id) => id != null),
      round: game.round, over: game.over, final: game.final,
      players: game.players.map((p) => ({ id: p.id, name: p.name, hand: p.hand.slice(), locked: p.locked, points: p.points, tokens: p.tokens, lastWin: p.lastWin, exempt: p.exempt, exemptRound: p.exemptRound })),
      phase,
      shownPairs: shownPairs ? JSON.parse(JSON.stringify(shownPairs)) : null,
      shownSubs: shownSubs ? Object.assign({}, shownSubs) : null,
      lastSummary: lastSummary ? JSON.parse(JSON.stringify(lastSummary)) : null,
      ready: Object.keys(ready).map(Number),
      leader: rank.length && rank[0].points > 0 ? rank[0].id : null,
    };
  }

  function pushViews() {
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  /** Collect one secret choice from every active seat in parallel; nothing is revealed until all are in. */
  async function gather(kind, tk, botFn, valid) {
    ready = {};
    const out = {};
    const jobs = E.active(game).map((p) => {
      const i = p.id;
      let pr;
      if (remote(i)) {
        pr = room.ask(seatIds[i], kind, viewFor(i), { fallback: () => botFn(i) })
          .then((v) => (valid(i, v) ? v : botFn(i)));
      } else if (seatIds[i] === 'host') pr = waitAction();
      else pr = Promise.resolve(botFn(i));
      return pr.then((v) => { out[i] = v; ready[i] = true; if (tk === token) render(); });
    });
    selected = [];
    render();
    await Promise.all(jobs);
    return out;
  }

  const normPair = (v) => (Array.isArray(v) ? v.map(Number).sort((a, b) => a - b) : null);

  async function netLoop(tk) {
    while (!game.over) {
      const actives = E.active(game);
      // --- Phase 1: every seat picks a pair in secret.
      phase = 'pair'; selected = []; shownPairs = null; shownSubs = null;
      const raw = await gather('pair', tk, (i) => E.botChoosePair(game, i),
        (i, v) => { const pr = normPair(v); return !!pr && E.validPair(game.players[i], pr); });
      if (tk !== token) return;
      const pairs = {};
      for (const p of actives) pairs[p.id] = normPair(raw[p.id]);
      ready = {};
      phase = 'reveal-pairs'; render();
      await DP.sleep(500); if (tk !== token) return;
      shownPairs = pairs; render();
      log.add('Round ' + game.round + ' pairs: ' + actives.map((p) => p.name + ' ' + pairs[p.id].join('/')).join(', '));
      await DP.sleep(700); if (tk !== token) return;

      // --- Phase 2: every seat submits one card of its pair in secret.
      phase = 'submit';
      const rawSubs = await gather('submit', tk, (i) => E.botChooseSubmit(game, i, pairs),
        (i, v) => pairs[i].indexOf(Number(v)) >= 0);
      if (tk !== token) return;
      const subs = {};
      for (const p of actives) subs[p.id] = Number(rawSubs[p.id]);
      ready = {};
      phase = 'reveal-subs'; render();
      await DP.sleep(600); if (tk !== token) return;
      shownSubs = subs;
      const before = game.round;
      lastSummary = E.resolveRound(game, pairs, subs);
      phase = 'result'; render();
      log.add('Round ' + before + ' played: ' + actives.map((p) => p.name + ' ' + subs[p.id]).join(', '));
      if (lastSummary.winner != null) {
        const w = game.players[lastSummary.winner];
        log.add('🏆 ' + w.name + ' wins with the only ' + lastSummary.card + ' (+' + lastSummary.card + ' pts, total ' + w.points + ').');
        if (w.id === me) DP.toast('You win the round! +' + lastSummary.card);
      } else {
        log.add('Every number was duplicated. No winner this round.');
      }
      await DP.sleep(500); if (tk !== token) return;
      if (lastSummary.exempt != null) {
        const x = game.players[lastSummary.exempt];
        log.add('🚪 Checkpoint: ' + x.name + ' leads with ' + x.points + ' pts and is exempt.');
        render();
        DP.toast(x.id === me ? 'You are exempt! You are safe.' : x.name + ' is exempt');
      }
      if (lastSummary.final) break;
      if (E.deckRound(game.round) === 1) log.add('🃏 Fresh 1 to 8 decks for everyone. Locks cleared.');
      await waitAction(); // the host paces rounds with "Next round"
      if (tk !== token) return;
    }
    netFinish();
  }

  function standingsText() {
    const order = game.final.order.map((id) => game.players[id]);
    return order.map((p, i) => (i + 1) + '. ' + p.name + ' with ' + p.points + ' pts, ' + p.tokens + ' tokens').join('; ');
  }

  function netFinish() {
    const f = game.final;
    const standings = standingsText();
    log.add('Final three: ' + standings + '.');
    log.add('💎 ' + game.players[f.piece].name + ' earns a Piece. ❌ ' + game.players[f.eliminated].name + ' is eliminated.');
    render();
    room.push('*', 'result', { standings });
    showNetResult(standings);
  }

  /** Result for the seat on THIS screen. */
  function showNetResult(standings) {
    const f = game.final;
    const p = game.players[me];
    const ex = game.players.filter((q) => q.exempt).map((q) => q.name + ' (R' + q.exemptRound + ')').join(', ');
    const tail = 'Final standings: ' + standings + '.' + (ex ? ' Exempt: ' + ex + '.' : '');
    let win, title;
    if (p.exempt) { win = true; title = 'Exempt! You won'; }
    else if (f.piece === me) { win = true; title = 'You earned a Piece!'; }
    else if (f.eliminated === me) { win = false; title = 'Eliminated'; }
    else { win = true; title = 'Survived'; }
    DP.showResult({ win, title, text: 'You played as ' + p.name + '. ' + tail, onAgain: netAgain });
  }
  function netAgain() {
    if (room.role === 'host') newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------------------------------------------------------------- Network client
  function netClient() {
    mode = 'net';
    game = null;
    buildNetLayout();
    DPNet.waiting(els.panel, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => {
      const wasExempt = game && game.players[v.me] && game.players[v.me].exempt;
      const newPhase = !game || v.phase !== phase || v.round !== game.round;
      if (game && game.over && !v.over) DP.toast('New game started');
      me = v.me; names = v.names;
      game = { round: v.round, over: v.over, final: v.final, players: v.players.map((p, i) => Object.assign({}, p, { isHuman: !!v.humans[i] })) };
      phase = v.phase; shownPairs = v.shownPairs; shownSubs = v.shownSubs; lastSummary = v.lastSummary;
      ready = {}; (v.ready || []).forEach((i) => { ready[i] = true; });
      leader = v.leader;
      if (newPhase) { selected = []; resolver = null; }
      if (!wasExempt && game.players[me].exempt && game) DP.toast('You are exempt! You are safe.');
    };
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (m) => log.add(m));
    room.on('result', (r) => { if (game && game.final) showNetResult(r.standings); });
    room.on('cancel', () => { resolver = null; if (game) render(); });
    room.onAsk('pair', (v) => { apply(v); const p = waitAction(); render(); return p.then((x) => x.slice().sort((a, b) => a - b)); });
    room.onAsk('submit', (v) => { apply(v); const p = waitAction(); render(); return p; });
  }

  async function loop(tk) {
    while (!game.over) {
      const actives = E.active(game);
      const me = game.players[0];
      // --- Phase 1: bots choose pairs secretly (kept in memory only, never rendered before reveal).
      phase = 'pair'; selected = []; shownPairs = null; shownSubs = null;
      const botPairs = {};
      for (const p of actives) if (!p.isHuman) botPairs[p.id] = E.botChoosePair(game, p.id);
      render();
      const myPair = await waitAction();
      if (tk !== token) return;
      const pairs = Object.assign({}, botPairs); pairs[me.id] = myPair.slice().sort((a, b) => a - b);
      phase = 'reveal-pairs'; render();
      await DP.sleep(500); if (tk !== token) return;
      shownPairs = pairs; render();
      log.add('Round ' + game.round + ' pairs: ' + actives.map((p) => p.name + ' ' + pairs[p.id].join('/')).join(', '));
      await DP.sleep(700); if (tk !== token) return;

      // --- Phase 2: submissions.
      const subs = {};
      for (const p of actives) if (!p.isHuman) subs[p.id] = E.botChooseSubmit(game, p.id, pairs);
      phase = 'submit'; selected = []; render();
      const mySub = await waitAction();
      if (tk !== token) return;
      subs[me.id] = mySub;
      phase = 'reveal-subs'; render();
      await DP.sleep(600); if (tk !== token) return;
      shownSubs = subs;
      const before = game.round;
      lastSummary = E.resolveRound(game, pairs, subs);
      phase = 'result'; render();
      log.add('Round ' + before + ' played: ' + actives.map((p) => p.name + ' ' + subs[p.id]).join(', '));
      if (lastSummary.winner != null) {
        const w = game.players[lastSummary.winner];
        log.add('🏆 ' + w.name + ' wins with the only ' + lastSummary.card + ' (+' + lastSummary.card + ' pts, total ' + w.points + ').');
        if (w.isHuman) DP.toast('You win the round! +' + lastSummary.card);
      } else {
        log.add('Every number was duplicated. No winner this round.');
      }
      await DP.sleep(500); if (tk !== token) return;
      if (lastSummary.exempt != null) {
        const x = game.players[lastSummary.exempt];
        log.add('🚪 Checkpoint: ' + x.name + ' leads with ' + x.points + ' pts and is exempt.');
        render();
        if (x.isHuman) {
          await DP.sleep(600); if (tk !== token) return;
          DP.showResult({ win: true, title: 'Exempt!', text: 'You led the table after round ' + before + ' with ' + x.points + ' points and ' + x.tokens + ' victory tokens. You walk out safely.', onAgain: start });
          return;
        }
        DP.toast(x.name + ' is exempt');
      }
      if (lastSummary.final) break;
      if (E.deckRound(game.round) === 1) log.add('🃏 Fresh 1 to 8 decks for everyone. Locks cleared.');
      await waitAction(); // "Next round"
      if (tk !== token) return;
    }
    finish();
  }

  function finish() {
    const f = game.final;
    const order = f.order.map((id) => game.players[id]);
    const standings = order.map((p, i) => (i + 1) + '. ' + p.name + ' with ' + p.points + ' pts, ' + p.tokens + ' tokens').join('; ');
    log.add('Final three: ' + standings + '.');
    log.add('💎 ' + game.players[f.piece].name + ' earns a Piece. ❌ ' + game.players[f.eliminated].name + ' is eliminated.');
    render();
    let win, title;
    if (f.piece === 0) { win = true; title = 'You earned a Piece!'; }
    else if (f.eliminated === 0) { win = false; title = 'Eliminated'; }
    else { win = true; title = 'Survived'; }
    DP.showResult({ win, title, text: 'Final standings: ' + standings + '.', onAgain: start });
  }

  // ---------------------------------------------------------------- Rendering
  function render() {
    if (!game) return;
    renderStatus(); renderTable(); renderPanel();
    if (mode === 'net' && room.role === 'host') pushViews();
  }

  function renderStatus() {
    const mine = game.players[me];
    const r = Math.min(game.round, E.TOTAL_ROUNDS);
    const shownRound = phase === 'result' && lastSummary ? lastSummary.round : r;
    const cp = E.nextCheckpoint(shownRound);
    const cpText = cp.kind === 'exempt' ? 'Exemption after R' + cp.round : 'Final after R18';
    DP.clear(els.status);
    els.status.append(
      h('span', { class: 'dp-pill accent' }, 'Round ' + shownRound + '/' + E.TOTAL_ROUNDS),
      h('span', { class: 'dp-pill' }, 'Deck ' + E.deckRound(shownRound) + '/6'),
      h('span', { class: 'dp-pill' }, cpText),
      h('span', { class: 'dp-pill good' }, (mode === 'net' ? 'You (' + mine.name + ')' : 'You') + ': ' + mine.points + ' pts · 🏅' + mine.tokens));
  }

  function miniCard(n, cls) { return h('span', { class: 'ro-mini ' + (cls || '') }, String(n)); }

  function renderTable() {
    DP.clear(els.table);
    const actIds = E.active(game).map((p) => p.id);
    const rank = isClient() ? [leader] : E.ranking(E.active(game)).map((p) => p.id);
    const seats = game.players.slice().sort((a, b) => (a.exempt - b.exempt) || (a.id - b.id));
    for (const p of seats) {
      const isWinner = phase === 'result' && lastSummary && lastSummary.winner === p.id;
      const row = h('div', { class: 'ro-player' + (p.id === me ? ' you' : '') + (p.exempt ? ' exempt' : '') + (isWinner ? ' winner' : '') });
      let tag = null;
      if (p.exempt) tag = h('span', { class: 'ro-tag good' }, 'Exempt R' + p.exemptRound);
      else if (game.over && game.final) {
        if (game.final.piece === p.id) tag = h('span', { class: 'ro-tag gold' }, '💎 Piece');
        else if (game.final.eliminated === p.id) tag = h('span', { class: 'ro-tag bad' }, 'Eliminated');
      } else if (rank[0] === p.id && p.points > 0) tag = h('span', { class: 'ro-tag' }, 'Leader');
      row.appendChild(h('div', { class: 'ro-top' },
        h('span', { class: 'ro-dot', style: { background: colorOf(p.id) } }),
        h('b', { class: 'ro-name' }, p.name + (mode === 'net' && p.id === me ? ' (you)' : '')),
        tag,
        mode === 'net' && !p.exempt && (phase === 'pair' || phase === 'submit') && ready[p.id] ? h('span', { class: 'ro-tag good' }, '✓') : null,
        h('span', { class: 'ro-score' }, p.points + ' pts · 🏅' + p.tokens)));
      if (!p.exempt && actIds.indexOf(p.id) >= 0) {
        // Hand state shown is the start-of-round state while the round is in progress.
        const deck = h('div', { class: 'ro-deck', 'aria-label': 'Cards remaining' });
        for (const n of E.DECK) {
          let cls = '';
          if (p.hand.indexOf(n) < 0) cls = 'gone';
          else if (p.locked === n) cls = 'locked';
          deck.appendChild(miniCard(n, cls));
        }
        const shown = h('div', { class: 'ro-shown' });
        if (shownPairs && shownPairs[p.id]) {
          for (const c of shownPairs[p.id]) {
            let cls = 'face';
            if (shownSubs) cls += shownSubs[p.id] === c ? (isWinner ? ' sub win' : ' sub') : ' kept';
            shown.appendChild(h('span', { class: 'ro-card ' + cls }, String(c)));
          }
        } else if (phase === 'pair' && p.id === me && selected.length) {
          selected.slice().sort((a, b) => a - b).forEach((c) => shown.appendChild(h('span', { class: 'ro-card face pending' }, String(c))));
        } else {
          shown.appendChild(h('span', { class: 'ro-card back' }, ''));
          shown.appendChild(h('span', { class: 'ro-card back' }, ''));
        }
        row.appendChild(h('div', { class: 'ro-mid' }, deck, shown));
      }
      els.table.appendChild(row);
    }
  }

  function renderPanel() {
    DP.clear(els.panel);
    const mine = game.players[me];
    if (mode === 'net' && mine.exempt && (phase === 'pair' || phase === 'submit' || phase === 'reveal-pairs' || phase === 'reveal-subs')) {
      els.panel.appendChild(h('p', { class: 'ro-prompt dp-center' }, 'You are exempt and safe. Watching the remaining players…'));
    } else if (mode === 'net' && (phase === 'pair' || phase === 'submit') && !awaiting()) {
      const waitingFor = E.active(game).filter((p) => !ready[p.id] && p.id !== me).map((p) => p.name);
      els.panel.appendChild(h('p', { class: 'ro-prompt dp-center' }, 'Locked in. Waiting for ' + (waitingFor.length ? waitingFor.join(', ') : 'the others') + '…'));
    } else if (phase === 'pair') {
      const me = mine;
      const av = E.available(me);
      els.panel.appendChild(h('p', { class: 'ro-prompt' }, 'Choose ', h('b', null, 'two'), ' cards to show everyone.'));
      const grid = h('div', { class: 'ro-hand' });
      for (const n of E.DECK) {
        const usable = av.indexOf(n) >= 0;
        const sel = selected.indexOf(n) >= 0;
        const label = me.hand.indexOf(n) < 0 ? 'used' : (me.locked === n ? '🔒' : '');
        grid.appendChild(h('button', {
          class: 'ro-handcard' + (sel ? ' sel' : ''), disabled: !usable, 'aria-pressed': sel ? 'true' : 'false',
          'aria-label': 'Card ' + n + (usable ? '' : ' (unavailable)'),
          onclick: () => toggle(n),
        }, h('span', { class: 'n' }, String(n)), label ? h('small', null, label) : null));
      }
      els.panel.appendChild(grid);
      els.panel.appendChild(h('button', { class: 'dp-btn primary block', disabled: selected.length !== 2, onclick: () => act(selected.slice()) },
        selected.length === 2 ? 'Reveal ' + selected.slice().sort((a, b) => a - b).join(' & ') : 'Select ' + (2 - selected.length) + ' more'));
    } else if (phase === 'submit') {
      const me = mine;
      const pair = shownPairs[me.id];
      els.panel.appendChild(h('p', { class: 'ro-prompt' }, 'All pairs are on the table. Submit ', h('b', null, 'one'), '. The other gets locked next round.'));
      const grid = h('div', { class: 'ro-hand two' });
      for (const n of pair) {
        const sel = selected[0] === n;
        grid.appendChild(h('button', { class: 'ro-handcard big' + (sel ? ' sel' : ''), 'aria-pressed': sel ? 'true' : 'false', onclick: () => { selected = [n]; render(); } },
          h('span', { class: 'n' }, String(n))));
      }
      els.panel.appendChild(grid);
      els.panel.appendChild(h('button', { class: 'dp-btn primary block', disabled: selected.length !== 1, onclick: () => act(selected[0]) },
        selected.length === 1 ? 'Submit ' + selected[0] : 'Pick a card to submit'));
    } else if (phase === 'reveal-pairs' || phase === 'reveal-subs') {
      els.panel.appendChild(h('p', { class: 'ro-prompt dp-center' }, phase === 'reveal-pairs' ? 'Revealing everyone’s pair…' : 'Revealing submissions…'));
    } else if (phase === 'result') {
      const s = lastSummary;
      let msg;
      if (s.winner == null) msg = 'No unique number. Nobody scores.';
      else msg = (s.winner === me ? 'You win' : game.players[s.winner].name + ' wins') + ' with ' + s.card + '.';
      els.panel.appendChild(h('p', { class: 'ro-prompt' }, h('b', null, msg), s.exempt != null ? ' ' + game.players[s.exempt].name + ' is exempt.' : ''));
      if (mode === 'net') {
        if (game.over) els.panel.appendChild(h('p', { class: 'dp-muted' }, 'Game over.'));
        else if (room.role === 'host') els.panel.appendChild(h('button', { class: 'dp-btn primary block', onclick: () => act(true) }, 'Next round →'));
        else els.panel.appendChild(h('p', { class: 'dp-muted' }, 'Waiting for ' + room.hostName + ' to start the next round…'));
      } else if (!game.over && !game.players[0].exempt) {
        els.panel.appendChild(h('button', { class: 'dp-btn primary block', onclick: () => act(true) }, 'Next round →'));
      }
    }
  }

  function toggle(n) {
    const i = selected.indexOf(n);
    if (i >= 0) selected.splice(i, 1);
    else { if (selected.length >= 2) selected.shift(); selected.push(n); }
    render();
  }

  const seatMe = () => me;
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (!game || game.over) return;
    if (!awaiting()) return;
    const me = game.players[seatMe()];
    if (me.exempt) return;
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= 8) {
      if (phase === 'pair' && E.available(me).indexOf(n) >= 0) { toggle(n); e.preventDefault(); }
      else if (phase === 'submit' && shownPairs[me.id].indexOf(n) >= 0) { selected = [n]; render(); e.preventDefault(); }
    } else if (e.key === 'Enter') {
      if (e.target && e.target.tagName === 'BUTTON') return; // native click handles it
      if (phase === 'pair' && selected.length === 2) act(selected.slice());
      else if (phase === 'submit' && selected.length === 1) act(selected[0]);
      else if (phase === 'result') act(true);
    }
  });

  (async () => {
    const r = await DPNet.setup({ id: 's2-remove-one', min: 2, max: E.NUM_PLAYERS });
    if (!r) return start();
    room = r;
    if (room.role === 'host') newNetGame(); else netClient();
  })();
})();
