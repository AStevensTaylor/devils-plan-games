/* engine.js — Nine Men's Morris: pure rules + bot AI (no DOM). Works in browser and Node. */
(function () {
  'use strict';

  // Points 0..23. Layout (row, col on a 7x7 grid):
  //  0-----1-----2
  //  |  3--4--5  |
  //  |  |6-7-8|  |
  //  9-10-11  12-13-14
  //  |  |15-16-17| |
  //  | 18--19--20 |
  // 21-----22-----23
  const COORDS = [
    [0, 0], [0, 3], [0, 6],
    [1, 1], [1, 3], [1, 5],
    [2, 2], [2, 3], [2, 4],
    [3, 0], [3, 1], [3, 2], [3, 4], [3, 5], [3, 6],
    [4, 2], [4, 3], [4, 4],
    [5, 1], [5, 3], [5, 5],
    [6, 0], [6, 3], [6, 6],
  ];
  const MILLS = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8], [9, 10, 11], [12, 13, 14], [15, 16, 17], [18, 19, 20], [21, 22, 23],
    [0, 9, 21], [3, 10, 18], [6, 11, 15], [1, 4, 7], [16, 19, 22], [8, 12, 17], [5, 13, 20], [2, 14, 23],
  ];
  // Adjacency derived from mills (consecutive points in each line).
  const ADJ = Array.from({ length: 24 }, () => []);
  for (const [a, b, c] of MILLS) {
    ADJ[a].push(b); ADJ[b].push(a); ADJ[b].push(c); ADJ[c].push(b);
  }
  const MILLS_OF = Array.from({ length: 24 }, () => []);
  MILLS.forEach((m, i) => m.forEach((p) => MILLS_OF[p].push(i)));

  const PIECES = 9;
  const DRAW_PLIES = 50;   // house rule: 50 plies (25 each) in the moving phase with no mill → draw
  const MAX_PLIES = 400;   // hard safety cap → draw

  const POINT_NAMES = COORDS.map(([r, c]) => 'abcdefg'[c] + (7 - r));

  function newGame(first) {
    const s = {
      board: new Array(24).fill(0),
      hand: [0, PIECES, PIECES],
      count: [0, 0, 0],
      turn: first || 1,
      ply: 0,
      quiet: 0,      // plies since last mill (only counted after both hands are empty)
      reps: {},
      over: false, winner: 0, reason: '',
    };
    s.reps[key(s)] = 1;
    return s;
  }

  function clone(s) {
    return {
      board: s.board.slice(), hand: s.hand.slice(), count: s.count.slice(), turn: s.turn,
      ply: s.ply, quiet: s.quiet, reps: Object.assign({}, s.reps), over: s.over, winner: s.winner, reason: s.reason,
    };
  }

  function key(s) { return s.board.join('') + '|' + s.hand[1] + s.hand[2] + '|' + s.turn; }

  function inMill(board, p) {
    const c = board[p];
    if (!c) return false;
    for (const mi of MILLS_OF[p]) {
      const m = MILLS[mi];
      if (board[m[0]] === c && board[m[1]] === c && board[m[2]] === c) return true;
    }
    return false;
  }

  // Does putting player's piece on `to` (with `from` vacated) complete a mill?
  function formsMill(board, player, to, from) {
    for (const mi of MILLS_OF[to]) {
      const m = MILLS[mi];
      let ok = true;
      for (const q of m) {
        if (q === to) continue;
        if (q === from || board[q] !== player) { ok = false; break; }
      }
      if (ok) return true;
    }
    return false;
  }

  function phaseOf(s, player) {
    if (s.hand[player] > 0) return 'place';
    if (s.count[player] === 3) return 'fly';
    return 'move';
  }

  // Pieces of `victim` that may be captured: those not in a mill, unless all are in mills.
  function removable(board, victim) {
    const all = [], free = [];
    for (let p = 0; p < 24; p++) if (board[p] === victim) { all.push(p); if (!inMill(board, p)) free.push(p); }
    return free.length ? free : all;
  }

  // Base moves (no removal): {from (-1 for place), to}
  function baseMoves(s) {
    const pl = s.turn, b = s.board, out = [];
    const ph = phaseOf(s, pl);
    if (ph === 'place') {
      for (let p = 0; p < 24; p++) if (!b[p]) out.push({ from: -1, to: p });
    } else if (ph === 'fly') {
      const empties = [];
      for (let p = 0; p < 24; p++) if (!b[p]) empties.push(p);
      for (let p = 0; p < 24; p++) if (b[p] === pl) for (const e of empties) out.push({ from: p, to: e });
    } else {
      for (let p = 0; p < 24; p++) if (b[p] === pl) for (const q of ADJ[p]) if (!b[q]) out.push({ from: p, to: q });
    }
    return out;
  }

  // Full legal moves: {from, to, remove} where remove = -1 if no mill formed (or nothing to take).
  function legalMoves(s) {
    if (s.over) return [];
    const pl = s.turn, opp = 3 - pl, out = [];
    for (const m of baseMoves(s)) {
      if (formsMill(s.board, pl, m.to, m.from)) {
        const b2 = s.board.slice();
        if (m.from >= 0) b2[m.from] = 0;
        b2[m.to] = pl;
        const rs = removable(b2, opp);
        if (rs.length) { for (const r of rs) out.push({ from: m.from, to: m.to, remove: r }); }
        else out.push({ from: m.from, to: m.to, remove: -1 });
      } else out.push({ from: m.from, to: m.to, remove: -1 });
    }
    return out;
  }

  function sameMove(a, b) { return a.from === b.from && a.to === b.to && a.remove === b.remove; }

  // Apply a move, returning a NEW state. Checks game end for the next player.
  // opts.noReps skips repetition tracking (used by search for speed).
  function apply(s, m, opts) {
    const n = clone(s);
    const pl = n.turn, opp = 3 - pl;
    if (m.from >= 0) { n.board[m.from] = 0; } else { n.hand[pl]--; n.count[pl]++; }
    n.board[m.to] = pl;
    if (m.remove >= 0) { n.board[m.remove] = 0; n.count[opp]--; }
    n.ply++;
    n.turn = opp;
    const moving = n.hand[1] === 0 && n.hand[2] === 0;
    if (m.remove >= 0 || !moving) n.quiet = 0; else n.quiet++;
    checkEnd(n, opts && opts.noReps);
    return n;
  }

  function checkEnd(n, noReps) {
    const pl = n.turn, opp = 3 - pl;
    if (n.hand[pl] === 0 && n.count[pl] < 3) { n.over = true; n.winner = opp; n.reason = 'pieces'; return; }
    if (baseMoves(n).length === 0) { n.over = true; n.winner = opp; n.reason = 'blocked'; return; }
    if (n.quiet >= DRAW_PLIES) { n.over = true; n.winner = 0; n.reason = 'quiet'; return; }
    if (n.ply >= MAX_PLIES) { n.over = true; n.winner = 0; n.reason = 'cap'; return; }
    if (!noReps) {
      const k = key(n);
      n.reps[k] = (n.reps[k] || 0) + 1;
      if (n.reps[k] >= 3) { n.over = true; n.winner = 0; n.reason = 'repetition'; }
    }
  }

  // ---------- AI ----------
  const WIN = 100000;

  function evaluate(s, me) {
    if (s.over) return s.winner === me ? WIN - s.ply : s.winner === 0 ? 0 : -WIN + s.ply;
    const opp = 3 - me, b = s.board;
    let score = 0;
    const material = (s.count[me] + s.hand[me]) - (s.count[opp] + s.hand[opp]);
    score += material * 120;
    let mob = [0, 0, 0], open2 = [0, 0, 0], closed = [0, 0, 0];
    for (let p = 0; p < 24; p++) {
      const c = b[p];
      if (!c) continue;
      for (const q of ADJ[p]) if (!b[q]) mob[c]++;
    }
    for (const m of MILLS) {
      let a = 0, o = 0, e = 0;
      for (const q of m) { if (b[q] === me) a++; else if (b[q] === opp) o++; else e++; }
      if (a === 3) closed[me]++; else if (o === 3) closed[opp]++;
      if (a === 2 && e === 1) open2[me]++; if (o === 2 && e === 1) open2[opp]++;
    }
    const flyMe = phaseOf(s, me) === 'fly', flyOpp = phaseOf(s, opp) === 'fly';
    if (!flyMe && s.hand[me] === 0) score += mob[me] * 6;
    if (!flyOpp && s.hand[opp] === 0) score -= mob[opp] * 6;
    score += (open2[me] - open2[opp]) * 22;
    score += (closed[me] - closed[opp]) * 14;
    // Point control: junction points (4 neighbours) are strong while placing.
    for (let p = 0; p < 24; p++) {
      if (b[p] === me) score += ADJ[p].length;
      else if (b[p] === opp) score -= ADJ[p].length;
    }
    // Side to move bonus when it has an immediate threat
    if (s.turn === me) score += open2[me] > 0 ? 15 : 0; else score -= open2[opp] > 0 ? 15 : 0;
    return score;
  }

  function orderMoves(moves) {
    // captures first
    return moves.sort((a, b) => (b.remove >= 0) - (a.remove >= 0));
  }

  function search(s, depth, alpha, beta, me, budget) {
    if (s.over || depth === 0) return evaluate(s, me);
    if ((++budget.count & 127) === 0 && Date.now() > budget.deadline) budget.aborted = true;
    if (budget.aborted) return 0;
    const moves = orderMoves(legalMoves(s));
    const maxing = s.turn === me;
    let best = maxing ? -Infinity : Infinity;
    for (const m of moves) {
      const v = search(apply(s, m, { noReps: true }), depth - 1, alpha, beta, me, budget);
      if (maxing) { if (v > best) best = v; if (best > alpha) alpha = best; }
      else { if (v < best) best = v; if (best < beta) beta = best; }
      if (alpha >= beta) break;
    }
    return best;
  }

  const LEVELS = {
    easy: { depth: 1, noise: 90, ms: 200 },
    normal: { depth: 3, noise: 12, ms: 700 },
    hard: { depth: 5, noise: 0, ms: 1200 },
  };

  // Choose a move for the side to move. Iterative deepening up to the level's depth,
  // stopping when the time budget runs out (the last fully searched depth wins).
  // rand: optional RNG () => [0,1).
  function botMove(s, level, rand) {
    rand = rand || Math.random;
    const cfg = LEVELS[level] || LEVELS.normal;
    const me = s.turn;
    let moves = legalMoves(s);
    if (!moves.length) return null;
    for (let i = moves.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [moves[i], moves[j]] = [moves[j], moves[i]]; }
    moves = orderMoves(moves);
    const children = moves.map((m) => apply(s, m));
    const noise = moves.map(() => (rand() - 0.5) * cfg.noise);
    const deadline = Date.now() + cfg.ms;
    let best = moves[0];
    for (let depth = 1; depth <= cfg.depth; depth++) {
      const budget = { deadline, aborted: false, count: 0 };
      let bestV = -Infinity, bestM = null, bestI = -1;
      for (let i = 0; i < moves.length; i++) {
        const ns = children[i];
        let v;
        if (ns.over && ns.winner === 0 && ns.reason === 'repetition') v = evaluate(s, me) > 150 ? -50 : 0;
        else v = search(ns, depth - 1, bestV - cfg.noise - 1, Infinity, me, budget);
        if (budget.aborted) break;
        v += noise[i];
        if (v > bestV) { bestV = v; bestM = moves[i]; bestI = i; }
      }
      if (budget.aborted) break;
      best = bestM;
      // search the previous best first next iteration
      if (bestI > 0) { moves.unshift(moves.splice(bestI, 1)[0]); children.unshift(children.splice(bestI, 1)[0]); noise.unshift(noise.splice(bestI, 1)[0]); }
      if (bestV >= WIN - 1000) break; // forced win found
    }
    return best;
  }

  const api = {
    COORDS, MILLS, ADJ, PIECES, DRAW_PLIES, MAX_PLIES, POINT_NAMES,
    newGame, clone, legalMoves, baseMoves, apply, sameMove, phaseOf, inMill, formsMill, removable, botMove, evaluate, LEVELS,
  };
  if (typeof window !== 'undefined') window.MorrisEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
