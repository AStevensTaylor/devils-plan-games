/*
 * Remove One — pure game logic + bot AI (no DOM).
 * Works in the browser (window.RemoveOneEngine) and in Node (module.exports).
 */
(function () {
  'use strict';

  const TOTAL_ROUNDS = 18;
  const DECK_ROUNDS = 6;          // fresh 1..8 deck every 6 rounds
  const CYCLE = 3;                // exemption check every 3 rounds
  const EXEMPT_ROUNDS = [3, 6, 9, 12]; // "until the last six rounds"
  const DECK = [1, 2, 3, 4, 5, 6, 7, 8];
  const NUM_PLAYERS = 7;          // 7 - 4 exemptions = final three

  function defaultRng() { return Math.random(); }

  function createGame(opts) {
    opts = opts || {};
    const rng = opts.rng || defaultRng;
    const names = opts.names || ['You', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6'];
    // Lots for the last-resort tie-break, drawn at the start (house rule).
    const lots = shuffle(names.map((_, i) => i + 1), rng);
    const players = names.map((name, i) => ({
      id: i,
      name,
      isHuman: i === 0 && opts.humanFirst !== false,
      hand: DECK.slice(),
      locked: null,
      points: 0,
      tokens: 0,
      lastWin: 0,
      lot: lots[i],
      exempt: false,
      exemptRound: 0,
      // per-bot style: how much it values points vs. safety (adds variety)
      style: 0.8 + rng() * 0.5,
    }));
    return { round: 1, players, history: [], over: false, final: null };
  }

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  const active = (s) => s.players.filter((p) => !p.exempt);
  const available = (p) => p.hand.filter((c) => c !== p.locked);
  const deckRound = (round) => ((round - 1) % DECK_ROUNDS) + 1;
  const isExemptRound = (round) => EXEMPT_ROUNDS.indexOf(round) >= 0;
  function nextCheckpoint(round) {
    for (const r of EXEMPT_ROUNDS) if (r >= round) return { round: r, kind: 'exempt' };
    return { round: TOTAL_ROUNDS, kind: 'final' };
  }

  /** Higher first: points, tokens, most recent win, lot. */
  function compare(a, b) {
    return (b.points - a.points) || (b.tokens - a.tokens) || (b.lastWin - a.lastWin) || (b.lot - a.lot);
  }
  function ranking(players) { return players.slice().sort(compare); }

  function validPair(p, pair) {
    if (!Array.isArray(pair) || pair.length !== 2) return false;
    if (pair[0] === pair[1]) return false;
    const av = available(p);
    return av.indexOf(pair[0]) >= 0 && av.indexOf(pair[1]) >= 0;
  }

  /** Lowest number submitted by exactly one player, or null. */
  function lowestUnique(values) {
    const counts = {};
    values.forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
    let best = null;
    for (const v of values) if (counts[v] === 1 && (best === null || v < best)) best = v;
    return best;
  }

  /**
   * Resolve one round. pairs / subs are objects keyed by player id (active players only).
   * Mutates state. Returns a summary.
   */
  function resolveRound(s, pairs, subs) {
    if (s.over) throw new Error('game over');
    const act = active(s);
    for (const p of act) {
      if (!validPair(p, pairs[p.id])) throw new Error('invalid pair for ' + p.name + ': ' + pairs[p.id]);
      if (pairs[p.id].indexOf(subs[p.id]) < 0) throw new Error('submission not in pair for ' + p.name);
    }
    const values = act.map((p) => subs[p.id]);
    const win = lowestUnique(values);
    let winner = null;
    if (win !== null) winner = act.find((p) => subs[p.id] === win);
    const round = s.round;

    for (const p of act) {
      const sub = subs[p.id];
      const other = pairs[p.id][0] === sub ? pairs[p.id][1] : pairs[p.id][0];
      p.hand = p.hand.filter((c) => c !== sub);
      p.locked = other;
    }
    if (winner) { winner.points += win; winner.tokens += 1; winner.lastWin = round; }

    const summary = { round, pairs: clonePairs(pairs), subs: Object.assign({}, subs), card: win, winner: winner ? winner.id : null, exempt: null, final: null };

    if (isExemptRound(round)) {
      const top = ranking(act)[0];
      top.exempt = true; top.exemptRound = round;
      summary.exempt = top.id;
    }
    s.history.push(summary);
    s.round++;
    if (s.round > TOTAL_ROUNDS) {
      s.over = true;
      const order = ranking(active(s));
      s.final = { order: order.map((p) => p.id), piece: order[0].id, eliminated: order[order.length - 1].id };
      summary.final = s.final;
    } else if (deckRound(s.round) === 1) {
      for (const p of s.players) { p.hand = DECK.slice(); p.locked = null; }
    }
    return summary;
  }

  function clonePairs(pairs) { const o = {}; for (const k in pairs) o[k] = pairs[k].slice(); return o; }

  // ---------------------------------------------------------------- Bot AI
  /** How much winning with `card` is worth to player p right now (points + token + standing bonus). */
  function winValue(s, p, card) {
    let v = card * (p.style || 1) + 1.2;
    const act = active(s);
    const atCheck = isExemptRound(s.round) || s.round === TOTAL_ROUNDS;
    if (atCheck) {
      const before = ranking(act);
      const sim = act.map((q) => q === p ? Object.assign({}, q, { points: q.points + card, tokens: q.tokens + 1, lastWin: s.round }) : q);
      const after = ranking(sim);
      if (after[0].id === p.id && before[0].id !== p.id) v += 8;
      if (s.round === TOTAL_ROUNDS && before[before.length - 1].id === p.id && after[after.length - 1].id !== p.id) v += 10;
    } else {
      // Mid-cycle: points matter more the closer the next checkpoint is.
      const cp = nextCheckpoint(s.round);
      v += Math.max(0, 2 - (cp.round - s.round)) * 0.5;
    }
    return v;
  }

  /** Pick a pair to reveal. Does not look at anyone's current secret choices. */
  function botChoosePair(s, pid, rng) {
    rng = rng || defaultRng;
    const me = s.players[pid];
    const av = available(me);
    const others = active(s).filter((p) => p.id !== pid);
    const N = 80;
    const winCount = {};
    av.forEach((c) => { winCount[c] = 0; });
    for (let t = 0; t < N; t++) {
      const vals = others.map((o) => {
        const oa = available(o);
        const i = Math.floor(rng() * oa.length);
        let j = Math.floor(rng() * (oa.length - 1)); if (j >= i) j++;
        const lo = Math.min(oa[i], oa[j]), hi = Math.max(oa[i], oa[j]);
        return rng() < 0.55 ? lo : hi;
      });
      const counts = {};
      vals.forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
      let lowU = Infinity;
      vals.forEach((v) => { if (counts[v] === 1 && v < lowU) lowU = v; });
      for (const c of av) if (!counts[c] && c < lowU) winCount[c]++;
    }
    // Keep a little value in reserve: late in a deck, cards are scarce; early, low cards are precious.
    const dr = deckRound(s.round);
    const ev = {};
    for (const c of av) {
      const reserve = dr <= 4 && c <= 2 ? 0.25 : 0;
      ev[c] = (winCount[c] / N) * winValue(s, me, c) - reserve;
    }
    const cands = [];
    for (let i = 0; i < av.length; i++) for (let j = i + 1; j < av.length; j++) {
      const a = av[i], b = av[j];
      const score = 0.65 * Math.max(ev[a], ev[b]) + 0.35 * (ev[a] + ev[b]) / 2;
      cands.push({ pair: [Math.min(a, b), Math.max(a, b)], score });
    }
    return softmaxPick(cands, 2.5, rng).pair;
  }

  function softmaxPick(cands, beta, rng) {
    const m = Math.max.apply(null, cands.map((c) => c.score));
    const w = cands.map((c) => Math.exp(beta * (c.score - m)));
    const tot = w.reduce((x, y) => x + y, 0);
    let r = rng() * tot;
    for (let i = 0; i < cands.length; i++) { r -= w[i]; if (r <= 0) return cands[i]; }
    return cands[cands.length - 1];
  }

  /**
   * With all pairs public, estimate each player's chance of submitting their lower card
   * via a few rounds of smoothed best response, then return the expected utilities for pid.
   */
  function submitAnalysis(s, pairs) {
    const act = active(s);
    const n = act.length;
    const q = act.map(() => 0.5); // prob of submitting pair[0] (lower)
    const lohi = act.map((p) => { const pr = pairs[p.id]; return [Math.min(pr[0], pr[1]), Math.max(pr[0], pr[1])]; });
    const util = (i) => {
      const u = [0, 0];
      for (let k = 0; k < 2; k++) {
        const mine = lohi[i][k];
        let prob = 0;
        const others = []; for (let j = 0; j < n; j++) if (j !== i) others.push(j);
        const combos = 1 << others.length;
        for (let m = 0; m < combos; m++) {
          let pr = 1; const vals = [mine];
          for (let b = 0; b < others.length; b++) {
            const j = others[b]; const pickLo = !(m & (1 << b));
            pr *= pickLo ? q[j] : 1 - q[j];
            vals.push(pickLo ? lohi[j][0] : lohi[j][1]);
          }
          if (pr === 0) continue;
          if (lowestUnique(vals) === mine) prob += pr;
        }
        u[k] = prob * winValue(s, act[i], mine);
      }
      return u;
    };
    for (let it = 0; it < 8; it++) {
      const nq = q.slice();
      for (let i = 0; i < n; i++) {
        const u = util(i);
        const target = 1 / (1 + Math.exp(-1.6 * (u[0] - u[1])));
        nq[i] = 0.5 * q[i] + 0.5 * target;
      }
      for (let i = 0; i < n; i++) q[i] = nq[i];
    }
    return { act, q, lohi, util };
  }

  function botChooseSubmit(s, pid, pairs, rng) {
    rng = rng || defaultRng;
    const an = submitAnalysis(s, pairs);
    const i = an.act.findIndex((p) => p.id === pid);
    const u = an.util(i);
    const pLo = 1 / (1 + Math.exp(-2.2 * (u[0] - u[1])));
    return rng() < pLo ? an.lohi[i][0] : an.lohi[i][1];
  }

  /** Random legal choices (used by tests). */
  function randomPair(p, rng) {
    const av = available(p);
    const i = Math.floor(rng() * av.length);
    let j = Math.floor(rng() * (av.length - 1)); if (j >= i) j++;
    return [Math.min(av[i], av[j]), Math.max(av[i], av[j])];
  }

  const api = {
    TOTAL_ROUNDS, DECK_ROUNDS, CYCLE, EXEMPT_ROUNDS, DECK, NUM_PLAYERS,
    createGame, active, available, deckRound, isExemptRound, nextCheckpoint, ranking, compare,
    validPair, lowestUnique, resolveRound, botChoosePair, botChooseSubmit, randomPair,
  };
  if (typeof window !== 'undefined') window.RemoveOneEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
