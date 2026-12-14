/* Symmetrical Puzzle — pure logic (no DOM). Usable in the browser (window.SymPuzzleEngine) and Node (require). */
(function () {
  'use strict';

  const N = 8; // board is N x N
  const LEVELS = [
    { name: 'Puzzle 1', cells: 12, pieces: 3 },
    { name: 'Puzzle 2', cells: 16, pieces: 4 },
    { name: 'Puzzle 3', cells: 20, pieces: 5 },
  ];
  const TIME_LIMIT = 720; // seconds for all three puzzles
  const HINTS = 3;
  const HINT_LOCK = 10; // seconds your hands are tied after a hint
  // Rival base solve times (seconds) per puzzle, before skill & noise.
  const BASE_TIMES = [55, 90, 135];
  const PACE = {
    relaxed: { label: 'Relaxed', mult: 1.5 },
    standard: { label: 'Standard', mult: 1.0 },
    sharp: { label: 'Sharp', mult: 0.7 },
  };

  // ---------- geometry ----------
  const key = (x, y) => x + ',' + y;
  function bbox(cells) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of cells) { if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; }
    return { minX, minY, maxX, maxY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }
  function normalize(cells) {
    const b = bbox(cells);
    return cells.map(([x, y]) => [x - b.minX, y - b.minY]).sort((a, c) => a[1] - c[1] || a[0] - c[0]);
  }
  const rotate = (cells) => normalize(cells.map(([x, y]) => [-y, x])); // 90° clockwise
  const flip = (cells) => normalize(cells.map(([x, y]) => [-x, y]));   // mirror left-right
  const sig = (cells) => normalize(cells).map(([x, y]) => key(x, y)).join(';');
  function orientations(cells) {
    const out = []; const seen = new Set();
    let c = normalize(cells);
    for (let f = 0; f < 2; f++) {
      for (let r = 0; r < 4; r++) { const s = sig(c); if (!seen.has(s)) { seen.add(s); out.push(c); } c = rotate(c); }
      c = flip(c);
    }
    return out;
  }
  function sameShape(a, b) { const s = sig(b); return orientations(a).some((o) => sig(o) === s); }

  function isConnected(cells) {
    if (!cells.length) return false;
    const set = new Set(cells.map(([x, y]) => key(x, y)));
    const seen = new Set([key(cells[0][0], cells[0][1])]);
    const stack = [cells[0]];
    while (stack.length) {
      const [x, y] = stack.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = key(x + dx, y + dy);
        if (set.has(k) && !seen.has(k)) { seen.add(k); stack.push([x + dx, y + dy]); }
      }
    }
    return seen.size === set.size;
  }

  /** Lines of mirror symmetry of a cell set: subset of ['vertical','horizontal','diagonal','anti-diagonal']. */
  function symmetryAxes(cells) {
    if (!cells.length) return [];
    const b = bbox(cells);
    const set = new Set(cells.map(([x, y]) => key(x, y)));
    const test = (fn) => cells.every(([x, y]) => { const [a, c] = fn(x, y); return set.has(key(a, c)); });
    const axes = [];
    if (test((x, y) => [b.minX + b.maxX - x, y])) axes.push('vertical');
    if (test((x, y) => [x, b.minY + b.maxY - y])) axes.push('horizontal');
    if (b.w === b.h) {
      if (test((x, y) => [b.minX + (y - b.minY), b.minY + (x - b.minX)])) axes.push('diagonal');
      if (test((x, y) => [b.minX + (b.maxY - y), b.minY + (b.maxX - x)])) axes.push('anti-diagonal');
    }
    return axes;
  }

  // ---------- board ----------
  function newBoard(n) { return { n: n || N, cells: new Array((n || N) * (n || N)).fill(-1), placed: {} }; }
  function canPlace(board, abs) {
    return abs.every(([x, y]) => x >= 0 && y >= 0 && x < board.n && y < board.n && board.cells[y * board.n + x] === -1);
  }
  function place(board, id, abs) {
    if (board.placed[id]) throw new Error('piece already placed');
    if (!canPlace(board, abs)) throw new Error('illegal placement');
    for (const [x, y] of abs) board.cells[y * board.n + x] = id;
    board.placed[id] = abs.map((c) => c.slice());
  }
  function remove(board, id) {
    const abs = board.placed[id]; if (!abs) return;
    for (const [x, y] of abs) board.cells[y * board.n + x] = -1;
    delete board.placed[id];
  }
  /** Placement of `cells` that covers (x,y): prefer the piece's first square on the tapped square, else any fitting offset. */
  function placementCovering(board, cells, x, y) {
    for (const [cx, cy] of cells) {
      const abs = cells.map(([a, b]) => [a - cx + x, b - cy + y]);
      if (canPlace(board, abs)) return abs;
    }
    return null;
  }
  /** Shift a placed piece by (dx,dy) if legal. Returns new abs or null. */
  function shifted(board, id, dx, dy) {
    const abs = board.placed[id]; if (!abs) return null;
    const moved = abs.map(([x, y]) => [x + dx, y + dy]);
    remove(board, id);
    const ok = canPlace(board, moved);
    place(board, id, ok ? moved : abs);
    return ok ? moved : null;
  }
  const placedCount = (board) => Object.keys(board.placed).length;
  function unionCells(board) {
    const out = [];
    for (let i = 0; i < board.cells.length; i++) if (board.cells[i] !== -1) out.push([i % board.n, (i / board.n) | 0]);
    return out;
  }
  /** Evaluate a board against a puzzle. */
  function check(board, puzzle) {
    const all = puzzle.pieces.every((p) => !!board.placed[p.id]);
    const cells = unionCells(board);
    const connected = cells.length > 0 && isConnected(cells);
    const axes = cells.length ? symmetryAxes(cells) : [];
    return { allPlaced: all, connected, axes, solved: all && connected && axes.length > 0 };
  }

  // ---------- generator ----------
  function randInt(rng, lo, hi) { return lo + Math.floor(rng() * (hi - lo + 1)); }
  function shuffle(a, rng) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  /** Build a connected shape of ~target cells with a vertical mirror line, inside an N x N board. */
  function symmetricShape(target, rng) {
    for (let tries = 0; tries < 500; tries++) {
      const onCol = rng() < 0.5; // axis through column 3 (width odd) or between columns 3|4 (width even)
      const mirror = onCol ? (x) => 6 - x : (x) => 7 - x;
      const half = new Set();
      const start = [3, randInt(rng, 2, 5)];
      half.add(key(start[0], start[1]));
      const total = () => { let t = 0; for (const k of half) { const x = +k.split(',')[0]; t += (onCol && x === 3) ? 1 : 2; } return t; };
      let guard = 0;
      while (total() < target - 1 && guard++ < 200) {
        const front = [];
        for (const k of half) {
          const [x, y] = k.split(',').map(Number);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx > 3 || ny < 0 || ny >= N || half.has(key(nx, ny))) continue;
            front.push([nx, ny]);
          }
        }
        if (!front.length) break;
        const [nx, ny] = front[Math.floor(rng() * front.length)];
        half.add(key(nx, ny));
      }
      const t = total();
      if (t < target - 1 || t > target + 1) continue;
      const cells = []; const seen = new Set();
      for (const k of half) {
        const [x, y] = k.split(',').map(Number);
        for (const xx of [x, mirror(x)]) { const kk = key(xx, y); if (!seen.has(kk)) { seen.add(kk); cells.push([xx, y]); } }
      }
      // Prefer shapes that are not plain rectangles (too easy) and that fit the board.
      const b = bbox(cells);
      if (b.w * b.h === cells.length) continue;
      if (!isConnected(cells)) continue;
      return cells;
    }
    return null;
  }

  /** Split cells into k connected pieces of size 2..7, sizes roughly balanced. */
  function partition(cells, k, rng) {
    const set = new Set(cells.map(([x, y]) => key(x, y)));
    for (let tries = 0; tries < 300; tries++) {
      const owner = new Map();
      const seeds = shuffle(cells, rng).slice(0, k);
      const groups = seeds.map((c, i) => { owner.set(key(c[0], c[1]), i); return [c]; });
      const maxSize = Math.min(7, Math.ceil(cells.length / k) + 2);
      let progress = true;
      while (owner.size < cells.length && progress) {
        progress = false;
        const order = groups.map((g, i) => i).sort((a, b) => groups[a].length - groups[b].length || rng() - 0.5);
        for (const gi of order) {
          if (groups[gi].length >= maxSize) continue;
          const front = [];
          for (const [x, y] of groups[gi]) {
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const kk = key(x + dx, y + dy);
              if (set.has(kk) && !owner.has(kk)) front.push([x + dx, y + dy]);
            }
          }
          if (!front.length) continue;
          const c = front[Math.floor(rng() * front.length)];
          owner.set(key(c[0], c[1]), gi); groups[gi].push(c);
          progress = true; break;
        }
      }
      if (owner.size < cells.length) continue;
      if (groups.some((g) => g.length < 2 || g.length > 7)) continue;
      // Avoid more than one monomino/domino and avoid a set where every piece is a straight line.
      if (groups.filter((g) => g.length <= 2).length > (k >= 4 ? 1 : 0)) continue;
      if (groups.every((g) => { const b = bbox(g); return b.w === 1 || b.h === 1; })) continue;
      return groups;
    }
    return null;
  }

  /** Generate puzzle for level index (0..2). Solvable by construction: `solution` is one valid layout. */
  function generatePuzzle(level, rng) {
    rng = rng || Math.random;
    const L = LEVELS[level];
    for (let tries = 0; tries < 200; tries++) {
      const shape = symmetricShape(L.cells, rng);
      if (!shape) continue;
      const groups = partition(shape, L.pieces, rng);
      if (!groups) continue;
      const order = shuffle(groups.map((g, i) => i), rng);
      const pieces = []; const solution = {};
      order.forEach((gi, id) => {
        const g = groups[gi];
        const ors = orientations(g);
        pieces.push({ id, size: g.length, cells: ors[Math.floor(rng() * ors.length)] });
        solution[id] = g.map((c) => c.slice());
      });
      return { level, n: N, pieces, solution, shapeSize: shape.length };
    }
    throw new Error('generator failed');
  }

  /** Hint: put piece `id` at its reference-solution spot, returning ids of pieces that had to be moved out. */
  function applyHint(board, puzzle) {
    // pick the first piece not already at its solution spot
    const at = (id) => !!board.placed[id] && puzzle.solution[id].every(([x, y]) => board.cells[y * board.n + x] === id);
    const target = puzzle.pieces.find((p) => !at(p.id));
    if (!target) return null;
    const id = target.id; const abs = puzzle.solution[id];
    remove(board, id);
    const bumped = new Set();
    for (const [x, y] of abs) { const o = board.cells[y * board.n + x]; if (o !== -1) bumped.add(o); }
    for (const o of bumped) remove(board, o);
    place(board, id, abs);
    return { id, bumped: [...bumped] };
  }

  // ---------- rivals ----------
  /** Hidden cumulative finish times (seconds) for each puzzle, for one rival. */
  function rivalSchedule(pace, rng) {
    rng = rng || Math.random;
    const m = (PACE[pace] || PACE.standard).mult;
    const skill = 0.75 + rng() * 0.5;
    let t = 0; const finish = [];
    for (let i = 0; i < LEVELS.length; i++) {
      const noise = 0.7 + rng() * 0.7;
      t += BASE_TIMES[i] * m * skill * noise;
      finish.push(Math.round(t));
    }
    return { skill, finish };
  }
  const rivalProgress = (sched, t) => sched.finish.filter((f) => f <= t).length;

  /** Outcome for the human given finish time (or null if not finished) and rival schedules. */
  function outcome(youFinish, scheds) {
    const done = (t) => scheds.filter((s) => s.finish[s.finish.length - 1] <= t).length;
    if (youFinish == null || youFinish > TIME_LIMIT) return { survive: false, reason: 'time' };
    const ahead = done(youFinish);
    return { survive: ahead < scheds.length, place: ahead + 1, reason: ahead < scheds.length ? 'finished' : 'beaten' };
  }

  const api = {
    N, LEVELS, TIME_LIMIT, HINTS, HINT_LOCK, PACE, BASE_TIMES,
    bbox, normalize, rotate, flip, sig, orientations, sameShape, isConnected, symmetryAxes,
    newBoard, canPlace, place, remove, placementCovering, shifted, placedCount, unionCells, check,
    symmetricShape, partition, generatePuzzle, applyHint, rivalSchedule, rivalProgress, outcome,
  };
  if (typeof window !== 'undefined') window.SymPuzzleEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
