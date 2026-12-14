/*
 * Big Small engine — pure logic + bot AI, no DOM.
 * Works in the browser (window.BigSmallEngine) and in Node (module.exports).
 */
(function () {
  'use strict';

  const DEFAULTS = { startChips: 20, maxBet: 5, rounds: 10 };

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  const deck10 = () => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  /**
   * createGame({ names:[a,b], firstDrawer:0|1, rng, startChips, maxBet, rounds })
   * Phases: 'bet' (predictor bets) -> 'respond' (drawer accepts/raises)
   *         -> 'call' (predictor calls/folds, only after a raise) -> 'reveal' -> next round / 'over'.
   */
  function createGame(opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const cfg = Object.assign({}, DEFAULTS, opts);
    const s = {
      cfg, rng,
      names: (opts.names || ['P1', 'P2']).slice(0, 2),
      chips: [cfg.startChips, cfg.startChips],
      decks: [shuffle(deck10(), rng), shuffle(deck10(), rng)],
      dealerDeck: shuffle(deck10(), rng),
      dealerSeen: [],
      shown: [[], []],      // cards of each player that were revealed face up (public)
      hiddenOut: [0, 0],    // number of each player's cards discarded face down (after a fold)
      correct: [0, 0],      // correct predictions made by each player
      round: 0,
      drawer: opts.firstDrawer === 1 ? 1 : 0,
      phase: 'idle',
      dealerCard: null,
      card: null,           // the drawer's secret card for this round
      bet: null,            // { side:'big'|'small', amount, raisedTo }
      last: null,           // result of the last finished round
      history: [],
    };
    return s;
  }

  const predictorOf = (s) => 1 - s.drawer;

  function maxBet(s) {
    const p = predictorOf(s);
    return Math.max(0, Math.min(s.cfg.maxBet, s.chips[p], s.chips[s.drawer]));
  }
  function raiseTarget(s) {
    if (!s.bet) return 0;
    return Math.min(s.bet.amount * 2, s.chips[predictorOf(s)], s.chips[s.drawer]);
  }
  const canRaise = (s) => s.phase === 'respond' && raiseTarget(s) > s.bet.amount;

  function isOver(s) {
    return s.phase === 'over';
  }

  /** Starts the next round (or ends the game). Returns false if the game is over. */
  function startRound(s) {
    if (s.phase !== 'idle' && s.phase !== 'reveal') throw new Error('startRound in phase ' + s.phase);
    if (s.round > 0) s.drawer = 1 - s.drawer;
    if (s.round >= s.cfg.rounds || s.chips[0] <= 0 || s.chips[1] <= 0) { s.phase = 'over'; return false; }
    s.round++;
    s.dealerCard = s.dealerDeck.pop();
    s.dealerSeen.push(s.dealerCard);
    s.card = s.decks[s.drawer].pop();
    s.bet = null;
    s.phase = 'bet';
    return true;
  }

  function placeBet(s, side, amount) {
    if (s.phase !== 'bet') throw new Error('placeBet in phase ' + s.phase);
    if (side !== 'big' && side !== 'small') throw new Error('bad side ' + side);
    amount = Math.floor(amount);
    if (!(amount >= 1 && amount <= maxBet(s))) throw new Error('bad bet ' + amount);
    s.bet = { side, amount, raisedTo: 0 };
    s.phase = 'respond';
  }

  /** Drawer: raise=true doubles the stake (if possible), false accepts and reveals. */
  function respond(s, raise) {
    if (s.phase !== 'respond') throw new Error('respond in phase ' + s.phase);
    if (raise) {
      if (!canRaise(s)) throw new Error('cannot raise');
      s.bet.raisedTo = raiseTarget(s);
      s.phase = 'call';
      return null;
    }
    return resolve(s, false);
  }

  /** Predictor after a raise: call=true plays for the raised stake, false folds (loses the original bet). */
  function answerRaise(s, call) {
    if (s.phase !== 'call') throw new Error('answerRaise in phase ' + s.phase);
    return resolve(s, !call);
  }

  function outcomeOf(card, dealer) {
    return card > dealer ? 'big' : card < dealer ? 'small' : 'same';
  }

  function resolve(s, folded) {
    const p = predictorOf(s), d = s.drawer;
    const stake = s.bet.raisedTo || s.bet.amount;
    const outcome = outcomeOf(s.card, s.dealerCard);
    let winner = null, amount = 0;
    if (folded) {
      winner = d; amount = s.bet.amount;
      s.hiddenOut[d]++;
    } else {
      s.shown[d].push(s.card);
      if (outcome === 'same') { winner = null; amount = 0; }
      else if (outcome === s.bet.side) { winner = p; amount = stake; s.correct[p]++; }
      else { winner = d; amount = stake; }
    }
    if (winner != null) { s.chips[winner] += amount; s.chips[1 - winner] -= amount; }
    const res = {
      round: s.round, drawer: d, predictor: p, dealerCard: s.dealerCard,
      card: folded ? null : s.card, side: s.bet.side, bet: s.bet.amount, raisedTo: s.bet.raisedTo,
      folded, outcome: folded ? null : outcome, winner, amount, chips: s.chips.slice(),
    };
    s.last = res;
    s.history.push(res);
    s.card = null;
    s.phase = 'reveal';
    return res;
  }

  /** Final standing: { winner: 0|1|null, reason } */
  function result(s) {
    const c = s.chips;
    if (c[0] !== c[1]) return { winner: c[0] > c[1] ? 0 : 1, reason: 'chips' };
    if (s.correct[0] !== s.correct[1]) return { winner: s.correct[0] > s.correct[1] ? 0 : 1, reason: 'correct' };
    return { winner: null, reason: 'draw' };
  }

  /**
   * Public knowledge about player i's undrawn/hidden cards: every card of 1..10
   * except the ones shown face up. (Folded cards stay unknown.)
   */
  function unknownPool(s, i) {
    return deck10().filter((v) => s.shown[i].indexOf(v) < 0);
  }

  /** Public odds for the current round, from the predictor's point of view. */
  function odds(s) {
    const pool = unknownPool(s, s.drawer);
    // the current card is one of the pool; hidden discards are also somewhere in it
    let big = 0, small = 0, same = 0;
    pool.forEach((v) => { if (v > s.dealerCard) big++; else if (v < s.dealerCard) small++; else same++; });
    const n = pool.length || 1;
    return { big: big / n, small: small / n, same: same / n, pool };
  }

  // ---------------- Bots ----------------
  /** A bot's opponent model: tracks how often that opponent's raises were bluffs. */
  function newModel() { return { raises: 0, bluffs: 0, faced: 0, folds: 0 }; }

  /** Update model after a round where `opponent` was the drawer. */
  function observe(model, res, opponent) {
    if (!model || !res.raisedTo) return;
    if (res.predictor === opponent) { model.faced++; if (res.folded) model.folds++; return; }
    if (res.drawer !== opponent) return;
    if (res.folded) return; // unknown whether it was a bluff
    model.raises++;
    if (res.outcome === res.side) model.bluffs++;
  }

  function bluffRate(model) {
    // prior: 1 bluff in 4 raises
    const r = model ? model.raises : 0, b = model ? model.bluffs : 0;
    return (b + 1) / (r + 4);
  }

  function foldRate(model) {
    // prior: folds 1 time in 3
    const f = model ? model.faced : 0, k = model ? model.folds : 0;
    return (k + 1) / (f + 3);
  }

  /** Predictor bot: returns { side, amount }. */
  function botBet(s, rng) {
    rng = rng || s.rng;
    const o = odds(s);
    let side = o.big > o.small ? 'big' : o.small > o.big ? 'small' : (rng() < 0.5 ? 'big' : 'small');
    const pWin = side === 'big' ? o.big : o.small;
    const pLose = side === 'big' ? o.small : o.big;
    const edge = pWin - pLose; // 0..1
    let amt = edge > 0.55 ? 5 : edge > 0.3 ? 4 : edge > 0.15 ? 3 : edge > 0.05 ? 2 : 1;
    if (rng() < 0.25) amt += rng() < 0.5 ? -1 : 1; // a little unpredictability
    const me = predictorOf(s), opp = s.drawer;
    // protect a lead late in the game, push when behind
    const left = s.cfg.rounds - s.round;
    if (s.chips[me] > s.chips[opp] + 6 && left <= 3) amt = Math.min(amt, 2);
    if (s.chips[me] < s.chips[opp] - 4 && left <= 3 && edge > 0.2) amt += 1;
    amt = Math.max(1, Math.min(maxBet(s), amt));
    return { side, amount: amt };
  }

  /** Drawer bot: returns true to raise. Uses its own (secret) card. */
  function botRespond(s, model, rng) {
    rng = rng || s.rng;
    if (!canRaise(s)) return false;
    const outcome = outcomeOf(s.card, s.dealerCard);
    const fr = foldRate(model);
    if (outcome === 'same') return rng() < fr;            // nobody wins on a tie; a raise may scare a fold
    if (outcome !== s.bet.side) return rng() < 0.95;      // predictor is wrong: raise for value
    // predictor is right: occasional bluff, more when the public odds look shaky for them
    const o = odds(s);
    const pRight = s.bet.side === 'big' ? o.big : o.small;
    // a bluff wins b on a fold but loses 2b-b more on a call: worth it only vs. players who fold
    const base = pRight > 0.8 ? 0.15 : pRight > 0.6 ? 0.35 : 0.5;
    const bluff = base * Math.min(1, fr * 1.6) * (fr > 0.3 ? 1 : 0.4);
    return rng() < bluff;
  }

  /** Predictor bot facing a raise: returns true to call. */
  function botCall(s, model, rng) {
    rng = rng || s.rng;
    const o = odds(s);
    const pRight = s.bet.side === 'big' ? o.big : o.small;
    const pWrong = s.bet.side === 'big' ? o.small : o.big;
    const pSame = o.same;
    const bluff = bluffRate(model);
    const valueRaise = 0.95, sameRaise = 0.35;
    // posterior given that a raise happened
    const wR = pRight * bluff, wW = pWrong * valueRaise, wS = pSame * sameRaise;
    const tot = wR + wW + wS || 1;
    const q = wR / tot, l = wW / tot;
    const R = s.bet.raisedTo, b = s.bet.amount;
    const evCall = R * (q - l);
    const evFold = -b;
    // small noise so the bot isn't perfectly exploitable
    return evCall + (rng() - 0.5) * 0.6 > evFold;
  }

  const API = {
    DEFAULTS, createGame, startRound, placeBet, respond, answerRaise, result, isOver,
    predictorOf, maxBet, raiseTarget, canRaise, unknownPool, odds, outcomeOf,
    newModel, observe, bluffRate, foldRate, botBet, botRespond, botCall, shuffle,
  };
  if (typeof window !== 'undefined') window.BigSmallEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
