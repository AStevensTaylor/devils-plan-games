/* Gem Black Market — pure engine (no DOM). Usable in the browser (window.GemMarketEngine) and Node (require). */
(function () {
  'use strict';

  const NUM_PLAYERS = 8;
  const BUYER = [8, 9, 10]; // locations of the 3 buyer slots
  const TRASH = 11;
  const NUM_LOCS = 12;
  const HANDS = 3;
  const PASSES = 2;
  const START_POINTS = 10;
  const BOMB_TAKE_PENALTY = 2;

  // 12 cards: 8 player hands + 3 buyer + 1 trash.
  const DECK = [
    { kind: 'diamond', value: 5 }, { kind: 'diamond', value: 5 },
    { kind: 'gold', value: 4 }, { kind: 'gold', value: 4 },
    { kind: 'silver', value: 3 }, { kind: 'silver', value: 3 }, { kind: 'silver', value: 3 },
    { kind: 'copper', value: 2 }, { kind: 'copper', value: 2 }, { kind: 'copper', value: 2 },
    { kind: 'bomb', value: -4 }, { kind: 'bomb', value: -6 },
  ].map((c, i) => Object.assign({ id: i }, c));

  const GEMS = ['diamond', 'gold', 'silver', 'copper'];

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  function isBuyer(loc) { return loc >= 8 && loc <= 10; }

  /**
   * newGame({ names: [8 names], humanIndex, rng }) — players are already in seat (play) order.
   * Buddies: random disjoint pairs.
   */
  function newGame(opts) {
    const rng = opts.rng || Math.random;
    const names = opts.names;
    if (!names || names.length !== NUM_PLAYERS) throw new Error('need 8 names');
    const order = shuffle([0, 1, 2, 3, 4, 5, 6, 7], rng);
    const buddy = new Array(NUM_PLAYERS);
    for (let i = 0; i < NUM_PLAYERS; i += 2) { buddy[order[i]] = order[i + 1]; buddy[order[i + 1]] = order[i]; }
    const g = {
      rng,
      players: names.map((n, i) => ({ name: n, buddy: buddy[i], total: START_POINTS, human: i === opts.humanIndex })),
      humanIndex: opts.humanIndex == null ? -1 : opts.humanIndex,
      hand: 0, // 1-based once started
      starter: Math.floor(rng() * NUM_PLAYERS),
      history: [],
      over: false,
      handState: null,
    };
    return g;
  }

  function startHand(g) {
    g.hand++;
    const deal = shuffle(DECK.map((c) => c.id), g.rng);
    const at = deal.slice(); // at[loc] = card id
    const seen = [];
    for (let p = 0; p < NUM_PLAYERS; p++) {
      const s = new Set();
      s.add(at[p]);
      s.add(at[g.players[p].buddy]); // house rule: buddies peek at each other's deal
      seen.push(s);
    }
    const queue = [];
    for (let pass = 0; pass < PASSES; pass++) for (let k = 0; k < NUM_PLAYERS; k++) queue.push((g.starter + k) % NUM_PLAYERS);
    g.handState = { at, seen, bombFlag: new Set(), queue, turn: 0, penalty: new Array(NUM_PLAYERS).fill(0), events: [], done: false };
    beginTurn(g);
    return g.handState;
  }

  function beginTurn(g) {
    const hs = g.handState;
    if (hs.turn >= hs.queue.length) { hs.done = true; return; }
    const p = hs.queue[hs.turn];
    hs.seen[p].add(hs.at[p]); // look at your current card
  }

  function currentPlayer(g) { const hs = g.handState; return hs && !hs.done ? hs.queue[hs.turn] : -1; }
  function passNumber(g) { const hs = g.handState; return Math.min(PASSES, Math.floor(hs.turn / NUM_PLAYERS) + 1); }

  function legalActions(g) {
    const p = currentPlayer(g);
    if (p < 0) return [];
    const acts = [{ type: 'keep' }];
    for (let loc = 0; loc < NUM_LOCS; loc++) if (loc !== p) acts.push({ type: 'swap', loc });
    return acts;
  }

  function applyAction(g, act) {
    const hs = g.handState;
    const p = currentPlayer(g);
    if (p < 0) throw new Error('hand is over');
    const ev = { actor: p, type: act.type, loc: act.loc, penalty: 0, pass: passNumber(g) };
    if (act.type === 'swap') {
      const loc = act.loc;
      if (!(Number.isInteger(loc) && loc >= 0 && loc < NUM_LOCS && loc !== p)) throw new Error('illegal swap ' + loc);
      const mine = hs.at[p], theirs = hs.at[loc];
      hs.at[p] = theirs; hs.at[loc] = mine;
      hs.seen[p].add(theirs);
      if (loc < NUM_PLAYERS && DECK[theirs].kind === 'bomb') {
        hs.penalty[p] += BOMB_TAKE_PENALTY;
        hs.bombFlag.add(theirs); // the penalty is announced, so everyone learns this card is a bomb
        ev.penalty = BOMB_TAKE_PENALTY;
      }
    } else if (act.type !== 'keep') throw new Error('bad action');
    hs.events.push(ev);
    hs.turn++;
    beginTurn(g);
    return ev;
  }

  function buyerCounts(at) {
    const c = { diamond: 0, gold: 0, silver: 0, copper: 0, bomb: 0 };
    for (const l of BUYER) c[DECK[at[l]].kind]++;
    return c;
  }

  function cardPoints(cardId, counts) {
    const c = DECK[cardId];
    if (c.kind === 'bomb') return c.value;
    return c.value * counts[c.kind];
  }

  /** Score the finished hand: applies totals, picks next starter. Returns a breakdown. */
  function scoreHand(g) {
    const hs = g.handState;
    if (!hs.done) throw new Error('hand not done');
    const counts = buyerCounts(hs.at);
    const rows = [];
    let nextStarter = (g.starter + 1) % NUM_PLAYERS;
    for (let p = 0; p < NUM_PLAYERS; p++) {
      const card = hs.at[p];
      const pts = cardPoints(card, counts);
      const delta = pts - hs.penalty[p];
      g.players[p].total += delta;
      rows.push({ p, card, cardPoints: pts, penalty: hs.penalty[p], delta, total: g.players[p].total });
      if (DECK[card].kind === 'bomb' && DECK[card].value === -6) nextStarter = p;
    }
    const res = { hand: g.hand, rows, counts, buyer: BUYER.map((l) => hs.at[l]), trash: hs.at[TRASH], nextStarter };
    g.history.push(res);
    g.starter = nextStarter;
    if (g.hand >= HANDS) g.over = true;
    return res;
  }

  /** Final standings by buddy pair. Totals below 0 count as 0 in the product. */
  function standings(g) {
    const pairs = [];
    const done = new Set();
    for (let p = 0; p < NUM_PLAYERS; p++) {
      if (done.has(p)) continue;
      const b = g.players[p].buddy;
      done.add(p); done.add(b);
      const a = g.players[p].total, c = g.players[b].total;
      pairs.push({ members: [p, b], totals: [a, c], product: Math.max(0, a) * Math.max(0, c) });
    }
    pairs.sort((x, y) => y.product - x.product);
    // competition ranking (ties share a rank)
    pairs.forEach((pr, i) => { pr.rank = i > 0 && pr.product === pairs[i - 1].product ? pairs[i - 1].rank : i + 1; });
    return pairs;
  }

  // ---------------- Bot AI ----------------
  // Monte Carlo over the bot's beliefs: sample hidden card identities consistent with what it has seen
  // and the publicly flagged bombs, then evaluate each action on the same sampled worlds.

  function sampleWorld(hs, p, rng) {
    const seen = hs.seen[p];
    const at = hs.at.slice();
    const unknownLocs = [], flaggedLocs = [];
    const pool = [];
    for (let loc = 0; loc < NUM_LOCS; loc++) {
      const id = hs.at[loc];
      if (seen.has(id)) continue;
      if (hs.bombFlag.has(id)) flaggedLocs.push(loc); else unknownLocs.push(loc);
      pool.push(id);
    }
    // Bombs first for flagged locations.
    const bombs = shuffle(pool.filter((id) => DECK[id].kind === 'bomb'), rng);
    const used = new Set();
    for (const loc of flaggedLocs) { const id = bombs.pop(); at[loc] = id; used.add(id); }
    const rest = shuffle(pool.filter((id) => !used.has(id)), rng);
    unknownLocs.forEach((loc, i) => { at[loc] = rest[i]; });
    return at;
  }

  function utilityOf(at, p, buddy, extraPenalty) {
    const counts = buyerCounts(at);
    return cardPoints(at[p], counts) - extraPenalty + 0.8 * cardPoints(at[buddy], counts);
  }

  /** Returns { type, loc } for player p (must be current player). level: 'normal' (default) or 'easy'. */
  function botChoose(g, opts) {
    opts = opts || {};
    const rng = opts.rng || g.rng;
    const samples = opts.samples || 60;
    const hs = g.handState;
    const p = currentPlayer(g);
    const buddy = g.players[p].buddy;
    const acts = legalActions(g);
    const scores = new Array(acts.length).fill(0);
    for (let s = 0; s < samples; s++) {
      const world = sampleWorld(hs, p, rng);
      acts.forEach((a, i) => {
        if (a.type === 'keep') { scores[i] += utilityOf(world, p, buddy, 0); return; }
        const w = world.slice();
        const mine = w[p]; w[p] = w[a.loc]; w[a.loc] = mine;
        const pen = a.loc < NUM_PLAYERS && DECK[w[p]].kind === 'bomb' ? BOMB_TAKE_PENALTY : 0;
        scores[i] += utilityOf(w, p, buddy, pen);
      });
    }
    // Heuristics on top of the myopic EV.
    const myCard = hs.at[p];
    const myKnownGood = DECK[myCard].kind !== 'bomb';
    const isLastTurn = !hs.queue.slice(hs.turn + 1).includes(p);
    let best = 0, bestVal = -Infinity;
    acts.forEach((a, i) => {
      let v = scores[i] / samples;
      if (a.type === 'keep') v += 0.35; // inertia: swapping blind has hidden costs
      if (a.type === 'swap' && a.loc === buddy && !isLastTurn && myKnownGood) v -= 0.2;
      if (a.type === 'swap' && a.loc < NUM_PLAYERS && a.loc !== buddy) v += 0.05; // mild preference to raid rivals over buddy
      v += (rng() - 0.5) * (opts.noise == null ? 0.5 : opts.noise);
      if (v > bestVal) { bestVal = v; best = i; }
    });
    return acts[best];
  }

  function locLabel(loc, names) {
    if (loc < NUM_PLAYERS) return names ? names[loc] : 'Player ' + (loc + 1);
    if (isBuyer(loc)) return 'Buyer card ' + (loc - 7);
    return 'the Trash';
  }

  const api = {
    NUM_PLAYERS, BUYER, TRASH, NUM_LOCS, HANDS, PASSES, START_POINTS, BOMB_TAKE_PENALTY, DECK, GEMS,
    newGame, startHand, currentPlayer, passNumber, legalActions, applyAction, scoreHand, standings,
    buyerCounts, cardPoints, botChoose, isBuyer, locLabel, sampleWorld,
  };
  if (typeof window !== 'undefined') window.GemMarketEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
