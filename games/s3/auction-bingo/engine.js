/* Auction Bingo — pure engine + bot AI (no DOM). */
(function () {
  'use strict';

  const SHAPES = ['star', 'circle', 'triangle'];
  const COINS = [10, 5, 3, 3, 2, 2, 2, 1, 1, 1]; // sums to 30
  const SIZE = 4;
  const CELLS = SIZE * SIZE;
  const ROUNDS = 10;
  const BINGO_W = 10; // value weight of a bingo for bot evaluation

  // Lines: 4 rows, 4 cols, 2 diagonals.
  const LINES = [];
  for (let r = 0; r < SIZE; r++) LINES.push([0, 1, 2, 3].map((c) => r * SIZE + c));
  for (let c = 0; c < SIZE; c++) LINES.push([0, 1, 2, 3].map((r) => r * SIZE + c));
  LINES.push([0, 5, 10, 15]);
  LINES.push([3, 6, 9, 12]);
  const NL = LINES.length;
  const LINE_MASK = LINES.map((l) => l.reduce((m, i) => m | (1 << i), 0));

  const sum = (a) => a.reduce((s, x) => s + x, 0);
  const popcount = (x) => { let n = 0; while (x) { x &= x - 1; n++; } return n; };

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /** Random card: 16 cells, shape counts 6/5/5 (which shape gets 6 is random). */
  function makeCard(rng) {
    const big = Math.floor(rng() * 3);
    const cells = [];
    for (let s = 0; s < 3; s++) for (let k = 0; k < (s === big ? 6 : 5); k++) cells.push(s);
    return shuffle(cells, rng);
  }

  /** Precompute for a card: for every subset of lines, the union mask and per-shape cell needs. */
  const cardCache = new Map();
  function cardInfo(card) {
    const key = card.join('');
    let info = cardCache.get(key);
    if (info) return info;
    const total = [0, 0, 0];
    card.forEach((s) => total[s]++);
    const subsets = [];
    for (let S = 1; S < (1 << NL); S++) {
      let mask = 0;
      for (let l = 0; l < NL; l++) if (S & (1 << l)) mask |= LINE_MASK[l];
      const need = [0, 0, 0];
      for (let i = 0; i < CELLS; i++) if (mask & (1 << i)) need[card[i]]++;
      subsets.push({ S, n: popcount(S), mask, need });
    }
    info = { total, subsets };
    cardCache.set(key, info);
    return info;
  }

  /**
   * Optimal automatic placement. Returns { bingos, filled, placed: bool[16], lines: [lineIdx] }.
   * Maximises bingos first, then filled cells (filled is independent of placement).
   */
  function evaluate(card, counts) {
    const info = cardInfo(card);
    const use = [0, 1, 2].map((s) => Math.min(counts[s], info.total[s]));
    const filled = sum(use);
    let best = null;
    for (const sub of info.subsets) {
      if (sub.need[0] <= counts[0] && sub.need[1] <= counts[1] && sub.need[2] <= counts[2]) {
        if (!best || sub.n > best.n || (sub.n === best.n && popcount(sub.mask) < popcount(best.mask))) best = sub;
      }
    }
    const placed = new Array(CELLS).fill(false);
    const left = use.slice();
    if (best) for (let i = 0; i < CELLS; i++) if (best.mask & (1 << i)) { placed[i] = true; left[card[i]]--; }
    // Place leftovers greedily where they make the most progress toward an unfinished line.
    for (let s = 0; s < 3; s++) {
      while (left[s] > 0) {
        let bi = -1, bs = -1;
        for (let i = 0; i < CELLS; i++) {
          if (placed[i] || card[i] !== s) continue;
          let sc = 0;
          for (const l of LINES) if (l.includes(i)) sc += l.filter((j) => placed[j]).length + 1;
          if (sc > bs) { bs = sc; bi = i; }
        }
        placed[bi] = true; left[s]--;
      }
    }
    const lines = [];
    LINES.forEach((l, li) => { if (l.every((i) => placed[i])) lines.push(li); });
    return { bingos: lines.length, filled, placed, lines };
  }

  /** Smooth value used by bots: filled + best (10*bingos - 3*missing shapes) over line sets. */
  function potential(card, counts, defW) {
    const info = cardInfo(card);
    let filled = 0;
    for (let s = 0; s < 3; s++) filled += Math.min(counts[s], info.total[s]);
    let best = 0;
    const w = defW == null ? 3 : defW;
    for (const sub of info.subsets) {
      const def = Math.max(0, sub.need[0] - counts[0]) + Math.max(0, sub.need[1] - counts[1]) + Math.max(0, sub.need[2] - counts[2]);
      const v = BINGO_W * sub.n - w * def;
      if (v > best) best = v;
    }
    return filled + best;
  }

  function gain(card, counts, shape, k, defW) {
    const c2 = counts.slice(); c2[shape] += k;
    return potential(card, c2, defW) - potential(card, counts, defW);
  }

  function createGame(opts) {
    const o = opts || {};
    const rng = o.rng || Math.random;
    const names = o.names || ['You', 'Bot 1', 'Bot 2', 'Bot 3', 'Bot 4'];
    return {
      rounds: o.rounds || ROUNDS,
      round: 1,
      over: false,
      players: names.map((name, i) => ({
        name, human: i === 0 && o.humanFirst !== false,
        card: makeCard(rng), coins: COINS.slice(), counts: [0, 0, 0], wins: 0, spent: 0,
      })),
      history: [],
    };
  }

  const coinValue = (p) => sum(p.coins);
  const canPlay = (p) => p.coins.length > 0;

  /** Is `bid` (array of coin values) a legal sub-multiset of player's coins, non-empty? */
  function isLegalBid(p, bid) {
    if (!Array.isArray(bid) || bid.length === 0) return false;
    const pool = p.coins.slice();
    for (const c of bid) {
      const i = pool.indexOf(c);
      if (i < 0) return false;
      pool.splice(i, 1);
    }
    return true;
  }

  /**
   * Resolve a round. decl[i] = shape index or -1 (pass). bids[i] = coin array (ignored for passers).
   * Only the winner pays. Highest total wins; a tie for highest means nobody wins that shape.
   */
  function resolveRound(state, decl, bids) {
    if (state.over) throw new Error('game over');
    const res = { round: state.round, decl: decl.slice(), bids: bids.map((b) => (b ? b.slice() : null)), shapes: [] };
    state.players.forEach((p, i) => {
      if (decl[i] === -1) return;
      if (!canPlay(p)) throw new Error(p.name + ' has no coins but declared');
      if (!(decl[i] >= 0 && decl[i] < 3)) throw new Error('bad shape');
      if (!isLegalBid(p, bids[i])) throw new Error('illegal bid by ' + p.name);
    });
    for (let s = 0; s < 3; s++) {
      const bidders = [];
      decl.forEach((d, i) => { if (d === s) bidders.push(i); });
      const entry = { shape: s, bidders, winner: null, tie: false, amount: 0 };
      if (bidders.length) {
        const tot = bidders.map((i) => sum(bids[i]));
        const hi = Math.max(...tot);
        const top = bidders.filter((i, k) => tot[k] === hi);
        if (top.length > 1) entry.tie = true;
        else {
          const w = top[0];
          const p = state.players[w];
          for (const c of bids[w]) p.coins.splice(p.coins.indexOf(c), 1);
          p.counts[s] += bidders.length;
          p.wins++;
          p.spent += hi;
          entry.winner = w; entry.amount = hi; entry.gained = bidders.length;
        }
      }
      res.shapes.push(entry);
    }
    state.history.push(res);
    state.round++;
    if (state.round > state.rounds || state.players.every((p) => !canPlay(p))) state.over = true;
    return res;
  }

  function score(p) {
    const ev = evaluate(p.card, p.counts);
    return { bingos: ev.bingos, filled: ev.filled, coins: coinValue(p) };
  }

  /** Ranking: bingos desc, filled desc, remaining coin value desc. Returns [{idx, rank, ...score}]. */
  function ranking(state) {
    const rows = state.players.map((p, idx) => Object.assign({ idx }, score(p)));
    const cmp = (a, b) => b.bingos - a.bingos || b.filled - a.filled || b.coins - a.coins;
    rows.sort(cmp);
    rows.forEach((r, k) => { r.rank = k > 0 && cmp(rows[k - 1], r) === 0 ? rows[k - 1].rank : k + 1; });
    return rows;
  }

  // ---------------- Bot AI ----------------
  // Bots only use public information: everyone's card and shape counts, coin COUNTS (not values),
  // and declarations. They never read other players' coin values or this round's bids.

  /** Choose cheapest sub-multiset of coins with total >= target (fewest coins on ties). */
  function pickCoins(coins, target) {
    const n = coins.length;
    let best = null, bestSum = Infinity, bestCnt = Infinity;
    const total = sum(coins);
    if (target > total) target = total;
    for (let m = 1; m < (1 << n); m++) {
      let s = 0, cnt = 0;
      for (let i = 0; i < n; i++) if (m & (1 << i)) { s += coins[i]; cnt++; }
      if (s < target) continue;
      if (s < bestSum || (s === bestSum && cnt < bestCnt)) { best = m; bestSum = s; bestCnt = cnt; }
    }
    const out = [];
    for (let i = 0; i < n; i++) if (best & (1 << i)) out.push(coins[i]);
    return out;
  }

  function roundsLeft(state) { return state.rounds - state.round + 1; }

  /** Declaration: choose the shape with best expected gain, discounted by competition. */
  function botDeclare(state, pi, rng) {
    rng = rng || Math.random;
    const me = state.players[pi];
    if (!canPlay(me)) return -1;
    const R = roundsLeft(state);
    // Competition estimate: how much each active rival wants each shape.
    const want = [0, 0, 0];
    state.players.forEach((p, j) => {
      if (j === pi || !canPlay(p)) return;
      const g = [0, 1, 2].map((s) => Math.max(0, gain(p.card, p.counts, s, 1)));
      const tot = sum(g) || 1;
      for (let s = 0; s < 3; s++) want[s] += g[s] / tot;
    });
    const nActive = state.players.filter((p) => canPlay(p)).length;
    let bestS = -1, bestV = 0;
    for (let s = 0; s < 3; s++) {
      const expK = 1 + want[s];
      const g = gain(me.card, me.counts, s, Math.max(1, Math.round(expK)));
      // Fewer rivals = cheaper and likelier to win.
      const v = g / (1 + 0.6 * want[s]) * (0.85 + 0.3 * rng());
      if (v > bestV) { bestV = v; bestS = s; }
    }
    // Saving coins: with many coins and few rounds, always play; occasionally sit out when gains are tiny.
    if (bestS >= 0 && bestV < 0.5 && me.coins.length <= R && rng() < 0.5) return -1;
    if (nActive === 0) return -1;
    return bestS;
  }

  /** Bid: decide coins given revealed declarations. */
  function botBid(state, pi, decl, rng) {
    rng = rng || Math.random;
    const me = state.players[pi];
    const s = decl[pi];
    const bidders = decl.map((d, i) => (d === s ? i : -1)).filter((i) => i >= 0);
    const k = bidders.length;
    const rivals = bidders.filter((i) => i !== pi);
    const coins = me.coins.slice().sort((a, b) => a - b);
    if (rivals.length === 0) return [coins[0]]; // uncontested: pay the minimum
    const R = roundsLeft(state);
    const g = Math.max(0.5, gain(me.card, me.counts, s, k));
    const val = sum(coins);
    // Budget per remaining round, scaled by how good this prize is (avg prize gain ~4-6).
    const perRound = val / Math.max(1, Math.min(R, 6));
    let target = perRound * (g / 5) * (1 + 0.35 * rivals.length);
    // Rivals with many coins are more dangerous; rivals with 1 coin can bid at most 10.
    const rivalCoins = Math.max(...rivals.map((i) => state.players[i].coins.length));
    if (rivalCoins <= 1) target = Math.min(target, 10);
    if (R === 1) target = Math.max(target, val * (0.6 + 0.4 * rng())); // last round: spend
    target *= 0.75 + 0.5 * rng();
    target = Math.max(1, Math.round(target));
    // Keep enough coins to keep playing when rounds remain.
    let pick = pickCoins(coins, target);
    if (R > 1 && pick.length >= coins.length && coins.length > 1) {
      // try to keep the smallest coin
      const rest = coins.slice(1);
      pick = pickCoins(rest, Math.min(target, sum(rest)));
    }
    return pick;
  }

  /** Simple random-legal player (for testing). */
  function randomMove(state, pi, rng) {
    const p = state.players[pi];
    if (!canPlay(p) || rng() < 0.15) return { decl: -1, bid: null };
    const d = Math.floor(rng() * 3);
    const bid = p.coins.filter(() => rng() < 0.3);
    if (!bid.length) bid.push(p.coins[Math.floor(rng() * p.coins.length)]);
    return { decl: d, bid };
  }

  const api = {
    SHAPES, COINS, SIZE, CELLS, ROUNDS, LINES,
    makeCard, evaluate, potential, gain, createGame, resolveRound, isLegalBid,
    ranking, score, coinValue, canPlay, botDeclare, botBid, pickCoins, randomMove, roundsLeft,
  };
  if (typeof window !== 'undefined') window.AuctionBingoEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
