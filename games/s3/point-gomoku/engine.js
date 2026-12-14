/*
 * Point Gomoku engine: pure logic + bot AI, no DOM.
 * Players are 0 (Black) and 1 (White). Board cells: -1 empty, 0 or 1 = stone owner.
 */
(function () {
  'use strict';

  const SIZE = 9;
  const BASE = 10;            // points granted each round
  const FIVE = 5;
  const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
  const WIN = 100000;
  const WEIGHT = [0, 1, 6, 30, 400];  // value of an open window holding k own stones
  const SAVE_VALUE = 3;               // eval units per point carried into next round

  function createGame(opts) {
    opts = opts || {};
    const size = opts.size || SIZE;
    return {
      size,
      board: new Array(size * size).fill(-1),
      saved: [0, 0],
      round: 1,
      selector: opts.firstSelector != null ? opts.firstSelector : (Math.random() < 0.5 ? 0 : 1),
      winner: null,          // 0 / 1 once decided
      endReason: null,       // 'five' | 'full'
      history: [],
    };
  }

  const budget = (st, p) => BASE + Math.floor(st.saved[p] / 2);
  const idx = (st, r, c) => r * st.size + c;
  const inB = (st, r, c) => r >= 0 && c >= 0 && r < st.size && c < st.size;
  const cellName = (st, i) => String.fromCharCode(65 + (i % st.size)) + (Math.floor(i / st.size) + 1);

  /** All 3-cell straight lines. Only all-empty lines are legal while any exist; otherwise any line with an empty cell. */
  function allLines(st) {
    const out = [];
    for (let r = 0; r < st.size; r++) for (let c = 0; c < st.size; c++) {
      for (const [dr, dc] of DIRS) {
        if (!inB(st, r + 2 * dr, c + 2 * dc)) continue;
        out.push([idx(st, r, c), idx(st, r + dr, c + dc), idx(st, r + 2 * dr, c + 2 * dc)]);
      }
    }
    return out;
  }
  function legalLines(st) {
    const lines = allLines(st);
    const full = lines.filter((l) => l.every((i) => st.board[i] === -1));
    if (full.length) return full;
    return lines.filter((l) => l.some((i) => st.board[i] === -1));
  }
  function sameLine(a, b) {
    const x = a.slice().sort((p, q) => p - q), y = b.slice().sort((p, q) => p - q);
    return x.every((v, i) => v === y[i]);
  }
  function isLegalLine(st, line) {
    return Array.isArray(line) && line.length === 3 && legalLines(st).some((l) => sameLine(l, line));
  }
  /** Normalise a line to the canonical orientation used by legalLines. */
  function canonLine(st, line) {
    return legalLines(st).find((l) => sameLine(l, line)) || null;
  }

  /** Does player p have a run of EXACTLY five anywhere? */
  function hasExactFive(board, size, p) {
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (board[r * size + c] !== p) continue;
      for (const [dr, dc] of DIRS) {
        const pr = r - dr, pc = c - dc;
        if (pr >= 0 && pc >= 0 && pr < size && pc < size && pc >= 0 && board[pr * size + pc] === p) continue; // not run start
        let n = 0, rr = r, cc = c;
        while (rr >= 0 && cc >= 0 && rr < size && cc < size && board[rr * size + cc] === p) { n++; rr += dr; cc += dc; }
        if (n === FIVE) return true;
      }
    }
    return false;
  }
  function fiveCells(board, size, p) {
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (board[r * size + c] !== p) continue;
      for (const [dr, dc] of DIRS) {
        const pr = r - dr, pc = c - dc;
        if (pr >= 0 && pc >= 0 && pr < size && pc < size && board[pr * size + pc] === p) continue;
        const cells = []; let rr = r, cc = c;
        while (rr >= 0 && cc >= 0 && rr < size && cc < size && board[rr * size + cc] === p) { cells.push(rr * size + cc); rr += dr; cc += dc; }
        if (cells.length === FIVE) return cells;
      }
    }
    return null;
  }

  function validateBids(st, p, line, bids) {
    if (!Array.isArray(bids) || bids.length !== 3) return 'Need three bids';
    let sum = 0;
    for (let k = 0; k < 3; k++) {
      const b = bids[k];
      if (!Number.isInteger(b) || b < 0) return 'Bids must be whole numbers ≥ 0';
      if (st.board[line[k]] !== -1 && b !== 0) return 'Cannot bid on an occupied spot';
      sum += b;
    }
    if (sum > budget(st, p)) return 'Bids exceed budget';
    return null;
  }

  /** Resolve one round. bids[p] = [b0,b1,b2] aligned to line. Mutates st. */
  function resolveRound(st, line, bids) {
    if (st.winner != null) throw new Error('Game over');
    if (!isLegalLine(st, line)) throw new Error('Illegal line');
    for (const p of [0, 1]) { const e = validateBids(st, p, line, bids[p]); if (e) throw new Error(e); }
    const sel = st.selector, non = 1 - sel;
    const owners = [null, null, null];
    for (let k = 0; k < 3; k++) {
      const i = line[k];
      if (st.board[i] !== -1) continue;
      const bs = bids[sel][k], bn = bids[non][k];
      owners[k] = bs > bn ? sel : non;   // ties go to the non-selector
      st.board[i] = owners[k];
    }
    const budgets = [budget(st, 0), budget(st, 1)];
    const spent = [0, 1].map((p) => bids[p].reduce((a, b) => a + b, 0));
    st.saved = [budgets[0] - spent[0], budgets[1] - spent[1]];
    const rec = { round: st.round, selector: sel, line: line.slice(), bids: [bids[0].slice(), bids[1].slice()], owners, budgets, spent };
    st.history.push(rec);
    const f0 = hasExactFive(st.board, st.size, 0), f1 = hasExactFive(st.board, st.size, 1);
    if (f0 && f1) { st.winner = non; st.endReason = 'five-both'; }
    else if (f0) { st.winner = 0; st.endReason = 'five'; }
    else if (f1) { st.winner = 1; st.endReason = 'five'; }
    else if (st.board.every((v) => v !== -1)) {
      const c0 = count(st, 0), c1 = count(st, 1);
      st.winner = c0 > c1 ? 0 : c1 > c0 ? 1 : non;
      st.endReason = 'full';
    }
    if (st.winner == null) { st.round++; st.selector = 1 - st.selector; }
    rec.winner = st.winner;
    return rec;
  }
  const count = (st, p) => st.board.reduce((a, v) => a + (v === p ? 1 : 0), 0);

  // ---------------- Bot AI ----------------
  let WINDOWS = null, WSIZE = 0;
  function windows(size) {
    if (WINDOWS && WSIZE === size) return WINDOWS;
    const out = [];
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      for (const [dr, dc] of DIRS) {
        const er = r + 4 * dr, ec = c + 4 * dc;
        if (er < 0 || ec < 0 || er >= size || ec >= size) continue;
        const cells = []; for (let k = 0; k < 5; k++) cells.push((r + k * dr) * size + (c + k * dc));
        const br = r - dr, bc = c - dc, ar = er + dr, ac = ec + dc;
        const before = (br >= 0 && bc >= 0 && br < size && bc < size) ? br * size + bc : -1;
        const after = (ar >= 0 && ac >= 0 && ar < size && ac < size) ? ar * size + ac : -1;
        out.push({ cells, before, after });
      }
    }
    WINDOWS = out; WSIZE = size; return out;
  }

  /** Static evaluation from player me's perspective (no five on board assumed). */
  function evaluate(board, size, me) {
    let s = 0;
    for (const w of windows(size)) {
      let m = 0, o = 0;
      for (const i of w.cells) { const v = board[i]; if (v === me) m++; else if (v !== -1) o++; }
      if (m && o) continue;
      if (m) {
        if ((w.before >= 0 && board[w.before] === me) || (w.after >= 0 && board[w.after] === me)) continue; // would be overline
        s += WEIGHT[Math.min(m, 4)];
      } else if (o) {
        const op = 1 - me;
        if ((w.before >= 0 && board[w.before] === op) || (w.after >= 0 && board[w.after] === op)) continue;
        s -= WEIGHT[Math.min(o, 4)] * 1.15;
      }
    }
    return s;
  }

  /** U[mask]: value for `me` when me wins the line cells whose bit is set (empty cells only). */
  function outcomeTable(st, me, line) {
    const U = new Array(8).fill(0);
    const board = st.board.slice();
    const nonSel = 1 - st.selector;
    for (let mask = 0; mask < 8; mask++) {
      for (let k = 0; k < 3; k++) if (st.board[line[k]] === -1) board[line[k]] = (mask >> k) & 1 ? me : 1 - me;
      const fm = hasExactFive(board, st.size, me), fo = hasExactFive(board, st.size, 1 - me);
      if (fm && fo) U[mask] = nonSel === me ? WIN : -WIN;
      else if (fm) U[mask] = WIN;
      else if (fo) U[mask] = -WIN;
      else U[mask] = evaluate(board, st.size, me);
      for (let k = 0; k < 3; k++) board[line[k]] = st.board[line[k]];
    }
    return U;
  }

  /** Importance of each cell: average gain from winning it vs losing it. */
  function swings(U, empty) {
    return [0, 1, 2].map((k) => {
      if (!empty[k]) return 0;
      let t = 0; for (let m = 0; m < 8; m++) if (!(m >> k & 1)) t += U[m | (1 << k)] - U[m];
      return t / 4;
    });
  }

  function allocations(B, empty) {
    const out = [];
    const m0 = empty[0] ? B : 0;
    for (let a = 0; a <= m0; a++) {
      const m1 = empty[1] ? B - a : 0;
      for (let b = 0; b <= m1; b++) {
        const m2 = empty[2] ? B - a - b : 0;
        for (let c = 0; c <= m2; c++) out.push([a, b, c]);
      }
    }
    return out;
  }

  function propAlloc(B, sw, empty) {
    const pos = sw.map((v, k) => (empty[k] ? Math.max(0, v) : 0));
    const tot = pos.reduce((a, b) => a + b, 0);
    if (tot <= 0) return [0, 0, 0];
    const raw = pos.map((v) => (v / tot) * B);
    const out = raw.map(Math.floor);
    let left = B - out.reduce((a, b) => a + b, 0);
    const order = [0, 1, 2].sort((x, y) => (raw[y] - out[y]) - (raw[x] - out[x]));
    for (const k of order) { if (left <= 0) break; if (empty[k] && pos[k] > 0) { out[k]++; left--; } }
    return out;
  }

  /** Plausible opponent bids (with weights), from the opponent's point of view. */
  function opponentModel(B, oppSw, empty, rng) {
    const ks = [0, 1, 2].filter((k) => empty[k]).sort((x, y) => oppSw[y] - oppSw[x]);
    const S = [];
    const add = (b, w) => S.push({ b, w });
    add(propAlloc(B, oppSw, empty), 3);
    add(propAlloc(Math.floor(B / 2), oppSw, empty), 1);
    const one = (k, amt) => { const b = [0, 0, 0]; b[k] = amt; return b; };
    if (ks.length) add(one(ks[0], B), 2);
    if (ks.length > 1) add(one(ks[1], B), 1);
    if (ks.length > 1) { const b = [0, 0, 0]; b[ks[0]] = Math.ceil(B * 0.6); b[ks[1]] = B - b[ks[0]]; add(b, 1.5); }
    add([0, 0, 0], 0.7);
    { const b = [0, 0, 0]; ks.forEach((k, j) => { b[k] = Math.floor(B / ks.length) + (j < B % ks.length ? 1 : 0); }); add(b, 1); }
    for (let t = 0; t < 2; t++) {
      const b = [0, 0, 0]; let left = Math.floor(B * (0.5 + 0.5 * rng()));
      while (left > 0 && ks.length) { b[ks[Math.floor(rng() * ks.length)]]++; left--; }
      add(b, 0.6);
    }
    return S;
  }

  /** Best bids for player p on `line`; returns { bids, value }. */
  function planBids(st, p, line, rng) {
    rng = rng || Math.random;
    const empty = line.map((i) => st.board[i] === -1);
    const U = outcomeTable(st, p, line);
    const oppU = U.slice().reverse().map((v) => -v); // opp wins mask' = ~mask
    const B = budget(st, p), Bo = budget(st, 1 - p);
    const myNon = st.selector !== p;
    const model = opponentModel(Bo, swings(oppU, empty), empty, rng);
    const wsum = model.reduce((a, s) => a + s.w, 0);
    let best = null, bestV = -Infinity;
    for (const a of allocations(B, empty)) {
      const spent = a[0] + a[1] + a[2];
      let v = 0;
      for (const { b, w } of model) {
        let mask = 0;
        for (let k = 0; k < 3; k++) {
          if (!empty[k]) continue;
          if (a[k] > b[k] || (a[k] === b[k] && myNon)) mask |= 1 << k;
        }
        const os = b[0] + b[1] + b[2];
        v += w * (U[mask] + SAVE_VALUE * Math.floor((B - spent) / 2) - SAVE_VALUE * Math.floor((Bo - os) / 2));
      }
      v /= wsum;
      v += rng() * 0.5; // tiny tie-break noise
      if (v > bestV) { bestV = v; best = a; }
    }
    return { bids: best, value: bestV };
  }

  function botBids(st, p, line, rng) { return planBids(st, p, line, rng).bids; }

  /** Selector bot: pick the line with the best expected auction result. */
  function botLine(st, p, rng) {
    rng = rng || Math.random;
    let best = null, bestV = -Infinity;
    for (const l of legalLines(st)) {
      const v = planBids(st, p, l, rng).value + rng() * 2;
      if (v > bestV) { bestV = v; best = l; }
    }
    return best;
  }

  /** Random legal bids (for simulations). */
  function randomBids(st, p, line, rng) {
    rng = rng || Math.random;
    const b = [0, 0, 0]; let left = Math.floor(rng() * (budget(st, p) + 1));
    const ks = [0, 1, 2].filter((k) => st.board[line[k]] === -1);
    while (left > 0 && ks.length) { b[ks[Math.floor(rng() * ks.length)]]++; left--; }
    return b;
  }

  const API = {
    SIZE, BASE, createGame, budget, legalLines, isLegalLine, canonLine, sameLine, resolveRound, validateBids,
    hasExactFive, fiveCells, count, cellName, botLine, botBids, planBids, randomBids, evaluate,
  };
  if (typeof window !== 'undefined') window.PointGomokuEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
