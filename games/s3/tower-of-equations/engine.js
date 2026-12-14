/*
 * Tower of Equations — pure engine (no DOM).
 * Browser: window.TowerEquationsEngine. Node: module.exports.
 *
 * A puzzle: a base block (1-9), a pool of number blocks (1-9, each usable once), and a target.
 * One "move" = stacking one floor on the tower = one operator block + one number block.
 * The tower is evaluated bottom-to-top: value = ((base op1 n1) op2 n2) ...
 * Every intermediate value must be a positive whole number (÷ only when it divides exactly).
 */
(function () {
  'use strict';

  const OPS = ['+', '-', '×', '÷'];
  const POOL_SIZE = 6;
  const MAX_DECL = 6;
  const MAX_VALUE = 9999;
  const ROUND_CAP = 80;

  function applyOp(v, op, n) {
    let r;
    if (op === '+') r = v + n;
    else if (op === '-') r = v - n;
    else if (op === '×') r = v * n;
    else if (op === '÷') r = (n !== 0 && v % n === 0) ? v / n : null;
    else return null;
    if (r == null || !Number.isInteger(r) || r < 1 || r > MAX_VALUE) return null;
    return r;
  }

  /** floors: [{op, idx}] — idx indexes puzzle.pool. Returns {ok, value, values, error} */
  function evalTower(puzzle, floors) {
    let v = puzzle.base;
    const used = new Set();
    const values = [];
    for (let i = 0; i < floors.length; i++) {
      const f = floors[i];
      if (!OPS.includes(f.op)) return { ok: false, value: v, values, error: 'bad operator' };
      if (!(f.idx >= 0 && f.idx < puzzle.pool.length)) return { ok: false, value: v, values, error: 'bad block' };
      if (used.has(f.idx)) return { ok: false, value: v, values, error: 'block reused' };
      used.add(f.idx);
      const r = applyOp(v, f.op, puzzle.pool[f.idx]);
      if (r == null) return { ok: false, value: v, values, error: 'illegal step' };
      v = r; values.push(v);
    }
    return { ok: true, value: v, values };
  }

  /** BFS over (usedMask, value). Returns Map value -> {depth, path} (min depth first found). */
  function reachable(base, pool, maxDepth) {
    const best = new Map();
    best.set(base, { depth: 0, path: [] });
    let frontier = [{ mask: 0, v: base, path: [] }];
    const seen = new Set(['0:' + base]);
    for (let d = 1; d <= maxDepth; d++) {
      const next = [];
      for (const s of frontier) {
        for (let i = 0; i < pool.length; i++) {
          if (s.mask & (1 << i)) continue;
          // skip duplicate-valued blocks except first unused one to cut branching
          let dup = false;
          for (let j = 0; j < i; j++) if (!(s.mask & (1 << j)) && pool[j] === pool[i]) { dup = true; break; }
          if (dup) continue;
          for (const op of OPS) {
            const r = applyOp(s.v, op, pool[i]);
            if (r == null) continue;
            const mask = s.mask | (1 << i);
            const key = mask + ':' + r;
            if (seen.has(key)) continue;
            seen.add(key);
            const path = s.path.concat([{ op, idx: i }]);
            if (!best.has(r)) best.set(r, { depth: d, path });
            next.push({ mask, v: r, path });
          }
        }
      }
      frontier = next;
    }
    return best;
  }

  /** Minimum moves to reach target (Infinity if > maxDepth) plus one optimal path. */
  function solve(puzzle, maxDepth) {
    const m = reachable(puzzle.base, puzzle.pool, maxDepth || MAX_DECL);
    const e = m.get(puzzle.target);
    return e ? { k: e.depth, path: e.path } : { k: Infinity, path: null };
  }

  function generatePuzzle(rng) {
    rng = rng || Math.random;
    const ri = (a, b) => a + Math.floor(rng() * (b - a + 1));
    for (let attempt = 0; attempt < 500; attempt++) {
      const base = ri(1, 9);
      const pool = [];
      while (pool.length < POOL_SIZE) {
        const n = ri(1, 9);
        if (pool.filter((x) => x === n).length < 2) pool.push(n);
      }
      pool.sort((a, b) => a - b);
      const m = reachable(base, pool, 4);
      const r = rng();
      const want = r < 0.25 ? 2 : r < 0.72 ? 3 : 4;
      const cands = [];
      for (const [v, e] of m) if (e.depth === want && v >= 10 && v <= 150) cands.push(v);
      if (!cands.length) continue;
      const target = cands[Math.floor(rng() * cands.length)];
      return { base, pool, target, k: want, solution: m.get(target).path };
    }
    throw new Error('puzzle generation failed');
  }

  // ---------- Game state ----------
  function newGame(names, goal, rng) {
    rng = rng || Math.random;
    const players = names.map((name, i) => ({
      id: i, name, isHuman: i === 0,
      score: 0, safe: false,
      skill: 0.6 + rng() * 0.2,   // chance of seeing the optimal tower
      rash: 0.1 + rng() * 0.1,    // chance of an over-ambitious opening call
    }));
    return { players, goal: goal || 7, round: 0, safeOrder: [], loser: null, over: false };
  }

  function active(state) { return state.players.filter((p) => !p.safe); }

  /** Bot reasoning for this round: the best tower it has found and when it is ready. */
  function botThink(bot, kStar, rng) {
    rng = rng || Math.random;
    const pOpt = Math.max(0.25, bot.skill - 0.12 * (kStar - 2));
    const r = rng();
    let f = r < pOpt ? kStar : r < pOpt + 0.65 * (1 - pOpt) ? kStar + 1 : kStar + 2;
    f = Math.min(MAX_DECL, f);
    const readyAt = 6 + f * 5 * (1.4 - bot.skill) * (0.6 + 0.8 * rng());
    return { found: f, readyAt };
  }

  /** Opening call: normally what it found; sometimes a rash call one lower. */
  function botOpenBid(bot, think, state, rng) {
    rng = rng || Math.random;
    const early = state.round <= 3 ? 0.1 : 0;
    if (think.found > 1 && rng() < bot.rash + early) return think.found - 1;
    return think.found;
  }

  /** Whether to undercut the current claim. Returns new bid or null. */
  function botUndercut(bot, think, bid, holder, state, rng) {
    rng = rng || Math.random;
    if (bid <= 1) return null;
    if (think.found < bid) return bid - 1; // confident: take it with the slackest winning call
    let p = bid === think.found ? 0.06 : 0.015;
    if (holder && holder.score >= state.goal - 1) p += 0.3;      // block a player about to escape
    if (bot.score <= -2) p += 0.08;                               // desperate
    if (bid === think.found && rng() < p) return bid - 1;
    if (bid < think.found && rng() < p * 0.4) return bid - 1;
    return null;
  }

  /** Bot demonstration. Returns {success, path} — path is a real tower (may miss the target). */
  function botProve(bot, think, puzzle, bid, rng) {
    rng = rng || Math.random;
    let success;
    if (bid < puzzle.k) success = false;
    else if (bid >= think.found) success = true;
    else success = rng() < 0.3 + 0.3 * bot.skill;
    if (success) return { success: true, path: puzzle.solution.slice() };
    return { success: false, path: nearMiss(puzzle, bid, rng) };
  }

  /** A random legal tower of up to len floors that ends as close as possible to (but not on) target. */
  function nearMiss(puzzle, len, rng) {
    rng = rng || Math.random;
    let best = [], bestD = Math.abs(puzzle.base - puzzle.target) || Infinity;
    for (let t = 0; t < 300; t++) {
      const idxs = shuffle(puzzle.pool.map((_, i) => i), rng).slice(0, len);
      const path = [];
      let v = puzzle.base;
      for (const idx of idxs) {
        const ops = shuffle(OPS, rng);
        let placed = false;
        for (const op of ops) {
          const r = applyOp(v, op, puzzle.pool[idx]);
          if (r != null) { v = r; path.push({ op, idx }); placed = true; break; }
        }
        if (!placed) break;
      }
      const d = Math.abs(v - puzzle.target);
      if (d > 0 && d < bestD && path.length > 0) { bestD = d; best = path; }
    }
    return best;
  }

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /** Score a demonstration; marks safe players and ends the game when only one remains. */
  function applyResult(state, pid, success) {
    const p = state.players[pid];
    p.score += success ? 1 : -1;
    if (p.score >= state.goal && !p.safe) { p.safe = true; state.safeOrder.push(pid); }
    checkOver(state);
    return p;
  }

  function checkOver(state) {
    const act = active(state);
    if (act.length <= 1) {
      state.over = true; state.loser = act.length ? act[0].id : null;
    } else if (state.round >= ROUND_CAP) {
      state.over = true;
      const min = Math.min(...act.map((p) => p.score));
      state.loser = act.find((p) => p.score === min).id; // tie: earliest seat (house rule)
    }
    return state.over;
  }

  /**
   * Headless full round (used by tests): every active player acts as a bot.
   * Mirrors the timed flow of the UI: first ready player opens, others may undercut once per claim.
   */
  function autoRound(state, rng) {
    rng = rng || Math.random;
    state.round++;
    const puzzle = generatePuzzle(rng);
    const act = active(state);
    const thinks = {};
    for (const p of act) thinks[p.id] = botThink(p, puzzle.k, rng);
    const order = act.slice().sort((a, b) => thinks[a.id].readyAt - thinks[b.id].readyAt);
    let holder = order[0];
    let bid = botOpenBid(holder, thinks[holder.id], state, rng);
    const bids = [{ pid: holder.id, bid }];
    let changed = true;
    while (changed) {
      changed = false;
      for (const p of order) {
        if (p.id === holder.id) continue;
        const nb = botUndercut(p, thinks[p.id], bid, holder, state, rng);
        if (nb != null) {
          if (!(nb < bid && nb >= 1)) throw new Error('illegal undercut ' + nb + ' vs ' + bid);
          holder = p; bid = nb; bids.push({ pid: p.id, bid }); changed = true; break;
        }
      }
    }
    const pr = botProve(holder, thinks[holder.id], puzzle, bid, rng);
    const ev = evalTower(puzzle, pr.path);
    const real = ev.ok && ev.value === puzzle.target && pr.path.length <= bid;
    if (real !== pr.success) throw new Error('prove mismatch');
    applyResult(state, holder.id, pr.success);
    checkOver(state);
    return { puzzle, bids, holder: holder.id, bid, success: pr.success, path: pr.path };
  }

  const api = {
    OPS, POOL_SIZE, MAX_DECL, ROUND_CAP,
    applyOp, evalTower, reachable, solve, generatePuzzle,
    newGame, active, botThink, botOpenBid, botUndercut, botProve, nearMiss,
    applyResult, checkOver, autoRound,
  };
  if (typeof window !== 'undefined') window.TowerEquationsEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
