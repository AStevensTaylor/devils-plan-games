(function () {
  'use strict';
  const { h } = DP;
  const E = window.CoopPuzzleEngine;

  const RULES = `
<p><strong>Goal (team):</strong> ten players stand on a spinning roundabout in front of a puzzle board. Together you must complete <strong>all 10 puzzles</strong>. If even one puzzle is not finished in time, the whole team gets nothing.</p>
<h3>Setup</h3>
<ul>
  <li>You and 9 bots draw sectors 1–10 on the roundabout at random.</li>
  <li>Each puzzle is an empty silhouette plus a tray of polyomino pieces (3–5 squares each) that fill it exactly. Puzzles grow from 4 pieces (round 1) to 8 pieces (round 10).</li>
</ul>
<h3>Turn structure</h3>
<ul>
  <li>The roundabout brings one player at a time to the puzzle. That player has a short window (6 seconds on the show) to work on the board, continuing from wherever the previous player left off.</li>
  <li>In your window you may <strong>place</strong> pieces and <strong>take pieces back off</strong> the board (including pieces other players put down) as often as you like.</li>
  <li>Pieces can be rotated and mirrored. Pieces may not overlap or stick out of the silhouette.</li>
  <li>Each puzzle allows <strong>3 rotations</strong> of the roundabout (30 visits). If the puzzle is still unfinished after the 30th visit, the round fails.</li>
</ul>
<h3>Controls</h3>
<ul>
  <li>Tap a piece in the tray to select it. <strong>Rotate</strong> (key R) and <strong>Flip</strong> (key F) change its orientation; keys 1–9 select pieces.</li>
  <li>Tap an empty board square to drop the selected piece there: the piece's marked square (white outline) lands on the square you tapped. If it doesn't fit that way, the game tries the other squares of the piece over that spot.</li>
  <li>Tap a placed piece on the board to take it back to the tray.</li>
  <li><strong>End turn</strong> (Enter) passes the board on early.</li>
</ul>
<h3>Scoring &amp; end</h3>
<ul>
  <li>The player whose window is running when the last piece goes in <strong>solved</strong> that puzzle. The roundabout stops and the next puzzle starts with the following sector.</li>
  <li><strong>Win:</strong> all 10 puzzles solved, so the prize is added to the pot.</li>
  <li><strong>Lose:</strong> the game ends as soon as any puzzle runs out of visits.</li>
  <li><strong>Personal reward:</strong> a player who solves 2 or more puzzles earns one piece for every solve after their first (solve 3 → 2 pieces). This is shown in the result but doesn't decide win or loss.</li>
</ul>
<h3>House rules (added for this version)</h3>
<ul>
  <li>Puzzles are randomly generated polyomino silhouettes. Every one is guaranteed solvable, and any complete tiling counts.</li>
  <li>You can pick a longer window for yourself (10 s or 15 s) because tapping on a phone is slower than handling real pieces. 6 s is the show pace.</li>
  <li>Bots get roughly one or two moves per visit. They have hidden, varying skill: they sometimes force in a piece that leads to a dead end, and they don't always notice when somebody else has done that. Fixing those mistakes is often the most useful thing you can do.</li>
  <li>The match stops at the first failed puzzle.</li>
  <li><strong>Multiplayer:</strong> host a game to play with up to 8 people, each on their own device. Humans take seats on the roundabout and bots fill the rest. Every human gets the visit length the host picks.</li>
</ul>`;

  const app = DP.mount({ id: 's1-cooperative-puzzle', rules: RULES });

  let gen = 0; // bumps on every (re)start so stale async loops exit
  let turnSecs = 10;
  let speed = 1;
  let keyHandler = null;
  let room = null; // DPNet room (network play) or null (this device only)
  let netGame = 0; // host: game counter, so clients notice a new game

  function setup() {
    gen++;
    const hosting = !!(room && room.role === 'host');
    if (hosting) { room.cancelAsks(); room.push('*', 'view', { waiting: true }); }
    DP.clear(app.main);
    const opts = [[6, '6 s (show)'], [10, '10 s'], [15, '15 s']];
    const row = h('div', { class: 'dp-row' });
    const draw = () => {
      DP.clear(row);
      opts.forEach(([s, label]) => row.appendChild(h('button', {
        class: 'dp-btn' + (turnSecs === s ? ' on' : ''), 'aria-pressed': String(turnSecs === s),
        onclick: () => { turnSecs = s; draw(); },
      }, label)));
    };
    draw();
    app.main.appendChild(h('div', { class: 'dp-stack cp-setup' },
      h('div', { class: 'dp-card dp-stack' },
        h('h2', null, 'Ten players, one board, ten puzzles'),
        h('p', null, 'The roundabout brings each player to the puzzle for a few seconds. Keep building where the last person stopped, and undo their mistakes. Finish all 10 puzzles within 3 rotations each.'),
        hosting ? h('p', { class: 'dp-muted dp-small' }, room.players.length + ' human' + (room.players.length === 1 ? '' : 's') + ' in this room; bots fill the other ' + (E.SEATS - Math.min(E.SEATS, room.players.length)) + ' seats.') : null,
        h('strong', null, hosting ? 'Each human’s time at the puzzle per visit' : 'Your time at the puzzle per visit'),
        row,
        h('button', { class: 'dp-btn primary block', onclick: hosting ? () => run('host') : start }, 'Draw sectors & start'))));
  }

  function start() { return run('local'); }

  /** kind: 'local' (this device vs bots), 'host' (network host runs the match), 'client' (renders host views). */
  async function run(kind) {
    const myGen = ++gen;
    const alive = () => gen === myGen;
    const host = kind === 'host', client = kind === 'client';
    let match = null;
    let me = 0; // player index of the person looking at this screen
    let seatIds = []; // host: DPNet id per human player index
    if (kind === 'local') {
      const names = DP.botNames(9);
      const players = [{ name: 'You', human: true, skill: 1 }].concat(names.map((n) => ({ name: n, human: false, skill: E.randomBotSkill() })));
      match = E.createMatch(players);
    } else if (host) {
      room.cancelAsks();
      netGame++;
      const humans = room.players.slice(0, E.SEATS);
      seatIds = humans.map((p) => p.id);
      const bots = DP.botNames(E.SEATS - humans.length).map((n) => ({ name: n, human: false, skill: E.randomBotSkill() }));
      match = E.createMatch(humans.map((p) => ({ name: p.name, human: true, skill: 1 })).concat(bots));
    }
    const remote = (pi) => host && pi > 0 && pi < seatIds.length;
    const orient = []; // per-piece UI orientation
    let sel = -1;
    let myTurn = false;
    let endMyTurn = null; // resolver for the human window
    let fresh = new Set();
    let timer = null;

    // ---------- layout ----------
    DP.clear(app.main);
    const pRound = h('span', { class: 'dp-pill accent' });
    const pVisit = h('span', { class: 'dp-pill' });
    const pSolves = h('span', { class: 'dp-pill' });
    const timerSlot = h('span');
    const status = h('div', { class: 'dp-status' }, pRound, pVisit, pSolves, timerSlot);
    const ring = h('div', { class: 'cp-ring', 'aria-label': 'Roundabout sectors' });
    const banner = h('div', { class: 'cp-banner' });
    const board = h('div', { class: 'cp-board', role: 'grid', 'aria-label': 'Puzzle board' });
    const tray = h('div', { class: 'cp-tray', 'aria-label': 'Pieces' });
    const bRot = h('button', { class: 'dp-btn', onclick: () => rotateSel(), 'aria-label': 'Rotate piece (R)' }, '⟳ Rotate');
    const bFlip = h('button', { class: 'dp-btn', onclick: () => flipSel(), 'aria-label': 'Flip piece (F)' }, '⇋ Flip');
    const bEnd = h('button', { class: 'dp-btn primary', onclick: () => { if (myTurn && endMyTurn) endMyTurn('pass'); } }, 'End turn');
    const bSpeed = h('button', { class: 'dp-btn ghost', onclick: () => { speed = speed === 1 ? 2.5 : 1; bSpeed.textContent = speed === 1 ? 'Bots: normal' : 'Bots: fast'; } }, speed === 1 ? 'Bots: normal' : 'Bots: fast');
    const actions = h('div', { class: 'cp-actions' }, bRot, bFlip, bEnd, client ? null : bSpeed);
    const logWrap = h('div');
    const root = h('div', { class: 'dp-stack' }, status, ring, banner, h('div', { class: 'cp-boardwrap' }, board), tray, actions, logWrap);
    const waitBox = h('div', { class: 'dp-card' });
    if (client) { app.main.appendChild(waitBox); DPNet.waiting(waitBox, 'Connected. Waiting for ' + room.hostName + ' to start…'); } else app.main.appendChild(root);
    const log = DP.log(logWrap);
    const say = log.add; // this screen only
    if (host) { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }

    const wait = (ms) => DP.sleep(ms / speed);
    const nameOf = (pi) => match.players[pi].name;

    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = (e) => {
      if (!alive() || !match || document.querySelector('.dp-modal-backdrop')) return;
      const k = e.key.toLowerCase();
      if (k === 'r') { rotateSel(); e.preventDefault(); }
      else if (k === 'f') { flipSel(); e.preventDefault(); }
      else if (k === 'enter' && myTurn && endMyTurn && !(e.target && e.target.tagName === 'BUTTON')) { endMyTurn('pass'); e.preventDefault(); }
      else if (/^[1-9]$/.test(k)) {
        const list = match.board ? E.unplaced(match.board) : [];
        const id = list[Number(k) - 1];
        if (id != null) { sel = id; renderTray(); }
      }
    };
    document.addEventListener('keydown', keyHandler);

    function rotateSel() { if (sel < 0) return; orient[sel] = E.rotateT(orient[sel]); renderTray(); }
    function flipSel() { if (sel < 0) return; orient[sel] = E.flipT(orient[sel]); renderTray(); }

    const color = (id) => DP.COLORS[(id * 5 + 1) % DP.COLORS.length];

    // ---------- network (host side) ----------
    /** What seat pi may see: public board and roundabout. No solution, no bot skills, no RNG. */
    function viewFor(pi) {
      const B = match.board; const P = B.puzzle;
      return {
        game: netGame, me: pi, secs: turnSecs,
        names: match.players.map((p) => p.name), solves: match.players.map((p) => p.solves),
        seats: match.seats.slice(), round: match.round, seatPos: match.seatPos, turn: match.turn, status: match.status,
        fresh: [...fresh],
        board: {
          w: P.w, h: P.h, region: P.region.slice(),
          pieces: P.pieces.map((p) => ({ id: p.id, size: p.size, shape: p.shape.map((c) => c.slice()) })),
          grid: B.grid.slice(), placed: B.placed.map((c) => (c ? c.slice() : null)), order: B.order.slice(), placedBy: B.placedBy.slice(),
        },
      };
    }
    function pushViews() { if (host && match && match.board) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); }); }

    // ---------- network (client side) ----------
    let viewGame = null, viewRound = null;
    function apply(v) {
      me = v.me;
      if (v.game !== viewGame) { viewGame = v.game; viewRound = null; log.clear(); say('New game. You stand in sector #' + (v.seats.indexOf(v.me) + 1) + '.'); }
      if (v.round !== viewRound) { viewRound = v.round; orient.length = 0; v.board.pieces.forEach((p) => { orient[p.id] = 0; }); sel = -1; }
      fresh = new Set(v.fresh || []);
      const b = v.board;
      match = {
        players: v.names.map((n, i) => ({ name: n, solves: v.solves[i] })),
        seats: v.seats, round: v.round, seatPos: v.seatPos, turn: v.turn, status: v.status,
        board: { puzzle: { w: b.w, h: b.h, region: b.region, pieces: b.pieces }, grid: b.grid, placed: b.placed, order: b.order, placedBy: b.placedBy },
      };
      if (!root.isConnected) { DP.clear(app.main); app.main.appendChild(root); }
    }

    // ---------- render ----------
    function renderStatus() {
      pRound.textContent = 'Puzzle ' + match.round + '/' + E.ROUNDS;
      pVisit.textContent = 'Rotation ' + Math.min(E.ROTATIONS, E.rotation(match)) + '/3 · visit ' + Math.min(E.TURNS_PER_ROUND, match.turn + 1) + '/' + E.TURNS_PER_ROUND;
      pSolves.textContent = kind === 'local' ? 'Your solves: ' + match.players[me].solves : 'You: ' + nameOf(me) + ' · solves ' + match.players[me].solves;
      DP.clear(ring);
      match.seats.forEach((pi, k) => {
        ring.appendChild(h('div', { class: 'cp-seat' + (pi === me ? ' me' : '') + (k === match.seatPos ? ' active' : '') },
          h('b', null, (kind !== 'local' && pi === me ? '★ ' : '') + nameOf(pi)), h('small', null, '#' + (k + 1) + (kind !== 'local' && pi === me ? ' you' : '') + (match.players[pi].solves ? ' · ✓' + match.players[pi].solves : ''))));
      });
      const ap = E.activePlayer(match);
      banner.className = 'cp-banner' + (ap === me ? ' you' : '');
      banner.textContent = ap === me ? 'Your turn at the puzzle!' : nameOf(ap) + ' is at the puzzle…';
    }

    function renderBoard() {
      const B = match.board; const P = B.puzzle;
      const cs = Math.floor(Math.min(46, (Math.min(window.innerWidth, 960) - 48) / P.w - 2));
      board.style.setProperty('--cs', cs + 'px');
      board.style.gridTemplateColumns = 'repeat(' + P.w + ', ' + cs + 'px)';
      board.classList.toggle('locked', !myTurn);
      board.classList.toggle('solved', E.isComplete(B));
      DP.clear(board);
      B.grid.forEach((g, i) => {
        if (g === -2) { board.appendChild(h('div', { class: 'cp-cell', 'aria-hidden': 'true' })); return; }
        const r = Math.floor(i / P.w) + 1, c = (i % P.w) + 1;
        board.appendChild(h('button', {
          class: 'cp-cell ' + (g === -1 ? 'empty' : 'filled') + (fresh.has(i) ? ' fresh' : ''),
          style: g >= 0 ? { background: color(g) } : null,
          'aria-label': 'Row ' + r + ' column ' + c + (g === -1 ? ', empty' : ', piece ' + (g + 1)),
          onclick: () => onCell(i),
        }));
      });
      pushViews();
    }

    function mini(id, t, showAnchor) {
      const cells = E.transform(match.board.puzzle.pieces[id].shape, t);
      const H = Math.max(...cells.map((p) => p[0])) + 1, W = Math.max(...cells.map((p) => p[1])) + 1;
      const set = new Set(cells.map(([r, c]) => r * W + c));
      const anchor = cells[0][0] * W + cells[0][1];
      const g = h('div', { class: 'cp-mini', style: { gridTemplateColumns: 'repeat(' + W + ', auto)' } });
      for (let i = 0; i < W * H; i++) {
        g.appendChild(h('span', { class: set.has(i) ? 'on' + (showAnchor && i === anchor ? ' anchor' : '') : null, style: set.has(i) ? { background: color(id) } : null }));
      }
      return g;
    }

    function renderTray() {
      if (!match || !match.board) return;
      DP.clear(tray);
      const list = E.unplaced(match.board);
      if (sel >= 0 && !list.includes(sel)) sel = -1;
      if (!list.length) tray.appendChild(h('span', { class: 'dp-muted dp-small' }, 'All pieces are on the board.'));
      list.forEach((id, n) => {
        tray.appendChild(h('button', {
          class: 'cp-piece' + (sel === id ? ' sel' : ''), 'aria-pressed': String(sel === id),
          'aria-label': 'Piece ' + (id + 1) + ', ' + match.board.puzzle.pieces[id].size + ' squares',
          onclick: () => { sel = sel === id ? -1 : id; renderTray(); },
        }, n < 9 ? h('span', { class: 'cp-num' }, String(n + 1)) : null, mini(id, orient[id], sel === id)));
      });
      bRot.disabled = bFlip.disabled = sel < 0;
      bEnd.disabled = !myTurn;
    }

    function renderAll() { renderStatus(); renderBoard(); renderTray(); }

    // ---------- human input ----------
    function onCell(i) {
      if (!alive() || !match) return;
      if (!myTurn) { DP.toast('Wait until the roundabout brings you to the puzzle.'); return; }
      const B = match.board; const g = B.grid[i];
      fresh = new Set();
      if (g >= 0) {
        E.remove(B, g); sel = g;
        if (client) room.send('act', { type: 'remove', piece: g });
        renderBoard(); renderTray();
        return;
      }
      if (sel < 0) { DP.toast('Select a piece from the tray first.'); return; }
      const cells = E.fitAnywhereCovering(B, sel, orient[sel], i);
      if (!cells) { DP.toast("That piece doesn't fit there."); return; }
      E.place(B, sel, cells, me);
      if (client) room.send('act', { type: 'place', piece: sel, cells });
      fresh = new Set(cells);
      sel = -1;
      renderBoard(); renderTray();
      if (E.isComplete(B) && endMyTurn) endMyTurn('solved');
    }

    function humanTurn(secs) {
      if (endMyTurn) endMyTurn('cancel'); // a stale window (client) must not keep ticking
      return new Promise((resolve) => {
        myTurn = true;
        endMyTurn = (why) => {
          if (!myTurn) return;
          myTurn = false; endMyTurn = null;
          if (timer) { timer.stop(); timer = null; }
          DP.clear(timerSlot);
          resolve(why);
          if (client && alive()) renderAll();
        };
        timer = DP.timer(secs, null, () => { if (endMyTurn) endMyTurn('time'); });
        timer.el.classList.add('accent');
        DP.clear(timerSlot); timerSlot.appendChild(timer.el);
        renderAll();
      });
    }

    async function botTurn(pi) {
      const p = match.players[pi];
      const n = E.botActionCount(p.skill);
      await wait(500);
      for (let k = 0; k < n; k++) {
        if (!alive()) return false;
        const a = E.botDecide(match.board, p.skill);
        if (a.type === 'place') {
          const res = E.applyAction(match.board, a, pi);
          fresh = new Set(a.cells);
          log.add(p.name + ' places piece ' + (a.piece + 1) + '.');
          renderBoard(); renderTray();
          if (res === 'solved') return true;
        } else if (a.type === 'remove') {
          E.applyAction(match.board, a, pi);
          fresh = new Set();
          log.add(p.name + (a.reason === 'fix' ? ' spots a dead end and pulls piece ' : ' is stuck and pulls piece ') + (a.piece + 1) + ' off.');
          renderBoard(); renderTray();
        } else {
          log.add(p.name + ' studies the board…');
        }
        await wait(700);
      }
      return false;
    }

    // ---------- remote human turn (host is the referee) ----------
    let acting = -1, turnEnd = null, botTook = false;
    async function remoteTurn(pi) {
      const id = seatIds[pi];
      acting = pi; botTook = false;
      const why = await new Promise((resolve) => {
        let t = null;
        const fin = (w) => {
          if (turnEnd !== fin) return;
          turnEnd = null; clearTimeout(t);
          if (timer) { timer.stop(); timer = null; }
          DP.clear(timerSlot);
          resolve(w);
        };
        turnEnd = fin;
        timer = DP.timer(turnSecs, null, null);
        DP.clear(timerSlot); timerSlot.appendChild(timer.el);
        t = setTimeout(() => { room.cancelAsks(id); fin('time'); }, (turnSecs + 2) * 1000);
        room.ask(id, 'turn', viewFor(pi), {
          graceMs: 3000,
          fallback: async () => { // player offline: a bot plays this visit
            if (turnEnd !== fin) return 'cancel';
            clearTimeout(t); botTook = true;
            log.add(nameOf(pi) + ' is offline, so a bot steps in.');
            return (await botTurn(pi)) ? 'solved' : 'bot';
          },
        }).then(fin);
      });
      acting = -1;
      return E.isComplete(match.board) ? 'solved' : why;
    }
    if (host) {
      room.on('act', (from, a) => {
        if (!alive() || acting < 0 || botTook || !turnEnd || seatIds[acting] !== from || !a || !match.board) return;
        const B = match.board; const P = B.puzzle;
        const id = a.piece;
        if (!Number.isInteger(id) || id < 0 || id >= P.pieces.length) return;
        if (a.type === 'remove') {
          if (!B.placed[id]) return;
          E.remove(B, id); fresh = new Set();
        } else if (a.type === 'place') {
          const cells = a.cells;
          if (B.placed[id] || !Array.isArray(cells) || cells.length !== P.pieces[id].size) return;
          if (new Set(cells).size !== cells.length || !cells.every((x) => Number.isInteger(x) && B.grid[x] === -1)) return;
          const key = E.shapeKey(cells.map((x) => [Math.floor(x / P.w), x % P.w]));
          if (!P.pieces[id].orients.some((o) => o.key === key)) return;
          E.place(B, id, cells, acting); fresh = new Set(cells);
        } else return;
        renderBoard(); renderTray();
        if (E.isComplete(B)) { const f = turnEnd; room.cancelAsks(from); f('solved'); }
      });
    }

    // ---------- results ----------
    function showFinal(statusStr, round, solves) {
      const names = match.players.map((p) => p.name);
      const mine = solves[me];
      const earned = E.piecesEarned(mine);
      const top = names.map((n, i) => [n, E.piecesEarned(solves[i])]).filter((x) => x[1] > 0).map((x) => x[0] + ' +' + x[1]).join(', ');
      const personal = 'You solved ' + mine + ' puzzle' + (mine === 1 ? '' : 's') + ' and earned ' + earned + ' piece' + (earned === 1 ? '' : 's') + '.' + (top ? ' Pieces earned: ' + top + '.' : '');
      const onAgain = client ? () => DP.toast('Waiting for the host to start the next game…') : setup;
      if (statusStr === 'won') {
        DP.showResult({ win: true, title: 'Prize secured!', text: 'All 10 puzzles completed, so the prize goes into the pot. ' + personal, onAgain });
      } else {
        DP.showResult({ win: false, title: 'Prize match failed', text: 'Puzzle ' + round + ' ran out of time after ' + (round - 1) + ' solved. ' + personal, onAgain });
      }
    }

    if (client) {
      room.on('view', (v) => {
        if (v.waiting) { myTurn = false; if (endMyTurn) endMyTurn('cancel'); DP.clear(app.main); app.main.appendChild(waitBox); DPNet.waiting(waitBox, 'Waiting for ' + room.hostName + ' to start the next game…'); return; }
        apply(v); renderAll();
      });
      room.on('log', (m) => log.add(m));
      room.on('toast', (m) => DP.toast(m));
      room.on('cancel', () => { if (endMyTurn) endMyTurn('cancel'); });
      room.on('result', (r) => { if (match) { match.status = r.status; renderStatus(); showFinal(r.status, r.round, r.solves); } });
      room.onAsk('turn', (v) => { apply(v); return humanTurn(v.secs); });
      return;
    }

    // ---------- main loop ----------
    say((kind === 'local' ? 'Sectors drawn. You stand' : 'Sectors drawn. ' + nameOf(me) + ' (you) stands') + ' in sector #' + (match.seats.indexOf(me) + 1) + '.');
    while (alive() && match.status === 'playing') {
      E.startRound(match);
      match.board.puzzle.pieces.forEach((p) => { orient[p.id] = 0; });
      sel = -1; fresh = new Set();
      log.add('Puzzle ' + match.round + ': ' + match.board.puzzle.pieces.length + ' pieces. The roundabout starts spinning.');
      renderAll();
      await wait(900);
      let roundOver = false;
      while (alive() && !roundOver) {
        renderAll();
        const pi = E.activePlayer(match);
        let solved;
        if (pi === me) {
          const why = await humanTurn(turnSecs);
          if (!alive()) return;
          solved = why === 'solved';
          if (!solved) log.add((kind === 'local' ? 'You step away' : nameOf(pi) + ' steps away') + (why === 'time' ? ' as time runs out.' : '.'));
        } else if (remote(pi)) {
          const why = await remoteTurn(pi);
          if (!alive()) return;
          solved = why === 'solved';
          if (!solved && why !== 'bot') log.add(nameOf(pi) + ' steps away' + (why === 'time' ? ' as time runs out.' : '.'));
        } else {
          solved = await botTurn(pi);
          if (!alive()) return;
        }
        if (solved) {
          const res = E.markSolved(match);
          renderBoard();
          log.add('🧩 ' + (kind === 'local' && pi === me ? 'You complete' : nameOf(pi) + ' completes') + ' puzzle ' + match.round + ' on visit ' + (match.turn + 1) + '!');
          DP.toast('Puzzle ' + match.round + ' solved!');
          if (host) room.push('*', 'toast', 'Puzzle ' + match.round + ' solved!');
          roundOver = true;
          await wait(1400);
          if (res === 'won') break;
        } else if (E.endTurn(match) === 'failed') {
          renderBoard();
          log.add('⛔ Three rotations are up. Puzzle ' + match.round + ' is unfinished.');
          roundOver = true;
          await wait(1200);
        }
      }
    }
    if (!alive()) return;
    myTurn = false;
    renderStatus();
    const solves = match.players.map((p) => p.solves);
    if (host) { pushViews(); room.push('*', 'result', { status: match.status, round: match.round, solves }); }
    showFinal(match.status, match.round, solves);
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-cooperative-puzzle', min: 2, max: 8 });
    if (!r) return setup(); // unchanged local game
    room = r;
    if (room.role === 'host') setup(); else run('client');
  })();
})();
