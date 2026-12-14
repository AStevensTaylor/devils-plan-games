/*
 * Question and Truth — pure engine + bot AI (no DOM).
 * Card ids 0..17: number = (id >> 1) + 1 (1..9), colour = id & 1 (0 red, 1 blue).
 * A hand is 8 distinct ids sorted ascending (number ascending, red before blue on ties).
 */
(function () {
  'use strict';

  const HAND = 8, NCARDS = 18, START_TOKENS = 10, MAX_ROUNDS = 20, LOW = 5;
  const num = (id) => (id >> 1) + 1;
  const col = (id) => id & 1;
  const COLOR_NAMES = ['Red', 'Blue'];
  const cardName = (id) => COLOR_NAMES[col(id)] + ' ' + num(id);

  // ---------- All possible hands (C(18,8) = 43758) ----------
  let ALL = null, NALL = 0;
  function allHands() {
    if (ALL) return ALL;
    const out = [];
    const cur = [];
    (function rec(start) {
      if (cur.length === HAND) { for (const x of cur) out.push(x); return; }
      for (let i = start; i <= NCARDS - (HAND - cur.length); i++) { cur.push(i); rec(i + 1); cur.pop(); }
    })(0);
    ALL = Uint8Array.from(out); NALL = ALL.length / HAND;
    return ALL;
  }
  function handAt(idx) { allHands(); return Array.from(ALL.subarray(idx * HAND, idx * HAND + HAND)); }
  function sameHand(a, b) { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  function isValidHand(h) {
    if (!Array.isArray(h) || h.length !== HAND) return false;
    for (let i = 0; i < HAND; i++) {
      if (!Number.isInteger(h[i]) || h[i] < 0 || h[i] >= NCARDS) return false;
      if (i > 0 && h[i] <= h[i - 1]) return false;
    }
    return true;
  }
  const sortHand = (h) => h.slice().sort((a, b) => a - b);

  // ---------- Questions ----------
  // q = { t: 'num'|'col'|'red'|'has'|'sum'|'even'|'ge', a, b }
  function answerArr(arr, off, q) {
    switch (q.t) {
      case 'num': return (arr[off + q.a] >> 1) + 1;
      case 'col': return arr[off + q.a] & 1;
      case 'red': { let c = 0; for (let i = 0; i < HAND; i++) if (!(arr[off + i] & 1)) c++; return c; }
      case 'has': { let c = 0; for (let i = 0; i < HAND; i++) if ((arr[off + i] >> 1) + 1 === q.a) c++; return c; }
      case 'sum': { let s = 0; for (let i = q.a; i <= q.b; i++) s += (arr[off + i] >> 1) + 1; return s; }
      case 'even': { let c = 0; for (let i = 0; i < HAND; i++) if ((((arr[off + i] >> 1) + 1) & 1) === 0) c++; return c; }
      case 'ge': { let c = 0; for (let i = 0; i < HAND; i++) if ((arr[off + i] >> 1) + 1 >= q.a) c++; return c; }
    }
    throw new Error('bad question ' + JSON.stringify(q));
  }
  const answer = (hand, q) => answerArr(hand, 0, q);
  function validQuestion(q) {
    if (!q) return false;
    const pos = (x) => Number.isInteger(x) && x >= 0 && x < HAND;
    switch (q.t) {
      case 'num': case 'col': return pos(q.a);
      case 'red': case 'even': return true;
      case 'has': return Number.isInteger(q.a) && q.a >= 1 && q.a <= 9;
      case 'ge': return Number.isInteger(q.a) && q.a >= 2 && q.a <= 9;
      case 'sum': return pos(q.a) && pos(q.b) && q.b > q.a;
    }
    return false;
  }
  function describeQ(q) {
    switch (q.t) {
      case 'num': return `What number is in slot ${q.a + 1}?`;
      case 'col': return `What colour is slot ${q.a + 1}?`;
      case 'red': return 'How many Red cards do you hold?';
      case 'has': return `How many ${q.a}s do you hold?`;
      case 'sum': return `What is the sum of slots ${q.a + 1}–${q.b + 1}?`;
      case 'even': return 'How many even numbers do you hold?';
      case 'ge': return `How many cards are ${q.a} or higher?`;
    }
    return '?';
  }
  const describeA = (q, a) => (q.t === 'col' ? COLOR_NAMES[a] : String(a));
  function allQuestions() {
    const qs = [{ t: 'red' }, { t: 'even' }];
    for (let p = 0; p < HAND; p++) { qs.push({ t: 'num', a: p }); qs.push({ t: 'col', a: p }); }
    for (let n = 1; n <= 9; n++) qs.push({ t: 'has', a: n });
    for (let n = 2; n <= 9; n++) qs.push({ t: 'ge', a: n });
    for (let a = 0; a < HAND; a++) for (let b = a + 1; b < HAND; b++) qs.push({ t: 'sum', a, b });
    return qs;
  }
  const QUESTIONS = allQuestions();

  // ---------- Knowledge (candidate sets) ----------
  function freshCands() { allHands(); const c = new Int32Array(NALL); for (let i = 0; i < NALL; i++) c[i] = i; return c; }
  function filterCands(cands, q, ans) {
    allHands();
    const out = [];
    for (let k = 0; k < cands.length; k++) if (answerArr(ALL, cands[k] * HAND, q) === ans) out.push(cands[k]);
    return Int32Array.from(out);
  }
  function filterNotHand(cands, hand) {
    allHands();
    const out = [];
    outer: for (let k = 0; k < cands.length; k++) {
      const off = cands[k] * HAND;
      for (let i = 0; i < HAND; i++) if (ALL[off + i] !== hand[i]) { out.push(cands[k]); continue outer; }
    }
    return Int32Array.from(out);
  }
  /** For each slot, the set of card ids still possible (array of 8 Sets). */
  function slotPossibilities(cands) {
    allHands();
    const sets = Array.from({ length: HAND }, () => new Set());
    for (let k = 0; k < cands.length; k++) { const off = cands[k] * HAND; for (let i = 0; i < HAND; i++) sets[i].add(ALL[off + i]); }
    return sets;
  }
  /** Entropy (bits) of the answer distribution of q over cands (sampled when large). */
  function questionEntropy(cands, q, sample) {
    allHands();
    const counts = new Map();
    const n = cands.length;
    const step = sample && n > sample ? n / sample : 1;
    let tot = 0;
    for (let f = 0; f < n; f += step) {
      const a = answerArr(ALL, cands[Math.floor(f)] * HAND, q);
      counts.set(a, (counts.get(a) || 0) + 1); tot++;
    }
    let H = 0;
    for (const c of counts.values()) { const p = c / tot; H -= p * Math.log2(p); }
    return H;
  }

  // ---------- Game state ----------
  /**
   * newGame({ names:[a,b], hands:[h0,h1], bots:[bool,bool], rng })
   * players[i].know = what player i knows publicly about the OPPONENT's hand.
   */
  function newGame(o) {
    allHands();
    const rng = o.rng || Math.random;
    const players = [0, 1].map((i) => ({
      name: o.names[i], isBot: !!(o.bots && o.bots[i]),
      hand: o.hands && o.hands[i] ? sortHand(o.hands[i]) : randomHand(rng),
      tokens: START_TOKENS, low: false,
      know: { cands: freshCands(), oppMin: START_TOKENS, oppMax: START_TOKENS },
      clues: [], // clues learned about the opponent's hand: {q, a} or {wrong: hand}
      style: 0.8 + rng() * 0.4,
    }));
    for (const p of players) if (!isValidHand(p.hand)) throw new Error('invalid hand');
    const initiative = o.initiative != null ? o.initiative : (rng() < 0.5 ? 0 : 1);
    return { players, round: 0, maxRounds: o.maxRounds || MAX_ROUNDS, over: false, winner: null, reason: '', history: [], initiative };
  }
  function randomHand(rng) {
    rng = rng || Math.random;
    const ids = Array.from({ length: NCARDS }, (_, i) => i);
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    return sortHand(ids.slice(0, HAND));
  }

  /** Apply per-player low/high public status and clamp bound estimates. Returns announcements. */
  function checkAnnouncements(s) {
    const ann = [];
    s.players.forEach((p, i) => {
      const low = p.tokens <= LOW;
      if (low !== p.low) { p.low = low; ann.push({ player: i, low }); }
      const opp = s.players[1 - i];
      const k = opp.know; // opponent's view of p's tokens
      if (low) k.oppMax = Math.min(k.oppMax, LOW); else k.oppMin = Math.max(k.oppMin, LOW + 1);
      if (k.oppMin > k.oppMax) k.oppMin = k.oppMax;
    });
    return ann;
  }

  /** Start a new round: +1 token each (from round 2). Returns {round, announcements, final}. */
  function startRound(s) {
    s.round++;
    if (s.round > 1) for (const p of s.players) { p.tokens++; p.know.oppMin++; p.know.oppMax++; }
    const announcements = checkAnnouncements(s);
    return { round: s.round, announcements, finalRound: s.round > s.maxRounds };
  }

  /** Sealed bids. Returns { winner: 0|1|null, paid, announcements }. Bids are NOT public. */
  function resolveBids(s, bids) {
    for (let i = 0; i < 2; i++) {
      if (!Number.isInteger(bids[i]) || bids[i] < 0 || bids[i] > s.players[i].tokens) throw new Error('illegal bid ' + bids[i] + ' by ' + i);
    }
    // Higher bid wins; a tie goes to the player holding the initiative (the loser of the previous auction).
    const tie = bids[0] === bids[1];
    let winner;
    if (bids[0] > bids[1]) winner = 0; else if (bids[1] > bids[0]) winner = 1; else winner = s.initiative;
    // Update each player's private bounds on the opponent's tokens.
    for (let i = 0; i < 2; i++) {
      const k = s.players[i].know, my = bids[i];
      if (winner !== i) {
        const minPaid = my + (s.initiative === 1 - i ? 0 : 1);
        const before = Math.max(k.oppMax, minPaid);
        k.oppMin = 0; k.oppMax = Math.max(0, before - minPaid);
      }
      if (k.oppMin > k.oppMax) k.oppMin = k.oppMax;
    }
    s.initiative = 1 - winner;
    let paid = 0;
    if (winner !== null) { paid = bids[winner]; s.players[winner].tokens -= paid; }
    const announcements = checkAnnouncements(s);
    s.history.push({ round: s.round, bids: bids.slice(), winner, tie });
    return { winner, paid, tie, announcements };
  }

  /** Winner acts. action = {type:'ask', q} | {type:'guess', hand}. */
  function act(s, who, action) {
    const me = s.players[who], opp = s.players[1 - who];
    if (action.type === 'ask') {
      if (!validQuestion(action.q)) throw new Error('bad question');
      const a = answer(opp.hand, action.q);
      me.know.cands = filterCands(me.know.cands, action.q, a);
      me.clues.push({ q: action.q, a });
      if (!me.know.cands.length) throw new Error('knowledge became inconsistent');
      return { type: 'ask', q: action.q, a };
    }
    if (action.type === 'guess') {
      const g = sortHand(action.hand);
      const ok = sameHand(g, opp.hand);
      s.over = true; s.winner = ok ? who : 1 - who;
      s.reason = ok ? 'guess' : 'wrong-guess';
      return { type: 'guess', hand: g, correct: ok };
    }
    throw new Error('bad action');
  }

  /** After the last round: both guess at once. */
  function finalShowdown(s, guesses) {
    const ok = [0, 1].map((i) => sameHand(sortHand(guesses[i]), s.players[1 - i].hand));
    s.over = true;
    if (ok[0] !== ok[1]) { s.winner = ok[0] ? 0 : 1; s.reason = 'final'; }
    else if (s.players[0].tokens !== s.players[1].tokens) { s.winner = s.players[0].tokens > s.players[1].tokens ? 0 : 1; s.reason = 'final-tokens'; }
    else { s.winner = null; s.reason = 'draw'; }
    return { correct: ok };
  }

  // ---------- Bot AI ----------
  function botBid(s, i, rng) {
    rng = rng || Math.random;
    const me = s.players[i], opp = s.players[1 - i];
    const T = me.tokens;
    if (T === 0) return 0;
    const myC = me.know.cands.length;      // how close I am
    const oppC = opp.know.cands.length;    // how close the opponent is (public info)
    const { oppMin, oppMax } = me.know;
    if (myC === 1) return Math.min(T, Math.max(oppMax + (s.initiative === i ? 0 : 1), 0)) || T;                                  // winning = winning the game
    if (oppC === 1) return T;                                 // must block their guess
    // Urgency from how close each side is to a solve.
    let frac = 0.18 + 0.12 * rng();
    if (oppC <= 4) frac += 0.45; else if (oppC <= 40) frac += 0.25; else if (oppC <= 400) frac += 0.1;
    if (myC <= 4) frac += 0.3; else if (myC <= 40) frac += 0.15;
    if (Math.log2(myC) > Math.log2(oppC) + 3) frac += 0.1;   // falling behind on info
    let bid = Math.round(T * frac * me.style);
    // If we can surely outbid, do it cheaply; don't overpay beyond oppMax+1.
    const sure = oppMax + (s.initiative === i ? 0 : 1);       // bid that surely wins
    if (bid > sure) bid = sure;
    if (sure <= T && (oppC <= 40 || myC <= 40)) bid = Math.max(bid, sure);
    if (bid < 1 && rng() < 0.85) bid = 1;
    if (oppMin > T && oppC > 40 && rng() < 0.6) bid = 0;     // can't win anyway — save
    return Math.max(0, Math.min(T, bid));
  }
  function bestQuestion(cands, rng) {
    rng = rng || Math.random;
    let best = null, bestH = -1;
    for (const q of QUESTIONS) {
      const H = questionEntropy(cands, q, 4000) + rng() * 0.05;
      if (H > bestH) { bestH = H; best = q; }
    }
    return best;
  }
  function botAction(s, i, rng) {
    rng = rng || Math.random;
    const me = s.players[i], opp = s.players[1 - i];
    const myC = me.know.cands.length, oppC = opp.know.cands.length;
    const pickCand = () => handAt(me.know.cands[Math.floor(rng() * myC)]);
    if (myC === 1) return { type: 'guess', hand: pickCand() };
    // Desperate gamble: opponent is ready, I'm close, and I can't keep blocking.
    if (oppC === 1 && myC <= 3 && me.tokens < 4) return { type: 'guess', hand: pickCand() };
    if (oppC === 1 && myC === 2) return { type: 'guess', hand: pickCand() };
    return { type: 'ask', q: bestQuestion(me.know.cands, rng) };
  }
  function botFinalGuess(s, i, rng) {
    rng = rng || Math.random;
    const c = s.players[i].know.cands;
    return handAt(c[Math.floor(rng() * c.length)]);
  }

  const API = {
    HAND, NCARDS, START_TOKENS, MAX_ROUNDS, LOW, COLOR_NAMES,
    num, col, cardName, allHands, handAt, sameHand, isValidHand, sortHand, randomHand,
    answer, validQuestion, describeQ, describeA, QUESTIONS, freshCands, filterCands, filterNotHand,
    slotPossibilities, questionEntropy,
    newGame, startRound, resolveBids, act, finalShowdown,
    botBid, botAction, botFinalGuess, bestQuestion,
    get NALL() { allHands(); return NALL; },
  };
  if (typeof window !== 'undefined') window.QTEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
