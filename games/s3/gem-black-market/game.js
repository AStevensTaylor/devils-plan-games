(function () {
  'use strict';
  const { h } = DP;
  const E = window.GemMarketEngine;

  const SYM = { diamond: '◆', gold: '●', silver: '●', copper: '●', bomb: '💣' };
  const KIND_NAME = { diamond: 'Diamond', gold: 'Gold', silver: 'Silver', copper: 'Copper', bomb: 'Bomb' };
  const cardText = (id) => { const c = E.DECK[id]; return c.kind === 'bomb' ? '💣 Bomb ' + c.value : SYM[c.kind] + ' ' + KIND_NAME[c.kind] + ' ' + c.value; };

  const RULES = `
<p><strong>Goal:</strong> eight dealers trade hidden gem cards on the black market. You are paired with a secret-sharing <strong>buddy</strong>.
After 3 hands, each pair's score is <strong>your points × your buddy's points</strong>. Finish in the <strong>top 2 of the 4 pairs</strong> to win.</p>
<h3>The cards (12 in total)</h3>
<ul>
  <li><span style="color:#38bfe0">◆ Diamond 5</span> ×2 · <span style="color:var(--gold)">● Gold 4</span> ×2 · ● Silver 3 ×3 · <span style="color:#c9783f">● Copper 2</span> ×3</li>
  <li>💣 Bomb −4 ×1 · 💣 Bomb −6 ×1</li>
</ul>
<h3>Setup (each hand)</h3>
<ul>
  <li>The 8 players sit in a drawn play order. Every player gets one face-down card, 3 cards go face-down to the <strong>Buyer</strong>, and 1 goes face-down to the <strong>Trash</strong>.</li>
  <li>You look at your own card. You and your buddy also secretly see each other's card.</li>
  <li>Everyone starts the game with 10 points.</li>
</ul>
<h3>Turns</h3>
<ul>
  <li>Going around the table in play order, each player takes a turn. There are <strong>2 full rounds</strong>, so everyone acts twice per hand.</li>
  <li>At the start of your turn you look at your current card, which someone may have swapped since you last saw it. Then do one of the following:
    <ul>
      <li><strong>Keep</strong> your card.</li>
      <li><strong>Swap</strong> it, without looking first, with another player's card, with one of the 3 Buyer cards, or with the Trash card. You then see the card you received.</li>
    </ul></li>
  <li>If you swap with a <strong>player</strong> and receive a Bomb, you pay a <strong>−2 penalty</strong> on the spot. The penalty is announced, so everyone learns that card is a bomb. Taking a bomb from the Buyer or the Trash has no penalty.</li>
  <li>Every swap is public (everyone sees who swapped with what), but the cards stay face-down. The board shows every card you have seen, wherever it has moved since.</li>
</ul>
<h3>Scoring (after the 2nd round)</h3>
<ul>
  <li>All cards are revealed.</li>
  <li><strong>Gem:</strong> its number × how many Buyer cards show the <em>same gem</em>. For example, Silver 3 with two Silvers in the Buyer scores 6. No match scores 0.</li>
  <li><strong>Bomb:</strong> −4 or −6. Whoever holds the <strong>−6 bomb starts</strong> the next hand. Otherwise the next player in order starts.</li>
  <li>Cards in the Buyer and Trash score for nobody. Putting a card into the Buyer changes what the Buyer wants.</li>
</ul>
<h3>End of the game</h3>
<ul>
  <li>After 3 hands, each pair multiplies its two totals. A negative total counts as 0. The pairs are ranked by this product.</li>
  <li>If your pair ranks 1st or 2nd (ties share a rank), you win. If it ranks 3rd or 4th, you lose.</li>
</ul>
<h3>House rules</h3>
<ul>
  <li>The exact deck (values and counts), 8 players, 3 hands, the 10-point start, and the top-2 win line are our own choices.</li>
  <li>The source is ambiguous about who pays the −2 bomb penalty. Here, the player who <em>takes</em> a bomb by swapping with another player pays it.</li>
  <li>Buddies are fixed random pairs that everyone can see. Buddies peek at each other's dealt card. Negative totals count as 0 when multiplied.</li>
  <li>Keyboard: <kbd>K</kbd> keeps your card, <kbd>Enter</kbd> confirms the selected swap, and <kbd>Tab</kbd> moves between cards.</li>
</ul>`;

  const app = DP.mount({ id: 's3-gem-black-market', rules: RULES });

  // g: engine state (host / local only). view: what THIS screen may see (built by viewFor on the host, received on a client).
  let g, names, me, token = 0, selected = null, humanResolve = null, flashLoc = -1;
  let view = null;
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room in net mode
  let seatIds = [];      // net host: DPNet player id per seat, or null for a bot seat
  let gameId = 0;
  let els = {};
  const remote = (i) => mode === 'net' && room && room.role === 'host' && seatIds[i] != null && seatIds[i] !== 'host';

  function buildLayout() {
    DP.clear(app.main);
    els = {};
    els.status = h('div', { class: 'dp-status' });
    els.seatsLabel = h('div', { class: 'gbm-section-label' }, 'Table (play order)');
    els.seats = h('div', { class: 'gbm-grid' });
    els.marketLabel = h('div', { class: 'gbm-section-label' }, 'Buyer & Trash');
    els.market = h('div', { class: 'gbm-grid' });
    els.legend = h('div', { class: 'gbm-legend' }, 'Deck: ◆ Diamond 5 ×2 · ● Gold 4 ×2 · ● Silver 3 ×3 · ● Copper 2 ×3 · 💣 −4 · 💣 −6. Gem score = number × matching Buyer cards.');
    els.prompt = h('div', { class: 'gbm-prompt' });
    els.actions = h('div', { class: 'gbm-actions' });
    const wrap = h('div', { class: 'dp-stack' }, els.status, els.seatsLabel, els.seats, els.marketLabel, els.market, els.legend,
      h('div', { class: 'dp-card dp-stack' }, els.prompt, els.actions));
    app.main.appendChild(wrap);
    els.log = DP.log(app.main);
    els.log.el.style.marginTop = '12px';
  }

  function start() {
    mode = 'local';
    token++;
    const bots = DP.botNames(7);
    names = DP.shuffle(['You'].concat(bots));
    me = names.indexOf('You');
    g = E.newGame({ names, humanIndex: me });
    selected = null; humanResolve = null; view = null;
    buildLayout();
    tell((s) => 'Play order drawn. Your buddy is ' + names[g.players[s].buddy] + '. Your final score = your points × their points.');
    run(token);
  }

  /** Net host: humans take seats, bots fill the rest; seating (play order) is shuffled like the local draw. */
  function newNetGame() {
    mode = 'net';
    token++;
    gameId++;
    room.cancelAsks();
    const humans = room.players.map((p) => ({ id: p.id, name: p.name }));
    const bots = DP.botNames(E.NUM_PLAYERS - humans.length).map((n) => ({ id: null, name: n }));
    const seats = DP.shuffle(humans.concat(bots));
    names = seats.map((s) => s.name);
    seatIds = seats.map((s) => s.id);
    me = seatIds.indexOf('host');
    g = E.newGame({ names, humanIndex: me });
    selected = null; humanResolve = null; view = null;
    buildLayout();
    room.push('*', 'newgame', { gameId });
    tell((s) => 'Play order drawn. Your buddy is ' + names[g.players[s].buddy] + '. Your final score = your points × their points.');
    run(token);
  }

  /** Add a log line on this screen and send each remote seat its own version (lines may mention that seat's secrets). */
  function tell(fn) {
    [].concat(fn(me)).forEach((l) => els.log.add(l));
    if (mode === 'net' && room.role === 'host') seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'log', [].concat(fn(i))); });
  }

  // ---------- views ----------
  /** Everything seat `seat` may see: only card identities that seat has seen (or all, at the reveal). No RNG, no hidden deal. */
  function viewFor(seat, reveal) {
    const hs = g.handState;
    const cards = [];
    for (let loc = 0; loc < E.NUM_LOCS; loc++) {
      const id = hs.at[loc];
      const known = !!reveal || hs.seen[seat].has(id);
      cards.push({ id: known ? id : null, flag: !known && hs.bombFlag.has(id) });
    }
    return {
      gameId, me: seat, names: names.slice(), hand: g.hand, round: hs.done ? E.PASSES : E.passNumber(g),
      done: hs.done, reveal: !!reveal, cur: E.currentPlayer(g), starter: g.starter, over: g.over,
      players: g.players.map((p) => ({ total: p.total, buddy: p.buddy })), penalty: hs.penalty.slice(), cards, flashLoc,
      lastHand: reveal && g.history.length ? JSON.parse(JSON.stringify(g.history[g.history.length - 1])) : null,
    };
  }

  // ---------- rendering ----------
  function cardNode(c) {
    if (c.id != null) {
      const d = E.DECK[c.id];
      return h('div', { class: 'gbm-card face ' + d.kind, 'aria-label': cardText(c.id) },
        h('span', { class: 'sym' }, SYM[d.kind]), h('span', null, String(d.value)));
    }
    if (c.flag) return h('div', { class: 'gbm-card flagged', 'aria-label': 'known bomb' }, h('span', { class: 'sym' }, '💣'), h('span', null, '?'));
    return h('div', { class: 'gbm-card', 'aria-label': 'face-down card' }, h('span', { class: 'sym' }, '?'));
  }

  function render(reveal) {
    view = viewFor(me, reveal);
    renderView();
    if (mode === 'net' && room.role === 'host') seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i, reveal)); });
  }

  function renderView() {
    const v = view;
    if (!v || !els.status) return;
    const reveal = v.reveal;
    const cur = v.cur;
    const myTurn = cur === me && !reveal && !!humanResolve;
    const bud = v.players[me].buddy;

    DP.clear(els.status);
    const product = Math.max(0, v.players[me].total) * Math.max(0, v.players[bud].total);
    els.status.append(
      h('span', { class: 'dp-pill accent' }, 'Hand ' + v.hand + '/' + E.HANDS),
      h('span', { class: 'dp-pill' }, v.done ? 'Reveal' : 'Round ' + v.round + '/' + E.PASSES),
      h('span', { class: 'dp-pill' }, 'You ' + v.players[me].total),
      h('span', { class: 'dp-pill good' }, '🤝 ' + names[bud] + ' ' + v.players[bud].total),
      h('span', { class: 'dp-pill' }, 'Pair × ' + product));

    DP.clear(els.seats);
    for (let p = 0; p < E.NUM_PLAYERS; p++) {
      const cls = ['gbm-tile'];
      if (p === me) cls.push('me');
      if (p === bud) cls.push('buddy');
      if (p === cur && !v.done) cls.push('turn');
      if (selected === p) cls.push('sel');
      if (v.flashLoc === p) cls.push('flash');
      const sub = [p === me ? 'you' : p === bud ? 'buddy' : null, p === v.starter ? 'starts' : null].filter(Boolean).join(' · ');
      els.seats.appendChild(h('button', {
        class: cls.join(' '), disabled: !myTurn || p === me,
        'aria-label': names[p] + (p === me ? ' (your card)' : ''),
        onclick: () => select(p),
      }, h('span', { class: 'gbm-name' }, (p + 1) + '. ' + names[p]),
      h('span', { class: 'gbm-sub' }, v.players[p].total + ' pts' + (v.penalty[p] ? ' (−' + v.penalty[p] + ')' : '')),
      cardNode(v.cards[p]),
      h('span', { class: 'gbm-sub' }, sub || ' ')));
    }

    DP.clear(els.market);
    E.BUYER.concat([E.TRASH]).forEach((loc) => {
      const cls = ['gbm-tile'];
      if (selected === loc) cls.push('sel');
      if (v.flashLoc === loc) cls.push('flash');
      els.market.appendChild(h('button', {
        class: cls.join(' '), disabled: !myTurn, 'aria-label': E.locLabel(loc, names), onclick: () => select(loc),
      }, h('span', { class: 'gbm-name' }, loc === E.TRASH ? '🗑 Trash' : '🛒 Buyer ' + (loc - 7)),
      cardNode(v.cards[loc])));
    });

    renderActions();
  }

  function renderActions() {
    const v = view;
    const cur = v.cur;
    DP.clear(els.prompt); DP.clear(els.actions);
    if (v.reveal || v.done) {
      els.prompt.textContent = 'All cards revealed.';
      // Net clients see the hand table inline (the host paces with its own dialog).
      if (mode === 'net' && room.role === 'client' && v.reveal && v.lastHand) {
        els.prompt.appendChild(handTable(v.lastHand, v.players[me].buddy, v.over));
        els.prompt.appendChild(h('p', { class: 'dp-small dp-muted' }, 'Waiting for ' + room.hostName + ' to continue…'));
      }
      return;
    }
    if (cur !== me) { els.prompt.textContent = names[cur] + ' is thinking…'; return; }
    if (!humanResolve) { els.prompt.textContent = 'Your turn is coming up…'; return; }
    const myCard = v.cards[me].id;
    els.prompt.append('Your turn. Your card: ', h('strong', null, myCard == null ? '?' : cardText(myCard)),
      '. Tap a player, Buyer card or the Trash to swap with it, or keep your card.');
    const swapBtn = h('button', { class: 'dp-btn primary', disabled: selected == null, onclick: confirmSwap },
      selected == null ? 'Swap…' : 'Swap with ' + E.locLabel(selected, names));
    const keepBtn = h('button', { class: 'dp-btn', onclick: () => finishHuman({ type: 'keep' }) }, 'Keep (K)');
    els.actions.append(swapBtn, keepBtn);
  }

  function select(loc) {
    if (!view || view.cur !== me || !humanResolve || loc === me) return;
    selected = selected === loc ? null : loc;
    renderView();
  }
  function confirmSwap() { if (selected != null) finishHuman({ type: 'swap', loc: selected }); }
  function finishHuman(act) {
    if (!humanResolve) return;
    const r = humanResolve; humanResolve = null; selected = null;
    r(act);
    if (mode === 'net' && room.role === 'client') renderView();
  }

  document.addEventListener('keydown', (e) => {
    if (!humanResolve || document.querySelector('.dp-modal-backdrop')) return;
    if (e.key === 'k' || e.key === 'K') { e.preventDefault(); finishHuman({ type: 'keep' }); }
    else if (e.key === 'Enter' && selected != null && !(e.target && e.target.classList && e.target.classList.contains('gbm-tile'))) { e.preventDefault(); confirmSwap(); }
  });

  // ---------- narration (from seat s's point of view) ----------
  function narrate(s, ev, receivedId) {
    const out = [];
    const who = ev.actor === s ? 'You' : names[ev.actor];
    if (ev.type === 'keep') { out.push(who + (ev.actor === s ? ' kept your card.' : ' kept their card.')); return out; }
    const target = ev.loc === s ? 'you' : E.locLabel(ev.loc, names);
    let msg = who + ' swapped with ' + target + '.';
    if (ev.actor === s) msg += ' You received ' + cardText(receivedId) + '.';
    out.push(msg);
    if (ev.penalty) out.push('💥 ' + who + ' took a bomb from ' + target + ' and ' + (ev.actor === s ? 'pay' : 'pays') + ' −' + ev.penalty + '!');
    return out;
  }

  const validAct = (a, p) => a && (a.type === 'keep' || (a.type === 'swap' && Number.isInteger(a.loc) && a.loc >= 0 && a.loc < E.NUM_LOCS && a.loc !== p));

  /** One turn for seat p: this screen's human, a remote device (bot takes over if it drops), or a bot. */
  async function decide(p) {
    if (p === me) {
      const pending = new Promise((res) => { humanResolve = res; });
      render(false);
      return pending;
    }
    if (remote(p)) {
      render(false);
      const bot = () => E.botChoose(g);
      const a = await room.ask(seatIds[p], 'turn', viewFor(p, false), { fallback: bot });
      return validAct(a, p) ? { type: a.type, loc: a.loc } : bot();
    }
    render(false);
    await DP.sleep(650);
    return E.botChoose(g);
  }

  // ---------- main loop ----------
  async function run(tk) {
    while (!g.over) {
      E.startHand(g);
      selected = null; flashLoc = -1;
      const hs0 = g.handState;
      tell((s) => '— Hand ' + g.hand + ': ' + (s === g.starter ? 'You start' : names[g.starter] + ' starts') + '. Your card: ' + cardText(hs0.at[s]) + '. Your buddy holds ' + cardText(hs0.at[g.players[s].buddy]) + '.');
      render(false);
      await DP.sleep(500);
      if (tk !== token) return;
      while (!g.handState.done) {
        const p = E.currentPlayer(g);
        const act = await decide(p);
        if (tk !== token) return;
        const ev = E.applyAction(g, act);
        const received = act.type === 'swap' ? g.handState.at[ev.actor] : null;
        tell((s) => narrate(s, ev, received));
        flashLoc = act.type === 'swap' ? act.loc : -1;
        render(false);
        await DP.sleep(p === me ? 250 : 450);
        if (tk !== token) return;
        flashLoc = -1;
      }
      const res = E.scoreHand(g);
      render(true);
      tell((s) => logHand(res, s));
      await DP.sleep(600);
      if (tk !== token) return;
      await DP.modal({
        title: 'Hand ' + res.hand + ' revealed', body: handTable(res, g.players[me].buddy, g.over), dismissable: false,
        buttons: [{ label: g.over ? 'Final results' : 'Next hand', value: true, primary: true }],
      });
      if (tk !== token) return;
    }
    finish();
  }

  function logHand(res, s) {
    const mine = res.rows[s];
    return ['Buyer wants: ' + res.buyer.map(cardText).join(', ') + '. Trash: ' + cardText(res.trash) + '.',
      'You scored ' + fmt(mine.delta) + ' this hand (total ' + mine.total + ').'];
  }
  const fmt = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);

  function handTable(res, bud, over) {
    const tbody = h('tbody');
    res.rows.forEach((r) => {
      tbody.appendChild(h('tr', null,
        h('td', null, names[r.p] + (r.p === me ? ' (you)' : '') + (r.p === bud ? ' 🤝' : '')),
        h('td', null, cardText(r.card)),
        h('td', { class: 'num' }, r.penalty ? '−' + r.penalty : ''),
        h('td', { class: 'num ' + (r.delta > 0 ? 'gbm-pos' : r.delta < 0 ? 'gbm-neg' : '') }, fmt(r.delta)),
        h('td', { class: 'num' }, String(r.total))));
    });
    return h('div', null,
      h('p', null, 'Buyer: ' + res.buyer.map(cardText).join(', ') + '. Trash: ' + cardText(res.trash) + '.'),
      h('table', { class: 'gbm-table' },
        h('thead', null, h('tr', null, h('th', null, 'Player'), h('th', null, 'Card'), h('th', { class: 'num' }, 'Pen.'), h('th', { class: 'num' }, 'Δ'), h('th', { class: 'num' }, 'Total'))),
        tbody),
      over ? null : h('p', { class: 'dp-small dp-muted', style: { marginTop: '8px' } }, names[res.nextStarter] + ' starts the next hand.'));
  }

  function finish() {
    const st = E.standings(g);
    const totals = g.players.map((p) => p.total);
    if (mode === 'net') {
      room.push('*', 'result', { st, totals, names });
      showFinal(st, totals, netAgain);
    } else showFinal(st, totals, start);
  }

  /** Result dialog for the seat on this screen (me). */
  function showFinal(st, totals, onAgain) {
    const mine = st.find((pr) => pr.members.includes(me));
    const win = mine.rank <= 2;
    const lines = st.map((pr) => {
      const label = pr.members.map((m) => DP.esc(names[m]) + (mode === 'net' && m === me ? ' [you]' : '') + ' (' + totals[m] + ')').join(' × ');
      const isMe = pr.members.includes(me);
      return '<li>' + (isMe ? '<strong>' : '') + '#' + pr.rank + ' ' + label + ' = ' + pr.product + (isMe ? '</strong>' : '') + '</li>';
    }).join('');
    els.log.add('Final: your pair ranked #' + mine.rank + ' with ' + mine.product + '.');
    const title = mine.rank === 1 ? 'Top dealers!' : mine.rank === 2 ? 'You survived' : mine.rank === 3 ? 'Out of the market' : 'Eliminated';
    DP.showResult({
      win, title,
      html: '<p>Your pair ranked <strong>#' + mine.rank + '</strong> of 4. You win if your pair finishes in the top 2.</p><ol style="list-style:none;padding-left:0">' + lines + '</ol>',
      onAgain,
    });
  }

  function netAgain() {
    if (room.role === 'host') newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- LAN client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    buildLayout();
    DPNet.waiting(els.prompt, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => { view = v; names = v.names; me = v.me; };
    let clientGame = null;
    room.on('newgame', (d) => {
      // a new game in the same room: drop the old result dialog and log (ignore replays of the current game on reconnect)
      if (d && d.gameId === clientGame) return;
      const replay = clientGame != null;
      clientGame = d && d.gameId;
      if (replay) document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
      humanResolve = null; selected = null; view = null;
      els.log.clear();
      DPNet.waiting(els.prompt, 'Waiting for ' + room.hostName + '…');
    });
    room.on('view', (v) => { apply(v); renderView(); });
    room.on('log', (lines) => [].concat(lines).forEach((l) => els.log.add(String(l))));
    room.on('result', (r) => { names = r.names; showFinal(r.st, r.totals, netAgain); });
    room.on('cancel', () => { humanResolve = null; selected = null; renderView(); });
    room.onAsk('turn', (v) => { apply(v); selected = null; return new Promise((res) => { humanResolve = res; renderView(); }); });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-gem-black-market', min: 2, max: E.NUM_PLAYERS });
    if (!r) return start();
    room = r;
    if (room.role === 'host') newNetGame(); else netClient();
  })();
})();
