(function () {
  'use strict';
  const { h } = DP;
  const E = window.LayingGrassEngine;
  let HUMAN = 0;        // seat shown on this screen (net client: its own seat)
  const ROUNDS = 10;

  const RULES = `
<p><strong>Goal:</strong> grow your lawn so it contains the <strong>largest solid square</strong> of your own grass. You play against 3 bots on a 20×20 field.</p>
<h3>Setup</h3>
<ul>
<li>Each player owns one starting grass square (marked with a dot) and holds <strong>1 Exchange coupon</strong>.</li>
<li>A shared queue of grass tiles (polyominoes, 1 to 6 squares) is drawn at random. Everyone can see the next 5 tiles.</li>
<li>Bonus squares are scattered on the field: <strong>⇄ Exchange</strong>, <strong>🪨 Stone</strong> and <strong>✂ Raid</strong>.</li>
<li>Turn order is shuffled, then fixed for the whole game.</li>
</ul>
<h3>Your turn</h3>
<ul>
<li>Take the <strong>first tile</strong> in the queue for free, or spend <strong>1 Exchange coupon</strong> to take any of the other 4 visible tiles instead.</li>
<li>Rotate and flip it as you like, then place it on empty squares so that:
 <ul><li>it shares an edge with <strong>your own</strong> grass, and</li>
 <li>it does <strong>not</strong> share an edge with <strong>anyone else's</strong> grass.</li></ul></li>
<li>Pieces can't cover stones or bonus squares, and can't leave the field.</li>
<li>If you can't (or don't want to) place it, <strong>Skip</strong>: the first tile is thrown away.</li>
</ul>
<h3>Bonus squares</h3>
<ul>
<li>You claim a bonus square when <strong>every neighbouring square</strong> (up, down, left, right, ignoring the field edge) is your grass. It then becomes your grass and you get its effect immediately:</li>
<li><strong>⇄ Exchange:</strong> +1 Exchange coupon.</li>
<li><strong>🪨 Stone:</strong> drop a stone on any empty square. Nobody can ever grow onto it.</li>
<li><strong>✂ Raid:</strong> remove one square of an opponent's grass (not a dotted starting square). It becomes empty again.</li>
</ul>
<h3>End and scoring</h3>
<ul>
<li>The game lasts <strong>${ROUNDS} rounds</strong> (everyone gets ${ROUNDS} turns).</li>
<li>Each player's score is the side length of the largest square made entirely of their grass.</li>
<li>Highest score wins. Ties are broken by total grass squares, then shared.</li>
<li>As on the show, 5×5 is par: each size above 5×5 would <em>earn</em> one piece and each size below <em>costs</em> one. The result screen shows this as "pieces".</li>
</ul>
<h3>House rules (filling gaps in the source)</h3>
<ul>
<li>4 players on a 20×20 field with ${ROUNDS} turns each (the show used a larger field with more players).</li>
<li>The exact bonus types, how they are claimed (surround all 4 sides), the 5-tile window for the Exchange coupon, the tile set and the Skip rule are house rules.</li>
<li>Winning here means finishing 1st (or tied for 1st).</li>
</ul>
<h3>Controls</h3>
<ul>
<li>Tap a tile in the queue to pick it, tap the field to move the ghost piece (it snaps to a legal spot if one covers the square you tapped), then press <strong>Place</strong>. Green = legal, red = illegal.</li>
<li>Keyboard: arrows move, <kbd>R</kbd> rotate, <kbd>F</kbd> flip, <kbd>Enter</kbd> place, <kbd>1</kbd>–<kbd>5</kbd> pick a tile, <kbd>S</kbd> skip.</li>
</ul>`;

  const app = DP.mount({ id: 's1-laying-grass', rules: RULES });

  let G = null;        // engine state
  let token = 0;       // bumps on restart to cancel stale async loops
  let ui = {};
  let sel = null;      // human selection {qi, oi, r, c}
  let mode = 'wait';   // 'wait' | 'place' | 'target'
  let target = null;   // [r,c] chosen for stone/raid
  let resolveHuman = null;
  const colors = [DP.COLORS[0], DP.COLORS[1], DP.COLORS[2], DP.COLORS[3]];
  // ---- network play (host-authoritative) ----
  let net = null;      // null (local) | 'host' | 'client'
  let room = null;     // DPNet room
  let seatIds = [];    // host: DPNet player id per seat, null = bot
  const remote = (i) => net === 'host' && seatIds[i] != null && seatIds[i] !== 'host';
  const lastView = {}; // host: last JSON pushed per seat (skip duplicate pushes)

  function start() {
    token++;
    DP.clear(app.main);
    const names = ['You'].concat(DP.botNames(3));
    G = E.createGame({ names, size: 20, rounds: ROUNDS });
    sel = null; mode = 'wait'; target = null; resolveHuman = null;
    buildUI();
    ui.log.add('New game. Turn order: ' + G.order.map((i) => G.players[i].name).join(' → ') + '.');
    render();
    loop(token);
  }

  /** Host: new game in the same room. Seat 0 = host, then clients in join order, the rest bots. */
  function newNetGame() {
    token++;
    DP.clear(app.main);
    const ps = room.players.slice(0, 4);
    const bots = DP.botNames(4 - ps.length);
    const names = ps.map((p) => p.name).concat(bots);
    seatIds = ps.map((p) => p.id).concat(bots.map(() => null));
    HUMAN = 0;
    room.cancelAsks(); // nothing from an earlier game may still be answered
    for (const k of Object.keys(lastView)) delete lastView[k];
    G = E.createGame({ names, size: 20, rounds: ROUNDS });
    sel = null; mode = 'wait'; target = null; resolveHuman = null;
    buildUI();
    const add = ui.log.add;
    ui.log.add = (m) => { add(m); room.push('*', 'log', String(m)); };
    ui.log.add('New game. Turn order: ' + G.order.map((i) => G.players[i].name).join(' → ') + '.');
    render();
    loop(token);
  }

  /**
   * What seat i may see. Board, bonus squares, coupons and turn order are public on the table.
   * Hidden: the shuffled tile queue beyond the 5 visible tiles (future draws) and the RNG.
   */
  function viewFor(i) {
    const g = {
      size: G.size, rounds: G.rounds, n: G.n, board: G.board.slice(), bonusType: Object.assign({}, G.bonusType),
      players: G.players.map((p) => ({ id: p.id, name: p.name, coupons: p.coupons, start: p.start.slice(), claimed: p.claimed.slice(), skipped: p.skipped })),
      queue: E.preview(G), order: G.order.slice(), turn: G.turn, pending: G.pending.map((e) => ({ type: e.type, player: e.player })), over: G.over,
    };
    return { G: g, me: i };
  }
  function pushViews() {
    if (net !== 'host' || !G) return;
    seatIds.forEach((id, i) => {
      if (!remote(i)) return;
      const v = viewFor(i), k = JSON.stringify(v);
      if (lastView[i] === k) return;
      lastView[i] = k;
      room.push(id, 'view', v);
    });
  }

  // ---------- UI construction ----------
  function buildUI() {
    ui = {};
    ui.status = h('div', { class: 'dp-status' });
    ui.players = h('div', { class: 'lg-players' });
    ui.board = h('div', { class: 'lg-board', style: { gridTemplateColumns: `repeat(${G.size}, 1fr)` } });
    ui.cells = [];
    for (let i = 0; i < G.size * G.size; i++) {
      const c = h('div', { class: 'lg-cell', dataset: { i: String(i) } });
      ui.cells.push(c); ui.board.appendChild(c);
    }
    ui.board.addEventListener('click', (e) => {
      const t = e.target.closest('.lg-cell');
      if (!t) return;
      const i = +t.dataset.i;
      onCellTap(Math.floor(i / G.size), i % G.size);
    });
    ui.prompt = h('div', { class: 'lg-prompt' });
    ui.queue = h('div', { class: 'lg-queue' });
    const btn = (label, fn, extra) => h('button', Object.assign({ class: 'dp-btn', onclick: fn }, extra || {}), label);
    ui.bRot = btn('⟳ Rotate', () => rotateSel(), { 'aria-label': 'Rotate' });
    ui.bFlip = btn('⇋ Flip', () => flipSel(), { 'aria-label': 'Flip' });
    ui.bUp = btn('↑', () => nudge(-1, 0), { 'aria-label': 'Move up' });
    ui.bSkip = btn('Skip', () => humanSkip());
    ui.bLeft = btn('←', () => nudge(0, -1), { 'aria-label': 'Move left' });
    ui.bDown = btn('↓', () => nudge(1, 0), { 'aria-label': 'Move down' });
    ui.bRight = btn('→', () => nudge(0, 1), { 'aria-label': 'Move right' });
    ui.bPlace = h('button', { class: 'dp-btn primary', onclick: () => humanPlace() }, 'Place');
    ui.controls = h('div', { class: 'lg-controls' },
      ui.bRot, ui.bUp, ui.bFlip, ui.bSkip,
      ui.bLeft, ui.bDown, ui.bRight, ui.bPlace);
    ui.log = DP.log();
    app.main.appendChild(h('div', { class: 'lg-wrap' },
      ui.status, ui.players, ui.board, ui.prompt, ui.queue, ui.controls, ui.log.el));
  }

  function tileSvg(shapeId, color) {
    const cells = E.SHAPE_BY_ID[shapeId].cells;
    const R = Math.max(...cells.map((x) => x[0])) + 1, C = Math.max(...cells.map((x) => x[1])) + 1;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const dim = Math.max(R, C, 3);
    svg.setAttribute('viewBox', `0 0 ${dim * 10} ${dim * 10}`);
    svg.setAttribute('aria-hidden', 'true');
    const ox = (dim - C) * 5, oy = (dim - R) * 5;
    for (const [r, c] of cells) {
      const rc = document.createElementNS(ns, 'rect');
      rc.setAttribute('x', ox + c * 10 + 0.5); rc.setAttribute('y', oy + r * 10 + 0.5);
      rc.setAttribute('width', 9); rc.setAttribute('height', 9); rc.setAttribute('rx', 1.5);
      rc.style.fill = color;
      svg.appendChild(rc);
    }
    return svg;
  }

  // ---------- Rendering ----------
  function ghostCells() {
    if (!sel || mode !== 'place') return null;
    const o = E.SHAPE_BY_ID[G.queue[sel.qi]].orients[sel.oi];
    return o.map(([r, c]) => [r + sel.r, c + sel.c]);
  }
  function ghostLegal(cells) { return cells && E.canPlace(G, HUMAN, cells); }

  function render() {
    if (!G) return;
    const me = G.players[HUMAN];
    const cp = E.currentPlayer(G);
    const mySq = E.maxSquare(G, HUMAN);
    // status
    DP.clear(ui.status).append(
      h('span', { class: 'dp-pill' }, 'Round ' + Math.min(E.currentRound(G), G.rounds) + '/' + G.rounds),
      h('span', { class: 'dp-pill' + (cp === HUMAN && !G.over ? ' accent' : '') }, G.over ? 'Game over' : (cp === HUMAN ? 'Your turn' : G.players[cp].name + "'s turn")),
      h('span', { class: 'dp-pill' }, '⇄ ' + me.coupons),
      h('span', { class: 'dp-pill good' }, 'Your square ' + mySq.size + '×' + mySq.size));
    // players
    DP.clear(ui.players);
    for (const id of G.order) {
      const p = G.players[id];
      const sq = E.maxSquare(G, id).size;
      ui.players.appendChild(h('span', { class: 'dp-pill' + (id === cp && !G.over ? ' turn' : '') },
        h('span', { class: 'lg-dot', style: { background: colors[id] } }),
        p.name + (net && id === HUMAN ? ' (you)' : '') + ' ' + sq + '×' + sq + ' · ' + E.countCells(G, id) + '▦ · ⇄' + p.coupons));
    }
    // board
    const ghost = ghostCells();
    const legal = ghostLegal(ghost);
    const ghostSet = new Set((ghost || []).map(([r, c]) => r * G.size + c));
    const sqSet = new Set();
    if (mySq.size >= 2) for (let r = mySq.r; r < mySq.r + mySq.size; r++) for (let c = mySq.c; c < mySq.c + mySq.size; c++) sqSet.add(r * G.size + c);
    const starts = new Set(G.players.map((p) => p.start[0] * G.size + p.start[1]));
    for (let i = 0; i < ui.cells.length; i++) {
      const el = ui.cells[i], v = G.board[i];
      let cls = 'lg-cell', txt = '';
      el.style.removeProperty('--pc');
      if (v >= 0) { cls += ' own'; el.style.setProperty('--pc', colors[v]); if (starts.has(i)) cls += ' start'; }
      else if (v === E.STONE) { cls += ' stone'; txt = '🪨'; }
      else if (v === E.BONUS) { cls += ' bonus'; txt = E.BONUS_INFO[G.bonusType[i]].icon; }
      if (sqSet.has(i)) cls += ' sq';
      if (ghostSet.has(i)) cls += legal ? ' ghost-ok' : ' ghost-bad';
      if (mode === 'target' && target && target[0] * G.size + target[1] === i) cls += ' target';
      if (el.className !== cls) el.className = cls;
      if (el.textContent !== txt) el.textContent = txt;
    }
    // queue
    DP.clear(ui.queue);
    E.preview(G).forEach((sid, qi) => {
      const can = mode === 'place' && (qi === 0 || me.coupons > 0);
      ui.queue.appendChild(h('button', {
        class: 'lg-tile' + (sel && mode === 'place' && sel.qi === qi ? ' sel' : ''),
        disabled: !can, onclick: () => selectTile(qi),
        'aria-label': 'Tile ' + (qi + 1) + ', ' + E.SHAPE_BY_ID[sid].cells.length + ' squares' + (qi ? ', costs a coupon' : ''),
      }, tileSvg(sid, qi === 0 ? 'var(--good)' : 'var(--info)'), h('span', { class: 'lg-cost' }, qi === 0 ? 'Next · free' : '⇄ 1')));
    });
    // controls
    const placing = mode === 'place';
    [ui.bRot, ui.bFlip, ui.bUp, ui.bDown, ui.bLeft, ui.bRight].forEach((b) => { b.disabled = !placing || !sel; });
    ui.bSkip.disabled = !placing;
    if (mode === 'target') {
      ui.bPlace.textContent = 'Confirm';
      ui.bPlace.disabled = !target;
    } else {
      ui.bPlace.textContent = 'Place';
      ui.bPlace.disabled = !placing || !legal;
    }
    pushViews();
  }

  // ---------- Human interaction ----------
  function humanCanPlaceAny() {
    const pv = E.preview(G);
    const maxQ = G.players[HUMAN].coupons > 0 ? pv.length : 1;
    for (let qi = 0; qi < maxQ; qi++) if (E.legalPlacements(G, HUMAN, pv[qi]).length) return true;
    return false;
  }

  function selectTile(qi) {
    if (mode !== 'place') return;
    if (qi > 0 && G.players[HUMAN].coupons < 1) { DP.toast('No Exchange coupons left'); return; }
    if (qi >= E.preview(G).length) return;
    const prev = sel;
    sel = { qi, oi: 0, r: 0, c: 0 };
    // Try to keep the ghost where it was; otherwise snap to a legal spot.
    const moves = E.legalPlacements(G, HUMAN, G.queue[qi]);
    if (prev) { sel.r = prev.r; sel.c = prev.c; clampSel(); }
    if (!prev || !ghostLegal(ghostCells())) {
      if (moves.length) {
        const m = moves.find((x) => x.oi === 0) || moves[0];
        sel.oi = m.oi; sel.r = m.r; sel.c = m.c;
      } else {
        const s = G.players[HUMAN].start; sel.r = s[0]; sel.c = s[1]; clampSel();
      }
    }
    ui.prompt.textContent = moves.length ? (qi ? 'Using a coupon for this tile. ' : '') + 'Move the ghost, then Place.' : 'This tile has no legal spot. Pick another or Skip.';
    render();
  }

  function clampSel() {
    const o = E.SHAPE_BY_ID[G.queue[sel.qi]].orients[sel.oi];
    const R = Math.max(...o.map((x) => x[0])), C = Math.max(...o.map((x) => x[1]));
    sel.r = DP.clamp(sel.r, 0, G.size - 1 - R);
    sel.c = DP.clamp(sel.c, 0, G.size - 1 - C);
  }
  function nudge(dr, dc) { if (mode !== 'place' || !sel) return; sel.r += dr; sel.c += dc; clampSel(); render(); }
  function reorient(newOi) {
    const sh = E.SHAPE_BY_ID[G.queue[sel.qi]];
    const old = sh.orients[sel.oi], nw = sh.orients[newOi];
    // keep the piece's centre roughly in place
    const cen = (o) => [Math.max(...o.map((x) => x[0])) / 2, Math.max(...o.map((x) => x[1])) / 2];
    const a = cen(old), b = cen(nw);
    sel.r = Math.round(sel.r + a[0] - b[0]); sel.c = Math.round(sel.c + a[1] - b[1]);
    sel.oi = newOi; clampSel(); render();
  }
  function rotateSel() {
    if (mode !== 'place' || !sel) return;
    const sh = E.SHAPE_BY_ID[G.queue[sel.qi]];
    const k = JSON.stringify(E.rotate(sh.orients[sel.oi]));
    reorient(Math.max(0, sh.orients.findIndex((o) => JSON.stringify(o) === k)));
  }
  function flipSel() {
    if (mode !== 'place' || !sel) return;
    const sh = E.SHAPE_BY_ID[G.queue[sel.qi]];
    const k = JSON.stringify(E.flip(sh.orients[sel.oi]));
    reorient(Math.max(0, sh.orients.findIndex((o) => JSON.stringify(o) === k)));
  }

  function onCellTap(r, c) {
    if (mode === 'target') {
      const e = G.pending[0];
      const v = G.board[r * G.size + c];
      if (e.type === 'stone' && v !== E.EMPTY) { DP.toast('Pick an empty square for the stone'); return; }
      if (e.type === 'raid' && !(v >= 0 && v !== HUMAN)) { DP.toast("Pick a square of an opponent's grass"); return; }
      if (e.type === 'raid' && E.isStart(G, r * G.size + c)) { DP.toast('Starting squares (dotted) are protected'); return; }
      target = [r, c]; render(); return;
    }
    if (mode !== 'place') return;
    if (!sel) selectTile(0);
    if (!sel) return;
    const sh = E.SHAPE_BY_ID[G.queue[sel.qi]];
    const moves = E.legalPlacements(G, HUMAN, G.queue[sel.qi]).filter((m) => m.cells.some(([rr, cc]) => rr === r && cc === c));
    const dist = (m) => {
      const o = sh.orients[m.oi];
      const cr = m.r + Math.max(...o.map((x) => x[0])) / 2, cc = m.c + Math.max(...o.map((x) => x[1])) / 2;
      return Math.abs(cr - r) + Math.abs(cc - c);
    };
    const same = moves.filter((m) => m.oi === sel.oi).sort((a, b) => dist(a) - dist(b));
    const any = moves.slice().sort((a, b) => dist(a) - dist(b));
    const m = same[0] || any[0];
    if (m) { sel.oi = m.oi; sel.r = m.r; sel.c = m.c; }
    else {
      const o = sh.orients[sel.oi];
      sel.r = r - Math.floor(Math.max(...o.map((x) => x[0])) / 2);
      sel.c = c - Math.floor(Math.max(...o.map((x) => x[1])) / 2);
      clampSel();
    }
    render();
  }

  function humanPlace() {
    if (mode === 'target') { confirmTarget(); return; }
    if (mode !== 'place' || !sel) return;
    const cells = ghostCells();
    if (net === 'client') { // the host applies it and pushes the new view
      if (!E.canPlace(G, HUMAN, cells)) { DP.toast('Illegal placement'); return; }
      const qi = sel.qi; sel = null; mode = 'wait'; ui.prompt.textContent = 'Sent…'; render();
      const done = resolveHuman; resolveHuman = null; if (done) done({ qi, cells });
      return;
    }
    const res = E.place(G, sel.qi, cells);
    if (!res.ok) { DP.toast(res.error); return; }
    ui.log.add(G.players[HUMAN].name + ' placed a ' + cells.length + '-square tile' + (res.usedCoupon ? ' (spent an Exchange coupon)' : '') + '.');
    reportEvents(res.events);
    flash(cells);
    sel = null; mode = 'wait';
    const done = resolveHuman; resolveHuman = null; if (done) done();
  }
  async function humanSkip() {
    if (mode !== 'place') return;
    if (humanCanPlaceAny()) {
      const ok = await DP.confirm('Skip your turn?', '<p>You could still place a tile. Skipping throws away the first tile in the queue.</p>');
      if (!ok || mode !== 'place') return;
    }
    if (net === 'client') {
      sel = null; mode = 'wait'; ui.prompt.textContent = 'Sent…'; render();
      const done = resolveHuman; resolveHuman = null; if (done) done({ skip: true });
      return;
    }
    E.skip(G);
    ui.log.add(G.players[HUMAN].name + ' skipped (first tile discarded).');
    sel = null; mode = 'wait';
    const done = resolveHuman; resolveHuman = null; if (done) done();
  }
  function confirmTarget() {
    if (!target) return;
    const e = G.pending[0];
    const victim = G.board[target[0] * G.size + target[1]];
    if (net === 'client') {
      const t = target; target = null; mode = 'wait'; ui.prompt.textContent = 'Sent…'; render();
      const done = resolveHuman; resolveHuman = null; if (done) done({ r: t[0], c: t[1] });
      return;
    }
    const res = E.resolvePending(G, target[0], target[1]);
    if (!res.ok) { DP.toast(res.error); return; }
    const you = G.players[HUMAN].name;
    ui.log.add(e.type === 'stone' ? you + ' dropped a stone.' : you + ' raided one square of ' + G.players[victim].name + "'s grass.");
    reportEvents(res.events);
    flash([target]);
    target = null; mode = 'wait';
    const done = resolveHuman; resolveHuman = null; if (done) done();
  }

  function reportEvents(events) {
    for (const ev of events || []) {
      const who = G.players[ev.player].name;
      const info = E.BONUS_INFO[ev.kind];
      ui.log.add(info.icon + ' ' + who + ' claimed a ' + info.name + ' bonus' + (ev.kind === 'exchange' ? ' (+1 coupon).' : '.'));
      if (ev.player === HUMAN) DP.toast(info.icon + ' ' + info.name + '!');
    }
  }

  function flash(cells) {
    for (const [r, c] of cells) {
      const el = ui.cells[r * G.size + c];
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    }
  }

  // Keyboard
  document.addEventListener('keydown', (e) => {
    if (!G || document.querySelector('.dp-modal-backdrop')) return;
    const k = e.key;
    if (mode === 'place') {
      if (k === 'ArrowUp') { nudge(-1, 0); e.preventDefault(); }
      else if (k === 'ArrowDown') { nudge(1, 0); e.preventDefault(); }
      else if (k === 'ArrowLeft') { nudge(0, -1); e.preventDefault(); }
      else if (k === 'ArrowRight') { nudge(0, 1); e.preventDefault(); }
      else if (k === 'r' || k === 'R') rotateSel();
      else if (k === 'f' || k === 'F') flipSel();
      else if (k === 's' || k === 'S') humanSkip();
      else if (k >= '1' && k <= '5') selectTile(+k - 1);
      else if (k === 'Enter') { if (!ui.bPlace.disabled) { e.preventDefault(); humanPlace(); } }
    } else if (mode === 'target' && k === 'Enter' && target) { e.preventDefault(); confirmTarget(); }
  });

  // ---------- Turn loop ----------
  function waitHuman() { return new Promise((res) => { resolveHuman = res; }); }

  async function resolvePendingAll(my) {
    while (G.pending.length) {
      if (my !== token) return false;
      const e = G.pending[0];
      if (e.player === HUMAN) {
        mode = 'target'; target = null;
        ui.prompt.textContent = e.type === 'stone' ? '🪨 Tap an empty square for your stone, then Confirm.' : "✂ Tap one square of an opponent's grass to remove, then Confirm.";
        render();
        await waitHuman();
        if (my !== token) return false;
        render();
      } else {
        let t;
        if (remote(e.player)) {
          ui.prompt.textContent = G.players[e.player].name + (e.type === 'stone' ? ' is placing a stone…' : ' is choosing a square to raid…');
          render();
          const ans = await room.ask(seatIds[e.player], 'target', viewFor(e.player), { fallback: () => { const b = E.botChooseTarget(G); return b ? { r: b[0], c: b[1] } : null; } });
          if (my !== token) return false;
          t = ans && Number.isInteger(ans.r) && Number.isInteger(ans.c) ? [ans.r, ans.c] : null;
          if (!t || !validTarget(e, t[0], t[1])) t = E.botChooseTarget(G);
        } else {
          await DP.sleep(500);
          if (my !== token) return false;
          t = E.botChooseTarget(G);
        }
        if (!t) { G.pending.shift(); continue; }
        const victim = G.board[t[0] * G.size + t[1]];
        const res = E.resolvePending(G, t[0], t[1]);
        if (!res.ok) { G.pending.shift(); continue; }
        const who = G.players[e.player].name;
        const vName = !net && victim === HUMAN ? 'your' : (G.players[victim] ? G.players[victim].name : 'a player') + "'s";
        ui.log.add(e.type === 'stone' ? '🪨 ' + who + ' dropped a stone at row ' + (t[0] + 1) + ', col ' + (t[1] + 1) + '.' : '✂ ' + who + ' raided a square of ' + vName + ' grass!');
        reportEvents(res.events);
        render(); flash([t]);
      }
    }
    return true;
  }

  /** Same checks as E.resolvePending, without mutating anything. */
  function validTarget(e, r, c) {
    if (r < 0 || c < 0 || r >= G.size || c >= G.size) return false;
    const i = r * G.size + c, v = G.board[i];
    if (e.type === 'stone') return v === E.EMPTY;
    return v >= 0 && v !== e.player && !E.isStart(G, i);
  }

  /** Bot move for the current player in the {qi, cells} | {skip} answer format. */
  function botAnswer() { const mv = E.botChooseMove(G); return mv ? { qi: mv.qi, cells: mv.cells } : { skip: true }; }

  /** Applies a placement/skip for a non-local seat (bot or remote) and logs it. */
  function applyOther(p, mv) {
    const name = G.players[p].name;
    if (mv && !mv.skip) {
      const res = E.place(G, mv.qi, mv.cells);
      if (res.ok) {
        ui.log.add(name + ' placed a ' + mv.cells.length + '-square tile' + (res.usedCoupon ? ' using an Exchange coupon' : '') + '.');
        render(); flash(mv.cells);
        reportEvents(res.events);
      } else { E.skip(G); ui.log.add(name + ' skipped.'); }
    } else if (mv && mv.skip && remote(p)) { E.skip(G); ui.log.add(name + ' skipped (first tile discarded).'); }
    else { E.skip(G); ui.log.add(name + ' could not place and skipped.'); }
  }

  /** Validates a remote answer; an invalid or missing one falls back to the bot. */
  function cleanAnswer(ans) {
    if (!ans) return botAnswer();
    if (ans.skip) return { skip: true };
    const pv = E.preview(G), p = E.currentPlayer(G);
    if (!Number.isInteger(ans.qi) || ans.qi < 0 || ans.qi >= pv.length || !Array.isArray(ans.cells)) return botAnswer();
    if (ans.qi > 0 && G.players[p].coupons < 1) return botAnswer();
    const cells = ans.cells.map((x) => (Array.isArray(x) ? [x[0] | 0, x[1] | 0] : [-1, -1]));
    const sh = E.SHAPE_BY_ID[pv[ans.qi]];
    const k = JSON.stringify(E.normalize(cells));
    if (cells.length !== sh.cells.length || !sh.orients.some((o) => JSON.stringify(o) === k)) return botAnswer();
    if (!E.canPlace(G, p, cells)) return botAnswer();
    return { qi: ans.qi, cells };
  }

  async function loop(my) {
    await DP.sleep(300);
    while (!G.over) {
      if (my !== token) return;
      const p = E.currentPlayer(G);
      if (p === HUMAN) {
        mode = 'place'; sel = null;
        if (humanCanPlaceAny()) {
          selectTile(0);
          if (!E.legalPlacements(G, HUMAN, G.queue[0]).length) ui.prompt.textContent = 'The free tile has no legal spot. Use a coupon on another tile, or Skip.';
        } else {
          ui.prompt.textContent = 'No tile you can take fits anywhere. Press Skip.';
          render();
        }
        await waitHuman();
        if (my !== token) return;
      } else if (remote(p)) {
        ui.prompt.textContent = G.players[p].name + ' is thinking…';
        render();
        const ans = await room.ask(seatIds[p], 'move', viewFor(p), { fallback: botAnswer });
        if (my !== token) return;
        applyOther(p, cleanAnswer(ans));
        await DP.sleep(350);
        if (my !== token) return;
      } else {
        ui.prompt.textContent = G.players[p].name + ' is thinking…';
        render();
        await DP.sleep(650);
        if (my !== token) return;
        applyOther(p, E.botChooseMove(G));
        await DP.sleep(350);
        if (my !== token) return;
      }
      if (!(await resolvePendingAll(my))) return;
      const wasRound = E.currentRound(G);
      E.endTurn(G);
      if (!G.over && E.currentRound(G) !== wasRound) ui.log.add('— Round ' + E.currentRound(G) + ' —');
      ui.prompt.textContent = '';
      render();
    }
    finish();
  }

  function finish() {
    mode = 'wait'; sel = null; render();
    const rows = E.results(G).map((r) => ({ id: r.id, name: r.name, square: r.square, cells: r.cells, pieces: r.pieces, rank: r.rank }));
    // outline every player's best square briefly in the log
    ui.log.add('Final: ' + rows.map((r) => r.name + ' ' + r.square + '×' + r.square).join(', ') + '.');
    if (net === 'host') room.push('*', 'result', { rows });
    showResultFor(rows);
  }

  function showResultFor(rows) {
    const me = rows.find((r) => r.id === HUMAN);
    const win = me.rank === 1;
    const pieces = (n) => (n > 0 ? '+' + n : String(n));
    const table = '<table class="lg-table"><tr><th>#</th><th>Player</th><th>Square</th><th>Grass</th><th>Pieces</th></tr>' +
      rows.map((r) => `<tr><td>${r.rank}</td><td>${DP.esc(r.name)}${net && r.id === HUMAN ? ' (you)' : ''}</td><td>${r.square}×${r.square}</td><td>${r.cells}</td><td>${pieces(r.pieces)}</td></tr>`).join('') + '</table>';
    const text = win
      ? (rows.filter((r) => r.rank === 1).length > 1 ? 'You tied for the biggest lawn.' : 'Your lawn has the biggest square!')
      : 'Your best square was ' + me.square + '×' + me.square + '. You finished #' + me.rank + '.';
    const onAgain = net === 'host' ? newNetGame : net === 'client' ? () => DP.toast('Waiting for the host to start the next game…') : start;
    DP.showResult({ win, title: win ? 'Greenest lawn!' : 'Outgrown', html: '<p>' + DP.esc(text) + '</p>' + table, onAgain });
  }

  // ---------- LAN client: render the host's views, answer its asks ----------
  function netClient() {
    net = 'client';
    DP.clear(app.main);
    const waitEl = h('div', { class: 'lg-wrap' });
    app.main.appendChild(waitEl);
    DPNet.waiting(waitEl, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const logBuf = [];
    let built = false;
    const apply = (v) => {
      const prev = G;
      G = v.G; HUMAN = v.me;
      if (!built || ui.cells.length !== G.size * G.size) {
        DP.clear(app.main); buildUI(); built = true;
        logBuf.splice(0).forEach((m) => ui.log.add(m));
      }
      if (mode === 'wait') ui.prompt.textContent = clientPrompt();
      if (prev && prev.over && !G.over) { // host started a new game: drop the old result dialog
        document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
        mode = 'wait'; sel = null; target = null; ui.log.add('New game started by ' + room.hostName + '.');
      }
      const changed = [];
      if (prev && prev.board && prev.board.length === G.board.length) G.board.forEach((x, i) => { if (x !== prev.board[i]) changed.push([Math.floor(i / G.size), i % G.size]); });
      return changed;
    };
    room.on('view', (v) => { const ch = apply(v); render(); if (ch.length && ch.length < 40) flash(ch); });
    room.on('log', (m) => { if (built) ui.log.add(m); else logBuf.push(m); });
    room.on('result', (r) => {
      if (G && !G.over) return; // stale replay from a previous game after a reconnect
      mode = 'wait'; sel = null; target = null; if (G) render(); showResultFor(r.rows); });
    room.on('cancel', () => {
      mode = 'wait'; sel = null; target = null;
      const done = resolveHuman; resolveHuman = null; if (done) done(null);
      if (G) { ui.prompt.textContent = clientPrompt(); render(); }
    });
    room.onAsk('move', (v) => {
      apply(v);
      mode = 'place'; sel = null; target = null;
      const p = waitHuman();
      if (humanCanPlaceAny()) {
        selectTile(0);
        if (!E.legalPlacements(G, HUMAN, G.queue[0]).length) ui.prompt.textContent = 'The free tile has no legal spot. Use a coupon on another tile, or Skip.';
      } else {
        ui.prompt.textContent = 'No tile you can take fits anywhere. Press Skip.';
      }
      render();
      return p;
    });
    room.onAsk('target', (v) => {
      apply(v);
      const e = G.pending[0];
      mode = 'target'; target = null; sel = null;
      const p = waitHuman();
      ui.prompt.textContent = e && e.type === 'stone' ? '🪨 Tap an empty square for your stone, then Confirm.' : "✂ Tap one square of an opponent's grass to remove, then Confirm.";
      render();
      return p;
    });
  }

  function clientPrompt() {
    if (!G || G.over) return '';
    const cp = E.currentPlayer(G);
    if (G.pending.length) { const e = G.pending[0]; return G.players[e.player].name + (e.type === 'stone' ? ' is placing a stone…' : ' is choosing a square to raid…'); }
    if (cp === HUMAN) return 'Your turn…';
    return G.players[cp].name + ' is thinking…';
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-laying-grass', min: 2, max: 4 });
    if (!r) return start();
    room = r;
    if (room.role === 'host') { net = 'host'; newNetGame(); } else netClient();
  })();
})();
