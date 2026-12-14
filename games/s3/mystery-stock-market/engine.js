/*
 * Mystery Stock Market — pure engine (no DOM).
 * Ten fictional companies; each one's price follows a hidden rule drawn from a fixed rule library.
 * Rule words are revealed in quarters (rounds 1 / 6 / 11 / 16). Players trade for 20 rounds.
 */
(function () {
  'use strict';

  const ROUNDS = 20;
  const START_CASH = 100000;
  const START_PIECES = 2;
  const PIECE_CASH = 10000;
  const MIN_PRICE = 100;
  const COMPANIES = ['Nimbus', 'Quarry', 'Helix', 'Orca', 'Pylon', 'Vortex', 'Ember', 'Kestrel', 'Lumen', 'Tundra'];
  const ICONS = ['☁️', '⛏️', '🧬', '🐋', '🗼', '🌀', '🔥', '🦅', '💡', '🏔️'];
  const NC = COMPANIES.length;

  const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const ord = (k) => k + (k === 1 ? 'st' : k === 2 ? 'nd' : k === 3 ? 'rd' : 'th');
  const move = (p, pct) => Math.max(MIN_PRICE, Math.round(p * (100 + pct) / 100));
  const has = (v) => v !== null && v !== undefined;

  // ---------- Rule library ----------
  // f(view, c, t, p, assumeBuy) -> next price (P[t+1]) or null when inputs are not visible.
  // view.P[c][i] price during round i (null if hidden); view.vol[t][c] = {buy, sell} or null.
  const A4 = [5, 10, 15, 20];
  const T = [
    {
      id: 'parity', grid: () => cross({ a: A4, b: A4, odd: [true, false] }),
      text: (p) => p.odd ? `Rises ${p.a}% on odd rounds and falls ${p.b}% on even rounds.` : `Rises ${p.a}% on even rounds and falls ${p.b}% on odd rounds.`,
      f: (v, c, t, p) => { const x = v.P[c][t]; if (!has(x)) return null; return (t % 2 === 1) === p.odd ? move(x, p.a) : move(x, -p.b); },
    },
    {
      id: 'period', grid: () => cross({ a: [5, 10], b: [20, 25, 30], k: [3, 4, 5] }),
      text: (p) => `Rises ${p.a}% each round but falls ${p.b}% on every ${ord(p.k)} round.`,
      f: (v, c, t, p) => { const x = v.P[c][t]; if (!has(x)) return null; return t % p.k === 0 ? move(x, -p.b) : move(x, p.a); },
    },
    {
      id: 'follow', grid: () => cross({ a: A4, y: range(NC) }),
      text: (p) => `Moves the same way ${COMPANIES[p.y]} moved last round, by ${p.a}%.`,
      f: (v, c, t, p) => {
        const x = v.P[c][t], y1 = v.P[p.y][t], y0 = v.P[p.y][t - 1];
        if (!has(x) || !has(y1) || !has(y0)) return null;
        return y1 > y0 ? move(x, p.a) : y1 < y0 ? move(x, -p.a) : x;
      },
    },
    {
      id: 'oppose', grid: () => cross({ a: A4, y: range(NC) }),
      text: (p) => `Moves the opposite way ${COMPANIES[p.y]} moved last round, by ${p.a}%.`,
      f: (v, c, t, p) => {
        const x = v.P[c][t], y1 = v.P[p.y][t], y0 = v.P[p.y][t - 1];
        if (!has(x) || !has(y1) || !has(y0)) return null;
        return y1 > y0 ? move(x, -p.a) : y1 < y0 ? move(x, p.a) : x;
      },
    },
    {
      id: 'demand', grid: () => cross({ a: A4, b: A4 }), demand: true,
      text: (p) => `Rises ${p.a}% if more players bought it than sold it this round, otherwise falls ${p.b}%.`,
      f: (v, c, t, p, assumeBuy) => {
        const x = v.P[c][t]; if (!has(x)) return null;
        const vol = v.vol[t] && v.vol[t][c];
        const buyMaj = vol ? vol.buy > vol.sell : assumeBuy;
        if (!has(buyMaj)) return null;
        return buyMaj ? move(x, p.a) : move(x, -p.b);
      },
    },
    {
      id: 'contra', grid: () => cross({ a: A4, b: A4 }), demand: true,
      text: (p) => `Falls ${p.a}% if more players bought it than sold it this round, otherwise rises ${p.b}%.`,
      f: (v, c, t, p, assumeBuy) => {
        const x = v.P[c][t]; if (!has(x)) return null;
        const vol = v.vol[t] && v.vol[t][c];
        const buyMaj = vol ? vol.buy > vol.sell : assumeBuy;
        if (!has(buyMaj)) return null;
        return buyMaj ? move(x, -p.a) : move(x, p.b);
      },
    },
    {
      id: 'below', grid: () => cross({ a: A4, b: A4, y: range(NC) }),
      text: (p) => `Rises ${p.a}% while priced below ${COMPANIES[p.y]}, otherwise falls ${p.b}%.`,
      f: (v, c, t, p) => { const x = v.P[c][t], y = v.P[p.y][t]; if (!has(x) || !has(y)) return null; return x < y ? move(x, p.a) : move(x, -p.b); },
    },
    {
      id: 'until', grid: () => cross({ a: [5, 10, 15], b: [5, 10, 15], k: [6, 8, 10, 12, 14] }),
      text: (p) => `Rises ${p.a}% every round up to round ${p.k}, then falls ${p.b}% every round.`,
      f: (v, c, t, p) => { const x = v.P[c][t]; if (!has(x)) return null; return t <= p.k ? move(x, p.a) : move(x, -p.b); },
    },
    {
      id: 'band', grid: () => cross({ a: A4, b: A4, n: [3000, 5000, 7000] }),
      text: (p) => `Rises ${p.a}% while priced below ${fmt(p.n)} won, otherwise falls ${p.b}%.`,
      f: (v, c, t, p) => { const x = v.P[c][t]; if (!has(x)) return null; return x < p.n ? move(x, p.a) : move(x, -p.b); },
    },
    {
      id: 'market', grid: () => cross({ a: A4, b: A4 }),
      text: (p) => `Rises ${p.a}% if most other stocks rose last round, otherwise falls ${p.b}%.`,
      f: (v, c, t, p) => {
        const x = v.P[c][t]; if (!has(x)) return null;
        let rose = 0;
        for (let o = 0; o < NC; o++) {
          if (o === c) continue;
          const a = v.P[o][t], b = v.P[o][t - 1];
          if (!has(a) || !has(b)) return null;
          if (a > b) rose++;
        }
        return rose >= 5 ? move(x, p.a) : move(x, -p.b);
      },
    },
    {
      id: 'bounce', grid: () => cross({ a: A4, b: A4 }),
      text: (p) => `Rises ${p.a}% if it fell last round, otherwise falls ${p.b}%.`,
      f: (v, c, t, p) => { const x = v.P[c][t], x0 = v.P[c][t - 1]; if (!has(x) || !has(x0)) return null; return x < x0 ? move(x, p.a) : move(x, -p.b); },
    },
  ];

  function range(n) { return Array.from({ length: n }, (_, i) => i); }
  function cross(spec) {
    let out = [{}];
    for (const [k, vals] of Object.entries(spec)) {
      const next = [];
      for (const o of out) for (const v of vals) next.push(Object.assign({}, o, { [k]: v }));
      out = next;
    }
    return out;
  }

  // Candidate list for company c: every library rule that is legal for c.
  const CAND_CACHE = [];
  function candidatesFor(c) {
    if (CAND_CACHE[c]) return CAND_CACHE[c];
    const list = [];
    T.forEach((tpl, ti) => {
      for (const p of tpl.grid()) {
        if ('y' in p && p.y === c) continue;
        const text = tpl.text(p);
        list.push({ ti, p, text, tokens: text.split(' '), key: ti + ':' + JSON.stringify(p) });
      }
    });
    CAND_CACHE[c] = list;
    return list;
  }

  // ---------- Game ----------
  function shuffle(a, rng) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  function newGame(opts) {
    const rng = (opts && opts.rng) || Math.random;
    const names = (opts && opts.names) || ['You', 'Bot 1', 'Bot 2', 'Bot 3', 'Bot 4', 'Bot 5'];
    const LV = { easy: { focus: 2, noise: 5 }, normal: { focus: 4, noise: 1.5 }, hard: { focus: 10, noise: 0.5 } };
    const lv = LV[(opts && opts.level) || 'normal'] || LV.normal;
    const tplOrder = shuffle(range(T.length), rng).slice(0, NC);
    const companies = range(NC).map((c) => {
      const ti = tplOrder[c];
      const opts2 = candidatesFor(c).filter((k) => k.ti === ti);
      const rule = opts2[Math.floor(rng() * opts2.length)];
      return { name: COMPANIES[c], icon: ICONS[c], rule, order: shuffle(range(rule.tokens.length), rng) };
    });
    const P = range(NC).map(() => {
      const p0 = 1000 + Math.floor(rng() * 81) * 100; // 1,000 .. 9,000
      const p1 = Math.max(MIN_PRICE, Math.round(p0 * (0.85 + rng() * 0.3) / 10) * 10);
      return [p0, p1 === p0 ? p0 + 50 : p1];
    });
    const players = names.map((name, i) => ({
      id: i, name, bot: i !== 0 || !!(opts && opts.allBots),
      cash: START_CASH, pieces: START_PIECES, piecesToCash: 0, holdings: new Array(NC).fill(0),
      bonus: new Array(NC).fill(0), secretUsed: false,
      style: { focus: lv.focus, edge: 1 + rng() * 3, noise: (1 + rng() * 5) * lv.noise, aggro: 0.45 + rng() * 0.5, curious: 0.2 + rng() * 0.4 },
    }));
    const g = {
      round: 1, over: false, companies, players, P, vol: [null], net: null, secrets: [],
      checked: range(NC).map(() => 1), // next transition index to check publicly
      publicCands: range(NC).map((c) => candidatesFor(c).slice()),
      rng,
    };
    g.net = players.map(() => new Array(NC).fill(0));
    return g;
  }

  const globalStage = (r) => (r >= 16 ? 4 : r >= 11 ? 3 : r >= 6 ? 2 : 1);
  function stageFor(g, pid, c) { return g.over ? 4 : Math.min(4, globalStage(g.round) + g.players[pid].bonus[c]); }

  // Is price index i of company c visible to pid right now? (pid = -1 means "public")
  function priceVisible(g, pid, c, i) {
    if (i > g.round) return false;
    if (g.over) return true;
    for (const s of g.secrets) {
      if (s.c === c && s.owner !== pid && (i === s.r + 1 || i === s.r + 2) && g.round <= s.r + 2) return false;
    }
    return true;
  }
  function volVisible(g, pid, c, t) {
    if (t >= g.round || t < 1) return false;
    if (g.over) return true;
    return !g.secrets.some((s) => s.c === c && s.owner !== pid && t === s.r + 1 && g.round <= s.r + 2);
  }
  function secretActive(g, c) { return g.secrets.some((s) => s.c === c && g.round <= s.r + 2); }
  function hiddenFor(g, pid, c) { return !priceVisible(g, pid, c, g.round); }

  function viewState(g, pid) {
    const P = range(NC).map((c) => g.P[c].map((x, i) => (priceVisible(g, pid, c, i) ? x : null)));
    const vol = g.vol.map((row, t) => (row ? row.map((v, c) => (volVisible(g, pid, c, t) ? v : null)) : null));
    return { P, vol };
  }

  function maskFor(g, pid, c) {
    const co = g.companies[c];
    const n = co.rule.tokens.length;
    const k = Math.ceil(n * stageFor(g, pid, c) / 4);
    const shown = new Set(co.order.slice(0, k));
    return co.rule.tokens.map((w, i) => (shown.has(i) ? { w, len: w.length } : { w: null, len: w.length }));
  }

  function canTrade(g, pid, c) { return !g.over && !hiddenFor(g, pid, c); }
  function price(g, c) { return g.P[c][g.round]; }

  function trade(g, pid, c, qty) {
    qty = Math.trunc(qty);
    if (!qty) return { ok: false, msg: 'Enter a quantity.' };
    if (!canTrade(g, pid, c)) return { ok: false, msg: 'That stock is under a Secret: trading is frozen for you.' };
    const pl = g.players[pid], pr = price(g, c);
    if (qty > 0) {
      if (qty * pr > pl.cash) return { ok: false, msg: 'Not enough cash.' };
      pl.cash -= qty * pr; pl.holdings[c] += qty;
    } else {
      if (-qty > pl.holdings[c]) return { ok: false, msg: 'You do not own that many shares.' };
      pl.cash += -qty * pr; pl.holdings[c] += qty;
    }
    g.net[pid][c] += qty;
    return { ok: true };
  }
  function maxBuy(g, pid, c) { return Math.floor(g.players[pid].cash / price(g, c)); }

  function usePieceCash(g, pid) {
    const pl = g.players[pid];
    if (g.over || pl.pieces < 1) return { ok: false, msg: 'No pieces left.' };
    pl.pieces--; pl.cash += PIECE_CASH; pl.piecesToCash++;
    return { ok: true };
  }
  function usePieceReveal(g, pid, c) {
    const pl = g.players[pid];
    if (g.over || pl.pieces < 1) return { ok: false, msg: 'No pieces left.' };
    if (stageFor(g, pid, c) >= 4) return { ok: false, msg: 'That rule is already fully revealed to you.' };
    pl.pieces--; pl.bonus[c]++;
    return { ok: true };
  }
  function declareSecret(g, pid, c) {
    const pl = g.players[pid];
    if (g.over) return { ok: false, msg: 'Game over.' };
    if (pl.secretUsed) return { ok: false, msg: 'You already used your Secret.' };
    if (g.round >= ROUNDS) return { ok: false, msg: 'Too late: no rounds left to hide.' };
    if (secretActive(g, c) || g.secrets.some((s) => s.c === c && s.r === g.round)) return { ok: false, msg: 'That stock is already under a Secret.' };
    if (hiddenFor(g, pid, c)) return { ok: false, msg: 'You cannot see that stock right now.' };
    pl.secretUsed = true;
    g.secrets.push({ owner: pid, c, r: g.round });
    return { ok: true };
  }

  // Apply the true rules for transition t (P[t] -> P[t+1]).
  function endRound(g) {
    if (g.over) return null;
    const t = g.round;
    const row = range(NC).map((c) => {
      let buy = 0, sell = 0;
      g.players.forEach((_, pid) => { const n = g.net[pid][c]; if (n > 0) buy++; else if (n < 0) sell++; });
      return { buy, sell };
    });
    g.vol[t] = row;
    const truth = { P: g.P, vol: g.vol };
    const next = range(NC).map((c) => {
      const co = g.companies[c];
      const v = T[co.rule.ti].f(truth, c, t, co.rule.p);
      if (!has(v)) throw new Error('rule produced null on truth');
      return v;
    });
    next.forEach((v, c) => g.P[c].push(v));
    g.net = g.players.map(() => new Array(NC).fill(0));
    const prevStage = globalStage(t);
    g.round++;
    if (g.round > ROUNDS) {
      g.over = true;
      g.players.forEach((pl) => { if (pl.pieces > 0) { pl.cash += pl.pieces * PIECE_CASH; pl.piecesToCash += pl.pieces; pl.pieces = 0; } });
    }
    updatePublic(g);
    return { round: g.round, over: g.over, stageUp: !g.over && globalStage(g.round) > prevStage };
  }

  // Filter each company's publicly-consistent candidate set using transitions everyone can see.
  function updatePublic(g) {
    const pub = viewState(g, -1);
    for (let c = 0; c < NC; c++) {
      while (g.checked[c] < g.round) {
        const t = g.checked[c];
        const actual = pub.P[c][t + 1];
        if (!has(actual)) break;
        // all inputs this transition could use must be public
        let ok = true;
        for (let o = 0; o < NC && ok; o++) if (!has(pub.P[o][t]) || !has(pub.P[o][t - 1])) ok = false;
        if (!ok || !pub.vol[t] || !has(pub.vol[t][c])) break;
        g.publicCands[c] = g.publicCands[c].filter((k) => T[k.ti].f(pub, c, t, k.p) === actual);
        g.checked[c]++;
      }
    }
  }

  function textMatches(k, mask) {
    if (k.tokens.length !== mask.length) return false;
    for (let i = 0; i < mask.length; i++) {
      const m = mask[i];
      if (m.w !== null ? k.tokens[i] !== m.w : k.tokens[i].length !== m.len) return false;
    }
    return true;
  }
  function candidatesForPlayer(g, pid, c) {
    const mask = maskFor(g, pid, c);
    return g.publicCands[c].filter((k) => textMatches(k, mask));
  }

  // Expected next-round return of company c from pid's point of view.
  function analyze(g, pid, c, view) {
    view = view || viewState(g, pid);
    const cands = candidatesForPlayer(g, pid, c);
    const t = g.round, x = view.P[c][t];
    if (!has(x) || !cands.length) return { exp: 0, conf: 0, n: cands.length };
    let sum = 0, up = 0, down = 0, cnt = 0;
    for (const k of cands) {
      const tpl = T[k.ti];
      const outs = tpl.demand ? [[tpl.f(view, c, t, k.p, true), 0.4], [tpl.f(view, c, t, k.p, false), 0.6]] : [[tpl.f(view, c, t, k.p), 1]];
      for (const [nx, w] of outs) {
        if (!has(nx)) { cnt += w; continue; }
        const r = (nx - x) / x;
        sum += r * w; cnt += w;
        if (r > 0) up += w; else if (r < 0) down += w;
      }
    }
    return { exp: sum / cnt, conf: Math.max(up, down) / cnt, n: cands.length };
  }

  // ---------- Bot AI ----------
  function gauss(rng) { return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng()); }

  function botAct(g, pid) {
    const rng = g.rng, pl = g.players[pid], st = pl.style;
    const events = [];
    // Pieces: last round -> cash; early on, sometimes buy a peek at the murkiest rule.
    if (g.round === ROUNDS) { while (pl.pieces > 0) usePieceCash(g, pid); }
    else if (pl.pieces > 1 - (g.round > 8 ? 1 : 0) && g.round >= 2 && g.round <= 14 && rng() < st.curious) {
      let best = -1, bestN = 3;
      for (let c = 0; c < NC; c++) {
        if (stageFor(g, pid, c) >= 4 || hiddenFor(g, pid, c)) continue;
        const n = candidatesForPlayer(g, pid, c).length;
        if (n > bestN) { bestN = n; best = c; }
      }
      if (best >= 0 && usePieceReveal(g, pid, best).ok) events.push({ type: 'piece' });
    }
    const view = viewState(g, pid);
    // Limited attention: a bot studies the stocks it holds plus a few others each round.
    const focus = new Set(shuffle(range(NC), rng).slice(0, st.focus));
    const info = range(NC).map((c) => {
      if (!canTrade(g, pid, c)) return null;
      if (!focus.has(c) && !pl.holdings[c]) return null;
      const a = analyze(g, pid, c, view);
      const noise = gauss(rng) * st.noise / 100 * (1 - 0.6 * a.conf);
      return { c, exp: a.exp + noise, conf: a.conf, raw: a.exp };
    });
    // Sell anything expected to fall.
    for (const it of info) {
      if (it && pl.holdings[it.c] > 0 && it.exp < 0) trade(g, pid, it.c, -pl.holdings[it.c]);
    }
    // Buy the best one or two.
    const picks = info.filter((it) => it && it.exp * 100 > st.edge).sort((a, b) => b.exp - a.exp).slice(0, 2);
    picks.forEach((it, idx) => {
      const share = (idx === 0 ? 0.75 : 1) * st.aggro * (0.5 + 0.5 * it.conf);
      const budget = pl.cash * Math.min(1, share);
      const q = Math.floor(budget / price(g, it.c));
      if (q > 0) trade(g, pid, it.c, q);
    });
    // Secret: hide a big, confident position.
    if (!pl.secretUsed && g.round >= 4 && g.round <= 17) {
      const worth = netWorth(g, pid);
      const big = info.filter((it) => it && pl.holdings[it.c] * price(g, it.c) > worth * 0.3 && it.conf >= 0.7 && !secretActive(g, it.c));
      if ((big.length && rng() < 0.35) || (g.round === 17 && rng() < 0.6)) {
        let c = big.length ? big[0].c : null;
        if (c === null) {
          const alt = info.filter((x) => x && !secretActive(g, x.c) && pl.holdings[x.c] > 0)
            .sort((a, b) => pl.holdings[b.c] * price(g, b.c) - pl.holdings[a.c] * price(g, a.c))[0];
          if (alt) c = alt.c;
        }
        if (has(c) && declareSecret(g, pid, c).ok) events.push({ type: 'secret', c });
      }
    }
    return events;
  }

  // Net worth at true current prices.
  function netWorth(g, pid) {
    const pl = g.players[pid];
    let v = pl.cash;
    for (let c = 0; c < NC; c++) v += pl.holdings[c] * g.P[c][Math.min(g.round, g.P[c].length - 1)];
    return v;
  }
  // Net worth valued at the latest price that pid (or public, -1) can see — safe to display.
  function visibleWorth(g, pid, viewer) {
    const pl = g.players[pid];
    let v = pl.cash;
    for (let c = 0; c < NC; c++) {
      if (!pl.holdings[c]) continue;
      let i = Math.min(g.round, g.P[c].length - 1);
      while (i > 0 && !priceVisible(g, viewer, c, i)) i--;
      v += pl.holdings[c] * g.P[c][i];
    }
    return v;
  }
  function standings(g, viewer) {
    return g.players.map((pl) => ({ id: pl.id, name: pl.name, worth: g.over ? netWorth(g, pl.id) : visibleWorth(g, pl.id, viewer) }))
      .sort((a, b) => b.worth - a.worth || a.id - b.id);
  }

  const api = {
    ROUNDS, START_CASH, START_PIECES, PIECE_CASH, MIN_PRICE, COMPANIES, ICONS, NC, TEMPLATES: T,
    fmt, newGame, globalStage, stageFor, priceVisible, volVisible, hiddenFor, secretActive, viewState, maskFor,
    canTrade, price, trade, maxBuy, usePieceCash, usePieceReveal, declareSecret, endRound,
    candidatesFor, candidatesForPlayer, textMatches, analyze, botAct, netWorth, visibleWorth, standings,
  };
  if (typeof window !== 'undefined') window.MysteryStockEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
