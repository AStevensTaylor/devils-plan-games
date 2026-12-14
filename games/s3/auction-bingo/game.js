(function () {
  'use strict';
  const { h } = DP;
  const E = window.AuctionBingoEngine;
  const NAMES = ['Star', 'Circle', 'Triangle'];
  const SVG = [
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="currentColor"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3l10 18H2z"/></svg>',
  ];
  const BOTS = 4;

  const RULES = `
<p><strong>Goal:</strong> complete more <strong>bingo lines</strong> on your 4×4 shape card than anyone else. You win shapes in secret coin auctions.</p>
<h3>Setup</h3>
<ul>
<li>You play against 4 bots, or host a game for up to 5 people on their own devices (empty seats are bots). Each player gets their own random 4×4 bingo card. It has 16 squares, each showing a ★ star, ● circle or ▲ triangle (6 of one shape and 5 of each of the others).</li>
<li>Each player gets the same 10 coins, worth 30 in total: <strong>10, 5, 3, 3, 2, 2, 2, 1, 1, 1</strong>. Coins can't be split or exchanged for change.</li>
</ul>
<h3>Each round (10 rounds)</h3>
<ol>
<li><strong>Declare.</strong> Everyone secretly chooses one shape to bid on, or passes.</li>
<li><strong>Reveal.</strong> All declarations are shown at once, so you see who is competing for each shape.</li>
<li><strong>Bid.</strong> Each declarer secretly puts down <strong>at least one coin</strong> from their pouch.</li>
<li><strong>Resolve.</strong> For each shape, the highest total bid wins. The winner receives <strong>one of that shape for every player who declared it</strong>, including themselves. So if 3 players fought over stars, the winner gets 3 stars. Only the winner pays, and the coins they bid are spent. Losing bids go back to their owners.</li>
</ol>
<h3>Automatic placement</h3>
<p>Shapes you own are placed on your card automatically in the best possible way: as many bingo lines as possible, then as many filled squares as possible. A <strong>bingo</strong> is a full row, column or main diagonal (10 lines in total). Shapes beyond the number of matching squares on your card are wasted.</p>
<h3>End and ranking</h3>
<ul>
<li>The game ends after round 10, or earlier if nobody has coins left.</li>
<li>Rank is decided by: 1) most bingos, 2) most filled squares, 3) most coin value remaining.</li>
<li><strong>You win if you finish 1st.</strong> A tie for first place counts as a win. The last-place player would be eliminated on the show.</li>
</ul>
<h3>Hidden information</h3>
<ul>
<li>Bid amounts are never announced. You only learn who won each shape (or that it was a tie).</li>
<li>Everyone can see every card, every player's shapes, and how many coins each player has left, but not what those coins are worth. Final coin values are revealed at the end.</li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li>5 players, 10 rounds, 4×4 cards.</li>
<li>Only the winner pays. Losing bids are returned.</li>
<li><strong>Tie for the highest bid:</strong> nobody wins that shape, nobody pays, and the shapes are lost.</li>
<li>You may pass a round. A player with no coins left must pass.</li>
<li>Overpaying is your problem. If you bid a 5 coin where 4 would have done, the whole 5 is spent.</li>
</ul>
<h3>Controls</h3>
<p>Tap a shape (or press <kbd>1</kbd>/<kbd>2</kbd>/<kbd>3</kbd>, <kbd>P</kbd> to pass). Then tap coins to build your bid and press <em>Bid</em> (or <kbd>Enter</kbd>). Tap an opponent to view their card.</p>`;

  const app = DP.mount({ id: 's3-auction-bingo', rules: RULES });

  let st = null, gen = 0, log = null, ui = {}, keyHandler = null;
  let decl = null; // revealed declarations for current round (null while hidden)

  // ---- network play ----
  const SEATS = BOTS + 1;
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room
  let seatIds = [];      // net: DPNet id per seat ('host' = host device), null = bot
  let me = 0;            // seat shown on this screen
  let phase = 'declare'; // net: 'declare' | 'reveal' | 'bid' | 'resolve' | 'over'
  let waitingOn = new Set(); // host: seats still deciding
  let waitNames = [];    // client: names still deciding (from the view)
  let busy = false;      // a decision UI is on screen in ui.actions
  const remote = (i) => mode === 'net' && room.role === 'host' && !!seatIds[i] && seatIds[i] !== 'host';

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (keyHandler) keyHandler(e);
  });

  const sh = (s) => h('span', { class: 'ab-sh ab-s' + s, html: SVG[s], title: NAMES[s] });
  const pname = (i) => (i === me ? 'You' : st.players[i].name);
  // Log lines are mirrored to every device in net play, so they use real names there.
  const lname = (i) => (mode === 'net' ? st.players[i].name : pname(i));
  const fill = (el, ...kids) => { DP.clear(el); kids.forEach((k) => { if (k != null && k !== false) el.appendChild(k); }); return el; };
  // Clients only receive their own coin values; other players' coins arrive as a count.
  const nCoins = (p) => (p.coins ? p.coins.length : p.nCoins || 0);
  const pscore = (p) => { const ev = E.evaluate(p.card, p.counts); return { bingos: ev.bingos, filled: ev.filled }; };

  function cardEl(p, mini) {
    const ev = E.evaluate(p.card, p.counts);
    const lineCells = new Set();
    ev.lines.forEach((li) => E.LINES[li].forEach((i) => lineCells.add(i)));
    return h('div', { class: 'ab-card' + (mini ? ' mini' : '') },
      p.card.map((s, i) => h('div', {
        class: 'ab-cell ab-s' + s + (ev.placed[i] ? ' on' : '') + (lineCells.has(i) ? ' line' : ''),
        'aria-label': NAMES[s] + (ev.placed[i] ? ' (filled)' : ''),
      }, sh(s))));
  }

  function tally(p) {
    const tot = [0, 0, 0]; p.card.forEach((s) => tot[s]++);
    return h('div', { class: 'ab-tally' }, [0, 1, 2].map((s) => h('span', null, sh(s), p.counts[s] + '/' + tot[s],
      p.counts[s] > tot[s] ? h('span', { class: 'ab-over' }, '(+' + (p.counts[s] - tot[s]) + ' wasted)') : null)));
  }

  function showCard(i) {
    const p = st.players[i];
    const sc = pscore(p);
    const body = h('div', null, cardEl(p, true), tally(p),
      h('p', { class: 'dp-muted dp-small', style: { textAlign: 'center', marginTop: '8px' } },
        sc.bingos + ' bingo(s) · ' + sc.filled + '/16 filled · ' + nCoins(p) + ' coin(s) left'));
    DP.modal({ title: pname(i) + (i === me ? '' : "'s card"), body });
  }

  function render() {
    if (!st) return;
    const mine = st.players[me];
    const sc = pscore(mine);
    fill(ui.status,
      h('span', { class: 'dp-pill accent' }, 'Round ' + Math.min(st.round, st.rounds) + '/' + st.rounds),
      mode === 'net' ? h('span', { class: 'dp-pill' }, 'You: ' + mine.name) : null,
      h('span', { class: 'dp-pill' }, '🪙 ' + E.coinValue(mine) + ' (' + mine.coins.length + ' coins)'),
      h('span', { class: 'dp-pill good' }, '🎯 ' + sc.bingos + ' bingo · ' + sc.filled + '/16'));
    fill(ui.mine, cardEl(mine), tally(mine));
    fill(ui.opps, ...st.players.map((p, i) => {
      if (i === me) return null;
      const s = pscore(p);
      const d = decl && decl[i] >= 0 ? h('span', { class: 'ab-decl' }, '→ ', sh(decl[i])) : (decl ? h('span', { class: 'dp-muted' }, 'pass') : null);
      return h('button', { class: 'ab-opp', onclick: () => showCard(i), 'aria-label': 'View ' + p.name + "'s card" },
        h('div', { class: 'ab-oname' }, h('b', null, p.name), d),
        h('div', { class: 'ab-orow' }, [0, 1, 2].map((x) => h('span', null, sh(x), ' ', p.counts[x]))),
        h('div', { class: 'ab-orow dp-muted' }, '🎯 ' + s.bingos + ' · ' + s.filled + '/16 · 🪙×' + nCoins(p)));
    }));
    if (mode === 'net' && room.role === 'host') pushViews();
  }

  function declSummary(d) {
    return h('div', { class: 'ab-declbox' }, [0, 1, 2].map((s) => {
      const who = d.map((x, i) => (x === s ? pname(i) : null)).filter(Boolean);
      return h('div', null, sh(s), h('b', null, NAMES[s] + ':'), who.length ? who.join(', ') + ' (prize ×' + who.length + ')' : h('span', { class: 'dp-muted' }, 'nobody'));
    }));
  }

  function askDeclare(my) {
    return new Promise((resolve) => {
      const mine = st.players[me];
      const tot = [0, 0, 0]; mine.card.forEach((s) => tot[s]++);
      const done = (v) => { if (my !== gen) return; keyHandler = null; resolve(v); };
      fill(ui.actions,
        h('div', { class: 'dp-small dp-muted' }, 'Secretly declare the shape you want to bid on:'),
        h('div', { class: 'ab-shapebtns' }, [0, 1, 2].map((s) => h('button', { class: 'dp-btn', onclick: () => done(s) },
          sh(s), NAMES[s], h('small', null, 'have ' + mine.counts[s] + '/' + tot[s])))),
        h('button', { class: 'dp-btn ghost block', onclick: () => done(-1) }, 'Pass this round'));
      keyHandler = (e) => {
        if (e.key >= '1' && e.key <= '3') done(+e.key - 1);
        else if (e.key === 'p' || e.key === 'P') done(-1);
      };
    });
  }

  function askBid(my, shape) {
    return new Promise((resolve) => {
      const mine = st.players[me];
      const coins = mine.coins.slice().sort((a, b) => b - a);
      const sel = new Set();
      const rivals = decl.map((d, i) => (d === shape && i !== me ? pname(i) : null)).filter(Boolean);
      const total = () => [...sel].reduce((s, i) => s + coins[i], 0);
      const bidBtn = h('button', { class: 'dp-btn primary block' });
      const coinRow = h('div', { class: 'ab-coins' });
      const refresh = () => {
        fill(coinRow, ...coins.map((c, i) => h('button', {
          class: 'ab-coin' + (c >= 10 ? ' big' : '') + (sel.has(i) ? ' sel' : ''),
          'aria-pressed': sel.has(i) ? 'true' : 'false', 'aria-label': 'Coin ' + c,
          onclick: () => { if (sel.has(i)) sel.delete(i); else sel.add(i); refresh(); },
        }, c)));
        bidBtn.textContent = sel.size ? 'Bid ' + total() + ' (' + sel.size + ' coin' + (sel.size > 1 ? 's' : '') + ')' : 'Pick at least 1 coin';
        bidBtn.disabled = sel.size === 0;
      };
      const submit = () => {
        if (my !== gen || !sel.size) return;
        keyHandler = null;
        resolve([...sel].map((i) => coins[i]));
      };
      bidBtn.onclick = submit;
      refresh();
      fill(ui.actions,
        declSummary(decl),
        h('div', { class: 'dp-small' }, 'Your bid for ', sh(shape), ' ', h('b', null, NAMES[shape]),
          rivals.length ? ' against ' + rivals.join(', ') + '. The winner gets ' + (rivals.length + 1) + '.' : '. Nobody else declared it, so any single coin wins it.'),
        coinRow, bidBtn);
      keyHandler = (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } };
    });
  }

  // ---------- network helpers (host) ----------
  /** What seat i may see: all cards and shape counts, but only its OWN coin values. No bids, no history. */
  function viewFor(i) {
    return {
      me: i, round: st.round, rounds: st.rounds, over: st.over, phase,
      decl: decl ? decl.slice() : null,
      waiting: [...waitingOn].map((j) => st.players[j].name),
      players: st.players.map((p, j) => ({
        name: p.name, card: p.card.slice(), counts: p.counts.slice(), nCoins: p.coins.length,
        coins: j === i ? p.coins.slice() : null,
      })),
    };
  }
  function pushViews() { seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); }); }

  /** Waiting / reveal text shown in ui.actions when this device has nothing to decide. */
  function idleActions() {
    if (!st || busy) return;
    const names = room && room.role === 'host' ? [...waitingOn].map((j) => pname(j)) : waitNames.map((n) => (n === st.players[me].name ? 'You' : n));
    const wait = names.length ? 'Waiting for: ' + names.join(', ') + '…' : '';
    if (phase === 'declare') fill(ui.actions, h('div', { class: 'dp-muted' }, 'Declarations are secret. ' + (wait || 'Revealing declarations…')));
    else if (phase === 'reveal') fill(ui.actions, h('div', { class: 'dp-muted' }, 'Revealing declarations…'));
    else if (phase === 'bid' && decl) fill(ui.actions, declSummary(decl), h('div', { class: 'dp-muted' }, 'Bids are secret. ' + (wait || 'Opening the bids…')));
    else if (phase === 'resolve' && decl) fill(ui.actions, declSummary(decl), h('div', { class: 'dp-muted' }, 'Opening the bids…'));
    else if (phase === 'over') fill(ui.actions, h('div', { class: 'dp-muted' }, 'Game over.'));
  }

  /** Host: run one decision per seat in parallel (local tap, remote ask with bot fallback, or bot). */
  async function gather(my, kind, need, local, bot, valid) {
    waitingOn = new Set();
    const one = async (i) => {
      if (!need(i)) return kind === 'declare' ? -1 : null;
      let v;
      if (i === me) { busy = true; v = await local(); busy = false; }
      else if (remote(i)) {
        v = await room.ask(seatIds[i], kind, viewFor(i), { fallback: () => bot(i) });
        if (!valid(i, v)) v = bot(i);
      } else return bot(i);
      if (my === gen) { waitingOn.delete(i); idleActions(); pushViews(); }
      return v;
    };
    st.players.forEach((p, i) => { if (need(i) && (i === me || remote(i))) waitingOn.add(i); });
    idleActions(); pushViews();
    return Promise.all(st.players.map((p, i) => one(i)));
  }

  async function playRoundNet(my) {
    decl = null; phase = 'declare';
    render();
    log.add('— Round ' + st.round + ' —');
    if (!E.canPlay(st.players[me])) DP.toast('You have no coins left: auto-pass.');
    seatIds.forEach((id, i) => { if (remote(i) && !E.canPlay(st.players[i])) room.push(id, 'toast', 'You have no coins left: auto-pass.'); });
    const d = await gather(my, 'declare', (i) => E.canPlay(st.players[i]), () => askDeclare(my), (i) => E.botDeclare(st, i),
      (i, v) => Number.isInteger(v) && v >= -1 && v <= 2);
    if (my !== gen) return;
    phase = 'reveal'; idleActions(); pushViews();
    await DP.sleep(700); if (my !== gen) return;
    decl = d; phase = 'bid';
    render();
    [0, 1, 2].forEach((s) => {
      const who = d.map((x, i) => (x === s ? lname(i) : null)).filter(Boolean);
      if (who.length) log.add(NAMES[s] + ' declared by ' + who.join(', ') + '.');
    });
    const passers = d.map((x, i) => (x === -1 ? lname(i) : null)).filter(Boolean);
    if (passers.length) log.add('Passed: ' + passers.join(', ') + '.');

    const bids = await gather(my, 'bid', (i) => d[i] >= 0, () => askBid(my, d[me]), (i) => E.botBid(st, i, d),
      (i, v) => Array.isArray(v) && E.isLegalBid(st.players[i], v));
    if (my !== gen) return;
    phase = 'resolve'; idleActions(); pushViews();
    await DP.sleep(600); if (my !== gen) return;
    const res = E.resolveRound(st, d, bids);
    for (const e of res.shapes) {
      if (!e.bidders.length) continue;
      let msg;
      if (e.tie) msg = NAMES[e.shape] + ': tie for the top bid, so nobody wins and the ' + e.bidders.length + ' shape(s) are lost.';
      else msg = NAMES[e.shape] + ': ' + lname(e.winner) + ' wins ' + e.gained + ' ' + NAMES[e.shape].toLowerCase() + (e.gained > 1 ? 's' : '') + '.';
      log.add(msg);
      // Each human bidder privately learns what happened to their own coins.
      e.bidders.forEach((i) => {
        if (i !== me && !remote(i)) return;
        const amt = bids[i].reduce((a, b) => a + b, 0);
        const own = msg + (e.winner === i ? ' (You paid ' + amt + '.)' : ' (Your bid of ' + amt + ' comes back.)');
        if (i === me) DP.toast(own, 2600); else room.push(seatIds[i], 'toast', own);
      });
      render();
      await DP.sleep(800); if (my !== gen) return;
    }
  }

  async function playRound(my) {
    if (mode === 'net') return playRoundNet(my);
    const mine = st.players[0];
    decl = null;
    render();
    log.add('— Round ' + st.round + ' —');
    let myDecl = -1;
    if (E.canPlay(mine)) myDecl = await askDeclare(my);
    else { DP.toast('You have no coins left: auto-pass.'); await DP.sleep(600); }
    if (my !== gen) return;
    // Bots decide independently of the human's choice.
    const d = st.players.map((p, i) => (i === 0 ? myDecl : E.botDeclare(st, i)));
    fill(ui.actions, h('div', { class: 'dp-muted' }, 'Revealing declarations…'));
    await DP.sleep(700); if (my !== gen) return;
    decl = d;
    render();
    [0, 1, 2].forEach((s) => {
      const who = d.map((x, i) => (x === s ? pname(i) : null)).filter(Boolean);
      if (who.length) log.add(NAMES[s] + ' declared by ' + who.join(', ') + '.');
    });
    const passers = d.map((x, i) => (x === -1 ? pname(i) : null)).filter(Boolean);
    if (passers.length) log.add('Passed: ' + passers.join(', ') + '.');

    let myBid = null;
    if (myDecl >= 0) myBid = await askBid(my, myDecl);
    else { fill(ui.actions, declSummary(d), h('div', { class: 'dp-muted' }, 'Bots are bidding…')); await DP.sleep(900); }
    if (my !== gen) return;
    const bids = st.players.map((p, i) => (i === 0 ? myBid : (d[i] >= 0 ? E.botBid(st, i, d) : null)));
    fill(ui.actions, declSummary(d), h('div', { class: 'dp-muted' }, 'Opening the bids…'));
    await DP.sleep(600); if (my !== gen) return;
    const res = E.resolveRound(st, d, bids);
    for (const e of res.shapes) {
      if (!e.bidders.length) continue;
      let msg;
      if (e.tie) msg = NAMES[e.shape] + ': tie for the top bid, so nobody wins and the ' + e.bidders.length + ' shape(s) are lost.';
      else msg = NAMES[e.shape] + ': ' + pname(e.winner) + ' win' + (e.winner === 0 ? '' : 's') + ' ' + e.gained + ' ' + NAMES[e.shape].toLowerCase() + (e.gained > 1 ? 's' : '') + '.';
      if (e.bidders.includes(0)) {
        const mineAmt = myBid.reduce((a, b) => a + b, 0);
        msg += e.winner === 0 ? ' (You paid ' + mineAmt + '.)' : ' (Your bid of ' + mineAmt + ' comes back.)';
      }
      log.add(msg);
      if (e.bidders.includes(0)) DP.toast(msg, 2600);
      render();
      await DP.sleep(800); if (my !== gen) return;
    }
  }

  /** Result dialog for the player in seat `seat`. rk rows: {idx, rank, bingos, filled, coins}; names by seat. */
  function resultDialog(rk, seat, names, onAgain) {
    const mineRow = rk.find((r) => r.idx === seat);
    const win = mineRow.rank === 1;
    const shared = win && rk.filter((r) => r.rank === 1).length > 1;
    const nm = (i) => (i === seat ? (mode === 'net' ? names[i] + ' (you)' : 'You') : names[i]);
    const rows = rk.map((r) => '<tr class="' + (r.idx === seat ? 'me' : '') + '"><td>' + r.rank + '</td><td>' + DP.esc(nm(r.idx)) +
      '</td><td>' + r.bingos + '</td><td>' + r.filled + '</td><td>' + r.coins + '</td></tr>').join('');
    const html = '<p>' + (win ? (shared ? 'You share first place!' : 'You finish first!') : 'You finish ' + ordinal(mineRow.rank) + '.') +
      (!win && rk.every((r) => r.rank <= mineRow.rank) ? ' You finished last: on the show, that means elimination.' : '') + '</p>' +
      '<table class="ab-result"><tr><th>#</th><th>Player</th><th>Bingos</th><th>Filled</th><th>Coins left</th></tr>' + rows + '</table>';
    DP.showResult({ win, title: win ? 'Bingo champion' : 'Outbid', html, onAgain });
  }

  function finish() {
    const rk = E.ranking(st);
    const names = st.players.map((p, i) => (mode === 'net' ? p.name : pname(i)));
    log.add('Game over. Final coin values revealed.');
    if (mode === 'net') {
      phase = 'over'; pushViews();
      const data = { rk: rk.map((r) => ({ idx: r.idx, rank: r.rank, bingos: r.bingos, filled: r.filled, coins: r.coins })), names };
      room.push('*', 'result', data);
      fill(ui.actions, h('button', { class: 'dp-btn primary block', onclick: netAgain }, 'Play again'));
      return resultDialog(data.rk, me, names, netAgain);
    }
    fill(ui.actions, h('button', { class: 'dp-btn primary block', onclick: start }, 'Play again'));
    resultDialog(rk, 0, names, start);
  }
  const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][n] || 'th');

  function buildLayout() {
    DP.clear(app.main);
    ui.status = h('div', { class: 'dp-status' });
    ui.mine = h('div', { class: 'dp-card' });
    ui.actions = h('div', { class: 'dp-card ab-actions' });
    ui.opps = h('div', { class: 'ab-opps' });
    const wrap = h('div', { class: 'dp-stack' }, ui.status, ui.mine, ui.actions, ui.opps);
    app.main.appendChild(wrap);
    log = DP.log(wrap);
    if (mode === 'net' && room.role === 'host') { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  async function start() {
    const my = ++gen;
    keyHandler = null; decl = null; busy = false; waitingOn = new Set();
    if (mode === 'net') {
      seatIds = room.players.map((p) => p.id);
      const names = room.players.map((p) => p.name).concat(DP.botNames(SEATS - room.players.length));
      while (seatIds.length < SEATS) seatIds.push(null);
      me = 0;
      st = E.createGame({ names });
    } else {
      st = E.createGame({ names: ['You'].concat(DP.botNames(BOTS)) });
    }
    buildLayout();
    if (mode === 'net') log.add('New game: ' + room.players.length + ' players and ' + (SEATS - room.players.length) + ' bots, 10 rounds, 30 coins each.');
    else log.add('New game: 5 players, 10 rounds, 30 coins each.');
    render();
    while (!st.over) {
      await playRound(my);
      if (my !== gen) return;
    }
    decl = null;
    render();
    finish();
  }

  function netAgain() {
    if (room.role === 'host') start();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- LAN client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    buildLayout();
    DPNet.waiting(ui.actions, 'Connected. Waiting for ' + room.hostName + ' to start…');
    let askToken = 0;
    const apply = (v) => {
      st = { round: v.round, rounds: v.rounds, over: v.over, players: v.players };
      me = v.me; decl = v.decl; phase = v.phase; waitNames = v.waiting || [];
    };
    room.on('view', (v) => { apply(v); render(); idleActions(); });
    room.on('log', (m) => log.add(m));
    room.on('toast', (m) => DP.toast(m, 2600));
    room.on('result', (r) => { phase = 'over'; busy = false; idleActions(); resultDialog(r.rk, me, r.names, netAgain); });
    room.on('cancel', () => { askToken++; busy = false; keyHandler = null; idleActions(); });
    const answer = (fn) => async (v, ask) => {
      apply(v); busy = true; render();
      const t = ++askToken;
      const val = await fn();
      if (t === askToken) { busy = false; idleActions(); }
      return val;
    };
    room.onAsk('declare', answer(() => askDeclare(gen)));
    room.onAsk('bid', answer(() => askBid(gen, decl[me])));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-auction-bingo', min: 2, max: SEATS });
    if (!r) return start();
    room = r; mode = 'net';
    if (room.role === 'host') start(); else netClient();
  })();
})();
