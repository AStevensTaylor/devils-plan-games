(function () {
  'use strict';
  const { h } = DP;
  const E = window.MagicSquareEngine;
  const D = E.DIFFICULTIES;
  const GLYPHS = ['○', '▲', '■', '◆', '★', '✚', '☾'];

  const RULES = `
<p><strong>Goal:</strong> you have found the hidden chamber, and the Divine Test waits. Place number blocks on a
<strong>7×7 grid</strong> so that every <strong>row</strong>, every <strong>column</strong> and both <strong>main diagonals</strong>
add up to exactly <strong>175</strong>. Finish before the clock runs out.</p>
<h3>Setup</h3>
<ul>
  <li>The blocks are the numbers <strong>1 to 49</strong>, each used exactly once. (1 + 2 + … + 49 = 1225, and 1225 ÷ 7 = 175, so that is the only possible line total.)</li>
  <li>Pick a trial. Some blocks are already fixed in place (dashed, grey). The rest wait in your tray.
    <ul>
      <li><strong>Novice</strong>: 14 blocks to place, 10 minutes, 3 hints.</li>
      <li><strong>Adept</strong>: 25 blocks, 20 minutes, 3 hints.</li>
      <li><strong>Master</strong>: 36 blocks, 40 minutes, 2 hints.</li>
      <li><strong>Divine Test</strong>: an empty grid and all 49 blocks, 60 minutes, 1 hint. This is the show's version.</li>
    </ul></li>
  <li>Every puzzle is built from a real magic square that is generated fresh each game, so it can always be solved.</li>
</ul>
<h3>How to play</h3>
<ul>
  <li>Tap a block in the tray, then tap a grid square to place it. Or tap a square first, then a block.</li>
  <li>Tap a block on the grid to pick it up, then tap another square to move it there (two blocks swap places). <strong>Return</strong> sends the selected block back to the tray.</li>
  <li>The small numbers on the right of each row, under each column and in the corners (↙ for the anti-diagonal, ↘ for the main diagonal) show the running totals. They turn <span style="color:var(--good)">green</span> at exactly 175 and <span style="color:var(--bad)">red</span> when a line is full and wrong, or can no longer reach 175.</li>
  <li>Keyboard: the arrow keys move the cursor, type a number (1–49) to place that block, <kbd>Backspace</kbd> returns it to the tray, <kbd>H</kbd> asks for a hint.</li>
</ul>
<h3>End of the game</h3>
<ul>
  <li>You <strong>pass</strong> the moment all 49 squares are filled and all 16 lines total 175. <em>Any</em> valid magic square counts, not just the one the puzzle was cut from.</li>
  <li>If the clock reaches zero, or you give up, you <strong>fail</strong> and one valid answer is shown.</li>
</ul>
<h3>House rules</h3>
<ul>
  <li>The show had a single attempt: an empty grid, number blocks written in a made-up script, and one hour. The easier trials with fixed blocks, the time limits for them, and the hints were added for this version.</li>
  <li><strong>Hints:</strong> a hint locks one correct block (from the puzzle's own answer) into place and costs <strong>2 minutes</strong> of clock. If you are building a different valid square, a hint can push you back toward the original.</li>
  <li><strong>Glyph numerals</strong> (optional): blocks are written in a 7-symbol script, as in the show. A block shows two symbols, top <em>T</em> and bottom <em>B</em>, worth <strong>7×T + B + 1</strong>. The key is shown under the grid. Totals stay in ordinary numbers.</li>
  <li>Winning lets you choose a flavour prize (a Prize Token or 10 Pieces), like the show. It does not affect anything else.</li>
  <li>Tip: classic construction methods, such as the "Siamese" staircase method for odd squares, work here.</li>
</ul>`;

  const app = DP.mount({ id: 's3-magic-square-49', rules: RULES });

  const settings = { diff: 'easy', glyph: false };
  let G = null;
  const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const lineName = (L) => L.kind === 'row' ? 'Row ' + (L.i + 1) : L.kind === 'col' ? 'Column ' + (L.i + 1) : L.kind === 'diag' ? 'Main diagonal' : 'Anti-diagonal';

  function numFace(n) {
    if (!settings.glyph) return String(n);
    const [t, b] = E.glyphDigits(n);
    return [h('span', { class: 'ms-g' }, GLYPHS[t]), h('span', { class: 'ms-g' }, GLYPHS[b])];
  }
  const numLabel = (n) => settings.glyph ? 'block ' + GLYPHS[E.glyphDigits(n)[0]] + GLYPHS[E.glyphDigits(n)[1]] : 'block ' + n;

  // ---------- Setup ----------
  function start(netHost) {
    stopGame();
    DP.clear(app.main);
    const card = h('div', { class: 'dp-card dp-stack ms-setup' });
    const diffRow = h('div', { class: 'dp-row' });
    const glyphRow = h('div', { class: 'dp-row' });
    const desc = h('p', { class: 'dp-muted dp-small' });
    const draw = () => {
      DP.clear(diffRow); DP.clear(glyphRow);
      for (const k of Object.keys(D)) {
        diffRow.appendChild(h('button', {
          class: 'dp-btn' + (settings.diff === k ? ' on' : ''), 'aria-pressed': String(settings.diff === k),
          onclick: () => { settings.diff = k; draw(); },
        }, D[k].label));
      }
      for (const [v, lab] of [[false, '1 2 3 Numbers'], [true, GLYPHS.slice(0, 3).join('') + ' Glyphs']]) {
        glyphRow.appendChild(h('button', {
          class: 'dp-btn' + (settings.glyph === v ? ' on' : ''), 'aria-pressed': String(settings.glyph === v),
          onclick: () => { settings.glyph = v; draw(); },
        }, lab));
      }
      const d = D[settings.diff];
      desc.textContent = (d.blanks === 49 ? 'Empty grid, all 49 blocks' : (49 - d.blanks) + ' blocks fixed, ' + d.blanks + ' to place') +
        ' · ' + d.minutes + ' min · ' + d.hints + ' hint' + (d.hints === 1 ? '' : 's') + '.';
    };
    draw();
    card.append(
      h('p', null, 'Every row, column and diagonal must total ', h('strong', null, '175'), '.'),
      h('h3', null, 'Trial'), diffRow, desc,
      h('h3', null, 'Numerals'), glyphRow,
      netHost ? h('p', { class: 'dp-muted dp-small' }, 'Race: ' + room.players.length + ' players solve the same puzzle, each on their own device. First to finish wins.') : '',
      netHost ? h('button', { class: 'dp-btn primary block', onclick: () => hostRace() }, 'Start the race')
        : h('button', { class: 'dp-btn primary block', onclick: () => play() }, 'Enter the chamber'));
    app.main.appendChild(card);
  }

  function stopGame() {
    if (G) { G.over = true; clearInterval(G.tick); }
    document.removeEventListener('keydown', onKey);
  }

  // ---------- Play ----------
  function play(race) {
    stopGame();
    const d = D[race ? race.diff : settings.diff];
    G = {
      race: race ? race.race : null,
      st: race ? { diff: race.diff, solution: null, givens: race.puzzle.givens.slice(), board: race.puzzle.board.slice(),
        tray: race.puzzle.tray.slice(), hintsLeft: d.hints, hintsUsed: 0, moves: 0 } : E.newGame(settings.diff), left: d.minutes * 60, over: false, sel: null, cursor: 24,
      okSet: new Set(), hinted: new Set(), buf: '', bufTimer: null, tick: null, reveal: false,
    };
    for (const L of E.status(G.st).lines) if (L.state === 'ok') G.okSet.add(L.kind + L.i);
    DP.clear(app.main);
    const wrap = h('div', { class: 'ms-wrap' });
    G.el = {
      time: h('span', { class: 'dp-pill ms-pill-time' }),
      lines: h('span', { class: 'dp-pill' }),
      hints: h('span', { class: 'dp-pill' }),
      board: h('div', { class: 'ms-board', role: 'grid', 'aria-label': 'Magic square grid' }),
      tray: h('div', { class: 'ms-tray', 'aria-label': 'Tray' }),
      help: h('div', { class: 'dp-muted dp-small ms-help' }),
      btnHint: h('button', { class: 'dp-btn', onclick: useHint }),
      btnReturn: h('button', { class: 'dp-btn', onclick: returnSel }, 'Return'),
      btnClear: h('button', { class: 'dp-btn', onclick: clearMine }, 'Clear all'),
      btnGive: h('button', { class: 'dp-btn ghost', onclick: giveUp }, 'Give up'),
    };
    const log = DP.log();
    G.log = log;
    if (race) G.el.standings = h('div', { class: 'dp-card ms-standings' });
    wrap.append(
      h('div', { class: 'dp-status' }, h('span', { class: 'dp-pill accent' }, d.label), G.el.time, G.el.lines, G.el.hints),
      G.el.standings || '',
      G.el.board,
      settings.glyph ? h('div', { class: 'ms-legend', 'aria-label': 'Glyph key' },
        GLYPHS.map((g, i) => h('span', null, h('b', null, g), ' = ' + i)), h('span', null, 'value = 7×top + bottom + 1')) : '',
      G.el.help,
      G.el.tray,
      h('div', { class: 'ms-actions' }, G.el.btnReturn, G.el.btnHint, G.el.btnClear, G.el.btnGive),
      log.el);
    app.main.appendChild(wrap);
    if (race) log.add('Race: ' + race.names.length + ' players, the same puzzle for everyone. You are ' + race.names[race.me] + '.');
    log.add('The eye closes. ' + (d.blanks === 49 ? 'An empty 7×7 grid and 49 blocks await.' : (49 - d.blanks) + ' blocks are already set; ' + d.blanks + ' remain.') + ' You have ' + d.minutes + ' minutes.');
    document.addEventListener('keydown', onKey);
    G.tick = setInterval(() => {
      if (G.over) return;
      G.left--;
      if (G.left === 60) G.log.add('One minute left!');
      if (G.left <= 0) { G.left = 0; lose('time'); }
      renderStatus();
    }, 1000);
    render();
    if (race) renderStandings();
  }

  function renderStatus() {
    const s = E.status(G.st);
    G.el.time.textContent = '⏱ ' + fmt(G.left);
    G.el.time.classList.toggle('low', G.left <= 60);
    G.el.lines.textContent = '✓ ' + s.okLines + '/16 lines';
    G.el.hints.textContent = '💡 ' + G.st.hintsLeft;
    return s;
  }

  function render() {
    const s = renderStatus();
    const st = G.st, sel = G.sel;
    const selIdx = sel && sel.type === 'cell' ? sel.idx : G.cursor;
    const sr = Math.floor(selIdx / 7), sc = selIdx % 7;
    const lineCls = (L) => 'ms-sum ' + (L.state === 'ok' ? 'ok' : L.state === 'bad' ? 'bad' : '');
    const B = G.el.board; DP.clear(B);
    // top row: anti-diagonal total in the top-right corner
    for (let c = 0; c < 7; c++) B.appendChild(h('div', { class: 'ms-sum top', 'aria-hidden': 'true' }));
    const anti = s.lines[15];
    B.appendChild(h('div', { class: lineCls(anti) + ' top', title: 'Anti-diagonal total' }, '↙' + anti.sum));
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const i = r * 7 + c, v = st.board[i];
        let cls = 'ms-cell';
        if (st.givens[i]) cls += ' given' + (G.hinted.has(i) ? ' hinted' : '');
        else if (v) cls += ' placed';
        if (r === sr || c === sc) cls += ' hl';
        if (sel && sel.type === 'cell' && sel.idx === i) cls += ' sel';
        else if (!sel && G.kbd && G.cursor === i) cls += ' sel';
        else if (G.kbd && G.cursor === i) cls += ' cur';
        if (s.solved && !G.reveal) cls += ' win';
        if (G.reveal && !st.givens[i]) cls += ' reveal';
        B.appendChild(h('button', {
          class: cls, role: 'gridcell', 'aria-label': 'Row ' + (r + 1) + ' column ' + (c + 1) + ': ' + (v ? numLabel(v) : 'empty') + (st.givens[i] ? ' (fixed)' : ''),
          onclick: () => tapCell(i),
        }, v ? numFace(v) : ''));
      }
      const L = s.lines[r];
      B.appendChild(h('div', { class: lineCls(L), title: 'Row ' + (r + 1) + ' total' }, String(L.sum)));
    }
    for (let c = 0; c < 7; c++) { const L = s.lines[7 + c]; B.appendChild(h('div', { class: lineCls(L) + ' bottom', title: 'Column ' + (c + 1) + ' total' }, String(L.sum))); }
    const dg = s.lines[14];
    B.appendChild(h('div', { class: lineCls(dg) + ' bottom', title: 'Main diagonal total' }, '↘' + dg.sum));

    // tray
    const T = G.el.tray; DP.clear(T);
    if (!st.tray.length) T.appendChild(h('div', { class: 'dp-muted dp-small' }, 'Tray empty.'));
    for (const v of st.tray) {
      T.appendChild(h('button', {
        class: 'ms-tile' + (sel && sel.type === 'tray' && sel.v === v ? ' sel' : ''), 'aria-label': numLabel(v),
        onclick: () => tapTile(v),
      }, numFace(v)));
    }
    // help + buttons
    let help = 'Tap a block, then a square.';
    if (sel && sel.type === 'tray') help = 'Now tap a square for ' + (settings.glyph ? 'that block' : 'block ' + sel.v) + '.';
    else if (sel && sel.type === 'cell') help = st.board[sel.idx] ? 'Tap another square to move it, or Return it to the tray.' : 'Now tap a block in the tray.';
    if (s.full && !s.solved) help = 'Grid full, but ' + (16 - s.okLines) + ' line' + (16 - s.okLines === 1 ? ' is' : 's are') + ' off. Swap blocks to fix it.';
    G.el.help.textContent = help;
    G.el.btnHint.textContent = 'Hint (−2:00)';
    G.el.btnHint.disabled = G.over || st.hintsLeft <= 0 || !!G.hintWait;
    G.el.btnReturn.disabled = G.over || !(sel && sel.type === 'cell' && st.board[sel.idx] && !st.givens[sel.idx]);
    G.el.btnClear.disabled = G.over || !st.board.some((v, i) => v && !st.givens[i]);
    G.el.btnGive.disabled = G.over;
    return s;
  }

  // ---------- Actions ----------
  function after() {
    const s = render();
    for (const L of s.lines) {
      const key = L.kind + L.i;
      if (L.state === 'ok' && !G.okSet.has(key)) { G.okSet.add(key); G.log.add(lineName(L) + ' totals 175 ✓'); }
      else if (L.state !== 'ok') G.okSet.delete(key);
    }
    if (s.solved) win();
    else if (G.race) report({ type: 'progress', ok: s.okLines, placed: placedCount(G.st) });
  }

  function tapCell(i) {
    if (G.over) return;
    const st = G.st, sel = G.sel;
    G.cursor = i;
    if (st.givens[i]) {
      if (sel) DP.toast(G.hinted.has(i) ? 'That block was locked by a hint.' : 'That block is fixed.');
      G.sel = null; render(); return;
    }
    if (sel && sel.type === 'tray') { E.setCell(st, i, sel.v); G.sel = null; after(); return; }
    if (sel && sel.type === 'cell') {
      if (sel.idx === i) { G.sel = null; render(); return; }
      const v = st.board[sel.idx];
      if (v) {
        if (st.board[i]) E.swapCells(st, sel.idx, i); else E.setCell(st, i, v);
        G.sel = null; after(); return;
      }
    }
    G.sel = { type: 'cell', idx: i };
    render();
  }

  function nextEmpty(from) {
    for (let k = 1; k <= 49; k++) { const j = (from + k) % 49; if (!G.st.givens[j] && !G.st.board[j]) return j; }
    return -1;
  }

  function tapTile(v) {
    if (G.over) return;
    const sel = G.sel;
    if (sel && sel.type === 'cell' && !G.st.givens[sel.idx]) {
      const wasEmpty = !G.st.board[sel.idx];
      E.setCell(G.st, sel.idx, v);
      const n = wasEmpty ? nextEmpty(sel.idx) : -1;
      G.sel = n >= 0 ? { type: 'cell', idx: n } : null;
      if (n >= 0) G.cursor = n;
      after(); return;
    }
    G.sel = sel && sel.type === 'tray' && sel.v === v ? null : { type: 'tray', v };
    render();
  }

  function returnSel() {
    if (G.over || !G.sel || G.sel.type !== 'cell') return;
    E.clearCell(G.st, G.sel.idx);
    after();
  }

  async function clearMine() {
    if (G.over) return;
    const ok = await DP.confirm('Clear the grid?', '<p>Every block you placed goes back to the tray. Fixed blocks stay.</p>');
    if (!ok || G.over) return;
    E.clearAll(G.st); G.sel = null;
    G.log.add('You swept your blocks back into the tray.');
    after();
  }

  function useHint() {
    if (G.over || G.st.hintsLeft <= 0) return;
    if (G.race) { if (G.hintWait) return; G.hintWait = ++hintSeq; render(); report({ type: 'hint', seq: hintSeq, board: G.st.board.slice() }); return; }
    const r = E.hint(G.st);
    if (!r) { DP.toast('No hint available.'); return; }
    G.hinted.add(r.idx);
    G.left = Math.max(1, G.left - E.HINT_PENALTY);
    G.sel = null;
    G.log.add('Hint: ' + (settings.glyph ? 'a block' : 'block ' + r.value) + ' locked into row ' + (Math.floor(r.idx / 7) + 1) + ', column ' + (r.idx % 7 + 1) + '. The clock loses 2:00.');
    after();
  }

  async function giveUp() {
    if (G.over) return;
    const ok = await DP.confirm('Give up?', '<p>The test ends as a failure and an answer is revealed.</p>');
    if (ok && !G.over) lose('gaveup');
  }

  // ---------- Keyboard ----------
  function onKey(e) {
    if (!G || G.over || document.querySelector('.dp-modal-backdrop')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const mv = { ArrowUp: -7, ArrowDown: 7, ArrowLeft: -1, ArrowRight: 1 }[k];
    if (mv !== undefined) {
      e.preventDefault(); G.kbd = true;
      const base = G.sel && G.sel.type === 'cell' ? G.sel.idx : G.cursor;
      let r = Math.floor(base / 7), c = base % 7;
      if (mv === -7) r = (r + 6) % 7; else if (mv === 7) r = (r + 1) % 7; else if (mv === -1) c = (c + 6) % 7; else c = (c + 1) % 7;
      G.cursor = r * 7 + c;
      if (G.sel && G.sel.type === 'cell' && G.st.board[G.sel.idx]) { render(); return; } // carrying a block: keep selection
      G.sel = G.st.givens[G.cursor] ? null : { type: 'cell', idx: G.cursor };
      render(); return;
    }
    if (/^[0-9]$/.test(k)) {
      e.preventDefault(); G.kbd = true;
      G.buf += k;
      clearTimeout(G.bufTimer);
      const n = parseInt(G.buf, 10);
      if (G.buf.length >= 2 || n >= 5) commitBuf(); else G.bufTimer = setTimeout(commitBuf, 900);
      return;
    }
    if (k === 'Enter' && G.buf) { e.preventDefault(); commitBuf(); return; }
    if (k === 'Enter' || k === ' ') {
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
      e.preventDefault(); tapCell(G.cursor); return;
    }
    if (k === 'Backspace' || k === 'Delete') {
      e.preventDefault();
      const i = G.sel && G.sel.type === 'cell' ? G.sel.idx : G.cursor;
      if (E.clearCell(G.st, i)) { G.sel = { type: 'cell', idx: i }; after(); }
      return;
    }
    if (k === 'h' || k === 'H') { useHint(); return; }
    if (k === 'Escape') { G.sel = null; render(); }
  }

  function commitBuf() {
    clearTimeout(G.bufTimer);
    const n = parseInt(G.buf, 10); G.buf = '';
    if (!G || G.over || !(n >= 1 && n <= 49)) { if (n) DP.toast('Blocks go from 1 to 49.'); return; }
    const i = G.sel && G.sel.type === 'cell' ? G.sel.idx : G.cursor;
    if (G.st.givens[i]) { DP.toast('That block is fixed.'); return; }
    const from = G.st.board.indexOf(n);
    if (from >= 0 && G.st.givens[from]) { DP.toast(n + ' is a fixed block.'); return; }
    E.setCell(G.st, i, n);
    G.cursor = i; G.sel = { type: 'cell', idx: i };
    after();
  }

  // ---------- End ----------
  async function win() {
    if (G.over) return;
    const g = G;
    g.over = true; clearInterval(g.tick); document.removeEventListener('keydown', onKey);
    if (g.race) {
      g.log.add('All 16 lines total 175. Solved! Waiting for the other players…');
      render();
      report({ type: 'solved', board: g.st.board.slice() });
      return;
    }
    const d = D[settings.diff];
    const used = d.minutes * 60 - g.left;
    g.log.add('All 16 lines total 175. The Divine Test is passed!');
    render();
    await DP.sleep(900);
    const prize = await DP.choose('The test is passed', ['Prize Token', '10 Pieces'],
      '<p>Choose your reward: a Prize Token that adds ₩100,000,000 to the prize pool, or 10 Pieces for yourself.</p>');
    g.log.add('You took the ' + prize + '.');
    DP.showResult({
      win: true, title: 'Divine Test passed',
      text: d.label + ' solved with ' + fmt(g.left) + ' left (about ' + fmt(used) + ' on the clock' +
        (g.st.hintsUsed ? ', ' + g.st.hintsUsed + ' hint' + (g.st.hintsUsed > 1 ? 's' : '') : ', no hints') + '). Reward: ' + prize + '.',
      onAgain: start,
    });
  }

  async function lose(why) {
    if (G.over) return;
    const g = G;
    g.over = true; clearInterval(g.tick); document.removeEventListener('keydown', onKey);
    const s = E.status(g.st);
    g.log.add(why === 'time' ? 'The hour-glass runs dry. The chamber seals.' : 'You step back from the grid.');
    if (g.race) {
      g.sel = null; render();
      g.log.add('You are out of the race. Waiting for the other players…');
      report({ type: 'fail', ok: s.okLines, placed: placedCount(g.st) });
      return;
    }
    // reveal the generator's answer
    for (let i = 0; i < 49; i++) g.st.board[i] = g.st.solution[i];
    g.st.tray = []; g.reveal = true; g.sel = null;
    g.log.add('One valid answer is revealed in red.');
    render();
    await DP.sleep(2500);
    DP.showResult({
      win: false, title: why === 'time' ? 'Time is up' : 'Test abandoned',
      text: 'You had ' + s.okLines + ' of 16 lines at 175. The answer is shown on the grid.',
      onAgain: start,
    });
  }

  // ======================= Network race =======================
  // Everyone solves the SAME puzzle on their own device with their own clock. The host is the referee:
  // it builds the puzzle, keeps the answer to itself (hints are served by the host), checks every claimed
  // solution, times out stalled or disconnected players, ranks everyone and pushes the standings.
  let room = null;      // DPNet room
  let me = 0;           // seat shown on this device
  let seatIds = [];     // host: DPNet player id per seat
  let names = [];
  let raceView = null;  // latest view for this device
  let curRace = null;   // race id this device is playing
  let hintSeq = 0;      // hint request counter on this device
  let ref = null;       // host only: referee state
  const SLACK = 15;     // seconds of network slack on the referee's clock

  const placedCount = (st) => st.board.filter((v, i) => v && !st.givens[i]).length;

  /** Report this device's progress to the referee (the host calls it directly). */
  function report(ev) {
    if (!room) return;
    ev = Object.assign({ race: curRace }, ev);
    if (room.role === 'host') refReport(0, ev); else room.send('race', ev);
  }

  /** Apply a view (host: built locally; client: pushed). Starts a new board when the race id changes. */
  function applyView(v) {
    raceView = v; names = v.names; me = v.me; settings.glyph = !!v.glyph;
    if (v.race !== curRace) {
      curRace = v.race; hintSeq = 0;
      if (room.role === 'client') document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove()); // old result dialog
      play(v);
      if (v.mine !== 'playing') { G.over = true; clearInterval(G.tick); render(); }
      return;
    }
    renderStandings();
  }

  function renderStandings() {
    if (!G || !G.el || !G.el.standings || !raceView) return;
    const box = G.el.standings;
    DP.clear(box);
    box.appendChild(h('strong', { class: 'dp-small' }, 'Race standings'));
    raceView.standings.forEach((p, i) => {
      let txt;
      if (p.status === 'solved') txt = '✓ Solved in ' + fmt(p.ms / 1000);
      else if (p.status === 'failed') txt = '✗ Out · ' + p.ok + '/16 lines';
      else if (p.status === 'dropped') txt = '✗ Disconnected';
      else txt = p.placed + '/' + raceView.blanks + ' placed · ' + p.ok + '/16 lines';
      box.appendChild(h('div', { class: 'ms-standing' + (i === me ? ' me' : '') },
        h('span', { class: 'ms-standing-name' }, p.name + (i === me ? ' (you)' : '') + (p.online === false ? ' ○' : '')),
        h('span', { class: 'dp-muted' }, txt)));
    });
  }

  /** The host answered a hint request from this device. */
  function applyHint(r) {
    if (!G || !r || r.race !== G.race || r.seq !== G.hintWait) return;
    G.hintWait = 0;
    if (G.over) return;
    if (r.idx == null) { DP.toast('No hint available.'); render(); return; }
    const st = G.st, from = st.board.indexOf(r.value);
    if (from >= 0 && from !== r.idx) E.clearCell(st, from);
    E.setCell(st, r.idx, r.value);
    st.givens[r.idx] = true; st.hintsLeft = r.hintsLeft; st.hintsUsed++;
    G.hinted.add(r.idx);
    G.left = Math.max(1, G.left - E.HINT_PENALTY);
    G.sel = null;
    G.log.add('Hint: ' + (settings.glyph ? 'a block' : 'block ' + r.value) + ' locked into row ' + (Math.floor(r.idx / 7) + 1) + ', column ' + (r.idx % 7 + 1) + '. The clock loses 2:00.');
    after();
  }

  // ---------- host: referee ----------
  function hostRace() {
    stopGame();
    if (ref && ref.tick) clearInterval(ref.tick);
    names = room.players.map((p) => p.name);
    seatIds = room.players.map((p) => p.id);
    const d = D[settings.diff];
    const st = E.newGame(settings.diff);
    const now = Date.now();
    ref = {
      id: Math.random().toString(36).slice(2, 10), diff: d.key, glyph: settings.glyph, t0: now, ended: false,
      solution: st.solution, givens: st.givens.slice(),
      puzzle: { givens: st.givens.slice(), board: st.board.slice(), tray: st.tray.slice() },
      players: seatIds.map(() => ({ status: 'playing', ok: 0, placed: 0, ms: 0, endAt: 0, offSince: 0,
        hintsLeft: d.hints, hinted: [], penalty: 0 })),
    };
    const ok0 = E.status(st).okLines;
    ref.players.forEach((p) => { p.ok = ok0; });
    ref.tick = setInterval(refTick, 1000);
    pushAll();
  }

  function standings() {
    return ref.players.map((p, i) => ({ name: names[i], status: p.status, ok: p.ok, placed: p.placed, ms: p.ms,
      online: i === 0 ? true : room.isOnline(seatIds[i]) }));
  }
  /** What seat i may see: the shared puzzle (givens only), names and public progress counts. Never the answer or other boards. */
  function viewFor(i) {
    return { race: ref.id, me: i, names: names.slice(), diff: ref.diff, glyph: ref.glyph, blanks: D[ref.diff].blanks,
      puzzle: { givens: ref.puzzle.givens.slice(), board: ref.puzzle.board.slice(), tray: ref.puzzle.tray.slice() },
      mine: ref.players[i].status, standings: standings() };
  }
  function pushAll() {
    seatIds.forEach((id, i) => { if (i === 0) applyView(viewFor(0)); else room.push(id, 'view', viewFor(i)); });
  }
  function logAll(m) { if (G && G.log) G.log.add(m); room.push('*', 'log', m); }

  /** A board a player sent: 49 distinct numbers in 0..49 (0 = empty) that keeps every given and hinted block. */
  function boardOk(p, b) {
    if (!Array.isArray(b) || b.length !== 49) return null;
    b = b.map((x) => Math.floor(Number(x)) || 0);
    const seen = new Set();
    for (let i = 0; i < 49; i++) {
      const v = b[i];
      if (v < 0 || v > 49) return null;
      if (v) { if (seen.has(v)) return null; seen.add(v); }
      if (ref.givens[i] && v !== ref.solution[i]) return null;
    }
    for (const i of p.hinted) if (b[i] !== ref.solution[i]) return null;
    return b;
  }

  function refReport(i, ev) {
    if (!ref || ref.ended || !ev || ev.race !== ref.id) return;
    const p = ref.players[i];
    if (!p || p.status !== 'playing') return;
    if (ev.type === 'progress') {
      p.ok = DP.clamp(Math.floor(Number(ev.ok) || 0), 0, 16);
      p.placed = DP.clamp(Math.floor(Number(ev.placed) || 0), 0, 49);
    } else if (ev.type === 'hint') {
      const b = boardOk(p, ev.board);
      let ans = { race: ref.id, seq: ev.seq, idx: null, value: null, hintsLeft: p.hintsLeft };
      if (b && p.hintsLeft > 0) {
        const givens = ref.givens.slice();
        for (const k of p.hinted) givens[k] = true;
        const st = { solution: ref.solution, givens, board: b, tray: [], hintsLeft: p.hintsLeft, hintsUsed: 0, moves: 0 };
        for (let v = 1; v <= 49; v++) if (!b.includes(v)) st.tray.push(v);
        const r = E.hint(st);
        if (r) {
          p.hintsLeft--; p.hinted.push(r.idx); p.penalty += E.HINT_PENALTY;
          ans = { race: ref.id, seq: ev.seq, idx: r.idx, value: r.value, hintsLeft: p.hintsLeft };
          if (i !== 0) logAll(names[i] + ' used a hint.');
        }
      }
      if (i === 0) setTimeout(() => applyHint(ans), 0); else room.push(seatIds[i], 'hint', ans);
      return;
    } else if (ev.type === 'solved') {
      const b = boardOk(p, ev.board);
      if (!b || !E.isMagic(b)) return; // not a real magic square: ignore
      p.status = 'solved'; p.ok = 16; p.placed = D[ref.diff].blanks; p.ms = Date.now() - ref.t0; p.endAt = Date.now();
      logAll(names[i] + ' solved the square in ' + fmt(p.ms / 1000) + '!');
    } else if (ev.type === 'fail') {
      p.ok = DP.clamp(Math.floor(Number(ev.ok) || 0), 0, 16);
      p.placed = DP.clamp(Math.floor(Number(ev.placed) || 0), 0, 49);
      p.status = 'failed'; p.endAt = Date.now();
      if (i !== 0) logAll(names[i] + ' is out.');
    } else return;
    pushAll();
    checkEnd();
  }

  function refTick() {
    if (!ref || ref.ended) return;
    const now = Date.now();
    let changed = false;
    ref.players.forEach((p, i) => {
      if (p.status !== 'playing' || i === 0) return; // the host's own clock runs on this device
      const limit = (D[ref.diff].minutes * 60 - p.penalty + SLACK) * 1000;
      if (now - ref.t0 > limit) { p.status = 'failed'; p.endAt = now; changed = true; logAll(names[i] + ' ran out of time.'); return; }
      if (room.isOnline(seatIds[i])) { p.offSince = 0; return; }
      if (!p.offSince) p.offSince = now;
      else if (now - p.offSince > 20000) { p.status = 'dropped'; p.endAt = now; changed = true; logAll(names[i] + ' disconnected and is out.'); }
    });
    if (changed) { pushAll(); checkEnd(); }
  }

  function checkEnd() {
    if (ref.ended || ref.players.some((p) => p.status === 'playing')) return;
    ref.ended = true; clearInterval(ref.tick);
    const order = ref.players.map((p, i) => i).sort((a, b) => {
      const A = ref.players[a], B = ref.players[b];
      const sa = A.status === 'solved', sb = B.status === 'solved';
      if (sa !== sb) return sa ? -1 : 1;
      if (sa) return A.ms - B.ms;
      if (A.ok !== B.ok) return B.ok - A.ok;
      if (A.placed !== B.placed) return B.placed - A.placed;
      return B.endAt - A.endAt;
    });
    const ranking = order.map((i) => {
      const p = ref.players[i];
      return { seat: i, name: names[i], status: p.status, ok: p.ok, placed: p.placed, ms: p.ms, hints: p.hinted.length };
    });
    // The race is over, so the answer may now be shown to everyone.
    const res = { race: ref.id, ranking, solution: ref.solution.slice(), blanks: D[ref.diff].blanks };
    room.push('*', 'result', res);
    showNetResult(res);
  }

  // ---------- result on every device ----------
  function showNetResult(res) {
    if (!res || res.race !== curRace || !G) return;
    G.over = true; clearInterval(G.tick); G.hintWait = 0;
    document.removeEventListener('keydown', onKey);
    document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove()); // e.g. an open "Give up?" dialog
    const rank = res.ranking.findIndex((r) => r.seat === me);
    const mine = res.ranking[rank];
    if (mine && mine.status !== 'solved' && Array.isArray(res.solution)) {
      for (let i = 0; i < 49; i++) G.st.board[i] = res.solution[i];
      G.st.tray = []; G.reveal = true; G.sel = null;
      G.log.add('One valid answer is revealed in red.');
    }
    if (raceView) raceView.standings.forEach((s, i) => { const r = res.ranking.find((x) => x.seat === i); if (r) { s.status = r.status; s.ok = r.ok; s.placed = r.placed; s.ms = r.ms; } });
    render(); renderStandings();
    const anySolved = res.ranking.some((r) => r.status === 'solved');
    const line = (r) => '<li><b>' + DP.esc(r.name) + '</b>' + (r.seat === me ? ' (you)' : '') + ': ' +
      (r.status === 'solved' ? 'solved in ' + fmt(r.ms / 1000) : r.ok + '/16 lines, ' + r.placed + '/' + res.blanks + ' placed' +
        (r.status === 'dropped' ? ' (disconnected)' : '')) + (r.hints ? ', ' + r.hints + ' hint' + (r.hints > 1 ? 's' : '') : '') + '</li>';
    const head = rank === 0 ? (anySolved ? 'You won the race!' : 'Nobody solved it, but you got closest. You win!')
      : 'You finished #' + (rank + 1) + ' of ' + res.ranking.length + '.';
    G.log.add('Race over. ' + head);
    DP.showResult({ win: rank === 0, title: rank === 0 ? 'Race won' : 'Rank #' + (rank + 1),
      html: '<p>' + DP.esc(head) + '</p><ol class="ms-rank">' + res.ranking.map(line).join('') + '</ol>', onAgain: netAgain });
  }
  function netAgain() {
    if (room.role === 'host') start(true);
    else DP.toast('Waiting for the host to start the next race…');
  }

  // ---------- client ----------
  function netClient() {
    DP.clear(app.main);
    app.main.appendChild(h('div', { class: 'dp-card dp-stack ms-setup' },
      h('p', null, 'Every row, column and diagonal must total ', h('strong', null, '175'), '.'),
      h('p', { class: 'dp-muted' }, 'Connected. Waiting for host ' + room.hostName + ' to pick the trial and start the race…')));
    room.on('view', (v) => applyView(v));
    room.on('log', (m) => { if (G && G.log) G.log.add(m); });
    room.on('hint', (r) => applyHint(r));
    room.on('result', (r) => showNetResult(r));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-magic-square-49', min: 2, max: 8 });
    if (!r) return start();                 // unchanged single-device game
    room = r;
    if (room.role === 'host') {
      room.on('race', (fromId, ev) => { const i = seatIds.indexOf(fromId); if (i > 0) refReport(i, ev); });
      room.onPeer(() => { if (ref && !ref.ended) pushAll(); }); // refresh the online markers
      start(true);
    } else netClient();
  })();

})();
