/* Card Janggi engine: pure logic + bot AI. No DOM. */
(function () {
  'use strict';
  const N = 5;
  const PLY_LIMIT = 80; // 40 turns each
  const EMPTY = 0;
  // cell codes: 1 = P0 soldier, 2 = P0 general, 3 = P1 soldier, 4 = P1 general
  const owner = (c) => (c === 0 ? -1 : c <= 2 ? 0 : 1);
  const isGen = (c) => c === 2 || c === 4;
  const SOL = [1, 3], GEN = [2, 4];

  // Moves are [dx, f]: dx = to the owner's right, f = toward the opponent.
  const CARDS = [
    { id: 0, name: 'Charge', icon: '🐗', moves: [[0, 2], [0, -1]] },
    { id: 1, name: 'Soldier', icon: '🪖', moves: [[0, 1], [-1, 0], [1, 0]] },
    { id: 2, name: 'Guard', icon: '🛡️', moves: [[-1, 1], [1, 1], [0, -1]] },
    { id: 3, name: 'Elephant', icon: '🐘', moves: [[-1, 1], [1, 1], [-1, 0], [1, 0]] },
    { id: 4, name: 'Cannon', icon: '💥', moves: [[-2, 0], [2, 0], [0, 1]] },
    { id: 5, name: 'Left Horse', icon: '🐴', moves: [[-1, 0], [0, 1], [0, -1]] },
    { id: 6, name: 'Right Horse', icon: '🐎', moves: [[1, 0], [0, 1], [0, -1]] },
    { id: 7, name: 'Left Wing', icon: '🦅', moves: [[-1, 1], [1, -1]] },
    { id: 8, name: 'Right Wing', icon: '🕊️', moves: [[1, 1], [-1, -1]] },
    { id: 9, name: 'Left Flank', icon: '🐸', moves: [[-2, 0], [-1, 1], [1, -1]] },
    { id: 10, name: 'Right Flank', icon: '🐇', moves: [[2, 0], [1, 1], [-1, -1]] },
    { id: 11, name: 'Advisor', icon: '📜', moves: [[-1, 1], [1, 1], [-1, -1], [1, -1]] },
    { id: 12, name: 'Retreat', icon: '🏳️', moves: [[0, 1], [-1, -1], [1, -1]] },
    { id: 13, name: 'Cross', icon: '✚', moves: [[0, 1], [0, -1], [-1, 0], [1, 0]] },
    { id: 14, name: 'Dodge', icon: '💨', moves: [[-1, 0], [1, 0], [0, -1]] },
    { id: 15, name: 'Arrow', icon: '🏹', moves: [[0, 1], [0, 2]] },
  ];

  const idx = (r, c) => r * N + c;
  // Player 0 sits at the bottom (row 4) and moves up; player 1 at the top, rotated 180 degrees.
  const HOME = [idx(4, 2), idx(0, 2)];
  function delta(player, mv) { // -> [dr, dc] on the board
    return player === 0 ? [-mv[1], mv[0]] : [mv[1], -mv[0]];
  }

  function randomCardSet(rng) {
    rng = rng || Math.random;
    const ids = CARDS.map((c) => c.id);
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    return ids.slice(0, 5).sort((a, b) => a - b);
  }

  function newGame(opts) {
    opts = opts || {};
    const board = new Array(N * N).fill(EMPTY);
    // P0 bottom: soldiers at (4,1),(4,3),(3,2); general (4,2)
    board[idx(4, 1)] = 1; board[idx(4, 3)] = 1; board[idx(3, 2)] = 1; board[idx(4, 2)] = 2;
    board[idx(0, 1)] = 3; board[idx(0, 3)] = 3; board[idx(1, 2)] = 3; board[idx(0, 2)] = 4;
    const set = opts.cards || randomCardSet(opts.rng);
    return {
      board,
      cards: set.slice(),
      hands: [set.slice(), set.slice()],
      spent: [[], []],
      turn: opts.first || 0,
      ply: 0,
      winner: -1, // -1 ongoing, 0/1 winner, 2 draw
      reason: '',
      last: null,
    };
  }

  function clone(s) {
    return { board: s.board.slice(), cards: s.cards, hands: [s.hands[0].slice(), s.hands[1].slice()], spent: [s.spent[0].slice(), s.spent[1].slice()], turn: s.turn, ply: s.ply, winner: s.winner, reason: s.reason, last: s.last };
  }

  // All legal moves for the side to move: {card, from, to}. If none, pass moves {card, from:-1, to:-1}.
  function legalMoves(s) {
    const p = s.turn, out = [];
    if (s.winner !== -1) return out;
    const seen = new Set();
    for (const cid of s.hands[p]) {
      const card = CARDS[cid];
      for (let from = 0; from < N * N; from++) {
        if (owner(s.board[from]) !== p) continue;
        const r = Math.floor(from / N), c = from % N;
        for (const mv of card.moves) {
          const [dr, dc] = delta(p, mv);
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nr >= N || nc < 0 || nc >= N) continue;
          const to = idx(nr, nc);
          if (owner(s.board[to]) === p) continue;
          const k = cid * 1000 + from * 30 + to;
          if (seen.has(k)) continue; seen.add(k);
          out.push({ card: cid, from, to });
        }
      }
    }
    if (out.length === 0) for (const cid of s.hands[p]) out.push({ card: cid, from: -1, to: -1 });
    return out;
  }

  function countPieces(s, p) { let n = 0; for (const c of s.board) if (owner(c) === p) n++; return n; }
  function findGen(s, p) { return s.board.indexOf(GEN[p]); }

  // Apply a move (assumed legal). Returns new state and info.
  function applyMove(s, m) {
    const n = clone(s), p = s.turn;
    let captured = 0;
    const h = n.hands[p], i = h.indexOf(m.card);
    if (i < 0) throw new Error('card not in hand');
    h.splice(i, 1); n.spent[p].push(m.card);
    if (m.from >= 0) {
      const piece = n.board[m.from];
      if (owner(piece) !== p) throw new Error('not your piece');
      captured = n.board[m.to];
      if (owner(captured) === p) throw new Error('own capture');
      n.board[m.to] = piece; n.board[m.from] = EMPTY;
      if (captured === GEN[1 - p]) { n.winner = p; n.reason = 'capture'; }
      else if (isGen(piece) && m.to === HOME[1 - p]) { n.winner = p; n.reason = 'palace'; }
    }
    if (h.length === 0) { n.hands[p] = n.spent[p]; n.spent[p] = []; n.hands[p].sort((a, b) => a - b); }
    n.last = { player: p, card: m.card, from: m.from, to: m.to, captured };
    n.ply++;
    n.turn = 1 - p;
    if (n.winner === -1 && n.ply >= PLY_LIMIT) {
      const a = countPieces(n, 0), b = countPieces(n, 1);
      n.winner = a > b ? 0 : b > a ? 1 : 2; n.reason = 'limit';
    }
    return n;
  }

  function isLegal(s, m) {
    return legalMoves(s).some((x) => x.card === m.card && x.from === m.from && x.to === m.to);
  }

  // ---------- AI ----------
  const WIN = 100000;
  function rc(i) { return [Math.floor(i / N), i % N]; }
  function distTo(a, b) { const [r1, c1] = rc(a), [r2, c2] = rc(b); return Math.max(Math.abs(r1 - r2), Math.abs(c1 - c2)); }

  // Squares player p can reach next with its current hand (card refresh taken into account).
  function attackMap(s, p) {
    const hand = s.hands[p];
    const map = new Uint8Array(N * N);
    for (let from = 0; from < N * N; from++) {
      if (owner(s.board[from]) !== p) continue;
      const r = Math.floor(from / N), c = from % N;
      for (const cid of hand) for (const mv of CARDS[cid].moves) {
        const [dr, dc] = delta(p, mv); const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= N || nc < 0 || nc >= N) continue;
        map[idx(nr, nc)]++;
      }
    }
    return map;
  }

  function evaluate(s, p) { // from p's viewpoint
    if (s.winner === p) return WIN;
    if (s.winner === 1 - p) return -WIN;
    if (s.winner === 2) return 0;
    let sc = 0;
    const q = 1 - p;
    const mine = countPieces(s, p), theirs = countPieces(s, q);
    sc += (mine - theirs) * 120;
    const gp = findGen(s, p), gq = findGen(s, q);
    sc += (4 - distTo(gp, HOME[q])) * 10 - (4 - distTo(gq, HOME[p])) * 10;
    const am = attackMap(s, p), aq = attackMap(s, q);
    // pieces hanging
    for (let i = 0; i < N * N; i++) {
      const o = owner(s.board[i]);
      if (o === p && aq[i]) sc -= isGen(s.board[i]) ? 60 : 15;
      if (o === q && am[i]) sc += isGen(s.board[i]) ? 60 : 15;
    }
    // guard own palace
    if (aq[HOME[p]]) sc -= 8;
    sc += s.hands[p].length - s.hands[q].length; // flexibility
    return sc;
  }

  function orderMoves(s, moves) {
    const q = 1 - s.turn;
    const key = (m) => {
      if (m.from < 0) return 0;
      const t = s.board[m.to];
      if (t === GEN[q]) return 1000;
      if (isGen(s.board[m.from]) && m.to === HOME[q]) return 900;
      if (t) return 100;
      return 0;
    };
    return moves.map((m) => [key(m), m]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  }

  function negamax(s, depth, alpha, beta, stats) {
    stats.nodes++;
    if (s.winner !== -1 || depth === 0) {
      const v = evaluate(s, s.turn);
      // prefer quicker wins / slower losses
      if (v >= WIN) return v - s.ply; if (v <= -WIN) return v + s.ply;
      return v;
    }
    let best = -Infinity;
    for (const m of orderMoves(s, legalMoves(s))) {
      const v = -negamax(applyMove(s, m), depth - 1, -beta, -alpha, stats);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
      if (stats.nodes > stats.max) break;
    }
    return best;
  }

  const LEVELS = { easy: { depth: 1, noise: 60 }, normal: { depth: 3, noise: 8 }, hard: { depth: 5, noise: 0 } };

  function chooseMove(s, level, rng) {
    rng = rng || Math.random;
    const L = LEVELS[level] || LEVELS.normal;
    const moves = orderMoves(s, legalMoves(s));
    if (moves.length === 1) return moves[0];
    // always take an immediate win
    for (const m of moves) if (applyMove(s, m).winner === s.turn) return m;
    let best = null, bestV = -Infinity;
    const stats = { nodes: 0, max: 400000 };
    for (const m of moves) {
      let v = -negamax(applyMove(s, m), L.depth - 1, -Infinity, Infinity, stats);
      v += (rng() - 0.5) * 2 * L.noise;
      if (v > bestV) { bestV = v; best = m; }
    }
    return best;
  }

  const api = { N, PLY_LIMIT, CARDS, HOME, owner, isGen, idx, delta, newGame, clone, legalMoves, applyMove, isLegal, chooseMove, evaluate, countPieces, findGen, randomCardSet, LEVELS };
  if (typeof window !== 'undefined') window.CardJanggiEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
