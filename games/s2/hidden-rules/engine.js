/*
 * Hidden Rules — pure game engine + bot AI (no DOM).
 * Works in the browser (window.HiddenRulesEngine) and in Node (module.exports).
 */
(function () {
  'use strict';

  const SIZE = 9;            // 9x9 grid: gray ring + 7x7 coloured field
  const C = 4;               // centre index
  const MAX_ROUNDS = 15;
  const NUM_HIDDEN = 6;      // hidden rules in play each game (the Centre Key + 5 others)
  const COLORS = ['red', 'yellow', 'green', 'blue', 'purple', 'white'];
  const EMOJI = { red: '🟥', yellow: '🟨', green: '🟩', blue: '🟦', purple: '🟪', white: '⬜' };
  const DIRS = {
    N: [-1, 0], S: [1, 0], E: [0, 1], W: [0, -1],
    NE: [-1, 1], NW: [-1, -1], SE: [1, 1], SW: [1, -1],
  };
  const ORTHO = ['N', 'E', 'S', 'W'];
  const DIAGS = ['NE', 'NW', 'SE', 'SW'];

  // Every cube starts in the same orientation.
  const START_ORIENT = { top: 'white', bottom: 'purple', n: 'red', s: 'green', e: 'yellow', w: 'blue' };

  const RULES = {
    KEY: { name: 'Centre Key', kind: 'permission', text: (k) => 'You may only tumble into the centre if your cube will show <b>' + k + '</b> ' + EMOJI[k] + ' on top once it is there.' },
    PUSH: { name: 'Shove Through', kind: 'permission', text: () => 'You may tumble onto an occupied square: the cube there is pushed one square further in the same direction (it must land on an empty coloured square, never the centre or gray).' },
    DIAG: { name: 'Green Glide', kind: 'permission', text: () => 'If your cube shows green 🟩 on top before you move, you may instead slide one square diagonally. A slide does not tumble the cube.' },
    REDWALL: { name: 'Red Wall', kind: 'permission', text: () => 'You may not move onto a red 🟥 square if your cube would show red 🟥 on top there.' },
    BOUNCE: { name: 'Purple Bounce', kind: 'trigger', text: () => 'If a move leaves purple 🟪 on top, your cube slides straight back to the square it came from (no tumble). No other hidden rule triggers on that move.' },
    SLIDE: { name: 'Blue Ice', kind: 'trigger', text: () => 'Landing on a blue 🟦 square by tumbling makes you slide one more square in the same direction (no tumble), if that square is an empty coloured square.' },
    FREEZE5: { name: 'Fives Freeze', kind: 'trigger', text: () => 'Ending a move on a square whose number is a multiple of 5 freezes you: you miss your next turn.' },
    SHOVE: { name: 'White Wind', kind: 'trigger', text: () => 'If a move leaves white ⬜ on top, the nearest other cube on a coloured square is shoved one square away from the centre (if that square is empty and coloured).' },
    STARE: { name: 'Mirror Stare', kind: 'trigger', text: () => 'After your move, any cube orthogonally next to yours that shows the same top colour as yours is frozen and misses its next turn.' },
    MATCH: { name: 'Colour Match', kind: 'trigger', text: () => 'If your top colour matches the colour of the square you end on, you get one bonus move right away (at most one bonus per turn).' },
  };
  const NON_KEY = ['PUSH', 'DIAG', 'REDWALL', 'BOUNCE', 'SLIDE', 'FREEZE5', 'SHOVE', 'STARE', 'MATCH'];

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  function cellType(r, c) {
    if (r < 0 || c < 0 || r >= SIZE || c >= SIZE) return 'off';
    const edgeR = r === 0 || r === SIZE - 1, edgeC = c === 0 || c === SIZE - 1;
    if (edgeR && edgeC) return 'void';
    if (edgeR || edgeC) return 'gray';
    if (r === C && c === C) return 'center';
    return 'sq';
  }

  function dist(r, c) { return Math.abs(r - C) + Math.abs(c - C); }

  function tumble(o, dr, dc) {
    if (dr === -1 && dc === 0) return { top: o.s, n: o.top, bottom: o.n, s: o.bottom, e: o.e, w: o.w };
    if (dr === 1 && dc === 0) return { top: o.n, s: o.top, bottom: o.s, n: o.bottom, e: o.e, w: o.w };
    if (dr === 0 && dc === 1) return { top: o.w, e: o.top, bottom: o.e, w: o.bottom, n: o.n, s: o.s };
    if (dr === 0 && dc === -1) return { top: o.e, w: o.top, bottom: o.w, e: o.bottom, n: o.n, s: o.s };
    return Object.assign({}, o);
  }

  function newGame(opts) {
    const rng = opts.rng || Math.random;
    const cells = [];
    const inner = [];
    for (let r = 0; r < SIZE; r++) {
      cells.push([]);
      for (let c = 0; c < SIZE; c++) {
        const t = cellType(r, c);
        const cell = { type: t, color: null, num: 0 };
        cells[r].push(cell);
        if (t === 'sq') inner.push({ r, c, key: Math.max(Math.abs(r - C), Math.abs(c - C)) + rng() * 1.2 });
      }
    }
    // Numbers: low on the outside, high near the centre (with some noise).
    inner.sort((a, b) => b.key - a.key);
    inner.forEach((p, i) => { cells[p.r][p.c].num = i + 1; });
    const colors = shuffle([].concat(...COLORS.map((col) => Array(inner.length / COLORS.length).fill(col))), rng);
    inner.forEach((p, i) => { cells[p.r][p.c].color = colors[i]; });

    const names = opts.names;
    const players = names.map((n, i) => ({ id: i, name: n, human: i === (opts.humanIndex == null ? -1 : opts.humanIndex), r: null, c: null, placed: false, o: Object.assign({}, START_ORIENT), frozen: false }));
    const hidden = shuffle(['KEY'].concat(shuffle(NON_KEY, rng).slice(0, NUM_HIDDEN - 1)), rng);
    return {
      cells, players, hidden, keyColor: COLORS[Math.floor(rng() * COLORS.length)],
      revealed: 0, round: 1, turnPos: 0, maxRounds: MAX_ROUNDS,
      order: shuffle(players.map((p) => p.id), rng),
      winner: null, over: false,
    };
  }

  function clone(s) {
    return {
      cells: s.cells, hidden: s.hidden, keyColor: s.keyColor, revealed: s.revealed, round: s.round,
      turnPos: s.turnPos, maxRounds: s.maxRounds, order: s.order, winner: s.winner, over: s.over,
      players: s.players.map((p) => Object.assign({}, p, { o: Object.assign({}, p.o) })),
    };
  }

  function occupant(s, r, c) { return s.players.find((p) => p.placed && p.r === r && p.c === c) || null; }
  function isFreeSq(s, r, c) { return cellType(r, c) === 'sq' && !occupant(s, r, c); }

  function startSquares(s) {
    const out = [];
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (cellType(r, c) === 'gray' && !occupant(s, r, c)) out.push({ r, c });
    return out;
  }

  function place(s, pid, r, c) {
    if (cellType(r, c) !== 'gray' || occupant(s, r, c)) throw new Error('bad start square');
    const p = s.players[pid];
    p.r = r; p.c = c; p.placed = true;
  }

  /** Rule context: which rules are in force (real) or believed (bot). */
  function realCtx(s) { return { rules: new Set(s.hidden), real: true }; }
  function activeRules(s) { return s.hidden.slice(0, s.revealed); }

  /**
   * Attempt one move. Never mutates s.
   * Returns { ok:false, reason, rule } or { ok:true, state, events, bonus, won }.
   */
  function attempt(s, pid, dir, ctx, bonusUsed) {
    const p = s.players[pid];
    const d = DIRS[dir];
    if (!d || !p.placed) return { ok: false, reason: 'bad' };
    const [dr, dc] = d;
    const tr = p.r + dr, tc = p.c + dc;
    const tt = cellType(tr, tc);
    if (tt === 'off' || tt === 'void' || tt === 'gray') return { ok: false, reason: 'gray' };
    const diag = dr !== 0 && dc !== 0;
    const has = (k) => ctx.rules.has(k);
    if (diag && !(has('DIAG') && p.o.top === 'green')) return { ok: false, reason: 'diagonal', rule: 'DIAG' };
    const no = diag ? Object.assign({}, p.o) : tumble(p.o, dr, dc);
    if (tt === 'center') {
      if (has('KEY')) { if (no.top !== s.keyColor) return { ok: false, reason: 'center', rule: 'KEY', top: no.top }; }
      else if (ctx.keyExcl && ctx.keyExcl.has(no.top)) return { ok: false, reason: 'center', rule: 'KEY', top: no.top };
    } else if (has('REDWALL') && s.cells[tr][tc].color === 'red' && no.top === 'red') {
      return { ok: false, reason: 'redwall', rule: 'REDWALL' };
    }
    const occ = occupant(s, tr, tc);
    if (occ) {
      if (!has('PUSH')) return { ok: false, reason: 'occupied', rule: 'PUSH' };
      if (!isFreeSq(s, tr + dr, tc + dc)) return { ok: false, reason: 'pushblocked', rule: 'PUSH' };
    }

    const ns = clone(s);
    const me = ns.players[pid];
    const events = [];
    const from = { r: me.r, c: me.c };
    if (occ) {
      const o2 = ns.players[occ.id];
      o2.r = tr + dr; o2.c = tc + dc;
      events.push({ type: 'push', rule: 'PUSH', pid, other: occ.id, r: o2.r, c: o2.c });
    }
    me.r = tr; me.c = tc; me.o = no;
    events.unshift({ type: 'move', pid, dir, diag, r: tr, c: tc, top: no.top });
    if (tt === 'center') {
      ns.winner = pid; ns.over = true;
      events.push({ type: 'win', pid });
      return { ok: true, state: ns, events, bonus: false, won: true };
    }
    // ---- landing triggers ----
    if (has('BOUNCE') && me.o.top === 'purple') {
      me.r = from.r; me.c = from.c;
      events.push({ type: 'bounce', rule: 'BOUNCE', pid, r: me.r, c: me.c });
      return { ok: true, state: ns, events, bonus: false, won: false };
    }
    if (has('SLIDE') && !diag && ns.cells[me.r][me.c].color === 'blue' && isFreeSq(ns, me.r + dr, me.c + dc)) {
      me.r += dr; me.c += dc;
      events.push({ type: 'slide', rule: 'SLIDE', pid, r: me.r, c: me.c });
    }
    if (has('FREEZE5') && ns.cells[me.r][me.c].num % 5 === 0) {
      me.frozen = true;
      events.push({ type: 'freeze', rule: 'FREEZE5', pid, other: pid });
    }
    if (has('SHOVE') && me.o.top === 'white') {
      let best = null, bd = 99;
      for (const q of ns.players) {
        if (q.id === pid || !q.placed || cellType(q.r, q.c) !== 'sq') continue;
        const dd = Math.abs(q.r - me.r) + Math.abs(q.c - me.c);
        if (dd < bd) { bd = dd; best = q; }
      }
      if (best) {
        const or = best.r - C, oc = best.c - C;
        let sr = 0, sc = 0;
        if (Math.abs(or) >= Math.abs(oc)) sr = Math.sign(or); else sc = Math.sign(oc);
        if (isFreeSq(ns, best.r + sr, best.c + sc)) {
          best.r += sr; best.c += sc;
          events.push({ type: 'shove', rule: 'SHOVE', pid, other: best.id, r: best.r, c: best.c });
        }
      }
    }
    if (has('STARE')) {
      for (const q of ns.players) {
        if (q.id === pid || !q.placed) continue;
        if (Math.abs(q.r - me.r) + Math.abs(q.c - me.c) === 1 && q.o.top === me.o.top && !q.frozen) {
          q.frozen = true;
          events.push({ type: 'freeze', rule: 'STARE', pid, other: q.id });
        }
      }
    }
    let bonus = false;
    if (has('MATCH') && !bonusUsed && me.o.top === ns.cells[me.r][me.c].color) {
      bonus = true;
      events.push({ type: 'bonus', rule: 'MATCH', pid });
    }
    return { ok: true, state: ns, events, bonus, won: false };
  }

  function currentPid(s) { return s.order[s.turnPos]; }

  /** Advance to the next turn. Returns { roundEnded, revealedRule } */
  function endTurn(s) {
    const out = { roundEnded: false, revealedRule: null };
    if (s.over) return out;
    s.turnPos++;
    if (s.turnPos >= s.order.length) {
      out.roundEnded = true;
      s.turnPos = 0;
      if (s.revealed < s.hidden.length) { out.revealedRule = s.hidden[s.revealed]; s.revealed++; }
      s.round++;
      if (s.round > s.maxRounds) s.over = true;
    }
    return out;
  }

  function ranking(s) {
    const list = s.players.map((p) => ({
      id: p.id, name: p.name, human: p.human,
      num: p.id === s.winner ? Infinity : (p.placed && cellType(p.r, p.c) === 'sq' ? s.cells[p.r][p.c].num : 0),
      pieces: 0,
    }));
    list.sort((a, b) => b.num - a.num || s.order.indexOf(a.id) - s.order.indexOf(b.id));
    let given = 0;
    for (const e of list) {
      if (e.id === s.winner) { e.pieces = 3; continue; }
      if (given < 2 && e.num > 0) { e.pieces = 1; given++; }
    }
    return list;
  }

  function ruleText(s, k) { return RULES[k].text(s.keyColor); }

  // ---------------- Bot AI ----------------

  function newKnowledge(s, rng, preKnowProb) {
    const pk = preKnowProb == null ? 0.2 : preKnowProb;
    const known = new Set();
    for (const k of s.hidden) if (rng() < pk) known.add(k); // "worked it out in the practice game"
    return { known, keyExcl: new Set() };
  }

  function botCtx(s, kn) {
    const rules = new Set(kn.known);
    for (const k of activeRules(s)) rules.add(k);
    return { rules, keyExcl: kn.keyExcl };
  }

  function evalState(s, pid) {
    if (s.winner === pid) return 1000;
    const p = s.players[pid];
    let v;
    if (cellType(p.r, p.c) === 'gray') v = -12 * dist(p.r, p.c) - 4;
    else v = -12 * dist(p.r, p.c) + 0.15 * s.cells[p.r][p.c].num;
    if (p.frozen) v -= 9;
    let minOpp = 99;
    for (const q of s.players) if (q.id !== pid && q.placed) minOpp = Math.min(minOpp, dist(q.r, q.c));
    v += 1.5 * Math.min(minOpp, 4);
    return v;
  }

  function candDirs(s, pid, ctx) {
    const p = s.players[pid];
    return ctx.rules.has('DIAG') && p.o.top === 'green' ? ORTHO.concat(DIAGS) : ORTHO;
  }

  function searchBest(s, pid, ctx, depth, bonusUsed, skip) {
    let best = { value: -Infinity, dir: null };
    for (const dir of candDirs(s, pid, ctx)) {
      if (skip && skip.has(dir)) continue;
      const r = attempt(s, pid, dir, ctx, bonusUsed);
      if (!r.ok) continue;
      let v;
      if (r.won) v = 1000 + depth;
      else if (r.bonus) {
        const b = searchBest(r.state, pid, ctx, depth, true, null);
        v = Math.max(evalState(r.state, pid), b.value);
      } else {
        v = evalState(r.state, pid);
        if (depth > 1 && !r.state.players[pid].frozen) {
          const b = searchBest(r.state, pid, ctx, depth - 1, false, null);
          v = Math.max(v, 0.97 * b.value);
        }
      }
      if (v > best.value) best = { value: v, dir };
    }
    return best;
  }

  /**
   * Bot plays its full turn on the real state. Returns { state, steps } where steps are
   * { type:'fail', dir, top, rule } | { type:'move', events, state } | { type:'pass' }.
   * kn is mutated when the bot learns from a refused move.
   */
  function botTurn(s, pid, kn, rng) {
    const steps = [];
    let cur = s;
    let bonusUsed = false;
    const real = realCtx(s);
    for (let leg = 0; leg < 2; leg++) {
      const skip = new Set();
      let moved = false;
      for (let tries = 0; tries < 8; tries++) {
        const ctx = botCtx(cur, kn);
        const best = searchBest(cur, pid, ctx, 3, bonusUsed, skip);
        const stay = evalState(cur, pid) - 1 + rng() * 0.5;
        if (best.dir == null || best.value + rng() * 1.5 < stay) break;
        const r = attempt(cur, pid, best.dir, real, bonusUsed);
        if (!r.ok) {
          const p = cur.players[pid];
          const top = DIRS[best.dir][0] !== 0 && DIRS[best.dir][1] !== 0 ? p.o.top : tumble(p.o, DIRS[best.dir][0], DIRS[best.dir][1]).top;
          steps.push({ type: 'fail', dir: best.dir, top, rule: r.rule, reason: r.reason });
          if (r.rule === 'KEY') { kn.keyExcl.add(top); if (rng() < 0.3) kn.known.add('KEY'); }
          else if (r.rule && rng() < 0.6) kn.known.add(r.rule);
          skip.add(best.dir);
          continue;
        }
        cur = r.state;
        steps.push({ type: 'move', dir: best.dir, events: r.events, state: cur });
        moved = true;
        if (r.won || !r.bonus) return { state: cur, steps };
        bonusUsed = true;
        break;
      }
      if (!moved) { steps.push({ type: 'pass' }); return { state: cur, steps }; }
    }
    return { state: cur, steps };
  }

  /** Every bot that saw a hidden rule fire may work it out. */
  function observe(events, knows, rng) {
    for (const ev of events) {
      if (!ev.rule) continue;
      for (const id of Object.keys(knows)) {
        const kn = knows[id];
        if (kn.known.has(ev.rule)) continue;
        if (rng() < (Number(id) === ev.pid ? 0.5 : 0.3)) kn.known.add(ev.rule);
      }
    }
  }

  function botChooseStart(s, rng) {
    const opts = startSquares(s).map((p) => ({ p, v: -dist(p.r, p.c) + rng() * 1.6 }));
    opts.sort((a, b) => b.v - a.v);
    return opts[0].p;
  }

  const api = {
    SIZE, C, MAX_ROUNDS, NUM_HIDDEN, COLORS, EMOJI, DIRS, ORTHO, DIAGS, RULES, START_ORIENT,
    cellType, dist, tumble, newGame, clone, occupant, startSquares, place, realCtx, activeRules,
    attempt, currentPid, endTurn, ranking, ruleText,
    newKnowledge, botCtx, evalState, searchBest, botTurn, observe, botChooseStart,
  };
  if (typeof window !== 'undefined') window.HiddenRulesEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
