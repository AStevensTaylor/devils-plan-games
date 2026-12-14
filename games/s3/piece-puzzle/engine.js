/*
 * Piece Puzzle engine — pure logic, no DOM.
 * Polyomino tiling puzzles (8 pieces fill a rectangle) + simulated rival schedules.
 */
(function () {
  'use strict';

  const DIFFICULTY = {
    easy:   { key: 'easy',   label: 'Easy',   w: 5, h: 6, pieces: 8, limit: 240, botBase: 55 },
    normal: { key: 'normal', label: 'Normal', w: 5, h: 8, pieces: 8, limit: 360, botBase: 110 },
    hard:   { key: 'hard',   label: 'Hard',   w: 6, h: 8, pieces: 8, limit: 480, botBase: 190 },
  };
  const PACE = { relaxed: 1.5, standard: 1.0, cutthroat: 0.7 };

  // Small seeded RNG (mulberry32) so puzzles are reproducible in tests.
  function makeRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rint = (rng, n) => Math.floor(rng() * n);

  // ---------- Shape geometry ----------
  // A shape is an array of [x, y] cells. normalize: shift to min 0, sort.
  function normalize(cells) {
    let mx = Infinity, my = Infinity;
    for (const [x, y] of cells) { if (x < mx) mx = x; if (y < my) my = y; }
    return cells.map(([x, y]) => [x - mx, y - my]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  }
  const rotate = (cells) => normalize(cells.map(([x, y]) => [-y, x])); // 90° clockwise (screen coords)
  const flip = (cells) => normalize(cells.map(([x, y]) => [-x, y]));   // mirror left-right
  const key = (cells) => normalize(cells).map((c) => c.join(',')).join(';');
  function orientations(cells) {
    const out = []; const seen = new Set();
    let s = normalize(cells);
    for (let f = 0; f < 2; f++) {
      for (let r = 0; r < 4; r++) {
        const k = key(s);
        if (!seen.has(k)) { seen.add(k); out.push(s); }
        s = rotate(s);
      }
      s = flip(s);
    }
    return out;
  }
  // Canonical key, identical for all rotations/reflections of a shape.
  const canonical = (cells) => orientations(cells).map(key).sort()[0];
  const bbox = (cells) => {
    let w = 0, h = 0;
    for (const [x, y] of cells) { if (x + 1 > w) w = x + 1; if (y + 1 > h) h = y + 1; }
    return { w, h };
  };

  // ---------- Puzzle generation ----------
  // Partition a w×h rectangle into n connected regions by balanced simultaneous growth.
  function partition(w, h, n, rng) {
    const owner = new Array(w * h).fill(-1);
    const sizes = new Array(n).fill(0);
    const seeds = [];
    // seeds spread out: pick random distinct cells
    while (seeds.length < n) {
      const c = rint(rng, w * h);
      if (owner[c] === -1) { owner[c] = seeds.length; sizes[seeds.length] = 1; seeds.push(c); }
    }
    let empty = w * h - n;
    const nbrs = (c) => {
      const x = c % w, y = (c / w) | 0, out = [];
      if (x > 0) out.push(c - 1); if (x < w - 1) out.push(c + 1);
      if (y > 0) out.push(c - w); if (y < h - 1) out.push(c + w);
      return out;
    };
    let guard = 0;
    while (empty > 0 && guard++ < 100000) {
      // candidate frontier for each region
      const order = [...Array(n).keys()].sort((a, b) => sizes[a] - sizes[b] || rng() - 0.5);
      let grown = false;
      for (const r of order) {
        const front = [];
        for (let c = 0; c < w * h; c++) {
          if (owner[c] !== r) continue;
          for (const d of nbrs(c)) if (owner[d] === -1) front.push(d);
        }
        if (front.length) {
          const d = front[rint(rng, front.length)];
          owner[d] = r; sizes[r]++; empty--; grown = true; break;
        }
      }
      if (!grown) return null;
    }
    const regions = Array.from({ length: n }, () => []);
    for (let c = 0; c < w * h; c++) regions[owner[c]].push([c % w, (c / w) | 0]);
    return regions;
  }

  /**
   * generatePuzzle(diffKey, seed) -> { w, h, pieces: [{ id, cells (normalized, random orientation), size }],
   *   solution: [{ id, cells: absolute [x,y] }] }
   */
  function generatePuzzle(diffKey, seed) {
    const d = DIFFICULTY[diffKey] || DIFFICULTY.normal;
    const rng = makeRng(seed == null ? (Math.random() * 2 ** 32) >>> 0 : seed);
    const avg = (d.w * d.h) / d.pieces;
    for (let attempt = 0; attempt < 2000; attempt++) {
      const regions = partition(d.w, d.h, d.pieces, rng);
      if (!regions) continue;
      const sizes = regions.map((r) => r.length);
      const lo = Math.min(...sizes), hi = Math.max(...sizes);
      if (lo < Math.max(3, Math.floor(avg) - 1) || hi > Math.ceil(avg) + 1) continue;
      // Avoid too many duplicate shapes (keeps the puzzle interesting).
      const canon = regions.map(canonical);
      const distinct = new Set(canon).size;
      if (distinct < d.pieces - 1) continue;
      // Avoid boring straight bars longer than 3.
      if (regions.some((r) => { const b = bbox(normalize(r)); return r.length > 3 && (b.w === 1 || b.h === 1); })) continue;
      // Shuffle piece order and give each a random orientation.
      const idx = regions.map((_, i) => i);
      for (let i = idx.length - 1; i > 0; i--) { const j = rint(rng, i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      const pieces = [], solution = [];
      idx.forEach((ri, id) => {
        const ors = orientations(regions[ri]);
        pieces.push({ id, cells: ors[rint(rng, ors.length)], size: regions[ri].length });
        solution.push({ id, cells: regions[ri].map((c) => c.slice()) });
      });
      return { w: d.w, h: d.h, diff: d.key, pieces, solution };
    }
    throw new Error('Puzzle generation failed');
  }

  // ---------- Board state ----------
  // board: Array(w*h) of piece id or -1. placements: { [id]: absolute cells }.
  function newBoard(p) { return { w: p.w, h: p.h, cells: new Array(p.w * p.h).fill(-1), placed: {} }; }
  function absCells(shape, ox, oy) { return shape.map(([x, y]) => [x + ox, y + oy]); }
  function canPlace(board, abs) {
    for (const [x, y] of abs) {
      if (x < 0 || y < 0 || x >= board.w || y >= board.h) return false;
      if (board.cells[y * board.w + x] !== -1) return false;
    }
    return true;
  }
  function place(board, id, abs) {
    if (board.placed[id]) throw new Error('piece already placed');
    if (!canPlace(board, abs)) throw new Error('illegal placement');
    for (const [x, y] of abs) board.cells[y * board.w + x] = id;
    board.placed[id] = abs.map((c) => c.slice());
  }
  function remove(board, id) {
    const abs = board.placed[id];
    if (!abs) return false;
    for (const [x, y] of abs) board.cells[y * board.w + x] = -1;
    delete board.placed[id];
    return true;
  }
  const placedCount = (board) => Object.keys(board.placed).length;
  const isSolved = (board, puzzle) => placedCount(board) === puzzle.pieces.length && board.cells.every((c) => c !== -1);

  /**
   * Find a placement of `shape` covering cell (tx, ty), preferring the shape's anchor
   * (its first cell) on the tapped cell. Returns absolute cells or null.
   */
  function placementCovering(board, shape, tx, ty) {
    for (const [ax, ay] of shape) {
      const abs = absCells(shape, tx - ax, ty - ay);
      if (canPlace(board, abs)) return abs;
    }
    return null;
  }

  // ---------- Solver (used for hints and for verifying puzzles) ----------
  /** solve(board, puzzle) -> { [id]: absCells } completing the board, or null. Does not mutate board. */
  function solve(board, puzzle, limitNodes) {
    const b = { w: board.w, h: board.h, cells: board.cells.slice(), placed: {} };
    const remaining = puzzle.pieces.filter((p) => !board.placed[p.id]);
    const ors = remaining.map((p) => ({ id: p.id, ors: orientations(p.cells) }));
    const used = new Set();
    const result = {};
    let nodes = 0; const LIMIT = limitNodes || 2e6;
    // Prune: every empty region must have size expressible... simple check: smallest empty component >= smallest remaining piece.
    function minPiece() { let m = Infinity; for (const o of ors) if (!used.has(o.id)) m = Math.min(m, o.ors[0].length); return m; }
    function componentsOk() {
      const m = minPiece(); if (m === Infinity) return true;
      const seen = new Uint8Array(b.w * b.h);
      for (let c = 0; c < b.cells.length; c++) {
        if (b.cells[c] !== -1 || seen[c]) continue;
        let size = 0; const st = [c]; seen[c] = 1;
        while (st.length) {
          const k = st.pop(); size++;
          const x = k % b.w, y = (k / b.w) | 0;
          const ns = [];
          if (x > 0) ns.push(k - 1); if (x < b.w - 1) ns.push(k + 1);
          if (y > 0) ns.push(k - b.w); if (y < b.h - 1) ns.push(k + b.w);
          for (const n of ns) if (!seen[n] && b.cells[n] === -1) { seen[n] = 1; st.push(n); }
        }
        if (size < m) return false;
      }
      return true;
    }
    function rec() {
      if (++nodes > LIMIT) return false;
      const first = b.cells.indexOf(-1);
      if (first === -1) return used.size === ors.length;
      const fx = first % b.w, fy = (first / b.w) | 0;
      for (const o of ors) {
        if (used.has(o.id)) continue;
        for (const s of o.ors) {
          // the first empty cell (row-major) must be covered by the shape's first cell (row-major)
          const abs = absCells(s, fx - s[0][0], fy - s[0][1]);
          if (!canPlace(b, abs)) continue;
          for (const [x, y] of abs) b.cells[y * b.w + x] = o.id;
          used.add(o.id); result[o.id] = abs;
          if (componentsOk() && rec()) return true;
          used.delete(o.id); delete result[o.id];
          for (const [x, y] of abs) b.cells[y * b.w + x] = -1;
        }
      }
      return false;
    }
    const emptyCount = b.cells.filter((c) => c === -1).length;
    const need = remaining.reduce((s, p) => s + p.cells.length, 0);
    if (emptyCount !== need) return null;
    if (!componentsOk()) return null;
    return rec() ? result : null;
  }

  // ---------- Rival (bot) schedules ----------
  /**
   * Each rival has a hidden finish time. Returns { finish, events: [{ t (seconds), count }] }
   * where count is pieces placed after the event (may dip when a rival backtracks).
   */
  function botSchedule(diffKey, paceKey, skill, rng) {
    const d = DIFFICULTY[diffKey] || DIFFICULTY.normal;
    const pace = PACE[paceKey] || 1;
    rng = rng || Math.random;
    // log-normal-ish noise around base * skill * pace
    const noise = Math.exp((rng() + rng() + rng() - 1.5) * 0.35);
    let finish = d.botBase * pace * skill * noise;
    finish = Math.max(d.botBase * 0.35, Math.min(finish, d.limit * 0.85));
    const n = d.pieces;
    // Build a random path of placements with a couple of backtracks.
    const steps = [];
    let count = 0;
    let backtracks = rint(rng, 3); // 0..2
    while (count < n) {
      if (backtracks > 0 && count >= 3 && rng() < 0.18) {
        const drop = 1 + rint(rng, Math.min(2, count));
        count -= drop; backtracks--; steps.push(count);
      } else { count++; steps.push(count); }
    }
    // Weights: early pieces are quick, middle ones are slow (the "thinking" phase), last one quick.
    const weights = steps.map((c, i) => 0.5 + rng() * 1.2 + (i > steps.length * 0.3 && i < steps.length * 0.85 ? 0.8 : 0));
    const total = weights.reduce((a, b) => a + b, 0);
    let t = 0;
    const events = steps.map((c, i) => { t += (weights[i] / total) * finish; return { t, count: c }; });
    events[events.length - 1].t = finish;
    return { finish, events };
  }

  /** Bot skills for 3 rivals: one sharp, one average, one slower. */
  function rivalSkills(rng) {
    rng = rng || Math.random;
    return [0.75 + rng() * 0.15, 0.95 + rng() * 0.15, 1.15 + rng() * 0.2];
  }

  const api = {
    DIFFICULTY, PACE, makeRng, normalize, rotate, flip, orientations, canonical, bbox, key,
    partition, generatePuzzle, newBoard, absCells, canPlace, place, remove, placedCount, isSolved,
    placementCovering, solve, botSchedule, rivalSkills,
  };
  if (typeof window !== 'undefined') window.PiecePuzzleEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
