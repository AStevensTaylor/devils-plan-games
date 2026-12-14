(function () {
  'use strict';
  const { h } = DP;
  const E = window.FlagsEngine;

  const RULES = `
<p><strong>Goal:</strong> Memorise a fast sequence of national flags, then find them in a big grid. After ${E.ROUNDS} rounds the player with the <em>lowest total</em> is exiled. Stay out of last place to win.</p>
<h3>Setup</h3>
<ul>
  <li>5 players: You and 4 bots. Everyone watches the same screen and answers in secret.</li>
  <li>The flag deck has ${E.FLAGS.length} real-world flags, and many of them look alike (France and the Netherlands, Ireland and Côte d'Ivoire, the Nordic crosses, and so on).</li>
</ul>
<h3>Each round</h3>
<ol>
  <li><strong>Watch:</strong> ${E.SEQ_LEN} flags appear one at a time for <strong>1 second each</strong>. The whole sequence plays <strong>${E.PASSES} times</strong> in the same order.</li>
  <li><strong>Find</strong> (2 minutes): a grid of <strong>${E.GRID} flags</strong> appears. Exactly <strong>${E.TARGETS}</strong> of them were in the sequence. The other ${E.GRID - E.TARGETS} were never shown, and many of them are lookalikes. Tap up to ${E.TARGETS} flags to circle them, and tap again to un-circle. Press <em>Submit</em>, or your circles lock in when time runs out.</li>
  <li><strong>Reveal:</strong> every circled flag that was in the sequence scores 1 point (0 to ${E.TARGETS} per round). Bots answer in secret, and their picks are revealed only now.</li>
</ol>
<h3>End and tiebreak</h3>
<ul>
  <li>After round ${E.ROUNDS}, the lowest total is exiled.</li>
  <li>If several players tie for last, only they play a sudden-death tiebreak round, and the lowest score that round is exiled. Players still tied for lowest play again.</li>
</ul>
<h3>House rules</h3>
<ul>
  <li>The show played a single round and then a tiebreaker. Here there are ${E.ROUNDS} scored rounds so that one unlucky guess doesn't decide everything.</li>
  <li>Wrong circles cost nothing, so it's always worth using all ${E.TARGETS}.</li>
  <li>The ${E.GRID - E.TARGETS} unseen flags are chosen mostly from the same families as the sequence flags (stripes, crosses, discs, stars, hoist triangles), so close lookalikes are common.</li>
  <li>If ${E.MAX_TIEBREAKS} tiebreak rounds in a row still end tied, a coin flip decides who is exiled.</li>
  <li>If you are not in a tiebreak, the bots play it out and you watch the results in the log.</li>
</ul>
<h3>Controls</h3>
<ul><li>Tap or click flags. On a keyboard, Tab or the arrow keys move between flags, and Enter or Space circles one.</li></ul>`;

  const app = DP.mount({ id: 's3-flags-around-the-world', rules: RULES });

  function flagSvg(id) {
    const f = E.BY_ID[id];
    let s = `<svg viewBox="0 0 ${E.W} ${E.H}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" preserveAspectRatio="none">`;
    for (const sh of f.shapes) {
      if (sh.t === 'rect') s += `<rect x="${sh.x}" y="${sh.y}" width="${sh.w}" height="${sh.h}" fill="${sh.f}"/>`;
      else if (sh.t === 'circle') s += `<circle cx="${sh.cx}" cy="${sh.cy}" r="${sh.r}" fill="${sh.f}"/>`;
      else if (sh.t === 'poly') s += `<polygon points="${sh.p.map((q) => q.join(',')).join(' ')}" fill="${sh.f}"/>`;
    }
    return s + '</svg>';
  }
  const flagEl = (id, cls) => h('div', { class: 'fw-flag ' + (cls || ''), html: flagSvg(id) });

  // ---------- state ----------
  let gen = 0;
  let timer = null;
  let S = null;
  let ui = null;
  // ---------- network play (DPNet) ----------
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room when mode === 'net'
  let seatIds = [];      // net host: DPNet player id per seat (null = bot)
  let me = 0;            // seat shown on this screen
  let pub = null;        // net host: public table state that views are built from
  let hostAction = null; // net host: the pacing button currently offered to the host
  let hostMarking = false; // net host: host is circling flags (don't redraw the grid)
  let markAbort = null;  // aborts an active markPhase (client: host withdrew the ask)
  let clientMarking = false;
  let lastView = null;
  const remote = (i) => mode === 'net' && room && room.role === 'host' && !!seatIds[i] && seatIds[i] !== 'host';

  function start() {
    gen++;
    if (timer) { timer.stop(); timer = null; }
    const names = DP.botNames(4);
    const skills = E.botSkills(4);
    S = {
      players: [{ name: 'You', human: true, total: 0 }].concat(names.map((n, i) => ({ name: n, human: false, skill: skills[i], total: 0 }))),
      round: 0,
    };
    DP.clear(app.main);
    ui = {
      status: h('div', { class: 'dp-status' }),
      stage: h('div', { class: 'fw-stage' }),
      actions: h('div', { class: 'fw-actions' }),
    };
    const wrap = h('div', { class: 'dp-stack' }, ui.status, ui.stage, ui.actions);
    app.main.appendChild(wrap);
    ui.log = DP.log(wrap);
    ui.log.add('New game: You vs ' + names.join(', ') + '.');
    renderStatus();
    intro();
  }

  function renderStatus(extra) {
    DP.clear(ui.status);
    const label = S.tiebreak ? 'Tiebreak ' + S.tiebreak : 'Round ' + Math.max(1, S.round) + '/' + E.ROUNDS;
    ui.status.appendChild(h('span', { class: 'dp-pill accent' }, label));
    S.players.forEach((p, i) => ui.status.appendChild(h('span', { class: 'dp-pill' + ((mode === 'net' ? i === me : p.human) ? ' fw-me' : '') }, p.name + (mode === 'net' && i === me ? ' (you)' : '') + ' ' + p.total)));
    (extra || []).forEach((e) => ui.status.appendChild(e));
  }

  function setActions(...btns) { DP.clear(ui.actions); btns.forEach((b) => b && ui.actions.appendChild(b)); }
  function btn(label, onclick, primary) { return h('button', { class: 'dp-btn' + (primary ? ' primary' : ''), onclick }, label); }

  function intro() {
    DP.clear(ui.stage);
    ui.stage.appendChild(h('div', { class: 'dp-card fw-msg' },
      h('p', null, h('strong', null, 'Round ' + (S.round + 1) + ' of ' + E.ROUNDS)),
      h('p', { class: 'dp-muted' }, E.SEQ_LEN + ' flags, 1 second each, shown ' + E.PASSES + ' times. Then find the ' + E.TARGETS + ' that are hidden in a grid of ' + E.GRID + '.')));
    const b = btn('Start round ' + (S.round + 1), () => { S.round++; renderStatus(); playRound(S.players.map((_, i) => i)).then(afterMainRound); }, true);
    setActions(b);
    b.focus();
  }

  // ---------- one round ----------
  /** Plays a round with the given participant indexes. Resolves to {roundScores} or null if aborted. */
  async function playRound(ids) {
    const g = gen;
    const round = E.makeRound();
    const humanIn = ids.includes(0);
    if (!humanIn) return simulateBotsOnly(round, ids);

    // Watch phase
    setActions();
    DP.clear(ui.stage);
    const screen = h('div', { class: 'fw-screen' });
    const info = h('div', { class: 'fw-info' }, 'Get ready…');
    ui.stage.appendChild(h('div', { class: 'fw-watch' }, screen, info));
    for (let c = 3; c > 0; c--) {
      DP.clear(screen); screen.appendChild(h('div', { class: 'fw-count' }, String(c)));
      await DP.sleep(700); if (g !== gen) return null;
    }
    for (let pass = 1; pass <= E.PASSES; pass++) {
      for (let k = 0; k < round.seq.length; k++) {
        DP.clear(screen); screen.appendChild(flagEl(round.seq[k], 'big'));
        info.textContent = 'Pass ' + pass + '/' + E.PASSES + ' · flag ' + (k + 1) + '/' + round.seq.length;
        await DP.sleep(E.SHOW_MS); if (g !== gen) return null;
        DP.clear(screen);
        await DP.sleep(120); if (g !== gen) return null;
      }
      if (pass < E.PASSES) {
        screen.appendChild(h('div', { class: 'fw-count small' }, 'Again…'));
        info.textContent = 'Pass ' + (pass + 1) + ' coming up';
        await DP.sleep(900); if (g !== gen) return null;
      }
    }
    ui.log.add('The sequence played ' + E.PASSES + ' times. Find the ' + E.TARGETS + ' hidden flags.');

    // Find phase
    const picks = await markPhase(round, g);
    if (picks == null || g !== gen) return null;
    return reveal(round, ids, picks, g);
  }

  function markPhase(round, g) {
    return new Promise((resolve) => {
      const chosen = new Set();
      let done = false;
      const counter = h('span', { class: 'dp-pill' }, 'Circled 0/' + E.TARGETS);
      const cells = [];
      const finish = () => {
        if (done) return; done = true;
        markAbort = null;
        if (timer) { timer.stop(); timer = null; }
        cells.forEach((c) => { c.disabled = true; });
        resolve(g === gen ? round.grid.filter((id) => chosen.has(id)) : null);
      };
      markAbort = () => { if (done) return; done = true; markAbort = null; if (timer) { timer.stop(); timer = null; } cells.forEach((c) => { c.disabled = true; }); resolve(null); };
      const grid = h('div', { class: 'fw-grid', role: 'group', 'aria-label': 'Flag grid' });
      round.grid.forEach((id, i) => {
        const cell = h('button', { class: 'fw-cell', type: 'button', 'aria-pressed': 'false', 'aria-label': 'Flag ' + (i + 1) }, flagEl(id));
        cell.addEventListener('click', () => {
          if (done) return;
          if (chosen.has(id)) chosen.delete(id);
          else if (chosen.size >= E.TARGETS) { DP.toast('You can circle at most ' + E.TARGETS + '. Tap one to un-circle it.'); return; }
          else chosen.add(id);
          const on = chosen.has(id);
          cell.classList.toggle('on', on);
          cell.setAttribute('aria-pressed', on ? 'true' : 'false');
          counter.textContent = 'Circled ' + chosen.size + '/' + E.TARGETS;
          submit.classList.toggle('primary', chosen.size === E.TARGETS);
        });
        cell.addEventListener('keydown', (e) => {
          const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -5, ArrowDown: 5 }[e.key];
          if (d == null) return;
          e.preventDefault();
          const j = i + d;
          if (j >= 0 && j < cells.length) cells[j].focus();
        });
        cells.push(cell);
        grid.appendChild(cell);
      });
      DP.clear(ui.stage);
      ui.stage.appendChild(grid);
      const submit = btn('Submit circles', async () => {
        if (done) return;
        if (chosen.size < E.TARGETS) {
          const ok = await DP.confirm('Submit early?', '<p>You have circled only ' + chosen.size + ' of ' + E.TARGETS + '. Wrong circles cost nothing, so you could still guess.</p>');
          if (!ok) return;
        }
        finish();
      });
      timer = DP.timer(E.MARK_SECONDS, (left) => { if (left === 10) DP.toast('10 seconds left!'); }, () => { if (!done) { DP.toast('Time! Circles locked in.'); finish(); } });
      renderStatus([counter, timer.el]);
      setActions(submit);
      cells[0].focus();
    });
  }

  /** Answer overlay: round needs grid, targets and seq; picks are this screen's circles. */
  function revealPanel(round, humanPicks) {
    const grid = h('div', { class: 'fw-grid reveal' });
    round.grid.forEach((id) => {
      const isT = round.targets.includes(id), mine = humanPicks.includes(id);
      const cls = isT && mine ? 'hit' : isT ? 'missed' : mine ? 'wrong' : 'dim';
      grid.appendChild(h('div', { class: 'fw-cell ' + cls, title: E.BY_ID[id].name },
        flagEl(id), h('span', { class: 'fw-name' }, E.BY_ID[id].name),
        cls === 'hit' ? h('span', { class: 'fw-mark' }, '✓') : cls === 'wrong' ? h('span', { class: 'fw-mark' }, '✗') : null));
    });
    const seqRow = h('div', { class: 'fw-seq' }, round.seq.map((id) => flagEl(id, round.targets.includes(id) ? 'in' : 'out')));
    return h('div', { class: 'dp-stack' },
      grid,
      h('div', { class: 'fw-legend dp-small' },
        h('span', { class: 'lg hit' }, '✓ your hit'), h('span', { class: 'lg missed' }, 'missed target'), h('span', { class: 'lg wrong' }, '✗ wrong circle')),
      h('div', { class: 'dp-small dp-muted' }, 'The sequence (bright = hidden in the grid):'), seqRow);
  }

  async function reveal(round, ids, humanPicks, g) {
    const all = {};
    ids.forEach((i) => { all[i] = i === 0 ? humanPicks : E.botPicks(round, S.players[i].skill); });
    // Answer overlay on the grid
    DP.clear(ui.stage);
    ui.stage.appendChild(revealPanel(round, humanPicks));
    renderStatus();
    const scores = {};
    for (const i of ids) {
      scores[i] = E.score(round, all[i]);
      await DP.sleep(i === 0 ? 300 : 650); if (g !== gen) return null;
      const p = S.players[i];
      ui.log.add(p.name + ' circled ' + all[i].map((id) => E.BY_ID[id].name).join(', ') + ' → ' + scores[i] + '/' + E.TARGETS + '.');
    }
    return { scores };
  }

  function simulateBotsOnly(round, ids) {
    const scores = {};
    ids.forEach((i) => { scores[i] = E.score(round, E.botPicks(round, S.players[i].skill)); });
    return Promise.resolve({ scores });
  }

  // ---------- flow ----------
  async function afterMainRound(res) {
    if (!res) return;
    const g = gen;
    Object.keys(res.scores).forEach((i) => { S.players[i].total += res.scores[i]; });
    renderStatus();
    if (S.round < E.ROUNDS) {
      const b = btn('Next round', () => { if (g === gen) intro(); }, true);
      setActions(b); b.focus();
      return;
    }
    const totals = S.players.map((p) => p.total);
    let tied = E.lowest(totals, S.players.map((_, i) => i));
    if (tied.length === 1) return finish(tied[0], 'had the lowest total');
    ui.log.add('Tied for last on ' + totals[tied[0]] + ': ' + tied.map((i) => S.players[i].name).join(', ') + '. Tiebreak!');
    const b = btn(tied.includes(0) ? 'Start tiebreak' : 'Watch the tiebreak', () => runTiebreaks(tied), true);
    setActions(b); b.focus();
  }

  async function runTiebreaks(tied) {
    const g = gen;
    for (let t = 1; t <= E.MAX_TIEBREAKS; t++) {
      S.tiebreak = t;
      renderStatus();
      const res = await playRound(tied);
      if (!res || g !== gen) return;
      if (!tied.includes(0)) {
        await DP.sleep(500); if (g !== gen) return;
        ui.log.add('Tiebreak ' + t + ': ' + tied.map((i) => S.players[i].name + ' ' + res.scores[i]).join(', ') + '.');
      }
      tied = E.lowest(res.scores, tied);
      if (tied.length === 1) return finish(tied[0], 'lost tiebreak ' + t);
      ui.log.add('Still tied: ' + tied.map((i) => S.players[i].name).join(', ') + '.');
      if (t < E.MAX_TIEBREAKS && tied.includes(0)) {
        const go = await new Promise((r) => { const b = btn('Next tiebreak', () => r(true), true); setActions(b); b.focus(); });
        if (!go || g !== gen) return;
      }
    }
    const loser = tied[Math.floor(Math.random() * tied.length)];
    ui.log.add('Still tied after ' + E.MAX_TIEBREAKS + ' tiebreaks: a coin flip decides.');
    finish(loser, 'lost the coin flip');
  }

  function finish(loser, why) {
    S.tiebreak = 0;
    renderStatus();
    const L = S.players[loser];
    ui.log.add(L.name + ' ' + why + ' and is exiled.');
    const standings = S.players.slice().sort((a, b) => b.total - a.total).map((p) => p.name + ' ' + p.total).join(' · ');
    const win = loser !== 0;
    setActions(btn('Play again', start, true));
    DP.showResult({
      win,
      title: win ? 'You survived' : 'You are exiled',
      text: (win ? L.name + ' ' + why + ' and is exiled. You stay in the game.' : 'You ' + why + '.') + ' Final totals: ' + standings + '.',
      onAgain: start,
    });
  }

  // ======================================================================
  // Network play (LAN / online). Host-authoritative: the host makes each round,
  // streams the sequence flag by flag, asks every remote seat for its circles in
  // parallel, and reveals targets and everyone's picks only after all are in.
  // ======================================================================
  const NSEATS = 5;

  function buildLayout() {
    DP.clear(app.main);
    ui = {
      status: h('div', { class: 'dp-status' }),
      stage: h('div', { class: 'fw-stage' }),
      actions: h('div', { class: 'fw-actions' }),
    };
    const wrap = h('div', { class: 'dp-stack' }, ui.status, ui.stage, ui.actions);
    app.main.appendChild(wrap);
    ui.log = DP.log(wrap);
    if (mode === 'net' && room.role === 'host') { const add = ui.log.add; ui.log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  /**
   * What seat may see. pub never holds the targets or the grid before the reveal, and
   * during the watch phase only the flag currently on screen. Bot skills, other seats'
   * circles and future rounds are never included.
   */
  function viewFor(seat) {
    return {
      me: seat,
      players: S.players.map((p) => ({ name: p.name, total: p.total, human: !!p.human })),
      round: S.round, tiebreak: S.tiebreak || 0,
      pub: JSON.parse(JSON.stringify(pub || { phase: 'wait' })),
    };
  }

  function sync() {
    if (mode !== 'net' || room.role !== 'host') return;
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
    if (!hostMarking) renderView(viewFor(me));
  }

  function renderView(v) {
    const P = v.pub || { phase: 'wait' };
    const ids = P.ids || [];
    const mine = ids.includes(v.me);
    const isHost = room.role === 'host';
    renderStatus(P.phase === 'find' ? [h('span', { class: 'dp-pill' }, P.done.length + '/' + ids.length + ' locked in')] : []);
    DP.clear(ui.stage);
    let wait = '';
    if (P.phase === 'intro') {
      ui.stage.appendChild(h('div', { class: 'dp-card fw-msg' },
        h('p', null, h('strong', null, P.label)),
        h('p', { class: 'dp-muted' }, P.text)));
      wait = 'Waiting for ' + (room.hostName || 'the host') + ' to start…';
    } else if (P.phase === 'watch') {
      const screen = h('div', { class: 'fw-screen' });
      if (P.count) screen.appendChild(h('div', { class: 'fw-count' }, String(P.count)));
      else if (P.again) screen.appendChild(h('div', { class: 'fw-count small' }, 'Again…'));
      else if (P.flag) screen.appendChild(flagEl(P.flag, 'big'));
      ui.stage.appendChild(h('div', { class: 'fw-watch' }, screen, h('div', { class: 'fw-info' }, P.info + (mine ? '' : ' · you are watching'))));
    } else if (P.phase === 'find') {
      const done = P.done.includes(v.me);
      const left = ids.filter((i) => !P.done.includes(i));
      ui.stage.appendChild(h('div', { class: 'dp-card fw-msg' },
        h('p', null, h('strong', null, mine ? (done ? 'Your circles are locked in.' : 'Circle the flags you saw.') : 'You are not in this tiebreak.')),
        h('p', { class: 'dp-muted' }, left.length ? 'Waiting for ' + left.map((i) => v.players[i].name).join(', ') + '…' : 'Revealing…')));
    } else if (P.phase === 'reveal') {
      const stack = revealPanel(P, mine ? (P.picks[v.me] || []) : []);
      stack.insertBefore(h('div', { class: 'dp-row dp-small fw-scores' }, ids.map((i) =>
        h('span', { class: 'dp-pill' + (i === v.me ? ' fw-me' : '') }, v.players[i].name + ': ' + P.scores[i] + '/' + E.TARGETS))), stack.firstChild);
      ui.stage.appendChild(stack);
      wait = 'Waiting for ' + (room.hostName || 'the host') + '…';
    } else if (P.phase === 'over') {
      const lost = P.loser === v.me;
      ui.stage.appendChild(h('div', { class: 'dp-card fw-msg' },
        h('p', null, h('strong', null, lost ? 'You are exiled' : 'You survived')),
        h('p', { class: 'dp-muted' }, v.players[P.loser].name + ' ' + P.why + ' and is exiled.'),
        h('p', { class: 'dp-small' }, 'Final totals: ' + P.standings + '.')));
      wait = 'Waiting for ' + (room.hostName || 'the host') + ' to start a new game…';
    } else {
      wait = 'Waiting for the host…';
    }
    if (isHost && hostAction) setActions(hostAction);
    else setActions(wait && !isHost ? h('p', { class: 'dp-muted dp-small' }, wait) : null);
  }

  function hostWait(label, g) {
    return new Promise((resolve) => {
      hostAction = btn(label, () => { hostAction = null; resolve(g === gen); }, true);
      sync();
      hostAction.focus();
    });
  }

  async function netGame() {
    gen++;
    const g = gen;
    if (timer) { timer.stop(); timer = null; }
    room.cancelAsks();
    mode = 'net'; me = 0; hostAction = null; hostMarking = false;
    const humans = room.players.slice(0, NSEATS);
    const botN = DP.botNames(NSEATS - humans.length);
    const skills = E.botSkills(NSEATS);
    S = {
      players: humans.map((p, i) => ({ name: p.name, human: true, skill: skills[i], total: 0 }))
        .concat(botN.map((n, j) => ({ name: n, human: false, skill: skills[humans.length + j], total: 0 }))),
      round: 0, tiebreak: 0,
    };
    seatIds = humans.map((p) => p.id).concat(botN.map(() => null));
    pub = null;
    buildLayout();
    ui.log.add('New game: ' + S.players.map((p) => p.name + (p.human ? '' : ' (bot)')).join(', ') + '.');
    const all = S.players.map((_, i) => i);
    for (let r = 1; r <= E.ROUNDS; r++) {
      pub = { phase: 'intro', label: 'Round ' + r + ' of ' + E.ROUNDS,
        text: E.SEQ_LEN + ' flags, 1 second each, shown ' + E.PASSES + ' times. Then find the ' + E.TARGETS + ' that are hidden in a grid of ' + E.GRID + '.' };
      if (!(await hostWait('Start round ' + r, g))) return;
      S.round = r;
      const res = await netRound(all, g);
      if (!res || g !== gen) return;
      Object.keys(res.scores).forEach((i) => { S.players[i].total += res.scores[i]; });
      sync();
      if (r < E.ROUNDS && !(await hostWait('Next round', g))) return;
    }
    const totals = S.players.map((p) => p.total);
    let tied = E.lowest(totals, all);
    if (tied.length === 1) return netFinish(tied[0], 'had the lowest total');
    ui.log.add('Tied for last on ' + totals[tied[0]] + ': ' + tied.map((i) => S.players[i].name).join(', ') + '. Tiebreak!');
    for (let t = 1; t <= E.MAX_TIEBREAKS; t++) {
      pub = { phase: 'intro', label: 'Tiebreak ' + t,
        text: 'Tied for last: ' + tied.map((i) => S.players[i].name).join(', ') + '. Only they play. The lowest score this round is exiled.' };
      if (!(await hostWait(t === 1 ? 'Start tiebreak' : 'Next tiebreak', g))) return;
      S.tiebreak = t;
      const res = await netRound(tied, g);
      if (!res || g !== gen) return;
      ui.log.add('Tiebreak ' + t + ': ' + tied.map((i) => S.players[i].name + ' ' + res.scores[i]).join(', ') + '.');
      tied = E.lowest(res.scores, tied);
      if (tied.length === 1) return netFinish(tied[0], 'lost tiebreak ' + t);
      ui.log.add('Still tied: ' + tied.map((i) => S.players[i].name).join(', ') + '.');
    }
    const loser = tied[Math.floor(Math.random() * tied.length)];
    ui.log.add('Still tied after ' + E.MAX_TIEBREAKS + ' tiebreaks: a coin flip decides.');
    netFinish(loser, 'lost the coin flip');
  }

  async function netRound(ids, g) {
    const round = E.makeRound();
    if (!ids.some((i) => S.players[i].human)) {
      await DP.sleep(500);
      return g === gen ? simulateBotsOnly(round, ids) : null;
    }
    // Watch: stream one flag at a time so clients never hold the whole sequence early.
    pub = { phase: 'watch', ids, info: 'Get ready…', count: 3, flag: null, again: false };
    for (let c = 3; c > 0; c--) {
      pub.count = c; sync();
      await DP.sleep(700); if (g !== gen) return null;
    }
    pub.count = null;
    for (let pass = 1; pass <= E.PASSES; pass++) {
      for (let k = 0; k < round.seq.length; k++) {
        pub.flag = round.seq[k]; pub.again = false;
        pub.info = 'Pass ' + pass + '/' + E.PASSES + ' · flag ' + (k + 1) + '/' + round.seq.length;
        sync();
        await DP.sleep(E.SHOW_MS); if (g !== gen) return null;
        pub.flag = null; sync();
        await DP.sleep(120); if (g !== gen) return null;
      }
      if (pass < E.PASSES) {
        pub.again = true; pub.info = 'Pass ' + (pass + 1) + ' coming up'; sync();
        await DP.sleep(900); if (g !== gen) return null;
      }
    }
    ui.log.add('The sequence played ' + E.PASSES + ' times. Find the ' + E.TARGETS + ' hidden flags.');

    // Find: every seat circles in secret, in parallel. Bots are done at once.
    pub = { phase: 'find', ids, done: ids.filter((i) => !S.players[i].human) };
    const markDone = (i) => { if (g !== gen) return; if (!pub.done.includes(i)) pub.done.push(i); sync(); };
    sync();
    const picks = await Promise.all(ids.map((i) => {
      if (!S.players[i].human) return Promise.resolve(E.botPicks(round, S.players[i].skill));
      if (i === me) {
        hostMarking = true;
        return markPhase(round, g).then((p) => { hostMarking = false; if (p != null) markDone(i); return p; });
      }
      return askPicks(i, round).then((p) => { markDone(i); return p; });
    }));
    if (g !== gen || picks.some((p) => p == null)) return null;

    // Reveal
    const all = {}, scores = {};
    ids.forEach((i, k) => { all[i] = picks[k]; scores[i] = E.score(round, picks[k]); });
    pub = { phase: 'reveal', ids, grid: round.grid, targets: round.targets, seq: round.seq, picks: all, scores };
    sync();
    for (const i of ids) {
      await DP.sleep(450); if (g !== gen) return null;
      ui.log.add(S.players[i].name + ' circled ' + (all[i].length ? all[i].map((id) => E.BY_ID[id].name).join(', ') : 'nothing') + ' → ' + scores[i] + '/' + E.TARGETS + '.');
    }
    return { scores };
  }

  /** Ask a remote seat for its circles. Bot picks stand in if it drops or never answers. */
  function askPicks(i, round) {
    const fb = () => E.botPicks(round, S.players[i].skill);
    return new Promise((resolve) => {
      let settled = false, to = null;
      const done = (p) => { if (settled) return; settled = true; clearTimeout(to); resolve(p); };
      to = setTimeout(() => {
        room.cancelAsks(seatIds[i]);
        ui.log.add(S.players[i].name + ' did not answer in time. A bot circled for them.');
        done(fb());
      }, (E.MARK_SECONDS + 15) * 1000);
      room.ask(seatIds[i], 'picks', { view: viewFor(i), grid: round.grid }, { fallback: fb })
        .then((a) => done(E.validPicks(round, a) ? a : fb()));
    });
  }

  function netFinish(loser, why) {
    S.tiebreak = 0;
    const L = S.players[loser];
    ui.log.add(L.name + ' ' + why + ' and is exiled.');
    const standings = S.players.slice().sort((a, b) => b.total - a.total).map((p) => p.name + ' ' + p.total).join(' · ');
    pub = { phase: 'over', loser, why, standings };
    hostAction = btn('Play again', netGame, true);
    sync();
    room.push('*', 'result', { loser, why, standings });
    showNetResult(loser, why, standings);
  }

  function showNetResult(loser, why, standings) {
    const win = loser !== me;
    const L = S.players[loser];
    DP.showResult({
      win,
      title: win ? 'You survived' : 'You are exiled',
      text: (win ? L.name + ' ' + why + ' and is exiled. You stay in the game.' : 'You ' + why + '.') + ' Final totals: ' + standings + '.',
      onAgain: () => { if (room.role === 'host') netGame(); else DP.toast('Waiting for the host to start the next game…'); },
    });
  }

  // ---------- LAN client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    S = { players: [], round: 0, tiebreak: 0 };
    buildLayout();
    DPNet.waiting(ui.stage, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => { lastView = v; me = v.me; S = { players: v.players, round: v.round, tiebreak: v.tiebreak }; };
    room.on('view', (v) => { apply(v); if (!clientMarking) renderView(v); });
    room.on('log', (m) => ui.log.add(m));
    room.on('result', (r) => showNetResult(r.loser, r.why, r.standings));
    room.on('cancel', () => { if (markAbort) markAbort(); });
    room.onAsk('picks', async (d) => {
      apply(d.view);
      renderView(d.view);
      clientMarking = true;
      const picks = await markPhase({ grid: d.grid }, gen);
      clientMarking = false;
      if (lastView) {
        if (picks && lastView.pub && lastView.pub.phase === 'find' && !lastView.pub.done.includes(me)) lastView.pub.done.push(me);
        renderView(lastView);
      }
      return picks || [];
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-flags-around-the-world', min: 2, max: NSEATS });
    if (!r) return start();
    room = r;
    if (room.role === 'host') netGame(); else netClient();
  })();
})();
