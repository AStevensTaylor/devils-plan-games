(function () {
  'use strict';
  const { h } = DP;
  const E = window.SymPuzzleEngine;

  const RULES = `
<p><strong>Goal:</strong> three exiles race through the same three puzzles. In each puzzle you get a set of flat pieces,
and you must join <em>all</em> of them into one shape that is <strong>mirror-symmetrical</strong>. The last player to finish
all three puzzles is <strong>eliminated</strong>. You survive if at least one of your two rivals is still working when you finish.</p>
<h3>Setup</h3>
<ul>
  <li>You and 2 rivals solve <strong>3 puzzles in a row</strong>: Puzzle 1 has 3 pieces (about 12 squares), Puzzle 2 has 4 pieces (about 16 squares), and Puzzle 3 has 5 pieces (about 20 squares).</li>
  <li>The pieces are polyominoes: shapes made of squares joined edge to edge. Each set is cut from a symmetrical shape, so every puzzle has at least one solution. A new set is generated every game.</li>
  <li>You build on an 8×8 board. Choose your rivals' speed before you start: <em>Relaxed</em>, <em>Standard</em>, or <em>Sharp</em>.</li>
</ul>
<h3>How to play</h3>
<ul>
  <li>Tap a piece in the tray to pick it up. Use <strong>Rotate</strong> and <strong>Flip</strong> to turn it. You may rotate and mirror pieces freely.</li>
  <li>Tap a board square to drop the piece there. It is placed so that it covers the square you tapped, if it fits.</li>
  <li>Tap a piece on the board to pick it back up.</li>
  <li>A puzzle is solved the moment all of its pieces are on the board, they form <strong>one connected shape</strong> (squares touching along edges), and that shape has a <strong>mirror line</strong>: vertical, horizontal, or diagonal. Any symmetrical shape counts, not just the one the pieces were cut from. The checklist under the board tracks this for you.</li>
  <li>When you solve a puzzle, the next set of pieces appears.</li>
  <li>Keyboard: <kbd>1</kbd>–<kbd>5</kbd> select a piece, <kbd>R</kbd> rotates, <kbd>F</kbd> flips, the arrow keys move a cursor, <kbd>Enter</kbd> drops or picks up a piece, <kbd>H</kbd> asks for a hint, and <kbd>Esc</kbd> puts the piece down.</li>
</ul>
<h3>End of the game</h3>
<ul>
  <li>When you finish Puzzle 3, you are done. If a rival is still working, you <strong>survive</strong>, and the slowest rival is eliminated.</li>
  <li>If both rivals finish all three puzzles before you do, you are <strong>eliminated</strong>.</li>
  <li>There is a 12-minute limit for all three puzzles. If the clock runs out, you are eliminated.</li>
</ul>
<h3>House rules</h3>
<ul>
  <li>The show only says that players got 3 sets of tangram-style pieces, had to make a symmetrical shape from each set, and that the slowest player was eliminated. The square-grid pieces, piece counts, board size, 12-minute limit, and the rivals' speeds were made up for this version.</li>
  <li>Only <strong>mirror</strong> symmetry counts. A shape that only looks the same after you turn it (rotational symmetry) does not.</li>
  <li><strong>Hints (3 per game):</strong> the dealer moves one piece to its place in the original cut-out, and any piece in the way goes back to your tray. Your hands are then tied for 10 seconds while the rivals keep working.</li>
  <li>Rivals are simulated. Each one has a hidden skill level and hidden finish times. You only see when they complete a puzzle.</li>
</ul>`;

  const app = DP.mount({ id: 's3-symmetrical-puzzle', rules: RULES });

  let settings = { pace: 'standard' };
  let G = null;
  let mode = 'local'; // 'local' | 'net'
  let room = null;    // DPNet room when mode === 'net'
  let NG = null;      // host only: authoritative race state for every seat
  let me = 0;         // net: seat index of the person looking at this screen
  const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const AXIS_NAME = { vertical: 'vertical', horizontal: 'horizontal', diagonal: 'diagonal', 'anti-diagonal': 'diagonal' };

  // ---------- Setup ----------
  function start() {
    if (mode === 'net') return netSetup();
    if (G) G.over = true;
    G = null;
    DP.clear(app.main);
    const card = h('div', { class: 'dp-card dp-stack sp-setup' });
    const paceRow = h('div', { class: 'dp-row' });
    const draw = () => {
      DP.clear(paceRow);
      for (const k of Object.keys(E.PACE)) {
        paceRow.appendChild(h('button', {
          class: 'dp-btn' + (settings.pace === k ? ' on' : ''), 'aria-pressed': settings.pace === k ? 'true' : 'false',
          onclick: () => { settings.pace = k; draw(); },
        }, E.PACE[k].label));
      }
    };
    draw();
    card.appendChild(h('p', null, 'Three exiles and three puzzles. Join each set of pieces into one mirror-symmetrical shape. The last player to finish all three is eliminated.'));
    card.appendChild(h('h3', null, 'Rival speed'));
    card.appendChild(paceRow);
    card.appendChild(h('button', { class: 'dp-btn primary block', onclick: () => begin() }, 'Start the race'));
    app.main.appendChild(h('div', { class: 'dp-stack' }, card));
  }

  // ---------- Game ----------
  function begin() {
    const names = DP.botNames(2);
    G = {
      rivals: names.map((name) => ({ name, sched: E.rivalSchedule(settings.pace), progress: 0 })),
      level: -1, puzzle: null, board: null, orient: [], colors: DP.COLORS.slice(0, 5),
      sel: null, hover: null, cursor: { x: 0, y: 0 }, showCursor: false,
      hintsLeft: E.HINTS, lockedUntil: 0, hintCells: null, busy: false,
      t0: performance.now(), over: false, splits: [],
    };
    buildUI();
    G.log.add(`The race begins: you vs ${names.join(' and ')}. Three puzzles, ${fmt(E.TIME_LIMIT)} on the clock.`);
    nextLevel();
    loop(G);
  }

  const elapsed = () => (performance.now() - G.t0) / 1000;
  const locked = () => G.busy || performance.now() < G.lockedUntil;

  function nextLevel() {
    G.level++;
    G.puzzle = G.puzzles ? G.puzzles[G.level] : E.generatePuzzle(G.level);
    G.board = E.newBoard();
    G.orient = G.puzzle.pieces.map((p) => p.cells);
    G.sel = 0; G.hintCells = null; G.solvedAxes = null;
    const L = E.LEVELS[G.level];
    G.log.add(`🧩 ${L.name}: ${L.pieces} pieces, ${G.puzzle.shapeSize} squares.`);
    renderAll();
  }

  function buildUI() {
    DP.clear(app.main);
    const wrap = h('div', { class: 'sp-wrap' });
    G.statusEl = h('div', { class: 'dp-status sp-status' });
    G.boardEl = h('div', {
      class: 'sp-board', role: 'grid', 'aria-label': 'Building board',
      style: { gridTemplateColumns: `repeat(${E.N}, 1fr)` },
      onpointerleave: () => { G.hover = null; renderBoard(); },
    });
    G.cellEls = [];
    for (let y = 0; y < E.N; y++) for (let x = 0; x < E.N; x++) {
      const c = h('button', {
        class: 'sp-cell', tabindex: '-1',
        onclick: () => onCell(x, y),
        onpointerenter: (e) => { if (e.pointerType === 'mouse') { G.hover = { x, y }; renderBoard(); } },
      });
      G.cellEls.push(c); G.boardEl.appendChild(c);
    }
    G.checkEl = h('div', { class: 'sp-check dp-small' });
    G.rotBtn = h('button', { class: 'dp-btn', onclick: () => turn('rotate') }, '⟳ Rotate');
    G.flipBtn = h('button', { class: 'dp-btn', onclick: () => turn('flip') }, '⇋ Flip');
    G.hintBtn = h('button', { class: 'dp-btn', onclick: () => hint() }, '');
    G.clearBtn = h('button', { class: 'dp-btn', onclick: () => clearBoard() }, '↺ Clear');
    const controls = h('div', { class: 'sp-controls' }, G.rotBtn, G.flipBtn, G.clearBtn, G.hintBtn);
    G.trayEl = h('div', { class: 'sp-tray', role: 'toolbar', 'aria-label': 'Your pieces' });
    const logWrap = h('div');
    G.log = DP.log(logWrap);
    wrap.append(G.statusEl, G.boardEl, G.checkEl, G.trayEl, controls, logWrap);
    app.main.appendChild(wrap);
  }

  function renderAll() { renderStatus(); renderBoard(); renderCheck(); renderTray(); renderControls(); }

  function renderStatus() {
    if (!G.statusEl) return;
    if (G.net) return renderNetStatus();
    DP.clear(G.statusEl);
    const left = E.TIME_LIMIT - elapsed();
    G.statusEl.appendChild(h('span', { class: 'dp-pill' + (left < 60 ? ' bad' : '') }, '⏱ ' + fmt(left)));
    const youDone = G.splits.length;
    G.statusEl.appendChild(h('span', { class: 'dp-pill you' }, `You ${youDone}/3`));
    for (const r of G.rivals) {
      G.statusEl.appendChild(h('span', { class: 'dp-pill' + (r.progress >= 3 ? ' good' : '') }, r.progress >= 3 ? `${r.name} ✓` : `${r.name} ${r.progress}/3`));
    }
  }

  function previewCells() {
    if (G.sel == null || locked() || G.over) return null;
    const at = G.hover || (G.showCursor ? G.cursor : null);
    if (!at) return null;
    return { abs: E.placementCovering(G.board, G.orient[G.sel], at.x, at.y), at };
  }

  function renderBoard() {
    if (!G.boardEl || !G.board) return;
    const n = E.N, cells = G.board.cells;
    const pv = previewCells();
    const ghost = new Set(pv && pv.abs ? pv.abs.map(([x, y]) => y * n + x) : []);
    const hintSet = new Set(G.hintCells ? G.hintCells.map(([x, y]) => y * n + x) : []);
    G.boardEl.classList.toggle('locked', locked() && !G.solvedAxes);
    G.boardEl.classList.toggle('solved', !!G.solvedAxes);
    G.cellEls.forEach((el, i) => {
      const x = i % n, y = (i / n) | 0, id = cells[i];
      el.className = 'sp-cell';
      el.style.background = ''; el.style.borderColor = ''; el.style.borderWidth = '';
      if (id !== -1) {
        el.classList.add('filled');
        el.style.background = G.colors[id];
        const edge = (nx, ny) => nx < 0 || ny < 0 || nx >= n || ny >= n || cells[ny * n + nx] !== id;
        el.style.borderColor = 'rgba(0,0,0,.55)';
        el.style.borderWidth = [edge(x, y - 1), edge(x + 1, y), edge(x, y + 1), edge(x - 1, y)].map((e) => (e ? '2px' : '0')).join(' ');
        el.setAttribute('aria-label', `Row ${y + 1}, column ${x + 1}: piece ${id + 1}`);
      } else {
        el.setAttribute('aria-label', `Row ${y + 1}, column ${x + 1}: empty`);
        if (ghost.has(i)) el.classList.add('ghost');
        if (pv && !pv.abs && pv.at.x === x && pv.at.y === y) el.classList.add('bad');
      }
      if (hintSet.has(i)) el.classList.add('hint');
      if (G.showCursor && G.cursor.x === x && G.cursor.y === y) el.classList.add('cursor');
    });
  }

  function renderCheck() {
    if (G.net && G.doneAll) { DP.clear(G.checkEl); G.checkEl.append(h('strong', null, G.waitText || (G.netOver ? 'All three puzzles solved. The race is over.' : 'All three puzzles solved! Waiting for the others…'))); return; }
    if (!G.checkEl || !G.puzzle) return;
    const c = E.check(G.board, G.puzzle);
    const total = G.puzzle.pieces.length, placed = E.placedCount(G.board);
    const item = (ok, label) => h('span', { class: 'sp-ck' + (ok ? ' ok' : '') }, (ok ? '✓ ' : '○ ') + label);
    const axisText = c.axes.length ? 'Mirror line (' + [...new Set(c.axes.map((a) => AXIS_NAME[a]))].join(', ') + ')' : 'Mirror line';
    DP.clear(G.checkEl);
    G.checkEl.append(
      h('strong', null, E.LEVELS[G.level].name + ': '),
      item(placed === total, `All pieces ${placed}/${total}`),
      item(c.connected, 'One shape'),
      item(c.axes.length > 0 && placed > 0, axisText));
  }

  function mini(cells, color) {
    const b = E.bbox(cells);
    const grid = h('div', { class: 'sp-mini', style: { gridTemplateColumns: `repeat(${b.w}, 10px)`, gridTemplateRows: `repeat(${b.h}, 10px)` } });
    const set = new Set(cells.map(([x, y]) => x + ',' + y));
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
      grid.appendChild(h('span', { style: { background: set.has(x + ',' + y) ? color : 'transparent' } }));
    }
    return grid;
  }

  function renderTray() {
    if (!G.trayEl || !G.puzzle) return;
    DP.clear(G.trayEl);
    G.puzzle.pieces.forEach((p, i) => {
      const placed = !!G.board.placed[p.id];
      G.trayEl.appendChild(h('button', {
        class: 'sp-piece' + (G.sel === p.id ? ' sel' : '') + (placed ? ' placed' : ''),
        'aria-label': `Piece ${i + 1}, ${p.size} squares${placed ? ', on the board' : ''}`,
        'aria-pressed': G.sel === p.id ? 'true' : 'false',
        onclick: () => onTray(p.id),
      }, h('span', { class: 'sp-num' }, String(i + 1)), mini(G.orient[p.id], G.colors[p.id])));
    });
  }

  function renderControls() {
    if (!G.rotBtn) return;
    const lk = locked() || G.over;
    G.rotBtn.disabled = G.sel == null || lk;
    G.flipBtn.disabled = G.sel == null || lk;
    G.clearBtn.disabled = lk || !G.board || E.placedCount(G.board) === 0;
    G.hintBtn.disabled = G.hintsLeft <= 0 || lk;
    const lockLeft = Math.ceil((G.lockedUntil - performance.now()) / 1000);
    G.hintBtn.textContent = !G.busy && lockLeft > 0 ? `🔒 ${lockLeft}s` : `💡 Hint (${G.hintsLeft})`;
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
    if (!G || G.over || locked() || !G.puzzle.pieces[id]) return;
    if (G.board.placed[id]) pickUp(id);
    else G.sel = G.sel === id ? null : id;
    G.hintCells = null;
    renderAll();
  }

  function onCell(x, y) {
    if (G.over || locked()) return;
    G.cursor = { x, y };
    const id = G.board.cells[y * E.N + x];
    if (id !== -1) { pickUp(id); G.hintCells = null; renderAll(); return; }
    if (G.sel == null) { DP.toast('Pick a piece from the tray first.'); return; }
    const abs = E.placementCovering(G.board, G.orient[G.sel], x, y);
    if (!abs) { DP.toast("That piece doesn't fit there."); return; }
    E.place(G.board, G.sel, abs);
    G.hintCells = null;
    const next = G.puzzle.pieces.find((p) => !G.board.placed[p.id]);
    G.sel = next ? next.id : null;
    renderAll();
    checkSolved();
  }

  function turn(kind) {
    if (!G || G.over || locked() || G.sel == null) return;
    G.orient[G.sel] = kind === 'rotate' ? E.rotate(G.orient[G.sel]) : E.flip(G.orient[G.sel]);
    renderAll();
  }

  function clearBoard() {
    if (!G || G.over || locked()) return;
    for (const p of G.puzzle.pieces) if (G.board.placed[p.id]) pickUp(p.id);
    G.sel = G.puzzle.pieces[0].id; G.hintCells = null;
    renderAll();
  }

  function hint() {
    if (!G || G.over || locked() || G.hintsLeft <= 0) return;
    if (G.client) return clientHint();
    const before = Object.assign({}, G.board.placed);
    const res = E.applyHint(G.board, G.puzzle);
    if (!res) return;
    afterHint(res, before, G.puzzle.solution[res.id]);
  }

  function afterHint(res, before, abs) {
    G.orient[res.id] = E.normalize(abs);
    G.hintsLeft--;
    G.lockedUntil = performance.now() + E.HINT_LOCK * 1000;
    G.hintCells = abs;
    for (const b of res.bumped) G.orient[b] = E.normalize(before[b]);
    const next = G.puzzle.pieces.find((p) => !G.board.placed[p.id]);
    G.sel = next ? next.id : null;
    G.log.add(`💡 Hint: piece ${res.id + 1} moved into place` + (res.bumped.length ? `; piece${res.bumped.length > 1 ? 's' : ''} ${res.bumped.map((b) => b + 1).join(', ')} went back to your tray.` : '.') + ` Hands tied for ${E.HINT_LOCK}s.`);
    renderAll();
    checkSolved();
  }

  async function checkSolved() {
    const g = G;
    if (!g || g.over || g.busy) return;
    const c = E.check(g.board, g.puzzle);
    if (!c.solved) return;
    g.busy = true; g.sel = null; g.hintCells = null; g.solvedAxes = c.axes;
    const t = elapsed();
    g.splits.push(t);
    const axList = [...new Set(c.axes.map((a) => AXIS_NAME[a]))];
    const axes = (axList.length > 1 ? 'mirror lines: ' : 'a mirror line: ') + axList.join(' and ');
    g.log.add(`✅ You solved ${E.LEVELS[g.level].name} at ${fmt(t)} with ${axes}.`);
    renderAll();
    if (g.net) { netSolved(g, t); return; }
    if (g.level >= E.LEVELS.length - 1) { finish(t); return; }
    DP.toast(`${E.LEVELS[g.level].name} solved!`);
    await DP.sleep(1300);
    if (g !== G || g.over) return;
    g.busy = false;
    nextLevel();
  }

  function onKey(e) {
    if (!G || G.over || !G.boardEl || document.querySelector('.dp-modal-backdrop')) return;
    const k = e.key;
    if (/^[1-5]$/.test(k)) { onTray(Number(k) - 1); e.preventDefault(); return; }
    if (k === 'r' || k === 'R') { turn('rotate'); return; }
    if (k === 'f' || k === 'F') { turn('flip'); return; }
    if (k === 'h' || k === 'H') { hint(); return; }
    if (k === 'Escape') { G.sel = null; renderAll(); return; }
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
    if (mv) {
      e.preventDefault();
      G.showCursor = true; G.hover = null;
      G.cursor = { x: DP.clamp(G.cursor.x + mv[0], 0, E.N - 1), y: DP.clamp(G.cursor.y + mv[1], 0, E.N - 1) };
      renderBoard();
      return;
    }
    if ((k === 'Enter' || k === ' ') && G.showCursor) {
      const a = document.activeElement;
      if (a && a.tagName === 'BUTTON' && !a.classList.contains('sp-cell')) return;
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
        const p = E.rivalProgress(r.sched, t);
        while (r.progress < p) {
          r.progress++;
          const at = r.sched.finish[r.progress - 1];
          if (r.progress === 3) {
            g.log.add(`🏁 ${r.name} finished all three puzzles at ${fmt(at)}!`);
            DP.toast(`${r.name} is safe!`);
          } else {
            g.log.add(`${r.name} solved ${E.LEVELS[r.progress - 1].name} (${r.progress}/3) at ${fmt(at)}.`);
          }
        }
      }
      const sec = Math.floor(t);
      if (sec !== lastSec) {
        lastSec = sec; renderStatus(); renderControls();
        if (!locked() && g.boardEl.classList.contains('locked')) { g.hintCells = null; renderBoard(); }
      }
      if (g.rivals.every((r) => r.progress >= 3)) { lose('Both rivals finished all three puzzles before you.'); return; }
      if (t >= E.TIME_LIMIT) { lose('The 12-minute clock ran out.'); return; }
    }
  }

  function finish(t) {
    G.over = true;
    for (const r of G.rivals) r.progress = Math.max(r.progress, E.rivalProgress(r.sched, t));
    const behind = G.rivals.filter((r) => r.progress < 3).sort((a, b) => a.progress - b.progress || b.sched.finish[2] - a.sched.finish[2]);
    const ahead = G.rivals.length - behind.length;
    renderAll();
    if (!behind.length) { lose('Both rivals finished all three puzzles before you.'); return; }
    const out = behind[0];
    const place = ['1st', '2nd', '3rd'][ahead];
    G.log.add(`You finished ${place}. ${out.name} is eliminated.`);
    const splits = G.splits.map((s, i) => `P${i + 1} ${fmt(s - (i ? G.splits[i - 1] : 0))}`).join(' · ');
    DP.showResult({
      win: true,
      title: ahead === 0 ? 'First to finish!' : 'You survive',
      html: `<p>You solved all three puzzles in <strong>${fmt(t)}</strong> (${DP.esc(splits)}), finishing ${place} of 3.</p>` +
        `<p><strong>${DP.esc(out.name)}</strong> was still on puzzle ${out.progress + 1} and is eliminated.</p>`,
      onAgain: start,
    });
  }

  function lose(reason) {
    G.over = true;
    G.sel = null; G.hintCells = null;
    renderAll();
    G.log.add(`❌ ${reason} You are eliminated.`);
    const r = G.rivals.map((x) => `${x.name}: ${x.progress >= 3 ? 'finished at ' + fmt(x.sched.finish[2]) : x.progress + '/3 puzzles'}`).join(', ');
    DP.showResult({
      win: false,
      title: 'Eliminated',
      html: `<p>${DP.esc(reason)}</p><p>You solved ${G.splits.length} of 3 puzzles. ${DP.esc(r)}.</p>`,
      onAgain: start,
    });
  }

  // ---------- Network play (host-authoritative race) ----------
  // The host generates the three puzzles and runs the clock, the bots and the referee. Every device solves the
  // same puzzles locally; clients report a solved board with room.send('solved') and the host checks it.
  // A client only ever receives its own current puzzle (no reference solution), hint answers for itself,
  // everyone's public progress, and the final standings.
  const NET_MAX = 6;
  let gameNo = 0, pushSeq = 0;
  const seen = new Set(); // client: dedupe one-shot pushes that get replayed after a reconnect
  const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
  const netElapsed = () => (performance.now() - NG.t0) / 1000;
  const isHost = () => mode === 'net' && room.role === 'host';
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function netSetup() {
    if (G) G.over = true;
    if (NG) NG.over = true;
    G = null; NG = null;
    DP.clear(app.main);
    const humans = room.players;
    const bots = Math.max(3, humans.length) - humans.length;
    const card = h('div', { class: 'dp-card dp-stack sp-setup' });
    card.appendChild(h('p', null, `Room ${room.code}: ${humans.length} players` + (bots ? ` and ${bots} bot rival${bots > 1 ? 's' : ''}` : '') +
      '. Everyone races through the same three puzzles on their own device. The last to finish all three is eliminated.'));
    card.appendChild(h('div', { class: 'dp-row', style: { flexWrap: 'wrap' } }, ...humans.map((p) =>
      h('span', { class: 'dp-pill' + (p.isHost ? ' accent' : '') + (room.isOnline(p.id) ? '' : ' bad') }, p.name + (p.isHost ? ' (you, host)' : '')))));
    if (bots) {
      const paceRow = h('div', { class: 'dp-row' });
      const draw = () => {
        DP.clear(paceRow);
        for (const k of Object.keys(E.PACE)) {
          paceRow.appendChild(h('button', {
            class: 'dp-btn' + (settings.pace === k ? ' on' : ''), 'aria-pressed': settings.pace === k ? 'true' : 'false',
            onclick: () => { settings.pace = k; draw(); },
          }, E.PACE[k].label));
        }
      };
      draw();
      card.appendChild(h('h3', null, 'Bot speed'));
      card.appendChild(paceRow);
    }
    card.appendChild(h('button', { class: 'dp-btn primary block', onclick: () => beginNet() }, 'Start the race'));
    app.main.appendChild(h('div', { class: 'dp-stack' }, card));
  }

  function beginNet() {
    const humans = room.players;
    const botNames = DP.botNames(Math.max(3, humans.length) - humans.length);
    NG = {
      game: ++gameNo, puzzles: E.LEVELS.map((L, i) => E.generatePuzzle(i)), t0: performance.now(), over: false,
      seats: humans.map((p) => ({ id: p.id, name: p.name, bot: false }))
        .concat(botNames.map((name) => ({ id: null, name, bot: true, sched: E.rivalSchedule(settings.pace) }))),
    };
    NG.seats.forEach((s) => Object.assign(s, { splits: [], finishT: null, hintsLeft: E.HINTS, out: false }));
    me = 0;
    G = {
      net: true, game: NG.game, rivals: [], puzzles: NG.puzzles,
      level: -1, puzzle: null, board: null, orient: [], colors: DP.COLORS.slice(0, 5),
      sel: null, hover: null, cursor: { x: 0, y: 0 }, showCursor: false,
      hintsLeft: E.HINTS, lockedUntil: 0, hintCells: null, busy: false,
      t0: NG.t0, over: false, splits: [],
    };
    buildUI();
    netLog(`The race begins: ${NG.seats.map((s) => s.name).join(', ')}. Three puzzles, ${fmt(E.TIME_LIMIT)} on the clock.`);
    nextLevel();
    netPushAll();
    netLoop(NG);
  }

  function standings() {
    return NG.seats.map((s) => ({ name: s.name, progress: s.splits.length, finishT: s.finishT, bot: s.bot, out: s.out }));
  }

  /** Redacted snapshot for seat i: public progress plus that seat's current puzzle pieces. No solution, no bot schedules, no later puzzles. */
  function viewFor(i) {
    const s = NG.seats[i], lv = s.splits.length;
    const p = lv < E.LEVELS.length && !NG.over ? NG.puzzles[lv] : null;
    return {
      game: NG.game, me: i, t: netElapsed(), over: NG.over, level: lv, hintsLeft: s.hintsLeft, botted: s.bot,
      puzzle: p ? { level: p.level, n: p.n, shapeSize: p.shapeSize, pieces: clone(p.pieces) } : null,
      standings: standings(),
    };
  }

  function netPushAll() {
    if (!NG) return;
    NG.seats.forEach((s, i) => { if (s.id && s.id !== 'host') room.push(s.id, 'view', viewFor(i)); });
  }
  function netLog(text) {
    if (G && G.log) G.log.add(text);
    room.push('*', 'log', { n: ++pushSeq, text });
  }

  /** Record that seat s solved its current puzzle at time t (seconds). */
  function hostRecord(s, t) {
    s.splits.push(t);
    const k = s.splits.length;
    if (k >= E.LEVELS.length) {
      s.finishT = t;
      netLog(`🏁 ${s.name} finished all three puzzles at ${fmt(t)}!`);
      if (s.id !== 'host') DP.toast(`${s.name} is safe!`);
    } else netLog(`${s.name} solved ${E.LEVELS[k - 1].name} (${k}/3) at ${fmt(t)}.`);
    netPushAll();
    if (G && G.statusEl) renderStatus();
    netCheckEnd(netElapsed());
  }

  function netCheckEnd(t) {
    if (!NG || NG.over) return;
    let open = NG.seats.filter((s) => s.finishT == null);
    if (open.length > 1 && !open.some((s) => !s.bot)) {
      // Only bots are still racing: their hidden finish times decide the rest right away.
      const ff = [];
      for (const s of open) for (let i = s.splits.length; i < E.LEVELS.length && s.sched.finish[i] <= E.TIME_LIMIT; i++) { s.splits.push(s.sched.finish[i]); if (i === E.LEVELS.length - 1) { s.finishT = s.sched.finish[i]; ff.push(s); } }
      ff.sort((a, b) => a.finishT - b.finishT).forEach((s) => netLog(`🏁 ${s.name} finished all three puzzles at ${fmt(s.finishT)}.`));
      open = NG.seats.filter((s) => s.finishT == null);
    }
    if (open.length <= 1 || t >= E.TIME_LIMIT) netEnd(t >= E.TIME_LIMIT && open.length > 0);
  }

  function netEnd(timeUp) {
    NG.over = true;
    const open = NG.seats.filter((s) => s.finishT == null);
    if (open.length) open.forEach((s) => { s.out = true; });
    else NG.seats.reduce((a, b) => (b.finishT > a.finishT ? b : a)).out = true;
    const lastSplit = (s) => (s.splits.length ? s.splits[s.splits.length - 1] : Infinity);
    const order = NG.seats.map((s, i) => i).sort((a, b) => {
      const A = NG.seats[a], B = NG.seats[b];
      if ((A.finishT == null) !== (B.finishT == null)) return A.finishT == null ? 1 : -1;
      if (A.finishT != null) return A.finishT - B.finishT;
      return B.splits.length - A.splits.length || lastSplit(A) - lastSplit(B);
    });
    const res = {
      n: ++pushSeq, game: NG.game, timeUp,
      ranking: order.map((i) => { const s = NG.seats[i]; return { seat: i, name: s.name, finishT: s.finishT, progress: s.splits.length, out: s.out, bot: s.bot }; }),
    };
    const outNames = res.ranking.filter((r) => r.out).map((r) => r.name);
    netLog((timeUp ? '⏱ Time is up. ' : '') + `❌ Eliminated: ${outNames.join(', ')}.`);
    netPushAll();
    room.push('*', 'result', res);
    if (G) { G.over = true; G.netOver = true; G.sel = null; G.hintCells = null; renderAll(); }
    showNetResult(res);
  }

  async function netLoop(ng) {
    let lastSec = -1;
    while (ng === NG && !ng.over) {
      await DP.sleep(250);
      if (ng !== NG || ng.over) return;
      const t = netElapsed();
      for (const s of ng.seats) {
        if (!s.bot || s.finishT != null) continue;
        while (s.finishT == null && s.splits.length < E.rivalProgress(s.sched, t)) hostRecord(s, s.sched.finish[s.splits.length]);
        if (ng.over) return;
      }
      const sec = Math.floor(t);
      if (sec !== lastSec) {
        lastSec = sec;
        const g = G;
        if (g && g.boardEl) { renderStatus(); renderControls(); if (!locked() && g.boardEl.classList.contains('locked')) { g.hintCells = null; renderBoard(); } }
        netPushAll();
      }
      netCheckEnd(t);
    }
  }

  /** checkSolved() hands over here in network play. */
  async function netSolved(g, t) {
    const last = g.level >= E.LEVELS.length - 1;
    if (g.client) {
      g.solvedAt = performance.now();
      room.send('solved', { game: g.game, level: g.level, placed: g.board.placed });
      if (!last) DP.toast(`${E.LEVELS[g.level].name} solved!`);
      return; // the host's next view brings the next puzzle
    }
    hostRecord(NG.seats[0], t);
    if (last) { g.over = true; g.doneAll = true; g.busy = false; renderAll(); return; }
    if (NG.over) return;
    DP.toast(`${E.LEVELS[g.level].name} solved!`);
    await DP.sleep(1300);
    if (g !== G || g.over) return;
    g.busy = false;
    nextLevel();
  }

  /** Rebuild a board from a client's reported placements; null if anything is off. */
  function boardFrom(placed, puzzle) {
    if (!placed || typeof placed !== 'object') return null;
    const b = E.newBoard(puzzle.n);
    for (const [k, abs] of Object.entries(placed)) {
      const id = Number(k), p = puzzle.pieces[id];
      if (!p || p.id !== id || !Array.isArray(abs) || abs.length !== p.size) return null;
      if (!abs.every((c) => Array.isArray(c) && c.length === 2 && Number.isInteger(c[0]) && Number.isInteger(c[1]))) return null;
      if (!E.sameShape(p.cells, abs) || !E.canPlace(b, abs)) return null;
      E.place(b, id, abs);
    }
    return b;
  }

  function hostSeat(fromId, d) {
    if (!NG || NG.over || !d || d.game !== NG.game) return null;
    const s = NG.seats.find((x) => x.id === fromId);
    if (!s || s.bot || s.finishT != null || d.level !== s.splits.length) return null;
    return s;
  }

  function hostHandlers() {
    room.on('solved', (fromId, d) => {
      const s = hostSeat(fromId, d);
      if (!s) { netPushAll(); return; }
      const b = boardFrom(d.placed, NG.puzzles[s.splits.length]);
      if (b && E.check(b, NG.puzzles[s.splits.length]).solved) hostRecord(s, netElapsed());
      else room.push(fromId, 'reject', { n: ++pushSeq, game: NG.game, level: s.splits.length });
    });
    room.on('hint', (fromId, d) => {
      const s = hostSeat(fromId, d);
      const fail = (msg) => room.push(fromId, 'hint', { n: ++pushSeq, ok: false, msg, game: d && d.game, level: d && d.level });
      if (!s) return fail('The race has moved on.');
      if (s.hintsLeft <= 0) return fail('No hints left.');
      const puzzle = NG.puzzles[s.splits.length];
      const b = boardFrom(d.placed, puzzle);
      if (!b) return fail('Board out of sync. Try again.');
      const res = E.applyHint(b, puzzle);
      if (!res) return fail('Every piece is already in place.');
      s.hintsLeft--;
      room.push(fromId, 'hint', { n: ++pushSeq, ok: true, game: NG.game, level: s.splits.length, id: res.id, abs: puzzle.solution[res.id], bumped: res.bumped, hintsLeft: s.hintsLeft });
    });
    room.onPeer((e) => {
      if (!NG || NG.over) return;
      const s = NG.seats.find((x) => x.id === e.id);
      if (!s || s.finishT != null) return;
      if (e.type === 'leave') {
        const ng = NG;
        setTimeout(() => { if (ng === NG && !ng.over && !room.isOnline(e.id) && !s.bot && s.finishT == null) botify(s); }, 20000);
      } else if (s.bot) {
        s.bot = false; delete s.sched;
        netLog(`${s.name} is back and takes over from the bot.`);
        netPushAll();
      }
    });
  }

  /** A player who stays disconnected is replaced by a bot that starts the rest of the race from now. */
  function botify(s) {
    const base = E.rivalSchedule(settings.pace);
    let acc = netElapsed(); const finish = [];
    for (let i = 0; i < E.LEVELS.length; i++) {
      if (i < s.splits.length) finish.push(s.splits[i]);
      else { acc += base.finish[i] - (i ? base.finish[i - 1] : 0); finish.push(Math.round(acc)); }
    }
    s.sched = { skill: base.skill, finish }; s.bot = true;
    netLog(`${s.name} lost connection. A bot races on for them.`);
    netPushAll();
  }

  function renderNetStatus() {
    DP.clear(G.statusEl);
    const st = isHost() ? (NG ? standings() : []) : (G.standings || []);
    const left = E.TIME_LIMIT - elapsed();
    G.statusEl.appendChild(h('span', { class: 'dp-pill' + (left < 60 ? ' bad' : '') }, G.netOver ? '⏱ Over' : '⏱ ' + fmt(left)));
    st.forEach((s, i) => {
      const done = s.finishT != null;
      const label = (i === me ? '★ ' + s.name + ' (you)' : s.name + (s.bot ? ' 🤖' : '')) + ' ' + (done ? '✓' : s.progress + '/3');
      G.statusEl.appendChild(h('span', { class: 'dp-pill' + (i === me ? ' you' : '') + (s.out ? ' bad' : done ? ' good' : '') }, label));
    });
  }

  function showNetResult(res) {
    const mine = res.ranking.find((r) => r.seat === me);
    if (!mine) return;
    const rank = res.ranking.indexOf(mine) + 1, n = res.ranking.length;
    const rows = res.ranking.map((r, k) => `<li>${r.seat === me ? '<strong>' : ''}${DP.esc(r.name)}${r.seat === me ? ' (you)</strong>' : ''}: ` +
      (r.finishT != null ? 'finished at ' + fmt(r.finishT) : r.progress + '/3 puzzles') + (r.out ? ' · <span style="color:var(--bad)">eliminated</span>' : '') + '</li>').join('');
    const head = mine.out
      ? `<p>You are <strong>eliminated</strong>` + (mine.finishT != null ? `, finishing last.` : res.timeUp ? ', the clock ran out before you finished.' : ', everyone else finished first.') + '</p>'
      : `<p>You finished <strong>${ORD[rank - 1] || rank + 'th'} of ${n}</strong> at ${fmt(mine.finishT)} and survive.</p>`;
    DP.showResult({ win: !mine.out, title: mine.out ? 'Eliminated' : rank === 1 ? 'First to finish!' : 'You survive', html: head + `<ol>${rows}</ol>`, onAgain: () => netAgain(res.game) });
  }

  function netAgain(game) {
    if (room.role === 'host') { start(); return; }
    if (G && G.game !== game) return; // the host already started the next race
    if (G) G.over = true;
    G = null;
    DPNet.waiting(app.main, 'Waiting for ' + room.hostName + ' to start the next race…');
  }

  // ----- client -----
  function clientBegin(v) {
    if (G) G.over = true;
    me = v.me;
    G = {
      net: true, client: true, game: v.game, rivals: [], puzzles: [],
      level: -1, puzzle: null, board: null, orient: [], colors: DP.COLORS.slice(0, 5),
      sel: null, hover: null, cursor: { x: 0, y: 0 }, showCursor: false,
      hintsLeft: v.hintsLeft, lockedUntil: 0, hintCells: null, busy: false,
      t0: performance.now() - v.t * 1000, over: false, splits: [], standings: v.standings,
    };
    buildUI();
    const self = v.standings[v.me];
    G.log.add(`The race begins. You are ${self ? self.name : 'a player'} against ${v.standings.filter((s, i) => i !== v.me).map((s) => s.name).join(', ')}. Three puzzles, ${fmt(E.TIME_LIMIT)} on the clock.`);
    clientLoop(G);
  }

  function clientLoad(g, v) {
    if (g !== G || g.over || !v.puzzle || v.level <= g.level) return;
    g.puzzles[v.level] = v.puzzle;
    g.level = v.level - 1;
    g.busy = false;
    nextLevel();
  }

  function onView(v) {
    if (!G || G.game !== v.game) { if (v.over) return; clientBegin(v); }
    if (!v.botted && G.botted && !v.over && v.level < E.LEVELS.length) {
      // Back in control after a bot raced for us: restart the current puzzle fresh.
      G.botted = false; G.doneAll = false; G.over = false; G.busy = false; G.level = -1;
    }
    const g = G;
    me = v.me;
    g.t0 = performance.now() - v.t * 1000;
    g.standings = v.standings; g.hintsLeft = v.hintsLeft; g.netOver = v.over;
    g.waitText = v.botted ? 'You were disconnected, so a bot is racing for you.' : null;
    if (v.level >= E.LEVELS.length) {
      if (!g.doneAll) { g.doneAll = true; g.over = true; g.busy = false; g.sel = null; renderAll(); }
    } else if (v.botted) {
      if (!g.botted) { g.botted = true; g.doneAll = true; g.over = true; g.sel = null; renderAll(); }
    } else if (v.puzzle && v.level > g.level) {
      const wait = g.solvedAt ? Math.max(0, g.solvedAt + 1300 - performance.now()) : 0;
      if (wait) setTimeout(() => clientLoad(g, v), wait); else clientLoad(g, v);
    }
    if (v.over) { g.over = true; g.sel = null; g.hintCells = null; renderAll(); }
    renderStatus(); renderControls();
  }

  async function clientLoop(g) {
    let lastSec = -1;
    while (g === G) {
      await DP.sleep(250);
      if (g !== G) return;
      const sec = Math.floor(elapsed());
      if (sec !== lastSec) {
        lastSec = sec; renderStatus(); renderControls();
        if (g.boardEl && !locked() && g.boardEl.classList.contains('locked')) { g.hintCells = null; renderBoard(); }
      }
      if (g.netOver) return;
    }
  }

  function clientHint() {
    const g = G;
    g.busy = true; g.hintWait = true;
    renderAll();
    room.send('hint', { game: g.game, level: g.level, placed: g.board.placed });
    setTimeout(() => { if (g === G && g.hintWait) { g.hintWait = false; g.busy = false; renderAll(); DP.toast('No answer from the host. Try again.'); } }, 8000);
  }

  function onHint(r) {
    const g = G;
    if (!g || !g.client || r.game !== g.game || r.level !== g.level || !g.hintWait) return;
    g.hintWait = false; g.busy = false;
    if (!r.ok) { DP.toast(r.msg || 'No hint.'); renderAll(); return; }
    const before = Object.assign({}, g.board.placed);
    E.remove(g.board, r.id);
    for (const b of r.bumped) E.remove(g.board, b);
    if (!E.canPlace(g.board, r.abs)) { DP.toast('Board out of sync.'); renderAll(); return; }
    E.place(g.board, r.id, r.abs);
    afterHint({ id: r.id, bumped: r.bumped }, before, r.abs);
    g.hintsLeft = r.hintsLeft;
  }

  function netClient() {
    mode = 'net';
    DPNet.waiting(app.main, 'Connected as ' + room.me.name + '. Waiting for ' + room.hostName + ' to start the race…');
    const once = (fn) => (d) => { if (d && d.n != null) { if (seen.has(d.n)) return; seen.add(d.n); } fn(d); };
    room.on('view', onView);
    room.on('log', once((d) => { if (G && G.log) G.log.add(d.text); }));
    room.on('hint', once(onHint));
    room.on('reject', once((d) => {
      if (!G || d.game !== G.game || d.level !== G.level) return;
      G.busy = false; G.solvedAxes = null; G.solvedAt = 0;
      DP.toast('The host could not confirm that solution.'); renderAll();
    }));
    room.on('result', once((res) => {
      if (G && G.game === res.game) { G.over = true; G.netOver = true; G.sel = null; renderAll(); }
      showNetResult(res);
    }));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-symmetrical-puzzle', min: 2, max: NET_MAX });
    if (!r) return start();
    room = r; mode = 'net';
    if (room.role === 'host') { hostHandlers(); start(); } else netClient();
  })();
})();
