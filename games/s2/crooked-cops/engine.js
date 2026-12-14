/*
 * Crooked Cops — pure game engine + bot AI (no DOM).
 * Works in the browser (window.CrookedCopsEngine) and in Node (module.exports).
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------- Map
  // A fictional subway map on a 7 x 9 grid. Each line is a list of [col,row] points;
  // consecutive points are connected. Stations shared by lines are transfer stations.
  const COLS = 7, ROWS = 9;
  const RAW_LINES = [
    { name: 'Line 1', color: '#b47cff', pts: [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]] },
    { name: 'Line 2', color: '#e8b64a', pts: [[0, 4], [1, 4], [2, 4], [3, 4], [4, 4], [5, 4], [6, 4]] },
    { name: 'Line 3', color: '#38d3d3', pts: [[0, 7], [1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]] },
    { name: 'Line 4', color: '#ff8fb1', pts: [[1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [1, 7], [1, 8]] },
    { name: 'Line 5', color: '#ff9a3c', pts: [[5, 0], [5, 1], [5, 2], [5, 3], [5, 4], [5, 5], [5, 6], [5, 7], [5, 8]] },
    { name: 'Line 6', color: '#9aa3b5', pts: [[3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6], [3, 7]] },
    { name: 'Line 7', color: '#7fd36a', pts: [[0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 7], [6, 8]] },
  ];

  const keyOf = (c, r) => c + ',' + r;
  const coordSet = new Map();
  RAW_LINES.forEach((L) => L.pts.forEach(([c, r]) => coordSet.set(keyOf(c, r), [c, r])));
  const coords = Array.from(coordSet.values()).sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]));
  const STATIONS = coords.map(([c, r], i) => ({ id: i, c, r, label: String(i + 1) }));
  const idAt = new Map(STATIONS.map((s) => [keyOf(s.c, s.r), s.id]));
  const N = STATIONS.length;
  const ADJ = STATIONS.map(() => new Set());
  const LINES = RAW_LINES.map((L) => {
    const ids = L.pts.map(([c, r]) => idAt.get(keyOf(c, r)));
    for (let i = 1; i < ids.length; i++) { ADJ[ids[i - 1]].add(ids[i]); ADJ[ids[i]].add(ids[i - 1]); }
    return { name: L.name, color: L.color, stations: ids };
  });
  const NEIGH = ADJ.map((s) => Array.from(s).sort((a, b) => a - b));

  // All-pairs distances (BFS)
  const DIST = STATIONS.map((s) => {
    const d = new Array(N).fill(Infinity); d[s.id] = 0; const q = [s.id];
    while (q.length) { const x = q.shift(); for (const y of NEIGH[x]) if (d[y] === Infinity) { d[y] = d[x] + 1; q.push(y); } }
    return d;
  });

  // All legal move paths from each station: stay, 1 step, or 2 steps (no revisiting).
  const PATHS = STATIONS.map((s) => {
    const out = [[s.id]];
    for (const a of NEIGH[s.id]) {
      out.push([s.id, a]);
      for (const b of NEIGH[a]) if (b !== s.id) out.push([s.id, a, b]);
    }
    return out;
  });
  const visitedOf = (path) => (path.length === 1 ? [path[0]] : path.slice(1));
  const WITHIN2 = STATIONS.map((s) => STATIONS.filter((t) => DIST[s.id][t.id] <= 2).map((t) => t.id));

  function shortestPath(a, b) {
    if (a === b) return [a];
    if (DIST[a][b] === 1) return [a, b];
    for (const m of NEIGH[a]) if (DIST[m][b] === 1) return [a, m, b];
    return null;
  }
  function isLegalPath(path) {
    if (!Array.isArray(path) || path.length < 1 || path.length > 3) return false;
    for (const x of path) if (!(x >= 0 && x < N)) return false;
    for (let i = 1; i < path.length; i++) if (!ADJ[path[i - 1]].has(path[i])) return false;
    if (new Set(path).size !== path.length) return false;
    return true;
  }

  // ---------------------------------------------------------------- Config
  const CFG = {
    ROUNDS: 12,
    PIECES: 13,
    TARGET: 9,
    REVEAL_EVERY: 4,
    TEAMS: ['Red', 'Blue', 'Green'],
    TEAM_SIZE: 3,
    ARREST_T: 0.2,
    VOTE_T: 2.5,
    WIN_BONUS: 3,
    LIE_P: 0.45,
    PLANT_P: 0.25,
    DANGER_W: 3,
  };

  // ---------------------------------------------------------------- Setup
  /**
   * opts: { role: 'cop'|'thief'|'corrupt', names: [10 bot names], rng }
   */
  function newGame(opts) {
    const rng = opts.rng || Math.random;
    const names = (opts.names || []).slice();
    const rand = (n) => Math.floor(rng() * n);
    const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const role = opts.role || 'cop';
    let nameIdx = 0;
    const nextName = () => names[nameIdx++] || ('Bot ' + nameIdx);

    // Cops: 3 teams x 3. Two corrupt cops, in two different teams.
    const cops = [];
    for (let t = 0; t < CFG.TEAMS.length; t++) for (let n = 1; n <= CFG.TEAM_SIZE; n++) {
      cops.push({ idx: cops.length, team: t, num: n, name: '', pos: -1, corrupt: false, human: false, exposed: false });
    }
    const crookedTeams = shuffle([0, 1, 2]).slice(0, 2);
    const corruptIdx = crookedTeams.map((t) => t * CFG.TEAM_SIZE + rand(CFG.TEAM_SIZE));
    corruptIdx.forEach((i) => { cops[i].corrupt = true; });

    const thieves = [0, 1].map((i) => ({ idx: i, label: i === 0 ? 'A' : 'B', name: '', pos: -1, carried: 0, arrested: false, arrestRound: -1, human: false }));

    let humanCop = -1, humanThief = -1;
    if (role === 'thief') { humanThief = 0; thieves[0].human = true; }
    else if (role === 'corrupt') { humanCop = corruptIdx[rand(2)]; cops[humanCop].human = true; }
    else {
      const honest = cops.filter((c) => !c.corrupt).map((c) => c.idx);
      humanCop = honest[rand(honest.length)]; cops[humanCop].human = true;
    }
    thieves.forEach((t) => { t.name = t.human ? 'You' : nextName(); });
    cops.forEach((c) => { c.name = c.human ? 'You' : nextName(); });

    // Pieces: spread out, never two adjacent.
    const pieces = new Set();
    for (const s of shuffle(STATIONS.map((x) => x.id))) {
      if (pieces.size >= CFG.PIECES) break;
      let ok = true; for (const p of pieces) if (DIST[p][s] < 2) { ok = false; break; }
      if (ok) pieces.add(s);
    }

    return {
      rng, role, cfg: CFG,
      round: 0, phase: 'setup',
      cops, thieves, humanCop, humanThief,
      pieces, initialPieces: Array.from(pieces),
      visits: thieves.map(() => new Array(N).fill(-1)),
      trail: thieves.map(() => []), // [{round, path}] — secret
      reports: [], // {id, round, cop, station, claim:[..], truth:[..], acc:[bool,bool]}
      facts: [], // {kind:'notend', round, station} | {kind:'at', thief, round, station}
      arrests: [], // {round, cop, station, thieves:[...], voided}
      suspicion: cops.map(() => 0),
      reveals: [],
      over: false, winner: null, endRound: 0, endReason: '',
      modelCache: null,
    };
  }

  const activeThieves = (st) => st.thieves.filter((t) => !t.arrested);
  const piecesHeld = (st) => st.thieves.reduce((s, t) => s + (t.arrested ? 0 : t.carried), 0);
  const copLabel = (st, c) => { const cop = st.cops[c]; return cop.name + ' (' + CFG.TEAMS[cop.team] + ' ' + cop.num + ')'; };

  // ---------------------------------------------------------------- Consensus model
  // What the honest police can deduce from public information (accepted reports + arrest facts).
  // For each thief: distribution over end positions per round, plus "visit" mass per round.
  function compileConstraints(st, t, accOverride, team) {
    const R = st.round;
    const mk = () => Array.from({ length: R + 1 }, () => new Set());
    const C = { novisit: mk(), notend: mk(), posReq: mk(), endReq: mk() };
    for (const rep of st.reports) {
      let acc = rep.acc[t];
      if (accOverride && accOverride.has(rep.id + ':' + t)) acc = accOverride.get(rep.id + ':' + t);
      if (!acc) continue;
      // Other teams' reports reach you over the radio at the end of the round.
      if (team !== undefined && team !== null && rep.round >= st.round && st.cops[rep.cop].team !== team) continue;
      addClaim(C, rep.round, rep.station, rep.claim[t]);
    }
    if (accOverride && accOverride.extra) {
      const ex = accOverride.extra; addClaim(C, ex.round, ex.station, ex.claim[t]);
    }
    for (const f of st.facts) {
      if (f.kind === 'notend') { if (f.round <= R && f.thieves.includes(t)) C.notend[f.round].add(f.station); }
      else if (f.kind === 'at' && f.thief === t) { if (f.round <= R) C.endReq[f.round].add(f.station); }
    }
    return C;
  }
  function addClaim(C, round, station, c) {
    if (c === null || c === undefined) { for (let k = 0; k <= round; k++) C.novisit[k].add(station); }
    else {
      if (c > round || c < 0) { C.bad = true; return; }
      C.posReq[c].add(station);
      for (let k = c + 1; k <= round; k++) C.novisit[k].add(station);
    }
  }

  function computeThief(st, t, C) {
    if (C.bad) return null;
    const th = st.thieves[t];
    const last = th.arrested ? Math.min(st.round, th.arrestRound) : st.round;
    const end = [], visit = [];
    // round 0: starting station
    let d = new Float64Array(N); let sum = 0;
    for (let s = 0; s < N; s++) {
      if (C.novisit[0].has(s)) continue;
      let ok = true; for (const p of C.posReq[0]) if (p !== s) ok = false;
      for (const p of C.endReq[0]) if (p !== s) ok = false;
      if (!ok) continue;
      d[s] = 1; sum++;
    }
    if (sum === 0) return null;
    for (let s = 0; s < N; s++) d[s] /= sum;
    end.push(d); visit.push(d);
    for (let k = 1; k <= last; k++) {
      const nd = new Float64Array(N), nv = new Float64Array(N);
      const nov = C.novisit[k], ne = C.notend[k], pr = C.posReq[k], er = C.endReq[k];
      let tot = 0;
      for (let p = 0; p < N; p++) {
        const w0 = d[p]; if (!w0) continue;
        const paths = PATHS[p]; const w = w0 / paths.length;
        for (const path of paths) {
          const vis = visitedOf(path);
          let ok = true;
          for (const v of vis) if (nov.has(v)) { ok = false; break; }
          if (!ok) continue;
          for (const q of pr) if (vis.indexOf(q) < 0) { ok = false; break; }
          if (!ok) continue;
          const e = path[path.length - 1];
          if (ne.has(e)) continue;
          if (er.size && !er.has(e)) continue;
          nd[e] += w; tot += w;
          for (const v of vis) nv[v] += w;
        }
      }
      if (tot <= 1e-15) return null;
      for (let s = 0; s < N; s++) { nd[s] /= tot; nv[s] /= tot; }
      end.push(nd); visit.push(nv); d = nd;
    }
    return { end, visit, last };
  }

  function consistentFor(st, t, override) {
    return computeThief(st, t, compileConstraints(st, t, override)) !== null;
  }

  // team: view of that police team (own-team reports this round + everything older). Omit for the full public record.
  function getModel(st, team) {
    const key = team === undefined || team === null ? 'all' : 't' + team;
    const ver = st.round + '|' + modelVer(st);
    if (!st.modelCache || st.modelCache.ver !== ver) st.modelCache = { ver };
    if (st.modelCache[key]) return st.modelCache[key];
    const thieves = st.thieves.map((th, t) => computeThief(st, t, compileConstraints(st, t, null, team)));
    // Should never be null after reconciliation; fall back to uniform if it is.
    thieves.forEach((m, t) => { if (!m) thieves[t] = uniformModel(st); });
    st.modelCache[key] = { thieves };
    return st.modelCache[key];
  }
  function modelVer(st) {
    let acc = 0; for (const r of st.reports) acc += (r.acc[0] ? 1 : 0) + (r.acc[1] ? 2 : 0);
    return st.reports.length + '/' + st.facts.length + '/' + acc;
  }
  function uniformModel(st) {
    const u = new Float64Array(N).fill(1 / N);
    const end = [], visit = []; for (let k = 0; k <= st.round; k++) { end.push(u); visit.push(u); }
    return { end, visit, last: st.round };
  }

  // Drop accepted claims until every thief's model is consistent again.
  // Returns list of {reportId, thief, cop} that were dropped.
  function reconcile(st, blameExtra) {
    const dropped = [];
    for (let t = 0; t < st.thieves.length; t++) {
      let guard = 0;
      while (!consistentFor(st, t) && guard++ < 50) {
        const cands = [];
        for (const rep of st.reports) {
          if (!rep.acc[t]) continue;
          const ov = new Map([[rep.id + ':' + t, false]]);
          if (consistentFor(st, t, ov)) cands.push(rep);
        }
        let victim;
        if (cands.length) {
          victim = pickMostSuspicious(st, cands);
        } else {
          // no single culprit: drop the most suspicious accepted claim and retry
          const all = st.reports.filter((r) => r.acc[t]);
          if (!all.length) break;
          victim = pickMostSuspicious(st, all);
        }
        victim.acc[t] = false;
        st.suspicion[victim.cop] += 1;
        dropped.push({ reportId: victim.id, thief: t, cop: victim.cop });
      }
    }
    st.modelCache = null;
    return dropped;
  }
  function pickMostSuspicious(st, reps) {
    let best = null, bs = -Infinity;
    for (const r of reps) {
      const s = st.suspicion[r.cop] + st.rng() * 0.01 + (st.cops[r.cop].exposed ? 100 : 0);
      if (s > bs) { bs = s; best = r; }
    }
    return best;
  }

  // Would this claim be accepted without conflict?
  function claimIsConsistent(st, station, claim) {
    for (let t = 0; t < st.thieves.length; t++) {
      const ov = new Map(); ov.extra = { round: st.round, station, claim };
      if (!consistentFor(st, t, ov)) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- Setup moves
  function copStartChoice(st, c) {
    const placed = st.cops.filter((x) => x.pos >= 0).map((x) => x.pos);
    let best = 0, bs = -Infinity;
    for (let s = 0; s < N; s++) {
      if (placed.includes(s)) continue;
      const md = placed.length ? Math.min(...placed.map((p) => DIST[p][s])) : 3;
      const central = -0.15 * (Math.abs(STATIONS[s].c - 3) + Math.abs(STATIONS[s].r - 4));
      const sc = Math.min(md, 3) + central + NEIGH[s].length * 0.2 + st.rng() * 0.6;
      if (sc > bs) { bs = sc; best = s; }
    }
    return best;
  }
  function placeCop(st, c, s) { st.cops[c].pos = s; }
  function legalThiefStart(st, s) {
    return s >= 0 && s < N && !st.pieces.has(s) && !st.cops.some((c) => c.pos === s);
  }
  function thiefStartChoice(st, t) {
    let best = -1, bs = -Infinity;
    const other = st.thieves[1 - t].pos;
    for (let s = 0; s < N; s++) {
      if (!legalThiefStart(st, s)) continue;
      const honest = st.cops.filter((c) => !c.corrupt);
      const md = Math.min(...honest.map((c) => DIST[c.pos][s]));
      const np = nearestPieceDist(st, s, null);
      const sep = other >= 0 ? Math.min(DIST[other][s], 4) * 0.3 : 0;
      const sc = Math.min(md, 4) - 0.7 * np + sep + st.rng() * 1.2;
      if (sc > bs) { bs = sc; best = s; }
    }
    return best;
  }
  function placeThief(st, t, s) {
    if (!legalThiefStart(st, s)) throw new Error('illegal thief start');
    st.thieves[t].pos = s; st.visits[t][s] = 0; st.trail[t].push({ round: 0, path: [s] });
  }
  function nearestPieceDist(st, s, exclude) {
    let m = 9;
    for (const p of st.pieces) if (!exclude || !exclude.has(p)) m = Math.min(m, DIST[s][p]);
    return m;
  }

  // ---------------------------------------------------------------- Rounds
  function teamOrder(st) {
    const k = (st.round - 1) % 3;
    return [0, 1, 2].map((i) => (i + k) % 3);
  }
  function startRound(st) {
    st.round++; st.phase = 'thieves'; st.modelCache = null;
    st.queue = [];
    for (const team of teamOrder(st)) for (const c of st.cops) if (c.team === team) st.queue.push(c.idx);
    return st.round;
  }

  function thiefPathChoice(st, t, claimed) {
    const th = st.thieves[t];
    const M = getModel(st);
    const mt = M.thieves[t];
    const prev = mt.end[Math.min(mt.end.length - 1, st.round - 1)] || mt.end[mt.end.length - 1];
    // Predicted police belief for this round (prior expansion of last round's belief).
    const pred = new Float64Array(N);
    for (let p = 0; p < N; p++) if (prev[p]) { const w = prev[p] / PATHS[p].length; for (const path of PATHS[p]) pred[path[path.length - 1]] += w; }
    const honest = st.cops.filter((c) => !c.corrupt && !c.exposed);
    const near = (s) => honest.filter((c) => DIST[c.pos][s] <= 2).length;
    const need = CFG.TARGET - piecesHeld(st);
    let best = null, bs = -Infinity;
    for (const path of PATHS[th.pos]) {
      const vis = visitedOf(path);
      const e = path[path.length - 1];
      let got = 0; const taken = new Set(claimed || []);
      for (const v of vis) if (st.pieces.has(v) && !taken.has(v)) { got++; taken.add(v); }
      const nE = near(e);
      let danger = pred[e] * nE * 2.5 + (honest.some((c) => c.pos === e) ? 0.5 : 0) + nE * 0.08;
      for (const v of vis) if (near(v) > 0 && nE > 0) danger += 0.25 / Math.max(1, NEIGH[v].length);
      let sc = got * 3 - 0.6 * nearestPieceDist(st, e, taken) - danger * CFG.DANGER_W + st.rng() * 0.6;
      if (got >= need) sc += 100;
      if (sc > bs) { bs = sc; best = path; }
    }
    return best;
  }

  // paths: array indexed by thief (ignored for arrested thieves). Returns events.
  function applyThiefMoves(st, paths) {
    const ev = [];
    for (const th of st.thieves) {
      if (th.arrested) continue;
      const path = paths[th.idx];
      if (!isLegalPath(path) || path[0] !== th.pos) throw new Error('illegal thief path ' + JSON.stringify(path));
      let got = 0;
      for (const v of visitedOf(path)) {
        st.visits[th.idx][v] = st.round;
        if (st.pieces.has(v)) { st.pieces.delete(v); th.carried++; got++; }
      }
      th.pos = path[path.length - 1];
      st.trail[th.idx].push({ round: st.round, path: path.slice() });
      ev.push({ thief: th.idx, collected: got });
    }
    st.phase = 'cops'; st.modelCache = null;
    if (piecesHeld(st) >= CFG.TARGET) finish(st, 'thieves', 'The thieves collected ' + piecesHeld(st) + ' pieces.');
    return ev;
  }

  function finish(st, winner, reason) {
    if (st.over) return;
    st.over = true; st.winner = winner; st.endRound = st.round; st.endReason = reason; st.phase = 'vote';
  }

  // ---------------------------------------------------------------- Cop turns
  function lastReportRound(st, s) {
    let m = -1;
    for (const r of st.reports) if (r.station === s && st.suspicion[r.cop] < 1 && !st.cops[r.cop].exposed) m = Math.max(m, r.round);
    return m;
  }
  function invValue(st, M, s) {
    const from = lastReportRound(st, s) + 1;
    let v = 0;
    for (const th of st.thieves) {
      if (th.arrested) continue;
      const mt = M.thieves[th.idx];
      for (let k = Math.max(from, 0); k <= st.round; k++) {
        const w = k >= st.round - 1 ? 1.5 : 1;
        v += (mt.visit[k] ? mt.visit[k][s] : 0) * w;
      }
    }
    return v;
  }
  function arrestMass(st, M, s) {
    let p = 0;
    for (const th of st.thieves) if (!th.arrested) p += M.thieves[th.idx].end[st.round][s];
    return p;
  }
  function nearMass(st, M, s) {
    let p = 0;
    for (const x of WITHIN2[s]) p += arrestMass(st, M, x);
    return p;
  }

  /** Bot decision for a cop: { path, action: 'investigate'|'arrest'|'pass' } */
  function copBotTurn(st, c) {
    const cop = st.cops[c];
    const M = getModel(st, cop.team);
    const reach = WITHIN2[cop.pos];
    const others = st.cops.filter((x) => x.idx !== c).map((x) => x.pos);
    if (!cop.corrupt) {
      let best = -1, bp = 0;
      for (const d of reach) { const p = arrestMass(st, M, d); if (p > bp + 1e-9) { bp = p; best = d; } }
      if (best >= 0 && bp >= CFG.ARREST_T) return { path: shortestPath(cop.pos, best), action: 'arrest' };
    }
    // investigate
    let best = cop.pos, bs = -Infinity;
    for (const d of reach) {
      let sc = invValue(st, M, d) + 0.3 * nearMass(st, M, d) - 0.03 * others.filter((p) => p === d).length + st.rng() * 0.01;
      if (cop.corrupt) {
        // Prefer fresh trails nobody has checked yet, so they can be covered up.
        for (const th of st.thieves) {
          if (th.arrested) continue;
          const v = st.visits[th.idx][d];
          if (v >= st.round - 1 && v > lastReportRound(st, d)) sc += 0.6;
        }
      }
      if (sc > bs) { bs = sc; best = d; }
    }
    return { path: shortestPath(cop.pos, best), action: 'investigate' };
  }

  function applyCopMove(st, c, path) {
    const cop = st.cops[c];
    if (!isLegalPath(path) || path[0] !== cop.pos) throw new Error('illegal cop path');
    cop.pos = path[path.length - 1];
  }

  function investigate(st, c) {
    const s = st.cops[c].pos;
    return st.thieves.map((th) => (st.visits[th.idx][s] >= 0 ? st.visits[th.idx][s] : null));
  }

  /** Bot report choice. Honest: truth. Corrupt: a consistent, misleading lie when possible. */
  function botReport(st, c, truth) {
    const cop = st.cops[c];
    if (!cop.corrupt) return truth.slice();
    const s = cop.pos;
    const R = st.round;
    // Cover up a fresh trail.
    if (st.thieves.some((th) => !th.arrested && truth[th.idx] !== null && truth[th.idx] >= R - 2)) {
      const lie = truth.map((v, t) => (!st.thieves[t].arrested && v !== null && v >= R - 2 ? null : v));
      if (st.rng() < CFG.LIE_P && claimIsConsistent(st, s, lie)) return lie;
      return truth.slice();
    }
    // Plant a false trail far away from the real thief.
    if (st.rng() < CFG.PLANT_P) {
      const cands = st.thieves.filter((th) => !th.arrested && truth[th.idx] === null && DIST[th.pos][s] >= 3);
      if (cands.length) {
        const th = cands[Math.floor(st.rng() * cands.length)];
        const lie = truth.slice(); lie[th.idx] = R;
        if (claimIsConsistent(st, s, lie)) return lie;
      }
    }
    return truth.slice();
  }

  /** Publish a report; detects conflicts with the public record. */
  function submitReport(st, c, claim, truth) {
    const rep = { id: st.reports.length, round: st.round, cop: c, station: st.cops[c].pos, claim: claim.slice(), truth: truth.slice(), acc: st.thieves.map(() => true) };
    const lie = claim.some((v, i) => v !== truth[i]);
    rep.lie = lie;
    st.reports.push(rep);
    const conflicts = [];
    for (let t = 0; t < st.thieves.length; t++) {
      if (consistentFor(st, t)) continue;
      // Conflict. Which earlier claims clash with this one?
      // Candidate culprits: other reporters whose accepted claims (all of them) explain the clash.
      const byCop = new Map();
      for (const r of st.reports) {
        if (r === rep || !r.acc[t] || r.cop === c) continue;
        if (!byCop.has(r.cop)) byCop.set(r.cop, []);
        byCop.get(r.cop).push(r);
      }
      const cands = [];
      for (const [oc, reps] of byCop) {
        const ov = new Map(reps.map((r) => [r.id + ':' + t, false]));
        if (consistentFor(st, t, ov)) cands.push(oc);
      }
      // Own earlier claims contradicting this one: the new claim is dropped.
      const selfClash = !cands.length && st.reports.some((r) => r !== rep && r.acc[t] && r.cop === c);
      const susOf = (x) => st.suspicion[x] + (st.cops[x].exposed ? 100 : 0);
      const newSus = susOf(c);
      if (!cands.length) {
        rep.acc[t] = false; st.suspicion[c] += selfClash ? 1 : 0.5;
        conflicts.push({ thief: t, rejected: 'new', withCop: null });
        reconcile(st);
        continue;
      }
      let oc = cands[0];
      for (const x of cands) if (susOf(x) > susOf(oc) || (susOf(x) === susOf(oc) && st.rng() < 0.5)) oc = x;
      const oldSus = susOf(oc);
      let rejectNew;
      if (Math.abs(oldSus - newSus) < 1e-9) rejectNew = st.rng() < 0.5;
      else rejectNew = newSus > oldSus;
      const oldReps = byCop.get(oc);
      if (rejectNew) {
        rep.acc[t] = false; st.suspicion[c] += 1; st.suspicion[oc] += 0.3;
      } else {
        oldReps.forEach((r) => { r.acc[t] = false; }); st.suspicion[oc] += 1; st.suspicion[c] += 0.3;
      }
      conflicts.push({ thief: t, rejected: rejectNew ? 'new' : 'old', withCop: oc, oldReport: oldReps[oldReps.length - 1].id });
      reconcile(st);
    }
    st.modelCache = null;
    return { report: rep, conflicts };
  }

  /** Arrest at the cop's current station. */
  function arrest(st, c) {
    const cop = st.cops[c]; const s = cop.pos;
    const caught = st.thieves.filter((th) => !th.arrested && th.pos === s);
    const rec = { round: st.round, cop: c, station: s, thieves: caught.map((t) => t.idx), voided: false, lost: 0 };
    if (!caught.length) {
      st.facts.push({ kind: 'notend', round: st.round, station: s, thieves: activeThieves(st).map((x) => x.idx) });
    } else if (cop.corrupt) {
      rec.voided = true; cop.exposed = true; st.suspicion[c] += 100;
      for (const th of caught) st.facts.push({ kind: 'at', thief: th.idx, round: st.round, station: s });
    } else {
      for (const th of caught) {
        rec.lost += th.carried;
        th.arrested = true; th.arrestRound = st.round; th.lostPieces = th.carried; th.carried = 0;
        st.facts.push({ kind: 'at', thief: th.idx, round: st.round, station: s });
      }
    }
    st.arrests.push(rec);
    rec.dropped = reconcile(st);
    if (!st.over && activeThieves(st).length === 0) finish(st, 'cops', 'Both thieves were arrested.');
    return rec;
  }

  function endRound(st) {
    let reveal = null;
    if (st.round % CFG.REVEAL_EVERY === 0) { reveal = piecesHeld(st); st.reveals.push({ round: st.round, total: reveal }); }
    if (!st.over && st.round >= CFG.ROUNDS) finish(st, 'cops', 'Time ran out: the thieves only had ' + piecesHeld(st) + ' of ' + CFG.TARGET + ' pieces.');
    return { reveal };
  }

  // ---------------------------------------------------------------- Voting & payout
  function teammates(st, c) { return st.cops.filter((x) => x.team === st.cops[c].team && x.idx !== c); }
  function botVote(st, c) {
    const cop = st.cops[c];
    const mates = teammates(st, c);
    if (cop.corrupt) {
      const honestMates = mates.filter((m) => !m.corrupt);
      let best = null, bs = 0.99;
      for (const m of honestMates) if (st.suspicion[m.idx] > bs) { bs = st.suspicion[m.idx]; best = m.idx; }
      return best;
    }
    let best = null, bs = -1, tie = false;
    for (const m of mates) {
      const s = st.suspicion[m.idx] + (m.exposed ? 100 : 0);
      if (s > bs + 1e-9) { bs = s; best = m.idx; tie = false; } else if (Math.abs(s - bs) < 1e-9) tie = true;
    }
    if (bs >= CFG.VOTE_T && !tie) return best;
    return null;
  }

  /** votes: array indexed by cop -> target cop idx or null. */
  function resolveVotes(st, votes) {
    const out = { votedOut: [], teams: [] };
    for (let team = 0; team < 3; team++) {
      const members = st.cops.filter((c) => c.team === team);
      const tally = new Map();
      for (const m of members) { const v = votes[m.idx]; if (v !== null && v !== undefined) tally.set(v, (tally.get(v) || 0) + 1); }
      let target = null;
      for (const [k, n] of tally) if (n * 2 > members.length) target = k;
      out.teams.push({ team, target, tally: Array.from(tally.entries()) });
      if (target !== null) out.votedOut.push(target);
    }
    st.votedOut = out.votedOut;
    // Payout
    const pay = { cops: st.cops.map(() => 0), thieves: st.thieves.map(() => 0) };
    const thievesWin = st.winner === 'thieves';
    for (const th of st.thieves) if (thievesWin && !th.arrested) pay.thieves[th.idx] += CFG.WIN_BONUS;
    for (const a of st.arrests) {
      if (a.voided || !a.thieves.length) continue;
      const team = st.cops[a.cop].team;
      for (const m of st.cops) if (m.team === team) pay.cops[m.idx] += a.thieves.length;
    }
    for (const t of out.teams) {
      if (t.target === null) continue;
      if (st.cops[t.target].corrupt) for (const m of st.cops) if (m.team === t.team && !m.corrupt) pay.cops[m.idx] += 1;
    }
    for (const c of st.cops) {
      if (c.corrupt && thievesWin && !out.votedOut.includes(c.idx)) pay.cops[c.idx] += CFG.WIN_BONUS;
      if (out.votedOut.includes(c.idx)) pay.cops[c.idx] = 0;
    }
    out.pay = pay;
    st.pay = pay; st.phase = 'done';
    return out;
  }

  function humanWon(st) {
    if (st.humanThief >= 0) return st.winner === 'thieves';
    const me = st.cops[st.humanCop];
    const out = (st.votedOut || []).includes(me.idx);
    if (me.corrupt) return st.winner === 'thieves' && !out;
    return st.winner === 'cops' && !out;
  }

  const api = {
    COLS, ROWS, STATIONS, LINES, NEIGH, DIST, PATHS, WITHIN2, N, CFG,
    visitedOf, shortestPath, isLegalPath,
    newGame, copStartChoice, placeCop, legalThiefStart, thiefStartChoice, placeThief,
    startRound, teamOrder, thiefPathChoice, applyThiefMoves,
    copBotTurn, applyCopMove, investigate, botReport, submitReport, arrest, endRound,
    botVote, resolveVotes, humanWon, getModel, claimIsConsistent, consistentFor,
    piecesHeld, activeThieves, copLabel, teammates,
  };
  if (typeof window !== 'undefined') window.CrookedCopsEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
