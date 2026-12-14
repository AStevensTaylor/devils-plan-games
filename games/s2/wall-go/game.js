(function () {
  'use strict';
  const { h } = DP;
  const E = window.WallGoEngine;
  const N = E.N;
  const U = 100; // svg units per cell
  const SVGNS = 'http://www.w3.org/2000/svg';
  const PCOL = ['var(--p1)', 'var(--p2)', 'var(--p3)', 'var(--p4)'];
  const ARROWS = ['↑', '→', '↓', '←'];
  const KEYDIR = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };

  const RULES = `
<p><b>Goal:</b> finish the game owning the <b>largest territory</b>. You build walls on a 7×7 board to fence your own pieces into areas that no rival piece can reach.</p>
<h3>Setup</h3>
<ul>
<li>The board is a 7×7 grid of squares. Walls go on the lines <i>between</i> squares. The board's outer edge already counts as a wall.</li>
<li><b>3-player game</b> (as on the show): You and 2 bots, with <b>2 pieces each</b>. <b>1v1 game</b> (vs a bot or pass-and-play): <b>4 pieces each</b>.</li>
<li><b>Placement:</b> players take turns putting one piece at a time on any empty square, in snake order (1-2-3, 3-2-1, …). The seat order is random.</li>
</ul>
<h3>Your turn</h3>
<ol>
<li><b>Move</b> one of your pieces <b>0, 1 or 2 steps</b> orthogonally (up/down/left/right). It can't pass through walls or other pieces, and it can't end on an occupied square. Staying put counts as a move of 0 steps.</li>
<li><b>Build a wall</b> on one of the 4 sides of the square where that piece ended. The side must not already have a wall and must not be the board edge.</li>
</ol>
<p>Moving and building are one turn. Every turn adds exactly one wall, and walls are permanent.</p>
<h3>Territory</h3>
<ul>
<li>Walls split the board into <b>areas</b>: groups of squares connected without crossing a wall.</li>
<li>An area that contains pieces of <b>only one player</b> is sealed: it's that player's territory and is shaded in their colour. An area with nobody's pieces belongs to no one.</li>
<li>Pieces in sealed areas are finished and can't move any more. Each turn you must move a piece that still shares its area with a rival. If you have none, your turn is skipped.</li>
</ul>
<h3>End and scoring</h3>
<ul>
<li>The game ends as soon as <b>no area contains pieces of two or more players</b>.</li>
<li>Your score is the total number of squares in all of your sealed areas. Highest score wins.</li>
<li>Tie-break: the player with the larger single area wins. If that's tied too, those players share the place.</li>
<li>On the show, the biggest territory earned a reward and immunity, and the smallest was sent to a rematch. Here, finishing 1st (or tied 1st) is a win.</li>
</ul>
<h3>Controls</h3>
<ul>
<li>Tap one of your pieces. Gold-dotted squares show where it can go. Tap one of them (or tap the piece again to stay put).</li>
<li>Then pick the wall side: tap a dashed gold side, tap the neighbouring square across it, use the ↑ → ↓ ← buttons, or press the arrow keys. <b>Cancel</b> (or Esc) undoes the step before the wall is built.</li>
</ul>
<h3>House rules</h3>
<ul>
<li>Piece counts (2 each with 3 players, 4 each in 1v1), the snake-order placement, and the 0–2 step move are our reading of the show's rules.</li>
<li>The "pieces in sealed areas can't move, and a player with no movable pieces is skipped" rule is ours. It guarantees the game ends: every turn adds a wall, and there are only 84 wall spots.</li>
<li>The tie-break by largest single area is ours.</li>
</ul>`;

  const app = DP.mount({ id: 's2-wall-go', rules: RULES });

  let gen = 0;
  let cfg = { mode: '3p', level: 'normal' };
  let G = null; // { s, names, human[], log, ui, els }

  // ---------- network play (host-authoritative) ----------
  let mode = 'local';  // 'local' | 'net'
  let room = null;     // DPNet room when mode === 'net'
  let seatIds = [];    // net host: DPNet player id per seat (null = bot, 'host' = this device)
  let me = -1;         // net: seat shown on this screen
  let gameNo = 0;      // net: bumps each new game so clients can drop a stale result dialog
  let netCfg = { mode: '3p', level: 'normal' };
  const isNetHost = () => mode === 'net' && room && room.role === 'host';
  const isClient = () => mode === 'net' && room && room.role === 'client';
  const remote = (p) => isNetHost() && seatIds[p] != null && seatIds[p] !== 'host';

  function setup() {
    gen++;
    DP.clear(app.main);
    const wrap = h('div', { class: 'wg-wrap wg-setup dp-stack' });
    const modeBtns = {}, lvlBtns = {};
    const modes = [['3p', '👥 You vs 2 bots'], ['ai', '🤖 1v1 vs bot'], ['pnp', '🤝 1v1 pass-and-play']];
    const levels = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']];
    const refresh = () => {
      for (const k in modeBtns) modeBtns[k].classList.toggle('on', cfg.mode === k);
      for (const k in lvlBtns) { lvlBtns[k].classList.toggle('on', cfg.level === k); lvlBtns[k].disabled = cfg.mode === 'pnp'; }
    };
    wrap.appendChild(h('h2', null, 'Wall Go'));
    wrap.appendChild(h('p', { class: 'dp-muted' }, 'Move a piece up to 2 squares, then build a wall beside it. Fence in the biggest territory.'));
    wrap.appendChild(h('div', { class: 'dp-small dp-muted' }, 'Mode'));
    wrap.appendChild(h('div', { class: 'wg-opts' }, modes.map(([k, label]) =>
      (modeBtns[k] = h('button', { class: 'dp-btn', onclick: () => { cfg.mode = k; refresh(); } }, label)))));
    wrap.appendChild(h('div', { class: 'dp-small dp-muted' }, 'Bot strength'));
    wrap.appendChild(h('div', { class: 'wg-opts' }, levels.map(([k, label]) =>
      (lvlBtns[k] = h('button', { class: 'dp-btn', onclick: () => { cfg.level = k; refresh(); } }, label)))));
    wrap.appendChild(h('button', { class: 'dp-btn primary block', onclick: start }, 'Start game'));
    const st = DP.stats.get('s2-wall-go');
    if (st.played) wrap.appendChild(h('p', { class: 'dp-small dp-muted' }, `Record vs bots: ${st.wins} wins in ${st.played} games.`));
    app.main.appendChild(wrap);
    refresh();
  }

  function start() {
    const my = ++gen;
    DP.clear(app.main);
    const n = cfg.mode === '3p' ? 3 : 2;
    const s = E.newGame({ players: n, pieces: n === 2 ? 4 : 2 });
    const names = [], human = [];
    if (cfg.mode === 'pnp') {
      const first = Math.random() < 0.5 ? 0 : 1;
      names[first] = 'Player 1'; names[1 - first] = 'Player 2';
      human[0] = human[1] = true;
    } else {
      const bots = DP.botNames(n - 1);
      const seat = DP.randInt(0, n - 1);
      let b = 0;
      for (let p = 0; p < n; p++) {
        if (p === seat) { names[p] = 'You'; human[p] = true; } else { names[p] = bots[b++]; human[p] = false; }
      }
    }
    const { els, log } = buildLayout();
    G = { my, s, n, names, human, log, els, ui: { sel: null, dest: null, resolve: null }, last: null };
    const order = [];
    for (let p = 0; p < n; p++) order.push(names[p]);
    log.add('Turn order: ' + order.join(' → ') + '. Placement goes in snake order.');
    loop(my);
  }

  function buildLayout() {
    DP.clear(app.main);
    const els = {};
    const wrap = h('div', { class: 'wg-wrap' });
    els.status = h('div', { class: 'dp-status wg-status dp-row' });
    els.prompt = h('div', { class: 'wg-prompt' });
    els.svg = document.createElementNS(SVGNS, 'svg');
    els.svg.setAttribute('viewBox', `-34 -34 ${N * U + 40} ${N * U + 40}`);
    els.svg.setAttribute('class', 'wg-board');
    els.svg.setAttribute('role', 'grid');
    els.svg.setAttribute('aria-label', 'Wall Go board');
    els.actions = h('div', { class: 'wg-actions hidden' });
    els.dirBtns = [0, 1, 2, 3].map((d) => h('button', { class: 'dp-btn', 'aria-label': 'Wall on ' + E.DIR_NAMES[d] + ' side', onclick: () => pickWall(d) }, ARROWS[d]));
    els.cancel = h('button', { class: 'dp-btn wg-cancel', onclick: cancelSel }, 'Cancel');
    els.dirBtns.forEach((b) => els.actions.appendChild(b));
    els.actions.appendChild(els.cancel);
    wrap.appendChild(els.status);
    wrap.appendChild(els.prompt);
    wrap.appendChild(els.svg);
    wrap.appendChild(els.actions);
    const log = DP.log(wrap);
    log.el.classList.add('wg-log');
    app.main.appendChild(wrap);
    if (isNetHost()) { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
    return { els, log };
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
    const humanTurn = s.phase !== 'over' && G.human[s.turn] && ui.resolve;
    const movable = humanTurn && s.phase === 'play' ? E.movablePieces(s, s.turn, reg) : [];
    const dests = ui.sel != null && ui.dest == null ? E.destinations(s, ui.sel) : [];
    const across = new Map(); // neighbour cell -> dir
    if (ui.dest != null) E.wallOptions(s, ui.dest).forEach((d) => across.set(E.step(ui.dest, d), d));

    svg.appendChild(svgEl('rect', { class: 'wg-bg', x: -4, y: -4, width: N * U + 8, height: N * U + 8, rx: 10 }));
    for (let c = 0; c < N; c++) { const t = svgEl('text', { class: 'wg-lab', x: c * U + U / 2, y: -17 }); t.textContent = 'ABCDEFG'[c]; svg.appendChild(t); }
    for (let r = 0; r < N; r++) { const t = svgEl('text', { class: 'wg-lab', x: -17, y: r * U + U / 2 }); t.textContent = r + 1; svg.appendChild(t); }

    for (let i = 0; i < E.CELLS; i++) {
      const [r, c] = E.rc(i);
      const g = svgEl('g', { class: 'wg-g', 'data-cell': i });
      const rect = svgEl('rect', { class: 'wg-cell', x: c * U + 2, y: r * U + 2, width: U - 4, height: U - 4, rx: 8 });
      const rg = reg.list[reg.regionOf[i]];
      if (rg.owners.length === 1 && s.phase !== 'place') { rect.style.fill = PCOL[rg.owners[0]]; rect.style.fillOpacity = '0.28'; }
      g.appendChild(rect);
      let clickable = false;
      if (humanTurn) {
        if (s.phase === 'place') clickable = s.board[i] < 0;
        else if (ui.dest != null) clickable = across.has(i);
        else if (ui.sel != null && dests.indexOf(i) >= 0) clickable = true;
        else if (s.board[i] >= 0 && movable.indexOf(s.board[i]) >= 0) clickable = true;
      }
      if (ui.sel != null && ui.dest == null && dests.indexOf(i) >= 0) {
        g.classList.add('dest');
        if (s.board[i] < 0) g.appendChild(svgEl('circle', { class: 'wg-destdot', cx: c * U + U / 2, cy: r * U + U / 2, r: 10 }));
      }
      if (across.has(i)) g.classList.add('across');
      if (G.last && G.last.cell === i && ui.sel == null) g.classList.add('last');
      if (ui.sel != null && s.pieces[ui.sel].cell === i && ui.dest == null) g.classList.add('sel');
      if (ui.dest === i) g.classList.add('sel');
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
    // walls
    ['hw', 'vw'].forEach((arr) => s[arr].forEach((o, j) => {
      if (o < 0) return;
      const [x1, y1, x2, y2] = wallLine(arr, j);
      const fresh = G.last && G.last.wall && G.last.wall.arr === arr && G.last.wall.j === j;
      const ln = svgEl('line', { class: 'wg-wall' + (fresh ? ' fresh' : ''), x1, y1, x2, y2 });
      ln.style.stroke = PCOL[o];
      svg.appendChild(ln);
    }));
    // pieces
    s.pieces.forEach((p, pi) => {
      let cell = p.cell;
      if (ui.dest != null && ui.sel === pi) {
        cell = ui.dest;
        if (ui.dest !== p.cell) {
          const [r0, c0] = E.rc(p.cell);
          const gh = svgEl('circle', { class: 'wg-piece wg-ghost', cx: c0 * U + U / 2, cy: r0 * U + U / 2, r: 30 });
          gh.style.fill = PCOL[p.owner];
          svg.appendChild(gh);
        }
      }
      const [r, c] = E.rc(cell);
      const ci = svgEl('circle', { class: 'wg-piece', cx: c * U + U / 2, cy: r * U + U / 2, r: 30 });
      ci.style.fill = PCOL[p.owner];
      svg.appendChild(ci);
    });
    // wall hints
    if (ui.dest != null) {
      for (const [, d] of across) {
        const w = E.wallSlot(ui.dest, d);
        const [x1, y1, x2, y2] = wallLine(w.arr, w.j);
        const hint = svgEl('line', { class: 'wg-hint', x1, y1, x2, y2 });
        hint.addEventListener('click', () => pickWall(d));
        svg.appendChild(hint);
      }
    }

    // status
    DP.clear(els.status);
    for (let p = 0; p < G.n; p++) {
      const pill = h('span', { class: 'dp-pill' + (s.phase !== 'over' && s.turn === p ? ' active' : '') },
        h('span', { class: 'wg-dot', style: { background: PCOL[p] } }), G.names[p] + (mode === 'net' && p === me ? ' (you)' : ''),
        h('span', { class: 'dp-mono' }, s.phase === 'place' ? '' : '🏠' + sc.total[p]));
      pill.style.borderColor = PCOL[p];
      els.status.appendChild(pill);
    }
    if (s.phase === 'play') els.status.appendChild(h('span', { class: 'dp-pill' }, '🧱 ' + s.moves));

    // actions
    const showActs = humanTurn && ui.dest != null;
    els.actions.classList.toggle('hidden', !(humanTurn && (ui.sel != null)));
    els.dirBtns.forEach((b, d) => { b.disabled = !showActs || !Array.from(across.values()).includes(d); });
    els.cancel.disabled = !(humanTurn && ui.sel != null);
    if (isNetHost()) seatIds.forEach((id, p) => { if (remote(p)) room.push(id, 'view', viewFor(p)); });
  }

  /** Seat p's view. Wall Go is a perfect-information game: the whole board is public. Only names,
   *  the last move marker, the shown bot step and this seat's index are added; no host UI state. */
  function viewFor(p) {
    const s = G.s;
    const localTurn = s.phase !== 'over' && G.human[s.turn];
    const anim = !localTurn && G.ui.sel != null ? { sel: G.ui.sel, dest: G.ui.dest } : null;
    const prompt = s.phase === 'over' ? 'Game over.' : G.names[s.turn] + (localTurn || remote(s.turn) ? ' is choosing…' : ' is thinking…');
    return { s: E.clone(s), names: G.names.slice(), me: p, last: G.last, anim, prompt, promptSeat: s.phase === 'over' ? null : s.turn, game: gameNo };
  }

  function setPrompt(text, pid) {
    G.els.prompt.textContent = text;
    G.els.prompt.style.color = pid != null ? PCOL[pid] : '';
  }

  // ---------- human input ----------
  function onCell(i) {
    if (!G || !G.ui.resolve) return;
    const { s, ui } = G;
    if (s.phase === 'place') {
      if (s.board[i] >= 0) return;
      finishHuman({ place: i });
      return;
    }
    if (ui.dest != null) {
      for (const d of E.wallOptions(s, ui.dest)) if (E.step(ui.dest, d) === i) { pickWall(d); return; }
      return;
    }
    const pi = s.board[i];
    if (ui.sel != null && pi === ui.sel) { chooseDest(i); return; } // stay put
    if (pi >= 0 && E.movablePieces(s, s.turn).indexOf(pi) >= 0) { ui.sel = pi; render(); updatePrompt(); return; }
    if (ui.sel != null && E.destinations(s, ui.sel).indexOf(i) >= 0) { chooseDest(i); return; }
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
    if (ui.dest != null) ui.dest = null; else ui.sel = null;
    render(); updatePrompt();
  }
  function finishHuman(action) {
    const r = G.ui.resolve;
    G.ui.resolve = null; G.ui.sel = null; G.ui.dest = null;
    r(action);
  }
  function updatePrompt() {
    const { s, ui } = G;
    const who = G.names[s.turn];
    const lead = cfg.mode === 'pnp' ? who + ': ' : '';
    if (s.phase === 'place') setPrompt(lead + 'Tap an empty square to place a piece.', s.turn);
    else if (ui.sel == null) setPrompt(lead + 'Tap one of your pieces to move.', s.turn);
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

  // ---------- game loop ----------
  function describeMove(s, pid, m, from) {
    const stepTxt = from === m.to ? 'stayed on ' + E.cellName(from) : 'moved ' + E.cellName(from) + ' → ' + E.cellName(m.to);
    return G.names[pid] + ' ' + stepTxt + ' and walled the ' + E.DIR_NAMES[m.wall] + ' side.';
  }
  function logSealed(before, after) {
    const prev = new Set(before.list.filter((r) => r.owners.length === 1).map((r) => r.cells.slice().sort((a, b) => a - b).join(',')));
    for (const r of after.list) {
      if (r.owners.length === 1 && !prev.has(r.cells.slice().sort((a, b) => a - b).join(','))) {
        G.log.add('🔒 ' + G.names[r.owners[0]] + ' sealed an area of ' + r.cells.length + ' square' + (r.cells.length === 1 ? '' : 's') + '.');
      }
    }
  }

  async function loop(my) {
    const s = G.s;
    while (s.phase !== 'over') {
      if (my !== gen) return;
      const pid = s.turn;
      const prevTurn = pid;
      const wasPlay = s.phase === 'play';
      if (G.human[pid] || remote(pid)) {
        const a = remote(pid) ? await askRemote(pid) : await humanTurn();
        if (my !== gen) return;
        if (s.phase === 'place') {
          E.applyPlace(s, a.place);
          G.last = { cell: a.place };
          G.log.add(G.names[pid] + ' placed a piece on ' + E.cellName(a.place) + '.');
        } else {
          const from = s.pieces[a.piece].cell;
          const before = E.regions(s);
          E.applyMove(s, a);
          G.last = { cell: a.to, wall: E.wallSlot(a.to, a.wall) };
          G.log.add(describeMove(s, pid, a, from));
          logSealed(before, E.regions(s));
        }
      } else {
        setPrompt(G.names[pid] + ' is thinking…', pid);
        render();
        await DP.sleep(s.phase === 'place' ? 550 : 700);
        if (my !== gen) return;
        if (s.phase === 'place') {
          const c = E.botPlacement(s, cfg.level);
          E.applyPlace(s, c);
          G.last = { cell: c };
          G.log.add(G.names[pid] + ' placed a piece on ' + E.cellName(c) + '.');
        } else {
          const m = E.botMove(s, cfg.level);
          const from = s.pieces[m.piece].cell;
          // show the step first, then the wall
          G.ui.sel = m.piece; G.ui.dest = m.to;
          render();
          await DP.sleep(450);
          if (my !== gen) return;
          G.ui.sel = null; G.ui.dest = null;
          const before = E.regions(s);
          E.applyMove(s, m);
          G.last = { cell: m.to, wall: E.wallSlot(m.to, m.wall) };
          G.log.add(describeMove(s, pid, m, from));
          logSealed(before, E.regions(s));
        }
      }
      render();
      if (wasPlay && s.phase === 'play') {
        // narrate skipped players
        for (let j = 1; j < G.n; j++) {
          const q = (prevTurn + j) % G.n;
          if (q === s.turn) break;
          G.log.add('⏭ ' + G.names[q] + ' has no unsealed pieces and is skipped.');
        }
      }
      if (s.phase === 'place' && s.placeStep > 0 && !G.human[s.turn]) await DP.sleep(150);
    }
    if (my !== gen) return;
    finish();
  }

  async function finish() {
    const s = G.s;
    render();
    const rk = E.ranking(s);
    G.log.add('🏁 Every area is sealed. Final territories: ' + rk.map((r) => G.names[r.pid] + ' ' + r.total).join(', ') + '.');
    setPrompt('Game over.', null);
    await DP.sleep(900);
    const rows = rk.map((r) => `<tr><td>${r.rank}.</td><td><span class="wg-dot" style="background:${PCOL[r.pid]}"></span> ${DP.esc(G.names[r.pid])}</td><td style="text-align:right"><b>${r.total}</b> sq</td><td class="dp-muted" style="text-align:right">largest ${r.largest}</td></tr>`).join('');
    const table = `<table style="width:100%;border-collapse:collapse">${rows}</table>`;
    const unowned = 49 - rk.reduce((a, r) => a + r.total, 0);
    const note = unowned > 0 ? `<p class="dp-small dp-muted">${unowned} square${unowned === 1 ? '' : 's'} ended up in empty areas and belong to no one.</p>` : '';
    if (mode === 'net') {
      const res = { rows: rk, names: G.names, unowned, game: gameNo };
      room.push('*', 'result', res);
      showNetResult(res);
      return;
    }
    if (cfg.mode === 'pnp') {
      const winners = rk.filter((r) => r.rank === 1).map((r) => G.names[r.pid]);
      DP.showResult({ title: winners.length > 1 ? 'Draw' : winners[0] + ' wins', html: table + note, onAgain: setup });
      return;
    }
    const me = rk.find((r) => G.human[r.pid]);
    const win = me.rank === 1;
    const tied = rk.filter((r) => r.rank === 1).length > 1;
    let msg;
    if (win) msg = tied ? 'You share the largest territory.' : 'You fenced in the largest territory!';
    else if (G.n === 3 && me.rank === 3) msg = 'Smallest territory: on the show, that sends you to the rematch.';
    else msg = 'Someone fenced in more ground than you.';
    DP.showResult({ win, title: win ? 'Victory' : 'Defeat', html: `<p>${msg}</p>` + table + note, onAgain: setup });
  }

  // ---------- network: host ----------
  async function askRemote(pid) {
    const s = G.s;
    const lvl = netCfg.level;
    const bot = () => (s.phase === 'place' ? { place: E.botPlacement(s, lvl) } : E.botMove(s, lvl));
    setPrompt(G.names[pid] + ' is choosing…', pid);
    render();
    const a = await room.ask(seatIds[pid], 'turn', viewFor(pid), { fallback: bot });
    // Never trust a client: validate against the host's state, else the bot decides.
    if (a && s.phase === 'place' && Number.isInteger(a.place) && a.place >= 0 && a.place < E.CELLS && s.board[a.place] < 0) return { place: a.place };
    if (a && s.phase === 'play') {
      const m = { piece: a.piece, to: a.to, wall: a.wall };
      if ([m.piece, m.to, m.wall].every(Number.isInteger) && E.isLegalMove(s, m)) return m;
    }
    return bot();
  }

  function netSetup() {
    gen++;
    if (room) room.cancelAsks();
    DP.clear(app.main);
    const humans = room.players.length;
    if (humans >= 3) netCfg.mode = '3p';
    const wrap = h('div', { class: 'wg-wrap wg-setup dp-stack' });
    const modeBtns = {}, lvlBtns = {};
    const refresh = () => {
      for (const k in modeBtns) modeBtns[k].classList.toggle('on', netCfg.mode === k);
      const bots = netCfg.mode === '3p' ? 3 - humans : 0;
      for (const k in lvlBtns) { lvlBtns[k].classList.toggle('on', netCfg.level === k); }
      lvlNote.textContent = bots > 0 ? 'Bot strength (' + bots + ' bot seat' + (bots > 1 ? 's' : '') + ')' : 'Bot strength (only used if a player disconnects)';
    };
    const lvlNote = h('div', { class: 'dp-small dp-muted' });
    wrap.appendChild(h('h2', null, 'Wall Go: room ' + room.code));
    wrap.appendChild(h('p', { class: 'dp-muted' }, 'Players: ' + room.players.map((p) => p.name).join(', ') + '. Seat order is random.'));
    if (humans === 2) {
      wrap.appendChild(h('div', { class: 'dp-small dp-muted' }, 'Mode'));
      wrap.appendChild(h('div', { class: 'wg-opts' }, [['1v1', '🤝 1v1 (4 pieces each)'], ['3p', '👥 3 players + 1 bot']].map(([k, label]) =>
        (modeBtns[k] = h('button', { class: 'dp-btn', onclick: () => { netCfg.mode = k; refresh(); } }, label)))));
    }
    wrap.appendChild(lvlNote);
    wrap.appendChild(h('div', { class: 'wg-opts' }, [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']].map(([k, label]) =>
      (lvlBtns[k] = h('button', { class: 'dp-btn', onclick: () => { netCfg.level = k; refresh(); } }, label)))));
    wrap.appendChild(h('button', { class: 'dp-btn primary block', onclick: startNet }, 'Start game'));
    app.main.appendChild(wrap);
    refresh();
  }

  function startNet() {
    const my = ++gen;
    gameNo++;
    const n = netCfg.mode === '3p' ? 3 : 2;
    const people = room.players.slice(0, n);
    const bots = DP.botNames(n).filter((b) => !people.some((p) => p.name === b));
    const entrants = people.map((p) => ({ id: p.id, name: p.name }));
    while (entrants.length < n) entrants.push({ id: null, name: bots.shift() });
    const seats = DP.shuffle(entrants);
    const s = E.newGame({ players: n, pieces: n === 2 ? 4 : 2 });
    seatIds = seats.map((e) => e.id);
    const names = seats.map((e) => e.name);
    me = seatIds.indexOf('host');
    const human = seatIds.map((id) => id === 'host');
    const { els, log } = buildLayout();
    G = { my, s, n, names, human, log, els, ui: { sel: null, dest: null, resolve: null }, last: null };
    log.add('Turn order: ' + names.join(' → ') + '. Placement goes in snake order.');
    loop(my);
  }

  function showNetResult(res) {
    const rk = res.rows;
    const rows = rk.map((r) => `<tr><td>${r.rank}.</td><td><span class="wg-dot" style="background:${PCOL[r.pid]}"></span> ${DP.esc(res.names[r.pid])}${r.pid === me ? ' (you)' : ''}</td><td style="text-align:right"><b>${r.total}</b> sq</td><td class="dp-muted" style="text-align:right">largest ${r.largest}</td></tr>`).join('');
    const table = `<table style="width:100%;border-collapse:collapse">${rows}</table>`;
    const note = res.unowned > 0 ? `<p class="dp-small dp-muted">${res.unowned} square${res.unowned === 1 ? '' : 's'} ended up in empty areas and belong to no one.</p>` : '';
    const mine = rk.find((r) => r.pid === me);
    const win = !!mine && mine.rank === 1;
    const tied = rk.filter((r) => r.rank === 1).length > 1;
    let msg;
    if (!mine) msg = 'Game over.';
    else if (win) msg = tied ? 'You share the largest territory.' : 'You fenced in the largest territory!';
    else msg = 'You finished ' + ['1st', '2nd', '3rd'][mine.rank - 1] + '. Someone fenced in more ground than you.';
    const wait = room.role === 'client' ? '<p class="dp-small dp-muted">Play again waits for the host to start the next game.</p>' : '';
    resultOpen = res.game;
    DP.showResult({ win, title: win ? 'Victory' : 'Defeat', html: `<p>${msg}</p>` + table + note + wait, onAgain: netAgain });
  }
  let resultOpen = 0;
  function netAgain() {
    resultOpen = 0;
    if (room.role === 'host') netSetup();
    else { DP.toast('Waiting for the host to start the next game…'); if (G) setPrompt('Waiting for ' + room.hostName + ' to start the next game…', null); }
  }

  // ---------- network: client ----------
  function netClient() {
    mode = 'net';
    gen++;
    let seenGame = 0;
    const { els, log } = buildLayout();
    G = null;
    const blank = { els, log, ui: { sel: null, dest: null, resolve: null } };
    DPNet.waiting(els.prompt, 'Connected. Waiting for ' + room.hostName + ' to start…');
    els.svg.style.display = 'none';
    const apply = (v) => {
      if (!G) G = Object.assign(blank, { my: gen });
      if (v.game !== seenGame) {
        if (resultOpen && resultOpen !== v.game) { document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove()); resultOpen = 0; }
        if (seenGame) G.log.add('— New game —');
        seenGame = v.game;
      }
      els.svg.style.display = '';
      G.s = v.s; G.n = v.s.n; G.names = v.names; G.last = v.last; me = v.me;
      G.human = G.names.map((_, p) => p === me);
      if (!G.ui.resolve) { G.ui.sel = v.anim ? v.anim.sel : null; G.ui.dest = v.anim ? v.anim.dest : null; }
      return v;
    };
    const showView = (v) => {
      apply(v);
      render();
      if (G.ui.resolve) updatePrompt();
      else if (v.s.phase === 'over') setPrompt('Game over.', null);
      else if (v.promptSeat === me) setPrompt('Your turn…', me);
      else setPrompt(v.prompt || ('Waiting for ' + G.names[v.s.turn] + '…'), v.promptSeat);
    };
    room.on('view', showView);
    room.on('log', (m) => { if (G) G.log.add(m); else log.add(m); });
    room.on('result', (r) => { if (G) { G.ui.resolve = null; render(); setPrompt('Game over.', null); } showNetResult(r); });
    room.on('cancel', () => { if (G && G.ui.resolve) { G.ui.resolve = null; G.ui.sel = G.ui.dest = null; render(); setPrompt('Time is up. A bot moved for you.', me); } });
    room.onAsk('turn', (v) => { apply(v); return humanTurn(); });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's2-wall-go', min: 2, max: 3 });
    if (!r) return setup();
    room = r;
    mode = 'net';
    if (room.role === 'host') {
      room.onPeer((e) => DP.toast(e.name + (e.type === 'leave' ? ' disconnected. A bot covers their turns.' : ' reconnected.')));
      netSetup();
    } else netClient();
  })();
})();
