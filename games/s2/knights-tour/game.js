(function () {
  'use strict';
  const { h } = DP;
  const E = window.KnightsTourEngine;
  const ID = 's2-knights-tour';

  const RULES = `
<p><strong>Goal:</strong> you found the secret room. Move a chess knight so it lands on <strong>every square of the board exactly once</strong>. Do it on three boards in a row: <strong>6×6, 7×7 and 8×8</strong>.</p>
<h3>Setup</h3>
<ul>
  <li>You enter the Hidden Stage holding <strong>4 Pieces</strong>.</li>
  <li>Each board starts with the knight ♞ already placed on a random start square (outlined in green). Every start square is checked so a full tour from it really exists.</li>
</ul>
<h3>Moving</h3>
<ul>
  <li>The knight moves like in chess: an L shape, two squares one way and one square sideways.</li>
  <li>You may never land on a square you already visited. Visited squares show the move number.</li>
  <li>Legal moves are marked with gold dots. Tap one to move there.</li>
  <li>If the knight has no legal move but empty squares remain, you are at a <strong>dead end</strong>. Use Undo or Restart to back up.</li>
</ul>
<h3>Stages and time</h3>
<ul>
  <li>Stage 1: 6×6 board, 3 minutes. Stage 2: 7×7 board, 5 minutes. Stage 3: 8×8 board, 7 minutes.</li>
  <li>A stage is cleared once all squares are visited. The next stage starts right after.</li>
</ul>
<h3>Reward and penalty</h3>
<ul>
  <li><strong>Clear all three stages:</strong> win <strong>10 Pieces</strong>. That is a win.</li>
  <li><strong>Run out of time on any stage, or give up:</strong> you forfeit every Piece except one. That is a loss.</li>
</ul>
<h3>House rules</h3>
<ul>
  <li>The show gave no time limit or start square on screen, so the time limits and random start squares above are house rules.</li>
  <li>Undo and Restart are free and unlimited. Only the clock limits you.</li>
  <li><strong>Hint</strong> costs ${E.HINT_COST} seconds. If your path can still be finished, it highlights a good next square. If not, it backs you up to the last point where a full tour is still possible.</li>
  <li><strong>Practice mode</strong> lets you pick a single board with no clock and free hints. Nothing is at stake.</li>
</ul>
<h3>Tip</h3>
<p>Warnsdorff's rule: go to the square that has the <em>fewest</em> onward moves. Clear the edges and corners first and keep the open middle for the end.</p>
<h3>Controls</h3>
<p>Tap or click a gold-dotted square. On a keyboard, keys <kbd>1</kbd> to <kbd>8</kbd> pick the numbered legal moves. <kbd>U</kbd> or <kbd>Backspace</kbd> undoes, <kbd>H</kbd> asks for a hint, <kbd>R</kbd> restarts the stage.</p>`;

  const app = DP.mount({ id: ID, rules: RULES });

  let token = 0;
  let over = false;
  let mode, s, stageIdx, timeLeft, timerId, log, hintSq, startedAt, totalHints;
  const els = {};
  // ---- network race state ----
  let room = null;        // DPNet room (mode === 'race')
  let me = 0;             // seat index shown on this device
  let seatIds = [];       // host: DPNet player id per seat
  let names = [];
  let raceView = null;    // latest view of the race for this device (host builds its own)
  let curRace = null;     // race id this device is currently playing
  let waitNext = false;   // cleared a stage, waiting for the host to unlock the next board
  let lastSent = -1;      // last path length reported to the host
  let ref = null;         // host only: referee state
  const timed = () => mode === 'challenge' || mode === 'race';

  function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }

  function intro() {
    token++; stopTimer();
    DP.clear(app.main);
    const sizeBtns = [6, 7, 8].map((n) => h('button', { class: 'dp-btn', onclick: () => startPractice(n) }, n + '×' + n));
    app.main.appendChild(h('div', { class: 'dp-stack kt-intro' },
      h('div', { class: 'dp-card dp-stack' },
        h('div', { style: { fontSize: '44px', textAlign: 'center' } }, '♞'),
        h('p', null, 'Move the knight onto every square exactly once. Clear a 6×6, a 7×7 and an 8×8 board against the clock to win ',
          h('strong', null, '10 Pieces'), '. If you fail, you keep only one of your Pieces.'),
        h('button', { class: 'dp-btn primary', onclick: startChallenge }, 'Enter the Hidden Stage')),
      h('div', { class: 'dp-card dp-stack' },
        h('strong', null, 'Practice'),
        h('span', { class: 'dp-muted dp-small' }, 'One board, no clock, free hints.'),
        h('div', { class: 'kt-actions' }, sizeBtns))));
  }

  function buildLayout() {
    DP.clear(app.main);
    els.status = h('div', { class: 'dp-status dp-row' });
    els.board = h('div', { class: 'kt-board', role: 'grid' });
    els.msg = h('div', { class: 'dp-muted dp-small kt-help' });
    els.undo = h('button', { class: 'dp-btn', onclick: doUndo }, '↶ Undo');
    els.reset = h('button', { class: 'dp-btn', onclick: doReset }, '⟲ Restart');
    els.hint = h('button', { class: 'dp-btn', onclick: doHint }, '💡 Hint');
    els.quit = h('button', { class: 'dp-btn ghost', onclick: doQuit }, timed() ? 'Give up' : 'Exit');
    const wrap = h('div', { class: 'dp-stack' }, els.status, els.board, els.msg,
      h('div', { class: 'kt-actions' }, els.undo, els.reset, els.hint, els.quit));
    if (mode === 'race') { els.standings = h('div', { class: 'dp-card kt-standings' }); wrap.insertBefore(els.standings, els.board); }
    app.main.appendChild(wrap);
    log = DP.log(wrap);
  }

  function startChallenge() {
    token++; stopTimer();
    mode = 'challenge'; stageIdx = 0; totalHints = 0;
    buildLayout();
    log.add('You slip into the secret room holding 4 Pieces.');
    beginStage();
  }

  function startPractice(n) {
    token++; stopTimer();
    mode = 'practice'; totalHints = 0;
    stageIdx = E.STAGES.findIndex((st) => st.n === n);
    buildLayout();
    log.add('Practice on a ' + n + '×' + n + ' board. No clock.');
    beginStage();
  }

  function beginStage() {
    s = mode === 'race' ? raceStage(stageIdx) : E.createStage(stageIdx);
    over = false; waitNext = false; lastSent = -1;
    hintSq = null;
    startedAt = Date.now();
    log.add((timed() ? 'Stage ' + (stageIdx + 1) + ': ' : '') + s.n + '×' + s.n + ' board. Knight starts on ' + E.sqName(s.n, s.start) + '.');
    if (timed()) {
      timeLeft = s.seconds;
      const my = token;
      timerId = setInterval(() => {
        if (my !== token) { stopTimer(); return; }
        timeLeft--;
        if (timeLeft <= 0) { timeLeft = 0; render(); timeUp(); return; }
        renderStatus();
      }, 1000);
    }
    render();
  }

  function fmt(sec) { const m = Math.floor(sec / 60), r = sec % 60; return m + ':' + String(r).padStart(2, '0'); }

  function renderStatus() {
    DP.clear(els.status);
    if (mode === 'race') els.status.appendChild(h('span', { class: 'dp-pill' }, 'You: ' + names[me]));
    if (timed()) {
      els.status.appendChild(h('span', { class: 'dp-pill accent' }, 'Stage ' + (stageIdx + 1) + '/3 · ' + s.n + '×' + s.n));
      els.status.appendChild(h('span', { class: 'dp-pill kt-pill-time' + (timeLeft <= 30 ? ' low' : '') }, '⏱ ' + fmt(timeLeft)));
    } else {
      els.status.appendChild(h('span', { class: 'dp-pill accent' }, 'Practice · ' + s.n + '×' + s.n));
    }
    els.status.appendChild(h('span', { class: 'dp-pill' }, '♞ ' + s.path.length + '/' + (s.n * s.n)));
  }

  function render() {
    renderStatus();
    const n = s.n;
    const order = new Map(s.path.map((sq, i) => [sq, i + 1]));
    const cur = s.path[s.path.length - 1];
    const legal = mode === 'race' && over ? [] : E.legalMoves(s);
    const stuck = E.isStuck(s);
    els.board.style.gridTemplateColumns = 'repeat(' + n + ', minmax(0, 1fr))';
    DP.clear(els.board);
    for (let sq = 0; sq < n * n; sq++) {
      const r = Math.floor(sq / n), c = sq % n;
      const li = legal.indexOf(sq);
      let cls = 'kt-cell' + ((r + c) % 2 ? ' dark' : '');
      if (order.has(sq)) cls += ' visited';
      if (sq === s.start) cls += ' startsq';
      if (sq === cur) cls += ' cur' + (stuck ? ' dead' : '');
      if (li !== -1) cls += ' legal';
      if (sq === hintSq) cls += ' hint';
      const label = E.sqName(n, sq) + (sq === cur ? ', knight' : order.has(sq) ? ', visited move ' + order.get(sq) : li !== -1 ? ', legal move ' + (li + 1) : '');
      els.board.appendChild(h('button', {
        class: cls, 'aria-label': label, tabindex: li !== -1 ? '0' : '-1',
        dataset: li !== -1 ? { k: String(li + 1) } : null,
        onclick: () => tapSquare(sq),
      }, sq === cur ? '♞' : order.has(sq) ? String(order.get(sq)) : ''));
    }
    els.undo.disabled = s.path.length <= 1;
    els.reset.disabled = s.path.length <= 1;
    if (mode === 'race' && over) { els.undo.disabled = els.reset.disabled = els.hint.disabled = els.quit.disabled = true; } else if (mode === 'race') { els.hint.disabled = els.quit.disabled = false; }
    els.hint.textContent = timed() ? '💡 Hint (−' + E.HINT_COST + 's)' : '💡 Hint';
    els.msg.textContent = stuck
      ? 'Dead end: ' + (n * n - s.path.length) + ' squares left unvisited. Undo or restart.'
      : 'Tap a gold-dotted square to move the knight.';
    if (mode === 'race') {
      if (waitNext) els.msg.textContent = 'Board cleared! Waiting for the next board…';
      const done = raceView && raceView.mine === 'done' || (E.isComplete(s) && stageIdx === E.STAGES.length - 1);
      if (over && !waitNext) els.msg.textContent = done ? 'All three boards done! Waiting for the others to finish…' : 'You are out of the race. Waiting for the others to finish…';
      if (!over && s.path.length !== lastSent) { lastSent = s.path.length; report({ type: 'move', stage: stageIdx, len: s.path.length }); }
      renderStandings();
    }
  }

  function tapSquare(sq) {
    if (!s || over || E.isComplete(s)) return;
    const cur = s.path[s.path.length - 1];
    if (sq === cur) return;
    if (s.path.length > 1 && sq === s.path[s.path.length - 2]) { doUndo(); return; }
    const ns = E.move(s, sq);
    if (!ns) { DP.toast(s.path.indexOf(sq) !== -1 ? 'Already visited.' : 'A knight cannot reach that square.'); return; }
    s = ns; hintSq = null;
    if (E.isComplete(s)) { render(); stageCleared(); return; }
    if (E.isStuck(s)) {
      log.add('Dead end at ' + E.sqName(s.n, sq) + ' after ' + s.path.length + ' squares.');
      DP.toast('Dead end! Back up with Undo.');
    }
    render();
  }

  function doUndo() {
    if (!s || over || s.path.length <= 1 || E.isComplete(s)) return;
    s = E.undo(s); hintSq = null; render();
  }
  function doReset() {
    if (!s || over || s.path.length <= 1 || E.isComplete(s)) return;
    s = E.reset(s); hintSq = null;
    log.add('Restarted the board from ' + E.sqName(s.n, s.start) + '.');
    render();
  }

  function doHint() {
    if (!s || over || E.isComplete(s)) return;
    if (timed()) {
      if (timeLeft <= E.HINT_COST) { DP.toast('Not enough time left for a hint.'); return; }
      timeLeft -= E.HINT_COST;
    }
    totalHints++;
    const res = E.hint(s);
    if (res.type === 'move') {
      hintSq = res.sq;
      log.add('Hint: try ' + E.sqName(s.n, res.sq) + '.');
    } else {
      const removed = s.path.length - res.keep;
      while (s.path.length > res.keep) s = E.undo(s);
      hintSq = res.solution[s.path.length];
      log.add('Hint: that path could not be finished. Backed up ' + removed + ' move' + (removed === 1 ? '' : 's') + '; try ' + E.sqName(s.n, hintSq) + '.');
      DP.toast('Backed up ' + removed + ' move' + (removed === 1 ? '' : 's') + '.');
    }
    render();
  }

  async function stageCleared() {
    const my = token;
    stopTimer(); over = true;
    const secs = Math.round((Date.now() - startedAt) / 1000);
    log.add('Board cleared: all ' + (s.n * s.n) + ' squares in ' + fmt(secs) + '.');
    if (mode === 'race') {
      report({ type: 'clear', stage: stageIdx, path: s.path.slice() });
      if (stageIdx + 1 >= E.STAGES.length) { log.add('All three boards conquered!'); render(); return; }
      waitNext = true; render();
      DP.toast('Stage ' + (stageIdx + 1) + ' cleared!');
      await DP.sleep(1400);
      if (my !== token) return;
      tryAdvance();
      return;
    }
    if (mode === 'practice') {
      await DP.sleep(600);
      if (my !== token) return;
      DP.showResult({ win: true, title: 'Tour complete', text: 'You toured the ' + s.n + '×' + s.n + ' board in ' + fmt(secs) + ' with ' + totalHints + ' hint' + (totalHints === 1 ? '' : 's') + '.', onAgain: () => startPractice(s.n) });
      return;
    }
    els.msg.textContent = 'Stage ' + (stageIdx + 1) + ' cleared!';
    DP.toast('Stage ' + (stageIdx + 1) + ' cleared!');
    await DP.sleep(1400);
    if (my !== token) return;
    if (stageIdx + 1 < E.STAGES.length) {
      stageIdx++;
      beginStage();
    } else {
      log.add('All three boards conquered. +10 Pieces.');
      DP.showResult({ win: true, title: 'Hidden Stage cleared', text: 'You completed the 6×6, 7×7 and 8×8 tours and won 10 Pieces (now holding 14). Hints used: ' + totalHints + '.', onAgain: startChallenge });
    }
  }

  function timeUp() {
    stopTimer(); over = true;
    token++;
    const left = s.n * s.n - s.path.length;
    log.add('Time is up on stage ' + (stageIdx + 1) + ' with ' + left + ' squares left.');
    if (mode === 'race') { report({ type: 'fail', stage: stageIdx, len: s.path.length }); render(); return; }
    failResult('Time is up on the ' + s.n + '×' + s.n + ' board with ' + left + ' squares unvisited.');
  }

  function failResult(why) {
    over = true;
    DP.showResult({ win: false, title: 'Hidden Stage failed', text: why + ' You forfeit all your Pieces except one (4 → 1).', onAgain: startChallenge });
  }

  async function doQuit() {
    if (mode === 'practice') { intro(); return; }
    if (mode === 'race') {
      if (over || waitNext) return;
      const my = token;
      const ok = await DP.confirm('Give up?', '<p>You drop out of the race and are ranked by how far you got.</p>');
      if (!ok || my !== token || over || !timerId) return;
      stopTimer(); token++; over = true;
      log.add('You gave up on stage ' + (stageIdx + 1) + '.');
      report({ type: 'fail', stage: stageIdx, len: s.path.length });
      render();
      return;
    }
    const ok = await DP.confirm('Give up?', '<p>Giving up counts as failing: you keep only one Piece.</p>');
    if (!ok || mode !== 'challenge' || !timerId) return;
    stopTimer(); token++; over = true;
    log.add('You gave up on stage ' + (stageIdx + 1) + '.');
    failResult('You gave up on stage ' + (stageIdx + 1) + '.');
  }

  document.addEventListener('keydown', (e) => {
    if (!s || !els.board || !els.board.isConnected || document.querySelector('.dp-modal-backdrop')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[1-8]$/.test(e.key)) {
      const legal = E.legalMoves(s); const i = Number(e.key) - 1;
      if (legal[i] != null) { e.preventDefault(); tapSquare(legal[i]); }
    } else if (e.key === 'u' || e.key === 'U' || e.key === 'Backspace') { e.preventDefault(); doUndo(); }
    else if (e.key === 'h' || e.key === 'H') { e.preventDefault(); doHint(); }
    else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); doReset(); }
  });

  // ======================= Network race =======================
  // Every player tours the same three boards at the same time, each on their own device with their own
  // clock. The host is the referee: it picks the start squares, unlocks the next board only after it has
  // checked the reported tour, times out stalled or disconnected players, ranks everyone and pushes results.

  /** Board for stage i of the current race. The solution is solved locally; it is only a hint fallback. */
  function raceStage(i) {
    const st = E.STAGES[i], start = raceView.starts[i];
    return { stage: i, n: st.n, seconds: st.seconds, start, path: [start], solution: E.solve(st.n, start) || [start], hints: 0, undos: 0 };
  }

  /** Report this device's progress to the referee (host calls it directly). */
  function report(ev) {
    ev = Object.assign({ race: curRace }, ev);
    if (room.role === 'host') refReport(0, ev); else room.send('race', ev);
  }

  function tryAdvance() {
    if (mode !== 'race' || !waitNext || !raceView || raceView.race !== curRace) return;
    if (raceView.starts.length > stageIdx + 1) { stageIdx++; beginStage(); }
  }

  /** Apply a view (host: built locally; client: pushed). Starts a new race when the race id changes. */
  function applyView(v) {
    raceView = v; names = v.names; me = v.me;
    if (v.race !== curRace) {
      token++; stopTimer();
      curRace = v.race; mode = 'race'; totalHints = 0;
      if (room.role === 'client') document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove()); // old result dialog
      buildLayout();
      log.add('Race: ' + v.names.length + ' players over the 6×6, 7×7 and 8×8 boards. Same start squares for everyone.');
      stageIdx = v.starts.length - 1;
      if (v.mine === 'playing') beginStage();
      else { s = raceStage(stageIdx); over = true; render(); }
      return;
    }
    if (waitNext) tryAdvance();
    if (els.standings && els.standings.isConnected) renderStandings();
  }

  function renderStandings() {
    if (!els.standings || !raceView) return;
    DP.clear(els.standings);
    els.standings.appendChild(h('strong', { class: 'dp-small' }, 'Race standings'));
    raceView.standings.forEach((p, i) => {
      let txt;
      if (p.status === 'done') txt = '✓ All 3 boards · ' + fmt(Math.round(p.ms / 1000));
      else if (p.status === 'failed') txt = '✗ Out on stage ' + (p.stage + 1) + ' (' + p.len + '/' + (p.n * p.n) + ')';
      else if (p.status === 'dropped') txt = '✗ Disconnected on stage ' + (p.stage + 1);
      else txt = 'Stage ' + (p.stage + 1) + ' · ' + p.len + '/' + (p.n * p.n);
      els.standings.appendChild(h('div', { class: 'kt-standing' + (i === me ? ' me' : '') },
        h('span', { class: 'kt-standing-name' }, p.name + (i === me ? ' (you)' : '') + (p.online === false ? ' ○' : '')),
        h('span', { class: 'dp-muted' }, txt)));
    });
  }

  // ---------- host: referee ----------
  function hostRace() {
    token++; stopTimer();
    if (ref && ref.tick) clearInterval(ref.tick);
    names = room.players.map((p) => p.name);
    seatIds = room.players.map((p) => p.id);
    const starts = E.STAGES.map((st, i) => E.createStage(i).start); // each start has a verified tour
    const now = Date.now();
    ref = {
      id: Math.random().toString(36).slice(2, 10), starts, t0: now, ended: false,
      players: seatIds.map(() => ({ stage: 0, len: 1, cleared: 0, status: 'playing', stageAt: now, ms: 0, endAt: 0, offSince: 0 })),
    };
    ref.tick = setInterval(refTick, 1000);
    pushAll();
  }

  function standings() {
    return ref.players.map((p, i) => ({ name: names[i], stage: p.stage, n: E.STAGES[p.stage].n, len: p.len, cleared: p.cleared,
      status: p.status, ms: p.ms, online: i === 0 ? true : room.isOnline(seatIds[i]) }));
  }
  /** What seat i may see: names, public progress counts, and only the boards it has unlocked. No paths, no solutions. */
  function viewFor(i) {
    const p = ref.players[i];
    return { race: ref.id, me: i, names: names.slice(), starts: ref.starts.slice(0, p.stage + 1), mine: p.status, standings: standings() };
  }
  function pushAll() {
    seatIds.forEach((id, i) => { if (i === 0) applyView(viewFor(0)); else room.push(id, 'view', viewFor(i)); });
  }

  function refReport(i, ev) {
    if (!ref || ref.ended || !ev || ev.race !== ref.id) return;
    const p = ref.players[i];
    if (!p || p.status !== 'playing' || ev.stage !== p.stage) return;
    const n = E.STAGES[p.stage].n;
    if (ev.type === 'move') {
      p.len = DP.clamp(Math.floor(Number(ev.len) || 1), 1, n * n);
    } else if (ev.type === 'clear') {
      const path = Array.isArray(ev.path) ? ev.path.map(Number) : [];
      if (path[0] !== ref.starts[p.stage] || !E.validTour(n, path)) return; // not a real tour: ignore
      p.cleared = p.stage + 1; p.len = n * n;
      if (p.cleared >= E.STAGES.length) { p.status = 'done'; p.ms = Date.now() - ref.t0; p.endAt = Date.now(); }
      else { p.stage++; p.len = 1; p.stageAt = Date.now(); }
      if (i !== 0) logAll(names[i] + (p.status === 'done' ? ' finished all three boards!' : ' cleared stage ' + p.cleared + '.'));
    } else if (ev.type === 'fail') {
      p.len = DP.clamp(Math.floor(Number(ev.len) || 1), 1, n * n);
      p.status = 'failed'; p.endAt = Date.now();
      if (i !== 0) logAll(names[i] + ' is out on stage ' + (p.stage + 1) + '.');
    } else return;
    pushAll();
    checkEnd();
  }
  function logAll(m) { if (log) log.add(m); room.push('*', 'log', m); }

  function refTick() {
    if (!ref || ref.ended) return;
    const now = Date.now();
    let changed = false;
    ref.players.forEach((p, i) => {
      if (p.status !== 'playing') return;
      // Clock is enforced by the referee too (stage time + transition + network slack).
      if (i !== 0 && now > p.stageAt + (E.STAGES[p.stage].seconds + 12) * 1000) { p.status = 'failed'; p.endAt = now; changed = true; logAll(names[i] + ' ran out of time.'); return; }
      if (i === 0) return;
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
      if (A.cleared !== B.cleared) return B.cleared - A.cleared;
      if (A.status === 'done' && B.status === 'done') return A.ms - B.ms;
      if (A.len !== B.len) return B.len - A.len;
      return B.endAt - A.endAt; // lasted longer
    });
    const ranking = order.map((i) => {
      const p = ref.players[i];
      return { seat: i, name: names[i], status: p.status, cleared: p.cleared, stage: p.stage, len: p.len, n: E.STAGES[p.stage].n, ms: p.ms };
    });
    const res = { race: ref.id, ranking };
    room.push('*', 'result', res);
    showNetResult(res);
  }

  // ---------- result on every device ----------
  function showNetResult(res) {
    if (!res || res.race !== curRace) return;
    token++; stopTimer(); over = true;
    const rank = res.ranking.findIndex((r) => r.seat === me);
    const line = (r) => '<li><b>' + DP.esc(r.name) + '</b>' + (r.seat === me ? ' (you)' : '') + ': ' +
      (r.status === 'done' ? 'all 3 boards in ' + fmt(Math.round(r.ms / 1000)) :
        r.cleared + ' board' + (r.cleared === 1 ? '' : 's') + ' cleared, ' + r.len + '/' + (r.n * r.n) + ' on stage ' + (r.stage + 1) + (r.status === 'dropped' ? ' (disconnected)' : '')) + '</li>';
    const mine = res.ranking[rank];
    const head = rank === 0 ? 'You won the race!' : 'You finished #' + (rank + 1) + ' of ' + res.ranking.length + '.';
    const extra = mine && mine.status === 'done' ? ' You cleared all three boards.' : '';
    log.add('Race over. ' + head);
    DP.showResult({ win: rank === 0, title: rank === 0 ? 'Race won' : 'Rank #' + (rank + 1), html: '<p>' + DP.esc(head + extra) + '</p><ol class="kt-rank">' + res.ranking.map(line).join('') + '</ol>', onAgain: netAgain });
  }
  function netAgain() {
    if (room.role === 'host') hostRace();
    else DP.toast('Waiting for the host to start the next race…');
  }

  // ---------- client ----------
  function netClient() {
    mode = 'race';
    DP.clear(app.main);
    app.main.appendChild(h('div', { class: 'dp-card dp-stack kt-intro' },
      h('div', { style: { fontSize: '44px', textAlign: 'center' } }, '♞'),
      h('p', { class: 'dp-muted' }, 'Connected. Waiting for ' + room.hostName + ' to start the race…')));
    room.on('view', (v) => applyView(v));
    room.on('log', (m) => { if (log) log.add(m); });
    room.on('result', (r) => showNetResult(r));
  }

  (async () => {
    const r = await DPNet.setup({ id: ID, min: 2, max: 8 });
    if (!r) return intro();                 // unchanged single-device game
    room = r;
    if (room.role === 'host') {
      room.on('race', (fromId, ev) => { const i = seatIds.indexOf(fromId); if (i > 0) refReport(i, ev); });
      room.onPeer(() => { if (ref && !ref.ended) pushAll(); }); // refresh the online markers
      hostRace();
    } else netClient();
  })();
})();
