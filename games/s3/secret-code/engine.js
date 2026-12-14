/* Secret Code — pure puzzle generator, checker and bot timing model (no DOM). */
(function () {
  'use strict';

  const SHAPES = ['circle', 'triangle', 'square', 'star'];
  const SHAPE_GLYPH = { circle: '●', triangle: '▲', square: '■', star: '★' };
  const COLORS = ['red', 'blue', 'green', 'yellow'];
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const VOWELS = 'AEIOU';
  const ORD = ['1st (lowest)', '2nd', '3rd', '4th (highest)'];
  const ORD_SHORT = ['1st', '2nd', '3rd', '4th'];
  const ROUNDS = 3;
  const MIN_CLUES = 5, MAX_CLUES = 6;
  const LOCKOUT = 15; // seconds locked out after a wrong buzz

  // ---------- RNG ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const ri = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
  const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
  function shuffle(rng, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // ---------- Deck ----------
  /** 26 cards: numbers 1..26, letters A..Z scrambled across numbers, balanced shapes and colours. */
  function makeDeck(rng) {
    const letters = shuffle(rng, LETTERS);
    const shapes = shuffle(rng, Array.from({ length: 26 }, (_, i) => SHAPES[i % 4]));
    const colors = shuffle(rng, Array.from({ length: 26 }, (_, i) => COLORS[i % 4]));
    return Array.from({ length: 26 }, (_, i) => ({ n: i + 1, letter: letters[i], shape: shapes[i], color: colors[i] }));
  }

  // All C(26,4) = 14950 ascending index sets.
  let ALL = null;
  function allSets() {
    if (ALL) return ALL;
    ALL = [];
    for (let a = 0; a < 26; a++) for (let b = a + 1; b < 26; b++) for (let c = b + 1; c < 26; c++) for (let d = c + 1; d < 26; d++) ALL.push([a, b, c, d]);
    return ALL;
  }

  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const plural = (k, word) => k + ' ' + word + (k === 1 ? '' : 's');
  const isVowel = (l) => VOWELS.indexOf(l) >= 0;

  // ---------- Clue generators ----------
  // Each generator takes (rng, cards) where cards is the TARGET set (4 card objects, ascending)
  // and returns a clue { key, text, test(cards) } that is TRUE for the target, or null.
  const GEN = [
    function posColor(rng, t) {
      const i = ri(rng, 0, 3);
      if (rng() < 0.7) {
        const c = t[i].color;
        return { key: 'pc' + i, text: 'The ' + ORD[i] + ' card is ' + c + '.', test: (s) => s[i].color === c };
      }
      const c = pick(rng, COLORS.filter((x) => x !== t[i].color));
      return { key: 'pc' + i, text: 'The ' + ORD[i] + ' card is not ' + c + '.', test: (s) => s[i].color !== c };
    },
    function posShape(rng, t) {
      const i = ri(rng, 0, 3);
      if (rng() < 0.7) {
        const sh = t[i].shape;
        return { key: 'ps' + i, text: 'The ' + ORD[i] + ' card is a ' + sh + '.', test: (s) => s[i].shape === sh };
      }
      const sh = pick(rng, SHAPES.filter((x) => x !== t[i].shape));
      return { key: 'ps' + i, text: 'The ' + ORD[i] + ' card is not a ' + sh + '.', test: (s) => s[i].shape !== sh };
    },
    function colorCount(rng, t) {
      const c = pick(rng, COLORS);
      const k = t.filter((x) => x.color === c).length;
      return { key: 'cc' + c, text: k === 0 ? 'No card is ' + c + '.' : 'Exactly ' + plural(k, 'card') + ' ' + (k === 1 ? 'is ' : 'are ') + c + '.', test: (s) => s.filter((x) => x.color === c).length === k };
    },
    function shapeCount(rng, t) {
      const sh = pick(rng, SHAPES);
      const k = t.filter((x) => x.shape === sh).length;
      return { key: 'sc' + sh, text: k === 0 ? 'No card is a ' + sh + '.' : 'Exactly ' + plural(k, 'card') + ' ' + (k === 1 ? 'is a ' + sh : 'are ' + sh + 's') + '.', test: (s) => s.filter((x) => x.shape === sh).length === k };
    },
    function distinctColors(rng, t) {
      const k = new Set(t.map((x) => x.color)).size;
      return { key: 'dc', text: k === 1 ? 'All four cards are the same colour.' : k === 4 ? 'All four cards are different colours.' : 'The four cards show exactly ' + k + ' different colours.', test: (s) => new Set(s.map((x) => x.color)).size === k };
    },
    function distinctShapes(rng, t) {
      const k = new Set(t.map((x) => x.shape)).size;
      return { key: 'ds', text: k === 1 ? 'All four cards are the same shape.' : k === 4 ? 'All four cards are different shapes.' : 'The four cards show exactly ' + k + ' different shapes.', test: (s) => new Set(s.map((x) => x.shape)).size === k };
    },
    function neighbourColor(rng, t) {
      const same = t.some((x, i) => i > 0 && t[i - 1].color === x.color);
      const f = (s) => s.some((x, i) => i > 0 && s[i - 1].color === x.color);
      return same
        ? { key: 'nc', text: 'At least two neighbouring cards share a colour.', test: f }
        : { key: 'nc', text: 'No two neighbouring cards share a colour.', test: (s) => !f(s) };
    },
    function neighbourShape(rng, t) {
      const same = t.some((x, i) => i > 0 && t[i - 1].shape === x.shape);
      const f = (s) => s.some((x, i) => i > 0 && s[i - 1].shape === x.shape);
      return same
        ? { key: 'ns', text: 'At least two neighbouring cards share a shape.', test: f }
        : { key: 'ns', text: 'No two neighbouring cards share a shape.', test: (s) => !f(s) };
    },
    function sumRange(rng, t) {
      const sum = t.reduce((a, x) => a + x.n, 0);
      const w = ri(rng, 6, 12);
      const lo = Math.max(10, sum - ri(rng, 0, w - 1));
      const hi = Math.min(98, lo + w - 1);
      return { key: 'sum', text: 'The four numbers add up to between ' + lo + ' and ' + hi + '.', test: (s) => { const v = s[0].n + s[1].n + s[2].n + s[3].n; return v >= lo && v <= hi; } };
    },
    function sumParity(rng, t) {
      const odd = t.reduce((a, x) => a + x.n, 0) % 2;
      return { key: 'sump', text: 'The sum of the four numbers is ' + (odd ? 'odd' : 'even') + '.', test: (s) => (s[0].n + s[1].n + s[2].n + s[3].n) % 2 === odd };
    },
    function span(rng, t) {
      const d = t[3].n - t[0].n;
      if (rng() < 0.5) {
        const D = Math.min(25, d + ri(rng, 0, 3));
        return { key: 'span', text: 'The highest number minus the lowest is at most ' + D + '.', test: (s) => s[3].n - s[0].n <= D };
      }
      const D = Math.max(3, d - ri(rng, 0, 3));
      return { key: 'span', text: 'The highest number minus the lowest is at least ' + D + '.', test: (s) => s[3].n - s[0].n >= D };
    },
    function posNumber(rng, t) {
      const i = ri(rng, 0, 3);
      const v = t[i].n;
      if (rng() < 0.5) {
        const lim = Math.min(26, v + ri(rng, 0, 3));
        return { key: 'pn' + i, text: 'The ' + ORD[i] + ' card is ' + lim + ' or lower.', test: (s) => s[i].n <= lim };
      }
      const lim = Math.max(1, v - ri(rng, 0, 3));
      return { key: 'pn' + i, text: 'The ' + ORD[i] + ' card is ' + lim + ' or higher.', test: (s) => s[i].n >= lim };
    },
    function posParity(rng, t) {
      const i = ri(rng, 0, 3);
      const odd = t[i].n % 2;
      return { key: 'pp' + i, text: 'The ' + ORD[i] + ' card has an ' + (odd ? 'odd' : 'even') + ' number.', test: (s) => s[i].n % 2 === odd };
    },
    function evenCount(rng, t) {
      const k = t.filter((x) => x.n % 2 === 0).length;
      return { key: 'ec', text: k === 0 ? 'All four numbers are odd.' : k === 4 ? 'All four numbers are even.' : 'Exactly ' + k + ' of the four numbers ' + (k === 1 ? 'is' : 'are') + ' even.', test: (s) => s.filter((x) => x.n % 2 === 0).length === k };
    },
    function vowelCount(rng, t) {
      const k = t.filter((x) => isVowel(x.letter)).length;
      return { key: 'vc', text: k === 0 ? 'None of the four letters is a vowel (A, E, I, O, U).' : 'Exactly ' + k + ' of the four letters ' + (k === 1 ? 'is a vowel' : 'are vowels') + ' (A, E, I, O, U).', test: (s) => s.filter((x) => isVowel(x.letter)).length === k };
    },
    function letterOrder(rng, t) {
      const f = (s) => s[0].letter < s[1].letter && s[1].letter < s[2].letter && s[2].letter < s[3].letter;
      return f(t)
        ? { key: 'lo', text: 'Read from lowest to highest number, the letters are in alphabetical order.', test: f }
        : { key: 'lo', text: 'Read from lowest to highest number, the letters are NOT in alphabetical order.', test: (s) => !f(s) };
    },
    function posLetterHalf(rng, t) {
      const i = ri(rng, 0, 3);
      const first = t[i].letter <= 'M';
      return { key: 'pl' + i, text: 'The ' + ORD[i] + " card's letter is in " + (first ? 'A–M' : 'N–Z') + '.', test: (s) => (s[i].letter <= 'M') === first };
    },
    function letterPair(rng, t) {
      // "One of the cards is letter X or Y" (one true, one decoy)
      const real = pick(rng, t).letter;
      const decoy = pick(rng, LETTERS.filter((l) => !t.some((x) => x.letter === l)));
      const pair = rng() < 0.5 ? [real, decoy] : [decoy, real];
      return { key: 'lp', text: 'The code contains the letter ' + pair[0] + ' or the letter ' + pair[1] + ' (or both).', test: (s) => s.some((x) => x.letter === pair[0] || x.letter === pair[1]) };
    },
    function consecutive(rng, t) {
      const f = (s) => s.some((x, i) => i > 0 && x.n - s[i - 1].n === 1);
      return f(t)
        ? { key: 'cons', text: 'At least two of the numbers are consecutive (e.g. 7 and 8).', test: f }
        : { key: 'cons', text: 'No two of the numbers are consecutive.', test: (s) => !f(s) };
    },
    function endsColor(rng, t) {
      const same = t[0].color === t[3].color;
      return { key: 'ec2', text: 'The 1st and 4th cards are ' + (same ? 'the same colour' : 'different colours') + '.', test: (s) => (s[0].color === s[3].color) === same };
    },
    function endsShape(rng, t) {
      const same = t[0].shape === t[3].shape;
      return { key: 'es2', text: 'The 1st and 4th cards are ' + (same ? 'the same shape' : 'different shapes') + '.', test: (s) => (s[0].shape === s[3].shape) === same };
    },
  ];

  const cardsOf = (deck, idx) => idx.map((i) => deck[i]);

  /**
   * Build one puzzle: a deck plus 5-6 clues with exactly ONE ascending 4-card set satisfying all of them,
   * and every clue necessary (dropping any one clue allows another answer).
   */
  function generatePuzzle(rng, opts) {
    rng = rng || Math.random;
    opts = opts || {};
    const sets = allSets();
    for (let attempt = 0; attempt < 400; attempt++) {
      const deck = makeDeck(rng);
      const cardSets = sets.map((idx) => cardsOf(deck, idx));
      const targetI = Math.floor(rng() * sets.length);
      const target = cardSets[targetI];
      let cand = cardSets.map((_, i) => i);
      const clues = [];
      const usedKeys = new Set();
      for (let tries = 0; tries < 80 && cand.length > 1 && clues.length < MAX_CLUES + 2; tries++) {
        const g = pick(rng, GEN);
        const clue = g(rng, target);
        if (!clue || usedKeys.has(clue.key)) continue;
        if (!clue.test(target)) continue; // safety
        const next = cand.filter((i) => clue.test(cardSets[i]));
        // Avoid clues that are too weak or that crack the puzzle almost alone early on.
        if (next.length === cand.length) continue;
        if (clues.length < 2 && next.length < cand.length * 0.15) continue;
        cand = next;
        clues.push(clue); usedKeys.add(clue.key);
      }
      if (cand.length !== 1) continue;
      // Remove redundant clues.
      let changed = true;
      while (changed) {
        changed = false;
        for (let k = 0; k < clues.length; k++) {
          const others = clues.filter((_, j) => j !== k);
          if (countSolutions(cardSets, others) === 1) { clues.splice(k, 1); changed = true; break; }
        }
      }
      if (clues.length < MIN_CLUES || clues.length > MAX_CLUES) continue;
      // Shuffle clue order so the strongest one isn't always first.
      const finalClues = shuffle(rng, clues).map((c, i) => ({ id: i, text: c.text, test: c.test }));
      return { deck, clues: finalClues, solution: sets[targetI].slice(), attempts: attempt + 1 };
    }
    throw new Error('puzzle generation failed');
  }

  function countSolutions(cardSets, clues, limit) {
    let n = 0;
    for (const s of cardSets) {
      if (clues.every((c) => c.test(s))) { n++; if (limit && n >= limit) return n; }
    }
    return n;
  }

  /** All solutions of a puzzle (for verification). */
  function solve(puzzle) {
    const out = [];
    for (const idx of allSets()) {
      const s = cardsOf(puzzle.deck, idx);
      if (puzzle.clues.every((c) => c.test(s))) out.push(idx);
    }
    return out;
  }

  /** Normalise a pick (array of card indices). Returns sorted copy or null if invalid. */
  function normalise(picks) {
    if (!Array.isArray(picks) || picks.length !== 4) return null;
    const s = picks.slice().sort((a, b) => a - b);
    for (let i = 0; i < 4; i++) {
      if (!Number.isInteger(s[i]) || s[i] < 0 || s[i] > 25) return null;
      if (i > 0 && s[i] === s[i - 1]) return null;
    }
    return s;
  }

  /** Check a guess. Returns { ok, failed: [clue ids that the guess breaks] }. */
  function checkGuess(puzzle, picks) {
    const s = normalise(picks);
    if (!s) return { ok: false, failed: [], invalid: true };
    const cards = cardsOf(puzzle.deck, s);
    const failed = puzzle.clues.filter((c) => !c.test(cards)).map((c) => c.id);
    return { ok: failed.length === 0, failed };
  }

  /** A plausible wrong guess for a bot: a set breaking exactly one clue if possible. */
  function nearMiss(puzzle, rng) {
    rng = rng || Math.random;
    const sets = allSets();
    const sol = puzzle.solution.join(',');
    const pool = [];
    for (let i = 0; i < 3000; i++) {
      const idx = sets[Math.floor(rng() * sets.length)];
      if (idx.join(',') === sol) continue;
      const s = cardsOf(puzzle.deck, idx);
      const fails = puzzle.clues.filter((c) => !c.test(s)).length;
      if (fails === 1) return idx.slice();
      if (fails === 2) pool.push(idx);
    }
    if (pool.length) return pool[0].slice();
    let idx;
    do { idx = sets[Math.floor(rng() * sets.length)]; } while (idx.join(',') === sol);
    return idx.slice();
  }

  // ---------- Bot timing model ----------
  const DIFFICULTY = {
    easy: { base: 220, label: 'Relaxed' },
    normal: { base: 150, label: 'Normal' },
    hard: { base: 95, label: 'Sharp' },
  };

  function makeBots(names, rng) {
    rng = rng || Math.random;
    return names.map((name) => ({ name, skill: 0.8 + rng() * 0.45, safe: false }));
  }

  /**
   * Plan when each active bot will buzz this round (seconds of puzzle time).
   * Returns [{ bot, events: [{ t, kind: 'wrong'|'right' }] }]; events sorted by t.
   */
  function planBots(bots, puzzle, difficulty, rng) {
    rng = rng || Math.random;
    const base = (DIFFICULTY[difficulty] || DIFFICULTY.normal).base;
    const clueFactor = 1 + 0.12 * (puzzle.clues.length - 5);
    return bots.filter((b) => !b.safe).map((bot) => {
      // log-normal-ish spread around base * skill
      const noise = Math.exp((rng() + rng() + rng() - 1.5) * 0.55);
      let solveAt = Math.max(30, base * bot.skill * clueFactor * noise);
      const events = [];
      if (rng() < 0.3) {
        const wt = Math.max(15, solveAt * (0.45 + rng() * 0.4));
        events.push({ t: Math.round(wt), kind: 'wrong' });
        solveAt = Math.max(solveAt, wt + LOCKOUT + 5);
      }
      events.push({ t: Math.round(solveAt), kind: 'right' });
      return { bot, events };
    });
  }

  const api = {
    SHAPES, SHAPE_GLYPH, COLORS, ORD, ORD_SHORT, ROUNDS, LOCKOUT, DIFFICULTY, MIN_CLUES, MAX_CLUES,
    mulberry32, makeDeck, allSets, generatePuzzle, solve, checkGuess, normalise, nearMiss, makeBots, planBots, cap,
  };
  if (typeof window !== 'undefined') window.SecretCodeEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
