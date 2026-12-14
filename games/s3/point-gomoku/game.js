(function () {
  'use strict';
  const { h } = DP;
  const E = window.PointGomokuEngine;

  const RULES = `
<p><strong>Goal:</strong> be the first to make a line of <strong>exactly five</strong> stones of your colour in a row: across, down or diagonally. Six or more in a row does <em>not</em> count.</p>
<h3>Setup</h3>
<ul>
<li>Two players: <span class="pg-dot p0"></span> Black and <span class="pg-dot p1"></span> White, on an empty 9×9 board. Against the AI you are always Black.</li>
<li>A coin flip decides who is the first <strong>selector</strong>. After that the role alternates every round.</li>
</ul>
<h3>Each round</h3>
<ol>
<li><strong>Points.</strong> Each player gets <strong>10 points</strong>, plus <strong>half (rounded down) of the points they saved last round</strong>. Both totals are public.</li>
<li><strong>Select.</strong> The selector picks a line of <strong>three neighbouring spots in a row</strong> (across, down or diagonal). All three must be empty.</li>
<li><strong>Bid.</strong> Both players secretly split some or all of their points among the three spots. You may bid 0 on a spot.</li>
<li><strong>Reveal.</strong> On each spot, the higher bid places that player's stone. <strong>A tie, including 0–0, goes to the non-selector.</strong></li>
<li><strong>Save.</strong> Points you did not bid are saved. Half of them, rounded down, is added to next round's 10. Points you bid are spent whether you win the spot or not. Nothing else carries over.</li>
</ol>
<h3>End of the game</h3>
<ul>
<li>After the stones are placed, a player with exactly five in a row wins at once.</li>
<li>If both players complete a five in the same round, the <strong>non-selector</strong> wins.</li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li>The board is 9×9 so a game fits on a phone. That gives about 20–27 rounds.</li>
<li>Late in the game there may be no line of three empty spots left. The selector may then pick any line of three that still has at least one empty spot, and bids go only on the empty spots.</li>
<li>If the board fills with no five, whoever has <strong>more stones</strong> wins. There are 81 spots, so this can't tie.</li>
<li>The saving rule means the most you can ever have in a round is 20 points.</li>
</ul>
<h3>Controls</h3>
<p><strong>Choosing a line:</strong> tap a spot at one end of the line. Dots show where the line can end. Tap a dot, then <em>Confirm line</em>. Tap the first spot again to start over.</p>
<p><strong>Bidding:</strong> use −/+ on each spot, then <em>Lock bids</em>.</p>
<p><strong>Keyboard:</strong> Tab into the board, use the arrow keys to move, and press Enter or Space to tap.</p>
<p><strong>Pass &amp; play:</strong> two people share one device. Before each secret bid, a cover screen asks you to hand the device over.</p>`;

  const app = DP.mount({ id: 's3-point-gomoku', rules: RULES });

  let gen = 0, st = null, mode = 'ai', names = ['You', 'Bot'], log = null;
  let ui = {}, cellBtns = [];
  let view = { anchor: null, line: null, targets: [], win: null, fresh: [], selecting: false };
  let onLineChange = null;
  // LAN play: host = seat 0 (Black), the joined player = seat 1 (White).
  let room = null, seatIds = [null, null], me = 0;
  let ph = { k: 'idle' };          // public phase info mirrored to clients
  let asking = null;               // client: kind of the ask being answered
  const isNetHost = () => mode === 'net' && room && room.role === 'host';
  const remote = (p) => isNetHost() && seatIds[p] !== 'host';

  const isHuman = (p) => mode === 'pp' || p === 0;
  const youTag = (p) => (mode === 'net' && p === me ? ' (you)' : '');
  const dot = (p) => h('span', { class: 'pg-dot p' + p, 'aria-hidden': 'true' });
  const cn = (i) => E.cellName(st, i);
  const lineName = (l) => cn(l[0]) + '–' + cn(l[2]);
  const fill = (el, ...kids) => { DP.clear(el); kids.flat().forEach((k) => { if (k != null && k !== false) el.appendChild(k); }); return el; };

  // ---------- Start screen ----------
  function start() {
    gen++;
    DP.clear(app.main);
    const pickMode = (m) => { mode = m; newGame(); };
    app.main.appendChild(h('div', { class: 'dp-card dp-stack' },
      h('h2', null, 'Point Gomoku'),
      h('p', { class: 'dp-muted' }, 'Bid for stones in a gomoku race. Each round three spots go up for auction. Make exactly five in a row to win.'),
      h('div', { class: 'pg-actions' },
        h('button', { class: 'dp-btn primary', onclick: () => pickMode('ai') }, 'Play vs AI'),
        h('button', { class: 'dp-btn', onclick: () => pickMode('pp') }, 'Pass & play (2 players)'))));
  }

  function newGame() {
    const my = ++gen;
    st = E.createGame({});
    if (mode === 'net') {
      room.cancelAsks();
      names = room.players.map((p) => p.name); seatIds = room.players.map((p) => p.id); me = 0;
      if (names[0] === names[1]) names = [names[0] + ' (Black)', names[1] + ' (White)'];
    } else names = mode === 'ai' ? ['You', DP.botNames(1)[0]] : ['Black', 'White'];
    view = { anchor: null, line: null, targets: [], win: null, fresh: [], selecting: false };
    ph = { k: 'idle' };
    buildLayout();
    log.add(`${names[st.selector]} won the coin flip and selects first.`);
    renderAll();
    loop(my);
  }

  function buildLayout() {
    DP.clear(app.main);
    ui.status = h('div', { class: 'dp-status' });
    ui.board = h('div', { class: 'pg-board', role: 'grid', 'aria-label': 'Board' });
    cellBtns = [];
    const n = st ? st.size : E.SIZE;
    for (let i = 0; i < n * n; i++) {
      const b = h('button', { class: 'pg-cell', type: 'button', tabindex: i === 40 ? '0' : '-1', onclick: () => onCell(i) });
      b.addEventListener('keydown', (e) => onCellKey(e, i));
      cellBtns.push(b); ui.board.appendChild(b);
    }
    ui.panel = h('div', { class: 'dp-card pg-panel' });
    const wrap = h('div', { class: 'pg-wrap' }, ui.status, h('div', { class: 'pg-boardwrap' }, ui.board), ui.panel);
    app.main.appendChild(wrap);
    log = DP.log(wrap);
    if (isNetHost()) { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  // ---------- Rendering ----------
  function renderStatus() {
    const pills = [h('span', { class: 'dp-pill accent' }, 'Round ' + st.round)];
    for (const p of [0, 1]) {
      pills.push(h('span', { class: 'dp-pill' + (st.selector === p ? ' good' : '') }, dot(p), ' ', names[p], ': ', String(E.budget(st, p)), ' pts', st.selector === p ? ' · selects' : '', youTag(p)));
    }
    fill(ui.status, pills);
  }
  function renderBoard() {
    const inLine = new Set(view.line || []);
    const targets = new Set(view.targets);
    const win = new Set(view.win || []);
    const fresh = new Set(view.fresh);
    for (let i = 0; i < cellBtns.length; i++) {
      const b = cellBtns[i], v = st.board[i];
      let cls = 'pg-cell';
      if (inLine.has(i)) cls += ' line';
      else if (i === view.anchor) cls += ' anchor';
      if (targets.has(i) && !inLine.has(i)) cls += ' target';
      if (win.has(i)) cls += ' win';
      if (!view.selecting) cls += ' disabled';
      b.className = cls;
      const label = cn(i) + (v === -1 ? ' empty' : v === 0 ? ' Black' : ' White') + (targets.has(i) ? ', line end' : '');
      b.setAttribute('aria-label', label);
      fill(b, (i % st.size === 0 || i < st.size) ? h('span', { class: 'pg-coord' }, i < st.size && i % st.size === 0 ? 'A1' : i < st.size ? String.fromCharCode(65 + i) : String(Math.floor(i / st.size) + 1)) : null,
        v === -1 ? null : h('span', { class: 'pg-stone p' + v + (fresh.has(i) ? ' new' : '') }));
    }
  }
  function renderAll() { renderStatus(); renderBoard(); pushViews(); }

  // ---------- LAN: views ----------
  /** What seat p may see: the public board, budgets and phase. Pending bids are never part of st or ph. */
  function viewFor(p) {
    const s = { size: st.size, board: st.board.slice(), saved: st.saved.slice(), round: st.round, selector: st.selector, winner: st.winner, endReason: st.endReason };
    return JSON.parse(JSON.stringify({ s, names, me: p, ph }));
  }
  function pushViews() {
    if (!isNetHost()) return;
    [0, 1].forEach((p) => { if (remote(p)) room.push(seatIds[p], 'view', viewFor(p)); });
  }
  function setPh(o) { ph = o; pushViews(); }

  function resultsPanel(rec, extra) {
    const rows = rec.line.map((i, k) => {
      const o = rec.owners[k];
      if (o == null) return h('tr', { class: 'dp-muted' }, h('td', null, cn(i)), h('td', null, '–'), h('td', null, '–'), h('td', null, 'taken'));
      return h('tr', null, h('td', null, h('strong', null, cn(i))),
        h('td', null, String(rec.bids[0][k])), h('td', null, String(rec.bids[1][k])),
        h('td', null, dot(o), ' ', names[o]));
    });
    fill(ui.panel,
      h('div', { class: 'pg-prompt' }, `Round ${rec.round} results`),
      h('table', { class: 'pg-table' },
        h('thead', null, h('tr', null, h('th', null, 'Spot'), h('th', null, dot(0), ' ', names[0]), h('th', null, dot(1), ' ', names[1]), h('th', null, 'Stone'))),
        h('tbody', null, rows)),
      h('div', { class: 'dp-small dp-muted' }, `Spent: ${names[0]} ${rec.spent[0]}/${rec.budgets[0]}, ${names[1]} ${rec.spent[1]}/${rec.budgets[1]}.`),
      extra || null);
  }

  // ---------- Board input ----------
  function onCell(i) {
    if (!view.selecting) return;
    const L = E.legalLines(st);
    if (i === view.anchor) { view.anchor = null; view.line = null; view.targets = []; }
    else if (view.anchor != null && view.targets.includes(i)) {
      const a = view.anchor;
      view.line = L.find((l) => (l[0] === a && l[2] === i) || (l[0] === i && l[2] === a));
    } else {
      const ends = L.filter((l) => l[0] === i || l[2] === i);
      if (!ends.length) { DP.toast('No legal line can start at ' + cn(i)); return; }
      view.anchor = i; view.line = null;
      view.targets = ends.map((l) => (l[0] === i ? l[2] : l[0]));
    }
    renderBoard();
    if (onLineChange) onLineChange();
    const b = cellBtns[i]; if (b) b.focus();
  }
  function onCellKey(e, i) {
    const n = st.size; let j = null;
    const r = Math.floor(i / n), c = i % n;
    if (e.key === 'ArrowLeft' && c > 0) j = i - 1;
    else if (e.key === 'ArrowRight' && c < n - 1) j = i + 1;
    else if (e.key === 'ArrowUp' && r > 0) j = i - n;
    else if (e.key === 'ArrowDown' && r < n - 1) j = i + n;
    if (j == null) return;
    e.preventDefault();
    cellBtns.forEach((b, k) => b.setAttribute('tabindex', k === j ? '0' : '-1'));
    cellBtns[j].focus();
  }

  // ---------- Human phases ----------
  function humanSelect(p) {
    return new Promise((resolve) => {
      view.selecting = true; view.anchor = null; view.line = null; view.targets = [];
      const confirm = h('button', { class: 'dp-btn primary', disabled: true, onclick: () => {
        if (!view.line) return;
        const line = view.line;
        view.selecting = false; view.anchor = null; view.targets = []; onLineChange = null;
        renderBoard(); resolve(line);
      } }, 'Confirm line');
      const info = h('div', { class: 'dp-small dp-muted' });
      const clear = h('button', { class: 'dp-btn', onclick: () => { view.anchor = null; view.line = null; view.targets = []; renderBoard(); onLineChange(); } }, 'Clear');
      onLineChange = () => {
        confirm.disabled = !view.line;
        info.textContent = view.line ? 'Selected: ' + view.line.map(cn).join(', ') : view.anchor != null ? 'Now tap a dot to finish the line from ' + cn(view.anchor) + '.' : 'Tap one end of a line of three empty spots.';
      };
      onLineChange();
      fill(ui.panel,
        h('div', { class: 'pg-prompt' }, dot(p), ' ', mode !== 'pp' ? 'You are the selector. Pick three spots to auction.' : names[p] + ' is the selector. Pick three spots to auction.'),
        info,
        h('div', { class: 'dp-small dp-muted' }, 'Ties go to the non-selector (' + names[1 - p] + ').'),
        h('div', { class: 'pg-actions' }, clear, confirm));
      renderBoard();
    });
  }

  function humanBid(p, line) {
    return new Promise((resolve) => {
      const B = E.budget(st, p);
      const bids = [0, 0, 0];
      const vals = [], minus = [], plus = [];
      const left = h('span', { class: 'dp-pill' });
      const lock = h('button', { class: 'dp-btn primary', onclick: () => {
        if (E.validateBids(st, p, line, bids)) return;
        resolve(bids.slice());
      } }, 'Lock bids');
      const upd = () => {
        const spent = bids[0] + bids[1] + bids[2];
        vals.forEach((v, k) => { if (v) v.textContent = String(bids[k]); });
        minus.forEach((b, k) => { if (b) b.disabled = bids[k] <= 0; });
        plus.forEach((b) => { if (b) b.disabled = spent >= B; });
        const sv = B - spent;
        left.textContent = 'Unbid: ' + sv + ' → +' + Math.floor(sv / 2) + ' next round';
      };
      const rows = line.map((i, k) => {
        if (st.board[i] !== -1) return h('div', { class: 'pg-bidrow dp-muted' }, h('span', { class: 'pg-spot' }, cn(i) + ' (taken)'));
        vals[k] = h('span', { class: 'pg-val', 'aria-live': 'polite' }, '0');
        minus[k] = h('button', { class: 'dp-btn', 'aria-label': 'Less on ' + cn(i), onclick: () => { if (bids[k] > 0) { bids[k]--; upd(); } } }, '−');
        plus[k] = h('button', { class: 'dp-btn', 'aria-label': 'More on ' + cn(i), onclick: () => { if (bids[0] + bids[1] + bids[2] < B) { bids[k]++; upd(); } } }, '+');
        const all = h('button', { class: 'dp-btn small', 'aria-label': 'Everything on ' + cn(i), onclick: () => { const others = bids.reduce((a, b, j) => a + (j === k ? 0 : b), 0); bids[k] = B - others; upd(); } }, 'Max');
        return h('div', { class: 'pg-bidrow' }, h('span', { class: 'pg-spot' }, cn(i)), minus[k], vals[k], plus[k], all);
      });
      const reset = h('button', { class: 'dp-btn', onclick: () => { bids.fill(0); upd(); } }, 'Reset');
      upd();
      const sel = st.selector === p;
      fill(ui.panel,
        h('div', { class: 'pg-prompt' }, dot(p), ' ', (mode !== 'pp' ? 'Your' : names[p] + '’s') + ' secret bids. Budget ' + B + ' pts.'),
        h('div', { class: 'dp-small dp-muted' }, sel ? 'You are the selector, so ties go against you. You need to bid strictly more.' : 'You are not the selector, so you win ties, even 0–0.'),
        h('div', { class: 'pg-bids' }, rows),
        h('div', null, left),
        h('div', { class: 'pg-actions' }, reset, lock));
      const first = ui.panel.querySelector('.pg-bidrow .dp-btn:not(:disabled)') || lock;
      if (first && window.matchMedia && window.matchMedia('(hover: hover)').matches) first.focus();
    });
  }

  // ---------- Main loop ----------
  /** Remote seat's line, validated; the bot picks if they drop or send junk. */
  async function remoteSelect(p) {
    const bot = () => E.botLine(st, p);
    const ans = await room.ask(seatIds[p], 'select', viewFor(p), { fallback: bot });
    return (Array.isArray(ans) && ans.length === 3 && E.isLegalLine(st, ans)) ? E.canonLine(st, ans) : bot();
  }
  async function remoteBid(p, line) {
    const bot = () => E.botBids(st, p, line);
    const ans = await room.ask(seatIds[p], 'bid', viewFor(p), { fallback: bot });
    return E.validateBids(st, p, line, ans) ? bot() : ans.slice();
  }

  async function loop(my) {
    const alive = () => my === gen;
    while (st.winner == null) {
      if (mode === 'net') ph = { k: 'select', sel: st.selector };
      renderAll();
      const sel = st.selector;
      // 1. selection
      let line;
      if (remote(sel)) {
        fill(ui.panel, h('div', { class: 'pg-prompt' }, dot(sel), ' ', names[sel] + ' is choosing a line…'));
        line = await remoteSelect(sel);
      } else if (isHuman(sel)) {
        line = await humanSelect(sel);
      } else {
        fill(ui.panel, h('div', { class: 'pg-prompt' }, dot(sel), ' ', names[sel] + ' is choosing a line…'));
        await DP.sleep(800);
        if (!alive()) return;
        line = E.botLine(st, sel);
      }
      if (!alive()) return;
      view.line = line; view.fresh = []; renderBoard();
      log.add(`Round ${st.round}: ${names[sel]} selects ${line.map(cn).join(', ')}.`);
      if (!isHuman(sel) || remote(sel)) await DP.sleep(700);
      if (!alive()) return;

      // 2. bids (bot bids stay in this closure only — never rendered before the reveal)
      let bids = [null, null];
      if (mode === 'net') {
        // Simultaneous secret bids: both seats bid in parallel; nothing is shown until both are in.
        setPh({ k: 'bid', sel, line });
        const other = remote(0) ? 0 : 1;
        bids = await Promise.all([0, 1].map((p) => (remote(p) ? remoteBid(p, line) : humanBid(p, line).then((b) => {
          if (alive() && bids) fill(ui.panel, h('div', { class: 'pg-prompt' }, 'Bids locked. Waiting for ' + names[other] + '…'));
          return b;
        }))));
        if (!alive()) return;
      } else {
        const order = [sel, 1 - sel];
        for (const p of order) {
          if (isHuman(p)) {
            if (mode === 'pp') {
              fill(ui.panel, h('div', { class: 'pg-prompt' }, 'Secret bidding…'));
              await DP.modal({ title: names[p] + ': secret bids', html: '<p>Hand the device to <strong>' + DP.esc(names[p]) + '</strong>. ' + DP.esc(names[1 - p]) + ', please look away.</p>', dismissable: false, buttons: [{ label: 'I am ' + names[p] + ', show my bids', value: true, primary: true }] });
              if (!alive()) return;
            }
            bids[p] = await humanBid(p, line);
            if (!alive()) return;
          } else {
            bids[p] = E.botBids(st, p, line);
          }
        }
      }
      if (mode === 'pp') {
        fill(ui.panel, h('div', { class: 'pg-prompt' }, 'Both bids are locked.'));
        await DP.modal({ title: 'Reveal', html: '<p>Both bids are locked. Put the device where both players can see it.</p>', dismissable: false, buttons: [{ label: 'Reveal bids', value: true, primary: true }] });
        if (!alive()) return;
      } else {
        fill(ui.panel, h('div', { class: 'pg-prompt' }, 'Revealing bids…'));
        await DP.sleep(500);
        if (!alive()) return;
      }

      // 3. reveal & resolve
      const before = st.board.slice();
      const rec = E.resolveRound(st, line, bids);
      line.forEach((i, k) => {
        if (before[i] !== -1) return;
        const o = rec.owners[k];
        log.add(`${cn(i)}: ${names[0]} ${bids[0][k]} vs ${bids[1][k]} ${names[1]} → ${names[o]}${bids[0][k] === bids[1][k] ? ' (tie, non-selector)' : ''}.`);
      });
      for (const p of [0, 1]) {
        if (st.saved[p] > 0 || rec.spent[p] === 0) log.add(`${names[p]} saved ${st.saved[p]} → +${Math.floor(st.saved[p] / 2)} next round.`);
      }
      view.line = line; view.fresh = line.filter((i) => before[i] === -1);
      if (mode === 'net') setPh({ k: 'reveal', line, fresh: view.fresh, rec });
      renderBoard();
      const nextBtn = h('button', { class: 'dp-btn primary' }, st.winner == null ? 'Next round' : 'See result');
      resultsPanel(rec, h('div', { class: 'pg-actions' }, nextBtn));
      await new Promise((res) => {
        let done = false;
        const go = () => { if (!done) { done = true; res(); } };
        nextBtn.onclick = go;
        // vs AI / LAN: auto-continue after a pause so the game flows; the button skips the wait.
        if (mode === 'ai' && st.winner == null) setTimeout(go, 2600);
        if (mode === 'net') setTimeout(go, st.winner == null ? 4000 : 2500);
        if (window.matchMedia && window.matchMedia('(hover: hover)').matches) nextBtn.focus();
      });
      if (!alive()) return;
      view.line = null; view.fresh = [];
    }
    finish();
  }

  function endText(w) {
    if (st.endReason === 'five') return `${names[w]} made exactly five in a row in round ${st.round}.`;
    if (st.endReason === 'five-both') return `Both players completed a five in round ${st.round}. The non-selector, ${names[w]}, wins the tie.`;
    return `The board is full with no five. Stones: ${names[0]} ${E.count(st, 0)}, ${names[1]} ${E.count(st, 1)}. ${names[w]} has more.`;
  }

  async function finish() {
    const my = gen;
    const w = st.winner;
    view.win = E.fiveCells(st.board, st.size, w);
    view.line = null; view.selecting = false;
    const text = endText(w);
    if (mode === 'net') ph = { k: 'over', w, win: view.win, text };
    renderAll();
    log.add(text);
    fill(ui.panel, h('div', { class: 'pg-prompt' }, dot(w), ' ', names[w] + (mode === 'ai' && w === 0 ? ' win!' : ' wins!')),
      h('div', { class: 'pg-actions' }, h('button', { class: 'dp-btn', onclick: mode === 'net' ? newGame : start }, 'New game')));
    await DP.sleep(900);
    if (my !== gen) return;
    if (mode === 'net') { room.push('*', 'result', { w, text }); showNetResult(w, text); }
    else if (mode === 'ai') DP.showResult({ win: w === 0, title: w === 0 ? 'You win!' : names[w] + ' wins', text, onAgain: newGame });
    else DP.showResult({ title: names[w] + ' wins!', text, onAgain: newGame });
  }

  // ---------- LAN ----------
  function showNetResult(w, text) {
    DP.showResult({ win: w === me, title: w === me ? 'You win!' : names[w] + ' wins', text: (w === me ? 'You win as ' : 'You lose as ') + (me === 0 ? 'Black' : 'White') + '. ' + text, onAgain: netAgain });
  }
  function netAgain() {
    if (room.role === 'host') newGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  /** Client: render the host's views and answer its asks with the same controls as local play. */
  function netClient() {
    mode = 'net';
    st = null;
    let lockedRound = null;
    buildLayout();
    DPNet.waiting(ui.panel, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => {
      const fresh = cellBtns.length !== v.s.size * v.s.size;
      if (st && v.s.round === 1 && (st.round > 1 || ph.k === 'over') && (v.ph || {}).k !== 'over') { log.add('— New game —'); view.win = null; }
      st = v.s; names = v.names; me = v.me; ph = v.ph || { k: 'idle' };
      if (fresh) buildLayout();
      if (!view.selecting) { view.line = ph.line || null; view.fresh = ph.fresh || []; }
      view.win = ph.win || null;
    };
    const waitPanel = (msg) => fill(ui.panel, h('div', { class: 'pg-prompt' }, msg));
    const draw = () => {
      if (!st) return;
      renderStatus(); renderBoard();
      if (asking) return;
      if (ph.k === 'select') waitPanel(ph.sel === me ? 'You are the selector…' : names[ph.sel] + ' is choosing a line…');
      else if (ph.k === 'bid') waitPanel(lockedRound === st.round ? 'Bids locked. Waiting for ' + names[1 - me] + '…' : 'Secret bidding…');
      else if (ph.k === 'reveal' && ph.rec) resultsPanel(ph.rec, h('div', { class: 'dp-small dp-muted' }, st.winner == null ? 'Next round starts soon…' : 'Game over.'));
      else if (ph.k === 'over') fill(ui.panel, h('div', { class: 'pg-prompt' }, dot(ph.w), ' ', ph.w === me ? 'You win!' : names[ph.w] + ' wins!'), h('div', { class: 'dp-small dp-muted' }, ph.text));
      else waitPanel('Waiting for ' + room.hostName + '…');
    };
    room.on('view', (v) => { apply(v); draw(); });
    room.on('log', (m) => log.add(m));
    room.on('result', (r) => { if (st) showNetResult(r.w, r.text); });
    room.on('cancel', () => {
      asking = null; onLineChange = null;
      view.selecting = false; view.anchor = null; view.targets = [];
      draw();
    });
    room.onAsk('select', async (v) => {
      asking = 'select'; apply(v); draw();
      const line = await humanSelect(me);
      asking = null; waitPanel('Line chosen. Waiting for bids…');
      return line;
    });
    room.onAsk('bid', async (v) => {
      asking = 'bid'; apply(v); draw();
      const b = await humanBid(me, v.ph.line);
      asking = null; lockedRound = st.round; draw();
      return b;
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-point-gomoku', min: 2, max: 2 });
    if (!r) return start();
    room = r;
    if (room.role === 'host') { mode = 'net'; newGame(); } else netClient();
  })();
})();
