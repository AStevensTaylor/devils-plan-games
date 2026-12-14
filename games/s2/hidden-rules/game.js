(function () {
  'use strict';
  const { h } = DP;
  const E = window.HiddenRulesEngine;
  const NUM_BOTS = 5;
  const ARROW = { N: '↑', S: '↓', E: '→', W: '←', NE: '↗', NW: '↖', SE: '↘', SW: '↙' };
  const HEX = { red: '#e0303f', yellow: '#e8b64a', green: '#3fbf7f', blue: '#5aa9ff', purple: '#b47cff', white: '#f4f4f4' };
  const DARK_TEXT = { yellow: 1, white: 1, green: 1, blue: 1 };


  const RULES = `
<p><strong>Goal:</strong> be the first to move your cube onto the black centre square. The catch: ${E.NUM_HIDDEN} <em>hidden rules</em> are secretly in force from the very first move, and nobody tells you what they are. Watch what happens and work them out.</p>
<h3>Setup</h3>
<ul>
<li>6 players: you and ${NUM_BOTS} bots. Turn order is random.</li>
<li>The board is a 7×7 field of coloured, numbered squares (1–48, generally higher towards the centre), surrounded by gray start squares.</li>
<li>Every cube has six coloured faces: 🟥 red, 🟨 yellow, 🟩 green, 🟦 blue, 🟪 purple and ⬜ white. Opposite faces are red/green, yellow/blue and white/purple. All cubes start with ⬜ on top, 🟥 facing north (up) and 🟨 facing east (right).</li>
<li>In turn order, each player picks an empty gray square to start on.</li>
</ul>
<h3>Your turn (known rules)</h3>
<ul>
<li>Tumble your cube one square up, down, left or right. Tumbling rolls the cube over an edge, so the face on top changes. Highlighted squares show which colour would end up on top.</li>
<li>Two cubes can never share a square. Cubes can never go back onto gray squares.</li>
<li>You may instead <strong>pass</strong>.</li>
<li>You may <em>try</em> any move, including diagonals or occupied squares. The referee only says "allowed" or "not allowed", and a refused try costs nothing, so you can probe for hidden rules. When a bot is refused, everyone sees that too.</li>
</ul>
<h3>Hidden rules</h3>
<ul>
<li>Each game uses ${E.NUM_HIDDEN} rules drawn from a secret pool. One of them is always a <strong>Centre Key</strong> that only lets you into the centre when a particular colour is on top.</li>
<li>When a hidden rule fires, everyone sees what happened (⚡ in the log) but not why. The <em>Clue notebook</em> keeps a record.</li>
<li>At the end of each round, the next hidden rule is officially revealed, in a fixed secret order.</li>
<li>Bots are trying to work out the rules too. Some may have spotted a few before the game started.</li>
</ul>
<h3>End and scoring</h3>
<ul>
<li>The game ends as soon as someone reaches the centre, or after ${E.MAX_ROUNDS} rounds.</li>
<li>The player in the centre wins <strong>3 pieces</strong>. Everyone else is ranked by the number on their square (gray = 0), and the <strong>2 highest</strong> get <strong>1 piece</strong> each.</li>
<li><strong>You win</strong> if you finish with at least one piece.</li>
</ul>
<h3>House rules (filling gaps in the show)</h3>
<ul>
<li>The show's specific hidden rules weren't published, so this version draws them from an invented pool of 10 (about colours on top, square colours, square numbers, pushing and freezing). The Centre Key's colour is random each game.</li>
<li>Pushes, slides, bounces and shoves are not tumbles: the cube keeps its top face, and they don't set off other hidden rules. At most one bonus move per turn.</li>
<li>Frozen players skip their next turn.</li>
<li>No separate practice game. Instead, refused tries are free, and bots have a small head start.</li>
<li>Player count is reduced to 6. Accordingly, the "highest squares" payout goes to 2 players instead of 4. There are no eliminations.</li>
<li>${E.MAX_ROUNDS}-round limit: if nobody reaches the centre, nobody earns the 3 pieces.</li>
</ul>`;

  const app = DP.mount({ id: 's2-hidden-rules', rules: RULES });

  let S = null;            // engine state
  let knows = {};          // bot knowledge (secret; never rendered)
  let names = [];
  let runId = 0;
  let waiting = null;      // { resolve, bonusUsed } during the human's move
  let setupPick = null;    // { list, idx, resolve } during start selection
  let ui = {};
  let clues = [];
  const ME = 0;
  const SEATS = 1 + NUM_BOTS;
  let mode = 'local';      // 'local' | 'net'
  let room = null;         // DPNet room in net mode
  let seatIds = [];        // net host: DPNet player id per seat (null = bot)
  let me = ME;             // seat shown on this screen
  let picking = null;      // net: seat currently choosing a start square
  const isClient = () => mode === 'net' && room && room.role === 'client';
  const isNetHost = () => mode === 'net' && room && room.role === 'host';
  const remote = (pid) => isNetHost() && seatIds[pid] != null && seatIds[pid] !== 'host';
  const youSeat = (pid) => mode !== 'net' && pid === ME; // local game: seat 0 is addressed as "You"

  const sqName = (r, c) => {
    const t = E.cellType(r, c);
    if (t === 'center') return '⬛ centre';
    if (t === 'gray') return 'start';
    const cell = S.cells[r][c];
    return E.EMOJI[cell.color] + cell.num;
  };
  const nm = (pid) => S.players[pid].name;
  const alive = (id) => id === runId;

  function addClue(txt) {
    clues.push('R' + S.round + ': ' + txt);
    renderClues();
  }

  function narrateEvents(events) {
    for (const ev of events) {
      let msg = null;
      if (ev.type === 'move') msg = nm(ev.pid) + ' ' + (ev.diag ? 'slides ' : 'tumbles ') + ARROW[ev.dir] + ' to ' + sqName(ev.r, ev.c) + ' (top ' + E.EMOJI[ev.top] + ')';
      else if (ev.type === 'push') msg = '⚡ ' + nm(ev.pid) + ' pushed ' + nm(ev.other) + ' to ' + sqName(ev.r, ev.c) + '!';
      else if (ev.type === 'bounce') msg = '⚡ ' + nm(ev.pid) + '\'s cube bounced back to ' + sqName(ev.r, ev.c) + '!';
      else if (ev.type === 'slide') msg = '⚡ ' + nm(ev.pid) + ' slid on to ' + sqName(ev.r, ev.c) + '!';
      else if (ev.type === 'freeze') msg = '⚡ ' + nm(ev.other) + (youSeat(ev.other) ? ' are' : ' is') + ' frozen and will miss the next turn!';
      else if (ev.type === 'shove') msg = '⚡ ' + nm(ev.other) + ' was shoved away from the centre to ' + sqName(ev.r, ev.c) + '!';
      else if (ev.type === 'bonus') msg = '⚡ ' + nm(ev.pid) + ' gets a bonus move!';
      else if (ev.type === 'win') msg = '🏁 ' + nm(ev.pid) + ' reached the centre!';
      if (!msg) continue;
      ui.log.add(msg);
      if (ev.type === 'move' && events.some((x) => x.rule)) addClue(msg);
      else if (ev.rule) addClue(msg);
      else if (ev.type === 'win') addClue(msg);
    }
  }

  // ---------------- rendering ----------------
  function cubeEl(p) {
    const top = p.o.top;
    return h('div', {
      class: 'hr-cube' + (p.id === me ? ' me' : '') + (p.frozen ? ' frozen' : ''),
      style: { background: HEX[top], color: DARK_TEXT[top] ? '#1b1822' : '#fff' },
      'aria-label': p.name + ', top ' + top,
    }, p.id === me ? 'You' : p.name[0]);
  }

  function renderBoard() {
    const b = ui.board; DP.clear(b);
    const mine = S.players[me];
    const myTurn = !!waiting;
    for (let r = 0; r < E.SIZE; r++) {
      for (let c = 0; c < E.SIZE; c++) {
        const t = E.cellType(r, c);
        if (t === 'void') { b.appendChild(h('div', { class: 'hr-void' })); continue; }
        const occ = E.occupant(S, r, c);
        const cls = ['hr-cell', 'hr-' + t];
        const style = {};
        let label = sqName(r, c);
        const kids = [];
        if (t === 'sq') {
          const cell = S.cells[r][c];
          style.background = HEX[cell.color];
          style.color = DARK_TEXT[cell.color] ? '#1b1822' : '#fff';
          kids.push(h('span', { class: 'hr-num' }, cell.num));
        }
        if (t === 'center') kids.push(h('span', { class: 'hr-star' }, '★'));
        let onclick = null;
        if (setupPick && t === 'gray' && !occ) {
          cls.push('hr-start');
          if (setupPick.list[setupPick.idx].r === r && setupPick.list[setupPick.idx].c === c) cls.push('hr-cursor');
          onclick = () => chooseStart(r, c);
        }
        if (myTurn && mine.placed) {
          const dr = r - mine.r, dc = c - mine.c;
          if (Math.abs(dr) <= 1 && Math.abs(dc) <= 1 && (dr || dc) && t !== 'gray') {
            const dir = Object.keys(E.DIRS).find((k) => E.DIRS[k][0] === dr && E.DIRS[k][1] === dc);
            onclick = () => humanTry(dir);
            if (!dr || !dc) {
              cls.push('hr-target');
              const nt = E.tumble(mine.o, dr, dc).top;
              kids.push(h('span', { class: 'hr-preview', style: { background: HEX[nt] }, title: 'top would be ' + nt }));
              label += ', top would be ' + nt;
            } else cls.push('hr-target-d');
          }
        }
        if (occ) { kids.push(cubeEl(occ)); label += ', ' + occ.name; }
        b.appendChild(h(onclick ? 'button' : 'div', { class: cls.join(' '), style, onclick, 'aria-label': label, type: onclick ? 'button' : null }, kids));
      }
    }
  }

  function renderStatus() {
    const st = ui.status; DP.clear(st);
    const pid = E.currentPid(S);
    st.appendChild(h('span', { class: 'dp-pill' }, 'Round ' + Math.min(S.round, S.maxRounds) + '/' + S.maxRounds));
    if (mode === 'net') st.appendChild(h('span', { class: 'dp-pill accent' }, 'You: ' + nm(me)));
    const turnTxt = setupPick ? 'Pick a start' : (mode === 'net' && picking != null ? 'Placing: ' + nm(picking) : 'Turn: ' + nm(pid));
    st.appendChild(h('span', { class: 'dp-pill' + ((mode === 'net' && picking != null ? picking : pid) === me ? ' accent' : '') }, S.over ? 'Game over' : turnTxt));
    st.appendChild(h('span', { class: 'dp-pill' }, '📜 ' + S.revealed + '/' + S.hidden.length + ' revealed'));
  }

  function netEl(o) {
    const f = (col, cls) => h('div', { class: 'hr-face ' + cls, style: { background: HEX[col] }, title: col });
    return h('div', { class: 'hr-net', 'aria-label': 'Your cube: top ' + o.top + ', north ' + o.n + ', south ' + o.s + ', east ' + o.e + ', west ' + o.w },
      f(o.n, 'n'), f(o.w, 'w'), f(o.top, 'top'), f(o.e, 'e'), f(o.s, 's'));
  }

  function renderPanel() {
    const pnl = ui.panel; DP.clear(pnl);
    const mine = S.players[me];
    let prompt;
    const btns = [];
    if (setupPick) {
      prompt = 'Choose your gray start square: tap one, or use ◀ ▶ and Start here.';
      btns.push(h('button', { class: 'dp-btn', onclick: () => cycleStart(-1), 'aria-label': 'Previous start square' }, '◀'));
      btns.push(h('button', { class: 'dp-btn', onclick: () => cycleStart(1), 'aria-label': 'Next start square' }, '▶'));
      btns.push(h('button', { class: 'dp-btn primary', onclick: () => { const p = setupPick.list[setupPick.idx]; chooseStart(p.r, p.c); } }, 'Start here'));
    } else if (waiting) {
      prompt = waiting.bonusUsed ? '⚡ Bonus move! Tap a square next to your cube, or pass.' : 'Your move: tap a square next to your cube (arrow keys work too).';
      btns.push(h('button', { class: 'dp-btn', onclick: () => humanPass() }, waiting.bonusUsed ? 'Skip bonus' : 'Pass'));
    } else prompt = S.over ? 'Game over.' : (mine.frozen ? '❄ You are frozen.' : 'Waiting for ' + nm(mode === 'net' && picking != null ? picking : E.currentPid(S)) + '…');
    pnl.appendChild(h('div', { class: 'hr-panel' },
      h('div', { class: 'hr-netwrap' }, netEl(mine.o), h('div', { class: 'dp-small dp-muted' }, 'your cube')),
      h('div', { class: 'dp-stack hr-prompt' }, h('div', null, prompt), h('div', { class: 'dp-row' }, btns))));
  }

  function renderPlayers() {
    const el = ui.players; DP.clear(el);
    const cur = S.over ? -1 : E.currentPid(S);
    for (const pid of S.order) {
      const p = S.players[pid];
      const where = p.placed ? sqName(p.r, p.c) : '—';
      el.appendChild(h('div', { class: 'hr-prow' + (pid === cur && !setupPick && !(mode === 'net' && picking != null) ? ' cur' : '') + (pid === me ? ' me' : '') },
        h('span', { class: 'hr-mini', style: { background: HEX[p.o.top] } }),
        h('span', { class: 'hr-pname' }, p.name + (mode === 'net' && pid === me ? ' (you)' : '') + (p.frozen ? ' ❄' : '')),
        h('span', { class: 'dp-small' }, where)));
    }
  }

  function renderRules() {
    const el = ui.rules; DP.clear(el);
    el.appendChild(h('strong', null, 'Revealed hidden rules'));
    const rev = E.activeRules(S);
    if (!rev.length) el.appendChild(h('div', { class: 'dp-small dp-muted' }, 'None yet. One is revealed at the end of each round.'));
    rev.forEach((k, i) => el.appendChild(h('div', { class: 'hr-rule' }, h('b', null, (i + 1) + '. ' + E.RULES[k].name + ': '), h('span', { html: E.ruleText(S, k) }))));
    const left = S.hidden.length - rev.length;
    if (left) el.appendChild(h('div', { class: 'dp-small dp-muted' }, '❓ ' + left + ' still hidden'));
  }

  function renderClues() {
    if (!ui.clueBody) return;
    DP.clear(ui.clueBody);
    ui.clueSum.textContent = 'Clue notebook (' + clues.length + ')';
    if (!clues.length) ui.clueBody.appendChild(h('div', { class: 'dp-muted' }, 'Nothing strange has happened yet.'));
    clues.slice().reverse().forEach((c) => ui.clueBody.appendChild(h('div', null, c)));
  }

  function render() {
    if (!S) return;
    renderStatus(); renderBoard(); renderPanel(); renderPlayers(); renderRules();
    if (isNetHost()) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  /**
   * What seat may see: the board, every cube (cubes are physical and visible), turn order, the
   * revealed rules and the public clue notebook. Never the unrevealed rules, their order, the
   * Centre Key colour before the Key is revealed, or the bots' knowledge.
   */
  function viewFor(seat, extra) {
    const rev = S.hidden.slice(0, S.revealed);
    const v = {
      cells: S.cells.map((row) => row.map((c) => ({ type: c.type, color: c.color, num: c.num }))),
      players: S.players.map((p) => ({ id: p.id, name: p.name, human: p.id === seat, r: p.r, c: p.c, placed: p.placed, o: Object.assign({}, p.o), frozen: p.frozen })),
      hidden: rev.concat(Array(S.hidden.length - rev.length).fill(null)),
      keyColor: rev.indexOf('KEY') >= 0 ? S.keyColor : null,
      revealed: S.revealed, round: S.round, turnPos: S.turnPos, maxRounds: S.maxRounds,
      order: S.order.slice(), winner: S.winner, over: S.over,
    };
    return Object.assign({ s: v, me: seat, picking, clues: clues.slice() }, extra || {});
  }

  // ---------------- human input ----------------
  function chooseStart(r, c) {
    if (!setupPick) return;
    const sp = setupPick; setupPick = null;
    sp.resolve({ r, c });
  }
  function cycleStart(d) {
    if (!setupPick) return;
    const n = setupPick.list.length;
    setupPick.idx = (setupPick.idx + d + n) % n;
    renderBoard();
  }

  function humanTry(dir) {
    if (!waiting) return;
    const mine = S.players[me];
    const [dr, dc] = E.DIRS[dir];
    const tr = mine.r + dr, tc = mine.c + dc;
    if (isClient()) {
      // The host referees every try: the client doesn't know the hidden rules.
      const t = E.cellType(tr, tc);
      if (t === 'off' || t === 'void' || t === 'gray') { DP.toast('Cubes can\'t go onto gray squares.'); return; }
      const w = waiting; waiting = null; render();
      w.resolve({ dir });
      return;
    }
    const r = E.attempt(S, me, dir, E.realCtx(S), waiting.bonusUsed);
    if (!r.ok) {
      if (r.reason === 'gray') { DP.toast('Cubes can\'t go onto gray squares.'); return; }
      const top = dr && dc ? mine.o.top : E.tumble(mine.o, dr, dc).top;
      const msg = refusalMsg(me, dir, top);
      DP.toast('🚫 Not allowed.');
      ui.log.add(msg); addClue(msg);
      return;
    }
    S = r.state;
    narrateEvents(r.events);
    E.observe(r.events, knows, Math.random);
    const w = waiting;
    if (r.won) { waiting = null; w.resolve('won'); return; }
    if (r.bonus && !w.bonusUsed) { w.bonusUsed = true; DP.toast('⚡ Bonus move!'); render(); return; }
    waiting = null; w.resolve('moved');
  }
  function humanPass() {
    if (!waiting) return;
    const w = waiting; waiting = null;
    if (isClient()) { render(); w.resolve({ pass: true }); return; }
    ui.log.add(passMsg(me, w.bonusUsed));
    w.resolve('pass');
  }
  function refusalMsg(pid, dir, top) {
    const p = S.players[pid];
    const [dr, dc] = E.DIRS[dir];
    return '🚫 ' + (youSeat(pid) ? 'You' : p.name) + ' tried ' + ARROW[dir] + ' onto ' + sqName(p.r + dr, p.c + dc) + ' (would show ' + E.EMOJI[top] + '): not allowed.';
  }
  function passMsg(pid, bonus) {
    if (youSeat(pid)) return bonus ? 'You skip the bonus move.' : 'You pass.';
    return nm(pid) + (bonus ? ' skips the bonus move.' : ' passes.');
  }

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    const map = { ArrowUp: 'N', ArrowDown: 'S', ArrowLeft: 'W', ArrowRight: 'E', w: 'N', s: 'S', a: 'W', d: 'E' };
    if (setupPick) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { cycleStart(-1); e.preventDefault(); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { cycleStart(1); e.preventDefault(); }
      else if (e.key === 'Enter' || e.key === ' ') { const p = setupPick.list[setupPick.idx]; chooseStart(p.r, p.c); e.preventDefault(); }
      return;
    }
    if (!waiting) return;
    if (map[e.key]) { humanTry(map[e.key]); e.preventDefault(); }
    else if (e.key === 'p' || e.key === 'P') { humanPass(); e.preventDefault(); }
  });

  // ---------------- game flow ----------------
  function buildLayout() {
    DP.clear(app.main);
    ui.status = h('div', { class: 'dp-status' });
    ui.board = h('div', { class: 'hr-board', role: 'grid', 'aria-label': 'Board' });
    ui.panel = h('div');
    ui.players = h('div', { class: 'hr-players' });
    ui.rules = h('div', { class: 'dp-card hr-rules' });
    ui.clueSum = h('summary', null, 'Clue notebook (0)');
    ui.clueBody = h('div', { class: 'hr-clues dp-small' });
    const logWrap = h('div');
    ui.log = DP.log(logWrap);
    if (isNetHost()) { const add = ui.log.add; ui.log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
    app.main.appendChild(h('div', { class: 'dp-stack' },
      ui.status,
      h('div', { class: 'hr-layout' },
        h('div', { class: 'hr-boardwrap' }, ui.board),
        h('div', { class: 'dp-stack hr-side' }, ui.panel, ui.players, ui.rules,
          h('details', { class: 'dp-card hr-cluecard' }, ui.clueSum, ui.clueBody))),
      logWrap));
    renderClues();
  }

  async function start() {
    const my = ++runId;
    waiting = null; setupPick = null; clues = []; picking = null;
    if (mode === 'net') {
      room.cancelAsks();
      const humans = room.players.slice(0, SEATS);
      names = humans.map((p) => p.name).concat(DP.botNames(SEATS - humans.length));
      seatIds = humans.map((p) => p.id).concat(Array(SEATS - humans.length).fill(null));
      me = ME; // the host always sits in seat 0
    } else {
      names = ['You'].concat(DP.botNames(NUM_BOTS));
    }
    S = E.newGame({ names, humanIndex: ME });
    knows = {};
    // Remote seats get bot knowledge too, so a dropped player's fallback bot can take over.
    S.players.forEach((p) => { if (!p.human) knows[p.id] = E.newKnowledge(S, Math.random); });

    buildLayout();
    ui.log.add('Turn order: ' + S.order.map(nm).join(' → ') + '. ' + S.hidden.length + ' hidden rules are in force.');
    render();

    // Setup: choose starting squares in turn order.
    for (const pid of S.order) {
      if (!alive(my)) return;
      picking = pid;
      if (pid === ME) {
        const list = E.startSquares(S);
        const pos = await new Promise((resolve) => { setupPick = { list, idx: nearestIdx(list), resolve }; render(); });
        if (!alive(my)) return;
        E.place(S, ME, pos.r, pos.c);
        ui.log.add((youSeat(ME) ? 'You start' : nm(ME) + ' starts') + ' beside ' + startNeighbour(pos) + '.');
      } else if (remote(pid)) {
        render();
        const fb = () => E.botChooseStart(S, Math.random);
        let pos = await room.ask(seatIds[pid], 'start', viewFor(pid), { fallback: fb });
        if (!alive(my)) return;
        if (!pos || E.cellType(pos.r, pos.c) !== 'gray' || E.occupant(S, pos.r, pos.c)) pos = fb();
        E.place(S, pid, pos.r, pos.c);
        ui.log.add(nm(pid) + ' starts beside ' + startNeighbour(pos) + '.');
      } else {
        await DP.sleep(450);
        if (!alive(my)) return;
        const pos = E.botChooseStart(S, Math.random);
        E.place(S, pid, pos.r, pos.c);
        ui.log.add(nm(pid) + ' starts beside ' + startNeighbour(pos) + '.');
      }
      render();
    }
    picking = null;

    // Main loop.
    while (!S.over) {
      if (!alive(my)) return;
      const pid = E.currentPid(S);
      const p = S.players[pid];
      render();
      if (p.frozen) {
        p.frozen = false;
        ui.log.add('❄ ' + p.name + (youSeat(pid) ? ' are' : ' is') + ' frozen and skip' + (youSeat(pid) ? '' : 's') + ' this turn.');
        await DP.sleep(p.human ? 900 : 600);
      } else if (p.human) {
        await new Promise((resolve) => { waiting = { resolve, bonusUsed: false }; render(); });
      } else if (remote(pid)) {
        await remoteTurn(pid, my);
      } else {
        await botTurn(pid, my);
      }
      if (!alive(my)) return;
      if (S.over) break;
      const out = E.endTurn(S);
      render();
      if (out.revealedRule) {
        const k = out.revealedRule;
        ui.log.add('📜 Hidden rule #' + S.revealed + ' revealed: ' + E.RULES[k].name + '.');
        const title = '📜 Hidden rule #' + S.revealed + ' revealed';
        const html = '<p><strong>' + E.RULES[k].name + '</strong></p><p>' + E.ruleText(S, k) + '</p>';
        if (isNetHost()) room.push('*', 'reveal', { title, html });
        await DP.modal({ title, html, buttons: [{ label: 'Continue', value: true, primary: true }] });
        if (!alive(my)) return;
        render();
      }
    }
    render();
    if (!alive(my)) return;
    await DP.sleep(700);
    finish(my);
  }

  function nearestIdx(list) {
    let idx = 0, bd = 99;
    list.forEach((p, i) => { const d = E.dist(p.r, p.c); if (d < bd) { bd = d; idx = i; } });
    return idx;
  }

  /** A bot's whole turn, narrated step by step. */
  async function botTurn(pid, my) {
    const p = S.players[pid];
    await DP.sleep(550);
    if (!alive(my)) return;
    const res = E.botTurn(S, pid, knows[pid], Math.random);
    for (const st of res.steps) {
      if (!alive(my)) return;
      if (st.type === 'fail') {
        const msg = refusalMsg(pid, st.dir, st.top);
        ui.log.add(msg); addClue(msg);
        await DP.sleep(600);
      } else if (st.type === 'move') {
        S = st.state;
        narrateEvents(st.events);
        E.observe(st.events, knows, Math.random);
        render();
        await DP.sleep(st.events.length > 1 ? 900 : 550);
      } else if (st.type === 'pass') {
        ui.log.add(p.name + ' passes.');
        await DP.sleep(400);
      }
    }
    if (alive(my)) S = res.state;
  }

  /**
   * A remote player's turn. Each try is one ask; the host referees it with the real hidden rules.
   * Refused tries are announced to everyone and the player is asked again. If the player drops,
   * the bot finishes the turn.
   */
  async function remoteTurn(pid, my) {
    const id = seatIds[pid];
    let bonusUsed = false;
    for (let tries = 0; tries < 100; tries++) {
      const ans = await room.ask(id, 'move', viewFor(pid, { bonusUsed }), { fallback: () => ({ bot: true }) });
      if (!alive(my)) return;
      if (ans && ans.bot) {
        if (bonusUsed) { ui.log.add(passMsg(pid, true)); return; }
        return botTurn(pid, my);
      }
      if (!ans || !ans.dir || !E.DIRS[ans.dir]) { ui.log.add(passMsg(pid, bonusUsed)); return; }
      const r = E.attempt(S, pid, ans.dir, E.realCtx(S), bonusUsed);
      if (!r.ok) {
        if (r.reason === 'gray' || r.reason === 'bad') { room.push(id, 'toast', 'Cubes can\'t go onto gray squares.'); continue; }
        const p = S.players[pid];
        const [dr, dc] = E.DIRS[ans.dir];
        const top = dr && dc ? p.o.top : E.tumble(p.o, dr, dc).top;
        const msg = refusalMsg(pid, ans.dir, top);
        ui.log.add(msg); addClue(msg);
        room.push(id, 'toast', '🚫 Not allowed.');
        continue;
      }
      S = r.state;
      narrateEvents(r.events);
      E.observe(r.events, knows, Math.random);
      render();
      if (r.won) return;
      if (r.bonus && !bonusUsed) { bonusUsed = true; room.push(id, 'toast', '⚡ Bonus move!'); continue; }
      return;
    }
    ui.log.add(passMsg(pid, bonusUsed));
  }

  function startNeighbour(pos) {
    const r = DP.clamp(pos.r, 1, E.SIZE - 2), c = DP.clamp(pos.c, 1, E.SIZE - 2);
    return sqName(r, c);
  }

  /** End-of-game dialog contents from seat's point of view. */
  function resultFor(seat) {
    const rank = E.ranking(S);
    const place = rank.findIndex((e) => e.id === seat);
    const mine = rank[place];
    const win = mine.pieces > 0;
    const unrevealed = S.hidden.slice(S.revealed);
    const rows = rank.map((e, i) => '<tr><td>' + (i + 1) + '</td><td>' + DP.esc(e.name) + (mode === 'net' && e.id === seat ? ' (you)' : '') + '</td><td>' +
      (e.id === S.winner ? '⬛ centre' : (e.num > 0 ? DP.esc(sqName(S.players[e.id].r, S.players[e.id].c)) : 'gray')) + '</td><td>' + (e.pieces ? '+' + e.pieces : '0') + '</td></tr>').join('');
    const html = '<p>' + (S.winner != null ? DP.esc(nm(S.winner)) + ' reached the centre.' : 'Nobody reached the centre in ' + S.maxRounds + ' rounds.') +
      ' You earned <strong>' + mine.pieces + '</strong> piece' + (mine.pieces === 1 ? '' : 's') + '.' +
      (mode === 'net' ? ' You placed <strong>#' + (place + 1) + '</strong> of ' + rank.length + '.' : '') + '</p>' +
      '<table class="hr-table"><tr><th>#</th><th>Player</th><th>Square</th><th>Pieces</th></tr>' + rows + '</table>' +
      (unrevealed.length ? '<h3>Rules that were still hidden</h3><ul>' + unrevealed.map((k) => '<li><strong>' + E.RULES[k].name + ':</strong> ' + E.ruleText(S, k) + '</li>').join('') + '</ul>' : '');
    return { win, title: S.winner === seat ? 'You reached the centre!' : (win ? 'You earned a piece' : 'No pieces for you'), html };
  }

  function finish(my) {
    if (!alive(my)) return;
    if (isNetHost()) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'result', resultFor(i)); });
    DP.showResult(Object.assign(resultFor(me), { onAgain: mode === 'net' ? netAgain : start }));
  }

  function netAgain() {
    if (room.role === 'host') start();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------------- LAN client: render the host's views, answer its asks ----------------
  function netClient() {
    S = null;
    buildLayout();
    DPNet.waiting(ui.panel, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => { S = v.s; me = v.me; picking = v.picking; clues = v.clues || []; renderClues(); };
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (m) => ui.log.add(m));
    room.on('toast', (t) => DP.toast(t));
    room.on('reveal', (r) => { DP.modal({ title: r.title, html: r.html, buttons: [{ label: 'Continue', value: true, primary: true }] }); });
    room.on('result', (r) => DP.showResult(Object.assign({}, r, { onAgain: netAgain })));
    room.on('cancel', () => { waiting = null; setupPick = null; if (S) render(); });
    room.onAsk('start', (v) => {
      apply(v);
      const list = E.startSquares(S);
      return new Promise((resolve) => { setupPick = { list, idx: nearestIdx(list), resolve: (pos) => { resolve(pos); render(); } }; render(); });
    });
    room.onAsk('move', (v) => {
      apply(v);
      return new Promise((resolve) => { waiting = { resolve, bonusUsed: !!v.bonusUsed }; render(); });
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's2-hidden-rules', min: 2, max: SEATS });
    if (!r) return start();
    room = r; mode = 'net';
    if (room.role === 'host') start(); else netClient();
  })();
})();
