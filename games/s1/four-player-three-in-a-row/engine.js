/* Four Player Three in a Row — pure engine (no DOM). Works in browser and Node. */
(function () {
  'use strict';

  const N = 5;                 // board is N x N
  const CELLS = N * N;
  const ROUNDS = 3;
  const START_PIECES = 10;
  const LINE_GAIN = 1;         // pieces per three-in-a-row segment a contestant forms
  const BREACH_LOSS = 3;       // every contestant loses this when the Outsider forms a line
  const ACCUSE_RIGHT = 2;
  const ACCUSE_WRONG = -2;
  const COLOR_NAMES = ['Red', 'Blue', 'Green', 'Yellow'];
  const COLOR_SYMBOLS = ['▲', '●', '■', '◆'];

  const rc = (i) => [Math.floor(i / N), i % N];
  const idx = (r, c) => r * N + c;

  // Every 3-cell straight segment on the board.
  const SEGMENTS = [];
  (function () {
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const [dr, dc] of dirs) {
      const r2 = r + 2 * dr, c2 = c + 2 * dc;
      if (r2 < 0 || r2 >= N || c2 < 0 || c2 >= N) continue;
      SEGMENTS.push([idx(r, c), idx(r + dr, c + dc), idx(r2, c2)]);
    }
  })();
  const SEGS_AT = Array.from({ length: CELLS }, () => []);
  SEGMENTS.forEach((s, k) => s.forEach((i) => SEGS_AT[i].push(k)));

  // Opening pacts: the contestants' secret signal. Each is a set of cells
  // where an honest contestant's FIRST stone of the round must go.
  const PACTS = [
    { id: 'diag', text: 'on one of the two long diagonals', test: (r, c) => r === c || r + c === N - 1 },
    { id: 'cross', text: 'in the middle row or the middle column', test: (r, c) => r === 2 || c === 2 },
    { id: 'edge', text: 'on an edge cell that is not a corner', test: (r, c) => (r === 0 || r === N - 1 || c === 0 || c === N - 1) && !((r === 0 || r === N - 1) && (c === 0 || c === N - 1)) },
    { id: 'inner', text: 'inside the central 3×3 block', test: (r, c) => r >= 1 && r <= 3 && c >= 1 && c <= 3 },
    { id: 'checker', text: 'on a shaded checkerboard cell', test: (r, c) => (r + c) % 2 === 0 },
    { id: 'ring', text: 'on a corner or the exact middle of an edge', test: (r, c) => (r === 0 || r === N - 1 || c === 0 || c === N - 1) && (r % 2 === 0 && c % 2 === 0) },
  ];
  PACTS.forEach((p) => { p.cells = []; for (let i = 0; i < CELLS; i++) { const [r, c] = rc(i); if (p.test(r, c)) p.cells.push(i); } });

  function mkRng(seed) {
    if (seed == null) return Math.random;
    let s = seed >>> 0;
    return function () { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffle(arr, rng) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  /**
   * players: index 0 = You, 1..2 = contestant bots, 3 = the Outsider (guest bot).
   */
  function newMatch(opts) {
    opts = opts || {};
    const rng = opts.rng || mkRng(opts.seed);
    const names = opts.names || ['You', 'Bot A', 'Bot B', 'Guest'];
    const players = names.map((name, i) => ({
      id: i, name, human: i === 0 && !opts.allBots, outsider: i === 3,
      pieces: i === 3 ? 0 : START_PIECES, correct: 0,
      selfish: i === 1 ? 0.25 : i === 2 ? 0.1 : 0, // contestant bots' willingness to block rival contestants
    }));
    const st = { rng, players, round: 0, rounds: ROUNDS, history: [], over: false, roundLog: [] };
    return st;
  }

  function startRound(st) {
    st.round++;
    st.board = new Array(CELLS).fill(-1);
    const cols = shuffle([0, 1, 2, 3], st.rng);
    st.colorOf = cols.slice();              // player id -> color
    st.playerOfColor = [];                  // color -> player id (SECRET)
    cols.forEach((c, p) => { st.playerOfColor[c] = p; });
    st.pact = PACTS[Math.floor(st.rng() * PACTS.length)];
    st.turn = 0;                            // color to move (Red always opens)
    st.moves = [];                          // {color, cell, firstMove, pactOk, pactAvail, blocked:[colors], lines}
    st.firstDone = [false, false, false, false];
    st.lines = [0, 0, 0, 0];                // segments formed per color this round
    st.breach = false;
    st.roundOver = false;
    st.accusations = null;
    st.deltas = [0, 0, 0, 0];
    return st;
  }

  const pactFree = (st) => st.pact.cells.some((i) => st.board[i] === -1);
  const emptyCells = (st) => { const a = []; for (let i = 0; i < CELLS; i++) if (st.board[i] === -1) a.push(i); return a; };

  /** Legal cells for the player of `color`. Contestants must honour the pact with their first stone if they can. */
  function legalMoves(st, color) {
    const empties = emptyCells(st);
    const pid = st.playerOfColor[color];
    if (!st.players[pid].outsider && !st.firstDone[color] && pactFree(st)) return empties.filter((i) => st.pact.cells.includes(i));
    return empties;
  }

  // Cells where `color` would complete a segment (two own + this empty).
  function threatsOf(board, color) {
    const out = new Set();
    for (const s of SEGMENTS) {
      let own = 0, empty = -1, bad = false;
      for (const i of s) { if (board[i] === color) own++; else if (board[i] === -1) empty = i; else bad = true; }
      if (!bad && own === 2 && empty >= 0) out.add(empty);
    }
    return out;
  }
  function segmentsCompleted(board, cell, color) {
    let n = 0;
    for (const k of SEGS_AT[cell]) if (SEGMENTS[k].every((i) => i === cell || board[i] === color)) n++;
    return n;
  }

  /** Apply a move for the colour whose turn it is. Returns an event object. */
  function place(st, cell) {
    if (st.roundOver) throw new Error('round is over');
    const color = st.turn;
    if (!legalMoves(st, color).includes(cell)) throw new Error('illegal move ' + cell + ' for ' + color);
    const first = !st.firstDone[color];
    const pactAvail = pactFree(st);
    const pactOk = st.pact.cells.includes(cell);
    const blocked = [];
    for (let c = 0; c < 4; c++) if (c !== color && threatsOf(st.board, c).has(cell)) blocked.push(c);
    const lines = segmentsCompleted(st.board, cell, color);
    st.board[cell] = color;
    st.firstDone[color] = true;
    const pid = st.playerOfColor[color];
    const ev = { color, cell, first, pactAvail, pactOk, blocked, lines, breach: false };
    st.moves.push(ev);
    if (lines > 0) {
      st.lines[color] += lines;
      if (st.players[pid].outsider) { st.breach = true; ev.breach = true; st.roundOver = true; }
    }
    if (!st.roundOver && emptyCells(st).length === 0) st.roundOver = true;
    if (!st.roundOver) st.turn = (st.turn + 1) % 4;
    return ev;
  }

  /**
   * Public-information suspicion that `viewerColor` holds against each colour.
   * Uses only the move list (which everyone sees) plus the viewer's own colour.
   */
  function suspicion(st, viewerColor) {
    const s = [0, 0, 0, 0];
    for (const m of st.moves) {
      if (m.color === viewerColor) continue;
      if (m.first) {
        if (m.pactAvail && !m.pactOk) s[m.color] += 100; // broke the pact: certainly the Outsider
        else s[m.color] -= 0.6;
      }
      for (const b of m.blocked) {
        if (b === viewerColor) s[m.color] += 1.5;          // someone blocked ME (an honest contestant)
        else s[b] += 0.6;                                  // whoever is being blocked looks suspicious to others
      }
    }
    s[viewerColor] = -Infinity;
    return s;
  }
  function outsiderProbs(st, viewerColor) {
    const s = suspicion(st, viewerColor);
    const certain = [0, 1, 2, 3].filter((c) => s[c] >= 100);
    if (certain.length === 1) return s.map((v, c) => (c === certain[0] ? 1 : 0));
    const ex = s.map((v) => (v === -Infinity ? 0 : Math.exp(Math.min(v, 100) * 0.9)));
    const tot = ex.reduce((a, b) => a + b, 0) || 1;
    return ex.map((v) => v / tot);
  }

  function centrality(i) { const [r, c] = rc(i); return 4 - (Math.abs(r - 2) + Math.abs(c - 2)); }

  // Potential: how much placing at `cell` builds toward own lines.
  function buildValue(board, cell, color) {
    let v = 0;
    for (const k of SEGS_AT[cell]) {
      let own = 0, other = false;
      for (const i of SEGMENTS[k]) { if (i === cell) continue; if (board[i] === color) own++; else if (board[i] !== -1) other = true; }
      if (other) continue;
      v += own === 1 ? 12 : 3;  // own===2 is a completion, handled separately
    }
    return v;
  }
  // Denial: how much `cell` disrupts colour `c`'s open segments.
  function denyValue(board, cell, c) {
    let v = 0;
    for (const k of SEGS_AT[cell]) {
      let theirs = 0, other = false;
      for (const i of SEGMENTS[k]) { if (i === cell) continue; if (board[i] === c) theirs++; else if (board[i] !== -1) other = true; }
      if (!other && theirs === 1) v += 6;
    }
    return v;
  }

  function contestantBotMove(st, color) {
    const pid = st.playerOfColor[color];
    const me = st.players[pid];
    const legal = legalMoves(st, color);
    const p = outsiderProbs(st, color);
    const threats = [0, 1, 2, 3].map((c) => (c === color ? new Set() : threatsOf(st.board, c)));
    let best = legal[0], bestV = -Infinity;
    for (const cell of legal) {
      let v = 0;
      v += 1000 * segmentsCompleted(st.board, cell, color);
      for (let c = 0; c < 4; c++) {
        if (c === color) continue;
        if (threats[c].has(cell)) v += 3000 * p[c] + 260 * me.selfish * (1 - p[c]);
        v += denyValue(st.board, cell, c) * p[c] * 1.4;
      }
      v += buildValue(st.board, cell, color);
      v += centrality(cell) * 1.2;
      v += st.rng() * 6;
      if (v > bestV) { bestV = v; best = cell; }
    }
    return best;
  }

  function outsiderBotMove(st, color) {
    const legal = legalMoves(st, color);
    const first = !st.firstDone[color];
    if (first) {
      // The guest never learns the pact: weighted-random opening, slightly central.
      const w = legal.map((i) => 1 + centrality(i) * 0.5);
      let t = st.rng() * w.reduce((a, b) => a + b, 0);
      for (let k = 0; k < legal.length; k++) { t -= w[k]; if (t <= 0) return legal[k]; }
      return legal[legal.length - 1];
    }
    let best = legal[0], bestV = -Infinity;
    for (const cell of legal) {
      let v = 0;
      if (segmentsCompleted(st.board, cell, color) > 0) v += 100000;
      // forks: count segments that become "two own + empty" after this move
      const b2 = st.board.slice(); b2[cell] = color;
      const t = threatsOf(b2, color).size;
      v += t >= 2 ? 400 : t * 40;
      v += buildValue(st.board, cell, color);
      v += centrality(cell);
      // disguise: occasionally block a contestant like a jealous rival would
      for (let c = 0; c < 4; c++) if (c !== color && threatsOf(st.board, c).has(cell)) v += 25;
      v += st.rng() * 10;
      if (v > bestV) { bestV = v; best = cell; }
    }
    return best;
  }

  function botMove(st, color) {
    const pid = st.playerOfColor[color];
    return st.players[pid].outsider ? outsiderBotMove(st, color) : contestantBotMove(st, color);
  }

  function botAccuse(st, pid) {
    const color = st.colorOf[pid];
    const s = suspicion(st, color);
    let best = -1, bv = -Infinity;
    for (let c = 0; c < 4; c++) { if (c === color) continue; const v = s[c] + st.rng() * 0.3; if (v > bv) { bv = v; best = c; } }
    return best;
  }

  /**
   * Finish the round. accusations: {pid: color} for each contestant (ignored on a breach).
   * Returns a summary and applies piece changes.
   */
  function scoreRound(st, accusations) {
    if (!st.roundOver) throw new Error('round not over');
    const outPid = st.players.findIndex((p) => p.outsider);
    const outColor = st.colorOf[outPid];
    const rows = [];
    for (const p of st.players) {
      if (p.outsider) continue;
      const color = st.colorOf[p.id];
      const lineGain = st.lines[color] * LINE_GAIN;
      const breachLoss = st.breach ? -BREACH_LOSS : 0;
      let acc = null, accDelta = 0;
      if (!st.breach) {
        acc = accusations[p.id];
        if (acc === outColor) { accDelta = ACCUSE_RIGHT; p.correct++; } else accDelta = ACCUSE_WRONG;
      }
      const delta = lineGain + breachLoss + accDelta;
      p.pieces += delta;
      st.deltas[p.id] = delta;
      rows.push({ pid: p.id, name: p.name, color, lineGain, breachLoss, acc, accDelta, delta, pieces: p.pieces });
    }
    const summary = { round: st.round, breach: st.breach, outPid, outColor, outLines: st.lines[outColor], rows };
    st.roundLog.push(summary);
    if (st.round >= st.rounds) st.over = true;
    return summary;
  }

  /** Final standings among the three contestants. Top 2 advance; ties at the cut all advance. */
  function standings(st) {
    const cs = st.players.filter((p) => !p.outsider).slice()
      .sort((a, b) => b.pieces - a.pieces || b.correct - a.correct);
    const cut = cs[1];
    return cs.map((p) => ({ ...p, advance: p.pieces > cut.pieces || (p.pieces === cut.pieces && p.correct >= cut.correct) }));
  }

  const api = {
    N, CELLS, ROUNDS, START_PIECES, LINE_GAIN, BREACH_LOSS, ACCUSE_RIGHT, ACCUSE_WRONG,
    COLOR_NAMES, COLOR_SYMBOLS, SEGMENTS, PACTS, rc, idx, mkRng,
    newMatch, startRound, legalMoves, place, threatsOf, segmentsCompleted,
    suspicion, outsiderProbs, botMove, botAccuse, scoreRound, standings, emptyCells,
  };
  if (typeof window !== 'undefined') window.FourRowEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
