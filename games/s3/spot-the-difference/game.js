(function () {
  'use strict';
  const { h } = DP;
  const E = window.SpotDiffEngine;

  const RULES = `
<p><strong>Goal:</strong> Memorise a picture, then find what changed. After 3 rounds the player with the <em>lowest total</em> is exiled. Avoid last place to win.</p>
<h3>Setup</h3>
<ul>
  <li>5 players: You and 4 bots. In a network game, friends take the bot seats and everyone plays the same pictures at the same time on their own device.</li>
  <li>Each picture is a 6 × 5 board of coloured shapes (faint grid lines show the squares). Pictures get busier each round: 15, 18, then 21 shapes.</li>
</ul>
<h3>Each round</h3>
<ol>
  <li><strong>Study</strong> (40 s): the original picture is shown. Tap <em>I'm ready</em> to stop early.</li>
  <li><strong>Swap:</strong> the original is hidden and a copy with exactly <strong>5 changes</strong> appears. You can't look at the original again.</li>
  <li><strong>Mark</strong> (60 s): tap up to <strong>5 squares</strong> to put an ✕ on them. Tap a marked square again to remove the ✕. Press <em>Submit</em>, or the marks are locked in automatically when time runs out.</li>
  <li><strong>Reveal:</strong> every ✕ on a changed square scores 1 point (0 – 5 per round). Bots mark in secret at the same time, and their scores appear only at the reveal.</li>
</ol>
<h3>Kinds of change</h3>
<ul>
  <li>A shape changes <strong>colour</strong> or <strong>form</strong> (e.g. star → heart).</li>
  <li>A shape gets <strong>bigger or smaller</strong>, or switches between <strong>solid and hollow</strong>.</li>
  <li>A shape <strong>disappears</strong>, or a new one is <strong>added</strong> to an empty square.</li>
  <li>Each change is in a different square.</li>
</ul>
<h3>End and tiebreak</h3>
<ul>
  <li>After round 3, the lowest total is exiled, and the highest total is safe in first place.</li>
  <li>If several players tie for last, only they play a sudden-death tiebreak picture, and the lowest score is exiled. If they are still tied, the players tied for lowest play again.</li>
</ul>
<h3>House rules</h3>
<ul>
  <li>The show gave 2 minutes to study one large illustration. Here you get 40 seconds on a smaller shape board, and the marking step has a 60-second limit.</li>
  <li>An ✕ counts if it is in the same grid square as a change, so there's no pixel hunting.</li>
  <li>A wrong ✕ costs nothing, so always use all 5.</li>
  <li>If ${E.MAX_TIEBREAKS} tiebreak pictures in a row still end tied, a coin flip decides who is exiled.</li>
</ul>
<h3>Controls</h3>
<ul><li>Tap or click squares. On a keyboard, use the arrow keys to move between squares and Enter or Space to toggle an ✕.</li></ul>`;

  const app = DP.mount({ id: 's3-spot-the-difference', rules: RULES });

  const FILL = { red: '#e0303f', blue: '#2f7de1', green: '#22a05a', yellow: '#f0b429', purple: '#8e5bd8', black: '#2b2b33' };
  const CW = 100;

  function shapeSvg(o) {
    const cx = (o.cell % E.COLS) * CW + CW / 2, cy = Math.floor(o.cell / E.COLS) * CW + CW / 2;
    const R = o.size === 'L' ? 38 : 23;
    const col = FILL[o.color];
    const paint = o.filled ? `fill="${col}" stroke="${col}" stroke-width="2"` : `fill="none" stroke="${col}" stroke-width="${o.size === 'L' ? 7 : 5}"`;
    const pts = (arr) => arr.map(([x, y]) => (cx + x).toFixed(1) + ',' + (cy + y).toFixed(1)).join(' ');
    const poly = (arr) => `<polygon points="${pts(arr)}" ${paint} stroke-linejoin="round"/>`;
    const r = o.filled ? R : R - 3;
    switch (o.shape) {
      case 'circle': return `<circle cx="${cx}" cy="${cy}" r="${r * 0.9}" ${paint}/>`;
      case 'square': { const s = r * 1.5; return `<rect x="${cx - s / 2}" y="${cy - s / 2}" width="${s}" height="${s}" rx="4" ${paint}/>`; }
      case 'triangle': return poly([[0, -r], [r * 0.95, r * 0.75], [-r * 0.95, r * 0.75]]);
      case 'diamond': return poly([[0, -r], [r * 0.7, 0], [0, r], [-r * 0.7, 0]]);
      case 'hexagon': return poly(Array.from({ length: 6 }, (_, i) => [r * 0.95 * Math.cos(Math.PI / 3 * i), r * 0.95 * Math.sin(Math.PI / 3 * i)]));
      case 'star': return poly(Array.from({ length: 10 }, (_, i) => { const rr = i % 2 ? r * 0.45 : r; const a = -Math.PI / 2 + i * Math.PI / 5; return [rr * Math.cos(a), rr * Math.sin(a)]; }));
      case 'plus': { const w = r * 0.36; return poly([[-w, -r], [w, -r], [w, -w], [r, -w], [r, w], [w, w], [w, r], [-w, r], [-w, w], [-r, w], [-r, -w], [-w, -w]]); }
      case 'heart': return `<path d="M${cx},${cy + r * 0.85} C${cx - r * 1.5},${cy - r * 0.1} ${cx - r * 0.6},${cy - r * 1.15} ${cx},${cy - r * 0.4} C${cx + r * 0.6},${cy - r * 1.15} ${cx + r * 1.5},${cy - r * 0.1} ${cx},${cy + r * 0.85} Z" ${paint} stroke-linejoin="round"/>`;
      case 'moon': return `<path d="M${cx + r * 0.2},${cy - r} A${r},${r} 0 1 0 ${cx + r * 0.2},${cy + r} A${r * 0.75},${r} 0 1 1 ${cx + r * 0.2},${cy - r} Z" ${paint} stroke-linejoin="round"/>`;
      default: return '';
    }
  }

  /** overlays: [{cell, kind:'hit'|'wrong'|'missed'}] drawn on top (reveal only). */
  function pictureSvg(scene, overlays) {
    let s = `<svg viewBox="0 0 ${E.COLS * CW} ${E.ROWS * CW}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">`;
    s += `<rect width="100%" height="100%" fill="#f6f0e2"/>`;
    for (let c = 1; c < E.COLS; c++) s += `<line x1="${c * CW}" y1="0" x2="${c * CW}" y2="${E.ROWS * CW}" stroke="#d9cfb8" stroke-width="1.5"/>`;
    for (let r = 1; r < E.ROWS; r++) s += `<line x1="0" y1="${r * CW}" x2="${E.COLS * CW}" y2="${r * CW}" stroke="#d9cfb8" stroke-width="1.5"/>`;
    scene.forEach((o) => { if (o) s += shapeSvg(o); });
    (overlays || []).forEach((ov) => {
      const x = (ov.cell % E.COLS) * CW, y = Math.floor(ov.cell / E.COLS) * CW;
      if (ov.kind === 'hit') s += `<rect x="${x + 4}" y="${y + 4}" width="${CW - 8}" height="${CW - 8}" rx="10" fill="none" stroke="#1f8f57" stroke-width="7"/><text x="${x + CW - 14}" y="${y + 28}" font-size="26" text-anchor="middle" fill="#1f8f57" font-weight="900">✓</text>`;
      else if (ov.kind === 'missed') s += `<rect x="${x + 5}" y="${y + 5}" width="${CW - 10}" height="${CW - 10}" rx="10" fill="none" stroke="#c98a00" stroke-width="5" stroke-dasharray="10 7"/>`;
      else if (ov.kind === 'wrong') s += `<g stroke="#c62828" stroke-width="8" stroke-linecap="round" opacity=".85"><line x1="${x + 26}" y1="${y + 26}" x2="${x + 74}" y2="${y + 74}"/><line x1="${x + 74}" y1="${y + 26}" x2="${x + 26}" y2="${y + 74}"/></g>`;
    });
    return s + '</svg>';
  }

  let gen = 0;
  let st, ui, log, timer;

  // ---------- Network play state ----------
  const SEATS = 5;
  let mode = 'local';      // 'local' | 'net'
  let room = null;         // DPNet room when mode === 'net'
  let seatIds = [];        // net host: DPNet player id per seat ('host' = this device), null = bot
  let me = 0;              // seat index of the person looking at this screen
  let phaseFinish = null;  // ends the running study/mark phase early (client: host withdrew the ask)
  const isNetHost = () => mode === 'net' && room && room.role === 'host';
  const remote = (i) => isNetHost() && !!seatIds[i] && seatIds[i] !== 'host';
  const youTag = (i) => (mode === 'net' && i === me ? ' (you)' : '');

  function stopTimer() { if (timer) { timer.stop(); timer = null; } }

  function buildUI() {
    stopTimer();
    DP.clear(app.main);
    ui = {};
    ui.status = h('div', { class: 'dp-status' });
    ui.scores = h('div', { class: 'sd-scores' });
    ui.hint = h('div', { class: 'sd-hint' });
    ui.wrap = h('div', { class: 'sd-wrap' });
    ui.actions = h('div', { class: 'sd-actions' });
    ui.extra = h('div');
    const stack = h('div', { class: 'dp-stack' }, ui.status, ui.scores, ui.hint, ui.wrap, ui.actions, ui.extra);
    app.main.appendChild(stack);
    log = DP.log(stack);
    if (isNetHost()) { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  function start() {
    gen++;
    const names = ['You'].concat(DP.botNames(4));
    st = E.newGame(names, Math.random);
    buildUI();
    log.add('Five players, three pictures. The lowest total is exiled.');
    renderScores();
    loop(gen);
  }

  function setStatus(phase, timerEl) {
    DP.clear(ui.status);
    const label = st.phase === 'main' ? 'Round ' + Math.min(st.round + 1, E.ROUNDS) + '/' + E.ROUNDS : 'Tiebreak ' + (st.tiebreaks + 1);
    ui.status.appendChild(h('div', { class: 'dp-row' },
      h('span', { class: 'dp-pill accent' }, label),
      h('span', { class: 'dp-pill' }, phase)));
    ui.status.appendChild(h('div', { class: 'dp-row' },
      h('span', { class: 'dp-pill sd-you' }, youText()),
      timerEl || null));
  }

  const youText = () => (mode === 'net' ? 'You (' + st.players[me].name + '): ' : 'You: ') + E.total(st.players[me]);

  function renderScores() {
    const you = ui.status.querySelector('.sd-you');
    if (you) you.textContent = youText();
    DP.clear(ui.scores);
    E.standings(st).forEach((s, rank) => {
      const p = st.players[s.i];
      const tb = p.tiebreak.length ? ' (TB ' + p.tiebreak.join(',') + ')' : '';
      ui.scores.appendChild(h('span', { class: 'dp-pill' + (s.i === me ? ' me' : '') }, (rank + 1) + '. ' + p.name + youTag(s.i) + ' ' + s.total + tb));
    });
  }

  function setPicture(scene, mode, overlays) {
    ui.wrap.className = 'sd-wrap ' + mode;
    ui.wrap.innerHTML = pictureSvg(scene, overlays);
  }

  function veil(text) {
    ui.wrap.className = 'sd-wrap';
    DP.clear(ui.wrap);
    ui.wrap.appendChild(h('div', { class: 'sd-veil' }, text));
  }

  function actions(...btns) { DP.clear(ui.actions); btns.forEach((b) => b && ui.actions.appendChild(b)); }

  function waitButton(label, primary) {
    return new Promise((res) => ui.actions.appendChild(h('button', { class: 'dp-btn' + (primary ? ' primary' : ''), onclick: () => res(true) }, label)));
  }

  // ---------- Phases ----------
  /** round needs only { original, study }: no other part of the round is used here. */
  function study(round) {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (done) return; done = true; phaseFinish = null; stopTimer(); resolve(); };
      phaseFinish = finish;
      setPicture(round.original, 'study');
      ui.hint.textContent = 'Memorise everything: colours, sizes, solid or hollow, and empty squares.';
      timer = DP.timer(round.study, null, finish);
      setStatus('👀 Study', timer.el);
      actions(h('button', { class: 'dp-btn primary', onclick: finish }, "I'm ready"));
    });
  }

  /** round needs only { modified, markTime }. */
  function markPhase(round) {
    return new Promise((resolve) => {
      let done = false;
      const marks = [];
      setPicture(round.modified, 'mark');
      const grid = h('div', { class: 'sd-grid', role: 'grid', 'aria-label': 'Picture squares' });
      const cells = [];
      const submitBtn = h('button', { class: 'dp-btn primary', onclick: () => finish() }, 'Submit');
      const clearBtn = h('button', { class: 'dp-btn', onclick: () => { marks.length = 0; refresh(); } }, 'Clear marks');
      const refresh = () => {
        cells.forEach((b, i) => {
          const on = marks.includes(i);
          b.textContent = on ? '✕' : '';
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        ui.hint.textContent = 'Marks placed: ' + marks.length + ' / ' + E.MARKS + (marks.length === E.MARKS ? '. Tap an ✕ to move it.' : '');
        submitBtn.textContent = 'Submit (' + marks.length + '/' + E.MARKS + ')';
      };
      const toggle = (i) => {
        if (done) return;
        const k = marks.indexOf(i);
        if (k >= 0) marks.splice(k, 1);
        else if (marks.length < E.MARKS) marks.push(i);
        else { DP.toast('You have used all 5 ✕. Tap one to remove it first.'); return; }
        refresh();
      };
      for (let i = 0; i < E.CELLS; i++) {
        const b = h('button', { class: 'sd-cell', type: 'button', 'aria-label': 'Square ' + E.cellName(i), tabindex: i === 0 ? '0' : '-1', onclick: () => toggle(i) });
        b.addEventListener('keydown', (e) => {
          const r = Math.floor(i / E.COLS), c = i % E.COLS;
          let n = null;
          if (e.key === 'ArrowLeft' && c > 0) n = i - 1;
          else if (e.key === 'ArrowRight' && c < E.COLS - 1) n = i + 1;
          else if (e.key === 'ArrowUp' && r > 0) n = i - E.COLS;
          else if (e.key === 'ArrowDown' && r < E.ROWS - 1) n = i + E.COLS;
          if (n != null) { e.preventDefault(); cells[i].tabIndex = -1; cells[n].tabIndex = 0; cells[n].focus(); }
        });
        cells.push(b); grid.appendChild(b);
      }
      ui.wrap.appendChild(grid);
      const finish = () => {
        if (done) return; done = true; phaseFinish = null; stopTimer();
        cells.forEach((b) => { b.disabled = true; });
        resolve(marks.slice());
      };
      phaseFinish = finish;
      timer = DP.timer(round.markTime, null, () => { DP.toast('Time! Marks locked in.'); finish(); });
      setStatus('✕ Mark', timer.el);
      actions(clearBtn, submitBtn);
      refresh();
    });
  }

  /** Draws the reveal screen (both pictures, overlays, list of changes). Used by the host and by clients. */
  function showReveal(round, humanResult) {
    const overlays = [];
    if (humanResult) {
      humanResult.hits.forEach((c) => overlays.push({ cell: c, kind: 'hit' }));
      humanResult.wrong.forEach((c) => overlays.push({ cell: c, kind: 'wrong' }));
      humanResult.missed.forEach((c) => overlays.push({ cell: c, kind: 'missed' }));
    } else round.changes.forEach((ch) => overlays.push({ cell: ch.cell, kind: 'missed' }));
    let showing = 'modified';
    const draw = () => setPicture(showing === 'modified' ? round.modified : round.original, 'reveal', overlays);
    draw();
    setStatus('🔎 Reveal');
    ui.hint.textContent = humanResult ? 'Green = found · red ✕ = wrong · dashed = missed' : 'Dashed squares = the 5 changes';
    DP.clear(ui.extra);
    const hitSet = new Set(humanResult ? humanResult.hits : []);
    ui.extra.appendChild(h('ul', { class: 'sd-changes' }, round.changes.map((ch) =>
      h('li', { class: humanResult ? (hitSet.has(ch.cell) ? 'hit' : 'miss') : null },
        (humanResult ? (hitSet.has(ch.cell) ? '✓ ' : '· ') : '') + E.cellName(ch.cell) + ': ' + ch.desc))));
    const toggleBtn = h('button', { class: 'dp-btn', onclick: () => {
      showing = showing === 'modified' ? 'original' : 'modified';
      toggleBtn.textContent = showing === 'modified' ? 'Show original' : 'Show changed';
      draw();
    } }, 'Show original');
    actions(toggleBtn);
  }

  async function reveal(round, humanResult, active, results, my) {
    showReveal(round, humanResult);
    const net = mode === 'net';
    if (humanResult && !net) log.add('You found ' + humanResult.score + '/5.');
    for (let k = 0; k < active.length; k++) {
      const p = st.players[active[k]];
      if (p.human && !net) continue;
      await DP.sleep(650);
      if (my !== gen) return false;
      log.add(p.name + ' found ' + results[k] + '/5.');
    }
    return true;
  }

  async function botOnlyRound(round, active, my) {
    veil('Tiebreak between ' + active.map((i) => st.players[i].name).join(' and ') + '…');
    setStatus('🤖 Bots only');
    ui.hint.textContent = 'You are safe. Watching the tiebreak.';
    actions();
    DP.clear(ui.extra);
    await DP.sleep(1200);
    if (my !== gen) return null;
    return active.map((i) => E.scoreMarks(round, E.botMarks(Math.random, round, st.players[i].skill)).score);
  }

  async function loop(my) {
    while (!st.over) {
      const round = E.makeRound(Math.random, st.round);
      const active = E.activePlayers(st);
      const humanIn = active.includes(0);
      const phaseWasMain = st.phase === 'main';
      if (!phaseWasMain) log.add('Tiebreak: ' + active.map((i) => st.players[i].name).join(', ') + ' are tied for last.');
      else log.add('Round ' + (st.round + 1) + ': ' + round.original.filter(Boolean).length + ' shapes.');
      let results, humanResult = null;
      if (mode === 'net') {
        const r = await netRound(round, active, my);
        if (!r) return;
        results = r.results; humanResult = r.humanResult;
      } else if (humanIn) {
        DP.clear(ui.extra);
        await study(round);
        if (my !== gen) return;
        veil('Swapping the picture…');
        setStatus('🔀 Swap');
        actions();
        ui.hint.textContent = '';
        await DP.sleep(900);
        if (my !== gen) return;
        const marks = await markPhase(round);
        if (my !== gen) return;
        humanResult = E.scoreMarks(round, marks);
        ui.hint.textContent = 'The bots are finishing their marks…';
        actions();
        await DP.sleep(700);
        if (my !== gen) return;
        // Bots mark in secret; nothing about their marks touches the DOM until the reveal.
        results = active.map((i) => (st.players[i].human ? humanResult.score : E.scoreMarks(round, E.botMarks(Math.random, round, st.players[i].skill)).score));
      } else {
        results = await botOnlyRound(round, active, my);
        if (!results) return;
      }
      if (!(await reveal(round, humanResult, active, results, my))) return;
      E.recordRound(st, results);
      renderScores();
      if (isNetHost()) pushState();
      if (st.over) { await waitButton('See results', true); break; }
      const next = st.phase === 'tiebreak' && phaseWasMain ? 'Go to tiebreak' : (st.phase === 'tiebreak' ? 'Next tiebreak' : 'Next round');
      await waitButton(next, true);
      if (my !== gen) return;
    }
    if (my !== gen) return;
    finishGame();
  }

  function finishGame() {
    stopTimer();
    const out = st.players[st.eliminated];
    log.add(out.name + ' is exiled' + (st.coinFlip ? ' (coin flip after repeated ties).' : '.'));
    if (mode === 'net') {
      const res = { eliminated: st.eliminated, standings: E.standings(st).map((s) => ({ i: s.i, name: s.name, total: s.total })) };
      room.push('*', 'result', res);
      return showNetResult(res);
    }
    const top = E.standings(st)[0];
    const topTied = E.standings(st).filter((s) => s.total === top.total).length > 1;
    const youOut = st.eliminated === 0;
    const lines = E.standings(st).map((s, r) => (r + 1) + '. ' + s.name + ': ' + s.total + (s.i === st.eliminated ? ' (exiled)' : ''));
    let title;
    if (youOut) title = 'Exiled';
    else if (top.i === 0 && !topTied) title = 'Top of the board!';
    else title = 'You survived';
    const html = '<p>' + DP.esc(youOut ? 'You finished last and are exiled.' : out.name + ' is exiled. You stay in the game.') + '</p><p>' +
      lines.map(DP.esc).join('<br>') + '</p>';
    DP.showResult({ win: !youOut, title, html, onAgain: start });
  }

  // ---------- Network play: host ----------
  function newNetGame() {
    gen++;
    mode = 'net'; me = 0;
    room.cancelAsks();
    const humans = room.players.slice(0, SEATS);
    seatIds = humans.map((p) => p.id);
    const names = humans.map((p) => p.name).concat(DP.botNames(SEATS - humans.length));
    while (seatIds.length < SEATS) seatIds.push(null);
    st = E.newGame(names, Math.random);
    st.players.forEach((p, i) => { p.human = !!seatIds[i]; });
    buildUI();
    const bots = SEATS - humans.length;
    log.add(humans.length + ' people' + (bots ? ' and ' + bots + ' bot' + (bots > 1 ? 's' : '') : '') + ', three pictures, everyone plays at once. The lowest total is exiled.');
    renderScores();
    pushState();
    loop(gen);
  }

  /** Public scoreboard for seat i. No pictures, marks, bot skills or RNG. */
  function stateFor(i) {
    return { me: i, players: st.players.map((p) => ({ name: p.name, scores: p.scores.slice(), tiebreak: p.tiebreak.slice() })), round: st.round, phase: st.phase, tiebreaks: st.tiebreaks };
  }
  function pushState() { seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'state', stateFor(i)); }); }
  function pushScreen(i, scr) { if (remote(i)) room.push(seatIds[i], 'screen', Object.assign({ state: stateFor(i) }, scr)); }

  /** room.ask with the bot fallback, plus a hard time limit so a stuck client can't stall the table. */
  function askSeat(i, kind, data, seconds, fallback) {
    const id = seatIds[i];
    let t;
    const guard = new Promise((res) => { t = setTimeout(() => { room.cancelAsks(id); res(fallback()); }, (seconds + 25) * 1000); });
    return Promise.race([room.ask(id, kind, data, { fallback }), guard]).finally(() => clearTimeout(t));
  }

  function cleanMarks(ans) {
    if (!Array.isArray(ans)) return null;
    const out = [];
    ans.forEach((m) => { if (Number.isInteger(m) && m >= 0 && m < E.CELLS && !out.includes(m) && out.length < E.MARKS) out.push(m); });
    return out;
  }

  /** One simultaneous round: every active human studies and marks the same picture on their own device. */
  async function netRound(round, active, my) {
    const marksBy = {};
    const waiting = new Set(active.filter((i) => st.players[i].human));
    const botMarks = (i) => E.botMarks(Math.random, round, st.players[i].skill);
    const label = (i) => st.players[i].name;
    const waitHint = () => (waiting.size ? 'Waiting for ' + [...waiting].map(label).join(', ') + '…' : 'All marks are in.');
    const watchVeil = 'Tiebreak between ' + active.map(label).join(' and ') + '…';
    const refresh = () => {
      seatIds.forEach((id, i) => {
        if (!remote(i)) return;
        if (!active.includes(i)) pushScreen(i, { kind: 'wait', veil: watchVeil, phase: '👀 Watching', hint: 'You are safe. ' + waitHint() });
        else if (!waiting.has(i)) pushScreen(i, { kind: 'wait', veil: null, phase: '✅ Submitted', hint: 'Marks locked in. ' + waitHint() });
      });
      if (!waiting.has(0)) ui.hint.textContent = (active.includes(0) ? 'Marks locked in. ' : 'You are safe. ') + waitHint();
    };
    const done = (i, marks) => { marksBy[i] = marks; waiting.delete(i); if (my === gen) refresh(); };

    const seat = async (i) => {
      if (i === 0) {
        DP.clear(ui.extra);
        await study(round);
        if (my !== gen) return;
        veil('Swapping the picture…');
        setStatus('🔀 Swap');
        actions();
        ui.hint.textContent = '';
        await DP.sleep(900);
        if (my !== gen) return;
        const marks = await markPhase(round);
        if (my !== gen) return;
        actions();
        done(0, marks);
      } else if (remote(i)) {
        // Study: the original only. Mark: the changed picture only. The list of changes is never sent before the reveal.
        const studied = await askSeat(i, 'study', { state: stateFor(i), round: { original: round.original, study: round.study } }, round.study, () => 'bot');
        if (my !== gen) return;
        let marks = null;
        if (studied !== 'bot') {
          const ans = await askSeat(i, 'mark', { state: stateFor(i), round: { modified: round.modified, markTime: round.markTime } }, round.markTime, () => botMarks(i));
          if (my !== gen) return;
          marks = cleanMarks(ans);
        }
        done(i, marks || botMarks(i));
      } else {
        marksBy[i] = botMarks(i); // bots mark in secret
      }
    };

    if (!active.includes(0)) {
      veil(watchVeil);
      setStatus('👀 Watching');
      actions();
      DP.clear(ui.extra);
    }
    refresh();
    await Promise.all(active.map(seat));
    if (my !== gen) return null;
    const scored = {};
    active.forEach((i) => { scored[i] = E.scoreMarks(round, marksBy[i]); });
    const full = { original: round.original, modified: round.modified, changes: round.changes };
    seatIds.forEach((id, i) => { if (remote(i)) pushScreen(i, { kind: 'reveal', round: full, result: scored[i] || null }); });
    return { results: active.map((i) => scored[i].score), humanResult: scored[0] || null };
  }

  // ---------- Network play: results (host and clients) ----------
  function showNetResult(res) {
    stopTimer();
    const mine = res.standings.find((s) => s.i === me);
    const rank = 1 + res.standings.filter((s) => s.total > mine.total).length;
    const out = res.standings.find((s) => s.i === res.eliminated);
    const youOut = res.eliminated === me;
    const top = res.standings[0];
    const topTied = res.standings.filter((s) => s.total === top.total).length > 1;
    const title = youOut ? 'Exiled' : (top.i === me && !topTied ? 'Top of the board!' : 'You survived');
    const ord = (n) => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
    const lines = res.standings.map((s, r) => (r + 1) + '. ' + s.name + (s.i === me ? ' (you)' : '') + ': ' + s.total + (s.i === res.eliminated ? ' (exiled)' : ''));
    const html = '<p>' + DP.esc((youOut ? 'You finished last and are exiled.' : out.name + ' is exiled. You stay in the game.') +
      ' You placed ' + ord(rank) + ' of ' + res.standings.length + '.') + '</p><p>' + lines.map(DP.esc).join('<br>') + '</p>';
    DP.showResult({ win: !youOut, title, html, onAgain: netAgain });
  }
  function netAgain() {
    if (room.role === 'host') newNetGame();
    else { veil('Waiting for ' + room.hostName + ' to start the next game…'); actions(); DP.toast('Waiting for the host to start the next game…'); }
  }

  // ---------- Network play: client renders the host's screens and answers its asks ----------
  function netClient() {
    mode = 'net';
    buildUI();
    veil('Connected. Waiting for ' + room.hostName + ' to start…');
    let busy = false;
    const apply = (s) => {
      me = s.me;
      st = { players: s.players.map((p) => ({ name: p.name, scores: p.scores, tiebreak: p.tiebreak, human: false })), round: s.round, phase: s.phase, tiebreaks: s.tiebreaks };
      renderScores();
    };
    const waitScreen = (text) => { veil(text); actions(); DP.clear(ui.extra); };
    room.on('state', apply);
    room.on('screen', (v) => {
      apply(v.state);
      if (busy) return; // a study/mark phase is on screen; it ends on its own
      stopTimer();
      if (v.kind === 'reveal') {
        showReveal(v.round, v.result);
        ui.extra.appendChild(h('p', { class: 'dp-muted dp-small' }, (v.result ? 'You found ' + v.result.score + '/5. ' : '') + 'Waiting for ' + room.hostName + ' to continue…'));
      } else {
        if (v.veil) waitScreen(v.veil);
        else if (!ui.wrap.firstChild) waitScreen('Waiting for the others…');
        setStatus(v.phase);
        ui.hint.textContent = v.hint || '';
      }
    });
    room.on('log', (m) => log.add(m));
    room.on('result', (r) => showNetResult(r));
    room.on('cancel', () => { if (phaseFinish) phaseFinish(); });
    room.onAsk('study', async (v, ask) => {
      busy = true;
      try {
        apply(v.state);
        DP.clear(ui.extra);
        await study(v.round);
        if (!ask.cancelled) { veil('Swapping the picture…'); setStatus('🔀 Swap'); actions(); ui.hint.textContent = ''; } else waitScreen('Time is up. Waiting for the host…');
      } finally { busy = false; }
      return true;
    });
    room.onAsk('mark', async (v, ask) => {
      busy = true;
      try {
        apply(v.state);
        veil('Swapping the picture…');
        setStatus('🔀 Swap');
        actions();
        ui.hint.textContent = '';
        await DP.sleep(900);
        if (ask.cancelled) { waitScreen('Time is up. Waiting for the host…'); return []; }
        const marks = await markPhase(v.round);
        actions();
        ui.hint.textContent = 'Marks locked in. Waiting for the others…';
        return marks;
      } finally { busy = false; }
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-spot-the-difference', min: 2, max: SEATS });
    if (!r) return start();
    room = r;
    if (room.role === 'host') newNetGame(); else netClient();
  })();
})();
