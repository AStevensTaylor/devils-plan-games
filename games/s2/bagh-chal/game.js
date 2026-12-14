(function () {
  'use strict';
  const { h } = DP;
  const E = window.BaghChalEngine;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const ICON = { T: '🐯', G: '🐐' };

  const RULES = `
<p><b>Bagh Chal</b> ("move the tiger") is a traditional hunt game from Nepal. In this final-match version you play <b>two boards at the same time</b>: on one you are the <b>Goats</b>, on the other you are the <b>Tigers</b>. Your opponent has the opposite role on each board. <b>The first player to win on either board wins the match.</b></p>
<h3>The board</h3>
<ul>
<li>A 5×5 grid of points. Pieces sit on points and move along the drawn lines. Every other point (the corners, centre, and so on) also has diagonal lines.</li>
<li>4 tigers start on the four corners. 20 goats start off the board, waiting to be placed.</li>
</ul>
<h3>Goats 🐐</h3>
<ul>
<li><b>Placement phase:</b> while you still have goats in hand, your goat move is to place one goat on any empty point. Goats on the board may not move during this phase.</li>
<li><b>Movement phase:</b> once all 20 goats have been placed, a goat move is to slide one goat one step along a line to an adjacent empty point.</li>
<li>Goats never capture. <b>Goats win</b> by trapping every tiger so that the tigers have no legal move.</li>
</ul>
<h3>Tigers 🐯</h3>
<ul>
<li>A tiger moves one step along a line to an adjacent empty point, <b>or</b> jumps in a straight line over one adjacent goat to the empty point directly beyond it, capturing that goat. Only one capture per move. Tigers cannot jump over other tigers.</li>
<li>Tigers may move from the very first turn, even while goats are still being placed.</li>
<li><b>Tigers win</b> by capturing <b>5 goats</b>. They also win if it is the goats' turn and the goats have no legal move.</li>
</ul>
<h3>Turn structure</h3>
<ul>
<li>Goats always move first on a board. Board A (you are Goats) opens with your goat; Board B (your opponent's goats) opens on their first turn.</li>
<li>So the very first turn is a single goat move on Board A. From then on, <b>each turn you make exactly one move on each board</b>: one as Goats and one as Tigers, in either order. Then your opponent does the same.</li>
<li>Tap one of your pieces to select it (gold dots show where it can go, red dots are captures), then tap a destination. During placement just tap an empty point. Keyboard: Tab to a point and press Enter or Space.</li>
</ul>
<h3>End of the match</h3>
<ul>
<li>The match ends the instant someone wins on either board. That player wins the whole match.</li>
<li><b>House rule: turn limit.</b> If nobody has won after 120 turns in total (60 each), the player whose tigers captured more goats wins. If captures are equal, the match is a draw.</li>
<li><b>House rule:</b> there is no repetition rule. The turn limit stops endless shuffling instead.</li>
<li>You may resign at any time on your turn.</li>
</ul>
<h3>Modes</h3>
<ul>
<li><b>Vs AI:</b> play against a bot (Easy, Normal or Hard). The bot searches a few moves ahead on each board separately.</li>
<li><b>Pass-and-play:</b> two people share the device. Player 1 is Goats on Board A and Tigers on Board B.</li>
</ul>
<h3>Tips</h3>
<ul>
<li>As Goats, fill the edges and corners first and never leave a goat with an empty point directly behind it next to a tiger.</li>
<li>As Tigers, keep your tigers spread out and mobile. Several threats at once are hard to cover.</li>
</ul>`;

  const app = DP.mount({ id: 's2-bagh-chal', rules: RULES });

  let opts = { mode: 'ai', level: 1 };
  let m, names, log, sel, lastMove, busy, gen = 0, ui;
  // Network play (DPNet). Seat 0 = host (Goats on Board A), seat 1 = the joining player.
  let net = null;              // DPNet room, or null for local play
  let seatIds = [null, null];  // host: DPNet player id per seat ('host' = this device)
  let me = 0;                  // seat shown on this screen
  let ask = null;              // client: resolver of the host's pending 'move' ask
  let gameNo = 0;              // host: match counter, so clients know when a new match begins
  const remote = (p) => !!net && net.role === 'host' && seatIds[p] !== 'host';
  const isClient = () => !!net && net.role === 'client';
  const nm = (p) => (net && p === me ? names[p] + ' (you)' : names[p]);

  // ---------- Setup ----------
  function setup() {
    gen++;
    DP.clear(app.main);
    const optRow = (items, key) => {
      const row = h('div', { class: 'bc-opts', role: 'group' });
      const render = () => {
        DP.clear(row);
        items.forEach(([v, label]) => row.appendChild(h('button', {
          class: 'dp-btn' + (opts[key] === v ? ' on' : ''), 'aria-pressed': String(opts[key] === v),
          onclick: () => { opts[key] = v; render(); renderLevel(); },
        }, label)));
      };
      render();
      return row;
    };
    const levelWrap = h('div');
    const renderLevel = () => {
      DP.clear(levelWrap);
      if (opts.mode === 'ai') levelWrap.append(h('div', { class: 'dp-small dp-muted' }, 'Bot strength'), optRow([[0, 'Easy'], [1, 'Normal'], [2, 'Hard']], 'level'));
    };
    renderLevel();
    app.main.appendChild(h('div', { class: 'dp-card bc-setup dp-stack' },
      h('h2', null, '🐯 Bagh Chal 🐐'),
      h('p', { class: 'dp-muted dp-small' }, 'Two boards at once. Goats on one, Tigers on the other. First win on either board takes the match.'),
      h('div', { class: 'dp-small dp-muted' }, 'Mode'),
      optRow([['ai', 'Vs AI'], ['pnp', 'Pass-and-play']], 'mode'),
      levelWrap,
      h('button', { class: 'dp-btn primary block', onclick: start }, 'Start match')));
  }

  // ---------- Match ----------
  function start() {
    gen++;
    m = E.newMatch();
    if (net) {
      if (net.cancelAsks) net.cancelAsks();
      names = net.players.map((p) => p.name); seatIds = net.players.map((p) => p.id); me = 0; gameNo++;
    } else names = opts.mode === 'ai' ? ['You', DP.botNames(1)[0]] : ['Player 1', 'Player 2'];
    sel = null; lastMove = [null, null]; busy = false;
    buildUI();
    log.add('Match start. Board A: ' + names[0] + ' 🐐 vs ' + names[1] + ' 🐯. Board B: ' + names[1] + ' 🐐 vs ' + names[0] + ' 🐯.');
    beginTurn();
  }

  function buildUI() {
    DP.clear(app.main);
    const wrap = h('div', { class: 'bc-wrap' });
    const status = h('div', { class: 'dp-status bc-status' });
    const prompt = h('div', { class: 'bc-prompt' });
    const boardsEl = h('div', { class: 'bc-boards' });
    const cards = [0, 1].map((b) => {
      const head = h('div', { class: 'bc-bhead' });
      const info = h('div', { class: 'bc-binfo' });
      const svg = document.createElementNS(SVGNS, 'svg');
      svg.setAttribute('viewBox', '0 0 600 600'); svg.setAttribute('class', 'bc-svg');
      svg.setAttribute('role', 'grid'); svg.setAttribute('aria-label', 'Board ' + 'AB'[b]);
      const card = h('div', { class: 'dp-card bc-bcard' }, head, info, svg);
      boardsEl.appendChild(card);
      return { card, head, info, svg };
    });
    const resignBtn = h('button', { class: 'dp-btn ghost', onclick: resign }, 'Resign');
    const actions = h('div', { class: 'dp-row bc-actions' }, resignBtn);
    wrap.append(status, prompt, boardsEl, actions);
    app.main.appendChild(wrap);
    log = DP.log(wrap);
    log.el.classList.add('bc-log');
    ui = { status, prompt, cards, resignBtn };
    if (net && net.role === 'host') { const add = log.add; log.add = (t) => { add(t); net.push('*', 'log', { t: String(t), g: gameNo }); }; }
  }

  /** Can the person at this screen act for player p right now? */
  const isHuman = (p) => {
    if (!net) return opts.mode === 'pnp' || p === 0;
    if (net.role === 'host') return !remote(p);
    return p === me && !!ask;
  };
  const pt = (i) => { const [r, c] = E.rc(i); return [60 + c * 120, 60 + r * 120]; };
  const ptName = (i) => { const [r, c] = E.rc(i); return 'abcde'[c] + (5 - r); };
  function svgEl(tag, attrs, text) {
    const el = document.createElementNS(SVGNS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    if (text != null) el.textContent = text;
    return el;
  }

  function render() {
    const p = m.player;
    const pend = m.over ? [] : E.pendingBoards(m);
    // Status bar
    DP.clear(ui.status);
    ui.status.append(
      h('span', { class: 'dp-pill' }, 'Turn ' + Math.min(m.turnNo, E.TURN_LIMIT) + '/' + E.TURN_LIMIT),
      h('span', { class: 'dp-pill turn' + (isHuman(p) && !m.over ? ' accent' : '') }, m.over ? 'Game over' : (names[p] === 'You' || (net && p === me) ? 'Your turn' : names[p] + "'s turn")),
      h('span', { class: 'dp-pill' }, '🐯 ' + nm(0) + ': ' + E.capturesBy(m, 0) + '/5'),
      h('span', { class: 'dp-pill' }, '🐯 ' + nm(1) + ': ' + E.capturesBy(m, 1) + '/5'));
    if (net) ui.status.append(h('span', { class: 'dp-pill accent' }, 'You: 🐐 Board ' + 'AB'[me] + ' · 🐯 Board ' + 'AB'[1 - me]));
    ui.resignBtn.disabled = busy || m.over || !isHuman(p);
    for (let b = 0; b < 2; b++) renderBoard(b, pend.includes(b) && isHuman(p) && !busy);
    // Prompt
    let txt = '';
    if (!m.over && isHuman(p) && !busy) {
      const left = pend.map((b) => 'Board ' + 'AB'[b] + ' as ' + (E.roleOf(p, b) === 'G' ? '🐐 Goats' : '🐯 Tigers'));
      txt = (opts.mode === 'pnp' ? names[p] + ': ' : '') + 'Move on ' + left.join(' and ') + '.';
    } else if (busy && !m.over) txt = net && p === me ? 'Sending your move…' : names[p] + ' is thinking…';
    ui.prompt.textContent = txt;
    if (net && net.role === 'host') seatIds.forEach((id, i) => { if (remote(i)) net.push(id, 'view', viewFor(i)); });
  }

  /** Everything in Bagh Chal is public: both boards, hands, captures. No RNG or deck exists in the state. */
  function viewFor(seat) {
    const mm = { boards: m.boards.map((B) => E.clone(B)), player: m.player, turnNo: m.turnNo, over: m.over, result: m.result };
    return JSON.parse(JSON.stringify({ m: mm, names, me: seat, lastMove, gameNo }));
  }

  function renderBoard(b, active) {
    const B = m.boards[b];
    const card = ui.cards[b];
    const p = m.player;
    const goatP = b, tigerP = 1 - b;
    card.card.className = 'dp-card bc-bcard' + (active ? ' active' : '');
    DP.clear(card.head);
    let tag;
    if (m.over) tag = h('span', { class: 'bc-tag' }, '—');
    else if (active) tag = h('span', { class: 'bc-tag go' }, 'Your move: ' + ICON[B.turn]);
    else if (isHuman(p) && !busy && !E.pendingBoards(m).includes(b)) tag = h('span', { class: 'bc-tag ok' }, 'Done ✓');
    else tag = h('span', { class: 'bc-tag' }, 'Waiting');
    card.head.append(h('strong', null, 'Board ' + 'AB'[b]), h('span', null, '🐐 ' + nm(goatP) + ' vs 🐯 ' + nm(tigerP)), tag);
    DP.clear(card.info);
    card.info.append(
      h('span', null, 'Goats in hand: ', h('b', null, String(B.toPlace))),
      h('span', null, 'On board: ', h('b', null, String(B.cells.filter((x) => x === 'G').length))),
      h('span', null, 'Captured: ', h('b', null, B.captured + '/5')));

    const svg = card.svg;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.appendChild(svgEl('rect', { x: 20, y: 20, width: 560, height: 560, rx: 18, class: 'bc-bg' }));
    for (let i = 0; i < E.SIZE; i++) for (const j of E.ADJ[i]) if (j > i) {
      const [x1, y1] = pt(i), [x2, y2] = pt(j);
      svg.appendChild(svgEl('line', { x1, y1, x2, y2, class: 'bc-line' }));
    }
    const s = active && sel && sel.b === b ? sel.from : null;
    const legal = active ? E.legalMoves(B) : [];
    const movable = new Set(legal.filter((x) => !x.place).map((x) => x.from));
    const dests = new Map();
    if (active) {
      if (B.turn === 'G' && B.toPlace > 0) legal.forEach((x) => dests.set(x.to, false));
      else if (s != null) legal.filter((x) => x.from === s).forEach((x) => dests.set(x.to, x.over != null));
    }
    const lm = lastMove[b];
    for (let i = 0; i < E.SIZE; i++) {
      const [x, y] = pt(i);
      const piece = B.cells[i];
      const clickable = active && (dests.has(i) || movable.has(i));
      const g = svgEl('g', { class: 'bc-g' + (clickable ? ' click' : '') + (s === i ? ' sel' : '') + (piece && movable.has(i) && s == null ? ' movable' : '') + (lm && (lm.to === i || lm.from === i) ? ' last' : ''),
        role: 'gridcell', 'aria-label': ptName(i) + (piece ? (piece === 'T' ? ' tiger' : ' goat') : ' empty') + (dests.has(i) ? ', move here' : '') });
      if (clickable) g.setAttribute('tabindex', '0');
      g.appendChild(svgEl('circle', { cx: x, cy: y, r: 56, class: 'bc-hit' }));
      g.appendChild(svgEl('circle', { cx: x, cy: y, r: 8, class: 'bc-pt' }));
      if (lm && (lm.to === i || lm.from === i)) g.appendChild(svgEl('circle', { cx: x, cy: y, r: 46, class: 'bc-ring' }));
      if (piece) {
        g.appendChild(svgEl('circle', { cx: x, cy: y, r: 38, class: 'bc-piece ' + piece }));
        g.appendChild(svgEl('text', { x, y: y + 2, class: 'bc-emoji' }, ICON[piece]));
      } else if (lm && lm.over === i) {
        g.appendChild(svgEl('text', { x, y, class: 'bc-x' }, '✕'));
      }
      if (dests.has(i)) g.appendChild(svgEl('circle', { cx: x, cy: y, r: 16, class: 'bc-dest' + (dests.get(i) ? ' jump' : '') }));
      if (clickable) {
        g.addEventListener('click', () => onPoint(b, i));
        g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPoint(b, i); } });
      }
      svg.appendChild(g);
    }
  }

  function describe(b, mv, who, role) {
    const tag = 'Board ' + 'AB'[b] + ': ';
    if (mv.place) return tag + who + ' placed a goat on ' + ptName(mv.to) + '.';
    if (mv.over != null) return tag + who + "'s tiger jumped " + ptName(mv.from) + '→' + ptName(mv.to) + ' and captured the goat on ' + ptName(mv.over) + '! 🍖';
    return tag + who + ' moved a ' + (role === 'T' ? 'tiger' : 'goat') + ' ' + ptName(mv.from) + '→' + ptName(mv.to) + '.';
  }

  function doMove(b, mv) {
    const p = m.player;
    const role = m.boards[b].turn;
    E.moveOnBoard(m, b, mv);
    lastMove[b] = mv;
    log.add(describe(b, mv, names[p], role));
  }

  function onPoint(b, i) {
    if (busy || m.over || !isHuman(m.player) || !E.pendingBoards(m).includes(b)) return;
    const B = m.boards[b];
    let mv = null;
    if (B.turn === 'G' && B.toPlace > 0) mv = E.findMove(B, null, i);
    else if (sel && sel.b === b && sel.from === i) { sel = null; render(); return; }
    else if (sel && sel.b === b) mv = E.findMove(B, sel.from, i);
    if (!mv) {
      if (B.cells[i] === B.turn && E.legalMoves(B).some((x) => x.from === i)) sel = { b, from: i };
      else sel = null;
      render(); focusBoard(b, i);
      return;
    }
    sel = null;
    if (isClient()) {
      // Show the move right away; the host validates it and pushes the real state.
      const r = ask; ask = null;
      E.moveOnBoard(m, b, mv); lastMove[b] = mv; busy = true; render();
      r({ b, mv });
      return;
    }
    doMove(b, mv);
    afterMove();
  }

  function focusBoard(b, i) {
    // keep keyboard focus near the selected point after re-render
    const g = ui.cards[b].svg.querySelectorAll('g.bc-g')[i];
    if (g && g.getAttribute('tabindex') === '0' && typeof g.focus === 'function') g.focus();
  }

  function afterMove() {
    if (m.over) { render(); return finish(); }
    if (E.pendingBoards(m).length) { render(); return; }
    E.endTurn(m);
    if (m.over) { render(); return finish(); }
    beginTurn();
  }

  async function beginTurn() {
    const myGen = gen;
    const p = m.player;
    if (remote(p)) {
      busy = true; render();
      while (myGen === gen && !m.over && E.pendingBoards(m).length) {
        const pend = E.pendingBoards(m);
        const bot = () => ({ b: pend[0], mv: E.bestMove(m.boards[pend[0]], 1) });
        const a = await net.ask(seatIds[p], 'move', viewFor(p), { fallback: bot });
        if (myGen !== gen || m.over) return;
        if (a && a.resign) {
          m.over = true; m.result = { winner: 1 - p, loser: p, reason: 'resign' };
          return finish();
        }
        let b = a && pend.includes(a.b) ? a.b : null;
        let mv = b != null && a.mv && typeof a.mv === 'object' ? E.findMove(m.boards[b], a.mv.place ? null : a.mv.from, a.mv.to) : null;
        if (!mv) { const f = bot(); b = f.b; mv = f.mv; }
        doMove(b, mv);
        render();
      }
      if (myGen !== gen) return;
      busy = false;
      return afterMove();
    }
    if (isHuman(p)) {
      busy = false; render();
      if (opts.mode === 'pnp' && m.turnNo > 1) DP.toast(names[p] + ', your turn');
      return;
    }
    busy = true; render();
    await DP.sleep(500);
    for (const b of E.pendingBoards(m)) {
      if (myGen !== gen || m.over) return;
      const mv = E.bestMove(m.boards[b], opts.level);
      doMove(b, mv);
      render();
      if (m.over) break;
      await DP.sleep(650);
    }
    if (myGen !== gen) return;
    busy = false;
    afterMove();
  }

  function finish() {
    const r = m.result;
    gen++;
    busy = false; render();
    let text, title, win;
    const roleName = (role) => (role === 'G' ? 'Goats' : 'Tigers');
    if (r.reason === 'resign') {
      text = names[r.loser] + ' resigned.';
    } else if (r.reason === 'turnLimit') {
      text = 'Turn limit reached. Tiger captures: ' + names[0] + ' ' + r.captures[0] + ', ' + names[1] + ' ' + r.captures[1] + '.';
    } else {
      const how = r.reason === 'captures' ? 'captured 5 goats' : r.reason === 'tigersTrapped' ? 'trapped all four tigers' : 'left the goats with no legal move';
      text = names[r.winner] + ' won on Board ' + 'AB'[r.board] + ' as the ' + roleName(r.role) + ' (' + how + ').';
    }
    log.add('🏁 ' + text);
    if (net) {
      net.push('*', 'result', { winner: r.winner, text, g: gameNo });
      return setTimeout(() => showNetResult(r.winner, text), 700);
    }
    if (r.winner == null) { title = 'Draw'; win = opts.mode === 'ai' ? false : undefined; }
    else if (opts.mode === 'ai') { win = r.winner === 0; title = win ? 'You win the final!' : names[1] + ' wins'; }
    else { title = names[r.winner] + ' wins!'; win = undefined; }
    setTimeout(() => DP.showResult({ win, title, text, onAgain: setup }), 700);
  }

  async function resign() {
    if (busy || m.over || !isHuman(m.player)) return;
    const ok = await DP.confirm('Resign?', '<p>' + DP.esc(names[m.player]) + ' gives up the match.</p>');
    if (!ok || m.over) return;
    if (isClient()) {
      if (!ask) return;
      const r = ask; ask = null; busy = true; render();
      r({ resign: true });
      return;
    }
    const loser = m.player;
    m.over = true;
    m.result = { winner: 1 - loser, loser, reason: 'resign' };
    finish();
  }

  // ---------- Network play ----------
  function showNetResult(winner, text) {
    if (winner == null) return DP.showResult({ title: 'Draw', text, onAgain: netAgain });
    const win = winner === me;
    DP.showResult({ win, title: win ? 'You win the final!' : names[winner] + ' wins', text, onAgain: netAgain });
  }
  function netAgain() {
    if (net.role === 'host') start();
    else DP.toast('Waiting for the host to start the next match…');
  }

  /** Client: render the host's views and answer its 'move' asks with the normal board UI. */
  function netClient() {
    DP.clear(app.main);
    const wait = h('div', { class: 'dp-card bc-setup' });
    app.main.appendChild(wait);
    DPNet.waiting(wait, 'Connected. Waiting for ' + net.hostName + ' to start…');
    let shownGame = null;
    const early = [];
    const apply = (v) => {
      m = v.m; names = v.names; me = v.me; lastMove = v.lastMove || [null, null];
      if (shownGame !== v.gameNo) {
        shownGame = v.gameNo; sel = null; buildUI();
        early.splice(0).forEach((t) => log.add(t));
      }
      busy = !ask && !m.over;
    };
    net.on('view', (v) => { apply(v); render(); });
    net.on('log', (x) => { if (shownGame === x.g) log.add(x.t); else early.push(x.t); });
    net.on('result', (r) => r.g === shownGame && setTimeout(() => showNetResult(r.winner, r.text), 700));
    net.on('cancel', () => { ask = null; if (m) { sel = null; busy = !m.over; render(); } });
    net.onAsk('move', (v) => new Promise((res) => {
      ask = res; sel = null;
      apply(v); render();
    }));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's2-bagh-chal', min: 2, max: 2 });
    if (!r) return setup();
    net = r;
    if (net.role === 'host') start(); else netClient();
  })();
})();
