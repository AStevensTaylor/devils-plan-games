(function () {
  'use strict';
  const { h } = DP;
  const E = window.SecretNumberEngine;
  const NBOTS = 5;
  const T_LABEL = { sum: 'Σ Sum', gap: 'Δ Gap', cmp: '▲ Higher' };

  const RULES = `
<p><strong>Goal:</strong> score the most points by working out everyone's secret number, <em>including your own</em>, while keeping your own number hidden from the others.</p>
<h3>Setup</h3>
<ul>
  <li>Six players: you and five bots.</li>
  <li>Each player gets a different secret number from 1 to 100. <strong>Nobody knows any number at the start, not even their own.</strong></li>
  <li>Each player has 4 tickets: <strong>2 × Σ Sum</strong>, <strong>1 × Δ Gap</strong> and <strong>1 × ▲ Higher</strong>.</li>
</ul>
<h3>Rounds (5 in total)</h3>
<ul>
  <li>Each round, players pair up into private rooms. Bots that want to meet you will show <em>"invites you"</em>. Pick any bot to meet, or stay home.</li>
  <li>A bot you ask can turn you down if the meeting isn't worth it to them. You can then ask someone else.</li>
  <li>In a room, both players secretly spend one ticket. Both results are shown to <strong>both</strong> players:
    <ul>
      <li><strong>Σ Sum</strong>: the two numbers added together.</li>
      <li><strong>Δ Gap</strong>: the difference between the two numbers.</li>
      <li><strong>▲ Higher</strong>: which of the two has the larger number.</li>
    </ul>
    If both players play the same ticket, you only learn that one clue.</li>
  <li>Everyone sees who met whom, but only the two players in a room see what they learned.</li>
</ul>
<h3>Final guess and scoring</h3>
<ul>
  <li>After round 5, every player writes down a guess for all six numbers.</li>
  <li>Your own number guessed exactly: <strong>+3</strong>.</li>
  <li>Each opponent's number guessed exactly: <strong>+1</strong>.</li>
  <li>Each opponent who guesses <em>your</em> number exactly: <strong>−1</strong>.</li>
  <li>The highest total wins. A tie for first place counts as a win.</li>
</ul>
<h3>Tips</h3>
<ul>
  <li>Sums chain together. If you know A+B, B+C and A+C, you can solve all three numbers.</li>
  <li>A Sum and a Gap on the same pair narrow it to two possibilities, and a Higher settles which is which.</li>
  <li>Every clue you learn about your partner, your partner also learns about you.</li>
</ul>
<h3>House rules</h3>
<p>The show's exact clue types, ticket counts and point values aren't fully documented, so this version uses its own: the three ticket types and counts above, 5 rounds, 6 players, the +3 / +1 / −1 scoring, and bots being allowed to decline. Your notebook shows the range of values still possible for each player, worked out from your clues. Bots do the same reasoning with their own clues.</p>`;

  const app = DP.mount({ id: 's1-secret-number', rules: RULES });

  let token = 0;
  let st, H, names, colors, log, ui;
  let mode = 'local';   // 'local' | 'net'
  let room = null;      // DPNet room in net mode
  let seatIds = [];     // net (host): DPNet player id per seat, null for bots
  let pending = null;   // net: { kind, ctx, resolve } for this screen's own decision
  let netMsg = '';      // net: general status line shown when this screen isn't deciding
  const hasLeft = (i) => { const p = st.players[i]; return p.tickets ? E.ticketsLeft(p) > 0 : !!p.left; };

  function start() {
    token++;
    const my = token;
    DP.clear(app.main);
    names = ['You'].concat(DP.botNames(NBOTS));
    colors = DP.COLORS.slice(0, names.length);
    st = E.createGame({ names });
    H = 0;

    ui = {};
    ui.status = h('div', { class: 'dp-status' });
    ui.prompt = h('div', { class: 'dp-small dp-muted' });
    ui.players = h('div', { class: 'sn-players' });
    ui.actions = h('div', { class: 'dp-row' });
    ui.facts = h('div', { class: 'sn-facts' });
    const wrap = h('div', { class: 'dp-stack' },
      ui.status,
      h('div', { class: 'dp-card dp-stack' }, ui.prompt, ui.players, ui.actions),
      h('div', { class: 'dp-card' }, h('h3', { class: 'sn-section-title' }, 'Your notebook'), ui.facts));
    app.main.appendChild(wrap);
    log = DP.log(app.main);
    log.add('Six secret numbers (1–100) have been dealt. Nobody knows any of them yet.');
    render({});
    play(my);
  }

  const alive = (my) => my === token;

  function pairName(a, b) { return names[a] + ' + ' + names[b]; }
  function factText(f) {
    if (f.type === 'sum') return pairName(f.a, f.b) + ' = ' + f.v;
    if (f.type === 'gap') return '|' + names[f.a] + ' − ' + names[f.b] + '| = ' + f.v;
    const lo = f.v === f.a ? f.b : f.a;
    return names[f.v] + ' > ' + names[lo];
  }

  function renderStatus() {
    const me = st.players[H];
    DP.clear(ui.status);
    ui.status.appendChild(h('span', { class: 'dp-pill accent' }, st.round <= st.rounds ? 'Round ' + st.round + '/' + st.rounds : 'Final guess'));
    ui.status.appendChild(h('span', { class: 'sn-tickets' },
      E.TICKETS.map((t) => h('span', { class: 'dp-pill' + (me.tickets[t] ? '' : ' bad') }, T_LABEL[t] + ' ×' + me.tickets[t]))));
  }

  /** view: { invites:Set, declined:Set, onMeet:fn|null, busy } */
  function render(view) {
    renderStatus();
    const sum = E.summarize(st.players[H].facts, names.length);
    DP.clear(ui.players);
    names.forEach((nm, i) => {
      const s = sum[i];
      const rangeTxt = s.exact != null ? '= ' + s.exact : (s.count >= 100 ? 'unknown (1–100)' : s.min + '–' + s.max + ' · ' + s.count + ' options');
      const meetBtn = (i !== H && view.onMeet) ? h('button', {
        class: 'dp-btn' + (view.invites && view.invites.has(i) ? ' primary' : ''),
        disabled: (view.declined && view.declined.has(i)) || !hasLeft(i),
        onclick: () => view.onMeet(i),
      }, 'Meet') : null;
      ui.players.appendChild(h('div', { class: 'sn-row' + (i === H ? ' you' : '') + (view.declined && view.declined.has(i) ? ' declined' : '') },
        h('span', { class: 'sn-dot', style: { background: colors[i] } }),
        h('div', { class: 'sn-who' },
          h('strong', null, nm + (i === H ? (mode === 'net' ? ' (you)' : ' (your number)') : '')),
          h('span', { class: 'sn-range' + (s.exact != null ? ' exact' : '') }, rangeTxt),
          view.invites && view.invites.has(i) ? h('span', { class: 'sn-badge' }, '✉ invites you') : null,
          view.declined && view.declined.has(i) ? h('span', { class: 'sn-badge' }, view.busy && view.busy.has(i) ? 'busy' : 'declined') : null,
          !hasLeft(i) && i !== H ? h('span', { class: 'sn-range' }, 'out of tickets') : null),
        meetBtn));
    });
    DP.clear(ui.facts);
    const facts = st.players[H].facts;
    if (!facts.length) ui.facts.appendChild(h('div', { class: 'dp-muted dp-small' }, 'No clues yet. Meet someone to learn things.'));
    facts.forEach((f) => ui.facts.appendChild(h('div', { class: 'sn-fact' }, 'R' + f.round + ' · ' + factText(f))));
  }

  function setPrompt(txt) { ui.prompt.textContent = txt; }

  async function play(my) {
    await DP.sleep(300);
    while (st.round <= st.rounds) {
      if (!alive(my)) return;
      await playRound(my);
      if (!alive(my)) return;
      st.round++;
    }
    await guessPhase(my);
  }

  async function playRound(my) {
    setPrompt('Bots are deciding whom to meet…');
    DP.clear(ui.actions);
    render({});
    await DP.sleep(250);
    const n = names.length;
    const D = st.players.map((p, i) => (i === H ? new Array(n).fill(0) : E.botDesires(st, i)));
    if (!alive(my)) return;
    const invites = new Set(E.invitations(st, H, D));
    const declined = new Set();
    log.add('— Round ' + st.round + ' —');
    if (invites.size) log.add('✉ Invitations from: ' + Array.from(invites).map((i) => names[i]).join(', '));

    let choice = null;
    if (E.ticketsLeft(st.players[H]) > 0) {
      choice = await new Promise((resolve) => {
        const ask = () => {
          setPrompt(invites.size ? 'Choose a bot to meet (highlighted bots invited you), or stay home.' : 'Choose a bot to meet, or stay home.');
          render({ invites, declined, onMeet });
          DP.clear(ui.actions);
          ui.actions.appendChild(h('button', { class: 'dp-btn', onclick: () => resolve(null) }, 'Stay home'));
        };
        const onMeet = (i) => {
          if (D[i][H] > E.ACCEPT) { resolve(i); return; }
          declined.add(i);
          log.add(names[i] + ' declines to meet you this round.');
          DP.toast(names[i] + ' declined');
          ask();
        };
        ask();
      });
    } else {
      log.add('You are out of tickets and stay home.');
    }
    if (!alive(my)) return;
    DP.clear(ui.actions);
    const { pairs } = E.pairRound(st, H, choice, D);
    if (choice == null) log.add('You stay home this round.');
    render({});

    // Human's room first, so the player picks a ticket before the reveal.
    pairs.sort((p, q) => (q.includes(H) ? 1 : 0) - (p.includes(H) ? 1 : 0));
    for (const [a, b] of pairs) {
      if (!alive(my)) return;
      const other = a === H ? b : a;
      let ta, tb;
      if (a === H || b === H) {
        setPrompt('In a room with ' + names[other] + '. Choose a ticket.');
        const me = st.players[H];
        const known = (t) => E.hasFact(me.facts, t, H, other);
        const btns = E.TICKETS.filter((t) => me.tickets[t] > 0).map((t, k) => ({
          label: T_LABEL[t] + ' (' + me.tickets[t] + ')' + (known(t) ? ' · known' : ''), value: t, primary: k === 0,
        }));
        const pick = await DP.modal({
          title: 'Room with ' + names[other],
          html: '<p>Spend one ticket. ' + DP.esc(names[other]) + ' secretly spends one too, and you both see both results.</p>',
          dismissable: false, buttons: btns,
        });
        if (!alive(my)) return;
        const mine = pick;
        const theirs = E.botBestTicket(st, other, H).ticket;
        if (a === H) { ta = mine; tb = theirs; } else { ta = theirs; tb = mine; }
        const facts = E.resolveRoom(st, a, b, ta, tb);
        log.add('🚪 You & ' + names[other] + ': you played ' + T_LABEL[mine] + ', ' + names[other] + ' played ' + T_LABEL[theirs] + '.');
        facts.forEach((f) => log.add('   → ' + factText(f)));
        if (ta === tb) log.add('   (same ticket: only one clue)');
        render({});
        await DP.sleep(700);
      } else {
        ta = E.botBestTicket(st, a, b).ticket;
        tb = E.botBestTicket(st, b, a).ticket;
        E.resolveRoom(st, a, b, ta, tb);
        log.add('🚪 ' + names[a] + ' & ' + names[b] + ' met privately.');
        render({});
        await DP.sleep(600);
      }
    }
    const home = names.map((_, i) => i).filter((i) => !pairs.some((p) => p.includes(i)) && i !== H);
    if (home.length) log.add('Stayed home: ' + home.map((i) => names[i]).join(', ') + '.');
    await DP.sleep(300);
  }

  async function guessPhase(my) {
    renderStatus();
    render({});
    setPrompt('All rounds are over. Write down a number for every player, including yourself.');
    log.add('— Final guesses —');
    const sum = E.summarize(st.players[H].facts, names.length);
    const inputs = names.map((nm, i) => h('input', {
      class: 'dp-input', type: 'number', min: '1', max: '100', inputmode: 'numeric',
      'aria-label': 'Guess for ' + nm, value: sum[i].exact != null ? String(sum[i].exact) : '',
    }));
    DP.clear(ui.players);
    names.forEach((nm, i) => {
      const s = sum[i];
      ui.players.appendChild(h('div', { class: 'sn-row' + (i === H ? ' you' : '') },
        h('span', { class: 'sn-dot', style: { background: colors[i] } }),
        h('div', { class: 'sn-who' }, h('strong', null, nm),
          h('span', { class: 'sn-range' + (s.exact != null ? ' exact' : '') }, s.exact != null ? 'certain' : s.min + '–' + s.max + ' · ' + s.count + ' options')),
        inputs[i]));
    });
    const guesses = await new Promise((resolve) => {
      DP.clear(ui.actions);
      const fill = () => inputs.forEach((inp, i) => {
        if (!inp.value) { const vals = sum[i].values; inp.value = String(vals[Math.floor(Math.random() * vals.length)]); }
      });
      const submit = () => {
        const g = inputs.map((inp) => Number(inp.value));
        const bad = g.findIndex((x) => !Number.isInteger(x) || x < 1 || x > 100);
        if (bad >= 0) { DP.toast('Enter a whole number 1–100 for ' + names[bad]); inputs[bad].focus(); return; }
        resolve(g);
      };
      inputs.forEach((inp) => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));
      ui.actions.appendChild(h('button', { class: 'dp-btn', onclick: fill }, 'Fill blanks'));
      ui.actions.appendChild(h('button', { class: 'dp-btn primary', onclick: submit }, 'Submit guesses'));
    });
    if (!alive(my)) return;
    DP.clear(ui.actions);
    const all = st.players.map((p, i) => (i === H ? guesses : E.botGuesses(st, i)));
    log.add('Bots are writing their guesses…');
    await DP.sleep(800);
    const res = E.score(st, all);
    reveal(all, res);
    names.forEach((nm, i) => log.add(nm + ': secret ' + st.players[i].secret + ' · ' + res[i].total + ' pts'));
    await DP.sleep(600);
    if (!alive(my)) return;
    const top = Math.max(...res.map((r) => r.total));
    const winners = names.filter((_, i) => res[i].winner);
    const r = res[H];
    const win = r.winner;
    DP.showResult({
      win,
      title: win ? (winners.length > 1 ? 'Shared first place' : 'You win') : 'You lose',
      text: 'You scored ' + r.total + ' (own number ' + (r.own ? '+3' : 'missed') + ', ' + r.hits + ' opponent' + (r.hits === 1 ? '' : 's') +
        ' solved, exposed to ' + r.exposedBy + '). Top score ' + top + ': ' + winners.join(', ') + '.',
      onAgain: start,
    });
  }

  function reveal(all, res) {
    setPrompt('Reveal: secret numbers, your guesses and the final scores.');
    const rows = names.map((nm, i) => h('tr', null,
      h('td', null, h('span', { class: 'sn-dot', style: { background: colors[i], display: 'inline-block', marginRight: '6px' } }), nm),
      h('td', { class: 'dp-mono' }, String(st.players[i].secret)),
      h('td', { class: all[H][i] === st.players[i].secret ? 'sn-ok' : 'sn-no' }, String(all[H][i]) + (all[H][i] === st.players[i].secret ? ' ✓' : ' ✗')),
      h('td', null, String(res[i].exposedBy)),
      h('td', null, h('strong', null, String(res[i].total)))));
    DP.clear(ui.players);
    ui.players.appendChild(h('table', { class: 'sn-table' },
      h('thead', null, h('tr', null, h('th', null, 'Player'), h('th', null, 'Secret'), h('th', null, 'You'), h('th', { title: 'Opponents who guessed it' }, 'Found by'), h('th', null, 'Pts'))),
      h('tbody', null, rows)));
  }

  // =====================================================================
  // Network play (host-authoritative). Seat 0 = host, then clients in join
  // order, then bots. Every human picks whom to meet and which ticket to spend
  // in parallel; the host resolves rooms and sends each seat only its own clues.
  // =====================================================================
  const NSEATS = 6;
  const isHumanSeat = (i) => seatIds[i] != null;
  const remote = (i) => mode === 'net' && room && room.role === 'host' && seatIds[i] != null && seatIds[i] !== 'host';

  function buildNetLayout() {
    DP.clear(app.main);
    ui = {};
    ui.status = h('div', { class: 'dp-status' });
    ui.prompt = h('div', { class: 'dp-small dp-muted' });
    ui.players = h('div', { class: 'sn-players' });
    ui.actions = h('div', { class: 'dp-row' });
    ui.facts = h('div', { class: 'sn-facts' });
    const wrap = h('div', { class: 'dp-stack' },
      ui.status,
      h('div', { class: 'dp-card dp-stack' }, ui.prompt, ui.players, ui.actions),
      h('div', { class: 'dp-card' }, h('h3', { class: 'sn-section-title' }, 'Your notebook'), ui.facts));
    app.main.appendChild(wrap);
    log = DP.log(app.main);
  }

  /** Log a line for some seats (default: everyone). Private room results go only to the two players. */
  function say(text, seats) {
    const to = seats || names.map((_, i) => i);
    to.forEach((i) => {
      if (i === H) log.add(text);
      else if (remote(i)) room.push(seatIds[i], 'log', String(text));
    });
  }

  /** Everything seat i may see: its own tickets and clues, and only whether others still hold tickets. */
  function viewFor(i, ctx) {
    return {
      me: i, names: names.slice(), round: st.round, rounds: st.rounds, msg: netMsg, ctx: ctx || null,
      players: st.players.map((p, j) => (j === i
        ? { tickets: Object.assign({}, p.tickets), facts: p.facts.map((f) => Object.assign({}, f)) }
        : { left: E.ticketsLeft(p) > 0 })),
    };
  }
  function pushViews() { names.forEach((_, i) => { if (remote(i)) room.push(seatIds[i], 'view', viewFor(i)); }); }

  function setNetMsg(t) { netMsg = t; netRender(); pushViews(); }

  function wait(kind, ctx) { return new Promise((resolve) => { pending = { kind, ctx: ctx || {}, resolve }; netRender(); }); }
  function act(v) { if (!pending) return; const r = pending.resolve; pending = null; r(v); netRender(); }

  /** One decision for seat i: remote device (bot move if they drop), this screen, or the bot. */
  function decide(i, kind, ctx, bot) {
    if (remote(i)) return room.ask(seatIds[i], kind, viewFor(i, ctx), { fallback: bot });
    if (i === H && isHumanSeat(i)) return wait(kind, ctx);
    return Promise.resolve(bot());
  }

  function netRender() {
    if (!st || !ui) return;
    renderStatus();
    const kind = pending ? pending.kind : null;
    const ctx = pending ? pending.ctx : {};
    DP.clear(ui.actions);
    if (kind === 'meet') {
      setPrompt((ctx.invites && ctx.invites.length ? 'Choose someone to meet (highlighted players invited you), or stay home.' : 'Choose someone to meet, or stay home.') +
        (ctx.note ? ' ' + ctx.note : ''));
      render({ invites: new Set(ctx.invites || []), declined: new Set((ctx.declined || []).concat(ctx.busy || [])), busy: new Set(ctx.busy || []), onMeet: (i) => act(i) });
      ui.actions.appendChild(h('button', { class: 'dp-btn', onclick: () => act(null) }, 'Stay home'));
    } else if (kind === 'ticket') {
      render({});
      setPrompt('In a room with ' + names[ctx.other] + '. Spend one ticket; they secretly spend one too, and you both see both results.');
      const me = st.players[H];
      const known = (t) => E.hasFact(me.facts, t, H, ctx.other);
      E.TICKETS.filter((t) => me.tickets[t] > 0).forEach((t, k) => ui.actions.appendChild(
        h('button', { class: 'dp-btn' + (k === 0 ? ' primary' : ''), onclick: () => act(t) },
          T_LABEL[t] + ' (' + me.tickets[t] + ')' + (known(t) ? ' · known' : ''))));
    } else if (kind === 'guess') {
      renderGuessUI();
    } else {
      render({});
      setPrompt(netMsg || 'Waiting for other players…');
    }
  }

  function renderGuessUI() {
    setPrompt('All rounds are over. Write down a number for every player, including yourself.');
    const sum = E.summarize(st.players[H].facts, names.length);
    const inputs = names.map((nm, i) => h('input', {
      class: 'dp-input', type: 'number', min: '1', max: '100', inputmode: 'numeric',
      'aria-label': 'Guess for ' + nm, value: sum[i].exact != null ? String(sum[i].exact) : '',
    }));
    DP.clear(ui.players);
    names.forEach((nm, i) => {
      const s = sum[i];
      ui.players.appendChild(h('div', { class: 'sn-row' + (i === H ? ' you' : '') },
        h('span', { class: 'sn-dot', style: { background: colors[i] } }),
        h('div', { class: 'sn-who' }, h('strong', null, nm + (i === H ? ' (you)' : '')),
          h('span', { class: 'sn-range' + (s.exact != null ? ' exact' : '') }, s.exact != null ? 'certain' : s.min + '–' + s.max + ' · ' + s.count + ' options')),
        inputs[i]));
    });
    const fill = () => inputs.forEach((inp, i) => {
      if (!inp.value) { const vals = sum[i].values; inp.value = String(vals[Math.floor(Math.random() * vals.length)]); }
    });
    const submit = () => {
      const g = inputs.map((inp) => Number(inp.value));
      const bad = g.findIndex((x) => !Number.isInteger(x) || x < 1 || x > 100);
      if (bad >= 0) { DP.toast('Enter a whole number 1–100 for ' + names[bad]); inputs[bad].focus(); return; }
      act(g);
    };
    inputs.forEach((inp) => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));
    ui.actions.appendChild(h('button', { class: 'dp-btn', onclick: fill }, 'Fill blanks'));
    ui.actions.appendChild(h('button', { class: 'dp-btn primary', onclick: submit }, 'Submit guesses'));
  }

  // ---------- Host ----------
  function newNetGame() {
    mode = 'net';
    token++;
    const my = token;
    pending = null;
    const humans = room.players.slice(0, NSEATS);
    const taken = new Set(humans.map((p) => p.name));
    const bots = DP.botNames(NSEATS + humans.length).filter((b) => !taken.has(b)).slice(0, NSEATS - humans.length);
    names = humans.map((p) => p.name).concat(bots);
    seatIds = humans.map((p) => p.id).concat(bots.map(() => null));
    colors = DP.COLORS.slice(0, names.length);
    H = 0;
    st = E.createGame({ names, humanIndex: 0 });
    st.players.forEach((p, i) => { p.isHuman = isHumanSeat(i); });
    buildNetLayout();
    say('New game. Six secret numbers (1–100) have been dealt. Nobody knows any of them yet.');
    say('Players: ' + names.map((nm, i) => nm + (isHumanSeat(i) ? '' : ' (bot)')).join(', ') + '.');
    netMsg = 'Starting…';
    netRender(); pushViews();
    netPlay(my);
  }

  async function netPlay(my) {
    await DP.sleep(300);
    while (st.round <= st.rounds) {
      if (!alive(my)) return;
      await netRound(my);
      if (!alive(my)) return;
      st.round++;
    }
    await netGuess(my);
  }

  function botMeetFallback(s, D, paired, declined) {
    const row = E.botDesires(st, s);
    let best = E.ACCEPT, arg = null;
    row.forEach((v, j) => {
      if (j === s || isHumanSeat(j) || paired.has(j) || declined.has(j)) return;
      if (v > best && D[j][s] > E.ACCEPT) { best = v; arg = j; }
    });
    return arg;
  }

  async function netRound(my) {
    const n = names.length;
    setNetMsg('Players are deciding whom to meet…');
    await DP.sleep(250);
    const D = st.players.map((p, i) => (isHumanSeat(i) ? new Array(n).fill(0) : E.botDesires(st, i)));
    if (!alive(my)) return;
    say('— Round ' + st.round + ' —');
    const humans = names.map((_, i) => i).filter(isHumanSeat);
    const paired = new Map();
    const pairs = [];
    const pair = (a, b) => { paired.set(a, b); paired.set(b, a); pairs.push([Math.min(a, b), Math.max(a, b)]); };
    const declined = {}, botInv = {};
    humans.forEach((s) => {
      declined[s] = new Set();
      botInv[s] = E.invitations(st, s, D).filter((i) => !isHumanSeat(i));
      if (botInv[s].length && hasLeft(s)) say('✉ Invitations from: ' + botInv[s].map((i) => names[i]).join(', '), [s]);
    });
    let free = humans.filter((s) => {
      if (hasLeft(s)) return true;
      say('You are out of tickets and stay home.', [s]);
      return false;
    });
    let wants = {};
    const home = new Set();
    for (let iter = 0; iter < 4 && free.length; iter++) {
      const answers = await Promise.all(free.map((s) => decide(s, 'meet', {
        invites: botInv[s].filter((i) => !paired.has(i)).concat(Array.from(wants[s] || [])),
        declined: Array.from(declined[s]),
        busy: Array.from(paired.keys()),
        note: iter > 0 ? '(Attempt ' + (iter + 1) + ' of 4.)' : '',
      }, () => botMeetFallback(s, D, paired, declined[s]))));
      if (!alive(my)) return;
      const choice = {};
      free.forEach((s, k) => {
        const t = answers[k];
        choice[s] = Number.isInteger(t) && t >= 0 && t < n && t !== s ? t : null;
      });
      free.forEach((s) => { if (choice[s] == null) home.add(s); });
      const nextWants = {};
      const still = [];
      for (const s of DP.shuffle(free.slice())) {
        if (paired.has(s)) continue;
        const t = choice[s];
        if (t == null) { say('You stay home this round.', [s]); continue; }
        if (paired.has(t) || !hasLeft(t)) { declined[s].add(t); say(names[t] + ' is not available.', [s]); still.push(s); continue; }
        if (!isHumanSeat(t)) {
          if (D[t][s] > E.ACCEPT) { pair(s, t); say(names[t] + ' agrees to meet you.', [s]); }
          else { declined[s].add(t); say(names[t] + ' declines to meet you this round.', [s]); still.push(s); }
        } else if (choice[t] === s) {
          pair(s, t); say('You and ' + names[t] + ' agree to meet.', [s, t]);
        } else if (home.has(t)) {
          declined[s].add(t); say(names[t] + ' is staying home this round.', [s]);
          still.push(s);
        } else {
          (nextWants[t] = nextWants[t] || new Set()).add(s);
          say(names[t] + ' asked someone else. Pick again or stay home.', [s]);
          still.push(s);
        }
      }
      free = still.filter((s) => !paired.has(s));
      wants = nextWants;
      if (free.length && iter < 3) await DP.sleep(200);
    }
    free.forEach((s) => say('You stay home this round.', [s]));

    // Bots pair among themselves, as in local play.
    const cands = [];
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      if (isHumanSeat(a) || isHumanSeat(b) || paired.has(a) || paired.has(b)) continue;
      if (D[a][b] > E.ACCEPT && D[b][a] > E.ACCEPT) cands.push({ a, b, s: D[a][b] + D[b][a] });
    }
    cands.sort((x, y) => y.s - x.s);
    for (const c of cands) if (!paired.has(c.a) && !paired.has(c.b)) pair(c.a, c.b);

    // Tickets: everyone in a room picks secretly and at the same time.
    setNetMsg('Players in rooms are choosing tickets…');
    const picks = {};
    pairs.forEach(([a, b]) => { if (!isHumanSeat(a)) picks[a] = E.botBestTicket(st, a, b).ticket; if (!isHumanSeat(b)) picks[b] = E.botBestTicket(st, b, a).ticket; });
    const asked = [];
    pairs.forEach(([a, b]) => [[a, b], [b, a]].forEach(([s, o]) => {
      if (!isHumanSeat(s)) return;
      const bot = () => E.botBestTicket(st, s, o).ticket;
      asked.push(decide(s, 'ticket', { other: o }, bot).then((t) => { picks[s] = (E.TICKETS.includes(t) && st.players[s].tickets[t] > 0) ? t : bot(); }));
    }));
    await Promise.all(asked);
    if (!alive(my)) return;
    setNetMsg('Rooms are being resolved…');
    // Rooms with humans first.
    pairs.sort((p, q) => (isHumanSeat(q[0]) || isHumanSeat(q[1]) ? 1 : 0) - (isHumanSeat(p[0]) || isHumanSeat(p[1]) ? 1 : 0));
    for (const [a, b] of pairs) {
      if (!alive(my)) return;
      const ta = picks[a], tb = picks[b];
      const facts = E.resolveRoom(st, a, b, ta, tb);
      [[a, b, ta, tb], [b, a, tb, ta]].forEach(([s, o, ts, to]) => {
        if (!isHumanSeat(s)) return;
        say('🚪 You & ' + names[o] + ': you played ' + T_LABEL[ts] + ', ' + names[o] + ' played ' + T_LABEL[to] + '.', [s]);
        facts.forEach((f) => say('   → ' + factText(f), [s]));
        if (ta === tb) say('   (same ticket: only one clue)', [s]);
      });
      const others = names.map((_, i) => i).filter((i) => i !== a && i !== b);
      say('🚪 ' + names[a] + ' & ' + names[b] + ' met privately.', others);
      netRender(); pushViews();
      await DP.sleep(600);
    }
    const stayed = names.map((_, i) => i).filter((i) => !paired.has(i));
    if (stayed.length) say('Stayed home: ' + stayed.map((i) => names[i]).join(', ') + '.');
    await DP.sleep(300);
  }

  async function netGuess(my) {
    setNetMsg('Final guesses: everyone writes down all six numbers…');
    say('— Final guesses —');
    const all = await Promise.all(names.map((_, i) => decide(i, 'guess', {}, () => E.botGuesses(st, i)).then((g) => {
      const ok = Array.isArray(g) && g.length === names.length && g.every((x) => Number.isInteger(x) && x >= 1 && x <= 100);
      return ok ? g : E.botGuesses(st, i);
    })));
    if (!alive(my)) return;
    const res = E.score(st, all);
    const secrets = st.players.map((p) => p.secret);
    names.forEach((nm, i) => say(nm + ': secret ' + secrets[i] + ' · ' + res[i].total + ' pts'));
    const result = { secrets, all, res: res.map((r) => ({ own: r.own, hits: r.hits, exposedBy: r.exposedBy, total: r.total, winner: r.winner })) };
    // Each device gets everyone's secret and score, but only its own guesses.
    names.forEach((_, i) => { if (remote(i)) room.push(seatIds[i], 'result', Object.assign({}, result, { all: all.map((g, j) => (j === i ? g : null)) })); });
    netMsg = 'Game over.';
    showNetResult(result);
  }

  function netReveal(secrets, all, res) {
    setPrompt('Reveal: secret numbers, your guesses and the final scores.');
    DP.clear(ui.actions);
    const rows = names.map((nm, i) => h('tr', null,
      h('td', null, h('span', { class: 'sn-dot', style: { background: colors[i], display: 'inline-block', marginRight: '6px' } }), nm + (i === H ? ' (you)' : '')),
      h('td', { class: 'dp-mono' }, String(secrets[i])),
      h('td', { class: all[H][i] === secrets[i] ? 'sn-ok' : 'sn-no' }, String(all[H][i]) + (all[H][i] === secrets[i] ? ' ✓' : ' ✗')),
      h('td', null, String(res[i].exposedBy)),
      h('td', null, h('strong', null, String(res[i].total)))));
    DP.clear(ui.players);
    ui.players.appendChild(h('table', { class: 'sn-table' },
      h('thead', null, h('tr', null, h('th', null, 'Player'), h('th', null, 'Secret'), h('th', null, 'You'), h('th', { title: 'Opponents who guessed it' }, 'Found by'), h('th', null, 'Pts'))),
      h('tbody', null, rows)));
  }

  function showNetResult(r) {
    pending = null;
    netReveal(r.secrets, r.all, r.res);
    const top = Math.max(...r.res.map((x) => x.total));
    const winners = names.filter((_, i) => r.res[i].winner);
    const mine = r.res[H];
    const rank = 1 + r.res.filter((x) => x.total > mine.total).length;
    DP.showResult({
      win: mine.winner,
      title: mine.winner ? (winners.length > 1 ? 'Shared first place' : 'You win') : 'You lose (rank ' + rank + ' of ' + names.length + ')',
      text: 'You (' + names[H] + ') scored ' + mine.total + ' (own number ' + (mine.own ? '+3' : 'missed') + ', ' + mine.hits + ' opponent' + (mine.hits === 1 ? '' : 's') +
        ' solved, exposed to ' + mine.exposedBy + '). Top score ' + top + ': ' + winners.join(', ') + '.',
      onAgain: netAgain,
    });
  }
  function netAgain() {
    if (room.role === 'host') newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- Client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    buildNetLayout();
    DPNet.waiting(ui.actions, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => {
      st = { round: v.round, rounds: v.rounds, players: v.players };
      names = v.names; H = v.me; netMsg = v.msg || '';
      colors = DP.COLORS.slice(0, names.length);
    };
    room.on('view', (v) => {
      apply(v);
      if (pending && pending.kind === 'guess') return; // don't wipe typed guesses
      netRender();
    });
    room.on('log', (m) => log.add(m));
    room.on('result', (r) => showNetResult(r));
    room.on('cancel', () => { pending = null; if (st) netRender(); });
    ['meet', 'ticket', 'guess'].forEach((kind) => room.onAsk(kind, (v) => { apply(v); return wait(kind, v.ctx || {}); }));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-secret-number', min: 2, max: NSEATS });
    if (!r) return start();
    room = r;
    if (room.role === 'host') newNetGame(); else netClient();
  })();
})();
