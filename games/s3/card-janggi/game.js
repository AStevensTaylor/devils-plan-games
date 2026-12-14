(function () {
  'use strict';
  const { h } = DP;
  const E = window.CardJanggiEngine;
  const N = E.N;
  const GLYPH = { 1: '兵', 2: '漢', 3: '卒', 4: '楚' };
  const FILES = 'abcde';
  const vb = (name, one, many) => name + ' ' + (name === 'You' ? many : one);
  const sq = (i) => FILES[i % N] + (N - Math.floor(i / N));

  const RULES = `
<p><b>Goal:</b> win a best-of-three match of Card Janggi, a small janggi-style duel where <b>movement cards</b>, not piece types, decide how pieces move.</p>
<h3>Setup</h3>
<ul>
<li>5×5 board. Each side has <b>1 General</b> (漢 red / 楚 blue) and <b>3 Soldiers</b> (兵 / 卒).</li>
<li>Your General starts in the middle of your back row (your <b>palace</b> square, marked ◇). Soldiers start on both sides of it and one square in front of it.</li>
<li>Each round, <b>5 movement cards</b> are drawn at random from a deck of 16. Both players get a copy of the same 5 cards. All cards are face up: you always know what your opponent can still play.</li>
</ul>
<h3>Your turn</h3>
<ol>
<li>Play one card from your hand.</li>
<li>Move <b>any one</b> of your pieces (General or Soldier) to one of the squares shown on that card. The card diagram shows the move as it looks on the board for that player (the ● is the piece). Pieces jump: nothing blocks them.</li>
<li>You can't land on your own piece. Landing on an enemy piece <b>captures</b> it.</li>
<li>The played card is <b>spent</b>. When all 5 of your cards are spent, you pick all 5 back up.</li>
<li>If no card gives you a legal move, you must spend one card of your choice without moving.</li>
</ol>
<h3>Winning a round</h3>
<ul>
<li><b>Capture</b> the enemy General, or</li>
<li>Move <b>your General</b> onto the enemy General's starting square (their palace ◇).</li>
<li>Win 2 rounds to win the match.</li>
</ul>
<h3>House rules</h3>
<ul>
<li>The source only says each side has one great piece, three small pieces and five movement cards, and that you win by capturing the great piece or reaching its starting square. The 5×5 board, the starting layout, the card designs, the shared 5-card set and the "spend all five, then refresh" cycle are our choices.</li>
<li><b>Turn limit:</b> a round ends after 40 turns each. The side with more pieces left wins it. Equal pieces is a draw, and drawn rounds are replayed.</li>
<li>You move first in round 1. After that, the loser of the previous round moves first (after a draw, the other player moves first).</li>
<li>If 5 rounds pass with no match winner, the player with more round wins takes the match, otherwise it is a drawn match.</li>
</ul>
<h3>Controls</h3>
<ul>
<li>Tap one of your pieces: gold dots show every square it can reach with your cards. Tap a dot to move. If two cards reach that square, you'll be asked which card to spend.</li>
<li>Optionally tap a card first (or press <b>1</b>–<b>5</b>) to show only that card's moves. <b>Esc</b> or <b>Cancel</b> clears your selection.</li>
<li>Modes: vs bot (Easy / Normal / Hard) or local pass-and-play.</li>
</ul>`;

  const app = DP.mount({ id: 's3-card-janggi', rules: RULES });

  const cfg = { mode: 'bot', level: 'normal' };
  let gen = 0;
  let M = null; // match
  let S = null; // round state
  let ui = null;
  let sel = { card: null, from: null };
  let busy = false;
  // ---------- network play (host-authoritative, see docs/ARCHITECTURE.md) ----------
  let room = null;              // DPNet room when cfg.mode === 'net'
  let seatIds = ['host', null]; // DPNet player id per seat
  let me = 0;                   // seat shown on this screen in net mode
  let pending = null;           // client: { resolve } while the host is asking for a move
  const isNet = () => cfg.mode === 'net';
  const isClient = () => isNet() && room && room.role === 'client';
  const remote = (i) => isNet() && room && room.role === 'host' && seatIds[i] !== 'host';
  const youTag = (i) => (isNet() && i === me ? ' (you)' : '');

  // ---------- setup ----------
  function setup() {
    gen++;
    M = null; S = null; ui = null;
    DP.clear(app.main);
    const wrap = h('div', { class: 'cj-wrap dp-stack' });
    wrap.appendChild(h('h2', null, 'Card Janggi'));
    wrap.appendChild(h('p', { class: 'dp-muted' }, 'Play movement cards to move your pieces. Capture the enemy General or march your General into their palace. Best of three.'));
    const modeBtns = {}, lvlBtns = {};
    const refresh = () => {
      for (const k in modeBtns) modeBtns[k].classList.toggle('on', cfg.mode === k);
      for (const k in lvlBtns) { lvlBtns[k].classList.toggle('on', cfg.level === k); lvlBtns[k].disabled = cfg.mode !== 'bot'; }
    };
    const modeRow = h('div', { class: 'cj-opts' });
    [['bot', '🤖 You vs bot'], ['pnp', '🤝 Pass-and-play']].forEach(([k, label]) => {
      modeBtns[k] = h('button', { class: 'dp-btn', onclick: () => { cfg.mode = k; refresh(); } }, label);
      modeRow.appendChild(modeBtns[k]);
    });
    const lvlRow = h('div', { class: 'cj-opts' });
    [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']].forEach(([k, label]) => {
      lvlBtns[k] = h('button', { class: 'dp-btn', onclick: () => { cfg.level = k; refresh(); } }, label);
      lvlRow.appendChild(lvlBtns[k]);
    });
    wrap.appendChild(h('div', { class: 'dp-small dp-muted' }, 'Mode'));
    wrap.appendChild(modeRow);
    wrap.appendChild(h('div', { class: 'dp-small dp-muted' }, 'Bot strength'));
    wrap.appendChild(lvlRow);
    wrap.appendChild(h('button', { class: 'dp-btn primary block', onclick: startMatch }, 'Start match'));
    app.main.appendChild(wrap);
    refresh();
  }

  function startMatch() {
    gen++;
    if (isNet()) {
      room.cancelAsks();
      room.push('*', 'newmatch', { at: Date.now() });
      seatIds = room.players.map((p) => p.id).slice(0, 2);
      while (seatIds.length < 2) seatIds.push(null);
      me = 0;
      M = {
        names: seatIds.map((id, i) => (id ? room.nameOf(id) : DP.botNames(1)[0]) || ('Player ' + (i + 1))),
        human: [true, true], wins: [0, 0], round: 0, first: Math.random() < 0.5 ? 0 : 1, level: 'normal',
      };
      buildUI();
      startRound();
      return;
    }
    const bot = DP.botNames(1)[0];
    M = {
      names: cfg.mode === 'bot' ? ['You', bot] : ['Red', 'Blue'],
      human: cfg.mode === 'bot' ? [true, false] : [true, true],
      wins: [0, 0], round: 0, first: 0, level: cfg.level,
    };
    buildUI();
    startRound();
  }

  // ---------- UI ----------
  function buildUI() {
    DP.clear(app.main);
    const wrap = h('div', { class: 'cj-wrap dp-stack' });
    const status = h('div', { class: 'dp-status cj-status' });
    const oppCards = h('div', { class: 'cj-hand' });
    const oppLabel = h('div', { class: 'cj-label dp-small dp-muted' });
    const board = h('div', { class: 'dp-board cj-board', role: 'grid' });
    const cells = [];
    // Seat 1 on a network client sees the board rotated, so their pieces start at the bottom.
    for (let k = 0; k < N * N; k++) {
      const i = flipped() ? N * N - 1 - k : k;
      const b = h('button', { class: 'dp-cell cj-cell', 'aria-label': sq(i), onclick: () => onCell(i) });
      cells[i] = b; board.appendChild(b);
    }
    const prompt = h('div', { class: 'cj-prompt' });
    const myLabel = h('div', { class: 'cj-label dp-small dp-muted' });
    const myCards = h('div', { class: 'cj-hand' });
    const cancel = h('button', { class: 'dp-btn', onclick: clearSel }, 'Cancel');
    const actions = h('div', { class: 'cj-actions' }, cancel,
      isClient() ? null
        : isNet() ? h('button', { class: 'dp-btn ghost', onclick: async () => { if (await DP.confirm('Restart match?', '<p>Start a new match with the same players? This match will be lost.</p>')) startMatch(); } }, 'Restart match')
          : h('button', { class: 'dp-btn ghost', onclick: async () => { if (await DP.confirm('Leave match?', '<p>Return to the setup screen? This match will be lost.</p>')) setup(); } }, 'New match'));
    wrap.append(status, oppLabel, oppCards, board, prompt, myLabel, myCards, actions);
    const log = DP.log(wrap);
    if (isNet() && room.role === 'host') { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
    app.main.appendChild(wrap);
    ui = { status, oppCards, oppLabel, board, cells, prompt, myLabel, myCards, cancel, log };
  }

  // Which player is drawn at the bottom / whose hand is "mine" in the UI.
  function viewer() {
    if (isNet()) return me;
    if (cfg.mode === 'bot' || !M) return 0;
    return S ? S.turn : 0;
  }

  function cardEl(cid, player, spent, opts) {
    const card = E.CARDS[cid];
    const grid = h('div', { class: 'cj-mini' });
    const cells = new Array(25).fill(0);
    cells[12] = 2;
    for (const mv of card.moves) {
      const [dr, dc] = E.delta(player, mv);
      // board is drawn with player 0 at the bottom (rotated for seat 1 on a network client)
      cells[flipped() ? (2 - dr) * 5 + (2 - dc) : (2 + dr) * 5 + (2 + dc)] = 1;
    }
    cells.forEach((v) => grid.appendChild(h('span', { class: v === 2 ? 'me' : v === 1 ? 'mv' : '' })));
    const cls = 'cj-card' + (spent ? ' spent' : '') + (opts && opts.on ? ' on' : '') + ' p' + player;
    const label = card.name + (spent ? ' (spent)' : '');
    const inner = [h('span', { class: 'cj-cname' }, card.icon + ' ' + card.name), grid];
    if (opts && opts.onclick) return h('button', { class: cls, 'aria-label': label, 'aria-pressed': opts.on ? 'true' : 'false', disabled: spent || opts.disabled, onclick: opts.onclick }, inner);
    return h('div', { class: cls, 'aria-label': label }, inner);
  }

  const flipped = () => isNet() && me === 1;
  // Is the side to move controlled by a person tapping on this screen right now?
  function localTurn() {
    if (!S || S.winner !== -1 || busy) return false;
    if (isClient()) return !!pending && S.turn === me;
    if (isNet()) return S.turn === me;
    return M.human[S.turn];
  }

  function currentMoves() {
    if (!localTurn()) return [];
    return E.legalMoves(S);
  }

  function render() {
    if (!ui || !S) return;
    const me = viewer(), op = 1 - me;
    // status
    DP.clear(ui.status);
    ui.status.append(
      h('span', { class: 'dp-pill' }, 'Round ' + M.round),
      h('span', { class: 'dp-pill' }, h('span', { class: 'cj-dot p0' }), M.names[0] + youTag(0) + ' ' + M.wins[0] + ' – ' + M.wins[1] + ' ' + M.names[1] + youTag(1), h('span', { class: 'cj-dot p1' })),
      h('span', { class: 'dp-pill' + (S.winner === -1 ? ' accent' : '') }, S.winner !== -1 ? 'Round over' : ((M.human[S.turn] && cfg.mode === 'bot') || (isNet() && S.turn === me) ? 'Your turn' : M.names[S.turn] + "'s turn")),
      h('span', { class: 'dp-pill' }, 'Turn ' + Math.min(Math.floor(S.ply / 2) + 1, E.PLY_LIMIT / 2) + '/' + E.PLY_LIMIT / 2));
    // hands
    const moves = currentMoves();
    const passOnly = moves.length > 0 && moves[0].from < 0;
    ui.oppLabel.textContent = M.names[op] + "'s cards (" + S.hands[op].length + ' in hand)';
    ui.myLabel.textContent = (cfg.mode === 'bot' ? 'Your' : isNet() ? 'Your (' + M.names[me] + ', ' + (me === 0 ? 'Red' : 'Blue') + ')' : M.names[me] + "'s") + ' cards (' + S.hands[me].length + ' in hand)';
    DP.clear(ui.oppCards);
    S.cards.forEach((cid) => ui.oppCards.appendChild(cardEl(cid, op, !S.hands[op].includes(cid))));
    DP.clear(ui.myCards);
    const myTurn = moves.length > 0 && S.turn === me;
    S.cards.forEach((cid, k) => ui.myCards.appendChild(cardEl(cid, me, !S.hands[me].includes(cid), {
      on: sel.card === cid, disabled: !myTurn, onclick: () => onCard(cid, k),
    })));
    // board (player 0 always at bottom so card diagrams match)
    const targets = new Set(), froms = new Set();
    if (!passOnly) for (const m of moves) {
      if (sel.card != null && m.card !== sel.card) continue;
      froms.add(m.from);
      if (sel.from === m.from) targets.add(m.to);
    }
    for (let i = 0; i < N * N; i++) {
      const b = ui.cells[i];
      const c = S.board[i];
      DP.clear(b);
      b.className = 'dp-cell cj-cell';
      if (i === E.HOME[0] || i === E.HOME[1]) b.classList.add('palace', i === E.HOME[0] ? 'pal0' : 'pal1');
      if (S.last && (S.last.from === i || S.last.to === i)) b.classList.add('last');
      if (sel.from === i) b.classList.add('sel');
      if (froms.has(i) && sel.from == null) b.classList.add('canmove');
      if (c) {
        const o = E.owner(c);
        b.appendChild(h('span', { class: 'cj-piece p' + o + (E.isGen(c) ? ' gen' : '') }, GLYPH[c]));
      }
      if (targets.has(i)) { b.classList.add('dest'); b.appendChild(h('span', { class: 'cj-destdot' + (c ? ' cap' : '') })); }
      let label = sq(i);
      if (c) label += ', ' + (E.owner(c) === 0 ? M.names[0] : M.names[1]) + ' ' + (E.isGen(c) ? 'General' : 'Soldier');
      if (targets.has(i)) label += ', move here';
      b.setAttribute('aria-label', label);
    }
    // prompt
    let p = '';
    if (S.winner !== -1) p = '';
    else if (!M.human[S.turn] || (isNet() && S.turn !== me)) p = M.names[S.turn] + ' is thinking…';
    else if (isClient() && !pending) p = 'Waiting for the host…';
    else if (passOnly) p = 'No legal move! Tap a card to spend it without moving.';
    else if (sel.from != null) p = 'Tap a gold dot to move' + (sel.card != null ? ' with ' + E.CARDS[sel.card].name : '') + '.';
    else if (sel.card != null) p = E.CARDS[sel.card].name + ' selected. Tap a piece to move.';
    else p = (cfg.mode === 'pnp' ? M.names[S.turn] + ': tap' : 'Tap') + ' a piece (or a card first).';
    ui.prompt.textContent = p;
    ui.cancel.disabled = sel.card == null && sel.from == null;
    if (isNet() && room.role === 'host') seatIds.forEach((id, i) => { if (id && remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  /** Everything seat i may see. Card Janggi has no hidden information (shared face-up cards, open board),
   *  but only plain data is sent: no engine internals, no bot settings. */
  function viewFor(i) {
    return {
      S: JSON.parse(JSON.stringify({ board: S.board, cards: S.cards, hands: S.hands, spent: S.spent, turn: S.turn, ply: S.ply, winner: S.winner, reason: S.reason, last: S.last })),
      M: { names: M.names.slice(), wins: M.wins.slice(), round: M.round },
      me: i,
    };
  }

  function clearSel() { sel = { card: null, from: null }; render(); }

  async function onCard(cid) {
    const moves = currentMoves();
    if (!moves.length || !S.hands[S.turn].includes(cid)) return;
    if (moves[0].from < 0) {
      const ok = await DP.confirm('Spend ' + E.CARDS[cid].name + '?', '<p>You have no legal move. This card will be spent and you won\'t move.</p>');
      if (ok) doMove({ card: cid, from: -1, to: -1 });
      return;
    }
    sel.card = sel.card === cid ? null : cid;
    if (sel.from != null && sel.card != null && !moves.some((m) => m.card === sel.card && m.from === sel.from)) sel.from = null;
    render();
  }

  async function onCell(i) {
    const moves = currentMoves();
    if (!moves.length || moves[0].from < 0) return;
    const mine = E.owner(S.board[i]) === S.turn;
    if (sel.from != null) {
      const opts = moves.filter((m) => m.from === sel.from && m.to === i && (sel.card == null || m.card === sel.card));
      if (opts.length === 1) return doMove(opts[0]);
      if (opts.length > 1) {
        const names = opts.map((m) => E.CARDS[m.card].icon + ' ' + E.CARDS[m.card].name);
        const pick = await DP.modal({ title: 'Which card?', html: '<p>More than one card reaches ' + sq(i) + '. Choose the card to spend.</p>',
          buttons: opts.map((m, k) => ({ label: names[k], value: k, primary: k === 0 })).concat([{ label: 'Cancel', value: null }]) });
        if (pick != null && S && currentMoves().length) doMove(opts[pick]);
        return;
      }
    }
    if (mine) {
      if (sel.from === i) sel.from = null;
      else if (moves.some((m) => m.from === i && (sel.card == null || m.card === sel.card))) sel.from = i;
      else { sel.from = null; DP.toast(sel.card != null ? 'That piece has no move with ' + E.CARDS[sel.card].name + '.' : 'That piece has no legal move.'); }
      render();
    }
  }

  function describe(st, m, player) {
    const card = E.CARDS[m.card];
    if (m.from < 0) return M.names[player] + ' had no legal move and spent ' + card.name + '.';
    const piece = st.board[m.from];
    const cap = st.board[m.to];
    let s = vb(M.names[player], 'plays', 'play') + ' ' + card.icon + ' ' + card.name + ': ' + (E.isGen(piece) ? 'General' : 'Soldier') + ' ' + sq(m.from) + '→' + sq(m.to);
    if (cap) s += ', capturing the ' + (E.isGen(cap) ? 'General!' : 'Soldier.');
    else if (E.isGen(piece) && m.to === E.HOME[1 - player]) s += ', storming the palace!';
    else s += '.';
    return s;
  }

  function doMove(m) {
    if (!E.isLegal(S, m)) return;
    if (isClient()) { // send the move to the host; its next view shows the result
      const p = pending; pending = null; sel = { card: null, from: null };
      if (p) p.resolve(m);
      render(); return;
    }
    const p = S.turn;
    ui.log.add(describe(S, m, p));
    S = E.applyMove(S, m);
    sel = { card: null, from: null };
    if (S.hands[p].length === 5 && S.spent[p].length === 0) ui.log.add(vb(M.names[p], 'picks', 'pick') + ' all 5 cards back up.');
    afterMove();
  }

  async function afterMove() {
    render();
    if (S.winner !== -1) return endRound();
    if (remote(S.turn)) return remoteTurn();
    if (!M.human[S.turn]) return botTurn();
    if (cfg.mode === 'pnp') {
      const g = gen;
      await DP.modal({ title: 'Pass to ' + M.names[S.turn], html: '<p>Hand the device to ' + DP.esc(M.names[S.turn]) + '. Their cards are now shown in the bottom row.</p>', buttons: [{ label: 'Ready', value: true, primary: true }], dismissable: false });
      if (g !== gen) return;
      render();
    }
  }

  async function botTurn() {
    const g = gen;
    busy = true; render();
    await DP.sleep(500);
    if (g !== gen) return;
    await DP.sleep(20); // let the UI paint "thinking"
    const m = E.chooseMove(S, M.level);
    await DP.sleep(350);
    if (g !== gen) return;
    busy = false;
    doMove(m);
  }

  // Host: ask the remote seat for its move. If they drop for 20 s, the Normal bot plays for them.
  async function remoteTurn() {
    const g = gen, t = S.turn;
    const bot = () => E.chooseMove(S, 'normal');
    let m = await room.ask(seatIds[t], 'move', viewFor(t), { fallback: bot });
    if (g !== gen || !S || S.turn !== t || S.winner !== -1) return;
    if (!m || typeof m !== 'object' || !E.isLegal(S, { card: m.card, from: m.from, to: m.to })) m = bot();
    doMove({ card: m.card, from: m.from, to: m.to });
  }

  function startRound() {
    M.round++;
    S = E.newGame({ first: M.first });
    sel = { card: null, from: null };
    busy = false;
    ui.log.add('— Round ' + M.round + ' — cards: ' + S.cards.map((c) => E.CARDS[c].name).join(', ') + '. ' + vb(M.names[S.turn], 'moves', 'move') + ' first.');
    afterMove();
  }

  async function endRound() {
    const g = gen;
    const w = S.winner;
    const why = { capture: 'captured the General', palace: 'reached the enemy palace', limit: 'had more pieces at the turn limit' }[S.reason];
    if (w === 2) {
      ui.log.add('Turn limit reached with equal pieces: drawn round, replayed.');
      M.first = 1 - M.first;
    } else {
      M.wins[w]++;
      ui.log.add(M.names[w] + ' ' + why + ' and ' + (M.names[w] === 'You' ? 'win' : 'wins') + ' round ' + M.round + '.');
      M.first = 1 - w;
    }
    render();
    await DP.sleep(900);
    if (g !== gen) return;
    const done = M.wins[0] >= 2 || M.wins[1] >= 2 || M.round >= 5;
    const score = M.names[0] + ' ' + M.wins[0] + ' – ' + M.wins[1] + ' ' + M.names[1];
    if (done) {
      const mw = M.wins[0] > M.wins[1] ? 0 : M.wins[1] > M.wins[0] ? 1 : 2;
      if (isNet()) {
        room.push('*', 'result', { mw, score });
        showNetResult(mw, score);
        return;
      }
      if (cfg.mode === 'bot') {
        if (mw === 2) DP.showResult({ title: 'Drawn match', text: 'Five rounds without a winner. Final score ' + score + '.', onAgain: startMatch });
        else DP.showResult({ win: mw === 0, title: mw === 0 ? 'You win the match!' : M.names[1] + ' wins the match', text: 'Final score ' + score + '.', onAgain: startMatch });
      } else {
        DP.showResult({ title: mw === 2 ? 'Drawn match' : M.names[mw] + ' wins the match!', text: 'Final score ' + score + '.', onAgain: startMatch });
      }
      return;
    }
    if (isNet()) room.push('*', 'round', { w, why, score, round: M.round });
    const title = roundTitle(w, M.round);
    const text = (w === 2 ? 'Equal pieces at the turn limit. The round will be replayed.' : M.names[w] + ' ' + why + '.') + ' Score: ' + score + '.';
    await DP.modal({ title, html: '<p>' + DP.esc(text) + '</p><p>New cards are dealt for the next round.</p>', buttons: [{ label: 'Next round', value: true, primary: true }], dismissable: false });
    if (g !== gen) return;
    startRound();
  }

  function roundTitle(w, round) {
    if (w === 2) return 'Drawn round';
    if ((cfg.mode === 'bot' && w === 0) || (isNet() && w === me)) return 'You win round ' + round;
    return M.names[w] + ' wins round ' + round;
  }

  function showNetResult(mw, score) {
    const text = 'Final score ' + score + '. You played ' + (me === 0 ? 'Red' : 'Blue') + ' as ' + M.names[me] + '.';
    if (mw === 2) DP.showResult({ title: 'Drawn match', text: 'Five rounds without a winner. ' + text, onAgain: netAgain });
    else DP.showResult({ win: mw === me, title: mw === me ? 'You win the match!' : M.names[mw] + ' wins the match', text, onAgain: netAgain });
  }
  function netAgain() {
    if (room.role === 'host') startMatch();
    else DP.toast('Waiting for ' + room.hostName + ' to start the next match…');
  }

  // ---------- network client: render the host's views, answer its asks ----------
  function netClient() {
    cfg.mode = 'net';
    DP.clear(app.main);
    const wait = h('div', { class: 'cj-wrap dp-stack' });
    app.main.appendChild(wait);
    DPNet.waiting(wait, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => {
      const first = !ui || me !== v.me;
      S = v.S; M = { names: v.M.names, wins: v.M.wins, round: v.M.round, human: [true, true] }; me = v.me;
      if (first) buildUI();
    };
    room.on('view', (v) => {
      apply(v);
      if (!pending) sel = { card: null, from: null };
      render();
    });
    room.on('log', (m) => { if (ui) ui.log.add(m); });
    let lastMatch = null; // a new match (host restart or Play again) starts with a fresh log
    room.on('newmatch', (d) => { if (d.at !== lastMatch) { lastMatch = d.at; if (ui) ui.log.clear(); } });
    room.on('round', (r) => {
      if (!M) return;
      DP.modal({ title: roundTitle(r.w, r.round), html: '<p>' + DP.esc((r.w === 2 ? 'Equal pieces at the turn limit. The round will be replayed.' : M.names[r.w] + ' ' + r.why + '.') + ' Score: ' + r.score + '.') + '</p><p>' + DP.esc(room.hostName) + ' deals the next round.</p>', buttons: [{ label: 'OK', value: true, primary: true }] });
    });
    room.on('result', (r) => { if (M) showNetResult(r.mw, r.score); });
    room.on('cancel', () => { pending = null; sel = { card: null, from: null }; if (ui && S) render(); });
    room.onAsk('move', (v) => {
      apply(v);
      return new Promise((resolve) => { pending = { resolve }; sel = { card: null, from: null }; render(); });
    });
  }

  document.addEventListener('keydown', (e) => {
    if (!S || !ui || document.querySelector('.dp-modal-backdrop')) return;
    if (e.key === 'Escape') { clearSel(); return; }
    const k = parseInt(e.key, 10);
    if (k >= 1 && k <= 5) { const cid = S.cards[k - 1]; if (cid != null) onCard(cid); }
  });

  (async () => {
    const r = await DPNet.setup({ id: 's3-card-janggi', min: 2, max: 2 });
    if (!r) return setup(); // unchanged local game: vs bot or pass-and-play
    room = r;
    cfg.mode = 'net';
    if (room.role === 'host') startMatch(); else netClient();
  })();
})();
