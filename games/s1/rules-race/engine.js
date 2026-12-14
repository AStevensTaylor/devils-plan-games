/* Rules Race — pure game engine + bot AI (no DOM). Usable from the browser and from Node. */
(function () {
  'use strict';

  const BOARD_LEN = 20;                 // start = 0, finish = 20
  const OFFICES = [4, 9, 14, 18];
  const FACES = ['1', '1', '2', '3', 'P', 'E'];   // normal die
  const SPECIAL = [1, 2, 2, 3, 3, 3];             // special die
  const PAROLE = 3;                     // house rule: freed automatically after 3 failed escape rolls
  const PIECES = [3, 2, 1, 0, 0, -1, -3, -5];       // by finishing place, 8 players
  const MAX_ROUNDS = 400;

  const TRIGGERS = {
    roll1: { text: 'When I roll a 1', roll: true },
    rollP: { text: 'When I roll Prison', roll: true },
    rollE: { text: 'When I roll Escape while free', roll: true },
    land: { text: 'When my die move ends on another player', roll: false },
    office: { text: 'When my die move ends on an Office', roll: false },
    last: { text: 'When I start my turn alone in last place', roll: false },
  };
  const EFFECTS = {
    f2: { text: 'I move forward 2' },
    sp: { text: 'I roll the special die and move forward' },
    tk: { text: 'I gain an Escape Ticket' },
    re: { text: 'I roll the normal die again' },
    cancel: { text: 'I cancel that roll', rollOnly: true },
  };
  const GROUP_RULES = {
    calm: { name: 'Open Road', text: 'No group rule in effect.' },
    tailwind: { name: 'Tailwind', text: 'A rolled 3 moves 4 spaces.' },
    jam: { name: 'Traffic Jam', text: 'If your die move ends on a space with another player, step back 1.' },
    lockdown: { name: 'Lockdown', text: 'Rolling Escape while free sends you to Prison.' },
    amnesty: { name: 'Amnesty', text: 'Rolling Escape while free gives you an Escape Ticket.' },
    express: { name: 'Express Lane', text: 'A rolled 1 is replaced by a roll of the special die.' },
    headwind: { name: 'Headwind', text: 'The leader\'s rolled 2s and 3s move only 1 space.' },
  };

  function ruleValid(t, e) { return !!TRIGGERS[t] && !!EFFECTS[e] && (!EFFECTS[e].rollOnly || TRIGGERS[t].roll); }
  function ruleText(rule) { return TRIGGERS[rule.t].text + ', ' + EFFECTS[rule.e].text.charAt(0).toLowerCase() + EFFECTS[rule.e].text.slice(1) + '.'; }
  function ruleLength(rule) { return ruleText(rule).replace(/[^A-Za-z0-9]/g, '').length; }

  const rint = (rng, n) => Math.floor(rng() * n);

  /** players: [{name, isHuman, color, rule:{t,e}}] */
  function newGame(players, rng) {
    rng = rng || Math.random;
    const s = {
      rng,
      players: players.map((p, i) => ({
        id: i, name: p.name, isHuman: !!p.isHuman, color: p.color, rule: p.rule,
        pos: 0, finished: false, place: null, tickets: 0, jailed: false, jailTurns: 0,
        tiebreak: rng(),
      })),
      group: 'calm', round: 1, ptr: 0, finishOrder: [], over: false, lastFace: null,
    };
    s.order = s.players.slice().sort((a, b) => ruleLength(a.rule) - ruleLength(b.rule) || a.tiebreak - b.tiebreak).map((p) => p.id);
    return s;
  }

  const unfinished = (s) => s.players.filter((p) => !p.finished);
  function isLeader(s, p) {
    const u = unfinished(s); if (!u.length) return false;
    const mx = Math.max(...u.map((q) => q.pos));
    return mx > 0 && p.pos === mx;
  }
  function isAloneLast(s, p) {
    const u = unfinished(s).filter((q) => q !== p);
    return u.length > 0 && u.every((q) => q.pos > p.pos);
  }
  function occupiedBy(s, p, pos) { return pos > 0 && pos < BOARD_LEN && s.players.some((q) => q !== p && !q.finished && q.pos === pos); }

  function finish(s, p) {
    p.pos = BOARD_LEN; p.finished = true; p.jailed = false;
    s.finishOrder.push(p.id); p.place = s.finishOrder.length;
  }
  function moveBy(s, p, n) { p.pos += n; if (p.pos >= BOARD_LEN) finish(s, p); }

  const ev = (msg, extra) => Object.assign({ type: 'event', msg }, extra || {});
  const ask = (kind, options, extra) => Object.assign({ type: 'ask', kind, options }, extra || {});
  const faceName = (f) => (f === 'P' ? 'Prison' : f === 'E' ? 'Escape' : f);

  function* sendToPrison(s, p) {
    if (p.tickets > 0) {
      const use = yield ask('prisonTicket', [true, false]);
      if (use) { p.tickets--; yield ev(p.name + ' spends an Escape Ticket and stays out of Prison.'); return; }
    }
    p.jailed = true; p.jailTurns = 0;
    yield ev(p.name + ' is sent to Prison! 🔒');
  }

  // Applies the personal-rule effect (non-cancel). Returns extra rolls granted.
  function* applyEffect(s, p) {
    const e = p.rule.e;
    yield ev(p.name + '\'s personal rule triggers: "' + ruleText(p.rule) + '"', { rule: true });
    if (e === 'f2') { moveBy(s, p, 2); yield ev(p.name + ' moves forward 2' + (p.finished ? ' and crosses the finish line!' : ' to space ' + p.pos + '.')); }
    else if (e === 'sp') {
      const n = SPECIAL[rint(s.rng, 6)];
      moveBy(s, p, n);
      yield ev(p.name + ' rolls the special die: ' + n + (p.finished ? ' and crosses the finish line!' : ', now on space ' + p.pos + '.'), { special: n });
    }
    else if (e === 'tk') { p.tickets++; yield ev(p.name + ' gains an Escape Ticket (now ' + p.tickets + ').'); }
    else if (e === 're') { yield ev(p.name + ' will roll again.'); return 1; }
    return 0;
  }

  function* doRoll(s, p, ctx) {
    const face = FACES[rint(s.rng, 6)];
    s.lastFace = face;
    yield ev(p.name + ' rolls ' + faceName(face) + '.', { face, pid: p.id });
    let extra = 0;
    const trig = face === '1' ? 'roll1' : face === 'P' ? 'rollP' : face === 'E' ? 'rollE' : null;
    if (trig && p.rule.t === trig && !ctx.ruleUsed) {
      ctx.ruleUsed = true;
      if (p.rule.e === 'cancel') {
        yield ev(p.name + '\'s personal rule triggers: "' + ruleText(p.rule) + '" — the roll is cancelled.', { rule: true });
        return 0;
      }
      extra += yield* applyEffect(s, p);
      if (p.finished) return 0;
    }
    if (face === 'P') { yield* sendToPrison(s, p); return p.jailed ? 0 : extra; }
    if (face === 'E') {
      if (s.group === 'lockdown') { yield ev('Group rule Lockdown: Escape while free means Prison.'); yield* sendToPrison(s, p); return p.jailed ? 0 : extra; }
      if (s.group === 'amnesty') { p.tickets++; yield ev('Group rule Amnesty: ' + p.name + ' gains an Escape Ticket (now ' + p.tickets + ').'); }
      else yield ev('Escape while free — nothing happens.');
      return extra;
    }
    let n = +face;
    if (s.group === 'express' && n === 1) { n = SPECIAL[rint(s.rng, 6)]; yield ev('Express Lane: special die shows ' + n + '.', { special: n }); }
    if (s.group === 'tailwind' && n === 3) { n = 4; yield ev('Tailwind: the 3 moves 4.'); }
    if (s.group === 'headwind' && n >= 2 && isLeader(s, p)) { n = 1; yield ev('Headwind: the leader moves only 1.'); }
    moveBy(s, p, n);
    if (p.finished) { yield ev(p.name + ' crosses the finish line in place #' + p.place + '! 🏁'); return 0; }
    const landedOnPlayer = occupiedBy(s, p, p.pos);
    let onOffice = OFFICES.includes(p.pos);
    yield ev(p.name + ' moves to space ' + p.pos + (onOffice ? ' (Office 🏢)' : '') + '.');
    if (s.group === 'jam' && landedOnPlayer) {
      p.pos -= 1; onOffice = false;
      yield ev('Traffic Jam: ' + p.name + ' steps back to space ' + p.pos + '.');
    }
    if (onOffice) {
      const opts = ['ticket', 'reroll'].concat(Object.keys(GROUP_RULES).filter((g) => g !== s.group).map((g) => 'group:' + g));
      const c = yield ask('office', opts);
      if (c === 'ticket') { p.tickets++; yield ev('Office: ' + p.name + ' takes an Escape Ticket (now ' + p.tickets + ').'); }
      else if (c === 'reroll') { extra++; yield ev('Office: ' + p.name + ' takes an extra roll.'); }
      else if (typeof c === 'string' && c.startsWith('group:') && GROUP_RULES[c.slice(6)] && c.slice(6) !== s.group) {
        s.group = c.slice(6);
        yield ev('Office: ' + p.name + ' changes the group rule to ' + GROUP_RULES[s.group].name + ' — ' + GROUP_RULES[s.group].text, { group: true });
      } else throw new Error('bad office choice ' + c);
    }
    if (!ctx.ruleUsed && ((p.rule.t === 'land' && landedOnPlayer) || (p.rule.t === 'office' && onOffice))) {
      ctx.ruleUsed = true;
      extra += yield* applyEffect(s, p);
    }
    return extra;
  }

  /** Generator for one full turn of player p. Yields {type:'event'} and {type:'ask'} (send back the answer). */
  function* playTurn(s, p) {
    const ctx = { ruleUsed: false };
    if (p.jailed) {
      if (p.tickets > 0) {
        const use = yield ask('jailTicket', [true, false]);
        if (use) { p.tickets--; p.jailed = false; p.jailTurns = 0; yield ev(p.name + ' spends an Escape Ticket and walks out of Prison.'); }
      }
      if (p.jailed) {
        const face = FACES[rint(s.rng, 6)];
        s.lastFace = face;
        yield ev(p.name + ' (in Prison) rolls ' + faceName(face) + '.', { face, pid: p.id });
        if (face === 'E') { p.jailed = false; p.jailTurns = 0; yield ev(p.name + ' escapes from Prison! 🔓'); return; }
        p.jailTurns++;
        if (p.jailTurns >= PAROLE) { p.jailed = false; p.jailTurns = 0; yield ev(p.name + ' is released on parole after ' + PAROLE + ' turns.'); return; }
        yield ev(p.name + ' stays in Prison (' + p.jailTurns + '/' + PAROLE + ').');
        return;
      }
    }
    if (p.rule.t === 'last' && isAloneLast(s, p)) {
      ctx.ruleUsed = true;
      const r = yield* applyEffect(s, p);
      if (p.finished) return;
      let rolls = 1 + r;
      while (rolls > 0 && !p.finished && !p.jailed) { rolls--; rolls += yield* doRoll(s, p, ctx); }
      return;
    }
    let rolls = 1, guard = 0;
    while (rolls > 0 && !p.finished && !p.jailed) {
      if (++guard > 100) throw new Error('roll loop');
      rolls--; rolls += yield* doRoll(s, p, ctx);
    }
  }

  /** Returns the player whose turn it is, or null if game over. Call advance() after their turn. */
  function current(s) {
    if (s.over) return null;
    return s.players[s.order[s.ptr]];
  }
  function checkOver(s) {
    const u = unfinished(s);
    if (u.length <= 1 || s.round > MAX_ROUNDS) {
      u.sort((a, b) => b.pos - a.pos || a.tiebreak - b.tiebreak).forEach((p) => { s.finishOrder.push(p.id); p.place = s.finishOrder.length; p.finished = true; p.dnf = true; });
      s.over = true;
    }
    return s.over;
  }
  function advance(s) {
    if (checkOver(s)) return;
    let guard = 0;
    do {
      s.ptr++;
      if (s.ptr >= s.order.length) { s.ptr = 0; s.round++; }
      if (++guard > 100) throw new Error('advance loop');
    } while (s.players[s.order[s.ptr]].finished);
    checkOver(s);
  }
  function piecesFor(place) { return PIECES[place - 1] || 0; }

  // ---------------- Bot AI ----------------
  const TRIG_FREQ = { roll1: 2 / 6, rollP: 1 / 6, rollE: 1 / 6, land: 0.22, office: 0.18, last: 0.18 };
  function ruleScore(t, e) {
    if (!ruleValid(t, e)) return -Infinity;
    let v;
    if (e === 'cancel') v = t === 'rollP' ? 2.4 : t === 'rollE' ? 0.3 : -1;
    else if (e === 'tk') v = t === 'rollP' ? 2.6 : 1.5;
    else v = { f2: 2, sp: 2.33, re: 1.3 }[e];
    return TRIG_FREQ[t] * v - ruleLength({ t, e }) * 0.004;
  }
  function botPickRule(rng) {
    rng = rng || Math.random;
    let best = null, bv = -Infinity;
    for (const t of Object.keys(TRIGGERS)) for (const e of Object.keys(EFFECTS)) {
      if (!ruleValid(t, e)) continue;
      const v = ruleScore(t, e) + rng() * 0.5;
      if (v > bv) { bv = v; best = { t, e }; }
    }
    return best;
  }
  function groupScore(s, p, g) {
    const others = unfinished(s).filter((q) => q !== p);
    const avgT = others.length ? others.reduce((a, q) => a + q.tickets, 0) / others.length : 0;
    const leader = isLeader(s, p);
    switch (g) {
      case 'headwind': return leader ? -1.5 : (others.some((q) => q.pos > p.pos) ? 0.8 : 0);
      case 'tailwind': return leader ? 0.4 : 0.1;
      case 'lockdown': return (p.tickets - avgT) * 0.7 - 0.3 + (p.rule.t === 'rollE' && (p.rule.e === 'cancel' || p.rule.e === 'tk') ? 1.2 : 0);
      case 'amnesty': return (avgT - p.tickets) * 0.4 + 0.4;
      case 'express': return 0.3 + (p.rule.t === 'roll1' ? 0.1 : 0);
      case 'jam': return 0;
      default: return 0;
    }
  }
  /** Bot answer to an ask yielded by playTurn. */
  function botDecide(s, p, req) {
    if (req.kind === 'prisonTicket' || req.kind === 'jailTicket') return true;
    if (req.kind === 'office') {
      const ticketV = p.tickets === 0 ? 2.6 : p.tickets === 1 ? 1.1 : 0.4;
      const rerollV = 1.2 + (BOARD_LEN - p.pos <= 3 ? 0.8 : 0);
      const cur = groupScore(s, p, s.group);
      let bestG = null, bestGV = -Infinity;
      for (const o of req.options) {
        if (!o.startsWith('group:')) continue;
        const v = groupScore(s, p, o.slice(6)) - cur + s.rng() * 0.3;
        if (v > bestGV) { bestGV = v; bestG = o; }
      }
      const noise = () => s.rng() * 0.4;
      const c = [['ticket', ticketV + noise()], ['reroll', rerollV + noise()], [bestG, bestGV * 1.5]];
      c.sort((a, b) => b[1] - a[1]);
      return c[0][0] || 'ticket';
    }
    throw new Error('unknown ask ' + req.kind);
  }

  const api = {
    BOARD_LEN, OFFICES, FACES, SPECIAL, PAROLE, PIECES, MAX_ROUNDS, TRIGGERS, EFFECTS, GROUP_RULES,
    ruleValid, ruleText, ruleLength, newGame, playTurn, current, advance, piecesFor,
    isLeader, isAloneLast, botPickRule, botDecide, groupScore, faceName,
  };
  if (typeof window !== 'undefined') window.RulesRaceEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
