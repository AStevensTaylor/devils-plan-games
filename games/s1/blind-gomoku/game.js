(function () {
  'use strict';
  const { h } = DP;
  const E = window.BlindGomokuEngine;
  const SIZE = 9;
  const STARS = new Set([2 * SIZE + 2, 2 * SIZE + 6, 4 * SIZE + 4, 6 * SIZE + 2, 6 * SIZE + 6]);

  const RULES = `
<p><b>Goal:</b> be the first to get <b>five of your own tiles in an unbroken straight line</b>: horizontal, vertical or diagonal. The catch is that every tile on the board looks exactly the same. You have to <b>remember</b> which tiles are yours and which belong to your opponent.</p>
<h3>Setup</h3>
<ul>
<li>A 9&times;9 board (columns A&ndash;I, rows 1&ndash;9). Tiles go on the intersections.</li>
<li>Each tile is marked on one side only, and it is always placed <b>marked side down</b>. Once it is on the board, nobody can tell whose it is <span class="bg-legend"></span>.</li>
<li>Who moves first is decided at random. The first player owns the black tiles and the second player owns the white ones, but the colours stay hidden until the reveal.</li>
</ul>
<h3>Turns</h3>
<ul>
<li>Players take turns placing one tile on any empty intersection. There is no passing and no taking tiles back.</li>
<li>The most recently placed tile has a gold outline, because you both just watched it go down. Everything older has to come from memory.</li>
<li>Note-taking is not allowed. That is the whole game.</li>
</ul>
<h3>End of the game</h3>
<ul>
<li>As soon as a placed tile completes <b>five or more</b> of the same player's tiles in a row, the dealer stops the game and turns every tile face up. That player wins.</li>
<li>If the board fills up with no five-in-a-row, the game is a <b>draw</b>. Against the AI, a draw does not count as a win, just as the challenger on the show had to win outright.</li>
<li>You can <b>resign</b> at any time, which counts as a loss.</li>
</ul>
<h3>Modes</h3>
<ul>
<li><b>vs the Devil (AI):</b> the bot plays by the same rules. It watches every tile go down, but its memory fades. Over time it may <i>forget</i> whose tile is whose, or even <i>misremember</i> one of yours as its own. The bot always remembers the last two tiles placed. Easy forgets a lot, Normal sometimes, and Hard rarely.</li>
<li><b>Pass &amp; play:</b> two people share one device and take turns. Neither player can see the colours either.</li>
</ul>
<h3>Controls</h3>
<ul>
<li>Tap an empty intersection to place your tile.</li>
<li>Keyboard: the arrow keys move the cursor, and <b>Enter</b> or <b>Space</b> places a tile.</li>
</ul>
<h3>House rules</h3>
<p>The show only says the tiles were placed face-down and players had to remember which were theirs. These details were filled in for this version: the 9&times;9 board (sized for phones), the random first player, freestyle "five or more" wins that are checked automatically, the gold marker on the last tile, draws on a full board, resigning, and the bot's fading-memory model.</p>`;

  const app = DP.mount({ id: 's1-blind-gomoku', rules: RULES });

  let gen = 0;           // bumps on every (re)start so stale async bot turns abort
  let settings = { mode: 'ai', level: 'normal' };

  function start() {
    gen++;
    DP.clear(app.main);
    const pick = (mode, level) => () => { settings = { mode, level }; play(); };
    app.main.appendChild(h('div', { class: 'dp-stack bg-setup' },
      h('div', { class: 'dp-card dp-stack' },
        h('h2', { style: { margin: 0 } }, 'Blind Gomoku'),
        h('p', { class: 'dp-muted', style: { margin: 0 } },
          'Five in a row wins, but every tile is face-down. Remember which ones are yours.'),
        h('strong', null, 'Play against the Devil'),
        h('div', { class: 'dp-row' },
          h('button', { class: 'dp-btn dp-grow', onclick: pick('ai', 'easy') }, 'Easy'),
          h('button', { class: 'dp-btn primary dp-grow', onclick: pick('ai', 'normal') }, 'Normal'),
          h('button', { class: 'dp-btn dp-grow', onclick: pick('ai', 'hard') }, 'Hard')),
        h('strong', null, 'Two people, one device'),
        h('button', { class: 'dp-btn block', onclick: pick('pass') }, 'Pass & play'),
        h('button', { class: 'dp-btn ghost block', onclick: () => app.showRules() }, 'How to play'))));
  }

  function play() {
    const myGen = ++gen;
    DP.clear(app.main);
    const ai = settings.mode === 'ai';
    const s = E.newGame({ size: SIZE, first: Math.random() < 0.5 ? 0 : 1 });
    const botName = ai ? DP.botNames(1)[0] : null;
    // Seat 0 is "You" (or Player 1); seat 1 is the bot (or Player 2). Black = whichever seat moves first.
    const firstSeat = s.turn;
    const names = ai ? ['You', botName] : ['Player 1', 'Player 2'];
    const colourName = (seat) => (seat === firstSeat ? 'Black' : 'White');
    const mem = ai ? E.createMemory(settings.level) : null;
    let busy = false;
    let cursor = Math.floor(SIZE * SIZE / 2);
    let lastIdx = -1;

    // --- status bar ---
    const turnPill = h('span', { class: 'dp-pill accent' });
    const movePill = h('span', { class: 'dp-pill' });
    const modePill = h('span', { class: 'dp-pill' }, ai ? 'vs ' + botName + ' · ' + settings.level : 'Pass & play');
    const status = h('div', { class: 'dp-status' }, turnPill, movePill, modePill);
    const turnLine = h('div', { class: 'bg-turn' });

    // --- board ---
    const board = h('div', { class: 'bg-board', role: 'grid', 'aria-label': 'Board' });
    const cells = [];
    for (let i = 0; i < SIZE * SIZE; i++) {
      const b = h('button', {
        class: 'bg-cell' + (STARS.has(i) ? ' star' : ''), type: 'button', tabindex: i === cursor ? '0' : '-1',
        'aria-label': E.coord(i, SIZE) + ', empty',
        onclick: () => humanMove(i),
        onfocus: () => setCursor(i, false),
      });
      cells.push(b);
      board.appendChild(b);
    }
    board.addEventListener('keydown', (e) => {
      const [r, c] = E.rc(cursor, SIZE);
      let nr = r, nc = c;
      if (e.key === 'ArrowUp') nr--; else if (e.key === 'ArrowDown') nr++;
      else if (e.key === 'ArrowLeft') nc--; else if (e.key === 'ArrowRight') nc++;
      else return;
      e.preventDefault();
      nr = DP.clamp(nr, 0, SIZE - 1); nc = DP.clamp(nc, 0, SIZE - 1);
      setCursor(nr * SIZE + nc, true);
    });
    function setCursor(i, focus) {
      if (cells[cursor]) cells[cursor].setAttribute('tabindex', '-1');
      cursor = i;
      cells[i].setAttribute('tabindex', '0');
      if (focus) cells[i].focus();
    }

    // --- actions + log ---
    const resignBtn = h('button', { class: 'dp-btn', onclick: resign }, 'Resign');
    const newBtn = h('button', { class: 'dp-btn ghost', onclick: async () => {
      if (s.over || await DP.confirm('Quit this game?', '<p>The current game will be abandoned.</p>')) start();
    } }, 'New game');
    const actions = h('div', { class: 'dp-row', style: { justifyContent: 'center' } }, resignBtn, newBtn);
    const log = DP.log();
    app.main.appendChild(h('div', { class: 'bg-wrap' }, status, turnLine, board, actions, log.el));

    log.add(names[firstSeat] + ' moves first (black). ' + names[1 - firstSeat] + ' is white. All tiles go down face-down.');
    if (ai) log.add(botName + ' is watching closely, but even devils forget.');

    function refresh() {
      const who = names[s.turn];
      if (s.over) {
        turnPill.textContent = s.draw ? 'Draw' : names[s.winner] + (ai && s.winner === 0 ? ' win' : ' wins');
      } else {
        turnPill.textContent = (ai && s.turn === 0 ? 'Your' : who + "'s") + ' turn';
      }
      movePill.textContent = 'Tiles ' + s.history.length + '/' + SIZE * SIZE;
      if (!s.over) {
        turnLine.textContent = ai
          ? (s.turn === 0 ? 'Your move: you are ' + colourName(0) + '. Remember your tiles!' : botName + ' is thinking…')
          : who + ' (' + colourName(s.turn) + ') to move.';
      }
      for (let i = 0; i < cells.length; i++) {
        const disabled = s.over || busy || s.cells[i] !== -1 || (ai && s.turn !== 0);
        cells[i].setAttribute('aria-disabled', disabled ? 'true' : 'false');
        cells[i].classList.toggle('last', i === lastIdx && !s.over);
      }
      resignBtn.disabled = s.over || busy || (ai && s.turn !== 0);
    }

    function placeTile(i) {
      const tile = h('span', { class: 'tile fresh' });
      cells[i].appendChild(tile);
      cells[i].setAttribute('aria-label', E.coord(i, SIZE) + ', face-down tile');
      lastIdx = i;
      const res = E.play(s, i);
      if (mem) E.observe(mem, i, res.player);
      return res;
    }

    async function humanMove(i) {
      if (myGen !== gen || s.over || busy) return;
      if (ai && s.turn !== 0) return;
      if (s.cells[i] !== -1) { DP.toast('That spot is taken.'); return; }
      setCursor(i, false);
      const who = names[s.turn];
      const res = placeTile(i);
      log.add((ai ? 'You place' : who + ' places') + ' a tile at ' + E.coord(i, SIZE) + '.');
      if (await afterMove(res)) return;
      refresh();
      if (ai) await botTurn();
    }

    async function botTurn() {
      busy = true; refresh();
      await DP.sleep(650 + Math.random() * 600);
      if (myGen !== gen) return;
      E.decay(mem, s, Math.random);
      const i = E.botMove(s, mem, 1, Math.random);
      const res = placeTile(i);
      log.add(botName + ' places a tile at ' + E.coord(i, SIZE) + '.');
      busy = false;
      if (await afterMove(res)) return;
      refresh();
    }

    async function afterMove(res) {
      if (!res.win && !res.draw) return false;
      refresh();
      await reveal(res.win ? res.line : null);
      if (myGen !== gen) return true;
      if (res.draw) {
        log.add('The board is full with no five in a row. Draw.');
        DP.showResult({ win: ai ? false : undefined, title: 'Draw', text: 'The board filled up with no five-in-a-row.' + (ai ? ' A draw is not a win against the Devil.' : ''), onAgain: start });
      } else {
        const w = res.player;
        const line = res.line.map((x) => E.coord(x, SIZE)).join(' ');
        log.add(names[w] + ' completes five in a row: ' + line + '.');
        if (ai) {
          DP.showResult({ win: w === 0, title: w === 0 ? 'You win!' : botName + ' wins',
            text: w === 0 ? 'Five in a row after ' + s.history.length + ' tiles. Your memory held up.'
                          : botName + ' lined up five tiles (' + line + '). Did you lose track of yours?', onAgain: start });
        } else {
          DP.showResult({ title: names[w] + ' wins', text: names[w] + ' (' + colourName(w) + ') got five in a row: ' + line + '.', onAgain: start });
        }
      }
      return true;
    }

    async function reveal(line) {
      log.add('The dealer turns every tile face up…');
      await DP.sleep(400);
      // Owners only enter the DOM now, at the reveal.
      for (let i = 0; i < cells.length; i++) {
        if (s.cells[i] === -1) continue;
        const t = cells[i].querySelector('.tile');
        t.classList.remove('fresh');
        t.classList.add('revealed', s.cells[i] === firstSeat ? 'p0' : 'p1');
        cells[i].setAttribute('aria-label', E.coord(i, SIZE) + ', ' + names[s.cells[i]] + ' (' + colourName(s.cells[i]) + ')');
      }
      if (line) line.forEach((i) => cells[i].classList.add('win'));
      turnLine.textContent = 'Black = ' + names[firstSeat] + ', White = ' + names[1 - firstSeat] + '.';
      await DP.sleep(1400);
    }

    async function resign() {
      if (s.over || busy) return;
      const loser = s.turn;
      if (!await DP.confirm('Resign?', '<p>' + (ai ? 'You' : names[loser]) + ' will lose this game.</p>')) return;
      if (myGen !== gen || s.over) return;
      s.over = true; s.winner = 1 - loser;
      log.add((ai ? 'You resign.' : names[loser] + ' resigns.'));
      refresh();
      await reveal(null);
      if (myGen !== gen) return;
      if (ai) DP.showResult({ win: false, title: 'You resigned', text: botName + ' takes the game.', onAgain: start });
      else DP.showResult({ title: names[1 - loser] + ' wins', text: names[loser] + ' resigned.', onAgain: start });
    }

    refresh();
    if (ai && s.turn === 1) botTurn();
  }

  // ======================= Network play (host-authoritative, exactly 2 humans) =======================
  // The host runs the engine. Each device gets a view with only what a player at the table may see:
  // which intersections are occupied, the last tile placed (gold marker), whose turn it is and who
  // moved first. Tile owners and the move history never leave the host until the final reveal.
  let room = null;
  let seatIds = [null, null]; // DPNet player id per seat ('host' = this device on the host)
  let me = 0;                 // seat shown on this screen
  const remote = (i) => !!room && room.role === 'host' && seatIds[i] !== 'host';

  /** Board UI driven by a view object. Used by both host and client in net mode. */
  function netUI() {
    DP.clear(app.main);
    let v = null;
    let pending = null; // resolve fn while this screen is being asked for a move
    const youPill = h('span', { class: 'dp-pill accent' });
    const turnPill = h('span', { class: 'dp-pill' });
    const movePill = h('span', { class: 'dp-pill' });
    const status = h('div', { class: 'dp-status' }, youPill, turnPill, movePill);
    const turnLine = h('div', { class: 'bg-turn' });
    const board = h('div', { class: 'bg-board', role: 'grid', 'aria-label': 'Board' });
    const cells = [];
    let cursor = Math.floor(SIZE * SIZE / 2);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const b = h('button', {
        class: 'bg-cell' + (STARS.has(i) ? ' star' : ''), type: 'button', tabindex: i === cursor ? '0' : '-1',
        'aria-label': E.coord(i, SIZE) + ', empty',
        onclick: () => tap(i),
        onfocus: () => setCursor(i, false),
      });
      cells.push(b); board.appendChild(b);
    }
    board.addEventListener('keydown', (e) => {
      const [r, c] = E.rc(cursor, SIZE);
      let nr = r, nc = c;
      if (e.key === 'ArrowUp') nr--; else if (e.key === 'ArrowDown') nr++;
      else if (e.key === 'ArrowLeft') nc--; else if (e.key === 'ArrowRight') nc++;
      else return;
      e.preventDefault();
      setCursor(DP.clamp(nr, 0, SIZE - 1) * SIZE + DP.clamp(nc, 0, SIZE - 1), true);
    });
    function setCursor(i, focus) {
      if (cells[cursor]) cells[cursor].setAttribute('tabindex', '-1');
      cursor = i; cells[i].setAttribute('tabindex', '0');
      if (focus) cells[i].focus();
    }
    const resignBtn = h('button', { class: 'dp-btn', onclick: async () => {
      if (!pending) return;
      if (!await DP.confirm('Resign?', '<p>You will lose this game.</p>')) return;
      answer({ resign: true });
    } }, 'Resign');
    const actions = h('div', { class: 'dp-row', style: { justifyContent: 'center' } }, resignBtn);
    const log = DP.log();
    app.main.appendChild(h('div', { class: 'bg-wrap' }, status, turnLine, board, actions, log.el));
    DPNet.waiting(turnLine, 'Waiting for ' + (room.role === 'host' ? 'the game' : room.hostName) + ' to start…');
    turnLine.classList.remove('bg-turn'); // waiting line is a <p>; keep it simple until the first view
    resignBtn.disabled = true;

    function answer(a) { const r = pending; pending = null; if (r) r(a); render(); }
    function tap(i) {
      if (!pending || !v || v.over) return;
      if (v.occ[i]) { DP.toast('That spot is taken.'); return; }
      setCursor(i, false);
      answer({ idx: i });
    }

    function render() {
      if (!v) return;
      turnLine.className = 'bg-turn';
      const n = v.names, colour = (seat) => (seat === v.first ? 'Black' : 'White');
      youPill.textContent = 'You: ' + n[v.me] + ' (' + colour(v.me) + ')';
      if (v.over) {
        turnPill.textContent = v.draw ? 'Draw' : (v.winner === v.me ? 'You win' : n[v.winner] + ' wins');
        turnLine.textContent = 'Black = ' + n[v.first] + (v.first === v.me ? ' (you)' : '') +
          ', White = ' + n[1 - v.first] + (v.first !== v.me ? ' (you)' : '') + '.';
      } else {
        turnPill.textContent = v.turn === v.me ? 'Your turn' : n[v.turn] + "'s turn";
        turnLine.textContent = v.turn === v.me
          ? (pending ? 'Your move: you are ' + colour(v.me) + '. Remember your tiles!' : 'Your move…')
          : 'Waiting for ' + n[v.turn] + '…';
      }
      movePill.textContent = 'Tiles ' + v.n + '/' + SIZE * SIZE;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        let t = cell.querySelector('.tile');
        if (v.occ[i] && !t) { t = h('span', { class: 'tile fresh' }); cell.appendChild(t); }
        if (!v.occ[i] && t) { t.remove(); t = null; }
        if (t) {
          const owner = v.owners ? v.owners[i] : -1;
          const cls = owner === -1 ? '' : (owner === v.first ? 'p0' : 'p1');
          if (cls && !t.classList.contains('revealed')) { t.classList.remove('fresh'); t.classList.add('revealed', cls); }
          if (!cls) t.classList.remove('revealed', 'p0', 'p1');
          cell.setAttribute('aria-label', E.coord(i, SIZE) + ', ' + (cls ? n[owner] + ' (' + colour(owner) + ')' : 'face-down tile'));
        } else cell.setAttribute('aria-label', E.coord(i, SIZE) + ', empty');
        cell.classList.toggle('last', i === v.last && !v.over);
        cell.classList.toggle('win', !!(v.line && v.line.indexOf(i) >= 0));
        cell.setAttribute('aria-disabled', (!pending || v.over || v.occ[i]) ? 'true' : 'false');
      }
      resignBtn.disabled = !pending || v.over;
    }

    return {
      log,
      show(view) { v = view; render(); },
      /** Wait for this screen's player to tap a cell or resign. */
      wait() { return new Promise((res) => { pending = res; render(); }); },
      cancel() { pending = null; render(); },
    };
  }

  function showNetResult(r, names) {
    const why = r.resigned != null ? names[r.resigned] + ' resigned.'
      : r.draw ? 'The board filled up with no five-in-a-row.'
        : names[r.winner] + ' got five in a row (' + r.line.map((x) => E.coord(x, SIZE)).join(' ') + ').';
    const again = () => { if (room.role === 'host') netGame(); else DP.toast('Waiting for the host to start the next game…'); };
    if (r.draw) return DP.showResult({ title: 'Draw', text: why, onAgain: again });
    const won = r.winner === me;
    DP.showResult({ win: won, title: won ? 'You win!' : names[r.winner] + ' wins', text: why, onAgain: again });
  }

  /** Host: run one networked game. Seat 0 = host, seat 1 = the client. */
  function netGame() {
    const myGen = ++gen;
    const names = room.players.map((p) => p.name);
    seatIds = room.players.map((p) => p.id);
    me = 0;
    const s = E.newGame({ size: SIZE, first: Math.random() < 0.5 ? 0 : 1 });
    const first = s.turn;
    // Fallback bots (used only if a remote player drops for too long): they watch like a player would.
    const mems = [E.createMemory('normal'), E.createMemory('normal')];
    let last = -1, resigned = null;
    const ui = netUI();
    const say = (m) => { ui.log.add(m); room.push('*', 'log', m); };

    function viewFor(i) {
      const v = {
        names, me: i, first, turn: s.turn, n: s.history.length, last, over: s.over,
        occ: s.cells.map((c) => (c === -1 ? 0 : 1)), // occupied only: owners stay on the host
      };
      if (s.over) { // the dealer turns every tile face up: owners become public
        v.owners = s.cells.slice(); v.draw = s.draw; v.winner = s.winner; v.line = s.winLine;
      }
      return v;
    }
    function pushAll() {
      ui.show(viewFor(me));
      seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
    }
    const botMove = (seat) => () => { E.decay(mems[seat], s, Math.random); return { idx: E.botMove(s, mems[seat], seat, Math.random) }; };
    async function decide(seat) {
      if (remote(seat)) return room.ask(seatIds[seat], 'move', viewFor(seat), { fallback: botMove(seat) });
      return ui.wait();
    }

    say('New game: ' + names[first] + ' moves first (black), ' + names[1 - first] + ' is white. All tiles go down face-down.');
    pushAll();
    (async () => {
      while (!s.over) {
        const seat = s.turn;
        let a = await decide(seat);
        if (myGen !== gen) return;
        if (a && a.resign) {
          resigned = seat; s.over = true; s.winner = 1 - seat;
          say(names[seat] + ' resigns.');
          break;
        }
        if (!a || !(a.idx >= 0 && a.idx < s.cells.length) || s.cells[a.idx] !== -1) a = botMove(seat)();
        const res = E.play(s, a.idx);
        last = a.idx;
        mems.forEach((m) => E.observe(m, a.idx, res.player));
        say('Tile ' + s.history.length + ' goes down.');
        pushAll();
      }
      say('The dealer turns every tile face up…');
      pushAll();
      const r = { winner: s.draw ? null : s.winner, draw: s.draw, line: s.winLine, resigned };
      if (s.draw) say('The board is full with no five in a row. Draw.');
      else if (resigned == null) say(names[s.winner] + ' completes five in a row.');
      await DP.sleep(1600);
      if (myGen !== gen) return;
      room.push('*', 'result', r);
      showNetResult(r, names);
    })();
  }

  /** Client: render the host's views and answer its move asks. */
  function netClient() {
    let names = ['', ''];
    const ui = netUI();
    const apply = (v) => { names = v.names; me = v.me; ui.show(v); };
    room.on('view', apply);
    room.on('log', (m) => { if (/^New game:/.test(m)) ui.log.clear(); ui.log.add(m); });
    room.on('result', (r) => showNetResult(r, names));
    room.on('cancel', () => ui.cancel());
    room.onAsk('move', (v) => { apply(v); return ui.wait(); });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-blind-gomoku', min: 2, max: 2 });
    if (!r) return start();
    room = r;
    if (room.role === 'host') room.onPeer((e) => DP.toast(e.name + (e.type === 'leave' ? ' disconnected. A bot will move for them if they do not return.' : ' is back.')));
    if (room.role === 'host') netGame(); else netClient();
  })();
})();
