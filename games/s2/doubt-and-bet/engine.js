/*
 * Doubt and Bet — pure game logic + bot AI (no DOM).
 * Works in the browser (window.DoubtBetEngine) and in Node (module.exports).
 */
(function () {
  'use strict';

  const COLORS = ['red', 'yellow', 'green', 'blue', 'purple'];
  const RAINBOW = 'rainbow';
  const PER_COLOR = 7;
  const RAINBOWS = 5;
  const START_PIECES = 8;
  const START_SLOTS = 5;
  const MAX_RAISES = 4;
  const SURVIVORS = 3;

  function fullDeck() {
    const d = [];
    COLORS.forEach((c) => { for (let i = 0; i < PER_COLOR; i++) d.push(c); });
    for (let i = 0; i < RAINBOWS; i++) d.push(RAINBOW);
    return d;
  }
  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  const wealth = (p) => p.pieces + p.slots;
  const matches = (card, color) => card === color || card === RAINBOW;

  function newGame(names, opts) {
    opts = opts || {};
    const players = names.map((name, i) => ({
      id: i, name, human: i === 0 && !opts.allBots,
      pieces: START_PIECES, slots: START_SLOTS, alive: true, cards: [], outRound: 0,
      style: { bluff: 0.08 + 0.12 * ((i * 37) % 10) / 10, bold: 0.45 + 0.2 * ((i * 53) % 10) / 10 },
    }));
    return { players, round: 1, opener: 0, over: false, eliminated: [] };
  }

  function alivePlayers(s) { return s.players.filter((p) => p.alive); }
  function nextAlive(s, i) {
    const n = s.players.length;
    for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (s.players[j].alive) return j; }
    return -1;
  }

  function deal(s, rng) {
    const deck = shuffle(fullDeck(), rng);
    let k = 0;
    s.players.forEach((p) => { p.cards = p.alive ? deck.slice(k, k += p.slots) : []; });
  }
  function totalCards(s) { return s.players.reduce((t, p) => t + p.cards.length, 0); }
  function maxQty(s) { return Math.max(1, totalCards(s)); }
  function countColor(s, color) {
    return s.players.reduce((t, p) => t + p.cards.filter((c) => matches(c, color)).length, 0);
  }
  /** Counts of each colour (rainbow included) the viewer can see, i.e. everybody's cards except their own. */
  function visibleCounts(s, viewer) {
    const out = {};
    COLORS.forEach((c) => { out[c] = 0; });
    s.players.forEach((p, i) => {
      if (i === viewer) return;
      p.cards.forEach((card) => COLORS.forEach((c) => { if (matches(card, c)) out[c]++; }));
    });
    return out;
  }

  // ----- probability -----
  function comb(n, k) {
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    let r = 1;
    for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
    return r;
  }
  /** P(X >= k) for hypergeometric: n draws from N with m successes. */
  function hyperAtLeast(N, m, n, k) {
    if (k <= 0) return 1;
    if (k > n) return 0;
    const tot = comb(N, n);
    let p = 0;
    for (let x = k; x <= Math.min(n, m); x++) p += comb(m, x) * comb(N - m, n - x) / tot;
    return Math.min(1, p);
  }
  /** Probability (from viewer's point of view) that at least qty cards match color. */
  function probTrue(s, viewer, color, qty) {
    const vis = visibleCounts(s, viewer);
    const own = s.players[viewer].cards.length;
    // unseen pool = whole deck minus cards visible to viewer
    let N = PER_COLOR * COLORS.length + RAINBOWS;
    let m = PER_COLOR + RAINBOWS;
    s.players.forEach((p, i) => {
      if (i === viewer) return;
      N -= p.cards.length;
      m -= p.cards.filter((c) => matches(c, color)).length;
    });
    return hyperAtLeast(N, m, own, qty - vis[color]);
  }

  // ----- money -----
  /** Remove amt of wealth from a player: pieces first, then slot chips. Returns {pieces, slots} paid. */
  function payOut(p, amt) {
    const fromPieces = Math.min(p.pieces, amt);
    p.pieces -= fromPieces;
    const fromSlots = Math.min(p.slots, amt - fromPieces);
    p.slots -= fromSlots;
    return { pieces: fromPieces, slots: fromSlots };
  }
  function transfer(s, from, to, amt) {
    const paid = payOut(s.players[from], amt);
    s.players[to].pieces += paid.pieces + paid.slots;
    return paid;
  }
  /** Mark newly broke players as eliminated. Returns list of their indices. */
  function checkEliminations(s) {
    const out = [];
    s.players.forEach((p, i) => {
      if (p.alive && wealth(p) <= 0) { p.alive = false; p.outRound = s.round; p.cards = []; s.eliminated.push(i); out.push(i); }
    });
    return out;
  }
  function taxDue(round) { return round >= 30 || (round >= 15 && round % 5 === 0); }
  function applyTax(s) {
    if (!taxDue(s.round)) return null;
    alivePlayers(s).forEach((p) => payOut(p, 1));
    return checkEliminations(s);
  }
  function isOver(s) {
    if (alivePlayers(s).length <= SURVIVORS) return true;
    const hum = s.players.find((p) => p.human);
    return !!(hum && !hum.alive);
  }
  /** Standings: alive by wealth desc, then eliminated latest-first. */
  function standings(s) {
    const alive = alivePlayers(s).slice().sort((a, b) => wealth(b) - wealth(a) || b.pieces - a.pieces);
    const dead = s.players.filter((p) => !p.alive).sort((a, b) => b.outRound - a.outRound);
    return alive.concat(dead);
  }

  // ----- bidding -----
  function legalBid(s, cur, bid, bettor) {
    if (!bid || COLORS.indexOf(bid.color) < 0) return false;
    if (!Number.isInteger(bid.qty) || bid.qty < 1 || bid.qty > maxQty(s)) return false;
    if (cur && bid.qty <= cur.qty) return false;
    const w = wealth(s.players[bettor]);
    return Number.isInteger(bid.stake) && bid.stake >= 1 && bid.stake <= w;
  }
  function mustDoubt(s, cur) { return !!cur && cur.qty >= maxQty(s); }

  /** Bot: choose a stake for its own prediction given confidence p. */
  function botStake(s, i, p, rng) {
    const w = wealth(s.players[i]);
    let st = 1;
    if (p > 0.8) st = 3; else if (p > 0.65) st = 2;
    if (rng() < s.players[i].style.bluff) st += 1;
    return Math.max(1, Math.min(w, st));
  }
  /** Bot: best (highest-probability) bid with qty exactly `qty`. */
  function bestColorAt(s, i, qty) {
    let best = null;
    COLORS.forEach((c) => {
      const p = probTrue(s, i, c, qty);
      if (!best || p > best.p) best = { color: c, qty, p };
    });
    return best;
  }
  /** Bot: decide on its prediction turn. cur = current prediction or null. */
  function botBidTurn(s, i, cur, rng) {
    const me = s.players[i];
    if (!cur) {
      // Opening bid: highest qty that the bot thinks is still likely (>= bold threshold).
      let pick = bestColorAt(s, i, 1);
      for (let q = 2; q <= maxQty(s); q++) {
        const b = bestColorAt(s, i, q);
        if (b.p >= me.style.bold + 0.15) pick = b; else break;
      }
      // Occasionally open a bit lower to fish for overbids.
      if (pick.qty > 2 && rng() < 0.3) pick = bestColorAt(s, i, pick.qty - 1);
      return { type: 'bid', color: pick.color, qty: pick.qty, stake: botStake(s, i, pick.p, rng) };
    }
    const pCur = probTrue(s, i, cur.color, cur.qty);
    if (mustDoubt(s, cur)) return { type: 'doubt', p: pCur };
    const next = bestColorAt(s, i, cur.qty + 1);
    const doubtEdge = (1 - pCur) - next.p;
    const jitter = (rng() - 0.5) * 0.2;
    if ((1 - pCur) > 0.55 && doubtEdge + jitter > 0.05) return { type: 'doubt', p: pCur };
    if (next.p < 0.3 && (1 - pCur) > 0.4) return { type: 'doubt', p: pCur };
    // Bluff: sometimes push a weaker colour to mislead.
    let bid = next;
    if (rng() < me.style.bluff) {
      const alt = COLORS[Math.floor(rng() * COLORS.length)];
      const pa = probTrue(s, i, alt, cur.qty + 1);
      if (pa > 0.3) bid = { color: alt, qty: cur.qty + 1, p: pa };
    }
    return { type: 'bid', color: bid.color, qty: bid.qty, stake: botStake(s, i, bid.p, rng) };
  }

  // ----- duel -----
  function startDuel(s, bettor, challenger, pred) {
    const cap = Math.min(wealth(s.players[bettor]), wealth(s.players[challenger]));
    const stake = Math.max(1, Math.min(pred.stake, cap));
    const bet = {}; bet[bettor] = stake; bet[challenger] = 0;
    return { bettor, challenger, color: pred.color, qty: pred.qty, bet, cap, toAct: challenger, raises: 0, done: false, first: true };
  }
  function duelOpp(d, who) { return who === d.bettor ? d.challenger : d.bettor; }
  /** Legal actions for the player to act: {call, fold, raiseMin, raiseMax} (raiseMin > raiseMax means no raise). */
  function duelOptions(d) {
    const me = d.toAct, opp = duelOpp(d, me);
    const need = d.bet[opp];
    return {
      call: need,
      fold: !d.first,
      raiseMin: need + 1,
      raiseMax: d.raises < MAX_RAISES ? d.cap : need, // when no raises remain, raiseMax < raiseMin
    };
  }
  /** Apply action {type:'call'|'raise'|'fold', to}. Returns result object when duel ends, else null. */
  function duelAct(s, d, act) {
    const me = d.toAct, opp = duelOpp(d, me);
    const o = duelOptions(d);
    if (act.type === 'fold') {
      if (!o.fold) throw new Error('cannot fold now');
      d.done = true;
      const amt = d.bet[me];
      const paid = transfer(s, me, opp, amt);
      return { kind: 'fold', winner: opp, loser: me, amount: amt, paid };
    }
    if (act.type === 'raise') {
      if (!(act.to >= o.raiseMin && act.to <= o.raiseMax)) throw new Error('illegal raise ' + act.to);
      d.bet[me] = act.to; d.raises++; d.first = false; d.toAct = opp;
      return null;
    }
    if (act.type !== 'call') throw new Error('bad action');
    d.bet[me] = o.call; d.first = false; d.done = true;
    const actual = countColor(s, d.color);
    const correct = actual >= d.qty;
    const winner = correct ? d.bettor : d.challenger;
    const loser = duelOpp(d, winner);
    const amt = d.bet[loser];
    const paid = transfer(s, loser, winner, amt);
    return { kind: 'showdown', actual, correct, winner, loser, amount: amt, paid };
  }
  /** Bot duel decision. */
  function botDuel(s, d, rng) {
    const i = d.toAct, me = s.players[i];
    const o = duelOptions(d);
    const pTrue = probTrue(s, i, d.color, d.qty);
    const pWin = i === d.bettor ? pTrue : 1 - pTrue;
    const canRaise = o.raiseMin <= o.raiseMax;
    const r = rng();
    if (canRaise && (pWin > 0.78 || (pWin > 0.6 && r < me.style.bold - 0.2) || r < me.style.bluff * 0.5)) {
      const step = pWin > 0.9 ? 3 : pWin > 0.75 ? 2 : 1;
      return { type: 'raise', to: Math.min(o.raiseMax, o.raiseMin - 1 + step) };
    }
    // Fold when odds are poor relative to the price (pot odds: pay need to save bet).
    if (o.fold) {
      const need = o.call, already = d.bet[i];
      const extra = need - already;
      // EV(call) = pWin*need - (1-pWin)*need ; EV(fold) = -already
      const evCall = pWin * need - (1 - pWin) * need;
      if (evCall < -already && !(r < me.style.bluff * 0.3)) return { type: 'fold' };
      if (extra > 0 && pWin < 0.25) return { type: 'fold' };
    }
    return { type: 'call' };
  }

  function endRound(s) {
    // returns tax eliminations (or null if no tax)
    const taxOut = applyTax(s);
    s.round++;
    if (isOver(s)) s.over = true;
    return taxOut;
  }

  const API = {
    COLORS, RAINBOW, START_PIECES, START_SLOTS, MAX_RAISES, SURVIVORS, PER_COLOR, RAINBOWS,
    fullDeck, newGame, alivePlayers, nextAlive, deal, totalCards, maxQty, countColor, visibleCounts,
    probTrue, hyperAtLeast, wealth, payOut, transfer, checkEliminations, taxDue, applyTax, isOver, standings,
    legalBid, mustDoubt, botBidTurn, startDuel, duelOptions, duelAct, botDuel, endRound, matches,
  };
  if (typeof window !== 'undefined') window.DoubtBetEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
