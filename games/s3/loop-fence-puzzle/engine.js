/*
 * Loop Fence Puzzle engine (Slitherlink-style). Pure logic, no DOM.
 *
 * Board: w x h cells, (w+1) x (h+1) dots.
 * Edge indexing:
 *   horizontal edge above cell row r (r = 0..h), column c (0..w-1): r*w + c
 *   vertical edge left of column c (c = 0..w), row r (0..h-1):      (h+1)*w + r*(w+1) + c
 * Edge state: 0 = empty, 1 = line, 2 = cross (X, "definitely no line").
 */
(function () {
  'use strict';

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const DIFFS = {
    easy: { key: 'easy', label: 'Easy', w: 5, h: 5, botBase: 70 },
    medium: { key: 'medium', label: 'Medium', w: 6, h: 6, botBase: 120 },
    hard: { key: 'hard', label: 'Hard', w: 7, h: 7, botBase: 190 },
  };

  function edgeCount(w, h) { return (h + 1) * w + h * (w + 1); }
  function hEdge(w, h, r, c) { return r * w + c; }
  function vEdge(w, h, r, c) { return (h + 1) * w + r * (w + 1) + c; }
  /** The four edges around cell (r,c): [top, right, bottom, left]. */
  function cellEdges(w, h, r, c) {
    return [hEdge(w, h, r, c), vEdge(w, h, r, c + 1), hEdge(w, h, r + 1, c), vEdge(w, h, r, c)];
  }
  /** Edge -> its two endpoint dots as [r, c] (dot coordinates). */
  function edgeDots(w, h, e) {
    const nh = (h + 1) * w;
    if (e < nh) { const r = Math.floor(e / w), c = e % w; return [[r, c], [r, c + 1]]; }
    const k = e - nh; const r = Math.floor(k / (w + 1)), c = k % (w + 1);
    return [[r, c], [r + 1, c]];
  }
  function isHorizontal(w, h, e) { return e < (h + 1) * w; }

  // ---------------- Colouring (inside/outside) validity ----------------
  // A colouring (1 = inside, 0 = outside) gives exactly one simple loop iff:
  //  inside non-empty and 4-connected, outside (incl. the virtual border) 4-connected,
  //  and no 2x2 "checkerboard" pinch at any interior dot.
  function colouringValid(w, h, col) {
    const n = w * h;
    let start = -1, insideCount = 0;
    for (let i = 0; i < n; i++) if (col[i] === 1) { insideCount++; if (start < 0) start = i; }
    if (insideCount === 0) return false;
    // inside connected
    const seen = new Uint8Array(n); const st = [start]; seen[start] = 1; let cnt = 0;
    while (st.length) {
      const i = st.pop(); cnt++; const r = (i / w) | 0, c = i % w;
      const nb = [];
      if (r > 0) nb.push(i - w); if (r < h - 1) nb.push(i + w); if (c > 0) nb.push(i - 1); if (c < w - 1) nb.push(i + 1);
      for (const j of nb) if (!seen[j] && col[j] === 1) { seen[j] = 1; st.push(j); }
    }
    if (cnt !== insideCount) return false;
    // outside connected to the border
    const seen2 = new Uint8Array(n); const st2 = []; let outCount = n - insideCount, cnt2 = 0;
    for (let i = 0; i < n; i++) {
      const r = (i / w) | 0, c = i % w;
      if (col[i] === 0 && (r === 0 || c === 0 || r === h - 1 || c === w - 1)) { seen2[i] = 1; st2.push(i); }
    }
    while (st2.length) {
      const i = st2.pop(); cnt2++; const r = (i / w) | 0, c = i % w;
      const nb = [];
      if (r > 0) nb.push(i - w); if (r < h - 1) nb.push(i + w); if (c > 0) nb.push(i - 1); if (c < w - 1) nb.push(i + 1);
      for (const j of nb) if (!seen2[j] && col[j] === 0) { seen2[j] = 1; st2.push(j); }
    }
    if (cnt2 !== outCount) return false;
    // pinch
    for (let r = 1; r < h; r++) for (let c = 1; c < w; c++) {
      const a = col[(r - 1) * w + c - 1], b = col[(r - 1) * w + c], d = col[r * w + c - 1], e = col[r * w + c];
      if (a === e && b === d && a !== b) return false;
    }
    return true;
  }

  function colourAt(w, h, col, r, c) { return (r < 0 || c < 0 || r >= h || c >= w) ? 0 : col[r * w + c]; }

  function edgesFromColouring(w, h, col) {
    const edges = new Uint8Array(edgeCount(w, h));
    for (let r = 0; r <= h; r++) for (let c = 0; c < w; c++)
      if (colourAt(w, h, col, r - 1, c) !== colourAt(w, h, col, r, c)) edges[hEdge(w, h, r, c)] = 1;
    for (let r = 0; r < h; r++) for (let c = 0; c <= w; c++)
      if (colourAt(w, h, col, r, c - 1) !== colourAt(w, h, col, r, c)) edges[vEdge(w, h, r, c)] = 1;
    return edges;
  }

  function cluesFromColouring(w, h, col) {
    const clues = new Array(w * h);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const me = col[r * w + c]; let d = 0;
      if (colourAt(w, h, col, r - 1, c) !== me) d++;
      if (colourAt(w, h, col, r + 1, c) !== me) d++;
      if (colourAt(w, h, col, r, c - 1) !== me) d++;
      if (colourAt(w, h, col, r, c + 1) !== me) d++;
      clues[r * w + c] = d;
    }
    return clues;
  }

  // ---------------- Solver (counts solutions up to `limit`) ----------------
  // Searches over cell colourings with clue propagation. Returns { count, nodes }.
  function countSolutions(w, h, clues, limit, nodeCap) {
    limit = limit || 2; nodeCap = nodeCap || 2000000;
    const n = w * h;
    const col = new Int8Array(n).fill(-1);
    const nbs = []; // neighbour indices (-1 = virtual outside)
    for (let i = 0; i < n; i++) {
      const r = (i / w) | 0, c = i % w;
      nbs.push([r > 0 ? i - w : -1, r < h - 1 ? i + w : -1, c > 0 ? i - 1 : -1, c < w - 1 ? i + 1 : -1]);
    }
    const trail = [];
    let count = 0, nodes = 0, aborted = false;
    const val = (j) => (j < 0 ? 0 : col[j]);

    function set(i, v) { col[i] = v; trail.push(i); }

    // check + propagate around a set of cells; returns false on contradiction
    function propagate(queue) {
      while (queue.length) {
        const k = queue.pop();
        // check clue of k and pinch blocks around k
        const cands = [k, ...nbs[k].filter((x) => x >= 0)];
        for (const q of cands) {
          const cl = clues[q];
          if (cl == null) continue;
          const me = col[q];
          let inN = 0, outN = 0; const unk = [];
          for (const j of nbs[q]) { const v = val(j); if (v === 1) inN++; else if (v === 0) outN++; else unk.push(j); }
          if (me === -1) {
            // if me=1: diffs = outN ; if me=0: diffs = inN
            const ok1 = outN <= cl && outN + unk.length >= cl;
            const ok0 = inN <= cl && inN + unk.length >= cl;
            if (!ok1 && !ok0) return false;
            if (ok1 !== ok0) { set(q, ok1 ? 1 : 0); queue.push(q); }
            continue;
          }
          const d = me === 1 ? outN : inN;
          if (d > cl || d + unk.length < cl) return false;
          if (unk.length) {
            if (d === cl) { for (const j of unk) { set(j, me); queue.push(j); } }
            else if (d + unk.length === cl) { for (const j of unk) { set(j, 1 - me); queue.push(j); } }
          }
        }
        // pinch check for the up to four 2x2 blocks containing k
        const r = (k / w) | 0, c = k % w;
        for (let dr = 0; dr <= 1; dr++) for (let dc = 0; dc <= 1; dc++) {
          const r0 = r - dr, c0 = c - dc;
          if (r0 < 0 || c0 < 0 || r0 + 1 >= h || c0 + 1 >= w) continue;
          const a = col[r0 * w + c0], b = col[r0 * w + c0 + 1], d = col[(r0 + 1) * w + c0], e = col[(r0 + 1) * w + c0 + 1];
          if (a < 0 || b < 0 || d < 0 || e < 0) continue;
          if (a === e && b === d && a !== b) return false;
        }
      }
      return true;
    }

    function undo(mark) { while (trail.length > mark) col[trail.pop()] = -1; }

    function rec() {
      if (count >= limit || aborted) return;
      if (++nodes > nodeCap) { aborted = true; return; }
      let i = -1;
      for (let x = 0; x < n; x++) if (col[x] === -1) { i = x; break; }
      if (i < 0) {
        if (colouringValid(w, h, col)) count++;
        return;
      }
      for (const v of [0, 1]) {
        const mark = trail.length;
        set(i, v);
        if (propagate([i])) rec();
        undo(mark);
        if (count >= limit || aborted) return;
      }
    }
    // initial propagation over every clue cell
    const q0 = [];
    for (let i = 0; i < n; i++) if (clues[i] != null) q0.push(i);
    if (propagate(q0)) rec();
    return { count, nodes, aborted };
  }

  // ---------------- Generator ----------------
  function randomColouring(w, h, rng) {
    const n = w * h;
    for (let attempt = 0; attempt < 200; attempt++) {
      const col = new Int8Array(n);
      const start = Math.floor(rng() * n);
      col[start] = 1; let size = 1;
      const target = Math.round(n * (0.42 + rng() * 0.18));
      let fails = 0;
      while (size < target && fails < 400) {
        // candidate outside cells adjacent to inside
        const cand = [];
        for (let i = 0; i < n; i++) {
          if (col[i] !== 0) continue;
          const r = (i / w) | 0, c = i % w;
          if ((r > 0 && col[i - w]) || (r < h - 1 && col[i + w]) || (c > 0 && col[i - 1]) || (c < w - 1 && col[i + 1])) cand.push(i);
        }
        if (!cand.length) break;
        const pick = cand[Math.floor(rng() * cand.length)];
        col[pick] = 1;
        if (colouringValid(w, h, col)) size++;
        else { col[pick] = 0; fails++; }
      }
      if (size >= Math.max(4, target - 2) && colouringValid(w, h, col)) return col;
    }
    // fallback: a simple rectangle
    const col = new Int8Array(n);
    for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) col[r * w + c] = 1;
    return col;
  }

  /**
   * generate(diffKey | {w,h}, seed) -> puzzle
   * puzzle = { w, h, clues: (number|null)[], solution: Uint8Array edges(0/1), colouring, seed, givens, nodes }
   */
  function generate(diff, seed) {
    const d = typeof diff === 'string' ? DIFFS[diff] : diff;
    const w = d.w, h = d.h;
    if (seed == null) seed = Math.floor(Math.random() * 2 ** 31);
    const rng = mulberry32(seed);
    const col = randomColouring(w, h, rng);
    const full = cluesFromColouring(w, h, col);
    const clues = full.slice();
    const order = [];
    for (let i = 0; i < w * h; i++) order.push(i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (const i of order) {
      const keep = clues[i];
      clues[i] = null;
      const res = countSolutions(w, h, clues, 2, 60000);
      if (res.aborted || res.count !== 1) clues[i] = keep;
    }
    const final = countSolutions(w, h, clues, 2);
    return {
      w, h, seed, clues, colouring: Array.from(col),
      solution: edgesFromColouring(w, h, col),
      givens: clues.filter((x) => x != null).length,
      nodes: final.nodes,
    };
  }

  // ---------------- Player-board checking ----------------
  /**
   * check(puzzle, edges) -> { solved, overClues:[cell], fullClues:[cell], badDots:[[r,c]], lines, loops }
   *  overClues: clue cells with more lines than the number (always an error)
   *  badDots: dots with 3+ lines (branching; always an error)
   *  solved: every clue satisfied exactly and all lines form ONE closed loop
   */
  function check(puzzle, edges) {
    const { w, h, clues } = puzzle;
    const overClues = [], fullClues = [], badDots = [];
    let cluesOk = true;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const cl = clues[r * w + c]; if (cl == null) continue;
      const k = cellEdges(w, h, r, c).filter((e) => edges[e] === 1).length;
      if (k > cl) overClues.push(r * w + c);
      if (k === cl) fullClues.push(r * w + c); else cluesOk = false;
    }
    const deg = new Array((w + 1) * (h + 1)).fill(0);
    const adj = deg.map(() => []);
    let lines = 0;
    const E = edgeCount(w, h);
    for (let e = 0; e < E; e++) {
      if (edges[e] !== 1) continue;
      lines++;
      const [a, b] = edgeDots(w, h, e);
      const ia = a[0] * (w + 1) + a[1], ib = b[0] * (w + 1) + b[1];
      deg[ia]++; deg[ib]++; adj[ia].push(ib); adj[ib].push(ia);
    }
    let allDeg2 = true, start = -1, used = 0;
    for (let i = 0; i < deg.length; i++) {
      if (deg[i] > 2) badDots.push([(i / (w + 1)) | 0, i % (w + 1)]);
      if (deg[i] !== 0 && deg[i] !== 2) allDeg2 = false;
      if (deg[i] > 0) { used++; if (start < 0) start = i; }
    }
    let loops = 0;
    let single = false;
    if (lines > 0 && allDeg2) {
      const seen = new Uint8Array(deg.length);
      for (let s = 0; s < deg.length; s++) {
        if (!deg[s] || seen[s]) continue;
        loops++;
        const st = [s]; seen[s] = 1;
        while (st.length) { const x = st.pop(); for (const y of adj[x]) if (!seen[y]) { seen[y] = 1; st.push(y); } }
      }
      single = loops === 1;
    }
    return { solved: cluesOk && single, overClues, fullClues, badDots, lines, loops, closed: allDeg2 && lines > 0 };
  }

  // ---------------- Bots ----------------
  /**
   * Rival solving times in seconds. Each rival has a skill (0.65 .. 1.5 multiplier); the puzzle's
   * size, clue sparsity and search effort scale the base time. Deterministic given rng.
   */
  function botTimes(puzzle, names, diffKey, rng) {
    rng = rng || Math.random;
    const d = DIFFS[diffKey] || DIFFS.easy;
    const cells = puzzle.w * puzzle.h;
    const sparsity = 1 - puzzle.givens / cells; // more blanks = harder
    const effort = Math.log2(2 + (puzzle.nodes || 1));
    const base = d.botBase * (0.75 + sparsity * 0.5) * (0.85 + effort * 0.05);
    return names.map((name) => {
      const skill = 0.65 + rng() * 0.85;
      const noise = 0.85 + rng() * 0.3;
      const t = Math.max(15, Math.round(base * skill * noise));
      return { name, time: t };
    });
  }

  /** Cycle helpers for UI: line mode toggles 0<->1, cross mode toggles 0<->2 (overwrites the other). */
  function toggle(state, mode) {
    if (mode === 'x') return state === 2 ? 0 : 2;
    return state === 1 ? 0 : 1;
  }

  const api = {
    DIFFS, mulberry32, edgeCount, hEdge, vEdge, cellEdges, edgeDots, isHorizontal,
    colouringValid, edgesFromColouring, cluesFromColouring, countSolutions, generate, check, botTimes, toggle,
  };
  if (typeof window !== 'undefined') window.LoopFenceEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
