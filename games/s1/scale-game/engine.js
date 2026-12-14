/*
 * Scale Game engine — pure logic + bot AI, no DOM.
 * Five coloured blocks with hidden, distinct integer weights 1..20 g. One weight is revealed.
 * Three rooms share one persistent two-pan scale. On your turn: put one block from your supply
 * on a pan, or take one block off the scale. Everyone sees the reading. Only the room that
 * makes the scale balance (both pans loaded) may submit a guess of all five weights.
 */
(function () {
  'use strict';

  const N = 5;
  const MIN_W = 1;
  const MAX_W = 20;
  const COLOR_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Blue'];
  const COLOR_KEYS = ['R', 'O', 'Y', 'G', 'B'];
  const DEFAULTS = {
    maxTurns: 45,       // 15 rounds of 3 rooms
    maxStrikes: 3,      // wrong guesses allowed before the match fails
    perColor: 2,        // blocks of each colour per room
    potStart: 100,
    potPerTurn: 2,
    potPerWrong: 15,
    potPerHint: 10,
    botMemory: 10,      // bots only reason from their last N readings (they are fallible)
  };

  function makeRng(seed) {
    if (seed == null) return Math.random;
    let s = seed >>> 0;
    return function () { // mulberry32
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randInt(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }

  function newGame(opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const cfg = Object.assign({}, DEFAULTS, opts.config || {});
    const pool = [];
    for (let v = MIN_W; v <= MAX_W; v++) pool.push(v);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const weights = pool.slice(0, N);
    const knownIdx = randInt(rng, 0, N - 1);
    const names = opts.roomNames || ['You', 'Bot A', 'Bot B'];
    const humanIdx = opts.humanIdx == null ? 0 : opts.humanIdx;
    const rooms = names.map((name, i) => ({
      name,
      isHuman: i === humanIdx,
      inv: new Array(N).fill(cfg.perColor),
    }));
    return {
      cfg,
      weights,           // SECRET — UI must not render until the game is over
      knownIdx,
      knownVal: weights[knownIdx],
      rooms,
      L: new Array(N).fill(0),
      R: new Array(N).fill(0),
      turn: 0,           // turns completed
      current: 0,
      strikes: 0,
      hints: 0,
      readings: [],      // {turn, room, action, L, R, result}
      guesses: [],       // {turn, room, guess, correct}
      solved: false,
      solvedBy: null,
      over: false,
      endReason: null,
    };
  }

  function diffOf(state) { // true signed difference (left minus right), uses secret weights
    let d = 0;
    for (let i = 0; i < N; i++) d += (state.L[i] - state.R[i]) * state.weights[i];
    return d;
  }
  const panCount = (pan) => pan.reduce((a, b) => a + b, 0);

  function legalActions(state, roomIdx) {
    const room = state.rooms[roomIdx];
    const acts = [];
    for (let c = 0; c < N; c++) {
      if (room.inv[c] > 0) { acts.push({ type: 'place', color: c, side: 'L' }); acts.push({ type: 'place', color: c, side: 'R' }); }
      if (state.L[c] > 0) acts.push({ type: 'remove', color: c, side: 'L' });
      if (state.R[c] > 0) acts.push({ type: 'remove', color: c, side: 'R' });
    }
    return acts;
  }

  function isLegal(state, roomIdx, a) {
    return legalActions(state, roomIdx).some((b) => b.type === a.type && b.color === a.color && b.side === a.side);
  }

  /** Applies an action for the current room. Returns {result:'L'|'R'|'=', canGuess}. */
  function applyAction(state, a) {
    if (state.over) throw new Error('game over');
    const ri = state.current;
    if (!isLegal(state, ri, a)) throw new Error('illegal action ' + JSON.stringify(a));
    const room = state.rooms[ri];
    const pan = a.side === 'L' ? state.L : state.R;
    if (a.type === 'place') { room.inv[a.color]--; pan[a.color]++; }
    else { pan[a.color]--; room.inv[a.color]++; }
    const d = diffOf(state);
    const result = d > 0 ? 'L' : d < 0 ? 'R' : '=';
    const canGuess = result === '=' && panCount(state.L) > 0 && panCount(state.R) > 0;
    state.readings.push({ turn: state.turn, room: ri, action: Object.assign({}, a), L: state.L.slice(), R: state.R.slice(), result });
    state.pendingGuess = canGuess;
    return { result, canGuess };
  }

  /** Guess by the current room (only valid right after a balancing action). */
  function submitGuess(state, guess) {
    if (!state.pendingGuess) throw new Error('no guess right');
    state.pendingGuess = false;
    const correct = guess.length === N && guess.every((g, i) => g === state.weights[i]);
    state.guesses.push({ turn: state.turn, room: state.current, guess: guess.slice(), correct });
    if (correct) { state.solved = true; state.solvedBy = state.current; state.over = true; state.endReason = 'solved'; }
    else {
      state.strikes++;
      if (state.strikes >= state.cfg.maxStrikes) { state.over = true; state.endReason = 'strikes'; }
    }
    return correct;
  }

  function endTurn(state) {
    state.pendingGuess = false;
    if (state.over) return;
    state.turn++;
    if (state.turn >= state.cfg.maxTurns) { state.over = true; state.endReason = 'turns'; return; }
    state.current = (state.current + 1) % state.rooms.length;
  }

  function useHint(state) { state.hints++; }

  function pot(state) {
    const c = state.cfg;
    return Math.max(0, c.potStart - c.potPerTurn * state.turn - c.potPerWrong * state.strikes - c.potPerHint * state.hints);
  }

  // ---------- Deduction ----------
  /** All weight vectors (flat Uint8Array, stride 5) consistent with the known value + distinctness. */
  function allCandidates(knownIdx, knownVal) {
    const out = [];
    const w = new Array(N);
    w[knownIdx] = knownVal;
    const free = [];
    for (let i = 0; i < N; i++) if (i !== knownIdx) free.push(i);
    (function rec(k, used) {
      if (k === free.length) { for (let i = 0; i < N; i++) out.push(w[i]); return; }
      for (let v = MIN_W; v <= MAX_W; v++) {
        if (v === knownVal || used.has(v)) continue;
        used.add(v); w[free[k]] = v; rec(k + 1, used); used.delete(v);
      }
    })(0, new Set());
    return Uint8Array.from(out);
  }

  const signOf = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
  const resultSign = (r) => (r === 'L' ? 1 : r === 'R' ? -1 : 0);

  function filterCands(cands, readings) {
    const cons = readings.map((r) => ({ v: r.L.map((x, i) => x - r.R[i]), s: resultSign(r.result) }))
      .filter((c) => c.v.some((x) => x !== 0) || c.s !== 0);
    const out = [];
    const n = cands.length / N;
    outer: for (let k = 0; k < n; k++) {
      const o = k * N;
      for (const c of cons) {
        let d = 0;
        for (let i = 0; i < N; i++) d += c.v[i] * cands[o + i];
        if (signOf(d) !== c.s) continue outer;
      }
      for (let i = 0; i < N; i++) out.push(cands[o + i]);
    }
    return Uint8Array.from(out);
  }

  let baseCache = null;
  function baseFor(state) {
    const key = state.knownIdx + ':' + state.knownVal;
    if (!baseCache || baseCache.key !== key) baseCache = { key, cands: allCandidates(state.knownIdx, state.knownVal) };
    return baseCache.cands;
  }

  /** Candidates consistent with ALL public readings (what a perfect logician knows). */
  function consistent(state) { return filterCands(baseFor(state), state.readings); }

  /** Per-colour min/max over a candidate set (used for the paid hint). */
  function ranges(cands) {
    const lo = new Array(N).fill(99), hi = new Array(N).fill(0);
    for (let o = 0; o < cands.length; o += N) for (let i = 0; i < N; i++) {
      const v = cands[o + i]; if (v < lo[i]) lo[i] = v; if (v > hi[i]) hi[i] = v;
    }
    return { lo, hi, count: cands.length / N };
  }

  // ---------- Bot AI ----------
  function botBelief(state, memory) {
    const m = memory == null ? state.cfg.botMemory : memory;
    const rs = m === Infinity ? state.readings : state.readings.slice(-m);
    return filterCands(baseFor(state), rs);
  }

  function vecAfter(state, a) {
    const v = state.L.map((x, i) => x - state.R[i]);
    const delta = (a.side === 'L' ? 1 : -1) * (a.type === 'place' ? 1 : -1);
    v[a.color] += delta;
    return v;
  }
  function pansNonEmptyAfter(state, a) {
    let l = panCount(state.L), r = panCount(state.R);
    const d = a.type === 'place' ? 1 : -1;
    if (a.side === 'L') l += d; else r += d;
    return l > 0 && r > 0;
  }

  function outcomeStats(v, belief, step) {
    let pl = 0, pr = 0, pe = 0;
    for (let o = 0; o < belief.length; o += N * step) {
      let d = 0; for (let i = 0; i < N; i++) d += v[i] * belief[o + i];
      if (d > 0) pl++; else if (d < 0) pr++; else pe++;
    }
    const n = pl + pr + pe;
    let H = 0;
    for (const c of [pl, pr, pe]) if (c > 0) { const p = c / n; H -= p * Math.log2(p); }
    return { H, pe: pe / n };
  }

  /**
   * Breadth-first search (≤4 moves) for the quickest route to a balanced, two-pan scale, given known
   * weights. The first move must be one of `acts`; later moves may be made by any room (shared
   * supply of perColor * rooms per colour). Returns the first action or null.
   */
  function pathToBalance(state, acts, w) {
    const cap = state.cfg.perColor * state.rooms.length;
    const bal = (L, R) => { let d = 0, l = 0, r = 0; for (let i = 0; i < N; i++) { d += (L[i] - R[i]) * w[i]; l += L[i]; r += R[i]; } return d === 0 && l > 0 && r > 0; };
    const apply = (L, R, a) => {
      const L2 = L.slice(), R2 = R.slice(); const pan = a.side === 'L' ? L2 : R2;
      if (a.type === 'place') { if (L2[a.color] + R2[a.color] >= cap) return null; pan[a.color]++; }
      else { if (pan[a.color] <= 0) return null; pan[a.color]--; }
      return [L2, R2];
    };
    const allMoves = [];
    for (let c = 0; c < N; c++) for (const side of ['L', 'R']) for (const type of ['place', 'remove']) allMoves.push({ type, color: c, side });
    const seen = new Set([state.L.join(',') + '|' + state.R.join(',')]);
    let frontier = [];
    for (const a of acts) {
      const nx = apply(state.L, state.R, a); if (!nx) continue;
      if (bal(nx[0], nx[1])) return a;
      const k = nx[0].join(',') + '|' + nx[1].join(',');
      if (!seen.has(k)) { seen.add(k); frontier.push({ L: nx[0], R: nx[1], first: a }); }
    }
    for (let dep = 2; dep <= 4; dep++) {
      const next = [];
      for (const f of frontier) for (const m of allMoves) {
        const nx = apply(f.L, f.R, m); if (!nx) continue;
        if (bal(nx[0], nx[1])) return f.first;
        const k = nx[0].join(',') + '|' + nx[1].join(',');
        if (!seen.has(k)) { seen.add(k); next.push({ L: nx[0], R: nx[1], first: f.first }); }
      }
      frontier = next;
    }
    return null;
  }

  /**
   * Picks an action for room `ri`. belief = candidate set the bot reasons from.
   * - If belief is a single vector: steer the scale toward balance (to earn a guess).
   * - Else maximise information (outcome entropy) with a bonus for balance chances when close.
   */
  function botChooseAction(state, ri, belief, rng) {
    rng = rng || Math.random;
    const acts = legalActions(state, ri);
    const n = belief.length / N;
    if (n === 1) {
      const plan = pathToBalance(state, acts, Array.from(belief.slice(0, N)));
      if (plan) return plan;
    }
    const scored = acts.map((a) => {
      const v = vecAfter(state, a);
      const both = pansNonEmptyAfter(state, a);
      let score, H = 0;
      if (n === 1) {
        let d = 0; for (let i = 0; i < N; i++) d += v[i] * belief[i];
        // Balance now if possible; otherwise leave a gap that a single block can close next turn.
        const ad = Math.abs(d);
        const oneStep = ad > 0 && belief.slice(0, N).some((w) => w === ad);
        score = (d === 0 && both ? 1000 : oneStep ? 500 - ad : -ad) + (a.type === 'place' ? 0.1 : 0);
      } else {
        const st = outcomeStats(v, belief, 1);
        H = st.H;
        const pBal = both ? st.pe : 0;
        score = H + (willGamble(state, n) ? 2 * pBal : 0) + (a.type === 'place' ? 0.05 : 0);
      }
      return { a, v, H, score: score + rng() * 0.01 };
    });
    // Lookahead: if no single move is informative, set up a position from which the next move is.
    if (n > 1 && Math.max.apply(null, scored.map((x) => x.H)) < 0.5) {
      const step = Math.max(1, Math.floor(n / 1500));
      const depth = n <= 300 ? 3 : 1;
      for (const x of scored) {
        // BFS over nearby scale positions (each step = one block added/removed anywhere).
        let bestNext = 0;
        const seen = new Set([x.v.join(',')]);
        let frontier = [x.v];
        for (let dep = 1; dep <= depth && bestNext < 0.99; dep++) {
          const next = [];
          for (const v of frontier) for (let c = 0; c < N; c++) for (const dlt of [1, -1]) {
            const v2 = v.slice(); v2[c] += dlt;
            if (Math.abs(v2[c]) > 6) continue;
            const key = v2.join(',');
            if (seen.has(key)) continue;
            seen.add(key); next.push(v2);
            const h2 = outcomeStats(v2, belief, step).H * Math.pow(0.85, dep - 1);
            if (h2 > bestNext) bestNext = h2;
          }
          frontier = next;
        }
        x.score += 0.8 * bestNext;
      }
    }
    let best = scored[0];
    for (const x of scored) if (x.score > best.score) best = x;
    return best.a;
  }

  function willGamble(state, n) {
    const strikesLeft = state.cfg.maxStrikes - state.strikes;
    return n === 1 || (n === 2 && strikesLeft >= 2) || (n === 3 && strikesLeft >= 3);
  }

  /** Decide whether to guess after balancing. Returns weight array or null (pass). */
  function botDecideGuess(state, belief, rng) {
    rng = rng || Math.random;
    const n = belief.length / N;
    if (n === 0) return null;
    if (!willGamble(state, n)) return null;
    const k = Math.floor(rng() * n);
    return Array.from(belief.slice(k * N, k * N + N));
  }

  const api = {
    N, MIN_W, MAX_W, COLOR_NAMES, COLOR_KEYS, DEFAULTS,
    makeRng, newGame, legalActions, isLegal, applyAction, submitGuess, endTurn, useHint, pot,
    allCandidates, filterCands, consistent, ranges, botBelief, botChooseAction, botDecideGuess,
    panCount,
  };
  if (typeof window !== 'undefined') window.ScaleEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
