/* Sniper Hold'em engine: pure logic + bot AI, no DOM. */
(function () {
  'use strict';

  const START = 60, TARGET = 75, MAX_HANDS = 25, MAX_RAISES = 3, ANTE = 1, MAX_CAP = 20;
  // Categories, weakest (1) to strongest (7). No suits, so no flushes.
  const CATS = { 1: 'High Card', 2: 'One Pair', 3: 'Two Pair', 4: 'Triple', 5: 'Straight', 6: 'Full House', 7: 'Four Card' };
  // Valid "top number" values for each snipe category.
  const SNIPE_TOPS = { 1: [7, 8, 9, 10], 2: r(1, 10), 3: r(2, 10), 4: r(1, 10), 5: r(5, 10), 6: r(1, 10), 7: r(1, 10) };
  function r(a, b) { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; }

  function shuffle(a, rng) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function makeDeck() { const d = []; for (let v = 1; v <= 10; v++) for (let k = 0; k < 4; k++) d.push(v); return d; }

  /** Evaluate best 5-card hand among up to 6 cards. Returns comparable array [cat, top, ...kickers]. */
  function evalHand(cards) {
    const cnt = new Array(11).fill(0);
    cards.forEach((c) => cnt[c]++);
    const desc = r(1, 10).reverse();
    const kick = (excl, n) => { const out = []; for (const v of desc) { let k = cnt[v] - (excl[v] || 0); while (k-- > 0 && out.length < n) out.push(v); } return out; };
    const quads = desc.filter((v) => cnt[v] >= 4);
    const trips = desc.filter((v) => cnt[v] >= 3);
    const pairs = desc.filter((v) => cnt[v] >= 2);
    if (quads.length) { const q = quads[0]; return [7, q].concat(kick({ [q]: 4 }, 1)); }
    if (trips.length) {
      const t = trips[0]; const p = pairs.find((v) => v !== t);
      if (p) return [6, t, p];
    }
    for (let top = 10; top >= 5; top--) {
      let ok = true; for (let v = top - 4; v <= top; v++) if (!cnt[v]) { ok = false; break; }
      if (ok) return [5, top];
    }
    if (trips.length) { const t = trips[0]; return [4, t].concat(kick({ [t]: 3 }, 2)); }
    if (pairs.length >= 2) { const a = pairs[0], b = pairs[1]; return [3, a, b].concat(kick({ [a]: 2, [b]: 2 }, 1)); }
    if (pairs.length === 1) { const p = pairs[0]; return [2, p].concat(kick({ [p]: 2 }, 3)); }
    return [1].concat(kick({}, 5));
  }
  function cmp(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; }
  const keyOf = (v) => v[0] + ':' + v[1];
  function describe(v) {
    const c = v[0], t = v[1];
    switch (c) {
      case 7: return 'Four Card of ' + t + 's';
      case 6: return 'Full House, ' + t + 's over ' + v[2] + 's';
      case 5: return 'Straight to ' + t;
      case 4: return 'Triple ' + t + 's';
      case 3: return 'Two Pair, ' + t + 's and ' + v[2] + 's';
      case 2: return 'Pair of ' + t + 's';
      default: return 'High Card ' + t;
    }
  }
  function snipeLabel(s) {
    const c = s.cat, t = s.top;
    return ({ 7: 'Four Card of ' + t + 's', 6: 'Full House with triple ' + t + 's', 5: 'Straight to ' + t, 4: 'Triple ' + t + 's', 3: 'Two Pair, top pair ' + t + 's', 2: 'Pair of ' + t + 's', 1: 'High Card ' + t })[c];
  }

  // ---------- Game state ----------
  function newGame(names, opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const g = {
      rng, handNo: 0, maxHands: opts.maxHands || MAX_HANDS,
      // Seats played by people. The match ends once all of them have escaped (local play: seat 0 only).
      humans: opts.humans || [0],
      players: names.map((n, i) => ({ name: n, bot: (opts.humans || [0]).indexOf(i) < 0, stack: START, hole: [], folded: false, escaped: false, contrib: 0, roundBet: 0, acted: false, style: 0.8 + rng() * 0.5 })),
      dealer: Math.floor(rng() * names.length), pot: 0, community: [], shown: 0,
      phase: 'idle', toAct: -1, currentBet: 0, raises: 0, cap: 0, snipes: [], snipeOrder: [], snipeTurn: 0,
      over: false, result: null, lastShowdown: null,
    };
    return g;
  }
  const seated = (g) => g.players.map((p, i) => i).filter((i) => !g.players[i].escaped);
  const live = (g) => seated(g).filter((i) => !g.players[i].folded);
  function nextSeat(g, i) { const n = g.players.length; for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (!g.players[j].escaped) return j; } return -1; }
  function totalChips(g) { return g.players.reduce((s, p) => s + p.stack, 0) + g.pot; }

  function startHand(g) {
    g.handNo++;
    g.dealer = nextSeat(g, g.dealer);
    const seats = seated(g);
    let deck = shuffle(makeDeck(), g.rng);
    g.pot = 0; g.snipes = []; g.lastShowdown = null;
    const msgs = [];
    seats.forEach((i) => { const p = g.players[i]; p.folded = false; p.contrib = 0; p.hole = [deck.pop(), deck.pop()]; });
    g.community = [deck.pop(), deck.pop(), deck.pop(), deck.pop()];
    g.shown = 2;
    g.cap = Math.min(MAX_CAP, Math.min.apply(null, seats.map((i) => g.players[i].stack)));
    seats.forEach((i) => { const p = g.players[i]; p.stack -= ANTE; p.contrib += ANTE; g.pot += ANTE; });
    msgs.push('Hand ' + g.handNo + ': everyone antes ' + ANTE + '. Betting cap this hand: ' + g.cap + ' per player.');
    msgs.push('Community cards: ' + g.community.slice(0, 2).join(', ') + ' (two more hidden).');
    beginRound(g, 'bet1');
    if (g.toAct === -1 || roundDone(g)) msgs.push.apply(msgs, endRound(g));
    return msgs;
  }
  function canAct(g, i) { const p = g.players[i]; return !p.escaped && !p.folded && p.contrib < g.cap; }
  function beginRound(g, phase) {
    g.phase = phase; g.currentBet = 0; g.raises = 0;
    g.players.forEach((p) => { p.roundBet = 0; p.acted = false; });
    g.toAct = firstActor(g, g.dealer);
  }
  function firstActor(g, from) {
    let j = from;
    for (let k = 0; k < g.players.length; k++) { j = nextSeat(g, j); if (canAct(g, j)) return j; }
    return -1;
  }
  function roundDone(g) {
    if (live(g).length <= 1) return true;
    return live(g).every((i) => { const p = g.players[i]; return !canAct(g, i) || (p.acted && p.roundBet === g.currentBet); });
  }

  /** Legal options for current actor. */
  function legal(g) {
    const i = g.toAct, p = g.players[i];
    const toCall = g.currentBet - p.roundBet;
    const maxTo = p.roundBet + (g.cap - p.contrib); // maximum round bet total
    const canRaise = g.raises < MAX_RAISES && maxTo > g.currentBet;
    return { player: i, toCall, canCheck: toCall === 0, canRaise, minTo: g.currentBet + 1, maxTo };
  }

  /** action: {type:'fold'|'check'|'call'|'raise', to?} -> messages */
  function act(g, action) {
    if (g.phase !== 'bet1' && g.phase !== 'bet2') throw new Error('not a betting phase');
    const i = g.toAct, p = g.players[i], L = legal(g);
    const msgs = [];
    const pay = (amt) => { p.stack -= amt; p.contrib += amt; p.roundBet += amt; g.pot += amt; };
    if (action.type === 'raise' && !L.canRaise) action = { type: L.canCheck ? 'check' : 'call' };
    if (action.type === 'check' && !L.canCheck) action = { type: 'fold' };
    if (action.type === 'call' && L.toCall === 0) action = { type: 'check' };
    switch (action.type) {
      case 'fold': p.folded = true; msgs.push(p.name + ' folds.'); break;
      case 'check': msgs.push(p.name + ' checks.'); break;
      case 'call': pay(L.toCall); msgs.push(p.name + ' calls ' + L.toCall + '.'); break;
      case 'raise': {
        const to = Math.max(L.minTo, Math.min(L.maxTo, Math.floor(action.to)));
        const wasBet = g.currentBet === 0;
        pay(to - p.roundBet); g.currentBet = to; g.raises++;
        g.players.forEach((q, j) => { if (j !== i) q.acted = false; });
        msgs.push(p.name + (wasBet ? ' bets ' : ' raises to ') + to + (p.contrib === g.cap ? ' (cap reached)' : '') + '.');
        break;
      }
      default: throw new Error('bad action');
    }
    p.acted = true;
    if (roundDone(g)) msgs.push.apply(msgs, endRound(g));
    else {
      let j = i;
      for (let k = 0; k < g.players.length; k++) { j = nextSeat(g, j); if (canAct(g, j) && !(g.players[j].acted && g.players[j].roundBet === g.currentBet)) break; }
      g.toAct = j;
    }
    return msgs;
  }
  function endRound(g) {
    const msgs = [];
    if (live(g).length === 1) { msgs.push.apply(msgs, awardUncontested(g)); return msgs; }
    if (g.phase === 'bet1') {
      g.shown = 4;
      msgs.push('Two more community cards: ' + g.community.slice(2).join(', ') + '.');
      beginRound(g, 'bet2');
      if (g.toAct === -1 || roundDone(g)) msgs.push.apply(msgs, endRound(g));
    } else {
      g.phase = 'snipe'; g.toAct = -1;
      // snipe order: live players starting left of dealer
      const order = []; let j = g.dealer;
      for (let k = 0; k < g.players.length; k++) { j = nextSeat(g, j); if (!g.players[j].folded && !g.players[j].escaped && order.indexOf(j) < 0) order.push(j); }
      g.snipeOrder = order; g.snipeTurn = 0;
      msgs.push('Snipe phase: each player in the hand may name one hand to disqualify.');
    }
    return msgs;
  }
  function awardUncontested(g) {
    const w = live(g)[0];
    g.players[w].stack += g.pot;
    const msg = g.players[w].name + ' wins ' + g.pot + ' chips (everyone else folded).';
    g.lastShowdown = { uncontested: true, winners: [w], pot: g.pot, hands: {} };
    g.pot = 0; g.phase = 'handover'; g.toAct = -1;
    return [msg];
  }

  function currentSniper(g) { return g.phase === 'snipe' ? g.snipeOrder[g.snipeTurn] : -1; }
  /** snipe: {cat, top} or null (pass) */
  function applySnipe(g, snipe) {
    const i = currentSniper(g);
    if (i == null || i < 0) throw new Error('not snipe phase');
    const p = g.players[i];
    let msg;
    if (snipe && CATS[snipe.cat] && SNIPE_TOPS[snipe.cat].indexOf(snipe.top) >= 0) {
      g.snipes.push({ by: i, cat: snipe.cat, top: snipe.top });
      msg = p.name + ' snipes: ' + snipeLabel(snipe) + '!';
    } else msg = p.name + ' passes (no snipe).';
    g.snipeTurn++;
    const msgs = [msg];
    if (g.snipeTurn >= g.snipeOrder.length) msgs.push.apply(msgs, showdown(g));
    return msgs;
  }

  function bestOf(g, i) { return evalHand(g.players[i].hole.concat(g.community)); }
  function showdown(g) {
    const ids = live(g), msgs = [];
    const keys = new Set(g.snipes.map((s) => s.cat + ':' + s.top));
    const hands = {};
    ids.forEach((i) => { const v = bestOf(g, i); hands[i] = { value: v, sniped: keys.has(keyOf(v)) }; });
    let pool = ids.filter((i) => !hands[i].sniped);
    let allSniped = false;
    if (!pool.length) { pool = ids.slice(); allSniped = true; }
    let best = null; pool.forEach((i) => { if (!best || cmp(hands[i].value, best) > 0) best = hands[i].value; });
    const winners = allSniped ? pool : pool.filter((i) => cmp(hands[i].value, best) === 0);
    // order winners from dealer's left for odd chips
    const ordered = []; let j = g.dealer;
    for (let k = 0; k < g.players.length; k++) { j = nextSeat(g, j); if (winners.indexOf(j) >= 0 && ordered.indexOf(j) < 0) ordered.push(j); }
    const share = Math.floor(g.pot / ordered.length); let rem = g.pot - share * ordered.length;
    const won = {};
    ordered.forEach((w) => { const amt = share + (rem > 0 ? 1 : 0); if (rem > 0) rem--; g.players[w].stack += amt; won[w] = amt; });
    ids.forEach((i) => msgs.push(g.players[i].name + ' shows ' + g.players[i].hole.join(' & ') + ': ' + describe(hands[i].value) + (hands[i].sniped ? ' (SNIPED)' : '')));
    if (allSniped) msgs.push('Every hand was sniped! The pot of ' + g.pot + ' is split.');
    else msgs.push(ordered.map((w) => g.players[w].name).join(' & ') + ' win' + (ordered.length === 1 ? 's ' : ' ') + g.pot + ' chips with ' + describe(best) + '.');
    g.lastShowdown = { uncontested: false, winners: ordered, won, pot: g.pot, hands, allSniped };
    g.pot = 0; g.phase = 'handover'; g.toAct = -1;
    return msgs;
  }

  /** After a hand: escapes / eliminations. Returns messages; sets g.over/g.result. */
  function endHand(g) {
    const msgs = [];
    const busted = seated(g).filter((i) => g.players[i].stack <= 0);
    const humans = g.humans || [0];
    const humanIn = (list) => { for (const i of list) if (humans.indexOf(i) >= 0) return i; return -1; };
    if (busted.length) {
      const hb = humanIn(busted);
      g.over = true;
      g.result = { win: hb !== 0, reason: 'bust', eliminated: hb >= 0 ? hb : busted[0] };
      msgs.push(g.players[g.result.eliminated].name + ' is out of chips and is eliminated!');
      return msgs;
    }
    seated(g).forEach((i) => {
      if (g.players[i].stack >= TARGET) { g.players[i].escaped = true; msgs.push(g.players[i].name + ' reaches ' + g.players[i].stack + ' chips and escapes the prison!'); }
    });
    if (humans.every((i) => g.players[i].escaped)) { g.over = true; g.result = { win: true, reason: 'escape' }; return msgs; }
    const left = seated(g);
    if (left.length === 1) {
      g.over = true; g.result = { win: left[0] !== 0, reason: 'last', eliminated: left[0] };
      msgs.push(g.players[left[0]].name + ' is the last prisoner left and is eliminated.');
      return msgs;
    }
    if (g.handNo >= g.maxHands) {
      const min = Math.min.apply(null, left.map((i) => g.players[i].stack));
      const lows = left.filter((i) => g.players[i].stack === min);
      const hl = humanIn(lows);
      g.over = true; g.result = { win: hl !== 0, reason: 'time', eliminated: hl >= 0 ? hl : lows[0] };
      msgs.push('Hand limit reached. ' + g.players[g.result.eliminated].name + ' has the fewest chips (' + min + ') and is eliminated.');
    }
    return msgs;
  }

  // ---------- Bot AI ----------
  function unseen(g, i) {
    const d = makeDeck();
    const rm = (c) => { const k = d.indexOf(c); if (k >= 0) d.splice(k, 1); };
    g.players[i].hole.forEach(rm); g.community.slice(0, g.shown).forEach(rm);
    return d;
  }
  /** Monte Carlo equity (share of pot) for player i against live opponents. */
  function equity(g, i, iters) {
    iters = iters || 250;
    const opps = live(g).filter((j) => j !== i);
    const base = unseen(g, i), comm0 = g.community.slice(0, g.shown), me = g.players[i].hole;
    let score = 0;
    for (let t = 0; t < iters; t++) {
      const d = shuffle(base, g.rng);
      const comm = comm0.concat(d.splice(0, 4 - comm0.length));
      const mine = evalHand(me.concat(comm));
      let best = 0, ties = 1;
      for (const o of opps) { const v = evalHand([d.pop(), d.pop()].concat(comm)); const c = cmp(v, mine); if (c > 0) { best = 1; break; } if (c === 0) ties++; }
      if (!best) score += 1 / ties;
    }
    return score / iters;
  }
  function botBet(g) {
    const i = g.toAct, p = g.players[i], L = legal(g), rng = g.rng;
    const n = live(g).length;
    const e = equity(g, i, 200);
    const s = e * n; // 1 = average strength
    const style = p.style;
    // urgency: short stacks / late game play looser
    const late = g.handNo / g.maxHands;
    const loose = 0.04 * late + (p.stack < 40 ? 0.04 : 0);
    const raiseTo = () => {
      const pot = g.pot;
      const size = Math.max(1, Math.round(pot * (0.3 + 0.4 * rng()) * Math.min(2, s - 0.6) * style));
      return Math.min(L.maxTo, g.currentBet + size);
    };
    if (L.canCheck) {
      if (L.canRaise && (s > 1.5 / style || rng() < 0.07 * style)) return { type: 'raise', to: raiseTo() };
      return { type: 'check' };
    }
    const odds = L.toCall / (g.pot + L.toCall);
    if (e > odds + 0.06 - loose) {
      if (L.canRaise && s > 1.9 / style && rng() < 0.65) return { type: 'raise', to: raiseTo() };
      return { type: 'call' };
    }
    if (e > odds - 0.06 && rng() < 0.3 + loose * 3) return { type: 'call' };
    return { type: 'fold' };
  }
  /** Bot chooses a snipe: the opponent hand most likely to beat it. */
  function botSnipe(g) {
    const i = currentSniper(g), rng = g.rng;
    const mine = bestOf(g, i), myKey = keyOf(mine);
    const opps = live(g).filter((j) => j !== i);
    const taken = new Set(g.snipes.map((s) => s.cat + ':' + s.top));
    const base = unseen(g, i);
    const freq = {}; const iters = 300;
    for (let t = 0; t < iters; t++) {
      const d = shuffle(base, rng);
      let best = null;
      for (const o of opps) {
        const v = evalHand([d.pop(), d.pop()].concat(g.community));
        if (taken.has(keyOf(v))) continue;
        if (!best || cmp(v, best) > 0) best = v;
      }
      if (best && cmp(best, mine) > 0) { const k = keyOf(best); if (k !== myKey) freq[k] = (freq[k] || 0) + 1; }
    }
    let bk = null, bf = 0;
    Object.keys(freq).forEach((k) => { if (!taken.has(k) && freq[k] > bf) { bf = freq[k]; bk = k; } });
    if (!bk || bf / iters < 0.08) return null;
    const [cat, top] = bk.split(':').map(Number);
    return { cat, top };
  }

  const api = { START, TARGET, MAX_CAP, MAX_HANDS, MAX_RAISES, ANTE, CATS, SNIPE_TOPS, evalHand, cmp, describe, snipeLabel, keyOf,
    newGame, startHand, legal, act, currentSniper, applySnipe, endHand, botBet, botSnipe, equity, bestOf, totalChips, seated, live, makeDeck };
  if (typeof window !== 'undefined') window.SniperEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
