/* Spot the Difference — pure game logic + bot AI (no DOM). */
(function () {
  'use strict';

  const COLS = 6, ROWS = 5, CELLS = COLS * ROWS;
  const CHANGES = 5;           // differences per picture
  const MARKS = 5;             // X marks each player may place
  const ROUNDS = 3;
  const MAX_TIEBREAKS = 3;     // after this many tied tiebreak rounds, a coin flip decides
  const SHAPES = ['circle', 'square', 'triangle', 'star', 'heart', 'diamond', 'plus', 'moon', 'hexagon'];
  const COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'black'];
  const SIZES = ['S', 'L'];
  const CHANGE_TYPES = ['color', 'shape', 'size', 'style', 'remove', 'add'];
  // How easy each kind of change is to notice (used by the bot memory model).
  const NOTICE = { color: 1.0, shape: 0.95, add: 0.95, remove: 0.8, style: 0.85, size: 0.75 };
  const OBJECT_COUNT = [15, 18, 21];   // per round; tiebreak rounds use the last value
  const STUDY_SECONDS = [40, 40, 40];
  const MARK_SECONDS = 60;

  // Small seeded RNG (mulberry32) so games and tests are reproducible.
  function makeRng(seed) {
    let a = (seed >>> 0) || 0x9e3779b9;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const randInt = (rng, n) => Math.floor(rng() * n);
  const pick = (rng, arr) => arr[randInt(rng, arr.length)];
  function shuffle(rng, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = randInt(rng, i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const pickOther = (rng, arr, not) => pick(rng, arr.filter((x) => x !== not));

  const cellRC = (c) => ({ r: Math.floor(c / COLS), c: c % COLS });
  const cellName = (c) => { const p = cellRC(c); return 'ABCDEF'[p.c] + (p.r + 1); };

  function randomObject(rng, cell) {
    return { cell, shape: pick(rng, SHAPES), color: pick(rng, COLORS), size: rng() < 0.5 ? 'S' : 'L', filled: rng() < 0.75 };
  }

  /** A scene is an array of length CELLS: null (empty) or an object. */
  function generateScene(rng, count) {
    const scene = new Array(CELLS).fill(null);
    shuffle(rng, Array.from({ length: CELLS }, (_, i) => i)).slice(0, count).forEach((c) => { scene[c] = randomObject(rng, c); });
    return scene;
  }

  const sameObj = (a, b) => (!a && !b) || (!!a && !!b && a.shape === b.shape && a.color === b.color && a.size === b.size && a.filled === b.filled);

  /** Apply CHANGES differences in distinct cells. Returns { modified, changes:[{cell,type,desc}] }. */
  function makeChanges(rng, scene, n) {
    n = n || CHANGES;
    const modified = scene.map((o) => (o ? Object.assign({}, o) : null));
    const filled = shuffle(rng, scene.map((o, i) => (o ? i : -1)).filter((i) => i >= 0));
    const empty = shuffle(rng, scene.map((o, i) => (o ? -1 : i)).filter((i) => i >= 0));
    const used = new Set();
    const changes = [];
    // Choose a mix of types: at least 4 different kinds where possible.
    const types = shuffle(rng, CHANGE_TYPES).slice(0, n);
    while (types.length < n) types.push(pick(rng, CHANGE_TYPES));
    for (let type of types) {
      if (type === 'add' && !empty.some((c) => !used.has(c))) type = 'color';
      let cell;
      if (type === 'add') {
        cell = empty.find((c) => !used.has(c));
        const o = randomObject(rng, cell);
        o.filled = true;
        modified[cell] = o;
        changes.push({ cell, type, desc: 'a ' + o.color + ' ' + o.shape + ' was added' });
      } else {
        cell = filled.find((c) => !used.has(c));
        if (cell === undefined) throw new Error('not enough objects for changes');
        const before = scene[cell], o = modified[cell];
        let desc;
        if (type === 'color') { o.color = pickOther(rng, COLORS, before.color); desc = before.color + ' ' + before.shape + ' turned ' + o.color; }
        else if (type === 'shape') { o.shape = pickOther(rng, SHAPES, before.shape); desc = before.color + ' ' + before.shape + ' became a ' + o.shape; }
        else if (type === 'size') { o.size = before.size === 'S' ? 'L' : 'S'; desc = before.color + ' ' + before.shape + ' got ' + (o.size === 'L' ? 'bigger' : 'smaller'); }
        else if (type === 'style') { o.filled = !before.filled; desc = before.color + ' ' + before.shape + ' became ' + (o.filled ? 'solid' : 'hollow'); }
        else { modified[cell] = null; desc = 'the ' + before.color + ' ' + before.shape + ' disappeared'; }
        changes.push({ cell, type, desc });
      }
      used.add(cell);
    }
    return { modified, changes };
  }

  function makeRound(rng, roundIdx) {
    const count = OBJECT_COUNT[Math.min(roundIdx, OBJECT_COUNT.length - 1)];
    const original = generateScene(rng, count);
    const { modified, changes } = makeChanges(rng, original, CHANGES);
    return { index: roundIdx, original, modified, changes, study: STUDY_SECONDS[Math.min(roundIdx, STUDY_SECONDS.length - 1)], markTime: MARK_SECONDS };
  }

  /** Cells that actually differ between the two pictures. */
  function diffCells(a, b) {
    const out = [];
    for (let i = 0; i < CELLS; i++) if (!sameObj(a[i], b[i])) out.push(i);
    return out;
  }

  function validMarks(marks) {
    return Array.isArray(marks) && marks.length <= MARKS && new Set(marks).size === marks.length &&
      marks.every((m) => Number.isInteger(m) && m >= 0 && m < CELLS);
  }

  /** Score a set of marked cells. Each changed cell can be credited once. */
  function scoreMarks(round, marks) {
    if (!validMarks(marks)) throw new Error('illegal marks');
    const changeCells = new Set(round.changes.map((c) => c.cell));
    const hits = marks.filter((m) => changeCells.has(m));
    return { hits, wrong: marks.filter((m) => !changeCells.has(m)), missed: [...changeCells].filter((c) => !hits.includes(c)), score: hits.length };
  }

  /**
   * Bot memory model: each change is noticed with probability skill * NOTICE[type] * density.
   * Leftover marks go on plausible-looking cells (cells with objects in the new picture or near noticed ones).
   */
  function botMarks(rng, round, skill) {
    const objCount = round.original.filter(Boolean).length;
    const density = 1.15 - objCount / 40;         // busier pictures are harder to remember
    const marks = [];
    for (const ch of shuffle(rng, round.changes)) {
      if (rng() < skill * NOTICE[ch.type] * density) marks.push(ch.cell);
    }
    // Guess the rest: bots favour occupied cells (that's where changes usually are).
    const pool = shuffle(rng, Array.from({ length: CELLS }, (_, i) => i).filter((c) => !marks.includes(c)));
    const w = new Map(pool.map((c) => [c, (round.modified[c] ? 1 : 0) + rng() * 0.8]));
    pool.sort((a, b) => w.get(b) - w.get(a));
    for (const c of pool) { if (marks.length >= MARKS) break; marks.push(c); }
    return marks;
  }

  function newGame(names, rng, opts) {
    opts = opts || {};
    rng = rng || Math.random;
    const players = names.map((name, i) => ({
      name, human: i === 0 && !opts.allBots,
      // Bot memory skill 0.45 – 0.80
      skill: 0.45 + rng() * 0.35,
      scores: [], tiebreak: [],
    }));
    return { players, round: 0, phase: 'main', tieGroup: null, tiebreaks: 0, over: false, eliminated: null, rng };
  }

  const total = (p) => p.scores.reduce((a, b) => a + b, 0);

  function standings(st) {
    return st.players.map((p, i) => ({ i, name: p.name, total: total(p) })).sort((a, b) => b.total - a.total);
  }

  /** Indices of players tied for last place on total score. */
  function lastGroup(st) {
    const min = Math.min(...st.players.map(total));
    return st.players.map((p, i) => (total(p) === min ? i : -1)).filter((i) => i >= 0);
  }

  /** Record a main-round result: results[i] = score for player i. Advances state. */
  function recordRound(st, results) {
    if (st.over) throw new Error('game over');
    if (st.phase === 'main') {
      if (results.length !== st.players.length) throw new Error('bad results');
      results.forEach((s, i) => { if (!(s >= 0 && s <= CHANGES)) throw new Error('bad score'); st.players[i].scores.push(s); });
      st.round++;
      if (st.round >= ROUNDS) {
        const g = lastGroup(st);
        if (g.length === 1) { st.eliminated = g[0]; st.over = true; }
        else { st.phase = 'tiebreak'; st.tieGroup = g; }
      }
    } else {
      // results only for tieGroup members, aligned with st.tieGroup
      if (results.length !== st.tieGroup.length) throw new Error('bad tiebreak results');
      results.forEach((s, k) => st.players[st.tieGroup[k]].tiebreak.push(s));
      st.round++; st.tiebreaks++;
      const min = Math.min(...results);
      const g = st.tieGroup.filter((_, k) => results[k] === min);
      if (g.length === 1) { st.eliminated = g[0]; st.over = true; }
      else if (st.tiebreaks >= MAX_TIEBREAKS) { st.eliminated = g[randInt(st.rng, g.length)]; st.coinFlip = true; st.over = true; }
      else st.tieGroup = g;
    }
    return st;
  }

  /** Who is in the current round (indices). */
  const activePlayers = (st) => (st.phase === 'main' ? st.players.map((_, i) => i) : st.tieGroup.slice());

  const API = {
    COLS, ROWS, CELLS, CHANGES, MARKS, ROUNDS, MAX_TIEBREAKS, SHAPES, COLORS, SIZES, CHANGE_TYPES, NOTICE, OBJECT_COUNT, MARK_SECONDS,
    makeRng, generateScene, makeChanges, makeRound, diffCells, sameObj, validMarks, scoreMarks, botMarks,
    newGame, recordRound, standings, lastGroup, activePlayers, total, cellName, cellRC,
  };
  if (typeof window !== 'undefined') window.SpotDiffEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
