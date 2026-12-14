/* Triple Dice — pure engine (no DOM). Works in browser (window.TripleDiceEngine) and Node (module.exports). */
(function () {
  'use strict';

  const NUM_WHITE = 9;
  const RED = 9, BLUE = 10;           // die indices for the hidden dice
  const NUM_DICE = 11;
  const PLACE_PTS = [6, 3, 1, 0];     // points for place 1..4
  const PREDICTIONS = [6, 3, 1, 0];
  const ZERO_BONUS = 40;
  const CAT_NAMES = ['Single', 'Double', 'Straight', 'Triple'];

  const rnd = (rng) => (rng || Math.random)();
  const roll = (rng) => 1 + Math.floor(rnd(rng) * 6);

  /** Evaluate three face values. Higher `score` = better hand. */
  function evalHand(vals) {
    const s = vals.slice().sort((a, b) => b - a); // descending
    const [a, b, c] = s;
    let cat, key;
    if (a === b && b === c) { cat = 3; key = a; }
    else if (a - 1 === b && b - 1 === c) { cat = 2; key = a; }
    else if (a === b || b === c) {
      cat = 1;
      const pair = b; const kicker = a === b ? c : a;
      key = pair * 10 + kicker;
    } else { cat = 0; key = a * 100 + b * 10 + c; }
    return { cat, key, score: cat * 1000 + key, name: CAT_NAMES[cat], vals: s };
  }

  function handLabel(ev) {
    const v = ev.vals;
    if (ev.cat === 3) return 'Triple ' + v[0] + 's';
    if (ev.cat === 2) return 'Straight ' + v[2] + '-' + v[1] + '-' + v[0];
    if (ev.cat === 1) { const pair = v[1]; const k = v[0] === v[1] ? v[2] : v[0]; return 'Pair of ' + pair + 's (+' + k + ')'; }
    return 'Single ' + v.join('-');
  }

  /** Points from place (1-based). */
  const placePoints = (place) => PLACE_PTS[Math.min(place, PLACE_PTS.length) - 1];

  /** Final points for a base result and a prediction. */
  function finalPoints(base, pred) {
    if (pred !== base) return base;
    return base === 0 ? ZERO_BONUS : base * 2;
  }

  function isValidCombo(combo) {
    if (!Array.isArray(combo) || combo.length !== 3) return false;
    const set = new Set(combo);
    if (set.size !== 3) return false;
    return combo.every((d) => Number.isInteger(d) && d >= 0 && d < NUM_DICE);
  }
  const isValidPred = (p) => PREDICTIONS.indexOf(p) >= 0;

  function newGame(opts) {
    const names = opts.names;
    return {
      players: names.map((n, i) => ({ name: n, human: i === 0 && !!opts.humanFirst, score: 0, lowCount: 0, highCount: 0 })),
      rounds: opts.rounds || 6,
      round: 0,
      white: null, hidden: null,
      history: [],
      over: false,
    };
  }

  function startRound(state, rng) {
    state.round++;
    state.white = Array.from({ length: NUM_WHITE }, () => roll(rng));
    state.hidden = { red: roll(rng), blue: roll(rng) };
    return state;
  }

  /** Face value of die idx given white + hidden. */
  function faceOf(state, idx) {
    if (idx < NUM_WHITE) return state.white[idx];
    return idx === RED ? state.hidden.red : state.hidden.blue;
  }

  /** Rank evaluated hands; returns places (1-based, ties share the best place). */
  function placesFor(scores) {
    return scores.map((s) => 1 + scores.filter((o) => o > s).length);
  }

  /** Resolve a round. subs[i] = {combo, pred}. Mutates scores, pushes history; returns results. */
  function resolveRound(state, subs) {
    if (subs.length !== state.players.length) throw new Error('need one submission per player');
    subs.forEach((s, i) => {
      if (!isValidCombo(s.combo)) throw new Error('invalid combo for player ' + i);
      if (!isValidPred(s.pred)) throw new Error('invalid prediction for player ' + i);
    });
    const evs = subs.map((s) => evalHand(s.combo.map((d) => faceOf(state, d))));
    const places = placesFor(evs.map((e) => e.score));
    const results = subs.map((s, i) => {
      const base = placePoints(places[i]);
      const pts = finalPoints(base, s.pred);
      return {
        player: i, combo: s.combo.slice(), pred: s.pred, ev: evs[i], label: handLabel(evs[i]),
        place: places[i], base, pts, correct: s.pred === base, usedHidden: s.combo.some((d) => d >= NUM_WHITE),
      };
    });
    results.forEach((r) => {
      const p = state.players[r.player];
      p.score += r.pts;
      if (r.pred === 0) p.lowCount++;
      if (r.pred === 6) p.highCount++;
    });
    state.history.push({ round: state.round, white: state.white.slice(), hidden: Object.assign({}, state.hidden), results });
    if (state.round >= state.rounds) state.over = true;
    return results;
  }

  // ---------------- Bot AI ----------------

  /** All 165 combos of 3 distinct dice. */
  const ALL_COMBOS = (() => {
    const out = [];
    for (let a = 0; a < NUM_DICE; a++) for (let b = a + 1; b < NUM_DICE; b++) for (let c = b + 1; c < NUM_DICE; c++) out.push([a, b, c]);
    return out;
  })();

  /** Unique candidate combos by (sorted white values + hidden flags); returns [{combo, whites:[], hid:[]}] */
  function candidates(white) {
    const seen = new Map();
    for (const combo of ALL_COMBOS) {
      const whites = combo.filter((d) => d < NUM_WHITE).map((d) => white[d]).sort();
      const hid = combo.filter((d) => d >= NUM_WHITE);
      const k = whites.join(',') + '|' + hid.join(',');
      if (!seen.has(k)) seen.set(k, { combo, whites, hid });
    }
    return Array.from(seen.values());
  }

  /** Sample the score of a candidate given hidden values. */
  function scoreWith(c, red, blue) {
    const vals = c.whites.slice();
    for (const d of c.hid) vals.push(d === RED ? red : blue);
    return evalHand(vals).score;
  }

  /** Expected score / summary (exact over 36 hidden outcomes). */
  function summarize(c) {
    let sum = 0, min = Infinity, max = -Infinity;
    for (let r = 1; r <= 6; r++) for (let b = 1; b <= 6; b++) {
      const s = scoreWith(c, r, b); sum += s; if (s < min) min = s; if (s > max) max = s;
    }
    return { mean: sum / 36, min, max };
  }

  /**
   * Opponent model: what kind of hand will opponent j submit?
   *  'top'   – the safest best hand (highest guaranteed score)
   *  'gamble'– a hand using a hidden die with high upside
   *  'low'   – the worst hand (aiming for 0 -> 40)
   *  'mid'   – something random
   */
  function opponentWeights(state, j) {
    const p = state.players[j];
    const n = state.history.length;
    // Prior: everyone is tempted by the 40-point zero; update with what this player actually predicted.
    const lowRate = (p.lowCount + 1.2) / (n + 3);
    const low = Math.min(0.85, Math.max(0.25, lowRate));
    return { top: 0.6 * (1 - low), gamble: 0.25 * (1 - low), mid: 0.15 * (1 - low), low };
  }

  function pickWeighted(weights, rng) {
    const entries = Object.entries(weights);
    let t = rnd(rng) * entries.reduce((s, e) => s + e[1], 0);
    for (const [k, w] of entries) { t -= w; if (t <= 0) return k; }
    return entries[entries.length - 1][0];
  }

  /**
   * Bot decision. personality: {risk: 0..1, greed: 0..1} tweaks noise.
   * Returns {combo, pred}.
   */
  function botChoose(state, me, rng, opts) {
    opts = opts || {};
    const samples = opts.samples || 160;
    const cands = candidates(state.white).map((c) => Object.assign(c, summarize(c)));
    const byMin = cands.slice().sort((a, b) => b.min - a.min);
    const topSafe = byMin.slice(0, 2);
    const gambles = cands.filter((c) => c.hid.length > 0).sort((a, b) => (b.max + b.mean) - (a.max + a.mean)).slice(0, 3);
    const lowsAll = cands.slice().sort((a, b) => a.max - b.max);
    const lows = [lowsAll[0], lowsAll[0], lowsAll[0], lowsAll[1] || lowsAll[0]]; // mostly the very worst hand

    const others = state.players.map((_, j) => j).filter((j) => j !== me);
    const weights = others.map((j) => opponentWeights(state, j));

    // Monte Carlo: for each sample draw hidden dice + opponents' hands; tally base points per candidate.
    const tally = cands.map(() => [0, 0, 0, 0]); // counts of base 6,3,1,0
    for (let s = 0; s < samples; s++) {
      const red = roll(rng), blue = roll(rng);
      const oppScores = others.map((j, k) => {
        const type = pickWeighted(weights[k], rng);
        let pool = type === 'top' ? topSafe : type === 'gamble' ? (gambles.length ? gambles : topSafe) : type === 'low' ? lows : cands;
        const c = pool[Math.floor(rnd(rng) * pool.length)];
        return scoreWith(c, red, blue);
      });
      cands.forEach((c, ci) => {
        const sc = scoreWith(c, red, blue);
        const place = 1 + oppScores.filter((o) => o > sc).length;
        tally[ci][PLACE_PTS.indexOf(placePoints(place))]++;
      });
    }
    // Best (candidate, prediction) by expected value, with a little noise for variety.
    const noise = opts.noise == null ? 1.5 : opts.noise;
    let best = null;
    cands.forEach((c, ci) => {
      const probs = tally[ci].map((n) => n / samples);
      const baseEV = probs[0] * 6 + probs[1] * 3 + probs[2] * 1;
      PREDICTIONS.forEach((pred, pi) => {
        const ev = baseEV + probs[pi] * (pred === 0 ? ZERO_BONUS : pred);
        const val = ev + (rnd(rng) - 0.5) * noise;
        if (!best || val > best.val) best = { val, ev, combo: c.combo.slice(), pred };
      });
    });
    return { combo: best.combo, pred: best.pred, ev: best.ev };
  }

  /** Describe a combo's current (pre-reveal) look, hiding hidden dice as '?'. */
  function describeCombo(state, combo) {
    return combo.map((d) => d < NUM_WHITE ? String(state.white[d]) : (d === RED ? 'R?' : 'B?')).join(' ');
  }

  /** Final standings sorted by score desc. */
  function standings(state) {
    return state.players.map((p, i) => ({ i, name: p.name, score: p.score })).sort((a, b) => b.score - a.score);
  }

  const API = {
    NUM_WHITE, RED, BLUE, NUM_DICE, PLACE_PTS, PREDICTIONS, ZERO_BONUS, CAT_NAMES,
    evalHand, handLabel, placePoints, finalPoints, isValidCombo, isValidPred,
    newGame, startRound, faceOf, placesFor, resolveRound, candidates, summarize,
    botChoose, describeCombo, standings,
  };
  if (typeof window !== 'undefined') window.TripleDiceEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
