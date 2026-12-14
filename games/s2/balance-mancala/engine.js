/* Balance Mancala — pure engine (no DOM). Works in browser (window.BalanceMancalaEngine) and Node (module.exports). */
(function (root) {
  'use strict';

  const COLORS = ['red', 'blue', 'gold'];
  const PITS = 12;
  const START_STONES = 4;
  const ROUNDS = 6;
  const REFILL = 1;

  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /** Pit colour layout: 4 of each colour, shuffled, but never 3 of the same colour in a row (around the ring). */
  function makeLayout(rng) {
    for (let tries = 0; tries < 500; tries++) {
      const cols = shuffle([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2], rng);
      let ok = true;
      for (let i = 0; i < PITS && ok; i++) {
        if (cols[i] === cols[(i + 1) % PITS] && cols[i] === cols[(i + 2) % PITS]) ok = false;
      }
      if (ok) return cols;
    }
    return [0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2];
  }

  function newGame(opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const n = opts.players || 4;
    const rounds = opts.rounds || ROUNDS;
    const layout = makeLayout(rng);
    return {
      pits: layout.map((c) => ({ color: c, n: opts.startStones || START_STONES })),
      scores: Array.from({ length: n }, () => [0, 0, 0]),
      players: n,
      first: opts.first != null ? opts.first : Math.floor(rng() * n),
      turn: 0,
      totalTurns: rounds * n,
      rounds,
      over: false,
      added: 0,
    };
  }

  function clone(s) {
    return {
      pits: s.pits.map((p) => ({ color: p.color, n: p.n })),
      scores: s.scores.map((x) => x.slice()),
      players: s.players, first: s.first, turn: s.turn, totalTurns: s.totalTurns, rounds: s.rounds, over: s.over, added: s.added,
    };
  }

  const current = (s) => (s.first + s.turn) % s.players;
  const round = (s) => Math.floor(s.turn / s.players) + 1;
  const boardStones = (s) => s.pits.reduce((a, p) => a + p.n, 0);
  const balance = (sc) => Math.min(sc[0], sc[1], sc[2]);
  const total = (sc) => sc[0] + sc[1] + sc[2];

  function legalMoves(s) {
    if (s.over) return [];
    const out = [];
    s.pits.forEach((p, i) => { if (p.n > 0) out.push(i); });
    return out;
  }

  /** Where would sowing from pit i go? Returns {path:[pit indices], land, gain, color}. Does not mutate. */
  function preview(s, i) {
    const k = s.pits[i].n;
    const counts = s.pits.map((p) => p.n);
    counts[i] = 0;
    const path = [];
    let pos = i;
    for (let left = k; left > 0; left--) {
      pos = (pos + 1) % PITS;
      if (pos === i) pos = (pos + 1) % PITS; // never sow back into the origin pit
      counts[pos]++;
      path.push(pos);
    }
    const land = pos;
    return { path, land, gain: counts[land], color: s.pits[land].color, counts };
  }

  /** Apply move. Returns {state, ...preview, player}. Throws on illegal. */
  function play(s, i) {
    if (s.over) throw new Error('game over');
    if (!(i >= 0 && i < PITS) || s.pits[i].n <= 0) throw new Error('illegal pit ' + i);
    const pv = preview(s, i);
    const ns = clone(s);
    const player = current(s);
    pv.counts.forEach((c, j) => { ns.pits[j].n = c; });
    ns.pits[pv.land].n = 0; // landing pit is collected
    ns.scores[player][pv.color] += pv.gain;
    ns.turn++;
    let refill = false;
    if (ns.turn >= ns.totalTurns) ns.over = true;
    else if (ns.turn % ns.players === 0) {
      // End of round: the bank drops 1 stone into every pit.
      ns.pits.forEach((p) => { p.n += REFILL; });
      ns.added += REFILL * PITS;
      refill = true;
    }
    if (!ns.over && boardStones(ns) === 0) ns.over = true;
    return Object.assign({ state: ns, player, from: i, stones: s.pits[i].n, refill }, pv);
  }

  /** Heuristic value of a 3-colour score line: balance matters most. */
  function value(sc) {
    const a = sc.slice().sort((x, y) => x - y);
    return a[0] * 10 + a[1] * 3 + a[2] * 1;
  }

  /**
   * Bot choice. Greedy on own balance, minus the best gain it hands to the next player.
   * level: 0 = easy (greedy + noise), 1 = normal (1-reply lookahead), 2 = sharp (bigger lookahead weight).
   */
  function botMove(s, opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const level = opts.level != null ? opts.level : 1;
    const moves = legalMoves(s);
    if (!moves.length) return -1;
    const me = current(s);
    const base = value(s.scores[me]);
    let best = moves[0], bestV = -Infinity;
    for (const m of moves) {
      const r = play(s, m);
      let v = value(r.state.scores[me]) - base;
      if (level >= 1 && !r.state.over) {
        const nxt = current(r.state);
        const nb = value(r.state.scores[nxt]);
        let worst = 0;
        for (const m2 of legalMoves(r.state)) {
          const r2 = play(r.state, m2);
          worst = Math.max(worst, value(r2.state.scores[nxt]) - nb);
        }
        v -= worst * (level >= 2 ? 0.6 : 0.35);
      }
      v += (rng() - 0.5) * (level === 0 ? 14 : level === 1 ? 4 : 1);
      if (v > bestV) { bestV = v; best = m; }
    }
    return best;
  }

  /** Final ranking: balance desc, then total desc. Returns array of {player, balance, total, rank}. */
  function ranking(s) {
    const rows = s.scores.map((sc, p) => ({ player: p, balance: balance(sc), total: total(sc) }));
    rows.sort((a, b) => b.balance - a.balance || b.total - a.total);
    rows.forEach((r, i) => {
      const prev = rows[i - 1];
      r.rank = prev && prev.balance === r.balance && prev.total === r.total ? prev.rank : i + 1;
    });
    return rows;
  }

  const api = { COLORS, PITS, START_STONES, ROUNDS, REFILL, mulberry, newGame, clone, current, round, boardStones, balance, total, legalMoves, preview, play, value, botMove, ranking };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.BalanceMancalaEngine = api;
})(this);
