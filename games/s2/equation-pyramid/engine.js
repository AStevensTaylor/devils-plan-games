/* Equation Pyramid — pure game logic + bot AI (no DOM). */
(function () {
  'use strict';

  const OPS = ['+', '-', '×', '÷'];
  const ROW_SIZES = [1, 2, 3, 4]; // pyramid rows, top to bottom (10 tiles)
  const LETTERS = 'ABCDEFGHIJ';
  const TARGET_MIN = 1, TARGET_MAX = 60;
  const MIN_SOLUTIONS = 2, MAX_SOLUTIONS = 7;

  const SCORE = { correct: 1, wrong: -1, repeat: -1, doneRight: 3, doneWrong: -1 };

  const DIFFICULTY = {
    easy:   { label: 'Easy',   findMeanSec: 16, mistake: 0.10, idleDone: 18, wrongDoneP: 0.12 },
    normal: { label: 'Normal', findMeanSec: 10, mistake: 0.05, idleDone: 22, wrongDoneP: 0.08 },
    hard:   { label: 'Hard',   findMeanSec: 6,  mistake: 0.02, idleDone: 26, wrongDoneP: 0.05 },
  };

  // ---------- exact rational arithmetic ----------
  const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) { [a, b] = [b, a % b]; } return a || 1; };
  const R = (n, d = 1) => { if (d < 0) { n = -n; d = -d; } const g = gcd(n, d); return { n: n / g, d: d / g }; };
  function apply(x, op, y) {
    switch (op) {
      case '+': return R(x.n * y.d + y.n * x.d, x.d * y.d);
      case '-': return R(x.n * y.d - y.n * x.d, x.d * y.d);
      case '×': return R(x.n * y.n, x.d * y.d);
      case '÷': return R(x.n * y.d, x.d * y.n); // tile numbers are 1..9 so y != 0
    }
    throw new Error('bad op ' + op);
  }
  const isHigh = (op) => op === '×' || op === '÷';

  /** Evaluate three tiles in order. First tile's operator is ignored. × ÷ bind tighter than + −. Returns rational. */
  function evalTiles(t1, t2, t3) {
    const a = R(t1.n), b = R(t2.n), c = R(t3.n);
    if (isHigh(t3.op) && !isHigh(t2.op)) return apply(a, t2.op, apply(b, t3.op, c));
    return apply(apply(a, t2.op, b), t3.op, c);
  }
  const ratStr = (r) => (r.d === 1 ? String(r.n) : r.n + '/' + r.d);
  function exprStr(board, idxs) {
    return idxs.map((i, k) => (k === 0 ? '' : ' ' + board[i].op + ' ') + board[i].n).join('');
  }
  const keyOf = (idxs) => idxs.slice().sort((a, b) => a - b).join(',');

  const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

  /** Map integer value -> Map(key -> example ordering) over all 3-tile sets of the board. */
  function valueIndex(board) {
    const idx = new Map();
    for (let i = 0; i < board.length; i++)
      for (let j = i + 1; j < board.length; j++)
        for (let k = j + 1; k < board.length; k++) {
          const s = [i, j, k];
          for (const p of PERMS) {
            const ord = [s[p[0]], s[p[1]], s[p[2]]];
            const v = evalTiles(board[ord[0]], board[ord[1]], board[ord[2]]);
            if (v.d !== 1) continue;
            if (!idx.has(v.n)) idx.set(v.n, new Map());
            const m = idx.get(v.n), key = keyOf(s);
            if (!m.has(key)) m.set(key, ord);
          }
        }
    return idx;
  }

  function solutionsFor(board, target) {
    return valueIndex(board).get(target) || new Map();
  }

  function genBoard(rng) {
    const b = [];
    for (let i = 0; i < 10; i++) b.push({ op: OPS[Math.floor(rng() * 4)], n: 1 + Math.floor(rng() * 9) });
    return b;
  }

  /** Generate a board + target with MIN..MAX distinct solution sets. */
  function genRound(rng) {
    rng = rng || Math.random;
    for (let tries = 0; tries < 500; tries++) {
      const board = genBoard(rng);
      const idx = valueIndex(board);
      const cands = [];
      for (const [v, m] of idx) if (v >= TARGET_MIN && v <= TARGET_MAX && m.size >= MIN_SOLUTIONS && m.size <= MAX_SOLUTIONS) cands.push(v);
      if (!cands.length) continue;
      const target = cands[Math.floor(rng() * cands.length)];
      return { board, target, solutions: idx.get(target) };
    }
    throw new Error('could not generate round');
  }

  // ---------- game state ----------
  function createGame(opts) {
    opts = opts || {};
    return {
      rounds: opts.rounds || 6,
      roundSec: opts.roundSec || 90,
      maxTiebreaks: 3,
      players: (opts.names || ['You', 'Bot']).map((name) => ({ name, score: 0 })),
      roundNo: 0,
      round: null,
      over: false,
      history: [],
    };
  }

  function startRound(g, rng) {
    const r = genRound(rng);
    g.roundNo++;
    g.round = {
      no: g.roundNo, board: r.board, target: r.target, solutions: r.solutions,
      claimed: new Map(), // key -> playerIdx
      doneUsed: g.players.map(() => false),
      ended: false, endReason: null,
    };
    return g.round;
  }

  function remaining(round) { let n = 0; for (const k of round.solutions.keys()) if (!round.claimed.has(k)) n++; return n; }

  /** Player claims a 3-tile ordered equation. Returns {kind, delta, value}. */
  function submit(g, p, idxs) {
    const r = g.round;
    if (!r || r.ended) return { kind: 'closed', delta: 0 };
    if (!Array.isArray(idxs) || idxs.length !== 3 || new Set(idxs).size !== 3 || idxs.some((i) => !(i >= 0 && i < 10)))
      return { kind: 'invalid', delta: 0 };
    const v = evalTiles(r.board[idxs[0]], r.board[idxs[1]], r.board[idxs[2]]);
    const key = keyOf(idxs);
    let kind;
    if (v.d !== 1 || v.n !== r.target) kind = 'wrong';
    else if (r.claimed.has(key)) kind = 'repeat';
    else { kind = 'correct'; r.claimed.set(key, p); }
    const delta = SCORE[kind];
    g.players[p].score += delta;
    return { kind, delta, value: v, by: kind === 'repeat' ? r.claimed.get(key) : p };
  }

  /** Player calls "Done!" (claims no answers remain). */
  function callDone(g, p) {
    const r = g.round;
    if (!r || r.ended) return { kind: 'closed', delta: 0 };
    if (r.doneUsed[p]) return { kind: 'used', delta: 0 };
    r.doneUsed[p] = true;
    const left = remaining(r);
    if (left === 0) {
      g.players[p].score += SCORE.doneRight;
      endRound(g, 'done');
      return { kind: 'doneRight', delta: SCORE.doneRight, left };
    }
    g.players[p].score += SCORE.doneWrong;
    if (r.doneUsed.every(Boolean)) endRound(g, 'allDoneUsed');
    return { kind: 'doneWrong', delta: SCORE.doneWrong, left };
  }

  function endRound(g, reason) {
    const r = g.round;
    if (!r || r.ended) return;
    r.ended = true; r.endReason = reason;
    g.history.push({ no: r.no, target: r.target, total: r.solutions.size, claimed: r.claimed.size, reason, scores: g.players.map((x) => x.score) });
    const regular = g.roundNo >= g.rounds;
    if (regular) {
      const top = Math.max(...g.players.map((x) => x.score));
      const leaders = g.players.filter((x) => x.score === top).length;
      if (leaders === 1 || g.roundNo >= g.rounds + g.maxTiebreaks) g.over = true;
    }
  }

  function isTiebreak(g) { return g.roundNo > g.rounds; }

  function winners(g) {
    const top = Math.max(...g.players.map((x) => x.score));
    return g.players.map((x, i) => (x.score === top ? i : -1)).filter((i) => i >= 0);
  }

  // ---------- bot ----------
  function newBotMind() { return { found: new Set(), idle: 0 }; }

  /**
   * One ~1-second "thinking" tick for bot p. Returns {type:'submit', idxs} | {type:'done'} | {type:'wait'}.
   * The bot only knows solutions it has "found"; it gives up and calls Done after enough idle time.
   */
  function botTick(g, p, mind, diffKey, rng) {
    rng = rng || Math.random;
    const d = DIFFICULTY[diffKey] || DIFFICULTY.normal;
    const r = g.round;
    if (!r || r.ended) return { type: 'wait' };
    // Ready-to-claim known solution?
    for (const k of mind.found) if (!r.claimed.has(k)) return { type: 'submit', idxs: r.solutions.get(k).slice() };
    // Notice solutions others already claimed (it hears them announced)
    for (const k of r.claimed.keys()) mind.found.add(k);
    const unknown = [...r.solutions.keys()].filter((k) => !mind.found.has(k));
    if (unknown.length && rng() < 1 / d.findMeanSec) {
      const k = unknown[Math.floor(rng() * unknown.length)];
      mind.found.add(k); mind.idle = 0;
      return { type: 'submit', idxs: r.solutions.get(k).slice() };
    }
    if (rng() < d.mistake / 4) {
      // Miscalculation: submit a random non-solution triple.
      for (let t = 0; t < 50; t++) {
        const idxs = shuffleIdx(rng).slice(0, 3);
        const v = evalTiles(r.board[idxs[0]], r.board[idxs[1]], r.board[idxs[2]]);
        if (!(v.d === 1 && v.n === r.target)) return { type: 'submit', idxs };
      }
    }
    mind.idle++;
    if (!r.doneUsed[p]) {
      if (!unknown.length && rng() < 0.35) return { type: 'done' };
      if (unknown.length && mind.idle > d.idleDone && rng() < d.wrongDoneP) return { type: 'done' };
    }
    return { type: 'wait' };
  }
  function shuffleIdx(rng) {
    const a = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  const api = {
    OPS, ROW_SIZES, LETTERS, SCORE, DIFFICULTY, TARGET_MIN, TARGET_MAX, MIN_SOLUTIONS, MAX_SOLUTIONS,
    evalTiles, ratStr, exprStr, keyOf, valueIndex, solutionsFor, genBoard, genRound,
    createGame, startRound, submit, callDone, endRound, remaining, isTiebreak, winners,
    newBotMind, botTick,
  };
  if (typeof window !== 'undefined') window.EquationPyramidEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
