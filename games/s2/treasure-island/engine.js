/*
 * Treasure Island — pure game logic + bot AI (no DOM).
 * Works in the browser (window.TreasureIslandEngine) and in Node (module.exports).
 */
(function () {
  'use strict';

  const N = 9;
  const COLS = 'ABCDEFGHI';
  const DIRS = { U: [-1, 0], D: [1, 0], L: [0, -1], R: [0, 1] };
  const DIR_KEYS = ['U', 'D', 'L', 'R'];
  const ARROW = { U: '↑', D: '↓', L: '←', R: '→' };
  const BRIDGE = { U: '⇑', D: '⇓', L: '⇐', R: '⇒' };
  const BOX_VALUES = [3, 3, 4, 4, 5, 5, 6, 6, 8, 10];
  const CFG = {
    START_POINTS: 20,
    SAFE_LINE: 20, // finishing with this many points or fewer = penalty
    TREASURE_BONUS: 15,
    LATE_BOX: 1, // points for opening a box someone already opened
    ROUNDS: 7,
    CARDS_PER_PLAYER: 2, // cards each player drafts per round
    START_HAND: 2,
    BRIDGE_CHANCE: 0.2,
    N_DOTS: 26,
  };

  const rcOf = (i) => [Math.floor(i / N), i % N];
  const idx = (r, c) => r * N + c;
  const cellName = (i) => { const [r, c] = rcOf(i); return COLS[c] + (r + 1); };
  const manhattan = (a, b) => { const [r1, c1] = rcOf(a), [r2, c2] = rcOf(b); return Math.abs(r1 - r2) + Math.abs(c1 - c2); };
  const cardLabel = (card) => (card.bridge ? BRIDGE[card.dir] : ARROW[card.dir]);
  const cardKey = (card) => card.dir + (card.bridge ? 'B' : 'S');

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /** Slide from a dot in a direction; stop at the first red dot. -1 if illegal. */
  function slide(cells, from, dir, bridge) {
    let [r, c] = rcOf(from);
    const [dr, dc] = DIRS[dir];
    for (;;) {
      r += dr; c += dc;
      if (r < 0 || r >= N || c < 0 || c >= N) return -1;
      const cell = cells[idx(r, c)];
      if (cell.t === 'wall') return -1;
      if (cell.t === 'water' || cell.t === 'fence') { if (!bridge) return -1; continue; }
      if (cell.dot) return idx(r, c);
    }
  }

  function allMoves(cells, from) {
    const out = [];
    for (const d of DIR_KEYS) for (const b of [false, true]) {
      const to = slide(cells, from, d, b);
      if (to >= 0) out.push({ dir: d, bridge: b, to });
    }
    return out;
  }

  // ---------- Clues ----------
  function clueTest(clue, cell) {
    const [r, c] = rcOf(cell);
    const p = clue.p;
    switch (clue.kind) {
      case 'rowMax': return r <= p.k;
      case 'rowMin': return r >= p.k;
      case 'colMax': return c <= p.k;
      case 'colMin': return c >= p.k;
      case 'near': return manhattan(cell, p.box) <= p.d;
      case 'far': return manhattan(cell, p.box) > p.d;
      case 'notRow': return r !== p.k;
      case 'notCol': return c !== p.k;
      case 'parity': return (r + 1) % 2 === p.k;
      case 'north': return r < rcOf(p.box)[0];
      case 'south': return r > rcOf(p.box)[0];
      case 'west': return c < rcOf(p.box)[1];
      case 'east': return c > rcOf(p.box)[1];
      default: return true;
    }
  }

  function makeClue(box, treasure, rng) {
    const [tr, tc] = rcOf(treasure), [br, bc] = rcOf(box);
    const ri = (a, b) => a + Math.floor(rng() * (b - a + 1));
    const kinds = ['rowMax', 'rowMin', 'colMax', 'colMin', 'near', 'far', 'notRow', 'notCol', 'parity', 'dir', 'dir'];
    const kind = kinds[Math.floor(rng() * kinds.length)];
    switch (kind) {
      case 'rowMax': { if (tr >= N - 1) return null; const k = ri(tr, N - 2); return { kind, p: { k }, text: `The treasure is in rows 1–${k + 1}.` }; }
      case 'rowMin': { if (tr <= 0) return null; const k = ri(1, tr); return { kind, p: { k }, text: `The treasure is in rows ${k + 1}–9.` }; }
      case 'colMax': { if (tc >= N - 1) return null; const k = ri(tc, N - 2); return { kind, p: { k }, text: `The treasure is in columns A–${COLS[k]}.` }; }
      case 'colMin': { if (tc <= 0) return null; const k = ri(1, tc); return { kind, p: { k }, text: `The treasure is in columns ${COLS[k]}–I.` }; }
      case 'near': { const d = manhattan(box, treasure) + ri(0, 2); return { kind, p: { box, d }, text: `The treasure is at most ${d} steps from this box (${cellName(box)}), counting up/down/left/right steps.` }; }
      case 'far': { const md = manhattan(box, treasure); if (md < 3) return null; const d = ri(2, md - 1); return { kind, p: { box, d }, text: `The treasure is more than ${d} steps away from this box (${cellName(box)}).` }; }
      case 'notRow': { let k; do { k = ri(0, N - 1); } while (k === tr); return { kind, p: { k }, text: `The treasure is not in row ${k + 1}.` }; }
      case 'notCol': { let k; do { k = ri(0, N - 1); } while (k === tc); return { kind, p: { k }, text: `The treasure is not in column ${COLS[k]}.` }; }
      case 'parity': { const k = (tr + 1) % 2; return { kind, p: { k }, text: `The treasure's row number is ${k ? 'odd' : 'even'}.` }; }
      case 'dir': {
        const opts = [];
        if (tr < br) opts.push(['north', 'north of (above)']);
        if (tr > br) opts.push(['south', 'south of (below)']);
        if (tc < bc) opts.push(['west', 'west of (left of)']);
        if (tc > bc) opts.push(['east', 'east of (right of)']);
        if (!opts.length) return null;
        const [k2, words] = opts[Math.floor(rng() * opts.length)];
        return { kind: k2, p: { box }, text: `The treasure is ${words} this box (${cellName(box)}).` };
      }
    }
    return null;
  }

  // ---------- Map generation ----------
  function computeDist(cells, dots) {
    const dist = {};
    for (const s of dots) {
      const d = { [s]: 0 }; const q = [s];
      while (q.length) {
        const u = q.shift();
        for (const m of allMoves(cells, u)) if (d[m.to] == null) { d[m.to] = d[u] + 1; q.push(m.to); }
      }
      dist[s] = d;
    }
    return dist;
  }

  function tryGenMap(rng) {
    const cells = Array.from({ length: N * N }, () => ({ t: 'land', dot: false }));
    const start = idx(N - 1, 4);
    cells[start].dot = true;
    // Obstacles first: a lake (water cluster), a few fences, a few walls.
    const free = () => { let i; do { i = Math.floor(rng() * N * N); } while (i === start || cells[i].t !== 'land'); return i; };
    const lakes = 2;
    for (let l = 0; l < lakes; l++) {
      let cur = free(); const size = 2 + Math.floor(rng() * 3);
      for (let k = 0; k < size; k++) {
        if (cur !== start && cells[cur].t === 'land') cells[cur].t = 'water';
        const [r, c] = rcOf(cur); const d = DIRS[DIR_KEYS[Math.floor(rng() * 4)]];
        const nr = r + d[0], nc = c + d[1];
        if (nr >= 0 && nr < N && nc >= 0 && nc < N && idx(nr, nc) !== start && Math.abs(nr - (N - 1)) + Math.abs(nc - 4) > 1) cur = idx(nr, nc);
      }
    }
    for (let k = 0; k < 4; k++) cells[free()].t = 'fence';
    for (let k = 0; k < 5; k++) cells[free()].t = 'wall';
    // Red dots
    let placed = 1;
    while (placed < CFG.N_DOTS) { const i = free(); if (!cells[i].dot) { cells[i].dot = true; placed++; } }
    const dots = [];
    for (let i = 0; i < N * N; i++) if (cells[i].dot) dots.push(i);
    // Every dot must have >=2 exits and be reachable from start.
    for (const d of dots) if (allMoves(cells, d).length < 2) return null;
    const dist = computeDist(cells, dots);
    for (const d of dots) if (dist[start][d] == null) return null;
    const others = shuffle(dots.filter((d) => d !== start), rng);
    const boxCells = others.slice(0, 10);
    const plain = others.slice(10);
    const farPlain = plain.filter((p) => dist[start][p] >= 3);
    if (farPlain.length < 3) return null;
    const treasure = farPlain[Math.floor(rng() * farPlain.length)];
    const values = shuffle(BOX_VALUES, rng);
    // Clues: each true, each rules out 1..60% of the plain dots, jointly unique.
    for (let attempt = 0; attempt < 300; attempt++) {
      const boxes = {}; let ok = true;
      for (let b = 0; b < boxCells.length; b++) {
        let clue = null;
        for (let t = 0; t < 30 && !clue; t++) {
          const c = makeClue(boxCells[b], treasure, rng);
          if (!c || !clueTest(c, treasure)) continue;
          const elim = plain.filter((p) => !clueTest(c, p)).length;
          if (elim >= 1 && elim <= Math.ceil(plain.length * 0.6)) clue = c;
        }
        if (!clue) { ok = false; break; }
        boxes[boxCells[b]] = { value: values[b], clue };
      }
      if (!ok) continue;
      const left = plain.filter((p) => boxCells.every((b) => clueTest(boxes[b].clue, p)));
      if (left.length === 1 && left[0] === treasure) {
        return { cells, start, dots, plain, boxes, treasure, dist };
      }
    }
    return null;
  }

  function genMap(rng) {
    for (let i = 0; i < 2000; i++) { const m = tryGenMap(rng); if (m) return m; }
    throw new Error('map generation failed');
  }

  // ---------- Game ----------
  function drawCard(state) {
    const rng = state.rng;
    return { id: state.nextCardId++, dir: DIR_KEYS[Math.floor(rng() * 4)], bridge: rng() < CFG.BRIDGE_CHANCE };
  }

  function newGame(names, opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const map = genMap(rng);
    const state = {
      rng, ...map,
      boxOwner: {},
      round: 0,
      phase: 'auction',
      lot: [],
      order: [],
      treasureFoundBy: null,
      nextCardId: 1,
      over: false,
      players: names.map((name, i) => ({
        name, human: i === (opts.humanIndex == null ? 0 : opts.humanIndex),
        pos: map.start, points: CFG.START_POINTS, hand: [], opened: [], clues: [], dug: [],
        aggr: 0.45 + rng() * 0.4, spent: 0, earned: 0,
      })),
    };
    for (const p of state.players) for (let k = 0; k < CFG.START_HAND; k++) p.hand.push({ id: state.nextCardId++, dir: DIR_KEYS[Math.floor(rng() * 4)], bridge: false });
    return state;
  }

  function startRound(state) {
    state.round++;
    state.lot = [];
    for (let k = 0; k < state.players.length * CFG.CARDS_PER_PLAYER; k++) state.lot.push(drawCard(state));
    state.phase = 'auction';
    return state.lot;
  }

  /** bids: array of ints per player. Everyone pays their bid. Returns {order, picks}. */
  function resolveBids(state, bids) {
    const rng = state.rng;
    bids.forEach((b, i) => {
      const p = state.players[i];
      if (!Number.isInteger(b) || b < 0 || b > p.points) throw new Error('illegal bid ' + b + ' by ' + p.name);
    });
    bids.forEach((b, i) => { state.players[i].points -= b; state.players[i].spent += b; });
    const tie = state.players.map(() => rng());
    const order = state.players.map((_, i) => i).sort((a, b) =>
      bids[b] - bids[a] || state.players[a].points - state.players[b].points || tie[a] - tie[b]);
    const picks = [];
    for (let k = 0; k < CFG.CARDS_PER_PLAYER; k++) picks.push(...(k % 2 === 0 ? order : order.slice().reverse()));
    state.order = order;
    state.picks = picks;
    state.phase = 'draft';
    return { order, picks };
  }

  function pickCard(state, pi, lotIndex) {
    if (lotIndex < 0 || lotIndex >= state.lot.length) throw new Error('bad lot index');
    const card = state.lot.splice(lotIndex, 1)[0];
    state.players[pi].hand.push(card);
    return card;
  }

  function destOf(state, pi, card) { return slide(state.cells, state.players[pi].pos, card.dir, card.bridge); }

  function legalHand(state, pi) {
    const p = state.players[pi];
    return p.hand.map((c, i) => ({ i, card: c, to: slide(state.cells, p.pos, c.dir, c.bridge) })).filter((x) => x.to >= 0);
  }

  function playCard(state, pi, handIndex) {
    const p = state.players[pi];
    const card = p.hand[handIndex];
    if (!card) throw new Error('no such card');
    const to = slide(state.cells, p.pos, card.dir, card.bridge);
    if (to < 0) throw new Error('illegal move');
    p.hand.splice(handIndex, 1);
    const ev = { pi, card, from: p.pos, to, gained: 0, box: false, first: false, treasure: false, clue: null };
    p.pos = to;
    const box = state.boxes[to];
    if (box && !p.opened.includes(to)) {
      p.opened.push(to); p.clues.push(to);
      ev.box = true; ev.clue = box.clue;
      if (state.boxOwner[to] == null) { state.boxOwner[to] = pi; ev.first = true; ev.gained = box.value; }
      else ev.gained = CFG.LATE_BOX;
    }
    p.points += ev.gained; p.earned += ev.gained;
    return ev;
  }

  /** Can player pi dig where they stand? (plain dot, not dug by them, treasure unclaimed, has a card) */
  function canDig(state, pi) {
    const p = state.players[pi];
    return state.treasureFoundBy == null && p.hand.length > 0 && state.plain.includes(p.pos) && !p.dug.includes(p.pos);
  }

  /** Dig: discard one card; if the treasure is here, claim it. */
  function dig(state, pi, handIndex) {
    const p = state.players[pi];
    if (!canDig(state, pi)) throw new Error('cannot dig');
    const card = p.hand[handIndex];
    if (!card) throw new Error('no such card');
    p.hand.splice(handIndex, 1);
    p.dug.push(p.pos);
    const ev = { pi, dig: true, card, at: p.pos, found: false, gained: 0 };
    if (p.pos === state.treasure) {
      state.treasureFoundBy = pi; ev.found = true; ev.gained = CFG.TREASURE_BONUS;
      p.points += ev.gained; p.earned += ev.gained;
    }
    return ev;
  }

  function endRound(state) {
    if (state.round >= CFG.ROUNDS) { state.over = true; state.phase = 'over'; }
    else state.phase = 'auction';
    return state.over;
  }

  /** Dots still possible for the treasure from player pi's own knowledge. */
  function candidates(state, pi) {
    const p = state.players[pi];
    if (state.treasureFoundBy != null) return [];
    return state.plain.filter((d) => !p.dug.includes(d) && p.clues.every((b) => clueTest(state.boxes[b].clue, d)));
  }

  function results(state) {
    const ps = state.players.map((p, i) => ({ i, name: p.name, points: p.points, treasure: state.treasureFoundBy === i, penalty: p.points <= CFG.SAFE_LINE }));
    const sorted = ps.slice().sort((a, b) => b.points - a.points);
    const top = sorted[0].points;
    sorted.forEach((r) => { r.rank = 1 + sorted.filter((o) => o.points > r.points).length; r.best = r.points === top; });
    return sorted;
  }

  // ---------- Bot AI ----------
  const CLUE_WORTH = 1.5;
  /** Dig only becomes attractive once the candidate list is short (or time is running out). */
  function digWorth(state, pi, cands) {
    if (!cands.length || state.treasureFoundBy != null) return 0;
    const lastRound = state.round >= CFG.ROUNDS;
    const limit = lastRound ? 8 : state.round >= CFG.ROUNDS - 2 ? 5 : 3;
    if (cands.length > limit) return 0;
    return CFG.TREASURE_BONUS / cands.length;
  }

  function knowledge(state, pi) {
    const p = state.players[pi];
    const cands = candidates(state, pi);
    const dw = digWorth(state, pi, cands);
    const val = {};
    for (const d of state.dots) {
      let v = 0;
      const box = state.boxes[d];
      if (box && !p.opened.includes(d)) v += (state.boxOwner[d] == null ? box.value : CFG.LATE_BOX) + CLUE_WORTH;
      if (v > 0) val[d] = v;
    }
    const digVal = {};
    if (dw > 0) for (const c of cands) digVal[c] = dw;
    return { val, digVal };
  }

  /**
   * Best sequence of actions from `hand` starting at the player's position.
   * Returns {score, seq:[{type:'move'|'dig', id}]}.
   */
  function planWith(state, pi, hand, know) {
    const p = state.players[pi];
    know = know || knowledge(state, pi);
    const { val, digVal } = know;
    const roundsLeft = CFG.ROUNDS - state.round;
    const keep = roundsLeft > 0 ? 0.4 : 0;
    const targets = Object.keys(val).map(Number).concat(Object.keys(digVal).map(Number));
    const future = roundsLeft > 0 ? 0.7 : 0.05;
    const potential = (pos, visited, dug) => {
      let best = 0;
      for (const t of targets) {
        const v = (visited.has(t) ? 0 : (val[t] || 0)) + (dug ? 0 : (digVal[t] || 0));
        if (v <= 0) continue;
        const d = state.dist[pos][t];
        if (d == null) continue;
        const s = v / (1 + d);
        if (s > best) best = s;
      }
      return best * future;
    };
    const best = { score: -Infinity, seq: [] };
    const MAXD = 6;
    // `dug` = a dig already happened in this plan (only one dig per plan keeps search small).
    const dfs = (pos, rem, visited, dug, gained, seq) => {
      const score = gained + potential(pos, visited, dug) + keep * rem.length;
      if (score > best.score + 1e-9) { best.score = score; best.seq = seq.slice(); }
      if (seq.length >= MAXD || !rem.length) return;
      const tried = new Set();
      // dig here?
      if (!dug && digVal[pos] && !p.dug.includes(pos)) {
        // discard the card of which we hold the most copies (least unique)
        const counts = {}; rem.forEach((c) => { counts[cardKey(c)] = (counts[cardKey(c)] || 0) + 1; });
        let k = 0; rem.forEach((c, j) => { if (counts[cardKey(c)] > counts[cardKey(rem[k])] || (counts[cardKey(c)] === counts[cardKey(rem[k])] && !c.bridge && rem[k].bridge)) k = j; });
        seq.push({ type: 'dig', id: rem[k].id });
        dfs(pos, rem.slice(0, k).concat(rem.slice(k + 1)), visited, true, gained + digVal[pos], seq);
        seq.pop();
      }
      for (let k = 0; k < rem.length; k++) {
        const c = rem[k]; const key = cardKey(c);
        if (tried.has(key)) continue; tried.add(key);
        const to = slide(state.cells, pos, c.dir, c.bridge);
        if (to < 0) continue;
        const g = visited.has(to) ? 0 : (val[to] || 0);
        const nv = new Set(visited); nv.add(to);
        seq.push({ type: 'move', id: c.id });
        dfs(to, rem.slice(0, k).concat(rem.slice(k + 1)), nv, dug, gained + g, seq);
        seq.pop();
      }
    };
    dfs(p.pos, hand.slice(), new Set([p.pos]), false, 0, []);
    return best;
  }

  function cardGains(state, pi, lot) {
    const p = state.players[pi];
    const know = knowledge(state, pi);
    const base = planWith(state, pi, p.hand, know).score;
    return lot.map((c) => planWith(state, pi, p.hand.concat([c]), know).score - base);
  }

  function botBid(state, pi) {
    const p = state.players[pi];
    const rng = state.rng;
    const gains = cardGains(state, pi, state.lot).sort((a, b) => b - a);
    const worth = Math.max(0, gains[0] || 0) + 0.5 * Math.max(0, gains[1] || 0) - 0.5 * Math.max(0, gains[gains.length - 1] || 0);
    let bid = Math.floor(worth * p.aggr + rng() * 1.2);
    const margin = p.points - (CFG.SAFE_LINE + 2);
    bid = Math.min(bid, Math.max(0, margin), 8, p.points);
    return Math.max(0, bid);
  }

  function botPick(state, pi) {
    const gains = cardGains(state, pi, state.lot);
    let bi = 0;
    for (let k = 1; k < gains.length; k++) if (gains[k] > gains[bi] + 1e-9) bi = k;
    return bi;
  }

  /** Returns the next action for a bot: {type:'move'|'dig', handIndex} or null to stop. Re-plans every step. */
  function botNextAction(state, pi) {
    const p = state.players[pi];
    const seq = planWith(state, pi, p.hand).seq;
    if (!seq.length) return null;
    const a = seq[0];
    const handIndex = p.hand.findIndex((c) => c.id === a.id);
    if (handIndex < 0) return null;
    return { type: a.type, handIndex };
  }

  const api = {
    N, COLS, CFG, ARROW, BRIDGE, DIR_KEYS,
    rcOf, idx, cellName, manhattan, cardLabel, cardKey, slide, allMoves, clueTest,
    genMap, newGame, startRound, resolveBids, pickCard, destOf, legalHand, playCard, canDig, dig, endRound,
    candidates, results, botBid, botPick, botNextAction, cardGains,
  };
  if (typeof window !== 'undefined') window.TreasureIslandEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
