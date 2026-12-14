(function () {
  'use strict';
  const { h } = DP;
  const E = window.DoubtBetEngine;

  const CNAME = { red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue', purple: 'Purple', rainbow: 'Rainbow' };
  const CLETTER = { red: 'R', yellow: 'Y', green: 'G', blue: 'B', purple: 'P', rainbow: '★' };

  const RULES = `
<p><b>Goal:</b> don't go broke. Five players (you and 4 bots) bet on how many cards of a colour are on the table. A player with no Pieces <i>and</i> no slots left is eliminated. The game ends when only <b>3 players</b> remain. You win if you are one of them, and finishing with the most wealth is the best result.</p>
<h3>Setup</h3>
<ul>
<li>Everyone starts with <b>${E.START_PIECES} Pieces</b> and <b>${E.START_SLOTS} card slots</b>.</li>
<li>The deck has ${E.PER_COLOR} each of <b>red, yellow, green, blue, purple</b> and ${E.RAINBOWS} <b>rainbow</b> cards. A <b>rainbow card counts as one of every colour.</b></li>
<li>At the start of every round the whole deck is reshuffled and each player gets one card per slot they still own.</li>
<li><b>You can see everyone else's cards but not your own</b>, and the bots are in the same position. They can see your cards.</li>
</ul>
<h3>Predicting</h3>
<ul>
<li>The opener names a <b>colour</b> and a <b>quantity</b>, for example "at least 6 Blue among all cards on the table", and puts a <b>stake</b> of 1 or more on it. That player is now the <b>bettor</b>.</li>
<li>Going clockwise, the next player either:
  <ul><li><b>Accepts</b> by making a new prediction with a <b>higher quantity</b> (any colour) and their own stake. They become the bettor, and the old bettor's stake is no longer at risk; or</li>
  <li><b>Doubts</b>, which starts a duel with the current bettor.</li></ul></li>
<li>If the quantity is already as high as the number of cards on the table, the next player must doubt.</li>
</ul>
<h3>The duel (poker-style)</h3>
<ul>
<li>The challenger either <b>calls</b> (matches the bettor's stake) or <b>raises</b> (bets more).</li>
<li>Then the players alternate: <b>call</b>, <b>raise</b> or <b>fold</b>. A fold hands the other player the folder's bet, with no reveal.</li>
<li>When the bets are equal, every card is revealed. If the prediction is true (the count is at least the quantity), the <b>bettor</b> wins the challenger's bet. Otherwise the <b>challenger</b> wins the bettor's bet.</li>
<li>The loser of the duel opens the next round.</li>
</ul>
<h3>Pieces and slot chips</h3>
<ul>
<li>Your wealth is Pieces + slots. Bets are paid in Pieces first. When you run out of Pieces you pay with <b>slot chips</b>: each one is worth 1 and costs you a card slot for the rest of the game. The winner receives it as a Piece.</li>
<li>From the end of <b>round 15</b>, everyone forfeits 1 (Piece first, otherwise a slot) every 5 rounds (rounds 15, 20, 25).</li>
</ul>
<h3>House rules (to fill gaps in the show's rules)</h3>
<ul>
<li><b>5 players</b>, ${E.START_PIECES} Pieces + ${E.START_SLOTS} slots each, and the deck mix above.</li>
<li>Quantities mean "<b>at least</b> N". Each round is one prediction chain ending in one duel.</li>
<li>Payments are automatic, Pieces first and then slots.</li>
<li>Duel bets are capped at the poorer duellist's total wealth. A duel allows at most ${E.MAX_RAISES} raises, after which only call or fold are possible. A challenger can't fold on their first action.</li>
<li>From <b>round 30</b> onward the forfeit happens every round, so the game always ends.</li>
<li>If you are eliminated the game ends immediately. In network play it continues until every human player is out (or 3 players remain).</li>
</ul>
<h3>Controls</h3>
<p>Tap a colour, adjust quantity and stake, then <b>Predict</b> or <b>Doubt</b>. Keyboard: <b>1–5</b> pick a colour, <b>↑/↓</b> change the quantity, <b>Enter</b> predicts, calls or continues, and <b>D</b> doubts.</p>
`;

  const app = DP.mount({ id: 's2-doubt-and-bet', rules: RULES });

  let gen = 0;
  let s, ui, log, els, humanResolve = null, keyHandler = null;

  // ----- network play -----
  let mode = 'local';            // 'local' | 'net'
  let room = null;               // DPNet room in net mode
  let seatIds = [];              // net host: DPNet player id per seat (null = bot)
  let isHuman = [true, false, false, false, false];
  let me = 0;                    // seat shown on this screen
  const remote = (i) => mode === 'net' && room.role === 'host' && seatIds[i] != null && seatIds[i] !== 'host';
  const isHost = () => mode !== 'net' || room.role === 'host';

  // Text helpers take an optional viewer seat v (defaults to this screen) so log lines can be personalised per device.
  const name = (i, v = me) => i === v ? 'You' : s.players[i].name;
  const vb = (i, s3, s1, v = me) => name(i, v) + ' ' + (i === v ? s1 : s3);
  const poss = (i, v = me) => i === v ? 'your' : name(i, v) + "'s";
  const predText = (p) => `≥ ${p.qty} ${CNAME[p.color]}`;
  const SPEED = 650;

  /** Log entry {t, b, c, rv} -> DOM node (same look as before). */
  function logNode(e) {
    if (e.rv) {
      return h('span', null, 'There are ', h('b', null, e.rv.actual + ' ' + CNAME[e.rv.color]), ' (needed ' + e.rv.qty + '): the prediction is ',
        h('b', { class: e.rv.correct ? 'db-good' : 'db-bad' }, e.rv.correct ? 'TRUE' : 'FALSE'), '.');
    }
    return e.b ? h('b', e.c ? { class: e.c } : null, e.t) : e.t;
  }
  /** Add a log line. f(v) builds the entry for viewer seat v; remote seats get their own version. */
  function say(f) {
    log.add(logNode(f(me)));
    if (mode === 'net' && room.role === 'host') seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'log', f(i)); });
  }
  const line = (fn, b, c) => (v) => ({ t: fn(v), b, c });

  function cardEl(color, hidden, hl) {
    if (hidden) return h('div', { class: 'db-card back', 'aria-label': 'hidden card' }, '?');
    return h('div', { class: 'db-card c-' + color + (hl ? ' hl' : ''), title: CNAME[color], 'aria-label': CNAME[color] }, CLETTER[color]);
  }

  function render() {
    // status
    const mine = s.players[me];
    DP.clear(els.status);
    els.status.append(
      mode === 'net' ? h('span', { class: 'dp-pill accent' }, 'You: ' + mine.name) : '',
      h('span', { class: 'dp-pill accent' }, 'Round ' + s.round),
      h('span', { class: 'dp-pill' }, '🪙 ' + mine.pieces),
      h('span', { class: 'dp-pill' }, '▭ ' + mine.slots + ' slots'),
      h('span', { class: 'dp-pill' }, '👥 ' + E.alivePlayers(s).length + ' left'),
      E.taxDue(s.round) ? h('span', { class: 'dp-pill bad' }, 'Forfeit this round') : '',
    );
    // table
    DP.clear(els.table);
    const d = ui.duel;
    s.players.forEach((p, i) => {
      const tags = [];
      if (!p.alive) tags.push(h('span', { class: 'db-tag out' }, 'OUT'));
      if (ui.turn === i && !d && !ui.reveal) tags.push(h('span', { class: 'db-tag turn' }, 'to act'));
      if (d && d.bettor === i) tags.push(h('span', { class: 'db-tag bet' }, 'Bettor ' + d.bet[i]));
      else if (!d && ui.bettor === i && ui.cur) tags.push(h('span', { class: 'db-tag bet' }, 'Bettor'));
      if (d && d.challenger === i) tags.push(h('span', { class: 'db-tag ch' }, 'Doubter ' + d.bet[i]));
      const showOwn = ui.reveal || i !== me;
      const cards = p.cards.map((c) => cardEl(c, !showOwn || c == null, ui.reveal && ui.cur && E.matches(c, ui.cur.color)));
      const cls = 'db-seat' + (i === me ? ' me' : '') + (!p.alive ? ' dead' : '') +
        ((ui.turn === i && !ui.reveal) || (d && d.toAct === i && !d.done) ? ' active' : '');
      const who = i === me ? (mode === 'net' ? 'You (' + p.name + ')' : 'You') : p.name;
      els.table.appendChild(h('div', { class: cls },
        h('div', { class: 'db-who' },
          h('div', { class: 'db-name' }, who, ' ', tags),
          h('div', { class: 'db-wealth dp-small dp-muted' }, '🪙 ' + p.pieces + ' · ▭ ' + p.slots)),
        h('div', { class: 'db-cards' }, cards.length ? cards : h('span', { class: 'dp-small dp-muted' }, p.alive ? 'no slots' : ''))));
    });
    // prediction banner
    DP.clear(els.pred);
    if (ui.cur) {
      els.pred.append(h('div', { class: 'db-pred' },
        h('span', { class: 'db-swatch c-' + ui.cur.color }), ' ',
        h('b', null, name(ui.bettor)), ui.bettor === me ? ' predict ' : ' predicts ', h('b', null, predText(ui.cur)),
        d ? null : h('span', { class: 'dp-muted' }, ' (stake ' + ui.cur.stake + ')')));
    } else if (ui.turn >= 0) {
      els.pred.append(h('div', { class: 'db-pred dp-muted' }, 'No prediction yet. ' + vb(ui.turn, 'opens', 'open') + '.'));
    }
    // visible counts helper
    if (mine.alive && !ui.reveal) {
      const vis = E.visibleCounts(s, me);
      els.pred.append(h('div', { class: 'db-vis dp-small' },
        h('span', { class: 'dp-muted' }, 'You see: '),
        E.COLORS.map((c) => h('span', { class: 'db-vchip' }, h('span', { class: 'db-swatch c-' + c }), vis[c])),
        h('span', { class: 'dp-muted' }, ' + your ' + mine.cards.length + ' hidden · ' + E.totalCards(s) + ' on table')));
    }
    if (mode === 'net' && room.role === 'host') seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  /**
   * What seat v may see: everyone's cards EXCEPT their own (until a showdown reveal), public wealth, the
   * prediction chain and the duel. Bot personalities and the host's UI picks are not sent.
   */
  function viewFor(v) {
    const players = s.players.map((p, i) => ({
      name: p.name, pieces: p.pieces, slots: p.slots, alive: p.alive, outRound: p.outRound,
      cards: (i === v && !ui.reveal) ? p.cards.map(() => null) : p.cards.slice(),
    }));
    const u = {
      turn: ui.turn, cur: ui.cur ? { color: ui.cur.color, qty: ui.cur.qty, stake: ui.cur.stake } : null, bettor: ui.bettor,
      duel: ui.duel ? JSON.parse(JSON.stringify(ui.duel)) : null, reveal: !!ui.reveal,
    };
    return { s: { players, round: s.round, over: !!s.over }, ui: u, me: v, waitNext: !!ui.waitNext };
  }

  function waitHuman() { return new Promise((r) => { humanResolve = r; }); }
  function resolveHuman(v) { const r = humanResolve; humanResolve = null; if (r) r(v); }

  function setActions(nodes) { DP.clear(els.actions); els.actions.append(...[].concat(nodes)); }

  // ----- human prediction controls -----
  function humanBidUI() {
    const cur = ui.cur;
    const mine = s.players[me];
    const w = E.wealth(mine);
    const maxQ = E.maxQty(s);
    const forced = E.mustDoubt(s, cur);
    const vis = E.visibleCounts(s, me);
    const minQ = cur ? cur.qty + 1 : 1;
    let color = ui.pickColor || E.COLORS.slice().sort((a, b) => vis[b] - vis[a])[0];
    let qty = DP.clamp(ui.pickQty || (cur ? cur.qty + 1 : Math.max(1, vis[color])), minQ, maxQ);
    let stake = DP.clamp(ui.pickStake || 1, 1, w);

    const draw = () => {
      qty = DP.clamp(qty, minQ, maxQ); stake = DP.clamp(stake, 1, w);
      ui.pickColor = color; ui.pickQty = qty; ui.pickStake = stake;
      const colorRow = h('div', { class: 'db-colors', role: 'radiogroup', 'aria-label': 'Colour' },
        E.COLORS.map((c, k) => h('button', {
          class: 'db-cbtn c-' + c + (c === color ? ' sel' : ''), role: 'radio', 'aria-checked': c === color ? 'true' : 'false',
          'aria-label': CNAME[c] + ' (' + (k + 1) + ')', onclick: () => { color = c; draw(); },
        }, CLETTER[c])));
      const stepper = (label, val, dec, inc, canDec, canInc) => h('div', { class: 'db-step' },
        h('span', { class: 'dp-small dp-muted' }, label),
        h('button', { class: 'dp-btn small db-sbtn', disabled: !canDec, onclick: dec, 'aria-label': 'decrease ' + label }, '−'),
        h('b', { class: 'db-sval' }, val),
        h('button', { class: 'dp-btn small db-sbtn', disabled: !canInc, onclick: inc, 'aria-label': 'increase ' + label }, '+'));
      const nodes = [];
      if (!forced) {
        nodes.push(colorRow,
          h('div', { class: 'dp-row db-steps' },
            stepper('Qty ≥', qty, () => { qty--; draw(); }, () => { qty++; draw(); }, qty > minQ, qty < maxQ),
            stepper('Stake', stake, () => { stake--; draw(); }, () => { stake++; draw(); }, stake > 1, stake < w)));
      } else {
        nodes.push(h('p', { class: 'dp-small' }, 'The prediction is already at the maximum possible. You must doubt.'));
      }
      const btns = h('div', { class: 'dp-row db-btns' },
        !forced ? h('button', { class: 'dp-btn primary db-grow', onclick: submitBid }, 'Predict ' + qty + ' ' + CNAME[color]) : null,
        cur ? h('button', { class: 'dp-btn db-grow db-doubt', onclick: () => resolveHuman({ type: 'doubt' }) }, 'Doubt!') : null);
      nodes.push(btns);
      setActions(nodes);
    };
    const submitBid = () => {
      const bid = { type: 'bid', color, qty, stake };
      if (E.legalBid(s, cur, bid, me)) resolveHuman(bid); else DP.toast('That prediction is not allowed.');
    };
    keyHandler = (e) => {
      if (e.key >= '1' && e.key <= '5' && !forced) { color = E.COLORS[+e.key - 1]; draw(); }
      else if (e.key === 'ArrowUp' && !forced && qty < maxQ) { qty++; draw(); e.preventDefault(); }
      else if (e.key === 'ArrowDown' && !forced && qty > minQ) { qty--; draw(); e.preventDefault(); }
      else if ((e.key === 'd' || e.key === 'D') && cur) resolveHuman({ type: 'doubt' });
      else if (e.key === 'Enter' && !forced && document.activeElement === document.body) submitBid();
    };
    draw();
  }

  function humanDuelUI() {
    const d = ui.duel;
    const o = E.duelOptions(d);
    const canRaise = o.raiseMin <= o.raiseMax;
    const role = d.bettor === me ? 'You are the bettor.' : 'You are the doubter.';
    const raises = [];
    if (canRaise) {
      const seen = new Set();
      [o.raiseMin, o.raiseMin + 2, o.raiseMax].forEach((t) => {
        if (t >= o.raiseMin && t <= o.raiseMax && !seen.has(t)) {
          seen.add(t);
          raises.push(h('button', { class: 'dp-btn', onclick: () => resolveHuman({ type: 'raise', to: t }) },
            t === o.raiseMax && t > o.raiseMin ? 'All-in ' + t : 'Raise to ' + t));
        }
      });
    }
    setActions([
      h('p', { class: 'dp-small' }, role, ' Your bet: ', h('b', null, d.bet[me]), ', theirs: ', h('b', null, d.bet[d.bettor === me ? d.challenger : d.bettor]),
        '. Max bet ', d.cap, canRaise ? '' : ' (no raises left)', '.'),
      h('div', { class: 'dp-row db-btns' },
        h('button', { class: 'dp-btn primary', onclick: () => resolveHuman({ type: 'call' }) }, 'Call ' + o.call + ' (reveal)'),
        raises,
        o.fold ? h('button', { class: 'dp-btn ghost', onclick: () => resolveHuman({ type: 'fold' }) }, 'Fold (lose ' + d.bet[me] + ')') : null),
    ]);
    keyHandler = (e) => { if (e.key === 'Enter' && document.activeElement === document.body) resolveHuman({ type: 'call' }); };
  }

  function waitingUI(msg) { keyHandler = null; setActions(h('p', { class: 'dp-muted dp-small db-wait' }, msg)); }

  async function continueUI(label) {
    const btn = h('button', { class: 'dp-btn primary block', onclick: () => resolveHuman(true) }, label);
    setActions(btn);
    keyHandler = (e) => { if (e.key === 'Enter') { e.preventDefault(); resolveHuman(true); } };
    btn.focus();
    await waitHuman();
    keyHandler = null;
  }

  // ----- decisions: local human, remote player (bot fallback), or bot -----
  const legalBidMove = (i, mv) => {
    if (!mv || typeof mv !== 'object') return null;
    if (mv.type === 'doubt') return ui.cur ? { type: 'doubt' } : null;
    if (mv.type !== 'bid') return null;
    const bid = { type: 'bid', color: mv.color, qty: +mv.qty, stake: +mv.stake };
    return E.legalBid(s, ui.cur, bid, i) ? bid : null;
  };
  const legalDuelMove = (d, act) => {
    if (!act || typeof act !== 'object') return null;
    const o = E.duelOptions(d);
    if (act.type === 'call') return { type: 'call' };
    if (act.type === 'fold') return o.fold ? { type: 'fold' } : null;
    if (act.type === 'raise' && Number.isInteger(+act.to) && +act.to >= o.raiseMin && +act.to <= o.raiseMax) return { type: 'raise', to: +act.to };
    return null;
  };
  /** kind 'bid' | 'duel'. Returns a legal move; illegal remote answers fall back to the bot. */
  async function decide(i, kind, my, waitMsg) {
    const bot = () => kind === 'bid' ? E.botBidTurn(s, i, ui.cur, Math.random) : E.botDuel(s, ui.duel, Math.random);
    const check = (mv) => kind === 'bid' ? legalBidMove(i, mv) : legalDuelMove(ui.duel, mv);
    if (remote(i)) {
      waitingUI(s.players[i].name + ' is ' + waitMsg + '…');
      const ans = await room.ask(seatIds[i], kind, viewFor(i), { fallback: bot });
      if (my !== gen) return null;
      return check(ans) || bot();
    }
    if (isHuman[i]) {
      if (kind === 'bid') { ui.pickColor = null; ui.pickQty = null; ui.pickStake = null; humanBidUI(); } else humanDuelUI();
      const mv = await waitHuman();
      keyHandler = null;
      if (my !== gen) return null;
      return mv;
    }
    waitingUI(name(i) + ' is ' + waitMsg + '…');
    await DP.sleep(SPEED);
    if (my !== gen) return null;
    return bot();
  }

  /** Engine end check; in net play the game also ends once every human seat is out. */
  function gameOver() {
    if (E.isOver(s)) return true;
    return mode === 'net' && !s.players.some((p, i) => isHuman[i] && p.alive);
  }

  // ----- main loop -----
  async function playRound(my) {
    E.deal(s, Math.random);
    ui = { turn: ui.nextOpener, cur: null, bettor: -1, duel: null, reveal: false, nextOpener: ui.nextOpener };
    { const k = ui.turn, n = E.totalCards(s), r = s.round; say(line((v) => '— Round ' + r + ' — ' + n + ' cards dealt. ' + vb(k, 'opens', 'open', v) + '.', true)); }
    render();
    // prediction chain
    let doubter = -1;
    for (;;) {
      const i = ui.turn;
      const mv = await decide(i, 'bid', my, 'thinking');
      if (my !== gen || !mv) return 'abort';
      if (mv.type === 'doubt') {
        doubter = i;
        const b = ui.bettor, pt = predText(ui.cur);
        say(line((v) => vb(i, 'doubts', 'doubt', v) + ' ' + poss(b, v) + ' ' + pt + '!'));
        break;
      }
      ui.cur = { color: mv.color, qty: mv.qty, stake: mv.stake };
      ui.bettor = i;
      { const pt = predText(ui.cur); say(line((v) => vb(i, 'predicts', 'predict', v) + ' ' + pt + ' (stake ' + mv.stake + ').')); }
      ui.turn = E.nextAlive(s, i);
      render();
    }
    // duel
    const d = E.startDuel(s, ui.bettor, doubter, ui.cur);
    ui.duel = d; ui.turn = -1;
    if (d.bet[d.bettor] < ui.cur.stake) { const st = d.bet[d.bettor]; say(line(() => 'Stake reduced to ' + st + ' (duel cap).')); }
    render();
    let res = null;
    while (!res) {
      const i = d.toAct;
      const act = await decide(i, 'duel', my, 'deciding');
      if (my !== gen || !act) return 'abort';
      const prevNeed = E.duelOptions(d).call;
      res = E.duelAct(s, d, act);
      if (act.type === 'raise') say(line((v) => vb(i, 'raises', 'raise', v) + ' to ' + act.to + '.'));
      else if (act.type === 'call') say(line((v) => vb(i, 'calls', 'call', v) + ' ' + prevNeed + '. Reveal!'));
      else say(line((v) => vb(i, 'folds', 'fold', v) + '.'));
      render();
    }
    // outcome
    if (res.kind === 'showdown') {
      ui.reveal = true;
      render();
      const rv = { actual: res.actual, color: d.color, qty: d.qty, correct: res.correct };
      say(() => ({ rv }));
    }
    const slotTxt = res.paid.slots ? ' (' + res.paid.slots + ' as slot chip' + (res.paid.slots > 1 ? 's' : '') + ')' : '';
    say(line((v) => name(res.winner, v) + ' win' + (res.winner === v ? '' : 's') + ' ' + res.amount + ' from ' + name(res.loser, v) + slotTxt + '.', true));
    if (res.winner === me) DP.toast('You won ' + res.amount + '!');
    else if (res.loser === me) DP.toast('You lost ' + res.amount + '.');
    E.checkEliminations(s).forEach((k) => say(line((v) => name(k, v) + (k === v ? ' are' : ' is') + ' eliminated!', true, 'db-bad')));
    ui.waitNext = true;
    render();
    ui.nextOpener = s.players[res.loser].alive ? res.loser : E.nextAlive(s, res.loser);
    if (gameOver()) { s.over = true; await continueUI('See results'); return my !== gen ? 'abort' : 'over'; }
    await continueUI('Next round');
    if (my !== gen) return 'abort';
    ui.waitNext = false;
    if (E.taxDue(s.round)) {
      say(line(() => 'Forfeit: every player gives up 1 (Piece first, otherwise a slot).'));
    }
    const taxOut = E.endRound(s) || [];
    taxOut.forEach((k) => say(line((v) => name(k, v) + (k === v ? ' are' : ' is') + ' eliminated by the forfeit!', true, 'db-bad')));
    if (taxOut.length) {
      if (!s.players[ui.nextOpener].alive) ui.nextOpener = E.nextAlive(s, ui.nextOpener);
    }
    if (gameOver()) s.over = true;
    if (s.over) { ui.waitNext = true; render(); await continueUI('See results'); return my !== gen ? 'abort' : 'over'; }
    return 'next';
  }

  /** Result dialog for viewer seat v. st = standings [{seat, name, alive, pieces, slots, outRound}]. */
  function resultFor(st, v, aliveCount) {
    const nm = (p) => p.seat === v ? 'You' : p.name;
    const mine = st.find((p) => p.seat === v);
    const rank = st.indexOf(mine) + 1;
    const win = mine.alive;
    const html = '<p>' + DP.esc(win ? (rank === 1 ? 'You survived with the most wealth. You advance in first place!' : 'You survived to the final ' + aliveCount + '. You finished #' + rank + '.')
      : 'You ran out of Pieces and slots in round ' + mine.outRound + '.') + '</p><ol class="db-final">' +
      st.map((p) => '<li>' + DP.esc(nm(p) + (p.alive ? ' — ' + p.pieces + ' Pieces, ' + p.slots + ' slots' : ' — eliminated (round ' + p.outRound + ')')) + '</li>').join('') + '</ol>';
    const lines = st.map((p, k) => (k + 1) + '. ' + nm(p) + (p.alive ? ' (' + p.pieces + ' Pieces, ' + p.slots + ' slots)' : ' (eliminated round ' + p.outRound + ')'));
    return { win, title: win ? (rank === 1 ? 'Top of the table!' : 'You survived') : 'Eliminated', html, lines };
  }

  function finish() {
    const st = E.standings(s).map((p) => ({ seat: p.id, name: p.name, alive: p.alive, pieces: p.pieces, slots: p.slots, outRound: p.outRound }));
    const aliveCount = E.alivePlayers(s).length;
    const r = resultFor(st, me, aliveCount);
    r.lines.forEach((l) => log.add(l));
    if (mode === 'net') {
      room.push('*', 'result', { st, aliveCount });
      return DP.showResult({ win: r.win, title: r.title, html: r.html, onAgain: netAgain });
    }
    DP.showResult({ win: r.win, title: r.title, html: r.html, onAgain: start });
  }

  function netAgain() {
    if (room.role === 'host') newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  function buildLayout() {
    DP.clear(app.main);
    els = {
      status: h('div', { class: 'dp-status' }),
      table: h('div', { class: 'db-table' }),
      pred: h('div', { class: 'db-predbox' }),
      actions: h('div', { class: 'db-actions dp-card' }),
    };
    const wrap = h('div', { class: 'dp-stack db-wrap' }, els.status, els.table, els.pred, els.actions);
    app.main.appendChild(wrap);
    log = DP.log(wrap);
  }

  async function runGame(my) {
    for (;;) {
      const r = await playRound(my);
      if (r === 'abort' || my !== gen) return;
      if (r === 'over') { finish(); return; }
    }
  }

  async function start() {
    const my = ++gen;
    resolveHuman(null);
    humanResolve = null;
    mode = 'local'; me = 0; isHuman = [true, false, false, false, false];
    buildLayout();
    s = E.newGame(['You'].concat(DP.botNames(4)));
    ui = { nextOpener: Math.floor(Math.random() * 5) };
    log.add('New game. Everyone has ' + E.START_PIECES + ' Pieces and ' + E.START_SLOTS + ' slots. You can see everyone\'s cards except your own.');
    runGame(my);
  }

  // ----- net host -----
  function newNetGame() {
    const my = ++gen;
    resolveHuman(null);
    humanResolve = null;
    mode = 'net'; me = 0;
    const humans = room.players.slice(0, 5);
    seatIds = [0, 1, 2, 3, 4].map((k) => humans[k] ? humans[k].id : null);
    isHuman = seatIds.map((id) => id != null);
    const bots = DP.botNames(5 - humans.length);
    const names = humans.map((p) => p.name).concat(bots);
    buildLayout();
    s = E.newGame(names);
    s.players.forEach((p) => { p.human = false; }); // end condition is handled by gameOver() in net play
    ui = { nextOpener: Math.floor(Math.random() * 5) };
    say(line(() => 'New game: ' + humans.length + ' player' + (humans.length > 1 ? 's' : '') + (bots.length ? ' and ' + bots.length + ' bot' + (bots.length > 1 ? 's' : '') : '') +
      '. Everyone has ' + E.START_PIECES + ' Pieces and ' + E.START_SLOTS + ' slots. You can see everyone\'s cards except your own.'));
    runGame(my);
  }

  // ----- net client: render the host's views, answer its asks -----
  function clientWaiting() {
    if (humanResolve) return;
    if (ui.waitNext || ui.reveal) return waitingUI(s.over ? 'Game over. Waiting for ' + room.hostName + '…' : 'Waiting for ' + room.hostName + ' to start the next round…');
    if (ui.duel && !ui.duel.done) return waitingUI(name(ui.duel.toAct) + (ui.duel.toAct === me ? ' are' : ' is') + ' deciding…');
    if (ui.turn >= 0) return waitingUI(name(ui.turn) + (ui.turn === me ? ' are' : ' is') + ' thinking…');
    waitingUI('Waiting for ' + room.hostName + '…');
  }
  function netClient() {
    mode = 'net';
    buildLayout();
    DPNet.waiting(els.actions, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => { s = v.s; ui = Object.assign({}, v.ui, { waitNext: v.waitNext }); me = v.me; };
    room.on('view', (v) => { apply(v); render(); clientWaiting(); });
    room.on('log', (e) => log.add(logNode(e)));
    room.on('result', (r) => {
      const res = resultFor(r.st, me, r.aliveCount);
      res.lines.forEach((l) => log.add(l));
      DP.showResult({ win: res.win, title: res.title, html: res.html, onAgain: netAgain });
    });
    room.on('cancel', () => { resolveHuman(null); keyHandler = null; if (s) clientWaiting(); });
    room.onAsk('bid', async (v, ask) => {
      apply(v); render();
      ui.pickColor = null; ui.pickQty = null; ui.pickStake = null;
      humanBidUI();
      const mv = await waitHuman();
      keyHandler = null;
      if (!ask.cancelled) waitingUI('Sent. Waiting for ' + room.hostName + '…');
      return mv;
    });
    room.onAsk('duel', async (v, ask) => {
      apply(v); render();
      humanDuelUI();
      const mv = await waitHuman();
      keyHandler = null;
      if (!ask.cancelled) waitingUI('Sent. Waiting for ' + room.hostName + '…');
      return mv;
    });
  }

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (keyHandler) keyHandler(e);
  });

  (async () => {
    const r = await DPNet.setup({ id: 's2-doubt-and-bet', min: 2, max: 5 });
    if (!r) return start();
    room = r;
    if (room.role === 'host') newNetGame(); else netClient();
  })();
})();
