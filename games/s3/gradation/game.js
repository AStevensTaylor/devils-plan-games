(function () {
  'use strict';
  const { h } = DP;
  const E = window.GradationEngine;
  const BOT = { samples: 90, noise: 0.06 };

  const RULES = `
<p><strong>Goal:</strong> win 1-on-1 duels by hiding number cubes in seven cups and revealing them at the right moment. In the tournament, the first player to win <strong>2 duels</strong> survives. The other two are eliminated.</p>
<h3>The cups and cubes</h3>
<ul>
<li>Each player has <strong>7 cups</strong> in a row, shaded from black to white and back to black: <em>Black · Dark · Light · White · Light · Dark · Black</em>.</li>
<li>Each player has their own <strong>20 number cubes</strong>, two each of 0 to 9.</li>
</ul>
<h3>Setup (secret)</h3>
<p>Before each duel, both players secretly put <strong>one cube in every cup</strong>, following these rules:</p>
<ul>
<li>The 7 cubes may add up to <strong>30 at most</strong>.</li>
<li><strong>Gradation order:</strong> numbers can't get smaller as the cups get lighter. From the left black cup to the white cup they go up or stay the same, and from the white cup to the right black cup they go down or stay the same. So the white cup always holds your biggest number.</li>
<li>You can't use more than two cubes of the same number.</li>
</ul>
<p>Example: <code>1 2 5 8 6 4 3</code> (sum 29) is legal. <code>1 4 3 8 …</code> is not, because 3 sits in a lighter cup than 4.</p>
<h3>Playing a duel</h3>
<ol>
<li>The <strong>leader</strong> picks one of their unopened cups and reveals its cube.</li>
<li>The opponent sees it, then picks one of their own unopened cups to reveal.</li>
<li>The higher number scores <strong>1 point</strong>, and its owner <strong>leads the next round</strong>.</li>
</ol>
<p>Every reveal tells your opponent something. Because of the gradation order, opening a cup limits what the cups beside it can hold.</p>
<h3>End of a duel</h3>
<ul>
<li>The duel ends once all 7 rounds have been played, or as soon as one player is ahead by more points than there are rounds left.</li>
<li>More points wins.</li>
</ul>
<h3>Tournament</h3>
<ul>
<li>Three players: you and 2 bots. Two of them play the first duel, picked at random.</li>
<li>After that, the winner of each duel plays the player who sat out.</li>
<li>The first player to win 2 duels survives. Bot-vs-bot duels play out on screen while you watch.</li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li><strong>Equal numbers</strong> are a tied round: nobody scores, and the same leader leads again.</li>
<li><strong>"Numerical order"</strong> means the order above: numbers never get smaller as the cups get lighter, and equal neighbours are allowed.</li>
<li><strong>Who leads first</strong> in each duel is decided by a coin flip.</li>
<li><strong>Tied duel</strong> after all 7 rounds: the player who won the <em>last scored round</em> wins. If every round was a tie, the player who did <em>not</em> lead first wins.</li>
<li>The cubes go back after each duel, and every duel starts with a fresh secret arrangement.</li>
<li>Also available: a single duel against one bot.</li>
</ul>
<h3>Controls</h3>
<p><strong>Setup:</strong> tap a cup, then tap a number. The next empty cup is selected for you. Keyboard: <kbd>←</kbd>/<kbd>→</kbd> select a cup, <kbd>0</kbd>–<kbd>9</kbd> place a cube, <kbd>Backspace</kbd> empties a cup, <kbd>Enter</kbd> locks in.<br>
<strong>Duel:</strong> tap one of your glowing cups to reveal it, or press <kbd>1</kbd>–<kbd>7</kbd>.</p>`;

  const app = DP.mount({ id: 's3-gradation', rules: RULES });

  let gen = 0, log = null, keyHandler = null;
  let T = null;          // tournament (or null for single duel)
  let names = [];
  let ui = {};
  // ---------- network play (host-authoritative) ----------
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room
  let seatIds = [];      // net: DPNet id per seat ('host' = this device, null = bot)
  let me = 0;            // seat shown on this screen
  let cur = null;        // net host: { phase: 'arrange'|'duel'|'between'|'over', seats, board, msg }
  const isHost = () => mode === 'net' && room && room.role === 'host';
  const remote = (i) => isHost() && seatIds[i] != null && seatIds[i] !== 'host';

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (keyHandler) keyHandler(e);
  });

  const fill = (el, ...kids) => { DP.clear(el); kids.forEach((k) => { if (k != null && k !== false) el.appendChild(k); }); return el; };
  const shadeOf = (i) => E.SHADES[i];
  const alive = (g) => g === gen;

  // ---------- menu ----------
  function start() {
    gen++; keyHandler = null; T = null;
    DP.clear(app.main);
    app.main.appendChild(h('div', { class: 'dp-card dp-stack gr-menu' },
      h('h2', { style: { margin: 0 } }, '⚫⚪⚫ Gradation'),
      h('p', { class: 'dp-muted', style: { margin: 0 } },
        'Hide seven cubes in seven cups, dark to light to dark, with a total of 30 or less. Then reveal them one at a time against your opponent. The higher number scores, but the winner has to lead next.'),
      h('button', { class: 'dp-btn primary', onclick: () => tournament() }, 'Tournament: you vs 2 bots (first to 2 wins)'),
      h('button', { class: 'dp-btn', onclick: () => singleDuel() }, 'Single duel vs 1 bot')));
  }

  function layout() {
    DP.clear(app.main);
    ui.status = h('div', { class: 'dp-status' });
    ui.area = h('div', { class: 'dp-stack' });
    app.main.appendChild(h('div', { class: 'dp-stack' }, ui.status, ui.area));
    log = DP.log(app.main);
    log.el.style.marginTop = '12px';
  }

  function statusPills(extra) {
    const pills = [];
    if (T) {
      pills.push(h('span', { class: 'dp-pill accent' }, 'Duel ' + (T.matches.length + 1)));
      pills.push(h('span', { class: 'dp-pill' }, names.map((n, i) => n + ' ' + T.wins[i]).join(' · ')));
    } else pills.push(h('span', { class: 'dp-pill accent' }, 'Single duel'));
    (extra || []).forEach((p) => pills.push(p));
    fill(ui.status, ...pills);
  }

  // ---------- flows ----------
  async function singleDuel() {
    const g = ++gen; T = null;
    names = ['You'].concat(DP.botNames(1));
    layout();
    log.add('Single duel against ' + names[1] + '.');
    const w = await humanDuel(g, 1);
    if (!alive(g)) return;
    DP.showResult({ win: w === 0, title: w === 0 ? 'Duel won' : 'Duel lost',
      text: w === 0 ? 'You out-revealed ' + names[1] + '.' : names[1] + ' won the duel.', onAgain: start });
  }

  async function tournament() {
    const g = ++gen;
    names = ['You'].concat(DP.botNames(2));
    T = E.createTournament(names);
    layout();
    log.add('Tournament: ' + names.join(', ') + '. First to 2 duel wins survives.');
    while (T.champion < 0) {
      const [a, b] = T.pair;
      log.add('— Duel ' + (T.matches.length + 1) + ': ' + names[a] + ' vs ' + names[b] + ' (' + names[T.sitOut] + ' sits out).');
      let winner;
      if (a === 0 || b === 0) {
        const opp = a === 0 ? b : a;
        const w = await humanDuel(g, opp);
        if (!alive(g)) return;
        winner = w === 0 ? 0 : opp;
      } else {
        winner = await botDuel(g, a, b);
        if (!alive(g)) return;
      }
      E.tournamentResult(T, winner);
      log.add(names[winner] + ' wins the duel. Standings: ' + names.map((n, i) => n + ' ' + T.wins[i]).join(', ') + '.');
      if (T.champion < 0) {
        await DP.modal({ title: names[winner] === 'You' ? 'You won the duel' : names[winner] + ' won the duel',
          html: '<p>Standings: ' + names.map((n, i) => DP.esc(n) + ' <b>' + T.wins[i] + '</b>').join(' · ') + '</p><p>Next: <b>' +
            DP.esc(names[T.pair[0]]) + '</b> vs <b>' + DP.esc(names[T.pair[1]]) + '</b>.</p>',
          buttons: [{ label: 'Continue', value: true, primary: true }], dismissable: false });
        if (!alive(g)) return;
      }
    }
    const win = T.champion === 0;
    DP.showResult({ win, title: win ? 'You survived' : 'Eliminated',
      text: win ? 'You won 2 duels first and survive the prison match.' : names[T.champion] + ' won 2 duels first. You are eliminated.',
      onAgain: start });
  }

  // ---------- bot vs bot (watched) ----------
  async function botDuel(g, a, b) {
    const pn = [names[a], names[b]];
    const st = E.createMatch(E.botArrangement({ noise: 0.05 }), E.botArrangement({ noise: 0.05 }), Math.random() < 0.5 ? 0 : 1);
    statusPills([h('span', { class: 'dp-pill' }, 'Watching')]);
    const board = { st, pn, reveal: false, me: -1 };
    renderDuel(board, 'Both players hide their cubes…');
    await DP.sleep(900); if (!alive(g)) return -1;
    log.add(pn[st.leader] + ' wins the coin flip and leads.');
    while (st.phase !== 'over') {
      const p = E.toAct(st);
      const c = E.botChooseCup(st, p, BOT);
      const res = E.play(st, p, c);
      if (res) narrate(res, pn);
      renderDuel(board, res ? roundText(res, pn) : pn[p] + ' opens cup ' + (c + 1) + ': ' + st.arr[p][c]);
      await DP.sleep(res ? 900 : 650); if (!alive(g)) return -1;
    }
    board.reveal = true;
    renderDuel(board, pn[st.winner] + ' wins ' + st.score[st.winner] + '–' + st.score[1 - st.winner] + '.');
    log.add(endText(st, pn) + ' Hidden cubes: ' + pn[0] + ' ' + st.arr[0].join(' ') + ', ' + pn[1] + ' ' + st.arr[1].join(' ') + '.');
    await DP.sleep(1000);
    return st.winner === 0 ? a : b;
  }

  // ---------- human duel ----------
  async function humanDuel(g, opp) {
    const pn = ['You', names[opp]];
    statusPills([h('span', { class: 'dp-pill' }, 'vs ' + pn[1])]);
    const mine = await arrange(g, pn[1]);
    if (!alive(g)) return -1;
    const botArr = E.botArrangement({ noise: 0.05 });
    const st = E.createMatch(mine, botArr, Math.random() < 0.5 ? 0 : 1);
    log.add('You locked in ' + mine.join(' ') + ' (sum ' + E.sum(mine) + '). ' + pn[1] + ' has hidden their cubes.');
    log.add('Coin flip: ' + (st.leader === 0 ? 'you lead' : pn[1] + ' leads') + ' first.');
    const board = { st, pn, reveal: false, me: 0 };
    let msg = st.leader === 0 ? 'You lead. Open a cup.' : pn[1] + ' leads.';
    while (st.phase !== 'over') {
      const p = E.toAct(st);
      statusPills([h('span', { class: 'dp-pill' }, 'vs ' + pn[1]), h('span', { class: 'dp-pill ' + (st.score[0] >= st.score[1] ? 'good' : 'bad') },
        'You ' + st.score[0] + ' – ' + st.score[1] + ' ' + pn[1]), h('span', { class: 'dp-pill' }, 'Round ' + Math.min(7, st.round) + '/7')]);
      let c;
      if (p === 0) {
        c = await humanCup(g, board, st.phase === 'lead' ? msg : pn[1] + ' opened ' + st.lead.value + '. Answer with one of your cups.');
        if (!alive(g)) return -1;
      } else {
        renderDuel(board, st.phase === 'respond' ? pn[1] + ' is choosing a cup to answer…' : msg);
        await DP.sleep(st.phase === 'lead' ? 800 : 900); if (!alive(g)) return -1;
        c = E.botChooseCup(st, 1, BOT);
      }
      const res = E.play(st, p, c);
      if (res) {
        narrate(res, pn);
        msg = roundText(res, pn) + (st.phase === 'over' ? '' : st.leader === 0 ? ' You lead.' : ' ' + pn[1] + ' leads.');
        renderDuel(board, msg);
        await DP.sleep(700); if (!alive(g)) return -1;
      } else if (p === 1) {
        log.add(pn[1] + ' leads with cup ' + (c + 1) + ' (' + E.SHADE_NAMES[shadeOf(c)] + '): ' + st.arr[1][c] + '.');
      }
    }
    board.reveal = true;
    const t = endText(st, pn);
    renderDuel(board, t);
    log.add(t + ' ' + pn[1] + ' had hidden: ' + st.arr[1].join(' ') + '.');
    statusPills([h('span', { class: 'dp-pill ' + (st.winner === 0 ? 'good' : 'bad') }, 'You ' + st.score[0] + ' – ' + st.score[1] + ' ' + pn[1])]);
    await DP.sleep(1400);
    return st.winner;
  }

  function roundText(r, pn) {
    const lead = pn[r.leader], resp = pn[1 - r.leader];
    const w = r.winner < 0 ? 'Tie, no point.' : (pn[r.winner] === 'You' ? 'You score!' : pn[r.winner] + ' scores.');
    return lead + ' ' + r.leadVal + ' vs ' + resp + ' ' + r.respVal + ': ' + w;
  }
  function narrate(r, pn) {
    log.add('R' + r.round + ': ' + pn[r.leader] + ' cup ' + (r.leadCup + 1) + ' = ' + r.leadVal + ', ' + pn[1 - r.leader] + ' cup ' + (r.respCup + 1) + ' = ' + r.respVal + '. ' +
      (r.winner < 0 ? 'Tie.' : pn[r.winner] + ' +1.'));
  }
  function endText(st, pn) {
    const w = pn[st.winner], s = st.score[st.winner] + '–' + st.score[1 - st.winner];
    if (st.endReason === 'unbeatable') return w + ' can no longer be caught (' + s + ').';
    if (st.endReason === 'tiebreak-last') return 'Tied ' + s + '. ' + w + ' won the last scored round and takes the duel.';
    if (st.endReason === 'tiebreak-first') return 'Every round tied. ' + w + ' did not lead first and takes the duel.';
    return w + ' win' + (w === 'You' ? '' : 's') + ' ' + s + '.';
  }

  // ---------- rendering ----------
  function cupResult(st, p) {
    const out = new Array(E.CUPS).fill(null);
    for (const r of st.history) {
      const lc = r.leader === p ? r.leadCup : r.respCup;
      out[lc] = r.winner < 0 ? 'tie' : r.winner === p ? 'win' : 'lose';
    }
    return out;
  }

  function cupEl(i, value, opts) {
    const cls = ['gr-cup', 's' + shadeOf(i)];
    if (opts.used) cls.push('used');
    if (opts.extra) cls.push(opts.extra);
    const cube = value == null
      ? h('div', { class: 'gr-cube ' + (opts.hidden ? 'hidden' : 'empty') }, opts.hidden ? '?' : '·')
      : h('div', { class: 'gr-cube' + (opts.res ? ' ' + opts.res : '') }, String(value));
    return h('button', {
      class: cls.join(' '), type: 'button', disabled: !opts.onclick,
      'aria-label': 'Cup ' + (i + 1) + ', ' + E.SHADE_NAMES[shadeOf(i)] + (value == null ? (opts.hidden ? ', hidden' : ', empty') : ', ' + value),
      onclick: opts.onclick || null,
    }, cube, h('span', { class: 'gr-idx' }, String(i + 1)));
  }

  function rowFor(board, p, clickable, onPick) {
    const st = board.st, res = cupResult(st, p);
    const showAll = p === board.me || board.reveal;
    const row = h('div', { class: 'gr-row' });
    for (let i = 0; i < E.CUPS; i++) {
      const open = st.revealed[p][i];
      const value = open || showAll ? st.arr[p][i] : null;
      const isLead = st.lead && st.lead.player === p && st.lead.cup === i;
      const can = clickable && !open;
      row.appendChild(cupEl(i, value, {
        hidden: !open && !showAll,
        used: open && !isLead,
        res: open ? res[i] : null,
        extra: isLead ? 'lead' : can ? 'can' : null,
        onclick: can ? () => onPick(i) : null,
      }));
    }
    return row;
  }

  function renderDuel(board, msg, clickable, onPick) {
    const st = board.st, pn = board.pn;
    const top = board.me === 0 ? 1 : 0, bottom = board.me === 0 ? 0 : 1;
    let table;
    if (st.lead) table = h('div', { class: 'gr-table' }, h('span', null, pn[st.lead.player] + ' opened'), h('div', { class: 'gr-cube' }, String(st.lead.value)), h('span', null, '— waiting for ' + pn[1 - st.lead.player]));
    else table = h('div', { class: 'gr-table' }, h('span', null, msg));
    fill(ui.area,
      h('div', { class: 'dp-card' },
        h('div', { class: 'gr-label' }, h('span', null, pn[top]), h('span', null, 'Points: ' + st.score[top])),
        rowFor(board, top, false)),
      table,
      h('div', { class: 'dp-card' },
        h('div', { class: 'gr-label' }, h('span', null, board.me === bottom ? 'Your cups' : pn[bottom]), h('span', null, 'Points: ' + st.score[bottom])),
        rowFor(board, bottom, !!clickable, onPick)),
      st.lead && msg ? h('div', { class: 'gr-info' }, msg) : null);
    if (isHost()) pushViews();
  }

  function humanCup(g, board, msg) {
    return new Promise((resolve) => {
      const st = board.st;
      const done = (i) => { if (!alive(g) || st.revealed[board.me][i]) return; keyHandler = null; resolve(i); };
      renderDuel(board, msg, true, done);
      keyHandler = (e) => {
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= 7 && !st.revealed[board.me][n - 1]) { e.preventDefault(); done(n - 1); }
      };
    });
  }

  // ---------- arrangement editor ----------
  function arrange(g, oppName) {
    return new Promise((resolve) => {
      const arr = new Array(E.CUPS).fill(null);
      let sel = 0;
      const nextEmpty = (from) => {
        for (let k = 1; k <= E.CUPS; k++) { const j = (from + k) % E.CUPS; if (arr[j] == null) return j; }
        return from;
      };
      const used = (v) => arr.filter((x) => x === v).length;
      const place = (v) => {
        if (arr[sel] !== v && used(v) >= E.COPIES) { DP.toast('Both ' + v + ' cubes are already used.'); return; }
        arr[sel] = v; sel = nextEmpty(sel); draw();
      };
      const lock = () => {
        const val = E.validate(arr);
        if (!val.ok) { DP.toast(val.complete ? val.errors[0] : 'Fill all 7 cups first.'); return; }
        keyHandler = null; resolve(arr.slice());
      };
      function draw() {
        if (!alive(g)) return;
        const val = E.validate(arr);
        const bad = new Set(val.bad);
        const row = h('div', { class: 'gr-row' });
        for (let i = 0; i < E.CUPS; i++) {
          row.appendChild(cupEl(i, arr[i], { extra: bad.has(i) ? 'bad' : i === sel ? 'sel' : null, onclick: () => { sel = i; draw(); } }));
        }
        const tray = h('div', { class: 'gr-tray' });
        for (let v = 0; v <= 9; v++) {
          const left = E.COPIES - used(v);
          tray.appendChild(h('button', { class: 'dp-btn gr-num', type: 'button', disabled: left <= 0 && arr[sel] !== v, 'aria-label': 'Place ' + v + ' (' + left + ' left)', onclick: () => place(v) },
            h('b', null, String(v)), h('small', null, '×' + left)));
        }
        let info;
        if (val.errors.length) info = h('div', { class: 'gr-info bad' }, val.errors[0]);
        else if (val.ok) info = h('div', { class: 'gr-info good' }, 'Legal arrangement. Lock it in when you are ready.');
        else info = h('div', { class: 'gr-info dp-muted' }, 'Cup ' + (sel + 1) + ' (' + E.SHADE_NAMES[shadeOf(sel)] + ') selected. Tap a number.');
        fill(ui.area,
          h('div', { class: 'dp-card dp-stack' },
            h('div', { class: 'gr-label' }, h('span', null, 'Hide your cubes (vs ' + oppName + ')'),
              h('span', { style: { color: val.sum > E.MAX_SUM ? 'var(--bad)' : 'var(--text)' } }, 'Sum ' + val.sum + '/' + E.MAX_SUM)),
            row, info, tray,
            h('div', { class: 'gr-actions' },
              h('button', { class: 'dp-btn', type: 'button', onclick: () => { const r = E.randomArrangement(); r.forEach((x, i) => { arr[i] = x; }); draw(); } }, '🎲 Random'),
              h('button', { class: 'dp-btn', type: 'button', onclick: () => { arr.fill(null); sel = 0; draw(); } }, 'Clear'),
              h('button', { class: 'dp-btn primary', type: 'button', disabled: !val.ok, onclick: lock }, 'Lock in'))));
      }
      keyHandler = (e) => {
        if (/^[0-9]$/.test(e.key)) { e.preventDefault(); place(+e.key); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); sel = (sel + E.CUPS - 1) % E.CUPS; draw(); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); sel = (sel + 1) % E.CUPS; draw(); }
        else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); arr[sel] = null; draw(); }
        else if (e.key === 'Enter' && !(e.target && e.target.tagName === 'BUTTON')) { e.preventDefault(); lock(); }
      };
      draw();
    });
  }

  // =====================================================================
  // Network play. Seat 0 is the host, then clients in join order, then bots.
  // The host runs the whole tournament; every duel decision is local tap, remote ask or bot.
  // =====================================================================
  const SEATS = 3;

  function pushViews() {
    if (!isHost() || !T) return;
    for (let i = 0; i < SEATS; i++) if (remote(i)) room.push(seatIds[i], 'view', viewFor(i));
  }

  /** Match state as seat-index k (0/1 in the duel, -1 = spectator) may see it. */
  function redact(st, k, reveal) {
    return {
      arr: [0, 1].map((p) => (p === k || reveal ? st.arr[p].slice() : st.arr[p].map((x, i) => (st.revealed[p][i] ? x : null)))),
      revealed: [st.revealed[0].slice(), st.revealed[1].slice()],
      score: st.score.slice(), leader: st.leader, firstLeader: st.firstLeader, round: st.round, phase: st.phase,
      lead: st.lead ? Object.assign({}, st.lead) : null,
      history: st.history.map((r) => Object.assign({}, r)),
      lastScorer: st.lastScorer, winner: st.winner, endReason: st.endReason,
    };
  }

  /** Everything seat i may see: public tournament info, own hidden cubes (if in the duel), opponent's opened cups only. */
  function viewFor(i) {
    const v = {
      names: names.slice(), me: i, wins: T.wins.slice(), duel: T.matches.length + 1,
      pair: T.pair.slice(), sitOut: T.sitOut, champion: T.champion,
      phase: cur ? cur.phase : 'arrange', msg: cur && cur.msg ? cur.msg : '', match: null, opp: null,
    };
    if (cur && cur.seats) {
      const k = cur.seats.indexOf(i);
      if (k >= 0) v.opp = names[cur.seats[1 - k]];
      v.seats = cur.seats.slice();
    }
    if (cur && cur.board) {
      const b = cur.board, k = b.seats.indexOf(i);
      v.match = { seats: b.seats.slice(), pn: b.pn.slice(), reveal: !!b.reveal, me: k, st: redact(b.st, k, b.reveal) };
    }
    return v;
  }

  function netStatus(extra) {
    statusPills([h('span', { class: 'dp-pill good' }, 'You: ' + names[me])].concat(extra || []));
  }
  function scorePill(st, pn) {
    return h('span', { class: 'dp-pill' }, pn[0] + ' ' + st.score[0] + ' – ' + st.score[1] + ' ' + pn[1]);
  }
  function textCard(text) {
    fill(ui.area, h('div', { class: 'dp-card' }, h('div', { class: 'gr-table' }, h('span', null, text))));
  }

  async function netTournament() {
    const g = ++gen;
    mode = 'net'; me = 0; keyHandler = null;
    seatIds = []; names = [];
    const bots = DP.botNames(SEATS);
    for (let i = 0; i < SEATS; i++) {
      const p = room.players[i];
      seatIds.push(p ? p.id : null);
      names.push(p ? p.name : bots.shift());
    }
    T = E.createTournament(names);
    cur = null;
    layout();
    const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); };
    log.add('Tournament: ' + names.join(', ') + '. First to 2 duel wins survives.');
    let last = null;
    while (T.champion < 0) {
      const [a, b] = T.pair;
      log.add('— Duel ' + (T.matches.length + 1) + ': ' + names[a] + ' vs ' + names[b] + ' (' + names[T.sitOut] + ' sits out).');
      const r = await netDuel(g, a, b);
      if (!alive(g)) return;
      last = r.board;
      E.tournamentResult(T, r.winner);
      const stand = names.map((n, i) => n + ' ' + T.wins[i]).join(', ');
      log.add(names[r.winner] + ' wins the duel. Standings: ' + stand + '.');
      if (T.champion < 0) {
        cur = { phase: 'between', board: last, seats: [a, b], msg: names[r.winner] + ' won the duel. Next: ' + names[T.pair[0]] + ' vs ' + names[T.pair[1]] + '.' };
        netStatus();
        renderDuel(last, cur.msg);
        DP.toast(cur.msg);
        await DP.sleep(3500); if (!alive(g)) return;
      }
    }
    cur = { phase: 'over', board: last, seats: last ? last.seats : null, msg: names[T.champion] + ' won 2 duels first and survives.' };
    netStatus();
    if (last) renderDuel(last, cur.msg); else pushViews();
    room.push('*', 'result', { champion: T.champion, wins: T.wins.slice() });
    showNetResult(T.champion);
  }

  /** One duel between seats a and b (any mix of host, remote players and bots). Returns { winner seat, board }. */
  async function netDuel(g, a, b) {
    const seats = [a, b], pn = [names[a], names[b]];
    const k = seats.indexOf(me);
    cur = { phase: 'arrange', seats, board: null, msg: pn[0] + ' and ' + pn[1] + ' are hiding their cubes…' };
    netStatus([h('span', { class: 'dp-pill' }, pn[0] + ' vs ' + pn[1])]);
    if (k < 0) textCard(cur.msg);
    pushViews();
    const arrs = await Promise.all(seats.map(async (seat, j) => {
      const bot = () => E.botArrangement({ noise: 0.05 });
      if (seat === me) {
        const arr = await arrange(g, pn[1 - j]);
        if (alive(g)) textCard('Locked in ' + arr.join(' ') + '. Waiting for ' + pn[1 - j] + '…');
        return arr;
      }
      if (remote(seat)) {
        const ans = await room.ask(seatIds[seat], 'arrange', viewFor(seat), { fallback: bot });
        return Array.isArray(ans) && E.isLegal(ans) ? ans.slice() : bot();
      }
      await DP.sleep(600);
      return bot();
    }));
    if (!alive(g)) return { winner: a, board: null };
    const st = E.createMatch(arrs[0], arrs[1], Math.random() < 0.5 ? 0 : 1);
    const board = { st, pn, seats, reveal: false, me: k };
    cur = { phase: 'duel', seats, board, msg: '' };
    log.add('Both players have hidden their cubes. Coin flip: ' + pn[st.leader] + ' leads first.');
    let msg = pn[st.leader] + ' leads.';
    while (st.phase !== 'over') {
      const p = E.toAct(st), seat = seats[p];
      netStatus([scorePill(st, pn), h('span', { class: 'dp-pill' }, 'Round ' + Math.min(7, st.round) + '/7')]);
      cur.msg = st.phase === 'lead' ? msg : pn[p] + ' is choosing a cup to answer ' + st.lead.value + '…';
      const bot = () => E.botChooseCup(st, p, BOT);
      let c;
      if (seat === me) {
        c = await humanCup(g, board, st.phase === 'lead' ? msg + ' Open a cup.' : pn[1 - p] + ' opened ' + st.lead.value + '. Answer with one of your cups.');
      } else {
        renderDuel(board, cur.msg);
        if (remote(seat)) {
          const ans = await room.ask(seatIds[seat], 'cup', viewFor(seat), { fallback: bot });
          c = Number.isInteger(ans) && ans >= 0 && ans < E.CUPS && !st.revealed[p][ans] ? ans : bot();
        } else {
          await DP.sleep(st.phase === 'lead' ? 800 : 900);
          if (!alive(g)) break;
          c = bot();
        }
      }
      if (!alive(g)) return { winner: a, board };
      const res = E.play(st, p, c);
      if (res) {
        narrate(res, pn);
        msg = roundText(res, pn) + (st.phase === 'over' ? '' : ' ' + pn[st.leader] + ' leads.');
        cur.msg = msg;
        renderDuel(board, msg);
        await DP.sleep(900); if (!alive(g)) return { winner: a, board };
      } else {
        log.add(pn[p] + ' leads with cup ' + (c + 1) + ' (' + E.SHADE_NAMES[shadeOf(c)] + '): ' + st.arr[p][c] + '.');
      }
    }
    if (!alive(g)) return { winner: a, board };
    board.reveal = true;
    const t = endText(st, pn);
    cur.phase = 'duel'; cur.msg = t;
    netStatus([scorePill(st, pn)]);
    renderDuel(board, t);
    log.add(t + ' Hidden cubes: ' + pn[0] + ' ' + st.arr[0].join(' ') + ', ' + pn[1] + ' ' + st.arr[1].join(' ') + '.');
    await DP.sleep(1400);
    return { winner: seats[st.winner], board };
  }

  function showNetResult(champion) {
    const win = champion === me;
    DP.showResult({ win, title: win ? 'You survived' : 'Eliminated',
      text: win ? 'You won 2 duels first and survive the prison match.' : names[champion] + ' won 2 duels first. You are eliminated.',
      onAgain: netAgain });
  }
  function netAgain() {
    if (room.role === 'host') netTournament();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    let last = null, asking = null;
    layout();
    DPNet.waiting(ui.area, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => {
      last = v; names = v.names; me = v.me;
      T = { wins: v.wins, matches: { length: v.duel - 1 } };
    };
    const boardOf = (v) => {
      const m = v.match;
      return { st: m.st, pn: m.pn, seats: m.seats, reveal: m.reveal, me: m.me };
    };
    const draw = () => {
      if (!last || asking) return;
      const v = last;
      const extra = [];
      if (v.seats && (v.phase === 'arrange' || v.phase === 'duel')) extra.push(h('span', { class: 'dp-pill' }, v.seats.indexOf(me) < 0 ? 'Watching: ' + names[v.seats[0]] + ' vs ' + names[v.seats[1]] : 'vs ' + v.opp));
      if (v.match && v.phase === 'duel') extra.push(scorePill(v.match.st, v.match.pn));
      netStatus(extra);
      if (v.phase === 'arrange' || !v.match) textCard(v.msg || 'Waiting for the next duel…');
      else renderDuel(boardOf(v), v.msg);
    };
    room.on('view', (v) => { apply(v); draw(); });
    room.on('log', (m) => log.add(m));
    room.on('result', (r) => { if (last) { last.wins = r.wins; apply(last); } showNetResult(r.champion); });
    room.on('cancel', () => { gen++; keyHandler = null; asking = null; draw(); });
    room.onAsk('arrange', async (v) => {
      apply(v); asking = 'arrange'; gen++;
      netStatus([h('span', { class: 'dp-pill' }, 'vs ' + v.opp)]);
      try { return await arrange(gen, v.opp); } finally { asking = null; draw(); }
    });
    room.onAsk('cup', async (v) => {
      apply(v); asking = 'cup'; gen++;
      const b = boardOf(v), st = b.st, k = b.me;
      netStatus([h('span', { class: 'dp-pill' }, 'vs ' + v.opp), scorePill(st, b.pn), h('span', { class: 'dp-pill' }, 'Round ' + Math.min(7, st.round) + '/7')]);
      const prompt = st.phase === 'lead' ? (v.msg ? v.msg + ' ' : '') + 'Your lead: open a cup.' : b.pn[1 - k] + ' opened ' + st.lead.value + '. Answer with one of your cups.';
      try { return await humanCup(gen, b, prompt); } finally { asking = null; draw(); }
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-gradation', min: 2, max: SEATS });
    if (!r) return start();
    room = r;
    if (room.role === 'host') netTournament(); else netClient();
  })();
})();

