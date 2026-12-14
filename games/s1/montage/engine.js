/*
 * Montage — pure game logic + bot AI (no DOM).
 * Cooperative memory game: a slideshow of composite portraits. Each round contains exactly one
 * portrait that repeats an earlier one. Someone must buzz while the repeat is on screen; the first
 * correct buzzer earns a Piece. Wrong buzzes are team strikes (10 = failure). If the repeat passes
 * with nobody buzzing, the whole match fails at once.
 */
(function () {
  'use strict';

  // ---------- Face feature space ----------
  // Every portrait is a combination of these features. "subtle" features are easy to overlook.
  const FEATURES = [
    { key: 'shape', n: 3, subtle: false },
    { key: 'skin', n: 5, subtle: false },
    { key: 'hair', n: 6, subtle: false },
    { key: 'hairColor', n: 5, subtle: false },
    { key: 'eyes', n: 4, subtle: true },
    { key: 'brows', n: 3, subtle: true },
    { key: 'nose', n: 3, subtle: true },
    { key: 'mouth', n: 4, subtle: true },
    { key: 'extra', n: 6, subtle: false },
    { key: 'shirt', n: 5, subtle: false },
  ];
  const FEATURE_KEYS = FEATURES.map((f) => f.key);

  const DIFFICULTIES = {
    normal: {
      label: 'Normal', slideMs: 3000, rounds: 5, maxStrikes: 10,
      minLen: 8, maxLen: 16, minLag: 3, lureRate: 0.35, subtleLureBias: 0.5,
      botSkill: [0.62, 0.82],
    },
    hard: {
      label: 'Hard', slideMs: 2200, rounds: 5, maxStrikes: 10,
      minLen: 10, maxLen: 20, minLag: 4, lureRate: 0.5, subtleLureBias: 0.75,
      botSkill: [0.55, 0.75],
    },
  };

  const faceKey = (f) => FEATURE_KEYS.map((k) => f[k]).join('-');
  const faceDiff = (a, b) => FEATURE_KEYS.reduce((n, k) => n + (a[k] !== b[k] ? 1 : 0), 0);
  const diffKeys = (a, b) => FEATURE_KEYS.filter((k) => a[k] !== b[k]);

  function randInt(rng, n) { return Math.floor(rng() * n); }

  function randomFace(rng) {
    const f = {};
    for (const ft of FEATURES) f[ft.key] = randInt(rng, ft.n);
    return f;
  }

  /** Copy of `base` with `count` features changed (subtle features preferred with probability `subtleBias`). */
  function mutateFace(rng, base, count, subtleBias) {
    const f = Object.assign({}, base);
    const used = new Set();
    for (let i = 0; i < count; i++) {
      let pool = FEATURES.filter((ft) => !used.has(ft.key));
      const subtle = pool.filter((ft) => ft.subtle);
      if (subtle.length && rng() < subtleBias) pool = subtle;
      const ft = pool[randInt(rng, pool.length)];
      used.add(ft.key);
      let v = randInt(rng, ft.n - 1);
      if (v >= base[ft.key]) v++;
      f[ft.key] = v;
    }
    return f;
  }

  /**
   * Generate one round's slideshow. The last slide is an exact copy of slides[origIndex];
   * every other slide is unique. Some slides are "lures": near-copies of an earlier slide.
   */
  function generateRound(rng, cfg) {
    const len = cfg.minLen + randInt(rng, cfg.maxLen - cfg.minLen + 1); // total slides incl. repeat
    const dupIndex = len - 1;
    const origIndex = randInt(rng, dupIndex - cfg.minLag + 1); // lag >= minLag
    const slides = [];
    const keys = new Set();
    for (let i = 0; i < dupIndex; i++) {
      let face = null;
      for (let tries = 0; tries < 200 && !face; tries++) {
        let cand;
        let lureOf = -1;
        if (i > 0 && rng() < cfg.lureRate) {
          lureOf = randInt(rng, i);
          cand = mutateFace(rng, slides[lureOf].face, rng() < 0.75 ? 1 : 2, cfg.subtleLureBias);
        } else {
          cand = randomFace(rng);
        }
        const k = faceKey(cand);
        if (!keys.has(k)) { keys.add(k); face = cand; slides.push({ face: cand, lureOf }); }
      }
      if (!face) throw new Error('could not generate unique face');
    }
    slides.push({ face: Object.assign({}, slides[origIndex].face), lureOf: -1, repeatOf: origIndex });
    return { slides, dupIndex, origIndex };
  }

  // ---------- Game state ----------
  /**
   * createGame({ names: ['You','Ash',...], bots: [false,true,...], difficulty: 'normal', rng })
   */
  function createGame(opts) {
    const rng = opts.rng || Math.random;
    const cfg = DIFFICULTIES[opts.difficulty] || DIFFICULTIES.normal;
    const n = opts.names.length;
    const players = opts.names.map((name, i) => ({
      name,
      bot: !!(opts.bots && opts.bots[i]),
      pieces: 0,
      skill: cfg.botSkill[0] + rng() * (cfg.botSkill[1] - cfg.botSkill[0]),
      speed: 0.85 + rng() * 0.3, // reaction multiplier
      wrong: 0,
    }));
    return {
      cfg, difficulty: opts.difficulty in DIFFICULTIES ? opts.difficulty : 'normal',
      players, n,
      round: -1, // index of current round
      roundData: null,
      pos: -1, // index of the slide on screen
      strikes: 0,
      buzzed: [], // players who already buzzed on this slide
      slideOver: true,
      phase: 'ready', // ready | playing | roundWon | failed | won
      failReason: null,
      roundWinners: [],
      totalSlides: 0,
    };
  }

  function startRound(state, rng) {
    if (state.phase === 'failed' || state.phase === 'won') throw new Error('game over');
    state.round++;
    state.roundData = generateRound(rng || Math.random, state.cfg);
    state.pos = -1;
    state.phase = 'playing';
    state.slideOver = true;
    return state.roundData;
  }

  /** Advance to the next slide. Returns { face, index }. */
  function nextSlide(state) {
    if (state.phase !== 'playing') throw new Error('not playing');
    if (!state.slideOver) throw new Error('previous slide not ended');
    if (state.pos >= state.roundData.slides.length - 1) throw new Error('no more slides');
    state.pos++;
    state.buzzed = [];
    state.slideOver = false;
    state.totalSlides++;
    return { face: state.roundData.slides[state.pos].face, index: state.pos };
  }

  const isRepeat = (state) => state.pos === state.roundData.dupIndex;

  /**
   * Player p buzzes on the current slide.
   * Returns { result: 'correct'|'wrong'|'ignored', origIndex?, strikes, failed }.
   */
  function buzz(state, p) {
    if (state.phase !== 'playing' || state.slideOver || state.buzzed.includes(p)) {
      return { result: 'ignored', strikes: state.strikes, failed: state.phase === 'failed' };
    }
    state.buzzed.push(p);
    if (isRepeat(state)) {
      state.players[p].pieces++;
      state.roundWinners.push(p);
      state.slideOver = true;
      state.phase = state.round >= state.cfg.rounds - 1 ? 'won' : 'roundWon';
      return { result: 'correct', origIndex: state.roundData.origIndex, strikes: state.strikes, failed: false };
    }
    state.strikes++;
    state.players[p].wrong++;
    if (state.strikes >= state.cfg.maxStrikes) {
      state.phase = 'failed';
      state.failReason = 'strikes';
      state.slideOver = true;
    }
    return { result: 'wrong', strikes: state.strikes, failed: state.phase === 'failed' };
  }

  /** The current slide's time ran out. Returns { missed } (missed => match failed). */
  function endSlide(state) {
    if (state.slideOver) return { missed: false };
    state.slideOver = true;
    if (isRepeat(state)) {
      state.phase = 'failed';
      state.failReason = 'missed';
      return { missed: true, origIndex: state.roundData.origIndex };
    }
    return { missed: false };
  }

  // ---------- Bot AI ----------
  /**
   * Each bot decides (secretly) whether and when to buzz on the current slide.
   * Real repeats: recognised with probability based on skill and how long ago the original was.
   * Non-repeats: false alarm chance grows with similarity to an earlier slide (lures), and shrinks
   * as the team piles up strikes (bots get careful). Returns [{ p, t }] sorted by t (ms).
   */
  function planBuzzes(state, rng) {
    rng = rng || Math.random;
    const cfg = state.cfg;
    const rd = state.roundData;
    const cur = rd.slides[state.pos].face;
    const repeat = isRepeat(state);
    const caution = Math.max(0.15, 1 - state.strikes / (cfg.maxStrikes + 1)); // 1 → ~0.1
    let bestDiff = 99, subtleOnly = false;
    if (!repeat) {
      for (let i = 0; i < state.pos; i++) {
        const d = faceDiff(cur, rd.slides[i].face);
        if (d < bestDiff) {
          bestDiff = d;
          subtleOnly = diffKeys(cur, rd.slides[i].face).every((k) => FEATURES.find((f) => f.key === k).subtle);
        }
      }
    }
    const lag = repeat ? state.pos - rd.origIndex : 0;
    const out = [];
    state.players.forEach((pl, p) => {
      if (!pl.bot) return;
      let t;
      if (repeat) {
        // memory decays with lag and with how many faces were seen this round
        const decay = Math.max(0.45, 1 - 0.025 * lag - 0.006 * state.pos);
        const pr = Math.min(0.95, pl.skill * decay + 0.08);
        if (rng() >= pr) return;
        t = (550 + rng() * 0.55 * cfg.slideMs) * pl.speed;
      } else {
        let pf;
        if (bestDiff === 1) pf = subtleOnly ? 0.075 : 0.03;
        else if (bestDiff === 2) pf = subtleOnly ? 0.025 : 0.01;
        else pf = 0.002;
        pf *= (1.6 - pl.skill) * caution;
        if (rng() >= pf) return;
        t = (700 + rng() * 0.6 * cfg.slideMs) * pl.speed;
      }
      out.push({ p, t: Math.min(t, cfg.slideMs - 120) });
    });
    out.sort((a, b) => a.t - b.t);
    return out;
  }

  const Engine = {
    FEATURES, FEATURE_KEYS, DIFFICULTIES,
    faceKey, faceDiff, diffKeys, randomFace, mutateFace, generateRound,
    createGame, startRound, nextSlide, buzz, endSlide, planBuzzes, isRepeat,
  };

  if (typeof window !== 'undefined') window.MontageEngine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
})();
