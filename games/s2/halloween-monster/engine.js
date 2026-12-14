/* Halloween Monster — pure engine + bot AI (no DOM). */
(function () {
  'use strict';

  const ROUNDS = 7;
  const START_HAND = 2;
  const DRAW_ROUNDS = [3, 5];

  const MONSTER_TYPES = [
    { key: 'bat', name: 'Bat', emoji: '🦇', hp: 6, vp: 3 },
    { key: 'ghost', name: 'Ghost', emoji: '👻', hp: 9, vp: 4 },
    { key: 'skeleton', name: 'Skeleton', emoji: '💀', hp: 12, vp: 6 },
    { key: 'pumpkin', name: 'Jack', emoji: '🎃', hp: 15, vp: 7 },
    { key: 'zombie', name: 'Zombie', emoji: '🧟', hp: 18, vp: 9 },
    { key: 'vampire', name: 'Vampire', emoji: '🧛', hp: 22, vp: 11 },
    { key: 'wolf', name: 'Werewolf', emoji: '🐺', hp: 26, vp: 13 },
  ];
  const LINEUP = ['bat', 'bat', 'ghost', 'ghost', 'skeleton', 'skeleton', 'pumpkin', 'pumpkin', 'zombie', 'zombie', 'vampire', 'wolf'];

  const WEAPONS = {
    dagger: { name: 'Dagger', emoji: '🗡️', desc: '3 damage. Never used up.' },
    poison: { name: 'Poison', emoji: '🧪', desc: '3 damage, and the monster loses 1 VP at every round end (stacks).' },
    ice: { name: 'Ice', emoji: '❄️', desc: '2 damage and freezes it: nobody else can target it until your next turn.' },
    dual: { name: 'Dual Swords', emoji: '⚔️', desc: '4 damage to one monster, or 2 + 2 to two different monsters.' },
    grenade: { name: 'Grenade', emoji: '💣', desc: '6 damage.' },
    bomb: { name: 'Bomb', emoji: '🧨', desc: '10 damage, but it explodes at the start of your next turn.' },
  };
  const DECK = { poison: 5, ice: 5, dual: 5, grenade: 5, bomb: 4 };
  const CARD_COST = { poison: 0.4, ice: 1.4, dual: 1.5, grenade: 2.4, bomb: 2.4 };

  function mkRng(seed) {
    if (seed == null) return Math.random;
    let s = seed >>> 0;
    return function () { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffle(a, rng) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  /* ---------- Alliances ---------- */
  // Bots (indices 1..n-1) pre-form groups. Returns array of arrays of player indices (solo players included).
  function botAlliances(n, rng) {
    const bots = shuffle(Array.from({ length: n - 1 }, (_, i) => i + 1), rng);
    const r = rng();
    const sizes = r < 0.4 ? [2, 2, 1] : r < 0.7 ? [3, 1, 1] : [2, 1, 1, 1];
    const groups = []; let k = 0;
    for (const s of sizes) { if (k >= bots.length) break; groups.push(bots.slice(k, k + s)); k += s; }
    while (k < bots.length) groups.push([bots[k++]]);
    return groups;
  }
  // Will the bots in `group` accept the human? Expected-value heuristic: more members = less share each, so bigger groups are pickier.
  function acceptsHuman(group, rng) {
    if (group.length >= 3) return false;
    return rng() < (group.length === 1 ? 0.75 : 0.6);
  }

  /* ---------- Setup ---------- */
  function createGame(names, opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const n = names.length;
    let teams = (opts.teams || []).map((t) => t.slice());
    const inTeam = new Set(teams.flat());
    for (let i = 0; i < n; i++) if (!inTeam.has(i)) teams.push([i]);
    teams = teams.filter((t) => t.length);
    const players = names.map((name, i) => ({ id: i, name, human: i === 0, team: -1, hand: [], kills: [] }));
    teams.forEach((t, ti) => t.forEach((p) => { players[p].team = ti; }));
    let deck = [];
    for (const [w, c] of Object.entries(DECK)) for (let i = 0; i < c; i++) deck.push(w);
    deck = shuffle(deck, rng);
    const lineup = shuffle(LINEUP, rng);
    const monsters = lineup.map((k, i) => {
      const t = MONSTER_TYPES.find((x) => x.key === k);
      return { pos: i + 1, key: k, name: t.name, emoji: t.emoji, maxHp: t.hp, baseVp: t.vp, dmg: 0, poison: 0, ticks: 0,
        frozenBy: null, dead: false, revealed: false, killer: null, vpAtDeath: 0, deathRound: 0 };
    });
    const S = { rounds: opts.rounds || ROUNDS, round: 1, players, teams, monsters, deck, bombs: [], history: [],
      learned: teams.map(() => new Set()), order: [], turnPos: 0, over: false };
    for (let k = 0; k < START_HAND; k++) for (const p of players) if (S.deck.length) p.hand.push(S.deck.pop());
    S.order = roundOrder(S);
    return S;
  }
  function roundOrder(S) {
    const n = S.players.length, off = (S.round - 1) % n;
    return Array.from({ length: n }, (_, i) => (i + off) % n);
  }
  const teamOf = (S, pid) => S.players[pid].team;
  const sameTeam = (S, a, b) => a != null && b != null && teamOf(S, a) === teamOf(S, b);

  /* ---------- Core actions ---------- */
  function hit(S, pid, mi, dmg, weapon, kind) {
    const m = S.monsters[mi];
    const e = { round: S.round, actor: pid, m: mi, dmg, weapon, kind: kind || 'attack', wasted: false, killed: false, vp: 0 };
    if (m.dead) {
      e.wasted = true;
      S.learned[teamOf(S, pid)].add(mi);
    } else {
      m.dmg += dmg;
      if (m.dmg >= m.maxHp) {
        m.dead = true; m.killer = pid; m.deathRound = S.round;
        m.vpAtDeath = Math.max(0, m.baseVp - m.ticks);
        S.players[pid].kills.push({ m: mi, vp: m.vpAtDeath });
        S.learned[teamOf(S, pid)].add(mi);
        e.killed = true; e.vp = m.vpAtDeath;
      }
    }
    S.history.push(e);
    return e;
  }

  function startTurn(S, pid) {
    const events = [];
    for (const m of S.monsters) if (m.frozenBy === pid) { m.frozenBy = null; events.push({ kind: 'thaw', actor: pid, m: m.pos - 1 }); }
    const mine = S.bombs.filter((b) => b.owner === pid);
    S.bombs = S.bombs.filter((b) => b.owner !== pid);
    for (const b of mine) events.push(hit(S, pid, b.m, 10, 'bomb', 'explode'));
    return events;
  }

  function canTarget(S, pid, mi) {
    const m = S.monsters[mi];
    if (!m || m.revealed) return false;
    if (S.learned[teamOf(S, pid)].has(mi)) return false;
    if (m.frozenBy != null && m.frozenBy !== pid) return false;
    return true;
  }
  function targets(S, pid) { return S.monsters.map((_, i) => i).filter((i) => canTarget(S, pid, i)); }

  function isLegal(S, pid, a) {
    if (!a) return false;
    if (a.w === 'pass') return targets(S, pid).length === 0;
    if (!WEAPONS[a.w]) return false;
    if (a.w !== 'dagger' && !S.players[pid].hand.includes(a.w)) return false;
    const t = a.t || [];
    if (a.w === 'dual' && t.length === 2) {
      if (t[0] === t[1]) return false;
    } else if (t.length !== 1) return false;
    if (!t.every((mi) => canTarget(S, pid, mi))) return false;
    if (a.w === 'ice' && S.monsters[t[0]].frozenBy != null) return false;
    return true;
  }

  function act(S, pid, a) {
    if (!isLegal(S, pid, a)) throw new Error('Illegal action ' + JSON.stringify(a) + ' by ' + pid);
    const events = [];
    if (a.w === 'pass') { events.push({ kind: 'pass', actor: pid }); S.history.push({ round: S.round, actor: pid, kind: 'pass' }); return events; }
    if (a.w !== 'dagger') { const h = S.players[pid].hand; h.splice(h.indexOf(a.w), 1); }
    const [x, y] = a.t;
    switch (a.w) {
      case 'dagger': events.push(hit(S, pid, x, 3, 'dagger')); break;
      case 'grenade': events.push(hit(S, pid, x, 6, 'grenade')); break;
      case 'poison': {
        const e = hit(S, pid, x, 3, 'poison');
        if (!e.wasted) S.monsters[x].poison++;
        events.push(e); break;
      }
      case 'ice': {
        events.push(hit(S, pid, x, 2, 'ice'));
        S.monsters[x].frozenBy = pid; // freezes even a secretly dead monster, so nothing leaks
        break;
      }
      case 'dual':
        if (a.t.length === 2) { events.push(hit(S, pid, x, 2, 'dual')); events.push(hit(S, pid, y, 2, 'dual')); }
        else events.push(hit(S, pid, x, 4, 'dual'));
        break;
      case 'bomb': {
        S.bombs.push({ owner: pid, m: x, round: S.round });
        const e = { round: S.round, actor: pid, m: x, dmg: 0, weapon: 'bomb', kind: 'plant', wasted: false, killed: false, vp: 0 };
        S.history.push(e); events.push(e); break;
      }
    }
    return events;
  }

  function currentActor(S) { return S.over ? null : S.order[S.turnPos]; }

  // Call after the actor finishes. Returns null, or round-end events if the round finished.
  function advance(S) {
    S.turnPos++;
    if (S.turnPos < S.order.length) return null;
    return endRound(S);
  }

  function endRound(S) {
    const ev = { bombs: [], ticks: 0, revealed: [], drew: false };
    if (S.round >= S.rounds) {
      const pending = S.bombs; S.bombs = [];
      for (const b of pending) ev.bombs.push(hit(S, b.owner, b.m, 10, 'bomb', 'explode'));
    }
    for (const m of S.monsters) if (!m.dead && m.poison) { m.ticks += m.poison; ev.ticks++; }
    for (const m of S.monsters) if (m.dead && !m.revealed) { m.revealed = true; ev.revealed.push(m.pos - 1); }
    const allDead = S.monsters.every((m) => m.dead);
    if (S.round >= S.rounds || allDead) { S.over = true; return ev; }
    S.round++;
    if (DRAW_ROUNDS.includes(S.round)) { for (const p of S.players) if (S.deck.length) p.hand.push(S.deck.pop()); ev.drew = true; }
    S.order = roundOrder(S); S.turnPos = 0;
    return ev;
  }

  function scores(S) {
    const raw = S.players.map((p) => p.kills.reduce((a, k) => a + k.vp, 0));
    const res = S.players.map((p, i) => {
      const t = S.teams[p.team];
      const total = t.reduce((a, q) => a + raw[q], 0);
      return { id: i, name: p.name, team: p.team, raw: raw[i], teamTotal: total, score: total / t.length };
    });
    const best = Math.max(...res.map((r) => r.score));
    res.forEach((r) => { r.top = r.score >= best - 1e-9; });
    return res;
  }

  /* ---------- Knowledge (what a given player's team knows) ---------- */
  function knowledge(S, pid) {
    const team = teamOf(S, pid);
    const mates = new Set(S.teams[team]);
    const K = S.monsters.map((m, i) => ({
      m: i, teamDmg: 0, teamPrior: 0, knownOther: 0, knownOtherPrior: 0, unkPrior: 0, unkNow: 0, hitsOther: 0,
      teamPoisonTicks: 0, teamPoisoned: 0, teamBomb: false, knownDead: m.revealed || S.learned[team].has(i), revealed: m.revealed,
      teamKill: m.dead && m.killer != null && mates.has(m.killer),
    }));
    for (const e of S.history) {
      if (e.kind === 'pass') continue;
      const k = K[e.m], prior = e.round < S.round;
      if (mates.has(e.actor)) {
        if (!e.wasted) { k.teamDmg += e.dmg; if (prior) k.teamPrior += e.dmg; }
        if (e.weapon === 'poison' && !e.wasted) { k.teamPoisoned++; k.teamPoisonTicks += S.round - e.round; }
      } else {
        k.hitsOther++;
        if (e.kind === 'explode') { k.knownOther += 10; if (prior) k.knownOtherPrior += 10; }
        else if (e.weapon === 'ice') { k.knownOther += 2; if (prior) k.knownOtherPrior += 2; }
        else if (prior) k.unkPrior++; else k.unkNow++;
      }
    }
    for (const b of S.bombs) if (mates.has(b.owner)) K[b.m].teamBomb = true;
    for (const k of K) {
      const m = S.monsters[k.m];
      k.vpEst = Math.max(0, m.baseVp - k.teamPoisonTicks);
      k.estRem = Math.max(0, m.maxHp - k.teamDmg - k.knownOther - 3 * (k.unkPrior + k.unkNow));
    }
    return K;
  }

  // Unknown-attack damage distribution (planted bombs look like attacks but deal 0 right away).
  const UNK = [[0, 0.07], [2, 0.12], [3, 0.6], [4, 0.09], [6, 0.12]];
  function sampleUnk(rng) { let r = rng(); for (const [d, p] of UNK) { if ((r -= p) <= 0) return d; } return 3; }

  // Monte Carlo samples of remaining HP (<=0 means already dead).
  function samples(S, K, rng, N) {
    N = N || 60;
    return K.map((k) => {
      const m = S.monsters[k.m];
      if (k.knownDead) return new Array(N).fill(0);
      const out = new Array(N);
      for (let s = 0; s < N; s++) {
        let pu = 0; for (let i = 0; i < k.unkPrior; i++) pu += sampleUnk(rng);
        const priorKnown = k.teamPrior + k.knownOtherPrior;
        pu = Math.min(pu, Math.max(0, m.maxHp - 1 - priorKnown)); // it survived every past round end
        let nu = 0; for (let i = 0; i < k.unkNow; i++) nu += sampleUnk(rng);
        out[s] = m.maxHp - k.teamDmg - k.knownOther - pu - nu;
      }
      return out;
    });
  }
  const pKill = (arr, d, extra) => arr.filter((r) => r - (extra || 0) > 0 && r - (extra || 0) <= d).length / arr.length;
  const pDead = (arr) => arr.filter((r) => r <= 0).length / arr.length;

  /* ---------- Bot AI ---------- */
  function botChoose(S, pid, rng) {
    rng = rng || Math.random;
    const T = targets(S, pid);
    if (!T.length) return { w: 'pass' };
    const K = knowledge(S, pid);
    const SM = samples(S, K, rng, 60);
    const hand = S.players[pid].hand;
    const left = S.rounds - S.round;
    const f = Math.min(1, left / 3) * (hand.length >= 3 ? 0.7 : 1);
    const cost = (w) => (w === 'dagger' ? 0 : CARD_COST[w] * f);
    const single = (mi, d) => {
      const k = K[mi], m = S.monsters[mi], arr = SM[mi];
      const pk = pKill(arr, d), pd = pDead(arr);
      const chip = (1 - pk - pd) * 0.08 * d * k.vpEst / m.maxHp;
      return pk * k.vpEst + chip - pd * (0.5 + 0.25 * k.vpEst);
    };
    const cands = [];
    const has = new Set(hand);
    for (const mi of T) {
      const k = K[mi], m = S.monsters[mi], arr = SM[mi];
      cands.push({ a: { w: 'dagger', t: [mi] }, v: single(mi, 3) });
      if (has.has('grenade')) cands.push({ a: { w: 'grenade', t: [mi] }, v: single(mi, 6) - cost('grenade') });
      if (has.has('dual')) cands.push({ a: { w: 'dual', t: [mi] }, v: single(mi, 4) - cost('dual') });
      if (has.has('poison')) {
        const pk = pKill(arr, 3), pd = pDead(arr);
        const deny = (1 - pk - pd) * 0.12 * Math.min(left, 3) * (k.vpEst >= 6 ? 1 : 0.4);
        cands.push({ a: { w: 'poison', t: [mi] }, v: single(mi, 3) + deny - cost('poison') });
      }
      if (has.has('ice') && m.frozenBy == null && left > 0) {
        const rest = hand.slice(); rest.splice(rest.indexOf('ice'), 1);
        const best = Math.max(3, ...rest.map((w) => ({ grenade: 6, dual: 4, poison: 3 }[w] || 0)));
        const v = single(mi, 2) + pKill(arr, best, 2) * k.vpEst * 0.85;
        cands.push({ a: { w: 'ice', t: [mi] }, v: v - cost('ice') - (best > 3 ? 0.4 : 0) });
      }
      if (has.has('bomb') && !k.teamBomb) {
        const v = left > 0 ? (pKill(arr, 10) - pKill(arr, 3)) * k.vpEst * 0.6 : pKill(arr, 10) * k.vpEst * 0.45;
        cands.push({ a: { w: 'bomb', t: [mi] }, v: v - cost('bomb') });
      }
    }
    if (has.has('dual') && T.length >= 2) {
      const top = T.map((mi) => ({ mi, v: single(mi, 2) })).sort((a, b) => b.v - a.v);
      cands.push({ a: { w: 'dual', t: [top[0].mi, top[1].mi] }, v: top[0].v + top[1].v - cost('dual') });
    }
    for (const c of cands) c.v += rng() * 0.25 + (left === 0 && c.a.w !== 'dagger' ? 0.3 : 0);
    cands.sort((a, b) => b.v - a.v);
    return cands[0].a;
  }

  const API = { ROUNDS, MONSTER_TYPES, WEAPONS, DECK, mkRng, shuffle, botAlliances, acceptsHuman, createGame, startTurn,
    act, isLegal, canTarget, targets, currentActor, advance, scores, knowledge, samples, botChoose, sameTeam, teamOf };
  if (typeof window !== 'undefined') window.HalloweenEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
