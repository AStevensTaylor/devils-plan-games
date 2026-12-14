/* Bagh Chal engine — pure logic + bot AI, no DOM. */
(function () {
  'use strict';
  const N = 5, SIZE = 25, GOATS = 20, WIN_CAPTURES = 5;
  const rc = (i) => [Math.floor(i / N), i % N];
  const idx = (r, c) => r * N + c;
  const inb = (r, c) => r >= 0 && r < N && c >= 0 && c < N;
  const hasDiag = (i) => { const [r, c] = rc(i); return (r + c) % 2 === 0; };
  const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  // ADJ[i] = neighbours; JUMPS[i] = [{over, to}]
  const ADJ = [], JUMPS = [];
  for (let i = 0; i < SIZE; i++) {
    const [r, c] = rc(i); const dirs = hasDiag(i) ? ORTHO.concat(DIAG) : ORTHO;
    ADJ[i] = []; JUMPS[i] = [];
    for (const [dr, dc] of dirs) {
      if (inb(r + dr, c + dc)) ADJ[i].push(idx(r + dr, c + dc));
      if (inb(r + 2 * dr, c + 2 * dc)) JUMPS[i].push({ over: idx(r + dr, c + dc), to: idx(r + 2 * dr, c + 2 * dc) });
    }
  }
  const CORNERS = [0, 4, 20, 24];

  function newBoard() {
    const cells = new Array(SIZE).fill(0);
    for (const c of CORNERS) cells[c] = 'T';
    return { cells, toPlace: GOATS, captured: 0, turn: 'G', plies: 0 };
  }
  const clone = (s) => ({ cells: s.cells.slice(), toPlace: s.toPlace, captured: s.captured, turn: s.turn, plies: s.plies });

  function tigerMoves(cells) {
    const out = [];
    for (let i = 0; i < SIZE; i++) {
      if (cells[i] !== 'T') continue;
      for (const j of ADJ[i]) if (!cells[j]) out.push({ from: i, to: j });
      for (const J of JUMPS[i]) if (cells[J.over] === 'G' && !cells[J.to]) out.push({ from: i, to: J.to, over: J.over });
    }
    return out;
  }
  function goatMoves(s) {
    const out = [];
    if (s.toPlace > 0) {
      for (let i = 0; i < SIZE; i++) if (!s.cells[i]) out.push({ to: i, place: true });
      return out;
    }
    for (let i = 0; i < SIZE; i++) {
      if (s.cells[i] !== 'G') continue;
      for (const j of ADJ[i]) if (!s.cells[j]) out.push({ from: i, to: j });
    }
    return out;
  }
  const legalMoves = (s) => (s.turn === 'T' ? tigerMoves(s.cells) : goatMoves(s));

  function isLegal(s, m) {
    return legalMoves(s).some((x) => x.to === m.to && (x.from === m.from || (x.place && m.place)) && (x.over === m.over || m.over === undefined));
  }
  function findMove(s, from, to) {
    return legalMoves(s).find((x) => x.to === to && (from == null ? x.place : x.from === from)) || null;
  }

  function apply(s, m) {
    const n = clone(s);
    if (s.turn === 'G') {
      if (m.place) { n.cells[m.to] = 'G'; n.toPlace--; }
      else { n.cells[m.from] = 0; n.cells[m.to] = 'G'; }
      n.turn = 'T';
    } else {
      n.cells[m.from] = 0; n.cells[m.to] = 'T';
      if (m.over != null) { n.cells[m.over] = 0; n.captured++; }
      n.turn = 'G';
    }
    n.plies++;
    return n;
  }

  /** 'T' | 'G' | null. Called on a position whose side-to-move is s.turn. */
  function winner(s) {
    if (s.captured >= WIN_CAPTURES) return 'T';
    if (s.turn === 'T' && tigerMoves(s.cells).length === 0) return 'G';
    if (s.turn === 'G' && goatMoves(s).length === 0) return 'T';
    return null;
  }

  function trappedTigers(cells) {
    let n = 0;
    for (let i = 0; i < SIZE; i++) {
      if (cells[i] !== 'T') continue;
      let free = false;
      for (const j of ADJ[i]) if (!cells[j]) { free = true; break; }
      if (!free) for (const J of JUMPS[i]) if (cells[J.over] === 'G' && !cells[J.to]) { free = true; break; }
      if (!free) n++;
    }
    return n;
  }
  function threatenedGoats(cells) {
    const set = new Set();
    for (let i = 0; i < SIZE; i++) {
      if (cells[i] !== 'T') continue;
      for (const J of JUMPS[i]) if (cells[J.over] === 'G' && !cells[J.to]) set.add(J.over);
    }
    return set.size;
  }

  // Static evaluation from the TIGER's point of view.
  function evalTiger(s) {
    const tm = tigerMoves(s.cells);
    let mob = tm.length;
    const trapped = trappedTigers(s.cells);
    const threat = threatenedGoats(s.cells);
    // Goats prefer edges early (safe), tigers like the centre.
    let centre = 0;
    for (let i = 0; i < SIZE; i++) if (s.cells[i] === 'T') { const [r, c] = rc(i); centre += 4 - (Math.abs(r - 2) + Math.abs(c - 2)); }
    return s.captured * 400 + threat * (s.turn === 'T' ? 120 : 35) + mob * 4 - trapped * 70 + centre * 2;
  }

  const WIN = 1e6;
  function negamax(s, depth, alpha, beta, ply) {
    const w = winner(s);
    if (w) return (w === s.turn ? 1 : -1) * (WIN - ply);
    if (depth === 0) { const v = evalTiger(s); return s.turn === 'T' ? v : -v; }
    const moves = order(s, legalMoves(s));
    let best = -Infinity;
    for (const m of moves) {
      const v = -negamax(apply(s, m), depth - 1, -beta, -alpha, ply + 1);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }
  function order(s, moves) {
    if (s.turn === 'T') return moves.sort((a, b) => (b.over != null) - (a.over != null));
    return moves;
  }

  /**
   * Choose a move for the side to move. level: 0 easy, 1 normal, 2 hard.
   * rng: optional () => [0,1) for tie-breaking.
   */
  function bestMove(s, level, rng) {
    rng = rng || Math.random;
    const moves = legalMoves(s);
    if (!moves.length) return null;
    const depth = [1, 3, 5][level == null ? 1 : level];
    const noise = [90, 12, 4][level == null ? 1 : level];
    // Shuffle so ties are broken randomly.
    for (let i = moves.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [moves[i], moves[j]] = [moves[j], moves[i]]; }
    let best = null, bestV = -Infinity;
    for (const m of order(s, moves)) {
      let v = -negamax(apply(s, m), depth - 1, -Infinity, Infinity, 1);
      if (Math.abs(v) < WIN / 2) v += rng() * noise;
      if (v > bestV) { bestV = v; best = m; }
    }
    // Easy bots sometimes just blunder a random legal move.
    if (level === 0 && rng() < 0.25) best = moves[Math.floor(rng() * moves.length)];
    return best;
  }

  // ---------- Match: two boards, two players ----------
  // Board 0: player 0 is Goat, player 1 is Tiger. Board 1: player 1 Goat, player 0 Tiger.
  const TURN_LIMIT = 120; // total player turns in the match
  const roleOf = (p, b) => (p === b ? 'G' : 'T');
  function newMatch() { return { boards: [newBoard(), newBoard()], player: 0, turnNo: 1, over: false, result: null }; }
  /** Boards on which player p must move this turn. */
  function pendingBoards(m, p) {
    if (p == null) p = m.player;
    return [0, 1].filter((b) => m.boards[b].turn === roleOf(p, b));
  }
  /** Returns {winner: p, board, reason} if any board is decided. */
  function boardWinner(m) {
    for (let b = 0; b < 2; b++) {
      const w = winner(m.boards[b]);
      if (w) {
        const p = w === 'G' ? b : 1 - b;
        const reason = w === 'T' ? (m.boards[b].captured >= WIN_CAPTURES ? 'captures' : 'goatsStuck') : 'tigersTrapped';
        return { winner: p, board: b, role: w, reason };
      }
    }
    return null;
  }
  /** Tiger captures per player (player p is tiger on board 1-p). */
  const capturesBy = (m, p) => m.boards[1 - p].captured;
  function moveOnBoard(m, b, mv) {
    if (m.over) throw new Error('match over');
    if (!pendingBoards(m).includes(b)) throw new Error('not your board');
    if (!isLegal(m.boards[b], mv)) throw new Error('illegal move');
    m.boards[b] = apply(m.boards[b], mv);
    const bw = boardWinner(m);
    if (bw) { m.over = true; m.result = bw; }
    return bw;
  }
  /** Call when the current player has finished all pending boards. */
  function endTurn(m) {
    if (m.over) return m.result;
    if (pendingBoards(m).length) throw new Error('moves still pending');
    m.player = 1 - m.player; m.turnNo++;
    const bw = boardWinner(m);
    if (bw) { m.over = true; m.result = bw; return bw; }
    if (m.turnNo > TURN_LIMIT) {
      const c0 = capturesBy(m, 0), c1 = capturesBy(m, 1);
      m.over = true;
      m.result = { winner: c0 === c1 ? null : (c0 > c1 ? 0 : 1), reason: 'turnLimit', captures: [c0, c1] };
      return m.result;
    }
    return null;
  }

  const api = { N, SIZE, GOATS, WIN_CAPTURES, TURN_LIMIT, ADJ, JUMPS, hasDiag, rc, idx, newBoard, clone, legalMoves, isLegal, findMove, apply, winner,
    evalTiger, bestMove, roleOf, newMatch, pendingBoards, boardWinner, capturesBy, moveOnBoard, endTurn, threatenedGoats };
  if (typeof window !== 'undefined') window.BaghChalEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
