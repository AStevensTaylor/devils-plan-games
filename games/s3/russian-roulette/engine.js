/* Russian Roulette engine: pure logic + bot AI, no DOM. */
(function () {
  'use strict';

  const LETTERS = 'ABCDEFGH';
  const START_CREDITS = 14;
  const BULLETS = 2;
  const ZERO_TO_FIRE = 3;
  // House-rule prices.
  const COSTS = { wait: 1, reveal: 2, peek: 3, rot1: 3, rot2: 4, prime: 3, swap: 3 };
  const LABELS = {
    wait: 'Wait', reveal: 'Public reveal', peek: 'Private peek', rot1: 'Rotate 1',
    rot2: 'Rotate 2', prime: 'Load swap', swap: 'Swap', fold: 'Stand down',
  };

  const mod = (a, n) => ((a % n) + n) % n;

  function createGame(opts) {
    const rng = opts.rng || Math.random;
    const names = opts.names;
    const n = names.length;
    const chambers = new Array(n).fill(false);
    // place bullets on distinct random stations
    const idx = [];
    for (let i = 0; i < n; i++) idx.push(i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    for (let b = 0; b < BULLETS; b++) chambers[idx[b]] = true;
    const st = {
      n,
      players: names.map((name, i) => ({ name, credits: START_CREDITS, primed: false, human: i === (opts.humanIndex == null ? 0 : opts.humanIndex) })),
      chambers,
      // know[p][s] = true (bullet) / false (empty) / null (unknown), in station coordinates
      know: names.map(() => new Array(n).fill(null)),
      current: opts.start != null ? opts.start : Math.floor(rng() * n),
      turn: 0,
      over: false,
      dead: null,
    };
    return st;
  }

  function zeroCount(st) { return st.players.filter((p) => p.credits <= 0).length; }
  function isOver(st) { return zeroCount(st) >= ZERO_TO_FIRE; }

  function costOf(action, st, p) {
    if (action.type === 'fold') return st.players[p].credits;
    return COSTS[action.type];
  }

  /** Which action types can player p afford right now. */
  function legalTypes(st, p) {
    const pl = st.players[p];
    if (pl.credits <= 0) return [];
    const out = [];
    for (const t of ['wait', 'reveal', 'peek', 'rot1', 'rot2']) if (pl.credits >= COSTS[t]) out.push(t);
    if (!pl.primed && pl.credits >= COSTS.prime) out.push('prime');
    if (pl.primed && pl.credits >= COSTS.swap) out.push('swap');
    out.push('fold');
    return out;
  }

  function validate(st, p, a) {
    if (st.over) return 'game over';
    if (p !== st.current) return 'not your turn';
    if (legalTypes(st, p).indexOf(a.type) < 0) return 'cannot afford ' + a.type;
    if (a.type === 'reveal' || a.type === 'peek' || a.type === 'swap') {
      const t = a.targets || [];
      if (t.length !== 2 || t[0] === t[1] || t.some((x) => !(x >= 0 && x < st.n) || x !== Math.floor(x))) return 'need 2 distinct chambers';
    }
    if (a.type === 'rot1' || a.type === 'rot2') { if (a.dir !== 1 && a.dir !== -1) return 'bad direction'; }
    return null;
  }

  function rotateArr(arr, k) {
    const n = arr.length; const out = new Array(n);
    for (let i = 0; i < n; i++) out[mod(i + k, n)] = arr[i];
    return out;
  }

  /** Simulate the physical/knowledge effect of a move on an array in station coords. */
  function moveArr(arr, a) {
    if (a.type === 'rot1') return rotateArr(arr, a.dir);
    if (a.type === 'rot2') return rotateArr(arr, 2 * a.dir);
    if (a.type === 'swap') { const o = arr.slice(); const [x, y] = a.targets; [o[x], o[y]] = [o[y], o[x]]; return o; }
    return arr.slice();
  }

  /**
   * Apply action for current player. Returns event:
   * { player, type, cost, targets?, dir?, seen?: [{station, bullet}] (private for peek; public for reveal), fired?: bool }
   */
  function apply(st, a) {
    const p = st.current;
    const err = validate(st, p, a);
    if (err) throw new Error(err);
    const pl = st.players[p];
    const cost = costOf(a, st, p);
    pl.credits -= cost;
    const ev = { player: p, type: a.type, cost, targets: a.targets ? a.targets.slice() : null, dir: a.dir || 0 };
    if (a.type === 'reveal') {
      ev.seen = a.targets.map((s) => ({ station: s, bullet: st.chambers[s] }));
      for (const k of st.know) for (const s of a.targets) k[s] = st.chambers[s];
    } else if (a.type === 'peek') {
      ev.seen = a.targets.map((s) => ({ station: s, bullet: st.chambers[s] }));
      for (const s of a.targets) st.know[p][s] = st.chambers[s];
    } else if (a.type === 'rot1' || a.type === 'rot2' || a.type === 'swap') {
      st.chambers = moveArr(st.chambers, a);
      st.know = st.know.map((k) => moveArr(k, a));
      if (a.type === 'swap') pl.primed = false;
    } else if (a.type === 'prime') {
      pl.primed = true;
    }
    st.turn++;
    if (isOver(st)) {
      st.over = true;
      st.dead = [];
      for (let s = 0; s < st.n; s++) if (st.chambers[s]) st.dead.push(s);
      ev.fired = true;
    } else {
      // next player with credits, clockwise
      let q = p;
      for (let i = 0; i < st.n; i++) { q = mod(q + 1, st.n); if (st.players[q].credits > 0) break; }
      st.current = q;
    }
    return ev;
  }

  /** Bullet probability per station from knowledge array k (uniform over consistent placements). */
  function probsFrom(k) {
    const n = k.length;
    let kb = 0, unk = 0;
    for (const v of k) { if (v === true) kb++; else if (v === null) unk++; }
    const rem = Math.max(0, BULLETS - kb);
    return k.map((v) => (v === true ? 1 : v === false ? 0 : (unk ? Math.min(1, rem / unk) : 0)));
  }
  function probs(st, p) { return probsFrom(st.know[p]); }

  // ---------------- Bot AI ----------------
  function botChoose(st, p, rng) {
    rng = rng || Math.random;
    const me = st.players[p];
    const types = legalTypes(st, p);
    const k = st.know[p];
    const pr = probsFrom(k);
    const myP = pr[p];
    const credits = me.credits;
    const zc = zeroCount(st);
    const n = st.n;
    const unknown = [];
    for (let s = 0; s < n; s++) if (k[s] === null) unknown.push(s);
    // others by credits (fewest credits = least able to respond)
    const credOf = (s) => st.players[s].credits;

    // ending check: would spending c credits end the game right now?
    const endsGame = (c) => zc === ZERO_TO_FIRE - 1 && credits - c <= 0;

    // candidate move actions with resulting danger and "victim pressure"
    const moves = [];
    for (const t of ['rot1', 'rot2']) {
      if (types.indexOf(t) < 0) continue;
      for (const dir of [1, -1]) {
        const a = { type: t, dir };
        const np = probsFrom(moveArr(k, a));
        moves.push({ a, risk: np[p], cost: COSTS[t], np });
      }
    }
    if (types.indexOf('swap') >= 0) {
      for (let s = 0; s < n; s++) {
        if (s === p) continue;
        const a = { type: 'swap', targets: [p, s] };
        const np = probsFrom(moveArr(k, a));
        moves.push({ a, risk: np[p], cost: COSTS.swap, np });
      }
    }
    // pressure: expected bullets landing on players who have many credits (they will fight back) is bad
    const pressure = (np) => { let x = 0; for (let s = 0; s < n; s++) if (s !== p) x += np[s] * credOf(s); return x; };
    const bestMove = () => {
      if (!moves.length) return null;
      moves.sort((x, y) => (x.risk - y.risk) || (x.cost - y.cost) || (pressure(x.np) - pressure(y.np)) || (rng() - 0.5));
      return moves[0];
    };
    const peekTargets = () => {
      const t = [];
      if (k[p] === null) t.push(p);
      const others = unknown.filter((s) => s !== p);
      // prefer neighbours (rotations bring them to me)
      others.sort((x, y) => Math.min(mod(x - p, n), mod(p - x, n)) - Math.min(mod(y - p, n), mod(p - y, n)) || rng() - 0.5);
      while (t.length < 2 && others.length) t.push(others.shift());
      if (t.length < 2) { for (let s = 0; s < n && t.length < 2; s++) if (t.indexOf(s) < 0) t.push(s); }
      return t;
    };

    if (myP === 0) {
      // Safe right now.
      if (endsGame(credits) && types.indexOf('fold') >= 0) return { type: 'fold' };
      if (zc === ZERO_TO_FIRE - 1 && credits <= 1) return { type: 'fold' };
      // Lock bullets onto helpless players if it keeps me safe.
      const known = k.filter((v) => v === true).length;
      if (known === BULLETS && credits >= 8 && rng() < 0.35) {
        const safeMoves = moves.filter((m) => m.risk === 0);
        let cur = pressure(pr);
        safeMoves.sort((x, y) => pressure(x.np) - pressure(y.np));
        if (safeMoves.length && pressure(safeMoves[0].np) < cur - 6) return safeMoves[0].a;
      }
      if (!me.primed && credits >= 9 && types.indexOf('prime') >= 0 && rng() < 0.3) return { type: 'prime' };
      if (unknown.length && credits >= 8 && types.indexOf('peek') >= 0 && rng() < 0.3) return { type: 'peek', targets: peekTargets() };
      return { type: 'wait' };
    }

    if (myP === 1) {
      const m = bestMove();
      if (m && m.risk < 1) return m.a;
      if (!me.primed && types.indexOf('prime') >= 0 && credits >= COSTS.prime + COSTS.swap) return { type: 'prime' };
      // stuck: stall as cheaply as possible, hoping someone else moves it
      return { type: 'wait' };
    }

    // Uncertain about my own chamber.
    if (k[p] === null && types.indexOf('peek') >= 0 && credits >= COSTS.peek + 3) return { type: 'peek', targets: peekTargets() };
    const m = bestMove();
    if (m && m.risk < myP - 0.15 && (credits - m.cost >= 3 || endsGame(m.cost))) return m.a;
    if (k[p] === null && types.indexOf('reveal') >= 0) return { type: 'reveal', targets: peekTargets() };
    if (m && m.risk < myP) return m.a;
    return { type: 'wait' };
  }

  const api = {
    LETTERS, START_CREDITS, BULLETS, ZERO_TO_FIRE, COSTS, LABELS,
    createGame, legalTypes, validate, apply, probs, probsFrom, botChoose, zeroCount, isOver, costOf, moveArr,
  };
  if (typeof window !== 'undefined') window.RouletteEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
