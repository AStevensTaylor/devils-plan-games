(function () {
  'use strict';
  const { h } = DP;
  const E = window.WordTowerEngine;

  const RULES = `
<p><strong>Goal:</strong> your team is handed a tower of wooden letter blocks and a category. Spell exactly as many English words <em>from that category</em> as there are players on the team, using up <strong>every single block</strong>. Clear all three rounds before the clock runs out to win the full prize.</p>
<h3>Setup</h3>
<ul>
<li>You play with AI teammates. Round 1 has a team of 4 (4 words), round 2 a team of 5 (5 words), round 3 a team of 6 (6 words).</li>
<li>Each round has a new category and a freshly shuffled tower. The category is announced before the clock starts.</li>
<li>Clock: 4:00 / 5:00 / 6:00. Prize for clearing each round: ₩10M / ₩30M / ₩60M (₩100M total).</li>
</ul>
<h3>Building words</h3>
<ul>
<li>Tap blocks in the tower to move them into the word tray, in order. Tap a tray letter (or press ⌫) to put it back.</li>
<li>Press <strong>Place</strong> to lock the word into the next empty slot. A word must be on the category list, be at least 3 letters, and not repeat a word already placed.</li>
<li>Tap ✕ on a placed word to take it apart and return its blocks to the tower.</li>
<li><strong>Mix</strong> reshuffles the tower's layout; it doesn't change the letters.</li>
<li>Keyboard: type letters to pull blocks, <kbd>Backspace</kbd> to return one, <kbd>Enter</kbd> to place, <kbd>Space</kbd> to mix.</li>
</ul>
<h3>Winning and losing</h3>
<ul>
<li>A round is cleared the moment every slot holds a word and no blocks are left.</li>
<li>If the clock hits zero, the prize match fails and you keep only the prize from cleared rounds. Clearing all three rounds is a win.</li>
</ul>
<h3>House rules (not from the show)</h3>
<ul>
<li><strong>Word lists:</strong> each category has a fixed list of common words. Any listed word counts, even if it differs from the intended answer. If a real word is rejected, it isn't on the list, so try another.</li>
<li><strong>Last-word check:</strong> the final word must use every remaining block, and you can't place a word that leaves fewer than 3 blocks per empty slot.</li>
<li><strong>Teammate hints:</strong> press Hint and a teammate studies the tower. The first hint on a word gives its first letter and length, and asking again reveals the whole word. If your placed words have led to a dead end, the teammate tells you which word to take apart. Each hint costs ${E.HINT_COST} seconds.</li>
<li>Round sizes, clocks and prize split are house choices; the show used 10-minute rounds and one ₩100M prize.</li>
</ul>
<h3>Playing on several devices (house rule)</h3>
<ul>
<li>With friends on other devices the match becomes a <strong>tower race</strong>. Everyone gets the same three towers and works on their own copy with their own AI teammates and clock.</li>
<li>You get the next tower as soon as you clear one. Running out of time ends your run.</li>
<li>Ranking: most rounds cleared, then least time used on the clock (hint penalties count). The live standings show how far everyone has got, but never their words.</li>
</ul>`;

  const app = DP.mount({ id: 's1-word-tower', rules: RULES });

  let match = null;   // { cats, round, pot, team }
  let st = null;      // engine round state
  let order = [];     // display position -> block id
  let timeLeft = 0, tick = null, playing = false, busy = false;
  let ui = {};
  let log = null;
  let gen = 0;        // bumps whenever a new round/game replaces the current one (stale awaits bail out)

  // ---------- network play (tower race) ----------
  let mode = 'local'; // 'local' | 'net'
  let room = null;    // DPNet room when mode === 'net'
  let seatIds = [];   // net host: DPNet player id per seat
  let names = [];     // net: racer names per seat
  let me = 0;         // seat index of the person looking at this screen
  let race = null;    // net host only: authoritative race state
  let raceId = 0;     // net: id of the race this screen shows
  let rows = null;    // net: latest standings rows
  let resultShown = 0;
  const remote = (i) => mode === 'net' && room.role === 'host' && seatIds[i] !== 'host';
  const INTRO_S = 10, GRACE_S = 15, OFFLINE_S = 45;

  const fmt = (s) => Math.floor(Math.max(0, s) / 60) + ':' + String(Math.max(0, s) % 60).padStart(2, '0');
  const won = (n) => '₩' + n + 'M';

  function stopClock() { if (tick) clearInterval(tick); tick = null; }

  function start() {
    stopClock();
    playing = false; busy = false; gen++;
    const names = DP.botNames(5);
    match = { cats: E.pickCategories(), round: 0, pot: 0, team: ['You'].concat(names) };
    buildUI();
    log.add('The prize match begins: 3 rounds of Word Tower.');
    startRound();
  }

  function buildUI() {
    DP.clear(app.main);
    ui.status = h('div', { class: 'dp-status' });
    ui.cat = h('div', { class: 'wt-cat' });
    ui.tower = h('div', { class: 'wt-tower', role: 'group', 'aria-label': 'Letter tower' });
    ui.tray = h('div', { class: 'wt-tray', 'aria-label': 'Word being built' });
    ui.back = h('button', { class: 'dp-btn', onclick: () => act('back'), 'aria-label': 'Return last letter' }, '⌫');
    ui.mix = h('button', { class: 'dp-btn', onclick: () => act('mix') }, 'Mix');
    ui.hint = h('button', { class: 'dp-btn', onclick: () => act('hint') }, 'Hint');
    ui.place = h('button', { class: 'dp-btn primary', onclick: () => act('place') }, 'Place');
    ui.slots = h('div', { class: 'wt-slots' });
    const logWrap = h('div');
    log = DP.log(logWrap);
    app.main.appendChild(h('div', { class: 'wt-wrap' },
      ui.status,
      h('div', { class: 'wt-grid' },
        h('div', { class: 'dp-card wt-wrap' }, ui.cat, ui.tower, h('div', { class: 'wt-base' })),
        h('div', { class: 'wt-wrap' },
          ui.tray,
          h('div', { class: 'wt-actions' }, ui.back, ui.mix, ui.hint, ui.place),
          ui.slots,
          ui.race = h('div', { class: 'dp-card wt-race', hidden: mode !== 'net' }),
          logWrap))));
  }

  function startRound() {
    const r = match.round;
    beginRound(E.generateRound(r, match.cats[r]));
  }

  async function beginRound(puz) {
    const my = ++gen;
    const r = puz.round;
    stopClock(); playing = false; busy = false;
    match.round = r;
    st = E.newState(puz);
    order = DP.shuffle(puz.blocks.map((b) => b.id));
    timeLeft = puz.seconds;
    render();
    const team = match.team.slice(0, puz.needed);
    const intro = DP.modal({
      title: `Round ${r + 1} of ${E.ROUNDS.length}`,
      html: `<p style="font-size:20px;text-align:center"><strong>${puz.emoji} ${DP.esc(puz.category)}</strong></p>
        <p>Team of ${puz.needed}: ${team.map(DP.esc).join(', ')}.</p>
        <p>Spell <strong>${puz.needed} words</strong> using all <strong>${puz.blocks.length} blocks</strong> in ${fmt(puz.seconds)}. Prize: ${won(puz.prize)}.</p>`
        + (mode === 'net' ? `<p class="dp-muted dp-small">Race: the clock starts by itself in ${INTRO_S} seconds.</p>` : ''),
      dismissable: false,
      buttons: [{ label: 'Start the clock', value: true, primary: true }],
    });
    if (mode === 'net') {
      // in a race nobody may sit on the intro: auto-start after INTRO_S
      const bd = document.body.lastElementChild;
      await Promise.race([intro, new Promise((res) => setTimeout(res, INTRO_S * 1000))]);
      if (bd && bd.classList.contains('dp-modal-backdrop')) bd.remove();
    } else await intro;
    if (my !== gen) return;
    log.add(`Round ${r + 1}: category ${puz.category}, ${puz.needed} words, ${puz.blocks.length} blocks.`);
    const talker = DP.pick(team.slice(1));
    log.add(`${talker}: "${DP.pick(['Okay, everyone look for long words first.', 'Find the odd letters first, they narrow it down.', 'Let us start with the obvious ones.', 'Watch the rare letters!'])}"`);
    playing = true;
    render();
    tick = setInterval(() => {
      if (!playing) return;
      timeLeft--;
      renderStatus();
      if (timeLeft <= 0) timeout();
    }, 1000);
  }

  function renderStatus() {
    if (!st) return;
    const p = st.puzzle;
    DP.clear(ui.status).append(
      h('span', { class: 'dp-pill accent' }, `Round ${p.round + 1}/${E.ROUNDS.length}`),
      h('span', { class: 'dp-pill' + (timeLeft <= 30 ? ' bad' : '') }, '⏱ ' + fmt(timeLeft)),
      h('span', { class: 'dp-pill' }, `Words ${st.placed.length}/${p.needed}`),
      h('span', { class: 'dp-pill good' }, 'Pot ' + won(match.pot)));
    if (mode === 'net') ui.status.append(h('span', { class: 'dp-pill' }, 'You: ' + (names[me] || 'Player')));
  }

  function render() {
    if (!st) return;
    const p = st.puzzle;
    renderStatus();
    DP.clear(ui.cat).append(`${p.emoji} ${p.category}`, h('small', null, `${E.freeIds(st).length} of ${p.blocks.length} blocks left in the tower`));

    // tower: layers bottom-up (column-reverse)
    DP.clear(ui.tower);
    for (let i = 0; i < order.length; i += E.TOWER_WIDTH) {
      const layer = h('div', { class: 'wt-layer' });
      order.slice(i, i + E.TOWER_WIDTH).forEach((id) => {
        const free = st.free[id];
        layer.appendChild(h('button', {
          class: 'wt-block' + (free ? '' : ' gone'), disabled: !free || !playing,
          'aria-label': free ? 'Letter ' + p.blocks[id].ch : 'Empty',
          onclick: () => { if (playing && E.pickBlock(st, id)) render(); },
        }, free ? p.blocks[id].ch : ''));
      });
      ui.tower.appendChild(layer);
    }

    DP.clear(ui.tray);
    if (!st.current.length) ui.tray.appendChild(h('span', { class: 'wt-empty' }, playing ? 'Tap blocks to spell a word' : ''));
    st.current.forEach((id) => ui.tray.appendChild(h('button', {
      class: 'wt-block', 'aria-label': 'Return ' + p.blocks[id].ch,
      onclick: () => { if (playing && E.unpickId(st, id)) render(); },
    }, p.blocks[id].ch)));

    ui.back.disabled = !playing || !st.current.length;
    ui.place.disabled = !playing || st.current.length < 3;
    ui.mix.disabled = !playing;
    ui.hint.disabled = !playing || busy;

    DP.clear(ui.slots);
    for (let i = 0; i < p.needed; i++) {
      const pl = st.placed[i];
      const who = match.team[i];
      ui.slots.appendChild(h('div', { class: 'wt-slot' + (pl ? '' : ' empty') },
        h('span', { class: 'who' }, who),
        h('span', { class: 'word' }, pl ? pl.word : '—'),
        pl ? h('button', { class: 'dp-btn ghost', disabled: !playing, 'aria-label': 'Take apart ' + pl.word, onclick: () => act('undo', i) }, '✕') : null));
    }
    renderRace();
  }

  async function act(kind, arg) {
    if (!playing) return;
    if (kind === 'back') { E.unpick(st); render(); return; }
    if (kind === 'mix') {
      // shuffle only the positions holding free blocks so gaps stay put
      const pos = order.map((id, i) => i).filter((i) => st.free[order[i]]);
      const ids = DP.shuffle(pos.map((i) => order[i]));
      pos.forEach((i, k) => { order[i] = ids[k]; });
      render(); return;
    }
    if (kind === 'undo') {
      const w = E.dismantle(st, arg);
      if (w) log.add(`You took ${w} apart. Its blocks go back to the tower.`);
      render(); reportProgress(); return;
    }
    if (kind === 'place') {
      const res = E.submit(st);
      if (!res.ok) { DP.toast(res.reason); render(); return; }
      const who = match.team[st.placed.length - 1];
      log.add(`${res.word} placed in ${who === 'You' ? 'your' : who + "'s"} slot.`);
      render(); reportProgress();
      if (E.isSolved(st)) await roundCleared();
      return;
    }
    if (kind === 'hint') {
      if (busy) return;
      busy = true;
      const helper = DP.pick(match.team.slice(1, st.puzzle.needed));
      log.add(`${helper} is studying the tower… (−${E.HINT_COST}s)`);
      timeLeft = Math.max(1, timeLeft - E.HINT_COST);
      render();
      await DP.sleep(900);
      busy = false;
      if (!playing) return;
      const hi = E.hint(st);
      let msg;
      if (hi.type === 'clue') msg = `${helper}: "I think there's a ${hi.length}-letter word starting with ${hi.first}."`;
      else if (hi.type === 'word') msg = `${helper}: "Try ${hi.word}!"`;
      else if (hi.type === 'undo') msg = `${helper}: "Hmm, ${hi.word} is blocking us. Take it apart."`;
      else msg = `${helper}: "We're stuck. Let's take everything apart and start over."`;
      log.add(msg);
      DP.toast(msg, 3500);
      render();
    }
  }

  async function roundCleared() {
    playing = false; stopClock();
    const my = gen;
    const p = st.puzzle;
    match.pot += p.prize;
    render();
    log.add(`Round ${p.round + 1} cleared with ${fmt(timeLeft)} left! +${won(p.prize)} to the pot.`);
    await DP.sleep(500);
    log.add(`${DP.pick(match.team.slice(1, p.needed))}: "${DP.pick(['Yes! Nice work, team!', 'Clean sweep!', 'Every block used!'])}"`);
    await DP.sleep(700);
    if (my !== gen) return;
    if (mode === 'net') {
      const data = { race: raceId, round: p.round, used: Math.max(0, p.seconds - timeLeft), words: st.placed.map((x) => x.word) };
      log.add(p.round + 1 < E.ROUNDS.length ? 'Waiting for the next tower…' : 'You finished all three towers! Waiting for the other racers…');
      if (room.role === 'host') hostCleared(0, data); else room.send('cleared', data);
      return;
    }
    match.round++;
    if (match.round >= E.ROUNDS.length) {
      DP.showResult({ win: true, title: 'Tower cleared!', text: `All three rounds solved. The team adds ${won(match.pot)} to the prize pot.`, onAgain: start });
    } else {
      startRound();
    }
  }

  function timeout() {
    if (!playing) return;
    playing = false; stopClock();
    const p = st.puzzle;
    render();
    log.add(`Time! Round ${p.round + 1} failed.`);
    const sol = p.solution || E.solve(E.counts(p.blocks.map((b) => b.ch).join('')), p.needed, p.words, []) || [];
    log.add(`One answer was: ${sol.join(', ')}.`);
    if (mode === 'net') {
      log.add('Your run is over. Waiting for the other racers…');
      const data = { race: raceId, round: p.round };
      if (room.role === 'host') hostFailed(0, data, 'ran out of time'); else room.send('failed', data);
      return;
    }
    DP.showResult({
      win: false, title: 'Prize match failed',
      html: `<p>The clock ran out in round ${p.round + 1} (${DP.esc(p.category)}).</p>
        <p>One answer was: <strong>${p.solution.map(DP.esc).join(', ')}</strong>.</p>
        <p>The team keeps ${won(match.pot)} from cleared rounds.</p>`,
      onAgain: start,
    });
  }

  document.addEventListener('keydown', (e) => {
    if (!playing || !st) return;
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (/^[a-zA-Z]$/.test(k)) {
      const ch = k.toUpperCase();
      for (let i = order.length - 1; i >= 0; i--) {
        const id = order[i];
        if (st.free[id] && st.puzzle.blocks[id].ch === ch) { E.pickBlock(st, id); render(); break; }
      }
      e.preventDefault();
    } else if (k === 'Backspace') { e.preventDefault(); act('back'); }
    else if (k === 'Enter') { e.preventDefault(); act('place'); }
    else if (k === ' ') { e.preventDefault(); act('mix'); }
  });

  // =====================================================================
  // Network play: tower race. Host is the referee; everyone solves locally.
  // =====================================================================
  function reportProgress() {
    if (mode !== 'net' || !st) return;
    const data = { race: raceId, round: st.puzzle.round, placed: st.placed.length };
    if (room.role === 'host') hostProgress(0, data); else room.send('progress', data);
  }

  /** Net: fresh local board state for a new race on this screen. */
  function resetForRace() {
    stopClock(); playing = false; busy = false; gen++; st = null;
    document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
    match = { cats: null, round: 0, pot: 0, team: ['You'].concat(DP.botNames(5)) };
    buildUI();
    log.add('Tower race: same three towers for everyone. Clear them faster than your rivals.');
  }

  function renderRace() {
    if (!ui.race) return;
    ui.race.hidden = mode !== 'net';
    if (mode !== 'net' || !rows) return;
    DP.clear(ui.race).append(h('div', { class: 'wt-race-title' }, 'Race standings'));
    rows.forEach((r) => {
      let what;
      if (r.status === 'done') what = 'Finished · ' + fmt(r.used);
      else if (r.status === 'failed') what = `Out in round ${r.round + 1} · ${r.cleared} cleared`;
      else what = `Round ${r.round + 1} · ${r.placed}/${r.needed} words`;
      ui.race.appendChild(h('div', { class: 'wt-race-row' + (r.seat === me ? ' me' : '') },
        h('span', { class: 'rank' }, '#' + r.rank),
        h('span', { class: 'name' }, r.name + (r.seat === me ? ' (you)' : '')),
        h('span', { class: 'what' }, what)));
    });
  }

  // ---------- host ----------
  function publicPuzzle(r) {
    const p = race.puzzles[r];
    // the intended solution never leaves the host
    return { round: p.round, category: p.category, emoji: p.emoji, words: p.words, needed: p.needed,
      seconds: p.seconds, prize: p.prize, blocks: p.blocks.map((b) => ({ id: b.id, ch: b.ch })) };
  }

  function standings() {
    const list = race.players.map((p, seat) => ({ seat, name: names[seat], status: p.status, round: p.round,
      placed: p.placed, needed: race.puzzles[p.round].needed, cleared: p.cleared, used: p.used }));
    list.sort((a, b) => b.cleared - a.cleared || a.used - b.used || a.seat - b.seat);
    list.forEach((r, i) => { const prev = list[i - 1]; r.rank = prev && prev.cleared === r.cleared && prev.used === r.used ? prev.rank : i + 1; });
    return list;
  }

  /** What seat i may see: names, its own seat and everyone's progress counts. No words, no puzzles, no solutions. */
  function viewFor(i) { return { race: race.id, names: names.slice(), me: i, rows: standings(), over: race.over }; }

  function pushViews() {
    rows = standings();
    renderRace();
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  function raceLog(msg) { log.add(msg); room.push('*', 'log', msg); }

  function newRace() {
    mode = 'net'; me = 0;
    seatIds = room.players.map((p) => p.id);
    names = room.players.map((p) => p.name);
    const cats = E.pickCategories();
    race = { id: (race ? race.id : 0) + 1, puzzles: cats.map((c, r) => E.generateRound(r, c)), over: false,
      players: seatIds.map(() => ({ round: 0, placed: 0, cleared: 0, used: 0, status: 'playing', deadline: 0, offlineSince: 0 })) };
    raceId = race.id;
    resetForRace();
    pushViews();
    raceLog(`Race on: ${names.join(', ')}.`);
    seatIds.forEach((id, i) => sendRound(i, 0));
  }

  function sendRound(i, r) {
    const p = race.players[i];
    p.round = r; p.placed = 0;
    p.deadline = Date.now() + (INTRO_S + race.puzzles[r].seconds + GRACE_S) * 1000;
    const puz = publicPuzzle(r);
    if (remote(i)) room.push(seatIds[i], 'round', { race: race.id, puzzle: puz });
    else beginRound(puz);
  }

  const playingSeat = (i, d) => race && !race.over && d && d.race === race.id && race.players[i] &&
    race.players[i].status === 'playing' && d.round === race.players[i].round;

  function hostProgress(i, d) {
    if (!playingSeat(i, d)) return;
    race.players[i].placed = Math.max(0, Math.min(race.puzzles[d.round].needed, d.placed | 0));
    pushViews();
  }

  function validClear(puz, words) {
    if (!Array.isArray(words) || words.length !== puz.needed) return false;
    if (new Set(words).size !== words.length) return false;
    if (!words.every((w) => typeof w === 'string' && w.length >= 3 && puz.words.includes(w))) return false;
    return E.counts(words.join('')).join() === E.counts(puz.blocks.map((b) => b.ch).join('')).join();
  }

  function hostCleared(i, d) {
    if (!playingSeat(i, d)) return;
    const p = race.players[i], puz = race.puzzles[d.round];
    if (!validClear(puz, d.words)) return;
    p.cleared++; p.placed = puz.needed;
    p.used += Math.max(0, Math.min(puz.seconds, Math.round(+d.used || 0)));
    raceLog(`${names[i]} cleared round ${d.round + 1}.`);
    if (d.round + 1 < E.ROUNDS.length) sendRound(i, d.round + 1);
    else { p.status = 'done'; raceLog(`${names[i]} finished all three towers!`); }
    pushViews();
    checkEnd();
  }

  function hostFailed(i, d, why) {
    if (!playingSeat(i, d)) return;
    race.players[i].status = 'failed';
    raceLog(`${names[i]} is out in round ${d.round + 1} (${why}).`);
    if (remote(i)) room.push(seatIds[i], 'stop', { race: race.id, round: d.round });
    else if (playing && st && st.puzzle.round === d.round) timeout(); // the host's own clock lagged the referee
    pushViews();
    checkEnd();
  }

  function checkEnd() {
    if (race.over || race.players.some((p) => p.status === 'playing')) return;
    race.over = true;
    pushViews();
    room.push('*', 'result', { race: race.id, rows });
    showNetResult(rows);
  }

  function hostWatchdog() {
    // nobody can stall the race: a seat past its clock (or gone too long) is out
    if (!race || race.over) return;
    const now = Date.now();
    race.players.forEach((p, i) => {
      if (p.status !== 'playing') return;
      if (remote(i)) {
        if (room.isOnline(seatIds[i])) p.offlineSince = 0;
        else if (!p.offlineSince) p.offlineSince = now;
      }
      if (now > p.deadline) hostFailed(i, { race: race.id, round: p.round }, 'clock ran out');
      else if (p.offlineSince && now - p.offlineSince > OFFLINE_S * 1000) hostFailed(i, { race: race.id, round: p.round }, 'disconnected');
    });
  }

  function hostNet() {
    const seat = (from) => seatIds.indexOf(from);
    room.on('progress', (from, d) => hostProgress(seat(from), d));
    room.on('cleared', (from, d) => hostCleared(seat(from), d));
    room.on('failed', (from, d) => hostFailed(seat(from), d, 'ran out of time'));
    setInterval(hostWatchdog, 1000);
    newRace();
  }

  // ---------- results (every device) ----------
  function showNetResult(list) {
    if (resultShown === raceId) return;
    resultShown = raceId;
    stopClock(); playing = false;
    if (st) render();
    const mine = list.find((r) => r.seat === me) || { rank: list.length };
    const win = mine.rank === 1;
    const table = list.map((r) => `<tr${r.seat === me ? ' style="font-weight:700"' : ''}><td>#${r.rank}</td><td>${DP.esc(r.name)}${r.seat === me ? ' (you)' : ''}</td>
      <td>${r.cleared}/3 cleared</td><td>${fmt(r.used)}</td></tr>`).join('');
    DP.showResult({
      win,
      title: win ? 'You won the race!' : `You placed #${mine.rank} of ${list.length}`,
      html: `<p>Ranked by rounds cleared, then time used on the clock.</p>
        <table class="wt-result"><tbody>${table}</tbody></table>`,
      onAgain: () => { if (room.role === 'host') newRace(); else DP.toast('Waiting for the host to start the next race…'); },
    });
  }

  // ---------- client ----------
  function netClient() {
    mode = 'net';
    DP.clear(app.main).append(h('div', { class: 'dp-card' }, h('p', { class: 'dp-muted' }, `Connected. Waiting for ${room.hostName || 'the host'} to start the race…`)));
    const fresh = (id) => { if (id !== raceId) { raceId = id; rows = null; resetForRace(); } };
    room.on('view', (v) => {
      fresh(v.race);
      names = v.names; me = v.me; rows = v.rows;
      if (st) renderStatus();
      renderRace();
      if (!st && !playing) ui.tray && DP.clear(ui.tray).append(h('span', { class: 'wt-empty' }, 'Waiting for the host…'));
    });
    room.on('round', (d) => {
      fresh(d.race);
      if (st && st.puzzle.round === d.puzzle.round) return; // replayed after a reconnect
      beginRound(d.puzzle);
    });
    room.on('stop', (d) => {
      // host ruled this seat out (its clock ran out on the host first)
      if (d.race !== raceId || !st || st.puzzle.round !== d.round || !playing) return;
      timeout();
    });
    room.on('log', (m) => { if (log) log.add(m); });
    room.on('result', (r) => { fresh(r.race); rows = r.rows; renderRace(); showNetResult(r.rows); });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-word-tower', min: 2, max: 8 });
    if (!r) return start();
    room = r;
    if (room.role === 'host') hostNet(); else netClient();
  })();
})();
