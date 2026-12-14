(function () {
  'use strict';
  const { h } = DP;
  const Z = window.ZooEngine;
  const A = Z.ANIMALS;
  const em = (a) => A[a].emoji;
  const LOT = ['A', 'B'];
  const NUM_BOTS = 4;

  const RULES = `
<p><strong>Goal:</strong> finish with the most points. Five keepers, you and four bots, fill a shared 5×5 zoo with animal tiles. Each keeper wants a different layout.</p>
<h3>Setup</h3>
<ul>
<li>There are 5 animals: 🦁 Lion, 🐒 Monkey, 🐘 Elephant, 🦒 Giraffe and 🐧 Penguin. The bag holds 8 tiles of each.</li>
<li>One random tile starts in the centre square.</li>
<li>Each keeper gets two secret cards:
  <ul><li>A <strong>pattern</strong> of 3 different animals in order, for example 🦁🐒🐘.</li>
  <li>A <strong>condition</strong> such as "more 🦁 than 🐒".</li></ul></li>
<li>Each keeper starts with <strong>20 chips</strong>. Chip counts are public. Bots' cards stay hidden until the end.</li>
</ul>
<h3>Each round (12 rounds)</h3>
<ol>
<li>Four tiles are drawn and shown as two <strong>lots</strong>, A and B, with 2 animals each.</li>
<li>Everyone secretly picks <em>one</em> lot and bids 0 or more chips on it.</li>
<li>Bids are revealed. <strong>The lot with the FEWEST total chips is used.</strong> The other lot goes back into the bag.</li>
<li>Of the keepers who bid on the used lot, the <strong>highest bidder</strong> places both tiles on any empty squares.</li>
</ol>
<p>So bidding on a lot makes it <em>less</em> likely to be used. You can bid big to push away a lot you dislike, or bid just enough on the lot you want, hoping the other lot draws more chips.</p>
<h3>Scoring (after the board is full)</h3>
<ul>
<li><strong>+3 points</strong> each time your 3-animal pattern appears in a straight line of 3 adjacent squares, in a row or a column. It counts read either way (🦁🐒🐘 or 🐘🐒🦁). Overlapping lines each count.</li>
<li><strong>+4 points</strong> if your condition is met: strictly more of the first animal than the second on the final board.</li>
<li>Most points wins. On a tie, the keeper with more chips left wins. Left-over chips are worth nothing else.</li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li>Player count (5), chip count (20), lot size (2 tiles), bag contents and the point values above are house rules.</li>
<li><strong>Every bid is paid</strong>, whether or not your lot is used or you win the placement.</li>
<li>If the two lots have equal chip totals, the lot with fewer bidders is used. If that also ties, a coin flip decides.</li>
<li>If the highest bid on the used lot is tied, the tied keeper with fewer chips left places. If that also ties, it is random.</li>
<li>If nobody bid on the used lot, the zookeeper places its tiles on random empty squares.</li>
<li>Patterns never repeat an animal. Diagonals don't count.</li>
</ul>
<h3>Controls</h3>
<p>Tap a lot, set your bid with − / +, then press <em>Bid</em>. To place tiles, tap a tile in the tray, then tap an empty square. Keyboard: <kbd>1</kbd>/<kbd>2</kbd> (or <kbd>A</kbd>/<kbd>B</kbd>) pick a lot, arrow keys change the bid, and <kbd>Enter</kbd> confirms.</p>`;

  const app = DP.mount({ id: 's1-zoo', rules: RULES });

  let S, ui, gen = 0, log;
  const el = {};
  // Network play
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room
  let seatIds = [];      // net host: DPNet player id per seat, null for bots
  let mySeat = 0;        // seat shown on this screen
  const remote = (i) => mode === 'net' && room.role === 'host' && seatIds[i] && seatIds[i] !== 'host';
  const newUi = () => ({ phase: 'idle', lot: null, bid: 0, tray: [], sel: 0, placed: [], flash: [], lastBids: null, placer: null });

  function start() {
    mode = 'local'; mySeat = 0;
    gen++;
    DP.clear(app.main);
    const names = ['You'].concat(DP.botNames(NUM_BOTS));
    S = Z.newGame(names);
    ui = newUi();
    buildLayout();
    log.add('A new zoo opens. The ' + em(S.board[Z.CENTER]) + ' ' + A[S.board[Z.CENTER]].name + ' is placed in the centre.');
    loop(gen);
  }

  /** Network host: seat 0 is the host, then clients in join order, then bots. */
  function startNet() {
    mode = 'net'; mySeat = 0;
    gen++;
    bidResolve = null; placeResolve = null;
    room.cancelAsks();
    const humans = room.players.slice(0, NUM_BOTS + 1);
    seatIds = humans.map((p) => p.id);
    const taken = new Set(humans.map((p) => p.name));
    const bots = DP.botNames(NUM_BOTS + 1 - humans.length + 4).filter((n) => !taken.has(n)).slice(0, NUM_BOTS + 1 - humans.length);
    while (seatIds.length < NUM_BOTS + 1) seatIds.push(null);
    S = Z.newGame(humans.map((p) => p.name).concat(bots));
    ui = newUi();
    buildLayout();
    log.add('A new zoo opens with ' + humans.length + ' human keeper' + (humans.length > 1 ? 's' : '') + '. The ' + em(S.board[Z.CENTER]) + ' ' + A[S.board[Z.CENTER]].name + ' is placed in the centre.');
    loop(gen);
  }

  function buildLayout() {
    DP.clear(app.main);
    el.status = h('div', { class: 'dp-status' });
    el.secret = h('div', { class: 'zoo-secret dp-card' });
    el.board = h('div', { class: 'dp-board zoo-board', role: 'grid', 'aria-label': 'Zoo board' });
    el.players = h('div', { class: 'zoo-players' });
    el.action = h('div', { class: 'zoo-action dp-card' });
    const wrap = h('div', { class: 'dp-stack zoo-wrap' }, el.status, el.secret, el.board, el.players, el.action);
    app.main.appendChild(wrap);
    log = DP.log(wrap);
    if (mode === 'net' && room.role === 'host') { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  // ---------- Rendering ----------
  function render() {
    if (!S) return;
    renderStatus(); renderSecret(); renderBoard(); renderPlayers(); renderAction();
    sync();
  }

  /** Network host: send every remote seat its redacted view. */
  function sync() {
    if (mode !== 'net' || room.role !== 'host') return;
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  /** What seat i may see: board, lots, chip counts, revealed bids, and only its OWN secret cards. No bag order, no RNG. */
  function viewFor(i) {
    const s = {
      board: S.board.slice(), round: S.round, rounds: S.rounds,
      lots: S.lots ? S.lots.map((l) => l.slice()) : null,
      players: S.players.map((p, k) => ({
        name: p.name, chips: p.chips, spent: p.spent,
        pattern: k === i ? p.pattern.slice() : null, cond: k === i ? { more: p.cond.more, less: p.cond.less } : null,
      })),
    };
    let phase = ui.phase, msg = ui.msg;
    if (phase === 'bid') { phase = 'wait'; msg = 'Keepers are choosing their bids…'; }
    else if (phase === 'place') { phase = 'wait'; msg = S.players[mySeat].name + ' is placing…'; }
    const u = {
      phase, msg: msg || '', flash: ui.flash.slice(), placer: ui.placer, usedLot: ui.usedLot, totals: ui.totals ? ui.totals.slice() : null,
      lastBids: ui.lastBids ? ui.lastBids.map((b) => (b ? { lot: b.lot, amount: b.amount } : null)) : null,
    };
    return { s, ui: u, me: i, humans: seatIds.map((id) => !!id), tiles: S.pending ? S.pending.tiles.slice() : null };
  }

  const youTag = (i) => (mode === 'net' && i === mySeat ? ' (you)' : '');

  function renderStatus() {
    const me = S.players[mySeat];
    const sc = Z.scoreOf(S.board, me);
    DP.clear(el.status);
    if (mode === 'net') el.status.append(h('span', { class: 'dp-pill', style: { borderColor: DP.COLORS[mySeat] } }, 'You: ' + me.name));
    el.status.append(
      h('span', { class: 'dp-pill' }, 'Round ' + Math.max(1, S.round) + '/' + S.rounds),
      h('span', { class: 'dp-pill accent' }, '🪙 ' + me.chips + ' chips'),
      h('span', { class: 'dp-pill' + (sc.total > 0 ? ' good' : '') }, 'Score now: ' + sc.total));
  }

  function renderSecret() {
    const me = S.players[mySeat];
    const sc = Z.scoreOf(S.board, me);
    const cm = Z.countAnimal(S.board, me.cond.more), cl = Z.countAnimal(S.board, me.cond.less);
    DP.clear(el.secret).append(
      h('div', { class: 'zoo-secret-row' },
        h('span', { class: 'dp-muted dp-small' }, 'Your pattern'),
        h('span', { class: 'zoo-pattern', 'aria-label': me.pattern.map((a) => A[a].name).join(' then ') }, me.pattern.map(em).join('')),
        h('span', { class: 'dp-pill' + (sc.hits ? ' good' : '') }, '×' + sc.hits + ' = ' + sc.hits * Z.PATTERN_PTS + ' pts')),
      h('div', { class: 'zoo-secret-row' },
        h('span', { class: 'dp-muted dp-small' }, 'Condition'),
        h('span', { class: 'zoo-cond' }, 'more ' + em(me.cond.more) + ' than ' + em(me.cond.less)),
        h('span', { class: 'dp-pill ' + (sc.met ? 'good' : 'bad') }, cm + ' vs ' + cl + (sc.met ? ' ✓ +4' : ' ✗'))));
  }

  function renderBoard() {
    const me = S.players[mySeat];
    const hitCells = new Set();
    Z.patternHits(S.board, me.pattern).forEach((w) => w.forEach((c) => hitCells.add(c)));
    const placedMap = new Map(ui.placed.map((p) => [p.cell, p.animal]));
    const placing = ui.phase === 'place';
    DP.clear(el.board);
    for (let i = 0; i < Z.CELLS; i++) {
      let a = S.board[i];
      const temp = placedMap.has(i);
      if (temp) a = placedMap.get(i);
      const empty = a === null;
      const cls = 'dp-cell zoo-cell' + (empty ? ' empty' : '') + (hitCells.has(i) ? ' hit' : '') + (temp ? ' temp' : '') +
        (ui.flash.includes(i) ? ' flash' : '') + (placing && (empty || temp) ? ' can' : '');
      const label = 'Row ' + (Math.floor(i / 5) + 1) + ' column ' + (i % 5 + 1) + ': ' + (empty ? 'empty' : A[a].name);
      el.board.appendChild(h('button', {
        class: cls, type: 'button', 'aria-label': label, disabled: !(placing && (empty || temp)),
        onclick: () => onCell(i),
      }, empty ? '' : em(a)));
    }
  }

  function renderPlayers() {
    DP.clear(el.players);
    S.players.forEach((p, i) => {
      const b = ui.lastBids && ui.lastBids[i];
      el.players.appendChild(h('div', { class: 'zoo-player' + (i === mySeat ? ' me' : '') + (ui.placer === i ? ' placer' : '') },
        h('span', { class: 'zoo-dot', style: { background: DP.COLORS[i] } }),
        h('strong', null, p.name + youTag(i)),
        h('span', { class: 'dp-small' }, '🪙' + p.chips),
        b ? h('span', { class: 'dp-small dp-muted' }, LOT[b.lot] + ':' + b.amount) : null));
    });
  }

  function lotView(k, opts) {
    const tiles = S.lots[k];
    const sel = ui.lot === k;
    return h(opts.button ? 'button' : 'div', {
      class: 'zoo-lot' + (sel ? ' sel' : '') + (opts.cls || ''), type: opts.button ? 'button' : null,
      'aria-pressed': opts.button ? String(sel) : null,
      onclick: opts.button ? () => { ui.lot = k; renderAction(); } : null,
    }, h('span', { class: 'zoo-lot-name' }, 'Lot ' + LOT[k]), h('span', { class: 'zoo-lot-tiles' }, tiles.map(em).join(' ')),
    opts.extra || null);
  }

  function renderAction() {
    const a = DP.clear(el.action);
    const me = S.players[mySeat];
    if (ui.phase === 'bid') {
      const left = S.rounds - S.round + 1;
      a.append(
        h('div', { class: 'dp-small dp-muted' }, 'Pick a lot and bid. The lot with FEWER chips gets used; its top bidder places it.'),
        h('div', { class: 'zoo-lots' }, lotView(0, { button: true }), lotView(1, { button: true })),
        h('div', { class: 'zoo-bidrow' },
          h('button', { class: 'dp-btn', type: 'button', 'aria-label': 'Decrease bid', onclick: () => setBid(ui.bid - 1), disabled: ui.bid <= 0 }, '−'),
          h('span', { class: 'zoo-bid', 'aria-live': 'polite' }, '🪙 ' + ui.bid),
          h('button', { class: 'dp-btn', type: 'button', 'aria-label': 'Increase bid', onclick: () => setBid(ui.bid + 1), disabled: ui.bid >= me.chips }, '+'),
          h('button', { class: 'dp-btn small ghost', type: 'button', onclick: () => setBid(0) }, '0'),
          h('button', { class: 'dp-btn small ghost', type: 'button', onclick: () => setBid(me.chips) }, 'All')),
        h('button', { class: 'dp-btn primary block', type: 'button', disabled: ui.lot === null, onclick: submitBid },
          ui.lot === null ? 'Choose a lot' : 'Bid ' + ui.bid + ' on Lot ' + LOT[ui.lot]),
        h('div', { class: 'dp-small dp-muted' }, left === 1 ? 'Last round: left-over chips only break ties.' : 'About ' + Math.round(me.chips / left) + ' chips per remaining round.'));
    } else if (ui.phase === 'place') {
      const tray = h('div', { class: 'zoo-tray' });
      ui.tray.forEach((t, k) => {
        const used = ui.placed.some((p) => p.k === k);
        tray.appendChild(h('button', { class: 'zoo-tile' + (ui.sel === k && !used ? ' sel' : '') + (used ? ' used' : ''), type: 'button', disabled: used,
          'aria-label': 'Tile ' + A[t].name + (used ? ' (placed)' : ''), onclick: () => { ui.sel = k; renderAction(); } }, em(t)));
      });
      const done = ui.placed.length === ui.tray.length;
      a.append(
        h('div', null, h('strong', null, 'You won the placement!'), ' ', h('span', { class: 'dp-small dp-muted' }, done ? 'Confirm, or tap a placed tile to pick it up.' : 'Pick a tile, then tap an empty square.')),
        tray,
        h('div', { class: 'dp-row' },
          h('button', { class: 'dp-btn', type: 'button', disabled: !ui.placed.length, onclick: () => { ui.placed = []; ui.sel = 0; render(); } }, 'Undo'),
          h('button', { class: 'dp-btn primary dp-grow', type: 'button', disabled: !done, onclick: confirmPlace }, 'Confirm placement')));
    } else if (ui.phase === 'reveal' || ui.phase === 'wait') {
      if (S.lots) {
        a.append(h('div', { class: 'zoo-lots' },
          [0, 1].map((k) => lotView(k, {
            cls: ui.usedLot === k ? ' used-lot' : ui.usedLot != null ? ' rejected' : '',
            extra: ui.totals ? h('span', { class: 'dp-small' }, '🪙 ' + ui.totals[k]) : null,
          }))));
      }
      a.append(h('div', { class: 'dp-small dp-muted zoo-wait' }, ui.msg || 'Waiting…'));
    } else {
      a.append(h('div', { class: 'dp-small dp-muted' }, ui.msg || ''));
    }
  }

  function setBid(v) { ui.bid = DP.clamp(v, 0, S.players[mySeat].chips); renderAction(); }

  // ---------- Human input ----------
  let bidResolve = null, placeResolve = null;
  function submitBid() {
    if (ui.phase !== 'bid' || ui.lot === null || !bidResolve) return;
    const r = bidResolve; bidResolve = null;
    r({ lot: ui.lot, amount: ui.bid });
  }
  function onCell(i) {
    if (ui.phase !== 'place') return;
    const idx = ui.placed.findIndex((p) => p.cell === i);
    if (idx >= 0) { ui.sel = ui.placed[idx].k; ui.placed.splice(idx, 1); render(); return; }
    if (S.board[i] !== null) return;
    if (ui.placed.some((p) => p.k === ui.sel)) { const free = ui.tray.findIndex((_, k) => !ui.placed.some((p) => p.k === k)); if (free < 0) return; ui.sel = free; }
    ui.placed.push({ cell: i, animal: ui.tray[ui.sel], k: ui.sel });
    const free = ui.tray.findIndex((_, k) => !ui.placed.some((p) => p.k === k));
    if (free >= 0) ui.sel = free;
    render();
  }
  function confirmPlace() {
    if (ui.phase !== 'place' || ui.placed.length !== ui.tray.length || !placeResolve) return;
    const r = placeResolve; placeResolve = null;
    r(ui.placed.map((p) => ({ cell: p.cell, animal: p.animal })));
  }

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop') || !S) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (ui.phase === 'bid') {
      const k = e.key.toLowerCase();
      if (k === '1' || k === 'a') { ui.lot = 0; renderAction(); }
      else if (k === '2' || k === 'b') { ui.lot = 1; renderAction(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === '+' || e.key === '=') { e.preventDefault(); setBid(ui.bid + 1); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === '-') { e.preventDefault(); setBid(ui.bid - 1); }
      else if (e.key === 'Enter' && !(e.target && e.target.tagName === 'BUTTON')) { e.preventDefault(); submitBid(); }
    } else if (ui.phase === 'place' && e.key === 'Enter' && !(e.target && e.target.tagName === 'BUTTON')) {
      e.preventDefault(); confirmPlace();
    }
  });

  // ---------- Decisions ----------
  /** Bid for seat i: local tap, remote device (bot bids if they drop), or bot. All seats bid in parallel. */
  function askBid(i) {
    const bot = () => Z.botBid(S, i);
    if (remote(i)) {
      return room.ask(seatIds[i], 'bid', viewFor(i), { fallback: bot })
        .then((b) => (b && Z.isLegalBid(S, i, b) ? { lot: b.lot, amount: b.amount } : bot()));
    }
    if (i === mySeat) {
      return new Promise((r) => { bidResolve = r; }).then((b) => {
        if (mode === 'net' && ui.phase === 'bid') { ui.phase = 'wait'; ui.lot = null; ui.msg = 'Bid locked in. Waiting for the other keepers…'; render(); }
        return b;
      });
    }
    return Promise.resolve(bot());
  }

  /** Checks a placement from a remote device before it touches the engine. */
  function validPlacement(pl, tiles) {
    if (!Array.isArray(pl) || pl.length !== tiles.length) return false;
    const cells = new Set();
    for (const p of pl) {
      if (!p || !Number.isInteger(p.cell) || p.cell < 0 || p.cell >= Z.CELLS || S.board[p.cell] !== null || cells.has(p.cell)) return false;
      cells.add(p.cell);
    }
    return pl.map((p) => p.animal).sort().join(',') === tiles.slice().sort().join(',');
  }

  // ---------- Game loop ----------
  async function loop(g) {
    const alive = () => g === gen;
    while (!Z.isOver(S)) {
      Z.drawLots(S);
      ui.lastBids = null; ui.placer = null; ui.usedLot = null; ui.totals = null; ui.flash = [];
      ui.phase = 'bid'; ui.lot = null;
      ui.bid = Math.min(S.players[mySeat].chips, Math.round(S.players[mySeat].chips / (S.rounds - S.round + 1)));
      log.add('— Round ' + S.round + ': Lot A ' + S.lots[0].map(em).join('') + ' · Lot B ' + S.lots[1].map(em).join(''));
      render();
      const bids = await Promise.all(S.players.map((p, i) => askBid(i)));
      if (!alive()) return;
      ui.phase = 'reveal'; ui.lot = null; ui.msg = 'Revealing bids…'; ui.lastBids = [];
      render();
      for (let i = 0; i < bids.length; i++) {
        await DP.sleep(380); if (!alive()) return;
        ui.lastBids[i] = bids[i];
        log.add(S.players[i].name + ' bid ' + bids[i].amount + ' on Lot ' + LOT[bids[i].lot] + '.');
        renderPlayers(); sync();
      }
      const res = Z.resolveBids(S, bids);
      ui.usedLot = res.used; ui.totals = res.totals; ui.placer = res.placer;
      const pName = res.placer >= 0 ? S.players[res.placer].name : 'The zookeeper';
      ui.msg = 'Lot ' + LOT[res.used] + ' is used (' + res.totals[0] + ' vs ' + res.totals[1] + ', ' + res.why + '). ' +
        (res.placer >= 0 ? pName + ' places it.' : 'Nobody bid on it, so it is placed at random.');
      log.add('Totals A ' + res.totals[0] + ' / B ' + res.totals[1] + ': Lot ' + LOT[res.used] + ' used (' + res.why + '). ' +
        (res.placer >= 0 ? pName + ' places ' + res.tiles.map(em).join('') + '.' : 'No bidders, so random placement.'));
      render();
      await DP.sleep(900); if (!alive()) return;

      let placements;
      if (res.placer === mySeat) {
        ui.phase = 'place'; ui.tray = res.tiles.slice(); ui.sel = 0; ui.placed = [];
        render();
        placements = await new Promise((r) => { placeResolve = r; });
        if (!alive()) return;
        ui.placed = [];
      } else if (res.placer >= 0 && remote(res.placer)) {
        ui.phase = 'wait'; ui.msg = pName + ' is placing…';
        render();
        const bot = () => Z.botPlace(S, res.placer);
        placements = await room.ask(seatIds[res.placer], 'place', viewFor(res.placer), { fallback: bot });
        if (!alive()) return;
        if (!validPlacement(placements, res.tiles)) placements = bot();
        else placements = placements.map((p) => ({ cell: p.cell, animal: p.animal }));
      } else {
        ui.phase = 'wait'; ui.msg = pName + (res.placer >= 0 ? ' is placing…' : ' places the tiles…');
        renderAction(); sync();
        await DP.sleep(650); if (!alive()) return;
        placements = res.placer >= 0 ? Z.botPlace(S, res.placer) : Z.randomPlacement(S, res.tiles);
      }
      Z.applyPlacement(S, placements);
      ui.flash = placements.map((p) => p.cell);
      log.add(pName + ' placed ' + placements.map((p) => em(p.animal) + ' at ' + cellName(p.cell)).join(', ') + '.');
      ui.phase = 'wait'; ui.msg = 'Next round…';
      render();
      await DP.sleep(900); if (!alive()) return;
      ui.flash = []; renderBoard(); sync();
    }
    finish();
  }

  function cellName(c) { return 'ABCDE'[c % 5] + (Math.floor(c / 5) + 1); }

  /** Final standings with every keeper's (now revealed) cards. */
  function standingsRows() {
    return Z.finalStandings(S).map((r) => {
      const p = S.players[r.i];
      return { i: r.i, name: r.name, chips: r.chips, hits: r.hits, met: r.met, total: r.total, rank: r.rank, pattern: p.pattern.slice(), cond: { more: p.cond.more, less: p.cond.less } };
    });
  }

  /** Result dialog for the seat on this screen. */
  function showFinal(st, seat, onAgain) {
    const me = st.find((r) => r.i === seat);
    const win = me.rank === 1;
    const rows = st.map((r) => '<tr' + (r.i === seat ? ' class="zoo-me-row"' : '') + '><td>' + r.rank + '</td><td>' + DP.esc(r.name + youTag(r.i)) + '</td><td>' + r.pattern.map(em).join('') +
      ' ×' + r.hits + '</td><td>' + em(r.cond.more) + '&gt;' + em(r.cond.less) + (r.met ? ' ✓' : ' ✗') + '</td><td><strong>' + r.total + '</strong></td><td>' + r.chips + '</td></tr>').join('');
    const html = '<p>' + (win ? 'Your zoo plan came together. You finish first with ' : 'You finish #' + me.rank + ' with ') + me.total + ' points.</p>' +
      '<div class="zoo-table-wrap"><table class="zoo-table"><thead><tr><th>#</th><th>Keeper</th><th>Pattern</th><th>Cond.</th><th>Pts</th><th>🪙</th></tr></thead><tbody>' +
      rows + '</tbody></table></div>';
    DP.showResult({ win, title: win ? 'Best zookeeper!' : 'Outplanned', html, onAgain });
  }

  function finish() {
    ui.phase = 'over'; ui.msg = 'The zoo is full. Final scoring!'; ui.lastBids = null; ui.placer = null;
    render();
    const st = standingsRows();
    st.forEach((r) => {
      log.add(r.name + ': pattern ' + r.pattern.map(em).join('') + ' ×' + r.hits + ', condition more ' + em(r.cond.more) + ' than ' + em(r.cond.less) +
        (r.met ? ' ✓' : ' ✗') + ', ' + r.total + ' pts (🪙' + r.chips + ').');
    });
    if (mode === 'net') {
      seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'result', { st, me: i }); });
      setTimeout(() => showFinal(st, mySeat, netAgain), 600);
      return;
    }
    setTimeout(() => showFinal(st, 0, start), 600);
  }

  function netAgain() {
    if (room.role === 'host') startNet();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- Network client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    S = null; ui = newUi();
    buildLayout();
    DPNet.waiting(el.action, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const busy = () => !!(bidResolve || placeResolve);
    const apply = (v, force) => {
      const fresh = !S || v.s.round < S.round;
      S = v.s; mySeat = v.me;
      if (fresh) { ui = newUi(); bidResolve = null; placeResolve = null; }
      const keep = !force && busy() ? { phase: ui.phase, msg: ui.msg } : null;
      Object.assign(ui, v.ui);
      if (keep) Object.assign(ui, keep);
    };
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (m) => log.add(m));
    room.on('result', (r) => { mySeat = r.me; showFinal(r.st, r.me, netAgain); });
    room.on('cancel', () => {
      if (!busy()) return;
      bidResolve = null; placeResolve = null;
      ui.phase = 'wait'; ui.placed = []; ui.msg = 'Time ran out, so a bot decided for you.';
      if (S) render();
    });
    room.onAsk('bid', (v) => {
      apply(v, true);
      ui.phase = 'bid'; ui.lot = null;
      ui.bid = Math.min(S.players[mySeat].chips, Math.round(S.players[mySeat].chips / Math.max(1, S.rounds - S.round + 1)));
      render();
      return new Promise((r) => { bidResolve = r; }).then((b) => {
        ui.phase = 'wait'; ui.lot = null; ui.msg = 'Bid locked in. Waiting for the other keepers…'; render();
        return b;
      });
    });
    room.onAsk('place', (v) => {
      apply(v, true);
      ui.phase = 'place'; ui.tray = (v.tiles || []).slice(); ui.sel = 0; ui.placed = [];
      render();
      return new Promise((r) => { placeResolve = r; }).then((pl) => {
        ui.placed = []; ui.phase = 'wait'; ui.msg = 'Placed. Waiting for the host…'; render();
        return pl;
      });
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-zoo', min: 2, max: NUM_BOTS + 1 });
    if (!r) return start();
    room = r;
    if (room.role === 'host') startNet(); else netClient();
  })();
})();
