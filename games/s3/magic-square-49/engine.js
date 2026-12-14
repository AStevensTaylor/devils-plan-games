/* Magic Square 49 — pure logic (no DOM). Works in the browser (window.MagicSquareEngine) and Node (module.exports). */
(function () {
  'use strict';
  const N = 7, SIZE = 49, TARGET = 175;

  // 16 lines: 7 rows, 7 columns, 2 diagonals.
  const LINES = [];
  for (let r = 0; r < N; r++) LINES.push({ kind: 'row', i: r, cells: Array.from({ length: N }, (_, c) => r * N + c) });
  for (let c = 0; c < N; c++) LINES.push({ kind: 'col', i: c, cells: Array.from({ length: N }, (_, r) => r * N + c) });
  LINES.push({ kind: 'diag', i: 0, cells: Array.from({ length: N }, (_, k) => k * N + k) });
  LINES.push({ kind: 'anti', i: 0, cells: Array.from({ length: N }, (_, k) => k * N + (N - 1 - k)) });

  const DIFFICULTIES = {
    easy:   { key: 'easy',   label: 'Novice',  blanks: 14, minutes: 10, hints: 3 },
    medium: { key: 'medium', label: 'Adept',   blanks: 25, minutes: 20, hints: 3 },
    hard:   { key: 'hard',   label: 'Master',  blanks: 36, minutes: 40, hints: 2 },
    divine: { key: 'divine', label: 'Divine Test', blanks: 49, minutes: 60, hints: 1 },
  };
  const HINT_PENALTY = 120; // seconds taken off the clock per hint

  const mod = (a, m) => ((a % m) + m) % m;
  const rint = (rng, n) => Math.floor(rng() * n);
  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = rint(rng, i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  function isMagic(sq) {
    if (!sq || sq.length !== SIZE) return false;
    const seen = new Set(sq);
    if (seen.size !== SIZE) return false;
    for (let v = 1; v <= SIZE; v++) if (!seen.has(v)) return false;
    return LINES.every((L) => L.cells.reduce((s, i) => s + sq[i], 0) === TARGET);
  }

  /**
   * Random 7x7 magic square. Each cell = 7*S(a*r+b*c+e) + T(d*r+f*c+g) + 1, where S and T are random
   * permutations of 0..6. With a,b,d,f,a±b,d±f non-zero mod 7 and af-bd non-zero mod 7, every row,
   * column and both diagonals hold each "high" digit and each "low" digit exactly once => sum 175.
   * Finally a random symmetry of the square is applied. Verified with isMagic; retries otherwise.
   */
  function generateSquare(rng) {
    rng = rng || Math.random;
    for (let tries = 0; tries < 1000; tries++) {
      const a = 1 + rint(rng, 6), b = 1 + rint(rng, 6), d = 1 + rint(rng, 6), f = 1 + rint(rng, 6);
      if (mod(a + b, 7) === 0 || mod(a - b, 7) === 0 || mod(d + f, 7) === 0 || mod(d - f, 7) === 0) continue;
      if (mod(a * f - b * d, 7) === 0) continue;
      const e = rint(rng, 7), g = rint(rng, 7);
      const S = shuffle([0, 1, 2, 3, 4, 5, 6], rng), T = shuffle([0, 1, 2, 3, 4, 5, 6], rng);
      let sq = new Array(SIZE);
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        sq[r * N + c] = 7 * S[mod(a * r + b * c + e, 7)] + T[mod(d * r + f * c + g, 7)] + 1;
      }
      sq = applySymmetry(sq, rint(rng, 8));
      if (isMagic(sq)) return sq;
    }
    throw new Error('could not generate magic square');
  }

  function applySymmetry(sq, k) {
    const out = new Array(SIZE);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      let rr = r, cc = c;
      if (k & 1) cc = N - 1 - cc;
      if (k & 2) rr = N - 1 - rr;
      if (k & 4) { const t = rr; rr = cc; cc = t; }
      out[rr * N + cc] = sq[r * N + c];
    }
    return out;
  }

  function newGame(diffKey, rng) {
    rng = rng || Math.random;
    const diff = DIFFICULTIES[diffKey] || DIFFICULTIES.medium;
    const solution = generateSquare(rng);
    const blanks = new Set(shuffle(Array.from({ length: SIZE }, (_, i) => i), rng).slice(0, diff.blanks));
    const givens = solution.map((_, i) => !blanks.has(i));
    const board = solution.map((v, i) => (givens[i] ? v : 0));
    const tray = solution.filter((_, i) => !givens[i]).sort((x, y) => x - y);
    return { diff: diff.key, solution, givens, board, tray, hintsLeft: diff.hints, hintsUsed: 0, moves: 0 };
  }

  function removeFromTray(st, v) { const k = st.tray.indexOf(v); if (k >= 0) st.tray.splice(k, 1); return k >= 0; }
  function addToTray(st, v) { if (!v) return; st.tray.push(v); st.tray.sort((x, y) => x - y); }

  /** Put number v into cell idx. v may come from the tray or from another (non-given) cell. */
  function setCell(st, idx, v) {
    if (idx < 0 || idx >= SIZE || st.givens[idx]) return false;
    if (st.board[idx] === v) return true;
    const from = st.board.indexOf(v);
    if (from >= 0) {
      if (st.givens[from]) return false;
      // move: swap with what was in idx (that number goes to `from`)
      st.board[from] = st.board[idx];
      st.board[idx] = v;
    } else {
      if (!removeFromTray(st, v)) return false;
      addToTray(st, st.board[idx]);
      st.board[idx] = v;
    }
    st.moves++;
    return true;
  }

  function clearCell(st, idx) {
    if (idx < 0 || idx >= SIZE || st.givens[idx] || !st.board[idx]) return false;
    addToTray(st, st.board[idx]);
    st.board[idx] = 0;
    st.moves++;
    return true;
  }

  function swapCells(st, i, j) {
    if (i === j || st.givens[i] || st.givens[j]) return false;
    const t = st.board[i]; st.board[i] = st.board[j]; st.board[j] = t;
    st.moves++;
    return true;
  }

  function clearAll(st) { for (let i = 0; i < SIZE; i++) if (!st.givens[i] && st.board[i]) clearCell(st, i); }

  function lineInfo(board) {
    return LINES.map((L) => {
      let sum = 0, filled = 0;
      for (const i of L.cells) if (board[i]) { sum += board[i]; filled++; }
      let state = 'open';
      if (filled === N) state = sum === TARGET ? 'ok' : 'bad';
      else if (sum >= TARGET) state = 'bad'; // remaining cells need at least 1 each
      else {
        // impossible if even the smallest/largest missing numbers can't reach 175
        const need = TARGET - sum, missing = N - filled;
        const lo = (missing * (missing + 1)) / 2, hi = missing * SIZE - (missing * (missing - 1)) / 2;
        if (need < lo || need > hi) state = 'bad';
      }
      return { kind: L.kind, i: L.i, cells: L.cells, sum, filled, state };
    });
  }

  function status(st) {
    const info = lineInfo(st.board);
    const full = st.board.every((v) => v > 0);
    const okLines = info.filter((l) => l.state === 'ok').length;
    const badLines = info.filter((l) => l.state === 'bad').length;
    return { full, solved: full && okLines === LINES.length, okLines, badLines, lines: info };
  }

  /** Reveal one cell from the generator's own solution. Returns {idx, value} or null. */
  function hint(st, rng) {
    if (st.hintsLeft <= 0) return null;
    rng = rng || Math.random;
    const wrong = [];
    for (let i = 0; i < SIZE; i++) if (!st.givens[i] && st.board[i] !== st.solution[i]) wrong.push(i);
    if (!wrong.length) return null;
    // prefer empty cells, then wrong ones
    const empty = wrong.filter((i) => !st.board[i]);
    const pool = empty.length ? empty : wrong;
    const idx = pool[rint(rng, pool.length)];
    const value = st.solution[idx];
    // If value currently sits elsewhere, pull it back to the tray first so the hinted cell is final.
    const from = st.board.indexOf(value);
    if (from >= 0) clearCell(st, from);
    if (!setCell(st, idx, value)) return null;
    st.givens[idx] = true; // locked
    st.hintsLeft--; st.hintsUsed++;
    return { idx, value };
  }

  /** Invariant: board non-zero values + tray = 1..49 each exactly once; givens match solution. */
  function checkInvariants(st) {
    const all = st.board.filter((v) => v > 0).concat(st.tray);
    if (all.length !== SIZE) return 'count ' + all.length;
    const s = new Set(all);
    for (let v = 1; v <= SIZE; v++) if (!s.has(v)) return 'missing ' + v;
    for (let i = 0; i < SIZE; i++) if (st.givens[i] && st.board[i] !== st.solution[i]) return 'given changed at ' + i;
    for (let k = 1; k < st.tray.length; k++) if (st.tray[k - 1] >= st.tray[k]) return 'tray unsorted';
    return null;
  }

  /** Glyph numerals: n -> [high, low] base-7 digits of n-1, so n = 7*high + low + 1. */
  const glyphDigits = (n) => [Math.floor((n - 1) / 7), (n - 1) % 7];

  const API = {
    N, SIZE, TARGET, LINES, DIFFICULTIES, HINT_PENALTY,
    isMagic, generateSquare, applySymmetry, newGame, setCell, clearCell, swapCells, clearAll,
    lineInfo, status, hint, checkInvariants, glyphDigits, shuffle,
  };
  if (typeof window !== 'undefined') window.MagicSquareEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
