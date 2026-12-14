/*
 * Time Auction engine — pure logic + bot AI, no DOM.
 * All times are integer tenths of a second ("ds").
 */
(function () {
  'use strict';

  const MODES = {
    quick: { key: 'quick', label: 'Quick', bank: 1200, rounds: 19, window: 3 },   // 2:00 bank
    show: { key: 'show', label: 'Show length', bank: 6000, rounds: 19, window: 5 }, // 10:00 bank
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function fmt(ds) {
    ds = Math.max(0, Math.round(ds));
    const m = Math.floor(ds / 600);
    const s = Math.floor((ds % 600) / 10);
    const t = ds % 10;
    return m + ':' + String(s).padStart(2, '0') + '.' + t;
  }

  /** opts: { names: [humanName, ...botNames], bank, rounds, rng, humans? } — player 0 is the human unless humans[] says otherwise.
   *  Every seat but 0 gets bot memory, so a remote human's seat can fall back to botBid. */
  function newGame(opts) {
    const rng = opts.rng || Math.random;
    const bank = opts.bank, rounds = opts.rounds;
    const players = opts.names.map((name, i) => ({
      name, isHuman: opts.humans ? !!opts.humans[i] : i === 0, bank, tokens: 0,
      // Bot memory: personality + running estimate of a winning bid.
      mem: i === 0 ? null : {
        aggr: 0.15 + rng() * 0.35,        // how often / how hard it competes
        snipe: 0.05 + rng() * 0.15,      // chance to try a cheap "nobody else bid" steal
        level: Math.round((bank / rounds) * (1.6 + rng() * 0.8)),
        style: ['early', 'steady', 'late'][Math.floor(rng() * 3)], // when it prefers to spend
      },
    }));
    return { players, bank, rounds, round: 1, history: [], over: false };
  }

  function roundsLeft(st) { return st.rounds - st.round + 1; }

  /** Decide one bot's secret bid (0 = sit out). */
  function botBid(st, i, rng) {
    const p = st.players[i], m = p.mem;
    if (p.bank <= 0) return 0;
    const R = roundsLeft(st);
    const avg = p.bank / R;
    const others = st.players.filter((_, j) => j !== i);
    const minO = Math.min(...others.map((o) => o.tokens));
    const maxO = Math.max(...others.map((o) => o.tokens));
    const mine = p.tokens;
    // Danger: how close I am to having the fewest tokens.
    const danger = mine < minO ? 1 : mine === minO ? 0.8 : mine === minO + 1 ? 0.4 : 0;
    const contender = mine >= maxO - 1;

    // Final round: nothing to save for except the tiebreak.
    if (R === 1) {
      if (danger >= 0.8) return p.bank;
      if (contender) return Math.max(1, Math.round(p.bank * (0.6 + rng() * 0.4)));
      if (danger > 0) return Math.max(1, Math.round(p.bank * (0.3 + rng() * 0.5)));
      return rng() < 0.3 ? Math.max(1, Math.round(p.bank * 0.3)) : 0;
    }
    // Last few rounds: if I'm in danger, burn harder.
    const urgency = R <= 4 ? danger * 0.6 : danger * 0.3;

    // Cheap snipe: hope everyone else sits out.
    if (rng() < m.snipe && avg > 5) {
      return clamp(Math.round(avg * (0.15 + rng() * 0.25)), 1, p.bank);
    }

    // Style: early burners spend heavily in the first half, late savers in the second.
    const progress = (st.round - 1) / st.rounds;
    const phase = m.style === 'early' ? (progress < 0.45 ? 1.6 : 0.7)
      : m.style === 'late' ? (progress < 0.45 ? 0.6 : 1.4) : 1;
    const want = (m.aggr + urgency + (contender ? 0.1 : 0)) * (phase > 1 ? 1.15 : phase < 1 ? 0.8 : 1) + (rng() - 0.5) * 0.3;
    const pJoin = clamp(want, 0.12, 0.95);
    if (rng() >= pJoin) return 0;

    const target = m.level * (0.85 + rng() * 0.5) * (1 + urgency) * Math.sqrt(phase);
    const cap = avg * (2 + m.aggr * 4 + urgency * 3) * phase;
    let bid = Math.round(Math.min(target, cap, p.bank));
    if (bid < 1) bid = Math.min(1, p.bank);
    return bid;
  }

  /** Secret bids for all bots this round. Index 0 (human) is left null. */
  function botBids(st, rng) {
    rng = rng || Math.random;
    return st.players.map((p, i) => (p.isHuman ? null : botBid(st, i, rng)));
  }

  /** Validate & clamp a bid for player i. Returns an integer in [0, bank]. */
  function legalBid(st, i, bid) {
    const b = Math.floor(Number(bid) || 0);
    return clamp(b, 0, st.players[i].bank);
  }

  /**
   * Resolve a round. bids: array of integer ds (0 = sat out / released instantly).
   * Returns { round, winner (-1 if none), tie, participants, top }.
   */
  function resolveRound(st, bids) {
    if (st.over) throw new Error('game over');
    const clean = st.players.map((p, i) => legalBid(st, i, bids[i]));
    clean.forEach((b, i) => { st.players[i].bank -= b; });
    const top = Math.max(0, ...clean);
    const at = clean.map((b, i) => (b === top && top > 0 ? i : -1)).filter((i) => i >= 0);
    let winner = -1, tie = false;
    if (at.length === 1) { winner = at[0]; st.players[winner].tokens++; }
    else if (at.length > 1) tie = true;
    const participants = clean.filter((b) => b > 0).length;
    const res = { round: st.round, bids: clean, winner, tie, participants, top };
    st.history.push(res);

    // Bots learn only from what they could know: their own bid and whether they won.
    st.players.forEach((p, i) => {
      if (!p.mem) return;
      const b = clean[i];
      if (b > 0 && winner === i) p.mem.level = Math.round(p.mem.level * 0.65 + b * 0.9 * 0.35);
      else if (b > 0 && winner !== i) p.mem.level = Math.round(p.mem.level * 0.5 + Math.max(b * 1.4, p.mem.level * 1.15) * 0.5);
      // Everyone's banks shrink over time; let estimates drift toward what remains affordable.
      const afford = p.bank / Math.max(1, st.rounds - st.round);
      if (p.mem.level > afford * 3) p.mem.level = Math.round(afford * 3);
      if (p.mem.level < 1) p.mem.level = 1;
    });

    st.round++;
    if (st.round > st.rounds) st.over = true;
    return res;
  }

  /**
   * Final standings, best first. Order: more tokens, then more time left, then lot (rng).
   * Last place is eliminated; first place wins the Piece.
   */
  function standings(st, rng) {
    rng = rng || Math.random;
    const lots = st.players.map(() => rng());
    const order = st.players.map((p, i) => i).sort((a, b) => {
      const A = st.players[a], B = st.players[b];
      return (B.tokens - A.tokens) || (B.bank - A.bank) || (lots[a] - lots[b]);
    });
    return order.map((i, rank) => ({
      index: i, rank: rank + 1, name: st.players[i].name, tokens: st.players[i].tokens, bank: st.players[i].bank,
      piece: rank === 0, eliminated: rank === order.length - 1,
    }));
  }

  const api = { MODES, fmt, newGame, botBids, botBid, legalBid, resolveRound, standings, roundsLeft };
  if (typeof window !== 'undefined') window.TimeAuctionEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
