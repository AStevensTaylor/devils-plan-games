(function () {
  'use strict';
  const { h } = DP;
  const E = window.FourRowEngine;

  const RULES = `
<p><b>Goal:</b> you are one of three <b>contestants</b> secretly sharing a 5×5 board with an unknown fourth player, the <b>Outsider</b>. Stop the Outsider from making three in a row, score your own lines, and work out which colour the Outsider is. After 3 rounds, the <b>two contestants with the most pieces advance</b>. You win if you are one of them.</p>
<h3>Setup</h3>
<ul>
<li>Each contestant starts with ${E.START_PIECES} pieces. The Outsider has no pieces and is not ranked.</li>
<li>Each round, the four colours (${E.COLOR_SYMBOLS[0]} Red, ${E.COLOR_SYMBOLS[1]} Blue, ${E.COLOR_SYMBOLS[2]} Green, ${E.COLOR_SYMBOLS[3]} Yellow) are dealt out in secret. You only know your own colour. The other two contestants and the Outsider could be any of the other three.</li>
<li><b>The pact:</b> before the round, the three contestants agree on a secret opening signal, for example "first stone on a long diagonal". Cells covered by the pact show a small dot. The Outsider is never told the pact.</li>
</ul>
<h3>Turns</h3>
<ul>
<li>Colours play in order: Red, Blue, Green, Yellow, then repeat. Each turn, place one stone on any empty cell.</li>
<li>A contestant's <b>first stone</b> of the round must follow the pact (if a pact cell is still empty). When you open, the legal cells are outlined in gold.</li>
<li>Any colour whose first stone breaks the pact while a pact cell was free must be the Outsider. If the Outsider happens to land on a pact cell by luck, you will have to read the play instead.</li>
</ul>
<h3>Scoring</h3>
<ul>
<li><b>Contestant lines:</b> each new three-in-a-row segment (row, column or diagonal; on 5×5, four in a row counts as two segments) earns its maker +${E.LINE_GAIN} piece. Lines are tallied by colour during the round and paid out at the reveal. The round carries on.</li>
<li><b>Breach:</b> if the Outsider completes any three in a row, the round ends at once and every contestant loses ${E.BREACH_LOSS} pieces.</li>
<li>Otherwise the round ends when the board is full. Each contestant then secretly <b>accuses</b> one colour: right is +${E.ACCUSE_RIGHT}, wrong is ${E.ACCUSE_WRONG}. Nobody accuses after a breach, because the Outsider has given itself away.</li>
<li>After each round, every colour is revealed and pieces are paid out.</li>
</ul>
<h3>End</h3>
<ul><li>After ${E.ROUNDS} rounds, the top two contestants by pieces advance. Ties are broken by the number of correct accusations. If still tied, everyone tied at the cut advances.</li></ul>
<h3>House rules</h3>
<p>The show only says that colours were assigned in secret, that an unknown fourth player was in the game, and that contestants used pre-agreed starting positions to recognise each other. These parts were invented for this version: the 5×5 board, the pact list, scoring for each line, the breach penalty, accusations, three rounds, and the tiebreaks.</p>
<h3>Tips</h3>
<ul><li>Contestants have no reason to block each other's lines except jealousy, so a colour that keeps blocking <i>you</i> is suspicious. Tap a colour chip to keep notes (? → ally → outsider). The arrow keys move between cells on desktop.</li></ul>`;

  const app = DP.mount({ id: 's1-four-player-three-in-a-row', rules: RULES });

  let gen = 0;               // bumps on restart to cancel async loops
  let st, names, notes, logger, els, humanResolve = null, lastCell = -1, focusCell = 12;
  // Network play. mode 'local' = the original single-device game.
  let mode = 'local';
  let room = null;           // DPNet room when mode === 'net'
  let seatIds = [];          // net host: DPNet player id per contestant seat ('host' = this device)
  let me = 0;                // player id (seat) of the person looking at this screen
  let accuseResolve = null;  // net client: pending accusation answer
  const isClient = () => mode === 'net' && room && room.role === 'client';
  const isNetHost = () => mode === 'net' && room && room.role === 'host';
  const remote = (pid) => isNetHost() && seatIds[pid] != null && seatIds[pid] !== 'host';
  const NOTE_LABEL = ['?', 'ally', 'outsider'];
  const cname = (c) => E.COLOR_SYMBOLS[c] + ' ' + E.COLOR_NAMES[c];
  const cellName = (i) => { const [r, c] = E.rc(i); return 'ABCDE'[c] + (r + 1); };

  function start() {
    gen++;
    humanResolve = null;
    DP.clear(app.main);
    const bots = DP.botNames(3);
    names = ['You', bots[0], bots[1], 'Guest ' + bots[2]];
    st = E.newMatch({ names });
    build();
    run(gen);
  }

  /** Net host: humans fill contestant seats 0..2 in join order, the rest are bots; the Outsider is always a bot. */
  function startNet() {
    gen++;
    humanResolve = null;
    mode = 'net';
    me = 0;
    DP.clear(app.main);
    seatIds = room.players.slice(0, 3).map((p) => p.id);
    const bots = DP.botNames(4).filter((b) => !room.players.some((p) => p.name === b));
    names = [0, 1, 2].map((i) => (room.players[i] ? room.players[i].name : bots.shift()));
    names.push('Guest ' + bots.shift());
    st = E.newMatch({ names });
    st.players.forEach((p, i) => { p.human = i < seatIds.length; });
    build();
    run(gen);
  }

  function build() {
    const wrap = h('div', { class: 'fr-wrap' });
    els = {};
    els.status = h('div', { class: 'dp-status' });
    els.pact = h('div', { class: 'dp-card fr-pact' });
    els.action = h('div', { class: 'fr-action' });
    els.chips = h('div', { class: 'fr-chips' });
    els.board = h('div', { class: 'dp-board fr-board', role: 'grid', 'aria-label': 'Board' });
    els.cells = [];
    for (let i = 0; i < E.CELLS; i++) {
      const b = h('button', { class: 'dp-cell fr-cell', 'aria-label': cellName(i), onclick: () => onCell(i), onkeydown: (e) => onKey(e, i) });
      els.cells.push(b); els.board.appendChild(b);
    }
    els.scores = h('div', { class: 'fr-scores' });
    logger = DP.log();
    wrap.append(els.status, els.pact, els.action, els.chips, els.board, els.scores, logger.el);
    app.main.appendChild(wrap);
  }

  function onKey(e, i) {
    const [r, c] = E.rc(i);
    const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    const nr = Math.max(0, Math.min(4, r + d[0])), nc = Math.max(0, Math.min(4, c + d[1]));
    focusCell = E.idx(nr, nc);
    els.cells[focusCell].focus();
  }

  /** Legal cells for whoever is to move. A client only knows its own legal cells (sent by the host). */
  const legalNow = () => (isClient() ? (st.legal || []) : E.legalMoves(st, st.turn));
  const myColor = () => (isClient() ? st.myColor : st.colorOf[me]);

  function onCell(i) {
    if (!humanResolve) return;
    const legal = legalNow();
    if (!legal.includes(i)) {
      DP.toast(st.board[i] !== -1 ? 'That cell is taken.' : 'Your first stone must follow the pact (gold cells).');
      return;
    }
    const r = humanResolve; humanResolve = null; r(i);
  }

  function render() {
    if (!st) return;
    const mc = myColor();
    const mine = st.players[me];
    DP.clear(els.status).append(
      h('span', { class: 'dp-pill' }, 'Round ' + st.round + '/' + st.rounds),
      h('span', { class: 'dp-pill' }, mode === 'net' ? 'You (' + names[me] + '): ' : 'You: ', h('span', { class: 'fr-c' + mc }, cname(mc))),
      h('span', { class: 'dp-pill accent' }, mine.pieces + ' pieces'),
      h('span', { class: 'dp-pill' + (st.roundOver ? '' : st.turn === mc ? ' good' : '') },
        st.roundOver ? 'Round over' : (st.turn === mc ? 'Your turn' : cname(st.turn) + ' to move')));
    DP.clear(els.pact).append(h('b', null, 'Pact: '), 'contestants open ' + st.pact.text + '. ',
      h('span', { class: 'dp-muted dp-small' }, 'Pact cells show a dot.'));
    DP.clear(els.action);
    if (accuseResolve) {
      const opts = [0, 1, 2, 3].filter((c) => c !== mc);
      els.action.append(h('div', { class: 'dp-card' },
        h('p', null, h('b', null, 'Accuse the Outsider. '), 'The board is full. Right: +' + E.ACCUSE_RIGHT + ', wrong: ' + E.ACCUSE_WRONG + '.'),
        h('div', { class: 'fr-accuse' }, ...opts.map((c) => h('button', {
          class: 'dp-btn', onclick: () => { const r = accuseResolve; accuseResolve = null; render(); if (r) r(c); },
        }, h('b', { class: 'fr-c' + c }, cname(c)))))));
    }
    DP.clear(els.chips);
    for (let c = 0; c < 4; c++) {
      const isMe = c === mc;
      const label = isMe ? 'you' : NOTE_LABEL[notes[c]];
      els.chips.appendChild(h('button', {
        class: 'dp-btn small fr-chip' + (st.turn === c && !st.roundOver ? ' turn' : '') + (isMe ? ' me' : ''),
        'aria-label': cname(c) + ' note: ' + label,
        onclick: isMe ? null : () => { notes[c] = (notes[c] + 1) % 3; render(); },
      }, h('b', { class: 'fr-c' + c }, cname(c)), h('span', { class: 'dp-muted' }, label + ' · ' + st.lines[c] + ' line' + (st.lines[c] === 1 ? '' : 's'))));
    }
    const legal = humanResolve ? new Set(legalNow()) : new Set();
    const restricted = humanResolve && legal.size < E.emptyCells(st).length;
    for (let i = 0; i < E.CELLS; i++) {
      const b = els.cells[i], v = st.board[i];
      b.className = 'dp-cell fr-cell' + (st.pact.cells.includes(i) ? ' pact' : '') + (v >= 0 ? ' fr-c' + v : '') +
        (restricted && legal.has(i) ? ' legal' : '') + (i === lastCell ? ' last' : '');
      b.textContent = v >= 0 ? E.COLOR_SYMBOLS[v] : '';
      b.setAttribute('aria-label', cellName(i) + (v >= 0 ? ' ' + E.COLOR_NAMES[v] : ' empty'));
      b.disabled = !humanResolve || v >= 0;
    }
    DP.clear(els.scores).append(...st.players.filter((p) => !p.outsider).map((p, i) =>
      h('span', { class: 'dp-pill' }, p.name + (mode === 'net' && i === me ? ' (you)' : '') + ': ' + p.pieces)), h('span', { class: 'dp-pill' }, '+ 1 unknown Outsider'));
    if (isNetHost()) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  /**
   * What contestant `pid` may see: the public board, the pact (all contestants know it), public line tallies,
   * names and pieces, and only their OWN colour. Never colorOf/playerOfColor of others, the RNG, bot traits or
   * the move list's hidden mapping.
   */
  function viewFor(pid) {
    const color = st.colorOf[pid];
    return {
      me: pid, names: names.slice(), round: st.round, rounds: st.rounds,
      board: st.board.slice(), turn: st.turn, roundOver: !!st.roundOver,
      pact: { text: st.pact.text, cells: st.pact.cells.slice() },
      lines: st.lines.slice(), lastCell,
      players: st.players.map((p) => ({ name: p.name, pieces: p.outsider ? 0 : p.pieces, outsider: !!p.outsider })),
      myColor: color,
      legal: !st.roundOver && st.turn === color ? E.legalMoves(st, color) : [],
    };
  }

  /** Log a line that may mention "you": fn(seat) returns the text for that seat. Remote seats get their own version. */
  function say(fn) {
    logger.add(fn(me));
    if (isNetHost()) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'log', fn(i)); });
  }

  async function run(g) {
    say((s) => 'Contestants: ' + [0, 1, 2].map((i) => (i === s ? 'You' : names[i])).join(', ') + '. One unknown Outsider is also playing.');
    while (!st.over) {
      E.startRound(st);
      notes = [0, 0, 0, 0];
      lastCell = -1;
      say((s) => '— Round ' + st.round + ' — You are ' + cname(st.colorOf[s]) + '. Pact: open ' + st.pact.text + '.');
      render();
      if (isNetHost()) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'round', { round: st.round, color: st.colorOf[i], pact: st.pact.text }); });
      await DP.modal({ title: 'Round ' + st.round, html: '<p>You are <b>' + DP.esc(cname(st.colorOf[me])) + '</b>. The other colours have been dealt in secret.</p><p><b>Pact:</b> contestants place their first stone ' + DP.esc(st.pact.text) + '.</p>', buttons: [{ label: 'Start', value: true, primary: true }] });
      if (g !== gen) return;
      while (!st.roundOver) {
        const color = st.turn;
        const pid = st.playerOfColor[color];
        let cell;
        if (pid === me) {
          cell = await new Promise((res) => { humanResolve = res; render(); const t = els.cells[E.legalMoves(st, color).includes(focusCell) ? focusCell : E.legalMoves(st, color)[0]]; if (t && !matchMedia('(pointer: coarse)').matches) t.focus(); });
          if (g !== gen) return;
        } else if (remote(pid)) {
          render();
          cell = await room.ask(seatIds[pid], 'move', viewFor(pid), { fallback: () => E.botMove(st, color) });
          if (g !== gen) return;
          if (!E.legalMoves(st, color).includes(cell)) cell = E.botMove(st, color);
        } else {
          render();
          await DP.sleep(550);
          if (g !== gen) return;
          cell = E.botMove(st, color);
        }
        const ev = E.place(st, cell);
        lastCell = cell;
        narrate(ev);
        render();
        if (ev.breach) await DP.sleep(400);
      }
      if (g !== gen) return;
      await endRound(g);
      if (g !== gen) return;
    }
    finish();
  }

  function narrate(ev) {
    say((s) => {
      const who = ev.color === st.colorOf[s] ? 'You (' + cname(ev.color) + ')' : cname(ev.color);
      let msg = who + ' → ' + cellName(ev.cell);
      if (ev.first && ev.pactAvail && !ev.pactOk) msg += ' ⚠ broke the pact!';
      else if (ev.first) msg += ' (opening follows the pact)';
      if (ev.blocked.length) msg += ' · blocked ' + ev.blocked.map((c) => c === st.colorOf[s] ? 'you' : cname(c)).join(', ');
      if (ev.lines) msg += ' · made ' + ev.lines + ' line' + (ev.lines > 1 ? 's' : '') + '!';
      if (ev.breach) msg += ' 💥 BREACH: the Outsider made three in a row!';
      return msg;
    });
  }

  async function endRound(g) {
    const acc = {};
    if (!st.breach) {
      // Accusations are secret and simultaneous: every human is asked at once, nothing is revealed until all answer.
      const asks = [];
      const valid = (pid, c) => Number.isInteger(c) && c >= 0 && c < 4 && c !== st.colorOf[pid];
      for (const p of st.players) {
        if (p.outsider) continue;
        if (p.id === me) {
          const mc = st.colorOf[me];
          const opts = [0, 1, 2, 3].filter((c) => c !== mc);
          const labels = opts.map(cname);
          asks.push(DP.choose('Accuse the Outsider', labels, '<p>The board is full. Which colour was the Outsider? Right: +' + E.ACCUSE_RIGHT + ', wrong: ' + E.ACCUSE_WRONG + '.</p>')
            .then((pick) => { acc[me] = opts[labels.indexOf(pick)]; }));
        } else if (remote(p.id)) {
          const pid = p.id;
          asks.push(room.ask(seatIds[pid], 'accuse', viewFor(pid), { fallback: () => E.botAccuse(st, pid) })
            .then((c) => { acc[pid] = valid(pid, c) ? c : E.botAccuse(st, pid); }));
        }
      }
      if (isNetHost() && asks.length > 1) DP.toast('Waiting for every contestant to accuse…');
      await Promise.all(asks);
      if (g !== gen) return;
      for (const p of st.players) if (!p.outsider && acc[p.id] == null) acc[p.id] = E.botAccuse(st, p.id);
    }
    const sum = E.scoreRound(st, acc);
    render();
    const outName = st.players[sum.outPid].name;
    say(() => 'Reveal: ' + cname(sum.outColor) + ' was the Outsider (' + outName + ').');
    let html = sum.breach
      ? '<p><b>Breach!</b> The Outsider (' + DP.esc(cname(sum.outColor)) + ', ' + DP.esc(outName) + ') made three in a row. Every contestant loses ' + E.BREACH_LOSS + '.</p>'
      : '<p>The Outsider was <b>' + DP.esc(cname(sum.outColor)) + '</b> (' + DP.esc(outName) + '). The board filled with no Outsider line.</p>';
    html += '<div style="overflow-x:auto"><table class="fr-table"><tr><th>Player</th><th>Colour</th><th>Lines</th>' + (sum.breach ? '<th>Breach</th>' : '<th>Accused</th>') + '<th>Δ</th><th>Total</th></tr>';
    for (const r of sum.rows) {
      html += '<tr><td>' + DP.esc(r.name) + '</td><td class="fr-c' + r.color + '">' + E.COLOR_SYMBOLS[r.color] + '</td><td>+' + r.lineGain + '</td><td>' +
        (sum.breach ? r.breachLoss : '<span class="fr-c' + r.acc + '">' + E.COLOR_SYMBOLS[r.acc] + '</span> (' + (r.accDelta > 0 ? '+' : '') + r.accDelta + ')') +
        '</td><td>' + (r.delta > 0 ? '+' : '') + r.delta + '</td><td>' + r.pieces + '</td></tr>';
      say(() => r.name + ' (' + cname(r.color) + '): ' + (r.delta >= 0 ? '+' : '') + r.delta + ' → ' + r.pieces + ' pieces');
    }
    html += '</table></div>';
    if (isNetHost()) room.push('*', 'reveal', { title: 'Round ' + sum.round + ' reveal', html, over: !!st.over });
    await DP.modal({ title: 'Round ' + sum.round + ' reveal', html, dismissable: false, buttons: [{ label: st.over ? 'Final results' : 'Next round', value: true, primary: true }] });
  }

  function finish() {
    const s = E.standings(st);
    if (mode === 'net') {
      const rows = s.map((p) => ({ id: p.id, name: p.name, pieces: p.pieces, advance: !!p.advance }));
      room.push('*', 'result', { rows });
      return showNetResult(rows);
    }
    const me = s.find((p) => p.id === 0);
    const lines = s.map((p, i) => (i + 1) + '. ' + DP.esc(p.name) + ' — ' + p.pieces + ' pieces' + (p.advance ? ' (advances)' : '')).join('<br>');
    DP.showResult({
      win: me.advance,
      title: me.advance ? 'You advance!' : 'Eliminated',
      html: '<p>' + (me.advance ? 'You finished in the top two and advance to the final.' : 'You finished last among the contestants.') + '</p><p>' + lines + '</p>',
      onAgain: start,
    });
  }

  // ---------- Network play ----------
  function showNetResult(rows) {
    const rank = rows.findIndex((r) => r.id === me);
    const mine = rows[rank];
    const win = !!(mine && mine.advance);
    const lines = rows.map((p, i) => (i + 1) + '. ' + DP.esc(p.name) + (p.id === me ? ' (you)' : '') + ' — ' + p.pieces + ' pieces' + (p.advance ? ' (advances)' : '')).join('<br>');
    DP.showResult({
      win,
      title: win ? 'You advance!' : 'Eliminated',
      html: '<p>' + (win ? 'You finished #' + (rank + 1) + ' and advance to the final.' : 'You finished #' + (rank + 1) + ' of ' + rows.length + ' contestants.') + '</p><p>' + lines + '</p>',
      onAgain: netAgain,
    });
  }
  function netAgain() {
    if (room.role === 'host') startNet();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // A client never blocks on its info modals; a newer one replaces any older one still open.
  function clientModal(opts) {
    document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
    DP.modal(opts);
  }

  function netClient() {
    mode = 'net';
    st = null;
    DP.clear(app.main);
    build();
    notes = [0, 0, 0, 0];
    DPNet.waiting(els.status, 'Connected. Waiting for ' + room.hostName + ' to start…');
    let lastRound = -1;
    const apply = (v) => {
      if (v.round !== lastRound) { notes = [0, 0, 0, 0]; lastRound = v.round; }
      st = v; me = v.me; names = v.names; lastCell = v.lastCell;
    };
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (m) => logger.add(m));
    room.on('round', (r) => {
      notes = [0, 0, 0, 0];
      clientModal({ title: 'Round ' + r.round, html: '<p>You are <b>' + DP.esc(cname(r.color)) + '</b>. The other colours have been dealt in secret.</p><p><b>Pact:</b> contestants place their first stone ' + DP.esc(r.pact) + '.</p>', buttons: [{ label: 'OK', value: true, primary: true }] });
    });
    room.on('reveal', (r) => clientModal({ title: r.title, html: r.html + (r.over ? '' : '<p class="dp-muted">Waiting for the host to start the next round…</p>'), buttons: [{ label: 'OK', value: true, primary: true }] }));
    room.on('result', (r) => {
      document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
      humanResolve = null; accuseResolve = null;
      showNetResult(r.rows);
    });
    room.on('cancel', () => { humanResolve = null; accuseResolve = null; render(); });
    room.onAsk('move', (v) => { apply(v); return new Promise((res) => { humanResolve = res; render(); }); });
    room.onAsk('accuse', (v) => { apply(v); return new Promise((res) => { accuseResolve = res; render(); }); });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-four-player-three-in-a-row', min: 2, max: 3 });
    if (!r) return start();
    room = r;
    room.onPeer && room.role === 'host' && room.onPeer((e) => DP.toast(e.name + (e.type === 'leave' ? ' disconnected. A bot covers their turns.' : ' reconnected.')));
    if (room.role === 'host') startNet(); else netClient();
  })();
})();
