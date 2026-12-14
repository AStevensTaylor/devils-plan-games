/*
 * Color Link engine: pure logic + bot AI, no DOM.
 * Board: N x N cells indexed r*N+c. Each colour is a pair of pieces placed at once.
 * A board is "valid" if every placed pair can be joined by a path of at least MIN_CELLS
 * cells (both pieces included), moving orthogonally, with no two paths sharing a cell
 * and no path crossing another piece.
 */
(function () {
  'use strict';

  const N = 6;
  const SIZE = N * N;
  const MIN_CELLS = 6;
  const NCOLORS = 8;
  const WIN_ROUNDS = 3;
  const COLOR_NAMES = ['Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Pink', 'Cyan', 'Orange'];

  const NB = [];
  for (let i = 0; i < SIZE; i++) {
    const r = Math.floor(i / N), c = i % N, l = [];
    if (r > 0) l.push(i - N);
    if (r < N - 1) l.push(i + N);
    if (c > 0) l.push(i - 1);
    if (c < N - 1) l.push(i + 1);
    NB.push(l);
  }
  const rc = (i) => [Math.floor(i / N), i % N];
  const manhattan = (a, b) => { const [r1, c1] = rc(a), [r2, c2] = rc(b); return Math.abs(r1 - r2) + Math.abs(c1 - c2); };
  const adjacent = (a, b) => manhattan(a, b) === 1;
  const cellName = (i) => { const [r, c] = rc(i); return String.fromCharCode(65 + c) + (r + 1); };

  /** Minimum number of cells a path between a and b must use (parity + MIN_CELLS). */
  function minCells(a, b) {
    const d = manhattan(a, b);
    let steps = d;
    while (steps + 1 < MIN_CELLS) steps += 2;
    return steps + 1;
  }

  function newBoard() { return { pairs: [] }; }
  function occupancy(board) {
    const occ = new Int8Array(SIZE).fill(-1);
    board.pairs.forEach((p, k) => { occ[p[0]] = k; occ[p[1]] = k; });
    return occ;
  }
  function colorsLeft(board) { return NCOLORS - board.pairs.length; }
  /** Basic legality: two distinct empty cells and a colour left. Says nothing about solvability. */
  function canPlace(board, a, b) {
    if (colorsLeft(board) <= 0) return false;
    if (!Number.isInteger(a) || !Number.isInteger(b) || a === b) return false;
    if (a < 0 || b < 0 || a >= SIZE || b >= SIZE) return false;
    const occ = occupancy(board);
    return occ[a] < 0 && occ[b] < 0;
  }
  function place(board, a, b) {
    if (!canPlace(board, a, b)) throw new Error('illegal placement');
    return { pairs: board.pairs.concat([[a, b]]) };
  }

  // ---------- Solver ----------
  class Budget extends Error {}

  /** BFS step distance from s to t over cells with used[x]==0 (t allowed even if used). */
  const Q = new Int16Array(SIZE), DIST = new Int16Array(SIZE);
  function bfsDist(used, s, t, limit) {
    if (s === t) return 0;
    DIST.fill(-1); DIST[s] = 0; let h = 0, q = 0; Q[q++] = s;
    while (h < q) {
      const x = Q[h++]; const d = DIST[x];
      if (d >= limit) continue;
      const nb = NB[x];
      for (let k = 0; k < nb.length; k++) {
        const y = nb[k];
        if (y === t) return d + 1;
        if (DIST[y] >= 0 || used[y]) continue;
        DIST[y] = d + 1; Q[q++] = y;
      }
    }
    return Infinity;
  }

  /**
   * Feasibility prune: label free components; each remaining pair's endpoints must touch
   * a common component, and the summed minimum interior cells of pairs assigned to a
   * component must fit. Returns false if certainly impossible.
   */
  const COMP = new Int16Array(SIZE);
  function feasible(used, pairs, rem) {
    COMP.fill(-1); const size = []; let nc = 0;
    for (let i = 0; i < SIZE; i++) {
      if (used[i] || COMP[i] >= 0) continue;
      let h = 0, q = 0; Q[q++] = i; COMP[i] = nc; let s = 0;
      while (h < q) { const x = Q[h++]; s++; for (const y of NB[x]) if (!used[y] && COMP[y] < 0) { COMP[y] = nc; Q[q++] = y; } }
      size.push(s); nc++;
    }
    const need = new Array(nc).fill(0);
    for (const k of rem) {
      const [a, b] = pairs[k];
      const mc = minCells(a, b) - 2;
      // free components touching both endpoints
      const sh = []; let fits = false;
      for (const x of NB[a]) {
        if (used[x]) continue;
        const ca = COMP[x];
        if (sh.indexOf(ca) >= 0) continue;
        let touchesB = false;
        for (const y of NB[b]) if (!used[y] && COMP[y] === ca) { touchesB = true; break; }
        if (!touchesB) continue;
        sh.push(ca);
        if (size[ca] >= mc) fits = true;
      }
      if (!fits) return false;
      if (sh.length === 1) need[sh[0]] += mc;
    }
    // Only enforce the aggregate check when no pair could split between components.
    for (let c = 0; c < nc; c++) if (need[c] > size[c]) return false;
    return true;
  }

  /**
   * solve(board, budget) -> { status: 'solved', paths } | { status: 'impossible' } | { status: 'unknown' }
   * paths[k] is the cell list from pairs[k][0] to pairs[k][1].
   */
  function solve(board, budget, opts) {
    const prune = !(opts && opts.noPrune); // noPrune is for testing the pruning's soundness
    const pairs = board.pairs;
    budget = budget || 200000;
    let nodes = 0;
    const used = new Uint8Array(SIZE);
    for (const [a, b] of pairs) { used[a] = 1; used[b] = 1; }
    const paths = new Array(pairs.length);
    let free = SIZE - 2 * pairs.length;
    const all = pairs.map((_, k) => k);
    if (prune && !feasible(used, pairs, all)) return { status: 'impossible' };
    let sumMin = 0; for (const [a, b] of pairs) sumMin += minCells(a, b) - 2;
    if (sumMin > free) return { status: 'impossible' };

    function pickPair(rem) {
      // most constrained first: largest (BFS shortest-path) / fewest exits
      let best = rem[0], bestScore = -Infinity;
      for (const k of rem) {
        const [a, b] = pairs[k];
        let exits = 0; for (const x of NB[a]) if (!used[x]) exits++;
        let exitsB = 0; for (const x of NB[b]) if (!used[x]) exitsB++;
        const score = -Math.min(exits, exitsB) * 10 + minCells(a, b);
        if (score > bestScore) { bestScore = score; best = k; }
      }
      return best;
    }

    function rec(rem, freeLeft) {
      if (rem.length === 0) return true;
      const k = pickPair(rem);
      const others = rem.filter((x) => x !== k);
      let othersMin = 0; for (const o of others) othersMin += minCells(pairs[o][0], pairs[o][1]) - 2;
      const [a, b] = pairs[k];
      const lo = minCells(a, b);
      const hi = freeLeft - othersMin + 2;
      const path = [a];
      for (let L = lo; L <= hi; L += 2) {
        if (dfs(a, b, L, path, others, freeLeft)) { paths[k] = path.slice(); return true; }
      }
      return false;
    }

    function dfs(tip, b, L, path, others, freeLeft) {
      if (++nodes > budget) throw new Budget();
      const remain = L - path.length; // cells still to add, including b
      for (const y of NB[tip]) {
        if (y === b) {
          if (remain === 1) {
            path.push(b);
            const interior = path.length - 2;
            if ((!prune || feasible(used, pairs, others)) && rec(others, freeLeft - interior)) return true;
            path.pop();
          }
          continue;
        }
        if (used[y] || remain <= 1) continue;
        const d = bfsDist(used, y, b, remain - 1);
        if (d > remain - 1) continue;
        used[y] = 1; path.push(y);
        if (dfs(y, b, L, path, others, freeLeft)) return true;
        path.pop(); used[y] = 0;
      }
      return false;
    }

    try {
      const ok = rec(all, free);
      return ok ? { status: 'solved', paths: paths.map((p) => p.slice()) } : { status: 'impossible' };
    } catch (e) {
      if (e instanceof Budget) return { status: 'unknown' };
      throw e;
    }
  }

  /** Validate a player's proof. paths: array (by colour) of cell lists. */
  function validateSolution(board, paths) {
    const occ = occupancy(board);
    const seen = new Int8Array(SIZE).fill(-1);
    for (let k = 0; k < board.pairs.length; k++) {
      const [a, b] = board.pairs[k];
      const p = paths && paths[k];
      const nm = COLOR_NAMES[k];
      if (!p || p.length < 2) return { ok: false, color: k, reason: nm + ' is not connected.' };
      const ends = (p[0] === a && p[p.length - 1] === b) || (p[0] === b && p[p.length - 1] === a);
      if (!ends) return { ok: false, color: k, reason: nm + ' path does not join its two pieces.' };
      if (p.length < MIN_CELLS) return { ok: false, color: k, reason: nm + ' path is only ' + p.length + ' cells (needs ' + MIN_CELLS + ').' };
      for (let i = 0; i < p.length; i++) {
        const x = p[i];
        if (!Number.isInteger(x) || x < 0 || x >= SIZE) return { ok: false, color: k, reason: 'Bad cell.' };
        if (i > 0 && !adjacent(p[i - 1], x)) return { ok: false, color: k, reason: nm + ' path jumps.' };
        if (seen[x] >= 0) return { ok: false, color: k, reason: nm + ' path overlaps another path.' };
        if (occ[x] >= 0 && occ[x] !== k) return { ok: false, color: k, reason: nm + ' path crosses another piece.' };
        if (occ[x] === k && i !== 0 && i !== p.length - 1) return { ok: false, color: k, reason: nm + ' path loops through its own piece.' };
        seen[x] = k;
      }
    }
    return { ok: true };
  }

  // ---------- Bots ----------
  const LEVELS = {
    easy:   { cands: 14, budget: 2500,  look: 0,  samples: 0,  judge: 1500,  unknownChallenge: 0.25 },
    normal: { cands: 40, budget: 15000, look: 6,  samples: 12, judge: 20000, unknownChallenge: 0.5 },
    hard:   { cands: 90, budget: 40000, look: 12, samples: 28, judge: 120000, unknownChallenge: 0.7 },
  };
  const PROOF_BUDGET = 600000;

  function shuffle(arr, rng) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  function allCandidates(board) {
    const occ = occupancy(board); const empty = [];
    for (let i = 0; i < SIZE; i++) if (occ[i] < 0) empty.push(i);
    const out = [];
    for (let i = 0; i < empty.length; i++) for (let j = i + 1; j < empty.length; j++) out.push([empty[i], empty[j]]);
    return out;
  }

  /** Count how many sampled opponent replies are provably valid (lower = better for us). */
  function replyPressure(board, samples, budget, rng) {
    if (colorsLeft(board) <= 0) return 0;
    const cands = shuffle(allCandidates(board), rng).slice(0, samples * 3);
    let valid = 0, tried = 0;
    for (const [a, b] of cands) {
      if (tried >= samples) break;
      const nb = place(board, a, b);
      const r = solve(nb, budget);
      tried++;
      if (r.status === 'solved') valid++;
    }
    return tried ? valid / tried : 0;
  }

  /**
   * botMove(board, level, rng) -> { a, b, bluff } . bluff=true means the bot could not
   * verify a valid placement and is placing in hope you won't challenge.
   */
  function botMove(board, level, rng) {
    rng = rng || Math.random;
    const L = LEVELS[level] || LEVELS.normal;
    const all = shuffle(allCandidates(board), rng);
    // Prefer pairs whose minimum path is short-ish (cheap on space) but not trivial.
    const scored = all.map((p) => ({ p, m: minCells(p[0], p[1]) + rng() * 2 }));
    scored.sort((x, y) => x.m - y.m);
    const pool = scored.slice(0, Math.max(L.cands * 3, 60)).map((s) => s.p);
    const valid = [], unknown = [];
    for (const [a, b] of shuffle(pool, rng)) {
      if (valid.length >= L.cands) break;
      const r = solve(place(board, a, b), L.budget);
      if (r.status === 'solved') valid.push([a, b]);
      else if (r.status === 'unknown') unknown.push([a, b]);
    }
    // widen search if nothing found in the pool
    if (!valid.length) {
      for (const [a, b] of all.slice(0, L.cands * 4)) {
        const r = solve(place(board, a, b), L.budget);
        if (r.status === 'solved') { valid.push([a, b]); break; }
        if (r.status === 'unknown') unknown.push([a, b]);
      }
    }
    if (valid.length) {
      if (!L.look) return { a: valid[0][0], b: valid[0][1], bluff: false };
      let best = valid[0], bestP = Infinity;
      for (const m of valid.slice(0, L.look)) {
        const p = replyPressure(place(board, m[0], m[1]), L.samples, Math.min(L.budget, 8000), rng) + rng() * 0.05;
        if (p < bestP) { bestP = p; best = m; }
      }
      return { a: best[0], b: best[1], bluff: false };
    }
    const pick = unknown.length ? unknown[0] : (all[0] || null);
    if (!pick) return null;
    return { a: pick[0], b: pick[1], bluff: true };
  }

  /** Should the bot claim the current board impossible? */
  function botChallenge(board, level, rng) {
    rng = rng || Math.random;
    const L = LEVELS[level] || LEVELS.normal;
    if (colorsLeft(board) <= 0) return true;
    const r = solve(board, L.judge);
    if (r.status === 'impossible') return true;
    if (r.status === 'solved') return false;
    return rng() < L.unknownChallenge;
  }

  /** The bot tries to prove a board it was challenged on. */
  function botProve(board) { return solve(board, PROOF_BUDGET); }

  const api = {
    N, SIZE, MIN_CELLS, NCOLORS, WIN_ROUNDS, COLOR_NAMES, NB, LEVELS, PROOF_BUDGET,
    rc, manhattan, adjacent, cellName, minCells, newBoard, occupancy, colorsLeft, canPlace, place,
    solve, validateSolution, botMove, botChallenge, botProve, allCandidates,
  };
  if (typeof window !== 'undefined') window.ColorLinkEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
