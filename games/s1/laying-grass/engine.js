/*
 * Laying Grass — pure game logic + bot AI (no DOM).
 * Works in the browser (window.LayingGrassEngine) and in Node (module.exports).
 */
(function (root) {
  'use strict';

  const EMPTY = -1, STONE = -2, BONUS = -3;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const BONUS_INFO = {
    exchange: { icon: '⇄', name: 'Exchange coupon' },
    stone: { icon: '🪨', name: 'Stone' },
    raid: { icon: '✂', name: 'Raid' },
  };

  // ---------- Shapes ----------
  // Each shape: list of [r,c]. weight = how often it appears in the queue.
  const SHAPES = [
    { id: 'o1', w: 1, cells: [[0, 0]] },
    { id: 'i2', w: 3, cells: [[0, 0], [0, 1]] },
    { id: 'i3', w: 3, cells: [[0, 0], [0, 1], [0, 2]] },
    { id: 'l3', w: 3, cells: [[0, 0], [1, 0], [1, 1]] },
    { id: 'i4', w: 3, cells: [[0, 0], [0, 1], [0, 2], [0, 3]] },
    { id: 'o4', w: 3, cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
    { id: 't4', w: 3, cells: [[0, 0], [0, 1], [0, 2], [1, 1]] },
    { id: 's4', w: 3, cells: [[0, 1], [0, 2], [1, 0], [1, 1]] },
    { id: 'l4', w: 3, cells: [[0, 0], [1, 0], [2, 0], [2, 1]] },
    { id: 'i5', w: 2, cells: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]] },
    { id: 'l5', w: 2, cells: [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1]] },
    { id: 'p5', w: 3, cells: [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]] },
    { id: 't5', w: 2, cells: [[0, 0], [0, 1], [0, 2], [1, 1], [2, 1]] },
    { id: 'u5', w: 2, cells: [[0, 0], [0, 2], [1, 0], [1, 1], [1, 2]] },
    { id: 'v5', w: 2, cells: [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]] },
    { id: 'w5', w: 2, cells: [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]] },
    { id: 'x5', w: 1, cells: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]] },
    { id: 'y5', w: 2, cells: [[0, 1], [1, 0], [1, 1], [2, 1], [3, 1]] },
    { id: 'z5', w: 2, cells: [[0, 0], [0, 1], [1, 1], [2, 1], [2, 2]] },
    { id: 'n5', w: 2, cells: [[0, 0], [1, 0], [1, 1], [2, 1], [3, 1]] },
    { id: 'f5', w: 2, cells: [[0, 1], [0, 2], [1, 0], [1, 1], [2, 1]] },
    { id: 'r6', w: 2, cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]] },
    { id: 'c6', w: 1, cells: [[0, 0], [0, 1], [0, 2], [1, 0], [2, 0], [2, 1]] },
    { id: 'h6', w: 1, cells: [[0, 0], [1, 0], [1, 1], [1, 2], [1, 3], [0, 3]] },
    { id: 'k6', w: 1, cells: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1], [2, 2]] },
  ];

  function normalize(cells) {
    let mr = Infinity, mc = Infinity;
    for (const [r, c] of cells) { if (r < mr) mr = r; if (c < mc) mc = c; }
    return cells.map(([r, c]) => [r - mr, c - mc]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }
  const key = (cells) => cells.map((p) => p.join(',')).join(';');
  function rotate(cells) { return normalize(cells.map(([r, c]) => [c, -r])); }
  function flip(cells) { return normalize(cells.map(([r, c]) => [r, -c])); }
  /** All distinct orientations (rotations + mirror) of a cell list. */
  function orientations(cells) {
    const out = [], seen = new Set();
    let cur = normalize(cells);
    for (let f = 0; f < 2; f++) {
      for (let i = 0; i < 4; i++) {
        const k = key(cur);
        if (!seen.has(k)) { seen.add(k); out.push(cur); }
        cur = rotate(cur);
      }
      cur = flip(cur);
    }
    return out;
  }
  const SHAPE_BY_ID = {};
  for (const s of SHAPES) { s.cells = normalize(s.cells); s.orients = orientations(s.cells); SHAPE_BY_ID[s.id] = s; }

  // ---------- RNG ----------
  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function weightedPick(rng) {
    const total = SHAPES.reduce((a, s) => a + s.w, 0);
    let x = rng() * total;
    for (const s of SHAPES) { x -= s.w; if (x < 0) return s.id; }
    return SHAPES[SHAPES.length - 1].id;
  }

  // ---------- Setup ----------
  /**
   * createGame({ names: [...], size=20, rounds=10, seed })
   * Player 0 is the human by convention (the UI decides); turn order is shuffled.
   */
  function createGame(opts) {
    const o = opts || {};
    const size = o.size || 20;
    const rounds = o.rounds || 10;
    const n = o.names.length;
    const rng = mulberry(o.seed != null ? o.seed : Math.floor(Math.random() * 2 ** 31));
    const board = new Array(size * size).fill(EMPTY);
    const bonusType = {};
    // Start cells: spread out, one per player.
    const a = Math.round(size * 0.25) - 1, b = size - 1 - a;
    const starts = [[a, a], [b, b], [a, b], [b, a]].slice(0, n);
    const players = o.names.map((name, i) => ({
      id: i, name, coupons: 1, start: starts[i], claimed: [], skipped: 0,
    }));
    starts.forEach(([r, c], i) => { board[r * size + c] = i; });
    // Bonus squares.
    const kinds = o.bonusKinds || ['exchange', 'exchange', 'exchange', 'stone', 'stone', 'raid', 'raid', 'exchange'];
    let guard = 0;
    for (const kind of kinds) {
      while (guard++ < 5000) {
        const r = 2 + Math.floor(rng() * (size - 4)), c = 2 + Math.floor(rng() * (size - 4));
        const i = r * size + c;
        if (board[i] !== EMPTY) continue;
        if (starts.some(([sr, sc]) => Math.max(Math.abs(sr - r), Math.abs(sc - c)) <= 2)) continue;
        let near = false;
        for (const k of Object.keys(bonusType)) {
          const kr = Math.floor(k / size), kc = k % size;
          if (Math.abs(kr - r) + Math.abs(kc - c) <= 3) near = true;
        }
        if (near) continue;
        board[i] = BONUS; bonusType[i] = kind; break;
      }
    }
    const queue = [];
    for (let i = 0; i < n * rounds + 12; i++) queue.push(weightedPick(rng));
    const order = o.order || shuffleWith(rng, players.map((p) => p.id));
    return {
      size, rounds, n, board, bonusType, players, queue, order,
      turn: 0, // index into overall sequence: round = floor(turn/n)
      pending: [], // effects awaiting a target: {type:'stone'|'raid', player}
      over: false, rngSeed: rng,
    };
  }
  function shuffleWith(rng, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  const currentPlayer = (s) => s.order[s.turn % s.n];
  const currentRound = (s) => Math.floor(s.turn / s.n) + 1;
  const PREVIEW = 5;
  const preview = (s) => s.queue.slice(0, PREVIEW);

  // ---------- Board queries ----------
  function inb(s, r, c) { return r >= 0 && c >= 0 && r < s.size && c < s.size; }
  function cellsOf(s, p) { const out = []; for (let i = 0; i < s.board.length; i++) if (s.board[i] === p) out.push(i); return out; }

  /** Is absolute cell list a legal placement for player p? */
  function canPlace(s, p, abs) {
    let touchesOwn = false;
    for (const [r, c] of abs) {
      if (!inb(s, r, c)) return false;
      if (s.board[r * s.size + c] !== EMPTY) return false;
      for (const [dr, dc] of DIRS) {
        const rr = r + dr, cc = c + dc;
        if (!inb(s, rr, cc)) continue;
        const v = s.board[rr * s.size + cc];
        if (v === p) touchesOwn = true;
        else if (v >= 0) return false;
      }
    }
    return touchesOwn;
  }
  const absCells = (orient, r0, c0) => orient.map(([r, c]) => [r + r0, c + c0]);

  /** All legal placements of a shape for player p: [{oi, r, c, cells}] */
  function legalPlacements(s, p, shapeId) {
    const sh = SHAPE_BY_ID[shapeId];
    const out = [];
    // Candidate anchor cells: empty cells adjacent to own territory.
    const frontier = new Set();
    for (let i = 0; i < s.board.length; i++) {
      if (s.board[i] !== p) continue;
      const r = Math.floor(i / s.size), c = i % s.size;
      for (const [dr, dc] of DIRS) {
        const rr = r + dr, cc = c + dc;
        if (inb(s, rr, cc) && s.board[rr * s.size + cc] === EMPTY) frontier.add(rr * s.size + cc);
      }
    }
    const seen = new Set();
    sh.orients.forEach((o, oi) => {
      for (const f of frontier) {
        const fr = Math.floor(f / s.size), fc = f % s.size;
        for (const [pr, pc] of o) {
          const r0 = fr - pr, c0 = fc - pc;
          const k = oi + ':' + r0 + ':' + c0;
          if (seen.has(k)) continue;
          seen.add(k);
          const abs = absCells(o, r0, c0);
          if (canPlace(s, p, abs)) out.push({ oi, r: r0, c: c0, cells: abs });
        }
      }
    });
    return out;
  }

  /** Largest all-own square: {size, r, c} (top-left). */
  function maxSquare(s, p, boardOverride) {
    const b = boardOverride || s.board, N = s.size;
    const dp = new Array(N * N).fill(0);
    let best = { size: 0, r: -1, c: -1 };
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const i = r * N + c;
      if (b[i] !== p) continue;
      const v = (r && c) ? 1 + Math.min(dp[i - N], dp[i - 1], dp[i - N - 1]) : 1;
      dp[i] = v;
      if (v > best.size) best = { size: v, r: r - v + 1, c: c - v + 1 };
    }
    return best;
  }
  const countCells = (s, p) => { let n = 0; for (const v of s.board) if (v === p) n++; return n; };

  // ---------- Actions ----------
  /** Check unclaimed bonus squares; claim those whose every in-board neighbour belongs to one player. */
  function checkBonuses(s) {
    const events = [];
    for (const k of Object.keys(s.bonusType)) {
      const i = +k;
      if (s.board[i] !== BONUS) continue;
      const r = Math.floor(i / s.size), c = i % s.size;
      let owner = null, ok = true;
      for (const [dr, dc] of DIRS) {
        const rr = r + dr, cc = c + dc;
        if (!inb(s, rr, cc)) continue;
        const v = s.board[rr * s.size + cc];
        if (v < 0 || (owner !== null && v !== owner)) { ok = false; break; }
        owner = v;
      }
      if (!ok || owner === null) continue;
      const kind = s.bonusType[i];
      s.board[i] = owner;
      s.players[owner].claimed.push(kind);
      if (kind === 'exchange') s.players[owner].coupons++;
      else if (hasTarget(s, owner, kind)) s.pending.push({ type: kind, player: owner });
      events.push({ player: owner, kind, r, c });
    }
    return events;
  }
  function isStart(s, i) { return s.players.some((pl) => pl.start[0] * s.size + pl.start[1] === i); }
  function hasTarget(s, p, kind) {
    if (kind === 'stone') return s.board.some((v) => v === EMPTY);
    if (kind === 'raid') return s.board.some((v, i) => v >= 0 && v !== p && !isStart(s, i));
    return false;
  }

  /**
   * Current player places preview tile qi (0 = free, 1..4 cost a coupon) at absolute cells.
   * Returns { ok, error?, shape, events }.
   */
  function place(s, qi, abs) {
    const p = currentPlayer(s);
    if (s.over) return { ok: false, error: 'Game over' };
    if (s.pending.length) return { ok: false, error: 'Resolve pending effect first' };
    if (qi < 0 || qi >= Math.min(PREVIEW, s.queue.length)) return { ok: false, error: 'Bad tile' };
    if (qi > 0 && s.players[p].coupons < 1) return { ok: false, error: 'No coupon' };
    const shapeId = s.queue[qi];
    const sh = SHAPE_BY_ID[shapeId];
    const k = key(normalize(abs));
    if (abs.length !== sh.cells.length || !sh.orients.some((o) => key(o) === k)) return { ok: false, error: 'Shape mismatch' };
    if (!canPlace(s, p, abs)) return { ok: false, error: 'Illegal placement' };
    if (qi > 0) s.players[p].coupons--;
    s.queue.splice(qi, 1);
    for (const [r, c] of abs) s.board[r * s.size + c] = p;
    const events = checkBonuses(s);
    return { ok: true, shape: shapeId, events, usedCoupon: qi > 0 };
  }
  /** Current player discards the front tile and passes. */
  function skip(s) {
    const p = currentPlayer(s);
    const shapeId = s.queue.shift();
    s.players[p].skipped++;
    return { ok: true, shape: shapeId };
  }
  /** Resolve the first pending effect with a target cell. */
  function resolvePending(s, r, c) {
    const e = s.pending[0];
    if (!e) return { ok: false, error: 'Nothing pending' };
    if (!inb(s, r, c)) return { ok: false, error: 'Off board' };
    const i = r * s.size + c, v = s.board[i];
    if (e.type === 'stone') {
      if (v !== EMPTY) return { ok: false, error: 'Stones go on an empty square' };
      s.board[i] = STONE;
    } else if (e.type === 'raid') {
      if (!(v >= 0 && v !== e.player)) return { ok: false, error: "Raid an opponent's grass square" };
      if (isStart(s, i)) return { ok: false, error: 'Starting squares are protected' };
      s.board[i] = EMPTY;
      s.pending.shift();
      return { ok: true, type: 'raid', victim: v, events: checkBonuses(s) };
    }
    s.pending.shift();
    return { ok: true, type: e.type, events: checkBonuses(s) };
  }
  /** Advance to next turn (call after place/skip and after pending is resolved). */
  function endTurn(s) {
    s.turn++;
    if (s.turn >= s.n * s.rounds || s.queue.length === 0) s.over = true;
  }

  function results(s) {
    const rows = s.players.map((p) => {
      const sq = maxSquare(s, p.id);
      return { id: p.id, name: p.name, square: sq.size, sq, cells: countCells(s, p.id), pieces: sq.size - 5 };
    });
    rows.sort((a, b) => b.square - a.square || b.cells - a.cells);
    let rank = 0;
    rows.forEach((row, i) => {
      if (i === 0 || row.square !== rows[i - 1].square || row.cells !== rows[i - 1].cells) rank = i + 1;
      row.rank = rank;
    });
    return rows;
  }

  // ---------- Bot AI ----------
  // For player p: prefix sums of "own" and "blocked" (cannot ever become p's grass).
  function prefix(s, p, b) {
    const N = s.size, W = N + 1;
    const own = new Int32Array(W * W), blk = new Int32Array(W * W);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const i = r * N + c, v = b[i];
      let o = 0, x = 0;
      if (v === p) o = 1;
      else if (v === STONE || v >= 0) x = 1;
      else {
        // empty / bonus: blocked if adjacent to another player's grass
        for (const [dr, dc] of DIRS) {
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue;
          const w = b[rr * N + cc];
          if (w >= 0 && w !== p) { x = 1; break; }
        }
      }
      const j = (r + 1) * W + (c + 1);
      own[j] = o + own[j - 1] + own[j - W] - own[j - W - 1];
      blk[j] = x + blk[j - 1] + blk[j - W] - blk[j - W - 1];
    }
    return { own, blk, W };
  }
  const rect = (a, W, r, c, k) => a[(r + k) * W + (c + k)] - a[r * W + (c + k)] - a[(r + k) * W + c] + a[r * W + c];
  /** Best fill fraction (0..1) of a clean k×k window; -0.3 if none exists. */
  function bestWindow(s, pf, k) {
    const N = s.size; let best = -1, at = null;
    for (let r = 0; r + k <= N; r++) for (let c = 0; c + k <= N; c++) {
      if (rect(pf.blk, pf.W, r, c, k)) continue;
      const o = rect(pf.own, pf.W, r, c, k);
      if (o > best) { best = o; at = [r, c]; }
    }
    return best < 0 ? { frac: -0.3, at: null } : { frac: best / (k * k), at };
  }
  function evaluate(s, p, b) {
    const ms = maxSquare(s, p, b).size;
    const pf = prefix(s, p, b);
    let v = ms * 60;
    v += 40 * bestWindow(s, pf, ms + 1).frac;
    v += 12 * bestWindow(s, pf, ms + 2).frac;
    if (ms < 6) v += 14 * bestWindow(s, pf, 6).frac;
    return v;
  }
  const BONUS_VALUE = { exchange: 7, stone: 5, raid: 9 };

  /** Bot move: { qi, cells } or null to skip. difficulty 0..1 adds noise when lower. */
  function botChooseMove(s, opts) {
    const o = opts || {};
    const rng = o.rng || Math.random;
    const p = currentPlayer(s);
    const me = s.players[p];
    const pv = preview(s);
    const maxQ = me.coupons > 0 ? pv.length : 1;
    const base = s.board;
    let best = null;
    const tried = new Set();
    for (let qi = 0; qi < maxQ; qi++) {
      const sid = pv[qi];
      if (tried.has(sid)) continue;
      tried.add(sid);
      const moves = legalPlacements(s, p, sid);
      for (const m of moves) {
        const b = base.slice();
        for (const [r, c] of m.cells) b[r * s.size + c] = p;
        let v = evaluate(s, p, b);
        // bonus claim value
        for (const [r, c] of m.cells) for (const [dr, dc] of DIRS) {
          const rr = r + dr, cc = c + dc;
          if (!inb(s, rr, cc)) continue;
          const i = rr * s.size + cc;
          if (b[i] !== BONUS) continue;
          let all = true;
          for (const [er, ec] of DIRS) {
            const xr = rr + er, xc = cc + ec;
            if (inb(s, xr, xc) && b[xr * s.size + xc] !== p) { all = false; break; }
          }
          if (all) v += BONUS_VALUE[s.bonusType[i]];
        }
        if (qi > 0) v -= 4.5; // value of keeping the coupon
        v += (rng() - 0.5) * (o.noise != null ? o.noise : 1.2);
        if (!best || v > best.v) best = { v, qi, cells: m.cells };
      }
    }
    if (!best) return null;
    return { qi: best.qi, cells: best.cells };
  }

  /** Bot target for a pending effect: [r,c]. */
  function botChooseTarget(s) {
    const e = s.pending[0];
    const p = e.player, N = s.size;
    const opps = s.players.filter((x) => x.id !== p);
    if (e.type === 'raid') {
      // Remove the opponent cell that hurts the strongest opponent most.
      let best = null;
      for (const o of opps) {
        const sq = maxSquare(s, o.id);
        if (sq.size === 0) continue;
        for (let r = sq.r; r < sq.r + sq.size; r++) for (let c = sq.c; c < sq.c + sq.size; c++) {
          if (isStart(s, r * N + c)) continue;
          const b = s.board.slice(); b[r * N + c] = EMPTY;
          const after = maxSquare(s, o.id, b).size;
          const v = sq.size * 10 + (sq.size - after) * 12 - Math.abs(r - (sq.r + sq.size / 2)) - Math.abs(c - (sq.c + sq.size / 2));
          if (!best || v > best.v) best = { v, r, c };
        }
      }
      if (best) return [best.r, best.c];
      for (let i = 0; i < s.board.length; i++) if (s.board[i] >= 0 && s.board[i] !== p && !isStart(s, i)) return [Math.floor(i / N), i % N];
      return null;
    }
    // Stone: drop it into the strongest opponent's best growth window (but not into our own).
    let best = null;
    for (const o of opps) {
      const ms = maxSquare(s, o.id).size;
      const pf = prefix(s, o.id, s.board);
      const w = bestWindow(s, pf, ms + 1);
      if (!w.at) continue;
      const k = ms + 1;
      for (let r = w.at[0]; r < w.at[0] + k; r++) for (let c = w.at[1]; c < w.at[1] + k; c++) {
        if (s.board[r * N + c] !== EMPTY) continue;
        const v = ms * 10 + w.frac * 10 + rand01(r, c);
        if (!best || v > best.v) best = { v, r, c };
      }
    }
    if (best) return [best.r, best.c];
    for (let i = 0; i < s.board.length; i++) if (s.board[i] === EMPTY) return [Math.floor(i / N), i % N];
    return null;
  }
  function rand01(r, c) { return ((r * 31 + c * 17) % 7) / 10; }

  const API = {
    EMPTY, STONE, BONUS, BONUS_INFO, SHAPES, SHAPE_BY_ID, PREVIEW,
    normalize, rotate, flip, orientations, createGame, currentPlayer, currentRound, preview,
    canPlace, legalPlacements, maxSquare, countCells, cellsOf, place, skip, resolvePending, endTurn,
    results, isStart, botChooseMove, botChooseTarget, hasTarget, mulberry,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (typeof window !== 'undefined') window.LayingGrassEngine = API;
})(this);
