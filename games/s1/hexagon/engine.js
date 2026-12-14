/*
 * Hexagon engine: pure logic + bot memory AI. No DOM.
 * Board: 19 hexes (radius-2 hexagon), labelled A..S, each hiding a number 1..9.
 * A "line" is three neighbouring hexes in a straight row (27 of them).
 */
(function () {
  'use strict';

  const LABELS = 'ABCDEFGHIJKLMNOPQRS'.split('');
  const DIRS = [[1, 0], [0, 1], [-1, 1]];
  const MIN_NUM = 1;
  const MAX_NUM = 9;

  // ----- static geometry -----
  const CELLS = [];
  for (let r = -2; r <= 2; r++) {
    for (let q = -2; q <= 2; q++) {
      if (Math.abs(q + r) > 2) continue;
      CELLS.push({ id: CELLS.length, label: LABELS[CELLS.length], q, r });
    }
  }
  const at = (q, r) => CELLS.findIndex((c) => c.q === q && c.r === r);
  const LINES = [];
  CELLS.forEach((c) => {
    DIRS.forEach(([dq, dr]) => {
      const b = at(c.q + dq, c.r + dr);
      const d = at(c.q + 2 * dq, c.r + 2 * dr);
      if (b >= 0 && d >= 0) LINES.push([c.id, b, d]);
    });
  });
  const lineKey = (cells) => cells.slice().sort((a, b) => a - b).join(',');
  const LINE_INDEX = {};
  LINES.forEach((l, i) => { LINE_INDEX[lineKey(l)] = i; });

  /** Returns the line index for a set of 3 cell ids (any order), or -1. */
  function findLine(cells) {
    if (!Array.isArray(cells) || cells.length !== 3) return -1;
    if (new Set(cells).size !== 3) return -1;
    const k = lineKey(cells);
    return Object.prototype.hasOwnProperty.call(LINE_INDEX, k) ? LINE_INDEX[k] : -1;
  }

  const defaultRng = Math.random;
  const randInt = (rng, lo, hi) => Math.floor(rng() * (hi - lo + 1)) + lo;

  /**
   * createGame({ rounds, rng, starter, names })
   * players are indices 0 and 1.
   */
  function createGame(opts) {
    opts = opts || {};
    const rng = opts.rng || defaultRng;
    const nums = CELLS.map(() => randInt(rng, MIN_NUM, MAX_NUM));
    return {
      nums,
      rounds: opts.rounds || 12,
      rng,
      names: opts.names || ['P1', 'P2'],
      scores: [0, 0],
      lineOwner: LINES.map(() => null), // null | 0 | 1 | 'burned'
      round: 0,
      starter: opts.starter != null ? opts.starter : (rng() < 0.5 ? 0 : 1),
      target: null,
      attempt: 0,
      active: null,
      wrongThisRound: [], // line indices guessed wrong this round
      roundOver: true,
      over: false,
      winner: null, // 0 | 1 | 'draw'
      suddenDeath: false,
      history: [],
    };
  }

  const openLines = (s) => LINES.map((_, i) => i).filter((i) => s.lineOwner[i] === null);
  const lineSum = (s, i) => LINES[i].reduce((a, c) => a + s.nums[c], 0);
  /** Unclaimed lines whose sum equals the current target. */
  const validLines = (s) => openLines(s).filter((i) => lineSum(s, i) === s.target);

  /** Starts the next round: picks a target that has at least one open line. */
  function startRound(s) {
    if (s.over) throw new Error('game over');
    const open = openLines(s);
    if (!open.length) { finish(s); return null; }
    s.round++;
    s.suddenDeath = s.round > s.rounds;
    const pickLine = open[Math.floor(s.rng() * open.length)];
    s.target = lineSum(s, pickLine);
    s.attempt = 0;
    s.active = (s.starter + s.round - 1) % 2;
    s.wrongThisRound = [];
    s.roundOver = false;
    return { round: s.round, target: s.target, active: s.active, suddenDeath: s.suddenDeath };
  }

  /**
   * act(state, player, action) with action = {type:'answer', cells:[a,b,c]} | {type:'pass'}
   * Returns an event describing what happened.
   */
  function act(s, player, action) {
    if (s.over || s.roundOver) throw new Error('no round in progress');
    if (player !== s.active) throw new Error('not your turn');
    const ev = { player, round: s.round, target: s.target, kind: 'pass', line: -1, reason: null, cells: null };
    if (action && action.type === 'answer') {
      ev.cells = action.cells.slice();
      const li = findLine(action.cells);
      ev.line = li;
      if (li < 0) { ev.kind = 'wrong'; ev.reason = 'not-a-line'; }
      else if (s.lineOwner[li] !== null) { ev.kind = 'wrong'; ev.reason = 'taken'; }
      else if (lineSum(s, li) !== s.target) { ev.kind = 'wrong'; ev.reason = 'sum'; }
      else ev.kind = 'correct';
    }
    if (ev.kind === 'correct') {
      s.scores[player] += 1;
      s.lineOwner[ev.line] = player;
      s.roundOver = true;
    } else {
      if (ev.kind === 'wrong') {
        s.scores[player] -= 1;
        if (ev.line >= 0 && s.wrongThisRound.indexOf(ev.line) < 0) s.wrongThisRound.push(ev.line);
      }
      if (s.attempt === 0) {
        s.attempt = 1;
        s.active = 1 - player;
      } else {
        s.roundOver = true;
        const v = validLines(s);
        ev.burned = v[0];
        s.lineOwner[v[0]] = 'burned';
      }
    }
    if (s.roundOver) {
      ev.roundOver = true;
      s.active = null;
      checkEnd(s);
      ev.gameOver = s.over;
    }
    s.history.push(ev);
    return ev;
  }

  function checkEnd(s) {
    if (s.round >= s.rounds && s.scores[0] !== s.scores[1]) return finish(s);
    if (!openLines(s).length) return finish(s);
  }
  function finish(s) {
    s.over = true;
    s.roundOver = true;
    s.active = null;
    s.winner = s.scores[0] > s.scores[1] ? 0 : s.scores[1] > s.scores[0] ? 1 : 'draw';
  }

  // ----- Bot AI: an imperfect memory -----
  const BOT_LEVELS = {
    easy: { recall: 0.45, accuracy: 0.78, decay: 0.05, conf: 0.82, threshold: 0.45 },
    normal: { recall: 0.7, accuracy: 0.85, decay: 0.03, conf: 0.8, threshold: 0.45 },
    hard: { recall: 0.88, accuracy: 0.94, decay: 0.015, conf: 0.9, threshold: 0.4 },
  };

  /** The bot "studies" the board during the memorise phase. */
  function createBot(s, level, rng) {
    rng = rng || defaultRng;
    const L = BOT_LEVELS[level] || BOT_LEVELS.normal;
    const mem = s.nums.map((n) => {
      if (rng() >= L.recall) return { v: null, c: 0 };
      if (rng() < L.accuracy) return { v: n, c: L.conf };
      let w = n + (rng() < 0.5 ? -1 : 1) * randInt(rng, 1, 2);
      w = Math.max(MIN_NUM, Math.min(MAX_NUM, w));
      return { v: w, c: L.conf };
    });
    return { level, L, mem, rng, knownWrong: {} };
  }

  /** Called when numbers are shown to everyone (after a correct answer / burned line). */
  function botSee(bot, s, cellIds) {
    cellIds.forEach((id) => {
      if (bot.rng() < 0.92) bot.mem[id] = { v: s.nums[id], c: 0.95 };
    });
  }

  /** A line was guessed wrong for this target: remember it and doubt the memory if it looked right. */
  function botNoteWrong(bot, target, cells) {
    const li = findLine(cells);
    if (li < 0) return;
    bot.knownWrong[target + ':' + li] = true;
    const m = LINES[li].map((c) => bot.mem[c]);
    if (m.every((x) => x.v !== null) && m.reduce((a, x) => a + x.v, 0) === target) {
      LINES[li].forEach((c) => { bot.mem[c].c *= 0.55; });
    }
  }

  /** Slow forgetting between rounds. */
  function botDecay(bot) {
    bot.mem.forEach((m, i) => {
      if (m.v !== null && bot.rng() < bot.L.decay) bot.mem[i] = { v: null, c: 0 };
    });
  }

  /**
   * Decide an action for the bot (player index p). Expected-value based:
   * +1 if right, -1 if wrong, so it answers only when it believes P(right) is high enough.
   */
  function botDecide(bot, s, p) {
    const T = s.target;
    const opp = 1 - p;
    const lastChance = s.round >= s.rounds;
    const behind = s.scores[p] < s.scores[opp];
    let threshold = bot.L.threshold;
    if (lastChance && behind) threshold = 0.12; // nothing to lose
    else if (behind && s.rounds - s.round <= 2) threshold -= 0.1;
    let best = null;
    openLines(s).forEach((li) => {
      if (bot.knownWrong[T + ':' + li]) return;
      if (s.wrongThisRound.indexOf(li) >= 0) return;
      const m = LINES[li].map((c) => bot.mem[c]);
      const known = m.filter((x) => x.v !== null);
      let prob;
      if (known.length === 3) {
        if (known.reduce((a, x) => a + x.v, 0) !== T) return;
        prob = m.reduce((a, x) => a * x.c, 1);
      } else if (known.length === 2) {
        const need = T - known[0].v - known[1].v;
        if (need < MIN_NUM || need > MAX_NUM) return;
        prob = known[0].c * known[1].c * 0.2; // a hunch about the forgotten tile
      } else return;
      prob += bot.rng() * 0.05;
      if (!best || prob > best.prob) best = { li, prob };
    });
    if (best && best.prob >= threshold) return { type: 'answer', cells: LINES[best.li].slice(), prob: best.prob };
    return { type: 'pass' };
  }

  const api = {
    CELLS, LINES, LABELS, MIN_NUM, MAX_NUM, BOT_LEVELS,
    findLine, createGame, startRound, act, validLines, openLines, lineSum,
    createBot, botSee, botNoteWrong, botDecay, botDecide,
  };
  if (typeof window !== 'undefined') window.HexagonEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
