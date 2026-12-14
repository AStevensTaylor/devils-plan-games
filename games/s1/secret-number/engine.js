/*
 * Secret Number — pure engine (no DOM). Works in the browser (window.SecretNumberEngine)
 * and in Node (module.exports).
 *
 * Model: N players, each with a hidden distinct number 1..100 that NOBODY knows (not even
 * the owner). Each round players pair up into private rooms; each player in a room spends
 * one ticket (SUM / GAP / HIGHER) and both players see both results. At the end everyone
 * guesses every number, including their own.
 */
(function () {
  'use strict';

  const LO = 1, HI = 100;
  const TICKETS = ['sum', 'gap', 'cmp'];
  const START_TICKETS = { sum: 2, gap: 1, cmp: 1 };
  const ROUNDS = 5;
  const PTS_OWN = 3, PTS_OTHER = 1, PTS_EXPOSED = -1;

  // ---------- RNG helpers ----------
  const ri = (rng, n) => Math.floor(rng() * n);
  function shuffle(rng, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = ri(rng, i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // ---------- Game setup ----------
  function createGame(opts) {
    const names = opts.names;
    const rng = opts.rng || Math.random;
    const pool = shuffle(rng, Array.from({ length: HI - LO + 1 }, (_, i) => i + LO));
    const players = names.map((name, i) => ({
      id: i, name, isHuman: i === (opts.humanIndex == null ? 0 : opts.humanIndex),
      secret: pool[i],
      tickets: Object.assign({}, START_TICKETS),
      facts: [],   // facts this player has seen
    }));
    return { players, round: 1, rounds: opts.rounds || ROUNDS, rng, meetings: [], over: false };
  }

  function ticketsLeft(p) { return p.tickets.sum + p.tickets.gap + p.tickets.cmp; }

  // Compute the result of a ticket for the pair (a, b).
  function makeFact(state, type, a, b) {
    const x = state.players[a].secret, y = state.players[b].secret;
    if (a > b) { const t = a; a = b; b = t; }
    if (type === 'sum') return { type, a, b, v: x + y };
    if (type === 'gap') return { type, a, b, v: Math.abs(x - y) };
    if (type === 'cmp') return { type, a, b, v: state.players[a].secret > state.players[b].secret ? a : b };
    throw new Error('bad ticket ' + type);
  }
  function factKey(f) { return f.type + ':' + f.a + ':' + f.b; }
  function hasFact(facts, type, a, b) {
    if (a > b) { const t = a; a = b; b = t; }
    return facts.some((f) => f.type === type && f.a === a && f.b === b);
  }
  function addFact(p, f, round) {
    if (!p.facts.some((g) => factKey(g) === factKey(f))) p.facts.push(Object.assign({ round }, f));
  }

  /** Resolve one room: players a and b spend tickets ta and tb. Returns the list of new facts. */
  function resolveRoom(state, a, b, ta, tb) {
    const pa = state.players[a], pb = state.players[b];
    if (a === b) throw new Error('self room');
    if (!(pa.tickets[ta] > 0)) throw new Error(pa.name + ' has no ' + ta + ' ticket');
    if (!(pb.tickets[tb] > 0)) throw new Error(pb.name + ' has no ' + tb + ' ticket');
    pa.tickets[ta]--; pb.tickets[tb]--;
    const facts = [makeFact(state, ta, a, b)];
    if (tb !== ta) facts.push(makeFact(state, tb, a, b));
    for (const f of facts) { addFact(pa, f, state.round); addFact(pb, f, state.round); }
    state.meetings.push({ round: state.round, a, b, ta, tb });
    return facts;
  }

  // ---------- Deduction ----------
  /**
   * analyze(facts, n, extraExclude?) -> { dom: number[][] , fixed: bool[] }
   * Linear facts (sum; gap+higher on same pair -> signed difference) go into a weighted
   * union-find; each component is a 1-parameter family x_v = s_v*R + o_v. Candidate R values
   * are enumerated and filtered by range, distinctness and the non-linear facts.
   */
  function analyze(facts, n) {
    const parent = Array.from({ length: n }, (_, i) => i);
    const sgn = new Array(n).fill(1), off = new Array(n).fill(0);
    const fixedRoot = new Array(n).fill(null);
    let inconsistent = false;
    function find(v) {
      let s = 1, o = 0, u = v;
      while (parent[u] !== u) { o = s * off[u] + o; s = s * sgn[u]; u = parent[u]; }
      return { r: u, s, o };
    }
    // x_a + c*x_b = k
    function addEq(a, b, c, k) {
      const A = find(a), B = find(b);
      if (A.r !== B.r) {
        const m = c * B.s; // ±1
        const ns = -m * A.s, no = m * (k - A.o - c * B.o);
        parent[B.r] = A.r; sgn[B.r] = ns; off[B.r] = no;
        if (fixedRoot[B.r] != null) {
          const ra = ns * (fixedRoot[B.r] - no);
          if (fixedRoot[A.r] != null && fixedRoot[A.r] !== ra) inconsistent = true;
          fixedRoot[A.r] = ra;
        }
        fixedRoot[B.r] = null;
      } else {
        const coef = A.s + c * B.s, rhs = k - A.o - c * B.o;
        if (coef === 0) { if (rhs !== 0) inconsistent = true; return; }
        if (rhs % coef !== 0) { inconsistent = true; return; }
        const R = rhs / coef;
        if (fixedRoot[A.r] != null && fixedRoot[A.r] !== R) inconsistent = true;
        fixedRoot[A.r] = R;
      }
    }
    const side = [];
    for (const f of facts) {
      if (f.type === 'sum') addEq(f.a, f.b, 1, f.v);
      else if (f.type === 'gap') {
        const c = facts.find((g) => g.type === 'cmp' && g.a === f.a && g.b === f.b);
        if (c) { const hi = c.v, lo = hi === f.a ? f.b : f.a; addEq(hi, lo, -1, f.v); }
        else side.push(f);
      } else side.push(f);
    }
    const comps = {};
    const info = [];
    for (let v = 0; v < n; v++) {
      const F = find(v); info.push(F);
      (comps[F.r] = comps[F.r] || []).push(v);
    }
    const val = (v, R) => info[v].s * R + info[v].o;
    const cand = {};
    for (const r in comps) {
      const mem = comps[r];
      let list;
      if (fixedRoot[r] != null) list = [fixedRoot[r]];
      else { list = []; for (let R = LO - 300; R <= HI + 300; R++) list.push(R); }
      list = list.filter((R) => {
        const seen = new Set();
        for (const v of mem) { const x = val(v, R); if (x < LO || x > HI || seen.has(x)) return false; seen.add(x); }
        for (const f of side) {
          if (info[f.a].r != r || info[f.b].r != r) continue;
          const xa = val(f.a, R), xb = val(f.b, R);
          if (f.type === 'gap' && Math.abs(xa - xb) !== f.v) return false;
          if (f.type === 'cmp' && (f.v === f.a ? xa <= xb : xb <= xa)) return false;
        }
        return true;
      });
      cand[r] = list;
    }
    // Cross-component arc consistency + distinctness against fully-fixed components.
    let changed = true, guard = 0;
    while (changed && guard++ < 50) {
      changed = false;
      for (const f of side) {
        const ra = info[f.a].r, rb = info[f.b].r;
        if (ra === rb) continue;
        const ok = (xa, xb) => f.type === 'gap' ? Math.abs(xa - xb) === f.v : (f.v === f.a ? xa > xb : xb > xa);
        const xbVals = cand[rb].map((R) => val(f.b, R));
        const na = cand[ra].filter((R) => { const xa = val(f.a, R); return xbVals.some((xb) => ok(xa, xb)); });
        if (na.length !== cand[ra].length) { cand[ra] = na; changed = true; }
        const xaVals = cand[ra].map((R) => val(f.a, R));
        const nb = cand[rb].filter((R) => { const xb = val(f.b, R); return xaVals.some((xa) => ok(xa, xb)); });
        if (nb.length !== cand[rb].length) { cand[rb] = nb; changed = true; }
      }
      const taken = new Map();
      for (const r in comps) if (cand[r].length === 1) for (const v of comps[r]) taken.set(val(v, cand[r][0]), r);
      for (const r in comps) {
        if (cand[r].length <= 1) continue;
        const nl = cand[r].filter((R) => comps[r].every((v) => { const t = taken.get(val(v, R)); return t == null || t == r; }));
        if (nl.length !== cand[r].length && nl.length > 0) { cand[r] = nl; changed = true; }
      }
    }
    const dom = [];
    for (let v = 0; v < n; v++) {
      const s = new Set(cand[info[v].r].map((R) => val(v, R)));
      dom.push(Array.from(s).sort((x, y) => x - y));
    }
    return { dom, inconsistent: inconsistent || dom.some((d) => d.length === 0), comp: info.map((F) => F.r) };
  }

  /** Simple summary for UI: per player {min,max,count,exact} */
  function summarize(facts, n) {
    const A = analyze(facts, n);
    return A.dom.map((d) => ({ min: d[0], max: d[d.length - 1], count: d.length, exact: d.length === 1 ? d[0] : null, values: d }));
  }

  // ---------- Bot AI ----------
  const uncertainty = (dom, i, wOwn) => dom.reduce((s, d, v) => s + (v === i ? wOwn : 1) * Math.log2(Math.max(1, d.length)), 0);

  // Hypothetical world sampled from a player's current knowledge.
  function sampleWorld(rng, dom) {
    return dom.map((d) => d[ri(rng, d.length)]);
  }
  function hypoFact(type, a, b, xa, xb) {
    if (a > b) { const t = a; a = b; b = t; const tx = xa; xa = xb; xb = tx; }
    if (type === 'sum') return { type, a, b, v: xa + xb };
    if (type === 'gap') return { type, a, b, v: Math.abs(xa - xb) };
    return { type, a, b, v: xa > xb ? a : b };
  }

  /**
   * Bot i's estimate of (gain - exposure) for meeting j and spending ticket t.
   * Gain: drop in i's uncertainty. Exposure: drop in j's uncertainty about i, judged only from
   * the facts i knows j has (facts from their shared meetings).
   */
  function evalTicket(state, i, j, t, samples) {
    const n = state.players.length, me = state.players[i];
    const a = Math.min(i, j), b = Math.max(i, j);
    if (hasFact(me.facts, t, a, b)) return -1;
    if (t === 'cmp' && !hasFact(me.facts, 'gap', a, b) && !hasFact(me.facts, 'sum', a, b)) {
      // a lone "higher" is weak; still allowed, but scored by the same sampling below
    }
    const base = analyze(me.facts, n);
    const u0 = uncertainty(base.dom, i, 2);
    const shared = me.facts.filter((f) => (f.a === a && f.b === b));
    const e0 = Math.log2(Math.max(1, analyze(shared, n).dom[i].length));
    let gain = 0, expo = 0, cnt = 0;
    for (let k = 0; k < samples; k++) {
      const w = sampleWorld(state.rng, base.dom);
      if (w[i] === w[j]) continue;
      const f = hypoFact(t, i, j, w[i], w[j]);
      const A = analyze(me.facts.concat([f]), n);
      if (A.inconsistent) continue;
      gain += u0 - uncertainty(A.dom, i, 2);
      expo += e0 - Math.log2(Math.max(1, analyze(shared.concat([f]), n).dom[i].length));
      cnt++;
    }
    if (!cnt) return 0;
    return gain / cnt - 0.45 * (expo / cnt);
  }

  function botBestTicket(state, i, j, samples) {
    const me = state.players[i];
    let best = null, bestS = -Infinity;
    for (const t of TICKETS) {
      if (!(me.tickets[t] > 0)) continue;
      const s = evalTicket(state, i, j, t, samples || 4) + state.rng() * 0.05;
      if (s > bestS) { bestS = s; best = t; }
    }
    return { ticket: best, score: bestS };
  }

  /** Bot i's desire to meet each other player (higher = better). -Infinity if impossible. */
  function botDesires(state, i) {
    const out = [];
    const me = state.players[i];
    for (let j = 0; j < state.players.length; j++) {
      if (j === i || ticketsLeft(me) === 0 || ticketsLeft(state.players[j]) === 0) { out.push(-Infinity); continue; }
      out.push(botBestTicket(state, i, j, 3).score);
    }
    return out;
  }

  const ACCEPT = 0.15;

  /**
   * Build the round's pairing. humanChoice: index of the bot the human wants to meet, or null.
   * desires: precomputed matrix (optional). Returns { pairs: [[a,b],...], humanAccepted }.
   */
  function pairRound(state, humanIdx, humanChoice, desires) {
    const n = state.players.length;
    const D = desires || state.players.map((p, i) => (i === humanIdx ? new Array(n).fill(0) : botDesires(state, i)));
    const used = new Set();
    const pairs = [];
    let humanAccepted = false;
    if (humanChoice != null && humanIdx != null) {
      if (D[humanChoice][humanIdx] > ACCEPT && ticketsLeft(state.players[humanIdx]) > 0) {
        pairs.push([humanIdx, humanChoice]); used.add(humanIdx); used.add(humanChoice); humanAccepted = true;
      }
    }
    if (humanIdx != null) used.add(humanIdx);
    const cands = [];
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      if (used.has(a) || used.has(b)) continue;
      if (D[a][b] > ACCEPT && D[b][a] > ACCEPT) cands.push({ a, b, s: D[a][b] + D[b][a] });
    }
    cands.sort((x, y) => y.s - x.s);
    for (const c of cands) {
      if (used.has(c.a) || used.has(c.b)) continue;
      pairs.push([c.a, c.b]); used.add(c.a); used.add(c.b);
    }
    return { pairs, humanAccepted };
  }

  /** Bots that would invite the human this round (their top choice is the human). */
  function invitations(state, humanIdx, D) {
    const inv = [];
    D.forEach((row, i) => {
      if (i === humanIdx) return;
      let best = -Infinity, arg = -1;
      row.forEach((s, j) => { if (s > best) { best = s; arg = j; } });
      if (arg === humanIdx && best > ACCEPT) inv.push(i);
    });
    return inv;
  }

  /** Bot guesses for every player's number. */
  function botGuesses(state, i) {
    const A = analyze(state.players[i].facts, state.players.length);
    return A.dom.map((d) => (d.length ? d[ri(state.rng, d.length)] : 50));
  }

  // ---------- Scoring ----------
  /** guesses[i][v] = player i's guess for player v's number. */
  function score(state, guesses) {
    const n = state.players.length;
    const res = state.players.map((p) => ({ own: false, hits: 0, exposedBy: 0, total: 0 }));
    for (let i = 0; i < n; i++) for (let v = 0; v < n; v++) {
      if (guesses[i][v] !== state.players[v].secret) continue;
      if (v === i) res[i].own = true;
      else { res[i].hits++; res[v].exposedBy++; }
    }
    for (const r of res) r.total = (r.own ? PTS_OWN : 0) + r.hits * PTS_OTHER + r.exposedBy * PTS_EXPOSED;
    const top = Math.max(...res.map((r) => r.total));
    res.forEach((r) => { r.winner = r.total === top; });
    return res;
  }

  const api = {
    LO, HI, TICKETS, START_TICKETS, ROUNDS, PTS_OWN, PTS_OTHER, PTS_EXPOSED, ACCEPT,
    createGame, resolveRoom, makeFact, analyze, summarize, ticketsLeft, hasFact,
    botBestTicket, botDesires, pairRound, invitations, botGuesses, score, evalTicket,
  };
  if (typeof window !== 'undefined') window.SecretNumberEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
