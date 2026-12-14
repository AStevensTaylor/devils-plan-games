/*
 * Equation High-Low — pure engine (no DOM).
 * Usable in the browser (window.EqHiLoEngine) and in Node (module.exports).
 */
(function () {
  'use strict';

  const SUITS = ['dirt', 'bronze', 'silver', 'gold']; // index = rank (higher is better)
  const BASIC_OPS = ['+', '-', '/'];
  const EPS = 1e-9;
  const TARGET = { high: 20, low: 1 };

  const CFG = {
    startChips: 20,
    players: 5,
    maxHands: 20,
    survivors: 3,
    mcSamples: 28,
  };

  // ---------- helpers ----------
  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const cardKey = (c) => c.v * 4 + c.s; // unique 0..39; higher = "higher card"
  const cardLabel = (c) => c.v + ' (' + SUITS[c.s] + ')';
  const opSym = (op) => ({ '+': '+', '-': '−', '/': '÷', '*': '×' }[op] || op);

  function makeDeck(rng) {
    const d = [];
    for (let v = 0; v <= 9; v++) for (let s = 0; s < 4; s++) d.push({ kind: 'num', v, s });
    for (let i = 0; i < 4; i++) d.push({ kind: 'times' });
    for (let i = 0; i < 4; i++) d.push({ kind: 'root' });
    return shuffle(d, rng);
  }

  // ---------- expressions ----------
  // tokens: {t:'n', v, s} | {t:'op', op} | {t:'r'}
  /** Evaluate tokens with normal precedence (√ binds to the next number, × ÷ before + −). Returns number or null. */
  function evalTokens(tokens) {
    const vals = []; const ops = [];
    let i = 0; let expectNum = true;
    while (i < tokens.length) {
      if (expectNum) {
        let roots = 0;
        while (i < tokens.length && tokens[i].t === 'r') { roots++; i++; }
        if (i >= tokens.length || tokens[i].t !== 'n') return null;
        let x = tokens[i].v; i++;
        for (let k = 0; k < roots; k++) x = Math.sqrt(x);
        vals.push(x); expectNum = false;
      } else {
        if (tokens[i].t !== 'op') return null;
        ops.push(tokens[i].op); i++; expectNum = true;
      }
    }
    if (expectNum || !vals.length) return null;
    // pass 1: * and /
    const v2 = [vals[0]]; const o2 = [];
    for (let k = 0; k < ops.length; k++) {
      const b = vals[k + 1];
      if (ops[k] === '*') v2[v2.length - 1] *= b;
      else if (ops[k] === '/') { if (Math.abs(b) < EPS) return null; v2[v2.length - 1] /= b; }
      else { v2.push(b); o2.push(ops[k]); }
    }
    let r = v2[0];
    for (let k = 0; k < o2.length; k++) r = o2[k] === '+' ? r + v2[k + 1] : r - v2[k + 1];
    if (!isFinite(r)) return null;
    return r;
  }

  function tokensToString(tokens) {
    return tokens.map((t) => t.t === 'n' ? String(t.v) : t.t === 'r' ? '√' : ' ' + opSym(t.op) + ' ').join('');
  }

  /** Check that tokens use exactly the player's cards (4 numbers, all binary ops, all roots). */
  function usesExactly(tokens, hand) {
    const nums = tokens.filter((t) => t.t === 'n').map((t) => t.v * 4 + t.s).sort((a, b) => a - b);
    const want = hand.nums.map(cardKey).sort((a, b) => a - b);
    if (nums.length !== want.length || nums.some((x, i) => x !== want[i])) return false;
    const ops = tokens.filter((t) => t.t === 'op').map((t) => t.op).sort().join('');
    if (ops !== hand.ops.slice().sort().join('')) return false;
    if (tokens.filter((t) => t.t === 'r').length !== hand.roots) return false;
    return true;
  }

  // ---------- solver ----------
  function permutations(arr) {
    if (arr.length <= 1) return [arr.slice()];
    const out = []; const seen = new Set();
    for (let i = 0; i < arr.length; i++) {
      const k = JSON.stringify(arr[i]);
      if (seen.has(k)) continue; seen.add(k);
      const rest = arr.slice(0, i).concat(arr.slice(i + 1));
      for (const p of permutations(rest)) out.push([arr[i]].concat(p));
    }
    return out;
  }
  function rootDistributions(k, n) {
    if (n === 1) return [[k]];
    const out = [];
    for (let i = 0; i <= k; i++) for (const rest of rootDistributions(k - i, n - 1)) out.push([i].concat(rest));
    return out;
  }

  const solveCache = new Map();
  /**
   * Best equations for a hand. nums: [{v,s}], ops: ['+','-','/','*'], roots: int.
   * Returns { high: {value, dist, tokens} | null, low: {...} | null }.
   */
  function solve(nums, ops, roots) {
    const key = nums.map((c) => c.v).sort().join('') + '|' + ops.slice().sort().join('') + '|' + roots;
    let base = solveCache.get(key);
    if (!base) {
      base = solveValues(nums.map((c) => c.v), ops, roots);
      solveCache.set(key, base);
    }
    // re-attach real card identities (values may repeat across suits)
    const attach = (best) => {
      if (!best) return null;
      const pool = nums.slice();
      const tokens = best.tokens.map((t) => {
        if (t.t !== 'n') return t;
        const idx = pool.findIndex((c) => c.v === t.v);
        const c = pool.splice(idx, 1)[0];
        return { t: 'n', v: c.v, s: c.s };
      });
      return { value: best.value, dist: best.dist, tokens };
    };
    return { high: attach(base.high), low: attach(base.low) };
  }
  function solveValues(vals, ops, roots) {
    const best = { high: null, low: null };
    const vperms = permutations(vals);
    const operms = permutations(ops);
    const rdists = rootDistributions(roots, vals.length);
    for (const vp of vperms) for (const op of operms) for (const rd of rdists) {
      const tokens = [];
      for (let i = 0; i < vp.length; i++) {
        for (let r = 0; r < rd[i]; r++) tokens.push({ t: 'r' });
        tokens.push({ t: 'n', v: vp[i], s: 0 });
        if (i < op.length) tokens.push({ t: 'op', op: op[i] });
      }
      const value = evalTokens(tokens);
      if (value == null) continue;
      for (const side of ['high', 'low']) {
        const dist = Math.abs(value - TARGET[side]);
        if (!best[side] || dist < best[side].dist - EPS) best[side] = { value, dist, tokens };
      }
    }
    return best;
  }

  // ---------- showdown ----------
  /** Is entry a better than entry b on `side`? (entries: {dist, nums}) */
  function better(side, a, b) {
    if (a.dist < b.dist - EPS) return true;
    if (a.dist > b.dist + EPS) return false;
    if (side === 'high') {
      const ma = Math.max(...a.nums.map(cardKey)); const mb = Math.max(...b.nums.map(cardKey));
      return ma > mb;
    }
    const ma = Math.min(...a.nums.map(cardKey)); const mb = Math.min(...b.nums.map(cardKey));
    return ma < mb;
  }
  function bestOf(side, entries) {
    let w = null;
    for (const e of entries) if (!w || better(side, e, w)) w = e;
    return w;
  }
  /**
   * entries: [{pid, side, dist (null = no valid equation), nums}], pot -> { payouts: {pid: amt}, highWinner, lowWinner, carry }
   */
  function settle(entries, pot) {
    const valid = entries.filter((e) => e.dist != null);
    const hi = valid.filter((e) => e.side === 'high');
    const lo = valid.filter((e) => e.side === 'low');
    const out = { payouts: {}, highWinner: null, lowWinner: null, carry: 0 };
    const hw = hi.length ? bestOf('high', hi) : null;
    const lw = lo.length ? bestOf('low', lo) : null;
    out.highWinner = hw ? hw.pid : null; out.lowWinner = lw ? lw.pid : null;
    if (hw && lw) {
      const hiShare = Math.ceil(pot / 2);
      out.payouts[hw.pid] = (out.payouts[hw.pid] || 0) + hiShare;
      out.payouts[lw.pid] = (out.payouts[lw.pid] || 0) + (pot - hiShare);
    } else if (hw || lw) {
      const w = hw || lw; out.payouts[w.pid] = pot;
    } else {
      out.carry = pot;
    }
    return out;
  }

  // ---------- game state ----------
  function createGame(names, opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const startChips = opts.startChips || CFG.startChips;
    const s = {
      rng,
      players: names.map((name, i) => ({
        id: i, name, human: i === 0 && !opts.allBots, chips: startChips, out: false,
        aggr: 0.85 + rng() * 0.35, hand: null, folded: true, bet: 0, contrib: 0, pendingX: 0,
      })),
      handNo: 0, maxHands: opts.maxHands || CFG.maxHands, survivors: opts.survivors || CFG.survivors,
      dealer: Math.floor(rng() * names.length), pot: 0, carry: 0, deck: [], ante: 1, cap: 0,
      phase: 'idle', street: 0, round: null, total: startChips * names.length, over: false,
      eqCache: {},
    };
    return s;
  }

  const alive = (s) => s.players.filter((p) => !p.out);
  const inHand = (s) => s.players.filter((p) => !p.out && !p.folded);
  function anteFor(handNo) { return 1 + Math.floor((handNo - 1) / 5); }

  /** Draw cards until a number card arrives; × and √ cards are resolved on the way. */
  function dealNumber(s, p, hidden, events) {
    for (;;) {
      if (!s.deck.length) s.deck = makeDeck(s.rng); // should not happen with ≤5 players
      const c = s.deck.pop();
      if (c.kind === 'num') {
        p.hand.nums.push({ v: c.v, s: c.s, hidden });
        events.push({ type: 'num', pid: p.id, hidden, card: { v: c.v, s: c.s } });
        return;
      }
      if (c.kind === 'root') {
        p.hand.roots++;
        events.push({ type: 'root', pid: p.id });
      } else {
        // × replaces one basic operator
        if (p.hand.ops.filter((o) => o !== '*').length > p.pendingX) {
          p.pendingX++;
          events.push({ type: 'times', pid: p.id });
          if (!p.human) resolveDiscard(s, p.id, botDiscardChoice(s, p.id), events);
        } else {
          events.push({ type: 'timesWasted', pid: p.id });
        }
      }
    }
  }

  /** Human (or bot) chooses which basic op the × replaces. */
  function resolveDiscard(s, pid, op, events) {
    const p = s.players[pid];
    if (p.pendingX <= 0) return false;
    const idx = p.hand.ops.indexOf(op);
    if (idx < 0 || op === '*') return false;
    p.hand.ops[idx] = '*';
    p.pendingX--;
    if (events) events.push({ type: 'discard', pid, op });
    return true;
  }
  function botDiscardChoice(s, pid) {
    const ops = s.players[pid].hand.ops;
    for (const o of ['-', '+', '/']) if (ops.includes(o)) return o;
    return null;
  }

  /** Start a new hand. Returns events. */
  function startHand(s) {
    const events = [];
    s.handNo++;
    s.ante = anteFor(s.handNo);
    s.deck = makeDeck(s.rng);
    s.pot = s.carry; s.carry = 0;
    const live = alive(s);
    // dealer moves to next alive player
    do { s.dealer = (s.dealer + 1) % s.players.length; } while (s.players[s.dealer].out);
    s.cap = Math.min(...live.map((p) => p.chips));
    for (const p of s.players) {
      p.folded = p.out; p.bet = 0; p.contrib = 0; p.pendingX = 0;
      p.hand = p.out ? null : { nums: [], ops: BASIC_OPS.slice(), roots: 0 };
    }
    for (const p of live) {
      const a = Math.min(s.ante, p.chips);
      p.chips -= a; p.contrib += a; s.pot += a;
    }
    events.push({ type: 'ante', amount: s.ante, cap: s.cap });
    // deal: one hidden, then two open, one at a time around the table
    const order = seatOrder(s);
    for (const hidden of [true, false, false]) for (const p of order) dealNumber(s, p, hidden, events);
    s.street = 1;
    startBetting(s);
    return events;
  }

  function seatOrder(s) {
    const out = [];
    for (let k = 1; k <= s.players.length; k++) {
      const p = s.players[(s.dealer + k) % s.players.length];
      if (!p.out && !p.folded) out.push(p);
    }
    return out;
  }

  function canAct(s, p) { return !p.out && !p.folded && p.contrib < s.cap; }

  function startBetting(s) {
    for (const p of s.players) p.bet = 0;
    const order = seatOrder(s);
    s.round = { currentBet: 0, raises: 0, need: order.filter((p) => canAct(s, p)).map((p) => p.id), order: order.map((p) => p.id), pos: 0 };
    s.phase = 'bet';
    if (inHand(s).length <= 1 || s.round.need.length === 0) s.round.need = [];
  }

  function toAct(s) {
    if (s.phase !== 'bet' || !s.round.need.length) return null;
    // the next player in seat order who still needs to act
    const o = s.round.order;
    for (let k = 0; k < o.length; k++) { const id = o[(s.round.pos + k) % o.length]; if (s.round.need.includes(id)) return id; }
    return null;
  }

  function raiseTargets(s, p) {
    const r = s.round;
    const maxTarget = s.cap - (p.contrib - p.bet);
    if (r.raises >= 3 || maxTarget <= r.currentBet) return [];
    const t = new Set();
    for (const inc of [2 * s.ante, 5 * s.ante]) t.add(Math.min(r.currentBet + inc, maxTarget));
    return [...t].sort((a, b) => a - b);
  }

  function legal(s, pid) {
    const p = s.players[pid];
    const callAmt = Math.min(s.round.currentBet - p.bet, s.cap - p.contrib);
    return { callAmt, canCheck: callAmt === 0, raises: raiseTargets(s, p) };
  }

  /** Apply action {type:'fold'|'check'|'call'|'raise', to}. Returns {ok, event}. */
  function act(s, pid, action) {
    if (toAct(s) !== pid) return { ok: false, err: 'not your turn' };
    const p = s.players[pid]; const r = s.round; const L = legal(s, pid);
    let event;
    if (action.type === 'fold') {
      p.folded = true; event = { type: 'fold', pid };
    } else if (action.type === 'check') {
      if (!L.canCheck) return { ok: false, err: 'cannot check' };
      event = { type: 'check', pid };
    } else if (action.type === 'call') {
      if (L.callAmt <= 0) return { ok: false, err: 'nothing to call' };
      pay(s, p, L.callAmt); event = { type: 'call', pid, amount: L.callAmt };
    } else if (action.type === 'raise') {
      if (!L.raises.includes(action.to)) return { ok: false, err: 'bad raise' };
      const amt = action.to - p.bet;
      pay(s, p, amt); r.currentBet = action.to; r.raises++;
      event = { type: 'raise', pid, to: action.to, amount: amt };
      r.need = r.order.filter((id) => id !== pid && canAct(s, s.players[id]));
    } else return { ok: false, err: 'unknown action' };
    r.pos = (r.order.indexOf(pid) + 1) % r.order.length;
    r.need = r.need.filter((id) => id !== pid && canAct(s, s.players[id]));
    if (inHand(s).length <= 1) r.need = [];
    return { ok: true, event };
  }
  function pay(s, p, amt) {
    if (amt > p.chips) throw new Error('overpay ' + p.name + ' ' + amt + ' > ' + p.chips);
    p.chips -= amt; p.bet += amt; p.contrib += amt; s.pot += amt;
  }

  function bettingOver(s) { return s.phase === 'bet' && toAct(s) == null; }

  /** After betting: deal the 4th card (street 1) or move to declaration (street 2). Returns events. */
  function advance(s) {
    const events = [];
    if (inHand(s).length <= 1) { s.phase = 'uncontested'; return events; }
    if (s.street === 1) {
      for (const p of seatOrder(s)) dealNumber(s, p, false, events);
      s.street = 2; startBetting(s);
    } else {
      s.phase = 'declare';
    }
    return events;
  }

  /** Award pot when everyone else folded. */
  function finishUncontested(s) {
    const w = inHand(s)[0];
    const won = s.pot; w.chips += won; s.pot = 0;
    s.phase = 'handover';
    return { winner: w.id, amount: won };
  }

  /**
   * Showdown. decls: {pid: {side:'high'|'low', tokens | null}}. Validates every equation.
   * Returns { entries, result }.
   */
  function showdown(s, decls) {
    const entries = [];
    for (const p of inHand(s)) {
      const d = decls[p.id];
      if (!d || (d.side !== 'high' && d.side !== 'low')) throw new Error('missing declaration for ' + p.name);
      let value = null;
      if (d.tokens && usesExactly(d.tokens, p.hand)) value = evalTokens(d.tokens);
      entries.push({ pid: p.id, side: d.side, value, dist: value == null ? null : Math.abs(value - TARGET[d.side]), nums: p.hand.nums, tokens: d.tokens });
    }
    const result = settle(entries, s.pot);
    for (const [pid, amt] of Object.entries(result.payouts)) s.players[pid].chips += amt;
    s.carry = result.carry; s.pot = 0;
    s.phase = 'handover';
    return { entries, result };
  }

  /** Eliminate broke players and check for game end. Returns {eliminated:[ids], over, finalCut:[ids]} */
  function endHand(s) {
    const eliminated = [];
    for (const p of s.players) if (!p.out && p.chips <= 0) { p.out = true; eliminated.push(p.id); }
    let finalCut = [];
    let live = alive(s);
    // Rare: too many busted at once — keep the survivors count by reviving none; game ends.
    // Ends when every human is out (one human locally; several in network play).
    const humans = s.players.filter((p) => p.human);
    const humanOut = humans.length > 0 && humans.every((p) => p.out);
    if (live.length <= s.survivors || humanOut) { s.over = true; }
    else if (s.handNo >= s.maxHands) {
      // final cut: lowest stacks are eliminated until `survivors` remain (ties: random)
      const order = shuffle(live, s.rng).sort((a, b) => b.chips - a.chips);
      finalCut = order.slice(s.survivors).map((p) => p.id);
      for (const id of finalCut) s.players[id].out = true;
      s.over = true;
    }
    if (s.over) s.phase = 'over';
    return { eliminated, finalCut, over: s.over };
  }

  // ---------- bot AI ----------
  /** What `viewer` can see of player p's hand: open numbers, ops, roots (ops/roots are public). */
  function unseenNumbers(s, viewer) {
    const seen = new Set();
    for (const p of s.players) {
      if (!p.hand) continue;
      for (const c of p.hand.nums) if (p.id === viewer || !c.hidden) seen.add(cardKey(c));
    }
    const out = [];
    for (let v = 0; v <= 9; v++) for (let su = 0; su < 4; su++) if (!seen.has(v * 4 + su)) out.push({ v, s: su });
    return out;
  }

  /** Simulated declarations of other players: each picks the side where their rank is better. */
  function shareFor(me, sims) {
    // sims: [{pid, hi:{dist}, lo:{dist}, nums}]
    const rank = (side, e) => sims.filter((o) => o !== e && better(side, side === 'high' ? o.hiE : o.loE, side === 'high' ? e.hiE : e.loE)).length;
    for (const e of sims) {
      e.hiE = { dist: e.hi ? e.hi.dist : Infinity, nums: e.nums };
      e.loE = { dist: e.lo ? e.lo.dist : Infinity, nums: e.nums };
    }
    for (const e of sims) {
      if (e.pid === me) continue;
      const rh = rank('high', e); const rl = rank('low', e);
      e.side = rh < rl ? 'high' : rl < rh ? 'low' : (e.hiE.dist <= e.loE.dist ? 'high' : 'low');
    }
    const meE = sims.find((e) => e.pid === me);
    const res = {};
    for (const side of ['high', 'low']) {
      meE.side = side;
      const entries = sims.map((e) => ({ pid: e.pid, side: e.side, dist: (e.side === 'high' ? e.hiE.dist : e.loE.dist), nums: e.nums }))
        .map((e) => (e.dist === Infinity ? Object.assign(e, { dist: null }) : e));
      const r = settle(entries, 1000);
      res[side] = (r.payouts[me] || 0) / 1000;
    }
    return res;
  }

  /** Monte Carlo pot share estimate for bot `pid`. Returns {high, low, best} (fractions of pot). */
  function estimate(s, pid, samples) {
    samples = samples || CFG.mcSamples;
    const rng = s.rng; const me = s.players[pid];
    const players = inHand(s);
    const pool = unseenNumbers(s, pid);
    const target = 4;
    let hiSum = 0; let loSum = 0;
    for (let k = 0; k < samples; k++) {
      const deck = shuffle(pool, rng); let di = 0;
      const sims = players.map((p) => {
        let nums;
        if (p.id === pid) nums = p.hand.nums.slice();
        else nums = p.hand.nums.map((c) => (c.hidden ? deck[di++] : c));
        while (nums.length < target) nums.push(deck[di++]);
        const sol = solve(nums, p.hand.ops, p.hand.roots);
        return { pid: p.id, hi: sol.high, lo: sol.low, nums };
      });
      const sh = shareFor(pid, sims);
      hiSum += sh.high; loSum += sh.low;
    }
    const high = hiSum / samples; const low = loSum / samples;
    void me;
    return { high, low, best: Math.max(high, low) };
  }

  function botAction(s, pid) {
    const rng = s.rng; const p = s.players[pid]; const L = legal(s, pid);
    const key = s.handNo + ':' + s.street + ':' + pid;
    if (!s.eqCache[key]) s.eqCache[key] = estimate(s, pid);
    const e = s.eqCache[key].best;
    const n = inHand(s).length;
    const ratio = e * n * p.aggr; // >1 means better than an even share
    const R = L.raises;
    if (L.canCheck) {
      if (R.length && ratio > 1.5) return { type: 'raise', to: ratio > 2.3 && rng() < 0.6 ? R[R.length - 1] : R[0] };
      if (R.length && rng() < 0.07 * p.aggr) return { type: 'raise', to: R[0] }; // bluff
      return { type: 'check' };
    }
    const potAfter = s.pot + L.callAmt;
    const need = L.callAmt / potAfter;
    if (e < need * 0.85 && rng() > 0.05) return { type: 'fold' };
    if (R.length && ratio > 1.8 && rng() < 0.55) return { type: 'raise', to: R[0] };
    return { type: 'call' };
  }

  /** Final bot declaration with its best equation for the chosen side. */
  function botDeclare(s, pid) {
    const p = s.players[pid];
    const est = estimate(s, pid, 40);
    const sol = solve(p.hand.nums, p.hand.ops, p.hand.roots);
    let side = est.high > est.low + 1e-6 ? 'high' : est.low > est.high + 1e-6 ? 'low' : (sol.high && sol.low && sol.high.dist <= sol.low.dist ? 'high' : 'low');
    if (!sol[side] && sol[side === 'high' ? 'low' : 'high']) side = side === 'high' ? 'low' : 'high';
    return { side, tokens: sol[side] ? sol[side].tokens : null, est };
  }

  const api = {
    SUITS, TARGET, CFG, opSym, cardKey, cardLabel,
    makeDeck, evalTokens, tokensToString, usesExactly, solve, better, settle,
    createGame, startHand, legal, act, toAct, bettingOver, advance, finishUncontested, showdown, endHand,
    resolveDiscard, botDiscardChoice, botAction, botDeclare, estimate, alive, inHand, anteFor,
  };
  if (typeof window !== 'undefined') window.EqHiLoEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
