(function () {
  'use strict';
  const { h } = DP;
  const E = window.FindKeyEngine;

  const RULES = `
<p><strong>Goal:</strong> you are alone at the bottom of a secret well, and water is pouring in. A safe in the wall holds your prize. To open it, press the picture bricks that spell out a hidden phrase, one letter at a time. Finish before the water reaches the top.</p>
<h3>Setup</h3>
<ul>
  <li>The wall has 20 picture bricks (25 on Hard). Each brick shows one picture, such as 🐸 or 🔔.</li>
  <li>An inscription above the wall shows a <strong>riddle</strong> and one blank for each letter of a hidden phrase, grouped into words.</li>
  <li>The water gauge on the left starts empty. It fills steadily: <strong>3 minutes</strong> on Easy and Normal, <strong>2½ minutes</strong> on Hard.</li>
</ul>
<h3>How to play</h3>
<ol>
  <li>Work out the phrase from the riddle and the word lengths.</li>
  <li>Press the brick whose <strong>English name starts with the next letter</strong> of the phrase. For example, if the phrase begins with F, press 🐸 (Frog) or 🔥 (Fire).</li>
  <li><strong>Correct:</strong> the letter appears in its blank, and the brick's name flashes in green.</li>
  <li><strong>Wrong:</strong> the brick flashes red with its name, and the water <strong>surges</strong> by 10 seconds (8 on Easy, 15 on Hard).</li>
  <li>Bricks never run out. If a letter repeats, press the same brick again.</li>
</ol>
<h3>End</h3>
<ul>
  <li><strong>Win:</strong> enter the whole phrase, which unlocks the safe. Your score is the number of seconds of air you had left.</li>
  <li><strong>Lose:</strong> the water reaches the top first, or you give up. The phrase is then revealed.</li>
</ul>
<h3>House rules</h3>
<ul>
  <li><strong>Phrases:</strong> one of 12 escape-themed phrases is picked at random, such as FIND THE KEY. Each game gets a fresh wall.</li>
  <li><strong>Difficulty:</strong> on <em>Easy</em>, the phrase is written out and you only have to find the bricks. On <em>Normal</em> and <em>Hard</em>, you only get the riddle and the blanks, and each correct press reveals one letter.</li>
  <li><strong>Names:</strong> common alternative names count. 🐱 can be Cat or Kitten, and 🐇 can be Rabbit or Bunny. The game accepts any listed name that fits the next letter.</li>
  <li><strong>Decoys:</strong> the remaining bricks only show things whose names start with letters that are <em>not</em> in the phrase.</li>
  <li><strong>Hint (💡):</strong> highlights a correct brick for the next letter, but the water rises 10 seconds (15 on Normal, 20 on Hard).</li>
  <li>The show gave 10 minutes and one attempt. The timer here is shorter so that each game is quick. The water keeps rising while the Rules window is open.</li>
</ul>
<h3>Controls</h3>
<p>Tap or click a brick. With a keyboard, use <kbd>Tab</kbd> or the arrow keys to move between bricks and <kbd>Enter</kbd> to press. <kbd>H</kbd> asks for a hint.</p>`;

  const app = DP.mount({ id: 's2-find-the-key', rules: RULES });

  let game = null, token = 0, intervalId = null, lastT = 0, log = null, busy = false;
  const els = {};

  function stopClock() { if (intervalId) { clearInterval(intervalId); intervalId = null; } }

  function start() {
    token++; stopClock(); game = null;
    DP.clear(app.main);
    const best = DP.stats.get('s2-find-the-key');
    const pick = (d) => () => begin(d);
    app.main.appendChild(h('div', { class: 'fk-wrap dp-stack' },
      h('div', { class: 'dp-card' },
        h('h2', null, '🔑 The flooding well'),
        h('p', null, 'Spell the hidden phrase with picture bricks before the water rises. Each brick stands for the first letter of its English name.'),
        best.best ? h('p', { class: 'dp-muted dp-small' }, 'Best: ' + best.best + 's of air left') : null,
        h('div', { class: 'fk-diff' },
          h('button', { class: 'dp-btn', onclick: pick('easy') }, '🟢 Easy: phrase shown, 3 min'),
          h('button', { class: 'dp-btn primary', onclick: pick('normal') }, '🟡 Normal: riddle only, 3 min'),
          h('button', { class: 'dp-btn', onclick: pick('hard') }, '🔴 Hard: riddle only, 2½ min, 25 bricks')))));
  }

  function begin(diff) {
    token++; stopClock(); busy = false;
    const tk = token;
    const puzzle = E.newPuzzle({ difficulty: diff });
    game = E.createGame(puzzle);
    DP.clear(app.main);

    els.status = h('div', { class: 'dp-status' });
    els.note = h('div', { class: 'dp-card fk-note' });
    els.water = h('div', { class: 'fk-water' });
    els.well = h('div', { class: 'fk-well', 'aria-label': 'Water level' }, els.water, h('div', { class: 'fk-wellkey' }, '🔑'));
    els.grid = h('div', { class: 'fk-grid', role: 'group', 'aria-label': 'Picture bricks', onkeydown: onGridKey });
    els.bricks = puzzle.bricks.map((b) => h('button', {
      class: 'fk-brick', 'aria-label': 'Brick ' + (b.id + 1) + ' ' + b.emoji, dataset: { id: String(b.id) },
      onclick: () => onPress(b.id, tk),
    }, b.emoji));
    els.bricks.forEach((el) => els.grid.appendChild(el));
    els.hintBtn = h('button', { class: 'dp-btn', onclick: () => onHint(tk) }, '💡 Hint (+' + puzzle.hintCost + 's water)');
    els.quitBtn = h('button', { class: 'dp-btn ghost', onclick: () => onQuit(tk) }, 'Give up');
    const wrap = h('div', { class: 'fk-wrap dp-stack' },
      els.status, els.note,
      h('div', { class: 'fk-play' }, els.well, els.grid),
      h('div', { class: 'fk-actions' }, els.hintBtn, els.quitBtn));
    app.main.appendChild(wrap);
    log = DP.log(wrap);
    log.add('You climb down into the well. Water starts pouring in. (' + E.DIFFICULTIES[diff].label + ')');
    log.add(puzzle.showPhrase ? 'The inscription reads: "' + puzzle.phrase + '".' : 'Riddle: "' + puzzle.riddle + '"');

    renderNote(); renderStatus();
    lastT = performance.now();
    intervalId = setInterval(() => {
      if (tk !== token || !game || game.over) return;
      const now = performance.now();
      const dt = Math.min(1, (now - lastT) / 1000); // cap to avoid huge jumps when the tab was asleep
      lastT = now;
      const flooded = E.tick(game, dt);
      renderStatus();
      if (flooded) finish(tk);
    }, 200);
  }

  function renderStatus() {
    if (!game) return;
    const left = Math.ceil(E.timeLeft(game));
    const frac = E.waterFrac(game);
    DP.clear(els.status);
    els.status.appendChild(h('span', { class: 'dp-pill accent' }, E.DIFFICULTIES[game.puzzle.difficulty].label));
    els.status.appendChild(h('span', { class: 'dp-pill' + (left <= 30 ? ' bad' : '') }, '💧 ' + left + 's of air'));
    els.status.appendChild(h('span', { class: 'dp-pill' }, '🔤 ' + game.pos + '/' + game.puzzle.letters.length));
    els.status.appendChild(h('span', { class: 'dp-pill' + (game.wrong ? ' bad' : '') }, '✗ ' + game.wrong));
    els.water.style.height = (frac * 100).toFixed(1) + '%';
    els.well.classList.toggle('danger', left <= 30);
  }

  function renderNote() {
    DP.clear(els.note);
    const p = game.puzzle;
    if (!p.showPhrase) els.note.appendChild(h('p', { class: 'fk-riddle' }, '“' + p.riddle + '”'));
    const shown = E.revealed(game); // never contains unrevealed letters on Normal/Hard
    const phrase = h('div', { class: 'fk-phrase', 'aria-label': 'Phrase progress' });
    let k = 0;
    for (const word of shown.split(' ')) {
      const w = h('div', { class: 'fk-word' });
      for (const ch of word) {
        const cls = 'fk-slot' + (k < game.pos ? ' done' : '') + (k === game.pos && !game.over ? ' next' : '');
        w.appendChild(h('span', { class: cls }, ch === '_' ? '' : ch));
        k++;
      }
      phrase.appendChild(w);
    }
    els.note.appendChild(phrase);
  }

  function flash(el, cls, label, ms) {
    el.classList.remove('ok', 'bad');
    const old = el.querySelector('.fk-tag'); if (old) old.remove();
    el.classList.add(cls);
    const tag = h('span', { class: 'fk-tag' }, label);
    el.appendChild(tag);
    setTimeout(() => { el.classList.remove(cls); tag.remove(); }, ms);
  }

  function onPress(id, tk) {
    if (tk !== token || !game || game.over || busy) return;
    const el = els.bricks[id];
    const b = game.puzzle.bricks[id];
    els.bricks.forEach((x) => x.classList.remove('hint'));
    const r = E.press(game, id);
    if (r.ignored) return;
    if (r.ok) {
      flash(el, 'ok', r.name, 900);
      log.add('✓ ' + b.emoji + ' ' + r.name.toUpperCase() + ' gives ' + r.letter + '.');
    } else {
      flash(el, 'bad', r.name, 900);
      log.add('✗ ' + b.emoji + ' ' + r.name.toUpperCase() + ' is wrong. The water surges +' + game.puzzle.penalty + 's.');
      DP.toast('Wrong brick: the water surges!', 1400);
    }
    renderNote(); renderStatus();
    if (game.over) finish(tk);
  }

  function onHint(tk) {
    if (tk !== token || !game || game.over || busy) return;
    const r = E.hint(game);
    log.add('💡 You study the wall (+' + game.puzzle.hintCost + 's water). A brick for the next letter glows.');
    renderStatus();
    if (r.flooded) { finish(tk); return; }
    els.bricks.forEach((x) => x.classList.remove('hint'));
    if (r.brickId != null) { els.bricks[r.brickId].classList.add('hint'); els.bricks[r.brickId].focus(); }
  }

  async function onQuit(tk) {
    if (tk !== token || !game || game.over || busy) return;
    busy = true;
    const ok = await DP.confirm('Give up?', '<p>You will climb out without the key. This counts as a loss.</p>');
    busy = false;
    if (tk !== token || !game || game.over) return;
    if (ok) { game.over = true; game.won = false; game.gaveUp = true; finish(tk); }
  }

  function onGridKey(e) {
    const idx = els.bricks.indexOf(document.activeElement);
    if (idx < 0) return;
    const cols = 5, n = els.bricks.length;
    let to = null;
    if (e.key === 'ArrowRight') to = Math.min(n - 1, idx + 1);
    else if (e.key === 'ArrowLeft') to = Math.max(0, idx - 1);
    else if (e.key === 'ArrowDown') to = idx + cols < n ? idx + cols : idx;
    else if (e.key === 'ArrowUp') to = idx - cols >= 0 ? idx - cols : idx;
    if (to != null) { e.preventDefault(); els.bricks[to].focus(); }
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'h' && e.key !== 'H') return;
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.dp-modal-backdrop')) return;
    if (game && !game.over) onHint(token);
  });

  async function finish(tk) {
    if (tk !== token) return;
    stopClock();
    els.bricks.forEach((b) => { b.disabled = true; });
    els.hintBtn.disabled = true; els.quitBtn.disabled = true;
    renderNote(); renderStatus();
    const p = game.puzzle;
    if (game.won) {
      const sc = E.score(game);
      log.add('🔓 "' + p.phrase + '" — the safe clicks open with ' + sc + 's of air to spare!');
      await DP.sleep(900);
      if (tk !== token) return;
      const prev = DP.stats.get('s2-find-the-key').best || 0;
      const text = 'You spelled "' + p.phrase + '" and opened the safe with ' + sc + 's of air left (' +
        game.wrong + ' wrong press' + (game.wrong === 1 ? '' : 'es') + ', ' + game.hints + ' hint' + (game.hints === 1 ? '' : 's') + ').' +
        (sc > prev ? ' New best!' : '');
      DP.showResult({ win: true, title: 'Safe opened! 🔑', text, onAgain: start });
      if (sc > prev) saveBest(sc); // showResult has already recorded the win synchronously
    } else {
      log.add(game.gaveUp ? '🏳️ You climb out empty-handed.' : '🌊 The well floods. The key is lost beneath the water.');
      log.add('The phrase was "' + p.phrase + '".');
      await DP.sleep(900);
      if (tk !== token) return;
      DP.showResult({ win: false, title: game.gaveUp ? 'You gave up' : 'The well flooded', text: 'The hidden phrase was "' + p.phrase + '". You entered ' + game.pos + ' of ' + p.letters.length + ' letters.', onAgain: start });
    }
  }

  // Store best score alongside the stats record without counting an extra game.
  function saveBest(sc) {
    try {
      const KEY = 'dp-games:v1';
      const all = JSON.parse(localStorage.getItem(KEY) || '{}');
      const s = all['s2-find-the-key'] || { played: 0, wins: 0 };
      if (!s.best || sc > s.best) { s.best = sc; all['s2-find-the-key'] = s; localStorage.setItem(KEY, JSON.stringify(all)); }
    } catch (e) { /* storage unavailable */ }
  }

  // ---------- Network race (LAN / online) ----------
  // Host-authoritative: the host keeps one engine game per seat (same wall, same phrase, same clock).
  // Clients only ever see their own redacted view and send presses with room.send; the host referees.
  let room = null;      // DPNet room, or null in local play
  let net = null;       // host: { no, puzzle, names, seatIds, games, done, finishOrder }
  let netNo = 0;        // host: game counter (stale client messages are ignored)
  let nv = null;        // the view currently shown on this screen (host seat 0 or a client seat)
  let nels = null;      // DOM built for nv.no
  let netFxSeen = 0, netResultShown = 0;

  const seatOf = (id) => (net ? net.seatIds.indexOf(id) : -1);

  // Host: settings screen. Clients see "Waiting for host…" until the first game view arrives.
  function netMenu() {
    token++; stopClock(); game = null; net = null; nv = null; nels = null;
    DP.clear(app.main);
    const names = room.players.map((p) => p.name);
    room.push('*', 'view', { phase: 'lobby', names });
    app.main.appendChild(h('div', { class: 'fk-wrap dp-stack' },
      h('div', { class: 'dp-card' },
        h('h2', null, '🔑 Race in the flooding well'),
        h('p', null, 'Everyone gets the same wall and the same hidden phrase, and the water rises at the same speed for all. Whoever opens the safe with the most air left wins.'),
        h('p', { class: 'dp-muted dp-small' }, 'Players: ' + names.join(', ')),
        h('div', { class: 'fk-diff' },
          h('button', { class: 'dp-btn', onclick: () => netBegin('easy') }, '🟢 Easy: phrase shown, 3 min'),
          h('button', { class: 'dp-btn primary', onclick: () => netBegin('normal') }, '🟡 Normal: riddle only, 3 min'),
          h('button', { class: 'dp-btn', onclick: () => netBegin('hard') }, '🔴 Hard: riddle only, 2½ min, 25 bricks')))));
  }

  function netBegin(diff) {
    token++; stopClock();
    const tk = token;
    const puzzle = E.newPuzzle({ difficulty: diff });
    const names = room.players.map((p) => p.name);
    net = {
      no: ++netNo, puzzle, names, seatIds: room.players.map((p) => p.id), done: false, finishOrder: [],
      games: names.map(() => Object.assign(E.createGame(puzzle), { fx: null, fxn: 0, hintBrick: null })),
    };
    netSync();
    netLog('*', 'The race begins. Everyone climbs down into the same well. (' + E.DIFFICULTIES[diff].label + ')');
    netLog('*', puzzle.showPhrase ? 'The inscription reads: "' + puzzle.phrase + '".' : 'Riddle: "' + puzzle.riddle + '"');
    lastT = performance.now();
    let ticks = 0;
    intervalId = setInterval(() => {
      if (tk !== token || !net || net.done) return;
      const now = performance.now();
      const dt = Math.min(1, (now - lastT) / 1000);
      lastT = now;
      net.games.forEach((g, i) => { if (E.tick(g, dt)) netEnded(i); });
      ticks++;
      if (!netCheckDone()) {
        if (ticks % 5 === 0) netSync(); else netShowLocal();
      }
    }, 200);
  }

  // Host: log line to one seat (index) or to everyone ('*').
  function netLog(to, msg) {
    if (to === '*') { if (log) log.add(msg); room.push('*', 'log', msg); return; }
    if (to === 0) { if (log) log.add(msg); return; }
    room.push(net.seatIds[to], 'log', msg);
  }

  function standings() {
    const rows = net.games.map((g, i) => ({
      seat: i, name: net.names[i], pos: g.pos, total: g.puzzle.letters.length, wrong: g.wrong,
      over: g.over, won: g.won, gaveUp: !!g.gaveUp, score: E.score(g),
      fin: net.finishOrder.indexOf(i),
    }));
    const key = (r) => [r.won ? 1 : 0, r.score, r.pos, -r.wrong];
    const cmp = (a, b) => { const ka = key(a), kb = key(b); for (let k = 0; k < ka.length; k++) if (ka[k] !== kb[k]) return kb[k] - ka[k]; return 0; };
    const sorted = rows.slice().sort((a, b) => cmp(a, b) || (a.won && b.won ? a.fin - b.fin : 0));
    sorted.forEach((r, k) => { r.rank = k > 0 && cmp(r, sorted[k - 1]) === 0 && !(r.won && sorted[k - 1].won) ? sorted[k - 1].rank : k + 1; });
    return sorted;
  }

  // The redacted snapshot one seat may see: own progress only (the phrase stays hidden on Normal/Hard),
  // brick pictures without names, and everyone's public race progress (letter counts, never letters).
  function viewFor(i) {
    const g = net.games[i], p = net.puzzle;
    const board = standings();
    const mine = board.find((r) => r.seat === i);
    return {
      phase: 'play', no: net.no, me: i, names: net.names.slice(),
      difficulty: p.difficulty, showPhrase: p.showPhrase, riddle: p.showPhrase ? '' : p.riddle,
      revealed: net.done ? p.phrase : E.revealed(g), pos: g.pos, total: p.letters.length,
      bricks: p.bricks.map((b) => ({ id: b.id, emoji: b.emoji })),
      hintCost: p.hintCost, penalty: p.penalty,
      left: Math.ceil(E.timeLeft(g)), frac: E.waterFrac(g), wrong: g.wrong, hints: g.hints,
      over: g.over, won: g.won, gaveUp: !!g.gaveUp, hint: g.over ? null : g.hintBrick, fx: g.fx,
      board: board.map((r) => ({ seat: r.seat, name: r.name, pos: r.pos, total: r.total, wrong: r.wrong, over: r.over, won: r.won, gaveUp: r.gaveUp, score: r.score, rank: r.rank })),
      done: net.done,
      result: net.done ? { rank: mine.rank, of: board.length, phrase: p.phrase } : null,
    };
  }

  function netSync() {
    if (!net) return;
    net.seatIds.forEach((id, i) => { if (i > 0) room.push(id, 'view', viewFor(i)); });
    netShowLocal();
  }
  function netShowLocal() { if (net) netRender(viewFor(0)); }

  function netEnded(i) {
    const g = net.games[i];
    if (g.won) net.finishOrder.push(i);
    const who = net.names[i];
    if (g.won) netLog('*', '🔓 ' + who + ' opened the safe with ' + E.score(g) + 's of air left!');
    else if (g.gaveUp) netLog('*', '🏳️ ' + who + ' climbed out empty-handed.');
    else netLog('*', '🌊 ' + who + '’s well flooded.');
  }

  function netCheckDone() {
    if (!net || net.done || !net.games.every((g) => g.over)) return false;
    net.done = true;
    stopClock();
    const top = standings()[0];
    netLog('*', 'The race is over. The phrase was "' + net.puzzle.phrase + '".' + (top.won ? ' ' + top.name + ' wins.' : ' Nobody opened the safe.'));
    netSync();
    return true;
  }

  // Host: apply one seat's action. a = { type: 'press'|'hint'|'quit', id }
  function hostAct(i, a) {
    if (!net || net.done || !a) return;
    const g = net.games[i];
    if (!g || g.over) return;
    if (a.type === 'press') {
      const id = Number(a.id);
      const b = net.puzzle.bricks[id];
      if (!b) return;
      g.hintBrick = null;
      const r = E.press(g, id);
      if (r.ignored) return;
      g.fx = { n: ++g.fxn, id, ok: r.ok, name: r.name };
      if (r.ok) netLog(i, '✓ ' + b.emoji + ' ' + r.name.toUpperCase() + ' gives ' + r.letter + '.');
      else netLog(i, '✗ ' + b.emoji + ' ' + r.name.toUpperCase() + ' is wrong. The water surges +' + net.puzzle.penalty + 's.');
      if (g.over) netEnded(i);
    } else if (a.type === 'hint') {
      const r = E.hint(g);
      g.hintBrick = r && r.brickId != null ? r.brickId : null;
      netLog(i, '💡 You study the wall (+' + net.puzzle.hintCost + 's water). A brick for the next letter glows.');
      if (g.over) netEnded(i);
    } else if (a.type === 'quit') {
      g.over = true; g.won = false; g.gaveUp = true;
      netEnded(i);
    } else return;
    if (!netCheckDone()) netSync();
  }

  // This screen's action: host applies it directly, a client sends it to the host.
  function netAct(a) {
    if (!nv || nv.phase !== 'play' || nv.over || nv.done) return;
    if (room.role === 'host') hostAct(0, a);
    else room.send('act', Object.assign({ no: nv.no }, a));
  }

  async function netQuit() {
    if (!nv || nv.over || nv.done) return;
    const no = nv.no;
    const ok = await DP.confirm('Give up?', '<p>You will climb out without the key. The others keep racing.</p>');
    if (ok && nv && nv.no === no) netAct({ type: 'quit' });
  }

  function netWaiting(text) {
    nv = null; nels = null; log = null;
    DP.clear(app.main);
    const box = h('div', { class: 'dp-card' });
    app.main.appendChild(h('div', { class: 'fk-wrap dp-stack' }, box));
    DPNet.waiting(box, text);
  }

  // Render a view (host's own seat or a client's seat).
  function netRender(v) {
    if (!v) return;
    if (v.phase === 'lobby') {
      if (room.role !== 'host') netWaiting('Connected as ' + (room.me ? room.me.name : 'you') + '. Waiting for ' + room.hostName + ' to choose a difficulty…');
      return;
    }
    if (!nels || nels.no !== v.no) netBuild(v);
    nv = v;
    // status
    DP.clear(nels.status);
    nels.status.appendChild(h('span', { class: 'dp-pill accent' }, 'You: ' + v.names[v.me]));
    nels.status.appendChild(h('span', { class: 'dp-pill' }, E.DIFFICULTIES[v.difficulty].label));
    nels.status.appendChild(h('span', { class: 'dp-pill' + (v.left <= 30 && !v.over ? ' bad' : '') }, '💧 ' + v.left + 's of air'));
    nels.status.appendChild(h('span', { class: 'dp-pill' }, '🔤 ' + v.pos + '/' + v.total));
    nels.status.appendChild(h('span', { class: 'dp-pill' + (v.wrong ? ' bad' : '') }, '✗ ' + v.wrong));
    nels.water.style.height = (v.frac * 100).toFixed(1) + '%';
    nels.well.classList.toggle('danger', v.left <= 30);
    // phrase
    DP.clear(nels.note);
    if (v.riddle) nels.note.appendChild(h('p', { class: 'fk-riddle' }, '“' + v.riddle + '”'));
    const phrase = h('div', { class: 'fk-phrase', 'aria-label': 'Phrase progress' });
    let k = 0;
    for (const word of v.revealed.split(' ')) {
      const w = h('div', { class: 'fk-word' });
      for (const ch of word) {
        const cls = 'fk-slot' + (k < v.pos ? ' done' : '') + (k === v.pos && !v.over ? ' next' : '');
        w.appendChild(h('span', { class: cls }, ch === '_' ? '' : ch));
        k++;
      }
      phrase.appendChild(w);
    }
    nels.note.appendChild(phrase);
    if (v.over && !v.done) nels.note.appendChild(h('p', { class: 'dp-muted dp-small' }, v.won ? 'Safe opened! Waiting for the others to finish…' : 'You are out. Waiting for the others to finish…'));
    // bricks
    const lock = v.over || v.done;
    nels.bricks.forEach((el, i) => { el.disabled = lock; el.classList.toggle('hint', v.hint === i); });
    nels.hintBtn.disabled = lock; nels.quitBtn.disabled = lock;
    if (v.fx && v.fx.n > netFxSeen) {
      netFxSeen = v.fx.n;
      const el = nels.bricks[v.fx.id];
      if (el) flash(el, v.fx.ok ? 'ok' : 'bad', v.fx.name, 900);
      if (!v.fx.ok) DP.toast('Wrong brick: the water surges!', 1400);
    }
    // race standings
    DP.clear(nels.board);
    nels.board.appendChild(h('h3', { class: 'fk-board-title' }, 'Race'));
    for (const r of v.board) {
      const state = r.won ? '🔓 ' + r.score + 's left' : r.gaveUp ? '🏳️ gave up' : r.over ? '🌊 flooded' : '🔤 ' + r.pos + '/' + r.total;
      nels.board.appendChild(h('div', { class: 'fk-row' + (r.seat === v.me ? ' me' : '') },
        h('span', { class: 'fk-rank' }, '#' + r.rank),
        h('span', { class: 'fk-name' }, r.name + (r.seat === v.me ? ' (you)' : '')),
        h('span', { class: 'fk-state' }, state)));
    }
    if (v.result && netResultShown !== v.no) {
      netResultShown = v.no;
      showNetResult(v);
    }
  }

  function netBuild(v) {
    DP.clear(app.main);
    // a result dialog left open from the previous race: close it, the next race has started
    document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
    netFxSeen = v.fx ? v.fx.n : 0;
    const e = { no: v.no };
    e.status = h('div', { class: 'dp-status' });
    e.note = h('div', { class: 'dp-card fk-note' });
    e.water = h('div', { class: 'fk-water' });
    e.well = h('div', { class: 'fk-well', 'aria-label': 'Water level' }, e.water, h('div', { class: 'fk-wellkey' }, '🔑'));
    e.grid = h('div', { class: 'fk-grid', role: 'group', 'aria-label': 'Picture bricks', onkeydown: (ev) => gridKey(ev, e.bricks) });
    e.bricks = v.bricks.map((b) => h('button', {
      class: 'fk-brick', 'aria-label': 'Brick ' + (b.id + 1) + ' ' + b.emoji, dataset: { id: String(b.id) },
      onclick: () => netAct({ type: 'press', id: b.id }),
    }, b.emoji));
    e.bricks.forEach((el) => e.grid.appendChild(el));
    e.hintBtn = h('button', { class: 'dp-btn', onclick: () => netAct({ type: 'hint' }) }, '💡 Hint (+' + v.hintCost + 's water)');
    e.quitBtn = h('button', { class: 'dp-btn ghost', onclick: netQuit }, 'Give up');
    e.board = h('div', { class: 'dp-card fk-board' });
    const wrap = h('div', { class: 'fk-wrap dp-stack' },
      e.status, e.note,
      h('div', { class: 'fk-play' }, e.well, e.grid),
      h('div', { class: 'fk-actions' }, e.hintBtn, e.quitBtn),
      e.board);
    app.main.appendChild(wrap);
    log = DP.log(wrap);
    nels = e;
  }

  function gridKey(e, bricks) {
    const idx = bricks.indexOf(document.activeElement);
    if (idx < 0) return;
    const cols = 5, n = bricks.length;
    let to = null;
    if (e.key === 'ArrowRight') to = Math.min(n - 1, idx + 1);
    else if (e.key === 'ArrowLeft') to = Math.max(0, idx - 1);
    else if (e.key === 'ArrowDown') to = idx + cols < n ? idx + cols : idx;
    else if (e.key === 'ArrowUp') to = idx - cols >= 0 ? idx - cols : idx;
    if (to != null) { e.preventDefault(); bricks[to].focus(); }
  }

  function showNetResult(v) {
    const r = v.result;
    const win = r.rank === 1 && v.won;
    const title = win ? 'You won the race! 🔑' : v.won ? 'Safe opened: rank ' + r.rank + ' of ' + r.of : v.gaveUp ? 'You gave up' : 'The well flooded';
    const table = v.board.map((x) => x.rank + '. ' + x.name + (x.seat === v.me ? ' (you)' : '') + ': ' +
      (x.won ? x.score + 's of air left' : x.gaveUp ? 'gave up at ' + x.pos + '/' + x.total : 'flooded at ' + x.pos + '/' + x.total)).join('\n');
    const lead = win ? 'You opened the safe with the most air left.' : 'You finished rank ' + r.rank + ' of ' + r.of + '.';
    const html = '<p>' + DP.esc(lead + ' The hidden phrase was "' + r.phrase + '".') + '</p>' +
      '<p style="white-space:pre-line">' + DP.esc(table) + '</p>';
    setTimeout(() => DP.showResult({ win, title, html, onAgain: netAgain }), 700);
  }

  function netAgain() {
    if (room.role === 'host') netMenu();
    else DP.toast('Waiting for ' + room.hostName + ' to start the next race…');
  }

  function netClient() {
    netWaiting('Connected as ' + (room.me ? room.me.name : 'you') + '. Waiting for ' + room.hostName + ' to start…');
    room.on('view', (v) => netRender(v));
    room.on('log', (m) => { if (log) log.add(m); });
  }

  document.addEventListener('keydown', (e) => {
    if (!room || (e.key !== 'h' && e.key !== 'H')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.dp-modal-backdrop')) return;
    netAct({ type: 'hint' });
  });

  (async () => {
    const r = await DPNet.setup({ id: 's2-find-the-key', min: 2, max: 8 });
    if (!r) return start();
    room = r;
    if (room.role === 'host') {
      room.on('act', (fromId, a) => {
        const i = seatOf(fromId);
        if (i > 0 && net && a && a.no === net.no) hostAct(i, a);
      });
      netMenu();
    } else netClient();
  })();
})();
