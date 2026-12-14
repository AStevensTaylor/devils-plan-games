/* Wall Go II engine: pure game logic + bot AI. No DOM. Works in the browser and in Node. */
(function () {
  'use strict';

  const N = 7;
  const CELLS = N * N;
  const WALL_SLOTS = 2 * N * (N - 1); // 84 interior wall spots
  const DR = [-1, 0, 1, 0];
  const DC = [0, 1, 0, -1];
  const DIR_NAMES = ['top', 'right', 'bottom', 'left'];
  const COLS = 'ABCDEFG';

  const rc = (i) => [Math.floor(i / N), i % N];
  const idx = (r, c) => r * N + c;
  const cellName = (i) => COLS[i % N] + (Math.floor(i / N) + 1);

  /** newGame({ players: 2|3, pieces }) — players act in seat order 0..n-1. */
  function newGame(opts) {
    opts = opts || {};
    const n = opts.players || 3;
    const k = opts.pieces || (n === 2 ? 3 : 2);
    const placeOrder = [];
    for (let round = 0; round < k; round++) {
      for (let j = 0; j < n; j++) placeOrder.push(round % 2 === 0 ? j : n - 1 - j);
    }
    return {
      n, k,
      hw: new Array((N - 1) * N).fill(-1), // wall under (r,c), value = builder id or -1
      vw: new Array(N * (N - 1)).fill(-1), // wall right of (r,c)
      board: new Array(CELLS).fill(-1),     // piece index or -1
      pieces: [],                           // { owner, cell }
      phase: 'place',                       // place | play | over
      placeOrder,
      placeStep: 0,
      turn: placeOrder[0],
      moves: 0,
      wallsBy: new Array(n).fill(0),
    };
  }

  function clone(s) {
    return {
      n: s.n, k: s.k,
      hw: s.hw.slice(), vw: s.vw.slice(), board: s.board.slice(),
      pieces: s.pieces.map((p) => ({ owner: p.owner, cell: p.cell })),
      phase: s.phase, placeOrder: s.placeOrder, placeStep: s.placeStep, turn: s.turn, moves: s.moves,
      wallsBy: s.wallsBy.slice(),
    };
  }

  /** Wall slot on side d of cell i: { arr: 'hw'|'vw', j } or null on the board edge. */
  function wallSlot(i, d) {
    const r = Math.floor(i / N), c = i % N;
    if (d === 0) return r === 0 ? null : { arr: 'hw', j: (r - 1) * N + c };
    if (d === 2) return r === N - 1 ? null : { arr: 'hw', j: r * N + c };
    if (d === 1) return c === N - 1 ? null : { arr: 'vw', j: r * (N - 1) + c };
    return c === 0 ? null : { arr: 'vw', j: r * (N - 1) + c - 1 };
  }
  function open(s, i, d) {
    const w = wallSlot(i, d);
    return !!w && s[w.arr][w.j] < 0;
  }
  const step = (i, d) => i + DR[d] * N + DC[d];

  /** Areas: cells connected without crossing a wall (pieces do not split areas). */
  function regions(s) {
    const regionOf = new Array(CELLS).fill(-1);
    const list = [];
    for (let i = 0; i < CELLS; i++) {
      if (regionOf[i] >= 0) continue;
      const id = list.length;
      const cells = [i];
      regionOf[i] = id;
      for (let q = 0; q < cells.length; q++) {
        const a = cells[q];
        for (let d = 0; d < 4; d++) {
          if (!open(s, a, d)) continue;
          const b = step(a, d);
          if (regionOf[b] < 0) { regionOf[b] = id; cells.push(b); }
        }
      }
      const owners = [];
      for (const a of cells) {
        const p = s.board[a];
        if (p >= 0 && owners.indexOf(s.pieces[p].owner) < 0) owners.push(s.pieces[p].owner);
      }
      list.push({ id, cells, owners });
    }
    return { regionOf, list };
  }

  /** Pieces of pid that still share their area with a rival (only those may move). */
  function movablePieces(s, pid, reg) {
    reg = reg || regions(s);
    const out = [];
    s.pieces.forEach((p, pi) => {
      if (p.owner === pid && reg.list[reg.regionOf[p.cell]].owners.length > 1) out.push(pi);
    });
    return out;
  }

  /** Sides of cell c where a wall can still be built. */
  function wallOptions(s, c) {
    const out = [];
    for (let d = 0; d < 4; d++) if (open(s, c, d)) out.push(d);
    return out;
  }

  /** Cells piece pi can end on: 0..2 orthogonal steps, no walls/pieces in the way, with a free side to wall. */
  function destinations(s, pi) {
    const start = s.pieces[pi].cell;
    const seen = new Set([start]);
    let frontier = [start];
    for (let depth = 0; depth < 2; depth++) {
      const next = [];
      for (const a of frontier) {
        for (let d = 0; d < 4; d++) {
          if (!open(s, a, d)) continue;
          const b = step(a, d);
          if (seen.has(b) || s.board[b] >= 0) continue;
          seen.add(b); next.push(b);
        }
      }
      frontier = next;
    }
    return Array.from(seen).filter((c) => wallOptions(s, c).length > 0);
  }

  function legalMoves(s, pid) {
    if (pid == null) pid = s.turn;
    const reg = regions(s);
    const moves = [];
    for (const pi of movablePieces(s, pid, reg)) {
      for (const to of destinations(s, pi)) {
        for (const wall of wallOptions(s, to)) moves.push({ piece: pi, to, wall });
      }
    }
    return moves;
  }

  function legalPlacements(s) {
    const out = [];
    for (let i = 0; i < CELLS; i++) if (s.board[i] < 0) out.push(i);
    return out;
  }

  function isOver(s, reg) {
    if (s.phase === 'place') return false;
    reg = reg || regions(s);
    return !reg.list.some((r) => r.owners.length > 1);
  }

  /** Pass the turn to the next player who has a movable piece, or end the game. Returns skipped players. */
  function advance(s) {
    const skipped = [];
    if (s.phase === 'place') {
      if (s.placeStep < s.placeOrder.length) { s.turn = s.placeOrder[s.placeStep]; return skipped; }
      s.phase = 'play';
      s.turn = s.n - 1; // so the first movement turn goes to seat 0
    }
    const reg = regions(s);
    if (isOver(s, reg)) { s.phase = 'over'; return skipped; }
    for (let j = 1; j <= s.n; j++) {
      const p = (s.turn + j) % s.n;
      if (movablePieces(s, p, reg).length > 0) { s.turn = p; return skipped; }
      skipped.push(p);
    }
    s.phase = 'over'; // unreachable: a shared area always holds 2+ players' pieces
    return skipped;
  }

  function applyPlace(s, cell) {
    if (s.phase !== 'place') throw new Error('not placement phase');
    if (!(cell >= 0 && cell < CELLS) || s.board[cell] >= 0) throw new Error('illegal placement ' + cell);
    s.pieces.push({ owner: s.turn, cell });
    s.board[cell] = s.pieces.length - 1;
    s.placeStep++;
    advance(s);
    return s;
  }

  function isLegalMove(s, m) {
    if (!m || s.phase !== 'play') return false;
    const p = s.pieces[m.piece];
    if (!p || p.owner !== s.turn) return false;
    if (movablePieces(s, s.turn).indexOf(m.piece) < 0) return false;
    if (destinations(s, m.piece).indexOf(m.to) < 0) return false;
    return wallOptions(s, m.to).indexOf(m.wall) >= 0;
  }

  // Apply without checks or turn change (used by search).
  function rawMove(s, m) {
    const p = s.pieces[m.piece];
    s.board[p.cell] = -1;
    p.cell = m.to;
    s.board[m.to] = m.piece;
    const w = wallSlot(m.to, m.wall);
    s[w.arr][w.j] = p.owner;
    s.wallsBy[p.owner]++;
    s.moves++;
    return s;
  }

  /** Apply a legal move; returns the list of players skipped afterwards. */
  function applyMove(s, m) {
    if (!isLegalMove(s, m)) throw new Error('illegal move ' + JSON.stringify(m));
    rawMove(s, m);
    return advance(s);
  }

  /** Territory: squares in areas holding pieces of exactly one player. */
  function scores(s, reg) {
    reg = reg || regions(s);
    const total = new Array(s.n).fill(0);
    const largest = new Array(s.n).fill(0);
    for (const r of reg.list) {
      if (r.owners.length === 1) {
        const o = r.owners[0];
        total[o] += r.cells.length;
        largest[o] = Math.max(largest[o], r.cells.length);
      }
    }
    return { total, largest };
  }

  /** Rank by total, then largest single area. Equal on both => shared rank. */
  function ranking(s) {
    const sc = scores(s);
    const rows = [];
    for (let p = 0; p < s.n; p++) rows.push({ pid: p, total: sc.total[p], largest: sc.largest[p] });
    rows.sort((a, b) => b.total - a.total || b.largest - a.largest || a.pid - b.pid);
    rows.forEach((row, i) => {
      if (i > 0 && row.total === rows[i - 1].total && row.largest === rows[i - 1].largest) row.rank = rows[i - 1].rank;
      else row.rank = i + 1;
    });
    return rows;
  }

  // ---------- Bot AI ----------
  // Voronoi estimate: each square goes to whoever's nearest piece reaches it first (walk distance
  // through gaps in walls; pieces ignored). Ties are split.
  function estimate(s) {
    const n = s.n;
    const dist = [];
    for (let p = 0; p < n; p++) {
      const d = new Array(CELLS).fill(Infinity);
      const q = [];
      s.pieces.forEach((pc) => { if (pc.owner === p) { d[pc.cell] = 0; q.push(pc.cell); } });
      for (let h = 0; h < q.length; h++) {
        const a = q[h];
        for (let dir = 0; dir < 4; dir++) {
          if (!open(s, a, dir)) continue;
          const b = step(a, dir);
          if (d[b] === Infinity) { d[b] = d[a] + 1; q.push(b); }
        }
      }
      dist.push(d);
    }
    const terr = new Array(n).fill(0);
    for (let i = 0; i < CELLS; i++) {
      let best = Infinity, who = [];
      for (let p = 0; p < n; p++) {
        if (dist[p][i] < best) { best = dist[p][i]; who = [p]; }
        else if (dist[p][i] === best && best < Infinity) who.push(p);
      }
      if (best === Infinity) continue;
      for (const p of who) terr[p] += 1 / who.length;
    }
    return terr;
  }

  function evaluate(s, pid) {
    const reg = regions(s);
    const sc = scores(s, reg);
    const est = estimate(s);
    const val = (p) => est[p] + 0.25 * sc.total[p];
    const mine = val(pid);
    if (s.n === 2) return mine - val(1 - pid);
    let maxO = -Infinity, sumO = 0;
    for (let p = 0; p < s.n; p++) {
      if (p === pid) continue;
      const v = val(p);
      sumO += v; maxO = Math.max(maxO, v);
    }
    // 3 players: being 1st is what matters, so watch the strongest rival most.
    return mine - 0.65 * maxO - 0.35 * (sumO / (s.n - 1));
  }

  const LEVELS = {
    easy: { noise: 6, depth: 1 },
    normal: { noise: 0.5, depth: 1 },
    hard: { noise: 0.05, depth: 2 },
  };

  function botPlacement(s, level, rand) {
    rand = rand || Math.random;
    const L = LEVELS[level] || LEVELS.normal;
    const pid = s.turn;
    let best = null, bestV = -Infinity;
    for (const c of legalPlacements(s)) {
      const t = clone(s);
      t.pieces.push({ owner: pid, cell: c });
      t.board[c] = t.pieces.length - 1;
      const v = evaluate(t, pid) + rand() * L.noise;
      if (v > bestV) { bestV = v; best = c; }
    }
    return best;
  }

  function botMove(s, level, rand) {
    rand = rand || Math.random;
    const L = LEVELS[level] || LEVELS.normal;
    const pid = s.turn;
    const moves = legalMoves(s, pid);
    if (!moves.length) return null;
    const scored = moves.map((m) => {
      const t = rawMove(clone(s), m);
      return { m, v: evaluate(t, pid) + rand() * L.noise, t };
    });
    scored.sort((a, b) => b.v - a.v);
    if (L.depth < 2) return scored[0].m;
    // Hard: assume the next player answers with their own greedy best move.
    let best = scored[0].m, bestV = -Infinity;
    for (const cand of scored.slice(0, 8)) {
      const t = cand.t;
      advance(t);
      let v;
      if (t.phase === 'over' || t.turn === pid) v = evaluate(t, pid);
      else {
        const opp = t.turn;
        let reply = null, oppBest = -Infinity;
        for (const m2 of legalMoves(t, opp)) {
          const u = rawMove(clone(t), m2);
          const ov = evaluate(u, opp);
          if (ov > oppBest) { oppBest = ov; reply = u; }
        }
        v = reply ? evaluate(reply, pid) : evaluate(t, pid);
      }
      v += rand() * L.noise;
      if (v > bestV) { bestV = v; best = cand.m; }
    }
    return best;
  }

  const api = {
    N, CELLS, WALL_SLOTS, DR, DC, DIR_NAMES, rc, idx, cellName,
    newGame, clone, regions, movablePieces, destinations, wallOptions, legalMoves, legalPlacements,
    applyPlace, applyMove, isLegalMove, isOver, scores, ranking, estimate, evaluate,
    botPlacement, botMove, wallSlot, open, step, LEVELS,
  };
  if (typeof window !== 'undefined') window.WallGo2Engine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
