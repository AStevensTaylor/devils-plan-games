(function () {
  'use strict';
  const { h } = DP;
  const E = window.MorrisEngine;

  const RULES = `
<p><b>Goal:</b> reduce your opponent to <b>two pieces</b>, or leave them with <b>no legal move</b>. This is the classic board game played as the first game of the Season 1 final.</p>
<h3>Setup</h3>
<ul>
  <li>The board has 24 points on three nested squares joined at the midpoints.</li>
  <li>Each player has <b>9 pieces</b> in hand, Red and Blue. The board starts empty.</li>
  <li>In vs-AI mode you are <b>Red</b>. You choose who moves first.</li>
</ul>
<h3>Turn structure</h3>
<ol>
  <li><b>Placing:</b> while you have pieces in hand, each turn you place one on any empty point.</li>
  <li><b>Moving:</b> once your hand is empty, each turn you slide one of your pieces along a line to an <b>adjacent empty point</b>. Tap a piece, then tap a gold target. Tap the piece again (or press Esc) to change your mind.</li>
  <li><b>Flying:</b> when you are down to exactly <b>3 pieces</b>, you may move any of them to <b>any</b> empty point.</li>
</ol>
<h3>Mills and captures</h3>
<ul>
  <li>Get three of your pieces in a straight line along a board line (a <b>mill</b>) and you immediately remove one opposing piece. Removable pieces are circled in red.</li>
  <li>You may not take a piece that is part of a mill unless every opposing piece is in a mill.</li>
  <li>Moving a piece out of a mill and back in later forms a new mill and captures again.</li>
  <li>A move that forms two mills at once still captures only one piece.</li>
</ul>
<h3>End of the game</h3>
<ul>
  <li>You <b>lose</b> if, after placing is over, you have fewer than 3 pieces, or if it is your turn and none of your pieces can move.</li>
  <li><b>House rule: draws.</b> The game is a draw if the same position (same pieces, same player to move) appears a <b>third time</b>, or if <b>50 turns in a row</b> (25 each) pass in the moving phase without a mill. As a safety net, the game is also drawn after 400 total turns.</li>
</ul>
<h3>House rules for this version</h3>
<ul>
  <li><b>Modes:</b> play against an AI opponent (Easy, Normal or Hard) or pass-and-play with a friend on one device.</li>
  <li><b>Online:</b> the host plays Red and the guest plays Blue, each on their own device. The first move alternates between games. If a player drops for more than 20 seconds, a Normal AI moves for them. There is no Undo online.</li>
  <li><b>Undo:</b> against the AI, Undo takes back your last move and the AI's reply. In pass-and-play it takes back one turn.</li>
  <li>The show played this as one game of a first-to-two-wins final series. Here it is a single standalone game.</li>
</ul>
<h3>Controls</h3>
<p>Tap or click points. On a keyboard, Tab or the arrow keys move between points, Enter or Space selects, and Esc cancels.</p>`;

  const app = DP.mount({ id: 's1-nine-mens-morris', rules: RULES });

  const cfg = { mode: 'ai', level: 'normal', first: 'you' };
  let G = null;        // current game context
  let gen = 0;         // increments on restart so stale async bot loops stop

  // ---------- Network play (DPNet) ----------
  // Host is Red (1), the joining player is Blue (2). Morris has no hidden information,
  // but views still carry only the public position (no repetition table / history).
  let room = null;     // DPNet room, or null for local play
  let netRound = 0;    // host: games played in this room (first move alternates)

  // ---------- Setup ----------
  function setup() {
    gen++;
    DP.clear(app.main);
    const group = (label, key, opts) => {
      const row = h('div', { class: 'dp-row' });
      const draw = () => {
        DP.clear(row);
        opts.forEach(([val, text]) => row.appendChild(h('button', {
          class: 'dp-btn', 'aria-pressed': String(cfg[key] === val),
          onclick: () => { cfg[key] = val; drawAll(); },
        }, text)));
      };
      draws.push(draw);
      return [h('h3', null, label), row];
    };
    const draws = [];
    const aiOnly = h('div', null,
      group('AI strength', 'level', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]),
      group('First move', 'first', [['you', 'You'], ['bot', 'AI'], ['random', 'Random']]));
    const drawAll = () => { draws.forEach((d) => d()); aiOnly.classList.toggle('dp-hidden', cfg.mode !== 'ai'); };
    const card = h('div', { class: 'dp-card nmm-setup dp-stack' },
      h('p', { class: 'dp-muted', style: { margin: 0 } }, 'Nine pieces each. Make mills of three to capture. Reduce your opponent to two pieces or leave them unable to move.'),
      h('div', null, group('Mode', 'mode', [['ai', 'vs AI'], ['pp', 'Pass-and-play']])),
      aiOnly,
      h('button', { class: 'dp-btn primary block', onclick: start }, 'Start game'));
    drawAll();
    app.main.appendChild(h('div', { class: 'nmm-wrap' }, card));
  }

  // ---------- Game ----------
  function start() {
    gen++;
    const vsAI = cfg.mode === 'ai';
    const bot = DP.botNames(1)[0];
    let first = 1;
    if (vsAI) first = cfg.first === 'bot' ? 2 : cfg.first === 'random' ? DP.randInt(1, 2) : 1;
    G = {
      vsAI, level: cfg.level, my: gen,
      names: vsAI ? [null, 'You', bot] : [null, 'Red', 'Blue'],
      human: vsAI ? { 1: true, 2: false } : { 1: true, 2: true },
      s: E.newGame(first),
      history: [],
      sel: -1, pending: null, last: null, busy: false, preview: null, focus: -1,
    };
    buildLayout();
    G.log.add(vsAI ? `New game vs ${bot} (${cfg.level}). ${G.names[first]} ${first === 1 ? 'move' : 'moves'} first.` : `Pass-and-play. Red moves first.`);
    render();
    next();
  }

  function buildLayout() {
    DP.clear(app.main);
    G.status = h('div', { class: 'dp-status' });
    G.hands = h('div', { class: 'nmm-hands' });
    G.hint = h('div', { class: 'nmm-hint' });
    G.boardHost = h('div');
    G.undoBtn = h('button', { class: 'dp-btn' + (G.net ? ' dp-hidden' : ''), onclick: undo }, 'Undo');
    G.resignBtn = h('button', { class: 'dp-btn', onclick: resign }, G.vsAI || G.net ? 'Resign' : 'End game');
    const actions = h('div', { class: 'dp-row' }, G.undoBtn, G.resignBtn,
      G.net ? '' : h('button', { class: 'dp-btn ghost', onclick: setup }, 'New game'));
    const wrap = h('div', { class: 'nmm-wrap' }, G.status, G.hands, G.boardHost, G.hint, actions);
    app.main.appendChild(wrap);
    G.log = DP.log(wrap);
    if (G.net && !G.client) { const add = G.log.add; G.log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  // Host: start a networked game. Seat 1 (Red) = host, seat 2 (Blue) = first client.
  function newNetGame() {
    gen++;
    room.cancelAsks();
    netRound++;
    const first = netRound === 1 ? DP.randInt(1, 2) : (netRound % 2 ? 1 : 2);
    const names = room.players.map((p) => p.name);
    G = {
      net: true, client: false, me: 1, vsAI: false, level: 'normal', my: gen,
      names: [null, names[0] || 'Red', names[1] || 'Blue'],
      seatIds: [null, 'host', room.players[1] ? room.players[1].id : null],
      human: { 1: true, 2: false },
      s: E.newGame(first),
      history: [],
      sel: -1, pending: null, last: null, busy: false, preview: null, focus: -1,
    };
    buildLayout();
    G.log.add(`Online game: 🔴 ${G.names[1]} vs 🔵 ${G.names[2]}. ${G.names[first]} moves first.`);
    render();
    next();
  }

  /** Public snapshot for one seat: the position only (no repetition table, no history). */
  function viewFor(seat) {
    const s = G.s;
    return {
      s: { board: s.board.slice(), hand: s.hand.slice(), count: s.count.slice(), turn: s.turn, ply: s.ply, quiet: s.quiet, over: s.over, winner: s.winner, reason: s.reason },
      names: G.names.slice(), me: seat,
      last: G.last ? { from: G.last.from, to: G.last.to, remove: G.last.remove } : null,
    };
  }
  const remoteSeat = (pl) => G && G.net && !G.client && G.seatIds[pl] && G.seatIds[pl] !== 'host';

  // Remote seat's turn: ask its device; if it drops, the Normal bot plays for it.
  async function remoteTurn(pl) {
    const my = G.my, s = G.s;
    G.busy = true; render();
    const bot = () => E.botMove(s, 'normal');
    const ans = await room.ask(G.seatIds[pl], 'move', viewFor(pl), { fallback: bot });
    if (my !== G.my || gen !== my || G.s !== s) return;
    const legal = E.legalMoves(s);
    let m = ans && legal.find((x) => E.sameMove(x, ans));
    if (!m) m = bot();
    G.busy = false;
    commit(m);
  }

  // ---------- Network client: render the host's views and answer its asks ----------
  function netClient() {
    DP.clear(app.main);
    const wait = h('div', { class: 'nmm-wrap' }, h('div', { class: 'dp-card' }));
    app.main.appendChild(wait);
    DPNet.waiting(wait.firstChild, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => {
      if (!G || !G.client) {
        G = { net: true, client: true, vsAI: false, my: gen, history: [], human: {}, sel: -1, pending: null, last: null, busy: false, preview: null, focus: -1, answer: null };
        G.names = v.names; G.me = v.me; G.s = v.s; G.human = { [v.me]: true };
        buildLayout();
      }
      if (G.s.ply !== v.s.ply || G.s.over !== v.s.over || v.s.ply === 0) { G.sel = -1; G.pending = null; }
      G.s = v.s; G.names = v.names; G.me = v.me; G.human = { [v.me]: true }; G.last = v.last; G.preview = null;
    };
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (m) => { if (G && G.log) G.log.add(m); });
    room.on('cancel', () => { if (G && G.client) { G.answer = null; G.sel = -1; G.pending = null; render(); } });
    room.on('result', (r) => showNetResult(r));
    room.onAsk('move', (v) => {
      apply(v);
      return new Promise((res) => {
        G.answer = (m) => {
          G.answer = null;
          // Show the move right away; the host's next view confirms it.
          G.s = E.apply(G.s, m); G.last = m; G.sel = -1; G.pending = null;
          render();
          res({ from: m.from, to: m.to, remove: m.remove });
        };
        render();
      });
    });
  }

  function showNetResult(r) {
    const w = r.winner, me = G ? G.me : 0;
    DP.showResult({
      win: w ? w === me : undefined,
      title: !w ? 'Draw' : w === me ? 'You win!' : `${r.names[w]} wins`,
      text: `${r.why} Moves played: ${r.ply}.`,
      onAgain: netAgain,
    });
  }
  function netAgain() {
    if (room.role === 'host') newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  const isHumanTurn = () => G && !G.s.over && G.human[G.s.turn] && !G.busy && (!G.client || !!G.answer);
  const pname = (p) => E.POINT_NAMES[p];
  const who = (pl) => G.names[pl];

  function describe(pl, m) {
    const n = who(pl);
    let t = m.from < 0 ? `${n} placed on ${pname(m.to)}` : `${n} moved ${pname(m.from)} → ${pname(m.to)}`;
    if (m.remove >= 0) t += ` — MILL! took ${who(3 - pl) === 'You' ? 'your' : who(3 - pl) + "'s"} piece on ${pname(m.remove)}`;
    else if (E.formsMill(G.s.board, pl, m.to, m.from)) t += ' — mill (nothing to take)';
    return t + '.';
  }

  function commit(m) {
    const pl = G.s.turn;
    G.log.add(describe(pl, m));
    G.s = E.apply(G.s, m);
    G.last = m;
    G.sel = -1; G.pending = null; G.preview = null;
    if (m.remove >= 0 && G.human[3 - pl] && G.vsAI) DP.toast(`${who(pl)} formed a mill and took one of your pieces.`);
    render();
    next();
  }

  async function next() {
    const my = G.my;
    if (G.s.over) return finish();
    const pl = G.s.turn;
    if (G.human[pl] || remoteSeat(pl)) {
      if (E.phaseOf(G.s, pl) === 'fly' && G.s.count[pl] === 3 && !G['flyNote' + pl]) {
        G['flyNote' + pl] = true;
        G.log.add(`${who(pl)} ${pl === 1 && G.vsAI ? 'are' : 'is'} down to 3 pieces and can now fly anywhere.`);
      }
      if (remoteSeat(pl)) remoteTurn(pl);
      return;
    }
    // Bot turn
    G.busy = true; render();
    await DP.sleep(450);
    if (my !== G.my || gen !== my) return;
    const m = E.botMove(G.s, G.level);
    if (my !== G.my || gen !== my) return;
    // Show the move first, then the capture.
    G.preview = { from: m.from, to: m.to, pl };
    G.last = { from: m.from, to: m.to, remove: -1 };
    render();
    if (m.remove >= 0) {
      G.hint.textContent = `${who(pl)} formed a mill!`;
      G.removeMark = m.remove; render();
      await DP.sleep(800);
      G.removeMark = -1;
      if (my !== G.my || gen !== my) return;
    } else await DP.sleep(250);
    if (my !== G.my || gen !== my) return;
    G.busy = false;
    commit(m);
  }

  function finish() {
    render();
    const s = G.s;
    const w = s.winner;
    const why = {
      pieces: (l) => `${who(l)} ${l === 1 && G.vsAI ? 'were' : 'was'} reduced to two pieces.`,
      blocked: (l) => `${who(l)} had no legal move.`,
      resign: (l) => `${who(l)} resigned.`,
      repetition: () => 'The same position appeared three times.',
      quiet: () => `${E.DRAW_PLIES} turns passed without a mill.`,
      cap: () => `The ${E.MAX_PLIES}-turn limit was reached.`,
    }[s.reason](3 - w);
    G.log.add(w ? `Game over: ${who(w)} ${w === 1 && G.vsAI ? 'win' : 'wins'}. ${why}` : `Game over: draw. ${why}`);
    const my = G.my;
    if (G.net) {
      const r = { winner: w, why, ply: s.ply, names: G.names.slice() };
      room.push('*', 'result', r);
      setTimeout(() => { if (my === G.my && gen === my) showNetResult(r); }, 700);
      return;
    }
    setTimeout(() => {
      if (my !== G.my || gen !== my) return;
      if (G.vsAI) {
        DP.showResult({
          win: w === 1,
          title: w === 1 ? 'You win!' : w === 2 ? `${who(2)} wins` : 'Draw',
          text: `${why} Moves played: ${s.ply}.`,
          onAgain: start,
        });
      } else {
        DP.showResult({
          title: w ? `${who(w)} wins!` : 'Draw',
          text: `${why} Moves played: ${s.ply}.`,
          onAgain: start,
        });
      }
    }, 700);
  }

  function resign() {
    if (!G || G.s.over) return;
    if (G.net) {
      DP.confirm('Resign?', `<p>Concede this game to ${DP.esc(who(3 - G.me))}?</p>`).then((ok) => {
        if (!ok || !G || G.s.over) return;
        if (G.client) room.send('resign', {});
        else netResign(G.me);
      });
      return;
    }
    if (G.vsAI && G.busy) return;
    DP.confirm(G.vsAI ? 'Resign?' : 'End game?', G.vsAI ? '<p>Concede this game to the AI?</p>' : `<p>${DP.esc(who(G.s.turn))} resigns and ${DP.esc(who(3 - G.s.turn))} wins.</p>`).then((ok) => {
      if (!ok || G.s.over) return;
      const loser = G.vsAI ? 1 : G.s.turn;
      G.s = E.clone(G.s);
      G.s.over = true; G.s.winner = 3 - loser; G.s.reason = 'resign';
      G.my = ++gen; // stop any bot loop
      finish();
    });
  }

  function netResign(loser) {
    if (!G || !G.net || G.client || G.s.over) return;
    room.cancelAsks();
    G.s = E.clone(G.s);
    G.s.over = true; G.s.winner = 3 - loser; G.s.reason = 'resign';
    G.busy = false;
    G.my = ++gen; // stop any pending remote turn
    finish();
  }

  function undo() {
    if (!G || G.net || G.busy || G.s.over || !G.history.length) return;
    G.s = G.history.pop();
    G.sel = -1; G.pending = null; G.last = null; G.preview = null;
    G.log.add('Move taken back.');
    render();
  }

  // ---------- Human input ----------
  function tap(p) {
    if (!isHumanTurn()) return;
    const s = G.s, pl = s.turn;
    G.focus = p;
    const moves = E.legalMoves(s);
    const play = (m) => { if (G.client) return G.answer(m); G.history.push(s); commit(m); };
    if (G.pending) {
      const m = moves.find((x) => x.from === G.pending.from && x.to === G.pending.to && x.remove === p);
      if (m) return play(m);
      if (p === G.pending.to) { G.pending = null; render(); return; }
      DP.toast('Pick an opposing piece circled in red, or tap your new piece to undo it.');
      return;
    }
    const ph = E.phaseOf(s, pl);
    const tryTo = (from, to) => {
      const ms = moves.filter((x) => x.from === from && x.to === to);
      if (!ms.length) return false;
      if (ms[0].remove < 0) { play(ms[0]); return true; }
      G.pending = { from, to };
      G.hint.textContent = '';
      render();
      return true;
    };
    if (ph === 'place') {
      if (s.board[p] === 0) tryTo(-1, p);
      return;
    }
    if (s.board[p] === pl) {
      if (G.sel === p) G.sel = -1;
      else if (moves.some((x) => x.from === p)) G.sel = p;
      else DP.toast('That piece has nowhere to go.');
      render();
      return;
    }
    if (G.sel >= 0 && s.board[p] === 0) {
      if (!tryTo(G.sel, p)) DP.toast(ph === 'fly' ? 'Pick an empty point.' : 'Pieces slide along a line to an adjacent empty point.');
      return;
    }
    if (G.sel < 0) DP.toast('Select one of your pieces first.');
  }

  function cancel() {
    if (!G) return;
    if (G.pending) { G.pending = null; render(); return; }
    if (G.sel >= 0) { G.sel = -1; render(); }
  }

  function moveFocus(p, key) {
    const [r, c] = E.COORDS[p];
    const dir = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[key];
    let best = -1, bestD = Infinity;
    for (let q = 0; q < 24; q++) {
      const dr = E.COORDS[q][0] - r, dc = E.COORDS[q][1] - c;
      const along = dr * dir[0] + dc * dir[1];
      if (along <= 0) continue;
      const across = Math.abs(dr * dir[1]) + Math.abs(dc * dir[0]);
      const d = along + across * 2.5;
      if (d < bestD) { bestD = d; best = q; }
    }
    if (best >= 0) { G.focus = best; const el = G.boardHost.querySelector(`[data-p="${best}"]`); if (el) el.focus(); }
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && G && !document.querySelector('.dp-modal-backdrop')) cancel();
  });

  // ---------- Rendering ----------
  const NS = 'http://www.w3.org/2000/svg';
  function sv(tag, attrs, ...kids) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
    kids.forEach((k) => k && el.appendChild(k));
    return el;
  }

  function render() {
    if (!G) return;
    const s = G.s, pl = s.turn;
    // Display board (with bot/human pending move previewed)
    const board = s.board.slice();
    const mv = G.pending ? { from: G.pending.from, to: G.pending.to, pl } : G.preview;
    if (mv) { if (mv.from >= 0) board[mv.from] = 0; board[mv.to] = mv.pl; }
    const humanTurn = isHumanTurn();
    const moves = humanTurn ? E.legalMoves(s) : [];
    const targets = new Set(), removes = new Set(), selectable = new Set();
    if (humanTurn) {
      if (G.pending) moves.filter((m) => m.from === G.pending.from && m.to === G.pending.to && m.remove >= 0).forEach((m) => removes.add(m.remove));
      else if (E.phaseOf(s, pl) === 'place') moves.forEach((m) => targets.add(m.to));
      else {
        moves.forEach((m) => selectable.add(m.from));
        if (G.sel >= 0) moves.filter((m) => m.from === G.sel).forEach((m) => targets.add(m.to));
      }
    }
    if (G.removeMark >= 0 && G.removeMark != null) removes.add(G.removeMark);

    // Status
    DP.clear(G.status);
    const turnTxt = s.over ? 'Game over' : G.net ? (pl === G.me ? 'Your turn' : `${who(pl)} is thinking…`) : G.busy ? `${who(pl)} is thinking…` : (G.vsAI ? 'Your turn' : `${who(pl)} to move`);
    const phase = s.over ? '' : { place: 'Placing', move: 'Moving', fly: 'Flying' }[E.phaseOf(s, pl)];
    G.status.append(
      h('span', { class: 'dp-pill' + (s.over ? '' : ' accent') }, turnTxt),
      phase ? h('span', { class: 'dp-pill' }, phase) : '',
      h('span', { class: 'dp-pill' }, 'Move ' + (s.ply + 1)));
    if (s.hand[1] === 0 && s.hand[2] === 0 && !s.over && s.quiet >= 20) G.status.append(h('span', { class: 'dp-pill bad' }, `Draw in ${E.DRAW_PLIES - s.quiet}`));

    // Hands
    DP.clear(G.hands);
    for (const p of [1, 2]) {
      const lost = E.PIECES - s.hand[p] - s.count[p];
      const stones = [];
      for (let i = 0; i < s.hand[p]; i++) stones.push(h('span', { class: 'st p' + p }));
      for (let i = 0; i < lost; i++) stones.push(h('span', { class: 'st lost', title: 'captured' }));
      G.hands.append(h('div', { class: 'nmm-hand' + (!s.over && pl === p ? ' on' : '') },
        h('span', { class: 'nm' }, (p === 1 ? '🔴 ' : '🔵 ') + who(p) + (G.net && p === G.me ? ' (you)' : '')),
        h('span', { class: 'dp-small dp-muted' }, `${s.hand[p]} in hand · ${s.count[p]} on board · ${lost} lost`),
        h('div', { class: 'stones', 'aria-hidden': 'true' }, stones)));
    }

    // Hint
    if (!(G.busy && G.removeMark >= 0)) {
      let hint = '';
      if (s.over) hint = s.winner ? `${who(s.winner)} ${s.winner === 1 && G.vsAI ? 'win' : 'wins'}!` : 'Draw.';
      else if (G.net && pl !== G.me) hint = `Waiting for ${who(pl)}…`;
      else if (G.busy || (G.client && !G.answer)) hint = '';
      else if (G.pending) hint = 'Mill! Tap an opposing piece to remove it.';
      else {
        const ph = E.phaseOf(s, pl);
        const pre = G.vsAI || G.net ? '' : `${who(pl)}: `;
        hint = pre + (ph === 'place' ? 'Tap an empty point to place a piece.' : G.sel < 0 ? 'Tap one of your pieces to move it.' : ph === 'fly' ? 'Flying! Tap any empty point.' : 'Tap a gold point to move there.');
      }
      G.hint.textContent = hint;
    }

    // Board SVG
    const svg = sv('svg', { class: 'nmm-board', viewBox: '-0.7 -0.7 7.4 7.4', role: 'group', 'aria-label': 'Morris board' });
    svg.appendChild(sv('rect', { class: 'bg', x: -0.55, y: -0.55, width: 7.1, height: 7.1, rx: 0.3 }));
    for (const k of [0, 1, 2]) svg.appendChild(sv('rect', { class: 'ln', x: k, y: k, width: 6 - 2 * k, height: 6 - 2 * k }));
    for (const [x1, y1, x2, y2] of [[3, 0, 3, 2], [3, 4, 3, 6], [0, 3, 2, 3], [4, 3, 6, 3]]) svg.appendChild(sv('line', { class: 'ln', x1, y1, x2, y2 }));
    for (let i = 0; i < 7; i++) {
      const L = sv('text', { class: 'lbl', x: i, y: 6.45 }); L.textContent = 'abcdefg'[i]; svg.appendChild(L);
      const N = sv('text', { class: 'lbl', x: -0.45, y: i }); N.textContent = String(7 - i); svg.appendChild(N);
    }
    const millPts = new Set();
    for (const m of E.MILLS) if (board[m[0]] && board[m[0]] === board[m[1]] && board[m[1]] === board[m[2]]) m.forEach((q) => millPts.add(q));
    for (let p = 0; p < 24; p++) {
      const [r, c] = E.COORDS[p];
      const occ = board[p];
      const label = `${pname(p)}: ${occ ? (who(occ) === 'You' ? 'your piece' : who(occ) + ' piece') : 'empty'}` +
        (targets.has(p) ? ', legal target' : '') + (removes.has(p) ? ', can be removed' : '') + (G.sel === p ? ', selected' : '');
      const g = sv('g', { class: 'pt', 'data-p': p, tabindex: '0', role: 'button', 'aria-label': label });
      g.appendChild(sv('circle', { class: 'hit', cx: c, cy: r, r: 0.48 }));
      g.appendChild(sv('circle', { class: 'ring', cx: c, cy: r, r: 0.42, fill: 'none' }));
      if (G.last && (G.last.to === p || G.last.from === p) && !G.pending) g.appendChild(sv('circle', { class: 'last', cx: c, cy: r, r: occ ? 0.4 : 0.16 }));
      if (occ) {
        g.appendChild(sv('circle', { class: 'pc p' + occ + (G.sel === p ? ' sel' : '') + (millPts.has(p) ? ' mill' : ''), cx: c, cy: r, r: 0.32 }));
        if (selectable.has(p) && G.sel < 0) g.appendChild(sv('circle', { cx: c, cy: r, r: 0.1, fill: 'rgba(255,255,255,.55)' }));
      } else {
        g.appendChild(sv('circle', { class: 'dot', cx: c, cy: r, r: 0.09 }));
        if (targets.has(p)) g.appendChild(sv('circle', { class: 'tgt', cx: c, cy: r, r: 0.2 }));
      }
      if (removes.has(p)) g.appendChild(sv('circle', { class: 'rm', cx: c, cy: r, r: 0.42 }));
      g.addEventListener('click', () => tap(p));
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(p); }
        else if (e.key.startsWith('Arrow')) { e.preventDefault(); moveFocus(p, e.key); }
      });
      g.addEventListener('focus', () => { G.focus = p; });
      svg.appendChild(g);
    }
    const hadFocus = G.boardHost.contains(document.activeElement);
    DP.clear(G.boardHost);
    G.boardHost.appendChild(svg);
    if (hadFocus && G.focus >= 0) { const el = svg.querySelector(`[data-p="${G.focus}"]`); if (el) el.focus(); }

    G.undoBtn.disabled = !G.history.length || G.busy || s.over;
    G.resignBtn.disabled = s.over || (G.vsAI && G.busy);
    if (G.net && !G.client) for (let i = 1; i <= 2; i++) if (remoteSeat(i)) room.push(G.seatIds[i], 'view', viewFor(i));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-nine-mens-morris', min: 2, max: 2 });
    if (!r) return setup();   // unchanged local game: menu, vs AI or pass-and-play
    room = r;
    if (room.role === 'host') {
      room.on('resign', (fromId) => { if (G && G.net && !G.s.over) { const seat = G.seatIds.indexOf(fromId); if (seat > 0) netResign(seat); } });
      newNetGame();
    } else netClient();
  })();
})();
