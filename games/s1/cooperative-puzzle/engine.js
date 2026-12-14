/*
 * Cooperative Puzzle — pure engine (no DOM).
 * Polyomino "fill the silhouette" puzzles, a 10-seat roundabout, bot AI.
 * Works in the browser (window.CoopPuzzleEngine) and in Node (module.exports).
 */
(function () {
  'use strict';

  const ROUNDS = 10;
  const SEATS = 10;
  const ROTATIONS = 3;
  const TURNS_PER_ROUND = SEATS * ROTATIONS; // 30 visits to the puzzle per round
  // Pieces per puzzle, by round (1-based index = round).
  const PIECES_BY_ROUND = [4, 4, 5, 5, 6, 6, 7, 7, 8, 8];

  // Bot tuning knobs (exposed for the simulator).
  const TUNE = { notice0: 0.25, notice1: 0.5, right0: 0.3, right1: 0.7, extra: 0.3, skillLo: 0.35, skillHi: 0.8 };

  // ---------- tiny seeded RNG (optional) ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const ri = (rng, n) => Math.floor(rng() * n);
  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = ri(rng, i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // ---------- shapes & transforms ----------
  // A shape is an array of [r, c] pairs. Normalized = shifted to min 0 and sorted in reading order.
  function normalize(cells) {
    let mr = Infinity, mc = Infinity;
    for (const [r, c] of cells) { if (r < mr) mr = r; if (c < mc) mc = c; }
    return cells.map(([r, c]) => [r - mr, c - mc]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }
  const shapeKey = (cells) => normalize(cells).map((p) => p.join(',')).join(';');

  // transform t in 0..7: mirror first (if t >= 4), then rotate 90° clockwise (t % 4) times.
  function transform(shape, t) {
    let cells = shape.map(([r, c]) => [r, c]);
    if (t >= 4) cells = cells.map(([r, c]) => [r, -c]);
    for (let i = 0; i < t % 4; i++) cells = cells.map(([r, c]) => [c, -r]);
    return normalize(cells);
  }
  // UI helpers: new transform after rotating clockwise / mirroring left-right the CURRENT view.
  const rotateT = (t) => ((t % 4) + 1) % 4 + (t >= 4 ? 4 : 0);
  const flipT = (t) => ((4 - (t % 4)) % 4) + (t >= 4 ? 0 : 4);

  function uniqueOrients(shape) {
    const seen = new Set(); const out = [];
    for (let t = 0; t < 8; t++) {
      const cells = transform(shape, t); const k = shapeKey(cells);
      if (!seen.has(k)) { seen.add(k); out.push({ t, cells, key: k }); }
    }
    return out;
  }

  // ---------- puzzle generation ----------
  function neighbors(idx, w, h) {
    const r = Math.floor(idx / w), c = idx % w, out = [];
    if (r > 0) out.push(idx - w);
    if (r < h - 1) out.push(idx + w);
    if (c > 0) out.push(idx - 1);
    if (c < w - 1) out.push(idx + 1);
    return out;
  }

  function isConnected(cellSet, w, h) {
    const cells = [...cellSet];
    if (!cells.length) return true;
    const seen = new Set([cells[0]]); const stack = [cells[0]];
    while (stack.length) {
      const x = stack.pop();
      for (const n of neighbors(x, w, h)) if (cellSet.has(n) && !seen.has(n)) { seen.add(n); stack.push(n); }
    }
    return seen.size === cells.length;
  }

  // Partition a w×h rectangle into polyominoes of size 3..5. Returns array of cell-index arrays or null.
  function partitionRect(w, h, rng) {
    const owner = new Array(w * h).fill(-1);
    const pieces = [];
    const freeNbrs = (i) => neighbors(i, w, h).filter((n) => owner[n] === -1).length;
    for (;;) {
      const free = [];
      for (let i = 0; i < w * h; i++) if (owner[i] === -1) free.push(i);
      if (!free.length) break;
      // seed from the most constrained free cell (ties random) to avoid stranding cells
      let best = Infinity, cands = [];
      for (const i of free) { const f = freeNbrs(i); if (f < best) { best = f; cands = [i]; } else if (f === best) cands.push(i); }
      const seed = cands[ri(rng, cands.length)];
      const target = free.length <= 5 ? free.length : (free.length === 6 ? 3 : 3 + ri(rng, 3));
      if (target < 3) return null;
      const id = pieces.length; const cells = [seed]; owner[seed] = id;
      while (cells.length < target) {
        const front = [];
        for (const x of cells) for (const n of neighbors(x, w, h)) if (owner[n] === -1 && !front.includes(n)) front.push(n);
        if (!front.length) break;
        // prefer frontier cells that are themselves constrained
        front.sort((a, b) => freeNbrs(a) - freeNbrs(b));
        const pickFrom = front.slice(0, Math.max(1, Math.ceil(front.length / 2)));
        const n = pickFrom[ri(rng, pickFrom.length)];
        owner[n] = id; cells.push(n);
      }
      if (cells.length < 3) return null;
      pieces.push(cells);
    }
    return pieces;
  }

  const DIMS = [[4, 4], [4, 5], [5, 5], [5, 6], [6, 6], [6, 7], [7, 7]];

  /** Generate a puzzle for round (1-based). Always solvable: built from a known tiling. */
  function generatePuzzle(round, rng) {
    rng = rng || Math.random;
    const k = PIECES_BY_ROUND[Math.max(0, Math.min(ROUNDS - 1, round - 1))];
    for (let attempt = 0; attempt < 2000; attempt++) {
      // pick a rectangle that holds roughly k + 0..2 pieces
      const fits = DIMS.filter(([a, b]) => a * b >= k * 4 && a * b <= (k + 2) * 4 + 2);
      const [d1, d2] = fits.length ? fits[ri(rng, fits.length)] : DIMS[DIMS.length - 1];
      const [w, h] = rng() < 0.5 ? [d1, d2] : [d2, d1];
      const parts = partitionRect(w, h, rng);
      if (!parts || parts.length < k) continue;
      // remove whole border pieces until k remain, keeping the silhouette connected
      let keep = parts.slice();
      let ok = true;
      while (keep.length > k) {
        const onBorder = shuffle(keep.map((p, i) => i).filter((i) => keep[i].some((x) => {
          const r = Math.floor(x / w), c = x % w; return r === 0 || c === 0 || r === h - 1 || c === w - 1;
        })), rng);
        let removed = false;
        for (const i of onBorder) {
          const rest = keep.filter((_, j) => j !== i);
          const set = new Set(rest.flat());
          if (isConnected(set, w, h)) { keep = rest; removed = true; break; }
        }
        if (!removed) { ok = false; break; }
      }
      if (!ok) continue;
      // reject boring sets where all pieces are identical shapes
      const keys = new Set(keep.map((p) => uniqueOrients(p.map((x) => [Math.floor(x / w), x % w]))[0].key));
      if (keep.length >= 4 && keys.size < 3) continue;
      // crop to bounding box
      const all = keep.flat();
      let r0 = Infinity, c0 = Infinity, r1 = -1, c1 = -1;
      for (const x of all) { const r = Math.floor(x / w), c = x % w; r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
      const W = c1 - c0 + 1, H = r1 - r0 + 1;
      const region = new Array(W * H).fill(false);
      const solution = [];
      const pieces = shuffle(keep, rng).map((cells, id) => {
        const abs = cells.map((x) => [Math.floor(x / w) - r0, (x % w) - c0]);
        abs.forEach(([r, c]) => { region[r * W + c] = true; });
        solution.push({ piece: id, cells: abs.map(([r, c]) => r * W + c).sort((a, b) => a - b) });
        // hand the piece out in a random orientation so the answer isn't given away
        const shape = transform(abs, ri(rng, 8));
        return { id, shape, size: shape.length, orients: uniqueOrients(shape) };
      });
      return { round, w: W, h: H, region, pieces, solution, cellCount: all.length };
    }
    throw new Error('puzzle generation failed');
  }

  // ---------- board state ----------
  function newBoard(puzzle) {
    return {
      puzzle,
      grid: puzzle.region.map((inR) => (inR ? -1 : -2)), // -2 outside, -1 empty, else piece id
      placed: puzzle.pieces.map(() => null), // cells array when placed
      order: [], // placement order of piece ids (most recent last)
      placedBy: puzzle.pieces.map(() => null),
    };
  }

  /** Cells a piece would cover with orientation t whose cell #anchorIdx lands on board cell `at`, or null if it doesn't fit. */
  function fitCells(board, pieceId, t, at, anchorIdx) {
    const P = board.puzzle; const { w, h } = P;
    if (board.placed[pieceId]) return null;
    const cells = transform(P.pieces[pieceId].shape, t);
    const [ar, ac] = cells[anchorIdx || 0];
    const r0 = Math.floor(at / w) - ar, c0 = (at % w) - ac;
    const out = [];
    for (const [r, c] of cells) {
      const rr = r + r0, cc = c + c0;
      if (rr < 0 || cc < 0 || rr >= h || cc >= w) return null;
      const idx = rr * w + cc;
      if (board.grid[idx] !== -1) return null;
      out.push(idx);
    }
    return out;
  }

  /** Try anchor 0 first, then every other cell of the piece as the anchor. */
  function fitAnywhereCovering(board, pieceId, t, at) {
    const n = board.puzzle.pieces[pieceId].size;
    for (let a = 0; a < n; a++) { const f = fitCells(board, pieceId, t, at, a); if (f) return f; }
    return null;
  }

  function place(board, pieceId, cells, who) {
    if (board.placed[pieceId]) throw new Error('piece already placed');
    for (const x of cells) { if (board.grid[x] !== -1) throw new Error('overlap at ' + x); }
    for (const x of cells) board.grid[x] = pieceId;
    board.placed[pieceId] = cells.slice();
    board.placedBy[pieceId] = who == null ? null : who;
    board.order.push(pieceId);
  }

  function remove(board, pieceId) {
    const cells = board.placed[pieceId];
    if (!cells) throw new Error('piece not placed');
    for (const x of cells) board.grid[x] = -1;
    board.placed[pieceId] = null;
    board.placedBy[pieceId] = null;
    board.order = board.order.filter((p) => p !== pieceId);
  }

  function cloneBoard(board) {
    return { puzzle: board.puzzle, grid: board.grid.slice(), placed: board.placed.map((c) => (c ? c.slice() : null)), order: board.order.slice(), placedBy: board.placedBy.slice() };
  }

  const isComplete = (board) => board.grid.every((g) => g !== -1);
  const unplaced = (board) => board.puzzle.pieces.filter((p) => !board.placed[p.id]).map((p) => p.id);

  // ---------- exact-cover solver ----------
  /** Returns an array of {piece, cells} completing the board, or null if impossible. */
  function solve(board) {
    const P = board.puzzle; const { w, h } = P;
    const grid = board.grid.slice();
    const free = unplaced(board);
    const emptyCount = grid.filter((g) => g === -1).length;
    const need = free.reduce((s, id) => s + P.pieces[id].size, 0);
    if (need !== emptyCount) return null;
    const minSize = free.length ? Math.min(...free.map((id) => P.pieces[id].size)) : 0;
    const used = new Array(P.pieces.length).fill(false);
    const out = [];

    function componentsOk() {
      const seen = new Uint8Array(grid.length);
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] !== -1 || seen[i]) continue;
        let size = 0; const st = [i]; seen[i] = 1;
        while (st.length) {
          const x = st.pop(); size++;
          for (const n of neighbors(x, w, h)) if (grid[n] === -1 && !seen[n]) { seen[n] = 1; st.push(n); }
        }
        if (size < minSize) return false;
      }
      return true;
    }

    function rec() {
      let first = -1;
      for (let i = 0; i < grid.length; i++) if (grid[i] === -1) { first = i; break; }
      if (first === -1) return true;
      if (!componentsOk()) return false;
      const fr = Math.floor(first / w), fc = first % w;
      const triedShapes = new Set();
      for (const id of free) {
        if (used[id]) continue;
        const pc = P.pieces[id];
        const canon = pc.orients.map((o) => o.key).sort()[0];
        if (triedShapes.has(canon)) continue;
        triedShapes.add(canon);
        for (const o of pc.orients) {
          const [ar, ac] = o.cells[0];
          const r0 = fr - ar, c0 = fc - ac;
          const cells = [];
          let ok = true;
          for (const [r, c] of o.cells) {
            const rr = r + r0, cc = c + c0;
            if (rr < 0 || cc < 0 || rr >= h || cc >= w || grid[rr * w + cc] !== -1) { ok = false; break; }
            cells.push(rr * w + cc);
          }
          if (!ok) continue;
          for (const x of cells) grid[x] = id;
          used[id] = true; out.push({ piece: id, cells, t: o.t });
          if (rec()) return true;
          out.pop(); used[id] = false;
          for (const x of cells) grid[x] = -1;
        }
      }
      return false;
    }
    return rec() ? out : null;
  }
  const isSolvable = (board) => solve(board) !== null;

  /** Every legal (fitting) placement of every unplaced piece. */
  function allFits(board) {
    const P = board.puzzle; const res = [];
    for (const id of unplaced(board)) {
      for (const o of P.pieces[id].orients) {
        for (let at = 0; at < board.grid.length; at++) {
          if (board.grid[at] !== -1) continue;
          const cells = fitCells(board, id, o.t, at, 0);
          if (cells) res.push({ piece: id, cells, t: o.t });
        }
      }
    }
    return res;
  }

  // ---------- bot AI ----------
  /**
   * Decide ONE action for a bot with the given skill (0..1).
   * Returns {type:'place', piece, cells, t, good} | {type:'remove', piece, reason} | {type:'hesitate'}.
   * Bots "see" the board like a person: they usually spot a correct piece, sometimes force a piece
   * into a spot that dead-ends, and may or may not notice a dead end left by someone else.
   */
  function botDecide(board, skill, rng) {
    rng = rng || Math.random;
    const P = board.puzzle;
    const total = P.pieces.length;
    const placedCount = total - unplaced(board).length;
    const sol = solve(board);
    if (!sol) {
      // the board is a dead end — does the bot notice?
      const notice = TUNE.notice0 + TUNE.notice1 * skill;
      if (rng() < notice) {
        // find the piece whose removal fixes it; prefer the most recent such piece
        const order = board.order.slice().reverse();
        for (const id of order) {
          const test = cloneBoard(board);
          remove(test, id);
          if (isSolvable(test)) return { type: 'remove', piece: id, reason: 'fix' };
        }
        if (board.order.length) return { type: 'remove', piece: board.order[board.order.length - 1], reason: 'reset' };
        return { type: 'hesitate' };
      }
      // didn't notice: tries to cram something in
      const fits = allFits(board);
      if (fits.length && rng() < 0.5) { const f = fits[ri(rng, fits.length)]; return { type: 'place', piece: f.piece, cells: f.cells, t: f.t, good: false }; }
      return { type: 'hesitate' };
    }
    // the board can still be finished. Early pieces are hard to see; the last ones are easy.
    const progress = total ? placedCount / total : 0;
    const remaining = total - placedCount;
    const pRight = remaining === 1 ? 0.97 : Math.min(0.95, skill * (TUNE.right0 + TUNE.right1 * progress));
    const r = rng();
    if (r < pRight) {
      const s = sol[ri(rng, sol.length)];
      return { type: 'place', piece: s.piece, cells: s.cells, t: s.t, good: true };
    }
    if (r < pRight + (1 - pRight) * 0.55) {
      const fits = allFits(board);
      if (fits.length) {
        const f = fits[ri(rng, fits.length)];
        return { type: 'place', piece: f.piece, cells: f.cells, t: f.t, good: null };
      }
    }
    return { type: 'hesitate' };
  }

  /** How many actions a bot gets in its 6-second window. */
  const botActionCount = (skill, rng) => 1 + ((rng || Math.random)() < skill * TUNE.extra ? 1 : 0);
  /** Hidden per-bot skill. */
  const randomBotSkill = (rng) => TUNE.skillLo + (rng || Math.random)() * (TUNE.skillHi - TUNE.skillLo);

  /** Apply a decided action. Returns 'solved' if the puzzle got completed. */
  function applyAction(board, action, who) {
    if (action.type === 'place') place(board, action.piece, action.cells, who);
    else if (action.type === 'remove') remove(board, action.piece);
    return isComplete(board) ? 'solved' : null;
  }

  // ---------- match flow ----------
  /**
   * players: [{name, human?:bool, skill?:number}] (length SEATS). Seats are drawn randomly.
   */
  function createMatch(players, rng) {
    rng = rng || Math.random;
    const seats = shuffle(players.map((_, i) => i), rng); // seats[k] = player index standing in sector k+1
    return {
      players: players.map((p) => Object.assign({ solves: 0 }, p)),
      seats,
      round: 0,
      seatPos: 0, // which sector is in front of the puzzle
      turn: 0, // visits used this round (0..TURNS_PER_ROUND)
      board: null,
      status: 'playing', // 'playing' | 'won' | 'lost'
      history: [], // per round: {round, solver, turns} or {round, failed:true}
    };
  }

  function startRound(match, rng) {
    match.round += 1;
    match.turn = 0;
    match.board = newBoard(generatePuzzle(match.round, rng));
    return match.board;
  }

  const activePlayer = (match) => match.seats[match.seatPos];
  const rotation = (match) => Math.floor(match.turn / SEATS) + 1;

  /** Call when the active player's window ends without solving. Returns 'next' | 'failed'. */
  function endTurn(match) {
    match.turn += 1;
    if (match.turn >= TURNS_PER_ROUND) {
      match.status = 'lost';
      match.history.push({ round: match.round, failed: true, turns: match.turn });
      return 'failed';
    }
    match.seatPos = (match.seatPos + 1) % SEATS;
    return 'next';
  }

  /** Call when the active player completed the puzzle. Returns 'next-round' | 'won'. */
  function markSolved(match) {
    const pi = activePlayer(match);
    match.players[pi].solves += 1;
    match.history.push({ round: match.round, solver: pi, turns: match.turn + 1 });
    match.seatPos = (match.seatPos + 1) % SEATS; // roundabout restarts with the next sector
    if (match.round >= ROUNDS) { match.status = 'won'; return 'won'; }
    return 'next-round';
  }

  /** Personal reward: one piece per solve after the first. */
  const piecesEarned = (solves) => Math.max(0, solves - 1);

  const api = {
    ROUNDS, SEATS, ROTATIONS, TURNS_PER_ROUND, PIECES_BY_ROUND,
    mulberry32, shuffle, normalize, transform, rotateT, flipT, uniqueOrients, shapeKey,
    generatePuzzle, partitionRect, isConnected,
    newBoard, cloneBoard, fitCells, fitAnywhereCovering, place, remove, isComplete, unplaced, solve, isSolvable, allFits,
    TUNE, botDecide, botActionCount, randomBotSkill, applyAction,
    createMatch, startRound, activePlayer, rotation, endTurn, markSolved, piecesEarned,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.CoopPuzzleEngine = api;
})();
