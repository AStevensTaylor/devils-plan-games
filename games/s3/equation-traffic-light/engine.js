/*
 * Equation Traffic Light: pure engine (no DOM).
 * Equations are strings over 0-9 + - * / =  ('*' shown as ×, '/' shown as ÷).
 */
(function () {
  'use strict';

  const DIGITS = '0123456789';
  const OPS = '+-*/';
  const SYMBOLS = (DIGITS + OPS + '=').split('');
  const LENGTHS = [6, 7, 8];

  // ---------- Parsing / validation ----------
  /** Tokenise an expression (no '='). Returns array [num, op, num, ...] or an error string. */
  function tokenize(expr) {
    const out = [];
    let i = 0;
    if (!expr.length) return 'empty side';
    while (i < expr.length) {
      let j = i;
      while (j < expr.length && DIGITS.includes(expr[j])) j++;
      if (j === i) return 'an operator needs a number on both sides';
      const s = expr.slice(i, j);
      if (s.length > 1 && s[0] === '0') return 'numbers can\'t start with 0 (like 05)';
      if (s === '0') return 'no lone 0 on the left side';
      out.push(Number(s));
      if (j < expr.length) {
        if (!OPS.includes(expr[j])) return 'unexpected symbol "' + expr[j] + '"';
        out.push(expr[j]);
        j++;
        if (j === expr.length) return 'an operator needs a number on both sides';
      }
      i = j;
    }
    return out;
  }

  /** Evaluate token list with × ÷ before + −, left to right. Returns integer or error string. */
  function evalTokens(t) {
    // first pass: * and /
    const terms = [t[0]];
    const addOps = [];
    for (let k = 1; k < t.length; k += 2) {
      const op = t[k], n = t[k + 1];
      if (op === '*') terms[terms.length - 1] *= n;
      else if (op === '/') {
        const a = terms[terms.length - 1];
        if (n === 0) return 'division by zero';
        if (a % n !== 0) return 'every division must come out whole';
        terms[terms.length - 1] = a / n;
      } else { addOps.push(op); terms.push(n); }
    }
    let v = terms[0];
    for (let k = 0; k < addOps.length; k++) v = addOps[k] === '+' ? v + terms[k + 1] : v - terms[k + 1];
    return v;
  }

  function evalExpr(expr) {
    const t = tokenize(expr);
    if (typeof t === 'string') return t;
    return evalTokens(t);
  }

  /** Check a full equation string of length L. Returns { ok, reason }. */
  function validate(eq, L) {
    if (typeof eq !== 'string') return { ok: false, reason: 'not a string' };
    if (L && eq.length !== L) return { ok: false, reason: 'must be exactly ' + L + ' symbols' };
    for (const c of eq) if (!SYMBOLS.includes(c)) return { ok: false, reason: 'unknown symbol "' + c + '"' };
    const parts = eq.split('=');
    if (parts.length !== 2) return { ok: false, reason: 'use exactly one "="' };
    const [lhs, rhs] = parts;
    if (!lhs.length || !rhs.length) return { ok: false, reason: 'need something on both sides of "="' };
    if (!/^[0-9]+$/.test(rhs)) return { ok: false, reason: 'the right side must be a single number' };
    if (rhs.length > 1 && rhs[0] === '0') return { ok: false, reason: 'numbers can\'t start with 0 (like 05)' };
    const t = tokenize(lhs);
    if (typeof t === 'string') return { ok: false, reason: t };
    if (t.length < 3) return { ok: false, reason: 'the left side needs at least one operator' };
    const v = evalTokens(t);
    if (typeof v === 'string') return { ok: false, reason: v };
    if (v !== Number(rhs)) return { ok: false, reason: 'that doesn\'t compute: left side = ' + v };
    return { ok: true };
  }

  // ---------- Enumeration of all valid equations ----------
  const cache = {};
  function allEquations(L) {
    if (cache[L]) return cache[L];
    const res = [];
    // LHS length m, RHS length L-1-m (>=1)
    for (let m = 3; m <= L - 2; m++) {
      const rl = L - 1 - m;
      const lo = rl === 1 ? 0 : Math.pow(10, rl - 1), hi = Math.pow(10, rl) - 1;
      // build token sequences recursively
      const toks = [];
      const rec = (len) => {
        // need a number now
        for (let d = 1; d <= m - len; d++) {
          const nlo = d === 1 ? 1 : Math.pow(10, d - 1), nhi = Math.pow(10, d) - 1;
          const after = len + d;
          if (after === m) {
            if (toks.length < 2) continue; // need at least one operator
            for (let n = nlo; n <= nhi; n++) {
              toks.push(n);
              const v = evalTokens(toks);
              if (typeof v === 'number' && v >= lo && v <= hi) res.push(toksToStr(toks) + '=' + v);
              toks.pop();
            }
          } else if (after + 2 <= m) {
            for (let n = nlo; n <= nhi; n++) {
              toks.push(n);
              for (const op of OPS) { toks.push(op); rec(after + 1); toks.pop(); }
              toks.pop();
            }
          }
        }
      };
      rec(0);
    }
    cache[L] = res;
    return res;
  }
  function toksToStr(t) { let s = ''; for (const x of t) s += x; return s; }

  // ---------- Feedback (Wordle-style duplicate handling) ----------
  /** Returns string of 'g' (right place), 'y' (in equation, wrong place), 'r' (not in equation / no copies left). */
  function feedback(guess, secret) {
    const L = secret.length;
    const fb = new Array(L).fill('r');
    const left = {};
    for (let i = 0; i < L; i++) {
      if (guess[i] === secret[i]) fb[i] = 'g';
      else left[secret[i]] = (left[secret[i]] || 0) + 1;
    }
    for (let i = 0; i < L; i++) {
      if (fb[i] === 'g') continue;
      const c = guess[i];
      if (left[c] > 0) { fb[i] = 'y'; left[c]--; }
    }
    return fb.join('');
  }

  function consistent(cand, history) {
    for (const h of history) if (feedback(h.guess, cand) !== h.fb) return false;
    return true;
  }

  /** Best-known status per symbol from a history: 'g' > 'y' > 'r'. */
  function keyStatus(history) {
    const rank = { r: 1, y: 2, g: 3 };
    const st = {};
    for (const h of history) for (let i = 0; i < h.guess.length; i++) {
      const c = h.guess[i], f = h.fb[i];
      if (!st[c] || rank[f] > rank[st[c]]) st[c] = f;
    }
    return st;
  }

  // ---------- RNG ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const pickR = (arr, rng) => arr[Math.floor(rng() * arr.length)];
  function sample(arr, n, rng) {
    if (arr.length <= n) return arr.slice();
    const out = new Set();
    while (out.size < n) out.add(arr[Math.floor(rng() * arr.length)]);
    return Array.from(out);
  }

  /** Pick a secret equation. Bots prefer equations with at least two operators or a 2+ digit answer (harder). */
  function randomSecret(L, rng) {
    rng = rng || Math.random;
    const all = allEquations(L);
    for (let k = 0; k < 20; k++) {
      const e = pickR(all, rng);
      const ops = (e.match(/[-+*/]/g) || []).length;
      if (ops >= 2 || e.split('=')[1].length >= 2) return e;
    }
    return pickR(all, rng);
  }

  // ---------- Bot ----------
  const LEVELS = ['easy', 'normal', 'hard'];
  // How carefully each level reads the clues (probability that a given deduction is remembered).
  const SKILL = {
    easy: { green: 0.8, absent: 0.55, has: 0.6, notat: 0.3 },
    normal: { green: 1, absent: 0.8, has: 0.85, notat: 0.55 },
  };
  function relaxedOk(e, cons) {
    for (const c of cons) {
      if (c.t === 'at') { if (e[c.i] !== c.c) return false; }
      else if (c.t === 'notat') { if (e[c.i] === c.c) return false; }
      else if (c.t === 'has') { if (e.indexOf(c.c) < 0) return false; }
      else if (c.t === 'absent') { if (e.indexOf(c.c) >= 0) return false; }
    }
    return true;
  }
  /**
   * createBot(L, level, rng) -> { nextGuess(), observe(guess, fb), candidates() }
   * easy / normal: reason like a person, keeping each deduction (green spot, missing symbol,
   *   present symbol, "not here") only with some probability, then guess a random equation that
   *   fits what it remembers.
   * hard: perfect deduction plus an information-maximising choice (entropy over a sample).
   */
  function createBot(L, level, rng) {
    rng = rng || Math.random;
    const all = allEquations(L);
    let cands = all.slice(); // exact candidates (used by hard, and as a sanity floor)
    const cons = [];
    const tried = new Set();
    let openers = all.filter((e) => new Set(e).size === L && (e.match(/[-+*\/]/g) || []).length >= 2);
    if (!openers.length) openers = all.filter((e) => new Set(e).size === L);
    const sk = SKILL[level];

    function entropyPick(pool, secrets) {
      let best = null, bestScore = -1;
      for (const g of pool) {
        const counts = new Map();
        for (const s of secrets) { const f = feedback(g, s); counts.set(f, (counts.get(f) || 0) + 1); }
        let H = 0; const n = secrets.length;
        for (const c of counts.values()) { const p = c / n; H -= p * Math.log2(p); }
        if (secrets.includes(g)) H += 0.05; // slight bonus for a guess that could win
        if (H > bestScore) { bestScore = H; best = g; }
      }
      return best;
    }

    return {
      level,
      nextGuess() {
        let g;
        if (!tried.size) g = pickR(level === 'easy' ? all : openers, rng);
        else if (level === 'hard') {
          if (cands.length <= 2) g = pickR(cands, rng);
          else g = entropyPick(sample(cands, 150, rng), sample(cands, 400, rng));
        } else {
          let pool = all.filter((e) => !tried.has(e) && relaxedOk(e, cons));
          if (!pool.length) pool = cands.filter((e) => !tried.has(e));
          if (!pool.length) pool = all.filter((e) => !tried.has(e));
          g = pickR(pool, rng);
        }
        return g;
      },
      observe(guess, fb) {
        tried.add(guess);
        cands = cands.filter((e) => feedback(guess, e) === fb);
        if (!sk) return;
        for (let i = 0; i < guess.length; i++) {
          const c = guess[i];
          if (fb[i] === 'g') { if (rng() < sk.green) cons.push({ t: 'at', i, c }); }
          else if (fb[i] === 'y') {
            if (rng() < sk.has) cons.push({ t: 'has', c });
            if (rng() < sk.notat) cons.push({ t: 'notat', i, c });
          } else {
            let elsewhere = false;
            for (let j = 0; j < guess.length; j++) if (guess[j] === c && fb[j] !== 'r') elsewhere = true;
            if (!elsewhere) { if (rng() < sk.absent) cons.push({ t: 'absent', c }); }
            else if (rng() < sk.notat) cons.push({ t: 'notat', i, c });
          }
        }
      },
      candidates: () => cands.length,
    };
  }

  // ---------- Match state ----------
  /**
   * newGame({ L, maxRounds, first }) -> state
   * players 0 and 1; player p guesses the secret of player 1-p.
   */
  function newGame(opts) {
    return {
      L: opts.L || 8,
      maxRounds: opts.maxRounds || 8,
      first: opts.first || 0,
      secrets: [opts.secrets[0], opts.secrets[1]],
      history: [[], []], // history[p] = guesses made BY p
      solved: [false, false],
      round: 1,
      turnInRound: 0,
      over: false,
      result: null,
    };
  }
  const current = (g) => (g.turnInRound === 0 ? g.first : 1 - g.first);

  function bestRow(hist) {
    let best = { g: 0, y: 0 };
    for (const h of hist) {
      const gN = (h.fb.match(/g/g) || []).length, yN = (h.fb.match(/y/g) || []).length;
      if (gN > best.g || (gN === best.g && yN > best.y)) best = { g: gN, y: yN };
    }
    return best;
  }

  /** Apply guess by the current player. Returns { fb } or { error }. */
  function applyGuess(g, guess) {
    if (g.over) return { error: 'game over' };
    const v = validate(guess, g.L);
    if (!v.ok) return { error: v.reason };
    const p = current(g);
    const fb = feedback(guess, g.secrets[1 - p]);
    g.history[p].push({ guess, fb });
    if (fb === 'g'.repeat(g.L)) g.solved[p] = true;
    if (g.turnInRound === 0) g.turnInRound = 1;
    else {
      // end of round
      if (g.solved[0] || g.solved[1] || g.round >= g.maxRounds) finish(g);
      else { g.round++; g.turnInRound = 0; }
    }
    return { fb, player: p, solved: g.solved[p] };
  }

  function finish(g) {
    g.over = true;
    if (g.solved[0] && g.solved[1]) g.result = { winner: null, reason: 'both' };
    else if (g.solved[0]) g.result = { winner: 0, reason: 'solved' };
    else if (g.solved[1]) g.result = { winner: 1, reason: 'solved' };
    else {
      const b0 = bestRow(g.history[0]), b1 = bestRow(g.history[1]);
      let w = null;
      if (b0.g !== b1.g) w = b0.g > b1.g ? 0 : 1;
      else if (b0.y !== b1.y) w = b0.y > b1.y ? 0 : 1;
      g.result = { winner: w, reason: 'closest', best: [b0, b1] };
    }
  }

  const API = {
    SYMBOLS, LENGTHS, LEVELS,
    tokenize, evalExpr, validate, allEquations, feedback, consistent, keyStatus,
    mulberry32, randomSecret, createBot, newGame, applyGuess, current, bestRow,
  };
  if (typeof window !== 'undefined') window.EqTrafficEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
