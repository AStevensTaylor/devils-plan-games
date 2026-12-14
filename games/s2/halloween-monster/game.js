(function () {
  'use strict';
  const { h } = DP;
  const E = window.HalloweenEngine;
  const W = E.WEAPONS;
  const NUM_BOTS = 5;
  const TEAM_COLORS = ['#e0303f', '#5aa9ff', '#3fbf7f', '#e8b64a', '#b47cff', '#ff8fb1'];

  const monsterList = E.MONSTER_TYPES.map((t) => `${t.emoji} ${t.name} ${t.hp} HP / ${t.vp} VP`).join(' · ');
  const RULES = `
<p><strong>Goal:</strong> finish the night with the <strong>highest score</strong>. You score Victory Points (VP) by landing the <em>final blow</em> on monsters. Six hunters play: you and five bots.</p>
<h3>Setup</h3>
<ul>
<li>12 monsters stand on positions #1 to #12: ${monsterList}. Each card shows its full HP and its starting VP.</li>
<li>Everyone has a <strong>🗡️ Dagger</strong> (3 damage) that is never used up, plus 2 random weapon cards.</li>
<li><strong>Alliances:</strong> before the hunt, the bots form groups. You may ask to join a group, invite a lone bot, or play solo. Groups hold at most 3 players. You get 2 asks, and once formed, an alliance can never change.</li>
</ul>
<h3>Weapon cards (single use)</h3>
<ul>
${Object.entries(W).filter(([k]) => k !== 'dagger').map(([, w]) => `<li>${w.emoji} <strong>${w.name}</strong>: ${w.desc}</li>`).join('')}
</ul>
<h3>Turns</h3>
<ul>
<li>The game lasts <strong>7 rounds</strong>. In each round every player takes one turn, and the starting player rotates.</li>
<li>On your turn, use the Dagger or play one weapon card on a monster.</li>
<li>Whoever deals the hit that brings a monster to 0 HP gets its <strong>current</strong> VP.</li>
<li>At the start of rounds 3 and 5, everyone draws one more weapon card.</li>
</ul>
<h3>Hidden information</h3>
<ul>
<li>Monsters' current HP and current VP are secret. You see <em>which monster</em> each rival targets, but not which weapon they used or how much damage it did.</li>
<li>A monster's death is announced only at the <strong>end of the round</strong>. If you hit a monster that already died this round, your attack is wasted (and your card is spent).</li>
<li>Allies share everything: you see their exact damage, kills, poisons and bombs.</li>
<li>Freezes are public. Bomb explosions are heard by everyone, but nobody learns whose bomb it was.</li>
</ul>
<h3>Scoring and end</h3>
<ul>
<li>The game ends after round 7, or sooner if every monster is dead.</li>
<li>An alliance adds up its members' VP and <strong>splits it evenly</strong>. Solo players keep their own VP.</li>
<li><strong>You win if your score is the highest, ties included.</strong> Allies on top win together.</li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li>Player count, monster roster, HP and VP values, the 7-round length, hand sizes and the card deck (5 Poison, 5 Ice, 5 Dual Swords, 5 Grenade, 4 Bomb) are house rules.</li>
<li>Poison and Ice also deal damage (3 and 2). VP can't drop below 0.</li>
<li>Ice blocks everyone else from targeting the monster, allies included. Bombs ignore Ice. The freeze lifts at the start of your next turn, so you get the first swing.</li>
<li>Bombs still waiting at the end of round 7 explode before the final reveal.</li>
<li>You can't target monsters that are announced dead or that your team knows are dead. If you have no legal target, you pass.</li>
<li>The "≈ left" figure on each card is only a guess. It counts each unseen rival hit as 3 damage.</li>
<li>The show's elimination side mission is not included.</li>
</ul>
<h3>Controls</h3>
<p>Pick a weapon (the Dagger is selected by default), tap a monster (for Dual 2+2, tap two), then press <em>Attack</em>. Keyboard: <kbd>Enter</kbd> attacks, <kbd>Esc</kbd> clears your selection.</p>`;

  const app = DP.mount({ id: 's2-halloween-monster', rules: RULES });

  let S, gen = 0, log, names, ui, resolveHuman = null;
  const el = {};
  // Network play. Local play keeps mode 'local' and me = 0 (the single human).
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room when mode === 'net'
  let seatIds = [];      // net host: DPNet player id per seat ('host' = this device), null = bot
  let me = 0;            // seat shown on this screen
  const isHost = () => mode === 'net' && room.role === 'host';
  const remote = (i) => isHost() && !!seatIds[i] && seatIds[i] !== 'host';

  const mLabel = (mi) => `#${mi + 1} ${S.monsters[mi].emoji}`;
  const pName = (pid, v) => (pid === (v == null ? me : v) ? 'You' : S.players[pid].name);
  const isMate = (pid, v) => E.sameTeam(S, pid, v == null ? me : v);

  /** Log a line for every screen. fn(viewerSeat) returns a string, an array of strings or null. Viewer-relative, so no secret leaks. */
  function say(fn) {
    const out = (x) => (x == null ? [] : Array.isArray(x) ? x.filter(Boolean) : [x]);
    out(fn(me)).forEach((t) => log.add(t));
    if (isHost()) seatIds.forEach((id, i) => { if (remote(i)) out(fn(i)).forEach((t) => room.push(id, 'log', t)); });
  }

  /* ---------------- Alliance phase ---------------- */
  function start() {
    gen++;
    resolveHuman = null;
    DP.clear(app.main);
    names = ['You'].concat(DP.botNames(NUM_BOTS));
    const groups = E.botAlliances(names.length, Math.random);
    let asks = 2;
    const wrap = h('div', { class: 'dp-stack' });
    app.main.appendChild(wrap);
    const render = (msg) => {
      DP.clear(wrap);
      wrap.appendChild(h('div', { class: 'dp-card' },
        h('h3', null, '🤝 Form alliances'),
        h('p', { class: 'dp-muted dp-small' }, 'Allies pool their VP and split it evenly, and they share all secret information. Groups hold at most 3 players and can never change.'),
        msg ? h('p', null, msg) : null,
        h('p', { class: 'dp-small' }, `Asks left: ${asks}`)));
      const list = h('div', { class: 'hm-groups' });
      groups.forEach((g) => {
        const label = g.map((i) => names[i]).join(' + ');
        const full = g.length >= 3;
        list.appendChild(h('div', { class: 'dp-card hm-group' },
          h('div', null, h('strong', null, label), h('div', { class: 'dp-small dp-muted' }, g.length === 1 ? 'Solo' : `Alliance ${g.length}/3`)),
          h('button', { class: 'dp-btn', disabled: full || asks <= 0, onclick: () => ask(g) }, full ? 'Full' : g.length === 1 ? 'Invite' : 'Ask to join')));
      });
      wrap.appendChild(list);
      wrap.appendChild(h('button', { class: 'dp-btn primary block', onclick: () => begin(groups) }, asks > 0 ? 'Play solo' : 'Start the hunt (solo)'));
    };
    const ask = (g) => {
      asks--;
      const label = g.map((i) => names[i]).join(' + ');
      if (E.acceptsHuman(g, Math.random)) {
        g.push(me);
        DP.toast(`${label} accepted!`);
        begin(groups);
      } else render(`❌ ${label} turned you down.`);
    };
    render('');
  }

  /* ---------------- Game ---------------- */
  function begin(groups) {
    const my = gen;
    S = E.createGame(names, { teams: groups.filter((g) => g.length > 1) });
    ui = { w: 'dagger', split: false, picks: [], myTurn: false };
    buildLayout();
    if (isHost()) pushViews(); // clients build their board before the first log lines arrive
    say((v) => {
      const mates = S.teams[S.players[v].team];
      return [mates.length > 1 ? `🤝 You are allied with ${mates.filter((p) => p !== v).map((p) => pName(p, v)).join(' and ')}.` : '🧍 You hunt solo.']
        .concat(S.teams.filter((t) => t.length > 1 && !t.includes(v)).map((t) => `🤝 Alliance: ${t.map((p) => pName(p, v)).join(' + ')}.`));
    });
    render();
    loop(my);
  }

  function buildLayout() {
    DP.clear(app.main);
    el.status = h('div', { class: 'dp-status' });
    el.players = h('div', { class: 'hm-players' });
    el.grid = h('div', { class: 'hm-grid', role: 'group', 'aria-label': 'Monsters' });
    el.weapons = h('div', { class: 'hm-weapons' });
    el.prompt = h('div', { class: 'hm-prompt dp-small' });
    el.actions = h('div', { class: 'dp-row' });
    const wrap = h('div', { class: 'dp-stack' }, el.status, el.players, el.grid,
      h('div', { class: 'dp-card hm-panel' }, el.weapons, el.prompt, el.actions));
    app.main.appendChild(wrap);
    log = DP.log(wrap);
  }

  function teamColor(pid) { return TEAM_COLORS[S.players[pid].team % TEAM_COLORS.length]; }

  function render() {
    const K = E.knowledge(S, me);
    const actor = E.currentActor(S);
    const myVp = S.players[me].kills.reduce((a, k) => a + k.vp, 0);
    const mates = S.teams[S.players[me].team];
    const teamVp = mates.reduce((a, p) => a + S.players[p].kills.reduce((x, k) => x + k.vp, 0), 0);
    DP.clear(el.status);
    el.status.appendChild(h('span', { class: 'dp-pill accent' }, `Round ${S.round}/${S.rounds}`));
    el.status.appendChild(h('span', { class: 'dp-pill' }, mates.length > 1 ? `Team VP ${teamVp} (÷${mates.length})` : `Your VP ${myVp}`));
    el.status.appendChild(h('span', { class: 'dp-pill' + (actor === me ? ' good' : '') }, S.over ? 'Game over' : actor === me ? 'Your turn' : `${pName(actor)}'s turn`));
    if (mode === 'net') el.status.appendChild(h('span', { class: 'dp-pill', style: { borderColor: teamColor(me) } }, `👤 You: ${S.players[me].name}`));

    DP.clear(el.players);
    S.order.forEach((pid, i) => {
      const done = i < S.turnPos;
      el.players.appendChild(h('span', { class: 'hm-player' + (pid === actor ? ' cur' : '') + (done ? ' done' : ''), style: { borderColor: teamColor(pid) } },
        h('span', { class: 'hm-dot', style: { background: teamColor(pid) } }), pName(pid), isMate(pid) && pid !== me ? ' 🤝' : ''));
    });

    DP.clear(el.grid);
    S.monsters.forEach((m, mi) => {
      const k = K[mi];
      const legal = ui.myTurn && E.canTarget(S, me, mi) && !(ui.w === 'ice' && m.frozenBy != null);
      const picked = ui.picks.includes(mi);
      const cls = ['hm-mon'];
      if (k.revealed) cls.push('dead');
      else if (k.knownDead) cls.push('secret-dead');
      if (m.frozenBy != null && !k.revealed) cls.push('frozen');
      if (picked) cls.push('picked');
      if (ui.myTurn && !legal) cls.push('off');
      const tags = [];
      if (m.frozenBy != null && !k.revealed) tags.push(`❄️${m.frozenBy === me ? 'You' : S.players[m.frozenBy].name}`);
      if (k.teamPoisoned && !k.revealed) tags.push('🧪'.repeat(k.teamPoisoned));
      if (k.teamBomb) tags.push('🧨');
      let body;
      if (k.revealed) {
        body = [h('div', { class: 'hm-emo' }, '🪦'), h('div', { class: 'hm-name' }, m.name), h('div', { class: 'hm-sub' },
          k.teamKill ? `${pName(m.killer)} +${m.vpAtDeath}` : 'Slain')];
      } else {
        body = [h('div', { class: 'hm-emo' }, m.emoji), h('div', { class: 'hm-name' }, m.name),
          h('div', { class: 'hm-sub' }, `❤${m.maxHp} ⭐${k.vpEst}`),
          k.knownDead ? h('div', { class: 'hm-sub hm-warn' }, k.teamKill ? `✝ ${pName(m.killer)} +${m.vpAtDeath}` : '✝ dead (secret)')
            : h('div', { class: 'hm-sub' }, `≈${k.estRem} left`),
          h('div', { class: 'hm-sub dp-muted' }, `team ${k.teamDmg} · rivals ${k.hitsOther}×`)];
      }
      el.grid.appendChild(h('button', {
        class: cls.join(' '), disabled: !legal, 'aria-pressed': picked ? 'true' : 'false',
        'aria-label': `Monster ${mi + 1} ${m.name}`, onclick: () => pickMonster(mi),
      }, h('div', { class: 'hm-top' }, h('span', null, '#' + (mi + 1)), h('span', null, tags.join(' '))), body));
    });

    DP.clear(el.weapons);
    const hand = S.players[me].hand;
    const counts = { dagger: Infinity };
    hand.forEach((w) => { counts[w] = (counts[w] || 0) + 1; });
    Object.keys(W).filter((w) => counts[w]).forEach((w) => {
      el.weapons.appendChild(h('button', {
        class: 'dp-btn hm-wbtn' + (ui.w === w ? ' primary' : ''), disabled: !ui.myTurn, title: W[w].desc,
        onclick: () => { ui.w = w; ui.split = false; ui.picks = []; render(); },
      }, `${W[w].emoji} ${W[w].name}${counts[w] !== Infinity && counts[w] > 1 ? ' ×' + counts[w] : ''}`));
    });

    DP.clear(el.actions);
    if (ui.myTurn) {
      if (ui.w === 'dual') {
        el.actions.appendChild(h('button', { class: 'dp-btn small' + (!ui.split ? ' primary' : ''), onclick: () => { ui.split = false; ui.picks = []; render(); } }, '4 to one'));
        el.actions.appendChild(h('button', { class: 'dp-btn small' + (ui.split ? ' primary' : ''), onclick: () => { ui.split = true; ui.picks = []; render(); } }, '2 + 2'));
      }
      el.actions.appendChild(h('span', { class: 'dp-grow' }));
      el.actions.appendChild(h('button', { class: 'dp-btn', disabled: !ui.picks.length, onclick: () => { ui.picks = []; render(); } }, 'Clear'));
      el.actions.appendChild(h('button', { class: 'dp-btn primary', disabled: !ready(), onclick: commit }, 'Attack'));
      const need = ui.w === 'dual' && ui.split ? 2 : 1;
      el.prompt.textContent = `${W[ui.w].emoji} ${W[ui.w].desc} ` + (ready() ? 'Press Attack.' : `Tap ${need - ui.picks.length === 2 ? 'two monsters' : 'a monster'}.`);
    } else {
      el.prompt.textContent = S.over ? 'The hunt is over.' : mode === 'net' && actor === me ? 'Your turn is starting…' : `Waiting for ${pName(actor)}…`;
    }
    if (isHost()) pushViews();
  }

  function ready() { return ui.picks.length === (ui.w === 'dual' && ui.split ? 2 : 1); }
  function pickMonster(mi) {
    if (!ui.myTurn) return;
    const need = ui.w === 'dual' && ui.split ? 2 : 1;
    const i = ui.picks.indexOf(mi);
    if (i >= 0) ui.picks.splice(i, 1);
    else if (need === 1) ui.picks = [mi];
    else if (ui.picks.length < 2) ui.picks.push(mi);
    render();
  }
  function commit() {
    if (!ui.myTurn || !ready()) return;
    const a = { w: ui.w, t: ui.picks.slice() };
    if (!E.isLegal(S, me, a)) { DP.toast('That move is not allowed.'); return; }
    const r = resolveHuman; resolveHuman = null;
    ui.myTurn = false; ui.picks = [];
    if (r) r(a);
  }
  document.addEventListener('keydown', (e) => {
    if (!ui || !ui.myTurn || document.querySelector('.dp-modal-backdrop')) return;
    if (e.key === 'Enter' && ready()) { e.preventDefault(); commit(); }
    else if (e.key === 'Escape') { ui.picks = []; render(); }
  });

  function humanTurn() {
    return new Promise((res) => {
      if (!E.targets(S, me).length) { res({ w: 'pass' }); return; }
      if (ui.w !== 'dagger' && !S.players[me].hand.includes(ui.w)) ui.w = 'dagger';
      ui.split = false; ui.picks = []; ui.myTurn = true; resolveHuman = res;
      render();
    });
  }

  /* ---------------- Narration (relative to viewer seat v) ---------------- */
  function describeHit(e, v) {
    const who = pName(e.actor, v);
    const mine = isMate(e.actor, v);
    if (e.kind === 'explode') {
      if (!mine) return `💥 A bomb explodes on ${mLabel(e.m)}!`;
      return `💥 ${who === 'You' ? 'Your' : who + "'s"} bomb explodes on ${mLabel(e.m)} (10)` + outcome(e, v);
    }
    if (!mine) {
      if (e.weapon === 'ice') return `❄️ ${who} freezes ${mLabel(e.m)}.`;
      return null; // combined into a generic message
    }
    if (e.weapon === 'ice') return `❄️ ${who} freeze${who === 'You' ? '' : 's'} ${mLabel(e.m)} with Ice (2)` + outcome(e, v);
    if (e.kind === 'plant') return `🧨 ${who} plant${who === 'You' ? '' : 's'} a bomb on ${mLabel(e.m)}. It explodes next turn.`;
    return `${W[e.weapon].emoji} ${who} hit${who === 'You' ? '' : 's'} ${mLabel(e.m)} with ${W[e.weapon].name} (${e.dmg})` + outcome(e, v);
  }
  function outcome(e, v) {
    if (e.wasted) return '. It was already dead. Wasted!';
    if (e.killed) return ` and ${e.kind === 'explode' ? 'kills' : e.actor === v ? 'slay' : 'slays'} it! +${e.vp} VP`;
    return '.';
  }
  function narrate(pid, events, v) {
    const out = [];
    const hidden = [];
    for (const e of events) {
      if (e.kind === 'thaw') { out.push(`❄️ ${mLabel(e.m)} thaws.`); continue; }
      if (e.kind === 'pass') { out.push(pid === v ? 'You have no legal target and pass.' : `${pName(pid, v)} has no target and passes.`); continue; }
      const msg = describeHit(e, v);
      if (msg) out.push(msg);
      else if (!hidden.includes(e.m)) hidden.push(e.m);
    }
    if (hidden.length) out.push(`⚔️ ${pName(pid, v)} attacks ${hidden.map(mLabel).join(' and ')}.`);
    return out;
  }
  function narrateRoundEnd(ev, round, v) {
    if (!ev) return [];
    const out = ev.bombs.map((e) => describeHit(e, v));
    out.push(`🌙 Round ${round} ends.`);
    if (!ev.revealed.length) out.push('No monster fell this round.');
    ev.revealed.forEach((mi) => {
      const m = S.monsters[mi];
      out.push(`🪦 ${mLabel(mi)} ${m.name} was slain` + (isMate(m.killer, v) ? ` by ${pName(m.killer, v)} (+${m.vpAtDeath} VP).` : '.'));
    });
    if (ev.drew) out.push('🃏 Everyone draws a weapon card.');
    return out;
  }

  /* ---------------- Main loop ---------------- */
  /** One turn for seat pid: this screen's human, a remote player's device (bot takes over if they drop), or a bot. */
  async function decide(pid) {
    if (remote(pid)) {
      const bot = () => E.botChoose(S, pid, Math.random);
      if (!E.targets(S, pid).length) return { w: 'pass' };
      const id = seatIds[pid];
      const a = await room.ask(id, 'turn', viewFor(pid), { fallback: bot, graceMs: room.isOnline(id) ? 20000 : 6000 });
      return a && typeof a === 'object' && E.isLegal(S, pid, a) ? a : bot();
    }
    if (pid === me) return humanTurn();
    return E.botChoose(S, pid, Math.random);
  }

  async function loop(my) {
    await DP.sleep(400);
    while (my === gen && !S.over) {
      const pid = E.currentActor(S);
      const round = S.round;
      if (S.turnPos === 0) say(() => `— Round ${round} —`);
      render();
      if (pid !== me) await DP.sleep(650);
      if (my !== gen) return;
      const pre = E.startTurn(S, pid);
      if (pre.length) { say((v) => narrate(pid, pre, v)); render(); await DP.sleep(pid === me ? 300 : 450); if (my !== gen) return; }
      const a = await decide(pid);
      if (my !== gen) return;
      const evs = E.act(S, pid, a);
      say((v) => narrate(pid, evs, v));
      const end = E.advance(S);
      if (end) { render(); await DP.sleep(500); if (my !== gen) return; say((v) => narrateRoundEnd(end, round, v)); }
      render();
    }
    if (my !== gen) return;
    await DP.sleep(700);
    if (my !== gen) return;
    if (isHost()) { pushViews(); room.push('*', 'result', { gid: gen }); }
    finish();
  }

  function finish() {
    const sc = E.scores(S);
    const mine = sc[me];
    const rows = sc.slice().sort((a, b) => b.score - a.score).map((r) => {
      const t = S.teams[r.team];
      const kills = S.players[r.id].kills.map((k) => S.monsters[k.m].emoji).join('') || '—';
      return `<tr${r.id === me ? ' class="hm-me"' : ''}><td>${r.top ? '👑 ' : ''}${DP.esc(pName(r.id))}</td><td>${t.length > 1 ? DP.esc(t.map((p) => pName(p)).join('+')) : 'solo'}</td><td>${kills}</td><td>${r.raw}</td><td><strong>${fmt(r.score)}</strong></td></tr>`;
    }).join('');
    const left = S.monsters.filter((m) => !m.dead).map((m) => `${m.emoji}${Math.max(0, m.maxHp - m.dmg)}`).join(' ') || 'none';
    let rankLine = '';
    if (mode === 'net') {
      const rank = 1 + sc.filter((r) => r.score > mine.score + 1e-9).length;
      rankLine = `<p>You (${DP.esc(S.players[me].name)}) finished <strong>#${rank} of ${sc.length}</strong>.</p>`;
    }
    const html = `${rankLine}<p>Your score: <strong>${fmt(mine.score)}</strong>${mine.top ? ' (top score!)' : ''}</p>
<div class="hm-table-wrap"><table class="hm-table"><thead><tr><th>Player</th><th>Team</th><th>Kills</th><th>VP</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="dp-small dp-muted">Survivors (HP left): ${left}</p>`;
    log.add(`🏁 Final: you scored ${fmt(mine.score)}.`);
    DP.showResult({ win: mine.top, title: mine.top ? 'Top hunter!' : 'Outhunted', html, onAgain: mode === 'net' ? netAgain : start });
  }
  const fmt = (x) => (Math.round(x * 10) / 10).toString();

  /* ---------------- Network play: host ---------------- */
  let ally = null; // host: alliance phase state { groups, cur, asks, note, pending }

  /** Redacted snapshot of the game for seat i: only what that seat's team may know. */
  function viewFor(i) {
    const team = S.players[i].team, mates = new Set(S.teams[team]);
    const over = S.over;
    const s = {
      rounds: S.rounds, round: S.round, order: S.order.slice(), turnPos: S.turnPos, over,
      teams: S.teams.map((t) => t.slice()), deck: [],
      players: S.players.map((p) => ({ id: p.id, name: p.name, human: false, team: p.team,
        hand: p.id === i ? p.hand.slice() : [],
        kills: over || mates.has(p.id) ? p.kills.map((k) => ({ m: k.m, vp: k.vp })) : [] })),
      monsters: S.monsters.map((m, mi) => {
        const known = over || m.revealed || S.learned[team].has(mi);
        const ours = known && m.dead && (over || mates.has(m.killer));
        return { pos: m.pos, key: m.key, name: m.name, emoji: m.emoji, maxHp: m.maxHp, baseVp: m.baseVp,
          dmg: over ? m.dmg : 0, poison: 0, ticks: 0, frozenBy: m.frozenBy, dead: known && m.dead, revealed: m.revealed,
          killer: ours ? m.killer : null, vpAtDeath: ours ? m.vpAtDeath : 0, deathRound: known && m.dead ? m.deathRound : 0 };
      }),
      bombs: S.bombs.filter((b) => mates.has(b.owner)).map((b) => ({ owner: b.owner, m: b.m, round: b.round })),
      // Rival actions: only the target is public (plus Ice, which is a public freeze, and anonymous bomb blasts).
      history: S.history.map((e) => {
        if (mates.has(e.actor)) return Object.assign({}, e);
        if (e.kind === 'pass') return { round: e.round, actor: e.actor, kind: 'pass' };
        const base = { round: e.round, m: e.m, wasted: false, killed: false, vp: 0 };
        if (e.kind === 'explode') return Object.assign(base, { actor: -1, kind: 'explode', weapon: 'bomb', dmg: 10 });
        if (e.weapon === 'ice') return Object.assign(base, { actor: e.actor, kind: 'attack', weapon: 'ice', dmg: 2 });
        return Object.assign(base, { actor: e.actor, kind: 'attack', weapon: null, dmg: 0 });
      }),
      learned: S.learned.map((set, ti) => (ti === team ? [...set] : [])),
    };
    return { phase: 'game', gid: gen, me: i, names, s };
  }
  function pushViews() {
    if (!isHost() || !S) return;
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  function allyView(i) {
    return { phase: 'ally', gid: gen, me: i, names: names.slice(), human: seatIds.map((x) => !!x),
      groups: ally.groups.map((g) => g.slice()), cur: ally.cur, asks: ally.asks, note: ally.note, pending: ally.pending };
  }
  function showAlly(pick) {
    renderAlly(allyView(me), pick || null);
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', allyView(i)); });
  }

  function newNetGame() {
    gen++;
    const my = gen;
    resolveHuman = null; allyPick = null; S = null;
    const H = Math.min(room.players.length, NUM_BOTS + 1), nb = NUM_BOTS + 1 - H;
    const taken = new Set(room.players.map((p) => p.name));
    const bots = DP.botNames(NUM_BOTS + 1).filter((n) => !taken.has(n)).slice(0, nb);
    names = room.players.slice(0, H).map((p) => p.name).concat(bots);
    seatIds = room.players.slice(0, H).map((p) => p.id).concat(new Array(nb).fill(null));
    me = 0;
    const groups = nb ? E.botAlliances(nb + 1, Math.random).map((g) => g.map((b) => H - 1 + b)) : [];
    for (let i = 0; i < H; i++) groups.push([i]);
    ally = { groups, cur: -1, asks: 0, note: null, pending: null };
    netAlliances(my, H);
  }

  async function netAlliances(my, H) {
    const groupOf = (p) => ally.groups.find((g) => g.includes(p));
    for (let cur = 0; cur < H; cur++) {
      if (groupOf(cur).length > 1) continue; // already invited into an alliance
      ally.cur = cur; ally.asks = 2;
      while (ally.asks > 0) {
        const choice = await allyChoice(cur);
        if (my !== gen) return;
        const target = Number.isInteger(choice) ? ally.groups[choice] : null;
        if (!target || target.includes(cur) || target.length >= 3) break; // solo (or invalid answer)
        ally.asks--;
        ally.pending = { asker: cur, group: target.slice() };
        showAlly();
        const ok = await askGroup(target, cur);
        if (my !== gen) return;
        ally.pending = null;
        ally.note = { asker: cur, group: target.slice(), ok };
        if (ok) {
          ally.groups.splice(ally.groups.indexOf(groupOf(cur)), 1);
          target.push(cur);
          DP.toast(`${names[cur]} joined ${target.filter((p) => p !== cur).map((p) => names[p]).join(' + ')}`);
          break;
        }
      }
    }
    ally.cur = -1;
    if (my !== gen) return;
    begin(ally.groups);
  }

  function allyChoice(cur) {
    if (cur === me) return new Promise((res) => showAlly(res));
    showAlly();
    const id = seatIds[cur];
    return room.ask(id, 'ally', allyView(cur), { fallback: () => -1, graceMs: room.isOnline(id) ? 20000 : 6000 });
  }

  /** Every human in the group must accept; bots use the same rule as in local play. */
  async function askGroup(target, asker) {
    if (target.length >= 3) return false;
    const bots = target.filter((p) => !seatIds[p]);
    if (bots.length && !E.acceptsHuman(target, Math.random)) { await DP.sleep(700); return false; }
    const humans = target.filter((p) => seatIds[p]);
    const label = (v) => target.map((p) => (p === v ? 'You' : names[p])).join(' + ');
    const answers = await Promise.all(humans.map((p) => {
      const data = { from: names[asker], group: label(p) };
      if (p === me) return inviteModal(data);
      const id = seatIds[p];
      return room.ask(id, 'invite', data, { fallback: () => false, graceMs: room.isOnline(id) ? 20000 : 6000 });
    }));
    if (!humans.length) await DP.sleep(700);
    return answers.every((x) => x === true);
  }

  const INVITE_TITLE = 'Alliance request';
  function inviteModal(d) {
    return DP.modal({ title: INVITE_TITLE, dismissable: false,
      html: `<p><strong>${DP.esc(d.from)}</strong> asks to join your group (${DP.esc(d.group)}). Allies pool their VP, split it evenly and share all secret information. Alliances never change.</p>`,
      buttons: [{ label: 'Decline', value: false }, { label: 'Accept', value: true, primary: true }] }).then((v) => v === true);
  }
  function closeInvite() {
    document.querySelectorAll('.dp-modal').forEach((m) => {
      const t = m.querySelector('h2');
      if (t && t.textContent === INVITE_TITLE) { const b = m.querySelector('.dp-modal-actions button'); if (b) b.click(); }
    });
  }

  /* ---------------- Network play: shared alliance screen ---------------- */
  let allyPick = null; // resolver while this screen's player is choosing an alliance
  function renderAlly(v, pick) {
    const nm = (p) => (p === v.me ? 'You' : v.names[p] + (v.human[p] ? '' : ' 🤖'));
    const lbl = (g) => g.map(nm).join(' + ');
    const myGroup = v.groups.find((g) => g.includes(v.me)) || [v.me];
    DP.clear(app.main);
    const wrap = h('div', { class: 'dp-stack' });
    app.main.appendChild(wrap);
    let status;
    if (pick) status = h('p', null, h('strong', null, `Your choice, ${v.names[v.me]}. `), `Asks left: ${v.asks}`);
    else if (v.pending) status = h('p', null, `⏳ ${nm(v.pending.asker)} ${v.pending.asker === v.me ? 'are' : 'is'} asking ${lbl(v.pending.group)}…`);
    else if (v.cur >= 0) status = h('p', null, `⏳ Waiting for ${nm(v.cur)} to choose an alliance…`);
    else status = h('p', null, '⏳ Waiting for the others…');
    let note = null;
    if (v.note) {
      const who = nm(v.note.asker);
      note = h('p', { class: 'dp-small' }, v.note.ok ? `🤝 ${who} joined ${lbl(v.note.group)}.` : `❌ ${lbl(v.note.group)} turned ${who === 'You' ? 'you' : who} down.`);
    }
    wrap.appendChild(h('div', { class: 'dp-card' },
      h('h3', null, '🤝 Form alliances'),
      h('p', { class: 'dp-muted dp-small' }, `You are ${v.names[v.me]}. Humans choose in turn, 2 asks each. Allies pool their VP and split it evenly, and share all secret information. Groups hold at most 3 players and can never change. 🤖 = bot.`),
      status, note));
    const list = h('div', { class: 'hm-groups' });
    v.groups.forEach((g, gi) => {
      const full = g.length >= 3;
      const mineG = g.includes(v.me);
      list.appendChild(h('div', { class: 'dp-card hm-group' },
        h('div', null, h('strong', null, lbl(g)), h('div', { class: 'dp-small dp-muted' }, g.length === 1 ? 'Solo' : `Alliance ${g.length}/3`)),
        mineG ? h('span', { class: 'dp-pill accent' }, 'You') :
          h('button', { class: 'dp-btn', disabled: !pick || full || v.asks <= 0 || myGroup.length > 1, onclick: () => { allyPick = null; renderAlly(Object.assign({}, v, { pending: { asker: v.me, group: g.slice() } }), null); pick(gi); } },
            full ? 'Full' : g.length === 1 ? 'Invite' : 'Ask to join')));
    });
    wrap.appendChild(list);
    if (pick) wrap.appendChild(h('button', { class: 'dp-btn primary block', onclick: () => { allyPick = null; renderAlly(Object.assign({}, v, { cur: -1 }), null); pick(-1); } }, v.asks > 0 ? 'Play solo' : 'Start the hunt (solo)'));
  }

  function netAgain() {
    if (room.role === 'host') newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  /* ---------------- Network play: client ---------------- */
  function netClient() {
    mode = 'net';
    let gid = null, built = false, lastAlly = null;
    DP.clear(app.main);
    const wait = h('div', { class: 'dp-card' });
    app.main.appendChild(wait);
    DPNet.waiting(wait, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const unpack = (s) => { s.learned = s.learned.map((a) => new Set(a)); return s; };
    const closeModals = () => document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
    const apply = (v) => {
      if (v.gid !== gid) { if (gid != null) closeModals(); gid = v.gid; built = false; resolveHuman = null; }
      me = v.me; names = v.names;
      if (v.phase === 'ally') { built = false; lastAlly = v; renderAlly(v, allyPick); return; }
      S = unpack(v.s);
      if (!built) { ui = { w: 'dagger', split: false, picks: [], myTurn: false }; buildLayout(); built = true; }
    };
    room.on('view', (v) => { apply(v); if (v.phase === 'game') render(); });
    room.on('log', (m) => { if (built && log) log.add(m); });
    room.on('result', (r) => { if (S && S.over && r.gid === gid) finish(); });
    room.on('cancel', () => {
      closeInvite();
      if (allyPick) { allyPick = null; if (lastAlly) renderAlly(lastAlly, null); }
      if (ui && ui.myTurn) { ui.myTurn = false; ui.picks = []; resolveHuman = null; if (built) render(); }
    });
    room.onAsk('ally', (v) => { apply(v); return new Promise((res) => { allyPick = res; renderAlly(v, res); }); });
    room.onAsk('invite', (d) => inviteModal(d));
    room.onAsk('turn', (v) => { apply(v); return humanTurn(); });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's2-halloween-monster', min: 2, max: NUM_BOTS + 1 });
    if (!r) return start();
    room = r; mode = 'net';
    if (room.role === 'host') newNetGame(); else netClient();
  })();
})();
