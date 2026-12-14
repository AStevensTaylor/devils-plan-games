/* Heavy 13 — pure game logic + bot AI (no DOM). */
(function () {
  'use strict';

  const LIMIT = 12;              // a scale may hold at most 12; reaching 13+ bursts it
  const ROUNDS = 14;
  const HALF = 7;
  const SCALES = ['R', 'G', 'B'];
  const TOKENS = ['R', 'G', 'B', 'W'];   // W = rainbow
  const SCALE_NAME = { R: 'Red', G: 'Green', B: 'Blue', W: 'Rainbow' };

  const freshCards = () => [0, 1, 2, 3, 4, 5, 6];
  const freshTokens = () => ({ R: 2, G: 2, B: 2, W: 1 });

  function createGame(names, opts) {
    opts = opts || {};
    const players = names.map((name, i) => ({
      name, seat: i, human: i === 0 && !opts.allBots,
      pen: 0, bursts: 0, lastBurst: 0,
      cards: freshCards(), tokens: freshTokens(),
    }));
    return {
      players, scales: { R: [], G: [], B: [] },
      round: 1, over: false, phase: 'pick',
      picks: null, queue: [], passers: [], placed: [], history: [],
    };
  }

  const total = (rocks) => rocks.reduce((a, b) => a + b, 0);
  const startSeat = (st) => (st.round - 1) % st.players.length;

  function seatOrder(st) {
    const n = st.players.length, s = startSeat(st);
    return Array.from({ length: n }, (_, i) => (s + i) % n);
  }

  function legalPicks(p) {
    const out = [];
    for (const c of p.cards) for (const t of TOKENS) if (p.tokens[t] > 0) out.push({ card: c, token: t });
    return out;
  }

  function isLegalPick(p, pick) {
    return !!pick && p.cards.includes(pick.card) && TOKENS.includes(pick.token) && p.tokens[pick.token] > 0;
  }

  /** Lock in everyone's picks (array indexed by player). Builds the placement queue. */
  function commitPicks(st, picks) {
    if (st.phase !== 'pick') throw new Error('not pick phase');
    st.players.forEach((p, i) => {
      if (!isLegalPick(p, picks[i])) throw new Error('illegal pick for ' + p.name);
    });
    st.players.forEach((p, i) => {
      p.cards.splice(p.cards.indexOf(picks[i].card), 1);
      p.tokens[picks[i].token]--;
    });
    st.picks = picks.map((x) => ({ card: x.card, token: x.token }));
    const order = seatOrder(st);
    st.queue = order.filter((i) => picks[i].token === 'W').concat(order.filter((i) => picks[i].token !== 'W'));
    st.passers = []; st.placed = [];
    st.phase = 'place';
    return st.queue.slice();
  }

  /** Who acts next: {idx, deferred} or null when every rock is placed. */
  function nextActor(st) {
    if (st.phase !== 'place') return null;
    if (st.queue.length) return { idx: st.queue[0], deferred: false };
    if (st.passers.length) return { idx: st.passers[0], deferred: true };
    return null;
  }

  function burstPreview(scales, scale, card) {
    const rocks = scales[scale];
    const t = total(rocks) + card;
    return { total: t, burst: t > LIMIT, penalty: t > LIMIT ? rocks.length : 0 };
  }

  /** Legal actions for the current actor: [{pass:true}] and/or [{scale}] */
  function legalActions(st) {
    const a = nextActor(st); if (!a) return [];
    const pick = st.picks[a.idx];
    const out = pick.token === 'W' ? SCALES.map((s) => ({ scale: s })) : [{ scale: pick.token }];
    if (!a.deferred) out.push({ pass: true });
    return out;
  }

  /** Apply action for the current actor. Returns an event describing what happened. */
  function act(st, action) {
    const a = nextActor(st); if (!a) throw new Error('no actor');
    const idx = a.idx, p = st.players[idx], pick = st.picks[idx];
    if (action.pass) {
      if (a.deferred) throw new Error('cannot pass twice');
      st.queue.shift(); st.passers.push(idx);
      return { type: 'pass', idx, card: pick.card, token: pick.token };
    }
    const scale = pick.token === 'W' ? action.scale : pick.token;
    if (!SCALES.includes(scale)) throw new Error('bad scale');
    if (a.deferred) st.passers.shift(); else st.queue.shift();
    const rocks = st.scales[scale];
    const before = total(rocks);
    const after = before + pick.card;
    const ev = { type: 'place', idx, card: pick.card, token: pick.token, scale, before, after, burst: false, penalty: 0, deferred: a.deferred };
    if (after > LIMIT) {
      ev.burst = true; ev.penalty = rocks.length;
      p.pen += rocks.length; p.bursts++; p.lastBurst = st.round;
      st.scales[scale] = [pick.card];
    } else {
      rocks.push(pick.card);
    }
    st.placed.push(idx);
    return ev;
  }

  /** Close the round. Refills hands after round 7. Returns true if the game is over. */
  function endRound(st) {
    if (nextActor(st)) throw new Error('round not finished');
    st.history.push({ round: st.round, picks: st.picks });
    st.picks = null; st.phase = 'pick';
    if (st.round === HALF) st.players.forEach((p) => { p.cards = freshCards(); p.tokens = freshTokens(); });
    if (st.round >= ROUNDS) { st.over = true; st.phase = 'over'; return true; }
    st.round++;
    return false;
  }

  /** Standings, worst first. Tie-breaks: penalties, then more bursts, then later last burst. */
  function standings(st) {
    const key = (p) => [p.pen, p.bursts, p.lastBurst];
    const cmp = (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; };
    const sorted = st.players.slice().sort(cmp);
    const cut = eliminatedCount(st.players.length);
    const eliminated = new Set();
    for (let i = 0; i < sorted.length; i++) {
      if (i < cut) eliminated.add(sorted[i].seat);
      else if (cmp(sorted[i], sorted[cut - 1]) === 0) eliminated.add(sorted[i].seat); // tie across the cut: all out
    }
    const best = Math.min(...st.players.map((p) => p.pen));
    const winners = st.players.filter((p) => p.pen === best && !eliminated.has(p.seat)).map((p) => p.seat);
    return { order: sorted.map((p) => p.seat), eliminated, winners };
  }
  const eliminatedCount = (n) => (n <= 4 ? 1 : 2);

  // ---------------- Bot AI ----------------
  const cloneScales = (s) => ({ R: s.R.slice(), G: s.G.slice(), B: s.B.slice() });

  /** Greedy rainbow choice: avoid penalty; tie -> fill a scale closest to 12 (to trap others). */
  function greedyScale(scales, card, rng) {
    let best = null, bestKey = null;
    for (const s of SCALES) {
      const pv = burstPreview(scales, s, card);
      const k = [pv.penalty, pv.burst ? 0 : -pv.total, rng()];
      if (!best || k[0] < bestKey[0] || (k[0] === bestKey[0] && (k[1] < bestKey[1] || (k[1] === bestKey[1] && k[2] < bestKey[2])))) { best = s; bestKey = k; }
    }
    return best;
  }

  function placeSim(scales, card, scale, pens, idx) {
    const rocks = scales[scale];
    if (total(rocks) + card > LIMIT) { pens[idx] += rocks.length; scales[scale] = [card]; }
    else rocks.push(card);
  }

  /** Simulate a sequence where nobody else passes. order: list of [idx, card, token]. */
  function simulateGreedy(scales, order, pens, rng) {
    for (const [idx, card, token] of order) {
      const s = token === 'W' ? greedyScale(scales, card, rng) : token;
      placeSim(scales, card, s, pens, idx);
    }
  }

  function placementOrder(st, picks) {
    const order = seatOrder(st);
    return order.filter((i) => picks[i].token === 'W').concat(order.filter((i) => picks[i].token !== 'W'));
  }

  /** Choose a card + token for player idx, Monte Carlo over opponents' unknown picks. */
  function botPick(st, idx, rng, samples) {
    rng = rng || Math.random; samples = samples || 40;
    const me = st.players[idx];
    const opts = legalPicks(me);
    if (opts.length === 1) return opts[0];
    const others = st.players.map((p, i) => (i === idx ? null : legalPicks(p)));
    // Pre-draw the same opponent samples for every option (common random numbers).
    const draws = [];
    for (let k = 0; k < samples; k++) draws.push(others.map((l) => (l ? l[Math.floor(rng() * l.length)] : null)));
    const roundsLeftInHalf = HALF - ((st.round - 1) % HALF); // includes this round
    let best = null, bestScore = Infinity;
    for (const o of opts) {
      let score = 0;
      for (const d of draws) {
        const picks = d.slice(); picks[idx] = o;
        const pens = st.players.map(() => 0);
        const seq = placementOrder(st, picks).map((i) => [i, picks[i].card, picks[i].token]);
        simulateGreedy(cloneScales(st.scales), seq, pens, rng);
        const oth = pens.reduce((a, b) => a + b, 0) - pens[idx];
        score += pens[idx] - 0.15 * oth / Math.max(1, st.players.length - 1);
      }
      score /= samples;
      // Resource heuristic: keep the rainbow for later, and don't hoard high cards
      // until the end of a half (you will be forced to play them eventually).
      if (o.token === 'W' && roundsLeftInHalf > 2) score += 0.35;
      if (roundsLeftInHalf > 1) score -= 0.04 * o.card * (1 / roundsLeftInHalf);
      score += rng() * 0.05;
      if (score < bestScore) { bestScore = score; best = o; }
    }
    return best;
  }

  /** Decide the live action (place / pass / which scale) for the current actor. */
  function botAct(st, rng) {
    rng = rng || Math.random;
    const a = nextActor(st); const idx = a.idx;
    const actions = legalActions(st);
    let best = null, bestScore = Infinity;
    for (const act of actions) {
      let score = 0; const reps = 6;
      for (let r = 0; r < reps; r++) {
        const scales = cloneScales(st.scales);
        const pens = st.players.map(() => 0);
        const pk = st.picks;
        if (act.pass) {
          const rest = st.queue.slice(1).map((i) => [i, pk[i].card, pk[i].token]);
          simulateGreedy(scales, rest, pens, rng);
          const after = st.passers.concat([idx]).map((i) => [i, pk[i].card, pk[i].token]);
          simulateGreedy(scales, after, pens, rng);
        } else {
          placeSim(scales, pk[idx].card, act.scale, pens, idx);
          const restQ = a.deferred ? [] : st.queue.slice(1);
          const restP = a.deferred ? st.passers.slice(1) : st.passers;
          simulateGreedy(scales, restQ.concat(restP).map((i) => [i, pk[i].card, pk[i].token]), pens, rng);
        }
        const oth = pens.reduce((x, y) => x + y, 0) - pens[idx];
        score += pens[idx] - 0.1 * oth;
      }
      score /= reps;
      if (act.pass) score += 0.05;  // slight preference to just place
      score += rng() * 0.01;
      if (score < bestScore) { bestScore = score; best = act; }
    }
    return best;
  }

  const api = {
    LIMIT, ROUNDS, HALF, SCALES, TOKENS, SCALE_NAME,
    createGame, legalPicks, isLegalPick, commitPicks, nextActor, legalActions, act, endRound,
    standings, eliminatedCount, burstPreview, total, seatOrder, startSeat, botPick, botAct, greedyScale,
  };
  if (typeof window !== 'undefined') window.Heavy13Engine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
