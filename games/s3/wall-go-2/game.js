(function () {
  'use strict';
  const { h } = DP;
  const E = window.WallGo2Engine;
  const N = E.N;
  const U = 100; // svg units per square
  const SVGNS = 'http://www.w3.org/2000/svg';
  const PERSON_COL = ['var(--p1)', 'var(--p2)', 'var(--p3)'];
  const ARROWS = ['↑', '→', '↓', '←'];
  const KEYDIR = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };

  const RULES = `
<p><b>Goal:</b> survive the Prison Match. Fence your pieces into the <b>biggest territory</b> on a 7×7 board by moving pieces and building walls.</p>
<h3>Format (Prison Match)</h3>
<ol>
<li><b>Match 1 — three players:</b> You and 2 bots, <b>2 pieces each</b>. The player with the biggest territory is <b>safe</b> immediately.</li>
<li><b>Final — the other two, 1v1:</b> a fresh board, <b>3 pieces each</b> (so there are 6 pieces on the board, as in Match 1). The winner survives and the loser is eliminated.</li>
</ol>
<p>You win if you're safe after Match 1 or if you win the Final.</p>
<h3>Setup of each match</h3>
<ul>
<li>Walls go on the lines <i>between</i> squares. The board's outer edge already counts as a wall.</li>
<li><b>Placement:</b> players take turns placing one piece at a time on any empty square, in snake order (1-2-3, 3-2-1). Match 1 seat order is random. In the Final, whoever ranked higher in Match 1 places first.</li>
</ul>
<h3>Your turn</h3>
<ol>
<li><b>Move</b> one of your pieces <b>0, 1 or 2 steps</b> orthogonally (up, down, left or right). It can't pass through walls or other pieces. Staying put counts as a 0-step move.</li>
<li><b>Build a wall</b> on any open side of the square where that piece stopped. It can't go on a side that already has a wall or on the board edge.</li>
</ol>
<p>Every turn adds exactly one wall, and walls are permanent.</p>
<h3>Territory</h3>
<ul>
<li>Walls split the board into <b>areas</b>: groups of squares that connect without crossing a wall.</li>
<li>An area with pieces of <b>only one player</b> is sealed. It becomes that player's territory and is shaded in their colour. An area with no pieces belongs to nobody.</li>
<li>A piece in a sealed area is finished and can't move any more. On your turn you must move a piece that still shares its area with a rival. If you have none, your turn is skipped.</li>
</ul>
<h3>End and scoring</h3>
<ul>
<li>A match ends when <b>no area holds pieces of two or more players</b>.</li>
<li>Your score is the number of squares in your sealed areas. Highest score wins.</li>
<li>Tie-break: the player with the bigger single area wins.</li>
</ul>
<h3>Other modes</h3>
<ul>
<li><b>Final only vs bot:</b> just the 1v1 game, 3 pieces each.</li>
<li><b>Pass-and-play:</b> the 1v1 game for two people sharing one device.</li>
</ul>
<h3>Controls</h3>
<ul>
<li>Tap one of your pieces. Gold-dotted squares show where it can go. Tap one, or tap the piece again to stay put.</li>
<li>Then choose the wall side. You can tap a dashed gold side, tap the square across it, use the ↑ → ↓ ← buttons, or press an arrow key. <b>Cancel</b> (or Esc) takes back the step.</li>
</ul>
<h3>House rules</h3>
<ul>
<li>The source only says that three players each moved two pieces and built walls. The 0–2 step move, the snake-order placement, and "biggest territory wins" follow the Season 2 Wall Go.</li>
<li>The two-stage format (the Match 1 winner is safe, and the other two play a 1v1 Final) mirrors the show's episode. The 3-pieces-each Final is our choice.</li>
<li>Sealed pieces are frozen, and a player with no movable piece is skipped. This guarantees the game ends, because there are only 84 wall spots.</li>
<li>Ties: if two players tie for 1st in Match 1 (same total and the same biggest area), both are safe and the third player is eliminated. A fully tied Final is replayed.</li>
</ul>`;

  const app = DP.mount({ id: 's3-wall-go-2', rules: RULES });

  let gen = 0;
  const cfg = { mode: 'prison', level: 'normal' };
  let G = null; // current match
  let room = null; // DPNet room in network play
  let net = false; // true on host and clients of a network game
  const isNetHost = () => net && room && room.role === 'host';
  // A seat is remote when a network client (not this device) controls it.
  const remoteSeat = (M, p) => isNetHost() && M.netIds && M.netIds[p] && M.netIds[p] !== 'host';
  let netModal = null; // client: stage/result dialog to close when the next match view arrives
  let matchSeq = 0;

  // ---------- setup screen ----------
  function setup() {
    gen++;
    G = null;
    DP.clear(app.main);
    const wrap = h('div', { class: 'w2-wrap dp-stack' });
    const modeBtns = {}, lvlBtns = {};
    const modes = [['prison', '⛓ Prison Match: you + 2 bots'], ['duel', '🤖 Final only: 1v1 vs bot'], ['pnp', '🤝 1v1 pass-and-play']];
    const levels = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']];
    const refresh = () => {
      for (const k in modeBtns) modeBtns[k].classList.toggle('on', cfg.mode === k);
      for (const k in lvlBtns) { lvlBtns[k].classList.toggle('on', cfg.level === k); lvlBtns[k].disabled = cfg.mode === 'pnp'; }
    };
    wrap.appendChild(h('h2', null, 'Wall Go II'));
    wrap.appendChild(h('p', { class: 'dp-muted' }, 'Move a piece up to 2 squares, then build a wall beside it. Finish first in the 3-player match, or survive the 1v1 Final.'));
    wrap.appendChild(h('div', { class: 'dp-small dp-muted' }, 'Mode'));
    wrap.appendChild(h('div', { class: 'w2-opts' }, modes.map(([k, label]) =>
      (modeBtns[k] = h('button', { class: 'dp-btn', onclick: () => { cfg.mode = k; refresh(); } }, label)))));
    wrap.appendChild(h('div', { class: 'dp-small dp-muted' }, 'Bot strength'));
    wrap.appendChild(h('div', { class: 'w2-opts' }, levels.map(([k, label]) =>
      (lvlBtns[k] = h('button', { class: 'dp-btn', onclick: () => { cfg.level = k; refresh(); } }, label)))));
    wrap.appendChild(h('button', { class: 'dp-btn primary block', onclick: start }, 'Start'));
    const st = DP.stats.get('s3-wall-go-2');
    if (st.played) wrap.appendChild(h('p', { class: 'dp-small dp-muted' }, `Record: survived ${st.wins} of ${st.played} games.`));
    app.main.appendChild(wrap);
    refresh();
  }

  // ---------- tournament flow ----------
  async function start() {
    const my = ++gen;
    if (cfg.mode === 'pnp') return runPnp(my);
    if (cfg.mode === 'duel') return runDuel(my);
    return runPrison(my);
  }

  async function runPrison(my) {
    const bots = DP.botNames(2);
    // persons: 0 = You, 1 & 2 = bots (colour stays with the person across matches)
    const people = [{ name: 'You', human: true, col: PERSON_COL[0] }, { name: bots[0], human: false, col: PERSON_COL[1] }, { name: bots[1], human: false, col: PERSON_COL[2] }];
    const seats = DP.shuffle([0, 1, 2]);
    const r1 = await playMatch(my, seats.map((i) => people[i]), 2, 'Match 1 of 2');
    if (my !== gen || !r1) return;
    const firsts = r1.filter((r) => r.rank === 1).map((r) => r.person);
    const table1 = resultTable(r1);
    if (firsts.indexOf(people[0]) >= 0) {
      const shared = firsts.length > 1;
      DP.showResult({ win: true, title: 'Safe!', html: `<p>${shared ? 'You tied for the biggest territory, so you are safe.' : 'You fenced in the biggest territory and are safe.'} ${shared ? 'The third player is eliminated.' : DP.esc(r1[1].person.name + ' and ' + r1[2].person.name + ' go to the Final.')}</p>` + table1, onAgain: setup });
      return;
    }
    if (firsts.length > 1) {
      DP.showResult({ win: false, title: 'Eliminated', html: '<p>Both bots tied for the biggest territory, so both are safe, and you are eliminated without a Final.</p>' + table1, onAgain: setup });
      return;
    }
    const other = r1.find((r) => r.person !== people[0] && r.rank !== 1);
    const mine = r1.find((r) => r.person === people[0]);
    await DP.modal({
      title: 'On to the Final',
      html: `<p><b>${DP.esc(firsts[0].name)}</b> is safe. You face <b>${DP.esc(other.person.name)}</b> in a 1v1 Final with 3 pieces each.</p>` + table1,
      buttons: [{ label: 'Start Final', value: true, primary: true }], dismissable: false,
    });
    if (my !== gen) return;
    let order;
    if (mine.rank < other.rank) order = [people[0], other.person];
    else if (mine.rank > other.rank) order = [other.person, people[0]];
    else order = DP.shuffle([people[0], other.person]);
    await runFinal(my, order, 'Final');
  }

  async function runDuel(my) {
    const bot = DP.botNames(1)[0];
    const order = DP.shuffle([{ name: 'You', human: true, col: PERSON_COL[0] }, { name: bot, human: false, col: PERSON_COL[1] }]);
    await runFinal(my, order, '1v1');
  }

  async function runFinal(my, order, label) {
    for (let attempt = 1; ; attempt++) {
      const rk = await playMatch(my, order, 3, attempt > 1 ? label + ' (replay ' + (attempt - 1) + ')' : label);
      if (my !== gen || !rk) return;
      const table = resultTable(rk);
      if (rk[0].rank === rk[1].rank) {
        await DP.modal({ title: 'Dead heat', html: '<p>Same territory and same biggest area. The Final is replayed.</p>' + table, buttons: [{ label: 'Replay', value: true, primary: true }], dismissable: false });
        if (my !== gen) return;
        continue;
      }
      const win = rk[0].person.human;
      const loser = rk[1].person.name;
      DP.showResult({
        win, title: win ? 'You survive!' : 'Eliminated',
        html: `<p>${win ? 'You won the ' + label + '. ' + DP.esc(loser) + ' is eliminated.' : DP.esc(rk[0].person.name) + ' fenced in more ground. You are eliminated.'}</p>` + table,
        onAgain: setup,
      });
      return;
    }
  }

  async function runPnp(my) {
    const order = [{ name: 'Player 1', human: true, col: PERSON_COL[0] }, { name: 'Player 2', human: true, col: PERSON_COL[1] }];
    const rk = await playMatch(my, order, 3, 'Pass-and-play');
    if (my !== gen || !rk) return;
    const table = resultTable(rk);
    if (rk[0].rank === rk[1].rank) DP.showResult({ title: 'Draw', html: '<p>Same territory and same biggest area.</p>' + table, onAgain: setup });
    else DP.showResult({ title: rk[0].person.name + ' wins', html: table, onAgain: setup });
  }

  // ---------- network play (host) ----------
  // Prison Match for up to 3 humans: host + clients take seats, any empty seat is a bot.
  async function runNet(my) {
    const players = room.players.slice(0, 3);
    const bots = DP.botNames(3 - players.length);
    const people = [0, 1, 2].map((i) => players[i]
      ? { name: players[i].name, human: true, col: PERSON_COL[i], netId: players[i].id }
      : { name: bots[i - players.length], human: false, col: PERSON_COL[i], netId: null });
    const seats = DP.shuffle(people.slice());
    const r1 = await playMatch(my, seats, 2, 'Match 1 of 2');
    if (my !== gen || !r1) return;
    const firsts = r1.filter((r) => r.rank === 1).map((r) => r.person);
    const table1 = resultTable(r1);
    const outcome = new Map(); // person -> { win, title, text }
    if (firsts.length > 1) {
      people.forEach((p) => outcome.set(p, firsts.indexOf(p) >= 0
        ? { win: true, title: 'Safe!', text: 'You tied for the biggest territory, so you are safe. The third player is eliminated.' }
        : { win: false, title: 'Eliminated', text: firsts.map((f) => f.name).join(' and ') + ' tied for the biggest territory, so you are eliminated without a Final.' }));
      return netFinish(people, outcome, table1);
    }
    const safe = firsts[0];
    const finalists = r1.filter((r) => r.person !== safe);
    const intro = `<p><b>${DP.esc(safe.name)}</b> is safe. <b>${DP.esc(finalists[0].person.name)}</b> and <b>${DP.esc(finalists[1].person.name)}</b> play a 1v1 Final with 3 pieces each.</p>` + table1;
    room.push('*', 'stage', { title: 'On to the Final', html: intro });
    await DP.modal({ title: 'On to the Final', html: intro, buttons: [{ label: 'Start Final', value: true, primary: true }], dismissable: false });
    if (my !== gen) return;
    let order;
    if (finalists[0].rank < finalists[1].rank) order = [finalists[0].person, finalists[1].person];
    else order = DP.shuffle([finalists[0].person, finalists[1].person]);
    for (let attempt = 1; ; attempt++) {
      const rk = await playMatch(my, order, 3, attempt > 1 ? 'Final (replay ' + (attempt - 1) + ')' : 'Final');
      if (my !== gen || !rk) return;
      const table = resultTable(rk);
      if (rk[0].rank === rk[1].rank) {
        const html = '<p>Same territory and same biggest area. The Final is replayed.</p>' + table;
        room.push('*', 'stage', { title: 'Dead heat', html });
        await DP.modal({ title: 'Dead heat', html, buttons: [{ label: 'Replay', value: true, primary: true }], dismissable: false });
        if (my !== gen) return;
        continue;
      }
      const w = rk[0].person, l = rk[1].person;
      outcome.set(safe, { win: true, title: 'Safe!', text: 'You fenced in the biggest territory in Match 1 and are safe. ' + w.name + ' won the Final; ' + l.name + ' is eliminated.' });
      outcome.set(w, { win: true, title: 'You survive!', text: 'You won the Final. ' + l.name + ' is eliminated.' });
      outcome.set(l, { win: false, title: 'Eliminated', text: w.name + ' fenced in more ground in the Final. You are eliminated.' });
      return netFinish(people, outcome, '<p class="dp-small dp-muted">Match 1</p>' + table1 + '<p class="dp-small dp-muted">Final</p>' + table);
    }
  }

  function netFinish(people, outcome, tables) {
    people.forEach((p) => {
      if (!p.netId) return;
      const o = outcome.get(p);
      const r = { win: o.win, title: o.title, html: '<p>' + DP.esc(o.text) + '</p>' + tables };
      if (p.netId === 'host') DP.showResult(Object.assign({ onAgain: netAgain }, r));
      else room.push(p.netId, 'result', r);
    });
  }
  function netAgain() {
    if (room.role === 'host') runNet(++gen);
    else DP.toast('Waiting for the host to start the next game…');
  }

  /** Everything a client may see. Wall Go has no hidden information; the state is fully public. */
  function viewFor(id) {
    const M = G;
    const s = M.s;
    return {
      key: M.key, label: M.label, names: M.names, col: M.col,
      me: M.netIds.indexOf(id),
      s: {
        n: s.n, k: s.k, hw: s.hw.slice(), vw: s.vw.slice(), board: s.board.slice(),
        pieces: s.pieces.map((p) => ({ owner: p.owner, cell: p.cell })),
        phase: s.phase, placeOrder: s.placeOrder.slice(), placeStep: s.placeStep, turn: s.turn, moves: s.moves, wallsBy: s.wallsBy.slice(),
      },
      last: M.last,
      preview: M.ui.resolve ? null : { sel: M.ui.sel, dest: M.ui.dest }, // a bot's step being shown
    };
  }
  function pushViews() {
    if (!G || !G.netIds) return;
    room.players.forEach((p) => { if (p.id !== 'host') room.push(p.id, 'view', viewFor(p.id)); });
  }
  function validAction(s, a) {
    if (!a || typeof a !== 'object') return false;
    if (s.phase === 'place') return Number.isInteger(a.place) && a.place >= 0 && a.place < E.CELLS && s.board[a.place] < 0;
    return E.isLegalMove(s, a);
  }
  function botAction(s) {
    return s.phase === 'place' ? { place: E.botPlacement(s, cfg.level) } : E.botMove(s, cfg.level);
  }
  async function remoteTurn(M, pid) {
    const s = M.s;
    setPrompt('Waiting for ' + M.names[pid] + '…', pid);
    render();
    const a = await room.ask(M.netIds[pid], 'turn', viewFor(M.netIds[pid]), { fallback: () => botAction(s) });
    return validAction(s, a) ? a : botAction(s);
  }

  // ---------- network play (client) ----------
  function netClient() {
    net = true;
    DP.clear(app.main);
    const wait = h('div', { class: 'w2-wrap' });
    app.main.appendChild(wait);
    DPNet.waiting(wait, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const closeNetModal = () => { if (netModal && netModal.parentNode) netModal.remove(); netModal = null; };
    const apply = (v) => {
      if (!G || G.key !== v.key) {
        closeNetModal();
        const seats = v.names.map((name, i) => ({ name, col: v.col[i], human: i === v.me }));
        buildMatch(gen, seats, v.label, E.newGame({ players: v.names.length, pieces: v.s.k }));
        G.key = v.key;
        G.me = v.me;
      }
      if (G.ui.resolve) { G.s = v.s; return; } // keep the local selection while choosing
      G.s = v.s;
      G.last = v.last;
      G.ui.sel = v.preview ? v.preview.sel : null;
      G.ui.dest = v.preview ? v.preview.dest : null;
    };
    const clientPrompt = () => {
      const s = G.s;
      if (s.phase === 'over') setPrompt(G.label + ' over.', null);
      else if (G.me < 0) setPrompt('You are watching. ' + G.names[s.turn] + ' is thinking…', s.turn);
      else setPrompt(G.names[s.turn] + ' is thinking…', s.turn);
    };
    room.on('view', (v) => {
      apply(v);
      render();
      if (!G.ui.resolve) clientPrompt();
    });
    room.on('log', (m) => { if (G) G.log.add(m); });
    room.on('stage', (st) => {
      closeNetModal();
      DP.modal({ title: st.title, html: st.html + '<p class="dp-small dp-muted">Waiting for the host to continue…</p>' });
      netModal = document.body.lastElementChild;
    });
    room.on('result', (r) => {
      closeNetModal();
      DP.showResult(Object.assign({ onAgain: netAgain }, r));
      netModal = document.body.lastElementChild;
    });
    room.on('cancel', () => {
      if (!G) return;
      G.ui.resolve = null; G.ui.sel = null; G.ui.dest = null;
      render(); clientPrompt();
    });
    room.onAsk('turn', (v) => { apply(v); return humanTurn(); });
  }

  function resultTable(rk) {
    const rows = rk.map((r) => `<tr><td>${r.rank}.</td><td><span class="w2-dot" style="background:${r.person.col}"></span> ${DP.esc(r.person.name)}</td><td style="text-align:right"><b>${r.total}</b> sq</td><td class="dp-muted" style="text-align:right">biggest ${r.largest}</td></tr>`).join('');
    return `<table class="w2-table">${rows}</table>`;
  }

  // ---------- one match ----------
  function playMatch(my, seats, pieces, label) {
    return new Promise((resolve) => {
      const s = E.newGame({ players: seats.length, pieces });
      buildMatch(my, seats, label, s);
      if (isNetHost()) {
        G.key = ++matchSeq + ':' + Date.now();
        G.netIds = seats.map((p) => p.netId || null);
        G.me = G.netIds.indexOf('host');
        const add = G.log.add;
        G.log.add = (m) => { add(m); room.push('*', 'log', String(m)); };
        render(); // clients build the new board before the first log line arrives
      }
      G.log.add('▶ ' + label + ': ' + G.names.join(' → ') + '. ' + pieces + ' pieces each, placed in snake order.');
      loop(G).then((rk) => resolve(rk));
    });
  }

  function buildMatch(my, seats, label, s) {
    DP.clear(app.main);
    const n = seats.length;
    const els = {};
    const wrap = h('div', { class: 'w2-wrap' });
    els.status = h('div', { class: 'dp-status w2-status' });
    els.prompt = h('div', { class: 'w2-prompt', 'aria-live': 'polite' });
    els.svg = document.createElementNS(SVGNS, 'svg');
    els.svg.setAttribute('viewBox', `-34 -34 ${N * U + 40} ${N * U + 40}`);
    els.svg.setAttribute('class', 'w2-board');
    els.svg.setAttribute('aria-label', 'Wall Go board');
    els.actions = h('div', { class: 'w2-actions hidden' });
    els.dirBtns = [0, 1, 2, 3].map((d) => h('button', { class: 'dp-btn', 'aria-label': 'Wall on ' + E.DIR_NAMES[d] + ' side', onclick: () => pickWall(d) }, ARROWS[d]));
    els.cancel = h('button', { class: 'dp-btn', onclick: cancelSel }, 'Cancel');
    els.dirBtns.forEach((b) => els.actions.appendChild(b));
    els.actions.appendChild(els.cancel);
    wrap.appendChild(els.status);
    wrap.appendChild(els.prompt);
    wrap.appendChild(els.svg);
    wrap.appendChild(els.actions);
    const log = DP.log(wrap);
    app.main.appendChild(wrap);
    G = {
      my, s, n, label, seats,
      names: seats.map((p) => p.name), human: seats.map((p) => p.human), col: seats.map((p) => p.col),
      log, els, ui: { sel: null, dest: null, resolve: null }, last: null,
      me: null, // network play: this device's seat (-1 = watching); null in local play
    };
  }

  // ---------- rendering ----------
  const svgEl = (tag, attrs) => {
    const el = document.createElementNS(SVGNS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  };
  function wallLine(arr, j) {
    if (arr === 'hw') { const r = Math.floor(j / N), c = j % N; return [c * U + 8, (r + 1) * U, (c + 1) * U - 8, (r + 1) * U]; }
    const r = Math.floor(j / (N - 1)), c = j % (N - 1);
    return [(c + 1) * U, r * U + 8, (c + 1) * U, (r + 1) * U - 8];
  }

  function render() {
    const { s, els, ui } = G;
    const svg = els.svg;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const reg = E.regions(s);
    const sc = E.scores(s, reg);
    const humanTurn = s.phase !== 'over' && G.human[s.turn] && !!ui.resolve;
    const movable = humanTurn && s.phase === 'play' ? E.movablePieces(s, s.turn, reg) : [];
    const dests = humanTurn && ui.sel != null && ui.dest == null ? E.destinations(s, ui.sel) : [];
    const across = new Map(); // neighbour square -> wall direction
    if (ui.dest != null) E.wallOptions(s, ui.dest).forEach((d) => across.set(E.step(ui.dest, d), d));

    svg.appendChild(svgEl('rect', { class: 'w2-bg', x: -4, y: -4, width: N * U + 8, height: N * U + 8, rx: 10 }));
    for (let c = 0; c < N; c++) { const t = svgEl('text', { class: 'w2-lab', x: c * U + U / 2, y: -17 }); t.textContent = 'ABCDEFG'[c]; svg.appendChild(t); }
    for (let r = 0; r < N; r++) { const t = svgEl('text', { class: 'w2-lab', x: -17, y: r * U + U / 2 }); t.textContent = r + 1; svg.appendChild(t); }

    for (let i = 0; i < E.CELLS; i++) {
      const [r, c] = E.rc(i);
      const g = svgEl('g', { class: 'w2-g' });
      const rect = svgEl('rect', { class: 'w2-cell', x: c * U + 2, y: r * U + 2, width: U - 4, height: U - 4, rx: 8 });
      const rg = reg.list[reg.regionOf[i]];
      if (rg.owners.length === 1 && s.phase !== 'place') { rect.style.fill = G.col[rg.owners[0]]; rect.style.fillOpacity = '0.3'; }
      g.appendChild(rect);
      let clickable = false;
      if (humanTurn) {
        if (s.phase === 'place') clickable = s.board[i] < 0;
        else if (ui.dest != null) clickable = across.has(i);
        else if (ui.sel != null && dests.indexOf(i) >= 0) clickable = true;
        else if (s.board[i] >= 0 && movable.indexOf(s.board[i]) >= 0) clickable = true;
      }
      if (dests.indexOf(i) >= 0) {
        g.classList.add('dest');
        if (s.board[i] < 0) g.appendChild(svgEl('circle', { class: 'w2-destdot', cx: c * U + U / 2, cy: r * U + U / 2, r: 10 }));
      }
      if (across.has(i)) g.classList.add('across');
      if (G.last && G.last.cell === i && ui.sel == null) g.classList.add('last');
      if ((ui.sel != null && ui.dest == null && s.pieces[ui.sel].cell === i) || ui.dest === i) g.classList.add('sel');
      if (clickable) {
        g.classList.add('click');
        g.setAttribute('tabindex', '0');
        g.setAttribute('role', 'button');
        g.setAttribute('aria-label', E.cellName(i));
        g.addEventListener('click', () => onCell(i));
        g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onCell(i); } });
      }
      svg.appendChild(g);
    }
    ['hw', 'vw'].forEach((arr) => s[arr].forEach((o, j) => {
      if (o < 0) return;
      const [x1, y1, x2, y2] = wallLine(arr, j);
      const fresh = G.last && G.last.wall && G.last.wall.arr === arr && G.last.wall.j === j;
      const ln = svgEl('line', { class: 'w2-wall' + (fresh ? ' fresh' : ''), x1, y1, x2, y2 });
      ln.style.stroke = G.col[o];
      svg.appendChild(ln);
    }));
    s.pieces.forEach((p, pi) => {
      let cell = p.cell;
      if (ui.dest != null && ui.sel === pi) {
        cell = ui.dest;
        if (ui.dest !== p.cell) {
          const [r0, c0] = E.rc(p.cell);
          const gh = svgEl('circle', { class: 'w2-piece w2-ghost', cx: c0 * U + U / 2, cy: r0 * U + U / 2, r: 30 });
          gh.style.fill = G.col[p.owner];
          svg.appendChild(gh);
        }
      }
      const [r, c] = E.rc(cell);
      const ci = svgEl('circle', { class: 'w2-piece', cx: c * U + U / 2, cy: r * U + U / 2, r: 30 });
      ci.style.fill = G.col[p.owner];
      svg.appendChild(ci);
      if (G.me != null ? p.owner === G.me : (G.human[p.owner] && !G.human.every(Boolean))) {
        const t = svgEl('text', { class: 'w2-me', x: c * U + U / 2, y: r * U + U / 2 + 2 });
        t.textContent = '★';
        svg.appendChild(t);
      }
    });
    if (ui.dest != null) {
      for (const [, d] of across) {
        const w = E.wallSlot(ui.dest, d);
        const [x1, y1, x2, y2] = wallLine(w.arr, w.j);
        const hint = svgEl('line', { class: 'w2-hint', x1, y1, x2, y2 });
        if (humanTurn) hint.addEventListener('click', () => pickWall(d));
        svg.appendChild(hint);
      }
    }

    DP.clear(els.status);
    els.status.appendChild(h('span', { class: 'dp-pill accent' }, G.label));
    for (let p = 0; p < G.n; p++) {
      const pill = h('span', { class: 'dp-pill w2-pill' + (s.phase !== 'over' && s.turn === p ? ' active' : '') },
        h('span', { class: 'w2-dot', style: { background: G.col[p] } }), G.names[p] + (G.me === p ? ' (you)' : ''),
        s.phase === 'place' ? null : h('span', { class: 'dp-mono' }, '🏠' + sc.total[p]));
      pill.style.borderColor = G.col[p];
      els.status.appendChild(pill);
    }
    if (s.phase !== 'place') els.status.appendChild(h('span', { class: 'dp-pill' }, '🧱 ' + s.moves + '/' + E.WALL_SLOTS));

    const showWall = humanTurn && ui.dest != null;
    els.actions.classList.toggle('hidden', !(humanTurn && ui.sel != null));
    els.dirBtns.forEach((b, d) => { b.disabled = !showWall || !Array.from(across.values()).includes(d); });
    els.cancel.disabled = !(humanTurn && ui.sel != null);
    if (isNetHost()) pushViews();
  }

  function setPrompt(text, pid) {
    G.els.prompt.textContent = text;
    G.els.prompt.style.color = pid != null ? G.col[pid] : '';
  }

  // ---------- human input ----------
  function onCell(i) {
    if (!G || !G.ui.resolve) return;
    const { s, ui } = G;
    if (s.phase === 'place') {
      if (s.board[i] < 0) finishHuman({ place: i });
      return;
    }
    if (ui.dest != null) {
      for (const d of E.wallOptions(s, ui.dest)) if (E.step(ui.dest, d) === i) { pickWall(d); return; }
      return;
    }
    const pi = s.board[i];
    if (ui.sel != null && pi === ui.sel) { chooseDest(i); return; } // stay put
    if (pi >= 0 && E.movablePieces(s, s.turn).indexOf(pi) >= 0) { ui.sel = pi; render(); updatePrompt(); return; }
    if (ui.sel != null) chooseDest(i);
  }
  function chooseDest(i) {
    const { s, ui } = G;
    if (E.destinations(s, ui.sel).indexOf(i) < 0) return;
    ui.dest = i;
    render(); updatePrompt();
  }
  function pickWall(d) {
    if (!G || !G.ui.resolve) return;
    const { s, ui } = G;
    if (ui.sel == null || ui.dest == null) return;
    if (E.wallOptions(s, ui.dest).indexOf(d) < 0) return;
    finishHuman({ piece: ui.sel, to: ui.dest, wall: d });
  }
  function cancelSel() {
    if (!G || !G.ui.resolve) return;
    const ui = G.ui;
    if (ui.dest != null) ui.dest = null;
    else if (E.movablePieces(G.s, G.s.turn).length > 1) ui.sel = null;
    render(); updatePrompt();
  }
  function finishHuman(action) {
    const r = G.ui.resolve;
    G.ui.resolve = null; G.ui.sel = null; G.ui.dest = null;
    r(action);
  }
  function updatePrompt() {
    const { s, ui } = G;
    const lead = G.me == null && G.human.every(Boolean) ? G.names[s.turn] + ': ' : net ? 'Your turn. ' : '';
    if (s.phase === 'place') setPrompt(lead + 'Tap an empty square to place a piece.', s.turn);
    else if (ui.sel == null) setPrompt(lead + 'Tap one of your pieces to move it.', s.turn);
    else if (ui.dest == null) setPrompt(lead + 'Tap a gold square (or the piece itself to stay).', s.turn);
    else setPrompt(lead + 'Choose a side for your wall.', s.turn);
  }
  document.addEventListener('keydown', (e) => {
    if (!G || !G.ui.resolve || document.querySelector('.dp-modal-backdrop')) return;
    if (e.key in KEYDIR && G.ui.dest != null) { e.preventDefault(); pickWall(KEYDIR[e.key]); }
    else if (e.key === 'Escape' && G.ui.sel != null) { e.preventDefault(); cancelSel(); }
  });

  function humanTurn() {
    return new Promise((resolve) => {
      G.ui.resolve = resolve; G.ui.sel = null; G.ui.dest = null;
      if (G.s.phase === 'play') {
        const mv = E.movablePieces(G.s, G.s.turn);
        if (mv.length === 1) G.ui.sel = mv[0];
      }
      render(); updatePrompt();
    });
  }

  // ---------- match loop ----------
  function describeMove(pid, m, from) {
    const stepTxt = from === m.to ? 'stayed on ' + E.cellName(from) : 'moved ' + E.cellName(from) + ' → ' + E.cellName(m.to);
    return G.names[pid] + ' ' + stepTxt + ' and walled the ' + E.DIR_NAMES[m.wall] + ' side.';
  }
  function logSealed(before, after) {
    const key = (r) => r.cells.slice().sort((a, b) => a - b).join(',');
    const prev = new Set(before.list.filter((r) => r.owners.length === 1).map(key));
    for (const r of after.list) {
      if (r.owners.length === 1 && !prev.has(key(r))) {
        G.log.add('🔒 ' + G.names[r.owners[0]] + ' sealed an area of ' + r.cells.length + ' square' + (r.cells.length === 1 ? '' : 's') + '.');
      }
    }
  }

  async function loop(M) {
    const s = M.s;
    const alive = () => G === M && M.my === gen;
    while (s.phase !== 'over') {
      if (!alive()) return null;
      const pid = s.turn;
      let skipped = [];
      if (M.human[pid]) {
        const a = remoteSeat(M, pid) ? await remoteTurn(M, pid) : await humanTurn();
        if (!alive()) return null;
        if (s.phase === 'place') {
          E.applyPlace(s, a.place);
          M.last = { cell: a.place };
          M.log.add(M.names[pid] + ' placed a piece on ' + E.cellName(a.place) + '.');
        } else {
          const from = s.pieces[a.piece].cell;
          const before = E.regions(s);
          skipped = E.applyMove(s, a);
          M.last = { cell: a.to, wall: E.wallSlot(a.to, a.wall) };
          M.log.add(describeMove(pid, a, from));
          logSealed(before, E.regions(s));
        }
      } else {
        setPrompt(M.names[pid] + ' is thinking…', pid);
        render();
        await DP.sleep(s.phase === 'place' ? 500 : 650);
        if (!alive()) return null;
        if (s.phase === 'place') {
          const c = E.botPlacement(s, cfg.level);
          E.applyPlace(s, c);
          M.last = { cell: c };
          M.log.add(M.names[pid] + ' placed a piece on ' + E.cellName(c) + '.');
        } else {
          const m = E.botMove(s, cfg.level);
          const from = s.pieces[m.piece].cell;
          M.ui.sel = m.piece; M.ui.dest = m.to; // show the step, then the wall
          render();
          await DP.sleep(450);
          if (!alive()) return null;
          M.ui.sel = null; M.ui.dest = null;
          const before = E.regions(s);
          skipped = E.applyMove(s, m);
          M.last = { cell: m.to, wall: E.wallSlot(m.to, m.wall) };
          M.log.add(describeMove(pid, m, from));
          logSealed(before, E.regions(s));
        }
      }
      if (s.phase === 'play') skipped.forEach((q) => M.log.add('⏭ ' + M.names[q] + ' has no unsealed pieces and is skipped.'));
      render();
    }
    if (!alive()) return null;
    render();
    const rk = E.ranking(s).map((r) => Object.assign(r, { person: M.seats[r.pid] }));
    M.log.add('🏁 Every area is sealed. ' + rk.map((r) => M.names[r.pid] + ' ' + r.total).join(', ') + '.');
    setPrompt(M.label + ' over.', null);
    await DP.sleep(1100);
    if (!alive()) return null;
    return rk;
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-wall-go-2', min: 2, max: 3 });
    if (!r) return setup();
    room = r;
    net = true;
    if (room.role === 'host') runNet(++gen); else netClient();
  })();
})();
