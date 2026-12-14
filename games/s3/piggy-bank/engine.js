/* Piggy Bank — pure engine (no DOM). Works in the browser (window.PiggyBankEngine) and in Node (module.exports). */
(function () {
  'use strict';

  const BANK_LABELS = ['A', 'B', 'C', 'D', 'E'];
  const MIN_ADD = 1, MAX_ADD = 3;

  // How bots believe someone else colours the coins they drop (n coins -> P(b black)).
  // Bots also sample their own drops from this, so the model is self-consistent.
  const PASS_MODEL = {
    0: [1],
    1: [0.5, 0.5],
    2: [0.38, 0.24, 0.38],
    3: [0.32, 0.18, 0.18, 0.32],
  };

  function defaultRng() { return Math.random(); }

  /**
   * createGame({ names: ['You','Ash',...], start: 0, totalPasses: 20 })
   * Player 0 is the human in the UI, but the engine treats everyone the same.
   */
  function createGame(opts) {
    const names = opts.names;
    const n = names.length;
    const start = opts.start == null ? 0 : opts.start;
    const players = names.map((name, i) => ({
      name, score: 0, held: i, caught: 0, rightCalls: 0, wrongCalls: 0, declared: 0,
    }));
    const banks = BANK_LABELS.slice(0, n + 1).map((label, i) => ({
      id: i, label, black: 1, white: 1,
      baseBlack: 1, baseTotal: 2,  // public knowledge since last opening
      adds: [],                     // drops since last opening: {by, n, black}
      history: [],                  // public log entries for UI
    }));
    return {
      players, banks,
      totalPasses: opts.totalPasses || 20,
      passNo: 0,              // completed passes
      phase: 'pass',          // pass -> declare -> suspect -> pass ... -> over
      passer: start,
      bankToPass: n,          // the extra bank starts with the first player
      receiver: null,
      lastFrom: null,         // who passed to the current passer (ping-pong ban)
      activeBank: null,
      declaration: null,      // {by, bank, black}
      lastResult: null,
    };
  }

  function holderOf(st, bankId) {
    if (st.phase === 'pass' && st.bankToPass === bankId) return st.passer;
    if ((st.phase === 'declare' || st.phase === 'suspect') && st.activeBank === bankId) return st.receiver;
    for (let i = 0; i < st.players.length; i++) if (st.players[i].held === bankId || st.players[i].extra === bankId) return i;
    return null;
  }

  function legalTargets(st, p) {
    const out = [];
    for (let i = 0; i < st.players.length; i++) {
      if (i === p) continue;
      if (i === st.lastFrom && st.players.length > 2) continue; // no passing straight back
      out.push(i);
    }
    return out;
  }

  function passBank(st, p, black, white, target) {
    if (st.phase !== 'pass' || p !== st.passer) throw new Error('not your pass');
    if (!Number.isInteger(black) || !Number.isInteger(white) || black < 0 || white < 0) throw new Error('bad coins');
    const n = black + white;
    if (n < MIN_ADD || n > MAX_ADD) throw new Error('must add ' + MIN_ADD + '-' + MAX_ADD + ' coins');
    if (legalTargets(st, p).indexOf(target) < 0) throw new Error('illegal target');
    const bank = st.banks[st.bankToPass];
    bank.black += black; bank.white += white;
    bank.adds.push({ by: p, n, black });
    bank.history.push({ type: 'add', by: p, n, black });
    st.activeBank = bank.id;
    st.receiver = target;
    st.from = p;
    st.bankToPass = null;
    st.phase = 'declare';
    return { bank: bank.id, n, from: p, to: target };
  }

  function declare(st, p, black) {
    if (st.phase !== 'declare' || p !== st.receiver) throw new Error('not your declaration');
    const bank = st.banks[st.activeBank];
    const total = bank.black + bank.white;
    if (!Number.isInteger(black) || black < 0 || black > total) throw new Error('bad declaration');
    st.declaration = { by: p, bank: bank.id, black };
    st.players[p].declared++;
    bank.history.push({ type: 'declare', by: p, black, total });
    st.phase = 'suspect';
    return st.declaration;
  }

  /** suspecters: array of player indices (not the declarer). Resolves and advances. */
  function resolve(st, suspecters) {
    if (st.phase !== 'suspect') throw new Error('not suspicion phase');
    const d = st.declaration;
    const bank = st.banks[d.bank];
    const sus = Array.from(new Set(suspecters)).filter((i) => i !== d.by && i >= 0 && i < st.players.length);
    const wrong = bank.black !== d.black;
    const deltas = st.players.map(() => 0);
    let opened = false;
    if (sus.length) {
      opened = true;
      for (const s of sus) {
        if (wrong) { deltas[s] += 1; st.players[s].rightCalls++; }
        else { deltas[s] -= 1; st.players[s].wrongCalls++; }
      }
      if (wrong) { deltas[d.by] -= 1; st.players[d.by].caught++; }
      // Opening the bank makes its contents public.
      bank.baseBlack = bank.black; bank.baseTotal = bank.black + bank.white; bank.adds = [];
      bank.history.push({ type: 'open', black: bank.black, white: bank.white, wrong, sus: sus.slice() });
    } else {
      bank.history.push({ type: 'trust' });
    }
    deltas.forEach((v, i) => { st.players[i].score += v; });
    const result = { declarer: d.by, bank: bank.id, declared: d.black, suspecters: sus, opened, wrong,
      truth: opened ? { black: bank.black, white: bank.white } : null, deltas };
    st.lastResult = result;

    // Advance: receiver keeps the new bank and passes the one they held before.
    const r = st.receiver;
    const old = st.players[r].held;
    st.players[r].held = bank.id;
    st.passNo++;
    st.declaration = null;
    st.activeBank = null;
    st.lastFrom = st.from;
    if (st.passNo >= st.totalPasses) {
      // The receiver keeps both banks at the end.
      st.players[r].extra = old;
      st.phase = 'over';
      st.passer = null; st.receiver = null;
    } else {
      st.phase = 'pass';
      st.passer = r;
      st.bankToPass = old;
      st.receiver = null;
    }
    return result;
  }

  // ---------- Knowledge ----------
  function convolve(a, b) {
    const out = new Array(a.length + b.length - 1).fill(0);
    for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) out[i + j] += a[i] * b[j];
    return out;
  }
  /** Probability distribution of the bank's black count from `viewer`'s point of view (index = black count). */
  function beliefs(st, viewer, bankId) {
    const bank = st.banks[bankId];
    let dist = [1];
    for (const a of bank.adds) {
      if (a.by === viewer) { const d = new Array(a.n + 1).fill(0); d[a.black] = 1; dist = convolve(dist, d); }
      else dist = convolve(dist, PASS_MODEL[a.n]);
    }
    const out = new Array(bank.baseBlack).fill(0).concat(dist);
    const total = bank.baseTotal + bank.adds.reduce((s, a) => s + a.n, 0);
    while (out.length < total + 1) out.push(0);
    return out;
  }
  function bankTotal(st, bankId) { const b = st.banks[bankId]; return b.black + b.white; }
  /** What `viewer` legitimately knows: public base + own drops + unknown drop counts. */
  function knownSummary(st, viewer, bankId) {
    const bank = st.banks[bankId];
    let knownBlack = bank.baseBlack, knownTotal = bank.baseTotal, unknown = 0;
    for (const a of bank.adds) {
      if (a.by === viewer) { knownBlack += a.black; knownTotal += a.n; } else unknown += a.n;
    }
    return { knownBlack, knownWhite: knownTotal - knownBlack, unknown, total: knownTotal + unknown };
  }

  // ---------- Bots ----------
  function sampleFrom(dist, rng) {
    let r = rng(), acc = 0;
    for (let i = 0; i < dist.length; i++) { acc += dist[i]; if (r < acc) return i; }
    return dist.length - 1;
  }
  function argmax(dist) { let bi = 0; for (let i = 1; i < dist.length; i++) if (dist[i] > dist[bi]) bi = i; return bi; }

  function botAdd(st, p, rng) {
    rng = rng || defaultRng;
    const n = MIN_ADD + Math.floor(rng() * (MAX_ADD - MIN_ADD + 1));
    // More coins = more confusion; lean toward 2-3.
    const nn = rng() < 0.6 ? Math.max(n, 2) : n;
    const black = sampleFrom(PASS_MODEL[nn], rng);
    return { black, white: nn - black };
  }

  function botTarget(st, p, rng) {
    rng = rng || defaultRng;
    const opts = legalTargets(st, p);
    const bankId = st.bankToPass;
    // Prefer whoever knows least about this bank and whoever is leading.
    let best = null, bestScore = -Infinity;
    for (const t of opts) {
      const k = knownSummary(st, t, bankId);
      const s = k.unknown * 0.6 + st.players[t].score * 0.8 + rng() * 1.5;
      if (s > bestScore) { bestScore = s; best = t; }
    }
    return best;
  }

  function botDeclare(st, p) {
    const dist = beliefs(st, p, st.activeBank);
    return argmax(dist);
  }

  /** Returns true if bot p suspects the current declaration. */
  function botSuspect(st, p, rng) {
    rng = rng || defaultRng;
    const d = st.declaration;
    if (!d || d.by === p) return false;
    const dist = beliefs(st, p, d.bank);
    const pWrong = 1 - (dist[d.black] || 0);
    const lagging = st.players[p].score < Math.max.apply(null, st.players.map((x) => x.score)) ? 0.03 : 0;
    const threshold = 0.56 - lagging + (rng() - 0.5) * 0.08;
    return pWrong > threshold;
  }

  // ---------- End ----------
  /** Ranking best -> worst. Tie-break: score, then fewer times caught, then more correct calls. */
  function ranking(st) {
    const idx = st.players.map((_, i) => i);
    const key = (i) => [st.players[i].score, -st.players[i].caught, st.players[i].rightCalls];
    idx.sort((a, b) => { const A = key(a), B = key(b); for (let k = 0; k < A.length; k++) if (A[k] !== B[k]) return B[k] - A[k]; return 0; });
    return idx;
  }
  /** Players eliminated: the last place; anyone fully tied with last place goes too. */
  function eliminated(st) {
    const r = ranking(st);
    const last = r[r.length - 1];
    const same = (a, b) => st.players[a].score === st.players[b].score && st.players[a].caught === st.players[b].caught && st.players[a].rightCalls === st.players[b].rightCalls;
    return r.filter((i) => same(i, last));
  }

  const api = {
    BANK_LABELS, MIN_ADD, MAX_ADD, PASS_MODEL,
    createGame, holderOf, legalTargets, passBank, declare, resolve,
    beliefs, knownSummary, bankTotal, botAdd, botTarget, botDeclare, botSuspect, ranking, eliminated,
  };
  if (typeof window !== 'undefined') window.PiggyBankEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
