(function () {
  'use strict';
  const { h } = DP;
  const E = window.TripleDiceEngine;
  const ROUNDS = 6;

  const RULES = `
<p><b>Goal:</b> finish ${ROUNDS} rounds with the most points. You play against 3 bots. Highest total wins; lowest total would be sent home.</p>
<h3>Setup (every round)</h3>
<ul>
<li><b>9 white dice</b> are rolled in the open. Everyone sees them.</li>
<li><b>1 red and 1 blue die</b> are rolled inside a dice tower. <b>Nobody</b> knows their values until the reveal. On the table they appear as <b>?</b> tokens in their colours.</li>
</ul>
<h3>Your turn</h3>
<ul>
<li>Secretly pick <b>exactly 3 dice</b> for your hand. You may use the red and/or blue <b>?</b> dice as part of your three.</li>
<li>Secretly <b>predict your round score</b>: 6, 3, 1 or 0.</li>
<li>Everyone locks in at the same time. Then the hidden dice are revealed and hands are compared.</li>
</ul>
<h3>Hand ranking (best to worst)</h3>
<ol>
<li><b>Triple</b>: three of a kind (6-6-6 is best, 1-1-1 lowest triple).</li>
<li><b>Straight</b>: three in a row, e.g. 3-4-5 (judged by its top die).</li>
<li><b>Double</b>: a pair (higher pair first, then the odd die).</li>
<li><b>Single</b>: anything else (compare highest die, then next, then last).</li>
</ol>
<h3>Scoring</h3>
<ul>
<li>1st place: <b>6</b> points, 2nd: <b>3</b>, 3rd: <b>1</b>, 4th: <b>0</b>.</li>
<li>If your prediction is right, your points are <b>doubled</b> (6→12, 3→6, 1→2).</li>
<li>If you predicted <b>0</b> and you really score 0, you get <b>40</b> points!</li>
<li>A wrong prediction simply scores your normal place points.</li>
</ul>
<h3>House rules</h3>
<ul>
<li><b>Shared dice (house rule):</b> the dice are a common pool. Several players may use the same die, so two players can submit the very same hand.</li>
<li><b>Ties (house rule):</b> identical hands share the <b>best</b> place they cover, and the next place is skipped. Two players tied for 1st both get 6 and the next player is 3rd (1 point). Two players tied for last both take 3rd place and get 1 point, so a 0 prediction then fails. To earn the 40 you must be <b>alone</b> in last place.</li>
<li><b>Length (house rule):</b> the game lasts ${ROUNDS} rounds. If you tie for the top total, that counts as a win.</li>
</ul>
<h3>Controls</h3>
<ul><li><b>Network play:</b> up to 4 people can play on their own devices (host or join with a code). Empty seats are filled by bots, and nobody sees another player's hand until the reveal.</li><li>Tap dice to select or unselect them. On a keyboard, press <b>1-9</b> for white dice, <b>R</b>/<b>B</b> for the hidden dice, and <b>Enter</b> to lock in.</li></ul>`;

  const app = DP.mount({ id: 's2-triple-dice', rules: RULES });

  // ---------- die drawing ----------
  const PIPS = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[25, 25], [50, 50], [75, 75]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]], 6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]] };
  function pipSVG(v) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('aria-hidden', 'true');
    PIPS[v].forEach(([x, y]) => {
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', 10); c.setAttribute('fill', 'currentColor');
      svg.appendChild(c);
    });
    return svg;
  }
  /** idx: die index. value: number to show, or null to show '?'. */
  function dieEl(idx, value, opts) {
    opts = opts || {};
    const cls = ['td-die'];
    if (idx === E.RED) cls.push('red'); else if (idx === E.BLUE) cls.push('blue');
    if (opts.mini) cls.push('mini');
    if (opts.sel) cls.push('sel');
    if (opts.reveal) cls.push('reveal');
    const colour = idx === E.RED ? 'Red' : idx === E.BLUE ? 'Blue' : 'White';
    const label = colour + ' die ' + (value == null ? 'hidden' : value);
    const inner = [value == null ? h('span', { class: 'td-q' }, '?') : pipSVG(value)];
    if (opts.key) inner.unshift(h('span', { class: 'td-key' }, opts.key));
    if (opts.onclick) {
      return h('button', { class: cls.join(' '), type: 'button', 'aria-label': label, 'aria-pressed': opts.sel ? 'true' : 'false', onclick: opts.onclick }, inner);
    }
    return h('span', { class: cls.join(' '), role: 'img', 'aria-label': label }, inner);
  }

  // ---------- state ----------
  const SEATS = 4;
  let st, log, names, sel, pred, phase, token = 0;
  let mode = 'local';      // 'local' | 'net'
  let room = null;         // DPNet room in net mode
  let seatIds = [];        // net: DPNet player id per seat ('host' = host device, null = bot)
  let me = 0;              // seat shown on this screen
  let subs = [];           // submissions this round (host only; a client only ever holds its own)
  let locked = [];         // who has locked in (public)
  let res = null, shown = 0; // round results and how many rows are revealed so far
  let pendingPick = null;  // net: resolve fn while this screen must pick
  let selRound = 0;        // round that sel/pred belong to (client keeps its picks across view pushes)
  const remote = (i) => mode === 'net' && room.role === 'host' && seatIds[i] && seatIds[i] !== 'host';
  const isHost = () => mode !== 'net' || room.role === 'host';
  const youName = (i) => (mode === 'net' && i === me ? names[i] + ' (you)' : names[i]);

  function start() {
    token++;
    mode = 'local'; me = 0; pendingPick = null;
    names = ['You'].concat(DP.botNames(SEATS - 1));
    st = E.newGame({ names, humanFirst: true, rounds: ROUNDS });
    DP.clear(app.main);
    log = null;
    nextRound();
  }

  function newNetGame() {
    token++;
    mode = 'net'; me = 0; pendingPick = null;
    room.cancelAsks();
    const humans = room.players.slice(0, SEATS);
    seatIds = humans.map((p) => p.id);
    names = humans.map((p) => p.name);
    const bots = DP.botNames(SEATS).filter((n) => names.indexOf(n) < 0);
    while (names.length < SEATS) { names.push(bots.shift()); seatIds.push(null); }
    st = E.newGame({ names, humanFirst: true, rounds: ROUNDS });
    st.players.forEach((p, i) => { p.human = !!seatIds[i]; });
    DP.clear(app.main);
    log = null;
    shell();
    log.add('New game: ' + names.join(', ') + '. ' + ROUNDS + ' rounds.');
    nextRound();
  }

  function nextRound() {
    E.startRound(st);
    sel = []; pred = null; phase = 'pick'; selRound = st.round;
    subs = []; locked = st.players.map(() => false); res = null; shown = 0;
    render();
    log.add('Round ' + st.round + ': white dice show ' + st.white.join(' ') + '. Red and blue roll unseen in the tower.');
    if (mode === 'net') netRound(token);
  }

  // ---------- network (host) ----------
  /** What seat i may see: no hidden dice before the reveal, no other player's hand or prediction before the reveal. */
  function viewFor(i) {
    const reveal = phase === 'results';
    return {
      st: {
        players: st.players.map((p) => ({ name: p.name, score: p.score })),
        rounds: st.rounds, round: st.round, over: st.over,
        white: st.white.slice(),
        hidden: reveal ? { red: st.hidden.red, blue: st.hidden.blue } : null,
      },
      names: names.slice(), me: i, phase,
      locked: locked.slice(),
      mySub: subs[i] ? { combo: subs[i].combo.slice(), pred: subs[i].pred } : null,
      res: reveal && res ? res.map((r) => ({ player: r.player, combo: r.combo, pred: r.pred, label: r.label, place: r.place, base: r.base, pts: r.pts, correct: r.correct })) : null,
      shown: reveal ? shown : 0,
    };
  }
  function pushViews() {
    if (mode !== 'net' || room.role !== 'host') return;
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }
  function validSub(a) {
    return a && E.isValidCombo(a.combo) && E.isValidPred(a.pred) ? { combo: a.combo.slice().sort((x, y) => x - y), pred: a.pred } : null;
  }

  /** Everyone picks at once: host on screen, remote seats via ask, bots after a short think. Reveal when all are in. */
  async function netRound(my) {
    const alive = () => my === token;
    const lockIn = (i, s) => {
      if (!alive()) return;
      subs[i] = s; locked[i] = true;
      log.add(names[i] + ' locks in a hand and a prediction.');
      render();
    };
    const jobs = st.players.map((_, i) => {
      const bot = () => { const b = E.botChoose(st, i); return { combo: b.combo, pred: b.pred }; };
      let p;
      if (i === 0) p = new Promise((resolve) => { pendingPick = resolve; render(); });
      else if (remote(i)) p = room.ask(seatIds[i], 'pick', viewFor(i), { fallback: bot }).then((a) => validSub(a) || bot());
      else p = DP.sleep(700 + i * 450 + Math.random() * 600).then(bot);
      return p.then((s) => lockIn(i, s));
    });
    await Promise.all(jobs);
    if (!alive()) return;
    await DP.sleep(500);
    if (!alive()) return;
    await reveal(subs, my);
  }

  // ---------- rendering ----------
  let statusEl, scoreEl, playEl, actionsEl, logWrap;
  function shell() {
    DP.clear(app.main);
    statusEl = h('div', { class: 'dp-status' });
    scoreEl = h('div', { class: 'td-score' });
    playEl = h('div', { class: 'dp-card dp-stack' });
    actionsEl = h('div', { class: 'dp-stack' });
    logWrap = h('div');
    app.main.appendChild(h('div', { class: 'dp-stack' }, statusEl, scoreEl, playEl, actionsEl, logWrap));
    log = DP.log(logWrap);
    if (mode === 'net' && room.role === 'host') { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  /** Can this screen pick dice right now? */
  const canPick = () => phase === 'pick' && (mode !== 'net' || !!pendingPick);

  function renderStatus() {
    DP.clear(statusEl);
    const my = st.players[me].score;
    let phaseTxt;
    if (phase === 'pick') phaseTxt = canPick() ? 'Choose 3 dice + prediction' : 'Waiting for others…';
    else if (phase === 'wait') phaseTxt = 'Bots choosing…';
    else phaseTxt = 'Results';
    statusEl.append(
      h('span', { class: 'dp-pill accent' }, 'Round ' + st.round + '/' + st.rounds),
      h('span', { class: 'dp-pill' }, phaseTxt),
      h('span', { class: 'dp-pill good' }, (mode === 'net' ? 'You (' + names[me] + '): ' : 'You: ') + my));
  }
  function renderScores() {
    DP.clear(scoreEl);
    st.players.forEach((p, i) => scoreEl.appendChild(h('div', { class: i === me ? 'me' : null },
      h('div', { class: 'nm' }, mode === 'net' && i === me ? 'You' : p.name), h('div', { class: 'pt' }, p.score))));
  }

  function render() {
    if (!st) return;
    if (!log) shell();
    renderStatus(); renderScores();
    DP.clear(playEl); DP.clear(actionsEl);
    if (canPick()) renderPick();
    else if (phase === 'pick' || phase === 'wait') renderLocked();
    else if (phase === 'results') renderResults();
    pushViews();
  }

  function toggle(idx) {
    if (!canPick()) return;
    const k = sel.indexOf(idx);
    if (k >= 0) sel.splice(k, 1);
    else if (sel.length < 3) sel.push(idx);
    else { DP.toast('You already have 3 dice. Tap one to drop it.'); return; }
    render();
  }

  function oddsText(combo) {
    // Category chances over the 36 hidden outcomes (nobody knows them; this is pure probability).
    const counts = [0, 0, 0, 0]; let n = 0;
    for (let r = 1; r <= 6; r++) for (let b = 1; b <= 6; b++) {
      const vals = combo.map((d) => d < E.NUM_WHITE ? st.white[d] : (d === E.RED ? r : b));
      counts[E.evalHand(vals).cat]++; n++;
    }
    return [3, 2, 1, 0].filter((c) => counts[c]).map((c) => E.CAT_NAMES[c] + ' ' + Math.round(counts[c] / n * 100) + '%').join(' · ');
  }

  function renderPick() {
    const tray = h('div', { class: 'td-tray' },
      st.white.map((v, i) => dieEl(i, v, { key: String(i + 1), sel: sel.includes(i), onclick: () => toggle(i) })));
    const tower = h('div', { class: 'td-tower' },
      h('div', { class: 'dp-small dp-muted' }, 'Dice tower (hidden from everyone)'),
      dieEl(E.RED, null, { key: 'R', sel: sel.includes(E.RED), onclick: () => toggle(E.RED) }),
      dieEl(E.BLUE, null, { key: 'B', sel: sel.includes(E.BLUE), onclick: () => toggle(E.BLUE) }));

    const sorted = sel.slice().sort((a, b) => a - b);
    const hand = h('div', { class: 'td-hand' }, h('strong', null, 'Your hand:'),
      sorted.length ? sorted.map((d) => dieEl(d, d < E.NUM_WHITE ? st.white[d] : null, { mini: true })) : h('span', { class: 'dp-muted' }, 'tap 3 dice'));
    let info = null;
    if (sel.length === 3) {
      const hasHidden = sel.some((d) => d >= E.NUM_WHITE);
      info = hasHidden ? h('div', { class: 'td-odds' }, 'Chances: ' + oddsText(sel))
        : h('div', { class: 'td-odds' }, E.handLabel(E.evalHand(sel.map((d) => st.white[d]))));
    }
    playEl.append(tray, tower, hand, info || "");

    const preds = h('div', { class: 'td-preds', role: 'group', 'aria-label': 'Prediction' },
      E.PREDICTIONS.map((p) => h('button', {
        class: 'dp-btn' + (pred === p ? ' on' : ''), type: 'button', 'aria-pressed': pred === p ? 'true' : 'false',
        onclick: () => { pred = p; render(); },
      }, 'Predict ' + p, h('small', null, p === 0 ? 'hit = 40' : 'hit = ' + p * 2))));
    const ready = sel.length === 3 && pred != null;
    const lock = h('button', { class: 'dp-btn primary block', type: 'button', disabled: !ready, onclick: submit },
      ready ? 'Lock in' : sel.length < 3 ? 'Pick ' + (3 - sel.length) + ' more ' + (3 - sel.length === 1 ? 'die' : 'dice') : 'Choose a prediction');
    if (mode === 'net') actionsEl.append(lockChips());
    actionsEl.append(h('div', { class: 'dp-small dp-muted' }, 'Predict your score this round:'), preds, lock);
  }

  function lockChips() {
    return h('div', { class: 'dp-row td-locks' }, st.players.map((p, i) =>
      h('span', { class: 'dp-pill' + (locked[i] ? ' good' : '') }, (mode === 'net' && i === me ? 'You' : p.name) + (locked[i] ? ' ✔' : ' …'))));
  }

  /** Waiting after locking in (or, on a client, before the host asks). */
  function renderLocked() {
    const mine = mode === 'net' ? subs[me] : subs[0];
    playEl.append(h('div', { class: 'td-tray' }, st.white.map((v, i) => dieEl(i, v))),
      h('div', { class: 'td-tower' }, h('div', { class: 'dp-small dp-muted' }, 'Dice tower (hidden from everyone)'),
        dieEl(E.RED, null), dieEl(E.BLUE, null)));
    if (mine) {
      playEl.append(h('div', { class: 'td-hand' }, h('strong', null, 'You locked in:'),
        mine.combo.map((d) => dieEl(d, d < E.NUM_WHITE ? st.white[d] : null, { mini: true })),
        h('span', { class: 'dp-pill' }, 'predict ' + mine.pred)));
    }
    if (mode === 'net') {
      actionsEl.append(lockChips(), h('p', { class: 'dp-muted' }, mine ? 'Waiting for the others to lock in…' : 'Waiting for ' + (isHost() ? 'the round' : 'the host') + '…'));
    }
  }

  function renderResults() {
    playEl.append(h('div', { class: 'td-tower' },
      h('div', { class: 'dp-small dp-muted' }, 'Hidden dice revealed'),
      dieEl(E.RED, st.hidden.red, { reveal: shown === 0 }), dieEl(E.BLUE, st.hidden.blue, { reveal: shown === 0 })));
    const list = h('div', { class: 'td-res' });
    playEl.appendChild(list);
    const order = res.slice().sort((a, b) => a.place - b.place || a.player - b.player);
    order.slice(0, shown).forEach((r, k) => {
      const hit = r.correct ? h('span', { class: 'td-hit' }, '✔ predicted ' + r.pred + (r.base === 0 ? ' → 40!' : ' → ×2'))
        : h('span', { class: 'td-miss' }, '✘ predicted ' + r.pred);
      list.appendChild(h('div', { class: 'td-res-row' + (k === shown - 1 ? ' dp-pop' : '') + (r.place === 1 ? ' first' : '') + (mode === 'net' && r.player === me ? ' me' : '') },
        h('div', { class: 'who' }, ordinal(r.place) + ' · ' + youName(r.player)),
        h('div', { class: 'pts' }, '+' + r.pts),
        h('div', { class: 'line' }, r.combo.map((d) => dieEl(d, faceOf(d), { mini: true })), h('span', null, r.label)),
        h('div', { class: 'line' }, hit)));
    });
    if (shown < res.length) return;
    const last = st.over;
    if (isHost()) {
      const btn = h('button', { class: 'dp-btn primary block', type: 'button', onclick: () => (last ? finish() : nextRound()) },
        last ? 'See final result' : 'Next round');
      actionsEl.appendChild(btn);
      if (mode !== 'net' || document.activeElement === document.body || !document.activeElement) btn.focus();
    } else {
      actionsEl.appendChild(h('p', { class: 'dp-muted' }, 'Waiting for ' + room.hostName + ' to ' + (last ? 'show the final result' : 'start the next round') + '…'));
    }
  }
  const faceOf = (d) => (d < E.NUM_WHITE ? st.white[d] : d === E.RED ? st.hidden.red : st.hidden.blue);

  // ---------- round flow ----------
  async function submit() {
    if (!canPick() || sel.length !== 3 || pred == null) return;
    const mine = { combo: sel.slice().sort((a, b) => a - b), pred };
    if (mode === 'net') {
      // Host seat 0 or a client: hand the pick to whoever is waiting for it.
      const r = pendingPick; pendingPick = null;
      if (!isHost()) { subs[me] = mine; render(); }
      r(mine);
      return;
    }
    const my = token;
    phase = 'wait'; subs = [mine]; render();
    log.add('You lock in ' + E.describeCombo(st, mine.combo) + ' and a secret prediction.');

    for (let i = 1; i < st.players.length; i++) {
      await DP.sleep(550);
      if (my !== token) return;
      subs.push(E.botChoose(st, i));
      log.add(st.players[i].name + ' locks in a hand and a prediction.');
    }
    await DP.sleep(500);
    if (my !== token) return;
    await reveal(subs, my);
  }

  async function reveal(subs, my) {
    // Hidden dice revealed now.
    res = E.resolveRound(st, subs);
    shown = 0;
    phase = 'results'; render();
    log.add('The tower opens: red ' + st.hidden.red + ', blue ' + st.hidden.blue + '.');
    const order = res.slice().sort((a, b) => a.place - b.place || a.player - b.player);
    for (const r of order) {
      await DP.sleep(450);
      if (my !== token) return;
      shown++;
      render();
      log.add(names[r.player] + ': ' + r.label + ', ' + ordinal(r.place) + ' place (' + r.base + '), predicted ' + r.pred + ' → +' + r.pts + '.');
    }
  }

  function ordinal(n) { return n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'); }

  /** Result dialog for seat `seat`, given final standings [{i, name, score}]. */
  function resultFor(seat, s, onAgain) {
    const top = s[0].score;
    const mine = s.find((r) => r.i === seat).score;
    const win = mine === top;
    const low = s[s.length - 1].score;
    const rank = 1 + s.filter((r) => r.score > mine).length;
    const table = s.map((r) => '<li>' + DP.esc(r.name) + (mode === 'net' && r.i === seat ? ' (you)' : '') + ': <b>' + r.score + '</b>' + (r.score === top ? ' 🏆' : r.score === low ? ' (last)' : '') + '</li>').join('');
    let msg;
    if (win) msg = s.filter((r) => r.score === top).length > 1 ? 'You share the top score.' : 'You take first place.';
    else if (mine === low) msg = 'You finished last and would be eliminated.';
    else msg = 'You survive, but someone else finished on top.';
    if (mode === 'net') msg = 'You (' + DP.esc(s.find((r) => r.i === seat).name) + ') finished ' + ordinal(rank) + '. ' + msg;
    DP.showResult({ win, title: win ? 'You win!' : 'You lose', html: '<p>' + msg + '</p><ol>' + table + '</ol>', onAgain });
  }

  function finish() {
    const s = E.standings(st);
    if (mode === 'net') {
      log.add('Game over. ' + s.map((r) => r.name + ' ' + r.score).join(', ') + '.');
      room.push('*', 'result', { standings: s });
      return resultFor(me, s, netAgain);
    }
    resultFor(0, s, start);
  }
  function netAgain() {
    if (room.role === 'host') newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- network (client): render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    log = null; shell();
    DPNet.waiting(actionsEl, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => {
      st = v.st; names = v.names; me = v.me; phase = v.phase; locked = v.locked; res = v.res; shown = v.shown;
      const keep = selRound === v.st.round && v.phase === 'pick' ? subs[v.me] : null; // just answered; host view may lag
      subs = []; if (v.mySub || keep) subs[me] = v.mySub || keep;
      if (selRound !== st.round) { selRound = st.round; sel = []; pred = null; subs = []; if (v.mySub) subs[me] = v.mySub; }
      if (phase !== 'pick') pendingPick = null;
    };
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (m) => log.add(m));
    room.on('result', (r) => resultFor(me, r.standings, netAgain));
    room.on('cancel', () => { pendingPick = null; if (st) render(); });
    room.onAsk('pick', (v, ask) => {
      apply(v);
      return new Promise((resolve) => {
        pendingPick = (a) => { if (!ask.cancelled) resolve(a); };
        render();
      });
    });
  }

  // ---------- keyboard ----------
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (!st || !canPick()) return;
    const k = e.key.toLowerCase();
    if (/^[1-9]$/.test(k)) { toggle(Number(k) - 1); e.preventDefault(); }
    else if (k === 'r') { toggle(E.RED); e.preventDefault(); }
    else if (k === 'b') { toggle(E.BLUE); e.preventDefault(); }
    else if (k === 'enter' && document.activeElement && document.activeElement.tagName !== 'BUTTON') { submit(); e.preventDefault(); }
  });

  (async () => {
    const r = await DPNet.setup({ id: 's2-triple-dice', min: 2, max: SEATS });
    if (!r) return start();
    room = r;
    if (room.role === 'host') newNetGame(); else netClient();
  })();
})();
