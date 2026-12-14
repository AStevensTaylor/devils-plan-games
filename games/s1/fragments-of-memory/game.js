(function () {
  'use strict';
  const { h } = DP;
  const E = window.FragmentsEngine;

  const RULES = `
<p><strong>Goal:</strong> as a team, answer <strong>10 memory questions in a row</strong> about a hospital scene you all studied. Ten correct answers win the prize. A single wrong answer and the whole team gets nothing.</p>
<h3>Setup</h3>
<ul>
  <li>The team has 4 members: you and 3 bots.</li>
  <li>Pick a difficulty. <em>Easy</em> has 4 rooms and 75 s of study time, <em>Normal</em> has 6 rooms and 60 s, <em>Hard</em> has 9 rooms and 50 s.</li>
  <li><strong>Study phase:</strong> everyone looks at the same ward: room numbers, the patient in each bed, blanket colors, the item on each bedside table, the heart-rate monitor, any IV drip stands 💧, and the hallway (clock, nurses, wheelchairs). Tap <em>I'm ready</em> to end your study early. After that the scene is hidden.</li>
</ul>
<h3>Entry order</h3>
<ul>
  <li>Each bot rates its own memory with 1 to 5 stars. Those ratings are honest, but people misjudge themselves, so they're only a rough guide.</li>
  <li>You decide the order in which the 4 of you enter the answer room. You're in the order too.</li>
</ul>
<h3>Answering</h3>
<ul>
  <li>Only one player is in the answer room at a time. The others wait outside and never see the questions.</li>
  <li>The player in the room sees the current question and must either:
    <ul>
      <li><strong>Answer.</strong> If it's correct, the next question comes up and <em>the same player stays in the room</em>. If it's wrong, the match ends in failure.</li>
      <li><strong>Pass.</strong> That player leaves for good and can't come back. The next player in the order enters and faces the <em>same</em> question.</li>
    </ul></li>
  <li>The last player in the order can't pass. They have to answer every remaining question.</li>
</ul>
<h3>End</h3>
<ul>
  <li><strong>Win:</strong> all 10 questions answered correctly. Your personal score is how many of the 10 you answered yourself.</li>
  <li><strong>Lose:</strong> any wrong answer.</li>
</ul>
<h3>House rules</h3>
<ul>
  <li>The scene is a generated hospital ward instead of a real set, and every question is multiple choice with 4 options. Keys 1 to 4 pick an option and P passes.</li>
  <li>You have a time limit on each question (30 s, or 25 s on Hard). If time runs out you automatically pass. If you're last in line and can't pass, running out of time counts as a wrong answer.</li>
  <li>The bot star ratings and the entry order you choose are house additions, so your decisions matter even while a bot is answering.</li>
  <li>Questions get harder as the run goes on.</li>
  <li>When a bot answers correctly, the question and answer go in the log. Questions a bot passes on stay hidden.</li>
  <li><strong>Multiplayer:</strong> up to 4 people can play on their own devices (Host game / Join with code). Humans take team seats and bots fill the rest. The host picks the difficulty and sets the entry order, study ends when every player is ready or time runs out, and each player only sees a question while they are in the answer room.</li>
</ul>`;

  const app = DP.mount({ id: 's1-fragments-of-memory', rules: RULES });

  let token = 0;            // bumps on restart to cancel any pending async flow
  let timers = [];
  let keyHandler = null;
  let difficulty = 'normal';
  let state, log;

  // ---------- network play (host-authoritative; see docs/ARCHITECTURE.md) ----------
  let mode = 'local';       // 'local' | 'net'
  let room = null;          // DPNet room when mode === 'net'
  let seatIds = [];         // net host: DPNet player id per seat (player id); null = bot
  let me = 0;               // seat shown on this screen
  let studyCtl = null;      // net host: { t, ready:Set, finish } during the study phase
  let draftOrder = null;    // net host: entry order while the host is still arranging it
  const net = () => mode === 'net';
  const isHost = () => net() && room.role === 'host';
  const remote = (i) => isHost() && !!seatIds[i] && seatIds[i] !== 'host';

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (keyHandler) keyHandler(e);
  });

  function stopTimers() { timers.forEach((t) => t.stop()); timers = []; }
  function pname(p) { return net() ? (p.id === me ? 'You' : p.name) : (p.human ? 'You' : p.name); }
  // Name for log lines (net logs are mirrored to every device, so use real names there).
  function lname(p) { return net() ? p.name : pname(p); }
  function isMe(p) { return net() ? p.id === me : p.human; }

  // ---------- scene rendering ----------
  function clockSvg(H, M) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'fm-clock'); svg.setAttribute('aria-label', 'Wall clock');
    const add = (tag, attrs) => { const el = document.createElementNS(ns, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); svg.appendChild(el); return el; };
    add('circle', { cx: 50, cy: 50, r: 46, class: 'fm-clock-face' });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      add('line', { x1: 50 + Math.sin(a) * 38, y1: 50 - Math.cos(a) * 38, x2: 50 + Math.sin(a) * 44, y2: 50 - Math.cos(a) * 44, class: 'fm-clock-tick' });
    }
    const ha = (((H % 12) + M / 60) / 12) * Math.PI * 2, ma = (M / 60) * Math.PI * 2;
    add('line', { x1: 50, y1: 50, x2: 50 + Math.sin(ha) * 24, y2: 50 - Math.cos(ha) * 24, class: 'fm-clock-hour' });
    add('line', { x1: 50, y1: 50, x2: 50 + Math.sin(ma) * 36, y2: 50 - Math.cos(ma) * 36, class: 'fm-clock-min' });
    add('circle', { cx: 50, cy: 50, r: 4, class: 'fm-clock-pin' });
    return svg;
  }

  function renderScene(scene) {
    const H = scene.hall;
    const hall = h('div', { class: 'fm-hall' },
      h('div', { class: 'fm-hall-clock' }, clockSvg(H.clockH, H.clockM)),
      h('div', { class: 'fm-hall-group' }, h('div', { class: 'fm-hall-label' }, 'Nurses'),
        h('div', { class: 'fm-emoji-row' }, DP.range(H.nurses).map(() => h('span', null, '👩‍⚕️')))),
      h('div', { class: 'fm-hall-group' }, h('div', { class: 'fm-hall-label' }, 'Wheelchairs'),
        h('div', { class: 'fm-emoji-row' }, H.wheelchairs ? DP.range(H.wheelchairs).map(() => h('span', null, '🦽')) : h('span', { class: 'dp-muted dp-small' }, 'none'))));
    const rooms = h('div', { class: 'fm-rooms', style: { gridTemplateColumns: 'repeat(' + scene.cols + ', minmax(0, 1fr))' } },
      scene.rooms.map((r) => {
        const col = E.COLORS[r.color];
        return h('div', { class: 'fm-room' },
          h('div', { class: 'fm-room-num' }, 'Room ' + r.num),
          h('div', { class: 'fm-room-top' },
            h('span', { class: 'fm-monitor dp-mono' }, '♥ ' + r.monitor),
            h('span', { class: 'fm-iv', title: r.iv ? 'IV drip' : '' }, r.iv ? '💧' : '')),
          h('div', { class: 'fm-bed' },
            h('span', { class: 'fm-patient' }, E.PATIENTS[r.patient].emoji),
            h('div', { class: 'fm-blanket', style: { background: col.hex } })),
          h('div', { class: 'fm-table' }, h('span', { class: 'fm-item' }, E.ITEMS[r.item].emoji)));
      }));
    return h('div', { class: 'fm-scene' }, hall, rooms);
  }

  // ---------- screens ----------
  function start() {
    token++; stopTimers(); keyHandler = null; studyCtl = null; draftOrder = null;
    DP.clear(app.main);
    const diffBtns = Object.values(E.DIFFS).map((d) => h('button', {
      class: 'dp-btn' + (d.key === difficulty ? ' primary' : ''),
      onclick: () => { difficulty = d.key; start(); },
    }, d.label));
    const info = E.DIFFS[difficulty];
    app.main.appendChild(h('div', { class: 'dp-stack' },
      h('div', { class: 'dp-card dp-stack' },
        h('h2', null, '🏥 Fragments of Memory'),
        h('p', { class: 'dp-muted' }, 'Study a hospital ward. Then your team of 4 has to answer 10 questions about it without a single mistake. Whoever is in the answer room keeps answering or passes, and passing means leaving for good.'),
        h('div', null, h('strong', null, 'Difficulty')),
        h('div', { class: 'dp-row' }, diffBtns),
        h('p', { class: 'dp-small dp-muted' }, info.rooms + ' rooms · ' + info.study + ' s study · ' + info.answerTime + ' s per question'),
        net() ? teamList() : null,
        h('button', { class: 'dp-btn primary block', onclick: beginStudy }, net() ? 'Start studying (everyone)' : 'Start studying'))));
    if (isHost()) pushSetup();
  }

  // Net: humans take seats 0.. in join order (host first); remaining seats are bots.
  function teamList() {
    const humans = room.players.map((p) => p.name);
    return h('div', { class: 'dp-stack fm-team' },
      h('div', null, h('strong', null, 'Your team')),
      h('div', { class: 'dp-row' }, DP.range(4).map((i) => h('span', { class: 'dp-pill' + (i === me ? ' accent' : '') },
        i < humans.length ? humans[i] + (i === me ? ' (you)' : '') : 'Bot'))),
      h('p', { class: 'dp-small dp-muted' }, 'You are the host: pick the difficulty, then everyone studies the same ward. You also set the entry order.'));
  }
  function pushSetup() {
    room.players.forEach((pl, i) => { if (remote(i)) room.push(pl.id, 'view', { status: 'setup', me: i, diff: difficulty, names: room.players.map((x) => x.name), host: room.players[0].name }); });
  }

  function beginStudy() {
    const my = ++token; stopTimers();
    if (net()) {
      // Remote humans replace bots 1..k. They keep a bot memory only as the disconnect fallback (never sent).
      const humans = room.players.map((p) => p.name);
      const bots = DP.botNames(3);
      state = E.newGame({ difficulty, names: DP.range(3).map((i) => humans[i + 1] || bots[i]) });
      state.players[0].name = humans[0];
      for (let i = 1; i < humans.length; i++) state.players[i].human = true;
      draftOrder = null;
    } else {
      state = E.newGame({ difficulty, names: DP.botNames(3) });
    }
    const d = E.DIFFS[difficulty];
    DP.clear(app.main);
    let finished = false;
    const finish = () => { if (finished || my !== token) return; finished = true; stopTimers(); keyHandler = null; studyCtl = null; orderScreen(); };
    const t = DP.timer(d.study, null, finish); timers.push(t);
    const readyBtn = h('button', { class: 'dp-btn primary', onclick: net() ? () => markReady(0) : finish }, "I'm ready");
    if (net()) {
      const readyLine = h('span', { class: 'dp-small dp-muted' });
      studyCtl = { t, ready: new Set(), finish, readyBtn, readyLine };
      keyHandler = (e) => { if (e.key === 'Enter') { e.preventDefault(); markReady(0); } };
      app.main.appendChild(h('div', { class: 'dp-stack' },
        h('div', { class: 'dp-status' },
          h('span', { class: 'dp-pill accent' }, '👀 Study'), t.el,
          h('span', { class: 'dp-pill' }, d.label)),
        h('p', { class: 'dp-small dp-muted fm-hint' }, 'Memorize everything you can: room numbers, patients, blanket colors, items, monitors, IV drips 💧, and the hallway. Study ends when every player is ready or time runs out.'),
        renderScene(state.scene),
        h('div', { class: 'dp-row' }, readyLine, h('div', { class: 'dp-grow' }), readyBtn)));
      checkReady();
      return;
    }
    keyHandler = (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(); } };
    app.main.appendChild(h('div', { class: 'dp-stack' },
      h('div', { class: 'dp-status' },
        h('span', { class: 'dp-pill accent' }, '👀 Study'), t.el,
        h('span', { class: 'dp-pill' }, d.label)),
      h('p', { class: 'dp-small dp-muted fm-hint' }, 'Memorize everything you can: room numbers, patients, blanket colors, items, monitors, IV drips 💧, and the hallway.'),
      renderScene(state.scene),
      h('div', { class: 'dp-row' }, h('div', { class: 'dp-grow' }), readyBtn)));
  }

  // Net host: a human seat finished studying. Offline seats count as ready so nobody waits on them.
  function markReady(seat) {
    if (!studyCtl || !state || state.status !== 'study') return;
    studyCtl.ready.add(seat);
    checkReady();
  }
  function checkReady() {
    if (!studyCtl) return;
    const humans = room.players.map((_, i) => i);
    const done = humans.filter((i) => studyCtl.ready.has(i) || (i > 0 && !room.isOnline(seatIds[i])));
    if (done.length >= humans.length) { studyCtl.finish(); return; }
    const mine = studyCtl.ready.has(0);
    studyCtl.readyBtn.disabled = mine;
    studyCtl.readyBtn.textContent = mine ? 'Waiting for teammates…' : "I'm ready";
    studyCtl.readyLine.textContent = done.length + ' / ' + humans.length + ' ready';
    pushViews();
  }

  function stars(n) { return '★'.repeat(n) + '☆'.repeat(5 - n); }

  function orderScreen() {
    const my = token;
    state.status = 'order';
    let order = state.players.map((p) => p.id);
    DP.clear(app.main);
    const list = h('div', { class: 'fm-order' });
    const draw = () => {
      DP.clear(list);
      order.forEach((id, i) => {
        const p = state.players[id];
        list.appendChild(h('div', { class: 'fm-order-row' + (isMe(p) ? ' me' : '') },
          h('span', { class: 'fm-order-pos' }, String(i + 1)),
          h('span', { class: 'dp-grow' }, h('strong', null, pname(p)), h('br'),
            h('span', { class: 'dp-small dp-muted' }, p.human ? (isMe(p) ? 'Your own memory' : 'Player on another device') : 'Self-rating ' + stars(p.rating))),
          h('button', { class: 'dp-iconbtn', 'aria-label': 'Move up', disabled: i === 0, onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; draw(); } }, '↑'),
          h('button', { class: 'dp-iconbtn', 'aria-label': 'Move down', disabled: i === order.length - 1, onclick: () => { [order[i + 1], order[i]] = [order[i], order[i + 1]]; draw(); } }, '↓')));
      });
      if (isHost()) { draftOrder = order.slice(); pushViews(); }
    };
    draw();
    app.main.appendChild(h('div', { class: 'dp-stack' },
      h('div', { class: 'dp-status' }, h('span', { class: 'dp-pill accent' }, '📋 Entry order'), h('span', { class: 'dp-pill' }, 'Scene hidden')),
      h('div', { class: 'dp-card dp-stack' },
        h('p', { class: 'dp-small dp-muted' }, 'Decide who enters the answer room first. A player who passes leaves for good, and the last player in line has to answer everything that remains.'),
        list,
        h('button', { class: 'dp-btn primary block', onclick: () => { if (my !== token) return; draftOrder = null; E.setOrder(state, order); quizScreen(); } }, 'Begin the questions'))));
  }

  let ui = null;

  function quizScreen() {
    DP.clear(app.main);
    ui = {
      qPill: h('span', { class: 'dp-pill accent' }),
      seatPill: h('span', { class: 'dp-pill' }),
      timerSlot: h('span'),
      lineup: h('div', { class: 'fm-lineup' }),
      stage: h('div', { class: 'dp-card fm-stage' }),
    };
    const logWrap = h('div');
    app.main.appendChild(h('div', { class: 'dp-stack' },
      h('div', { class: 'dp-status' }, ui.qPill, ui.seatPill, ui.timerSlot),
      ui.lineup, ui.stage, logWrap));
    log = DP.log(logWrap);
    if (isHost()) { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
    log.add('Entry order: ' + state.order.map((id) => lname(state.players[id])).join(' → ') + '.');
    loop(token);
  }

  function refreshStatus() {
    ui.qPill.textContent = 'Question ' + Math.min(state.q + 1, E.NUM_QUESTIONS) + ' / ' + E.NUM_QUESTIONS;
    const p = E.seatPlayer(state);
    ui.seatPill.textContent = '🚪 ' + pname(p) + (E.canPass(state) ? '' : ' · last');
    DP.clear(ui.lineup);
    state.order.forEach((id, i) => {
      const pl = state.players[id];
      const cls = i === state.seat && state.status === 'quiz' ? 'seat' : pl.out ? 'out' : i < state.seat ? 'out' : 'wait';
      ui.lineup.appendChild(h('div', { class: 'fm-chip ' + cls + (isMe(pl) ? ' me' : '') },
        h('span', null, pname(pl)),
        h('small', null, cls === 'seat' ? 'in room' : pl.out ? 'passed' : 'waiting'),
        pl.answered ? h('small', null, '✓ ' + pl.answered) : null));
    });
  }

  async function loop(my) {
    while (my === token && state.status === 'quiz') {
      refreshStatus();
      pushViews();
      const p = E.seatPlayer(state);
      if (remote(p.id)) await remoteTurn(my, p);
      else if (p.human && (!net() || p.id === me)) await humanTurn(my);
      else await botTurn(my, p);
    }
    pushViews();
    if (my !== token) return;
    await DP.sleep(500);
    if (my !== token) return;
    endScreen();
  }

  function botTurn(my, p) {
    return (async () => {
      DP.clear(ui.stage);
      ui.stage.appendChild(h('div', { class: 'fm-wait' },
        h('div', { class: 'fm-door' }, '🚪'),
        h('div', null, h('strong', null, p.name), ' is in the answer room facing question ' + (state.q + 1) + '…'),
        h('div', { class: 'dp-small dp-muted' }, 'You wait outside and can’t see the question.')));
      await DP.sleep(900 + Math.random() * 700);
      if (my !== token) return;
      const q = E.currentQuestion(state);
      const qNo = state.q + 1;
      const d = E.botDecide(state);
      if (d.type === 'pass') {
        E.pass(state);
        log.add('🚶 ' + p.name + ' passed on question ' + qNo + ' and left. ' + lname(E.seatPlayer(state)) + ' goes in.');
        DP.toast(p.name + ' passed');
      } else {
        const res = E.answer(state, d.choice);
        if (res.correct) log.add('✅ Q' + qNo + ' (' + p.name + '): ' + q.text + ' → ' + q.options[d.choice].label);
        else log.add('❌ Q' + qNo + ' (' + p.name + '): ' + q.text + ' → answered ' + q.options[d.choice].label + ', but it was ' + q.options[q.answer].label + '.');
      }
      await DP.sleep(500);
    })();
  }

  function logTimeout(p, res, q, qNo) {
    if (res.passed) log.add('⏱ Time ran out for ' + p.name + ' on Q' + qNo + '. They passed automatically and left. ' + lname(E.seatPlayer(state)) + ' goes in.');
    else log.add('⏱ Time ran out for ' + p.name + ' on Q' + qNo + '. They were last in line, so the match fails. ' + q.text + ' → ' + q.options[q.answer].label + '.');
  }

  // Net host: a remote player is in the answer room. Their device shows the question and runs the clock;
  // if they drop, the bot memory kept for their seat answers (fallback), and a host-side guard stops a stall.
  function remoteTurn(my, p) {
    return (async () => {
      DP.clear(ui.stage);
      ui.stage.appendChild(h('div', { class: 'fm-wait' },
        h('div', { class: 'fm-door' }, '🚪'),
        h('div', null, h('strong', null, p.name), ' is in the answer room facing question ' + (state.q + 1) + '…'),
        h('div', { class: 'dp-small dp-muted' }, 'You wait outside and can’t see the question.')));
      const q = E.currentQuestion(state);
      const qNo = state.q + 1;
      const id = seatIds[p.id];
      const fallback = () => E.botDecide(state);
      let guardTimer;
      const guard = new Promise((res) => { guardTimer = setTimeout(() => res('guard'), (E.DIFFS[state.diff].answerTime + 15) * 1000); });
      let d = await Promise.race([room.ask(id, 'turn', viewFor(p.id), { fallback }), guard]);
      clearTimeout(guardTimer);
      if (my !== token || state.status !== 'quiz') return;
      if (d === 'guard') { room.cancelAsks(id); d = { type: 'timeout' }; }
      const valid = d && ((d.type === 'answer' && Number.isInteger(d.choice) && d.choice >= 0 && d.choice < 4) ||
        (d.type === 'pass' && E.canPass(state)) || d.type === 'timeout');
      if (!valid) d = fallback();
      if (d.type === 'timeout') {
        logTimeout(p, E.timeout(state), q, qNo);
      } else if (d.type === 'pass') {
        E.pass(state);
        log.add('🚶 ' + p.name + ' passed on question ' + qNo + ' and left. ' + lname(E.seatPlayer(state)) + ' goes in.');
        DP.toast(p.name + ' passed');
      } else {
        const res = E.answer(state, d.choice);
        if (res.correct) log.add('✅ Q' + qNo + ' (' + p.name + '): ' + q.text + ' → ' + q.options[d.choice].label);
        else log.add('❌ Q' + qNo + ' (' + p.name + '): ' + q.text + ' → answered ' + q.options[d.choice].label + ', but it was ' + q.options[q.answer].label + '.');
      }
      await DP.sleep(500);
    })();
  }

  function humanTurn(my) {
    return new Promise((resolve) => {
      const q = E.currentQuestion(state);
      const qNo = state.q + 1;
      let done = false;
      const t = DP.timer(E.DIFFS[state.diff].answerTime, null, () => act('timeout'));
      timers.push(t);
      DP.clear(ui.timerSlot); ui.timerSlot.appendChild(t.el);
      const finish = () => { done = true; t.stop(); keyHandler = null; DP.clear(ui.timerSlot); setTimeout(resolve, 700); };
      function act(kind, idx) {
        if (done || my !== token) return;
        if (kind === 'timeout') {
          const res = E.timeout(state);
          if (net()) logTimeout(state.players[me], res, q, qNo);
          else if (res.passed) log.add('⏱ Time ran out on Q' + qNo + '. You passed automatically and left.');
          else log.add('⏱ Time ran out on Q' + qNo + '. You were last in line, so the match fails. The answer was ' + q.options[q.answer].label + '.');
          finish(); return;
        }
        if (kind === 'pass') {
          if (!E.canPass(state)) return;
          E.pass(state);
          log.add('🚶 ' + (net() ? state.players[me].name : 'You') + ' passed on question ' + qNo + ' and left. ' + lname(E.seatPlayer(state)) + ' goes in.');
          finish(); return;
        }
        const res = E.answer(state, idx);
        btns.forEach((b, i) => { b.disabled = true; if (i === q.answer) b.classList.add('right'); else if (i === idx) b.classList.add('wrong'); });
        passBtn.disabled = true;
        const who = net() ? state.players[me].name : 'You';
        if (res.correct) log.add('✅ Q' + qNo + ' (' + who + '): ' + q.text + ' → ' + q.options[idx].label);
        else log.add('❌ Q' + qNo + ' (' + who + '): ' + (net() ? q.text + ' → ' : '') + 'answered ' + q.options[idx].label + ', but it was ' + q.options[q.answer].label + '.');
        finish();
      }
      const btns = q.options.map((o, i) => h('button', { class: 'dp-btn fm-opt', onclick: () => act('answer', i) },
        h('span', { class: 'fm-key' }, String(i + 1)),
        o.color ? h('span', { class: 'fm-swatch', style: { background: o.color } }) : null,
        h('span', null, o.label)));
      const canPass = E.canPass(state);
      const passBtn = h('button', { class: 'dp-btn ghost block', disabled: !canPass, onclick: () => act('pass') },
        canPass ? 'Pass (P): leave for good, next player takes this question' : 'You are last in line and cannot pass');
      DP.clear(ui.stage);
      ui.stage.appendChild(h('div', { class: 'dp-stack' },
        h('div', { class: 'dp-small dp-muted' }, 'Question ' + qNo + ' of ' + E.NUM_QUESTIONS + ' · you are in the answer room'),
        h('div', { class: 'fm-qtext' }, q.text),
        h('div', { class: 'fm-opts' }, btns),
        passBtn));
      keyHandler = (e) => {
        if (e.key >= '1' && e.key <= '4') { e.preventDefault(); act('answer', +e.key - 1); }
        else if (e.key === 'p' || e.key === 'P') { e.preventDefault(); act('pass'); }
      };
      if (btns[0]) btns[0].focus({ preventScroll: true });
    });
  }

  function endScreen() {
    stopTimers(); keyHandler = null;
    const me = state.players[0];
    const win = state.status === 'won';
    refreshStatus();
    DP.clear(ui.stage);
    ui.stage.appendChild(h('div', { class: 'dp-stack' },
      h('strong', null, win ? '🏆 All 10 answered! Here is the scene again:' : '💥 The run ended on question ' + (state.q + 1) + '. Here is the scene again:'),
      renderScene(state.scene)));
    const text = win
      ? 'Your team answered all ' + E.NUM_QUESTIONS + ' questions. You answered ' + me.answered + ' of them yourself.'
      : 'The team got ' + state.q + ' of ' + E.NUM_QUESTIONS + ' questions right before the failure. You answered ' + me.answered + ' yourself.';
    if (net()) {
      const result = { win, q: state.q, answered: state.players.map((p) => p.answered), scene: state.scene };
      seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'result', result); });
      return showNetResult(result);
    }
    DP.showResult({ win, title: win ? 'Prize won!' : 'Prize lost', text, onAgain: start });
  }

  // ---------- network: host side ----------
  /** Everything seat i may see: no answer keys, no bot memories/skills, no question unless i is in the answer room,
   *  and the scene only while studying (the result push re-shows it at the end, as local play does). */
  function viewFor(i) {
    const st = state.status;
    const inRoom = st === 'quiz' && state.order[state.seat] === i;
    const q = inRoom ? E.currentQuestion(state) : null;
    return {
      me: i, status: st, diff: state.diff, n: E.NUM_QUESTIONS,
      host: state.players[0].name,
      players: state.players.map((p) => ({ id: p.id, name: p.name, human: !!p.human, out: p.out, answered: p.answered, rating: p.human ? null : p.rating })),
      order: st === 'study' || st === 'order' ? (draftOrder || state.players.map((p) => p.id)) : state.order.slice(),
      seat: state.seat, q: state.q,
      scene: st === 'study' ? JSON.parse(JSON.stringify(state.scene)) : null,
      studyLeft: st === 'study' && studyCtl ? Math.max(0, studyCtl.t.left) : 0,
      ready: st === 'study' && studyCtl ? [...studyCtl.ready] : [],
      question: q ? { text: q.text, options: q.options.map((o) => ({ label: o.label, color: o.color || null })) } : null,
      canPass: inRoom ? E.canPass(state) : false,
      answerTime: E.DIFFS[state.diff].answerTime,
    };
  }
  function pushViews() {
    if (!isHost() || !state) return;
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  function showNetResult(r) {
    const mine = r.answered[me] || 0;
    const text = r.win
      ? 'Your team answered all ' + E.NUM_QUESTIONS + ' questions. You answered ' + mine + ' of them yourself.'
      : 'The team got ' + r.q + ' of ' + E.NUM_QUESTIONS + ' questions right before the failure. You answered ' + mine + ' yourself.';
    DP.showResult({ win: r.win, title: r.win ? 'Prize won!' : 'Prize lost', text, onAgain: netAgain });
  }
  function netAgain() {
    if (room.role === 'host') start();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- network: client side (renders the host's views, answers its asks) ----------
  let cv = null;            // latest view from the host
  let cAsk = null;          // { resolve, timer, sent } while this seat is in the answer room
  let cReadySent = false;
  let cSent = null;         // 'q/seat' of the answer this device last sent
  let cEls = null;

  function netClient() {
    mode = 'net';
    DP.clear(app.main);
    cEls = { top: h('div', { class: 'dp-stack' }), logWrap: h('div') };
    app.main.appendChild(h('div', { class: 'dp-stack' }, cEls.top, cEls.logWrap));
    log = DP.log(cEls.logWrap);
    DPNet.waiting(cEls.top, 'Connected. Waiting for ' + room.hostName + ' to start…');
    room.on('view', (v) => {
      if (v.status === 'setup' && cv && cv.status !== 'setup') {
        // Host started a new game: close the old result dialog and reset per-game client state.
        document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
        log.clear(); clearAsk();
      }
      if (v.status === 'setup') { cReadySent = false; cSent = null; }
      cv = v; me = v.me; renderClient();
    });
    room.on('log', (m) => log.add(m));
    room.on('result', (r) => {
      clearAsk();
      DP.clear(cEls.top);
      cEls.top.appendChild(h('div', { class: 'dp-card dp-stack' },
        h('strong', null, r.win ? '🏆 All 10 answered! Here is the scene again:' : '💥 The run ended on question ' + (r.q + 1) + '. Here is the scene again:'),
        renderScene(r.scene)));
      showNetResult(r);
    });
    room.on('cancel', () => { clearAsk(); renderClient(); });
    room.onAsk('turn', (v) => {
      cv = v; me = v.me;
      clearAsk();
      return new Promise((resolve) => {
        cAsk = { resolve, sent: false };
        cAsk.timer = DP.timer(v.answerTime || 30, null, () => submitAsk({ type: 'timeout' }));
        renderClient();
      });
    });
  }
  function clearAsk() { if (cAsk) { cAsk.timer.stop(); cAsk = null; } keyHandler = null; }
  function submitAsk(val) {
    if (!cAsk || cAsk.sent) return;
    cAsk.sent = true; cAsk.timer.stop();
    if (cv) cSent = cv.q + '/' + cv.seat;
    const r = cAsk.resolve; cAsk = null; keyHandler = null;
    r(val);
    renderClient();
  }

  function youPill(v) { return h('span', { class: 'dp-pill good fm-you' }, '🙋 You: ' + v.players[v.me].name); }

  function renderClient() {
    const v = cv;
    if (!v || !cEls) return;
    stopTimers();
    DP.clear(cEls.top);
    const top = cEls.top;
    if (v.status === 'setup') {
      top.appendChild(h('div', { class: 'dp-card dp-stack' },
        h('h2', null, '🏥 Fragments of Memory'),
        h('p', { class: 'dp-muted' }, 'Co-op: your team of 4 studies a hospital ward, then has to answer 10 questions about it without a single mistake.'),
        h('div', { class: 'dp-row' }, DP.range(4).map((i) => h('span', { class: 'dp-pill' + (i === v.me ? ' accent' : '') },
          i < v.names.length ? v.names[i] + (i === v.me ? ' (you)' : '') : 'Bot'))),
        h('p', { class: 'dp-muted' }, 'Waiting for ' + v.host + ' to choose the difficulty and start…')));
      return;
    }
    const d = E.DIFFS[v.diff];
    if (v.status === 'study' && v.scene) {
      const t = DP.timer(v.studyLeft, null, null); timers.push(t);
      const mine = cReadySent || v.ready.includes(v.me);
      const humans = v.players.filter((p) => p.human).length;
      const readyBtn = h('button', { class: 'dp-btn primary', disabled: mine, onclick: () => { cReadySent = true; room.send('ready', true); renderClient(); } },
        mine ? 'Waiting for teammates…' : "I'm ready");
      keyHandler = mine ? null : (e) => { if (e.key === 'Enter') { e.preventDefault(); readyBtn.click(); } };
      top.appendChild(h('div', { class: 'dp-status' }, h('span', { class: 'dp-pill accent' }, '👀 Study'), t.el, h('span', { class: 'dp-pill' }, d.label), youPill(v)));
      top.appendChild(h('p', { class: 'dp-small dp-muted fm-hint' }, 'Memorize everything you can: room numbers, patients, blanket colors, items, monitors, IV drips 💧, and the hallway. Study ends when every player is ready or time runs out.'));
      top.appendChild(renderScene(v.scene));
      top.appendChild(h('div', { class: 'dp-row' }, h('span', { class: 'dp-small dp-muted' }, v.ready.length + ' / ' + humans + ' ready'), h('div', { class: 'dp-grow' }), readyBtn));
      return;
    }
    keyHandler = null;
    if (v.status === 'study' || v.status === 'order') {
      const list = h('div', { class: 'fm-order' }, v.order.map((id, i) => {
        const p = v.players[id];
        return h('div', { class: 'fm-order-row' + (id === v.me ? ' me' : '') },
          h('span', { class: 'fm-order-pos' }, String(i + 1)),
          h('span', { class: 'dp-grow' }, h('strong', null, id === v.me ? p.name + ' (you)' : p.name), h('br'),
            h('span', { class: 'dp-small dp-muted' }, p.human ? (id === v.me ? 'Your own memory' : id === 0 ? 'Host' : 'Player on another device') : 'Self-rating ' + stars(p.rating))));
      }));
      top.appendChild(h('div', { class: 'dp-status' }, h('span', { class: 'dp-pill accent' }, '📋 Entry order'), h('span', { class: 'dp-pill' }, 'Scene hidden'), youPill(v)));
      top.appendChild(h('div', { class: 'dp-card dp-stack' },
        h('p', { class: 'dp-small dp-muted' }, v.host + ' is deciding who enters the answer room first. A player who passes leaves for good, and the last player in line has to answer everything that remains.'),
        list));
      return;
    }
    // quiz / won / lost
    const seatId = v.order[v.seat];
    const seatP = v.players[seatId];
    const live = v.status === 'quiz';
    const canPassNow = live && v.seat < v.order.length - 1;
    const timerSlot = h('span');
    top.appendChild(h('div', { class: 'dp-status' },
      h('span', { class: 'dp-pill accent' }, 'Question ' + Math.min(v.q + 1, v.n) + ' / ' + v.n),
      h('span', { class: 'dp-pill' }, '🚪 ' + (seatId === v.me ? 'You' : seatP.name) + (canPassNow || !live ? '' : ' · last')),
      timerSlot, youPill(v)));
    top.appendChild(h('div', { class: 'fm-lineup' }, v.order.map((id, i) => {
      const pl = v.players[id];
      const cls = i === v.seat && live ? 'seat' : pl.out ? 'out' : i < v.seat ? 'out' : 'wait';
      return h('div', { class: 'fm-chip ' + cls + (id === v.me ? ' me' : '') },
        h('span', null, id === v.me ? 'You' : pl.name),
        h('small', null, cls === 'seat' ? 'in room' : pl.out ? 'passed' : 'waiting'),
        pl.answered ? h('small', null, '✓ ' + pl.answered) : null);
    })));
    const stage = h('div', { class: 'dp-card fm-stage' });
    top.appendChild(stage);
    if (cAsk && v.question && live && seatId === v.me) {
      timerSlot.appendChild(cAsk.timer.el);
      const btns = v.question.options.map((o, i) => h('button', { class: 'dp-btn fm-opt', onclick: () => submitAsk({ type: 'answer', choice: i }) },
        h('span', { class: 'fm-key' }, String(i + 1)),
        o.color ? h('span', { class: 'fm-swatch', style: { background: o.color } }) : null,
        h('span', null, o.label)));
      const passBtn = h('button', { class: 'dp-btn ghost block', disabled: !v.canPass, onclick: () => { if (v.canPass) submitAsk({ type: 'pass' }); } },
        v.canPass ? 'Pass (P): leave for good, next player takes this question' : 'You are last in line and cannot pass');
      stage.appendChild(h('div', { class: 'dp-stack' },
        h('div', { class: 'dp-small dp-muted' }, 'Question ' + (v.q + 1) + ' of ' + v.n + ' · you are in the answer room'),
        h('div', { class: 'fm-qtext' }, v.question.text),
        h('div', { class: 'fm-opts' }, btns),
        passBtn));
      keyHandler = (e) => {
        if (e.key >= '1' && e.key <= '4') { e.preventDefault(); submitAsk({ type: 'answer', choice: +e.key - 1 }); }
        else if ((e.key === 'p' || e.key === 'P') && v.canPass) { e.preventDefault(); submitAsk({ type: 'pass' }); }
      };
      if (btns[0]) btns[0].focus({ preventScroll: true });
    } else if (!live) {
      stage.appendChild(h('div', { class: 'fm-wait' }, h('div', { class: 'fm-door' }, v.status === 'won' ? '🏆' : '💥'),
        h('div', null, v.status === 'won' ? 'All ' + v.n + ' questions answered!' : 'The run ended on question ' + (v.q + 1) + '.')));
    } else if (seatId === v.me) {
      stage.appendChild(h('div', { class: 'fm-wait' }, h('div', { class: 'fm-door' }, '🚪'),
        h('div', null, cSent === v.q + '/' + v.seat ? 'Answer sent. Waiting for the host…' : 'You are entering the answer room…')));
    } else {
      stage.appendChild(h('div', { class: 'fm-wait' },
        h('div', { class: 'fm-door' }, '🚪'),
        h('div', null, h('strong', null, seatP.name), ' is in the answer room facing question ' + (v.q + 1) + '…'),
        h('div', { class: 'dp-small dp-muted' }, 'You wait outside and can’t see the question.')));
    }
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-fragments-of-memory', min: 2, max: 4 });
    if (!r) return start();
    room = r;
    mode = 'net';
    if (room.role === 'host') {
      seatIds = DP.range(4).map((i) => (room.players[i] ? room.players[i].id : null));
      me = 0;
      room.on('ready', (fromId) => { const i = seatIds.indexOf(fromId); if (i > 0) markReady(i); });
      room.onPeer(() => { if (studyCtl) checkReady(); });
      start();
    } else netClient();
  })();
})();
