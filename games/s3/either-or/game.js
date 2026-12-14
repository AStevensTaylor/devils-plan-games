(function () {
  'use strict';
  const { h } = DP;
  const E = window.EitherOrEngine;

  const RULES = `
<p><strong>Goal:</strong> stay out of prison. Nine players (you + 8 bots) go through <strong>4 mini-games</strong>, with an <strong>either/or choice</strong> before or inside each one. At the end, the bottom player (or bottom two) of a Memory Poker ladder go to prison. If you end in the living area, you win.</p>
<p>Everyone starts with <strong>0 points</strong> and <strong>1 piece</strong>. Points decide your starting spot on the final ladder. Pieces are a currency you can spend in Choice 9 and are scored for bragging rights.</p>
<p>Standings are sorted by points. Ties go to the better <em>Count the Cubes</em> rank.</p>

<h3>Choice 1: Bonus or Insurance</h3>
<ul><li><b>Bonus</b>: +1 piece if you end in the living area.</li><li><b>Insurance</b>: +2 pieces if you end in prison.</li></ul>

<h3>Mini-game 1: Count the Cubes</h3>
<ul><li>3 isometric stacks of cubes, with 30 s each. Type the total number of cubes.</li>
<li>Every cube sits on the floor or on another cube. Stacks never get taller toward you, so no cube is truly hidden.</li>
<li>You are ranked by number correct, then by total time. A wrong answer or a timeout counts as 30 s. This rank is the <b>tiebreaker</b> for the rest of the match, and it also sets the turn order in Lay the Grass.</li></ul>

<h3>Choice 2: Individual or Team</h3>
<ul><li><b>Individual</b>: win = <b>+7</b>, lose = <b>−3</b>.</li>
<li><b>Team</b> (teams of 3): a win splits 7 points and a loss costs up to 4 (see Choice 3).</li>
<li><i>House rule:</i> if the number of Team players is not a multiple of 3, the leftover players with the worst Cubes rank are moved to Individual.</li></ul>

<h3>Mini-game 2: Count the Rectangles</h3>
<ul><li>A 3×4 grid of numbers and a target appear. Count every rectangle (a 1×1 cell counts too) whose numbers add up to exactly the target. You have 120 s.</li>
<li>Tap one corner cell, then the opposite corner, to mark a rectangle. Tap the same cell twice to mark a single cell. Your answer is the number of rectangles you mark. The game does <b>not</b> check them for you.</li>
<li>Individual players win if they answer correctly. A team submits the answer most of its members gave. <i>House rule:</i> a tie goes to your answer if you are on the team, otherwise to the rep's.</li></ul>

<h3>Choice 3: after Rectangles</h3>
<ul><li><i>House rule:</i> each team's <b>rep</b> is the member with the worst Cubes rank. The team decides by majority vote:</li>
<li>Winning team (3-1): <b>Monopolize</b> (rep +5, others +1) or <b>Sacrifice</b> (rep +1, others +3).</li>
<li>Losing team (3-2): <b>Sacrifice</b> (rep −3, others 0) or <b>Punish</b> (rep 0, others −2).</li>
<li>Individual players (3-3): <b>Challenge</b> or <b>Safety</b>. Challengers race on a new rectangle puzzle. The fastest correct answer wins <b>+3 pieces</b> and every other challenger loses <b>3 points</b>. Safety costs <b>1 point</b>. If nobody challenges, the team reps race instead, with no penalty.</li></ul>

<h3>Choice 4: Greater Good or Personal Gain</h3>
<ul><li><b>Personal Gain</b>: +5 points.</li><li><b>Greater Good</b>: if 5 or more of the 9 players choose it, <b>everyone</b> gets +1 piece. (<i>House rule</i>, replacing the show's prize-pool token.)</li></ul>

<h3>Mini-game 3: Lay the Grass</h3>
<ul><li>Board is 7×7. Each player gets a random grass tile of 4–6 squares with a value (its size +0 to +2). Players place in Cubes-rank order. You may rotate or flip your tile, but it cannot overlap trees or other tiles. A player who cannot (or will not) place scores nothing.</li>
<li><b>Choice 5</b>: <b>Points</b> (+5 now) or <b>Information</b>. <i>House rule:</i> Points players must make Choices 6–8 before seeing their tile. Information players see their tile and the turn order first.</li>
<li><b>Choice 6</b>: <b>Aggressive</b> (tile value ×2 if placed, −4 if not) or <b>Defensive</b> (you may cut 1 square, or 2 squares next to each other, off your tile and keep its full value. The tile must stay connected).</li>
<li><b>Choice 7</b>: <b>Win-win</b> (pick a partner. If both tiles are placed, count the edges where they touch: you get half rounded up, and your partner gets half rounded down) or <b>Containment</b> (+5 if you place your tile and <b>7 or fewer</b> of the 9 tiles get placed).</li>
<li><b>Choice 8</b>: <b>Street Tree</b> (put a tree on an empty cell, which blocks tiles) or <b>Manhole</b> (put a +1 or −1 marker on a cell. Whoever covers it gains or loses 1). All manholes are placed before any trees, in turn order.</li></ul>

<h3>Choice 9: 1 or 2 eliminations</h3>
<ul><li>Everyone secretly pays any number of their pieces. If the total is <b>6 or more</b>, only <b>1</b> player goes to prison. Otherwise <b>2</b> do. Paid pieces are gone either way.</li></ul>

<h3>Mini-game 4: Memory Poker ladder</h3>
<ul><li>You see 16 cards in a 4×4 grid for 20 s. Then they turn face down and get letters A–P. The grid stays the same for the whole game.</li>
<li>Each match: 3 fresh community cards appear. Both players secretly pick 2 letters (both may pick the same ones) to make a 5-card poker hand. The higher hand wins. <i>House rule:</i> ties go to the defender (the higher-ranked player). The picked cards are shown after each match.</li>
<li>The ladder starts in standings order. The <b>danger zone</b> is the bottom 1 or 2 spots. The lowest player in the danger zone who has not yet lost a match becomes <b>active</b> and challenges upward. Winning swaps places with the defender. Any player who loses a match is marked as having lost.</li>
<li><b>Choice 10</b> (majority vote, ties to Ladder): <b>Ladder</b> means the active player always challenges the player directly above and keeps going until they lose. <b>Nomination</b> means the active player picks any higher player. A losing active player drops one place, and the defender gets +1 piece. <i>House rule:</i> under Nomination, the active player may stop after a win.</li>
<li>The game ends when nobody in the danger zone has an unused turn. The players in the danger zone go to prison.</li></ul>
<p>Then Bonus and Insurance pay out. <b>You win if you are not in prison.</b></p>
<h3>Playing with friends</h3>
<p>Choose <b>Host game</b> to play with 2–8 people, each on their own device. Bots fill the remaining seats of the 9. Every choice and puzzle happens on your own screen at the same time as everyone else, and nobody sees another player's secret choices.</p>`;

  const app = DP.mount({ id: 's3-either-or', rules: RULES });
  let s, P, me, statusEl, stageEl, log, stageName = '';
  let keyFn = null;
  document.addEventListener('keydown', (e) => {
    if (!keyFn || document.querySelector('.dp-modal-backdrop')) return;
    keyFn(e);
  });

  // ---- seats / network ----
  let ME = 0;               // seat shown on this screen
  let mode = 'local';       // 'local' | 'net'
  let room = null;          // DPNet room in net mode
  let seatIds = [];         // net host: DPNet player id per seat ('host' = this device)
  let humanSeats = [0];     // seats played by people (local: just seat 0)
  let gameNo = 0;           // net: bumps on every new game in the room
  let clientAsk = null;     // net client: the ask currently on screen

  const esc = DP.esc;
  const nm = (pid) => P[pid].name;
  const pos = (pid) => E.position(s, pid) + 1;
  const sign = (n) => (n > 0 ? '+' + n : String(n));
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const isNetHost = () => mode === 'net' && !!room && room.role === 'host';
  const remote = (pid) => isNetHost() && seatIds[pid] != null && seatIds[pid] !== 'host';
  const isHuman = (pid) => humanSeats.includes(pid);
  const ids = () => P.map((p) => p.id);
  const ladderData = (L) => ({ order: L.order.slice(), spent: [...L.spent], k: L.k });

  // ------------------------------------------------------------ chrome
  function refresh() {
    if (!statusEl || !P) return;
    DP.clear(statusEl);
    statusEl.append(...[
      stageName ? h('span', { class: 'dp-pill accent' }, stageName) : null,
      mode === 'net' ? h('span', { class: 'dp-pill' }, '👤 ' + me.name + ' (you)') : null,
      h('span', { class: 'dp-pill' }, '⭐ ' + me.points + ' pts'),
      h('span', { class: 'dp-pill' }, '🧩 ' + me.pieces),
      h('span', { class: 'dp-pill' }, '#' + pos(ME) + '/' + E.N),
      h('button', { class: 'dp-btn eo-sbtn', onclick: showStandings }, 'Standings')].filter(Boolean));
  }
  function setStage(name) { stageName = name; refresh(); }
  function showStandings() {
    const rows = E.standings(s).map((pid, i) => '<tr' + (pid === ME ? ' class="eo-me"' : '') + '><td>' + (i + 1) + '</td><td>' + esc(nm(pid)) +
      '</td><td>' + P[pid].points + '</td><td>' + P[pid].pieces + '</td><td>' + (P[pid].r1 + 1) + '</td></tr>').join('');
    DP.modal({ title: 'Standings', html: '<table class="eo-table"><thead><tr><th>#</th><th>Player</th><th>Pts</th><th>🧩</th><th>Cubes</th></tr></thead><tbody>' + rows + '</tbody></table><p class="dp-small dp-muted">Ties are broken by Count-the-Cubes rank.</p>' });
  }
  function stage(...children) {
    keyFn = null;
    DP.clear(stageEl);
    const card = h('div', { class: 'dp-card dp-stack eo-card' }, children);
    stageEl.appendChild(card);
    return card;
  }
  function waitingStage(text) { return stage(h('p', { class: 'dp-muted' }, text || 'Waiting for other players…')); }
  function choice(title, intro, opts) {
    return new Promise((res) => {
      const done = (v) => { keyFn = null; res(v); };
      stage(h('h2', { class: 'eo-h' }, title), intro ? h('div', { class: 'dp-muted eo-intro', html: intro }) : null,
        h('div', { class: 'eo-opts' }, opts.map((o, i) => h('button', { class: 'dp-btn eo-opt', onclick: () => done(o.value) },
          h('strong', null, (i + 1) + '. ' + o.label), o.desc ? h('span', { class: 'dp-small eo-desc' }, o.desc) : null))));
      keyFn = (e) => { const n = +e.key; if (n >= 1 && n <= opts.length) done(opts[n - 1].value); };
    });
  }
  function cont(card, label) {
    return new Promise((res) => {
      const b = h('button', { class: 'dp-btn primary', onclick: () => { keyFn = null; res(); } }, label || 'Continue');
      card.appendChild(h('div', { class: 'dp-row eo-end' }, b));
      keyFn = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); keyFn = null; res(); } };
      b.focus({ preventScroll: true });
    });
  }
  /** rows: {cells, pid?, members?, me?}. The row of the seat on this screen is highlighted. */
  function table(head, rows) {
    const mine = (r) => r.me || (r.pid != null && r.pid === ME) || (r.members && r.members.includes(ME));
    return h('table', { class: 'eo-table' }, h('thead', null, h('tr', null, head.map((x) => h('th', null, x)))),
      h('tbody', null, rows.map((r) => h('tr', { class: mine(r) ? 'eo-me' : null }, r.cells.map((x) => h('td', null, x))))));
  }

  // ------------------------------------------------------------ decisions
  /**
   * One decision for seat pid. Remote seat: ask that device (the bot answers if it drops).
   * The person on this device: the local UI. Anyone else: the bot.
   */
  function ask(pid, kind, data, bot) {
    if (remote(pid)) {
      const d = Object.assign({ view: viewFor(pid) }, data);
      if (data.stage) d.view.stage = data.stage;
      return room.ask(seatIds[pid], kind, clone(d), { fallback: bot });
    }
    if (pid === ME && isHuman(pid)) {
      if (data.stage) setStage(data.stage);
      return ui[kind](data);
    }
    return Promise.resolve(bot());
  }
  async function askChoice(pid, title, intro, opts, bot, stg) {
    const v = await ask(pid, 'choice', { title, intro, opts, stage: stg }, bot);
    return opts.some((o) => o.value === v) ? v : bot();
  }
  /** Run fn for several seats in parallel. On a LAN host, show who we are still waiting for. */
  function all(pids, fn) {
    const left = new Set(pids.filter(isHuman));
    let hostDone = false;
    const upd = () => { if (hostDone && left.size && mode === 'net') waitingStage('Waiting for ' + [...left].map(nm).join(', ') + '…'); };
    return Promise.all(pids.map(async (pid) => {
      const r = await fn(pid);
      left.delete(pid);
      if (pid === ME) hostDone = true;
      upd();
      return r;
    }));
  }
  /** Show a screen to some human seats. Seats in o.wait get a Continue button and are waited for. */
  async function present(type, data, o) {
    o = o || {};
    const to = o.to || humanSeats;
    const wait = o.wait || to;
    const sc = { type, data };
    for (const pid of to) {
      if (wait.includes(pid)) continue;
      if (remote(pid)) pushView(pid, sc);
      else if (pid === ME) showScreen(sc);
    }
    const waiters = to.filter((p) => wait.includes(p));
    await Promise.all([all(waiters, (pid) => ask(pid, 'cont', { screen: sc, label: o.label }, () => null)), DP.sleep(o.ms || 0)]);
  }
  function pushView(pid, screen) { room.push(seatIds[pid], 'view', clone({ view: viewFor(pid), screen })); }
  function logAll(t) { log.add(t); if (isNetHost()) room.push('*', 'log', t); }
  function logTo(pid, t) { if (remote(pid)) room.push(seatIds[pid], 'log', t); else if (pid === ME) log.add(t); }
  function toastTo(pid, t) { if (remote(pid)) room.push(seatIds[pid], 'toast', t); else if (pid === ME) DP.toast(t); }
  const num = (x, lo, hi, d) => (typeof x === 'number' && isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d);
  function saneTimed(a, limit, bot) {
    if (!a || typeof a.answer !== 'number' || !isFinite(a.answer)) return bot();
    return { answer: Math.round(a.answer), time: Math.round(num(a.time, 0, limit, limit) * 10) / 10 };
  }

  /**
   * Everything seat pid may see: names, public scores, its own choices.
   * Never: RNG, bot skills, other seats' choices, the poker grid/deck/beliefs, hidden tiles or puzzle answers.
   */
  function viewFor(pid) {
    return {
      me: pid, game: gameNo, stage: stageName,
      players: P.map((p) => ({ id: p.id, name: p.name, points: p.points, pieces: p.pieces, r1: p.r1, eliminated: !!p.eliminated, c: p.id === pid ? clone(p.c) : {} })),
      mg1Order: s.mg1Order.slice(),
    };
  }

  // ------------------------------------------------------------ cubes
  function cubesSvg(hm) {
    const w = 20, k = 0.866 * w, polys = [];
    const pts = [];
    const cubes = [];
    for (let r = 0; r < hm.length; r++) for (let c = 0; c < hm.length; c++) for (let z = 0; z < hm[r][c]; z++) cubes.push([r, c, z]);
    cubes.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
    const P2 = (x, y) => { pts.push([x, y]); return x.toFixed(1) + ',' + y.toFixed(1); };
    // floor
    const n = hm.length;
    const fl = [[0, 0], [0, n], [n, n], [n, 0]].map(([r, c]) => P2((c - r) * k, (c + r) * w / 2));
    polys.push('<polygon class="eo-floor" points="' + fl.join(' ') + '"/>');
    cubes.forEach(([r, c, z]) => {
      const X = (c - r) * k, Y = (c + r) * w / 2 - (z + 1) * w;
      polys.push('<polygon class="eo-ctop" points="' + [P2(X, Y), P2(X + k, Y + w / 2), P2(X, Y + w), P2(X - k, Y + w / 2)].join(' ') + '"/>');
      polys.push('<polygon class="eo-cleft" points="' + [P2(X - k, Y + w / 2), P2(X, Y + w), P2(X, Y + 2 * w), P2(X - k, Y + 1.5 * w)].join(' ') + '"/>');
      polys.push('<polygon class="eo-cright" points="' + [P2(X, Y + w), P2(X + k, Y + w / 2), P2(X + k, Y + 1.5 * w), P2(X, Y + 2 * w)].join(' ') + '"/>');
    });
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs) - 4, y0 = Math.min(...ys) - 4, W = Math.max(...xs) - x0 + 4, H = Math.max(...ys) - y0 + 4;
    return '<svg class="eo-cubes" viewBox="' + [x0, y0, W, H].map((v) => v.toFixed(1)).join(' ') + '" role="img" aria-label="Stack of cubes">' + polys.join('') + '</svg>';
  }
  function numberEntry(onSubmit) {
    let val = '';
    const disp = h('div', { class: 'eo-num', 'aria-live': 'polite' }, '—');
    const press = (k) => {
      if (k === '⌫') val = val.slice(0, -1);
      else if (k === 'OK') { if (val) onSubmit(+val); return; }
      else if (val.length < 3) val += k;
      disp.textContent = val || '—';
    };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'];
    keyFn = (e) => {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('⌫');
      else if (e.key === 'Enter') { e.preventDefault(); press('OK'); }
    };
    return { el: h('div', { class: 'dp-stack eo-entry' }, disp, h('div', { class: 'eo-pad' }, keys.map((k) => h('button', { class: 'dp-btn' + (k === 'OK' ? ' primary' : ''), onclick: () => press(k) }, k)))), get value() { return val; } };
  }
  function cubePuzzle(k, puz) {
    return new Promise((res) => {
      let finished = false, timer = null, entry = null;
      const t0 = performance.now();
      const finish = (ans) => {
        if (finished) return; finished = true; if (timer) timer.stop(); keyFn = null;
        const t = Math.min(E.CUBE_LIMIT, Math.round((performance.now() - t0) / 100) / 10);
        res({ answer: ans, time: ans === -1 ? E.CUBE_LIMIT : t });
      };
      const card = stage(h('div', { class: 'dp-row' }, h('h2', { class: 'eo-h dp-grow' }, 'Count the Cubes ' + (k + 1) + '/3')),
        h('div', { class: 'eo-cubewrap', html: cubesSvg(puz.h) }));
      entry = numberEntry(finish);
      timer = DP.timer(E.CUBE_LIMIT, null, () => finish(entry.value ? +entry.value : -1));
      card.firstChild.appendChild(timer.el);
      card.appendChild(entry.el);
    });
  }
  async function mg1() {
    setStage('Game 1 · Cubes');
    await present('mg1intro', {}, { label: 'Start' });
    const puzzles = [0, 1, 2].map((k) => E.genCubes(Math.random, k === 0 ? 3 : 4, k === 0 ? 3 : 4));
    const res = {}; P.forEach((p) => { res[p.id] = { correct: 0, time: 0 }; });
    await all(ids(), async (pid) => {
      for (let k = 0; k < 3; k++) {
        const puz = puzzles[k];
        const bot = () => E.botCubes(s, P[pid], puz);
        const a = isHuman(pid) ? saneTimed(await ask(pid, 'cubes', { k, h: puz.h }, bot), E.CUBE_LIMIT, bot) : bot();
        const ok = a.answer === puz.total;
        res[pid].time += a.time; if (ok) res[pid].correct++;
        if (isHuman(pid)) {
          logTo(pid, 'Cubes ' + (k + 1) + ': ' + puz.total + ' cubes. You said ' + (a.answer === -1 ? 'nothing' : a.answer) + (ok ? ' ✓' : ' ✗') + ' (' + a.time + 's).');
          toastTo(pid, ok ? '✓ Correct: ' + puz.total : '✗ It was ' + puz.total);
          await DP.sleep(700);
        }
      }
    });
    const order = E.rankMG1(s, res);
    humanSeats.forEach((pid) => logTo(pid, 'Cubes ranking: you placed #' + (P[pid].r1 + 1) + '. Fastest: ' + nm(order[0]) + '.'));
    refresh();
    await present('cubesRank', { order, res });
  }

  // ------------------------------------------------------------ rectangles
  function rectPuzzle(puz, title, limit) {
    return new Promise((res) => {
      const R = puz.grid.length, C = puz.grid[0].length;
      let first = null, found = [], active = -1, finished = false;
      const t0 = performance.now();
      const finish = () => {
        if (finished) return; finished = true; timer.stop(); keyFn = null;
        res({ answer: found.length, time: Math.min(limit, Math.round((performance.now() - t0) / 100) / 10) });
      };
      const timer = DP.timer(limit, null, finish);
      const gridEl = h('div', { class: 'dp-board eo-rgrid', style: { gridTemplateColumns: 'repeat(' + C + ', 1fr)' } });
      const chips = h('div', { class: 'eo-chips' });
      const submit = h('button', { class: 'dp-btn primary block', onclick: finish });
      const draw = () => {
        DP.clear(gridEl);
        const act = found[active];
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          const inAct = act && r >= act.r1 && r <= act.r2 && c >= act.c1 && c <= act.c2;
          const n = found.filter((f) => r >= f.r1 && r <= f.r2 && c >= f.c1 && c <= f.c2).length;
          gridEl.appendChild(h('button', {
            class: 'dp-cell eo-rcell' + (first && first[0] === r && first[1] === c ? ' sel' : '') + (inAct ? ' eo-in' : ''),
            'aria-label': 'Row ' + (r + 1) + ' column ' + (c + 1) + ' value ' + puz.grid[r][c],
            onclick: () => tap(r, c),
          }, String(puz.grid[r][c]), n ? h('small', { class: 'eo-badge' }, String(n)) : null));
        }
        DP.clear(chips);
        found.forEach((f, i) => chips.appendChild(h('span', { class: 'eo-chip' + (i === active ? ' on' : '') },
          h('button', { class: 'eo-chipbtn', onclick: () => { active = i; draw(); } }, '#' + (i + 1) + ' ' + (f.r2 - f.r1 + 1) + '×' + (f.c2 - f.c1 + 1)),
          h('button', { class: 'eo-chipx', 'aria-label': 'Remove', onclick: () => { found.splice(i, 1); active = found.length - 1; draw(); } }, '×'))));
        submit.textContent = 'Submit answer: ' + found.length;
      };
      const tap = (r, c) => {
        if (!first) { first = [r, c]; draw(); return; }
        const f = { r1: Math.min(first[0], r), r2: Math.max(first[0], r), c1: Math.min(first[1], c), c2: Math.max(first[1], c) };
        first = null;
        const dup = found.findIndex((x) => x.r1 === f.r1 && x.r2 === f.r2 && x.c1 === f.c1 && x.c2 === f.c2);
        if (dup >= 0) { DP.toast('Already marked'); active = dup; } else { found.push(f); active = found.length - 1; }
        draw();
      };
      const card = stage(h('div', { class: 'dp-row' }, h('h2', { class: 'eo-h dp-grow' }, title), timer.el),
        h('div', { class: 'eo-target' }, 'Target sum: ', h('strong', null, String(puz.target))),
        h('p', { class: 'dp-small dp-muted' }, 'Tap one corner and then the opposite corner to mark a rectangle. Tap the same cell twice to mark a single cell. Numbers on cells show how many of your marks cover them.'),
        gridEl, chips, submit);
      draw();
      keyFn = (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(); } };
      return card;
    });
  }

  const C2_OPTS = [
    { value: 'individual', label: 'Individual', desc: 'Play alone. Correct answer = +7, wrong = −3.' },
    { value: 'team', label: 'Team', desc: 'Team of 3, majority answer. Win splits 7 points, a loss costs up to 4 in total.' }];
  const VOTE_WIN = [
    { value: 'monopolize', label: 'Monopolize', desc: 'Rep +5, other two +1 each.' },
    { value: 'sacrifice', label: 'Sacrifice', desc: 'Rep +1, other two +3 each.' }];
  const VOTE_LOSE = [
    { value: 'sacrifice', label: 'Sacrifice', desc: 'Rep −3, the others lose nothing.' },
    { value: 'punish', label: 'Punish', desc: 'Rep loses nothing, other two −2 each.' }];
  const C33_OPTS = [
    { value: 'challenge', label: 'Challenge', desc: 'Race on one more rectangle puzzle. Fastest correct answer wins +3 pieces. Every other challenger loses 3 points.' },
    { value: 'safety', label: 'Safety', desc: 'Sit out and lose 1 point.' }];

  async function mg2() {
    setStage('Choice 2');
    await all(ids(), async (pid) => {
      P[pid].c.c2 = await askChoice(pid, 'Choice 2: Individual or Team?', 'Next up is <b>Count the Rectangles</b>.', C2_OPTS, () => E.botChoice2(s, P[pid]));
    });
    const { teams, forced } = E.formTeams(s, P.filter((p) => p.c.c2 === 'team').map((p) => p.id));
    forced.forEach((pid) => { P[pid].c.c2 = 'individual'; });
    const solos = P.filter((p) => p.c.c2 === 'individual').map((p) => p.id);
    logAll('Individual: ' + solos.map(nm).join(', ') + '.');
    teams.forEach((t, i) => logAll('Team ' + (i + 1) + ': ' + t.members.map(nm).join(', ') + ' (rep ' + nm(t.rep) + ').'));
    if (forced.length) logAll('Not enough for a full team: ' + forced.map(nm).join(', ') + ' moved to Individual.');
    await present('mg2intro', { teams, forced }, { label: 'Start' });
    setStage('Game 2 · Rectangles');
    const puz = E.genRects(Math.random);
    const ans = {};
    await all(ids(), async (pid) => {
      const bot = () => E.botRects(s, P[pid], puz);
      const a = isHuman(pid) ? saneTimed(await ask(pid, 'rects', { puz: { grid: puz.grid, target: puz.target }, title: 'Count the Rectangles' }, bot), E.RECT_LIMIT, bot) : bot();
      ans[pid] = a.answer;
      if (isHuman(pid)) logTo(pid, 'Rectangles: target ' + puz.target + ', there were ' + puz.count + '. You answered ' + a.answer + (a.answer === puz.count ? ' ✓' : ' ✗') + '.');
    });
    const rows = [];
    solos.forEach((pid) => {
      const won = ans[pid] === puz.count;
      E.applySolo(s, pid, won);
      rows.push({ pid, cells: [nm(pid), String(ans[pid]), won ? 'Win +7' : 'Loss −3'] });
    });
    const outcomes = teams.map((t) => ({ t, ta: E.teamAnswer(t, ans) }));
    outcomes.forEach(({ t, ta }) => rows.push({ members: t.members, cells: ['Team ' + (teams.indexOf(t) + 1), t.members.map((m) => ans[m]).join('/') + ' → ' + ta, ta === puz.count ? 'Win' : 'Loss'] }));
    const sol = E.listRects(puz.grid, puz.target).map((r) => 'R' + (r.r1 + 1) + 'C' + (r.c1 + 1) + '–R' + (r.r2 + 1) + 'C' + (r.c2 + 1)).join(' · ');
    solos.forEach((pid) => logAll(nm(pid) + (ans[pid] === puz.count ? ' wins solo (+7).' : ' loses solo (−3).')));
    refresh();
    await present('rectRes', { count: puz.count, sol, rows });

    // Choice 3-1 / 3-2: each team votes (teams in parallel)
    await Promise.all(outcomes.map(async ({ t, ta }) => {
      const won = ta === puz.count;
      const votes = {};
      await all(t.members, async (m) => {
        const bot = () => (won ? E.botVoteWin(s, P[m], t) : E.botVoteLose(s, P[m], t));
        if (!isHuman(m)) { votes[m] = bot(); return; }
        const repName = t.rep === m ? 'You are' : esc(nm(t.rep)) + ' is';
        votes[m] = won
          ? await askChoice(m, 'Choice 3-1: your team won!', repName + ' the rep. Vote on how to split 7 points:', VOTE_WIN, bot, 'Choice 3-1')
          : await askChoice(m, 'Choice 3-2: your team lost.', repName + ' the rep. Vote on who takes the penalty:', VOTE_LOSE, bot, 'Choice 3-2');
      });
      const vs = t.members.map((m) => votes[m]);
      const opt = won ? E.majority(vs, 'monopolize', 'sacrifice') : E.majority(vs, 'punish', 'sacrifice');
      E.applyTeam(s, t, won, opt);
      logAll('Team ' + (teams.indexOf(t) + 1) + ' (' + (won ? 'won' : 'lost') + ') votes ' + t.members.map((m) => nm(m) + ': ' + votes[m]).join(', ') + ' → ' + opt.toUpperCase() + '.');
      refresh();
      const hm = t.members.filter(isHuman);
      if (hm.length) {
        await present('teamDecision', { opt, rows: t.members.map((m) => ({ pid: m, cells: [(m === t.rep ? '★ ' : '') + nm(m), votes[m], String(P[m].points)] })) }, { to: hm });
      }
    }));

    // Choice 3-3
    if (solos.length) {
      setStage('Choice 3-3');
      await all(solos, async (pid) => {
        P[pid].c.c33 = await askChoice(pid, 'Choice 3-3: Challenge or Safety?', 'All Individual players choose.', C33_OPTS, () => E.botChoice33(s, P[pid]));
      });
    }
    let racers = solos.filter((pid) => P[pid].c.c33 === 'challenge');
    const penal = racers.length > 0;
    solos.filter((pid) => P[pid].c.c33 === 'safety').forEach((pid) => E.addPoints(s, pid, -1, 'Safety'));
    if (solos.length) logAll('Safety: ' + (solos.filter((pid) => P[pid].c.c33 === 'safety').map(nm).join(', ') || 'nobody') + ' (−1). Challenge: ' + (racers.map(nm).join(', ') || 'nobody') + '.');
    if (!racers.length) { racers = teams.map((t) => t.rep); if (racers.length) logAll('Nobody challenged, so the team reps race instead with no penalty.'); }
    refresh();
    if (racers.length) {
      setStage('Final round');
      const rp = E.genRects(Math.random);
      const watchers = humanSeats.filter((pid) => !racers.includes(pid));
      if (watchers.length) await present('raceWatch', { racers }, { to: watchers, wait: [] });
      const entries = [];
      await all(racers, async (pid) => {
        const bot = () => E.botRects(s, P[pid], rp);
        let m;
        if (isHuman(pid)) {
          await present('raceIntro', { racers, penal }, { to: [pid], label: 'Start' });
          m = saneTimed(await ask(pid, 'rects', { puz: { grid: rp.grid, target: rp.target }, title: 'Rectangle race' }, bot), E.RECT_LIMIT, bot);
        } else m = bot();
        entries.push({ pid, answer: m.answer, time: m.time });
      });
      if (!racers.some(isHuman)) await DP.sleep(1200);
      entries.sort((a, b) => a.pid - b.pid); // stable input for raceWinner's tie-break
      const w = E.raceWinner(entries, rp.count);
      if (w != null) E.addPieces(s, w, 3, 'Race');
      if (penal) racers.forEach((pid) => { if (pid !== w) E.addPoints(s, pid, -3, 'Race loss'); });
      entries.sort((a, b) => a.time - b.time);
      logAll('Race (answer ' + rp.count + '): ' + (w == null ? 'nobody was correct.' : nm(w) + ' wins +3 pieces.') + (penal ? ' Other challengers −3.' : ''));
      refresh();
      await present('raceRes', { w, count: rp.count, entries });
    }
  }

  // ------------------------------------------------------------ choice 4
  const C4_OPTS = [
    { value: 'good', label: 'Greater Good', desc: 'Vote toward +1 piece for every player.' },
    { value: 'personal', label: 'Personal Gain', desc: '+5 points for you, guaranteed.' }];
  async function choice4() {
    setStage('Choice 4');
    await all(ids(), async (pid) => {
      P[pid].c.c4 = await askChoice(pid, 'Choice 4: Greater Good or Personal Gain?', 'If <b>' + E.GOOD_NEEDED + ' or more</b> of the 9 players choose Greater Good, everyone gets +1 piece (including those who didn\'t).', C4_OPTS, () => E.botChoice4(s, P[pid]));
    });
    const n = P.filter((p) => p.c.c4 === 'good').length;
    const good = n >= E.GOOD_NEEDED;
    P.forEach((p) => { if (p.c.c4 === 'personal') E.addPoints(s, p.id, 5, 'Personal Gain'); if (good) E.addPieces(s, p.id, 1, 'Greater Good'); });
    logAll('Greater Good: ' + n + '/9 votes, so it ' + (good ? 'PASSES and everyone gets +1 piece.' : 'FAILS.') + ' Personal Gain: ' + (P.filter((p) => p.c.c4 === 'personal').map((p) => p.name).join(', ') || 'nobody') + ' (+5).');
    refresh();
    await present('c4res', { good, n, rows: P.map((p) => ({ pid: p.id, cells: [p.name, p.c.c4 === 'good' ? '🤝 Greater Good' : '💰 Personal'] })) });
  }

  // ------------------------------------------------------------ grass
  function boardEl(board, o) {
    o = o || {};
    const ghost = new Map();
    (o.ghost || []).forEach(([r, c]) => ghost.set(r + ',' + c, true));
    const el = h('div', { class: 'dp-board eo-gboard', style: { gridTemplateColumns: 'repeat(' + E.BOARD + ', 1fr)' } });
    for (let r = 0; r < E.BOARD; r++) for (let c = 0; c < E.BOARD; c++) {
      const cell = board[r][c];
      const g = ghost.has(r + ',' + c);
      const st = {};
      if (cell.tile != null) { st.background = DP.COLORS[cell.tile % DP.COLORS.length]; st.color = '#111'; }
      el.appendChild(h('button', {
        class: 'dp-cell eo-gcell' + (g ? (o.ghostOk ? ' eo-ghost-ok' : ' eo-ghost-bad') : '') + (cell.tile === ME ? ' eo-mine' : ''),
        style: st, 'aria-label': 'Row ' + (r + 1) + ' column ' + (c + 1),
        onclick: o.onCell ? () => o.onCell(r, c) : null,
      }, cell.tree ? '🌳' : cell.tile != null ? nm(cell.tile).slice(0, 2) : '',
      cell.manhole ? h('small', { class: 'eo-mh ' + (cell.manhole > 0 ? 'plus' : 'minus') }, cell.manhole > 0 ? '+1' : '−1') : null));
    }
    return el;
  }
  function tileEl(cells, onTap, cutSet) {
    const R = Math.max(...cells.map((c) => c[0])) + 1, C = Math.max(...cells.map((c) => c[1])) + 1;
    const el = h('div', { class: 'eo-tile', style: { gridTemplateColumns: 'repeat(' + C + ', ' + (onTap ? 40 : 32) + 'px)' } });
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const i = cells.findIndex((x) => x[0] === r && x[1] === c);
      if (i < 0) el.appendChild(h('span', { class: 'eo-tc empty' }));
      else el.appendChild(h(onTap ? 'button' : 'span', { class: 'eo-tc' + (cutSet && cutSet.has(i) ? ' cut' : ''), onclick: onTap ? () => onTap(i) : null, 'aria-label': onTap ? 'Toggle cut' : null }));
    }
    return el;
  }
  function pickCell(title, sub, board, ok) {
    return new Promise((res) => {
      const draw = () => {
        stage(h('h2', { class: 'eo-h' }, title), h('p', { class: 'dp-small dp-muted' }, sub),
          boardEl(board, { onCell: (r, c) => { if (ok(r, c)) res({ r, c }); else DP.toast('Pick an empty cell'); } }));
      };
      draw();
    });
  }
  function humanPlace(board, tile, ch) {
    return new Promise((res) => {
      let full = tile.cells.map((c) => [c[0], c[1]]);
      const cut = new Set();
      let anchor = null;
      const kept = () => full.filter((_, i) => !cut.has(i));
      const offset = () => {
        const R = Math.max(...full.map((c) => c[0])), C = Math.max(...full.map((c) => c[1]));
        return [anchor[0] - Math.floor(R / 2), anchor[1] - Math.floor(C / 2)];
      };
      const ghost = () => { if (!anchor) return []; const [a, b] = offset(); return kept().map(([r, c]) => [r + a, c + b]); };
      const valid = () => anchor && E.canPlace(board, kept(), ...offset());
      // transforms keep cut indexes aligned because we map cells in place, then re-normalise all of them together
      const norm = (cells) => { const mr = Math.min(...cells.map((c) => c[0])), mc = Math.min(...cells.map((c) => c[1])); return cells.map(([r, c]) => [r - mr, c - mc]); };
      const rot = () => { full = norm(full.map(([r, c]) => [c, -r])); draw(); };
      const flp = () => { full = norm(full.map(([r, c]) => [r, -c])); draw(); };
      const toggleCut = (i) => {
        if (ch.c6 !== 'defensive') return;
        const next = new Set(cut); if (next.has(i)) next.delete(i); else next.add(i);
        if (!E.validCut(full, [...next])) { DP.toast('Cut up to 2 adjacent squares; the tile must stay connected'); return; }
        cut.clear(); next.forEach((x) => cut.add(x)); draw();
      };
      const place = () => { if (!valid()) { DP.toast('That spot is blocked'); return; } keyFn = null; res({ abs: ghost(), cut: cut.size }); };
      const giveUp = async () => {
        const ok = await DP.confirm('Give up?', '<p>Your tile won\'t be placed.' + (ch.c6 === 'aggressive' ? ' As Aggressive you lose 4 points.' : '') + '</p>');
        if (ok) { keyFn = null; res(null); }
      };
      const draw = () => {
        const possible = E.placements(board, E.normCells(kept())).length > 0;
        stage(h('h2', { class: 'eo-h' }, 'Your turn: lay your grass'),
          h('p', { class: 'dp-small dp-muted' }, 'Tap the board to position the tile (centred on the cell you tap), then press Place. ' + (ch.c6 === 'defensive' ? 'Defensive: tap squares of the tile below to cut them (up to 2 adjacent ones).' : '') + ' Keys: arrows move, R rotates, F flips, Enter places.'),
          boardEl(board, { ghost: ghost(), ghostOk: valid(), onCell: (r, c) => { if (anchor && anchor[0] === r && anchor[1] === c && valid()) place(); else { anchor = [r, c]; draw(); } } }),
          h('div', { class: 'dp-row eo-tilerow' }, tileEl(full, ch.c6 === 'defensive' ? toggleCut : null, cut),
            h('div', { class: 'dp-small' }, 'Value ' + tile.value + (ch.c6 === 'aggressive' ? ' (×2)' : ''), h('br'), kept().length + ' squares',
              possible ? null : h('div', { class: 'eo-warn' }, 'No legal spot for this shape' + (ch.c6 === 'defensive' && cut.size < 2 ? ', so try cutting.' : '.')))),
          h('div', { class: 'dp-row' },
            h('button', { class: 'dp-btn', onclick: rot }, '⟳ Rotate'),
            h('button', { class: 'dp-btn', onclick: flp }, '⇋ Flip'),
            h('button', { class: 'dp-btn primary', onclick: place, disabled: !valid() }, 'Place'),
            h('button', { class: 'dp-btn ghost', onclick: giveUp }, 'Give up')));
        keyFn = (e) => {
          const k = e.key.toLowerCase();
          const mv = { arrowup: [-1, 0], arrowdown: [1, 0], arrowleft: [0, -1], arrowright: [0, 1] }[k];
          if (mv) { e.preventDefault(); anchor = anchor ? [anchor[0] + mv[0], anchor[1] + mv[1]] : [3, 3]; draw(); }
          else if (k === 'r') rot(); else if (k === 'f') flp(); else if (k === 'enter') { e.preventDefault(); place(); }
        };
      };
      draw();
    });
  }
  /** A placement sent by a remote seat: right shape (whole tile, or a legal Defensive cut) on free cells. */
  function validPlacement(board, tile, ch, abs) {
    if (!Array.isArray(abs) || !abs.length || !abs.every((c) => Array.isArray(c) && c.length === 2 && Number.isInteger(c[0]) && Number.isInteger(c[1]))) return false;
    if (!E.canPlace(board, abs, 0, 0)) return false;
    const key = JSON.stringify(E.normCells(abs));
    const variants = [tile.cells].concat(ch.c6 === 'defensive' ? E.cutVariants(tile.cells).map((v) => v.cells) : []);
    return variants.some((v) => E.orientations(v).some((o) => JSON.stringify(o) === key));
  }

  const C5_OPTS = [
    { value: 'points', label: 'Points', desc: '+5 points now, but you make Choices 6–8 before you see your tile.' },
    { value: 'info', label: 'Information', desc: 'See your tile first, then make Choices 6–8.' }];
  const C6_OPTS = [
    { value: 'aggressive', label: 'Aggressive', desc: 'Tile value ×2 if you place it, −4 if you don\'t.' },
    { value: 'defensive', label: 'Defensive', desc: 'You may cut 1 square, or 2 adjacent squares, off your tile.' }];
  const C7_OPTS = [
    { value: 'winwin', label: 'Win-win', desc: 'Pick a partner. Touching edges become points: you get half rounded up, they get half rounded down.' },
    { value: 'containment', label: 'Containment', desc: '+5 if you place your tile and ' + E.CONTAIN_MAX + ' or fewer tiles get placed.' }];
  const C8_OPTS = [
    { value: 'tree', label: 'Street Tree', desc: 'Block one empty cell.' },
    { value: 'manhole', label: 'Manhole', desc: 'Put a +1 or −1 marker on a cell. Covering it scores that.' }];
  const MH_OPTS = [{ value: 1, label: '+1 manhole', desc: 'Whoever covers it gains 1.' }, { value: -1, label: '−1 manhole', desc: 'Whoever covers it loses 1.' }];

  async function choices678(pid, tile, knows) {
    const b = E.botChoices678(s, P[pid], tile, knows); // what the bot would do if this seat drops
    const c6 = await askChoice(pid, 'Choice 6: Aggressive or Defensive?', null, C6_OPTS, () => b.c6);
    const c7 = await askChoice(pid, 'Choice 7: Win-win or Containment?', null, C7_OPTS, () => b.c7);
    let partner = null;
    if (c7 === 'winwin') {
      const order = E.grassOrder(s);
      const opts = order.filter((x) => x !== pid).map((x) => ({ value: x, label: nm(x), desc: 'Places ' + (order.indexOf(x) + 1) + (['st', 'nd', 'rd'][order.indexOf(x)] || 'th') }));
      partner = await askChoice(pid, 'Choose your Win-win partner', 'Turn order: ' + order.map((x, i) => (i + 1) + '. ' + esc(nm(x))).join(', '), opts,
        () => (b.partner != null && b.partner !== pid ? b.partner : opts[0].value));
    }
    const c8 = await askChoice(pid, 'Choice 8: Street Tree or Manhole?', null, C8_OPTS, () => b.c8);
    return { c6, c7, partner, c8 };
  }
  async function mg3() {
    setStage('Choice 5');
    const order = E.grassOrder(s);
    await all(ids(), async (pid) => {
      P[pid].c.c5 = await askChoice(pid, 'Choice 5: Points or Information?', 'Mini-game 3 is <b>Lay the Grass</b> on a ' + E.BOARD + '×' + E.BOARD + ' board. You place ' + (order.indexOf(pid) + 1) + ' of 9.', C5_OPTS, () => E.botChoice5(s, P[pid]));
    });
    P.forEach((p) => { if (p.c.c5 === 'points') E.addPoints(s, p.id, 5, 'Choice 5 points'); });
    logAll('Points (+5): ' + (P.filter((p) => p.c.c5 === 'points').map((p) => p.name).join(', ') || 'nobody') + '. Information: ' + (P.filter((p) => p.c.c5 === 'info').map((p) => p.name).join(', ') || 'nobody') + '.');
    refresh();
    const info = {};
    P.forEach((p) => { info[p.id] = { tile: E.genTile(Math.random), choices: null, abs: null }; });
    setStage('Choices 6–8');
    await all(ids(), async (pid) => {
      const knows = P[pid].c.c5 === 'info';
      if (!isHuman(pid)) { info[pid].choices = E.botChoices678(s, P[pid], info[pid].tile, knows); return; }
      if (!knows) info[pid].choices = await choices678(pid, info[pid].tile, false);
      await present('myTile', { tile: info[pid].tile, order }, { to: [pid], label: knows ? 'Make choices 6–8' : 'Continue' });
      if (knows) info[pid].choices = await choices678(pid, info[pid].tile, true);
    });
    const board = E.newBoard();

    setStage('Game 3 · Grass');
    for (const kind of ['manhole', 'tree']) {
      for (const pid of order) {
        if (info[pid].choices.c8 !== kind) continue;
        let o;
        if (isHuman(pid)) {
          const others = humanSeats.filter((x) => x !== pid);
          if (others.length) await present('obstacle', { board, text: nm(pid) + ' is placing a ' + (kind === 'tree' ? 'tree' : 'manhole') + '…' }, { to: others, wait: [] });
          const bo = E.botObstacle(s, P[pid], board, kind);
          let sg = 0;
          if (kind === 'manhole') sg = await askChoice(pid, 'Your manhole', 'Which marker?', MH_OPTS, () => bo.sign);
          let cell = await ask(pid, 'cell', { title: kind === 'tree' ? 'Place your street tree 🌳' : 'Place your ' + (sg > 0 ? '+1' : '−1') + ' manhole', sub: 'Tap an empty cell.', board }, () => ({ r: bo.r, c: bo.c }));
          if (!cell || !Number.isInteger(cell.r) || !Number.isInteger(cell.c) || !E.canObstacle(board, cell.r, cell.c)) cell = { r: bo.r, c: bo.c };
          o = { r: cell.r, c: cell.c, sign: sg };
        } else {
          o = E.botObstacle(s, P[pid], board, kind);
          await present('obstacle', { board, text: nm(pid) + ' places a ' + (kind === 'tree' ? 'tree' : (o.sign > 0 ? '+1' : '−1') + ' manhole') + '…' }, { wait: [], ms: 550 });
        }
        E.applyObstacle(board, o, kind);
        logAll(nm(pid) + ' placed a ' + (kind === 'tree' ? 'tree 🌳' : (o.sign > 0 ? '+1' : '−1') + ' manhole') + ' at row ' + (o.r + 1) + ', col ' + (o.c + 1) + '.');
      }
    }
    const placed = {};
    for (const pid of order) {
      let r;
      const bot = () => E.botPlace(s, P[pid], board, info[pid].tile, info[pid].choices, placed);
      if (isHuman(pid)) {
        const others = humanSeats.filter((x) => x !== pid);
        if (others.length) await present('placing', { board, pid }, { to: others, wait: [] });
        r = await ask(pid, 'place', { board, tile: info[pid].tile, ch: info[pid].choices }, bot);
        if (remote(pid) && r && !validPlacement(board, info[pid].tile, info[pid].choices, r.abs)) r = bot();
      } else {
        await present('placing', { board, pid }, { wait: [], ms: 600 });
        r = bot();
      }
      if (r) {
        E.place(board, pid, r.abs); info[pid].abs = r.abs; placed[pid] = r.abs;
        const nCut = Array.isArray(r.cut) ? r.cut.length : (+r.cut || 0);
        logAll(nm(pid) + ' placed a ' + r.abs.length + '-square tile' + (nCut ? ' (cut ' + nCut + ')' : '') + '.');
      } else logAll(nm(pid) + (isHuman(pid) ? ' gave up: no tile placed.' : ' could not fit their tile.'));
      await present('grass', { board }, { wait: [], ms: isHuman(pid) ? 200 : 450 });
    }
    const before = P.map((p) => p.points);
    const g = E.scoreGrass(s, board, info);
    logAll(g.placedCount + '/9 tiles placed, so Containment ' + (g.placedCount <= E.CONTAIN_MAX ? 'PAYS.' : 'does not pay.'));
    refresh();
    await present('grassRes', {
      placedCount: g.placedCount, board,
      rows: P.map((p) => {
        const ch = info[p.id].choices;
        return { pid: p.id, cells: [p.name,
          (p.c.c5 === 'info' ? 'Info' : 'Pts') + ' · ' + (ch.c6 === 'aggressive' ? 'Agg' : 'Def') + ' · ' + (ch.c7 === 'winwin' ? 'WW→' + nm(ch.partner) : 'Cont'),
          info[p.id].abs ? '✓ ' + info[p.id].tile.value : '✗', sign(p.points - before[p.id])] };
      }),
    });
  }

  // ------------------------------------------------------------ choice 9
  async function choice9() {
    setStage('Choice 9');
    const paid = {};
    await all(ids(), async (pid) => {
      const p = P[pid];
      if (!isHuman(pid)) { paid[pid] = E.botPay(s, p); return; }
      const opts = [];
      for (let k = 0; k <= p.pieces; k++) opts.push({ value: k, label: 'Pay ' + k + ' 🧩', desc: k === 0 ? 'Keep all your pieces.' : 'You keep ' + (p.pieces - k) + '.' });
      paid[pid] = await askChoice(pid, 'Choice 9: 1 or 2 eliminations?', 'If everyone together pays <b>' + E.SAVE_PIECES + ' or more</b> pieces, only 1 player goes to prison. Otherwise 2 do. You have ' + p.pieces + ' 🧩 and are #' + pos(pid) + ' in the standings.', opts,
        () => Math.min(p.pieces, E.botPay(s, p)));
    });
    let total = 0;
    P.forEach((p) => { const x = paid[p.id]; p.c.paid = x; total += x; E.addPieces(s, p.id, -x, 'Choice 9'); });
    const elims = total >= E.SAVE_PIECES ? 1 : 2;
    logAll('Pieces paid: ' + total + '/' + E.SAVE_PIECES + ', so ' + elims + ' elimination' + (elims > 1 ? 's.' : '.'));
    refresh();
    // each seat only learns its own payment and the total
    await all(humanSeats, (pid) => present('c9res', { total, elims, mine: paid[pid] }, { to: [pid] }));
    return elims;
  }

  // ------------------------------------------------------------ poker
  function cardFace(card, letter) {
    return h('div', { class: 'dp-cardface eo-pc' + (E.isRed(card) ? ' red' : '') }, E.cardLabel(card), letter ? h('small', null, letter) : null);
  }
  function ladderEl(L, hl) {
    const spent = new Set(L.spent);
    return h('ol', { class: 'eo-ladder' }, L.order.map((pid, i) => h('li', {
      class: (i >= E.N - L.k ? 'danger' : '') + (pid === ME ? ' eo-me' : '') + (hl && hl.includes(pid) ? ' hl' : ''),
    }, h('span', null, (i + 1) + '. ' + nm(pid)), h('span', { class: 'dp-small dp-muted' }, (spent.has(pid) ? 'lost ' : '') + P[pid].points + 'p'))));
  }
  function humanPick(L, active, def, comm) {
    return new Promise((res) => {
      const sel = [];
      const draw = () => {
        const lock = h('button', { class: 'dp-btn primary block', disabled: sel.length !== 2, onclick: () => { keyFn = null; res(sel.slice()); } }, sel.length === 2 ? 'Lock in ' + sel.map((i) => E.LETTERS[i]).join(' + ') : 'Pick 2 letters');
        stage(h('h2', { class: 'eo-h' }, nm(active) + ' vs ' + nm(def)),
          h('div', { class: 'dp-small dp-muted' }, 'Community cards. Add 2 cards from the grid to make your best hand:'),
          h('div', { class: 'dp-row eo-comm' }, comm.map((c) => cardFace(c))),
          h('div', { class: 'eo-pgrid' }, E.LETTERS.map((L2, i) => h('button', { class: 'dp-cardface back eo-pc eo-pback' + (sel.includes(i) ? ' on' : ''), onclick: () => toggle(i), 'aria-label': 'Card ' + L2 }, h('span', null, L2)))),
          lock);
        keyFn = onKey;
      };
      const toggle = (i) => {
        const j = sel.indexOf(i);
        if (j >= 0) sel.splice(j, 1); else { if (sel.length === 2) sel.shift(); sel.push(i); }
        draw();
      };
      const onKey = (e) => {
        const i = E.LETTERS.indexOf(e.key.toUpperCase());
        if (e.key.length === 1 && i >= 0) toggle(i);
        else if (e.key === 'Enter' && sel.length === 2) { e.preventDefault(); keyFn = null; res(sel.slice()); }
      };
      draw();
    });
  }
  function memorize(grid) {
    return new Promise((res) => {
      let done = false;
      const fin = () => { if (done) return; done = true; t.stop(); keyFn = null; res(null); };
      const t = DP.timer(E.MEMO_SECONDS, null, fin);
      stage(h('div', { class: 'dp-row' }, h('h2', { class: 'eo-h dp-grow' }, 'Memorise!'), t.el),
        h('div', { class: 'eo-pgrid' }, grid.map((card, i) => cardFace(card, E.LETTERS[i]))),
        h('button', { class: 'dp-btn block', onclick: fin }, 'I\'m ready'));
    });
  }
  const validPick = (pk) => Array.isArray(pk) && pk.length === 2 && pk.every((i) => Number.isInteger(i) && i >= 0 && i < 16) && pk[0] !== pk[1];
  const C10_OPTS = [
    { value: 'ladder', label: 'Ladder', desc: 'The active player challenges the player directly above and keeps going until they lose.' },
    { value: 'nomination', label: 'Nomination', desc: 'The active player picks any higher player and may stop after a win. A losing challenger drops one place, and the defender gets +1 piece.' }];
  const STOP_OPTS = [
    { value: true, label: 'Stop here', desc: 'End your turn safely.' },
    { value: false, label: 'Nominate again', desc: 'Challenge someone higher.' }];

  async function mg4(elims) {
    setStage('Choice 10');
    await all(ids(), async (pid) => {
      P[pid].c.c10 = await askChoice(pid, 'Choice 10: Nomination or Ladder?', 'Majority vote (a tie goes to Ladder). Mini-game 4 is a <b>Memory Poker</b> ladder.', C10_OPTS, () => E.botChoice10(s, P[pid]));
    });
    const nNom = P.filter((p) => p.c.c10 === 'nomination').length;
    const lmode = nNom * 2 > E.N ? 'nomination' : 'ladder';
    logAll('Choice 10: ' + nNom + ' Nomination vs ' + (E.N - nNom) + ' Ladder, so ' + lmode.toUpperCase() + '.');
    E.setupPoker(s);
    const L = E.newLadder(s, elims, lmode);
    setStage('Game 4 · Poker');
    await present('pokerIntro', { mode: lmode, elims, L: ladderData(L) }, { label: 'Show the cards' });
    await all(humanSeats, (pid) => ask(pid, 'memo', { grid: s.grid }, () => null));
    logAll('The cards are turned face down.');

    let active;
    while ((active = E.nextActive(L)) != null) {
      logAll(nm(active) + ' is now the active player (#' + (L.order.indexOf(active) + 1) + ').');
      for (;;) {
        const p = L.order.indexOf(active);
        let def;
        if (lmode === 'ladder') def = L.order[p - 1];
        else if (isHuman(active)) {
          const others = humanSeats.filter((x) => x !== active);
          if (others.length) await present('nominating', { active, L: ladderData(L) }, { to: others, wait: [] });
          const opts = L.order.slice(0, p).map((pid, i) => ({ value: pid, label: '#' + (i + 1) + ' ' + nm(pid), desc: P[pid].points + ' pts' + (L.spent.has(pid) ? ', has lost a match' : '') })).reverse();
          def = await askChoice(active, 'Nominate an opponent', 'You are #' + (p + 1) + '. Win and you swap places with them.', opts, () => E.botNominate(s, L, active));
        } else def = E.botNominate(s, L, active);
        const comm = E.community(s);
        const involved = [active, def].filter(isHuman);
        const watchers = humanSeats.filter((x) => !involved.includes(x));
        if (involved.length && watchers.length) await present('matchWait', { active, def, comm, L: ladderData(L) }, { to: watchers, wait: [] });
        const picks = {};
        await all([active, def], async (pid) => {
          const bot = () => E.botPokerPick(s, P[pid], comm);
          let pk = isHuman(pid) ? await ask(pid, 'pick', { active, def, comm }, bot) : bot();
          if (!validPick(pk)) pk = bot();
          picks[pid] = pk;
        });
        const pa = picks[active], pd = picks[def];
        const m = E.pokerMatch(s, active, def, comm, pa, pd);
        E.reveal(s, pa.concat(pd));
        const r = E.applyLadder(s, L, active, def, m.winner);
        const line = nm(active) + ' [' + pa.map((i) => E.LETTERS[i] + ' ' + E.cardLabel(s.grid[i])).join(', ') + ': ' + E.HAND_NAMES[m.ha[0]] + '] vs ' +
          nm(def) + ' [' + pd.map((i) => E.LETTERS[i] + ' ' + E.cardLabel(s.grid[i])).join(', ') + ': ' + E.HAND_NAMES[m.hd[0]] + '] → ' + nm(m.winner) + ' wins' + (E.cmpHand(m.ha, m.hd) === 0 ? ' (tie to defender)' : '') + '.';
        logAll(line);
        refresh();
        await present('matchRes', {
          winner: m.winner, active, def, comm, ha: m.ha[0], hd: m.hd[0], L: ladderData(L),
          pa: pa.map((i) => ({ i, card: s.grid[i] })), pd: pd.map((i) => ({ i, card: s.grid[i] })),
        }, { wait: involved, ms: involved.length ? 0 : 1600 });
        if (r === 'end') break;
        if (lmode === 'nomination') {
          let stop;
          if (isHuman(active)) {
            const np = L.order.indexOf(active);
            stop = await askChoice(active, 'You won! Keep going?', 'You are now #' + (np + 1) + (np >= E.N - L.k ? ', still in the danger zone.' : ', out of the danger zone.'), STOP_OPTS, () => E.botStop(L, active));
          } else stop = E.botStop(L, active);
          if (stop) { L.spent.add(active); logAll(nm(active) + ' stops.'); break; }
        }
      }
    }
    return L;
  }

  // ------------------------------------------------------------ screens (shared by host and LAN clients)
  const SCREENS = {
    wait: (d) => [h('p', { class: 'dp-muted' }, d.text || 'Waiting for other players…')],
    intro: () => [h('h2', { class: 'eo-h' }, 'Either Or'),
      h('p', null, 'You and 8 rivals play 4 mini-games, each wrapped in either/or choices. Collect points to start high on the final Memory Poker ladder. The bottom of that ladder goes to prison.'),
      h('p', { class: 'dp-small dp-muted' }, 'Tap Rules at the top any time for the full rules. Standings shows everyone\'s points.')],
    mg1intro: () => [h('h2', { class: 'eo-h' }, 'Mini-game 1: Count the Cubes'),
      h('p', null, 'You get 3 stacks with 30 seconds each. Type how many cubes are in each one. Every cube sits on the floor or on another cube.'),
      h('p', { class: 'dp-muted dp-small' }, 'Your rank here breaks ties for the rest of the match and sets the turn order in Lay the Grass.')],
    cubesRank: (d) => [h('h2', { class: 'eo-h' }, 'Cubes ranking'),
      table(['#', 'Player', '✓', 'Time'], d.order.map((pid, i) => ({ pid, cells: [i + 1, nm(pid), d.res[pid].correct + '/3', d.res[pid].time.toFixed(1) + 's'] })))],
    mg2intro: (d) => {
      const myTeam = d.teams.find((t) => t.members.includes(ME));
      return [h('h2', { class: 'eo-h' }, 'Mini-game 2: Count the Rectangles'),
        h('p', null, myTeam ? 'You are on a team with ' + myTeam.members.filter((m) => m !== ME).map(nm).join(' and ') + '. Your rep is ' + (myTeam.rep === ME ? 'you' : nm(myTeam.rep)) + '.'
          : d.forced.includes(ME) ? 'There weren\'t enough players for a full team, so you play Individual.' : 'You are playing Individual.'),
        h('p', { class: 'dp-small dp-muted' }, 'Count every rectangle whose numbers add up to the target. You have ' + E.RECT_LIMIT + ' s.'),
        d.teams.length ? table(['Team', 'Members'], d.teams.map((t, i) => ({ members: t.members, cells: [String(i + 1), t.members.map((m) => (m === t.rep ? '★' : '') + nm(m)).join(', ')] }))) : null];
    },
    rectRes: (d) => [h('h2', { class: 'eo-h' }, 'Answer: ' + d.count + ' rectangles'),
      h('div', { class: 'eo-rects-solution dp-small dp-muted' }, d.sol),
      table(['Who', 'Answer', 'Result'], d.rows)],
    teamDecision: (d) => [h('h2', { class: 'eo-h' }, 'Team decision: ' + d.opt), table(['Member', 'Vote', 'Points'], d.rows)],
    raceWatch: (d) => [h('h2', { class: 'eo-h' }, 'Final round'), h('p', null, d.racers.map(nm).join(', ') + ' race on a new puzzle…')],
    raceIntro: (d) => [h('h2', { class: 'eo-h' }, 'Final round: rectangle race'),
      h('p', null, 'Racing against: ' + d.racers.filter((x) => x !== ME).map(nm).join(', ') + '. The fastest correct answer wins 3 pieces.'),
      d.penal ? h('p', { class: 'dp-small dp-muted' }, 'Every challenger who doesn\'t win loses 3 points.') : h('p', { class: 'dp-small dp-muted' }, 'No penalty in this race.')],
    raceRes: (d) => [h('h2', { class: 'eo-h' }, d.w == null ? 'Nobody solved it' : (d.w === ME ? 'You win the race! +3 🧩' : nm(d.w) + ' wins the race')),
      h('p', null, 'Correct answer: ' + d.count),
      table(['Player', 'Answer', 'Time'], d.entries.map((e) => ({ pid: e.pid, cells: [nm(e.pid), String(e.answer), e.time + 's'] })))],
    c4res: (d) => [h('h2', { class: 'eo-h' }, d.good ? 'Greater Good passes (' + d.n + '/9)' : 'Greater Good fails (' + d.n + '/9)'), table(['Player', 'Choice'], d.rows)],
    myTile: (d) => [h('h2', { class: 'eo-h' }, 'Your tile'),
      h('div', { class: 'dp-row eo-tilerow' }, tileEl(d.tile.cells), h('div', null, 'Value ', h('strong', null, String(d.tile.value)), h('br'), d.tile.cells.length + ' squares')),
      h('p', { class: 'dp-small' }, 'Turn order: ' + d.order.map((pid, i) => (i + 1) + '. ' + nm(pid)).join(', '))],
    obstacle: (d) => [h('h2', { class: 'eo-h' }, 'Obstacles'), h('p', { class: 'dp-small dp-muted' }, d.text), boardEl(d.board)],
    placing: (d) => [h('h2', { class: 'eo-h' }, nm(d.pid) + ' is placing…'), boardEl(d.board)],
    grass: (d) => [h('h2', { class: 'eo-h' }, 'Lay the Grass'), boardEl(d.board)],
    grassRes: (d) => [h('h2', { class: 'eo-h' }, 'Lay the Grass results'),
      h('p', { class: 'dp-small' }, d.placedCount + ' of 9 tiles placed. Containment ' + (d.placedCount <= E.CONTAIN_MAX ? 'pays +5.' : 'fails.')),
      boardEl(d.board), table(['Player', 'C5/6/7', 'Tile', 'Δ'], d.rows)],
    c9res: (d) => [h('h2', { class: 'eo-h' }, d.total + ' pieces paid: ' + d.elims + ' elimination' + (d.elims > 1 ? 's' : '')),
      h('p', null, 'You paid ' + d.mine + '. The bottom ' + d.elims + ' of the Memory Poker ladder go to prison.')],
    pokerIntro: (d) => [h('h2', { class: 'eo-h' }, 'Memory Poker: ' + d.mode),
      h('p', { class: 'dp-small' }, 'The danger zone (red) is the bottom ' + d.elims + '. Next you will memorise 16 cards for ' + E.MEMO_SECONDS + ' seconds.'),
      ladderEl(d.L)],
    nominating: (d) => [h('h2', { class: 'eo-h' }, nm(d.active) + ' is choosing an opponent…'), ladderEl(d.L, [d.active])],
    matchWait: (d) => [h('h2', { class: 'eo-h' }, nm(d.active) + ' vs ' + nm(d.def)),
      h('div', { class: 'dp-small dp-muted' }, 'Community cards:'),
      h('div', { class: 'dp-row eo-comm' }, d.comm.map((c) => cardFace(c))),
      h('p', { class: 'dp-small dp-muted' }, 'Both players are picking 2 letters…'),
      ladderEl(d.L, [d.active, d.def])],
    matchRes: (d) => {
      const involved = d.active === ME || d.def === ME;
      return [h('h2', { class: 'eo-h' }, (d.winner === ME ? 'You win!' : nm(d.winner) + ' wins') + (involved ? '' : ' (' + nm(d.active) + ' vs ' + nm(d.def) + ')')),
        h('div', { class: 'dp-row eo-comm' }, d.comm.map((c2) => cardFace(c2))),
        h('div', { class: 'eo-hands' },
          h('div', null, h('strong', null, nm(d.active)), h('div', { class: 'dp-row' }, d.pa.map((x) => cardFace(x.card, E.LETTERS[x.i]))), h('div', { class: 'dp-small' }, E.HAND_NAMES[d.ha])),
          h('div', null, h('strong', null, nm(d.def)), h('div', { class: 'dp-row' }, d.pd.map((x) => cardFace(x.card, E.LETTERS[x.i]))), h('div', { class: 'dp-small' }, E.HAND_NAMES[d.hd]))),
        ladderEl(d.L, [d.active, d.def])];
    },
    final: (d) => [h('h2', { class: 'eo-h' }, 'Final ladder'),
      table(['#', 'Player', 'Pts', '🧩'], d.rows.map((x, i) => ({ pid: x.pid, cells: [String(i + 1), x.name + (x.elim ? ' ⛓' : ''), String(x.points), String(x.pieces)] })))],
  };
  function showScreen(sc) { return stage(...SCREENS[sc.type](sc.data || {})); }

  const ui = {
    cont: (d) => cont(showScreen(d.screen), d.label),
    choice: (d) => choice(d.title, d.intro, d.opts),
    cubes: (d) => cubePuzzle(d.k, d),
    rects: (d) => rectPuzzle(d.puz, d.title, E.RECT_LIMIT),
    memo: (d) => memorize(d.grid),
    cell: (d) => pickCell(d.title, d.sub, d.board, (r, c) => E.canObstacle(d.board, r, c)),
    place: (d) => humanPlace(d.board, d.tile, d.ch),
    pick: (d) => humanPick(null, d.active, d.def, d.comm),
  };

  // ------------------------------------------------------------ flow
  const C1_OPTS = [
    { value: 'bonus', label: 'Bonus', desc: '+1 piece if you end in the living area.' },
    { value: 'insurance', label: 'Insurance', desc: '+2 pieces if you end in prison.' }];
  async function run() {
    setStage('Choice 1');
    await present('intro', {}, { label: 'Begin' });
    await all(ids(), async (pid) => {
      P[pid].c.c1 = await askChoice(pid, 'Choice 1: Bonus or Insurance?', 'This is settled at the very end of the match.', C1_OPTS, () => E.botChoice1(s, P[pid]));
    });
    logAll('Everyone has locked in Choice 1 (kept secret until the end).');
    await mg1();
    await mg2();
    await choice4();
    await mg3();
    const elims = await choice9();
    const L = await mg4(elims);
    const out = E.finish(s, L);
    refresh();
    logAll('Prison: ' + out.map(nm).join(' & ') + '.');
    logAll('Choice 1 reveal: ' + P.map((p) => p.name + ' ' + (p.c.c1 === 'bonus' ? 'Bonus' : 'Insurance')).join(', ') + '.');
    setStage('Final');
    const res = {
      out, c1: P.map((p) => p.c.c1),
      rows: L.order.map((pid) => ({ pid, name: nm(pid), points: P[pid].points, pieces: P[pid].pieces, elim: !!P[pid].eliminated })),
    };
    if (isNetHost()) {
      humanSeats.forEach((pid) => { if (remote(pid)) { pushView(pid, { type: 'final', data: res }); room.push(seatIds[pid], 'result', res); } });
      showScreen({ type: 'final', data: res });
    }
    showFinal(res);
  }

  /** Result dialog for the seat on this screen (all of it is public by now). */
  function showFinal(r) {
    const row = r.rows.find((x) => x.pid === ME);
    const win = !r.out.includes(ME);
    const c1 = r.c1[ME];
    const nameOf = (pid) => r.rows.find((x) => x.pid === pid).name;
    const finalRows = r.rows.map((x, i) => '<tr' + (x.pid === ME ? ' class="eo-me"' : '') + '><td>' + (i + 1) + '</td><td>' + esc(x.name) + (x.elim ? ' ⛓' : '') + '</td><td>' + x.points + '</td><td>' + x.pieces + '</td></tr>').join('');
    DP.showResult({
      win,
      title: win ? 'You stay in the living area' : 'You are going to prison',
      html: '<p>' + (win ? 'You survived Day 1' : 'You finished in the danger zone') + ' with ' + row.points + ' points and ' + row.pieces + ' pieces' +
        (c1 === 'bonus' ? (win ? ' (Bonus +1 included).' : ' (your Bonus did not pay).') : (win ? ' (your Insurance did not pay).' : ' (Insurance +2 included).')) + '</p>' +
        '<p>Prison: <b>' + r.out.map((x) => esc(nameOf(x))).join(' & ') + '</b></p>' +
        '<table class="eo-table"><thead><tr><th>#</th><th>Player</th><th>Pts</th><th>🧩</th></tr></thead><tbody>' + finalRows + '</tbody></table>',
      onAgain: again,
    });
  }
  function again() {
    if (mode !== 'net') start();
    else if (room.role === 'host') newNetGame();
    else { DP.toast('Waiting for the host to start the next game…'); }
  }

  function buildLayout() {
    keyFn = null;
    DP.clear(app.main);
    statusEl = h('div', { class: 'dp-status' });
    stageEl = h('div', { class: 'eo-stage' });
    const logWrap = h('div');
    app.main.appendChild(h('div', { class: 'dp-stack' }, statusEl, stageEl, logWrap));
    log = DP.log(logWrap);
    stageName = '';
  }
  function setup(names) {
    buildLayout();
    s = E.createGame(names, Math.random);
    P = s.players; me = P[ME];
    P.forEach((p) => { p.isHuman = isHuman(p.id); });
    refresh();
    run().catch((e) => { console.error(e); DP.toast('Something went wrong: ' + e.message, 5000); });
  }

  function start() {
    mode = 'local'; ME = 0; humanSeats = [0]; seatIds = [];
    setup(['You'].concat(DP.botNames(E.N - 1)));
  }

  // ------------------------------------------------------------ LAN host
  function newNetGame() {
    mode = 'net'; ME = 0; gameNo++;
    const people = room.players.slice(0, E.N);
    seatIds = people.map((p) => p.id);
    humanSeats = people.map((_, i) => i);
    const taken = new Set(people.map((p) => p.name));
    const bots = DP.botNames(E.N + people.length).filter((n) => !taken.has(n)).slice(0, E.N - people.length);
    room.push('*', 'result', null);
    setup(people.map((p) => p.name).concat(bots));
  }

  // ------------------------------------------------------------ LAN client: render host views, answer asks
  function netClient() {
    mode = 'net';
    buildLayout();
    waitingStage('Connected. Waiting for ' + room.hostName + ' to start…');
    let seenGame = null;
    const sync = (v) => {
      if (!v) return;
      if (seenGame !== null && v.game !== seenGame) { document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove()); log.clear(); }
      seenGame = v.game;
      ME = v.me; P = v.players; s = { players: P, mg1Order: v.mg1Order }; me = P[ME]; stageName = v.stage || '';
      refresh();
    };
    room.on('view', (d) => { sync(d.view); if (!clientAsk) { if (d.screen && SCREENS[d.screen.type]) showScreen(d.screen); else waitingStage(); } });
    room.on('log', (m) => log.add(m));
    room.on('toast', (m) => { if (m) DP.toast(m); });
    room.on('result', (r) => { if (r && P) showFinal(r); });
    room.on('cancel', () => { if (clientAsk) clientAsk.cancel(); });
    Object.keys(ui).forEach((kind) => room.onAsk(kind, (d) => {
      sync(d.view);
      return new Promise((resolve) => {
        let done = false;
        const fin = (v) => { if (done) return; done = true; clientAsk = null; waitingStage(); resolve(v); };
        clientAsk = { cancel: () => fin(null) };
        ui[kind](d).then(fin);
      });
    }));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-either-or', min: 2, max: 8 });
    if (!r) return start();
    room = r;
    if (room.role === 'host') newNetGame(); else netClient();
  })();
})();
