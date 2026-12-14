/*
 * Blind Gomoku engine: pure game logic + bot AI (no DOM).
 * Cells: -1 empty, 0 = first player's tile, 1 = second player's tile.
 * The board the players SEE only shows "occupied"; owners live here only.
 */
(function () {
  'use strict';

  const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
  const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  function newGame(opts) {
    opts = opts || {};
    const size = opts.size || 9;
    const cells = new Array(size * size).fill(-1);
    return { size, cells, turn: opts.first === 1 ? 1 : 0, history: [], winner: null, winLine: null, draw: false, over: false };
  }

  function rc(idx, size) { return [Math.floor(idx / size), idx % size]; }
  function coord(idx, size) { const [r, c] = rc(idx, size); return COLS[c] + (size - r); }

  function legalMoves(s) {
    if (s.over) return [];
    const out = [];
    for (let i = 0; i < s.cells.length; i++) if (s.cells[i] === -1) out.push(i);
    return out;
  }

  /** Longest run (>=5) through idx for player p, as list of indexes, or null. */
  function findLine(cells, size, idx, p) {
    const [r0, c0] = rc(idx, size);
    for (const [dr, dc] of DIRS) {
      const line = [idx];
      for (const sgn of [1, -1]) {
        let r = r0 + dr * sgn, c = c0 + dc * sgn;
        while (r >= 0 && r < size && c >= 0 && c < size && cells[r * size + c] === p) {
          line.push(r * size + c); r += dr * sgn; c += dc * sgn;
        }
      }
      if (line.length >= 5) return line.sort((a, b) => a - b);
    }
    return null;
  }

  /** Does player p have five-in-a-row anywhere? Returns a line or null. */
  function anyFive(cells, size, p) {
    for (let i = 0; i < cells.length; i++) if (cells[i] === p) { const l = findLine(cells, size, i, p); if (l) return l; }
    return null;
  }

  function play(s, idx) {
    if (s.over) throw new Error('game over');
    if (!(idx >= 0 && idx < s.cells.length) || s.cells[idx] !== -1) throw new Error('illegal move ' + idx);
    const p = s.turn;
    s.cells[idx] = p;
    s.history.push({ idx, p });
    const line = findLine(s.cells, s.size, idx, p);
    if (line) { s.winner = p; s.winLine = line; s.over = true; return { win: true, line, player: p }; }
    if (s.history.length === s.cells.length) { s.draw = true; s.over = true; return { draw: true, player: p }; }
    s.turn = 1 - p;
    return { player: p };
  }

  // ---------------- Bot memory + AI ----------------
  const LEVELS = {
    easy:   { forget: 0.07,  wrong: 0.45, noise: 0.35, defend: 0.75 },
    normal: { forget: 0.035, wrong: 0.35, noise: 0.12, defend: 0.9 },
    hard:   { forget: 0.012, wrong: 0.25, noise: 0.04, defend: 0.95 },
    perfect:{ forget: 0,     wrong: 0,    noise: 0.02, defend: 0.95 },
  };
  const UNKNOWN = 2;

  function createMemory(level) {
    return { cfg: LEVELS[level] || LEVELS.normal, belief: new Map() };
  }
  /** The bot watches a tile being placed and knows (for now) whose it is. */
  function observe(mem, idx, owner) { mem.belief.set(idx, owner); }
  /** Memory fades. The last `keep` placed tiles are always remembered. */
  function decay(mem, s, rng, keep) {
    const protect = new Set(s.history.slice(-(keep || 2)).map((m) => m.idx));
    for (const [idx, v] of mem.belief) {
      if (v === UNKNOWN || protect.has(idx)) continue;
      if (rng() < mem.cfg.forget) mem.belief.set(idx, rng() < mem.cfg.wrong ? 1 - v : UNKNOWN);
    }
  }
  function beliefBoard(s, mem) {
    return s.cells.map((v, i) => (v === -1 ? -1 : (mem.belief.has(i) ? mem.belief.get(i) : UNKNOWN)));
  }

  const W = [1, 8, 60, 600, 50000];
  /** Window score of playing at idx for player p on belief board B. */
  function cellScore(B, size, idx, p) {
    const [r0, c0] = rc(idx, size);
    let total = 0;
    for (const [dr, dc] of DIRS) {
      for (let k = -4; k <= 0; k++) {
        let cnt = 0, ok = true;
        for (let j = 0; j < 5; j++) {
          const r = r0 + dr * (k + j), c = c0 + dc * (k + j);
          if (r < 0 || r >= size || c < 0 || c >= size) { ok = false; break; }
          const v = B[r * size + c];
          if (v === -1) continue;
          if (v !== p) { ok = false; break; }
          cnt++;
        }
        if (ok) total += W[cnt];
      }
    }
    return total;
  }

  /** Choose a move for player `me` using only its (imperfect) memory. */
  function botMove(s, mem, me, rng) {
    rng = rng || Math.random;
    const B = beliefBoard(s, mem);
    const size = s.size, mid = (size - 1) / 2;
    let best = -1, bestScore = -Infinity;
    for (let i = 0; i < B.length; i++) {
      if (B[i] !== -1) continue;
      const atk = cellScore(B, size, i, me);
      const def = cellScore(B, size, i, 1 - me);
      const [r, c] = rc(i, size);
      const center = 3 - (Math.abs(r - mid) + Math.abs(c - mid)) * 0.3;
      const sc = (atk + def * mem.cfg.defend + center) * (1 + mem.cfg.noise * rng());
      if (sc > bestScore) { bestScore = sc; best = i; }
    }
    return best;
  }

  /** How many of `me`'s tiles the bot currently remembers correctly (debug/telemetry). */
  function memoryAccuracy(s, mem) {
    let ok = 0, n = 0;
    for (let i = 0; i < s.cells.length; i++) if (s.cells[i] !== -1) { n++; if (mem.belief.get(i) === s.cells[i]) ok++; }
    return n ? ok / n : 1;
  }

  const API = { newGame, play, legalMoves, findLine, anyFive, coord, rc, createMemory, observe, decay, beliefBoard, botMove, cellScore, memoryAccuracy, LEVELS, UNKNOWN };
  if (typeof window !== 'undefined') window.BlindGomokuEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
