/*
 * The Virus Game: pure rules engine + bot AI (no DOM).
 * Seats are 0..11 internally and shown to players as 1..12. The seats form a ring.
 */
(function () {
  'use strict';

  const N = 12;
  const MAX_ROUNDS = 8;
  const CFG = { life: 2, skipDead: true, teamMission: true };
  const ROLES = {
    terrorist: { name: 'Terrorist', emoji: '💣', side: 'terror' },
    fanatic: { name: 'Fanatic', emoji: '🎭', side: 'neutral' },
    officer: { name: 'Officer', emoji: '👮', side: 'neutral' },
    journalist: { name: 'Journalist', emoji: '📰', side: 'citizen' },
    researcher: { name: 'Researcher', emoji: '🔬', side: 'citizen' },
    citizen: { name: 'Citizen', emoji: '🙂', side: 'citizen' },
  };
  const DECK = ['terrorist', 'terrorist', 'fanatic', 'officer', 'journalist', 'researcher', 'researcher',
    'citizen', 'citizen', 'citizen', 'citizen', 'citizen'];

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
  const ringDist = (a, b) => { const d = Math.abs(a - b); return Math.min(d, N - d); };
  const sigmoid = (x) => 1 / (1 + Math.exp(-x));
  const logit = (p) => Math.log(p / (1 - p));

  /** opts: { names[12], humanSeat (-1 = all bots), humanRole?, rng? } */
  function newGame(opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    let roles = shuffle(DECK, rng);
    const humanSeat = opts.humanSeat == null ? Math.floor(rng() * N) : opts.humanSeat;
    if (humanSeat >= 0 && opts.humanRole && ROLES[opts.humanRole]) {
      const j = roles.indexOf(opts.humanRole);
      [roles[humanSeat], roles[j]] = [roles[j], roles[humanSeat]];
    }
    const names = opts.names || Array.from({ length: N }, (_, i) => 'P' + (i + 1));
    const players = roles.map((role, i) => ({
      seat: i, name: names[i], role, alive: true, diedRound: null, cause: null,
      infectedAt: null, checked: false, bulletUsed: false, virusUsed: false,
      human: i === humanSeat, notes: {},
    }));
    const citizens = players.filter((p) => p.role === 'citizen');
    const carrier = pick(citizens, rng).seat;
    return {
      n: N, round: 1, players, carrier, humanSeat, rng,
      antidoteUsed: false,
      research: { progress: 0, failed: [], carrier: null },
      shadow: new Array(N).fill(null), // the terrorists' projection of the infection (ignores antibodies)
      terrorCarrier: null, // set when terrorists deduce the antibody carrier
      statements: [],
      over: false, winner: null, reason: null,
      bothTerrorDeadRound: null, officerTerrorKills: 0,
      history: [],
    };
  }

  /** Nearest living seat on each side (dead seats are skipped when CFG.skipDead). */
  function livingNeighbours(st, s) {
    const out = [];
    for (const dir of [-1, 1]) {
      for (let i = 1; i < N; i++) {
        const t = (s + dir * i + N * N) % N;
        if (st.players[t].alive) { if (t !== s && !out.includes(t)) out.push(t); break; }
        if (!CFG.skipDead) break;
      }
    }
    return out;
  }
  const alivePlayers = (st) => st.players.filter((p) => p.alive);
  const seatLabel = (st, s) => 'Seat ' + (s + 1) + ' (' + st.players[s].name + ')';
  const infectedCount = (st) => st.players.filter((p) => p.alive && p.infectedAt != null).length;

  // ---------- Knowledge & suspicion (bots use only what that seat could know) ----------
  function known(st, s) {
    const k = {};
    const me = st.players[s];
    k[s] = me.role;
    for (const p of st.players) {
      if (!p.alive) k[p.seat] = p.role;
      if (me.role === 'terrorist' && p.role === 'terrorist') k[p.seat] = 'terrorist';
      if (me.role === 'researcher' && p.role === 'researcher') k[p.seat] = 'researcher';
    }
    if (me.role === 'journalist') for (const t in me.notes) k[t] = me.notes[t];
    return k;
  }

  /** Public claims analysed from the point of view of seat s. */
  function analyseClaims(st, s) {
    const k = known(st, s);
    const me = st.players[s];
    const claims = {};
    const get = (c) => (claims[c] = claims[c] || { seat: c, j: false, o: false, reports: [], liar: false, confirmed: false });
    for (const x of st.statements) {
      if (x.type === 'report') { const c = get(x.seat); c.j = true; c.reports.push({ target: x.target, role: x.role }); }
      if (x.type === 'claim' && x.role === 'journalist') get(x.seat).j = true;
      if (x.type === 'claim' && x.role === 'officer') get(x.seat).o = true;
    }
    const deadJ = st.players.find((p) => !p.alive && p.role === 'journalist');
    const deadO = st.players.find((p) => !p.alive && p.role === 'officer');
    for (const key in claims) {
      const c = claims[key]; const cs = c.seat;
      if (c.j) {
        if (cs !== s && me.role === 'journalist') c.liar = true;
        if (deadJ && deadJ.seat !== cs) c.liar = true;
        if (k[cs] && k[cs] !== 'journalist') c.liar = true;
        if (k[cs] === 'journalist') c.confirmed = true;
        for (const r of c.reports) {
          if (k[r.target] != null && r.target !== s) {
            if (k[r.target] !== r.role) c.liar = true;
            else if (r.role === 'terrorist') c.confirmed = true;
          }
          if (r.target === s && r.role !== me.role) c.liar = true;
        }
      }
      if (c.o) {
        if (cs !== s && me.role === 'officer') c.liar = true;
        if (deadO && deadO.seat !== cs) c.liar = true;
        if (k[cs] && k[cs] !== 'officer') c.liar = true;
      }
      if (c.liar) c.confirmed = false;
    }
    return { claims, k };
  }

  /** Returns array: probability-ish that each seat is a terrorist, from seat s's view (null for self/dead). */
  function suspicion(st, s) {
    const { claims, k } = analyseClaims(st, s);
    const others = st.players.filter((p) => p.alive && p.seat !== s);
    let knownT = 0;
    for (const t in k) if (k[t] === 'terrorist') knownT++;
    const unknown = others.filter((p) => k[p.seat] == null);
    const prior = Math.min(0.95, Math.max(0.02, (2 - knownT) / Math.max(1, unknown.length)));
    const ev = new Array(N).fill(0);
    const openJ = Object.values(claims).filter((c) => c.j && !c.liar).length;
    for (const key in claims) {
      const c = claims[key];
      if (c.seat === s) continue;
      if (c.liar) ev[c.seat] += 2.2;
      else if (c.j && openJ > 1 && !c.confirmed) ev[c.seat] += 0.8;
      const cred = c.confirmed ? 1 : c.liar ? 0 : (c.j ? 0.85 / Math.max(1, openJ) : 0);
      if (cred > 0) for (const r of c.reports) ev[r.target] += r.role === 'terrorist' ? 3 * cred : -2 * cred;
    }
    for (const x of st.statements) {
      if (x.type === 'accuse' && x.seat !== s && !(claims[x.seat] && claims[x.seat].liar)) ev[x.target] += 0.35;
    }
    const sus = new Array(N).fill(null);
    for (const p of others) {
      if (k[p.seat] != null) sus[p.seat] = k[p.seat] === 'terrorist' ? 1 : 0;
      else sus[p.seat] = sigmoid(logit(prior) + ev[p.seat]);
    }
    return sus;
  }

  // ---------- Statements ----------
  const STATEMENT_TYPES = ['silent', 'claim', 'report', 'accuse'];

  function validateStatement(st, s, x) {
    if (!STATEMENT_TYPES.includes(x.type)) throw new Error('bad statement type');
    if (!st.players[s].alive) throw new Error('dead players cannot speak');
    if (x.type === 'claim' && !ROLES[x.role]) throw new Error('bad claim role');
    if (x.type === 'report' || x.type === 'accuse') {
      if (x.target == null || x.target === s || !st.players[x.target] || !st.players[x.target].alive) throw new Error('bad statement target');
    }
    if (x.type === 'report' && !ROLES[x.role]) throw new Error('bad report role');
  }

  function addStatement(st, s, x) {
    validateStatement(st, s, x);
    const rec = { round: st.round, seat: s, type: x.type, target: x.target, role: x.role };
    if (x.type !== 'silent') st.statements.push(rec);
    return rec;
  }

  function describeStatement(st, x) {
    const who = seatLabel(st, x.seat);
    if (x.type === 'silent') return who + ' stays quiet.';
    if (x.type === 'claim') return who + ': "I am the ' + ROLES[x.role].name + '."';
    if (x.type === 'accuse') return who + ': "I think Seat ' + (x.target + 1) + ' (' + st.players[x.target].name + ') is a Terrorist."';
    return who + ': "I\'m the Journalist. I investigated Seat ' + (x.target + 1) + ' (' + st.players[x.target].name + '): ' + ROLES[x.role].name + '!"';
  }

  /** Talk order for this round: starts one seat later each round. */
  function talkOrder(st) {
    const out = [];
    for (let i = 0; i < N; i++) { const s = (st.round - 1 + i) % N; if (st.players[s].alive) out.push(s); }
    return out;
  }

  function botStatement(st, s) {
    const rng = st.rng; const me = st.players[s]; const r = st.round;
    const others = alivePlayers(st).filter((p) => p.seat !== s);
    const mine = st.statements.filter((x) => x.seat === s);
    const said = (t, role) => mine.some((x) => x.type === 'report' && x.target === t && (!role || x.role === role));
    const sus = suspicion(st, s);
    const top = others.slice().sort((a, b) => sus[b.seat] - sus[a.seat])[0];
    switch (me.role) {
      case 'journalist': {
        for (const t in me.notes) {
          const ts = +t;
          if (me.notes[t] === 'terrorist' && st.players[ts].alive && !said(ts)) return { type: 'report', target: ts, role: 'terrorist' };
        }
        const { claims } = analyseClaims(st, s);
        for (const key in claims) {
          const c = claims[key];
          if (c.seat !== s && c.j && st.players[c.seat].alive && me.notes[c.seat] && !said(c.seat)) {
            return { type: 'report', target: c.seat, role: me.notes[c.seat] };
          }
        }
        const fresh = Object.keys(me.notes).map(Number).filter((t) => st.players[t].alive && !said(t));
        if (fresh.length && rng() < 0.35) { const t = pick(fresh, rng); return { type: 'report', target: t, role: me.notes[t] }; }
        return { type: 'silent' };
      }
      case 'terrorist': {
        const team = st.players.filter((p) => p.role === 'terrorist').map((p) => p.seat);
        const teamSaid = st.statements.filter((x) => team.includes(x.seat));
        // Counter-claim anyone who outed a teammate.
        for (const x of st.statements) {
          if (x.type === 'report' && x.role === 'terrorist' && team.includes(x.target) && !team.includes(x.seat) && st.players[x.seat].alive) {
            const countered = teamSaid.some((y) => y.type === 'report' && y.target === x.seat);
            if (!countered && (x.target !== s || rng() < 0.5)) return { type: 'report', target: x.seat, role: 'terrorist' };
          }
        }
        if (r === 1 && !teamSaid.some((y) => y.type === 'report') && rng() < 0.35) {
          const t = pick(others.filter((p) => p.role !== 'terrorist'), rng);
          if (t) return { type: 'report', target: t.seat, role: 'terrorist' };
        }
        if (top && top.role !== 'terrorist' && sus[top.seat] > 0.4 && rng() < 0.3) return { type: 'accuse', target: top.seat };
        if (rng() < 0.3) return { type: 'claim', role: 'citizen' };
        return { type: 'silent' };
      }
      case 'fanatic': {
        if (r <= 3) {
          const x = rng();
          if (x < 0.45 && !mine.some((y) => y.type === 'report')) return { type: 'report', target: pick(others, rng).seat, role: 'terrorist' };
          if (x < 0.7) return { type: 'claim', role: 'officer' };
          return { type: 'accuse', target: pick(others, rng).seat };
        }
        return { type: 'silent' };
      }
      case 'officer':
        if (top && sus[top.seat] > 0.5 && rng() < 0.2) return { type: 'accuse', target: top.seat };
        return { type: 'silent' };
      case 'researcher':
        if (rng() < 0.2) return { type: 'claim', role: 'citizen' };
        return { type: 'silent' };
      default:
        if (top && sus[top.seat] > 0.5 && rng() < 0.5) return { type: 'accuse', target: top.seat };
        if (rng() < 0.25) return { type: 'claim', role: 'citizen' };
        return { type: 'silent' };
    }
  }

  // ---------- Actions ----------
  /** The researcher who runs the team's mission this round (a living human researcher leads). */
  function leadResearcher(st) {
    const rs = st.players.filter((p) => p.alive && p.role === 'researcher');
    if (!rs.length) return null;
    const hum = rs.find((p) => p.human);
    return (hum || rs[0]).seat;
  }

  /** What actions seat s may take this round. */
  function availableActions(st, s) {
    const p = st.players[s];
    if (!p.alive || st.over) return {};
    return {
      shoot: p.role === 'officer' || (p.role === 'terrorist' && !p.bulletUsed),
      virus: p.role === 'terrorist' && !p.virusUsed,
      antidote: p.role === 'terrorist' && !st.antidoteUsed,
      investigate: p.role === 'journalist',
      research: p.role === 'researcher' && (!CFG.teamMission || leadResearcher(st) === s),
      check: !p.checked,
    };
  }

  function validateAction(st, s, a) {
    const av = availableActions(st, s);
    const p = st.players[s];
    if (!p.alive) throw new Error('dead seat ' + s + ' acted');
    const tgt = (t, allowSelf) => {
      if (t == null) return;
      if (!st.players[t] || !st.players[t].alive) throw new Error('target not alive');
      if (!allowSelf && t === s) throw new Error('self target');
    };
    for (const key of ['shoot', 'virus', 'antidote', 'investigate', 'research']) {
      if (a[key] != null) { if (!av[key]) throw new Error('illegal action ' + key + ' by ' + p.role); tgt(a[key], key === 'antidote'); }
    }
    if (a.check && !av.check) throw new Error('second infection check');
  }

  function terrorShotTarget(st, s, taken) {
    const rng = st.rng; const r = st.round;
    const cands = alivePlayers(st).filter((p) => p.role !== 'terrorist' && !taken.includes(p.seat));
    if (!cands.length) return null;
    const isC = (t) => cands.some((p) => p.seat === t);
    if (st.terrorCarrier != null && isC(st.terrorCarrier)) return st.terrorCarrier;
    const team = st.players.filter((p) => p.role === 'terrorist').map((p) => p.seat);
    const threats = st.statements.filter((x) => x.type === 'report' && x.role === 'terrorist' && team.includes(x.target) && isC(x.seat)).map((x) => x.seat);
    if (threats.length) return threats[threats.length - 1];
    // Anyone who "reports" a non-terrorist as a Terrorist is lying (probably the Fanatic): don't reward them.
    const liars = new Set(st.statements.filter((x) => x.type === 'report' && x.role === 'terrorist' && !team.includes(x.target)).map((x) => x.seat));
    const jClaimers = [...new Set(st.statements.filter((x) => (x.type === 'report' || (x.type === 'claim' && x.role === 'journalist')) && isC(x.seat) && !liars.has(x.seat)).map((x) => x.seat))];
    if (jClaimers.length && rng() < 0.7) return pick(jClaimers, rng);
    const oClaimers = [...new Set(st.statements.filter((x) => x.type === 'claim' && x.role === 'officer' && isC(x.seat) && !liars.has(x.seat)).map((x) => x.seat))];
    if (oClaimers.length && rng() < 0.3) return pick(oClaimers, rng);
    if (r >= 2 && rng() < 0.6) {
      const healthy = cands.filter((p) => st.shadow[p.seat] == null);
      const pool = (healthy.length ? healthy : cands).filter((p) => !liars.has(p.seat));
      if (pool.length) return pick(pool, rng).seat;
    }
    return null;
  }

  function virusTarget(st, s, taken) {
    const team = st.players.filter((p) => p.role === 'terrorist').map((p) => p.seat);
    const cands = alivePlayers(st).filter((p) => p.role !== 'terrorist' && st.shadow[p.seat] == null && !taken.includes(p.seat));
    if (!cands.length) return null;
    let best = null, bestScore = -1;
    for (const p of cands) {
      const dT = Math.min(...team.map((t) => ringDist(t, p.seat)));
      const otherV = taken.concat(st.players.filter((q) => st.shadow[q.seat] != null).map((q) => q.seat));
      const dV = otherV.length ? Math.min(...otherV.map((t) => ringDist(t, p.seat))) : 6;
      const score = dT * 2 + dV + st.rng() * 1.5;
      if (score > bestScore) { bestScore = score; best = p.seat; }
    }
    return best;
  }

  /** partial: actions already chosen this round by other seats (used for teammate coordination). */
  function botActions(st, s, partial) {
    partial = partial || {};
    const rng = st.rng; const me = st.players[s]; const r = st.round;
    const av = availableActions(st, s);
    const a = {};
    const others = alivePlayers(st).filter((p) => p.seat !== s);
    const mates = st.players.filter((p) => p.role === me.role && p.seat !== s).map((p) => p.seat);
    const mateActs = mates.map((m) => partial[m]).filter(Boolean);
    if (me.role === 'terrorist') {
      if (av.shoot) {
        const t = terrorShotTarget(st, s, mateActs.map((x) => x.shoot).filter((x) => x != null));
        if (t != null) a.shoot = t;
      }
      if (av.virus && (r === 1 || rng() < 0.7)) {
        const t = virusTarget(st, s, mateActs.map((x) => x.virus).filter((x) => x != null));
        if (t != null) a.virus = t;
      }
      if (av.antidote && !mateActs.some((x) => x.antidote != null)) {
        const dying = st.players.filter((p) => p.alive && p.role === 'terrorist' && st.shadow[p.seat] != null && st.shadow[p.seat] + CFG.life <= r);
        if (dying.length) a.antidote = dying[0].seat;
      }
    } else if (me.role === 'officer') {
      const sus = suspicion(st, s);
      const cands = others.filter((p) => sus[p.seat] > 0);
      cands.sort((x, y) => sus[y.seat] - sus[x.seat]);
      const top = cands[0];
      if (top) {
        const v = sus[top.seat];
        if (v >= 0.6 || (r >= 3 && v >= 0.4) || (r >= 5 && v >= 0.25)) a.shoot = top.seat;
      }
    } else if (me.role === 'journalist') {
      const sus = suspicion(st, s);
      const claimers = new Set(st.statements.filter((x) => x.type === 'report' || x.type === 'claim' && x.role !== 'citizen').map((x) => x.seat));
      const cands = others.filter((p) => me.notes[p.seat] == null);
      let best = null, bs = -1;
      for (const p of cands) {
        const sc = sus[p.seat] + (claimers.has(p.seat) ? 0.5 : 0) + rng() * 0.3;
        if (sc > bs) { bs = sc; best = p.seat; }
      }
      if (best != null) a.investigate = best;
    } else if (me.role === 'researcher' && av.research) {
      const rc = st.research.carrier;
      if (rc != null && st.players[rc].alive) a.research = rc;
      else {
        const sus = suspicion(st, s);
        const taken = mateActs.map((x) => x.research).filter((x) => x != null);
        let cands = others.filter((p) => !mates.includes(p.seat) && !st.research.failed.includes(p.seat) && sus[p.seat] < 1);
        const fresh = cands.filter((p) => !taken.includes(p.seat));
        if (fresh.length) cands = fresh;
        let best = null, bs = -1;
        for (const p of cands) {
          const sc = Math.pow(1 - sus[p.seat], 2) + rng() * 0.6;
          if (sc > bs) { bs = sc; best = p.seat; }
        }
        if (best != null) a.research = best;
      }
    }
    if (av.check && infectedCount(st) > 0 && rng() < 0.25) a.check = true;
    return a;
  }

  // ---------- Round resolution ----------
  function resolveRound(st, actions) {
    if (st.over) throw new Error('game over');
    const r = st.round; const P = st.players; const rng = st.rng;
    const pub = []; const priv = {};
    const tell = (s, msg) => { (priv[s] = priv[s] || []).push(msg); };
    const team = (role) => P.filter((p) => p.role === role).map((p) => p.seat);
    const seats = Object.keys(actions).map(Number).sort((a, b) => a - b);
    for (const s of seats) validateAction(st, s, actions[s]);

    // 1. Infection checks (status at the start of the round).
    for (const s of seats) if (actions[s].check) {
      P[s].checked = true;
      tell(s, 'Infection check: you are ' + (P[s].infectedAt != null ? 'INFECTED 🦠.' : 'not infected.'));
    }
    // 2. Investigations.
    for (const s of seats) if (actions[s].investigate != null) {
      const t = actions[s].investigate;
      P[s].notes[t] = P[t].role;
      tell(s, 'Investigation: ' + seatLabel(st, t) + ' is the ' + ROLES[P[t].role].name + '.');
    }
    // 3. Shots (simultaneous).
    const victims = new Map();
    for (const s of seats) if (actions[s].shoot != null) {
      const t = actions[s].shoot;
      if (P[s].role === 'terrorist') P[s].bulletUsed = true;
      if (!victims.has(t)) victims.set(t, []);
      victims.get(t).push(s);
      tell(s, 'You fired at ' + seatLabel(st, t) + '.');
    }
    for (const [t, shooters] of victims) {
      const v = P[t];
      v.alive = false; v.diedRound = r; v.cause = 'shot'; v.infectedAt = null; st.shadow[t] = null;
      if (v.role === 'terrorist' && shooters.some((x) => P[x].role === 'officer')) st.officerTerrorKills++;
      pub.push('💥 ' + seatLabel(st, t) + ' was shot dead. They were the ' + ROLES[v.role].name + '.');
    }
    // 4. Antidote (one per game, shared by the terrorists).
    for (const s of seats) if (actions[s].antidote != null && !st.antidoteUsed) {
      const t = actions[s].antidote;
      st.antidoteUsed = true;
      if (P[t].alive) { P[t].infectedAt = null; st.shadow[t] = null; }
      for (const m of team('terrorist')) tell(m, ROLES.terrorist.emoji + ' The antidote was given to ' + seatLabel(st, t) + '.');
    }
    // 5. Virus injections.
    for (const s of seats) if (actions[s].virus != null) {
      const t = actions[s].virus;
      P[s].virusUsed = true;
      if (P[t].alive && P[t].infectedAt == null) P[t].infectedAt = r;
      if (P[t].alive && st.shadow[t] == null) st.shadow[t] = r;
      for (const m of team('terrorist')) tell(m, '🦠 ' + seatLabel(st, s) + ' injected the virus into ' + seatLabel(st, t) + '.');
    }
    // 6. Research missions (at most one success counts per round).
    let success = false;
    for (const s of seats) if (actions[s].research != null) {
      const t = actions[s].research;
      const ok = t === st.carrier && P[t].alive;
      if (ok) { success = true; st.research.carrier = t; }
      else if (!st.research.failed.includes(t)) st.research.failed.push(t);
      for (const m of team('researcher')) tell(m, '🔬 ' + seatLabel(st, s) + ' ran a mission with ' + seatLabel(st, t) + ': ' + (ok ? 'SUCCESS, they carry the antibodies!' : 'no antibodies.'));
    }
    if (success) {
      st.research.progress++;
      pub.push('🔬 A development mission succeeded. Cure progress: ' + st.research.progress + '/2.');
    }
    if (st.research.progress >= 2) {
      for (const p of P) p.infectedAt = null;
      st.over = true; st.winner = 'citizens'; st.reason = 'cure';
      pub.push('💉 The cure is complete! The virus is wiped out and the citizens win.');
    }

    let deaths = [];
    if (!st.over) {
      // 7. Spread: players infected this round pass it to living neighbours.
      const spread = (get, set) => {
        const add = [];
        for (const p of P) if (p.alive && get(p.seat) === r) {
          for (const nb of livingNeighbours(st, p.seat)) if (get(nb) == null) add.push(nb);
        }
        for (const nb of add) set(nb, r + 1);
      };
      spread((s) => P[s].infectedAt, (s, v) => { P[s].infectedAt = v; });
      spread((s) => st.shadow[s], (s, v) => { st.shadow[s] = v; });
      // 8. Antibodies: the carrier recovers once they have passed the virus on.
      const c = P[st.carrier];
      if (c.alive && c.infectedAt != null && c.infectedAt <= r) c.infectedAt = null;
      // 9. Virus deaths.
      for (const p of P) if (p.alive && p.infectedAt != null && r >= p.infectedAt + CFG.life) deaths.push(p);
      for (const p of deaths) {
        p.alive = false; p.diedRound = r; p.cause = 'virus'; p.infectedAt = null;
        pub.push('☠️ ' + seatLabel(st, p.seat) + ' died of the virus. They were the ' + ROLES[p.role].name + '.');
      }
      for (const p of P) {
        if (!p.alive) { st.shadow[p.seat] = null; continue; }
        if (st.shadow[p.seat] != null && r >= st.shadow[p.seat] + CFG.life) {
          st.shadow[p.seat] = null;
          st.terrorCarrier = p.seat;
          for (const m of team('terrorist')) tell(m, '🧬 ' + seatLabel(st, p.seat) + ' should have died of the virus but did not. They must carry the antibodies!');
        }
      }
      pub.push('📊 End of round ' + r + ': ' + infectedCount(st) + ' living player(s) infected. Cure progress ' + st.research.progress + '/2.');
    }

    // Terrorist-elimination bookkeeping.
    if (st.bothTerrorDeadRound == null && P.filter((p) => p.role === 'terrorist').every((p) => !p.alive)) st.bothTerrorDeadRound = r;

    // 10. Win check.
    if (!st.over) {
      const others = P.filter((p) => p.alive && p.role !== 'terrorist' && p.seat !== st.carrier);
      const terrorsAlive = P.filter((p) => p.alive && p.role === 'terrorist').length;
      if (others.length === 0) { st.over = true; st.winner = 'terrorists'; st.reason = 'wipeout'; pub.push('💣 Everyone except the terrorists (and possibly the antibody carrier) is dead. The terrorists win.'); }
      else if (terrorsAlive === 0) { st.over = true; st.winner = 'citizens'; st.reason = 'eliminated'; pub.push('🎯 Both terrorists are dead. The citizens win.'); }
      else if (r >= MAX_ROUNDS) { st.over = true; st.winner = 'citizens'; st.reason = 'timeout'; pub.push('⏰ Round ' + MAX_ROUNDS + ' is over and the terrorists failed to finish the job. The citizens win.'); }
    }
    st.history.push({ round: r, pub, priv });
    if (!st.over) st.round++;
    return { round: r, pub, priv };
  }

  // ---------- Scoring ----------
  function scores(st) {
    const out = new Array(N).fill(0);
    for (const p of st.players) {
      let v = 0;
      if (p.role === 'terrorist') v = st.winner === 'terrorists' ? 4 : 0;
      else if (p.role === 'fanatic') {
        const d = p.diedRound;
        v = d == null ? 0 : d === 1 ? 3 : d <= 3 ? 2 : d === 4 ? 1 : 0;
      } else if (p.role === 'officer') {
        const d = st.bothTerrorDeadRound;
        v = (d != null && st.officerTerrorKills > 0) ? Math.max(0, d <= 2 ? 4 : 6 - d) : 0;
      } else if (st.winner === 'citizens') {
        v = 1 + (p.alive ? 1 : 0) + (st.reason === 'cure' && p.role === 'researcher' ? 1 : 0);
      }
      out[p.seat] = v;
    }
    return out;
  }

  const api = {
    N, MAX_ROUNDS, CFG, ROLES, livingNeighbours, DECK, newGame, known, suspicion, analyseClaims, talkOrder,
    botStatement, addStatement, validateStatement, describeStatement,
    availableActions, leadResearcher, validateAction, botActions, resolveRound, scores, infectedCount, seatLabel, ringDist,
  };
  if (typeof window !== 'undefined') window.VirusEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
