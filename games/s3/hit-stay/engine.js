/* Hit, Stay — pure game logic + bot AI (no DOM). */
(function () {
  'use strict';

  // Deck composition: more low cards, fewer high cards. 39 cards total.
  const DECK_COUNTS = { '-1': 4, 1: 8, 2: 7, 3: 6, 4: 5, 5: 4, 6: 3, 7: 2 };
  const DIE = [5, 6, 7, 8, 9, 10, 11, 12];
  const START_CHIPS = 40;
  const MAX_HANDS = 12;
  const MAX_CARDS = 7;      // a hand may hold at most 7 cards (3 dealt + 4 hits)
  const MAX_RAISES = 3;     // bets + raises allowed per betting round
  const HIT_POLICY_GAP = 3; // simulated players keep hitting while target - total >= this

  function fullDeck() {
    const d = [];
    for (const k of Object.keys(DECK_COUNTS)) for (let i = 0; i < DECK_COUNTS[k]; i++) d.push(Number(k));
    return d;
  }

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  const anteFor = (handNo) => 1 + Math.floor((handNo - 1) / 4); // 1,1,1,1,2,2,2,2,3,3,3,3

  function createGame(names, opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const players = names.map((name, i) => ({
      name, seat: i, human: i === 0 && !opts.allBots,
      chips: opts.chips || START_CHIPS, out: false, outHand: 0,
      aggr: 0.8 + rng() * 0.45, bluff: 0.04 + rng() * 0.08,
    }));
    return {
      rng, players, handNo: 0, maxHands: opts.maxHands || MAX_HANDS,
      dealer: Math.floor(rng() * names.length), over: false, h: null,
      totalChips: players.reduce((s, p) => s + p.chips, 0),
    };
  }

  const alive = (g) => g.players.filter((p) => !p.out);
  const sum = (cards) => cards.reduce((s, c) => s + c.v, 0);

  function nextAliveSeat(g, from) {
    const n = g.players.length;
    for (let k = 1; k <= n; k++) { const s = (from + k) % n; if (!g.players[s].out) return s; }
    return from;
  }

  /** Start a new hand: move button, roll target, post antes, deal 3 cards. */
  function startHand(g) {
    g.handNo++;
    if (g.handNo > 1) g.dealer = nextAliveSeat(g, g.dealer);
    else if (g.players[g.dealer].out) g.dealer = nextAliveSeat(g, g.dealer);
    const ante = anteFor(g.handNo);
    const deck = shuffle(fullDeck(), g.rng);
    const target = DIE[Math.floor(g.rng() * DIE.length)];
    const ps = g.players.map((p) => ({
      seat: p.seat, inHand: !p.out, folded: p.out, stayed: p.out, allIn: false,
      cards: [], committed: 0, bet: 0, acted: false, revealed: -1,
    }));
    g.h = { target, ante, deck, ps, phase: 'reveal', currentBet: 0, raises: 0, minRaise: 1, bettingRound: 0, winners: null };
    for (const hp of ps) {
      if (!hp.inHand) continue;
      const p = g.players[hp.seat];
      const a = Math.min(ante, p.chips);
      p.chips -= a; hp.committed += a;
      if (p.chips === 0) hp.allIn = true;
    }
    for (let r = 0; r < 3; r++) for (const hp of ps) if (hp.inHand) hp.cards.push({ v: deck.pop(), up: false });
    return g.h;
  }

  const pot = (g) => g.h.ps.reduce((s, hp) => s + hp.committed, 0);

  function reveal(g, seat, idx) {
    const hp = g.h.ps[seat];
    if (!hp.inHand || hp.revealed >= 0) throw new Error('bad reveal');
    if (!(idx >= 0 && idx < 3)) throw new Error('bad reveal idx');
    hp.revealed = idx; hp.cards[idx].up = true;
  }

  /** Bot chooses which card to show: usually a middling card, sometimes a decoy. */
  function botRevealChoice(g, seat) {
    const cards = g.h.ps[seat].cards;
    const p = g.players[seat];
    if (g.rng() < p.bluff * 3) return Math.floor(g.rng() * 3);
    // Reveal the card closest to the deck average (~2.6): gives away the least information.
    let best = 0, bd = Infinity;
    cards.forEach((c, i) => { const d = Math.abs(c.v - 2.6) + g.rng() * 0.5; if (d < bd) { bd = d; best = i; } });
    return best;
  }

  // ---------- Betting ----------
  function contenders(g) { return g.h.ps.filter((hp) => hp.inHand && !hp.folded); }
  function canAct(hp) { return hp.inHand && !hp.folded && !hp.allIn; }

  function beginBetting(g) {
    const h = g.h;
    h.bettingRound++;
    h.phase = 'bet' + h.bettingRound;
    h.currentBet = 0; h.raises = 0; h.minRaise = Math.max(1, h.ante);
    for (const hp of h.ps) { hp.bet = 0; hp.acted = false; }
    h.turn = g.dealer; // nextToAct moves to the left of the dealer
  }

  /** Returns the seat whose turn it is to bet, or -1 if the betting round is over. */
  function nextToAct(g) {
    const h = g.h;
    if (contenders(g).length <= 1) return -1;
    const actors = h.ps.filter(canAct);
    if (actors.length === 0) return -1;
    if (actors.length === 1 && actors[0].bet >= h.currentBet) return -1; // nobody left to bet against
    const n = h.ps.length;
    for (let k = 1; k <= n; k++) {
      const s = (h.turn + k) % n; const hp = h.ps[s];
      if (!canAct(hp)) continue;
      if (!hp.acted || hp.bet < h.currentBet) return s;
    }
    return -1;
  }

  function legal(g, seat) {
    const h = g.h, hp = h.ps[seat], chips = g.players[seat].chips;
    const toCall = Math.min(h.currentBet - hp.bet, chips);
    // Max total this round: own stack, but never more than the deepest opponent can match.
    let deepest = 0;
    for (const o of h.ps) if (o !== hp && o.inHand && !o.folded) deepest = Math.max(deepest, o.bet + (o.allIn ? 0 : g.players[o.seat].chips));
    const maxTo = Math.min(hp.bet + chips, deepest);
    const minTo = h.currentBet + h.minRaise;
    const canRaise = h.raises < MAX_RAISES && maxTo > h.currentBet && chips > toCall;
    return {
      toCall, canCheck: toCall === 0, canRaise,
      minTo: Math.min(minTo, maxTo), maxTo, currentBet: h.currentBet, bet: hp.bet, chips,
    };
  }

  function put(g, seat, amt) {
    const hp = g.h.ps[seat], p = g.players[seat];
    if (amt < 0 || amt > p.chips) throw new Error('bad amount');
    p.chips -= amt; hp.bet += amt; hp.committed += amt;
    if (p.chips === 0) hp.allIn = true;
  }

  /** action: {type:'fold'|'check'|'call'|'raise', to?} -> normalized action actually taken */
  function act(g, seat, action) {
    const h = g.h, hp = h.ps[seat];
    if (nextToAct(g) !== seat) throw new Error('not your turn: ' + seat);
    const L = legal(g, seat);
    let t = action.type;
    if (t === 'check' && !L.canCheck) t = 'call';
    if (t === 'call' && L.canCheck) t = 'check';
    if (t === 'raise' && !L.canRaise) t = L.canCheck ? 'check' : 'call';
    let res = { type: t, seat };
    if (t === 'fold') { hp.folded = true; }
    else if (t === 'check') { /* nothing */ }
    else if (t === 'call') { put(g, seat, L.toCall); res.amount = L.toCall; res.allIn = hp.allIn; }
    else if (t === 'raise') {
      let to = Math.round(action.to);
      if (!(to >= L.minTo)) to = L.minTo;
      if (to > L.maxTo) to = L.maxTo;
      const wasBet = h.currentBet === 0;
      put(g, seat, to - hp.bet);
      if (to > h.currentBet) {
        h.minRaise = Math.max(h.minRaise, to - h.currentBet);
        h.currentBet = to; h.raises++;
        res.type = wasBet ? 'bet' : 'raise';
      } else res.type = 'call';
      res.to = to; res.allIn = hp.allIn;
    } else throw new Error('bad action');
    hp.acted = true; h.turn = seat;
    return res;
  }

  // ---------- Hit / stay ----------
  function beginHits(g) {
    const h = g.h; h.phase = 'hit'; h.turn = g.dealer;
    for (const hp of h.ps) if (hp.folded) hp.stayed = true;
  }

  function nextToHit(g) {
    const h = g.h, n = h.ps.length;
    if (contenders(g).length <= 1) return -1;
    for (let k = 1; k <= n; k++) {
      const s = (h.turn + k) % n; const hp = h.ps[s];
      if (hp.inHand && !hp.folded && !hp.stayed) return s;
    }
    return -1;
  }

  function canHit(g, seat) { return g.h.ps[seat].cards.length < MAX_CARDS && g.h.deck.length > 0; }

  function hit(g, seat) {
    const h = g.h, hp = h.ps[seat];
    if (nextToHit(g) !== seat || !canHit(g, seat)) throw new Error('illegal hit');
    const c = { v: h.deck.pop(), up: true };
    hp.cards.push(c); h.turn = seat;
    if (!canHit(g, seat)) hp.stayed = true;
    return c.v;
  }
  function stay(g, seat) {
    const h = g.h; if (nextToHit(g) !== seat) throw new Error('illegal stay');
    h.ps[seat].stayed = true; h.turn = seat;
  }

  // ---------- Showdown ----------
  /** Settles the hand. Returns { results:[{seat,total,dist}], awards:{seat:amt}, byFold } */
  function settle(g) {
    const h = g.h; h.phase = 'done';
    const cont = contenders(g);
    const awards = {};
    const add = (s, a) => { if (a > 0) awards[s] = (awards[s] || 0) + a; };
    const n = h.ps.length;
    const orderFromDealer = (seats) => seats.slice().sort((a, b) => ((a - g.dealer - 1 + n) % n) - ((b - g.dealer - 1 + n) % n));
    let results = [];
    if (cont.length === 1) {
      add(cont[0].seat, pot(g));
    } else {
      results = cont.map((hp) => { const t = sum(hp.cards); return { seat: hp.seat, total: t, dist: Math.abs(t - h.target) }; });
      const levels = [...new Set(h.ps.filter((hp) => hp.committed > 0).map((hp) => hp.committed))].sort((a, b) => a - b);
      let prev = 0;
      for (const lv of levels) {
        let amt = 0;
        for (const hp of h.ps) amt += Math.min(hp.committed, lv) - Math.min(hp.committed, prev);
        let elig = results.filter((r) => h.ps[r.seat].committed >= lv);
        if (elig.length === 0) elig = results; // only folded chips at this level: go to the best live hand
        const best = Math.min(...elig.map((r) => r.dist));
        const win = orderFromDealer(elig.filter((r) => r.dist === best).map((r) => r.seat));
        const share = Math.floor(amt / win.length);
        let rem = amt - share * win.length;
        for (const s of win) { add(s, share + (rem > 0 ? 1 : 0)); if (rem > 0) rem--; }
        prev = lv;
      }
    }
    for (const s of Object.keys(awards)) g.players[s].chips += awards[s];
    for (const hp of h.ps) hp.committed = 0;
    h.winners = Object.keys(awards).map(Number);
    return { results, awards, byFold: cont.length === 1 };
  }

  /** After settle: eliminate broke players and check game end. Returns list of newly eliminated seats. */
  function endHand(g) {
    const out = [];
    for (const p of g.players) if (!p.out && p.chips <= 0) { p.out = true; p.outHand = g.handNo; out.push(p.seat); }
    // The game stops once every human is out (with one human: as soon as they bust).
    const humans = g.players.filter((p) => p.human);
    if (alive(g).length <= 1 || g.handNo >= g.maxHands || (humans.length && humans.every((p) => p.out))) g.over = true;
    return out;
  }

  /** Final ranking: survivors by chips, then eliminated players by how late they busted. */
  function standings(g) {
    return g.players.slice().sort((a, b) => {
      if (a.out !== b.out) return a.out ? 1 : -1;
      if (!a.out) return b.chips - a.chips;
      return b.outHand - a.outHand;
    });
  }

  // ---------- Bot AI (uses only information the bot can legitimately see) ----------
  function unseenPool(g, seat) {
    const counts = Object.assign({}, DECK_COUNTS);
    for (const hp of g.h.ps) for (const c of hp.cards) if (hp.seat === seat || c.up) counts[c.v]--;
    const pool = [];
    for (const k of Object.keys(counts)) for (let i = 0; i < counts[k]; i++) pool.push(Number(k));
    return pool;
  }

  /**
   * Monte-Carlo equity for `seat`: expected share of the pot.
   * selfFixed: me = my current total stays; selfExtra: a card value to add first (for hit evaluation).
   */
  function equity(g, seat, opts) {
    opts = opts || {};
    const h = g.h, T = h.target, me = h.ps[seat];
    const pool = unseenPool(g, seat);
    const opps = contenders(g).filter((hp) => hp.seat !== seat);
    if (opps.length === 0) return 1;
    const N = opts.samples || 160;
    const myBase = sum(me.cards);
    let acc = 0;
    for (let s = 0; s < N; s++) {
      const p = shuffle(pool, g.rng); let k = 0;
      const draw = () => (k < p.length ? p[k++] : 0);
      // opponents' hidden cards
      const ot = opps.map((o) => { let t = 0, cnt = o.cards.length; for (const c of o.cards) t += c.up ? c.v : draw(); return { t, cnt, stayed: o.stayed }; });
      let mt = myBase, mc = me.cards.length;
      if (opts.extra) { mt += draw(); mc++; }
      if (!opts.selfFixed) while (mc < MAX_CARDS && T - mt >= HIT_POLICY_GAP) { mt += draw(); mc++; }
      for (const o of ot) if (!o.stayed) while (o.cnt < MAX_CARDS && T - o.t >= HIT_POLICY_GAP) { o.t += draw(); o.cnt++; }
      const md = Math.abs(mt - T);
      let better = false, ties = 0;
      for (const o of ot) { const d = Math.abs(o.t - T); if (d < md) { better = true; break; } if (d === md) ties++; }
      if (!better) acc += 1 / (ties + 1);
    }
    return acc / N;
  }

  /** true = hit, false = stay */
  function botHitDecision(g, seat) {
    if (!canHit(g, seat)) return false;
    const T = g.h.target, t = sum(g.h.ps[seat].cards);
    if (t >= T) return false;
    if (T - t >= 6) return true;
    const eStay = equity(g, seat, { selfFixed: true, samples: 200 });
    const eHit = equity(g, seat, { extra: true, selfFixed: true, samples: 200 });
    return eHit > eStay + 0.01;
  }

  /** Returns a betting action for a bot. */
  function botBetDecision(g, seat) {
    const h = g.h, p = g.players[seat], L = legal(g, seat);
    const n = contenders(g).length;
    const e = equity(g, seat, { selfFixed: h.ps[seat].stayed });
    const strength = e * n; // 1.0 = average share
    const potNow = pot(g);
    const r = g.rng();
    const raiseTo = (frac) => {
      const add = Math.max(h.minRaise, Math.round((potNow + L.toCall) * frac));
      return Math.min(L.maxTo, Math.max(L.minTo, h.currentBet + add));
    };
    if (L.canCheck) {
      if (L.canRaise && strength * p.aggr > 1.45) return { type: 'raise', to: raiseTo(strength > 2.2 ? 0.9 : 0.5) };
      if (L.canRaise && r < p.bluff) return { type: 'raise', to: raiseTo(0.4) };
      return { type: 'check' };
    }
    const potOdds = L.toCall / (potNow + L.toCall);
    const stackFrac = L.toCall / Math.max(1, p.chips);
    // Be pickier when the call is a big part of the stack.
    const need = potOdds * (0.85 + 0.6 * stackFrac) / p.aggr;
    if (e < need && !(r < p.bluff * 0.5 && stackFrac < 0.25)) return { type: 'fold' };
    if (L.canRaise && strength * p.aggr > 1.9 && r < 0.75) return { type: 'raise', to: raiseTo(strength > 2.6 ? 1 : 0.6) };
    return { type: 'call' };
  }

  const api = {
    DECK_COUNTS, DIE, START_CHIPS, MAX_HANDS, MAX_CARDS, MAX_RAISES,
    fullDeck, anteFor, createGame, startHand, reveal, botRevealChoice, pot, sum,
    beginBetting, nextToAct, legal, act, beginHits, nextToHit, canHit, hit, stay,
    settle, endHand, standings, alive, contenders, equity, botHitDecision, botBetDecision,
  };
  if (typeof window !== 'undefined') window.HitStayEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
