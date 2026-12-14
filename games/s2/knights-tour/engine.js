/* Knight's Tour engine: pure logic, no DOM. */
(function () {
  'use strict';

  const DELTAS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
  const STAGES = [
    { n: 6, seconds: 180 },
    { n: 7, seconds: 300 },
    { n: 8, seconds: 420 },
  ];
  const HINT_COST = 20; // seconds

  function neighbors(n, sq) {
    const r = Math.floor(sq / n), c = sq % n, out = [];
    for (const [dr, dc] of DELTAS) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < n && cc >= 0 && cc < n) out.push(rr * n + cc);
    }
    return out;
  }

  function isKnightMove(n, a, b) {
    return neighbors(n, a).indexOf(b) !== -1;
  }

  function sqName(n, sq) {
    const r = Math.floor(sq / n), c = sq % n;
    return String.fromCharCode(97 + c) + (n - r);
  }

  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Try to complete a tour from a partial path (array of squares, non-empty).
   * Warnsdorff ordering + bounded backtracking. Returns full path or null.
   */
  function solveFrom(n, path, opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    let budget = opts.budget || 20000;
    const N = n * n;
    const visited = new Uint8Array(N);
    for (const s of path) visited[s] = 1;
    const p = path.slice();
    const nb = [];
    for (let i = 0; i < N; i++) nb.push(neighbors(n, i));
    const degree = (s) => { let d = 0; for (const t of nb[s]) if (!visited[t]) d++; return d; };

    function rec() {
      if (p.length === N) return true;
      if (--budget <= 0) return false;
      const cur = p[p.length - 1];
      const cands = nb[cur].filter((t) => !visited[t]).map((t) => ({ t, d: degree(t), k: rng() }));
      cands.sort((x, y) => x.d - y.d || x.k - y.k);
      for (const c of cands) {
        visited[c.t] = 1; p.push(c.t);
        if (rec()) return true;
        visited[c.t] = 0; p.pop();
        if (budget <= 0) return false;
      }
      return false;
    }
    return rec() ? p : null;
  }

  function solve(n, start, rng) {
    rng = rng || Math.random;
    for (let attempt = 0; attempt < 20; attempt++) {
      const res = solveFrom(n, [start], { rng, budget: 20000 });
      if (res) return res;
    }
    return null;
  }

  /** Pick a random start square from which a tour provably exists; returns {start, solution}. */
  function pickStart(n, rng) {
    rng = rng || Math.random;
    for (let tries = 0; tries < 200; tries++) {
      const s = Math.floor(rng() * n * n);
      // Odd boards: a tour must start on the majority (corner) colour.
      if (n % 2 === 1) { const r = Math.floor(s / n), c = s % n; if ((r + c) % 2 !== 0) continue; }
      const sol = solve(n, s, rng);
      if (sol) return { start: s, solution: sol };
    }
    const sol = solve(n, 0, rng);
    return { start: 0, solution: sol };
  }

  function createStage(stageIndex, rng) {
    const st = STAGES[stageIndex];
    const { start, solution } = pickStart(st.n, rng);
    return { stage: stageIndex, n: st.n, seconds: st.seconds, start, path: [start], solution, hints: 0, undos: 0 };
  }

  function legalMoves(s) {
    const cur = s.path[s.path.length - 1];
    const used = new Set(s.path);
    return neighbors(s.n, cur).filter((t) => !used.has(t));
  }

  function isComplete(s) { return s.path.length === s.n * s.n; }
  function isStuck(s) { return !isComplete(s) && legalMoves(s).length === 0; }

  /** Returns a new state or null if illegal. */
  function move(s, sq) {
    if (legalMoves(s).indexOf(sq) === -1) return null;
    return Object.assign({}, s, { path: s.path.concat([sq]) });
  }
  function undo(s) {
    if (s.path.length <= 1) return s;
    return Object.assign({}, s, { path: s.path.slice(0, -1), undos: s.undos + 1 });
  }
  function reset(s) {
    return Object.assign({}, s, { path: [s.start] });
  }

  /**
   * Hint: { type: 'move', sq } if the current path can still be completed,
   * { type: 'undo', keep } = length of the longest prefix that is known to be completable.
   */
  function hint(s, rng) {
    rng = rng || Math.random;
    for (let a = 0; a < 6; a++) {
      const sol = solveFrom(s.n, s.path, { rng, budget: 15000 });
      if (sol) return { type: 'move', sq: sol[s.path.length], solution: sol };
    }
    // Find longest prefix that matches a known-good tour; fall back to the stored solution.
    let keep = 1;
    for (let k = s.path.length - 1; k >= 1; k--) {
      const sol = solveFrom(s.n, s.path.slice(0, k), { rng, budget: 15000 });
      if (sol) { keep = k; return { type: 'undo', keep, solution: sol }; }
    }
    return { type: 'undo', keep: 1, solution: s.solution };
  }

  function validTour(n, path) {
    if (path.length !== n * n) return false;
    const seen = new Set();
    for (let i = 0; i < path.length; i++) {
      if (path[i] < 0 || path[i] >= n * n || seen.has(path[i])) return false;
      seen.add(path[i]);
      if (i > 0 && !isKnightMove(n, path[i - 1], path[i])) return false;
    }
    return true;
  }

  /** Pieces won: 10 for clearing all three stages; failure keeps only 1 Piece. */
  function reward(stagesCleared) { return stagesCleared === STAGES.length ? 10 : 0; }

  const api = { DELTAS, STAGES, HINT_COST, neighbors, isKnightMove, sqName, mulberry, solveFrom, solve, pickStart,
    createStage, legalMoves, isComplete, isStuck, move, undo, reset, hint, validTour, reward };
  if (typeof window !== 'undefined') window.KnightsTourEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
