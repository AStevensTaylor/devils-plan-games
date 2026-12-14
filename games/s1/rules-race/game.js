(function () {
  'use strict';
  const { h } = DP;
  const E = window.RulesRaceEngine;
  const NUM_PLAYERS = 8;

  const trigList = Object.keys(E.TRIGGERS).map((k) => '<li>' + E.TRIGGERS[k].text + '</li>').join('');
  const effList = Object.keys(E.EFFECTS).map((k) => '<li>' + E.EFFECTS[k].text + (E.EFFECTS[k].rollOnly ? ' <em>(only with a "When I roll…" trigger)</em>' : '') + '</li>').join('');
  const groupList = Object.keys(E.GROUP_RULES).map((k) => '<li><strong>' + E.GROUP_RULES[k].name + '</strong>: ' + E.GROUP_RULES[k].text + '</li>').join('');

  const RULES = `
<p><strong>Goal:</strong> race 8 players (you + 7 bots) along a 20-space track. Finish early to earn pieces; finish late and you lose them.</p>
<h3>Setup: write your personal rule</h3>
<p>Before the race, every player writes one personal rule that applies <em>only to themselves</em>, by combining a trigger with an effect:</p>
<p>Triggers:</p><ul>${trigList}</ul>
<p>Effects:</p><ul>${effList}</ul>
<p>All rules are public. <strong>Turn order is set by rule length:</strong> the rule with the fewest letters and digits goes first (ties are random).</p>
<h3>The dice</h3>
<ul>
<li><strong>Normal die:</strong> 1, 1, 2, 3, Prison 🔒, Escape 🔓.</li>
<li><strong>Special die:</strong> 1, 2, 2, 3, 3, 3. It is used only when a rule says so.</li>
</ul>
<h3>Your turn</h3>
<ul>
<li>Roll the normal die. A number moves you forward that many spaces.</li>
<li><strong>Prison:</strong> you are locked up. If you hold an Escape Ticket, you may spend it right away to stay free.</li>
<li><strong>Escape while free:</strong> nothing happens (unless a group rule says otherwise).</li>
<li><strong>In Prison:</strong> at the start of your turn you may spend an Escape Ticket to walk out and then take a normal turn. Otherwise you roll: Escape frees you, and your turn ends. Anything else keeps you inside.</li>
<li><strong>Offices 🏢</strong> are on spaces ${E.OFFICES.join(', ')}. If your <em>die roll</em> ends your move exactly on an Office, choose one: take an Escape Ticket, roll again, or change the group rule. If a rule moved you there, you get nothing.</li>
<li>Your personal rule fires at most once per turn. When it fires on a roll, its effect happens before the rolled result. "Cancel that roll" means the rolled result is ignored and your turn ends.</li>
<li>Moving by a rule (forward 2 or the special die) never triggers Offices or group rules.</li>
</ul>
<h3>Group rule (applies to everyone)</h3>
<p>Exactly one is in force at a time. The race starts with Open Road. An Office visitor may switch it to any other rule:</p>
<ul>${groupList}</ul>
<h3>Finish and scoring</h3>
<ul>
<li>You don't need an exact roll to reach space ${E.BOARD_LEN}. Players are placed in the order they cross the line.</li>
<li>The race ends when only one player is left on the track. That player takes last place.</li>
<li>Pieces: 1st +3, 2nd +2, 3rd +1, 4th–5th 0, 6th −1, 7th −3, 8th −5.</li>
<li><strong>You win</strong> if you finish 1st–5th, meaning you lose no pieces.</li>
</ul>
<h3>House rules (filling gaps in the show)</h3>
<ul>
<li>The show had 12 players. Here there are 8, so the penalty places are 6th, 7th, and 8th.</li>
<li>Personal rules are built from the trigger and effect menus above rather than written freely.</li>
<li>Track length, Office positions, and the list of group rules are invented for this version.</li>
<li><strong>Parole:</strong> after ${E.PAROLE} failed escape rolls, you are released automatically. This keeps the game moving.</li>
<li>A Traffic Jam step-back cancels any Office benefit, because a rule moved you.</li>
<li>Safety cap: if the race somehow passes ${E.MAX_ROUNDS} rounds, the players still racing are ranked by position.</li>
</ul>
<p class="dp-muted">Keyboard: Space / Enter / R rolls when it is your turn.</p>`;

  const app = DP.mount({ id: 's1-rules-race', rules: RULES });

  let s = null, log = null, els = {}, runId = 0, speed = 1, skipping = false, rollResolver = null;

  // ---------------- Network play state ----------------
  let room = null;          // DPNet room (null in local play)
  let net = false;          // true on host and clients of a network game
  let me = 0;               // seat shown on this screen (local: 0 = "You")
  let seatIds = [];         // host: DPNet player id per seat ('host', client id, or null = bot)
  let curSeat = null;       // seat whose turn it is (for views)
  let faceSeq = 0;          // bumps each time a die face is shown (so clients animate it)
  let gameNo = 0;           // host: game counter in this room; client: the game being shown
  const remote = (i) => net && room && room.role === 'host' && !!seatIds[i] && seatIds[i] !== 'host';
  const youTag = (p) => (net && p.id === me ? ' (you)' : '');

  const FACE_ICON = { '1': '1', '2': '2', '3': '3', P: '🔒', E: '🔓' };
  const delay = (ms) => (skipping ? Promise.resolve() : DP.sleep(ms * speed));
  const modalOpen = () => !!document.querySelector('.dp-modal-backdrop');

  // ---------------- Setup ----------------
  function start() {
    runId++; skipping = false; rollResolver = null;
    rulePicker((rule) => lockIn(rule));
  }

  /** Shows the personal-rule picker in the main area; onLock(rule) is called when the player locks in. */
  function rulePicker(onLock, note) {
    DP.clear(app.main);
    let pick = { t: 'roll1', e: 'f2' };
    const wrap = h('div', { class: 'dp-stack' });
    app.main.appendChild(wrap);
    const draw = () => {
      DP.clear(wrap);
      const valid = E.ruleValid(pick.t, pick.e);
      wrap.appendChild(h('div', { class: 'dp-card dp-stack' },
        h('h2', { style: { margin: 0 } }, 'Write your personal rule'),
        note ? h('div', { class: 'dp-pill accent' }, note) : null,
        h('p', { class: 'dp-muted dp-small', style: { margin: 0 } }, 'Your rule applies only to you. Shorter rules (fewer letters and digits) take earlier turns. All rules are public.'),
        h('strong', null, '1. Trigger'),
        h('div', { class: 'rr-pick' }, Object.keys(E.TRIGGERS).map((k) =>
          h('button', { class: 'dp-btn' + (pick.t === k ? ' on' : ''), 'aria-pressed': pick.t === k ? 'true' : 'false', onclick: () => {
            pick.t = k; if (!E.ruleValid(pick.t, pick.e)) pick.e = 'f2'; draw();
          } }, E.TRIGGERS[k].text))),
        h('strong', null, '2. Effect'),
        h('div', { class: 'rr-pick' }, Object.keys(E.EFFECTS).map((k) =>
          h('button', { class: 'dp-btn' + (pick.e === k ? ' on' : ''), 'aria-pressed': pick.e === k ? 'true' : 'false', disabled: !E.ruleValid(pick.t, k),
            onclick: () => { pick.e = k; draw(); } }, E.EFFECTS[k].text))),
        h('div', { class: 'dp-card' },
          h('div', { class: 'rr-preview' }, valid ? '“' + E.ruleText(pick) + '”' : '—'),
          h('div', { class: 'dp-muted dp-small' }, valid ? E.ruleLength(pick) + ' characters' : '')),
        h('button', { class: 'dp-btn primary block', disabled: !valid, onclick: () => onLock(Object.assign({}, pick)) }, net ? 'Lock in rule' : 'Lock in rule & start race')));
    };
    draw();
  }

  async function lockIn(rule) {
    const myRun = runId;
    const names = DP.botNames(NUM_PLAYERS - 1);
    const colors = DP.shuffle(DP.COLORS.slice(0, 12));
    const players = [{ name: 'You', isHuman: true, color: colors[0], rule }];
    names.forEach((n, i) => players.push({ name: n, isHuman: false, color: colors[i + 1], rule: E.botPickRule() }));
    s = E.newGame(players);
    await DP.modal({ title: 'Rules revealed: turn order', html: revealHtml(), buttons: [{ label: 'Start the race', value: true, primary: true }] });
    if (myRun !== runId) return;
    buildRace();
    raceLoop(myRun);
  }

  function revealHtml() {
    const rows = s.order.map((id, i) => {
      const p = s.players[id];
      return '<tr><td>' + (i + 1) + '</td><td><span style="color:' + p.color + '">●</span> ' + DP.esc(p.name + youTag(p)) + '</td><td>' + DP.esc(E.ruleText(p.rule)) + ' <span class="dp-muted">(' + E.ruleLength(p.rule) + ')</span></td></tr>';
    }).join('');
    return '<table class="rr-table"><tr><th>#</th><th>Player</th><th>Personal rule (length)</th></tr>' + rows + '</table>';
  }

  // ---------------- Network host: new game in the same room ----------------
  async function netGame() {
    runId++; const myRun = runId;
    net = true; skipping = false; rollResolver = null; me = 0; curSeat = null; gameNo++;
    seatIds = room.players.map((p) => p.id).slice(0, NUM_PLAYERS);
    while (seatIds.length < NUM_PLAYERS) seatIds.push(null);
    const humans = room.players.slice(0, NUM_PLAYERS);
    const botNames = DP.botNames(NUM_PLAYERS - humans.length);
    const names = seatIds.map((id, i) => (id ? humans[i].name : botNames[i - humans.length]));
    // Every human writes a rule in secret, at the same time. Nothing is revealed until all are in.
    const valid = (r) => (r && typeof r === 'object' && E.ruleValid(r.t, r.e) ? { t: r.t, e: r.e } : E.botPickRule());
    const hostRule = new Promise((res) => rulePicker((rule) => {
      DPNet.waiting(app.main, 'Rule locked in. Waiting for the other players to write theirs…');
      res(rule);
    }, 'You are ' + names[0] + ' (seat 1)'));
    const rules = await Promise.all(seatIds.map((id, i) => {
      if (i === 0) return hostRule;
      if (!id) return E.botPickRule();
      return room.ask(id, 'rule', { phase: 'rule', g: gameNo, me: i, name: names[i] }, { fallback: () => E.botPickRule() }).then(valid);
    }));
    if (myRun !== runId) return;
    const colors = DP.shuffle(DP.COLORS.slice(0, 12));
    s = E.newGame(names.map((n, i) => ({ name: n, isHuman: !!seatIds[i], color: colors[i], rule: rules[i] })));
    buildRace();
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'reveal', gameNo); });
    await DP.modal({ title: 'Rules revealed: turn order', html: revealHtml(), buttons: [{ label: 'Start the race', value: true, primary: true }] });
    if (myRun !== runId) return;
    raceLoop(myRun);
  }

  /** Redacted snapshot for one seat. Rules, positions and tickets are public; the RNG and tie-break draws are not. */
  function viewFor(seat) {
    return {
      phase: 'race', g: gameNo, me: seat, cur: curSeat, face: s.lastFace, faceSeq,
      turnText: curSeat == null ? '' : s.players[curSeat].name + '\'s turn…',
      s: {
        round: s.round, group: s.group, order: s.order.slice(), over: s.over, finishOrder: s.finishOrder.slice(),
        players: s.players.map((p) => ({ id: p.id, name: p.name, isHuman: p.isHuman, color: p.color, rule: { t: p.rule.t, e: p.rule.e },
          pos: p.pos, finished: p.finished, place: p.place, tickets: p.tickets, jailed: p.jailed, jailTurns: p.jailTurns, dnf: !!p.dnf })),
      },
    };
  }
  function pushViews() {
    if (!net || !room || room.role !== 'host' || !s) return;
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  // ---------------- Race UI ----------------
  function buildRace() {
    DP.clear(app.main);
    els.status = h('div', { class: 'dp-status' });
    els.group = h('div', { class: 'rr-group' });
    els.track = h('div', { class: 'rr-track', 'aria-label': 'Race track' });
    els.die = h('div', { class: 'rr-die', 'aria-label': 'Die' }, '·');
    els.turn = h('div', { class: 'rr-turn' }, '');
    els.roll = h('button', { class: 'dp-btn primary', disabled: true, onclick: doRollClick }, '🎲 Roll');
    els.speed = h('button', { class: 'dp-btn', onclick: toggleSpeed }, 'Speed: normal');
    els.skip = h('button', { class: 'dp-btn dp-hidden', onclick: () => { skipping = true; els.skip.disabled = true; } }, 'Skip to end');
    els.players = h('div', { class: 'rr-players' });
    const logWrap = h('div');
    log = DP.log(logWrap);
    if (net && room.role === 'host') { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
    if (net && room.role === 'client') { els.speed.classList.add('dp-hidden'); }
    app.main.appendChild(h('div', { class: 'dp-stack' },
      els.status, els.group, els.track,
      h('div', { class: 'rr-play' }, els.die, els.turn),
      h('div', { class: 'dp-row' }, els.roll, els.speed, els.skip),
      els.players, logWrap));
    render();
  }

  function toggleSpeed() {
    speed = speed === 1 ? 0.35 : 1;
    els.speed.textContent = 'Speed: ' + (speed === 1 ? 'normal' : 'fast');
  }

  function doRollClick() {
    if (rollResolver) { const r = rollResolver; rollResolver = null; els.roll.disabled = true; r(); }
  }
  document.addEventListener('keydown', (e) => {
    if (!rollResolver || modalOpen()) return;
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'r' || e.key === 'R') { e.preventDefault(); doRollClick(); }
  });

  function cellPos(i) {
    const row = Math.floor(i / 7), c = i % 7;
    return { row: row + 1, col: (row % 2 === 0 ? c : 6 - c) + 1 };
  }

  function render(curId) {
    if (!s || skipping && !s.over) return;
    if (curId !== undefined) curSeat = curId;
    const mine = s.players[me];
    DP.clear(els.status);
    if (net) els.status.append(h('span', { class: 'dp-pill accent' }, '👤 You: ' + mine.name));
    els.status.append(
      h('span', { class: 'dp-pill' }, 'Round ' + s.round),
      h('span', { class: 'dp-pill accent' }, '⚖ ' + E.GROUP_RULES[s.group].name),
      h('span', { class: 'dp-pill' }, mine.finished ? '🏁 #' + mine.place : (mine.jailed ? '🔒 ' : '📍 ') + mine.pos + '/' + E.BOARD_LEN),
      h('span', { class: 'dp-pill' }, '🎟 ' + mine.tickets));
    els.group.textContent = 'Group rule: ' + E.GROUP_RULES[s.group].text;
    DP.clear(els.track);
    for (let i = 0; i <= E.BOARD_LEN; i++) {
      const cp = cellPos(i);
      const office = E.OFFICES.includes(i);
      const here = s.players.filter((p) => p.pos === i && (i < E.BOARD_LEN || p.finished));
      els.track.appendChild(h('div', { class: 'rr-cell' + (office ? ' office' : '') + (i === 0 ? ' start' : '') + (i === E.BOARD_LEN ? ' goal' : ''), style: { gridRow: cp.row, gridColumn: cp.col } },
        h('div', { class: 'rr-num' }, h('span', null, i === 0 ? 'Start' : i === E.BOARD_LEN ? '🏁' : String(i)), office ? h('span', null, '🏢') : null),
        h('div', { class: 'rr-toks' }, here.map((p) => h('span', { class: 'rr-tok' + (p.id === me ? ' me' : '') + (p.jailed ? ' jail' : ''), style: { background: p.color }, title: p.name + youTag(p) }, p.id === me ? 'Y' : p.name[0])))));
    }
    DP.clear(els.players);
    s.order.forEach((id) => {
      const p = s.players[id];
      const st = p.finished ? (p.dnf ? '#' + p.place : '🏁 #' + p.place) : (p.jailed ? '🔒 ' : '') + p.pos + (p.tickets ? ' · 🎟' + p.tickets : '');
      els.players.appendChild(h('div', { class: 'rr-prow' + (id === curId ? ' cur' : '') },
        h('span', { class: 'rr-dot', style: { background: p.color } }),
        h('div', null, h('div', { style: { fontWeight: p.isHuman ? 800 : 600 } }, p.name + youTag(p)), h('div', { class: 'rr-rule' }, E.ruleText(p.rule))),
        h('span', { class: 'rr-st' }, st)));
    });
    pushViews();
  }

  function showFace(face) {
    if (skipping) return;
    faceSeq++;
    els.die.textContent = FACE_ICON[face] || face;
    els.die.classList.remove('roll'); void els.die.offsetWidth; els.die.classList.add('roll');
  }

  async function humanAsk(req, p) {
    if (req.kind === 'prisonTicket') {
      return DP.modal({ title: 'Prison!', html: '<p class="rr-ask">You rolled Prison. Spend 1 of your ' + p.tickets + ' Escape Ticket(s) to stay free?</p>', dismissable: false,
        buttons: [{ label: 'Go to Prison', value: false }, { label: 'Use ticket', value: true, primary: true }] });
    }
    if (req.kind === 'jailTicket') {
      return DP.modal({ title: 'You are in Prison', html: '<p class="rr-ask">Spend an Escape Ticket to walk out and take a normal turn? (You have ' + p.tickets + '.) Otherwise you roll for Escape.</p>', dismissable: false,
        buttons: [{ label: 'Roll for Escape', value: false }, { label: 'Use ticket', value: true, primary: true }] });
    }
    if (req.kind === 'office') {
      for (;;) {
        const c = await DP.modal({ title: 'Office 🏢', html: '<p class="rr-ask">You landed on an Office. Choose one benefit.</p><p class="dp-muted">Current group rule: <strong>' + E.GROUP_RULES[s.group].name + '</strong>: ' + DP.esc(E.GROUP_RULES[s.group].text) + '</p>', dismissable: false,
          buttons: [{ label: '🎟 Escape Ticket', value: 'ticket', primary: true }, { label: '🎲 Roll again', value: 'reroll' }, { label: '⚖ Change group rule…', value: 'group' }] });
        if (c !== 'group') return c;
        const gs = req.options.filter((o) => o.startsWith('group:')).map((o) => o.slice(6));
        const html = '<ul class="rr-ask">' + gs.map((g) => '<li><strong>' + E.GROUP_RULES[g].name + '</strong>: ' + DP.esc(E.GROUP_RULES[g].text) + '</li>').join('') + '</ul>';
        const g = await DP.modal({ title: 'New group rule', html, dismissable: false,
          buttons: gs.map((g) => ({ label: E.GROUP_RULES[g].name, value: 'group:' + g })).concat([{ label: 'Back', value: null }]) });
        if (g) return g;
      }
    }
    throw new Error('unknown ask ' + req.kind);
  }

  async function raceLoop(myRun) {
    log.add('The race begins! Group rule: ' + E.GROUP_RULES[s.group].name + '.');
    while (!s.over) {
      if (myRun !== runId) return;
      const p = E.current(s);
      render(p.id);
      if (remote(p.id)) {
        els.turn.textContent = p.name + '\'s turn…';
        render(p.id);
        await room.ask(seatIds[p.id], 'roll', viewFor(p.id), { fallback: () => true });
        if (myRun !== runId) return;
      } else if (p.isHuman) {
        els.turn.textContent = p.jailed ? 'Your turn. You are in Prison.' : 'Your turn: roll the die.';
        els.roll.disabled = false; els.roll.focus({ preventScroll: true });
        await new Promise((r) => { rollResolver = r; });
        if (myRun !== runId) return;
      } else {
        els.turn.textContent = p.name + '\'s turn…';
        await delay(350);
      }
      const gen = E.playTurn(s, p);
      let x = gen.next();
      while (!x.done) {
        const y = x.value; let ans;
        if (y.type === 'event') {
          if (!skipping) log.add(y.msg);
          if (y.face) showFace(y.face);
          render(p.id);
          await delay(p.isHuman ? 600 : 550);
        } else {
          if (remote(p.id)) {
            const bot = () => E.botDecide(s, p, y);
            ans = await room.ask(seatIds[p.id], y.kind, Object.assign(viewFor(p.id), { req: { kind: y.kind, options: y.options } }), { fallback: bot });
            if (!y.options.includes(ans)) ans = bot();      // never trust a malformed answer
          } else ans = p.isHuman ? await humanAsk(y, p) : E.botDecide(s, p, y);
        }
        if (myRun !== runId) return;
        x = gen.next(ans);
      }
      const wasHumanDone = net ? s.players.every((q) => !q.isHuman || q.finished) : s.players[0].finished;
      E.advance(s);
      if (wasHumanDone && !skipping) els.skip.classList.remove('dp-hidden');
    }
    skipping = false;
    els.skip.classList.add('dp-hidden');
    render();
    els.turn.textContent = 'Race over.';
    curSeat = null;
    pushViews();
    if (net) room.push('*', 'result', gameNo);
    finishGame();
  }

  function finishGame() {
    const rows = s.finishOrder.map((id) => {
      const p = s.players[id]; const pc = E.piecesFor(p.place);
      return '<tr><td>#' + p.place + '</td><td>' + DP.esc(p.name + youTag(p)) + '</td><td>' + (pc > 0 ? '+' : '') + pc + '</td></tr>';
    }).join('');
    if (!net || room.role === 'host') log.add('Final order: ' + s.finishOrder.map((id) => '#' + s.players[id].place + ' ' + s.players[id].name).join(', '));
    const mine = s.players[me], pc = E.piecesFor(mine.place);
    const win = mine.place <= 5;
    const title = mine.place <= 3 ? 'Podium! ' + (pc > 0 ? '+' : '') + pc + ' pieces' : win ? 'Safe — no penalty' : 'Penalty: ' + pc + ' pieces';
    DP.showResult({ win, title, html: '<p>' + (net ? DP.esc(mine.name) + ', you' : 'You') + ' finished <strong>#' + mine.place + '</strong> of ' + s.players.length + '.</p><table class="rr-table"><tr><th>Place</th><th>Player</th><th>Pieces</th></tr>' + rows + '</table>', onAgain: net ? netAgain : start });
  }
  function netAgain() {
    if (room.role === 'host') netGame();
    else DP.toast('Waiting for the host to start the next race…');
  }

  // ---------------- Network client: render the host's views, answer its asks ----------------
  function netClient() {
    net = true;
    DP.clear(app.main);
    const wait = h('div', { class: 'dp-card' });
    app.main.appendChild(wait);
    DPNet.waiting(wait, 'Connected. Waiting for ' + room.hostName + ' to start…');
    let seenFace = 0;
    const done = {};   // reveal/result already shown, per game number (pushes are replayed after a reconnect)
    const apply = (v) => {
      if (!v || v.phase !== 'race' || v.g < gameNo) return;   // stale view from an earlier race
      gameNo = v.g; s = v.s; me = v.me;
      if (!els.track || !document.body.contains(els.track)) { faceSeq = 0; seenFace = 0; buildRace(); }
      render(v.cur);
      els.turn.textContent = v.s.over ? 'Race over.' : v.cur === me ? (rollResolver ? 'Your turn: roll the die.' : 'Your turn…') : v.turnText || '';
      if (v.faceSeq !== seenFace && v.face) { seenFace = v.faceSeq; showFace(v.face); }
    };
    room.on('view', apply);
    room.on('log', (m) => { if (log && els.track && document.body.contains(els.track)) log.add(m); });
    room.on('reveal', (g) => { if (s && g === gameNo && !done['r' + g]) done['r' + g] = DP.modal({ title: 'Rules revealed: turn order', html: revealHtml(), buttons: [{ label: 'OK', value: true, primary: true }] }); });
    room.on('result', (g) => { if (s && g === gameNo && !done['f' + g]) { done['f' + g] = true; finishGame(); } });
    room.on('cancel', () => {
      rollResolver = null; if (els.roll) els.roll.disabled = true;
      document.querySelectorAll('.rr-ask').forEach((b) => b.closest('.dp-modal-backdrop').remove());
    });
    room.onAsk('rule', (v) => new Promise((res) => {
      s = null; me = v.me; gameNo = Math.max(gameNo, v.g);
      rulePicker((rule) => {
        DP.clear(app.main);
        const c = h('div', { class: 'dp-card' }); app.main.appendChild(c);
        DPNet.waiting(c, 'Rule locked in. Waiting for the other players to write theirs…');
        res(rule);
      }, 'You are ' + v.name + ' (seat ' + (v.me + 1) + ')');
    }));
    room.onAsk('roll', (v) => new Promise((res) => {
      rollResolver = () => res(true);
      apply(v);
      els.turn.textContent = s.players[me].jailed ? 'Your turn. You are in Prison.' : 'Your turn: roll the die.';
      els.roll.disabled = false; els.roll.focus({ preventScroll: true });
    }));
    ['prisonTicket', 'jailTicket', 'office'].forEach((kind) => room.onAsk(kind, (v) => { apply(v); return humanAsk(v.req, s.players[me]); }));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-rules-race', min: 2, max: NUM_PLAYERS });
    if (!r) return start();                 // unchanged local game
    room = r;
    if (room.role === 'host') netGame(); else netClient();
  })();
})();
