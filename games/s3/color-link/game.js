(function () {
  'use strict';
  const { h } = DP;
  const E = window.ColorLinkEngine;
  const N = E.N;
  const COLS = DP.COLORS.slice(0, E.NCOLORS);
  const LETTERS = ['R', 'B', 'G', 'Y', 'P', 'K', 'C', 'O'];
  const PROOF_SECONDS = 180;
  const SVGNS = 'http://www.w3.org/2000/svg';

  const RULES = `
<p><strong>Goal:</strong> win 3 rounds before your opponent (best of 5). You win a round by catching your opponent with a board that can't be solved, or by proving that a board you were accused on <em>can</em> be solved.</p>
<h3>The board</h3>
<ul>
<li>A 6&times;6 grid, empty at the start of each round. There are 8 colours, and each colour is a <strong>pair</strong> of pieces.</li>
<li>A board is <strong>solvable</strong> if every pair on it can be joined by its own path that:
  <ul>
  <li>moves through orthogonally adjacent cells (no diagonals),</li>
  <li>is <strong>at least 6 cells long</strong>, counting both pieces,</li>
  <li>doesn't share a cell with any other path and doesn't pass over any other piece.</li>
  </ul>
  Paths don't need to fill the board.</li>
</ul>
<h3>Your turn</h3>
<p>Do one of these:</p>
<ol>
<li><strong>Place</strong> the next colour's pair on any two empty cells. Placing means you accept that the board, including your new pair, is still solvable. You may bluff and place a pair you know breaks the board.</li>
<li><strong>Claim impossible.</strong> You say the board your opponent just left can't be solved. Your opponent must then prove that it can.</li>
</ol>
<h3>Proving</h3>
<ul>
<li>The accused player has <strong>${PROOF_SECONDS / 60} minutes</strong> to draw a valid path for every colour on the board.</li>
<li>Valid proof: the accused player wins the round. No valid proof by the deadline, or giving up: the claimer wins the round.</li>
<li>The claim covers the whole board, not just the last pair. If you placed on top of a board that was already broken, you're the one who has to prove it.</li>
</ul>
<h3>End</h3>
<ul>
<li>A new round starts on an empty board, and the other player goes first.</li>
<li>First to <strong>3 round wins</strong> wins the match.</li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li>6&times;6 board, 8 colours, both pieces of a pair placed together in one turn.</li>
<li>"At least six spaces" means a path covers at least 6 cells, counting both end pieces.</li>
<li>Proof time limit is ${PROOF_SECONDS} seconds. You can submit as often as you like before time runs out.</li>
<li>If all 8 colours are on the board, the player to move must claim impossible.</li>
<li>Round 1 is started by a random player. After that, starts alternate.</li>
<li>After a failed proof, the game shows a solution if one exists, so you can see what was missed.</li>
</ul>
<h3>Controls</h3>
<ul>
<li><strong>Placing:</strong> tap two empty cells, then <em>Place</em>. Tap a selected cell again to deselect it. Keyboard: Tab to a cell and press Enter.</li>
<li><strong>Drawing a proof:</strong> drag from a piece through the cells to its partner, or tap a piece and then tap adjacent cells one at a time. Tap a cell on an existing path to cut it back to there. Drawing over another colour's path cuts that path. Keyboard: Enter on a piece selects it, arrow keys extend its path, and Backspace undoes a step.</li>
</ul>
<h3>Bots</h3>
<p>Easy bots look at a few options. Hard bots check many placements, choose ones that leave you the fewest safe replies, and are good at spotting broken boards. A bot that can't find a safe placement will bluff.</p>`;

  const app = DP.mount({ id: 's3-color-link', rules: RULES });

  let st = null, gen = 0, log = null, ui = null, timer = null;
  // ---- network play (DPNet). mode 'net': both seats are humans; seat 0 is the host. ----
  let room = null;              // DPNet room, null in local play
  let seatIds = [null, null];   // DPNet player id per seat ('host' = this device on the host)
  let me = 0;                   // seat shown on this screen (net only)
  let pending = null;           // client: { kind: 'turn'|'prove', resolve }
  let clientProof = null;       // client: { key, paths } in-progress proof drawing
  let lastSentPaths = '';
  const net = () => !!(st && st.mode === 'net');
  const isClient = () => !!(room && room.role === 'client');
  const remote = (p) => !!(room && room.role === 'host' && net() && seatIds[p] !== 'host');

  function fill(el, ...kids) { DP.clear(el); kids.flat().forEach((k) => { if (k != null && k !== false) el.appendChild(k); }); return el; }
  const isBot = (p) => st.mode === 'bot' && p === 1;
  const pname = (p) => st.names[p];
  const label = (p) => pname(p) + (net() && p === me ? ' (you)' : '');
  const colorLabel = (k) => E.COLOR_NAMES[k];
  const dot = (k) => h('span', { class: 'cl-dot', style: { background: COLS[k] } });

  // ---------- Setup ----------
  function setup() {
    gen++;
    if (timer) { timer.stop(); timer = null; }
    DP.clear(app.main);
    const go = (mode, level) => startMatch(mode, level);
    app.main.appendChild(h('div', { class: 'dp-card dp-stack cl-setup' },
      h('h2', { style: { margin: 0 } }, 'Color Link'),
      h('p', { class: 'dp-muted', style: { margin: 0 } }, 'Take turns placing colour pairs. Every pair must still be joinable by its own path of at least 6 cells. Think your opponent broke the board? Claim impossible and make them prove it.'),
      h('strong', null, 'Play against a bot'),
      h('div', { class: 'cl-grid2' },
        h('button', { class: 'dp-btn', onclick: () => go('bot', 'easy') }, 'Easy'),
        h('button', { class: 'dp-btn primary', onclick: () => go('bot', 'normal') }, 'Normal'),
        h('button', { class: 'dp-btn', onclick: () => go('bot', 'hard') }, 'Hard')),
      h('strong', null, 'Two players, one device'),
      h('button', { class: 'dp-btn', onclick: () => go('pvp') }, 'Pass and play')));
  }

  function startMatch(mode, level) {
    gen++;
    if (timer) { timer.stop(); timer = null; }
    const bot = DP.botNames(1)[0];
    if (mode === 'net') { seatIds = room.players.slice(0, 2).map((p) => p.id); me = 0; }
    st = {
      mode, level: level || 'normal',
      names: mode === 'bot' ? ['You', bot] : mode === 'net' ? room.players.slice(0, 2).map((p) => p.name) : ['Player 1', 'Player 2'],
      score: [0, 0], round: 0, starter: Math.random() < 0.5 ? 0 : 1,
      board: null, turn: 0, phase: 'busy', sel: [], last: null,
      paths: null, active: null, accuser: null, dragging: false,
    };
    buildLayout();
    log.add(mode === 'bot' ? `Match vs ${bot} (${st.level}). First to 3 rounds.` : mode === 'net' ? `${pname(0)} vs ${pname(1)}. First to 3 rounds.` : 'Pass-and-play match. First to 3 rounds.');
    newRound();
  }

  function buildLayout() {
    DP.clear(app.main);
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'cl-svg');
    svg.setAttribute('viewBox', `0 0 ${N} ${N}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    const cells = [];
    const board = h('div', { class: 'cl-board', role: 'grid', 'aria-label': 'Board' });
    board.appendChild(svg);
    for (let i = 0; i < E.SIZE; i++) {
      const b = h('button', { class: 'cl-cell', dataset: { i: String(i) }, 'aria-label': E.cellName(i) });
      b.addEventListener('click', (e) => onCellClick(i, e));
      cells.push(b); board.appendChild(b);
    }
    board.addEventListener('pointerdown', onPointerDown);
    board.addEventListener('pointermove', onPointerMove);
    board.addEventListener('pointerup', onPointerUp);
    board.addEventListener('pointercancel', onPointerUp);
    ui = {
      status: h('div', { class: 'dp-status' }),
      board, svg, cells,
      hint: h('div', { class: 'cl-hint dp-small' }),
      chips: h('div', { class: 'cl-chips' }),
      actions: h('div', { class: 'dp-row cl-actions' }),
    };
    const logBox = h('div');
    app.main.appendChild(h('div', { class: 'cl-wrap' },
      ui.status, h('div', { class: 'cl-boardwrap' }, board), ui.hint, ui.chips, ui.actions, logBox));
    log = DP.log(logBox);
    if (room && room.role === 'host') { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  function newRound() {
    st.round++;
    if (st.round > 1) st.starter = 1 - st.starter;
    st.board = E.newBoard();
    st.turn = st.starter; st.sel = []; st.last = null;
    st.paths = null; st.active = null; st.accuser = null;
    log.add(`— Round ${st.round}: ${pname(st.starter)} start${st.starter === 0 && st.mode === 'bot' ? '' : 's'}. —`);
    nextTurn();
  }

  // ---------- Rendering ----------
  function render() {
    renderStatus();
    renderBoard();
    renderControls();
    if (room && room.role === 'host' && net()) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
    if (isClient() && pending && pending.kind === 'prove') sendPaths();
  }

  function renderStatus() {
    const pills = [
      h('span', { class: 'dp-pill' }, `Round ${st.round}`),
      h('span', { class: 'dp-pill accent' }, `${label(0)} ${st.score[0]} – ${st.score[1]} ${label(1)}`),
      h('span', { class: 'dp-pill' }, h('span', null, 'Next: '), E.colorsLeft(st.board) > 0 ? [dot(st.board.pairs.length), ' ' + E.colorsLeft(st.board) + ' left'] : 'none left'),
    ];
    if (timer && (st.phase === 'prove' || st.phase === 'rprove')) pills.push(timer.el);
    fill(ui.status, pills);
  }

  function renderBoard() {
    const occ = E.occupancy(st.board);
    const next = st.board.pairs.length;
    for (let i = 0; i < E.SIZE; i++) {
      const c = ui.cells[i];
      const kids = [];
      if (i % N === 0 || i < N) kids.push(h('span', { class: 'cl-coord' }, (i < N ? String.fromCharCode(65 + i) : '') + (i % N === 0 ? String(Math.floor(i / N) + 1) : '')));
      let label = E.cellName(i);
      if (occ[i] >= 0) {
        const k = occ[i];
        const isLast = st.last && st.last.indexOf(i) >= 0 && st.phase !== 'prove' && st.phase !== 'rprove';
        kids.push(h('span', { class: 'cl-piece' + (isLast ? ' last' : '') + (st.phase === 'prove' && st.active === k ? ' active' : ''), style: { background: COLS[k] } }, LETTERS[k]));
        label += ', ' + colorLabel(k) + ' piece';
      } else if (st.sel.indexOf(i) >= 0) {
        kids.push(h('span', { class: 'cl-piece ghost', style: { background: COLS[next] } }, LETTERS[next]));
        label += ', selected';
      } else label += ', empty';
      fill(c, kids);
      c.setAttribute('aria-label', label);
    }
    ui.board.classList.toggle('drawing', st.phase === 'prove');
    // paths
    const svg = ui.svg;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    if (st.paths) {
      st.paths.forEach((p, k) => {
        if (!p || p.length < 2) return;
        const pts = p.map((x) => { const [r, c] = E.rc(x); return (c + 0.5) + ',' + (r + 0.5); }).join(' ');
        const pl = document.createElementNS(SVGNS, 'polyline');
        pl.setAttribute('points', pts);
        pl.setAttribute('fill', 'none');
        pl.setAttribute('stroke', COLS[k]);
        pl.setAttribute('stroke-width', '0.34');
        pl.setAttribute('stroke-linecap', 'round');
        pl.setAttribute('stroke-linejoin', 'round');
        pl.setAttribute('opacity', pathDone(k) ? '0.9' : '0.55');
        svg.appendChild(pl);
      });
    }
  }

  function pathDone(k) {
    const p = st.paths && st.paths[k]; if (!p || p.length < 2) return false;
    const [a, b] = st.board.pairs[k];
    return ((p[0] === a && p[p.length - 1] === b) || (p[0] === b && p[p.length - 1] === a)) && p.length >= E.MIN_CELLS;
  }

  function renderControls() {
    const p = st.turn;
    const acts = [];
    let hint = '';
    fill(ui.chips);
    if (st.phase === 'place') {
      const k = st.board.pairs.length;
      const canPlace = E.colorsLeft(st.board) > 0;
      const canClaim = st.board.pairs.length > 0;
      const who = st.mode === 'pvp' ? pname(p) + ': ' : net() ? 'Your turn: ' : '';
      if (canPlace) {
        hint = who + (st.sel.length < 2 ? `Tap two empty cells for the ${colorLabel(k)} pair` + (canClaim ? ', or claim the board impossible.' : '.') : `Place ${colorLabel(k)} on ${E.cellName(st.sel[0])} and ${E.cellName(st.sel[1])}?`);
        acts.push(h('button', { class: 'dp-btn primary', disabled: st.sel.length !== 2, onclick: doPlace }, h('span', null, 'Place '), dot(k)));
        if (st.sel.length) acts.push(h('button', { class: 'dp-btn', onclick: () => { st.sel = []; render(); } }, 'Clear'));
      } else hint = who + 'All colours are used. You must claim impossible.';
      if (canClaim) acts.push(h('button', { class: 'dp-btn cl-danger', onclick: () => (isClient() ? clientAnswer({ claim: true }) : resolveClaim(p)) }, 'Claim impossible'));
    } else if (st.phase === 'prove') {
      const done = st.board.pairs.filter((_, k) => pathDone(k)).length;
      hint = `${st.mode === 'pvp' ? pname(1 - st.accuser) + ': p' : 'P'}rove it! Draw a path of 6+ cells for each colour (${done}/${st.board.pairs.length} done).`;
      fill(ui.chips, st.board.pairs.map((_, k) => h('span', { class: 'cl-chip' }, dot(k), (st.paths[k] ? st.paths[k].length : 0) + (pathDone(k) ? ' ✓' : ''))));
      acts.push(h('button', { class: 'dp-btn primary', onclick: submitProof }, 'Submit proof'));
      acts.push(h('button', { class: 'dp-btn', onclick: () => { st.paths = st.board.pairs.map(() => null); st.active = null; render(); } }, 'Clear paths'));
      acts.push(h('button', { class: 'dp-btn cl-danger', onclick: () => failProof('gave up') }, 'Give up'));
    } else if (st.phase === 'rprove') {
      // net: watching the other player draw their proof
      const done = st.board.pairs.filter((_, k) => pathDone(k)).length;
      hint = `${pname(1 - st.accuser)} is drawing a proof (${done}/${st.board.pairs.length} colours done)…`;
      fill(ui.chips, st.board.pairs.map((_, k) => h('span', { class: 'cl-chip' }, dot(k), ((st.paths && st.paths[k]) ? st.paths[k].length : 0) + (pathDone(k) ? ' ✓' : ''))));
    } else if (st.phase === 'roundover') {
      hint = st.roundMsg || '';
      if (isClient()) acts.push(h('span', { class: 'dp-muted dp-small' }, `Waiting for ${room.hostName || 'the host'} to start the next round…`));
      else acts.push(h('button', { class: 'dp-btn primary', onclick: newRound }, 'Next round'));
    } else if (st.phase === 'over') {
      hint = st.roundMsg || '';
    } else if (st.phase === 'busy') {
      hint = st.busyMsg || `${pname(st.turn)} is thinking…`;
    }
    ui.hint.textContent = hint;
    fill(ui.actions, acts);
  }

  // ---------- Turn flow ----------
  function nextTurn() {
    st.sel = [];
    if (isBot(st.turn)) { botTurn(); return; }
    if (remote(st.turn)) { remoteTurn(); return; }
    st.phase = 'place';
    render();
  }

  /** Bot decision used when a remote player drops (ask fallback). */
  function botTurnChoice() {
    if (st.board.pairs.length > 0 && E.botChallenge(st.board, 'normal')) return { claim: true };
    const m = E.botMove(st.board, 'normal');
    return m ? { a: m.a, b: m.b } : { claim: true };
  }

  /** Host: the remote seat places a pair or claims impossible on its own device. */
  async function remoteTurn() {
    const my = gen, p = st.turn;
    st.phase = 'busy'; st.busyMsg = null;
    render();
    let ans = await room.ask(seatIds[p], 'turn', viewFor(p), { fallback: botTurnChoice });
    if (my !== gen || st.turn !== p || st.phase !== 'busy') return;
    const canClaim = st.board.pairs.length > 0;
    if (!(ans && ans.claim && canClaim) && !(ans && E.canPlace(st.board, ans.a, ans.b))) ans = botTurnChoice();
    if (ans.claim && canClaim) { resolveClaim(p); return; }
    const k = st.board.pairs.length;
    st.board = E.place(st.board, ans.a, ans.b);
    st.last = [ans.a, ans.b];
    log.add(`${pname(p)} placed ${colorLabel(k)} on ${E.cellName(ans.a)} and ${E.cellName(ans.b)}.`);
    st.turn = 1 - p;
    nextTurn();
  }

  /** Clean untrusted proof paths from a client. */
  function cleanPaths(paths) {
    const n = st.board.pairs.length;
    const out = [];
    for (let k = 0; k < n; k++) {
      const p = Array.isArray(paths) ? paths[k] : null;
      out.push(Array.isArray(p) && p.length <= E.SIZE && p.every((x) => Number.isInteger(x) && x >= 0 && x < E.SIZE) ? p.slice() : null);
    }
    return out;
  }

  /** Host: the remote seat must draw a proof on its own device; the host keeps the clock and checks it. */
  async function remoteProve(placer) {
    const my = gen, id = seatIds[placer];
    st.phase = 'rprove';
    st.paths = st.board.pairs.map(() => null);
    st.active = null;
    if (timer) timer.stop();
    timer = DP.timer(PROOF_SECONDS, null, () => {
      if (my === gen && st.phase === 'rprove') { room.cancelAsks(id); failProof('ran out of time'); }
    });
    render();
    for (;;) {
      const ans = await room.ask(id, 'prove', viewFor(placer), {
        fallback: () => { const r = E.botProve(st.board); return r.status === 'solved' ? { paths: r.paths, auto: true } : { giveUp: true }; },
      });
      if (my !== gen || st.phase !== 'rprove') return;
      if (!ans || ans.giveUp) { failProof('gave up'); return; }
      const paths = cleanPaths(ans.paths);
      const v = E.validateSolution(st.board, paths);
      if (v.ok) {
        if (timer) { timer.stop(); timer = null; }
        st.paths = paths;
        if (ans.auto) log.add(`${pname(placer)} lost connection; a bot finished the proof.`);
        endRound(placer, `${pname(placer)} proved the board is solvable.`);
        return;
      }
      room.push(id, 'toast', v.reason);
    }
  }

  function onCellClick(i, e) {
    if (!st) return;
    if (st.phase === 'place') {
      const occ = E.occupancy(st.board);
      if (occ[i] >= 0 || E.colorsLeft(st.board) <= 0) return;
      const j = st.sel.indexOf(i);
      if (j >= 0) st.sel.splice(j, 1);
      else if (st.sel.length < 2) st.sel.push(i);
      else st.sel = [st.sel[1], i];
      render();
    } else if (st.phase === 'prove' && e && e.detail === 0) {
      // keyboard activation (pointer taps are handled by pointerdown)
      proofTap(i);
    }
  }

  function doPlace() {
    if (st.phase !== 'place' || st.sel.length !== 2) return;
    const [a, b] = st.sel;
    if (!E.canPlace(st.board, a, b)) return;
    if (isClient()) { clientAnswer({ a, b }); return; }
    const k = st.board.pairs.length;
    st.board = E.place(st.board, a, b);
    st.last = [a, b];
    log.add(`${pname(st.turn)} placed ${colorLabel(k)} on ${E.cellName(a)} and ${E.cellName(b)}.`);
    st.turn = 1 - st.turn;
    nextTurn();
  }

  async function botTurn() {
    const my = gen;
    st.phase = 'busy'; st.busyMsg = null;
    render();
    await DP.sleep(650);
    if (my !== gen) return;
    if (st.board.pairs.length > 0 && E.botChallenge(st.board, st.level)) {
      log.add(`${pname(1)} studies the board…`);
      await DP.sleep(500);
      if (my !== gen) return;
      resolveClaim(1);
      return;
    }
    const m = E.botMove(st.board, st.level);
    await DP.sleep(250);
    if (my !== gen) return;
    const k = st.board.pairs.length;
    st.board = E.place(st.board, m.a, m.b);
    st.last = [m.a, m.b];
    log.add(`${pname(1)} placed ${colorLabel(k)} on ${E.cellName(m.a)} and ${E.cellName(m.b)}.`);
    st.turn = 0;
    nextTurn();
  }

  async function resolveClaim(accuser) {
    const my = gen;
    const placer = 1 - accuser;
    st.accuser = accuser;
    st.sel = [];
    log.add(`${pname(accuser)} claim${accuser === 0 && st.mode === 'bot' ? '' : 's'} the board is impossible! ${pname(placer)} must prove it.`);
    if (isBot(placer)) {
      st.phase = 'busy'; st.busyMsg = `${pname(placer)} is working on a proof…`;
      render();
      await DP.sleep(900);
      if (my !== gen) return;
      const r = E.botProve(st.board);
      if (r.status === 'solved') {
        st.paths = st.board.pairs.map(() => null);
        for (let k = 0; k < r.paths.length; k++) {
          st.paths[k] = r.paths[k];
          renderBoard();
          await DP.sleep(450);
          if (my !== gen) return;
        }
        endRound(placer, `${pname(placer)} proved the board is solvable.`);
      } else {
        log.add(`${pname(placer)} can't find a solution.`);
        endRound(accuser, r.status === 'impossible' ? `The board really was impossible. ${pname(accuser)} caught the bluff.` : `${pname(placer)} couldn't prove it in time.`);
      }
      return;
    }
    if (remote(placer)) { remoteProve(placer); return; }
    // human (or pass-and-play player) must prove
    st.phase = 'prove';
    st.paths = st.board.pairs.map(() => null);
    st.active = null;
    if (timer) timer.stop();
    timer = DP.timer(PROOF_SECONDS, null, () => { if (my === gen && st.phase === 'prove') failProof('ran out of time'); });
    if (st.mode === 'pvp') DP.toast(`${pname(placer)}: draw the proof`);
    render();
  }

  function submitProof() {
    if (st.phase !== 'prove') return;
    const v = E.validateSolution(st.board, st.paths);
    if (v.ok && isClient()) { clientAnswer({ paths: st.paths }, 'Checking your proof…'); return; }
    if (v.ok) {
      if (timer) { timer.stop(); timer = null; }
      endRound(1 - st.accuser, `${pname(1 - st.accuser)} proved the board is solvable.`);
    } else {
      DP.toast(v.reason);
      if (v.color != null) { st.active = v.color; render(); }
    }
  }

  async function failProof(why) {
    if (st.phase === 'prove' && isClient()) { clientAnswer({ giveUp: true }); return; }
    if (st.phase !== 'prove' && st.phase !== 'rprove') return;
    const my = gen;
    if (timer) { timer.stop(); timer = null; }
    const placer = 1 - st.accuser;
    st.phase = 'busy'; st.busyMsg = 'Checking for a solution…';
    st.active = null;
    log.add(`${pname(placer)} ${why}.`);
    render();
    await DP.sleep(50);
    if (my !== gen) return;
    const r = E.solve(st.board, E.PROOF_BUDGET);
    let msg;
    if (r.status === 'solved') {
      st.paths = r.paths;
      msg = `A solution did exist (shown), but it wasn't proven. ${pname(st.accuser)} wins the round.`;
    } else if (r.status === 'impossible') {
      msg = `The board really was impossible. ${pname(st.accuser)} wins the round.`;
    } else {
      msg = `No solution found. ${pname(st.accuser)} wins the round.`;
    }
    endRound(st.accuser, msg);
  }

  async function endRound(winner, msg) {
    const my = gen;
    st.score[winner]++;
    st.roundMsg = msg;
    log.add(msg + ` (${st.score[0]}–${st.score[1]})`);
    if (st.score[winner] >= E.WIN_ROUNDS) {
      st.phase = 'over';
      render();
      ui.hint.textContent = msg;
      await DP.sleep(1200);
      if (my !== gen) return;
      const sc = `${st.score[0]}–${st.score[1]}`;
      if (st.mode === 'net') {
        const text = `${pname(winner)} wins the match. Final score ${sc}. ${msg}`;
        room.push('*', 'result', { winner, text });
        showNetResult(winner, text);
        return;
      }
      if (st.mode === 'bot') {
        DP.showResult({ win: winner === 0, title: winner === 0 ? 'You win the final!' : `${pname(1)} wins the final`, text: `Final score ${sc}. ${msg}`, onAgain: setup });
      } else {
        DP.showResult({ title: `${pname(winner)} wins!`, text: `Final score ${sc}. ${msg}`, onAgain: setup });
      }
      return;
    }
    st.phase = 'roundover';
    render();
  }

  // ---------- Proof drawing ----------
  function ownerOfPath(i) {
    if (!st.paths) return -1;
    for (let k = 0; k < st.paths.length; k++) if (st.paths[k] && st.paths[k].indexOf(i) >= 0) return k;
    return -1;
  }

  /** Tap/press on a cell in proof mode: select a piece, cut a path back, or extend. */
  function proofTap(i) {
    const occ = E.occupancy(st.board);
    if (occ[i] >= 0) {
      const k = occ[i];
      const p = st.paths[k];
      // tapping the far end of an active path extends into it if adjacent
      if (st.active === k && p && p.length && p[0] !== i && E.adjacent(p[p.length - 1], i) && !pathDone(k)) { extend(i); return; }
      st.active = k; st.paths[k] = [i];
      render(); return;
    }
    const k = ownerOfPath(i);
    if (k >= 0) {
      st.active = k;
      st.paths[k] = st.paths[k].slice(0, st.paths[k].indexOf(i) + 1);
      render(); return;
    }
    extend(i);
  }

  /** Try to extend the active path onto cell i. Returns true if the path changed. */
  function extend(i) {
    const k = st.active;
    if (k == null || !st.paths[k] || !st.paths[k].length) return false;
    const p = st.paths[k];
    const tip = p[p.length - 1];
    const idx = p.indexOf(i);
    if (idx >= 0) { // backtrack
      if (idx === p.length - 1) return false;
      st.paths[k] = p.slice(0, idx + 1); render(); return true;
    }
    if (pathDone(k) || !E.adjacent(tip, i)) return false;
    const occ = E.occupancy(st.board);
    if (occ[i] >= 0 && occ[i] !== k) return false;
    if (occ[i] === k && i === p[0]) return false;
    // cut another colour's path that runs through i
    const o = ownerOfPath(i);
    if (o >= 0 && o !== k) {
      const op = st.paths[o];
      st.paths[o] = op.slice(0, op.indexOf(i));
      if (!st.paths[o].length) st.paths[o] = null;
    }
    p.push(i);
    render();
    return true;
  }

  function cellFromEvent(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const c = el && el.closest ? el.closest('.cl-cell') : null;
    if (!c || !ui.board.contains(c)) return -1;
    return Number(c.dataset.i);
  }
  function onPointerDown(e) {
    if (!st || st.phase !== 'prove') return;
    const i = cellFromEvent(e);
    if (i < 0) return;
    e.preventDefault();
    st.dragging = true; st.lastDrag = i;
    try { ui.board.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    proofTap(i);
  }
  function onPointerMove(e) {
    if (!st || !st.dragging || st.phase !== 'prove') return;
    const i = cellFromEvent(e);
    if (i < 0 || i === st.lastDrag) return;
    st.lastDrag = i;
    extend(i);
  }
  function onPointerUp() { if (st) st.dragging = false; }

  document.addEventListener('keydown', (e) => {
    if (!st || st.phase !== 'prove' || document.querySelector('.dp-modal-backdrop')) return;
    const k = st.active;
    if (k == null || !st.paths[k] || !st.paths[k].length) return;
    const p = st.paths[k];
    const tip = p[p.length - 1];
    const [r, c] = E.rc(tip);
    let to = -1;
    if (e.key === 'ArrowUp' && r > 0) to = tip - N;
    else if (e.key === 'ArrowDown' && r < N - 1) to = tip + N;
    else if (e.key === 'ArrowLeft' && c > 0) to = tip - 1;
    else if (e.key === 'ArrowRight' && c < N - 1) to = tip + 1;
    else if (e.key === 'Backspace') {
      e.preventDefault();
      if (p.length > 1) { p.pop(); render(); }
      return;
    } else return;
    e.preventDefault();
    if (to >= 0) { extend(to); if (ui.cells[to]) ui.cells[to].focus(); }
  });

  // ---------- Network play ----------
  /** Everything seat `seat` may see. Color Link has no hidden information: the board, scores and any
   *  proof being drawn are public. No RNG, bot level or solver output is included (a solution is only
   *  in `paths` after a failed proof, when it is shown to both players anyway). */
  function viewFor(seat) {
    const phase = st.phase === 'place' ? 'busy' : st.phase === 'prove' ? 'rprove' : st.phase;
    const left = (st.phase === 'prove' || st.phase === 'rprove') && timer ? timer.left : null;
    return JSON.parse(JSON.stringify({
      me: seat, names: st.names, score: st.score, round: st.round, starter: st.starter,
      board: { pairs: st.board.pairs }, turn: st.turn, last: st.last, paths: st.paths || null,
      accuser: st.accuser, phase, left,
      busyMsg: st.phase === 'place' ? null : (st.busyMsg || null),
      roundMsg: (st.phase === 'roundover' || st.phase === 'over') ? (st.roundMsg || '') : '',
    }));
  }

  function showNetResult(winner, text) {
    DP.showResult({ win: winner === me, title: winner === me ? 'You win the final!' : `${st ? pname(winner) : 'Your opponent'} wins the final`, text, onAgain: netAgain });
  }
  function netAgain() {
    if (room.role === 'host') startMatch('net');
    else DP.toast('Waiting for the host to start the next match…');
  }

  // Client: render the host's views and answer its asks with the normal controls.
  function clientAnswer(ans, msg) {
    if (!pending) return;
    const r = pending.resolve; pending = null;
    st.phase = 'busy'; st.busyMsg = msg || 'Sending…'; st.sel = []; st.active = null; st.dragging = false;
    r(ans);
    render();
  }

  function sendPaths() {
    if (clientProof) clientProof.paths = st.paths;
    const j = JSON.stringify(st.paths);
    if (j !== lastSentPaths) { lastSentPaths = j; room.send('paths', st.paths); }
  }

  function enterProve(old) {
    const key = st.round + ':' + st.board.pairs.length;
    if (!clientProof || clientProof.key !== key) clientProof = { key, paths: st.board.pairs.map(() => null) };
    st.phase = 'prove';
    st.paths = clientProof.paths;
    const keep = old && old.phase === 'prove';
    st.active = keep ? old.active : null;
    st.dragging = keep ? old.dragging : false;
    st.lastDrag = keep ? old.lastDrag : null;
  }

  function syncTimer(left) {
    if (left == null) { if (timer) { timer.stop(); timer = null; } return; }
    if (!timer || Math.abs(timer.left - left) > 2) { if (timer) timer.stop(); timer = DP.timer(left, null, null); }
  }

  function apply(v) {
    const old = st;
    me = v.me;
    st = {
      mode: 'net', level: 'normal', names: v.names, score: v.score, round: v.round, starter: v.starter || 0,
      board: { pairs: v.board.pairs }, turn: v.turn, phase: v.phase, sel: [], last: v.last, paths: v.paths,
      active: null, accuser: v.accuser, dragging: false, roundMsg: v.roundMsg, busyMsg: v.busyMsg,
    };
    if (pending && pending.kind === 'turn') {
      const occ = E.occupancy(st.board);
      st.phase = 'place';
      st.sel = old && old.sel ? old.sel.filter((i) => occ[i] < 0) : [];
    } else if (pending && pending.kind === 'prove') enterProve(old);
    syncTimer(v.left);
    // a new match started while this device still shows the last result dialog
    if (old && old.phase === 'over' && st.phase !== 'over') document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
  }

  function netClient() {
    buildLayout();
    DPNet.waiting(ui.actions, `Connected. Waiting for ${room.hostName || 'the host'} to start…`);
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (m) => log.add(m));
    room.on('toast', (m) => DP.toast(String(m)));
    room.on('result', (r) => showNetResult(r.winner, r.text));
    room.on('cancel', () => {
      if (!pending) return;
      pending = null;
      if (st) { st.phase = 'busy'; st.busyMsg = 'Waiting for the host…'; st.active = null; st.dragging = false; render(); }
    });
    room.onAsk('turn', (v) => new Promise((res) => {
      pending = null; apply(v);
      pending = { kind: 'turn', resolve: res };
      st.phase = 'place'; st.sel = [];
      render();
    }));
    room.onAsk('prove', (v) => new Promise((res) => {
      const old = st;
      pending = null; apply(v);
      pending = { kind: 'prove', resolve: res };
      enterProve(old);
      if (!(old && old.phase === 'busy' && clientProof && clientProof.key === st.round + ':' + st.board.pairs.length)) DP.toast('Prove it! Draw every path.');
      render();
    }));
  }

  function netHost() {
    room.on('paths', (from, p) => {
      if (!st || !net() || st.phase !== 'rprove' || seatIds[1 - st.accuser] !== from) return;
      st.paths = cleanPaths(p);
      render();
    });
    room.onPeer((e) => {
      if (!log) return;
      if (e.type === 'leave') log.add(`${e.name} disconnected. A bot will act for them if they don't return.`);
      else if (e.type === 'rejoin') log.add(`${e.name} reconnected.`);
    });
    startMatch('net');
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-color-link', min: 2, max: 2 });
    if (!r) return setup();
    room = r;
    if (room.role === 'host') netHost(); else netClient();
  })();
})();
