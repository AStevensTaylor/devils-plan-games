(function () {
  'use strict';
  const { h } = DP;
  const E = window.ScaleEngine;
  const N = E.N;
  const HEX = ['#e0303f', '#ff9a3c', '#f2d04b', '#3fbf7f', '#5aa9ff'];
  const NAMES = E.COLOR_NAMES;
  const KEYS = E.COLOR_KEYS;
  const C = E.DEFAULTS;
  const RANGE_COST = 20;

  const RULES = `
<p><b>Goal (co-operative):</b> your room and two bot rooms must work out the hidden weight of five coloured blocks:
<b>Red, Orange, Yellow, Green, Blue</b>. Every weight is a whole number of grams from 1 to 20. One weight is revealed at the start.
The team wins if any room submits all five weights correctly.</p>
<h3>Setup</h3>
<ul>
<li>Three rooms: <b>You</b> and two bot rooms. The rooms cannot talk to each other. They only share the scale.</li>
<li>Each room has its own supply: 2 blocks of each colour (10 blocks).</li>
<li>There is one shared two-pan scale, and it starts empty. Blocks stay on it from turn to turn.</li>
</ul>
<h3>Turns</h3>
<ul>
<li>Rooms take turns in order (You, then the two bots), for up to ${C.maxTurns / 3} rounds (${C.maxTurns} turns).</li>
<li>On your turn, do exactly one thing: <b>put one block</b> from your supply on the left or right pan, or <b>take one block off</b> the scale
(any block; it goes into your supply).</li>
<li>Every room then sees the reading: <i>left heavier</i>, <i>right heavier</i>, or <i>balanced</i>. Nobody sees by how much.
The log records each reading as the full contents of both pans.</li>
</ul>
<h3>Guessing</h3>
<ul>
<li>Only the room that makes the scale <b>balance</b> (with at least one block on each pan) may guess, and only straight after that move.
It can submit all five weights or pass.</li>
<li>A correct guess wins the match. A wrong guess is a <b>miss</b>. After ${C.maxStrikes} misses the match fails.</li>
</ul>
<h3>Prize pot (score)</h3>
<ul>
<li>The pot starts at ${C.potStart}. It drops by ${C.potPerTurn} for every turn played and by ${C.potPerWrong} for every miss.</li>
<li>You win when the team solves it. The pot left over is your score.</li>
</ul>
<h3>End of game</h3>
<ul><li>The game ends when a guess is correct, after ${C.maxStrikes} misses, or after the last turn.</li></ul>
<h3>House rules (not from the show)</h3>
<ul>
<li>All five weights are <b>different</b> from each other. The room sizes, the supplies, the turn limit, the miss limit and the pot are all invented here.</li>
<li>Bot rooms play sensibly, but they only remember the last ${C.botMemory} readings. A bot guesses when it is sure, and sometimes when it has only 2 or 3 options left. Your full notebook is the team's best asset.</li>
<li><b>Range finder</b> (optional, costs ${RANGE_COST} from the pot, once): for the rest of the game, it shows the lowest and highest weight each colour could still have, based on every reading so far.</li>
<li>Tip: put two different colours on opposite pans to compare them. A balance gives you an exact equation, for example Red + Red = Blue + Yellow.</li>
</ul>
<h3>Controls</h3>
<ul><li>Tap a colour, then tap an action. Keyboard: <b>1–5</b> picks a colour, <b>←/→</b> places it on the left or right pan, and <b>Shift+←/→</b> takes that colour off the left or right pan.</li></ul>`;

  const app = DP.mount({ id: 's1-scale-game', rules: RULES });

  let S = null;          // engine state
  let gameId = 0;
  let sel = 0;
  let busy = false;
  let rangeOn = false;
  let lastResult = null;
  let ui = {};
  let rng = Math.random;

  // ---------- Network play (see docs/ARCHITECTURE.md "Network play") ----------
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room
  let seatIds = [];      // net host: DPNet player id per room seat (null = bot)
  let me = 0;            // room seat shown on this screen (always 0 locally)
  let pending = null;    // net: { kind, resolve } while this screen must act
  const net = () => mode === 'net';
  const isHost = () => net() && room.role === 'host';
  const remote = (i) => isHost() && seatIds[i] != null && seatIds[i] !== 'host';
  /** Grammar helper: true when this room is addressed as "You" in local logs. */
  const isYouLocal = (i) => !net() && i === 0;

  const potNow = () => E.pot(S);

  function swatch(c) {
    return h('span', { class: 'sg-sw', style: { background: HEX[c] }, 'aria-hidden': 'true' }, KEYS[c]);
  }
  function panChips(pan) {
    const out = [];
    for (let c = 0; c < N; c++) if (pan[c] > 0) out.push(h('span', { class: 'sg-chip' }, swatch(c), '×' + pan[c]));
    return out.length ? out : [h('span', { class: 'dp-muted' }, 'empty')];
  }
  function panText(pan) {
    const parts = [];
    for (let c = 0; c < N; c++) if (pan[c] > 0) parts.push((pan[c] > 1 ? pan[c] : '') + KEYS[c]);
    return parts.length ? parts.join('+') : '0';
  }
  const resultWord = (r) => (r === 'L' ? 'Left heavier' : r === 'R' ? 'Right heavier' : 'Balanced');
  const actionText = (a) => (a.type === 'place' ? 'put ' + NAMES[a.color] + ' on the ' + (a.side === 'L' ? 'left' : 'right')
    : 'took ' + NAMES[a.color] + ' off the ' + (a.side === 'L' ? 'left' : 'right'));

  // ---------- Scale SVG ----------
  function scaleSvg(result) {
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
    const svg = el('svg', { viewBox: '0 0 320 190', role: 'img', 'aria-label': 'Scale: ' + (result ? resultWord(result) : 'empty') });
    const ang = result === 'L' ? -9 : result === 'R' ? 9 : 0;
    const rad = ang * Math.PI / 180;
    const px = 160, py = 40, arm = 110;
    // stand
    el('rect', { x: 150, y: 40, width: 20, height: 132, rx: 4, fill: 'var(--border)' }, svg);
    el('rect', { x: 110, y: 170, width: 100, height: 12, rx: 5, fill: 'var(--border)' }, svg);
    // beam
    const g = el('g', { class: 'sg-beam', transform: `rotate(${ang} ${px} ${py})` }, svg);
    el('rect', { x: px - arm - 6, y: py - 4, width: 2 * arm + 12, height: 8, rx: 4, fill: 'var(--muted)' }, g);
    el('circle', { cx: px, cy: py, r: 8, fill: 'var(--gold)' }, svg);
    // pans (hang vertically from the rotated beam ends)
    [['L', -1], ['R', 1]].forEach(([side, dir]) => {
      const ex = px + dir * arm * Math.cos(rad);
      const ey = py + dir * arm * Math.sin(rad);
      const panY = ey + 70;
      el('line', { x1: ex, y1: ey, x2: ex - 42, y2: panY, stroke: 'var(--muted)', 'stroke-width': 1.5 }, svg);
      el('line', { x1: ex, y1: ey, x2: ex + 42, y2: panY, stroke: 'var(--muted)', 'stroke-width': 1.5 }, svg);
      el('path', { d: `M ${ex - 50} ${panY} L ${ex + 50} ${panY} Q ${ex + 44} ${panY + 16} ${ex} ${panY + 16} Q ${ex - 44} ${panY + 16} ${ex - 50} ${panY} Z`, fill: 'var(--surface-2)', stroke: 'var(--muted)', 'stroke-width': 1.5 }, svg);
      // blocks stacked above pan, 6 per row
      const pan = side === 'L' ? S.L : S.R;
      const blocks = [];
      for (let c = 0; c < N; c++) for (let k = 0; k < pan[c]; k++) blocks.push(c);
      const sz = 13, gap = 2, perRow = 6;
      blocks.forEach((c, i) => {
        const row = Math.floor(i / perRow), col = i % perRow;
        const inRow = Math.min(perRow, blocks.length - row * perRow);
        const x0 = ex - (inRow * (sz + gap) - gap) / 2;
        const x = x0 + col * (sz + gap), y = panY - sz - 1 - row * (sz + gap);
        el('rect', { x, y, width: sz, height: sz, rx: 2, fill: HEX[c], stroke: 'rgba(0,0,0,.4)', 'stroke-width': 1 }, svg);
        const t = el('text', { x: x + sz / 2, y: y + sz / 2 + 3.5, 'text-anchor': 'middle', 'font-size': 9, 'font-weight': 700, fill: '#111' }, svg);
        t.textContent = KEYS[c];
      });
    });
    return svg;
  }

  // ---------- Render ----------
  function canAct() {
    if (!S || S.over) return false;
    if (net()) return !!pending && pending.kind === 'act' && S.current === me;
    return S.current === 0 && !busy;
  }
  function onAction(a) {
    if (!net()) return humanAct(a);
    if (!canAct() || !E.isLegal(S, me, a)) return;
    const r = pending.resolve; pending = null; r(a);
  }

  function render() {
    if (!S || !ui.status) return;
    const myRoom = S.rooms[me];
    const myTurn = canAct();
    const round = Math.min(C.maxTurns / 3, Math.floor(S.turn / 3) + 1);

    DP.clear(ui.status).append(
      ...(net() ? [h('span', { class: 'dp-pill accent' }, 'You: ' + myRoom.name)] : []),
      h('span', { class: 'dp-pill' }, `Round ${round}/${C.maxTurns / 3}`),
      h('span', { class: 'dp-pill' + (S.current === me && !S.over ? ' accent' : '') }, S.over ? 'Game over' : (S.current === me ? 'Your turn' : S.rooms[S.current].name + "'s turn")),
      h('span', { class: 'dp-pill' }, '💰 ' + potNow()),
      h('span', { class: 'dp-pill' + (S.strikes ? ' bad' : '') }, `Misses ${S.strikes}/${C.maxStrikes}`));

    DP.clear(ui.scale).append(
      scaleSvg(lastResult),
      h('div', { class: 'sg-reading' + (lastResult === '=' ? ' bal' : '') }, lastResult ? resultWord(lastResult) : 'Scale is empty'),
      h('div', { class: 'sg-pans' },
        h('div', null, h('b', null, 'Left pan'), panChips(S.L)),
        h('div', null, h('b', null, 'Right pan'), panChips(S.R))));

    // weights panel (secret weights shown only once the game is over)
    let rg = null;
    if (rangeOn && !S.over) rg = E.ranges(E.consistent(S));
    DP.clear(ui.weights).append(...DP.range(N).map((c) => {
      let val = '?';
      if (c === S.knownIdx || S.over) val = S.weights[c] + 'g';
      return h('div', { class: 'sg-wt' }, swatch(c), h('span', { class: 'sg-val' }, val),
        rg && c !== S.knownIdx ? h('span', { class: 'sg-rng' }, rg.lo[c] === rg.hi[c] ? '= ' + rg.lo[c] : rg.lo[c] + '–' + rg.hi[c]) : null);
    }));
    ui.rangeNote.textContent = rg ? `Range finder: ${rg.count} combination${rg.count === 1 ? '' : 's'} still fit the readings.` : '';

    // controls
    DP.clear(ui.colors).append(...DP.range(N).map((c) => h('button', {
      class: 'dp-btn' + (sel === c ? ' sel' : ''), 'aria-pressed': sel === c ? 'true' : 'false',
      'aria-label': `${NAMES[c]}: ${myRoom.inv[c]} in your supply`, disabled: !myTurn,
      onclick: () => { sel = c; render(); },
    }, swatch(c), '×' + myRoom.inv[c])));
    const can = (type, side) => myTurn && E.isLegal(S, me, { type, color: sel, side });
    DP.clear(ui.acts).append(
      h('button', { class: 'dp-btn primary', disabled: !can('place', 'L'), onclick: () => onAction({ type: 'place', color: sel, side: 'L' }) }, '⬅ Put on left'),
      h('button', { class: 'dp-btn primary', disabled: !can('place', 'R'), onclick: () => onAction({ type: 'place', color: sel, side: 'R' }) }, 'Put on right ➡'),
      h('button', { class: 'dp-btn', disabled: !can('remove', 'L'), onclick: () => onAction({ type: 'remove', color: sel, side: 'L' }) }, 'Take off left'),
      h('button', { class: 'dp-btn', disabled: !can('remove', 'R'), onclick: () => onAction({ type: 'remove', color: sel, side: 'R' }) }, 'Take off right'));
    ui.turnInfo.textContent = S.over ? '' : myTurn ? `Your move. Selected: ${NAMES[sel]}.` : 'Waiting for the other rooms…';
    ui.rangeBtn.disabled = rangeOn || S.over;
    ui.rangeBtn.textContent = rangeOn ? 'Range finder on' : `Range finder (−${RANGE_COST})`;
    pushViews();
  }

  function logReading(roomIdx, a, r) {
    const rd = S.readings[S.readings.length - 1];
    ui.log.add(h('span', null,
      h('b', null, `T${S.turn + 1} ${S.rooms[roomIdx].name}`), ' ' + actionText(a) + ' → ',
      h('span', { class: 'sg-eq' }, panText(rd.L) + ' vs ' + panText(rd.R)), ' ',
      h('span', { class: r === '=' ? 'sg-res-eq' : 'sg-res-' + r }, resultWord(r))));
  }

  // ---------- Guess dialog ----------
  async function askGuess() {
    const prev = S.guesses.length ? S.guesses[S.guesses.length - 1].guess : null;
    const inputs = [];
    const body = h('div', null,
      h('p', null, 'The scale balanced, so your room may guess. Enter all five weights (1–20 g), or pass.'),
      DP.range(N).map((c) => {
        const known = c === S.knownIdx;
        const inp = h('input', { class: 'dp-input', type: 'number', inputmode: 'numeric', min: 1, max: 20, 'aria-label': NAMES[c] + ' weight',
          value: known ? S.knownVal : (prev ? prev[c] : ''), disabled: known });
        inputs.push(inp);
        const bump = (d) => { const v = parseInt(inp.value, 10); inp.value = DP.clamp((isNaN(v) ? 10 : v) + d, 1, 20); };
        return h('div', { class: 'sg-guess-row' },
          h('span', { class: 'sg-name' }, swatch(c), NAMES[c]),
          h('button', { class: 'dp-btn small', type: 'button', disabled: known, onclick: () => bump(-1), 'aria-label': 'decrease ' + NAMES[c] }, '−'),
          inp,
          h('button', { class: 'dp-btn small', type: 'button', disabled: known, onclick: () => bump(1), 'aria-label': 'increase ' + NAMES[c] }, '+'));
      }));
    for (;;) {
      const v = await DP.modal({ title: '⚖️ Balanced! Your guess', body, dismissable: false,
        buttons: [{ label: 'Pass', value: 'pass' }, { label: 'Submit guess', value: 'go', primary: true }] });
      if (v !== 'go') return null;
      const g = inputs.map((i) => parseInt(i.value, 10));
      if (g.every((x) => Number.isInteger(x) && x >= 1 && x <= 20)) return g;
      DP.toast('Fill in every weight with a whole number from 1 to 20.');
    }
  }

  function guessText(g) { return g.map((x, i) => KEYS[i] + '=' + x).join(' '); }

  // ---------- Flow ----------
  async function resolveGuess(roomIdx, guess) {
    const name = S.rooms[roomIdx].name;
    if (!guess) { ui.log.add(`${name} ${isYouLocal(roomIdx) ? 'pass' : 'passes'} on the guess.`); return; }
    ui.log.add(h('span', null, h('b', null, name), ' guess' + (isYouLocal(roomIdx) ? '' : 'es') + ': ', h('span', { class: 'sg-eq' }, guessText(guess))));
    const ok = E.submitGuess(S, guess);
    if (ok) ui.log.add(h('b', { class: 'sg-res-eq' }, 'Correct! The team cracked the weights.'));
    else { ui.log.add(h('span', { class: 'sg-res-R' }, `Wrong. Miss ${S.strikes}/${C.maxStrikes}.`)); DP.toast(`${name}: wrong guess (miss ${S.strikes}/${C.maxStrikes})`); }
  }

  async function humanAct(a) {
    if (busy || S.over || S.current !== 0 || !E.isLegal(S, 0, a)) return;
    busy = true;
    const my = gameId;
    const r = E.applyAction(S, a);
    lastResult = r.result;
    logReading(0, a, r.result);
    render();
    if (r.canGuess) {
      const g = await askGuess();
      if (my !== gameId) return;
      await resolveGuess(0, g);
    }
    E.endTurn(S);
    busy = false;
    await afterTurn(my);
  }

  async function afterTurn(my) {
    render();
    while (!S.over && S.current !== 0) {
      busy = true; render();
      await DP.sleep(650);
      if (my !== gameId) return;
      const ri = S.current;
      const belief = E.botBelief(S);
      const a = E.botChooseAction(S, ri, belief, rng);
      const r = E.applyAction(S, a);
      lastResult = r.result;
      logReading(ri, a, r.result);
      render();
      if (r.canGuess) {
        await DP.sleep(700);
        if (my !== gameId) return;
        await resolveGuess(ri, E.botDecideGuess(S, E.botBelief(S), rng));
        render();
        await DP.sleep(500);
        if (my !== gameId) return;
      }
      E.endTurn(S);
      busy = false;
    }
    busy = false;
    render();
    if (S.over) finish();
  }

  function finish() {
    if (net()) {
      const res = { gameNo: gameId, solved: S.solved, solvedBy: S.solvedBy, endReason: S.endReason, turn: S.turn, pot: potNow(), weights: S.weights.slice() };
      room.push('*', 'result', res);
      return showNetResult(res);
    }
    const answer = S.weights.map((w, i) => NAMES[i] + ' ' + w + 'g').join(', ');
    if (S.solved) {
      const who = S.solvedBy === 0 ? 'You cracked it' : S.rooms[S.solvedBy].name + ' cracked it';
      DP.showResult({ win: true, title: 'Weights found!', text: `${who} on turn ${S.turn + 1}. Prize pot: ${potNow()}. Answer: ${answer}.`, onAgain: start });
    } else {
      const why = S.endReason === 'strikes' ? `The team used all ${C.maxStrikes} misses.` : 'The rooms ran out of turns.';
      DP.showResult({ win: false, title: 'Match failed', text: `${why} The answer was ${answer}.`, onAgain: start });
    }
  }

  async function buyRange() {
    if (rangeOn || S.over) return;
    const ok = await DP.confirm('Range finder', `<p>For the rest of this game, show the lowest and highest weight each colour could still have, based on every reading so far. It costs <b>${RANGE_COST}</b> from the prize pot.</p>`);
    if (!ok) return;
    if (net() && room.role === 'client') { room.send('range', true); return; }
    if (net()) return grantRange(me);
    rangeOn = true;
    E.useHint(S);
    ui.log.add(`You bought the range finder (−${RANGE_COST} pot).`);
    render();
  }
  /** Net host: the range finder is a team purchase; any room may buy it once. */
  function grantRange(seat) {
    if (!S || rangeOn || S.over) return;
    rangeOn = true;
    E.useHint(S);
    ui.log.add(`${S.rooms[seat].name} bought the range finder (−${RANGE_COST} pot).`);
    render();
  }

  function onKey(e) {
    if (!canAct()) return;
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key >= '1' && e.key <= '5') { sel = +e.key - 1; render(); e.preventDefault(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const side = e.key === 'ArrowLeft' ? 'L' : 'R';
      const a = { type: e.shiftKey ? 'remove' : 'place', color: sel, side };
      e.preventDefault();
      if (E.isLegal(S, me, a)) onAction(a); else DP.toast(e.shiftKey ? 'No ' + NAMES[sel] + ' block on that pan.' : 'No ' + NAMES[sel] + ' blocks left in your supply.');
    }
  }
  document.addEventListener('keydown', onKey);

  function start() {
    gameId++;
    busy = false; sel = 0; rangeOn = false; lastResult = null;
    const bots = DP.botNames(2);
    S = E.newGame({ roomNames: ['You', bots[0], bots[1]], humanIdx: 0, config: { potPerHint: RANGE_COST } });
    buildLayout();
    ui.log.add(`New match. Rooms: You, ${bots[0]}, ${bots[1]}. ${NAMES[S.knownIdx]} weighs ${S.knownVal} g. The other four are unknown, all different, 1–20 g.`);
    ui.log.add('Readings are written as left pan vs right pan, e.g. 2R+G vs B.');
    render();
  }

  function buildLayout() {
    DP.clear(app.main);
    ui = {};
    ui.status = h('div', { class: 'dp-status' });
    ui.scale = h('div', { class: 'dp-card sg-scale' });
    ui.weights = h('div', { class: 'sg-weights' });
    ui.rangeNote = h('div', { class: 'dp-small dp-muted' });
    ui.rangeBtn = h('button', { class: 'dp-btn small', onclick: buyRange });
    ui.colors = h('div', { class: 'sg-colors', role: 'group', 'aria-label': 'Choose a colour' });
    ui.acts = h('div', { class: 'sg-acts' });
    ui.turnInfo = h('div', { class: 'sg-turn dp-muted' });
    const logWrap = h('div');
    ui.log = DP.log(logWrap);
    ui.log.el.classList.add('sg-log');
    app.main.appendChild(h('div', { class: 'sg-wrap' },
      ui.status,
      ui.scale,
      h('div', { class: 'dp-card dp-stack' },
        h('div', { class: 'dp-row' }, h('strong', { class: 'dp-grow' }, 'Block weights'), ui.rangeBtn),
        ui.weights, ui.rangeNote),
      h('div', { class: 'dp-card dp-stack' },
        h('strong', null, 'Your supply'), ui.colors, ui.acts, ui.turnInfo),
      h('div', null, h('strong', null, 'Readings log'), logWrap)));
  }

  // ---------- Network play: host ----------
  /**
   * Everything room `seat` may see. The hidden weights are dropped (only the revealed one is kept)
   * until the game is over. Readings, guesses, supplies and the scale are public in this game.
   */
  function viewFor(seat) {
    const v = JSON.parse(JSON.stringify(S));
    v.weights = S.over ? S.weights.slice() : S.weights.map((w, i) => (i === S.knownIdx ? w : null));
    return { s: v, me: seat, rangeOn, lastResult, gameNo: gameId };
  }

  function pushViews() {
    if (!isHost()) return;
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  function wait(kind) {
    return new Promise((resolve) => { pending = { kind, resolve }; render(); });
  }

  const validAction = (a) => a && typeof a === 'object' && (a.type === 'place' || a.type === 'remove') &&
    (a.side === 'L' || a.side === 'R') && Number.isInteger(a.color) && a.color >= 0 && a.color < N;
  const validGuess = (g) => Array.isArray(g) && g.length === N && g.every((x) => Number.isInteger(x) && x >= 1 && x <= 20);

  /** One decision for room i: this screen, a remote device (bot fallback if it drops), or a bot. */
  async function decide(i, kind, botFn, botDelay) {
    if (remote(i)) return room.ask(seatIds[i], kind, viewFor(i), { fallback: botFn });
    if (seatIds[i] === 'host') return kind === 'act' ? wait('act') : askGuess();
    await DP.sleep(botDelay); return botFn();
  }

  function newNetGame() {
    mode = 'net';
    gameId++;
    const my = gameId;
    busy = false; sel = 0; rangeOn = false; lastResult = null; pending = null;
    me = 0;
    const players = room.players.slice(0, 3);
    const bots = DP.botNames(3 - players.length);
    const names = [0, 1, 2].map((i) => (players[i] ? players[i].name : bots[i - players.length]));
    seatIds = [0, 1, 2].map((i) => (players[i] ? players[i].id : null));
    S = E.newGame({ roomNames: names, humanIdx: 0, config: { potPerHint: RANGE_COST } });
    S.rooms.forEach((r, i) => { r.isHuman = seatIds[i] != null; });
    buildLayout();
    const add = ui.log.add;
    ui.log.add = (m) => { add(m); room.push('*', 'log', typeof m === 'string' ? m : m.textContent); };
    room.push('*', 'newgame', gameId);
    ui.log.add(`New match. Rooms: ${names.join(', ')}. ${NAMES[S.knownIdx]} weighs ${S.knownVal} g. The other four are unknown, all different, 1–20 g.`);
    ui.log.add('Readings are written as left pan vs right pan, e.g. 2R+G vs B.');
    render();
    netLoop(my);
  }

  async function netLoop(my) {
    const alive = () => my === gameId;
    render();
    while (alive() && !S.over) {
      const ri = S.current;
      const botAct = () => E.botChooseAction(S, ri, E.botBelief(S), rng);
      busy = seatIds[ri] == null; render();
      let a = await decide(ri, 'act', botAct, 650);
      if (!alive()) return;
      if (!validAction(a) || !E.isLegal(S, ri, a)) a = botAct();
      a = { type: a.type, color: a.color, side: a.side };
      const r = E.applyAction(S, a);
      lastResult = r.result;
      logReading(ri, a, r.result);
      render();
      if (r.canGuess) {
        const botGuess = () => E.botDecideGuess(S, E.botBelief(S), rng);
        let g = await decide(ri, 'guess', botGuess, 700);
        if (!alive()) return;
        if (g != null && !validGuess(g)) g = null;
        await resolveGuess(ri, g);
        render();
        if (seatIds[ri] == null) { await DP.sleep(500); if (!alive()) return; }
      }
      E.endTurn(S);
      busy = false;
      render();
    }
    if (!alive()) return;
    busy = false;
    render();
    finish();
  }

  // ---------- Network play: shared result ----------
  function showNetResult(res) {
    const answer = res.weights.map((w, i) => NAMES[i] + ' ' + w + 'g').join(', ');
    const name = (i) => (S && S.rooms[i] ? S.rooms[i].name : 'A room');
    if (res.solved) {
      const who = res.solvedBy === me ? 'You cracked it' : name(res.solvedBy) + ' cracked it';
      DP.showResult({ win: true, title: 'Weights found! Your team wins', text: `${who} on turn ${res.turn + 1}. Prize pot: ${res.pot}. Answer: ${answer}.`, onAgain: netAgain });
    } else {
      const why = res.endReason === 'strikes' ? `The team used all ${C.maxStrikes} misses.` : 'The rooms ran out of turns.';
      DP.showResult({ win: false, title: 'Match failed: your team lost', text: `${why} The answer was ${answer}.`, onAgain: netAgain });
    }
  }
  function netAgain() {
    if (room.role === 'host') newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- Network play: client ----------
  function netClient() {
    mode = 'net';
    S = null;
    buildLayout();
    DPNet.waiting(ui.turnInfo, 'Connected. Waiting for ' + room.hostName + ' to start…');
    let shownGame = null, newGameSeen = null;
    const apply = (v) => {
      if (v.gameNo !== shownGame) sel = 0;
      shownGame = v.gameNo;
      S = v.s; me = v.me; rangeOn = v.rangeOn; lastResult = v.lastResult;
    };
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (m) => ui.log.add(m));
    room.on('newgame', (n) => {
      if (n === newGameSeen) return;     // replayed after a reconnect
      newGameSeen = n;
      // Close a finished game's result dialog; the next view redraws the table.
      document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
      ui.log.clear(); pending = null;
    });
    room.on('result', (res) => { if (res.gameNo === newGameSeen) showNetResult(res); });  // ignore a stale replay
    room.on('cancel', () => {
      pending = null;
      // A withdrawn guess dialog would otherwise stay on screen.
      document.querySelectorAll('.dp-modal-backdrop').forEach((b) => { if (/Your guess/.test(b.textContent)) b.remove(); });
      if (S) render();
    });
    room.onAsk('act', (v) => { apply(v); return wait('act'); });
    room.onAsk('guess', (v) => { apply(v); pending = null; render(); return askGuess(); });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-scale-game', min: 2, max: 3 });
    if (!r) return start();               // unchanged local game
    room = r;
    if (room.role === 'host') {
      room.on('range', (fromId) => { const seat = seatIds.indexOf(fromId); if (seat >= 0) grantRange(seat); });
      newNetGame();
    } else netClient();
  })();
})();
