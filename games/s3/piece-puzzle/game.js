(function () {
  'use strict';
  const { h } = DP;
  const E = window.PiecePuzzleEngine;
  const D = E.DIFFICULTY;

  const RULES = `
<p><strong>Goal:</strong> four exiles race to assemble the same jigsaw of 8 game pieces. The last player still building is
<strong>eliminated</strong>. You win by finishing before at least one of your three rivals.</p>
<h3>Setup</h3>
<ul>
  <li>You and 3 rivals each get an identical set of <strong>8 polyomino pieces</strong> (shapes made of joined squares).</li>
  <li>Together the 8 pieces exactly fill a rectangular frame with no gaps or overlaps. A new puzzle is generated every game, and it always has a solution.</li>
  <li>Pick a size: <em>Easy</em> 5×6, <em>Normal</em> 5×8, or <em>Hard</em> 6×8. Pick how fast your rivals are: <em>Relaxed</em>, <em>Standard</em>, or <em>Cutthroat</em>.</li>
</ul>
<h3>How to play</h3>
<ul>
  <li>Tap a piece in the tray to pick it up. Use <strong>Rotate</strong> and <strong>Flip</strong> to turn it. Pieces may be rotated and mirrored freely.</li>
  <li>Tap a square in the frame to drop the piece so that it covers that square. The piece's top-left square goes on the square you tap when that fits. If it doesn't fit, the piece is nudged to the nearest fitting spot that still covers the square.</li>
  <li>Tap a piece already in the frame, or its dimmed tile in the tray, to take it back out.</li>
  <li>Everyone plays at the same time, in real time. The status bar shows how many pieces each rival has in their frame. Rivals sometimes pull pieces back out when they hit a dead end.</li>
  <li>Keyboard: <kbd>1</kbd>–<kbd>8</kbd> select a piece, <kbd>R</kbd> rotates, <kbd>F</kbd> flips, arrow keys move the cursor, <kbd>Enter</kbd>/<kbd>Space</kbd> drops the piece or picks one up, <kbd>H</kbd> is a hint, and <kbd>Esc</kbd> puts the piece down.</li>
</ul>
<h3>End of the game</h3>
<ul>
  <li>As soon as all 8 of your pieces fill the frame, you're finished. If at least one rival is still building, you <strong>survive</strong> and that rival is eliminated.</li>
  <li>If all three rivals finish before you, you are <strong>eliminated</strong>.</li>
  <li>The clock is a hard limit: 4, 6, or 8 minutes depending on size. If it runs out, you are eliminated.</li>
</ul>
<h3>House rules</h3>
<ul>
  <li>The show only says that players assembled 8 pieces into a puzzle and the slowest player was eliminated. The puzzle shapes, frame sizes, time limit, and rival speeds here are inventions.</li>
  <li><strong>Hints (2 per game):</strong> the dealer places one correct piece for you, but your hands are tied for 8 seconds while the rivals keep working. If your current layout can't be completed, the hint removes a piece that's in the way instead.</li>
  <li>Rival progress is simulated: each rival has a hidden skill and a hidden finish time, and you only ever see their piece count.</li>
  <li><strong>Network play:</strong> 2 to 4 devices race on the same puzzle and empty seats are filled by simulated rivals. The race ends when only one player is still building (that player is eliminated), when every human has finished (the slowest rival still building is eliminated), or when the clock runs out (everyone still building is eliminated).</li>
</ul>`;

  const app = DP.mount({ id: 's3-piece-puzzle', rules: RULES });

  let settings = { diff: 'normal', pace: 'standard' };
  let G = null; // current game state

  const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  // ---------- Setup screen ----------
  function start() { setupScreen(false); }
  function setupScreen(net) {
    if (G) G.over = true;
    G = null;
    DP.clear(app.main);
    const wrap = h('div', { class: 'dp-stack pp-setup' });
    const card = h('div', { class: 'dp-card dp-stack' });
    const diffRow = h('div', { class: 'dp-row' });
    const paceRow = h('div', { class: 'dp-row' });
    const drawToggles = () => {
      DP.clear(diffRow); DP.clear(paceRow);
      for (const k of Object.keys(D)) {
        diffRow.appendChild(h('button', {
          class: 'dp-btn' + (settings.diff === k ? ' on' : ''), 'aria-pressed': settings.diff === k ? 'true' : 'false',
          onclick: () => { settings.diff = k; drawToggles(); },
        }, `${D[k].label} ${D[k].w}×${D[k].h}`));
      }
      for (const k of Object.keys(E.PACE)) {
        paceRow.appendChild(h('button', {
          class: 'dp-btn' + (settings.pace === k ? ' on' : ''), 'aria-pressed': settings.pace === k ? 'true' : 'false',
          onclick: () => { settings.pace = k; drawToggles(); },
        }, k[0].toUpperCase() + k.slice(1)));
      }
    };
    drawToggles();
    card.appendChild(h('p', null, 'Four exiles, one puzzle each, and room for only three. Fill your frame with all 8 pieces before the slowest rival does, or you leave the game.'));
    if (net) {
      const humans = room.players.length;
      card.appendChild(h('p', { class: 'dp-muted' }, `Network race: ${humans} player${humans > 1 ? 's' : ''} (${room.players.map((p) => p.name).join(', ')})${humans < 4 ? ` and ${4 - humans} simulated rival${4 - humans > 1 ? 's' : ''}` : ''}. Everyone gets the same puzzle.`));
    }
    card.appendChild(h('h3', null, 'Puzzle size'));
    card.appendChild(diffRow);
    card.appendChild(h('h3', null, 'Rival speed'));
    card.appendChild(paceRow);
    card.appendChild(h('button', { class: 'dp-btn primary block', onclick: () => (net ? netBegin() : begin()) }, 'Start the race'));
    wrap.appendChild(card);
    app.main.appendChild(wrap);
  }

  // ---------- Game ----------
  function begin() {
    const diff = D[settings.diff];
    const puzzle = E.generatePuzzle(settings.diff);
    const names = DP.botNames(3);
    const skills = E.rivalSkills();
    const rivals = names.map((name, i) => {
      const sched = E.botSchedule(settings.diff, settings.pace, skills[i]);
      return { name, sched, idx: 0, count: 0, done: false, doneAt: null };
    });
    G = {
      diff, puzzle, rivals, board: E.newBoard(puzzle),
      orient: puzzle.pieces.map((p) => p.cells),
      colors: puzzle.pieces.map((p, i) => DP.COLORS[[0, 1, 2, 3, 4, 5, 6, 7][i]]),
      sel: null, hover: null, cursor: { x: 0, y: 0 }, showCursor: false,
      hintsLeft: 2, lockedUntil: 0, hintCells: null,
      t0: performance.now(), over: false, finishOrder: [],
    };
    buildUI();
    G.log.add(`The race begins. ${rivals.map((r) => r.name).join(', ')} and you each have 8 pieces and a ${diff.w}×${diff.h} frame.`);
    loop(G);
  }

  const elapsed = () => (performance.now() - G.t0) / 1000;
  const locked = () => performance.now() < G.lockedUntil;

  function buildUI() {
    DP.clear(app.main);
    const wrap = h('div', { class: 'pp-wrap' });
    G.statusEl = h('div', { class: 'dp-status pp-status' });
    G.boardEl = h('div', {
      class: 'pp-board', role: 'grid', 'aria-label': 'Puzzle frame',
      style: { gridTemplateColumns: `repeat(${G.puzzle.w}, 1fr)`, maxWidth: `min(100%, ${G.puzzle.w * 54}px)` },
      onpointerleave: () => { G.hover = null; renderBoard(); },
    });
    G.cellEls = [];
    for (let y = 0; y < G.puzzle.h; y++) {
      for (let x = 0; x < G.puzzle.w; x++) {
        const c = h('button', {
          class: 'pp-cell', 'aria-label': `Row ${y + 1}, column ${x + 1}`, tabindex: '-1',
          onclick: () => onCell(x, y),
          onpointerenter: (e) => { if (e.pointerType === 'mouse') { G.hover = { x, y }; renderBoard(); } },
        });
        G.cellEls.push(c);
        G.boardEl.appendChild(c);
      }
    }
    G.rotBtn = h('button', { class: 'dp-btn', onclick: () => turn('rotate') }, '⟳ Rotate');
    G.flipBtn = h('button', { class: 'dp-btn', onclick: () => turn('flip') }, '⇋ Flip');
    G.hintBtn = h('button', { class: 'dp-btn', onclick: () => hint() }, '');
    const controls = h('div', { class: 'pp-controls' }, G.rotBtn, G.flipBtn, G.hintBtn);
    G.trayEl = h('div', { class: 'pp-tray', role: 'toolbar', 'aria-label': 'Your pieces' });
    const logWrap = h('div');
    G.log = DP.log(logWrap);
    wrap.append(G.statusEl, G.boardEl, controls, G.trayEl, logWrap);
    app.main.appendChild(wrap);
    renderAll();
  }

  function renderAll() { renderStatus(); renderBoard(); renderTray(); renderControls(); if (G.net) netProgress(); }

  function renderStatus() {
    if (!G.statusEl) return;
    if (G.net) return renderNetStatus();
    DP.clear(G.statusEl);
    const left = G.diff.limit - elapsed();
    G.statusEl.appendChild(h('span', { class: 'dp-pill' + (left < 30 ? ' bad' : '') }, '⏱ ' + fmt(left)));
    G.statusEl.appendChild(h('span', { class: 'dp-pill you' }, `You ${E.placedCount(G.board)}/8`));
    for (const r of G.rivals) {
      G.statusEl.appendChild(h('span', { class: 'dp-pill' + (r.done ? ' done' : '') }, r.done ? `${r.name} ✓` : `${r.name} ${r.count}/8`));
    }
  }

  // Cells the currently selected piece would cover at the hover/cursor position.
  function previewCells() {
    if (G.sel == null || locked()) return null;
    const at = G.hover || (G.showCursor ? G.cursor : null);
    if (!at) return null;
    const abs = E.placementCovering(G.board, G.orient[G.sel], at.x, at.y);
    return { abs, at };
  }

  function renderBoard() {
    if (!G.boardEl) return;
    const { w } = G.puzzle;
    const cells = G.board.cells;
    const pv = previewCells();
    const ghost = new Set(pv && pv.abs ? pv.abs.map(([x, y]) => y * w + x) : []);
    const hintSet = new Set(G.hintCells ? G.hintCells.map(([x, y]) => y * w + x) : []);
    G.boardEl.classList.toggle('locked', locked());
    G.cellEls.forEach((el, i) => {
      const x = i % w, y = (i / w) | 0;
      const id = cells[i];
      el.className = 'pp-cell';
      el.style.background = '';
      el.style.borderColor = '';
      el.style.borderWidth = '';
      if (id !== -1) {
        el.classList.add('filled');
        el.style.background = G.colors[id];
        const edge = (nx, ny) => (nx < 0 || ny < 0 || nx >= w || ny >= G.puzzle.h || cells[ny * w + nx] !== id);
        el.style.borderColor = 'rgba(0,0,0,.55)';
        el.style.borderWidth = [edge(x, y - 1), edge(x + 1, y), edge(x, y + 1), edge(x - 1, y)].map((e) => (e ? '2px' : '0')).join(' ');
        el.setAttribute('aria-label', `Row ${y + 1}, column ${x + 1}: piece ${id + 1} (tap to remove)`);
      } else {
        el.setAttribute('aria-label', `Row ${y + 1}, column ${x + 1}: empty`);
        if (ghost.has(i)) el.classList.add('ghost');
      }
      if (pv && !pv.abs && pv.at.x === x && pv.at.y === y && id === -1) el.classList.add('bad');
      if (hintSet.has(i)) el.classList.add('hint');
      if (G.showCursor && G.cursor.x === x && G.cursor.y === y) el.classList.add('cursor');
    });
  }

  function mini(cells, color) {
    const { w, h: hh } = E.bbox(cells);
    const grid = h('div', { class: 'pp-mini', style: { gridTemplateColumns: `repeat(${w}, 11px)`, gridTemplateRows: `repeat(${hh}, 11px)` } });
    const set = new Set(cells.map(([x, y]) => x + ',' + y));
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      grid.appendChild(h('span', { style: { background: set.has(x + ',' + y) ? color : 'transparent' } }));
    }
    return grid;
  }

  function renderTray() {
    if (!G.trayEl) return;
    DP.clear(G.trayEl);
    G.puzzle.pieces.forEach((p, i) => {
      const placed = !!G.board.placed[p.id];
      G.trayEl.appendChild(h('button', {
        class: 'pp-piece' + (G.sel === p.id ? ' sel' : '') + (placed ? ' placed' : ''),
        'aria-label': `Piece ${i + 1}, ${p.size} squares${placed ? ', in the frame' : ''}`,
        'aria-pressed': G.sel === p.id ? 'true' : 'false',
        onclick: () => onTray(p.id),
      }, h('span', { class: 'pp-num' }, String(i + 1)), mini(G.orient[p.id], G.colors[p.id])));
    });
  }

  function renderControls() {
    if (!G.rotBtn) return;
    const lk = locked() || G.over;
    G.rotBtn.disabled = G.sel == null || lk;
    G.flipBtn.disabled = G.sel == null || lk;
    G.hintBtn.disabled = G.hintsLeft <= 0 || lk;
    G.hintBtn.textContent = `💡 Hint (${G.hintsLeft})`;
  }

  // ---------- Interaction ----------
  function pickUp(id) {
    const abs = G.board.placed[id];
    if (!abs) return;
    E.remove(G.board, id);
    G.orient[id] = E.normalize(abs);
    G.sel = id;
  }

  function onTray(id) {
    if (G.over || locked()) return;
    if (G.board.placed[id]) pickUp(id);
    else G.sel = G.sel === id ? null : id;
    G.hintCells = null;
    renderAll();
  }

  function onCell(x, y) {
    if (G.over || locked()) return;
    G.cursor = { x, y };
    const id = G.board.cells[y * G.puzzle.w + x];
    if (id !== -1) { pickUp(id); G.hintCells = null; renderAll(); return; }
    if (G.sel == null) { DP.toast('Pick a piece from the tray first.'); return; }
    const abs = E.placementCovering(G.board, G.orient[G.sel], x, y);
    if (!abs) { DP.toast("That piece doesn't fit there. Try rotating or flipping it."); return; }
    E.place(G.board, G.sel, abs);
    G.sel = null;
    G.hintCells = null;
    // auto-select next unplaced piece for speed
    const next = G.puzzle.pieces.find((p) => !G.board.placed[p.id]);
    if (next) G.sel = next.id;
    renderAll();
    checkWin();
  }

  function turn(kind) {
    if (G.over || locked() || G.sel == null) return;
    G.orient[G.sel] = kind === 'rotate' ? E.rotate(G.orient[G.sel]) : E.flip(G.orient[G.sel]);
    renderAll();
  }

  async function hint() {
    if (G.over || locked() || G.hintsLeft <= 0) return;
    const g = G;
    g.hintsLeft--;
    g.lockedUntil = performance.now() + 8000;
    g.sel = null;
    g.hintCells = null;
    renderAll();
    let sol = E.solve(g.board, g.puzzle);
    let msg;
    if (sol) {
      const ids = Object.keys(sol).map(Number);
      // choose the piece covering the first empty cell (most useful)
      const first = g.board.cells.indexOf(-1);
      const fx = first % g.puzzle.w, fy = (first / g.puzzle.w) | 0;
      const id = ids.find((k) => sol[k].some(([x, y]) => x === fx && y === fy));
      g.log.add(`💡 Hint: piece ${id + 1} goes in the highlighted spot. Your hands are tied for 8 s.`);
      g.hintCells = sol[id];
      g.pendingHint = { id, abs: sol[id] };
      msg = null;
    } else {
      // find a placed piece whose removal makes the layout solvable
      const placedIds = Object.keys(g.board.placed).map(Number);
      let culprit = null;
      for (const id of placedIds) {
        const abs = g.board.placed[id];
        E.remove(g.board, id);
        const ok = E.solve(g.board, g.puzzle, 300000);
        E.place(g.board, id, abs);
        if (ok) { culprit = id; break; }
      }
      if (culprit == null) culprit = placedIds[0];
      g.hintCells = g.board.placed[culprit];
      g.pendingHint = { remove: culprit };
      msg = `💡 Hint: your layout is a dead end. Piece ${culprit + 1} (outlined) has to move. Your hands are tied for 8 s.`;
      g.log.add(msg);
    }
    renderAll();
    await DP.sleep(8000);
    if (g !== G || g.over) return;
    const ph = g.pendingHint; g.pendingHint = null;
    if (ph && ph.remove != null) {
      pickUp(ph.remove);
      g.log.add(`Piece ${ph.remove + 1} is back in your hand.`);
    } else if (ph) {
      if (E.canPlace(g.board, ph.abs) && !g.board.placed[ph.id]) E.place(g.board, ph.id, ph.abs);
      g.log.add(`Piece ${ph.id + 1} placed by the hint.`);
      const next = g.puzzle.pieces.find((p) => !g.board.placed[p.id]);
      g.sel = next ? next.id : null;
    }
    g.hintCells = null;
    g.lockedUntil = 0;
    renderAll();
    checkWin();
  }

  function onKey(e) {
    if (!G || G.over || !G.boardEl || document.querySelector('.dp-modal-backdrop')) return;
    const k = e.key;
    if (/^[1-8]$/.test(k)) { onTray(Number(k) - 1); e.preventDefault(); return; }
    if (k === 'r' || k === 'R') { turn('rotate'); return; }
    if (k === 'f' || k === 'F') { turn('flip'); return; }
    if (k === 'h' || k === 'H') { hint(); return; }
    if (k === 'Escape') { G.sel = null; renderAll(); return; }
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
    if (mv) {
      e.preventDefault();
      G.showCursor = true; G.hover = null;
      G.cursor = { x: DP.clamp(G.cursor.x + mv[0], 0, G.puzzle.w - 1), y: DP.clamp(G.cursor.y + mv[1], 0, G.puzzle.h - 1) };
      renderBoard();
      return;
    }
    if ((k === 'Enter' || k === ' ') && G.showCursor) {
      // Let Enter/Space on a focused button behave normally.
      if (document.activeElement && document.activeElement.tagName === 'BUTTON' && !document.activeElement.classList.contains('pp-cell')) return;
      e.preventDefault();
      onCell(G.cursor.x, G.cursor.y);
    }
  }
  document.addEventListener('keydown', onKey);

  // ---------- Rival clock ----------
  async function loop(g) {
    let lastSec = -1;
    while (g === G && !g.over) {
      await DP.sleep(250);
      if (g !== G || g.over) return;
      const t = elapsed();
      for (const r of g.rivals) {
        while (!r.done && r.idx < r.sched.events.length && r.sched.events[r.idx].t <= t) {
          const ev = r.sched.events[r.idx++];
          const prev = r.count;
          r.count = ev.count;
          if (ev.count === 8) {
            r.done = true; r.doneAt = ev.t; g.finishOrder.push(r.name);
            g.log.add(`✅ ${r.name} completed the puzzle at ${fmt(ev.t)}! (${g.finishOrder.length} of 3 rivals done)`);
            DP.toast(`${r.name} finished!`);
          } else if (ev.count < prev) {
            g.log.add(`${r.name} hit a dead end and pulled ${prev - ev.count} piece${prev - ev.count > 1 ? 's' : ''} out (${ev.count}/8).`);
          } else if (ev.count >= 6 || Math.random() < 0.35) {
            g.log.add(`${r.name} placed a piece (${ev.count}/8).`);
          }
        }
      }
      const sec = Math.floor(t);
      if (sec !== lastSec) { lastSec = sec; renderStatus(); renderControls(); if (!locked() && g.boardEl.classList.contains('locked')) renderBoard(); }
      if (g.rivals.every((r) => r.done)) { lose('all three rivals finished before you'); return; }
      if (t >= g.diff.limit) { lose('time ran out'); return; }
    }
  }

  function checkWin() {
    if (!G || G.over || !E.isSolved(G.board, G.puzzle)) return;
    if (G.net) return netSolved();
    const doneCount = G.rivals.filter((r) => r.done).length;
    if (doneCount >= 3) { lose('all three rivals finished before you'); return; }
    G.over = true;
    const t = elapsed();
    const behind = G.rivals.filter((r) => !r.done).map((r) => `${r.name} (${r.count}/8)`);
    renderAll();
    G.log.add(`🧩 You completed the puzzle in ${fmt(t)}, finishing ${['1st', '2nd', '3rd'][doneCount]}.`);
    const slowest = G.rivals.filter((r) => !r.done).sort((a, b) => a.count - b.count)[0];
    G.log.add(`${slowest.name} is the last one still building and is eliminated.`);
    DP.showResult({
      win: true,
      title: doneCount === 0 ? 'First place!' : 'You survive',
      html: `<p>You finished in <strong>${fmt(t)}</strong>, placing ${['1st', '2nd', '3rd'][doneCount]} of 4.</p>` +
        `<p>Still building: ${DP.esc(behind.join(', '))}. <strong>${DP.esc(slowest.name)}</strong> is eliminated from the exile zone.</p>`,
      onAgain: start,
    });
  }

  function lose(reason) {
    G.over = true;
    G.sel = null; G.hintCells = null;
    renderAll();
    const n = E.placedCount(G.board);
    G.log.add(`❌ You're out: ${reason}. You had ${n}/8 pieces in place.`);
    // Reveal one valid solution on the board for closure.
    const b = E.newBoard(G.puzzle);
    for (const s of G.puzzle.solution) E.place(b, s.id, s.cells);
    G.board = b;
    renderBoard();
    DP.showResult({
      win: false,
      title: 'Eliminated',
      html: `<p>You're out: ${DP.esc(reason)}. You had <strong>${n}/8</strong> pieces in place.</p>` +
        `<p>Finish order: ${DP.esc(G.finishOrder.join(' → ') || 'nobody')}. The board now shows one solution.</p>`,
      onAgain: start,
    });
  }

  // ======================================================================
  // ---------- Network race (host-authoritative) ----------
  // The host generates the puzzle and runs the clock and the simulated rivals. Every device solves the
  // same puzzle locally and reports its piece count ('progress') and its finished layout ('done') with
  // room.send. The host checks finished layouts, ranks everyone and pushes standings and results.
  // A seat only ever sees the puzzle pieces, the clock and everyone's piece counts: never the solution,
  // other players' boards or the rivals' hidden schedules.
  // ======================================================================
  let room = null;        // DPNet room
  let seatIds = [];       // net host: DPNet player id per seat, null for a simulated rival
  let gameNo = 0;
  const SEATS = 4;
  const ORD = ['1st', '2nd', '3rd', '4th'];

  function netMakeG(pz, extra) {
    const diff = D[pz.diff] || D.normal;
    return Object.assign({
      net: true, diff, puzzle: pz, board: E.newBoard(pz),
      orient: pz.pieces.map((p) => p.cells),
      colors: pz.pieces.map((p, i) => DP.COLORS[i]),
      sel: null, hover: null, cursor: { x: 0, y: 0 }, showCursor: false,
      hintsLeft: 2, lockedUntil: 0, hintCells: null,
      t0: performance.now(), over: false, finished: false, lastSent: 0,
    }, extra);
  }

  function renderNetStatus() {
    DP.clear(G.statusEl);
    const left = G.diff.limit - elapsed();
    G.statusEl.appendChild(h('span', { class: 'dp-pill' + (left < 30 && !G.over ? ' bad' : '') }, '⏱ ' + fmt(G.over ? G.endLeft || 0 : left)));
    G.players.forEach((p, i) => {
      const mine = i === G.me;
      const count = mine && !G.over ? E.placedCount(G.board) : p.count;
      const label = (mine ? `You (${p.name})` : p.name) + (p.done ? ' ✓' : ` ${count}/8`);
      G.statusEl.appendChild(h('span', { class: 'dp-pill' + (mine ? ' you' : '') + (p.done ? ' done' : '') + (p.out ? ' bad' : ''), title: p.human ? 'Player' : 'Simulated rival' }, label));
    });
  }

  /** Local board changed: report the piece count (client) or record it (host). */
  function netProgress() {
    if (G.over || G.finished) return;
    const n = E.placedCount(G.board);
    if (n === G.lastSent) return;
    G.lastSent = n;
    if (room.role === 'host') { G.players[0].count = n; pushViews(); }
    else room.send('progress', { g: G.gameNo, count: n });
  }

  /** The local player just filled the frame. */
  function netSolved() {
    G.finished = true; G.sel = null; G.hintCells = null; G.lockedUntil = Infinity;
    const t = elapsed();
    renderAll();
    G.log.add(`🧩 You completed the puzzle in ${fmt(t)}.` + (G.over ? '' : ' Waiting for the others…'));
    if (room.role === 'host') hostFinish(0, t);
    else room.send('done', { g: G.gameNo, placed: G.board.placed });
  }

  // ---------- Host ----------
  function viewFor(seat) {
    if (!G || !G.net) return { phase: 'setup', me: seat };
    const { w, h: hh, diff, pieces } = G.puzzle;
    return {
      phase: 'play', g: G.gameNo, me: seat, over: G.over,
      puzzle: { w, h: hh, diff, pieces },            // no solution
      elapsed: G.over ? G.diff.limit - (G.endLeft || 0) : elapsed(),
      players: G.players.map((p) => ({ name: p.name, human: p.human, count: p.count, done: p.done, doneAt: p.doneAt, out: !!p.out })),
    };
  }
  function pushViews() {
    if (!room || room.role !== 'host') return;
    seatIds.forEach((id, i) => { if (id && id !== 'host') room.push(id, 'view', viewFor(i)); });
  }
  function netLog(msg) { if (G && G.log) G.log.add(msg); room.push('*', 'log', String(msg)); }

  function netSetup() {
    if (G) G.over = true;
    G = null;
    seatIds = room.players.map((p) => p.id).slice(0, SEATS);
    while (seatIds.length < SEATS) seatIds.push(null);
    pushViews();
    setupScreen(true);
  }

  function netBegin() {
    gameNo++;
    const puzzle = E.generatePuzzle(settings.diff);
    const humans = room.players.slice(0, SEATS).map((p) => p.name);
    const botNames = DP.botNames(SEATS + 4).filter((n) => !humans.includes(n)).slice(0, SEATS - humans.length);
    const skills = E.rivalSkills();
    const players = seatIds.map((id, i) => {
      if (id) return { name: humans[i], human: true, id, count: 0, done: false, doneAt: null };
      const sched = E.botSchedule(settings.diff, settings.pace, skills[i % skills.length]);
      return { name: botNames.shift() || 'Rival ' + i, human: false, id: null, sched, idx: 0, count: 0, done: false, doneAt: null };
    });
    G = netMakeG(puzzle, { me: 0, players, gameNo, pace: settings.pace });
    buildUI();
    netLog(`Race ${gameNo} begins: ${players.map((p) => p.name).join(', ')}. Everyone has the same 8 pieces and a ${G.diff.w}×${G.diff.h} frame.`);
    pushViews();
    hostLoop(G);
  }

  function hostFinish(seat, t) {
    const g = G, p = g.players[seat];
    if (!g || g.over || p.done) return;
    p.done = true; p.doneAt = t; p.count = 8;
    const k = g.players.filter((q) => q.done).length;
    netLog(`✅ ${p.name} completed the puzzle at ${fmt(t)} (${ORD[k - 1]}).`);
    if (seat !== g.me) DP.toast(`${p.name} finished!`);
    renderStatus();
    pushViews();
    checkEnd(g);
  }

  function checkEnd(g) {
    if (g.over) return;
    const P = g.players;
    const building = P.filter((p) => !p.done);
    if (building.length <= 1) return endRace(g, 'one');
    // every human is done; only simulated rivals are still building
    if (P.every((p) => !p.human || p.done)) return endRace(g, 'humans');
    if (elapsed() >= g.diff.limit) return endRace(g, 'time');
  }

  function endRace(g, why) {
    g.over = true;
    g.endLeft = Math.max(0, g.diff.limit - elapsed());
    const P = g.players;
    const order = P.map((_, i) => i).sort((a, b) => {
      const A = P[a], B = P[b];
      if (A.done !== B.done) return A.done ? -1 : 1;
      return A.done ? A.doneAt - B.doneAt : B.count - A.count;
    });
    const unfinished = order.filter((i) => !P[i].done);
    const out = why === 'time' ? unfinished : unfinished.slice(-1);
    out.forEach((i) => { P[i].out = true; });
    const reason = why === 'time' ? 'Time ran out.' : why === 'one' ? 'Only one player was still building.' : 'Every human player finished.';
    netLog(`🏁 ${reason} Eliminated: ${out.map((i) => P[i].name).join(', ')}.`);
    const rows = order.map((i, r) => ({
      seat: i, name: P[i].name, rank: r + 1, out: !!P[i].out, done: P[i].done,
      status: P[i].done ? 'finished in ' + fmt(P[i].doneAt) : `${P[i].count}/8 pieces`,
    }));
    const sol = g.puzzle.solution.map((s) => ({ id: s.id, cells: s.cells }));
    pushViews();
    seatIds.forEach((id, i) => { if (id && id !== 'host') room.push(id, 'result', { g: g.gameNo, me: i, rows, reason, solution: sol }); });
    showNetResult({ me: 0, rows, reason, solution: sol });
  }

  async function hostLoop(g) {
    let lastSec = -1;
    while (g === G && !g.over) {
      await DP.sleep(250);
      if (g !== G || g.over) return;
      const t = elapsed();
      let changed = false;
      g.players.forEach((r, seat) => {
        if (r.human) return;
        while (!r.done && r.idx < r.sched.events.length && r.sched.events[r.idx].t <= t) {
          const ev = r.sched.events[r.idx++];
          const prev = r.count;
          r.count = ev.count; changed = true;
          if (ev.count === 8) { r.count = prev; hostFinish(seat, ev.t); if (g.over) return; }
          else if (ev.count < prev) netLog(`${r.name} hit a dead end and pulled ${prev - ev.count} piece${prev - ev.count > 1 ? 's' : ''} out (${ev.count}/8).`);
          else if (ev.count >= 6 || Math.random() < 0.35) netLog(`${r.name} placed a piece (${ev.count}/8).`);
        }
      });
      if (g.over) return;
      const sec = Math.floor(t);
      if (changed) pushViews();
      if (sec !== lastSec) {
        lastSec = sec; renderStatus(); renderControls();
        if (!locked() && g.boardEl.classList.contains('locked')) renderBoard();
        if (sec % 5 === 0) pushViews(); // keeps client clocks in step
      }
      checkEnd(g);
    }
  }

  // A player who stays away for 20 s is replaced by a simulated rival that carries on from their count.
  function dropToBot(seat) {
    const g = G, p = g && g.players[seat];
    if (!g || g.over || !p || p.done || !p.human || room.isOnline(seatIds[seat])) return;
    const sched = E.botSchedule(g.puzzle.diff, g.pace, 1.0);
    const now = elapsed(), frac = Math.max(0.1, 1 - p.count / 8);
    p.sched = { events: sched.events.filter((e) => e.count > p.count).map((e) => ({ t: now + e.t * frac, count: e.count })) };
    if (!p.sched.events.length) p.sched.events.push({ t: now + 5, count: 8 });
    p.idx = 0; p.human = false;
    netLog(`${p.name} lost connection. A simulated rival carries on for them.`);
    pushViews();
  }

  function netHost() {
    room.on('progress', (from, d) => {
      const seat = seatIds.indexOf(from);
      if (!G || !G.net || G.over || seat < 1 || !d || d.g !== G.gameNo) return;
      const p = G.players[seat];
      if (p.done) return;
      if (!p.human) { p.human = true; delete p.sched; }   // came back after being replaced
      const n = Math.max(0, Math.min(7, Math.floor(Number(d.count)) || 0));
      if (n !== p.count) { p.count = n; renderStatus(); pushViews(); }
    });
    room.on('done', (from, d) => {
      const seat = seatIds.indexOf(from);
      if (!G || !G.net || G.over || seat < 1 || !d || d.g !== G.gameNo) return;
      // Verify the finished layout against the puzzle before accepting it.
      const b = E.newBoard(G.puzzle);
      try {
        for (const p of G.puzzle.pieces) {
          const abs = d.placed && d.placed[p.id];
          if (!Array.isArray(abs) || abs.length !== p.cells.length) throw new Error('bad');
          const cells = abs.map(([x, y]) => [x | 0, y | 0]);
          if (E.canonical(cells) !== E.canonical(p.cells)) throw new Error('bad');
          E.place(b, p.id, cells);
        }
      } catch (e) { return; }
      if (!E.isSolved(b, G.puzzle)) return;
      G.players[seat].human = true; delete G.players[seat].sched;
      hostFinish(seat, elapsed());
    });
    room.onPeer((ev) => {
      const seat = seatIds.indexOf(ev.id);
      if (seat < 1) return;
      if (ev.type === 'leave') {
        if (G && G.log) G.log.add(`${ev.name} disconnected.`);
        const g = G;
        setTimeout(() => { if (g === G) dropToBot(seat); }, 20000);
      } else if (ev.type === 'rejoin' && G && G.log) G.log.add(`${ev.name} is back.`);
    });
    netSetup();
  }

  // ---------- Result (every device) ----------
  function showNetResult(r) {
    const mine = r.rows.find((x) => x.seat === r.me) || { rank: 0, out: true, done: false };
    if (G && G.net && !mine.done && r.solution) {
      // Reveal one valid solution for closure (only once the race is over).
      const b = E.newBoard(G.puzzle);
      for (const s of r.solution) E.place(b, s.id, s.cells);
      G.board = b; G.sel = null; G.hintCells = null; renderBoard(); renderTray();
    }
    const list = r.rows.map((x) => `<li>${DP.esc(x.name)}${x.seat === r.me ? ' <strong>(you)</strong>' : ''}: ${DP.esc(x.status)}${x.out ? ' · <strong>eliminated</strong>' : ''}</li>`).join('');
    DP.showResult({
      win: !mine.out,
      title: mine.out ? 'Eliminated' : mine.rank === 1 ? 'First place!' : 'You survive',
      html: `<p>${DP.esc(r.reason)} You placed <strong>${ORD[mine.rank - 1] || '?'} of ${r.rows.length}</strong>${mine.out ? ' and are out' : ''}.</p><ol>${list}</ol>` +
        (!mine.done ? '<p>The board now shows one solution.</p>' : ''),
      onAgain: netAgain,
    });
  }
  function netAgain() {
    if (room.role === 'host') netSetup();
    else DP.toast('Waiting for the host to start the next race…');
  }

  // ---------- Client ----------
  function clientWaiting(text) {
    if (G) G.over = true;
    G = null;
    DP.clear(app.main);
    const box = h('div', { class: 'dp-card' });
    app.main.appendChild(box);
    DPNet.waiting(box, text);
  }

  function netClient() {
    clientWaiting('Connected. Waiting for ' + room.hostName + ' to start the race…');
    room.on('view', (v) => {
      if (!v || v.phase !== 'play') {
        if (G) clientWaiting(room.hostName + ' is choosing the next puzzle…');
        return;
      }
      if (!G || G.gameNo !== v.g) {
        // New race: close any old result dialog and build the board from the shared puzzle.
        document.querySelectorAll('.dp-modal-backdrop').forEach((m) => m.remove());
        if (G) G.over = true;
        G = netMakeG(v.puzzle, { me: v.me, gameNo: v.g, players: v.players });
        buildUI();
        G.log.add(`You are ${v.players[v.me].name}. Fill your frame before the others do.`);
        clientLoop(G);
      }
      G.players = v.players; G.me = v.me;
      G.t0 = performance.now() - v.elapsed * 1000;
      if (v.over) { G.over = true; G.endLeft = G.diff.limit - v.elapsed; }
      renderStatus(); renderControls();
    });
    room.on('log', (m) => { if (G && G.log) G.log.add(m); });
    room.on('result', (r) => {
      if (!G || r.g !== G.gameNo) return;
      G.over = true; renderStatus(); renderControls();
      showNetResult(r);
    });
  }

  async function clientLoop(g) {
    let lastSec = -1;
    while (g === G && !g.over) {
      await DP.sleep(250);
      if (g !== G || g.over) return;
      const sec = Math.floor(elapsed());
      if (sec !== lastSec) {
        lastSec = sec; renderStatus(); renderControls();
        if (!locked() && g.boardEl.classList.contains('locked')) renderBoard();
      }
    }
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-piece-puzzle', min: 2, max: SEATS });
    if (!r) return start();                  // unchanged single-device game
    room = r;
    if (room.role === 'host') netHost(); else netClient();
  })();
})();
