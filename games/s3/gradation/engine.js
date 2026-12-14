/* Gradation — pure game logic + bot AI (no DOM). */
(function () {
  'use strict';

  const CUPS = 7;
  const SHADES = [0, 1, 2, 3, 2, 1, 0]; // 0 black, 1 dark grey, 2 light grey, 3 white
  const SHADE_NAMES = ['Black', 'Dark grey', 'Light grey', 'White'];
  const MAX_SUM = 30;
  const COPIES = 2; // two cubes of each number 0-9
  const PEAK = 3;   // index of the white cup

  const sum = (a) => a.reduce((s, v) => s + (v || 0), 0);

  /**
   * Validate an arrangement (array of 7, entries may be null while building).
   * Returns { ok, complete, sum, errors: [string], bad: [cup indices] }.
   */
  function validate(arr) {
    const errors = [];
    const bad = new Set();
    const s = sum(arr);
    const complete = arr.length === CUPS && arr.every((v) => Number.isInteger(v) && v >= 0 && v <= 9);
    if (s > MAX_SUM) errors.push('Total is ' + s + ' (max ' + MAX_SUM + ').');
    const counts = {};
    arr.forEach((v, i) => { if (v != null) { counts[v] = (counts[v] || 0) + 1; } });
    for (const k in counts) if (counts[k] > COPIES) {
      errors.push('Only ' + COPIES + ' cubes of ' + k + ' exist.');
      arr.forEach((v, i) => { if (v === +k) bad.add(i); });
    }
    // order: left side non-decreasing toward white, right side non-increasing away from it
    let orderBad = false;
    for (let i = 0; i < CUPS; i++) for (let j = i + 1; j < CUPS; j++) {
      const a = arr[i], b = arr[j];
      if (a == null || b == null) continue;
      // cup closer to white (higher shade) must hold >= value; same shade on same side impossible
      let viol = false;
      if (j <= PEAK) viol = a > b;           // both on left (or j is peak)
      else if (i >= PEAK) viol = a < b;      // both on right (or i is peak)
      else {
        // i on left, j on right: compare via the peak only when the peak is set — handled through peak pairs.
        viol = false;
      }
      if (viol) { orderBad = true; bad.add(i); bad.add(j); }
    }
    if (orderBad) errors.push('Numbers must not get smaller as the cups get lighter (black → white → black).');
    return { ok: complete && errors.length === 0, complete, sum: s, errors, bad: Array.from(bad).sort() };
  }
  const isLegal = (arr) => validate(arr).ok;

  // ---------- Enumeration of every legal arrangement ----------
  let ALL = null;
  function allArrangements() {
    if (ALL) return ALL;
    const out = [];
    const cnt = new Array(10).fill(0);
    const a = new Array(CUPS);
    // fill peak first, then left side ascending to peak, then right side descending from peak
    function left(i, minV, s) { // i from 0..2, values nondecreasing, <= a[3]
      if (i === PEAK) { right(PEAK + 1, a[PEAK], s); return; }
      for (let v = minV; v <= a[PEAK]; v++) {
        if (cnt[v] >= COPIES || s + v > MAX_SUM) continue;
        cnt[v]++; a[i] = v; left(i + 1, v, s + v); cnt[v]--;
      }
    }
    function right(i, maxV, s) {
      if (i === CUPS) { out.push(a.slice()); return; }
      for (let v = 0; v <= maxV; v++) {
        if (cnt[v] >= COPIES || s + v > MAX_SUM) continue;
        cnt[v]++; a[i] = v; right(i + 1, v, s + v); cnt[v]--;
      }
    }
    for (let p = 0; p <= 9; p++) { cnt[p]++; a[PEAK] = p; left(0, 0, p); cnt[p]--; }
    ALL = out;
    return out;
  }

  const rnd = (rng) => rng || Math.random;
  function randomArrangement(rng) {
    const all = allArrangements();
    return all[Math.floor(rnd(rng)() * all.length)].slice();
  }

  // ---------- Match ----------
  /** createMatch(arrA, arrB, leader 0|1) */
  function createMatch(arrA, arrB, leader) {
    if (!isLegal(arrA) || !isLegal(arrB)) throw new Error('illegal arrangement');
    return {
      arr: [arrA.slice(), arrB.slice()],
      revealed: [new Array(CUPS).fill(false), new Array(CUPS).fill(false)],
      score: [0, 0],
      leader: leader | 0,
      firstLeader: leader | 0,
      round: 1,
      phase: 'lead', // 'lead' | 'respond' | 'over'
      lead: null,    // { player, cup, value } while waiting for response
      history: [],   // { round, leader, leadCup, leadVal, respCup, respVal, winner (-1 tie) }
      lastScorer: -1,
      winner: -1,
      endReason: '',
    };
  }

  const remaining = (st) => CUPS - st.history.length;
  const toAct = (st) => (st.phase === 'lead' ? st.leader : st.phase === 'respond' ? 1 - st.leader : -1);
  const legalCups = (st, p) => {
    const r = [];
    for (let i = 0; i < CUPS; i++) if (!st.revealed[p][i]) r.push(i);
    return r;
  };

  function decided(st) {
    const rem = remaining(st);
    const [a, b] = st.score;
    if (a > b + rem) return 0;
    if (b > a + rem) return 1;
    return -1;
  }

  /** Apply a move. Returns the history entry when a round resolves, else null. */
  function play(st, p, cup) {
    if (st.phase === 'over') throw new Error('match over');
    if (p !== toAct(st)) throw new Error('not your turn');
    if (!(cup >= 0 && cup < CUPS) || st.revealed[p][cup]) throw new Error('illegal cup');
    st.revealed[p][cup] = true;
    const value = st.arr[p][cup];
    if (st.phase === 'lead') {
      st.lead = { player: p, cup, value };
      st.phase = 'respond';
      return null;
    }
    const L = st.lead;
    const winner = L.value > value ? L.player : value > L.value ? p : -1;
    const entry = { round: st.round, leader: L.player, leadCup: L.cup, leadVal: L.value, respCup: cup, respVal: value, winner };
    st.history.push(entry);
    if (winner >= 0) { st.score[winner]++; st.lastScorer = winner; st.leader = winner; }
    st.lead = null;
    st.round++;
    const d = decided(st);
    if (d >= 0 && remaining(st) > 0) { st.winner = d; st.phase = 'over'; st.endReason = 'unbeatable'; }
    else if (remaining(st) === 0) {
      st.phase = 'over';
      if (st.score[0] !== st.score[1]) { st.winner = st.score[0] > st.score[1] ? 0 : 1; st.endReason = 'points'; }
      else if (st.lastScorer >= 0) { st.winner = st.lastScorer; st.endReason = 'tiebreak-last'; }
      else { st.winner = 1 - st.firstLeader; st.endReason = 'tiebreak-first'; }
    } else st.phase = 'lead';
    return entry;
  }

  /** What player p is allowed to know: own arrangement, opponent's revealed cups. */
  function view(st, p) {
    const o = 1 - p;
    return {
      me: p,
      mine: st.arr[p].slice(),
      myRevealed: st.revealed[p].slice(),
      oppKnown: st.arr[o].map((v, i) => (st.revealed[o][i] ? v : null)),
      score: st.score.slice(),
      leader: st.leader,
      firstLeader: st.firstLeader,
      lastScorer: st.lastScorer,
      phase: st.phase,
      lead: st.lead ? Object.assign({}, st.lead) : null,
      history: st.history.map((h) => Object.assign({}, h)),
    };
  }

  // ---------- Bot AI ----------
  function consistent(known) {
    return allArrangements().filter((a) => {
      for (let i = 0; i < CUPS; i++) if (known[i] != null && a[i] !== known[i]) return false;
      return true;
    });
  }

  // Fast full-information heuristic policies used inside rollouts.
  function rolloutLead(st, p) {
    const o = 1 - p;
    const mine = legalCups(st, p), theirs = legalCups(st, o);
    let oppMax = -1; for (const c of theirs) oppMax = Math.max(oppMax, st.arr[o][c]);
    let hi = mine[0], lo = mine[0];
    for (const c of mine) { if (st.arr[p][c] > st.arr[p][hi]) hi = c; if (st.arr[p][c] < st.arr[p][lo]) lo = c; }
    return st.arr[p][hi] > oppMax ? hi : lo;
  }
  function rolloutRespond(st, p) {
    const v = st.lead.value;
    let best = -1, lo = -1;
    for (const c of legalCups(st, p)) {
      const x = st.arr[p][c];
      if (x > v && (best < 0 || x < st.arr[p][best])) best = c;
      if (lo < 0 || x < st.arr[p][lo]) lo = c;
    }
    return best >= 0 ? best : lo;
  }
  function rollout(st) {
    while (st.phase !== 'over') {
      const p = toAct(st);
      play(st, p, st.phase === 'lead' ? rolloutLead(st, p) : rolloutRespond(st, p));
    }
    return st.winner;
  }
  function cloneState(st) {
    return {
      arr: [st.arr[0].slice(), st.arr[1].slice()],
      revealed: [st.revealed[0].slice(), st.revealed[1].slice()],
      score: st.score.slice(), leader: st.leader, firstLeader: st.firstLeader, round: st.round,
      phase: st.phase, lead: st.lead ? Object.assign({}, st.lead) : null,
      history: st.history.slice(), lastScorer: st.lastScorer, winner: st.winner, endReason: st.endReason,
    };
  }
  /** Build a full state from a player's view plus a guessed opponent arrangement. */
  function stateFromView(v, oppArr) {
    const p = v.me, o = 1 - p;
    const arr = []; arr[p] = v.mine.slice(); arr[o] = oppArr.slice();
    const revealed = []; revealed[p] = v.myRevealed.slice(); revealed[o] = v.oppKnown.map((x) => x != null);
    return {
      arr, revealed, score: v.score.slice(), leader: v.leader, firstLeader: v.firstLeader,
      round: v.history.length + 1, phase: v.phase, lead: v.lead ? Object.assign({}, v.lead) : null,
      history: v.history.slice(), lastScorer: v.lastScorer, winner: -1, endReason: '',
    };
  }

  /**
   * Choose a cup for player p using Monte Carlo over opponent arrangements consistent with
   * what p has seen. Only uses view(st, p) — never peeks at hidden cups.
   * opts: { samples, noise, rng }
   */
  function botChooseCup(st, p, opts) {
    opts = opts || {};
    const rng = rnd(opts.rng);
    const v = view(st, p);
    const cand = legalCups(st, p);
    if (cand.length === 1) return cand[0];
    // de-duplicate cups holding the same value (identical outcome)
    const byVal = new Map();
    for (const c of cand) if (!byVal.has(v.mine[c])) byVal.set(v.mine[c], c);
    const choices = Array.from(byVal.values());
    if (choices.length === 1) return choices[0];
    const pool = consistent(v.oppKnown);
    const N = Math.min(opts.samples || 60, pool.length);
    const samples = [];
    for (let k = 0; k < N; k++) samples.push(pool[Math.floor(rng() * pool.length)]);
    let best = choices[0], bestScore = -Infinity;
    for (const c of choices) {
      let wins = 0;
      for (const s of samples) {
        const sim = stateFromView(v, s);
        play(sim, p, c);
        if (rollout(sim) === p) wins++;
      }
      const score = wins / N + (opts.noise || 0) * (rng() - 0.5);
      if (score > bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  /** Choose an arrangement by testing random candidates against random opponents. */
  function botArrangement(opts) {
    opts = opts || {};
    const rng = rnd(opts.rng);
    const nc = opts.candidates || 40, no = opts.opponents || 40;
    const opps = [];
    for (let k = 0; k < no; k++) opps.push(randomArrangement(rng));
    let best = null, bestScore = -Infinity;
    for (let k = 0; k < nc; k++) {
      const a = randomArrangement(rng);
      let w = 0;
      for (let j = 0; j < no; j++) {
        const lead = j & 1;
        if (rollout(createMatch(a, opps[j], lead)) === 0) w++;
      }
      const score = w / no + (opts.noise || 0) * (rng() - 0.5);
      if (score > bestScore) { bestScore = score; best = a; }
    }
    return best;
  }

  // ---------- Tournament (3 players, first to 2 match wins) ----------
  function createTournament(names, rng) {
    rng = rnd(rng);
    const order = [0, 1, 2];
    for (let i = 2; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    return { names: names.slice(), wins: [0, 0, 0], pair: [order[0], order[1]], sitOut: order[2], matches: [], champion: -1 };
  }
  /** Record result of the current pairing; winner is a player index. */
  function tournamentResult(t, winner) {
    if (t.champion >= 0) throw new Error('tournament over');
    if (t.pair.indexOf(winner) < 0) throw new Error('winner not in match');
    const loser = t.pair[0] === winner ? t.pair[1] : t.pair[0];
    t.wins[winner]++;
    t.matches.push({ a: t.pair[0], b: t.pair[1], winner });
    if (t.wins[winner] >= 2) { t.champion = winner; return; }
    const next = [winner, t.sitOut];
    t.sitOut = loser;
    t.pair = next;
  }

  const api = {
    CUPS, SHADES, SHADE_NAMES, MAX_SUM, COPIES, PEAK,
    sum, validate, isLegal, allArrangements, randomArrangement,
    createMatch, play, view, legalCups, toAct, remaining, decided, cloneState,
    consistent, botChooseCup, botArrangement, rollout,
    createTournament, tournamentResult,
  };
  if (typeof window !== 'undefined') window.GradationEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
