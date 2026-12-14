(function () {
  'use strict';
  const { h } = DP;
  const E = window.Heavy13Engine;
  const SC = { R: 'Red', G: 'Green', B: 'Blue', W: 'Rainbow' };

  const RULES = `
<p><strong>Goal:</strong> avoid penalty points. Three scales hold numbered rocks. Whoever makes a scale go <strong>over 12</strong> takes a penalty for every other rock on it. After 14 rounds, the players with the most penalties are eliminated.</p>
<h3>Setup</h3>
<ul>
<li>You play against 3, 4 or 5 bots. Online, 2–6 people each use their own device at a table of 4–6 seats; empty seats are bots.</li>
<li>Three empty scales: <strong>Red</strong>, <strong>Green</strong> and <strong>Blue</strong>.</li>
<li>Each player gets <strong>7 rock cards</strong> numbered 0 to 6 and <strong>7 tokens</strong>: 2 red, 2 green, 2 blue and 1 rainbow.</li>
</ul>
<h3>Each round</h3>
<ol>
<li><strong>Secret pick.</strong> Everyone picks 1 card and 1 token, secretly. Both are used up.</li>
<li><strong>Reveal.</strong> All picks are shown at once.</li>
<li><strong>Placement.</strong> Each player puts a rock of their card's weight on the scale matching their token. Players who chose the <strong>rainbow</strong> token go first and pick any scale. Everyone else then goes in player order.</li>
<li><strong>Pass.</strong> When it's your turn to place, you may <strong>pass</strong> instead. After everyone else has placed, the passed rocks go on, earliest passer first. (Your token's colour still decides the scale. A rainbow passer picks the scale when their rock goes on.) You can't pass twice in a round.</li>
</ol>
<h3>Bursting</h3>
<ul>
<li>If your rock takes a scale's total <strong>over 12</strong> (13 or more), the scale bursts. You get <strong>1 penalty point for each other rock</strong> on that scale.</li>
<li>Those rocks are removed. Only your rock stays.</li>
<li>Exactly 12 is safe. A 0-rock never bursts a scale, but it still counts as a rock if someone else bursts that scale later.</li>
</ul>
<h3>End</h3>
<ul>
<li>After round 7, everyone gets a fresh set of 7 cards and 7 tokens. The scales keep their rocks.</li>
<li>After round 14 the game ends. The <strong>2 players with the most penalties are eliminated</strong> (only 1 in a 4-player game). The player with the fewest penalties comes first.</li>
<li><strong>You win if you are not eliminated.</strong></li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li>Player count reduced to 4–6 (you plus bots).</li>
<li><strong>Player order rotates.</strong> Round 1 starts with you. Each later round starts one seat further along.</li>
<li>If several players pick rainbow, they place in player order, ahead of everyone else.</li>
<li>Scales are <em>not</em> emptied between the two halves.</li>
<li>Penalty ties at the end are broken by more bursts, then by the latest burst (worse). If players are still tied across the elimination line, they are all eliminated.</li>
<li>Cards and tokens already played are public, so the board shows what each player has left. This round's picks stay hidden until the reveal.</li>
</ul>
<h3>Controls</h3>
<p>Tap a card and a token, then <em>Lock in</em>. Keyboard: <kbd>0</kbd>–<kbd>6</kbd> pick a card, <kbd>R</kbd>/<kbd>G</kbd>/<kbd>B</kbd>/<kbd>W</kbd> pick a token, <kbd>Enter</kbd> locks in or places, <kbd>P</kbd> passes.</p>`;

  const app = DP.mount({ id: 's3-heavy-13', rules: RULES });

  let st = null, gen = 0, log = null, ui = {};
  let sel = { card: null, token: null };
  let revealed = false;        // whether this round's picks may be rendered
  let flash = null;            // scale to flash after a burst
  let turnIdx = -1;            // player currently placing
  let keyHandler = null;       // current keyboard handler
  // ---- network play ----
  let mode = 'local';          // 'local' | 'net'
  let room = null;             // DPNet room
  let seatIds = [];            // net host: DPNet id per seat ('host' = this device, null = bot)
  let me = 0;                  // seat shown on this screen
  let netSize = 0;             // net host: table size chosen for this room
  let locked = [];             // net: which seats have locked in their secret pick this round
  let asking = false;          // net client: currently answering a host ask
  const remote = (i) => mode === 'net' && room && room.role === 'host' && !!seatIds[i] && seatIds[i] !== 'host';
  const fill = (el, ...kids) => { DP.clear(el); kids.forEach((k) => { if (k != null && k !== false) el.appendChild(k); }); return el; };
  const pname = (i) => (mode === 'net' ? st.players[i].name + (i === me ? ' (you)' : '') : i === 0 ? 'You' : st.players[i].name);
  const mySeat = () => me;
  const lname = (i) => (mode === 'net' ? st.players[i].name : pname(i)); // log text (mirrored to every device)
  const tokDot = (t, extra) => h('span', { class: 'hv-tok hv-' + t + (extra ? ' ' + extra : ''), 'aria-label': SC[t] });

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (keyHandler) keyHandler(e);
  });

  function start() {
    gen++; keyHandler = null; st = null;
    DP.clear(app.main);
    const go = (bots) => () => begin(bots);
    app.main.appendChild(h('div', { class: 'dp-card dp-stack' },
      h('h2', { style: { margin: 0 } }, '⚖️ Heavy 13'),
      h('p', { class: 'dp-muted', style: { margin: 0 } },
        'Drop rocks on three scales. Push one past 12 and you eat a penalty for every rock already on it. 14 rounds, and the worst two are eliminated.'),
      h('div', { class: 'dp-row' },
        h('button', { class: 'dp-btn', onclick: go(3) }, 'vs 3 bots'),
        h('button', { class: 'dp-btn primary', onclick: go(4) }, 'vs 4 bots'),
        h('button', { class: 'dp-btn', onclick: go(5) }, 'vs 5 bots'))));
  }

  function buildLayout() {
    DP.clear(app.main);
    ui.status = h('div', { class: 'dp-status' });
    ui.scales = h('div', { class: 'hv-scales' });
    ui.players = h('div', { class: 'hv-players' });
    ui.panel = h('div', { class: 'dp-card hv-panel' });
    app.main.appendChild(h('div', { class: 'dp-stack' }, ui.status, ui.scales, ui.players, ui.panel));
    log = DP.log(app.main);
    log.el.style.marginTop = '12px';
    if (mode === 'net' && room.role === 'host') { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  function begin(nBots) {
    gen++;
    st = E.createGame(['You'].concat(DP.botNames(nBots)));
    buildLayout();
    log.add('New game: ' + st.players.length + ' players. Rounds 1–7 use your first set, rounds 8–14 a fresh one.');
    loop(gen);
  }

  // ---------- network host ----------
  /** Host picks the table size after Start (humans + bots, 4–6 seats). */
  function netMenu() {
    gen++; keyHandler = null; st = null;
    const humans = room.players.length;
    DP.clear(app.main);
    const sizes = [4, 5, 6].filter((n) => n >= humans);
    app.main.appendChild(h('div', { class: 'dp-card dp-stack' },
      h('h2', { style: { margin: 0 } }, '⚖️ Heavy 13 (online)'),
      h('p', { class: 'dp-muted', style: { margin: 0 } },
        humans + ' player' + (humans === 1 ? '' : 's') + ' in the room: ' + room.players.map((p) => p.name).join(', ') + '. Choose the table size; empty seats are bots.'),
      h('div', { class: 'dp-row' }, sizes.map((n) => h('button', { class: 'dp-btn' + (n === Math.max(5, humans) ? ' primary' : ''), onclick: () => netBegin(n) },
        n + ' seats' + (n > humans ? ' (' + (n - humans) + ' bot' + (n - humans === 1 ? '' : 's') + ')' : ''))))));
    room.players.forEach((p) => { if (p.id !== 'host') room.push(p.id, 'wait', 'Connected. ' + room.players[0].name + ' is choosing the table size…'); });
  }

  function netBegin(size) {
    gen++;
    netSize = size;
    const humans = room.players.slice(0, size);
    const bots = DP.botNames(size - humans.length);
    seatIds = humans.map((p) => p.id).concat(bots.map(() => null));
    me = 0;
    st = E.createGame(humans.map((p) => p.name).concat(bots));
    st.players.forEach((p, i) => { p.human = !!seatIds[i]; });
    locked = st.players.map(() => false);
    buildLayout();
    log.add('New game: ' + st.players.length + ' players (' + humans.length + ' human' + (humans.length === 1 ? '' : 's') + '). Rounds 1–7 use the first set, rounds 8–14 a fresh one.');
    loop(gen);
  }

  /** Everything seat i may see: public board only. This round's picks appear only after the reveal. */
  function viewFor(i) {
    const showPicks = st.phase === 'place' || (revealed && !!st.picks);
    return {
      me: i,
      st: {
        players: st.players.map((p) => ({ name: p.name, seat: p.seat, pen: p.pen, bursts: p.bursts, lastBurst: p.lastBurst, cards: p.cards.slice(), tokens: Object.assign({}, p.tokens) })),
        scales: { R: st.scales.R.slice(), G: st.scales.G.slice(), B: st.scales.B.slice() },
        round: st.round, over: st.over, phase: st.phase,
        picks: showPicks ? st.picks.map((x) => ({ card: x.card, token: x.token })) : null,
        queue: showPicks ? st.queue.slice() : [], passers: showPicks ? st.passers.slice() : [], placed: showPicks ? st.placed.slice() : [],
      },
      revealed: showPicks, turnIdx, flash, locked: locked.slice(),
    };
  }

  function pushViews() {
    if (mode !== 'net' || !room || room.role !== 'host' || !st) return;
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  /** Every seat picks in secret at the same time. Nothing is revealed until all have answered. */
  async function netPicks(g) {
    locked = st.players.map((p, i) => !seatIds[i]); // bots lock instantly
    render();
    const one = async (i) => {
      const bot = () => E.botPick(st, i);
      let pk;
      if (remote(i)) pk = await room.ask(seatIds[i], 'pick', viewFor(i), { fallback: bot });
      else if (seatIds[i] === 'host') pk = await humanPick(g);
      else pk = bot();
      if (g !== gen) return null;
      if (!pk || !E.isLegalPick(st.players[i], { card: +pk.card, token: pk.token })) pk = bot();
      else pk = { card: +pk.card, token: pk.token };
      locked[i] = true;
      if (seatIds[i] === 'host') waitPanel('Locked in. Waiting for the others…');
      render();
      return pk;
    };
    return Promise.all(st.players.map((p, i) => one(i)));
  }

  /** One placement decision for the current actor. */
  async function netAct(g, idx) {
    const bot = () => E.botAct(st);
    let action;
    if (remote(idx)) {
      waitPanel(pname(idx) + ' is deciding…');
      action = await room.ask(seatIds[idx], 'act', viewFor(idx), { fallback: bot });
    } else if (seatIds[idx] === 'host') {
      action = await humanAct(g);
    } else {
      waitPanel(pname(idx) + ' is deciding…');
      await DP.sleep(750);
      return bot();
    }
    if (g !== gen) return null;
    const legal = E.legalActions(st);
    const ok = action && legal.find((x) => (action.pass ? x.pass : !x.pass && x.scale === action.scale));
    return ok || bot();
  }

  function netAgain() {
    if (room.role === 'host') netBegin(netSize);
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- network client ----------
  function clientWaitText() {
    if (!st) return 'Waiting for the host…';
    if (st.phase === 'pick') {
      const left = locked.map((l, i) => (l ? -1 : i)).filter((i) => i >= 0 && i !== me);
      return locked[me] ? (left.length ? 'Locked in. Waiting for ' + left.map((i) => st.players[i].name).join(', ') + '…' : 'Revealing…') : 'Waiting for the host…';
    }
    if (st.phase === 'place' && turnIdx >= 0) return pname(turnIdx) + ' is deciding…';
    if (st.phase === 'place') return 'Placing rocks…';
    return 'Waiting for the host…';
  }

  function netClient() {
    mode = 'net';
    buildLayout();
    waitPanel('Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => { st = v.st; me = v.me; revealed = v.revealed; turnIdx = v.turnIdx; flash = v.flash; locked = v.locked || []; };
    room.on('wait', (t) => { if (!st) waitPanel(String(t)); });
    room.on('view', (v) => { apply(v); render(); if (!asking) waitPanel(clientWaitText()); });
    room.on('log', (m) => log.add(m));
    room.on('result', (r) => { asking = false; keyHandler = null; showFinal(r, netAgain); });
    room.on('cancel', () => { asking = false; gen++; keyHandler = null; if (st) { render(); waitPanel(clientWaitText()); } });
    const ask = (kind, fn) => room.onAsk(kind, async (v) => {
      apply(v); asking = true; gen++; render();
      const ans = await fn(gen);
      asking = false;
      waitPanel(kind === 'pick' ? 'Locked in. Waiting for the others…' : 'Sent.');
      return ans;
    });
    ask('pick', humanPick);
    ask('act', humanAct);
  }

  // ---------- rendering ----------
  function renderStatus() {
    const my = st.players[me];
    fill(ui.status, 
      h('span', { class: 'dp-pill accent' }, 'Round ' + st.round + '/14'),
      h('span', { class: 'dp-pill' }, 'Half ' + (st.round <= 7 ? 1 : 2)),
      h('span', { class: 'dp-pill' }, 'First: ' + pname(E.startSeat(st))),
      h('span', { class: 'dp-pill ' + (my.pen ? 'bad' : 'good') }, 'Your penalties: ' + my.pen));
  }

  function renderScales() {
    DP.clear(ui.scales);
    for (const s of E.SCALES) {
      const rocks = st.scales[s], t = E.total(rocks);
      const pct = Math.min(100, (t / E.LIMIT) * 100);
      ui.scales.appendChild(h('div', { class: 'hv-scale hv-s-' + s + (flash === s ? ' hv-burst' : '') },
        h('div', { class: 'hv-scale-head' }, h('span', null, SC[s]), h('b', { class: t >= 10 ? 'hv-hot' : '' }, t + '/12')),
        h('div', { class: 'hv-bar' }, h('div', { class: 'hv-fill', style: { width: pct + '%' } })),
        h('div', { class: 'hv-rocks' }, rocks.length ? rocks.map((r) => h('span', { class: 'hv-rock' }, r)) : h('span', { class: 'dp-muted dp-small' }, 'empty')),
        h('div', { class: 'dp-small dp-muted' }, rocks.length + ' rock' + (rocks.length === 1 ? '' : 's') + ' · burst costs ' + rocks.length)));
    }
  }

  function renderPlayers() {
    DP.clear(ui.players);
    const order = E.seatOrder(st);
    order.forEach((i) => {
      const p = st.players[i];
      let pickEl = null;
      if (st.phase === 'place' || (revealed && st.picks)) {
        const pk = st.picks[i];
        const state = st.placed.includes(i) ? 'done' : st.passers.includes(i) ? 'passed' : '';
        pickEl = h('div', { class: 'hv-pick ' + state }, tokDot(pk.token), h('b', null, pk.card),
          state === 'passed' ? h('small', null, 'passed') : state === 'done' ? h('small', null, '✓') : null);
      } else if (st.phase === 'pick') {
        pickEl = h('div', { class: 'hv-pick hidden' }, h('small', null, i === me && (mode !== 'net' || !locked[i]) ? (sel.card != null && sel.token ? 'ready' : 'choosing') : mode === 'net' ? (locked[i] ? 'locked in 🂠' : 'choosing…') : '🂠'));
      }
      const toks = [];
      for (const t of E.TOKENS) for (let k = 0; k < p.tokens[t]; k++) toks.push(tokDot(t, 'sm'));
      ui.players.appendChild(h('div', { class: 'hv-player' + (i === me ? ' me' : '') + (turnIdx === i ? ' turn' : '') },
        h('div', { class: 'hv-pname' }, pname(i)),
        h('div', { class: 'hv-pen' + (p.pen ? ' bad' : '') }, '⚠ ' + p.pen),
        h('div', { class: 'hv-left dp-mono' }, p.cards.length ? p.cards.join(' ') : '—'),
        h('div', { class: 'hv-toks' }, toks),
        pickEl));
    });
  }

  function render() { renderStatus(); renderScales(); renderPlayers(); pushViews(); }

  // ---------- human pick ----------
  function humanPick(g) {
    return new Promise((resolve) => {
      const me = st.players[mySeat()];
      sel = { card: null, token: null };
      if (me.cards.length === 1) sel.card = me.cards[0];
      const lastTok = E.TOKENS.filter((t) => me.tokens[t] > 0);
      if (lastTok.length === 1) sel.token = lastTok[0];
      const done = () => {
        if (g !== gen || sel.card == null || !sel.token) return;
        keyHandler = null;
        resolve({ card: sel.card, token: sel.token });
      };
      const draw = () => {
        if (g !== gen) return;
        fill(ui.panel, 
          h('div', { class: 'hv-label' }, 'Pick a rock card'),
          h('div', { class: 'hv-cards' }, [0, 1, 2, 3, 4, 5, 6].map((c) => h('button', {
            class: 'hv-card' + (sel.card === c ? ' sel' : ''), disabled: !me.cards.includes(c),
            'aria-pressed': sel.card === c ? 'true' : 'false',
            onclick: () => { sel.card = c; draw(); },
          }, c))),
          h('div', { class: 'hv-label' }, 'Pick a token'),
          h('div', { class: 'hv-tokens' }, E.TOKENS.map((t) => h('button', {
            class: 'hv-tokbtn' + (sel.token === t ? ' sel' : ''), disabled: me.tokens[t] <= 0,
            'aria-pressed': sel.token === t ? 'true' : 'false',
            onclick: () => { sel.token = t; draw(); },
          }, tokDot(t), h('span', null, SC[t] + ' ×' + me.tokens[t])))),
          h('div', { class: 'hv-hint dp-small dp-muted' }, hintText()),
          h('button', { class: 'dp-btn primary block', disabled: sel.card == null || !sel.token, onclick: done },
            sel.card != null && sel.token ? 'Lock in ' + sel.card + ' on ' + SC[sel.token] : 'Lock in'));
        renderPlayers();
      };
      keyHandler = (e) => {
        const k = e.key.toLowerCase();
        if (/^[0-6]$/.test(k) && me.cards.includes(+k)) { sel.card = +k; draw(); }
        else if ({ r: 'R', g: 'G', b: 'B', w: 'W' }[k] && me.tokens[{ r: 'R', g: 'G', b: 'B', w: 'W' }[k]] > 0) { sel.token = { r: 'R', g: 'G', b: 'B', w: 'W' }[k]; draw(); }
        else if (k === 'enter') { e.preventDefault(); done(); }
      };
      draw();
    });
  }

  function hintText() {
    if (sel.card == null || !sel.token) return 'Everyone picks in secret. Rainbow places first, on any scale.';
    if (sel.token === 'W') return 'Rainbow: you place first and choose the scale after the reveal.';
    const pv = E.burstPreview(st.scales, sel.token, sel.card);
    return 'If placed right now: ' + SC[sel.token] + ' → ' + pv.total + (pv.burst ? ' (burst, +' + pv.penalty + ')' : ' (safe)') + '. Others may change it first.';
  }

  // ---------- human place ----------
  function humanAct(g) {
    return new Promise((resolve) => {
      const actions = E.legalActions(st);
      const a = E.nextActor(st);
      const pk = st.picks[mySeat()];
      const finish = (act) => { if (g !== gen) return; keyHandler = null; resolve(act); };
      const btns = actions.map((act) => {
        if (act.pass) return h('button', { class: 'dp-btn', onclick: () => finish(act) }, 'Pass (place after the others)');
        const pv = E.burstPreview(st.scales, act.scale, pk.card);
        return h('button', { class: 'dp-btn hv-place hv-s-' + act.scale + (pv.burst ? ' danger' : ''), onclick: () => finish(act) },
          (pk.token === 'W' ? SC[act.scale] + ': ' : 'Place on ' + SC[act.scale] + ': ') + pv.total + '/12' + (pv.burst ? ' 💥 +' + pv.penalty : ' ✓'));
      });
      fill(ui.panel, 
        h('div', { class: 'hv-label' }, a.deferred ? 'Your passed rock goes on now' : 'Your turn to place'),
        h('div', { class: 'hv-me-pick' }, 'You hold ', tokDot(pk.token), h('b', null, ' rock ' + pk.card + ' '), pk.token === 'W' ? '(rainbow: choose a scale)' : 'for ' + SC[pk.token]),
        h('div', { class: 'hv-acts' }, btns),
        a.deferred ? null : h('div', { class: 'dp-small dp-muted' }, 'If you pass, your rock goes on after everyone still waiting, behind any earlier passers.'));
      keyHandler = (e) => {
        const k = e.key.toLowerCase();
        if (k === 'p') { const x = actions.find((q) => q.pass); if (x) finish(x); }
        else if (k === 'enter' && pk.token !== 'W') { e.preventDefault(); finish(actions.find((q) => !q.pass)); }
        else if ({ r: 'R', g: 'G', b: 'B' }[k] && pk.token === 'W') finish(actions.find((q) => q.scale === { r: 'R', g: 'G', b: 'B' }[k]));
      };
    });
  }

  function waitPanel(text) {
    fill(ui.panel, h('div', { class: 'hv-wait' }, text));
  }

  // ---------- main loop ----------
  async function loop(g) {
    while (g === gen && !st.over) {
      revealed = false; turnIdx = -1; flash = null;
      render();
      log.add('— Round ' + st.round + (st.round === 8 ? ' (fresh cards and tokens)' : '') + '. ' + lname(E.startSeat(st)) + ' is first in order.');
      let picks;
      if (mode === 'net') {
        picks = await netPicks(g);
        if (g !== gen) return;
      } else {
        const mine = await humanPick(g);
        if (g !== gen) return;
        waitPanel('Bots are choosing…');
        await DP.sleep(500);
        if (g !== gen) return;
        picks = st.players.map((p, i) => (i === 0 ? mine : E.botPick(st, i)));
      }
      E.commitPicks(st, picks);
      revealed = true;
      render();
      log.add('Reveal: ' + st.players.map((p, i) => lname(i) + ' ' + picks[i].card + ' ' + SC[picks[i].token]).join(', ') + '.');
      waitPanel('Revealed! Placing rocks…');
      await DP.sleep(900);
      if (g !== gen) return;

      let a;
      while ((a = E.nextActor(st))) {
        turnIdx = a.idx; flash = null; render();
        let action;
        if (mode === 'net') {
          action = await netAct(g, a.idx);
        } else if (a.idx === 0) {
          action = await humanAct(g);
        } else {
          waitPanel(pname(a.idx) + (a.deferred ? ' places a passed rock…' : ' is deciding…'));
          await DP.sleep(750);
          action = E.botAct(st);
        }
        if (g !== gen) return;
        const ev = E.act(st, action);
        narrate(ev);
        if (ev.burst) flash = ev.scale;
        turnIdx = -1; render();
        await DP.sleep(ev.burst ? 1000 : 450);
        if (g !== gen) return;
      }
      E.endRound(st);
    }
    if (g !== gen) return;
    finishGame();
  }

  function narrate(ev) {
    const who = lname(ev.idx);
    if (ev.type === 'pass') { log.add(who + ' passed and will place last.'); return; }
    const tag = ev.token === 'W' ? ' (rainbow)' : '';
    if (ev.burst) {
      log.add('💥 ' + who + ' put ' + ev.card + ' on ' + SC[ev.scale] + tag + ': ' + ev.before + '→' + ev.after + '. Burst! +' + ev.penalty + ' penalt' + (ev.penalty === 1 ? 'y' : 'ies') + '.');
      if (ev.idx === me && ev.penalty) DP.toast('You burst ' + SC[ev.scale] + ': +' + ev.penalty);
    } else {
      log.add(who + ' put ' + ev.card + ' on ' + SC[ev.scale] + tag + (ev.deferred ? ' (passed rock)' : '') + ': now ' + ev.after + '/12.');
    }
  }

  function finishGame() {
    keyHandler = null;
    const sd = E.standings(st);
    revealed = false; turnIdx = -1; render();
    waitPanel('Game over.');
    const best = sd.order.slice().reverse();
    log.add('Final: ' + best.map((i) => lname(i) + ' ' + st.players[i].pen).join(', ') + '.');
    const res = {
      order: best,
      rows: best.map((i) => ({ seat: i, name: st.players[i].name, pen: st.players[i].pen, bursts: st.players[i].bursts })),
      eliminated: [...sd.eliminated], winners: sd.winners.slice(),
    };
    if (mode === 'net') {
      room.push('*', 'result', res);
      return showFinal(res, netAgain);
    }
    showFinal(res, start);
  }

  /** Result dialog from the point of view of seat `me`. */
  function showFinal(res, onAgain) {
    keyHandler = null;
    if (ui.panel) waitPanel('Game over.');
    const nm = (row) => (mode === 'net' ? row.name + (row.seat === me ? ' (you)' : '') : row.seat === 0 ? 'You' : row.name);
    const rows = res.rows.map((row, r) => '<tr' + (row.seat === me ? ' class="me"' : '') + '><td>' + (r + 1) + '</td><td>' + DP.esc(nm(row)) + '</td><td>' + row.pen + '</td><td>' + row.bursts + '</td><td>' +
      (res.eliminated.includes(row.seat) ? '❌ out' : res.winners.includes(row.seat) ? '🏆 1st' : 'safe') + '</td></tr>').join('');
    const out = res.eliminated.includes(me);
    const first = res.winners.includes(me);
    const rank = res.order.indexOf(me) + 1;
    DP.showResult({
      win: !out,
      title: out ? 'Eliminated' : first ? 'First place!' : 'You survived',
      html: '<p>' + (out ? 'You finished with too many penalties.' : first ? 'Fewest penalties at the table.' : 'You avoided the elimination zone.') +
        (mode === 'net' ? ' You placed #' + rank + ' of ' + res.rows.length + '.' : '') + '</p>' +
        '<table class="hv-final"><tr><th>#</th><th>Player</th><th>Pen.</th><th>Bursts</th><th></th></tr>' + rows + '</table>',
      onAgain,
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-heavy-13', min: 2, max: 6 });
    if (!r) return start();
    room = r;
    mode = 'net';
    if (room.role === 'host') {
      room.onPeer((e) => { if (log && st) log.add(e.name + (e.type === 'leave' ? ' disconnected. A bot plays for them until they return.' : ' reconnected.')); });
      netMenu();
    } else netClient();
  })();
})();
